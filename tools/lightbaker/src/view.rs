//! Looking at a bake: atlas dumps, software-rendered views and path-traced reference views as PNG.
use crate::bvh::{Class, NO_HIT};
use crate::cache::Cache;
use crate::integrate::{gather, Accum, Tracer, EPS};
use crate::lights::Lights;
use crate::math::*;
use crate::scene::{Role, Scene, World};
use crate::volume::Volume;
use rayon::prelude::*;
use std::path::Path;

pub fn write_png(path: &Path, w: usize, h: usize, rgb: &[u8]) -> Result<(), String> {
    let f = std::fs::File::create(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut e = png::Encoder::new(std::io::BufWriter::new(f), w as u32, h as u32);
    e.set_color(png::ColorType::Rgb);
    e.set_depth(png::BitDepth::Eight);
    e.write_header().and_then(|mut x| x.write_image_data(rgb)).map_err(|e| e.to_string())
}

/// Filmic-ish curve (Hable-free, simple): exposure, soft shoulder, sRGB.
pub fn tone(c: V3, exposure: f32) -> [u8; 3] {
    let f = |x: f32| {
        let x = (x * exposure).max(0.0);
        // ACES fit (Narkowicz)
        let y = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
        let y = y.clamp(0.0, 1.0);
        let s = if y <= 0.0031308 { y * 12.92 } else { 1.055 * y.powf(1.0 / 2.4) - 0.055 };
        (s * 255.0 + 0.5) as u8
    };
    [f(c.x), f(c.y), f(c.z)]
}

pub struct Baked {
    pub w: usize,
    pub h: usize,
    pub lm: Vec<V3>,
    pub lm1: Vec<V3>,
    pub vtx: Vec<V3>,
    pub vol: Volume,
}

pub struct Camera {
    pub eye: V3,
    pub yaw: f32,
    pub pitch: f32,
    pub fov: f32,
    pub w: usize,
    pub h: usize,
}

#[derive(Clone, Copy, PartialEq)]
pub enum Mode {
    /// Baked arrays + real-time-like sun.
    Baked,
    /// Baked light only, white surfaces.
    Light,
    /// Path traced from the camera (ground truth).
    Reference,
    /// Nearest-texel view of the atlas on the walls (texel size, buried texels).
    Texels,
}

/// What a pixel shows, layer by layer: for finding exporter and modelling mistakes.
pub fn pick(scene: &Scene, w: &World, cam: &Camera, x: f32, y: f32) {
    let (sy, cy) = cam.yaw.to_radians().sin_cos();
    let (sp, cp) = cam.pitch.to_radians().sin_cos();
    let fwd = v3(-sy * cp, sp, -cy * cp);
    let right = v3(cy, 0.0, -sy);
    let k = (cam.fov.to_radians() * 0.5).tan();
    let u = ((x + 0.5) / cam.w as f32 * 2.0 - 1.0) * k * cam.w as f32 / cam.h as f32;
    let v = (1.0 - (y + 0.5) / cam.h as f32 * 2.0) * k;
    let d = (fwd + right * u + right.cross(fwd) * v).norm();
    let mut t0 = 0.0;
    for _ in 0..8 {
        let mut best = (f32::INFINITY, 0usize);
        for (i, t) in w.tris.iter().enumerate() {
            let (e1, e2) = (t[1] - t[0], t[2] - t[0]);
            let q = d.cross(e2);
            let det = e1.dot(q);
            if det.abs() < 1e-14 {
                continue;
            }
            let s = cam.eye - t[0];
            let u = s.dot(q) / det;
            let r = s.cross(e1);
            let v = d.dot(r) / det;
            let h = e2.dot(r) / det;
            if u >= 0.0 && v >= 0.0 && u + v <= 1.0 && h > t0 + 1e-5 && h < best.0 {
                best = (h, i);
            }
        }
        if best.0.is_infinite() {
            println!("  sky");
            return;
        }
        let m = w.material(best.1 as u32);
        let (mi, ti) = w.src[best.1];
        // where it is stored in the lightmap
        let mut at = String::new();
        let sm = &scene.meshes[mi as usize];
        if sm.role == crate::scene::Role::Lightmap && !sm.uv1.is_empty() {
            let id = sm.idx[ti as usize];
            let p = id.map(|i| sm.pos[i as usize]);
            let h = cam.eye + d * best.0;
            let n = (p[1] - p[0]).cross(p[2] - p[0]);
            let b = [(p[1] - h).cross(p[2] - h).dot(n) / n.len2(), (p[2] - h).cross(p[0] - h).dot(n) / n.len2()];
            let b = [b[0], b[1], 1.0 - b[0] - b[1]];
            let c = |k: usize| (0..3).map(|j| sm.uv1[id[j] as usize][k] * b[j]).sum::<f32>();
            at = format!(" texel {:.1},{:.1}", c(0) * scene.lm.width as f32, c(1) * scene.lm.height as f32);
        }
        println!(
            "  {:.3} m {} of {} [{}] tri {ti} n {:?} albedo {:?} emissive {:?} trans {:?}{}{at}",
            best.0,
            if w.gn[best.1].dot(d) < 0.0 { "front" } else { "BACK" },
            scene.meshes[mi as usize].name,
            m.name,
            w.gn[best.1].arr(),
            m.albedo.arr(),
            m.emissive.arr(),
            m.trans.arr(),
            if m.two_sided { " two-sided" } else { "" }
        );
        if m.class == Class::Opaque && (m.two_sided || w.gn[best.1].dot(d) < 0.0) {
            return;
        }
        t0 = best.0;
    }
}

/// Is the point sunlit? (sharp)
fn sun(t: &Tracer, p: V3, n: V3, u: [f32; 2]) -> V3 {
    t.sun(p, n, u) / std::f32::consts::PI
}

#[allow(clippy::too_many_arguments)]
pub fn render(scene: &Scene, w: &World, lights: &Lights, cache: Option<&Cache>, baked: Option<&Baked>, cam: &Camera, mode: Mode, spp: u32) -> Vec<V3> {
    let (cw, ch) = (cam.w, cam.h);
    let (sy, cy) = cam.yaw.to_radians().sin_cos();
    let (sp, cp) = cam.pitch.to_radians().sin_cos();
    let fwd = v3(-sy * cp, sp, -cy * cp);
    let right = v3(cy, 0.0, -sy);
    let up = right.cross(fwd);
    let k = (cam.fov.to_radians() * 0.5).tan();
    let aspect = cw as f32 / ch as f32;
    let tr = Tracer { w, lights, cache, near: 0.6, max_depth: 24 };
    (0..cw * ch)
        .into_par_iter()
        .map(|i| {
            let (x, y) = (i % cw, i / cw);
            let mut rng = Rng::new(i as u32, 0xca3e);
            let mut sum = V3::ZERO;
            let aa = if mode == Mode::Reference { spp.div_ceil(16).max(4) } else { 4 };
            for s in 0..aa {
                let j = sobol2(s, hash32(i as u32));
                let u = ((x as f32 + j[0]) / cw as f32 * 2.0 - 1.0) * k * aspect;
                let v = (1.0 - (y as f32 + j[1]) / ch as f32 * 2.0) * k;
                let mut d = (fwd + right * u + up * v).norm();
                let mut o = cam.eye;
                let mut through = V3::ONE;
                // glass in front of the camera
                for _ in 0..6 {
                    let c = tr.cast(o, d, &mut rng);
                    through *= c.tint;
                    let h = c.hit;
                    if h.tri == NO_HIT {
                        sum += w.sky.eval(d) * through;
                        break;
                    }
                    let m = w.material(h.tri);
                    if m.class == Class::Portal {
                        sum += w.sky.eval(d) * through;
                        break;
                    }
                    let gn = w.gn[h.tri as usize];
                    let gn = if h.front { gn } else { -gn };
                    let p = o + d * h.t;
                    let po = p + gn * EPS;
                    if !h.front && !m.two_sided {
                        sum += v3(0.6, 0.0, 0.6) * through; // inside of something: magenta
                        break;
                    }
                    let mut col = m.emissive;
                    let alb = if mode == Mode::Light || mode == Mode::Texels { V3::splat(0.7) } else { m.albedo };
                    let (mi, ti) = w.src[h.tri as usize];
                    let mesh = &scene.meshes[mi as usize];
                    let id = mesh.idx[ti as usize];
                    let q = id.map(|v| mesh.pos[v as usize]);
                    let (e1, e2, e) = (q[1] - q[0], q[2] - q[0], p - q[0]);
                    let (a, b, c2, dd, ee) = (e1.dot(e1), e1.dot(e2), e2.dot(e2), e.dot(e1), e.dot(e2));
                    let det = (a * c2 - b * b).max(1e-20);
                    let (bv, bw) = (((c2 * dd - b * ee) / det).clamp(0.0, 1.0), ((a * ee - b * dd) / det).clamp(0.0, 1.0));
                    let k = (bv + bw).max(1.0); // slivers
                    let (bv, bw) = (bv / k, bw / k);
                    let bu = 1.0 - bv - bw;
                    let n = (mesh.nrm[id[0] as usize] * bu + mesh.nrm[id[1] as usize] * bv + mesh.nrm[id[2] as usize] * bw).norm();
                    let n = if n.dot(gn) < 0.0 { gn } else { n };
                    let l0 = if mode == Mode::Reference {
                        let mut a = Accum::default();
                        let r = 16;
                        gather(&tr, n, 0, r, 1.0, rng.next(), |_, dir| if dir.dot(gn) > 0.0 { Some(po) } else { None }, &mut a);
                        a.l0 / r as f32
                    } else {
                        let bk = baked.unwrap();
                        match mesh.role {
                            Role::Lightmap => {
                                let uv = [0, 1].map(|c| mesh.uv1[id[0] as usize][c] * bu + mesh.uv1[id[1] as usize][c] * bv + mesh.uv1[id[2] as usize][c] * bw);
                                let (x, y) = (uv[0] * bk.w as f32 - 0.5, uv[1] * bk.h as f32 - 0.5);
                                let at = |x: f32, y: f32| bk.lm[(y.max(0.0) as usize).min(bk.h - 1) * bk.w + (x.max(0.0) as usize).min(bk.w - 1)];
                                if mode == Mode::Texels {
                                    at(x + 0.5, y + 0.5)
                                } else {
                                    let (x0, y0) = (x.floor(), y.floor());
                                    let (fx, fy) = (x - x0, y - y0);
                                    at(x0, y0).lerp(at(x0 + 1.0, y0), fx).lerp(at(x0, y0 + 1.0).lerp(at(x0 + 1.0, y0 + 1.0), fx), fy)
                                }
                            }
                            Role::Vertex => {
                                let at = |v: usize| bk.vtx.get(mesh.vertex_offset + id[v] as usize).copied().unwrap_or(V3::ZERO);
                                at(0) * bu + at(1) * bv + at(2) * bw
                            }
                            Role::Occluder => {
                                // like the game: half a cell off the surface, L1 without negative lobes
                                let c = bk.vol.cell;
                                let (l, d) = bk.vol.sample(p + n * (0.5 * c.x.min(c.y).min(c.z)));
                                let r = d.len().min(0.98);
                                let q = 0.5 + 0.5 * d.dot(n) / d.len().max(1e-3);
                                let a = (1.0 - r) / (1.0 + r);
                                let e = 1.0 + 2.0 * r;
                                l * (a + (1.0 - a) * (e + 1.0) * q.max(1e-4).powf(e))
                            }
                        }
                    };
                    let s0 = if mode == Mode::Light || mode == Mode::Texels { V3::ZERO } else { sun(&tr, po, n, rng.f2()) };
                    col += alb * (l0 + s0);
                    sum += col * through;
                    let _ = &mut d;
                    let _ = &mut o;
                    break;
                }
            }
            sum / aa as f32
        })
        .collect()
}
