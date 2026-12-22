"""
Laid units: brick, glazed brick, zellige, metro tile, quarry tile, raised-floor panels. The set is an atlas of
unique units on a plain raster, half a joint around each; the runtime lays them in any bond, picks one at random per
place and mirrors it, so a wall never repeats. Joint tone must therefore not vary slowly from cell to cell.
"""
from __future__ import annotations

from kit import *


@dataclass
class Units:
    e: np.ndarray           # distance (mm) inside the unit's outline, negative in the joint
    id: np.ndarray          # unit index
    u: np.ndarray           # mm from the unit's centre
    v: np.ndarray
    n: int
    hw: np.ndarray          # half sizes per unit
    hh: np.ndarray


def units(T: Tile, cols, rows, joint, seed, radius=2.0, rag=0.5, ragscale=(2, 40), jitter=0.4, size=0.5, rot=0.004, split_rows=()):
    """Rounded, slightly irregular rectangles. split_rows: rows holding two half units per cell."""
    g = rng(seed)
    x, y = T.grid()
    cw, ch = T.mw / cols, T.mh / rows
    ix, iy = np.floor(x / cw).astype(int), np.floor(y / ch).astype(int)
    fx, fy = x - ix * cw, y - iy * ch
    half = np.isin(iy, list(split_rows)) if len(split_rows) else np.zeros(T.shape, bool)
    w = np.where(half, cw / 2, cw)
    sx = np.where(half, (fx >= cw / 2).astype(int), 0)
    uid = (iy * cols + ix) * 2 + sx
    n = rows * cols * 2
    # sizes and placement
    dw, dh = g.normal(0, size, n), g.normal(0, size * 0.6, n)
    jx, jy, ra = g.normal(0, jitter, n), g.normal(0, jitter * 0.6, n), g.normal(0, rot, n)
    u = fx - sx * w - w / 2 - jx[uid]
    v = fy - ch / 2 - jy[uid]
    u, v = u + v * ra[uid], v - u * ra[uid]
    hw = (w - joint) / 2 + np.clip(dw, -joint * 0.3, joint * 0.25)[uid]
    hh = (ch - joint) / 2 + np.clip(dh, -joint * 0.3, joint * 0.25)[uid]
    # outline
    wob = rag * noise(T, seed + 1, ragscale[0], ragscale[1], 0.9)
    qx, qy = np.abs(u) - hw + radius, np.abs(v) - hh + radius
    d = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - radius
    return Units((-d + wob).astype(F), uid, u.astype(F), v.astype(F), n, hw, hh)


def edge_round(e, r):
    """Height (mm, <= 0) of a quarter-round edge of radius r at distance e inside the outline."""
    k = np.clip((r - e) / r, 0, 1)
    return (-r * (1 - np.sqrt(np.clip(1 - k * k, 0, 1)))).astype(F)


# ───────────────────────────── brick ─────────────────────────────

BRICK = [("#8b4f3d", 20), ("#955c47", 20), ("#9f6a53", 14), ("#784436", 14), ("#a87a63", 8), ("#694036", 9), ("#8d6350", 9), ("#573d39", 4), ("#a28370", 4)]
BC, BR = 8, 14                                           # 225 x 75 mm cells; the last two rows are headers


