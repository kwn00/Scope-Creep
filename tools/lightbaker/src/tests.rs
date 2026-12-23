//! Transport tests against closed-form results.
use crate::cache::Cache;
use crate::integrate::{gather, Accum, Tracer, EPS};
use crate::lights::Lights;
use crate::math::*;
use crate::scene::*;
use crate::synth::*;

fn l0(s: &Scene, p: V3, n: V3, rays: u32, ratio: f32, cached: bool) -> (V3, V3) {
    let w = World::new(s);
    let lights = Lights::new(&w, &s.lights);
    let cache = if cached { Some(Cache::build(&w, &lights, 20_000, 256, 64)) } else { None };
    let t = Tracer { w: &w, lights: &lights, cache: cache.as_ref(), near: 0.4, max_depth: 40 };
    let mut a = Accum::default();
    let mut total = Accum::default();
    let k = 8;
    for i in 0..k {
        a = Accum::default();
        gather(&t, n, 0, rays / k, ratio, 100 + i, |_, _| Some(p + n * EPS), &mut a);
        total.merge(&a, 1.0 / rays as f32);
    }
    let _ = a;
    (total.l0, total.dir())
}
fn close(a: f32, b: f32, tol: f32, what: &str) {
    assert!((a - b).abs() <= tol * b.abs().max(1e-6), "{what}: got {a}, expected {b}");
}

#[test]
fn furnace() {
    // closed box, every wall emits 1 and reflects 60 %: radiance is 1 / (1 - 0.6) everywhere
    let mut s = scene(vec![mat("wall", 0.6, 1.0)]);
    s.meshes.push(cube(Role::Occluder, v3(-2.0, 0.0, -3.0), v3(2.0, 2.5, 3.0), 0, true));
    for cached in [false, true] {
        for (p, n) in [(v3(0.0, 0.0, 0.0), v3(0.0, 1.0, 0.0)), (v3(1.9, 0.0, 2.9), v3(0.0, 1.0, 0.0)), (v3(2.0, 1.0, 1.0), v3(-1.0, 0.0, 0.0))] {
            let (l, d) = l0(&s, p, n, 4096, 0.5, cached);
            close(l.x, 2.5, 0.02, "furnace");
            // uniform light: mean direction = half the normal
            assert!((d - n * 0.5).len() < 0.03, "direction {d:?}");
        }
    }
}

#[test]
fn rect_light_analytic() {
    // 1.2 x 0.6 m panel 2.7 m above the floor, hanging in a black void; and the same as a virtual rect light
    let (c, h) = (v3(0.4, 2.7, -0.2), 2.7f32);
    let q = [c + v3(-0.6, 0.0, -0.3), c + v3(0.6, 0.0, -0.3), c + v3(0.6, 0.0, 0.3), c + v3(-0.6, 0.0, 0.3)];
    for virt in [false, true] {
        let mut s = scene(vec![mat("black", 0.0, 0.0), mat("panel", 0.0, 4.0)]);
        s.meshes.push(quad(Role::Occluder, v3(-20.0, 0.0, 20.0), v3(20.0, 0.0, 20.0), v3(20.0, 0.0, -20.0), v3(-20.0, 0.0, -20.0), 0));
        if virt {
            s.lights.push(JLight { kind: "rect".into(), pos: c.arr(), dir: None, right: None, size: Some([1.2, 0.6]), color: [1.0; 3], intensity: 4.0, angle: None, penumbra: None, radius: None, profile: None });
        } else {
            s.meshes.push(quad(Role::Occluder, q[0], q[1], q[2], q[3], 1));
            assert!(s.meshes[1].nrm[0].y < -0.99);
        }
        for p in [v3(0.0, 0.0, 0.0), v3(3.0, 0.0, 1.0), v3(0.4, h - 0.15, -0.2)] {
            let n = v3(0.0, 1.0, 0.0);
            let want = polygon_irradiance(p + n * EPS, n, &q, 4.0) / std::f32::consts::PI;
            let (l, d) = l0(&s, p, n, 32768, 1.0, false);
            close(l.x, want, 0.015, "rect light");
            let to = (c - p).norm();
            assert!(d.norm().dot(to) > 0.98, "direction {d:?} vs {to:?}");
        }
        // hemisphere rays alone agree with the combined estimate (only real geometry can be hit)
        if !virt {
            let want = polygon_irradiance(v3(0.0, EPS, 0.0), v3(0.0, 1.0, 0.0), &q, 4.0) / std::f32::consts::PI;
            let (l, _) = l0(&s, v3(0.0, 0.0, 0.0), v3(0.0, 1.0, 0.0), 1 << 17, 1e-6, false);
            close(l.x, want, 0.04, "hemisphere only");
        }
    }
}

