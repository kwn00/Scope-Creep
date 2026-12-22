"""What hangs on walls, windows and ceilings, and what stands between floors.

    wallClock pictureFrame banner wallSconce pendantLamp exitSign ventGrille blinds curtain column railing

Every kind has the table of its variants, and the floors of docs/ART_BIBLE.md they were drawn for, in its docstring.
Variants wrap. Printed things (dials, art, banners) are cut geometry, not textures: sharp at any distance.
"""
from __future__ import annotations

import math
import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

from kit import *

from ._lettering import text_round

BLACKENED = '#2b2d30'       # blackened steel, darkest metal paint
BRONZE = (0.30, 0.22, 0.15)  # × brass slot = dark bronze
AGED = (0.62, 0.60, 0.55)    # × brass slot = old brass
ENAMEL = '#f4efe2'
INK = '#1d2024'
WARM = np.array([1.0, 0.80, 0.56])     # 2700 K, linear
NEUTRAL = np.array([1.0, 0.92, 0.80])  # 3500 K


# ═════════════════════════════ lettering and flat artwork ═════════════════════════════

_FACES = {'sans': 'Inter.woff2', 'mono': 'DejaVuSansMono.woff2', 'retro': None}
_type_cache: dict[tuple, tuple[Geo, float]] = {}


def _outlines(body: str, face: str, bold: float, track: float, res: int) -> list[np.ndarray]:
    """Closed outlines of a line of type as the font draws them (direction kept, strokes may overlap)."""
    cu = bpy.data.curves.new('type', 'FONT')
    cu.body, cu.resolution_u, cu.space_character, cu.fill_mode = body, res, track, 'NONE'
    if _FACES[face]:
        cu.font = bpy.data.fonts.load(os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles', 'fonts', _FACES[face]), check_existing=True)
    ob = bpy.data.objects.new('type', cu)
    bpy.context.scene.collection.objects.link(ob)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    v = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', v)
    e = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get('vertices', e)
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob)
    bpy.data.curves.remove(cu)
    v = v.reshape(-1, 3)[:, :2].astype(float)
    # vertices run along each outline; an outline ends where the next index is not joined to the last one
    joined = {(min(a, b), max(a, b)) for a, b in e.reshape(-1, 2).tolist()}
    out, o = [], 0
    for i in range(len(v)):
        if i + 1 == len(v) or (i, i + 1) not in joined:
            if i + 1 - o > 2:
                out.append(v[o:i + 1])
            o = i + 1
    if bold and out:         # heavier weight: every outline moves to its own outer side (counters shrink)
        area = lambda p: ((p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1]).sum()) / 2
        sg = 1.0 if sum(area(p) for p in out) > 0 else -1.0
        for i, p in enumerate(out):
            keep = np.linalg.norm(np.roll(p, -1, 0) - p, axis=1) > 1e-6
            p = p[keep]
            d = np.roll(p, -1, 0) - p
            d /= np.linalg.norm(d, axis=1, keepdims=True)
            n = np.stack([d[:, 1], -d[:, 0]], 1) * sg
            m = n + np.roll(n, 1, 0)
            m *= 2 / np.maximum((m * m).sum(1, keepdims=True), 1.1)
            out[i] = p + m * bold
    return out


def _winding(P: np.ndarray, loops) -> np.ndarray:
    """Winding number of points: overlapping strokes of a glyph add up instead of cancelling out."""
    w = np.zeros(len(P), int)
    x, y = P[:, :1], P[:, 1:2]
    for lp in loops:
        a = np.asarray(lp, float)
        b = np.roll(a, -1, 0)
        up, dn = (a[:, 1] <= y) & (b[:, 1] > y), (a[:, 1] > y) & (b[:, 1] <= y)
        side = (b[:, 0] - a[:, 0]) * (y - a[:, 1]) - (x - a[:, 0]) * (b[:, 1] - a[:, 1])
        w += (up & (side > 0)).sum(1) - (dn & (side < 0)).sum(1)
    return w


def set_type(s: str, face='sans', bold=0.02, track=1.05, res=2) -> tuple[Geo, float]:
    """(flat letters facing +Z with cap height 1, left edge x = 0, baseline y = 0; width)."""
    key = (s, face, bold, track, res)
    if key not in _type_cache:
        cap = np.ptp(np.concatenate(_outlines('H', face, bold, 1.0, 1))[:, 1])
        lp = _outlines(s, face, bold, track, res)
        V: list = []
        E: list = []
        for q in lp:
            o, n = len(V), len(q)
            V.extend(q.tolist())
            E.extend((o + i, o + (i + 1) % n) for i in range(n))
        vs, _, fs, *_ = delaunay_2d_cdt([Vector(p) for p in V], E, [], 0, 1e-7, False)
        P = np.array([(q.x, q.y) for q in vs])
        T = np.array([f for f in fs if len(f) == 3], int)
        T = T[_winding(P[T].mean(1), lp) != 0]
        p = P[T]
        area = (p[:, 1, 0] - p[:, 0, 0]) * (p[:, 2, 1] - p[:, 0, 1]) - (p[:, 1, 1] - p[:, 0, 1]) * (p[:, 2, 0] - p[:, 0, 0])
        T = T[np.abs(area) > 1e-10]
        area = area[np.abs(area) > 1e-10]
        T[area < 0] = T[area < 0][:, ::-1]
        g = Geo(np.column_stack([P, np.zeros(len(P))]), lt=np.full(len(T), 3), lv=T.ravel(), sharp=30)
        g = g.keep_faces(np.ones(len(T), bool))
        lo, hi = g.bounds()
        _type_cache[key] = (g.move(-lo[0]).scale(1 / cap), float((hi[0] - lo[0]) / cap))
    return _type_cache[key]


def write(k: Kit, s: str, h: float, at=(0, 0, 0), rot=(0, 0, 0), color: Col = INK, *, slot='paint', face='sans', bold=0.02, track=1.05, align='c',
          maxw=0.0, lift=0.0005, res=None, bend=None) -> float:
    """Print a line on the XY plane facing +Z, centred on its cap height. Returns the width."""
    g, w = set_type(s, face, bold, track, res or (3 if h >= 0.03 else 2 if h >= 0.012 else 1))
    sc = h if not maxw or w * h <= maxw else maxw / w
    g = g.scale(sc, sc, 1).move({'c': -w * sc / 2, 'l': 0.0, 'r': -w * sc}[align], -sc / 2, lift)
    if bend is not None:
        g = g.deform(bend)
    k.add(slot, g, at, rot, color, uv='box', cull=False, crevice=0)
    return w * sc


def type_loops(s: str, h: float, cx=0.0, cy=0.0, *, face='sans', bold=0.02, track=1.05, maxw=0.0, res=4, align='c', turn=0.0) -> list[np.ndarray]:
    """Closed outlines of a line of type (for cut_print): cap height h, centred on (cx, cy)."""
    g, w = set_type(s, face, bold, track, res)
    sc = h if not maxw or w * h <= maxw else maxw / w
    nxt = np.arange(len(g.lv)) + 1
    nxt[g.ls + g.lt - 1] = g.ls
    e = {(a, b) for a, b in zip(g.lv.tolist(), g.lv[nxt].tolist())}
    step = {a: b for a, b in e if (b, a) not in e}
    out = []
    while step:
        a, b = step.popitem()
        lp = [a]
        while b != a and b in step:
            lp.append(b)
            b = step.pop(b)
        if len(lp) > 2:
            p = g.v[lp][:, :2] * sc + (cx - {'c': w * sc / 2, 'l': 0.0, 'r': w * sc}[align], cy - sc / 2)
            if turn:
                c, d = math.cos(turn * DEG), math.sin(turn * DEG)
                p = (p - (cx, cy)) @ np.array([[c, d], [-d, c]]) + (cx, cy)
            out.append(p)
    return out


def _inside(P: np.ndarray, loops) -> np.ndarray:
    """Even-odd test of points against closed outlines."""
    odd = np.zeros(len(P), bool)
    x, y = P[:, :1], P[:, 1:2]
    for lp in loops:
        a = np.asarray(lp, float)
        b = np.roll(a, -1, 0)
        with np.errstate(divide='ignore', invalid='ignore'):
            hit = ((a[:, 1] > y) != (b[:, 1] > y)) & (x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / (b[:, 1] - a[:, 1]) + a[:, 0])
        odd ^= hit.sum(1) % 2 == 1
    return odd


class Print:
    """A sheet w × h centred on the origin, cut along flat shapes (painter's order) so that every colour is its own
    geometry: no texture, no stacked sheets, and the cloth can fold through the design."""

    def __init__(self, w: float, h: float, ground: Col = '#efe6d2', outline=None):
        self.w, self.h = w, h
        self.border = np.asarray(outline if outline is not None else rrect(w, h), float)
        self.shapes: list[tuple[list[np.ndarray], int]] = []
        self.colors: list[Col] = [ground]

    def _label(self, color: Col) -> int:
        self.colors.append(color)
        return len(self.colors) - 1

    def add(self, shape, color: Col) -> 'Print':
        """shape = outline [(x, y) …] or list of outlines (even-odd)."""
        loops = [np.asarray(q, float) for q in shape] if len(shape) and np.ndim(shape[0]) == 2 else [np.asarray(shape, float)]
        self.shapes.append((loops, self._label(color)))
        return self

    # — shorthand shapes —
    def rect(self, x0, y0, x1, y1, color: Col, r=0.0) -> 'Print':
        return self.add(np.asarray(rrect(abs(x1 - x0), abs(y1 - y0), r, 5)) + ((x0 + x1) / 2, (y0 + y1) / 2), color)

    def disc(self, x, y, r, color: Col, a0=0.0, a1=360.0, n=0) -> 'Print':
        n = n or max(10, min(56, int(18 + r * 60)))
        if a1 - a0 > 359:
            return self.add([(x + r * math.cos(TAU * i / n), y + r * math.sin(TAU * i / n)) for i in range(n)], color)
        return self.add([(x, y)] + arc_pts(x, y, r, a0, a1, max(4, int(n * (a1 - a0) / 360))), color)

    def band(self, x, y, r0, r1, a0, a1, color: Col) -> 'Print':
        n = max(6, int((18 + r1 * 60) * (a1 - a0) / 360))
        return self.add(arc_pts(x, y, r1, a0, a1, n) + arc_pts(x, y, r0, a1, a0, n), color)

    def line(self, pts, t: float, color: Col, smooth=0) -> 'Print':
        """Ribbon of width t (or t(f), f = 0‥1 along it) through the points."""
        p = np.asarray(pts, float)
        if smooth:
            p = catmull(np.column_stack([p, np.zeros(len(p))]), smooth)[:, :2]
        d = np.gradient(p, axis=0)
        d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
        n = np.stack([-d[:, 1], d[:, 0]], 1)
        f = np.linspace(0, 1, len(p))
        w = np.array([t(q) for q in f])[:, None] / 2 if callable(t) else t / 2
        return self.add(np.concatenate([p + n * w, (p - n * w)[::-1]]), color)

    def text(self, s, h, cx=0.0, cy=0.0, color: Col = INK, **kw) -> 'Print':
        return self.add(type_loops(s, h, cx, cy, **kw), color)

    def cut(self, spacing=0.0, grid=None) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Points, triangles, colour index per triangle. `grid` = (xs, ys): lines the cloth needs vertices along."""
        V: list = []
        E: list = []

        def loop(p):
            o, n = len(V), len(p)
            V.extend(np.asarray(p, float).tolist())
            E.extend((o + i, o + (i + 1) % n) for i in range(n))
        lo, hi = self.border.min(0), self.border.max(0)
        clip = lambda q: np.clip(q, lo, hi)
        loop(self.border)
        for loops, _ in self.shapes:
            for q in loops:
                loop(clip(q))
        if spacing and grid is None:
            grid = (np.linspace(lo[0], hi[0], max(2, round((hi[0] - lo[0]) / spacing) + 1)), np.linspace(lo[1], hi[1], max(2, round((hi[1] - lo[1]) / spacing) + 1)))
        if grid is not None:
            gx, gy = np.meshgrid(*grid)
            G = np.stack([gx.ravel(), gy.ravel()], 1)
            G = G[_inside(np.clip(G, lo + 1e-6, hi - 1e-6), [self.border])]
            A, B = np.array([V[a] for a, _ in E]), np.array([V[b] for _, b in E])
            sp = min(np.diff(grid[0]).min(), np.diff(grid[1]).min())
            keep = np.ones(len(G), bool)
            for i in range(0, len(G), 256):  # no slivers next to the outlines
                q = G[i:i + 256, None]
                d = B - A
                t = np.clip(((q - A) * d).sum(2) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
                m = np.sqrt((((A + d * t[..., None]) - q) ** 2).sum(2)).min(1)
                keep[i:i + 256] = (m > sp * 0.22) | (m < 1e-6)
            V.extend(G[keep].tolist())
        vs, _, fs, *_ = delaunay_2d_cdt([Vector(p) for p in V], E, [], 0, 1e-6, False)
        P = np.array([(q.x, q.y) for q in vs])
        T = np.array([f for f in fs if len(f) == 3], int)
        a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
        area = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
        T[area < 0] = T[area < 0][:, ::-1]
        cen = (a + b + c) / 3
        ok = _inside(cen, [self.border]) & (np.abs(area) > 1e-10)
        T, cen = T[ok], cen[ok]
        lab = np.zeros(len(T), int)
        for loops, l in self.shapes:
            lab[_inside(cen, loops)] = l
        return P, T, lab

    @staticmethod
    def _pin(n: np.ndarray, T: np.ndarray, lab: np.ndarray) -> np.ndarray:
        """Keep the outlines through the engine's levels of detail. To the simplifier a print is a flat sheet: it slides the
        two vertices of a colour edge along it at no cost, and lettering melts at five metres. A point shared by three
        vertices it leaves alone, so every outline point gets a third one: same place, a normal 0.4 degrees off."""
        n = n.copy()
        at: dict[int, dict[int, list[int]]] = {}
        for t, (tri, l) in enumerate(zip(T.tolist(), lab.tolist())):
            for c in range(3):
                at.setdefault(tri[c], {}).setdefault(l, []).append(3 * t + c)
        for by in at.values():
            if len(by) == 2:
                side = max(by.values(), key=len)
                if len(side) > 1:
                    n[side[0]] += (0.007, 0.004, 0)
        return n

    def draw(self, k: Kit, slot='rubber', at=(0, 0, 0), rot=(0, 0, 0), *, fold=None, back=0.0, spacing=0.0, grid=None, vcol=None, lift=0.0004, soft=True, crevice=0.0) -> None:
        """Add the sheet. fold(P (n,3)) → bent positions; `back` = thickness of a second, mirrored sheet behind it."""
        P, T, lab = self.cut(spacing, grid)
        V = np.column_stack([P, np.full(len(P), lift)])
        g = Geo(V, lt=np.full(len(T), 3), lv=T.ravel(), sharp=80, soft=soft)
        g.uv = P[T.ravel()] if slot not in ('rubber', 'paint', 'plastic', 'gloss') else None
        if fold is not None:
            g = g._like(np.asarray(fold(V.copy()), float))
        n = self._pin(g.corner_normals(), T, lab)
        sheets = [g._like(nrm=n)]
        if back:
            vn = np.zeros_like(g.v)
            np.add.at(vn, g.lv, n)
            vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-9)
            sheets.append(g._like(g.v - vn * back, nrm=n).flip())
        for sh in sheets:
            for i in np.unique(lab):
                k.add(slot, sh.keep_faces(lab == i), at, rot, self.colors[i], uv='keep' if g.uv is not None else 'box', cull=False, crevice=crevice, uvo=(0, 0), vcol=vcol)


# ═════════════════════════════ light and hardware ═════════════════════════════

def bulge(p, lo=0.50, hi=1.12, at=0.45, width=0.36):
    """Brightness of a lit opal shape along its height (template space): hottest at `at`, dimmer and warmer to the ends."""
    f = (p[:, 1] - p[:, 1].min()) / max(1e-6, np.ptp(p[:, 1]))
    g = lo + (hi - lo) * np.exp(-((f - at) / width) ** 2)
    return np.stack([g, g ** 1.12, g ** 1.35], 1)


#: Film over lit opal. `clear` gets denser towards the outline (fresnel) and is lit by the room, not by the lamp: with a warm
#: grey tint it takes the glare off the rim, and a glowing ball keeps its roundness instead of burning out to a disc.
OPAL_FILM = (0.125, 0.098, 0.070)


def opal(k: Kit, profile, at=(0, 0, 0), look=2.3, tint=WARM, seg=28, hot=0.45, film=True, rot=(0, 0, 0)) -> None:
    """Lit opal glass of revolution (profile bottom → top) under its outer skin of clear glass."""
    k.add('glow', lathe(profile, seg, sharp=80), at, rot, tuple(np.asarray(tint) * look * (0.84 if film else 1.0)), vcol=lambda p, n: bulge(p, 0.42, at=hot), cull=False)
    if film:
        c = np.mean([y for _, y in profile])
        k.add('clear', lathe([(r * 1.012 + 0.0006 if r > 0 else 0, c + (y - c) * 1.012) for r, y in profile], seg, sharp=80), at, rot, OPAL_FILM, cull=False, crevice=0)


def ball(r: float, n=12, a0=-90.0, a1=90.0) -> list[tuple[float, float]]:
    return [(max(0.0, r * math.cos(a * DEG)) if abs(abs(a) - 90) > 1e-6 else 0.0, r * math.sin(a * DEG)) for a in np.linspace(a0, a1, n + 1)]


def bulb(k: Kit, r=0.03, at=(0, 0, 0), rot=(0, 0, 0), look=9.0, tint=WARM, cap='#1b1c1e', neck=0.035) -> None:
    """Opal lamp hanging down from its holder; the origin is the centre of the glass."""
    with k.frame(at=at, rot=rot):
        pr = ball(r, 7, -90, 40) + [(r * 0.62, r * 0.98), (r * 0.46, r * 1.25)]
        k.add('glow', lathe(pr, 14, sharp=80), color=tuple(np.asarray(tint) * look), cull=False)
        k.add('gloss', cyl(r * 0.6, neck, r * 0.72, 14, bevel=0.002, bseg=1), at=(0, r * 1.2 + neck / 2, 0), color=cap)


def canopy(k: Kit, r=0.055, h=0.026, slot='paint', color: Col = BLACKENED, grip=True) -> None:
    """Ceiling rose hanging from the origin (y = 0 is the ceiling)."""
    k.add(slot, lathe([(0, -h), (r * 0.22, -h), (r * 0.72, -h * 0.90), (r * 0.94, -h * 0.60), (r, -h * 0.28), (r, 0), (0, -0.0006)], 30, sharp=28), color=color)      # closed above: lamps hang from open trusses too
    if grip:
        k.add(slot, lathe([(0, -h - 0.016), (0.0045, -h - 0.016), (0.0078, -h - 0.008), (0.0078, -h + 0.001)], 12, sharp=40), color=color)


def flex(k: Kit, pts, r=0.0032, color: Col = '#1b1c1e', slot='fabric', smooth=6, seg=7) -> None:
    k.add(slot, tube(pts, r, seg, smooth=smooth, caps=None), color=color, cull=False, crevice=0.3)


def wire(k: Kit, a, b, r=0.0009, color: Col = '#9aa0a6') -> None:
    k.add('metal', rod(a, b, r, 5), color=color, cull=False, crevice=0)


def inner_light(look=1.3, tint=WARM, floor=0.26):
    """Lit white inside of a metal shade: falls off from the lamp to the rim. Use as vcol with color=(1,1,1)."""
    def f(p, _n):
        y = (p[:, 1] - p[:, 1].min()) / max(1e-6, np.ptp(p[:, 1]))
        g = floor + (1 - floor) * np.clip(y * 1.25, 0, 1) ** 1.1
        return np.stack([g, g ** 1.08, g ** 1.25], 1) * np.asarray(tint)[None] * look
    return f


def link_chain(k: Kit, a, b, pitch=0.026, r=0.0019, slot='metal', color: Col = '#8f959b') -> None:
    """Welded chain hanging straight between two points."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    n = max(1, round(np.linalg.norm(b - a) / pitch))
    d = (b - a) / n
    lk = tube([(x, y, 0) for x, y in rrect(pitch * 0.66, pitch * 1.26, pitch * 0.32, 1)], r, 5, smooth=0, closed=True)
    k.add(slot, join([lk.rot(y=90 * (i % 2)).align(d, a + d * (i + 0.5)) for i in range(n)]), color=color, cull=False, crevice=0.4)


# ═════════════════════════════ wall clock ═════════════════════════════

ROMAN = ('XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI')


def _dial_ring(k: Kit, z: float, R: float, r0: float, r1: float, n: int, w: float, color: Col, skip=0, slot='paint') -> None:
    """n flat strokes between the radii r0 and r1 (every `skip`-th left out for the hour marks)."""
    V, F = [], []
    for i in range(n):
        if skip and i % skip == 0:
            continue
        a = TAU * i / n
        s, c = math.sin(a), math.cos(a)
        o = len(V)
        for r, x in ((r0, -w / 2), (r0, w / 2), (r1, w / 2), (r1, -w / 2)):
            V.append((s * r * R + c * x, c * r * R - s * x, z))
        F.append((o, o + 1, o + 2, o + 3))
    g = Geo(V, F, sharp=30)
    k.add(slot, g if g.face_normals()[0][0][2] > 0 else g.flip(), color=color, uv='box', cull=False, crevice=0)


@kind('wallClock', budget=5500, hangs=True)
def wall_clock(k: Kit) -> None:
    """The hands are drawn by the game (contract: dial plane at −d/2 + 0.45·depth, 12 mm of free space in front of it,
    dark hands reaching 0.8 R; variants 1, 4 have navy hands, the others black ones with a red second hand).

    0 office: thin black bowl, numerals and minute track    101 open plan, 107, generic
    1 mid-century: white bowl, slim batons, brass bezel     101 reception, 102, 109
    2 turned walnut, applied brass batons, linen dial       101 CEO, 109 boardroom, 105
    3 workshop: spun aluminium, heavy blocks, shift ring    103, 104, 107
    4 enamel kitchen clock in `color` with a chrome rim     108, 102 coffee corner, 103
    5 ship's clock: brass, bolted flange, Roman numerals    105 archive, 106 vault, 110 reception
    `color` tints the case of 0, 1, 3 and 4."""
    v = k.v % 6
    R, D = min(k.w, k.h) / 2, min(k.d, 0.06)
    zb = -k.d / 2
    zf = zb + D * 0.45                       # the hands start 2 mm in front of this plane
    zg = zf + 0.0135                         # glass at the rim
    zt = zb + D
    k.gap = 0.03
    s = R / 0.18                             # sizes are drawn for a 36 cm clock
    q = min(1.25, max(0.8, s ** 0.5))        # hardware grows slower than the clock
    seg = 56 if R < 0.24 else 72
    case = k.accent('#1b1d20', '#efece4', '#4a3426', '#c3c8cd', '#2f8f88', '#c9a55c')
    turn = lambda pr, sharp=30, sg=seg: lathe(pr, sg, sharp=sharp).rot(x=90)
    dial = {0: '#f3f0e8', 1: '#efe9dc', 2: '#e6dcc6', 3: '#eceff0', 4: '#f6f1e4', 5: '#ece2c8'}[v]
    dr = {0: 0.915, 1: 0.93, 2: 0.86, 3: 0.875, 4: 0.90, 5: 0.845}[v]      # visible dial radius / R

    # dial: a shallow pressed plate; a painted shade at the rim sells the depth of the case
    def shade(p, _n):
        r = np.hypot(p[:, 0], p[:, 1]) / (dr * R)
        up = np.clip(p[:, 1] / (dr * R), 0, 1)
        return 1 - 0.22 * np.clip((r - 0.80) / 0.2, 0, 1) ** 1.6 * (0.55 + 0.75 * up)
    k.add('rubber', turn([(dr * R + 0.002, zf + 0.0012), (R * (0.86 if dr > 0.87 else 0.82), zf + 0.0002), (R * 0.72, zf), (R * 0.45, zf), (0, zf)], 80), color=dial, vcol=shade, cull=False, crevice=0)
    mz = zf + 0.0006
    if v == 0:
        k.add('paint', turn([(R * 0.86, zb), (R * 0.965, zb + 0.002), (R * 0.985, zb + D * 0.25), (R, zt - 0.006), (R * 0.998, zt - 0.0015), (R * 0.985, zt), (R * 0.965, zt - 0.0008), (R * 0.945, zt - 0.006), (dr * R, zf + 0.001)]), color=case)
        _dial_ring(k, mz, R, 0.845, 0.885, 60, 0.0016 * s, INK, 5)
        _dial_ring(k, mz, R, 0.805, 0.885, 12, 0.0058 * s, INK)
        for i in range(12):
            a = TAU * i / 12
            write(k, str(i or 12), 0.024 * s, at=(math.sin(a) * R * 0.665, math.cos(a) * R * 0.665, zf), color=INK, bold=0.035, track=0.94, res=3)
        write(k, 'PARALLAX', 0.0052 * s, at=(0, R * 0.30, zf), color='#6a6f75', track=1.25, res=2)
        write(k, 'approximately', 0.0040 * s, at=(0, -R * 0.33, zf), color='#8c2f28', bold=0.0, res=2)
    elif v == 1:
        k.add('paint', turn([(R * 0.70, zb), (R * 0.80, zb + 0.002), (R * 0.93, zb + D * 0.32), (R * 0.985, zt - 0.010), (R * 0.99, zt - 0.0055)]), color=case)
        k.add('brass', turn([(R * 0.985, zt - 0.0065), (R, zt - 0.0055), (R, zt - 0.0015), (R * 0.992, zt), (R * 0.976, zt), (R * 0.970, zt - 0.002), (R * 0.968, zg)]))
        k.add('paint', turn([(R * 0.968, zg + 0.001), (R * 0.962, zg - 0.002), (dr * R, zf + 0.001)]), color=case)
        _dial_ring(k, mz, R, 0.89, 0.905, 60, 0.0012 * s, '#5d6670', 5)
        for i in range(12):
            a = 360 / 12 * i
            big = i % 3 == 0
            L, W = (0.032 if big else 0.024) * s, (0.0052 if big else 0.0034) * s
            k.add('brass', box(W, L, 0.0016, 0.0005, 1).move(0, R * 0.895 - L / 2, mz + 0.0004).rot(z=-a), cull=False)
            k.add('paint', plane(W * 0.42, L * 0.86).move(0, R * 0.895 - L / 2, mz + 0.0014).rot(z=-a), color='#26364d', cull=False, crevice=0)
        Pmark(k, 0.010 * s, (0, R * 0.36, mz))
        write(k, 'MEETINGS START WHENEVER', 0.0032 * s, at=(0, -R * 0.40, zf), color='#6a6f75', track=1.3, res=2)
    elif v == 2:
        prof = [(R * 0.80, zb), (R * 0.955, zb), (R * 0.985, zb + 0.004), (R, zb + D * 0.30), (R * 0.995, zb + D * 0.62), (R * 0.965, zt - 0.006), (R * 0.93, zt - 0.0005), (R * 0.905, zt), (R * 0.885, zt - 0.004), (dr * R + 0.0035, zf + 0.008), (dr * R + 0.0035, zf + 0.0012)]
        k.add('walnut', lathe(prof, seg, sharp=40).rot(x=90), color='#ffffff')
        k.add('brass', turn([(dr * R + 0.0042, zf + 0.0095), (dr * R + 0.0030, zf + 0.0125), (dr * R - 0.0005, zf + 0.0095), (dr * R - 0.002, zf + 0.0012)]))
        for i in range(12):
            L = (0.030 if i % 3 == 0 else 0.017) * s
            k.add('brass', box(0.0044 * s, L, 0.0022, 0.0006, 1).move(0, R * 0.80 - L / 2, mz + 0.0006).rot(z=-30 * i), cull=False)
        _dial_ring(k, mz, R, 0.815, 0.830, 60, 0.0011 * s, '#7a6a52', 5)
        Pmark(k, 0.011 * s, (0, R * 0.34, mz))
        write(k, 'BOARD TIME', 0.0044 * s, at=(0, -R * 0.36, zf), color='#6d5c44', track=1.35)
    elif v == 3:
        k.add('metal', turn([(R * 0.90, zb), (R * 0.97, zb), (R * 0.985, zb + 0.003), (R * 0.985, zt - 0.014), (R, zt - 0.012), (R, zt - 0.004), (R * 0.99, zt - 0.0006), (R * 0.955, zt), (R * 0.915, zt - 0.006), (dr * R, zf + 0.001)]), color=case)
        _dial_ring(k, mz, R, 0.80, 0.86, 60, 0.0030 * s, INK, 5)
        _dial_ring(k, mz, R, 0.685, 0.86, 12, 0.0105 * s, INK)
        # shift ring: the working day in three honest colours
        for a0, a1, c in ((-90, 0, '#c8702c'), (0, 60, '#8d939b'), (60, 150, '#c8702c')):
            k.add('paint', _arc_strip(R * 0.60, R * 0.645, 90 - a1, 90 - a0, mz), color=c, cull=False, crevice=0)
        write(k, 'SHIFT', 0.0088 * s, at=(-R * 0.30, R * 0.30, zf), rot=(0, 0, 45), color='#a55a22', track=1.2)
        write(k, 'LUNCH', 0.0070 * s, at=(R * 0.235, R * 0.40, zf), rot=(0, 0, -30), color='#5d6670', track=1.2)
        write(k, 'SYNCHRONISED WITH NOTHING', 0.0044 * s, at=(0, -R * 0.42, zf), color='#6a6f75', track=1.2)
        for a in (90, 270):  # clips of the bezel
            with k.frame(rot=(0, 0, a)):
                k.add('metal', box(0.020 * q, 0.007 * q, 0.020 * q, 0.0015, 1), at=(0, R * 0.985, zt - 0.014), color='#9da3a9')
                with k.frame(at=(0, R * 0.985 + 0.0035 * q, zt - 0.011), rot=(-90, 0, 0)):
                    hw.screw(k, 0.0032 * q)
        k.overflow[0] = k.overflow[1] = k.overflow[2] = k.overflow[3] = 0.010
    elif v == 4:
        k.add('gloss', turn([(R * 0.74, zb), (R * 0.90, zb), (R * 0.955, zb + 0.004), (R * 0.992, zb + D * 0.36), (R * 0.995, zt - 0.018), (R * 0.985, zt - 0.010), (R * 0.965, zt - 0.006)]), color=case)
        k.add('chrome', turn([(R * 0.968, zt - 0.008), (R * 0.972, zt - 0.003), (R * 0.958, zt), (R * 0.935, zt - 0.0008), (R * 0.922, zt - 0.005), (dr * R, zf + 0.001)]), color='#d9dde1')
        # a coloured hour ring with numerals in the ground colour
        k.add('rubber', _arc_strip(R * 0.575, R * 0.825, 0, 360, zf + 0.0003, 72), color=case, cull=False, crevice=0)
        for i in range(12):
            a = TAU * i / 12
            write(k, str(i or 12), 0.0225 * s, at=(math.sin(a) * R * 0.70, math.cos(a) * R * 0.70, zf + 0.0002), color='#f6f1e4', face='retro', bold=0.012, track=0.95, res=3)
        for i in range(60):
            if i % 5 == 0:
                a = TAU * i / 60
                k.add('paint', disc(0.0024 * s, 10, 'z'), at=(math.sin(a) * R * 0.862, math.cos(a) * R * 0.862, mz), color=INK, cull=False, crevice=0)
        _dial_ring(k, mz, R, 0.853, 0.871, 60, 0.0011 * s, INK, 5)
        write(k, 'P&P', 0.012 * s, at=(0, R * 0.27, zf), color=INK, face='retro', res=3)
        write(k, 'ALWAYS FIVE TO SOMETHING', 0.0032 * s, at=(0, -R * 0.36, zf), color='#6a6f75', track=1.25)
    else:
        k.add('brass', turn([(R * 0.90, zb), (R * 0.985, zb), (R, zb + 0.0015), (R, zb + 0.0065), (R * 0.985, zb + 0.008), (R * 0.925, zb + 0.009), (R * 0.915, zb + 0.013), (R * 0.915, zt - 0.012), (R * 0.93, zt - 0.009), (R * 0.93, zt - 0.003), (R * 0.918, zt), (R * 0.89, zt - 0.001), (R * 0.872, zt - 0.006), (dr * R, zf + 0.001)]))
        n = 8
        for i in range(n):
            a = TAU * (i + 0.5) / n
            with k.frame(at=(math.sin(a) * R * 0.958, math.cos(a) * R * 0.958, zb + 0.008)):
                hw.screw(k, 0.0042 * q, 'pan', AGED, 'brass')
        for i in range(12):
            write(k, ROMAN[i], 0.026 * s, at=(0, 0, zf), color=INK, face='retro', bold=0.014, track=0.92, res=2, bend=_on_arc(R * 0.655, -30 * i))
        _dial_ring(k, mz, R, 0.785, 0.825, 60, 0.0013 * s, INK, 5)
        _dial_ring(k, mz, R, 0.770, 0.825, 12, 0.0040 * s, INK)
        for rr in (0.770, 0.825):
            k.add('paint', _arc_strip(R * rr - 0.0006, R * rr + 0.0006, 0, 360, mz, 72), color=INK, cull=False, crevice=0)
        write(k, 'P & P', 0.0085 * s, at=(0, R * 0.30, zf), color=INK, face='retro')
        write(k, 'EST. BEFORE LUNCH', 0.0044 * s, at=(0, -R * 0.33, zf), color='#5b4a34', track=1.2)
    k.add('chrome', cyl(0.0032, 0.0016, seg=12, axis='z', caps='top'), at=(0, 0, zf + 0.0006), color='#8d939b', cull=False, crevice=0)
    # domed glass
    gr = {0: 0.955, 1: 0.968, 2: 0.875, 3: 0.92, 4: 0.93, 5: 0.875}[v] * R
    up = min(zt - 0.0015 - zg, 0.010 * s)
    k.add('clear', turn([(gr, zg)] + [(gr * f, zg + up * (1 - f * f)) for f in (0.8, 0.5, 0.22, 0.0)], 80, 36), color=(0.030, 0.033, 0.036), cull=False, crevice=0)