def _brick_shape(n, ss, seed):
    t = Tile(n, n // 2, 225.0 * BC, 75.0 * BR); T = t.scaled(ss)
    U = units(T, BC, BR, 10.5, seed, radius=3.0, rag=0.75, ragscale=(3, 45), jitter=0.9, size=1.3, rot=0.006, split_rows=(12, 13))
    g = rng(seed + 9)
    e = U.e
    # knocked-off corners and arrises
    chip = noise(T, seed + 11, 5, 34, 1.0) + 0.4 * noise(T, seed + 12, 1.6, 7, 0.6)
    e = e - 5.5 * smooth(1.75, 3.1, chip) * smooth(16, 0, e)
    inside = smooth(-0.35, 0.35, e)
    # face: hand-struck, with long shallow creases, drag marks, pits and stones
    crease = noise(T, seed + 13, 5, 46, 1.0, 3.2, 0.12)
    fold = smooth(1.15, 2.4, np.abs(crease) + 0.3 * noise(T, seed + 14, 2, 12, 0.6))
    grain = noise(T, seed + 15, 0.9, 5, 0.35)
    lump = noise(T, seed + 16, 18, 120, 1.3)
    k = 5200
    pit = discs(T, np.stack([g.uniform(0, T.mw, k), g.uniform(0, T.mh, k)], -1), np.clip(g.pareto(2.4, k) * 0.7 + 0.6, 0.6, 4.5), g.uniform(0.5, 2.2, k), g.uniform(0, 3, k), g.uniform(0.3, 1, k), "max", 0.6)
    face = 0.34 * lump + 0.13 * grain - 0.8 * fold - 1.5 * pit
    dip = -0.5 * (1 - (U.u / U.hw) ** 2) * (1 - (U.v / U.hh) ** 2)
    hb = edge_round(e, 3.4) + face + dip
    # mortar: struck slightly back, coarse sand, tooled along the course
    sand = noise(T, seed + 17, 1.0, 4.5, 0.25)
    m_l = noise(T, seed + 18, 6, 40, 0.8, 2.5)
    gravel = discs(T, np.stack([g.uniform(0, T.mw, 26000), g.uniform(0, T.mh, 26000)], -1), g.uniform(0.5, 1.7, 26000), None, 0, g.uniform(0.3, 1.0, 26000), "max", 0.5)
    hm = -6.6 + 0.55 * m_l + 0.32 * sand + 0.8 * gravel - 0.7 * smooth(2.0, 5.0, -e)
    h = np.where(e > 0, np.maximum(hb, hm), np.maximum(hm, -7.8))
    m = np.where(hb > hm, inside, 0.0).astype(F)          # 1 = brick
    m = np.where(e <= 0, 0, m)
    return t, T, U, e, h.astype(F), m, dict(fold=fold, grain=grain, lump=lump, pit=pit, sand=sand, gravel=gravel, chip=chip)


def _relief(h):
    return np.clip(1 + h / 9.0, 0, 1)


def _brick_colour(T, U, e, m, f, seed):
    g = rng(seed + 31)
    pal = np.stack([hexc(c) for c, _ in BRICK]); w = np.array([q for _, q in BRICK], float); w /= w.sum()
    pick = g.choice(len(BRICK), U.n, p=w)
    # headers were nearest to the fire: some are burnt blue-black
    hdr = np.arange(U.n) // (2 * BC) >= 12
    pick = np.where(hdr & (g.random(U.n) < 0.3), 7, pick)
    c = pal[pick][U.id] * np.exp(g.normal(0, 0.09, U.n))[U.id][..., None]
    # within a brick: kiln marks across it, darker ends, speckled body
    flame = noise(T, seed + 32, 18, 130, 1.1, 0.6) + g.normal(0, 0.5, U.n)[U.id]
    c = mix(c, c * hexc("#6e4f4a") / 0.18, 0.30 * smooth(0.4, 2.2, flame))
    c = mix(c, hexc("#b98a6c"), 0.22 * smooth(0.6, 2.4, -flame))
    ends = smooth(0.62, 1.0, np.abs(U.u) / U.hw) * (g.random(U.n) < 0.4)[U.id]
    c = c * (1 - 0.22 * ends)[..., None]
    c = c * (1 + 0.10 * f["grain"] + 0.06 * noise(T, seed + 33, 2, 14, 0.7))[..., None]
    spk = noise(T, seed + 34, 0.9, 2.8, 0.1)
    c = mix(c, hexc("#2d1c18"), 0.55 * smooth(2.0, 2.9, spk))
    c = mix(c, hexc("#d8b79c"), 0.5 * smooth(2.1, 3.0, -spk))
    c = mix(c, c * 0.45, np.clip(f["pit"] * 0.9, 0, 1))
    c = mix(c, c * 0.66, 0.7 * f["fold"])
    return c


def brick(n: int = 2048, ss: int = 2, seed: int = 401):
    """Old stock brick, 8 x 12 stretchers and 2 rows of headers: hand-struck faces, knocked arrises, sandy lime mortar."""
    t, T, U, e, h, m, f = _brick_shape(n, ss, seed)
    c = _brick_colour(T, U, e, m, f, seed)
    # fresh clay where an arris broke
    c = mix(c, hexc("#b9704f"), 0.55 * smooth(1.7, 2.6, f["chip"]) * smooth(9, 1, e))
    mort = ramp(np.clip(0.5 + 0.12 * f["sand"] + 0.10 * noise(T, seed + 41, 8, 45, 0.9), 0, 1), [(0, "#8a8071"), (0.5, "#a99f8e"), (1, "#c6bcaa")])
    mort = mix(mort, hexc("#6f675b"), 0.5 * np.clip(f["gravel"], 0, 1) * (noise(T, seed + 42, 1.5, 6, 0.3) > 0.2))
    # the mason's smears and lime bloom
    smear = smooth(0.7, 2.4, noise(T, seed + 43, 5, 60, 1.0) + 0.5 * f["grain"]) * smooth(14, 0, e)
    c = mix(c, hexc("#b8ad9b"), 0.5 * smear)
    bloom = smooth(1.0, 2.9, noise(T, seed + 44, 20, 160, 1.1) + 0.35 * f["grain"])
    c = mix(c, hexc("#c3b3a4"), 0.38 * bloom)
    c = mix(mort, c, m)
    O = ao(h, T, 16, 1.0, dirs=10, steps=6)
    c = c * (0.80 + 0.20 * O)[..., None]
    rough = lerp(0.95, 0.86 - 0.03 * f["grain"] - 0.05 * smooth(0, 2, noise(T, seed + 45, 30, 160, 1.1)), m)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h, T, 0.9), ss), rough=down(np.clip(rough, 0.55, 1).astype(F), ss), ao=down(O, ss), height=down(h, ss), relief=down(_relief(h).astype(F), ss))


