"""Textiles and other soft surfaces: carpet, upholstery weaves, bouclé, velvet, felt, leather, paper, cork, card."""
from __future__ import annotations

from kit import *


def pick(g, weights, n):
    return g.choice(len(weights), n, p=np.array(weights) / np.sum(weights))


# ───────────────────────────── carpet ─────────────────────────────

def carpet_tile(t: Tile, seed: int, yarns, weights, gauge=3.9, stitch=3.5):
    """
    One 500 mm tile of textured loop pile, tufting rows along v. Every loop is a small yarn arch with its own
    height and yarn colour; rows alternate high / low in a slow random structure like a real multi-level loop.
    """
    g = rng(seed)
    nr, ns = round(t.mw / gauge), round(t.mh / stitch)
    gx, sy = t.mw / nr, t.mh / ns
    ci, cj = np.meshgrid(np.arange(nr), np.arange(ns))
    ci, cj = ci.ravel(), cj.ravel()
    n = ci.size
    cx = (ci + 0.5) * gx + g.normal(0, 0.28, n)
    cy = (cj + 0.5 + 0.5 * (ci % 2)) * sy + g.normal(0, 0.3, n)
    # structure: soft organic high / low areas, a few stitches long and one or two rows wide
    st = Tile(nr, ns, t.mw, t.mh)
    struct = noise(st, seed + 1, 7, 42, 0.5, 2.2, math.pi / 2)[cj, ci]
    level = np.clip(0.5 + 0.42 * struct, 0, 1)
    z = 2.2 + 1.5 * level + g.normal(0, 0.16, n)
    # yarn colours come in runs along a row (space-dyed), interrupted by single loops
    run = equalise(noise(st, seed + 2, 7, 70, 0.7, 3.5, math.pi / 2))[cj, ci]
    run = np.abs(run + g.normal(0, 0.16, n)) % 2
    run = np.minimum(np.where(run > 1, 2 - run, run), 0.9999)
    cum = np.cumsum(np.array(weights) / np.sum(weights))
    yarn = np.searchsorted(cum, run)
    lines, zs = [], []
    a = g.normal(math.pi / 2, 0.2, n)
    L = sy * 0.62
    for i in range(n):
        dx, dy = math.cos(a[i]) * L, math.sin(a[i]) * L
        lines.append(np.array([[cx[i] - dx, cy[i] - dy], [cx[i] - dx * 0.4, cy[i] - dy * 0.4], [cx[i] + dx * 0.45, cy[i] + dy * 0.45], [cx[i] + dx, cy[i] + dy]]))
        zs.append(np.array([z[i] - 1.5, z[i] - 0.1, z[i], z[i] - 1.1]))
    h, tag = strokes(t, lines, rad=g.normal(1.42, 0.1, n), z=zs)
    base = tag < 0
    h = np.maximum(h, 0.6)
    tag = np.where(base, 0, tag)
    # ply twist: diagonal creases across each loop
    x, y = t.grid()
    tw = np.sin((x * 0.9 + y * 1.0) * TAU / 1.25 + (tag * 2.399) % TAU)
    fz = noise(t, seed + 3, 0.3, 1.4, 0.2)
    h = h + 0.1 * tw + 0.1 * fz
    yl = np.stack([hexc(c) for c in yarns])
    tone = np.exp(g.normal(0, 0.12, n))
    col = yl[yarn][tag] * (tone[tag] * (1 + 0.1 * tw + 0.08 * fz))[..., None]
    return h.astype(F), col.astype(F), level[tag].astype(F)


CARPET_YARNS = ["#5e6067", "#8f8b84", "#777980", "#a8a298", "#6f8686"]
CARPET_W = [0.2, 0.33, 0.26, 0.18, 0.03]


def carpet(n: int = 2048, ss: int = 3, seed: int = 21):
    """2 x 2 m: sixteen 500 mm loop-pile tiles laid quarter-turned (rows alternate direction)."""
    t = Tile(n, n, 2000, 2000)
    k = 4
    q = n // k
    A = np.zeros((n, n, 3), F); N_ = np.zeros((n, n, 3), F); H = np.zeros((n, n), F); O = np.zeros((n, n), F); R = np.zeros((n, n), F)
    g = rng(seed)
    ct = Tile(q * ss, q * ss, 500, 500)
    x, y = ct.grid()
    for j in range(k):
        for i in range(k):
            h, c, lv = carpet_tile(ct, seed * 50 + j * k + i, CARPET_YARNS, CARPET_W)
            # tile edge: a hairline joint where the pile parts slightly
            e = np.minimum(np.minimum(x, 500 - x), np.minimum(y, 500 - y)) + 0.35 * noise(ct, seed + 90 + i, 3, 20, 0.6)
            seam = smooth(2.2, 0.2, e)
            h = h * (1 - 0.45 * seam)
            occ = ao(h, ct, 4.5, dirs=8, steps=4)
            nn = normal(h, ct, 0.62)
            # cavity: yarn deep between the loops is dark
            c = c * (0.34 + 0.66 * np.clip((h - 0.9) / 2.3, 0, 1) ** 0.8)[..., None] * (1 - 0.3 * seam)[..., None]
            c = c * (math.exp(g.normal(0, 0.022)))
            # pile lean: tiles catch the light differently depending on how they were laid
            lean = 0.055 + g.normal(0, 0.012)
            nn[..., 1] += lean
            if (i + j) % 2:
                h, occ, lv = np.rot90(h), np.rot90(occ), np.rot90(lv)
                c = np.rot90(c)
                nn = np.rot90(nn)
                nn = np.stack([nn[..., 1], -nn[..., 0], nn[..., 2]], -1)
            ys, xs = slice(j * q, (j + 1) * q), slice(i * q, (i + 1) * q)
            A[ys, xs] = down(c, ss); N_[ys, xs] = down(nn, ss); H[ys, xs] = down(h, ss); O[ys, xs] = down(occ, ss)
            R[ys, xs] = down(0.95 - 0.07 * lv, ss)
    # traffic: very soft tonal drift
    A = A * (1 + 0.035 * noise(t, seed + 5, 150, 900, 1.0))[..., None]
    return dict(tile=t, albedo=np.clip(A, 0, 1), normal=N_, rough=R, ao=O, height=H)


