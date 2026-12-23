//! Light transport: one hemisphere (or sphere) ray and one emitter sample at a time, combined with
//! multiple importance sampling. Paths end in the radiosity cache (cache.rs) once they are far enough
//! from the receiver, or run on with Russian roulette in reference mode.
//!
//! Every result is expressed as L0 = irradiance / π (docs/GRAPHICS.md §3), so reflected radiance is
//! simply albedo × L0. Direct sunlight on the receiver itself is never included.
use crate::bvh::{Class, Filters, Hit, NO_HIT};
use crate::cache::Cache;
use crate::lights::{Kind, Lights};
use crate::math::*;
use crate::scene::World;

/// Rays leave surfaces from this far above them (m).
pub const EPS: f32 = 1.2e-3;
const PI: f32 = std::f32::consts::PI;

pub struct Tracer<'a> {
    pub w: &'a World,
    pub lights: &'a Lights,
    pub cache: Option<&'a Cache>,
    /// Paths may end in the cache beyond roughly this distance (m).
    pub near: f32,
    pub max_depth: u32,
}

/// One weighted contribution: `l` adds to L0 (after division by the sample count).
#[derive(Clone, Copy)]
pub struct Contribution {
    pub l: V3,
    pub dir: V3,
    pub cos: f32,
}

/// Where a radiance ray ended.
pub struct Cast {
    pub hit: Hit,
    /// Light surviving the glass / foliage on the way.
    pub tint: V3,
    pub filters: Filters,
}

pub enum End {
    Miss,
    Back,
    Surface,
}

impl<'a> Tracer<'a> {
    /// Follow a radiance ray through filter surfaces.
    #[inline]
    pub fn cast(&self, o: V3, d: V3, rng: &mut Rng) -> Cast {
        let mut f = Filters::new();
        let mut hit = self.w.bvh.trace(o, d, 0.0, f32::INFINITY, &mut f);
        let mut tint = V3::ONE;
        let mut keep = f.n;
        for i in 0..f.n {
            let h = f.h[i];
            let m = self.w.material(h.tri);
            if !m.two_sided && !h.front {
                continue; // far face of a closed pane: absorption is charged once, on entry
            }
            if m.albedo.max_comp() < 0.05 {
                tint *= m.trans;
            } else {
                // partly solid (leaf card, perforated sheet): go through with the open fraction
                let p = m.trans.mean().min(0.98);
                if rng.f() < p {
                    tint *= m.trans / p;
                } else {
                    hit = h;
                    keep = i;
                    break;
                }
            }
        }
        f.n = keep;
        Cast { hit, tint, filters: f }
    }

    #[inline]
    fn filter_tint(&self, f: &Filters) -> V3 {
        let mut t = V3::ONE;
        for h in &f.h[..f.n] {
            let m = self.w.material(h.tri);
            if m.two_sided || h.front {
                t *= m.trans;
            }
        }
        t
    }

    /// Sun irradiance on a surface point (origin already lifted off the surface).
    #[inline]
    pub fn sun(&self, o: V3, n: V3, u: [f32; 2]) -> V3 {
        let s = &self.w.sun;
        if s.to_sun.dot(n) <= -0.05 || s.irradiance.max_comp() <= 0.0 {
            return V3::ZERO;
        }
        let (t, b) = basis(s.to_sun);
        let z = 1.0 - u[0] * (1.0 - s.cos_radius);
        let r = (1.0 - z * z).max(0.0).sqrt();
        let (sn, cs) = (std::f32::consts::TAU * u[1]).sin_cos();
        let d = (s.to_sun * z + t * (r * cs) + b * (r * sn)).norm();
        let c = d.dot(n);
        if c <= 0.0 {
            return V3::ZERO;
        }
        let mut f = Filters::new();
        let h = self.w.bvh.trace(o, d, 0.0, f32::INFINITY, &mut f);
        // painted backdrops are openings: the sun shines through them
        if h.some() && self.w.material(h.tri).class != Class::Portal {
            return V3::ZERO;
        }
        s.irradiance * self.filter_tint(&f) * c
    }

