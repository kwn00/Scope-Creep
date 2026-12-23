//! Vertex receivers (decor, trims, signs). Coincident vertices with the same normal are welded into one
//! estimate; rays start slightly inside the adjacent triangles, never on the vertex itself, so a table
//! leg standing on the floor or a frame touching the wall does not turn black.
use crate::integrate::{backface_ratio, gather, Accum, Tracer, EPS};
use crate::lightmap::Value;
use crate::math::*;
use crate::scene::{Role, Scene, World};
use crate::volume::Volume;
use rayon::prelude::*;

pub struct VertexCfg {
    pub base: u32,
    pub max: u32,
    pub ratio: f32,
    pub error: f32,
    pub smooth: bool,
}

pub struct VertexBake {
    pub l0: Vec<V3>,
    pub l1: Vec<V3>,
    pub groups: usize,
    pub invalid: usize,
}

struct Group {
    p: V3,
    n: V3,
    two_sided: bool,
    /// Thin shell: thickness (m) and share of light from the other side (0: opaque).
    thick: f32,
    through: f32,
}

/// Up to this many ray origins per group.
const MAX_ORIGINS: usize = 10;

pub fn bake(scene: &Scene, w: &World, tr: &Tracer, vol: &Volume, cfg: &VertexCfg, total: usize, log: &dyn Fn(String)) -> VertexBake {
    // every vertex of every receiver: (mesh, vertex, slot)
    let mut verts: Vec<(u32, u32, u32)> = Vec::new();
    for (mi, m) in scene.meshes.iter().enumerate() {
        if m.role == Role::Vertex {
            verts.extend((0..m.pos.len()).map(|v| (mi as u32, v as u32, (m.vertex_offset + v) as u32)));
        }
    }
    let mut out = VertexBake { l0: vec![V3::ZERO; total], l1: vec![V3::ZERO; total], groups: 0, invalid: 0 };
    if verts.is_empty() {
        return out;
    }
    // weld by position (0.25 mm) and normal
    let key = |x: &(u32, u32, u32)| {
        let m = &scene.meshes[x.0 as usize];
        let (p, n) = (m.pos[x.1 as usize], m.nrm[x.1 as usize]);
        let q = |a: f32| ((a + 0.000113) * 4000.0).floor() as i32;
        let r = |a: f32| (a * 24.0).round() as i8;
        (q(p.x), q(p.y), q(p.z), r(n.x), r(n.y), r(n.z))
    };
    let keys: Vec<_> = verts.par_iter().map(key).collect();
    let mut order: Vec<u32> = (0..verts.len() as u32).collect();
    order.par_sort_unstable_by_key(|&i| (keys[i as usize], i));
    let mut group_of = vec![0u32; verts.len()];
    let mut groups: Vec<Group> = Vec::new();
    for (k, &i) in order.iter().enumerate() {
        if k == 0 || keys[i as usize] != keys[order[k - 1] as usize] {
            let (m, v, _) = verts[i as usize];
            let m = &scene.meshes[m as usize];
            groups.push(Group { p: m.pos[v as usize], n: m.nrm[v as usize].norm(), two_sided: false, thick: 0.0, through: 0.0 });
        }
        group_of[i as usize] = groups.len() as u32 - 1;
    }
    drop(keys);
    let ng = groups.len();
    // adjacency: triangles per group and edges between groups
    let mut base_of = vec![0u32; scene.meshes.len()];
    let mut acc = 0;
    for (mi, m) in scene.meshes.iter().enumerate() {
        base_of[mi] = acc;
        if m.role == Role::Vertex {
            acc += m.pos.len() as u32;
        }
    }
    // thin shells and sheets that let light through (single-sided meshes; two-sided ones average both sides anyway)
    let mut thin: std::collections::HashMap<(u32, u32), f32> = std::collections::HashMap::new();
    for (i, t) in w.thru.iter().enumerate() {
        if *t >= 0.0 {
            thin.insert(w.src[i], *t);
        }
    }
    let mut adj: Vec<(u32, u32, u32)> = Vec::new(); // group, mesh, tri
    let mut edges: Vec<(u32, u32)> = Vec::new();
    for (mi, m) in scene.meshes.iter().enumerate() {
        if m.role != Role::Vertex {
            continue;
        }
        for (ti, t) in m.idx.iter().enumerate() {
            let g = t.map(|v| group_of[(base_of[mi] + v) as usize]);
            for k in 0..3 {
                adj.push((g[k], mi as u32, ti as u32));
                if g[k] != g[(k + 1) % 3] {
                    edges.push((g[k], g[(k + 1) % 3]));
                    edges.push((g[(k + 1) % 3], g[k]));
                }
            }
            let mt = &scene.mats[m.mat[ti] as usize];
            if mt.two_sided {
                for k in g {
                    groups[k as usize].two_sided = true;
                }
            } else if let Some(&t) = thin.get(&(mi as u32, ti as u32)) {
                for k in g {
                    groups[k as usize].thick = t;
                    groups[k as usize].through = mt.translucency;
                }
            }
        }
    }
    adj.par_sort_unstable();
    edges.par_sort_unstable();
    edges.dedup();
    let csr = |n: usize, it: &mut dyn Iterator<Item = u32>| {
        let mut s = vec![0u32; n + 1];
        for g in it {
            s[g as usize + 1] += 1;
        }
        for i in 0..n {
            s[i + 1] += s[i];
        }
        s
    };
    let adj_s = csr(ng, &mut adj.iter().map(|x| x.0));
    let edge_s = csr(ng, &mut edges.iter().map(|x| x.0));

    #[derive(Clone, Copy, Default)]
    struct St {
        a: Accum,
        m2: f32,
        batches: u32,
        n: u32,
        ok: bool,
    }
    let batch = (cfg.base / 2).clamp(4, 32);
    let quick = cfg.base < 32;
    let max_origins = if quick { 4 } else { MAX_ORIGINS };
    let origins = |g: usize| -> Vec<(V3, V3)> {
        // (point lifted off the triangle, geometric normal on the shaded side)
        let gr = &groups[g];
        let tris = &adj[adj_s[g] as usize..adj_s[g + 1] as usize];
        let mut list: Vec<(V3, V3)> = Vec::with_capacity(max_origins);
        let step = tris.len().div_ceil(max_origins / 2).max(1);
        for (k, t) in tris.iter().step_by(step).enumerate() {
            let m = &scene.meshes[t.1 as usize];
            let id = m.idx[t.2 as usize];
            let p = id.map(|i| m.pos[i as usize]);
            let c = (p[1] - p[0]).cross(p[2] - p[0]);
            if c.len2() < 1e-18 {
                continue;
            }
            let mut n = c.norm();
            if n.dot(gr.n) < 0.0 {
                n = -n;
            }
            let ctr = (p[0] + p[1] + p[2]) / 3.0;
            let d = ctr - gr.p;
            let l = d.len();
            for j in 0..2 {
                // 6 % and 22 % of the way to the centroid, at least 2 mm and at most 1.5 / 5 cm
                let s = [0.06f32, 0.22][j];
                let mx = [0.015f32, 0.05][j];
                let r = (hash2(g as u32, (k * 2 + j) as u32) & 0xff) as f32 / 255.0 * 0.4 + 0.8;
                let dist = (l * s * r).min(mx).max(0.002).min(l * 0.6);
                list.push((gr.p + d * (dist / l.max(1e-9)) + n * EPS, n));
            }
        }
        // drop the ones buried in other geometry
        if !gr.two_sided {
            let keep: Vec<bool> = list.iter().enumerate().map(|(i, (o, n))| {
                let seed = hash2(g as u32, i as u32 ^ 0x77);
                backface_ratio(w, *o, *n, if quick { 2 } else { 3 }, seed) == 0.0 || backface_ratio(w, *o, *n, 12, seed ^ 0x5bd1) < 0.5
            }).collect();
            let mut it = keep.iter();
            list.retain(|_| *it.next().unwrap());
        }
        list
    };
    let run = |g: usize, org: &[(V3, V3)], st: &mut St, batches: u32| {
        let gr = &groups[g];
        let seed = hash2(g as u32, 0x6e624eb7);
        let k = org.len() as u32;
        for _ in 0..batches {
            let mut b = Accum::default();
            let both = gr.two_sided || gr.through > 0.0;
            let sides: &[f32] = if both { &[1.0, -1.0] } else { &[1.0] };
            for (si, &s) in sides.iter().enumerate() {
                let mut one = Accum::default();
                let n = gr.n * s;
                let cnt = batch / sides.len() as u32;
                let i0 = st.n / sides.len() as u32;
                gather(
                    tr,
                    n,
                    i0,
                    cnt,
                    cfg.ratio,
                    seed ^ si as u32,
                    |i, d| {
                        // start on an adjacent triangle that faces the direction: smooth shapes must not shadow themselves
                        let r = (i & 0xff_ffff).wrapping_add(seed);
                        for j in 0..k {
                            let (o, gn) = org[((r + j) % k) as usize];
                            if gn.dot(d) * s > 0.02 {
                                return Some(if s < 0.0 { o - gn * (2.0 * EPS + gr.thick) } else { o });
                            }
                        }
                        None
                    },
                    &mut one,
                );
                // half of the rays went to each side
                b.merge(&one, if gr.two_sided || !both { 1.0 } else if s < 0.0 { 2.0 * gr.through } else { 2.0 - 2.0 * gr.through });
            }
            let l = b.l0.lum() / batch as f32;
            st.m2 += l * l;
            st.batches += 1;
            st.n += batch;
            st.a.merge(&b, 1.0);
        }
    };
    let stat = |s: &St| {
        let l0 = s.a.l0 / s.n.max(1) as f32;
        let m = l0.lum();
        let b = s.batches.max(1) as f32;
        (l0, ((s.m2 / b - m * m).max(0.0) / (b - 1.0).max(1.0)).max((m * 0.002).powi(2)))
    };
    let base = (cfg.base / batch).max(2);
    let mut val: Vec<(Value, bool)> = (0..ng)
        .into_par_iter()
        .with_min_len(64)
        .map(|g| {
            let org = origins(g);
            if org.is_empty() {
                return (Value::default(), false);
            }
            let mut st = St::default();
            st.ok = true;
            run(g, &org, &mut st, base);
            let (l, v) = stat(&st);
            let rel = v.sqrt() / (l.lum() + 0.02);
            let need = ((rel / cfg.error).powi(2) * cfg.base as f32).min(cfg.max as f32) as u32;
            if need > cfg.base {
                run(g, &org, &mut st, (need - cfg.base).div_ceil(batch));
            }
            let (l0, var) = stat(&st);
            (Value { l0, dir: st.a.dir(), var, samples: st.n }, true)
        })
        .collect();
    out.groups = ng;
    out.invalid = val.iter().filter(|v| !v.1).count();
    log(format!("{} vertices in {} groups, {} buried, {:.0} spp", verts.len(), ng, out.invalid, val.iter().map(|v| v.0.samples as f64).sum::<f64>() / ng as f64));

    // buried vertices take the light of their mesh neighbours, then of the volume
    let mut calmed = 0;
    let near = |g: usize| &edges[edge_s[g] as usize..edge_s[g + 1] as usize];
    let mut open: Vec<usize> = (0..ng).filter(|&g| !val[g].1).collect();
    for _ in 0..24 {
        let mut set = Vec::new();
        for &g in &open {
            let (mut a, mut d, mut k) = (V3::ZERO, V3::ZERO, 0.0);
            for e in near(g) {
                let (v, ok) = &val[e.1 as usize];
                if *ok {
                    let q = &groups[e.1 as usize];
                    let wt = (0.05 + q.n.dot(groups[g].n).max(0.0)) / ((q.p - groups[g].p).len() + 0.01);
                    a += v.l0 * wt;
                    d += v.dir * wt;
                    k += wt;
                }
            }
            if k > 0.0 {
                set.push((g, Value { l0: a / k, dir: d / k, var: 0.0, samples: 0 }));
            }
        }
        if set.is_empty() {
            break;
        }
        for (g, v) in set {
            val[g] = (v, true);
        }
        open.retain(|&g| !val[g].1);
    }
    for &g in &open {
        let (l0, d) = vol.sample(groups[g].p + groups[g].n * 0.1);
        val[g] = (Value { l0: l0 * (1.0 + 1.2 * d.dot(groups[g].n)).max(0.1), dir: d, var: 0.0, samples: 0 }, true);
    }

    // a single vertex brighter or darker than everything around it on the same surface is chance, and shows as a smudge the
    // size of its triangles: bring it back to its neighbours
    if cfg.smooth {
        for _ in 0..2 {
            let next: Vec<Option<Value>> = (0..ng)
                .into_par_iter()
                .with_min_len(256)
                .map(|g| {
                    let gr = &groups[g];
                    let v = &val[g].0;
                    let (mut lo, mut hi, mut k) = (f32::INFINITY, 0.0f32, 0);
                    for e in near(g) {
                        let q = &groups[e.1 as usize];
                        if q.n.dot(gr.n) > 0.95 && (q.p - gr.p).len() < 0.8 {
                            let l = val[e.1 as usize].0.l0.lum();
                            lo = lo.min(l);
                            hi = hi.max(l);
                            k += 1;
                        }
                    }
                    let l = v.l0.lum();
                    if k < 4 || !(l > 0.0) {
                        return None;
                    }
                    let to = l.max(lo * 0.9).min(hi * 1.1);
                    if (to - l).abs() < 0.02 * l {
                        return None;
                    }
                    Some(Value { l0: v.l0 * (to / l), var: v.var * (to / l).powi(2), ..*v })
                })
                .collect();
            for (g, v) in next.into_iter().enumerate() {
                if let Some(v) = v {
                    val[g].0 = v;
                    calmed += 1;
                }
            }
        }
        log(format!("{calmed} odd vertices brought back to their neighbours"));
    }

    // residual noise: average neighbours that are statistically the same and face the same way
    if cfg.smooth {
        for _ in 0..4 {
            let next: Vec<(Value, bool)> = (0..ng)
                .into_par_iter()
                .with_min_len(256)
                .map(|g| {
                    let (v, _) = &val[g];
                    let gr = &groups[g];
                    let (mut a, mut d, mut k, mut vr) = (v.l0, v.dir, 1.0f32, v.var);
                    for e in near(g) {
                        let (u, _) = &val[e.1 as usize];
                        let q = &groups[e.1 as usize];
                        let c = q.n.dot(gr.n);
                        let dist = (q.p - gr.p).len();
                        // flat sheets (rugs, boards, table tops) have wide meshes: reach further there
                        let (most, fade) = if c > 0.995 { (0.7, 0.4) } else { (0.25, 0.08) };
                        if c < 0.8 || dist > most {
                            continue;
                        }
                        let df = v.l0.lum() - u.l0.lum();
                        let vv = v.var + u.var;
                        let x = (df * df - vv).max(0.0) / (2.0 * vv + (0.01 * v.l0.lum()).powi(2) + 1e-12);
                        // a noisy neighbour counts less: one lucky ray must not light up everything around it
                        let floor = (0.004 * v.l0.lum()).powi(2) + 1e-10;
                        let trust = ((v.var + floor) / (u.var + floor)).min(1.0);
                        let wt = (-x).exp() * ((c - 0.8) * 5.0) * (-dist / fade).exp() * trust;
                        a += u.l0 * wt;
                        d += u.dir * wt;
                        vr += u.var * wt * wt;
                        k += wt;
                    }
                    // repeated passes average the same samples again: the variance falls more slowly than for new ones
                    (Value { l0: a / k, dir: d / k, var: (vr / (k * k)).max(v.var * 0.4), samples: v.samples }, true)
                })
                .collect();
            val = next;
        }
    }
    for (i, (_, _, slot)) in verts.iter().enumerate() {
        let (v, _) = &val[group_of[i] as usize];
        if let Some(o) = out.l0.get_mut(*slot as usize) {
            *o = v.l0;
            out.l1[*slot as usize] = v.dir;
        }
    }
    out
}
