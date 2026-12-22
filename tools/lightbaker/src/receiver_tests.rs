//! Tests of what ends up in the arrays: lightmap texels, vertices, probes.
use crate::cache::Cache;
use crate::integrate::Tracer;
use crate::lightmap::{GatherCfg, Lightmap};
use crate::lights::Lights;
use crate::math::*;
use crate::scene::*;
use crate::synth::*;
use crate::vertex::{self, VertexCfg};
use crate::volume;

/// Horizontal or vertical quad with its own chart. `t0` = first texel of the chart, `n` = texels per side pair.
fn chart(mut m: Mesh, atlas: f32, t0: [f32; 2], n: [f32; 2]) -> Mesh {
    let c = |i: f32, k: usize| (t0[k] + 0.5 + i * (n[k] - 1.0)) / atlas;
    m.uv1 = vec![[c(0.0, 0), c(0.0, 1)], [c(1.0, 0), c(0.0, 1)], [c(1.0, 0), c(1.0, 1)], [c(0.0, 0), c(1.0, 1)]];
    m
}

/// Floor quad (facing up) x0..x1 × z0..z1 whose uv runs along +x and −z.
fn floor(x0: f32, x1: f32, z0: f32, z1: f32, y: f32, mat: u16) -> Mesh {
    quad(Role::Lightmap, v3(x0, y, z1), v3(x1, y, z1), v3(x1, y, z0), v3(x0, y, z0), mat)
}

fn cfg() -> GatherCfg {
    GatherCfg { base: 128, max: 256, ratio: 0.75, error: 0.02, denoise: true }
}

fn run(s: &Scene, c: &GatherCfg) -> (Lightmap, World) {
    let w = World::new(s);
    let l = Lights::new(&w, &s.lights);
    let cache = Cache::build(&w, &l, 20_000, 96, 48);
    let mut lm = Lightmap::rasterise(s);
    lm.validity(&w);
    let tr = Tracer { w: &w, lights: &l, cache: Some(&cache), near: 0.35, max_depth: 8 };
    lm.gather(&tr, c, &|_| {});
    (lm, w)
}

#[test]
fn every_covered_texel_is_found_even_on_the_edge() {
    let mut s = scene(vec![mat("a", 0.5, 0.0)]);
    s.lm = JLightmap { width: 32, height: 32 };
    // edges exactly on the texel centres 4.5 and 19.5 / 11.5
    s.meshes.push(chart(floor(0.0, 1.0, 0.0, 1.0, 0.0, 0), 32.0, [4.0, 4.0], [16.0, 8.0]));
    let lm = Lightmap::rasterise(&s);
    assert_eq!(lm.texels.len(), 16 * 8);
    assert_eq!(lm.charts, 1);
    assert_eq!(lm.overlaps, 0);
    let t = lm.texels.iter().find(|t| t.at == 4 * 32 + 4).unwrap();
    assert!((t.p - v3(0.0, 0.0, 1.0)).len() < 1e-4, "{:?}", t.p);
    let t = lm.texels.iter().find(|t| t.at == 11 * 32 + 19).unwrap();
    assert!((t.p - v3(1.0, 0.0, 0.0)).len() < 1e-4, "{:?}", t.p);
}

#[test]
fn texels_under_a_box_are_buried_and_filled_from_the_open_floor() {
    let mut s = scene(vec![mat("grey", 0.5, 0.0)]);
    s.sky = Sky { zenith: V3::ONE, horizon: V3::ONE, ground: V3::ONE, map: None };
    s.lm = JLightmap { width: 48, height: 48 };
    // 4 × 4 m floor, 10 cm per texel, a closed box of 1.2 m standing on it
    s.meshes.push(chart(floor(-2.0, 2.0, -2.0, 2.0, 0.0, 0), 48.0, [3.0, 3.0], [41.0, 41.0]));
    s.meshes.push(cube(Role::Occluder, v3(-0.6, 0.0, -0.6), v3(0.6, 1.0, 0.6), 0, false));
    let (lm, _) = run(&s, &cfg());
    let (l0, _, ok) = lm.output();
    let mut deep = 0;
    for t in &lm.texels {
        let d = t.p.x.abs().max(t.p.z.abs());
        if d < 0.6 - 0.06 {
            assert_eq!(t.mask, 0, "under the box at {:?}", t.p);
            assert_eq!(ok[t.at as usize], 2);
            deep += 1;
        }
        if d > 0.6 + 0.06 {
            assert_eq!(t.mask, 0xffff, "in the open at {:?}", t.p);
            assert_eq!(ok[t.at as usize], 1);
        }
        // nothing black, not even below the box: bilinear filtering must not bleed darkness outwards
        assert!(l0[t.at as usize].lum() > 0.2, "{:?} {}", t.p, l0[t.at as usize].lum());
    }
    assert!(deep > 80, "{deep}");
}