#[test]
fn point_and_spot() {
    let mut s = scene(vec![mat("black", 0.0, 0.0)]);
    s.meshes.push(quad(Role::Occluder, v3(-20.0, 0.0, 20.0), v3(20.0, 0.0, 20.0), v3(20.0, 0.0, -20.0), v3(-20.0, 0.0, -20.0), 0));
    let light = |kind: &str| JLight { kind: kind.into(), pos: [0.0, 2.0, 0.0], dir: None, right: None, size: None, color: [1.0, 0.5, 0.25], intensity: 8.0, angle: Some(40.0), penumbra: Some(0.2), radius: Some(0.02), profile: None };
    s.lights.push(light("point"));
    let up = v3(0.0, 1.0, 0.0);
    let (l, _) = l0(&s, v3(1.0, 0.0, 0.0), up, 512, 1.0, false);
    let d2 = 5.0f32;
    let want = 8.0 / d2 * (2.0 / d2.sqrt()) / std::f32::consts::PI;
    close(l.x, want, 0.01, "point r");
    close(l.z, want * 0.25, 0.01, "point b");
    s.lights[0] = light("spot");
    let (l, _) = l0(&s, v3(0.3, 0.0, 0.0), up, 512, 1.0, false);
    let d2 = 4.09f32;
    close(l.x, 8.0 / d2 * (2.0 / d2.sqrt()) / std::f32::consts::PI, 0.01, "spot centre");
    let (l, _) = l0(&s, v3(2.5, 0.0, 0.0), up, 512, 1.0, false);
    assert!(l.x < 1e-6, "outside the cone: {l:?}");
}

#[test]
fn lamps_that_point_elsewhere_cost_no_samples() {
    // a notice washed by one lamp, beside a track of strong narrow spots that never reach it
    let mut s = scene(vec![mat("black", 0.0, 0.0)]);
    s.meshes.push(quad(Role::Occluder, v3(-20.0, 0.0, 20.0), v3(20.0, 0.0, 20.0), v3(20.0, 0.0, -20.0), v3(-20.0, 0.0, -20.0), 0));
    let spot = |x: f32, i: f32, a: f32| JLight { kind: "spot".into(), pos: [x, 2.0, 0.0], dir: Some([0.0, -1.0, 0.0]), right: None, size: None, color: [1.0; 3], intensity: i, angle: Some(a), penumbra: Some(0.4), radius: Some(0.02), profile: None };
    s.lights.push(spot(0.0, 4.0, 35.0));
    let up = v3(0.0, 1.0, 0.0);
    let alone = l0(&s, V3::ZERO, up, 64, 1.0, false).0.x;
    for k in 0..12 {
        s.lights.push(spot(1.2 + 0.4 * k as f32, 400.0, 18.0));
    }
    let (l, _) = l0(&s, V3::ZERO, up, 64, 1.0, false);
    close(l.x, alone, 0.002, "same light, same noise");
}

#[test]
fn sun_bounce() {
    // a 1 m² sunlit patch (slightly raised) under a black sky lights a point facing it
    let mut s = scene(vec![mat("patch", 0.5, 0.0), mat("black", 0.0, 0.0)]);
    s.meshes.push(quad(Role::Occluder, v3(-0.5, 0.0, 0.5), v3(0.5, 0.0, 0.5), v3(0.5, 0.0, -0.5), v3(-0.5, 0.0, -0.5), 0));
    s.sun = Sun { to_sun: v3(0.6, 0.8, 0.0), irradiance: v3(4.0, 3.0, 2.0), cos_radius: 1.0 };
    let q = [v3(-0.5, 0.0, 0.5), v3(0.5, 0.0, 0.5), v3(0.5, 0.0, -0.5), v3(-0.5, 0.0, -0.5)];
    let (p, n) = (v3(0.2, 1.0, 0.0), v3(0.0, -1.0, 0.0));
    let radiance = 0.5 * 4.0 * 0.8 / std::f32::consts::PI;
    let want = polygon_irradiance(p, n, &q, radiance) / std::f32::consts::PI;
    for cached in [false, true] {
        let (l, _) = l0(&s, p, n, 16384, 0.5, cached);
        close(l.x, want, 0.03, "sun bounce");
        close(l.y / l.x, 0.75, 0.01, "sun colour");
        // direct sun on the receiver is never reported
        let (l, _) = l0(&s, v3(0.0, 0.0, 0.0), v3(0.0, 1.0, 0.0), 256, 0.5, cached);
        assert!(l.max_comp() < 1e-6, "direct sun leaked into the bake: {l:?}");
    }
}