# ───────────────────────────── woven upholstery ─────────────────────────────

def fabric(n: int = 1024, ss: int = 4, seed: int = 201):
    """
    Plain-weave wool upholstery, 1.9 mm yarns (2-ply, slubby, slightly felted). Near-white: tinted at runtime.
    Every yarn wanders and swells; warp and weft differ a little in tone, which is what makes real cloth lively.
    """
    m = 300.0
    t = Tile(n, n, m, m)
    T = t.scaled(ss)
    N = 158                                               # yarns per tile each way (even)
    p = m / N
    x, y = T.grid()
    g = rng(seed)
    wob1, wob2 = noise(T, seed, 6, 80, 0.9, 1.0), noise(T, seed + 1, 6, 80, 0.9, 1.0)
    X, Y = x + 0.17 * wob1, y + 0.17 * wob2
    iu, iv = np.floor(X / p).astype(int) % N, np.floor(Y / p).astype(int) % N
    fu, fv = (X / p) % 1 - 0.5, (Y / p) % 1 - 0.5
    # slubs: thickness varies along each yarn
    yn = Tile(T.w, N, m, m); sl_w = noise(yn, seed + 2, 5, 60, 0.6)     # [weft yarn, x]
    sl_a = noise(Tile(N, T.h, m, m), seed + 3, 5, 60, 0.6)               # [y, warp yarn]
    cols, rows_ = np.arange(T.w)[None, :], np.arange(T.h)[:, None]
    rw = 0.56 + 0.055 * sl_w[iv, np.broadcast_to(cols, iv.shape)]        # weft radius in pitches
    ra = 0.55 + 0.055 * sl_a[np.broadcast_to(rows_, iu.shape), iu]
    par = np.where((iu + iv) % 2 == 0, 1.0, -1.0)                       # +1: warp on top at this crossing
    zwarp = par * np.cos(fv * math.pi) * 0.42
    zweft = -par * np.cos(fu * math.pi) * 0.42
    hwarp = zwarp + np.sqrt(np.clip(ra ** 2 - fu ** 2, 0, None)) * 1.15 - 9 * (np.abs(fu) > ra)
    hweft = zweft + np.sqrt(np.clip(rw ** 2 - fv ** 2, 0, None)) * 1.15 - 9 * (np.abs(fv) > rw)
    top = hwarp > hweft
    h = np.maximum(hwarp, hweft)
    # ply twist
    tw = np.where(top, np.sin((Y / p * 1.9 + fu * 1.5 + iu * 0.37) * TAU), np.sin((X / p * 1.9 + fv * 1.5 + iv * 0.61) * TAU))
    fib = np.where(top, noise(T, seed + 4, 0.18, 0.9, 0.3, 5, 1.1), noise(T, seed + 5, 0.18, 0.9, 0.3, 5, 0.45))
    h = np.maximum(h, -0.35) * p * 0.62 + 0.045 * tw * p * 0.5 + 0.045 * fib
    # stray fibres
    fz, _ = strokes(T, fibre_lines(T, 5200, (1.5, 7), 0.28, seed + 6, seg=6), rad=0.045, val=g.uniform(0.3, 1, 5200), profile="mask")
    h = h + 0.10 * fz
    tone_a, tone_w = g.normal(0, 0.055, N), g.normal(0, 0.055, N)
    mel_a, mel_w = noise(Tile(N, T.h, m, m), seed + 7, 2, 30, 0.5), noise(yn, seed + 8, 2, 30, 0.5)
    tone = np.where(top, 0.02 + tone_a[iu] + 0.05 * mel_a[np.broadcast_to(rows_, iu.shape), iu], -0.03 + tone_w[iv] + 0.05 * mel_w[iv, np.broadcast_to(cols, iv.shape)])
    cav = np.clip((h + 0.35) / (p * 0.72), 0, 1)
    v = (0.90 * (0.42 + 0.58 * cav ** 0.8)) * (1 + tone + 0.035 * fib + 0.02 * tw) + 0.10 * fz
    O = ao(h.astype(F), T, 1.6, 1.0, 8, 4)
    c = np.repeat(np.clip(v, 0, 1)[..., None], 3, -1).astype(F)
    rough = 0.93 - 0.04 * cav
    return dict(tile=t, albedo=down(c, ss), normal=down(normal(h.astype(F), T, 0.7), ss), rough=down(rough.astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss))


