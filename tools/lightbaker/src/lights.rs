//! Emitters and the light tree (Conty Estévez & Kulla 2018, formulation of pbrt-v4): a stochastic
//! descent that picks one emitter with probability close to its unshadowed contribution, so a room with
//! hundreds of ceiling panels, neon tubes and screens costs the same as one with a single lamp.
//! Point lights and spots stay out of it: a cluster of narrow spots looks bright from everywhere although none of its cones
//! may reach the receiver. `deltas` weighs each of them exactly (`sample_delta`), so no sample is spent on a lamp that points
//! elsewhere.
use crate::bvh::{Class, Filters};
use crate::math::*;
use crate::scene::{JLight, World};
use rayon::prelude::*;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Kind {
    /// Glowing surface.
    Emissive,
    /// skyWindow backdrop: shows the sky, blocks what is behind it.
    Portal,
    /// Glass (or another filter) with open sky behind it: aims samples at the opening.
    Guide,
    /// Bake-only rectangle, invisible to rays.
    Virtual,
    Point,
    Spot,
}

/// Beam of a spot, as a factor on its intensity. `x` = angle / half angle (0 centre … 1 edge), `u`, `v` = position in
/// the picture the beam would throw on a wall (-1 … 1).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Profile {
    Flood,
    /// Bright core in a wide, faint skirt: accent light.
    Spot,
    /// Wall washer: even field with a bright rim and a crisp edge; close to a wall it draws arches.
    Scallop,
    /// Theatre can: a hard inner beam and a dim outer one.
    Par,
    /// Lamp behind a wire guard.
    Bulkhead,
    Ring,
    /// Through leaves.
    Gobo,
    /// Through slats.
    Blinds,
}
impl Profile {
    fn parse(s: Option<&str>) -> Profile {
        match s {
            Some("spot") => Profile::Spot,
            Some("scallop") => Profile::Scallop,
            Some("par") => Profile::Par,
            Some("bulkhead") => Profile::Bulkhead,
            Some("ring") => Profile::Ring,
            Some("gobo") => Profile::Gobo,
            Some("blinds") => Profile::Blinds,
            _ => Profile::Flood,
        }
    }
    pub fn eval(self, x: f32, u: f32, v: f32) -> f32 {
        let g = |a: f32, w: f32| (-((x - a) / w).powi(2)).exp();
        let edge = |a: f32, b: f32| smooth(b, a, x);
        match self {
            Profile::Flood => 1.0,
            Profile::Spot => 0.82 * g(0.0, 0.36) + 0.18 * edge(0.55, 1.0),
            Profile::Scallop => (0.42 + 0.58 * g(0.83, 0.13) + 0.3 * g(0.0, 0.3)) * edge(0.93, 1.0),
            Profile::Par => 0.72 * edge(0.48, 0.6) + 0.28 * edge(0.86, 1.0),
            Profile::Bulkhead => {
                // two rings and four spokes of wire, seen from the lamp as soft bars
                let wire = |d: f32| 1.0 - 0.6 * (-(d / 0.055).powi(2)).exp();
                let spokes = wire(u.abs().min(v.abs()) * (x > 0.12) as u32 as f32 + (x <= 0.12) as u32 as f32);
                wire(x - 0.38) * wire(x - 0.72) * spokes * edge(0.8, 1.0)
            }
            Profile::Ring => 0.12 * edge(0.85, 1.0) + 0.88 * g(0.72, 0.13),
            Profile::Gobo => {
                let n = 0.6 * noise(u * 2.3 + 7.1, v * 2.3 + 3.7) + 0.4 * noise(u * 5.7 + 1.3, v * 5.7 + 9.2);
                (0.1 + 0.9 * smooth(0.44, 0.58, n)) * edge(0.8, 1.0)
            }
            Profile::Blinds => {
                let s = (v * 7.0 + 0.3).rem_euclid(1.0);
                (0.05 + 0.95 * smooth(0.0, 0.12, s) * smooth(0.62, 0.5, s)) * edge(0.85, 1.0)
            }
        }
    }
}