fn cornell() -> Scene {
    let mut s = scene(vec![mat("white", 0.7, 0.0), mat("red", 0.4, 0.0), mat("panel", 0.0, 6.0), mat("box", 0.5, 0.0)]);
    s.mats[1].albedo = v3(0.6, 0.08, 0.06);
    let mut room = cube(Role::Occluder, v3(-2.0, 0.0, -2.0), v3(2.0, 3.0, 2.0), 0, true);
    room.mat[2] = 1;
    room.mat[3] = 1;
    s.meshes.push(room);
    // like the game's fixtures: only the underside glows (a glowing top would light the hidden gap)
    let mut panel = cube(Role::Occluder, v3(-0.4, 2.95, -0.3), v3(0.4, 2.98, 0.3), 1, false);
    panel.mat[6] = 2;
    panel.mat[7] = 2;
    s.meshes.push(panel);
    s.meshes.push(cube(Role::Occluder, v3(0.3, 0.0, -1.0), v3(1.1, 1.2, -0.2), 3, false));
    s
}

#[test]
fn cache_matches_reference() {
    let s = cornell();
    let mut worst = 0.0f32;
    for (p, n) in [
        (v3(-1.0, 0.0, 0.5), v3(0.0, 1.0, 0.0)),
        (v3(0.2, 0.0, -0.6), v3(0.0, 1.0, 0.0)), // right next to the box
        (v3(0.0, 1.5, -2.0), v3(0.0, 0.0, 1.0)),
        (v3(-1.5, 3.0, 1.5), v3(0.0, -1.0, 0.0)), // ceiling: only bounced light
        (v3(1.95, 0.05, -2.0), v3(0.0, 0.0, 1.0)), // corner
    ] {
        let (a, da) = l0(&s, p, n, 16384, 1.0, false);
        let (b, db) = l0(&s, p, n, 16384, 1.0, true);
        worst = worst.max(((a.lum() - b.lum()) / a.lum()).abs());
        assert!((a.lum() - b.lum()).abs() < 0.015 * a.lum(), "{p:?}: reference {a:?}, cache {b:?}");
        assert!((da - db).len() < 0.03, "{p:?}: direction {da:?} vs {db:?}");
    }
    println!("worst cache error {:.2} %", worst * 100.0);
}

