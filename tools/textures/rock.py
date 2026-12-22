"""
Seamless slab materials: travertine, marbles, limestone, terrazzo. The runtime cuts panels of any size out of them
(random window, mirrored neighbours) and draws the joints itself, so nothing here has an edge.
"""
from __future__ import annotations

from kit import *


def _flow(T, seed, amount, scale=(120, 1200), fine=(10, 120), k=0.15):
    """Displacement field in texels: slow folding plus a fine rag."""
    px = T.w / T.mw
    return ((noise(T, seed, *scale, 1.7) + k * noise(T, seed + 1, *fine, 1.1)) * amount * px,
            (noise(T, seed + 2, *scale, 1.7) + k * noise(T, seed + 3, *fine, 1.1)) * amount * px)


def ridge(f, w):
    """A line where the field crosses zero, `w` in units of the field."""
    return np.exp(-np.abs(f) / w)


def vein(f, T, w, soft=0.0):
    """A line of width w (mm, field or number) where f crosses zero, measured along its slope: even width, no blots."""
    gx = (np.roll(f, -1, 1) - np.roll(f, 1, 1)) / (2 * T.dx)
    gy = (np.roll(f, -1, 0) - np.roll(f, 1, 0)) / (2 * T.dy)
    g = np.sqrt(gx * gx + gy * gy)
    d = np.abs(f) / np.maximum(g, 0.35 * float(np.median(g)))
    return np.exp(-(d / np.maximum(w, 0.05)) ** (1.0 if soft else 1.5)).astype(F)


def travertine(n: int = 2048, ss: int = 2, seed: int = 501):
    """Vein-cut Roman travertine, honed and filled, 2.4 x 1.2 m: beds along u, lenses of paste, chains of voids."""
    t = Tile(n, n // 2, 2400, 1200); T = t.scaled(ss)
    g = rng(seed)
    wx, wy = _flow(T, seed, 7.5, (260, 1700), (16, 120), 0.10)
    W = lambda f: warp(f, wx * 0.5, wy)
    # beds: long, thin, of very different thickness
    b1 = W(noise(T, seed + 10, 34, 220, 0.9, 26))
    b2 = W(noise(T, seed + 11, 9, 60, 0.8, 38))
    b3 = W(noise(T, seed + 12, 2.6, 14, 0.6, 46))
    cloud = noise(T, seed + 13, 60, 500, 1.3, 3.0)
    tone = 0.57 + 0.085 * b1 + 0.070 * b2 + 0.040 * b3 + 0.045 * cloud
    c = ramp(np.clip(tone, 0, 1), [(0, "#9d866a"), (0.28, "#b9a486"), (0.55, "#d0c0a5"), (0.8, "#dfd3bd"), (1, "#eae2d2")])
    # iron-stained partings
    iron = smooth(1.3, 2.7, W(noise(T, seed + 14, 5, 40, 0.8, 40))) * smooth(-0.4, 1.2, b1)
    c = mix(c, hexc("#96744d"), 0.42 * iron)
    # crystalline bands, paler and tighter
    cal = smooth(1.2, 2.4, W(noise(T, seed + 15, 12, 90, 0.9, 26)))
    c = mix(c, hexc("#ede6d6"), 0.35 * cal)
    crumb = noise(T, seed + 16, 1.2, 7, 0.5, 1.8)
    c = c * (1 + 0.030 * crumb)[..., None]
    # voids follow the beds; most are filled with cement of nearly the same colour, a few stay open
    zone = W(smooth(0.2, 1.5, noise(T, seed + 17, 12, 70, 0.8, 24)))
    v = noise(T, seed + 18, 1.8, 14, 0.7, 2.6) + 0.9 * zone + 0.25 * crumb
    void = smooth(2.15, 2.55, v)
    fill = noise(T, seed + 19, 12, 60, 0.8)
    open_ = void * smooth(1.15, 1.6, fill)
    c = mix(c, hexc("#b59d79"), 0.55 * void)
    c = mix(c, hexc("#5d4a33"), 0.85 * open_)
    rim = np.clip(void * (1 - void) * 4, 0, 1)
    c = c * (1 - 0.18 * rim)[..., None]
    h = 0.05 * noise(T, seed + 20, 90, 700, 1.7) - 0.04 * void - 1.1 * open_ - 0.02 * rim + 0.004 * crumb
    rough = 0.34 + 0.10 * void + 0.4 * open_ + 0.03 * crumb - 0.05 * cal + 0.02 * b2
    O = ao(h.astype(F), T, 5, 1.0, dirs=8, steps=4)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.15, 1).astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss))