#[test]
fn coplanar_pieces_have_no_seam() {
    // one lamp over a floor made of two pieces with separate charts
    let mut s = scene(vec![mat("grey", 0.6, 0.0), mat("lamp", 0.0, 12.0)]);
    s.lm = JLightmap { width: 64, height: 64 };
    s.meshes.push(chart(floor(-1.6, 0.0, -1.0, 1.0, 0.0, 0), 64.0, [2.0, 2.0], [17.0, 21.0]));
    s.meshes.push(chart(floor(0.0, 1.6, -1.0, 1.0, 0.0, 0), 64.0, [30.0, 30.0], [17.0, 21.0]));
    s.meshes.push(quad(Role::Occluder, v3(0.3, 1.5, -0.2), v3(0.7, 1.5, -0.2), v3(0.7, 1.5, 0.2), v3(0.3, 1.5, 0.2), 1));
    let (lm, _) = run(&s, &cfg());
    let (l0, _, _) = lm.output();
    let at = |x: usize, y: usize| l0[y * 64 + x].lum();
    for j in 1..20 {
        // both charts store the same line x = 0: last column of one, first column of the other
        let (a, b) = (at(2 + 16, 2 + j), at(30, 30 + j));
        assert!((a / b - 1.0).abs() < 1e-3, "row {j}: {a} vs {b}");
        assert!(a > 0.1);
    }
}

#[test]
fn light_does_not_leak_under_a_wall() {
    // two rooms on one floor: bright on the left, no light at all on the right
    let mut s = scene(vec![mat("grey", 0.5, 0.0), mat("lamp", 0.0, 20.0)]);
    s.lm = JLightmap { width: 64, height: 32 };
    s.meshes.push(chart(floor(-2.0, 2.0, -0.8, 0.8, 0.0, 0), 64.0, [2.0, 2.0], [59.0, 21.0]));
    s.meshes[0].uv1.iter_mut().for_each(|u| u[1] *= 2.0);
    s.meshes.push(cube(Role::Occluder, v3(-2.0, -0.0001, -0.8), v3(2.0, 2.0, 0.8), 0, true));
    // the floor of the shell is the chart itself
    s.meshes[1].idx.drain(6..8);
    s.meshes[1].mat.drain(6..8);
    s.meshes.push(cube(Role::Occluder, v3(-0.05, -0.05, -0.85), v3(0.05, 2.05, 0.85), 0, false));
    s.meshes.push(quad(Role::Occluder, v3(-1.4, 1.95, -0.3), v3(-0.8, 1.95, -0.3), v3(-0.8, 1.95, 0.3), v3(-1.4, 1.95, 0.3), 1));
    let (lm, w) = run(&s, &cfg());
    let (l0, _, ok) = lm.output();
    let (mut lit, mut dark) = (0, 0);
    for t in &lm.texels {
        if ok[t.at as usize] != 1 {
            continue;
        }
        let l = l0[t.at as usize].lum();
        if t.p.x > 0.09 {
            assert!(l < 1e-3, "leak at {:?}: {l}", t.p);
            dark += 1;
        } else if t.p.x < -0.09 {
            assert!(l > 0.05, "dark at {:?}: {l}", t.p);
            lit += 1;
        }
    }
    assert!(lit > 400 && dark > 400, "{lit} {dark}");
    // the volume must not leak either
    s.volume = JVolume { min: [-2.0, 0.0, -0.8], max: [2.0, 2.0, 0.8], dims: [10, 5, 4] };
    let l = Lights::new(&w, &[]);
    let v = volume::bake(&s, &w, &Tracer { w: &w, lights: &l, cache: None, near: 1.0, max_depth: 6 }, 256);
    for i in 0..v.l0.len() {
        let x = v.min.x + ((i % 10) as f32 + 0.5) * v.cell.x;
        assert_eq!(v.valid[i], 1);
        assert_eq!(v.l0[i].lum() > 1e-3, x < 0.0, "probe {i} at {x}: {}", v.l0[i].lum());
    }
    // light comes from above
    assert!(v.l1[2 + 10 * 1].y > 0.05, "{:?}", v.l1[12]);
}