def brick_white(n: int = 2048, ss: int = 2, seed: int = 401):
    """The same wall under several coats of old whitewash: worn off on arrises and high spots, washed thin elsewhere."""
    t, T, U, e, h, m, f = _brick_shape(n, ss, seed)
    c = _brick_colour(T, U, e, m, f, seed)
    c = c * 1.12
    mort = np.ones(T.shape + (3,), F) * hexc("#cbc3b4") * (1 + 0.07 * f["sand"])[..., None]
    c = mix(mort, c, m)
    g = rng(seed + 51)
    # coverage: brushed along the course, thinner on high spots and arrises, some bricks lost most of theirs
    brush = noise(T, seed + 52, 0.8, 9, 0.5, 9)
    patch = noise(T, seed + 53, 12, 110, 1.1)
    lost = g.normal(0, 1, U.n)
    lost = (np.where(g.random(U.n) < 0.13, 1.35, 0) + 0.28 * lost)[U.id]
    high = np.clip(h + 1.2, -2, 1.5)
    wear = 0.62 * patch + 0.34 * brush + 0.35 * high + lost + 0.45 * smooth(5, 0, e) * m + 0.55 * f["grain"] * 0.5
    bare = smooth(1.25, 1.95, wear) * lerp(0.35, 1.0, m)
    thin = smooth(0.1, 1.6, wear)
    white = ramp(np.clip(0.55 + 0.10 * noise(T, seed + 54, 10, 110, 1.0) + 0.05 * brush, 0, 1), [(0, "#d3ccbd"), (0.5, "#e6e1d5"), (1, "#f1ede4")])
    # clay shines through where the coat is thin
    coat = mix(white, white * (0.72 + 0.28 * c / np.maximum(c.max(-1, keepdims=True), 1e-3)), 0.55 * thin)
    c = mix(coat, c, bare * 0.9)
    drip = smooth(0.8, 2.6, noise(T, seed + 55, 4, 50, 0.8, 5, math.pi / 2))
    c = c * (1 - 0.05 * drip)[..., None]
    c = mix(c, hexc("#8a7f70"), 0.4 * f["pit"])
    O = ao(h, T, 16, 1.0, dirs=10, steps=6)
    c = c * (0.84 + 0.16 * O)[..., None]
    rough = np.full(T.shape, 0.9, F)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h, T, 0.9), ss), rough=down(rough, ss), ao=down(O, ss), height=down(h, ss), relief=down(_relief(h).astype(F), ss))


