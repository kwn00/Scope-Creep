"""
Wood: boards are cut out of a simulated log. Growth rings are cylinders around a wandering pith, so flat-sawn
boards show cathedrals, rift/quarter-sawn boards straight grain and ray fleck, without painting any of it.
"""
from __future__ import annotations

from dataclasses import dataclass

from kit import *


@dataclass
class Species:
    light: str              # latewood / ground colour
    dark: str               # earlywood lines
    heart: str              # slow colour drift
    pore: str               # open pores
    ring: float             # mean ring width (mm)
    contrast: float         # ring contrast 0..1
    pore_cover: float       # fraction of earlywood covered by pores
    pore_late: float        # the same in latewood (diffuse-porous species: equal)
    pore_len: float         # stretch of the pores along the grain
    ray: float              # medullary ray visibility
    streak: float           # mineral / colour streaks along the grain
    fibre: float            # fine fibre contrast


OAK = Species("#cdb48f", "#a4845d", "#b9966c", "#6a5036", 2.7, 0.66, 0.33, 0.045, 30, 0.5, 0.6, 0.6)
WALNUT = Species("#7d5c43", "#432c1e", "#5d4130", "#22150d", 3.6, 0.72, 0.16, 0.08, 34, 0.12, 1.5, 0.6)
BIRCH = Species("#e6cfa6", "#d3b382", "#dcbf90", "#b28d5c", 3.8, 0.35, 0.025, 0.025, 20, 0.5, 0.35, 0.35)


