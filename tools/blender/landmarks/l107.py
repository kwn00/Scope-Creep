"""SC-107, quarantine: the machines of a clean island inside a bunker, and the paperwork behind it.

    1070  the crown: ring lamp and air-handling unit over the cage (hangs)
    1071  observation window: four people in overalls behind glass, with score cards (0.12 m in front of the wall, 0.17 m in it)
    1072  remote handling unit: crane rail, telescopic mast and a claw that holds one form (hangs, w along the rail)
    1073  specimen tanks: what becomes of one small box
    1074  decontamination portal: jamb (narrow) and head (wide)
    1075  projector post of the barrier: emits towards +x and +z
    1076  small steelwork, by proportion: plinth · notice stand · take-a-number machine · back board of a neon · video wall · wall collar of a
          duct · end panel for cabinets · directory · tray for opinions · lunch
    1077  files: cards, pulls and open drawers for a wall of drawers (flat; the fronts are panels of the level), a range of
          cabinets (deep), a double range (deep and longer than 5 m)
    1078  outside of the records vault: belt course and fluted glass with cold light behind it · the frame of its hatch (small)
    1079  the in-tray: one pile of paper, floor to ceiling
"""
from __future__ import annotations

import math

import numpy as np

from kinds.machines import (
    INK, SAFETY_R, SAFETY_Y, bolt_geo, bolt_row, dark, dense, flat, grime, lines as _lines, plate, solid, tag, text as _text,
)
from kinds._lettering import lettering, text_round, width as text_width
from kit import *
from landmarks import landmark

ENAMEL = '#dfe5e6'
SHADOW = '#a9b3b7'
BLUE = '#1c56a0'
NAVY = '#1d3550'
GRAPH = '#2a3036'
YEL = '#e0a01a'
PUTTY = '#b9ab8d'
RUST = '#8c4627'
UMBER = '#3a2b20'
CYAN = (0.05, 0.30, 0.95)       # glow: stays blue under the exposure of a basement
ICE = (1.25, 1.5, 1.7)


def text(k: Kit, s: str, h: float, at=(0, 0, 0), rot=(0, 0, 0), color: Col = INK, *, slot='paint', weight=0.17, track=0.2, stencil=False,
         wide=1.0, align='center', fit: float | None = None, lift=0.002, seg=3) -> None:
    """Words on the XY plane of the frame. Large models are stored in coarser steps than small ones: print gets 2 mm of air.
    Every letter is there twice, the second time facing backwards (nobody sees it) in another colour: the simplifier of the
    engine keeps vertices where two colours meet, so words stay words at every distance."""
    if fit:
        h = min(h, h * fit / max(1e-6, text_width(s, h, weight, track, wide)))
    g = lettering(s, h, weight, track, seg, stencil, wide, align).move(z=lift)
    if slot == 'glow':
        _text(k, s, h, at, rot, color=color, slot=slot, weight=weight, track=track, stencil=stencil, wide=wide, align=align, lift=lift, seg=seg)
        return
    k.add(slot, g, at, rot, color, uv='box', cull=False, crevice=0)
    k.add(slot, g.flip(), at, rot, '#141618' if sum(lin(color).rgb) > 0.6 else '#e8e8e8', uv='box', cull=False, crevice=0)


def lines(k: Kit, rows, size: float, at=(0, 0, 0), *a, **kw) -> None:
    _lines(k, rows, size, (at[0], at[1], at[2] + 0.0015), *a, **kw)


def pol(r: float, deg: float, y: float) -> tuple[float, float, float]:
    """Yaw like the game: 0 = +z, 90 = +x."""
    return (r * math.sin(deg * DEG), y, r * math.cos(deg * DEG))


def sector(r0: float, r1: float, a0: float, a1: float, y: float, n=4, up=False) -> Geo:
    """Flat piece of a ring, facing down (or up)."""
    v = []
    for i in range(n + 1):
        a = a0 + (a1 - a0) * i / n
        v += [pol(r0, a, y), pol(r1, a, y)]
    g = Geo(v, [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2] for i in range(n)])
    s = g.face_normals()[0][0, 1]
    return g if (s > 0) == up else g.flip()


def i_section(h, w, tf, tw):
    x, y, a = w / 2, h / 2, tw / 2
    return [(-x, -y), (x, -y), (x, -y + tf), (a, -y + tf), (a, y - tf), (x, y - tf), (x, y), (-x, y), (-x, y - tf), (-a, y - tf), (-a, -y + tf), (-x, -y + tf)]


def hazard(k: Kit, w: float, h: float, at=(0, 0, 0), rot=(0, 0, 0), pitch=None, a: Col = SAFETY_Y, b: Col = '#17191b') -> None:
    """Striped band on the XY plane."""
    p = pitch or h * 1.5
    with k.frame(at=at, rot=rot):
        flat(k, 'paint', w, h, (0, 0, 0), a)
        polys = []
        x = -w / 2 - h
        while x < w / 2:
            q = [(x, -h / 2), (x + p / 2, -h / 2), (x + p / 2 + h, h / 2), (x + h, h / 2)]
            q = clip_x(q, -w / 2, w / 2)
            if len(q) > 2:
                polys.append(Geo([(px, py, 0.0016) for px, py in q], [list(range(len(q)))]))
            x += p
        if polys:
            k.add('paint', join(polys), color=b, uv='box', cull=False, crevice=0)


def clip_x(p, x0, x1):
    for s, c in ((1, x0), (-1, x1)):
        o = []
        for i in range(len(p)):
            a, b = p[i - 1], p[i]
            da, db = s * (a[0] - c), s * (b[0] - c)
            if (da >= 0) != (db >= 0):
                t = da / (da - db)
                o.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            if db >= 0:
                o.append(b)
        p = o
        if len(p) < 3:
            return []
    return p


# ═════════════════════════════ 1070 the crown ═════════════════════════════

@landmark(1070, budget=25000, hangs=True)
def crown(k: Kit) -> None:
    """Outer ring: a duct that breathes out clean air and carries the lamps. Hub: filters and operating lamps. y = 0 is the
    lower edge of the box, its top is the ceiling. Main ducts leave at the south, east and west (stubs at y 1.5)."""
    k.gap = 0.08
    R1, R0 = k.w / 2 - 0.06, k.w / 2 - 0.66
    top = k.h
    dusty = grime(k, 0.93, 1.0, mottle=0.05, freq=1.5)
    with k.frame(at=(0, k.y0, 0)):
        # ── ring duct
        k.add('paint', lathe([(R1 - 0.03, 0.10), (R1, 0.13), (R1, 0.50), (R1 - 0.03, 0.53), (R0 + 0.03, 0.53), (R0, 0.50), (R0, 0.13), (R0 + 0.03, 0.10), (R1 - 0.03, 0.10)], 72, sharp=40), color=ENAMEL, uv='box', vcol=dusty)
        k.add('paint', lathe([(R1 + 0.003, 0.20), (R1 + 0.003, 0.44)], 72), color=BLUE, uv='box', cull=False, crevice=0)
        k.add('paint', lathe([(R0 - 0.003, 0.46), (R0 - 0.003, 0.40)], 72), color=BLUE, uv='box', cull=False, crevice=0)
        for s, yaw, h in (('QUARANTINE', 0, 0.15), ('AIR UNIT 107', 90, 0.15), ('QUARANTINE', 180, 0.15), ('AIR UNIT 107', 270, 0.15),
                          ('ALL OPINIONS ARE FILTERED HOURLY', 45, 0.062), ('DO NOT BREATHE AHEAD OF SCHEDULE', 135, 0.062), ('ALL OPINIONS ARE FILTERED HOURLY', 225, 0.062), ('DO NOT BREATHE AHEAD OF SCHEDULE', 315, 0.062)):
            text_round(k, s, h, R1 + 0.003, at=(0, 0.32, 0), yaw=yaw, color='#eef3f5', lift=0.003)
            if h < 0.1:  # once more, facing inwards, see text()
                g = lettering(s, h).deform(lambda p, a0=yaw * DEG: np.stack([np.sin(p[:, 0] / (R1 + 0.003) + a0) * (R1 + 0.006), p[:, 1], np.cos(p[:, 0] / (R1 + 0.003) + a0) * (R1 + 0.006)], 1))
                k.add('paint', g.flip(), at=(0, 0.32, 0), color='#141618', uv='box', cull=False, crevice=0)
        # bolted joints every 15 degrees
        n = 24
        for i in range(n):
            a = (i + 0.5) * 360 / n
            with k.frame(rot=(0, a, 0)):
                k.add('paint', box(0.045, 0.075, 0.014, 0.003, 1), at=(0, 0.155, R1 + 0.006), color=SHADOW, uv='box')
                k.add('paint', box(0.045, 0.07, 0.014, 0.003, 1), at=(0, 0.482, R1 + 0.006), color=SHADOW, uv='box')
                k.add('paint', box(0.045, 0.014, R1 - R0 - 0.02, 0.003, 1), at=(0, 0.536, (R1 + R0) / 2), color=SHADOW, uv='box')
                k.add('paint', box(0.045, 0.36, 0.012, 0.003, 1), at=(0, 0.315, R0 - 0.005), color=SHADOW, uv='box')
                with k.frame(at=(0, 0, R1 + 0.013)):
                    bolt_row(k, [(0, 0.155)], 0.0095, '#7e878d', washer=False)
        # ── the light: twenty-four lamps in a steel trough
        rm0, rm1 = R0 + 0.12, R1 - 0.12
        for r in (rm0 - 0.018, rm1 + 0.018):
            k.add('metal', lathe([(r - 0.009, 0.102), (r + 0.009, 0.102), (r + 0.009, 0.066), (r - 0.009, 0.066), (r - 0.009, 0.102)][::-1], 72, sharp=40), color='#8b949a', uv='box')
        lamps = [sector(rm0, rm1, (i + 0.5) * 15 - 6.9, (i + 0.5) * 15 + 6.9, 0.094, 4) for i in range(n)]
        k.add('glow', join(lamps), color=ICE, cull=False, crevice=0)
        k.add('paint', lathe([(rm0 - 0.02, 0.098), (rm1 + 0.02, 0.098)], 72), color='#6b757b', uv='box', cull=False, crevice=0)
        # a blue line inside: the machine is armed
        k.add('glow', lathe([(R0 - 0.004, 0.225), (R0 - 0.004, 0.19)], 72), color=CYAN, cull=False, crevice=0)
        # clean air leaves through eight nozzles that lean inwards
        for i in range(8):
            with k.frame(at=pol(R0 - 0.005, i * 45 + 22.5, 0.30), rot=(0, i * 45 + 202.5, 0)):
                k.add('metal', lathe([(0.062, 0), (0.062, 0.018), (0.04, 0.026), (0.036, 0.09), (0.05, 0.15), (0.028, 0.10)], 8, sharp=40).rot(x=112), color='#aab2b8')
        # ── hub
        hub = [(0.70, 0.74), (0.80, 0.74), (0.97, 0.86), (1.0, 0.90), (1.0, 1.84), (1.08, 1.86), (1.08, 1.93), (1.26, 1.95), (1.26, top - 0.002)]
        k.add('paint', lathe(hub, 56, sharp=35), color=ENAMEL, uv='box', vcol=dusty)
        k.add('metal', torus(0.985, 0.017, 48, 5), at=(0, 0.875, 0), color='#99a2a8')
        k.add('paint', lathe([(1.003, 0.95), (1.003, 1.06)], 56), color=BLUE, uv='box', cull=False, crevice=0)
        with k.frame(at=(0, 1.95, 0), rot=(0, 0, 0)):
            for i in range(12):
                with k.frame(at=pol(1.17, i * 30, 0.0), rot=(90, 0, 0)):
                    k.add('metal', bolt_geo(0.013, 0.011, washer=False), color='#7e878d', uv='box')
        for yaw in (45, 180, 315):
            text_round(k, '107', 0.36, 1.0, at=(0, 1.44, 0), yaw=yaw, color=BLUE, weight=0.2, lift=0.003)
        for yaw in (135, 225):  # intake grilles
            with k.frame(rot=(0, yaw, 0)):
                k.add('paint', lathe([(1.004, 1.24), (1.004, 1.66)], 6, arc=26).rot(y=-13), color='#20262a', uv='box', cull=False, crevice=0)
                for j in range(9):
                    k.add('paint', lathe([(1.002, 0), (1.026, 0.008), (1.022, 0.016), (1.002, 0.026)], 6, arc=27).rot(y=-13.5).move(y=1.25 + j * 0.046), color=SHADOW, uv='box')
        # filter ceiling and seven operating lamps
        k.add('paint', lathe([(0, 0.78), (0.74, 0.78)], 48).flip(), color='#59646b', uv='box', cull=False, crevice=0)
        k.add('perf', lathe([(0, 0.752), (0.745, 0.752)], 48).flip(), color='#c9d0d3', cull=False, crevice=0)
        for i in range(7):
            x, _, z = (0, 0, 0) if i == 6 else pol(0.47, i * 60 + 30, 0)
            R = 0.23 if i == 6 else 0.185
            drop = 0.66 if i == 6 else 0.63
            with k.frame(at=(x, drop, z), rot=(0, i * 60 + 30, 0)):
                with k.frame(rot=(0 if i == 6 else 7, 0, 0)):
                    k.add('metal', rod((0, 0.05, 0), (0, 0.13, 0), 0.03, 10), color='#7d868c')
                    k.add('gloss', lathe([(R * 0.80, -0.055), (R, -0.05), (R, -0.02), (R * 0.9, 0.03), (R * 0.45, 0.07), (0, 0.075)], 22, sharp=40), color='#e8edee')
                    k.add('metal', lathe([(R * 0.80, -0.02), (R * 0.80, -0.055)], 22), color='#c6ced2', cull=False)
                    k.add('glow', disc(R * 0.80, 22).flip(), at=(0, -0.03, 0), color=(1.5, 1.6, 1.65), cull=False, crevice=0)
                    for j in range(3):  # bars in front of the lens
                        k.add('metal', box(R * 1.6, 0.008, 0.01), at=(0, -0.052, 0), rot=(0, j * 60, 0), color='#59636a', uv='box')
        k.add('gloss', lathe([(0, 0.36), (0.028, 0.37), (0.034, 0.42), (0.026, 0.5), (0.034, 0.56), (0.05, 0.6)], 14, sharp=50), color=YEL)
        # ── arms: four rigid ducts, four flexible ones
        for i in range(8):
            a = i * 45 + 22.5
            with k.frame(rot=(0, a, 0)):
                rm = (R0 + R1) / 2
                if i % 2 == 0:
                    p = fillet([(0, 1.30, 0.94), (0, 1.30, 1.55), (0, 1.02, rm), (0, 0.54, rm)], 0.34, 5)
                    k.add('paint', sweep(rrect(0.40, 0.27, 0.035, 2), p, up=(0, 1, 0), sharp=40), color=ENAMEL, uv='box', vcol=dusty)
                    k.add('paint', box(0.52, 0.39, 0.03, 0.006, 1), at=(0, 1.30, 1.01), color=SHADOW, uv='box')
                    k.add('paint', box(0.52, 0.03, 0.39, 0.006, 1), at=(0, 0.56, rm), color=SHADOW, uv='box')
                    with k.frame(at=(0, 1.30, 1.026)):
                        bolt_row(k, [(sx * 0.225, y) for sx in (-1, 1) for y in (-0.12, 0.12)], 0.013, '#7e878d', washer=False)
                    q = np.array([0, 1.30, 1.22])
                    k.add('paint', box(0.412, 0.282, 0.06, 0.036, 2), at=q, color=YEL, uv='box')
                else:
                    pts = catmull([(0, 1.28, 0.96), (0, 1.36, 1.25), (0, 1.34, 1.75), (0, 1.12, 2.28), (0, 0.80, rm), (0, 0.56, rm)], 7)
                    m = len(pts) - 1
                    k.add('metal', tube(pts, 0.125, 8, smooth=0, scale=lambda t: 1.0 + 0.085 * (1 if round(t * m) % 2 else -1)).shade(80), color='#aeb6ba', uv='box')
                    for q, d_ in (((0, 1.29, 1.02), (0, 0.18, 1)), ((0, 0.575, rm), (0, 1, 0))):
                        k.add('metal', cyl(0.152, 0.05, seg=16).align(d_, q), color='#7e888e', uv='box')
        # main duct stubs with flanges
        for a in (0, 90, 270):
            with k.frame(at=(0, 1.50, 0), rot=(0, a, 0)):
                k.add('metal', rod((0, 0, 0.93), (0, 0, 1.36), 0.24, 28), color='#b4bcc0')
                k.add('paint', cyl(0.30, 0.03, seg=24, axis='z'), at=(0, 0, 1.33), color=SHADOW)
                k.add('paint', cyl(0.31, 0.03, seg=24, axis='z'), at=(0, 0, 1.02), color=SHADOW)
        # ── suspension
        for i in range(8):
            x, _, z = pol((R0 + R1) / 2, i * 45, 0)
            k.add('paint', rod((x, 0.54, z), (x, top, z), 0.013, 8), color=GRAPH)
            k.add('metal', cyl(0.026, 0.17, seg=8), at=(x, 0.86, z), color='#97a0a6')
            k.add('paint', box(0.13, 0.04, 0.13, 0.008, 1), at=(x, 0.555, z), color=GRAPH, uv='box')
            k.add('paint', box(0.16, 0.016, 0.16, 0.004, 1), at=(x, top - 0.01, z), color=GRAPH, uv='box')
        # cables from the hub to the lamps
        for i in range(8):
            a = i * 45 + 4
            p = [pol(1.0, a, 1.76), pol(1.35, a + 2, 1.42), pol(1.95, a + 4, 1.02), pol(2.45, a + 3, 0.86), pol(R0 + 0.12, a + 1, 0.55)]
            k.add('rubber', tube(p, 0.012, 5, 4), color='#1a1c1e')


