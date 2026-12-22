"""Hard surfaces: plaster, acoustic tile, concrete, porcelain, metal, painted hazard stripes, boards, stone."""
from __future__ import annotations

from kit import *


# ───────────────────────────── painted plaster ─────────────────────────────

def plaster(n: int = 1024, ss: int = 2, seed: int = 31):
    """Two coats of eggshell wall paint rolled over skimmed plasterboard: soft stipple, 1..5 mm, 0.2 mm high."""
    t = Tile(n, n, 800, 800); T = t.scaled(ss)
    a = noise(T, seed, 2.0, 7.0, 0.6, 1.25, math.pi / 2)
    b = noise(T, seed + 1, 1.2, 3.0, 0.3)
    # roller stipple: rounded peaks with flat, slightly glossier valleys
    peaks = np.log1p(np.exp(2.1 * (a + 0.35 * b))) / 2.1
    lap = noise(T, seed + 2, 40, 220, 0.8, 5, math.pi / 2)
    cover = 0.75 + 0.25 * smooth(-1.2, 1.2, lap)
    h = 0.105 * peaks * cover
    # a few specks of dried paint and tiny pinholes
    g = rng(seed + 3)
    k = 260
    p = np.stack([g.uniform(0, t.mw, k), g.uniform(0, t.mh, k)], -1)
    h = h + discs(T, p, g.uniform(0.5, 1.5, k), g.uniform(0.5, 1.3, k), g.uniform(0, 3, k), 0.16, "max", 1.0)
    k = 90
    p = np.stack([g.uniform(0, t.mw, k), g.uniform(0, t.mh, k)], -1)
    h = h - discs(T, p, g.uniform(0.35, 0.8, k), None, 0, 0.18, "max", 1.0)
    h = highpass(h, T, 45)
    q = norm01(peaks)
    rough = 0.6 - 0.05 * (1 - q) + 0.015 * noise(T, seed + 5, 10, 200, 1)
    N_ = normal(h, T, 1.0)
    O = ao(h, T, 3.5, 1.6, dirs=8, steps=4)
    c = np.ones(T.shape + (3,), F) * (0.985 + 0.015 * q)[..., None]
    return dict(tile=t, albedo=down(c, ss), normal=down(N_, ss), rough=down(rough, ss), ao=down(O, ss), height=down(h, ss))


# ───────────────────────────── acoustic ceiling ─────────────────────────────