    /// Emitter sample towards a receiver. `w_other` = expected number of hemisphere samples per emitter
    /// sample times their density function (cos/π or 1/4π); returns L·cos/pdf·weight (not yet / π).
    #[inline]
    pub fn emitter(&self, o: V3, n: V3, us: f32, u: [f32; 2], ratio: f32) -> Option<(V3, V3, f32)> {
        let s = self.lights.sample(o, n, us, u)?;
        let volume = n.len2() == 0.0;
        let c = if volume { 1.0 } else { s.dir.dot(n) };
        if c <= 1e-5 || !(s.pdf > 1e-12) {
            return None;
        }
        let l = &self.lights.list[s.index as usize];
        let mut pdf = s.pdf;
        let radiance;
        let mut f = Filters::new();
        if l.kind == Kind::Guide {
            let h = self.w.bvh.trace(o, s.dir, 0.0, f32::INFINITY, &mut f);
            if h.some() {
                return None;
            }
            pdf = 0.0;
            let mut seen = false;
            for h in &f.h[..f.n] {
                let i = self.lights.of_tri[h.tri as usize];
                if i != u32::MAX && self.lights.list[i as usize].kind == Kind::Guide {
                    pdf += self.lights.pdf_dir(o, n, i, s.dir, h.t);
                    seen |= i == s.index;
                }
            }
            if !seen {
                pdf += s.pdf;
            }
            radiance = self.w.sky.eval(s.dir);
        } else {
            let tmax = s.dist * (1.0 - 1e-5) - if l.radius > 0.0 { l.radius.min(s.dist * 0.5) } else { 2e-4 };
            if self.w.bvh.blocked(o, s.dir, 0.0, tmax, &mut f, l.tri) {
                return None;
            }
            radiance = if l.kind == Kind::Portal { self.w.sky.eval(s.dir) } else { s.le };
        }
        let pb = if volume { 1.0 / (4.0 * PI) } else { c / PI };
        let w = if s.delta { 1.0 } else { pdf / (pdf + ratio * pb) };
        Some((radiance * self.filter_tint(&f) * (c * w / pdf), s.dir, c))
    }

    /// The same for the point lights and spots, which no ray can hit by itself: L·cos/pdf (not yet / π).
    #[inline]
    pub fn lamp(&self, o: V3, n: V3, us: f32, u: [f32; 2]) -> Option<(V3, V3, f32)> {
        let s = self.lights.sample_delta(o, n, us, u)?;
        let c = if n.len2() == 0.0 { 1.0 } else { s.dir.dot(n) };
        if c <= 1e-5 || !(s.pdf > 1e-12) {
            return None;
        }
        let l = &self.lights.list[s.index as usize];
        let mut f = Filters::new();
        let tmax = s.dist * (1.0 - 1e-5) - if l.radius > 0.0 { l.radius.min(s.dist * 0.5) } else { 2e-4 };
        if self.w.bvh.blocked(o, s.dir, 0.0, tmax, &mut f, l.tri) {
            return None;
        }
        Some((s.le * self.filter_tint(&f) * (c / s.pdf), s.dir, c))
    }

    /// Radiance a ray brings back, with emitters weighted for MIS against `emitter` (`nl` emitter samples
    /// per ray of density `pb`). `first` receives the hit for validity statistics.
    pub fn radiance(&self, o: V3, n: V3, d: V3, pb: f32, nl: f32, depth: u32, rng: &mut Rng, first: Option<&mut (End, f32)>) -> V3 {
        let c = self.cast(o, d, rng);
        let mut out = self.emitted(&c, o, n, d, pb, nl);
        let h = c.hit;
        if h.tri == NO_HIT {
            if let Some(f) = first {
                *f = (End::Miss, f32::INFINITY);
            }
            return out;
        }
        let m = self.w.material(h.tri);
        let front = h.front || m.two_sided;
        if let Some(f) = first {
            *f = (if front { End::Surface } else { End::Back }, h.t);
        }
        if front && m.class != Class::Portal && m.albedo.max_comp() > 0.0 {
            let gn = self.w.gn[h.tri as usize];
            let gn = if h.front { gn } else { -gn };
            let (p, n) = self.side(h.tri, o + d * h.t, gn, rng);
            out += m.albedo * self.reflected(p, n, h.t, depth, rng) * c.tint;
        }
        out
    }

