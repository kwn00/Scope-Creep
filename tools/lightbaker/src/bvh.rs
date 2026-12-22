//! 8-wide BVH: binned SAH build (parallel), collapsed to 8 children per node, leaves of up to eight
//! triangles tested together. AVX2 where the build target has it, plain loops (auto-vectorised) otherwise.
use crate::math::*;
use rayon::prelude::*;

/// What a triangle does to a ray.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[repr(u8)]
pub enum Class {
    Opaque = 0,
    /// Lets part of the light straight through (glass, foliage cards).
    Filter = 1,
    /// Painted backdrop: the ray leaves the building here.
    Portal = 2,
}

#[derive(Clone, Copy)]
#[repr(C, align(32))]
struct Node {
    lo: [[f32; 8]; 3],
    hi: [[f32; 8]; 3],
    /// Inner child: node index. Leaf: LEAF | block index. Empty: EMPTY.
    child: [u32; 8],
}
const LEAF: u32 = 0x8000_0000;
const EMPTY: u32 = 0xffff_ffff;

#[derive(Clone, Copy)]
#[repr(C, align(32))]
struct Block {
    v0: [[f32; 8]; 3],
    e1: [[f32; 8]; 3],
    e2: [[f32; 8]; 3],
    id: [u32; 8],
}

#[derive(Clone, Copy, Debug)]
pub struct Hit {
    pub t: f32,
    pub tri: u32,
    pub u: f32,
    pub v: f32,
    /// The ray arrived on the side the winding normal points to.
    pub front: bool,
}
pub const NO_HIT: u32 = u32::MAX;
impl Hit {
    pub const NONE: Hit = Hit { t: f32::INFINITY, tri: NO_HIT, u: 0.0, v: 0.0, front: true };
    #[inline(always)]
    pub fn some(&self) -> bool {
        self.tri != NO_HIT
    }
}

/// Filter surfaces a ray crossed (unordered while tracing).
pub struct Filters {
    pub n: usize,
    pub h: [Hit; 24],
}
impl Filters {
    #[inline(always)]
    pub fn new() -> Filters {
        Filters { n: 0, h: [Hit::NONE; 24] }
    }
    #[inline(always)]
    fn push(&mut self, h: Hit) {
        if self.n < self.h.len() {
            self.h[self.n] = h;
            self.n += 1;
        }
    }
    /// Drop crossings beyond `t` and sort the rest front to back.
    #[inline(always)]
    pub fn finish(&mut self, t: f32) {
        let mut m = 0;
        for i in 0..self.n {
            if self.h[i].t < t {
                self.h[m] = self.h[i];
                m += 1;
            }
        }
        self.n = m;
        if m > 1 {
            self.h[..m].sort_unstable_by(|a, b| a.t.total_cmp(&b.t));
        }
    }
}

pub struct Bvh {
    nodes: Vec<Node>,
    blocks: Vec<Block>,
    class: Vec<Class>,
    pub bounds: Aabb,
}

enum Bin {
    Leaf(u32, u32),
    Inner(Box<(Aabb, Bin)>, Box<(Aabb, Bin)>),
}

#[derive(Clone, Copy)]
struct Prim {
    b: Aabb,
    c: V3,
    id: u32,
}

const BINS: usize = 16;
const MAX_LEAF: usize = 8;

