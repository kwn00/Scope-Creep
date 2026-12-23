//! Radiosity cache: surfaces are hashed into cells (position grid × normal bin). Every cell shoots its
//! hemisphere once, remembers which cells the rays reached, and then all bounces are solved by iterating
//! on that sparse matrix, so light converges to the full multi-bounce solution without more rays.
//! Final gathering (integrate.rs) looks reflected light up here.
use crate::bvh::{Class, NO_HIT};
use crate::integrate::{Tracer, EPS};
use crate::lights::Lights;
use crate::math::*;
use crate::scene::World;
use rayon::prelude::*;

#[derive(Clone, Copy, Default)]
pub struct Cell {
    /// Indirect + emitters + sky, as irradiance / π (without the sun's direct part).
    pub l0: V3,
    /// Mean direct sun, same unit.
    pub sun: V3,
    /// The sun's edge crosses the cell: trace it exactly instead of using the mean.
    pub sun_mixed: bool,
    pub dead: bool,
}

pub struct Cache {
    /// Edge of a cell in metres.
    pub size: f32,
    mask: usize,
    table: Vec<(u64, u32)>,
    pub cells: Vec<Cell>,
    pub iterations: u32,
}

const ORIGIN: V3 = v3(511.93712, 511.88344, 511.96131);

#[inline(always)]
fn normal_bin(n: V3) -> u64 {
    let a = v3(n.x.abs(), n.y.abs(), n.z.abs());
    let (f, u, v, m) = if a.x >= a.y && a.x >= a.z {
        (if n.x > 0.0 { 0 } else { 1 }, n.y, n.z, a.x)
    } else if a.y >= a.z {
        (if n.y > 0.0 { 2 } else { 3 }, n.x, n.z, a.y)
    } else {
        (if n.z > 0.0 { 4 } else { 5 }, n.x, n.y, a.z)
    };
    // three bins per axis, so axis-aligned normals sit in the middle of one
    let q = |x: f32| ((x / m * 1.5 + 1.5) as i32).clamp(0, 2) as u64;
    f * 9 + q(u) * 3 + q(v)
}

impl Cache {
    #[inline(always)]
    fn key(size: f32, p: V3, n: V3) -> u64 {
        let q = (p + ORIGIN) / size;
        (((q.x as i64 as u64) & 0x3ffff) << 42) | (((q.y as i64 as u64) & 0x3ffff) << 24) | (((q.z as i64 as u64) & 0x3ffff) << 6) | normal_bin(n)
    }
    #[inline(always)]
    fn slot(key: u64) -> usize {
        let mut h = key.wrapping_mul(0x9e37_79b9_7f4a_7c15);
        h ^= h >> 32;
        h as usize
    }
    #[inline(always)]
    fn find(&self, p: V3, n: V3) -> Option<u32> {
        let key = Cache::key(self.size, p, n);
        let mut i = Cache::slot(key) & self.mask;
        loop {
            let (k, v) = self.table[i];
            if v == u32::MAX {
                return None;
            }
            if k == key {
                return Some(v);
            }
            i = (i + 1) & self.mask;
        }
    }
    /// Cell at a surface point; the point is jittered by half a cell in the surface plane so averages of
    /// many lookups are smooth instead of blocky.
    #[inline]
    pub fn lookup(&self, p: V3, n: V3, rng: &mut Rng) -> Option<&Cell> {
        self.lookup_index(p, n, rng).map(|i| &self.cells[i as usize])
    }
    #[inline]
    fn lookup_index(&self, p: V3, n: V3, rng: &mut Rng) -> Option<u32> {
        // cells were made from points on the surface: undo the ray offset
        let p = p - n * EPS;
        let (t, b) = basis(n);
        let q = p + t * ((rng.f() - 0.5) * self.size) + b * ((rng.f() - 0.5) * self.size);
        if let Some(i) = self.find(q, n) {
            if !self.cells[i as usize].dead {
                return Some(i);
            }
        }
        match self.find(p, n) {
            Some(i) if !self.cells[i as usize].dead => Some(i),
            _ => None,
        }
    }

    /// Mean L0 over live cells (diagnostics).
    pub fn mean_lum(&self) -> f32 {
        let (s, n) = self.cells.iter().filter(|c| !c.dead).fold((0.0f64, 0u32), |(s, n), c| (s + (c.l0 + c.sun).lum() as f64, n + 1));
        (s / n.max(1) as f64) as f32
    }

