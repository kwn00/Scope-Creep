//! Lightmap receivers: conservative chart rasterisation, buried-texel detection, adaptive gathering,
//! a statistical denoiser that works on real surfaces (not on atlas neighbours, so coplanar pieces stay
//! seamless) and dilation into buried and padding texels.
use crate::bvh::Filters;
use crate::integrate::{backface_ratio, gather, Accum, Tracer, EPS};
use crate::math::*;
use crate::scene::{Mesh, Role, Scene, World};
use rayon::prelude::*;
use std::collections::HashMap;

/// Footprint strata per axis.
const S: usize = 4;
const ALL: u16 = 0xffff;

#[derive(Clone, Copy)]
pub struct Texel {
    pub at: u32,
    /// World position of the texel centre and its change per texel along x / y.
    pub p: V3,
    pub du: V3,
    pub dv: V3,
    pub n: V3,
    pub chart: u32,
    /// Strata of the footprint that see the room (bit y*4+x).
    pub mask: u16,
}

#[derive(Clone, Copy, Default)]
pub struct Value {
    pub l0: V3,
    pub dir: V3,
    /// Variance of the mean luminance.
    pub var: f32,
    pub samples: u32,
}

pub struct Lightmap {
    pub w: usize,
    pub h: usize,
    pub texels: Vec<Texel>,
    pub values: Vec<Value>,
    pub charts: usize,
    pub overlaps: usize,
}

pub struct GatherCfg {
    pub base: u32,
    pub max: u32,
    pub ratio: f32,
    /// Target relative standard error before denoising.
    pub error: f32,
    pub denoise: bool,
}

struct UvTri {
    q: [[f32; 2]; 3],
    mesh: u32,
    tri: u32,
}