# ───────────────────────────── glazed units ─────────────────────────────

def glazed_brick(n: int = 1024, ss: int = 3, seed: int = 421):
    """Salt-white glazed brick, 225 x 75 mm: soft arrises, orange peel, crazing, the odd chip down to the clay."""
    cols, rows = 4, 8
    t = Tile(n, n // 2 * 1, 225.0 * cols, 75.0 * rows); T = t.scaled(ss)
    U = units(T, cols, rows, 7.0, seed, radius=4.0, rag=0.28, ragscale=(6, 60), jitter=0.35, size=0.5, rot=0.002)
    g = rng(seed + 1)
    chip = smooth(2.3, 2.75, noise(T, seed + 2, 4, 26, 1.0) + 0.3 * noise(T, seed + 3, 1.5, 6, 0.5)) * smooth(9, 1, U.e)
    e = U.e
    m = smooth(-0.3, 0.3, e)
    wave = noise(T, seed + 4, 16, 90, 1.4)
    peel = noise(T, seed + 5, 2.2, 9, 0.8)
    # crazing: a net of hairlines, only visible close by
    d, _ = voronoi(T, poisson(T, 11, seed + 6), 2)
    craze = smooth(0.42, 0.05, (d[..., 1] - d[..., 0]) + 0.25 * peel) * smooth(-0.2, 1.4, noise(T, seed + 7, 30, 220, 1.2))
    sand = noise(T, seed + 8, 0.9, 4, 0.2)
    h = np.where(e > 0, edge_round(e, 4.2) + 0.10 * wave + 0.008 * peel - 0.9 * chip, -3.4 + 0.22 * sand)
    # glaze: thin and pale on the arrises, pooling in the middle; colour comes from the tint
    tone = 0.93 + 0.022 * wave + 0.012 * noise(T, seed + 9, 1.2, 5, 0.3) - 0.10 * smooth(4.5, 0.6, e) - 0.10 * craze
    c = np.ones(T.shape + (3,), F) * tone[..., None]
    speck = discs(T, np.stack([g.uniform(0, T.mw, 500), g.uniform(0, T.mh, 500)], -1), g.uniform(0.3, 0.9, 500), None, 0, g.uniform(0.4, 1, 500), "max", 1)
    c = mix(c, hexc("#6b5140"), 0.6 * speck)
    glaze = m * (1 - chip)
    joint = np.ones(T.shape + (3,), F) * (0.92 + 0.08 * sand)[..., None]
    c = np.where((e > 0)[..., None], c, joint)
    c = mix(c, np.ones(3, F) * hexc("#b67a5b") * 1.5, chip * m)
    O = ao(h.astype(F), T, 9, 1.0, dirs=8, steps=5)
    rough = lerp(0.92, 0.085 + 0.012 * noise(T, seed + 10, 10, 120, 1.1) + 0.05 * craze + 0.25 * speck, m)
    rough = lerp(rough, 0.85, chip)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.05, 1).astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss), mask=down(glaze.astype(F), ss))