def ceiling(n: int = 1024, ss: int = 3, seed: int = 41):
    """1.2 m: 2 x 2 tegular mineral-fibre tiles (fissured + pin-holed) hung in a 15 mm steel T-grid."""
    t = Tile(n, n, 1200, 1200); T = t.scaled(ss)
    x, y = T.grid()
    g = rng(seed)
    cx, cy = (x % 600) - 300, (y % 600) - 300
    ax, ay = np.abs(cx), np.abs(cy)
    e = 300 - np.maximum(ax, ay)                     # distance to the module line
    # corner rounding of the tile face
    tile_e = e + 0.0
    flange = smooth(7.9, 7.3, e)                      # the T-bar's visible face
    face = smooth(11.5, 12.2, tile_e)                 # the tile's lowered face
    # tile body: fine open fibre texture
    body = 0.10 * noise(T, seed + 1, 0.8, 4, 0.4) + 0.12 * noise(T, seed + 2, 3, 18, 0.8)
    # fissures: branching worm tracks, mostly along one direction per tile
    fis = np.zeros(T.shape, F)
    for j in range(2):
        for i in range(2):
            vert = (i + j) % 2
            m = 700
            lines, rad, val = [], [], []
            pts = poisson(Tile(8, 8, 600, 600), 22.0, seed + 10 + i + 2 * j)
            for p in pts[:m]:
                a = (math.pi / 2 if vert else 0) + g.normal(0, 0.42)
                L = g.gamma(1.6, 5.0) + 2.0
                sg = 5
                th = a + np.cumsum(g.normal(0, 0.38, sg))
                qx = p[0] + np.concatenate([[0], np.cumsum(np.cos(th))]) * L / sg
                qy = p[1] + np.concatenate([[0], np.cumsum(np.sin(th))]) * L / sg
                lines.append(np.stack([qx + i * 600, qy + j * 600], -1)); rad.append(g.uniform(0.6, 1.0 + min(1.5, L * 0.1))); val.append(g.uniform(0.55, 1))
            fis, _ = strokes(T, lines, np.array(rad), np.array(val), mode="max", profile="mask", out=fis)
    rag = noise(T, seed + 3, 0.8, 4, 0.5)
    fis = smooth(0.18, 0.62, fis + 0.2 * rag * (fis > 0.02))
    for v in (0, 1):                                  # short crumbly pits between the long fissures
        q = noise(T, seed + 30 + v, 1.8, 7, 0.4, 2.1, v * math.pi / 2)
        q = smooth(1.85, 2.35, q + 0.25 * noise(T, seed + 32 + v, 30, 200, 1))
        fis = np.maximum(fis, q * ((((x // 600) + (y // 600)) % 2) == v))
    pins = poisson(T, 7.6, seed + 4)
    k = len(pins)
    pin = discs(T, pins, g.uniform(0.35, 0.8, k), None, 0, g.uniform(0.4, 1, k), "max", 0.5)
    pin = smooth(0.15, 0.7, pin)
    keep = smooth(16, 20, e)
    fis, pin = fis * keep, pin * keep
    hole = np.maximum(fis, pin * 0.8)
    # heights: flange at 0, reveal behind it, tile face 6 mm lower (towards the room = +z here)
    bev = np.clip((tile_e - 11.8) / 3.0, 0, 1)
    h_tile = 3.2 + 2.6 * np.sqrt(np.clip(1 - (1 - bev) ** 2, 0, 1)) + body - 1.9 * hole
    h = np.where(tile_e > 11.6, h_tile, np.where(e < 7.6, 1.6 - 0.8 * smooth(6.6, 7.6, e), -5.0))
    # AO: the reveal is deep, the fissures shallow
    O = ao(h.astype(F), T, 9.0, 0.9, dirs=10, steps=6)
    N_ = normal(h.astype(F), T, 0.55)
    white = hexc("#efece6")
    col = np.ones(T.shape + (3,), F) * white * (1 + 0.018 * noise(T, seed + 6, 60, 700, 1.2) + 0.012 * noise(T, seed + 7, 1, 5, 0.3))[..., None]
    col = mix(col, hexc("#8d877c"), 0.72 * hole)
    grid = hexc("#f2f1ee")
    m_grid = (e < 7.6).astype(F)
    col = mix(col, grid, m_grid)
    gap = ((e >= 7.6) & (tile_e <= 11.6)).astype(F)
    col = mix(col, hexc("#6f6b64"), gap)
    # each tile aged a little differently
    ti = (x // 600).astype(int) + 2 * (y // 600).astype(int)
    col = col * np.array([1.0, 0.985, 1.012, 0.994], F)[ti][..., None] ** (1 - m_grid[..., None])
    rough = np.where(m_grid > 0, 0.42, 0.93)
    return dict(tile=t, albedo=down(np.clip(col, 0, 1), ss), normal=down(N_, ss), rough=down(rough.astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss))


# ───────────────────────────── concrete ─────────────────────────────

def _concrete_base(T: Tile, seed: int, light="#aeaaa3", dark="#7d7a74", mid_c="#97938c"):
    """Cement paste: cloudy tone on several scales plus fine sand grain. Returns (colour, tone 0..1, grain)."""
    big = noise(T, seed, 180, 1600, 1.5)
    mid = noise(T, seed + 1, 25, 260, 1.2)
    fine = noise(T, seed + 2, 4, 40, 0.9)
    sand = noise(T, seed + 3, 1.0, 4.0, 0.1)
    speck = noise(T, seed + 5, 1.6, 9, 0.5)
    tone = 0.5 + 0.10 * np.tanh(big * 0.8) + 0.055 * np.tanh(mid * 0.7) + 0.05 * fine + 0.05 * sand + 0.04 * speck
    c = ramp(np.clip(tone, 0, 1), [(0, dark), (0.5, mid_c), (1, light)])
    warm = noise(T, seed + 4, 200, 1800, 1.6)
    c = c * np.stack([1 + 0.011 * warm, 1 + 0.002 * warm, 1 - 0.013 * warm], -1)
    return c.astype(F), tone.astype(F), sand


def _cracks(T: Tile, seed: int, count: int, length, width=0.35):
    g = rng(seed)
    out = np.zeros(T.shape, F)
    lines, rads = [], []
    for _ in range(count):
        x, y, a = g.uniform(0, T.mw), g.uniform(0, T.mh), g.uniform(0, TAU)
        L = g.uniform(*length)
        k = int(L / 5)
        th = a + np.cumsum(g.normal(0, 0.22, k)) + 0.5 * np.sin(np.arange(k) * 0.21 + g.uniform(0, 6))
        p = np.stack([x + np.cumsum(np.cos(th)) * 5, y + np.cumsum(np.sin(th)) * 5], -1)
        lines.append(p); rads.append(width * g.uniform(0.7, 1.4))
        if g.random() < 0.6:
            j = g.integers(k // 4, 3 * k // 4); kk = k // 3
            th = th[j] + g.choice([-1, 1]) * 0.9 + np.cumsum(g.normal(0, 0.25, kk))
            lines.append(np.stack([p[j, 0] + np.cumsum(np.cos(th)) * 5, p[j, 1] + np.cumsum(np.sin(th)) * 5], -1)); rads.append(width * 0.7)
    out, _ = strokes(T, lines, np.array(rads), 1.0, mode="max", profile="mask")
    return out


def concrete(n: int = 2048, ss: int = 2, seed: int = 51):
    """Fair-faced cast wall, 2.4 x 2.4 m: two 2400 x 1200 formwork panels, tie holes, air voids, bleed at joints."""
    t = Tile(n, n, 2400, 2400); T = t.scaled(ss)
    x, y = T.grid()
    g = rng(seed)
    c, tone, sand = _concrete_base(T, seed)
    # each panel took the release agent differently
    row = (y // 1200).astype(int)
    c = c * np.array([1.035, 0.96], F)[row][..., None]
    ey = np.minimum(y % 1200, 1200 - y % 1200) + 0.5 * noise(T, seed + 11, 8, 120, 1.0)
    # the vertical panel joint is staggered between the two rows
    vx = np.where(row == 0, (x - 0 + 1200) % 2400 - 1200, (x - 1200 + 1200) % 2400 - 1200)
    ex = np.abs(vx) + 0.5 * noise(T, seed + 12, 8, 120, 1.0)
    e = np.minimum(ey, ex)
    seam = smooth(2.6, 0.6, e)
    fin = smooth(1.1, 0.3, np.abs(e - 3.0)) * smooth(-0.3, 0.8, noise(T, seed + 13, 20, 200, 1))      # grout fin left along the joint
    bleed = np.exp(-e / 26) * smooth(-1.4, 1.0, noise(T, seed + 14, 15, 260, 1.0))
    c = c * (1 - 0.24 * bleed)[..., None]
    c = mix(c, hexc("#5b5854"), 0.62 * seam)
    # air voids: many tiny, few large, denser near the top of each lift
    k = 5200
    px, py = g.uniform(0, 2400, k), g.uniform(0, 2400, k)
    keep = g.random(k) < 0.35 + 0.65 * ((py % 1200) / 1200) ** 1.5
    px, py = px[keep], py[keep]
    r = np.clip(g.pareto(2.1, px.size) * 0.55 + 0.45, 0.45, 5.2)
    pit = discs(T, np.stack([px, py], -1), r * g.uniform(0.8, 1.25, px.size), r, g.uniform(0, 3, px.size), np.minimum(1, r / 2.2), "max", 0.6)
    # tie holes with a recessed cone, 600 mm raster
    tie = np.zeros(T.shape, F); lip = np.zeros(T.shape, F); streak = np.zeros(T.shape, F)
    for j in (300, 900, 1500, 2100):
        for i in (300, 900, 1500, 2100):
            d = np.hypot((x - i + 1200) % 2400 - 1200, (y - j + 1200) % 2400 - 1200)
            tie = np.maximum(tie, smooth(12.5, 10.8, d)); lip = np.maximum(lip, smooth(17, 13, d) * smooth(11, 12.5, d))
            dy = (j - y + 1200) % 2400 - 1200
            streak = np.maximum(streak, np.exp(-((((x - i + 1200) % 2400 - 1200) / 9) ** 2)) * smooth(0, 30, dy) * np.exp(-np.clip(dy, 0, None) / 150) * g.uniform(0.2, 1))
    c = mix(c, hexc("#4a4845"), 0.85 * tie)
    c = c * (1 - 0.13 * streak * (1 + 0.4 * noise(T, seed + 15, 3, 60, 0.8, 8, math.pi / 2)))[..., None]
    # vertical water marks, pale efflorescence
    water = smooth(0.9, 2.3, noise(T, seed + 16, 12, 160, 0.9, 9, math.pi / 2)) * smooth(-0.5, 1.5, noise(T, seed + 17, 300, 1800, 1.2))
    c = c * (1 - 0.09 * water)[..., None]
    lime = smooth(0.6, 3.4, noise(T, seed + 18, 25, 500, 1.1)) * 0.3
    c = mix(c, hexc("#c4c1ba"), lime)
    cr = _cracks(T, seed + 19, 5, (200, 800), 0.5)
    c = mix(c, hexc("#55524e"), 0.55 * cr)
    c = mix(c, c * 0.38, pit)
    wood = noise(T, seed + 20, 1.2, 14, 0.7, 18)                                                        # faint imprint of the plywood
    h = 0.05 * sand + 0.035 * wood + 0.22 * noise(T, seed + 21, 12, 200, 1.4) - 1.7 * pit - 1.6 * seam + 0.7 * fin - 9 * tie - 0.7 * lip - 0.5 * cr
    h = h + np.array([0.0, 0.5], F)[row] * 1.0
    rough = 0.72 + 0.05 * (tone - 0.5) * 2 + 0.03 * wood * 0.4 - 0.1 * bleed + 0.15 * pit - 0.05 * lime + 0.012 * sand
    O = ao(h, T, 14, 1.0, dirs=10, steps=6)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h, T, 1.0), ss), rough=down(np.clip(rough, 0.3, 1), ss), ao=down(O, ss), height=down(h, ss))


def concrete_floor(n: int = 2048, ss: int = 2, seed: int = 61):
    """Ground and polished slab: mottled paste, exposed fine aggregate, satin sheen. The runtime draws the saw cuts."""
    t = Tile(n, n, 2400, 2400); T = t.scaled(ss)
    x, y = T.grid()
    g = rng(seed)
    c, tone, sand = _concrete_base(T, seed, light="#a8a298", dark="#77726a", mid_c="#918c83")
    # power-trowel arcs: long curved swirls in tone and polish
    sw = np.zeros(T.shape, F)
    lines, rad, val = [], [], []
    for _ in range(170):
        px, py, R0, a0 = g.uniform(0, 2400), g.uniform(0, 2400), g.uniform(330, 620), g.uniform(0, TAU)
        th = np.linspace(a0, a0 + g.uniform(0.5, 1.5), 26)
        lines.append(np.stack([px + np.cos(th) * R0, py + np.sin(th) * R0], -1)); rad.append(g.uniform(6, 46)); val.append(g.uniform(-1, 1))
    pos, _ = strokes(T, [l for l, v in zip(lines, val) if v > 0], np.array([r for r, v in zip(rad, val) if v > 0]), np.array([v for v in val if v > 0]), mode="add", profile="soft")
    neg, _ = strokes(T, [l for l, v in zip(lines, val) if v <= 0], np.array([r for r, v in zip(rad, val) if v <= 0]), np.array([-v for v in val if v <= 0]), mode="add", profile="soft")
    sw = np.tanh(pos - neg)
    # exposed aggregate: grey, brown and pale chips under a thin skin of paste
    pts = poisson(T, 6.4, seed + 5, 1)
    k = len(pts)
    d, i = voronoi(T, pts, 2)
    size = np.clip(g.lognormal(0.3, 0.5, k), 0.5, 3.4)
    edge = np.maximum(d[..., 0] - size[i[..., 0]] * (1 + 0.14 * noise(T, seed + 6, 2.5, 9, 0.5)), 0.55 - (d[..., 1] - d[..., 0]))
    chip = smooth(0.45, -0.35, edge)
    expo = smooth(-1.8, 1.8, noise(T, seed + 7, 60, 1100, 1.5)) * 0.75 + 0.22
    chip = chip * g.uniform(0.25, 1.0, k)[i[..., 0]] * (g.random(k) < 0.8)[i[..., 0]] * expo
    pal = np.stack([hexc(q) for q in ("#6c6862", "#8b8073", "#b9b3a8", "#57544f", "#9a8f80")])
    cc = pal[g.integers(0, 5, k)][i[..., 0]] * (1 + 0.06 * sand)[..., None]
    c = c * (1 + 0.055 * sw)[..., None]
    c = mix(c, cc, chip * 0.8)
    cr = _cracks(T, seed + 8, 7, (250, 1100), 0.4)
    c = mix(c, hexc("#4c4844"), 0.6 * cr)
    stain = smooth(1.2, 2.4, noise(T, seed + 9, 60, 500, 1.4))
    c = c * (1 - 0.09 * stain)[..., None]
    pit_k = 900
    pit = discs(T, np.stack([g.uniform(0, 2400, pit_k), g.uniform(0, 2400, pit_k)], -1), g.uniform(0.4, 1.3, pit_k), None, 0, 1.0, "max", 0.6)
    c = mix(c, c * 0.45, pit)
    scuff, _ = strokes(T, fibre_lines(T, 260, (20, 260), 0.06, seed + 10, seg=6), rad=0.8, val=g.uniform(0.2, 0.8, 260), profile="mask", mode="max")
    wear = noise(T, seed + 11, 200, 1800, 1.4)
    rough = 0.34 + 0.05 * sw + 0.05 * wear + 0.04 * noise(T, seed + 12, 8, 120, 0.9) - 0.07 * chip + 0.14 * scuff + 0.25 * pit + 0.1 * stain + 0.2 * cr
    h = -0.35 * pit - 0.12 * cr + 0.010 * sand * (1 - chip) + 0.05 * noise(T, seed + 13, 60, 500, 1.6)
    O = ao(h, T, 5, 1.0, dirs=8, steps=4)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h, T, 1.0), ss), rough=down(np.clip(rough, 0.16, 0.95), ss), ao=down(O, ss), height=down(h, ss))


# ───────────────────────────── porcelain floor tile ─────────────────────────────

def porcelain(n: int = 2048, ss: int = 2, seed: int = 71):
    """2.4 m: sixteen 600 mm rectified porcelain tiles, 3 mm cement grout; limestone-look body, honed glaze."""
    t = Tile(n, n, 2400, 2400); T = t.scaled(ss)
    x, y = T.grid()
    g = rng(seed)
    ix, iy = (x // 600).astype(int), (y // 600).astype(int)
    tid = ix + 4 * iy
    # every tile is cut from another part of a large slab: shift the slab noise per tile
    def slab(f):
        out = np.empty_like(f)
        q = T.w // 4
        r = rng(seed + 99)
        for j in range(4):
            for i in range(4):
                sx, sy = int(r.integers(0, T.w)), int(r.integers(0, T.h))
                b = np.roll(f, (sy, sx), (0, 1))[:q, :q]
                k = int(r.integers(0, 4))
                out[j * q:(j + 1) * q, i * q:(i + 1) * q] = np.rot90(b, k)
        return out
    cloud = slab(noise(T, seed, 60, 900, 1.5, 2.2, 0.5))
    mott = slab(noise(T, seed + 1, 6, 70, 1.0, 1.6, 0.5))
    fine = noise(T, seed + 2, 1.2, 6, 0.2)
    vein = slab(np.abs(noise(T, seed + 3, 70, 900, 1.6, 2.4, 0.6) + 0.12 * noise(T, seed + 4, 5, 60, 0.9)))
    veins = smooth(0.11, 0.0, vein) * slab(smooth(-0.2, 1.4, noise(T, seed + 5, 150, 1200, 1.4)))
    foss = slab(smooth(1.9, 2.9, noise(T, seed + 6, 3, 22, 0.7, 2.2, 0.5)))
    grit = noise(T, seed + 13, 1.2, 9, 0.35)
    tone = np.clip(0.5 + 0.13 * cloud + 0.075 * mott + 0.05 * fine + 0.07 * grit, 0, 1)
    c = ramp(tone, [(0, "#bdb4a6"), (0.5, "#cfc8bb"), (1, "#dcd6cb")])
    c = mix(c, hexc("#e8e4db"), 0.5 * foss)
    c = mix(c, hexc("#9b9080"), 0.5 * smooth(2.4, 3.3, noise(T, seed + 14, 1.2, 4.5, 0.2)))
    c = mix(c, hexc("#b3a48f"), 0.34 * veins)
    pt = np.exp(g.normal(0, 0.022, 16)).astype(F)
    hue = g.normal(0, 0.008, 16).astype(F)
    c = c * pt[tid][..., None] * np.stack([1 + hue[tid], np.ones(T.shape, F), 1 - hue[tid]], -1)
    # grout
    ex, ey = np.minimum(x % 600, 600 - x % 600), np.minimum(y % 600, 600 - y % 600)
    rr = 1.2                                                            # tiny corner radius
    e = np.minimum(ex, ey)
    corner = np.hypot(np.maximum(0, 1.5 + rr - ex), np.maximum(0, 1.5 + rr - ey))
    joint = np.maximum(smooth(1.75, 1.25, e), smooth(rr - 0.1, rr + 0.4, corner) * ((ex < 1.5 + rr) & (ey < 1.5 + rr)))
    sandg = noise(T, seed + 7, 0.8, 3, 0.1)
    gr = ramp(np.clip(0.5 + 0.12 * noise(T, seed + 8, 40, 700, 1.2) + 0.1 * sandg, 0, 1), [(0, "#7d766b"), (1, "#a39c90")])
    c = mix(c, gr, joint)
    c = c * (1 - 0.05 * np.exp(-np.clip(e - 1.6, 0, None) / 4) * (1 - joint))[..., None]
    smear = noise(T, seed + 9, 15, 300, 1.1, 4, 0.7)
    dust = noise(T, seed + 10, 100, 1400, 1.3)
    rough = 0.215 + 0.022 * smear + 0.03 * np.clip(dust, -1, 2) + 0.02 * mott - 0.03 * foss + np.array(g.normal(0, 0.012, 16), F)[tid]
    rough = lerp(rough, 0.88 + 0.03 * sandg, joint)
    bevel = np.clip(1 - (e - 1.5) / 1.1, 0, 1) ** 2
    pillow = 0.05 * noise(T, seed + 11, 140, 700, 1.6)                 # firing warps the glaze: reflections wobble
    peel = 0.0035 * noise(T, seed + 12, 3, 14, 0.8)
    h = np.where(joint > 0.5, -1.1 + 0.06 * sandg, -0.45 * bevel + pillow + peel)
    h = blur(h.astype(F), T, 0.35)
    O = ao(h, T, 4, 1.0, dirs=8, steps=4)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h, T, 1.0), ss), rough=down(np.clip(rough, 0.1, 1), ss), ao=down(O, ss), height=down(h, ss))


