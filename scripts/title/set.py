#!/usr/bin/env python
"""Models the title scene: ten letters, their stands, the desk, the gallery rail and the hall (src/title/level.ts).

    python scripts/title/set.py OUT_DIR [--only group,group]        run by scripts/title/build.mjs

World coordinates, metres, y up, camera at layout.eye looking to −z. Every pair of letters is the same drawing scaled
about the eye by its distance, so from the eye the ten of them line up into one flat wordmark. Uses the decor kit
(tools/blender/kit) for shapes, slots and metric UVs. Writes OUT_DIR/<group>.json + .bin (one part per slot).
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(ROOT / 'tools/blender'))

import bpy  # noqa: E402
import numpy as np  # noqa: E402

from kit import *  # noqa: E402,F403
from kit import foliage  # noqa: E402

L = json.loads((ROOT / 'src/title/layout.json').read_text())
G = json.loads((HERE / 'letters.json').read_text())['glyphs']
EX, EY, EZ = L['eye']
S0, PLATE, CAP, DEP = L['base'], L['plate'], L['cap'], L['depth']
D = L['dist']
LOW = S0 + PLATE                 # base line of the lower word (slope from the eye)
UP = LOW + CAP + PLATE           # base line of the upper word
F = EY + S0 * D[4]               # hall floor
TOP, Z1, W, E, EDGE = 7.6, -31.6, -16.0, 18.0, -5.72

CREAM = '#f0e7d6'
CORAL = '#f2542e'
GREEN = '#1f4a43'

# ───────────────────────────── wordmark layout ─────────────────────────────


def lay(word: str) -> list[tuple[str, float]]:
    """[(char, x of the glyph origin)] in slopes: visible edges of the word span x0 … x0 + width."""
    ink = [(G[c]['x1'] - G[c]['x0']) * CAP for c in word]
    gap = (L['width'] - sum(ink)) / (len(word) - 1)
    out, x = [], L['x0']
    for c, w in zip(word, ink):
        out.append((c, x - G[c]['x0'] * CAP))
        x += w + gap
    return out


ROWS = [lay(w) for w in L['rows']]


def extent(row: int, col: int) -> tuple[float, float]:
    c, x = ROWS[row][col]
    return x + G[c]['x0'] * CAP, x + G[c]['x1'] * CAP


def cuts(row: int) -> list[float]:
    """Cell borders of a row: half way between neighbours."""
    e = [extent(row, i) for i in range(5)]
    return [e[0][0]] + [(e[i][1] + e[i + 1][0]) / 2 for i in range(4)] + [e[4][1]]


def loops(ch: str, s: float):
    g = G[ch]
    return [(x * s, y * s) for x, y in g['outer'][0]], [[(x * s, y * s) for x, y in h] for h in g['holes']]


def letter(ch: str, s: float, depth: float, bevel=0.0, seg=2) -> Geo:
    o, h = loops(ch, s)
    return prism(o, depth, bevel, seg, holes=h)


def inset(lp, t: float):
    """Offset a closed loop to its left (into the ink for ccw outer loops and cw holes) with mitred corners."""
    p = np.array(lp)
    n = len(p)
    out = []
    for i in range(n):
        a, b, c = p[i - 1], p[i], p[(i + 1) % n]
        u = (b - a) / max(1e-9, np.linalg.norm(b - a))
        v = (c - b) / max(1e-9, np.linalg.norm(c - b))
        nu, nv = np.array([-u[1], u[0]]), np.array([-v[1], v[0]])
        m = nu + nv
        m /= max(1e-9, np.linalg.norm(m))
        k = min(2.5, 1 / max(0.3, float(m @ nu)))
        out.append(tuple(b + m * t * k))
    return out


def centre_dots(ch: str, s: float, stem: float, pitch: float):
    """Points along the middle of the strokes."""
    o, hs = loops(ch, s)
    pts = []
    for lp in [o] + [list(h) if False else h for h in hs]:
        q = np.array(inset(lp, stem / 2))
        seg = np.linalg.norm(np.roll(q, -1, 0) - q, axis=1)
        acc = np.concatenate([[0], np.cumsum(seg)])
        n = max(3, round(acc[-1] / (pitch * 0.5)))
        for t in np.arange(n) / n * acc[-1]:
            i = min(len(q) - 1, int(np.searchsorted(acc, t, 'right') - 1))
            f = (t - acc[i]) / max(1e-9, seg[i])
            pts.append(q[i] * (1 - f) + q[(i + 1) % len(q)] * f)
    keep = []
    poly = np.array(o)
    for p in pts:
        # inside the ink with some margin, and not on top of another one
        dmin = min(_dist_loop(p, np.array(lp)) for lp in [o] + hs)
        if dmin < stem * 0.3 or not _inside(p, poly) or any(_inside(p, np.array(h)) for h in hs):
            continue
        if all(np.hypot(*(p - k)) > pitch * 0.93 for k in keep):
            keep.append(p)
    return keep


def _inside(p, poly) -> bool:
    x, y = p
    a, b = poly, np.roll(poly, -1, 0)
    c = (a[:, 1] > y) != (b[:, 1] > y)
    xi = (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / np.where(b[:, 1] - a[:, 1] == 0, 1e-9, b[:, 1] - a[:, 1]) + a[:, 0]
    return bool((c & (x < xi)).sum() % 2)


def _dist_loop(p, q) -> float:
    a, b = q, np.roll(q, -1, 0)
    ab = b - a
    t = np.clip(((p - a) * ab).sum(1) / np.maximum((ab ** 2).sum(1), 1e-12), 0, 1)
    return float(np.linalg.norm(a + ab * t[:, None] - p, axis=1).min())


def plates(k: Kit, col: int, slot='brass', color='#ffffff', base=True, r=None) -> None:
    """The brass line under each word: one bar per pair, together an unbroken line from the eye."""
    d = D[col]
    depth = DEP * d * 1.25
    r = 0.0012 * d if r is None else r
    for row, y in ((1, S0), (0, LOW + CAP)):
        if row == 1 and not base:
            continue
        c = cuts(row)
        x0, x1 = c[col] * d, c[col + 1] * d
        k.add(slot, box(x1 - x0, PLATE * d, depth, r, 1), at=((x0 + x1) / 2, EY + (y + PLATE / 2) * d, -d - DEP * d / 2), color=color, grain='x')


def spot(row: int, col: int):
    """(char, scale = cap height, x, y of the glyph origin, z of the front, depth)."""
    d = D[col]
    ch, x = ROWS[row][col]
    return ch, CAP * d, x * d, EY + (UP if row == 0 else LOW) * d, -d, DEP * d


# ───────────────────────────── letters ─────────────────────────────


def pair_desk(k: Kit) -> None:
    """15 cm: glazed ceramic on turned brass."""
    for row, col in ((0, CREAM), (1, CORAL)):
        ch, s, x, y, z, t = spot(row, 0)
        k.add('gloss', letter(ch, s, t, s * 0.028, 3), at=(x, y, z - t / 2), color=col)
    plates(k, 0)


def pair_table(k: Kit) -> None:
    """35 cm: birch plywood, painted faces, bare edges."""
    for row, col in ((0, CREAM), (1, CORAL)):
        ch, s, x, y, z, t = spot(row, 1)
        k.add('ply', letter(ch, s, t, 0.0022, 1), at=(x, y, z - t / 2))
        o, h = loops(ch, s)
        k.add('paint', prism([*inset(o, 0.0024)], 0.0016, holes=[inset(q, 0.0024) for q in h]), at=(x, y, z + 0.0006), color=col)
        k.add('paint', prism([*inset(o, 0.0024)], 0.0016, holes=[inset(q, 0.0024) for q in h]), at=(x, y, z - t - 0.0006), color=col)
    plates(k, 1)


def pair_floor(k: Kit) -> None:
    """73 cm: upholstered, with piping."""
    for row, slot, col, pipe in ((0, 'felt', '#f6eddd', '#d6c8ae'), (1, 'velvet', '#e6502c', '#c44424')):
        ch, s, x, y, z, t = spot(row, 2)
        b = 0.022
        k.add(slot, letter(ch, s, t, b, 4).shade(sharp=60), at=(x, y, z - t / 2), color=col)
        o, h = loops(ch, s)
        for lp in [o, *h]:
            q = inset(lp, b * 0.42)
            for zz in (z - b * 0.36, z - t + b * 0.36):
                path = [(px + x, py + y, zz) for px, py in q]
                k.add(slot, tube(path, 0.0052, seg=6, smooth=0, closed=True), color=pipe)
    plates(k, 2)


def pair_signs(k: Kit) -> None:
    """1.7 m: theatre letters, sheet steel channels with bulbs."""
    for row, col, inner in ((0, '#fffaf0', '#ffffff'), (1, CORAL, '#ff8a66')):
        ch, s, x, y, z, t = spot(row, 3)
        rim, lip = s * 0.02, s * 0.085
        o, hs = loops(ch, s)
        # body behind the bulbs, then the raised rim
        k.add('paint', letter(ch, s, t - lip, 0.004, 1), at=(x, y, z - lip - (t - lip) / 2), color=inner)
        for lp in [o, *hs]:
            a, b = np.array(lp), np.array(inset(lp, rim))
            n = len(a)
            v = [(*p, 0) for p in a] + [(*p, 0) for p in b] + [(*p, -lip) for p in a] + [(*p, -lip) for p in b]
            f = []
            for i in range(n):
                j = (i + 1) % n
                f += [[i, j, n + j, n + i], [2 * n + i, 2 * n + j, j, i], [n + i, n + j, 3 * n + j, 3 * n + i]]
            k.add('paint', Geo(v, f, sharp=30), at=(x, y, z), color=col)
        stem = s * 0.25
        for p in centre_dots(ch, s, stem, s * 0.105):
            at = (x + p[0], y + p[1], z - lip)
            k.add('brass', cyl(s * 0.017, s * 0.02, seg=10, axis='z'), at=(at[0], at[1], at[2] + s * 0.01))
            k.add('glow', sphere(s * 0.0235, 12, 8), at=(at[0], at[1], at[2] + s * 0.034), color=(6.5, 4.6, 2.5))
    plates(k, 3, slot='brass')


def pair_giant(k: Kit) -> None:
    """3.5 m each: riveted plate, still being painted."""
    rng = np.random.default_rng(7)

    def weather(p, n):
        y = p[:, 1]
        return np.clip(0.93 + 0.05 * np.sin(p[:, 0] * 1.7 + np.sin(y * 0.6) * 2.0) - 0.05 * np.clip((F + 1.0 - y), 0, 1), 0.7, 1.0)

    for row, col in ((0, CREAM), (1, CORAL)):
        ch, s, x, y, z, t = spot(row, 4)
        k.add('paint', letter(ch, s, t, 0.02, 2), at=(x, y, z - t / 2), color=col, vcol=weather)
        o, hs = loops(ch, s)
        # seams of the plates and a row of rivets just inside the edge
        for lp in [o, *hs]:
            q = np.array(inset(lp, 0.09))
            seg = np.linalg.norm(np.roll(q, -1, 0) - q, axis=1)
            acc = np.concatenate([[0], np.cumsum(seg)])
            n = max(6, round(acc[-1] / 0.165))
            for u in np.arange(n) / n * acc[-1]:
                i = min(len(q) - 1, int(np.searchsorted(acc, u, 'right') - 1))
                g = (u - acc[i]) / max(1e-9, seg[i])
                p = q[i] * (1 - g) + q[(i + 1) % len(q)] * g
                k.add('paint', sphere(0.019, 8, 3, y0=0.0), at=(x + p[0], y + p[1], z), rot=(90, 0, 0), color=col)
    # joints of the sheets: thin dark lines across the strokes
    for row, ys in ((0, (0.335, 0.665)), (1, (0.335, 0.665))):
        ch, s, x, y, z, t = spot(row, 4)
        o, hs = loops(ch, s)
        for fy in ys:
            for a, b in spans(o, hs, fy * s):
                k.add('paint', box(b - a - 0.05, 0.012, 0.006), at=(x + (a + b) / 2, y + fy * s, z + 0.001), color='#5b3a30' if row else '#8f8676')
    plates(k, 4, slot='brass', r=0.02)
    # braces behind
    d = D[4]
    for xs in (0.33, 0.7):
        c = cuts(1)
        x = (c[4] + (c[5] - c[4]) * xs) * d
        k.add('metal', bar((x, F, -d - DEP * d - 1.9), (x, EY + (UP + CAP * 0.62) * d, -d - DEP * d), 0.12, 0.12, 0.01))
        k.add('metal', bar((x, F, -d - DEP * d - 1.0), (x, EY + (LOW + CAP * 0.75) * d, -d - DEP * d), 0.1, 0.1, 0.01))
        k.add('metal', box(0.4, 0.03, 0.5, 0.005, 1), at=(x, F + 0.015, -d - DEP * d - 1.9))


def spans(outer, holes, y: float):
    xs = []
    for lp in [outer, *holes]:
        for (ax, ay), (bx, by) in zip(lp, lp[1:] + lp[:1]):
            if (ay > y) != (by > y):
                xs.append(ax + (bx - ax) * (y - ay) / (by - ay))
    xs.sort()
    return list(zip(xs[::2], xs[1::2]))


# ───────────────────────────── stands and gallery ─────────────────────────────

INK = '#3b2415'


def words(k: Kit, slot: str, text: str, h: float, at, color=INK, rot=(0, 0, 0), t=0.0008, align=0.5, track=0.06) -> None:
    """Printed lettering: thin prisms on a surface that faces +z."""
    adv = sum((G[c]['advance'] if c != ' ' else 0.45) + track for c in text) * h
    x = -adv * align
    with k.frame(at=at, rot=rot):
        for c in text:
            if c != ' ':
                o, hs = loops(c, h)
                k.add(slot, prism(o, t, holes=hs).drop('nz'), at=(x, -h / 2, t / 2), color=color)
            x += ((G[c]['advance'] if c != ' ' else 0.45) + track) * h


def moving_box(k: Kit, w: float, h: float, d: float, at, yaw=0.0) -> None:
    """One drawing at two sizes: the carton under the 1.7 m letters and its twin on the desk."""
    s = h
    with k.frame(at=at, rot=(0, yaw, 0)):
        wall = dict(color='#fff0d8')
        k.add('cardboard', box(w, h, d, 0.012 * s, 2), at=(0, h / 2, 0), grain='x', **wall)
        # top flaps meet in the middle; a dark slit and the raised edges of the flaps
        k.add('cardboard', box(w * 0.992, 0.006 * s, d / 2 - 0.004 * s, 0.002 * s, 1), at=(0, h + 0.002 * s, d / 4), color='#ecd3b2', grain='x')
        k.add('cardboard', box(w * 0.992, 0.006 * s, d / 2 - 0.004 * s, 0.002 * s, 1), at=(0, h + 0.002 * s, -d / 4), color='#ecd3b2', grain='x')
        tape = '#c9975a'
        k.add('gloss', box(w * 1.004, 0.0014 * s, 0.09 * s, 0.0004 * s, 1), at=(0, h + 0.006 * s, 0), color=tape)
        for sx in (-1, 1):
            k.add('gloss', box(0.0014 * s, 0.17 * s, 0.09 * s, 0.0004 * s, 1), at=(sx * (w / 2 + 0.0004 * s), h - 0.08 * s, 0), color=tape)
            # hand holes
            k.add('paint', prism(rrect(0.17 * s, 0.05 * s, 0.024 * s, 4), 0.003 * s), at=(sx * (w / 2 + 0.0002 * s), h * 0.68, 0), rot=(0, 90, 0), color='#2a180d')
        z = d / 2 + 0.0002 * s
        words(k, 'paint', 'SCOPE', 0.178 * s, (-w * 0.44, h * 0.60, z), t=0.0012 * s, align=0)
        words(k, 'paint', 'HANDLE FROM FAR AWAY', 0.042 * s, (-w * 0.435, h * 0.40, z), t=0.0012 * s, align=0, track=0.12)
        k.add('paint', box(w * 0.36, 0.008 * s, 0.0012 * s), at=(-w * 0.255, h * 0.335, z + 0.0006 * s), color=INK)
        # this side up: two arrows on a bar
        for i in (0, 1):
            x = w * 0.30 + i * 0.16 * s
            a = 0.055 * s
            arrow = [(-a * .42, 0), (a * .42, 0), (a * .42, a * 1.5), (a, a * 1.5), (0, a * 2.7), (-a, a * 1.5), (-a * .42, a * 1.5)]
            k.add('paint', prism(arrow, 0.0012 * s), at=(x, h * 0.13, z + 0.0006 * s), color=INK)
        k.add('paint', box(0.33 * s, 0.012 * s, 0.0012 * s), at=(w * 0.30 + 0.08 * s, h * 0.105, z + 0.0006 * s), color=INK)


def desk(k: Kit) -> None:
    top = EY + S0 * D[0]
    x0, x1, z0, z1 = -1.45, 1.35, -0.02, -(D[0] + DEP * D[0] * 1.25 + 0.012)
    w, d = x1 - x0, z0 - z1
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    t = 0.036
    k.add('walnut', slab(w, t, d, corner=0.012, ease=0.004), at=(cx, top - t / 2, cz), grain='x')
    # brass inlay around the edge of the top
    e = 0.055
    for zz in (z0 - e, z1 + e * 0.35):
        k.add('brass', box(w - 2 * e, 0.0008, 0.0035), at=(cx, top + 0.0003, zz), grain='x')
    # apron, drawers, legs
    k.add('walnut', box(w - 0.16, 0.11, d - 0.12, 0.003, 1), at=(cx, top - t - 0.055, cz), grain='x')
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.add('walnut', cyl(0.021, top - t, 0.030, seg=20), at=(cx + sx * (w / 2 - 0.11), (top - t) / 2, cz + sz * (d / 2 - 0.09)), grain='y')
            k.add('brass', cyl(0.0225, 0.05, 0.0225, seg=20), at=(cx + sx * (w / 2 - 0.11), 0.025, cz + sz * (d / 2 - 0.09)))
    # leather writing pad
    k.add('paper', slab(0.78, 0.004, 0.44, corner=0.012, ease=0.001), at=(0.16, top + 0.002, -0.40), color='#1f4a3e')

    # the CEO's mug
    with k.frame(at=(0.345, top + 0.0025, -0.605)):
        r, h = 0.041, 0.092
        k.add('gloss', lathe([(0.0, 0.0), (r * .82, 0.0), (r * .9, 0.003), (r, 0.014), (r, h - 0.002), (r - 0.0012, h), (r - 0.003, h - 0.002), (r - 0.004, 0.012), (0.0, 0.008)], 40), color=CREAM)
        k.add('gloss', cyl(r + 0.0003, 0.012, seg=40, caps='none'), at=(0, h * 0.72, 0), color=CORAL)
        k.add('gloss', disc(r - 0.0036, 32), at=(0, h * 0.80, 0), color='#1b0d06')
        a = [(r - 0.002 + 0.028 * math.sin(u), h * 0.5 + 0.026 * math.cos(u), 0) for u in np.linspace(0.12, math.pi - 0.12, 9)]
        with k.frame(rot=(0, -38, 0)):
            k.add('gloss', tube(a, 0.0055, seg=10, smooth=3), color=CREAM)
        k.add('felt', cyl(0.052, 0.004, seg=40, bevel=0.001), at=(0, 0.0, 0), color='#8a5a34')
    # memo pad, pencils, paper clips
    with k.frame(at=(0.135, top + 0.0045, -0.535), rot=(0, -11, 0)):
        for i in range(7):
            k.add('paper', box(0.148, 0.0009, 0.148), at=(k.r(-.0015, .0015), 0.0005 + i * 0.001, k.r(-.0015, .0015)), rot=(0, k.r(-1.2, 1.2), 0), color='#eeb52c')
        with k.frame(at=(0, 0.0079, 0), rot=(-90, 0, 0)):
            words(k, 'paint', 'BIGGER.', 0.0150, (0, 0.020, 0), color='#33291a', t=0.0002)
            k.add('paint', box(0.10, 0.0012, 0.0002), at=(0, -0.002, 0.0001), color='#8a7440')
            k.add('paint', box(0.10, 0.0012, 0.0002), at=(0, -0.018, 0.0001), color='#8a7440')
    for (x, z, yaw, col) in ((0.20, -0.655, 21, '#e9a52a'), (0.225, -0.485, 74, CORAL)):
        with k.frame(at=(x, top + 0.0040, z), rot=(0, yaw, 0)):
            hexa = [(0.0039 * math.cos(math.radians(a)), 0.0039 * math.sin(math.radians(a))) for a in range(0, 360, 60)]
            k.add('paint', prism(hexa, 0.150), rot=(0, 90, 0), color=col)
            k.add('oak', cyl(0.0038, 0.018, 0.0008, seg=10, axis='y'), at=(0.084, 0, 0), rot=(0, 0, -90))
            k.add('metal', cyl(0.0041, 0.012, seg=12, axis='x'), at=(-0.080, 0, 0), color='#d9c08a')
            k.add('rubber', cyl(0.0038, 0.011, seg=12, axis='x', bevel=0.001), at=(-0.091, 0, 0), color='#e58b7a')
    # wooden rule along the front, one of the few honest things in the room
    with k.frame(at=(-0.02, top + 0.0002, -0.79), rot=(0, 4.0, 0)):
        k.add('oak', box(0.32, 0.004, 0.030, 0.0006, 1), at=(0, 0.002, 0), grain='x', color='#fff0d4')
        for i in range(31):
            ln = 0.013 if i % 10 == 0 else 0.0095 if i % 5 == 0 else 0.006
            k.add('paint', box(0.0006, 0.0002, ln), at=(-0.150 + i * 0.01, 0.0041, -0.015 + ln / 2), color='#2a2018')


def credenza(k: Kit) -> None:
    top = EY + S0 * D[1]
    w, h, d = 2.3, 0.34, 0.44
    cx, cz = 0.30, -(D[1] + DEP * D[1] * 1.25 - 0.02) + 0.13
    cz = -(D[1] + 0.09)
    with k.frame(at=(cx, top - h, cz)):
        k.add('walnut', box(w, 0.024, d, 0.003, 2), at=(0, h - 0.012, 0), grain='x')
        k.add('walnut', box(w, 0.024, d, 0.003, 2), at=(0, 0.012, 0), grain='x')
        for sx in (-1, 0, 1):
            k.add('walnut', box(0.022, h - 0.05, d, 0.002, 1), at=(sx * (w / 2 - 0.011), h / 2, 0), grain='y')
        for i in range(4):
            x = -w / 2 + (i + 0.5) * (w / 4)
            k.add('walnut', box(w / 4 - 0.03, h - 0.056, 0.016, 0.002, 1), at=(x, h / 2, d / 2 - (0.02 if i % 2 else 0.04)), grain='y')
            k.add('brass', cyl(0.016, 0.004, seg=20, axis='z'), at=(x + (0.2 if i % 2 else -0.2), h / 2, d / 2 - (0.012 if i % 2 else 0.032)))
        k.add('walnut', box(w - 0.04, h - 0.05, 0.008), at=(0, h / 2, -d / 2 + 0.008), grain='x')
        for sx in (-1, 1):
            for sz in (-1, 1):
                k.add('brass', rod((sx * (w / 2 - 0.22), 0.0, sz * (d / 2 - 0.07)), (sx * (w / 2 - 0.16), -(top - h), sz * (d / 2 - 0.03)), 0.009, seg=14))
    # three books lying at the west end
    y = top
    for bw, bh, bd, yaw, col in ((.26, .034, .19, 4, '#29433f'), (.235, .026, .17, -7, '#d8c7a4'), (.22, .03, .16, 9, '#b8432b')):
        with k.frame(at=(-0.62, y, cz + 0.01), rot=(0, yaw, 0)):
            k.add('fabric', box(bw, bh, bd, .002, 1), at=(0, bh / 2, 0), color=col)
            k.add('paper', box(bw - .004, bh - .007, bd - .003), at=(0.004, bh / 2, -0.002), color='#e9dfc9')
            k.add('paint', box(.09, bh * .5, .0006), at=(-.02, bh / 2, bd / 2 + .0002), color='#e8dcc0')
        y += bh


def rug(k: Kit) -> None:
    """Wool rug of the gallery: discs of three sizes, one of them bigger than it should be."""
    x, z, w, d = 1.65, -4.02, 3.7, 2.5
    k.add('fabric', slab(w, 0.012, d, corner=0.03, ease=0.004), at=(x, 0.006, z), color='#efe4d0', grain='x')
    k.add('fabric', slab(w - 0.12, 0.0016, d - 0.12, corner=0.02, ease=0.0005), at=(x, 0.0128, z), color='#e6d9c2', grain='z')
    for i, (cx, cz, r, c) in enumerate(((0.15, 0.12, 0.92, '#e4684a'), (-1.15, 0.25, 0.42, '#e3a647'), (1.28, -0.10, 0.52, '#4f8f82'), (-0.72, -0.78, 0.24, '#4f8f82'), (0.98, 0.86, 0.17, '#e3a647'))):
        k.add('fabric', prism(ellipse(2 * r, 2 * r, 56), 0.0024), at=(x + cx, 0.0136 + 0.0006 * i, z + cz), rot=(-90, 20 * i, 0), color=c)


def rail(k: Kit) -> None:
    """Glass balustrade. Its cap sits exactly at eye level, between the two words."""
    d = -EDGE - 0.07
    y1, y0 = EY, EY - PLATE * d
    x3 = (extent(1, 2)[0] - 0.035) * d, (extent(0, 2)[1] + 0.035) * d
    for a, b in ((-5.98, x3[0]), (x3[1], 4.38)):
        w = b - a
        k.add('brass', box(w, y1 - y0, 0.062, 0.012, 3), at=((a + b) / 2, (y0 + y1) / 2, -d), grain='x')
        n = max(1, round(w / 1.25))
        for i in range(n):
            p0, p1 = a + w * i / n + 0.012, a + w * (i + 1) / n - 0.012
            k.add('clear', box(p1 - p0, y0 - 0.06, 0.014, 0.001, 1), at=((p0 + p1) / 2, 0.06 + (y0 - 0.06) / 2, -d), color='#0b1512')
        k.add('metal', box(w, 0.085, 0.058, 0.004, 1), at=((a + b) / 2, 0.0425, -d), color='#6f6a60', grain='x')
        for x in (a + 0.02, b - 0.02):
            k.add('brass', box(0.04, y0, 0.05, 0.006, 2), at=(x, y0 / 2, -d), grain='y')
    # plinth of the upholstered pair
    c0, c1 = min(cuts(1)[2], cuts(0)[2]) * D[2], max(cuts(1)[3], cuts(0)[3]) * D[2]
    h = EY + S0 * D[2]
    k.add('walnut', box(c1 - c0 + 0.16, h, 0.44, 0.004, 2), at=((c0 + c1) / 2, h / 2, -D[2] - DEP * D[2] / 2), grain='x')
    # nosing of the gallery floor
    k.add('brass', box(10.38, 0.012, 0.05, 0.002, 1), at=(-0.8, 0.002, EDGE + 0.02), grain='x')


# ───────────────────────────── hall ─────────────────────────────


def gbox(w: float, h: float, d: float, skip='') -> Geo:
    """A plain box whose sides are cut into cells with a diagonal below 0.47 m. The game splits every edge longer
    than 0.48 m (light is stored per vertex); on long thin parts that makes seven times as many vertices as this."""
    size = (w, h, d)
    vs, fs = [], []
    skips = set(skip.split())

    def cells(a: float, b: float) -> tuple[int, int]:
        if min(a, b) <= 0.33:
            long = max(a, b)
            n = max(1, math.ceil(long / math.sqrt(0.47 ** 2 - min(a, b) ** 2)))
            return (n, 1) if a >= b else (1, n)
        return max(1, math.ceil(a / 0.332)), max(1, math.ceil(b / 0.332))

    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        for sgn, name in ((1, 'p' + 'xyz'[axis]), (-1, 'n' + 'xyz'[axis])):
            if name in skips:
                continue
            nu, nv = cells(size[u], size[v])
            o = len(vs)
            for j in range(nv + 1):
                for i in range(nu + 1):
                    p = [0.0, 0.0, 0.0]
                    p[axis] = sgn * size[axis] / 2
                    p[u] = (i / nu - 0.5) * size[u]
                    p[v] = (j / nv - 0.5) * size[v]
                    vs.append(tuple(p))
            for j in range(nv):
                for i in range(nu):
                    q = [o + j * (nu + 1) + i, o + j * (nu + 1) + i + 1, o + (j + 1) * (nu + 1) + i + 1, o + (j + 1) * (nu + 1) + i]
                    fs.append(q if sgn > 0 else q[::-1])
    return Geo(vs, fs, sharp=30)



def hall_walls(k: Kit) -> None:
    H = TOP - F
    # far wall: tall panels with brass between them; they narrow towards the vanishing point of the wordmark
    z = Z1 + 0.05
    vx = 0.0
    lines = [W]
    n = 13
    for i in range(1, n):
        u = i / n * 2 - 1
        lines.append((W + E) / 2 + (E - W) / 2 * (abs(u) ** 1.35) * (1 if u > 0 else -1))
    lines.append(E)
    lines = sorted(set(round(x, 3) for x in lines))
    for i, (a, b) in enumerate(zip(lines[:-1], lines[1:])):
        for (y0, y1, sh) in ((F + 0.36, F + 3.1, 0.82), (F + 3.1, TOP - 0.02, 1.0)):
            w, h = b - a - 0.02, y1 - y0 - 0.02
            k.add('paint', gbox(w, h, 0.05, 'nz'), at=((a + b) / 2, (y0 + y1) / 2, z), color=lin(GREEN).shade(sh * (0.96 + 0.08 * ((i * 7) % 5) / 4)))
        if i:
            k.add('brass', gbox(0.018, H - 0.36, 0.062, 'nz py ny'), at=(a, F + 0.36 + (H - 0.36) / 2, z), grain='y')
    k.add('brass', gbox(E - W, 0.03, 0.075, 'nz'), at=((W + E) / 2, F + 3.1, z), grain='x')
    k.add('walnut', gbox(E - W, 0.36, 0.09, 'nz ny'), at=((W + E) / 2, F + 0.18, z), grain='x')
    # a pair of doors, life size
    with k.frame(at=(7.15, F, Z1 + 0.08)):
        for sx in (-1, 1):
            k.add('walnut', box(0.93, 2.16, 0.05, 0.004, 1), at=(sx * 0.475, 1.08, 0.03), grain='y')
            k.add('brass', rod((sx * 0.09, 0.85, 0.10), (sx * 0.09, 1.35, 0.10), 0.013, seg=12))
            k.add('brass', box(0.85, 0.22, 0.004, 0.001, 1), at=(sx * 0.475, 0.16, 0.058), grain='x')
            k.add('brass', box(0.09, 2.34, 0.12, 0.004, 1), at=(sx * 1.0, 1.17, 0.03), grain='y')
        k.add('brass', box(2.09, 0.12, 0.12, 0.004, 1), at=(0, 2.28, 0.03), grain='x')
    # west wall: walnut fins
    for i in range(44):
        zz = Z1 + 0.3 + i * 0.585
        k.add('walnut', gbox(0.14, H - 0.1, 0.09, 'nx py ny'), at=(W + 0.09, F + H / 2, zz), grain='y')


def hall_floor(k: Kit) -> None:
    """Brass strips let into the parquet; they lead to the far wall and give the floor a scale."""
    for i in range(15):
        x = W + 1.0 + i * 2.3
        k.add('brass', gbox(0.035, 0.004, -Z1 + EDGE, 'ny px nx pz nz'), at=(x, F + 0.0005, (Z1 + EDGE) / 2), grain='z')
    for i in range(8):
        k.add('brass', gbox(E - W, 0.004, 0.035, 'ny px nx pz nz'), at=((W + E) / 2, F + 0.0008, EDGE - 1.6 - i * 3.3), grain='x')


def hall_ceiling(k: Kit) -> None:
    # oak beams running into the depth, cross beams, and opal globes in rows
    for i in range(16):
        x = W + 1.1 + i * 2.12
        k.add('oak', gbox(0.17, 0.52, -Z1 + EDGE, 'py pz nz'), at=(x, TOP - 0.26, (Z1 + EDGE) / 2), grain='z', color='#d9b48a')
    for i in range(5):
        z = EDGE - 2.6 - i * 5.2
        k.add('oak', gbox(E - W, 0.34, 0.24, 'py px nx'), at=((W + E) / 2, TOP - 0.17, z), grain='x', color='#c9a57c')
    for ix, x in enumerate((-10.6, -4.2, 2.2, 8.6, 15.0)):
        for iz in range(4):
            z = EDGE - 5.4 - iz * 5.6
            y = 4.95 + 0.0 * ix
            r = 0.36
            k.add('glow', sphere(r, 28, 18), at=(x, y, z), color=(1.55, 1.25, 0.9))
            k.add('brass', cyl(0.10, 0.10, 0.13, seg=20, bevel=0.01), at=(x, y + r + 0.03, z))
            k.add('brass', rod((x, y + r + 0.05, z), (x, TOP - 0.3, z), 0.012, seg=8))
            k.add('brass', cyl(0.09, 0.05, seg=20, bevel=0.008), at=(x, TOP - 0.55, z)) if False else None


def windows(k: Kit) -> None:
    """Steel glazing bars in the east windows of the hall and of the gallery: they draw the light on the floor."""
    dark = '#2a2f2c'
    sill, head = F + 0.7, TOP - 1.0
    n, pier = 5, 1.1
    span = (EDGE - Z1 - pier * (n + 1)) / n
    z = Z1 + pier
    for _ in range(n):
        for j in range(4):
            zz = z + span * j / 3
            k.add('paint', gbox(0.09, head - sill, 0.075, 'py ny'), at=(E + 0.26, (sill + head) / 2, min(max(zz, z + 0.037), z + span - 0.037)), color=dark)
        for j in range(6):
            yy = sill + (head - sill) * j / 5
            k.add('paint', gbox(0.07, 0.07, span, 'pz nz'), at=(E + 0.26, min(max(yy, sill + 0.035), head - 0.035), z + span / 2), color=dark)
        k.add('walnut', box(0.36, 0.05, span + 0.1, 0.006, 1), at=(E + 0.06, sill + 0.025, z + span / 2), grain='z')
        z += span + pier
    y0, y1, z0, z1 = 0.42, 3.92, -5.1, 3.1
    for j in range(8):
        zz = z0 + (z1 - z0) * j / 7
        k.add('paint', gbox(0.06, y1 - y0, 0.05, 'py ny'), at=(4.5, (y0 + y1) / 2, min(max(zz, z0 + 0.025), z1 - 0.025)), color=dark)
    for j in range(4):
        yy = y0 + (y1 - y0) * j / 3
        k.add('paint', gbox(0.05, 0.05, z1 - z0, 'pz nz'), at=(4.5, min(max(yy, y0 + 0.025), y1 - 0.025), (z0 + z1) / 2), color=dark)
    k.add('walnut', box(0.34, 0.035, z1 - z0 + 0.1, 0.006, 2), at=(4.42, y0 + 0.017, (z0 + z1) / 2), grain='z')


def big_carton(k: Kit) -> None:
    d = D[3]
    c0, c1 = min(cuts(1)[3], cuts(0)[3]) * d, max(cuts(1)[4], cuts(0)[4]) * d
    top = EY + S0 * d
    w = c1 - c0 + 0.9
    moving_box(k, w, top - F, w * 0.76, ((c0 + c1) / 2 + 0.1, F, -d - DEP * d / 2), yaw=-7)


def painter(k: Kit) -> None:
    """Somebody is still adding to it: a tower scaffold with boards, buckets and a roller by the biggest pair."""
    d = D[4]
    x0 = cuts(1)[5] * d + 0.35
    with k.frame(at=(x0 + 0.75, F, -d - 0.45)):
        w, dp, lift, lv = 1.35, 0.95, 1.95, 3
        for sx in (-1, 1):
            for sz in (-1, 1):
                k.add('metal', rod((sx * w / 2, 0.1, sz * dp / 2), (sx * w / 2, lift * lv + 1.05, sz * dp / 2), 0.024, seg=10))
                k.add('rubber', cyl(0.085, 0.045, seg=18, axis='x', bevel=0.008), at=(sx * w / 2, 0.085, sz * dp / 2), color='#222')
            for i in range(lv * 4 + 3):
                y = 0.35 + i * 0.47
                k.add('metal', rod((sx * w / 2, y, -dp / 2), (sx * w / 2, y, dp / 2), 0.016, seg=8))
        for i in range(1, lv + 1):
            y = lift * i
            for sz in (-1, 1):
                k.add('metal', rod((-w / 2, y - 0.03, sz * dp / 2), (w / 2, y - 0.03, sz * dp / 2), 0.02, seg=8))
                k.add('metal', rod((-w / 2, y - lift + 0.25, sz * dp / 2), (w / 2, y - 0.1, sz * dp / 2), 0.012, seg=8))
            if i > 1:
                for j in range(3):
                    k.add('oak', box(w + 0.16, 0.038, 0.29, 0.003, 1), at=(0, y + 0.02, (j - 1) * 0.305), grain='x', color='#e8cfa8')
        y = lift * lv
        for sz in (-1, 1):
            for yy in (0.5, 1.0):
                k.add('metal', rod((-w / 2, y + yy, sz * dp / 2), (w / 2, y + yy, sz * dp / 2), 0.018, seg=8))
        for (x, z, r, h, c) in ((-0.38, 0.12, 0.14, 0.26, CREAM), (0.05, -0.2, 0.12, 0.2, CORAL), (0.36, 0.1, 0.14, 0.26, CORAL)):
            k.add('metal', cyl(r, h, r * 1.04, seg=24, bevel=0.004), at=(x, y + 0.04 + h / 2, z), color='#c9ced2')
            k.add('gloss', cyl(r * 0.93, 0.012, seg=24), at=(x, y + 0.04 + h, z), color=c)


def night_shift(k: Kit) -> None:
    """The far left of the hall lies in the shade: rows of ordinary desks, lamps on. Low detail, never seen close."""
    rng = np.random.default_rng(3)
    for iz, z in enumerate((-13.2, -17.0, -20.8, -24.6)):
        for ix, x in enumerate((-13.4, -10.2, -7.0, -3.8)):
            if iz == 0 and ix == 3:
                continue
            with k.frame(at=(x + rng.uniform(-.06, .06), F, z), rot=(0, rng.uniform(-1.5, 1.5), 0)):
                k.add('oak', box(1.7, 0.04, 0.8, 0.004, 1), at=(0, 0.74, 0), grain='x', color='#e6c79c')
                for sx in (-1, 1):
                    k.add('paint', box(0.04, 0.72, 0.72), at=(sx * 0.8, 0.36, 0), color='#2d332f')
                k.add('paint', box(1.56, 0.36, 0.02), at=(0, 0.54, -0.34), color='#2d332f')
                # lamp: brass foot and stem, a small sister of the opal globes above
                lx = -0.52 if (ix + iz) % 2 else 0.5
                k.add('brass', cyl(0.08, 0.02, seg=14), at=(lx, 0.77, -0.12))
                k.add('brass', rod((lx, 0.77, -0.12), (lx, 1.09, -0.12), 0.011, seg=8))
                k.add('glow', sphere(0.11, 16, 10), at=(lx, 1.17, -0.12), color=(2.9, 2.0, 1.05))
                for j in range(int(rng.integers(1, 4))):
                    k.add('paper', box(0.22, 0.03 + 0.03 * j, 0.30), at=(-lx * rng.uniform(.3, 1), 0.775 + 0.015 * j, rng.uniform(-.1, .12)), rot=(0, rng.uniform(-20, 20), 0), color='#e9e2d2')
                k.add('gloss', cyl(0.04, 0.09, seg=12), at=(lx * 0.35, 0.805, 0.18), color=CREAM if (ix * 3 + iz) % 4 else CORAL)
                # chair
                with k.frame(at=(rng.uniform(-.25, .25), 0, 0.72 + rng.uniform(-.05, .25)), rot=(0, rng.uniform(-35, 35), 0)):
                    c = ('#8a4a36', '#3e5a50', '#b98a3a')[(ix + 2 * iz) % 3]
                    k.add('fabric', box(0.48, 0.07, 0.46, 0.02, 1), at=(0, 0.46, 0), color=c)
                    k.add('fabric', box(0.44, 0.42, 0.06, 0.02, 1), at=(0, 0.80, 0.22), rot=(8, 0, 0), color=c)
                    k.add('metal', rod((0, 0.06, 0), (0, 0.44, 0), 0.022, seg=8))
                    for a in range(5):
                        u = a * 1.2566
                        k.add('metal', bar((0, 0.08, 0), (0.27 * math.cos(u), 0.04, 0.27 * math.sin(u)), 0.03, 0.02))


GROUPS = {
    # name: (builders, crevice shading)
    'desk': ([desk, pair_desk], True),
    'gallery': ([credenza, pair_table, rail, rug, pair_floor], True),
    'signs': ([pair_signs, big_carton], False),
    'giant': ([pair_giant, painter], False),
    'hall': ([hall_walls, hall_floor, hall_ceiling, night_shift], False),
    'windows': ([windows], False),
}


def main() -> None:
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    only = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else list(GROUPS)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.edit.use_global_undo = False
    for i, (name, (fns, crev)) in enumerate(GROUPS.items()):
        if name not in only:
            continue
        k = Kit(1, 1, 1, seed=11 + i)
        k.gap = 1e9
        k.overflow = [1e9] * 6
        for fn in fns:
            fn(k)
        bufs = k.finish(cull=False, crevice=crev)
        blob, off, parts = [], 0, []
        for b in bufs:
            col = b.color * b.crevice[:, None]
            parts.append(dict(slot=b.slot, vertices=len(b.position), indices=int(b.index.size), offset=off))
            for a in (b.position, b.normal, b.uv, col.astype(np.float32), b.index):
                blob.append(a.tobytes())
                off += len(blob[-1])
        (out / f'{name}.bin').write_bytes(b''.join(blob))
        (out / f'{name}.json').write_text(json.dumps(dict(name=name, parts=parts)))
        print(name, {p['slot']: (p['vertices'], p['indices'] // 3) for p in parts}, flush=True)


main()