def _marble_base(n, ss, m=2400.0):
    t = Tile(n, n, m, m)
    return t, t.scaled(ss)


def marble(n: int = 2048, ss: int = 1, seed: int = 511):
    """Polished statuary-white marble, 2.4 m: smoky clouds dragged along one direction, grey veins that fork and fade, gold in their cores."""
    t, T = _marble_base(n, ss)
    dirn = 0.95
    wx, wy = _flow(T, seed, 46, (200, 1700), (14, 160), 0.13)
    vx, vy = _flow(T, seed, 46, (240, 1700), (30, 260), 0.055)
    W = lambda f, k=1.0: warp(f, wx * k, wy * k)
    V = lambda f, k=1.0: warp(f, vx * k, vy * k)
    smoke = W(noise(T, seed + 10, 90, 1500, 1.5, 3.2, dirn))
    wisps = W(noise(T, seed + 11, 14, 260, 1.15, 5.0, dirn), 1.2)
    # vein families: one main direction, thin connecting ones across it
    v1 = V(noise(T, seed + 12, 300, 2200, 1.9, 3.4, dirn))
    v2 = V(noise(T, seed + 13, 150, 900, 1.7, 2.8, dirn + 0.4), 0.8)
    v3 = V(noise(T, seed + 14, 90, 420, 1.5, 2.2, dirn - 0.7), 0.6)
    pres1 = smooth(-1.2, 0.9, noise(T, seed + 15, 200, 1500, 1.4))
    pres2 = smooth(0.0, 1.5, noise(T, seed + 16, 150, 1000, 1.4))
    pres3 = smooth(0.4, 1.9, noise(T, seed + 17, 90, 700, 1.3))
    wid = 0.6 + 0.4 * smooth(-1, 1.5, noise(T, seed + 18, 60, 500, 1.2))
    a = ridge(v1, 0.020 * wid) * pres1
    halo = ridge(v1, 0.17) * pres1
    b = ridge(v2, 0.018 * wid) * pres2
    bh = ridge(v2, 0.10) * pres2
    d = ridge(v3, 0.022) * pres3
    crystal = noise(T, seed + 19, 1.6, 5, 0.15)
    tone = 0.76 + 0.085 * smoke + 0.040 * wisps + 0.012 * crystal - 0.24 * halo - 0.12 * bh
    c = ramp(np.clip(tone, 0, 1), [(0, "#84878b"), (0.45, "#b7b9ba"), (0.72, "#dcdbd7"), (0.86, "#e9e7e2"), (1, "#f3f1ec")])
    c = mix(c, hexc("#5f6368"), np.clip(0.74 * a + 0.46 * b + 0.34 * d, 0, 1))
    c = mix(c, hexc("#b08f5f"), 0.42 * ridge(v1, 0.010) * smooth(0.0, 1.6, noise(T, seed + 20, 120, 900, 1.2)) * pres1)
    c = mix(c, hexc("#c9b48f"), 0.16 * halo * smooth(0.2, 1.8, noise(T, seed + 21, 160, 900, 1.2)))
    rough = 0.115 + 0.022 * a + 0.014 * noise(T, seed + 22, 20, 500, 1.2)
    h = 0.05 * noise(T, seed + 23, 110, 900, 1.8) - 0.006 * a
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.06, 0.4).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