# ───────────────────────────── metals ─────────────────────────────

def metal(n: int = 1024, ss: int = 2, seed: int = 81):
    """Brushed sheet, u = brushing direction: hairlines on several scales, handling marks, a few scratches. Near-white (tinted)."""
    t = Tile(n, n, 600, 600); T = t.scaled(ss)
    a = noise(T, seed, 0.3, 1.1, 0.1, 160)
    b = noise(T, seed + 1, 0.6, 3.5, 0.4, 90)
    c = noise(T, seed + 2, 4, 40, 0.8, 24)
    line = 0.55 * a + 0.45 * b
    g = rng(seed + 3)
    k = 260
    fine = fibre_lines(T, k, (10, 110), 0.012, seed + 4, angle=0.0, spread=0.05, seg=4)
    s1, _ = strokes(T, fine, rad=0.32, val=g.uniform(0.3, 1, k), profile="mask")
    k = 46
    s2, _ = strokes(T, fibre_lines(T, k, (6, 70), 0.05, seed + 5, seg=5), rad=0.35, val=g.uniform(0.2, 0.8, k), profile="mask")
    smudge = smooth(0.0, 2.2, noise(T, seed + 6, 60, 300, 1.4))
    tone = 0.80 + 0.030 * line + 0.022 * c - 0.05 * s1 + 0.05 * s2
    col = np.stack([tone * 1.0, tone * 0.996, tone * 0.985], -1)
    rough = 0.335 + 0.045 * line + 0.022 * c + 0.035 * smudge - 0.05 * s1 + 0.05 * s2
    h = 0.0085 * line - 0.03 * s1 - 0.03 * s2 + 0.05 * noise(T, seed + 8, 60, 400, 1.5)
    return dict(tile=t, albedo=down(np.clip(col, 0, 1), ss), normal=down(normal(h, T, 1.0), ss), rough=down(np.clip(rough, 0.15, 0.9), ss), ao=np.ones(t.shape, F), height=down(h, ss), metal=1.0)