def _arc_strip(r0, r1, a0, a1, z=0.0, n=0) -> Geo:
    """Flat ring segment in the XY plane, angles counter-clockwise from +X."""
    n = n or max(4, int(abs(a1 - a0) / 6))
    A = np.linspace(a0, a1, n + 1) * DEG
    V = [(r * math.cos(a), r * math.sin(a), z) for a in A for r in (r0, r1)]
    F = [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(n)]
    g = Geo(V, F, sharp=30)
    return g if g.face_normals()[0][0][2] > 0 else g.flip()


def _on_arc(r: float, a: float):
    """Bend a line of type around a dial: radius r, turned by a degrees (0 = twelve o'clock)."""
    def f(p):
        t = a * DEG - p[:, 0] / r
        rr = r + p[:, 1]
        return np.stack([-np.sin(t) * rr, np.cos(t) * rr, p[:, 2]], 1)
    return f


def mark_loops(s: float, cx=0.0, cy=0.0) -> tuple[list, list]:
    """The brand mark: two rounded square outlines, one behind the other. Half width of the pair = s."""
    t, r, off = 0.30 * s, 0.36 * s, 0.28 * s
    out = []
    for d in (-1, 1):
        c = (cx + d * off, cy - d * off)
        out.append([np.asarray(rrect(1.44 * s, 1.44 * s, r, 5)) + c, np.asarray(rrect(1.44 * s - 2 * t, 1.44 * s - 2 * t, max(0.01 * s, r - t), 5)) + c])
    return out[0], out[1]


def Pmark(k: Kit, s: float, at, colors=(C.teal, C.coral), slot='paint') -> None:
    """Brand mark as flat print, half width s."""
    for i, lp in enumerate(mark_loops(s)):
        g = prism(lp[0], 0.0001, holes=[lp[1]]).drop('nz')
        k.add(slot, g.move(z=i * 0.0002), at, color=colors[i], uv='box', cull=False, crevice=0)


# ═════════════════════════════ pendant lamp ═════════════════════════════

def shade_shell(k: Kit, outer, color: Col, slot='paint', seg=44, t=0.0022, look=1.3, tint=WARM, inner=None, floor=0.26, lip=True) -> None:
    """Spun metal shade open at the bottom: `outer` = (r, y) from the rim up to the neck; lit white inside, rolled rim."""
    k.add(slot, lathe(outer, seg, sharp=30), color=color)
    ins = inner or [(max(0.0, r - t), y - (0.0 if i == 0 else t)) for i, (r, y) in enumerate(outer)]
    k.add('glow', lathe(ins[::-1], seg, sharp=80), color=(1, 1, 1), vcol=inner_light(look, tint, floor), cull=False)
    if lip:
        k.add(slot, torus(outer[0][0] - t * 0.5, t * 0.9, seg, 6), at=(0, outer[0][1], 0), color=color, cull=False)


@kind('pendantLamp', budget=18000, hangs=True)   # the 1.8 m cluster; everything else stays below 9.5 k
def pendant_lamp(k: Kit) -> None:
    """The top of the box is the ceiling, the lamp hangs at its bottom, the suspension takes up the rest.

    0 dome: spun metal, brass neck, white inside            101, 109 over desks, 110 deck
    1 cone: slender mid-century trumpet, brass tip          101, 107 records, 108
    2 opal globe on a brass gallery                         102 (Ø 0.4 – 1.0 mixed), 109, 110 reception
    3 ring: bronze hoop, light on its lower lip, two tiers from 1.1 m up    101 reception, 109, 110
    4 cluster: smoked glass bulbs at different heights      108 boardroom, 102 bar, 109
    5 warehouse: deep enamel reflector, guard, chain        103, 104, 102 balcony
    6 linear: slim black profile with a light slit on top (any length along x or z)   101 open plan, 108, 105 tables
    7 schoolhouse: stepped opal bell with painted lines     105, 103 closet, 107 records
    8 lantern: bent oak slats round a warm core             102, 110 terraces and deck
    `color`: shade (0, 1, 5), profile (3, 6), glass lines (7), caps (4), collar (2); 8 stays oak, its cord takes the colour."""
    v = k.v % 9
    W, top, y0 = min(k.w, k.d), k.h / 2, -k.h / 2
    R = W / 2 - 0.001
    H = k.h
    col = k.accent('#1d1f22', '#2a7c78', '#8a6f45', '#6b5842', '#a8854e', '#2f5d50', '#17181a', '#2c5a48', '#b9a98c')
    k.gap = 0.4
    if v == 0:
        h = min(R * 0.86, H * 0.55)
        rn = max(0.026, R * 0.13)
        pr = [(R, 0), (R, h * 0.05)] + [(rn + (R - rn) * math.cos(a) ** 0.92, h * 0.05 + (h * 0.95) * math.sin(a)) for a in np.linspace(0.08, math.pi / 2, 11)]
        with k.frame(at=(0, y0 + 0.002, 0)):
            shade_shell(k, pr, col, look=0.85, floor=0.20)
            for i in range(10):   # vent slots round the neck glow
                a = TAU * i / 10
                r1, y1 = np.interp(0.72, np.linspace(0, 1, len(pr)), [p[0] for p in pr]), np.interp(0.72, np.linspace(0, 1, len(pr)), [p[1] for p in pr])
                r2, y2 = np.interp(0.80, np.linspace(0, 1, len(pr)), [p[0] for p in pr]), np.interp(0.80, np.linspace(0, 1, len(pr)), [p[1] for p in pr])
                sl = math.degrees(math.atan2(r1 - r2, y2 - y1))
                rm, ym = (r1 + r2) / 2, (y1 + y2) / 2
                g = prism(rrect(min(0.016, R * 0.07), 0.0042, 0.002, 2), 0.0002).drop('nz').rot(x=-sl).move(0, ym, rm + 0.0007).rot(y=math.degrees(a))
                k.add('glow', g, color=tuple(WARM * 2.6), cull=False)
            bh = min(0.06, R * 0.36)
            k.add('brass', lathe([(rn + 0.003, h - 0.004), (rn + 0.0045, h + 0.001), (rn + 0.0045, h + 0.006), (rn * 0.86, h + 0.009), (rn * 0.80, h + bh * 0.7), (rn * 0.62, h + bh * 0.92), (0.0065, h + bh), (0.0055, h + bh + 0.012), (0, h + bh + 0.012)], 26, sharp=28))
            bulb(k, min(0.047, R * 0.26), at=(0, h * 0.40, 0), look=8.5)
            k.add('gloss', cyl(0.024, h * 0.4, seg=16, caps='bottom'), at=(0, h * 0.40 + min(0.047, R * 0.26) * 1.3 + h * 0.2, 0), color='#d8d4c8')
            y = y0 + 0.002 + h + bh + 0.012
        flex(k, [(0, y, 0), (0.0016, (y + top) / 2, 0.001), (0, top - 0.03, 0)], 0.0034, '#22201e')
        with k.frame(at=(0, top, 0)):
            canopy(k, min(0.058, R * 0.5), slot='brass', color='#ffffff')
    elif v == 1:
        h = min(R * 2.35, H * 0.62)
        rn = 0.021
        f = np.linspace(0, 1, 12)
        pr = [(R, 0), (R, 0.004)] + [(rn + (R - rn) * (1 - q) ** 1.55, 0.004 + (h - 0.004) * q ** 0.90) for q in f[1:]]
        with k.frame(at=(0, y0 + 0.002, 0)):
            shade_shell(k, pr, col, look=0.9, floor=0.20)
            # louvre rings hide the lamp
            for i, (rr, yy) in enumerate(((0.74, 0.10), (0.48, 0.10))):
                k.add('paint', lathe([(R * rr, h * yy * 0.35), (R * rr, h * yy * 0.35 + 0.022)], 34, sharp=80), color='#e9e3d4', cull=False)
                k.add('glow', lathe([(R * rr - 0.0012, h * yy * 0.35 + 0.022), (R * rr - 0.0012, h * yy * 0.35)], 34, sharp=80), color=tuple(WARM * 1.7), cull=False)
            for i in range(3):
                a = TAU * i / 3 + 0.4
                k.add('paint', rod((0, h * 0.035 + 0.011, 0), (math.cos(a) * R * 0.955, h * 0.035 + 0.011, math.sin(a) * R * 0.955), 0.0016, 5), color='#e9e3d4', cull=False)
            k.add('glow', disc(R * 0.47, 28).flip(), at=(0, h * 0.035 + 0.0225, 0), color=tuple(WARM * 5.0), cull=False)
            k.add('brass', lathe([(rn + 0.0005, h - 0.012), (rn + 0.0045, h - 0.010), (rn + 0.0045, h - 0.003), (rn - 0.002, h), (rn * 0.72, h + 0.034), (0.0095, h + 0.040), (0.0065, h + 0.058), (0, h + 0.058)], 24, sharp=28))
        y = y0 + 0.002 + h + 0.058
        flex(k, [(0, y, 0), (-0.0014, (y + top) / 2, 0.001), (0, top - 0.03, 0)], 0.0032, '#2a2826')
        with k.frame(at=(0, top, 0)):
            canopy(k, min(0.05, R * 0.6), slot='brass', color='#ffffff')
    elif v == 2:
        r = min(R, H * 0.42)
        yc = y0 + r + 0.001
        rf = max(0.032, r * 0.30)
        yf = math.sqrt(r * r - rf * rf)
        a1 = math.degrees(math.asin(yf / r))
        sg = 40 if r > 0.17 else 32
        opal(k, ball(r, 18 if r > 0.17 else 14, -90, a1), at=(0, yc, 0), look=2.2, seg=sg, hot=0.40)
        # gallery: collar, three thumb screws, cap, stem
        k.add('brass', lathe([(rf + 0.003, yf - 0.012), (rf + 0.006, yf - 0.009), (rf + 0.006, yf + 0.010), (rf + 0.003, yf + 0.014), (rf * 0.80, yf + 0.021), (rf * 0.45, yf + 0.031), (0.013, yf + 0.036), (0.011, yf + 0.060), (0.0, yf + 0.060)], 32, sharp=26), at=(0, yc, 0))
        for i in range(3):
            a = 120 * i + 25
            with k.frame(at=(math.sin(a * DEG) * (rf + 0.006), yc + yf + 0.001, math.cos(a * DEG) * (rf + 0.006)), rot=(0, a, 0)):
                k.add('brass', cyl(0.0022, 0.010, seg=8, axis='z', caps='none'), at=(0, 0, 0.005))
                k.add('brass', cyl(0.0048, 0.005, seg=12, bevel=0.001, bseg=1, axis='z'), at=(0, 0, 0.0115))
        ys = yc + yf + 0.058
        k.add('paint', cyl(0.0125, 0.020, seg=16, bevel=0.002, bseg=1), at=(0, ys + 0.004, 0), color=col)
        if H < 2.4:
            k.add('brass', cyl(0.0062, top - ys - 0.02, seg=12, caps='none'), at=(0, (ys + top) / 2, 0), grain='y')
        else:  # long drops: steel rope takes the weight, the flex winds loosely beside it
            wire(k, (0, ys, 0), (0, top - 0.02, 0), 0.0014)
            n = max(8, int((top - ys) / 0.16))
            flex(k, [(0.006 * math.cos(i * 1.9), ys + (top - 0.03 - ys) * i / n, 0.006 * math.sin(i * 1.9)) for i in range(n + 1)], 0.0032, '#2a2624', smooth=2, seg=6)
        with k.frame(at=(0, top, 0)):
            canopy(k, min(0.07, r * 0.5), 0.03, slot='brass', color='#ffffff')
    elif v == 3:
        ring_lamp(k, col, top, y0)
    elif v == 4:
        cluster_lamp(k, col, top, y0, R)
    elif v == 5:
        warehouse_lamp(k, col, top, y0, R)
    elif v == 6:
        L, D = max(k.w, k.d), min(k.w, k.d)
        with k.frame(rot=(0, 90, 0)) if k.d > k.w else k.frame():
            linear_lamp(k, col, top, y0, L, D)
    elif v == 7:
        r = min(R, H * 0.45)
        h = r * 1.42
        prof = [(0, 0), (r * 0.42, h * 0.012), (r * 0.70, h * 0.055), (r * 0.83, h * 0.115), (r * 0.835, h * 0.135), (r * 0.90, h * 0.150), (r * 0.985, h * 0.235), (r, h * 0.33), (r * 0.965, h * 0.43), (r * 0.86, h * 0.525), (r * 0.845, h * 0.545),
                (r * 0.74, h * 0.575), (r * 0.60, h * 0.655), (r * 0.50, h * 0.745), (r * 0.485, h * 0.765), (r * 0.42, h * 0.79), (r * 0.345, h * 0.87), (r * 0.33, h * 0.965)]
        yb = y0 + 0.001
        g = lathe(prof, 40, sharp=80)
        k.add('glow', g, at=(0, yb, 0), color=tuple(WARM * 1.95), vcol=lambda p, n: bulge(p, 0.36, 1.12, 0.32, 0.34), cull=False)
        k.add('clear', lathe([(a * 1.008 + (0.0005 if a else 0), b) for a, b in prof], 40, sharp=80), at=(0, yb - 0.0004, 0), color=OPAL_FILM, cull=False, crevice=0)
        for q, t in ((0.335, 0.0110), (0.372, 0.0034), (0.560, 0.0040), (0.778, 0.0040)):   # fired-on enamel lines
            rr = np.interp(q, [b / h for _, b in prof], [a for a, _ in prof])
            rq = np.interp(q + 0.012, [b / h for _, b in prof], [a for a, _ in prof])
            sl = (rq - rr) / (0.012 * h)
            k.add('gloss', lathe([(rr * 1.010 + 0.0009 - sl * t / 2, q * h - t / 2), (rr * 1.010 + 0.0009 + sl * t / 2, q * h + t / 2)], 40, sharp=80), at=(0, yb, 0), color=col, cull=False, crevice=0)
        rf, yf = r * 0.335, yb + h * 0.93
        k.add('brass', lathe([(rf + 0.004, -0.006), (rf + 0.0075, -0.002), (rf + 0.0075, 0.016), (rf + 0.001, 0.024), (rf * 0.72, 0.034), (rf * 0.66, 0.048), (0.015, 0.058), (0.012, 0.074), (0.0, 0.074)], 30, sharp=26), at=(0, yf, 0))
        for i in range(3):
            a = 120 * i + 60
            with k.frame(at=(math.sin(a * DEG) * (rf + 0.007), yf + 0.007, math.cos(a * DEG) * (rf + 0.007)), rot=(0, a, 0)):
                k.add('brass', cyl(0.004, 0.012, seg=10, bevel=0.001, bseg=1, axis='z'), at=(0, 0, 0.005))
        ys = yf + 0.072
        if top - ys > 0.5:   # stem in sections with couplings
            n = max(1, round((top - ys) / 0.9))
            for i in range(1, n):
                k.add('brass', cyl(0.0095, 0.022, seg=14, bevel=0.002, bseg=1), at=(0, ys + (top - ys) * i / n, 0))
        k.add('brass', cyl(0.0068, top - ys - 0.018, seg=12, caps='none'), at=(0, (ys + top - 0.018) / 2, 0), grain='y')
        with k.frame(at=(0, top, 0)):
            canopy(k, min(0.075, r * 0.55), 0.034, slot='brass', color='#ffffff', grip=False)
    else:
        lantern(k, col, top, y0, R)


def ring_lamp(k: Kit, col: Col, top: float, y0: float) -> None:
    """Bronze hoop(s) with a diffuser on the lower lip and the inside, hung from one rose on thin ropes."""
    big = min(k.w, k.d) >= 1.1
    ex, ez = k.w / 2, k.d / 2
    tiers = [(1.0, y0, 0.0)] + ([(0.62, y0 + min(0.34, k.h * 0.26), 3.0)] if big else [])
    rose = min(0.11, ex * 0.3)
    for ti, (f, yb, tilt) in enumerate(tiers):
        a, b = ex * f - 0.001, ez * f - 0.001
        hh, th = (0.052, 0.026) if big else (0.040, 0.020)
        n = max(48, min(96, int((a + b) * 52)))
        with k.frame(at=(0, yb, 0), rot=(tilt, 40 * ti, 0)):
            ring = lambda r, y: [((a - r) * math.cos(TAU * i / n), y, -(b - r) * math.sin(TAU * i / n)) for i in range(n)]
            # outside, top, inner lip
            k.add('brass', loft([ring(0.0015, 0.004), ring(0, 0.0055), ring(0, hh - 0.0015), ring(0.0015, hh), ring(th - 0.0015, hh), ring(th, hh - 0.0015), ring(th, hh * 0.60)], caps=False, sharp=35), color=BRONZE)
            k.add('paint', loft([ring(-0.0004, hh * 0.44), ring(-0.0004, hh * 0.56)], caps=False, sharp=35), color=col, cull=False, crevice=0)
            # diffuser: lower lip and inside, softly rounded
            prof = [(0.0015, 0.004), (0.003, 0.0012), (0.007, 0.0), (th - 0.007, 0.0), (th - 0.002, 0.003), (th, 0.009), (th, hh * 0.60)]
            g = loft([ring(r, y) for r, y in prof][::-1], caps=False, sharp=80)
            k.add('glow', g, color=tuple(NEUTRAL * 6.5), cull=False)
        m = 3 if not big else 4
        R3 = k_rot(tilt, 40 * ti)
        for i in range(m):
            t = TAU * (i + 0.25 + 0.4 * ti) / m
            p = R3 @ np.array([(a - th / 2) * math.cos(t), hh, -(b - th / 2) * math.sin(t)]) + (0, yb, 0)
            q = np.array([rose * 0.62 * math.cos(t + 0.7 * ti), top - 0.028, -rose * 0.62 * math.sin(t + 0.7 * ti)])
            k.add('metal', cyl(0.0042, 0.016, 0.0030, 10, bevel=0.0008, bseg=1), at=tuple(p + (0, 0.007, 0)), color='#b9a88a')
            if i:
                wire(k, p, q, 0.0008, '#a9a294')
            else:
                k.add('rubber', rod(p, q, 0.0022, 6), color='#1c1b1a', cull=False, crevice=0)
            k.add('metal', cyl(0.0032, 0.014, seg=8), at=tuple(q - (0, 0.002, 0)), color='#b9a88a')
    with k.frame(at=(0, top, 0)):
        k.add('brass', lathe([(0, -0.028), (rose * 0.90, -0.028), (rose * 0.985, -0.0265), (rose, -0.024), (rose, 0), (0, -0.0006)], 44, sharp=28), color=BRONZE)


def k_rot(pitch, yaw):
    from kit.geo import _rot_matrix
    return _rot_matrix(pitch, yaw, 0)


def cluster_lamp(k: Kit, col: Col, top: float, y0: float, R: float) -> None:
    """Smoked glass bulbs of three shapes round small opal cores, on flexes of different length."""
    n = 5 if R < 0.2 else 7 if R < 0.42 else 11 if R < 0.8 else 15
    big = min(0.105, R * 0.46) if n < 8 else min(0.15, R * 0.30)
    rose = min(R * 0.62, 0.26)
    k.add('brass', lathe([(0, -0.030), (rose * 0.94, -0.030), (rose * 0.985, -0.028), (rose, -0.024), (rose, 0), (0, -0.0006)], 44, sharp=28), at=(0, top, 0), color=AGED)
    span = min(k.h - 0.30, max(0.4, R * 1.7)) if k.h > 0.8 else k.h * 0.42
    turn = k.r(0, 360)
    for i in range(n):
        rg = big * (1.0, 0.72, 0.86, 0.62)[i % 4]
        # sunflower spread, largest reach stays inside the box
        f = math.sqrt((i + 0.15) / (n - 0.5))
        a = (turn + 137.5 * i) * DEG
        x, z = math.cos(a) * f * (R - rg - 0.004), math.sin(a) * f * (R - rg - 0.004)
        low = [0.0, 0.62, 0.30, 0.86, 0.16, 0.48, 0.74, 0.08, 0.94, 0.38, 0.56, 0.22, 0.80, 0.03, 0.68][i] * span
        long = i % 3 == 2      # drop-shaped ones between the balls
        hb = rg * (2.0 if not long else 2.55)
        y = y0 + low + 0.002
        y + hb
        if long:
            pr = [(0.0, 0), (rg * 0.45, hb * 0.02), (rg * 0.78, hb * 0.085), (rg * 0.96, hb * 0.20), (rg, hb * 0.32), (rg * 0.94, hb * 0.46), (rg * 0.74, hb * 0.63), (rg * 0.50, hb * 0.79), (rg * 0.32, hb * 0.91), (rg * 0.26, hb)]
        else:
            pr = [(r, q + rg) for r, q in ball(rg, 12, -90, 74)]
        rn = pr[-1][0]
        yc = pr[-1][1]
        core = rg * 0.36
        glass = (0, 1, 2, 1, 0, 1, 2)[i % 7]   # smoke, amber, opal
        if glass == 2:
            opal(k, pr, at=(x, y, z), look=2.4, seg=24 if n < 11 else 18, hot=0.45)
            core = 0
        else:
            k.add('clear', lathe(pr, 26 if n < 11 else 20, sharp=80), at=(x, y, z), color=((0.19, 0.17, 0.155), (0.62, 0.27, 0.07))[glass], cull=False, crevice=0)
        if core:
            k.add('glow', lathe(ball(core, 8), 16, sharp=80), at=(x, y + rg * (0.98 if not long else 0.92), z), color=tuple(WARM * 6.0), cull=False)
            k.add('brass', cyl(core * 0.36, yc - rg * 0.95 - core, seg=10, caps='none'), at=(x, y + (yc + rg * 0.95 + core) / 2 - 0.001, z), color=AGED, grain='y')
        k.add('paint', lathe([(rn + 0.0005, yc - 0.004), (rn + 0.004, yc - 0.002), (rn + 0.004, yc + 0.016), (rn * 0.8, yc + 0.021), (0.007, yc + 0.026), (0.005, yc + 0.040), (0, yc + 0.040)], 20, sharp=28), at=(x, y, z), color=col)
        ex, ez = x * rose / R * 0.86, z * rose / R * 0.86
        yy = y + yc + 0.038
        # flexes leave the rose at their own hole and drop straight after a soft bend
        pts = [(x, yy, z), (x, yy + (top - yy) * 0.45, z), (x * 0.8 + ex * 0.2, yy + (top - yy) * 0.72, z * 0.8 + ez * 0.2), (ex, top - 0.045, ez), (ex, top - 0.028, ez)]
        flex(k, pts, 0.0024, '#2b2521', smooth=4, seg=6)
        k.add('brass', cyl(0.006, 0.012, 0.005, 10, bevel=0.001, bseg=1), at=(ex, top - 0.035, ez), color=AGED)


def warehouse_lamp(k: Kit, col: Col, top: float, y0: float, R: float) -> None:
    """Deep vitreous-enamel reflector with a cast cap, wire guard and chain."""
    h = min(R * 0.80, k.h * 0.45)
    rn = max(0.040, R * 0.24)
    pr = [(R, 0), (R, h * 0.035), (R * 0.975, h * 0.055), (R * 0.90, h * 0.21), (R * 0.76, h * 0.42), (R * 0.56, h * 0.58), (R * 0.38, h * 0.66), (rn, h * 0.70), (rn, h * 0.76)]
    gd = min(0.055, R * 0.22)     # depth of the guard below the rim
    with k.frame(at=(0, y0 + gd + 0.002, 0)):
        shade_shell(k, pr, col, 'gloss', 44, 0.0026, look=0.72, floor=0.16)
        k.add('gloss', torus(R - 0.002, 0.0042, 48, 7), at=(0, h * 0.012, 0), color='#1b1c1e', cull=False)
        # chips in the enamel at the rim show the iron
        for a, s in ((38, 1.0), (52, 0.5), (205, 0.8)):
            k.add('rubber', prism(ellipse(0.016 * s, 0.006 * s, 8), 0.0003).drop('nz').move(0, h * 0.045, R * 0.9915).rot(y=a), color='#2b2320', cull=False, crevice=0)
        bulb(k, min(0.055, R * 0.26), at=(0, h * 0.30, 0), look=9.5, cap='#e7e2d6', neck=0.04)
        # cast aluminium cap with cooling fins
        hc = min(0.13, R * 0.52)
        k.add('metal', lathe([(rn + 0.006, h * 0.70), (rn + 0.011, h * 0.715), (rn + 0.011, h * 0.75), (rn + 0.003, h * 0.77), (rn * 0.86, h * 0.80), (rn * 0.80, h * 0.76 + hc * 0.80), (rn * 0.62, h * 0.76 + hc * 0.95), (0.014, h * 0.76 + hc), (0, h * 0.76 + hc)], 30, sharp=28), color='#a7acb1', uv='box')
        for i in range(12):
            g = prism([(rn * 0.78, h * 0.80), (rn + 0.007, h * 0.79), (rn + 0.004, h * 0.76 + hc * 0.62), (rn * 0.80, h * 0.76 + hc * 0.80)], 0.0032)
            k.add('metal', g.rot(y=30 * i), color='#a0a5aa', uv='box')
        yt = h * 0.76 + hc
        k.add('metal', tube(fillet([(-0.013, yt - 0.004, 0), (-0.013, yt + 0.030, 0), (0.013, yt + 0.030, 0), (0.013, yt - 0.004, 0)], 0.012, 4), 0.0032, 7, smooth=0), color='#8f959b')
        # guard
        gr = [(R * 0.955, 0.004), (R * 0.93, -gd * 0.55), (R * 0.80, -gd * 0.93), (R * 0.45, -gd), (0.02, -gd)]
        m = 10 if R < 0.4 else 14
        for i in range(m):
            a = TAU * i / m
            P = fillet([(r * math.cos(a), y, r * math.sin(a)) for r, y in gr], 0.03, 2)
            k.add('metal', tube(P, 0.0016, 5, smooth=0, caps=None), color='#b4b9be', cull=False, crevice=0)
        for rr, yy in ((0.93, -gd * 0.55), (0.62, -gd * 0.97), (0.30, -gd)):
            k.add('metal', torus(R * rr, 0.0018, 36, 5), at=(0, yy, 0), color='#b4b9be', cull=False, crevice=0)
        k.add('metal', disc(0.024, 14).flip(), at=(0, -gd - 0.0012, 0), color='#b4b9be', cull=False)
        for a in (0, 120, 240):   # guard clips
            k.add('metal', box(0.016, 0.022, 0.010, 0.0015, 1).move(0, 0.008, R - 0.001).rot(y=a + 15), color='#9aa0a6')
            with k.frame(rot=(0, a + 15, 0)):
                with k.frame(at=(0, 0.010, R + 0.004)):
                    hw.screw(k, 0.0036)
    ya = y0 + gd + 0.002 + yt + 0.026
    ych = min(top - 0.05, ya + 0.62)
    link_chain(k, (0, ya, 0), (0, ych, 0))
    if ych < top - 0.06:   # long drops: conduit from the ceiling down to the chain
        k.add('steel', cyl(0.0105, top - ych - 0.02, seg=12, caps='none'), at=(0, (top + ych + 0.02) / 2, 0), color='#ffffff', grain='y')
        k.add('metal', tube(arc3((0, ych + 0.004, 0), 0.012, -200, 60), 0.0028, 6, smooth=0), color='#8f959b')
        k.add('steel', cyl(0.0145, 0.034, seg=12, bevel=0.002, bseg=1), at=(0, ych + 0.036, 0))
    with k.frame(at=(0, top, 0)):
        k.add('metal', lathe([(0, -0.040), (0.018, -0.040), (0.045, -0.034), (0.050, -0.028), (0.050, 0), (0, -0.0006)], 26, sharp=28), color='#9aa0a6')
    # flex: from the cap, loosely round the chain, into the rose
    n = max(5, int((ych - ya) / 0.11))
    P = [(rn * 0.5, ya - 0.045, 0.0), (0.024, ya + 0.01, 0.012)] + [(0.013 * math.cos(i * 1.7), ya + 0.05 + (ych - ya - 0.05) * i / n, 0.013 * math.sin(i * 1.7)) for i in range(n + 1)]
    flex(k, P + ([(0.012, ych + 0.05, 0.004)] if ych < top - 0.06 else [(0.012, top - 0.036, 0.004)]), 0.0036, '#1b1c1e', 'rubber', 3, 6)