def zellige(n: int = 1024, ss: int = 3, seed: int = 431):
    """Hand-cut glazed clay, 100 mm: every face warped its own way, glaze pooled and pitted, edges nibbled by the hammer."""
    k = 8
    t = Tile(n, n, 100.0 * k, 100.0 * k); T = t.scaled(ss)
    U = units(T, k, k, 1.7, seed, radius=1.0, rag=0.32, ragscale=(5, 34), jitter=0.3, size=0.4, rot=0.006)
    g = rng(seed + 1)
    nib = smooth(1.3, 2.3, noise(T, seed + 2, 2.5, 16, 0.8)) * smooth(5.5, 0.5, U.e)
    e = U.e - 1.6 * nib
    m = smooth(-0.25, 0.25, e)
    # a bent face: tilt, saddle and dome of its own, over slow ripples of the glaze
    a = g.normal(0, 1, (6, U.n))
    un, vn = U.u / 50, U.v / 50
    i = U.id
    bend = 0.55 * a[0][i] * un * vn + 0.42 * a[1][i] * (un ** 2 - vn ** 2) + 0.38 * a[2][i] * (un ** 2 + vn ** 2) + 0.24 * a[3][i] * un ** 3 + 0.24 * a[4][i] * vn ** 3
    rip = noise(T, seed + 3, 9, 60, 1.35)
    peel = noise(T, seed + 4, 1.6, 7, 0.7)
    pin = discs(T, np.stack([g.uniform(0, T.mw, 900), g.uniform(0, T.mh, 900)], -1), g.uniform(0.35, 1.1, 900), None, 0, g.uniform(0.4, 1, 900), "max", 0.6)
    grout = noise(T, seed + 5, 0.8, 4, 0.3)
    h = np.where(e > 0, edge_round(e, 2.4) + 0.62 * bend + 0.13 * rip + 0.010 * peel - 0.5 * pin, -1.9 + 0.15 * grout)
    # tone of the glaze: cloudy, crackled, thin on the edges where the clay shows, dark where it pooled
    cloud = noise(T, seed + 6, 8, 70, 1.2) + 0.7 * a[5][i]
    brush = noise(T, seed + 7, 1.0, 14, 0.7, 4, 0.5)
    tone = 0.79 + 0.075 * cloud + 0.035 * brush - 0.05 * np.clip(-bend, 0, 1.2)
    c = np.ones(T.shape + (3,), F) * tone[..., None]
    thin = smooth(2.3, 0.2, e + 0.5 * peel)
    clay = hexc("#c79b77")
    c = c * (1 - 0.12 * thin)[..., None]
    mask = m * (1 - 0.85 * smooth(0.35, 0.9, nib)) * (1 - 0.6 * pin)
    ex = (1 - mask) * m
    c = mix(c, np.ones(3, F) * clay, ex)
    c = np.where((e > 0)[..., None], c, np.ones(3, F) * (0.9 + 0.09 * grout)[..., None])
    O = ao(h.astype(F), T, 6, 1.0, dirs=8, steps=5)
    rough = lerp(0.9, 0.075 + 0.014 * cloud + 0.018 * np.abs(brush) + 0.3 * pin, m)
    rough = np.where(ex > 0.3, 0.8, rough)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.05, 1).astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss), mask=down(mask.astype(F), ss))