def steel(n: int = 1024, ss: int = 1, seed: int = 86):
    """Hot-dip galvanised sheet: interlocking zinc spangle, each crystal with its own tone and gloss."""
    t = Tile(n, n, 800, 800); T = t.scaled(ss)
    g = rng(seed)
    pts = poisson(T, 11.5, seed, 0)
    wx, wy = noise(T, seed + 1, 3, 30, 1.0), noise(T, seed + 2, 3, 30, 1.0)
    d, i = voronoi(T, pts, 2)
    ii = warp(i[..., 0].astype(F), wx * 1.6, wy * 1.6, order=0).astype(int)
    f = warp(d[..., 1] - d[..., 0], wx * 1.6, wy * 1.6)
    k = len(pts)
    o = g.uniform(0, math.pi, k)[ii]
    x, y = T.grid()
    fern = np.sin((x * np.cos(o) + y * np.sin(o)) * TAU / 2.1 + 2.0 * wx) * 0.5 + noise(T, seed + 3, 0.8, 5, 0.5) * 0.4
    tone = 0.62 + 0.042 * g.normal(0, 1, k)[ii] + 0.02 * fern - 0.05 * smooth(0.6, 0.0, f)
    dull = smooth(-0.5, 2, noise(T, seed + 4, 40, 500, 1.3))
    tone = tone * (1 - 0.08 * dull)
    col = np.stack([tone * 0.985, tone, tone * 1.015], -1)
    rough = 0.40 + 0.05 * g.normal(0, 1, k)[ii] + 0.02 * fern + 0.08 * dull
    h = 0.010 * fern + 0.02 * g.normal(0, 1, k)[ii] * smooth(0, 1.5, f)
    h = blur(h.astype(F), T, 0.5)
    nn = normal(h, T, 1.0)
    return dict(tile=t, albedo=down(np.clip(col, 0, 1), ss), normal=down(nn, ss), rough=down(np.clip(rough, 0.2, 0.9), ss), ao=np.ones(t.shape, F), height=down(h, ss), metal=1.0)


