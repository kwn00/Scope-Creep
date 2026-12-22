"""Cast, coated, printed and rolled surfaces: board-marked concrete, limewash, epoxy, wallpaper, perforated and steel plate."""
from __future__ import annotations

from kit import *
from hard import _concrete_base, _cracks
from wood import Species, board

PINE = Species("#c9c9c9", "#7a7a7a", "#a8a8a8", "#555555", 6.4, 1.0, 0.02, 0.02, 24, 0.05, 0.2, 0.7)


def board_concrete(n: int = 2048, ss: int = 2, seed: int = 601):
    """Board-marked concrete, 2.4 x 1.2 m: eight rows of 150 mm sawn boards along u, each with its own grain, step and leak."""
    t = Tile(n, n // 2, 2400, 1200); T = t.scaled(ss)
    rows, bw = 8, 150.0
    g = rng(seed)
    c, tone, sand = _concrete_base(T, seed + 1, light="#b3afa7", dark="#76736d", mid_c="#969189")
    x, y = T.grid()
    bt = Tile(T.w, T.h // rows, T.mw, bw)
    bx, by = bt.grid()
    joints = [[0], [0, 1350], [0], [0, 900], [0, 1700], [0], [0, 1150], [0]]
    G, S, E, L, N_ = [], [], [], [], []
    for r in range(rows):
        js = joints[r]
        gr = np.zeros(bt.shape, F); st = np.zeros(bt.shape, F); dj = np.full(bt.shape, 1e9, F); tn = np.zeros(bt.shape, F); kn = np.zeros(bt.shape, F)
        for k, j in enumerate(js):
            nxt = js[(k + 1) % len(js)]
            m = ((bx - j) % T.mw) < ((nxt - j) % T.mw or T.mw)
            b = board(bt, PINE, seed * 10 + r * 4 + k, str(g.choice(["flat", "flat", "flat", "rift"])), knots=int(g.integers(1, 4)), start=j)
            lum_ = lum(b["color"]); lum_ = (lum_ - lum_.mean()) / (lum_.std() + 1e-6)
            # some boards were planed or worn smooth, others brushed
            gr[m] = lum_[m] * g.uniform(0.35, 1.0)
            st[m] = g.normal(0, 0.75)
            tn[m] = g.normal(0, 1)
            dj = np.minimum(dj, np.abs((bx - j + T.mw / 2) % T.mw - T.mw / 2))
        G.append(gr); S.append(st); L.append(tn); E.append(np.minimum(np.minimum(by, bw - by), dj))
    G, S, E, L = (np.concatenate(a, 0) for a in (G, S, E, L))
    rag = noise(T, seed + 2, 4, 60, 0.9, 3)
    e = E + 0.7 * rag
    # paste that squeezed between the boards: a broken fin, or a shadow line where it snapped off
    where = noise(T, seed + 3, 30, 300, 1.1, 5)
    fin = smooth(2.0, 0.5, e) * smooth(-0.1, 0.5, where)
    gap = smooth(2.2, 0.6, e) * smooth(0.0, -0.5, where)
    leak = np.exp(-np.clip(e, 0, None) / 13) * smooth(-0.6, 1.4, noise(T, seed + 4, 20, 260, 1.1, 3))
    # sawn face and raised grain
    saw = np.sin((x + 9 * noise(T, seed + 5, 60, 600, 1.5) + 0.12 * (y % bw)) * TAU / 5.2) * smooth(0.0, 1.3, noise(T, seed + 6, 80, 700, 1.3, 2))
    grain = np.clip(G, -2.0, 1.6)
    skin = noise(T, seed + 11, 1.4, 9, 0.6)
    k = 4200
    px, py = g.uniform(0, 2400, k), g.uniform(0, 1200, k)
    r = np.clip(g.pareto(2.0, k) * 0.6 + 0.5, 0.5, 5.5)
    pit = discs(T, np.stack([px, py], -1), r * g.uniform(0.8, 1.3, k), r, g.uniform(0, 3, k), np.minimum(1, r / 2.2), "max", 0.6)
    honey = smooth(2.2, 2.9, noise(T, seed + 7, 2.2, 14, 0.7) + 0.9 * smooth(0.6, 2.2, noise(T, seed + 8, 60, 420, 1.2)))
    c = c * (1 + 0.060 * L + 0.020 * grain + 0.010 * saw + 0.022 * skin)[..., None]
    c = c * (1 - 0.30 * leak)[..., None]
    c = mix(c, hexc("#c9c5bb"), 0.35 * fin)
    c = mix(c, hexc("#4c4945"), 0.7 * gap)
    c = mix(c, c * 0.42, np.maximum(pit, 0.85 * honey))
    lime = smooth(0.2, 3.4, noise(T, seed + 9, 20, 300, 1.2, 1.6) + 0.25 * skin) * 0.30
    c = mix(c, hexc("#cbc7be"), lime)
    h = S + 0.42 * grain + 0.05 * saw + 0.05 * sand + 0.07 * skin + 0.35 * noise(T, seed + 10, 14, 200, 1.3) - 1.9 * pit - 2.0 * honey + 1.7 * fin - 2.2 * gap
    # boards are lower by up to 2 mm next to each other: smooth the step over half a millimetre
    h = blur(h.astype(F), T, 0.45)
    O = ao(h, T, 10, 1.0, dirs=10, steps=6)
    rough = 0.74 + 0.02 * grain - 0.13 * leak + 0.14 * pit + 0.03 * sand - 0.05 * L * 0.4
    rel = np.clip((h + 4.0) / 6.0, 0, 1)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h, T, 1.0), ss), rough=down(np.clip(rough, 0.35, 1).astype(F), ss), ao=down(O, ss), height=down(h, ss), relief=down(rel.astype(F), ss))


