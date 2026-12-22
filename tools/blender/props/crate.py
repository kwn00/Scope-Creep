"""Moving box, 0.5 m cube: RSC carton with overlapping flaps, flute edges, hand holes, tape and a label."""
import math

import numpy as np
from common import *  # noqa: F403

H = 0.25          # half size
T = 0.004         # board thickness
RC = 0.0055       # radius of the folds
FL = 0.0078       # flute pitch
GAP = 0.0026      # half gap between the two outer flaps
XE = H - 0.0010   # flap ends
YX = H - T - 0.0009   # top of the ±X panels (they tuck under the outer flaps)
HOLE = (0.0, 0.092, 0.047, 0.0165)            # hand hole: centre, half length, half height
LABEL = (-0.05, -0.085, 0.19, 0.125, -0.035)  # shipping label: centre, size, tilt
D = 2000
INK = Ink(2.0, {'faceZ': (0, 0, 0.5, 1), 'label': (0.5, 0, 0.375, 0.4934), 'faceX': (0.5, 0.5, 0.25, 0.5), 'top': (0.75, 0.5, 0.25, 0.5)})

DENTS = {1: [(0.12, -0.13, 0.05, 0.0035), (-0.17, 0.03, 0.035, 0.0022)], 2: [(0.13, -0.02, 0.06, 0.003), (-0.02, -0.19, 0.04, 0.0026)]}


def dent(x, y, seed):
    """Inward displacement of a side panel (0 at its borders)."""
    e = np.clip((H - np.abs(x)) / 0.07, 0, 1) * np.clip((H - np.abs(y)) / 0.07, 0, 1)
    P = np.stack([x, y, np.full_like(x, seed * 3.7)], -1)
    d = 0.0016 * (0.9 + fbm(P, 5.0, 2, seed=seed))
    for cx, cy, r, a in DENTS[seed]:
        d = d + a * np.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (r * r))
    return d * e ** 0.8


def panel(X, Y, seed):
    """Upright panel in its own frame: (x, y, outward), vertical folds rounded."""
    q = np.clip(X, -(H - RC), H - RC)
    d = np.stack([X - q, np.full_like(X, RC)], -1)
    d = d / np.linalg.norm(d, axis=-1, keepdims=True) * RC
    return np.stack([q + d[..., 0], Y, H - RC + d[..., 1] - dent(X, Y, seed)], -1)


def sag(x, z, side):
    """Droop of the outer flaps below the box top (m)."""
    P = np.stack([x, z * 0.5, np.full_like(x, 9.1)], -1)
    e = np.clip((H - np.abs(z)) / 0.05, 0, 1)
    d = 0.0007 + 0.0014 * np.exp(-(z / 0.06) ** 2) + 0.0011 * fbm(P, 6.0, 2, seed=5)
    if side < 0:
        d = d + 0.0011 * np.exp(-(z / 0.05) ** 2)
    lift = 0.0010 * smooth(0.19, 0.25, np.abs(x)) * np.exp(-(z / 0.09) ** 2)
    return np.maximum(0, d - lift) * e


ARC = RC * math.pi / 2


def flap(x, w, side):
    """Outer flap: x along the box, w = path length from the seam plane (0) out over the fold.
    Returns position and outward normal for the top flap hinged on the +Z (side=1) / −Z (side=−1) panel."""
    flat = H - RC
    over = np.clip(w - flat, 0, ARC)
    a = over / RC
    z = np.minimum(w, flat) + RC * np.sin(a)
    y = H - RC + RC * np.cos(a)
    s = sag(x, z * side, side) * (1 - np.clip(over / ARC, 0, 1))
    n = np.stack([np.zeros_like(x), np.cos(a), np.sin(a) * side], -1)
    return np.stack([x, y - s, z * side], -1), n


def seam_w(x, side):
    """The seam edge is never cut perfectly straight."""
    P = np.stack([x, np.full_like(x, side * 3.3), x * 0], -1)
    return GAP + 0.0007 * fbm(P, 11.0, 3, seed=8) + (0.0007 * x / H) * side


def strips(m, isl, tile, length, pos, group, out, steps=4):
    """Board thickness along a cut: pos(d, k) with d = distance along the edge, k = 0 outer / 1 inner face."""
    n = max(1, int(round(length / tile)))
    for i in range(n):
        d = np.linspace(i * length / n, (i + 1) * length / n, steps + 1)
        X, K = np.meshgrid(d, [1.0, 0.0])
        P = pos(X, K)
        lx = (X - d[0]) / (d[-1] - d[0]) * tile - tile / 2
        m.grid(d, [1.0, 0.0], lambda *_: P, isl, uvf=lambda *_: (lx, T / 2 - K * T), group=group, mat='board', out=out)


