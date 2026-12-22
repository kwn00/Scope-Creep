//! Small f32 vector toolbox.
use std::ops::{Add, AddAssign, Div, DivAssign, Index, Mul, MulAssign, Neg, Sub, SubAssign};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(C)]
pub struct V3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

#[inline(always)]
pub const fn v3(x: f32, y: f32, z: f32) -> V3 {
    V3 { x, y, z }
}

impl V3 {
    pub const ZERO: V3 = v3(0.0, 0.0, 0.0);
    pub const ONE: V3 = v3(1.0, 1.0, 1.0);
    #[inline(always)]
    pub fn splat(a: f32) -> V3 {
        v3(a, a, a)
    }
    #[inline(always)]
    pub fn from(a: [f32; 3]) -> V3 {
        v3(a[0], a[1], a[2])
    }
    #[inline(always)]
    pub fn arr(self) -> [f32; 3] {
        [self.x, self.y, self.z]
    }
    #[inline(always)]
    pub fn dot(self, o: V3) -> f32 {
        self.x * o.x + self.y * o.y + self.z * o.z
    }
    #[inline(always)]
    pub fn cross(self, o: V3) -> V3 {
        v3(self.y * o.z - self.z * o.y, self.z * o.x - self.x * o.z, self.x * o.y - self.y * o.x)
    }
    #[inline(always)]
    pub fn len2(self) -> f32 {
        self.dot(self)
    }
    #[inline(always)]
    pub fn len(self) -> f32 {
        self.len2().sqrt()
    }
    #[inline(always)]
    pub fn norm(self) -> V3 {
        let l = self.len();
        if l > 1e-20 {
            self / l
        } else {
            v3(0.0, 1.0, 0.0)
        }
    }
    #[inline(always)]
    pub fn min(self, o: V3) -> V3 {
        v3(self.x.min(o.x), self.y.min(o.y), self.z.min(o.z))
    }
    #[inline(always)]
    pub fn max(self, o: V3) -> V3 {
        v3(self.x.max(o.x), self.y.max(o.y), self.z.max(o.z))
    }
    #[inline(always)]
    pub fn max_comp(self) -> f32 {
        self.x.max(self.y).max(self.z)
    }
    #[inline(always)]
    pub fn mean(self) -> f32 {
        (self.x + self.y + self.z) / 3.0
    }
    /// Rec. 709 luminance.
    #[inline(always)]
    pub fn lum(self) -> f32 {
        0.2126 * self.x + 0.7152 * self.y + 0.0722 * self.z
    }
    #[inline(always)]
    pub fn is_finite(self) -> bool {
        self.x.is_finite() && self.y.is_finite() && self.z.is_finite()
    }
    #[inline(always)]
    pub fn lerp(self, o: V3, t: f32) -> V3 {
        self * (1.0 - t) + o * t
    }
}

