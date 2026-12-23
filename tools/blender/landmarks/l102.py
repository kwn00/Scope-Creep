"""SC-102 "Raising the Bar": the Bar itself and the things that raise it.

    1020  west upright: riveted lattice mast with a levelling-staff scale, a plaque for every past bar, winding gear at its foot
    1021  east upright: the same mast, and the counterweight that sinks while the bar rises
    1022  the Bar: striped steel crossbar with brass collars and this year's plaque (printed on both sides)
    1023  freight platform on four chains, hook block and trolley
    1024  career ladder, now with fewer rungs
    1025  wall rack with the bars of the next three years · in a box higher than 1.5 m: steel shelving with nothing but files
    1026  sliding warehouse door on an overhead rail
    1027  tap tower: five drafts, the last two of them final
    1028  humble pie under a glass dome, one slice gone · in a box higher than 1 m: opal globe on a long cord
    1029  chalkboard with the menu of the bar

Heights written on 1020 and 1021 are metres above the floor of the level: the scale is true when the model stands on y = 0.
"""
from __future__ import annotations

import math

import numpy as np

from kit import *
from kit.geo import DEG, Geo, arc_pts, bar, box, cyl, disc, join, lathe, loft, plane, prism, rod, rrect, sweep, tube
from kit import parts as hw
from kinds._lettering import lettering, width
from landmarks import landmark

IRON = '#3b4246'        # blackened structural steel
IRON_LT = '#525b60'
CAST = '#477562'        # machine green of cast parts
CAST_DK = '#345a4b'
VERM = '#c93a20'        # the colour of the bar, and of nothing else
CREAM = '#efe5cf'
INK = '#191c1e'
ROPE = '#6d6a62'

BAR_Y = 7.10            # axis of this year's bar
#: year, height. Even entries hang on the west mast, odd ones on the east mast.
PAST = ((1954, 2.20), (1958, 2.55), (1962, 2.90), (1966, 3.20), (1969, 3.55), (1973, 3.80), (1976, 4.15), (1979, 4.40), (1983, 4.75), (1987, 5.00),
        (1991, 5.30), (1994, 5.60), (1999, 5.85), (2003, 6.15), (2008, 6.35), (2011, 6.55), (2016, 6.80), (2020, 6.82))


def closed(g: Geo) -> Geo:
    """A closed form with its faces to the outside, whatever the winding it came with."""
    T, P = g.triangulate(), g.v[g.lv]
    a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
    return g.flip() if np.einsum('ij,ij->i', a, np.cross(b, c)).sum() < 0 else g


def extrude_y(outline, y0: float, y1: float, step=0.42) -> Geo:
    """Outline in x, z, pulled up from y0 to y1 with a ring every `step` metres (baked light is one value per vertex)."""
    n = max(1, round((y1 - y0) / step))
    return closed(loft([[(x, y0 + (y1 - y0) * i / n, z) for x, z in outline] for i in range(n + 1)]))._like(uv=None)


def extrude_x(outline, x0: float, x1: float, step=0.3) -> Geo:
    """The same along x; outline in y, z."""
    n = max(1, round((x1 - x0) / step))
    return closed(loft([[(x0 + (x1 - x0) * i / n, y, z) for y, z in outline] for i in range(n + 1)]))._like(uv=None)


def rivets(k: Kit, pts, r=0.011, color: Col = IRON_LT, seg=6, slot='paint', low=False) -> None:
    """Round heads on the XY plane of the frame, facing +Z. `low` = blunt cones, for places nobody gets close to."""
    h = r * 0.62
    one = lathe([(r, 0), (0, h)] if low else [(r, 0), (r * 0.86, h * 0.62), (0, h)], seg, sharp=80).rot(x=90)
    if len(pts):
        k.add(slot, join([one.move(x, y, 0) for x, y in pts]), color=color, uv='box', crevice=0.3, cull=False)


def rope(k: Kit, a, b, r=0.011, color: Col = ROPE) -> None:
    L = float(np.linalg.norm(np.subtract(b, a)))
    n = max(1, round(L / 0.5))
    p = [tuple(np.add(a, np.subtract(b, a) * i / n)) for i in range(n + 1)]
    k.add('metal', tube(p, r, 6, smooth=0, caps=None), color=color, uv='box', crevice=0)


def wheel(k: Kit, R: float, t: float, color: Col, spokes=5, rim=0.028, hub=0.035, teeth=0, slot='paint', groove=False) -> None:
    """Cast wheel, axis = z, centred: toothed or grooved rim, tapered spokes, hub with a brass bush."""
    if teeth:
        o = []
        for i in range(teeth):
            a = 360 / teeth
            for f, q in ((0.0, R - 0.012), (0.20, R), (0.48, R), (0.68, R - 0.012)):
                o.append((q * math.cos((i + f) * a * DEG), q * math.sin((i + f) * a * DEG)))
        inner = [((R - rim - 0.012) * math.cos(i * 12 * DEG), (R - rim - 0.012) * math.sin(i * 12 * DEG)) for i in range(30)]
        k.add(slot, prism(o, t, 0.0015, 1, holes=[inner]), color=color, uv='box')
    else:
        g = 0.010 if groove else 0.0
        pr = [(R - rim, -t / 2), (R - 0.003, -t / 2), (R, -t / 2 + 0.003), (R - g, 0), (R, t / 2 - 0.003), (R - 0.003, t / 2), (R - rim, t / 2), (R - rim, -t / 2)]
        k.add(slot, closed(lathe(pr, 30, sharp=40)).rot(x=90), color=color, uv='box')
    k.add(slot, cyl(hub, t * 1.5, seg=16, bevel=0.004, axis='z'), color=color)
    k.add('brass', cyl(hub * 0.5, t * 1.5 + 0.012, seg=12, bevel=0.002, axis='z'))
    for i in range(spokes):
        a = (i + 0.25) * 360 / spokes
        c, s = math.cos(a * DEG), math.sin(a * DEG)
        w0, w1, r0, r1 = 0.17 * R, 0.10 * R, hub * 0.8, R - rim * 0.8
        q = [(r0 * c - w0 / 2 * s, r0 * s + w0 / 2 * c), (r0 * c + w0 / 2 * s, r0 * s - w0 / 2 * c), (r1 * c + w1 / 2 * s, r1 * s - w1 / 2 * c), (r1 * c - w1 / 2 * s, r1 * s + w1 / 2 * c)]
        k.add(slot, prism(q, t * 0.45, 0.004, 1), color=color, uv='box')


def words(k: Kit, s: str, h: float, at=(0, 0, 0), rot=(0, 0, 0), color: Col = INK, *, slot='paint', weight=0.17, track=0.2, stencil=False,
          wide=1.0, align='center', fit: float | None = None, lift=0.0005) -> None:
    """Painted or engraved words on the XY plane of the current frame. `fit` = largest width in metres.

    Every letter has a twin of the opposite colour with its face to the plate, never seen: where two colours meet in one place the
    level-of-detail builder (src/render/lod.ts) keeps the vertices, and small type stays type instead of turning into crumbs."""
    if fit:
        h = min(h, h * fit / max(1e-6, width(s, h, weight, track, wide)))
    g = lettering(s, h, weight, track, 3 if h > 0.09 else 2, stencil, wide, align).move(z=lift)
    k.add(slot, g, at, rot, color, uv='box', cull=False, crevice=0)
    k.add(slot, g.flip(), at, rot, INK if sum(lin(color).rgb) > 0.5 else CREAM, uv='box', cull=False, crevice=0)


def plate(k: Kit, w: float, h: float, t=0.006, color: Col | None = None, slot='brass', r=0.006, screws=True, seg=2) -> None:
    """Name plate, back on the XY plane."""
    k.add(slot, box(w, h, t, r=min(r, t * 0.45), seg=seg).move(z=t / 2), color=color or '#ffffff')
    if screws:
        with k.frame(at=(0, 0, t)):
            m = min(0.014, h * 0.16)
            hw.bolts(k, [(x * (w / 2 - m), y * (h / 2 - m)) for x in (-1, 1) for y in (-1, 1)], r=min(0.0045, h * 0.05), color='#8c7a4e' if slot == 'brass' else '#9aa0a4')


# ───────────────────────────── the masts ─────────────────────────────

A = 0.20                # half width of the lattice mast