#[test]
fn vertices_in_contact_with_the_floor_stay_lit() {
    // a post standing on a floor in the open: its bottom vertices lie in the floor plane
    let mut s = scene(vec![mat("grey", 0.5, 0.0)]);
    s.sky = Sky { zenith: V3::ONE, horizon: V3::ONE, ground: V3::ONE, map: None };
    s.meshes.push(quad(Role::Occluder, v3(-5.0, 0.0, 5.0), v3(5.0, 0.0, 5.0), v3(5.0, 0.0, -5.0), v3(-5.0, 0.0, -5.0), 0));
    let mut post = cube(Role::Vertex, v3(-0.1, 0.0, -0.1), v3(0.1, 1.0, 0.1), 0, false);
    post.vertex_offset = 3;
    s.meshes.push(post);
    let w = World::new(&s);
    let l = Lights::new(&w, &[]);
    let tr = Tracer { w: &w, lights: &l, cache: None, near: 1.0, max_depth: 8 };
    let vol = volume::bake(&s, &w, &tr, 64);
    let b = vertex::bake(&s, &w, &tr, &vol, &VertexCfg { base: 1024, max: 1024, ratio: 1.0, error: 0.01, smooth: true }, 27, &|_| {});
    assert_eq!(b.groups, 24);
    let m = &s.meshes[1];
    for v in 0..24 {
        let l = b.l0[3 + v].lum();
        let n = m.nrm[v];
        let want = if n.y > 0.5 {
            1.0
        } else if n.y < -0.5 {
            continue; // the hidden underside: anything plausible
        } else {
            // half sky (1), half floor (0.5 × what the floor gets: all of it but the post)
            0.5 + 0.5 * 0.5
        };
        assert!((l - want).abs() < 0.07, "vertex {v} n {n:?} p {:?}: {l} vs {want}", m.pos[v]);
    }
    assert_eq!(b.l0[0].lum(), 0.0);
}

#[test]
fn a_sheet_with_a_reversed_copy_is_one_two_sided_sheet() {
    let mut s = scene(vec![mat("grey", 0.5, 0.0)]);
    let a = floor(-1.0, 1.0, -1.0, 1.0, 1.0, 0);
    let mut b = a.clone();
    b.idx.iter_mut().for_each(|t| t.swap(1, 2));
    b.nrm.iter_mut().for_each(|n| *n = -*n);
    s.meshes.push(a);
    s.meshes.push(b);
    let w = World::new(&s);
    assert_eq!((w.pairs, w.tris.len()), (2, 2));
    assert!(w.material(0).two_sided);
    // seen from both sides nothing looks like the inside of a solid
    let up = v3(0.0, 1.0, 0.0);
    assert_eq!(crate::integrate::backface_ratio(&w, V3::ZERO, up, 64, 1), 0.0);
    assert_eq!(crate::integrate::backface_ratio(&w, up * 2.0, -up, 64, 1), 0.0);
}

#[test]
fn a_plate_under_a_glass_cover_is_lit_through_it() {
    let mut s = scene(vec![mat("grey", 0.5, 0.0), glass(0.8)]);
    s.sky = Sky { zenith: V3::ONE, horizon: V3::ONE, ground: V3::ONE, map: None };
    s.lm = JLightmap { width: 32, height: 32 };
    // the plate lies well inside a closed, one-sided glass block
    s.meshes.push(chart(floor(-0.5, 0.5, -0.5, 0.5, 0.05, 0), 32.0, [3.0, 3.0], [21.0, 21.0]));
    s.meshes.push(cube(Role::Occluder, v3(-0.8, 0.0, -0.8), v3(0.8, 0.12, 0.8), 1, false));
    let (lm, _) = run(&s, &cfg());
    let (l0, _, ok) = lm.output();
    for t in &lm.texels {
        assert_eq!(ok[t.at as usize], 1, "{:?}", t.p);
        // white sky, one pane: the ray leaves the block through a back face, which is free of charge
        let l = l0[t.at as usize].lum();
        assert!(l > 0.75, "{:?} {l}", t.p);
    }
}