def marble_green(n: int = 2048, ss: int = 1, seed: int = 531):
    """Green serpentine breccia, 2.4 m: dark shards healed by pale jade and white calcite."""
    t, T = _marble_base(n, ss)
    wx, wy = _flow(T, seed, 34, (150, 1300), (18, 160), 0.085)
    W = lambda f, k=1.0: warp(f, wx * k, wy * k)
    g = rng(seed)
    # shards on two scales
    d1, i1 = voronoi(T, poisson(T, 210, seed + 1, 1), 2, (1.0, 1.7))
    d2, i2 = voronoi(T, poisson(T, 62, seed + 2, 1), 2, (1.0, 1.5))
    e1, e2 = W((d1[..., 1] - d1[..., 0]).astype(F)), W((d2[..., 1] - d2[..., 0]).astype(F), 1.1)
    s1 = warp(g.normal(0, 1, i1.max() + 1)[i1[..., 0]].astype(F), wx, wy, order=0)
    s2 = warp(g.normal(0, 1, i2.max() + 1)[i2[..., 0]].astype(F), wx * 1.1, wy * 1.1, order=0)
    cloud = W(noise(T, seed + 3, 30, 500, 1.3, 2.0, 0.7))
    flecks = noise(T, seed + 4, 2.0, 22, 0.8)
    fib = W(noise(T, seed + 5, 3, 70, 0.8, 6, 0.9))
    tone = 0.34 + 0.085 * s1 + 0.055 * s2 + 0.07 * cloud + 0.045 * flecks + 0.035 * fib
    c = ramp(np.clip(tone, 0, 1), [(0, "#07120e"), (0.3, "#12291f"), (0.5, "#1f4132"), (0.72, "#356049"), (1, "#6a9376")])
    mod1 = smooth(-0.7, 1.0, noise(T, seed + 6, 120, 1000, 1.4))
    mod2 = smooth(-0.1, 1.3, noise(T, seed + 7, 90, 700, 1.3))
    jade = np.exp(-e1 / 13) * mod1
    heal = np.exp(-e1 / (3.2 + 2.2 * mod2)) * mod1
    net = np.exp(-e2 / 1.5) * mod2
    v3 = vein(W(noise(T, seed + 8, 160, 1200, 1.7, 2.6, -0.5)), T, 2.6 * np.exp(0.6 * noise(T, seed + 11, 25, 300, 1.1))) * smooth(0.2, 1.4, noise(T, seed + 9, 200, 1200, 1.3))
    c = mix(c, hexc("#4f8064"), 0.40 * jade)
    c = mix(c, hexc("#7fa68b"), np.clip(0.36 * net, 0, 1))
    c = mix(c, hexc("#c3cfc0"), np.clip(0.52 * heal ** 1.6 + 0.62 * v3, 0, 0.9))
    c = c * (1 + 0.05 * noise(T, seed + 10, 1.5, 6, 0.3))[..., None]
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=np.dstack([np.zeros(t.shape + (2,), F), np.ones(t.shape, F)]), rough=np.full(t.shape, 0.12, F), ao=np.ones(t.shape, F), height=np.zeros(t.shape, F))


def marble_dark(n: int = 2048, ss: int = 1, seed: int = 541):
    """Black marble, 2.4 m: near-black limestone, a few bold white calcite veins that swell and pinch, a web of hairlines."""
    t, T = _marble_base(n, ss)
    dirn = -0.75
    wx, wy = _flow(T, seed, 40, (200, 1500), (16, 200), 0.075)
    W = lambda f, k=1.0: warp(f, wx * k, wy * k)
    cloud = W(noise(T, seed + 10, 60, 900, 1.4, 2.0, dirn))
    dust = noise(T, seed + 11, 1.6, 12, 0.5)
    tone = 0.36 + 0.11 * cloud + 0.04 * dust
    c = ramp(np.clip(tone, 0, 1), [(0, "#0b0b0d"), (0.4, "#17171a"), (0.75, "#28272a"), (1, "#3f3c3c")])
    fam = [(300, 2200, 1.9, 3.0, dirn, 1.0), (220, 1300, 1.8, 2.6, dirn + 0.75, 0.9), (110, 600, 1.6, 2.4, dirn - 0.5, 0.8), (70, 380, 1.5, 1.8, dirn + 1.3, 0.7)]
    v = [W(noise(T, seed + 12 + i, a, b, q, st, an), k) for i, (a, b, q, st, an, k) in enumerate(fam)]
    pres = [smooth(lo, hi, noise(T, seed + 20 + i, 150, 1300, 1.4)) for i, (lo, hi) in enumerate(((-1.1, 0.4), (-0.1, 1.2), (0.0, 1.3), (0.3, 1.6)))]
    swell = np.exp(0.75 * noise(T, seed + 30, 25, 330, 1.1))
    grain = 1 + 0.35 * noise(T, seed + 31, 2, 12, 0.6)
    a = vein(v[0], T, 4.2 * swell * grain) * pres[0]
    b = vein(v[1], T, 1.7 * swell * grain) * pres[1]
    d = vein(v[2], T, 0.9 * grain) * pres[2]
    h = vein(v[3], T, 0.7) * pres[3]
    c = mix(c, hexc("#77736d"), 0.10 * vein(v[0], T, 26, 1) * pres[0])
    c = mix(c, hexc("#8f887d"), np.clip(0.55 * d + 0.38 * h, 0, 0.7))
    c = mix(c, hexc("#dcd6cb"), np.clip(0.95 * a + 0.75 * b, 0, 0.95))
    c = mix(c, hexc("#b08c5e"), 0.35 * a * smooth(0.4, 1.8, noise(T, seed + 32, 90, 700, 1.2)))
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=np.dstack([np.zeros(t.shape + (2,), F), np.ones(t.shape, F)]), rough=np.full(t.shape, 0.12, F), ao=np.ones(t.shape, F), height=np.zeros(t.shape, F))


