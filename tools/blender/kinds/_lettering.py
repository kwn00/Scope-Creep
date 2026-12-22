"""Lettering as geometry: an original narrow, technical stroke alphabet (every glyph is a centre line with rounded
corners, drawn as flat ribbons, about 14 triangles a letter). For stencils, plates and labels that need their own
words; repeated labels are cheaper from the print atlas (`k.decal`).

    text(k, 'SIZE L', 0.05, at=(0, 0.3, 0.2001), color='#1d2024', stencil=True)
"""
from __future__ import annotations

import math

import numpy as np

from kit import *

# (width, strokes); stroke = (points, corner radii or one radius, closed). Cap height = 1, x from 0 to width.
_R = 0.24


def _glyphs() -> dict[str, tuple[float, list]]:
    w = 0.54
    m = 0.52
    G: dict[str, tuple[float, list]] = {
        ' ': (0.26, []),
        'A': (0.6, [([(0, 0), (0.24, 1), (0.36, 1), (0.6, 0)], 0, False), ([(0.17, 0.27), (0.43, 0.27)], 0, False)]),
        'B': (w, [([(0, 0), (0, 1), (w * 0.94, 1), (w * 0.94, m), (0, m)], [0, 0, 0.22, 0.22, 0], False), ([(w * 0.5, m), (w, m), (w, 0), (0, 0)], [0, 0.24, 0.24, 0], False)]),
        'C': (w, [([(w, 0.72), (w, 1), (0, 1), (0, 0), (w, 0), (w, 0.28)], _R, False)]),
        'D': (w, [([(0, 0), (0, 1), (w, 1), (w, 0)], [0, 0, 0.27, 0.27], True)]),
        'E': (0.47, [([(0.47, 1), (0, 1), (0, 0), (0.47, 0)], 0, False), ([(0, m), (0.41, m)], 0, False)]),
        'F': (0.46, [([(0.46, 1), (0, 1), (0, 0)], 0, False), ([(0, m), (0.4, m)], 0, False)]),
        'G': (w, [([(w, 0.74), (w, 1), (0, 1), (0, 0), (w, 0), (w, 0.48), (w * 0.5, 0.48)], [0, _R, _R, _R, _R, 0, 0], False)]),
        'H': (w, [([(0, 0), (0, 1)], 0, False), ([(w, 0), (w, 1)], 0, False), ([(0, m), (w, m)], 0, False)]),
        'I': (0.0, [([(0, 0), (0, 1)], 0, False)]),
        'J': (0.42, [([(0.42, 1), (0.42, 0), (0, 0), (0, 0.24)], _R, False)]),
        'K': (0.55, [([(0, 0), (0, 1)], 0, False), ([(0.53, 1), (0.02, 0.4)], 0, False), ([(0.17, 0.58), (0.55, 0)], 0, False)]),
        'L': (0.44, [([(0, 1), (0, 0), (0.44, 0)], 0, False)]),
        'M': (0.68, [([(0, 0), (0, 1), (0.34, 0.36), (0.68, 1), (0.68, 0)], 0, False)]),
        'N': (0.57, [([(0, 0), (0, 1), (0.57, 0), (0.57, 1)], 0, False)]),
        'O': (w, [([(0, 0), (0, 1), (w, 1), (w, 0)], _R, True)]),
        'P': (w, [([(0, 0), (0, 1), (w, 1), (w, 0.43), (0, 0.43)], [0, 0, 0.25, 0.25, 0], False)]),
        'Q': (w, [([(0, 0), (0, 1), (w, 1), (w, 0)], _R, True), ([(w * 0.58, 0.24), (w * 1.08, -0.08)], 0, False)]),
        'R': (0.55, [([(0, 0), (0, 1), (w, 1), (w, 0.45), (0, 0.45)], [0, 0, 0.25, 0.25, 0], False), ([(0.28, 0.45), (0.55, 0)], 0, False)]),
        'S': (0.52, [([(0.52, 0.75), (0.52, 1), (0, 1), (0, m), (0.52, m), (0.52, 0), (0, 0), (0, 0.25)], 0.235, False)]),
        'T': (0.54, [([(0, 1), (0.54, 1)], 0, False), ([(0.27, 1), (0.27, 0)], 0, False)]),
        'U': (w, [([(0, 1), (0, 0), (w, 0), (w, 1)], _R, False)]),
        'V': (0.58, [([(0, 1), (0.24, 0), (0.34, 0), (0.58, 1)], 0, False)]),
        'W': (0.84, [([(0, 1), (0.17, 0), (0.25, 0), (0.42, 0.72), (0.59, 0), (0.67, 0), (0.84, 1)], 0, False)]),
        'X': (0.56, [([(0, 0), (0.56, 1)], 0, False), ([(0, 1), (0.56, 0)], 0, False)]),
        'Y': (0.56, [([(0, 1), (0.28, 0.46), (0.56, 1)], 0, False), ([(0.28, 0.46), (0.28, 0)], 0, False)]),
        'Z': (0.5, [([(0, 1), (0.5, 1), (0, 0), (0.5, 0)], 0, False)]),
        '0': (0.5, [([(0, 0), (0, 1), (0.5, 1), (0.5, 0)], _R, True)]),
        '1': (0.26, [([(0, 0.78), (0.26, 1), (0.26, 0)], 0, False)]),
        '2': (0.5, [([(0, 0.74), (0, 1), (0.5, 1), (0.5, 0.56), (0, 0), (0.5, 0)], [0, _R, _R, 0.2, 0, 0], False)]),
        '3': (0.5, [([(0, 0.77), (0, 1), (0.49, 1), (0.49, m), (0.16, m)], [0, 0.22, 0.22, 0.22, 0], False), ([(0.3, m), (0.5, m), (0.5, 0), (0, 0), (0, 0.24)], [0, 0.2, 0.24, 0.24, 0], False)]),
        '4': (0.55, [([(0.3, 1), (0, 0.24), (0.55, 0.24)], 0, False), ([(0.4, 0.52), (0.4, 0)], 0, False)]),
        '5': (0.5, [([(0.46, 1), (0.05, 1), (0.03, 0.58), (0.5, 0.58), (0.5, 0), (0, 0), (0, 0.22)], [0, 0, 0, 0.24, 0.24, 0.22, 0], False)]),
        '6': (0.5, [([(0.47, 0.8), (0.47, 1), (0, 1), (0, 0), (0.5, 0), (0.5, 0.56), (0, 0.56)], [0, 0.2, _R, _R, _R, _R, 0.1], False)]),
        '7': (0.48, [([(0, 1), (0.48, 1), (0.16, 0)], 0, False)]),
        '8': (0.5, [([(0.015, 0.53), (0.015, 1), (0.485, 1), (0.485, 0.53)], 0.215, True), ([(0, 0.53), (0.5, 0.53), (0.5, 0), (0, 0)], 0.235, True)]),
        '9': (0.5, [([(0.03, 0.2), (0.03, 0), (0.5, 0), (0.5, 1), (0, 1), (0, 0.44), (0.5, 0.44)], [0, 0.2, _R, _R, _R, _R, 0.1], False)]),
        '.': (0.0, [([(0, 0), (0, 0.001)], 0, False)]),
        ',': (0.03, [([(0.03, 0), (0, -0.12)], 0, False)]),
        ':': (0.0, [([(0, 0.02), (0, 0.021)], 0, False), ([(0, 0.62), (0, 0.621)], 0, False)]),
        '-': (0.3, [([(0, 0.44), (0.3, 0.44)], 0, False)]),
        '+': (0.44, [([(0, 0.46), (0.44, 0.46)], 0, False), ([(0.22, 0.24), (0.22, 0.68)], 0, False)]),
        '=': (0.4, [([(0, 0.32), (0.4, 0.32)], 0, False), ([(0, 0.6), (0.4, 0.6)], 0, False)]),
        '/': (0.36, [([(0, -0.08), (0.36, 1.06)], 0, False)]),
        '!': (0.0, [([(0, 1), (0, 0.42)], 0, False), ([(0, 0), (0, 0.001)], 0, False)]),
        '?': (0.46, [([(0, 0.77), (0, 1), (0.46, 1), (0.46, 0.6), (0.23, 0.46), (0.23, 0.36)], [0, 0.22, 0.22, 0.14, 0.06, 0], False), ([(0.23, 0), (0.23, 0.001)], 0, False)]),
        "'": (0.0, [([(0, 1), (0, 0.84)], 0, False)]),
        '&': (0.62, [([(0.62, 0), (0.1, 0.68), (0.1, 1), (0.42, 1), (0.42, 0.68), (0, 0.38), (0, 0), (0.44, 0), (0.62, 0.36)], [0, 0.12, 0.15, 0.15, 0.12, 0.2, 0.2, 0.2, 0], False)]),
        '(': (0.16, [([(0.16, 1.1), (0, 0.8), (0, 0.2), (0.16, -0.1)], 0.3, False)]),
        ')': (0.16, [([(0, 1.1), (0.16, 0.8), (0.16, 0.2), (0, -0.1)], 0.3, False)]),
        '%': (0.62, [([(0, 0.62), (0, 1), (0.2, 1), (0.2, 0.62)], 0.09, True), ([(0.42, 0), (0.42, 0.38), (0.62, 0.38), (0.62, 0)], 0.09, True), ([(0.1, 0), (0.52, 1)], 0, False)]),
        '#': (0.56, [([(0.1, 0), (0.22, 1)], 0, False), ([(0.36, 0), (0.48, 1)], 0, False), ([(0, 0.34), (0.54, 0.34)], 0, False), ([(0.04, 0.68), (0.58, 0.68)], 0, False)]),
        '→': (0.8, [([(0, 0.46), (0.74, 0.46)], 0, False), ([(0.46, 0.8), (0.8, 0.46), (0.46, 0.12)], 0, False)]),
        '←': (0.8, [([(0.06, 0.46), (0.8, 0.46)], 0, False), ([(0.34, 0.8), (0, 0.46), (0.34, 0.12)], 0, False)]),
        '↑': (0.62, [([(0.31, 0), (0.31, 0.94)], 0, False), ([(0, 0.64), (0.31, 1), (0.62, 0.64)], 0, False)]),
        '°': (0.2, [([(0, 0.72), (0, 1), (0.2, 1), (0.2, 0.72)], 0.1, True)]),
    }
    return G