impl Index<usize> for V3 {
    type Output = f32;
    #[inline(always)]
    fn index(&self, i: usize) -> &f32 {
        match i {
            0 => &self.x,
            1 => &self.y,
            _ => &self.z,
        }
    }
}
macro_rules! op {
    ($t:ident, $f:ident, $o:tt) => {
        impl $t for V3 { type Output = V3; #[inline(always)] fn $f(self, b: V3) -> V3 { v3(self.x $o b.x, self.y $o b.y, self.z $o b.z) } }
        impl $t<f32> for V3 { type Output = V3; #[inline(always)] fn $f(self, b: f32) -> V3 { v3(self.x $o b, self.y $o b, self.z $o b) } }
    };
}
op!(Add, add, +);
op!(Sub, sub, -);
op!(Mul, mul, *);
op!(Div, div, /);
impl Neg for V3 {
    type Output = V3;
    #[inline(always)]
    fn neg(self) -> V3 {
        v3(-self.x, -self.y, -self.z)
    }
}
impl AddAssign for V3 {
    #[inline(always)]
    fn add_assign(&mut self, b: V3) {
        *self = *self + b;
    }
}
impl SubAssign for V3 {
    #[inline(always)]
    fn sub_assign(&mut self, b: V3) {
        *self = *self - b;
    }
}
impl MulAssign for V3 {
    #[inline(always)]
    fn mul_assign(&mut self, b: V3) {
        *self = *self * b;
    }
}
impl MulAssign<f32> for V3 {
    #[inline(always)]
    fn mul_assign(&mut self, b: f32) {
        *self = *self * b;
    }
}
impl DivAssign<f32> for V3 {
    #[inline(always)]
    fn div_assign(&mut self, b: f32) {
        *self = *self / b;
    }
}

/// Orthonormal basis around a unit normal (Duff et al. 2017).
#[inline(always)]
pub fn basis(n: V3) -> (V3, V3) {
    let s = if n.z >= 0.0 { 1.0f32 } else { -1.0 };
    let a = -1.0 / (s + n.z);
    let b = n.x * n.y * a;
    (v3(1.0 + s * n.x * n.x * a, s * b, -s * n.x), v3(b, s + n.y * n.y * a, -n.y))
}

#[derive(Clone, Copy, Debug)]
#[repr(C)]
pub struct Aabb {
    pub min: V3,
    pub max: V3,
}
impl Aabb {
    pub const EMPTY: Aabb = Aabb { min: v3(f32::INFINITY, f32::INFINITY, f32::INFINITY), max: v3(f32::NEG_INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY) };
    #[inline(always)]
    pub fn grow(&mut self, p: V3) {
        self.min = self.min.min(p);
        self.max = self.max.max(p);
    }
    #[inline(always)]
    pub fn union(&mut self, o: &Aabb) {
        self.min = self.min.min(o.min);
        self.max = self.max.max(o.max);
    }
    #[inline(always)]
    pub fn half_area(&self) -> f32 {
        let d = self.max - self.min;
        if d.x < 0.0 {
            return 0.0;
        }
        d.x * d.y + d.y * d.z + d.z * d.x
    }
    #[inline(always)]
    pub fn centre(&self) -> V3 {
        (self.min + self.max) * 0.5
    }
}

// ───────────────────────────── random numbers ─────────────────────────────

/// Fast integer hash (splitmix style) used for seeds.
#[inline(always)]
pub fn hash32(mut x: u32) -> u32 {
    x ^= x >> 16;
    x = x.wrapping_mul(0x7feb352d);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846ca68b);
    x ^= x >> 16;
    x
}
#[inline(always)]
pub fn hash2(a: u32, b: u32) -> u32 {
    hash32(a ^ hash32(b.wrapping_add(0x9e3779b9)).rotate_left(13))
}

/// PCG32.
#[derive(Clone)]
pub struct Rng {
    state: u64,
}
impl Rng {
    #[inline(always)]
    pub fn new(seed: u32, stream: u32) -> Rng {
        let mut r = Rng { state: ((hash2(seed, stream) as u64) << 32) | hash2(stream, seed ^ 0x5bd1e995) as u64 };
        r.next();
        r
    }
    #[inline(always)]
    pub fn next(&mut self) -> u32 {
        let old = self.state;
        self.state = old.wrapping_mul(6364136223846793005).wrapping_add(0xda3e39cb94b95bdb);
        let xs = (((old >> 18) ^ old) >> 27) as u32;
        xs.rotate_right((old >> 59) as u32)
    }
    #[inline(always)]
    pub fn f(&mut self) -> f32 {
        to_unit(self.next())
    }
    #[inline(always)]
    pub fn f2(&mut self) -> [f32; 2] {
        [self.f(), self.f()]
    }
}
#[inline(always)]
pub fn to_unit(x: u32) -> f32 {
    ((x >> 8) as f32) * (1.0 / 16777216.0)
}

// Hash-based Owen scrambled Sobol (Burley 2020), first two dimensions, index shuffled per seed.
#[inline(always)]
fn lk_perm(mut x: u32, seed: u32) -> u32 {
    x = x.wrapping_add(seed);
    x ^= x.wrapping_mul(0x6c50b47c);
    x ^= x.wrapping_mul(0xb82f1e52);
    x ^= x.wrapping_mul(0xc7afe638);
    x ^= x.wrapping_mul(0x8d22f6e6);
    x
}
#[inline(always)]
fn owen(x: u32, seed: u32) -> u32 {
    lk_perm(x.reverse_bits(), seed).reverse_bits()
}
#[inline(always)]
fn sobol1(mut i: u32) -> u32 {
    // second Sobol dimension via Pascal matrix butterflies
    let mut v = 0x8000_0000u32;
    let mut r = 0u32;
    while i != 0 {
        if i & 1 != 0 {
            r ^= v;
        }
        v ^= v >> 1;
        i >>= 1;
    }
    r
}
/// i-th point of a shuffled, Owen-scrambled 2-D Sobol sequence.
#[inline(always)]
pub fn sobol2(i: u32, seed: u32) -> [f32; 2] {
    let idx = owen(i, hash32(seed));
    let x = owen(idx.reverse_bits(), hash32(seed ^ 0xa511e9b3));
    let y = owen(sobol1(idx), hash32(seed ^ 0x63d83595));
    [to_unit(x), to_unit(y)]
}

/// Cosine-weighted direction around `n` (unit). Returns (dir, cosθ).
#[inline(always)]
pub fn cosine_dir(n: V3, u: [f32; 2]) -> (V3, f32) {
    let (t, b) = basis(n);
    let r = u[0].sqrt();
    let phi = std::f32::consts::TAU * u[1];
    let (s, c) = phi.sin_cos();
    let z = (1.0 - u[0]).max(1e-6).sqrt();
    ((t * (r * c) + b * (r * s) + n * z).norm(), z)
}
#[inline(always)]
pub fn sphere_dir(u: [f32; 2]) -> V3 {
    let z = 1.0 - 2.0 * u[0];
    let r = (1.0 - z * z).max(0.0).sqrt();
    let (s, c) = (std::f32::consts::TAU * u[1]).sin_cos();
    v3(r * c, r * s, z)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sobol_is_stratified() {
        // every elementary interval of a (0,2)-sequence holds exactly one point per 16
        for seed in [1u32, 77, 12345] {
            let mut cells = [0u32; 16];
            for i in 0..16 {
                let p = sobol2(i, seed);
                cells[(p[0] * 4.0) as usize * 4 + (p[1] * 4.0) as usize] += 1;
            }
            assert!(cells.iter().all(|&c| c == 1), "seed {seed}: {cells:?}");
        }
    }
    #[test]
    fn cosine_mean() {
        let n = v3(0.3, 0.8, -0.2).norm();
        let mut m = V3::ZERO;
        for i in 0..4096 {
            m += cosine_dir(n, sobol2(i, 9)).0;
        }
        m /= 4096.0;
        assert!((m - n * (2.0 / 3.0)).len() < 0.01, "{m:?}");
    }
}