def arc3(c, r, a0, a1, n=10):
    return [(c[0] + r * math.cos((a0 + (a1 - a0) * i / n) * DEG), c[1] + r + r * math.sin((a0 + (a1 - a0) * i / n) * DEG), c[2]) for i in range(n + 1)]


def linear_lamp(k: Kit, col: Col, top: float, y0: float, L: float, D: float) -> None:
    """Extruded profile with an opal insert below, an indirect slit above and two rope hangers."""
    w, h = min(D, 0.075), min(0.075, k.h * 0.3)
    y = y0 + 0.001
    t = 0.0022
    o = [(-w / 2, 0), (-w / 2 + t, 0), (-w / 2 + t, 0.010), (w / 2 - t, 0.010), (w / 2 - t, 0), (w / 2, 0), (w / 2, h - 0.004), (w / 2 - 0.004, h), (w * 0.30, h), (w * 0.30, h - 0.006), (-w * 0.30, h - 0.006), (-w * 0.30, h), (-w / 2 + 0.004, h), (-w / 2, h - 0.004)]
    k.add('paint', prism(o, L - 0.008, 0.0).rot(y=90), at=(0, y, 0), color=col, grain='z')
    # insert: seen lying a little back between the lips; brighter over the middle than at the ends
    m = max(2, round(L / 0.25))
    ends = lambda p, n: 0.86 + 0.14 * np.clip((L / 2 - np.abs(p[:, 0] if k.w >= k.d else p[:, 2])) / 0.12, 0, 1)
    k.add('glow', plane(L - 0.010, w - 2 * t, m, 1, axis='y').flip(), at=(0, y + 0.0042, 0), color=tuple(NEUTRAL * 6.0), vcol=ends, cull=False)
    k.add('glow', plane(L - 0.05, w * 0.58, m, 1, axis='y'), at=(0, y + h - 0.0045, 0), color=tuple(NEUTRAL * 3.2), vcol=ends, cull=False)
    for s in (-1, 1):
        k.add('paint', box(0.004, h + 0.0008, w + 0.0008, 0.0009, 1), at=(s * (L / 2 - 0.002), y + h / 2, 0), color=col)
        for zz in (-0.3, 0.3):
            with k.frame(at=(s * (L / 2), y + h / 2, zz * w), rot=(0, 90 * s, 0)):
                hw.screw(k, 0.0026, 'flat', '#6d7278')
    # joints of the extrusion every 1.5 m
    nj = max(1, round(L / 1.6))
    for i in range(1, nj):
        k.add('paint', box(0.0012, h - 0.012, w + 0.0006), at=(-L / 2 + L * i / nj, y + h / 2, 0), color='#050506', cull=False, crevice=0)
    x1 = L / 2 - min(0.35, L * 0.2)
    nh = max(2, round(2 * x1 / 1.7) + 1)
    for i in range(nh):
        x = -x1 + 2 * x1 * i / (nh - 1)
        k.add('metal', cyl(0.0062, 0.018, 0.0042, 12, bevel=0.001, bseg=1), at=(x, y + h + 0.008, 0), color='#aeb4ba')
        if top - y - h > 0.35:   # Y-shaped at the profile, one rope up
            wire(k, (x, y + h + 0.014, 0), (x, top - 0.022, 0), 0.0008)
        else:
            wire(k, (x, y + h + 0.014, 0), (x, top - 0.022, 0), 0.0008)
        k.add('paint', cyl(0.016, 0.024, seg=18, bevel=0.0015, bseg=1), at=(x, top - 0.012, 0), color=col)
        k.add('metal', cyl(0.0034, 0.010, seg=8), at=(x, top - 0.028, 0), color='#aeb4ba')
    xf = x1 - 0.045
    flex(k, [(xf, y + h - 0.002, 0), (xf, y + h + 0.05, 0.004), (xf + 0.028, y + h + (top - y - h) * 0.4, 0.003), (xf + 0.036, top - 0.07, 0.003), (xf + 0.044, top - 0.02, 0.004)], 0.0024, '#1b1c1e', 'rubber', 6, 6)


def lantern(k: Kit, col: Col, top: float, y0: float, R: float) -> None:
    """Pumpkin of bent oak slats between two turned hubs, opal core inside."""
    h = min(R * 1.7, k.h * 0.62)
    yc = y0 + h / 2 + 0.001
    n = max(18, min(34, round(TAU * R / 0.052)))
    m = 13
    w = min(0.030, TAU * R / n * 0.62)
    A = np.linspace(-86, 86, m) * DEG
    hub = max(0.035, R * 0.16)
    for i in range(n):
        yaw = 360 * i / n + k.r(-0.6, 0.6)
        P = [(0, math.sin(a) * h / 2 * 0.985, hub * 0.82 + (R - 0.0012 - hub * 0.82) * math.cos(a) ** 0.86) for a in A]
        g = sweep([(-0.0009, -w / 2), (0.0009, -w / 2), (0.0009, w / 2), (-0.0009, w / 2)], P, up=(1, 0, 0), sharp=30)
        # slats taper to the hubs
        g = g.deform(lambda p: np.stack([p[:, 0] * (0.34 + 0.66 * np.cos(np.clip(p[:, 1] / (h / 2), -1, 1) * 1.45)), p[:, 1], p[:, 2]], 1))
        c = 1.0 + k.r(-0.10, 0.08)
        k.add('oak', g.rot(y=yaw), at=(0, yc, 0), color=(c, c, c), uv='keep', cull=False, crevice=0.5)
    for s in (-1, 1):
        k.add('oak', cyl(hub, 0.016, seg=28, bevel=0.003), at=(0, yc + s * (h / 2 - 0.006), 0), color='#e9ddc8')
    opal(k, [(r * R * 0.52, y * h * 0.36) for r, y in ball(1.0, 12)], at=(0, yc, 0), look=3.4, seg=26, film=False, hot=0.5)
    k.add('brass', cyl(0.009, h * 0.17, seg=12, caps='none'), at=(0, yc + h * 0.43, 0), grain='y')
    k.add('brass', cyl(0.011, 0.030, 0.007, 14, bevel=0.002, bseg=1), at=(0, yc + h / 2 + 0.014, 0))
    ys = yc + h / 2 + 0.028
    flex(k, [(0, ys, 0), (0.002, (ys + top) / 2, 0.002), (0, top - 0.03, 0)], 0.0042, col, seg=8)
    with k.frame(at=(0, top, 0)):
        k.add('oak', lathe([(0, -0.030), (0.040, -0.030), (0.052, -0.024), (0.055, -0.012), (0.055, 0), (0, -0.0006)], 30, sharp=30), color='#e9ddc8')


# ═════════════════════════════ wall sconce ═════════════════════════════

@kind('wallSconce', budget=5500, hangs=True)
def wall_sconce(k: Kit) -> None:
    """Back plate on the wall at −d/2, centred on the box.

    0 brass arm with an opal globe                         101 lift lobby, 109, 110 reception
    1 up-and-down cylinder, bronze                         102, 109, 110
    2 caged bulkhead, cast iron, moisture and all          104 (`color` = casting), 103, 107 shell
    3 fan of stepped opal glass, theatre style             106 lobby, 105 waiting room
    4 adjustable reading lamp with a small cone            101 CEO, 108
    5 picture light: brass trough over the thing on the wall (w ≥ 0.3, h ≈ 0.18, d ≈ 0.25)   105 archive, 109
    `color`: collar (0), body (1, 2, 4), plinth (3), lining stripe (5)."""
    v = k.v % 6
    W, H, D = k.w, k.h, k.d
    zb = -D / 2
    k.gap = 0.2
    col = k.accent('#1d1f22', '#cfa968', '#5a6165', '#1f2a2a', '#1f5650', '#214a3b')
    if v == 0:
        r = min(W / 2, H * 0.24, (D - 0.012) / 2.1) - 0.001
        yg, zg = H / 2 - r - 0.002, D / 2 - r - 0.001
        yp = -H / 2 + min(0.058, H * 0.2)
        rp = min(0.046, W * 0.34)
        with k.frame(at=(0, yp, zb)):
            k.add('brass', lathe([(rp * 0.9, 0), (rp, 0.0015), (rp, 0.004), (rp * 0.92, 0.0075), (rp * 0.45, 0.0115), (0.0135, 0.0145), (0.0135, 0.026), (0.0105, 0.028), (0, 0.028)], 32, sharp=24).rot(x=90))
            for s in (-1, 1):
                with k.frame(at=(0, s * rp * 0.70, 0.0085), rot=(-s * 10, 0, 0)):
                    hw.screw(k, 0.0028, 'pan', AGED, 'brass')
        y1 = yg - r - 0.004
        P = fillet([(0, yp, zb + 0.026), (0, yp, zg), (0, y1 - 0.02, zg)], min(0.035, zg - zb - 0.03), 8)
        k.add('brass', tube(P, 0.0058, 12, smooth=0, caps=None))
        k.add('brass', lathe([(0.0062, -0.034), (0.010, -0.031), (0.010, -0.022), (0.0075, -0.018), (0.012, -0.006), (r * 0.46, 0.004), (r * 0.52, 0.007), (r * 0.52, 0.015), (r * 0.48, 0.017)], 28, sharp=26), at=(0, y1, zg))
        k.add('paint', lathe([(r * 0.525, 0.0085), (r * 0.53, 0.0135)], 28, sharp=26), at=(0, y1, zg), color=col, cull=False)
        a0 = -math.degrees(math.acos(0.47))
        opal(k, ball(r, 15, a0, 90), at=(0, yg, zg), look=2.3, seg=32, hot=0.42)
        # pull switch
        k.add('brass', rod((0.016, yp - 0.012, zb + 0.012), (0.016, -H / 2 + 0.014, zb + 0.013), 0.0008, 5), cull=False)
        k.add('brass', lathe(ball(0.0038, 5), 9, sharp=80), at=(0.016, -H / 2 + 0.010, zb + 0.013), cull=False)
    elif v == 1:
        r = min(W / 2, (D - 0.018) / 2) - 0.0005
        h = H * 0.92
        zc = D / 2 - r - 0.001
        t = 0.0035
        k.add('brass', lathe([(r - t, -h / 2 + 0.030), (r - t, -h / 2 + 0.0008), (r - t + 0.0008, -h / 2), (r - 0.001, -h / 2), (r, -h / 2 + 0.001), (r, -0.0055), (r - 0.0022, -0.0045), (r - 0.0022, 0.0045), (r, 0.0055), (r, h / 2 - 0.001), (r - 0.001, h / 2), (r - t + 0.0008, h / 2), (r - t, h / 2 - 0.0008), (r - t, h / 2 - 0.030)], 40, sharp=30), at=(0, 0, zc), color=BRONZE, grain='x', cull=False)
        k.add('paint', lathe([(r - 0.0019, -0.0047), (r - 0.0019, 0.0047)], 36, sharp=30), at=(0, 0, zc), color=col, cull=False, crevice=0)
        for s in (-1, 1):   # deep-set lens behind a black baffle
            f = 1 if s > 0 else -1
            k.add('paint', lathe([(r - t, 0), (r * 0.70, -0.026)] if s > 0 else [(r * 0.70, 0.026), (r - t, 0)], 32, sharp=60), at=(0, s * (h / 2 - 0.002), zc), color='#0d0e0f', cull=False)
            k.add('glow', disc(r * 0.72, 26) if f > 0 else disc(r * 0.72, 26).flip(), at=(0, s * (h / 2 - 0.029), zc), color=tuple(WARM * 9.0), cull=False)
        k.add('brass', box(min(0.05, W * 0.4), 0.10, zc - r - zb + 0.006, 0.0015), at=(0, 0, (zb + zc - r + 0.006) / 2), color=BRONZE)
        k.add('brass', box(min(0.075, W * 0.6), 0.13, 0.0045, 0.0015), at=(0, 0, zb + 0.00225), color=BRONZE)
        for s in (-1, 1):
            with k.frame(at=(0, s * 0.056, zb + 0.0045)):
                hw.screw(k, 0.003, 'flat', BRONZE, 'brass')
    elif v == 2:
        # oval bulkhead: the long axis follows the box
        a, b = W / 2 - 0.004, H / 2 - 0.004
        upright = b >= a
        ov = lambda f, n=40: [((a * f) * math.copysign(abs(math.cos(TAU * i / n)) ** 0.86, math.cos(TAU * i / n)), (b * f) * math.copysign(abs(math.sin(TAU * i / n)) ** 0.86, math.sin(TAU * i / n))) for i in range(n)]
        ring = lambda f, z: [(x, y, z) for x, y in ov(f)]
        dz = min(D * 0.36, 0.05)
        cast = lambda p, n: 0.90 + 0.14 * np.sin(p[:, 1] * 61 + p[:, 0] * 23) * np.sin(p[:, 0] * 47 - p[:, 1] * 9)
        k.add('paint', loft([ring(0.96, zb), ring(1.0, zb + 0.002), ring(1.0, zb + 0.012), ring(0.975, zb + 0.016), ring(0.925, zb + dz - 0.006), ring(0.925, zb + dz), ring(0.90, zb + dz + 0.003), ring(0.80, zb + dz + 0.003), ring(0.785, zb + dz - 0.002)], caps=False, sharp=32), color=col, vcol=cast)
        g = loft([ring(0.79, zb + dz - 0.002), ring(0.785, zb + dz + 0.012), ring(0.74, D / 2 - 0.028), ring(0.60, D / 2 - 0.014), ring(0.34, D / 2 - 0.0085), ring(0.02, D / 2 - 0.007)], sharp=80)
        # prismatic glass, lit from a lamp behind its middle
        def lit(p, _n):
            r2 = (p[:, 0] / a) ** 2 + (p[:, 1] / b) ** 2 * 1.0
            f = 0.30 + 0.95 * np.exp(-r2 * 2.6)
            return np.stack([f, f ** 1.1, f ** 1.3], 1)
        k.add('glow', g, color=tuple(WARM * 4.4), vcol=lit, cull=False)
        k.add('clear', loft([ring(0.80, zb + dz + 0.002), ring(0.795, zb + dz + 0.013), ring(0.75, D / 2 - 0.026), ring(0.61, D / 2 - 0.0125), ring(0.34, D / 2 - 0.007), ring(0.02, D / 2 - 0.0055)], sharp=80), color=(0.05, 0.05, 0.045), cull=False, crevice=0)
        # guard: ring, spine and ribs, cast in one piece
        k.add('paint', tube([(x, y, zb + dz + 0.006) for x, y in ov(0.845, 36)], 0.0052, 7, smooth=0, closed=True), color=col, vcol=cast)
        zt = D / 2 - 0.0042
        f = 0.845
        L, S = (b, a) if upright else (a, b)
        z0 = zb + dz + 0.006
        arch = lambda t, p, zz: z0 + (zz - z0) * (1 - abs(2 * t - 1) ** p) ** 0.38          # the bars follow the dome of the glass
        ts = [0.5 - 0.5 * math.cos(math.pi * i / 12) for i in range(13)]
        for q in (-0.46, 0.0, 0.46):
            c = math.sqrt(max(0, 1 - abs(q) ** (2 / 0.86))) ** 0.86 if q else 1.0
            p, m = (S * f * c, L * f * q), (-S * f * c, L * f * q)
            A, B = np.array(p if upright else p[::-1]), np.array(m if upright else m[::-1])
            k.add('paint', tube([(*(A * (1 - t) + B * t), arch(t, 5.0, zt - 0.007 * (abs(q) > 0))) for t in ts], 0.0040, 7, smooth=0, caps=None), color=col, vcol=cast)
        A, B = (np.array([0, L * f]), np.array([0, -L * f])) if upright else (np.array([L * f, 0]), np.array([-L * f, 0]))
        k.add('paint', tube([(*(A * (1 - t) + B * t), arch(t, 5.4, zt + 0.0012)) for t in ts], 0.0046, 7, smooth=0, caps=None), color=col, vcol=cast)
        for i in range(4):   # lugs with screws
            ang = (45 + 90 * i) * DEG
            x, y = a * 0.93 * math.copysign(abs(math.cos(ang)) ** 0.86, math.cos(ang)), b * 0.93 * math.copysign(abs(math.sin(ang)) ** 0.86, math.sin(ang))
            k.add('paint', cyl(0.0085, 0.008, seg=14, bevel=0.0015, bseg=1, axis='z'), at=(x * 0.985, y * 0.985, zb + dz * 0.72), color=col, vcol=cast)
            with k.frame(at=(x * 0.985, y * 0.985, zb + dz * 0.72 + 0.004)):
                hw.screw(k, 0.0040, 'pan', '#8a8f94')
    elif v == 3:
        # three stepped fans of fluted opal glass on a dark plinth
        hp = min(0.060, H * 0.18)
        with k.frame(at=(0, -H / 2, zb)):
            k.add('brass', prism([(-W * 0.16, 0), (W * 0.16, 0), (W * 0.23, hp * 0.35), (W * 0.23, hp), (-W * 0.23, hp), (-W * 0.23, hp * 0.35)], D * 0.60, 0.0015), at=(0, 0, D * 0.30), color=AGED)
            k.add('paint', box(W * 0.50, hp * 0.24, D * 0.72, 0.002), at=(0, hp * 1.06, D * 0.36), color=col)
            k.add('brass', box(W * 0.56, hp * 0.10, D * 0.80, 0.0015), at=(0, hp * 1.23, D * 0.40), color=AGED)
            y0, top = hp * 1.27, H
            for j, (fw, fh, z1) in enumerate(((1.0, 1.0, 0.40), (0.74, 0.80, 0.66), (0.46, 0.58, 0.92))):
                n = (7, 5, 3)[j]
                hh = (top - y0) * fh
                P = []
                m = n * 4
                for q in range(9):     # rows
                    f = q / 8
                    row = []
                    for i in range(m + 1):
                        u = i / m * 2 - 1
                        flute = 0.0028 * abs(math.sin(i / 4 * math.pi)) * (0.4 + 0.6 * f)
                        x = u * W / 2 * fw * (0.46 + 0.54 * f ** 0.8)
                        yy = y0 + hh * f * (1 - 0.14 * u * u * f)
                        z = D * z1 * (0.42 + 0.58 * f ** 0.7) * math.sqrt(max(0.0, 1 - (abs(u) ** 2.6) * 0.92)) + flute - 0.003
                        row.append((x, yy, max(0.004, z)))
                    P.append(row)
                g = sheet(np.array(P), sharp=70)
                yb, yt = y0 - H / 2, y0 + hh - H / 2
                groove = np.tile(np.array([0.62, 0.93, 1.0, 0.86] * n + [0.62]), 9)[g.lv]   # moulded flutes catch the light on one flank

                def lit(p, _n, yb=yb, yt=yt, j=j, groove=groove):
                    f = np.clip((p[:, 1] - yb) / (yt - yb), 0, 1)
                    q = (0.30 + 0.80 * np.exp(-((f - 0.12) / 0.40) ** 2) - 0.04 * j) * groove
                    return np.stack([q, q ** 1.12, q ** 1.4], 1)
                k.add('glow', g, color=tuple(WARM * 2.3), vcol=lit, cull=False)
                # polished upper edge
                k.add('brass', tube([(x, y, z) for x, y, z in P[-1][::2]], 0.0017, 6, smooth=0), color='#ffffff', cull=False, crevice=0)
            k.add('brass', box(W * 0.40, H * 0.5, 0.004, 0.001), at=(0, hp + H * 0.25, 0.002), color=AGED)
    elif v == 4:
        rp = min(0.042, W * 0.32)
        yp = -H * 0.12
        with k.frame(at=(0, yp, zb)):
            k.add('paint', lathe([(rp, 0), (rp, 0.012), (rp - 0.002, 0.014), (0, 0.014)], 34, sharp=30).rot(x=90), color=col)
            k.add('brass', cyl(0.0075, 0.020, seg=14, bevel=0.001, bseg=1, axis='z'), at=(0, 0, 0.022))
            k.add('brass', cyl(0.0045, 0.010, seg=10, bevel=0.0015, axis='z'), at=(0, -rp * 0.58, 0.018))   # toggle
        r = min(W * 0.40, D * 0.36, 0.062)
        L = min(r * 2.3, H * 0.42)
        tip = np.array([W * 0.07, H / 2 - L * 0.40 - 0.006, D / 2 - r * 1.32])
        a = np.array([0, yp, zb + 0.030])
        k.add('brass', tube(fillet([tuple(a), (0, yp + 0.012, zb + 0.040), tuple(tip - (0, 0, 0.012))], 0.02, 5), 0.0042, 10, smooth=0))
        k.add('brass', lathe(ball(0.0085, 8), 14, sharp=80), at=tuple(tip - (0, 0, 0.010)))
        # shade tilted down and a little to one side: drawn along −Y, then turned
        with k.frame(at=tuple(tip), rot=(-26, 18, 10)):
            pr = [(r, -L * 0.62), (r, -L * 0.60), (r * 0.42, L * 0.16), (r * 0.36, L * 0.22), (r * 0.36, L * 0.33), (r * 0.30, L * 0.38), (0.0, L * 0.38)]
            k.add('paint', lathe(pr, 34, sharp=30), color=col)
            k.add('glow', lathe([(0.004, L * 0.20), (r * 0.40, L * 0.13), (r - 0.0022, -L * 0.60)], 34, sharp=80), color=(1, 1, 1), vcol=inner_light(1.8, WARM, 0.35), cull=False)
            k.add('paint', torus(r - 0.0008, 0.0016, 34, 6), at=(0, -L * 0.62, 0), color=col, cull=False)
            bulb(k, r * 0.40, at=(0, -L * 0.22, 0), look=8.0, neck=0.03)
            for q in range(3):
                k.add('brass', lathe([(r * 0.372, 0), (r * 0.385, 0.0010), (r * 0.372, 0.002)], 26, sharp=30), at=(0, L * (0.245 + 0.03 * q), 0), cull=False)
    else:
        # picture light: the lamp hides in a trough at the front and looks back at the wall
        L = W
        r = min(0.026, H * 0.18)
        zc, yc = D / 2 - r - 0.001, H / 2 - r - 0.004
        prof = [(r * math.cos(t * DEG), r * math.sin(t * DEG)) for t in np.linspace(-62, 196, 16)]
        prof += [((r - 0.0014) * math.cos(t * DEG), (r - 0.0014) * math.sin(t * DEG)) for t in np.linspace(196, -62, 16)]
        k.add('brass', prism([(-x, y) for x, y in prof], L - 0.004, 0.0).rot(y=-90), at=(0, yc, zc), grain='x', cull=False)
        for s in (-1, 1):
            k.add('brass', cyl(r, 0.0020, seg=28, bevel=0.0006, bseg=1, axis='x'), at=(s * (L / 2 - 0.001), yc, zc))
            k.add('brass', cyl(0.0045, 0.003, seg=10, bevel=0.001, bseg=1, axis='x'), at=(s * (L / 2 + 0.001), yc, zc))
        k.add('glow', cyl(r * 0.50, L - 0.016, seg=10, axis='x'), at=(0, yc - r * 0.12, zc), color=tuple(WARM * 7.5), cull=False)
        k.add('paint', box(L * 0.94, 0.0022, 0.0004), at=(0, yc + r * 0.30, zc + r * 0.955), color=col, cull=False, crevice=0)
        pw, ph = min(0.12, L * 0.35), min(0.052, H * 0.42)
        yp = -H / 2 + ph / 2 + 0.004
        k.add('brass', prism(rrect(pw, ph, 0.008, 4), 0.008, 0.0018, 2), at=(0, yp, zb + 0.004))
        for s in (-1, 1):
            with k.frame(at=(s * (pw / 2 - 0.012), yp, zb + 0.008)):
                hw.screw(k, 0.0028, 'flat', AGED, 'brass')
        for s in ((-1, 1) if L > 0.42 else (0,)):
            x0, x1 = s * pw * 0.26, s * L * 0.20
            P = fillet([(x0, yp, zb + 0.008), (x0, yp + 0.004, zb + 0.035), (x1, yc + r + 0.012, zc - r * 1.1 - 0.03), (x1, yc + r * 0.62, zc - r * 0.80)], 0.03, 6)
            k.add('brass', tube(P, 0.0038, 9, smooth=0, caps=None))
            k.add('brass', cyl(0.0065, 0.010, seg=12, bevel=0.001, bseg=1), at=(x1, yc + r * 0.80, zc - r * 0.78), rot=(-40, 0, 0))
        flex(k, [(pw * 0.36, yp - ph / 2 + 0.004, zb + 0.004), (pw * 0.38, yp - ph / 2 - 0.002, zb + 0.004)], 0.0024)


# ═════════════════════════════ exit sign ═════════════════════════════

def _running_man(k: Kit, s: float, at, color: Col, flip=1) -> None:
    """Somebody leaving a meeting early: body of round-ended strokes and a doorway (height s)."""
    def stroke(pts, t):
        p = catmull(np.column_stack([np.array(pts, float) * s * (flip, 1), np.zeros(len(pts))]), 4) if len(pts) > 2 else np.column_stack([np.array(pts, float) * s * (flip, 1), np.zeros(len(pts))])
        d = np.gradient(p[:, :2], axis=0)
        d /= np.linalg.norm(d, axis=1, keepdims=True)
        n = np.stack([-d[:, 1], d[:, 0]], 1) * t * s / 2
        cap = lambda c, a: [(c[0] + t * s / 2 * math.cos(a + q * DEG), c[1] + t * s / 2 * math.sin(a + q * DEG)) for q in (-60, -30, 0, 30, 60)]
        o = [tuple(q) for q in p[:, :2] - n] + cap(p[-1], math.atan2(d[-1][1], d[-1][0])) + [tuple(q) for q in (p[:, :2] + n)[::-1]] + cap(p[0], math.atan2(-d[0][1], -d[0][0]))
        return prism(o, 0.0002).drop('nz')
    gs = [prism(ellipse(0.17 * s, 0.17 * s, 16), 0.0002).drop('nz').move(0.10 * s * flip, 0.40 * s, 0),
          stroke([(0.05, 0.24), (-0.01, 0.10), (-0.05, -0.06)], 0.17), stroke([(-0.03, -0.07), (0.16, -0.16), (0.10, -0.42)], 0.105), stroke([(-0.06, -0.08), (-0.13, -0.27), (-0.38, -0.31)], 0.10),
          stroke([(0.05, 0.25), (0.22, 0.12), (0.34, 0.20)], 0.075), stroke([(0.00, 0.25), (-0.18, 0.20), (-0.26, 0.04)], 0.075)]
    for i, g in enumerate(gs):
        k.add('glow', g.move(z=0.0003 + i * 0.00002), at, color=color, cull=False)


def exit_face(k: Kit, w: float, h: float, at, flip=1, word=True, look=1.0) -> None:
    """Lit green panel with the pictogram; a level's `label` covers it."""
    with k.frame(at=at):
        def lit(p, _n):
            return 0.80 + 0.28 * np.cos(np.clip(np.abs(p[:, 0]) / w, 0, 0.5) * 2.2)
        k.add('glow', plane(w, h, 6, 1), color=(0.0025 * look, 0.175 * look, 0.056 * look), vcol=lit, cull=False)
        white = (0.80 * look, 0.92 * look, 0.83 * look)
        dw, dh, t = h * 0.40, h * 0.74, h * 0.045
        xd = flip * (-w * 0.5 + h * 0.98)
        k.add('glow', prism(rrect(dw, dh, 0), 0.0002, holes=[rrect(dw - 2 * t, dh - 2 * t, 0)]).drop('nz'), at=(xd, 0, 0.0002), color=white, cull=False)
        _running_man(k, h * 0.66, (xd - flip * h * 0.44, -h * 0.02, 0.0002), white, flip)
        a = h * 0.17
        xa = xd + flip * h * 0.56
        o = [(-a * 0.9, -a * 0.26), (a * 0.05, -a * 0.26), (a * 0.05, -a * 0.72), (a * 0.95, 0), (a * 0.05, a * 0.72), (a * 0.05, a * 0.26), (-a * 0.9, a * 0.26)]
        k.add('glow', prism([(x * flip, y) for x, y in o], 0.0002).drop('nz'), at=(xa, 0, 0.0002), color=white, cull=False)
        if word and w > h * 2.35:
            g, tw = set_type('EXIT', 'sans', 0.03, 1.04, 2)
            q = min(h * 0.24, (w - h * 2.02) / tw)
            k.add('glow', g.scale(q, q, 1).move(-tw * q / 2, -q / 2, 0), at=((xa + flip * a * 1.35 + flip * w / 2) / 2, 0, 0.0003), color=white, cull=False)
        k.decal('', w, h, at=(0, 0, 0.0012), color=(0.42, 0.42, 0.42), label='exit')