    /// Where the light that a surface shows at `p` arrives: in front of it or, for leaves, paper and lamp shades, with
    /// their probability on the other side. Returns the lifted point and the normal on that side.
    #[inline]
    pub fn side(&self, tri: u32, p: V3, n: V3, rng: &mut Rng) -> (V3, V3) {
        let thru = self.w.thru[tri as usize];
        if thru >= 0.0 && rng.f() < self.w.material(tri).translucency {
            return (p - n * (thru + EPS), -n);
        }
        (p + n * EPS, n)
    }

    /// Light a finished ray collected from emitters and the sky (MIS-weighted), without reflections.
    #[inline]
    pub fn emitted(&self, c: &Cast, o: V3, n: V3, d: V3, pb: f32, nl: f32) -> V3 {
        if c.hit.tri == NO_HIT {
            // open sky: glass on the way may also have been aimed at by the light sampler
            let mut pl = 0.0;
            if nl > 0.0 {
                for h in &c.filters.h[..c.filters.n] {
                    let i = self.lights.of_tri[h.tri as usize];
                    if i != u32::MAX && self.lights.list[i as usize].kind == Kind::Guide {
                        pl += self.lights.pdf_dir(o, n, i, d, h.t);
                    }
                }
            }
            return self.w.sky.eval(d) * c.tint * (pb / (pb + nl * pl));
        }
        let h = c.hit;
        let m = self.w.material(h.tri);
        let portal = m.class == Class::Portal;
        let li = self.lights.of_tri[h.tri as usize];
        if li == u32::MAX || !(h.front || m.two_sided) {
            return V3::ZERO;
        }
        let pl = if nl > 0.0 { nl * self.lights.pdf_dir(o, n, li, d, h.t) } else { 0.0 };
        let le = if portal { self.w.sky.eval(d) } else { m.emissive };
        le * c.tint * (pb / (pb + pl))
    }

    /// L0 (total: emitters, sky, sun, bounces) at a secondary surface point.
    fn reflected(&self, p: V3, n: V3, t: f32, depth: u32, rng: &mut Rng) -> V3 {
        if let Some(cache) = self.cache {
            let limit = self.near * (0.6 + 0.8 * rng.f());
            if t > limit || depth >= 4 {
                if let Some(cell) = cache.lookup(p, n, rng) {
                    let mut l = cell.l0;
                    if cell.sun_mixed {
                        l += self.sun(p, n, rng.f2()) / PI;
                    } else {
                        l += cell.sun;
                    }
                    return l;
                }
            }
        }
        let mut scale = 1.0;
        if depth >= self.max_depth {
            return V3::ZERO;
        }
        if depth >= 3 {
            // Russian roulette
            if rng.f() > 0.75 {
                return V3::ZERO;
            }
            scale = 1.0 / 0.75;
        }
        let mut l = self.sun(p, n, rng.f2()) / PI;
        let us = rng.f();
        let ul = rng.f2();
        if let Some((e, _, _)) = self.emitter(p, n, us, ul, 1.0) {
            l += e / PI;
        }
        let us = rng.f();
        let ul = rng.f2();
        if let Some((e, _, _)) = self.lamp(p, n, us, ul) {
            l += e / PI;
        }
        let (d, c) = cosine_dir(n, rng.f2());
        l += self.radiance(p, n, d, c / PI, 1.0, depth + 1, rng, None);
        l * scale
    }
}