def boucle(n: int = 1024, ss: int = 2, seed: int = 211):
    """Bouclé: thousands of tangled looped-yarn curls, 5..9 mm across, over a dark ground weave."""
    m = 300.0
    t = Tile(n, n, m, m); T = t.scaled(ss)
    g = rng(seed)
    lines, zs, rad = [], [], []
    # long yarns that wander and curl back on themselves; the curls never quite close
    for layer, (d, zb) in enumerate(((7.0, 0.0), (6.2, 1.1), (6.0, 2.2))):
        pts = poisson(T, d, seed + layer, 0)
        for p in pts:
            k = 22
            st = g.uniform(0.75, 1.05)
            bend = g.choice([-1, 1]) * g.uniform(0.10, 0.62) + 0.34 * np.sin(np.linspace(0, g.uniform(4, 9), k) + g.uniform(0, 6))
            th = g.uniform(0, TAU) + np.cumsum(bend)
            q = np.stack([np.cumsum(np.cos(th)), np.cumsum(np.sin(th))], -1) * st
            q = q - q.mean(0) + p
            z = zb + g.normal(0, 0.3) + 0.95 * np.sin(np.linspace(0, g.uniform(3, 8), k) + g.uniform(0, 6))
            lines.append(q); zs.append(z); rad.append(g.uniform(0.62, 1.05))
    h, tag = strokes(T, lines, np.array(rad), z=zs)
    h = np.maximum(h, -2.2)
    k = len(lines)
    x, y = T.grid()
    ph = (tag * 2.399) % TAU
    fuzz = noise(T, seed + 7, 0.3, 1.5, 0.35)
    tw = np.sin((x * np.cos(ph) + y * np.sin(ph)) * TAU / 1.1 + ph * 3)
    h = h + 0.09 * tw + 0.10 * fuzz
    tone = g.normal(0, 0.05, k)[np.maximum(tag, 0)]
    cav = np.clip((h + 1.6) / 5.6, 0, 1)
    hair, _ = strokes(T, fibre_lines(T, 9000, (2, 9), 0.35, seed + 8, seg=6), rad=0.08, val=g.uniform(0.3, 0.9, 9000), profile="mask")
    v = 0.93 * (0.56 + 0.44 * cav ** 0.7) * (1 + tone + 0.05 * tw + 0.07 * fuzz) + 0.09 * hair
    O = ao(h.astype(F), T, 5.0, 0.8, 10, 5)
    c = np.repeat(np.clip(v, 0, 1)[..., None], 3, -1).astype(F)
    return dict(tile=t, albedo=down(c, ss), normal=down(normal(h.astype(F), T, 0.5), ss), rough=np.full(t.shape, 0.95, F), ao=down(O, ss), height=down(h.astype(F), ss))


def velvet(n: int = 512, ss: int = 2, seed: int = 221):
    """Short cut pile: fine tooth, broad crushed areas where the pile leans another way (sheen does the rest)."""
    t = Tile(n, n, 500, 500); T = t.scaled(ss)
    fine = noise(T, seed, 0.9, 3.0, 0.2, 1.6, math.pi / 2)
    lx = noise(T, seed + 1, 25, 260, 1.4, 1.5, 0.8)
    ly = noise(T, seed + 2, 25, 260, 1.4, 1.5, 0.8)
    crease = np.exp(-np.abs(noise(T, seed + 3, 60, 400, 1.5)) / 0.05) * smooth(-0.3, 1.4, noise(T, seed + 4, 80, 400, 1.3))
    nn = normal(0.05 * fine, T, 1.0)
    nn[..., 0] += 0.026 * lx; nn[..., 1] += 0.026 * ly - 0.05
    nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
    v = 0.90 * (1 + 0.035 * fine + 0.05 * ly - 0.10 * crease)
    c = np.repeat(np.clip(v, 0, 1)[..., None], 3, -1).astype(F)
    return dict(tile=t, albedo=down(c, ss), normal=down(nn, ss), rough=down(np.clip(0.80 + 0.05 * lx + 0.03 * fine, 0, 1).astype(F), ss), ao=np.ones(t.shape, F), height=down(fine, ss))


def felt(n: int = 512, ss: int = 3, seed: int = 226):
    """Pressed PET acoustic felt: matted fibres, melange of light and dark strands."""
    m = 300.0
    t = Tile(n, n, m, m); T = t.scaled(ss)
    g = rng(seed)
    k = 26000
    L = fibre_lines(T, k, (4, 16), 0.22, seed, seg=6)
    zz = [np.full(7, z) for z in rng(seed + 40).uniform(0, 1.0, k)]
    h, tag = strokes(T, L, 0.16, z=zz)
    h = np.maximum(h, 0)
    tone = g.normal(0, 0.10, k) + np.where(g.random(k) < 0.08, -0.32, 0)
    v = 0.86 * (1 + tone[np.maximum(tag, 0)]) * (0.72 + 0.28 * np.clip(h, 0, 1))
    clump = noise(T, seed + 2, 6, 60, 0.9)
    v = v * (1 + 0.03 * clump)
    H = 0.35 * h + 0.10 * clump
    c = np.repeat(np.clip(v, 0, 1)[..., None], 3, -1).astype(F)
    return dict(tile=t, albedo=down(c, ss), normal=down(normal(H.astype(F), T, 0.55), ss), rough=np.full(t.shape, 0.96, F), ao=down(ao(H.astype(F), T, 1.4, 1, 8, 4), ss), height=down(H.astype(F), ss))