#[test]
fn energy_is_conserved() {
    // black room: what the walls receive equals what the lamp and the panel send out
    let mut s = scene(vec![mat("black", 0.0, 0.0), mat("panel", 0.0, 5.0)]);
    s.meshes.push(cube(Role::Occluder, v3(-2.0, 0.0, -1.5), v3(2.0, 3.0, 1.5), 0, true));
    s.meshes.push(cube(Role::Occluder, v3(-0.3, 1.4, -0.3), v3(0.3, 1.5, 0.3), 1, false));
    s.lights.push(JLight { kind: "point".into(), pos: [1.2, 2.0, 0.5], dir: None, right: None, size: None, color: [1.0; 3], intensity: 2.0, angle: None, penumbra: None, radius: Some(0.0), profile: None });
    let w = World::new(&s);
    let lights = Lights::new(&w, &s.lights);
    let t = Tracer { w: &w, lights: &lights, cache: None, near: 0.0, max_depth: 2 };
    let mut flux = 0.0f64;
    let room = &s.meshes[0];
    let k = 1500;
    for (i, tri) in room.idx.iter().enumerate() {
        let p = tri.map(|j| room.pos[j as usize]);
        let area = (p[1] - p[0]).cross(p[2] - p[0]).len() * 0.5;
        let n = room.nrm[tri[0] as usize];
        for j in 0..k {
            let u = sobol2(j, i as u32);
            let q = p[0] * (1.0 - u[0].sqrt()) + p[1] * (u[0].sqrt() * (1.0 - u[1])) + p[2] * (u[0].sqrt() * u[1]);
            let mut a = Accum::default();
            gather(&t, n, 0, 8, 2.0, j ^ (i as u32) << 16, |_, _| Some(q + n * EPS), &mut a);
            flux += (a.l0.x / 8.0 * std::f32::consts::PI * area / k as f32) as f64;
        }
    }
    let pi = std::f64::consts::PI;
    // the box shadows part of the lamp: that light lands on the black box and is lost
    let panel = 5.0 * pi * (2.0 * 0.36 + 4.0 * 0.06);
    let lamp = 4.0 * pi * 2.0;
    assert!(flux < (panel + lamp) * 1.01, "more light arrives ({flux}) than is emitted ({})", panel + lamp);
    assert!(flux > panel + lamp * 0.85, "light is lost: {flux} of {}", panel + lamp);
    // without the point light the balance is exact
    s.lights.clear();
    let lights = Lights::new(&w, &s.lights);
    let t = Tracer { w: &w, lights: &lights, cache: None, near: 0.0, max_depth: 2 };
    let mut flux = 0.0f64;
    for (i, tri) in room.idx.iter().enumerate() {
        let p = tri.map(|j| room.pos[j as usize]);
        let area = (p[1] - p[0]).cross(p[2] - p[0]).len() * 0.5;
        let n = room.nrm[tri[0] as usize];
        for j in 0..k {
            let u = sobol2(j, i as u32);
            let q = p[0] * (1.0 - u[0].sqrt()) + p[1] * (u[0].sqrt() * (1.0 - u[1])) + p[2] * (u[0].sqrt() * u[1]);
            let mut a = Accum::default();
            gather(&t, n, 0, 8, 2.0, j ^ (i as u32) << 16, |_, _| Some(q + n * EPS), &mut a);
            flux += (a.l0.x / 8.0 * std::f32::consts::PI * area / k as f32) as f64;
        }
    }
    assert!((flux / panel - 1.0).abs() < 0.015, "panel flux {flux} of {panel}");
}

#[test]
fn sky_through_glass_and_portal() {
    // closed black room with one opening; three ways to close it: nothing, glass pane, painted sky
    let (lo, hi) = (v3(-2.0, 0.0, -2.0), v3(2.0, 3.0, 2.0));
    let win = [v3(-0.5, 1.0, -2.0), v3(-0.5, 2.0, -2.0), v3(0.5, 2.0, -2.0), v3(0.5, 1.0, -2.0)];
    let (p, n) = (v3(0.3, 0.0, 0.5), v3(0.0, 1.0, 0.0));
    let want = polygon_irradiance(p + n * EPS, n, &win, 2.0) / std::f32::consts::PI;
    for mode in 0..3 {
        // thin wall: a deep reveal would hide part of the sky from the open window
        let t = -2.02;
        let mut s = scene(vec![mat("black", 0.0, 0.0), glass(0.8), mat("skyWindow", 0.0, 0.0)]);
        s.sky = Sky { zenith: V3::splat(2.0), horizon: V3::splat(2.0), ground: V3::splat(2.0), map: None };
        for (a, b) in [
            (v3(lo.x, lo.y, t), v3(-0.5, hi.y, -2.0)),
            (v3(0.5, lo.y, t), v3(hi.x, hi.y, -2.0)),
            (v3(-0.5, lo.y, t), v3(0.5, 1.0, -2.0)),
            (v3(-0.5, 2.0, t), v3(0.5, hi.y, -2.0)),
            (v3(lo.x, -0.2, t), v3(hi.x, 0.0, 2.0)),
            (v3(lo.x, 3.0, t), v3(hi.x, 3.2, 2.2)),
            (v3(lo.x - 0.2, 0.0, t), v3(lo.x, 3.0, 2.2)),
            (v3(hi.x, 0.0, t), v3(hi.x + 0.2, 3.0, 2.2)),
            (v3(lo.x, 0.0, 2.0), v3(hi.x, 3.0, 2.2)),
        ] {
            s.meshes.push(cube(Role::Occluder, a, b, 0, false));
        }
        let mut k = 1.0;
        if mode == 1 {
            s.meshes.push(cube(Role::Occluder, v3(-0.5, 1.0, -2.02), v3(0.5, 2.0, -2.0), 1, false));
            k = 0.8;
        } else if mode == 2 {
            s.meshes.push(cube(Role::Occluder, v3(-0.5, 1.0, -2.02), v3(0.5, 2.0, -2.0), 2, false));
        }
        let (l, _) = l0(&s, p, n, 1 << 15, 0.5, false);
        close(l.x, want * k, if mode == 0 { 0.06 } else { 0.03 }, ["open", "glass", "portal"][mode]);
    }
}

