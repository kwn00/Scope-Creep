"""Leaves, stems, pots, soil. Leaves are modelled outlines in the `leaf` slot: UV 0‥1 over the leaf, midrib at
u = 0.5, base at v = 0, tip at v = 1 (the material is two-sided, so one surface is enough)."""
from __future__ import annotations

import math
from typing import Sequence

import numpy as np

from .color import C, Col, Color, lin
from .geo import DEG, Geo, _rot_matrix, box, catmull, cyl, join, lathe, loft, rrect, sheet, sphere, torus, tube

#: half width along the leaf (t, width) — normalised to 1
SHAPES: dict[str, list[tuple[float, float]]] = {
    'ovate': [(0, .05), (.08, .42), (.22, .82), (.4, 1), (.6, .88), (.8, .52), (.93, .2), (1, 0)],
    'fiddle': [(0, .12), (.06, .46), (.2, .72), (.36, .68), (.52, .84), (.72, 1), (.88, .82), (.97, .36), (1, .04)],
    'lance': [(0, .1), (.1, .55), (.3, .95), (.45, 1), (.7, .72), (.88, .34), (1, 0)],
    'heart': [(0, .5), (.05, .86), (.16, 1), (.34, .96), (.55, .74), (.76, .42), (.92, .14), (1, 0)],
    'paddle': [(0, .05), (.08, .5), (.2, .84), (.4, 1), (.65, .96), (.85, .7), (.96, .3), (1, .02)],
    'strap': [(0, .5), (.1, .8), (.4, 1), (.7, .86), (.9, .45), (1, 0)],
}


def leaf(length: float, width: float, shape='ovate', *, fold=14.0, droop=35.0, curl=0.0, wave=0.0, segs=8, half=2, seed=0) -> Geo:
    """One leaf blade. Starts at the origin, grows along +Z, its upper side faces +Y.

    fold   V-angle along the midrib (deg) · droop  bend of the blade down over its length (deg)
    curl   extra bend at the tip · wave  ripple of the margin (fraction of the width)"""
    pr = np.array(SHAPES[shape])
    t = np.linspace(0, 1, segs + 1)
    t = t + 0.06 * np.sin(t * math.pi * 2) * -1  # a little denser at both ends
    hwid = np.interp(t, pr[:, 0], pr[:, 1]) * width / 2
    hwid[0], hwid[-1] = max(hwid[0], width * 0.02), max(hwid[-1], width * 0.004)
    ang = np.cumsum(np.concatenate([[0], np.diff(t)]) * (droop + curl * 3 * t ** 2)) * DEG
    ds = np.diff(np.concatenate([[0], t])) * length
    z = np.cumsum(ds * np.cos(ang))
    y = np.cumsum(-ds * np.sin(ang))
    rng = np.random.default_rng(seed)
    ph = rng.uniform(0, 6.28, 2)
    f = fold * DEG
    P, U = [], []
    s = np.linspace(-1, 1, 2 * half + 1)
    for i in range(segs + 1):
        row = []
        for q in s:
            a = abs(q)
            x = q * hwid[i] * math.cos(f)
            lift = hwid[i] * (math.sin(f) * a - 0.10 * a * a)
            rip = wave * width * a ** 2 * math.sin(t[i] * 17 + ph[0 if q < 0 else 1])
            n = np.array([0, math.cos(ang[i]), math.sin(ang[i])])
            p = np.array([x, y[i], z[i]]) + n * (lift + rip)
            row.append(p)
            U.append((0.5 + 0.5 * q * hwid[i] / (width / 2), t[i]))
        P.append(row)
    P = np.array(P)
    n = 2 * half + 1
    F = []
    for i in range(segs):
        for j in range(n - 1):
            a, b, c, d = i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j
            F.append((a, d, c, b))
    g = Geo(P.reshape(-1, 3), F, soft=True, sharp=80)
    g.uv = np.array(U)[np.asarray(g.lv)]
    return g