def mast(k: Kit, s: int, H: float) -> None:
    """Lattice column of four angles, axis at the origin of the frame, y from 0 to H. s = +1: the hall is on the +x side."""
    leg, t = 0.075, 0.010
    top = H - 0.02
    for sx in (-1, 1):
        for sz in (-1, 1):
            o = [(0, 0), (-leg, 0), (-leg, -t), (-t, -t), (-t, -leg), (0, -leg)]
            k.add('paint', extrude_y([(sx * (A + x), sz * (A + z)) for x, z in o], 0.20, top, 0.55), color=IRON)
    # lacing: single zigzag on every side, two rivets at each end
    y0, y1 = 0.72, top - 0.34
    n = round((y1 - y0) / 0.36)
    ys = [y0 + (y1 - y0) * i / n for i in range(n + 1)]
    m = A - leg / 2
    for i, (rot, ph) in enumerate(((0, 0), (90, 1), (180, 0), (270, 1))):
        with k.frame(rot=(0, rot, 0)):
            z = A + 0.0005
            for j in range(n):
                q = m if (j + ph) % 2 else -m
                k.add('paint', bar((-q, ys[j], z + 0.004), (q, ys[j + 1], z + 0.004), 0.045, 0.008, up=(0, 0, 1)), color=IRON, uv='box')
            with k.frame(at=(0, 0, z + 0.008)):
                pts = [((m if (j + ph) % 2 else -m) * -1, ys[j] + (0.012 if j else 0)) for j in range(n)] + [((m if (n - 1 + ph) % 2 else -m), ys[n])]
                rivets(k, [q for q in pts if q[1] < 2.6], r=0.013)
                rivets(k, [q for q in pts if q[1] >= 2.6], r=0.013, low=True)
            # batten plates: foot, head and every two metres
            for yb in (0.48, 2.12, 4.22, 6.32, top - 0.16):
                k.add('paint', box(2 * A + 0.004, 0.24, 0.010, r=0.002 if yb < 3 else 0.0, seg=1).move(0, yb, z + 0.013), color=IRON)
                with k.frame(at=(0, yb, z + 0.018)):
                    rivets(k, [(u * m, v) for u in (-1, 1) for v in (-0.085, 0, 0.085)], r=0.013, low=yb > 3)
    # shoe: bed plate, pedestal with ribs, anchor bolts
    k.add('paint', box(0.68, 0.045, 0.56, r=0.006).move(0, 0.0225, -0.0), color=CAST)
    k.add('paint', box(0.50, 0.17, 0.50, r=0.014).move(0, 0.13, 0), color=CAST)
    for sx in (-1, 1):
        for z in (-0.15, 0.15):
            k.add('paint', prism([(0.24, 0.045), (0.33, 0.045), (0.33, 0.07), (0.262, 0.20), (0.24, 0.20)], 0.022, 0.003, 1).scale(sx, 1, 1)._like() if sx > 0 else
                  prism([(-0.24, 0.045), (-0.24, 0.20), (-0.262, 0.20), (-0.33, 0.07), (-0.33, 0.045)], 0.022, 0.003, 1), at=(0, 0, z), color=CAST)
        for z in (-0.22, 0.0, 0.22):
            with k.frame(at=(sx * 0.292, 0.045, z), rot=(-90, 0, 0)):
                k.add('metal', cyl(0.026, 0.006, seg=12, axis='z').move(z=0.003), color='#8b9094')
                hw.screw(k, 0.020, 'hex', '#8b9094')
                k.add('metal', cyl(0.009, 0.02, seg=8, axis='z').move(z=0.024), color='#8b9094')
    # head plate, bolted under the truss
    k.add('paint', box(0.56, 0.02, 0.50, r=0.003, seg=1).move(0, H - 0.01, 0), color=IRON)


def staff(k: Kit, y0: float, y1: float) -> None:
    """Enamelled levelling staff: plates of half a metre, blocks of 5 cm, a figure every half metre. On the XY plane, x centred."""
    w, n = 0.20, round((y1 - y0) / 0.5)
    for i in range(n):
        a = y0 + i * 0.5
        k.add('gloss', box(w, 0.494, 0.006, r=0.002, seg=1).move(0, a + 0.25, 0.003), color=CREAM)
        with k.frame(at=(0, 0, 0.006)):
            rivets(k, [(-0.085, a + 0.03), (0.085, a + 0.03), (-0.085, a + 0.47), (0.085, a + 0.47)], r=0.006, color='#9aa0a4', slot='metal', low=a > 3)
            blocks = [box(0.046, 0.0498, 0.0008).move(-0.067, a + 0.025 + 0.1 * j, 0.0006) for j in range(5)] + \
                     [box(0.026, 0.0498, 0.0008).move(-0.031, a + 0.075 + 0.1 * j, 0.0006) for j in range(5)]
            k.add('paint', join(blocks), color=INK, uv='box', crevice=0, cull=False)
            whole = round(a * 10) % 10 == 0
            if whole:
                words(k, f'{a:.0f}', 0.150, at=(0.040, a + 0.095, 0.0002), color=VERM, weight=0.20)
            else:
                words(k, f'{a:.1f}'[1:], 0.085, at=(0.040, a + 0.062, 0.0002), color=INK, weight=0.19)


def year(k: Kit, s: int, y: int, h: float) -> None:
    """Brass plaque of a past bar, on two lugs at the inner side of the mast."""
    w, hh = 0.33, 0.185
    x = s * (A + 0.010 + w / 2)
    for dy in (-0.045, 0.045):
        k.add('paint', box(0.06, 0.02, 0.008).move(s * (A + 0.012), h + dy, A - 0.012), color=IRON_LT)
    with k.frame(at=(x, h, A - 0.008)):
        plate(k, w, hh, 0.007, screws=False, seg=1)
        with k.frame(at=(0, 0, 0.007)):
            rivets(k, [(u * (w / 2 - 0.010), v * (hh / 2 - 0.010)) for u in (-1, 1) for v in (-1, 1)], r=0.0055, color='#8c7a4e', slot='metal')
        k.add('brass', box(w - 0.03, hh - 0.03, 0.0015).move(z=0.0075), color='#b9a77f')
        for back in (False, True):
            with k.frame(at=(0, 0, 0.0083 if not back else -0.0005), rot=(0, 180 if back else 0, 0)):
                words(k, str(y), 0.082, at=(0, 0.022, 0), color=INK, weight=0.19, track=0.24)
                k.add('paint', box(w - 0.09, 0.003, 0.0006).move(0, -0.036, 0.0004), color=VERM, uv='box', crevice=0)
                if not back:
                    words(k, f'{h:.2f} M', 0.026, at=(0, -0.060, 0), color=INK, weight=0.15)


def carriage(k: Kit, s: int) -> None:
    """Sleeve on the mast at BAR_Y with a brass-lined saddle for the end of the bar."""
    a = A + 0.045
    with k.frame(at=(0, BAR_Y, 0)):
        for sz in (-1, 1):
            k.add('paint', box(2 * a, 0.50, 0.030, r=0.006).move(0, 0, sz * (a - 0.010)), color=CAST)
            with k.frame(at=(0, 0, sz * (a + 0.005)), rot=(0, 0 if sz > 0 else 180, 0)):
                rivets(k, [(u * (a - 0.035), v) for u in (-1, 1) for v in (-0.21, -0.07, 0.07, 0.21)], r=0.017, color=CAST, seg=8)
        for sx in (-1, 1):
            k.add('paint', box(0.030, 0.50, 2 * a - 0.04, r=0.006).move(sx * (a - 0.010), 0, 0), color=CAST)
        for v in (-0.255, 0.255):
            k.add('paint', box(2 * a + 0.03, 0.028, 2 * a + 0.03, r=0.006).move(0, v, 0), color=CAST_DK)
        # bracket and saddle; the bar runs along x and lies in it
        x0, x1 = a, 0.548
        web = [(x0, -0.24), (x1, -0.165), (x1, -0.125), (x0, -0.125)]
        for z in (-0.07, 0.07):
            q = [(s * x, y) for x, y in web]
            k.add('paint', closed(prism(q if s > 0 else q[::-1], 0.020, 0.003, 1)), at=(0, 0, z), color=CAST)
        r0, r1 = 0.1245, 0.150
        sad = [(r1 * math.sin(t * DEG), -r1 * math.cos(t * DEG)) for t in np.linspace(-84, 84, 11)] + [(r0 * math.sin(t * DEG), -r0 * math.cos(t * DEG)) for t in np.linspace(84, -84, 11)]
        xs = sorted((s * (x0 - 0.01), s * x1))
        k.add('paint', extrude_x([(y, z) for z, y in sad], *xs), color=CAST)
        lin = [((r0 + 0.001) * math.sin(t * DEG), -(r0 + 0.001) * math.cos(t * DEG)) for t in np.linspace(-84, 84, 11)] + [((r0 - 0.004) * math.sin(t * DEG), -(r0 - 0.004) * math.cos(t * DEG)) for t in np.linspace(84, -84, 11)]
        k.add('brass', extrude_x([(y, z) for z, y in lin], xs[0] - 0.004, xs[1] + 0.004))
        # keeper strap over the bar
        st = [((r0 + 0.008) * math.sin(t * DEG), (r0 + 0.008) * math.cos(t * DEG)) for t in np.linspace(-90, 90, 13)] + [((r0 - 0.004) * math.sin(t * DEG), (r0 - 0.004) * math.cos(t * DEG)) for t in np.linspace(90, -90, 13)]
        c = s * (x1 - 0.12)
        k.add('brass', extrude_x([(y, z) for z, y in st], c - 0.03, c + 0.03))
        for z in (-0.142, 0.142):
            k.add('brass', cyl(0.018, 0.03, seg=6, axis='y').move(c, 0.0, z))
        # pointer on the scale
        k.add('paint', prism([(-0.155, 0.0), (-0.125, 0.026), (-0.125, -0.026)][::-1], 0.012, 0.001, 1).move(0, -0.33, a + 0.004), color=VERM)
        k.add('paint', box(0.03, 0.12, 0.008).move(-0.14, -0.29, a), color=CAST_DK)