def subway(n: int = 1024, ss: int = 3, seed: int = 441):
    """Bevelled metro tile, 150 x 75 mm: 14 mm facets, flat centre, tight grout."""
    cols, rows = 6, 6
    t = Tile(n, n // 2, 150.0 * cols, 75.0 * rows); T = t.scaled(ss)
    U = units(T, cols, rows, 2.6, seed, radius=1.2, rag=0.06, ragscale=(6, 60), jitter=0.18, size=0.15, rot=0.001)
    e = U.e
    m = smooth(-0.25, 0.25, e)
    bev = np.clip(e / 13.0, 0, 1)
    # soften the arris between facet and face
    s = 0.07
    prof = np.where(bev < 1 - s, bev, 1 - s + s * np.sin((bev - 1 + s) / s * math.pi / 2) * 0.64)
    wave = noise(T, seed + 4, 14, 80, 1.4)
    peel = noise(T, seed + 5, 2.0, 8, 0.8)
    grout = noise(T, seed + 6, 0.8, 4, 0.2)
    h = np.where(e > 0, 3.0 * prof + 0.045 * wave + 0.004 * peel, -1.0 + 0.12 * grout)
    h = blur(h.astype(F), T, 0.35)
    ridge = np.exp(-((e - 12.6) / 1.4) ** 2)
    tone = 0.93 + 0.01 * wave - 0.05 * ridge - 0.05 * smooth(2.5, 0.3, e)
    c = np.where((e > 0)[..., None], np.ones(3, F) * tone[..., None], np.ones(3, F) * (0.9 + 0.08 * grout)[..., None])
    O = ao(h.astype(F), T, 7, 1.0, dirs=8, steps=5)
    rough = lerp(0.92, 0.07 + 0.012 * noise(T, seed + 8, 12, 140, 1.1), m)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.05, 1).astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss), mask=down(m.astype(F), ss))


# ───────────────────────────── quarry tile ─────────────────────────────

def quarry(n: int = 1024, ss: int = 3, seed: int = 451):
    """Unglazed red quarry tile, 150 mm: flashed edges, iron spots, sealed and walked smooth; wide dark grout."""
    k = 8
    t = Tile(n, n, 150.0 * k, 150.0 * k); T = t.scaled(ss)
    U = units(T, k, k, 7.5, seed, radius=2.6, rag=0.3, ragscale=(4, 40), jitter=0.4, size=0.5, rot=0.002)
    g = rng(seed + 1)
    chip = smooth(1.9, 2.7, noise(T, seed + 2, 4, 26, 1.0) + 0.3 * noise(T, seed + 3, 1.5, 6, 0.5)) * smooth(8, 0.5, U.e)
    e = U.e - 2.5 * chip
    m = smooth(-0.3, 0.3, e)
    pal = np.stack([hexc(q) for q in ("#84493a", "#7b4335", "#8c5340", "#744035", "#925c49")])
    pick = g.choice(5, U.n, p=[0.3, 0.25, 0.2, 0.13, 0.12])
    c = pal[pick][U.id] * np.exp(g.normal(0, 0.06, U.n))[U.id][..., None]
    flash = noise(T, seed + 4, 30, 190, 1.3) + g.normal(0, 0.6, U.n)[U.id]
    c = mix(c, hexc("#4d2f2b"), 0.34 * smooth(-0.2, 2.6, flash))
    c = mix(c, hexc("#a87255"), 0.16 * smooth(0.0, 2.8, -flash))
    grain = noise(T, seed + 5, 0.9, 4, 0.3)
    c = c * (1 + 0.07 * grain + 0.04 * noise(T, seed + 6, 4, 30, 0.9))[..., None]
    k2 = 5200
    iron = discs(T, np.stack([g.uniform(0, T.mw, k2), g.uniform(0, T.mh, k2)], -1), g.uniform(0.4, 1.3, k2), g.uniform(0.4, 1.1, k2), g.uniform(0, 3, k2), g.uniform(0.3, 1, k2), "max", 0.8)
    c = mix(c, hexc("#241613"), 0.7 * iron)
    c = mix(c, hexc("#c08d6c"), 0.7 * chip)
    sand = noise(T, seed + 7, 0.9, 4, 0.2)
    gr = np.ones(3, F) * hexc("#6d655a") * (1 + 0.14 * sand + 0.06 * noise(T, seed + 8, 5, 40, 0.8))[..., None]
    c = mix(gr, c, m)
    rub = noise(T, seed + 9, 20, 160, 1.2)
    h = np.where(e > 0, edge_round(e, 2.8) + 0.12 * noise(T, seed + 10, 25, 150, 1.5) + 0.018 * grain + 0.03 * noise(T, seed + 11, 3, 14, 0.8) - 0.3 * iron * 0.4, -2.4 + 0.22 * sand)
    O = ao(h.astype(F), T, 8, 1.0, dirs=8, steps=5)
    rough = lerp(0.93, 0.36 + 0.05 * rub + 0.03 * grain + 0.12 * iron, m)
    rough = lerp(rough, 0.85, chip)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.18, 1).astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss))