def split_leaf(length: float, width: float, *, cuts=5, depth=0.62, fold=10.0, droop=30.0, seed=0) -> Geo:
    """Monstera-type leaf: heart outline with deep slits between the side veins, slightly fanned lobes."""
    rng = np.random.default_rng(seed)
    pr = np.array(SHAPES['heart'])
    f = fold * DEG

    def place(x, tt, lift=0.0):
        a = droop * DEG * tt * (0.4 + 0.6 * tt)
        r = a / 2
        L = length * tt
        return np.array([x * math.cos(f), -L * math.sin(r) + (abs(x) * math.sin(f) - 0.35 * x * x / width + lift) * math.cos(a), L * math.cos(r) + abs(x) * math.sin(f) * math.sin(a)])
    V, U, F = [], [], []

    def add(p, u, v):
        V.append(p)
        U.append((u, v))
        return len(V) - 1
    for side in (-1, 1):
        ts = np.linspace(0.0, 0.97, cuts + 2)
        for c in range(cuts + 1):
            a, b = ts[c], ts[c + 1]
            w = (b - a)
            rows = []
            for j, q in enumerate((0.0, 1 - depth, 0.72, 1.0)):
                # lobes sweep toward the tip and separate beyond the uncut middle
                gap = 0.0 if j < 2 else (0.13 + 0.08 * (j == 3)) * w
                fan = 0.14 * q * (0.35 + 0.9 * a)
                row = []
                for i, m in enumerate((0, 0.5, 1)):
                    tt = a + gap + (w - 2 * gap) * m
                    hw = np.interp(min(1, tt), pr[:, 0], pr[:, 1]) * width / 2
                    tip = 1.0 if j < 3 else (0.9, 1.03, 0.88)[i]
                    x = side * hw * q * tip
                    v = min(1.0, tt + fan * (0.5 if j == 1 else 1))
                    row.append(add(place(x, v, 0.012 * length * math.sin(c * 2.3 + j + side) * q + rng.uniform(-1, 1) * 0.006 * length * q), 0.5 + 0.5 * x / (width / 2), v))
                rows.append(row)
            for r0, r1 in zip(rows, rows[1:]):
                for i in range(2):
                    q = (r0[i], r1[i], r1[i + 1], r0[i + 1])
                    F.append(q if side < 0 else q[::-1])
    g = Geo(np.array(V), F, soft=True, sharp=80)
    g.uv = np.array(U)[np.asarray(g.lv)]
    g = g.weld(1e-5)
    fn, ar = g.face_normals()
    return g if (fn[:, 1] * ar).sum() > 0 else g.flip()


def place(g: Geo, at, yaw: float, pitch: float, roll=0.0) -> Geo:
    """Put a leaf at a node: `yaw` = compass direction it grows to, `pitch` = degrees above the horizon."""
    return g.rot(x=-pitch, y=yaw, z=roll).move(*at)


def stem(pts, r0: float, r1: float, seg=6, smooth=4) -> Geo:
    """Tapered stalk through control points."""
    return tube(pts, r0, seg, smooth=smooth, caps='flat', scale=lambda t: 1 + (r1 / r0 - 1) * t)


def trunk(pts, r0: float, r1: float, seg=9, rough=0.12, seed=0, smooth=6) -> Geo:
    """Woody trunk with knots and an uneven section."""
    g = tube(pts, r0, seg, smooth=smooth, caps='flat', scale=lambda t: (1 + (r1 / r0 - 1) * t) * (1 + 0.35 * math.exp(-t * 22)))
    return g.noise(r0 * rough, 1.4 / max(r0, 0.004) * 0.09, seed).shade(soft=True, sharp=80)


def soil(k, r: float, y: float, *, square=None, bark=10, seed=0) -> None:
    """Mounded potting mix with bark chips, top at about y. square = (w, d) for troughs."""
    rng = np.random.default_rng(seed + 5)
    n = 14
    pts = []
    for ring, rr in enumerate((1.0, 0.72, 0.4, 0.12)):
        row = []
        for i in range(n + 1):
            a = TAU_ * i / n
            if square:
                q = max(abs(math.cos(a)) , abs(math.sin(a)))
                x, z = math.cos(a) / q * square[0] / 2 * rr, math.sin(a) / q * square[1] / 2 * rr
            else:
                x, z = math.cos(a) * r * rr, math.sin(a) * r * rr
            j = (i % n) * 7 + ring * 13
            hh = (1 - rr) * 0.10 * min(r, 0.25) + 0.012 * math.sin(j * 1.7) * (1 if ring else 0.3)
            row.append((x, y - 0.01 + hh, z))
        pts.append(row)
    g = sheet(np.array(pts), soft=True)
    fn, ar = g.face_normals()
    if (fn[:, 1] * ar).sum() < 0:
        g = g.flip()
    k.add('soil', g, uv='box', cull=False)
    for i in range(bark):
        a, rr = rng.uniform(0, 6.28), math.sqrt(rng.uniform(0.05, 0.85))
        px, pz = (math.cos(a) * r * rr, math.sin(a) * r * rr) if not square else (rng.uniform(-0.45, 0.45) * square[0], rng.uniform(-0.45, 0.45) * square[1])
        s = rng.uniform(0.012, 0.028)
        k.add('cork', box(s, s * 0.35, s * 0.6, s * 0.08, 1), at=(px, y + 0.004 + 0.06 * (1 - rr) * min(r, 0.25), pz), rot=(rng.uniform(-25, 25), rng.uniform(0, 360), rng.uniform(-25, 25)), color=('#7a5238', '#5b3d2a', '#8d6a4c')[i % 3], crevice=0.5)


TAU_ = 2 * math.pi