@kind('exitSign', budget=3500, hangs=True)
def exit_sign(k: Kit) -> None:
    """Lit faces work without a texture; a level's `label` replaces the face (style 'exit').

    0 light box: slim aluminium frame, green face           101, 102, 109, 110
    1 edge-lit glass blade under a brushed bar              108, 109, 110, 106 vault
    2 cast brass box with a pierced green glass             105, 106 lobby
    3 guarded emergency fitting with two lamps on ears      103, 104, 107
    `color`: housing of 0 and 3."""
    v = k.v % 4
    W, H = k.w, k.h
    D = min(k.d, 0.09)
    zb = -k.d / 2
    zf = zb + D
    k.gap = 0.05
    col = k.accent('#e9e7e0', '#c9ced4', '#8a7046', '#d8b23c')
    GREEN = (0.012, 0.55, 0.19)
    if v == 0:
        k.add('paint', prism(rrect(W, H, 0.007, 4), D - 0.004, 0.0016, 2, holes=[rrect(W - 0.020, H - 0.020, 0.003, 3)]), at=(0, 0, zb + (D - 0.004) / 2 + 0.002), color=col)
        k.add('paint', box(W - 0.012, H - 0.012, 0.003), at=(0, 0, zb + 0.0018), color=col)
        fw, fh = W - 0.021, H - 0.021
        exit_face(k, fw, fh, (0, 0, zf - 0.0055))
        for s in (-1, 1):
            with k.frame(at=(s * (W / 2 + 0.0002), 0, zb + D * 0.45), rot=(0, 90 * s, 0)):
                hw.screw(k, 0.003, 'flat')
        # hairline seam between lid and housing, test button
        k.add('plastic', prism(rrect(W + 0.0004, H + 0.0004, 0.007, 4), 0.0008, holes=[rrect(W - 0.004, H - 0.004, 0.005, 4)]), at=(0, 0, zb + D * 0.34), color='#4a4d50', cull=False, crevice=0)
        with k.frame(at=(W * 0.36, -H / 2 - 0.0002, zb + D * 0.6), rot=(90, 0, 0)):
            k.add('plastic', cyl(0.0035, 0.0016, seg=10, axis='z', caps='top'), at=(0, 0, 0.0006), color='#c9463a')
            k.add('glow', disc(0.0015, 8, 'z'), at=(0.012, 0, 0.0006), color=(0.1, 1.6, 0.3), cull=False)
    elif v == 1:
        hb, db = 0.034, min(D, 0.045)
        k.add('metal', box(W, hb, db, 0.0025, 2), at=(0, H / 2 - hb / 2, zb + db / 2), color=col, grain='x')
        k.add('plastic', box(W - 0.03, 0.004, 0.010), at=(0, H / 2 - hb - 0.0008, zb + db * 0.5), color='#15171a')
        gh = H - hb - 0.001
        zc = zb + db * 0.5
        # blade: clear glass, light caught in the bevelled edges and in the engraving
        k.add('clear', box(W - 0.040, gh, 0.006), at=(0, -H / 2 + gh / 2 + 0.0005, zc), color=(0.03, 0.10, 0.06), cull=False, crevice=0)
        for a, b, w_, h_ in ((0, -H / 2 + 0.0012, W - 0.040, 0.0014), (-(W - 0.040) / 2 + 0.0008, -hb / 2, 0.0014, gh), ((W - 0.040) / 2 - 0.0008, -hb / 2, 0.0014, gh)):
            k.add('glow', box(w_, h_, 0.0062), at=(a, b, zc), color=(0.10, 1.9, 0.75), cull=False)
        exit_face(k, W - 0.056, gh - 0.018, (0, -H / 2 + gh / 2, zc + 0.0034), -1)
        for s in (-1, 1):
            k.add('metal', cyl(0.0065, 0.003, seg=16, bevel=0.0008, bseg=1, axis='z'), at=(s * (W / 2 - 0.036), H / 2 - hb - 0.010, zc + 0.0045), color=col)
            with k.frame(at=(s * W * 0.40, H / 2 - hb / 2, zb + db)):
                hw.screw(k, 0.0026, 'flat')
    elif v == 2:
        rim = 0.016
        k.add('brass', prism(rrect(W, H, 0.004, 3), D * 0.72, 0.0022, 2, holes=[rrect(W - 2 * rim, H - 2 * rim, 0.002, 2)]), at=(0, 0, zb + D * 0.36), color=AGED)
        for f, w_, z_ in ((0, 0.007, D * 0.74), (1, 0.004, D * 0.80)):   # stepped bezel
            o = f * 0.005 + 0.002
            k.add('brass', prism(rrect(W - 2 * o, H - 2 * o, 0.003, 3), 0.004, 0.0012, 1, holes=[rrect(W - 2 * o - 2 * w_, H - 2 * o - 2 * w_, 0.002, 2)]), at=(0, 0, zb + z_), color=AGED)
        zg = zb + D * 0.60
        def lit(p, _n):
            f = np.exp(-(p[:, 0] / (W * 0.42)) ** 2) * (0.75 + 0.5 * np.clip(p[:, 1] / H + 0.5, 0, 1))
            return 0.35 + 0.75 * f
        k.add('glow', plane(W - 2 * rim, H - 2 * rim, 8, 3), at=(0, 0, zg), color=tuple(np.array(GREEN) * 0.42), vcol=lit, cull=False)
        k.decal('', W - 2 * rim, H - 2 * rim, at=(0, 0, zg + 0.0012), color=(0.42, 0.42, 0.42), label='exit')
        gl, tw = set_type('EXIT', 'retro', 0.035, 1.18, 4)
        h_ = min(H * 0.46, (W * 0.62) / tw)
        k.add('glow', gl.scale(h_, h_, 1).move(-tw * h_ / 2, -h_ / 2, 0), at=(0, 0, zg + 0.0006), color=(0.92, 0.85, 0.66), cull=False)
        k.add('clear', plane(W - 2 * rim, H - 2 * rim), at=(0, 0, zg + 0.004), color=(0.035, 0.05, 0.04), cull=False, crevice=0)
        for sx in (-1, 1):
            for sy in (-1, 1):
                with k.frame(at=(sx * (W / 2 - 0.0062), sy * (H / 2 - 0.0062), zb + D * 0.74 + 0.0024)):
                    hw.screw(k, 0.0024, 'pan', AGED, 'brass')
            k.add('brass', box(0.003, H * 0.30, 0.010, 0.001, 1), at=(sx * (W / 2 + 0.0012), 0, zb + D * 0.35), color=AGED)
        for i in range(5):
            k.add('plastic', box(W * 0.05, 0.0006, D * 0.34), at=((i - 2) * W * 0.09, H / 2 + 0.0001, zb + D * 0.36), color='#0b0c0e', cull=False, crevice=0)
    else:
        ear = min(0.075, W * 0.19)
        bw = W - 2 * ear
        hb = H * 0.86
        k.add('paint', soft.pad(bw, hb, D * 0.62, 0.010, puff=0.0, res=0.2).shade(sharp=50), at=(0, 0, zb + D * 0.31), color=col)
        zf = zb + D * 0.62
        k.add('plastic', prism(rrect(bw - 0.012, hb - 0.012, 0.006, 3), 0.004, 0.001, 1, holes=[rrect(bw - 0.030, hb - 0.030, 0.003, 2)]), at=(0, 0, zf + 0.0015), color='#1a1b1d')
        exit_face(k, bw - 0.031, hb - 0.031, (0, 0, zf + 0.0002), word=False)
        for s in (-1, 1):   # emergency lamps on swivels
            s * (W / 2 - ear / 2)
            k.add('paint', box(ear * 0.7, 0.018, 0.016, 0.003, 1), at=(s * (bw / 2 + ear * 0.22), -hb * 0.12, zb + D * 0.32), color='#2a2d32')
            r = min(ear * 0.52, H * 0.30)
            with k.frame(at=(s * (W / 2 - r - 0.0005), hb * 0.02, zb + D * 0.45), rot=(14, s * 20, 0)):
                k.add('paint', lathe([(0, -0.030), (r * 0.5, -0.029), (r * 0.92, -0.012), (r, 0.004), (r, 0.013), (r * 0.9, 0.015), (r * 0.84, 0.011)], 24, sharp=28).rot(x=90), color='#2a2d32')
                k.add('chrome', lathe([(r * 0.86, 0.012), (r * 0.58, -0.002), (0.004, -0.010)], 22, sharp=80).rot(x=90), color='#c9ced4', cull=False)
                k.add('glow', lathe(ball(r * 0.24, 5), 10, sharp=80), at=(0, 0, 0.002), color=(1.0, 0.92, 0.78), cull=False)
                k.add('clear', disc(r * 0.88, 20, 'z'), at=(0, 0, 0.0122), color=(0.05, 0.05, 0.05), cull=False, crevice=0)
        # wire guard over the face
        zo = zb + k.d - 0.003
        for i in range(4):
            y = (i - 1.5) * hb * 0.27
            P = fillet([(-bw / 2 + 0.004, y, zf - 0.006), (-bw / 2 + 0.004, y, zo), (bw / 2 - 0.004, y, zo), (bw / 2 - 0.004, y, zf - 0.006)], 0.010, 3)
            k.add('metal', tube(P, 0.0016, 6, smooth=0, caps=None), color='#c3c8cd', cull=False, crevice=0)
        for x in (-bw * 0.24, bw * 0.24):
            P = fillet([(x, hb / 2 - 0.004, zf - 0.006), (x, hb / 2 - 0.004, zo - 0.0030), (x, -hb / 2 + 0.004, zo - 0.0030), (x, -hb / 2 + 0.004, zf - 0.006)], 0.010, 3)
            k.add('metal', tube(P, 0.0016, 6, smooth=0, caps=None), color='#c3c8cd', cull=False, crevice=0)
        flex(k, [(bw * 0.38, hb / 2 - 0.004, zb + 0.014), (bw * 0.38, H / 2, zb + 0.014)], 0.0062, '#3a3f46', 'rubber', 2, 8)
        k.add('rubber', cyl(0.010, 0.012, seg=12, bevel=0.002, bseg=1), at=(bw * 0.38, hb / 2 + 0.004, zb + 0.014), color=C.rubber)


# ═════════════════════════════ vent grille ═════════════════════════════

@kind('ventGrille', budget=6500, hangs=True)
def vent_grille(k: Kit) -> None:
    """Flattest along y = ceiling (faces down), flattest along z = wall (faces +z).

    0 four-way ceiling cone / wall louvre                   101 – 110, painted like its surface (`color`)
    1 swirl diffuser / bar grille with a frame              107, 108, 110
    2 round disc valve row / steel floor-type grating       104, 103
    3 cast brass lattice with flowers of quarter circles    105, 106, 109
    `color` tints 0, 1, 2."""
    v = k.v % 4
    flat = k.h <= k.d and k.h <= k.w
    A, B, T = (k.w, k.d, k.h) if flat else (k.w, k.h, k.d)
    col = k.accent('#efece4', '#e9e7e0', '#8f959b', '#c9a55c')
    k.gap = 0.04   # flush with its surface, however thick the box is
    # drawn in the XY plane, front +Z, back at z = −T/2
    with k.frame(rot=(90, 0, 0)) if flat else k.frame():
        zb = -T / 2
        void = lambda w, h, z=0.0006: k.add('plastic', plane(w, h), at=(0, 0, zb + z), color='#050607', cull=False, crevice=0)
        if v == 0 and flat:
            m = min(A, B)
            nc = 4 if m > 0.45 else 3
            k.add('paint', prism(rrect(A, B, 0.003, 2), 0.0035, 0.0008, 1, holes=[rrect(A - 0.07, B - 0.07, 0.002, 1)]), at=(0, 0, zb + 0.0018), color=col)
            void(A - 0.066, B - 0.066)
            for i in range(nc):     # nested pyramids of folded sheet
                f0 = 1 - (i + 0.0) / (nc + 0.35)
                f1 = f0 - 0.74 / (nc + 0.35)
                a0, b0, a1, b1 = (A - 0.074) * f0, (B - 0.074) * f0, (A - 0.074) * f1, (B - 0.074) * f1
                z0, z1 = zb + 0.004 + (T - 0.012) * (0.25 + 0.75 * i / max(1, nc - 1)) * 0.98 + 0.004, zb + 0.004
                rr = lambda a, b, z: [(x, y, z) for x, y in rrect(a, b, 0.004, 1)]
                g = loft([rr(a1, b1, z1), rr(a0 - 0.0025, b0 - 0.0025, z0)], caps=False, sharp=30)
                g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
                k.add('paint', g, color=col, cull=False)
                g = loft([rr(a0 - 0.0025, b0 - 0.0025, z0), rr(a0, b0, z0 - 0.0008), rr(a0, b0, z0 - 0.007)], caps=False, sharp=30)
                k.add('paint', g if (g.face_normals()[0] * (g.v[g.lv[g.ls]] * (1, 1, 0))).sum() > 0 else g.flip(), color=col, cull=False)
            a0, b0 = (A - 0.074) * 0.14, (B - 0.074) * 0.14
            k.add('paint', box(a0, b0, 0.002, 0.0008, 1), at=(0, 0, T / 2 - 0.0035), color=col)
            with k.frame(at=(0, 0, T / 2 - 0.0025)):
                hw.screw(k, 0.004)
        elif v == 0:
            fr = min(0.032, min(A, B) * 0.12)
            k.add('paint', prism(rrect(A, B, 0.003, 2), 0.005, 0.0014, 2, holes=[rrect(A - 2 * fr, B - 2 * fr, 0.001, 1)]), at=(0, 0, zb + 0.0025), color=col)
            void(A - 2 * fr + 0.004, B - 2 * fr + 0.004)
            n = max(3, round((B - 2 * fr) / 0.020))
            p = (B - 2 * fr) / n
            for i in range(n):
                y = -B / 2 + fr + (i + 0.55) * p
                q = [(-0.002, p * 0.44), (0.0, p * 0.46), (min(T * 0.72, 0.017), -p * 0.30), (min(T * 0.72, 0.017), -p * 0.50), (min(T * 0.72, 0.017) - 0.0012, -p * 0.50), (min(T * 0.72, 0.017) - 0.0014, -p * 0.32)]
                k.add('paint', prism(q, A - 2 * fr + 0.002).rot(y=-90), at=(0, y, zb + 0.002), color=col, grain='z', crevice=0.8)
            for m in range(1, max(1, round(A / 0.45))):
                k.add('paint', box(0.003, B - 2 * fr, 0.010), at=(-A / 2 + A * m / max(1, round(A / 0.45)), 0, zb + 0.007), color=col)
            for sx in (-1, 1):
                for sy in ((-1, 1) if B > 0.2 else (0,)):
                    with k.frame(at=(sx * (A / 2 - fr / 2), sy * (B / 2 - fr / 2), zb + 0.005)):
                        hw.screw(k, 0.0036)
        elif v == 1 and flat:
            R = min(A, B) / 2
            k.add('paint', prism(rrect(A, B, 0.003, 2), 0.004, 0.001, 1, holes=[[(R * 0.86 * math.cos(TAU * i / 40), R * 0.86 * math.sin(TAU * i / 40)) for i in range(40)]]), at=(0, 0, zb + 0.002), color=col)
            k.add('plastic', disc(R * 0.87, 36, 'z'), at=(0, 0, zb + 0.0006), color='#050607', cull=False, crevice=0)
            n = 24
            for i in range(n):    # radial blades, each pitched
                P = [[(r * R, s * 0.030 * R / 0.3 * (0.35 + 0.75 * r), zb + 0.005 + (0.010 if s < 0 else 0.0)) for r in (0.26, 0.55, 0.835)] for s in (-1, 1)]
                k.add('paint', sheet(np.array(P), sharp=60).rot(z=360 * i / n), color=col, cull=False)
            for r0, r1, z in ((R * 0.83, R * 0.90, 0.007), (0.0, R * 0.27, 0.012)):
                k.add('paint', lathe([(r0, 0), (r0, z * 0.6), (r0 + 0.004, z), (r1 - 0.004, z), (r1, z * 0.6), (r1, 0)] [::-1] if r0 else [(r1, 0), (r1, z * 0.6), (r1 - 0.005, z), (0, z)], 40, sharp=30).rot(x=90), at=(0, 0, zb + 0.002), color=col)
            with k.frame(at=(0, 0, zb + 0.014)):
                hw.screw(k, 0.0045)
        elif v == 1:
            fr = 0.014
            k.add('metal', prism(rrect(A, B, 0.002, 1), T * 0.55, 0.0012, 1, holes=[rrect(A - 2 * fr, B - 2 * fr, 0.001, 1)]), at=(0, 0, zb + T * 0.275), color=col, grain='x')
            void(A - 2 * fr + 0.002, B - 2 * fr + 0.002)
            n = max(4, round((B - 2 * fr) / 0.0125))
            for i in range(n):
                y = -B / 2 + fr + (i + 0.5) * (B - 2 * fr) / n
                k.add('metal', box(A - 2 * fr + 0.002, 0.0032, T * 0.42, 0.0006, 1), at=(0, y, zb + T * 0.29), color=col, grain='x')
            for x in np.linspace(-A / 2, A / 2, max(2, round(A / 0.25)) + 1)[1:-1]:
                k.add('metal', cyl(0.0028, B - 2 * fr, seg=7, caps='none'), at=(x, 0, zb + T * 0.12), color='#7c8288')
        elif v == 2:
            fr = 0.028
            k.add('steel', prism(rrect(A, B, 0.004, 2), 0.006, 0.0012, 1, holes=[rrect(A - 2 * fr, B - 2 * fr, 0.002, 1)]), at=(0, 0, zb + 0.003), color=col.shade(1.4))
            void(A - 2 * fr + 0.004, B - 2 * fr + 0.004)
            nx, ny = max(2, round((A - 2 * fr) / 0.034)), max(2, round((B - 2 * fr) / 0.034))
            h = min(T * 0.6, 0.02)
            for i in range(1, nx):
                k.add('steel', box(0.003, B - 2 * fr, h), at=(-A / 2 + fr + (A - 2 * fr) * i / nx, 0, zb + 0.002 + h / 2), color=col.shade(1.3), crevice=0.6)
            for j in range(1, ny):
                k.add('steel', box(A - 2 * fr, 0.0022, h * 0.7), at=(0, -B / 2 + fr + (B - 2 * fr) * j / ny, zb + 0.002 + h * 0.45), color=col.shade(1.2), crevice=0.6)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    with k.frame(at=(sx * (A / 2 - fr / 2), sy * (B / 2 - fr / 2), zb + 0.006)):
                        hw.screw(k, 0.0055, 'hex', '#8a8f94')
        else:
            fr = min(0.030, min(A, B) * 0.14)
            k.add('brass', prism(rrect(A, B, 0.003, 2), 0.007, 0.0022, 2, holes=[rrect(A - 2 * fr, B - 2 * fr, 0.001, 1)]), at=(0, 0, zb + 0.0035), color=AGED)
            k.add('brass', prism(rrect(A - fr * 0.9, B - fr * 0.9, 0.002, 1), 0.003, 0.0010, 1, holes=[rrect(A - fr * 0.9 - 0.007, B - fr * 0.9 - 0.007, 0.001, 1)]), at=(0, 0, zb + 0.0082), color=AGED)
            void(A - 2 * fr + 0.004, B - 2 * fr + 0.004)
            w, h = A - 2 * fr, B - 2 * fr
            nx, ny = min(9, max(1, round(w / 0.092))), min(9, max(1, round(h / 0.092)))
            cx, cy = w / nx, h / ny
            t = 0.0042
            z = zb + 0.0045
            gs = []
            for j in range(ny):
                for i in range(nx):
                    x, y = -w / 2 + (i + 0.5) * cx, -h / 2 + (j + 0.5) * cy
                    for q in range(4):   # quarter circles meet in a four-leaved flower
                        s = [(1, 1), (-1, 1), (-1, -1), (1, -1)][q]
                        c = (s[0] * cx / 2, s[1] * cy / 2)
                        a0 = math.degrees(math.atan2(-s[1], -s[0])) - 45
                        o = [(c[0] + (cx / 2 + t / 2) * math.cos((a0 + 90 * e / 5) * DEG), c[1] + (cy / 2 + t / 2) * math.sin((a0 + 90 * e / 5) * DEG)) for e in range(6)]
                        n_ = [(c[0] + (cx / 2 - t / 2) * math.cos((a0 + 90 * e / 5) * DEG), c[1] + (cy / 2 - t / 2) * math.sin((a0 + 90 * e / 5) * DEG)) for e in range(6)]
                        gs.append(prism(o + n_[::-1], 0.005).drop('nz').move(x, y, z))
                    gs.append(cyl(0.0062, 0.006, seg=10, axis='z', caps='top').move(x, y, z + 0.0004)._like(uv=None))
            k.add('brass', join([g._like(uv=None) for g in gs]).shade(sharp=30), color=AGED, crevice=0.6)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    with k.frame(at=(sx * (A / 2 - fr * 0.42), sy * (B / 2 - fr * 0.42), zb + 0.007)):
                        hw.screw(k, 0.0034, 'flat', AGED, 'brass')


# ═════════════════════════════ picture frame ═════════════════════════════

PAL = {  # ground, then the inks
    'sun': ('#efe4cf', '#d9593a', '#e2a53a', '#23666a', '#1f2a3a', '#d9c3a0'),
    'sea': ('#e9e4d6', '#1f5a63', '#79aaa4', '#e08a5b', '#182634', '#c9b894'),
    'rose': ('#f0dfd2', '#8c2f3c', '#d9776a', '#2c3f63', '#3a2530', '#e2b49c'),
    'moss': ('#e8e2cf', '#46603c', '#a3a85c', '#c0663a', '#26302a', '#cfc39b'),
}


def art_shapes(design: int, w: float, h: float, r, accent: Color | None = None) -> 'Print':
    """Original abstract prints. `r(a, b)` = seeded random; `accent` replaces the first ink."""
    m = min(w, h)
    P = PAL[('sun', 'sea', 'rose', 'moss', 'sun', 'sea', 'rose', 'moss')[design % 8]]
    ink = [accent if accent is not None else P[1], *P[2:]]
    p = Print(w, h, P[0])
    if design == 0:      # arches: three generations of a doorway, one sun
        base = -h / 2 + m * 0.14
        for i, (x, rr, c) in enumerate(((-w * 0.16, m * 0.36, ink[0]), (w * 0.20, m * 0.25, ink[2]), (-w * 0.02, m * 0.15, ink[1]))):
            top = h * (0.12, -0.02, -0.16)[i]
            for j in range(4 - i):
                q = rr * (1 - j * 0.24)
                p.add([(x - q, base)] + [(x + q * math.cos(a * DEG), top + q * math.sin(a * DEG)) for a in range(180, -1, -9)] + [(x + q, base)], c if j % 2 == 0 else P[0])
        p.disc(w * 0.24, h * 0.32, m * 0.095, ink[1])
        p.rect(-w / 2, -h / 2, w / 2, base, ink[3])
        p.line([(-w * 0.42, base - m * 0.05), (w * 0.30, base - m * 0.05)], m * 0.006, P[0])
    elif design == 1:    # vanishing point: squares that shrink towards a corner nobody agreed on
        n = 9
        for i in range(n):
            f = 0.86 ** i
            cx, cy = w * 0.17 * (1 - f), h * 0.20 * (1 - f)
            p.rect(cx - w * 0.44 * f, cy - h * 0.45 * f, cx + w * 0.44 * f, cy + h * 0.45 * f, (ink[0], P[0], ink[3], P[0], ink[1], P[0], ink[2], P[0], ink[3])[i], r=m * 0.03 * f)
        c = (w * 0.17, h * 0.20)
        p.disc(c[0] * 0.97, c[1] * 0.97, m * 0.045, ink[0])
    elif design == 2:    # balanced stones
        y = -h * 0.40
        p.rect(-w / 2, -h / 2, w / 2, y, ink[4])
        for i, (rx, ry, c) in enumerate(((0.36, 0.100, ink[3]), (0.27, 0.085, ink[0]), (0.31, 0.070, ink[1]), (0.17, 0.075, ink[2]), (0.21, 0.050, ink[3]), (0.10, 0.055, ink[0]))):
            x = r(-0.05, 0.05) * w
            t = r(-5, 5) * DEG
            q = [(x + rx * w * math.copysign(abs(math.cos(a)) ** 0.82, math.cos(a)), ry * h * math.copysign(abs(math.sin(a)) ** 0.82, math.sin(a))) for a in np.linspace(0, TAU, 45)[:-1]]
            q = [(a * math.cos(t) - b * math.sin(t), y + ry * h + a * math.sin(t) + b * math.cos(t)) for a, b in q]
            p.add(q, c)
            y += ry * h * 1.965
        p.disc(-w * 0.27, h * 0.33, m * 0.055, ink[0])
    elif design == 3:    # folded landscape in bands
        xs = np.linspace(-w / 2, w / 2, 41)
        p.disc(w * 0.18, h * 0.22, m * 0.16, ink[1])
        ph = r(0, 6.28)
        for i, c in enumerate((ink[4], ink[1], ink[2], ink[0], ink[0].shade(0.72) if isinstance(ink[0], Color) else ink[0], ink[3])):
            y0 = h * (0.15 - 0.108 * i)
            am, fr = m * r(0.030, 0.055), r(0.7, 1.3)
            ys = y0 + am * np.sin(xs / w * TAU * fr + ph + 1.9 * i) + am * 0.35 * np.sin(xs / w * TAU * 2.3 * fr + ph * 2 + i)
            p.add([(-w / 2, -h / 2), *zip(xs, ys), (w / 2, -h / 2)], c)
    elif design == 4:    # a river of lanes that never merge
        wide = w > h                     # they run along the longer side
        w, h = min(w, h), max(w, h)
        at = (lambda x, y: (y, x)) if wide else (lambda x, y: (x, y))
        n, gap = 9, w * 0.088
        ph = r(-0.3, 0.3)
        p.disc(*at(w * 0.24, h * 0.27), m * 0.15, ink[1])
        for i in range(n):
            x0 = -w * 0.62 + i * gap
            ys = np.linspace(-h * 0.46, h * 0.46, 15)
            t = ys / h
            xs = x0 + w * 0.24 * np.sin(t * 4.4 + ph) + w * 0.18 * (t + 0.5) + gap * 0.9 * i * 0.10 * np.sin(t * 3.0)
            pts = [at(float(x), float(y)) for x, y in zip(xs, ys) if abs(x) < w * 0.455]
            if len(pts) > 4:
                p.line(pts, gap * (0.60, 0.34, 0.60, 0.22, 0.60, 0.34, 0.60, 0.22, 0.60)[i], (ink[3], ink[2], ink[0], ink[3], ink[2], ink[0], ink[1], ink[3], ink[2])[i], smooth=4)
        p.disc(*at(-w * 0.30, -h * 0.30), m * 0.045, ink[0])
    elif design == 5:    # quarter-round tiles
        nx, ny = max(2, round(w / (m / 3))), max(2, round(h / (m / 3)))
        mg = m * 0.05
        cx, cy = (w - 2 * mg) / nx, (h - 2 * mg) / ny
        for j in range(ny):
            for i in range(nx):
                x0, y0 = -w / 2 + mg + i * cx, -h / 2 + mg + j * cy
                c0, c1 = ink[int(r(0, 4))], ink[int(r(0, 4))]
                k_ = int(r(0, 5))
                p.rect(x0, y0, x0 + cx, y0 + cy, (P[0], ink[4], ink[3], P[0], ink[4])[k_])
                sx, sy = int(r(0, 2)), int(r(0, 2))
                ox, oy = x0 + cx * sx, y0 + cy * sy
                a0 = {(0, 0): 0, (1, 0): 90, (1, 1): 180, (0, 1): 270}[(sx, sy)]
                q = lambda f: [(ox, oy)] + [(ox + cx * f * math.cos((a0 + t) * DEG), oy + cy * f * math.sin((a0 + t) * DEG)) for t in range(0, 91, 9)]
                p.add(q(0.985), c0)
                if k_ > 1:
                    p.add(q(0.55), c1 if c1 is not c0 else P[0])
    return p


def portrait(w: float, h: float, accent: Color | None) -> 'Print':
    """The founder, drawn from the wrong distance: an enormous suit and a very small head."""
    p = Print(w, h, '#3a4a42')
    m = w
    p.disc(0, h * 0.10, m * 0.46, '#4d6156')
    p.add([(-w / 2, -h / 2), (-w / 2, -h * 0.20), (-w * 0.36, -h * 0.03), (-w * 0.09, h * 0.125), (w * 0.09, h * 0.125), (w * 0.36, -h * 0.03), (w / 2, -h * 0.20), (w / 2, -h / 2)], '#1c2430')
    p.add([(-w * 0.085, h * 0.13), (0, -h * 0.30), (w * 0.085, h * 0.13)], '#ece4d3')
    p.add([(-w * 0.085, h * 0.13), (-w * 0.15, h * 0.03), (-w * 0.10, -h * 0.01), (-w * 0.12, -h * 0.03), (0, -h * 0.33), (0, -h * 0.30)], '#273244')
    p.add([(w * 0.085, h * 0.13), (w * 0.15, h * 0.03), (w * 0.10, -h * 0.01), (w * 0.12, -h * 0.03), (0, -h * 0.33), (0, -h * 0.30)], '#273244')
    p.add([(-w * 0.018, h * 0.10), (w * 0.018, h * 0.10), (w * 0.034, -h * 0.17), (0, -h * 0.23), (-w * 0.034, -h * 0.17)], accent or '#a8402f')
    p.add([(-w * 0.026, h * 0.128), (w * 0.026, h * 0.128), (w * 0.014, h * 0.094), (-w * 0.014, h * 0.094)], (accent or lin('#a8402f')).shade(0.7))
    p.rect(-w * 0.030, h * 0.115, w * 0.030, h * 0.17, '#c98f6b')
    p.add(np.asarray(ellipse(w * 0.125, h * 0.125, 30)) + (0, h * 0.215), '#d9a27c')
    p.add([(-w * 0.066, h * 0.215), (-w * 0.064, h * 0.265), (-w * 0.02, h * 0.292), (w * 0.05, h * 0.284), (w * 0.068, h * 0.215), (w * 0.050, h * 0.245), (-w * 0.035, h * 0.250)], '#2b2320')
    p.line([(-w * 0.044, h * 0.216), (-w * 0.010, h * 0.216)], h * 0.004, '#2b2320')
    p.line([(w * 0.010, h * 0.216), (w * 0.044, h * 0.216)], h * 0.004, '#2b2320')
    p.line([(-w * 0.018, h * 0.180), (w * 0.022, h * 0.183)], h * 0.0045, '#7a3b30')
    p.add(np.asarray(rrect(w * 0.11, h * 0.012, 0.0005, 1)) + (-w * 0.25, -h * 0.145), '#ece4d3')
    return p


def moulding(k: Kit, w: float, h: float, prof, slot: str, color: Col, zb: float, sharp=32.0, grain=True) -> None:
    """Four mitred lengths of a frame profile [(inward from the outer edge, forward from the wall) …] (outside → inside)."""
    n = len(prof)
    for side in range(4):
        L, S = (w, h) if side % 2 == 0 else (h, w)
        V = []
        for s in (-1, 1):
            V += [(s * (L / 2 - u), S / 2 - u, zb + z) for u, z in prof]
        F = [(i, i + 1, n + i + 1, n + i) for i in range(n - 1)]
        g = Geo(V, F, sharp=sharp)
        fn, ar = g.face_normals()
        if (fn[:, 2] * ar).sum() < 0:
            g = g.flip()
        k.add(slot, g.rot(z=-90 * side), color=color, grain='x' if side % 2 == 0 else 'y', uv='box' if grain else 'auto', cull=False)