def leather(n: int = 1024, ss: int = 2, seed: int = 231):
    """Full-grain leather: irregular pebble cells of 1..2.6 mm split by fine creases, stretch wrinkles, waxed high spots."""
    t = Tile(n, n, 400, 400); T = t.scaled(ss)
    g = rng(seed)
    wx, wy = noise(T, seed, 6, 70, 1.1), noise(T, seed + 1, 6, 70, 1.1)
    size = 1 + 0.0
    d1, i1 = voronoi(T, poisson(T, 1.75, seed + 2, 0), 2)
    d2, _ = voronoi(T, poisson(T, 4.6, seed + 3, 0), 2)
    f1 = warp(d1[..., 1] - d1[..., 0], wx * 1.8, wy * 1.8)
    f2 = warp(d2[..., 1] - d2[..., 0], wx * 3.0, wy * 3.0)
    pebble = 1 - np.exp(-(np.clip(f1, 0, None) / 0.42) ** 1.4)
    plate = 1 - np.exp(-(np.clip(f2, 0, None) / 0.55) ** 1.3)
    reg = smooth(-0.9, 1.1, noise(T, seed + 4, 25, 220, 1.3))              # tighter grain here, smoother there
    wr = np.abs(warp(noise(T, seed + 5, 14, 110, 1.4, 2.2, 0.7), wx * 5, wy * 5))
    wrinkle = np.exp(-wr / 0.05) * smooth(0.2, 1.5, noise(T, seed + 6, 50, 260, 1.2))
    micro = noise(T, seed + 7, 0.4, 1.3, 0.3)
    h = 0.085 * pebble * (0.45 + 0.55 * reg) + 0.07 * plate - 0.15 * wrinkle + 0.006 * micro + 0.35 * noise(T, seed + 8, 30, 220, 1.7)
    g_ = (1 - pebble) * (0.45 + 0.55 * reg) * 0.7 + (1 - plate) * 0.6
    groove = np.clip(g_ + 0.8 * wrinkle, 0, 1)
    pull = noise(T, seed + 9, 30, 350, 1.3)
    v = 0.90 * (1 - 0.30 * groove) * (1 + 0.024 * pull + 0.015 * micro)
    c = np.repeat(np.clip(v, 0, 1)[..., None], 3, -1).astype(F)
    rough = 0.43 + 0.17 * groove + 0.03 * pull + 0.02 * micro
    return dict(tile=t, albedo=down(c, ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.2, 0.9).astype(F), ss), ao=down(ao(h.astype(F), T, 1.6, 1.5, 8, 4), ss), height=down(h.astype(F), ss))


def mesh(n: int = 512, ss: int = 4, seed: int = 236):
    """Chair mesh: elastic knit with oval openings on a 3.2 mm pitch. alpha = yarn."""
    p = 3.2
    k, rows = 16, 32
    mw, mh = k * p, rows * p * math.sqrt(3) / 2 / 2 * 1.0
    q = mh / rows
    t = Tile(n, n, mw, mh); T = t.scaled(ss)
    x, y = T.grid()
    d = np.full(T.shape, 1e9, F)
    for j in (-1, 0, 1):
        r = np.floor(y / (2 * q)) + j
        cy = (r + 0.5) * 2 * q
        off = np.where(r % 2 == 0, 0.0, 0.5) * p
        cx = (np.round((x - off) / p - 0.5) + 0.5) * p + off
        d = np.minimum(d, np.sqrt(((x - cx) / 0.98) ** 2 + ((y - cy) / 0.86) ** 2))
    e = d - 1.0
    a = smooth(-0.05, 0.12, e)
    tw = np.sin((x + y * 0.7) * TAU / 0.8) * 0.5 + 0.5 * noise(T, seed, 0.3, 1.2, 0.3)
    h = 0.55 * np.sin(np.clip(e / 0.75, 0, 1) * math.pi * 0.5) + 0.05 * tw
    v = (0.6 + 0.4 * smooth(0, 0.35, e)) * (1 + 0.06 * tw)
    c = np.repeat(np.clip(v * 0.93, 0, 1)[..., None], 3, -1).astype(F)
    return dict(tile=t, albedo=down(c, ss), normal=down(normal(h.astype(F), T, 0.6), ss), rough=np.full(t.shape, 0.7, F), ao=down(np.clip(0.6 + 0.4 * smooth(0, 0.4, e), 0, 1), ss), height=down(h.astype(F), ss), alpha=down(a, ss))


# ───────────────────────────── paper products and cork ─────────────────────────────

