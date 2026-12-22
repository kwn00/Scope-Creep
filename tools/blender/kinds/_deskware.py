"""Private helpers of deskware.py: a stroke font for everything handwritten or printed at arm's length, flat ink
shapes, sheets of paper, small stationery and a cloth simulation for garments.

Text made of ribbons stays sharp at 40 cm, where a cell of the printed atlas (2 px/mm) is a blur. One letter costs
about 15 triangles. Ribbons lie in the XY plane facing +Z, y = 0 is the baseline.
"""
from __future__ import annotations

import hashlib
import json
import math
import os

import bpy
import numpy as np

from kit import *

# ───────────────────────────── stroke font ─────────────────────────────


def _a(cx, cy, rx, ry, a0, a1, n=7):
    return [(cx + rx * math.cos((a0 + (a1 - a0) * i / n) * DEG), cy + ry * math.sin((a0 + (a1 - a0) * i / n) * DEG)) for i in range(n + 1)]


#: glyph → (width, strokes), cap height = 1
FONT: dict[str, tuple[float, list[list[tuple[float, float]]]]] = {
    ' ': (0.34, []),
    'A': (0.70, [[(0, 0), (0.35, 1), (0.70, 0)], [(0.12, 0.33), (0.58, 0.33)]]),
    'B': (0.60, [[(0, 0.53), (0, 1), (0.30, 1), *_a(0.30, 0.765, 0.24, 0.235, 90, -90, 5)[1:], (0, 0.53)], [(0, 0.53), (0.32, 0.53), *_a(0.32, 0.265, 0.28, 0.265, 90, -90, 5)[1:], (0, 0), (0, 0.53)]]),
    'C': (0.66, [_a(0.38, 0.5, 0.38, 0.5, 48, 312, 10)]),
    'D': (0.66, [[(0, 0), (0, 1), (0.24, 1), *_a(0.24, 0.5, 0.42, 0.5, 90, -90, 8), (0, 0)]]),
    'E': (0.54, [[(0.54, 1), (0, 1), (0, 0), (0.54, 0)], [(0, 0.52), (0.45, 0.52)]]),
    'F': (0.52, [[(0.52, 1), (0, 1), (0, 0)], [(0, 0.52), (0.43, 0.52)]]),
    'G': (0.70, [[*_a(0.38, 0.5, 0.38, 0.5, 48, 322, 10), (0.70, 0.46), (0.42, 0.46)]]),
    'H': (0.62, [[(0, 0), (0, 1)], [(0.62, 0), (0.62, 1)], [(0, 0.52), (0.62, 0.52)]]),
    'I': (0.14, [[(0.07, 0), (0.07, 1)]]),
    'J': (0.42, [[(0.42, 1), (0.42, 0.24), *_a(0.21, 0.22, 0.21, 0.22, 0, -165, 6)]]),
    'K': (0.60, [[(0, 0), (0, 1)], [(0.56, 1), (0, 0.40)], [(0.18, 0.58), (0.60, 0)]]),
    'L': (0.50, [[(0, 1), (0, 0), (0.50, 0)]]),
    'M': (0.78, [[(0, 0), (0.05, 1), (0.39, 0.28), (0.73, 1), (0.78, 0)]]),
    'N': (0.64, [[(0, 0), (0, 1), (0.64, 0), (0.64, 1)]]),
    'O': (0.76, [_a(0.38, 0.5, 0.38, 0.5, 90, 450, 14)]),
    'P': (0.56, [[(0, 0), (0, 1), (0.30, 1), *_a(0.30, 0.74, 0.26, 0.26, 90, -90, 6), (0, 0.48)]]),
    'Q': (0.78, [_a(0.38, 0.5, 0.38, 0.5, 90, 450, 14), [(0.46, 0.26), (0.78, -0.08)]]),
    'R': (0.60, [[(0, 0), (0, 1), (0.30, 1), *_a(0.30, 0.75, 0.26, 0.25, 90, -90, 6), (0, 0.50)], [(0.28, 0.50), (0.60, 0)]]),
    'S': (0.56, [[*_a(0.28, 0.75, 0.255, 0.25, 40, 270, 7), *_a(0.28, 0.25, 0.28, 0.25, 90, -145, 7)[1:]]]),
    'T': (0.62, [[(0, 1), (0.62, 1)], [(0.31, 1), (0.31, 0)]]),
    'U': (0.62, [[(0, 1), (0, 0.30), *_a(0.31, 0.30, 0.31, 0.30, 180, 360, 8), (0.62, 1)]]),
    'V': (0.66, [[(0, 1), (0.33, 0), (0.66, 1)]]),
    'W': (0.94, [[(0, 1), (0.22, 0), (0.47, 0.72), (0.72, 0), (0.94, 1)]]),
    'X': (0.62, [[(0, 1), (0.62, 0)], [(0.62, 1), (0, 0)]]),
    'Y': (0.62, [[(0, 1), (0.31, 0.46), (0.62, 1)], [(0.31, 0.46), (0.31, 0)]]),
    'Z': (0.60, [[(0, 1), (0.60, 1), (0, 0), (0.60, 0)]]),
    '0': (0.58, [_a(0.29, 0.5, 0.29, 0.5, 90, 450, 12)]),
    '1': (0.26, [[(0, 0.78), (0.24, 1), (0.24, 0)]]),
    '2': (0.56, [[*_a(0.27, 0.72, 0.27, 0.28, 165, -25, 7), (0, 0), (0.56, 0)]]),
    '3': (0.56, [[*_a(0.26, 0.765, 0.24, 0.235, 150, -80, 6), *_a(0.27, 0.265, 0.28, 0.265, 85, -150, 7)]]),
    '4': (0.60, [[(0.44, 0), (0.44, 1), (0, 0.30), (0.60, 0.30)]]),
    '5': (0.56, [[(0.50, 1), (0.08, 1), (0.04, 0.56), *_a(0.27, 0.31, 0.28, 0.31, 125, -145, 8)]]),
    '6': (0.56, [[(0.46, 1), (0.16, 0.62), *_a(0.28, 0.30, 0.28, 0.30, 150, 510, 11)]]),
    '7': (0.54, [[(0, 1), (0.54, 1), (0.18, 0)]]),
    '8': (0.56, [_a(0.28, 0.76, 0.23, 0.24, -90, 270, 10), _a(0.28, 0.26, 0.28, 0.26, 90, 450, 11)]),
    '9': (0.56, [[(0.12, 0), (0.42, 0.42), *_a(0.28, 0.70, 0.28, 0.30, -30, 330, 11)]]),
    '.': (0.08, [[(0.04, 0), (0.04, 0.14)]]),
    ',': (0.10, [[(0.06, 0.05), (0, -0.14)]]),
    ':': (0.08, [[(0.04, 0.06), (0.04, 0.20)], [(0.04, 0.50), (0.04, 0.64)]]),
    '!': (0.08, [[(0.04, 1), (0.04, 0.32)], [(0.04, 0), (0.04, 0.14)]]),
    '?': (0.48, [[*_a(0.24, 0.75, 0.24, 0.25, 165, -45, 7), (0.24, 0.42), (0.24, 0.30)], [(0.24, 0), (0.24, 0.14)]]),
    "'": (0.04, [[(0.02, 1), (0.02, 0.78)]]),
    '"': (0.20, [[(0.02, 1), (0.02, 0.78)], [(0.18, 1), (0.18, 0.78)]]),
    '-': (0.38, [[(0, 0.48), (0.38, 0.48)]]),
    '_': (0.55, [[(0, -0.04), (0.55, -0.04)]]),
    '+': (0.46, [[(0, 0.48), (0.46, 0.48)], [(0.23, 0.72), (0.23, 0.24)]]),
    '=': (0.46, [[(0, 0.62), (0.46, 0.62)], [(0, 0.34), (0.46, 0.34)]]),
    '/': (0.42, [[(0, -0.05), (0.42, 1.05)]]),
    '(': (0.22, [_a(0.42, 0.5, 0.42, 0.62, 118, 242, 5)]),
    ')': (0.22, [_a(-0.20, 0.5, 0.42, 0.62, 62, -62, 5)]),
    '%': (0.80, [[(0.08, 0), (0.72, 1)], _a(0.15, 0.80, 0.15, 0.19, 90, 450, 8), _a(0.65, 0.20, 0.15, 0.19, 90, 450, 8)]),
    '&': (0.70, [[(0.68, 0), (0.16, 0.66), *_a(0.31, 0.80, 0.18, 0.20, 205, -30, 6), (0.08, 0.40), *_a(0.28, 0.24, 0.28, 0.24, 150, 330, 6), (0.68, 0.42)]]),
    '#': (0.62, [[(0.14, 0), (0.26, 1)], [(0.38, 0), (0.50, 1)], [(0, 0.34), (0.60, 0.34)], [(0.04, 0.68), (0.62, 0.68)]]),
    '*': (0.40, [[(0.20, 0.95), (0.20, 0.45)], [(0, 0.82), (0.40, 0.56)], [(0, 0.56), (0.40, 0.82)]]),
    '>': (0.46, [[(0, 0.80), (0.46, 0.48), (0, 0.16)]]),
    '<': (0.46, [[(0.46, 0.80), (0, 0.48), (0.46, 0.16)]]),
    '~': (0.52, [[(0, 0.42), *_a(0.13, 0.46, 0.13, 0.12, 170, 20, 4), *_a(0.39, 0.52, 0.13, 0.12, 200, 340, 4), (0.52, 0.56)]]),
    '\u2192': (0.90, [[(0, 0.48), (0.90, 0.48)], [(0.62, 0.72), (0.90, 0.48), (0.62, 0.24)]]),  # →
    '\u2713': (0.64, [[(0, 0.46), (0.24, 0.12), (0.64, 0.95)]]),  # ✓
    '\u25a1': (0.62, [[(0, 0.08), (0.62, 0.08), (0.62, 0.74), (0, 0.74), (0, 0.08)]]),  # □
    '\u00b7': (0.10, [[(0.05, 0.40), (0.05, 0.54)]]),  # ·
}