/// Smooth value noise 0 … 1.
fn noise(x: f32, y: f32) -> f32 {
    let (ix, iy) = (x.floor(), y.floor());
    let (fx, fy) = (smooth(0.0, 1.0, x - ix), smooth(0.0, 1.0, y - iy));
    let h = |a: f32, b: f32| (hash2((ix + a) as i32 as u32, (iy + b) as i32 as u32 ^ 0x9e37) & 0xffff) as f32 / 65535.0;
    let (a, b) = (h(0.0, 0.0) + (h(1.0, 0.0) - h(0.0, 0.0)) * fx, h(0.0, 1.0) + (h(1.0, 1.0) - h(0.0, 1.0)) * fx);
    a + (b - a) * fy
}

#[derive(Clone, Copy, Debug)]
pub struct Light {
    pub kind: Kind,
    /// Tracing triangle (surface kinds).
    pub tri: u32,
    pub p: [V3; 3],
    pub n: V3,
    pub area: f32,
    pub two_sided: bool,
    /// Radiance (surfaces) or intensity (point / spot).
    pub le: V3,
    pub radius: f32,
    pub cos_in: f32,
    pub cos_out: f32,
    pub profile: Profile,
    /// Spots: axes of the picture in the beam and the tangent of the half angle.
    pub ax: [V3; 2],
    pub tan_out: f32,
}

#[derive(Clone, Copy, Debug)]
struct Bounds {
    b: Aabb,
    phi: f32,
    w: V3,
    cos_o: f32,
    cos_e: f32,
    two: bool,
}

#[derive(Clone, Copy)]
struct Node {
    b: Bounds,
    /// Inner: index of the second child (first = self + 1). Leaf: light index.
    next: u32,
    leaf: bool,
}

pub struct Lights {
    pub list: Vec<Light>,
    nodes: Vec<Node>,
    trail: Vec<u64>,
    /// Tracing triangle → light index (u32::MAX: none).
    pub of_tri: Vec<u32>,
    /// Point lights and spots.
    pub deltas: Vec<u32>,
    pub power: f32,
}

pub struct LightSample {
    pub dir: V3,
    pub dist: f32,
    /// Radiance (surface kinds) or irradiance at normal incidence (delta kinds).
    pub le: V3,
    /// Solid-angle density including the selection probability; for delta kinds the selection probability.
    pub pdf: f32,
    pub delta: bool,
    pub index: u32,
}

fn safe_sqrt(x: f32) -> f32 {
    x.max(0.0).sqrt()
}
fn cos_sub(sa: f32, ca: f32, sb: f32, cb: f32) -> f32 {
    if ca > cb {
        1.0
    } else {
        ca * cb + sa * sb
    }
}
fn sin_sub(sa: f32, ca: f32, sb: f32, cb: f32) -> f32 {
    if ca > cb {
        0.0
    } else {
        sa * cb - ca * sb
    }
}