def sheave(k: Kit, x: float, y: float, z: float, r: float, H: float) -> None:
    """Head wheel between two cheeks, axis = z."""
    with k.frame(at=(x, y, z)):
        wheel(k, r, 0.034, CAST, spokes=5, rim=0.026, hub=0.03, groove=True)
        for sz in (-1, 1):
            o = [(-0.05, -0.05), (0.05, -0.05), (0.075, H - 0.02 - y), (-0.075, H - 0.02 - y)]
            k.add('paint', prism(o, 0.010, 0.002, 1).move(z=sz * 0.034), color=IRON)
            with k.frame(at=(0, 0, sz * 0.040), rot=(0, 0 if sz > 0 else 180, 0)):
                hw.screw(k, 0.020, 'hex', '#8b9094')


def upright(k: Kit, s: int, years) -> None:
    H = k.h
    k.gap = 0.09
    k.overflow = [0.11] * 6         # saddle of the bar, crank handle
    with k.frame(at=(-s * 0.10, k.y0, 0.31 - k.d / 2)):
        mast(k, s, H)
        with k.frame(at=(0, 0, A + 0.019)):
            staff(k, 2.0, 8.0)
        for y, h in years:
            year(k, s, y, h)
        carriage(k, s)


@landmark(1020, budget=25000)
def west(k: Kit) -> None:
    s, H = 1, k.h
    upright(k, s, PAST[0::2])
    # everything that moves lives in one plane in front of the mast
    zr = 0.235
    gx, gy = -0.13, 1.14
    rd = 0.115
    xr = gx - rd                                # the fall that goes down to the drum
    rs = 0.105
    with k.frame(at=(-s * 0.10, k.y0, 0.31 - k.d / 2)):
        with k.frame(at=(0, 0, 0)):
            sheave(k, xr + rs, 7.93, zr, rs, H)
            k.add('paint', box(0.36, 0.05, 0.11, r=0.003, seg=1).move(xr + rs, H - 0.045, 0.23), color=IRON)
        rope(k, (xr, gy, zr), (xr, 7.93, zr))
        rope(k, (xr + 2 * rs, BAR_Y + 0.33, zr), (xr + 2 * rs, 7.93, zr))
        # shackle on the carriage
        k.add('paint', box(0.05, 0.10, 0.05, r=0.006).move(xr + 2 * rs, BAR_Y + 0.29, zr - 0.02), color=CAST_DK)
        k.add('metal', tube([(xr + 2 * rs - 0.02, BAR_Y + 0.33, zr), (xr + 2 * rs - 0.026, BAR_Y + 0.37, zr), (xr + 2 * rs, BAR_Y + 0.40, zr), (xr + 2 * rs + 0.026, BAR_Y + 0.37, zr), (xr + 2 * rs + 0.02, BAR_Y + 0.33, zr)], 0.007, 7, smooth=4), color='#8b9094')
        # winding gear: cast standard with bosses, drum, wheel and pinion, crank
        std = [(-0.30, 0.20), (0.26, 0.20), (0.25, 0.34), (0.19, 0.70), (0.235, 1.22), (0.15, 1.33), (0.05, 1.30), (-0.03, 1.36), (-0.21, 1.36), (-0.265, 1.20), (-0.24, 0.70), (-0.29, 0.34)]
        hole = [(-0.15, 0.36), (0.13, 0.36), (0.09, 0.62), (-0.13, 0.62)]
        k.add('paint', prism(std, 0.034, 0.005, 2, holes=[hole]).move(z=A + 0.036), color=CAST)
        k.add('paint', box(0.60, 0.05, 0.24, r=0.006).move(-0.02, 0.215, A + 0.10), color=CAST)
        with k.frame(at=(gx, gy, 0)):
            k.add('paint', cyl(0.062, 0.05, seg=20, bevel=0.008, axis='z').move(z=A + 0.070), color=CAST)
            # drum with its coils and flanges
            k.add('paint', cyl(rd - 0.014, 0.115, seg=24, axis='z').move(z=zr + 0.008), color=IRON)
            k.add('metal', join([lathe([(rd - 0.014, -0.008), (rd, -0.004), (rd, 0.004), (rd - 0.014, 0.008)], 18, sharp=60).rot(x=90).move(z=zr - 0.035 + 0.018 * j) for j in range(6)]), color=ROPE, uv='box')
            for z in (zr - 0.052, zr + 0.068):
                k.add('paint', cyl(rd + 0.028, 0.012, seg=28, bevel=0.003, axis='z').move(z=z), color=CAST_DK)
            with k.frame(at=(0, 0, zr + 0.105)):
                wheel(k, 0.235, 0.040, CAST, spokes=6, rim=0.032, hub=0.045, teeth=46)
        R, rp = 0.235, 0.066
        ang = 24
        px, py = gx + (R + rp - 0.010) * math.cos(ang * DEG), gy + (R + rp - 0.010) * math.sin(ang * DEG)
        with k.frame(at=(px, py, 0)):
            k.add('paint', cyl(0.045, 0.05, seg=18, bevel=0.007, axis='z').move(z=A + 0.070), color=CAST)
            k.add('metal', cyl(0.018, 0.22, seg=12, axis='z').move(z=A + 0.14), color='#8b9094')
            with k.frame(at=(0, 0, zr + 0.105), rot=(0, 0, 7)):
                wheel(k, rp, 0.044, IRON_LT, spokes=0, rim=0.03, hub=0.036, teeth=13)
            # crank: forged arm, turned handle, painted the colour of the bar
            with k.frame(at=(0, 0, zr + 0.150), rot=(0, 0, -62)):
                L = 0.25
                k.add('paint', prism([(-0.030, -0.026), (L, -0.017), (L + 0.018, 0), (L, 0.017), (-0.030, 0.026), (-0.040, 0)], 0.018, 0.004, 1), color=VERM)
                k.add('metal', cyl(0.024, 0.032, seg=12, bevel=0.003, axis='z'), color='#8b9094')
                k.add('oak', lathe([(0, 0.010), (0.013, 0.010), (0.019, 0.04), (0.017, 0.10), (0.012, 0.125), (0, 0.128)], 14, grain='axis').rot(x=90).move(L, 0, 0), color='#c98f56')
        # pawl
        with k.frame(at=(gx + 0.03, gy + 0.285, zr + 0.105), rot=(0, 0, 205)):
            k.add('paint', prism([(-0.02, -0.016), (0.075, -0.010), (0.10, 0.006), (0.07, 0.012), (-0.02, 0.018)], 0.018, 0.003, 1), color=IRON_LT)
        k.add('metal', cyl(0.010, 0.12, seg=10, axis='z').move(gx + 0.03, gy + 0.285, zr + 0.06), color='#8b9094')
        with k.frame(at=(-0.012, 0.785, A + 0.0535)):
            plate(k, 0.31, 0.115, 0.004)
            with k.frame(at=(0, 0, 0.0045)):
                words(k, 'RAISE ONLY', 0.036, at=(0, 0.020, 0), color=INK, weight=0.19)
                words(k, 'LOWERING DISCONTINUED 1954', 0.0125, at=(0, -0.026, 0), color=INK, weight=0.15, fit=0.27)


@landmark(1021, budget=25000)
def east(k: Kit) -> None:
    s, H = -1, k.h
    upright(k, s, PAST[1::2])
    zr = 0.255
    rs = 0.13
    xw = 0.155                                  # the fall with the weight, on the wall side
    with k.frame(at=(-s * 0.10, k.y0, 0.31 - k.d / 2)):
        sheave(k, xw - rs, 7.93, zr, rs, H)
        k.add('paint', box(0.36, 0.05, 0.11, r=0.003, seg=1).move(xw - rs, H - 0.045, 0.23), color=IRON)
        rope(k, (xw, 1.16, zr), (xw, 7.93, zr))
        xb = xw - 2 * rs
        rope(k, (xb, BAR_Y + 0.33, zr), (xb, 7.93, zr))
        k.add('paint', box(0.05, 0.10, 0.05, r=0.006).move(xb, BAR_Y + 0.29, zr - 0.02), color=CAST_DK)
        # guide rail behind the weight
        for x in (xw - 0.20, xw + 0.15):
            k.add('paint', extrude_y([(x - 0.012, A + 0.012), (x + 0.012, A + 0.012), (x + 0.012, A + 0.040), (x - 0.012, A + 0.040)], 0.22, 1.90), color=IRON_LT)
        # the weight: one casting with a raised border and raised letters, hung from an eye bolt
        with k.frame(at=(xw - 0.025, 0.70, zr + 0.060)):
            w, h, d = 0.50, 0.70, 0.18
            k.add('paint', prism([(-w / 2 + 0.03, -h / 2), (w / 2 - 0.03, -h / 2), (w / 2, -h / 2 + 0.03), (w / 2, h / 2 - 0.10), (w / 2 - 0.10, h / 2), (-w / 2 + 0.10, h / 2), (-w / 2, h / 2 - 0.10), (-w / 2, -h / 2 + 0.03)], d, 0.010, 2), color=IRON)
            with k.frame(at=(0, 0, d / 2)):
                k.add('paint', prism(rrect(w - 0.05, 0.42, 0.02), 0.008, 0.002, 1, holes=[rrect(w - 0.08, 0.39, 0.012)]).move(0, -0.09, 0.002), color=IRON_LT)
                words(k, 'MORALE', 0.105, at=(0, 0.000, 0.0085), color=CREAM, weight=0.21, fit=w - 0.12)
                words(k, 'GOES DOWN AS', 0.027, at=(0, -0.112, 0.0085), color=CREAM, weight=0.17, fit=w - 0.12)
                words(k, 'THE BAR GOES UP', 0.027, at=(0, -0.158, 0.0085), color=CREAM, weight=0.17, fit=w - 0.12)
                words(k, '250 KG', 0.040, at=(0, 0.215, 0.0008), color=VERM, weight=0.19)
            with k.frame(at=(0.025, h / 2, -0.060)):
                k.add('metal', cyl(0.030, 0.02, seg=12, bevel=0.003).move(y=0.01), color='#8b9094')
                k.add('metal', torus(0.030, 0.008, 16, 8).rot(x=90).move(y=0.045), color='#8b9094')
                k.add('metal', cyl(0.018, 0.10, 0.012, seg=10).move(y=0.12), color='#8b9094')
        # stop buffer under it
        k.add('rubber', cyl(0.055, 0.07, 0.045, seg=16, bevel=0.01).move(xw - 0.02, 0.275, zr + 0.03))
        k.add('paint', box(0.40, 0.05, 0.24, r=0.006).move(xw - 0.05, 0.22, A + 0.10), color=CAST)