def _rounder(p: np.ndarray, per: int) -> np.ndarray:
    """Turn the few points of an arc into a smooth curve; real corners (more than 48 degrees) stay sharp."""
    if len(p) < 4:
        return p
    d = np.diff(p, axis=0)
    l = np.linalg.norm(d, axis=1)
    d = d / np.maximum(l, 1e-9)[:, None]
    turn = np.degrees(np.arccos(np.clip(np.einsum('ij,ij->i', d[1:], d[:-1]), -1, 1)))
    loop = np.linalg.norm(p[0] - p[-1]) < 1e-9
    if loop and turn.max() < 48:  # O, 0, 8: one closed curve
        q = catmull(p[:-1], per, closed=True)
        return np.vstack([q, q[:1]])
    # an arc runs between straight strokes and corners: split there
    cuts = [0] + [i + 1 for i in range(len(turn)) if turn[i] > 48 or turn[i] < 4] + [len(p) - 1]
    for i in range(len(l)):  # the straight part of B, D, P, U ends where the points get dense
        if l[i] > 2.2 * np.median(l):
            cuts += [i, i + 1]
    cuts = sorted(set(cuts))
    out = [p[:1]]
    for a, b in zip(cuts, cuts[1:]):
        q = catmull(p[a:b + 1], per) if b - a > 1 else p[a:b + 1]
        out.append(q[1:])
    return np.vstack(out)