# ───────────────────────────── coatings and moulded plastics (tinted, no colour map) ─────────────────────────────

def _flat(t, ss, h, rough, T, k=1.0, cav=None):
    n = down(normal(h.astype(F), T, k), ss)
    one = np.ones(t.shape + (3,), F)
    c = one if cav is None else one * down(cav.astype(F), ss)[..., None]
    return dict(tile=t, albedo=c, normal=n, rough=down(np.clip(rough, 0.04, 1).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


def paint(n: int = 512, ss: int = 2, seed: int = 101):
    """Powder coat / satin lacquer: orange peel of 1.5..6 mm, a little dust, handling haze."""
    t = Tile(n, n, 400, 400); T = t.scaled(ss)
    peel = noise(T, seed, 1.6, 7, 0.6)
    g = rng(seed + 1)
    k = 60
    dust = discs(T, np.stack([g.uniform(0, 400, k), g.uniform(0, 400, k)], -1), g.uniform(0.25, 0.6, k), None, 0, 0.05, "max", 1)
    haze = noise(T, seed + 2, 15, 260, 1.2)
    scr, _ = strokes(T, fibre_lines(T, 34, (5, 60), 0.06, seed + 3, seg=5), rad=0.4, val=g.uniform(0.2, 0.9, 34), profile="mask")
    h = 0.0125 * peel + dust - 0.02 * scr
    return _flat(t, ss, h, 0.40 + 0.03 * haze + 0.012 * peel + 0.12 * scr, T)


def plastic(n: int = 512, ss: int = 2, seed: int = 111):
    """Spark-eroded mould texture (VDI 27-ish): dense, soft-edged pits below a millimetre."""
    t = Tile(n, n, 180, 180); T = t.scaled(ss)
    a = noise(T, seed, 0.55, 1.6, 0.2)
    h = 0.028 * np.tanh(1.4 * a) + 0.006 * noise(T, seed + 1, 3, 20, 1)
    q = norm01(h)
    wear = smooth(0.4, 2.4, noise(T, seed + 2, 12, 120, 1.2))
    return _flat(t, ss, h * (1 - 0.35 * wear), 0.56 - 0.03 * wear + 0.05 * (1 - q), T, cav=0.93 + 0.07 * q)


def rubber(n: int = 512, ss: int = 2, seed: int = 116):
    """Matte moulded rubber: fine tooth, faint bloom, scuffs."""
    t = Tile(n, n, 180, 180); T = t.scaled(ss)
    a = noise(T, seed, 0.6, 2.4, 0.5)
    bloom = noise(T, seed + 1, 10, 120, 1.3)
    g = rng(seed)
    scr, _ = strokes(T, fibre_lines(T, 90, (3, 30), 0.1, seed + 3, seg=5), rad=0.5, val=g.uniform(0.2, 0.8, 90), profile="mask")
    h = 0.03 * a - 0.02 * scr
    return _flat(t, ss, h, 0.80 + 0.03 * bloom - 0.08 * scr, T, cav=0.95 + 0.025 * bloom + 0.12 * scr)


def gloss(n: int = 512, ss: int = 1, seed: int = 121):
    """Glazed ceramic / polished plastic: nearly flat with slow ripples and faint wipe marks."""
    t = Tile(n, n, 500, 500); T = t.scaled(ss)
    h = 0.004 * noise(T, seed, 4, 18, 0.8) + 0.03 * noise(T, seed + 1, 40, 260, 1.5)
    wipe = noise(T, seed + 2, 6, 110, 1.0, 5, 0.6)
    pins = discs(T, poisson(T, 26, seed + 3), 0.4, None, 0, 1.0, "max", 1)
    return _flat(t, ss, h - 0.02 * pins, 0.115 + 0.018 * wipe + 0.02 * np.clip(noise(T, seed + 4, 60, 400, 1.3), -1, 2) + 0.2 * pins, T)


# ───────────────────────────── hazard paint ─────────────────────────────

def hazard(n: int = 1024, ss: int = 2, seed: int = 91):
    """500 mm: two yellow / black diagonal pairs, rolled road paint on steel plate, chipped and scuffed by wheels."""
    t = Tile(n, n, 500, 500); T = t.scaled(ss)
    x, y = T.grid()
    g = rng(seed)
    p = (x + y + 0.35 * noise(T, seed, 6, 60, 1.0)) % 250
    e = np.minimum(np.minimum(p, 250 - p), np.abs(p - 125)) / math.sqrt(2)
    yel = (p < 125).astype(F)
    roll = noise(T, seed + 1, 1.6, 6, 0.6)
    wear = noise(T, seed + 2, 30, 330, 1.3)
    rag = noise(T, seed + 3, 1.5, 14, 0.9)
    chip = smooth(0.0, 0.16, 0.62 * wear + 0.42 * rag - 1.62)
    prim = smooth(-0.16, 0.0, 0.62 * wear + 0.42 * rag - 1.62) * (1 - chip)
    drag, _ = strokes(T, fibre_lines(T, 150, (15, 150), 0.03, seed + 4, angle=0.15, spread=0.5, seg=5), rad=g.uniform(0.25, 1.1, 150), val=g.uniform(0.25, 1, 150), profile="mask")
    drag = drag * smooth(-1.0, 0.6, wear + 0.3 * rag)
    tyre = smooth(0.7, 2.2, noise(T, seed + 5, 5, 60, 0.9, 7, 0.15)) * 0.5
    c = np.where(yel[..., None] > 0, hexc("#d9a11c"), hexc("#1d1f22"))
    aa = smooth(0.0, 0.7, e)
    c = mix(hexc("#5c4a1f") * np.ones_like(c), c, 0.35 + 0.65 * aa)
    c = c * (1 + 0.05 * roll + 0.05 * noise(T, seed + 6, 20, 300, 1.2))[..., None]
    c = mix(c, hexc("#3a352c"), 0.35 * tyre * yel)
    c = mix(c, hexc("#8f8e8a"), 0.5 * drag * (1 - yel) + 0.0)
    c = mix(c, hexc("#a7802a"), 0.45 * drag * yel)
    c = mix(c, hexc("#a39b8d"), 0.85 * prim)
    c = mix(c, hexc("#6d6a66"), chip)
    grime = smooth(-0.3, 2.0, noise(T, seed + 7, 60, 500, 1.4))
    c = c * (1 - 0.18 * grime)[..., None]
    rough = 0.46 + 0.05 * roll + 0.1 * grime + 0.12 * drag + 0.1 * prim - 0.02 * chip + 0.08 * tyre
    h = 0.05 * roll + 0.16 * (1 - chip) - 0.05 * drag + 0.03 * prim + 0.02 * yel
    O = ao(h.astype(F), T, 2, 1, 8, 4)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.2, 1), ss), ao=down(O, ss), height=down(h.astype(F), ss))