#[test]
fn light_tree_probabilities_sum_to_one() {
    let mut s = scene(vec![mat("wall", 0.5, 0.0), mat("panel", 0.0, 3.0)]);
    let mut r = Rng::new(1, 1);
    for _ in 0..120 {
        let p = v3(r.f() * 30.0 - 15.0, 3.0 + r.f(), r.f() * 30.0 - 15.0);
        s.meshes.push(cube(Role::Occluder, p, p + v3(1.2, 0.05, 0.6), 1, false));
    }
    let w = World::new(&s);
    let lights = Lights::new(&w, &s.lights);
    let mut kept = 0.0;
    for k in 0..40 {
        let p = v3(r.f() * 30.0 - 15.0, r.f() * 2.0, r.f() * 30.0 - 15.0);
        let n = [V3::ZERO, v3(0.0, 1.0, 0.0), v3(1.0, 0.0, 0.0), v3(0.0, 0.0, -1.0)][k % 4];
        let sum: f32 = (0..lights.list.len() as u32).map(|i| lights.pmf(p, n, i)).sum();
        // descents that end in a branch without any importance lose a little probability (never bias)
        assert!(sum <= 1.0001, "sum {sum}");
        kept += sum / 40.0;
        for _ in 0..50 {
            if let Some((i, pmf)) = lights.select(p, n, r.f()) {
                let q = lights.pmf(p, n, i);
                assert!((pmf - q).abs() < 1e-4 * q.max(1e-3), "{pmf} vs {q}");
            }
        }
    }
    assert!(kept > 0.75, "the tree wastes {:.0} % of the samples", 100.0 - kept * 100.0);
}

#[test]
fn spot_profiles_have_their_shape() {
    use crate::lights::Profile::*;
    // peak near one, dark at the edge, never negative
    for p in [Spot, Scallop, Par, Bulkhead, Ring, Gobo, Blinds] {
        let mut top = 0.0f32;
        for i in 0..200 {
            for j in 0..32 {
                let x = i as f32 / 199.0;
                let (s, c) = (j as f32 * 0.19635).sin_cos();
                let v = p.eval(x, x * c, x * s);
                assert!((0.0..=1.35).contains(&v), "{p:?} {x} {v}");
                top = top.max(v);
            }
        }
        assert!(top > 0.6, "{p:?} {top}");
        assert!(p.eval(1.0, 1.0, 0.0) < 0.05, "{p:?}");
    }
    assert!(Scallop.eval(0.83, 0.83, 0.0) > Scallop.eval(0.5, 0.5, 0.0) * 1.6);
    assert!(Spot.eval(0.0, 0.0, 0.0) > Spot.eval(0.6, 0.6, 0.0) * 3.0);
}

/// A narrow room: saturated orange left wall, cobalt right wall, white rest.
fn painted() -> Scene {
    let mut s = scene(vec![mat("white", 0.8, 0.0), mat("orange", 0.4, 0.0), mat("cobalt", 0.4, 0.0), mat("panel", 0.0, 6.0)]);
    s.mats[1].albedo = v3(0.75, 0.22, 0.03);
    s.mats[2].albedo = v3(0.03, 0.09, 0.55);
    let mut room = cube(Role::Occluder, v3(-1.5, 0.0, -2.0), v3(1.5, 3.0, 2.0), 0, true);
    (room.mat[0], room.mat[1]) = (2, 2); // +x
    (room.mat[2], room.mat[3]) = (1, 1); // -x
    s.meshes.push(room);
    let mut panel = cube(Role::Occluder, v3(-0.3, 2.95, -0.6), v3(0.3, 2.98, 0.6), 0, false);
    (panel.mat[6], panel.mat[7]) = (3, 3);
    s.meshes.push(panel);
    s
}