@kind('pictureFrame', budget=9000, hangs=True)
def picture_frame(k: Kit) -> None:
    """Back on the wall at −d/2. Every print is cut from flat shapes and stays sharp at any size; proportions follow the box.

    0 slim black aluminium, white mat, arches              101, 107, 110
    1 oak box frame, deep mat, vanishing squares           101, 102, 108
    2 white frame, full-bleed coloured tiles               108, 110, 101
    3 walnut and gilt, "The Founder, to scale"             101 CEO, 109, 105 (portrait format)
    4 float-mounted canvas, folded landscape, no glass     102, 109, 110
    5 brass, dark green mat, balanced stones               105, 109, 106
    6 certificate in black and gold (small landscape)      any office; also 104 at an angle
    7 clip frame: drawing No. 7 of something simple        103, 104, 107
    8 oak, river of lanes                                  102, 108
    `color` replaces the main ink of the print (never the frame); a level's `label` prints a caption line."""
    v = k.v % 9
    W, H, D = k.w, k.h, min(k.d, 0.045)
    zb = -k.d / 2
    m = min(W, H)
    k.gap = 0.03
    ink = k.accent('#d9593a', '#1f5a63', '#e2643c', '#a8402f', '#c0663a', '#46603c', '#8c2f28', '#2c5d8a', '#23666a')
    r = k.r
    fw = {0: 0.012, 1: 0.022, 2: 0.020, 3: min(0.085, m * 0.12), 4: 0.010, 5: 0.026, 6: 0.022, 7: 0.0, 8: 0.024}[v]
    Dz = {0: 0.024, 1: 0.036, 2: 0.024, 3: 0.044, 4: 0.040, 5: 0.026, 6: 0.022, 7: 0.012, 8: 0.030}[v]
    Dz = min(Dz, D - 0.001)
    if v == 3:
        moulding(k, W, H, [(0, 0), (0, Dz * 0.45), (0.003, Dz * 0.52), (fw * 0.10, Dz * 0.55), (fw * 0.14, Dz * 0.80), (fw * 0.24, Dz * 0.97), (fw * 0.36, Dz), (fw * 0.47, Dz * 0.93), (fw * 0.55, Dz * 0.72), (fw * 0.76, Dz * 0.54)], 'walnut', '#ffffff', zb, 24)
        moulding(k, W, H, [(fw * 0.755, Dz * 0.54), (fw * 0.78, Dz * 0.62), (fw * 0.84, Dz * 0.66), (fw * 0.90, Dz * 0.60), (fw * 0.925, Dz * 0.50), (fw * 0.96, Dz * 0.48), (fw, Dz * 0.40), (fw, Dz * 0.24)], 'brass', (0.92, 0.88, 0.80), zb, 28)
        moulding(k, W, H, [(-0.0004, Dz * 0.40), (0.0016, Dz * 0.47), (0.0045, Dz * 0.505)], 'brass', (0.92, 0.88, 0.80), zb, 28)
    elif v == 5:
        moulding(k, W, H, [(0, 0), (0, Dz * 0.86), (0.0014, Dz * 0.97), (0.0035, Dz), (fw * 0.60, Dz), (fw * 0.66, Dz * 0.93), (fw * 0.72, Dz * 0.72), (fw * 0.94, Dz * 0.60), (fw, Dz * 0.52), (fw, Dz * 0.2)], 'brass', AGED, zb, 26)
    elif v == 6:
        moulding(k, W, H, [(0, 0), (0, Dz * 0.70), (0.002, Dz * 0.80), (fw * 0.40, Dz), (fw * 0.62, Dz * 0.92), (fw * 0.78, Dz * 0.62)], 'gloss', '#191a1c', zb, 24)
        moulding(k, W, H, [(fw * 0.775, Dz * 0.62), (fw * 0.82, Dz * 0.70), (fw * 0.95, Dz * 0.66), (fw, Dz * 0.55), (fw, Dz * 0.2)], 'brass', '#ffffff', zb, 26)
    elif v != 7:
        slot, c = {0: ('paint', '#17181a'), 1: ('oak', '#ffffff'), 2: ('paint', '#ece8df'), 4: ('walnut', '#ffffff'), 8: ('oak', (0.80, 0.70, 0.58))}[v]
        e = 0.0009 if v == 0 else 0.0016
        moulding(k, W, H, [(0, 0), (0, Dz - e), (e * 0.3, Dz - e * 0.3), (e, Dz), (fw - e, Dz), (fw - e * 0.3, Dz - e * 0.3), (fw, Dz - e), (fw, 0.002)], slot, c, zb, 30)
    # picture plane
    iw, ih = W - 2 * fw, H - 2 * fw
    zp = zb + {0: Dz - 0.008, 1: Dz - 0.018, 2: Dz - 0.006, 3: Dz * 0.26, 4: Dz - 0.004, 5: Dz * 0.40, 6: Dz * 0.42, 7: 0.0085, 8: Dz - 0.013}[v]
    cap = 0.0
    asp = iw / ih
    if v in (0, 1, 5, 8):
        mat = {0: 0.130, 1: 0.165, 5: 0.12, 8: 0.14}[v] * m
        mc = {0: '#f4f1ea', 1: '#efeadf', 5: '#1f3a30', 8: '#f1ece0'}[v]
        aw, ah = iw - 2 * mat, ih - 2.25 * mat
        up = mat * 0.125      # the lower margin of a passe-partout is a little wider
        # board with a 45° bevelled window
        k.add('paint', prism(rrect(iw + 0.004, ih + 0.004), 0.0004, holes=[np.asarray(rrect(aw, ah)) + (0, up)]).drop('nz'), at=(0, 0, zp), color=mc, uv='box', cull=False, crevice=0.3)
        b = 0.0022
        ring = lambda q, z: [(x, y + up, z) for x, y in rrect(aw - 2 * q, ah - 2 * q)]
        g = loft([ring(b, zp - b), ring(0, zp + 0.0002)], caps=False, sharp=20)
        k.add('paint', g if g.face_normals()[0][:, 2].mean() > 0 else g.flip(), color='#fbf9f4', cull=False, crevice=0)
        with k.frame(at=(0, up, zp - b)):
            pr = art_shapes({0: 0, 1: 1, 5: 2, 8: 4}[v], aw, ah, r, ink)
            pr.draw(k, 'rubber')
        # pencil signature and edition under the window
        ys = up - ah / 2 - min(0.013, mat * 0.22)
        pc = '#6f6c66' if v != 5 else '#8fa394'
        write(k, {0: '3/40', 1: '17/40', 5: '1/1', 8: '39/40'}[v], 0.0036, at=(-aw / 2, ys, zp + 0.0002), color=pc, bold=0.0, align='l', res=2)
        P = np.array([(0, 0), (0.004, 0.006), (0.006, -0.002), (0.011, 0.003), (0.014, -0.001), (0.019, 0.002), (0.023, -0.0015), (0.034, 0.001)]) + (aw / 2 - 0.036, ys)
        t = catmull(np.column_stack([P, np.zeros(len(P))]), 4)
        d = np.gradient(t, axis=0)
        nn = np.stack([-d[:, 1], d[:, 0], 0 * d[:, 0]], 1)
        nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
        V = np.concatenate([t + nn * 0.00035, t - nn * 0.00035])
        n_ = len(t)
        g = Geo(V + (0, 0, zp + 0.0006), [(i, i + 1, n_ + i + 1, n_ + i) for i in range(n_ - 1)])
        k.add('paint', g if g.face_normals()[0][:, 2].mean() > 0 else g.flip(), color=pc, uv='box', cull=False, crevice=0)
        cap = -ih / 2 + (mat * 1.125) * 0.40
    elif v == 2:
        art_shapes(5, iw + 0.002, ih + 0.002, r, ink).draw(k, 'rubber', at=(0, 0, zp))
        cap = -ih / 2 + 0.02
    elif v == 3:
        if asp > 1.05:
            art_shapes(3, iw + 0.002, ih + 0.002, r, ink).draw(k, 'fabric', at=(0, 0, zp))
        else:
            portrait(iw + 0.002, ih + 0.002, ink).draw(k, 'fabric', at=(0, 0, zp))
        # engraved plate, slightly crooked since 1974
        pw, ph = min(0.13, W * 0.3), 0.022
        with k.frame(at=(0, -H / 2 + fw * 0.52, zb + Dz * 0.93), rot=(-34, 0, 0.8)):
            k.add('brass', prism(rrect(pw, ph, 0.002, 2), 0.0014, 0.0005, 1), at=(0, 0, 0.0007))
            write(k, 'THE FOUNDER, TO SCALE' if asp <= 1.05 else 'THE VIEW, SINCE SOLD', ph * 0.22, at=(0, ph * 0.10, 0.0014), color='#2b2115', maxw=pw * 0.86)
            write(k, 'OIL ON EXPENSES', ph * 0.13, at=(0, -ph * 0.24, 0.0014), color='#2b2115', maxw=pw * 0.7, track=1.2)
            for s in (-1, 1):
                with k.frame(at=(s * (pw / 2 - 0.005), 0, 0.0014)):
                    hw.screw(k, 0.0018, 'flat', AGED, 'brass')
    elif v == 4:
        # stretched canvas floating 6 mm inside its frame
        g6 = 0.007
        cw, ch = iw - 2 * g6, ih - 2 * g6
        k.add('paint', plane(iw, ih), at=(0, 0, zb + 0.004), color='#0f0f10', cull=False, crevice=0)
        ring = lambda q, z: [(x, y, z) for x, y in rrect(cw - 2 * q, ch - 2 * q, 0.003, 2)]
        k.add('fabric', loft([ring(0, zb + 0.006), ring(0, zp - 0.003), ring(0.0012, zp - 0.0006), ring(0.0035, zp)], caps=False, sharp=60), color='#e4dcc8', uv='box')
        pr = art_shapes(3, cw - 0.007, ch - 0.007, r, ink)
        pr.draw(k, 'fabric', at=(0, 0, zp - 0.0004))
        cap = -ih / 2 + 0.018
    elif v == 6:
        aw, ah = iw + 0.002, ih + 0.002
        p = Print(aw, ah, '#f3ecd8')
        for q, t, c in ((0.045, 0.012, ink), (0.075, 0.003, '#b08d45')):
            o = q * m
            p.add([rrect(aw - 2 * o, ah - 2 * o, 0.004, 2), rrect(aw - 2 * o - 2 * t * m, ah - 2 * o - 2 * t * m, 0.003, 2)], c)
        # rosette
        cx, cy, rs = 0, -ah * 0.27, m * 0.085
        for s in (-1, 1):
            p.add([(cx + s * rs * 0.15, cy), (cx + s * rs * 0.95, cy - rs * 1.75), (cx + s * rs * 0.52, cy - rs * 1.55), (cx + s * rs * 0.25, cy - rs * 1.85), (cx - s * rs * 0.2, cy)], ink)
        p.add([(cx + rs * (1.0 if i % 2 else 0.88) * math.cos(TAU * i / 40), cy + rs * (1.0 if i % 2 else 0.88) * math.sin(TAU * i / 40)) for i in range(40)], '#c79f4e')
        p.disc(cx, cy, rs * 0.66, '#f3ecd8')
        p.disc(cx, cy, rs * 0.58, '#c79f4e')
        p.draw(k, 'rubber', at=(0, 0, zp))
        z = zp + 0.0006
        mw = aw * 0.76
        write(k, 'CERTIFICATE OF ATTENDANCE', m * 0.066, at=(0, ah * 0.275, z), color=INK, face='retro', maxw=mw)
        write(k, 'this is to confirm that', m * 0.020, at=(0, ah * 0.165, z), color='#5d5a52', maxw=mw * 0.6)
        write(k, 'EVERYBODY', m * 0.052, at=(0, ah * 0.075, z), color=INK, bold=0.03, track=1.2, maxw=mw)
        write(k, 'was present at the meeting about attendance', m * 0.022, at=(0, -ah * 0.025, z), color='#5d5a52', maxw=mw * 0.9)
        write(k, '1', rs * 0.55, at=(cx, cy, z), color='#f3ecd8', face='retro', bold=0.04)
        for s, t in ((-1, 'CHAIR'), (1, 'OTHER CHAIR')):
            k.add('paint', plane(aw * 0.20, 0.0008), at=(s * aw * 0.27, -ah * 0.30, z), color='#5d5a52', cull=False, crevice=0)
            write(k, t, m * 0.015, at=(s * aw * 0.27, -ah * 0.335, z), color='#5d5a52', maxw=aw * 0.2)
        cap = -ih / 2 + 0.012
    elif v == 7:
        k.add('plastic', prism(rrect(W, H, 0.001, 1), 0.005), at=(0, 0, zb + 0.0040), color='#6b4a33', uv='box')
        p = Print(W - 0.004, H - 0.004, ink)
        L, t = '#dfeaf2', m * 0.0032
        aw, ah = W * 0.90, H * 0.90
        p.add([rrect(aw, ah), rrect(aw - 2 * t, ah - 2 * t)], L)
        p.rect(aw / 2 - aw * 0.44, -ah / 2, aw / 2 - aw * 0.44 + t, -ah / 2 + ah * 0.17, L)
        p.rect(aw / 2 - aw * 0.44, -ah / 2 + ah * 0.17, aw / 2, -ah / 2 + ah * 0.17 + t, L)
        # one bent wire, drawn as if it were a turbine
        cy = ah * 0.10
        s = min(aw * 0.62, ah * 0.46)
        wire_ = fillet([(x * s, y * s, 0) for x, y in ((-0.10, 0.20), (-0.10, -0.30), (0.12, -0.30), (0.12, 0.42), (-0.20, 0.42), (-0.20, -0.44), (0.21, -0.44), (0.21, 0.26))], s * 0.155, 7)[:, :2]
        c_, d_ = math.cos(-32 * DEG), math.sin(-32 * DEG)
        wire_ = wire_ @ np.array([[c_, d_], [-d_, c_]]) + (0, cy)
        p.line(wire_, s * 0.036, L)
        p.line(wire_, s * 0.036 - 2.2 * t, ink)
        for q in ((-1, 1), (1, 1), (-1, -1)):      # centre lines and the box nobody asked for
            x, y = q[0] * s * 0.43, cy + q[1] * s * 0.50
            p.rect(x - s * 0.05, y - t * 0.4, x + s * 0.05, y + t * 0.4, L)
            p.rect(x - t * 0.4, y - s * 0.05, x + t * 0.4, y + s * 0.05, L)
        ticks = [0.04, 0.22, 0.40, 0.57, 0.74, 0.95]
        lens = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(wire_, axis=0), axis=1))])
        calls = []
        for i, f in enumerate(ticks):
            q = np.array([np.interp(f * lens[-1], lens, wire_[:, c]) for c in (0, 1)])
            calls.append(q)
        calls.sort(key=lambda q: -q[1])
        for i, q in enumerate(calls):
            sd = 1 if i % 2 else -1
            y = cy + s * 0.62 - s * 1.24 * i / 5
            p.line([q, (sd * (aw * 0.40 - m * 0.05), y), (sd * (aw * 0.40 - m * 0.022), y)], t * 0.7, L)
            p.disc(sd * aw * 0.40, y, m * 0.024, L)
            p.disc(sd * aw * 0.40, y, m * 0.0205, ink)
        p.draw(k, 'rubber', at=(0, 0, zp))
        z = zp + 0.0006
        for i in range(6):
            write(k, str((i * 4 + 3) % 11 + 1), m * 0.018, at=(aw * 0.40 if i % 2 else -aw * 0.40, cy + s * 0.62 - s * 1.24 * i / 5, z), color=L, bold=0.0, res=1)
        xt = aw / 2 - aw * 0.42
        write(k, 'PAPER CLIP, REV. 41', m * 0.026, at=(xt, -ah / 2 + ah * 0.128, z), color=L, align='l', maxw=aw * 0.40)
        write(k, 'SCALE  UNDER REVIEW', m * 0.017, at=(xt, -ah / 2 + ah * 0.075, z), color=L, align='l', bold=0.0, maxw=aw * 0.40)
        write(k, 'PARTS 11   NEEDED 1', m * 0.017, at=(xt, -ah / 2 + ah * 0.035, z), color=L, align='l', bold=0.0, maxw=aw * 0.40)
        for x, y, a in ((-W * 0.32, H / 2, 0), (W * 0.32, H / 2, 0), (-W * 0.32, -H / 2, 180), (W * 0.32, -H / 2, 180)):
            with k.frame(at=(x, y, zb), rot=(0, 0, a)):
                k.add('chrome', box(0.016, 0.013, 0.0007), at=(0, -0.0058, 0.0110), color='#d9dde1', cull=False)
                k.add('chrome', box(0.016, 0.0008, 0.011), at=(0, 0.0004, 0.0055), color='#d9dde1', cull=False)
        cap = -ih / 2 + 0.02
        k.overflow[2] = k.overflow[3] = 0.010
    if v not in (4, 3):   # glass
        k.add('clear', plane(iw, ih), at=(0, 0, zp + {0: 0.004, 1: 0.012, 2: 0.0025, 5: 0.004, 6: 0.0025, 7: 0.0016, 8: 0.006}[v]), color=(0.022, 0.024, 0.025), cull=False, crevice=0)
    if v != 3:
        k.decal('', min(iw * 0.7, 0.4), min(0.05, ih * 0.09), at=(0, cap, zp + 0.0009), label='caption')
    else:
        k.decal('', min(0.14, W * 0.32), 0.030, at=(0, -H / 2 + 0.018, zb + Dz * 0.60), label='caption')


# ═════════════════════════════ banner ═════════════════════════════

BARS = (('1987', 'THE BAR'), ('1994', 'THE BAR, RAISED'), ('2003', 'RAISED AGAIN'), ('2011', 'NOW WITH KPIS'), ('2016', 'WHO ASKED'), ('2024', 'SAME CEILING'))
CRESTS = ('FINANCE', 'SALES', 'LEGAL')


def hang(w: float, h: float, amp: float, seed: float, waves=1.0):
    """Cloth held at the top: soft vertical waves that grow towards the hem. Returns z(x, y)."""
    a, b, c = 1.3 * seed + 0.7, 2.1 * seed + 1.9, 0.6 * seed

    def z(x, y):
        t = np.clip(0.5 - y / h, 0, 1)
        u = x / max(w, 0.4) * waves
        g = 0.16 + 0.84 * t ** 0.8
        return amp * g * (0.62 * np.sin(u * 7.2 + 1.1 * t + a) + 0.38 * np.sin(u * 12.7 - 1.6 * t + b)) * (1 - 0.35 * t ** 6) + amp * 0.25 * t * math.sin(c)
    return z


@kind('banner', budget=14000, hangs=True)
def banner(k: Kit) -> None:
    """Hanging cloth, printed on both sides (the design is part of the weave), hung from a rod at the top of the box.
    Any height up to several storeys and any width; layouts adapt.

    0 the bar of the year: big year, bar, motto. v = 0, 7, 14, 21, 28, 35 are six different years     102
    1 house banner: brand mark over converging lines            110 (storeys tall), 101, 106
    2 woven tapestry: arches and suns in wool, fringe, oak rod; landscape or portrait    101 reception, 109
    3 velvet guild banner, pointed, gold braid. v = 3, 10, 17 = Finance, Sales, Legal    109, 106
    4 typographic poster cloth with fat stripes                  103, 108
    5 tarpaulin with eyelets and a safety record                 104, 103, 107 (landscape)
    6 plain two-tone festival cloth, for rows                    110, 102, 108
    `color` = ground (0, 1, 3, 5, 6), second colour (2, 4)."""
    v, ed = k.v % 7, k.v // 7
    W, H, D = k.w, k.h, k.d
    col = k.accent('#1f5a63', '#1f2a3d', '#c65a3a', '#6d1f2b', '#d8892b', '#dfa728', '#e26a4c')
    k.gap = 0.03
    rr = min(0.012, D * 0.32)               # rod
    yt = H / 2 - rr
    amp = max(0.002, D / 2 - 0.005)
    z = hang(W, H, amp * 0.92, k.r(0, 6.28), max(1.0, W / 1.1))
    cw, ch = W - 0.022, H - rr * 1.4 - (0.012 if v in (0, 1, 4, 6) else 0.0)
    if v == 2:
        ch -= min(0.11, H * 0.07)
    cy = H / 2 - rr * 1.2 - ch / 2
    nx = int(np.clip(W / 0.075, 8, 22))
    ny = int(np.clip(H / (0.13 if H < 4 else 0.24), 8, 40))
    grid = (np.linspace(-cw / 2, cw / 2, nx + 1), np.linspace(-ch / 2, ch / 2, ny + 1))
    slot = {2: 'boucle', 3: 'velvet', 5: 'plastic'}.get(v, 'fabric')

    def fold(p):
        # wrapped over the rod at the top, then free
        zz = z(p[:, 0], p[:, 1] + cy)
        t = np.clip((ch / 2 - p[:, 1]) / 0.12, 0, 1)
        return np.column_stack([p[:, 0], p[:, 1], zz * t + rr * 1.05 * (1 - t) ** 2 + p[:, 2]])
    if v == 0:
        year, motto = BARS[ed % 6]
        p = Print(cw, ch, col)
        cream, ink = '#f0e6cf', '#14181d'
        s = cw
        lvl = ch * (-0.18 + 0.075 * (ed % 6))           # the bar itself keeps rising
        p.rect(-cw / 2, -ch / 2, cw / 2, lvl, col.shade(0.62))
        for i in range(1, 40):
            y = -ch / 2 + i * s * 0.11
            if y > ch / 2 - s * 0.62:
                break
            p.rect(-cw / 2, y - s * 0.003, -cw / 2 + s * (0.11 if i % 5 == 0 else 0.06), y + s * 0.003, cream)
        p.rect(-cw * 0.5, lvl, cw * 0.5, lvl + s * 0.085, '#e8552f')
        p.text(year, s * 0.235, 0, ch / 2 - s * 0.32, cream, face='sans', bold=0.050, track=1.02, maxw=s * 0.80, res=5)
        p.text(motto, s * 0.060, 0, ch / 2 - s * 0.54, cream, face='sans', bold=0.03, track=1.12, maxw=s * 0.78, res=2)
        p.text('BEST SEEN FROM BELOW', s * 0.030, 0, -ch / 2 + s * 0.12, cream, bold=0.01, track=1.2, maxw=s * 0.7, res=1)
        for lp, c in zip(mark_loops(s * 0.060, 0, -ch / 2 + s * 0.24), (cream, cream)):
            p.add(lp, c)
    elif v == 1:
        p = Print(cw, ch, col)
        cream = '#efe8d8'
        s = cw
        my = ch * 0.20 if H > W * 1.6 else 0.0
        # rays leave the vanishing point in the middle of the mark
        n = 7
        for i in range(-n, n + 1):
            x = i * s * 0.30
            if abs(i) % 2:
                continue
            a, b = (x - s * 0.030, -ch / 2), (x + s * 0.030, -ch / 2)
            c = np.array([0.0, my - s * 0.40])
            top = 0.12
            q = [np.array(a), np.array(b), c + (np.array(b) - c) * top, c + (np.array(a) - c) * top]
            q = [((x_ if abs(x_) <= cw / 2 else math.copysign(cw / 2, x_)), y_ if abs(x_) <= cw / 2 else c[1] + (y_ - c[1]) * (cw / 2 / abs(x_))) for x_, y_ in q]
            p.add(q, col.shade(3.4) if i else cream)
        f = 1.0
        for i in range(9):     # cross lines come closer towards the mark
            y = my - s * 0.40 - (my - s * 0.40 + ch / 2) * f
            f *= 0.62
            hw_ = min(cw / 2, 9)
            p.rect(-hw_, y, hw_, y + max(0.004, s * 0.020 * (f / 0.62)), col.shade(3.4))
        p.rect(-cw / 2, my - s * 0.375, cw / 2, ch / 2, col)
        for lp, c in zip(mark_loops(s * 0.27, 0, my), (C.teal, C.coral)):
            p.add(lp, c)
        p.text('PARALLAX & PARTNERS', s * 0.075, 0, my - s * 0.445, cream, bold=0.035, track=1.10, maxw=s * 0.88, res=3)
        if ch / 2 - my > s * 0.62:
            p.text('EVERYTHING IN PROPORTION', s * 0.042, 0, my + s * 0.42, cream, bold=0.012, track=1.18, maxw=s * 0.80, res=2)
    elif v == 2:
        inks = ['#1f5557', '#e0a13a', col, '#2a2f3c', '#d9b98c', '#8f3b2b']
        p = Print(cw, ch, '#e6d7bc')
        m = min(cw, ch)
        base = -ch / 2 + m * 0.10
        p.rect(-cw / 2, -ch / 2, cw / 2, base, inks[3])
        p.rect(-cw / 2, base - m * 0.03, cw / 2, base - m * 0.018, inks[1])
        # a skyline of arches, half suns and steps marching across
        n = max(3, round(cw / (m * 0.30)))
        step = cw / n
        for i in range(n):
            x = -cw / 2 + step * (i + 0.5)
            hh = ch * (0.30 + 0.42 * abs(math.sin(i * 1.9 + 0.8)))
            c = [inks[(i * 2 + 1) % 6], inks[(i * 2 + 4) % 6], inks[(i + 2) % 6]]
            rad = step * 0.5
            top = min(base + hh, ch / 2 - rad - m * 0.05)
            for j in range(3):
                q = rad * (1 - 0.30 * j)
                p.add([(x - q, base)] + [(x + q * math.cos(a * DEG), top + q * math.sin(a * DEG)) for a in range(180, -1, -10)] + [(x + q, base)], c[j])
            if i % 2 == 0:
                for j in range(4):
                    p.rect(x - rad * 0.40, base + j * m * 0.055 + m * 0.02, x + rad * 0.40, base + j * m * 0.055 + m * 0.045, inks[4] if c[2] != inks[4] else inks[3])
        sx, sy, sr = cw * 0.19, ch * 0.30, m * 0.13
        p.disc(sx, sy, sr, inks[2])
        p.band(sx, sy, sr * 1.18, sr * 1.36, 0, 359.9, inks[1])
        p.rect(-cw / 2, ch / 2 - m * 0.035, cw / 2, ch / 2, inks[3])
    elif v == 3:
        pt = min(ch * 0.16, cw * 0.42)
        o = [(-cw / 2, ch / 2), (-cw / 2, -ch / 2 + pt), (0, -ch / 2), (cw / 2, -ch / 2 + pt), (cw / 2, ch / 2)]
        p = Print(cw, ch, col, outline=o)
        gold = '#c89a42'
        ins = lambda d: [(-cw / 2 + d, ch / 2 - d), (-cw / 2 + d, -ch / 2 + pt + d * 0.42), (0, -ch / 2 + d * 1.35), (cw / 2 - d, -ch / 2 + pt + d * 0.42), (cw / 2 - d, ch / 2 - d)]
        s = cw
        p.add([ins(s * 0.050), ins(s * 0.072)], gold)
        p.add([ins(s * 0.092), ins(s * 0.099)], gold)
        cy_, R_ = ch * 0.10, s * 0.27
        e = ed % 3
        if e == 0:       # an abacus of coins, one side heavier
            for q in (-1, 1):
                for j in range(4 if q > 0 else 2):
                    p.add(np.asarray(ellipse(R_ * 0.92, R_ * 0.24, 26)) + (q * R_ * 0.60, cy_ - R_ * 0.55 + j * R_ * 0.20 + q * -R_ * 0.12), gold if j % 2 == 0 else '#e8d3a0')
            p.line([(-R_ * 1.05, cy_ + R_ * 0.62), (R_ * 1.05, cy_ + R_ * 0.38)], R_ * 0.07, gold)
            p.add([(-R_ * 0.12, cy_ + R_ * 0.40), (0, cy_ + R_ * 0.82), (R_ * 0.12, cy_ + R_ * 0.40)], gold)
            p.disc(0, cy_ + R_ * 0.92, R_ * 0.12, '#e8d3a0')
        elif e == 1:     # starburst round a pointing-up arrow
            n = 28
            p.add([(R_ * (1.25 if i % 2 else 0.78) * math.cos(TAU * i / n), cy_ + R_ * (1.25 if i % 2 else 0.78) * math.sin(TAU * i / n)) for i in range(n)], gold)
            p.disc(0, cy_, R_ * 0.66, col.shade(0.8))
            p.add([(-R_ * 0.13, cy_ - R_ * 0.44), (R_ * 0.13, cy_ - R_ * 0.44), (R_ * 0.13, cy_ + R_ * 0.06), (R_ * 0.36, cy_ + R_ * 0.06), (0, cy_ + R_ * 0.50), (-R_ * 0.36, cy_ + R_ * 0.06), (-R_ * 0.13, cy_ + R_ * 0.06)], '#e8d3a0')
        else:            # the paragraph sign, crowned by small print
            p.disc(0, cy_, R_ * 1.12, gold)
            p.disc(0, cy_, R_ * 0.98, col.shade(0.8))
            p.text('§', R_ * 1.02, 0, cy_ + R_ * 0.02, '#e8d3a0', face='sans', bold=0.02, res=6)
        p.text(CRESTS[e], s * 0.082, 0, cy_ - R_ * 1.72, '#e8d3a0', face='retro', bold=0.02, track=1.18, maxw=s * 0.66, res=3)
        p.text(('IT DEPENDS', 'YES, AND', 'SEE ANNEX')[e], s * 0.040, 0, cy_ - R_ * 2.12, gold, track=1.2, maxw=s * 0.5, res=2)
    elif v == 4:
        p = Print(cw, ch, '#efe2c4')
        s = cw
        lines = (('THINK', 'BIG', 'ACT', 'MEDIUM'), ('DONE', 'IS A', 'MOOD'), ('LESS', 'IS A', 'LOT'))[ed % 3]
        t = s * 0.085
        cols = ['#5a2f1e', col, '#e0b23f']
        # stripes come in from the left, turn round a corner and leave through the hem
        for j, c in enumerate(cols):
            R1 = s * 0.80 - j * t * 1.18
            cx, cy0 = -s * 0.5, -ch / 2 + s * 0.02
            a = arc_pts(cx, cy0 + s * 0.10, R1, 90, 0, 14) + [(cx + R1, -ch / 2)] + [(cx + R1 - t, -ch / 2)] + arc_pts(cx, cy0 + s * 0.10, R1 - t, 0, 90, 14)
            p.add([(max(x, -cw / 2), y) for x, y in a], c)
        y = ch / 2 - s * 0.24
        for i, q in enumerate(lines):
            hh = s * 0.205
            g, tw = set_type(q, 'sans', 0.045, 1.10, 4)
            hh = min(hh * 1.35, s * 0.82 / tw)
            p.text(q, hh, -s * 0.42, y - hh / 2 + s * 0.10, ('#3a2015', cols[1], '#3a2015', '#3a2015')[i], bold=0.045, track=1.10, align='l', res=4)
            y -= hh + s * 0.055
            if y < -ch / 2 + s * 0.95:
                break
    elif v == 5:
        p = Print(cw, ch, col)
        m = min(cw / 2.4, ch)
        ink = '#17181a'
        n = max(6, round(cw / 0.10))
        bh = m * 0.10
        for sy in (-1, 1):   # hazard edge
            y0, y1 = (sy * ch / 2, sy * (ch / 2 - bh))
            for i in range(n):
                x = -cw / 2 + cw * i / n
                q = [(x, y0), (x + cw / n * 0.5, y0), (min(cw / 2, x + cw / n), y1), (min(cw / 2, x + cw / n * 0.5), y1)]
                p.add(q, ink)
        big = ('0', '4', '-2')[ed % 3]
        p.rect(-cw * 0.45, -m * 0.27, -cw * 0.45 + m * 0.62, m * 0.27, '#f1ecdf', r=m * 0.03)
        p.text(big, m * 0.36, -cw * 0.45 + m * 0.31, 0, '#c23a26', bold=0.05, maxw=m * 0.5, res=5)
        tx = -cw * 0.45 + m * 0.74
        tw = cw * 0.45 - tx - 0.01
        for q, hh, y in (('DAYS SINCE', 0.125, 0.185), ('THE LAST', 0.125, 0.0), ('REORG', 0.17, -0.195)):
            p.text(q, m * hh, tx, m * y, ink, bold=0.035, track=1.08, align='l', maxw=tw, res=3)
    else:
        p = Print(cw, ch, col)
        s = cw
        dark, lite = col.shade(0.55), '#efe6d2'
        # quarter rounds climbing a stair, one per cloth width
        n = max(1, round(ch / cw))
        st = ch / n
        for i in range(n):
            y0_, y1_ = -ch / 2 + st * i, -ch / 2 + st * (i + 1)
            left = i % 2 == 0
            if i % 3 == 1:
                p.rect(-cw / 2, y0_, cw / 2, y1_, dark)
            R_ = min(cw, st)
            ox, a0 = (-cw / 2, 0) if left else (cw / 2, 90)
            for f_, c_ in ((0.98, lite if i % 3 == 0 else col if i % 3 == 1 else dark), (0.70, dark if i % 3 == 0 else lite if i % 3 == 1 else lite), (0.40, col if i % 3 == 0 else dark if i % 3 == 1 else col)):
                p.add([(ox, y0_)] + arc_pts(ox, y0_, R_ * f_, a0, a0 + 90, 18), c_)
    p.draw(k, slot, at=(0, cy, 0), fold=fold, back=0.0014, grid=grid, lift=0.0007, crevice=0.4)
    P0 = lambda x, y: np.array([x, y + cy, *(fold(np.array([[x, y, 0.0]]))[:, 2])])
    xs = np.linspace(-cw / 2, cw / 2, nx + 1)
    # suspension
    if v == 5:
        k.add('metal', rod((-W / 2, yt, 0.0), (W / 2, yt, 0.0), 0.0022, 6), color='#aeb4ba', cull=False)
        m_ = max(2, round(cw / 0.42))
        for i in range(m_ + 1):
            x = -cw / 2 + 0.03 + (cw - 0.06) * i / m_
            q = P0(x, ch / 2 - 0.028)
            k.add('brass', torus(0.0085, 0.0022, 14, 6).rot(x=90), at=tuple(q + (0, 0, 0.0008)), cull=False)
            k.add('fabric', tube([tuple(q + (0, 0, 0.004)), tuple(q + (0.004, 0.016, 0.006)), (x + 0.002, yt + 0.004, 0.0), tuple(q + (-0.004, 0.014, -0.004)), tuple(q + (0, 0.0, -0.003))], 0.0016, 5, smooth=4), color='#e3ded2', cull=False)
        for s_ in (-1, 1):
            q = P0(s_ * (cw / 2 - 0.03), -ch / 2 + 0.028)
            k.add('brass', torus(0.0085, 0.0022, 14, 6).rot(x=90), at=tuple(q + (0, 0, 0.0008)), cull=False)
    else:
        rs, rc = {2: ('oak', '#ffffff'), 3: ('brass', '#ffffff'), 1: ('metal', '#8f959b')}.get(v, ('paint', '#1b1c1e'))
        k.add(rs, cyl(rr * 0.86, W - 0.012, seg=16, axis='x', bevel=0.001, bseg=1), at=(0, yt, 0), color=rc, grain='x')
        for s_ in (-1, 1):
            fin = lathe(ball(rr, 7), 16, sharp=80).rot(z=90) if v in (2, 3) else cyl(rr, 0.010, seg=16, bevel=0.0015, bseg=1, axis='x')
            k.add('brass' if v in (2, 3) else rs, fin, at=(s_ * (W / 2 - (rr if v in (2, 3) else 0.005)), yt, 0), color='#ffffff' if v in (2, 3) else rc)
        # sleeve seam
        sy = ch / 2 - 0.045
        for bk in (0, 1):
            k.add('fabric' if slot != 'velvet' else slot, tube([tuple(P0(x, sy) + (0, 0, 0.0008 if not bk else -0.0022)) for x in xs], 0.0008, 4, smooth=0, caps=None), color=(0.02, 0.02, 0.02) if v != 2 else '#c9b58f', cull=False, crevice=0)
    # lower edge
    if v in (0, 1, 4, 6):
        L = [tuple(P0(x, -ch / 2)) for x in xs]
        k.add('paint' if v != 1 else 'metal', tube([(x, y + 0.002, zz) for x, y, zz in L], 0.0065, 8, smooth=0, caps='flat'), color='#1b1c1e' if v != 1 else '#8f959b')
    if v == 2:           # fringe: knotted warp ends
        n = int(np.clip(cw / 0.017, 20, 150))
        ln = H / 2 + (cy - ch / 2)       # what is left of the box
        gs = []
        for i in range(n):
            x = -cw / 2 + cw * (i + 0.5) / n
            a = P0(x, -ch / 2)
            l = ln * k.r(0.86, 0.99)
            gs.append(tube([a, a + (k.r(-0.004, 0.004), -l * 0.45, k.r(-0.002, 0.003)), a + (k.r(-0.008, 0.008), -l, k.r(-0.003, 0.004))], 0.0036, 4, smooth=0, caps=None, scale=lambda t: 1 - 0.45 * t))
            gs.append(lathe(ball(0.0048, 3), 6, sharp=80).move(*(a + (0, -0.006, 0))))
        k.add('fabric', join([g._like(uv=None) for g in gs]), color='#dcc9a4', cull=False, uv='box')
    if v == 3:           # braid and tassel
        gold = '#c08f3a'
        e = [tuple(P0(-cw / 2, y)) for y in np.linspace(ch / 2, -ch / 2 + pt, 8)] + [tuple(P0(-cw / 2 * (1 - t), -ch / 2 + pt * (1 - t))) for t in (0.33, 0.66, 1.0)]
        for s_ in (1, -1):
            k.add('fabric', tube([tuple(P0(s_ * x, y - cy)) for x, y, _ in e], 0.0045, 6, smooth=0, scale=None), color=gold, cull=False)
        for x, y in ((-cw / 2, -ch / 2 + pt), (cw / 2, -ch / 2 + pt)):
            tassel(k, tuple(P0(x, y)), min(0.085, pt * 0.8), gold)