# ───────────────────────────── whiteboard, luminaire, blueprint ─────────────────────────────

def _cursive(g, x, y, h, words):
    out = []
    for _ in range(words):
        q = []
        for _ in range(int(g.integers(2, 8))):
            tall = 1.75 if g.random() < 0.25 else 1.0
            w = h * g.uniform(0.42, 0.75)
            s = np.linspace(0, 1, 9)
            q.append(np.stack([x + w * s + np.sin(s * TAU) * w * 0.27, y + (0.5 - 0.5 * np.cos(s * TAU)) * h * tall * g.uniform(0.8, 1.1)], -1))
            x += w
        out.append(np.concatenate(q))
        x += h * g.uniform(0.6, 1.1)
    return out


def whiteboard(n: int = 1024, ss: int = 2, seed: int = 131):
    """Enamelled steel board, 2 m: marker ghosts that never quite came off, eraser arcs, a barely wavy glaze."""
    t = Tile(n, n, 2000, 2000); T = t.scaled(ss)
    g = rng(seed)
    blue, red = [], []
    for k in range(9):
        (blue if g.random() < 0.7 else red).extend(_cursive(g, g.uniform(0, 1500), 120 + 205 * k + g.uniform(-30, 30), g.uniform(24, 40), int(g.integers(2, 5))))
    for k in range(4):
        x, y, w, h = g.uniform(0, 1500), g.uniform(0, 1700), g.uniform(200, 460), g.uniform(120, 260)
        blue.append(np.array([[x, y], [x + w, y + 4], [x + w - 3, y + h], [x + 2, y + h - 4], [x, y]]))
        blue.append(np.array([[x + w, y + h / 2], [x + w + 170, y + h / 2 + 30], [x + w + 140, y + h / 2 + 45], [x + w + 170, y + h / 2 + 30], [x + w + 146, y + h / 2 + 8]]))
    gb, _ = strokes(T, blue, 2.3, 1.0, profile="mask"); gr, _ = strokes(T, red, 2.3, 1.0, profile="mask")
    fade = smooth(-0.9, 1.2, noise(T, seed + 1, 80, 800, 1.2))
    arcs = []
    for _ in range(26):
        cx, cy, R0, a0 = g.uniform(0, 2000), g.uniform(-500, 1500), g.uniform(380, 700), g.uniform(0.7, 1.9)
        th = np.linspace(a0, a0 + g.uniform(0.4, 1.0), 22)
        arcs.append(np.stack([cx + np.cos(th) * R0, cy + np.sin(th) * R0], -1))
    wipe, _ = strokes(T, arcs, 34, g.uniform(0.3, 1, 26), mode="over", profile="mask")
    wipe = wipe * (0.75 + 0.25 * noise(T, seed + 2, 1.5, 20, 0.7))
    smear_b = blur(gb, T, 9, 5)
    c = np.ones(T.shape + (3,), F) * hexc("#e9ebe9")
    c = mix(c, hexc("#7a93b8"), np.clip(0.17 * gb * fade + 0.22 * smear_b * wipe, 0, 1))
    c = mix(c, hexc("#c98a82"), 0.14 * gr * fade)
    c = c * (1 - 0.02 * wipe)[..., None]
    rough = 0.085 + 0.10 * np.clip(wipe, 0, 1) + 0.05 * gb * fade + 0.012 * noise(T, seed + 3, 50, 700, 1.2)
    h = 0.05 * noise(T, seed + 4, 70, 420, 1.6) + 0.002 * noise(T, seed + 5, 3, 12, 0.5)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h, T, 1.0), ss), rough=down(np.clip(rough, 0.05, 0.6), ss), ao=np.ones(t.shape, F), height=down(h, ss))


def light_panel(n: int = 1024, ss: int = 2, seed: int = 141):
    """
    600 mm LED troffer: white steel trim, prismatic acrylic lens (6 mm pyramids) lit by four strips behind it.
    The colour map is the glow (linear, 1 = brightest); the same map tints the lens when the panel is off.
    """
    t = Tile(n, n, 600, 600); T = t.scaled(ss)
    x, y = T.grid()
    e = np.minimum(np.minimum(x, 600 - x), np.minimum(y, 600 - y))
    trim, lens = 14.0, 17.5
    inner = smooth(lens - 0.4, lens + 0.4, e)
    P = 6.0
    u, v = (x % P) / P - 0.5, (y % P) / P - 0.5
    pyr = 1 - 2 * np.maximum(np.abs(u), np.abs(v))
    strips = sum(np.exp(-(((y - c) / 58) ** 2)) for c in (90, 230, 370, 510))
    strips = strips / strips.max()
    ends = 0.72 + 0.28 * smooth(lens, 110, np.minimum(x, 600 - x))
    fall = 0.80 + 0.20 * smooth(lens, 90, e)
    glow = (0.66 + 0.34 * strips) * ends * fall
    # each facet refracts another part of the light box: a four-way sparkle
    facet = np.where(np.abs(u) > np.abs(v), np.where(u > 0, 0.035, -0.03), np.where(v > 0, 0.055, -0.06))
    groove = smooth(0.16, 0.0, pyr)
    glow = glow * (1 + facet - 0.16 * groove + 0.05 * smooth(0.8, 1, pyr))
    glow = glow * (1 + 0.01 * noise(T, seed, 2, 40, 0.8))
    glow = np.clip(glow * inner * 0.97, 0, 1)
    frame = (1 - inner) * (e < trim + 0.3)
    leak = (1 - inner) * np.exp(-np.clip(lens - e, 0, None) / 5) * 0.12
    c = np.stack([np.clip(glow + leak, 0, 1)] * 3, -1)
    h = 1.2 * pyr * inner + 4.0 * smooth(trim + 1.5, trim, e) - 0.4 * smooth(1.2, 0.2, e)
    rough = lerp(0.42 + 0.02 * noise(T, seed + 1, 1.5, 6, 0.6), 0.16, inner)
    O = np.clip(1 - 0.55 * smooth(trim, trim + 1.0, e) * (1 - inner), 0, 1)
    nn = normal(h.astype(F), T, 0.55)
    return dict(tile=t, albedo=down(c, ss), normal=down(nn, ss), rough=down(rough.astype(F), ss), ao=down(O.astype(F), ss), height=down(h.astype(F), ss), lens=down(inner, ss))