# ───────────────────────────── the Bar ─────────────────────────────

R_BAR = 0.120


def striped(k: Kit, x0: float, x1: float, n: int, r: float, seg=20, step=0.22, slot='gloss', collars=True) -> None:
    """Crossbar along x on the axis of the frame: n bands, the outer ones vermilion, a flanged brass joint between two bands."""
    c = [(r * math.cos(i * 360 / seg * DEG), r * math.sin(i * 360 / seg * DEG)) for i in range(seg)]
    for i in range(n):
        a, b = x0 + (x1 - x0) * i / n, x0 + (x1 - x0) * (i + 1) / n
        m = max(1, round((b - a) / step))
        g = closed(loft([[(a + (b - a) * j / m, y, z) for y, z in c] for j in range(m + 1)], caps=False, sharp=60))._like(uv=None)
        P, N = g.v, g.vertex_normals()
        if ((P[:, 1:] * N[:, 1:]).sum(1)).sum() < 0:
            g = g.flip()
        k.add(slot, g, color=VERM if i % 2 == 0 else CREAM, uv='box', cull=False)
        if i and collars:
            pr = [(r - 0.002, -0.052), (r + 0.010, -0.050), (r + 0.010, -0.018), (r + 0.026, -0.014), (r + 0.026, 0.014), (r + 0.010, 0.018), (r + 0.010, 0.050), (r - 0.002, 0.052)]
            k.add('brass', lathe(pr, 24, sharp=40).rot(z=-90).move(x=a))
            for q in range(6):
                t = (q * 60 + 30) * DEG
                k.add('metal', cyl(0.007, 0.042, seg=6, axis='x').move(a, (r + 0.018) * math.cos(t), (r + 0.018) * math.sin(t)), color='#6e6a5c')
    for e, x in ((-1, x0), (1, x1)):
        cap = lathe([(r + 0.008, -0.05), (r + 0.008, 0.004), (r * 0.8, 0.030), (r * 0.34, 0.042), (0, 0.044)], 24, sharp=40)
        k.add('brass', cap.rot(z=-90 * e).move(x=x))


@landmark(1022, budget=14000, hangs=True)
def crossbar(k: Kit) -> None:
    k.overflow = [0.06] * 6
    k.gap = 0.05
    yb = k.h / 2 - 0.15
    with k.frame(at=(0, yb, 0)):
        x = k.w / 2 - 0.045
        striped(k, -x, x, 11, R_BAR)
        # this year's plaque, hung from two brass clamps
        w, h = 2.9, 0.62
        yp = -0.15 - 0.17 - h / 2
        for sx in (-1, 1):
            X = sx * (w / 2 - 0.22)
            k.add('brass', closed(lathe([(R_BAR - 0.004, -0.03), (R_BAR + 0.014, -0.03), (R_BAR + 0.014, 0.03), (R_BAR - 0.004, 0.03), (R_BAR - 0.004, -0.03)], 24, sharp=40)).rot(z=-90).move(x=X))
            k.add('brass', box(0.05, 0.05, 0.06, r=0.004).move(X, -R_BAR - 0.028, 0))
            k.add('metal', rod((X, -R_BAR - 0.04, 0), (X, yp + h / 2, 0), 0.010, 8), color='#8b9094')
            k.add('brass', box(0.09, 0.05, 0.075, r=0.004).move(X, yp + h / 2, 0))
        k.add('gloss', box(w, h, 0.040, r=0.006), at=(0, yp, 0), color='#1f2528')
        k.add('brass', prism(rrect(w - 0.05, h - 0.05, 0.01), 0.046, 0.001, 1, holes=[rrect(w - 0.074, h - 0.074, 0.008)]), at=(0, yp, 0))
        # few words, each big enough to be read from the other end of the hall
        for back, a, ha, ya, b, hb, yb_ in ((False, 'THE BAR', 0.150, 0.168, '7.10 M', 0.265, -0.095), (True, 'CLEARED', 0.265, 0.095, 'RAISE PENDING', 0.110, -0.170)):
            with k.frame(at=(0, yp, 0), rot=(0, 180 if back else 0, 0)):
                with k.frame(at=(0, 0, 0.0215)):
                    words(k, a, ha, at=(0, ya, 0), color=CREAM, weight=0.20, track=0.28, wide=1.1)
                    words(k, b, hb, at=(0, yb_, 0), color=VERM if not back else '#d9b25c', weight=0.21, track=0.26, wide=1.12)


# ───────────────────────────── freight platform ─────────────────────────────

def chain(k: Kit, a, b, pitch=0.092, r=0.0085, color: Col = '#6f7478') -> None:
    a, b = np.asarray(a, float), np.asarray(b, float)
    L = float(np.linalg.norm(b - a))
    n = max(1, round(L / pitch))
    p = L / n
    hl, hw_ = p * 0.72, 0.027
    ring = [(hw_, -hl + hw_), (hw_, hl - hw_)] + [(hw_ * math.cos(t * DEG), hl - hw_ + hw_ * math.sin(t * DEG)) for t in (45, 90, 135)] + [(-hw_, hl - hw_), (-hw_, -hl + hw_)] + [(hw_ * math.cos(t * DEG), -hl + hw_ + hw_ * math.sin(t * DEG)) for t in (225, 270, 315)]
    link = tube([(x, y, 0) for x, y in ring], r, 5, smooth=0, closed=True)._like(uv=None)
    k.add('metal', join([link.rot(y=90 * (i % 2)).move(y=(i + 0.5) * p) for i in range(n)]).align(b - a, a), color=color, uv='box', crevice=0.3, cull=False)