def cardboard(n: int = 1024, ss: int = 2, seed: int = 241):
    """Kraft liner on corrugated board, 0.6 m: long pale and dark fibres, flutes ghosting through, handling dents."""
    t = Tile(n, n, 600, 600); T = t.scaled(ss)
    x, y = T.grid()
    g = rng(seed)
    f1, _ = strokes(T, fibre_lines(T, 15000, (1.5, 8), 0.14, seed, angle=0.0, spread=0.7, seg=5), rad=0.22, val=g.uniform(0.2, 1, 15000), profile="mask")
    f2, _ = strokes(T, fibre_lines(T, 9000, (1.0, 6), 0.16, seed + 1, angle=0.0, spread=0.9, seg=5), rad=0.2, val=g.uniform(0.2, 1, 9000), profile="mask")
    cloud = noise(T, seed + 2, 4, 60, 0.8, 1.6)
    big = noise(T, seed + 3, 60, 600, 1.4)
    grain = noise(T, seed + 4, 0.7, 3.0, 0.3, 2.0)
    P = 600.0 / 80                                        # 7.5 mm flute pitch
    ph = (y + 0.25 * noise(T, seed + 5, 60, 400, 1.2)) / P * TAU
    fl = np.sin(ph)
    c = ramp(np.clip(0.5 + 0.085 * cloud + 0.06 * big + 0.05 * grain, 0, 1), [(0, "#94704a"), (0.5, "#ae8860"), (1, "#c4a079")])
    c = c * (1 + 0.018 * fl)[..., None]
    c = mix(c, hexc("#d6b891"), 0.34 * f1)
    c = mix(c, hexc("#6d4f32"), 0.36 * f2)
    k = 300
    sp = discs(T, np.stack([g.uniform(0, 600, k), g.uniform(0, 600, k)], -1), g.uniform(0.25, 0.9, k), None, 0, 1.0, "max", 0.6)
    c = mix(c, hexc("#4b3522"), 0.6 * sp)
    scuff = smooth(1.1, 2.6, noise(T, seed + 6, 4, 60, 0.9, 5, 0.3)) * smooth(-0.2, 1.4, noise(T, seed + 7, 80, 500, 1.2))
    c = mix(c, hexc("#caa983"), 0.35 * scuff)
    # soft dents and creases
    cr, _ = strokes(T, fibre_lines(T, 9, (60, 260), 0.05, seed + 8, seg=8), rad=1.6, val=g.uniform(0.3, 1, 9), profile="soft")
    dent = noise(T, seed + 9, 30, 260, 1.6)
    c = c * (1 - 0.10 * cr)[..., None]
    h = 0.055 * fl + 0.02 * grain + 0.02 * f1 + 0.25 * dent - 0.35 * cr
    rough = 0.80 + 0.03 * grain - 0.06 * f1 + 0.04 * scuff - 0.05 * smooth(0.2, 1, fl)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.5, 1).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


def corrugated(n: int = 512, ss: int = 3, seed: int = 246):
    """Cut edge of double-wall board: liners and sine flutes in 5 mm layers, u along the edge. Tile = 80 x 80 mm."""
    t = Tile(n, n, 80, 80); T = t.scaled(ss)
    x, y = T.grid()
    L = 5.0
    iy = np.floor(y / L).astype(int)
    fy = y % L
    g = rng(seed)
    liner = np.minimum(fy, L - fy)
    lin = smooth(0.42, 0.28, liner)
    ph = g.uniform(0, TAU, 16)[iy]
    P = 8.0
    c0 = L / 2 + (L / 2 - 0.45) * np.sin(x / P * TAU + ph)
    sl = np.cos(x / P * TAU + ph) * (L / 2 - 0.45) * TAU / P
    d = np.abs(fy - c0) / np.sqrt(1 + sl ** 2)
    med = smooth(0.30, 0.18, d + 0.03 * noise(T, seed, 0.4, 3, 0.5))
    paper = np.maximum(lin, med)
    fib = noise(T, seed + 1, 0.3, 1.5, 0.3)
    c = mix(np.ones(T.shape + (3,), F) * hexc("#3a2614"), hexc("#b18b62") * (1 + 0.08 * fib)[..., None], paper)
    depth = np.clip(1 - np.minimum(liner / 2.5, d / 2.0), 0, 1)
    c = c * (0.55 + 0.45 * np.maximum(paper, depth))[..., None]
    h = 1.4 * paper + 0.05 * fib
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(blur(h.astype(F), T, 0.1), T, 0.45), ss), rough=np.full(t.shape, 0.92, F), ao=down(np.clip(0.35 + 0.65 * paper, 0, 1), ss), height=down(h.astype(F), ss))


