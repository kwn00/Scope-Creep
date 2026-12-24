"""SC-104, sub-basement: the waterworks under the tower.

    1040  sluice gate No. 2: riveted leaf between guide columns · 1048 its works: box girder, spur gear, hand wheel of 2.4 m, bridge
    1041  the boiler: a round riveted front of nearly 5 m with three fires, brass dials and a name plate · 1049 its drum · 1047 what
          stands on top (same box each time: one template may have 25 000 triangles)
    1042  riveted steel frame for a glass wall over the canal (any size)
    1043  the floor that was descoped: numbered slabs in a rack against the wall · narrower than 2 m: the stores rack
    1044  door of the Facilities department: porthole, hand wheel, one padlock too many · wider than 2 m: front of the goods lift ·
          lower than 1 m: canvas hose on its hook · flat: enamel labels for the marble switchboard (breakerPanel 2, 1.3 x 1.7 m)
    1045  evacuation plan B: a clinker-built rowing boat · lower than half a metre: the black water of the canal (any size) or,
          depth below 40 cm, a floating boom
    1046  caged lamp on a swan neck: big, a sodium lamp for the canal; narrower than half a metre, warm white, over notices ·
          higher than 1.2 m: enamel work lamp on a rod from the ceiling

A level has ten numbers, so pieces that never share a size share one.
"""
from __future__ import annotations

import math

import numpy as np

from kinds.machines import (
    AMBER, BARE, BRASS_OLD, IVORY, INK, SAFETY_R, SAFETY_Y, bolt_geo, bolt_row, button, chain, dense, fire, flange, flat, gate_valve, gauge,
    grime, handwheel, lagged, lamp, lines as _lines, padlock, pipe, plate, rivets, solid, streak, tag, text as _text,
)
from kinds._stuff import carton
from kinds._lettering import lettering
from kit import *
from landmarks import landmark

GATE = '#40605a'       # the green of old pumping stations
WHEEL = '#d8492f'
IRON = '#2a2e31'
CREAM = '#e9dfc4'
RUST = '#46301f'
FLOOD = '#3f9a5c'


# Large models are stored in coarser steps than small ones: print needs 2 mm of air or it breaks up from close by.
def text(k: Kit, s: str, h: float, *a, **kw) -> None:
    _text(k, s, h, *a, **{'lift': 0.002, **kw})


def lines(k: Kit, rows, size: float, at=(0, 0, 0), *a, **kw) -> None:
    _lines(k, rows, size, (at[0], at[1], at[2] + 0.0015), *a, **kw)


# ───────────────────────────── steelwork ─────────────────────────────

def i_section(h: float, w: float, tf: float, tw: float) -> list[tuple[float, float]]:
    """Outline of a rolled or riveted I, flanges level: h along y, w along x."""
    x, y, a = w / 2, h / 2, tw / 2
    return [(-x, -y), (x, -y), (x, -y + tf), (a, -y + tf), (a, y - tf), (x, y - tf), (x, y), (-x, y), (-x, y - tf), (-a, y - tf), (-a, -y + tf), (-x, -y + tf)]


def girder(k: Kit, L: float, h: float, w: float, color: Col, axis='x', tf=0.018, tw=0.014, step=0.5, vcol=None, slot='paint') -> None:
    """I-beam of length L centred on the origin of the frame, running along x or y (web faces +Z)."""
    g = prism(i_section(h, w, tf, tw), L)           # along z, web in the YZ plane
    g = dense(g, step, 'z')._like(uv=None)
    g = g.rot(y=90) if axis == 'x' else g.rot(z=90).rot(x=90)
    k.add(slot, g, color=color, uv='box', vcol=vcol)


def rivet_line(k: Kit, a, b, pitch: float, r: float, color: Col, normal=(0, 0, 1)) -> None:
    a, b = np.asarray(a, float), np.asarray(b, float)
    n = max(1, round(float(np.linalg.norm(b - a)) / pitch))
    rivets(k, [(tuple(a + (b - a) * (i + 0.5) / n), normal) for i in range(n)], r, color, seg=5)


def riveted_plate(k: Kit, w: float, h: float, t: float, color: Col, at=(0, 0, 0), pitch=0.11, r=0.013, inset=0.045, vcol=None, step=0.45, sides='nsew') -> None:
    """Plate facing +Z with a row of rivets along its rim."""
    with k.frame(at=at):
        k.add('paint', dense(box(w, h, t, 0.004, 1).drop('nz'), step, 'xy'), at=(0, 0, t / 2), color=color, uv='box', vcol=vcol)
        x, y = w / 2 - inset, h / 2 - inset
        for s, (p, q) in {'s': ((-x, -y), (x, -y)), 'n': ((-x, y), (x, y)), 'w': ((-x, -y), (-x, y)), 'e': ((x, -y), (x, y))}.items():
            if s in sides:
                rivet_line(k, (*p, t), (*q, t), pitch, r, lin(color).shade(1.08) if not isinstance(color, Color) else color.shade(1.08))


def spur_gear(R: float, t: float, teeth: int, spokes: int, hub: float) -> Geo:
    """Cast spur gear facing +Z: toothed rim, tapering spokes, hub."""
    out = []
    for i in range(teeth):
        a = i * TAU / teeth
        for da, rr in ((-0.30, R * 0.955), (-0.17, R), (0.17, R), (0.30, R * 0.955)):
            q = a + da * TAU / teeth
            out.append((rr * math.cos(q), rr * math.sin(q)))
    gs = [prism(out, t, 0.0, holes=[[(R * 0.83 * math.cos(q), R * 0.83 * math.sin(q)) for q in np.arange(40) * TAU / 40]])]
    for i in range(spokes):
        a = (i + 0.5) * TAU / spokes
        c, s = math.cos(a), math.sin(a)
        gs.append(sweep(rrect(0.07 * R / 0.7, t * 0.62, 0.008, 1), [(hub * 0.7 * c, hub * 0.7 * s, 0), (R * 0.85 * c, R * 0.85 * s, 0)], up=(0, 0, 1), scale=lambda u: 1.25 - 0.4 * u))
    gs.append(cyl(hub, t * 1.5, seg=20, bevel=0.01, axis='z'))
    return join([g._like(uv=None) for g in gs])


def big_wheel(k: Kit, R: float, color: Col, spokes=8, rim=0.05) -> None:
    """Hand wheel facing +Z, turned by two people: round rim with grips, tapered spokes, boss with key and nut."""
    c1 = lin(color)
    k.add('paint', tube([(math.cos(a) * (R - rim), math.sin(a) * (R - rim), 0) for a in np.arange(64) * TAU / 64], rim, 12, closed=True, smooth=0), color=c1)
    for i in range(spokes):
        a = (i + 0.25) * TAU / spokes
        c, s = math.cos(a), math.sin(a)
        p = catmull([(0.1 * c, 0.1 * s, -0.10), (R * 0.45 * c, R * 0.45 * s, -0.07), ((R - rim) * c, (R - rim) * s, 0)], 5)
        k.add('paint', sweep(rrect(0.085, 0.055, 0.024, 2), p, up=(0, 0, 1), caps=False, scale=lambda u: 1.2 - 0.45 * u), color=c1.shade(0.96))
    k.add('paint', lathe([(0.19, -0.2), (0.2, -0.05), (0.15, -0.02), (0.15, 0.05), (0.13, 0.07), (0, 0.07)], 24, sharp=40).rot(x=90), color=c1.shade(0.9))
    k.add('metal', prism([(0.075 * math.cos(i * 60 * DEG), 0.075 * math.sin(i * 60 * DEG)) for i in range(6)], 0.06, 0.006, 1), at=(0, 0, 0.1), color='#a9a294', uv='box')
    k.add('metal', cyl(0.036, 0.05, seg=12, bevel=0.004, axis='z'), at=(0, 0, 0.145), color='#b9b2a2')
    # worn bright where hands go
    for a0 in (20, 140, 255):
        pts = [(math.cos((a0 + q) * DEG) * (R - rim), math.sin((a0 + q) * DEG) * (R - rim), 0) for q in np.linspace(0, 26, 7)]
        k.add('metal', tube(pts, rim + 0.0012, 12, smooth=0, caps=None), color='#8d7f72')


# ═════════════════════════════ 1040 sluice gate ═════════════════════════════

@landmark(1040, budget=25000)
def sluice_leaf(k: Kit) -> None:
    _sluice(k, leaf=True)


@landmark(1048, budget=25000)
def sluice_works(k: Kit) -> None:
    _sluice(k, leaf=False)


