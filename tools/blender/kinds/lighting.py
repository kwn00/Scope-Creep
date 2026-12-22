"""Lamps. The lit parts use the unlit HDR `glow` slot; real light comes from the level's lights."""
from __future__ import annotations

import math

import numpy as np

from kit import *


def lit_shade(k: Kit, r0, r1, h, y, *, warm=(1.5, 1.14, 0.76), bulb=0.45, seg=40, rows=7, trim=C.brass, slot_trim='brass') -> None:
    """Fabric drum shade glowing from inside: hot band at the bulb, falling off to the rims, rolled hems,
    spider fitting, bulb and inner liner. r0 = bottom radius, r1 = top radius, y = bottom edge."""
    base = np.array(warm)

    def heat(p, _n):
        f = (p[:, 1] - p[:, 1].min()) / max(1e-6, np.ptp(p[:, 1]))
        g = 0.40 + 0.78 * np.exp(-((f - bulb) / 0.27) ** 2)
        a = np.arctan2(p[:, 2], p[:, 0])
        weave = 1 + 0.018 * np.sin(a * 53) + 0.012 * np.sin(a * 17 + 1.3)
        return (g * weave)[:, None] * np.array([1, 0.965, 0.90]) ** (1.6 * (1.05 - g))[:, None]
    ys = np.linspace(0, 1, rows + 1)
    outer = lathe([(r0 + (r1 - r0) * f, h * f) for f in ys], seg, sharp=80)
    k.add('glow', outer, at=(0, y, 0), color=tuple(base), vcol=heat, cull=False)
    inner = lathe([(r0 - 0.003 + (r1 - r0) * f, h * f) for f in ys[::2]], seg, sharp=80).flip()
    k.add('glow', inner, at=(0, y, 0), color=tuple(base * 1.55), vcol=heat, cull=False)
    for f, rr in ((0.0, r0), (1.0, r1)):
        k.add('fabric', torus(rr, 0.0032, seg, 6), at=(0, y + h * f, 0), color='#b9a98c', cull=False)
    # spider: ring and three spokes, below the top edge
    ys_ = y + h - 0.03
    rr = r1 + (r0 - r1) * 0.03 / h - 0.003
    k.add(slot_trim, torus(rr, 0.0022, 28, 5), at=(0, ys_, 0), cull=False)
    for i in range(3):
        a = TAU * i / 3
        k.add(slot_trim, rod((0.012 * math.cos(a), ys_, 0.012 * math.sin(a)), (rr * math.cos(a), ys_, rr * math.sin(a)), 0.002, 6), cull=False)
    k.add(slot_trim, cyl(0.013, 0.02, seg=16, bevel=0.003), at=(0, ys_, 0))
    # bulb in its socket
    by = y + h * bulb
    k.add('gloss', cyl(0.018, 0.045, 0.021, 16, bevel=0.003), at=(0, by - 0.055, 0), color='#1b1c1e')
    k.add('glow', lathe([(0.012, -0.032), (0.016, -0.022), (0.029, 0.004), (0.031, 0.016), (0.026, 0.034), (0.013, 0.044), (0, 0.047)], 16, sharp=80), at=(0, by, 0), color=(7.0, 5.4, 3.4), cull=False)
    k.add(slot_trim, cyl(0.004, max(0.01, ys_ - by - 0.04), seg=8, caps='none'), at=(0, (ys_ + by + 0.04) / 2, 0))


def cord(k: Kit, a, z_back, side=1, switch=True, col='#3b2f28') -> None:
    """Textile flex from the lamp foot along the floor to the back of the box, with a foot switch."""
    x, y, z = a
    pts = [(x, y, z), (x + side * 0.03, 0.006, z - 0.03), (x + side * 0.075, 0.0034, z - 0.05), (x + side * 0.055, 0.0034, (z + z_back) / 2 - 0.02), (x + side * 0.09, 0.0034, z_back)]
    k.add('fabric', tube(pts, 0.0031, 7, smooth=6), color=col)
    if switch:
        k.add('plastic', soft.pad(0.03, 0.016, 0.062, 0.0075, puff=0.001, res=0.03).shade(sharp=60), at=(x + side * 0.066, 0.009, (z + z_back) / 2 + 0.004), rot=(0, side * 12, 0), color='#1d1e20')
        k.add('plastic', cyl(0.0075, 0.004, seg=14, bevel=0.0012), at=(x + side * 0.066, 0.0185, (z + z_back) / 2 + 0.004), color='#3a3d42')