def paper(n: int = 512, ss: int = 2, seed: int = 251):
    """Uncoated office paper: soft formation clouds and tooth (tinted; no colour map needed beyond a cavity tone)."""
    t = Tile(n, n, 300, 300); T = t.scaled(ss)
    tooth = noise(T, seed, 0.6, 2.6, 0.4)
    form = noise(T, seed + 1, 5, 60, 0.9)
    wave = noise(T, seed + 2, 60, 300, 1.7)
    h = 0.012 * tooth + 0.12 * wave
    v = 0.965 + 0.010 * form + 0.008 * tooth
    c = np.repeat(np.clip(v, 0, 1)[..., None], 3, -1).astype(F)
    return dict(tile=t, albedo=down(c, ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down((0.82 + 0.015 * form).astype(F), ss), ao=np.ones(t.shape, F), height=down(h.astype(F), ss))


def cork(n: int = 1024, ss: int = 2, seed: int = 256):
    """Agglomerated cork board, 0.5 m: pressed granules of 1..7 mm, each its own tone, dark seams, pin holes."""
    t = Tile(n, n, 500, 500); T = t.scaled(ss)
    g = rng(seed)
    wx, wy = noise(T, seed + 1, 1.2, 9, 0.7), noise(T, seed + 2, 1.2, 9, 0.7)
    pal = np.stack([hexc(q) for q in ("#c29a68", "#b0855a", "#a4774b", "#cfa979", "#8c623c", "#d8b588")])
    c = np.zeros(T.shape + (3,), F); h = np.zeros(T.shape, F); seam = np.ones(T.shape, F)
    for s, (dist, frac) in enumerate(((2.3, 1.0), (5.0, 0.55))):
        pts = poisson(T, dist, seed + 10 * s + 3, 0)
        d, i = voronoi(T, pts, 2)
        k = len(pts)
        ii = warp(i[..., 0].astype(F), wx * 1.5, wy * 1.5, order=0).astype(int)
        f = warp(d[..., 1] - d[..., 0], wx * 1.5, wy * 1.5)
        on = (g.random(k) < frac)[ii]
        cid = g.choice(6, k, p=[0.26, 0.24, 0.17, 0.17, 0.06, 0.10])[ii]
        cc = pal[cid] * np.exp(g.normal(0, 0.075, k))[ii][..., None]
        m = smooth(0.05, 0.22, f) if s == 0 else smooth(0.1, 0.35, f) * on
        c = mix(c, cc, m) if s else cc * (0.45 + 0.55 * m)[..., None]
        z = (1 - np.exp(-np.clip(f, 0, None) / 0.5)) * 0.18 + g.normal(0, 0.035, k)[ii]
        h = z if s == 0 else np.where(on, lerp(h, z + 0.07, m), h)
        seam = np.where(on & (f < 0.22), 0.55, seam) if s else 1 - 0.4 * smooth(0.25, 0.0, f)
    cell = noise(T, seed + 30, 0.4, 1.4, 0.2)
    c = c * (seam * (1 + 0.07 * cell))[..., None]
    dark = smooth(2.1, 2.7, noise(T, seed + 31, 1.4, 6, 0.5, 2.0, 0.5))
    c = mix(c, hexc("#4d3018"), 0.7 * dark)
    k = 46
    pins = discs(T, np.stack([g.uniform(0, 500, k), g.uniform(0, 500, k)], -1), 0.75, None, 0, 1.0, "max", 0.4)
    c = mix(c, hexc("#2a1a0d"), 0.85 * pins)
    h = h + 0.02 * cell - 0.12 * dark - 0.7 * pins
    return dict(tile=t, albedo=down(np.clip(c, 0, 1), ss), normal=down(normal(h.astype(F), T, 0.9), ss), rough=down((0.86 + 0.03 * cell).astype(F), ss), ao=down(ao(h.astype(F), T, 1.6, 1, 8, 4), ss), height=down(h.astype(F), ss))


# ───────────────────────────── ground covers ─────────────────────────────

def soil(n: int = 512, ss: int = 3, seed: int = 261):
    """Potting mix, 0.4 m: dark crumbs of every size, bark chips, white perlite."""
    m = 400.0
    t = Tile(n, n, m, m); T = t.scaled(ss)
    g = rng(seed)
    h = 1.6 * noise(T, seed, 8, 120, 1.2) + 0.5 * noise(T, seed + 1, 1.2, 8, 0.6)
    tag = np.zeros(T.shape, np.int32)
    lum_ = np.full(T.shape, 0.5, F)
    for s, (r0, r1, k) in enumerate(((0.5, 1.4, 26000), (1.3, 3.2, 9000), (3.0, 6.5, 1100))):
        p = np.stack([g.uniform(0, m, k), g.uniform(0, m, k)], -1)
        r = g.uniform(r0, r1, k)
        d = discs(T, p, r, r * g.uniform(0.6, 1, k), g.uniform(0, 3, k), r * g.uniform(0.6, 1.1, k), "max", 0.5)
        base = blur(h, T, r1 * 0.8)
        up = base + d * 0.9 - 0.3 * r1 * 0.3
        w = (d > 0) & (up > h)
        lum_ = np.where(w, 0.5 + 0.16 * noise(T, seed + 20 + s, r1, r1 * 6, 0.3), lum_)
        h = np.where(w, up, h)
    chips = fibre_lines(T, 420, (6, 20), 0.05, seed + 9, seg=2)
    hc, tc = strokes(T, chips, g.uniform(0.9, 2.3, 420), z=[np.full(3, 1.6 + g.uniform(0, 1.6)) for _ in range(420)])
    wc = hc > h
    h = np.where(wc, np.minimum(hc, hc * 0 + 2.0 + 0.25 * hc), h)
    crumb = noise(T, seed + 4, 0.7, 3, 0.4)
    c = ramp(np.clip(lum_ + 0.12 * crumb, 0, 1), [(0, "#1d140d"), (0.5, "#36271b"), (1, "#59432f")])
    c = np.where(wc[..., None], hexc("#5f4129") * (1 + 0.25 * noise(T, seed + 5, 0.8, 8, 0.6, 4, 0.4))[..., None], c)
    k = 330
    pr = g.uniform(0.8, 2.2, k)
    per = discs(T, np.stack([g.uniform(0, m, k), g.uniform(0, m, k)], -1), pr, pr * g.uniform(0.7, 1, k), g.uniform(0, 3, k), 1.0, "max", 0.5)
    c = mix(c, hexc("#d9d4c8"), smooth(0.1, 0.5, per) * 0.9)
    h = h + 1.4 * per + 0.12 * crumb
    O = ao(h.astype(F), T, 7, 0.8, 10, 5)
    c = c * (0.35 + 0.65 * O)[..., None]
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 0.5), ss), rough=np.full(t.shape, 0.95, F), ao=down(O, ss), height=down(h.astype(F), ss))