def text(s: str, size=0.01, *, align='left', track=0.20, hand=0.0, rng=None, small=0.80, slant=0.0) -> tuple[list[np.ndarray], float]:
    """Strokes (metres) and total width of a line of text. `size` = cap height. Lower-case letters become small caps
    (the lettering of architects). `hand` 0‥1 = wobble of a human hand."""
    x, out = 0.0, []
    rng = rng if rng is not None else np.random.default_rng(len(s) * 7919 + sum(map(ord, s)))
    for ch in s:
        f = small if ch.islower() else 1.0
        w, st = FONT.get(ch.upper(), FONT['?'])
        dy = rng.normal(0, 0.030) * hand
        sc = f * (1 + rng.normal(0, 0.045) * hand)
        ro = rng.normal(0, 2.6) * hand * DEG
        sx = 1 + rng.normal(0, 0.05) * hand
        for q in st:
            p = np.array(q, float) * (sc * sx, sc)
            if size >= 0.045:  # poster sizes show the corners of an arc
                p = _rounder(p, 2 if size < 0.09 else 3)
            if hand > 0:
                p = p + rng.normal(0, 0.013 * hand, p.shape) * (1 if size < 0.045 else 0.5)
                if q[0] == q[-1]:
                    p[-1] = p[0]
            c, sn = math.cos(ro), math.sin(ro)
            p = np.stack([p[:, 0] * c - p[:, 1] * sn, p[:, 0] * sn + p[:, 1] * c], 1)
            p[:, 0] += x + p[:, 1] * slant
            p[:, 1] += dy
            out.append(p * size)
        x += w * f * sx + track * (1 + rng.normal(0, 0.16) * hand)
    W = max(0.0, (x - track)) * size
    o = {'left': 0.0, 'center': -W / 2, 'right': -W}[align]
    return [p + np.array([o, 0.0]) for p in out], W


def ribbon(strokes, width: float, *, caps=True, z=0.0) -> Geo:
    """Flat strokes with mitred joints, facing +Z. A stroke whose ends meet is closed."""
    V, F, o = [], [], 0
    hw = width / 2
    for s in strokes:
        P = np.asarray(s, float)
        if len(P) < 2:
            continue
        keep = np.concatenate([[True], np.linalg.norm(np.diff(P, axis=0), axis=1) > width * 0.05])
        P = P[keep]
        if len(P) < 2:
            continue
        closed = np.linalg.norm(P[0] - P[-1]) < 1e-9 and len(P) > 3
        if closed:
            P = P[:-1]
        n = len(P)
        nx, pv = np.roll(P, -1, 0) - P, P - np.roll(P, 1, 0)
        if not closed:
            nx[-1], pv[0] = pv[-1], nx[0]
        nx = nx / np.maximum(np.linalg.norm(nx, axis=1), 1e-12)[:, None]
        pv = pv / np.maximum(np.linalg.norm(pv, axis=1), 1e-12)[:, None]
        t = nx + pv
        l = np.linalg.norm(t, axis=1)
        t = np.where((l > 0.25)[:, None], t / np.maximum(l, 1e-9)[:, None], nx)
        m = np.stack([-t[:, 1], t[:, 0]], 1)
        k = 1 / np.clip(np.einsum('ij,ij->i', m, np.stack([-nx[:, 1], nx[:, 0]], 1)), 0.62, 1)
        wl = np.full(n, hw)
        if caps and not closed:
            P = np.vstack([P[0] - nx[0] * hw * 0.8, P, P[-1] + pv[-1] * hw * 0.8])
            m = np.vstack([m[:1], m, m[-1:]])
            k = np.concatenate([[1], k, [1]])
            wl = np.concatenate([[hw * 0.45], wl, [hw * 0.45]])
            n += 2
        off = m * (k * wl)[:, None]
        L, R = P + off, P - off
        V.append(np.concatenate([L, R]))
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            F.append((o + n + i, o + n + j, o + j, o + i))
        o += 2 * n
    if not V:
        return Geo(np.zeros((0, 3)), [])
    V = np.concatenate(V)
    return Geo(np.column_stack([V, np.full(len(V), z)]), F, sharp=80, nrm=None)