# ═════════════════════════════ 1071 observation window ═════════════════════════════

def _observer(k: Kit, col: Col, head: float, lean=0.0, tilt=0.0) -> None:
    """Upper half of somebody in an overall, flattened to 0.2 m, on the origin (counter height); shoulders at `head` − 0.2."""
    c = lin(col)
    sh = head - 0.2
    n = 18

    def ring(y, w, d, x=0.0):
        return [(x + w * math.cos(i / n * TAU), y, -d * math.sin(i / n * TAU)) for i in range(n)]
    k.add('fabric', loft([ring(-0.1, 0.215, 0.07), ring(sh * 0.35, 0.225, 0.074, lean * 0.3), ring(sh * 0.75, 0.25, 0.075, lean * 0.7), ring(sh - 0.01, 0.235, 0.07, lean), ring(sh + 0.045, 0.12, 0.06, lean), ring(sh + 0.075, 0.085, 0.055, lean)], sharp=80, soft=True), color=c, uv='box')
    with k.frame(at=(lean, head, 0.0), rot=(0, 0, tilt)):
        k.add('fabric', sphere(0.15, 18, 11).scale(0.94, 1.1, 0.50).shade(90, True), color=c, uv='box')
        vis = lambda r_, f: [[(r_ * math.sin(a) * math.cos(b) * 0.94, r_ * math.sin(b) * 1.05, r_ * math.cos(a) * math.cos(b) * 0.525) for a in np.linspace(-60 * f, 60 * f, 11) * DEG] for b in np.linspace(-26 * f, 28 * f, 6) * DEG]
        k.add('rubber', sheet(np.array(vis(0.1545, 1.0)), sharp=80), color='#15181b', cull=False, uv='box')
        k.add('gloss', sheet(np.array(vis(0.158, 0.86)), sharp=80), color='#2c4356', cull=False, uv='box')
        k.add('glow', plane(0.05, 0.012), at=(-0.045, 0.045, 0.0845), rot=(-14, -24, 4), color=(0.5, 0.42, 0.3), cull=False, crevice=0)


def _arm(k: Kit, pts, col: Col, glove: Col = '#2a6a60') -> None:
    p = catmull(pts, 5)
    k.add('fabric', tube(p, 0.05, 10, smooth=0, caps='round', scale=lambda t: 1.08 - 0.28 * t + 0.05 * math.sin(t * 40)).shade(80, True), color=col, uv='box')
    e = p[-1]
    d_ = (p[-1] - p[-3]) / np.linalg.norm(p[-1] - p[-3])
    k.add('rubber', tube([e - d_ * 0.03, e + d_ * 0.05, e + d_ * 0.095], 0.043, 9, 3, caps='round', scale=lambda t: 1 - 0.3 * abs(t - 0.45)), color=glove)


def _card(k: Kit, s: str, at, roll: float) -> None:
    with k.frame(at=at, rot=(0, 0, roll)):
        k.add('paper', box(0.40, 0.29, 0.008, 0.002, 1), color='#f4f1e6', uv='box')
        text(k, s, 0.19, at=(0, 0, 0.0045), color='#16222e', weight=0.2, fit=0.33)


@landmark(1071, budget=20000)
def observation(k: Kit) -> None:
    """Centre plane: the wall lies 2.5 cm in front of it. They have been asked to stay neutral."""
    w, h, d = k.w, k.h, k.d
    zf, zb = d / 2, -d / 2
    zw = zf - 0.12
    fr = 0.21
    ow, oh = w - 2 * fr, h - 2 * fr
    k.add('paint', prism(rrect(w, h, 0.11, 5), 0.118, 0.012, 2, holes=[rrect(ow, oh, 0.09, 5)]).drop('nz'), at=(0, 0, zf - 0.06), color=NAVY, uv='box', cull=False)
    bolts = [(x, sy * (h / 2 - 0.055)) for sy in (-1, 1) for x in np.linspace(-w / 2 + 0.12, w / 2 - 0.12, max(4, round(w / 0.26)))]
    bolts += [(sx * (w / 2 - 0.055), y) for sx in (-1, 1) for y in np.linspace(-h / 2 + 0.24, h / 2 - 0.24, 5)]
    with k.frame(at=(0, 0, zf - 0.001)):
        bolt_row(k, bolts, 0.0135, '#8e9aa3', washer=False)
    k.add('rubber', prism(rrect(ow + 0.03, oh + 0.03, 0.1, 5), 0.03, 0.004, 1, holes=[rrect(ow - 0.03, oh - 0.03, 0.07, 5)]), at=(0, 0, zf - 0.075), color='#101214')
    text(k, 'OBSERVATION', 0.105, at=(0, -h / 2 + 0.128, zf), color='#e9eff2', track=0.55, weight=0.19)
    text(k, 'PLEASE DO NOT WAVE BACK', 0.05, at=(0, h / 2 - 0.125, zf), color='#a9bfd0', track=0.4)
    for sx in (-1, 1):  # tally lamps
        k.add('glow', disc(0.026, 14, axis='z'), at=(sx * (w / 2 - 0.5), h / 2 - 0.125, zf + 0.003), color=(0.9, 0.05, 0.02), cull=False, crevice=0)
        k.add('metal', torus(0.03, 0.006, 16, 6).rot(x=90), at=(sx * (w / 2 - 0.5), h / 2 - 0.125, zf + 0.002), color='#9aa4ab')
    # ── the room behind it: a warm wall, 17 cm away
    def warm(P, N):
        y = np.clip((P[:, 1] + oh / 2) / oh, 0, 1)
        x = np.abs(P[:, 0]) / (ow / 2)
        m = (0.40 + 0.75 * y ** 1.4) * (1 - 0.35 * x ** 3)
        return np.stack([m, m * (0.93 + 0.07 * y), m * (0.82 + 0.18 * y)], 1)
    k.add('glow', plane(ow + 0.06, oh + 0.06, 16, 8), at=(0, 0, zb + 0.012), color=(0.60, 0.335, 0.13), vcol=warm, cull=False, crevice=0)
    for s in (-1, 1):
        k.add('paint', box(0.016, oh + 0.04, zw - zb + 0.004), at=(s * (ow / 2 + 0.004), 0, (zw + zb) / 2), color='#a98d62', uv='box', cull=False)
        k.add('paint', box(ow + 0.04, 0.016, zw - zb + 0.004), at=(0, s * (oh / 2 + 0.004), (zw + zb) / 2), color='#a98d62', uv='box', cull=False)
    k.add('glow', box(ow - 0.3, 0.014, 0.02), at=(0, oh / 2 - 0.012, zw - 0.01), color=(1.3, 0.95, 0.55), cull=False, crevice=0)
    # things on their wall: a growth chart, files, a clock
    zz = zb + 0.02
    with k.frame(at=(0.02, 0.27, zz)):
        k.add('paper', box(0.66, 0.44, 0.006), color='#d9c9a2', uv='box')
        pts = [(-0.26, -0.15, 0.006), (-0.1, -0.14, 0.006), (0.04, -0.1, 0.006), (0.14, 0.0, 0.006), (0.2, 0.13, 0.006), (0.225, 0.2, 0.006)]
        k.add('paint', sweep(rrect(0.016, 0.004), pts, up=(0, 0, 1)), color='#a5301c', uv='box')
        for a, b in (((-0.28, -0.17, 0.005), (0.28, -0.17, 0.005)), ((-0.28, -0.17, 0.005), (-0.28, 0.18, 0.005))):
            k.add('paint', bar(a, b, 0.008, 0.003, up=(0, 0, 1)), color='#3b2a1c', uv='box')
        text(k, 'SCOPE', 0.05, at=(-0.13, 0.14, 0.004), color='#3b2a1c')
    x = -ow / 2 + 0.08
    y0 = 0.12
    k.add('paint', box(1.0, 0.02, 0.05), at=(-ow / 2 + 0.5, y0 - 0.01, zz + 0.02), color='#4a3524', uv='box')
    while x < -ow / 2 + 0.95:
        bw, bh = k.r(0.03, 0.06), k.r(0.19, 0.25)
        k.add('paint', box(bw - 0.004, bh, 0.035, 0.003, 1), at=(x + bw / 2, y0 + bh / 2, zz + 0.02), color=k.choice(['#5c3a22', '#6e4a2a', '#3c4a4f', '#7a2f1d', '#8a6a3a', '#45301f']), uv='box')
        x += bw
    # ── console along the glass
    yc = -oh / 2 + 0.2
    k.add('paint', prism([(-0.10, -0.2), (0.062, -0.2), (0.062, 0.03), (-0.02, 0.03), (-0.10, -0.03)], ow).rot(y=90), at=(0, yc, zw - 0.06 - 0.04), color='#2b2f33', uv='box')
    for i in range(46):
        x = -ow / 2 + 0.1 + (ow - 0.2) * i / 45 + k.r(-0.012, 0.012)
        c = k.choice([(0.05, 0.5, 0.12), (0.9, 0.35, 0.03), (0.9, 0.35, 0.03), (0.7, 0.05, 0.02), (0.5, 0.45, 0.32)])
        k.add('glow', disc(0.009, 6, axis='z'), at=(x, yc - 0.075 + (0.034 if i % 3 == 0 else 0), zw + 0.003), color=c, cull=False, crevice=0, blink=(k.r(0.1, 0.5), k.r()) if i % 7 == 0 else None)
    for x in (-1.05, 1.12):  # screens seen from behind
        k.add('plastic', box(0.36, 0.24, 0.05, 0.012, 2), at=(x, yc + 0.14, zw - 0.075), color='#24282b', uv='box')
        k.add('plastic', box(0.08, 0.05, 0.04), at=(x, yc + 0.02, zw - 0.075), color='#24282b', uv='box')
    # ── the audience
    zo = zw - 0.092
    with k.frame(at=(-1.62, yc - 0.02, zo)):
        _observer(k, '#e6e9e8', 0.56)
        _arm(k, [(-0.21, 0.31, 0), (-0.29, 0.20, 0.02), (-0.20, 0.30, 0.05), (-0.115, 0.42, 0.055)], '#dfe3e2')
        _arm(k, [(0.21, 0.31, 0), (0.33, 0.22, 0.02), (0.40, 0.42, 0.03), (0.39, 0.56, 0.04)], '#dfe3e2')
        _card(k, '4.5', (0.40, 0.80, 0.03), -5)
    with k.frame(at=(-0.48, yc - 0.02, zo)):
        _observer(k, YEL, 0.60, lean=0.02)
        _arm(k, [(-0.20, 0.35, 0), (-0.32, 0.38, 0.02), (-0.22, 0.52, 0.05), (-0.085, 0.585, 0.055)], YEL)
        _arm(k, [(0.24, 0.35, 0), (0.36, 0.38, 0.02), (0.26, 0.52, 0.05), (0.125, 0.585, 0.055)], YEL)
        for s in (-1, 1):  # field glasses
            k.add('rubber', cyl(0.038, 0.075, 0.046, seg=14, axis='z', bevel=0.004), at=(0.02 + s * 0.043, 0.615, 0.058), color='#14171a')
            k.add('gloss', disc(0.035, 14, axis='z'), at=(0.02 + s * 0.043, 0.615, 0.0965), color='#4a6f86', cull=False)
    with k.frame(at=(0.62, yc - 0.02, zo)):
        _observer(k, '#e6e9e8', 0.53, lean=-0.02, tilt=5)
        _arm(k, [(-0.23, 0.29, 0), (-0.32, 0.16, 0.02), (-0.2, 0.09, 0.042), (-0.06, 0.12, 0.05)], '#dfe3e2')
        _arm(k, [(0.20, 0.29, 0), (0.33, 0.20, 0.02), (0.40, 0.36, 0.03), (0.38, 0.50, 0.04)], '#dfe3e2')
        _card(k, 'NO', (0.37, 0.75, 0.03), 6)
        with k.frame(at=(-0.03, 0.14, 0.072), rot=(-9, 0, -4)):  # clipboard
            k.add('ply', box(0.23, 0.31, 0.006, 0.002, 1), color='#b98a55')
            k.add('paper', plane(0.20, 0.27), at=(0, -0.012, 0.0045), color='#f1ecdb', uv='box', cull=False)
            k.add('metal', box(0.10, 0.028, 0.012, 0.004, 1), at=(0, 0.142, 0.007), color='#8f979d')
    with k.frame(at=(1.72, yc - 0.03, zo)):  # this one has seen enough
        c = '#5b86ad'
        n = 16
        ring = lambda x, y, rx, ry: [(x, y + ry * math.sin(i / n * TAU), rx * 0.48 * math.cos(i / n * TAU)) for i in range(n)]
        k.add('fabric', solid(loft([ring(0.34, 0.0, 0.085, 0.10), ring(0.22, 0.05, 0.09, 0.15), ring(0.06, 0.07, 0.085, 0.14), ring(-0.04, 0.08, 0.05, 0.08)], sharp=80, soft=True)), color=c, uv='box')
        with k.frame(at=(-0.13, 0.135, 0.01), rot=(0, 0, 68)):
            k.add('fabric', sphere(0.145, 16, 10).scale(0.92, 1.08, 0.5).shade(90, True), color=c, uv='box')
            k.add('gloss', sheet(np.array([[(0.15 * math.sin(a) * math.cos(b) * 0.92, 0.15 * math.sin(b), 0.152 * math.cos(a) * math.cos(b) * 0.52) for a in np.linspace(-52, 52, 9) * DEG] for b in np.linspace(-22, 24, 5) * DEG]), sharp=80), color='#223445', cull=False, uv='box')
        _arm(k, [(0.16, 0.10, 0.025), (0.05, 0.03, 0.045), (-0.12, 0.02, 0.048), (-0.25, 0.03, 0.044)], '#517da3')
        for i, (x, y, s) in enumerate(((-0.02, 0.36, 0.06), (0.07, 0.46, 0.085), (0.18, 0.59, 0.12))):
            text(k, 'Z', s, at=(x, y, -0.06), rot=(0, 0, -8 + 6 * i), color='#4a2f18', weight=0.2)
    k.add('clear', plane(ow + 0.02, oh + 0.02), at=(0, 0, zw + 0.012), color=(0.03, 0.035, 0.04), cull=False, crevice=0)