def grass(n: int = 1024, ss: int = 2, seed: int = 266):
    """Dense lawn seen from above, 1 m: individually bent blades over thatch and soil, colour by blade and by height."""
    m = 1000.0
    t = Tile(n, n, m, m); T = t.scaled(ss)
    g = rng(seed)
    k = 62000
    clump = noise(Tile(256, 256, m, m), seed + 1, 30, 300, 1.2)
    lean = noise(Tile(256, 256, m, m), seed + 2, 60, 500, 1.4)
    x0, y0 = g.uniform(0, m, k), g.uniform(0, m, k)
    ci = clump[(y0 / m * 256).astype(int), (x0 / m * 256).astype(int)]
    li = lean[(y0 / m * 256).astype(int), (x0 / m * 256).astype(int)]
    L = np.clip(g.normal(26, 7, k) * (1 + 0.16 * ci), 8, 52)
    a = li * 1.6 + g.normal(0, 1.1, k)
    curl = g.normal(0, 0.18, k)
    base_z = g.uniform(0, 7, k)
    s = np.linspace(0, 1, 6)
    lines, zs = [], []
    for i in range(k):
        th = a[i] + curl[i] * np.arange(6)
        st = L[i] / 5 * np.sin(np.linspace(0.25, 1.5, 6))
        lines.append(np.stack([x0[i] + np.cumsum(np.cos(th) * st), y0[i] + np.cumsum(np.sin(th) * st)], -1))
        zs.append(base_z[i] + L[i] * 0.85 * np.sin(s * g.uniform(1.4, 2.3)))
    h, tag = strokes(T, lines, g.uniform(0.75, 1.55, k), z=zs)
    bg = tag < 0
    tag = np.maximum(tag, 0)
    h = np.maximum(h, -1.0)
    tone = np.clip(0.45 + 0.17 * g.normal(0, 1, k) + 0.09 * ci, 0, 1)[tag]
    c = ramp(tone, [(0, "#33491f"), (0.45, "#547033"), (0.8, "#7c9447"), (1, "#a8a564")])
    dry = (g.random(k) < 0.045)[tag]
    c = np.where(dry[..., None], hexc("#a89a63"), c)
    c = np.where(bg[..., None], hexc("#3a3322"), c)
    d = np.clip((h - 2) / 28, 0, 1)
    c = c * (0.30 + 0.70 * d ** 0.8)[..., None]
    O = ao(h.astype(F), T, 16, 0.5, 8, 5)
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(blur(h.astype(F), T, 0.45), T, 0.30), ss), rough=down((0.72 - 0.12 * d).astype(F), ss), ao=down(O, ss), height=down(h.astype(F), ss))


def leaf(n: int = 512, ss: int = 2, seed: int = 271):
    """
    One leaf blade: u across (0..1), v from stem to tip, 80 x 160 mm. Tinted per plant. Midrib, arched side veins,
    net venation between them, slightly quilted blade.
    """
    t = Tile(n, n * 2, 80, 160); T = t.scaled(ss)
    x, y = T.grid()
    cx = x - 40 + 0.35 * noise(T, seed, 20, 120, 1.4)
    side = np.sign(cx)
    ax = np.abs(cx)
    pitch = 11.5
    s = y - ax * 0.62 - 0.006 * ax ** 2 + np.where(side > 0, 0.45 * pitch, 0) + 0.5 * noise(T, seed + 1, 10, 80, 1.2)
    k = np.round(s / pitch)
    dv = np.abs(s - k * pitch) * 0.84
    mid = np.clip(1 - ax / (1.25 * (1 - 0.6 * y / 160)), 0, 1)
    vein = np.clip(1 - dv / (0.55 * (1 - 0.55 * ax / 40)), 0, 1)
    pts = poisson(T, 3.1, seed + 2, 1)
    d, i = voronoi(T, pts, 2)
    net = smooth(0.32, 0.0, d[..., 1] - d[..., 0])
    quilt = np.cos(np.clip(dv / (pitch * 0.42), 0, 1) * math.pi * 0.5) * -1
    fine = noise(T, seed + 3, 0.5, 2.0, 0.3)
    mott = noise(T, seed + 4, 6, 60, 1.0)
    v = 0.60 * (1 + 0.05 * mott + 0.035 * fine) * (1 - 0.05 * (1 - np.clip(dv / 3, 0, 1)))
    c = np.stack([v * 0.97, v, v * 0.90], -1)
    c = mix(c, np.array([0.98, 1.0, 0.62], F), np.clip(0.62 * mid + 0.34 * vein + 0.07 * net, 0, 1))
    edge = smooth(4.0, 0.5, 40 - ax)
    c = mix(c, np.array([0.86, 0.92, 0.5], F), 0.25 * edge)
    h = 0.55 * np.sqrt(mid) * -1 - 0.14 * vein + 0.30 * np.sin(np.clip(dv / (pitch * 0.42), 0, 1) * math.pi * 0.5) - 0.02 * net + 0.006 * fine
    rough = 0.40 + 0.03 * mott + 0.05 * net + 0.1 * mid
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.2, 0.9).astype(F), ss), ao=down(np.clip(1 - 0.25 * vein - 0.3 * mid * 0, 0, 1).astype(F), ss), height=down(h.astype(F), ss))


# ───────────────────────────── rug designs ─────────────────────────────