def blueprint(n: int = 1024, ss: int = 2, seed: int = 151):
    """1 m of diazo drafting paper: 62.5 mm grid, 250 mm majors, faint construction drawing, folds and handling."""
    t = Tile(n, n, 1000, 1000); T = t.scaled(ss)
    x, y = T.grid()
    g = rng(seed)
    gl = lambda p, w: np.maximum(smooth(w, w * 0.45, np.abs((x + p / 2) % p - p / 2)), smooth(w, w * 0.45, np.abs((y + p / 2) % p - p / 2)))
    minor, major = gl(62.5, 0.8), gl(250, 1.5)
    ln = []
    for _ in range(7):
        cx, cy, R0 = g.uniform(0, 1000), g.uniform(0, 1000), g.uniform(35, 160)
        a = np.linspace(0, TAU, 64)
        ln.append(np.stack([cx + np.cos(a) * R0, cy + np.sin(a) * R0], -1))
        ln.append(np.array([[cx - R0 * 1.35, cy], [cx + R0 * 1.35, cy]])); ln.append(np.array([[cx, cy - R0 * 1.35], [cx, cy + R0 * 1.35]]))
    for _ in range(6):
        cx, cy, w, h = g.uniform(0, 1000), g.uniform(0, 1000), g.uniform(60, 260), g.uniform(50, 180)
        ln.append(np.array([[cx, cy], [cx + w, cy], [cx + w, cy + h], [cx, cy + h], [cx, cy]]))
        ln.append(np.array([[cx, cy - 18], [cx + w, cy - 18]]))
        ln += _cursive(g, cx + 6, cy + 8, 9, 2)
    draft, _ = strokes(T, ln, 0.75, 1.0, profile="mask")
    tooth = noise(T, seed + 1, 0.8, 3, 0.3)
    blot = noise(T, seed + 2, 60, 700, 1.4)
    fold = np.maximum(np.exp(-np.abs(x - 500) / 1.6), np.exp(-np.abs(y - 500) / 1.6))
    fold2 = np.maximum(np.exp(-np.abs(x - 500) / 9), np.exp(-np.abs(y - 500) / 9))
    c = ramp(np.clip(0.5 + 0.11 * blot + 0.05 * tooth, 0, 1), [(0, "#174a8c"), (0.5, "#1f5a9f"), (1, "#3270b5")])
    c = mix(c, hexc("#dfeaf6"), np.clip(0.34 * minor + 0.62 * major + 0.42 * draft, 0, 0.8) * (0.9 + 0.1 * np.clip(tooth, -1, 1)))
    c = mix(c, hexc("#9dbbdc"), 0.45 * fold + 0.07 * fold2)
    h = 0.02 * tooth + 0.5 * noise(T, seed + 3, 90, 600, 1.7) - 0.5 * fold2 * 1.2
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h, T, 1.0), ss), rough=down(np.clip(0.78 + 0.03 * tooth - 0.06 * fold, 0, 1), ss), ao=np.ones(t.shape, F), height=down(h, ss))


# ───────────────────────────── stone ─────────────────────────────

def _chips(T, pts, seed, grow, sides=0.35):
    """Convex chips: voronoi cells shrunk by a per-cell margin. Returns (mask, id)."""
    d, i = voronoi(T, pts, 2)
    k = len(pts)
    g = rng(seed)
    margin = g.uniform(grow[0], grow[1], k)
    e = (d[..., 1] - d[..., 0]) * 0.5 - margin[i[..., 0]] + sides * noise(T, seed + 1, 1.2, 7, 0.8)
    return e, i[..., 0]


def terrazzo(n: int = 1024, ss: int = 2, seed: int = 161):
    """Polished terrazzo, 1 m: marble chips of three grades in a warm cement-resin matrix, a few coloured ones."""
    t = Tile(n, n, 1000, 1000); T = t.scaled(ss)
    g = rng(seed)
    pal = np.stack([hexc(q) for q in ("#efeae0", "#cfc6b6", "#a9a59d", "#7d7a75", "#b89a7a", "#d9b9a0", "#5d6a6c", "#8fa3a0", "#494643")])
    w = np.array([24, 18, 14, 9, 11, 9, 4, 5, 4.0]); w /= w.sum()
    grain = noise(T, seed + 1, 0.8, 3, 0.1)
    c = hexc("#d8d0c3") * (1 + 0.03 * grain + 0.03 * noise(T, seed + 2, 40, 600, 1.3))[..., None]
    rough = np.full(T.shape, 0.2, F) + 0.02 * grain
    m_all = np.zeros(T.shape, F)
    for s, (dist, grow, frac) in enumerate(((5.2, (0.35, 1.3), 0.7), (11, (0.7, 2.8), 0.62), (27, (1.6, 6.5), 0.72))):
        pts = poisson(T, dist, seed + 10 * s + 3, 1)
        e, i = _chips(T, pts, seed + 10 * s + 4, grow, 0.2 + 0.2 * s)
        k = len(pts)
        on = (g.random(k) < frac)[i]
        m = smooth(-0.15, 0.3, e) * on
        cid = g.choice(len(w), k, p=w)[i]
        ph = g.uniform(0, 100, k)[i]
        vein = noise(T, seed + 10 * s + 6, 2, 26, 1.1)
        cc = pal[cid] * (1 + 0.055 * vein + 0.05 * np.sin(vein * 3 + ph) + g.normal(0, 0.06, k)[i])[..., None]
        edge = m * (1 - smooth(0.0, 0.7, e))
        c = mix(c, cc, m)
        c = c * (1 - 0.10 * edge)[..., None]
        rough = lerp(rough, 0.13 + 0.01 * vein, m)
        m_all = np.maximum(m_all, m)
    haze = noise(T, seed + 50, 60, 700, 1.3)
    h = 0.012 * m_all + 0.05 * noise(T, seed + 51, 90, 700, 1.7)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough + 0.02 * haze, 0.06, 0.5), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