def tassel(k: Kit, at, L: float, color: Col) -> None:
    """Cord tassel hanging from a point: knot, bound head, skirt of threads."""
    r = L * 0.17
    with k.frame(at=at):
        k.add('fabric', lathe([(0, -L * 0.34), (r * 0.72, -L * 0.33), (r * 0.80, -L * 0.29), (r * 0.62, -L * 0.265), (r * 0.98, -L * 0.20), (r * 0.98, -L * 0.13), (r * 0.5, -L * 0.055), (r * 0.18, -L * 0.03), (r * 0.18, 0)], 14, sharp=50), color=color, uv='box', cull=False)
        n = 20
        prof = [(1.10, -1.0), (1.02, -0.72), (0.78, -0.42), (0.62, -0.30)]
        rings = [[(r * f * (1.0 if i % 2 else 0.84) * math.cos(TAU * i / n), L * y, -r * f * (1.0 if i % 2 else 0.84) * math.sin(TAU * i / n)) for i in range(n)] for f, y in prof]
        k.add('fabric', loft(rings, caps=False, sharp=60), color=color, uv='box', cull=False)


# ═════════════════════════════ curtain ═════════════════════════════

def pleats(k: Kit, w: float, h: float, amp: float, nf: int, *, cols=10, rows=14, top=0.45, omega=0.32, wander=0.35, uneven=0.2, seed_=0.0, real=None, full=0.12, light=0.66) -> np.ndarray:
    """Grid [rows][cols] of a hanging gathered cloth, bottom row first, x centred, y from 0 (hem) to h.

    amp = half depth of the folds at mid height; top = share of it left at the heading; omega = how far the folds curl
    back on themselves; wander = how much they drift sideways on their way down (in folds); uneven = spread of their widths;
    full < 0 = broad round crests and narrow valleys (heavy cloth); light = depth of the shallowest fold."""
    n = nf * cols
    ph = np.arange(n + 1) / cols
    b = np.concatenate([[0], np.cumsum([1 + k.r(-uneven, uneven) for _ in range(nf)])])
    s = np.interp(ph, np.arange(nf + 1), b / b[-1])
    # every fold has its own weight, constant along it
    A = np.interp(ph, np.arange(nf + 1), [k.r(light, 1.0) for _ in range(nf + 1)])
    A = np.minimum(A, 0.50 * np.interp(ph, np.arange(nf) + 0.5, np.diff(b) / b[-1]) * (real or w / max(amp, 1e-6)))      # narrow folds stay open
    d1 = np.interp(ph, np.linspace(0, nf, max(4, nf // 2 + 2)), [k.r(-1, 1) for _ in range(max(4, nf // 2 + 2))])
    d2 = np.interp(ph, np.linspace(0, nf, max(5, nf)), [k.r(-1, 1) for _ in range(max(5, nf))])
    edge = np.clip(np.minimum(s, 1 - s) * nf / 1.0, 0, 1)
    f = np.linspace(0, 1, rows + 1)
    # rows closer together at hem and heading
    f = f - 0.09 * np.sin(f * TAU) * 0.7
    P = np.empty((rows + 1, n + 1, 3))
    for j, t in enumerate(f):             # t = 0 hem … 1 heading
        q = 1 - t
        a = amp * A * (top + (1 - top) * (1 - t ** 3.2)) * (0.92 + 0.10 * math.sin(q * 3.1 + seed_))
        drift = wander * (d1 * q ** 1.3 + 0.45 * d2 * math.sin(q * math.pi * 1.2)) * edge
        p = (ph + drift) * TAU
        x = (s - 0.5) * w + drift / nf * w * 0.55 + omega * a * np.sin(2 * p) * 0.55 * (0.3 + 0.7 * edge)
        z = (a * np.cos(p) + full * a * np.cos(2 * p + d2 * (1 if full > 0 else 0.3))) / (1 + 0.6 * abs(full) if full < 0 else 1)
        dx = np.maximum(np.diff(x), 0.10 * w / n)        # walls of a fold may stand upright but never close a pocket
        x = x[0] + np.concatenate([[0], np.cumsum(dx)]) * (x[-1] - x[0]) / dx.sum()
        P[j] = np.stack([x, np.full(n + 1, h * t), z], 1)
    return P


def tris_of(g: Geo) -> Geo:
    """The same surface as triangles. Both sides of a cloth must be split along the same diagonals: on twisted quads the
    back would otherwise poke through the front and shade it."""
    t = g.triangulate().ravel()
    return Geo(g.v, lt=np.full(len(t) // 3, 3), lv=g.lv[t], uv=None if g.uv is None else g.uv[t], nrm=None if g.nrm is None else g.nrm[t], sharp=g.sharp, soft=g.soft)


def cloth(k: Kit, slot: str, P: np.ndarray, color: Col, *, back=True, t=0.0016, deep=0.74, vcol=None, uvw=None) -> None:
    """Grid of a drape as cloth with two sides; the bottoms of the folds are a little darker."""
    g = sheet(P, sharp=80, soft=True, grain='rows')
    fn, ar = g.face_normals()
    if (fn[:, 2] * ar).sum() < 0:
        g = g.flip()
    g = tris_of(g._like(nrm=g.corner_normals()))
    n = g.nrm
    zmax = np.abs(P[:, :, 2]).max()

    def shade_(p, nn):
        # depth inside the fold, seen from the side the face looks to
        q = np.clip(zc[: len(p)] / max(zmax, 1e-6), -1, 1)
        return deep + (1 - deep) * (0.5 + 0.5 * q) ** 0.8
    zc = g.v[g.lv][:, 2]
    k.add(slot, g._like(nrm=n), color=color, uv='keep', cull=False, vcol=vcol or shade_)
    if back:
        vn = g.vertex_normals()
        b = g._like(g.v - vn * t, nrm=n).flip()
        zc2 = -b.v[b.lv][:, 2]

        def shade_b(p, nn):
            q = np.clip(zc2[: len(p)] / max(zmax, 1e-6), -1, 1)
            return deep + (1 - deep) * (0.5 + 0.5 * q) ** 0.8
        k.add(slot, b, color=color, uv='keep', cull=False, vcol=vcol or shade_b)


@kind('curtain', budget=22000)
def curtain(k: Kit) -> None:
    """Fills the box from rod to floor; real folds, two-sided. Widths from 0.5 to 6 m; use several for longer runs.

    0 velvet with pinch pleats, brass rod and rings                 106 lobby, 101 CEO, 109, 108 lounge
    1 sheer voile on a ceiling track: light comes through           101, 108, 109, 110
    2 stage drape held back to the left, rope and tassels           106 (pair with 3)
    3 the same, held back to the right                              106
    4 PVC strip curtain on a steel hook rail                        107 bay, 103, 104
    5 linen with sewn eyelets on a black pipe, dark lower band      102, 108, 110
    6 swagged valance with fringe (h about 0.5 – 0.9)               106 proscenium
    `color` tints the cloth (0, 1, 2, 3, 5, 6) or the tint of the PVC (4)."""
    v = k.v % 7
    W, H, D = k.w, k.h, k.d
    col = k.accent('#7a1622', '#f1ece2', '#7a1622', '#7a1622', '#dfe9ea', '#c9b28c', '#7a1622')
    k.gap = 0.05 if v != 4 else 0.09
    y0 = -H / 2
    amp = D / 2 - 0.010
    if v in (0, 1, 5):
        rr = 0.0135 if v != 1 else 0.0
        yr = H / 2 - 0.024 if v != 1 else H / 2
        (0.070, 0.028, 0.030)[(0, 1, 5).index(v)]
        cw = W - (0.05 if v == 0 else 0.012)
        ch = {0: yr - 0.030 - y0, 1: H - 0.022, 5: yr + 0.040 - y0}[v] - 0.004
        ch = min(ch, H - 0.006)
        nf = max(3, round(cw / {0: 0.135, 1: 0.105, 5: 0.19}[v] / (1 + 0.13 * max(0.0, W - 2.6))))     # wide curtains: fuller folds, not more
        cols = 10 if W < 2.6 else 8
        rows = (14 if W < 2.6 else 11) if H < 3.4 else (18 if W < 2.6 else 14)
        P = pleats(k, cw, ch, amp * (0.97 if v != 1 else 0.80), nf, cols=cols, rows=rows, top={0: 0.42, 1: 0.80, 5: 0.86}[v], omega={0: 0.20, 1: 0.08, 5: 0.10}[v], wander={0: 0.52, 1: 0.30, 5: 0.26}[v], uneven={0: 0.42, 1: 0.20, 5: 0.12}[v], full={0: -0.24, 1: 0.12, 5: -0.12}[v], light={0: 0.50, 1: 0.60, 5: 0.74}[v])
        P[:, :, 1] += y0 + 0.004
        P[:, :, 0] = np.clip(P[:, :, 0], -W / 2 + 0.003, W / 2 - 0.003)
        if v == 0:          # velvet breaks softly on the floor
            P[0, :, 2] *= 1.06
        P[:, :, 2] = np.clip(P[:, :, 2], -D / 2 + 0.003, D / 2 - 0.003)
        if v == 1:
            def veil(p, n):
                return 0.86 + 0.14 * np.abs(n[:, 2])
            cloth(k, 'frost', P, col, back=False, vcol=veil)
            # hem: a second layer, lead cord
            P[0]
            hm = np.stack([P[0] + (0, 0.001, 0.0016), P[0] + (0, 0.050, 0.0016)])
            for j in range(P.shape[1]):   # follow the cloth, not a straight extrusion
                hm[1, j] = [np.interp(P[0, j, 1] + 0.05, P[:, j, 1], P[:, j, c]) for c in (0, 1, 2)] + np.array([0, 0, 0.0016])
            cloth(k, 'frost', hm, col, back=False, vcol=veil)
            k.add('paint', box(W, 0.018, 0.022, 0.0015, 1), at=(0, H / 2 - 0.009, 0), color='#e9e7e0')
            k.add('plastic', plane(W - 0.006, 0.005, axis='y').flip(), at=(0, H / 2 - 0.0182, 0), color='#0c0d0e', cull=False, crevice=0)
            for i in range(nf + 1):
                x = -cw / 2 + cw * i / nf
                k.add('plastic', box(0.004, 0.014, 0.005, 0.001, 1), at=(x, H / 2 - 0.022, 0), color='#dcd9d0', cull=False)
        elif v == 0:
            cloth(k, 'velvet', P, col, deep=0.52)
            # stitched pinch pleats: three fingers at every fold crest
            top_ = P[-1]
            for i in range(nf + 1):
                j = min(i * cols, P.shape[1] - 1)
                q = top_[j]
                x = float(np.clip(q[0], -W / 2 + 0.022, W / 2 - 0.022))
                zf = min(D / 2 - 0.012, float(q[2]) + 0.004)
                for s_, tilt in ((-1, 9), (0, 0), (1, -9)):
                    f = lathe([(0.0055, -0.039), (0.0085, -0.034), (0.0060, -0.018), (0.0072, 0.010), (0.0088, 0.036), (0.0, 0.039)], 7 if W < 2.6 else 5, sharp=70).scale(1, 1, 1.35)
                    k.add('velvet', f, at=(x + s_ * 0.0085, ch + y0 - 0.036, zf), rot=(0, 0, tilt), color=col.shade(0.95), cull=False)
                k.add('fabric', tube([(x - 0.012, ch + y0 - 0.052, zf + 0.012), (x, ch + y0 - 0.053, zf + 0.0145), (x + 0.012, ch + y0 - 0.052, zf + 0.012)], 0.0012, 5, smooth=3), color='#c9a55c', cull=False)
                # ring and hook
                k.add('brass', torus(0.0215, 0.0026, 14 if W < 2.6 else 11, 5 if W < 2.6 else 4).rot(x=90).rot(y=90 + k.r(-9, 9)), at=(x, yr - 0.0085, 0), cull=False)
                k.add('brass', rod((x, yr - 0.030, 0), (x, ch + y0 - 0.012, min(zf, 0.012)), 0.0011, 5), cull=False)
            k.add('brass', cyl(rr, W - 0.05, seg=20, axis='x', caps='none'), at=(0, yr, 0), grain='x')
            for s_ in (-1, 1):
                k.add('brass', lathe([(rr, 0), (rr + 0.003, 0.001), (rr + 0.003, 0.005), (rr * 0.62, 0.008), (rr * 0.62, 0.011), (rr * 1.05, 0.016), (rr * 1.10, 0.020), (rr * 0.8, 0.0245), (0, 0.0255)], 20, sharp=30).rot(z=-90 * s_), at=(s_ * (W / 2 - 0.0258), yr, 0))
            m_ = 2 if W < 2.6 else 2 + round(W / 2.4)
            for i in range(m_):     # brackets to the wall
                x = (-0.5 + i / (m_ - 1)) * (W - 0.12)
                k.add('brass', box(0.014, 0.009, D / 2 - 0.004, 0.002, 1), at=(x, yr - rr - 0.0045, -D / 4), cull=False)
                k.add('brass', prism(rrect(0.022, 0.046, 0.004, 2), 0.004, 0.001, 1), at=(x, yr - 0.012, -D / 2 + 0.002))
        else:
            split = 0.26
            lambda p, n: np.where(((p[:, 1] - y0) / H < split)[:, None], np.array([[0.20, 0.20, 0.24]]), 1.0)
            # vertices sit exactly on the change of colour
            j = int(np.argmin(np.abs((P[:, 0, 1] - y0) / H - split)))
            lo, hi = P[: j + 1], P[j:]
            cloth(k, 'fabric', lo, '#2b2f36')
            cloth(k, 'fabric', hi, col)
            k.add('paint', cyl(rr, W - 0.004, seg=18, axis='x', bevel=0.0015, bseg=1), at=(0, yr, 0), color='#1b1c1e', grain='x')
            for i in range(nf * 2):    # eyelets where the cloth crosses the pipe
                f_ = (i + 0.5) / (nf * 2)
                jj = f_ * (P.shape[1] - 1)
                x = float(np.interp(jj, np.arange(P.shape[1]), P[-2, :, 0]))
                if abs(x) > W / 2 - 0.03:
                    continue
                k.add('metal', torus(0.0205, 0.0036, 14 if W < 2.6 else 11, 5 if W < 2.6 else 4).scale(1, 0.55, 1).rot(z=90), at=(x, yr, 0), rot=(0, (1 if i % 2 else -1) * 24, 0), color='#b7bcc1', cull=False)
            for s_ in (-1, 1):
                k.add('paint', cyl(0.024, 0.006, seg=18, bevel=0.0012, bseg=1, axis='z'), at=(s_ * (W / 2 - 0.05), yr, -D / 2 + 0.003), color='#1b1c1e')
                k.add('paint', cyl(0.007, D / 2, seg=10, caps='none', axis='z'), at=(s_ * (W / 2 - 0.05), yr, -D / 4), color='#1b1c1e')
    elif v in (2, 3):
        side = -1 if v == 2 else 1
        nf = max(4, round(W / 0.16))
        cols = 9 if W < 2.4 else 8
        rows = 26 if W < 2.4 else 20
        ch = H - 0.030
        P = pleats(k, 1.0, 1.0, 1.0, nf, cols=cols, rows=rows, top=0.62, omega=0.0, wander=0.62, real=W / amp, full=-0.18, light=0.55)
        t = np.array([row[0, 1] for row in P])
        yt = 0.40
        wt, wb = min(0.17, W * 0.24), min(0.42, W * 0.46)
        for j, q in enumerate(t):
            u = P[j, :, 0] + 0.5                     # 0 = held side
            if q >= yt:
                g = ((q - yt) / (1 - yt))
                ww = wt + (W - 0.012 - wt) * g ** 1.75
                # the cloth sags between heading and tie: long arcs
                sag = 0.055 * H * math.sin(math.pi * min(1, g)) * u ** 1.6
            else:
                g = (yt - q) / yt
                ww = wt + (wb - wt) * g ** 0.62
                sag = 0.0
            nearness = math.exp(-((q - yt) / 0.045) ** 2)
            a = amp * (0.92 - 0.40 * nearness)
            zz = P[j, :, 2] * a * (1.0 - 0.45 * nearness) + nearness * D * 0.20 * np.sin(np.pi * u)
            xx = u * ww
            P[j] = np.stack([xx, np.full(len(u), y0 + 0.004 + q * ch) - sag, zz], 1)
        P[:, :, 2] = np.clip(P[:, :, 2], -D / 2 + 0.003, D / 2 - 0.003)
        P[:, :, 0] = side * (W / 2 - 0.006 - P[:, :, 0])
        if side > 0:
            P = P[:, ::-1]
        P = P if P[0, -1, 0] > P[0, 0, 0] else P[:, ::-1]
        cloth(k, 'velvet', P, col, deep=0.55)
        # gold fringe on the leading edge
        lead = P[:, 0 if side > 0 else -1]
        edge_ = [tuple(q + (0, 0, 0.002)) for q in lead]
        k.add('fabric', tube(edge_, 0.0070, 6, smooth=0, caps=None), color='#b98a38', cull=False)
        # tie-back rope: two turns and tassels, hooked to the wall side
        yT = y0 + 0.004 + yt * ch
        cx = side * (W / 2 - 0.006 - wt / 2)
        for dy, tl in ((0.0, 3), (0.022, -4)):
            pts = [(cx + (wt * 0.60) * math.cos(a), yT + dy + 0.016 * math.cos(a) * side, min(D / 2 - 0.010, 0.012 + (D * 0.40) * math.sin(a))) for a in np.linspace(0, TAU, 17)[:-1]]
            pts = [(float(np.clip(x, -W / 2 + 0.009, W / 2 - 0.009)), y, float(np.clip(z_, -D / 2 + 0.009, D / 2 - 0.009))) for x, y, z_ in pts]
            lambda q: 1 + 0.12 * math.cos(q * TAU * 24)
            k.add('fabric', tube(pts, 0.0075, 7, smooth=4, closed=True), color='#c0923d', cull=False)
        for i, (dx, L) in enumerate(((-0.022, 0.15), (0.026, 0.19))):
            a = (cx + dx, yT - 0.01, D / 2 - 0.016)
            b = (cx + dx * 1.3, yT - 0.055 - 0.03 * i, D / 2 - 0.040)
            k.add('fabric', tube([a, ((a[0] + b[0]) / 2 + 0.004, (a[1] + b[1]) / 2, a[2] + 0.002), b], 0.0050, 6, smooth=4), color='#c0923d', cull=False)
            tassel(k, b, L, '#c0923d')
        # heading: box beam with a track, pleats sewn to webbing
        k.add('metal', box(W, 0.022, 0.030, 0.002, 1), at=(0, H / 2 - 0.011, 0), color='#3a3d42', grain='x')
        for i in range(nf + 1):
            x = -W / 2 + 0.012 + (W - 0.024) * i / nf
            k.add('metal', box(0.006, 0.012, 0.004, 0.001, 1), at=(x, H / 2 - 0.026, 0), color='#9aa0a6', cull=False)
    elif v == 4:
        # overlapping strips, some worn milky, some curling at the end
        yr = H / 2
        k.add('steel', box(W, 0.040, 0.004, 0.001, 1), at=(0, yr - 0.020, -0.012), color='#ffffff', grain='x')
        k.add('steel', box(W, 0.004, 0.030, 0.001, 1), at=(0, yr - 0.002, 0.003), color='#ffffff', grain='x')
        sw = 0.20
        n = max(2, math.ceil((W - sw) / (sw * 0.64)) + 1)
        pitch = (W - sw - 0.004) / max(1, n - 1)
        L = H - 0.036
        for i in range(n):
            x = -W / 2 + 0.002 + sw / 2 + pitch * i
            z0 = 0.004 if i % 2 else 0.013
            wv = k.r(0, 6.28)
            curl = k.r(-1, 1)
            rows = 9
            pts = []
            for j in range(rows + 1):
                t = j / rows
                y = -H / 2 + 0.008 + L * t
                q = 1 - t
                off = (0.012 * math.sin(q * 3.0 + wv) + 0.016 * curl * q ** 3) * min(1, D / 0.12)
                lean = 0.004 * math.sin(q * 2.2 + wv * 2) * q
                pts.append([(x + s_ * sw / 2 + lean, y + (0.004 * s_ * math.sin(i * 4.1) if j == 0 else 0), z0 + off + 0.005 * (1 - (s_ * 1.0) ** 2) + 0.004 * s_ * curl * q ** 2) for s_ in (-1, -0.5, 0, 0.5, 1)])
            P = np.array(pts)
            P[:, :, 2] = np.clip(P[:, :, 2], -D / 2 + 0.002, D / 2 - 0.002)
            worn = k.r(0.75, 1.15)

            def scuff(p, nn, w0=worn, ph=wv):
                f = np.clip((p[:, 1] + H / 2) / H, 0, 1)
                # knees, trolleys and years: milky between ankle and hip
                return w0 * (0.62 + 0.55 * np.exp(-((f - 0.36) / 0.16) ** 2) + 0.10 * np.sin(f * 21 + ph))
            g = sheet(P, sharp=80, soft=True)
            g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
            k.add('clear', g, color=col.shade(0.86), vcol=scuff, cull=False, crevice=0)
            for s_ in (-1, 1):     # thick moulded edges catch the light
                k.add('clear', tube([tuple(q) for q in P[:, 0 if s_ < 0 else -1]], 0.0021, 5, smooth=0), color=col.shade(1.05), cull=False, crevice=0)
            k.add('steel', box(sw - 0.012, 0.034, 0.0026, 0.0008, 1), at=(x, yr - 0.044, z0 + 0.0045), color='#ffffff', grain='x')
            for s_ in (-1, 1):
                with k.frame(at=(x + s_ * sw * 0.30, yr - 0.046, z0 + 0.0060)):
                    hw.screw(k, 0.0050, 'pan', '#9aa0a6')
        for i in range(max(2, round(W / 0.5))):
            m_ = max(2, round(W / 0.5))
            with k.frame(at=(-W / 2 + W * (i + 0.5) / m_, yr - 0.014, -0.0098)):
                hw.screw(k, 0.0045, 'hex', '#9aa0a6')
    else:
        # swags: cloth hanging in catenaries between points, tails in between, fringe below
        n = max(1, round(W / 1.05))
        sw = W / n
        hd = min(0.05, H * 0.10)
        k.add('velvet', soft.pad(W, hd, D * 0.42, 0.010, puff=0.003, res=0.12), at=(0, H / 2 - hd / 2, -D * 0.10), color=col.shade(0.9))
        k.add('fabric', tube([(-W / 2 + 0.004, H / 2 - hd, D * 0.12), (W / 2 - 0.004, H / 2 - hd, D * 0.12)], 0.0050, 6, smooth=0), color='#c0923d', cull=False)
        drop = H - hd - 0.050
        for i in range(n):
            cx = -W / 2 + sw * (i + 0.5)
            cols, rows = 18, 20
            P, tn = np.empty((rows + 1, cols + 1, 3)), np.empty((rows + 1, cols + 1))
            fw = [k.r(0.7, 1.3) for _ in range(6)]             # the folds of a swag: arcs from corner to corner, deeper towards the hem
            fe = np.concatenate([[0], np.cumsum(fw)]) / sum(fw)
            for r_ in range(rows + 1):
                f = 1 - r_ / rows                  # 1 = hem
                fp = float(np.interp(f, fe, np.arange(7)))
                for c_ in range(cols + 1):
                    u = c_ / cols * 2 - 1
                    cat = 1 - abs(u) ** 2.15
                    y = H / 2 - hd * 0.4 - drop * (0.10 * f + 0.90 * f ** 0.92 * cat) * (0.98 if i % 2 else 1.0)
                    w_ = 0.5 - 0.5 * math.cos(fp * TAU)            # round crest, sharp valley
                    rip = (w_ ** 0.6) * (0.25 + 0.75 * cat) * (0.55 + 0.45 * f)
                    z_ = D * 0.14 * math.sin(math.pi * min(1, f * 1.05)) * cat + D * 0.20 * rip * min(1, f * 5) - D * 0.04
                    P[r_, c_] = (cx + u * sw * (0.5 - 0.035 * f * (1 - cat)), y - 0.012 * rip, z_)
                    tn[r_, c_] = 0.42 + 0.62 * w_ ** 0.7
            P[:, :, 2] = np.clip(P[:, :, 2], -D / 2 + 0.004, D / 2 - 0.004)
            tone = {(round(float(a), 4), round(float(b), 4)): float(c) for a, b, c in zip(P[:, :, 0].ravel(), P[:, :, 1].ravel(), tn.ravel())}
            cloth(k, 'velvet', P, col, back=False, vcol=lambda p, nn, tone=tone: np.array([tone.get((round(float(q[0]), 4), round(float(q[1]), 4)), 0.8) for q in p]))
            fringe(k, [tuple(q) for q in P[0]], 0.045, '#c0923d')
        for i in range(n + 1):      # tails: narrow stepped falls of pleats
            x = -W / 2 + sw * i
            tw = min(0.20, sw * 0.20)
            x = float(np.clip(x, -W / 2 + tw / 2 + 0.002, W / 2 - tw / 2 - 0.002))
            tl = min(H - 0.05, drop * 0.98)
            Q = pleats(k, tw, tl, D * 0.16, 3, cols=8, rows=8, top=0.5, omega=0.25, wander=0.1)
            u = np.linspace(-1, 1, Q.shape[1])
            Q[:, :, 1] = H / 2 - hd * 0.5 - (tl - Q[:, :, 1]) * (1 - 0.30 * np.abs(u)[None])
            Q[:, :, 0] += x
            Q[:, :, 2] = np.clip(Q[:, :, 2] + D * 0.22, -D / 2, D / 2 - 0.004)
            cloth(k, 'velvet', Q, col, back=False, deep=0.70)
            fringe(k, [tuple(q) for q in Q[0][::2]], 0.045, '#c0923d')


def fringe(k: Kit, pts, L: float, color: Col) -> None:
    """Bullion fringe along a polyline: a braid and a toothed skirt of threads."""
    p = np.asarray(pts, float)
    k.add('fabric', tube(p, 0.0042, 5, smooth=0, caps=None), color=color, cull=False)
    ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    n = max(4, int(ln[-1] / 0.011))
    q = np.stack([np.interp(np.linspace(0, ln[-1], n + 1), ln, p[:, c]) for c in range(3)], 1)
    V, F = [], []
    for i in range(n):
        a, b = q[i], q[i + 1]
        o = len(V)
        d = np.array([0, -L * (0.93 + 0.07 * math.sin(i * 1.7)), 0])
        out = np.array([0, 0, 0.0016 if i % 2 else -0.0008])
        V += [a + out, b + out, b * 0.72 + a * 0.28 + d + out, b * 0.28 + a * 0.72 + d + out]
        F.append((o, o + 3, o + 2, o + 1))
    g = Geo(V, F, sharp=20)
    g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
    k.add('fabric', g, color=color, uv='box', cull=False, crevice=0)


# ═════════════════════════════ blinds ═════════════════════════════

def _slats(k: Kit, slot: str, w: float, n: int, y1: float, pitch: float, chord: float, tilt, color: Col, *, camber=0.0022, z=0.0, thick=0.0, faces=None) -> None:
    """Horizontal slats from y1 downwards. `tilt(i)` in degrees (0 = flat, light passes straight through)."""
    m = max(1, round(w / 0.45))
    xs = np.linspace(-w / 2, w / 2, m + 1)
    up, dn = [], []
    for i in range(n):
        a = tilt(i) * DEG
        c, s = math.cos(a), math.sin(a)
        prof = [(-chord / 2, 0.0), (0.0, camber), (chord / 2, 0.0)]
        P = np.array([[(x, y1 - i * pitch + e * c + u * -s, z + u * c + e * s) for x in xs] for u, e in prof])
        g = sheet(P[::-1], sharp=60, grain='rows' if slot in ('oak', 'walnut') else 'cols')
        if g.face_normals()[0][:, 1].mean() < 0:
            g = g.flip()
        up.append(g)
        dn.append(g.move(0, -max(thick, 0.0004), 0).flip())
        if thick > 0.001:     # visible front edge of timber slats
            f = P[2] if P[2][0][2] > P[0][0][2] else P[0]
            e = sheet(np.array([f - (0, thick, 0), f]), sharp=30)
            up.append(e if e.face_normals()[0][:, 2].mean() > 0 else e.flip())
    for gs, sh in ((up, 1.0), (dn, 0.90)):
        if slot in ('oak', 'walnut'):    # every slat is cut from another board
            for i, g in enumerate(gs):
                q = sh * k.r(0.86, 1.08)
                k.add(slot, g, color=(q, q, q), grain='x', cull=False, crevice=0.5)
        else:
            k.add(slot, join([g._like(uv=None) for g in gs]), color=lin(color).shade(sh), grain='x', uv='box', cull=False, crevice=0.5)


@kind('blinds', budget=9000)
def blinds(k: Kit) -> None:
    """The box is the lowered part, head rail at its top; the wall or window is at −d/2.

    0 aluminium slats 25 mm, a third open, ladder cords      101, 105, 107
    1 wooden slats 50 mm with cloth tapes                    106 lobby, 109, 101 CEO
    2 roller: screen cloth, cassette, bead chain             102, 108, 110, 103
    3 vertical fabric vanes, ajar, chained at the hem        107 records, 103, 105
    4 reed roman shade with gathered folds at the bottom     102, 110, 108
    5 the aluminium one after ten years of tenants           103, 107 records, 105
    `color`: slats (0, 5), cloth (2, 3), tapes (1), border (4)."""
    v = k.v % 6
    W, H, D = k.w, k.h, k.d
    col = k.accent('#eeebe3', '#8a7350', '#cfc6b4', '#d5c9ae', '#5d4a34', '#e2ddcd')
    k.gap = 0.05
    if v in (0, 1, 5):
        wood = v == 1
        chord = min(D * 0.84, 0.050 if wood else 0.026)
        rail = 0.046 if wood else 0.028
        pitch = chord * (0.86 if wood else 0.84)
        slot = 'oak' if wood else 'paint'
        if wood:
            k.add('oak', box(W, 0.062, 0.012, 0.002, 1), at=(0, H / 2 - 0.031, min(D / 2 - 0.006, chord / 2 + 0.010)), color='#e6d2b4', grain='x')
            k.add('metal', box(W - 0.01, 0.040, chord * 0.9, 0.002, 1), at=(0, H / 2 - 0.021, 0), color='#d5d2ca')
        else:
            k.add('paint', box(W, rail, chord + 0.004, 0.0025, 1), at=(0, H / 2 - rail / 2, 0), color=col.shade(0.97))
            for s in (-1, 1):
                k.add('plastic', box(0.0025, rail - 0.002, chord + 0.002, 0.0008, 1), at=(s * (W / 2 - 0.0012), H / 2 - rail / 2, 0), color='#c9c6bd')
        bot = 0.018 if wood else 0.012
        y1 = H / 2 - rail - chord * 0.42
        y0 = -H / 2 + bot + 0.002
        n = max(2, int((y1 - y0) / pitch))
        if y1 - n * pitch > y0 + pitch * 0.3:
            pitch = (y1 - y0) / n * 0.995
        base = 24 if wood else 32
        broken = {}
        if v == 5:
            for _ in range(max(1, n // 12)):
                broken[k.ri(2, max(3, n - 4))] = (k.r(-0.5, 0.35), k.r(16, 30) * k.choice((-1, 1)))
        w = W - (0.012 if wood else 0.008)
        jit = [k.r(-1.6, 1.6) * (1 if v != 5 else 3) for _ in range(n)]
        _slats(k, slot, w, n, y1, pitch, chord, lambda i: base + jit[i] + (broken[i][1] if i in broken else 0), col if not wood else '#ffffff', camber=0.0 if wood else 0.0030, thick=0.0028 if wood else 0.0)
        if v == 5:     # kinked slats: a bright crease and an end that hangs
            for i, (fx, _t) in broken.items():
                x = fx * w
                y = y1 - i * pitch
                P = np.array([[(x, y + 0.001, -chord * 0.4), (x + 0.10, y - 0.012, -chord * 0.4), (x + 0.19, y - 0.030, -chord * 0.36)], [(x, y + 0.003, chord * 0.5), (x + 0.10, y - 0.016, chord * 0.56), (x + 0.19, y - 0.040, chord * 0.52)]])
                g = sheet(P[::-1], sharp=30)
                g = g if g.face_normals()[0][:, 1].mean() > 0 else g.flip()
                k.add('paint', join([g._like(uv=None), g.move(0, -0.0005, 0).flip()._like(uv=None)]), color=col.shade(0.92), cull=False)
        if wood:
            k.add('oak', box(w, bot, chord * 0.96, 0.003, 1), at=(0, -H / 2 + bot / 2 + 0.0005, 0), color='#e6d2b4', grain='x')
        else:
            tl = 0.0 if v == 0 else 0.9
            k.add('paint', box(w, bot, chord * 0.92, 0.003, 1), at=(0, -H / 2 + bot / 2 + 0.0005 + (0.004 if v == 5 else 0), 0), rot=(0, 0, tl * min(1, 0.4 / w)), color=col.shade(0.97))
        m = max(2, round(W / (0.75 if wood else 0.60)))
        for i in range(m):     # ladders
            x = -W / 2 + 0.12 + (W - 0.24) * i / (m - 1)
            for s in (-1, 1):
                zz = s * chord * 0.52 * math.cos(base * DEG) + s * 0.001
                yy0 = -H / 2 + bot
                if wood:
                    g = plane(0.024, H - rail - bot, 1, 3)
                    k.add('fabric', join([g, g.rot(y=180).move(0, 0, -0.0006)]), at=(x, (H / 2 - rail + yy0) / 2, zz), color=col, uv='box', cull=False, crevice=0.4)
                else:
                    k.add('fabric', tube([(x, yy0, zz), (x, H / 2 - rail, zz)], 0.0008, 4, smooth=0, caps=None), color='#dedacf', cull=False, crevice=0)
        zf = min(D / 2 - 0.004, chord / 2 + 0.008)
        L = min(H * 0.70, 0.80)
        k.add('clear', cyl(0.0038, L, seg=6, caps='bottom'), at=(-W / 2 + 0.06, H / 2 - rail - L / 2, zf), color=(0.42, 0.44, 0.45), cull=False, crevice=0)
        k.add('metal', tube([(-W / 2 + 0.06, H / 2 - rail - 0.002, zf), (-W / 2 + 0.06, H / 2 - rail + 0.008, zf - 0.004)], 0.0014, 5, smooth=0), color='#b7bcc1', cull=False)
        L2 = min(H * 0.86, 1.1)
        for q in (0, 1):
            xx = W / 2 - 0.055 - 0.006 * q
            k.add('fabric', tube([(xx, H / 2 - rail, zf), (xx + 0.002, H / 2 - rail - L2 * 0.5, zf), (W / 2 - 0.058, H / 2 - rail - L2 + 0.03, zf)], 0.0009, 4, smooth=3, caps=None), color='#dedacf', cull=False, crevice=0)
        k.add('oak' if wood else 'plastic', lathe([(0, 0), (0.0055, 0.002), (0.0070, 0.010), (0.0035, 0.030), (0, 0.032)], 10, sharp=60), at=(W / 2 - 0.058, H / 2 - rail - L2, zf), color='#e6d2b4' if wood else '#e4e0d6')
    elif v == 2:
        r = min(0.026, D * 0.36)
        zc = 0.0
        k.add('paint', prism(round_poly([(-r, -r * 1.05), (r * 0.86, -r * 1.05), (r, -r * 0.4), (r, r * 0.7), (r * 0.7, r), (-r, r)], [0.001, 0.004, r * 0.5, r * 0.35, 0.004, 0.001], 4), W - 0.006).rot(y=-90).mirror('z'), at=(0, H / 2 - r, zc), color='#e6e3da', grain='z')
        for s in (-1, 1):
            k.add('plastic', prism(round_poly([(-r * 1.04, -r * 1.10), (r * 0.9, -r * 1.10), (r * 1.04, -r * 0.4), (r * 1.04, r * 0.7), (r * 0.7, r), (-r * 1.04, r)], 0.003, 2), 0.004).rot(y=-90).mirror('z'), at=(s * (W / 2 - 0.002), H / 2 - r, zc), color='#cfccc3')
        cw = W - 0.030
        zt = -r * 0.35
        nx, ny = max(6, round(cw / 0.22)), max(5, round(H / 0.16))
        P = np.empty((ny + 1, nx + 1, 3))
        ph = k.r(0, 6)
        for j in range(ny + 1):
            t = j / ny
            for i in range(nx + 1):
                u = i / nx * 2 - 1
                # faint V-shaped waves, as every wide roller blind has
                zz = 0.0030 * math.sin(abs(u) * 5.0 - t * 5.0 + ph) * math.sin(math.pi * t) * min(1.6, W / 1.4)
                P[j, i] = (u * cw / 2 + 0.0, -H / 2 + 0.020 + (H - 0.020 - r * 1.6) * t, zt + zz)
        g = sheet(P, sharp=80, soft=True)
        g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
        g = tris_of(g._like(nrm=g.corner_normals()))
        n_ = g.nrm
        k.add('fabric', g._like(nrm=n_), color=col, uv='keep', cull=False)
        k.add('fabric', g.move(0, 0, -0.0010)._like(nrm=n_).flip(), color=col.shade(0.92), uv='keep', cull=False)
        k.add('metal', box(cw + 0.002, 0.026, 0.010, 0.0035, 2), at=(0, -H / 2 + 0.0135, zt), color='#c9ced4', grain='x')
        for s in (-1, 1):
            k.add('plastic', box(0.004, 0.027, 0.011, 0.003, 1), at=(s * (cw / 2 + 0.002), -H / 2 + 0.0135, zt), color='#8d939b')
        # bead chain loop
        xb, L = W / 2 - 0.012, min(H * 0.92, 1.2)
        for q in (-1, 1):
            zz = zc + q * r * 0.42
            k.add('metal', tube([(xb, H / 2 - r, zz), (xb, H / 2 - r - L + 0.02, zc + q * r * 0.42)], 0.0010, 4, smooth=0, caps=None), color='#c3c8cd', cull=False, crevice=0)
            nb = min(60, int(L / 0.020))
            k.add('chrome', join([sphere(0.0021, 5, 3).move(0, -L * i / nb, 0)._like(uv=None) for i in range(nb)]), at=(xb, H / 2 - r - 0.01, zz), color='#c3c8cd', cull=False, crevice=0)
        k.add('metal', tube([(xb, H / 2 - r - L + 0.02 - r * 0.42 * math.sin(a), zc + r * 0.42 * math.cos(a)) for a in np.linspace(0, math.pi, 7)], 0.0010, 4, smooth=0, caps=None), color='#c3c8cd', cull=False, crevice=0)
    elif v == 3:
        rail = 0.036
        k.add('paint', box(W, rail, min(0.045, D * 0.8), 0.003, 1), at=(0, H / 2 - rail / 2, 0), color='#e6e3da')
        k.add('plastic', plane(W - 0.01, 0.010, axis='y').flip(), at=(0, H / 2 - rail - 0.0002, 0), color='#0c0d0e', cull=False, crevice=0)
        vw = min(0.089, D * 1.15)
        n = max(3, round(W / (vw * 0.86)))
        step = (W - 0.02) / n
        L = H - rail - 0.034
        drop = set()
        if n > 8:
            drop = {k.ri(3, n - 3)}
        hooks, prev = [], None
        for i in range(n):
            x = -W / 2 + 0.01 + step * (i + 0.5)
            a = 52 + k.r(-5, 5)
            if i in drop:      # one always hangs by a corner
                a, tilt = 8, min(7.0, math.degrees(math.asin(min(0.5, 0.14 / L))))
            else:
                tilt = k.r(-0.25, 0.25)
            c, s = math.cos(a * DEG), math.sin(a * DEG)
            P = np.array([[(u * vw / 2, -L * (1 - t), 0.0045 * (1 - u * u) + 0.004 * math.sin(t * 3 + i) * (1 - t)) for u in (-1, -0.4, 0.4, 1)] for t in (0, 0.33, 0.66, 1)])
            g = sheet(P, sharp=80, soft=True)
            g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
            g = tris_of(g._like(nrm=g.corner_normals()))
            with k.frame(at=(x, H / 2 - rail - 0.012, 0), rot=(0, a, tilt)):
                k.add('fabric', g, color=col, uv='keep', cull=False)
                k.add('fabric', g.move(0, 0, -0.0008).flip(), color=col.shade(0.93), uv='keep', cull=False)
                k.add('plastic', box(vw * 0.55, 0.010, 0.003, 0.001, 1), at=(0, -0.002, 0.002), color='#dedbd2', cull=False)
                k.add('plastic', cyl(0.0022, 0.012, seg=6, caps='none'), at=(0, 0.008, 0), color='#dedbd2', cull=False)
                k.add('metal', box(vw * 0.92, 0.024, 0.0030, 0.001, 1), at=(0, -L + 0.013, 0.0036), color='#e3e1da')
            e = np.array([x, H / 2 - rail - 0.012 - L + 0.012, 0.0])
            for s_ in (-1, 1):
                q = e + (s_ * vw * 0.45 * c, 0, -s_ * vw * 0.45 * s)
                if prev is not None and i not in drop and i - 1 not in drop:
                    p0 = prev[0 if s_ < 0 else 1]
                    k.add('metal', tube([tuple(p0), tuple((p0 + q) / 2 - (0, 0.013, 0)), tuple(q)], 0.0009, 4, smooth=3, caps=None), color='#c3c8cd', cull=False, crevice=0)
                hooks.append(q)
            prev = hooks[-2:]
        k.add('plastic', cyl(0.0035, min(1.0, H * 0.8), seg=7, caps='bottom'), at=(-W / 2 + 0.025, H / 2 - rail - min(1.0, H * 0.8) / 2, D / 2 - 0.010), color='#dedbd2', cull=False)
    else:
        # reeds: rounded sticks bundled by warp threads; the lower part folds up
        fold_h = min(0.10, H * 0.22)
        nf = 3
        k.add('oak', box(W, 0.034, 0.026, 0.002, 1), at=(0, H / 2 - 0.017, -D * 0.16), color='#a88a62', grain='x')
        P2 = [(H / 2 - 0.004, 0.0), (H / 2 - 0.012, D * 0.10), (-H / 2 + fold_h + 0.02, D * 0.10)]
        for i in range(nf):
            y = -H / 2 + fold_h * (0.95 - 0.05 * i) - 0.012 * i
            P2 += [(y - fold_h * 0.62, D * (0.10 + 0.09 * i) + 0.005), (y - fold_h * 0.80 + 0.003 * i, D * (0.15 + 0.08 * i)), (y - fold_h * 0.60, D * (0.17 + 0.09 * i))]
            if i < nf - 1:
                P2 += [(y - fold_h * 0.06, D * (0.16 + 0.09 * i))]
        P2 = [(max(-H / 2 + 0.002, y), min(D / 2 - 0.004, z)) for y, z in P2]
        path = np.array(P2)
        seg_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        pitch = max(0.0062, seg_[-1] / 230)
        n = int(seg_[-1] / pitch)
        tt = np.linspace(0, seg_[-1], n + 1)
        ys, zs = np.interp(tt, seg_, path[:, 0]), np.interp(tt, seg_, path[:, 1])
        # one sheet with a saw-tooth section reads as reeds at every distance and costs two rows a reed
        rows, tone = [], []
        cx = [-W / 2 + 0.004, -W / 6, W / 6, W / 2 - 0.004]
        for i in range(n):
            y, z_ = (ys[i] + ys[i + 1]) / 2, (zs[i] + zs[i + 1]) / 2
            d = np.array([ys[i + 1] - ys[i], zs[i + 1] - zs[i]])
            d /= max(1e-9, np.linalg.norm(d))
            nn = np.array([d[1], -d[0]])    # towards the room
            nn = nn if nn[1] >= 0 or abs(d[0]) < 0.3 else -nn
            e = k.r(0.72, 1.14) * (0.72 if k.r() < 0.12 else 1.0)
            for f_, h_, t_ in ((-0.42, 0.0, 0.45), (0.0, 0.0024, 1.0), (0.42, 0.0, 0.45)):
                rows.append([(x, y + d[0] * pitch * f_ + nn[0] * h_, z_ + d[1] * pitch * f_ + nn[1] * h_) for x in cx])
                tone.append(e * t_)
        g = sheet(np.array(rows)[::-1], sharp=80, soft=True)
        g = g if (g.face_normals()[0][:, 2] * g.face_normals()[1]).sum() > 0 else g.flip()
        tn = np.repeat(np.array(tone)[::-1], len(cx))[g.lv]
        k.add('oak', g, color=(0.92, 0.78, 0.55), grain='x', uv='box', cull=False, crevice=0, vcol=lambda p, nn: tn)
        k.add('oak', g.move(0, 0, -0.0012).flip(), color=(0.70, 0.58, 0.40), grain='x', uv='box', cull=False, crevice=0)
        for s in (-1, 1):      # cloth border
            x = s * (W / 2 - 0.012)
            ps = [(x, y, z_ + 0.0030) for y, z_ in P2[1:]]
            strip = np.array([[(x - 0.011, y, z_) for x, y, z_ in ps], [(x + 0.011, y, z_) for x, y, z_ in ps]])
            b = sheet(np.swapaxes(strip, 0, 1)[::-1], sharp=60)
            b = b if (b.face_normals()[0][:, 2] * b.face_normals()[1]).sum() > 0 else b.flip()
            k.add('fabric', b, color=col, uv='keep', cull=False)
        m = max(2, round(W / 0.35))
        for i in range(1, m):
            x = -W / 2 + W * i / m
            k.add('fabric', tube([(x, y, z_ + 0.0034) for y, z_ in P2[1:3]], 0.0011, 4, smooth=0, caps=None), color='#d8c39a', cull=False, crevice=0)
        for q in (0, 1):
            k.add('fabric', tube([(W / 2 - 0.07 - 0.007 * q, H / 2 - 0.02, D * 0.14), (W / 2 - 0.072, H / 2 - H * 0.72, D * 0.16)], 0.0011, 4, smooth=0, caps=None), color='#d8c39a', cull=False, crevice=0)
        k.add('oak', lathe([(0, 0), (0.0062, 0.002), (0.0080, 0.011), (0.0040, 0.034), (0, 0.036)], 10, sharp=60), at=(W / 2 - 0.072, H / 2 - H * 0.72 - 0.034, D * 0.16), color='#a88a62')


# ═════════════════════════════ column ═════════════════════════════

def square_ring(a: float, b: float, y: float, r=0.0, seg=2) -> list:
    return [(x, y, -z) for x, z in rrect(a, b, r, seg)]


@kind('column', budget=11000)
def column(k: Kit) -> None:
    """Cladding round a structural column; the box is the collider, so every variant fills it.

    0 round, fluted plaster on a brass-banded plinth         101 lobby, 109, 110 reception
    1 square, painted cast concrete with a colour field, bay number and corner guards   101 open plan, 103, 107
    2 riveted steel box of plates and angles, base bolted down      102, 103, 106 vault
    3 vertical oak battens over a dark core, brass trims     101 CEO, 105, 109
    4 round, board-marked concrete, hazard band, waterline   104, 110 under the decks
    5 book-matched stone with bronze shadow gaps             106, 109
    6 hand-made glazed tiles, every one a little crooked, brass corners    101 lift lobby, 102 bar, 105
    `color`: plaster (0), field (1), steel (2), core (3), band (4), stone (5), glaze (6)."""
    v = k.v % 7
    W, H, D = k.w, k.h, k.d
    y0, y1 = -H / 2, H / 2
    a = min(W, D)
    col = k.accent('#efe9dc', '#2a7c78', '#474b50', '#22262a', '#dfa728', '#efdcb8', '#2d6b5b')
    k.gap = 0.045
    if v == 0:
        R = a / 2 - 0.0005
        n = 24
        plinth = min(0.16, H * 0.06)
        # plinth: two steps, brass band
        k.add('stone', lathe([(R, 0), (R, plinth * 0.62), (R - 0.004, plinth * 0.66), (R - 0.004, plinth * 0.70)], 48, sharp=30), at=(0, y0, 0), color='#6b6660')
        k.add('brass', lathe([(R - 0.004, plinth * 0.70), (R - 0.0015, plinth * 0.72), (R - 0.0015, plinth * 0.86), (R - 0.006, plinth * 0.89), (R - 0.018, plinth * 0.90)], 48, sharp=26), at=(0, y0, 0))
        r0, r1 = R - 0.020, (R - 0.020) * 0.93
        ya, yb = y0 + plinth * 0.9, y1 - 0.23 * min(1, H / 3)
        m = n * 6
        rows = max(6, round((yb - ya) / 0.45))
        rings = []
        for t, dep in [(0.0, 0.0), (0.010, 0.0), (0.016, 0.45), (0.025, 0.80)] + [(q, 1.0) for q in np.linspace(0.042, 0.958, rows)] + [(0.975, 0.80), (0.984, 0.45), (0.990, 0.0), (1.0, 0.0)]:
            r = r0 + (r1 - r0) * t ** 1.3
            fl = 0.016 * (a / 0.5) * dep
            rings.append([((r - fl * abs(math.sin(math.pi * i / 6)) ** 0.8) * math.cos(TAU * i / m), ya + (yb - ya) * t, -(r - fl * abs(math.sin(math.pi * i / 6)) ** 0.8) * math.sin(TAU * i / m)) for i in range(m)])
        k.add('rubber', loft(rings, caps=False, sharp=62), color=col, uv='box', grain='y', cull=False, crevice=0.4)
        # neck and capital: rings, a flared bell, a square-free cap that meets the ceiling
        h = y1 - yb
        k.add('brass', lathe([(r1 + 0.0005, 0), (r1 + 0.005, 0.003), (r1 + 0.005, 0.014), (r1 + 0.0005, 0.017)], 48, sharp=26), at=(0, yb, 0))
        k.add('rubber', lathe([(r1, 0.015), (r1 + 0.002, h * 0.20), (r1 + (R - r1) * 0.30, h * 0.48), (R - 0.006, h * 0.70), (R - 0.001, h * 0.74), (R, h * 0.78), (R, h * 0.97), (R - 0.004, h)], 48, sharp=26), at=(0, yb, 0), color=col, uv='box')
    elif v == 1:
        c = 0.035
        w, d = W - 0.016, D - 0.016
        oct_ = lambda y, g=0.0: [(x, y, -z) for x, z in [(-w / 2 + c, -d / 2 + g), (w / 2 - c, -d / 2 + g), (w / 2 - g, -d / 2 + c), (w / 2 - g, d / 2 - c), (w / 2 - c, d / 2 - g), (-w / 2 + c, d / 2 - g), (-w / 2 + g, d / 2 - c), (-w / 2 + g, -d / 2 + c)]]
        fy = min(y0 + 1.25, y1 - 0.5)
        # formwork joints: two halves meet every 1.25 m with a small lip
        col_c = lambda p, n: 0.96 + 0.05 * np.sin(p[:, 1] * 3.1 + p[:, 0] * 5)
        pour = lambda a, b, **kw: k.add('concrete', loft([oct_(y) for y in np.linspace(a, b, max(2, round((b - a) / 0.55) + 1))], caps=False, sharp=20), uv='box', grain='y', cull=False,
                                        uvo=(1.2 - (a + b) / 2 + k.r(-1, 1) * max(0.0, 1.14 - (b - a) / 2), 1.2 + k.r(-0.7, 0.7)), **kw)
        pour(y0, fy, color=col.shade(1.9))
        cuts = [fy] + [q for q in np.arange(y0 + 2.5, y1 - 0.4, 1.25)] + [y1]
        for a_, b_ in zip(cuts[:-1], cuts[1:]):
            pour(a_, b_, color=(3.1, 3.15, 3.3), vcol=col_c)
        for y, t in ((fy, 0.030),):       # painted line over the field
            k.add('paint', loft([oct_(y + 0.035, -0.0008), oct_(y + 0.035 + t, -0.0008)], caps=False, sharp=20), color=col, uv='box', cull=False, crevice=0)
        for y in np.arange(y0 + 1.25, y1 - 0.4, 1.25):
            k.add('concrete', loft([oct_(y - 0.004, -0.0005), oct_(y, -0.0022), oct_(y + 0.004, -0.0005)], caps=False, sharp=15), color=(2.6, 2.64, 2.75), uv='box', cull=False)
        # tie holes with plugs
        for q in range(4):
            with k.frame(rot=(0, 90 * q, 0)):
                f = (d if q % 2 == 0 else w) / 2
                span = (w if q % 2 == 0 else d)
                for y in np.arange(y0 + 1.60, y1 - 0.35, 1.25):
                    for s in (-1, 1):
                        k.add('concrete', disc(0.015, 14, 'z'), at=(s * span * 0.27, y, f + 0.0006), color=(1.5, 1.5, 1.55), cull=False, crevice=0)
                if q in (0, 2):
                    hh = min(0.20, span * 0.36)
                    g, tw = set_type(('C4', 'C5')[q // 2], 'sans', 0.045, 1.08, 4)
                    k.add('paint', g.scale(hh, hh, 1).move(-tw * hh / 2, -hh / 2, 0), at=(0, min(y0 + 1.62, y1 - 0.3), f + 0.0010), color=col, uv='box', cull=False, crevice=0)
                    write(k, 'LOAD-BEARING, UNLIKE SOME', 0.016, at=(0, min(y0 + 1.62, y1 - 0.3) - hh * 0.72, f + 0.0006), color='#4d5257', maxw=span * 0.62)
        gh = min(1.15, H * 0.4)
        for sx in (-1, 1):      # folded stainless corner guards over the chamfers
            for sz in (-1, 1):
                p = np.array([(sx * (w / 2 + 0.0015), sz * (d / 2 - c - 0.030)), (sx * (w / 2 + 0.0015), sz * (d / 2 - c + 0.0006)), (sx * (w / 2 - c + 0.0006), sz * (d / 2 + 0.0015)), (sx * (w / 2 - c - 0.030), sz * (d / 2 + 0.0015))])
                V = [(x, y, z) for y in (y0 + 0.10, y0 + 0.10 + gh) for x, z in p]
                F = [(i, i + 1, i + 5, i + 4) for i in range(3)]
                g = Geo(V, F, sharp=20)
                g = g if (g.face_normals()[0][:, [0, 2]] * (sx, sz)).sum() > 0 else g.flip()
                k.add('metal', g, color='#c3c8cd', grain='y', uv='box', cull=False)
                for y in (y0 + 0.16, y0 + 0.10 + gh / 2, y0 + 0.04 + gh):
                    for ax in (0, 1):
                        with k.frame(at=(sx * (w / 2 + 0.0015), y, sz * (d / 2 - c - 0.015)) if ax == 0 else (sx * (w / 2 - c - 0.015), y, sz * (d / 2 + 0.0015)), rot=(0, 90 * sx, 0) if ax == 0 else (0, 0 if sz > 0 else 180, 0)):
                            hw.screw(k, 0.0040, 'flat', '#8a8f94')
        k.add('rubber', box(W, 0.10, D, 0.004, 1), at=(0, y0 + 0.05, 0), color='#1b1d20')
        k.add('paint', box(W - 0.004, 0.05, D - 0.004, 0.003, 1), at=(0, y1 - 0.025, 0), color='#e4e0d6')
    elif v == 2:
        t = 0.012
        bp = 0.022                     # base plate
        k.add('metal', box(W, bp, D, 0.002, 1), at=(0, y0 + bp / 2, 0), color=col.shade(1.3), uv='box')
        w, d = W - 0.036, D - 0.036
        k.add('paint', box(w - 0.030, H - bp, d - 0.030).drop('py ny'), at=(0, bp / 2, 0), color=col.shade(0.8), grain='y')
        leg = min(0.105, a * 0.21)
        L = H - bp - 0.012
        for sx in (-1, 1):     # corner angles
            for sz in (-1, 1):
                o = [(0, 0), (-leg, 0), (-leg, -t), (-t, -t), (-t, -leg), (0, -leg)]
                g = prism(o, L, 0.0016, 1).rot(x=-90)      # x stays, y → −z
                g = g.deform(lambda p, sx=sx, sz=sz: np.stack([p[:, 0] * sx, p[:, 1], -p[:, 2] * sz], 1))
                if sx * sz > 0:
                    g = g.flip()
                fn, ar = g.face_normals()
                cen = g.v.mean(0)
                if ((g.v[g.lv[g.ls]] - cen) * fn * ar[:, None]).sum() < 0:
                    g = g.flip()
                k.add('paint', g, at=(sx * w / 2, y0 + bp + L / 2, sz * d / 2), color=col, grain='y')
        # rivets: rows on the angles, batten plates with their own
        dome = lathe([(0.0095, 0), (0.0078, 0.0048), (0, 0.0072)], 8, sharp=80).rot(x=90)
        np_ = max(2, round((H - 0.7) / 0.78))
        plates = [y0 + 0.40 + (H - 0.75) * i / max(1, np_ - 1) for i in range(np_)]
        rp = max(0.13, a * 0.26)
        for q in range(4):
            with k.frame(rot=(0, 90 * q, 0)):
                f = (d if q % 2 == 0 else w) / 2
                sp = (w if q % 2 == 0 else d)
                gs = []
                n = max(6, round(L / 0.16))
                for i in range(n):
                    y = y0 + bp + 0.05 + (L - 0.1) * i / (n - 1)
                    on = any(abs(y - p) < rp / 2 + 0.02 for p in plates)
                    for s in (-1, 1):
                        gs.append(dome.move(s * (sp / 2 - leg * 0.52), y, f + (0.010 if on else 0.0)))
                for y in plates:
                    k.add('paint', box(sp - 0.022, rp, 0.010, 0.0018, 1), at=(0, y, f + 0.005), color=col.shade(1.08), grain='x')
                    for s in (-1, 1):
                        for u in (-1, 1):
                            gs.append(dome.move(s * (sp / 2 - leg * 0.52 - 0.045), y + u * rp * 0.30, f + 0.010))
                k.add('paint', join([g._like(uv=None) for g in gs]), color=col.shade(1.12), uv='box', crevice=0.6)
                # gussets and anchor bolts at the foot
                for s in (-0.30, 0.30):
                    k.add('paint', prism([(0, 0), (0.0165, 0), (0.0165, 0.012), (0.004, 0.16), (0, 0.16)], 0.010, 0.001, 1).rot(y=-90), at=(s * sp, y0 + bp, f - 0.001), color=col)
        # stencilled number, chipped where trolleys met it
        write(k, 'C-07', min(0.11, a * 0.2), at=(0, plates[min(1, np_ - 1)], d / 2 + 0.0106), color='#d8d2c2', bold=0.03, track=1.1)
        k.add('paint', box(W - 0.01, 0.012, D - 0.01, 0.001, 1), at=(0, y1 - 0.006, 0), color=col)
    elif v == 3:
        plinth = min(0.12, H * 0.05)
        k.add('brass', box(W - 0.012, plinth, D - 0.012, 0.002, 1), at=(0, y0 + plinth / 2, 0), color=BRONZE, grain='x')
        k.add('brass', box(W - 0.012, 0.05, D - 0.012, 0.002, 1), at=(0, y1 - 0.030, 0), color=BRONZE, grain='x')
        k.add('felt', box(W - 0.052, H - 0.01, D - 0.052).drop('py ny'), at=(0, 0, 0), color=col, grain='y')
        bw, bd = 0.030, 0.024
        ya, yb = y0 + plinth + 0.006, y1 - 0.062
        for q in range(4):
            with k.frame(rot=(0, 90 * q, 0)):
                f = (D if q % 2 == 0 else W) / 2
                sp = (W if q % 2 == 0 else D) - 0.052
                n = max(3, round(sp / 0.052))
                step = (sp - bw) / (n - 1)
                for i in range(n):
                    x = -sp / 2 + bw / 2 + step * i
                    s = 1.0 + k.r(-0.13, 0.10)
                    # long battens are jointed at staggered heights
                    cut = [ya, yb] if yb - ya < 2.6 else [ya, ya + (yb - ya) * (0.42 if (i + q) % 2 else 0.60), yb]
                    for e0, e1 in zip(cut[:-1], cut[1:]):
                        k.add('oak', box(bw, e1 - e0 - (0.0014 if len(cut) > 2 else 0), bd, 0.0028, 1).drop('nz'), at=(x, (e0 + e1) / 2, f - bd / 2 - 0.001), color=(s, s * 0.985, s * 0.96), grain='y')
        for sx in (-1, 1):
            for sz in (-1, 1):   # corner rods
                k.add('brass', cyl(0.0085, yb - ya + 0.01, seg=10, caps='none'), at=(sx * (W / 2 - 0.013), (ya + yb) / 2, sz * (D / 2 - 0.013)), color=BRONZE, grain='y')
    elif v == 4:
        R = a / 2 - 0.0008
        n = 20
        # boards: facets with small ridges between them and slightly different depths
        off = [k.r(-0.0022, 0.0) for _ in range(n)]
        tint = [k.r(0.92, 1.08) for _ in range(n)]
        lifts = [y0] + list(np.arange(y0 + 1.2, y1 - 0.4, 1.2)) + [y1]

        def wet(p, nn):
            # damp foot, tide line, dry top
            line = 0.62 + 0.05 * np.sin(np.arctan2(p[:, 0], p[:, 2]) * 2.0)
            w = np.clip((line - (p[:, 1] - y0)) / 0.10, 0, 1)
            q = 1.0 - 0.42 * w
            return np.stack([q, q * (1 - 0.02 * w), q * (1 - 0.06 * w)], 1)
        for i in range(n):
            a0, a1 = TAU * i / n, TAU * (i + 1) / n
            r = R - 0.002 + off[i]
            for u, w in zip(lifts[:-1], lifts[1:]):      # one pour at a time: the texture's own saw cuts stay outside
                ys = np.unique(np.concatenate([np.linspace(u, w, max(2, round((w - u) / 0.6) + 1)), [q for q in (y0 + 0.50, y0 + 0.60, y0 + 0.72) if u < q < w]]))
                g = sheet(np.array([[(rr * math.sin(t), y, rr * math.cos(t)) for t, rr in ((a0, R - 0.004), (a0 + 0.012, r), ((a0 + a1) / 2, r), (a1 - 0.012, r), (a1, R - 0.004))] for y in ys]), sharp=16)
                g = g if (g.face_normals()[0][:, [0, 2]] * (math.sin((a0 + a1) / 2), math.cos((a0 + a1) / 2))).sum() > 0 else g.flip()
                t = tint[i] * k.r(0.96, 1.04)
                k.add('concrete', g, color=(1.45 * t, 1.44 * t, 1.42 * t), uv='box', grain='y', cull=False, vcol=wet, uvo=(1.2 - (u + w) / 2 + k.r(-0.4, 0.4), 1.2 + k.r(-0.8, 0.8)))
        # lift joints
        for y in np.arange(y0 + 1.2, y1 - 0.4, 1.2):
            k.add('concrete', torus(R - 0.0024, 0.0028, 40, 5), at=(0, y, 0), color=(0.9, 0.9, 0.9), cull=False, uv='box')
        # hazard band: slanted fields wrapped round the drum
        hb = min(0.24, H * 0.09)
        yb = min(y0 + 1.28, y1 - 0.7)
        m = max(8, round(TAU * R / 0.16))
        for i in range(m):
            for e, c in ((0, col), (1, lin('#17181a'))):
                b0, b1 = TAU * (i + e * 0.5) / m, TAU * (i + e * 0.5 + 0.5) / m
                sl = hb * 0.62 / R
                P = [[((R + 0.0014) * math.sin(t + sl * q), yb + hb * q, (R + 0.0014) * math.cos(t + sl * q)) for t in np.linspace(b0, b1, 4)] for q in np.linspace(0, 1, 7)]
                g = sheet(np.array(P), sharp=60)
                g = g if (g.face_normals()[0] * (g.v[g.lv[g.ls]] * (1, 0, 1))).sum() > 0 else g.flip()
                k.add('paint', g, color=c, uv='box', cull=False, crevice=0)
        bend = lambda p: np.stack([(R + p[:, 2] + 0.001) * np.sin(p[:, 0] / R), p[:, 1], (R + p[:, 2] + 0.001) * np.cos(p[:, 0] / R)], 1)
        hh = min(0.22, R * 0.7)
        for yaw in (0, 180):
            text_round(k, 'B2', hh, R + 0.0008, at=(0, yb + hb + 0.09 + hh / 2, 0), yaw=yaw, color='#e6e1d2', weight=0.20, stencil=True)
        # flood mark
        write(k, 'HIGH WATER, Q3', 0.020, at=(0, y0 + 0.70, 0), rot=(0, 24, 0), color='#3f8f5a', bend=bend, res=1)
        k.add('paint', lathe([(R + 0.0006, -0.004), (R + 0.0006, 0.004)], 40, sharp=60), at=(0, y0 + 0.655, 0), color='#3f8f5a', cull=False, crevice=0)
    elif v == 5:
        pl = min(0.14, H * 0.05)
        g8 = 0.008
        k.add('brass', box(W - 2 * g8 - 0.012, H - 0.004, D - 2 * g8 - 0.012).drop('py ny'), at=(0, 0, 0), color=BRONZE, grain='y')
        k.add('marble', box(W, pl, D, 0.003, 1), at=(0, y0 + pl / 2, 0), color=(0.30, 0.27, 0.25))
        rows = max(1, round((H - pl - 0.05) / 1.35))
        ph = (H - pl - 0.05 - g8 * (rows + 1)) / rows
        t = 0.020
        for r in range(rows):
            y = y0 + pl + g8 + ph / 2 + r * (ph + g8)
            ou = (k.r(0, 2.0), k.r(0, 2.0))
            for q in range(4):
                with k.frame(rot=(0, 90 * q, 0)):
                    f = (D if q % 2 == 0 else W) / 2
                    sp = (W if q % 2 == 0 else D)
                    # mitred slabs with a bronze bead in the corner; neighbours mirror each other
                    pw = sp - 0.026
                    s = box(pw, ph, t, 0.0014, 1)
                    m = s.v[s.lv]
                    uv = np.stack([(m[:, 0] if q % 2 == 0 else -m[:, 0]) + ou[0], m[:, 1] + ou[1] + r * 0.4], 1)
                    k.add('marble', s._like(uv=uv).drop('nz'), at=(0, y, f - t / 2 - 0.0004), color=col, uv='keep', uvo=(0, 0))
        for sx in (-1, 1):
            for sz in (-1, 1):
                k.add('brass', box(0.0155, H - pl - 0.05, 0.0155, 0.0030, 2).drop('py ny'), at=(sx * (W / 2 - 0.0095), (pl - 0.05) / 2, sz * (D / 2 - 0.0095)), color=BRONZE, grain='y')
        k.add('brass', box(W, 0.044, D, 0.003, 1), at=(0, y1 - 0.022, 0), color=BRONZE, grain='x')
    else:
        pl = 0.085
        k.add('stone', box(W, pl, D, 0.004, 1), at=(0, y0 + pl / 2, 0), color='#33383a')
        c = 0.012
        w, d = W - 0.012, D - 0.012
        k.add('concrete', box(w - 0.008, H - 0.004, d - 0.008).drop('py ny'), at=(0, 0, 0), color=(2.2, 2.05, 1.85), uv='box')
        th = 0.100
        ny = max(4, round((H - pl - 0.07) / th))
        th = (H - pl - 0.07) / ny
        V, F, T = [], [], []
        for q in range(4):
            sp = (w if q % 2 == 0 else d) - 2 * c
            f = (d if q % 2 == 0 else w) / 2
            nx = max(2, round(sp / 0.100))
            tw = sp / nx
            cq, sq = math.cos(q * math.pi / 2), math.sin(q * math.pi / 2)
            for j in range(ny):
                for i in range(nx):
                    x, y = -sp / 2 + (i + 0.5) * tw, y0 + pl + 0.004 + (j + 0.5) * th
                    a_, b_ = tw / 2 - 0.0013 - k.r(0, 0.0006), th / 2 - 0.0013 - k.r(0, 0.0006)
                    tx, ty = k.r(-1, 1) * 0.020, k.r(-1, 1) * 0.020
                    z = f - 0.0010 + k.r(-0.0008, 0.0004)
                    o = len(V)
                    for u, v_ in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                        p = (x + u * a_, y + v_ * b_, z + tx * u * a_ + ty * v_ * b_)
                        V.append((p[0] * cq + p[2] * sq, p[1], -p[0] * sq + p[2] * cq))
                    F.append((o, o + 1, o + 2, o + 3))
                    T += [(0.62 + 0.62 * k.r() ** 1.2) * (0.55 if k.r() < 0.06 else 1.0)] * 4
        g = Geo(V, F, sharp=10)
        tn = np.array(T)
        k.add('gloss', g, color=col, uv='box', cull=False, crevice=0, vcol=lambda p, nn: tn)
        for sx in (-1, 1):
            for sz in (-1, 1):
                k.add('brass', box(0.0165, H - pl, 0.0165, 0.0055, 2).drop('py ny'), at=(sx * (W / 2 - 0.0085), pl / 2, sz * (D / 2 - 0.0085)), grain='y')
        k.add('brass', box(W, 0.030, D, 0.003, 1), at=(0, y1 - 0.035, 0), grain='x')
        k.add('paint', box(W - 0.010, 0.022, D - 0.010), at=(0, y1 - 0.011, 0), color='#e9e4d8')


# ═════════════════════════════ railing ═════════════════════════════

@kind('railing', budget=14000)
def railing(k: Kit) -> None:
    """Runs along x (the game turns it when the box is longer in z). Same from both sides; ends finish flush, so runs join.

    0 frameless glass in a floor channel, oak rail            101, 109, 110
    1 round steel posts and vertical rods                     102, 108, 110
    2 ornamental: bronze posts, overlapping circles and squares in brass    105, 106, 109
    3 blackened flat bar, wire mesh infill, timber handrail   102 balcony, 103
    4 tube and knuckle barrier with a kick plate              104, 103, 107
    5 steel posts with five tensioned ropes, slim rail        110 terraces and deck, 108
    `color`: channel (0), steel (1, 3, 4, 5), panel ground plate (2)."""
    v = k.v % 6
    W, H, D = k.w, k.h, k.d
    y0, y1 = -H / 2, H / 2
    col = k.accent('#3a3d42', '#c3c8cd', '#2b241c', BLACKENED, '#d9a92f', '#8f959b')
    k.gap = 0.03
    pitch = {0: 1.25, 1: 1.3, 2: 1.15, 3: 1.35, 4: 1.5, 5: 1.45}[v]
    n = max(1, round(W / pitch))
    if v == 0:
        ch, cw = 0.105, min(D * 0.80, 0.062)
        k.add('metal', box(W, ch, cw, 0.0022, 2), at=(0, y0 + ch / 2, 0), color=col, grain='x')
        k.add('plastic', box(W - 0.002, 0.004, 0.024), at=(0, y0 + ch + 0.0008, 0), color='#0f1012')
        for i in range(n):       # cover joints with countersunk screws
            x = -W / 2 + W * (i + 0.5) / n
            for s in (-1, 1):
                for dx in (-0.25, 0.25):
                    with k.frame(at=(x + dx * W / n * 1.6, y0 + ch * 0.5, s * cw / 2), rot=(0, 0 if s > 0 else 180, 0)):
                        hw.screw(k, 0.0042, 'flat', '#8a8f94')
        gh0, gh1 = y0 + ch - 0.002, y1 - 0.030
        pw = W / n
        for i in range(n):
            x = -W / 2 + pw * (i + 0.5)
            w_ = pw - 0.012
            for s in (-1, 1):
                k.add('clear', plane(w_, gh1 - gh0).rot(y=0 if s > 0 else 180), at=(x, (gh0 + gh1) / 2, s * 0.0085), color=(0.030, 0.045, 0.040), cull=False, crevice=0)
            for s in (-1, 1):     # polished green edges with the interlayer line
                k.add('clear', box(0.0016, gh1 - gh0, 0.017), at=(x + s * w_ / 2, (gh0 + gh1) / 2, 0), color=(0.12, 0.34, 0.26), cull=False, crevice=0)
                k.add('clear', box(0.0018, gh1 - gh0, 0.0014), at=(x + s * w_ / 2, (gh0 + gh1) / 2, 0), color=(0.7, 0.8, 0.76), cull=False, crevice=0)
        # oak rail: rounded section with a groove that sits on the glass
        rw, rh = min(D - 0.002, 0.066), 0.044
        o = round_poly([(-rw / 2, 0), (-0.011, 0), (-0.011, 0.012), (0.011, 0.012), (0.011, 0), (rw / 2, 0), (rw / 2, rh), (-rw / 2, rh)], [0.010, 0.001, 0, 0, 0.001, 0.010, 0.017, 0.017], 4)
        nr = max(1, round(W / 2.4))
        for i in range(nr):
            s = 1 + 0.05 * math.sin(i * 2.3)
            k.add('oak', prism(o, W / nr - (0.0010 if nr > 1 else 0)).rot(y=90), at=(-W / 2 + W / nr * (i + 0.5), y1 - rh, 0), color=(s, s, s), grain='x')
        k.add('metal', box(W - 0.004, 0.003, 0.021), at=(0, y1 - rh - 0.0008, 0), color='#9aa0a6', grain='x')
        # manifestation dots at eye height of a child
        for i in range(n):
            x = -W / 2 + pw * (i + 0.5)
            m = max(3, int(pw / 0.09))
            k.add('frost', join([disc(0.009, 10, 'z').move((q - (m - 1) / 2) * 0.09, 0, 0) for q in range(m)]), at=(x, y0 + H * 0.62, 0.0092), color='#e9eef0', cull=False, crevice=0)
    elif v in (1, 5):
        rp = 0.021 if v == 1 else 0.0
        rr = 0.0215
        yt = y1 - rr
        xs = [-W / 2 + 0.040 + (W - 0.080) * i / n for i in range(n + 1)]
        for x in xs:
            if v == 1:
                k.add('metal', cyl(rp, H - 0.075, seg=18, caps='none'), at=(x, y0 + 0.006 + (H - 0.075) / 2, 0), color=col, grain='y')
                k.add('metal', cyl(0.0105, 0.075, seg=12, caps='none'), at=(x, yt - 0.045, 0), color=col, grain='y')
                k.add('metal', lathe([(rp * 0.4, H - 0.069), (rp, H - 0.0705)][::-1], 18, sharp=30), at=(x, y0, 0), color=col)
                k.add('metal', prism([(-0.024, 0), (0.024, 0), (0.017, 0.012), (-0.017, 0.012)], 0.020, 0.0015, 1), at=(x, yt - 0.026, 0), color=col)
                k.add('metal', lathe([(0.040, 0), (0.040, 0.004), (0.036, 0.007), (rp + 0.002, 0.009), (rp + 0.001, 0.013)], 28, sharp=28) if D >= 0.079 else lathe([(D / 2, 0), (D / 2, 0.004), (rp + 0.001, 0.010)], 28, sharp=28), at=(x, y0, 0), color=col)
            else:
                k.add('paint', box(0.012, H - 0.050, min(D * 0.75, 0.055), 0.0016, 1), at=(x, y0 + (H - 0.050) / 2, 0), color=col, grain='y')
                k.add('paint', box(0.090, 0.010, D, 0.0016, 1), at=(float(np.clip(x, -W / 2 + 0.045, W / 2 - 0.045)), y0 + 0.005, 0), color=col)
                for s in (-1, 1):
                    for u in (-1, 1):
                        with k.frame(at=(float(np.clip(x, -W / 2 + 0.045, W / 2 - 0.045)) + s * 0.033, y0 + 0.010, u * (D / 2 - 0.013)), rot=(-90, 0, 0)):
                            hw.screw(k, 0.0055, 'hex')
        if v == 1:
            k.add('metal', cyl(rr, W, seg=20, axis='x', bevel=0.002, bseg=1), at=(0, yt, 0), color=col, grain='x')
            ya, yb = y0 + 0.095, yt - 0.085
            for y in (ya, yb):
                k.add('metal', cyl(0.0095, W - 0.03, seg=10, axis='x', caps='none'), at=(0, y, 0), color=col, grain='x')
            for a_, b_ in zip(xs[:-1], xs[1:]):
                m = max(2, round((b_ - a_) / 0.105))
                for i in range(1, m):
                    x = a_ + (b_ - a_) * i / m
                    k.add('metal', cyl(0.0062, yb - ya, seg=8, caps='none'), at=(x, (ya + yb) / 2, 0), color=col, grain='y', crevice=0.5)
        else:
            k.add('oak', box(W, 0.030, min(D, 0.070), 0.006, 2), at=(0, y1 - 0.015, 0), color='#ffffff', grain='x')
            k.add('paint', box(W - 0.01, 0.008, 0.040, 0.001, 1), at=(0, y1 - 0.034, 0), color=col)
            m = max(3, round((H - 0.20) / 0.145))
            for i in range(m):
                y = y0 + 0.095 + (H - 0.20) * i / (m - 1) * 0.96
                k.add('metal', cyl(0.0027, W - 0.05, seg=6, axis='x', caps='none'), at=(0, y, 0), color='#c9ced4', grain='x', cull=False, crevice=0)
                for x, s in ((xs[0], 1), (xs[-1], -1)):   # tensioners on the end posts
                    k.add('metal', cyl(0.0055, 0.075, seg=10, bevel=0.001, bseg=1, axis='x'), at=(x + s * 0.052, y, 0), color='#c9ced4')
                    k.add('metal', prism([(0.0085 * math.cos(q * 60 * DEG), 0.0085 * math.sin(q * 60 * DEG)) for q in range(6)], 0.008, 0.0008, 1).rot(y=90), at=(x + s * 0.092, y, 0), color='#aeb4ba')
                for x in xs[1:-1]:
                    k.add('rubber', cyl(0.0058, 0.0165, seg=8, axis='x'), at=(x, y, 0), color='#15171a')
    elif v == 2:
        br = '#ffffff'
        rw = min(D - 0.004, 0.066)
        o = round_poly([(-rw * 0.34, 0), (rw * 0.34, 0), (rw * 0.5, 0.010), (rw * 0.5, 0.022), (rw * 0.36, 0.034), (-rw * 0.36, 0.034), (-rw * 0.5, 0.022), (-rw * 0.5, 0.010)], 0.005, 3)
        k.add('brass', prism(o, W).rot(y=90), at=(0, y1 - 0.034, 0), color=br, grain='x')
        ya, yb = y0 + 0.10, y1 - 0.075
        for y in (ya, yb):
            k.add('brass', box(W - 0.01, 0.014, 0.018, 0.0015, 1), at=(0, y, 0), color=AGED, grain='x')
        xs = [-W / 2 + 0.022 + (W - 0.044) * i / n for i in range(n + 1)]
        pw = 0.040
        for x in xs:
            k.add('brass', box(pw, H - 0.036, min(pw, D - 0.006), 0.0018, 1), at=(x, y0 + (H - 0.036) / 2, 0), color=BRONZE, grain='y')
            for s in (-1, 1):    # reeded face
                for u in (-0.009, 0.0, 0.009):
                    k.add('brass', box(0.0045, H * 0.60, 0.003, 0.0012, 1), at=(x + u, y0 + H * 0.52, s * min(pw, D - 0.006) / 2), color=br, grain='y')
            bw_ = min(0.066, D - 0.001)
            xb = float(np.clip(x, -W / 2 + 0.033, W / 2 - 0.033))
            k.add('brass', box(0.066, 0.060, bw_, 0.003, 1), at=(xb, y0 + 0.030, 0), color=BRONZE)
            k.add('brass', box(0.056, 0.012, bw_ - 0.010, 0.003, 1), at=(xb, y0 + 0.066, 0), color=AGED)
        t = 0.0125
        for a_, b_ in zip(xs[:-1], xs[1:]):
            x0_, x1_ = a_ + pw / 2, b_ - pw / 2
            h_ = yb - ya - 0.014
            m = max(1, round((x1_ - x0_) / (h_ * 0.62)))
            cw = (x1_ - x0_) / m
            cy_ = (ya + yb) / 2
            gs, bs = [], []
            R = min(cw, h_) * 0.5
            hoop = lambda r, x: tube([(x + r * math.cos(TAU * i / 48), cy_ + r * math.sin(TAU * i / 48), 0) for i in range(48)], t / 2, 4, smooth=0, closed=True).deform(lambda p: np.stack([p[:, 0], p[:, 1], p[:, 2] * 1.5], 1)).shade(sharp=30)
            for i in range(m):
                x = x0_ + cw * (i + 0.5)
                gs.append(hoop(R * 0.985, x))
                gs.append(hoop(R * 0.62, x))
                q = R * 0.62 * 0.7071
                for (ax, ay), (bx, by) in (((-1, 1), (1, 1)), ((1, 1), (1, -1)), ((1, -1), (-1, -1)), ((-1, -1), (-1, 1))):
                    gs.append(bar((x + ax * q, cy_ + ay * q, 0), (x + bx * q, cy_ + by * q, 0), 0.012, 0.009))
                for s in (-1, 1):
                    gs.append(bar((x, cy_ + s * R * 0.62, 0), (x, cy_ + s * h_ / 2, 0), 0.013, 0.010, up=(1, 0, 0)))
                    bs.append(lathe(ball(0.013, 6), 12, sharp=80).move(x, cy_ + s * R * 0.80, 0))
                bs.append(lathe(ball(0.021, 8), 16, sharp=80).move(x, cy_, 0))
                gs.append(bar((x - R * 0.62 * 0.7071, cy_, 0), (x + R * 0.62 * 0.7071, cy_, 0), 0.008, 0.006))
                gs.append(bar((x, cy_ - R * 0.62 * 0.7071, 0), (x, cy_ + R * 0.62 * 0.7071, 0), 0.008, 0.006, up=(1, 0, 0)))
                if i:
                    gs.append(bar((x - cw / 2, cy_ - h_ / 2, 0), (x - cw / 2, cy_ + h_ / 2, 0), 0.013, 0.010, up=(1, 0, 0)))
            k.add('brass', join([g._like(uv=None) for g in gs]), color=AGED, uv='box', crevice=0.7)
            k.add('brass', join([g._like(uv=None) for g in bs]), color=br, uv='box')
        k.add('paint', box(W - 0.02, 0.004, min(D * 0.4, 0.03)), at=(0, ya - 0.009, 0), color=col)
    elif v == 3:
        fw, ft = min(0.045, D * 0.62), 0.010
        xs = [-W / 2 + ft / 2 + (W - ft) * i / n for i in range(n + 1)]
        for x in xs:
            k.add('paint', box(ft, H - 0.036, fw, 0.0014, 1), at=(x, y0 + (H - 0.036) / 2, 0), color=col, grain='y')
            xb = float(np.clip(x, -W / 2 + 0.05, W / 2 - 0.05))
            k.add('paint', box(0.100, 0.010, D, 0.0014, 1), at=(xb, y0 + 0.005, 0), color=col)
            for s in (-1, 1):
                with k.frame(at=(xb + s * 0.036, y0 + 0.010, 0), rot=(-90, 0, 0)):
                    hw.screw(k, 0.0065, 'hex', '#7d838a')
        k.add('paint', box(W, 0.008, fw, 0.0012, 1), at=(0, y1 - 0.040, 0), color=col, grain='x')
        k.add('oak', box(W, 0.036, min(D, 0.062), 0.009, 3), at=(0, y1 - 0.018, 0), color=(0.62, 0.50, 0.40), grain='x')
        ya, yb = y0 + 0.085, y1 - 0.070
        for a_, b_ in zip(xs[:-1], xs[1:]):
            x0_, x1_ = a_ + ft / 2 + 0.012, b_ - ft / 2 - 0.012
            w_, h_ = x1_ - x0_, yb - ya
            with k.frame(at=((x0_ + x1_) / 2, (ya + yb) / 2, 0)):
                e = 0.020
                k.add('paint', prism(rrect(w_, h_), 0.014, 0.0012, 1, holes=[rrect(w_ - 2 * e, h_ - 2 * e)]), color=col, uv='box')
                # woven wire: crimped bars in two directions
                wp = 0.050
                nx, ny = max(2, round((w_ - 2 * e) / wp)), max(2, round((h_ - 2 * e) / wp))
                gs = [rod((-w_ / 2 + e + (w_ - 2 * e) * i / nx, -h_ / 2 + e * 0.8, 0.0017), (-w_ / 2 + e + (w_ - 2 * e) * i / nx, h_ / 2 - e * 0.8, 0.0017), 0.0019, 5) for i in range(1, nx)]
                gs += [rod((-w_ / 2 + e * 0.8, -h_ / 2 + e + (h_ - 2 * e) * i / ny, -0.0017), (w_ / 2 - e * 0.8, -h_ / 2 + e + (h_ - 2 * e) * i / ny, -0.0017), 0.0019, 5) for i in range(1, ny)]
                k.add('paint', join([g._like(uv=None) for g in gs]), color=col.shade(1.25), uv='box', cull=False, crevice=0.3)
                for sx in (-1, 1):
                    for sy in (-1, 1):
                        k.add('paint', box(0.016, 0.028, 0.008, 0.001, 1), at=(sx * (w_ / 2 + 0.004), sy * h_ * 0.36, 0), color=col)
                        for sz in (-1, 1):
                            with k.frame(at=(sx * (w_ / 2 - e / 2), sy * h_ * 0.36, sz * 0.0072), rot=(0, 0 if sz > 0 else 180, 0)):
                                hw.screw(k, 0.0045, 'hex', '#7d838a')
    else:
        r = min(0.0215, D * 0.28)
        xs = [-W / 2 + 0.032 + (W - 0.064) * i / n for i in range(n + 1)]
        yt, ym = y1 - r * 1.32, y0 + H * 0.52
        worn = lambda p, nn: 0.93 + 0.09 * np.sin(p[:, 0] * 7.3 + p[:, 1] * 3.1)
        for y in (yt, ym):
            k.add('paint', cyl(r, W, seg=16, axis='x', bevel=0.002, bseg=1), at=(0, y, 0), color=col, grain='x', vcol=worn)
        for x in xs:
            k.add('paint', cyl(r, H - r * 1.32, seg=16, caps='none'), at=(x, y0 + (H - r * 1.32) / 2, 0), color=col, grain='y')
            for y in (yt, ym):     # cast knuckles with set screws
                k.add('metal', cyl(r * 1.32, r * 3.2, seg=18, bevel=0.003, bseg=1, axis='x'), at=(float(np.clip(x, -W / 2 + r * 1.6, W / 2 - r * 1.6)), y, 0), color='#9aa0a6')
                k.add('metal', cyl(r * 1.32, r * 2.0, seg=18, bevel=0.003, bseg=1), at=(x, y - r * 1.5, 0), color='#9aa0a6')
                with k.frame(at=(x, y - r * 1.9, r * 1.32)):
                    hw.screw(k, 0.0045)
            k.add('metal', cyl(min(D / 2, 0.052), 0.010, seg=24, bevel=0.002, bseg=1), at=(float(np.clip(x, -W / 2 + 0.05, W / 2 - 0.05)), y0 + 0.005, 0), color='#9aa0a6')
            k.add('metal', cyl(r * 1.35, 0.045, seg=18, bevel=0.003, bseg=1), at=(x, y0 + 0.030, 0), color='#9aa0a6')
        # kick plate with worn hazard paint
        kh = 0.135
        k.add('paint', box(W - 0.02, kh, 0.004, 0.0008, 1), at=(0, y0 + 0.030 + kh / 2, r + 0.0025), color=col, grain='x')
        m = max(4, round(W / 0.22))
        for i in range(m):
            x = -W / 2 + 0.01 + (W - 0.02) * i / m
            w_ = (W - 0.02) / m
            q = [(0, 0), (w_ * 0.45, 0), (min(w_ * 0.95, W / 2 - 0.01 - x), kh - 0.002), (w_ * 0.50, kh - 0.002)]
            k.add('paint', prism(q, 0.0002).drop('nz'), at=(x, y0 + 0.031, r + 0.0050), color='#1b1c1e', cull=False, crevice=0)
        for x in xs:
            with k.frame(at=(float(np.clip(x, -W / 2 + 0.03, W / 2 - 0.03)), y0 + 0.030 + kh * 0.7, r + 0.0046)):
                hw.screw(k, 0.0055)
        if W > 1.0:       # small enamelled sign on the middle rail
            with k.frame(at=(xs[0] + min(0.5, W * 0.25), ym - r - 0.095, r * 0.6), rot=(-3, 0, 1.2)):
                k.add('gloss', prism(rrect(0.24, 0.15, 0.010, 4), 0.0016, 0.0005, 1), color='#efe9da')
                write(k, 'MIND THE GAP', 0.021, at=(0, 0.032, 0.0008), color=INK, maxw=0.20)
                write(k, 'IT HAS OWNERSHIP ISSUES', 0.0095, at=(0, -0.002, 0.0008), color='#a8402f', maxw=0.20)
                k.add('paint', plane(0.20, 0.0022), at=(0, -0.030, 0.0012), color=INK, cull=False, crevice=0)
                write(k, 'FACILITIES', 0.0085, at=(0, -0.047, 0.0008), color='#5d6670', track=1.3)
                for s in (-1, 1):
                    k.add('metal', torus(0.010, 0.0014, 12, 5).rot(x=90), at=(s * 0.085, 0.082, 0), color='#9aa0a6', cull=False)