/// L0 of the four vertices of mesh `k`, averaged.
fn vertex_light(s: &Scene, k: usize) -> f32 {
    let w = World::new(s);
    let l = Lights::new(&w, &s.lights);
    let cache = Cache::build(&w, &l, 20_000, 96, 48);
    let tr = Tracer { w: &w, lights: &l, cache: Some(&cache), near: 0.35, max_depth: 8 };
    let vol = volume::bake(s, &w, &tr, 64);
    let total = s.meshes.iter().filter(|m| m.role == Role::Vertex).map(|m| m.vertex_offset + m.pos.len()).max().unwrap();
    let b = vertex::bake(s, &w, &tr, &vol, &VertexCfg { base: 512, max: 1024, ratio: 0.75, error: 0.02, smooth: false }, total, &|_| {});
    let m = &s.meshes[k];
    (0..m.pos.len()).map(|v| b.l0[m.vertex_offset + v].lum()).sum::<f32>() / m.pos.len() as f32
}

/// A square metre held up horizontally in light that comes from above only; its receiving side looks down.
fn held_up(t: f32, thick: Option<f32>) -> Scene {
    let mut paper = mat("paper", 0.6, 0.0);
    paper.translucency = t;
    let mut s = scene(vec![paper]);
    s.sky = Sky { zenith: V3::ONE, horizon: V3::ONE, ground: V3::ZERO, map: Some((1, 2, vec![V3::ONE, V3::ZERO])) };
    match thick {
        None => s.meshes.push(quad(Role::Vertex, v3(-0.5, 1.0, -0.5), v3(0.5, 1.0, -0.5), v3(0.5, 1.0, 0.5), v3(-0.5, 1.0, 0.5), 0)),
        Some(d) => {
            let c = cube(Role::Occluder, v3(-0.5, 1.0, -0.5), v3(0.5, 1.0 + d, 0.5), 0, false);
            // the lower face is the receiver, the rest closes the body
            let mut low = quad(Role::Vertex, c.pos[12], c.pos[13], c.pos[14], c.pos[15], 0);
            low.name = "low".into();
            let mut rest = c;
            rest.idx.drain(6..8);
            rest.mat.drain(6..8);
            s.meshes.push(low);
            s.meshes.push(rest);
        }
    }
    s
}

#[test]
fn light_comes_through_paper_but_not_through_a_cushion() {
    let opaque = vertex_light(&held_up(0.0, None), 0);
    let sheet = vertex_light(&held_up(0.4, None), 0);
    let shell = vertex_light(&held_up(0.4, Some(0.004)), 0);
    let solid = vertex_light(&held_up(0.4, Some(0.3)), 0);
    // the sky map is bilinear: a little of the bright half also arrives from below
    assert!((sheet - (0.6 * opaque + 0.4)).abs() < 0.09, "{opaque} {sheet}");
    assert!((shell - sheet).abs() < 0.05, "{sheet} {shell}");
    assert!((solid - opaque).abs() < 0.05, "{opaque} {solid}");
}

#[test]
fn a_curtain_passes_light_into_the_room() {
    // closed white room with one opening; a curtain hangs in it
    let build = |t: f32| {
        let mut cloth = mat("curtain", 0.7, 0.0);
        cloth.translucency = t;
        cloth.two_sided = true;
        let mut s = scene(vec![mat("white", 0.7, 0.0), cloth]);
        s.sky = Sky { zenith: V3::ONE, horizon: V3::ONE, ground: V3::ONE, map: None };
        s.lm = JLightmap { width: 48, height: 48 };
        let mut room = cube(Role::Occluder, v3(-2.0, 0.0, -2.0), v3(2.0, 3.0, 2.0), 0, true);
        // leave out the wall at +x and the floor (the floor is the receiver)
        room.idx.drain(6..8);
        room.mat.drain(6..8);
        room.idx.drain(0..2);
        room.mat.drain(0..2);
        s.meshes.push(room);
        s.meshes.push(chart(floor(-2.0, 2.0, -2.0, 2.0, 0.0, 0), 48.0, [3.0, 3.0], [41.0, 41.0]));
        s.meshes.push(quad(Role::Occluder, v3(1.99, 0.0, -2.0), v3(1.99, 0.0, 2.0), v3(1.99, 3.0, 2.0), v3(1.99, 3.0, -2.0), 1));
        s
    };
    let mean = |s: &Scene| {
        let (lm, _) = run(s, &cfg());
        lm.values.iter().map(|v| v.l0.lum()).sum::<f32>() / lm.values.len() as f32
    };
    let shut = mean(&build(0.0));
    let glowing = mean(&build(0.4));
    assert!(shut < 0.01, "{shut}");
    assert!(glowing > 0.05, "{glowing}");
}
