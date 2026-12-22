//! lightbaker bake <sceneDir> <outDir> [--quality preview|final|N] [--no-denoise] [--threads N]
//! lightbaker view <sceneDir> <bakeDir> <out.png> --cam x,y,z,yaw,pitch[,fov] [--mode baked|light|texels|reference] …
//! lightbaker atlas <sceneDir> <bakeDir> <outPrefix>
use lightbaker::cache::Cache;
use lightbaker::integrate::Tracer;
use lightbaker::lightmap::{GatherCfg, Lightmap};
use lightbaker::lights::Lights;
use lightbaker::math::*;
use lightbaker::scene::{Role, Scene, World};
use lightbaker::vertex::{self, VertexCfg};
use lightbaker::view::{self, Baked, Camera, Mode};
use lightbaker::volume::{self, Volume};
use std::path::{Path, PathBuf};
use std::time::Instant;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let r = match args.first().map(|s| s.as_str()) {
        Some("bake") => bake(&args[1..]),
        Some("view") => view_cmd(&args[1..]),
        Some("atlas") => atlas(&args[1..]),
        _ => Err("usage: lightbaker bake|view|atlas … (see README.md)".into()),
    };
    if let Err(e) = r {
        eprintln!("lightbaker: {e}");
        std::process::exit(1);
    }
}

fn opt<'a>(a: &'a [String], n: &str) -> Option<&'a str> {
    a.iter().position(|x| x == n).and_then(|i| a.get(i + 1)).map(|s| s.as_str())
}
fn threads(a: &[String]) -> Result<(), String> {
    if let Some(n) = opt(a, "--threads") {
        rayon::ThreadPoolBuilder::new().num_threads(n.parse().map_err(|_| "--threads: number expected")?).build_global().map_err(|e| e.to_string())?;
    }
    Ok(())
}
fn write_v3(p: PathBuf, v: &[V3]) -> Result<(), String> {
    let mut b = Vec::with_capacity(v.len() * 12);
    for x in v {
        for c in x.arr() {
            b.extend_from_slice(&(if c.is_finite() { c } else { 0.0 }).to_le_bytes());
        }
    }
    std::fs::write(&p, b).map_err(|e| format!("{}: {e}", p.display()))
}
fn read_v3(p: PathBuf) -> Result<Vec<V3>, String> {
    let b = std::fs::read(&p).map_err(|e| format!("{}: {e}", p.display()))?;
    let f: Vec<f32> = b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
    Ok(f.chunks_exact(3).map(|c| v3(c[0], c[1], c[2])).collect())
}

/// Processor time of this process so far (Linux; None elsewhere). Tells the cost on a busy machine.
fn cpu_seconds() -> Option<f64> {
    let s = std::fs::read_to_string("/proc/self/stat").ok()?;
    let f: Vec<&str> = s.rsplit(')').next()?.split_whitespace().collect();
    Some((f.get(11)?.parse::<f64>().ok()? + f.get(12)?.parse::<f64>().ok()?) / 100.0)
}

/// Percentiles of luminance as JSON.
fn stats(mut v: Vec<f32>) -> serde_json::Value {
    if v.is_empty() {
        return serde_json::Value::Null;
    }
    v.sort_unstable_by(f32::total_cmp);
    let p = |q: f32| v[((v.len() - 1) as f32 * q) as usize];
    let r = |x: f32| (x as f64 * 1e4).round() / 1e4;
    serde_json::json!({ "mean": r(v.iter().map(|x| *x as f64).sum::<f64>() as f32 / v.len() as f32), "p1": r(p(0.01)), "p10": r(p(0.1)), "p50": r(p(0.5)), "p90": r(p(0.9)), "p99": r(p(0.99)), "max": r(p(1.0)) })
}