def _rug_design(k: int, u, v, asp=1.4):
    """Palette index map (H, W) for design k; u, v in 0..1 over the rug."""
    b = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v))
    o = np.zeros(u.shape, np.int32)
    if k == 0:                                             # modern blocks: overlapping quarter rounds and bars
        gx, gy = np.floor(u * 5).astype(int), np.floor(v * 4).astype(int)
        lx, ly = u * 5 - gx, v * 4 - gy
        hs = (gx * 7 + gy * 13 + gx * gy * 3) % 9
        rot = (gx * 5 + gy * 3 + gx * gy) % 4
        ax = np.where((rot == 0) | (rot == 3), lx, 1 - lx); ay = np.where(rot < 2, ly, 1 - ly)
        r = np.hypot(ax, ay)
        base = np.select([hs < 4, hs < 6, hs < 8], [0, 1, 4], 2)
        second = np.select([hs < 2, hs < 4, hs < 6, hs < 8], [4, 0, 0, 0], 4)
        o = np.where(r < 0.94, base, second)
        o = np.where((r < 0.42) & (hs % 3 == 1), 3, o)
        o = np.where(b < 0.035, 3, np.where(b < 0.05, 0, np.where(b < 0.058, 4, o)))
    elif k == 1:                                           # kilim: stepped diamonds in bands
        nu, nv = 8, 6
        su = np.floor(u * nu * 12) / 12 + 1 / 24
        sv = np.floor(v * nv * 12) / 12 + 1 / 24
        lx, ly = su % 1, sv % 1
        band = np.floor(v * nv).astype(int)
        dd = np.abs(lx - 0.5) + np.abs(ly - 0.5)
        o = np.select([dd < 0.12, dd < 0.22, dd < 0.30, dd < 0.38], [np.where(band % 2 == 1, 1, 2), np.where(band % 2 == 1, 2, 1), 3, 4], 0)
        corner = np.minimum(lx, 1 - lx) + np.minimum(ly, 1 - ly)
        o = np.where(corner < 0.13, 4, o)
        o = np.where(np.abs(ly - 0.5) > 0.46, 2, o)
        zig = np.abs(((u * 40) % 1) - 0.5) * 0.02
        o = np.where(b < 0.035 + zig, 2, np.where(b < 0.06, 3, np.where(b < 0.07, 1, o)))
    elif k == 2:                                           # bordered plain, heathered field (4 blends in later)
        o = np.select([b < 0.028, b < 0.043, b < 0.075, b < 0.083, (b > 0.1) & (b < 0.106)], [1, 2, 0, 3, 4], 5)
    else:                                                  # soft circles on a quiet ground
        cx, cy, rr = [0.3, 0.68, 0.5, 0.2, 0.8, 0.86, 0.47], [0.35, 0.3, 0.7, 0.78, 0.72, 0.16, 0.12], [0.2, 0.13, 0.17, 0.09, 0.11, 0.06, 0.05]
        for j in range(7):
            r = np.hypot((u - cx[j]), (v - cy[j]) / asp * 1.4)
            hit = r < rr[j]
            o = np.where(hit, np.where((o > 0) & hit, 4, j % 3 + 1), o)
        o = np.where(b < 0.022, 1, o)
    return o


def rug(n: int = 2048, ss: int = 1, seed: int = 281):
    """2 x 2 atlas of rug designs, colour only: one texel is roughly one tuft; pile relief is added in the shader."""
    c0 = n // 2
    g = rng(seed)
    pals = [
        ("#dcd2c0", "#3f7f7a", "#c8684a", "#2f3d50", "#b9a888"),
        ("#cdb897", "#9c4634", "#2c3a50", "#dccfb4", "#b07f42"),
        ("#6d7780", "#4c5862", "#cfc7b8", "#3f827c", "#89929a", "#6d7780"),
        ("#d9d1c2", "#c49a66", "#5f8b8a", "#b76451", "#a9a69c"),
    ]
    out = np.zeros((n, n, 3), F)
    for k in range(4):
        t = Tile(c0, c0, 1000, 1000)                       # nominal
        x, y = t.grid()
        jx, jy = noise(t, seed + k, 1.0, 3.0, 0.0), noise(t, seed + 10 + k, 1.0, 3.0, 0.0)
        wob = noise(t, seed + 20 + k, 60, 700, 1.4)
        u, v = (x + 0.9 * jx + 0.9 * wob) / 1000, (y + 0.9 * jy) / 1000
        o = _rug_design(k, np.clip(u, 0, 1), np.clip(v, 0, 1))
        pal = np.stack([hexc(q) for q in pals[k]])
        c = pal[o]
        if k == 2:
            heather = smooth(-0.6, 1.6, noise(t, seed + 30, 120, 900, 1.2) + 0.9 * noise(t, seed + 31, 1.0, 5, 0.1))
            c = np.where((o == 5)[..., None], mix(pal[0], pal[4], heather * 0.8), c)
        abrash = noise(t, seed + 40 + k, 8, 260, 1.0, 40)  # dye lots change from row to row
        tuft = noise(t, seed + 50 + k, 1.0, 2.2, 0.0)
        worn = noise(t, seed + 60 + k, 60, 700, 1.3)
        c = c * (1 + 0.035 * abrash + 0.055 * tuft + 0.03 * worn)[..., None]
        out[(k // 2) * c0:(k // 2 + 1) * c0, (k % 2) * c0:(k % 2 + 1) * c0] = c
    t = Tile(n, n, 2000, 2000)
    z = np.zeros(t.shape, F)
    return dict(tile=t, albedo=np.clip(out, 0, 1), normal=normal(z, t), rough=z + 0.96, ao=z + 1, height=z)