# ───────────────────────────── raised access floor ─────────────────────────────

def raised_floor(n: int = 2048, ss: int = 2, seed: int = 461):
    """600 mm access-floor panels: flecked high-pressure laminate, black edge band, one air-flow panel in eight."""
    cols, rows = 4, 2
    t = Tile(n, n // 2, 600.0 * cols, 600.0 * rows); T = t.scaled(ss)
    x, y = T.grid()
    ix, iy = (x // 600).astype(int), (y // 600).astype(int)
    fx, fy = x % 600 - 300, y % 600 - 300
    e = 300 - np.maximum(np.abs(fx), np.abs(fy))
    g = rng(seed)
    gap = smooth(0.9, 0.4, e)
    band = smooth(6.6, 6.0, e) * (1 - gap)
    fleck = noise(T, seed + 1, 2.0, 8, 0.4, 1.8, 0.7)
    fleck2 = noise(T, seed + 2, 2.4, 10, 0.4, 1.8, -0.5)
    tone = 0.90 + 0.10 * smooth(1.3, 1.9, fleck2) - 0.30 * smooth(1.45, 2.0, fleck) - 0.12 * smooth(1.2, 1.9, noise(T, seed + 3, 1.6, 5, 0.3)) + 0.012 * noise(T, seed + 4, 60, 500, 1.2)
    # the air-flow panel: rows of slots
    vent = ((ix == 2) & (iy == 1)).astype(F)
    px, py = 40.0, 12.5
    row = np.floor((fy + 300) / py)
    sx = (fx + 300 + np.where(row % 2 == 0, 0, px / 2)) % px - px / 2
    sy = (fy + 300) % py - py / 2
    d = np.hypot(np.maximum(np.abs(sx) - 12.0, 0), sy) - 3.2
    area = smooth(34, 36, e)
    hole = smooth(0.25, -0.25, d) * area * vent
    lip = smooth(2.2, 0.0, d) * area * vent * (1 - hole)
    peel = noise(T, seed + 5, 0.8, 3.2, 0.4)
    h = 0.02 * peel - 0.4 * band * smooth(5, 6, e) - 0.35 * smooth(2.2, 0.6, e) - 2.0 * gap - 5.0 * hole - 0.6 * lip
    scuff, _ = strokes(T, fibre_lines(T, 220, (20, 170), 0.05, seed + 6, seg=6), rad=0.7, val=g.uniform(0.15, 0.6, 220), profile="mask")
    c = np.ones(T.shape + (3,), F) * np.clip(tone, 0.3, 1)[..., None]
    c = c * (1 - 0.12 * scuff)[..., None]
    mask = (1 - band) * (1 - gap) * (1 - hole)
    c = np.where((mask < 0.5)[..., None], np.where((hole > 0.5)[..., None], 0.25, np.where((gap > 0.5)[..., None], 0.35, 1.0)), c)
    O = ao(h.astype(F), T, 7, 1.0, dirs=8, steps=4)
    rough = 0.30 + 0.03 * noise(T, seed + 7, 30, 400, 1.2) + 0.10 * scuff + 0.02 * peel
    rough = lerp(rough, 0.5, band)
    rough = lerp(rough, 0.95, np.maximum(gap, hole))
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 0.8), ss), rough=down(np.clip(rough, 0.12, 1).astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss), mask=down(mask.astype(F), ss))