GLYPHS = _glyphs()
#: letters with a closed or nearly closed counter get a vertical bridge when stencilled
BRIDGED = set('OQCGDBPRS0235689&')


def _round(pts, r, closed, seg) -> np.ndarray:
    P = [np.array(p, float) for p in pts]
    n = len(P)
    rr = [r] * n if np.isscalar(r) else list(r)
    out = []
    for i in range(n):
        if rr[i] <= 0 or (not closed and i in (0, n - 1)):
            out.append(P[i])
            continue
        a, b = P[i - 1] - P[i], P[(i + 1) % n] - P[i]
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        t = min(rr[i], la * 0.499 if closed or i > 1 else la, lb * 0.499 if closed or i < n - 2 else lb)
        p0, p1 = P[i] + a / la * t, P[i] + b / lb * t
        for k in range(seg + 1):  # quarter turn as a rational curve: round enough and cheap
            u = k / seg
            w = 0.7071
            c0, c1, c2 = (1 - u) ** 2, 2 * u * (1 - u) * w, u * u
            out.append((p0 * c0 + P[i] * c1 + p1 * c2) / (c0 + c1 + c2))
    keep = [out[0]]
    for q in out[1:]:
        if np.abs(q - keep[-1]).max() > 1e-4:
            keep.append(q)
    return np.array(keep)


