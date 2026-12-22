"""Lounge, kitchen, meeting and lobby furniture: tables, stools, benches, poufs, desks to be received at, rugs,
and the machines people queue for.

    coffeeTable sideTable meetingTable barStool bench pouf magazineRack rug
    waterCooler coffeeMachine vendingMachine fridge reception phoneBooth

Every kind has a table of its variants (and the floors of docs/ART_BIBLE.md they were drawn for) in its docstring.
"""
from __future__ import annotations

import math
import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

from kit import *

BLACK_STEEL = '#26282b'
TRAVERTINE = (1.0, 0.8, 0.586)  # on `marble`, × 1.16: warm sand with quiet veins
CREAM = '#efe6d2'


# ═════════════════════════════ lettering ═════════════════════════════
# Small print is real geometry: sharp at any distance, no texture. Three faces that ship with bpy.

_FACES = {'sans': 'Inter.woff2', 'mono': 'DejaVuSansMono.woff2', 'retro': None}
_glyph_cache: dict[tuple, tuple[Geo, float]] = {}


def _lettering(s: str, face: str, bold: float, track: float, depth: float, res: int) -> tuple[Geo, float]:
    """(geometry facing +Z with cap height 1, left edge x = 0, baseline y = 0; width)."""
    key = (s, face, bold, track, depth, res)
    if key in _glyph_cache:
        return _glyph_cache[key]
    fn = _FACES[face]

    def outline(body: str):
        cu = bpy.data.curves.new('txt', 'FONT')
        cu.body = body
        cu.resolution_u = res
        cu.space_character = track
        cu.fill_mode = 'NONE'
        if fn:
            p = os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles', 'fonts', fn)
            cu.font = bpy.data.fonts.load(p, check_existing=True)
        ob = bpy.data.objects.new('txt', cu)
        bpy.context.scene.collection.objects.link(ob)
        ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = ev.to_mesh()
        P = np.array([v.co[:2] for v in me.vertices])
        E = np.array([e.vertices[:] for e in me.edges], int).reshape(-1, 2)
        ev.to_mesh_clear()
        bpy.data.objects.remove(ob)
        bpy.data.curves.remove(cu)
        return P, E
    cap = np.ptp(outline('H')[0][:, 1])
    g = _ink(*outline(s), bold).scale(1 / cap)
    lo, hi = g.bounds()
    g = g.move(-lo[0], 0, 0)
    if depth:
        g = _extrude(g, depth)
    g.uv = None
    _glyph_cache[key] = (g, float(hi[0] - lo[0]))
    return _glyph_cache[key]


def _border(g: Geo) -> np.ndarray:
    """Directed boundary edges of a flat mesh (the inside on their left)."""
    e: dict[tuple[int, int], int] = {}
    for f in np.split(g.lv, np.cumsum(g.lt)[:-1]):
        for a, b in zip(f, np.roll(f, -1)):
            e[(int(a), int(b))] = e.get((int(a), int(b)), 0) + 1
    return np.array([k_ for k_ in e if (k_[1], k_[0]) not in e], int).reshape(-1, 2)


def _ink(P: np.ndarray, E: np.ndarray, bold=0.0) -> Geo:
    """Fills glyph outlines by the non-zero rule, strokes fattened by `bold` (em). (Variable fonts draw a letter as overlapping strokes; the curve
    fill of Blender leaves slits where they cross.)"""
    # edges come unordered: walk every contour so that all of its edges point the same way
    nxt: dict[int, list[int]] = {}
    for a, b in E.tolist():
        nxt.setdefault(a, []).append(b)
        nxt.setdefault(b, []).append(a)
    loops, seen = [], set()
    for s0 in range(len(P)):
        if s0 in seen or s0 not in nxt:
            continue
        a, b = s0, max(nxt[s0]) if s0 + 1 not in nxt[s0] else s0 + 1  # vertices are numbered along the spline
        loop = [a]
        while b != s0 and len(loop) < len(P):
            loop.append(b)
            a, b = b, next((q for q in nxt[b] if q != a), s0)
        seen.update(loop)
        q = P[loop]
        q = q[np.linalg.norm(q - np.roll(q, 1, 0), axis=1) > 1e-6]
        loops.append(q)
    sa = [float((q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]).sum()) for q in loops]
    out = 1.0 if sa[int(np.argmax(np.abs(sa)))] > 0 else -1.0  # which way the outer contours turn in this font
    loops = [inset(q, -out * bold, unfold=False) if bold else q for q in loops]
    P, D = np.concatenate(loops), []
    for q in loops:
        o = len(D)
        D += [(o + i, o + (i + 1) % len(q)) for i in range(len(q))]
    vs, _, fs, *_ = delaunay_2d_cdt([Vector(p) for p in P.tolist()], D, [], 0, 1e-6, False)
    V = np.array([(q.x, q.y) for q in vs])
    T = np.array([f for f in fs if len(f) == 3], int)
    c = V[T].mean(1)
    a, b = P[[i for i, _ in D]], P[[j for _, j in D]]
    y = c[:, 1:2]
    with np.errstate(divide='ignore', invalid='ignore'):
        x = a[:, 0] + (y - a[:, 1]) * (b[:, 0] - a[:, 0]) / (b[:, 1] - a[:, 1])
        wind = (((a[:, 1] <= y) & (b[:, 1] > y) & (x > c[:, :1])).astype(int) - ((a[:, 1] > y) & (b[:, 1] <= y) & (x > c[:, :1])).astype(int)).sum(1)
    d = V[T]
    area = (d[:, 1, 0] - d[:, 0, 0]) * (d[:, 2, 1] - d[:, 0, 1]) - (d[:, 1, 1] - d[:, 0, 1]) * (d[:, 2, 0] - d[:, 0, 0])
    T[area < 0] = T[area < 0][:, ::-1]
    g = Geo(np.column_stack([V, np.zeros(len(V))]), T[(wind != 0) & (np.abs(area) > 1e-10)].tolist(), sharp=40)
    return g.keep_faces(np.ones(len(g.lt), bool))


def _extrude(g: Geo, t: float) -> Geo:
    """Flat letters raised by t (open at the back)."""
    n = len(g.v)
    E = _border(g)
    V = np.concatenate([g.v, g.v + np.array([0, 0, t])])
    F = [[int(i) + n for i in f] for f in np.split(g.lv, np.cumsum(g.lt)[:-1])] + [[int(a), int(b), int(b) + n, int(a) + n] for a, b in E]
    return Geo(V, F, sharp=40)


def text(k: Kit, s: str, h: float, at=(0, 0, 0), rot=(0, 0, 0), color: Col = '#1d2024', *, slot='paint', face='sans', bold=0.018, track=1.06,
         align='c', maxw=0.0, depth=0.0, lift=0.0005, res=None, wrap=None, cull=False) -> float:
    """Print (or, with `depth`, raised letters) on the XY plane facing +Z. `h` = cap height, centred on it. `wrap` =
    f(points) bends the finished line (labels on cylinders). Returns the width."""
    if not s:
        return 0.0
    if res is None:  # curves as smooth as the size deserves
        res = (5 if h >= 0.02 else 3 if h >= 0.008 else 2) if face == 'retro' else (3 if h >= 0.03 else 2 if h >= 0.012 else 1)
    g, w = _lettering(s, face, bold, track, depth / h if depth else 0.0, res)
    sc = h if not maxw or w * h <= maxw else maxw / w
    x0 = {'c': -w * sc / 2, 'l': 0.0, 'r': -w * sc}[align]
    g = g.scale(sc, sc, h if depth else 1).move(x0, -sc / 2, 0 if depth else lift)
    if wrap is not None:
        g = g.deform(wrap)
    k.add(slot, g, at=at, rot=rot, color=color, uv='box', cull=cull, crevice=0.4 if depth else 0)
    return w * sc


def around(r: float):
    """Bend the XY plane round a cylinder of radius r about the Y axis (front at +Z)."""
    def fn(p):
        a = p[:, 0] / r
        rr = r + p[:, 2]
        return np.stack([rr * np.sin(a), p[:, 1], rr * np.cos(a)], 1)
    return fn


# ═════════════════════════════ flat artwork ═════════════════════════════

def _inside(P: np.ndarray, loops) -> np.ndarray:
    """Even-odd test of points against a list of closed outlines."""
    odd = np.zeros(len(P), bool)
    x, y = P[:, :1], P[:, 1:2]
    for lp in loops:
        a = np.asarray(lp, float)
        b = np.roll(a, -1, 0)
        with np.errstate(divide='ignore', invalid='ignore'):
            hit = ((a[:, 1] > y) != (b[:, 1] > y)) & (x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0])
        odd ^= hit.sum(1) % 2 == 1
    return odd


def planar(border, regions, spacing=0.0, lines=()) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Splits the inside of `border` along the outlines of `regions` = [(outline or [outline, …], label), …]
    (painter's order, base label 0) into triangles that never cross an outline: crisp patterns without a texture
    and without stacked sheets. `spacing` adds a loose grid of points (baked light is stored per vertex). `lines` =
    extra polylines to cut along. Returns (points, triangles, label per triangle)."""
    border = np.asarray(border, float)
    lo, hi = border.min(0), border.max(0)
    V: list = []
    E: list = []

    def loop(p, closed=True):
        p = np.asarray(p, float)
        o = len(V)
        V.extend(p.tolist())
        n = len(p)
        E.extend((o + i, o + (i + 1) % n) for i in range(n if closed else n - 1))
    loop(border)
    regs = []
    for shape, lab in regions:
        loops = shape if isinstance(shape, list) and len(shape) and np.ndim(shape[0]) == 2 else [shape]
        loops = [np.asarray(q, float) for q in loops]
        regs.append((loops, lab))
        for q in loops:
            loop(q)
    for q in lines:
        loop(q, False)
    if spacing:
        nx, ny = max(1, round((hi[0] - lo[0]) / spacing)), max(1, round((hi[1] - lo[1]) / spacing))
        gx, gy = np.meshgrid(lo[0] + (hi[0] - lo[0]) * (np.arange(nx) + 0.5) / nx, lo[1] + (hi[1] - lo[1]) * (np.arange(ny) + 0.5) / ny)
        gx = gx + (np.arange(ny) % 2)[:, None] * (hi[0] - lo[0]) / nx * 0.5
        G = np.stack([gx.ravel(), gy.ravel()], 1)
        G = G[_inside(G, [border])]
        A, B = np.array([V[a] for a, _ in E]), np.array([V[b] for _, b in E])
        keep = np.ones(len(G), bool)
        for i in range(0, len(G), 512):  # keep clear of the outlines: no slivers
            q = G[i:i + 512, None]
            d = B - A
            t = np.clip(((q - A) * d).sum(2) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
            keep[i:i + 512] = np.sqrt((((A + d * t[..., None]) - q) ** 2).sum(2)).min(1) > spacing * 0.36
        V.extend(G[keep].tolist())
    vs, _, fs, *_ = delaunay_2d_cdt([Vector(p) for p in V], E, [], 0, 1e-6, False)
    P = np.array([(q.x, q.y) for q in vs])
    T = np.array([f for f in fs if len(f) == 3], int)
    a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
    area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    T[area < 0] = T[area < 0][:, ::-1]
    cen = (a + b + c) / 3
    ok = _inside(cen, [border]) & (np.abs(area) > 1e-9)
    T, cen = T[ok], cen[ok]
    lab = np.zeros(len(T), int)
    for loops, l in regs:
        lab[_inside(cen, loops)] = l
    return P, T, lab


def circle(cx, cy, r, n=20, a0=0.0, a1=360.0):
    """Outline of a disc, or of a sector when the arc is not full."""
    if a1 - a0 >= 359.9:
        return [(cx + r * math.cos(i / n * TAU), cy + r * math.sin(i / n * TAU)) for i in range(n)]
    return [(cx, cy)] + arc_pts(cx, cy, r, a0, a1, n)


# ═════════════════════════════ tops and slabs of any outline ═════════════════════════════

def inset(o, d: float, unfold=True) -> np.ndarray:
    """Outline moved inwards by d (convex, counter-clockwise). Same number of points: a corner rounder than d allows
    collapses into the point where its two sides meet."""
    P = np.asarray(o, float)
    e = np.roll(P, -1, 0) - P
    n = np.stack([e[:, 1], -e[:, 0]], 1)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    m = n + np.roll(n, 1, 0)
    m /= np.maximum((m * m).sum(1, keepdims=True) / 2, 0.35)
    Q = P - m * d
    L = len(P)
    bad = ((np.roll(Q, -1, 0) - Q) * e).sum(1) < 0  # edges that turned round
    if not unfold or not bad.any() or bad.sum() > L - 3:
        return Q
    s0 = int(np.nonzero(~bad)[0][0])
    i = 0
    while i < L:
        a = (s0 + i) % L
        i += 1
        if bad[a] or not bad[(a + 1) % L]:
            continue
        run = [(a + 1) % L]
        while bad[run[-1]]:
            run.append((run[-1] + 1) % L)
        b = run[-1]  # first good edge after the run
        # the good edges a and b, moved inwards, meet here
        p, r_, q, t = P[a] - n[a] * d, e[a], P[b] - n[b] * d, e[b]
        det = r_[0] * t[1] - r_[1] * t[0]
        if abs(det) > 1e-12:
            w = q - p
            Q[run] = p + r_ * (w[0] * t[1] - w[1] * t[0]) / det
        i += len(run) - 1
    return Q


def rings_of(o, steps) -> list[np.ndarray]:
    """3D rings of an outline (x, −z) for loft(): steps = [(inset, y), …]."""
    out = []
    for ins, y in steps:
        q = inset(o, ins) if ins else np.asarray(o, float)
        out.append(np.stack([q[:, 0], np.full(len(q), float(y)), -q[:, 1]], 1))
    return out


def fan(ring: np.ndarray, scales=(0.72, 0.4), up=True) -> Geo:
    """Closes a ring of 3D points with concentric rings and a centre point: even triangles for the baked light."""
    n = len(ring)
    c = ring.mean(0)
    V = np.concatenate([ring] + [c + (ring - c) * s for s in scales] + [c[None]])
    F = []
    for r in range(len(scales)):
        F += [(r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n, (r + 1) * n + i) for i in range(n)]
    F += [(len(scales) * n + i, len(scales) * n + (i + 1) % n, len(V) - 1) for i in range(n)]
    g = Geo(V, F, sharp=40)
    nz, area = g.face_normals()[:2]
    return g if ((nz[:, 1] * area).sum() > 0) == up else g.flip()


def oslab(outline, t: float, ease=0.0015, under=(0.0, 0.0), seg=2, scales=(0.72, 0.4), bottom=True, top=True) -> Geo:
    """Slab of any convex outline (x, −z), upper rim eased, underside undercut by under=(inset, height). Centred in y."""
    pr = [(under[0], -t / 2), (0.0, -t / 2 + under[1])] if under[0] else [(min(ease, 0.001), -t / 2), (0.0, -t / 2 + min(ease, 0.001))]
    pr += [(ease * (1 - math.cos(a)), t / 2 - ease + ease * math.sin(a)) for a in np.linspace(0, math.pi / 2, seg + 1)] if ease else [(0.0, t / 2)]
    R = rings_of(outline, pr)
    gs = [loft(R, caps=False)._like(uv=None)]
    if top:
        gs.append(fan(R[-1], scales))
    if bottom:
        gs.append(fan(R[0], scales, up=False))
    return join(gs).weld(1e-6).shade(sharp=40)


def boat(w, d, end=0.74, r=0.05, n=12, bow=0.02) -> list[tuple[float, float]]:
    """Boat-shaped plan: long sides bow out, ends `end` × as wide."""
    f = lambda x: d / 2 * (1 - (1 - end) * abs(2 * x / w) ** 2.2)
    xs = np.linspace(-1, 1, n + 1) * w / 2
    a = [(float(x), -f(x)) for x in xs]
    b = [(float(x), f(x)) for x in xs[::-1]]
    if bow:
        a = [(x * (1 - bow), y) for x, y in a] + [(w / 2, 0.0)]
        b = [(x * (1 - bow), y) for x, y in b] + [(-w / 2, 0.0)]
    pts = a + b
    rr = [0.0] * len(pts)
    for i, p in enumerate(pts):
        if abs(abs(p[0]) - w / 2 * (1 - bow)) < 1e-6:
            rr[i] = r
    return round_poly(pts, rr, 5)


def superellipse(w, d, e=2.5, n=56) -> list[tuple[float, float]]:
    """Points spaced by arc length and by turning angle alike, so the tight ends stay as round as the long sides."""
    a = np.linspace(0, TAU, 4001)
    c, s = np.cos(a), np.sin(a)
    P = np.stack([w / 2 * np.sign(c) * np.abs(c) ** (2 / e), d / 2 * np.sign(s) * np.abs(s) ** (2 / e)], 1)
    dl = np.linalg.norm(np.diff(P, axis=0), axis=1)
    keep = np.concatenate([[True], dl > 1e-9])
    P, dl = P[keep], dl[dl > 1e-9]
    t = np.diff(P, axis=0)
    ang = np.arctan2(t[:, 1], t[:, 0])
    turn = np.abs((np.diff(np.append(ang, ang[0])) + math.pi) % TAU - math.pi)
    W = np.concatenate([[0], np.cumsum(dl / dl.sum() * 0.45 + turn / turn.sum() * 0.55)])
    q = np.arange(n) / n * W[-1]
    return list(zip(np.interp(q, W, P[:, 0]).tolist(), np.interp(q, W, P[:, 1]).tolist()))


def fluted(r: float, n: int, depth: float, per=4, convex=True) -> list[tuple[float, float]]:
    """Outline of a drum with n flutes (convex = reeded, half-round ribs)."""
    out = []
    for i in range(n * per):
        f = (i % per) / per
        a = TAU * i / (n * per)
        s = math.sin(math.pi * f)
        rr = r - depth * (1 - s if convex else s)
        out.append((rr * math.cos(a), rr * math.sin(a)))
    return out


def column(outline, h: float, *, y=0.0, profile=None, sharp=35.0, caps=False) -> Geo:
    """Outline (x, −z) extruded from y to y + h; `profile` = [(t, scale), …] tapers or flares it."""
    pr = profile or [(0.0, 1.0), (1.0, 1.0)]
    O = np.asarray(outline, float)
    return loft([np.stack([O[:, 0] * s, np.full(len(O), y + h * t), -O[:, 1] * s], 1) for t, s in pr], caps=caps, sharp=sharp)


def tube_loop(pts, sec, r=0.02, seg=4, closed=True, up=(0, 1, 0)) -> Geo:
    """Welded frame: a rectangular (w, h) or round (r,) section swept along filleted corners."""
    p = fillet(pts, r, seg, closed=closed)
    if len(sec) == 1:
        return tube(p, sec[0], 10, smooth=0, closed=closed)
    return sweep(rrect(sec[0], sec[1], min(sec) * 0.16, 2), p, closed=closed, up=up)


def feet(k: Kit, xs, zs, r=0.013, h=0.008, stem=0.0) -> None:
    for x in xs:
        for z in zs:
            with k.frame(at=(x, 0, z)):
                hw.glide(k, r, h, stem=stem)


# ═════════════════════════════ printed matter ═════════════════════════════

def _motif(m: str, w, h):
    """Cover pictures: regions for art(), labels 1‥3."""
    a = w * 0.5
    if m == 'sun':
        return [(circle(0, -h * 0.06, w * 0.34, 22), 1), ([(-a, -h * 0.5), (a, -h * 0.5), (a, -h * 0.16), (-a, -h * 0.27)], 2), ([(-a, -h * 0.5), (a, -h * 0.5), (a, -h * 0.36), (-a, -h * 0.31)], 3)]
    if m == 'corridor':
        out = []
        for i in range(6):
            s = 0.44 * 0.68 ** i
            out.append(([(-w * s, -h * 0.1 - h * s * 0.8), (w * s, -h * 0.1 - h * s * 0.8), (w * s, -h * 0.1 + h * s * 0.8), (-w * s, -h * 0.1 + h * s * 0.8)], 1 + i % 3))
        return out
    if m == 'arches':
        out = []
        for j, (x, r) in enumerate(((-0.2, 0.26), (0.24, 0.2))):
            for i, s in enumerate((1.0, 0.7, 0.4)):
                q = r * s * w
                out.append(([(x * w - q, -h * 0.36), (x * w + q, -h * 0.36)] + arc_pts(x * w, -h * 0.08 - j * h * 0.05, q, 0, 180, 10), 1 + (i + j) % 3))
        return out
    if m == 'steps':
        return [([(-w * 0.4 + i * w * 0.2, -h * 0.4), (-w * 0.24 + i * w * 0.2, -h * 0.4), (-w * 0.24 + i * w * 0.2, -h * (0.28 - 0.12 * i)), (-w * 0.4 + i * w * 0.2, -h * (0.28 - 0.12 * i))], 1 + i % 3) for i in range(4)]
    if m == 'stapler':
        return [([(-w * 0.34, -h * 0.22), (w * 0.36, -h * 0.22), (w * 0.36, -h * 0.17), (-w * 0.34, -h * 0.17)], 2),
                (round_poly([(-w * 0.32, -h * 0.13), (w * 0.3, h * 0.02), (w * 0.36, h * 0.09), (w * 0.2, h * 0.12), (-w * 0.34, -h * 0.05)], w * 0.03, 3), 1), (circle(-w * 0.27, -h * 0.11, w * 0.05, 12), 3)]
    if m == 'rings':
        return [(circle(0, -h * 0.08, w * r, 24), 1 + i % 2 if i % 2 == 0 else 0) for i, r in enumerate((0.42, 0.34, 0.26, 0.18, 0.1))]
    return [([(-a, y), (a, y + h * 0.18), (a, y + h * 0.24), (-a, y + h * 0.06)], 1 + i % 3) for i, y in enumerate(np.linspace(-h * 0.5, h * 0.12, 6))]


#: title, motif, ground, three picture colours, title colour
MAGS = (
    ('LEVERAGE', 'sun', '#ead9b5', ('#d9543a', '#2a6f6b', '#1f3142'), '#1f3142'),
    ('HALLWAY', 'corridor', '#d9543a', ('#f1e4c8', '#22344a', '#e3a93a'), '#f1e4c8'),
    ('SOFT LAUNCH', 'arches', '#f0e7d8', ('#c9716a', '#e0b066', '#5a2435'), '#5a2435'),
    ('OVERTIME', 'rings', '#1d2f45', ('#e3a93a', '#e3a93a', '#e3a93a'), '#f1e9d8'),
    ('STAPLER', 'stapler', '#7fae9f', ('#c8402f', '#22282e', '#f1e9d8'), '#1f2a30'),
    ('PIVOT', 'stripes', '#efe6d2', ('#e07b35', '#8b3b24', '#e6b34a'), '#8b3b24'),
    ('CIRCLE BACK', 'rings', '#e9b8b0', ('#8a2f3c', '#8a2f3c', '#8a2f3c'), '#8a2f3c'),
    ('ROADMAP', 'steps', '#274c48', ('#e8dcc0', '#d98f3c', '#c8503a'), '#e8dcc0'),
)
_SUB = ('Bigger. From closer up.', 'The long corridor issue', '40 chairs we sat in', 'Do it by Monday', 'Which one is yours?', 'And pivot back', 'Per my last issue', 'Now with more roads')


def magazine(k: Kit, w=0.21, h=0.275, i=0, at=(0, 0, 0), rot=(0, 0, 0), t=0.005, bow=0.0, sub=True) -> None:
    """Closed magazine in the XY plane, cover to +Z, centred; `bow` bends the free edge back."""
    title, m, ground, cols, ink = MAGS[i % len(MAGS)]
    with k.frame(at=at, rot=rot):
        def bend(p):
            p[:, 2] -= bow * np.clip(p[:, 0] / w + 0.5, 0, 1) ** 2
            return p
        n = 5 if bow else 1
        g = join([box(w / n, h, t).move(-w / 2 + w * (j + 0.5) / n, 0, -t / 2) for j in range(n)]).drop('pz') if n > 1 else box(w, h, t).move(z=-t / 2).drop('pz')
        k.add('paper', g.deform(bend) if bow else g, color='#e9e4d8', faces={'nx': 'gloss', 'nz': 'gloss'}, crevice=0.5)
        P, T, lab = planar(rrect(w, h), _motif(m, w, h), w / 5 if bow else 0)
        cc = (ground, *cols)
        for q in np.unique(lab):
            f = Geo(np.column_stack([P, np.full(len(P), 0.0002)]), T[lab == q].tolist())
            f = f.keep_faces(np.ones(len(f.lt), bool))
            k.add('gloss', f.deform(bend) if bow else f, color=cc[q], uv='box', cull=False, crevice=0)
        ty = h * 0.4 if m != 'steps' else h * 0.38
        W = bend if bow else None
        text(k, title, w * 0.17, (0, ty, 0.0004), color=ink, maxw=w * 0.86, bold=0.03, wrap=W)
        if sub:
            text(k, _SUB[i % len(_SUB)], w * 0.042, (0, ty - w * 0.15, 0.0004), color=ink, maxw=w * 0.8, bold=0.005, wrap=W)


def flat_magazine(k: Kit, x, y, z, yaw=0.0, i=0, w=0.21, h=0.275, t=0.005) -> float:
    """Magazine lying cover up on height y (its title reads from +Z). Returns its top."""
    magazine(k, w, h, i, at=(x, y + t, z), rot=(-90, 0, 0) if not yaw else (-90, yaw, 0), t=t)
    return y + t + 0.0006


# ═════════════════════════════ coffee table ═════════════════════════════

def _ct_midcentury(k: Kit, w, h, d) -> None:
    """Walnut boat top with a knife edge, splayed legs, cord-wound magazine shelf."""
    col = k.accent('#c8b083')
    t = 0.026
    o = boat(w, d, 0.8, min(0.07, d * 0.12), 12, 0.03)
    k.add('walnut', oslab(o, t, 0.003, under=(0.022, 0.018)), at=(0, h - t / 2, 0), grain='x', uv='box')
    und = h - t
    ax, az = w / 2 - min(0.21, w * 0.2), d / 2 - min(0.15, d * 0.24)
    splay = min(12.0, math.degrees(math.atan((d / 2 - az - 0.03) / max(0.1, und))))
    sx_ = min(12.0, math.degrees(math.atan((w / 2 - ax - 0.05) / max(0.1, und))))
    # apron: two cross rails under the top, housed into the legs
    for sx in (-1, 1):
        k.add('walnut', box(0.032, 0.04, az * 2 + 0.03, 0.004, 2).move(sx * ax, und - 0.02, 0), grain='z')
        for sz in (-1, 1):
            with k.frame(at=(sx * ax, und, sz * az)):
                hw.turned_leg(k, und - 0.004, 0.0185, 0.0105, tilt=(sx * sx_, sz * splay))
            with k.frame(at=(sx * (ax + math.tan(sx_ * DEG) * und), 0, sz * (az + math.tan(splay * DEG) * und))):
                k.add('rubber', cyl(0.0085, 0.005, seg=10).move(y=0.0024), color=C.rubber)
    k.add('walnut', box(ax * 2 - 0.03, 0.03, 0.018, 0.003, 2).move(0, und - 0.017, 0), grain='x')
    if h < 0.3:
        return
    # shelf: two turned rails wound with paper cord
    sy = h * 0.36
    f = (und - sy) / und
    lx, lz = ax + math.tan(sx_ * DEG) * und * f, az + math.tan(splay * DEG) * und * f
    for sz in (-1, 1):
        k.add('walnut', rod((-lx, sy, sz * lz), (lx, sy, sz * lz), 0.0095, 12), grain='x')
    for sx in (-1, 1):
        k.add('walnut', rod((sx * lx, sy, -lz), (sx * lx, sy, lz), 0.0085, 10), grain='z')
    n = max(12, int((2 * lx - 0.07) / 0.0135))
    gs = []
    for i in range(n):
        x = -lx + 0.035 + (2 * lx - 0.07) * i / (n - 1)
        sag = 0.007 * (1 - abs(2 * i / (n - 1) - 1) ** 2) + k.r(0, 0.0012)
        r = 0.0042
        gs.append(sweep([(-0.0051, -0.0014), (0.0051, -0.0014), (0.0034, 0.0025), (-0.0034, 0.0025)], [(x, sy, lz + r + 0.0115), (x, sy + r + 0.0095, lz + 0.004), (x + 0.002, sy + 0.012 - sag, 0), (x, sy + r + 0.0095, -lz - 0.004), (x, sy, -lz - r - 0.0115)], up=(0, 1, 0), caps=False, sharp=89)._like(uv=None))
    k.add('fabric', join(gs), color=col, grain='z', crevice=0.8)
    y = sy + 0.0135
    if lx > 0.2:
        y2 = flat_magazine(k, -lx * 0.42, y, 0.01, 8, 0)
        flat_magazine(k, -lx * 0.42 + 0.015, y2, 0.004, -7, 7)
        flat_magazine(k, lx * 0.5, y, -0.01, 3 if w < 1.0 else 12, 2)


def _ct_loft(k: Kit, w, h, d) -> None:
    """Marble slab on a welded steel cradle with an oak half shelf."""
    col = k.accent(BLACK_STEEL)
    t = 0.022
    k.add('marble', slab(w, t, d, corner=0.012, ease=0.003, cseg=4), at=(0, h - t / 2, 0), color='#f4f1ea', grain='x')
    und = h - t
    s = 0.018
    fx, fz = w / 2 - 0.045, d / 2 - 0.035
    # two closed side frames, two rails, an angle rim that carries the stone on rubber pads
    y0, y1 = 0.006 + s / 2, und - 0.004 - s / 2
    for sx in (-1, 1):
        k.add('paint', tube_loop([(sx * fx, y0, -fz), (sx * fx, y0, fz), (sx * fx, y1, fz), (sx * fx, y1, -fz)], (s, s), 0.004, 2), color=col)
        for sz in (-1, 1):
            hw.weld(k, (sx * (fx - s / 2), y1 - s / 2 - 0.0, sz * (fz - s / 2) - 0.006), (sx * (fx - s / 2), y1 - s / 2, sz * (fz - s / 2) + 0.006), 0.0016, col)
            k.add('rubber', cyl(0.012, 0.006, seg=12, caps='none').move(sx * fx, und - 0.003, sz * fz * 0.7), color=C.rubber)
            k.add('rubber', box(s, 0.006, 0.05).move(sx * fx, 0.003, sz * (fz - 0.05)), color=C.rubber)
    for sz in (-1, 1):
        k.add('paint', hw.rhs((-fx, y1, sz * fz), (fx, y1, sz * fz), s, s, 0.002), color=col)
    if h < 0.3:
        return
    # half shelf: oak board on two bars, asymmetric
    ys = h * 0.34
    x1 = fx * 0.16
    for sz in (-1, 1):
        k.add('paint', hw.rhs((-fx + s / 2, ys, sz * fz), (x1, ys, sz * fz), s * 0.8, s * 0.8, 0.002), color=col)
        k.add('paint', hw.rhs((x1, ys - s * 0.4, sz * fz), (x1, y1, sz * fz), s * 0.8, s * 0.8, 0.002, up=(1, 0, 0)), color=col)
    bw = x1 + fx - 0.012
    n = max(3, round((2 * fz) / 0.12))
    for i in range(n):
        dz = (2 * fz + 0.012) / n
        k.add('oak', box(bw, 0.016, dz - 0.003, 0.0015, 1), at=((x1 - fx) / 2, ys + s * 0.4 + 0.0082, -fz - 0.006 + dz * (i + 0.5)), grain='x', color=grey(k.r(0.86, 1.0)))
    y = ys + s * 0.4 + 0.0165
    flat_magazine(k, (x1 - fx) / 2 - bw * 0.12, y, 0.0, 5, 3)
    y2 = flat_magazine(k, (x1 - fx) / 2 - bw * 0.1, y + 0.0056, 0.004, -9, 1)
    # a brass paperweight in the shape of the brand cube
    k.add('brass', box(0.034, 0.034, 0.034, 0.002, 2), at=((x1 - fx) / 2 - bw * 0.08, y2 + 0.017, -0.02), rot=(0, 24, 0), color=WHITE)


def _ct_stone(k: Kit, w, h, d) -> None:
    """Travertine: a pill-shaped slab on a half drum and a fluted block, parted by brass."""
    col = k.accent(Color(TRAVERTINE)).shade(1.16)
    t = min(0.05, h * 0.16)
    o = rrect(w, d, d / 2 - 0.001, 12)
    k.add('marble', oslab(o, t, 0.005, seg=3), at=(0, h - t / 2, 0), color=col, grain='x')
    b = 0.005
    und = h - t - b
    # brass shadow line
    r = d * 0.36
    x0 = -w / 2 + d * 0.5
    drum = [(x0 + x, y) for x, y in fluted(r, 30, 0.006, 4)]
    k.add('marble', column(drum, und - 0.012, y=0.012), color=col.shade(0.93), grain='y', uv='box')
    k.add('brass', cyl(r - 0.004, b, seg=48, caps='none').move(x0, und + b / 2, 0), color=WHITE)
    k.add('brass', cyl(r - 0.01, 0.012, seg=48, caps='none').move(x0, 0.006, 0), color='#9c9182')
    bw, bd = max(0.12, w - d * 1.1), d * 0.62
    x1 = w / 2 - d * 0.18 - bw / 2
    x1 = max(x1, x0 + r + 0.05 + bw / 2) if x0 + r + 0.05 + bw < w / 2 - 0.05 else x1
    if x1 - bw / 2 > x0 + r + 0.02:
        k.add('marble', column([(x1 + x, y) for x, y in rrect(bw, bd, min(bw, bd) * 0.3, 6)], und - 0.012, y=0.012), color=col.shade(0.86), grain='y', uv='box')
        k.add('brass', column([(x1 + x, y) for x, y in rrect(bw - 0.012, bd - 0.012, min(bw, bd) * 0.28, 6)], b, y=und), color=WHITE, uv='box', grain='x')
        k.add('brass', column([(x1 + x, y) for x, y in rrect(bw - 0.02, bd - 0.02, min(bw, bd) * 0.27, 6)], 0.012), color='#9c9182', uv='box', grain='x')
    else:
        k.add('marble', cyl(0.03, und, seg=20).move(w / 2 - d * 0.3, und / 2, 0), color=col.shade(0.86))


def _ct_lacquer(k: Kit, w, h, d) -> None:
    """1970s moulded pedestal: a lacquered ring round a smoked-glass well where the magazines live."""
    col = k.accent('#c8571f', '#c8571f', '#c8571f', '#c8571f')
    n = 64
    o = np.array(superellipse(w, d, 3.2, n))

    def ring(ins, y):
        q = inset(o, ins)
        return np.stack([q[:, 0], np.full(n, y), -q[:, 1]], 1)

    def foot(f, y):
        return np.stack([o[:, 0] * f, np.full(n, y), -o[:, 1] * f], 1)
    th = 0.075
    rim = min(0.12, d * 0.2)
    # outer skin: foot flare → waist → bowl (one smooth curve), then the rolled rim and the lip of the well
    prof = catmull([(0.6, 0.0), (0.605, 0.012), (0.55, 0.05), (0.475, h * 0.28), (0.455, h * 0.46), (0.5, h * 0.62), (0.66, h * 0.735), (0.86, h - th * 0.95)], 3)
    R = [foot(float(f), max(0.0, float(y))) for f, y in prof]
    R += [ring(0.0, h - th * 0.52), ring(0.003, h - th * 0.32), ring(0.012, h - th * 0.14), ring(0.028, h - 0.003), ring(0.044, h), ring(rim - 0.022, h), ring(rim - 0.01, h - 0.002), ring(rim - 0.006, h - 0.006), ring(rim - 0.006, h - 0.011)]
    k.add('gloss', loft(R, caps=False, sharp=60)._like(uv=None), color=col, uv='box')
    q = inset(o, rim - 0.0045)
    k.add('clear', fan(np.stack([q[:, 0], np.full(n, h - 0.0015), -q[:, 1]], 1), (0.6,)), color=(0.035, 0.028, 0.02), cull=False)
    well = [ring(rim - 0.006, h - 0.011), ring(rim + 0.012, h - 0.02), ring(rim + 0.03, h - 0.085)]
    k.add('gloss', loft(well, caps=False, sharp=50)._like(uv=None), color=col.shade(0.9), uv='box')
    k.add('gloss', fan(well[-1], (0.6,)), color=col.shade(0.9), uv='box')
    y = h - 0.085
    if min(w, d) > 0.42:
        flat_magazine(k, -w * 0.13, y, 0.0, 14, 5, 0.19, 0.25)
        y2 = flat_magazine(k, w * 0.12, y, 0.012, -8, 6, 0.19, 0.25)
        flat_magazine(k, w * 0.1, y2, 0.0, 9, 1, 0.19, 0.25)


def _ct_ply(k: Kit, w, h, d) -> None:
    """Flat-pack in the literal sense: birch ply ribs slotted together under a laminate top."""
    col = k.accent('#e4572e', '#e4572e', '#e4572e', '#e4572e', '#2f56b0')
    t = 0.021
    ply = {s: 'ply' for s in ('px', 'nx', 'pz', 'nz')}
    k.add('paint', slab(w, 0.0016, d, 0.035, 0.0006, cseg=6), at=(0, h - 0.0008, 0), color=col, uv='box')
    k.add('birch', slab(w, t, d, 0.035, 0.0, cseg=6), at=(0, h - 0.0016 - t / 2, 0), grain='x', faces=ply)
    und = h - 0.0016 - t
    p = 0.018

    def rib(L, ax: str, at: float, rise: float, tuck: float) -> None:
        """Rib standing on edge, cut out into two splayed feet."""
        foot = min(0.075, L * 0.16)
        top_ = und * rise
        rad = min(0.07, und * 0.3)
        o = [(-L / 2, 0), (-L / 2 + foot, 0), (-L / 2 + tuck + foot * 1.25, top_), (L / 2 - tuck - foot * 1.25, top_), (L / 2 - foot, 0), (L / 2, 0), (L / 2 - tuck, und), (-L / 2 + tuck, und)]
        g = prism(round_poly(o, [0.008, 0.008, rad, rad, 0.008, 0.008, 0, 0], 5), p, 0.0006, 1)
        if ax == 'x':
            k.add('birch', g, at=(0, 0, at), grain='x', faces={s: 'ply' for s in ('px', 'nx', 'py', 'ny')})
        else:
            k.add('birch', g.rot(y=90), at=(at, 0, 0), grain='z', faces={s: 'ply' for s in ('pz', 'nz', 'py', 'ny')})
    for sz in (-1, 1):
        rib(w - 0.07, 'x', sz * (d / 2 - 0.13), 0.74, 0.07)
    for sx in (-1, 1):
        rib(d - 0.04, 'z', sx * (w / 2 - 0.2), 0.66, 0.05)
    # shelf board resting in the notches, wedge pegs
    ys = und * 0.42
    k.add('birch', box(w - 0.4 - p, 0.012, d - 0.12, 0.0006, 1), at=(0, ys, 0), grain='x', faces=ply)
    for sx in (-1, 1):  # tenons through the cross ribs, wedged from outside
        for sz in (-0.5, 0.5):
            k.add('birch', box(0.05, 0.012, 0.05, 0.0006, 1), at=(sx * (w / 2 - 0.2 + 0.03), ys, sz * (d - 0.32)), grain='x', faces=ply)
            k.add('walnut', box(0.011, 0.036, 0.022, 0.002, 1), at=(sx * (w / 2 - 0.2 + p / 2 + 0.013), ys + 0.004, sz * (d - 0.32)), rot=(0, 0, sx * 5), grain='y')
    y = ys + 0.0065
    a = flat_magazine(k, -w * 0.09, y, 0.0, 4, 4)
    flat_magazine(k, -w * 0.07, a, 0.004, 21, 2)


@kind('coffeeTable', budget=10000)
def coffee_table(k: Kit) -> None:
    """0 walnut boat table, cord shelf (`color` = cord): 101, 109 · 1 marble on welded steel (`color` = steel): 102, 106,
    110 · 2 travertine plinths (`color` = stone): 106, 109, 110 · 3 lacquered 1970s pedestal (`color` = lacquer): 103, 108 ·
    4 slotted birch ply (`color` = laminate): 102, 108. The top is always flush with the box: things stand on it."""
    fn = (_ct_midcentury, _ct_loft, _ct_stone, _ct_lacquer, _ct_ply)[k.v % 5]
    k.gap = 0.022
    with k.frame(at=(0, k.y0, 0), rot=(0, 90 if k.d > k.w * 1.15 else 0, 0)):
        fn(k, max(k.w, k.d) if k.d > k.w * 1.15 else k.w, k.h, min(k.w, k.d) if k.d > k.w * 1.15 else k.d)


# ═════════════════════════════ side table ═════════════════════════════

def _round(w, d, n=40):
    return ellipse(w, d, n)


def _st_midcentury(k: Kit, w, h, d) -> None:
    """Three walnut legs, a raised rim, a lacquered inlay and a small shelf turned between the legs."""
    col = k.accent(C.teal_deep)
    o = _round(w, d, 44)
    R = rings_of(o, ((0.022, h - 0.03), (0.004, h - 0.021), (0, h - 0.012), (0.0015, h - 0.003), (0.004, h), (0.009, h - 0.001), (0.0115, h - 0.0075)))
    k.add('walnut', loft(R, caps=False, sharp=60)._like(uv=None), grain='x', uv='box')
    k.add('gloss', fan(R[-1] * np.array([1.001, 1, 1.001]), (0.6,)), color=col, uv='box')
    k.add('walnut', fan(R[0], (0.5,), up=False), grain='x', uv='box')
    und = h - 0.03
    rr = min(w, d) / 2
    top, bot = rr * 0.5, rr * 0.93
    ys = und * 0.42
    for i in range(3):
        a = (90 + 120 * i) * DEG
        ca, sa = math.cos(a), math.sin(a)
        tl = math.degrees(math.atan((bot - top) / und))
        with k.frame(at=(ca * top * w / min(w, d), und + 0.002, sa * top * d / min(w, d))):
            hw.turned_leg(k, und + 0.002, 0.0145, 0.009, tilt=(tl * ca, tl * sa), seg=14)
    f = top + (bot - top) * (1 - ys / und)
    k.add('walnut', oslab(_round(2 * f + 0.012, 2 * f + 0.012, 32), 0.013, 0.003, scales=(0.5,)), at=(0, ys, 0), grain='x', uv='box')
    flat_magazine(k, 0.0, ys + 0.007, 0.004, 28, 3, min(0.15, f * 1.05), min(0.2, f * 1.4), 0.006)


def _st_cee(k: Kit, w, h, d) -> None:
    """C-shaped steel table that slides over a sofa seat; cork tray, a carrying slot."""
    col = k.accent(BLACK_STEEL)
    o = rrect(w, d, min(w, d) * 0.16, 7)
    # tray: folded lip and a cork inlay
    R = rings_of(o, ((0.002, h - 0.017), (0, h - 0.014), (0, h - 0.002), (0.001, h), (0.003, h), (0.004, h - 0.002), (0.004, h - 0.0075)))
    k.add('paint', loft(R, caps=False, sharp=40)._like(uv=None), color=col, uv='box')
    k.add('cork', fan(R[-1], (0.6,)), color=grey(1.0), uv='box')
    k.add('paint', fan(R[0], (0.5,), up=False), color=col, uv='box')
    # post: two flat bars bolted together, foot plate
    zp = -d / 2 + 0.05
    und = h - 0.017
    for sx in (-1, 1):
        k.add('paint', sweep(rrect(0.034, 0.008, 0.0015, 1), fillet([(sx * 0.055, und - 0.004, d * 0.18), (sx * 0.055, und - 0.004, zp), (sx * 0.055, 0.016, zp), (sx * 0.055, 0.016, d * 0.2)], 0.03, 5), up=(0, 1, 0)), color=col)
        with k.frame(at=(sx * 0.055, und - 0.0085, d * 0.1), rot=(90, 0, 0)):
            hw.screw(k, 0.0045)
        for y in (h * 0.3, h * 0.72):
            with k.frame(at=(sx * 0.055, y, zp + 0.0042)):
                hw.screw(k, 0.004, 'hex')
    for y in (h * 0.3, h * 0.72):
        k.add('paint', box(0.14, 0.028, 0.006, 0.0012, 1), at=(0, y, zp - 0.0072), color=col)
    q = rrect(w * 0.94, d * 0.94, min(w, d) * 0.15, 6)
    k.add('paint', oslab(q, 0.011, 0.002, scales=(0.6,), bottom=False), at=(0, 0.0075, 0), color=col, uv='box')
    k.add('rubber', column(inset(q, 0.004), 0.002), color=C.rubber)
    text(k, 'THIS IS NOT A STAGING AREA', 0.0085, (0, 0.0132, d * 0.36), (-90, 0, 0), color='#d8d2c4', maxw=w * 0.6)


def _st_stone(k: Kit, w, h, d) -> None:
    """Fluted stone drum, brass collar, thin top."""
    col = k.accent(Color(TRAVERTINE)).shade(1.16)
    t = 0.02
    o = _round(w, d, 56)
    k.add('marble', oslab(o, t, 0.004, under=(0.006, 0.005), seg=3), at=(0, h - t / 2, 0), color=col, grain='x', uv='box')
    s = np.array([w, d]) / min(w, d)
    r = min(w, d) / 2
    n = max(16, round(TAU * r * 0.82 / 0.045))
    f = np.array(fluted(r * 0.82, n, 0.009, 5, convex=False)) * s
    body = h - t - 0.03
    k.add('marble', column(f, body - 0.03, y=0.03, profile=[(0, 1.0), (0.5, 0.965), (1, 1.0)], sharp=28), color=col.shade(0.92), grain='y', uv='box')
    k.add('marble', fan(np.column_stack([f[:, 0], np.full(len(f), body), -f[:, 1]]), (0.8,)), color=col.shade(0.92), uv='box')
    for y0, y1, q in ((0.0, 0.03, 0.845), (body, body + 0.03, 0.75)):
        k.add('brass', column(np.array(_round(2 * r * q, 2 * r * q, 48)) * s, y1 - y0 - 0.0005, y=y0, profile=[(0, 0.985), (0.12, 1.0), (0.88, 1.0), (1, 0.985)]), color=WHITE, uv='box', grain='x')
        if y0 == 0:
            k.add('brass', fan(np.column_stack([np.array(_round(2 * r * q * 0.985, 2 * r * q * 0.985, 48)) * s, np.full(48, y1 - 0.0005)])[:, [0, 2, 1]], (0.9,)), color=WHITE)


def _st_tulip(k: Kit, w, h, d) -> None:
    """Moulded mushroom with a sunk tray."""
    col = k.accent('#c8571f', '#c8571f', '#c8571f', '#c8571f')
    o = np.array(_round(w, d, 48))
    pr = catmull([(0.62, 0.0), (0.625, 0.008), (0.56, 0.028), (0.32, 0.075), (0.2, h * 0.34), (0.2, h * 0.55), (0.34, h * 0.76), (0.72, h * 0.88), (0.95, h - 0.036), (0.995, h - 0.02), (1.0, h - 0.012)], 3)
    R = [np.stack([o[:, 0] * s, np.full(48, max(0.0, y)), -o[:, 1] * s], 1) for s, y in pr]
    R += [np.stack([o[:, 0] * s, np.full(48, y), -o[:, 1] * s], 1) for s, y in ((0.992, h - 0.003), (0.97, h), (0.94, h - 0.001), (0.92, h - 0.006), (0.88, h - 0.011), (0.5, h - 0.012))]
    k.add('gloss', loft(R, caps=False, sharp=70)._like(uv=None), color=col, uv='box')
    k.add('gloss', fan(R[-1], (0.5,)), color=col, uv='box')


def _st_ply(k: Kit, w, h, d) -> None:
    """Bent-ply cube open at the front, a felt pad and a newspaper slot."""
    col = k.accent('#e4572e', '#e4572e', '#e4572e', '#e4572e', '#2f56b0')
    t = 0.015
    r = 0.045
    out, inn = rrect(w, h, r, 6), rrect(w - 2 * t, h - 2 * t, r - t * 0.6, 6)
    g = prism(out, d, 0.0008, 1, holes=[inn])
    k.add('birch', g, at=(0, h / 2, 0), grain='z', faces={'pz': 'ply', 'nz': 'ply'})
    k.add('birch', box(w - 2 * t + 0.002, 0.012, d - 0.02, 0.0005, 1), at=(0, h * 0.62, -0.006), grain='x', faces={'pz': 'ply'})
    k.add('paint', box(w - 2 * t + 0.002, h - 2 * t + 0.002, 0.006), at=(0, h / 2, -d / 2 + 0.03), color=col)
    k.add('felt', slab(w - 0.09, 0.003, d - 0.07, 0.02, 0.001), at=(0, h - 0.0012, 0), color=col)
    y = h * 0.62 + 0.0065
    a = flat_magazine(k, 0.02, y, 0.03, 6, 2)
    flat_magazine(k, 0.0, a, 0.024, -5, 5)
    for i, x in enumerate((-0.09, -0.082, 0.06)):
        magazine(k, 0.2, 0.235, i + 1, at=(x, t + 0.118, 0.045), rot=(0, 90, 0 if i < 2 else 9), t=0.006, sub=False)


@kind('sideTable', budget=5000)
def side_table(k: Kit) -> None:
    """0 walnut tripod, lacquer inlay (`color`): 101, 105, 109 · 1 steel C-table, cork (`color` = steel): 102, 104, 107 ·
    2 fluted stone drum, brass (`color` = stone): 106, 109, 110 · 3 lacquer tulip (`color`): 103, 108 · 4 bent-ply cube
    (`color` = back and pad): 102, 108."""
    fn = (_st_midcentury, _st_cee, _st_stone, _st_tulip, _st_ply)[k.v % 5]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ pouf ═════════════════════════════

def _pf_leather(k: Kit, w, h, d) -> None:
    """Saddle-leather drum: star of eight gores on top, stitched panels round the side, thumb-thick welts."""
    col = k.accent('#8a4f2c')
    n, per = 8, 8
    m = n * per
    e = np.array([w, d]) / 2 - 0.004

    def ring(f, y, seam, fold=0.0, shift=0.0):
        row = []
        for i in range(m):
            u = ((i / per + shift) % 1.0)
            dip = (1 - abs(math.sin(math.pi * u)) ** 0.5)
            a = TAU * i / m
            flat = 1 - 0.012 * (1 + math.cos(a * 2 + 0.7))  # has been sat on more from one side
            q = f * (1 - seam * dip) * flat
            row.append((q * e[0] * math.sin(a), y - fold * dip, q * e[1] * math.cos(a)))
        return row
    lip = h * 0.8
    top = [ring(0.93, lip - 0.028, 0.0), ring(0.95, lip, 0.012), ring(0.97, lip + 0.02, 0.018, 0.003), ring(0.93, h * 0.905, 0.02, 0.006), ring(0.82, h * 0.955, 0.015, 0.009), ring(0.62, h * 0.985, 0.01, 0.011), ring(0.38, h * 0.992, 0.0, 0.012), ring(0.17, h * 0.985, 0.0, 0.01), ring(0.1, h * 0.98, 0.0, 0.004)]
    bot = [ring(0.78, 0.0, 0.0), ring(0.9, 0.012, 0.01, 0, 0.5), ring(0.965, 0.05, 0.022, 0, 0.5), ring(1.0, h * 0.24, 0.026, 0, 0.5), ring(1.0, h * 0.48, 0.027, 0, 0.5), ring(0.985, h * 0.66, 0.024, 0, 0.5), ring(0.95, lip - 0.008, 0.012, 0, 0.5)]
    worn = lambda p, q: 1 - 0.22 * np.clip(1 - (p[:, 1] - k.y0) / 0.07, 0, 1) + 0.12 * np.clip(q[:, 1], 0, 1) ** 2
    for R, c in ((top, col), (bot, col.shade(0.96))):
        k.add('leather', loft(R, caps=False, sharp=80, soft=True), color=c, crevice=1.0, vcol=worn)
    cord = lambda r, y, c: k.add('leather', tube([(r * e[0] * math.sin(TAU * i / 40), y, r * e[1] * math.cos(TAU * i / 40)) for i in range(40)], 0.0058, 6, smooth=0, closed=True), color=c)
    cord(0.952, lip - 0.003, col.shade(0.62))
    cord(0.196, h * 0.983, col.shade(0.62))
    k.add('leather', soft.button(0.052).scale(e[0] / 0.27, 0.42, e[1] / 0.27), at=(0, h * 0.981, 0), color=col.shade(0.92))
    for i in range(n):
        for R, sh, j0 in ((top, 0, 2), (bot, per // 2, 1)):
            q = np.array([R[j][(i * per + sh) % m] for j in range(j0, len(R))])
            q[:, [0, 2]] *= 1.004
            q[:, 1] += 0.0015
            k.add('leather', tube(q, 0.0026, 4, smooth=0, caps=None), color=col.shade(0.62), crevice=0.5)
        # saddle stitch on both sides of the top seams
        a = TAU * i / n
        for s_ in (-1, 1):
            for t in np.linspace(0.24, 0.86, 9):
                x, z = t * e[0] * math.sin(a), t * e[1] * math.cos(a)
                off = s_ * 0.0085
                y = float(np.interp(t, [0.1, 0.17, 0.38, 0.62, 0.82, 0.93], [h * 0.98, h * 0.985, h * 0.992, h * 0.985, h * 0.955, h * 0.905])) - 0.0085
                k.add('fabric', plane(0.0024, 0.011, axis='y'), at=(x + off * math.cos(a), y + 0.0028, z - off * math.sin(a)), rot=(4 + 34 * max(0, t - 0.6), math.degrees(a), 0), color='#d8bd8c', cull=False, crevice=0)


def _pf_drum(k: Kit, w, h, d) -> None:
    """Velvet drum with vertical channels, corded edges and a brass plinth."""
    col = k.accent('#7a1f2b', '#7a1f2b')
    r = min(w, d) / 2
    s = np.array([w, d]) / (2 * r)
    n = max(14, round(TAU * r / 0.075))
    y0 = 0.03
    top = 0.085
    def ring(q, y, dep):
        o = np.array(fluted(q, n, dep, 6)) * s
        return np.stack([o[:, 0], np.full(len(o), y), -o[:, 1]], 1)
    H = h - top - y0
    side = [ring(r - 0.014, y0, 0.012), ring(r - 0.004, y0 + 0.012, 0.016)] + [ring(r - 0.002 * abs(f - 0.5), y0 + 0.012 + (H - 0.024) * f, 0.018) for f in (0.12, 0.35, 0.65, 0.88)] + [ring(r - 0.004, y0 + H - 0.012, 0.016), ring(r - 0.014, y0 + H, 0.012)]
    k.add('velvet', loft(side, caps=False, sharp=70, soft=True), color=col, crevice=1.0)
    cord = np.array(_round(2 * r - 0.012, 2 * r - 0.012, 48)) * s
    for y in (y0 + H, y0 + 0.002):
        k.add('velvet', tube([(x, y, z) for x, z in cord], 0.0065, 7, smooth=0, closed=True), color=col.shade(0.6))
    # crowned lid with a sunken button and radiating folds
    m = 48
    R = []
    for q, y in ((1.0, 0.0), (1.012, 0.018), (1.0, 0.044), (0.95, 0.063), (0.84, 0.074), (0.6, 0.083), (0.32, 0.08), (0.14, 0.064), (0.05, 0.05)):
        o = []
        for i in range(m):
            a = TAU * i / m
            fold = 0.006 * math.cos(a * 8) * math.exp(-((q - 0.3) / 0.22) ** 2)
            o.append((q * (r - 0.012) * math.cos(a) * s[0], y0 + H + y + fold, -q * (r - 0.012) * math.sin(a) * s[1]))
        R.append(o)
    k.add('velvet', loft(R, caps=False, sharp=80, soft=True), color=col, crevice=1.0)
    k.add('velvet', soft.button(0.02), at=(0, y0 + H + 0.05, 0), color=col.shade(0.85))
    k.add('brass', column(np.array(_round(2 * r - 0.03, 2 * r - 0.03, 48)) * s, y0), color=WHITE, uv='box', grain='x')
    # a carrying tab, because somebody always moves it
    k.add('leather', sweep(rrect(0.028, 0.004, 0.0015, 1), catmull([(0, y0 + H - 0.002, d / 2 - 0.012), (0, y0 + H + 0.008, d / 2 + 0.003), (0, y0 + H - 0.03, d / 2 + 0.005), (0, y0 + H - 0.06, d / 2 - 0.004)], 4), up=(0, 0, 1)), color='#6b4326')


def _pf_knit(k: Kit, w, h, d) -> None:
    """Hand-knitted ball of thumb-thick wool roving: rows of V stitches, each drawn through the one below, gathered under a button."""
    col = k.accent('#d9cbb0', '#d9cbb0', '#d9cbb0')
    a = np.linspace(-90, 90, 361) * DEG
    prof = np.stack([np.maximum(0, np.cos(a)) ** 0.55 * 0.955, (np.sin(a) * 0.45 + 0.49) * (h - 0.03) + 0.004], 1)  # (share of the half width, y)
    R = np.array([w / 2, d / 2]) - 0.034
    S = np.concatenate([[0], np.cumsum(np.hypot(np.diff(prof[:, 0] * R.mean()), np.diff(prof[:, 1])))])
    k.add('felt', lathe([(float(np.interp(s, S, prof[:, 0])) * 0.93, float(np.interp(s, S, prof[:, 1])) * 0.95 + h * 0.02) for s in np.linspace(0, S[-1], 11)], 24, sharp=80).scale(R[0], 1, R[1]), color=col.shade(0.66), crevice=0)

    def at(s, th):
        c, y = np.interp(s, S, prof[:, 0]), np.interp(s, S, prof[:, 1])
        ds = 1e-3
        dc, dy = np.interp(s + ds, S, prof[:, 0]) - np.interp(s - ds, S, prof[:, 0]), np.interp(s + ds, S, prof[:, 1]) - np.interp(s - ds, S, prof[:, 1])
        up = np.stack([dc * R[0] * np.sin(th), dy, dc * R[1] * np.cos(th)], -1)
        up /= np.maximum(np.linalg.norm(up, axis=-1, keepdims=True), 1e-9)
        t = np.stack([np.cos(th) * R[0], np.zeros_like(th), -np.sin(th) * R[1]], -1)
        t /= np.linalg.norm(t, axis=-1, keepdims=True)
        n = np.cross(up, t)
        n *= np.sign((n * np.stack([np.sin(th), (y - h / 2) / h, np.cos(th)], -1)).sum(-1, keepdims=True))
        return np.stack([c * R[0] * np.sin(th), y, c * R[1] * np.cos(th)], -1), up, t, n
    big = max(1.0, float(R.mean()) / 0.25)  # thicker wool on bigger ones
    pitch = 0.066 * big
    pairs = max(8, round(math.pi * R.sum() * 0.93 / (0.15 * big)))
    s0 = float(np.interp(0.02, prof[:181, 1], S[:181])) + pitch * 0.3
    v = np.linspace(0, 1, 6)
    q = np.linspace(-108, 108, 7) * DEG
    s = s0
    while s < S[-1] - pitch * 0.75:
        c = float(np.interp(s + pitch * 0.6, S, prof[:, 0]))
        m = pairs if c > 0.5 else max(5, pairs // 2)
        half = min(TAU * c * R.mean() / m / 2, 0.085 * big)  # room of one leg of the V
        yr = min(0.029 * big, half * 0.375)
        gs = []
        for i in range(m):
            for side in (-1, 1):
                off = side * half * (0.07 + 0.77 * v ** 0.85)  # along the row
                ss = np.minimum(s + v * pitch * 1.8, S[-1] - 0.012)
                th = TAU * i / m + off / np.maximum(np.interp(ss, S, prof[:, 0]) * R.mean(), 0.02)
                P, up, t, n = at(ss, th)
                lift = yr * (-0.95 + 1.35 * np.sin(math.pi * np.clip(v * 1.05, 0, 1)) ** 0.75)
                P = P + n * lift[:, None]
                T = np.gradient(P, axis=0)
                T /= np.linalg.norm(T, axis=1, keepdims=True)
                b = np.cross(n, T)
                rr = yr * (0.6 + 0.5 * np.sin(math.pi * np.clip(v * 0.92 + 0.04, 0, 1)) ** 0.55)
                g = sheet(P[:, None] + (n[:, None] * np.cos(q)[None, :, None] * 0.9 + b[:, None] * np.sin(q)[None, :, None]) * rr[:, None, None], sharp=100, soft=True)
                g.v[:, 1] = np.maximum(g.v[:, 1], 0.0008)  # squashed flat where it sits
                gs.append(g if (g.face_normals()[0] @ n[2]).sum() > 0 else g.flip())
        k.add('felt', join(gs), color=col.shade(k.r(0.93, 1.03)), crevice=1.0)
        s += pitch
    k.add('felt', soft.button(0.052).scale(1, 0.8, 1), at=(0, h - 0.045, 0), color=col.shade(0.92))


def _pf_blocks(k: Kit, w, h, d) -> None:
    """Two wool-felt cushions strapped to a birch tray, slightly out of true."""
    col = k.accent('#d9628c', '#d9628c', '#d9628c', '#d9628c')
    y = 0.0
    k.add('birch', slab(w - 0.03, 0.018, d - 0.03, 0.03, 0.001), at=(0, 0.021, 0), grain='x', faces={s: 'ply' for s in ('px', 'nx', 'pz', 'nz')})
    feet(k, (-w / 2 + 0.06, w / 2 - 0.06), (-d / 2 + 0.06, d / 2 - 0.06), 0.015, 0.012)
    y = 0.03
    H = h - y
    for i, (f, yaw, c) in enumerate(((0.54, 0.0, col), (0.46, 3.5, lin('#f0d9c8')))):
        t = H * f
        s = 0.955 if yaw else 1.0
        q = soft.foam(w * s, t, d * s, corner=0.06, crown=0.012 if i else 0.004, roll=0.03, bulge=0.004, seed=i, wrinkle=0.0016)
        with k.frame(at=(0, y + t / 2, 0), rot=(0, yaw, 0)):
            k.add('felt', q.geo.move(0, 0, 0), color=c, crevice=0.8)
            k.add('felt', q.piping(0.0036, step=0.05), color=c.shade(0.7))
        y += t
    for sx in (-1, 1):  # webbing straps with a brass slide
        x = sx * w * 0.24
        o = 0.0045
        k.add('fabric', sweep(rrect(0.026, 0.0026, 0.0008, 1), fillet([(x, 0.012, -d / 2 + 0.03), (x, 0.012, -d / 2 - o), (x, h + 0.001, -d / 2 - o), (x, h + 0.001, d / 2 + o), (x, 0.012, d / 2 + o), (x, 0.012, d / 2 - 0.03)], 0.02, 4), up=(0, 1, 0)), color='#22344a')
        k.add('brass', prism(rrect(0.04, 0.026, 0.004, 2), 0.003, 0.0006, 1, holes=[rrect(0.028, 0.013, 0.002, 1)]), at=(x, h * 0.42, d / 2 + o + 0.002), color=WHITE)


@kind('pouf', budget=9500)
def pouf(k: Kit) -> None:
    """0 stitched leather (`color`): 101, 105, 109 · 1 channelled velvet drum on brass: 106, 109, 110 · 2 hand-knitted: 101,
    102 · 3 strapped felt blocks (`color` = lower block): 108, 102."""
    k.gap = 0.03
    fn = (_pf_leather, _pf_drum, _pf_knit, _pf_blocks)[k.v % 4]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ bar stool ═════════════════════════════

def _pad(k: Kit, slot, w, d, h, y, col, *, n=40, puff=0.35, welt=0.0042, tuft=False, sag=0.0) -> None:
    """Round or oval stuffed seat: boxed side, crowned top, cords top and bottom. y = its underside."""
    col = lin(col)
    o = np.array(_round(w, d, n))
    m = n
    prof = [(0.965, 0.0), (0.995, h * 0.16), (1.0, h * 0.36), (0.985, h * 0.55), (0.955, h * (1 - puff)), (0.9, h * (1 - puff * 0.55)), (0.72, h * (1 - puff * 0.14)), (0.42, h * (1.0 - sag)), (0.16, h * (1.0 - sag * 1.5 - (0.2 if tuft else 0)))]
    k.add(slot, loft([np.stack([o[:, 0] * f, np.full(m, y + q), -o[:, 1] * f], 1) for f, q in prof], caps=False, sharp=80, soft=True), color=col, crevice=0.8)
    k.add(slot, fan(np.stack([o[:, 0] * 0.16, np.full(m, y + prof[-1][1]), -o[:, 1] * 0.16], 1), ()), color=col)
    for f, q in ((0.968, 0.0), (0.962, h * (1 - puff))):
        k.add(slot, tube([(x * f, y + q, -z * f) for x, z in o], welt, 6, smooth=0, closed=True), color=col.shade(0.62))
    if tuft:
        k.add(slot, soft.button(0.012), at=(0, y + prof[-1][1] - 0.001, 0), color=col.shade(0.8))


def _bs_oak(k: Kit, w, h, d) -> None:
    """Saddle-seat stool: four tapered legs through-wedged into the seat, stretchers, a steel foot rail."""
    col = k.accent('#dcdcdc')
    t = 0.036
    sw, sd = w * 0.9, d * 0.82
    n = 48
    o = np.array(superellipse(sw, sd, 2.7, n))
    R = []
    for f, y in ((0.86, h - t), (0.96, h - t + 0.007), (1.0, h - t * 0.55), (0.995, h - 0.007), (0.97, h - 0.001), (0.9, h - 0.001), (0.7, h - 0.004), (0.4, h - 0.01), (0.15, h - 0.012)):
        ring = np.stack([o[:, 0] * f, np.full(n, y), -o[:, 1] * f], 1)
        if y > h - t * 0.5:  # saddle: high ridge front to back, dished either side
            u = ring[:, 0] / (sw / 2)
            v = ring[:, 2] / (sd / 2)
            ring[:, 1] += np.clip(0.0045 - 0.013 * np.exp(-((np.abs(u) - 0.4) / 0.3) ** 2) * (1 - np.clip(np.abs(v), 0, 1) ** 3) - 0.006 * np.clip(v, 0, 1) ** 2, -0.02, 0.001)
        R.append(ring)
    k.add('oak', loft(R, caps=False, sharp=60)._like(uv=None), color=col, grain='x', uv='box')
    k.add('oak', fan(R[-1], (0.5,)), color=col, grain='x', uv='box')
    k.add('oak', fan(R[0], (0.6,), up=False), color=col, grain='x', uv='box')
    und = h - t
    tx, tz = sw * 0.27, sd * 0.27
    bx, bz = w / 2 - 0.018, d / 2 - 0.018
    P = lambda sx, sz, y: np.array([sx * (bx + (tx - bx) * y / und), y, sz * (bz + (tz - bz) * y / und)])
    for sx in (-1, 1):
        for sz in (-1, 1):
            ax, az = math.degrees(math.atan((bx - tx) / und)), math.degrees(math.atan((bz - tz) / und))
            with k.frame(at=(sx * tx, und + 0.001, sz * tz)):
                hw.turned_leg(k, und - 0.004, 0.0165, 0.0125, slot='oak', color=col, tip=None, tilt=(sx * ax, sz * az), seg=14)
            q = P(sx, sz, 0.0)
            k.add('rubber', cyl(0.0125, 0.006, seg=12).move(q[0], 0.003, q[2]), color=C.rubber)
            top = np.array([sx * tx * 0.96, h - 0.0062, sz * tz * 0.96])  # wedged tenon showing on the seat
            k.add('oak', cyl(0.0140, 0.004, seg=16, caps='top').move(*top), color=col.shade(0.62), grain='z')
            k.add('walnut', box(0.026, 0.0045, 0.0032).move(top[0], top[1] - 0.0002, top[2]), rot=(0, 0, 0), grain='x')
    if h > 0.45:
        y1, y2 = h * 0.3, h * 0.36
        for y, pairs in ((y2, (((-1, -1), (-1, 1)), ((1, -1), (1, 1)))), (y1 + h * 0.12, (((-1, -1), (1, -1)),))):
            for a, b in pairs:
                k.add('oak', rod(P(*a, y), P(*b, y), 0.0095, 12), color=col, uv='keep')
        a, b = P(-1, 1, y1), P(1, 1, y1)
        k.add('paint', rod(a, b, 0.0095, 14), color=BLACK_STEEL)
        for q in (a, b):
            k.add('paint', cyl(0.0185, 0.012, seg=16, bevel=0.002).align(P(int(np.sign(q[0])), 1, 0.4) - P(int(np.sign(q[0])), 1, 0.0), q), color=BLACK_STEEL)
        # the worn middle of the foot rail
        k.add('metal', rod(a + (b - a) * 0.22, a + (b - a) * 0.8, 0.0097, 14), color='#8d9196')
    else:
        for a, b in (((-1, -1), (1, -1)), ((-1, 1), (1, 1))):
            k.add('oak', rod(P(*a, h * 0.4), P(*b, h * 0.4), 0.0085, 10), color=col, uv='keep')


def _bs_brass(k: Kit, w, h, d) -> None:
    """Upholstered swivel stool on four brass legs with a ring to hook one's heels on."""
    col = k.accent('#6d1f2c', C.teal_deep)
    pad = min(0.095, h * 0.28)
    y = h - pad
    _pad(k, 'velvet', w * 0.94, d * 0.94, pad + 0.001, y, col, tuft=True)
    k.add('walnut', oslab(_round(w * 0.9, d * 0.9, 36), 0.016, 0.003, scales=(0.5,)), at=(0, y - 0.008, 0), grain='x', uv='box')
    k.add('paint', cyl(0.07, 0.014, seg=24, bevel=0.002).move(0, y - 0.023, 0), color=BLACK_STEEL)
    k.add('brass', cyl(0.085, 0.006, seg=32, bevel=0.0015).move(0, y - 0.033, 0), color=WHITE)
    yt = y - 0.036
    leg = []
    for i in range(4):
        a = 90 * i * DEG
        c, s = math.cos(a), math.sin(a)
        A, B = np.array([c * 0.088, yt - 0.004, s * 0.088]), np.array([c * (w / 2 - 0.014), 0.012, s * (d / 2 - 0.014)])
        path = fillet([(c * 0.03, yt - 0.004, s * 0.03), tuple(A), tuple(B)], 0.035, 5)
        k.add('brass', tube(path, 0.0095, 12, smooth=0), color=WHITE)
        leg.append((A, B))
        with k.frame(at=(B[0], 0, B[2])):
            hw.glide(k, 0.014, 0.012)
    if h > 0.42:
        yr = h * 0.3
        at_ = lambda q: q[0] + (q[1] - q[0]) * (q[0][1] - yr) / (q[0][1] - q[1][1])
        rx, rz = abs(at_(leg[0])[0]), abs(at_(leg[1])[2])
        k.add('brass', tube([(rx * math.cos(TAU * i / 40), yr, rz * math.sin(TAU * i / 40)) for i in range(40)], 0.0085, 10, smooth=0, closed=True), color=WHITE)
        for q in leg:
            k.add('brass', sphere(0.0125, 10, 6).move(*at_(q)), color='#e8ded0')


def _bs_screw(k: Kit, w, h, d) -> None:
    """Workshop stool: threaded spindle in a cast tripod, a seat polished by four decades of trousers."""
    col = k.accent('#4f6b5c', '#4f6b5c', '#4a5a52')
    t = 0.03
    seat = [(0, -t), (w * 0.4, -t), (w * 0.455, -t * 0.72), (w * 0.465, -t * 0.4), (w * 0.455, -0.003), (w * 0.43, 0.0), (w * 0.33, -0.007), (w * 0.14, -0.0105), (0, -0.0105)]
    k.add('oak', lathe(seat, 40, sharp=60)._like(uv=None).scale(1, 1, d / w).move(y=h), color='#c79a66', grain='x', uv='box')
    k.add('oak', cyl(0.004, 0.002, seg=8, caps='top').move(0, h - 0.0098, 0), color='#30261d')
    for i in range(6):
        a = TAU * i / 6 + 0.2
        with k.frame(at=(0.058 * math.cos(a), h - 0.0092, 0.058 * math.sin(a) * d / w), rot=(-90, 0, 0)):
            hw.screw(k, 0.0042, 'flat', color='#8d8a84')
    y1 = h - t
    k.add('paint', lathe([(0, 0), (0.075, 0.0), (0.075, 0.004), (0.04, 0.012), (0.026, 0.03), (0.026, 0.03)], 24, sharp=40).rot(x=180).move(y=y1), color=col)
    # spindle with its thread
    hub = h * 0.47
    k.add('steel', cyl(0.0155, y1 - hub + 0.05, seg=14, caps='none').move(0, (y1 + hub) / 2 - 0.03, 0), color='#9a9a96')
    p = 0.0115
    n = int((y1 - 0.03 - hub - 0.045) / p)
    if n > 2:
        th = [(0.0155 * math.cos(TAU * i / 10), hub + 0.05 + p * i / 10, 0.0155 * math.sin(TAU * i / 10)) for i in range(n * 10)]
        k.add('steel', sweep([(-0.0034, 0.0), (0.0, -0.0036), (0.0034, 0.0), (0.0, 0.0036)], th, up=(0, 1, 0), caps=False, sharp=20), color='#a9a8a2', crevice=0.6)
    # cast hub with a hand wheel nut and three curved legs
    k.add('paint', lathe([(0.02, -0.055), (0.03, -0.05), (0.034, -0.03), (0.03, 0.0), (0.036, 0.028), (0.031, 0.038), (0.018, 0.04)], 24, sharp=40).move(y=hub), color=col)
    wheel = [((0.047 if i % 4 < 2 else 0.041) * math.cos(TAU * i / 24), (0.047 if i % 4 < 2 else 0.041) * math.sin(TAU * i / 24)) for i in range(24)]
    k.add('paint', prism(wheel, 0.011, 0.002, 1).rot(x=90).move(0, hub + 0.047, 0), color='#a7402f')
    R = min(w, d) / 2
    for i in range(3 if h > 0.45 else 4):
        q = 3 if h > 0.45 else 4
        a = 90 + 360 / q * i
        path = catmull([(0.02, hub - 0.004, 0), (R * 0.42, hub - 0.014, 0), (R * 0.7, hub * 0.66, 0), (R * 0.8, hub * 0.25, 0), (1.0 * (R - 0.026), 0.018, 0)], 5)
        with k.frame(rot=(0, -a, 0)):
            k.add('paint', sweep(round_poly([(-0.0075, -0.018), (0.0075, -0.018), (0.0105, 0.0), (0.0075, 0.018), (-0.0075, 0.018), (-0.0105, 0.0)], 0.002, 1), path, up=(0, 1, 0), scale=lambda t: 1.2 - 0.35 * t), color=col)
            k.add('paint', lathe([(0, 0.004), (0.024, 0.004), (0.024, 0.01), (0.013, 0.02), (0, 0.022)], 16, sharp=40).move(R - 0.026, 0, 0), color=col)
            k.add('rubber', cyl(0.023, 0.004, seg=16).move(R - 0.026, 0.002, 0), color=C.rubber)
    if h > 0.45:
        k.add('paint', tube([(R * 0.77 * math.cos(TAU * i / 36), hub * 0.5, R * 0.77 * math.sin(TAU * i / 36)) for i in range(36)], 0.0072, 8, smooth=0, closed=True), color=col.shade(0.9))


def _bs_diner(k: Kit, w, h, d) -> None:
    """Soda-fountain stool: chromed column, ribbed band, vinyl drum seat."""
    col = k.accent('#c8571f', '#c8571f', '#c8571f', '#b8432c')
    r = min(w, d) / 2
    q = lambda f: f * r
    pad = min(0.075, h * 0.24)
    band = min(0.045, h * 0.14)
    y = h - pad
    _pad(k, 'leather', w * 0.95, d * 0.95, pad + 0.001, y, col, puff=0.42, sag=0.02)
    # ribbed chrome band
    pr = [(0.0, y - band - 0.002), (q(0.9), y - band - 0.002)]
    ribs = 5
    for i in range(ribs):
        a, b = y - band + band * i / ribs, y - band + band * (i + 1) / ribs
        pr += [(q(0.925), a + 0.0008), (q(0.955), a + (b - a) * 0.3), (q(0.955), a + (b - a) * 0.7), (q(0.925), b - 0.0008)]
    k.add('chrome', lathe(pr, 40, sharp=40).scale(w / (2 * r), 1, d / (2 * r)), color='#d5d9dd')
    yb = y - band
    k.add('chrome', lathe([(0.0, 0.0), (q(0.98), 0.0), (q(1.0), 0.004), (q(0.985), 0.012), (q(0.7), 0.026), (q(0.36), 0.05), (0.036, h * 0.16), (0.029, h * 0.24), (0.029, yb - 0.05), (0.034, yb - 0.03), (0.075, yb - 0.004), (0.08, yb)], 36, sharp=50).scale(w / (2 * r), 1, d / (2 * r)), color='#d5d9dd')
    k.add('rubber', cyl(q(0.96), 0.003, seg=36, caps='none').move(y=0.0015), color=C.rubber)
    if h > 0.45:
        yr = h * 0.31
        k.add('chrome', torus(q(0.66), 0.0088, 40, 10).move(y=yr), color='#d5d9dd')
        k.add('chrome', cyl(0.036, 0.034, seg=24, bevel=0.004).move(y=yr), color='#c9ced3')
        for i in range(3):
            a = TAU * i / 3 + 0.4
            k.add('chrome', rod((0.03 * math.cos(a), yr, 0.03 * math.sin(a)), (q(0.65) * math.cos(a), yr, q(0.65) * math.sin(a)), 0.006, 8), color='#d5d9dd')


def _bs_ply(k: Kit, w, h, d) -> None:
    """Two crossed birch panels, slotted, a round seat with a coloured face."""
    col = k.accent('#2f56b0', '#2f56b0', '#2f56b0', '#2f56b0', '#2f56b0')
    t = 0.021
    o = _round(w * 0.94, d * 0.94, 60)
    rim = rings_of(o, ((0.0, h - 0.0016), (0.0, h - 0.0006), (0.0006, h)))
    k.add('paint', join([loft(rim, caps=False, sharp=60)._like(uv=None), fan(rim[-1], (0.6,))]), color=col, uv='box')
    side = oslab(o, t, 0.0, scales=(0.6,), top=False)
    k.add('ply', side, at=(0, h - 0.0016 - t / 2, 0), uv='box', grain='x', faces={'ny': 'birch'})
    und = h - 0.0016 - t
    p = 0.018
    for ax in range(2):
        L = (w if ax == 0 else d)
        o2 = [(-L / 2 + 0.002, 0), (-L / 2 + 0.06, 0), (-L * 0.21, und * 0.2), (0.0, und * 0.27), (L * 0.21, und * 0.2), (L / 2 - 0.06, 0), (L / 2 - 0.002, 0), (L * 0.35, und), (-L * 0.35, und)]
        g = prism(round_poly(o2, [0.006, 0.006, 0.07, 0.07, 0.07, 0.006, 0.006, 0, 0], 4), p, 0.0006, 1, holes=[])
        if ax == 0:
            k.add('birch', g, grain='y', faces={s: 'ply' for s in ('px', 'nx', 'py', 'ny')})
        else:
            k.add('birch', g.rot(y=90), grain='y', faces={s: 'ply' for s in ('pz', 'nz', 'py', 'ny')})
    if h > 0.45:
        yr = und * 0.36
        k.add('paint', tube([(w * 0.385 * math.cos(TAU * i / 40), yr, d * 0.385 * math.sin(TAU * i / 40)) for i in range(40)], 0.0075, 9, smooth=0, closed=True), color=col)


@kind('barStool', budget=6000)
def bar_stool(k: Kit) -> None:
    """0 oak saddle stool (`color` stains the oak): 102, 105 · 1 velvet and brass (`color` = seat): 101, 106, 109, 110 · 2 cast-iron
    screw stool (`color` = paint): 102, 104, 107 · 3 chromed diner stool (`color` = vinyl): 103 · 4 slotted birch (`color` = seat
    face and foot ring): 108. Works down to a 30 cm step stool."""
    k.gap = 0.03
    fn = (_bs_oak, _bs_brass, _bs_screw, _bs_diner, _bs_ply)[k.v % 5]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ bench ═════════════════════════════

def _bn_slats(k: Kit, w, h, d) -> None:
    """Oak slats on flat-bar hoops: the gallery bench."""
    col = k.accent(BLACK_STEEL)
    t = 0.032
    n = max(4, round(d / 0.066))
    gap = 0.011
    sw = (d + gap) / n - gap
    for i in range(n):
        z = -d / 2 + sw / 2 + i * (sw + gap)
        k.add('oak', box(w - (0.0 if i % 2 == 0 else 0.0), t, sw, 0.004, 2), at=(0, h - t / 2 - (0.0007 if i in (n // 2, n // 2 - 1) else 0), z), grain='x', color=grey(k.r(0.82, 1.0)))
    legs = max(2, round(w / 1.15) + 1)
    und = h - t
    xs = [-w / 2 + 0.16 + (w - 0.32) * i / (legs - 1) for i in range(legs)]
    for x in xs:
        z = d / 2 - 0.045
        p = [(x, 0.006, -z + 0.03), (x, 0.006, z - 0.03), (x, und - 0.0055, z), (x, und - 0.0055, -z)]
        k.add('paint', sweep(rrect(0.05, 0.01, 0.0015, 1), fillet(p, 0.022, 4, closed=True), closed=True, up=(0, 1, 0)), color=col)
        for i in range(n):
            q = -d / 2 + sw / 2 + i * (sw + gap)
            if abs(q) < z - 0.03:
                with k.frame(at=(x, und - 0.0108, q), rot=(90, 0, 0)):
                    hw.screw(k, 0.0045)
        for s in (-1, 1):
            k.add('rubber', box(0.044, 0.003, 0.04), at=(x, 0.0008, s * (z - 0.07)), color=C.rubber)
    # tie rod with turnbuckle keeps the hoops square
    k.add('paint', rod((xs[0], h * 0.42, 0), (xs[-1], h * 0.42, 0), 0.005, 8), color=col)
    for x in xs:
        k.add('paint', box(0.05, 0.03, 0.006, 0.001, 1).move(x, 0, 0), at=(0, h * 0.42, 0), color=col)
        k.add('paint', rod((x, 0.012, 0), (x, und - 0.01, 0), 0.0045, 8), color=col)
    # a plaque nobody approved
    with k.frame(at=(w * 0.27, h - t / 2, d / 2)):
        k.add('brass', box(0.12, 0.018, 0.0016, 0.0005, 1), at=(0, 0, 0.0008), color=WHITE)
        text(k, 'IN MEMORY OF THE ORIGINAL DEADLINE', 0.0036, (0, 0, 0.0016), color='#2a2118', maxw=0.108, bold=0.01)


def _bn_upholstered(k: Kit, w, h, d) -> None:
    """Channelled pad on a walnut rail and turned legs."""
    col = k.accent('#b5533a', C.teal_deep)
    pad = min(0.12, h * 0.27)
    y = h - pad - 0.0105  # the crown of the cushion meets the top of the box
    n = max(3, round(w / 0.17))
    c = soft.foam(d - 0.008, pad, w - 0.006, corner=0.035, crown=0.022, roll=0.045, channels=n, groove=0.013, wrinkle=0.0016, res=0.05, seed=4)
    q = c.rot(y=90)
    k.add('fabric', q.geo, at=(0, y + pad / 2, 0), color=col, crevice=0.8)
    k.add('fabric', q.piping(0.0042, step=0.05), at=(0, y + pad / 2, 0), color=col.shade(0.62))
    rl = 0.045
    loop = [(-w / 2 + 0.012, 0, -d / 2 + 0.012), (w / 2 - 0.012, 0, -d / 2 + 0.012), (w / 2 - 0.012, 0, d / 2 - 0.012), (-w / 2 + 0.012, 0, d / 2 - 0.012)]
    lp = [(x * (1 - 0.022 / (w / 2)), yy, z * (1 - 0.022 / (d / 2))) for x, yy, z in loop]
    k.add('walnut', sweep(rrect(0.022, rl, 0.003, 2), fillet(lp, 0.03, 4, closed=True), closed=True, up=(0, 1, 0)), at=(0, y - rl / 2 + 0.001, 0))
    k.add('plastic', plane(w - 0.08, d - 0.08, axis='y').flip(), at=(0, y - 0.012, 0), color='#17181a', uv='box')
    legs = max(2, round(w / 1.3) + 1)
    for i in range(legs):
        x = -w / 2 + 0.085 + (w - 0.17) * i / (legs - 1)
        ax = 8 if i == legs - 1 else (-8 if i == 0 else 0)
        for s in (-1, 1):
            with k.frame(at=(x, y - rl * 0.3, s * (d / 2 - 0.075))):
                hw.turned_leg(k, y - rl * 0.3, 0.0175, 0.0105, tilt=(ax, s * 8), seg=16)
    for s in (-1, 1):
        k.add('brass', box(0.0012, 0.0055, d * 0.45, 0.0, 1), at=(s * (w / 2 - 0.0225), y - rl / 2, 0), color=WHITE)


def _bn_stone(k: Kit, w, h, d) -> None:
    """Cast block with a washed shadow gap and a timber seat let into the top."""
    col = k.accent(Color((1.0, 0.947, 0.867))).shade(1.5)
    base = 0.05
    t = h - base
    o = rrect(w, d, 0.03, 4)
    slot = 'concrete'
    # timber inlay covers the left two thirds
    iw, id_ = w * 0.64, d - 0.11
    ix = -w / 2 + 0.055 + iw / 2
    hole = [(ix + x, y) for x, y in rrect(iw + 0.012, id_ + 0.012, 0.006, 2)]
    k.add(slot, loft(rings_of(o, ((0.012, base), (0.002, base + 0.01), (0, base + 0.02), (0, h - 0.008), (0.0025, h - 0.0022), (0.008, h))), caps=False)._like(uv=None), color=col, uv='box', grain='x')
    P, T, lab = planar(inset(o, 0.008), [(hole, 1)], 0.16)
    k.add(slot, Geo(np.column_stack([P[:, 0], np.full(len(P), h), -P[:, 1]]), T[lab == 0].tolist()), color=col, uv='box', grain='x')
    H3 = np.array([(x, h, -y) for x, y in hole])
    k.add(slot, loft([H3 - np.array([0, 0.03, 0]), H3], caps=False).flip()._like(uv=None), color=col.shade(0.7), uv='box')
    k.add(slot, fan(H3 - np.array([0, 0.03, 0]), ()), color=col.shade(0.25), uv='box')
    n = max(3, round(id_ / 0.075))
    g = 0.007
    sw = (id_ + g) / n - g
    for i in range(n):
        k.add('oak', box(iw, 0.026, sw, 0.003, 2), at=(ix, h - 0.0115, -id_ / 2 + sw / 2 + i * (sw + g)), grain='x', color=grey(k.r(0.78, 0.96)))
    # recessed plinth with a strip of light on both long sides
    k.add('paint', box(w - 0.14, base, d - 0.16), at=(0, base / 2, 0), color='#1c1d1f')
    for s in (-1, 1):
        k.add('glow', box(w - 0.2, 0.006, 0.006), at=(0, base - 0.006, s * (d / 2 - 0.075)), color=(5.0, 3.6, 2.1))
    k.add(slot, plane(w - 0.02, d - 0.02, axis='y').flip(), at=(0, base + 0.0005, 0), color=col.shade(0.7), uv='box')
    # cast-in lettering, tie holes
    text(k, 'SIT WITH THE PROBLEM', 0.028, (w / 2 - 0.05, base + t * 0.24, d / 2), color=col.shade(0.42), align='r', slot=slot, face='retro', bold=0.012, track=1.12, maxw=w * 0.32)
    for x in (-w * 0.36, w * 0.02):
        k.add('rubber', disc(0.011, 14, axis='z'), at=(x, base + t * 0.55, d / 2 + 0.0004), color='#5b554c', cull=False, uv='box')


def _bn_civic(k: Kit, w, h, d) -> None:
    """Waiting-room bench of a ministry: oak boards on cast frames, numbered places."""
    col = k.accent('#1f3b30', '#1f3b30', '#1f3b30', '#1f3b30')
    t = 0.028
    for i, (z, sw) in enumerate(((-d * 0.335, d * 0.32), (0.0, d * 0.325), (d * 0.335, d * 0.32))):
        prof = round_poly([(-sw / 2, -t), (sw / 2, -t), (sw / 2, -0.004), (sw / 2 - 0.004, 0), (-sw / 2 + 0.004, 0), (-sw / 2, -0.004)], [0.002, 0.002 if i < 2 else 0.012, 0.004, 0.004, 0.002, 0.002], 2)
        k.add('oak', prism(prof, w, 0.0).rot(y=-90), at=(0, h - (0.003 if i == 1 else 0), z), grain='x', color=lin('#d9a268').shade(k.r(0.8, 0.95)))
    und = h - t
    legs = max(2, round(w / 1.3) + 1)
    for j in range(legs):
        x = -w / 2 + 0.14 + (w - 0.28) * j / (legs - 1)
        L = d / 2 - 0.03
        with k.frame(at=(x, 0, 0)):
            top = und - 0.007
            for s in (-1, 1):
                path = catmull([(0, top, 0), (0, top - 0.004, s * L * 0.5), (0, top - 0.02, s * L * 0.86), (0, und * 0.72, s * L * 0.9), (0, und * 0.42, s * L * 0.62), (0, und * 0.18, s * L * 0.7), (0, 0.022, s * L * 0.98)], 5)
                k.add('paint', sweep(rrect(0.036, 0.012, 0.004, 2), path, up=(0, 1, 0)), color=col)
                k.add('paint', lathe([(0, 0.0), (0.03, 0.0), (0.03, 0.006), (0.018, 0.018), (0, 0.022)], 16, sharp=40).move(0, 0, s * L * 0.98), color=col)
                with k.frame(at=(0.021 * 0, 0.0195, s * L * 0.98), rot=(-90, 0, 0)):
                    hw.screw(k, 0.006, 'hex', color='#a08b5c')
            k.add('paint', tube([(0, und * 0.43 + 0.05 * math.sin(a), 0.062 * math.cos(a)) for a in np.linspace(0, TAU, 25)[:-1]], 0.0062, 8, smooth=0, closed=True), color=col)
            k.add('paint', rod((0, und * 0.43 + 0.05, 0), (0, top, 0), 0.0062, 8), color=col)
            for s in (-1, 1):
                k.add('paint', rod((0, und * 0.43, s * 0.062), (0, und * 0.43, s * L * 0.63), 0.0062, 8), color=col)
        for z in (-d * 0.34, 0, d * 0.34):
            with k.frame(at=(x, h - (0.003 if z == 0 else 0), z), rot=(-90, 0, 0)):
                hw.screw(k, 0.006, 'flat', color='#c0a56a', slot='brass')
    k.add('paint', rod((-w / 2 + 0.14, und * 0.43 - 0.05, 0), (w / 2 - 0.14, und * 0.43 - 0.05, 0), 0.007, 8), color=col)
    places = max(2, round(w / 0.55))
    for i in range(places):
        x = -w / 2 + w * (i + 0.5) / places
        with k.frame(at=(x, h, -d * 0.335), rot=(-90, 0, 0)):
            k.add('brass', prism(ellipse(0.05, 0.032, 20), 0.0012, 0.0004, 1), at=(0, 0, 0.0004), color='#e8ddc8')
            text(k, str(41 + i * (1 if i < places - 1 else 400)), 0.013, (0, 0, 0.001), color='#221c12', face='retro', bold=0.015)
    # the floor is dirty but the ledge is polished: a rail along the front
    k.add('oak', box(w - 0.02, 0.05, 0.018, 0.002, 2), at=(0, und - 0.026, d / 2 - 0.045), grain='x', color='#c9945e')
    text(k, 'YOUR NUMBER WILL BE CALLED EVENTUALLY', 0.0125, (0, und - 0.026, d / 2 - 0.036), color='#1f3b30', face='retro', bold=0.012, maxw=w * 0.6)


def _bn_locker(k: Kit, w, h, d) -> None:
    """Changing-room bench: folded perforated steel on two pedestals bolted to the floor."""
    col = k.accent('#7f8f87', '#7f8f87', '#7f8f87', '#7f8f87', '#c9b23a')
    lip = 0.038
    r = 0.016
    # folded rim: top flange → rounded edge → lip
    o = rrect(w, d, 0.05, 5)
    k.add('paint', loft(rings_of(o, ((0.004, h - lip), (0, h - lip + 0.002), (0, h - r * 0.7), (0.004, h - r * 0.25), (0.012, h), (0.04, h))), caps=False, sharp=60)._like(uv=None), color=col, uv='box')
    P, T, lab = planar(inset(o, 0.04), [], 0.18)
    top = Geo(np.column_stack([P[:, 0], np.full(len(P), h - 0.0004), -P[:, 1]]), T.tolist())
    k.add('perf', top, color=col, uv='box', grain='x', cull=False)
    k.add('paint', top.move(y=-0.02), color=col.shade(0.16), uv='box', cull=False)
    legs = max(2, round(w / 1.4) + 1)
    for i in range(legs):
        x = -w / 2 + min(0.3, w * 0.18) + (w - 2 * min(0.3, w * 0.18)) * i / (legs - 1)
        k.add('paint', cyl(0.03, h - 0.04, seg=20, caps='none').move(x, (h - 0.04) / 2, 0), color=col)
        k.add('paint', box(0.06, 0.006, d * 0.74, 0.001, 1).move(x, h - 0.026, 0), color=col)
        for s in (-1, 1):  # gussets
            k.add('paint', prism([(0.028, 0), (d * 0.34, 0), (0.028, -0.075)], 0.005, 0.0008, 1).rot(y=-90 * s).move(x, h - 0.029, 0), color=col)
        k.add('paint', prism(rrect(0.16, min(0.16, d * 0.5), 0.014, 3), 0.008, 0.0012, 1).rot(x=-90).move(x, 0.004, 0), color=col)
        a = min(0.16, d * 0.5) / 2 - 0.02
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(x + sx * 0.06, 0.008, sz * a), rot=(-90, 0, 0)):
                    hw.screw(k, 0.0075, 'hex', color=ZN)
        ring = [(x + 0.031 * math.cos(q), 0.0085, 0.031 * math.sin(q)) for q in np.linspace(0, TAU, 19)[:-1]]
        k.add('paint', tube(ring, 0.003, 5, smooth=0, closed=True), color=col.shade(0.9))
    text(k, 'NO LYING DOWN. NO LYING.', 0.016, (w * 0.0, h - lip * 0.52, d / 2), color='#1b1c1e', maxw=w * 0.5)


ZN = '#aeb4ba'


@kind('bench', budget=9000)
def bench(k: Kit) -> None:
    """0 oak slats, steel hoops (`color` = steel): 102, 110 · 1 channelled pad on walnut (`color` = cover): 101, 106, 109 ·
    2 cast block, timber inlay, light in the shadow gap (`color` = cast): 104, 106, 110 · 3 1950s ministry bench with numbered
    places (`color` = cast iron): 103, 105 · 4 perforated steel locker bench (`color` = paint): 104, 107."""
    fn = (_bn_slats, _bn_upholstered, _bn_stone, _bn_civic, _bn_locker)[k.v % 5]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ magazine rack ═════════════════════════════

def _mr_ledges(k: Kit, w, h, d) -> None:
    """Leaning steel frame with oak ledges and brass retaining rails."""
    col = k.accent(BLACK_STEEL)
    s = 0.02
    fx = w / 2 - s / 2
    zt, zb = -d / 2 + 0.03, d / 2 - 0.07
    for sx in (-1, 1):
        # side frame: a leaning post, a rear strut, a foot
        k.add('paint', tube_loop([(sx * fx, s / 2 + 0.005, d / 2 - s / 2), (sx * fx, s / 2 + 0.005, -d / 2 + s / 2), (sx * fx, h - s / 2, zt)], (s, s * 0.6), 0.02, 4, closed=False), color=col)
        k.add('paint', hw.rhs((sx * fx, s + 0.003, zb), (sx * fx, h - s * 0.8, zt + 0.003), s * 0.6, s, 0.002, up=(0, 0, 1)), color=col)
        feet(k, (sx * fx,), (-d / 2 + 0.03, d / 2 - 0.03), 0.009, 0.0055)
    k.add('paint', hw.rhs((-fx, h - s / 2, zt), (fx, h - s / 2, zt), s, s * 0.6, 0.002), color=col)
    k.add('paint', hw.rhs((-fx, s / 2 + 0.005, -d / 2 + s / 2), (fx, s / 2 + 0.005, -d / 2 + s / 2), s, s * 0.6, 0.002), color=col)
    tiers = max(2, round((h - 0.12) / 0.32))
    lean = math.degrees(math.atan((zb - zt) / (h - s)))
    y0 = 0.1
    pitch = (h - y0 - 0.03) / tiers
    iw = 2 * fx - s * 0.6 - 0.002
    zat = lambda y: zb + (zt - zb) * (y - s) / (h - s * 1.8)
    mags = 0
    for j in range(tiers):
        y = y0 + pitch * j
        zf = zat(y) + 0.012
        with k.frame(at=(0, y, zf), rot=(-lean, 0, 0)):
            k.add('oak', box(iw, 0.014, 0.058, 0.0015, 1), at=(0, 0, 0.018), grain='x', color=grey(k.r(0.85, 1)))
            k.add('paint', box(iw, min(pitch * 0.72, 0.24), 0.002), at=(0, 0.007 + min(pitch * 0.72, 0.24) / 2, -0.008), color=col.shade(1.1))
            k.add('brass', rod((-iw / 2 + 0.006, 0.052, 0.043), (iw / 2 - 0.006, 0.052, 0.043), 0.0032, 10), color=WHITE)
            for x in (-iw / 2 + 0.012, iw / 2 - 0.012):
                k.add('brass', rod((x, 0.006, 0.043), (x, 0.052, 0.043), 0.0032, 8), color=WHITE)
                k.add('brass', sphere(0.005, 8, 5).move(x, 0.052, 0.043), color=WHITE)
            n = max(1, int(iw / 0.225))
            mh = min(0.262, pitch * 0.86)
            mw = mh * 0.765
            for i in range(n):
                if (j, i) == (1, n - 1) and tiers > 2:  # sold out
                    text(k, 'NEXT ISSUE: NEXT ISSUE', 0.007, (-iw / 2 + iw * (i + 0.5) / n, 0.13, -0.0068), color='#e9e2d2', maxw=mw)
                    continue
                x = -iw / 2 + iw * (i + 0.5) / n + k.r(-0.008, 0.008)
                deep = 2 if (i + j) % 2 == 0 else 1
                for q in range(deep):
                    magazine(k, mw, mh - 0.004 * q, mags + (3 if q == deep - 1 else 0), at=(x + 0.006 * q, 0.007 + mh / 2, 0.0 + 0.009 * q), rot=(-2.5 + 0.9 * q, 0, k.r(-0.8, 0.8)), t=0.006, sub=q == deep - 1) if q == deep - 1 else k.add('paper', box(mw, mh, 0.007), at=(x + 0.004, 0.009 + mh / 2, 0.0), rot=(-3, 0, 0), color='#e4ded0')
                mags += 1


def _mr_newspaper(k: Kit, w, h, d) -> None:
    """Library stand: newspapers on oak sticks, hung in brass forks."""
    col = k.accent('#1f3b30', '#1f3b30')
    post = 0.034
    fx = w / 2 - post / 2
    for sx in (-1, 1):
        k.add('oak', box(post, h - 0.05, post, 0.003, 2), at=(sx * fx, 0.03 + (h - 0.05) / 2, 0), grain='y', color='#d8a873')
        k.add('oak', sphere(0.021, 14, 8).scale(1, 0.8, 1), at=(sx * fx, h - 0.0172, 0), color='#d8a873')
        # sled foot with a brass toe
        prof = round_poly([(-d / 2, 0.006), (d / 2, 0.006), (d / 2, 0.028), (0.04, 0.062), (-0.04, 0.062), (-d / 2, 0.028)], [0.004, 0.004, 0.01, 0.03, 0.03, 0.01], 3)
        k.add('oak', prism(prof, post * 1.05, 0.002, 1).rot(y=-90), at=(sx * fx, 0, 0), grain='z', color='#c9945e')
        feet(k, (sx * fx,), (-d / 2 + 0.03, d / 2 - 0.03), 0.01, 0.006)
    for y, hh in ((h - 0.09, 0.06), (0.12, 0.05)):
        k.add('oak', box(2 * fx - post, hh, 0.02, 0.0025, 2), at=(0, y, 0), grain='x', color='#d8a873')
    text(k, 'YESTERDAY, IN DETAIL', 0.017, (0, h - 0.09, 0.0102), color=col, face='retro', bold=0.012, maxw=w * 0.7)
    text(k, 'YESTERDAY, IN DETAIL', 0.017, (0, h - 0.09, -0.0102), (0, 180, 0), color=col, face='retro', bold=0.012, maxw=w * 0.7)
    n = max(2, round((h - 0.3) / 0.19))
    names = ('THE DAILY STANDUP', 'EVENING MINUTES', 'THE QUARTERLY HOPE', 'MORNING BACKLOG', 'THE LONG READ RECEIPT')
    for i in range(n):
        y = h - 0.17 - 0.052 * i
        z = d / 2 - 0.036 - (d - 0.07) * i / max(1, n - 1)
        for sx in (-1, 1):  # brass fork on a stepped arm
            k.add('brass', sweep(rrect(0.014, 0.0035, 0.001, 1), fillet([(sx * (fx - post / 2 - 0.004), y - 0.016, 0), (sx * (fx - post / 2 - 0.004), y - 0.016, z), (sx * (fx - post / 2 - 0.004), y + 0.012, z + 0.016 * (1 if z > 0 else -1) if abs(z) > 0.03 else z + 0.014)], 0.007, 3), up=(1, 0, 0)), color=WHITE)
        L = 2 * fx - post + 0.026
        k.add('oak', rod((-L / 2, y, z), (L / 2, y, z), 0.0092, 12), color='#b77f4a', uv='keep')
        k.add('brass', cyl(0.0098, 0.018, seg=12, axis='x', bevel=0.002).move(L / 2 - 0.006, y, z), color=WHITE)
        # newspaper: folded over the stick, limp
        pw = L - 0.12 - 0.02 * (i % 2)
        drop = min(0.36, y - 0.14) * k.r(0.9, 1.0)
        rows, cols = 9, 8
        for side in (1, -1):
            P = []
            for r_ in range(rows):
                t = r_ / (rows - 1)
                P.append([(pw * (c / (cols - 1) - 0.5), y + 0.0105 - (drop - (0.012 if side < 0 else 0)) * t - (0.006 * t * math.cos(c * 1.3 + i)), z + side * (0.0112 - 0.0082 * min(1.0, t * 5)) + 0.006 * t * math.sin(c * 0.9 + i * 1.7) + side * 0.004 * t) for c in range(cols)])
            P = np.array(P)[::-1]
            f = sheet(P if side > 0 else P[:, ::-1], sharp=80, soft=True)
            k.add('paper', join([f, f.flip()]), color='#d9d1bd' if i % 2 else '#e6dfcd', uv='box', grain='x', cull=False, crevice=0.5)
            if side > 0 and i == 0 or side < 0 and i == n - 1:
                rot = (0, 0, 0) if side > 0 else (0, 180, 0)

                Z = P[::-1, :, 2]

                def cling(p, side=side):  # follow the sheet (bilinear in its own grid)
                    r_ = np.clip((y + 0.0105 - p[:, 1]) / drop, 0, 0.999) * (rows - 1)
                    c = np.clip(p[:, 0] * side / pw + 0.5, 0, 0.999) * (cols - 1)
                    i0, j0 = r_.astype(int), c.astype(int)
                    fr, fc = r_ - i0, c - j0
                    zz = (Z[i0, j0] * (1 - fc) + Z[i0, j0 + 1] * fc) * (1 - fr) + (Z[i0 + 1, j0] * (1 - fc) + Z[i0 + 1, j0 + 1] * fc) * fr
                    return np.stack([p[:, 0], p[:, 1], zz * side + 0.0014], 1)

                def ink(g, tone='#2a2926'):
                    k.add('paper', g.deform(cling), rot=rot, color=tone, uv='box', cull=False, crevice=0)
                yh = y - 0.045
                g, tw = _lettering(names[i % 5], 'retro', 0.02, 1.0, 0.0, 4)
                q = min(0.026, pw * 0.86 / tw)
                ink(g.scale(q, q, 1).move(-tw * q / 2, yh - q / 2, 0))
                ink(plane(pw * 0.9, 0.0016, 10, 1).move(0, yh - 0.025, 0))
                for c in range(4):
                    cx = -pw * 0.45 + pw * 0.9 * (c + 0.5) / 4
                    for l_ in range(int((drop - 0.12) / 0.0085)):
                        if c in (1, 2) and l_ < 9:
                            continue
                        ink(plane(pw * 0.2 * (0.6 if l_ % 7 == 6 else 1.0), 0.0022, 2, 1).move(cx, yh - 0.038 - l_ * 0.0085, 0))
                # front-page picture: an empty lectern before a rising line
                iw, ih = pw * 0.42, 0.07
                pic, iy = pw * 0.03, yh - 0.076
                P2, T2, lab = planar(rrect(iw, ih), [([(-iw / 2, -ih * 0.3), (-iw * 0.1, -ih * 0.16), (iw * 0.12, ih * 0.1), (iw / 2, ih * 0.42), (iw / 2, -ih / 2), (-iw / 2, -ih / 2)], 1), ([(-pic, -ih / 2), (pic, -ih / 2), (pic * 1.25, ih * 0.02), (-pic * 1.25, ih * 0.02)], 2)], 0.03)
                for q, tone in enumerate(('#b9b3a4', '#6f6b62', '#22211f')):
                    ink(Geo(np.column_stack([P2[:, 0], P2[:, 1] + iy, np.zeros(len(P2))]), T2[lab == q].tolist()), tone)


def _mr_slings(k: Kit, w, h, d) -> None:
    """Walnut ladder frame, saddle-leather slings on brass rods."""
    col = k.accent('#8a4f2c')
    t = 0.022
    fx = w / 2 - t / 2
    for sx in (-1, 1):
        prof = round_poly([(-d / 2, 0.0), (-d / 2 + 0.045, 0.0), (-0.03, h * 0.3), (0.03, h * 0.3), (d / 2 - 0.045, 0.0), (d / 2, 0.0), (0.045, h - 0.012), (0.02, h), (-0.02, h), (-0.045, h - 0.012)], [0.006, 0.006, 0.04, 0.04, 0.006, 0.006, 0.02, 0.012, 0.012, 0.02], 4)
        k.add('walnut', prism(prof, t, 0.0025, 2).rot(y=-90), at=(sx * fx, 0, 0), grain='y')
    slings = max(1, round((h - 0.35) / 0.4))
    m = 0
    for j in range(slings):
        y = h - 0.082 - j * 0.4
        half = min(d / 2 - 0.02, 0.055 + 0.055 * j)
        half = min(half, 0.045 + (d / 2 - 0.045) * (h - y) / h - 0.012)
        L = 2 * fx + t
        for s in (-1, 1):
            k.add('brass', cyl(0.006, L + 0.004, seg=12, axis='x', bevel=0.0015).move(0, y, s * half), color=WHITE)
            for sx in (-1, 1):
                k.add('brass', cyl(0.0105, 0.004, seg=14, axis='x', bevel=0.001).move(sx * (L / 2 + 0.001), y, s * half), color=WHITE)
        dp = 0.24
        a = np.linspace(-1, 1, 13)
        P = []
        for q in a:
            zz = half * math.copysign(abs(q) ** 0.8, q)
            yy = y + 0.0075 - dp * (1 - abs(q) ** 3.2)
            P.append([(x, yy, zz) for x in np.linspace(-fx + t / 2 + 0.02, fx - t / 2 - 0.02, 4)])
        f, rim = moulded(np.array(P)[::-1], 0.004, sharp=80)
        k.add('leather', f, color=col, crevice=0.8)
        k.add('leather', rim, color=col.shade(0.7))
        for s in (-1, 1):  # looped over the rod, stitched
            k.add('leather', cyl(0.0095, 2 * fx - t - 0.04, seg=12, axis='x').move(0, y, s * half), color=col.shade(0.95))
            for x in np.linspace(-fx + 0.05, fx - 0.05, max(6, int(w / 0.03))):
                k.add('fabric', plane(0.012, 0.0022), at=(x, y - 0.0175, s * (half + 0.0004)), rot=(0, 0 if s > 0 else 180, 0), color='#e4d3b0', cull=False, crevice=0)
        n = 4 - j
        for i in range(n):
            z = half * (-0.55 + 1.1 * i / max(1, n - 1))
            magazine(k, 0.21, 0.275, m, at=(k.r(-0.05, 0.05) * w, y - dp + 0.155 + k.r(0, 0.012), z), rot=(-3 + 6 * i / max(1, n - 1), 0, k.r(-2, 2)), t=0.006, sub=i == n - 1)
            m += 1
    k.add('walnut', box(2 * fx - t, 0.05, 0.02, 0.003, 2), at=(0, h * 0.3 + 0.045, 0), grain='x')


def _mr_ply(k: Kit, w, h, d) -> None:
    """Birch zigzag: boards that lean against each other, a coloured back."""
    col = k.accent('#d9628c', '#d9628c', '#d9628c', '#d9628c')
    t = 0.015
    for sx in (-1, 1):
        prof = round_poly([(-d / 2, 0), (d / 2, 0), (d / 2, h * 0.3), (d * 0.1, h), (-d / 2, h)], [0.004, 0.02, 0.05, 0.03, 0.01], 5)
        k.add('birch', prism(prof, t, 0.0006, 1).rot(y=-90), at=(sx * (w / 2 - t / 2), 0, 0), grain='y', faces={s: 'ply' for s in ('pz', 'nz', 'py', 'ny')})
    iw = w - 2 * t
    k.add('paint', box(iw, h - 0.03, 0.008), at=(0, h / 2, -d / 2 + 0.012), color=col)
    tiers = max(2, round((h - 0.1) / 0.3))
    m = 4
    for j in range(tiers):
        y = 0.05 + (h - 0.08) * j / tiers
        ph = (h - 0.08) / tiers
        zf = d / 2 - 0.012 if y + 0.05 < h * 0.3 else d / 2 - 0.012 - (y + 0.05 - h * 0.3) / (h * 0.7) * d * 0.4
        lean = 14
        with k.frame(at=(0, y, zf - 0.034), rot=(-lean, 0, 0)):
            k.add('birch', box(iw, 0.012, 0.05, 0.0006, 1), at=(0, 0, 0.008), grain='x', faces={'pz': 'ply'})
            k.add('birch', box(iw, min(0.24, ph * 0.86), 0.009, 0.0006, 1), at=(0, min(0.24, ph * 0.86) / 2 + 0.006, -0.0125), grain='x', faces={'py': 'ply'})
            k.add('paint', box(iw, 0.034, 0.006, 0.0008, 1), at=(0, 0.012, 0.03), color=col)
            mh = min(0.26, ph * 0.86)
            mw = mh * 0.765
            n = max(1, int(iw / (mw + 0.012)))
            for i in range(n):
                magazine(k, mw, mh, m, at=(-iw / 2 + iw * (i + 0.5) / n, 0.007 + mh / 2, 0.006), rot=(-3, 0, k.r(-1, 1)), t=0.006, sub=j > 0)
                m += 1


@kind('magazineRack', budget=13500)
def magazine_rack(k: Kit) -> None:
    """0 steel, oak ledges, brass rails (`color` = steel): 102, 107, 110 · 1 newspapers on sticks (`color` = lettering): 105 ·
    2 walnut with leather slings (`color` = leather): 101, 106, 109 · 3 birch with a coloured back (`color`): 108, 103.
    1 and 2 are finished on both sides."""
    k.gap = 0.03
    fn = (_mr_ledges, _mr_newspaper, _mr_slings, _mr_ply)[k.v % 4]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ meeting table ═════════════════════════════

def _faceup(P, T, y) -> Geo:
    """Plan triangles (x, −z) → a horizontal sheet at height y."""
    g = Geo(np.column_stack([P[:, 0], np.full(len(P), y), -P[:, 1]]), np.asarray(T).tolist())
    return g.keep_faces(np.ones(len(g.lt), bool))


def _slot_rect(cx, cz, w, d, r=0.004):
    return [(cx + x, -cz + y) for x, y in rrect(w, d, r, 2)]


def power_box(k: Kit, x, y, z, w=0.3, d=0.12, *, slot='metal', col: Col = '#b9bec3', opened=False, cable=True) -> None:
    """Flush table box in a hole of the top (y = its surface, cut the top with _slot_rect): lid with a brush
    slot, or slid half open on its sockets."""
    with k.frame(at=(x, y, z)):
        k.add(slot, prism(rrect(w + 0.004, d + 0.004, 0.005, 2), 0.004, 0.0008, 1, holes=[rrect(w - 0.012, d - 0.012, 0.002, 1)]).rot(x=-90), at=(0, -0.0008, 0), color=col, uv='box', grain='x')
        dw = 0.05
        k.add('plastic', box(w - 0.012, dw, d - 0.012).drop('py').flip(), at=(0, -0.002 - dw / 2, 0), color='#15171a', cull=False, crevice=0)
        lw = (w - 0.014) * (0.56 if opened else 1.0)
        lx = -(w - 0.014) / 2 + lw / 2
        k.add(slot, box(lw, 0.003, d - 0.03, 0.0006, 1), at=(lx, -0.0012, -0.008), color=col, grain='x')
        k.add('rubber', box(lw, 0.003, 0.012), at=(lx, -0.0022, (d - 0.03) / 2 - 0.001), color=C.black)
        if opened:
            for i, sx in enumerate((0.2, 0.36)):
                with k.frame(at=(sx * w, -0.024, 0), rot=(-90, 0, 0)):
                    k.add('plastic', prism(ellipse(0.04, 0.04, 18), 0.006, 0.001, 1, holes=[ellipse(0.032, 0.032, 18)]), color='#e4e2dc', uv='box')
                    k.add('plastic', disc(0.0165, 18, axis='z').move(z=-0.002), color='#8f8d88', cull=False, crevice=0)
                    for q in (-0.0065, 0.0065):
                        k.add('plastic', disc(0.0024, 8, axis='z').move(q, 0, -0.0012), color='#0c0c0d', cull=False, crevice=0)
            if cable:
                hw.cable(k, [(0.36 * w, -0.02, 0.0), (0.36 * w, 0.0005, 0.004), (0.42 * w, 0.0032, 0.05), (0.33 * w, 0.0032, 0.13), (0.55 * w, 0.0032, 0.19), (0.8 * w, 0.0032, 0.16)], 0.0024, '#ece9e2', per=5, seg=6)
                k.add('plastic', box(0.028, 0.0062, 0.0125, 0.002, 1), at=(0.8 * w + 0.012, 0.0036, 0.155), rot=(0, 18, 0), color='#ece9e2')
                k.add('metal', box(0.007, 0.0026, 0.0085), at=(0.8 * w + 0.029, 0.0036, 0.1495), rot=(0, 18, 0), color='#c9ced4')


def _table_cables(k: Kit, x, z, y_top) -> None:
    """The leads of the table boxes gathered in a sleeve down to a floor box."""
    k.add('fabric', tube([(x, y_top, z), (x + 0.012, y_top * 0.7, z + 0.006), (x - 0.006, y_top * 0.35, z), (x + 0.01, 0.03, z + 0.004), (x + 0.05, 0.008, z + 0.02)], 0.011, 8, smooth=5), color='#26282b')
    k.add('metal', slab(0.14, 0.005, 0.14, 0.008, 0.0016), at=(x + 0.09, 0.0025, z + 0.03), color='#9aa0a6', grain='x')


def _mt_boat(k: Kit, w, h, d) -> None:
    """Oak boards, boat-shaped, on blackened steel blades with a spine that hides the cables."""
    col = k.accent(BLACK_STEEL)
    t = 0.036
    o = np.array(boat(w, d, 0.76, 0.05, 16, 0.012))
    top = h - 0.0005
    boxes = [(-w * 0.2, 0.0, False), (w * 0.2, 0.0, True)] if w > 2.2 else [(0.0, 0.0, True)]
    holes = [_slot_rect(x, z, 0.3, 0.12) for x, z, _ in boxes]
    n = max(4, round(d / 0.15))
    if n % 2 == 0:
        n += 1
    bw = d / n
    ease = 0.004
    k.add('oak', oslab(o, t, ease, under=(0.016, 0.014), scales=(0.86,), top=False), at=(0, top - t / 2, 0), grain='x', uv='box', color=grey(0.92))
    strips = [([(-w, -d / 2 + bw * i), (w, -d / 2 + bw * i), (w, -d / 2 + bw * (i + 1)), (-w, -d / 2 + bw * (i + 1))], i + 1) for i in range(n)]
    P, T, lab = planar(inset(o, ease), strips + [(q, 99) for q in holes], 0.17)
    for i in range(1, n + 1):
        k.add('oak', _faceup(P, T[lab == i], top), grain='x', uv='box', color=grey(k.r(0.84, 1.0)).mul(1.0, k.r(0.97, 1.0), k.r(0.92, 1.0)))
        if i < n:  # hairline between the boards
            zj = -(-d / 2 + bw * i)
            half = float(np.interp(abs(zj), [0, d / 2 * 0.76, d / 2], [w / 2 - 0.004, w / 2 - 0.02, w * 0.12]))
            for a, b in ([(-half, half)] if abs(zj) > 0.06 else [(-half, half)]):
                k.add('plastic', plane(b - a, 0.0011, axis='y'), at=((a + b) / 2, top + 0.0002, zj), color='#4a3018', cull=False, crevice=0)
    for x, z, op in boxes:
        power_box(k, x, top, z, opened=op, slot='metal', col='#3b3e42')
    und = top - t
    # blades: folded plate legs, wide at the floor
    legs = 2 if w < 3.6 else 3
    lx = w / 2 - max(0.32, w * 0.16)
    for i in range(legs):
        x = -lx + 2 * lx * i / (legs - 1)
        s = 0 if legs == 3 and i == 1 else (1 if x > 0 else -1)
        for q in ((-1, 1)):
            zt, zb = q * d * 0.2, q * (d * 0.34)
            # box section leg, tapered, leaning outwards
            rings = [[(x + a * f + s * 0.05 * (1 - y / und), y, z + b * f) for a, b in rrect(0.07, 0.03, 0.004, 2)] for y, z, f in ((0.012, zb, 1.0), (und - 0.006, zt, 1.35))]
            k.add('paint', loft(rings, sharp=40).flip()._like(uv=None), color=col)
            k.add('rubber', box(0.06, 0.012, 0.026).move(x + s * 0.05, 0.006, zb), color=C.rubber)
        k.add('paint', box(0.1, 0.006, d * 0.52, 0.001, 1), at=(x, und - 0.003, 0), color=col)
        k.add('paint', box(0.05, 0.05, d * 0.42, 0.002, 1), at=(x, und - 0.034, 0), color=col)
        for z in (-d * 0.23, d * 0.23):
            with k.frame(at=(x + 0.034, und - 0.006, z), rot=(90, 0, 0)):
                hw.screw(k, 0.005)
    k.add('paint', hw.channel(0.16, 0.06, 2 * lx, 0.002, 0.012), at=(0, und - 0.095, 0), color=col)
    _table_cables(k, -lx + 0.09, 0.0, und - 0.08)


def _bookmatch(P, T, lab_leaf, x0, lw, y, angle=34.0) -> list[Geo]:
    """Diamond match: every veneer leaf is the mirror image of its neighbours, on both sides of the centre line."""
    g = _faceup(P, T, y)
    p = g.v[g.lv]
    cen = np.repeat(np.add.reduceat(p, g.ls, axis=0) / g.lt[:, None], g.lt, axis=0)
    i = np.floor((cen[:, 0] - x0) / lw)
    dx = p[:, 0] - x0 - i * lw
    dx = np.where(i % 2 == 0, dx, lw - dx)
    dz = p[:, 2] * np.sign(cen[:, 2])
    c, s = math.cos(angle * DEG), math.sin(angle * DEG)
    return g._like(uv=np.stack([dx * c + dz * s, -dx * s + dz * c], 1))


def _band(o, a: float, b: float, y: float) -> Geo:
    """Flat border strip between two insets of an outline; the grain follows the edge."""
    A, B = rings_of(o, ((a, y), (b, y)))
    n = len(A)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.roll(A, -1, 0) - A, axis=1))])
    V = np.concatenate([A, B])
    F, uv = [], []
    for i in range(n):
        j = (i + 1) % n
        F.append((i, j, n + j, n + i))
        uv += [(L[i], 0.0), (L[i + 1], 0.0), (L[i + 1], b - a), (L[i], b - a)]
    g = Geo(V, F, uv=uv, sharp=40)
    return g if g.face_normals()[0][:, 1].mean() > 0 else g.flip()


def _mt_great(k: Kit, w, h, d) -> None:
    """The great table: diamond-matched walnut field, brass stringing, cross-banded border, reeded drums."""
    col = k.accent('#a9773f', C.brass)  # the metal of plinths and collars
    t = 0.046
    top = h
    m = 80 if w < 4 else 128
    o = np.array(superellipse(w, d, 2.9 if w > d * 1.3 else 2.0, m))
    e = 0.005
    # edge: bullnose above a brass band above a deep undercut
    k.add('walnut', loft(rings_of(o, ((0.0, top - 0.02), (0.0, top - 0.007), (0.0016, top - 0.0022), (e, top))), caps=False, sharp=60)._like(uv=None), grain='x', uv='box')
    k.add('brass', loft(rings_of(o, ((0.003, top - 0.0255), (0.0012, top - 0.0225), (0.0, top - 0.02))), caps=False, sharp=60)._like(uv=None), color=col, uv='box', grain='x')
    k.add('walnut', loft(rings_of(o, ((0.09, top - t), (0.003, top - 0.0255))), caps=False, sharp=60)._like(uv=None), grain='x', uv='box', color=grey(0.85))
    k.add('walnut', fan(rings_of(o, ((0.09, top - t),))[0], (0.6,), up=False), grain='x', uv='box', color=grey(0.7))
    bw = min(0.15, d * 0.12)
    k.add('walnut', _band(o, e, bw, top), color=grey(0.58), cull=False)
    k.add('brass', _band(o, bw, bw + 0.005, top), color=WHITE, cull=False)
    k.add('walnut', _band(o, bw + 0.005, bw + 0.03, top), color=grey(0.24), cull=False)
    k.add('brass', _band(o, bw + 0.03, bw + 0.0325, top), color=WHITE, cull=False)
    inner = inset(o, bw + 0.0325)
    leaves = max(4, 2 * round(w / 1.1))
    lw = w / leaves
    np_ = max(1, round(w / 1.9))
    boxes = [((i - (np_ - 1) / 2) * w / (np_ + 0.35), 0.0) for i in range(np_)]
    cuts = [[(-w / 2 + lw * i, -d), (-w / 2 + lw * i, d)] for i in range(1, leaves)] + [[(-w, 0), (w, 0)]]
    P, T, lab = planar(inner, [(_slot_rect(x, z, 0.3, 0.12), 1) for x, z in boxes], 0.155, cuts)
    k.add('walnut', _bookmatch(P, T[lab == 0], None, -w / 2, lw, top), color=grey(1.22), cull=False)
    for i, (x, z) in enumerate(boxes):
        power_box(k, x, top, z, slot='brass', col=WHITE, opened=i == np_ // 2 and np_ > 1, cable=False)
    # a card frame let into the head of the table
    if w > 2:
        with k.frame(at=(w / 2 - bw * 0.52, top, 0), rot=(-90, 90, 0)):
            k.add('brass', prism(rrect(0.19, 0.036, 0.004, 2), 0.0012, 0.0004, 1), at=(0, 0, 0.0002), color=WHITE)
            text(k, 'EVERYONE IS EQUALLY IN CHARGE', 0.0068, (0, 0, 0.0008), color='#241a10', face='retro', bold=0.012, maxw=0.17)
    # reeded drums
    und = top - t
    drums = 1 if w < 2.1 else 2 if w < 4.4 else 3
    bd = d * 0.46
    bwid = min(bd * (1.5 if drums > 1 or w > d * 1.3 else 1.0), w * 0.38)
    for i in range(drums):
        x = 0.0 if drums == 1 else (-1 + 2 * i / (drums - 1)) * (w / 2 - bwid / 2 - d * 0.2)
        r = 0.5
        ribs = max(28, round(math.pi * (bwid + bd) / 2 / 0.036))
        f = np.array(fluted(r, ribs, 0.018, 4)) * np.array([bwid, bd])
        with k.frame(at=(x, 0, 0)):
            k.add('walnut', column(f, und - 0.09, y=0.06), grain='y', uv='box', color=grey(0.95))
            el = np.array(ellipse(1, 1, 48))
            for y0, hh, s, c in ((0.0, 0.052, 1.045, col), (und - 0.03, 0.024, 1.03, col), (0.052, 0.008, 0.93, lin('#15110d')), (und - 0.036, 0.008, 0.93, lin('#15110d'))):
                k.add('brass' if c is col else 'paint', column(el * np.array([bwid, bd]) * s, hh, y=y0, profile=[(0, 1.0), (0.85, 1.0), (1.0, 0.992)]), color=c, grain='x', uv='box')
                if c is col and y0 == 0:
                    k.add('brass', fan(np.column_stack([el[:, 0] * bwid * s * 0.992, np.full(48, hh), -el[:, 1] * bd * s * 0.992]), (0.85,)), color=c, uv='box')
            k.add('walnut', oslab(el * np.array([bwid * 1.25, bd * 1.25]), 0.012, 0.0, scales=(0.6,), top=False), at=(0, und - 0.0, 0), grain='x', uv='box', color=grey(0.6))


def _mt_marble(k: Kit, w, h, d) -> None:
    """Mirror-matched marble on bronze trumpets."""
    col = k.accent('#f6f3ec')
    t = 0.032
    top = h
    round_ = w < d * 1.25
    o = np.array(_round(w, d, 72) if round_ else rrect(w, d, d / 2 - 0.001, 16))
    k.add('marble', loft(rings_of(o, ((0.018, top - t), (0.004, top - t * 0.62), (0.0, top - t * 0.45), (0.0, top - 0.008), (0.003, top - 0.0022), (0.008, top))), caps=False, sharp=60)._like(uv=None), color=col, grain='x', uv='box')
    k.add('marble', fan(rings_of(o, ((0.018, top - t),))[0], (0.7,), up=False), color=col.shade(0.8), grain='x', uv='box')
    leaves = 1 if round_ or w < 1.6 else 2 * max(1, round(w / 3.4))
    lw = w / leaves
    P, T, lab = planar(inset(o, 0.008), [], 0.16, [[(-w / 2 + lw * i, -d), (-w / 2 + lw * i, d)] for i in range(1, leaves)])
    g = _faceup(P, T, top)
    p = g.v[g.lv]
    cen = np.repeat(np.add.reduceat(p, g.ls, axis=0) / g.lt[:, None], g.lt, axis=0)
    i = np.floor((cen[:, 0] + w / 2) / lw)
    dx = p[:, 0] + w / 2 - i * lw
    dx = np.where(i % 2 == 0, dx, lw - dx)
    k.add('marble', g._like(uv=np.stack([dx + 0.35, p[:, 2]], 1)), color=col, cull=False)
    for i in range(1, leaves):
        x = -w / 2 + lw * i
        half = d / 2 - 0.004 if abs(x) < w / 2 - d / 2 else math.sqrt(max(0, (d / 2) ** 2 - (abs(x) - w / 2 + d / 2) ** 2)) - 0.004
        k.add('brass', plane(0.003, 2 * half, axis='y'), at=(x, top + 0.0003, 0), color=WHITE, cull=False)
    und = top - t
    n = 1 if w < 2.0 else 2 if w < 4.6 else 3
    R = min(d * 0.33, 0.44)
    for i in range(n):
        x = 0.0 if n == 1 else (-1 + 2 * i / (n - 1)) * (w / 2 - d * 0.42)
        sx = 1.35 if n == 1 and w > d * 1.4 else 1.0
        pr = catmull([(R, 0.0), (R * 1.0, 0.006), (R * 0.9, 0.018), (R * 0.45, 0.06), (R * 0.24, 0.17), (R * 0.19, und * 0.5), (R * 0.24, und * 0.74), (R * 0.42, und * 0.92), (R * 0.62, und - 0.012), (R * 0.63, und - 0.002)], 3)
        k.add('metal', lathe([(float(a), max(0.0, float(b))) for a, b in pr], 40, sharp=60, grain='around').scale(sx, 1, 1), at=(x, 0, 0), color='#6b5138')
        k.add('brass', torus(R * 0.985, 0.004, 40, 6).scale(sx, 1, 1), at=(x, 0.006, 0), color=WHITE)
        k.add('brass', torus(R * 0.195, 0.0035, 28, 6).scale(sx, 1, 1), at=(x, und * 0.5, 0), color=WHITE)
    if not round_:
        with k.frame(at=(0, 0, 0)):
            k.add('metal', box(max(0.1, w * 0.4), 0.02, 0.08, 0.002, 1), at=(0, und - 0.011, 0), color='#4b3a2a', grain='x')


def _mt_civic(k: Kit, w, h, d) -> None:
    """Ministry issue: linoleum desk top, oak lipping, tapered legs, drawers nobody has the key to."""
    col = k.accent('#48604f', '#48604f', '#48604f', '#48604f')
    t = 0.032
    o = rrect(w, d, 0.045, 5)
    wood = lin('#d9a268')
    k.add('oak', loft(rings_of(o, ((0.004, h - t), (0.0, h - t + 0.004), (0.0, h - 0.006), (0.0018, h - 0.0018), (0.006, h), (0.026, h))), caps=False, sharp=50)._like(uv=None), color=wood, grain='x', uv='box')
    P, T, lab = planar(inset(o, 0.026), [], 0.17)
    wear = lambda p, q: 1 + 0.16 * np.clip(np.abs(p[:, 2]) / (d / 2), 0, 1) ** 4 * (0.6 + 0.4 * np.sin(p[:, 0] * 5.1))
    k.add('leather', _faceup(P, T, h - 0.0004), color=col, uv='box', cull=False, vcol=wear)
    k.add('oak', fan(rings_of(o, ((0.004, h - t),))[0], (0.7,), up=False), color=wood.shade(0.7), grain='x', uv='box')
    und = h - t
    ins = 0.05
    ap = 0.09
    lx, lz = w / 2 - ins - 0.03, d / 2 - ins - 0.03
    for s in (-1, 1):
        k.add('oak', box(2 * lx, ap, 0.022, 0.002, 2), at=(0, und - ap / 2, s * lz), color=wood.shade(0.94), grain='x')
        k.add('oak', box(0.022, ap, 2 * lz, 0.002, 2), at=(s * lx, und - ap / 2, 0), color=wood.shade(0.94), grain='z')
    pairs = 2 if w < 2.6 else 3 if w < 4.4 else 4
    for i in range(pairs):
        x = -lx + 2 * lx * i / (pairs - 1)
        for s in (-1, 1):
            R = [[(x + a * f, y, s * lz + b * f) for a, b in rrect(0.062, 0.062, 0.007, 3)] for y, f in ((0.036, 0.6), (und - ap - 0.02, 1.0), (und - 0.001, 1.0))]
            k.add('oak', loft(R, sharp=40).flip()._like(uv=None), color=wood.shade(0.9), grain='y', uv='box')
            k.add('brass', loft([[(x + a, y, s * lz + b) for a, b in rrect(q, q, 0.005, 3)] for y, q in ((0.004, 0.035), (0.04, 0.0395))], sharp=40).flip()._like(uv=None), color='#cbbb98')
            k.add('rubber', cyl(0.014, 0.005, seg=10).move(x, 0.0025, s * lz), color=C.rubber)
            for y in (und - 0.028, und - 0.064):
                with k.frame(at=(x, y, s * (lz + 0.0312)), rot=(0, 0 if s > 0 else 180, 0)):
                    k.add('oak', cyl(0.0055, 0.0016, seg=10, axis='z', caps='top'), color=wood.shade(0.5))
    # drawers with cup pulls and card frames
    nd = max(1, round(w / 1.2))
    for s in (-1, 1):
        for i in range(nd):
            x = -lx + 2 * lx * (i + 0.5) / nd
            if pairs % 2 == 1 and abs(x) < 0.2:
                continue
            with k.frame(at=(x, und - ap / 2, s * (lz + 0.011)), rot=(0, 0 if s > 0 else 180, 0)):
                fw = min(0.44, 2 * lx / nd - 0.16)
                k.add('oak', box(fw, ap - 0.022, 0.014, 0.002, 1), at=(0, 0, 0.004), color=wood.shade(k.r(0.93, 1.02)), grain='x')
                cup = [[(q * math.cos(a), 0.012 * q / 0.036 * 1.1 * math.sin(a) + 0.002, z) for a in np.linspace(0, math.pi, 11)] for q, z in ((0.042, 0.0112), (0.04, 0.02), (0.03, 0.029), (0.012, 0.0325), (0.0002, 0.033))]
                k.add('brass', sheet(cup, sharp=70), at=(-fw * 0.0, -0.012, 0), color='#e0d2b4', cull=False)
                k.add('brass', prism(rrect(0.062, 0.024, 0.002, 1), 0.0016, 0.0004, 1, holes=[rrect(0.05, 0.014, 0.001, 1)]), at=(0, 0.016, 0.0116), color='#e0d2b4')
                k.add('paper', plane(0.051, 0.015), at=(0, 0.016, 0.0112), color='#ece2c8', cull=False, crevice=0)
                text(k, ('MINUTES', 'MORE MINUTES', 'REGRETS', 'SPARE KEYS', 'KEY TO DRAWER 4')[(i + (0 if s > 0 else 2)) % 5], 0.0062, (0, 0.016, 0.0113), color='#2a2620', face='mono', bold=0.01, maxw=0.046)
    text(k, 'DEPT. OF WORKS — TABLE, LARGE, 1 OF 1', 0.007, (-w / 2 + 0.03, h - t * 0.5, d / 2), color='#5a3a1d', align='l', face='mono', bold=0.01, maxw=0.24)


def _mt_lacquer(k: Kit, w, h, d) -> None:
    """Burgundy lacquer, a smoked-glass river down the middle, a reeded walnut keel."""
    col = k.accent('#4d1022', '#4d1022', '#4d1022', '#4d1022')
    t = 0.05
    o = np.array(_round(w, d, 72) if w < d * 1.25 else rrect(w, d, d / 2 - 0.001, 16))
    gw = d * 0.17
    q = np.array(rrect(max(0.2, w - d * 0.78), gw * 2, gw * 0.98, 10))
    k.add('gloss', loft(rings_of(o, ((0.07, h - t), (0.012, h - t * 0.66), (0.0, h - t * 0.42), (0.0, h - 0.01), (0.004, h - 0.0028), (0.011, h))), caps=False, sharp=60)._like(uv=None), color=col, uv='box')
    k.add('gloss', fan(rings_of(o, ((0.07, h - t),))[0], (0.7,), up=False), color=col.shade(0.7), uv='box')
    P, T, lab = planar(inset(o, 0.011), [(q, 1)], 0.16)
    k.add('gloss', _faceup(P, T[lab == 0], h), color=col, uv='box', cull=False)
    k.add('brass', loft([np.stack([q[:, 0], np.full(len(q), y), -q[:, 1]], 1) for y in (h - 0.03, h)], caps=False).flip()._like(uv=None), color=WHITE, uv='box')
    k.add('brass', _band(q, 0.0, 0.004, h + 0.0002), color=WHITE, cull=False)
    G = np.stack([q[:, 0], np.full(len(q), h - 0.0015), -q[:, 1]], 1)
    k.add('clear', fan(G, (0.6,)), color=(0.03, 0.024, 0.022), cull=False)
    # under the glass: a felt trough where the previous agenda is still waiting
    k.add('felt', fan(G - np.array([0, 0.03, 0]), (0.6,)), color=col.shade(0.7), uv='box', cull=False)
    k.add('glow', tube([(p[0] * 0.985, h - 0.024, p[2] * 0.94) for p in G], 0.0022, 4, smooth=0, closed=True), color=(1.9, 1.1, 0.6), cull=False)
    for i, x in enumerate(np.linspace(-1, 1, max(1, round(w / 1.4)) + 1) * (w / 2 - d * 0.75) * (0 if w < 1.6 else 1)):
        with k.frame(at=(x, h - 0.0292, 0), rot=(-90, 90 + k.r(-12, 12), 0)):
            k.add('paper', box(0.2, 0.28, 0.0016), color='#efe9dc')
            text(k, ('AGENDA', 'AGENDA (OLD)', 'AGENDA (NEW)', 'NO AGENDA')[i % 4], 0.013, (-0.08, 0.105, 0.0009), color='#2a2620', align='l', maxw=0.16)
            for r_ in range(6):
                k.add('paper', plane(0.16 - 0.03 * (r_ % 3), 0.003), at=(-0.08 + (0.16 - 0.03 * (r_ % 3)) / 2, 0.075 - r_ * 0.022, 0.0011), color='#9a948a', cull=False, crevice=0)
    und = h - t
    kw, kd = max(0.3, w - d * 1.0), d * 0.38
    line = rrect(kw, kd, kd / 2 - 0.001, 10)
    # reeds: walk the keel outline at even steps
    L = np.array(line)
    S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.roll(L, -1, 0) - L, axis=1))])
    ribs = max(24, round(S[-1] / 0.042))
    per = 4
    pts = []
    LL = np.vstack([L, L[:1]])
    for i in range(ribs * per):
        s = S[-1] * i / (ribs * per)
        a = np.array([np.interp(s, S, LL[:, 0]), np.interp(s, S, LL[:, 1])])
        b = np.array([np.interp((s + 0.004) % S[-1], S, LL[:, 0]), np.interp((s + 0.004) % S[-1], S, LL[:, 1])])
        tn = (b - a) / max(1e-9, np.linalg.norm(b - a))
        dep = 0.015 * (1 - math.sin(math.pi * (i % per) / per))
        pts.append(a + np.array([tn[1], -tn[0]]) * -dep)
    k.add('walnut', column(pts, und - 0.06, y=0.055), grain='y', uv='box')
    for y0, hh, g in ((0.0, 0.048, 0.02), (und - 0.012, 0.012, 0.03)):
        big = inset(L, -g)
        k.add('brass', column(big, hh, y=y0), color=WHITE, uv='box', grain='x')
        if y0 == 0:
            k.add('brass', fan(np.column_stack([big[:, 0], np.full(len(big), hh), -big[:, 1]]), (0.9,)), color=WHITE, uv='box')
    k.add('paint', column(inset(L, 0.022), 0.008, y=0.048), color='#130d0c')


@kind('meetingTable', budget=11000)
def meeting_table(k: Kit) -> None:
    """0 oak boat on steel blades (`color` = steel): 101, 102, 110 · 1 the great table, diamond-matched walnut on reeded drums
    (`color` = metal): 109, 101 · 2 mirror-matched marble on bronze trumpets, round when square (`color` = marble): 106, 109,
    110 · 3 1950s linoleum and oak with drawers (`color` = lino): 105, 107, 103 · 4 burgundy lacquer and smoked glass
    (`color` = lacquer): 108. 1‥7 m: pedestals, drawers and table boxes multiply."""
    k.gap = 0.03
    fn = (_mt_boat, _mt_great, _mt_marble, _mt_civic, _mt_lacquer)[k.v % 5]
    swap = k.d > k.w * 1.15
    with k.frame(at=(0, k.y0, 0), rot=(0, 90 if swap else 0, 0)):
        fn(k, k.d if swap else k.w, k.h, k.w if swap else k.d)


# ═════════════════════════════ rug ═════════════════════════════
# Designs are cut into the pile itself (planar(): coloured triangles, no texture), so edges stay sharp at 40 cm and a
# motif keeps its real size on a 2 m and on a 9 m rug. Plan coordinates: x right, y away from the front, metres.

def _rug_midcentury(W, D, r):
    """Cut-paper quarters and leaves in a loose grid."""
    pal = ['#dcc79e', '#2c6460', '#c9573a', '#d99f3a', '#26384d', '#efe5cf', '#7a4a30']
    m = 0.11
    regs = [(rrect(W - 0.1, D - 0.1, 0.01, 2), 4), (rrect(W - 2 * m + 0.03, D - 2 * m + 0.03, 0.01, 2), 5), (rrect(W - 2 * m, D - 2 * m, 0.01, 2), 0)]
    nx, ny = max(2, round((W - 2 * m) / 0.56)), max(2, round((D - 2 * m) / 0.56))
    cx, cy = (W - 2 * m) / nx, (D - 2 * m) / ny
    back = [0, 5, 0, 3, 0, 1, 5, 0, 4, 0, 5, 2]
    fore = [2, 1, 4, 5, 3, 0, 2, 4, 5, 1, 6, 0]
    small = [3, 5, 2, 1, 5, 4, 0, 3, 2, 5, 1, 6]
    q = lambda x0, y0, a0, rx, ry, n=30: [(x0, y0)] + [(x0 + rx * math.cos((a0 + 90 * i / n) * DEG), y0 + ry * math.sin((a0 + 90 * i / n) * DEG)) for i in range(n + 1)]
    for j in range(ny):
        for i in range(nx):
            x0, y0 = -W / 2 + m + cx * i, -D / 2 + m + cy * j
            s = (i * 5 + j * 7 + (i * j) % 3) % 12
            b, f, g = back[s], fore[s], small[s]
            if b:
                regs.append(([(x0, y0), (x0 + cx, y0), (x0 + cx, y0 + cy), (x0, y0 + cy)], b))
            t = (i + 2 * j) % 5
            c = (i + j + i // 2) % 4
            px, py, a0 = ((x0, y0, 0), (x0 + cx, y0, 90), (x0 + cx, y0 + cy, 180), (x0, y0 + cy, 270))[c]
            if t in (0, 3):  # nested quarters
                regs.append((q(px, py, a0, cx * 0.985, cy * 0.985), f))
                regs.append((q(px, py, a0, cx * 0.5, cy * 0.5, 14), g))
            elif t == 1:  # leaf from corner to corner
                a = [(x0 + cx * math.sin(u * 90 * DEG), y0 + cy * (1 - math.cos(u * 90 * DEG))) for u in np.linspace(0, 1, 25)]
                e = [(x0 + cx * (1 - math.cos(u * 90 * DEG)), y0 + cy * math.sin(u * 90 * DEG)) for u in np.linspace(1, 0, 25)]
                lf = a + e[1:-1]
                if c % 2:
                    lf = [(2 * x0 + cx - x, y) for x, y in lf]
                regs.append((lf, f))
            elif t == 2:  # disc and dot
                regs.append(([(x0 + cx / 2 + cx * 0.42 * math.cos(a), y0 + cy / 2 + cy * 0.42 * math.sin(a)) for a in np.linspace(0, TAU, 65)[:-1]], f))
                regs.append(([(x0 + cx * 0.5 + cx * 0.17 * math.cos(a), y0 + cy * 0.42 + cy * 0.17 * math.sin(a)) for a in np.linspace(0, TAU, 41)[:-1]], g))
            else:  # two half arches
                for u, col_ in ((0.0, f), (0.5, g)):
                    regs.append(([(x0 + cx * 0.5 * (1 + math.cos(a)), y0 + cy * (u + 0.49 * math.sin(a))) for a in np.linspace(0, math.pi, 33)], col_))
    return dict(regions=regs, pal=pal, accent=0, slot='boucle', edge=4)


def _step_diamond(cx, cy, a, b, n):
    """Stepped rhombus, half axes a × b, n steps per quarter."""
    pts = []
    for i in range(n):
        pts += [(a * (1 - i / n), b * i / n), (a * (1 - i / n), b * (i + 1) / n)]
    q = pts + [(-x, y) for x, y in pts[::-1]]
    q += [(x, -y) for x, y in q[::-1]]
    out = []
    for p in q:
        p = (cx + p[0], cy + p[1])
        if not out or math.dist(p, out[-1]) > 1e-6:
            out.append(p)
    if math.dist(out[0], out[-1]) < 1e-6:
        out.pop()
    return out


def _rug_kilim(W, D, r):
    """Flat-woven: stepped medallions on madder, sawtooth guard, banded ends."""
    pal = ['#9c3524', '#1f3148', '#d8a03c', '#eadfc4', '#4d6b57', '#5a2c1c', '#c96a3a']
    side = 0.15
    regs = [(rrect(W, D), 5)]
    # bands across the ends
    x = W / 2
    for wd, c in ((0.05, 1), (0.018, 3), (0.05, 4), (0.018, 3), (0.06, 2)):
        for s in (-1, 1):
            a, b = sorted((s * x, s * (x - wd)))
            regs.append(([(a, -D / 2), (b, -D / 2), (b, D / 2), (a, D / 2)], c))
        x -= wd
    n = max(6, round(D / 0.075))
    for s in (-1, 1):  # teeth between the bands and the field
        for i in range(n):
            y0 = -D / 2 + D * i / n
            regs.append(([(s * x, y0), (s * x, y0 + D / n), (s * (x - 0.055), y0 + D / n / 2)], 2 if i % 2 else 3))
    fx, fy = x - 0.07, D / 2 - side
    regs.append((rrect(2 * fx + 0.045, 2 * fy + 0.045), 3))
    regs.append((rrect(2 * fx + 0.02, 2 * fy + 0.02), 1))
    regs.append((rrect(2 * fx, 2 * fy), 0))
    m = max(6, round(2 * fx / 0.085))
    for s in (-1, 1):  # long guards: hooked triangles
        for i in range(m):
            x0 = -fx + 2 * fx * i / m
            p = 2 * fx / m
            y = s * (D / 2 - side + 0.028)
            regs.append(([(x0 + p * 0.08, y), (x0 + p * 0.92, y), (x0 + p * 0.5, y + s * 0.085)], (2, 4, 6)[i % 3]))
    k = max(1, round(2 * fx / (fy * 1.22)))
    p = 2 * fx / k
    for i in range(k):
        cx = -fx + p * (i + 0.5)
        a, b = min(p * 0.49, fy * 1.1), fy * 0.93
        c0 = (1, 4, 1)[i % 3]
        for f, c, st in ((1.0, 3, 9), (0.93, c0, 9), (0.66, 2, 6), (0.58, 0, 6), (0.36, 3, 4), (0.27, 1 if c0 == 4 else 4, 3), (0.1, 2, 1)):
            regs.append((_step_diamond(cx, 0, a * f, b * f, st), c))
        for s in (-1, 1):  # corner birds: small stepped halves between the medallions
            if i < k - 1:
                for f, c in ((1.0, 3), (0.72, 6), (0.36, 1)):
                    regs.append((_step_diamond(cx + p / 2, s * fy * 0.74, 0.13 * f, 0.13 * f, 3), c))
    return dict(regions=regs, pal=pal, accent=0, slot='fabric', edge=5, fringe=True, tone=0.07)


def _rug_contour(W, D, r):
    """Tone on tone: carved contour lines of a hill nobody has climbed yet."""
    regs = []
    c0 = (-W * 0.16, D * 0.06)
    c1 = (W * 0.3, -D * 0.2)
    ph = [r(0, 6.28) for _ in range(6)]

    def blob(c, q, g, n):
        out = []
        for i in range(n):
            a = TAU * i / n
            f = 1 + 0.17 * math.sin(2 * a + ph[0] + g * 0.2) + 0.09 * math.sin(3 * a + ph[1]) + 0.05 * math.sin(5 * a + ph[2] + g)
            out.append((c[0] + q * f * 1.25 * math.cos(a), c[1] + q * f * math.sin(a)))
        return out
    step = 0.115
    R = 0.62 * math.hypot(W, D)
    lv = min(16, int(R / step))
    step = R / lv
    lw = 0.013
    for i in range(lv, 0, -1):
        q = step * i
        n = int(np.clip(q * 130, 48, 190))
        regs.append((blob(c0, q + lw / 2, i * 0.1, n), 1))
        regs.append((blob(c0, q - lw / 2, i * 0.1, n), 0 if i % 4 else 2))
    for i in range(4, 0, -1):
        q = step * i * 0.62
        n = 44
        regs.append((blob(c1, q + lw / 2, 2 + i * 0.1, n), 1))
        regs.append((blob(c1, q - lw / 2, 2 + i * 0.1, n), 0 if i % 2 else 2))
    # the summit is marked, in the only other colour
    regs.append((circle(*c1, 0.022, 10), 3))
    return dict(regions=regs, pal=[1.0, 0.56, 1.16, '#d9a441'], accent=(0, 1, 2), base='#7c8a8c', slot='boucle', edge=1)


def _rug_discs(W, D, r):
    """Overlapping discs; where two meet, the wools mix."""
    d0 = [(-0.30, 0.14, 0.40), (0.03, -0.13, 0.46), (0.33, 0.16, 0.30), (0.20, 0.34, 0.15), (-0.12, 0.36, 0.17), (-0.40, -0.34, 0.16), (0.42, -0.30, 0.20), (-0.17, -0.38, 0.10)]
    f = min(W * 0.62, D * 1.1)
    discs = [(x * W, y * D, s * f) for x, y, s in d0]
    if W > D * 2.2:
        discs += [(-W * 0.42, D * 0.2, f * 0.2), (W * 0.44, D * 0.3, f * 0.12)]
    cols = [lin(c) for c in ('#c9573a', '#2c6460', '#d99f3a', '#26384d', '#7fa9a3', '#d99f3a', '#c78f83', '#2c6460', '#c9573a', '#26384d')]
    return dict(discs=discs, cols=cols, accent=0, pal=['#e9dfca'], slot='boucle', edge=0, lines=0.012)


def _rug_compass(W, D, r):
    """Portolan: rhumb lines run from one great rose to every edge of the known office."""
    pal = ['#1d2c42', '#c39a4e', '#e6d7b2', '#132033', '#7d3a2c']
    regs = []
    b = 0.2
    regs += [(rrect(W, D), 3), (rrect(W - 0.1, D - 0.1), 1), (rrect(W - 0.125, D - 0.125), 3)]
    # rope border
    for along, L, off in ((0, W - 0.14, D / 2 - 0.1), (1, D - 0.14, W / 2 - 0.1)):
        n = max(4, round(L / 0.11))
        for i in range(n):
            u0 = -L / 2 + L * i / n
            p = L / n
            para = [(u0 + p * 0.1, -0.026), (u0 + p * 0.62, -0.026), (u0 + p * 0.9, 0.026), (u0 + p * 0.38, 0.026)]
            for s in (-1, 1):
                regs.append(([(u, s * off + v) if along == 0 else (s * off + v, u) for u, v in para], 1))
    regs += [(rrect(W - 2 * b + 0.1, D - 2 * b + 0.1), 1), (rrect(W - 2 * b + 0.075, D - 2 * b + 0.075), 0)]
    fx, fy = W / 2 - b + 0.0375, D / 2 - b + 0.0375
    R = min(fy * 0.86, fx * 0.86)
    # rhumb lines, clipped to the field
    for i in range(32):
        a = TAU * i / 32
        c, s = math.cos(a), math.sin(a)
        L = min(fx / abs(c) if abs(c) > 1e-6 else 1e9, fy / abs(s) if abs(s) > 1e-6 else 1e9) - 0.02
        if L <= R * 1.02:
            continue
        q = 0.0055 if i % 4 else 0.009
        regs.append(([(R * c - q * s, R * s + q * c), (R * c + q * s, R * s - q * c), (L * c + q * s, L * s - q * c), (L * c - q * s, L * s + q * c)], 1))

    def ring(q):  # chords of 2.5 cm: still round when one kneels on it
        n = int(np.clip(4 * round(TAU * q / 0.1), 48, 240))
        return [(q * math.cos(TAU * i / n), q * math.sin(TAU * i / n)) for i in range(n)]
    regs += [(ring(R), 1), (ring(R - 0.02), 3), (ring(R * 0.84), 1), (ring(R * 0.84 - 0.012), 0)]
    n = 48
    for i in range(n):  # degree ticks
        a = TAU * (i + 0.5) / n
        q0, q1 = R * 0.855, R - 0.035
        da = TAU / n * (0.25 if i % 2 else 0.12)
        if min(abs((a / (TAU / 4)) % 1), 1 - abs((a / (TAU / 4)) % 1)) < 0.12:
            continue
        regs.append(([(q0 * math.cos(a - da), q0 * math.sin(a - da)), (q1 * math.cos(a - da), q1 * math.sin(a - da)), (q1 * math.cos(a + da), q1 * math.sin(a + da)), (q0 * math.cos(a + da), q0 * math.sin(a + da))], 1))

    def star(cx, cy, q, sets):
        for off, k_, wd, ca, cb in sets:
            for i in range(4):
                a = (off + 90 * i) * DEG
                tip = (cx + q * k_ * math.cos(a), cy + q * k_ * math.sin(a))
                for s, col_ in ((1, ca), (-1, cb)):
                    e = a + s * 45 * DEG
                    regs.append(([(cx, cy), tip, (cx + q * wd * math.cos(e), cy + q * wd * math.sin(e))], col_))
    star(0, 0, R * 0.8, ((22.5, 0.62, 0.15, 4, 1), (67.5, 0.62, 0.15, 4, 1), (45, 0.8, 0.17, 1, 3), (0, 1.0, 0.19, 2, 1)))
    regs += [(ring(R * 0.09), 3), (ring(R * 0.07), 1), (ring(R * 0.035), 4)]
    if fx > R * 1.75:  # small roses in the wings of a long rug
        for s in (-1, 1):
            cx = s * (fx + R) / 2 * 1.04
            q = min((fx - R) * 0.42, R * 0.34)
            regs += [([(cx + x, y) for x, y in ring(q)], 1), ([(cx + x, y) for x, y in ring(q * 0.93)], 0)]
            star(cx, 0, q * 0.88, ((45, 0.7, 0.2, 4, 1), (0, 1.0, 0.22, 2, 1)))
    marks = [('Q1', 0, R * 0.92), ('Q3', 0, -R * 0.92), ('Q2', R * 0.92, 0), ('Q4', -R * 0.92, 0)]
    return dict(regions=regs, pal=pal, accent=0, slot='boucle', edge=3, marks=[(s, x, y, R * 0.062) for s, x, y in marks])


def _rug_stripes(W, D, r):
    """Five stripes that come in through one wall, change their mind and leave through another."""
    pal = ['#ead9b4', '#4a2718', '#a83f1c', '#dc7426', '#e6b03a']
    sw = min(0.125, D * 0.062)
    regs = []

    def lane(path_r, n, o0, corner, flip):
        """Bands parallel to an L-shaped path: horizontal in, quarter turn, vertical out."""
        cx, cy = corner
        for i in range(4):
            a, b = path_r + sw * i, path_r + sw * (i + 1)
            f = lambda q: [(-W, cy + q)] + [(cx + q * math.cos(t), cy + q * math.sin(t)) for t in np.linspace(math.pi / 2, 0, n)] + [(cx + q, -D * 2)]
            pts = f(b) + f(a)[::-1]
            if flip:
                pts = [(-x, -y) for x, y in pts]
            regs.append((pts, (1, 2, 3, 4)[i] if o0 == 0 else (4, 3, 2, 1)[i]))
    lane(D * 0.2, 36, 0, (W * 0.08, -D * 0.16), False)
    lane(D * 0.12, 32, 1, (W * 0.22, -D * 0.22), True)
    regs.append((circle(W * 0.32, D * 0.0 - D * 0.24, D * 0.13, 84), 3))
    regs.append((circle(W * 0.32, D * 0.0 - D * 0.24, D * 0.075, 60), 4))
    return dict(regions=regs, pal=pal, accent=0, slot='boucle', edge=1)


def _rug_perspective(W, D, r):
    """A corridor woven flat. Lie down at one end and it is almost deep."""
    pal = ['#e9ddc6', '#24344b', '#cf5f45', '#a8432f', '#8fb3a6', '#e2b04c', '#6f938a']
    b = 0.09
    fx, fy = W / 2 - b, D / 2 - b
    vx, vy = W * 0.09, D * 0.07
    regs = [(rrect(W, D), 1), (rrect(W - 0.09, D - 0.09), 5), (rrect(2 * fx + 0.03, 2 * fy + 0.03), 1), (rrect(2 * fx, 2 * fy), 1)]
    P = lambda x, y, s: (vx + (x - vx) * s, vy + (y - vy) * s)
    steps = [1 / (1 + 0.42 * i) for i in range(9)]
    nf = max(6, 2 * round(W / 0.62))
    for i, (s0, s1) in enumerate(zip(steps, steps[1:])):
        for j in range(nf):  # floor and ceiling
            x0, x1 = -fx + 2 * fx * j / nf, -fx + 2 * fx * (j + 1) / nf
            regs.append(([P(x0, -fy, s0), P(x1, -fy, s0), P(x1, -fy, s1), P(x0, -fy, s1)], 0 if (i + j) % 2 else 1))
            if j % 2 == 0 and j + 1 < nf:
                x1 = -fx + 2 * fx * (j + 2) / nf
                regs.append(([P(x0, fy, s0), P(x1, fy, s0), P(x1, fy, s1), P(x0, fy, s1)], 4 if (i + j // 2) % 2 else 6))
        for sd in (-1, 1):
            regs.append(([P(sd * fx, -fy, s0), P(sd * fx, fy, s0), P(sd * fx, fy, s1), P(sd * fx, -fy, s1)], 2 if (i % 2) ^ (sd > 0) else 3))
            if i % 2 == 0 and i < 6:  # doors along the corridor
                sa, sb = s0 + (s1 - s0) * 0.22, s0 + (s1 - s0) * 0.8
                regs.append(([P(sd * fx, -fy, sa), P(sd * fx, fy * 0.35, sa), P(sd * fx, fy * 0.35, sb), P(sd * fx, -fy, sb)], 5 if sd > 0 else 0))
    s = steps[-1]
    regs.append(([P(-fx, -fy, s), P(fx, -fy, s), P(fx, fy, s), P(-fx, fy, s)], 1))
    q = lambda f, t, c: regs.append(([P(-fx * f, -fy, s), P(fx * f, -fy, s), P(fx * f, fy * t, s), P(-fx * f, fy * t, s)], c))
    q(0.42, 0.5, 5)
    q(0.3, 0.3, 0)
    return dict(regions=regs, pal=pal, accent=2, slot='boucle', edge=1)


def _rug_braided(k: Kit, W, D, t) -> None:
    """Round (or oval) braided rug: one long plait wound round itself."""
    col = k.accent('#b5553a')
    jute, dark = lin('#b99a68'), lin('#2f4a4c')
    big = max(1.0, math.sqrt(W * D / 5.8))  # thicker plaits on big rugs: vertices carry the baked light
    ring = 0.05 * big
    n = max(4, int(min(W, D) / 2 / ring))
    q = min(W, D) / 2 / n
    lx = (W - min(W, D)) / 2
    lz = (D - min(W, D)) / 2

    def pt(r, u):  # stadium of radius r, u = 0‥1 round it (even angular steps on the ends)
        a = TAU * u
        return (math.cos(a) * r + math.copysign(lx, math.cos(a)) * min(1, abs(math.cos(a)) * 6), math.sin(a) * r + math.copysign(lz, math.sin(a)) * min(1, abs(math.sin(a)) * 6))
    parts: dict[int, tuple[list, list]] = {}
    for j in range(n):
        r0, r1 = q * j, q * (j + 1)
        m = max(8, 2 * round(math.pi * (r0 + r1 + (lx + lz)) / (0.09 * big) / 2))
        band = (n - 1 - j)
        c = 1 if band in (1, 2) or band % 7 == 5 else 2 if band % 7 == 3 else 0
        for i in range(m):
            for half, (ra, rb) in enumerate(((r0, (r0 + r1) / 2), ((r0 + r1) / 2, r1))):
                sh = 0.5 if half else 0.0  # two strands leaning against each other
                u = [(i + sh * 0) / m, (i + 1) / m]
                lean = 0.55 / m * (1 if half == 0 else -1)
                key = c * 10 + ((i + half) % 2)
                V, F = parts.setdefault(key, ([], []))
                o = len(V)
                ya, yb = (t - 0.0045, t) if half == 0 else (t, t - 0.0045)
                for (uu, rr, yy) in ((u[0], ra, ya), (u[1], ra, ya), (u[1] + lean, rb, yb), (u[0] + lean, rb, yb)):
                    x, y = pt(max(rr, 1e-4), uu + (0.0 if half == 0 else 0.55 / m))
                    V.append((x, yy, -y))
                F.append((o, o + 1, o + 2, o + 3))
    for key, (V, F) in parts.items():
        c = (jute, col, dark)[key // 10]
        g = Geo(V, F, soft=True, sharp=80).weld(1e-5)
        if g.face_normals()[0][:, 1].mean() < 0:
            g = g.flip()
        k.add('boucle', g, color=c.shade(1.06 if key % 2 else 0.86), uv='box', cull=False, crevice=0)
    O = [pt(q * n - 0.002, i / 72) for i in range(72)]
    k.add('boucle', loft(rings_of(O, ((0.004, 0.0004), (0.0, t * 0.4), (0.002, t * 0.75), (0.008, t - 0.004))), caps=False, sharp=80)._like(uv=None), color=jute.shade(0.8), uv='box', cull=False)


@kind('rug', budget=16000, crevice=0.6)
def rug(k: Kit) -> None:
    """`color` = the ground colour unless noted.
    0 mid-century cut-outs: 101, 102 · 1 kilim with fringe: 102, 105, 103 · 2 carved contour lines, one tone: 101, 106, 109 ·
    3 overlapping discs: 101, 110 · 4 compass with rhumb lines: 109, 106 · 5 1970s turning stripes: 103, 108 · 6 round braided
    (`color` = bands): 102, 101, 110 · 7 woven one-point perspective (`color` = walls): 108, 110."""
    swap = k.d > k.w * 1.02
    W, D, t = (k.d, k.w, k.h) if swap else (k.w, k.d, k.h)
    k.gap = 0.03
    v = k.v % 8
    with k.frame(at=(0, k.y0, 0), rot=(0, 90 if swap else 0, 0)):
        if v == 6:
            _rug_braided(k, W, D, t)
            return
        fr = 0.075 if v == 1 else 0.0
        w = W - 2 * fr - 0.004
        d = D - 0.004
        fn = (_rug_midcentury, _rug_kilim, _rug_contour, _rug_discs, _rug_compass, _rug_stripes, None, _rug_perspective)[v]
        e = 0.008
        s = fn(w - 2 * e, d - 2 * e, k.r)
        base = lin(s.get('base', s['pal'][s['accent']] if isinstance(s['accent'], int) else '#808080'))
        acc = k.accent(Color(base.rgb))
        accents = s['accent'] if isinstance(s['accent'], tuple) else (s['accent'],)
        cols = [acc.shade(c) if i in accents and not isinstance(c, str) else acc if i in accents else lin(c) for i, c in enumerate(s['pal'])]
        # border outline with points every ~20 cm: baked light is stored per vertex
        o = np.array(rrect(w, d, 0.012, 2))
        pts = []
        for a, b in zip(o, np.roll(o, -1, 0)):
            n = max(1, round(np.linalg.norm(b - a) / 0.22))
            pts += [tuple(a + (b - a) * i / n) for i in range(n)]
        inner = inset(pts, e)
        grid = max(0.14, math.sqrt(w * d) / 24)
        ph = [k.r(0, 6.28) for _ in range(4)]
        amp = s.get('tone', 0.045)

        def abrash(p, n_):  # dye lots: soft bands across the weave
            q = p[:, 2] if swap else p[:, 0]
            z = p[:, 0] if swap else p[:, 2]
            return 1 + amp * (np.sin(q * 5.3 + ph[0]) * 0.5 + np.sin(q * 13.1 + ph[1]) * 0.35 + np.sin(z * 3.7 + ph[2]) * 0.3)
        slot = s['slot']
        if 'discs' in s:
            loops = [circle(x, y, q, int(np.clip(q * 220, 48, 180))) for x, y, q in s['discs']]
            P, T, _ = planar(inner, [(c, 1) for c in loops], grid)
            cen = P[T].mean(1)
            ins = np.stack([_inside(cen, [c]) for c in loops], 1)
            code = (ins * (1 << np.arange(len(loops)))).sum(1)
            for c in np.unique(code):
                on = [i for i in range(len(loops)) if c >> i & 1]
                if not on:
                    col = acc
                else:  # the mixed wool of an overlap is a little darker than either
                    rgb = np.mean([s['cols'][i].rgb for i in on], 0) * 0.8 ** (len(on) - 1)
                    col = Color(tuple(float(x) for x in rgb))
                k.add(slot, _faceup(P, T[code == c], t), color=col, uv='box', grain='x', cull=False, crevice=0, vcol=abrash)
        else:
            P, T, lab = planar(inner, s['regions'], grid)
            for i in np.unique(lab):
                k.add(slot, _faceup(P, T[lab == i], t), color=cols[i], uv='box', grain='x', cull=False, crevice=0, vcol=abrash)
        # serged edge
        ec = cols[s['edge']]
        k.add(slot, loft(rings_of(pts, ((0.003, 0.0004), (0.0, t * 0.35), (0.0008, t * 0.7), (0.004, t * 0.94), (e, t))), caps=False, sharp=85)._like(uv=None), color=ec.shade(0.8), uv='box', cull=False, crevice=0)
        for m, x, y, hh in s.get('marks', ()):
            text(k, m, hh, (x, t + 0.0004, -y), (-90, 0, 0), color=cols[2], slot=slot, face='retro', bold=0.02, res=3)
        if fr:  # knotted warp ends
            step = max(0.0135, d / 190)
            n = int((d - 0.02) / step)
            for sx in (-1, 1):
                gs = []
                for i in range(n):
                    z = -d / 2 + 0.01 + (d - 0.02) * (i + 0.5) / n
                    L = fr * k.r(0.8, 0.97)
                    sw = k.r(-0.012, 0.012)
                    x0 = w / 2 - 0.006
                    p = [(sx * x0, t * 0.55, z), (sx * (x0 + 0.014), 0.0052, z), (sx * (x0 + 0.05), 0.0036, z + sw * 0.5), (sx * (x0 + L), 0.0026, z + sw)]
                    gs.append(sweep([(-0.5, -0.35), (0.5, -0.35), (0.0, 0.65)], p, up=(0, 1, 0), caps=False, sharp=80, scale=lambda u: 0.0062 if u < 0.05 else 0.0072 if u < 0.25 else 0.0058 if u < 0.75 else 0.0092)._like(uv=None))
                k.add('felt', join(gs), color='#dccfae', uv='box', cull=False, crevice=0)


# ═════════════════════════════ reception ═════════════════════════════

def brand_mark(k: Kit, s: float, at=(0, 0, 0), *, slot='brass', color: Col = WHITE, lw=0.09, t=0.004) -> None:
    """The house mark: a square seen in perspective (a frame, its smaller self, four receding edges)."""
    with k.frame(at=at):
        w = s * lw
        o, i = 0.5 * s, 0.24 * s
        cx, cy = 0.07 * s, 0.05 * s
        sq = lambda q, c=(0, 0): [(c[0] - q, c[1] - q), (c[0] + q, c[1] - q), (c[0] + q, c[1] + q), (c[0] - q, c[1] + q)]
        k.add(slot, prism(sq(o), t, t * 0.2, 1, holes=[sq(o - w)]).drop('nz'), at=(0, 0, t / 2), color=color, uv='box', grain='x')
        k.add(slot, prism(sq(i, (cx, cy)), t, t * 0.2, 1, holes=[sq(i - w * 0.7, (cx, cy))]).drop('nz'), at=(0, 0, t / 2), color=color, uv='box', grain='x')
        for sx in (-1, 1):
            for sy in (-1, 1):
                a, b = np.array([sx * (o - w * 0.8), sy * (o - w * 0.8), t * 0.45]), np.array([cx + sx * (i - w * 0.2), cy + sy * (i - w * 0.2), t * 0.45])
                k.add(slot, hw.rhs(a, b, w * 0.55, t * 0.8, 0, up=(0, 0, 1)), color=color, uv='box', grain='x')


def pslab(outline, t: float, ease=0.003, spacing=0.26, under=0.0) -> tuple[Geo, Geo]:
    """Slab of any (also concave) outline, centred in y: (rim and underside, top)."""
    o = np.asarray(outline, float)
    R = rings_of(o, ((under or 0.0008, -t / 2), (0.0, -t / 2 + (under or 0.0008)), (0.0, t / 2 - ease), (ease * 0.3, t / 2 - ease * 0.3), (ease, t / 2)))
    P, T, _ = planar(inset(o, ease), [], spacing)
    P2, T2, _ = planar(inset(o, under or 0.0008), [], spacing * 2)
    return join([loft(R, caps=False)._like(uv=None), _faceup(P2, T2, -t / 2).flip()._like(uv=None)]), _faceup(P, T, t / 2)._like(uv=None)


def _ushape(w, d, r, ledge, side, rb=0.004):
    """Plan of a counter ring: round outer front corners, open at the back (plan y = −z, front is negative)."""
    outer = [(-w / 2, d / 2), (-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2)]
    rr = max(0.012, r - side)
    inner = [(w / 2 - side, d / 2), (w / 2 - side, -d / 2 + ledge), (-w / 2 + side, -d / 2 + ledge), (-w / 2 + side, d / 2)]
    return round_poly(outer + inner, [rb, r, r, rb, rb, min(rr, 0.12), min(rr, 0.12), rb], 10)


def _outer_path(w, d, r, n=10) -> np.ndarray:
    """Open polyline of the visitor side: back left → front → back right (x, z)."""
    p = [(-w / 2, -d / 2)] + [(-w / 2 + r - r * math.cos(a), d / 2 - r + r * math.sin(a)) for a in np.linspace(0, math.pi / 2, n)] + [(w / 2 - r + r * math.sin(a), d / 2 - r + r * math.cos(a)) for a in np.linspace(0, math.pi / 2, n)] + [(w / 2, -d / 2)]
    return np.array(p)


def _along(path: np.ndarray, step: float, m0=0.0, m1=0.0):
    """Evenly spaced (point, outward yaw in degrees) along an (x, z) polyline."""
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    n = max(1, round((L[-1] - m0 - m1) / step))
    out = []
    for i in range(n):
        s = m0 + (L[-1] - m0 - m1) * (i + 0.5) / n
        p = np.array([np.interp(s, L, path[:, 0]), np.interp(s, L, path[:, 1])])
        q = np.array([np.interp(min(L[-1], s + 0.01), L, path[:, 0]), np.interp(min(L[-1], s + 0.01), L, path[:, 1])]) - np.array([np.interp(max(0, s - 0.01), L, path[:, 0]), np.interp(max(0, s - 0.01), L, path[:, 1])])
        q /= max(1e-9, np.linalg.norm(q))
        out.append((p, math.degrees(math.atan2(-q[1], q[0]))))  # outward = left of travel
    return out


def _wall(path, y0, y1, sharp=40) -> Geo:
    """Vertical band along an open (x, z) path, facing out; long runs get extra columns for the baked light."""
    pts = [path[0]]
    for a, b in zip(path, path[1:]):
        n = max(1, int(np.linalg.norm(b - a) / 0.3))
        pts += [a + (b - a) * i / n for i in range(1, n + 1)]
    p = np.array(pts)
    ys = np.linspace(y0, y1, max(2, int((y1 - y0) / 0.35) + 1))
    return sheet(np.stack([np.stack([p[:, 0], np.full(len(p), y), p[:, 1]], 1) for y in ys]), sharp=sharp)


def _shift(path, d) -> np.ndarray:
    """Open path moved outwards (d < 0 = inwards)."""
    seg = np.diff(path, axis=0)
    seg /= np.linalg.norm(seg, axis=1, keepdims=True)
    n0 = np.vstack([seg[:1], seg])
    n1 = np.vstack([seg, seg[-1:]])
    nrm = lambda s: np.stack([-s[:, 1], s[:, 0]], 1)
    m = nrm(n0) + nrm(n1)
    m /= np.maximum((m * m).sum(1, keepdims=True) / 2, 0.35)
    return path + m * d


def _strip(pr, h: float, n=4, sharp=40.0) -> Geo:
    """Vertical moulding: the visible part of a section (x, z), either way round, extruded over h, centred in y. Baked light is
    stored per vertex, so tall pieces carry n + 1 rows of them."""
    pr = sorted(pr) if pr[0][0] > pr[-1][0] and all(a[0] > b[0] for a, b in zip(pr, pr[1:])) else list(pr)
    return sheet(np.array([[(x, y, z) for x, z in pr] for y in np.linspace(-h / 2, h / 2, n + 1)]), sharp=sharp)


def _stone_front(w: float, h: float, t: float, r=0.0022, step=0.24) -> Geo:
    """Upright stone slab, centred, facing +Z: eased edges, and a grid of points on the face for the baked light."""
    nx, ny = max(1, round(w / step)), max(1, round(h / step))
    return join([box(w, h, t, r, 2).drop('pz', angle=5)._like(uv=None), plane(w - 2 * r, h - 2 * r, nx, ny).move(z=t / 2)._like(uv=None)])


def _staff_side(k: Kit, w, z0, z1, h, *, top='birch', body: Col = C.off_white, r=0.0) -> None:
    """What the receptionist sees: work surface from z0 (behind the counter wall) towards z1, screen, drawers, clutter.
    Everything stays below the counter top. r = inner radius of the counter's front corners."""
    y = min(0.74, h - 0.3)
    dep = min(0.72, z0 - z1)
    zc = z0 - dep / 2
    o = round_poly([(-w / 2, -dep / 2), (w / 2, -dep / 2), (w / 2, dep / 2), (-w / 2, dep / 2)], [max(r, 0.01), max(r, 0.01), 0.01, 0.01], 8 if r else 3)
    k.add(top, oslab(o, 0.026, 0.002, scales=(0.6,)), at=(0, y - 0.013, zc), grain='x', uv='box', faces={'nz': 'ply'} if top == 'birch' else None)
    # pedestals: drawers one side, open pigeonholes the other
    pw = min(0.46, w * 0.22)
    pd = dep - max(0.1, 0.09 + r * 0.75)
    for s in (-1, 1):
        x = s * (w / 2 - pw / 2 - 0.002)
        with k.frame(at=(x, 0.0, z0 - dep + 0.09 + pd / 2 if r else z0 - pd / 2 - 0.01), rot=(0, 180, 0)):
            k.add('paint', box(pw, y - 0.09, pd).drop('pz py'), at=(0, 0.06 + (y - 0.09) / 2, 0), color=body)
            if s < 0:
                k.add('paint', box(pw - 0.004, y - 0.094, pd - 0.004).drop('pz py').flip(), at=(0, 0.062 + (y - 0.094) / 2, 0.002), color=body)
            k.add('paint', box(pw - 0.04, 0.06, pd - 0.06), at=(0, 0.03, 0), color=C.graphite)
            k.add('plastic', plane(pw - 0.02, y - 0.1), at=(0, 0.06 + (y - 0.09) / 2, pd / 2 - 0.02 if s > 0 else -pd / 2 + 0.03), color='#0c0d0e' if s > 0 else lin(body).shade(0.6), cull=False, crevice=0)
            if s > 0:
                n = 3
                fh = (y - 0.1) / n
                for i in range(n):
                    k.add('paint', box(pw - 0.004, fh - 0.004, 0.018, 0.0016, 2), at=(0, 0.064 + fh * (i + 0.5), pd / 2 - 0.009 + (0.02 if i == 2 else 0)), color=body)
                    with k.frame(at=(0, 0.064 + fh * (i + 1) - 0.002, pd / 2 + (0.02 if i == 2 else 0))):
                        hw.edge_pull(k, 0.12)
            else:
                for i in range(1, 4):
                    k.add('paint', box(pw - 0.01, 0.012, pd - 0.04), at=(0, 0.06 + (y - 0.09) * i / 4, 0), color=body)
                    k.add('paper', box(pw * 0.6, 0.016 + 0.012 * i, pd * 0.6), at=(k.r(-0.04, 0.04), 0.074 + (y - 0.09) * i / 4 + 0.006 * i, 0.05), rot=(0, k.r(-5, 5), 0), color='#e8e3d8')
    # screen
    sx = w * 0.12
    sh = min(0.3, h - y - 0.05)
    sw = sh * 1.62
    zs = z0 - 0.15
    with k.frame(at=(sx, y, zs), rot=(0, 180 - 8, 0)):
        k.add('metal', slab(0.2, 0.008, 0.16, 0.012, 0.002), at=(0, 0.004, 0), color='#b9bec4')
        k.add('metal', box(0.04, sh * 0.6, 0.012, 0.003, 1), at=(0, sh * 0.3, -0.02), color='#b9bec4')
        k.add('plastic', box(sw, sh, 0.018, 0.004, 2), at=(0, h - y - 0.006 - sh / 2, 0.0), color=C.black)
        k.decal('sheet', sw - 0.014, sh - 0.014, at=(0, h - y - 0.006 - sh / 2, 0.0092))
    with k.frame(at=(sx - 0.02, y, zs - 0.26), rot=(0, 176, 0)):
        k.add('plastic', box(0.42, 0.014, 0.13, 0.004, 2), at=(0, 0.008, 0), color='#dcdcda')
        k.decal('keyrow', 0.4, 0.112, at=(0, 0.0152, 0), rot=(-90, 0, 0))
        k.add('plastic', sphere(0.034, 12, 5, 0).scale(0.9, 0.55, 1.5), at=(0.28, 0.002, 0), color='#dcdcda')
    # telephone with a coiled lead, visitor book, a tray of badges
    with k.frame(at=(-w * 0.2, y, zs - 0.08), rot=(0, 196, 0)):
        k.add('plastic', loft([[(x, yy + (0.028 * (0.5 - zz / 0.19) if yy > 0.01 else 0), -zz) for x, zz in rrect(0.2 - i_, 0.19 - i_, 0.012, 3)] for yy, i_ in ((0.0, 0.0), (0.028, 0.002), (0.032, 0.008))]), color='#2a2d31')
        k.add('plastic', box(0.045, 0.03, 0.19, 0.012, 3), at=(-0.07, 0.058, 0), rot=(9, 0, 0), color='#33373c')
        for i in range(12):
            k.add('plastic', box(0.015, 0.006, 0.012, 0.002, 1), at=(0.0 + 0.024 * (i % 3), 0.0425 + 0.0036 * (1.5 - i // 3) * -1, 0.05 - 0.022 * (1.5 - i // 3) * -1 - 0.04), rot=(8.5, 0, 0), color='#c9ccd0')
        coil = [(-0.09 - 0.05 * t + 0.008 * math.sin(t * 60), 0.02 + 0.008 * math.cos(t * 60), 0.09 + 0.05 * math.sin(t * 3)) for t in np.linspace(0, 1, 70)]
        k.add('rubber', tube(coil, 0.0018, 4, smooth=0), color=C.rubber, crevice=0)
    flat_magazine(k, -w * 0.36, y, zs - 0.1, 184, 0)
    k.add('leather', slab(0.3, 0.024, 0.22, 0.004, 0.003), at=(-w * 0.03, y + 0.012, zs - 0.34), rot=(0, 5, 0), color='#5a2435')
    k.add('paper', slab(0.29, 0.004, 0.21, 0.002, 0.001), at=(-w * 0.03, y + 0.025, zs - 0.34), rot=(0, 5, 0), color='#efe8d8')
    k.add('rubber', prism(rrect(1.0 if w > 2.2 else 0.7, 0.55, 0.05, 4), 0.012, 0.004, 1).rot(x=-90), at=(0, 0.006, z0 - dep - 0.12 if z0 - dep - 0.4 > z1 else z1 + 0.29), color='#25272a')


def _rc_tambour(k: Kit, w, h, d) -> None:
    """Walnut tambour round deep corners under a stone blade; left of centre the stone folds down to the floor and
    carries the name, light spilling from behind it on to the slats."""
    col = k.accent('#2c211a', C.teal_deep)
    stone = lin(TRAVERTINE).shade(0.84)
    lg = min(0.36, d * 0.4)
    r = min(0.4, d * 0.44, w * 0.2)
    top = 0.04
    over = 0.035
    kick = 0.085
    P = _shift(_outer_path(w, d, r, 14), -over)
    P[0, 1] = P[-1, 1] = -d / 2 + 0.006
    x0 = -w / 2 + r + 0.03  # the waterfall
    x1 = x0 + min(0.96, (w - 2 * r) * 0.56)
    k.add('felt', _wall(_shift(P, -0.02), kick, h - top), color=col, uv='box', cull=False)
    hh = h - top - 0.028 - kick
    prof = [(0.0135 * math.cos(a), 0.0175 * math.sin(a) ** 0.8) for a in np.linspace(0, math.pi, 7)]
    slat = _strip(prof, hh)
    for i, (p, yaw) in enumerate(_along(P, 0.0385, 0.004, 0.004)):
        if p[1] > 0 and x0 + 0.03 < p[0] < x1 - 0.03:
            continue
        k.add('walnut', slat, at=(p[0], kick + hh / 2, p[1]), rot=(0, yaw, 0), color=grey(k.r(0.8, 1.06)), grain='y', crevice=0.8)
    for y0_, y1_ in ((kick - 0.003, kick + 0.013), (h - top - 0.041, h - top - 0.027)):
        k.add('walnut', _wall(_shift(P, 0.0195), y0_, y1_), color=grey(0.8), uv='box', grain='x', cull=False)
        k.add('walnut', _band_open(_shift(P, 0.0), _shift(P, 0.0195), y1_), color=grey(0.8), uv='box', grain='x', cull=False)
        k.add('walnut', _band_open(_shift(P, -0.03), _shift(P, 0.0195), y0_, up=False), color=grey(0.6), uv='box', grain='x', cull=False)
    # inner lining, end posts
    k.add('paint', _wall(_shift(P, -0.055), 0.0, h - top).flip(), color=C.off_white, uv='box')
    for s in (-1, 1):
        k.add('walnut', box(0.06, h - top, 0.02, 0.002, 1), at=(s * (w / 2 - over - 0.03), (h - top) / 2, -d / 2 + 0.012), grain='y')
    # plinth: brass, set back, washed by a strip of light
    kp = _shift(P, -0.05)
    k.add('brass', _wall(kp, 0.0, kick), color='#d8cdb8', uv='box', grain='x')
    g = _shift(P, -0.036)
    k.add('glow', tube([(x, kick - 0.007, z) for x, z in g[1:-1]], 0.004, 5, smooth=0), color=(3.4, 2.3, 1.25), cull=False)
    k.add('paint', _band_open(_shift(P, -0.055), _shift(P, 0.0), kick + 0.0005, up=False), color='#1b1512', uv='box')
    # counter: stone blade with a shadow gap and an under-edge light line
    k.add('paint', _wall(_shift(P, -0.012), h - top - 0.028, h - top), color='#15110e', uv='box')
    rim, face = pslab(_ushape(w, d - 0.002, r + over * 0.3, lg, 0.13), top, 0.005, under=0.012)
    for q in (rim, face):
        k.add('marble', q, at=(0, h - top / 2, 0), color=stone, uv='box', grain='x')
    g = _shift(P, 0.012)
    k.add('glow', tube([(x, h - top - 0.004, z) for x, z in g[1:-1]], 0.003, 5, smooth=0), color=(2.6, 1.9, 1.15), cull=False)
    # the waterfall slab
    zs = d / 2 - 0.0012
    ft = 0.03
    k.add('marble', _stone_front(x1 - x0, h - top + 0.01, ft), at=((x0 + x1) / 2, (h - top + 0.01) / 2 + 0.002, zs - ft / 2), color=stone, uv='box', grain='y')
    for x in (x0 + 0.012, x1 - 0.012):
        k.add('glow', box(0.006, hh - 0.03, 0.004), at=(x, kick + hh / 2, zs - ft - 0.005), color=(3.6, 2.5, 1.4), cull=False)
    m = min(0.3, (x1 - x0) * 0.36, h * 0.3)
    xm = (x0 + x1) / 2
    ym = h * 0.62
    brand_mark(k, m, (xm, ym, zs - 0.0005), t=0.009, color='#d9cba9')
    W = min(x1 - x0 - 0.12, 0.72)
    text(k, 'PARALLAX & PARTNERS', 0.05, (xm, ym - m / 2 - 0.085, zs), slot='brass', color='#d9cba9', depth=0.006, maxw=W, bold=0.014, track=1.16)
    text(k, 'PLEASE BE SEATED IN PRINCIPLE', 0.0135, (xm, ym - m / 2 - 0.135, zs), color=stone.shade(0.24), slot='marble', face='retro', bold=0.01, track=1.2, maxw=W * 0.8)
    k.decal('', 0.34, 0.075, at=(min(w * 0.5 - r - 0.2, x1 + 0.3), kick + hh * 0.62, d / 2 - over + 0.023), label='caption')
    zi = d / 2 - over - 0.06
    _staff_side(k, w - 2 * over - 0.13, zi, -d / 2 + 0.03, h - top, r=r - over - 0.02)


def _band_open(a: np.ndarray, b: np.ndarray, y: float, up=True) -> Geo:
    """Horizontal strip between two open (x, z) paths."""
    A, B = (np.stack([q[:, 0], np.full(len(q), y), q[:, 1]], 1) for q in (a, b))
    g = sheet(np.stack([A, B]), sharp=60)
    return g if (g.face_normals()[0][:, 1].mean() > 0) == up else g.flip()


def _rc_monolith(k: Kit, w, h, d) -> None:
    """Two blocks sliding past each other: veined marble, and reeded bronze; a slit of light between them."""
    col = k.accent('#f4f0e8')
    split = w * 0.17
    lg = min(0.4, d * 0.42)
    gap = 0.05
    top = 0.05
    # base: dark recess with light
    k.add('paint', box(w - 0.14, gap, d - 0.14), at=(0, gap / 2, 0), color='#141312')
    for x0, x1, z in ((-w / 2 + 0.1, split - 0.03, d / 2 - 0.06), (split + 0.06, w / 2 - 0.1, d / 2 - 0.115)):
        k.add('glow', box(x1 - x0, 0.006, 0.006), at=((x0 + x1) / 2, gap - 0.006, z), color=(3.8, 2.7, 1.6))
    # marble block: front, waterfall end, top. Slabs are mitred, the vein runs on over the edge
    mw = w / 2 + split
    mx = -w / 2 + mw / 2
    tk = 0.03
    n = max(1, round(mw / 1.25))
    for i in range(n):  # front slabs, mirror-matched
        sw = mw / n
        x = -w / 2 + sw * (i + 0.5)
        g = _stone_front(sw - 0.0008, h - gap, tk)
        k.add('marble', g if i % 2 == 0 else g.mirror('x'), at=(x, gap + (h - gap) / 2, d / 2 - tk / 2), color=col, grain='y', uvo=(0.2, 0.9))
    k.add('marble', box(tk, h - gap, d - tk, 0.0022, 2).subdivide(1), at=(-w / 2 + tk / 2, gap + (h - gap) / 2, -tk / 2), color=col, grain='y')
    k.add('marble', box(mw - tk, tk, lg - tk, 0.0022, 2).subdivide(1), at=(mx + tk / 2, h - tk / 2, d / 2 - tk - (lg - tk) / 2), color=col, grain='x')
    # bronze block: reeds, set back, lower lip of leather on the visitor's side
    bx0, bx1 = split + 0.028, w / 2
    bw = bx1 - bx0
    zb = d / 2 - 0.045
    k.add('metal', box(bw, h - gap - 0.012, 0.02).drop('nz'), at=((bx0 + bx1) / 2, gap + (h - gap) / 2 - 0.006, zb - 0.025), color='#3d3226', grain='y')
    n = max(4, round(bw / 0.052))
    reed = [(0.0245 * math.cos(a), 0.0215 * math.sin(a)) for a in np.linspace(0, math.pi, 9)]
    rg = _strip(reed, h - gap - top - 0.012)
    for i in range(n):
        k.add('metal', rg, at=(bx0 + bw * (i + 0.5) / n, gap + (h - gap - top) / 2, zb - 0.018), color=lin('#b59d7e').shade(k.r(0.92, 1.06)), grain='y')
    k.add('metal', box(bw, 0.014, 0.03, 0.002, 1), at=((bx0 + bx1) / 2, gap + 0.007, zb - 0.012), color='#a08a6c', grain='x')
    m = max(3, round((d - 0.05) / 0.052))
    for i in range(m):
        k.add('metal', rg, at=(w / 2 - 0.0205, gap + (h - gap - top) / 2, -d / 2 + (zb + d / 2 - 0.02) * (i + 0.5) / m), rot=(0, 90, 0), color=lin('#b59d7e').shade(k.r(0.92, 1.06)), grain='y')
    k.add('metal', box(bw, top, lg, 0.004, 2), at=((bx0 + bx1) / 2, h - top / 2, d / 2 - lg / 2), color='#a08a6c', grain='x')
    k.add('metal', box(0.1, top, d - lg, 0.004, 2), at=(w / 2 - 0.05, h - top / 2, -lg / 2), color='#a08a6c', grain='z')
    k.add('leather', slab(bw - 0.12, 0.004, lg - 0.13, 0.008, 0.0015), at=((bx0 + bx1) / 2, h - 0.0008, d / 2 - lg / 2), color='#2f2119', grain='x')
    # the slit
    k.add('brass', box(0.004, h - gap - 0.002, lg), at=(split + 0.002, gap + (h - gap) / 2, d / 2 - lg / 2 - 0.002), color=WHITE, grain='y')
    k.add('brass', box(0.004, h - gap - 0.002, lg - 0.05), at=(split + 0.026, gap + (h - gap) / 2, d / 2 - lg / 2 - 0.03), color=WHITE, grain='y')
    k.add('glow', box(0.02, h - gap - 0.05, 0.004), at=(split + 0.014, gap + (h - gap) / 2, d / 2 - 0.1), color=(4.2, 2.8, 1.5))
    # mark and name cut into the stone, filled with brass
    s = min(0.3, h * 0.28)
    lx = -w / 2 + min(0.45, mw * 0.24)
    brand_mark(k, s, (lx, h * 0.6, d / 2 - 0.0005), t=0.007, color='#d2c19c')
    if mw > 1.3:
        text(k, 'PARALLAX', s * 0.34, (lx + s * 0.75, h * 0.6 + s * 0.21, d / 2), slot='brass', color='#d2c19c', depth=0.007, align='l', bold=0.014, track=1.14, maxw=mw - (lx + w / 2) - s)
        text(k, '& PARTNERS', s * 0.34, (lx + s * 0.75, h * 0.6 - s * 0.29, d / 2), slot='brass', color='#d2c19c', depth=0.007, align='l', bold=0.014, track=1.14, maxw=mw - (lx + w / 2) - s)
        text(k, 'EST. IN SCOPE. DELIVERED IN PART.', 0.013, (-w / 2 + 0.07, gap + 0.07, d / 2), color=col.shade(0.36), slot='marble', face='retro', align='l', bold=0.008, track=1.15)
    k.decal('', 0.3, 0.066, at=(w / 2 - 0.26, h - top - 0.13, zb + 0.004), label='caption')
    # carcass seen from behind
    k.add('paint', box(w - 0.1, h - 0.06, 0.02), at=(0, h / 2, d / 2 - 0.09), color='#2a2622')
    for s_ in (-1, 1):
        k.add('paint', box(0.02, h - top - 0.05, d - 0.12), at=(s_ * (w / 2 - 0.045), h / 2 - 0.01, -0.03), color='#2a2622')
    _staff_side(k, w - 0.14, d / 2 - 0.1, -d / 2 + 0.03, h - top, top='walnut', body='#3a332c')


def tufted(W: float, H: float, depth: float, pitch=0.165, row=0.11, n=3, edge=0.03) -> tuple[Geo, list[tuple[float, float, float]]]:
    """Deep-buttoned upholstery facing +Z with its back at z = 0: leather pulled into diamonds, a sharp pleat from
    button to button, the border rolled over. Returns (pad, button seats)."""
    nx, ny = 2 * max(1, round(W / pitch)), 2 * max(1, round(H / row / 2))
    cw, ch = W / nx, H / ny
    ax = lambda L, m: np.unique(np.concatenate([np.linspace(-L / 2, L / 2, m * n + 1), [-L / 2 + 0.007, L / 2 - 0.007]]).round(6))
    X, Y = ax(W, nx), ax(H, ny)

    def height(x, y):
        s, t = (x + W / 2) / cw, (y + H / 2) / ch
        p, q = (s + t) / 2, (s - t) / 2
        z = 0.3 + 0.7 * np.abs(np.sin(math.pi * p) * np.sin(math.pi * q)) ** 0.45
        dp, dq = p - np.round(p), q - np.round(q)
        z = z - 0.26 * np.exp(-(((dp + dq) * cw) ** 2 + ((dp - dq) * ch) ** 2) / 0.016 ** 2)
        e = np.minimum(W / 2 - np.abs(x), H / 2 - np.abs(y)) / edge
        return depth * z * np.sqrt(np.clip(1 - np.clip(1 - e, 0, 1) ** 2, 0, 1))
    gx, gy = np.meshgrid(X, Y)
    V = np.stack([gx, gy, height(gx, gy)], 2).reshape(-1, 3)
    F = []
    for j in range(len(Y) - 1):
        for i in range(len(X) - 1):
            a, b, c, d = j * len(X) + i, j * len(X) + i + 1, (j + 1) * len(X) + i + 1, (j + 1) * len(X) + i
            u, v = int(((X[i] + X[i + 1]) / 2 + W / 2) / cw), int(((Y[j] + Y[j + 1]) / 2 + H / 2) / ch)
            F += [(a, b, c), (a, c, d)] if (u + v) % 2 == 0 else [(a, b, d), (b, c, d)]  # split along the pleat
    seats = [(-W / 2 + i * cw, -H / 2 + j * ch, float(height(np.array(-W / 2 + i * cw), np.array(-H / 2 + j * ch)))) for j in range(1, ny) for i in range(1, nx) if (i + j) % 2 == 0]
    return Geo(V, F, sharp=48), seats


def _buttoned(k: Kit, W: float, H: float, col: Col, depth=0.028, nail=0.05, n=3) -> None:
    """Chesterfield panel in a gimp border with brass nail heads, on the XY plane."""
    b = 0.017
    g, seats = tufted(W - 2 * b, H - 2 * b, depth, n=n)
    k.add('leather', g, at=(0, 0, 0.002), color=col, uv='box', crevice=1.0)
    k.add('leather', prism(rrect(W, H), 0.004, 0.0, holes=[rrect(W - 2 * b - 0.004, H - 2 * b - 0.004)]).drop('nz'), at=(0, 0, 0.002), color=col.shade(0.7), uv='box')
    stud = lathe([(0.0108, 0.0), (0.0078, 0.0045), (0, 0.006)], 6, sharp=80).rot(x=90)
    k.add('leather', join([stud.move(x, y, z + 0.001) for x, y, z in seats]), color=col.shade(0.78), uv='seamless')
    if nail:
        p = rrect(W - b, H - b)
        head = lathe([(0.0068, 0.0), (0.0043, 0.0034), (0, 0.0042)], 4, sharp=80).rot(x=90, z=45)
        gs = []
        for (x0, y0), (x1, y1) in zip(p, p[1:] + p[:1]):
            m = max(1, round(math.hypot(x1 - x0, y1 - y0) / nail))
            gs += [head.move(x0 + (x1 - x0) * i / m, y0 + (y1 - y0) * i / m, 0.004) for i in range(m)]
        k.add('brass', join(gs), color='#e2d6bd', crevice=0.5)


def _order(k: Kit, y0: float, y1: float, r=0.034) -> None:
    """Engaged column at the origin of the XY plane: brass base and capital, fluted walnut shaft."""
    k.add('brass', box(2 * r + 0.024, 0.032, r + 0.03, 0.003, 1).drop('nz ny'), at=(0, y0 + 0.016, (r + 0.03) / 2 - 0.004), color=WHITE, grain='x')
    k.add('brass', lathe([(r + 0.008, 0.032), (r + 0.0115, 0.039), (r + 0.008, 0.047), (r + 0.002, 0.05), (r + 0.004, 0.058), (r - 0.002, 0.064)], 12, sharp=70), at=(0, y0, 0.006), color=WHITE)
    f = np.array(fluted(r, 12, 0.0058, 3, convex=False))
    k.add('walnut', column(f, y1 - y0 - 0.115, y=y0 + 0.06, profile=[(0, 1.0), (0.5, 0.98), (1.0, 0.9)], sharp=28), at=(0, 0, 0.006), color=grey(0.62), grain='y', uv='box')
    k.add('brass', lathe([(r * 0.9, 0.0), (r * 0.9 + 0.004, 0.004), (r * 0.9, 0.0085), (r * 0.9, 0.022), (r + 0.01, 0.041), (r + 0.0115, 0.045)], 12, sharp=70), at=(0, y1 - 0.062, 0.006), color=WHITE)
    k.add('brass', box(2 * r + 0.03, 0.018, r + 0.034, 0.003, 1).drop('nz'), at=(0, y1 - 0.0085, (r + 0.034) / 2 - 0.004), color=WHITE, grain='x')


def _rc_grand(k: Kit, w, h, d) -> None:
    """Grand hotel: a breakfront of walnut between coupled columns, deep-buttoned leather in the wings, a dentil
    cornice under moulded marble, a picture light hidden in the architrave, a foot rail polished by waiting."""
    col = k.accent('#1f4a38')
    top = 0.048
    lg = min(0.44, d * 0.42)
    zc = d / 2 - 0.071  # face of the centre bay
    jog = 0.045
    zf = zc - jog  # face of the wings
    sx = w / 2 - 0.068
    cx = min(0.4, w * 0.16)  # half width of the centre bay
    path = lambda y: [(-sx, y, -d / 2 + 0.004), (-sx, y, zf), (-cx, y, zf), (-cx, y, zc), (cx, y, zc), (cx, y, zf), (sx, y, zf), (sx, y, -d / 2 + 0.004)]
    y0, ye = 0.125, h - top - 0.132  # panels stand between plinth and entablature
    ph = ye - y0
    # plinth of black stone, entablature with a concealed light rail
    k.add('marble', sweep([(-x, y) for x, y in [(0.0, 0.0), (0.052, 0.0), (0.052, 0.085), (0.047, 0.094), (0.036, 0.098), (0.03, 0.108), (0.022, 0.12), (0.0, 0.125)]][::-1], path(0.0), up=(0, 1, 0)), color='#2b2e2b', grain='x', uv='box')
    ent = [(0.0, 0.012), (0.021, 0.012), (0.021, 0.0), (0.028, 0.0), (0.031, 0.004), (0.031, 0.02), (0.027, 0.026), (0.016, 0.028), (0.016, 0.078), (0.021, 0.082), (0.034, 0.088), (0.046, 0.1), (0.054, 0.116), (0.056, 0.12), (0.056, 0.132), (0.0, 0.132)]
    k.add('walnut', sweep([(-x, y) for x, y in ent][::-1], path(ye), up=(0, 1, 0), sharp=30), color=grey(0.8), grain='x', uv='box')
    P = np.array([(x, z) for x, _, z in path(0)])
    k.add('glow', _band_open(_shift(P, 0.006), _shift(P, 0.014), ye + 0.0112, up=False), color=(7.5, 5.3, 3.0), cull=False)
    k.add('brass', _wall(_shift(P, 0.0318), ye + 0.0075, ye + 0.0125), color=WHITE, uv='box', grain='x')
    # dentils
    dn = box(0.024, 0.026, 0.013, 0.0).drop('nz py')
    gs = []
    for a, b in zip(P, P[1:]):
        t = (b - a) / np.linalg.norm(b - a)
        nr = np.array([-t[1], t[0]])
        L = np.linalg.norm(b - a) + (0.032 if abs(t[0]) > 0.5 else 0.0)
        if L < 0.08:
            continue
        m = max(1, round(L / 0.046))
        c = (a + b) / 2
        for i in range(m):
            q = c + t * L * ((i + 0.5) / m - 0.5) + nr * 0.0215
            gs.append(dn.rot(y=math.degrees(math.atan2(nr[0], nr[1]))).move(q[0], ye + 0.06, q[1]))
    k.add('walnut', join(gs)._like(uv=None), color=grey(0.95), grain='x', uv='box')
    # carcass
    for x0, x1, z in ((-sx, -cx, zf), (cx, sx, zf), (-cx, cx, zc)):
        k.add('walnut', box(x1 - x0, h - top - 0.02, 0.02), at=((x0 + x1) / 2, (h - top) / 2, z - 0.01), grain='y', color=grey(0.7))
    for s in (-1, 1):
        k.add('walnut', box(0.02, h - top - 0.02, jog + 0.02), at=(s * (cx - 0.01), (h - top) / 2, zc - 0.02 - jog / 2), grain='y', color=grey(0.7))
        k.add('walnut', box(0.02, h - top - 0.02, zf + d / 2 - 0.02), at=(s * (sx - 0.01), (h - top) / 2, (zf - d / 2) / 2), grain='y', color=grey(0.7))

    def moulding(W, H):  # bolection moulding round a panel
        o = [(-W / 2, -H / 2, 0), (W / 2, -H / 2, 0), (W / 2, H / 2, 0), (-W / 2, H / 2, 0)]
        pr = [(-0.017, 0.0), (0.017, 0.0), (0.017, 0.004), (0.013, 0.0065), (0.009, 0.0065), (0.004, 0.017), (-0.003, 0.0195), (-0.009, 0.0165), (-0.012, 0.009), (-0.017, 0.007)]
        return sweep(pr, o, closed=True, up=(0, 0, 1), sharp=40)

    def leather(W, H, **kw):
        k.add('walnut', moulding(W, H), grain='x', color=grey(1.05))
        _buttoned(k, W - 0.03, H - 0.03, col, **kw)
    # the wings: columns between buttoned panels
    ce = 0.046  # column centre to the end of its bay
    run = sx - cx - 2 * ce
    n = max(1, round(run / 0.66))
    bay = run / n
    H = ph - 0.075
    for s in (-1, 1):
        for i in range(n + 1):
            with k.frame(at=(s * (cx + ce + bay * i), 0, zf)):
                _order(k, y0, ye)
        for i in range(n):
            with k.frame(at=(s * (cx + ce + bay * (i + 0.5)), y0 + ph / 2, zf)):
                if bay > 0.26:
                    leather(bay - 0.135, H, nail=0.05 * max(1.0, w / 2.7))
        # flanks
        L = zf + d / 2
        m = max(1, round(L / 0.8))
        for j in range(m + 1):
            z = -d / 2 + ce + (L - 2 * ce) * j / m
            with k.frame(at=(s * sx, 0, z), rot=(0, 90 * s, 0)):
                _order(k, y0, ye)
        for j in range(m):
            z = -d / 2 + ce + (L - 2 * ce) * (j + 0.5) / m
            W = (L - 2 * ce) / m - 0.135
            if W > 0.14:
                with k.frame(at=(s * sx, y0 + ph / 2, z), rot=(0, 90 * s, 0)):
                    leather(W, H, nail=0.086, n=2)
    # the breakfront: crotch walnut, the mark in brass on a disc of dark stone
    with k.frame(at=(0, 0, zc)):
        for s in (-1, 1):
            with k.frame(at=(s * (cx - ce), 0, 0)):
                _order(k, y0, ye)
        W = 2 * (cx - ce) - 0.135
        with k.frame(at=(0, y0 + ph / 2, 0)):
            k.add('walnut', moulding(W, H), grain='x', color=grey(1.05))
            for s in (-1, 1):  # two mirror-matched leaves
                g = plane((W - 0.03) / 2, H - 0.03, 2, 3)
                uv = np.stack([g.v[g.lv][:, 1] * 0.92 + g.v[g.lv][:, 0] * 0.4, (g.v[g.lv][:, 0] + (W - 0.03) / 4) * 0.92 - g.v[g.lv][:, 1] * 0.4], 1)
                g = g._like(uv=uv).move(-(W - 0.03) / 4, 0, 0.004)
                k.add('walnut', g if s < 0 else g.mirror('x'), uv='keep', uvo=(0.31, 0.77), color=grey(1.15))
            R = min(W, H) * 0.37
            cyy = 0.03
            k.add('marble', disc(R * 0.9, 48, axis='z').move(z=0.0075), at=(0, cyy, 0), color='#24302a', uv='box', cull=False)
            k.add('brass', lathe([(R * 0.87, 0.0085), (R * 0.9, 0.012), (R * 0.96, 0.012), (R, 0.008), (R, 0.003)][::-1], 56, sharp=40).rot(x=90), at=(0, cyy, 0), color=WHITE)
            brand_mark(k, R * 1.02, (0, cyy, 0.0076), t=0.006)
            text(k, 'ASK ONCE', 0.021, (0, -H / 2 + 0.055, 0.0042), slot='brass', color=WHITE, face='retro', depth=0.003, track=1.35, maxw=W * 0.7)
    # marble: an ogee under a square edge
    m_ = 0.0
    F0, F1 = d / 2 - 0.002, d / 2 - 0.002 - jog
    xs = cx + 0.068
    b = d / 2 - 0.002
    side = 0.2
    outer = [(-w / 2 + 0.002, b), (-w / 2 + 0.002, -F1), (-xs, -F1), (-xs, -F0), (xs, -F0), (xs, -F1), (w / 2 - 0.002, -F1), (w / 2 - 0.002, b)]
    inner = [(w / 2 - side, b), (w / 2 - side, -d / 2 + lg), (-w / 2 + side, -d / 2 + lg), (-w / 2 + side, b)]
    U = round_poly(outer + inner, [0.004, 0.03, 0.016, 0.02, 0.02, 0.016, 0.03, 0.004, 0.004, 0.05, 0.05, 0.004], 6)
    ry = h - top
    prof = ((0.014, ry), (0.009, ry + 0.003), (0.0085, ry + 0.008), (0.012, ry + 0.011), (0.011, ry + 0.015), (0.004, ry + 0.021), (0.0, ry + 0.027), (0.0, h - 0.006), (0.0018, h - 0.0018), (0.006, h))
    k.add('marble', loft(rings_of(U, prof), caps=False, sharp=40)._like(uv=None), color='#d6cdbd', uv='box', grain='x')
    A, T, _ = planar(inset(U, 0.006), [], 0.2)
    k.add('marble', _faceup(A, T, h), color='#d6cdbd', uv='box', grain='x')
    A, T, _ = planar(inset(U, 0.014), [], 0.5)
    k.add('marble', _faceup(A, T, ry).flip(), color='#b9b3a8', uv='box', grain='x')
    # foot rail follows the break; a turned bracket at every column
    yr, off = 0.185, 0.056
    R_ = _shift(P[1:-1], off)
    R_[0] = (-w / 2 + 0.03, zf + off)
    R_[-1] = (w / 2 - 0.03, zf + off)
    k.add('brass', tube(fillet([(x, yr, z) for x, z in R_], 0.022, 5), 0.0135, 14, smooth=0, caps='round'), color=WHITE)
    posts = [(s * (cx + ce + bay * i), zf) for s in (-1, 1) for i in range(n + 1)] + [(s * (cx - ce), zc) for s in (-1, 1)]
    for x, z in posts:
        x = float(np.clip(x, -w / 2 + 0.075, w / 2 - 0.075))
        k.add('brass', cyl(0.0175, 0.02, seg=12, axis='x'), at=(x, yr, z + off), color='#e8dcc4')
        k.add('brass', sweep([(-0.007, -0.009), (0.007, -0.009), (0.007, 0.009), (-0.007, 0.009)], catmull([(x, yr - 0.012, z + off), (x, yr - 0.05, z + off - 0.004), (x, 0.106, z + 0.034)], 3), up=(0, 0, 1)), color=WHITE)
    k.decal('', 0.36, 0.06, at=(0, ye + 0.053, zc + 0.0295), label='caption')
    _staff_side(k, 2 * sx - 0.05, zf - 0.03, -d / 2 + 0.03, h - top, top='walnut', body='#4a2d1c')


def _rc_civic(k: Kit, w, h, d) -> None:
    """Service counter of an authority: beaded boards in gloss paint, linoleum top, aluminium edge, scuffed kick plate."""
    col = k.accent('#6f8f78')
    lg = min(0.4, d * 0.45)
    top = 0.034
    zf = d / 2 - 0.06
    sx = w / 2 - 0.05
    kick = 0.14

    def boards(L):
        n = max(3, round(L / 0.088))
        bw = L / n
        hh = h - top - kick - 0.075
        for i in range(n):
            x = -L / 2 + bw * (i + 0.5)
            pr = [(bw / 2 - 0.0006, 0), (bw / 2 - 0.0006, 0.0085), (bw / 2 - 0.005, 0.012), (-bw / 2 + 0.013, 0.012), (-bw / 2 + 0.011, 0.0085), (-bw / 2 + 0.007, 0.0125), (-bw / 2 + 0.0025, 0.0085), (-bw / 2 + 0.0006, 0.006)]
            k.add('gloss', _strip(pr[::-1], hh, 5, 50), at=(x, kick + 0.045 + hh / 2, 0.0), color=col.shade(k.r(0.95, 1.03)), grain='y')
        k.add('oak', box(L, 0.05, 0.022, 0.004, 2), at=(0, kick + 0.022, 0.008), color='#c98f55', grain='x')
        k.add('oak', box(L, 0.034, 0.022, 0.004, 2), at=(0, h - top - 0.018, 0.008), color='#c98f55', grain='x')
        # kick plate: aluminium, dented and scuffed by forty years of shoes
        k.add('metal', box(L, kick - 0.004, 0.0016), at=(0, kick / 2, 0.003), color='#a9adb0', grain='x', vcol=lambda p, q: 0.8 + 0.2 * np.clip((p[:, 1] - k.y0) / 0.1, 0, 1))
        for i in range(max(2, round(L / 0.4)) + 1):
            xx = -L / 2 + 0.03 + (L - 0.06) * i / max(2, round(L / 0.4))
            for y in (0.022, kick - 0.022):
                with k.frame(at=(xx, y, 0.0038)):
                    hw.screw(k, 0.0035, 'flat', color='#8d9296')
    with k.frame(at=(0, 0, zf)):
        boards(2 * sx)
    for s in (-1, 1):
        with k.frame(at=(s * sx, 0, (zf - d / 2) / 2), rot=(0, 90 * s, 0)):
            boards(zf + d / 2)
        k.add('oak', box(0.03, h - top, 0.03, 0.006, 3), at=(s * (sx - 0.002), (h - top) / 2, zf - 0.002), color='#c98f55', grain='y')
    k.add('paint', box(2 * sx, h - top, 0.02), at=(0, (h - top) / 2, zf - 0.012), color=C.putty)
    k.add('plastic', plane(2 * sx - 0.01, h - top - kick - 0.02), at=(0, kick + (h - top - kick) / 2, zf - 0.0012), color='#1f2722', cull=False)
    for s in (-1, 1):
        k.add('paint', box(0.018, h - top - 0.002, zf + d / 2 - 0.006), at=(s * (sx - 0.0105), (h - top) / 2, (zf - d / 2) / 2), color=C.putty)
    U = _ushape(w, d - 0.002, 0.045, lg, 0.16)
    P, T, _ = planar(inset(U, 0.012), [], 0.24)
    k.add('leather', _faceup(P, T, h - 0.0006), color='#7a3b2a', uv='box', cull=False)
    k.add('metal', loft(rings_of(U, ((0.012, h - top), (0.0, h - top + 0.001), (0.0, h - top + 0.008), (0.003, h - top + 0.012), (0.0, h - top + 0.016), (0.0, h - 0.004), (0.0015, h - 0.0008), (0.004, h), (0.012, h), (0.0125, h - 0.0008))), caps=False, sharp=40)._like(uv=None), color='#c3c7ca', uv='box', grain='x')
    P, T, _ = planar(inset(U, 0.012), [], 0.5)
    k.add('paint', _faceup(P, T, h - top).flip(), color='#8c7a62', uv='box')
    # pen on a chain (the pen is missing)
    x = w * 0.21
    k.add('chrome', lathe([(0.0, 0.0), (0.017, 0.0), (0.017, 0.002), (0.008, 0.006), (0.005, 0.009), (0, 0.0095)], 14, sharp=40), at=(x, h, d / 2 - 0.1), color=C.steel)
    ch = catmull([(x, h + 0.004, d / 2 - 0.1), (x + 0.03, h + 0.0016, d / 2 - 0.07), (x + 0.075, h + 0.0016, d / 2 - 0.085), (x + 0.11, h + 0.0016, d / 2 - 0.05), (x + 0.16, h + 0.0016, d / 2 - 0.062)], 10)
    k.add('metal', join([sphere(0.0019, 5, 3).move(*p) for p in ch]), color='#c9ced4', crevice=0)
    k.add('metal', torus(0.004, 0.0009, 8, 4), at=(x + 0.164, h + 0.0014, d / 2 - 0.062), color='#c9ced4')
    # enamel signs
    sw = min(0.62, w * 0.3)
    with k.frame(at=(-w * 0.2, h * 0.55, zf + 0.0125)):
        k.add('gloss', prism(rrect(sw, 0.15, 0.012, 3), 0.004, 0.0015, 2).drop('nz'), at=(0, 0, 0.002), color='#efe6d0', uv='box')
        text(k, 'WINDOW 1 OF 1', 0.044, (0, 0.022, 0.004), color='#1f3b30', face='retro', bold=0.016, maxw=sw - 0.06)
        text(k, 'PLEASE FORM ORDERLY DOUBTS', 0.0155, (0, -0.038, 0.004), color='#8a2f24', face='retro', bold=0.012, maxw=sw - 0.06)
        for a in (-1, 1):
            with k.frame(at=(a * (sw / 2 - 0.014), 0, 0.004)):
                hw.screw(k, 0.0045, color='#b9a36a', slot='brass')
    k.decal('', 0.36, 0.08, at=(-w * 0.2, h * 0.55 - 0.15, zf + 0.0135), label='caption')
    if w > 1.7:  # sheet-steel pockets for forms, one of them always empty
        pw, ph = 0.232, 0.33
        with k.frame(at=(w * 0.385 - 0.06, h * 0.56, zf + 0.0125)):
            for i in range(2):
                x = (i - 0.5) * (pw + 0.012)
                k.add('paint', box(pw, ph, 0.0016, 0.0005, 1), at=(x, 0, 0.0008), color='#59645a')
                k.add('paint', box(pw, 0.13, 0.0016, 0.0005, 1), at=(x, -ph / 2 + 0.065, 0.034), color='#59645a')
                k.add('paint', box(pw, 0.0016, 0.034), at=(x, -ph / 2 + 0.0008, 0.017), color='#59645a')
                for sd in (-1, 1):
                    k.add('paint', prism([(0, 0), (0.034, 0), (0.034, 0.13), (0, 0.2)], 0.0016).rot(y=-90), at=(x + sd * (pw / 2 - 0.0008), -ph / 2, 0), color='#59645a')
                for sy in (-0.12, 0.13):
                    with k.frame(at=(x, sy, 0.0016)):
                        hw.screw(k, 0.004, color='#8d9296')
                k.add('gloss', plane(0.11, 0.03), at=(x, -ph / 2 + 0.07, 0.0352), color='#efe6d0', cull=False, crevice=0)
                text(k, ('FORM 1B', 'FORM 1A')[i], 0.0125, (x, -ph / 2 + 0.07, 0.0354), color='#1f3b30', face='retro', bold=0.012)
                if i == 0:
                    for j in range(3):
                        with k.frame(at=(x + (j - 1) * 0.0025, -0.012 - j * 0.004, 0.0075 + 0.0062 * j), rot=(-1.3, 0, k.r(-0.8, 0.8))):
                            k.add('paper', box(0.205, 0.285, 0.0045), color=('#e8e0c8', '#efe9d8', '#f3eee0')[j])
                    with k.frame(at=(x + 0.0025, -0.02, 0.0226), rot=(-1.3, 0, 0)):
                        text(k, 'REQUEST FOR FORM 1A', 0.0092, (0, 0.112, 0), color='#26221c', face='retro', bold=0.012, maxw=0.17)
                        for q in range(5):
                            k.add('paper', plane(0.17, 0.0014), at=(0, 0.085 - q * 0.016, 0.0002), color='#a39c8c', cull=False, crevice=0)
                else:
                    text(k, 'SEE FORM 1B', 0.009, (x, 0.05, 0.0018), color='#c9c6b4', face='retro', bold=0.012, maxw=0.16)
    _staff_side(k, 2 * sx - 0.05, zf - 0.03, -d / 2 + 0.03, h - top, top='oak', body='#b7ad97')


@kind('reception', budget=23000)
def reception(k: Kit) -> None:
    """0 walnut tambour, a stone waterfall with the name, light lines (`color` = felt behind the slats): 101, 102, 108 · 1 marble
    monolith sliding past reeded bronze (`color` = marble): 106, 109, 110 · 2 grand hotel: breakfront, coupled columns, deep-buttoned
    leather, dentil cornice with a hidden picture light (`color` = leather): 110, 106 · 3 service counter with beaded boards and
    a forms rack (`color` = paint): 105, 107, 103. Visitors' side = +Z; the staff side is furnished. `label` adds a caption plate."""
    k.gap = 0.03
    fn = (_rc_tambour, _rc_monolith, _rc_grand, _rc_civic)[k.v % 4]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ phone booth ═════════════════════════════

def _handset(k: Kit, col: Col, slot='gloss', L=0.21) -> None:
    """Telephone receiver lying along X, ear and mouth cups facing −Z."""
    path = catmull([(-L / 2 + 0.012, 0, -0.004), (-L * 0.3, 0, 0.018), (0, 0, 0.024), (L * 0.3, 0, 0.018), (L / 2 - 0.012, 0, -0.004)], 4)
    k.add(slot, sweep(rrect(0.026, 0.019, 0.007, 2), path, up=(0, 0, 1)), color=col)
    for s in (-1, 1):
        k.add(slot, lathe([(0, -0.008), (0.022, -0.008), (0.0265, -0.002), (0.025, 0.012), (0.014, 0.022), (0, 0.024)], 16, sharp=60).rot(x=90), at=(s * (L / 2 - 0.018), 0, -0.012), rot=(0, 0, 0), color=col)


def _wall_phone(k: Kit, col: Col, dial=True) -> None:
    """Coin telephone on the XY plane: bakelite case, dial or keys, hooked receiver on a coiled lead."""
    w, h, t = 0.2, 0.34, 0.1
    R = [[(x * f, y * f2, z) for x, y in rrect(w, h, 0.03, 4)] for z, f, f2 in ((0.0, 1.0, 1.0), (0.05, 1.0, 1.0), (t - 0.012, 0.9, 0.93), (t, 0.82, 0.88))]
    k.add('gloss', loft(R, sharp=45)._like(uv=None), color=col)
    with k.frame(at=(0.012, -0.045, t)):
        if dial:
            k.add('chrome', lathe([(0.058, 0.0), (0.058, 0.004), (0.05, 0.007), (0.047, 0.006)], 28, sharp=40).rot(x=90), color='#c9ced4')
            k.add('gloss', disc(0.048, 28, axis='z').move(z=0.003), color='#efe8d6', cull=False)
            holes = [[(0.034 * math.cos(a) + q[0], 0.034 * math.sin(a) + q[1]) for q in ellipse(0.0155, 0.0155, 10)] for a in np.linspace(-40, 230, 10) * DEG]
            k.add('chrome', prism(ellipse(0.092, 0.092, 28), 0.0016, 0.0, holes=holes).move(z=0.0085), color='#c9ced4', cull=False)
            for i, a in enumerate(np.linspace(-40, 230, 10) * DEG):
                text(k, str((i + 1) % 10), 0.006, (0.034 * math.cos(a), 0.034 * math.sin(a), 0.0034), color='#22201d', bold=0.0)
            k.add('chrome', lathe([(0.018, 0.0), (0.016, 0.004), (0, 0.005)], 16).rot(x=90).move(z=0.009), color='#c9ced4')
            k.add('chrome', box(0.006, 0.016, 0.006, 0.002, 1), at=(0.03, -0.043, 0.012), rot=(0, 0, 35), color='#c9ced4')
        else:
            for i in range(12):
                k.add('plastic', box(0.021, 0.017, 0.012, 0.004, 2), at=(-0.027 + 0.027 * (i % 3), 0.036 - 0.024 * (i // 3), 0.003), color='#efe9dc')
                text(k, '123456789*0#'[i], 0.007, (-0.027 + 0.027 * (i % 3), 0.036 - 0.024 * (i // 3), 0.0092), color='#22201d', bold=0.005)
    k.add('metal', prism(rrect(0.05, 0.022, 0.004, 2), 0.003, 0.0008, 1), at=(0.05, 0.095, t - 0.0045), rot=(-5, 0, 0), color='#c9ced4')
    k.add('plastic', box(0.022, 0.0028, 0.002), at=(0.05, 0.096, t - 0.0025), color='#050505', cull=False)
    text(k, 'NO CHANGE GIVEN', 0.0068, (-0.028, 0.098, t - 0.0035), (-5, 0, 0), color='#e8dcc0', maxw=0.075)
    # receiver on its hook at the left, vertical
    with k.frame(at=(-w / 2 - 0.02, 0.0, 0.05), rot=(0, -90, 90)):
        _handset(k, col)
    k.add('chrome', tube([(-w / 2 + 0.01, 0.085, 0.06), (-w / 2 - 0.02, 0.083, 0.06), (-w / 2 - 0.028, 0.1, 0.075)], 0.004, 7, smooth=4), color='#c9ced4')
    coil = []
    for t_ in np.linspace(0, 1, 90):
        x = -w / 2 - 0.02 + 0.075 * t_
        y = -0.1 - 0.17 * math.sin(math.pi * t_) ** 0.8 - 0.07 * t_
        coil.append((x + 0.0065 * math.sin(t_ * 150), y, 0.045 + 0.0065 * math.cos(t_ * 150)))
    k.add('rubber', tube(coil, 0.002, 4, smooth=0), color=C.rubber, crevice=0)


def _booth_stool(k: Kit, x, z, y0, h=0.62, r=0.16, col: Col = C.charcoal, slot='fabric') -> None:
    with k.frame(at=(x, y0, z)):
        _pad(k, slot, 2 * r, 2 * r, 0.06, h - 0.06, col, n=28)
        k.add('metal', cyl(0.016, h - 0.08, seg=14, caps='none').move(y=(h - 0.08) / 2 + 0.012), color='#2d3034')
        k.add('metal', cyl(r * 0.8, 0.02, 0.04, seg=28, caps='top').move(y=0.012), color='#2d3034')
        k.add('metal', cyl(r * 0.5, 0.012, seg=20).move(y=h - 0.068), color='#2d3034')


def _shell_path(w, d, r, ox, n=9) -> np.ndarray:
    """(x, z) path from the right jamb round the back to the left jamb."""
    zf = d / 2
    c = [(w / 2 - r, zf - r, 90, 0), (w / 2 - r, -zf + r, 0, -90), (-w / 2 + r, -zf + r, -90, -180), (-w / 2 + r, zf - r, 180, 90)]
    p = [(ox, zf)]
    for cx, cz, a0, a1 in c:
        p += [(cx + r * math.cos(a * DEG), cz + r * math.sin(a * DEG)) for a in np.linspace(a0, a1, n)]
    p.append((-ox, zf))
    return np.array(p)


def _pb_pod(k: Kit, w, h, d) -> None:
    """Acoustic pod: lacquered shell, felt-lined, black door frame, LED ring, a shelf just big enough for regret."""
    col = k.accent(C.teal_deep)
    base = 0.07
    r = 0.11
    t = 0.07
    roof = 0.12
    ox = w / 2 - 0.105
    y1 = h - roof
    P = _shell_path(w, d, r, ox)
    k.add('paint', _wall(P, base, h - 0.05), color=col, uv='box')
    # horizontal panel joints
    for y in (base + (h - base) * 0.335, base + (h - base) * 0.67):
        k.add('plastic', tube([(x, y, z) for x, z in _shift(P, 0.0002)], 0.0016, 4, smooth=0), color=col.shade(0.25), cull=False, crevice=0)
    k.add('paint', loft(rings_of(rrect(w, d, r, 8), ((0.0, h - 0.05), (0.004, h - 0.028), (0.014, h - 0.011), (0.03, h - 0.002), (0.045, h))), caps=False, sharp=70)._like(uv=None), color=col, uv='box')
    k.add('paint', fan(rings_of(rrect(w, d, r, 8), ((0.045, h),))[0], (0.6,)), color=col, uv='box')
    # roof vents and extractor
    for i in range(7):
        k.add('plastic', slab(0.34, 0.001, 0.012, 0.0055, 0.0, cseg=3), at=(0, h + 0.0004, -d * 0.18 + i * 0.026), color='#0c0d0e', cull=False, crevice=0)
    # plinth on levelling feet
    k.add('paint', _wall(_shift(_shell_path(w, d, r, ox - 0.02), -0.03), 0.012, base), color='#17181a', uv='box')
    k.add('paint', box(2 * ox, base - 0.012, 0.02), at=(0, (base + 0.012) / 2, d / 2 - 0.05), color='#17181a')
    # felt lining, floor, ceiling
    In = _shift(P, -t)
    zi = d / 2 - 0.05
    In = np.concatenate([[(ox, zi)], In[1:-1][In[1:-1][:, 1] < zi - 0.004], [(-ox, zi)]])  # stop behind the door frame
    k.add('felt', _wall(In, base + 0.012, y1).flip(), color='#b9b4a8', uv='box')
    n = 7
    for i in range(1, n):  # routed grooves of the acoustic panels
        y = base + 0.55 + (y1 - base - 0.6) * i / n
        k.add('plastic', tube([(x, y, z) for x, z in _shift(P, -t - 0.0006)[2:-2]], 0.0032, 4, smooth=0), color='#57534b', cull=False, crevice=0)
    k.add('fabric', plane(w - 2 * t + 0.02, d - t - 0.04, 3, 3, axis='y'), at=(0, base + 0.013, 0.01), color='#33373c', uv='box')
    k.add('paint', plane(w - 2 * t + 0.02, d - t - 0.04, 3, 3, axis='y').flip(), at=(0, y1, 0.01), color='#e8e6e0', uv='box')
    k.add('glow', prism(ellipse(0.42, 0.42, 36), 0.006, holes=[ellipse(0.37, 0.37, 36)]).rot(x=90), at=(0, y1 - 0.012, 0.0), color=(9.0, 7.6, 5.8), cull=False)
    k.add('plastic', cyl(0.215, 0.012, seg=32, caps='none').move(0, y1 - 0.006, 0), color='#d9d7d1')
    for i in range(5):
        k.add('plastic', box(0.2, 0.002, 0.008), at=(0, y1 - 0.001, -0.05 + i * 0.024), color='#1a1b1d', cull=False)
    # shelf, socket plate, notes, stool
    ys = 1.02 if h > 2 else h * 0.47
    zb = -d / 2 + t
    k.add('birch', oslab(rrect(w - 2 * t - 0.004, 0.34, 0.05, 5), 0.024, 0.002, scales=(0.6,)), at=(0, ys - 0.012, zb + 0.172), grain='x', uv='box', faces={'pz': 'ply'})
    for s in (-1, 1):
        k.add('paint', prism([(0, 0), (0.26, 0), (0, -0.12)], 0.006, 0.001, 1).rot(y=-90), at=(s * 0.3, ys - 0.025, zb + 0.002), color='#26282b')
    k.add('plastic', prism(rrect(0.16, 0.08, 0.008, 3), 0.006, 0.002, 1), at=(w * 0.2, ys + 0.12, zb + 0.004), color='#e9e7e1')
    for sx in (-0.036, 0.036):
        k.add('plastic', disc(0.02, 16, axis='z'), at=(w * 0.2 + sx, ys + 0.12, zb + 0.0076), color='#8b8984', cull=False)
    k.add('paper', box(0.15, 0.012, 0.2), at=(-w * 0.17, ys + 0.007, zb + 0.18), rot=(0, 12, 0), color='#f0ecdf')
    with k.frame(at=(-w * 0.17, ys + 0.0135, zb + 0.18), rot=(-90, 12, 0)):
        text(k, 'you were on mute', 0.013, (0, 0.05, 0), color='#26364d', maxw=0.13, bold=0.0)
        text(k, 'the whole time', 0.013, (0, 0.022, 0), color='#26364d', maxw=0.13, bold=0.0)
    k.add('plastic', cyl(0.0038, 0.14, seg=6, axis='x'), at=(-w * 0.13, ys + 0.017, zb + 0.24), rot=(0, 32, 0), color=C.coral_deep)
    _booth_stool(k, 0.04, 0.09, base + 0.013, 0.64, 0.155, col)
    # front: black frame, glass door
    y0 = base
    fh = h - 0.075 - y0
    zf = d / 2 - 0.018
    k.add('paint', _wall(np.array([[-ox - 0.004, d / 2 - 0.0012], [ox + 0.004, d / 2 - 0.0012]]), h - 0.08, h - 0.042), color=col, uv='box')
    fr = 0.045
    outer = [(-ox - 0.004, y0), (ox + 0.004, y0), (ox + 0.004, y0 + fh), (-ox - 0.004, y0 + fh)]
    head = 0.13
    holes = [[(-ox + 0.018, y0 + 0.018), (ox - 0.018, y0 + 0.018), (ox - 0.018, y0 + fh - head), (-ox + 0.018, y0 + fh - head)]]
    k.add('paint', prism(outer, 0.036, 0.0025, 2, holes=holes), at=(0, 0, zf), color='#1b1c1e', cull=False)
    dw, dh = 2 * ox - 0.036 - 0.008, fh - head - 0.018 - 0.008
    dy = y0 + 0.018 + 0.004 + dh / 2
    leaf = [(-dw / 2, -dh / 2), (dw / 2, -dh / 2), (dw / 2, dh / 2), (-dw / 2, dh / 2)]
    k.add('paint', prism(leaf, 0.03, 0.002, 1, holes=[rrect(dw - 2 * fr, dh - 2 * fr, 0.012, 3)]), at=(0, dy, zf + 0.001), color='#232528', cull=False)
    k.add('clear', plane(dw - 2 * fr, dh - 2 * fr), at=(0, dy, zf + 0.004), color=(0.02, 0.024, 0.026), cull=False)
    k.add('rubber', prism(rrect(dw + 0.056, dh + 0.04), 0.004, 0.0, holes=[rrect(dw - 0.02, dh - 0.02)]), at=(0, dy, zf - 0.0195), color=C.rubber, cull=False)  # seal behind the gap
    # etched band so that nobody walks into it again
    gw_ = dw - 2 * fr
    for y_, h_ in ((0.0, 0.05), (0.036, 0.004), (-0.036, 0.004)):
        k.add('frost', plane(gw_, h_), at=(0, dy + 0.075 + y_, zf + 0.0054), color='#dfe5e6', cull=False)
    text(k, 'GLASS. AS DISCUSSED.', 0.0155, (0, dy + 0.075, zf + 0.006), color='#23373a', bold=0.016, track=1.3, maxw=gw_ * 0.8)
    with k.frame(at=(dw / 2 - fr / 2, dy, zf + 0.0165)):
        hw.bar_handle(k, 0.46, vertical=True, r=0.0085, out=0.02, slot='metal', color='#8b9096')
    for y in (dy - dh * 0.42, dy + dh * 0.42):
        with k.frame(at=(-dw / 2 - 0.002, y, zf + 0.0165)):
            hw.hinge(k, 0.085, 0.0065, '#3a3d41')
    ty = y0 + fh - head / 2 + 0.003
    text(k, 'ON MUTE', 0.052, (-ox + 0.045, ty + 0.013, zf + 0.018), color='#ece8df', align='l', bold=0.024, track=1.1)
    text(k, 'BOOTH 2. BOOTH 1 IS ON A CALL ABOUT BOOTH 2.', 0.0105, (-ox + 0.046, ty - 0.036, zf + 0.018), color='#a9a69e', align='l', maxw=ox * 1.1)
    k.add('glow', prism(rrect(0.1, 0.014, 0.0068, 4), 0.004), at=(ox - 0.1, ty, zf + 0.0185), color=(0.25, 1.9, 0.75), cull=False)
    hw.cable(k, [(-w * 0.3, 0.035, -d / 2 + 0.03), (-w * 0.32, 0.012, -d / 2 + 0.004), (-w * 0.4, 0.006, -d / 2 + 0.006)], 0.004)


def _pb_cabin(k: Kit, w, h, d) -> None:
    """Walnut telephone cabin with folding doors of reeded glass and a lantern sign."""
    col = k.accent('#b5362b', '#1f4a42')
    p = 0.075
    base = 0.11
    head = 0.27
    top = h - head
    sx, sz = w / 2 - p / 2 - 0.012, d / 2 - p / 2 - 0.012
    # posts with a brass shoe
    for x in (-sx, sx):
        for z in (-sz, sz):
            k.add('walnut', box(p, top - 0.02, p, 0.008, 3), at=(x, top / 2 + 0.01, z), grain='y')
            k.add('brass', box(p + 0.004, base, p + 0.004, 0.003, 1), at=(x, base / 2, z), color=WHITE, grain='x')
    # plinth, head and cornice
    k.add('walnut', box(w - 0.05, base - 0.006, d - 0.05, 0.003, 1), at=(0, base / 2 + 0.002, 0), grain='x', color=grey(0.7))
    o = rrect(w - 0.026, d - 0.026, 0.01, 2)
    k.add('walnut', loft(rings_of(o, ((0.0, top), (0.0, h - 0.07), (-0.006, h - 0.06), (-0.013, h - 0.045), (-0.013, h - 0.02), (0.01, h - 0.006), (0.05, h))), caps=False, sharp=35)._like(uv=None), grain='x', uv='box')
    k.add('walnut', fan(rings_of(o, ((0.05, h),))[0], (0.5,)), grain='x', uv='box')
    k.add('walnut', loft(rings_of(o, ((0.1, top), (0.0, top))), caps=False)._like(uv=None), grain='x', uv='box')
    # lantern sign on three sides: opal glass, letters in front of it
    for yaw, L, zz in ((0, w - 0.2, d / 2 - 0.013), (90, d - 0.2, w / 2 - 0.013), (-90, d - 0.2, w / 2 - 0.013)):
        with k.frame(rot=(0, yaw, 0)):
            y = top + (h - 0.07 - top) / 2
            hh = h - 0.07 - top - 0.05
            k.add('glow', prism(rrect(L, hh, 0.02, 4), 0.004).drop('nz'), at=(0, y, zz + 0.0005), color=(1.5, 1.12, 0.66), cull=False)
            fr = [(x_, y_, 0) for x_, y_ in rrect(L, hh, 0.02, 4)]
            k.add('brass', sweep([(-0.006, 0), (0.006, 0), (0.004, 0.007), (-0.004, 0.007)], fr, closed=True, up=(0, 0, 1)), at=(0, y, zz), color=WHITE)
            text(k, 'TELEPHONE', hh * 0.5, (0, y, zz + 0.0032), color=col.shade(0.75), face='retro', bold=0.022, track=1.25, maxw=L * 0.84)
    # side and back walls: panel below, glass above
    ym = base + 0.86
    for yaw, L, zz in ((90, 2 * sz - p, sx), (-90, 2 * sz - p, sx), (180, 2 * sx - p, sz)):
        with k.frame(rot=(0, yaw, 0)):
            solid = yaw == 180
            yt = top if solid else ym
            k.add('walnut', box(L, yt - base, 0.018), at=(0, (yt + base) / 2, zz), grain='y')
            for i in range(2 if solid else 1):
                hh = (yt - base) / (2 if solid else 1)
                yy = base + hh * (i + 0.5)
                fr = [(-L / 2 + 0.07, -hh / 2 + 0.07, 0), (L / 2 - 0.07, -hh / 2 + 0.07, 0), (L / 2 - 0.07, hh / 2 - 0.07, 0), (-L / 2 + 0.07, hh / 2 - 0.07, 0)]
                k.add('walnut', sweep(round_poly([(-0.011, 0.0), (0.011, 0.0), (0.011, 0.005), (0.003, 0.013), (-0.005, 0.011), (-0.011, 0.003)], 0.002, 1), fr, closed=True, up=(0, 0, 1)), at=(0, yy, zz + 0.009), grain='x')
            if not solid:
                k.add('walnut', box(L, 0.05, 0.034, 0.006, 2), at=(0, ym, zz), grain='x')
                m = 3
                for i in range(m):  # three lights with glazing bars
                    gh = (top - ym - 0.03) / m
                    k.add('clear', plane(L, gh, 1, 1), at=(0, ym + 0.025 + gh * (i + 0.5), zz), color=(0.034, 0.04, 0.036), cull=False)
                    if i:
                        k.add('walnut', box(L, 0.022, 0.026, 0.004, 1), at=(0, ym + 0.025 + gh * i, zz), grain='x')
    # folding doors: two leaves, a finger's width ajar at the fold, closing against a stop
    k.add('walnut', box(2 * sx - p, 0.05, 0.018, 0.002, 1), at=(0, top - 0.02, d / 2 - 0.085), grain='x', color=grey(0.7))
    L = 2 * sx - p - 0.006
    lw = L / 2
    fold = 5.0
    dh = top - base - 0.014
    for s in (-1, 1):
        with k.frame(at=(s * L / 2, base + 0.008 + dh / 2, d / 2 - 0.04), rot=(0, -s * fold, 0)):
            cx = -s * (lw / 2 - 0.001)
            st = 0.05
            y2 = -dh / 2 + 0.42
            hole = [(cx - lw / 2 + st, y2), (cx + lw / 2 - st, y2), (cx + lw / 2 - st, dh / 2 - st), (cx - lw / 2 + st, dh / 2 - st)]
            k.add('walnut', prism([(cx - lw / 2, -dh / 2), (cx + lw / 2, -dh / 2), (cx + lw / 2, dh / 2), (cx - lw / 2, dh / 2)], 0.03, 0.003, 2, holes=[hole]), grain='y')
            gw, gh = lw - 2 * st, dh / 2 - st - y2
            nr = max(5, round(gw / 0.02))  # reeded glass: real half rounds
            pr = []
            for i in range(nr):
                pr += [(-gw / 2 + gw * (i + f) / nr, 0.0035 * math.sin(math.pi * f)) for f in (0.0, 0.3, 0.7)]
            pr.append((gw / 2, 0.0))
            G = np.array([[(x_, yy, z_) for x_, z_ in pr] for yy in (-gh / 2, gh / 2)])
            k.add('clear', sheet(G, sharp=50), at=(cx, y2 + gh / 2, 0.0), color=(0.17, 0.2, 0.175), cull=False)
            fr = [(-lw / 2 + st + 0.02, -0.13, 0), (lw / 2 - st - 0.02, -0.13, 0), (lw / 2 - st - 0.02, 0.13, 0), (-lw / 2 + st + 0.02, 0.13, 0)]
            k.add('brass', box(lw - 0.02, 0.15, 0.0016), at=(cx, -dh / 2 + 0.085, 0.0158), color='#e2d6bd', grain='x')
            k.add('walnut', sweep(round_poly([(-0.009, 0.0), (0.009, 0.0), (0.009, 0.004), (0.003, 0.01), (-0.004, 0.009), (-0.009, 0.003)], 0.0015, 1), fr, closed=True, up=(0, 0, 1)), at=(cx, -dh / 2 + 0.3, 0.015), grain='x')
            if s > 0:
                with k.frame(at=(cx - lw / 2 + st / 2 + 0.002, -0.06, 0.015)):
                    with k.frame(rot=(0, 0, 90)):
                        hw.bow_handle(k, 0.2, 0.034, 0.016, 0.006, slot='brass', color=WHITE)
                    text(k, 'PULL. HARDER.', 0.0055, (0.0, -0.125, 0.0002), color='#d9c9a2', slot='brass', maxw=0.045)
    # inside
    yf = base + 0.005
    k.add('rubber', plane(w - 2 * p, d - 2 * p, 2, 2, axis='y'), at=(0, yf, 0), color='#3a2a22', uv='box')
    k.add('paint', plane(w - 0.16, d - 0.16, 2, 2, axis='y').flip(), at=(0, top + 0.002, 0), color='#e6d9bd', uv='box')
    k.add('glow', sphere(0.115, 20, 8, -90, 0).scale(1, 0.5, 1), at=(0, top - 0.004, 0.02), color=(19.0, 13.6, 7.6), cull=False)
    k.add('brass', torus(0.118, 0.007, 30, 8), at=(0, top - 0.005, 0.02), color=WHITE)
    zb = -sz + 0.018
    with k.frame(at=(0.08, 1.36, zb)):
        k.add('oak', box(0.3, 0.46, 0.018, 0.006, 2), at=(0, 0, 0.0), grain='y', color='#c98f55')
        with k.frame(at=(0.0, 0.0, 0.009)):
            _wall_phone(k, '#1c1a19', dial=True)
    k.add('walnut', oslab(round_poly([(-0.36, 0.13), (-0.36, -0.13), (0.36, -0.13), (0.36, 0.13)], [0.002, 0.09, 0.09, 0.002], 6), 0.024, 0.004, scales=(0.6,)), at=(0, 1.0, zb + 0.14), grain='x', uv='box')
    k.add('paper', box(0.2, 0.052, 0.26, 0.002, 1), at=(-0.2, 1.039, zb + 0.14), rot=(0, 6, 0), color='#e3b23c')
    text(k, 'PEOPLE WHO WILL', 0.014, (-0.2, 1.0655, zb + 0.11), (-90, 6, 0), color='#1f1c18', face='retro', maxw=0.17)
    text(k, 'NOT PICK UP A–Z', 0.014, (-0.2, 1.0655, zb + 0.14), (-90, 6, 0), color='#1f1c18', face='retro', maxw=0.17)
    with k.frame(at=(-sx + 0.2, 0, -0.04)):  # seat on a wall bracket
        _pad(k, 'leather', 0.3, 0.3, 0.05, 0.53, col, n=28)
        k.add('brass', tube([(0, 0.525, 0), (0, 0.42, 0), (-0.1, 0.36, 0), (-0.17, 0.36, 0)], 0.012, 10, smooth=5), color=WHITE)


def _pb_capsule(k: Kit, w, h, d) -> None:
    """1970s fibreglass capsule: one rounded tube with a porthole-shaped front, white inside, push-button phone."""
    col = k.accent('#d5641c', '#d5641c', '#d5641c')
    base = 0.09
    H = h - base
    R = min(0.34, w * 0.31)
    o = np.array(rrect(w, H, R, 12))
    yc = base + H / 2

    def ring(ins, z):
        q = inset(o, ins)
        return np.column_stack([q[:, 0], q[:, 1] + yc, np.full(len(q), z)])
    zf, zb = d / 2, -d / 2
    lip = 0.135
    outer = [ring(0.12, zb), ring(0.045, zb + 0.016), ring(0.008, zb + 0.05), ring(0.0, zb + 0.1), ring(0.0, 0.0), ring(0.0, zf - 0.09), ring(0.01, zf - 0.04), ring(0.035, zf - 0.012), ring(0.07, zf), ring(lip - 0.03, zf - 0.002), ring(lip - 0.008, zf - 0.012), ring(lip, zf - 0.035), ring(lip, zf - 0.06)]
    g = loft(outer, caps=False, sharp=70)._like(uv=None)
    cen = np.array([0, yc, 0])
    fn, _ = g.face_normals()
    c = np.add.reduceat(g.v[g.lv], g.ls, axis=0) / g.lt[:, None]
    mid = np.abs(c[:, 2]) < 0.2
    if ((c - cen) * fn)[mid].sum() < 0:
        g = g.flip()
    k.add('gloss', g, color=col, uv='box')
    q = ring(0.12, zb)
    k.add('gloss', Geo(q, [list(range(len(q)))[::-1]]), color=col, uv='box')
    # moulded ribs round the tube, a white pin stripe between them
    for z, c_, rr in ((-0.06, col.shade(0.94), 0.011), (0.0, lin('#efe7d6'), 0.007), (0.06, col.shade(0.94), 0.011)):
        q = inset(o, 0.003)
        k.add('gloss', tube([(x, y + yc, z * d) for x, y in q], rr, 6, smooth=0, closed=True), color=c_)
    # liner
    inner = [ring(lip, zf - 0.06), ring(0.075, zf - 0.075), ring(0.06, zf - 0.11), ring(0.06, zb + 0.14), ring(0.085, zb + 0.09), ring(0.16, zb + 0.075)]
    g = loft(inner, caps=False, sharp=70)._like(uv=None)
    fn, _ = g.face_normals()
    c = np.add.reduceat(g.v[g.lv], g.ls, axis=0) / g.lt[:, None]
    mid = np.abs(c[:, 2]) < 0.2
    if ((c - cen) * fn)[mid].sum() > 0:
        g = g.flip()
    white = lin('#ece4d2')
    k.add('gloss', g, color=white, uv='box')
    k.add('gloss', Geo(ring(0.16, zb + 0.075), [list(range(len(o)))]), color=white, uv='box')
    # smoked acrylic front in a rubber seal; a cut-out grips the hand
    q = inset(o, lip + 0.002)
    ring3 = np.column_stack([q[:, 0], q[:, 1] + yc, np.full(len(q), zf - 0.045)])
    P, T, _ = planar(q, [], 0.4)
    k.add('clear', Geo(np.column_stack([P[:, 0], P[:, 1] + yc, np.full(len(P), zf - 0.042)]), T.tolist()), color=(0.035, 0.022, 0.012), cull=False)
    k.add('rubber', tube(ring3, 0.007, 6, smooth=0, closed=True), color=C.rubber)
    with k.frame(at=(w / 2 - lip - 0.075, yc - 0.02, zf - 0.04)):
        k.add('chrome', lathe([(0.046, 0.0), (0.046, 0.007), (0.038, 0.011), (0.032, 0.006), (0.03, -0.004)], 28, sharp=50).rot(x=90), color='#d5d9dd')
        k.add('gloss', disc(0.031, 22, axis='z').move(z=0.0014), color=col.shade(0.5), cull=False)
        k.add('chrome', box(0.012, 0.058, 0.008, 0.0035, 2), at=(0, 0, 0.007), color='#d5d9dd')
    for y in (yc - H * 0.28, yc + H * 0.28):
        k.add('chrome', cyl(0.009, 0.09, seg=12, bevel=0.002).move(-w / 2 + lip + 0.004, y, zf - 0.032), color='#d5d9dd')
    # interior: bench seat moulded in, carpet, light dome, phone, shelf
    k.add('boucle', plane(w - 0.3, d - 0.3, 2, 2, axis='y'), at=(0, base + 0.0625, 0), color='#6b3a1d', uv='box')
    k.add('glow', sphere(0.15, 22, 7, -90, 0).scale(1, 0.4, 1), at=(0, h - 0.062, 0.04), color=(4.6, 3.3, 1.9), cull=False)
    k.add('chrome', torus(0.152, 0.008, 32, 8), at=(0, h - 0.0635, 0.04), color='#d5d9dd')
    with k.frame(at=(0.1, 1.36, zb + 0.078)):
        k.add('gloss', prism(rrect(0.38, 0.5, 0.08, 6), 0.012, 0.004, 2), color=col)
        with k.frame(at=(0.02, 0.0, 0.006)):
            _wall_phone(k, '#efe7d6', dial=False)
    k.add('gloss', oslab(rrect(w - 0.3, 0.26, 0.1, 7), 0.04, 0.015, scales=(0.6,), seg=3), at=(0, 0.98, zb + 0.19), color=col, uv='box')
    flat_magazine(k, -0.2, 1.0005, zb + 0.2, 14, 5, 0.19, 0.25)
    _booth_stool(k, 0.0, 0.08, base + 0.062, 0.56, 0.165, '#6b3a1d', 'boucle')
    # foot: a black collar and a ring of chrome
    k.add('paint', column(rrect(w - 2 * R + 0.16, d - 0.24, 0.08, 6), base + 0.03), color='#191715', uv='box')
    k.add('chrome', column(rrect(w - 2 * R + 0.18, d - 0.22, 0.09, 6), 0.012, y=0.0), color='#d5d9dd')
    k.add('chrome', fan(rings_of(rrect(w - 2 * R + 0.18, d - 0.22, 0.09, 6), ((0, 0.012),))[0], (0.9,)), color='#d5d9dd')
    # name along the sill
    text(k, 'HOLD, PLEASE', 0.045, (0, base + 0.066, zf + 0.0006), color='#efe7d6', slot='gloss', face='retro', bold=0.03, track=1.12, maxw=w - 2 * R)
    for s in (-1, 1):
        text(k, '1', 0.3, (s * (w / 2 + 0.0004), yc, -d * 0.27), (0, 90 * s, 0), color='#efe7d6', slot='gloss', face='retro', bold=0.05, res=5)


def _pb_crittall(k: Kit, w, h, d) -> None:
    """Steel-framed glass box: slim mullions, birch desk, a neon that does the talking."""
    col = k.accent('#ff4f8b', '#ff4f8b', '#ff4f8b', '#ff4f8b')
    s = 0.03
    st = lin(BLACK_STEEL)
    sx, sz = w / 2 - s / 2, d / 2 - s / 2
    y0, y1 = 0.06, h - 0.05
    for x in (-sx, sx):
        for z in (-sz, sz):
            k.add('paint', box(s, h - 0.012, s, 0.002, 1), at=(x, h / 2 + 0.004, z), color=st)
            with k.frame(at=(x, 0, z)):
                hw.glide(k, 0.016, 0.01)
    for y, hh in ((y0 - 0.015, 0.05), (y1 + 0.022, 0.05)):
        for z in (-sz, sz):
            k.add('paint', box(2 * sx - s, hh, s, 0.002, 1), at=(0, y, z), color=st)
        for x in (-sx, sx):
            k.add('paint', box(s, hh, 2 * sz - s, 0.002, 1), at=(x, y, 0), color=st)
    bar_ = 0.016
    rows = 4
    lo, hi = y0 + 0.01, y1 - 0.003
    for yaw, L, zz, cols in ((90, 2 * sz - s, sx, 3), (-90, 2 * sz - s, sx, 3), (180, 2 * sx - s, sz, 3)):
        with k.frame(rot=(0, yaw, 0)):
            k.add('clear', plane(L, hi - lo), at=(0, (lo + hi) / 2, zz), color=(0.028, 0.034, 0.034), cull=False)
            if yaw == 180:
                k.add('cork', plane(L, (hi - lo) * 0.33), at=(0, lo + (hi - lo) * 0.575, zz - 0.006), rot=(0, 180, 0), cull=False, uv='box')
                k.add('paint', plane(L, (hi - lo) * 0.33), at=(0, lo + (hi - lo) * 0.575, zz - 0.004), color=st, cull=False, uv='box')
            for i in range(1, cols):
                k.add('paint', box(bar_, hi - lo, 0.02), at=(-L / 2 + L * i / cols, (lo + hi) / 2, zz), color=st)
            for i in range(1, rows):
                k.add('paint', box(L, bar_, 0.02), at=(0, lo + (hi - lo) * i / rows, zz), color=st)
    # door leaf: narrow side light at the left, door at the right
    zz = sz
    sl = (2 * sx - s) * 0.24
    x0 = -sx + s / 2
    k.add('paint', box(s, hi - lo, s, 0.002, 1), at=(x0 + sl, (lo + hi) / 2, zz), color=st)
    k.add('clear', plane(sl, hi - lo), at=(x0 + sl / 2, (lo + hi) / 2, zz), color=(0.028, 0.034, 0.034), cull=False)
    for i in range(1, rows):
        k.add('paint', box(sl, bar_, 0.02), at=(x0 + sl / 2, lo + (hi - lo) * i / rows, zz), color=st)
    dx0, dx1 = x0 + sl + s / 2 + 0.003, sx - s / 2 - 0.003
    dw, dh = dx1 - dx0, hi - lo - 0.008
    cx, cy = (dx0 + dx1) / 2, (lo + hi) / 2
    f = 0.034
    k.add('paint', prism([(-dw / 2, -dh / 2), (dw / 2, -dh / 2), (dw / 2, dh / 2), (-dw / 2, dh / 2)], 0.028, 0.0015, 1, holes=[[(-dw / 2 + f, -dh / 2 + 0.2), (dw / 2 - f, -dh / 2 + 0.2), (dw / 2 - f, dh / 2 - f), (-dw / 2 + f, dh / 2 - f)]]), at=(cx, cy, zz + 0.002), color=st, cull=False)
    gh = dh - 0.2 - f
    gy = cy - dh / 2 + 0.2 + gh / 2
    k.add('clear', plane(dw - 2 * f, gh), at=(cx, gy, zz + 0.002), color=(0.028, 0.034, 0.034), cull=False)
    k.add('paint', box(bar_, gh, 0.02), at=(cx, gy, zz + 0.002), color=st)
    for i in range(1, rows):
        yy = lo + (hi - lo) * i / rows
        if yy > gy - gh / 2 + 0.04:
            k.add('paint', box(dw - 2 * f, bar_, 0.02), at=(cx, yy, zz + 0.002), color=st)
    with k.frame(at=(cx - dw / 2 + f / 2, 1.05, zz + 0.0162)):  # lever and rose
        k.add('brass', prism(rrect(0.024, 0.15, 0.004, 2), 0.003, 0.0008, 1), color=WHITE)
        k.add('brass', tube(fillet([(0, 0.03, 0), (0, 0.03, 0.022), (0.1, 0.03, 0.022)], 0.01, 4), 0.0068, 9, smooth=0, caps='round'), color=WHITE)
        with k.frame(at=(0, -0.045, 0.0016)):
            hw.cam_lock(k, 0.007, '#d9b777')
    for y in (cy - dh * 0.38, cy, cy + dh * 0.38):
        with k.frame(at=(dx1 + 0.002, y, zz + 0.016)):
            hw.hinge(k, 0.09, 0.0065, '#26282b')
    # floor, roof
    k.add('oak', box(w - 2 * s, 0.018, d - 2 * s), at=(0, y0, 0), grain='x')
    k.add('paint', box(w - 0.004, 0.02, d - 0.004, 0.003, 1), at=(0, h - 0.0105, 0), color=st)
    k.add('ply', plane(w - 2 * s, d - 2 * s, 2, 2, axis='y').flip(), at=(0, y1 + 0.004, 0), color='#ffffff', uv='box')
    # inside: desk across the back, lamp, a microphone arm, stool, pinned notes
    yd = 0.76
    k.add('birch', box(w - 2 * s - 0.004, 0.026, 0.42, 0.001, 1), at=(0, yd - 0.013, -sz + s / 2 + 0.215), grain='x', faces={'pz': 'ply'})
    for x in (-1, 1):
        k.add('paint', hw.rhs((x * (sx - 0.05), yd - 0.036, -sz + 0.02), (x * (sx - 0.05), yd - 0.036, -sz + 0.42), 0.024, 0.02, 0.002), color=st)
    k.add('paint', tube([(0.32, y1 + 0.006, -0.06), (0.32, y1 - 0.5, -0.06)], 0.003, 5, smooth=0), color='#141516')
    k.add('paint', lathe([(0.012, 0.075), (0.02, 0.07), (0.05, 0.05), (0.105, 0.0), (0.102, 0.0), (0.048, 0.044), (0.0, 0.058)], 28, sharp=50), at=(0.32, y1 - 0.57, -0.06), color=col.shade(0.7), cull=False)
    k.add('glow', sphere(0.034, 14, 8), at=(0.32, y1 - 0.56, -0.06), color=(14.0, 9.6, 5.4))
    k.add('glow', disc(0.088, 20).flip(), at=(0.32, y1 - 0.556, -0.06), color=(22.0, 15.0, 8.5), cull=False)
    zb = -sz + 0.018
    # neon: letters bent from one tube each, on a dark enamel board
    bw_ = min(0.98, w - 0.12)
    k.add('paint', prism(rrect(bw_, 0.36, 0.015, 3), 0.012, 0.002, 1), at=(0, y1 - 0.235, zb + 0.012), color='#15171c', uv='box')
    _neon(k, 'ECHO', 0.165, (0, y1 - 0.165, zb + 0.042), col, power=6.0, r=0.0085, aspect=0.8, gap=0.5)
    _neon(k, 'CHAMBER', 0.066, (0, y1 - 0.335, zb + 0.036), lin((1.0, 0.86, 0.66)), power=4.2, r=0.0042, aspect=0.8, gap=0.52)
    for i, (x, y, c) in enumerate(((-0.24, 1.28, '#f2d34f'), (-0.12, 1.31, '#f2a7c0'), (0.16, 1.27, '#f2d34f'), (0.29, 1.34, '#9fd8c8'))):
        k.add('paper', plane(0.076, 0.076), at=(x, y, zb + 0.0012 * (i % 2 + 1)), rot=(-4, 0, k.r(-7, 7)), color=c, cull=False)
        text(k, ('mute.', 'unmute!', 'who said that', 'MUTE')[i], 0.011, (x, y, zb + 0.004), (-4, 0, 0), color='#22262c', bold=0.0, maxw=0.066)
    with k.frame(at=(0.2, yd, zb + 0.16)):  # microphone on a boom
        k.add('paint', cyl(0.05, 0.012, seg=22, bevel=0.003).move(y=0.006), color='#1c1d1f')
        k.add('metal', tube([(0, 0.01, 0), (0.0, 0.2, -0.02), (-0.06, 0.3, 0.02), (-0.14, 0.3, 0.07)], 0.005, 7, smooth=5), color='#3a3d41')
        k.add('perf', sphere(0.03, 14, 8).scale(1, 1.35, 1), at=(-0.15, 0.3, 0.078), color='#8b9096', cull=False)
        k.add('plastic', sphere(0.027, 12, 6).scale(1, 1.3, 1), at=(-0.15, 0.3, 0.078), color='#141516')
        k.add('metal', torus(0.031, 0.003, 18, 5), at=(-0.15, 0.3, 0.078), color='#3a3d41')
    _booth_stool(k, 0.0, 0.12, y0 + 0.009, 0.5, 0.165, '#d9a24a', 'leather')
    text(k, 'CAPACITY: ONE OPINION', 0.016, (x0 + sl + 0.0 + (dx1 - dx0) / 2 + 0.02, cy - dh / 2 + 0.1, zz + 0.0165), color='#cfc6b4', face='retro', bold=0.01, maxw=dw * 0.7)


#: Single-stroke capitals for bent glass tube: polylines on a 0‥1 × 0‥1 grid, arcs as (cx, cy, rx, ry, from, to)
_STROKES = {
    'A': [[(0, 0), (0.5, 1), (1, 0)], [(0.2, 0.36), (0.8, 0.36)]], 'B': [[(0, 0), (0, 1)], (0.0, 0.76, 0.75, 0.24, 90, -90), (0.0, 0.26, 0.9, 0.26, 90, -90)],
    'C': [(0.5, 0.5, 0.5, 0.5, 48, 312)], 'D': [[(0, 0), (0, 1)], (0.0, 0.5, 1.0, 0.5, 90, -90)], 'E': [[(1, 1), (0, 1), (0, 0), (1, 0)], [(0, 0.52), (0.8, 0.52)]],
    'F': [[(1, 1), (0, 1), (0, 0)], [(0, 0.52), (0.8, 0.52)]], 'G': [(0.5, 0.5, 0.5, 0.5, 48, 360)], 'H': [[(0, 0), (0, 1)], [(1, 0), (1, 1)], [(0, 0.5), (1, 0.5)]], 'I': [[(0.5, 0), (0.5, 1)]],
    'K': [[(0, 0), (0, 1)], [(1, 1), (0.05, 0.45), (1, 0)]], 'L': [[(0, 1), (0, 0), (0.9, 0)]], 'M': [[(0, 0), (0.08, 1), (0.5, 0.25), (0.92, 1), (1, 0)]], 'N': [[(0, 0), (0, 1), (1, 0), (1, 1)]],
    'O': [(0.5, 0.5, 0.5, 0.5, 100, 455)], 'P': [[(0, 0), (0, 1)], (0.0, 0.74, 0.9, 0.26, 90, -90)], 'R': [[(0, 0), (0, 1)], (0.0, 0.74, 0.9, 0.26, 90, -90), [(0.35, 0.48), (1, 0)]],
    'S': [(0.5, 0.75, 0.45, 0.25, 40, 270), (0.5, 0.25, 0.5, 0.25, 90, -140)], 'T': [[(0, 1), (1, 1)], [(0.5, 0.95), (0.5, 0)]], 'U': [[(0, 1), (0, 0.4)], (0.5, 0.4, 0.5, 0.4, 180, 360), [(1, 0.4), (1, 1)]],
    'V': [[(0, 1), (0.5, 0), (1, 1)]], 'W': [[(0, 1), (0.25, 0), (0.5, 0.8), (0.75, 0), (1, 1)]], 'X': [[(0, 0), (1, 1)], [(0, 1), (1, 0)]], 'Y': [[(0, 1), (0.5, 0.5), (1, 1)], [(0.5, 0.5), (0.5, 0)]], 'Z': [[(0, 1), (1, 1), (0, 0), (1, 0)]],
}


def _neon(k: Kit, s: str, h: float, at, col, power=3.2, r=0.0042, aspect=0.68, gap=0.34) -> float:
    """Neon lettering facing +Z, centred: a glowing tube, its dim glass between the strokes, stand-offs. Returns the width."""
    adv = lambda c: h * (0.45 if c == ' ' else 0.3 if c == 'I' else aspect + 0.16 if c in 'MW' else aspect)
    W = sum(adv(c) + h * gap for c in s) - h * gap
    x = -W / 2
    with k.frame(at=at):
        for c in s:
            a = adv(c)
            for st in _STROKES.get(c, []):
                if isinstance(st, tuple):
                    cx, cy, rx, ry, a0, a1 = st
                    n = max(6, int(abs(a1 - a0) / 18))
                    p = [(x + a * (cx + rx * math.cos(q * DEG)), h * (cy - 0.5 + ry * math.sin(q * DEG)), 0) for q in np.linspace(a0, a1, n)]
                else:
                    p = [(x + a * u, h * (v - 0.5), 0) for u, v in st]
                    if len(p) > 2:
                        p = fillet(p, h * 0.07, 3)
                k.add('glow', tube(p, r, 6, smooth=0, caps='round'), color=col.shade(power), cull=False)
                e = p[0]
                k.add('plastic', rod((e[0], e[1], -0.016), (e[0], e[1], 0), r * 0.8, 5), color='#1a1a1c', crevice=0)
            x += a + h * gap
    return W


@kind('phoneBooth', budget=21000)
def phone_booth(k: Kit) -> None:
    """0 acoustic pod (`color` = shell): 101, 109, 110 · 1 walnut cabin, reeded clear glass, lantern sign (`color` = seat and lettering):
    101, 105, 106 · 2 1970s fibreglass capsule (`color` = shell): 103 · 3 steel-framed glass box, ECHO CHAMBER in neon (`color` =
    neon): 102, 104, 107, 108. Lit inside: they light the bake. Front (door) = +Z."""
    k.gap = 0.03
    fn = (_pb_pod, _pb_cabin, _pb_capsule, _pb_crittall)[k.v % 4]
    set_back = 0.03 if k.v % 4 in (0, 3) else 0.0  # door handles stay inside the box
    with k.frame(at=(0, k.y0, -set_back / 2)):
        fn(k, k.w, k.h, k.d - set_back)


# ═════════════════════════════ things behind glass ═════════════════════════════

SNACKS = ('#cf4a2e', '#3d9a94', '#5d47a8', '#2f6fb4', '#b83a4e', '#3f9a56', '#d59a2c', '#25303c')


def snack_bag(k: Kit, i: int, w: float, h: float, at, rot=(0, 0, 0), n=4, dark=1.0) -> None:
    """Pillow bag, print to +Z, standing on `at`."""
    u = np.linspace(-1, 1, n + 1)
    puff = w * 0.17
    P = np.array([[(x * w / 2 * (1 - 0.05 * (1 - abs(y) ** 3)), y * h / 2, puff * max(0.0, 1 - abs(x) ** 2.4) ** 0.6 * max(0.0, 1 - abs(y) ** 3.2) ** 0.7) for x in u] for y in u])
    front = sheet(P, sharp=80, soft=True)
    uv = np.stack([front.v[front.lv][:, 0] / w + 0.5, front.v[front.lv][:, 1] / h + 0.5], 1)
    with k.frame(at=at, rot=rot):
        k.add(f'atlas:snack{i % 8}', front._like(uv=uv), at=(0, h / 2, 0), uv='keep', cull=False, crevice=0, color=grey(dark))
        B = P[::2, ::-2].copy()
        B[..., 2] *= -1
        k.add('gloss', sheet(B, sharp=80, soft=True), at=(0, h / 2, 0), color=lin(SNACKS[i % 8]).shade(0.7), uv='box', cull=False, crevice=0)


CANS = (('#c8432f', '#efe6d2'), ('#1f6f7a', '#e9c04a'), ('#e9e3d4', '#c8432f'), ('#24344b', '#8fc7c0'), ('#d9962c', '#4a2718'), ('#4f8a4c', '#efe6d2'), ('#7a3b77', '#f0c9d6'), ('#1f2226', '#d5641c'))


def can(k: Kit, i: int, r: float, h: float, at, seg=12, yaw=0.0) -> None:
    """Drinks can: necked aluminium ends, two-colour print with a slanted band."""
    a, b = CANS[i % len(CANS)]
    with k.frame(at=at, rot=(0, yaw, 0)):
        k.add('metal', lathe([(r * 0.8, 0.0), (r * 0.84, 0.001), (r, h * 0.05)], seg, sharp=50), color='#c5cacf', crevice=0.3)
        k.add('metal', lathe([(r, h * 0.92), (r * 0.82, h * 0.985), (r * 0.82, h), (r * 0.76, h), (r * 0.74, h * 0.985), (0, h * 0.985)], seg, sharp=40), color='#c5cacf', crevice=0.3)
        up = [h * (0.52 + 0.12 * math.sin(TAU * j / seg)) for j in range(seg)]
        ring = lambda ys: [(r * math.sin(TAU * j / seg), ys[j] if isinstance(ys, list) else ys, r * math.cos(TAU * j / seg)) for j in range(seg)]
        dn = [y - h * 0.1 for y in up]
        for lo, hi, c in ((h * 0.05, dn, a), (dn, up, b), (up, h * 0.92, a)):
            k.add('gloss', loft([ring(lo), ring(hi)], caps=False, sharp=60)._like(uv=None), color=c, uv='box', crevice=0.3)


def pet_bottle(k: Kit, r: float, h: float, at, liquid: Col, label: Col, cap: Col, seg=12) -> None:
    pr = [(r * 0.8, 0.0), (r, h * 0.04), (r, h * 0.3), (r * 0.93, h * 0.34), (r * 0.93, h * 0.56), (r, h * 0.6), (r * 0.94, h * 0.68), (r * 0.5, h * 0.86), (r * 0.38, h * 0.9), (r * 0.38, h * 0.93)]
    with k.frame(at=at):
        k.add('gloss', lathe(pr, seg, sharp=60), color=liquid, crevice=0.3)
        k.add('paper', lathe([(r * 0.95, h * 0.345), (r * 0.95, h * 0.555)], seg), color=label, crevice=0)
        k.add('plastic', cyl(r * 0.42, h * 0.07, seg=seg, caps='top').move(0, h * 0.965, 0), color=cap, crevice=0.3)


def coil(k: Kit, r: float, length: float, at, turns=5, seg=8, wire=0.0024) -> None:
    """Dispensing spiral along Z, front end at `at`."""
    n = turns * seg
    p = [(at[0] + r * math.sin(TAU * i / seg), at[1] + r + r * math.cos(TAU * i / seg) * -1, at[2] - length * i / n) for i in range(n + 1)]
    k.add('metal', tube(p, wire, 3, smooth=0, caps=None), color='#b4b9be', crevice=0.5)


def key_grid(k: Kit, cols: int, rows: int, px: float, py: float, s: float, keys: str, col: Col = '#d9dcdf', ink: Col = '#1d2024') -> None:
    """Push buttons centred on the XY plane."""
    for i in range(cols * rows):
        x, y = (i % cols - (cols - 1) / 2) * px, ((rows - 1) / 2 - i // cols) * py
        k.add('plastic', box(s, s * 0.86, 0.007, 0.0025, 1).drop('nz'), at=(x, y, 0.0035), color=col)
        if i < len(keys) and keys[i] != ' ':
            text(k, keys[i], s * 0.36, (x, y, 0.007), color=ink, bold=0.01)


# ═════════════════════════════ vending machine ═════════════════════════════

def _vend_case(k: Kit, w, h, d, col, r=0.012, front=0.06) -> None:
    """Steel cabinet, open to +Z behind a `front` deep door; louvres, compressor grille, feet, lead."""
    D = d - front
    y0 = 0.045
    g = box(w - 0.004, h - y0, D, r, 2).drop('pz').subdivide(1)
    k.add('paint', g, at=(0, y0 + (h - y0) / 2, -d / 2 + D / 2), color=col)
    k.add('paint', box(w - 0.05, 0.03, D - 0.04).drop('py'), at=(0, y0 - 0.012, -d / 2 + D / 2), color='#1b1c1e')
    for x in (-w / 2 + 0.07, w / 2 - 0.07):
        for z in (-d / 2 + 0.07, d / 2 - front - 0.05):
            with k.frame(at=(x, 0, z)):
                hw.glide(k, 0.024, 0.014, stem=0.02)
    for s in (-1, 1):
        with k.frame(at=(s * (w / 2 - 0.002), 0.26, -d / 2 + 0.2), rot=(0, 90 * s, 0)):
            for i in range(8):
                k.add('plastic', prism(rrect(0.2, 0.006, 0.0029, 2), 0.0004).drop('nz'), at=(0, -0.07 + i * 0.02, 0.0002), color='#0a0b0c', cull=False, crevice=0, uv='box')
    with k.frame(at=(0, 0.3, -d / 2), rot=(0, 180, 0)):
        k.add('perf', plane(w * 0.7, 0.36), at=(0, 0, 0.0012), color='#6b6f74', cull=False, uv='box')
        k.add('plastic', plane(w * 0.7, 0.36), at=(0, 0, 0.0004), color='#0b0c0d', cull=False)
        hw.cable(k, [(-w * 0.28, 0.0, -0.002), (-w * 0.3, -0.14, 0.006), (-w * 0.27, -0.28, 0.004), (-w * 0.4, -0.294, 0.0)], 0.0045)
        k.decal('label', 0.1, 0.062, at=(w * 0.2, 0.4, 0))


def _pay_panel(k: Kit, w, h, *, body: Col, lcd: tuple[str, str], tint=(0.35, 1.5, 1.2), keys='123456789C0E') -> None:
    """Control column on the XY plane, centred in x, top at y = 0: display, keypad, card reader, notes, coins, returns."""
    k.add('plastic', prism(rrect(w - 0.03, 0.075, 0.006, 2), 0.004, 0.0012, 1), at=(0, -0.065, 0.001), color='#0b0d0f')
    text(k, lcd[0], 0.0165, (-w / 2 + 0.026, -0.054, 0.0032), color=tint, slot='glow', face='mono', align='l', bold=0.015, maxw=w - 0.055)
    text(k, lcd[1], 0.0085, (-w / 2 + 0.026, -0.081, 0.0032), color=tuple(0.6 * c for c in tint), slot='glow', face='mono', align='l', bold=0.0, maxw=w - 0.055)
    kp = min(0.036, (w - 0.04) / 3.2)
    with k.frame(at=(0, -0.19, 0)):
        k.add('metal', prism(rrect(kp * 3.3, kp * 4.05, 0.006, 2), 0.003, 0.0008, 1), at=(0, 0, 0.0008), color='#9aa0a6')
        with k.frame(at=(0, 0, 0.002)):
            key_grid(k, 3, 4, kp, kp * 0.92, kp * 0.78, keys)
    y = -0.3
    # card reader: moulded hood with a lit slot and the usual sticker
    k.add('plastic', loft([[(a, b, z) for a, b in rrect(w * 0.62 * f, 0.07 * f, 0.008, 3)] for z, f in ((0.0, 1.0), (0.012, 0.95), (0.018, 0.8))], sharp=40), at=(0, y, 0), color='#17191c')
    k.add('glow', box(w * 0.4, 0.0035, 0.002), at=(0, y - 0.004, 0.0185), color=(0.3, 0.9, 2.2), cull=False)
    for i, r_ in enumerate((0.004, 0.0075, 0.011)):
        k.add('paper', tube([(w * 0.02 + r_ * math.cos(a), y + 0.017 + r_ * math.sin(a), 0.0182) for a in np.linspace(-0.8, 0.8, 5)], 0.0009, 4, smooth=0), color='#e9ebee', cull=False, crevice=0)
    y -= 0.085
    # note slot
    k.add('metal', prism(rrect(w * 0.6, 0.05, 0.006, 2), 0.008, 0.002, 2, holes=[rrect(w * 0.44, 0.008, 0.002, 1)]), at=(0, y, 0.003), color='#8d9399')
    k.add('glow', plane(w * 0.44, 0.008), at=(0, y, 0.0005), color=(0.25, 1.3, 0.4), cull=False)
    y -= 0.065
    k.add('metal', prism(rrect(0.045, 0.045, 0.005, 2), 0.004, 0.001, 1), at=(-w * 0.17, y, 0.002), color='#b9bec3')
    k.add('plastic', box(0.0036, 0.027, 0.002), at=(-w * 0.17, y, 0.0036), color='#050505', cull=False)
    k.add('metal', cyl(0.013, 0.012, seg=18, bevel=0.002, axis='z'), at=(w * 0.17, y, 0.006), color='#b9bec3')
    text(k, 'RETURN', 0.0055, (w * 0.17, y - 0.022, 0.0), color='#c9ccd0', maxw=0.04)
    y -= 0.1
    # coin cup: a real recess is a dark box behind a bent flap
    k.add('metal', prism(rrect(w * 0.56, 0.075, 0.008, 3), 0.005, 0.0015, 1, holes=[rrect(w * 0.42, 0.055, 0.006, 2)]), at=(0, y, 0.0015), color='#8d9399')
    k.add('plastic', plane(w * 0.42, 0.055), at=(0, y, 0.0004), color='#060708', cull=False)
    k.add('metal', sheet(np.array([[(a, b, c) for a in (-w * 0.2, w * 0.2)] for b, c in ((-0.026, 0.001), (-0.018, 0.006), (0.006, 0.0075))]), sharp=60), at=(0, y, 0), color='#a4a9ae', cull=False)
    with k.frame(at=(w * 0.32, -0.6 if h > 0.7 else -h + 0.05, 0)):
        hw.cam_lock(k, 0.011)


def _vm_snacks(k: Kit, w, h, d) -> None:
    """SNACK OVERFLOW: spiral machine behind a big window. D3 has been stuck since Tuesday."""
    col = k.accent('#c23b2e', '#c23b2e')
    fr = 0.06
    _vend_case(k, w, h, d, col, front=fr)
    zf = d / 2 - 0.013
    dark = lin('#1d2023')
    pw = min(0.235, w * 0.25)
    gx0, gx1 = -w / 2 + 0.045, w / 2 - pw - 0.02
    head = 0.17
    gy1, gy0 = h - head - 0.02, 0.45 * h / 1.85 + 0.02
    bx0, bx1, by0, by1 = gx0 + 0.03, gx1 - 0.03, 0.17, 0.17 + 0.15
    R = lambda x0, y0, x1, y1, r=0.0: [(x + (x0 + x1) / 2, y + (y0 + y1) / 2) for x, y in rrect(x1 - x0, y1 - y0, r, 3)]
    # door: one pressed frame with window, chute and marquee openings
    door = R(-w / 2, 0.045, w / 2, h, 0.014)
    k.add('paint', prism(door, fr - 0.013, 0.004, 2, holes=[R(gx0, gy0, gx1, gy1, 0.012), R(bx0, by0, bx1, by1, 0.014), R(-w / 2 + 0.035, h - head, w / 2 - 0.035, h - 0.035, 0.02)]), at=(0, 0, zf - (fr - 0.013) / 2), color=dark)
    # marquee: opal panel, dark letters
    mw, mh = w - 0.07, head - 0.035
    my = h - head + mh / 2
    k.add('glow', prism(rrect(mw, mh, 0.02, 3), 0.004).drop('nz'), at=(0, my, zf - 0.012), color=(1.75, 1.6, 1.32), cull=False)
    st = [([(-mw / 2 + i * 0.05 - 0.2, -mh / 2), (-mw / 2 + i * 0.05 - 0.17, -mh / 2), (-mw / 2 + i * 0.05 - 0.05, mh / 2), (-mw / 2 + i * 0.05 - 0.08, mh / 2)], 1) for i in range(5)]
    P, T, lab = planar(rrect(mw, mh, 0.02, 3), st)
    k.add('glow', Geo(np.column_stack([P, np.zeros(len(P))]), T[lab == 1].tolist()), at=(0, my, zf - 0.0095), color=col.shade(1.5), cull=False)
    text(k, 'SNACK OVERFLOW', mh * 0.4, (0.035, my + 0.004, zf - 0.0092), color='#2a1410', bold=0.045, track=1.1, maxw=mw * 0.8)
    # interior
    iz0, iz1 = -d / 2 + 0.14, d / 2 - fr
    cx, iw = (gx0 + gx1) / 2, gx1 - gx0 + 0.03
    white = lin('#d9dad6')
    k.add('paint', box(iw, gy1 - gy0 + 0.04, iz1 - iz0).drop('pz').flip().subdivide(2), at=(cx, (gy0 + gy1) / 2, (iz0 + iz1) / 2), color=white, cull=False)
    for s in (-1, 1):
        k.add('glow', box(0.008, gy1 - gy0 - 0.03, 0.014), at=(cx + s * (iw / 2 - 0.006), (gy0 + gy1) / 2, iz1 - 0.02), color=(4.6, 4.4, 4.0))
    rows = max(3, round((gy1 - gy0) / 0.225))
    rh = (gy1 - gy0) / rows
    names = 'ABCDEFGH'
    price = ('1.20', '0.90', '2.75', '0.40', '1.80', '3.10', '0.99')
    rng = k.rng
    ztray = iz1 - 0.055
    for j in range(rows):
        y = gy1 - rh * (j + 1) + 0.012
        kind_ = 'bags' if j < rows - 2 else 'bars' if j == rows - 2 else 'cans'
        n = max(3, round(iw / (0.125 if kind_ == 'bags' else 0.082)))
        sw = (iw - 0.02) / n
        k.add('paint', box(iw - 0.012, 0.004, ztray - iz0 - 0.02), at=(cx, y, (ztray + iz0) / 2), color='#c5c7c5')
        with k.frame(at=(cx, y - 0.0, ztray), rot=(-14, 0, 0)):
            k.add('paint', box(iw - 0.012, 0.034, 0.003, 0.0008, 1), at=(0, -0.014, 0), color='#26292d')
            for i in range(n):
                x = -iw / 2 + 0.01 + sw * (i + 0.5)
                k.add('paper', plane(min(0.056, sw * 0.7), 0.02), at=(x, -0.014, 0.0022), color='#f1efe6' if (i + j) % 5 else '#f2d34f', cull=False, crevice=0)
                text(k, f'{names[j]}{i + 1}', 0.0075, (x - min(0.024, sw * 0.3), -0.014, 0.0026), color='#1d2024', align='l', bold=0.03)
                text(k, price[(i * 3 + j) % 7], 0.006, (x + min(0.024, sw * 0.3), -0.014, 0.0026), color='#8a2f24', align='r', bold=0.0)
        for i in range(n):
            x = cx - iw / 2 + 0.01 + sw * (i + 0.5)
            if i:
                k.add('paint', box(0.0014, 0.045, ztray - iz0 - 0.04), at=(x - sw / 2, y + 0.022, (ztray + iz0) / 2), color='#b9bcba')
            if kind_ == 'cans':
                if (j, i) != (rows - 1, 2):
                    pet_bottle(k, sw * 0.4, rh * 0.78, (x, y + 0.002, ztray - 0.05), CANS[(i + 3) % 8][0], CANS[(i + 1) % 8][1], CANS[(i + 5) % 8][0]) if i % 3 == 1 else can(k, i * 3 + 1, sw * 0.4, min(0.122, rh * 0.7), (x, y + 0.002, ztray - 0.05), yaw=float(rng.uniform(0, 360)))
                    can(k, i * 3 + 1, sw * 0.4, min(0.122, rh * 0.7), (x, y + 0.002, ztray - 0.05 - sw * 0.86), 8) if i % 3 != 1 else None
                k.add('plastic', box(sw * 0.7, 0.05, 0.006), at=(x, y + 0.03, ztray - (0.12 if (j, i) != (rows - 1, 2) else 0.3)), color='#33373c')
                continue
            cr = min(sw * 0.36, 0.036 if kind_ == 'bars' else 0.045)
            coil(k, cr, (ztray - iz0) * 0.5, (x, y + 0.003, ztray - 0.012), 3, 8 if kind_ == 'bags' else 7)
            if kind_ == 'bags':
                q = (i * 3 + j * 5) % 8
                bh = min(0.175, rh * 0.82)
                bw = min(sw * 0.94, bh * 0.8)
                empty = (j, i) in ((0, 1),)
                if not empty:
                    for m, dz in enumerate((0.028, 0.095)):
                        if m == 0:
                            snack_bag(k, q, bw, bh, (x + k.r(-0.003, 0.003), y + 0.012, ztray - dz), (-4 + k.r(-3, 2), k.r(-4, 4), k.r(-1.5, 1.5)))
                        else:
                            k.decal(f'snack{q}', bw, bh, at=(x, y + 0.012 + bh / 2, ztray - dz), rot=(-3, 0, 0), color=grey(0.6))
            else:
                q = (i * 5 + 2) % 8
                a, b = CANS[q]
                with k.frame(at=(x, y + 0.008, ztray - 0.03), rot=(-6, k.r(-5, 5), k.r(-2, 2))):
                    bh = min(0.145, rh * 0.7)
                    k.add('gloss', box(sw * 0.6, bh, 0.02, 0.006, 1), at=(0, bh / 2, 0), color=a)
                    k.add('gloss', plane(sw * 0.6 - 0.01, bh * 0.34), at=(0, bh * 0.52, 0.0106), color=b, cull=False, crevice=0)
                    k.add('gloss', box(sw * 0.62, 0.007, 0.003), at=(0, bh + 0.002, 0), color=lin(a).shade(0.8))
    # the jammed one: tipped out of its spiral against the glass
    j = min(2, rows - 3)
    if j >= 0:
        y = gy1 - rh * (j + 1) + 0.012
        n = max(3, round(iw / 0.125))
        x = cx - iw / 2 + 0.01 + (iw - 0.02) / n * 2.5
        snack_bag(k, 5, 0.11, 0.15, (x + 0.012, y + 0.02, ztray + 0.004), (19, 6, -9))
    k.add('clear', plane(gx1 - gx0 + 0.01, gy1 - gy0 + 0.01), at=(cx, (gy0 + gy1) / 2, zf - 0.02), color=(0.02, 0.024, 0.026), cull=False)
    k.add('rubber', tube([(p[0], p[1], zf - 0.012) for p in R(gx0, gy0, gx1, gy1, 0.012)], 0.0042, 5, smooth=0, closed=True), color=C.rubber)
    # chute with a hinged flap
    bw, bh = bx1 - bx0, by1 - by0
    k.add('plastic', box(bw + 0.004, bh + 0.004, 0.2).drop('pz').flip(), at=((bx0 + bx1) / 2, (by0 + by1) / 2, zf - 0.13), color='#101214', cull=False)
    with k.frame(at=((bx0 + bx1) / 2, by1 - 0.004, zf - 0.016), rot=(9, 0, 0)):
        k.add('plastic', box(bw - 0.012, bh - 0.016, 0.006, 0.0025, 2), at=(0, -(bh - 0.016) / 2, 0), color='#2b2f34')
        k.add('plastic', box(bw * 0.5, 0.012, 0.012, 0.004, 2), at=(0, -bh + 0.034, 0.007), color='#3a3f45')
        text(k, 'PUSH', 0.024, (0, -bh * 0.42, 0.0032), color='#cfd3d6', bold=0.03, track=1.3)
        text(k, 'back gently. It has had a long day.', 0.0062, (0, -bh * 0.42 - 0.024, 0.0032), color='#9ba1a7', bold=0.0)
    # control column
    with k.frame(at=(w / 2 - 0.015 - pw / 2, gy1 + 0.0, zf)):
        _pay_panel(k, pw - 0.02, gy1 - 0.2, body=dark, lcd=('D3 STUCK', 'TICKET 4711 OPEN'))
    text(k, 'EXACT CHANGE ONLY.', 0.0085, (w / 2 - 0.015 - pw / 2, 0.36, zf), color='#e9e4d8', bold=0.02, maxw=pw - 0.05)
    text(k, 'OTHER CHANGE: SEE CHANGE BOARD.', 0.0062, (w / 2 - 0.015 - pw / 2, 0.342, zf), color='#a9adb2', bold=0.0, maxw=pw - 0.05)
    k.decal('sticky', 0.06, 0.06, at=(gx1 - 0.075, gy1 - 0.13, zf - 0.0185), rot=(0, 0, 6))
    # supergraphic on the flanks
    for s in (-1, 1):
        with k.frame(at=(s * (w / 2 - 0.0018), 0, 0), rot=(0, 90 * s, 0)):
            D = d - fr
            for i in range(3):
                x0 = -D * 0.42 + i * 0.09
                q = [(x0, h * 0.42), (x0 + 0.055, h * 0.42), (x0 + 0.055 + 0.42, h - 0.03), (x0 + 0.42, h - 0.03)]
                q = [(min(max(a, -d / 2 + 0.02), d / 2 - fr - 0.02), b) for a, b in q]
                g = Geo([(a + s * fr / 2 * 0, b, 0.0005) for a, b in q], [[0, 1, 2, 3]])
                k.add('paint', g, color=(lin('#efe6d2'), lin('#e3a93a'), lin('#26364d'))[i], uv='box', cull=False, crevice=0)


def _vm_drinks(k: Kit, w, h, d) -> None:
    """LIQUID ASSETS: backlit front, dummy cans over their buttons, a mouth that eats fingers."""
    col = k.accent('#1f6f7a', '#1f6f7a')
    fr = 0.07
    _vend_case(k, w, h, d, '#d9dad6', front=fr)
    zf = d / 2 - 0.012
    pw = min(0.21, w * 0.23)
    R = lambda x0, y0, x1, y1, r=0.0: [(x + (x0 + x1) / 2, y + (y0 + y1) / 2) for x, y in rrect(x1 - x0, y1 - y0, r, 5)]
    # curved front corners in brushed aluminium
    k.add('metal', prism(R(-w / 2, 0.045, w / 2, h, 0.03), fr - 0.012, 0.006, 2, holes=[R(-w / 2 + 0.035, 0.45, w / 2 - 0.035, h - 0.035, 0.02), R(-w * 0.27, 0.16, w * 0.27, 0.34, 0.03)]), at=(0, 0, zf - (fr - 0.012) / 2), color='#a7abaf', grain='y')
    ax0, ax1, ay0, ay1 = -w / 2 + 0.035, w / 2 - 0.035, 0.45, h - 0.035
    # lower art panel + window split
    wx0, wx1 = ax0 + 0.012, ax1 - pw - 0.012
    wy1 = ay0 + (ay1 - ay0) * 0.52
    aw, ah = ax1 - ax0, ay1 - ay0
    cy = (ay0 + ay1) / 2
    # backlit art: a tide with a very round sun, in tints of the accent
    regs = [([(-aw / 2, ah * 0.5), (aw / 2, ah * 0.5), (aw / 2, -ah), (-aw / 2, -ah)], 0), (circle(aw * 0.255, ah * 0.165, aw * 0.235, 44), 1)]
    for i, (y, amp, lab) in enumerate(((0.15, 0.03, 2), (0.095, 0.035, 3), (0.055, 0.02, 4))):
        xs = np.linspace(-aw / 2, aw / 2, 28)
        regs.append(([(x, ah * y + amp * math.sin(x * 9.5 + i * 2.1) + amp * 0.4 * math.sin(x * 21 + i)) for x in xs] + [(aw / 2, -ah), (-aw / 2, -ah)], lab))
    win = [(x, y - cy) for x, y in R(wx0, ay0 + 0.012, wx1, wy1, 0.02)]
    P, T, lab = planar(rrect(aw, ah, 0.02, 5), regs + [(win, 99)], 0.2)
    pal = (col.shade(1.0), lin((2.2, 0.98, 0.28)), col.shade(1.9), col.shade(1.25), col.shade(0.7))
    for i in range(5):
        if (lab == i).any():
            k.add('glow', Geo(np.column_stack([P, np.zeros(len(P))]), T[lab == i].tolist()), at=(0, cy, zf - 0.014), color=pal[i], cull=False)
    text(k, 'LIQUID', 0.112, (ax0 + 0.05, ay1 - 0.12, zf - 0.0132), color=(2.1, 2.05, 1.9), slot='glow', align='l', bold=0.026, track=1.16, maxw=aw - 0.1, res=2)
    text(k, 'ASSETS', 0.112, (ax0 + 0.05, ay1 - 0.265, zf - 0.0132), color=(2.1, 2.05, 1.9), slot='glow', align='l', bold=0.026, track=1.12, maxw=aw - 0.1, res=2)
    text(k, 'Refreshment may go down as well as up.', 0.0125, (ax0 + 0.053, ay1 - 0.352, zf - 0.0132), color=(1.7, 1.65, 1.5), slot='glow', align='l', bold=0.01, maxw=aw - 0.12)
    # window with dummies
    ww, wh = wx1 - wx0, wy1 - ay0 - 0.012
    wcx, wcy = (wx0 + wx1) / 2, (wy1 + ay0 + 0.012) / 2
    dep = 0.16
    k.add('paint', box(ww, wh, dep).drop('pz').flip(), at=(wcx, wcy, zf - 0.014 - dep / 2), color='#e4e4df', cull=False)
    k.add('chrome', sweep(rrect(0.01, 0.012, 0.003, 1), [(x, y, 0) for x, y in rrect(ww, wh, 0.02, 4)], closed=True, up=(0, 0, 1)), at=(wcx, wcy, zf - 0.012), color='#c9ced3')
    rows = 2 if wh < 0.62 else 3
    rh = wh / rows
    n = max(4, round(ww / 0.092))
    for j in range(rows):
        y = wy1 - rh * (j + 1) + 0.055
        k.add('paint', box(ww - 0.008, 0.006, dep - 0.02), at=(wcx, y, zf - 0.02 - dep / 2), color='#cfd0cc')
        k.add('glow', box(ww - 0.03, 0.006, 0.008), at=(wcx, y + rh - 0.075, zf - 0.03), color=(4.2, 4.0, 3.6))
        k.add('paint', box(ww - 0.004, 0.046, 0.008, 0.001, 1), at=(wcx, y - 0.026, zf - 0.02), color='#24272b')
        for i in range(n):
            x = wx0 + ww * (i + 0.5) / n
            q = (i + j * 3) % 8
            if (i + j) % 4 == 3:
                pet_bottle(k, 0.031, min(0.2, rh - 0.085), (x, y + 0.003, zf - 0.075), CANS[q][0], CANS[(q + 3) % 8][1], CANS[(q + 5) % 8][0], 14)
            else:
                can(k, q, 0.032, 0.122, (x, y + 0.003, zf - 0.075), 14, yaw=k.r(-60, 60))
            sold = (j, i) == (0, 2)
            k.add('plastic', prism(rrect(0.05, 0.024, 0.008, 2), 0.008).drop('nz'), at=(x, y - 0.026, zf - 0.014), color='#e9e6dc')
            k.add('glow', prism(ellipse(0.007, 0.007, 8), 0.001), at=(x + 0.016, y - 0.026, zf - 0.0096), color=(2.6, 0.25, 0.12) if sold else (0.15, 1.6, 0.4), cull=False)
            text(k, 'SOLD OUT' if sold else ('1.50', '1.80', '2.20', '9.99')[(i + j) % 4], 0.0052 if sold else 0.0085, (x - 0.006, y - 0.026, zf - 0.0099), color='#9a2a1c' if sold else '#1d2024', bold=0.02, maxw=0.031)
    k.add('clear', plane(ww, wh), at=(wcx, wcy, zf - 0.0125), color=(0.016, 0.02, 0.022), cull=False)
    # pay column stands on the art
    with k.frame(at=(ax1 - pw / 2 + 0.004, wy1 + 0.02, zf - 0.008)):
        k.add('metal', prism(rrect(pw, wy1 - ay0 + 0.01, 0.012, 3), 0.012, 0.003, 1).drop('nz'), at=(0, -(wy1 - ay0 + 0.01) / 2, 0.0), color='#3a3e43', grain='y')
        with k.frame(at=(0, 0.0, 0.006)):
            _pay_panel(k, pw - 0.02, wy1 - ay0, body='#3a3e43', lcd=('THIRSTY?', 'SO WAS Q3'), tint=(1.7, 0.9, 0.3))
    # delivery mouth: moulded hood, hinged tongue
    my, mw, mh = 0.25, w * 0.54, 0.18
    k.add('plastic', box(mw + 0.01, mh + 0.01, 0.22).drop('pz').flip(), at=(0, my, zf - 0.14), color='#0f1113', cull=False)
    k.add('plastic', sweep(rrect(0.022, 0.02, 0.007, 2), [(x, y, 0) for x, y in rrect(mw, mh, 0.03, 5)], closed=True, up=(0, 0, 1)), at=(0, my, zf - 0.002), color='#1c1f22')
    k.add('plastic', box(mw - 0.03, mh * 0.62, 0.006, 0.0025, 1), at=(0, my + mh * 0.17, zf - 0.03), rot=(14, 0, 0), color='#30353a')
    text(k, 'MIND THE MARGINS', 0.0125, (0, my + mh / 2 + 0.03, zf + 0.0002), color='#22252a', bold=0.02, track=1.15)
    text(k, 'CHILLED TO 4°C. RECEPTION OF YOUR IDEAS MAY BE COOLER.', 0.0055, (0, 0.105, zf + 0.0002), color='#33373c', bold=0.0, maxw=w * 0.6)
    with k.frame(at=(w / 2 - 0.018, 0.25, zf)):
        hw.cam_lock(k, 0.011)
    # wrap: accent panels on both flanks
    for s in (-1, 1):
        with k.frame(at=(s * (w / 2 - 0.0018), 0, -fr / 2), rot=(0, 90 * s, 0)):
            D = d - fr - 0.05
            y0 = 0.42
            H = h - y0 - 0.04
            xs = np.linspace(-D / 2, D / 2, 16)
            regs = [([(x, 0.06 + 0.035 * math.sin(x * 9 + s)) for x in xs] + [(D / 2, -H), (-D / 2, -H)], 1), ([(x, -0.06 + 0.03 * math.sin(x * 11 + 2)) for x in xs] + [(D / 2, -H), (-D / 2, -H)], 2)]
            P, T, lab = planar(rrect(D, H, 0.02, 3), regs, 0.24)
            for i, c in enumerate((1.0, 1.7, 0.6)):
                k.add('paint', Geo(np.column_stack([P, np.full(len(P), 0.0005)]), T[lab == i].tolist()), at=(0, y0 + H / 2, 0), color=col.shade(c), uv='box', cull=False)
            text(k, 'LIQUID ASSETS', 0.06, (0, y0 + H * 0.82, 0.0006), color='#efe9da', bold=0.034, maxw=D * 0.84)


def _vm_automat(k: Kit, w, h, d) -> None:
    """AUTOMAT: enamelled 1950s wall of little doors, chrome speed lines, warm light, an egg at a time."""
    col = k.accent('#d8c9a0', '#d8c9a0', '#5f8f7e')
    y0 = 0.1
    r = 0.13
    o = np.array(round_poly([(-w / 2, y0), (w / 2, y0), (w / 2, h), (-w / 2, h)], [0.03, 0.03, r, r], 8))
    oc = np.array([0, (h + y0) / 2])
    zf = d / 2 - 0.022

    def ring(ins, z):
        q = inset(o, ins)
        return np.column_stack([q, np.full(len(q), z)])
    R = [ring(0.02, -d / 2), ring(0.004, -d / 2 + 0.01), ring(0.0, -d / 2 + 0.03), ring(0.0, 0.0), ring(0.0, zf - 0.03), ring(0.006, zf - 0.012), ring(0.022, zf - 0.002), ring(0.03, zf)]
    g = loft(R, caps=False, sharp=60)._like(uv=None)
    fn, _ = g.face_normals()
    c = np.add.reduceat(g.v[g.lv], g.ls, axis=0) / g.lt[:, None]
    m = np.abs(c[:, 2]) < d * 0.3
    if ((c[:, :2] - oc) * fn[:, :2])[m].sum() < 0:
        g = g.flip()
    k.add('gloss', g, color=col, uv='box')
    k.add('gloss', Geo(ring(0.02, -d / 2), [list(range(len(o)))[::-1]]), color=col.shade(0.8), uv='box')
    # doors grid
    cols, rows = max(3, round(w / 0.215)), max(3, round((h - 0.62) / 0.262))
    gw, gh = w - 0.13, (h - 0.62) if h > 1.4 else h * 0.6
    gy0 = 0.33
    cw, ch = gw / cols, gh / rows
    cells = [(-gw / 2 + cw * (i + 0.5), gy0 + ch * (j + 0.5)) for j in range(rows) for i in range(cols)]
    hole = lambda x, y: [(x - 0.008 + a, y + b) for a, b in rrect(cw - 0.05, ch - 0.052, 0.018, 4)]
    P, T, lab = planar(inset(o, 0.03), [(hole(x, y), 1) for x, y in cells], 0.2)
    k.add('gloss', Geo(np.column_stack([P, np.full(len(P), zf)]), T[lab == 0].tolist()), color=col, uv='box', cull=False, crevice=0)
    # one lit cabinet behind all doors, shelves and partitions
    k.add('gloss', box(gw, gh, 0.24).drop('pz').flip().subdivide(2), at=(0, gy0 + gh / 2, zf - 0.13), color='#efe4c8', cull=False)
    for j in range(rows):
        k.add('gloss', box(gw, 0.022, 0.23), at=(0, gy0 + ch * j + 0.015, zf - 0.13), color='#e6dabb')
    for i in range(1, cols):
        k.add('gloss', box(0.006, gh, 0.23), at=(-gw / 2 + cw * i, gy0 + gh / 2, zf - 0.13), color='#e6dabb')
    for j in range(rows):
        k.add('glow', box(gw - 0.02, 0.007, 0.014), at=(0, gy0 + ch * (j + 1) - 0.0225, zf - 0.034), color=(13.0, 9.6, 5.6))
    for q, (x, y) in enumerate(cells):
        x -= 0.008
        W, H = cw - 0.05, ch - 0.052
        k.add('chrome', sweep([(-0.007, -0.003), (0.007, -0.003), (0.004, 0.0075), (-0.004, 0.0075)], [(a, b, 0) for a, b in rrect(W, H, 0.018, 3)], closed=True, up=(0, 0, 1), sharp=60), at=(x, y, zf), color='#d5d9dd')
        k.add('clear', plane(W, H), at=(x, y, zf - 0.002), color=(0.02, 0.022, 0.02), cull=False)
        k.add('gloss', sphere(0.0105, 9, 5), at=(x + W / 2 + 0.0235, y - H * 0.12, zf + 0.0135), color='#1b1a18')
        k.add('chrome', cyl(0.0055, 0.012, seg=10, axis='z', caps='none'), at=(x + W / 2 + 0.0235, y - H * 0.12, zf + 0.003), color='#d5d9dd')
        _automat_dish(k, (q * 7 + q // cols) % 8, (x, gy0 + ch * (q // cols) + 0.0265, zf - 0.105), min(W * 1.05, 0.2))
        k.add('chrome', prism(rrect(0.05, 0.017, 0.004, 2), 0.002).drop('nz'), at=(x, y - H / 2 - 0.0125, zf + 0.0012), color='#d5d9dd')
        text(k, ('10 PTS', '25 PTS', '40 PTS', '1 FAVOUR')[(q * 3) % 4], 0.0062, (x, y - H / 2 - 0.0125, zf + 0.0024), color='#22201c', face='retro', bold=0.012, maxw=0.044)
    # crown: sign with neon lines
    sy = gy0 + gh + (h - gy0 - gh) * 0.46
    text(k, 'AUTOMAT', 0.088, (0, sy, zf - 0.001), color='#d5d9dd', slot='chrome', face='retro', depth=0.012, bold=0.034, track=1.22, maxw=w - 0.3)
    text(k, 'AUTOMAT', 0.088, (0, sy, zf + 0.0112), color=(2.3, 1.75, 1.0), slot='glow', face='retro', bold=0.012, track=1.22, maxw=w - 0.3)
    for i in range(3):
        for s in (-1, 1):
            L = 0.055 + 0.0 * i
            k.add('chrome', box(L, 0.006, 0.006, 0.002, 1), at=(s * (w / 2 - 0.045 - L / 2 + 0.002), sy + 0.016 - 0.016 * i, zf + 0.002), color='#d5d9dd')
    text(k, 'HOT MEALS · COLD FEEDBACK', 0.0155, (0, 0.275, zf), color='#7a2f22', face='retro', bold=0.014, track=1.16, maxw=w - 0.2)
    # chrome belts run round the cabinet
    for y in (0.185, 0.21, 0.235):
        path = [(-w / 2 - 0.0015, y, -d / 2 + 0.05), (-w / 2 - 0.0015, y, zf - 0.02), (-w / 2 + 0.018, y, zf + 0.002), (w / 2 - 0.018, y, zf + 0.002), (w / 2 + 0.0015, y, zf - 0.02), (w / 2 + 0.0015, y, -d / 2 + 0.05)]
        k.add('chrome', sweep(rrect(0.004, 0.009, 0.0018, 1), path, up=(0, 1, 0)), color='#d5d9dd')
    # plinth, coin slot, drawer for the washing-up
    k.add('paint', box(w - 0.08, y0, d - 0.09), at=(0, y0 / 2, -0.01), color='#1f1c1a')
    k.add('chrome', prism(ellipse(0.06, 0.06, 24), 0.004, 0.0015, 1), at=(w / 2 - 0.1, 0.155, zf + 0.001), color='#d5d9dd')
    k.add('plastic', box(0.004, 0.028, 0.002), at=(w / 2 - 0.1, 0.155, zf + 0.0032), color='#070707', cull=False)
    text(k, 'ONE COIN = ONE DOOR = ONE TRY', 0.0075, (-w / 2 + 0.06, 0.155, zf), color='#4a4438', face='retro', align='l', bold=0.01)


def _automat_dish(k: Kit, i: int, at, s: float) -> None:
    """What waits behind the doors of the automat."""
    with k.frame(at=at, rot=(0, (i * 37) % 50 - 25, 0)):
        if i != 5:
            k.add('gloss', lathe([(0, 0.0), (s * 0.26, 0.0), (s * 0.4, 0.006), (s * 0.42, 0.009), (s * 0.4, 0.0095), (s * 0.27, 0.004), (0, 0.0035)], 22, sharp=60), color='#f1ece0')
        y = 0.004
        if i == 0:  # club sandwich
            for q, (c, t) in enumerate((('#d8a45a', 0.012), ('#6f9a3e', 0.004), ('#d9563f', 0.005), ('#e8c867', 0.004), ('#d8a45a', 0.012))):
                k.add('felt' if t > 0.01 else 'gloss', prism([(-s * 0.27, -s * 0.16), (s * 0.27, -s * 0.16), (0, s * 0.24)], t, 0.0015, 1).rot(x=-90), at=(0, y + t / 2, 0), color=c)
                y += t
            k.add('oak', cyl(0.0012, 0.05, seg=5).move(0, y + 0.012, 0), color='#e6cf9f')
            k.add('gloss', sphere(0.0065, 8, 5), at=(0, y + 0.038, 0), color='#5f7a2c')
        elif i == 1:  # slice of pie
            k.add('gloss', prism([(0, 0)] + arc_pts(0, 0, s * 0.42, -20, 24, 5), 0.028, 0.002, 1).rot(x=-90).move(-s * 0.2, 0.018, 0.0), color='#8a2433')
            k.add('felt', prism([(0, 0)] + arc_pts(0, 0, s * 0.43, -21, 25, 5), 0.006, 0.002, 1).rot(x=-90).move(-s * 0.2, 0.035, 0.0), color='#d59a4c')
            k.add('gloss', sphere(0.018, 12, 7), at=(-s * 0.02, 0.05, 0), color='#f6efe0')
        elif i == 2:  # an egg, in a cup, alone
            k.add('gloss', lathe([(0.012, 0.0), (0.02, 0.002), (0.008, 0.012), (0.008, 0.018), (0.022, 0.03), (0.023, 0.036), (0.02, 0.034)], 18, sharp=60), at=(0, y, 0), color='#3f7f86')
            k.add('gloss', sphere(0.021, 14, 9).scale(1, 1.28, 1), at=(0, y + 0.047, 0), color='#e9d3b4')
        elif i == 3:  # pudding with a cherry
            k.add('gloss', lathe([(s * 0.24, 0.0), (s * 0.22, 0.02), (s * 0.17, 0.045), (s * 0.12, 0.052), (0, 0.053)], 22, sharp=60), at=(0, y, 0), color='#e0b765')
            k.add('gloss', lathe([(s * 0.18, 0.038), (s * 0.175, 0.047), (s * 0.125, 0.0535), (0, 0.0545)], 22, sharp=60), at=(0, y, 0), color='#6b3416')
            k.add('gloss', sphere(0.0085, 10, 6), at=(0, y + 0.061, 0), color='#b3202c')
        elif i == 4:  # apple, reserved
            k.add('gloss', lathe([(0, 0.004), (0.012, 0.0), (0.027, 0.012), (0.033, 0.034), (0.026, 0.053), (0.01, 0.057), (0, 0.05)], 18, sharp=80), at=(0, y, 0), color='#a8332a')
            k.add('walnut', cyl(0.0012, 0.018, seg=5), at=(0.002, y + 0.06, 0), rot=(0, 0, -12))
        elif i == 5:  # a stapler. nobody asked
            k.add('paint', box(s * 0.72, 0.006, 0.028, 0.002, 1), at=(0, 0.004, 0), color='#22262b')
            k.add('gloss', loft([[(x, yy, z) for z, yy in rrect(0.024, hh, 0.007, 2)] for x, hh in ((-s * 0.36, 0.012), (0, 0.02), (s * 0.34, 0.018))], sharp=50), at=(0, 0.026, 0), rot=(0, 0, 5), color='#a8332a')
            k.add('metal', box(s * 0.3, 0.012, 0.012), at=(s * 0.18, 0.013, 0), color='#b9bec4')
        elif i == 6:  # soup of the week
            k.add('gloss', lathe([(0.022, 0.0), (0.028, 0.004), (s * 0.3, 0.035), (s * 0.31, 0.042), (s * 0.29, 0.04), (s * 0.27, 0.034)], 24, sharp=60), at=(0, y, 0), color='#c9862f')
            k.add('gloss', disc(s * 0.275, 20), at=(0, y + 0.035, 0), color='#7a8a35', cull=False)
        else:  # empty but for the note
            k.add('paper', prism([(-0.03, 0), (0.03, 0), (0.03, 0.04), (-0.03, 0.04)], 0.0008), at=(0, y, 0), rot=(-14, 8, 0), color='#f2ecd8')
            text(k, 'SORRY', 0.0095, (0, y + 0.022, 0.006), (-14, 8, 0), color='#a8332a', face='retro', bold=0.02)


@kind('vendingMachine', budget=22000)
def vending_machine(k: Kit) -> None:
    """0 snack machine, spirals behind glass (`color` = cabinet): 103, 106, 107, 110 · 1 backlit drinks machine (`color` = art and
    wrap): 101, 104, 108, 110 · 2 1950s automat with little lit doors (`color` = enamel): 103, 105. All light the bake."""
    k.gap = 0.03
    k.overflow[4], k.overflow[5] = 0.0085, 0.0115  # coin cup and handles; the power lead on the back
    fn = (_vm_snacks, _vm_drinks, _vm_automat)[k.v % 3]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ fridge ═════════════════════════════

def _magnet(k: Kit, x, y, z, col: Col, r=0.011) -> None:
    k.add('gloss', cyl(r, 0.006, seg=16, bevel=0.0016, axis='z', caps='top'), at=(x, y, z + 0.003), color=col, crevice=0.4)


def _pinned(k: Kit, w, h, at, rot=0.0, col: Col = '#f3efe4', curl=0.012) -> None:
    """Sheet of paper held at the top; its lower corners lift off the door."""
    P = np.array([[(x * w, (y - 1) * h, 0.0012 + curl * (1 - y) ** 2.2 * (0.3 + 0.7 * (x + 0.5) ** 2)) for x in np.linspace(-0.5, 0.5, 4)] for y in np.linspace(0, 1, 5)])
    k.add('paper', sheet(P, sharp=80, soft=True), at=at, rot=(0, 0, rot), color=col, cull=False, crevice=0.2)


def _fr_steel(k: Kit, w, h, d) -> None:
    """Stainless two-door office fridge and the correspondence on it."""
    col = k.accent('#c4c8cb')
    dt = 0.062
    zd = d / 2 - 0.045  # door face: the handles stay in the box
    y0 = 0.085
    split = y0 + (h - y0) * 0.36
    D = d / 2 + zd - dt - 0.006
    k.add('paint', box(w, h - y0 - 0.012, D, 0.006, 2).drop('pz').subdivide(1), at=(0, y0 + (h - y0 - 0.012) / 2, -d / 2 + D / 2), color='#8f9396')
    k.add('plastic', plane(w - 0.012, h - y0 - 0.02), at=(0, y0 + (h - y0) / 2, -d / 2 + D - 0.002), color='#111214', cull=False, crevice=0)
    for a, b in ((y0 + 0.004, split - 0.004), (split + 0.004, h - 0.016)):
        k.add('metal', box(w, b - a, dt, 0.009, 3).subdivide(1), at=(0, (a + b) / 2, zd - dt / 2), color=col, grain='y')
        k.add('rubber', box(w - 0.02, b - a - 0.02, 0.01).drop('pz nz'), at=(0, (a + b) / 2, zd - dt - 0.003), color='#2b2d30')
    # bar handles on stand-offs, the lower one horizontal
    with k.frame(at=(-w / 2 + 0.06, split + (h - split) * 0.42, zd)):
        hw.bar_handle(k, 0.62, vertical=True, r=0.0095, out=0.034, color='#d4d8db')
    with k.frame(at=(0, split - 0.055, zd)):
        hw.bar_handle(k, w * 0.72, r=0.0095, out=0.034, color='#d4d8db')
    # grille, hinge cap, feet
    k.add('plastic', box(w - 0.02, y0 - 0.02, 0.02, 0.003, 1), at=(0, 0.016 + (y0 - 0.02) / 2, zd - dt - 0.002), color='#1a1b1d')
    for i in range(int((w - 0.08) / 0.014)):
        k.add('plastic', plane(0.006, y0 - 0.045), at=(-w / 2 + 0.047 + i * 0.014, 0.016 + (y0 - 0.02) / 2, zd - dt + 0.0085), color='#050506', cull=False, crevice=0)
    k.add('plastic', box(0.1, 0.012, 0.09, 0.004, 2), at=(w / 2 - 0.07, h - 0.0065, zd - 0.065), color='#2a2c30')
    feet(k, (-w / 2 + 0.06, w / 2 - 0.06), (-d / 2 + 0.08, zd - 0.12), 0.02, 0.018)
    # display let into the door
    k.add('plastic', prism(rrect(0.13, 0.062, 0.008, 3), 0.002, 0.0008, 1), at=(w * 0.24, h - 0.17, zd + 0.0002), color='#0b0d0f')
    k.decal('fridge', 0.056, 0.028, at=(w * 0.24 - 0.028, h - 0.17, zd + 0.0014), label='screen')
    text(k, 'HUMAN', 0.0065, (w * 0.24 + 0.03, h - 0.162, zd + 0.0012), color=(0.35, 0.7, 1.0), slot='glow', bold=0.0)
    text(k, 'RESOURCES', 0.0065, (w * 0.24 + 0.03, h - 0.176, zd + 0.0012), color=(0.35, 0.7, 1.0), slot='glow', bold=0.0)
    # the door as a medium
    z = zd + 0.0004
    ym = split + (h - split) * 0.55
    x0 = w * 0.1
    _pinned(k, 0.15, 0.185, (x0, ym + 0.1, z), -3)
    text(k, 'WHOEVER ATE THE', 0.0105, (x0, ym + 0.06, z + 0.0016), (0, 0, -3), color='#26364d', maxw=0.13)
    text(k, 'ROADMAP CAKE:', 0.0105, (x0 - 0.002, ym + 0.04, z + 0.0018), (0, 0, -3), color='#26364d', maxw=0.13)
    text(k, 'we know.', 0.0095, (x0 - 0.004, ym + 0.004, z + 0.0034), (0, 0, -3), color='#b3402c', bold=0.0, maxw=0.13)
    _magnet(k, x0 + 0.004, ym + 0.088, z + 0.001, '#c23b2e')
    k.decal('calendar', 0.13, 0.155, at=(x0 + 0.17, ym + 0.05, z + 0.0008), rot=(0, 0, 2))
    _magnet(k, x0 + 0.12, ym + 0.12, z + 0.001, '#e3a93a')
    _magnet(k, x0 + 0.215, ym + 0.122, z + 0.001, C.teal)
    k.decal('sticky', 0.072, 0.072, at=(x0 - 0.02, ym - 0.17, z + 0.0008), rot=(0, 0, 5))
    for i, (x, y, r_) in enumerate(((0.12, -0.13, 4), (0.17, -0.155, -9), (0.16, -0.2, 3), (0.2, -0.24, -4))):  # fridge poetry
        s = ('synergy', 'is', 'cold', 'soup')[i]
        with k.frame(at=(x0 + x, ym + y, z), rot=(0, 0, r_)):
            ww = 0.012 + 0.0088 * len(s)
            k.add('plastic', box(ww, 0.016, 0.0014), at=(0, 0, 0.0007), color='#f4f2ea', cull=False)
            text(k, s, 0.0072, (0, 0.0006, 0.0014), color='#1a1b1d', bold=0.0, maxw=ww * 0.9)
    hw.cable(k, [(w * 0.3, 0.3, -d / 2 - 0.0005), (w * 0.32, 0.1, -d / 2 + 0.003), (w * 0.36, 0.006, -d / 2 + 0.01)], 0.004)


def _edge_fade(P: np.ndarray, loop, width: float) -> np.ndarray:
    """0 on the outline → 1 at `width` inside it."""
    a = np.asarray(loop, float)
    d = np.roll(a, -1, 0) - a
    q = P[:, None] - a
    t = np.clip((q * d).sum(2) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
    return np.clip(np.linalg.norm(q - d * t[..., None], axis=2).min(1) / width, 0, 1)


def _bulge_door(k: Kit, w, h, t, r, at, col, slot='gloss', dome=0.022) -> None:
    """Pressed-steel door with a softly domed face, rounded in every direction; back open."""
    o = np.array(rrect(w, h, r, 8))
    R = []
    for f, z in ((0.0, -t), (0.0, -t * 0.35), (0.004, -t * 0.12), (0.016, 0.0)):
        q = inset(o, f)
        R.append(np.column_stack([q, np.full(len(q), z)]))
    k.add(slot, loft(R, caps=False, sharp=70)._like(uv=None), at=at, color=col, uv='box')
    P, T, _ = planar(inset(o, 0.016), [], min(w, h) / 7)
    f = np.clip(1 - np.abs(P[:, 0] / (w / 2 - 0.016)) ** 2.6, 0, 1) * np.clip(1 - np.abs(P[:, 1] / (h / 2 - 0.016)) ** 3.4, 0, 1)
    f = f ** 0.7 * _edge_fade(P, inset(o, 0.016), 0.06) ** 0.7
    k.add(slot, Geo(np.column_stack([P, dome * f]), T.tolist(), soft=True, sharp=80), at=at, color=col, uv='box', cull=False)


def _fr_retro(k: Kit, w, h, d) -> None:
    """Round-shouldered enamel fridge: chrome lever, script plate, a freezer door that has frozen shut."""
    col = k.accent('#8fbfb0', '#8fbfb0', '#d9b05a')
    y0 = 0.1
    H = h - y0
    dt = 0.07
    zd = d / 2 - 0.05
    dome = 0.012
    r = min(0.13, w * 0.19)
    prof = np.array(round_poly([(-w / 2, y0), (w / 2, y0), (w / 2, h), (-w / 2, h)], [0.03, 0.03, r, r], 9))
    zb, zf = -d / 2, zd - dt

    def ring(ins, z):
        q = inset(prof, ins)
        return np.column_stack([q, np.full(len(q), z)])
    g = loft([ring(0.05, zb), ring(0.012, zb + 0.012), ring(0.0, zb + 0.05), ring(0.0, 0.0), ring(0.0, zf)], caps=False, sharp=70)._like(uv=None)
    c = np.add.reduceat(g.v[g.lv], g.ls, axis=0) / g.lt[:, None]
    if ((c[:, :2] - np.array([0, y0 + H / 2])) * g.face_normals()[0][:, :2]).sum() < 0:
        g = g.flip()
    k.add('gloss', g, color=col, uv='box')
    k.add('gloss', Geo(ring(0.05, zb), [list(range(len(prof)))[::-1]]), color=col.shade(0.85), uv='box')
    k.add('rubber', Geo(ring(0.0004, zf - 0.0004), [list(range(len(prof)))]), color='#57534a', uv='box', cull=False)
    # doors: the big one, and the ice box above it
    ice = H * 0.26
    gap = 0.012
    seal = loft([ring(0.022, zf - 0.001), ring(0.022, zf + 0.007)], caps=False)._like(uv=None)
    k.add('rubber', join([seal, seal.flip()]), color='#8d887b')
    big = H - ice - gap - 0.012
    _bulge_door(k, w - 0.012, big, dt - 0.006, 0.05, (0, y0 + 0.006 + big / 2, zd), col, dome=dome)
    # ice-box door shares the round shoulders
    o = np.array(round_poly([(-w / 2 + 0.006, -ice / 2), (w / 2 - 0.006, -ice / 2), (w / 2 - 0.006, ice / 2), (-w / 2 + 0.006, ice / 2)], [0.05, 0.05, r - 0.004, r - 0.004], 8))
    yi = h - 0.006 - ice / 2
    R = [np.column_stack([inset(o, f), np.full(len(o), z)]) for f, z in ((0.0, -dt + 0.006), (0.0, -0.022), (0.004, -0.007), (0.016, 0.0))]
    k.add('gloss', loft(R, caps=False, sharp=70)._like(uv=None), at=(0, yi, zd), color=col, uv='box')
    P, T, _ = planar(inset(o, 0.016), [], 0.08)
    f = np.clip(1 - np.abs(P[:, 0] / (w / 2 - 0.02)) ** 2.6, 0, 1) * np.clip(1 - np.abs(P[:, 1] / (ice / 2 - 0.016)) ** 3, 0, 1)
    f = f ** 0.7 * _edge_fade(P, inset(o, 0.016), 0.06) ** 0.7
    k.add('gloss', Geo(np.column_stack([P, dome * f]), T.tolist(), soft=True, sharp=80), at=(0, yi, zd), color=col, uv='box', cull=False)
    # chrome: lever handles, badge, belt
    for y, L in ((y0 + big * 0.72, 0.21), (yi - ice * 0.06, 0.12)):
        with k.frame(at=(-w / 2 + 0.085, y, zd + 0.002)):
            k.add('chrome', loft([[(a, b, z) for a, b in rrect(0.034 * f, 0.062 * f, 0.012 * f, 3)] for z, f in ((0.0, 1.0), (0.012, 0.95), (0.018, 0.7))], sharp=60), color='#d5d9dd')
            path = catmull([(0.0, 0.012, 0.012), (0.012, 0.01, 0.03), (0.05, 0.0, 0.036), (0.05 + L * 0.5, -0.002, 0.034), (0.04 + L, -0.004, 0.03)], 5)
            k.add('chrome', sweep(rrect(0.022, 0.0095, 0.004, 2), path, up=(0, 0, 1), scale=lambda t: 1.0 - 0.35 * t), color='#d5d9dd')
        for dy in (-1, 1):
            with k.frame(at=(w / 2 - 0.012, y + dy * (big * 0.36 if L > 0.15 else ice * 0.26) - (big * 0.22 if L > 0.15 else 0), zd - 0.004)):
                k.add('chrome', loft([[(a, b, z) for a, b in rrect(0.022 * f, 0.075 * f, 0.009 * f, 3)] for z, f in ((-0.02, 1.0), (0.006, 1.0), (0.012, 0.75))], sharp=60), color='#d5d9dd')
    with k.frame(at=(w * 0.12, yi - ice * 0.02, zd + dome * 0.8)):
        k.add('chrome', prism(round_poly([(-0.15, -0.024), (0.12, -0.024), (0.15, 0.024), (-0.12, 0.024)], 0.008, 3), 0.005, 0.0015, 1), color='#d5d9dd')
        k.add('gloss', prism(round_poly([(-0.138, -0.017), (0.114, -0.017), (0.137, 0.017), (-0.115, 0.017)], 0.006, 3), 0.002, 0.0006, 1), at=(0, 0, 0.0032), color='#a8332a')
        text(k, 'Perma-Pending', 0.0165, (0, 0.002, 0.0042), color='#efe9da', face='retro', bold=0.015, maxw=0.2)
    text(k, 'Series Q4 · 2 speeds: cold, next year', 0.0062, (0, y0 + 0.045, zd + 0.0045), color=col.shade(0.35), slot='gloss', face='retro', bold=0.0)
    # plinth and feet
    k.add('paint', box(w - 0.09, y0 - 0.025, d - 0.17), at=(0, 0.02 + (y0 - 0.025) / 2, -0.03), color='#1c1b1a')
    for x in (-w / 2 + 0.07, w / 2 - 0.07):
        for z in (-d / 2 + 0.07, zd - 0.09):
            k.add('chrome', lathe([(0, 0.004), (0.02, 0.004), (0.014, 0.03), (0.018, y0 + 0.002)], 14, sharp=60), at=(x, 0, z), color='#c9ced3')
            k.add('rubber', cyl(0.021, 0.006, seg=14).move(x, 0.003, z), color=C.rubber)
    # magnets hold one invoice
    z = zd + dome
    y = y0 + big * 0.6
    _pinned(k, 0.12, 0.16, (w * 0.16, y, z), 4, '#f4ead0', 0.01)
    text(k, 'SPLIT THE BILL:', 0.0085, (w * 0.16 - 0.001, y - 0.035, z + 0.0016), (0, 0, 4), color='#26364d', maxw=0.1)
    text(k, 'milk 1.20', 0.0075, (w * 0.16 + 0.001, y - 0.06, z + 0.0022), (0, 0, 4), color='#26364d', bold=0.0)
    text(k, 'consensus 480.00', 0.0075, (w * 0.16 + 0.003, y - 0.078, z + 0.003), (0, 0, 4), color='#26364d', bold=0.0, maxw=0.1)
    _magnet(k, w * 0.16, y - 0.01, z + 0.001, '#c23b2e', 0.013)
    _magnet(k, w * 0.28, y + 0.07, z + 0.0005, '#e3a93a')
    _magnet(k, w * 0.24, y + 0.1, z + 0.0005, '#26364d')


def _fr_glass(k: Kit, w, h, d) -> None:
    """Glass-door cooler with a lit header: samples on the upper shelves, lunches on the lower ones, no label in between."""
    col = k.accent('#2f7f86')
    zf = d / 2 - 0.042
    fr = 0.05
    y0 = 0.07
    head = 0.2
    D = d / 2 + zf - fr
    k.add('paint', box(w, h - y0, D, 0.006, 2).drop('pz').subdivide(1), at=(0, y0 + (h - y0) / 2, -d / 2 + D / 2), color='#e8e8e4')
    feet(k, (-w / 2 + 0.06, w / 2 - 0.06), (-d / 2 + 0.08, zf - 0.12), 0.022, 0.018, 0.04)
    # base grille
    gh = 0.17
    k.add('paint', prism(rrect(w - 0.002, gh, 0.006, 2), 0.03, 0.002, 1).drop('nz'), at=(0, y0 + gh / 2, zf - fr + 0.012), color='#2a2d31')
    for i in range(9):
        k.add('plastic', prism(rrect(w - 0.1, 0.007, 0.0034, 2), 0.0004).drop('nz'), at=(0, y0 + 0.028 + i * 0.0145, zf - fr + 0.0272), color='#060708', cull=False, crevice=0, uv='box')
    # header lightbox
    hy = h - head / 2
    k.add('plastic', prism(rrect(w - 0.002, head, 0.012, 3), fr, 0.004, 2, holes=[rrect(w - 0.05, head - 0.05, 0.01, 3)]), at=(0, hy, zf - fr / 2), color='#e8e8e4')
    k.add('glow', plane(w - 0.045, head - 0.045), at=(0, hy, zf - 0.01), color=col.shade(2.2), cull=False)
    text(k, 'SAMPLES', head * 0.27, (0, hy + 0.014, zf - 0.0092), color=(2.4, 2.4, 2.3), slot='glow', bold=0.035, track=1.14, maxw=w - 0.14)
    text(k, 'NOT LUNCH. PROBABLY NOT LUNCH.', 0.0125, (0, hy - 0.046, zf - 0.0092), color=(2.0, 2.0, 1.9), slot='glow', bold=0.01, maxw=w - 0.12)
    # interior
    a, b = y0 + gh + 0.006, h - head - 0.004
    iw = w - 0.09
    k.add('paint', box(iw, b - a, D - 0.07).drop('pz').flip().subdivide(2), at=(0, (a + b) / 2, -d / 2 + 0.05 + (D - 0.07) / 2 + 0.018), color='#eceeee', cull=False)
    rect = lambda x, lo, hi: [(-x, lo), (x, lo), (x, hi), (-x, hi)]
    k.add('rubber', prism(rect(w / 2 - 0.007, y0 + 0.007, h - 0.007), 0.003, 0.0, holes=[rect(iw / 2 - 0.002, a + 0.002, b - 0.002)]).drop('nz'), at=(0, 0, zf - fr - 0.0025), color='#8f9498', cull=False)  # door seal
    for s in (-1, 1):
        k.add('glow', box(0.008, b - a - 0.05, 0.012), at=(s * (iw / 2 - 0.008), (a + b) / 2, zf - fr - 0.012), color=(4.4, 4.9, 5.2))
        k.add('metal', box(0.01, b - a - 0.02, 0.012), at=(s * (iw / 2 - 0.006), (a + b) / 2, zf - fr - 0.09), color='#b9bec3')
    n = max(3, round((b - a) / 0.26))
    sh = (b - a) / n
    zc = zf - fr - 0.17
    for j in range(n):
        y = a + sh * j + 0.012
        # wire shelf with a ticket rail
        k.add('metal', join([rod((-iw / 2 + 0.012, y, zc + z), (iw / 2 - 0.012, y, zc + z), 0.0022, 5) for z in (-0.14, -0.05, 0.04, 0.13)])._like(uv=None), color='#c9ced3')
        m = int(iw / 0.03)
        k.add('metal', join([rod((-iw / 2 + 0.02 + (iw - 0.04) * i / (m - 1), y + 0.0026, zc - 0.15), (-iw / 2 + 0.02 + (iw - 0.04) * i / (m - 1), y + 0.0026, zc + 0.14), 0.0016, 4) for i in range(m)])._like(uv=None), color='#c9ced3', crevice=0.3)
        k.add('paint', box(iw - 0.02, 0.026, 0.004), at=(0, y - 0.004, zc + 0.147), rot=(-12, 0, 0), color=col.shade(0.9))
        x = -iw / 2 + 0.05
        up = j >= n // 2
        i = 0
        while x < iw / 2 - 0.04:
            if up:  # specimen jars and a rack of tubes
                if (i + j) % 4 == 2 and x + 0.16 < iw / 2 - 0.03:
                    for r_ in (0, 1):
                        k.add('paint', box(0.16, 0.005, 0.05, 0.001, 1), at=(x + 0.06, y + 0.012 + 0.06 * r_, zc + 0.08), color='#f1f1ee')
                    for q in range(5):
                        tx = x + 0.06 + (q - 2) * 0.03
                        k.add('clear', cyl(0.009, 0.12, seg=9, caps='none'), at=(tx, y + 0.07, zc + 0.08), color=(0.22, 0.24, 0.25), cull=False)
                        k.add('gloss', cyl(0.0075, 0.05 + 0.03 * ((q * 7 + j) % 3), seg=8), at=(tx, y + 0.036 + 0.015 * ((q * 7 + j) % 3), zc + 0.08), color=('#8a2433', '#d9962c', '#4f8a4c', '#8a2433', '#6fb3d9')[(q + j) % 5])
                        k.add('plastic', cyl(0.0105, 0.014, seg=9), at=(tx, y + 0.134, zc + 0.08), color=('#c23b2e', '#2f6fb4', '#8d5fa8')[(q + j) % 3])
                    x += 0.2
                else:
                    r = 0.032
                    liquid = ('#d9962c', '#7fae4a', '#b8505e', '#5c9fc4', '#c9b98a')[(i * 3 + j) % 5]
                    with k.frame(at=(x, y + 0.004, zc + 0.075 + k.r(-0.01, 0.01))):
                        k.add('gloss', cyl(r * 0.94, 0.062, seg=14, caps='top').move(0, 0.032, 0), color=liquid)
                        k.add('clear', lathe([(r * 0.9, 0.0), (r, 0.004), (r, 0.085), (r * 0.8, 0.096), (r * 0.8, 0.102)], 14), color=(0.16, 0.18, 0.19), cull=False)
                        k.add('plastic', cyl(r * 0.88, 0.018, seg=14, bevel=0.002).move(0, 0.108, 0), color='#e9e9e6' if i % 2 else '#c23b2e')
                        k.add('paper', sheet(np.array([[(r * 1.02 * math.sin(q), yy, r * 1.02 * math.cos(q)) for q in np.linspace(-0.8, 0.8, 5)] for yy in (0.024, 0.056)]), sharp=80), color='#f6f4ec', cull=False, crevice=0)
                        text(k, ('Q1', 'Q2', 'Q3', '??')[(i + j) % 4], 0.013, (0, 0.042, r * 1.02 + 0.0006), color='#22262b', bold=0.0)
                    x += 0.083
            else:  # lunches
                t = (i + j) % 3
                if t == 0 and x + 0.13 < iw / 2:
                    c = ('#e3a93a', '#d9628c', '#6fae9f')[(i + j) % 3]
                    k.add('plastic', box(0.16, 0.055, 0.12, 0.012, 2), at=(x + 0.055, y + 0.0325, zc + 0.06), rot=(0, k.r(-6, 6), 0), color='#dfe6e6')
                    k.add('plastic', box(0.166, 0.014, 0.126, 0.006, 2), at=(x + 0.055, y + 0.066, zc + 0.06), rot=(0, 0, 0), color=c)
                    k.add('paper', plane(0.07, 0.026), at=(x + 0.055, y + 0.033, zc + 0.1235), color='#f6f4ec', cull=False)
                    text(k, 'MINE', 0.012, (x + 0.055, y + 0.033, zc + 0.1238), color='#b3402c', bold=0.01)
                    x += 0.2
                elif t == 1:
                    pet_bottle(k, 0.032, min(0.21, sh - 0.04), (x, y + 0.004, zc + 0.08), CANS[(i + j) % 8][0], CANS[(i + j + 2) % 8][1], '#efe6d2')
                    x += 0.08
                else:
                    can(k, i + j * 2, 0.032, 0.122, (x, y + 0.004, zc + 0.08), 12, yaw=k.r(0, 360))
                    x += 0.08
            i += 1
    # door
    dh = b - a + 0.004
    k.add('metal', prism(rrect(w - 0.004, dh, 0.006, 2), 0.044, 0.003, 2, holes=[rrect(w - 0.1, dh - 0.1, 0.008, 2)]), at=(0, (a + b) / 2, zf - 0.022), color='#d3d7da', grain='y')
    k.add('clear', plane(w - 0.098, dh - 0.098), at=(0, (a + b) / 2, zf - 0.012), color=(0.018, 0.022, 0.024), cull=False)
    with k.frame(at=(-w / 2 + 0.026, (a + b) / 2, zf)):
        hw.bar_handle(k, 0.34, vertical=True, r=0.008, out=0.03, color='#b9bec3')
    # biohazard-looking sticker about yoghurt
    with k.frame(at=(w * 0.24, b - 0.13, zf - 0.0116)):
        k.add('paper', prism(ellipse(0.1, 0.1, 26), 0.0003), color='#e8c832', cull=False, crevice=0)
        k.add('paper', prism(ellipse(0.088, 0.088, 26), 0.0003, holes=[ellipse(0.08, 0.08, 26)]), at=(0, 0, 0.0006), color='#1d1f22', cull=False, crevice=0)
        text(k, 'CULTURE', 0.0125, (0, 0.008, 0.0006), color='#1d1f22', bold=0.03)
        text(k, 'EATS STRATEGY', 0.0062, (0, -0.012, 0.0006), color='#1d1f22', bold=0.02, maxw=0.07)


@kind('fridge', budget=18000)
def fridge(k: Kit) -> None:
    """0 stainless two-door with the notes on it (`color` tints the steel; `label` = display): 107, 108, 110 · 1 round-shouldered
    enamel, chrome levers (`color` = enamel): 101, 102, 103 · 2 lit glass-door cooler (`color` = header): 107, 102, 104."""
    k.gap = 0.03
    fn = (_fr_steel, _fr_retro, _fr_glass)[k.v % 3]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ water cooler ═════════════════════════════

def _tap(k: Kit, col: Col, lever=True) -> None:
    """Dispenser tap on the XY plane, spout down, coloured paddle."""
    k.add('plastic', cyl(0.0135, 0.012, seg=16, axis='z', bevel=0.002), at=(0, 0, 0.005), color='#e9e8e4')
    k.add('plastic', box(0.02, 0.026, 0.034, 0.006, 2), at=(0, 0, 0.024), color='#e9e8e4')
    k.add('plastic', cyl(0.0075, 0.02, seg=12, caps='bottom'), at=(0, -0.02, 0.032), color='#d4d3ce')
    k.add('plastic', box(0.021, 0.007, 0.036, 0.003, 2), at=(0, 0.018, 0.032), rot=(14, 0, 0), color=col)


def _notched(w, d, r, cheek, nd) -> list[tuple[float, float]]:
    """Plan of a rounded tower with a niche of depth nd in its front, `cheek` thick at the sides."""
    p = [(-w / 2, d / 2), (-w / 2, -d / 2), (-w / 2 + cheek, -d / 2), (-w / 2 + cheek, -d / 2 + nd), (w / 2 - cheek, -d / 2 + nd), (w / 2 - cheek, -d / 2), (w / 2, -d / 2), (w / 2, d / 2)]
    return round_poly(p, [r, r, 0.004, 0.006, 0.006, 0.004, r, r], 5)


def _wc_bottle(k: Kit, w, h, d) -> None:
    """The classic: ribbed bottle upside down on a moulded tower, one bubble on its way up."""
    col = k.accent(C.teal)
    bh = min(0.4, h * 0.3)
    H = h - bh
    zf = d / 2 - 0.045
    D = d / 2 + zf
    white = lin('#eceae4')
    # tower: rounded shell, recess for the taps, coloured door
    niche0, niche1 = H * 0.62, H * 0.9
    zc = -d / 2 + D / 2
    sec = lambda y, ins=0.0: rings_of(rrect(w - 0.012, D, 0.02, 5), ((ins, y),))[0] + np.array([0, 0, zc])
    k.add('plastic', loft([sec(0.012, 0.006), sec(0.02), sec(niche0)], caps=False, sharp=50)._like(uv=None), color=white, uv='box')
    k.add('plastic', loft([sec(niche1), sec(H - 0.012), sec(H - 0.003, 0.004), sec(H, 0.014)], caps=False, sharp=50)._like(uv=None), color=white, uv='box')
    k.add('plastic', fan(sec(H, 0.014), (0.6,)), color=white, uv='box')
    k.add('plastic', box(w - 0.06, 0.02, D - 0.06), at=(0, 0.01, zc), color='#2a2c2f')
    # niche: side cheeks and back
    nd = 0.115
    k.add('plastic', column(_notched(w - 0.012, D, 0.02, 0.042, nd), niche1 - niche0, y=niche0, sharp=40), at=(0, 0, zc), color=white, uv='box')
    k.add('plastic', plane(w - 0.1, niche1 - niche0), at=(0, (niche0 + niche1) / 2, zf - nd + 0.001), color='#59616a', cull=False, uv='box')
    for y, up in ((niche0, True), (niche1, False)):
        k.add('plastic', fan(sec(y), (0.6,), up=up), color=white.shade(0.95), uv='box')
    for s, c in ((-1, '#2f7fc4'), (1, '#cf3b2e')):
        with k.frame(at=(s * w * 0.17, niche1 - 0.055, zf - nd)):
            _tap(k, c)
        text(k, 'COLD' if s < 0 else 'HOT TAKES', 0.0065, (s * w * 0.17, niche1 - 0.014, zf - nd + 0.0016), color='#f1f3f4', bold=0.0)
    # drip tray with a slotted grid
    k.add('plastic', box(w * 0.72, 0.016, 0.1, 0.006, 2), at=(0, niche0 + 0.006, zf - 0.035), color='#2b2f34')
    for i in range(9):
        k.add('plastic', box(w * 0.62, 0.0014, 0.0045), at=(0, niche0 + 0.0143, zf - 0.072 + i * 0.0092), color='#0b0c0e', cull=False, crevice=0)
    # storage door in the accent colour, with a finger edge
    dh = niche0 - 0.1
    k.add('plastic', prism(rrect(w - 0.07, dh, 0.02, 4), 0.008, 0.003, 2).drop('nz'), at=(0, 0.045 + dh / 2, zf + 0.0035), color=col, uv='box')
    k.add('plastic', box(0.07, 0.01, 0.006, 0.0025, 1), at=(0, 0.045 + dh - 0.03, zf + 0.009), color=col.shade(0.75))
    text(k, 'HYDRATE', 0.036, (0, 0.045 + dh * 0.64, zf + 0.0076), color='#f3f0e8', bold=0.024, track=1.1, maxw=w - 0.12)
    text(k, 'OR ESCALATE', 0.0175, (0, 0.045 + dh * 0.64 - 0.041, zf + 0.0076), color='#f3f0e8', bold=0.01, track=1.12, maxw=w - 0.13)
    k.decal('drawerTag', 0.05, 0.025, at=(w * 0.24, 0.085, zf + 0.0076))
    # bottle: neck in the collar, shoulders, ribs, moulded grip
    r = min(w, d) / 2 - 0.018
    k.add('plastic', lathe([(r * 0.86, 0.0), (r * 0.8, 0.014), (r * 0.5, 0.02), (r * 0.36, 0.016)], 28, sharp=40).move(0, H, zc), color=white)
    pr = [(0.028, 0.0), (0.028, 0.024), (r * 0.45, 0.034), (r * 0.86, 0.062), (r * 0.98, 0.09)]
    ribs = 4
    y = 0.09
    st = (bh - 0.09 - 0.035) / ribs
    for i in range(ribs):
        pr += [(r, y + st * 0.12), (r, y + st * 0.7), (r * 0.955, y + st * 0.8), (r * 0.955, y + st * 0.94)]
        y += st
    pr += [(r, bh - 0.032), (r * 0.985, bh - 0.012), (r * 0.9, bh - 0.002), (r * 0.6, bh - 0.004), (0, bh - 0.01)]
    k.add('clear', lathe(pr, 28, sharp=60), at=(0, H, zc), color=(0.2, 0.44, 0.62), cull=False)
    wl = bh * 0.62  # water inside
    k.add('clear', lathe([(0.026, 0.004), (r * 0.44, 0.038), (r * 0.94, 0.09), (r * 0.94, wl), (0, wl)], 24, sharp=50), at=(0, H, zc), color=(0.12, 0.42, 0.6), cull=False)
    for bx, by, br in ((0.03, 0.5, 0.006), (0.024, 0.42, 0.0045), (0.034, 0.33, 0.0035), (0.028, 0.585, 0.0085), (-0.045, 0.6, 0.004), (0.05, 0.602, 0.0035)):
        k.add('clear', sphere(br, 10, 6).scale(1.15, 0.8, 1.15), at=(bx, H + by * bh, zc + r * 0.45), color=(0.34, 0.5, 0.58), cull=False)
    k.add('paper', sheet(np.array([[((r + 0.0008) * math.sin(a), yy, (r + 0.0008) * math.cos(a)) for a in np.linspace(-0.7, 0.7, 9)] for yy in (0.0, st * 0.55)]), sharp=80), at=(0, H + 0.09 + st * 1.14, zc), color='#f3f0e8', cull=False, crevice=0)
    text(k, '18.9 L OF GOSSIP', 0.0105, (0, H + 0.09 + st * 1.41, zc), color='#1f5f86', wrap=around(r + 0.0014), maxw=0.17)
    hw.cable(k, [(w * 0.2, 0.05, -d / 2 + 0.004), (w * 0.22, 0.012, -d / 2 + 0.006), (w * 0.34, 0.005, -d / 2 + 0.012)], 0.0035)


def _wc_civic(k: Kit, w, h, d) -> None:
    """Hammered-enamel pedestal of the 1950s with a glass demijohn, a porcelain bowl and paper cones."""
    col = k.accent('#3f5f4f', '#3f5f4f')
    bh = min(0.42, h * 0.31)
    H = h - bh
    r = min(w, d) / 2 - 0.018
    s = np.array([w - 0.028, 1, d - 0.028]) / (2 * r) * 0.99
    sc = lambda g: g.scale(float(s[0]), 1, float(s[2]))
    # cast foot, tapering body with embossed rings, chrome collar
    k.add('paint', sc(lathe([(r, 0.0), (r, 0.018), (r * 0.94, 0.036), (r * 0.84, 0.05), (r * 0.8, 0.07)], 36, sharp=45)), color='#1f2220')
    k.add('gloss', sc(lathe([(r * 0.8, 0.07), (r * 0.76, H * 0.4), (r * 0.78, H * 0.42), (r * 0.78, H * 0.435), (r * 0.76, H * 0.45), (r * 0.78, H * 0.72), (r * 0.9, H * 0.77), (r * 0.94, H * 0.79), (r * 0.94, H * 0.95), (r * 0.9, H * 0.975)], 36, sharp=45)), color=col)
    for y, rr in ((0.074, 0.805), (H * 0.76, 0.875), (H * 0.972, 0.905)):
        k.add('chrome', sc(torus(r * rr, 0.0052, 40, 7)), at=(0, y, 0), color='#d5d9dd')
    k.add('gloss', sc(lathe([(r * 0.905, H * 0.972), (r * 0.9, H * 0.99), (r * 0.8, H), (r * 0.42, H - 0.006), (0, H - 0.007)], 36, sharp=50)), color='#efe9da')
    # porcelain bowl under a push-button tap
    yb = H * 0.665
    k.add('gloss', lathe([(0.012, -0.05), (0.03, -0.045), (0.054, -0.012), (0.061, 0.0), (0.059, 0.004), (0.052, -0.002), (0.03, -0.03), (0, -0.034)], 26, sharp=60), at=(0, yb, r * 0.72 * float(s[2])), color='#efe9da')
    k.add('chrome', disc(0.012, 14), at=(0, yb - 0.0325, r * 0.72 * float(s[2])), color='#8f9499', cull=False)
    with k.frame(at=(0, H * 0.87, r * 0.935 * float(s[2]))):
        k.add('chrome', lathe([(0.026, 0.0), (0.026, 0.004), (0.017, 0.009), (0, 0.009)], 20, sharp=45).rot(x=90), color='#d5d9dd')
        k.add('chrome', tube(catmull([(0, 0, 0.006), (0, 0.002, 0.014), (0, -0.006, 0.0185), (0, -0.034, 0.0185)], 4), 0.0085, 10, smooth=0), color='#d5d9dd')
        k.add('gloss', cyl(0.0095, 0.008, seg=14, bevel=0.002), at=(0, 0.0135, 0.0125), color='#efe9da')
    # enamel plate on the belly
    yp = H * 0.33
    rp = r * 0.772
    plate = lambda a0, y0_, y1_, dz, c: k.add('gloss', sc(sheet(np.array([[((rp + dz) * math.sin(a), yy, (rp + dz) * math.cos(a)) for a in np.linspace(-a0, a0, 13)] for yy in (y0_, y1_)]), sharp=80)), color=c, cull=False, crevice=0.2)
    plate(0.62, yp - 0.045, yp + 0.045, 0.003, '#efe9da')
    bend = lambda p: around(rp + 0.0046)(p) * np.array([s[0], 1.0, s[2]])
    text(k, 'WATER', 0.026, (0, yp + 0.012, 0), color=col.shade(0.7), face='retro', bold=0.02, track=1.25, wrap=bend, maxw=0.13)
    text(k, 'ONE CONE PER GRIEVANCE', 0.0075, (0, yp - 0.024, 0), color='#8a2f24', face='retro', bold=0.012, wrap=bend, maxw=0.14)
    # demijohn: neck down in the collar
    R = r * 0.88
    k.add('chrome', torus(R * 0.42, 0.006, 28, 7), at=(0, H - 0.002, 0), color='#d5d9dd')
    pr = [(R * 0.24, 0.0), (R * 0.24, 0.03), (R * 0.4, 0.048), (R * 0.82, 0.1), (R * 0.97, 0.15), (R, 0.2), (R, bh - 0.05), (R * 0.95, bh - 0.022), (R * 0.8, bh - 0.004), (R * 0.4, bh), (R * 0.25, bh - 0.016), (0, bh - 0.02)]
    k.add('clear', lathe(pr, 32, sharp=70), at=(0, H, 0), color=(0.22, 0.38, 0.3), cull=False)
    wl = bh * 0.7
    k.add('clear', lathe([(R * 0.22, 0.004), (R * 0.38, 0.052), (R * 0.79, 0.103), (R * 0.94, 0.15), (R * 0.965, 0.2), (R * 0.965, wl), (0, wl)], 28, sharp=50), at=(0, H, 0), color=(0.14, 0.36, 0.33), cull=False)
    text(k, 'P & P', 0.03, (0, H + bh * 0.6, 0), color='#d9e2d4', face='retro', bold=0.012, slot='gloss', wrap=around(R + 0.0008))
    # cone dispenser strapped to the side
    with k.frame(at=(-r * 0.62 * float(s[0]), H * 0.74, r * 0.72 * float(s[2])), rot=(0, -45, 0)):
        k.add('chrome', cyl(0.026, 0.19, seg=16, caps='top').move(0, 0.03, 0.006), color='#d5d9dd')
        for i in range(3):
            k.add('paper', lathe([(0.0, 0.0), (0.024, 0.06)], 12), at=(0, -0.112 + 0.012 * i, 0.006), color='#f1ede2', cull=False)


def _wc_tower(k: Kit, w, h, d) -> None:
    """Plumbed-in tower: brushed steel and black glass, a lit niche, a counter of saved bottles that includes meetings."""
    col = k.accent('#d9e6ea', '#d9e6ea', '#8fd4ff')
    o = rrect(w, d, 0.018, 5)
    n0, n1 = h * 0.6, h * 0.86
    zf = d / 2
    nd = min(0.15, d * 0.42)
    R = lambda *st: loft(rings_of(o, st), caps=False, sharp=50)._like(uv=None)
    k.add('metal', R((0.012, 0.02), (0.0, 0.026), (0.0, n0)), color='#c3c8cc', uv='box', grain='y')
    k.add('metal', R((0.0, n1), (0.0, h - 0.004), (0.004, h)), color='#c3c8cc', uv='box', grain='y')
    k.add('gloss', fan(rings_of(o, ((0.004, h),))[0], (0.6,)), color='#101214', uv='box')
    k.add('plastic', box(w - 0.06, 0.02, d - 0.06), at=(0, 0.01, 0), color='#1a1b1d')
    # niche between the two shells
    k.add('metal', column(_notched(w, d, 0.018, 0.038, nd), n1 - n0, y=n0, sharp=40), color='#c3c8cc', grain='y', uv='box')
    k.add('gloss', plane(w - 0.078, n1 - n0), at=(0, (n0 + n1) / 2, zf - nd + 0.0012), color='#121417', cull=False, uv='box')
    k.add('metal', fan(rings_of(o, ((0.0, n0),))[0], (0.7, 0.4)), color='#aab0b5', uv='box')
    k.add('metal', fan(rings_of(o, ((0.0, n1),))[0], (0.7, 0.4), up=False), color='#5d6267', uv='box')
    k.add('glow', box(w * 0.72, 0.004, 0.008), at=(0, n1 - 0.003, zf - nd + 0.02), color=col.shade(5.5))
    # spout and drip grid
    k.add('chrome', cyl(0.012, 0.045, seg=18, bevel=0.002), at=(0, n1 - 0.022, zf - nd * 0.55), color='#d5d9dd')
    k.add('chrome', cyl(0.007, 0.02, seg=14, caps='bottom'), at=(0, n1 - 0.052, zf - nd * 0.55), color='#d5d9dd')
    k.add('plastic', prism(ellipse(0.13, 0.13, 32), 0.003), at=(0, n0 + 0.0016, zf - nd * 0.55), rot=(-90, 0, 0), color='#0d0e10', uv='box')
    for i in range(3):
        k.add('chrome', torus(0.02 + 0.02 * i, 0.0016, 28, 5), at=(0, n0 + 0.0036, zf - nd * 0.55), color='#c9ced3')
    # black glass touch panel above the niche
    pw, ph = w - 0.05, h - n1 - 0.045
    py = n1 + 0.02 + ph / 2
    k.add('gloss', prism(rrect(pw, ph, 0.012, 3), 0.004, 0.0015, 1).drop('nz'), at=(0, py, zf + 0.0012), color='#0d0f11')
    for i, (lab, c) in enumerate((('STILL', (0.35, 1.0, 1.6)), ('SPARKLING', (0.35, 1.0, 1.6)), ('TEPID', (1.7, 0.75, 0.25)))):
        x = (i - 1) * pw * 0.3
        k.add('glow', torus(0.0165, 0.0011, 24, 4).rot(x=90), at=(x, py + ph * 0.06, zf + 0.0036), color=c, cull=False)
        if i == 1:
            for a, b, r_ in ((-0.004, -0.004, 0.0026), (0.005, 0.001, 0.0032), (-0.001, 0.007, 0.002)):
                k.add('glow', prism(ellipse(2 * r_, 2 * r_, 10), 0.0004), at=(x + a, py + ph * 0.06 + b, zf + 0.0036), color=c, cull=False)
        else:
            k.add('glow', prism([(0, 0.009), (-0.006, -0.002)] + arc_pts(0, -0.0025, 0.006, 180, 360, 6)[1:], 0.0004), at=(x, py + ph * 0.06, zf + 0.0036), color=c, cull=False)
        text(k, lab, 0.0048, (x, py - ph * 0.3, zf + 0.0033), color=tuple(0.7 * q for q in c), slot='glow', bold=0.0)
    text(k, 'BOTTLES SAVED: 11 204', 0.0062, (0, n0 - 0.03, zf + 0.0002), color='#3a3f45', bold=0.0, maxw=w * 0.7)
    text(k, 'MEETINGS SAVED: 0', 0.0062, (0, n0 - 0.044, zf + 0.0002), color='#3a3f45', bold=0.0, maxw=w * 0.7)
    # lower door: shadow line, push latch, vent slots
    dh = n0 - 0.16
    fr = [(x, y, 0) for x, y in rrect(w - 0.06, dh, 0.01, 2)]
    k.add('plastic', tube(fr, 0.0012, 4, smooth=0, closed=True), at=(0, 0.075 + dh / 2, zf + 0.0002), color='#15171a', cull=False, crevice=0)
    for i in range(6):
        k.add('plastic', prism(rrect(w * 0.5, 0.004, 0.0019, 2), 0.0004).drop('nz'), at=(0, 0.032 + i * 0.0068, zf + 0.0002), color='#08090a', cull=False, crevice=0, uv='box')
    brand_mark(k, 0.034, (0, 0.075 + dh * 0.55, zf), slot='metal', color='#8b9096', t=0.0012)
    # a paper cup waiting in the niche
    k.add('paper', lathe([(0.0, 0.0), (0.024, 0.0), (0.033, 0.085), (0.0345, 0.0865), (0.0325, 0.086), (0.0235, 0.012), (0, 0.012)], 20, sharp=60), at=(0.0, n0 + 0.0045, zf - nd * 0.55), color='#efece2')
    hw.cable(k, [(w * 0.25, 0.05, -d / 2 + 0.003), (w * 0.26, 0.01, -d / 2 + 0.006), (w * 0.38, 0.0045, -d / 2 + 0.01)], 0.0035)


def _wc_fountain(k: Kit, w, h, d) -> None:
    """Institutional drinking fountain: stainless basin on a ribbed column, push bar, a bubbler aimed at one's eye."""
    col = k.accent('#c8cdd1', '#c8cdd1', '#c8cdd1', '#8fa39a')
    H = min(h, 1.02) if h > 1.15 else h
    tb = 0.17
    o = rrect(w, d, 0.045, 6)
    lip = rings_of(o, ((0.03, H - 0.012),))[0]
    bowl = [lip * np.array([f, 1, f]) - np.array([0, dy, 0]) for f, dy in ((0.95, 0.016), (0.86, 0.031), (0.7, 0.04))]
    k.add('metal', loft(rings_of(o, ((0.042, H - tb), (0.012, H - tb + 0.03), (0.0, H - tb + 0.06), (0.0, H - 0.012), (0.004, H - 0.003), (0.012, H), (0.022, H - 0.002))) + [lip] + bowl, caps=False, sharp=60)._like(uv=None), color='#cfd4d8', uv='box', grain='x')
    k.add('metal', fan(bowl[-1], (0.6,)), color='#cfd4d8', uv='box', grain='x')
    k.add('metal', fan(rings_of(o, ((0.042, H - tb),))[0], (0.5,), up=False), color='#8f959a', uv='box')
    k.add('chrome', lathe([(0.02, 0.0), (0.02, 0.002), (0.012, 0.003), (0, 0.001)], 18), at=(0, H - 0.0515, 0.02), color='#9ca2a7')
    q = rrect(w - 0.11, d - 0.12, 0.03, 4)
    k.add('paint', column(q, H - tb - 0.05, y=0.05), color=col, uv='box')
    for i in range(int((H - tb - 0.34) / 0.03)):
        k.add('paint', box(w - 0.15, 0.006, 0.006, 0.002, 1), at=(0, 0.29 + i * 0.03, d / 2 - 0.0595), color=col.shade(0.9))
    k.add('paint', column(rrect(w - 0.05, d - 0.07, 0.03, 4), 0.05), color='#2a2d30', uv='box')
    k.add('paint', fan(rings_of(rrect(w - 0.05, d - 0.07, 0.03, 4), ((0, 0.05),))[0], (0.8,)), color='#2a2d30', uv='box')
    # push bar in front, bubbler with its guard at the back
    k.add('chrome', prism(rrect(w * 0.6, 0.05, 0.012, 3), 0.014, 0.004, 2), at=(0, H - tb * 0.45, d / 2 - 0.002), color='#d5d9dd')
    text(k, 'PUSH FOR RESILIENCE', 0.0095, (0, H - tb * 0.45, d / 2 + 0.0052), color='#3a3f45', bold=0.02, maxw=w * 0.52)
    k.add('chrome', tube(catmull([(-w * 0.26, H - 0.05, -d * 0.2), (-w * 0.26, H - 0.012, -d * 0.2), (-w * 0.2, H + 0.0 - 0.004, -d * 0.12)], 5), 0.0095, 10, smooth=0), color='#d5d9dd')
    # chiller panel in the column: louvres, screws, a stop valve on the supply
    pz = d / 2 - 0.0588
    with k.frame(at=(0, 0.05, pz)):
        k.add('paint', prism(rrect(w - 0.15, 0.2, 0.004, 2), 0.004, 0.0012, 1), at=(0, 0.125, 0.0045), color=col.shade(0.96), uv='box')
        for i in range(6):
            k.add('plastic', prism(rrect(w - 0.2, 0.006, 0.0029, 2), 0.0004).drop('nz'), at=(0, 0.075 + i * 0.016, 0.0068), color='#0c0d0e', cull=False, crevice=0, uv='box')
        for x in (-1, 1):
            for y in (0.036, 0.214):
                with k.frame(at=(x * (w / 2 - 0.088), y, 0.0065)):
                    hw.screw(k, 0.0036, 'flat', color='#9aa0a5')
    xv = w / 2 - 0.036
    k.add('metal', tube(fillet([(xv, 0.004, -d * 0.22), (xv, 0.3, -d * 0.22), (xv - 0.05, 0.3, -d * 0.22)], 0.02, 4), 0.0075, 10, smooth=0), color='#b9793f')
    k.add('brass', cyl(0.012, 0.034, seg=12, bevel=0.002, bseg=1), at=(xv, 0.17, -d * 0.22), color='#d8cba8')
    k.add('gloss', prism(circle(0, 0, 0.017, 14), 0.007, 0.002, 1), at=(xv, 0.17, -d * 0.22 + 0.018), color='#b8352a', uv='box')
    k.add('metal', cyl(0.0035, 0.012, seg=8, axis='z'), at=(xv, 0.17, -d * 0.22 + 0.024), color='#c9ced2')
    if h > H + 0.05:  # the taller box holds a bottle filler: hood with a lamp, splash back, cheeks, a grid to stand on
        zb = -d / 2
        dep = min(0.17, d * 0.46)
        hh = min(0.1, (h - H) * 0.36)
        k.add('metal', box(w, hh, dep, 0.012, 3), at=(0, h - hh / 2, zb + dep / 2 + 0.001), color='#cfd4d8', grain='x')
        k.add('metal', box(w - 0.02, h - H - hh + 0.03, 0.012), at=(0, (h - hh + H - 0.03) / 2, zb + 0.008), color='#b9bfc4', grain='y')
        for x in (-1, 1):
            k.add('metal', prism(round_poly([(0, 0), (dep * 0.9, 0), (dep * 0.62, h - H - hh + 0.02), (0, h - H - hh + 0.02)], [0.0, 0.02, 0.03, 0.0], 4), 0.006, 0.001, 1).rot(y=-90), at=(x * (w / 2 - 0.0125), H - 0.012, zb + 0.004), color='#cfd4d8', uv='box', grain='y')
        zf = zb + dep + 0.001
        yy = h - hh / 2
        k.add('plastic', prism(rrect(w * 0.62, hh * 0.56, 0.01, 3), 0.004, 0.001, 1), at=(0, yy, zf + 0.0005), color='#0d0f11')
        text(k, 'REFILLS 0318', 0.0115, (0, yy + 0.0105, zf + 0.003), color=(0.35, 1.4, 0.7), slot='glow', face='mono')
        text(k, 'REGRETS 0317', 0.0115, (0, yy - 0.0105, zf + 0.003), color=(0.35, 1.4, 0.7), slot='glow', face='mono')
        k.add('glow', box(w * 0.66, 0.003, 0.012), at=(0, h - hh - 0.0008, zf - 0.03), color=(6.0, 6.6, 6.8), cull=False)
        k.add('chrome', lathe([(0, -0.03), (0.0075, -0.03), (0.0095, -0.026), (0.0095, 0.0)], 14, sharp=50), at=(0, h - hh, zb + dep * 0.5), color='#d5d9dd')
        gy = H - 0.0105
        k.add('metal', box(w - 0.075, 0.004, dep * 0.74), at=(0, gy, zb + 0.014 + dep * 0.37), color='#c3c8cc', grain='x')
        for i in range(7):
            k.add('plastic', slab(w - 0.13, 0.0004, 0.0045, 0.002, 0.0, cseg=2), at=(0, gy + 0.0024, zb + 0.032 + i * dep * 0.082), color='#0c0d0e', cull=False, crevice=0)
        # somebody walked off without their bottle
        r = 0.031
        bh = min(0.15, h - hh - 0.034 - gy)
        prb = [(0, 0.0), (r * 0.9, 0.0), (r, 0.004), (r, bh * 0.66), (r * 0.93, bh * 0.74), (r * 0.6, bh * 0.85), (r * 0.56, bh * 0.98), (r * 0.5, bh), (r * 0.42, bh * 0.985), (r * 0.4, bh * 0.9)]
        k.add('paint', lathe(prb, 22, sharp=50), at=(0.002, gy + 0.0024, zb + dep * 0.52), color='#d9822b')
        k.add('metal', lathe([(r * 0.57, 0), (r * 0.585, 0.003), (r * 0.57, 0.006)], 18), at=(0.002, gy + 0.0024 + bh * 0.9, zb + dep * 0.52), color='#cfd4d8')
        text(k, 'NOT YOURS', 0.0085, (0.002, gy + bh * 0.4, zb + dep * 0.52), color='#f3ead3', wrap=around(r + 0.0005), bold=0.03)


@kind('waterCooler', budget=9500)
def water_cooler(k: Kit) -> None:
    """0 bottle cooler with a coloured door (`color`): 101, 102, 103, 110 · 1 1950s enamel pedestal, glass demijohn (`color` =
    enamel): 105, 103 · 2 plumbed steel tower with a lit niche (`color` = light): 106, 108, 109, 110 · 3 stainless drinking
    fountain with bottle filler (`color` = column): 104, 107."""
    k.gap = 0.03
    if k.v % 4 == 3:
        k.gap = max(0.03, k.h - 1.02 if k.h <= 1.15 else 0.03)
    fn = (_wc_bottle, _wc_civic, _wc_tower, _wc_fountain)[k.v % 4]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ coffee machine ═════════════════════════════

def _gauge(k: Kit, r: float, label: str, needle: float, unit='BAR', face='#f3eee0') -> None:
    """Pressure gauge on the XY plane: bezel, printed dial, red needle, domed glass."""
    k.add('chrome', lathe([(r, 0.0), (r, r * 0.3), (r * 0.94, r * 0.4), (r * 0.86, r * 0.36), (r * 0.86, r * 0.2)], 26, sharp=45).rot(x=90), color='#d5d9dd')
    z = r * 0.2
    k.add('gloss', disc(r * 0.88, 26, axis='z').move(z=z), color=face, cull=False)
    P = []
    for i in range(11):
        a = (225 - 27 * i) * DEG
        q = 0.66 if i % 5 == 0 else 0.72
        P.append(hw.rhs((r * q * math.cos(a), r * q * math.sin(a), z + 0.0003), (r * 0.8 * math.cos(a), r * 0.8 * math.sin(a), z + 0.0003), r * 0.035, 0.0002, 0, up=(0, 0, 1)))
    k.add('gloss', join(P)._like(uv=None), color='#1d1f22', cull=False, crevice=0)
    k.add('gloss', tube([(r * 0.76 * math.cos(a), r * 0.76 * math.sin(a), z + 0.0002) for a in np.linspace(9, -45, 7) * DEG], r * 0.04, 4, smooth=0), color='#c8372a', cull=False, crevice=0)
    text(k, label, r * 0.17, (0, -r * 0.34, z + 0.0002), color='#1d1f22', maxw=r * 1.0, bold=0.01)
    text(k, unit, r * 0.13, (0, r * 0.3, z + 0.0002), color='#1d1f22', maxw=r * 0.6, bold=0.0)
    a = (225 - 270 * needle) * DEG
    k.add('gloss', hw.rhs((-r * 0.14 * math.cos(a), -r * 0.14 * math.sin(a), z + 0.0014), (r * 0.66 * math.cos(a), r * 0.66 * math.sin(a), z + 0.0014), r * 0.05, 0.0006, 0, up=(0, 0, 1)), color='#c8372a', cull=False)
    k.add('gloss', cyl(r * 0.09, 0.003, seg=10, axis='z', caps='top'), at=(0, 0, z + 0.0012), color='#1d1f22')
    k.add('clear', lathe([(r * 0.87, r * 0.33), (r * 0.6, r * 0.42), (0, r * 0.46)], 20, sharp=80).rot(x=90), color=(0.02, 0.022, 0.024), cull=False)


def _espresso_cup(k: Kit, at, r=0.032, h=0.052, band: Col | None = None, up=True, yaw=0.0, full=False, col: Col = '#f3efe6') -> None:
    pr = [(0.0, 0.002), (r * 0.52, 0.002), (r * 0.56, 0.0), (r * 0.6, 0.002), (r * 0.72, h * 0.18), (r * 0.94, h * 0.62), (r, h * 0.97), (r * 0.975, h), (r * 0.93, h * 0.97), (r * 0.86, h * 0.6), (r * 0.5, h * 0.12), (0, h * 0.1)]
    with k.frame(at=at, rot=(0, yaw, 0)):
        with k.frame(at=(0, 0 if up else h, 0), rot=(0 if up else 180, 0, 0)):
            n = 18 if up else 14
            k.add('gloss', lathe(pr if up else pr[:8], n, sharp=60), color=col)
            k.add('gloss', tube(catmull([(r * 0.86, h * 0.8, 0), (r * 1.42, h * 0.78, 0), (r * 1.46, h * 0.42, 0), (r * 0.8, h * 0.34, 0)], 4 if up else 3), r * 0.11, 6 if up else 5, smooth=0), color=col)
            if band is not None:
                k.add('gloss', lathe([(r * 0.915, h * 0.56), (r * 0.985, h * 0.8)], n), color=band, crevice=0)
            if full:
                k.add('gloss', disc(r * 0.88, 18), at=(0, h * 0.68, 0), color='#a8682c', cull=False)
                k.add('gloss', disc(r * 0.5, 14), at=(r * 0.12, h * 0.684, r * 0.06), color='#c98a45', cull=False)


def _portafilter(k: Kit, wood='walnut', L=0.115, spouts=2) -> None:
    """Hanging from its lugs at y = 0, handle towards +Z."""
    k.add('chrome', lathe([(0.0, -0.034), (0.012, -0.034), (0.02, -0.03), (0.031, -0.018), (0.0345, -0.008), (0.0345, 0.0), (0.03, 0.002)], 24, sharp=50), color='#d5d9dd')
    for s in (-1, 1):
        k.add('chrome', box(0.012, 0.006, 0.014, 0.002, 1), at=(s * 0.036, -0.004, 0), color='#d5d9dd')
    k.add('chrome', tube([(0, -0.014, 0.03), (0, -0.017, 0.055)], 0.0075, 12, smooth=0), color='#d5d9dd')
    h = lathe([(0.0, 0.0), (0.0085, 0.0), (0.0095, 0.004), (0.009, 0.01), (0.0115, L * 0.35), (0.0135, L * 0.75), (0.012, L * 0.95), (0.007, L), (0, L)], 16, sharp=50, grain='axis')
    k.add(wood, h.align((0, -0.1, 1), (0, -0.016, 0.052)))
    k.add('brass', cyl(0.0098, 0.004, seg=16).align((0, -0.1, 1), (0, -0.0162, 0.053)), color=WHITE)
    if spouts == 2:
        for s in (-1, 1):
            k.add('chrome', tube(catmull([(0, -0.032, 0), (s * 0.006, -0.042, 0), (s * 0.017, -0.05, 0), (s * 0.018, -0.062, 0)], 3), 0.0052, 9, smooth=0), color='#d5d9dd')


def _milk_jug(k: Kit, at, r=0.03, h=0.07, yaw=0.0) -> None:
    def lip(p):
        f = np.clip((p[:, 1] - h * 0.72) / (h * 0.28), 0, 1)
        g = np.exp(-(p[:, 0] / (r * 0.45)) ** 2) * (p[:, 2] > 0)
        p[:, 2] += r * 0.42 * f * g
        p[:, 1] += h * 0.05 * f * g
        return p
    with k.frame(at=at, rot=(0, yaw, 0)):
        g = lathe([(0, 0.0), (r * 0.95, 0.0), (r, h * 0.05), (r, h * 0.35), (r * 0.76, h * 0.78), (r * 0.8, h), (r * 0.77, h), (r * 0.73, h * 0.78), (r * 0.96, h * 0.36), (0, h * 0.3)], 24, sharp=60).deform(lip)
        k.add('metal', g, color='#d0d4d8', uv='box', grain='y')
        k.add('metal', sweep(rrect(0.009, 0.003, 0.001, 1), catmull([(0, h * 0.88, -r * 0.74), (0, h * 0.9, -r * 1.5), (0, h * 0.5, -r * 1.6), (0, h * 0.2, -r * 0.98)], 4), up=(0, 1, 0)), color='#d0d4d8')


def _drip_tray(k: Kit, w, d, h, z, *, col: Col = '#c9ced2', slots=11) -> None:
    """Tray with a slotted steel grid; front at z, on y = 0."""
    k.add('metal', box(w, h, d, 0.006, 2), at=(0, h / 2, z - d / 2), color=col, grain='x')
    k.add('plastic', prism(rrect(w - 0.03, d - 0.028, 0.006, 2), 0.0006).rot(x=-90).drop('ny'), at=(0, h + 0.0003, z - d / 2), color='#08090a', cull=False, crevice=0)
    n = slots
    for i in range(n):
        x = -(w - 0.036) / 2 + (w - 0.036) * i / (n - 1)
        k.add('metal', box(0.0045, 0.003, d - 0.026, 0.001, 1).drop('ny'), at=(x, h + 0.0022, z - d / 2), color='#d5d9dd', grain='z')
    for zz in (-0.3, 0.3):
        k.add('metal', box(w - 0.032, 0.002, 0.004), at=(0, h + 0.0011, z - d / 2 + zz * (d - 0.03)), color='#b9bec3')


def _cm_lever(k: Kit, w, h, d) -> None:
    """One-group espresso machine: brushed steel, coloured cheeks, walnut touch points, two gauges with opinions."""
    col = k.accent('#1f403a')
    front = 0.165
    zb = -d / 2 + 0.012
    zf = d / 2 - front
    bd = zf - zb
    cups = 0.046
    y0, y1 = 0.032, h - cups
    bw = w - 0.03
    zc = (zf + zb) / 2
    # body: steel wrapper, cheeks, shadow gaps
    k.add('metal', box(bw - 0.024, y1 - y0, bd, 0.007, 3).subdivide(1), at=(0, (y0 + y1) / 2, zc), color='#cdd2d6', grain='x')
    ch = round_poly([(-bd / 2 - 0.004, y0 - 0.006), (bd / 2 + 0.05, y0 - 0.006), (bd / 2 + 0.05, y0 + 0.03), (bd / 2 + 0.008, y0 + 0.1), (bd / 2 + 0.008, y1 - 0.075), (bd / 2 + 0.034, y1 - 0.03), (bd / 2 + 0.034, y1 + 0.004), (-bd / 2 - 0.004, y1 + 0.004)], [0.012, 0.014, 0.02, 0.05, 0.03, 0.012, 0.01, 0.012], 4)
    for s in (-1, 1):
        k.add('gloss', prism(ch, 0.012, 0.002, 2).rot(y=-90), at=(s * (bw / 2 - 0.002), 0, zc), color=col, uv='box')
        for z, y in ((-bd / 2 + 0.02, y0 + 0.02), (-bd / 2 + 0.02, y1 - 0.02), (bd / 2 - 0.012, y1 - 0.02)):
            with k.frame(at=(s * (bw / 2 + 0.004), y, zc + z), rot=(0, 90 * s, 0)):
                hw.screw(k, 0.0045, slot='brass', color=WHITE)
    # brow with gauges and valves
    k.add('metal', prism(round_poly([(-0.0, y1 - 0.082), (0.028, y1 - 0.074), (0.032, y1 - 0.004), (0.0, y1)], [0, 0.006, 0.01, 0], 3), bw - 0.026, 0.0).rot(y=-90), at=(0, 0, zf - 0.002), color='#d5d9dd', grain='z')
    for x, lab, unit, nd in ((-0.052, 'MORALE', 'BAR', 0.22), (0.052, 'DEADLINE', 'BAR', 0.86)):
        with k.frame(at=(x, y1 - 0.038, zf + 0.0285), rot=(-3, 0, 0)):
            _gauge(k, 0.0235, lab, nd, unit)
    for s in (-1, 1):  # steam and water valves with walnut knobs
        with k.frame(at=(s * (bw / 2 - 0.045), y1 - 0.038, zf + 0.03)):
            k.add('chrome', cyl(0.012, 0.014, seg=18, axis='z', bevel=0.002), at=(0, 0, 0.004), color='#d5d9dd')
            knob = [((0.0205 if i % 3 else 0.0185) * math.cos(TAU * i / 27), (0.0205 if i % 3 else 0.0185) * math.sin(TAU * i / 27)) for i in range(27)]
            k.add('walnut', prism(knob, 0.022, 0.003, 2), at=(0, 0, 0.024), grain='x')
            k.add('brass', cyl(0.008, 0.002, seg=16, axis='z', caps='top'), at=(0, 0, 0.0355), color=WHITE)
        # wand on a ball joint
        x = s * (bw / 2 - 0.036)
        k.add('chrome', sphere(0.0105, 14, 9), at=(x, y1 - 0.082, zf + 0.022), color='#d5d9dd')
        end = 0.062 + (0.03 if s > 0 else 0.0)
        k.add('chrome', tube(catmull([(x, y1 - 0.082, zf + 0.022), (x - s * 0.002, y1 - 0.105, zf + 0.03), (x - s * 0.004, y1 - 0.15, zf + 0.048), (x - s * 0.005, 0.075 + end * 0.4, zf + 0.066)], 6), 0.0042, 9, smooth=0), color='#d5d9dd')
        k.add('rubber', cyl(0.0068, 0.045, seg=12, bevel=0.002).align((-s * 0.02, -0.86, 0.36), (x - s * 0.0042, y1 - 0.146, zf + 0.0465)), color='#1b1c1e')
        k.add('chrome', cyl(0.0052, 0.011, 0.0035, seg=10).align((0, 1, -0.2), (x - s * 0.005, 0.071 + end * 0.4, zf + 0.0672)), color='#c9ced3')
    # group: flange, throat, bell, lever cam
    yg = y1 - 0.108
    zg = zf + 0.072
    k.add('chrome', lathe([(0.04, 0.0), (0.04, 0.008), (0.034, 0.012), (0.026, 0.014)], 28, sharp=45).rot(x=90), at=(0, yg + 0.012, zf - 0.001), color='#d5d9dd')
    k.add('chrome', tube(catmull([(0, yg + 0.012, zf + 0.008), (0, yg + 0.014, zf + 0.03), (0, yg + 0.012, zg - 0.012)], 4), 0.0205, 16, smooth=0), color='#d5d9dd')
    k.add('chrome', lathe([(0.03, -0.03), (0.0395, -0.03), (0.041, -0.026), (0.041, -0.012), (0.037, -0.004), (0.031, 0.006), (0.029, 0.024), (0.02, 0.034), (0.013, 0.037), (0, 0.0375)], 30, sharp=50), at=(0, yg, zg), color='#d5d9dd')
    k.add('chrome', cyl(0.012, 0.03, seg=16, axis='x', bevel=0.002), at=(0.036, yg + 0.012, zg), color='#d5d9dd')
    k.add('chrome', tube([(0.049, yg + 0.012, zg), (0.056, yg + 0.032, zg + 0.012), (0.06, yg + 0.056, zg + 0.026)], 0.0038, 8, smooth=4), color='#d5d9dd')
    k.add('walnut', sphere(0.0095, 14, 9).scale(1, 1.35, 1), at=(0.0605, yg + 0.063, zg + 0.03), grain='y')
    with k.frame(at=(0, yg - 0.031, zg), rot=(0, 12, 0)):
        _portafilter(k, L=min(0.105, d / 2 - zg - 0.052))
    # tray, cup in service, jug, dribble
    td = front + 0.03
    _drip_tray(k, bw - 0.03, td, 0.048, d / 2 - 0.006)
    _espresso_cup(k, (0.004, 0.0522, zg - 0.002), 0.03, 0.046, band=col, yaw=-28, full=True)
    k.add('gloss', disc(0.006, 10).scale(1, 1, 1.5), at=(0.052, 0.0524, zg + 0.028), color='#3a2214', cull=False, crevice=0)
    _milk_jug(k, (0.108, 0.0522, zf + 0.052), 0.026, 0.062, yaw=-35)
    # name plate and mains switch
    with k.frame(at=(-0.105, yg - 0.035, zf)):
        k.add('brass', prism(rrect(0.066, 0.026, 0.004, 2), 0.002, 0.0006, 1), at=(0, 0, 0.0006), color=WHITE)
        text(k, 'ITERATION I', 0.0072, (0, 0.004, 0.0016), color='#2a1f12', face='retro', bold=0.012, maxw=0.056)
        text(k, 'DECAF VOIDS WARRANTY', 0.0034, (0, -0.0065, 0.0016), color='#2a1f12', face='retro', bold=0.0, maxw=0.056)
    with k.frame(at=(0.105, yg - 0.035, zf)):
        k.add('chrome', prism(ellipse(0.028, 0.028, 20), 0.004, 0.001, 1), at=(0, 0, 0.0015), color='#c9ced3')
        k.add('glow', prism(rrect(0.012, 0.018, 0.003, 2), 0.004, 0.001, 1), at=(0, 0, 0.004), rot=(9, 0, 0), color=(1.6, 0.35, 0.12), cull=False)
        text(k, 'I/O(U)', 0.0048, (0, -0.021, 0.0), color='#3a3f45', bold=0.0)
    # top: cup warmer behind a rail
    k.add('metal', box(bw - 0.026, 0.004, bd + 0.03, 0.001, 1), at=(0, y1 + 0.001, zc + 0.014), color='#c3c8cc', grain='x')
    rl = [(-bw / 2 + 0.016, y1 + 0.038, zc - bd / 2 + 0.006), (bw / 2 - 0.016, y1 + 0.038, zc - bd / 2 + 0.006), (bw / 2 - 0.016, y1 + 0.038, zf + 0.022), (-bw / 2 + 0.016, y1 + 0.038, zf + 0.022)]
    k.add('chrome', tube(fillet(rl, 0.012, 4, closed=True), 0.0033, 8, smooth=0, closed=True), color='#d5d9dd')
    for x in (-bw / 2 + 0.03, 0.0, bw / 2 - 0.03):
        for z in (zc - bd / 2 + 0.006, zf + 0.022):
            k.add('chrome', rod((x, y1 + 0.002, z), (x, y1 + 0.038, z), 0.0027, 7), color='#d5d9dd')
    r, ch_ = 0.03, 0.044
    nx = 4
    for j in range(2):
        for i in range(nx):
            if (i, j) == (2, 1):
                continue
            x = -bw / 2 + 0.056 + (bw - 0.112) * i / (nx - 1)
            _espresso_cup(k, (x + k.r(-0.003, 0.003), y1 + 0.0035, zc - bd * 0.2 + j * 0.08 + k.r(-0.003, 0.003)), r, ch_, band=col if (i + j) % 2 else None, up=False, yaw=k.r(0, 360))
    for x in (-bw / 2 + 0.03, bw / 2 - 0.03):
        for z in (zb + 0.03, zf + 0.02):
            k.add('rubber', cyl(0.016, 0.008, seg=16).move(x, 0.004, z), color=C.rubber)
            k.add('chrome', cyl(0.011, 0.026, seg=14, caps='none').move(x, 0.019, z), color='#c9ced3')
    hw.cable(k, [(0.08, 0.05, zb + 0.002), (0.085, 0.012, zb - 0.004), (0.13, 0.0045, zb - 0.006)], 0.0032)


def _cm_auto(k: Kit, w, h, d) -> None:
    """Bean-to-cup robot: black glass, one glowing screen, a hopper full of beans, a carafe of ambiguous milk."""
    col = k.accent('#c9ced2')
    hop = 0.085
    H = h - hop
    bw = w * 0.74
    bx = w / 2 - bw / 2 - 0.002
    blk = lin('#1a1c1f')
    n0, n1 = H * 0.17, H * 0.6
    nd = 0.13
    o = np.array(rrect(bw, d, 0.017, 5)) + np.array([bx, 0])
    k.add('gloss', loft(rings_of(o, ((0.004, 0.008), (0.0, 0.012), (0.0, n0))), caps=False, sharp=50)._like(uv=None), color=blk, uv='box')
    k.add('gloss', loft(rings_of(o, ((0.0, n1), (0.0, H - 0.01), (0.003, H - 0.003), (0.01, H))), caps=False, sharp=50)._like(uv=None), color=blk, uv='box')
    k.add('gloss', fan(rings_of(o, ((0.01, H),))[0], (0.6,)), color=blk, uv='box')
    k.add('gloss', column(np.array(_notched(bw, d, 0.017, 0.036, nd)) + np.array([bx, 0]), n1 - n0, y=n0, sharp=40), color=blk, uv='box')
    k.add('gloss', fan(rings_of(o, ((0.0, n0),))[0], (0.7, 0.4)), color=blk, uv='box')
    k.add('plastic', fan(rings_of(o, ((0.0, n1),))[0], (0.7, 0.4), up=False), color='#0d0e10', uv='box')
    k.add('metal', plane(bw - 0.07, n1 - n0, 3, 2), at=(bx, (n0 + n1) / 2, d / 2 - nd + 0.0012), color='#7d8388', cull=False, uv='box', grain='y')
    k.add('glow', box(bw * 0.6, 0.004, 0.006), at=(bx, n1 - 0.003, d / 2 - nd + 0.016), color=(5.5, 4.4, 3.0))
    # accent hoop round the bay
    fr = [(bx + x, (n0 + n1) / 2 + y, 0) for x, y in rrect(bw - 0.06, n1 - n0 + 0.002, 0.012, 4)]
    k.add('metal', sweep(rrect(0.006, 0.005, 0.0015, 1), fr, closed=True, up=(0, 0, 1)), at=(0, 0, d / 2 - 0.0005), color=col)
    # spout head, twin nozzles, cup
    zs = d / 2 - nd * 0.52
    k.add('gloss', box(0.07, 0.075, 0.06, 0.012, 3), at=(bx, n1 - 0.034, zs - 0.012), color='#26292d')
    k.add('metal', box(0.072, 0.008, 0.062, 0.003, 1), at=(bx, n1 - 0.05, zs - 0.012), color=col)
    for s in (-1, 1):
        k.add('chrome', cyl(0.0065, 0.018, 0.0085, seg=14, caps='bottom'), at=(bx + s * 0.013, n1 - 0.08, zs - 0.008), color='#d5d9dd')
    with k.frame(at=(bx, 0, 0)):
        k.add('metal', prism(rrect(bw - 0.06, nd - 0.004, 0.008, 3), 0.004, 0.0012, 1).rot(x=-90), at=(0, n0 + 0.002, d / 2 - nd / 2 - 0.002), color='#b9bec3')
        for i in range(9):
            k.add('plastic', prism(rrect(0.005, nd - 0.034, 0.0024, 2), 0.0004).rot(x=-90), at=(-(bw - 0.1) / 2 + (bw - 0.1) * i / 8, n0 + 0.0044, d / 2 - nd / 2 - 0.002), color='#0a0b0c', cull=False, crevice=0)
        _espresso_cup(k, (0.0, n0 + 0.0045, zs - 0.006), 0.034, 0.06, yaw=-35, full=True)
        for s in (-1, 1):  # two streams, mid-pour
            k.add('gloss', cyl(0.0014, n1 - 0.089 - n0 - 0.046, seg=6, caps='none'), at=(s * 0.013, (n1 - 0.089 + n0 + 0.046) / 2, zs - 0.008), color='#4a2a14')
        # screen
        sw, sh = bw - 0.05, H - n1 - 0.045
        sy = n1 + 0.02 + sh / 2
        zf = d / 2 + 0.0008
        k.add('gloss', prism(rrect(sw, sh, 0.008, 3), 0.003, 0.001, 1).drop('nz'), at=(0, sy, zf), color='#050607')
        z = zf + 0.0018
        text(k, 'YOUR COFFEE IS', sh * 0.1, (-sw / 2 + 0.014, sy + sh * 0.32, z), color=(1.5, 1.42, 1.3), slot='glow', align='l', maxw=sw * 0.6)
        text(k, 'IN ALIGNMENT', sh * 0.1, (-sw / 2 + 0.014, sy + sh * 0.13, z), color=(1.5, 1.42, 1.3), slot='glow', align='l', maxw=sw * 0.6)
        k.add('glow', prism(rrect(sw - 0.028, sh * 0.06, sh * 0.029, 3), 0.0002), at=(0, sy - sh * 0.1, z), color=(0.16, 0.16, 0.17), cull=False)
        k.add('glow', prism(rrect((sw - 0.028) * 0.68, sh * 0.06, sh * 0.029, 3), 0.0002), at=(-(sw - 0.028) * 0.16, sy - sh * 0.1, z + 0.0004), color=(1.9, 1.0, 0.35), cull=False)
        for i in range(4):  # drink tiles
            x = -sw / 2 + 0.014 + (sw - 0.028) * (i + 0.5) / 4
            k.add('glow', prism(rrect((sw - 0.028) / 4 - 0.006, sh * 0.26, 0.004, 2), 0.0002), at=(x, sy - sh * 0.32, z), color=(0.2, 0.17, 0.14) if i != 1 else (0.9, 0.46, 0.16), cull=False)
            for j in range(i + 1):
                k.add('glow', plane(0.012, 0.0024), at=(x, sy - sh * 0.38 + j * 0.0036, z + 0.0004), color=(1.4, 1.3, 1.15), cull=False)
        with k.frame(at=(sw / 2 - 0.028, sy + sh * 0.2, z)):
            k.add('glow', torus(sh * 0.12, 0.0013, 24, 4, 250).rot(x=90), color=(1.9, 1.0, 0.35), cull=False)
            text(k, '68%', sh * 0.075, (0, 0, 0), color=(1.5, 1.42, 1.3), slot='glow')
    # hopper: smoked dome over real beans
    hw_, hd = bw * 0.6, d * 0.52
    hx, hz = bx, -d * 0.12
    ho = np.array(rrect(hw_, hd, 0.03, 5)) + np.array([hx, -hz])
    k.add('gloss', loft(rings_of(ho, ((-0.012, H - 0.002), (-0.012, H + 0.006), (-0.004, H + 0.01))), caps=False, sharp=50)._like(uv=None), color='#26292d', uv='box')
    k.add('gloss', fan(rings_of(ho, ((0.004, H + 0.03),))[0], (0.5,)), color='#1c0f08', uv='box')
    bean = sphere(0.0082, 6, 4).scale(1.0, 0.62, 0.66)
    nb = 0
    gs: dict[int, list] = {}
    while nb < 90:
        x, z = k.r(-hw_ / 2 + 0.014, hw_ / 2 - 0.014), k.r(-hd / 2 + 0.014, hd / 2 - 0.014)
        gs.setdefault(nb % 3, []).append(bean.rot(k.r(-40, 40), k.r(0, 180), k.r(-40, 40)).move(hx + x, H + 0.031 + k.r(0, 0.006), hz + z)._like(uv=None))
        nb += 1
    for i, q in gs.items():
        k.add('leather', join(q), color=('#3a1d0e', '#4a2714', '#2c150a')[i], uv='box', crevice=0.6)
    k.add('clear', loft(rings_of(ho, ((0.0, H + 0.008), (0.0, H + 0.064), (0.004, H + 0.072))), caps=False, sharp=60)._like(uv=None), color=(0.05, 0.045, 0.04), cull=False)
    k.add('gloss', oslab(inset(ho, 0.001), 0.011, 0.004, scales=(0.6,)), at=(0, h - 0.0065, 0), color='#26292d', uv='box')
    # milk unit beside the machine: cooled carafe with a hose
    mw = w - bw - 0.012
    mx = -w / 2 + mw / 2 + 0.002
    mo = np.array(rrect(mw, 0.15, 0.02, 4)) + np.array([mx, -(d / 2 - 0.095)])
    zz = d / 2 - 0.095
    k.add('gloss', loft(rings_of(mo, ((0.003, 0.004), (0.0, 0.008), (0.0, 0.058), (0.003, 0.062))), caps=False, sharp=50)._like(uv=None), color=blk, uv='box')
    k.add('gloss', fan(rings_of(mo, ((0.003, 0.062),))[0], (0.6,)), color=blk, uv='box')
    mi = np.array(rrect(mw - 0.008, 0.138, 0.018, 4)) + np.array([mx, -zz])
    k.add('gloss', loft(rings_of(mi, ((0.004, 0.063), (0.004, 0.142))), caps=False, sharp=50)._like(uv=None), color='#f3efe4', uv='box')
    k.add('gloss', fan(rings_of(mi, ((0.004, 0.142),))[0], (0.5,)), color='#f7f3ea', uv='box')
    k.add('clear', loft(rings_of(mi, ((0.0, 0.063), (0.0, 0.2))), caps=False, sharp=50)._like(uv=None), color=(0.05, 0.055, 0.06), cull=False)
    k.add('gloss', oslab(mi, 0.014, 0.003, scales=(0.6,)), at=(0, 0.206, 0), color='#26292d', uv='box')
    text(k, 'OAT?', 0.013, (mx, 0.1, zz + 0.0692), color='#1d2024', bold=0.03, maxw=mw * 0.7)
    k.add('rubber', tube([(mx, 0.21, zz), (mx + 0.004, 0.246, zz), (mx + 0.03, 0.252, zz - 0.02), (bx - bw / 2 + 0.004, 0.232, zz - 0.03)], 0.0035, 8, smooth=5), color='#d9d7d0')
    # water tank behind it, half full
    to = np.array(rrect(mw, d - 0.2, 0.02, 4)) + np.array([mx, d / 2 - (d - 0.2) / 2 - 0.004])
    k.add('gloss', loft(rings_of(to, ((0.0, 0.006), (0.0, 0.03))), caps=False)._like(uv=None), color=blk, uv='box')
    k.add('clear', loft(rings_of(to, ((0.002, 0.03), (0.002, H - 0.02))), caps=False, sharp=50)._like(uv=None), color=(0.07, 0.085, 0.1), cull=False)
    k.add('clear', loft(rings_of(to, ((0.004, 0.032), (0.004, H * 0.55), (0.03, H * 0.55))), caps=False, sharp=50)._like(uv=None), color=(0.1, 0.17, 0.22), cull=False)
    k.add('clear', fan(rings_of(to, ((0.03, H * 0.55),))[0], (0.5,)), color=(0.1, 0.17, 0.22), cull=False)
    k.add('gloss', oslab(to, 0.012, 0.003, scales=(0.6,)), at=(0, H - 0.014, 0), color='#26292d', uv='box')
    for x in (bx - bw / 2 + 0.03, bx + bw / 2 - 0.03):
        for z in (-d / 2 + 0.03, d / 2 - 0.03):
            k.add('rubber', cyl(0.012, 0.01, seg=12).move(x, 0.005, z), color=C.rubber)


def _cm_belle(k: Kit, w, h, d) -> None:
    """Upright boiler of the grand cafés: brass, copper and enamel, two groups, the house mark for a finial."""
    col = k.accent('#6d1622', '#6d1622', '#6d1622')
    r = min(w * 0.235, d * 0.26)
    zc = -d * 0.06
    base = 0.045
    # foot: stepped base on ball feet with a drip grid
    bw = (w - 0.01) / 2
    k.add('brass', lathe([(bw - 0.006, 0.02), (bw, 0.024), (bw, 0.036), (bw - 0.006, 0.041), (bw - 0.014, base), (bw * 0.72, base), (bw * 0.4, base)], 48, sharp=40).scale(1, 1, d / w), color='#cfc3a8')
    for a in range(4):
        q = (45 + 90 * a) * DEG
        k.add('brass', sphere(0.013, 12, 8), at=((w / 2 - 0.05) * math.cos(q) * 1.2, 0.012, (d / 2 - 0.05) * math.sin(q) * 1.2), color=WHITE)
    k.add('plastic', prism(ellipse(w * 0.62, 0.1, 30), 0.0006).rot(x=-90), at=(0, base + 0.0005, d * 0.33), color='#0b0a09', cull=False, crevice=0)
    for i in range(9):
        x = -w * 0.27 + w * 0.54 * i / 8
        k.add('brass', box(0.004, 0.003, 0.094 * math.sqrt(max(0.05, 1 - (x / (w * 0.31)) ** 2)), 0.001, 1), at=(x, base + 0.002, d * 0.33), color=WHITE)
    # boiler: enamel drum between copper bands, dome
    H = h - 0.062
    y1, y2 = base, H - r * 0.62
    k.add('brass', lathe([(r * 1.18, y1), (r * 1.18, y1 + 0.008), (r * 1.08, y1 + 0.02), (r * 1.04, y1 + 0.026)], 40, sharp=40), at=(0, 0, zc), color=WHITE)
    k.add('gloss', lathe([(r, y1 + 0.02), (r, y2)], 40), at=(0, 0, zc), color=col, uv='box')
    for y, t_ in ((y1 + 0.055, 0.007), (y1 + (y2 - y1) * 0.62, 0.007), (y2 - 0.012, 0.012)):
        k.add('brass', lathe([(r, -t_), (r + 0.004, -t_ + 0.002), (r + 0.004, t_ - 0.002), (r, t_)], 40, sharp=30), at=(0, y, zc), color=WHITE)
        for i in range(16):
            a = TAU * (i + 0.5) / 16
            k.add('brass', sphere(0.0026, 6, 4, 0, 90).rot(x=90).move(0, 0, r + 0.0038).rot(y=math.degrees(a)), at=(0, y, zc), color='#e4d9c0', crevice=0)
    dome = [(r * 1.1, y2), (r * 1.12, y2 + 0.006), (r * 1.06, y2 + 0.014)] + [(r * math.cos(a) * 1.02, y2 + 0.014 + r * 0.56 * math.sin(a)) for a in np.linspace(0.12, 1.36, 8)] + [(r * 0.2, H + 0.0)]
    k.add('brass', lathe(dome, 40, sharp=50), at=(0, 0, zc), color=lin((0.72, 0.5, 0.36)))
    k.add('brass', lathe([(r * 0.26, H - 0.004), (r * 0.27, H + 0.002), (r * 0.14, H + 0.01), (r * 0.09, H + 0.02), (r * 0.16, H + 0.027), (0, H + 0.029)], 24, sharp=50), at=(0, 0, zc), color=WHITE)
    s = 0.03  # finial: one box inside another, seen in perspective
    k.add('brass', box(s, s, s, 0.002, 1), at=(0, H + 0.028 + s * 0.52, zc), rot=(0, 35, 0), color=WHITE)
    # enamel shield
    yp = y1 + (y2 - y1) * 0.36
    sh = lambda dz, a0, h0, h1: sheet(np.array([[((r + dz) * math.sin(a), yy, (r + dz) * math.cos(a)) for a in np.linspace(-a0, a0, 13)] for yy in (h0, h1)]), sharp=80)
    k.add('brass', sh(0.0022, 0.74, yp - 0.03, yp + 0.03), at=(0, 0, zc), color=WHITE, cull=False)
    k.add('gloss', sh(0.0032, 0.7, yp - 0.0265, yp + 0.0265), at=(0, 0, zc), color='#f1ead8', cull=False)
    text(k, 'IL PRESSURE', 0.013, (0, yp + 0.007, zc), color=col.shade(0.8), face='retro', bold=0.02, track=1.15, wrap=around(r + 0.0042), maxw=r * 1.2)
    text(k, 'EXPRESS DELIVERABLES', 0.006, (0, yp - 0.012, zc), color='#2a2018', face='retro', bold=0.01, track=1.1, wrap=around(r + 0.0042), maxw=r * 1.2)
    # gauge high on the drum
    with k.frame(at=(0, y1 + (y2 - y1) * 0.8, zc + r - 0.002)):
        _gauge(k, 0.026, 'CALM', 0.93)
    # two groups on swan necks, taps, wands
    yg = y1 + (y2 - y1) * 0.6
    for q in (-1, 1):
        a = q * 47
        with k.frame(at=(0, yg, zc), rot=(0, a, 0)):
            k.add('brass', lathe([(0.03, 0.0), (0.03, 0.007), (0.018, 0.012)], 22, sharp=45).rot(x=90), at=(0, 0, r - 0.001), color=WHITE)
            k.add('brass', tube(catmull([(0, 0, r), (0, 0.008, r + 0.022), (0, 0.002, r + 0.044)], 4), 0.0125, 14, smooth=0), color=WHITE)
            k.add('brass', lathe([(0.026, -0.03), (0.032, -0.03), (0.034, -0.026), (0.034, -0.014), (0.027, -0.004), (0.021, 0.01), (0.014, 0.016), (0, 0.018)], 26, sharp=50), at=(0, 0, r + 0.05), color=WHITE)
            with k.frame(at=(0, -0.031, r + 0.05), rot=(0, -a * 0.55, 0)):
                _portafilter(k, L=min(0.08, d / 2 - (zc + (r + 0.05) * math.cos(a * DEG)) - 0.056))
            k.add('brass', tube([(0, 0.012, r + 0.05), (0, 0.034, r + 0.052), (0, 0.06, r + 0.066)], 0.0035, 8, smooth=4), color=WHITE)
            k.add('gloss', sphere(0.0095, 14, 9), at=(0, 0.066, r + 0.069), color='#161514')
        a = q * 96
        with k.frame(at=(0, yg + 0.03, zc), rot=(0, a, 0)):
            k.add('brass', cyl(0.0085, 0.028, seg=14, axis='z'), at=(0, 0, r + 0.012), color=WHITE)
            k.add('gloss', lathe([(0, 0), (0.012, 0.002), (0.0145, 0.008), (0.012, 0.016), (0, 0.018)], 16, sharp=60).rot(x=90), at=(0, 0, r + 0.027), color='#161514')
            k.add('brass', tube([(0, -0.004, r + 0.014), (0, -0.05, r + 0.02), (0, -0.12, r + 0.012)], 0.0035, 8, smooth=5), color=WHITE)
    _espresso_cup(k, (w * 0.2, base + 0.0042, d * 0.31), 0.024, 0.038, band=col, yaw=-60, full=True)
    k.add('gloss', lathe([(0, 0.0), (0.02, 0.0), (0.038, 0.005), (0.036, 0.0055), (0.02, 0.0025), (0, 0.002)], 22, sharp=60), at=(w * 0.2, base + 0.0036, d * 0.31), color='#f3efe6')


def _carafe(k: Kit, at, r, h, level, handle: Col, yaw=0.0) -> None:
    """Glass jug for the warmer: coffee inside, steel band, moulded handle."""
    with k.frame(at=at, rot=(0, yaw, 0)):
        pr = [(0, 0.0), (r * 0.86, 0.0), (r * 0.97, h * 0.06), (r, h * 0.2), (r * 0.98, h * 0.42), (r * 0.72, h * 0.74), (r * 0.6, h * 0.82), (r * 0.62, h * 0.97)]
        lv = h * level
        ins = [(q * 0.965 if q else 0, min(y + 0.002, lv)) for q, y in pr if y < lv]
        rr = float(np.interp(lv, [y for _, y in pr[1:]], [q for q, _ in pr[1:]])) * 0.965
        k.add('gloss', lathe(ins + [(rr, lv), (0, lv)], 24, sharp=50), color='#1e0d06')
        k.add('clear', lathe(pr[1:], 26, sharp=70), color=(0.05, 0.05, 0.052), cull=False)
        k.add('metal', lathe([(r * 0.635, h * 0.8), (r * 0.655, h * 0.8), (r * 0.655, h * 0.86), (r * 0.635, h * 0.86)], 24, sharp=30), color='#c9ced3')
        k.add('plastic', lathe([(r * 0.64, h * 0.95), (r * 0.67, h * 0.96), (r * 0.66, h), (r * 0.3, h * 1.02), (0, h * 1.02)], 22, sharp=50), color=handle)
        k.add('plastic', sweep(rrect(0.02, 0.011, 0.004, 2), catmull([(0, h * 0.85, r * 0.62), (0, h * 0.93, r * 1.15), (0, h * 0.72, r * 1.6), (0, h * 0.3, r * 1.58), (0, h * 0.18, r * 1.34)], 5), up=(0, 1, 0)), color=handle)


def _cm_filter(k: Kit, w, h, d) -> None:
    """Canteen filter brewer, circa 1974: two warmers, two pots, one of them a warning."""
    col = k.accent('#d5641c', '#d5641c', '#d5641c', '#d5641c')
    bd = d * 0.36
    zb = -d / 2 + bd / 2 + 0.004
    y0 = 0.055
    # base with lower warmer, back column, brew head
    k.add('metal', box(w, y0, d - 0.004, 0.008, 3), at=(0, y0 / 2 + 0.004, 0), color='#d0d4d7')
    k.add('metal', box(w - 0.006, h - y0 - 0.012, bd - 0.002, 0.006, 3).subdivide(1), at=(0, y0 + (h - y0) / 2 - 0.004, zb + 0.001), color='#d0d4d7')
    hy0 = h * 0.76
    k.add('metal', box(w, h - hy0, d * 0.78, 0.008, 3), at=(0, (h + hy0) / 2, -d / 2 + d * 0.39 + 0.004), color='#d0d4d7')
    zf = -d / 2 + d * 0.78 + 0.004
    k.add('gloss', prism(rrect(w - 0.014, h - hy0 - 0.014, 0.006, 3), 0.003, 0.001, 1).drop('nz'), at=(0, (h + hy0) / 2, zf + 0.0012), color=col, uv='box')
    text(k, 'FRESH', 0.026, (-w / 2 + 0.024, h - 0.032, zf + 0.0028), color='#f3ead3', face='retro', align='l', bold=0.03)
    text(k, '(MONDAY)', 0.012, (-w / 2 + 0.025, h - 0.058, zf + 0.0028), color='#f3ead3', face='retro', align='l', bold=0.012)
    for i, (lab, on) in enumerate((('BREW', True), ('WARM', True), ('CARE', False))):
        x = w / 2 - 0.028 - (2 - i) * 0.034
        k.add('plastic', prism(rrect(0.022, 0.032, 0.003, 2), 0.004, 0.0012, 1), at=(x, h - 0.036, zf + 0.0036), color='#1b1c1e')
        k.add('glow' if on else 'gloss', prism(rrect(0.015, 0.024, 0.002, 1), 0.004, 0.001, 1), at=(x, h - 0.036, zf + 0.0058), rot=(8 if on else -8, 0, 0), color=(2.4, 0.55, 0.12) if on else '#5a2a1c', cull=False)
        text(k, lab, 0.0052, (x, h - 0.061, zf + 0.0028), color='#f3ead3', bold=0.0)
    # filter basket slides under the head
    zc = zf - d * 0.24
    x0 = -w * 0.14
    k.add('gloss', lathe([(0.012, -0.046), (0.03, -0.042), (0.056, -0.012), (0.062, 0.0), (0.064, 0.002)], 24, sharp=50), at=(x0, hy0 - 0.001, zc), color='#2a1a12')
    k.add('plastic', sweep(rrect(0.022, 0.013, 0.004, 2), [(x0, hy0 - 0.012, zc + 0.055), (x0, hy0 - 0.014, zc + 0.085), (x0, hy0 - 0.02, zc + 0.108)], up=(0, 1, 0)), color='#1b1c1e')
    # warmers: enamel plates with a glowing ring under the lower pot
    for (x, y, z) in ((x0, y0 + 0.004, zc),):
        k.add('metal', lathe([(0.07, 0.0), (0.07, 0.004), (0.066, 0.006), (0.0, 0.006)], 30, sharp=40), at=(x, y, z), color='#3a3d41')
        _carafe(k, (x, y + 0.006, z), min(0.066, w * 0.19), min(0.15, hy0 - y0 - 0.068), 0.5, '#3a2014', yaw=22)
    # second pot parked on the side plate
    xs = w / 2 - 0.074
    k.add('metal', lathe([(0.06, 0.0), (0.06, 0.004), (0.056, 0.006), (0.0, 0.006)], 28, sharp=40), at=(xs, y0 + 0.004, zc + 0.045), color='#3a3d41')
    _carafe(k, (xs, y0 + 0.01, zc + 0.045), 0.05, 0.12, 0.3, col, yaw=-14)
    # label plates
    text(k, 'REGULAR', 0.0095, (x0, 0.03, d / 2 - 0.0018), color='#3a2014', face='retro', bold=0.016)
    text(k, 'REGRET', 0.0095, (xs, 0.03, d / 2 - 0.0018), color=col.shade(0.8), face='retro', bold=0.016)
    # louvres and scale marks on the back, stack of paper filters on top is below the rim
    for s in (-1, 1):
        with k.frame(at=(s * w / 2, h * 0.5, zb), rot=(0, 90 * s, 0)):
            for i in range(6):
                k.add('plastic', prism(rrect(bd * 0.6, 0.004, 0.0019, 2), 0.0004).drop('nz'), at=(0, -0.03 + i * 0.012, 0.0002), color='#0a0b0c', cull=False, crevice=0, uv='box')
    for x in (-w / 2 + 0.03, w / 2 - 0.03):
        for z in (-d / 2 + 0.03, d / 2 - 0.03):
            k.add('rubber', cyl(0.013, 0.006, seg=12).move(x, 0.003, z), color=C.rubber)


@kind('coffeeMachine', budget=16500)
def coffee_machine(k: Kit) -> None:
    """0 one-group espresso machine, gauges, cups on the rail (`color` = cheeks): 101, 102, 109 · 1 bean-to-cup robot with a glowing
    screen (`color` = trim): 106, 108, 110 · 2 belle-époque boiler in brass and enamel (`color` = enamel): 109, 110, 102 ·
    3 1970s canteen filter brewer (`color` = panel): 103, 104, 105, 107."""
    k.gap = 0.03
    fn = (_cm_lever, _cm_auto, _cm_belle, _cm_filter)[k.v % 4]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)