def board(t: Tile, sp: Species, seed: int, cut: str | None = None, knots: int = 0, start: float = 0.0):
    """
    One board: u along the grain, v across. Periodic in u except for the taper, which restarts at `start` (put a
    butt joint there; start=None: no taper, fully periodic). Not periodic in v.
    Returns dict(color [h,w,3] linear, height mm, rough, pores).
    """
    g = rng(seed)
    x, y = t.grid()
    y = y - t.mh / 2
    cut = cut or g.choice(["flat", "flat", "rift", "quarter"])
    # distance of the face from the pith and lateral offset of the board's centre
    if cut == "flat":
        d0, c0 = g.uniform(40, 100), g.uniform(-0.42, 0.42) * t.mh
    elif cut == "rift":
        d0, c0 = g.uniform(50, 90), g.choice([-1, 1]) * g.uniform(90, 150)
    else:
        d0, c0 = g.uniform(4, 16), g.choice([-1, 1]) * g.uniform(110, 170)

    # noises on a doubled v range so that they need not wrap across the board
    big = Tile(t.w, t.h * 2, t.mw, t.mh * 2)
    N = lambda s, *a, **k: noise(big, seed * 131 + s, *a, **k)[: t.h]

    def along(s, lo, hi, amp):
        """1D periodic noise along the board."""
        k = np.arange(1, 9)
        ph, a = rng(seed * 77 + s).uniform(0, TAU, 8), rng(seed * 77 + s + 1).normal(0, 1, 8)
        lam = t.mw / k
        a = a * ((lam > lo) & (lam < hi)) / np.sqrt(k)
        f = sum(a[i] * np.sin(TAU * k[i] * x[0] / t.mw + ph[i]) for i in range(8))
        return (f * amp / max(1e-6, np.std(f)))[None, :].astype(F)

    # slow taper (one or two swells per repeat) gives long nested arches; the fast terms only roughen them
    taper = 0.0
    if start is not None:
        s = (x - start) % t.mw
        taper = g.choice([-1, 1]) * g.uniform(10, 22) * (s - t.mw / 2) / 1000
    dep = np.abs(d0 + taper + along(1, (0.45 if start is not None else 0.9) * t.mw, 1e9, (7 if start is not None else 15) if cut == "flat" else 4)) + N(2, 40, 700, 1.7, 12) * 1.3
    lat = y - c0 + along(3, 0.3 * t.mw, 1e9, 7) + N(4, 50, 900, 1.8, 14) * 1.3
    # knots pull the grain around them
    kn = np.zeros(t.shape, F)
    for _ in range(knots):
        kx, ky, kr = g.uniform(0, t.mw), g.uniform(-0.3, 0.3) * t.mh, g.uniform(4, 9)
        ddx = (x - kx + t.mw / 2) % t.mw - t.mw / 2
        rr = np.sqrt((ddx / 2.1) ** 2 + (y - ky) ** 2)
        lat = lat + np.sign(y - ky + 0.01) * kr * 2.0 * np.exp(-(rr / (kr * 2.6)) ** 2)
        dep = dep + kr * 1.6 * np.exp(-(rr / (kr * 2.2)) ** 2)
        kn = np.maximum(kn, smooth(kr * 1.15, kr * 0.75, np.sqrt((ddx / 1.25) ** 2 + (y - ky) ** 2) + N(9, 3, 30, 1) * 0.6))
    r = np.sqrt(dep ** 2 + lat ** 2) + N(5, 2.5, 60, 1.2, 22) * 0.3

    # ring widths vary from year to year
    years = np.arange(0, 420)
    wd = sp.ring * np.exp(rng(seed + 5).normal(0, 0.28, years.size) + 0.25 * np.sin(years / rng(seed + 6).uniform(5, 9)))
    edges = np.concatenate([[0], np.cumsum(wd)])
    idx = np.clip(np.searchsorted(edges, r.ravel()) - 1, 0, years.size - 1).reshape(r.shape)
    p = ((r - edges[idx]) / wd[idx]).astype(F)                       # 0 = start of the season
    tone = rng(seed + 7).normal(0, 1, years.size).astype(F)[idx]      # each year has its own depth
    slope = np.abs(dep) / np.maximum(1, np.abs(r))                    # 1 = face tangential to the rings (wide bands)

    # earlywood: sharp start, soft fade into latewood
    early = smooth(-0.02, 0.05, p) * (1 - smooth(0.18, 0.62, p))
    late = smooth(0.72, 0.985, p) * (1 - smooth(0.985, 1.0, p))
    ringv = np.clip(early * (0.85 + 0.22 * tone) + late * 0.35, 0, 1.3)

    # pores: elongated vessels, dense in earlywood
    fine = N(20, 0.35, 1.5, 0.15, sp.pore_len)
    fine2 = N(21, 0.5, 2.6, 0.2, sp.pore_len * 1.5)
    cov = sp.pore_late + (sp.pore_cover - sp.pore_late) * np.clip(early * 1.15, 0, 1)
    from scipy.special import ndtri
    thr = ndtri(1 - np.clip(cov, 1e-4, 0.95)).astype(F)
    pores = np.clip(np.maximum(smooth(-0.25, 0.75, fine - thr), 0.8 * smooth(-0.2, 0.7, fine2 - thr - 0.55)), 0, 1)

    # colour
    fib = N(30, 0.4, 5, 0.6, 40)
    drift = N(31, 40, 900, 1.4, 4)
    strk = N(32, 3, 60, 1.0, 45)
    col = mix(hexc(sp.light), hexc(sp.dark), np.clip(ringv * sp.contrast, 0, 1))
    col = mix(col, hexc(sp.heart), np.clip(0.28 + 0.2 * drift + sp.streak * 0.22 * strk, 0, 0.85))
    col = col * (1 + sp.fibre * 0.055 * fib + 0.02 * N(33, 0.4, 1.2, 0, 8))[..., None]
    # medullary rays: short lighter dashes on flat cuts, broad silvery fleck on quarter cuts
    if cut == "quarter":
        fl = N(40, 1.6, 9, 0.5, 3.2, angle=g.uniform(-0.25, 0.25))
        flk = smooth(1.05, 1.9, fl) * sp.ray
        col = mix(col, hexc(sp.light) * 1.12, 0.65 * flk)
    else:
        fl = N(41, 0.5, 1.6, 0.2, 11)
        flk = smooth(1.5, 2.4, fl) * sp.ray * 0.8
        col = mix(col, hexc(sp.dark) * 0.8, 0.45 * flk)
    col = mix(col, hexc(sp.pore), 0.72 * pores)
    if knots:
        ring_k = 0.5 + 0.5 * np.sin(np.sqrt(np.maximum(0, kn)) * 22)
        col = mix(col, hexc(sp.pore) * (0.75 + 0.5 * ring_k)[..., None], kn * 0.85)

    h = -0.055 * pores - 0.012 * early + 0.006 * fib + 0.01 * late
    rough = 0.0 + 0.22 * pores + 0.05 * early - 0.03 * flk + 0.012 * fib
    return dict(color=np.clip(col, 0, 1), height=h.astype(F), rough=rough.astype(F), pores=pores, early=early, cut=cut)