def build():
    a = Atlas(2048, rough=0.86)
    sz = a.island('sideZ', 14, 14, 0.5, 0.5, D)
    sx = a.island('sideX', 1034, 14, 0.5, 0.5, D)
    tp = a.island('top', 14, 1034, 0.5, 0.5, D)
    tape = a.island('tape', 1034, 1034, 0.36, 0.05, D)
    lab = a.island('label', 1034, 1158, LABEL[2], LABEL[3], 3200)
    flu = a.island('flute', 1034, 1580, FL * 8, T, 15900, pad=8)      # 8 flutes, repeated along the edges
    flv = a.island('fluteV', 1034, 1664, 0.1, T, 9000, pad=8)         # board edge cut along the flutes
    inn = a.island('inner', 1034, 1720, 0.48, 0.15, D)

    m = Mesh('crate')
    xs = bevel_axis(H, RC, 3, np.linspace(-(H - RC), H - RC, 21))
    ys = np.linspace(-(H - RC), H - RC, 21)
    ws = lambda s: None
    for s in (1, -1):
        R = np.array([s, 1, s], float)
        # ±Z panels
        m.grid(xs, ys, lambda X, Y: panel(X, Y, 1) * R, sz, group='shell', ink=INK.uv('faceZ', 0.5, 0.5), mat='board')
        # outer flaps, top and bottom (the bottom is the top turned about the X axis)
        fx = np.linspace(-XE, XE, 29)
        k = np.unique(np.concatenate([np.linspace(0, 0.13, 6), np.linspace(0.13, 0.955, 10), 0.955 + 0.045 * np.linspace(0, 1, 5)]))
        for t in (1, -1):
            Q = np.array([1, t, t], float)

            def place(X, K, off=0.0, s=s, Q=Q):
                w0 = seam_w(X, s)
                w = w0 + (H - RC + ARC - w0) * K
                p, n = flap(X, w, s)
                return (p - n * np.asarray(off)[..., None]) * Q, w
            X, K = np.meshgrid(fx, k)
            P, W = place(X, K)
            isl_y = -W * s                              # island: y up = −z
            m.add(P.reshape(-1, 3), grid_faces(len(k), len(fx)), tp.uv(X, isl_y).reshape(-1, 2), group='shell',
                  ink=INK.uv('top', 0.5, 0.5)(X, isl_y).reshape(-1, 2) if t > 0 else None, mat='board', out=(0, t, 0))
            # cut ends with the flute wave, and the seam edge
            L = H - RC + ARC - GAP
            for ex in (1, -1):
                strips(m, flu, FL * 8, L, lambda d, kk, ex=ex: place(np.full_like(d, ex * XE), d / L, kk * T)[0], f'fe{s}{t}{ex}', (ex, 0, 0))
                # inner liner near the end: seen from below / above through the slit over the ±X panel
                Xi, Ki = np.meshgrid(np.array([XE - 0.03, XE]) * ex, k)
                Pi, Wi = place(Xi, Ki, np.full_like(Xi, T))
                m.add(Pi.reshape(-1, 3), grid_faces(len(k), 2), inn.uv(Xi * 0.5, Wi * 0.4 - 0.05).reshape(-1, 2), group=f'fi{s}{t}{ex}', mat='board', out=(0, -t, 0))
            strips(m, flv, 0.1, 2 * XE, lambda d, kk: place(d - XE, np.zeros_like(d), kk * T)[0], f'seam{s}{t}', (0, 0, -s * t))
        side_x(m, sx, flu, inn, s)
        shipping_label(m, lab, s)
        for t in (1, -1):
            tape_half(m, tape, s, t)
    # inner flaps seen through the seam + the light-tight inside
    for t in (1, -1):
        y = H - T - 0.0014
        m.grid([-H + 0.004, 0, H - 0.004], [-0.02, 0.02], lambda X, Y: np.stack([X, np.full_like(X, y), -Y], -1) * np.array([1, t, t]), inn,
               uvf=lambda X, Y: (X * 0.95, Y - 0.05), group=f'under{t}', mat='board', out=(0, t, 0))
    rounded_box(m, (0.212, H - T - 0.0025, H - T - 0.0015), 0.0, {f: inn.uv(-0.2, 0.06) for f in FACES}, cuts=1, group=None, mat='board')
    m.deform(crush)
    M = m.build()
    paint(a, sz, sx, tp, tape, lab, flu, flv, inn)
    return a, M


