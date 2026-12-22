"""Things that fill furniture: cartons, totes, binders, books, paper. Shared by all kinds (files that start
with an underscore are helpers: changing one rebuilds every kind)."""
from __future__ import annotations

import math

import numpy as np

from kit import *


def carton(k: Kit, w, h, d, at=(0, 0, 0), yaw=0.0, *, label='label', tape=True, tone=1.0, slot='cardboard') -> None:
    """Closed shipping box standing on `at` (floor centre): sagging lid flaps, packing tape, a sticker."""
    with k.frame(at=at, rot=(0, yaw, 0)):
        c = grey(tone)
        gap = 0.0018
        b = 0.0035 if min(w, h, d) > 0.12 else 0.0015

        def bulge(p):
            fx = np.clip(1 - (2 * p[:, 0] / w) ** 2, 0, 1)
            fy = np.clip(1 - (2 * p[:, 1] / h) ** 2, 0, 1)
            fz = np.clip(1 - (2 * p[:, 2] / d) ** 2, 0, 1)
            p[:, 2] += np.where(np.abs(p[:, 2]) > d / 2 - 1e-4, np.sign(p[:, 2]) * b * 0.8 * fx * fy, 0)
            p[:, 0] += np.where(np.abs(p[:, 0]) > w / 2 - 1e-4, np.sign(p[:, 0]) * b * 0.8 * fy * fz, 0)
            return p
        body = box(w, h, d).drop('py ny').subdivide(1).deform(bulge)
        k.add(slot, body, at=(0, h / 2, 0), color=c, grain='x')
        # two lid flaps that never lie quite flat
        fd = d / 2 - gap / 2
        t = 0.003
        for s in (-1, 1):
            tilt = k.r(0.2, 1.6)
            with k.frame(at=(0, h - t / 2, s * d / 2), rot=(s * tilt, 0, 0)):
                k.add(slot, box(w - 0.001, t, fd).drop('ny'), at=(0, 0, -s * fd / 2), color=c.shade(1.02), grain='x', faces={'pz' if s < 0 else 'nz': 'corrugated'})
        k.add('plastic', plane(w - 0.006, gap * 3, axis='y'), at=(0, h - t - 0.004, 0), color='#1a140e', cull=False, crevice=0, uv='box')
        if tape:
            tw = min(0.05, d * 0.3)
            col = '#c9a26a' if k.r() < 0.75 else '#e9e4d6'
            x0 = w / 2 + 0.0012
            drop = min(0.055, h * 0.35)
            path = [(-x0, h - drop, 0), (-x0, h + 0.0008, 0), (x0, h + 0.0008, 0), (x0, h - drop, 0)]
            P = np.array([[(px, py, tw / 2 * s) for s in (-1, 1)] for px, py, _ in path])
            k.add('gloss' if col == '#c9a26a' else 'paper', sheet(P, sharp=30), color=lin(col).shade(k.r(0.9, 1.05)), cull=False, crevice=0.3)
        if label:
            lw = min(0.1, w * 0.42)
            k.decal(label, lw, lw * 0.62, at=(-w / 2 + lw * 0.5 + w * 0.1, h * 0.56, d / 2 + b * 0.8), rot=(0, 0, k.r(-2.5, 2.5)))


def tote(k: Kit, w, h, d, at=(0, 0, 0), yaw=0.0, col=C.teal, lid=True) -> None:
    """Stackable plastic container: draft angle, ribbed rim, grip, card holder, optional snap lid."""
    c = lin(col)
    with k.frame(at=at, rot=(0, yaw, 0)):
        dr = 0.94
        r = min(0.022, w * 0.12)
        H = h - (0.014 if lid else 0)
        rings = [[(x * f, y, -z * f) for x, z in rrect(w - 0.014, d - 0.014, r, 3)] for y, f in ((0.0, dr - 0.02), (0.004, dr), (H - 0.03, 1.0))]
        k.add('plastic', loft(rings, sharp=40), color=c, uv='box')
        for y, hh, o in ((H - 0.0275, 0.005, 0.0), (H - 0.006, 0.012, 0.0)):
            k.add('plastic', prism(rrect(w - o, d - o, r, 3), hh, 0.0012, 1).rot(x=90), at=(0, y, 0), color=c.shade(0.96), uv='box')
        n = max(3, int(w / 0.055))
        for i in range(n + 1):
            x = -w / 2 + 0.018 + (w - 0.036) * i / n
            for s in (-1, 1):
                k.add('plastic', box(0.0028, 0.018, 0.007).drop('nz' if s > 0 else 'pz'), at=(x, H - 0.018, s * (d / 2 - 0.004)), color=c.shade(0.92), crevice=0.5)
        k.add('plastic', prism(rrect(min(0.1, w * 0.4), 0.022, 0.0105, 4), 0.0006).drop('nz'), at=(0, H - 0.052, d / 2 * 0.985 - 0.0006), rot=(-1.6, 0, 0), color=c.shade(0.28), uv='box', cull=False)
        k.add('plastic', prism(rrect(0.086, 0.044, 0.003, 2), 0.0025, 0.0006, 1).drop('nz'), at=(0, h * 0.36, (d / 2 - 0.007) * 0.975), rot=(-2, 0, 0), color=c.shade(0.85), uv='box')
        k.decal('drawerTag', 0.076, 0.034, at=(0, h * 0.36, (d / 2 - 0.007) * 0.975 + 0.0014), rot=(-2, 0, 0))
        if lid:
            k.add('plastic', prism(rrect(w - 0.001, d - 0.001, r, 3), 0.013, 0.003, 2).rot(x=90), at=(0, h - 0.0075, 0), color=c.shade(1.12), uv='box')
            k.add('plastic', prism(rrect(w - 0.06, d - 0.06, r * 0.7, 3), 0.003, 0.0012, 1).rot(x=90).drop('ny'), at=(0, h - 0.0002, 0), color=c.shade(1.12), uv='box')
            for s in (-1, 1):
                k.add('plastic', box(0.012, 0.034, min(0.09, d * 0.3), 0.003, 1), at=(s * (w / 2 + 0.0005), h - 0.02, 0), color='#33383f')