def poly(pts, z=0.0) -> Geo:
    """Flat filled polygon facing +Z."""
    p = np.asarray(pts, float)
    a = np.sum(p[:, 0] * np.roll(p[:, 1], -1) - np.roll(p[:, 0], -1) * p[:, 1])
    if a < 0:
        p = p[::-1]
    return Geo(np.column_stack([p, np.full(len(p), z)]), [list(range(len(p)))], sharp=80)


def rect(x0, y0, x1, y1, z=0.0) -> Geo:
    return poly([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z)


def slice_at(g: Geo, axis: str, at) -> Geo:
    """Cut every face at the given coordinates (nothing is removed), so that ink on a bent or faceted surface can share
    its folds."""
    i = 'xyz'.index(axis)

    def fn(bm):
        import bmesh
        lo, hi = g.v[:, i].min(), g.v[:, i].max()
        no = tuple(1.0 if j == i else 0.0 for j in range(3))
        for c in at:
            if lo + 1e-4 < c < hi - 1e-4:
                bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=tuple(c * q for q in no), plane_no=no, dist=1e-6)
    return g._bm(fn)


def wrap(g: Geo, R: float, seg=26) -> Geo:
    """Lay flat ink (XY) on a lathe / cylinder of radius R with `seg` facets, front = +Z: every facet gets its own piece, so
    nothing sinks into the polygon."""
    step = TAU / seg
    m = seg // 2
    g = slice_at(g, 'x', [R * step * i for i in range(-m, m + 1)])

    def fn(p):
        a = p[:, 0] / R / step
        i = np.floor(a + 1e-6)
        t = a - i
        A, B = i * step, (i + 1) * step
        x = R * (np.sin(A) * (1 - t) + np.sin(B) * t)
        z = R * (np.cos(A) * (1 - t) + np.cos(B) * t)
        n = np.where(t < 1e-4, A, (A + B) / 2)
        lift = p[:, 2] / np.where(t < 1e-4, math.cos(step / 2), 1.0)
        return np.stack([x + np.sin(n) * lift, p[:, 1], z + np.cos(n) * lift], 1)
    return g.deform(fn)


def ink(k: Kit, geo_or_strokes, color, width=None, at=(0, 0, 0), rot=(0, 0, 0), slot='plastic', lift=0.0005, caps=True) -> None:
    """Add flat ink: never culled, no crevice shading."""
    g = geo_or_strokes if isinstance(geo_or_strokes, Geo) else ribbon(geo_or_strokes, width, caps=caps)
    if len(g.lt):
        k.add(slot, g.move(z=lift), at, rot, color=color, cull=False, crevice=0, uv='box')


def write(k: Kit, s: str, size: float, color, at=(0, 0, 0), rot=(0, 0, 0), *, bold=0.13, align='left', hand=0.0, track=0.20, slot='plastic', lift=0.0005, small=0.80, slant=0.0, R=None, seg=26, caps=None) -> float:
    """One line of text; `bold` = stroke width / cap height. Returns its width."""
    track += max(0.0, bold - 0.13)  # fat strokes need air
    st, W = text(s, size, align=align, hand=hand, track=track, rng=k.rng if hand else None, small=small, slant=slant)
    g = ribbon(st, size * bold, caps=size > 0.012 if caps is None else caps)
    if R:
        g = wrap(g.move(z=0.0004), R, seg)
        lift = 0
    ink(k, g, color, at=at, rot=rot, slot=slot, lift=lift)
    return W


def scribble(n: int, w: float, pitch: float, rng, *, ragged=0.35, indent=()) -> list[np.ndarray]:
    """n lines of 'text' as plain strokes, first line at y = 0, going down; every line breaks into words."""
    out = []
    for i in range(n):
        x = 0.012 if i in indent else 0.0
        end = w * (1 - ragged * rng.uniform(0, 1) ** 2)
        while x < end - 0.004:
            l = min(end - x, rng.uniform(0.10, 0.34) * w)
            if l > pitch * 0.3:
                out.append(np.array([(x, -i * pitch), (x + l, -i * pitch)]))
            x += l + pitch * 0.32
    return out


# ───────────────────────────── paper ─────────────────────────────