fn build(prims: &mut [Prim], base: u32, depth: u32) -> (Aabb, Bin) {
    let mut bb = Aabb::EMPTY;
    let mut cb = Aabb::EMPTY;
    for p in prims.iter() {
        bb.union(&p.b);
        cb.grow(p.c);
    }
    let n = prims.len();
    if n <= 2 {
        return (bb, Bin::Leaf(base, n as u32));
    }
    let ext = cb.max - cb.min;
    let mut best = (f32::INFINITY, 0usize, 0usize);
    if n <= 48 {
        // exact sweep for small sets (tight leaves matter most)
        for axis in 0..3 {
            if ext[axis] <= 1e-9 {
                continue;
            }
            prims.sort_unstable_by(|a, b| a.c[axis].total_cmp(&b.c[axis]));
            let mut right = [0.0f32; 48];
            let mut r = Aabb::EMPTY;
            for i in (1..n).rev() {
                r.union(&prims[i].b);
                right[i] = r.half_area();
            }
            let mut l = Aabb::EMPTY;
            for i in 1..n {
                l.union(&prims[i - 1].b);
                let cost = l.half_area() * leaf_cost(i) + right[i] * leaf_cost(n - i);
                if cost < best.0 {
                    best = (cost, axis, i);
                }
            }
        }
        let area = bb.half_area().max(1e-20);
        let split_cost = 1.0 + best.0 / area;
        if n <= MAX_LEAF && (best.0.is_infinite() || leaf_cost(n) <= split_cost) {
            return (bb, Bin::Leaf(base, n as u32));
        }
        let mid = if best.0.is_infinite() { n / 2 } else { best.2 };
        if !best.0.is_infinite() {
            let axis = best.1;
            prims.sort_unstable_by(|a, b| a.c[axis].total_cmp(&b.c[axis]));
        }
        let (a, b) = prims.split_at_mut(mid);
        let l = build(a, base, depth + 1);
        let r = build(b, base + mid as u32, depth + 1);
        return (bb, Bin::Inner(Box::new(l), Box::new(r)));
    }
    for axis in 0..3 {
        if ext[axis] <= 1e-9 {
            continue;
        }
        let k = BINS as f32 * 0.99999 / ext[axis];
        let lo = cb.min[axis];
        let mut bins = [(Aabb::EMPTY, 0usize); BINS];
        for p in prims.iter() {
            let i = ((p.c[axis] - lo) * k) as usize;
            bins[i].0.union(&p.b);
            bins[i].1 += 1;
        }
        let mut right = [(0.0f32, 0usize); BINS];
        let mut r = Aabb::EMPTY;
        let mut c = 0;
        for i in (1..BINS).rev() {
            r.union(&bins[i].0);
            c += bins[i].1;
            right[i] = (r.half_area(), c);
        }
        let mut l = Aabb::EMPTY;
        let mut c = 0;
        for i in 1..BINS {
            l.union(&bins[i - 1].0);
            c += bins[i - 1].1;
            if c == 0 || right[i].1 == 0 {
                continue;
            }
            let cost = l.half_area() * leaf_cost(c) + right[i].0 * leaf_cost(right[i].1);
            if cost < best.0 {
                best = (cost, axis, i);
            }
        }
    }
    let mid = if best.0.is_infinite() || depth > 80 {
        n / 2
    } else {
        let axis = best.1;
        let k = BINS as f32 * 0.99999 / ext[axis];
        let lo = cb.min[axis];
        let mut i = 0;
        let mut j = n;
        while i < j {
            if (((prims[i].c[axis] - lo) * k) as usize) < best.2 {
                i += 1;
            } else {
                j -= 1;
                prims.swap(i, j);
            }
        }
        i
    };
    let (a, b) = prims.split_at_mut(mid);
    let (l, r) = if n > 8192 {
        rayon::join(|| build(a, base, depth + 1), || build(b, base + mid as u32, depth + 1))
    } else {
        (build(a, base, depth + 1), build(b, base + mid as u32, depth + 1))
    };
    (bb, Bin::Inner(Box::new(l), Box::new(r)))
}

#[inline(always)]
fn leaf_cost(n: usize) -> f32 {
    ((n + 7) / 8) as f32 * 1.1
}

impl Bvh {
    /// `tri[i]` = the three corners, `class[i]` = how it treats rays.
    pub fn new(tris: &[[V3; 3]], class: Vec<Class>) -> Bvh {
        let mut prims: Vec<Prim> = tris
            .par_iter()
            .enumerate()
            .map(|(i, t)| {
                let mut b = Aabb::EMPTY;
                b.grow(t[0]);
                b.grow(t[1]);
                b.grow(t[2]);
                Prim { b, c: b.centre(), id: i as u32 }
            })
            .collect();
        let mut out = Bvh { nodes: Vec::new(), blocks: Vec::new(), class, bounds: Aabb::EMPTY };
        if prims.is_empty() {
            return out;
        }
        let (bb, root) = build(&mut prims, 0, 0);
        out.bounds = bb;
        out.nodes.push(EMPTY_NODE);
        out.emit(0, vec![(bb, root)], tris, &prims);
        out
    }