impl Bounds {
    fn importance(&self, p: V3, n: V3) -> f32 {
        let pc = self.b.centre();
        let diag2 = (self.b.max - self.b.min).len2();
        let wi = p - pc;
        let dist2 = wi.len2();
        let d2 = dist2.max(diag2.sqrt() * 0.5).max(1e-6);
        let wi = if dist2 > 1e-12 { wi / dist2.sqrt() } else { v3(0.0, 1.0, 0.0) };
        let mut cos_w = self.w.dot(wi);
        if self.two {
            cos_w = cos_w.abs();
        }
        let sin_w = safe_sqrt(1.0 - cos_w * cos_w);
        // cone from p that encloses the box
        let r2 = diag2 * 0.25;
        let inside = p.x >= self.b.min.x && p.y >= self.b.min.y && p.z >= self.b.min.z && p.x <= self.b.max.x && p.y <= self.b.max.y && p.z <= self.b.max.z;
        let cos_b = if inside || dist2 <= r2 { -1.0 } else { safe_sqrt(1.0 - r2 / dist2) };
        let sin_b = safe_sqrt(1.0 - cos_b * cos_b);
        let sin_o = safe_sqrt(1.0 - self.cos_o * self.cos_o);
        let cos_x = cos_sub(sin_w, cos_w, sin_o, self.cos_o);
        let sin_x = sin_sub(sin_w, cos_w, sin_o, self.cos_o);
        let cos_p = cos_sub(sin_x, cos_x, sin_b, cos_b);
        if cos_p <= self.cos_e {
            return 0.0;
        }
        let mut imp = self.phi * cos_p / d2;
        if n.len2() > 0.0 {
            let cos_i = -wi.dot(n);
            let sin_i = safe_sqrt(1.0 - cos_i * cos_i);
            let c = cos_sub(sin_i, cos_i, sin_b, cos_b);
            imp *= c.max(0.0);
        }
        imp.max(0.0)
    }
    fn union(a: &Bounds, b: &Bounds) -> Bounds {
        if a.phi <= 0.0 {
            return *b;
        }
        if b.phi <= 0.0 {
            return *a;
        }
        let mut bb = a.b;
        bb.union(&b.b);
        let (w, cos_o) = cone_union(a.w, a.cos_o, b.w, b.cos_o);
        Bounds { b: bb, phi: a.phi + b.phi, w, cos_o, cos_e: a.cos_e.min(b.cos_e), two: a.two | b.two }
    }
}
fn cone_union(aw: V3, ac: f32, bw: V3, bc: f32) -> (V3, f32) {
    let ta = ac.clamp(-1.0, 1.0).acos();
    let tb = bc.clamp(-1.0, 1.0).acos();
    let td = aw.dot(bw).clamp(-1.0, 1.0).acos();
    let pi = std::f32::consts::PI;
    if (td + tb).min(pi) <= ta {
        return (aw, ac);
    }
    if (td + ta).min(pi) <= tb {
        return (bw, bc);
    }
    let to = (ta + td + tb) * 0.5;
    if to >= pi {
        return (aw, -1.0);
    }
    let axis = aw.cross(bw);
    if axis.len2() < 1e-10 {
        return (aw, -1.0);
    }
    let k = axis.norm();
    let (s, c) = (to - ta).sin_cos();
    let w = aw * c + k.cross(aw) * s + k * (k.dot(aw) * (1.0 - c));
    (w.norm(), to.cos())
}