@landmark(1023, budget=26000, hangs=True)
def freight(k: Kit) -> None:
    W, H, D = k.w, k.h, k.d
    k.gap = 0.1
    k.overflow = [0.03] * 6
    y0 = -H / 2
    # frame of channels, boards on it
    deck = y0 + 0.165
    for z in (-1, 1):
        k.add('paint', extrude_x([(y0 + 0.02 + y, z * (D / 2 - 0.03 - o)) for y, o in ((0, 0), (0.12, 0), (0.12, 0.05), (0.112, 0.05), (0.112, 0.008), (0.008, 0.008), (0.008, 0.05), (0, 0.05))], -W / 2 + 0.02, W / 2 - 0.02), color=IRON)
    for i, x in enumerate(np.linspace(-W / 2 + 0.055, W / 2 - 0.055, 5)):
        k.add('paint', box(0.05, 0.11, D - 0.08, r=0.003, seg=1).move(x, y0 + 0.078, 0), color=IRON)
    n = round(D / 0.19)
    bw = (D - 0.01) / n
    for i in range(n):
        q = 0.92 + 0.12 * k.r()
        L = W - k.r(0, 0.02)
        k.add('oak', box(L, 0.040, bw - 0.006, r=0.003, seg=1), at=(0, deck - 0.022, -D / 2 + bw * (i + 0.5) + 0.005), color=(0.50 * q, 0.40 * q, 0.31 * q), grain='x')
        for x in np.linspace(-W / 2 + 0.055, W / 2 - 0.055, 5):
            with k.frame(at=(x, deck - 0.002, -D / 2 + bw * (i + 0.5)), rot=(-90, 0, 0)):
                k.add('metal', cyl(0.008, 0.003, seg=6, axis='z'), color='#5d6266')
    # name boards on both long sides
    for back in (False, True):
        with k.frame(at=(0, y0 + 0.08, 0), rot=(0, 180 if back else 0, 0)):
            with k.frame(at=(0, 0, D / 2 - 0.028)):
                k.add('gloss', box(W - 0.35, 0.195, 0.010, r=0.003, seg=1).move(0, 0.012, 0.005), color=CREAM)
                hw.bolts(k, [(x, y) for x in (-(W - 0.35) / 2 + 0.03, (W - 0.35) / 2 - 0.03) for y in (-0.06, 0.084)], r=0.008)
                words(k, 'PROMOTED', 0.138, at=(0, 0.012, 0.0105), color=INK, weight=0.21, track=0.42, wide=1.15, fit=W - 0.6)
    # lifting eyes, slings, ring
    apex = np.array([0.0, H / 2 - 0.80, 0.0])
    for sx in (-1, 1):
        for sz in (-1, 1):
            p = np.array([sx * (W / 2 - 0.09), deck, sz * (D / 2 - 0.09)])
            k.add('paint', box(0.10, 0.012, 0.10, r=0.002, seg=1).move(*(p + (0, 0.004, 0))), color=IRON)
            k.add('metal', tube([(-0.026, 0, 0), (-0.03, 0.04, 0), (0, 0.075, 0), (0.03, 0.04, 0), (0.026, 0, 0)], 0.009, 7, smooth=4).rot(y=45 * sx * sz), at=tuple(p + (0, 0.008, 0)), color='#8b9094')
            chain(k, p + (0, 0.07, 0), apex + np.array([sx * 0.03, 0.0, sz * 0.02]))
    k.add('metal', torus(0.062, 0.014, 20, 8).rot(x=90), at=tuple(apex + (0, 0.02, 0)), color='#8b9094')
    # hook and block with two sheaves
    with k.frame(at=(0, H / 2 - 0.80 + 0.055, 0)):
        k.add('paint', tube([(-0.052, 0.045, 0), (-0.060, 0.0, 0), (-0.030, -0.045, 0), (0.022, -0.042, 0), (0.048, 0.004, 0), (0.030, 0.060, 0), (0.0, 0.095, 0), (0, 0.15, 0)], 0.020, 10, smooth=5, scale=lambda t: 0.55 + 0.45 * min(1.0, t * 2.2)), color=VERM)
        k.add('metal', cyl(0.034, 0.05, seg=12, bevel=0.004).move(y=0.165), color='#8b9094')
        with k.frame(at=(0, 0.30, 0)):
            for z in (-0.075, 0.075):
                k.add('paint', prism(ellipse(0.27, 0.34, 20), 0.016, 0.004, 1).move(z=z), color=VERM)
                with k.frame(at=(0, 0, z + math.copysign(0.008, z)), rot=(0, 0 if z > 0 else 180, 0)):
                    hw.screw(k, 0.026, 'hex', '#8b9094')
                    words(k, '1 T', 0.045, at=(0, -0.09, 0), color=CREAM, weight=0.2)
                    words(k, 'CAREER', 0.026, at=(0, 0.09, 0), color=CREAM, weight=0.18)
            for z in (-0.034, 0.034):
                with k.frame(at=(0, 0.02, z)):
                    wheel(k, 0.105, 0.032, IRON_LT, spokes=0, rim=0.09, hub=0.03, groove=True)
    # falls, trolley with four wheels on the lower flange of a beam
    ty = H / 2 - 0.10
    for x in (-0.097, 0.097):
        for z in (-0.034, 0.034):
            rope(k, (x, H / 2 - 0.42, z), (x, ty, z), r=0.007)
    for sx in (-1, 1):
        k.add('paint', prism([(-0.20, -0.06), (0.20, -0.06), (0.17, 0.10), (-0.17, 0.10)], 0.012, 0.002, 1).rot(y=90).move(sx * 0.115, ty, 0), color=CAST)
        for z in (-0.11, 0.11):
            k.add('metal', cyl(0.042, 0.026, seg=18, bevel=0.004, axis='x').move(sx * 0.096, ty + 0.055, z), color='#83888c')
    for z in (-0.13, 0.13):
        k.add('metal', cyl(0.012, 0.25, seg=8, axis='x').move(0, ty - 0.035, z), color='#8b9094')
    # endless hand chain
    k.add('metal', tube([(0.16, ty - 0.02, 0.05), (0.165, ty - 0.7, 0.05), (0.168, ty - 1.35, 0.055), (0.18, ty - 1.52, 0.07), (0.192, ty - 1.35, 0.085), (0.19, ty - 0.7, 0.09), (0.185, ty - 0.02, 0.09)], 0.006, 5, smooth=4), color='#6f7478')


# ───────────────────────────── career ladder ─────────────────────────────

RUNGS = ('INTERN', 'JUNIOR', None, 'ASSOCIATE', None, None, None, None, None, None, 'DIRECTOR', None, "FOUNDER'S SON")


@landmark(1024, budget=9000, hangs=True)
def career(k: Kit) -> None:
    """Oak ladder on the wall: rungs that were made redundant left their mortises behind."""
    W, H, D = k.w, k.h, k.d
    k.gap = 0.04
    oak = (0.72, 0.56, 0.40)
    z = 0.012
    for sx in (-1, 1):
        x = sx * (W / 2 - 0.045)
        k.add('oak', extrude_y([(x - 0.038, z - 0.022), (x + 0.038, z - 0.022), (x + 0.038, z + 0.022), (x - 0.038, z + 0.022)], -H / 2 + 0.01, H / 2 - 0.01), color=oak, grain='y')
        for yy in (-H / 2 + 0.03, H / 2 - 0.03):
            k.add('brass', box(0.082, 0.05, 0.050, r=0.003).move(x, yy, z))
        for yy in np.linspace(-H / 2 + 0.45, H / 2 - 0.45, 4):
            k.add('paint', box(0.030, 0.10, 0.06, r=0.002, seg=1).move(x, yy, -D / 2 + 0.030), color=IRON)
    m = len(RUNGS)
    p = (H - 0.36) / (m - 1)
    for i, name in enumerate(RUNGS):
        y = -H / 2 + 0.18 + i * p
        if name:
            k.add('oak', rod((-W / 2 + 0.05, y, z), (W / 2 - 0.05, y, z), 0.019, 12), color='#ffffff', grain='x')
            with k.frame(at=(0, y - 0.002, z + 0.020)):
                plate(k, W - 0.17, 0.10, 0.005)
                words(k, name, 0.048, at=(0, 0, 0.0055), color=INK, weight=0.19, fit=W - 0.24)
        else:
            for sx in (-1, 1):
                x = sx * (W / 2 - 0.083)
                k.add('rubber', cyl(0.019, 0.002, seg=12, axis='x').move(x - sx * 0.0012, y, z), color=INK, cull=False)
            if i in (4, 7):
                with k.frame(at=(-W / 2 + 0.045, y, z + 0.022), rot=(0, 0, -8 + i)):
                    k.add('fabric', box(0.026, 0.075, 0.001).move(0, -0.03, 0.001), color='#e9d27a')
                    k.add('metal', cyl(0.004, 0.004, seg=8, axis='z').move(z=0.003), color='#8b9094')


# ───────────────────────────── the next bars ─────────────────────────────

#: What the company keeps, and in which order. One line per shelf, from the top; one name per bay.
ARCHIVE = (('BARS 1954-79', 'BARS 1980-99', 'BARS 2000 UP'), ('REASONS A-L', 'REASONS M-Z', 'HINDSIGHT'), ('STAIRS', 'STAIRS', 'STAIRS, WHY NOT'),
           ('RAISES', 'RAISES, OF BARS', 'RAISES, OTHER'), ('FINAL', 'FINAL 2', 'FINAL FINAL'), ('LESSONS', 'LEARNED', 'ONCE MORE'), ('SCOPE', 'SCOPE, CONT.', 'SCOPE, CONT.'),
           ('MISC', 'MISC MISC', 'DO NOT FILE'))