fn bake(a: &[String]) -> Result<(), String> {
    let (src, dst) = (Path::new(a.first().ok_or("scene dir missing")?), Path::new(a.get(1).ok_or("output dir missing")?));
    threads(a)?;
    let quality = opt(a, "--quality").unwrap_or("final");
    let reference = a.iter().any(|x| x == "--reference");
    let denoise = !a.iter().any(|x| x == "--no-denoise");
    // (lightmap base, max, vertex base, max, volume rays, cells, cell rays, cell light samples, error)
    let mut q: (u32, u32, u32, u32, u32, usize, u32, u32, f32) = match quality {
        "preview" => (16, 16, 16, 16, 64, 50_000, 64, 32, 1.0),
        "draft" => (64, 256, 64, 192, 256, 120_000, 128, 64, 0.08),
        "final" => (96, 1024, 64, 256, 512, 220_000, 192, 96, 0.05),
        "ultra" => (256, 2048, 256, 2048, 2048, 300_000, 256, 128, 0.01),
        x => return Err(format!("unknown quality {x}")),
    };
    if let Some(v) = opt(a, "--spp") {
        // base,max,error: overrides for experiments
        let x: Vec<f32> = v.split(',').filter_map(|x| x.parse().ok()).collect();
        if x.len() == 3 {
            q.0 = x[0] as u32;
            q.1 = x[1] as u32;
            q.8 = x[2];
        }
    }
    // very large levels get fewer samples per receiver, so a bake stays a matter of minutes
    let budget = !reference && opt(a, "--spp").is_none() && quality != "ultra";
    let thin = move |count: usize, full: f32| if budget { (count as f32 / full).max(1.0) } else { 1.0 };
    if let Some(v) = opt(a, "--vertex-spp") {
        let x: Vec<u32> = v.split(',').filter_map(|x| x.parse().ok()).collect();
        if x.len() == 2 {
            (q.2, q.3) = (x[0], x[1]);
        }
    }
    std::fs::create_dir_all(dst).map_err(|e| e.to_string())?;
    let t0 = Instant::now();
    let mut times = serde_json::Map::new();
    let mut mark = Instant::now();
    let mut lap = |name: &str, times: &mut serde_json::Map<String, serde_json::Value>| {
        let s = mark.elapsed().as_secs_f32();
        times.insert(name.into(), ((s as f64 * 100.0).round() / 100.0).into());
        mark = Instant::now();
        eprintln!("[{:6.1}s] {name}", t0.elapsed().as_secs_f32());
    };
    let log = |s: String| eprintln!("          {s}");
    let scene = Scene::load(src)?;
    let world = World::new(&scene);
    log(format!("{}: {} meshes, {} triangles, {} materials, {} back-to-back pairs merged, BVH {:?}", scene.level, scene.meshes.len(), world.tris.len(), scene.mats.len(), world.pairs, world.bvh.stats()));
    lap("scene", &mut times);
    let lights = Lights::new(&world, &scene.lights);
    log(format!("{} emitters, power {:.1}", lights.list.len(), lights.power));
    lap("lights", &mut times);
    let cache = if reference { None } else { Some(Cache::build(&world, &lights, q.5, q.6, q.7)) };
    if let Some(c) = &cache {
        log(format!("{} radiosity cells of {:.0} cm, {} bounces, mean {:.3}", c.cells.len(), c.size * 100.0, c.iterations, c.mean_lum()));
    }
    lap("cache", &mut times);
    // surfaces closer than about two cache cells are path traced, so contacts stay crisp
    let near = cache.as_ref().map_or(0.5, |c| (c.size * 1.8).clamp(0.22, 0.6));
    let tr = Tracer { w: &world, lights: &lights, cache: cache.as_ref(), near, max_depth: if reference { 16 } else { 8 } };
    // tests of noise and bias: only this part of the atlas, x0,y0,x1,y1
    let region: Option<Vec<u32>> = opt(a, "--region").map(|r| r.split(',').filter_map(|x| x.parse().ok()).collect());
    let vol = volume::bake(&scene, &world, &tr, if region.is_some() { 1 } else { ((q.4 as f32 / thin(scene.volume.dims.iter().map(|&d| d as usize).product(), 40_000.0).sqrt()) as u32).max(64) });
    lap("volume", &mut times);
    let mut lm = Lightmap::rasterise(&scene);
    log(format!("{} covered texels in {} charts, {} contested", lm.texels.len(), lm.charts, lm.overlaps));
    lm.validity(&world);
    let num = |n: &str, d: f32| opt(a, n).and_then(|x| x.parse().ok()).unwrap_or(d);
    let ratio: f32 = num("--ratio", 0.75);
    if let Some(r) = region.as_ref().filter(|r| r.len() == 4) {
        let w = lm.w as u32;
        lm.texels.iter_mut().filter(|t| !(r[0]..r[2]).contains(&(t.at % w)) || !(r[1]..r[3]).contains(&(t.at / w))).for_each(|t| t.mask = 0);
    }
    let buried = lm.texels.iter().filter(|t| t.mask == 0).count();
    log(format!("{buried} buried texels, {} partly buried", lm.texels.iter().filter(|t| t.mask != 0 && t.mask != 0xffff).count()));
    lap("raster", &mut times);
    let f = thin(lm.texels.len(), 500_000.0);
    let base = if q.0 > 64 { ((q.0 as f32 / f.sqrt()) as u32).max(64) } else { q.0 };
    lm.gather(&tr, &GatherCfg { base, max: q.1, ratio, error: q.8 * f.powf(0.25), denoise }, &log);
    lap("lightmap", &mut times);
    if region.is_some() && opt(a, "--vertex-spp").is_none() {
        let (l0, l1, ok) = lm.output();
        write_v3(dst.join("lm_l0.f32"), &l0)?;
        write_v3(dst.join("lm_l1.f32"), &l1)?;
        std::fs::write(dst.join("lm_valid.u8"), &ok).map_err(|e| e.to_string())?;
        eprintln!("region done, {:?} cpu seconds", cpu_seconds());
        return Ok(());
    }
    let slots = scene.vertex_count.max(scene.meshes.iter().filter(|m| m.role == Role::Vertex).map(|m| m.vertex_offset + m.pos.len()).max().unwrap_or(0));
    let vtx = vertex::bake(&scene, &world, &tr, &vol, &VertexCfg { base: q.2, max: q.3, ratio: 0.75, error: q.8 * 1.5 * thin(slots, 500_000.0).powf(0.25), smooth: denoise }, slots, &log);
    lap("vertices", &mut times);
    let (l0, l1, ok) = lm.output();
    write_v3(dst.join("lm_l0.f32"), &l0)?;
    write_v3(dst.join("lm_l1.f32"), &l1)?;
    std::fs::write(dst.join("lm_valid.u8"), &ok).map_err(|e| e.to_string())?;
    write_v3(dst.join("vtx_l0.f32"), &vtx.l0)?;
    write_v3(dst.join("vtx_l1.f32"), &vtx.l1)?;
    write_v3(dst.join("vol_l0.f32"), &vol.l0)?;
    write_v3(dst.join("vol_l1.f32"), &vol.l1)?;
    std::fs::write(dst.join("vol_valid.u8"), &vol.valid).map_err(|e| e.to_string())?;
    lap("write", &mut times);
    // light on floors, walls and ceilings separately: the numbers art direction asks for
    let by = |f: &dyn Fn(V3) -> bool| stats(lm.texels.iter().zip(&lm.values).filter(|(t, _)| t.mask != 0 && f(t.n)).map(|(_, v)| v.l0.lum()).collect());
    let report = serde_json::json!({
        "levelId": scene.level,
        "geomHash": scene.geom_hash,
        "quality": quality,
        "seconds": (t0.elapsed().as_secs_f64() * 10.0).round() / 10.0,
        "cpuSeconds": cpu_seconds().map(|x| x.round()),
        "threads": rayon::current_num_threads(),
        "times": times,
        "triangles": world.tris.len(),
        "emitters": lights.list.len(),
        "emittedPower": (lights.power as f64 * 10.0).round() / 10.0,
        "lightmap": { "width": lm.w, "height": lm.h, "texels": lm.texels.len(), "buried": buried, "charts": lm.charts, "contested": lm.overlaps,
            "meanSamples": (lm.values.iter().map(|v| v.samples as f64).sum::<f64>() / lm.values.len().max(1) as f64).round() },
        "vertices": { "count": slots, "groups": vtx.groups, "buried": vtx.invalid },
        "volume": { "dims": vol.dims, "buried": vol.valid.iter().filter(|v| **v != 1).count() },
        "luminance": {
            "lightmap": by(&|_| true),
            "floor": by(&|n| n.y > 0.7),
            "wall": by(&|n| n.y.abs() <= 0.7),
            "ceiling": by(&|n| n.y < -0.7),
            "vertex": stats(vtx.l0.iter().map(|v| v.lum()).collect()),
            "volume": stats(vol.l0.iter().zip(&vol.valid).filter(|x| *x.1 == 1).map(|x| x.0.lum()).collect()),
        },
    });
    std::fs::write(dst.join("report.json"), serde_json::to_string_pretty(&report).unwrap()).map_err(|e| e.to_string())?;
    eprintln!("[{:6.1}s] done", t0.elapsed().as_secs_f32());
    Ok(())
}