def _ribbon(p: np.ndarray, half: float, closed: bool, caps=True):
    n = len(p)
    if not closed and caps:  # square caps; the caller trims the ink to the glyph box, which cuts diagonals level
        p = p.copy()
        for i, j in ((0, 1), (n - 1, n - 2)):
            e = p[i] - p[j]
            p[i] = p[i] + e / np.linalg.norm(e) * half
    d = np.diff(np.vstack([p, p[:1]]) if closed else p, axis=0)
    d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    N = np.stack([-d[:, 1], d[:, 0]], 1)
    L, R = [], []
    for i in range(n):
        a = N[i - 1] if (i > 0 or closed) else N[0]
        b = N[i % len(N)] if (i < n - 1 or closed) else N[-1]
        m = a + b
        q = m @ m
        off = m * (2 * half / max(q, 0.08))
        L.append(p[i] + off)
        R.append(p[i] - off)
    v = np.array([x for pair in zip(L, R) for x in pair])
    m = n if closed else n - 1
    f = [[2 * i, 2 * i + 1, 2 * ((i + 1) % n) + 1, 2 * ((i + 1) % n)] for i in range(m)]
    return v, f


def lettering(s: str, h: float, weight=0.17, track=0.2, seg=3, stencil=False, wide=1.0, align='center', split=0.0) -> Geo:
    """Flat text of cap height `h` facing +Z, vertically centred; `align` = left | center | right (x = 0). `split` cuts
    strokes into pieces of at most that length (in cap heights): needed before bending large letters round a curve."""
    x, vs, fs, o, zs = 0.0, [], [], 0, []
    half = weight / 2
    for ch in s.upper():
        gw, strokes = GLYPHS.get(ch, GLYPHS['?'])
        gw *= wide
        for pts, r, closed in strokes:
            # centre lines are inset by half the stroke so that the ink fills the cap height exactly
            q = [(px * wide, half + py * (1 - weight)) for px, py in pts]
            p = _round(q, r, closed, seg)
            if split:
                p = _dense(p, closed, split)
            runs = [(p, closed)]
            if stencil and ch in BRIDGED:
                runs = _bridge(p, closed, gw / 2, weight * 0.42)
            lo = min([0.0] + [py - half if py < 0 else 0.0 for _, py in q])
            hi = max([1.0] + [py + half if py > 1 else 1.0 for _, py in q])
            for pp, cl in runs:
                v, f = _ribbon(pp, half, cl, caps=len(runs) == 1)
                v[:, 1] = np.clip(v[:, 1], lo, hi)
                v[:, 0] = np.clip(v[:, 0], -half, gw + half)
                vs.append(v + (x + half, 0))
                zs.append(np.full(len(v), 2e-5 * (len(zs) % 3)))  # crossing strokes never share a plane
                fs += [[a + o for a in q2] for q2 in f]
                o += len(v)
        x += gw + (weight + track if ch != ' ' else track)
    total = x - track
    if not vs:
        return Geo(np.zeros((0, 3)), [])
    v = np.concatenate(vs)
    v[:, 0] -= {'left': 0.0, 'center': total / 2, 'right': total}[align]
    v[:, 1] -= 0.5
    g = Geo(np.column_stack([v * h, np.concatenate(zs)]), fs, sharp=30)
    fn, _ = g.face_normals()
    return g.flip() if fn[:, 2].sum() < 0 else g