/// Running estimate of a receiver.
#[derive(Clone, Copy, Default)]
pub struct Accum {
    pub l0: V3,
    /// ∫ lum(L) ω dω and ∫ lum(L) dω.
    pub v: V3,
    pub w: f32,
}
impl Accum {
    #[inline]
    pub fn add(&mut self, l: V3, dir: V3, cos: f32) {
        self.l0 += l;
        // solid-angle weight of the same sample; clamped so grazing rays do not dominate the direction
        let k = l.lum() / cos.max(0.06);
        self.v += dir * k;
        self.w += k;
    }
    pub fn merge(&mut self, o: &Accum, k: f32) {
        self.l0 += o.l0 * k;
        self.v += o.v * k;
        self.w += o.w * k;
    }
    pub fn dir(&self) -> V3 {
        if self.w > 1e-12 {
            self.v / self.w
        } else {
            V3::ZERO
        }
    }
}

/// Fraction of short hemisphere rays from `o` that hit the inside of closed geometry.
pub fn backface_ratio(w: &World, o: V3, n: V3, rays: u32, seed: u32) -> f32 {
    let mut back = 0;
    for i in 0..rays {
        let u = sobol2(i, seed);
        let d = if n.len2() > 0.0 { cosine_dir(n, u).0 } else { sphere_dir(u) };
        let mut f = Filters::new();
        let h = w.bvh.trace(o, d, 0.0, f32::INFINITY, &mut f);
        // glass does not count: things set into a pane (a plate under its cover) are lit through it
        let b = h.some() && !h.front && !w.material(h.tri).two_sided;
        back += b as u32;
    }
    back as f32 / rays as f32
}

/// Gather at a point: hemisphere rays `i0..i0+n` with `nl` emitter samples each, accumulated in `a`.
/// `origin(i)` supplies jittered start points (position lifted off the surface, normal of its plane).
#[inline]
pub fn gather<F: Fn(u32, V3) -> Option<V3>>(t: &Tracer, n: V3, i0: u32, count: u32, light_ratio: f32, seed: u32, origin: F, a: &mut Accum) -> (u32, u32) {
    let volume = n.len2() == 0.0;
    let mut back = 0;
    let mut used = 0;
    let mut rng = Rng::new(seed, i0 ^ 0x1234_5678);
    // emitter samples per hemisphere ray (may be below one: taken on some of the rays)
    for i in i0..i0 + count {
        let (d, c) = {
            let u = sobol2(i, seed);
            if volume {
                (sphere_dir(u), 1.0)
            } else {
                cosine_dir(n, u)
            }
        };
        let pb = if volume { 1.0 / (4.0 * PI) } else { c / PI };
        if let Some(o) = origin(i, d) {
            let mut e = (End::Miss, 0.0);
            let l = t.radiance(o, n, d, pb, light_ratio, 0, &mut rng, Some(&mut e));
            back += matches!(e.0, End::Back) as u32;
            used += 1;
            if l.is_finite() {
                a.add(l, d, c);
            }
        }
        // emitter samples: ratio r → floor(r) plus one more with probability frac(r), deterministic by index
        let k = ((i + 1) as f32 * light_ratio).floor() as u32 - (i as f32 * light_ratio).floor() as u32;
        let base = (i as f32 * light_ratio).floor() as u32;
        for j in 0..k {
            let s = sobol2(base + j, seed ^ 0x3c6e_f372);
            let u = sobol2(base + j, seed ^ 0x9b05_688c);
            // aim first (needs a position): use the origin for the up direction
            if let Some(o) = origin(i ^ (j << 24), n) {
                if let Some((l, dir, cos)) = t.emitter(o, n, s[0], u, 1.0 / light_ratio) {
                    let l = l / (if volume { 4.0 * PI } else { PI } * light_ratio);
                    if l.is_finite() {
                        a.add(l, dir, cos);
                    }
                }
                let s = sobol2(base + j, seed ^ 0x5be0_cd19);
                let u = sobol2(base + j, seed ^ 0x1f83_d9ab);
                if let Some((l, dir, cos)) = t.lamp(o, n, s[0], u) {
                    let l = l / (if volume { 4.0 * PI } else { PI } * light_ratio);
                    if l.is_finite() {
                        a.add(l, dir, cos);
                    }
                }
            }
        }
    }
    (back, used)
}