    fn leaf(&mut self, start: u32, n: u32, tris: &[[V3; 3]], prims: &[Prim]) -> u32 {
        let mut b = Block { v0: [[0.0; 8]; 3], e1: [[0.0; 8]; 3], e2: [[0.0; 8]; 3], id: [NO_HIT; 8] };
        for k in 0..n as usize {
            let id = prims[start as usize + k].id;
            let t = &tris[id as usize];
            let (e1, e2) = (t[1] - t[0], t[2] - t[0]);
            for a in 0..3 {
                b.v0[a][k] = t[0][a];
                b.e1[a][k] = e1[a];
                b.e2[a][k] = e2[a];
            }
            b.id[k] = id;
        }
        self.blocks.push(b);
        LEAF | (self.blocks.len() - 1) as u32
    }

    fn emit(&mut self, at: usize, mut open: Vec<(Aabb, Bin)>, tris: &[[V3; 3]], prims: &[Prim]) {
        // open up the largest inner children until eight are used
        while open.len() < 8 {
            let mut pick = None;
            let mut area = -1.0;
            for (i, (b, k)) in open.iter().enumerate() {
                if let Bin::Inner(..) = k {
                    if b.half_area() > area {
                        area = b.half_area();
                        pick = Some(i);
                    }
                }
            }
            let Some(i) = pick else { break };
            if let (_, Bin::Inner(l, r)) = open.swap_remove(i) {
                open.push(*l);
                open.push(*r);
            }
        }
        let mut node = EMPTY_NODE;
        let mut todo = Vec::new();
        for (i, (b, k)) in open.into_iter().enumerate() {
            for a in 0..3 {
                // 0.1 mm of padding: flat walls stay hittable whatever the rounding of the slab test
                node.lo[a][i] = b.min[a] - 1e-4;
                node.hi[a][i] = b.max[a] + 1e-4;
            }
            match k {
                Bin::Leaf(s, n) => node.child[i] = self.leaf(s, n, tris, prims),
                Bin::Inner(l, r) => {
                    self.nodes.push(EMPTY_NODE);
                    let id = self.nodes.len() - 1;
                    node.child[i] = id as u32;
                    todo.push((id, vec![*l, *r]));
                }
            }
        }
        self.nodes[at] = node;
        for (id, v) in todo {
            self.emit(id, v, tris, prims);
        }
    }

    pub fn stats(&self) -> (usize, usize) {
        (self.nodes.len(), self.blocks.len())
    }

    /// Nearest opaque / portal hit in (tmin, tmax); filter surfaces on the way are collected (sorted).
    #[inline]
    pub fn trace(&self, o: V3, d: V3, tmin: f32, tmax: f32, f: &mut Filters) -> Hit {
        let mut hit = Hit::NONE;
        hit.t = tmax;
        self.walk::<false>(o, d, tmin, &mut hit, f, u32::MAX);
        if hit.tri == NO_HIT {
            hit.t = f32::INFINITY;
        }
        if f.n > 0 {
            f.finish(hit.t);
        }
        hit
    }

    /// Is the segment blocked by an opaque or portal triangle other than `skip`? Crossed filters are collected.
    #[inline]
    pub fn blocked(&self, o: V3, d: V3, tmin: f32, tmax: f32, f: &mut Filters, skip: u32) -> bool {
        let mut hit = Hit::NONE;
        hit.t = tmax;
        self.walk::<true>(o, d, tmin, &mut hit, f, skip);
        hit.tri != NO_HIT
    }