fn load_baked(scene: &Scene, dir: &Path) -> Result<Baked, String> {
    let v = &scene.volume;
    let (min, max) = (V3::from(v.min), V3::from(v.max));
    Ok(Baked {
        w: scene.lm.width,
        h: scene.lm.height,
        lm: read_v3(dir.join("lm_l0.f32"))?,
        lm1: read_v3(dir.join("lm_l1.f32"))?,
        vtx: read_v3(dir.join("vtx_l0.f32"))?,
        vol: Volume {
            dims: v.dims,
            min,
            cell: v3((max.x - min.x) / v.dims[0] as f32, (max.y - min.y) / v.dims[1] as f32, (max.z - min.z) / v.dims[2] as f32),
            l0: read_v3(dir.join("vol_l0.f32"))?,
            l1: read_v3(dir.join("vol_l1.f32"))?,
            valid: std::fs::read(dir.join("vol_valid.u8")).map_err(|e| e.to_string())?,
        },
    })
}

fn view_cmd(a: &[String]) -> Result<(), String> {
    let (src, bk, out) = (Path::new(a.first().ok_or("scene dir missing")?), Path::new(a.get(1).ok_or("bake dir missing")?), a.get(2).ok_or("output png missing")?);
    threads(a)?;
    let scene = Scene::load(src)?;
    let world = World::new(&scene);
    let lights = Lights::new(&world, &scene.lights);
    let modes: Vec<Mode> = opt(a, "--mode")
        .unwrap_or("baked")
        .split(',')
        .map(|m| match m {
            "light" => Mode::Light,
            "texels" => Mode::Texels,
            "reference" => Mode::Reference,
            _ => Mode::Baked,
        })
        .collect();
    let exposure: f32 = opt(a, "--exposure").unwrap_or("1").parse().map_err(|_| "--exposure")?;
    let spp: u32 = opt(a, "--spp").unwrap_or("128").parse().map_err(|_| "--spp")?;
    let size: Vec<usize> = opt(a, "--size").unwrap_or("960x540").split('x').filter_map(|x| x.parse().ok()).collect();
    let baked = if modes.iter().any(|m| *m != Mode::Reference) { Some(load_baked(&scene, bk)?) } else { None };
    let cache = if modes.contains(&Mode::Reference) && a.iter().any(|x| x == "--cached") { Some(Cache::build(&world, &lights, 200_000, 192, 96)) } else { None };
    let cams: Vec<Vec<f32>> = a.iter().enumerate().filter(|(_, x)| *x == "--cam").filter_map(|(i, _)| a.get(i + 1)).map(|s| s.split(',').filter_map(|x| x.parse().ok()).collect()).collect();
    let mut n = 0;
    for c in &cams {
        if c.len() < 5 {
            return Err("--cam x,y,z,yaw,pitch[,fov]".into());
        }
        let cam = Camera { eye: v3(c[0], c[1], c[2]), yaw: c[3], pitch: c[4], fov: c.get(5).copied().unwrap_or(75.0), w: size[0], h: size[1] };
        if let Some(q) = opt(a, "--pick") {
            for xy in q.split(';') {
                let v: Vec<f32> = xy.split(',').filter_map(|x| x.parse().ok()).collect();
                if v.len() == 2 {
                    println!("pixel {xy}");
                    view::pick(&scene, &world, &cam, v[0], v[1]);
                }
            }
            continue;
        }
        for m in &modes {
            let img = view::render(&scene, &world, &lights, cache.as_ref(), baked.as_ref(), &cam, *m, spp);
            let rgb: Vec<u8> = img.iter().flat_map(|p| view::tone(*p, exposure)).collect();
            let path = if cams.len() * modes.len() == 1 { PathBuf::from(out) } else { PathBuf::from(out.replace(".png", &format!("-{n}.png"))) };
            view::write_png(&path, cam.w, cam.h, &rgb)?;
            if a.iter().any(|x| x == "--raw") {
                write_v3(path.with_extension("f32"), &img)?;
            }
            println!("{} mean {:.4}", path.display(), img.iter().map(|p| p.lum() as f64).sum::<f64>() / img.len() as f64);
            n += 1;
        }
    }
    Ok(())
}