#: cloth / board colours of the printed spines in src/art/decor/atlas.ts (sampled from the atlas)
BINDERS = ('#243d55', '#337d78', '#aa4633', '#3e4953')
BOOKS = ('#2d4760', '#933e30', '#b8b09e', '#3b6b5c', '#bf9238', '#242c38', '#755176', '#ae583b', '#547891', '#8a7f68', '#316064', '#a29d93', '#692e36', '#ba7052', '#48535e', '#5d743b')


def binder(k: Kit, w, h, d, at=(0, 0, 0), idx=0, lean=0.0, crevice=0.6) -> None:
    """Lever-arch file: board covers, printed spine with finger ring, paper inside."""
    tint = BINDERS[idx % 4]
    with k.frame(at=at, rot=(0, 0, lean)):
        b = 0.0024
        k.add('plastic', box(w, h, d, 0.0016, 1, only='y').drop('py ny'), at=(0, h / 2, 0), color=tint, crevice=crevice)  # the back shows in open shelving
        k.add('plastic', prism([(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)], 0.0008, holes=[[(-w / 2 + b, -d / 2 - 0.0 + b), (w / 2 - b, -d / 2 + b), (w / 2 - b, d / 2 - b), (-w / 2 + b, d / 2 - b)]]).rot(x=-90).drop('ny'), at=(0, h - 0.0005, 0), color=lin(tint).shade(0.8), crevice=0)
        fill = k.r(0.45, 0.9)
        k.add('paper', plane((w - 2 * b) * fill, d - 0.03, axis='y'), at=(-(w - 2 * b) * (1 - fill) / 2, h - 0.016, -0.008), color='#dedad0', cull=False, uv='box', crevice=0.6)
        k.add('plastic', plane(w - 2 * b, d - 2 * b, axis='y'), at=(0, h - 0.03, 0), color='#101113', cull=False, crevice=0, uv='box')
        k.decal(f'binder{idx % 4}', w - 0.001, h - 0.002, at=(0, h / 2, d / 2 + 0.0001))
        k.add('metal', torus(0.0105, 0.0014, 14, 5).rot(x=90), at=(0, h * 0.13, d / 2 + 0.0008), color='#c4c9ce', cull=False)
        k.add('plastic', disc(0.0098, 12, axis='z'), at=(0, h * 0.13, d / 2 + 0.0007), color='#0a0a0b', cull=False, crevice=0, uv='box')


def book_row(k: Kit, x0, x1, y, z, hmax, depth, *, lean_last=True) -> float:
    """Books of mixed sizes between x0 and x1 standing on y, spines near z (front). Returns the end x."""
    x = x0
    i = int(k.r(0, 16))
    while True:
        bw = k.r(0.018, 0.046)
        if x + bw > x1:
            break
        bh = min(hmax, k.r(0.19, 0.29))
        bd = min(depth, bh * k.r(0.68, 0.78))
        zf = z - k.r(0, 0.012)
        i = (i + 1 + int(k.r(0, 3))) % 16
        cov = BOOKS[i]
        with k.frame(at=(x + bw / 2, y, zf - bd / 2)):
            k.add('paper', box(bw - 0.0008, bh, bd).drop('ny nz pz py'), at=(0, bh / 2, 0), color=cov, crevice=0.4)
            k.add('paper', plane(bw - 0.004, bh - 0.004).rot(y=180), at=(0, bh / 2 - 0.001, -bd / 2 + 0.002), color='#d9d2bf', crevice=0.4, uv='box')  # fore-edge: open shelving shows it
            k.add('paper', plane(bw - 0.005, bd - 0.004, axis='y'), at=(0, bh - 0.004, -0.001), color='#e2dccb', cull=False, crevice=0, uv='box')
            for s in (-1, 1):
                k.add('paper', plane(0.0022, bd, axis='y'), at=(s * (bw / 2 - 0.0014), bh, 0), color=lin(cov).shade(0.9), cull=False, crevice=0, uv='box')
            k.decal(f'book{i}', bw - 0.0006, bh, at=(0, bh / 2, bd / 2))
        x += bw + 0.0004
    return x


def archive_box(k: Kit, w, h, d, at=(0, 0, 0), yaw=0.0, tone='#ece7db') -> None:
    """Lidded white board box with a die-cut hand hole."""
    c = lin(tone)
    with k.frame(at=at, rot=(0, yaw, 0)):
        k.add('cardboard', box(w - 0.008, h - 0.004, d - 0.008).drop('ny py'), at=(0, h / 2 - 0.002, 0), color=c.shade(1.25), grain='x')
        lh = min(0.05, h * 0.25)
        k.add('cardboard', box(w, lh, d, 0.0018, 1).drop('ny'), at=(0, h - lh / 2, 0), color=c.shade(1.32), grain='x')
        k.add('plastic', prism(rrect(min(0.085, w * 0.36), 0.026, 0.0125, 4), 0.0006).drop('nz'), at=(0, h - lh - 0.034, d / 2 - 0.0038), color='#15120e', uv='box', cull=False, crevice=0)
        k.decal('label', min(0.1, w * 0.45), min(0.062, w * 0.28), at=(0, h * 0.36, d / 2 - 0.0038))