def sheet_paper(w: float, h: float, *, curl=0.0, corner=0.0, nx=1, ny=5, both=False) -> Geo:
    """A sheet in the XY plane (centred, facing +Z). curl = lift of the lower edge, corner = lift of its right corner."""
    xs, ys = np.linspace(-w / 2, w / 2, (nx if not corner else max(nx, 4)) + 1), np.linspace(-h / 2, h / 2, (ny if curl or corner else 1) + 1)
    P = []
    for y in ys:
        t = 0.5 - y / h
        P.append([(x, y, curl * t ** 2.6 + corner * max(0.0, (t + x / w - 0.62) / 0.88) ** 2) for x in xs])
    g = sheet(P, sharp=80)
    if both:  # cut before mirroring: a bent quad and its mirror image fold along different diagonals
        c = g.triangulate()
        g = Geo(g.v, lt=np.full(len(c), 3), lv=g.lv[c].ravel(), uv=None if g.uv is None else g.uv[c.ravel()], sharp=80)
    return join([g, g.flip().move(z=-0.0003)]) if both else g


def on_sheet(w: float, h: float, curl=0.0, corner=0.0):
    """Mapping that lays flat ink on sheet_paper(w, h, curl=, corner=): use with Geo.deform."""
    def f(p):
        t = np.clip(0.5 - p[:, 1] / h, 0, 1)
        return np.stack([p[:, 0], p[:, 1], p[:, 2] + curl * t ** 2.6 + corner * np.maximum(0.0, (t + p[:, 0] / w - 0.62) / 0.88) ** 2], 1)
    return f


def page(k: Kit, w: float, h: float, at=(0, 0, 0), rot=(0, 0, 0), *, style=0, tone='#dfdbd1', title=None, curl=0.0, corner=0.0, dark='#3b4048', acc=C.coral_deep, back=False) -> None:
    """A printed page: paper plus sharp typesetting. style 0 = letter, 1 = report with bar chart, 2 = table, 3 = memo,
    4 = blank."""
    rng = k.rng
    with k.frame(at=at, rot=rot):
        k.add('paper', sheet_paper(w, h, curl=curl, corner=corner, both=back), color=tone, cull=False, crevice=0.3)
        if style == 4:
            return
        m = w * 0.11
        x0, y = -w / 2 + m, h / 2 - m * 1.25
        cw = w - 2 * m
        g = lambda t: curl * np.clip(0.5 - t / h, 0, 1) ** 2.6
        bend = lambda q: q.deform(lambda p: np.stack([p[:, 0], p[:, 1], p[:, 2] + g(p[:, 1])], 1)) if curl else q
        if title:
            s = min(w * 0.052, cw / max(1.0, text(title, 1.0)[1]))
            st, _ = text(title, s)
            ink(k, bend(ribbon([p + (x0, y - s * 0.6) for p in st], s * 0.17, caps=False)), dark)
            y -= s * 2.3
        else:
            ink(k, bend(rect(x0, y - w * 0.018, x0 + cw * 0.55, y + w * 0.012)), acc if style != 2 else dark)
            y -= w * 0.085
        pitch = w * 0.034
        lw = pitch * 0.36
        if style in (0, 3):
            n = int((y + h / 2 - m * (2.4 if style == 0 else 1.2)) / pitch)
            st = []
            i = 0
            while i < n:
                c = min(n - i, int(rng.integers(3, 6)))
                st += [p + (x0, y - i * pitch) for p in scribble(c, cw, pitch, rng, ragged=0.12)]
                i += c + 1
            ink(k, bend(ribbon(st, lw, caps=False)), '#7f858d')
            if style == 0:  # signature
                t = np.linspace(0, 1, 16)
                sg = np.stack([x0 + t * cw * 0.34, -h / 2 + m * 1.35 + np.sin(t * 21) * w * 0.022 * (1 - t * 0.6)], 1)
                ink(k, bend(ribbon([sg], w * 0.006, caps=False)), '#27417a')
        elif style == 1:
            st = [p + (x0, y) for p in scribble(4, cw, pitch, rng, ragged=0.15)]
            y -= pitch * 5
            bh = h * 0.24
            n = 7
            bars = [rect(x0 + cw * (i + 0.14) / n, y - bh, x0 + cw * (i + 0.80) / n, y - bh + bh * v) for i, v in enumerate((0.22, 0.34, 0.31, 0.47, 0.58, 0.80, 1.0))]
            ink(k, bend(join(bars[:-1])), '#6d8fb0')
            ink(k, bend(bars[-1]), acc)
            ink(k, bend(ribbon([[(x0, y - bh), (x0 + cw, y - bh)]], lw * 0.5, caps=False)), dark)
            y -= bh + pitch * 1.6
            st += [p + (x0, y) for p in scribble(max(2, int((y + h / 2 - m) / pitch)), cw, pitch, rng, ragged=0.2)]
            ink(k, bend(ribbon(st, lw, caps=False)), '#7f858d')
        else:
            rows = max(3, int((y + h / 2 - m) / (pitch * 1.25)))
            ph = (y + h / 2 - m) / rows
            st = [[(x0, y - i * ph), (x0 + cw, y - i * ph)] for i in range(rows + 1)]
            ink(k, bend(ribbon(st, lw * 0.32, caps=False)), '#a5aab0')
            cells = []
            for i in range(rows):
                for j in range(4):
                    a = x0 + cw * (0.02 + j * 0.25)
                    if rng.uniform() < 0.86:
                        cells.append([(a, y - (i + 0.52) * ph), (a + cw * rng.uniform(0.08, 0.2), y - (i + 0.52) * ph)])
            ink(k, bend(ribbon(cells, lw, caps=False)), '#5f666f')