    #[inline(always)]
    fn accept<const ANY: bool>(&self, h: Hit, hit: &mut Hit, f: &mut Filters, skip: u32) -> bool {
        match self.class[h.tri as usize] {
            Class::Filter => {
                f.push(h);
                false
            }
            _ => {
                if ANY {
                    if h.tri == skip {
                        return false;
                    }
                    *hit = h;
                    return true;
                }
                if h.t < hit.t {
                    *hit = h;
                }
                false
            }
        }
    }

    #[cfg(target_feature = "avx2")]
    #[inline(always)]
    fn walk<const ANY: bool>(&self, o: V3, d: V3, tmin: f32, hit: &mut Hit, f: &mut Filters, skip: u32) {
        use std::arch::x86_64::*;
        if self.nodes.is_empty() {
            return;
        }
        let safe = |x: f32| if x.abs() < 1e-12 { 1e-12f32.copysign(x) } else { x };
        let inv = v3(1.0 / safe(d.x), 1.0 / safe(d.y), 1.0 / safe(d.z));
        unsafe {
            let (ox, oy, oz) = (_mm256_set1_ps(o.x), _mm256_set1_ps(o.y), _mm256_set1_ps(o.z));
            let (dx, dy, dz) = (_mm256_set1_ps(d.x), _mm256_set1_ps(d.y), _mm256_set1_ps(d.z));
            let (ix, iy, iz) = (_mm256_set1_ps(inv.x), _mm256_set1_ps(inv.y), _mm256_set1_ps(inv.z));
            let (tx, ty, tz) = (_mm256_mul_ps(ox, ix), _mm256_mul_ps(oy, iy), _mm256_mul_ps(oz, iz));
            let vtmin = _mm256_set1_ps(tmin);
            let zero = _mm256_setzero_ps();
            let sign = _mm256_set1_ps(-0.0);
            let mut stack = [std::mem::MaybeUninit::<(f32, u32)>::uninit(); 256];
            let mut sp = 0usize;
            let mut cur = 0u32;
            let nodes = self.nodes.as_ptr();
            let blocks = self.blocks.as_ptr();
            loop {
                if cur & LEAF == 0 {
                    let n = &*nodes.add(cur as usize);
                    let (nx, fx) = if inv.x >= 0.0 { (&n.lo[0], &n.hi[0]) } else { (&n.hi[0], &n.lo[0]) };
                    let (ny, fy) = if inv.y >= 0.0 { (&n.lo[1], &n.hi[1]) } else { (&n.hi[1], &n.lo[1]) };
                    let (nz, fz) = if inv.z >= 0.0 { (&n.lo[2], &n.hi[2]) } else { (&n.hi[2], &n.lo[2]) };
                    let ax = _mm256_fmsub_ps(_mm256_load_ps(nx.as_ptr()), ix, tx);
                    let ay = _mm256_fmsub_ps(_mm256_load_ps(ny.as_ptr()), iy, ty);
                    let az = _mm256_fmsub_ps(_mm256_load_ps(nz.as_ptr()), iz, tz);
                    let bx = _mm256_fmsub_ps(_mm256_load_ps(fx.as_ptr()), ix, tx);
                    let by = _mm256_fmsub_ps(_mm256_load_ps(fy.as_ptr()), iy, ty);
                    let bz = _mm256_fmsub_ps(_mm256_load_ps(fz.as_ptr()), iz, tz);
                    let near = _mm256_max_ps(_mm256_max_ps(ax, ay), _mm256_max_ps(az, vtmin));
                    let far = _mm256_min_ps(_mm256_min_ps(bx, by), _mm256_min_ps(bz, _mm256_set1_ps(hit.t)));
                    // conservative slab test: a few ulp of slack so flat boxes are never missed
                    let far = _mm256_mul_ps(far, _mm256_set1_ps(1.000002));
                    let mut mask = _mm256_movemask_ps(_mm256_cmp_ps::<_CMP_LE_OQ>(near, _mm256_add_ps(far, _mm256_set1_ps(1e-6)))) as u32;
                    if mask == 0 {
                        // pop
                    } else if mask & (mask - 1) == 0 {
                        cur = n.child[mask.trailing_zeros() as usize];
                        continue;
                    } else {
                        let mut tn = [0.0f32; 8];
                        _mm256_storeu_ps(tn.as_mut_ptr(), near);
                        let base = sp;
                        while mask != 0 {
                            let i = mask.trailing_zeros() as usize;
                            mask &= mask - 1;
                            let e = (tn[i], n.child[i]);
                            if ANY {
                                stack[sp].write(e);
                                sp += 1;
                            } else {
                                // insertion sort: farthest at the bottom
                                let mut j = sp;
                                while j > base && stack[j - 1].assume_init().0 < e.0 {
                                    stack[j] = stack[j - 1];
                                    j -= 1;
                                }
                                stack[j].write(e);
                                sp += 1;
                            }
                        }
                        sp -= 1;
                        cur = stack[sp].assume_init().1;
                        continue;
                    }
                } else {
                    let b = &*blocks.add((cur & !LEAF) as usize);
                    let l = |a: &[f32; 8]| _mm256_load_ps(a.as_ptr());
                    let (e1x, e1y, e1z) = (l(&b.e1[0]), l(&b.e1[1]), l(&b.e1[2]));
                    let (e2x, e2y, e2z) = (l(&b.e2[0]), l(&b.e2[1]), l(&b.e2[2]));
                    let px = _mm256_fmsub_ps(dy, e2z, _mm256_mul_ps(dz, e2y));
                    let py = _mm256_fmsub_ps(dz, e2x, _mm256_mul_ps(dx, e2z));
                    let pz = _mm256_fmsub_ps(dx, e2y, _mm256_mul_ps(dy, e2x));
                    let det = _mm256_fmadd_ps(e1x, px, _mm256_fmadd_ps(e1y, py, _mm256_mul_ps(e1z, pz)));
                    let sgn = _mm256_and_ps(det, sign);
                    let adet = _mm256_xor_ps(det, sgn);
                    let sx = _mm256_sub_ps(ox, l(&b.v0[0]));
                    let sy = _mm256_sub_ps(oy, l(&b.v0[1]));
                    let sz = _mm256_sub_ps(oz, l(&b.v0[2]));
                    let u = _mm256_xor_ps(_mm256_fmadd_ps(sx, px, _mm256_fmadd_ps(sy, py, _mm256_mul_ps(sz, pz))), sgn);
                    let qx = _mm256_fmsub_ps(sy, e1z, _mm256_mul_ps(sz, e1y));
                    let qy = _mm256_fmsub_ps(sz, e1x, _mm256_mul_ps(sx, e1z));
                    let qz = _mm256_fmsub_ps(sx, e1y, _mm256_mul_ps(sy, e1x));
                    let v = _mm256_xor_ps(_mm256_fmadd_ps(dx, qx, _mm256_fmadd_ps(dy, qy, _mm256_mul_ps(dz, qz))), sgn);
                    let t = _mm256_xor_ps(_mm256_fmadd_ps(e2x, qx, _mm256_fmadd_ps(e2y, qy, _mm256_mul_ps(e2z, qz))), sgn);
                    // a hair of tolerance closes the cracks between neighbouring triangles
                    let eps = _mm256_mul_ps(adet, _mm256_set1_ps(-1e-5));
                    let one = _mm256_mul_ps(adet, _mm256_set1_ps(1.00001));
                    let ok = _mm256_and_ps(
                        _mm256_and_ps(_mm256_cmp_ps::<_CMP_GE_OQ>(u, eps), _mm256_cmp_ps::<_CMP_GE_OQ>(v, eps)),
                        _mm256_and_ps(
                            _mm256_cmp_ps::<_CMP_LE_OQ>(_mm256_add_ps(u, v), one),
                            _mm256_and_ps(
                                _mm256_cmp_ps::<_CMP_GT_OQ>(t, _mm256_mul_ps(adet, vtmin)),
                                _mm256_and_ps(
                                    _mm256_cmp_ps::<_CMP_LT_OQ>(t, _mm256_mul_ps(adet, _mm256_set1_ps(hit.t))),
                                    _mm256_cmp_ps::<_CMP_GT_OQ>(adet, zero),
                                ),
                            ),
                        ),
                    );
                    let mut mask = _mm256_movemask_ps(ok) as u32;
                    if mask != 0 {
                        let (mut au, mut av, mut at, mut ad, mut asg) = ([0.0f32; 8], [0.0f32; 8], [0.0f32; 8], [0.0f32; 8], [0.0f32; 8]);
                        _mm256_storeu_ps(au.as_mut_ptr(), u);
                        _mm256_storeu_ps(av.as_mut_ptr(), v);
                        _mm256_storeu_ps(at.as_mut_ptr(), t);
                        _mm256_storeu_ps(ad.as_mut_ptr(), adet);
                        _mm256_storeu_ps(asg.as_mut_ptr(), det);
                        while mask != 0 {
                            let i = mask.trailing_zeros() as usize;
                            mask &= mask - 1;
                            let k = 1.0 / ad[i];
                            let h = Hit { t: at[i] * k, tri: b.id[i], u: au[i] * k, v: av[i] * k, front: asg[i] > 0.0 };
                            if self.accept::<ANY>(h, hit, f, skip) {
                                return;
                            }
                        }
                    }
                }
                // pop the next node that can still matter
                loop {
                    if sp == 0 {
                        return;
                    }
                    sp -= 1;
                    let e = stack[sp].assume_init();
                    if ANY || e.0 <= hit.t {
                        cur = e.1;
                        break;
                    }
                }
            }
        }
    }