def stone(n: int = 1024, ss: int = 2, seed: int = 171):
    """Engineered quartz worktop, 0.8 m: dense translucent grit in off-white resin, few dark and mirror specks."""
    t = Tile(n, n, 800, 800); T = t.scaled(ss)
    g = rng(seed)
    base = 0.5 + 0.045 * noise(T, seed, 30, 500, 1.1) + 0.10 * noise(T, seed + 1, 0.8, 5, 0.3)
    c = ramp(np.clip(base, 0, 1), [(0, "#cbc7be"), (0.5, "#dedbd3"), (1, "#ecebe5")])
    d, i = voronoi(T, poisson(T, 2.6, seed + 2, 0), 1)
    k = i.max() + 1
    c = c * (1 + 0.045 * g.normal(0, 1, k)[i[..., 0]])[..., None]
    for col, cnt, r0, r1, a in (("#8f887d", 5200, 0.35, 1.1, 0.7), ("#5b5650", 1500, 0.3, 0.85, 0.85), ("#fbfaf6", 4200, 0.4, 1.5, 0.8), ("#a88f72", 900, 0.4, 1.2, 0.6)):
        p = np.stack([g.uniform(0, 800, cnt), g.uniform(0, 800, cnt)], -1)
        r = g.uniform(r0, r1, cnt)
        m = smooth(0.1, 0.6, discs(T, p, r, r * g.uniform(0.5, 1, cnt), g.uniform(0, 3, cnt), 1.0, "max", 0.5))
        c = mix(c, hexc(col), a * m)
    rough = 0.17 + 0.02 * noise(T, seed + 4, 10, 200, 1.2) + 0.015 * noise(T, seed + 5, 1, 4, 0.2)
    h = 0.03 * noise(T, seed + 6, 60, 500, 1.7) + 0.0015 * noise(T, seed + 7, 1, 4, 0.3)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h, T, 1.0), ss), rough=down(np.clip(rough, 0.07, 0.5), ss), ao=np.ones(t.shape, F), height=down(h, ss))


def marble(n: int = 1024, ss: int = 2, seed: int = 181):
    """Honed white marble, 2 m: soft grey clouds dragged along one direction, breccia veins with warm oxide cores."""
    t = Tile(n, n, 2000, 2000); T = t.scaled(ss)
    dirn = 0.62
    wx, wy = noise(T, seed, 120, 1400, 1.7), noise(T, seed + 1, 120, 1400, 1.7)
    fx, fy = noise(T, seed + 2, 10, 140, 1.2), noise(T, seed + 3, 10, 140, 1.2)
    k = T.w / 2000
    W = lambda f, a, b: warp(f, (wx * a + fx * b) * k, (wy * a + fy * b) * k)
    cloud = W(noise(T, seed + 4, 80, 1500, 1.6, 2.6, dirn), 40, 6)
    band = W(noise(T, seed + 5, 25, 300, 1.2, 4.0, dirn), 60, 10)
    v1 = np.abs(W(noise(T, seed + 6, 250, 1800, 1.8, 2.3, dirn), 55, 4))
    v2 = np.abs(W(noise(T, seed + 7, 90, 700, 1.5, 2.0, dirn + 0.5), 40, 4))
    v3 = np.abs(W(noise(T, seed + 8, 40, 320, 1.3, 1.6, dirn - 0.6), 25, 3))
    mod = smooth(-0.8, 1.4, noise(T, seed + 9, 200, 1600, 1.4))
    a = np.exp(-v1 / 0.035) * mod
    a_soft = np.exp(-v1 / 0.16) * mod
    b = np.exp(-v2 / 0.03) * smooth(-0.2, 1.5, noise(T, seed + 10, 150, 900, 1.3))
    c3 = np.exp(-v3 / 0.03) * smooth(0.3, 1.8, noise(T, seed + 11, 90, 700, 1.3))
    crystal = noise(T, seed + 12, 1.6, 6, 0.2)
    tone = np.clip(0.74 + 0.085 * cloud + 0.045 * band + 0.02 * crystal - 0.26 * a_soft, 0, 1)
    c = ramp(tone, [(0, "#8d8f92"), (0.45, "#bcbdbd"), (0.75, "#dfddd8"), (1, "#eeece8")])
    c = mix(c, hexc("#6f7276"), np.clip(0.72 * a + 0.42 * b + 0.3 * c3, 0, 1))
    c = mix(c, hexc("#a98f6c"), 0.35 * np.exp(-v1 / 0.014) * smooth(0.2, 1.6, noise(T, seed + 13, 120, 900, 1.2)))
    rough = 0.16 + 0.03 * a + 0.018 * noise(T, seed + 14, 20, 400, 1.2)
    h = 0.05 * noise(T, seed + 15, 100, 900, 1.8) - 0.01 * a
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.07, 0.5), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


# ───────────────────────────── perforated / slatted sheets ─────────────────────────────

def perf(n: int = 512, ss: int = 4, seed: int = 191):
    """Perforated sheet: 3.6 mm round holes on a 6.5 mm staggered pitch. Tile = 16 x 9.24 pitches. alpha = metal."""
    p = 6.5
    mw = 16 * p
    rows = 18                                            # rows are p * sqrt(3) / 2 apart
    mh = rows * p * math.sqrt(3) / 2
    t = Tile(n, n, mw, mh); T = t.scaled(ss)
    x, y = T.grid()
    d = np.full(T.shape, 1e9, F)
    q = p * math.sqrt(3) / 2
    for k in (-1, 0, 1):
        r = np.floor(y / q) + k
        cy = (r + 0.5) * q
        off = np.where(r % 2 == 0, 0.0, 0.5) * p
        cx = (np.round((x - off) / p - 0.5) + 0.5) * p + off
        d = np.minimum(d, np.hypot(x - cx, y - cy))
    e = d - 1.8
    a = smooth(-0.08, 0.08, e)
    h = 0.35 * smooth(0.0, 0.55, e) + 0.008 * noise(T, seed, 1, 4, 0.4)
    dark = 0.55 + 0.45 * smooth(0.0, 0.5, e)
    c = np.ones(T.shape + (3,), F) * dark[..., None]
    rough = 0.42 + 0.02 * noise(T, seed + 1, 10, 80, 1)
    return dict(tile=t, albedo=down(c, ss), normal=down(normal(h.astype(F), T, 0.8), ss), rough=down(rough, ss), ao=down(dark, ss), height=down(h.astype(F), ss), alpha=down(a, ss))


def louver(n: int = 256, ss: int = 4, seed: int = 196):
    """One 25 mm aluminium slat: v = one slat (soft crown, shadowed overlap at the bottom), u = 250 mm along it."""
    t = Tile(n // 4, n, 250, 25); T = t.scaled(ss)
    x, y = T.grid()
    s = y / 25.0
    crown = np.sin(np.clip((s - 0.06) / 0.94, 0, 1) * math.pi) ** 0.8
    h = 2.6 * crown + 0.004 * noise(T, seed, 0.6, 3, 0.4)
    shade = 0.36 + 0.64 * smooth(0.02, 0.24, s) - 0.14 * smooth(0.93, 1.0, s)
    c = np.ones(T.shape + (3,), F) * shade[..., None]
    rough = 0.38 + 0.03 * noise(T, seed + 1, 4, 60, 1.0, 6)
    return dict(tile=t, albedo=down(c, ss), normal=down(normal(h.astype(F), T, 0.8), ss), rough=down(rough, ss), ao=down(np.clip(shade * 1.1, 0, 1), ss), height=down(h.astype(F), ss))