def sticky(k: Kit, s: float, at, rot, color, words=None, *, lines=3, curl=0.18, seed=None) -> None:
    """Sticky note lifting at its lower edge, facing +Z."""
    with k.frame(at=at, rot=rot):
        c = curl * s
        k.add('paper', sheet_paper(s, s, curl=c, ny=4), color=color, cull=False, crevice=0.4)
        bend = lambda q: q.deform(lambda p: np.stack([p[:, 0], p[:, 1], p[:, 2] + c * np.clip(0.5 - p[:, 1] / s, 0, 1) ** 2.6], 1))
        if words:
            n = len(words)
            for i, t in enumerate(words):
                sz = min(s * 0.20, s * 0.84 / max(1e-6, text(t, 1.0)[1]), s * 0.62 / n)
                st, _ = text(t, sz, align='center', hand=1.0, rng=k.rng)
                y = s * 0.5 - s * 0.2 - (i + 0.62) * (s * 0.70 / n)
                ink(k, bend(ribbon([p + (0, y) for p in st], sz * 0.15, caps=False)), '#2b3038', lift=0.0006)
        elif lines:
            st = [p + (-s * 0.38, s * 0.22) for p in scribble(lines, s * 0.76, s * 0.19, k.rng)]
            ink(k, bend(ribbon(st, s * 0.022, caps=False)), '#3b4048', lift=0.0006)


STICKY = ('#f2cf4a', '#ef8fb0', '#8fd3c4', '#f3a35c', '#a9c8ee')


# ───────────────────────────── stationery ─────────────────────────────

def pen(k: Kit, at, rot, color, *, length=0.142, kind_='ball', cap=True) -> None:
    """Pen lying along +X (rot about its centre). kind_: ball | marker | pencil | fountain | brush."""
    with k.frame(at=at, rot=rot):
        L = length
        ax = lambda pr, seg=9, sharp=40: lathe(pr, seg, sharp=sharp).rot(z=-90)
        if kind_ == 'pencil':
            hexa = [(0.0036 * math.cos((i * 60 + 30) * DEG), 0.0036 * math.sin((i * 60 + 30) * DEG)) for i in range(6)]
            k.add('paint', prism(hexa, L * 0.80).rot(y=90).move(-L * 0.04), color=color)
            k.add('birch', ax([(0.0035, 0), (0.0011, L * 0.105)], 8), at=(L * 0.36, 0, 0), color='#f0dcc0', cull=False)
            k.add('plastic', ax([(0.0011, 0), (0, 0.004)], 6), at=(L * 0.465, 0, 0), color='#26282b', cull=False)
            k.add('metal', ax([(0.0038, 0), (0.0038, L * 0.05)], 9), at=(-L * 0.49, 0, 0), color=C.brass, cull=False)
            k.add('rubber', ax([(0, 0), (0.003, 0), (0.0034, 0.002), (0.0034, 0.006)], 9), at=(-L * 0.53, 0, 0), color='#c9736d', cull=False)
        elif kind_ == 'marker':
            r = 0.0078
            k.add('plastic', ax([(0, 0), (r * 0.86, 0), (r * 0.9, 0.001), (r, 0.004), (r, L * 0.62)], 12), at=(-L / 2, 0, 0), color='#e7e5e0')
            k.add('plastic', ax([(r * 1.08, 0), (r * 1.08, L * 0.30), (r * 0.8, L * 0.375), (0, L * 0.38)], 12), at=(L * 0.12, 0, 0), color=color)
            k.add('plastic', ax([(r * 1.02, 0), (r * 1.02, L * 0.05)], 12), at=(-L * 0.42, 0, 0), color=color, cull=False)
        elif kind_ == 'brush':
            k.add('oak', ax([(0, 0), (0.002, 0.001), (0.0034, L * 0.2), (0.0046, L * 0.5), (0.003, L * 0.70)], 9, 70), at=(-L / 2, 0, 0), color='#c98a52')
            k.add('metal', ax([(0.0032, 0), (0.0042, L * 0.05), (0.0036, L * 0.07), (0.0044, L * 0.15)], 10, 70), at=(L * 0.2, 0, 0), color=C.steel)
            k.add('fabric', ax([(0.0043, 0), (0.0056, L * 0.05), (0.004, L * 0.12), (0, L * 0.155)], 9, 80), at=(L * 0.345, 0, 0), color=color)
        elif kind_ == 'fountain':
            k.add('gloss', ax([(0, 0), (0.0038, 0.0005), (0.0052, L * 0.12), (0.0056, L * 0.47)], 12, 60), at=(-L / 2, 0, 0), color=color)
            k.add('gloss', ax([(0.0062, 0), (0.0062, L * 0.40), (0.0048, L * 0.47), (0, L * 0.48)], 12, 50), at=(0.001 - L * 0.03, 0, 0), color=color)
            k.add('brass', ax([(0.0065, 0), (0.0065, 0.003)], 12), at=(0.0005 - L * 0.03, 0, 0), cull=False)
            k.add('brass', box(L * 0.24, 0.0016, 0.0022, 0.0007, 1), at=(L * 0.27, 0.0074, 0))
        else:
            k.add('plastic', ax([(0, 0), (0.003, 0), (0.0042, 0.002), (0.0042, L * 0.62), (0.0038, L * 0.63)], 9), at=(-L / 2, 0, 0), color=color)
            k.add('plastic', ax([(0.0045, 0), (0.0045, L * 0.25), (0.003, L * 0.33), (0.0012, L * 0.36), (0, L * 0.37)], 9), at=(L * 0.13, 0, 0), color=lin(color).shade(0.55) if not cap else color)
            k.add('metal', box(L * 0.2, 0.0012, 0.003, 0.0005, 1), at=(-L * 0.36, 0.0055, 0), color=C.steel)