def limewash(n: int = 1024, ss: int = 2, seed: int = 611):
    """Limewash brushed on in crossing strokes, 2.4 m, near white (tinted): clouds, strokes, chalky bloom."""
    t = Tile(n, n, 2400, 2400); T = t.scaled(ss)
    g = rng(seed)
    # a 120 mm block brush: overlapping crossing strokes, each a little more or less loaded, bristle streaks along it
    def coat(k, sd, rad, length):
        r = rng(sd)
        x0, y0 = r.uniform(0, 2400, k), r.uniform(0, 2400, k)
        a = r.choice([-1, 1], k) * r.normal(0.85, 0.28, k)
        L = r.uniform(*length, k)
        bow = r.normal(0, 0.25, k)
        s = np.linspace(-0.5, 0.5, 9)
        lines = [np.stack([x0[i] + np.cumsum(np.cos(a[i] + bow[i] * s)) * L[i] / 8, y0[i] + np.cumsum(np.sin(a[i] + bow[i] * s)) * L[i] / 8], -1) for i in range(k)]
        v = np.append(r.normal(0, 1, k), 0).astype(F)
        q, tag = strokes(T, lines, rad * r.uniform(0.75, 1.15, k), 1.0, mode="max", profile="mask")
        # soft but visible edges: the brush leaves a little more paint along its sides
        return smooth(0.0, 0.30, q) * v[tag] + 0.35 * np.exp(-((q - 0.22) / 0.10) ** 2) * (tag >= 0)
    c1 = unit(sum(coat(230, seed + 40 + j, 58.0, (260, 620)) for j in range(5)))
    c2 = unit(sum(coat(420, seed + 50 + j, 34.0, (150, 400)) for j in range(3)))
    sel = np.stack([noise(T, seed + 10 + i, 160, 700, 1.2) for i in range(2)])
    hair = np.where(sel[0] > sel[1], noise(T, seed + 20, 3.6, 26, 0.7, 16, 0.85), noise(T, seed + 21, 3.6, 26, 0.7, 16, -0.85))
    cloud = noise(T, seed + 1, 260, 1900, 1.4)
    chalk = noise(T, seed + 2, 5, 40, 0.7)
    tone = 0.80 + 0.016 * np.tanh(0.8 * cloud) + 0.021 * np.tanh(0.8 * c1) + 0.012 * np.tanh(c2) + 0.006 * hair + 0.008 * chalk
    band = c1
    h = 0.032 * hair + 0.07 * c2 + 0.30 * noise(T, seed + 3, 80, 500, 1.6) + 0.02 * noise(T, seed + 4, 4.7, 16, 0.6)
    rough = 0.90 + 0.015 * unit(hair) - 0.03 * np.tanh(band)
    c = np.ones(T.shape + (3,), F) * tone[..., None]
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.5, 1).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