def side_x(m, sx, flu, inn, s):
    """±X panel: hand hole with a real rim and depth, top and bottom folded in under the outer flaps."""
    R = np.array([s, 1, s], float)

    def pos(X, Y, off=0.0):
        """Panel frame → world for the +X side; |Y| beyond the fold start bends inward."""
        y0 = YX - RC
        over = np.clip(np.abs(Y) - y0, 0, None)
        a = np.minimum(over, ARC) / RC
        p = panel(X, np.clip(Y, -y0, y0), 2)
        inward = RC * (1 - np.cos(a)) + np.maximum(over - ARC, 0)
        yy = np.sign(Y) * (np.minimum(np.abs(Y), y0) + RC * np.sin(a))
        yy = np.where(over > 0, yy, Y)
        depth = p[..., 2] - inward - off
        return np.stack([depth, yy, -p[..., 0]], -1) * R
    y0 = YX - RC
    ye = y0 + ARC + 0.012
    ys = np.concatenate([-(y0 + np.array([0.012 + ARC, ARC, ARC * 0.66, ARC * 0.33])), np.linspace(-y0, y0, 21), y0 + np.array([ARC * 0.33, ARC * 0.66, ARC, ARC + 0.012])])
    xs = bevel_axis(H, RC, 3, np.linspace(-(H - RC), H - RC, 21))
    X, Y = np.meshgrid(xs, ys)
    cx, cy, hl, hh = HOLE
    hole = stadium(cx, cy, hl, hh, 12)
    ring = stadium(cx, cy, hl + 0.004, hh + 0.004, 12)
    pts = np.stack([X.ravel(), Y.ravel()], -1)
    sd = sd_box(pts[:, 0], pts[:, 1], cx, cy, hl, hh, hh)
    inner = pts[(sd > 0.009) & (np.abs(pts[:, 0]) < H - 1e-7) & (np.abs(pts[:, 1]) < ye - 1e-7)]
    border = [(x, -ye) for x in xs] + [(H, y) for y in ys[1:-1]] + [(x, ye) for x in xs[::-1]] + [(-H, y) for y in ys[1:-1][::-1]]
    V, F = cdt_panel(border, [hole], np.concatenate([ring, inner]))
    # crushed board around the hole: pulled in a little
    pull = 0.0011 * np.exp(-np.maximum(sd_box(V[:, 0], V[:, 1], cx, cy, hl, hh, hh), 0) / 0.004)
    m.add(pos(V[:, 0], V[:, 1], pull), F, sx.uv(V[:, 0], V[:, 1]), group='shell', ink=INK.uv('faceX', 0.5, 0.5)(V[:, 0], V[:, 1]), mat='board')
    # rim: board thickness around the hole
    loop = np.concatenate([hole, hole[:1]])
    dd = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(loop, axis=0), axis=1))])
    tile = FL * 8
    for i in range(len(loop) - 1):
        d0, d1 = dd[i], dd[i + 1]
        o = math.floor(d0 / tile) * tile
        if d1 - o > tile + 1e-9:
            o = d1 - tile
        p = np.array([loop[i], loop[i + 1], loop[i + 1], loop[i]])
        off = np.array([0.0011, 0.0011, 0.0011 + T, 0.0011 + T])
        P = pos(p[:, 0], p[:, 1], off)
        lx = np.array([d0, d1, d1, d0]) - o - tile / 2
        c = pos(np.array([cx]), np.array([cy]), np.array([0.0]))[0]
        m.add(P, [[0, 3, 2], [0, 2, 1]], flu.uv(lx, np.array([T / 2, T / 2, -T / 2, -T / 2])), group=f'rim{s}', mat='board', out=c - P.mean(0))
    # dark recess behind it
    w, h, dp = 0.075, 0.034, 0.036
    q = lambda X, Y, off: pos(X + cx, Y + cy, off)
    g = f'recess{s}'
    m.grid([-w, 0, w], [-h, h], lambda X, Y: q(X, Y, dp), inn, uvf=lambda X, Y: (X + 0.1, Y + 0.03), group=g, mat='board', out=(s, 0, 0))
    for ax, sg in ((0, 1), (0, -1), (1, 1), (1, -1)):
        def wall(X, Y, ax=ax, sg=sg):
            dep = 0.0045 + (Y * 0.5 + 0.5) * (dp - 0.0045)
            return q(sg * w * np.ones_like(X), X * h, dep) if ax == 0 else q(X * w, sg * h * np.ones_like(X), dep)
        m.grid([-1, 1], [-1, 1], wall, inn, uvf=lambda X, Y: (X * 0.03 - 0.1, Y * 0.015 + 0.03), group=f'{g}{ax}{sg}', mat='board',
               out=(0, 0, sg * s) if ax == 0 else (0, -sg, 0))