    pub fn build(w: &World, lights: &Lights, target_cells: usize, rays: u32, light_samples: u32) -> Cache {
        // 1. points on every surface that reflects light
        let area: f64 = (0..w.tris.len())
            .into_par_iter()
            .map(|i| {
                let t = &w.tris[i];
                ((t[1] - t[0]).cross(t[2] - t[0]).len() * 0.5) as f64
            })
            .sum();
        let mut size = ((area / target_cells as f64).sqrt() as f32 * 1.5).clamp(0.12, 0.5);
        let mut points: Vec<(u64, V3, V3)>;
        loop {
            let density = 7.0 / (size * size);
            points = (0..w.tris.len())
                .into_par_iter()
                .flat_map_iter(|i| {
                    let m = &w.mats[w.mat[i] as usize];
                    let skip = m.class == Class::Portal || (m.class == Class::Filter && m.albedo.max_comp() < 0.05) || m.albedo.max_comp() <= 0.0;
                    let t = w.tris[i];
                    let a = (t[1] - t[0]).cross(t[2] - t[0]).len() * 0.5;
                    let n = if skip { 0 } else { ((a * density).ceil() as u32).clamp(1, 60000) };
                    let gn = w.gn[i];
                    let two = m.two_sided || w.thru[i] == 0.0;
                    (0..n).flat_map(move |k| {
                        let u = if n == 1 { [0.45, 0.5] } else { sobol2(k, i as u32) };
                        let s = u[0].sqrt();
                        let p = t[0] * (1.0 - s) + t[1] * (s * (1.0 - u[1])) + t[2] * (s * u[1]);
                        let a = Some((Cache::key(size, p, gn), p, gn));
                        let b = if two { Some((Cache::key(size, p, -gn), p, -gn)) } else { None };
                        a.into_iter().chain(b)
                    })
                })
                .collect();
            points.par_sort_unstable_by_key(|x| x.0);
            let n = points.windows(2).filter(|x| x[0].0 != x[1].0).count() + 1;
            if n <= target_cells * 3 / 2 || size >= 0.5 {
                break;
            }
            size = (size * 1.25).min(0.5);
        }
        let mut start: Vec<u32> = Vec::new();
        for i in 0..points.len() {
            if i == 0 || points[i].0 != points[i - 1].0 {
                start.push(i as u32);
            }
        }
        start.push(points.len() as u32);
        let n = start.len() - 1;
        let cap = (n * 2).next_power_of_two().max(16);
        let mut table = vec![(0u64, u32::MAX); cap];
        for c in 0..n {
            let key = points[start[c] as usize].0;
            let mut i = Cache::slot(key) & (cap - 1);
            while table[i].1 != u32::MAX {
                i = (i + 1) & (cap - 1);
            }
            table[i] = (key, c as u32);
        }
        let mut cache = Cache { size, mask: cap - 1, table, cells: vec![Cell::default(); n], iterations: 0 };
        if points.is_empty() {
            return cache;
        }

        // 2. rays: direct light per cell, and the links to the cells that light it indirectly
        const NONE: u32 = u32::MAX;
        let mut links = vec![(NONE, [0u8; 4]); n * rays as usize];
        let tracer = Tracer { w, lights, cache: None, near: f32::INFINITY, max_depth: 0 };
        let cells: Vec<Cell> = links
            .par_chunks_mut(rays as usize)
            .enumerate()
            .map(|(c, out)| {
                let pts = &points[start[c] as usize..start[c + 1] as usize];
                let mut rng = Rng::new(c as u32, 0xcafe);
                // up to 24 start points, those buried in other solids dropped
                let k = pts.len().min(24);
                let mut good: Vec<(V3, V3)> = Vec::with_capacity(k);
                for j in 0..k {
                    let (_, p, g) = pts[j * pts.len() / k];
                    let o = p + g * EPS;
                    if crate::integrate::backface_ratio(w, o, g, 6, c as u32 ^ (j as u32) << 20) < 0.5 {
                        good.push((o, g));
                    }
                }
                if good.is_empty() {
                    return Cell { dead: true, ..Default::default() };
                }
                let seed = hash32(c as u32 ^ 0x77aa);
                let ratio = light_samples as f32 / rays as f32;
                let mut l0 = V3::ZERO;
                for i in 0..rays {
                    let (o, g) = good[i as usize % good.len()];
                    let (d, cz) = cosine_dir(g, sobol2(i, seed));
                    let pb = cz / std::f32::consts::PI;
                    let h = tracer.cast(o, d, &mut rng);
                    l0 += tracer.emitted(&h, o, g, d, pb, ratio);
                    if h.hit.tri != NO_HIT {
                        let m = w.material(h.hit.tri);
                        if (h.hit.front || m.two_sided) && m.class != Class::Portal {
                            let gn = w.gn[h.hit.tri as usize];
                            let gn = if h.hit.front { gn } else { -gn };
                            let (q, gn) = tracer.side(h.hit.tri, o + d * h.hit.t, gn, &mut rng);
                            if let Some(l) = cache.find_near(q - gn * EPS, gn) {
                                let k = m.albedo * h.tint.min(V3::ONE);
                                let q = |x: f32| (x.sqrt() * 255.0 + 0.5) as u8;
                                out[i as usize] = (l, [q(k.x), q(k.y), q(k.z), 0]);
                            }
                        }
                    }
                }
                l0 /= rays as f32;
                let mut e = V3::ZERO;
                for i in 0..light_samples {
                    let (o, g) = good[i as usize % good.len()];
                    let s = sobol2(i, seed ^ 0x11);
                    if let Some((l, _, _)) = tracer.emitter(o, g, s[0], sobol2(i, seed ^ 0x22), 1.0 / ratio) {
                        e += l;
                    }
                    let s = sobol2(i, seed ^ 0x44);
                    if let Some((l, _, _)) = tracer.lamp(o, g, s[0], sobol2(i, seed ^ 0x55)) {
                        e += l;
                    }
                }
                l0 += e / (light_samples.max(1) as f32 * std::f32::consts::PI);
                let ns = 32;
                let mut sun = V3::ZERO;
                let mut lit = 0;
                for i in 0..ns {
                    let (o, g) = good[i as usize % good.len()];
                    let s = tracer.sun(o, g, sobol2(i, seed ^ 0x33));
                    lit += (s.max_comp() > 0.0) as u32;
                    sun += s;
                }
                Cell { l0, sun: sun / (ns as f32 * std::f32::consts::PI), sun_mixed: lit > 0 && lit < ns, dead: false }
            })
            .collect();

        // 3. bounces: L = D + M L until nothing changes any more
        let total0: f64 = cells.iter().map(|c| (c.l0 + c.sun).lum() as f64).sum::<f64>().max(1e-9);
        let mut cur: Vec<V3> = cells.iter().map(|c| c.l0 + c.sun).collect();
        let src: Vec<V3> = cur.clone();
        let mut dec = [0.0f32; 256];
        for (i, d) in dec.iter_mut().enumerate() {
            *d = (i as f32 / 255.0).powi(2);
        }
        let mut iterations = 0;
        for _ in 0..80 {
            let next: Vec<V3> = links
                .par_chunks(rays as usize)
                .enumerate()
                .map(|(c, ls)| {
                    let mut s = V3::ZERO;
                    for (l, k) in ls {
                        if *l != NONE {
                            s += cur[*l as usize] * v3(dec[k[0] as usize], dec[k[1] as usize], dec[k[2] as usize]);
                        }
                    }
                    src[c] + s / rays as f32
                })
                .collect();
            let delta: f64 = next.iter().zip(&cur).map(|(a, b)| (a.lum() - b.lum()).abs() as f64).sum();
            let total: f64 = next.iter().map(|a| a.lum() as f64).sum::<f64>().max(total0);
            cur = next;
            iterations += 1;
            if delta < total * 1e-4 {
                break;
            }
        }
        // 4. every texel of a wall sees the same few cells of the ceiling next to it, so their noise shows up
        // as clouds no amount of gathering removes: average neighbours in the plane that nearly agree
        let mut val: Vec<V3> = cells.iter().enumerate().map(|(i, c)| cur[i] - c.sun).collect();
        let mid: Vec<(V3, V3)> = (0..n)
            .map(|c| {
                let pts = &points[start[c] as usize..start[c + 1] as usize];
                (pts.iter().fold(V3::ZERO, |a, p| a + p.1) / pts.len() as f32, pts[0].2)
            })
            .collect();
        for _ in 0..3 {
            val = (0..n)
                .into_par_iter()
                .with_min_len(512)
                .map(|c| {
                    if cells[c].dead {
                        return val[c];
                    }
                    let (p, g) = mid[c];
                    let (t, b) = basis(g);
                    let l = val[c].lum();
                    let (mut s, mut w) = (val[c], 1.0f32);
                    for (x, y) in [(1.0, 0.0), (-1.0, 0.0), (0.0, 1.0), (0.0, -1.0), (1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0)] {
                        if let Some(j) = cache.find(p + t * (x * size) + b * (y * size), g) {
                            if j as usize != c && !cells[j as usize].dead {
                                let d = (val[j as usize].lum() - l) / (0.2 * l + 1e-3);
                                let k = (-d * d).exp() * if x * y == 0.0 { 1.0 } else { 0.7 };
                                s += val[j as usize] * k;
                                w += k;
                            }
                        }
                    }
                    s / w
                })
                .collect();
        }
        cache.cells = cells.iter().enumerate().map(|(i, c)| Cell { l0: val[i], ..*c }).collect();
        cache.iterations = iterations;
        cache
    }

    /// Exact cell of a surface point, tolerating rounding at cell borders.
    #[inline]
    fn find_near(&self, p: V3, n: V3) -> Option<u32> {
        if let Some(i) = self.find(p, n) {
            return Some(i);
        }
        let (t, b) = basis(n);
        let h = self.size * 0.5;
        for (x, y) in [(h, 0.0), (-h, 0.0), (0.0, h), (0.0, -h)] {
            if let Some(i) = self.find(p + t * x + b * y, n) {
                return Some(i);
            }
        }
        None
    }
}