def epoxy(n: int = 1024, ss: int = 1, seed: int = 621):
    """Self-levelling resin floor, 2 m, near white (tinted): mirror-soft, a little orange peel, trowel swirls, traffic haze."""
    t = Tile(n, n, 2000, 2000); T = t.scaled(ss)
    g = rng(seed)
    cloud = noise(T, seed + 1, 80, 900, 1.4)
    k = 340
    scr, _ = strokes(T, fibre_lines(T, k, (20, 260), 0.05, seed + 2, seg=6), rad=1.6, val=g.uniform(0.1, 0.55, k), profile="mask")
    haze = noise(T, seed + 3, 60, 800, 1.3)
    speck = discs(T, np.stack([g.uniform(0, 2000, 260), g.uniform(0, 2000, 260)], -1), g.uniform(1.6, 2.6, 260), None, 0, g.uniform(0.3, 1, 260), "max", 1)
    tone = 0.95 + 0.010 * cloud - 0.02 * scr - 0.25 * speck * 0.6
    h = 0.09 * noise(T, seed + 4, 110, 900, 1.9) + 0.011 * noise(T, seed + 5, 6, 26, 0.9) + 0.05 * speck - 0.012 * scr
    rough = 0.135 + 0.028 * np.clip(haze, -1.2, 2.5) + 0.15 * scr + 0.1 * speck
    c = np.ones(T.shape + (3,), F) * tone[..., None]
    return dict(tile=t, albedo=np.clip(c, 0, 1).astype(F), normal=normal(h.astype(F), T, 1.0), rough=np.clip(rough, 0.06, 0.6).astype(F), ao=np.ones(t.shape, F), height=h.astype(F))


def wallpaper(n: int = 1024, ss: int = 3, seed: int = 631):
    """
    Vinyl wallpaper, 0.48 m repeat, near white (tinted): squares seen in perspective, nested towards their vanishing
    point and stacked head to foot into columns; satin ink on a fine linen emboss.
    """
    t = Tile(n, n, 960, 960); T = t.scaled(ss)
    x, y = T.grid()
    mw, mh = 240.0, 480.0                                      # one ogee: two squares foot to foot
    out = np.zeros(T.shape, F); fill = np.zeros(T.shape, F)
    for off in (0, 1):
        cx = (x - off * mw / 2 + mw / 2) % mw - mw / 2
        cy = (y - off * mh / 2 + mh / 2) % mh - mh / 2
        v = np.abs(cy) / (mh / 2)                                 # 0 at the wide foot, 1 at the vanishing point
        half = mw / 2 * (1 - v)                                   # the outline narrows in perspective
        d = half - np.abs(cx)
        for i, s in enumerate((0.0, 9.0, 17.0, 28.0, 41.0, 58.0)):
            w = 1.8 if i in (0, 3) else 0.9
            out = np.maximum(out, smooth(w + 0.3, w - 0.3, np.abs(d - s)) * (d > -2))
        # rungs: receding floor lines, spaced as they would look
        dep = 1 / np.maximum(1.0001 - v, 1e-3)
        rung = np.abs((dep * 2.2) % 1 - 0.5) / (2.2 * dep ** 2 / (mh / 2))
        out = np.maximum(out, smooth(1.3, 0.6, rung) * smooth(57, 59, d) * smooth(0.86, 0.80, v))
        fill = np.maximum(fill, smooth(58.5, 59.5, d) * (np.floor(dep * 2.2) % 2) * smooth(0.86, 0.80, v))
    # linen emboss
    lx, ly = noise(T, seed + 1, 0.7, 8, 0.6, 14), noise(T, seed + 2, 0.7, 8, 0.6, 14, math.pi / 2)
    weave = 0.5 * (lx + ly)
    ink = np.clip(out + 0.55 * fill, 0, 1) * (0.93 + 0.07 * np.clip(noise(T, seed + 3, 1, 9, 0.5), -1, 1))
    tone = 0.62 * (1 + 0.03 * weave + 0.02 * noise(T, seed + 4, 60, 400, 1.2)) + 0.30 * ink
    rough = 0.74 + 0.02 * weave - 0.36 * ink
    h = 0.045 * weave + 0.035 * ink
    c = np.ones(T.shape + (3,), F) * tone[..., None]
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.2, 1).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