def limestone(n: int = 1024, ss: int = 2, seed: int = 551):
    """Honed Jura limestone, 1.5 m: calm beige paste full of crushed shell, soft sponge clouds, brown stylolite seams."""
    t = Tile(n, n, 1500, 1500); T = t.scaled(ss)
    g = rng(seed)
    cloud = noise(T, seed + 1, 160, 1200, 1.4, 1.5, 0.1)
    puff = noise(T, seed + 2, 14, 90, 1.0, 1.5, 0.1)
    grain = noise(T, seed + 3, 1.4, 6, 0.2)
    ool = noise(T, seed + 4, 2.4, 11, 0.4)
    sponge = smooth(0.7, 1.7, puff + 0.35 * noise(T, seed + 5, 3, 16, 0.7))
    tone = 0.56 + 0.035 * cloud + 0.025 * puff + 0.040 * grain + 0.050 * ool
    c = ramp(np.clip(tone, 0, 1), [(0, "#a2937b"), (0.4, "#bfb19a"), (0.65, "#cfc3ae"), (1, "#e2d9c7")])
    c = mix(c, hexc("#b7a68b"), 0.45 * sponge)
    # crushed shell: chips of all sizes, lying roughly in the bed, pale or brown with a thin dark rim
    for k, r0, r1, col, a, sd in ((9000, 0.5, 1.8, "#e9e2d3", 0.75, 20), (5200, 0.5, 1.5, "#94836a", 0.65, 21), (900, 1.5, 5.0, "#ddd2bd", 0.8, 22), (380, 1.5, 4.2, "#a08c70", 0.7, 23)):
        r = rng(seed + sd)
        p = np.stack([r.uniform(0, 1500, k), r.uniform(0, 1500, k)], -1)
        rx = r.uniform(r0, r1, k) * np.exp(r.normal(0, 0.2, k))
        d = discs(T, p, rx, rx * r.uniform(0.3, 0.8, k), r.normal(0.1, 0.7, k), 1.0, "max", 0.5)
        d = d + 0.10 * ool * (d > 0)
        rim = smooth(0.05, 0.3, d) * smooth(0.75, 0.4, d)
        c = mix(c, hexc("#8c7b62"), 0.35 * rim * (r1 > 2))
        c = mix(c, hexc(col), a * smooth(0.25, 0.6, d))
    # stylolites: ragged seams along the bed
    wx, wy = _flow(T, seed + 30, 5, (20, 160), (2.4, 14), 0.25)
    f = warp(noise(T, seed + 6, 150, 1100, 1.7, 5, 0.1), wx, wy)
    sty = vein(f, T, 0.9) * smooth(-0.1, 1.2, noise(T, seed + 8, 90, 700, 1.3))
    c = mix(c, hexc("#7c6749"), 0.62 * sty)
    c = mix(c, hexc("#b39f80"), 0.25 * vein(f, T, 9, 1) * smooth(-0.1, 1.2, noise(T, seed + 8, 90, 700, 1.3)))
    k = 700
    pit = discs(T, np.stack([g.uniform(0, 1500, k), g.uniform(0, 1500, k)], -1), g.uniform(0.5, 1.6, k), g.uniform(0.4, 1.1, k), g.uniform(0, 3, k), g.uniform(0.4, 1, k), "max", 0.7)
    c = mix(c, hexc("#83745e"), 0.7 * pit)
    h = 0.05 * noise(T, seed + 9, 100, 700, 1.7) + 0.008 * grain - 0.25 * pit - 0.06 * sty
    rough = 0.38 + 0.025 * grain + 0.02 * puff + 0.2 * pit + 0.08 * sty
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.2, 0.9).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