    #[cfg(not(target_feature = "avx2"))]
    #[inline(always)]
    fn walk<const ANY: bool>(&self, o: V3, d: V3, tmin: f32, hit: &mut Hit, f: &mut Filters, skip: u32) {
        if self.nodes.is_empty() {
            return;
        }
        let safe = |x: f32| if x.abs() < 1e-12 { 1e-12f32.copysign(x) } else { x };
        let inv = [1.0 / safe(d.x), 1.0 / safe(d.y), 1.0 / safe(d.z)];
        let mut stack = [(0.0f32, 0u32); 256];
        let mut sp = 1usize;
        while sp > 0 {
            sp -= 1;
            let (tn, cur) = stack[sp];
            if !ANY && tn > hit.t {
                continue;
            }
            if cur & LEAF == 0 {
                let n = &self.nodes[cur as usize];
                let mut near = [tmin; 8];
                let mut far = [hit.t; 8];
                for a in 0..3 {
                    for i in 0..8 {
                        let t0 = (n.lo[a][i] - o[a]) * inv[a];
                        let t1 = (n.hi[a][i] - o[a]) * inv[a];
                        near[i] = near[i].max(t0.min(t1));
                        far[i] = far[i].min(t0.max(t1));
                    }
                }
                let base = sp;
                for i in 0..8 {
                    if n.child[i] != EMPTY && near[i] <= far[i] * 1.000002 + 1e-6 {
                        let mut j = sp;
                        while j > base && stack[j - 1].0 < near[i] {
                            stack[j] = stack[j - 1];
                            j -= 1;
                        }
                        stack[j] = (near[i], n.child[i]);
                        sp += 1;
                    }
                }
            } else {
                let b = &self.blocks[(cur & !LEAF) as usize];
                for i in 0..8 {
                    if b.id[i] == NO_HIT {
                        continue;
                    }
                    let e1 = v3(b.e1[0][i], b.e1[1][i], b.e1[2][i]);
                    let e2 = v3(b.e2[0][i], b.e2[1][i], b.e2[2][i]);
                    let p = d.cross(e2);
                    let det = e1.dot(p);
                    if det == 0.0 {
                        continue;
                    }
                    let k = 1.0 / det;
                    let s = o - v3(b.v0[0][i], b.v0[1][i], b.v0[2][i]);
                    let u = s.dot(p) * k;
                    let q = s.cross(e1);
                    let v = d.dot(q) * k;
                    let t = e2.dot(q) * k;
                    if u >= -1e-5 && v >= -1e-5 && u + v <= 1.00001 && t > tmin && t < hit.t {
                        if self.accept::<ANY>(Hit { t, tri: b.id[i], u, v, front: det > 0.0 }, hit, f, skip) {
                            return;
                        }
                    }
                }
            }
        }
    }
}