def _dense(p, closed, step):
    q = np.vstack([p, p[:1]]) if closed else p
    out = [q[0]]
    for a, b in zip(q[:-1], q[1:]):
        n = max(1, math.ceil(np.linalg.norm(b - a) / step))
        out += [a + (b - a) * i / n for i in range(1, n + 1)]
    return np.array(out[:-1] if closed else out)


def _bridge(p, closed, cx, gap):
    """Cut a polyline where it crosses the vertical band cx ± gap."""
    q = np.vstack([p, p[:1]]) if closed else p
    runs, cur = [], []
    for a, b in zip(q[:-1], q[1:]):
        ts = [0.0, 1.0]
        dx = b[0] - a[0]
        if abs(dx) > 1e-9:
            ts += [t for t in ((cx - gap - a[0]) / dx, (cx + gap - a[0]) / dx) if 0 < t < 1]
        ts.sort()
        for t0, t1 in zip(ts[:-1], ts[1:]):
            m = a + (b - a) * (t0 + t1) / 2
            if abs(m[0] - cx) < gap:
                if len(cur) > 1:
                    runs.append(np.array(cur))
                cur = []
            else:
                if not cur:
                    cur = [a + (b - a) * t0]
                cur.append(a + (b - a) * t1)
    if len(cur) > 1:
        if closed and runs and np.allclose(cur[-1], runs[0][0]):
            runs[0] = np.vstack([np.array(cur), runs[0][1:]])
        else:
            runs.append(np.array(cur))
    return [(r, False) for r in runs]


def width(s: str, h: float, weight=0.17, track=0.2, wide=1.0) -> float:
    x = 0.0
    for ch in s.upper():
        x += GLYPHS.get(ch, GLYPHS['?'])[0] * wide + (weight + track if ch != ' ' else track)
    return (x - track) * h


def text(k: Kit, s: str, h: float, at=(0, 0, 0), rot=(0, 0, 0), color: Col = C.black, *, slot='paint', weight=0.17, track=0.2,
         stencil=False, wide=1.0, align='center', fit: float | None = None, lift=0.0005, seg=3) -> None:
    """Painted or printed words on the XY plane of the current frame. `fit` = largest width in metres."""
    if fit:
        h = min(h, h * fit / max(1e-6, width(s, h, weight, track, wide)))
    k.add(slot, lettering(s, h, weight, track, seg, stencil, wide, align).move(z=lift), at, rot, color, uv='box', cull=False, crevice=0)


def text_round(k: Kit, s: str, h: float, r: float, at=(0, 0, 0), yaw=0.0, color: Col = C.black, *, slot='paint', weight=0.17, stencil=False,
               fit: float | None = None, lift=0.0005) -> None:
    """Text wrapped around a vertical cylinder of radius r (axis = Y of the current frame), centred on `yaw`."""
    if fit:
        h = min(h, h * fit / max(1e-6, width(s, h, weight)))
    g = lettering(s, h, weight, stencil=stencil, split=0.0 if h * h < r * 0.0016 else 0.22)

    def bend(p):
        a = p[:, 0] / r + yaw * DEG
        return np.stack([np.sin(a) * (r + lift), p[:, 1], np.cos(a) * (r + lift)], 1)
    k.add(slot, g.deform(bend).shade(60), at, color=color, uv='box', cull=False, crevice=0)