def archive(k: Kit) -> None:
    """Steel shelving from floor to ceiling, packed with files in three quiet colours. Nothing in it can be taken for a prop."""
    W, H, D = k.w, k.h, k.d
    k.budget, k.gap = 25000, 0.05
    steel, dark = '#8d948a', '#2c312e'
    paper = '#e6dfcb'
    covers = ('#8b8f8a', '#b39f78', '#2f5145')            # grey, buff, bottle green
    zb, zf = -D / 2, D / 2
    bays, rows, foot, t = 3, len(ARCHIVE), 0.085, 0.020
    bw = W / bays
    pitch = (H - foot - t) / rows
    rng = np.random.default_rng(102)
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', box(W - 0.004, H - foot, 0.004).move(0, foot + (H - foot) / 2, zb + 0.004), color=dark)
        k.add('paint', box(W - 0.02, foot, 0.012).move(0, foot / 2, zf - 0.035), color=dark)
        for i in range(bays + 1):
            x = -W / 2 + 0.018 + (W - 0.036) * i / bays
            for z, d in ((zf - 0.018, 0.034), (zb + 0.022, 0.030)):
                k.add('paint', extrude_y([(x - 0.017, z - d / 2), (x + 0.017, z - d / 2), (x + 0.017, z + d / 2), (x - 0.017, z + d / 2)], 0.004, H - 0.002, 0.45), color=steel)
            slots = [plane(0.007, 0.022).move(x, foot + 0.05 + 0.10 * j, zf + 0.0) for j in range(int((H - foot - 0.1) / 0.10) + 1)]
            k.add('paint', join(slots), at=(0, 0, -0.0006), color='#23272a', uv='box', crevice=0, cull=False)
        for r in range(rows + 1):
            y = foot + pitch * r
            n = bays * 3
            for i in range(n):
                k.add('paint', box(W / n, t, D - 0.040).move(-W / 2 + W / n * (i + 0.5), y + t / 2, -0.002), color=steel)
            # folded front edge
            k.add('paint', extrude_x([(y - 0.012, zf - 0.030), (y - 0.012, zf - 0.024), (y + t, zf - 0.024), (y + t, zf - 0.030)], -W / 2 + 0.03, W / 2 - 0.03, 0.35), color=steel)
        for r in range(rows):
            y = foot + pitch * r + t + 0.0004
            for b in range(bays):
                x0, x1 = -W / 2 + bw * b + 0.040, -W / 2 + bw * (b + 1) - 0.040
                # the name of the shelf, in a holder on its edge
                with k.frame(at=((x0 + x1) / 2 - bw * 0.20, y - t / 2 - 0.004, zf - 0.0236)):
                    k.add('paint', box(0.300, 0.0335, 0.003).move(z=0.0015), color=paper)
                    words(k, ARCHIVE[rows - 1 - r][b], 0.0185, at=(0, 0, 0.0032), color=INK, weight=0.18, track=0.2, fit=0.27)
                # runs of one colour; now and then room to grow, or a file that leans
                x, c = x0, int((b * 2 + r) % 3)
                hole = (r * 5 + b * 3) % 7 in (1, 4)
                stop = x1 - (rng.uniform(0.10, 0.22) if hole else 0.0)
                while x < stop - 0.055:
                    run = int(rng.integers(4, 9))
                    thick = c == 1
                    w = 0.058 if thick else 0.072
                    h = min(pitch - t - 0.030, 0.272 if thick else 0.295)
                    if x + w * 2 > stop:
                        break
                    for _ in range(run):
                        if x + w > stop:
                            break
                        z1 = zf - 0.040 - rng.uniform(0, 0.007)
                        g = lin(covers[c]).shade(rng.uniform(0.90, 1.08))
                        with k.frame(at=(x + w / 2, y, z1)):
                            d = 0.235
                            k.add('paper', box(w - 0.0016, h, d, r=0.004, seg=1, only='y').drop('ny nz').move(0, h / 2, -d / 2), color=g, uv='box', crevice=0.5)
                            k.add('paper', plane(w - 0.018, d - 0.03).rot(x=-90).move(0, h + 0.0004, -d / 2), color='#b7ae98', uv='box', cull=False, crevice=0)
                            k.add('paper', plane(w - 0.020, h * 0.36).move(0, h * 0.66, 0.0006), color=paper, uv='box', cull=False, crevice=0)
                            for q, l in ((0.76, 0.62), (0.70, 0.44)):
                                k.add('paint', plane((w - 0.020) * l, 0.0045).move(0, h * q, 0.0011), color=INK, uv='box', cull=False, crevice=0)
                            if not thick:
                                k.add('metal', lathe([(0.0135, 0.0), (0.0095, 0.0014)], 9, sharp=40).rot(x=90).move(0, h * 0.20, 0.0), color='#9aa0a2', uv='box', cull=False, crevice=0)
                                k.add('paint', disc(0.0098, 9, axis='z').move(0, h * 0.20, 0.0009), color='#15181a', uv='box', cull=False, crevice=0)
                        x += w + 0.0006
                    c = (c + 1 + int(rng.integers(0, 2))) % 3
                    x += rng.uniform(0.004, 0.014)
                room = x1 - x
                if room > 0.115:
                    # the last one leans on the others
                    a, w, h = 11.0, 0.058, 0.272
                    with k.frame(at=(x + w + 0.0535 + 0.004, y + 0.0, zf - 0.044), rot=(0, 0, a)):
                        d = 0.235
                        k.add('paper', box(w, h - 0.012, d, r=0.004, seg=1, only='y').drop('nz').move(-w / 2, (h - 0.012) / 2, -d / 2), color=lin(covers[1]).shade(0.96), uv='box', crevice=0.5)
                        k.add('paper', plane(w - 0.020, h * 0.34).move(-w / 2, h * 0.64, 0.0006), color=paper, uv='box', cull=False, crevice=0)


@landmark(1025, budget=9000)
def next_bars(k: Kit) -> None:
    W, H, D = k.w, k.h, k.d
    if H > 1.5:
        return archive(k)
    k.gap = 0.03
    k.overflow = [0.02] * 6
    r = 0.034
    ys = [-H / 2 + 0.09 + i * (H - 0.17) / 2 for i in range(3)]
    for x in (-W / 2 + 0.34, W / 2 - 0.34):
        k.add('paint', box(0.05, H, 0.008, r=0.002, seg=1).move(x, 0, -D / 2 + 0.004), color=IRON)
        for y in ys:
            q = [(-D / 2 + 0.006, y - r - 0.012), (D / 2 - 0.012, y - r - 0.012), (D / 2 - 0.006, y - r + 0.014)]
            k.add('paint', sweep(rrect(0.045, 0.006, 0.0), [(0, b, a) for a, b in q], up=(1, 0, 0)).rot(z=0), at=(x, 0, 0), color=IRON)
        with k.frame(at=(x, 0, -D / 2 + 0.008)):
            rivets(k, [(0, y + 0.075) for y in ys[:2]] + [(0, H / 2 - 0.02), (0, -H / 2 + 0.02)], r=0.008)
    for i, (y, yr, note) in enumerate(zip(ys, (2027, 2028, 2029), ('ORDERED', 'ORDERED', 'SEE ROOF'))):
        dx = (0.06, -0.05, 0.02)[i]
        with k.frame(at=(dx, y, D / 2 - 0.045)):
            striped(k, -W / 2 + 0.10, W / 2 - 0.10, 9, r, seg=14, step=0.2, collars=False)
        with k.frame(at=(-W / 2 + 0.62 + i * 0.5, y - 0.052, D / 2 - 0.006), rot=(0, 0, (4, -5, 3)[i])):
            k.add('metal', rod((0, 0.02, -0.004), (0, 0.055, -0.03), 0.0015, 5), color='#8b9094')
            k.add('fabric', box(0.13, 0.066, 0.0014, r=0.0005, seg=1), color='#e8dcc0')
            words(k, str(yr), 0.030, at=(0, 0.010, 0.0008), color=INK, weight=0.19)
            words(k, note, 0.0105, at=(0, -0.020, 0.0008), color=VERM, weight=0.18)


# ───────────────────────────── warehouse door ─────────────────────────────

@landmark(1026, budget=16000)
def slider(k: Kit) -> None:
    """Closed fire door of vertical boards on an overhead rail. The leaf is 3 cm deep; only the rail above it stands out."""
    W, H, D = k.w, k.h, k.d
    k.gap = 0.12
    k.overflow = [0.02] * 6
    zb = -D / 2
    lw, lh = W - 0.36, H - 0.42
    green, dk = k.accent('#33594b'), IRON
    with k.frame(at=(0, k.y0, zb)):
        n = round(lw / 0.165)
        b = lw / n
        for i in range(n):
            q = 0.90 + 0.16 * k.r()
            x = -lw / 2 + b * (i + 0.5)
            o = [(x - b / 2 + 0.002, 0.0), (x + b / 2 - 0.002, 0.0), (x + b / 2 - 0.002, 0.018), (x + b / 2 - 0.006, 0.021), (x - b / 2 + 0.006, 0.021), (x - b / 2 + 0.002, 0.018)]
            k.add('paint', extrude_y(o, 0.03, 0.03 + lh, 0.45), color=green.shade(q))
        k.add('paint', box(lw - 0.02, lh, 0.004).move(0, 0.03 + lh / 2, 0.004), color=INK, cull=False)
        # iron straps with bolts
        ys = (0.26, 0.03 + lh * 0.52, lh - 0.20)
        for y in ys:
            k.add('paint', extrude_x([(y - 0.05, 0.020), (y - 0.05, 0.027), (y + 0.05, 0.027), (y + 0.05, 0.020)], -lw / 2 + 0.05, lw / 2 - 0.05), color=dk)
            with k.frame(at=(0, y, 0.027)):
                rivets(k, [(-lw / 2 + b * (i + 0.5), v) for i in range(1, n - 1) for v in ((0.024,) if i % 2 else (-0.024,))], r=0.013)
        for sx in (-1, 1):
            k.add('paint', extrude_y([(sx * lw / 2 - 0.05, 0.020), (sx * lw / 2 + 0.05, 0.020), (sx * lw / 2 + 0.05, 0.027), (sx * lw / 2 - 0.05, 0.027)] if sx < 0 else
                                     [(sx * lw / 2 - 0.05, 0.020), (sx * lw / 2 + 0.01, 0.020), (sx * lw / 2 + 0.01, 0.027), (sx * lw / 2 - 0.05, 0.027)], 0.03, 0.03 + lh), color=dk)
        # stencil
        zt = 0.0225
        words(k, 'GOODS IN', 0.24, at=(0, 0.03 + lh * 0.75, zt), color='#e7dcc2', weight=0.18, stencil=True, fit=lw - 0.5)
        k.add('paint', bar((-0.70, 0.03 + lh * 0.75 - 0.05, zt + 0.001), (0.12, 0.03 + lh * 0.75 + 0.05, zt + 0.001), 0.032, 0.0008, up=(0, 0, 1)), color=VERM, uv='box', cull=False)
        words(k, 'TALENT', 0.17, at=(-0.28, 0.03 + lh * 0.605, zt), rot=(0, 0, 3), color='#f3ead6', weight=0.17, track=0.16)
        words(k, 'THIS WAY UP', 0.10, at=(0, 0.03 + lh * 0.30, zt), color='#e7dcc2', weight=0.18, stencil=True)
        for x in (-0.62, 0.62):
            k.add('paint', prism([(x - 0.07, 0.62), (x + 0.07, 0.62), (x, 0.74)], 0.001, 0).move(z=zt), color='#e7dcc2', uv='box', cull=False)
            k.add('paint', box(0.05, 0.14, 0.001).move(x, 0.55, zt), color='#e7dcc2', uv='box', cull=False)
        # recessed pull, bolt
        with k.frame(at=(lw / 2 - 0.22, 1.15, 0.021)):
            k.add('metal', box(0.09, 0.24, 0.006, r=0.002).move(z=0.003), color='#7d8387')
            k.add('rubber', box(0.055, 0.19, 0.002).move(z=0.006), color=INK)
        # rail with hangers
        yr = lh + 0.20
        k.add('paint', extrude_x([(yr - 0.035, D - 0.055), (yr - 0.035, D - 0.040), (yr + 0.035, D - 0.040), (yr + 0.035, D - 0.055)], -W / 2 + 0.01, W / 2 - 0.01), color=dk)
        for x in np.linspace(-W / 2 + 0.16, W / 2 - 0.16, 5):
            k.add('metal', cyl(0.018, D - 0.05, seg=10, axis='z').move(x, yr, (D - 0.05) / 2), color='#7d8387')
            with k.frame(at=(x, yr, D - 0.040)):
                hw.screw(k, 0.020, 'hex', '#8b9094')
        for x in (-lw / 2 + 0.34, lw / 2 - 0.34):
            with k.frame(at=(x, yr + 0.085, D - 0.048)):
                wheel(k, 0.095, 0.030, CAST, spokes=5, rim=0.024, hub=0.028, groove=True)
            k.add('paint', prism([(x - 0.05, 0), (x + 0.05, 0), (x + 0.035, 0.42), (x - 0.035, 0.42)], 0.008, 0.002, 1).move(0, lh - 0.12, 0.026), color=dk)
            k.add('paint', box(0.07, 0.02, D - 0.05, r=0.002, seg=1).move(x, lh + 0.285, (D - 0.05) / 2 + 0.02), color=dk)
            k.add('paint', box(0.07, 0.14, 0.008, r=0.002, seg=1).move(x, lh + 0.25, D - 0.022), color=dk)
        for x in (-W / 2 + 0.03, W / 2 - 0.03):
            k.add('rubber', box(0.05, 0.10, 0.06, r=0.006).move(x, yr, D - 0.045), color=INK)