def perf_panel(n: int = 512, ss: int = 4, seed: int = 641):
    """Perforated acoustic panel, near white (tinted): 6 mm holes on a 15 mm square raster; (0, 0) lies between holes."""
    t = Tile(n, n, 150, 150); T = t.scaled(ss)
    x, y = T.grid()
    p = 15.0
    d = np.hypot((x % p) - p / 2, (y % p) - p / 2) - 3.0
    hole = smooth(0.12, -0.12, d)
    peel = noise(T, seed, 1.4, 6, 0.6)
    h = -0.55 * smooth(0.7, 0.0, d) - 2.2 * hole + 0.010 * peel
    # the wall of the hole catches light from above; the felt behind it does not
    inner = np.clip(((y % p) - p / 2) / 3.0, -1, 1)
    tone = lerp(0.96, 0.045 + 0.10 * smooth(0.35, 1.0, -inner) * smooth(-1.2, -0.1, d), hole)
    O = lerp(1.0, 0.25, hole)
    c = np.ones(T.shape + (3,), F) * tone[..., None]
    rough = lerp(0.42 + 0.012 * peel, 0.95, hole)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 0.8), ss), rough=down(rough.astype(F), ss), ao=down(O.astype(F), ss), height=down(h.astype(F), ss))


def black_steel(n: int = 1024, ss: int = 2, seed: int = 651):
    """Hot-rolled, blackened and waxed steel, 1.5 m: blue-grey mill scale, burnished high spots, drag marks, wax streaks."""
    t = Tile(n, n, 1500, 1500); T = t.scaled(ss)
    g = rng(seed)
    big = noise(T, seed + 1, 60, 900, 1.4, 1.6)
    mott = noise(T, seed + 2, 3, 45, 0.9)
    roll = noise(T, seed + 3, 2, 60, 0.8, 14)
    tone = 0.40 + 0.030 * big + 0.030 * mott + 0.022 * roll
    c = ramp(np.clip(tone, 0, 1), [(0, "#17181b"), (0.35, "#2a2c30"), (0.6, "#43454a"), (1, "#74757a")])
    warm = smooth(0.6, 2.2, noise(T, seed + 4, 80, 600, 1.3))
    c = mix(c, c * np.array([1.28, 1.0, 0.74], F), 0.5 * warm)
    # scale flaked off: brighter bare steel with crisp borders
    flake = smooth(2.0, 2.2, noise(T, seed + 5, 4, 70, 1.0))
    c = mix(c, hexc("#5c5d61"), 0.12 * flake)
    k = 170
    scr, _ = strokes(T, fibre_lines(T, k, (15, 200), 0.05, seed + 7, angle=0.0, spread=0.5, seg=6), rad=g.uniform(0.5, 0.9, k), val=g.uniform(0.05, 0.6, k) ** 1.5, profile="mask")
    c = mix(c, hexc("#8c8d90"), 0.40 * scr)
    wipe = noise(T, seed + 8, 8, 160, 1.0, 5, 0.5)
    rough = 0.39 + 0.028 * mott + 0.014 * wipe - 0.018 * big - 0.03 * flake - 0.06 * scr
    h = 0.010 * mott + 0.20 * noise(T, seed + 9, 140, 900, 1.8) - 0.03 * scr
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.18, 0.85).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss), metal=1.0)