#[test]
fn saturated_walls_bleed_into_the_room() {
    let s = painted();
    let up = v3(0.0, 1.0, 0.0);
    let (left, right, mid) = (v3(-1.35, 0.0, 0.3), v3(1.35, 0.0, 0.3), v3(0.0, 0.0, 0.3));
    for p in [left, right, mid] {
        let (a, _) = l0(&s, p, up, 32768, 1.0, false);
        let (b, _) = l0(&s, p, up, 32768, 1.0, true);
        // every channel on its own: a cache that only gets the brightness right would grey out the room
        for k in 0..3 {
            close(b[k], a[k], 0.025, "colour channel");
        }
    }
    let (l, _) = l0(&s, left, up, 16384, 1.0, true);
    let (r, _) = l0(&s, right, up, 16384, 1.0, true);
    let (m, _) = l0(&s, mid, up, 16384, 1.0, true);
    println!("floor next to orange {l:?}, middle {m:?}, next to cobalt {r:?}");
    assert!(l.x / l.z > 1.2 * (m.x / m.z), "orange does not reach the floor");
    assert!(r.z / r.x > 1.12 * (m.z / m.x), "cobalt does not reach the floor");
}

#[test]
fn slats_in_front_of_a_coloured_wall() {
    // 3 cm slats with 3 cm gaps, 3 cm deep: thinner than any cell of the cache
    let mut s = painted();
    s.mats.push(mat("oak", 0.45, 0.0));
    for i in 0..50 {
        let z = -1.5 + i as f32 * 0.06;
        s.meshes.push(cube(Role::Occluder, v3(-1.5, 0.0, z), v3(-1.47, 3.0, z + 0.03), 4, false));
    }
    // in a gap on the wall, on the front of a slat, on its flank
    for (p, n) in [(v3(-1.5, 1.3, 0.045 - 0.0), v3(1.0, 0.0, 0.0)), (v3(-1.47, 1.3, 0.015), v3(1.0, 0.0, 0.0)), (v3(-1.485, 1.3, 0.03), v3(0.0, 0.0, 1.0))] {
        let (a, _) = l0(&s, p, n, 32768, 1.0, false);
        let (b, _) = l0(&s, p, n, 32768, 1.0, true);
        for k in 0..3 {
            close(b[k], a[k], 0.04, "between the slats");
        }
    }
}

#[test]
fn hundreds_of_tiny_lamps_are_not_noisier_than_one_panel() {
    // 400 festoon bulbs of 3 cm: what each contributes is tiny, all of them together light the room
    let mut s = scene(vec![mat("white", 0.6, 0.0), mat("bulb", 0.0, 60.0)]);
    s.meshes.push(cube(Role::Occluder, v3(-5.0, 0.0, -5.0), v3(5.0, 4.0, 5.0), 0, true));
    for i in 0..400 {
        let (x, z) = ((i % 20) as f32 * 0.45 - 4.3, (i / 20) as f32 * 0.45 - 4.3);
        s.meshes.push(cube(Role::Occluder, v3(x, 3.5, z), v3(x + 0.03, 3.53, z + 0.03), 1, false));
    }
    let up = v3(0.0, 1.0, 0.0);
    let w = World::new(&s);
    let lights = Lights::new(&w, &s.lights);
    let cache = Cache::build(&w, &lights, 20_000, 128, 64);
    let t = Tracer { w: &w, lights: &lights, cache: Some(&cache), near: 0.4, max_depth: 8 };
    // spread of independent estimates with the samples a lightmap texel gets at first
    let est: Vec<f32> = (0..64)
        .map(|k| {
            let mut a = Accum::default();
            gather(&t, up, 0, 96, 0.75, 1000 + k, |_, _| Some(v3(0.3, EPS, 0.2)), &mut a);
            a.l0.lum() / 96.0
        })
        .collect();
    let m = est.iter().sum::<f32>() / 64.0;
    let sd = (est.iter().map(|e| (e - m).powi(2)).sum::<f32>() / 63.0).sqrt();
    println!("mean {m:.3}, spread {:.1} %", sd / m * 100.0);
    assert!(sd / m < 0.08, "{} %", sd / m * 100.0);
}