# ───────────────────────────── on the bar ─────────────────────────────

TAPS = (('DRAFT', '1'), ('DRAFT', '2'), ('DRAFT', '3'), ('FINAL', ''), ('FINAL', '2'))


@landmark(1027, budget=16000)
def taps(k: Kit) -> None:
    """Brass tap tower: a pipe on two columns, a drip tray, and a turned handle for every version of the document."""
    W, H, D = k.w, k.h, k.d
    k.gap = 0.12
    zt = -D / 2 + 0.085          # axis of the pipe
    yp = 0.300
    with k.frame(at=(0, k.y0, 0)):
        # columns with stepped feet
        for sx in (-1, 1):
            x = sx * (W / 2 - 0.20)
            pr = [(0.070, 0.0), (0.070, 0.010), (0.062, 0.016), (0.046, 0.020), (0.040, 0.034), (0.031, 0.044), (0.031, yp - 0.075), (0.039, yp - 0.066), (0.039, yp - 0.054), (0.031, yp - 0.046), (0.031, yp - 0.02), (0.0, yp - 0.02)]
            k.add('brass', closed(lathe(pr, 22, sharp=38)), at=(x, 0, zt), uv='box')
            with k.frame(at=(x, 0.0105, zt), rot=(-90, 0, 0)):
                hw.bolts(k, [(0.055 * math.cos(a * DEG), 0.055 * math.sin(a * DEG)) for a in (45, 135, 225, 315)], r=0.0045, color='#8c7a4e')
        # the pipe, with turned ends
        k.add('brass', cyl(0.041, W - 0.13, seg=24, bevel=0.003, axis='x'), at=(0, yp, zt), uv='box')
        for sx in (-1, 1):
            e = [(0.0, 0.0), (0.041, 0.0), (0.049, 0.004), (0.049, 0.016), (0.040, 0.021), (0.030, 0.026), (0.034, 0.036), (0.031, 0.050), (0.018, 0.060), (0.0, 0.063)]
            k.add('brass', closed(lathe(e, 22, sharp=38)).rot(z=-90 * sx), at=(sx * (W / 2 - 0.065), yp, zt), uv='box')
        # drip tray
        zf = zt + 0.150
        ht = 0.058                              # deep enough to carry the name on its front
        k.add('brass', box(W - 0.20, ht, 0.170, r=0.004), at=(0, ht / 2, zf))
        with k.frame(at=(0, ht / 2, zf + 0.085)):
            k.add('gloss', box(W - 0.23, ht - 0.014, 0.002, r=0.0008, seg=1).move(z=0.001), color='#15181a')
            words(k, 'DRAFTS ON TAP', 0.030, at=(0, 0, 0.0022), color=CREAM, weight=0.2, track=0.42, fit=W - 0.32)
        k.add('rubber', box(W - 0.24, 0.002, 0.135), at=(0, ht + 0.0005, zf), color='#15181a', cull=False)
        n = round((W - 0.26) / 0.017)
        for i in range(n):
            x = -(W - 0.26) / 2 + (W - 0.26) * (i + 0.5) / n
            k.add('metal', box(0.0055, 0.003, 0.133, r=0.0008, seg=1), at=(x, ht + 0.0025, zf), color='#aeb2b4')
        # taps
        m = len(TAPS)
        for i, (a, b) in enumerate(TAPS):
            x = (i - (m - 1) / 2) * (W - 0.30) / (m - 0.35)
            k.add('brass', cyl(0.021, 0.022, seg=16, bevel=0.003, axis='z'), at=(x, yp, zt + 0.046))
            path = fillet([(x, yp, zt + 0.05), (x, yp, zt + 0.125), (x, yp - 0.085, zt + 0.137)], 0.022, 5)
            k.add('chrome', tube(path, 0.0115, 12, smooth=0), color='#d9dde1')
            k.add('chrome', cyl(0.0135, 0.018, seg=14, bevel=0.002), at=(x, yp - 0.078, zt + 0.1365), rot=(-8, 0, 0), color='#d9dde1')
            k.add('chrome', cyl(0.0155, 0.040, seg=14, bevel=0.003), at=(x, yp + 0.020, zt + 0.094), color='#d9dde1')
            lean = (0, -2, 1.5, 0, 7)[i]
            with k.frame(at=(x, yp + 0.036, zt + 0.094), rot=(-7 + 2 * (i % 2), 0, lean)):
                k.add('brass', closed(lathe([(0.006, 0), (0.006, 0.012), (0.013, 0.016), (0.016, 0.024), (0.013, 0.030), (0.0, 0.030)], 14, sharp=38)), uv='box')
                h = H - yp - 0.085
                o = [(-0.013, 0.0), (0.013, 0.0), (0.021, 0.030), (0.037, 0.075), (0.039, h - 0.040)]
                o += [(0.039 * math.cos(q * DEG), h - 0.040 + 0.034 * math.sin(q * DEG)) for q in range(15, 180, 15)] + [(-0.039, h - 0.040), (-0.037, 0.075), (-0.021, 0.030)]
                k.add('gloss', prism(o, 0.024, 0.005, 2), at=(0, 0.028, 0), color=('#2f5548', '#2f5548', '#2f5548', '#efe5cf', '#efe5cf')[i], uv='box')
                if i == 4:                       # the final final one wears the red of the bar
                    q = [(0.0397 * math.cos(t * DEG), h - 0.036 + 0.0315 * math.sin(t * DEG)) for t in range(0, 181, 15)]
                    k.add('gloss', prism(q, 0.0252, 0.004, 2), at=(0, 0.028, 0), color=VERM, uv='box')
                dark = i >= 3
                ink = INK if dark else CREAM
                with k.frame(at=(0, 0.028, 0.0122)):
                    words(k, a, 0.0165, at=(0, h - 0.058 if b else h - 0.075, 0.0002), color=ink, weight=0.2, track=0.12, fit=0.062)
                    if b:
                        words(k, b, 0.044, at=(0, h - 0.101, 0.0002), color=ink, weight=0.2)