def pot(k, r: float, h: float, style='ceramic', color: Col = C.white, seg=36) -> float:
    """Planter standing on y = 0 with outer radius r at the rim; returns the soil height.
    style: 'ceramic' (glazed, footed) | 'fluted' (cast concrete ribs) | 'basket' (woven) | 'cylinder' (matte fibre-clay)."""
    c = lin(color)
    t = max(0.008, r * 0.05)
    if style == 'basket':
        rows, n = max(8, round(h / 0.018)), 40
        P = []
        for j in range(rows + 1):
            f = j / rows
            R = r * (0.80 + 0.2 * math.sin(min(1.0, f * 1.15) * math.pi / 2)) * (1 - 0.06 * max(0, f - 0.85) / 0.15)
            P.append([((R + 0.0046 * math.cos(math.pi * (i + j))) * math.cos(-TAU_ * i / n), 0.006 + (h - 0.006) * f, (R + 0.0046 * math.cos(math.pi * (i + j))) * math.sin(-TAU_ * i / n)) for i in range(n + 1)])
        g = sheet(np.array(P), sharp=75, soft=True)
        fn, _ = g.face_normals()
        cen = np.array([g.v[f].mean(0) for f in np.split(np.asarray(g.lv), np.cumsum(g.lt)[:-1])])
        if (fn * cen)[:, [0, 2]].sum() < 0:
            g = g.flip()
        def strands(p, _n):  # hollows between the strands are dark, their crowns bleached
            rr = np.hypot(p[:, 0], p[:, 2])
            f = np.clip((p[:, 1] - p[:, 1].min()) / h, 0, 1)
            R = r * (0.80 + 0.2 * np.sin(np.minimum(1.0, f * 1.15) * math.pi / 2)) * (1 - 0.06 * np.maximum(0, f - 0.85) / 0.15)
            return np.clip(0.84 + (rr - R) / 0.0046 * 0.34, 0.45, 1.2)
        k.add('fabric', g, color=c, uv='box', cull=False, vcol=strands)
        for y, rr in ((h - 0.004, 0.0095), (0.012, 0.007)):
            R = r * (0.95 if y > 0.1 * h else 0.81)
            k.add('fabric', torus(R, rr, 32, 7), at=(0, y, 0), color=c.shade(0.72), cull=False)
        for s in (-1, 1):
            a = [(s * (r * 0.96), h * 0.86, -r * 0.24), (s * (r * 1.02), h * 0.98, -r * 0.2), (s * (r * 1.01), h + r * 0.16, 0), (s * (r * 1.02), h * 0.98, r * 0.2), (s * (r * 0.96), h * 0.86, r * 0.24)]
            k.add('fabric', tube(a, 0.0075, 6, smooth=4), color=c.shade(0.72), cull=False)
        k.add('plastic', cyl(r * 0.88, h * 0.4, seg=24, caps='none').flip(), at=(0, h * 0.76, 0), color='#1b1a18', cull=False)
        return h * 0.86
    if style == 'fluted':
        n = max(18, round(TAU_ * r / 0.03))
        seg_ = n * 4
        out = []
        for y, f, dep in ((0.0, 0.84, 0.0), (0.012, 0.86, 1.0), (h - 0.03, 0.985, 1.0), (h - 0.018, 1.0, 0.0), (h - 0.004, 1.0, 0.0), (h, 0.985, 0.0)):
            out.append([((r * f - dep * 0.006 * abs(math.sin(math.pi * i / 4))) * math.cos(TAU_ * i / seg_), y, -(r * f - dep * 0.006 * abs(math.sin(math.pi * i / 4))) * math.sin(TAU_ * i / seg_)) for i in range(seg_)])
        inn = [[((r - t * 1.4) * math.cos(TAU_ * i / seg_), y, -(r - t * 1.4) * math.sin(TAU_ * i / seg_)) for i in range(seg_)] for y in (h, h * 0.7)]
        g = loft(out + inn, caps=False, sharp=50)
        k.add('concrete', g, color=c.shade(1.7), uv='box', cull=False)
        return h * 0.88
    if style == 'cylinder':
        pr = [(0, 0), (r * 0.93, 0), (r * 0.955, 0.006), (r * 0.995, h - 0.006), (r * 0.99, h), (r - t, h), (r - t - 0.002, h - 0.006), (r - t - 0.002, h * 0.7)]
        k.add('concrete', lathe(pr, seg, sharp=40), color=c.shade(1.7), cull=False)
        return h * 0.9
    # glazed ceramic with a foot ring, a soft belly and a rolled lip
    pr = [(0, 0.004), (r * 0.62, 0.004), (r * 0.64, 0), (r * 0.68, 0), (r * 0.70, 0.008), (r * 0.79, h * 0.12), (r * 0.9, h * 0.38), (r * 0.965, h * 0.68), (r * 0.985, h * 0.9), (r, h * 0.965), (r * 0.995, h * 0.99), (r * 0.965, h), (r - t * 1.3, h * 0.99), (r - t * 1.5, h * 0.95), (r - t * 1.6, h * 0.7)]
    k.add('gloss', lathe(pr, seg, sharp=50), color=c, cull=False)
    return h * 0.9
