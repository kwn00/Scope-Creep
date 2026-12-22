//! Light volume for everything that moves: direction-averaged L0 and the mean light direction per cell.
use crate::integrate::{backface_ratio, gather, Accum, Tracer};
use crate::math::*;
use crate::scene::{Scene, World};
use rayon::prelude::*;

pub struct Volume {
    pub dims: [usize; 3],
    pub min: V3,
    pub cell: V3,
    pub l0: Vec<V3>,
    pub l1: Vec<V3>,
    /// 1 baked, 2 filled from neighbours, 0 nothing near.
    pub valid: Vec<u8>,
}

impl Volume {
    /// Trilinear sample (clamped to the grid).
    pub fn sample(&self, p: V3) -> (V3, V3) {
        if self.l0.is_empty() {
            return (V3::ZERO, V3::ZERO);
        }
        let mut b = [0usize; 3];
        let mut f = [0.0f32; 3];
        for a in 0..3 {
            let x = ((p[a] - self.min[a]) / self.cell[a] - 0.5).clamp(0.0, self.dims[a] as f32 - 1.0);
            b[a] = (x as usize).min(self.dims[a].saturating_sub(2));
            f[a] = x - b[a] as f32;
        }
        let (mut l, mut d) = (V3::ZERO, V3::ZERO);
        for k in 0..8 {
            let mut w = 1.0;
            let mut i = [0usize; 3];
            for a in 0..3 {
                let o = k >> a & 1;
                w *= if o == 1 { f[a] } else { 1.0 - f[a] };
                i[a] = (b[a] + o).min(self.dims[a] - 1);
            }
            let j = i[0] + self.dims[0] * (i[1] + self.dims[1] * i[2]);
            l += self.l0[j] * w;
            d += self.l1[j] * w;
        }
        (l, d)
    }
}

pub fn bake(scene: &Scene, w: &World, tr: &Tracer, rays: u32) -> Volume {
    let dims = scene.volume.dims;
    let (min, max) = (V3::from(scene.volume.min), V3::from(scene.volume.max));
    let cell = v3((max.x - min.x) / dims[0].max(1) as f32, (max.y - min.y) / dims[1].max(1) as f32, (max.z - min.z) / dims[2].max(1) as f32);
    let n = dims[0] * dims[1] * dims[2];
    let mut out: Vec<(V3, V3, u8)> = (0..n)
        .into_par_iter()
        .map(|i| {
            let (x, y, z) = (i % dims[0], i / dims[0] % dims[1], i / (dims[0] * dims[1]));
            let c = min + cell * v3(x as f32 + 0.5, y as f32 + 0.5, z as f32 + 0.5);
            // the centre may sit inside a table top or a wall: look for free air inside the cell
            let seed = hash2(i as u32, 0x7a11);
            let mut free = Vec::new();
            for k in 0..9u32 {
                let o = if k == 0 {
                    V3::ZERO
                } else {
                    let s = |b: u32| if k - 1 >> b & 1 == 1 { 0.25 } else { -0.25 };
                    cell * v3(s(0), s(1), s(2))
                };
                if backface_ratio(w, c + o, V3::ZERO, 16, seed ^ k) < 0.2 {
                    free.push(c + o);
                    if k == 0 {
                        break;
                    }
                }
            }
            if free.is_empty() {
                return (V3::ZERO, V3::ZERO, 0);
            }
            let mut a = Accum::default();
            let k = free.len() as u32;
            gather(tr, V3::ZERO, 0, rays, 1.0, seed, |i, _| Some(free[((i & 0xff_ffff) % k) as usize]), &mut a);
            (a.l0 / rays as f32, a.dir(), 1)
        })
        .collect();
    // fill buried cells outwards from lit ones
    let at = |x: i32, y: i32, z: i32| x as usize + dims[0] * (y as usize + dims[1] * z as usize);
    loop {
        let set: Vec<(usize, V3, V3)> = (0..n)
            .into_par_iter()
            .filter(|&i| out[i].2 == 0)
            .filter_map(|i| {
                let (x, y, z) = ((i % dims[0]) as i32, (i / dims[0] % dims[1]) as i32, (i / (dims[0] * dims[1])) as i32);
                let (mut a, mut b, mut k) = (V3::ZERO, V3::ZERO, 0.0f32);
                for dz in -1..=1 {
                    for dy in -1..=1 {
                        for dx in -1..=1 {
                            let (u, v, s) = (x + dx, y + dy, z + dz);
                            if u < 0 || v < 0 || s < 0 || u >= dims[0] as i32 || v >= dims[1] as i32 || s >= dims[2] as i32 {
                                continue;
                            }
                            let c = &out[at(u, v, s)];
                            if c.2 != 0 {
                                let wt = 1.0 / (dx * dx + dy * dy + dz * dz) as f32;
                                a += c.0 * wt;
                                b += c.1 * wt;
                                k += wt;
                            }
                        }
                    }
                }
                (k > 0.0).then(|| (i, a / k, b / k))
            })
            .collect();
        if set.is_empty() {
            break;
        }
        for (i, a, b) in set {
            out[i] = (a, b, 2);
        }
    }
    Volume { dims, min, cell, l0: out.iter().map(|x| x.0).collect(), l1: out.iter().map(|x| x.1).collect(), valid: out.iter().map(|x| x.2).collect() }
}