def globe(k: Kit) -> None:
    """Opal globe hanging from the top of its box. The lamp sits low in it: hot below the middle, dim and warm under the gallery,
    and a skin of dark clear glass that thickens to the outline, so that it stays a ball even right in front of the eye."""
    W, H = min(k.w, k.d), k.h
    k.gap = 0.4
    top, r = H / 2, W / 2 - 0.004
    yc = -H / 2 + r + 0.004
    rf = max(0.032, r * 0.28)
    yf = math.sqrt(r * r - rf * rf)
    ring = [(r * math.cos(a), r * math.sin(a)) for a in np.linspace(-math.pi / 2 + 0.002, math.asin(yf / r), 23)]

    def lit(p, _n):
        y = p[:, 1]                             # template space: 0 at the bottom, 1 at the gallery
        t = (y - y.min()) / max(1e-6, np.ptp(y))
        g = 0.42 + 0.80 * np.exp(-((t - 0.30) / 0.27) ** 2)
        return np.stack([g, g ** 1.08, g ** 1.24], 1)

    k.add('glow', lathe(ring, 44, sharp=80), at=(0, yc, 0), color=(1.20, 1.03, 0.80), vcol=lit, cull=False)
    k.add('clear', lathe([(x * 1.013 + 0.0006, y * 1.013) for x, y in ring], 44, sharp=80), at=(0, yc, 0), color=(0.060, 0.046, 0.032), cull=False, crevice=0)
    # gallery with three thumb screws, stem
    k.add('brass', lathe([(rf + 0.004, yf - 0.014), (rf + 0.008, yf - 0.010), (rf + 0.008, yf + 0.012), (rf + 0.004, yf + 0.017), (rf * 0.80, yf + 0.026), (rf * 0.45, yf + 0.038), (0.015, yf + 0.044), (0.012, yf + 0.074), (0.0, yf + 0.074)], 32, sharp=26), at=(0, yc, 0))
    for i in range(3):
        a = (120 * i + 25) * DEG
        with k.frame(at=(math.sin(a) * (rf + 0.008), yc + yf + 0.001, math.cos(a) * (rf + 0.008)), rot=(0, 120 * i + 25, 0)):
            k.add('brass', cyl(0.0055, 0.014, seg=12, bevel=0.001, bseg=1, axis='z'), at=(0, 0, 0.007))
    ys = yc + yf + 0.070
    k.add('paint', cyl(0.016, 0.034, seg=16, bevel=0.003, bseg=1), at=(0, ys + 0.010, 0), color='#1b1e20')
    n = max(4, round((top - ys) / 0.4))
    k.add('fabric', tube([(0, ys + (top - 0.02 - ys) * i / n, 0) for i in range(n + 1)], 0.0052, 6, smooth=0, caps=None), color='#1b1e20', cull=False, crevice=0)
    k.add('brass', lathe([(0, -0.036), (0.014, -0.036), (0.050, -0.030), (0.064, -0.018), (0.066, 0), (0, -0.0006)], 28, sharp=28), at=(0, top, 0))


@landmark(1028, budget=9000, hangs=True)
def pie(k: Kit) -> None:
    """Humble pie on a stand, under glass. Somebody had to eat a slice of it. (A tall box: a globe lamp, see above.)"""
    W, H, D = k.w, k.h, k.d
    if H > 1.0:
        return globe(k)
    k.gap = 0.05
    R = W / 2 - 0.006
    with k.frame(at=(0, k.y0, 0)):
        foot = [(R * 0.52, 0.0), (R * 0.52, 0.006), (R * 0.40, 0.014), (R * 0.16, 0.026), (R * 0.12, 0.046), (R * 0.20, 0.062), (R * 0.90, 0.070), (R, 0.076), (R, 0.083), (R * 0.95, 0.085), (0.0, 0.080)]
        k.add('gloss', closed(lathe(foot, 36, sharp=50)), color='#e9e2d0', uv='box')
        r, y0, h = R * 0.74, 0.083, 0.046
        a0, a1 = -52, 262                       # the missing slice looks at the guest
        arc = [(q * DEG) for q in np.linspace(a0, a1, 30)]
        base = [(0.0, 0.0)] + [(r * 0.93 * math.cos(q), r * 0.93 * math.sin(q)) for q in arc]
        # filling, crust below and above, crimped edge
        k.add('gloss', closed(prism(base, h * 0.62, 0.0, 1).rot(x=-90)), at=(0, y0 + h * 0.42, 0), color='#5d2430', uv='box', cull=False)
        k.add('felt', closed(prism(base, h * 0.16, 0.0015, 1).rot(x=-90)), at=(0, y0 + h * 0.08, 0), color='#c08a4a', uv='box', cull=False)
        k.add('felt', closed(prism(base, h * 0.17, 0.003, 1).rot(x=-90)), at=(0, y0 + h * 0.80, 0), color='#cf9a55', uv='box', cull=False)
        n = 64
        rim = []
        for i in range(n + 1):
            q = (a0 + (a1 - a0) * i / n) * DEG
            w = r * (0.955 + 0.018 * math.cos(i * math.pi))
            rim.append((w * math.cos(q), y0 + h * (0.84 + 0.07 * math.cos(i * math.pi)), -w * math.sin(q)))
        k.add('felt', tube(rim, 0.0095, 7, smooth=0), color='#b87a3c', uv='box')
        for i in range(5):                       # vents
            q = (a0 + (a1 - a0) * (i + 0.5) / 5) * DEG
            k.add('rubber', box(r * 0.30, 0.0012, 0.006).rot(y=math.degrees(q)).move(r * 0.50 * math.cos(q), y0 + h * 0.888, -r * 0.50 * math.sin(q)), color='#5a2a22', cull=False)
        # dome with a brass knob
        yt = H - 0.040
        dome = [(R * 0.90, 0.086), (R * 0.905, yt * 0.52)] + [(R * 0.905 * math.cos(q * DEG), yt * 0.52 + (yt - yt * 0.52) * math.sin(q * DEG)) for q in range(12, 90, 13)] + [(0.0, yt)]
        k.add('clear', lathe(dome, 34), color=(0.030, 0.034, 0.034), uv='box', cull=False, crevice=0)
        k.add('brass', closed(lathe([(0.0, 0.0), (0.012, 0.0), (0.009, 0.008), (0.017, 0.020), (0.015, 0.031), (0.0, 0.037)], 16, sharp=50)), at=(0, yt, 0), uv='box')
        # price card against the foot
        with k.frame(at=(0, 0.034, R - 0.018), rot=(-16, 0, 0)):
            k.add('paint', box(0.150, 0.066, 0.003, r=0.001, seg=1), color=CREAM)
            words(k, 'HUMBLE PIE', 0.0175, at=(0, 0.010, 0.0016), color=INK, weight=0.2, fit=0.134)
            words(k, 'SERVED DAILY', 0.0095, at=(0, -0.018, 0.0016), color='#7a4a2c', weight=0.18, fit=0.134)


MENU = (('HUMBLE PIE', '4.0'), ('LOW-HANGING FRUIT', '2.5'), ('HALF-BAKED IDEAS', 'FREE'), ('SOUR GRAPES', '1.2'), ('A SECOND HELPING OF SCOPE', '9.9'))


@landmark(1029, budget=22000, hangs=True)
def menu(k: Kit) -> None:
    """Chalkboard in an oak frame, two ends of chalk on the ledge."""
    W, H, D = k.w, k.h, k.d
    k.gap = 0.02
    b = 0.052
    chalk, ochre = '#e6e2d6', '#d9b25c'
    k.add('paint', box(W - 0.02, H - 0.02, D * 0.45), at=(0, 0, -D * 0.27), color='#20282a')
    for sx in (-1, 1):
        k.add('oak', box(b, H, D, r=0.004), at=(sx * (W - b) / 2, 0, 0), color=(0.62, 0.47, 0.33), grain='y')
    for sy in (-1, 1):
        k.add('oak', box(W - 2 * b, b, D, r=0.004), at=(0, sy * (H - b) / 2, 0), color=(0.62, 0.47, 0.33), grain='x')
    k.add('oak', box(W - 2 * b - 0.02, 0.014, 0.030, r=0.002), at=(0, -H / 2 + b + 0.007, D / 2 - 0.013), color=(0.55, 0.41, 0.28), grain='x')
    k.add('paint', cyl(0.0055, 0.062, seg=10, bevel=0.001, axis='x'), at=(0.12, -H / 2 + b + 0.020, D / 2 - 0.010), color='#efece2')
    k.add('paint', cyl(0.0055, 0.034, seg=10, bevel=0.001, axis='x'), at=(0.18, -H / 2 + b + 0.020, D / 2 - 0.006), rot=(0, 18, 0), color=ochre)
    with k.frame(at=(0, 0, -D * 0.27 + D * 0.225)):
        iw = W - 2 * b - 0.10
        y = H / 2 - b - 0.135
        words(k, 'THE BAR', 0.105, at=(0, y, 0), color=chalk, weight=0.17, fit=iw)
        words(k, "TODAY'S SPECIALS", 0.030, at=(0, y - 0.092, 0), color=ochre, weight=0.16, track=0.32, fit=iw)
        y -= 0.150
        k.add('paint', box(iw, 0.005, 0.0008), at=(0, y, 0.0006), color=chalk, cull=False)
        step = (y - (-H / 2 + b + 0.150)) / len(MENU)
        for i, (dish, price) in enumerate(MENU):
            yy = y - step * (i + 0.55)
            words(k, dish, 0.034, at=(-iw / 2, yy, 0), color=chalk, weight=0.16, align='left', fit=iw * 0.76)
            words(k, price, 0.034, at=(iw / 2, yy, 0), color=ochre, weight=0.17, align='right')
        yy = -H / 2 + b + 0.080
        words(k, 'PORTIONS RAISED ANNUALLY', 0.024, at=(0, yy, 0), color=chalk, weight=0.15, fit=iw)