def floor(n: int = 2048, ss: int = 2, seed: int = 11):
    """
    Engineered oak floor: 8 board rows of 150 mm, 2.4 m along the grain, lacquered satin, micro-bevelled long
    edges and staggered butt joints. The runtime shuffles row pieces, so a floor never repeats.
    """
    t = Tile(n, n, 2400, 1200)
    T = t.scaled(ss)
    rows, bw = 8, 150.0
    bt = Tile(T.w, T.h // rows, T.mw, bw)
    g = rng(seed)
    cuts = ["flat", "rift", "flat", "quarter", "flat", "rift", "flat", "flat"]
    # butt joints per row: one long board or two (min 700 mm). Every row starts with one, so that the runtime
    # can continue a row with any other
    joints = [[0], [0, 1100], [0, 1650], [0, 800], [0], [0, 1300], [0, 950], [0, 1500]]
    C, H, R, E = [], [], [], []
    x, y = bt.grid()
    for r in range(rows):
        js = joints[r]
        parts = [board(bt, OAK, seed * 100 + r * 10 + k, cuts[r] if k == 0 else None, knots=1 if (r, k) in ((2, 0), (5, 1)) else 0, start=js[k]) for k in range(len(js))]
        # which board each column belongs to
        col = np.zeros(bt.shape + (3,), F)
        h = np.zeros(bt.shape, F)
        ro = np.zeros(bt.shape, F)
        dj = np.full(bt.shape, 1e9, F)
        for k, j in enumerate(js):
            nxt = js[(k + 1) % len(js)]
            span = (nxt - j) % T.mw or T.mw
            m = ((x - j) % T.mw) < span
            tint = np.exp(g.normal(0, 0.075)) * np.array([1 + g.normal(0, 0.014), 1, 1 + g.normal(0, 0.035)], F)
            p = parts[k]
            col[m] = (p["color"] * tint)[m]
            h[m] = p["height"][m]
            ro[m] = p["rough"][m] + g.normal(0, 0.018)
            d = np.abs((x - j + T.mw / 2) % T.mw - T.mw / 2)
            dj = np.minimum(dj, d)
        de = np.minimum(y, bw - y)
        # long edges: 0.9 mm bevel + 0.25 mm gap; butt joints tighter
        bev = 0.32 * smooth(1.5, 0.25, de) + 0.9 * smooth(0.45, 0.15, de)
        bevj = 0.2 * smooth(1.4, 0.4, dj) + 0.8 * smooth(0.75, 0.3, dj)
        gap = np.maximum(smooth(0.6, 0.2, de), smooth(0.95, 0.45, dj) * 0.9)
        grime = np.maximum(np.exp(-de / 1.6) * 0.35, np.exp(-dj / 1.8) * 0.25)
        col = mix(col, hexc("#3a2a1b"), np.clip(gap * 0.92 + grime * 0.5, 0, 1))
        C.append(col); H.append(h - np.maximum(bev, bevj)); R.append(ro); E.append(np.maximum(gap, grime))
    C, H, R, E = (np.concatenate(a, 0) for a in (C, H, R, E))
    # lacquer: satin sheen, dulled traffic haze, faint smears, a few hairline scratches
    haze = noise(T, seed + 1, 60, 900, 1.3)
    smear = noise(T, seed + 2, 8, 120, 1.0, 5, 0.5)
    scr, _ = strokes(T, fibre_lines(T, 420, (15, 120), 0.05, seed + 3, seg=5), rad=0.45, val=rng(seed + 4).uniform(0.15, 0.7, 420), profile="mask", mode="max")
    rough = 0.335 + R + 0.028 * haze + 0.018 * smear + 0.12 * scr + 0.35 * E
    C = C * (1 - 0.02 * np.clip(haze, 0, 2))[..., None]
    H = H - 0.02 * scr
    N_ = normal(H, T, 1.0)
    O = ao(H, T, 3.0, dirs=8, steps=4)
    return dict(tile=t, albedo=down(C, ss), normal=down(N_, ss), rough=down(np.clip(rough, 0.2, 0.95), ss), ao=down(O, ss), height=down(H, ss))


def veneer(sp: Species, n: int, ss: int, seed: int, cuts, leaves: int = 4):
    """
    Furniture veneer, 1.2 x 1.2 m, u along the grain: sliced leaves laid side by side with hairline joints,
    satin lacquer. Periodic both ways.
    """
    t = Tile(n, n, 1200, 1200); T = t.scaled(ss)
    lw = 1200 / leaves
    lt = Tile(T.w, T.h // leaves, 1200, lw)
    g = rng(seed)
    C, H, R = [], [], []
    x, y = lt.grid()
    for k in range(leaves):
        b = board(lt, sp, seed * 100 + k, cuts[k % len(cuts)], start=None)
        tint = np.exp(g.normal(0, 0.035)) * np.array([1 + g.normal(0, 0.008), 1, 1 + g.normal(0, 0.015)], F)
        e = np.minimum(y, lw - y)
        j = smooth(0.45, 0.1, e)
        C.append(mix(b["color"] * tint, hexc(sp.dark) * 0.7, 0.5 * j)); H.append(b["height"] * 0.75 - 0.03 * j); R.append(b["rough"] * 0.8)
    C, H, R = (np.concatenate(a, 0) for a in (C, H, R))
    haze = noise(T, seed + 1, 40, 600, 1.3)
    wipe = noise(T, seed + 2, 6, 90, 1.0, 5, 0.2)
    rough = 0.36 + R + 0.022 * haze + 0.014 * wipe
    return dict(tile=t, albedo=down(np.clip(C, 0, 1), ss), normal=down(normal(H, T, 1.0), ss), rough=down(np.clip(rough, 0.2, 0.9), ss), ao=np.ones(t.shape, F), height=down(H, ss))


def oak(n: int = 1024, ss: int = 2, seed: int = 301):
    return veneer(OAK, n, ss, seed, ["rift", "flat", "quarter", "rift"])


def walnut(n: int = 1024, ss: int = 2, seed: int = 311):
    return veneer(WALNUT, n, ss, seed, ["flat", "rift", "rift", "flat"])


def birch(n: int = 1024, ss: int = 2, seed: int = 321):
    return veneer(BIRCH, n, ss, seed, ["flat", "flat", "rift", "flat"])


def ply(n: int = 512, ss: int = 3, seed: int = 331):
    """Birch plywood edge, 0.3 m: 1.4 mm plies, every other one end grain (darker, open), hairline glue, core voids."""
    m = 300.0
    k = 214                                                # plies per tile (even)
    t = Tile(n, n, m, m); T = t.scaled(ss)
    x, y = T.grid()
    p = m / k
    yy = y + 0.10 * noise(T, seed, 60, 300, 1.4, 6)
    i = np.floor(yy / p).astype(int) % k
    f = (yy / p) % 1
    g = rng(seed)
    end = (i % 2 == 1).astype(F)
    tone = g.normal(0, 0.05, k)[i]
    long_ = noise(T, seed + 1, 0.25, 2.5, 0.4, 30)
    endg = noise(T, seed + 2, 0.25, 0.9, 0.1)
    c = mix(np.ones(T.shape + (3,), F) * hexc("#dcc095"), hexc("#a87f52"), end)
    c = c * (1 + tone + np.where(end > 0, 0.11 * endg, 0.06 * long_))[..., None]
    glue = smooth(0.12, 0.02, np.minimum(f, 1 - f))
    c = mix(c, hexc("#5e4127"), 0.55 * glue)
    v = 42
    vx, vi = g.uniform(0, m, v), g.integers(0, k // 2, v) * 2 + 1
    void = discs(T, np.stack([vx, (vi + 0.5) * p], -1), g.uniform(1.0, 5, v), p * 0.42, 0, 1.0, "max", 0.4)
    c = mix(c, hexc("#2b1c10"), 0.9 * smooth(0.2, 0.6, void))
    h = 0.02 * np.where(end > 0, endg, long_ * 0.4) - 0.04 * glue - 0.5 * void - 0.015 * end
    rough = 0.52 + 0.14 * end + 0.1 * void
    return dict(tile=t, albedo=down(np.clip(c, 0, 1).astype(F), ss), normal=down(normal(h.astype(F), T, 1.0), ss), rough=down(rough.astype(F), ss), ao=down(np.clip(1 - 0.6 * void, 0, 1), ss), height=down(h.astype(F), ss))


def parquet(n: int = 2048, ss: int = 2, seed: int = 341):
    """Oak herringbone blocks, 540 x 90 mm, 4 x 12 of them, grain along u, fine bevels, oiled. The runtime lays the pattern."""
    cols, rows, L, W = 4, 12, 540.0, 90.0
    t = Tile(n, n // 2, cols * L, rows * W); T = t.scaled(ss)
    bh = T.h / rows
    g = rng(seed)
    C = np.zeros(T.shape + (3,), F); H = np.zeros(T.shape, F); R = np.zeros(T.shape, F)
    ys = np.round(np.arange(rows + 1) * bh).astype(int)
    bw = T.w // cols
    cuts = ["flat", "rift", "quarter", "flat", "flat", "rift"]
    for r in range(rows):
        hh = ys[r + 1] - ys[r]
        # two boards per row, two blocks sawn out of each
        bt = Tile(bw * 4, hh, L * 4, W)
        pair = [board(bt, OAK, seed * 100 + r * 2 + i, cuts[(r * 2 + i) % 6], knots=1 if (r, i) in ((2, 1), (7, 0)) else 0, start=0.0) for i in range(2)]
        for c in range(cols):
            q = pair[c // 2]
            w0 = (c % 2) * 2 * bw + bw // 2
            b = {f: q[f][:, w0:w0 + bw] for f in ("color", "height", "rough")}
            tint = np.exp(g.normal(0, 0.10)) * np.array([1 + g.normal(0.012, 0.010), 1, 1 + g.normal(-0.03, 0.03)], F)
            sl = (slice(ys[r], ys[r + 1]), slice(c * bw, (c + 1) * bw))
            C[sl] = b["color"] * tint; H[sl] = b["height"]; R[sl] = b["rough"] + g.normal(0, 0.02)
    x, y = T.grid()
    fx, fy = x % L, y % W
    e = np.minimum(np.minimum(fx, L - fx), np.minimum(fy, W - fy)) + 0.05 * noise(T, seed + 9, 4, 60, 1.0)
    gap = smooth(0.62, 0.25, e)
    bev = smooth(1.7, 0.3, e)
    grime = np.exp(-e / 1.8) * 0.4
    C = mix(C, hexc("#33231a"), np.clip(0.9 * gap + 0.45 * grime, 0, 1))
    haze = noise(T, seed + 1, 40, 600, 1.3)
    scr, _ = strokes(T, fibre_lines(T, 420, (12, 110), 0.05, seed + 3, seg=5), rad=0.45, val=rng(seed + 4).uniform(0.15, 0.7, 420), profile="mask")
    rough = 0.36 + R + 0.03 * haze + 0.1 * scr + 0.35 * np.maximum(gap, 0.5 * grime)
    H = H - 0.30 * bev - 0.7 * gap - 0.02 * scr
    O = ao(H.astype(F), T, 3.0, dirs=8, steps=4)
    return dict(tile=t, albedo=down(np.clip(C, 0, 1), ss), normal=down(normal(H.astype(F), T, 1.0), ss), rough=down(np.clip(rough, 0.2, 0.95).astype(F), ss), ao=down(O, ss), height=down(H.astype(F), ss))