def side_point(s, X, Y, off):
    p = panel(X, np.clip(Y, -(YX - RC), YX - RC), 2)
    return np.stack([p[..., 2] + off, Y, -p[..., 0]], -1) * np.array([s, 1, s], float)


def shipping_label(m, lab, s):
    cx, cy, w, h, rot = LABEL
    c, sn = math.cos(rot), math.sin(rot)

    def pos(X, Y):
        lift = 0.0045 * smooth(0.0, 0.035, (X / w + Y / h) * 0.13 - 0.098) ** 1.5      # peeling corner
        x, y = c * X - sn * Y + cx, sn * X + c * Y + cy
        return side_point(s, x, y, 0.00025 + lift)
    m.grid(np.linspace(-w / 2, w / 2, 15), np.linspace(-h / 2, h / 2, 11), pos, lab, group=f'label{s}', ink=INK.uv('label', w, h, 0.0), mat='paper')


def tape_half(m, isl, s, t):
    """Packing tape along the seam, over the edge and down the ±X side, torn off with a serrated blade."""
    W, L, rb = 0.048, 0.346, 0.0022
    y_off = 0.0006
    teeth = 13
    zc = 0.0012
    cols = np.linspace(-W / 2, W / 2, 2 * teeth + 1)
    rows = np.unique(np.concatenate([np.linspace(0, H - 0.004, 26), H - 0.004 + np.linspace(0, 1, 5) * 0.0075, np.linspace(H + 0.0045, L, 14)]))
    zig = np.where(np.arange(2 * teeth + 1) % 2 == 0, 0.0, 0.0028) + 0.0016 * np.sin(np.arange(2 * teeth + 1) * 0.55)

    def pos(S, Z):
        z = Z + zc * s
        tl = S / L
        S = S - np.interp(Z, cols, zig) * smooth(0.93, 1.0, tl)
        P = np.stack([S, z, np.full_like(S, 2.0)], -1)
        wr = 0.00022 * fbm(P, (30, 90, 1), 3, seed=12) + 0.0002
        ytop = H - np.minimum(sag(np.minimum(S, H), np.maximum(z, 0) * s, s), sag(np.minimum(S, H), np.minimum(z, 0) * s, -s)) + y_off + wr
        ytop = ytop - 0.0007 * np.exp(-(z / 0.0028) ** 2)                      # sinks into the seam
        xf = H + 0.0002 + y_off
        # rounded corner path in the x/y plane
        e = H - rb
        a = np.clip((S - e) / rb, 0, math.pi / 2)
        down = np.maximum(S - e - rb * math.pi / 2, 0)
        x = np.where(S < e, S, e + rb * np.sin(a) + (xf - H) * smooth(0, 1, a / (math.pi / 2)))
        y = np.where(S < e, ytop, ytop - rb * (1 - np.cos(a)) - down)
        side = side_point(1, -z, y, 0.0)[..., 0]
        fall = smooth(0.0, 0.012, down)
        curl = 0.0012 * smooth(0.965, 1.0, tl) ** 2
        x = np.where(down > 0, mix_(x, side + y_off + wr + curl, fall), x)
        return np.stack([x * s, y * t, z * s * t], -1)
    X, Z = np.meshgrid(rows, cols)
    # island: x along the tape, y across
    m.grid(rows, cols, pos, isl, uvf=lambda X, Y: (X - L / 2, Y), group=f'tape{s}{t}', mat='tape', out=(s, t, 0))


def mix_(a, b, t):
    return a * (1 - t) + b * t


def crush(p):
    """Corners of a carton that has been moved a few times."""
    p = p.copy()
    for (cx, cy, cz), amt, r in (((1, 1, 1), 0.0075, 0.035), ((-1, 1, 1), 0.003, 0.02), ((1, 1, -1), 0.0045, 0.028), ((-1, 1, -1), 0.0055, 0.03),
                                 ((1, -1, 1), 0.004, 0.025), ((-1, -1, 1), 0.006, 0.03), ((1, -1, -1), 0.003, 0.02), ((-1, -1, -1), 0.0045, 0.028)):
        c = np.array([cx, cy, cz]) * H
        w = np.exp(-(np.linalg.norm(p - c, axis=1) / r) ** 2)
        p -= np.array([cx, cy * 0.4, cz]) / 1.6 * (amt * w)[:, None]
    return p


