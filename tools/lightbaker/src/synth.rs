//! Hand-made scenes for the unit tests.
use crate::bvh::Class;
use crate::math::*;
use crate::scene::*;

pub fn mat(name: &str, albedo: f32, emissive: f32) -> Mat {
    Mat {
        name: name.into(),
        albedo: V3::splat(albedo),
        emissive: V3::splat(emissive),
        trans: V3::ZERO,
        two_sided: false,
        translucency: 0.0,
        class: if name == "skyWindow" { Class::Portal } else { Class::Opaque },
    }
}
pub fn glass(t: f32) -> Mat {
    Mat { name: "glass".into(), albedo: V3::ZERO, emissive: V3::ZERO, trans: V3::splat(t), two_sided: false, translucency: 0.0, class: Class::Filter }
}

pub fn scene(mats: Vec<Mat>) -> Scene {
    Scene {
        level: "synthetic".into(),
        geom_hash: "0".into(),
        vertex_count: 0,
        lm: JLightmap { width: 4, height: 4 },
        bounds: Aabb { min: V3::splat(-10.0), max: V3::splat(10.0) },
        mats,
        meshes: Vec::new(),
        sun: Sun { to_sun: v3(0.0, 1.0, 0.0), irradiance: V3::ZERO, cos_radius: 1.0 },
        sky: Sky { zenith: V3::ZERO, horizon: V3::ZERO, ground: V3::ZERO, map: None },
        lights: Vec::new(),
        volume: JVolume { min: [0.0; 3], max: [1.0; 3], dims: [2, 2, 2] },
    }
}

/// Quad a-b-c-d (counter-clockwise seen from its front).
pub fn quad(role: Role, a: V3, b: V3, c: V3, d: V3, mat: u16) -> Mesh {
    let n = (b - a).cross(c - a).norm();
    Mesh {
        name: "quad".into(),
        role,
        pos: vec![a, b, c, d],
        nrm: vec![n; 4],
        uv1: vec![[0.0; 2]; 4],
        idx: vec![[0, 1, 2], [0, 2, 3]],
        mat: vec![mat; 2],
        vertex_offset: 0,
    }
}

/// Box from `lo` to `hi`; `inward` flips it into a room.
pub fn cube(role: Role, lo: V3, hi: V3, mat: u16, inward: bool) -> Mesh {
    let p = |x: usize, y: usize, z: usize| v3([lo.x, hi.x][x], [lo.y, hi.y][y], [lo.z, hi.z][z]);
    let faces = [
        [p(1, 0, 1), p(1, 0, 0), p(1, 1, 0), p(1, 1, 1)],
        [p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)],
        [p(0, 1, 1), p(1, 1, 1), p(1, 1, 0), p(0, 1, 0)],
        [p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)],
        [p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)],
        [p(1, 0, 0), p(0, 0, 0), p(0, 1, 0), p(1, 1, 0)],
    ];
    let mut m = Mesh { name: "cube".into(), role, pos: vec![], nrm: vec![], uv1: vec![], idx: vec![], mat: vec![], vertex_offset: 0 };
    for f in faces {
        let q = if inward { quad(role, f[0], f[3], f[2], f[1], mat) } else { quad(role, f[0], f[1], f[2], f[3], mat) };
        let o = m.pos.len() as u32;
        m.pos.extend(q.pos);
        m.nrm.extend(q.nrm);
        m.uv1.extend(q.uv1);
        m.mat.extend(q.mat);
        m.idx.extend(q.idx.iter().map(|t| [t[0] + o, t[1] + o, t[2] + o]));
    }
    m
}

/// Irradiance at `p` (normal `n`) from a uniformly emitting polygon (Lambert's formula). The polygon must
/// lie entirely above the horizon.
pub fn polygon_irradiance(p: V3, n: V3, poly: &[V3], l: f32) -> f32 {
    let mut s = V3::ZERO;
    for i in 0..poly.len() {
        let a = (poly[i] - p).norm();
        let b = (poly[(i + 1) % poly.len()] - p).norm();
        let g = a.dot(b).clamp(-1.0, 1.0).acos();
        s += a.cross(b).norm() * g;
    }
    (l * 0.5 * s.dot(n)).abs()
}