fn atlas(a: &[String]) -> Result<(), String> {
    let (src, bk, out) = (Path::new(a.first().ok_or("scene dir missing")?), Path::new(a.get(1).ok_or("bake dir missing")?), a.get(2).ok_or("output prefix missing")?);
    let scene = Scene::load(src)?;
    let b = load_baked(&scene, bk)?;
    let ok = std::fs::read(bk.join("lm_valid.u8")).map_err(|e| e.to_string())?;
    let exposure: f32 = opt(a, "--exposure").unwrap_or("1").parse().map_err(|_| "--exposure")?;
    let l0: Vec<u8> = b.lm.iter().flat_map(|p| view::tone(*p, exposure)).collect();
    view::write_png(Path::new(&format!("{out}-l0.png")), b.w, b.h, &l0)?;
    let l1: Vec<u8> = b.lm1.iter().flat_map(|p| p.arr().map(|x| (x * 127.5 + 127.5).clamp(0.0, 255.0) as u8)).collect();
    view::write_png(Path::new(&format!("{out}-l1.png")), b.w, b.h, &l1)?;
    let v: Vec<u8> = ok.iter().flat_map(|k| match k { 1 => [200, 200, 200], 2 => [200, 90, 40], _ => [0, 0, 0] }).collect();
    view::write_png(Path::new(&format!("{out}-valid.png")), b.w, b.h, &v)?;
    Ok(())
}