@kind('floorLamp', budget=7000)
def floor_lamp(k: Kit) -> None:
    """Even = slim brass stem on a weighted disc · odd = oak tripod. `color` tints the stem / hub paint."""
    w, h, d, v = k.w, k.h, k.d, k.v
    R = min(w, d) / 2
    sh = min(0.31, h * 0.19)
    paint = k.accent('#1f2124', '#26292d')
    with k.frame(at=(0, k.y0, 0)):
        if v % 2 == 0:
            top = h - 0.018
            r0, r1 = R - 0.004, R * 0.84
            lit_shade(k, r0, r1, sh, top - sh, bulb=0.46)
            rb = min(0.15, R * 0.68)
            k.add('paint', lathe([(0, 0.002), (rb - 0.012, 0.002), (rb - 0.012, 0), (rb - 0.004, 0), (rb, 0.004), (rb, 0.012), (rb - 0.003, 0.0165), (rb * 0.6, 0.0205), (0.03, 0.0225), (0.024, 0.026), (0.02, 0.034), (0.0125, 0.036)], 44, sharp=32), color=paint)
            y1 = top - sh + sh * 0.46 - 0.075
            k.add('brass', cyl(0.0095, y1 - 0.03, seg=18, caps='none'), at=(0, 0.03 + (y1 - 0.03) / 2, 0), grain='y')
            for y, rr, hh in ((0.045, 0.0135, 0.018), (0.03 + (y1 - 0.03) * 0.52, 0.0128, 0.026), (y1 - 0.01, 0.014, 0.022)):  # couplers
                k.add('brass', lathe([(0.0095, 0), (rr * 0.93, 0), (rr, 0.0015), (rr, hh - 0.0015), (rr * 0.93, hh), (0.0095, hh)], 18, sharp=30), at=(0, y - hh / 2, 0))
            # finial and pull chain
            k.add('brass', lathe([(0.004, 0), (0.004, 0.012), (0.009, 0.015), (0.0095, 0.02), (0.006, 0.027), (0, 0.029)], 14, sharp=60), at=(0, top - 0.024, 0))
            cx, cz = 0.045, 0.03
            y2 = top - sh - 0.085
            k.add('brass', rod((cx, y2, cz), (cx, top - sh * 0.62, cz), 0.0011, 5), cull=False)
            k.add('oak', lathe([(0, 0), (0.0055, 0.003), (0.0075, 0.012), (0.004, 0.026), (0, 0.028)], 12, sharp=80), at=(cx, y2 - 0.026, cz))
            cord(k, (0, 0.012, -rb + 0.004), -d / 2 + 0.004)
        else:
            top = h - 0.004
            r1 = R * 0.80
            r0 = R * 0.97
            sh *= 1.05
            lit_shade(k, r0, r1, sh, top - sh, bulb=0.48)
            hub = top - sh - 0.055
            spread = R - 0.022
            k.add('paint', lathe([(0, -0.03), (0.026, -0.03), (0.034, -0.022), (0.034, 0.012), (0.028, 0.02), (0.012, 0.022), (0.012, 0.055), (0.0, 0.055)], 24, sharp=32), at=(0, hub, 0), color=paint)
            k.add('brass', cyl(0.0085, 0.11, seg=16, caps='none'), at=(0, hub + 0.09, 0))
            foot = []
            for i in range(3):
                a = TAU * i / 3 + math.pi / 2
                ca, sa = math.cos(a), math.sin(a)
                A = np.array([ca * 0.022, hub - 0.012, sa * 0.022])
                B = np.array([ca * spread, 0.004, sa * spread])
                D = (B - A) / np.linalg.norm(B - A)
                g = lathe([(0, 0), (0.0095, 0), (0.0105, 0.003), (0.0148, np.linalg.norm(B - A) * 0.55), (0.0125, np.linalg.norm(B - A) - 0.004), (0.011, np.linalg.norm(B - A)), (0, np.linalg.norm(B - A))], 16, sharp=40, grain='along')
                k.add('oak', g.align(-D, B), grain=None)
                k.add('rubber', cyl(0.0095, 0.006, seg=12), at=tuple(B), color=C.rubber)
                k.add('brass', torus(0.0127, 0.0018, 16, 6).align(-D, tuple(A + D * 0.09)))
                foot.append(A + D * (np.linalg.norm(B - A) * 0.62))
            # brass stretcher ring that keeps the legs apart
            for i in range(3):
                k.add('brass', rod(foot[i], foot[(i + 1) % 3], 0.0032, 8))
            k.add('fabric', tube([(0, hub - 0.03, 0), (0.004, hub * 0.6, 0.002), (0.0, hub * 0.25, -0.02), (0.02, 0.01, -0.06), (0.05, 0.0034, -0.1), (0.03, 0.0034, -d / 2 + 0.004)], 0.0031, 7, smooth=7), color='#3b2f28')