// Empty slots carry inverted boxes, which no ray enters (near = +inf, far = -inf).
const EMPTY_NODE: Node = Node { lo: [[f32::INFINITY; 8]; 3], hi: [[f32::NEG_INFINITY; 8]; 3], child: [EMPTY; 8] };

#[cfg(test)]
mod tests {
    use super::*;

    fn brute(tris: &[[V3; 3]], o: V3, d: V3, tmin: f32) -> Hit {
        let mut best = Hit::NONE;
        for (i, t) in tris.iter().enumerate() {
            let (e1, e2) = (t[1] - t[0], t[2] - t[0]);
            let p = d.cross(e2);
            let det = e1.dot(p);
            if det == 0.0 {
                continue;
            }
            let k = 1.0 / det;
            let s = o - t[0];
            let u = s.dot(p) * k;
            let q = s.cross(e1);
            let v = d.dot(q) * k;
            let tt = e2.dot(q) * k;
            if u >= 0.0 && v >= 0.0 && u + v <= 1.0 && tt > tmin && tt < best.t {
                best = Hit { t: tt, tri: i as u32, u, v, front: det > 0.0 };
            }
        }
        best
    }

    #[test]
    fn matches_brute_force() {
        let mut r = Rng::new(3, 5);
        let mut tris = Vec::new();
        for i in 0..3000 {
            let c = v3(r.f() * 20.0 - 10.0, r.f() * 6.0, r.f() * 20.0 - 10.0);
            let s = if i % 50 == 0 { 6.0 } else { 0.4 };
            let mut p = || v3(r.f() - 0.5, r.f() - 0.5, r.f() - 0.5) * s;
            tris.push([c + p(), c + p(), c + p()]);
        }
        // axis-aligned flat quads as in real levels
        for y in [0.0, 6.0] {
            tris.push([v3(-10.0, y, -10.0), v3(10.0, y, 10.0), v3(10.0, y, -10.0)]);
            tris.push([v3(-10.0, y, -10.0), v3(-10.0, y, 10.0), v3(10.0, y, 10.0)]);
        }
        let bvh = Bvh::new(&tris, vec![Class::Opaque; tris.len()]);
        let mut hits = 0;
        for k in 0..20000 {
            let o = v3(r.f() * 20.0 - 10.0, r.f() * 6.0, r.f() * 20.0 - 10.0);
            let mut d = sphere_dir([r.f(), r.f()]);
            if k % 10 == 0 {
                d = [v3(0.0, -1.0, 0.0), v3(0.0, 1.0, 0.0), v3(1.0, 0.0, 0.0), v3(0.0, 0.0, -1.0)][k / 10 % 4];
            }
            let mut f = Filters::new();
            let a = bvh.trace(o, d, 1e-4, f32::INFINITY, &mut f);
            let b = brute(&tris, o, d, 1e-4);
            if a.tri != b.tri {
                assert!((a.t - b.t).abs() < 1e-3 * (1.0 + b.t.min(100.0)) || (a.some() && a.t < b.t), "ray {k}: {a:?} vs {b:?}");
            } else if a.some() {
                hits += 1;
                assert!((a.t - b.t).abs() < 1e-3 && a.front == b.front);
            }
            let mut f = Filters::new();
            let occ = bvh.blocked(o, d, 1e-4, 5.0, &mut f, u32::MAX);
            if (b.t - 5.0).abs() > 1e-3 {
                assert_eq!(occ, a.t < 5.0, "ray {k} {a:?}");
            }
        }
        assert!(hits > 10000);
    }
}