fn smooth(a: f32, b: f32, x: f32) -> f32 {
    if (b - a).abs() < 1e-6 {
        return if x >= b { 1.0 } else { 0.0 };
    }
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl Light {
    fn surface(kind: Kind, tri: u32, p: [V3; 3], le: V3, two_sided: bool) -> Light {
        let c = (p[1] - p[0]).cross(p[2] - p[0]);
        Light { kind, tri, p, n: c.norm(), area: c.len() * 0.5, two_sided, le, radius: 0.0, cos_in: 1.0, cos_out: 0.0, profile: Profile::Flood, ax: [V3::ZERO; 2], tan_out: 1.0 }
    }
    /// Share of a spot's intensity in direction `d` (unit, away from the lamp).
    pub fn beam(&self, d: V3) -> f32 {
        let c = d.dot(self.n);
        if c <= self.cos_out {
            return 0.0;
        }
        if self.profile == Profile::Flood {
            return smooth(self.cos_out, self.cos_in, c);
        }
        let k = 1.0 / (c.max(1e-3) * self.tan_out);
        let (u, v) = (d.dot(self.ax[0]) * k, d.dot(self.ax[1]) * k);
        let x = c.clamp(-1.0, 1.0).acos() / self.cos_out.clamp(-1.0, 1.0).acos();
        self.profile.eval(x, u, v)
    }
    fn bounds(&self) -> Bounds {
        let mut b = Aabb::EMPTY;
        let pi = std::f32::consts::PI;
        match self.kind {
            Kind::Point | Kind::Spot => {
                b.grow(self.p[0] - V3::splat(self.radius));
                b.grow(self.p[0] + V3::splat(self.radius));
                if self.kind == Kind::Point {
                    Bounds { b, phi: self.le.lum() * 4.0 * pi, w: v3(0.0, 1.0, 0.0), cos_o: -1.0, cos_e: 0.0, two: false }
                } else {
                    // three.js spots have full intensity inside the cone
                    let phi = self.le.lum() * 4.0 * pi;
                    Bounds { b, phi, w: self.n, cos_o: self.cos_in, cos_e: (self.cos_out.clamp(-1.0, 1.0).acos() - self.cos_in.clamp(-1.0, 1.0).acos()).cos() - 1e-3, two: false }
                }
            }
            _ => {
                for q in self.p {
                    b.grow(q);
                }
                let phi = self.le.lum() * self.area * pi * if self.two_sided { 2.0 } else { 1.0 };
                Bounds { b, phi, w: self.n, cos_o: 1.0, cos_e: 0.0, two: self.two_sided }
            }
        }
    }
}

impl Lights {
    pub fn new(w: &World, extra: &[JLight]) -> Lights {
        let mut list: Vec<Light> = Vec::new();
        let mut of_tri = vec![u32::MAX; w.tris.len()];
        // glass triangles whose far side sees the open sky
        let guide: Vec<bool> = (0..w.tris.len())
            .into_par_iter()
            .map(|i| {
                let m = &w.mats[w.mat[i] as usize];
                if m.class != Class::Filter || m.trans.mean() < 0.3 || m.albedo.max_comp() > 0.5 && m.trans.mean() < 0.6 {
                    return false;
                }
                let t = &w.tris[i];
                let mut open = 0;
                for k in 0..24u32 {
                    let mut r = Rng::new(i as u32, k);
                    let s = r.f().sqrt();
                    let b = r.f() * s;
                    let p = t[0] * (1.0 - s) + t[1] * (s - b) + t[2] * b;
                    let n = if m.two_sided && k % 2 == 1 { w.gn[i] } else { -w.gn[i] };
                    let d = cosine_dir(n, r.f2()).0;
                    let mut f = Filters::new();
                    if !w.bvh.trace(p + n * 1e-3, d, 0.0, f32::INFINITY, &mut f).some() {
                        open += 1;
                    }
                }
                open >= if m.two_sided { 3 } else { 6 }
            })
            .collect();
        for i in 0..w.tris.len() {
            let m = &w.mats[w.mat[i] as usize];
            let l = if m.class == Class::Portal {
                let le = w.sky.mean(w.gn[i] * -1.0);
                Light::surface(Kind::Portal, i as u32, w.tris[i], le, false)
            } else if guide[i] {
                let le = w.sky.mean(w.gn[i] * -1.0);
                Light::surface(Kind::Guide, i as u32, w.tris[i], le, m.two_sided)
            } else if m.emissive.max_comp() > 0.0 && m.class != Class::Portal {
                Light::surface(Kind::Emissive, i as u32, w.tris[i], m.emissive, m.two_sided)
            } else {
                continue;
            };
            if l.le.lum() * l.area <= 0.0 {
                continue;
            }
            of_tri[i] = list.len() as u32;
            list.push(l);
        }
        for l in extra {
            let c = V3::from(l.color) * l.intensity;
            if !(c.lum() > 0.0) {
                continue;
            }
            let pos = V3::from(l.pos);
            let dir = l.dir.map(V3::from).unwrap_or(v3(0.0, -1.0, 0.0)).norm();
            match l.kind.as_str() {
                "rect" => {
                    let [sx, sy] = l.size.unwrap_or([0.6, 0.6]);
                    let r = l.right.map(V3::from).unwrap_or(if dir.x.abs() > 0.9 { v3(0.0, 0.0, 1.0) } else { v3(1.0, 0.0, 0.0) });
                    let r = (r - dir * r.dot(dir)).norm();
                    let u = dir.cross(r);
                    // corners wound so the normal is `dir`
                    let nx = ((sx / 1.3).ceil() as i32).clamp(1, 24);
                    let ny = ((sy / 1.3).ceil() as i32).clamp(1, 24);
                    let at = |i: i32, j: i32| pos + r * (sx * (i as f32 / nx as f32 - 0.5)) + u * (sy * (j as f32 / ny as f32 - 0.5));
                    for i in 0..nx {
                        for j in 0..ny {
                            let (a, b, cc, d) = (at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1));
                            list.push(Light::surface(Kind::Virtual, u32::MAX, [a, b, cc], c, false));
                            list.push(Light::surface(Kind::Virtual, u32::MAX, [a, cc, d], c, false));
                        }
                    }
                }
                k => {
                    let half = l.angle.unwrap_or(40.0).to_radians().clamp(0.01, 1.55);
                    let pen = l.penumbra.unwrap_or(0.5).clamp(0.0, 1.0);
                    // u: along `right` (default: level), v: the rest
                    let r = l.right.map(V3::from).unwrap_or(if dir.y.abs() > 0.99 { v3(1.0, 0.0, 0.0) } else { v3(0.0, 1.0, 0.0).cross(dir) });
                    let r = (r - dir * r.dot(dir)).norm();
                    list.push(Light {
                        kind: if k == "spot" { Kind::Spot } else { Kind::Point },
                        tri: u32::MAX,
                        p: [pos; 3],
                        n: dir,
                        area: 0.0,
                        two_sided: false,
                        le: c,
                        radius: l.radius.unwrap_or(0.06).max(0.0),
                        cos_in: if l.profile.as_deref().unwrap_or("flood") == "flood" { (half * (1.0 - pen)).cos() } else { half.cos() },
                        cos_out: half.cos(),
                        profile: Profile::parse(l.profile.as_deref()),
                        ax: [r, dir.cross(r)],
                        tan_out: half.tan(),
                    });
                }
            }
        }
        let mut out = Lights { nodes: Vec::new(), trail: vec![0; list.len()], of_tri, deltas: Vec::new(), power: 0.0, list };
        out.deltas = (0..out.list.len() as u32).filter(|&i| matches!(out.list[i as usize].kind, Kind::Point | Kind::Spot)).collect();
        let mut items: Vec<(u32, Bounds)> = out.list.iter().enumerate().map(|(i, l)| (i as u32, l.bounds())).collect();
        out.power = items.iter().map(|x| x.1.phi).sum();
        items.retain(|x| !matches!(out.list[x.0 as usize].kind, Kind::Point | Kind::Spot));
        if !items.is_empty() {
            out.build(&mut items, 0, 0);
        }
        out
    }

    fn build(&mut self, items: &mut [(u32, Bounds)], bits: u64, depth: u32) -> Bounds {
        if items.len() == 1 {
            let (i, b) = items[0];
            self.nodes.push(Node { b, next: i, leaf: true });
            self.trail[i as usize] = bits;
            return b;
        }
        let mut cb = Aabb::EMPTY;
        let mut bb = Aabb::EMPTY;
        for (_, b) in items.iter() {
            cb.grow(b.b.centre());
            bb.union(&b.b);
        }
        let ext = cb.max - cb.min;
        let full = bb.max - bb.min;
        let mut best = (f32::INFINITY, 0, 0);
        const N: usize = 12;
        for axis in 0..3 {
            if ext[axis] <= 1e-6 {
                continue;
            }
            let k = N as f32 * 0.9999 / ext[axis];
            let mut bins: [Option<Bounds>; N] = [None; N];
            for (_, b) in items.iter() {
                let i = ((b.b.centre()[axis] - cb.min[axis]) * k) as usize;
                bins[i] = Some(match bins[i] {
                    Some(x) => Bounds::union(&x, b),
                    None => *b,
                });
            }
            let kr = full.max_comp() / full[axis].max(1e-6);
            let cost = |b: &Bounds| {
                let to = b.cos_o.clamp(-1.0, 1.0).acos();
                let te = b.cos_e.clamp(-1.0, 1.0).acos();
                let tw = (to + te).min(std::f32::consts::PI);
                let so = to.sin();
                let om = std::f32::consts::TAU * (1.0 - b.cos_o) + std::f32::consts::FRAC_PI_2 * (2.0 * tw * so - (to - 2.0 * tw).cos() - 2.0 * to * so + b.cos_o);
                b.phi * om * kr * b.b.half_area().max(1e-6)
            };
            for s in 1..N {
                let mut l: Option<Bounds> = None;
                let mut r: Option<Bounds> = None;
                for (i, b) in bins.iter().enumerate() {
                    if let Some(b) = b {
                        let t = if i < s { &mut l } else { &mut r };
                        *t = Some(match t {
                            Some(x) => Bounds::union(x, b),
                            None => *b,
                        });
                    }
                }
                if let (Some(l), Some(r)) = (l, r) {
                    let c = cost(&l) + cost(&r);
                    if c < best.0 {
                        best = (c, axis, s);
                    }
                }
            }
        }
        let n = items.len();
        let mid = if best.0.is_finite() && depth < 40 {
            let axis = best.1;
            let k = N as f32 * 0.9999 / ext[axis];
            let lo = cb.min[axis];
            items.sort_by_key(|(_, b)| ((b.b.centre()[axis] - lo) * k) as usize >= best.2);
            items.iter().take_while(|(_, b)| (((b.b.centre()[axis] - lo) * k) as usize) < best.2).count()
        } else {
            n / 2
        };
        let at = self.nodes.len();
        self.nodes.push(Node { b: items[0].1, next: 0, leaf: false });
        let (a, b) = items.split_at_mut(mid);
        let l = self.build(a, bits, depth + 1);
        let next = self.nodes.len() as u32;
        let r = self.build(b, bits | 1u64 << depth.min(63), depth + 1);
        let u = Bounds::union(&l, &r);
        self.nodes[at] = Node { b: u, next, leaf: false };
        u
    }

    /// Pick an emitter for a receiver at `p` with normal `n` (zero normal: any orientation).
    #[inline]
    pub fn select(&self, p: V3, n: V3, mut u: f32) -> Option<(u32, f32)> {
        if self.nodes.is_empty() {
            return None;
        }
        let mut at = 0usize;
        let mut pmf = 1.0f32;
        loop {
            let nd = &self.nodes[at];
            if nd.leaf {
                if at == 0 && nd.b.importance(p, n) <= 0.0 {
                    return None;
                }
                return Some((nd.next, pmf));
            }
            let a = self.nodes[at + 1].b.importance(p, n);
            let b = self.nodes[nd.next as usize].b.importance(p, n);
            let s = a + b;
            if !(s > 0.0) {
                return None;
            }
            let pa = a / s;
            if u < pa {
                u = (u / pa).min(0.999999);
                pmf *= pa;
                at += 1;
            } else {
                u = ((u - pa) / (1.0 - pa)).clamp(0.0, 0.999999);
                pmf *= 1.0 - pa;
                at = nd.next as usize;
            }
        }
    }

    /// Probability that `select` returns light `i`.
    #[inline]
    pub fn pmf(&self, p: V3, n: V3, i: u32) -> f32 {
        let mut bits = self.trail[i as usize];
        let mut at = 0usize;
        let mut pmf = 1.0f32;
        loop {
            let nd = &self.nodes[at];
            if nd.leaf {
                return pmf;
            }
            let a = self.nodes[at + 1].b.importance(p, n);
            let b = self.nodes[nd.next as usize].b.importance(p, n);
            let s = a + b;
            if !(s > 0.0) {
                return 0.0;
            }
            if bits & 1 == 0 {
                pmf *= a / s;
                at += 1;
            } else {
                pmf *= b / s;
                at = nd.next as usize;
            }
            bits >>= 1;
        }
    }

    /// Density (per solid angle) with which light sampling from `p` generates direction `d` through
    /// surface light `i`, hit at distance `t`.
    #[inline]
    pub fn pdf_dir(&self, p: V3, n: V3, i: u32, d: V3, t: f32) -> f32 {
        let l = &self.list[i as usize];
        let c = l.n.dot(d).abs();
        if c < 1e-6 {
            return 0.0;
        }
        self.pmf(p, n, i) * t * t / (c * l.area)
    }

    /// Unshadowed light of a point light or spot at a receiver.
    #[inline]
    fn reach(&self, i: u32, p: V3, n: V3) -> f32 {
        let l = &self.list[i as usize];
        let w = l.p[0] - p;
        let d2 = w.len2();
        let c = if n.len2() > 0.0 { w.dot(n) } else { d2.sqrt() };
        if c <= 0.0 || d2 < 1e-12 {
            return 0.0;
        }
        let dist = d2.sqrt();
        let b = if l.kind == Kind::Spot { l.beam(w * (-1.0 / dist)) } else { 1.0 };
        l.le.lum() * b * c / (dist * d2.max(l.radius * l.radius).max(1e-4))
    }

    /// One point light or spot, chosen in proportion to what it sends to `p` when nothing is in the way. `pdf` is the
    /// probability of the choice.
    pub fn sample_delta(&self, p: V3, n: V3, us: f32, u: [f32; 2]) -> Option<LightSample> {
        let mut sum = 0.0;
        let mut pick = (u32::MAX, 0.0);
        // weighted reservoir: one pass, one random number
        let mut us = us;
        for &i in &self.deltas {
            let e = self.reach(i, p, n);
            if !(e > 0.0) {
                continue;
            }
            sum += e;
            let q = e / sum;
            if us < q {
                pick = (i, e);
                us = (us / q).min(0.999999);
            } else {
                us = ((us - q) / (1.0 - q)).clamp(0.0, 0.999999);
            }
        }
        if pick.0 == u32::MAX {
            return None;
        }
        let l = &self.list[pick.0 as usize];
        let q = if l.radius > 0.0 {
            // disc facing the receiver
            let ax = (p - l.p[0]).norm();
            let (t, b) = basis(ax);
            let r = l.radius * u[0].sqrt();
            let (s, c) = (std::f32::consts::TAU * u[1]).sin_cos();
            l.p[0] + t * (r * c) + b * (r * s)
        } else {
            l.p[0]
        };
        let w = q - p;
        let d2 = w.len2();
        let dist = d2.sqrt();
        if dist < 1e-6 {
            return None;
        }
        let dir = w / dist;
        let mut le = l.le / d2.max(l.radius * l.radius).max(1e-4);
        if l.kind == Kind::Spot {
            le *= l.beam(-dir);
        }
        Some(LightSample { dir, dist, le, pdf: pick.1 / sum, delta: true, index: pick.0 })
    }

    #[inline]
    pub fn sample(&self, p: V3, n: V3, us: f32, u: [f32; 2]) -> Option<LightSample> {
        let (i, pmf) = self.select(p, n, us)?;
        let l = &self.list[i as usize];
        match l.kind {
            Kind::Point | Kind::Spot => None,
            _ => {
                let s = u[0].sqrt();
                let q = l.p[0] * (1.0 - s) + l.p[1] * (s * (1.0 - u[1])) + l.p[2] * (s * u[1]);
                let w = q - p;
                let d2 = w.len2();
                let dist = d2.sqrt();
                if dist < 1e-6 {
                    return None;
                }
                let dir = w / dist;
                let c = -dir.dot(l.n);
                if c <= 1e-6 && !(l.two_sided && c.abs() > 1e-6) {
                    return None;
                }
                Some(LightSample { dir, dist, le: l.le, pdf: pmf * d2 / (c.abs() * l.area), delta: l.kind == Kind::Virtual, index: i })
            }
        }
    }
}