fn bary(q: &[[f32; 2]; 3], x: f32, y: f32) -> [f32; 3] {
    let d = |a: [f32; 2], b: [f32; 2], px: f32, py: f32| (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
    let area = d(q[0], q[1], q[2][0], q[2][1]);
    let k = 1.0 / area;
    let a = d(q[1], q[2], x, y) * k;
    let b = d(q[2], q[0], x, y) * k;
    [a, b, 1.0 - a - b]
}

/// Does the box [x,x+1]×[y,y+1] (shrunk by a hair) touch the triangle?
fn overlaps(q: &[[f32; 2]; 3], x: f32, y: f32) -> bool {
    let e = 2e-3;
    let (x0, x1, y0, y1) = (x + e, x + 1.0 - e, y + e, y + 1.0 - e);
    let mn = |i: usize| q[0][i].min(q[1][i]).min(q[2][i]);
    let mx = |i: usize| q[0][i].max(q[1][i]).max(q[2][i]);
    if mx(0) < x0 || mn(0) > x1 || mx(1) < y0 || mn(1) > y1 {
        return false;
    }
    let area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
    let s = area.signum();
    for i in 0..3 {
        let (a, b) = (q[i], q[(i + 1) % 3]);
        let (nx, ny) = (-(b[1] - a[1]) * s, (b[0] - a[0]) * s);
        // box corner furthest inside this edge
        let cx = if nx > 0.0 { x1 } else { x0 };
        let cy = if ny > 0.0 { y1 } else { y0 };
        if (cx - a[0]) * nx + (cy - a[1]) * ny < 0.0 {
            return false;
        }
    }
    true
}

impl Lightmap {
    pub fn rasterise(scene: &Scene) -> Lightmap {
        let (w, h) = (scene.lm.width, scene.lm.height);
        let mut tris: Vec<UvTri> = Vec::new();
        for (mi, m) in scene.meshes.iter().enumerate() {
            if m.role != Role::Lightmap {
                continue;
            }
            for (ti, t) in m.idx.iter().enumerate() {
                let q = t.map(|i| [m.uv1[i as usize][0] * w as f32, m.uv1[i as usize][1] * h as f32]);
                let a = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
                let p = t.map(|i| m.pos[i as usize]);
                if a.abs() < 1e-6 || (p[1] - p[0]).cross(p[2] - p[0]).len() < 1e-10 {
                    continue; // hidden faces share a zero-area chart
                }
                tris.push(UvTri { q, mesh: mi as u32, tri: ti as u32 });
            }
        }
        // charts = triangles connected through shared atlas points
        let mut parent: Vec<u32> = (0..tris.len() as u32).collect();
        fn root(p: &mut [u32], mut i: u32) -> u32 {
            while p[i as usize] != i {
                p[i as usize] = p[p[i as usize] as usize];
                i = p[i as usize];
            }
            i
        }
        let mut seen: HashMap<(i32, i32), u32> = HashMap::with_capacity(tris.len() * 2);
        for i in 0..tris.len() {
            for c in tris[i].q {
                let k = ((c[0] * 64.0).round() as i32, (c[1] * 64.0).round() as i32);
                let j = *seen.entry(k).or_insert(i as u32);
                let (a, b) = (root(&mut parent, i as u32), root(&mut parent, j));
                parent[a.max(b) as usize] = a.min(b);
            }
        }
        let chart: Vec<u32> = (0..tris.len() as u32).map(|i| root(&mut parent, i)).collect();
        let charts = chart.iter().enumerate().filter(|(i, c)| *i as u32 == **c).count();

        let mut pairs: Vec<(u32, u32)> = tris
            .par_iter()
            .enumerate()
            .flat_map_iter(|(i, t)| {
                let f = |a: usize, k: fn(f32, f32) -> f32| k(k(t.q[0][a], t.q[1][a]), t.q[2][a]);
                let x0 = (f(0, f32::min) - 1e-3).floor().max(0.0) as i32;
                let x1 = ((f(0, f32::max) + 1e-3).floor() as i32).min(w as i32 - 1);
                let y0 = (f(1, f32::min) - 1e-3).floor().max(0.0) as i32;
                let y1 = ((f(1, f32::max) + 1e-3).floor() as i32).min(h as i32 - 1);
                (y0..=y1).flat_map(move |y| (x0..=x1).filter(move |&x| overlaps(&t.q, x as f32, y as f32)).map(move |x| ((y as usize * w + x as usize) as u32, i as u32)))
            })
            .collect();
        pairs.par_sort_unstable();
        let mut starts = Vec::new();
        for i in 0..pairs.len() {
            if i == 0 || pairs[i].0 != pairs[i - 1].0 {
                starts.push(i);
            }
        }
        let n = starts.len();
        let over = std::sync::atomic::AtomicUsize::new(0);
        let uv_area = |t: &UvTri| ((t.q[1][0] - t.q[0][0]) * (t.q[2][1] - t.q[0][1]) - (t.q[1][1] - t.q[0][1]) * (t.q[2][0] - t.q[0][0])).abs();
        let texels: Vec<Texel> = (0..n)
            .into_par_iter()
            .map(|k| {
                let e = if k + 1 < n { starts[k + 1] } else { pairs.len() };
                let c = &pairs[starts[k]..e];
                let at = c[0].0;
                let (x, y) = ((at as usize % w) as f32 + 0.5, (at as usize / w) as f32 + 0.5);
                // the triangle that contains the centre best decides the chart, its biggest triangle the plane
                let inside = |t: &UvTri| {
                    let b = bary(&t.q, x, y);
                    b[0].min(b[1]).min(b[2])
                };
                let lead = c.iter().max_by(|a, b| inside(&tris[a.1 as usize]).total_cmp(&inside(&tris[b.1 as usize]))).unwrap().1;
                let ch = chart[lead as usize];
                let nl = normal_of(scene, &tris[lead as usize]);
                let mut plane = lead;
                for q in c {
                    if chart[q.1 as usize] != ch {
                        over.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        continue;
                    }
                    let t = &tris[q.1 as usize];
                    if uv_area(t) > uv_area(&tris[plane as usize]) && normal_of(scene, t).dot(nl) > 0.9999 {
                        plane = q.1;
                    }
                }
                let t = &tris[plane as usize];
                let m = &scene.meshes[t.mesh as usize];
                let id = m.idx[t.tri as usize];
                let p = id.map(|i| m.pos[i as usize]);
                let at_uv = |x: f32, y: f32| {
                    let b = bary(&t.q, x, y);
                    p[0] * b[0] + p[1] * b[1] + p[2] * b[2]
                };
                let c0 = at_uv(x, y);
                // difference over a wide step: small triangles far from the texel stay precise
                let du = (at_uv(x + 16.0, y) - at_uv(x - 16.0, y)) / 32.0;
                let dv = (at_uv(x, y + 16.0) - at_uv(x, y - 16.0)) / 32.0;
                // strata outside the chart are flagged in `mask` bits for now: validity() resolves them
                let mut mask = 0u16;
                for s in 0..S * S {
                    let (sx, sy) = strata(s, 0.5, 0.5);
                    let hit = c.iter().any(|q| {
                        let t = &tris[q.1 as usize];
                        chart[q.1 as usize] == ch && {
                            let b = bary(&t.q, x + sx, y + sy);
                            b[0] >= -1e-3 && b[1] >= -1e-3 && b[2] >= -1e-3
                        }
                    });
                    mask |= (hit as u16) << s;
                }
                Texel { at, p: c0, du, dv, n: nl, chart: ch, mask }
            })
            .collect();
        Lightmap { w, h, values: vec![Value::default(); texels.len()], texels, charts, overlaps: over.into_inner() }
    }

    /// Turn "inside the chart" masks into "sees the room" masks. Footprint parts beyond the chart edge are
    /// kept when nothing separates them from the chart (the neighbouring coplanar piece, or open air), so
    /// light is continuous across pieces; parts inside other solids are dropped, so nothing leaks out.
    pub fn validity(&mut self, w: &World) {
        self.texels.par_iter_mut().for_each(|t| {
            let inside = t.mask;
            let at = |s: usize, jx: f32, jy: f32| {
                let (x, y) = strata(s, jx, jy);
                t.p + t.du * x + t.dv * y + t.n * EPS
            };
            let mut mask = ALL;
            if inside != ALL {
                // anchor: the inside stratum nearest to the centre (or the centre itself on an edge texel)
                let mut anchor = t.p + t.n * EPS;
                let mut best = f32::INFINITY;
                for s in 0..S * S {
                    if inside >> s & 1 == 1 {
                        let (x, y) = strata(s, 0.5, 0.5);
                        if x * x + y * y < best {
                            best = x * x + y * y;
                            anchor = at(s, 0.5, 0.5);
                        }
                    }
                }
                for s in 0..S * S {
                    if inside >> s & 1 == 0 {
                        let q = at(s, 0.5, 0.5);
                        let d = q - anchor;
                        let l = d.len();
                        let mut f = Filters::new();
                        if l > 1e-6 && (w.bvh.blocked(anchor, d / l, 0.0, l, &mut f, u32::MAX) || f.n > 0) {
                            mask &= !(1 << s);
                        }
                    }
                }
            }
            // cheap look first: two rays per stratum
            let seed = hash2(t.at, 0x51ed);
            let mut bad = false;
            for s in 0..S * S {
                if mask >> s & 1 == 1 && backface_ratio(w, at(s, 0.5, 0.5), t.n, 2, seed ^ s as u32) > 0.0 {
                    bad = true;
                    break;
                }
            }
            if bad {
                for s in 0..S * S {
                    if mask >> s & 1 == 1 && backface_ratio(w, at(s, 0.5, 0.5), t.n, 12, seed ^ (s as u32) << 8) > 0.5 {
                        mask &= !(1 << s);
                    }
                }
            }
            t.mask = mask;
        });
    }

    pub fn gather(&mut self, tr: &Tracer, cfg: &GatherCfg, log: &dyn Fn(String)) {
        let batch = (cfg.base / 2).clamp(4, 32);
        struct Acc {
            a: Accum,
            m2: f32,
            batches: u32,
            n: u32,
        }
        let texels = &self.texels;
        let run = |t: &Texel, acc: &mut Acc, batches: u32| {
            if t.mask == 0 {
                return;
            }
            let mut slots = [0u8; 16];
            let mut k = 0;
            for s in 0..16 {
                if t.mask >> s & 1 == 1 {
                    slots[k] = s as u8;
                    k += 1;
                }
            }
            let seed = hash2(t.at, 0xb1e55ed);
            for _ in 0..batches {
                let mut b = Accum::default();
                let i0 = acc.n;
                gather(
                    tr,
                    t.n,
                    i0,
                    batch,
                    cfg.ratio,
                    seed,
                    |i, _| {
                        let r = hash2(i, seed);
                        // walk the strata in a scrambled order so every batch covers the footprint
                        let s = slots[((i.wrapping_mul(7)).wrapping_add(seed) as usize) % k] as usize;
                        let (x, y) = strata(s, (r & 0xffff) as f32 / 65536.0, (r >> 16) as f32 / 65536.0);
                        Some(t.p + t.du * x + t.dv * y + t.n * EPS)
                    },
                    &mut b,
                );
                let l = b.l0.lum() / batch as f32;
                acc.m2 += l * l;
                acc.batches += 1;
                acc.n += batch;
                acc.a.merge(&b, 1.0);
            }
        };
        let stats = |acc: &Acc| {
            if acc.n == 0 {
                return (V3::ZERO, 0.0);
            }
            let l0 = acc.a.l0 / acc.n as f32;
            let m = l0.lum();
            let b = acc.batches as f32;
            let var = ((acc.m2 / b - m * m).max(0.0) / (b - 1.0).max(1.0)).max((m * 0.002).powi(2));
            (l0, var)
        };
        let base = (cfg.base / batch).max(2);
        let mut acc: Vec<Acc> = texels
            .par_iter()
            .with_min_len(64)
            .map(|t| {
                let mut a = Acc { a: Accum::default(), m2: 0.0, batches: 0, n: 0 };
                run(t, &mut a, base);
                a
            })
            .collect();
        log(format!("base pass: {} spp", base * batch));
        // second pass: more samples where the (locally pooled) error is still high
        if cfg.max > cfg.base {
            let mut grid = vec![u32::MAX; self.w * self.h];
            for (i, t) in texels.iter().enumerate() {
                grid[t.at as usize] = i as u32;
            }
            let st: Vec<(f32, f32)> = acc.iter().map(|a| { let (l, v) = stats(a); (l.lum(), v) }).collect();
            let want: Vec<u32> = texels
                .par_iter()
                .map(|t| {
                    if t.mask == 0 {
                        return 0;
                    }
                    let (x, y) = (t.at as usize % self.w, t.at as usize / self.w);
                    let (mut l, mut v, mut n) = (0.0, 0.0, 0.0);
                    for yy in y.saturating_sub(1)..=(y + 1).min(self.h - 1) {
                        for xx in x.saturating_sub(1)..=(x + 1).min(self.w - 1) {
                            let j = grid[yy * self.w + xx];
                            if j != u32::MAX && texels[j as usize].chart == t.chart && texels[j as usize].mask != 0 {
                                l += st[j as usize].0;
                                v += st[j as usize].1;
                                n += 1.0;
                            }
                        }
                    }
                    let l: f32 = l / n;
                    let rel = (v / n as f32).sqrt() / (l + 0.02);
                    let need = (rel / cfg.error).powi(2) * cfg.base as f32;
                    ((need.min(cfg.max as f32) as u32).saturating_sub(cfg.base) + batch - 1) / batch
                })
                .collect();
            let extra: u64 = want.iter().map(|&x| x as u64 * batch as u64).sum();
            log(format!("adaptive pass: {:.0} spp on average, {} texels refined", extra as f64 / texels.len().max(1) as f64, want.iter().filter(|x| **x > 0).count()));
            acc.par_iter_mut().zip(texels.par_iter()).zip(want.par_iter()).with_min_len(64).for_each(|((a, t), &n)| run(t, a, n));
        }
        self.values = acc
            .iter()
            .map(|a| {
                let (l0, var) = stats(a);
                Value { l0, dir: a.a.dir(), var, samples: a.n }
            })
            .collect();
        if cfg.denoise {
            self.denoise();
        }
    }

    fn denoise(&mut self) {
        // group texels by plane
        let key = |t: &Texel| {
            let q = |x: f32| (x * 500.0).round() as i32;
            let d = ((t.p.dot(t.n) + 0.00137) * 250.0).floor() as i32;
            (q(t.n.x), q(t.n.y), q(t.n.z), d)
        };
        let mut order: Vec<u32> = (0..self.texels.len() as u32).filter(|&i| self.texels[i as usize].mask != 0).collect();
        order.par_sort_unstable_by_key(|&i| (key(&self.texels[i as usize]), i));
        let mut groups = Vec::new();
        let mut s = 0;
        for i in 1..=order.len() {
            if i == order.len() || key(&self.texels[order[i] as usize]) != key(&self.texels[order[s] as usize]) {
                groups.push(&order[s..i]);
                s = i;
            }
        }
        let out: Vec<Vec<(u32, Value)>> = groups.into_par_iter().map(|g| self.denoise_plane(g)).collect();
        for (i, v) in out.into_iter().flatten() {
            self.values[i as usize] = v;
        }
    }

    fn denoise_plane(&self, g: &[u32]) -> Vec<(u32, Value)> {
        let n = g.len();
        let first = &self.texels[g[0] as usize];
        let (ta, tb) = {
            let a = v3(first.n.x.abs(), first.n.y.abs(), first.n.z.abs());
            if a.max_comp() > 0.999 {
                if a.x > 0.5 { (v3(0.0, 0.0, 1.0), v3(0.0, 1.0, 0.0)) } else if a.y > 0.5 { (v3(1.0, 0.0, 0.0), v3(0.0, 0.0, 1.0)) } else { (v3(1.0, 0.0, 0.0), v3(0.0, 1.0, 0.0)) }
            } else {
                basis(first.n)
            }
        };
        let pitch = (g.iter().map(|&i| self.texels[i as usize].du.len().max(self.texels[i as usize].dv.len()) as f64).sum::<f64>() / n as f64) as f32;
        let pos: Vec<[f32; 2]> = g.iter().map(|&i| { let p = self.texels[i as usize].p; [p.dot(ta) / pitch, p.dot(tb) / pitch] }).collect();
        let lo = pos.iter().fold([f32::INFINITY; 2], |a, p| [a[0].min(p[0]), a[1].min(p[1])]);
        let hi = pos.iter().fold([f32::NEG_INFINITY; 2], |a, p| [a[0].max(p[0]), a[1].max(p[1])]);
        const R: i32 = 7;
        let gw = (hi[0] - lo[0]) as usize + 2 + 2 * R as usize;
        let gh = (hi[1] - lo[1]) as usize + 2 + 2 * R as usize;
        let cell = |p: [f32; 2]| ((p[0] - lo[0]) as usize + R as usize) + ((p[1] - lo[1]) as usize + R as usize) * gw;
        let mut head = vec![u32::MAX; gw * gh];
        let mut next = vec![u32::MAX; n];
        for i in 0..n {
            let c = cell(pos[i]);
            next[i] = head[c];
            head[c] = i as u32;
        }
        let val: Vec<Value> = g.iter().map(|&i| self.values[i as usize]).collect();
        // visit neighbours of i within `r` cells that no gap (wall, buried texels) separates from it
        let visit = |i: usize, r: i32, f: &mut dyn FnMut(usize, f32)| {
            let c = cell(pos[i]) as i32;
            for dy in -r..=r {
                for dx in -r..=r {
                    let mut j = head[(c + dx + dy * gw as i32) as usize];
                    if j == u32::MAX {
                        continue;
                    }
                    let m = dx.abs().max(dy.abs());
                    let mut open = true;
                    for k in 1..m {
                        let x = (dx * k) as f32 / m as f32;
                        let y = (dy * k) as f32 / m as f32;
                        if head[(c + x.round() as i32 + y.round() as i32 * gw as i32) as usize] == u32::MAX {
                            open = false;
                            break;
                        }
                    }
                    if !open {
                        continue;
                    }
                    while j != u32::MAX {
                        let (a, b) = (pos[i], pos[j as usize]);
                        let d2 = (a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2);
                        f(j as usize, d2);
                        j = next[j as usize];
                    }
                }
            }
        };
        let run = |f: &(dyn Fn(usize) -> Value + Sync)| -> Vec<Value> {
            if n > 2000 {
                (0..n).into_par_iter().with_min_len(512).map(f).collect()
            } else {
                (0..n).map(f).collect()
            }
        };
        // fireflies: no texel may stand out from its 3×3 neighbourhood by itself or together with one other
        // (bounds are the second-highest / second-lowest neighbour, which keeps one texel wide shadow lines)
        let clamp = |src: &[Value]| run(&|i| {
            let mut l = [(0.0f32, 0.0f32); 32];
            let mut n = 0;
            visit(i, 1, &mut |j, _| {
                if j != i && n < l.len() {
                    l[n] = (src[j].l0.lum(), src[j].var);
                    n += 1;
                }
            });
            if n < 5 {
                return src[i];
            }
            let l = &mut l[..n];
            l.sort_unstable_by(|a, b| a.1.total_cmp(&b.1));
            let var = src[i].var.min(l[n - 2].1);
            l.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
            let me = src[i].l0.lum();
            let to = me.clamp(l[1].0, l[n - 2].0);
            Value { l0: if me > 1e-6 { src[i].l0 * (to / me) } else { src[i].l0 }, var, ..src[i] }
        });
        let val = clamp(&clamp(&val));
        // pooled variance (a handful of batches gives a rough estimate per texel)
        let var = run(&|i| {
            let (mut s, mut w) = (0.0, 0.0);
            visit(i, 2, &mut |j, d2| {
                let k = (-d2 * 0.25).exp();
                s += val[j].var * k;
                w += k;
            });
            Value { var: s / w, ..val[i] }
        });
        // Every pass fits a plane (value + slope) to the measured values around a texel. Averages that only
        // compare values turn a soft gradient into terraces, which show up on a white wall as clouds.
        #[derive(Clone, Copy, Default)]
        struct Fit {
            v: Value,
            gx: V3,
            gy: V3,
            /// Variance of the slope per axis.
            gv: f32,
        }
        let diff = |d: V3| d.x * d.x * 0.3 + d.y * d.y * 0.5 + d.z * d.z * 0.2;
        let fit = |i: usize, r: i32, sigma: f32, alike: &dyn Fn(usize, [f32; 2], f32) -> f32| -> Fit {
            // weighted least squares of (1, x, y) with a slight pull of the slope to zero
            let (mut m, mut b) = ([0.0f32; 6], [V3::ZERO; 3]);
            let (mut v, mut dir, mut wd) = (0.0f32, V3::ZERO, 0.0f32);
            visit(i, r, &mut |j, d2| {
                let ws = (-d2 / (2.0 * sigma * sigma)).exp();
                if ws < 0.01 {
                    return;
                }
                let (x, y) = (pos[j][0] - pos[i][0], pos[j][1] - pos[i][1]);
                let a = ws * alike(j, [x, y], d2);
                let l = var[j].l0;
                for (k, q) in [1.0, x, y, x * x, x * y, y * y].into_iter().enumerate() {
                    m[k] += a * q;
                }
                b[0] += l * a;
                b[1] += l * (a * x);
                b[2] += l * (a * y);
                v += var[j].var * a * a;
                let k = a * l.lum().max(1e-6);
                dir += var[j].dir * k;
                wd += k;
            });
            let w = m[0];
            // centre the positions, then a 2×2 system for the slopes
            let (cx, cy) = (m[1] / w, m[2] / w);
            let ridge = 0.05 * sigma * sigma + 0.02;
            let (xx, xy, yy) = (m[3] / w - cx * cx + ridge, m[4] / w - cx * cy, m[5] / w - cy * cy + ridge);
            let mean = b[0] / w;
            let (bx, by) = (b[1] / w - mean * cx, b[2] / w - mean * cy);
            let det = xx * yy - xy * xy;
            let gx = (bx * yy - by * xy) / det;
            let gy = (by * xx - bx * xy) / det;
            let var0 = v / (w * w);
            let c2 = cx * cx / xx + cy * cy / yy;
            // the fitted value may not leave the range of what was measured around it (odd corners)
            let l0 = (mean - gx * cx - gy * cy).max(mean * 0.5).min(mean * 1.8);
            Fit { v: Value { l0, dir: dir / wd.max(1e-20), var: var0 * (1.0 + c2), samples: val[i].samples }, gx, gy, gv: var0 / (0.5 * (xx + yy)) }
        };
        let run_fit = |f: &(dyn Fn(usize) -> Fit + Sync)| -> Vec<Fit> {
            if n > 500 {
                (0..n).into_par_iter().with_min_len(128).map(f).collect()
            } else {
                (0..n).map(f).collect()
            }
        };
        // 1. guide: neighbours count when the 3×3 patches around both look alike within the noise
        let patch = |i: usize, j: usize| {
            let (ci, cj) = (cell(pos[i]) as i32, cell(pos[j]) as i32);
            let (mut s, mut k) = (0.0f32, 0.0f32);
            for y in -1..=1 {
                for x in -1..=1 {
                    let o = x + y * gw as i32;
                    let (a, b) = if o == 0 { (i as u32, j as u32) } else { (head[(ci + o) as usize], head[(cj + o) as usize]) };
                    if a == u32::MAX || b == u32::MAX {
                        continue;
                    }
                    let (a, b) = (&var[a as usize], &var[b as usize]);
                    let vv = a.var + b.var;
                    let slack = 0.01 * a.l0.lum();
                    s += (diff(a.l0 - b.l0) - vv) / (vv + slack * slack + 1e-12);
                    k += 1.0;
                }
            }
            (-(s / k).max(0.0)).exp()
        };
        let mut guide = run_fit(&|i| fit(i, 4, 2.0, &|j, _, _| patch(i, j)));
        // 2. wide passes over the measured values: a neighbour counts when the guide says that it lies on the
        // same slope, within what the guide itself can know
        for (r, sigma) in [(5, 1.9), (R, 2.5)] {
            guide = run_fit(&|i| {
                let a = &guide[i];
                let s = 0.01 * a.v.l0.lum();
                fit(i, r, sigma, &|j, d, d2| {
                    let b = &guide[j];
                    let vv = a.v.var + b.v.var + a.gv * d2;
                    let e = diff(b.v.l0 - (a.v.l0 + a.gx * d[0] + a.gy * d[1]));
                    (-(e - vv).max(0.0) / (1.5 * vv + s * s + 1e-12)).exp()
                })
            });
        }
        let two: Vec<Value> = guide.iter().map(|f| f.v).collect();
        // the direction field is smoother than the light: one more wide pass for it alone
        let dirs = run(&|i| {
            let l = two[i].l0.lum();
            let (mut dir, mut w) = (V3::ZERO, 0.0f32);
            visit(i, 3, &mut |j, d2| {
                let x = (two[j].l0.lum() - l) / (0.05 * l + 1e-6);
                let a = (-d2 / 8.0 - x * x).exp() * two[j].l0.lum().max(1e-6);
                dir += two[j].dir * a;
                w += a;
            });
            Value { dir: dir / w.max(1e-20), ..two[i] }
        });
        // pieces that meet store the same line twice: both sides get the same light, so no seam can show
        let weld = run(&|i| {
            let (mut l, mut d, mut n) = (V3::ZERO, V3::ZERO, 0.0f32);
            visit(i, 1, &mut |j, d2| {
                if d2 < 0.01 {
                    l += two[j].l0;
                    d += dirs[j].dir;
                    n += 1.0;
                }
            });
            Value { l0: l / n, dir: d / n, ..two[i] }
        });
        g.iter().zip(weld).map(|(&t, v)| (t, v)).collect()
    }

    /// Final arrays: l0, l1 (w×h×3) and validity (1 baked, 2 filled from neighbours, 0 unused).
    pub fn output(&self) -> (Vec<V3>, Vec<V3>, Vec<u8>) {
        let (w, h) = (self.w, self.h);
        let mut l0 = vec![V3::ZERO; w * h];
        let mut l1 = vec![V3::ZERO; w * h];
        let mut ok = vec![0u8; w * h];
        let mut chart = vec![u32::MAX; w * h];
        for (t, v) in self.texels.iter().zip(&self.values) {
            chart[t.at as usize] = t.chart;
            if t.mask != 0 {
                l0[t.at as usize] = v.l0;
                l1[t.at as usize] = v.dir;
                ok[t.at as usize] = 1;
            }
        }
        // buried texels take the light of their own chart, padding that of whatever chart is next to it
        let mut front: Vec<u32> = self.texels.iter().filter(|t| t.mask == 0).map(|t| t.at).collect();
        for pad in [false, true] {
            if pad {
                front = (0..(w * h) as u32).filter(|&i| chart[i as usize] == u32::MAX).collect();
            }
            for _ in 0..if pad { 6 } else { 4096 } {
                let mut set = Vec::new();
                let mut rest = Vec::new();
                for &i in &front {
                    let (x, y) = (i as usize % w, i as usize / w);
                    let (mut a, mut b, mut k) = (V3::ZERO, V3::ZERO, 0.0f32);
                    let mut owner = u32::MAX;
                    for (dx, dy, wt) in [(-1i32, 0i32, 1.0f32), (1, 0, 1.0), (0, -1, 1.0), (0, 1, 1.0), (-1, -1, 0.5), (1, -1, 0.5), (-1, 1, 0.5), (1, 1, 0.5)] {
                        let (xx, yy) = (x as i32 + dx, y as i32 + dy);
                        if xx < 0 || yy < 0 || xx >= w as i32 || yy >= h as i32 {
                            continue;
                        }
                        let j = yy as usize * w + xx as usize;
                        if ok[j] != 0 && (pad || chart[j] == chart[i as usize]) {
                            if pad {
                                if owner == u32::MAX {
                                    owner = chart[j];
                                } else if owner != chart[j] {
                                    continue;
                                }
                            }
                            a += l0[j] * wt;
                            b += l1[j] * wt;
                            k += wt;
                        }
                    }
                    if k > 0.0 {
                        set.push((i, a / k, b / k, owner));
                    } else {
                        rest.push(i);
                    }
                }
                if set.is_empty() {
                    break;
                }
                for (i, a, b, o) in set {
                    l0[i as usize] = a;
                    l1[i as usize] = b;
                    ok[i as usize] = 2;
                    if pad {
                        chart[i as usize] = o;
                    }
                }
                front = rest;
                if front.is_empty() {
                    break;
                }
            }
        }
        (l0, l1, ok)
    }
}

/// Offset from the texel centre of a point in stratum `s` (jitter 0..1).
#[inline(always)]
fn strata(s: usize, jx: f32, jy: f32) -> (f32, f32) {
    (((s % S) as f32 + jx) / S as f32 - 0.5, ((s / S) as f32 + jy) / S as f32 - 0.5)
}

fn normal_of(scene: &Scene, t: &UvTri) -> V3 {
    let m: &Mesh = &scene.meshes[t.mesh as usize];
    let id = m.idx[t.tri as usize];
    let n = (m.pos[id[1] as usize] - m.pos[id[0] as usize]).cross(m.pos[id[2] as usize] - m.pos[id[0] as usize]).norm();
    // trust the shading normal for the side
    let s = m.nrm[id[0] as usize] + m.nrm[id[1] as usize] + m.nrm[id[2] as usize];
    if s.dot(n) < 0.0 {
        -n
    } else {
        n
    }
}