def binder_clip(k: Kit, w=0.032, col='#1c1e21') -> None:
    """Fold-back clip gripping something along the XZ plane from −Z: spine at z = 0, mouth to +Z, handles both sides."""
    p = round_poly([(0.0, -w * 0.21), (w * 0.62, -0.0013), (w * 0.62, 0.0013), (0.0, w * 0.21)], [0.001, 0.0005, 0.0005, 0.001], 1)
    k.add('paint', prism(p, w, 0.0004, 1).rot(y=-90), color=col)
    for s in (-1, 1):
        loop = [(-w * 0.2, s * 0.0016, w * 0.6), (-w * 0.16, s * 0.012, w * 0.95), (w * 0.16, s * 0.012, w * 0.95), (w * 0.2, s * 0.0016, w * 0.6)]
        k.add('metal', tube(fillet(loop, 0.004, 2), 0.0009, 5, smooth=0), color=C.steel)


def cup_lid(r: float, h: float) -> list[tuple[float, float]]:
    """Profile of a domed drinking lid for paper_cup(h, r)."""
    return [(r + 0.0012, h * 0.895), (r + 0.002, h * 0.90), (r + 0.002, h * 0.93), (r + 0.0002, h * 0.945), (r * 0.94, h * 0.985), (r * 0.90, h), (r * 0.85, h), (r * 0.80, h * 0.965), (0, h * 0.965)]


def paper_cup(k: Kit, h=0.11, r=0.04, *, sleeve='#b98a5c', lid='#24262a', body='#efece4', mark=True, full=True) -> None:
    """Takeaway cup standing on y = 0."""
    r0 = r * 0.72
    f = lambda t: r0 + (r - r0) * t
    k.add('paper', lathe([(r0 - 0.002, 0.004), (r0 - 0.0015, 0), (r0, 0), (f(0.95), h * 0.92)], 20, sharp=40), color=body)
    k.add('cardboard', lathe([(f(0.26) + 0.0002, h * 0.25), (f(0.26) + 0.0014, h * 0.25), (f(0.70) + 0.0014, h * 0.68), (f(0.70) + 0.0002, h * 0.68)], 20, sharp=40), color=lin(sleeve).shade(2.2))
    if lid:
        k.add('plastic', lathe(cup_lid(r, h), 22, sharp=35), color=lid)
        k.add('plastic', prism(rrect(0.011, 0.004, 0.0019, 2), 0.0004).rot(x=-90), at=(0, h * 0.965 + 0.0004, r * 0.66), color='#050505', cull=False, crevice=0)
    else:
        k.add('paper', torus(r + 0.0004, 0.0016, 20, 5).move(y=h * 0.92), color=body)
        if full:
            k.add('soil', disc(f(0.8), 18).move(y=h * 0.76), color='#4a2f1c', cull=False)
            k.add('paper', lathe([(f(0.78) - 0.001, h * 0.76), (r - 0.0014, h * 0.92)], 20).flip(), color=body, cull=False)
    if mark:
        q = 0.011
        pts = [(-q, -q * 0.55), (q * 0.75, -q), (q * 0.75, q), (-q, q * 0.55), (-q, -q * 0.55)]
        g = ribbon([pts], 0.0022, caps=False)
        ink(k, wrap(g.move(z=0.0006), f(0.49) + 0.0015, 20), '#2b2118', at=(0, h * 0.47, 0), rot=(0, 18 * k.ri(-1, 2), 0), lift=0)