def rivet_steel(n: int = 2048, ss: int = 2, seed: int = 661):
    """Vault plate, two sheets of 1.2 m: butt straps with double rows of domed rivets, worn grey paint over steel, seep lines."""
    t = Tile(n, n // 2, 2400, 1200); T = t.scaled(ss)
    x, y = T.grid()
    g = rng(seed)
    fx, fy = x % 1200, y % 1200
    ex, ey = np.minimum(fx, 1200 - fx), np.minimum(fy, 1200 - fy)
    e = np.minimum(ex, ey)
    # strap over the joint: 75 mm to either side, 6 mm proud, bevelled edge
    strap = smooth(76.5, 73.5, e)
    seam = smooth(1.6, 0.5, e)
    # rivets at 100 mm, 38 mm from the joint
    px = np.abs(ex - 38), np.abs((fy + 50) % 100 - 50)
    py = np.abs(ey - 38), np.abs((fx + 50) % 100 - 50)
    d = np.minimum(np.where(ey > 20, np.hypot(*px), 1e3), np.where(ex > 20, np.hypot(*py), 1e3))
    R = 14.5
    dome = np.sqrt(np.clip(1 - (d / R) ** 2, 0, 1))
    head = smooth(R + 0.4, R - 0.4, d)
    big = noise(T, seed + 1, 50, 700, 1.4)
    mott = noise(T, seed + 2, 3, 40, 0.9)
    peel = noise(T, seed + 3, 2.4, 8, 0.7)
    tone = 0.47 + 0.030 * big + 0.018 * mott
    c = ramp(np.clip(tone, 0, 1), [(0, "#4a4e52"), (0.5, "#7a7f83"), (1, "#a6abae")])
    # burnished rims: strap edges, rivet crowns
    rub = np.clip(np.exp(-((e - 75) / 2.4) ** 2) * smooth(-0.8, 1.0, noise(T, seed + 4, 12, 160, 1.0)) + head * smooth(0.62, 0.95, dome) * 0.9, 0, 1)
    c = mix(c, hexc("#c4c6c7"), 0.7 * rub)
    # grime where water sits, and running down from the rivets
    ring = np.exp(-np.clip(d - R, 0, None) / 4.5) * (1 - head)
    c = c * (1 - 0.45 * ring)[..., None]
    corner = np.exp(-np.abs(e - 78) / 5) * (e > 76)
    c = c * (1 - 0.28 * corner)[..., None]
    streak = smooth(0.8, 2.6, noise(T, seed + 5, 5, 60, 0.9, 11, math.pi / 2)) * smooth(-0.5, 1.4, noise(T, seed + 6, 200, 900, 1.2))
    c = mix(c, hexc("#5b4b3e"), 0.42 * streak * (1 - head))
    k = 240
    scr, _ = strokes(T, fibre_lines(T, k, (15, 220), 0.04, seed + 7, seg=5), rad=g.uniform(0.5, 1.1, k), val=g.uniform(0.2, 1, k), profile="mask")
    c = mix(c, hexc("#c9cbcc"), 0.4 * scr)
    c = mix(c, hexc("#0c0c0c"), 0.95 * seam)
    h = 6.0 * strap + 8.0 * dome * head + 0.02 * peel + 0.35 * noise(T, seed + 8, 120, 900, 1.8) - 5 * seam - 0.04 * scr
    O = ao(h.astype(F), T, 16, 1.0, dirs=10, steps=6)
    rough = 0.42 + 0.025 * mott + 0.020 * big - 0.14 * rub + 0.20 * ring + 0.12 * streak + 0.4 * seam - 0.05 * scr
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 0.9), ss), rough=down(np.clip(rough, 0.2, 1).astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss), metal=1.0)