def _sluice(k: Kit, leaf: bool) -> None:
    """w 5.8, h 11.4, d 1.6; the floor of the box is 20 cm under water (world −6.8), the bridge at 7.8 (world 1.0)."""
    w, h, d = k.w, k.h, k.d
    k.gap = 3.0 if leaf else 9.0
    k.overflow[4] = 0.03   # the tag on the chain
    zb = -d / 2
    dirt = grime(k, 0.42, 4.2, tint=(0.86, 0.92, 0.80), mottle=0.22, freq=1.6)
    plain = grime(k, 0.7, 5.0, mottle=0.14, freq=1.4)
    col = k.accent(GATE)
    with k.frame(at=(0, k.y0, 0)):
        xg = w / 2 - 0.34                    # centre of the guide columns
        lw = 2 * xg - 0.36                   # width of the leaf
        H0, hb = 9.05, 0.86                  # box girder: lower edge, height
        hl, zl = 7.05, zb + 0.42             # leaf: height, back
        if leaf:
            # ── guide columns: riveted box with a groove, base plates, tie bars into the wall
            for s in (-1, 1):
                with k.frame(at=(s * xg, 0, zb + 0.36)):
                    k.add('paint', dense(box(0.5, H0 + 0.02, 0.06, 0.004, 1), 0.5, 'y'), at=(0, H0 / 2, 0.24), color=IRON, uv='box', vcol=plain)
                    for q in (-1, 1):
                        k.add('paint', dense(box(0.05, H0, 0.5, 0.004, 1), 0.5, 'y'), at=(q * 0.205, H0 / 2, 0), color=IRON, uv='box', vcol=plain)
                        k.add('paint', dense(box(0.09, H0, 0.014, 0.002, 1), 0.6, 'y'), at=(q * 0.205, H0 / 2, 0.277), color=lin(IRON).shade(1.25), uv='box', vcol=plain)
                        rivet_line(k, (q * 0.205, 0.3, 0.284), (q * 0.205, H0 - 0.2, 0.284), 0.24, 0.016, lin(IRON).shade(1.35))
                    for y in np.arange(1.5, H0, 1.5):
                        k.add('paint', box(0.5, 0.1, 0.02, 0.002, 1), at=(0, y, 0.281), color=lin(IRON).shade(1.2), uv='box', vcol=plain)
                        bolt_row(k, [(-0.12, y), (0.12, y)], 0.018, '#8b8176', z=0.291)
            # gauge board on the right column: 20 cm steps, the flood line at 8.0 (world 1.2)
            with k.frame(at=(xg, 0, zb + 0.36 + 0.292)):
                k.add('paint', dense(box(0.2, 7.6, 0.012, 0.002, 1), 0.5, 'y'), at=(0, 4.9, 0.0), color='#e6e2d2', uv='box', vcol=dirt)
                for i in range(37):
                    y = 1.2 + i * 0.2
                    big = i % 5 == 0
                    flat(k, 'paint', 0.16 if big else 0.075, 0.1 if i % 2 == 0 else 0.0999, (-0.02 if big else -0.0625, y + 0.05, 0.0062), INK if not (6.99 < y < 8.25) else '#9c2f20')
                    if big:
                        text(k, str(i // 5), 0.13, at=(0.045, y + 0.115, 0.008), color=INK, weight=0.2)
                k.add('paint', box(0.34, 0.05, 0.03, 0.004, 1), at=(0, 8.02, 0.01), color=FLOOD, uv='box')
            # ── the leaf: skin plates, horizontal girders, stiffeners
            rows, cols = 5, 4
            pw, ph = lw / cols, (hl - 0.1) / rows
            for i in range(cols):
                for j in range(rows):
                    sh = 0.92 + 0.13 * k.r()
                    riveted_plate(k, pw - 0.01, ph - 0.01, 0.03, col.shade(sh), at=(-lw / 2 + pw * (i + 0.5), 0.05 + ph * (j + 0.5), zl), pitch=0.2, r=0.017, vcol=dirt)
            for j in range(rows + 1):
                y = 0.12 + (hl - 0.24) * j / rows
                with k.frame(at=(0, y, zl + 0.16)):
                    girder(k, lw - 0.02, 0.26, 0.24, col.shade(0.9), 'x', 0.022, 0.018, 0.4, dirt)
                    rivet_line(k, (-lw / 2 + 0.05, 0.119, 0.122), (lw / 2 - 0.05, 0.119, 0.122), 0.24, 0.013, col.shade(1.15), (0, 0, 1))
            for i in range(cols + 1):
                x = -lw / 2 + 0.05 + (lw - 0.1) * i / cols
                for j in range(rows):
                    y0, y1 = 0.12 + (hl - 0.24) * j / rows + 0.13, 0.12 + (hl - 0.24) * (j + 1) / rows - 0.13
                    k.add('paint', dense(prism([(0, y0), (0.2, y0), (0.2, y0 + 0.12), (0.12, y0 + 0.3), (0.12, y1 - 0.3), (0.2, y1 - 0.12), (0.2, y1), (0, y1)], 0.024, 0.003, 1).rot(y=-90), 0.4, 'y'), at=(x, 0, zl + 0.03), color=col.shade(0.85), uv='box', vcol=dirt)
            # name of the gate on a sheet across the top bay
            ys = 0.12 + (hl - 0.24) * 4.5 / rows
            k.add('paint', dense(box(lw * 0.80, 0.82, 0.016, 0.004, 1), 0.3, 'xy'), at=(0, ys, zl + 0.30), color=CREAM, uv='box', vcol=grime(k, 0.8, 5, mottle=0.12, freq=3))
            with k.frame(at=(0, ys, zl + 0.3085)):
                text(k, 'SLUICE 2', 0.50, at=(0, 0.075, 0), color='#24433b', weight=0.2, stencil=True, track=0.24)
                text(k, 'IN CASE OF SCOPE CREEP: CLOSE', 0.105, at=(0, -0.285, 0), color='#9c2f20', weight=0.19, fit=lw * 0.74)
                bolt_row(k, [(sx * (lw * 0.4 - 0.05), sy * 0.35) for sx in (-1, 1) for sy in (-1, 1)], 0.017, '#8b8176')
                for x, L in ((-lw * 0.36, 0.5), (lw * 0.365, 0.38), (-0.6, 0.2)):
                    streak(k, x, -0.40 + 0.1, L * 0.2, 0.03, RUST)
            for _ in range(26):  # rust runs below the girders
                j = k.ri(1, rows)
                y = 0.12 + (hl - 0.24) * j / rows - 0.14
                with k.frame(at=(0, 0, zl + 0.0305)):
                    streak(k, k.r(-lw / 2 + 0.15, lw / 2 - 0.15), y, k.r(0.35, 1.05), k.r(0.05, 0.14), lin(RUST).shade(k.r(0.8, 1.3)))
            # it leaks where every gate leaks: at the sides, in thin sheets
            for x, y1, ww, bend_ in ((-lw / 2 + 0.05, 4.7, 0.10, 0.10), (-lw / 2 + 0.16, 3.0, 0.05, 0.05), (lw / 2 - 0.06, 3.7, 0.12, -0.12)):
                n = 14
                rows_ = []
                for i in range(n + 1):
                    t = i / n
                    yy_ = y1 * (1 - t) + 0.1
                    zz = zl + 0.32 + 0.5 * math.sqrt(t) * 0.7
                    wd = ww * (0.6 + 0.9 * t) * (1 + 0.16 * math.sin(i * 1.9))
                    xc = x + bend_ * math.sqrt(t)
                    rows_.append([(xc - wd / 2, yy_, zz), (xc, yy_, zz + 0.03), (xc + wd / 2, yy_, zz)])
                k.add('frost', sheet(rows_[::-1], sharp=80), color='#e8f4f4', uv='box', cull=False, crevice=0)
        else:
            # ── lifting screws up to the girder, with their nuts on the leaf
            for s in (-1, 1):
                x = s * lw * 0.31
                k.add('metal', rod((x, hl - 0.1, zl + 0.16), (x, H0 + hb + 0.62, zl + 0.16), 0.05, 14), color='#b7b0a0')
                for i in range(int((H0 - hl - 0.4) / 0.075)):  # thread
                    k.add('metal', torus(0.05, 0.011, 12, 5).move(x, hl + 0.42 + i * 0.075, zl + 0.16), color='#a49c8b', crevice=0.5)
                k.add('paint', solid(loft([[(x + a, y, zl + 0.16 + b) for a, b in rrect(q, q * 0.8, 0.04, 2)] for y, q in ((hl - 0.02, 0.56), (hl + 0.12, 0.5), (hl + 0.3, 0.26), (hl + 0.36, 0.26))], sharp=40)), color=IRON, uv='box')
            # ── box girder over the opening
            zg = zb + 0.42
            with k.frame(at=(0, H0 + hb / 2, zg)):
                k.add('paint', dense(box(w - 0.02, hb, 0.62, 0.006, 1), 0.45, 'xy'), color=col, uv='box', vcol=plain)
                for y in (-1, 1):
                    k.add('paint', dense(box(w - 0.01, 0.05, 0.76, 0.006, 1), 0.45, 'x'), at=(0, y * (hb / 2 - 0.02), 0), color=col.shade(0.85), uv='box', vcol=plain)
                n = 7
                for i in range(n):
                    x = -w / 2 + 0.12 + (w - 0.24) * i / (n - 1)
                    k.add('paint', box(0.13, hb - 0.1, 0.02, 0.002, 1), at=(x, 0, 0.32), color=col.shade(0.92), uv='box', vcol=plain)
                    for q in (-1, 1):
                        rivet_line(k, (x + q * 0.04, -hb / 2 + 0.09, 0.33), (x + q * 0.04, hb / 2 - 0.09, 0.33), 0.1, 0.013, col.shade(1.12))
                for sx in (-1, 1):
                    plate(k, 1.28, 0.3, [('PARALLAX WATERWORKS', 1.0), ('B2 - SLUICE No. 2', 0.72)], 0.072, at=(sx * 1.92, 0.02, 0.333), bg='#ffffff', fg='#1d1910', slot='brass', r=0.02, t=0.012)
            # gear boxes on the girder, cross shaft with couplings
            yh = H0 + hb
            for s in (-1, 1):
                x = s * lw * 0.31
                with k.frame(at=(x, yh, zg + 0.02)):
                    k.add('paint', solid(loft([[(a, y, b) for a, b in rrect(q, q * 0.9, 0.07, 3)] for y, q in ((0, 0.7), (0.05, 0.7), (0.08, 0.6), (0.36, 0.56), (0.42, 0.42), (0.46, 0.3))], sharp=40)), color=IRON, uv='box', vcol=plain)
                    k.add('brass', lathe([(0.1, 0.44), (0.1, 0.52), (0.075, 0.55), (0.06, 0.55)], 18, sharp=40), color=BRASS_OLD)
                    for i in range(8):
                        a = (i + 0.5) * TAU / 8
                        k.add('metal', bolt_geo(0.02, 0.018).rot(x=-90), at=(0.31 * math.cos(a) * 0.98, 0.05, 0.29 * math.sin(a) * 0.98), color='#8b8176', uv='box', crevice=0.4)
            k.add('metal', rod((-lw * 0.31, yh + 0.22, zg + 0.02), (lw * 0.31, yh + 0.22, zg + 0.02), 0.045, 14), color='#9d968a')
            for x in (-0.95, 0.95):
                k.add('paint', cyl(0.12, 0.16, seg=20, bevel=0.008, axis='x'), at=(x, yh + 0.22, zg + 0.02), color=IRON)
                k.add('paint', box(0.16, 0.2, 0.3, 0.02, 2), at=(x * 0.6, yh + 0.1, zg + 0.02), color=IRON, uv='box')
            # spur gear and pinion in front of the girder, then the wheel
            yw = H0 + 0.33
            k.add('paint', spur_gear(0.66, 0.10, 48, 6, 0.15).rot(z=3), at=(0.0, yh + 0.22, zg + 0.40), color='#3a3d3f', uv='box', vcol=plain)
            k.add('metal', rod((0, yh + 0.22, zg + 0.02), (0, yh + 0.22, zg + 0.5), 0.055, 14), color='#9d968a')
            k.add('metal', spur_gear(0.21, 0.12, 15, 3, 0.09), at=(0, yh + 0.22 - 0.85, zg + 0.40), color='#8f8778', uv='box')
            yw = yh + 0.22 - 0.85
            zw = d / 2 - 0.16
            k.add('metal', rod((0, yw, zg + 0.3), (0, yw, zw - 0.1), 0.05, 14), color='#9d968a')
            k.add('paint', box(0.34, 0.34, 0.12, 0.03, 2), at=(0, yw, zg + 0.36), color=IRON, uv='box')
            with k.frame(at=(0, yw, zw), rot=(0, 0, 11)):
                big_wheel(k, 1.22, WHEEL)
            # chained shut, with the paperwork
            cx = [(-0.70, yw - 0.22, zw - 0.13), (-0.79, yw - 0.33, zw - 0.02), (-0.72, yw - 0.42, zw + 0.045), (-0.42, yw - 0.86, zw + 0.07), (0.1, yw - 1.04, zw + 0.10), (0.56, yw - 0.78, zw + 0.06), (0.74, yw - 0.42, zw + 0.045), (0.80, yw - 0.32, zw - 0.02), (0.71, yw - 0.22, zw - 0.13)]
            chain(k, catmull(cx, 6), 0.095, 0.011, '#9aa0a3')
            with k.frame(at=(0.1, yw - 1.02, zw + 0.12)):
                padlock(k, 4.2)
                with k.frame(at=(0.13, -0.05, 0.01)):
                    tag(k, 0.24, 0.32, ['OPENED ONCE.', 'SEE LINE', 'ON WALL.'], 0.028, head='#9c2f20', title='NOTE', string=0.06, roll=4)
            # ── footbridge for whoever turns it
            yb = 7.8
            zf0, zf1 = zb + 0.72, d / 2 - 0.02
            k.add('perf', dense(plane(w - 0.1, zf1 - zf0 - 0.06, axis='y'), 0.6, 'x'), at=(0, yb + 0.002, (zf0 + zf1) / 2), color='#8d9290', uv='box', cull=False)
            for z in (zf0 + 0.02, zf1 - 0.03):
                with k.frame(at=(0, yb - 0.07, z)):
                    k.add('paint', dense(box(w - 0.04, 0.15, 0.04, 0.004, 1), 0.45, 'x'), color=IRON, uv='box', vcol=plain)
            nb = 6
            for i in range(nb + 1):
                x = -w / 2 + 0.06 + (w - 0.12) * i / nb
                k.add('paint', box(0.05, 0.1, zf1 - zf0 - 0.04, 0.003, 1), at=(x, yb - 0.06, (zf0 + zf1) / 2), color=IRON, uv='box')
                if abs(x) > 1.3 or i in (0, nb):
                    k.add('paint', rod((x, yb - 0.1, zf1 - 0.012), (x, yb + 1.04, zf1 - 0.012), 0.021, 10), color=SAFETY_Y, vcol=plain)
            for s in (-1, 1):
                for y in (yb + 0.55, yb + 1.04):
                    k.add('paint', dense(rod((s * (w / 2 - 0.06), y, zf1 - 0.012), (s * 1.42, y, zf1 - 0.012), 0.021, 10), 0.4, 'x'), color=SAFETY_Y, vcol=plain)
                k.add('paint', rod((s * 1.42, yb - 0.1, zf1 - 0.012), (s * 1.42, yb + 1.04, zf1 - 0.012), 0.021, 10), color=SAFETY_Y, vcol=plain)
            # signal lamp on the crown
            with k.frame(at=(0, yh + 0.92, zg + 0.05)):
                k.add('paint', lathe([(0.11, 0), (0.11, 0.04), (0.08, 0.06)], 18, sharp=40), color=IRON)
                k.add('glow', lathe([(0.075, 0.05), (0.08, 0.13), (0.06, 0.2), (0, 0.225)], 18, sharp=70), color=(0.5, 0.012, 0.004), cull=False, crevice=0)
                for i in range(6):
                    a = i * TAU / 6
                    k.add('metal', tube([(0.1 * math.cos(a), 0.04, 0.1 * math.sin(a)), (0.1 * math.cos(a), 0.17, 0.1 * math.sin(a)), (0.02 * math.cos(a), 0.26, 0.02 * math.sin(a))], 0.006, 5, smooth=3), color='#8b8f92')
                k.add('metal', rod((0, -0.3, 0), (0, 0.02, 0), 0.025, 10), color='#8b8f92')


# ═════════════════════════════ 1041 the boiler ═════════════════════════════

@landmark(1041, budget=25000)
def boiler_front(k: Kit) -> None:
    _boiler(k, 'front')


@landmark(1049, budget=25000)
def boiler_drum(k: Kit) -> None:
    _boiler(k, 'drum')


@landmark(1047, budget=25000)
def boiler_top(k: Kit) -> None:
    _boiler(k, 'top')


def _boiler(k: Kit, part: str) -> None:
    """w 6.4, h 7.8, d 4.4 or more (the drum grows with it); faces +Z, stands on a pier. Drum radius 2.35, axis 2.78 above the pier."""
    w, h, d = k.w, k.h, k.d
    k.gap = 9.0
    R, yc = 2.35, 2.78
    zf = d / 2 - 0.86                         # plane of the front plate; an open fire door needs the rest
    L = zf + d / 2 - 0.06                     # length of the drum
    shell = k.accent('#3d6a5a')
    iron = '#3a4346'
    soot = grime(k, 0.6, 3.4, mottle=0.18, freq=1.3)
    with k.frame(at=(0, k.y0, 0)):
        if part == 'drum':
            # ── saddles
            for z in (zf - 0.5, zf - L + 0.5):
                o = [(-1.75, 0), (1.75, 0)] + [(yy[0], yy[1] + yc) for yy in arc_pts(0, 0, R + 0.01, -45, -135, 14)]
                k.add('paint', prism(o, 0.34, 0.01, 1), at=(0, 0, z), color=iron, uv='box', vcol=soot)
            with k.frame(at=(0, yc, 0)):
                # ── shell: three courses, lap joints with double rivets, brass bands
                ring = lambda y0, y1, r: [(r, y0), (r, y1)]
                n = max(3, round(L / 1.35))
                for i in range(n):
                    z0, z1 = zf - L + L * i / n, zf - L + L * (i + 1) / n
                    rr = R - (0.014 if i % 2 else 0)
                    ys = np.linspace(z0, z1 + 0.05, 5)
                    k.add('paint', lathe([(rr, y) for y in ys], 72, sharp=60).rot(x=90), color=shell.shade(0.96 + 0.05 * i), uv='box', vcol=soot)
                    pts = []
                    for yy, off in ((z1 - 0.045, 0), (z1 - 0.12, 0.5)):
                        m = 88
                        for q in range(m):
                            a = (q + off) * TAU / m
                            nrm = (math.cos(a), math.sin(a), 0.0)
                            pts.append(((nrm[0] * (R + 0.001), nrm[1] * (R + 0.001), yy), nrm))
                    if i >= n - 2:        # the joints further back are never seen from close by
                        rivets(k, pts, 0.019, shell.shade(1.15), seg=5)
                    zz = (z0 + z1) / 2
                    k.add('brass', lathe([(R - 0.01, zz - 0.05), (R + 0.012, zz - 0.045), (R + 0.012, zz + 0.045), (R - 0.01, zz + 0.05)], 72, sharp=40).rot(x=90), color=BRASS_OLD)
            # ── firing floor: chequer plate, coal box, rake and shovel on their hook
            with k.frame(at=(0, 0, zf + 0.35)):
                k.add('paint', box(w - 0.3, 0.05, 0.5, 0.006, 1), at=(0, 0.04, 0.0), color='#3b4043', uv='box', vcol=soot)
            # of the front, for the sake of the triangle budget: smoke boxes and a brass name on an arch, as on a locomotive
            with k.frame(at=(0, yc, zf)):
                _smoke_boxes(k, iron)
                _name(k, 'THE BURNDOWN', 0.092)
        elif part == 'front':
            with k.frame(at=(0, yc, 0)):
                # ── front plate: flanged rim, dished, two rings of rivets
                with k.frame(at=(0, 0, zf)):
                    prof = [(R + 0.075, -0.16), (R + 0.09, -0.13), (R + 0.09, 0.02), (R + 0.06, 0.06), (R - 0.05, 0.075), (R - 0.2, 0.05), (R - 0.24, 0.03)] + [(r, 0.03) for r in np.linspace(R - 0.6, 0.45, 5)] + [(0, 0.03)]
                    k.add('paint', lathe(prof, 88, sharp=28).rot(x=90), color=iron, uv='box', vcol=soot)
                    pts = []
                    for rr, m, off in ((R - 0.035, 84, 0), (R - 0.115, 78, 0.5)):
                        for q in range(m):
                            a = (q + off) * TAU / m
                            pts.append(((rr * math.cos(a), rr * math.sin(a), 0.07), (0, 0, 1)))
                    rivets(k, pts, 0.021, '#4a4f52', seg=6)
                    k.add('brass', torus(R + 0.092, 0.018, 96, 6).rot(x=90).move(z=-0.055), color=BRASS_OLD)
                    # stay bolts between the fires and the smoke boxes
                    bolt_row(k, [(x, y) for x in np.linspace(-1.2, 1.2, 7) for y in (-0.03,)], 0.034, '#6f7376', z=0.03)
                    _furnaces(k)
                    _dials(k)
        else:
            _boiler_top(k, R, yc, zf, L, shell, iron, soot)


def _furnaces(k: Kit) -> None:
    """Three furnace mouths: corrugated flue ring, cast front, fire door ajar, ash door with glowing slots."""
    iron2 = '#3d4548'
    for i, (x, y) in enumerate(((-1.42, -0.82), (0.0, -1.38), (1.42, -0.82))):
        r = 0.60
        with k.frame(at=(x, y, 0.03)):
            k.add('paint', lathe([(r + 0.13, 0), (r + 0.13, 0.03), (r + 0.1, 0.05), (r + 0.04, 0.055), (r + 0.03, 0.12), (r - 0.02, 0.135), (r - 0.05, 0.12), (r - 0.05, 0.04)], 40, sharp=35).rot(x=90), color=iron2)
            bolt_row(k, [((r + 0.085) * math.cos(a), (r + 0.085) * math.sin(a)) for a in np.arange(16) * TAU / 16], 0.022, '#7b7468', z=0.05)
            k.add('paint', lathe([(r - 0.05, 0.05), (0, 0.05)], 36).rot(x=90), color='#17191a', uv='box')
            # the fire itself, and its light all round the door
            k.add('glow', lathe([(0.55, 0.0515), (0.47, 0.0515)], 36).rot(x=90), color=(0.85, 0.14, 0.008), cull=False, crevice=0)
            fire(k, 1.04, 1.04, (0, 0, 0.054), 1.9, 13, 10, round_=True)
            # ash door
            ah = 0.26
            o = [(a, b) for a, b in arc_pts(0, 0, 0.5, 180 + 33, 360 - 33, 10)]
            k.add('paint', prism(o, 0.03, 0.005, 1), at=(0, 0, 0.075), color=iron2, uv='box')
            for q in range(5):
                xx = (q - 2) * 0.115
                hh = 0.13 - abs(q - 2) * 0.02
                k.add('glow', plane(0.052, hh), at=(xx, -0.375 + abs(q - 2) * 0.012, 0.0915), color=(0.85, 0.15, 0.008), cull=False, crevice=0)
            # fire door: arched plate with a barred window, on strap hinges
            o = [(-0.45, -0.235), (0.45, -0.235)] + arc_pts(0, 0, 0.505, 0, 180, 18)
            o = [(max(-0.485, min(0.485, a)), b) for a, b in o]
            win = [(a * 0.30, b * 0.13 + 0.13) for a, b in ellipse(2, 2, 20)]
            with k.frame(at=(-0.5, 0, 0.075), rot=(0, (-16, -44, -9)[i], 0)):
                k.add('paint', prism([(a + 0.5, b) for a, b in o], 0.05, 0.007, 2, holes=[[(a + 0.5, b) for a, b in win]]), at=(0, 0, 0.012), color=iron2, uv='box')
                with k.frame(at=(0.5, 0, 0.012)):
                    fire(k, 0.62, 0.28, (0, 0.13, -0.02), 2.2, 13, 7)
                    for q in range(7):
                        xx = (q - 3) * 0.08
                        k.add('paint', box(0.018, 0.27, 0.018, 0.002, 1), at=(xx, 0.13, 0.0), color='#1c1e20')
                    k.add('brass', prism([(a * 1.16, (b - 0.13) * 1.22 + 0.13) for a, b in win], 0.012, 0.003, 1, holes=[win]), at=(0, 0, 0.028), color=BRASS_OLD, uv='box')
                    for yy in (-0.12, 0.33):
                        k.add('paint', prism([(-0.54, -0.035), (0.22, -0.02), (0.30, 0), (0.22, 0.02), (-0.54, 0.035)], 0.016, 0.003, 1), at=(0, yy, 0.032), color='#1c1f21', uv='box')
                        k.add('metal', cyl(0.024, 0.11, seg=10, bevel=0.003), at=(-0.53, yy, 0.03), color='#7b7468')
                        bolt_row(k, [(-0.36, yy), (-0.1, yy)], 0.013, '#7b7468', z=0.04, washer=False)
                    text(k, ('HOT', 'HOTTER', 'DONE')[i], 0.072, at=(0.0, -0.175, 0.0375), color='#d8b36a', weight=0.2)
                    with k.frame(at=(0.405, 0.03, 0.036)):
                        k.add('metal', box(0.05, 0.13, 0.03, 0.004, 1), at=(0, 0, 0.012), color='#7b7468')
                        k.add('metal', rod((0, 0, 0.02), (0, 0, 0.12), 0.012, 8), color='#8b8478')
                        k.add('chrome', tube([(0.022 * math.cos(t), -0.02 - 0.0042 * t, 0.12 + 0.022 * math.sin(t)) for t in np.linspace(0, TAU * 7, 64)], 0.0055, 5, smooth=0), color=C.steel)


def _smoke_boxes(k: Kit, iron: Col) -> None:
    """Upper half: three smoke-box doors held by dogs, each with its number."""
    c = '#353c3f'
    for i, (x, y, ww, hh) in enumerate(((-1.28, 0.66, 0.92, 0.80), (1.28, 0.66, 0.92, 0.80))):
        with k.frame(at=(x, y, 0.03)):
            o = round_poly([(-ww / 2, -hh / 2), (ww / 2, -hh / 2), (ww / 2, hh / 2), (-ww / 2, hh / 2)], 0.13, 5)
            k.add('paint', prism(o, 0.05, 0.010, 2).drop('nz'), at=(0, 0, 0.025), color=c, uv='box')
            k.add('paint', prism([(a * 0.86, b * 0.84) for a, b in o], 0.03, 0.012, 2).drop('nz'), at=(0, 0, 0.062), color=lin(c).shade(1.12), uv='box')
            for q in range(8):
                a = (q + 0.5) * TAU / 8
                px, py = math.cos(a), math.sin(a)
                f = 1 / max(abs(px) / (ww / 2 + 0.025), abs(py) / (hh / 2 + 0.025))
                with k.frame(at=(px * f * 0.97, py * f * 0.97, 0.05), rot=(0, 0, math.degrees(a))):
                    k.add('metal', box(0.15, 0.05, 0.026, 0.005, 1), at=(-0.02, 0, 0.018), color='#6f6a61', uv='box')
                    bolt_row(k, [(0.015, 0)], 0.019, '#a09786', z=0.031)
            plate(k, 0.44, 0.17, [(('SPRINT 1', 'SPRINT 2')[i], 1.0), (('OUT', 'BURNING')[i], 0.75)], 0.045, at=(0, 0.03, 0.077), bg='#ffffff', fg='#1d1910', slot='brass', r=0.02, t=0.006)
            k.add('paint', tube([(-0.12, -0.2, 0.077), (-0.12, -0.2, 0.13), (0.12, -0.2, 0.13), (0.12, -0.2, 0.077)], 0.014, 8, smooth=0), color='#1c1f21')


def _dials(k: Kit) -> None:
    """The face: one dial as big as a table, two smaller ones, gauge glasses, all lit from inside."""
    def lit(R, val, name, sub, nums):
        gauge(k, R, val, name, rim='brass', face='#f4e7c4', zone=(0.76, 1.0), depth=0.1, sub=sub, numbers=nums)
        k.add('glow', lathe([(R * 0.862, 0.0803), (R * 0.835, 0.0803)], 40).rot(x=90), color=(0.42, 0.20, 0.045), cull=False, crevice=0)
    with k.frame(at=(0, 0.98, 0.03)):
        k.add('paint', prism(ellipse(1.02, 1.02, 48), 0.03, 0.006, 1).drop('nz'), at=(0, 0, 0.015), color='#1d2022', uv='box')
        with k.frame(at=(0, 0, 0.03)):
            lit(0.46, 0.71, 'PRESSURE', '', ('0', '20', '40', '60', '80', '100'))
            text(k, 'FROM ABOVE', 0.036, at=(0, -0.185, 0.0803), color='#9c2f20', weight=0.18)
    for s, nm, v, nums in ((-1, 'VELOCITY', 0.24, ('0', '5', '10')), (1, 'MORALE', 0.13, ('0', '5', '10'))):
        with k.frame(at=(s * 0.5, 1.63, 0.03)):
            k.add('paint', prism(ellipse(0.56, 0.56, 36), 0.03, 0.006, 1).drop('nz'), at=(0, 0, 0.015), color='#1d2022', uv='box')
            with k.frame(at=(0, 0, 0.03)):
                lit(0.245, v, nm, '', nums)
    # gauge glasses beside the big dial
    for s in (-1, 1):
        with k.frame(at=(s * 0.66, 0.96, 0.03)):
            for y in (-0.36, 0.36):
                k.add('brass', cyl(0.05, 0.02, seg=16, axis='z').move(0, y, 0.01), color=BRASS_OLD)
                k.add('brass', box(0.06, 0.075, 0.09, 0.012, 2), at=(0, y, 0.055), color='#ffffff')
                k.add('brass', cyl(0.014, 0.07, seg=8, axis='x').move(s * 0.055, y, 0.07), color='#ffffff')
                k.add('gloss', sphere(0.021, 10, 6).move(s * 0.1, y, 0.07), color='#1a1412')
            k.add('glow', cyl(0.013, 0.36, seg=10, caps='top').move(0, -0.14, 0.07), color=(0.05, 0.22, 0.20), cull=False, crevice=0)
            k.add('clear', cyl(0.021, 0.64, seg=12, caps='none').move(0, 0, 0.07), color=(0.07, 0.08, 0.08), cull=False, crevice=0)


def _name(k: Kit, s: str, z: float) -> None:
    """Cream letters on a red arch across the front."""
    R0 = 1.92
    o = arc_pts(0, 0, R0 + 0.135, 128, 52, 26) + arc_pts(0, 0, R0 - 0.135, 52, 128, 26)
    with k.frame(at=(0, 0.13, z)):
        k.add('paint', prism(o, 0.03, 0.005, 1), at=(0, 0, 0.0), color='#8e2a1e', uv='box')
        rim = arc_pts(0, 0, R0 + 0.135, 128, 52, 26) + arc_pts(0, 0, R0 - 0.135, 52, 128, 26)
        k.add('brass', tube([(a, b, 0.016) for a, b in rim], 0.013, 6, closed=True, smooth=0), color='#ffffff')
        g = lettering(s, 0.165, 0.2, track=0.34, seg=3, split=0.3)
        ext = g.bounds()[1][0]

        def bend(p):
            a = p[:, 0] / R0
            r = R0 + p[:, 1]
            return np.stack([np.sin(a) * r, np.cos(a) * r, p[:, 2]], 1)
        k.add('paint', g.deform(bend), at=(0, 0, 0.0165), color='#f3e4b4', uv='box', cull=False, crevice=0)
        k.r(0, max(0.01, ext))


def _boiler_top(k: Kit, R, yc, zf, L, shell, iron, soot) -> None:
    h = k.h
    yt = yc + R
    # ── steam drum across the top, on two necks
    ys, rs = yt + 0.62, 0.42
    zs = zf - 1.35
    half = 1.72
    prof = [(0, -half - 0.22), (rs * 0.55, -half - 0.19), (rs * 0.88, -half - 0.09), (rs, -half)] + [(rs, y) for y in np.linspace(-half + 0.4, half - 0.4, 6)] + [(rs, half), (rs * 0.88, half + 0.09), (rs * 0.55, half + 0.19), (0, half + 0.22)]
    k.add('paint', lathe(prof, 32, sharp=50).rot(z=-90), at=(0, ys, zs), color=shell.shade(0.9), uv='box', vcol=soot)
    pts = []
    for x in (-half, -half + 0.08, half - 0.08, half, -0.04, 0.04):
        for q in range(26):
            a = q * TAU / 26
            n = (0.0, math.cos(a), math.sin(a))
            pts.append(((x, ys + n[1] * rs, zs + n[2] * rs), n))
    rivets(k, pts, 0.016, shell.shade(1.1), seg=6)
    for x in (-1.0, 1.0):
        k.add('paint', lathe([(0.24, yt - 0.35), (0.2, yt), (0.2, ys - rs + 0.05), (0.26, ys - rs + 0.12)], 22, sharp=50), at=(x, 0, zs), color=iron, uv='box', vcol=soot)
        flange(k, (x, yt + 0.12, zs), (0, 1, 0), 0.2, iron, R=0.3, t=0.03, bolts=10)
        k.add('brass', torus(rs + 0.004, 0.012, 32, 5).rot(z=90).move(x * 1.35, ys, zs), color=BRASS_OLD)
    # safety valves with levers and weights
    for x in (-0.42, 0.42):
        with k.frame(at=(x, ys + rs - 0.01, zs)):
            k.add('brass', lathe([(0.1, 0), (0.1, 0.03), (0.055, 0.05), (0.055, 0.16), (0.085, 0.19), (0.085, 0.23), (0.03, 0.26), (0, 0.26)], 18, sharp=40), color='#ffffff')
            k.add('metal', box(0.02, 0.035, 0.62, 0.003, 1), at=(0, 0.29, 0.2), color='#9ba1a7')
            k.add('paint', cyl(0.075, 0.13, seg=18, bevel=0.01), at=(0, 0.2, 0.43), color=iron)
    # ── steam main: up from the drum, round the corner and away over the pier
    ym = h - 0.42
    lagged(k, [(1.35, ys + rs - 0.05, zs), (1.35, ym, zs), (1.35, ym, -k.d / 2 + 0.05)], 0.2, '#d9cfb8', bend=0.42, bands=0.42, seg=18)
    flange(k, (1.35, ys + rs + 0.12, zs), (0, 1, 0), 0.17, iron, R=0.29, t=0.03, bolts=10)
    lagged(k, [(-1.35, ys + rs - 0.05, zs), (-1.35, ym - 0.08, zs), (-2.5, ym - 0.08, zs), (-2.5, ym - 0.08, -k.d / 2 + 0.05)], 0.15, '#d9cfb8', bend=0.34, bands=0.42, seg=16)
    flange(k, (-1.35, ys + rs + 0.12, zs), (0, 1, 0), 0.13, iron, R=0.23, t=0.025, bolts=8)
    # stop valve in the main with a big wheel to the front
    with k.frame(at=(1.35, ys + rs + 0.46, zs)):
        k.add('paint', solid(loft([[(a, y, b) for a, b in rrect(q, q, q * 0.45, 4)] for y, q in ((-0.16, 0.36), (-0.09, 0.5), (0.09, 0.5), (0.16, 0.36))], sharp=50)), color='#8e2a1e', uv='box')
        k.add('metal', rod((0, 0, 0.2), (0, 0, 0.62), 0.03, 10), color='#9ba1a7')
        with k.frame(at=(0, 0, 0.6), rot=(90, 0, 0)):
            handwheel(k, 0.34, WHEEL, spokes=6, seg=32)
    # ── uptake: from the smoke boxes back to the flue
    k.add('paint', solid(loft([[(a, y, zf - 0.42 + b) for a, b in rrect(ww, dd, 0.05, 2)] for y, ww, dd in ((yt - 0.42, 1.5, 0.5), (yt + 0.05, 1.3, 0.5), (yt + 0.42, 0.72, 0.52), (yt + 0.6, 0.62, 0.54))], sharp=30)), color=iron, uv='box', vcol=soot)
    pts = [(0, yt + 0.55, zf - 0.42), (0, h - 0.38, zf - 0.42), (0, h - 0.38, -k.d / 2 + 0.05)]
    pipe(k, pts, 0.27, '#4a4f53', bend=0.5, seg=24, per=6)
    for y in (yt + 0.62, yt + 1.2):
        k.add('paint', torus(0.275, 0.018, 28, 6).move(0, y, zf - 0.42), color='#3a3f42')
    # ── feed pipes: red and green mains climb the front left and right
    for s, c, nm in ((-1, '#2f7d5a', 'IN'), (1, '#a63a2a', 'OUT')):
        x = s * (R + 0.42)
        pipe(k, [(x, 0.03, zf - 0.55), (x, yc + 0.45, zf - 0.55), (s * (R - 0.04), yc + 0.45, zf - 0.55)], 0.085, c, bend=0.24, seg=16)
        flange(k, (x, 0.12, zf - 0.55), (0, 1, 0), 0.085, c, R=0.16, t=0.022, bolts=8)
        gate_valve(k, (x, 1.35, zf - 0.55), (0, 1, 0), (0, 0, 1), 0.085, c, wheel_r=0.23)
        with k.frame(at=(x, 2.35, zf - 0.55 + 0.0)):
            for y in (-0.16, 0.16):
                k.add('paint', cyl(0.088, 0.07, seg=16, caps='none').move(0, y, 0), color='#e9e4d2')
    # ── ladder and gallery along the top
    yg = yt - 0.35
    xg = -(R + 0.18)
    for z in (zf - 1.55, zf - 1.10):
        k.add('paint', rod((xg - 0.12, 0.02, z), (xg - 0.12, yg + 1.5, z), 0.022, 8), color=SAFETY_Y)
    for i in range(int((yg + 1.2) / 0.3)):
        k.add('metal', rod((xg - 0.12, 0.3 + i * 0.3, zf - 1.55), (xg - 0.12, 0.3 + i * 0.3, zf - 1.10), 0.013, 6), color='#8b9197')


# ═════════════════════════════ 1042 frame of a glass wall ═════════════════════════════

@landmark(1042, budget=16000)
def wall_frame(k: Kit) -> None:
    """Riveted frame w × h × d: hand rail at 1.05, transom at 2.7; the glass is a solid of the level in its middle. One wide pane, so
    that no post stands in front of what is behind it: short mullions only above the transom; walls over 5.5 m have two posts beside
    the middle. The end posts run on below the floor when the box is higher than 4.6 m."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.05
    col = k.accent('#2b3433')
    H = 4.36                                  # floor to lintel; everything lower is pile
    below = max(0.0, h - H)
    dirt = grime(k, 0.62, 2.6, mottle=0.14, freq=1.5)
    e = w / 2 - 0.07
    xs = [-e, -w * 0.26, w * 0.26, e] if w > 5.5 else [-e, e]
    n = len(xs) - 1
    top = [-e + 2 * e * i / max(1, round(w / 1.3)) for i in range(max(1, round(w / 1.3)) + 1)]
    with k.frame(at=(0, k.y0 + below, 0)):
        for i, x in enumerate(xs):
            pw = 0.14 if i in (0, n) else 0.09
            y0 = -below + 0.01
            with k.frame(at=(x, 0, 0)):
                g = dense(prism(i_section(d - 0.02, pw, 0.016, 0.014), H - y0), 0.5, 'z')._like(uv=None).rot(x=90)
                k.add('paint', g, at=(0, (H + y0) / 2, 0), color=col, uv='box', vcol=dirt)
            for z, nz in ((d / 2 - 0.01, 1), (-d / 2 + 0.01, -1)):
                pts = [((x + q * pw * 0.32, y, z), (0, 0, nz)) for y in np.arange(0.3, H - 0.3, 0.42) for q in (-1, 1)]
                rivets(k, pts, 0.0105, col.shade(1.25), seg=6)
        for y, hh in ((0.09, 0.16), (1.06, 0.08), (2.70, 0.10), (H - 0.15, 0.30)):
            k.add('paint', dense(box(w - 0.02, hh, d * 0.62, 0.006, 1), 0.5, 'x'), at=(0, y, 0), color=col.shade(1.06), uv='box', vcol=dirt)
        for z, nz in ((d * 0.31, 1), (-d * 0.31, -1)):
            for y in (H - 0.24, H - 0.06):
                rivets(k, [((x, y, z), (0, 0, nz)) for x in np.arange(-w / 2 + 0.2, w / 2 - 0.1, 0.3)], 0.0105, col.shade(1.25), seg=6)
        for x in top[1:-1]:
            if min(abs(x - q) for q in xs) > 0.3:
                k.add('paint', dense(box(0.06, H - 0.3 - 2.75, d * 0.5, 0.005, 1), 0.5, 'y'), at=(x, (H - 0.3 + 2.75) / 2, 0), color=col, uv='box', vcol=dirt)
        # knees under the lintel
        for i, x in enumerate(xs):
            for s in (-1, 1):
                if (i == 0 and s < 0) or (i == n and s > 0):
                    continue
                a = 0.36
                o = [(0, 0), (s * a, 0), (s * a, -0.05), (s * 0.05, -a), (0, -a)]
                for z in (d * 0.33, -d * 0.33):
                    k.add('paint', prism(o, 0.014, 0.002, 1), at=(x, H - 0.29, z), color=col, uv='box')
                    nz = 1 if z > 0 else -1
                    rivets(k, [((x + s * q, H - 0.29 - p, z + nz * 0.007), (0, 0, nz)) for q, p in ((0.07, 0.05), (0.17, 0.05), (0.27, 0.05), (0.06, 0.15), (0.06, 0.26))], 0.0105, col.shade(1.25), seg=6)


# ═════════════════════════════ 1043 the floor, stored ═════════════════════════════

@landmark(1043, budget=25000)
def stored(k: Kit) -> None:
    (_old_floor if k.w > 2 else _stores)(k)


def _stores(k: Kit) -> None:
    """Steel rack w × h × d, front +Z: what a waterworks keeps, and what it has run out of."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.05
    k.overflow[4] = 0.05                      # tags on the shelf edges
    steel = '#55605f'
    dirt = grime(k, 0.6, 0.9, mottle=0.12, freq=3)
    ys = (0.10, 0.60, 1.08, 1.56, h - 0.06)
    with k.frame(at=(0, k.y0, 0)):
        for sx in (-1, 1):
            for sz in (-1, 1):
                x, z = sx * (w / 2 - 0.022), sz * (d / 2 - 0.022)
                k.add('paint', dense(box(0.044, h, 0.004, 0.0008, 1), 0.4, 'y'), at=(x, h / 2, z + sz * 0.019), color=steel, uv='box', vcol=dirt)
                k.add('paint', dense(box(0.004, h, 0.044, 0.0008, 1), 0.4, 'y'), at=(x + sx * 0.019, h / 2, z), color=steel, uv='box', vcol=dirt)
        for sx in (-1, 1):                    # braces in the ends
            for a, b in ((0.1, 1.08), (1.08, 0.1)):
                k.add('metal', bar((sx * (w / 2 - 0.004), a, -d / 2 + 0.03), (sx * (w / 2 - 0.004), b, d / 2 - 0.03), 0.02, 0.003), color='#7d8488')
        names = ('SCRAP', 'SPARE PARTS', 'SPARE TIME', 'SPARE FLOORS', '')
        for y, nm in zip(ys, names):
            k.add('paint', dense(box(w - 0.05, 0.035, d - 0.05, 0.003, 1), 0.3, 'x'), at=(0, y - 0.0175, 0), color='#7b8683', uv='box', vcol=dirt)
            if nm:
                with k.frame(at=(-w / 2 + 0.27, y - 0.0175, d / 2 - 0.0235)):
                    k.add('paint', prism(rrect(0.36, 0.062, 0.004, 2), 0.003, 0.001, 1), at=(0, 0, 0.003), color=CREAM, uv='box')
                    text(k, nm, 0.034, at=(0, 0, 0.0045), color=INK, weight=0.2, fit=0.32)
        # bottom: scrap, that is, everything that was still good last year
        y = ys[0]
        carton(k, 0.40, 0.26, 0.34, (-0.36, y, -0.02), 4)
        for i, (x, a) in enumerate(((0.02, 0), (0.05, 24))):
            k.add('paint', lathe([(0.055, -0.012), (0.15, -0.012), (0.15, 0.012), (0.055, 0.012), (0.055, -0.012)], 24, sharp=40), at=(x, y + 0.013 + i * 0.026, 0.03), rot=(0, a, 0), color=('#7a3b2a', '#8a5a3a')[i], uv='box')
        k.add('paint', lathe([(0.052, 0), (0.052, 0.34), (0.075, 0.34), (0.075, 0.36), (0.044, 0.36), (0.044, 0.02), (0, 0.02)], 20, sharp=40), at=(0.40, y, -0.08), rot=(0, 0, 0), color='#2f7d5a', uv='box')
        k.add('paint', lathe([(0.052, 0), (0.052, 0.22), (0.075, 0.22), (0.075, 0.24), (0.044, 0.24), (0.044, 0.02), (0, 0.02)], 20, sharp=40), at=(0.50, y, 0.06), color='#b5402c', uv='box')
        # spare parts: valves, a stack of gaskets, one wheel too many
        y = ys[1]
        for x, c, t in ((-0.42, '#2f7d5a', 10), (-0.12, '#b5402c', 55)):
            with k.frame(at=(x, y + 0.0675, 0.0), rot=(0, t, 0)):
                gate_valve(k, (0, 0, 0), (1, 0, 0), (0, 1, 0), 0.038, c, wheel_r=0.085)
        for i in range(5):
            k.add('rubber', torus(0.075, 0.009, 24, 6).move(0.20, y + 0.009 + i * 0.017, 0.05), color=('#26292b', '#6b2f22')[i % 2])
        with k.frame(at=(0.46, y + 0.155, -0.02), rot=(78, 12, 0)):
            handwheel(k, 0.15, WHEEL, spokes=5, seg=28)
        # spare time: a jar of it, sealed, and three stopped clocks
        y = ys[2]
        for i, x in enumerate((-0.46, -0.22, 0.03)):
            with k.frame(at=(x, y + 0.112, 0.06), rot=(-7, (8, -5, 3)[i], 0)):
                k.add('paint', lathe([(0.104, -0.03), (0.108, 0.0), (0.104, 0.012)], 28, sharp=40).rot(x=90), color=('#8e2a1e', '#d6b26a', '#2f6257')[i], uv='box')
                k.add('paint', disc(0.104, 28, axis='z'), at=(0, 0, 0.004), color='#efe6cf', uv='box', cull=False, crevice=0)
                for q in range(12):
                    a = q * TAU / 12
                    flat(k, 'paint', 0.006, 0.018, (0.084 * math.sin(a), 0.084 * math.cos(a), 0.0055), INK, rot=(0, 0, -math.degrees(a)))
                for L, a, ww in ((0.052, (55, 55, 55)[i], 0.010), (0.078, 355, 0.007)):
                    flat(k, 'paint', ww, L, (0.5 * L * math.sin(a * DEG), 0.5 * L * math.cos(a * DEG), 0.0075), '#1b1f20', rot=(0, 0, -a))
        k.add('gloss', lathe([(0, 0), (0.07, 0.002), (0.074, 0.02), (0.074, 0.17), (0.055, 0.195), (0.055, 0.21)], 24, sharp=45), at=(0.36, y, 0.02), color='#33524a', uv='box')
        k.add('metal', cyl(0.06, 0.03, seg=24, bevel=0.004).move(0.36, y + 0.222, 0.02), color='#9ba1a7')
        with k.frame(at=(0.36, y + 0.10, 0.0945)):
            k.add('paper', prism(rrect(0.10, 0.06, 0.003, 2), 0.0008), color='#ead9a6', uv='box')
            text(k, 'EMPTY', 0.02, at=(0, 0, 0.0002), color='#9c2f20', weight=0.2)
        # spare floors: out
        with k.frame(at=(0.12, ys[3] + 0.42 + 0.06, d / 2 - 0.05)):
            k.add('metal', rod((0, 0.03, 0), (0, 0, 0), 0.003, 6), color='#8b8f92')
            tag(k, 0.17, 0.12, ['SEE GAP'], 0.026, head='#9c2f20', title='OUT', string=0.05, roll=-5)
        # on top: a lantern and a coil of rope
        y = h - 0.06
        for i in range(4):
            k.add('fabric', torus(0.115 - 0.004 * (i % 2), 0.013, 28, 7).move(-0.34, y + 0.013 + i * 0.022, 0.0), color='#b79c6a')


def _old_floor(k: Kit) -> None:
    """Slabs of the missing floor on edge in a timber rack; w along the wall, front +Z. Each piece keeps its bit of yellow line."""
    w, h, d = k.w, k.h - 0.11, k.d            # reinforcement sticks out on top
    k.gap = 0.12
    raw = (1.3, 1.27, 1.2)
    with k.frame(at=(0, k.y0, 0)):
        # sleepers and uprights
        for z in (-d / 2 + 0.12, d / 2 - 0.1):
            k.add('oak', dense(box(w - 0.02, 0.1, 0.12, 0.006, 1), 0.5, 'x'), at=(0, 0.05, z), color='#a58560', grain='x')
        for x in (-w / 2 + 0.05, 0.0, w / 2 - 0.05):
            k.add('oak', box(0.085, h - 0.12, 0.085, 0.005, 1), at=(x, (h - 0.12) / 2 + 0.1, -d / 2 + 0.05), color='#a58560', grain='y')
            k.add('oak', box(0.085, 0.085, d - 0.06, 0.005, 1), at=(x, 0.142, 0), color='#9a7a55', grain='z')
        num = 0
        ty = 0.186
        bays = [(-w / 4, w / 2 - 0.16), (w / 4, w / 2 - 0.16)]
        for b, (xc, ww) in enumerate(bays):
            zz = -d / 2 + 0.16
            for j in range(3):
                num += 1
                t = 0.15
                lean = 4.5 + j * 0.6
                hh = (h - ty - 0.02) * (1.0, 0.86, 0.72)[j] * (1.0 if b == 0 else 0.93)
                wj = ww * (1.0, 0.94, 0.86)[(j + b) % 3]
                sx = xc + (ww - wj) / 2 * (-1 if (j + b) % 2 else 1)
                # sawn on three sides, one corner broken away, the top edge torn in two or three places
                cx, cy = wj * k.r(0.16, 0.3), hh * k.r(0.14, 0.26)
                sgn = -1 if (j + b) % 2 else 1
                e = [(wj / 2, 0), (wj / 2, hh - cy), (wj / 2 - cx * 0.35, hh - cy * 0.62), (wj / 2 - cx * 0.6, hh - cy * 0.4), (wj / 2 - cx, hh - 0.012),
                     (wj * 0.05, hh), (-wj * 0.02, hh - 0.05), (-wj * 0.12, hh - 0.042), (-wj * 0.17, hh), (-wj / 2, hh)]
                o = [(-wj / 2, 0)] + e
                if sgn < 0:
                    o = [(-x, y) for x, y in o][::-1]
                with k.frame(at=(sx, ty, zz + t / 2), rot=(-lean, 0, 0)):
                    g = dense(prism(o, t, 0.006, 1, sharp=20), 0.34, 'xy')
                    k.add('concrete', g, color=raw, uv='box', vcol=grime(k, 0.78, 0.6, mottle=0.2, freq=4))
                    # what was painted on it when it was a floor
                    zt = t / 2 + 0.0015
                    if (j + b) % 2 == 0:
                        flat(k, 'paint', 0.1, hh * 0.86, (-wj * 0.18, hh * 0.45, zt), '#d9a521')
                    else:
                        a, bb = wj * 0.46, hh * 0.2
                        k.add('paint', Geo([(-a, bb, zt), (-a, bb - 0.1, zt), (a, bb + 0.26, zt), (a, bb + 0.36, zt)], [[0, 1, 2, 3]]), color='#d9a521', uv='box', cull=False, crevice=0)
                    text(k, f'{num}/12', 0.17, at=(wj * 0.2, hh * (0.27 if num == 3 else 0.56), zt), color='#9c2f20', stencil=True, weight=0.2)
                    # rebar where it was torn
                    for q in range(4):
                        x = -wj / 2 + wj * (q + 0.6) / 4.2
                        if x * sgn > wj / 2 - cx:
                            continue
                        ln = k.r(0.07, 0.13)
                        k.add('metal', tube([(x, hh - 0.1, 0.0), (x, hh + ln * 0.45, 0.0), (x + k.r(-0.03, 0.03), hh + ln, k.r(-0.02, 0.03))], 0.011, 7, smooth=0), color='#6e4632')
                zz += t + 0.045
        # strap and paper
        for x in (-w / 4, w / 4):
            k.add('fabric', sweep(rrect(0.05, 0.003), fillet([(x, h * 0.86, -d / 2 + 0.01), (x, h * 0.80, d / 2 - 0.13), (x, h * 0.42, d / 2 - 0.06), (x, 0.13, d / 2 - 0.03)], 0.04, 3), up=(0, 0, 1)), color='#c8502e')
            k.add('metal', box(0.075, 0.11, 0.03, 0.006, 1), at=(x, h * 0.42, d / 2 - 0.03), rot=(-6, 0, 0), color='#9ba1a7')
        with k.frame(at=(-w / 4 + 0.32, h * 0.60, d / 2 - 0.115), rot=(-7, 0, 0)):
            k.add('paint', prism(rrect(0.46, 0.30, 0.012, 3), 0.008, 0.002, 1), color='#e9b62f', uv='box')
            lines(k, [('FLOOR', 1.9), ('DESCOPED Q3', 0.95), ('DO NOT REINSTATE', 0.78)], 0.036, (0, 0, 0.0042), INK, fit=0.42)


# ═════════════════════════════ 1044 door of Facilities ═════════════════════════════

@landmark(1044, budget=20000)
def wall_things(k: Kit) -> None:
    (_goods_lift if k.w > 2 else _switch_plates if k.d < 0.04 else _hose if k.h < 1 else _facilities_door)(k)


def _goods_lift(k: Kit) -> None:
    """Roller shutter of the goods lift, a hand's breadth open: rails, bottom bar with handles, drum housing with the floor dial, call
    station on the jamb. Below 2.4 m nothing stands more than 3 cm off the wall (the player walks along it). Back at −Z."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.13
    k.overflow[4] = 0.02                      # the dial
    zb = -d / 2
    dirt = grime(k, 0.62, 1.3, mottle=0.10, freq=2.2)
    col = k.accent('#76827e')
    ho = h - 0.36                              # lower edge of the drum housing
    cw = 2.06                                  # curtain between the rails
    with k.frame(at=(0, k.y0, 0)):
        # light from the cabin
        k.add('glow', plane(cw + 0.06, 0.066), at=(0, 0.034, zb + 0.002), color=(1.15, 0.60, 0.24), cull=False, crevice=0)
        # interlocking laths
        p = 0.088
        n = int((ho + 0.02 - 0.15) / p)
        xs = np.linspace(-cw / 2, cw / 2, 9)
        tone = [0.94 + 0.12 * k.r() for _ in range(n + 1)]
        rows, y0 = [], 0.15
        for i in range(n):
            for yy, zz in ((0.0, 0.003), (0.010, 0.012), (0.040, 0.0175), (0.074, 0.012)):
                rows.append([(x, y0 + i * p + yy, zb + zz + 0.0012 * math.sin(3.1 * x + i * 0.8)) for x in xs])
        rows.append([(x, y0 + n * p, zb + 0.003) for x in xs])

        def lath(P, N):
            i = np.clip(((P[:, 1] + k.h / 2 - y0) / p).astype(int), 0, n)
            return dirt(P, N) * np.array(tone)[i][:, None]
        k.add('paint', sheet(rows, sharp=38), color=col, uv='box', vcol=lath, cull=False)
        # bottom bar: angle, rubber lip, two handles, slide bolts
        k.add('paint', dense(box(cw - 0.01, 0.085, 0.020, 0.003, 1), 0.3, 'x'), at=(0, 0.112, zb + 0.012), color='#39423f', uv='box', vcol=dirt)
        k.add('rubber', box(cw - 0.02, 0.014, 0.012, 0.002, 1), at=(0, 0.064, zb + 0.012), color='#1b1c1d')
        for x in (-0.52, 0.52):
            k.add('metal', tube(fillet([(x - 0.085, 0.112, zb + 0.020), (x - 0.085, 0.112, zb + 0.029), (x + 0.085, 0.112, zb + 0.029), (x + 0.085, 0.112, zb + 0.020)], 0.006, 3), 0.0045, 8, smooth=0), color='#a9aeae')
        for s in (-1, 1):
            k.add('metal', box(0.13, 0.022, 0.008, 0.002, 1), at=(s * (cw / 2 - 0.09), 0.112, zb + 0.025), color='#8f9596', uv='box')
        # rails
        for s in (-1, 1):
            x = s * (cw / 2 + 0.045)
            k.add('paint', dense(box(0.13, ho, 0.008, 0.001, 1), 0.4, 'y'), at=(x + s * 0.02, ho / 2, zb + 0.004), color='#39423f', uv='box', vcol=dirt)
            k.add('paint', dense(box(0.07, ho, 0.020, 0.003, 1), 0.4, 'y'), at=(x - s * 0.01, ho / 2, zb + 0.018), color='#46504d', uv='box', vcol=dirt)
            bolt_row(k, [(x + s * 0.055, y) for y in np.arange(0.18, ho, 0.46)], 0.010, '#9a9890', z=zb + 0.008)
        # plate across the curtain
        with k.frame(at=(0.0, 1.52, zb + 0.0185)):
            k.add('paint', prism(rrect(0.78, 0.34, 0.014, 3), 0.004, 0.001, 1), at=(0, 0, 0.002), color=CREAM, uv='box', vcol=dirt)
            with k.frame(at=(0, 0, 0.0045)):
                text(k, 'GOODS LIFT', 0.066, at=(0, 0.095, 0), color=INK, weight=0.165)
                text(k, 'RATED LOAD: ONE (1) SCOPE', 0.036, at=(0, 0.0, 0), color='#9c2f20', weight=0.17, fit=0.7)
                text(k, 'NOT FOR EXITS', 0.036, at=(0, -0.085, 0), color=INK, weight=0.17)
                bolt_row(k, [(sx * 0.365, sy * 0.145) for sx in (-1, 1) for sy in (-1, 1)], 0.006, '#8b8176')
        # drum housing: folded sheet with straps
        dh = d - 0.004
        o = [(0, 0), (-dh, 0), (-dh, 0.25), (-dh * 0.62, 0.355), (0, 0.36)]
        k.add('paint', solid(dense(prism(o, w - 0.24, 0.004, 1, sharp=25), 0.35, 'z')._like(uv=None).rot(y=90)), at=(0, ho, zb), color='#39504a', uv='box', vcol=grime(k, 0.8, 5, mottle=0.12, freq=2))
        for x in (-(w - 0.24) / 2 + 0.03, -0.62, 0.62, (w - 0.24) / 2 - 0.03):
            k.add('paint', solid(prism([(a * 1.03 - (0.0 if a == 0 else 0.0), b * 1.006 if b else -0.003) for a, b in o], 0.05, 0.002, 1, sharp=25)._like(uv=None).rot(y=90)), at=(x, ho, zb), color='#2e403b', uv='box')
            rivets(k, [((x, ho + 0.05, zb + dh * 1.03), (0, 0, 1)), ((x, ho + 0.20, zb + dh * 1.03), (0, 0, 1))], 0.009, '#4d6059', seg=6)
        # the dial: it has been between two floors since the reorganisation
        with k.frame(at=(0, ho + 0.035, zb + dh + 0.001)):
            half = [(-0.235, 0), (0.235, 0)] + arc_pts(0, 0, 0.235, 0, 180, 24)[1:-1]
            k.add('brass', prism(half, 0.008, 0.002, 1), at=(0, 0, 0.004), color='#ffffff', uv='box')
            inn = [(-0.205, 0.012), (0.205, 0.012)] + arc_pts(0, 0.012, 0.205, 0, 180, 24)[1:-1]
            k.add('paint', prism(inn, 0.001), at=(0, 0, 0.0092), color='#f0e6cb', uv='box', cull=False, crevice=0)
            for i, nm in enumerate(('B2', 'B1', 'G', '3', '7', '9')):
                a = 168 - i * 156 / 5
                text(k, nm, 0.034, at=(0.165 * math.cos(a * DEG), 0.022 + 0.165 * math.sin(a * DEG), 0.0098), rot=(0, 0, a - 90), color=INK, weight=0.2)
            a = 152
            k.add('paint', Geo([(-0.009, -0.01, 0), (0.009, -0.01, 0), (0.002, 0.135, 0), (-0.002, 0.135, 0)], [[0, 1, 2, 3]]).rot(z=a - 90), at=(0, 0.024, 0.0135), color='#9c2f20', uv='box', cull=False, crevice=0)
            k.add('brass', cyl(0.018, 0.012, seg=14, axis='z'), at=(0, 0.024, 0.014), color='#ffffff')
        # call station
        with k.frame(at=(w / 2 - 0.07, 1.22, zb)):
            k.add('brass', prism(rrect(0.115, 0.27, 0.010, 3), 0.008, 0.002, 1), at=(0, 0, 0.004), color='#ffffff', uv='box')
            with k.frame(at=(0, 0.075, 0.008)):
                lamp(k, 0.016, (0.9, 0.05, 0.012))
            for y, c in ((0.015, '#e8e0cb'), (-0.045, '#26292b')):
                with k.frame(at=(0, y, 0.008)):
                    button(k, 0.015, c)
            text(k, 'COMING', 0.013, at=(0, 0.110, 0.008), color='#1d1910', weight=0.2)
            text(k, 'SINCE 1987', 0.0105, at=(0, -0.105, 0.008), color='#1d1910', weight=0.2)


def _switch_plates(k: Kit) -> None:
    """Labels that can be read from across the lobby, over the engraved ones of the marble switchboard (breakerPanel 2 at 1.3 x 1.7 m)."""
    k.gap = 1.0
    zb = -k.d / 2

    def label(s: str, x: float, y: float, w: float, h: float, size: float) -> None:
        with k.frame(at=(x, y, zb)):
            k.add('paint', prism(rrect(w, h, 0.004, 2), 0.003, 0.0008, 1).drop('nz'), at=(0, 0, 0.0015), color='#1b2a26', uv='box')
            text(k, s, size, at=(0, 0, 0.0032), color='#f1ead6', weight=0.18, fit=w - 0.02)
    sh = (k.h - 0.0075) / 4
    ys = [k.h / 2 - sh / 2 - i * (sh + 0.0025) for i in range(4)]
    label('LIGHT, HEAT AND POWER', 0, ys[0] + sh * 0.39, 0.46, 0.046, 0.026)
    for i, s in enumerate(('DAY', 'NIGHT', 'NEITHER', 'DAY AGAIN', 'SUNDAYS')):
        label(s, (i - 2) * 0.237, ys[1] - sh * 0.42, 0.185, 0.044, 0.024)
    label('FUSE 5 IS LOAD BEARING', 0, ys[2] - sh * 0.40, 0.52, 0.044, 0.025)


def _hose(k: Kit) -> None:
    """Canvas hose in loops over a saddle, brass branch pipe, plate; the wall is at −Z."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.08
    k.hangs = True
    zb = -d / 2
    with k.frame(at=(0, k.y0, 0)):
        yt = h - 0.20
        k.add('paint', prism(rrect(w - 0.02, 0.15, 0.012, 3), 0.004, 0.001, 1), at=(0, h - 0.08, zb + 0.002), color='#a63a2a', uv='box')
        text(k, 'IN CASE OF DEADLINE', 0.034, at=(0, h - 0.055, zb + 0.004), color='#f0e6cb', weight=0.2, fit=w - 0.08)
        text(k, 'POINT AT SOMEONE ELSE', 0.024, at=(0, h - 0.108, zb + 0.004), color='#f0e6cb', weight=0.18, fit=w - 0.08)
        k.add('paint', solid(prism([(0.0, 0.0)] + [(0.115 * math.cos(a * DEG), 0.115 * math.sin(a * DEG)) for a in np.linspace(0, 180, 13)], 0.10, 0.004, 1)), at=(0, yt - 0.10, zb + 0.055), color='#8e2a1e', uv='box')
        k.add('paint', prism([(0.135 * math.cos(a * DEG), 0.135 * math.sin(a * DEG)) for a in np.linspace(0, 180, 13)], 0.006, 0.002, 1), at=(0, yt - 0.10, zb + 0.108), color='#7c2418', uv='box')
        for i in range(6):
            a, b = 0.130 + 0.016 * (i // 2) + 0.004 * (i % 2), 0.235 + 0.018 * (i // 2)
            z = zb + (0.034 if i % 2 else 0.072)
            pts = []
            for t in np.arange(28) * TAU / 28:
                x, y = a * math.sin(t) * (1 + 0.10 * math.cos(t)), b * math.cos(t)
                pts.append((x + 0.006 * math.sin(i * 2.1), yt + 0.018 - b + y + (0.012 * (i // 2) if y > 0 else 0), z + 0.004 * math.sin(t * 3 + i)))
            k.add('fabric', tube(pts, 0.0175, 8, closed=True, smooth=0), color=lin('#b8a684').shade(0.9 + 0.05 * (i % 3)))
        q = [(0.10, yt - 0.30, zb + 0.10), (0.165, yt - 0.40, zb + 0.105), (0.175, yt - 0.47, zb + 0.10)]
        k.add('fabric', tube(q, 0.017, 8, smooth=4), color='#a89674')
        k.add('brass', lathe([(0.021, 0), (0.021, 0.03), (0.015, 0.05), (0.010, 0.15), (0.014, 0.155), (0.014, 0.175), (0, 0.175)], 16, sharp=40).rot(x=180), at=(0.175, yt - 0.455, zb + 0.10), color='#ffffff')


def _facilities_door(k: Kit) -> None:
    """Riveted door in its frame, front +Z. Somebody is in, somebody always is."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.06
    col = k.accent('#3f5f63')
    frame = '#23282a'
    dirt = grime(k, 0.6, 0.9, mottle=0.12, freq=3)
    zb = -d / 2
    fw = 0.13
    with k.frame(at=(0, k.y0, 0)):
        for x in (-w / 2 + fw / 2, w / 2 - fw / 2):
            k.add('paint', dense(box(fw, h, 0.05, 0.006, 2), 0.35, 'y'), at=(x, h / 2, zb + 0.025), color=frame, uv='box', vcol=dirt)
            bolt_row(k, [(x, y) for y in np.arange(0.2, h - 0.1, 0.42)], 0.014, '#8b8176', z=zb + 0.05)
        k.add('paint', dense(box(w - 2 * fw + 0.004, fw, 0.046, 0.006, 2), 0.35, 'x'), at=(0, h - fw / 2, zb + 0.023), color=frame, uv='box')
        k.add('paint', prism([(-w / 2, 0), (w / 2, 0), (w / 2, 0.02), (-w / 2, 0.02)], 0.06), at=(0, 0, zb + 0.03), color='#8a8d8c', uv='box')
        lw, lh = w - 2 * fw - 0.02, h - fw - 0.05
        zl = zb + 0.012
        # light under the door: they are in
        k.add('glow', plane(lw, 0.018), at=(0, 0.03, zl + 0.004), color=(0.55, 0.27, 0.07), cull=False, crevice=0)
        rp, yp = 0.17, 1.62
        # one even grid: a sheet with a hole in it takes the baked light in a star of long triangles
        k.add('paint', dense(box(lw, lh, 0.03, 0.005, 1).drop('nz'), 0.16, 'xy'), at=(0, 0.04 + lh / 2, zl + 0.015), color=col, uv='box', vcol=dirt)
        zt = zl + 0.03
        for y0, y1 in ((0.04, 0.16), (0.98, 1.08), (lh - 0.08, lh + 0.04)):
            k.add('paint', box(lw, y1 - y0, 0.008, 0.002, 1), at=(0, (y0 + y1) / 2, zt + 0.004), color=col.shade(0.9), uv='box', vcol=dirt)
            for y in (y0 + 0.03, y1 - 0.03):
                rivet_line(k, (-lw / 2 + 0.02, y, zt + 0.008), (lw / 2 - 0.02, y, zt + 0.008), 0.075, 0.009, col.shade(1.15))
        # porthole: brass ring, warm window, the leaves of a rubber plant against the light
        with k.frame(at=(0, yp, zt)):
            k.add('glow', disc(rp, 28, axis='z'), at=(0, 0, 0.003), color=(0.36, 0.20, 0.06), cull=False, crevice=0)
            k.add('paint', plane(0.008, 0.2), at=(0.045, -0.07, 0.0052), rot=(0, 0, -5), color='#14201a', uv='box', cull=False, crevice=0)
            for x, y, a, ln in ((0.09, -0.06, 28, 0.105), (-0.002, -0.045, 150, 0.10), (0.095, 0.02, 42, 0.095), (0.012, 0.035, 132, 0.09), (0.058, 0.09, 78, 0.085)):
                k.add('paint', prism(ellipse(ln, ln * 0.46, 12), 0.0008), at=(x, y, 0.0074), rot=(0, 0, a), color='#14201a', uv='box', cull=False, crevice=0)
            k.add('brass', lathe([(rp + 0.048, 0), (rp + 0.045, 0.012), (rp + 0.03, 0.02), (rp - 0.005, 0.018), (rp - 0.012, 0)], 36, sharp=35).rot(x=90), color='#ffffff')
            bolt_row(k, [((rp + 0.027) * math.cos(a), (rp + 0.027) * math.sin(a)) for a in np.arange(8) * TAU / 8 + 0.3], 0.009, '#8a6a30', z=0.018, slot='brass', washer=False)
            k.add('clear', disc(rp, 28, axis='z'), at=(0, 0, 0.012), color=(0.05, 0.055, 0.05), cull=False, crevice=0)
        # wheel of the bolt work
        with k.frame(at=(0.0, 1.14, zt), rot=(90, 0, 0)):
            k.add('metal', cyl(0.022, 0.05, seg=12).move(0, 0.025, 0), color='#9ba1a7')
            with k.frame(at=(0, 0.045, 0)):
                handwheel(k, 0.15, WHEEL, spokes=5, dish=0.1, seg=30)
        # letter flap with the backlog of requests
        with k.frame(at=(0, 0.74, zt)):
            k.add('brass', prism(rrect(0.40, 0.10, 0.012, 3), 0.008, 0.002, 1), at=(0, 0, 0.004), color=BRASS_OLD, uv='box')
            text(k, 'REQUESTS', 0.03, at=(0, 0.027, 0.008), color='#1d1910', weight=0.2)
            for i in range(11):
                a = k.r(-9, 9)
                k.add('paper', prism(rrect(k.r(0.2, 0.3), 0.0016, 0), 0.05 + k.r(0, 0.03)), at=(k.r(-0.03, 0.03), -0.028 + i * 0.0036, 0.028), rot=(0, a, 0), color=k.choice(['#f3eee0', '#efe3b8', '#e8dfcf', '#f6f3ea']), uv='box')
        # seven locks, seven eras
        xl = lw / 2 - 0.055
        locks = [(1.98, '#ffffff', 'brass', 2.1), (1.82, '#7d2a20', 'paint', 2.6), (1.46, '#ffffff', 'brass', 1.7), (1.30, '#2c4b7a', 'paint', 2.2), (0.90, '#c9ced2', 'metal', 2.4), (0.62, '#ffffff', 'brass', 1.9), (0.44, '#2a2c2e', 'paint', 2.8)]
        for y, c, slot, s in locks:
            k.add('metal', box(0.17, 0.034, 0.006, 0.001, 1), at=(xl + 0.03, y, zt + 0.012), color='#8f9599', uv='box')
            k.add('metal', tube([(xl - 0.01, y, zt + 0.012), (xl - 0.01, y, zt + 0.034), (xl + 0.012, y, zt + 0.034), (xl + 0.012, y, zt + 0.012)], 0.004, 6, smooth=0), color='#8f9599')
            with k.frame(at=(xl, y + 0.004, zt + 0.026), rot=(0, 0, k.r(-7, 7))):
                padlock(k, s, c, slot)
        # card on the porthole side
        with k.frame(at=(-0.24, 1.27, zt + 0.0008), rot=(0, 0, 3.5)):
            k.add('paper', prism(rrect(0.19, 0.13, 0.004, 2), 0.0012), color='#ead9a6', uv='box')
            lines(k, ['BACK IN', '5 MINUTES', ('1974', 0.8)], 0.02, (0, 0, 0.0008), '#3a3226', fit=0.17)


# ═════════════════════════════ 1045 plan B ═════════════════════════════

@landmark(1045, budget=20000)
def afloat(k: Kit) -> None:
    (_rowing_boat if k.h > 0.5 else _boom if k.d < 0.4 else _water)(k)


def _water(k: Kit) -> None:
    """Standing black water, w × d, its surface in the middle of the box: a mirror with long low waves (1 to 2 mm) that hardly breathes, so
    that lamps and pipes draw out into calm streaks; at three times the slope their reflections fall apart into contour lines, like on oil.
    Mirror-dark metal instead of a dark varnish: from high above real water shows a twentieth of the light, and that reads as a hole.
    Large pieces carry a few sheets of what somebody threw off a deck."""
    w, d = k.w, k.d
    k.gap = 1.0
    k.hangs = True
    k.overflow[2] = k.overflow[3] = 0.04      # the waves
    step = 0.15 if w * d < 60 else 0.27
    nx, nz = max(2, round(w / step)), max(2, round(d / step))
    waves = []
    for i in range(9):
        L = (0.62, 0.74, 0.9, 1.1, 1.35, 1.6, 2.1, 2.7, 3.4)[i] * (1.0 if step < 0.2 else 1.5)
        a = k.r(0, TAU)
        waves.append((TAU / L * math.cos(a), TAU / L * math.sin(a), k.r(0, TAU), 0.0060 * L / TAU * (0.7 + 0.6 * k.r())))

    def y(x, z):
        return sum(A * math.sin(kx * x + kz * z + p) for kx, kz, p, A in waves)
    rows = [[(-w / 2 + w * i / nx, y(-w / 2 + w * i / nx, d / 2 - d * j / nz), d / 2 - d * j / nz) for i in range(nx + 1)] for j in range(nz + 1)]
    k.add('chrome', sheet(rows, sharp=80), color='#84958f', cull=False, crevice=0)
    if w * d > 110 and w < 9:
        for x, z, r, s, c in ((0.15, 1.75, 24, 1.0, '#e6dfcb'), (0.62, 2.35, -37, 1.0, '#ddd3b6'), (3.55, 1.05, 71, 1.0, '#e9e4d6'), (3.35, -1.75, 12, 1.25, '#e9b62f'),
                              (1.0, -2.35, -58, 1.0, '#e6dfcb'), (-0.75, -0.7, 8, 1.1, '#d9cfb4'), (2.75, 2.9, 44, 0.9, '#e6dfcb'), (0.2, -1.3, 83, 0.8, '#efe9da')):
            pw, pd = 0.30 * s, 0.42 * s
            g = [[((u - 0.5) * pw, 0.010 + 0.022 * max(0, u - 0.72) * (1 + v) + 0.02 * max(0, 0.2 - v), -(v - 0.5) * pd) for u in (0, 0.33, 0.66, 1)] for v in (0, 0.33, 0.66, 1)]
            k.add('paper', sheet(g, sharp=80), at=(x, 0, z), rot=(0, r, 0), color=c, uv='box', cull=False, crevice=0)


def _boom(k: Kit) -> None:
    """Floating boom across the mouth of a chamber: barrels on a rope, afloat in the middle of the box; w = its length."""
    w = k.w
    k.gap = 0.2
    k.hangs = True
    r = 0.098
    n = max(3, round(w / 0.74))
    p = w / n
    L = p - 0.13
    wet = lambda P, N: np.outer(np.where(P[:, 1] < 0.012, 0.42, 1.0), np.ones(3))
    k.add('fabric', tube([(-w / 2, 0.0, 0)] + [(-w / 2 + p * i, -0.012, 0) for i in range(1, n)] + [(w / 2, 0.0, 0)], 0.017, 7, smooth=4), color='#b7a37a')
    for i in range(n):
        x, dy, a = -w / 2 + p * (i + 0.5), 0.008 * math.sin(i * 2.3), 2.2 * math.sin(i * 1.7)
        prof = [(0.028, -L / 2), (r * 0.72, -L / 2 + 0.012), (r * 0.96, -L / 2 + 0.05), (r, -L / 2 + 0.085), (r, -0.055), (r, 0.055), (r, L / 2 - 0.085), (r * 0.96, L / 2 - 0.05), (r * 0.72, L / 2 - 0.012), (0.028, L / 2)]
        with k.frame(at=(x, dy, 0), rot=(0, a, 0)):
            k.add('paint', lathe(prof, 20, sharp=50).rot(z=90), color='#a23a1c', uv='box', vcol=wet)
            k.add('paint', lathe([(r + 0.0015, -0.055), (r + 0.0015, 0.055)], 20).rot(z=90), color='#b3aa94', uv='box', vcol=wet)


def _rowing_boat(k: Kit) -> None:
    """Clinker-built boat, bow at +x; the box bottom is 12 cm under water. `color` = hull."""
    L, H, W = k.w - 0.16, k.h - 0.14, k.d   # painter, sheer and buoy stick out
    k.gap = 0.2
    hull = k.accent('#e8e0cb')
    with k.frame(at=(0, k.y0, 0)):
        nx, planks = 15, 6
        us = np.linspace(0, 1, nx)

        def half(u, v):                       # half breadth at station u, height v (0 keel … 1 gunwale)
            b = (W / 2 - 0.03) * (1 - abs(2 * u - 0.86) ** 2.9 * (1.0 if u > 0.43 else 0.42))
            return max(0.015, b) * (v ** 0.42)

        def yy(u, v):
            sheer = H * (0.72 + 0.28 * (2 * u - 0.86) ** 2)
            keel = 0.02 + 0.14 * max(0, u - 0.72) ** 1.3 * 3
            return keel + (sheer - keel) * v
        for s in (-1, 1):
            for p in range(planks):
                v0, v1 = p / planks, (p + 1) / planks + 0.03
                out = 0.007 * 1
                g = [[(-L / 2 + 0.03 + (L - 0.06) * u, yy(u, max(v, 0.001)), s * (half(u, max(v, 0.001)) + (out if v == v0 else 0))) for u in us] for v in (v0, (v0 + v1) / 2, min(1.0, v1))]
                sh = sheet(g, sharp=50)
                a = sh if s > 0 else sh.flip()
                c = hull if p < planks - 1 else lin('#d8492f')
                k.add('paint', a, color=c.shade(0.94 + 0.02 * p), uv='box', cull=False)
                inn = [[(-L / 2 + 0.03 + (L - 0.06) * u, yy(u, max(v, 0.001)), s * max(0.003, half(u, max(v, 0.001)) - 0.013)) for u in us] for v in (v0, (v0 + v1) / 2, min(1.0, v1))]
                sh = sheet(inn, sharp=50)
                k.add('oak', sh.flip() if s > 0 else sh, color='#b08a5c', uv='box', cull=False)
        # gunwale, transom, stem, thwarts, ribs
        for s in (-1, 1):
            k.add('oak', sweep(rrect(0.035, 0.03, 0.006, 1), [(-L / 2 + 0.03 + (L - 0.06) * u, yy(u, 1), s * half(u, 1)) for u in us]), color='#9a7448')
        tr = [(half(0, v) * s, yy(0, v)) for s, vs in ((1, np.linspace(0.02, 1, 7)), (-1, np.linspace(1, 0.02, 7))) for v in vs]
        k.add('oak', prism([(a, b) for a, b in tr], 0.035, 0.004, 1).rot(y=90), at=(-L / 2 + 0.03, 0, 0), color='#9a7448')
        k.add('oak', sweep(rrect(0.05, 0.04, 0.008, 1), [(L / 2 - 0.05, yy(1, 0) - 0.02, 0), (L / 2 - 0.02, yy(1, 1) + 0.05, 0)], up=(1, 0, 0)), color='#8a6238')
        for u in (0.12, 0.42, 0.68):
            y = yy(u, 0.68)
            k.add('oak', box(0.22, 0.026, 2 * half(u, 0.68) - 0.02, 0.005, 1), at=(-L / 2 + L * u, y, 0), color='#b08a5c', grain='z')
        for s in (-1, 1):                     # oars, shipped
            a, b = (-L * 0.40, yy(0.2, 0.86) + 0.05, s * 0.20), (L * 0.36, yy(0.8, 0.86) + 0.08, s * 0.11)
            k.add('oak', rod(a, b, 0.019, 10), color='#c9a676')
            k.add('paint', box(0.42, 0.012, 0.12, 0.005, 1), at=(a[0] - 0.12, a[1], a[2]), color='#d8492f')
        # name on the bow, both sides, and the ring buoy on the middle thwart
        for s in (-1, 1):
            g = lettering('PLAN B', 0.12, 0.2, seg=2, split=0.3)

            def wrap(p, s=s):
                x = L * 0.16 + p[:, 0] * s
                u = (x + L / 2 - 0.03) / (L - 0.06)
                y = yy(0.66, 0.62) + p[:, 1]
                z = [half(a, (b - yy(a, 0)) / (yy(a, 1) - yy(a, 0))) + 0.012 for a, b in zip(u, y)]
                return np.stack([x, y, s * np.array(z)], 1)
            k.add('paint', g.deform(wrap), color='#24433b', uv='box', cull=False, crevice=0)
        with k.frame(at=(-L * 0.08, yy(0.42, 0.68) + 0.09, 0.05), rot=(18, 20, 0)):
            for q in range(8):
                pts = [(0.25 * math.cos(a), 0, 0.25 * math.sin(a)) for a in np.linspace(q * TAU / 8, (q + 1) * TAU / 8, 5)]
                k.add('fabric', tube(pts, 0.055, 10, smooth=0, caps=None), color='#d8492f' if q % 2 else '#efe8d8')
        # painter
        k.add('fabric', tube(catmull([(L / 2 - 0.03, yy(1, 1), 0), (L / 2 + 0.05, yy(1, 1) - 0.1, 0.03), (L / 2 - 0.0, 0.12, 0.05)], 6), 0.012, 6, smooth=0), color='#cbb78c')


# ═════════════════════════════ 1046 pier lamp ═════════════════════════════

def _swan_neck(k: Kit, light, shade: Col) -> None:
    """Enamel shade on a swan neck, caged jar; the wall is at −Z. Light: `visual.lights`."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.28
    q = w / 0.56
    r = w / 2 - 0.004
    zb = -d / 2
    zc = d / 2 - r
    with k.frame(at=(0, k.y0, 0)):
        yl = h * 0.5
        k.add('paint', prism(rrect(0.13 * q, 0.26 * q, 0.02 * q, 3), 0.02, 0.004, 1), at=(0, h * 0.62, zb + 0.01), color=IRON, uv='box')
        bolt_row(k, [(0, h * 0.62 + 0.095 * q), (0, h * 0.62 - 0.095 * q)], 0.011 * q, '#8b8176', z=zb + 0.02)
        k.add('paint', tube(catmull([(0, h * 0.62, zb + 0.02), (0, h * 0.66, zb + 0.14 * q), (0, h - 0.03, zb + (zc - zb) * 0.55), (0, h - 0.05, zc - 0.02 * q), (0, yl + 0.1 * q, zc)], 6), 0.021 * q, 10, smooth=0), color=IRON)
        k.add('paint', lathe([(r, yl - 0.05 * q), (r, yl - 0.035 * q), (r * 0.72, yl + 0.02 * q), (r * 0.36, yl + 0.075 * q), (0.05 * q, yl + 0.1 * q), (0.045 * q, yl + 0.16 * q), (0, yl + 0.165 * q)], 32, sharp=45), at=(0, 0, zc), color=shade)
        k.add('gloss', lathe([(0.0, yl + 0.085 * q), (0.05 * q, yl + 0.09 * q), (r * 0.34, yl + 0.068 * q), (r * 0.70, yl + 0.014 * q), (r * 0.985, yl - 0.04 * q)][::-1], 32, sharp=60), at=(0, 0, zc), color='#e8e2cf')
        k.add('glow', lathe([(0, yl - 0.19 * q), (0.04 * q, yl - 0.182 * q), (0.066 * q, yl - 0.14 * q), (0.066 * q, yl + 0.02 * q), (0.03 * q, yl + 0.06 * q)], 16, sharp=70), at=(0, 0, zc), color=light, cull=False, crevice=0)
        for i in range(6):
            a = i * TAU / 6
            c, s = math.cos(a) * q, math.sin(a) * q
            k.add('metal', tube([(0.085 * c, yl + 0.03 * q, zc + 0.085 * s), (0.092 * c, yl - 0.12 * q, zc + 0.092 * s), (0.05 * c, yl - 0.21 * q, zc + 0.05 * s), (0, yl - 0.225 * q, zc)], 0.0045 * q, 5, smooth=3), color='#7d8488')
        k.add('metal', torus(0.091 * q, 0.0045 * q, 18, 5).move(0, yl - 0.07 * q, zc), color='#7d8488')


def _work_lamp(k: Kit) -> None:
    """Enamel shade on a steel rod, hook and rose at the top of the box. The inside is a reflector in full light: it is drawn luminous,
    brighter towards the jar, because light baked a hand's breadth from the lamp comes out in blots. Light: `visual.lights`."""
    w, h = k.w, k.h
    k.gap = 0.05
    R = w / 2 - 0.004
    shade = k.accent('#2f6257')
    with k.frame(at=(0, k.y0, 0)):
        H = R * 0.74
        out = [(R, 0.004), (R, 0.016), (R * 0.93, 0.036), (R * 0.80, H * 0.44), (R * 0.58, H * 0.72), (R * 0.32, H * 0.90), (0.062, H * 0.97), (0.058, H + 0.075), (0.040, H + 0.11), (0.013, H + 0.12)]
        k.add('paint', lathe(out, 44, sharp=48), color=shade)
        k.add('paint', torus(R - 0.002, 0.0055, 44, 6).move(0, 0.006, 0), color='#e8e2cf')
        inn = [(R * 0.985, 0.012), (R * 0.90, 0.040), (R * 0.77, H * 0.43), (R * 0.55, H * 0.70), (R * 0.30, H * 0.87), (0.0, H * 0.90)]
        y0 = -k.h / 2

        def near(P, N):                      # bright round the jar, two thirds darker at the rim
            q = np.hypot(P[:, 0], P[:, 2]) / R
            m = 0.22 + 0.78 * np.clip(1.05 - q, 0, 1) ** 1.25
            return np.stack([m, m ** 1.12, m ** 1.3], 1)
        dome = lathe([(r, q) for (r0, q0), (r1, q1) in zip(inn, inn[1:]) for r, q in ((r0, q0), ((r0 + r1) / 2, (q0 + q1) / 2))] + [inn[-1]], 44, sharp=80).flip()
        k.add('glow', dome, color=(0.34, 0.215, 0.115), vcol=near, cull=False, crevice=0)
        # jar and guard
        k.add('glow', lathe([(0, H * 0.18), (0.034, H * 0.20), (0.056, H * 0.36), (0.056, H * 0.72), (0.04, H * 0.88)], 20, sharp=80), color=(1.0, 0.68, 0.36), cull=False, crevice=0)
        for i in range(8):
            a = i * TAU / 8
            c, s = math.cos(a), math.sin(a)
            k.add('metal', tube([(0.082 * c, H * 0.86, 0.082 * s), (0.092 * c, H * 0.34, 0.092 * s), (0.055 * c, H * 0.06, 0.055 * s), (0, H * 0.02, 0)], 0.0035, 5, smooth=3), color='#59615f')
        for yy, r in ((H * 0.62, 0.090), (H * 0.30, 0.091)):
            k.add('metal', torus(r, 0.0035, 20, 5).move(0, yy, 0), color='#59615f')
        # rod, hook, rose, and the cable that was added later
        k.add('metal', rod((0, H + 0.11, 0), (0, h - 0.02, 0), 0.011, 10), color='#4a5250')
        k.add('paint', lathe([(0.075, h - 0.03), (0.075, h - 0.004), (0.0, h - 0.004)][::1], 24, sharp=40), color='#2b3433')
        k.add('paint', lathe([(0.014, h - 0.11), (0.05, h - 0.06), (0.075, h - 0.03)], 24, sharp=60), color='#2b3433')
        n = 9
        k.add('rubber', tube([((0.018 + 0.010 * math.sin(i * 1.3)) * math.cos(i * 1.7), H + 0.12 + (h - H - 0.2) * i / n, (0.018 + 0.010 * math.sin(i * 1.3)) * math.sin(i * 1.7)) for i in range(n + 1)], 0.0045, 6, smooth=4), color='#17181a')


@landmark(1046, budget=6000, hangs=True)
def caged_lamp(k: Kit) -> None:
    """Large: sodium lamp of the canal. Small (w < 0.5): warm white, over notices and work places; `color` = shade."""
    if k.h > 1.2:
        _work_lamp(k)
    elif k.w > 0.5:
        _swan_neck(k, (0.75, 0.27, 0.035), GATE)
    else:
        _swan_neck(k, (0.62, 0.40, 0.19), k.accent(GATE))