def specs(k: Kit, w=0.138, col='#1c1a18', lens=(0.05, 0.055, 0.06)) -> None:
    """Folded glasses lying on y = 0, lenses standing up toward +Z."""
    lw, lh = w * 0.38, w * 0.29
    for s in (-1, 1):
        o = rrect(lw, lh, lh * 0.38, 4)
        x = s * (lw / 2 + w * 0.07)
        k.add('gloss', prism(o, 0.0042, 0.0008, 1, holes=[rrect(lw - 0.006, lh - 0.006, lh * 0.33, 4)]), at=(x, lh / 2 + 0.0005, 0), rot=(-4, -s * 4, 0), color=col)
        k.add('clear', prism(rrect(lw - 0.006, lh - 0.006, lh * 0.33, 4), 0.0012).drop('nz'), at=(x, lh / 2 + 0.0005, 0), rot=(-4, -s * 4, 0), color=lens, cull=False)
        # temples folded behind the lenses
        y = lh * (0.66 if s > 0 else 0.60)
        p = [(s * w * 0.47, y, -0.002), (s * w * 0.46, y, -0.009 - 0.004 * (s > 0)), (-s * w * 0.30, y * 0.86, -0.012 - 0.005 * (s > 0)), (-s * w * 0.45, y * 0.30, -0.010 - 0.004 * (s > 0))]
        k.add('gloss', sweep(rrect(0.0022, 0.0045, 0.0008, 1), fillet(p, 0.012, 3), up=(0, 1, 0), scale=lambda t: 1.05 - 0.3 * t), color=col)
    k.add('gloss', tube([(-w * 0.08, lh * 0.66, 0.0), (0, lh * 0.75, 0.0012), (w * 0.08, lh * 0.66, 0.0)], 0.0021, 7, smooth=4), color=col)


def mark(size: float) -> list[np.ndarray]:
    """The house mark: a square seen in perspective, as one closed stroke centred on the origin."""
    q = size / 2
    return [np.array([(-q, -q * 0.56), (q * 0.86, -q), (q * 0.86, q), (-q, q * 0.56), (-q, -q * 0.56)])]


# ───────────────────────────── garments ─────────────────────────────

_CACHE = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../node_modules/.cache/decor/cloth'))


def drape_cloth(tag: str, V, F, pins, *, frames=45, colliders=(), quality=7, bend=0.6, stiff=16.0, mass=0.35, gap=0.006, self_gap=None, sew=(), rev=1) -> np.ndarray:
    """Let a garment (vertices, faces, game space) hang under gravity from the pinned vertices; cached on disk.
    colliders = [Geo]. `sew` = pairs of vertices pulled together (sewing springs)."""
    V = np.asarray(V, float)
    key = hashlib.sha1(json.dumps([tag, rev, frames, quality, bend, stiff, mass, gap, self_gap, len(sew)]).encode() + V.round(5).tobytes() + np.array([i for f in F for i in f], np.int64).tobytes() + np.array(sorted(pins), np.int64).tobytes() + b''.join(c.v.round(4).tobytes() for c in colliders)).hexdigest()[:20]
    path = os.path.join(_CACHE, 'g' + key + '.npz')
    if os.path.exists(path):
        return np.load(path)['P']
    sc = bpy.context.scene
    g0 = tuple(sc.gravity)
    sc.gravity = (0, -9.81, 0)  # game space: Y is up
    sc.use_gravity = True
    me = Geo(V, F).to_mesh('garment')
    if sew:
        n = len(me.edges)
        me.edges.add(len(sew))
        for i, (a, b) in enumerate(sew):
            me.edges[n + i].vertices = (int(a), int(b))
        me.update()
    ob = bpy.data.objects.new('garment', me)
    sc.collection.objects.link(ob)
    vg = ob.vertex_groups.new(name='pin')
    vg.add([int(i) for i in pins], 1.0, 'REPLACE')
    m = ob.modifiers.new('cloth', 'CLOTH')
    s = m.settings
    s.quality = quality
    s.mass = mass
    s.air_damping = 1.5
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness = stiff * 0.3
    s.tension_damping = s.compression_damping = s.shear_damping = 10
    s.bending_stiffness = bend
    s.bending_damping = 0.8
    s.vertex_group_mass = 'pin'
    if sew:
        s.use_sewing_springs = True
        s.sewing_force_max = 6
    cobs = []
    for c in colliders:
        o = bpy.data.objects.new('col', c.to_mesh('col'))
        sc.collection.objects.link(o)
        o.modifiers.new('collision', 'COLLISION')
        o.collision.thickness_outer = gap
        o.collision.cloth_friction = 12
        cobs.append(o)
    m.collision_settings.use_collision = bool(colliders)
    m.collision_settings.distance_min = gap
    m.collision_settings.collision_quality = 3
    m.collision_settings.use_self_collision = self_gap is not None
    if self_gap:
        m.collision_settings.self_distance_min = self_gap
    m.point_cache.frame_start, m.point_cache.frame_end = 1, frames
    sc.frame_start, sc.frame_end = 1, frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    m2 = ev.to_mesh()
    P = np.empty(len(m2.vertices) * 3, np.float32)
    m2.vertices.foreach_get('co', P)
    ev.to_mesh_clear()
    sc.frame_set(1)
    for o in [ob, *cobs]:
        d = o.data
        bpy.data.objects.remove(o)
        bpy.data.meshes.remove(d)
    sc.gravity = g0
    P = P.reshape(-1, 3).astype(np.float64)
    if not np.isfinite(P).all() or np.abs(P).max() > np.abs(V).max() * 3 + 1:
        raise RuntimeError('garment simulation exploded')
    os.makedirs(_CACHE, exist_ok=True)
    t = path[:-4] + f'.{os.getpid()}.npz'
    np.savez_compressed(t, P=P)
    os.replace(t, path)
    return P