# ───────────────────────────── paint ─────────────────────────────
KRAFT = srgb('#b58e65')
DARK = srgb('#8d6640')
PALE = srgb('#d8b98f')


def kraft(i, seed, flutes=True, base=KRAFT):
    h, w = i.shape
    m1 = i.n(7, 4, seed=seed); m2 = i.n(45, 4, seed=seed + 1); m3 = i.n(520, 3, seed=seed + 2)
    mach = i.n((40, 900, 1), 3, seed=seed + 3)                         # paper-machine streaks
    f1 = fibres(h, w, h * w // 260, (10, 60), (0.35, 0.7), seed + 4, curve=0.012, wrap=False)
    f2 = fibres(h, w, h * w // 2600, (8, 30), (0.4, 0.75), seed + 5, curve=0.02, wrap=False, signed=False)
    v = 1 + 0.07 * m1 + 0.05 * m2 + 0.055 * m3 + 0.035 * mach + 0.10 * f1
    alb = base[None, None] * v[..., None]
    alb = mix(alb, DARK * 0.55, 0.34 * f2)
    warm = 0.03 * m1
    alb = alb * np.stack([1 + warm, np.ones_like(warm), 1 - warm * 1.5], -1)
    hg = 0.000018 * m3 + 0.00002 * f1 + 0.00005 * m2
    if flutes:
        am = 0.55 + 0.45 * i.n(9, 2, seed=seed + 6)
        ph = 0.10 * i.n(6, 2, seed=seed + 7)
        c = np.cos((i.X / FL + ph) * TAU)
        hg = hg + 0.000055 * am * c
        alb = alb * (1 + 0.022 * am * c)[..., None]
    i.alb = alb
    i.hgt = hg
    i.rgh = 0.84 + 0.05 * m2 + 0.05 * f1
    i.met = np.zeros(i.shape, np.float32)
    i.occ = np.ones(i.shape, np.float32)


def wear(i, mask):
    """Where the print has come off (blue channel of the ORM map; a carton has no metal)."""
    i.met = np.maximum(i.met, sat(mask))


def crease(i, pts, width, depth, seed):
    """Buckled fold line: a groove with a broken, paler liner on its lip."""
    d = np.full(i.shape, 9.0, np.float32)
    P = i.P + 0
    wob = 0.004 * i.n(28, 3, seed=seed)
    for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
        d = np.minimum(d, sd_seg(i.X + wob, i.Y + wob, ax, ay, bx, by))
    t = np.exp(-(d / width) ** 2)
    i.hgt = i.hgt - depth * t + depth * 0.4 * np.exp(-((d - 1.8 * width) / width) ** 2)
    i.alb = i.alb * (1 - 0.16 * t)[..., None]
    crack = smooth(0.25, 0.7, i.n(420, 2, seed=seed + 1)) * np.exp(-(d / (width * 0.45)) ** 2)
    i.paint(crack * 0.7, PALE)
    wear(i, crack)


def folds(i, seed, xfold=True, yfold=True):
    """Score lines, rubbed edges and split corners."""
    ex = H - np.abs(i.X); ey = H - np.abs(i.Y)
    n1 = i.n(60, 4, seed=seed); n2 = i.n(700, 3, seed=seed + 1); lo = i.n(8, 3, seed=seed + 2)
    e = np.full(i.shape, 9.0, np.float32)
    if xfold:
        e = np.minimum(e, ex)
    if yfold:
        e = np.minimum(e, ey)
    # score line a few mm inside the fold
    for d in ([ex] if xfold else []) + ([ey] if yfold else []):
        g = np.exp(-((d - 0.0075) / 0.0011) ** 2)
        i.hgt = i.hgt - 0.00013 * g
        i.alb = i.alb * (1 - 0.07 * g)[..., None]
    soft = smooth(0.045, 0.0, e) * (0.5 + 0.5 * lo)
    i.alb = i.alb * (1 - 0.10 * sat(soft))[..., None]                                    # handled, slightly greasy borders
    rub = smooth(0.10, 0.75, n1 * 0.55 + n2 * 0.35 + lo * 0.35 + smooth(0.011, 0.0, e) * 1.15 - 0.42)
    i.paint(rub * 0.75, PALE * (1 + 0.1 * n2)[..., None], rough=0.95)
    i.hgt = i.hgt + rub * 0.00004 * n2 - rub * 0.00005
    wear(i, rub * 0.9)
    # top liner torn off at the corners: brown, fibrous inner ply
    r = np.hypot(np.maximum(0, 0.03 - ex), np.maximum(0, 0.03 - ey)) if xfold and yfold else np.zeros(i.shape, np.float32)
    tear = smooth(0.0290, 0.0300, r + 0.006 * i.n(70, 4, seed=seed + 5) + 0.0015 * n2 + 0.004 * lo)
    rim = sat(blur(tear, 5) * 2 - tear * 2)
    i.paint(rim * (1 - tear) * 0.6, PALE)
    i.paint(tear, DARK * (1.05 + 0.35 * n2 + 0.2 * n1)[..., None], rough=0.97)
    i.hgt = i.hgt - tear * 0.00035 + tear * 0.00012 * n2
    wear(i, tear)


def scuffs(i, seed, count, bottom=0.0):
    r = rng(seed)
    for _ in range(count):
        x, y = (r.random(2) * 2 - 1) * H * 0.95
        a = r.random() * math.pi; L = 0.004 + r.random() ** 2 * 0.05
        d = sd_seg(i.X, i.Y, x, y, x + math.cos(a) * L, y + math.sin(a) * L)
        k = np.exp(-(d / (0.0004 + 0.0006 * r.random())) ** 2) * smooth(-0.35, 0.35, i.n(260, 2, seed=seed + 9))
        if r.random() < 0.6:
            i.paint(k * 0.45, PALE)
            i.hgt = i.hgt - k * 0.00005
            wear(i, k)
        else:
            i.paint(k * 0.35, '#4a3421')
    # broad rubbed patches: burnished liner
    rub = smooth(0.35, 0.8, i.n((9, 26, 1), 3, seed=seed + 20))
    i.rgh = i.rgh - 0.13 * rub
    wear(i, 0.42 * smooth(0.0, 0.7, i.n(24, 3, seed=seed + 21)) * smooth(-0.1, 0.5, i.n(600, 2, seed=seed + 22)) + 0.18 * rub)
    i.alb = i.alb * (1 - 0.05 * rub)[..., None]
    if bottom:
        g = smooth(0.05, 0.0, i.Y + H + 0.02 * i.n(14, 4, seed=seed + 31)) * smooth(-0.7, 0.8, i.n((20, 90, 1), 4, seed=seed + 30))
        i.paint(g * bottom, '#5a4632')
        i.rgh = i.rgh + 0.04 * g


def paint(a, sz, sx, tp, tape, lab, flu, flv, inn):
    kraft(sz, 10); folds(sz, 20); scuffs(sz, 30, 34, bottom=0.28)
    crease(sz, [(0.075, -0.25), (0.12, -0.13), (0.205, -0.085), (0.25, -0.09)], 0.0012, 0.00035, 40)
    crease(sz, [(-0.25, 0.055), (-0.17, 0.03), (-0.12, -0.02)], 0.0010, 0.00022, 43)
    kraft(sx, 50); folds(sx, 60); scuffs(sx, 70, 30, bottom=0.28)
    crease(sx, [(0.25, 0.03), (0.13, -0.02), (0.10, -0.075)], 0.0012, 0.0003, 80)
    crease(sx, [(0.047, 0.092), (0.085, 0.105), (0.13, 0.12)], 0.0010, 0.00028, 82)
    crease(sx, [(-0.047, 0.092), (-0.08, 0.088)], 0.0009, 0.0002, 84)
    # die-cut hand hole: crushed, darkened by hands
    hd = sd_box(sx.X, sx.Y, *HOLE[:2], HOLE[2], HOLE[3], HOLE[3])
    g = smooth(0.0035, 0.0, hd)
    sx.hgt = sx.hgt - 0.0003 * g ** 2
    sx.paint(smooth(0.03, 0.0, hd) * smooth(-0.6, 0.5, sx.n(40, 3, seed=88)) * 0.30, '#6b4a2c')
    sx.paint(smooth(0.0016, 0.0002, hd + 0.0008 * sx.n(300, 2, seed=87)) * 0.7, PALE)
    # flaps: their own fold runs along z = ±H, the ends are plain cuts
    kraft(tp, 100, flutes=False)
    am = 0.55 + 0.45 * tp.n(9, 2, seed=106)
    c = np.cos(tp.X / FL * TAU)
    tp.hgt = tp.hgt + 0.000055 * am * c
    tp.alb = tp.alb * (1 + 0.022 * am * c)[..., None]
    folds(tp, 110, xfold=False)
    ends = smooth(0.004, 0.0, H - np.abs(tp.X)) + smooth(0.0035, 0.0, np.abs(np.abs(tp.Y) - GAP))
    tp.paint(sat(ends) * smooth(-0.3, 0.5, tp.n(180, 3, seed=115)) * 0.55, PALE)
    tp.hgt = tp.hgt - 0.0002 * smooth(0.003, 0.0, H - np.abs(tp.X)) ** 2
    scuffs(tp, 120, 46)
    crease(tp, [(-0.25, 0.14), (-0.21, 0.165), (-0.185, 0.25)], 0.0011, 0.0003, 130)
    # coffee ring
    cx, cy, R = 0.135, -0.135, 0.041
    d = np.hypot(tp.X - cx, tp.Y - cy)
    wob = 0.0009 * tp.n(35, 3, seed=140)
    an = np.arctan2(tp.Y - cy, tp.X - cx)
    ring = np.exp(-((d - R + wob) / 0.0011) ** 2) * (0.55 + 0.45 * np.sin(an * 1.0 + 0.8)) + 0.25 * np.exp(-((d - R * 0.965 + wob) / 0.0022) ** 2) * sat(np.sin(an + 2.2))
    drip = smooth(0.0022, 0.0008, np.hypot(tp.X - cx - 0.052, tp.Y - cy + 0.018)) + smooth(0.0016, 0.0006, np.hypot(tp.X - cx - 0.058, tp.Y - cy + 0.006))
    tp.alb = tp.alb * (1 - sat(ring + 0.8 * drip) [..., None] * np.array([0.42, 0.55, 0.68], np.float32))
    # dust and grime collected on the seam side of the tape
    # ── flute edges
    A = T / 2 - 0.00052
    x, y = flu.X, flu.Y + 0.00005 * flu.n(900, 2, seed=151)
    yc = A * np.sin(x / FL * TAU)
    sl = A * TAU / FL * np.cos(x / FL * TAU)
    md = np.abs(y - yc) / np.sqrt(1 + sl * sl) - 0.00017
    ld = (T / 2 - 0.00040) - np.abs(y)                                     # > 0 inside the hollow
    solid = np.maximum(flu.cov(md), flu.cov(ld + 0.0))
    solid = np.maximum(flu.cov(np.minimum(md, ld)), 0)
    fuzz = flu.n(3500, 3, seed=152)
    depth = smooth(0.0, 0.0011, np.minimum(np.maximum(md, 0), np.maximum(ld, 0)))
    flu.alb = mix(KRAFT * 0.42 * (1 - 0.7 * depth)[..., None], mix(KRAFT * 0.95, PALE, 0.35) * (1 + 0.22 * fuzz)[..., None], solid)
    flu.hgt = blur(solid * 0.0005, 1.2) + solid * 0.00006 * fuzz
    flu.rgh = np.full(flu.shape, 0.95, np.float32)
    flu.occ = 0.6 + 0.4 * solid
    # seam edge: cut along the flutes, ragged medium between the liners
    ld = (T / 2 - 0.00042) - np.abs(flv.Y + 0.0001 * flv.n(200, 3, seed=160))
    li = flv.cov(ld)
    rag = smooth(-0.2, 0.6, flv.n((500, 1600, 1), 3, seed=161))
    flv.alb = mix(KRAFT * (0.22 + 0.4 * rag)[..., None], mix(KRAFT, PALE, 0.4) * (1 + 0.2 * flv.n(2500, 2, seed=162))[..., None], li)
    flv.hgt = li * 0.0004 + rag * 0.0002
    flv.rgh = np.full(flv.shape, 0.95, np.float32)
    flv.occ = 0.5 + 0.5 * np.maximum(li, rag * 0.6)
    # inside of the box
    kraft(inn, 170, base=KRAFT * 0.62)
    # ── tape: brown film over the board, bubbles, stretch lines, wrinkles
    n1 = tape.n((12, 60, 1), 4, seed=180); n2 = tape.n(160, 4, seed=181)
    W = 0.048
    film = srgb('#a97842')
    alb = film * (1 + 0.05 * n1 + 0.05 * n2)[..., None]
    wet = smooth(-0.25, 0.35, tape.n((55, 80, 1), 4, seed=182) + 0.35)                       # wetted-out adhesive vs trapped air
    alb = mix(alb * np.array([1.22, 1.25, 1.32], np.float32), alb, wet)
    s = tape.X + 0.173                                                                        # path length from the seam centre
    seam = np.exp(-(tape.Y / 0.0024) ** 2) * (s < H)
    alb = alb * (1 - 0.33 * seam)[..., None]
    st = tape.n((3, 1400, 1), 3, seed=183)
    alb = alb * (1 + 0.045 * st)[..., None]
    lines = np.zeros(tape.shape, np.float32)
    r = rng(184)
    hgt = 0.00001 * st + 0.00002 * n2 * (1 - wet)
    for _ in range(26):
        x0 = r.random() * 0.34 - 0.17; y0 = (r.random() - 0.5) * W
        an = r.normal(math.pi / 2, 0.5); L = 0.006 + r.random() * 0.03
        d = sd_seg(tape.X + 0.0015 * tape.n(60, 2, seed=185), tape.Y, x0, y0, x0 + math.cos(an) * L, y0 + math.sin(an) * L)
        k = np.exp(-(d / 0.0005) ** 2)
        lines = np.maximum(lines, k)
        hgt = hgt + 0.00016 * k
    for _ in range(40):                                                                        # bubbles
        x0 = r.random() * 0.34 - 0.17; y0 = (r.random() - 0.5) * W * 0.9; rr = 0.0008 + r.random() ** 3 * 0.005
        d = np.hypot((tape.X - x0) / (1 + r.random()), tape.Y - y0) / rr
        b = sat(1 - d * d)
        hgt = hgt + 0.00012 * np.sqrt(b) * min(1, rr / 0.002)
        alb = alb * (1 + 0.10 * (b > 0) * smooth(1.0, 0.7, d))[..., None]
    alb = alb * (1 + 0.18 * lines)[..., None]
    edge = smooth(W / 2 - 0.0009, W / 2, np.abs(tape.Y))
    alb = alb * (1 - 0.22 * edge)[..., None]                                                    # grime on the sticky edge
    tape.alb = alb
    tape.hgt = hgt
    tape.rgh = 0.20 + 0.10 * smooth(-0.2, 0.6, n1) + 0.05 * n2 + 0.25 * edge
    # ── shipping label: matt thermal paper
    n1 = lab.n(20, 4, seed=190); n2 = lab.n(900, 3, seed=191)
    lab.alb = srgb('#ece8dd') * (1 + 0.03 * n1 + 0.025 * n2)[..., None]
    lab.hgt = 0.00001 * n2 + 0.00002 * lab.n(120, 3, seed=192)
    lab.rgh = 0.55 + 0.05 * n1
    crease(lab, [(-0.095, 0.01), (-0.03, 0.022), (0.02, 0.0625)], 0.0006, 0.00012, 195)
    ed = np.minimum(LABEL[2] / 2 - np.abs(lab.X), LABEL[3] / 2 - np.abs(lab.Y))
    lab.paint(smooth(0.0022, 0.0, ed + 0.001 * lab.n(150, 3, seed=196)) * 0.4, '#a58d6c')
    lab.paint(smooth(0.45, 0.9, lab.n(28, 4, seed=197)) * 0.18, '#8a7050')
    for i in a.islands.values():
        if i.name not in ('flute', 'fluteV'):
            i.occ = i.occ * cavity_h(i.hgt, 6, 1400)


VIEWS = [dict(eye=(0.75, 0.55, 0.95), lens=52), dict(eye=(0.8, 0.12, 0.25), at=(0.2, 0.05, 0), lens=70), dict(eye=(0.42, 0.42, 0.18), at=(0.22, 0.23, 0.02), lens=70),
         dict(eye=(-0.35, 0.5, 0.55), at=(0, 0.1, 0.05), lens=50)]


def main():
    a, m = build()
    save_mesh('crate', m, {'ink': INK.info()})
    ao = bake_ao(m, 1024, distance=0.05, samples=64, apart=('tape', 'paper'))
    r = raster(m, 1024)
    ao = denoise(fill_empty(ao, r['idx']), 2.0, 0.25)
    ao = cv2.resize(ao, (2048, 2048), interpolation=cv2.INTER_CUBIC)
    for k in ('flute', 'fluteV'):
        ao[a.islands[k].sl] = 1.0
    save_maps('crate', a, ao)
    return m


if __name__ == '__main__':
    import sys
    m = main()
    if '--preview' in sys.argv:
        preview('crate', m, VIEWS)