def terrazzo(n: int = 2048, ss: int = 2, seed: int = 561):
    """Polished Venetian terrazzo, 1.2 m: crushed marble in five grades (up to 25 mm), sharp corners, colour families, cement-tight."""
    t = Tile(n, n, 1200, 1200); T = t.scaled(ss)
    g = rng(seed)
    pal = np.stack([hexc(q) for q in ("#f1ece1", "#ddd3c2", "#c2b8a8", "#99938a", "#6d6964", "#c9a07c", "#a8694c", "#5e7468", "#38383a", "#d8b98f")])
    w = np.array([27, 28, 22, 9, 3.2, 5, 1.8, 1.6, 1.0, 4.0]); w /= w.sum()
    grain = noise(T, seed + 1, 0.8, 3, 0.1)
    c = hexc("#cdc2b0") * (1 + 0.035 * grain + 0.03 * noise(T, seed + 2, 30, 500, 1.3))[..., None]
    rough = np.full(T.shape, 0.21, F) + 0.02 * grain
    done = np.zeros(T.shape, F)
    grades = ((27, (1.0, 7.0), 0.5), (17, (0.8, 4.6), 0.66), (10.0, (0.5, 2.6), 0.75), (5.4, (0.3, 1.5), 0.8), (3.0, (0.25, 0.85), 0.75))
    for s, (dist, grow, frac) in enumerate(grades):
        pts = poisson(T, dist, seed + 10 * s + 3, 0)
        k = len(pts)
        # a chip = its cell of a multiplicatively squeezed raster, shrunk: convex, straight-sided, sharp
        st = (1.0, g.uniform(1.05, 1.35))
        d, i = voronoi(T, pts, 3, st)
        i0 = i[..., 0]
        e = np.minimum(d[..., 1] - d[..., 0], 1e3) * 0.5 - g.uniform(*grow, k)[i0]
        e = e + 0.10 * noise(T, seed + 10 * s + 5, 1.0, 6, 0.7)
        m = smooth(-0.16, 0.16, e) * (g.random(k) < frac)[i0] * (1 - done)
        cid = g.choice(len(w), k, p=w)[i0]
        ph = g.uniform(0, 100, k)[i0]
        vein = noise(T, seed + 10 * s + 6, 2, 30, 1.0, 2.4, s * 0.7)
        crys = noise(T, seed + 10 * s + 7, 1.2, 5, 0.2)
        cc = pal[cid] * (1 + 0.07 * vein + 0.05 * np.sin(vein * 3.2 + ph) + 0.03 * crys + g.normal(0, 0.08, k)[i0])[..., None]
        c = mix(c, cc, m)
        c = c * (1 - 0.13 * m * smooth(0.55, 0.0, e))[..., None]
        rough = lerp(rough, 0.115 + 0.012 * vein, m)
        done = np.maximum(done, m)
    haze = noise(T, seed + 80, 60, 700, 1.3)
    h = 0.010 * done + 0.045 * noise(T, seed + 81, 90, 700, 1.7)
    pin = discs(T, np.stack([g.uniform(0, T.mw, 500), g.uniform(0, T.mh, 500)], -1), g.uniform(0.3, 0.8, 500), None, 0, 1.0, "max", 0.8)
    c = mix(c, hexc("#7d7263"), 0.7 * pin)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal((h - 0.1 * pin).astype(F), T, 1.0), ss), rough=down(np.clip(rough + 0.018 * haze + 0.3 * pin, 0.06, 0.6).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


def vct(n: int = 1024, ss: int = 2, seed: int = 571):
    """Marbled linoleum, 1.2 m, near white (tinted): short dragged streaks of three tones, waxed, scuffed."""
    t = Tile(n, n, 1200, 1200); T = t.scaled(ss)
    g = rng(seed)
    wx, wy = _flow(T, seed, 7, (40, 400), (6, 40), 0.2)
    s1 = warp(noise(T, seed + 1, 4, 34, 0.7, 5.5), wx, wy)
    s2 = warp(noise(T, seed + 2, 2.5, 20, 0.6, 7), wx, wy)
    fine = noise(T, seed + 3, 0.9, 4, 0.3)
    tone = 0.78 + 0.12 * smooth(0.5, 1.5, s1) - 0.14 * smooth(0.8, 1.9, -s1) + 0.08 * smooth(0.8, 1.6, s2) - 0.09 * smooth(1.0, 2.0, -s2) + 0.014 * fine
    k = 420
    scuff, _ = strokes(T, fibre_lines(T, k, (15, 120), 0.06, seed + 4, seg=6), rad=g.uniform(0.3, 0.9, k), val=g.uniform(0.15, 0.8, k), profile="mask")
    c = np.ones(T.shape + (3,), F) * tone[..., None]
    wax = noise(T, seed + 5, 20, 300, 1.2, 2.5, 0.6)
    rough = 0.27 + 0.035 * wax + 0.13 * scuff + 0.01 * fine
    h = 0.006 * noise(T, seed + 6, 2, 9, 0.6) + 0.05 * noise(T, seed + 7, 60, 400, 1.6) - 0.02 * scuff
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.12, 0.9).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))
