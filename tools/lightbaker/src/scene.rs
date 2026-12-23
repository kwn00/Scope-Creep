//! scene.json + scene.bin (docs/GRAPHICS.md §4) → ray-traceable world.
use crate::bvh::{Bvh, Class};
use crate::math::*;
use serde::Deserialize;
use std::path::Path;

#[derive(Deserialize, Clone, Copy, Debug)]
pub struct Ref {
    pub offset: usize,
    pub count: usize,
}
#[derive(Deserialize, Clone, Debug)]
pub struct JBounds {
    pub min: [f32; 3],
    pub max: [f32; 3],
}
#[derive(Deserialize, Clone, Copy, Debug)]
pub struct JLightmap {
    pub width: usize,
    pub height: usize,
}
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct JMaterial {
    pub name: String,
    pub albedo: [f32; 3],
    #[serde(default)]
    pub emissive: [f32; 3],
    #[serde(default)]
    pub transmission: [f32; 3],
    #[serde(default)]
    pub two_sided: bool,
    /// Share of the light that leaves a thin sheet on its other side (leaf, paper, lamp shade).
    #[serde(default)]
    pub translucency: f32,
}
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct JMesh {
    pub name: String,
    pub role: String,
    pub position: Ref,
    pub normal: Ref,
    pub uv1: Option<Ref>,
    pub index: Ref,
    pub material: Ref,
    pub vertex_offset: Option<usize>,
}
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct JSun {
    pub to_sun: [f32; 3],
    pub irradiance: [f32; 3],
    #[serde(default)]
    pub angular_radius: f32,
}
#[derive(Deserialize, Clone, Debug)]
pub struct JSkyMap {
    pub width: usize,
    pub height: usize,
    pub rgb: Ref,
}
#[derive(Deserialize, Clone, Debug)]
pub struct JSky {
    pub zenith: [f32; 3],
    pub horizon: [f32; 3],
    pub ground: [f32; 3],
    /// Optional equirect radiance map (what the windows really show); replaces the gradient.
    pub map: Option<JSkyMap>,
}
#[derive(Deserialize, Clone, Debug)]
pub struct JLight {
    pub kind: String,
    pub pos: [f32; 3],
    pub dir: Option<[f32; 3]>,
    pub right: Option<[f32; 3]>,
    pub size: Option<[f32; 2]>,
    pub color: [f32; 3],
    pub intensity: f32,
    /// Spot half angle in DEGREES (as in BakedLightDef).
    pub angle: Option<f32>,
    pub penumbra: Option<f32>,
    pub radius: Option<f32>,
    /// Shape of a spot's beam (lights.rs Profile).
    pub profile: Option<String>,
}
#[derive(Deserialize, Clone, Debug)]
pub struct JVolume {
    pub min: [f32; 3],
    pub max: [f32; 3],
    pub dims: [usize; 3],
}
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct JScene {
    #[serde(default)]
    pub version: u32,
    #[serde(default)]
    pub level_id: String,
    #[serde(default)]
    pub geom_hash: String,
    #[serde(default)]
    pub vertex_count: usize,
    pub bounds: JBounds,
    pub lightmap: JLightmap,
    pub materials: Vec<JMaterial>,
    pub meshes: Vec<JMesh>,
    pub sun: JSun,
    pub sky: JSky,
    #[serde(default)]
    pub lights: Vec<JLight>,
    pub volume: JVolume,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Role {
    Lightmap,
    Vertex,
    Occluder,
}

#[derive(Clone)]
pub struct Mesh {
    pub name: String,
    pub role: Role,
    pub pos: Vec<V3>,
    pub nrm: Vec<V3>,
    pub uv1: Vec<[f32; 2]>,
    pub idx: Vec<[u32; 3]>,
    pub mat: Vec<u16>,
    pub vertex_offset: usize,
}

#[derive(Clone, Debug)]
pub struct Mat {
    pub name: String,
    pub albedo: V3,
    pub emissive: V3,
    pub trans: V3,
    pub two_sided: bool,
    pub translucency: f32,
    pub class: Class,
}

#[derive(Clone)]
pub struct Sky {
    pub zenith: V3,
    pub horizon: V3,
    pub ground: V3,
    pub map: Option<(usize, usize, Vec<V3>)>,
}
impl Sky {
    /// Radiance arriving from direction `d` (unit).
    #[inline]
    pub fn eval(&self, d: V3) -> V3 {
        if let Some((w, h, px)) = &self.map {
            // u = 0.5 looks along -Z (yaw 0), rows run from the zenith down
            let u = 0.5 + d.x.atan2(-d.z) / std::f32::consts::TAU;
            let v = d.y.clamp(-1.0, 1.0).acos() / std::f32::consts::PI;
            let x = u * *w as f32 - 0.5;
            let y = (v * *h as f32 - 0.5).clamp(0.0, *h as f32 - 1.0);
            let (x0, y0) = (x.floor(), y.floor());
            let (fx, fy) = (x - x0, y - y0);
            let ix = |i: f32| (i as i64).rem_euclid(*w as i64) as usize;
            let (xa, xb) = (ix(x0), ix(x0 + 1.0));
            let (ya, yb) = (y0 as usize, (y0 as usize + 1).min(*h - 1));
            let at = |a: usize, b: usize| px[b * *w + a];
            return at(xa, ya).lerp(at(xb, ya), fx).lerp(at(xa, yb).lerp(at(xb, yb), fx), fy);
        }
        if d.y >= 0.0 {
            // the horizon band is thin: half way to the zenith colour at ~14 degrees
            let s = 1.0 - (-d.y * 2.8).exp();
            self.horizon.lerp(self.zenith, s / (1.0 - (-2.8f32).exp()))
        } else {
            self.horizon.lerp(self.ground, (-d.y * 5.0).min(1.0))
        }
    }
    /// Mean radiance over the cosine-weighted hemisphere around `n` (n = 0: whole sphere).
    pub fn mean(&self, n: V3) -> V3 {
        let mut s = V3::ZERO;
        let k = 256;
        for i in 0..k {
            let u = sobol2(i, 17);
            let d = if n.len2() > 0.0 { cosine_dir(n, u).0 } else { sphere_dir(u) };
            s += self.eval(d);
        }
        s / k as f32
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Sun {
    pub to_sun: V3,
    pub irradiance: V3,
    pub cos_radius: f32,
}

pub struct Scene {
    pub level: String,
    pub geom_hash: String,
    /// Slots of the vertex stream (0: derived from the meshes).
    pub vertex_count: usize,
    pub lm: JLightmap,
    pub bounds: Aabb,
    pub mats: Vec<Mat>,
    pub meshes: Vec<Mesh>,
    pub sun: Sun,
    pub sky: Sky,
    pub lights: Vec<JLight>,
    pub volume: JVolume,
}

fn f32s(bin: &[u8], r: Ref, comps: usize) -> Result<Vec<f32>, String> {
    // `count` counts scalars; `offset` is in elements of the same scalar type (4 bytes)
    let _ = comps;
    let a = r.offset * 4;
    let b = a + r.count * 4;
    if b > bin.len() {
        return Err(format!("array {r:?} exceeds scene.bin ({} bytes)", bin.len()));
    }
    Ok(bin[a..b].chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect())
}
fn to_v3(a: Vec<f32>) -> Vec<V3> {
    a.chunks_exact(3).map(|c| v3(c[0], c[1], c[2])).collect()
}

impl Scene {
    pub fn load(dir: &Path) -> Result<Scene, String> {
        let j: JScene = serde_json::from_slice(&std::fs::read(dir.join("scene.json")).map_err(|e| format!("scene.json: {e}"))?).map_err(|e| format!("scene.json: {e}"))?;
        let bin = std::fs::read(dir.join("scene.bin")).map_err(|e| format!("scene.bin: {e}"))?;
        let mut meshes = Vec::new();
        for m in &j.meshes {
            let role = match m.role.as_str() {
                "lightmap" => Role::Lightmap,
                "vertex" => Role::Vertex,
                "occluder" => Role::Occluder,
                r => return Err(format!("mesh {}: unknown role {r}", m.name)),
            };
            let a = m.index.offset * 4;
            let ib = bin.get(a..a + m.index.count * 4).ok_or("index out of range")?;
            let idx: Vec<u32> = ib.chunks_exact(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
            let a = m.material.offset * 2;
            let mb = bin.get(a..a + m.material.count * 2).ok_or("material out of range")?;
            let mat: Vec<u16> = mb.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            let mesh = Mesh {
                name: m.name.clone(),
                role,
                pos: to_v3(f32s(&bin, m.position, 3)?),
                nrm: to_v3(f32s(&bin, m.normal, 3)?),
                uv1: match m.uv1 {
                    Some(r) => f32s(&bin, r, 2)?.chunks_exact(2).map(|c| [c[0], c[1]]).collect(),
                    None => Vec::new(),
                },
                idx: idx.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect(),
                mat,
                vertex_offset: m.vertex_offset.unwrap_or(0),
            };
            let nv = mesh.pos.len();
            if mesh.nrm.len() != nv || mesh.mat.len() != mesh.idx.len() {
                return Err(format!("mesh {}: array sizes disagree", mesh.name));
            }
            let bad = mesh.pos.iter().chain(&mesh.nrm).filter(|v| !v.is_finite()).count() + mesh.uv1.iter().filter(|u| !u[0].is_finite() || !u[1].is_finite()).count();
            if bad > 0 {
                return Err(format!("mesh {}: {bad} vertices without a valid position, normal or lightmap coordinate", mesh.name));
            }
            if role == Role::Lightmap && mesh.uv1.len() != nv {
                return Err(format!("mesh {}: lightmap role without uv1", mesh.name));
            }
            if mesh.idx.iter().any(|t| t.iter().any(|&i| i as usize >= nv)) || mesh.mat.iter().any(|&k| k as usize >= j.materials.len()) {
                return Err(format!("mesh {}: index out of range", mesh.name));
            }
            meshes.push(mesh);
        }
        let mats = j
            .materials
            .iter()
            .map(|m| {
                let trans = V3::from(m.transmission);
                Mat {
                    name: m.name.clone(),
                    albedo: V3::from(m.albedo).max(V3::ZERO).min(V3::splat(0.95)),
                    emissive: V3::from(m.emissive).max(V3::ZERO),
                    trans,
                    two_sided: m.two_sided,
                    translucency: m.translucency.clamp(0.0, 0.6),
                    class: if m.name == "skyWindow" {
                        Class::Portal
                    } else if trans.max_comp() > 1e-3 {
                        Class::Filter
                    } else {
                        Class::Opaque
                    },
                }
            })
            .collect();
        let map = match &j.sky.map {
            Some(m) => Some((m.width, m.height, to_v3(f32s(&bin, m.rgb, 3)?))),
            None => None,
        };
        if let Some((w, h, px)) = &map {
            if px.len() != w * h {
                return Err("sky map size mismatch".into());
            }
        }
        Ok(Scene {
            level: j.level_id,
            geom_hash: j.geom_hash,
            vertex_count: j.vertex_count,
            lm: j.lightmap,
            bounds: Aabb { min: V3::from(j.bounds.min), max: V3::from(j.bounds.max) },
            mats,
            meshes,
            sun: Sun { to_sun: V3::from(j.sun.to_sun).norm(), irradiance: V3::from(j.sun.irradiance), cos_radius: j.sun.angular_radius.max(0.0).cos() },
            sky: Sky { zenith: V3::from(j.sky.zenith), horizon: V3::from(j.sky.horizon), ground: V3::from(j.sky.ground), map },
            lights: j.lights,
            volume: j.volume,
        })
    }
}

/// Everything the integrator needs, flattened per ray-tracing triangle.
pub struct World {
    /// Coincident back-to-back triangles that were merged into two-sided ones.
    pub pairs: usize,
    pub tris: Vec<[V3; 3]>,
    pub gn: Vec<V3>,
    pub mat: Vec<u16>,
    /// (mesh, triangle) each tracing triangle came from (large emitters are subdivided).
    pub src: Vec<(u32, u32)>,
    pub mats: Vec<Mat>,
    pub bvh: Bvh,
    pub sky: Sky,
    pub sun: Sun,
    /// Per triangle: how light gets through. Negative: it does not; 0: single sheet; else the thickness (m) of a
    /// thin shell whose other surface lies that far behind.
    pub thru: Vec<f32>,
}

/// Translucent things thicker than this are solid (a cushion made of the same cloth as a curtain).
const THIN: f32 = 0.03;

/// Longest edge (m) of emitting triangles after subdivision: the light tree can then favour near parts.
const EMITTER_EDGE: f32 = 1.3;

impl World {
    pub fn new(scene: &Scene) -> World {
        let mut tris = Vec::new();
        let mut mat = Vec::new();
        let mut src = Vec::new();
        for (mi, m) in scene.meshes.iter().enumerate() {
            for (ti, t) in m.idx.iter().enumerate() {
                let p = [m.pos[t[0] as usize], m.pos[t[1] as usize], m.pos[t[2] as usize]];
                let a2 = (p[1] - p[0]).cross(p[2] - p[0]).len();
                if !(a2 > 1e-12) {
                    continue;
                }
                let k = m.mat[ti];
                let mm = &scene.mats[k as usize];
                let light = mm.class != Class::Opaque && mm.trans.max_comp() > 0.4 || mm.class == Class::Portal || mm.emissive.max_comp() > 0.0;
                let mut stack = vec![p];
                while let Some(q) = stack.pop() {
                    let e = [(q[1] - q[0]).len(), (q[2] - q[1]).len(), (q[0] - q[2]).len()];
                    let i = if e[0] >= e[1] && e[0] >= e[2] { 0 } else if e[1] >= e[2] { 1 } else { 2 };
                    if light && e[i] > EMITTER_EDGE {
                        let c = (q[i] + q[(i + 1) % 3]) * 0.5;
                        let o = q[(i + 2) % 3];
                        stack.push([q[i], c, o]);
                        stack.push([c, q[(i + 1) % 3], o]);
                    } else {
                        tris.push(q);
                        mat.push(k);
                        src.push((mi as u32, ti as u32));
                    }
                }
            }
        }
        let mut mats = scene.mats.clone();
        let pairs = merge_back_to_back(&mut tris, &mut mat, &mut src, &mut mats);
        let gn = tris.iter().map(|t| (t[1] - t[0]).cross(t[2] - t[0]).norm()).collect();
        let class = mat.iter().map(|&k| mats[k as usize].class).collect();
        let bvh = Bvh::new(&tris, class);
        let mut w = World { tris, gn, mat, src, mats, bvh, sky: scene.sky.clone(), sun: scene.sun, pairs, thru: Vec::new() };
        w.thru = w.measure_sheets();
        w
    }

    /// What lies behind every translucent triangle?
    fn measure_sheets(&self) -> Vec<f32> {
        use rayon::prelude::*;
        (0..self.tris.len())
            .into_par_iter()
            .map(|i| {
                let m = &self.mats[self.mat[i] as usize];
                if m.translucency <= 0.0 || m.class != Class::Opaque {
                    return -1.0;
                }
                if m.two_sided {
                    return 0.0;
                }
                let t = &self.tris[i];
                let n = -self.gn[i];
                let (mut sheet, mut shell, mut sum) = (0, 0, 0.0);
                for b in [[0.34, 0.33, 0.33], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8]] {
                    let p = t[0] * b[0] + t[1] * b[1] + t[2] * b[2];
                    let mut f = crate::bvh::Filters::new();
                    let h = self.bvh.trace(p + n * 2e-4, n, 0.0, 4.0, &mut f);
                    if !h.some() || (h.front && h.t > THIN) {
                        sheet += 1; // air behind it
                    } else if !h.front && h.t <= THIN {
                        shell += 1; // comes out of the other surface of a thin shell
                        sum += h.t;
                    } // else: a solid, or something lies right behind it
                }
                if sheet >= 3 {
                    0.0
                } else if shell >= 3 {
                    (sum / shell as f32).max(1e-4)
                } else {
                    -1.0
                }
            })
            .collect()
    }
    #[inline(always)]
    pub fn material(&self, tri: u32) -> &Mat {
        &self.mats[self.mat[tri as usize] as usize]
    }
}

/// Models fake two-sided sheets with a reversed copy in the same place. A ray would hit either of the two
/// at random (light lost, surfaces taken for buried): keep one and make it two-sided.
fn merge_back_to_back(tris: &mut Vec<[V3; 3]>, mat: &mut Vec<u16>, src: &mut Vec<(u32, u32)>, mats: &mut Vec<Mat>) -> usize {
    use std::collections::HashMap;
    let q = |p: V3| [(p.x * 8000.0).round() as i32, (p.y * 8000.0).round() as i32, (p.z * 8000.0).round() as i32];
    let mut seen: HashMap<[[i32; 3]; 3], u32> = HashMap::with_capacity(tris.len());
    let mut drop = vec![false; tris.len()];
    let mut two: HashMap<u16, u16> = HashMap::new();
    let mut n = 0;
    for i in 0..tris.len() {
        let mut k = tris[i].map(q);
        k.sort_unstable();
        let j = match seen.entry(k) {
            std::collections::hash_map::Entry::Vacant(e) => {
                e.insert(i as u32);
                continue;
            }
            std::collections::hash_map::Entry::Occupied(e) => *e.get() as usize,
        };
        let g = |t: &[V3; 3]| (t[1] - t[0]).cross(t[2] - t[0]);
        let (a, b) = (&mats[mat[i] as usize], &mats[mat[j] as usize]);
        if a.class != b.class || a.translucency != b.translucency || (a.emissive - b.emissive).len() > 1e-3 || mats.len() >= 65535 {
            continue;
        }
        drop[i] = true;
        if g(&tris[i]).dot(g(&tris[j])) < 0.0 && !b.two_sided {
            let m = mat[j];
            mat[j] = *two.entry(m).or_insert_with(|| {
                mats.push(Mat { two_sided: true, ..mats[m as usize].clone() });
                mats.len() as u16 - 1
            });
            n += 1;
        }
    }
    let mut keep = drop.iter();
    tris.retain(|_| !*keep.next().unwrap());
    let mut keep = drop.iter();
    mat.retain(|_| !*keep.next().unwrap());
    let mut keep = drop.iter();
    src.retain(|_| !*keep.next().unwrap());
    n
}