# ═════════════════════════════ 1072 remote handling ═════════════════════════════

@landmark(1072, budget=24500, hangs=True)
def handler(k: Kit) -> None:
    """Rail along x under the ceiling. The mast hangs a quarter of the way from the +x end; it holds one sheet of paper, very firmly."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.4
    wear = grime(k, 0.9, 1.0, mottle=0.12, freq=1.2)
    xc = w * 0.255
    with k.frame(at=(0, h / 2, 0)):
        # ── rail
        yb = -0.36
        k.add('paint', dense(prism(i_section(0.36, 0.24, 0.026, 0.02), w - 0.02), 0.6, 'z')._like(uv=None).rot(y=90), at=(0, yb, 0), color=YEL, uv='box', vcol=wear)
        nh = max(2, round(w / 2.1))
        for i in range(nh):
            x = -w / 2 + 0.35 + (w - 0.7) * i / (nh - 1)
            k.add('paint', box(0.30, 0.018, 0.34, 0.003, 1), at=(x, -0.010, 0), color=GRAPH, uv='box')
            for s in (-1, 1):
                k.add('paint', box(0.16, 0.17, 0.016, 0.003, 1), at=(x, -0.10, s * 0.075), color=GRAPH, uv='box')
            with k.frame(at=(x, -0.10, 0.084)):
                bolt_row(k, [(-0.05, 0.03), (0.05, 0.03), (-0.05, -0.04), (0.05, -0.04)], 0.013, '#878f95', washer=False)
        for s in (-1, 1):  # end stops
            k.add('paint', box(0.03, 0.44, 0.30, 0.004, 1), at=(s * (w / 2 - 0.02), yb, 0), color=GRAPH, uv='box')
            k.add('rubber', cyl(0.05, 0.1, seg=14, axis='x', bevel=0.01), at=(s * (w / 2 - 0.085), yb - 0.09, 0.075), color='#15181a')
            for sz in (-1, 1):
                hazard(k, 0.5, 0.30, at=(s * (w / 2 - 0.29), yb, sz * 0.0125), rot=(0, 0 if sz > 0 else 180, 0), pitch=0.2)
        for sz in (-1, 1):
            with k.frame(at=(0, yb, sz * 0.0115), rot=(0, 0 if sz > 0 else 180, 0)):
                for x in (-w * 0.30, -w * 0.02):
                    text(k, 'REMOTE HANDLING', 0.17, at=(x * sz, 0, 0), color=INK, weight=0.2, stencil=True)
        # cable loops on their own little rail
        k.add('metal', box(w - 0.3, 0.03, 0.035, 0.003, 1), at=(0, -0.155, -0.16), color='#7f888e', uv='box')
        x0 = -w / 2 + 0.25
        nl = max(3, round((xc - 0.5 - x0) / 0.62))
        for i in range(nl + 1):
            x = x0 + (xc - 0.5 - x0) * i / nl
            k.add('plastic', box(0.07, 0.06, 0.06, 0.008, 1), at=(x, -0.195, -0.16), color='#22262a', uv='box')
            if i < nl:
                x1 = x0 + (xc - 0.5 - x0) * (i + 1) / nl
                for q, r_, c in ((0, 0.013, '#17191b'), (0.03, 0.010, BLUE)):
                    sag = 0.30 - q * 1.6
                    k.add('rubber', tube([(x, -0.22, -0.165 - q), (x + (x1 - x) * 0.17, -0.22 - sag * 0.72, -0.165 - q), (x + (x1 - x) * 0.5, -0.22 - sag, -0.165 - q), (x + (x1 - x) * 0.83, -0.22 - sag * 0.72, -0.165 - q), (x1, -0.22, -0.165 - q)], r_, 6, 4), color=c)
        with k.frame(at=(xc, 0, 0)):
            # ── trolley
            for s in (-1, 1):
                k.add('paint', prism([(-0.5, -0.40), (0.5, -0.40), (0.5, -0.62), (0.36, -0.74), (-0.36, -0.74), (-0.5, -0.62)], 0.022, 0.004, 1), at=(0, 0, s * 0.172), color=ENAMEL, uv='box')
                for x in (-0.33, 0.33):
                    k.add('metal', cyl(0.075, 0.05, seg=22, axis='z', bevel=0.006), at=(x, -0.452, s * 0.145), color='#868f95')
                    k.add('paint', cyl(0.042, 0.03, seg=14, axis='z', bevel=0.005), at=(x, -0.452, s * 0.195), color=GRAPH)
                with k.frame(at=(0, -0.57, s * 0.1835), rot=(0, 0 if s > 0 else 180, 0)):
                    text(k, 'SWL 5000 KG', 0.085, color=NAVY, weight=0.2)
            k.add('paint', box(0.84, 0.20, 0.33, 0.02, 2), at=(0, -0.66, 0), color=ENAMEL, uv='box')
            k.add('paint', cyl(0.105, 0.36, seg=22, axis='x', bevel=0.012), at=(-0.24, -0.60, 0.33), color=BLUE)
            k.add('paint', join([cyl(0.118, 0.008, seg=22, axis='x').move(x=-0.24 + i * 0.03) for i in range(-4, 5)]), at=(0, -0.60, 0.33), color=lin(BLUE).shade(0.8), uv='box')
            k.add('paint', box(0.16, 0.20, 0.24, 0.02, 2), at=(0.04, -0.60, 0.30), color=GRAPH, uv='box')
            k.add('paint', box(0.30, 0.22, 0.26, 0.012, 1), at=(0.62, -0.60, 0.0), color=SHADOW, uv='box')  # drive cabinet
            plate(k, 0.26, 0.10, ['LAST LOAD', '0.005 KG'], 0.026, at=(0.62, -0.60, -0.131), rot=(0, 180, 0))
            for j, c in enumerate(((0.05, 0.6, 0.12), (0.9, 0.36, 0.03), (0.7, 0.04, 0.02))):
                k.add('glow', cyl(0.028, 0.034, seg=12), at=(0.44, -0.795 - j * 0.037, 0.0), color=c, cull=False, crevice=0, blink=(0.5, 0.2) if j == 1 else None)
            k.add('plastic', cyl(0.03, 0.02, seg=12), at=(0.44, -0.768, 0), color='#1a1d20')
            # ── telescopic mast
            y = -0.74
            secs = [(0.31, 0.62, YEL, 'paint'), (0.24, 0.50, ENAMEL, 'paint'), (0.175, 0.42, '#c2c9cd', 'metal')]
            for i, (s, L, c, slot) in enumerate(secs):
                k.add(slot, box(s, L, s, 0.014, 2), at=(0, y - L / 2, 0), color=c, uv='box')
                k.add('paint', box(s + 0.04, 0.07, s + 0.04, 0.012, 2), at=(0, y - L + 0.03, 0), color=GRAPH, uv='box')
                k.add('metal', box(0.03, L - 0.1, 0.012), at=(s * 0.28, y - L / 2 + 0.03, s / 2 + 0.005), color='#6d767c', uv='box')
                k.add('metal', join([box(0.03, 0.012, 0.012).move(s * 0.28, y - 0.03 - q * 0.032, s / 2 + 0.014) for q in range(int((L - 0.14) / 0.032))]), color='#8a939a', uv='box')
                y -= L
            with k.frame(at=(-0.05, -1.05, 0.157)):
                text(k, '107', 0.13, color=INK, weight=0.2, stencil=True)
            hel = [(0.215 * math.cos(t * TAU * 7), -0.80 - 1.48 * t - 0.02 * math.sin(t * 40), 0.215 * math.sin(t * TAU * 7)) for t in np.linspace(0, 1, 7 * 14 + 1)]
            k.add('rubber', tube(hel, 0.017, 6, smooth=0), color='#17191c')
            # ── wrist
            k.add('metal', cyl(0.165, 0.03, seg=28, bevel=0.005), at=(0, y - 0.015, 0), color='#8e979d')
            k.add('paint', cyl(0.135, 0.15, seg=28, bevel=0.012), at=(0, y - 0.105, 0), color=ENAMEL)
            k.add('paint', cyl(0.1375, 0.035, seg=28), at=(0, y - 0.09, 0), color=BLUE)
            y -= 0.19
            for s in (-1, 1):
                k.add('paint', prism([(-0.09, 0.02), (0.09, 0.02), (0.09, -0.10), (0.05, -0.19), (-0.05, -0.19), (-0.09, -0.10)], 0.035, 0.006, 1).rot(y=90), at=(s * 0.085, y, 0), color=GRAPH, uv='box')
                k.add('metal', cyl(0.045, 0.03, seg=16, axis='x', bevel=0.005), at=(s * 0.118, y - 0.12, 0), color='#a7b0b6')
            k.add('metal', sphere(0.085, 18, 12), at=(0, y - 0.12, 0), color='#8b949a')
            y -= 0.20
            k.add('paint', lathe([(0.0, -0.20), (0.15, -0.20), (0.22, -0.17), (0.255, -0.10), (0.255, -0.04), (0.20, 0.0), (0.11, 0.03), (0, 0.03)], 30, sharp=40), at=(0, y, 0), color=YEL, uv='box')
            k.add('glow', lathe([(0.257, -0.085), (0.257, -0.06)], 30), at=(0, y, 0), color=CYAN, cull=False, crevice=0)
            k.add('gloss', lathe([(0, -0.232), (0.04, -0.225), (0.052, -0.20)], 16, sharp=60), at=(0.09, y, 0.06), color='#0c1014')
            k.add('glow', disc(0.012, 8).flip(), at=(-0.09, y - 0.204, 0.05), color=(0.8, 0.03, 0.02), cull=False, crevice=0)
            # ── three fingers
            tip = y - 0.80
            for i in range(3):
                with k.frame(at=(0, y, 0), rot=(0, 30 + i * 120, 0)):
                    A, B, D_, E = (0.21, -0.12), (0.47, -0.30), (0.43, -0.60), (0.03, -0.80)
                    P = lambda q: (0, q[1], q[0])
                    for s in (-1, 1):  # links are pairs of plates
                        off = (s * 0.032, 0, 0)
                        for (a, b), ww in (((A, B), 0.085), ((B, D_), 0.075)):
                            va, vb = np.array(P(a)) + off, np.array(P(b)) + off
                            k.add('paint', sweep(rrect(0.014, ww, 0.004, 1), [va, vb], up=(0, 0.6, 0.8)), color=YEL, uv='box')
                    for q, r_ in ((A, 0.042), (B, 0.05), (D_, 0.044)):
                        k.add('metal', cyl(r_, 0.10, seg=16, axis='x', bevel=0.006), at=P(q), color='#6f787e')
                    k.add('paint', solid(loft([[(x * f, yy + q * f2, z) for x, q in rrect(0.056, 0.085, 0.012, 2)] for z, yy, f, f2 in ((0.45, -0.61, 1.0, 1.0), (0.30, -0.71, 1.0, 1.0), (0.14, -0.775, 1.0, 0.7), (0.045, -0.795, 1.0, 0.45))])), color=GRAPH, uv='box')
                    k.add('rubber', box(0.066, 0.085, 0.035, 0.01, 2), at=(0, -0.795, 0.032), color='#191c1f', uv='box')
                    k.add('rubber', join([box(0.07, 0.008, 0.04).move(0, -0.825 + q * 0.02, 0.03) for q in range(4)]), color='#26292c', uv='box')
                    # hydraulics
                    a, b = np.array((0, -0.05, 0.235)), np.array((0, -0.40, 0.505))
                    m = a + (b - a) * 0.58
                    k.add('paint', rod(a, m, 0.028, 12, 0.004), color=GRAPH)
                    k.add('chrome', rod(m, b, 0.013, 10), color='#dfe5e8')
                    k.add('metal', cyl(0.028, 0.05, seg=12, axis='x'), at=b, color='#6f787e')
                    k.add('metal', bar(b, P(B), 0.03, 0.02), color='#6f787e', uv='box')
                    k.add('rubber', tube([(0.03, -0.0, 0.2), (0.06, -0.06, 0.34), (0.05, -0.22, 0.46), (0.03, -0.36, 0.49)], 0.009, 6, 5), color=BLUE)
            # ── the load
            rows = []
            n = 7
            for j in range(n + 1):
                t = j / n
                rows.append([(x, tip + 0.03 - 0.56 * t, 0.012 * math.sin(t * 3.6) + 0.05 * (x / 0.19) ** 2 * t + 0.02 * t * x / 0.19) for x in np.linspace(-0.19, 0.19, 7)])
            g = sheet(np.array(rows[::-1]), sharp=80)
            k.add('paper', g, color='#f5f2e8', uv='box', cull=False, crevice=0.2)
            k.add('paper', g.flip().move(z=-0.0015), color='#eeeadd', uv='box', cull=False, crevice=0.2)
            for q in (1, -1):
                with k.frame(at=(0, tip - 0.10, q * 0.005), rot=(-4 * q, 0 if q > 0 else 180, 0)):
                    text(k, 'FORM 107-B', 0.044, at=(0, -0.045, 0.006), color=NAVY, weight=0.2)
                    text(k, 'REQUEST TO HOLD A FORM', 0.017, at=(0, -0.092, 0.007), color=INK)
                    for r_ in range(7):
                        k.add('paint', plane(0.28 if r_ % 3 else 0.18, 0.007), at=(-0.0 if r_ % 3 else -0.05, -0.13 - r_ * 0.028, 0.009 + r_ * 0.0012), color='#8b8f93', uv='box', cull=False, crevice=0)


# ═════════════════════════════ 1073 specimen tanks ═════════════════════════════

def _growth(k: Kit, n: int, s0: float, R: float, H: float, y0: float) -> list[tuple[np.ndarray, float, float]]:
    """Boxes that bud from boxes: (centre, size, yaw)."""
    out = [(np.array([0.0, y0 + s0 / 2, 0.0]), s0, k.r(-14, 14))]
    dirs = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, 1, 0), (0, 1, 0), (0, 0, 1), (0, 0, -1), (0.7, 0.7, 0), (-0.7, 0.7, 0), (0, 0.7, 0.7)]
    guard = 0
    while len(out) < n and guard < n * 80:
        guard += 1
        p, s, a = out[k.ri(max(0, len(out) - 22), len(out) - 1)] if len(out) > 1 else out[0]
        q = s0 * k.r(0.30, 1.02)
        dv = np.array(k.choice(dirs)) * ((s + q) * 0.47) + np.array([k.r(-1, 1), k.r(-0.4, 0.4), k.r(-1, 1)]) * s * 0.22
        c = p + dv
        if math.hypot(c[0], c[2]) + q * 0.66 > R or c[1] + q * 0.55 > y0 + H or c[1] - q / 2 < y0 - 0.001:
            continue
        if any(np.linalg.norm(c - e) < (q + t) * 0.40 for e, t, _ in out):
            continue
        out.append((c, q, k.r(-30, 30)))
    return out


def _crack(k: Kit, r: float) -> list[Geo]:
    """Broken glass, drawn on the cylinder itself: two stars with rays and rings, a long run between them. (degrees, height)."""
    out = []

    def ribbon(p, w0, w1):
        q = [(a * DEG * r, y) for a, y in p]
        n = len(q)
        v = []
        for i, (x, y) in enumerate(q):
            a, b = q[max(0, i - 1)], q[min(n - 1, i + 1)]
            l = math.hypot(b[0] - a[0], b[1] - a[1])
            w = (w0 + (w1 - w0) * i / (n - 1)) / 2
            nx, ny = -(b[1] - a[1]) / l * w, (b[0] - a[0]) / l * w
            v += [pol(r, (x + nx) / r / DEG, y + ny), pol(r, (x - nx) / r / DEG, y - ny)]
        g = Geo(v, [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2] for i in range(n - 1)])
        c = g.v.mean(0)
        return g if np.dot(g.face_normals()[0][0], (c[0], 0, c[2])) > 0 else g.flip()

    def star(a0, y0, m, R):
        rays = []
        for i in range(m):
            t = (i + k.r(-0.22, 0.22)) * TAU / m
            L = R * k.r(0.6, 1.15)
            p = [(a0, y0)]
            for j in range(1, 5):
                f = L * j / 4
                t += k.r(-0.14, 0.14)
                p.append((a0 + math.cos(t) * f / r / DEG, y0 + math.sin(t) * f))
            rays.append(p)
            out.append(ribbon(p, 0.0036, 0.0008))
        for f, s in ((1, 0.0016), (2, 0.0012)):  # rings: straight from ray to ray, one left out
            for i in range(m):
                if (i + f) % 4 == 3:
                    continue
                out.append(ribbon([rays[i][f], rays[(i + 1) % m][f]], s, s))
        return rays
    a = star(24, 1.10, 9, 0.17)
    b = star(8, 1.27, 6, 0.09)
    out.append(ribbon([a[2][4], (15, 1.215), (10, 1.23), (8, 1.27)], 0.0014, 0.0024))
    out.append(ribbon([b[2][4], (3, 1.40), (6, 1.46), (1, 1.52)], 0.0016, 0.0008))
    return out


@landmark(1073, budget=23000)
def tanks(k: Kit) -> None:
    """Three glass cylinders on one plinth: scope on Monday, on Tuesday, and after lunch."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.03
    k.overflow[4] = 0.02
    n = max(1, round(w / 0.8))
    yb, yt = 0.44, h - 0.30
    r = min(w / n * 0.42, d / 2 - 0.045)
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', box(w - 0.02, 0.06, d - 0.04, 0.006, 1), at=(0, 0.03, -0.01), color='#1d2226', uv='box')
        k.add('paint', dense(box(w, yb - 0.10, d - 0.004, 0.02, 2), 0.3, 'x'), at=(0, 0.06 + (yb - 0.10) / 2, 0), color=ENAMEL, uv='box', vcol=grime(k, 0.8, 0.35, mottle=0.05))
        k.add('paint', dense(box(w, 0.20, d - 0.004, 0.02, 2), 0.3, 'x'), at=(0, h - 0.10, 0), color=ENAMEL, uv='box')
        k.add('paint', box(w - 0.06, yt - yb + 0.2, 0.03), at=(0, (yb + yt) / 2, -d / 2 + 0.02), color='#38434a', uv='box')
        for sx in (-1, 1):  # cheeks: what glows in here stays in here
            k.add('paint', dense(box(0.014, yt - yb + 0.2, d * 0.46, 0.003, 1), 0.3, 'y'), at=(sx * (w / 2 - 0.012), (yb + yt) / 2, -d * 0.26), color='#38434a', uv='box')
        flat(k, 'paint', w - 0.05, 0.11, (0, h - 0.10, d / 2 - 0.001), BLUE)
        text(k, 'SPECIMEN: ONE SMALL REQUEST', 0.062, at=(0, h - 0.10, d / 2), color='#eef3f5', track=0.3, weight=0.19)
        for i in range(n):
            x = -w / 2 + (i + 0.5) * w / n
            with k.frame(at=(x, 0, 0.0)):
                # collars
                for y, s in ((yb - 0.035, 1), (yt + 0.045, -1)):
                    pr = [(r + 0.035, -0.045), (r + 0.045, -0.035), (r + 0.045, 0.0), (r + 0.030, 0.012), (r + 0.018, 0.045), (r - 0.01, 0.045)]
                    g = lathe(pr, 40, sharp=35)
                    k.add('metal', g if s > 0 else g.scale(1, -1, 1), at=(0, y, 0), color='#a3acb1', uv='box')
                k.add('metal', join([bolt_geo(0.011, 0.009, washer=False).rot(x=-90).move(*pol(r + 0.032, a * 30 + 15, 0)) for a in range(12)]), at=(0, yb - 0.026, 0), color='#6f787e', uv='box')
                k.add('paint', disc(r, 32), at=(0, yb + 0.006, 0), color='#49545b', cull=False)
                k.add('glow', disc(r * 0.93, 32).flip(), at=(0, yt - 0.004, 0), color=(0.45, 0.95, 1.15), cull=False, crevice=0)
                # light behind the liquid: brightest in the middle, dark towards the silhouette, so it has no edge from the side
                ym = yt - 0.06
                ys = np.linspace(yb + 0.01, ym, 9)
                an = np.linspace(268, 92, 25)
                g = sheet(np.array([[pol(r - 0.010, a, y) for a in an] for y in ys]), sharp=80)
                hue = [(0.030, 0.30, 0.40), (0.030, 0.26, 0.42), (0.10, 0.30, 0.22)][i % 3]

                def fade(P, N, y0=k.y0 + yb, y1=k.y0 + ym, r_=r - 0.010):
                    t = np.clip((P[:, 1] - y0) / (y1 - y0), 0, 1)
                    return (0.30 + 1.0 * t ** 1.5) * (0.10 + 0.90 * np.clip(-P[:, 2] / r_, 0, 1) ** 0.9)
                if g.face_normals()[0][len(g.lt) // 2, 2] < 0:
                    g = g.flip()
                k.add('glow', g, color=hue, vcol=fade, cull=False, crevice=0)
                # the liquid: a tinted body with a surface, a hand below the lid
                tint = [(0.03, 0.27, 0.34), (0.03, 0.24, 0.36), (0.09, 0.27, 0.20)][i % 3]
                k.add('clear', lathe([(r - 0.016, yb + 0.004), (r - 0.016, ym)], 40), color=tint, cull=False, crevice=0)
                k.add('clear', disc(r - 0.017, 40), at=(0, ym, 0), color=tuple(min(1.0, c * 2.4) for c in tint), cull=False, crevice=0)
                k.add('glow', lathe([(r - 0.013, ym - 0.004), (r - 0.013, ym + 0.003)], 40), color=tuple(c * 3.6 for c in hue), cull=False, crevice=0)
                # the specimen
                num, s0 = [(2, 0.17), (19, 0.17), (120, 0.165)][min(i, 2)]
                H = [0.6, 0.86, yt - yb - 0.06][min(i, 2)]
                k.add('metal', cyl(0.10, 0.035, 0.085, seg=20, bevel=0.004), at=(0, yb + 0.022, 0), color='#8d969c')
                for c, s, a in _growth(k, num, s0, r - 0.03, H, yb + 0.04):
                    sh = k.r(1.02, 1.34)
                    ry, rx, rz = a, (k.r(-9, 9) if c[1] > yb + 0.15 else 0), (k.r(-9, 9) if c[1] > yb + 0.15 else 0)
                    k.add('cardboard', box(s, s * 0.84, s * 0.94, 0.003, 1), at=c, rot=(rx, ry, rz), color=(sh, sh * 0.99, sh * 0.97))
                    if s > 0.07:
                        with k.frame(at=c, rot=(rx, ry, rz)):
                            k.add('paper', box(s * 0.20, s * 0.845, s * 0.945), color='#e0c48e', uv='box')
                if i >= 1:  # red tape, growing with it
                    tp = [(0.8 * (r - 0.05) * math.cos(t * TAU * (1.3 + i * 0.7) + i), yb + 0.08 + t * (H - 0.1), 0.8 * (r - 0.05) * math.sin(t * TAU * (1.3 + i * 0.7) + i)) for t in np.linspace(0, 1, 34)]
                    k.add('gloss', sweep(rrect(0.026, 0.002), tp, up=(0, 1, 0), sharp=80), color='#a3170f', uv='box')
                for a0 in (-52, 58):  # two columns of bubbles that grow on the way up
                    for j in range(11):
                        t = (j + k.r(0.15, 0.85)) / 11
                        k.add('clear', sphere(0.0035 + 0.0085 * t * k.r(0.7, 1.2), 8, 5), at=pol(0.80 * (r - 0.03), a0 + 5 * math.sin(t * 9 + i) + k.r(-2, 2), yb + 0.05 + t * (ym - yb - 0.08)), color=(0.5, 0.75, 0.8), cull=False, crevice=0)
                k.add('clear', lathe([(r, yb), (r, yt)], 40), color=(0.012, 0.03, 0.033), cull=False, crevice=0)
                k.add('glow', lathe([(r + 0.047, yb - 0.052), (r + 0.047, yb - 0.042)], 40), color=CYAN, cull=False, crevice=0)
                if i == 2:  # the glass gave in: hoops, a crack, a correction
                    for y in (0.92, 1.36):
                        k.add('metal', lathe([(r + 0.002, -0.022), (r + 0.008, -0.02), (r + 0.008, 0.02), (r + 0.002, 0.022)], 40, sharp=30), at=(0, y, 0), color='#8b9399')
                        with k.frame(at=(0, y, r + 0.012)):
                            k.add('metal', box(0.09, 0.05, 0.028, 0.006, 1), color='#6f787e', uv='box')
                    k.add('paint', join(_crack(k, r + 0.0016)), color='#eaf4f6', uv='box', cull=False, crevice=0)
                # panel: what, when, how much
                with k.frame(at=(0, 0.235, d / 2)):
                    k.add('paint', box(0.60, 0.21, 0.006, 0.002, 1), color='#262c31', uv='box')
                    text(k, ['MONDAY', 'TUESDAY', 'AFTER LUNCH'][min(i, 2)], 0.048, at=(-0.27, 0.055, 0.004), color='#e8edef', align='left', weight=0.19, fit=0.36)
                    text(k, ['CONTAINED', 'STILL CONTAINED', 'CONTAINED (CLAIM)'][min(i, 2)], 0.021, at=(-0.27, -0.012, 0.004), color='#9fb0ba', align='left')
                    text(k, ['1.0', '8.4', '99'][min(i, 2)], 0.07, at=(0.275, 0.035, 0.004), color=[(0.03, 0.55, 0.65), (0.8, 0.34, 0.03), (0.8, 0.05, 0.02)][min(i, 2)], slot='glow', align='right', weight=0.16)
                    for j in range(5):
                        on = j <= i * 2
                        k.add('glow', plane(0.05, 0.012), at=(-0.245 + j * 0.06, -0.066, 0.0055), color=((0.03, 0.5, 0.6) if i < 2 else (0.8, 0.05, 0.02)) if on else (0.012, 0.016, 0.018), cull=False, crevice=0)
                    for j, c in enumerate(('#c63a2a', '#d7dcde', '#d7dcde')):
                        k.add('gloss', cyl(0.013, 0.012, seg=12, axis='z', bevel=0.003), at=(0.165 + j * 0.045, -0.06, 0.008), color=c)


# ═════════════════════════════ 1074 decontamination portal ═════════════════════════════

def _portal_jamb(k: Kit) -> None:
    """w along the way, front +z = the side one brushes against."""
    w, h, d = k.w, k.h, k.d
    k.overflow[4] = 0.02
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', dense(box(w, h, d, 0.03, 3, only='y'), 0.3, 'y'), at=(0, h / 2, 0), color=ENAMEL, uv='box', vcol=grime(k, 0.86, 0.5, mottle=0.04))
        zf = d / 2
        k.add('metal', box(w - 0.10, 0.42, 0.005), at=(0, 0.26, zf + 0.001), color='#aab2b7', grain='x')
        flat(k, 'paint', w - 0.10, h - 0.66, (0, 0.49 + (h - 0.66) / 2, zf), '#c4d3da')
        # tiles
        nx, ny = 8, round((h - 0.66) / 0.118)
        tw, th = (w - 0.12) / nx, (h - 0.68) / ny
        for v, c in enumerate(('#e4ecef', '#dbe6ea', '#4f8fc4')):
            g = []
            for i in range(nx):
                for j in range(ny):
                    q = (i * 7 + j * 13 + i * j * 5) % 17
                    if (2 if q == 3 else q % 2) == v:
                        g.append(box(tw - 0.005, th - 0.005, 0.005, 0.0015, 1).drop('nz').move(-(w - 0.12) / 2 + (i + 0.5) * tw, 0.50 + (j + 0.5) * th, zf + 0.002))
            k.add('gloss', join(g), color=c, uv='box')
        for x in (-w * 0.27, w * 0.27):  # risers with spray heads
            k.add('chrome', rod((x, 0.30, zf + 0.0095), (x, h - 0.12, zf + 0.0095), 0.0085, 8), color='#cfd6da')
            for j in range(7):
                y = 0.42 + j * (h - 0.72) / 6
                k.add('chrome', cyl(0.02, 0.012, 0.014, seg=12, axis='z'), at=(x, y, zf + 0.0155), color='#dfe5e8')
        for x in (-w / 2 + 0.065, w / 2 - 0.065):
            k.add('glow', box(0.016, h - 0.5, 0.004), at=(x, h / 2 + 0.02, zf + 0.004), color=CYAN, cull=False, crevice=0)
        for s in (-1, 1):  # the ends: what one sees of it from the room
            k.add('glow', plane(0.022, h - 0.55), at=(s * (w / 2 + 0.002), h / 2 + 0.03, 0.02), rot=(0, 90 * s, 0), color=CYAN, cull=False, crevice=0)
            hazard(k, d - 0.055, 0.20, at=(s * (w / 2 + 0.001), 0.13, 0), rot=(0, 90 * s, 0), pitch=0.09)
        plate(k, 0.30, 0.13, ['ARMS UP', 'STANDARDS TOO'], 0.027, at=(0, 1.52, zf + 0.0055), bg=NAVY, fg='#eef3f5', slot='paint')


def _portal_head(k: Kit) -> None:
    """Roses hang 6 cm below the casing, a pipe runs over its top."""
    w, h, d = k.w, k.h - 0.19, k.d
    k.hangs = True
    with k.frame(at=(0, k.y0 + 0.06, 0)):
        k.add('paint', dense(box(w, h, d, 0.045, 3, only='x'), 0.3, 'x'), at=(0, h / 2, 0), color=ENAMEL, uv='box')
        for s in (1, -1):
            with k.frame(at=(0, h / 2, s * d / 2), rot=(0, 0 if s > 0 else 180, 0)):
                k.add('paint', box(w - 0.13, h - 0.11, 0.008, 0.003, 1), at=(0, 0, 0.001), color=GRAPH, uv='box')
                k.add('glow', plane(w - 0.17, h - 0.15), at=(0, 0, 0.0065), color=(0.006, 0.040, 0.135), cull=False, crevice=0)  # a light box
                text(k, 'DECONTAMINATION', 0.155, at=(0, 0.055, 0.0068), color=(0.42, 0.50, 0.54), slot='glow', weight=0.19, fit=w - 0.36, track=0.26)
                text(k, 'LEAVE ALL OPINIONS IN THE TRAY PROVIDED', 0.044, at=(0, -0.10, 0.0068), color=(0.20, 0.32, 0.44), slot='glow', fit=w - 0.42, track=0.28)
        for x in (-1, 1):  # feet on the jambs
            k.add('paint', box(0.15, 0.064, d - 0.03, 0.008, 1), at=(x * (w / 2 - 0.079), -0.028, 0), color=GRAPH, uv='box')
        # underside: light and three roses
        k.add('metal', box(w - 0.2, 0.012, d - 0.16), at=(0, -0.002, 0), color='#9aa3a9', grain='x')
        for x in (-w * 0.29, 0.0, w * 0.29):
            k.add('glow', plane(0.42, 0.10, axis='y').flip(), at=(x, -0.0095, -d * 0.28), color=(0.9, 1.05, 1.2), cull=False, crevice=0)
            k.add('glow', plane(0.42, 0.10, axis='y').flip(), at=(x, -0.0095, d * 0.28), color=(0.9, 1.05, 1.2), cull=False, crevice=0)
        for x in (-w * 0.2, w * 0.2):
            k.add('chrome', lathe([(0, -0.055), (0.12, -0.055), (0.135, -0.048), (0.135, -0.04), (0.04, -0.012), (0.03, 0.0)], 26, sharp=40), at=(x, 0, 0), color='#c4ccd1')
            k.add('rubber', join([disc(0.005, 5).flip().move(*pol(q * 0.034, a * 360 / (q * 6), -0.0565)) for q in (1, 2, 3) for a in range(q * 6)]), at=(x, 0, 0), color='#23282b', uv='box', cull=False, crevice=0)
        for s in (-1, 1):  # beacons
            with k.frame(at=(s * (w / 2 - 0.16), h, 0)):
                k.add('plastic', cyl(0.05, 0.03, seg=16, bevel=0.004), at=(0, 0.015, 0), color='#1c1f22')
                k.add('glow', lathe([(0.038, 0.03), (0.04, 0.09), (0.03, 0.115), (0, 0.122)], 16, sharp=60), color=(0.9, 0.36, 0.03), cull=False, crevice=0, blink=(0.6, 0.0 if s > 0 else 0.5))
        # pipes over the top
        k.add('chrome', tube(fillet([(-w * 0.2, h, 0.14), (-w * 0.2, h + 0.09, 0.14), (w * 0.2, h + 0.09, 0.14), (w * 0.2, h, 0.14)], 0.05, 4), 0.02, 10, smooth=0), color='#c4ccd1')


@landmark(1074, budget=9000)
def portal(k: Kit) -> None:
    (_portal_jamb if k.d < 0.4 else _portal_head)(k)


# ═════════════════════════════ 1075 projector post ═════════════════════════════

@landmark(1075, budget=5000)
def projector(k: Kit) -> None:
    """Corner of the barrier. Body as slim as its collider (14 cm), head above 2.4 m."""
    w, h = k.w, k.h
    b = 0.138
    y1 = h - 0.22
    with k.frame(at=(0, k.y0, 0)):
        k.add('metal', box(w - 0.02, 0.01, w - 0.02, 0.003, 1), at=(0, 0.005, 0), color='#7f888e', uv='box')
        with k.frame(at=(0, 0.0105, 0), rot=(-90, 0, 0)):
            bolt_row(k, [(sx * (w / 2 - 0.03), sy * (w / 2 - 0.03)) for sx in (-1, 1) for sy in (-1, 1)], 0.009, '#c2c9cd', washer=False)
        k.add('paint', dense(box(b, y1, b, 0.014, 2, only='y'), 0.35, 'y'), at=(0, y1 / 2, 0), color=ENAMEL, uv='box', vcol=grime(k, 0.85, 0.5, mottle=0.05))
        for yaw in (0, 90):  # the two sides that emit
            with k.frame(rot=(0, yaw, 0)):
                zf = b / 2
                flat(k, 'paint', 0.060, y1 - 0.20, (0, y1 / 2, zf), '#12161a')
                k.add('glow', box(0.016, y1 - 0.30, 0.004), at=(0, y1 / 2, zf + 0.002), color=(0.10, 0.50, 1.5), cull=False, crevice=0)
                for j in range(7):
                    y = 0.24 + j * (y1 - 0.48) / 6
                    k.add('metal', box(0.098, 0.05, 0.012, 0.004, 1), at=(0, y, zf + 0.004), color='#b06a3e', uv='box')
                    k.add('plastic', box(0.034, 0.054, 0.014, 0.003, 1), at=(0, y, zf + 0.0055), color='#1b1f22', uv='box')
        for yaw in (180, 270):  # the two that face the room
            with k.frame(rot=(0, yaw, 0)):
                zf = b / 2
                hazard(k, b - 0.03, 0.30, at=(0, 0.30, zf), pitch=0.10)
                if yaw == 180:
                    text(k, '2.4 M', 0.036, at=(0, y1 - 0.14, zf), color=BLUE, weight=0.2, fit=0.098)
                k.add('paint', plane(0.004, 1.2), at=(0, 1.2, zf + 0.001), color=SHADOW, uv='box', cull=False, crevice=0)
                flat(k, 'paint', 0.07, 0.05, (0, 1.62, zf), BLUE)
                text(k, 'HV', 0.026, at=(0, 1.62, zf + 0.001), color='#eef3f5', weight=0.2)
        # head: cooling fins, ring of light
        k.add('paint', box(0.16, 0.03, 0.16, 0.006, 1), at=(0, y1 + 0.005, 0), color=GRAPH, uv='box')
        for j in range(4):
            k.add('metal', box(w - 0.01, 0.012, w - 0.01, 0.003, 1), at=(0, y1 + 0.038 + j * 0.026, 0), color='#97a1a7', uv='box')
        k.add('paint', box(0.13, 0.12, 0.13), at=(0, y1 + 0.075, 0), color='#1c2024', uv='box')
        k.add('paint', box(w - 0.02, 0.05, w - 0.02, 0.018, 2), at=(0, h - 0.055, 0), color=ENAMEL, uv='box')
        k.add('glow', box(w - 0.012, 0.012, w - 0.012, 0.012, 1), at=(0, h - 0.062, 0), color=(0.10, 0.50, 1.5), cull=False, crevice=0)
        k.add('gloss', sphere(0.034, 14, 6, 0, 90), at=(0, h - 0.032, 0), color='#2f6fb5')


# ═════════════════════════════ 1076 small steelwork ═════════════════════════════

def _plinth(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', box(w - 0.08, 0.03, d - 0.08), at=(0, 0.015, 0), color='#14181b', uv='box')
        k.add('glow', box(w - 0.066, 0.012, d - 0.066), at=(0, 0.026, 0), color=(0.10, 0.50, 1.5), cull=False, crevice=0)
        k.add('paint', dense(box(w, h - 0.042, d, 0.012, 2), 0.25, 'xz'), at=(0, 0.034 + (h - 0.042) / 2, 0), color=ENAMEL, uv='box')
        k.add('rubber', box(w - 0.12, 0.004, d - 0.12, 0.0015, 1), at=(0, h - 0.006, 0), color='#30373c', uv='box')
        with k.frame(at=(0, h - 0.0035, 0), rot=(-90, 0, 0)):
            for sx in (-1, 1):
                for sy in (-1, 1):
                    x, y = sx * (w / 2 - 0.10), sy * (d / 2 - 0.10)
                    for a, b in ((0.12, 0.016), (0.016, 0.12)):
                        flat(k, 'paint', a, b, (x - sx * (a / 2 - 0.008), y - sy * (b / 2 - 0.008), 0.0005), YEL)
        for s in (1, -1):
            with k.frame(at=(0, 0.034 + (h - 0.042) / 2, s * d / 2), rot=(0, 0 if s > 0 else 180, 0)):
                text(k, 'SPECIMEN 107', 0.034, at=(-w * 0.26, 0, 0), color=BLUE, weight=0.2)
                text(k, 'DO NOT ENCOURAGE', 0.022, at=(w * 0.28, 0, 0), color='#59656c')


def _stand(k: Kit) -> None:
    """The board lies 3 cm behind the front of the frame; a memo hangs on it."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.05
    y0, y1 = 0.775, 1.925
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', box(w, y1 - y0, 0.05, 0.02, 3, only='z'), at=(0, (y0 + y1) / 2, 0), color=BLUE, uv='box')
        k.add('gloss', box(w - 0.09, y1 - y0 - 0.09, 0.006, 0.002, 1), at=(0, (y0 + y1) / 2, 0.0255), color='#e4eaec', uv='box')
        for s in (-1, 1):
            x = s * (w / 2 - 0.08)
            k.add('paint', rod((x, 0.012, -0.0), (x, h - 0.03, -0.0), 0.02, 12), at=(0, 0, -0.045), color=ENAMEL)
            k.add('paint', box(0.10, 0.012, 0.42, 0.004, 1), at=(x, 0.006, -0.03), color=GRAPH, uv='box')
            k.add('metal', cyl(0.028, 0.05, 0.024, seg=14, bevel=0.004), at=(x, 0.035, -0.045), color='#8b949a')
        # reading lamp
        k.add('paint', rod((-w * 0.38, h - 0.03, -0.045), (w * 0.38, h - 0.03, -0.045), 0.014, 10), color=ENAMEL)
        for x in (-w * 0.28, w * 0.28):
            k.add('paint', tube(fillet([(x, h - 0.03, -0.045), (x, h + 0.0, 0.08), (x, h - 0.02, 0.17)], 0.05, 4), 0.009, 8, smooth=0), color=ENAMEL)
        k.add('paint', prism([(-0.035, 0.0), (0.03, -0.012), (0.034, 0.008), (0.0, 0.03), (-0.035, 0.022)], w * 0.72, 0.003, 1).rot(y=90).scale(1, 1, -1).flip(), at=(0, h - 0.045, 0.17), color=ENAMEL, uv='box')
        k.add('glow', plane(w * 0.68, 0.035, axis='y').flip(), at=(0, h - 0.053, 0.168), rot=(8, 0, 0), color=(1.2, 1.15, 1.0), cull=False, crevice=0)
        with k.frame(at=(0, (y0 + y1) / 2, -0.0255), rot=(0, 180, 0)):  # the back, for people who look
            hazard(k, w - 0.16, 0.12, at=(0, 0.42, 0), pitch=0.2)
            text(k, 'THIS IS THE BACK', 0.1, at=(0, 0.08, 0), color='#dfe8ee', weight=0.19)
            text(k, 'THE RULES ARE ON', 0.07, at=(0, -0.12, 0), color='#c3d8ec', weight=0.19)
            text(k, 'THE OTHER SIDE', 0.07, at=(0, -0.25, 0), color='#c3d8ec', weight=0.19)


def _ticket(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    k.overflow[4] = 0.05
    red = '#a8431f'
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', box(w, 0.04, d, 0.008, 1), at=(0, 0.02, 0), color=UMBER, uv='box')
        k.add('paint', dense(box(w - 0.03, 0.80, d - 0.03, 0.02, 2), 0.25, 'y'), at=(0, 0.44, 0), color=PUTTY, uv='box', vcol=grime(k, 0.8, 0.4, mottle=0.05))
        k.add('paint', box(w, 0.36, d, 0.05, 4, only='x'), at=(0, 1.02, 0), color=red, uv='box')
        k.add('paint', box(w - 0.05, 0.014, d - 0.05), at=(0, 0.838, 0), color='#1b1512', uv='box')
        zf = d / 2
        k.add('paint', box(0.26, 0.10, 0.012, 0.012, 3, only='z'), at=(0, 1.09, zf), color='#1b1512', uv='box')
        text(k, '1048576', 0.05, at=(0, 1.09, zf + 0.007), color=(0.9, 0.28, 0.03), slot='glow', fit=0.22)
        k.add('chrome', box(0.15, 0.03, 0.03, 0.008, 2), at=(0, 0.965, zf + 0.004), color='#c9ced1')
        k.add('paper', sheet(np.array([[(x, 0.955 - 0.05 * t - 0.03 * t * t, zf + 0.012 + 0.016 * math.sin(t * 2.6)) for x in (-0.04, 0.04)] for t in np.linspace(1, 0, 6)]), sharp=80), color='#f2ead2', cull=False, uv='box')
        text(k, 'YOU ARE NEXT', 0.026, at=(0, 0.60, zf - 0.015), color=UMBER, weight=0.2)
        text(k, '(EVENTUALLY)', 0.018, at=(0, 0.56, zf - 0.015), color=UMBER)
        k.add('metal', rod((0, 1.19, -0.06), (0, h - 0.02, -0.06), 0.013, 10), color='#8f8a80')
        k.add('paint', box(w * 0.92, 0.24, 0.018, 0.012, 3, only='z'), at=(0, h - 0.13, -0.045), color=red, uv='box')


def _neon_back(k: Kit) -> None:
    """Dark board behind the tubes (front) on two rods, and a last word for whoever looks back at it. The board is the lower 0.6 m."""
    w, h, d = k.w, 0.6, k.d
    k.gap = 0.04
    zf = d / 2 - 0.008
    with k.frame(at=(0, k.y0 + h / 2, 0)):
        k.add('paint', box(w, h, d - 0.014, 0.006, 1), at=(0, 0, 0), color='#0d1116', uv='box')
        k.add('metal', prism(rrect(w, h, 0.012, 2), 0.012, 0.002, 1, holes=[rrect(w - 0.03, h - 0.03, 0.006, 1)]), at=(0, 0, zf - 0.002), color='#6d7880', uv='box')
        for sx in (-1, 1):  # rods to the rim of the crown, clamps
            k.add('paint', rod((sx * 1.18, h / 2 - 0.02, 0), (sx * 1.18, k.h - h / 2 - 0.002, 0), 0.011, 8), color=GRAPH)
            k.add('metal', box(0.07, 0.06, 0.036, 0.004, 1), at=(sx * 1.18, h / 2 + 0.005, 0), color='#8b949a', uv='box')
        with k.frame(at=(0, 0, -d / 2 + 0.006), rot=(0, 180, 0)):
            flat(k, 'paint', w - 0.03, h - 0.03, (0, 0, 0), BLUE)
            hazard(k, w - 0.06, 0.09, at=(0, -h / 2 + 0.075, 0.001), pitch=0.16)
            text(k, 'THANK YOU FOR STAYING IN SCOPE', 0.135, at=(0, 0.075, 0.001), color='#e9f0f4', weight=0.19, fit=w - 0.3)
            text(k, 'YOUR ENTHUSIASM HAS BEEN CONTAINED', 0.055, at=(0, -0.085, 0.001), color='#b7cde2', fit=w - 0.6, track=0.3)


def _video_wall(k: Kit) -> None:
    """Six screens over the control desk. What they measure, and where it stops."""
    w, h, d = k.w, k.h, k.d
    zf = d / 2 - 0.004
    k.add('plastic', box(w, h, d - 0.012, 0.004, 1), at=(0, 0, -0.004), color='#15181b', uv='box')
    z = zf - 0.0005
    k.add('glow', plane(w - 0.03, h - 0.03), at=(0, 0, z - 0.004), color=(0.004, 0.014, 0.026), cull=False, crevice=0)
    ICEY, AMB, RED, DIM = (0.42, 0.56, 0.66), (0.80, 0.27, 0.02), (0.95, 0.10, 0.04), (0.05, 0.16, 0.24)
    T = lambda s, sz, x, y, c, **kw: text(k, s, sz, at=(x, y, z - 0.003), color=c, slot='glow', **kw)
    xl = -w / 2 + 0.09
    T('DAYS WITHOUT SCOPE CREEP', 0.082, xl, h / 2 - 0.13, ICEY, align='left', weight=0.18, fit=w * 0.58)
    T('0', 0.62, xl + 0.02, 0.06, AMB, align='left', weight=0.17)
    T('PERSONAL BEST', 0.062, xl + 0.52, 0.20, ICEY, align='left', weight=0.17)
    T('0', 0.17, xl + 0.52, 0.035, AMB, align='left', weight=0.18)
    T('(ON A SUNDAY)', 0.05, xl + 0.70, -0.015, (0.22, 0.32, 0.38), align='left', weight=0.17)
    # the plan and what happened
    x0, x1, y0, y1 = w * 0.13, w / 2 - 0.10, -0.16, h / 2 - 0.24
    for i in range(6):
        y = y0 + (y1 - y0) * i / 5
        k.add('glow', plane(x1 - x0, 0.0035), at=((x0 + x1) / 2, y, z - 0.0032), color=DIM, cull=False, crevice=0)
    for i in range(7):
        x = x0 + (x1 - x0) * i / 6
        k.add('glow', plane(0.0035, y1 - y0), at=(x, (y0 + y1) / 2, z - 0.0032), color=DIM, cull=False, crevice=0)

    def curve(f, wd, col, lift):
        p = [(x0 + (x1 - x0) * t, y0 + (y1 - y0) * f(t)) for t in np.linspace(0, 1, 22)]
        v = []
        for i, (x, y) in enumerate(p):
            a, b = p[max(0, i - 1)], p[min(len(p) - 1, i + 1)]
            l = math.hypot(b[0] - a[0], b[1] - a[1])
            nx, ny = -(b[1] - a[1]) / l * wd / 2, (b[0] - a[0]) / l * wd / 2
            v += [(x - nx, y - ny, 0), (x + nx, y + ny, 0)]
        k.add('glow', Geo(v, [[2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1] for i in range(len(p) - 1)]), at=(0, 0, z - lift), color=col, cull=False, crevice=0)
    curve(lambda t: 0.16 + 0.03 * t, 0.012, (0.10, 0.60, 0.85), 0.0028)
    curve(lambda t: 0.14 + 0.84 * t ** 3.4, 0.022, RED, 0.0024)
    T('SCOPE', 0.062, x0 + 0.02, y1 + 0.055, RED, align='left', weight=0.18)
    T('PLAN', 0.062, x1, y1 + 0.055, (0.10, 0.60, 0.85), align='right', weight=0.18)
    # what the barrier knows
    yb = -h / 2 + 0.20
    k.add('glow', plane(w - 0.16, 0.004), at=(0, yb + 0.14, z - 0.0032), color=(0.10, 0.26, 0.36), cull=False, crevice=0)
    for x, a, b, c in ((-w / 2 + 0.09, 'BARRIER', '2.4 M', (0.08, 0.80, 0.30)), (-w / 2 + 0.60, 'BELOW IT', 'CONTAINED', (0.08, 0.80, 0.30)), (-w / 2 + 1.28, 'ABOVE IT', 'NOT MEASURED', AMB)):
        T(a, 0.050, x, yb + 0.055, ICEY, align='left', weight=0.17)
        T(b, 0.078, x, yb - 0.055, c, align='left', weight=0.18, fit=0.86)
    for i in range(1, 3):
        k.add('plastic', box(0.005, h, 0.006), at=(-w / 2 + w * i / 3, 0, zf), color='#07090a', uv='box')
    k.add('plastic', box(w, 0.005, 0.006), at=(0, 0, zf), color='#07090a', uv='box')
    for sx in (-1, 1):
        k.add('metal', box(0.012, h, d - 0.004, 0.002, 1), at=(sx * (w / 2 - 0.006), 0, 0), color='#5d666c', uv='box')
        k.add('metal', box(w, 0.012, d - 0.004, 0.002, 1), at=(0, sx * (h / 2 - 0.006), 0), color='#5d666c', uv='box')


def _collar(k: Kit) -> None:
    """Where a duct goes through a wall."""
    w, h, d = k.w, k.h, k.d
    zb = -d / 2
    k.add('paint', dense(box(w, h, 0.03, 0.006, 1), 0.24, 'xy'), at=(0, 0, zb + 0.015), color=GRAPH, uv='box')
    k.add('metal', lathe([(0.222, 0.0), (0.222, 0.075), (0.262, 0.075), (0.262, 0.055), (0.285, 0.05), (0.285, 0.0)], 32, sharp=35).rot(x=90), at=(0, 0, zb + 0.03), color='#9aa4aa', uv='box')
    with k.frame(at=(0, 0, zb + 0.08)):
        bolt_row(k, [(0.273 * math.cos(a * TAU / 12), 0.273 * math.sin(a * TAU / 12)) for a in range(12)], 0.011, '#6f787e', washer=False)
    with k.frame(at=(0, 0, zb + 0.03)):
        bolt_row(k, [(sx * (w / 2 - 0.04), sy * (h / 2 - 0.04)) for sx in (-1, 1) for sy in (-1, 1)], 0.014, '#8e979d', washer=False)
    text(k, 'EXHAUST', 0.042, at=(0, -h / 2 + 0.04, zb + 0.031), color='#dfe6e8', stencil=True, weight=0.2, track=0.3)


def _end_panel(k: Kit) -> None:
    """Clean side for a row of cabinets, with vertices enough for its light."""
    w, h = k.w, k.h
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', dense(box(w, h - 0.01, 0.014, 0.003, 1), 0.22, 'xy'), at=(0, h / 2, 0), color=ENAMEL, uv='box', vcol=grime(k, 0.86, 0.5, mottle=0.03))
        flat(k, 'paint', w, 0.1, (0, 1.37 if h > 1.6 else h * 0.7, 0.007), BLUE)
        flat(k, 'paint', w, 0.1, (0, 1.37 if h > 1.6 else h * 0.7, -0.007), BLUE, rot=(0, 180, 0))
        for s in (1, -1):
            with k.frame(rot=(0, 0 if s > 0 else 180, 0)):
                text(k, '107', 0.2, at=(0, min(1.72, h - 0.2), 0.0075), color=BLUE, stencil=True, weight=0.2)


def _directory(k: Kit) -> None:
    """Letterboard on two feet. Lines of 3 cm and more: smaller ones are noise from where people read it."""
    w, h, d = k.w, k.h, k.d
    y0, y1 = 0.70, h - 0.09
    with k.frame(at=(0, k.y0, 0)):
        for sx in (-1, 1):
            x = sx * (w / 2 - 0.035)
            k.add('metal', box(0.03, h - 0.03, 0.03, 0.004, 1), at=(x, (h - 0.03) / 2 + 0.02, 0), color='#8d8474', uv='box')
            k.add('metal', box(0.05, 0.022, d - 0.02, 0.006, 1), at=(x, 0.011, 0), color='#8d8474', uv='box')
        k.add('paint', dense(box(w - 0.06, y1 - y0, 0.035, 0.006, 1), 0.22, 'xy'), at=(0, (y0 + y1) / 2, 0), color=UMBER, uv='box')
        flat(k, 'fabric', w - 0.10, y1 - y0 - 0.20, (0, (y0 + y1) / 2 - 0.08, 0.0176), '#7c3f24')
        flat(k, 'paint', w - 0.10, 0.125, (0, y1 - 0.085, 0.0176), '#e3cf9e')
        text(k, 'FLOOR B2', 0.07, at=(0, y1 - 0.085, 0.0184), color=UMBER, weight=0.21, track=0.3)
        rows = (('RECORDS', 'HERE'), ('MORE RECORDS', 'ALSO HERE'), ('COMPLIANCE', 'AT LUNCH'), ('LOST PROPERTY', 'LOST'), ('RECEPTION', 'UP, NOT OUT'), ('EXIT', 'IN REVIEW'))
        for i, (a, b) in enumerate(rows):
            y = y1 - 0.235 - i * 0.137
            text(k, a, 0.042, at=(-w / 2 + 0.075, y, 0.0184), color='#f0e3c0', weight=0.19, align='left', fit=w - 0.16)
            text(k, b, 0.030, at=(w / 2 - 0.075, y - 0.056, 0.0184), color='#f2c27c', weight=0.19, align='right', fit=w - 0.16)
        k.add('paint', box(w - 0.02, 0.035, 0.05, 0.008, 1), at=(0, h - 0.035, 0), color='#8d8474', uv='box')


def _bubble(k: Kit, s: str, w: float, h: float, col: Col, at, rot) -> None:
    """An opinion, cut out of card."""
    o = rrect(w, h, min(w, h) * 0.34, 4)
    i = min(range(len(o)), key=lambda q: (o[q][1], abs(o[q][0] + w * 0.12)))
    o = o[:i] + [(-w * 0.06, -h / 2), (-w * 0.20, -h / 2 - h * 0.30), (-w * 0.24, -h / 2)] + o[i + 1:]
    with k.frame(at=at, rot=rot):
        k.add('paper', prism(o, 0.003), color=col, uv='box', cull=False)
        text(k, s, h * 0.46, at=(0, 0, 0.0016), color='#1d2226', weight=0.2, fit=w * 0.76, lift=0.0008)


def _opinions(k: Kit) -> None:
    """The tray the portal asks for (w about 0.5), and the one where they can be collected again (wider): empty."""
    w, h, d = k.w, k.h, k.d
    yt = 0.80
    empty = w > 0.56
    k.gap = 0.05
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', box(w - 0.08, 0.02, d - 0.04, 0.006, 1), at=(0, 0.010, 0), color=GRAPH, uv='box')
        k.add('paint', dense(box(0.11, yt - 0.02, 0.11, 0.012, 2), 0.25, 'y'), at=(0, yt / 2, -0.03), color=ENAMEL, uv='box')
        # tray: a shallow box, open on top
        tw, td, th = w - 0.02, d - 0.02, 0.10
        k.add('metal', box(tw, 0.006, td), at=(0, yt + 0.003, 0), color='#9aa4aa', uv='box')
        for sx in (-1, 1):
            k.add('metal', box(0.006, th, td, 0.002, 1), at=(sx * (tw / 2 - 0.003), yt + th / 2, 0), color='#b4bcc0', uv='box')
        k.add('metal', box(tw, th, 0.006, 0.002, 1), at=(0, yt + th / 2, -td / 2 + 0.003), color='#b4bcc0', uv='box')
        k.add('paint', box(tw, th, 0.008, 0.002, 1), at=(0, yt + th / 2, td / 2 - 0.004), color=BLUE, uv='box')
        with k.frame(at=(0, yt + th / 2, td / 2)):
            text(k, 'OPINIONS' if not empty else 'YOUR OPINIONS', 0.048, at=(0, 0.012 if empty else 0, 0.0005), color='#eef3f5', weight=0.2, fit=tw - 0.08)
            if empty:
                text(k, '(NONE WERE KEPT)', 0.022, at=(0, -0.028, 0.0005), color='#c9dcec', weight=0.18, fit=tw - 0.12)
        # a card on a stem behind it
        k.add('metal', rod((0, yt + 0.02, -td / 2 + 0.02), (0, h - 0.03, -td / 2 + 0.02), 0.007, 8), color='#8b949a')
        with k.frame(at=(0, h - 0.055, -td / 2 + 0.03)):
            k.add('paint', box(0.34, 0.105, 0.006, 0.002, 1), color=YEL if not empty else '#e6ecee', uv='box')
            text(k, 'LEAVE HERE' if not empty else 'COLLECT HERE', 0.036, at=(0, 0, 0.003), color='#15181a', weight=0.2, fit=0.29)
        if empty:
            _bubble(k, 'BUT', 0.13, 0.09, '#f3e3a0', (0.10, yt + 0.012, 0.04), (-90, 18, 0))
            return
        cols = ('#f3d35a', '#f5f1e6', '#ef9a7c', '#a9d3c4', '#f5f1e6', '#9fc3e6')
        for i, s in enumerate(('NO', 'WELL,', 'ACTUALLY', '+1', 'HMM', 'BUT', 'I FEEL', 'PER MY LAST', 'WHY', 'LOVE IT')):
            bw = k.r(0.15, 0.21) if len(s) > 4 else k.r(0.11, 0.15)
            _bubble(k, s, bw, 0.095, cols[i % len(cols)], (k.r(-tw * 0.27, tw * 0.27), yt + 0.02 + i * 0.014, k.r(-td * 0.18, td * 0.2)), (-90 + k.r(8, 26), k.r(-34, 34), 0))


def _lunch(k: Kit) -> None:
    """Half a sandwich on a form."""
    k.gap = 0.06
    with k.frame(at=(0, k.y0, 0)):
        with k.frame(at=(0, 0.0012, 0), rot=(-90, 0, 4)):
            k.add('paper', plane(0.21, 0.235), color='#f0ead6', uv='box', cull=False)
            for i in range(6):
                k.add('paint', plane(0.16 if i % 3 else 0.10, 0.004), at=(0 if i % 3 else -0.03, 0.085 - i * 0.03, 0.0008), color='#8b8578', uv='box', cull=False, crevice=0)
        # a triangle with a bite out of its corner
        arcp = [(0.052 + 0.030 * math.cos(a * DEG), -0.030 + 0.030 * math.sin(a * DEG)) for a in (200, 175, 150, 125, 100, 78)]
        o = [(-0.075, -0.045), (0.022, -0.045)] + arcp + [(0.052, 0.012), (-0.075, 0.075)]
        y = 0.004
        for t, c, f, slot in ((0.013, '#d9a866', 1.0, 'paper'), (0.004, '#7d9f4a', 1.05, 'paper'), (0.006, '#d98c7a', 0.98, 'paper'), (0.004, '#e9c24a', 1.03, 'paper'), (0.013, '#dcae6e', 1.0, 'paper')):
            k.add(slot, prism([(a * f, b * f) for a, b in o], t, min(0.002, t * 0.3), 1).rot(x=-90), at=(0.0, y + t / 2, 0.0), rot=(0, 24, 0), color=c, uv='box')
            y += t
        for x, z in ((0.085, 0.03), (0.07, 0.055), (0.095, -0.01), (0.055, 0.07)):
            k.add('paper', box(0.005, 0.004, 0.006, 0.001, 1), at=(x, 0.004, z), rot=(0, x * 900, 0), color='#cf9c58', uv='box')


@landmark(1076, budget=6000)
def small(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    if h < 0.1 and w < 0.5:
        f = _lunch
    elif h < 0.3:
        f = _plinth
    elif w > 2.2:
        f = _neon_back if d < 0.06 else _video_wall
    elif w > 1.2:
        f = _stand
    elif d < 0.04:
        f = _end_panel
    elif d < 0.2:
        f = _collar
    elif h > 1.85:
        f = _directory
    elif h < 1.3:
        f = _opinions
    else:
        f = _ticket
    f(k)


# ═════════════════════════════ 1077 files ═════════════════════════════

FONT = {  # 5 × 7
    'M': ('10001', '11011', '10101', '10101', '10001', '10001', '10001'), 'I': ('111', '010', '010', '010', '010', '010', '111'),
    'S': ('01111', '10000', '10000', '01110', '00001', '00001', '11110'), 'C': ('01111', '10000', '10000', '10000', '10000', '10000', '01111'),
}
WORDS = ('MISC', 'MISC', 'OTHER', 'MISC 2', 'MISC, MISC', 'VARIOUS', 'ETC', 'MISC', 'SEE MISC', 'SUNDRY', 'MISC (CONT)', 'REST', 'MISC', 'UNSORTED')


def _front(X: float, Y: float, e=0.006, z=0.012, nx=4, ny=3) -> Geo:
    """Bevelled sheet with a grid of vertices in it: decor light is stored per vertex, and a front with four corners shows
    the shadow of its own joints as a diamond."""
    xs, ys = np.linspace(-X + e, X - e, nx + 1), np.linspace(-Y + e, Y - e, ny + 1)
    v = [(x, y, z) for y in ys for x in xs]
    q = lambda i, j: j * (nx + 1) + i
    f = [[q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1)] for j in range(ny) for i in range(nx)]
    rim = [q(i, 0) for i in range(nx)] + [q(nx, j) for j in range(ny)] + [q(i, ny) for i in range(nx, 0, -1)] + [q(0, j) for j in range(ny, 0, -1)]
    b = len(v)
    v += [(v[i][0] / (X - e) * X, v[i][1] / (Y - e) * Y, 0.0) for i in rim]
    n = len(rim)
    f += [[b + i, b + (i + 1) % n, rim[(i + 1) % n], rim[i]] for i in range(n)]
    return Geo(v, f, sharp=30)


def _fronts(k: Kit, nx: int, ny: int, pw: float, ph: float, col, *, words=(2, 6), pull=None, fronts=True, framed=99) -> None:
    """Drawer fronts on the XY plane, lower left corner of the grid on the origin. `col(i, j)` → colour; `pull` = {(i, j):
    metres}: open drawers with paper in them. `fronts` = False: only what sits on the fronts, which are 12 mm thick
    panels of the level. Cards have frames below row `framed`."""
    faces: dict[tuple, list] = {}
    cards, frames, pulls = [], [], []
    e = 0.006
    fw, fh = pw - 0.010, ph - 0.010
    X, Y = fw / 2, fh / 2
    unit = _front(X, Y, e)
    hand = box(pw * 0.27, 0.017, 0.013).drop('nz')._like(uv=None)
    for i in range(nx):
        for j in range(ny):
            x, y = (i + 0.5) * pw, (j + 0.5) * ph
            z = (pull or {}).get((i, j), 0.0)
            c = col(i, j)
            if fronts or z:
                faces.setdefault(tuple(np.round(lin(c).rgb, 4)), []).append(unit.move(x, y, z))
            cards.append(plane(pw * 0.21, ph * 0.13)._like(uv=None).move(x, y + ph * 0.20, z + 0.0142))
            if j < framed:
                frames.append(plane(pw * 0.245, ph * 0.17)._like(uv=None).move(x, y + ph * 0.20, z + 0.0131))
            pulls.append(hand.move(x, y - ph * 0.02, z + 0.0185))
            if words and words[0] <= j < words[1]:
                text(k, WORDS[(i * 5 + j * 3 + i * j) % len(WORDS)], ph * 0.062, at=(x, y + ph * 0.20, z + 0.0142), color='#3a2c20', fit=pw * 0.18, seg=1, lift=0.0012)
            if z:
                with k.frame(at=(x, y, 0)):
                    if not fronts:
                        k.add('paint', plane(fw - 0.01, fh - 0.01), at=(0, 0, 0.0145), color='#1d1814', uv='box', cull=False, crevice=0)
                    for s in (-1, 1):
                        k.add('paint', box(0.004, fh - 0.03, z), at=(s * (X - 0.012), -0.008, z / 2), color=lin(c).shade(0.8), uv='box')
                    k.add('paint', box(fw - 0.03, 0.004, z), at=(0, -Y + 0.012, z / 2), color=lin(c).shade(0.7), uv='box')
                    m = max(2, int(z / 0.012))
                    for q in range(m):
                        k.add('paper', box(fw - 0.05, fh * k.r(0.72, 0.98), 0.002), at=(k.r(-0.006, 0.006), k.r(-0.004, 0.012), z * (q + 0.5) / m), rot=(k.r(-4, 4), 0, k.r(-1.5, 1.5)), color=k.choice(['#efe6cd', '#e6d9b8', '#d8c08c', '#eae5d6']), uv='box')
    for c, gs in faces.items():
        k.add('paint', join(gs), color=c, uv='box')
    k.add('metal', join(frames), color='#7d776b', uv='box', cull=False, crevice=0)
    k.add('paper', join(cards), color='#e9dfc3', uv='box', cull=False, crevice=0)
    k.add('metal', join(pulls), color='#6f6a60', uv='box')


def _tone(k: Kit, base: Col):
    """Forty years of the same colour: every delivery slightly different."""
    runs = {}

    def col(i, j):
        u = (i, j // 4)
        if u not in runs:
            runs[u] = round(k.r(0.88, 1.08) * 14) / 14
        return lin(base).shade(runs[u])
    return col


@landmark(1077, budget=24500)
def files(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    putty = k.accent(PUTTY)
    base = lin(PUTTY)
    if d < 0.2:
        # ── wall of drawers; the widest one spells its own index
        nx = max(1, round(w / 0.46))
        if h < 1:  # a single drawer in a wall of something else
            with k.frame(at=(-w / 2, k.y0, -d / 2)):
                k.add('paint', plane(w, h), at=(w / 2, h / 2, 0.0005), color='#14181b', uv='box', cull=False)
                _fronts(k, 1, 1, w, h, lambda i, j: base, words=(0, 1))
            return
        foot, head = 0.07, 0.10
        ny = round((h - foot - head) / 0.322)
        pw, ph = w / nx, (h - foot - head) / ny
        k.gap = 0.09
        zb = -d / 2
        tone = _tone(k, PUTTY)
        pull = {(3, 13): 0.085, (13, 9): 0.06, (27, 9): 0.09, (24, 12): 0.05} if nx >= 26 else {(6, 11): 0.09, (15, 13): 0.07, (3, 9): 0.05}
        with k.frame(at=(-w / 2, k.y0, zb)):
            k.add('paint', dense(box(w, foot, 0.014, 0.002, 1), 0.25, 'x'), at=(w / 2, foot / 2, 0.007), color='#2a211a', uv='box')
            k.add('paint', dense(box(w, head, 0.05, 0.004, 1), 0.25, 'x'), at=(w / 2, h - head / 2, 0.025), color=base.shade(0.72), uv='box')
            with k.frame(at=(0, foot, 0)):
                _fronts(k, nx, ny, pw, ph, tone, words=(3, 6), pull=pull, fronts=False, framed=9)
        return
    # ── ranges: bodies and fronts belong to the level (exact light), here is what sits on them
    two = w > 5
    k.gap = 0.2
    nx = round(w / 0.46)
    foot = 0.05
    ny = max(2, round((h - foot - 0.02) / 0.322))
    pw, ph = w / nx, (h - foot - 0.02) / ny
    fd = 0.028
    bd = d - (2 if two else 1) * fd
    with k.frame(at=(0, k.y0, 0)):
        zc = 0 if two else -fd / 2
        tone = _tone(k, PUTTY)
        for s in ((1, -1) if two else (1,)):
            with k.frame(rot=(0, 0 if s > 0 else 180, 0)):
                with k.frame(at=(-w / 2, foot, bd / 2 + (0 if two else zc))):
                    _fronts(k, nx, ny, pw, ph, tone, words=(2, 5), fronts=False)
        for i in range(1, nx):  # joints of the single cabinets on top
            k.add('paint', plane(0.006, bd - 0.01, axis='y'), at=(-w / 2 + i * pw, h + 0.0012, zc), color='#2f281f', uv='box', cull=False, crevice=0)
        if h > 1.8:
            for s in (-1, 1):  # end panel with its index
                with k.frame(at=(s * w / 2, 1.33, zc), rot=(0, 90 * s, 0)):  # under the letter the level paints there
                    k.add('paper', box(0.26, 0.34, 0.004), at=(0, 0, 0.003), color='#ece2c6', uv='box')
                    text(k, 'MISC', 0.075, at=(0, 0.06, 0.0055), color=RUST, weight=0.21, fit=0.22)
                    text(k, 'TO MISC', 0.03, at=(0, -0.05, 0.0055), color=UMBER, fit=0.22)
                    text(k, '(SEE ALSO: MISC)', 0.016, at=(0, -0.10, 0.0055), color=UMBER, fit=0.22)


# ═════════════════════════════ 1078 the vault from outside ═════════════════════════════

def _hatch(k: Kit) -> None:
    """Frame of the hatch: four plain bars, bolts, a line of light. Small and on its own, so that it never gets simplified away."""
    w, h, d = k.w, k.h, k.d
    ow, oh = 1.0, 0.7
    b, t = 0.10, 0.026
    zb = -d / 2
    for sy in (-1, 1):
        k.add('metal', box(ow + 2 * b, b, t, 0.0025, 1), at=(0, sy * (oh / 2 + b / 2), zb + t / 2), color='#a9b2b6', grain='x')
        k.add('rubber', box(ow, 0.006, t - 0.004), at=(0, sy * (oh / 2 - 0.003), zb + t / 2 - 0.002), color='#15191b', uv='box')
    for sx in (-1, 1):
        k.add('metal', box(b, oh, t, 0.0025, 1), at=(sx * (ow / 2 + b / 2), 0, zb + t / 2), color='#a0a9ad', grain='y')
        k.add('rubber', box(0.006, oh - 0.012, t - 0.004), at=(sx * (ow / 2 - 0.003), 0, zb + t / 2 - 0.002), color='#15191b', uv='box')
    with k.frame(at=(0, 0, zb + t)):
        bolt_row(k, [(x, sy * (oh / 2 + b / 2)) for sy in (-1, 1) for x in np.linspace(-ow / 2 - b / 2, ow / 2 + b / 2, 6)] + [(sx * (ow / 2 + b / 2), 0) for sx in (-1, 1)], 0.010, '#6d767c', washer=False)
        k.add('glow', plane(ow - 0.06, 0.010), at=(0, oh / 2 + 0.012, 0.0008), color=(0.35, 0.62, 0.8), cull=False, crevice=0)


@landmark(1078, budget=20000)
def vault_front(k: Kit) -> None:
    """From 2.5 m up; the enamel below is panels of the level."""
    if k.w < 2:
        return _hatch(k)
    w, h, d = k.w, k.h, k.d
    k.gap = 2.55
    zb = -d / 2
    n = round(w / 1.0)
    with k.frame(at=(0, k.y0, zb)):
        # ── belt course with the terms and conditions
        k.add('paint', dense(box(w, 0.15, 0.105, 0.010, 2), 0.5, 'x'), at=(0, 2.575, 0.0525), color=UMBER, uv='box')
        text(k, 'RECORDS VAULT', 0.070, at=(-w * 0.25, 2.575, 0.105), color='#e3cf9e', track=0.5, weight=0.18)
        text(k, '45 % HUMIDITY   0 % HUMANITY', 0.042, at=(w * 0.25, 2.575, 0.105), color='#c3ad7c', track=0.3)
        # ── fluted glass
        gy0, gy1 = 2.66, h - 0.38
        k.add('paint', dense(box(w, 0.38, 0.115, 0.012, 2), 0.5, 'x'), at=(0, h - 0.19, 0.0575), color=UMBER, uv='box')
        bays = n
        bw = w / bays
        for i in range(bays + 1):
            x = min(max(-w / 2 + i * bw, -w / 2 + 0.03), w / 2 - 0.03)
            k.add('paint', box(0.06, gy1 - gy0 + 0.04, 0.10, 0.008, 2), at=(x, (gy0 + gy1) / 2, 0.05), color=UMBER, uv='box')
        k.add('paint', box(w, 0.045, 0.085, 0.006, 1), at=(0, gy0 + (gy1 - gy0) * 0.62, 0.0425), color=UMBER, uv='box')
        # behind it: light from above, and the one thing that stands there and is tall enough, the hose of the climate
        off = k._stack[-1][1]
        hose = -1.67
        panes = [(1.0, 1.0, 1.0), (0.92, 1.0, 0.99), (1.03, 1.0, 0.95), (0.95, 0.99, 1.04), (1.0, 1.02, 0.98), (0.93, 1.0, 1.02)]

        def lit(i):
            def f(P, N):
                x, y = P[:, 0] - off[0], P[:, 1] - off[1]
                u = (x / 0.06) % 1.0 - 0.5                      # every flute is a small lens
                xs = x - u * 0.06 * 2.6
                t = np.clip((y - gy0) / (gy1 - gy0), 0, 1)
                m = (0.50 + 0.62 * t ** 1.25) * (0.86 + 0.20 * np.cos(u * TAU))
                m = m * (1 - 0.46 * np.clip((0.16 - np.abs(xs - hose - 0.05 * np.sin(y * 3))) / 0.08, 0, 1))
                m = m * (1 - 0.16 * np.clip(1 - np.abs(y - gy0 - 0.02) / 0.35, 0, 1))
                return np.stack([m * (0.84 + 0.16 * m) * panes[i % 6][0], m * panes[i % 6][1], m ** 0.93 * panes[i % 6][2]], 1)
            return f
        ysplit = gy0 + (gy1 - gy0) * 0.62
        for i in range(bays):
            xa, xb = -w / 2 + i * bw + 0.045, -w / 2 + (i + 1) * bw - 0.045
            if i == 4:  # this one is on order
                # wrapping paper with the light of the vault behind it
                k.add('glow', plane(xb - xa, ysplit - gy0 - 0.03, 8, 8), at=((xa + xb) / 2, (gy0 + ysplit) / 2, 0.047), color=(0.30, 0.185, 0.085), vcol=lambda P, N: 0.62 + 0.5 * np.clip((P[:, 1] - off[1] - gy0) / (ysplit - gy0), 0, 1), cull=False, crevice=0)
                for sx, sy, a in ((-1, 1, 42), (1, 1, -42), (-1, -1, -42), (1, -1, 42)):
                    k.add('paper', plane(0.22, 0.045), at=((xa + xb) / 2 + sx * (xb - xa) * 0.45, (gy0 + ysplit) / 2 + sy * (ysplit - gy0) * 0.44, 0.0495), rot=(0, 0, a), color='#d8cba2', uv='box', cull=False, crevice=0)
                text(k, 'GLASS ON', 0.095, at=((xa + xb) / 2, (gy0 + ysplit) / 2 + 0.17, 0.0485), color='#2a211a', weight=0.2, stencil=True)
                text(k, 'ORDER', 0.095, at=((xa + xb) / 2, (gy0 + ysplit) / 2 + 0.01, 0.0485), color='#2a211a', weight=0.2, stencil=True)
                text(k, 'SINCE 1987', 0.055, at=((xa + xb) / 2, (gy0 + ysplit) / 2 - 0.15, 0.0485), color='#2a211a', weight=0.19)
            nx = max(4, round((xb - xa) / 0.020))
            xs = np.linspace(xa, xb, nx + 1)
            ys = np.linspace(ysplit + 0.02 if i == 4 else gy0 + 0.01, gy1, 8 if i == 4 else 19)
            k.add('glow', sheet(np.array([[(x, y, 0.045 + 0.010 * math.cos((x / 0.06) * TAU)) for x in xs] for y in ys]), sharp=80), color=(0.36, 0.56, 0.70), vcol=lit(i), cull=False, crevice=0)


# ═════════════════════════════ 1079 the in-tray ═════════════════════════════

@landmark(1079, budget=15000)
def in_tray(k: Kit) -> None:
    """A letter tray on the floor and what has been put into it since 1983. Strapped to the wall behind it twice; IN stands on it."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.09
    with k.frame(at=(0, k.y0, 0)):
        k.add('metal', box(w - 0.02, 0.012, d - 0.02, 0.003, 1), at=(0, 0.03, 0), color='#5d574c', uv='box')
        for sx in (-1, 1):
            k.add('metal', box(0.012, 0.09, d - 0.02, 0.003, 1), at=(sx * (w / 2 - 0.016), 0.06, 0), color='#5d574c', uv='box')
            for sz in (-1, 1):
                k.add('rubber', cyl(0.016, 0.024, seg=8), at=(sx * (w / 2 - 0.05), 0.012, sz * (d / 2 - 0.05)), color='#1b1712')
        k.add('paint', box(0.2, 0.06, 0.006), at=(0, 0.062, d / 2 - 0.008), color=UMBER, uv='box')
        text(k, 'IN', 0.038, at=(0, 0.062, d / 2 - 0.005), color='#e9dcb8', weight=0.2)
        y = 0.037
        i = 0
        tones = ['#e9e0c8', '#ddd0ae', '#efe8d6', '#d6c79f', '#e2d6b6', '#cdbb8d', '#efe9da', '#c9a974']
        while y < h - 0.03:
            t = min(k.r(0.018, 0.085), h - 0.01 - y)
            lean = 0.030 * math.sin(y * 1.35 + 0.4) + 0.012 * math.sin(y * 4.1)
            folder = k.r() < 0.30
            pw, pd = (0.44, 0.35) if folder else (k.r(0.38, 0.41), k.r(0.29, 0.32))
            c = k.choice(['#a5542c', '#b9863c', '#7d6a45', '#4f6a63', '#8c3a22', '#c2a468']) if folder else k.choice(tones)
            with k.frame(at=(lean + k.r(-0.012, 0.012), y + t / 2, k.r(-0.02, 0.02) - 0.01), rot=(0, k.r(-7, 7), 0)):
                if folder:
                    k.add('paper', box(pw - 0.02, t - 0.004, pd - 0.02), color='#ebe2ca', uv='box')
                    for s in (-1, 1):
                        k.add('paper', box(pw, 0.002, pd), at=(0, s * (t / 2 - 0.001), 0), color=c, uv='box')
                    k.add('paper', box(0.004, t, pd), at=(-pw / 2, 0, 0), color=c, uv='box')
                else:
                    k.add('paper', box(pw, t, pd), color=c, uv='box')
                    m = int(t / 0.009)
                    for q in range(m):  # edges of single sheets
                        if k.r() < 0.4:
                            k.add('paper', box(pw + k.r(-0.004, 0.012), 0.0012, pd + k.r(-0.004, 0.012)), at=(k.r(-0.005, 0.005), -t / 2 + (q + 0.5) * t / m, k.r(-0.005, 0.005)), color=k.choice(tones), uv='box')
                if k.r() < 0.28:
                    s = k.r(-0.12, 0.12)
                    k.add('paper', plane(0.05, 0.05), at=(s, -0.012, pd / 2 + 0.004), rot=(k.r(-14, 4), 0, k.r(-8, 8)), color=k.choice(['#f0c93c', '#f2a35c', '#e8705a', '#9fc4a8']), cull=False, uv='box')
            y += t
            i += 1
        for sy in (h * 0.36, h * 0.68):  # ratchet straps
            k.add('fabric', prism(rrect(0.50, 0.40, 0.03, 3), 0.045, 0.0, holes=[rrect(0.494, 0.394, 0.028, 3)]).rot(x=90), at=(0.012, sy, -0.01), color='#a8431f', uv='box')
            k.add('metal', box(0.07, 0.05, 0.022, 0.005, 1), at=(0.08, sy, 0.198), color='#8b857a', uv='box')
