"""SC-105 Line of Sight, the records library.

1050 the Long View: rose, gear and graduated hoops · 1058 its tube (same box, two templates because of the triangle budget)
1051 carved service window (from 2.8 m width on: open and lit; narrower: closed) · 1052 cast-iron radiator
1053 ticket machine · 1054 deposit boxes; deeper than 0.3 m: a bay of the iron stacks (the centimetres above 2.40 m choose the
contents: 0-2 end bays with a name plate at -X, 3-5 plain ones) · 1055 card index (a width over 1.45 m holds A to M, else N to Z)
1056 waiting-room settle; narrower than 0.3 m: newel post · 1057 reading chair · 1059 eye chart"""
from __future__ import annotations

import math

import numpy as np

from kinds._lettering import lettering, text, text_round, width as text_width
from kit import *
from landmarks import landmark

GREEN = '#2f5a45'          # bottle-green enamel
GREEN_DARK = '#1d3a2d'
INK = '#1a1613'
CREAM = '#efe6cd'
AGED = grey(0.74)          # × satin brass
DARK = '#23211e'


def _ring(R: float, wd: float, t: float, n=96, ease=0.004) -> Geo:
    """Flat hoop in the XY plane: section `wd` radial, `t` along Z, eased edges."""
    pts = [(R * math.cos(a), R * math.sin(a), 0.0) for a in np.linspace(0, TAU, n + 1)[:-1]]
    return sweep(rrect(wd, t, ease, 1), pts, closed=True, up=(0, 0, 1), sharp=40)


def _hoop(R: float, h: float, t: float, n=96, ease=0.004) -> Geo:
    """Standing hoop around Y: section `t` radial, `h` along Y."""
    pts = [(R * math.sin(a), 0.0, R * math.cos(a)) for a in np.linspace(0, TAU, n + 1)[:-1]]
    return sweep(rrect(t, h, ease, 1), pts, closed=True, up=(0, 1, 0), sharp=40)


def _dense(a: float, b: float, step: float) -> np.ndarray:
    return np.linspace(a, b, max(2, int(math.ceil(abs(b - a) / step)) + 1))


def _fwd(profile, seg=42, sharp=35.0, step=0.22) -> Geo:
    """Turned part around the local Z axis; profile = (radius, z), from back to front. Long stretches are divided, because
    baked light is stored per vertex."""
    pr = [profile[0]]
    for (r0, z0), (r1, z1) in zip(profile[:-1], profile[1:]):
        n = max(1, int(math.ceil(math.hypot(r1 - r0, z1 - z0) / step)))
        pr += [(r0 + (r1 - r0) * i / n, z0 + (z1 - z0) * i / n) for i in range(1, n + 1)]
    return lathe(pr, seg, sharp=sharp).rot(x=90)


def _plank(w: float, h: float, d: float, r=0.004, seg=2, step=0.2) -> Geo:
    """Board along X with rounded long edges, divided along its length."""
    ring = rrect(d, h, r, seg)
    return _oriented(loft([[(x, y, z) for z, y in ring] for x in _dense(-w / 2, w / 2, step)], sharp=40))


def _sheet(x0: float, x1: float, y0: float, y1: float, step=0.11) -> Geo:
    """Flat rectangle facing +Z, in small squares."""
    return plane(x1 - x0, y1 - y0, max(1, round((x1 - x0) / step)), max(1, round((y1 - y0) / step))).move((x0 + x1) / 2, (y0 + y1) / 2, 0)


def _ticks(R0: float, R1: float, n: int, wd: float, big=5, longer=1.8) -> Geo:
    """Radial graduation marks in the XY plane, facing +Z."""
    v, f = [], []
    for i in range(n):
        a = TAU * i / n
        L = (R1 - R0) * (longer if i % big == 0 else 1.0)
        w = wd * (1.5 if i % big == 0 else 1.0) / 2
        c, s = math.cos(a), math.sin(a)
        b = len(v)
        for r, e in ((R1, -w), (R1, w), (R1 - L, w), (R1 - L, -w)):
            v.append((c * r - s * e, s * r + c * e, 0.0))
        f.append([b, b + 1, b + 2, b + 3])
    g = Geo(np.array(v), f, sharp=30)
    fn, _ = g.face_normals()
    return g.flip() if fn[:, 2].sum() < 0 else g


# ═════════════════════════════ 1050 The Long View ═════════════════════════════

PITCH = 26.5                         # the front (+Z) of the tube looks down by this
RC, RB, RA = 1.62, 1.40, 1.19        # hoops: horizontal, upright, on the tube
PIVOT = 1.56                         # height of the axis above the lower side of the box


@landmark(1050, budget=25000, hangs=True)
def long_view(k: Kit) -> None:
    """The mounting of the telescope: ceiling rose, post with worm gear, tie rods, a compass hoop and an upright hoop with
    degrees. Teal ball = accent."""
    h = k.h
    top = h / 2
    py = -h / 2 + PIVOT
    col = k.accent('#1f8a80', '#d9593b')
    P = (0.0, py, 0.0)

    # ── ceiling rose, post, worm gear
    k.add('brass', lathe([(0.0, -0.10), (0.10, -0.10), (0.12, -0.085), (0.12, -0.06), (0.30, -0.05), (0.36, -0.035), (0.37, -0.012), (0.37, 0.0), (0, 0)], 48), at=(0, top, 0), color=AGED)
    for i in range(8):
        a = (i + 0.5) * 45 * DEG
        with k.frame(at=(math.sin(a) * 0.325, top - 0.0445, math.cos(a) * 0.325), rot=(90, 0, 0)):
            hw.screw(k, 0.014, 'hex', '#c9b48c')
    yb = py + RB + 0.055             # top of the upright hoop
    post = top - 0.10 - yb
    k.add('paint', cyl(0.042, post, seg=20, caps='none'), at=(0, yb + post / 2, 0), color=GREEN_DARK)
    for y, r, t in ((yb + 0.05, 0.085, 0.10), (yb + 0.13, 0.066, 0.05), (top - 0.15, 0.070, 0.09)):
        k.add('brass', cyl(r, t, seg=32, bevel=0.006), at=(0, y, 0), color=WHITE)
    gy = yb + 0.30                   # azimuth wheel: 60 teeth, six arms
    n = 60
    out = []
    for i in range(n):
        for da, r in ((0.10, 0.300), (0.28, 0.326), (0.62, 0.326), (0.80, 0.300)):
            a = TAU * (i + da) / n
            out.append((math.cos(a) * r, math.sin(a) * r))
    holes = []
    for i in range(6):
        a0, a1 = TAU * (i + 0.13) / 6, TAU * (i + 0.87) / 6
        A = np.linspace(a0, a1, 7)
        holes.append([(math.cos(a) * 0.255, math.sin(a) * 0.255) for a in A] + [(math.cos(a) * 0.105, math.sin(a) * 0.105) for a in np.linspace(a1 - 0.10, a0 + 0.10, 5)])
    k.add('brass', prism(out, 0.034, holes=holes).rot(x=-90), at=(0, gy, 0), color=grey(0.86), uv='box')
    k.add('brass', cyl(0.095, 0.075, seg=32, bevel=0.006), at=(0, gy, 0), color=WHITE)
    # worm and its bracket
    wx = 0.372
    k.add('metal', cyl(0.036, 0.20, seg=18, bevel=0.004, axis='z'), at=(wx, gy, 0), color='#b9bec4')
    for i in range(7):
        k.add('metal', torus(0.036, 0.0075, 18, 6).rot(x=82), at=(wx, gy, -0.075 + i * 0.025), color='#8d949b')
    k.add('metal', rod((wx, gy, -0.17), (wx, gy, 0.24), 0.012, 12), color='#aab0b6')
    k.add('paint', box(0.030, 0.10, 0.05, 0.006), at=(wx, gy + 0.02, -0.135), color=GREEN)
    k.add('paint', box(0.030, 0.10, 0.05, 0.006), at=(wx, gy + 0.02, 0.135), color=GREEN)
    k.add('paint', box(wx + 0.02, 0.028, 0.32, 0.006), at=(wx / 2 + 0.005, gy + 0.080, 0), color=GREEN)
    with k.frame(at=(wx, gy, 0.24)):
        k.add('brass', torus(0.055, 0.008, 28, 8).rot(x=90), color=WHITE)
        for i in range(3):
            a = i * 120 * DEG
            k.add('brass', rod((0, 0, 0), (math.cos(a) * 0.055, math.sin(a) * 0.055, 0), 0.0055, 8), color=WHITE)
        k.add('gloss', sphere(0.014, 12, 8), at=(0, 0.055, 0.016), color='#241d19')

    # ── four tie rods with turnbuckles to the horizontal hoop
    for i in range(4):
        a = (45 + 90 * i) * DEG
        q = np.array([math.sin(a), 0, math.cos(a)])
        p0 = np.array([0, top - 0.075, 0]) + q * 0.26
        p1 = np.array([0, py + 0.085, 0]) + q * RC
        k.add('metal', rod(p0, p1, 0.0095, 10), color='#6b6457')
        for t, L, r in ((0.10, 0.09, 0.019), (0.55, 0.20, 0.0165)):
            c = p0 + (p1 - p0) * t
            u = (p1 - p0) / np.linalg.norm(p1 - p0)
            k.add('brass', cyl(r, L, seg=12, bevel=0.005).align(u, c), color=AGED)
        with k.frame(at=(q[0] * RC, py + 0.075, q[2] * RC), rot=(0, 45 + 90 * i, 0)):
            k.add('brass', box(0.075, 0.060, 0.055, 0.008), color=WHITE)

    with k.frame(at=P):
        # ── horizontal hoop: compass scale and a motto around it
        k.add('brass', _hoop(RC, 0.150, 0.030, 120), color=WHITE, grain='x', uv='keep')
        for sy in (-1, 1):
            k.add('brass', _hoop(RC + 0.004, 0.018, 0.046, 120), at=(0, sy * 0.066, 0), color=AGED, uv='keep')
        for i, s in enumerate(('THE FURTHER YOU LOOK', 'THE LARGER THE ESTIMATE', 'THE LONG VIEW', 'PARALLAX & PARTNERS 1954')):
            text_round(k, s, 0.062, RC + 0.0155, at=(0, 0.008, 0), yaw=[0, 90, 180, 270][i], color=INK, weight=0.15, lift=0.0008)
            with k.frame(at=(math.sin((45 + 90 * i) * DEG) * (RC + 0.018), 0.008, math.cos((45 + 90 * i) * DEG) * (RC + 0.018)), rot=(0, 45 + 90 * i, 0)):
                k.add('gloss', prism([(0, 0.05), (0.026, 0), (0, -0.05), (-0.026, 0)], 0.004), color='#c4553a' if i % 2 else INK)
        tk = _ticks(RC - 0.012, RC + 0.012, 180, 0.004, 9, 1.0)
        k.add('paint', tk.rot(x=-90), at=(0, 0.0762, 0), color=INK, cull=False, crevice=0, uv='box')

        # ── upright hoop with degrees on both faces
        k.add('brass', _ring(RB, 0.110, 0.036, 112), color=grey(0.92), uv='keep')
        for sz in (-1, 1):
            with k.frame(rot=(0, 0 if sz > 0 else 180, 0)):
                k.add('paint', _ticks(RB + 0.022, RB + 0.045, 120, 0.0045, 5, 1.9), at=(0, 0, 0.0189), color=INK, cull=False, crevice=0, uv='box')
                for i in range(12):
                    a = i * 30
                    with k.frame(rot=(0, 0, -a)):
                        text(k, str((i * 30) % 360), 0.034, at=(0, RB - 0.026, 0.0186), color=INK, weight=0.16)
        # ── bodies on the hoops
        a = 52 * DEG
        k.add('gloss', sphere(0.115, 32, 20), at=(-math.cos(a) * RB, math.sin(a) * RB, 0), color=col)
        a = 20 * DEG
        k.add('marble', sphere(0.085, 28, 18), at=(math.sin(a) * RC, 0.0, math.cos(a) * RC), color='#fff6e6')
        k.add('gloss', sphere(0.060, 24, 16), at=(math.cos(70 * DEG) * RB, math.sin(70 * DEG) * RB, 0), color='#c4553a')
    k.gap = 0.85                     # the box is as long as the tube


@landmark(1058, budget=25000, hangs=True)
def long_view_tube(k: Kit) -> None:
    """The telescope itself with its own hoop, the trunnions and the hand wheel; the axis goes through the middle of the box,
    PIVOT above its lower side. Iris = accent."""
    col = k.accent('#1f8a80', '#d9593b')
    with k.frame(at=(0.0, -k.h / 2 + PIVOT, 0.0)):
        # ── hoop on the tube
        with k.frame(rot=(PITCH, 0, 0)):
            k.add('paint', _ring(RA, 0.070, 0.050, 84, 0.008), color=GREEN, uv='box')
            for sz in (-1, 1):
                k.add('brass', _ring(RA, 0.030, 0.012, 96, 0.0), at=(0, 0, sz * 0.027), color=WHITE, uv='keep')
            # four spokes, cranked like the legs of an instrument stand
            for i in range(4):
                a = (45 + 90 * i) * DEG
                c, s = math.cos(a), math.sin(a)
                k.add('paint', rod((c * 0.42, s * 0.42, 0), (c * (RA - 0.03), s * (RA - 0.03), 0), 0.020, 14), color=GREEN)
                for r, rr, L in ((0.455, 0.036, 0.07), (0.80, 0.030, 0.035), (RA - 0.055, 0.034, 0.05)):
                    k.add('brass', cyl(rr, L, seg=18, bevel=0.005, bseg=1).align((c, s, 0), (c * r, s * r, 0)), color=WHITE)

        # ── trunnions through all three hoops
        for sx in (-1, 1):
            k.add('brass', rod((sx * 0.38, 0, 0), (sx * (RC + 0.05), 0, 0), 0.030, 20), color=grey(0.85))
            for r, rr, L in ((RA, 0.066, 0.12), ((RA + RB) / 2, 0.050, 0.05), (RB, 0.075, 0.075), ((RB + RC) / 2, 0.050, 0.05), (RC, 0.090, 0.075), (RC + 0.055, 0.060, 0.045)):
                k.add('brass', cyl(rr, L, seg=20, bevel=0.007, bseg=1, axis='x'), at=(sx * r, 0, 0), color=WHITE if rr > 0.055 else AGED)
        # hand wheel, on the right
        with k.frame(at=(RC + 0.10, 0, 0), rot=(0, 90, 0)):
            k.add('brass', torus(0.20, 0.0155, 40, 8).rot(x=90), color=WHITE)
            k.add('brass', cyl(0.045, 0.06, seg=24, bevel=0.006, axis='z'), color=AGED)
            for i in range(5):
                a = i * 72 * DEG
                k.add('brass', rod((math.cos(a) * 0.04, math.sin(a) * 0.04, 0), (math.cos(a) * 0.19, math.sin(a) * 0.19, 0), 0.010, 10), color=AGED)
            k.add('walnut', lathe([(0.012, 0), (0.021, 0.02), (0.022, 0.055), (0.012, 0.085), (0, 0.088)], 16).rot(x=90), at=(math.cos(1.2) * 0.20, math.sin(1.2) * 0.20, 0.005), color='#e8d8c8')

        # ── the telescope
        with k.frame(rot=(PITCH, 0, 0)):
            # main barrel, enamelled, with turned brass bands
            k.add('paint', _fwd([(0.330, -0.62), (0.345, -0.60), (0.345, 1.50), (0.330, 1.52)]), color=GREEN, uv='box')
            for z, w_, r in ((-0.60, 0.07, 0.362), (-0.32, 0.035, 0.356), (0.32, 0.035, 0.356), (0.74, 0.030, 0.355), (0.80, 0.018, 0.352), (1.44, 0.090, 0.366)):
                k.add('brass', _fwd([(r - 0.03, z - w_ / 2), (r - 0.004, z - w_ / 2), (r, z - w_ / 2 + 0.006), (r, z + w_ / 2 - 0.006), (r - 0.004, z + w_ / 2), (r - 0.03, z + w_ / 2)], 36), color=WHITE)
            # trunnion block
            k.add('brass', _fwd([(0.34, -0.21), (0.395, -0.20), (0.405, -0.17), (0.405, 0.17), (0.395, 0.20), (0.34, 0.21)]), color=grey(0.9))
            for sz in (-1, 1):
                for i in range(12):
                    a = (i + 0.5) * 30 * DEG
                    with k.frame(at=(math.sin(a) * 0.4045, math.cos(a) * 0.4045, sz * 0.145), m3=_look((math.sin(a), math.cos(a), 0))):
                        hw.screw(k, 0.013, 'pan', '#c9b48c')
            # dew shield: wider, leather-covered, flared lip
            k.add('paint', _fwd([(0.35, 1.48), (0.415, 1.52), (0.425, 1.56), (0.425, 2.36), (0.415, 2.39)]), color=GREEN_DARK, uv='box')
            k.add('leather', _fwd([(0.424, 1.66), (0.434, 1.665), (0.434, 2.24), (0.424, 2.245)]), color='#6b2b22', uv='box')
            for z, r in ((1.60, 0.440), (2.30, 0.440)):
                k.add('brass', _fwd([(0.41, z - 0.045), (r - 0.004, z - 0.045), (r, z - 0.04), (r, z + 0.04), (r - 0.004, z + 0.045), (0.41, z + 0.045)]), color=WHITE)
            k.add('brass', _fwd([(0.40, 2.36), (0.435, 2.36), (0.462, 2.42), (0.470, 2.46), (0.462, 2.49), (0.44, 2.50), (0.418, 2.485), (0.405, 2.43), (0.400, 2.30)], 54), color=WHITE)
            for i in range(12):
                a = (i + 0.5) * 30 * DEG
                with k.frame(at=(math.sin(a) * 0.442, math.cos(a) * 0.442, 2.4985)):
                    hw.screw(k, 0.010, 'pan', '#b9a47c')
            k.add('paint', _fwd([(0.401, 2.43), (0.399, 2.10)]).flip(), color='#0c0b0a', cull=False, uv='box')
            k.add('paint', _fwd([(0.401, 2.10), (0.399, 2.43)]), color='#0c0b0a', cull=False, uv='box')
            # behind the glass it is an eye: enamel iris, sixteen blades, a lit pupil
            k.add('gloss', disc(0.40, 48, axis='z'), at=(0, 0, 2.18), color='#0f1412', cull=False, uv='box')
            blades = 16
            for i in range(blades):
                a0, a1 = TAU * i / blades, TAU * (i + 0.80) / blades
                tw = 0.42
                pts = [(math.cos(a0) * 0.385, math.sin(a0) * 0.385), (math.cos((a0 + a1) / 2) * 0.392, math.sin((a0 + a1) / 2) * 0.392), (math.cos(a1) * 0.385, math.sin(a1) * 0.385),
                       (math.cos(a1 + tw) * 0.175, math.sin(a1 + tw) * 0.175), (math.cos(a0 + tw) * 0.175, math.sin(a0 + tw) * 0.175)]
                k.add('gloss', prism(pts, 0.004), at=(0, 0, 2.20 + 0.003 * (i % 2)), color=col.shade(0.75 + 0.4 * (i % 2)), uv='box')
            k.add('brass', _ring(0.178, 0.022, 0.016, 48, 0.003), at=(0, 0, 2.215), color=WHITE, uv='keep')
            k.add('glow', disc(0.168, 32, axis='z'), at=(0, 0, 2.21), color=(4.0, 3.0, 1.7), cull=False)
            # the objective itself
            k.add('clear', _fwd([(0.402, 2.300), (0.36, 2.345), (0.27, 2.385), (0.14, 2.410), (0, 2.418)], 40, 80), color='#1b2a2a', cull=False)
            # draw tubes with extension marks
            k.add('brass', _fwd([(0.262, -1.36), (0.270, -1.35), (0.270, -0.60)]), color=WHITE)
            k.add('brass', _fwd([(0.255, -1.40), (0.288, -1.395), (0.292, -1.38), (0.292, -1.33), (0.288, -1.315), (0.268, -1.31)]), color=AGED)
            k.add('brass', _fwd([(0.205, -1.96), (0.212, -1.95), (0.212, -1.38)]), color=grey(0.93))
            k.add('brass', _fwd([(0.19, -2.00), (0.226, -1.995), (0.230, -1.98), (0.230, -1.93), (0.226, -1.915), (0.21, -1.91)]), color=AGED)
            for i in range(9):
                z = -0.70 - i * 0.065
                k.add('paint', _band(0.2706, z, 0.0035, 64 if i % 4 == 0 else 34), color=INK, cull=False, crevice=0, uv='box')
            for i, s in enumerate(('NEAR', 'FAR', 'Q4')):
                with k.frame(at=(0, 0, -0.80 - i * 0.24)):
                    with k.frame(rot=(0, 0, -24)):
                        text(k, s, 0.032, at=(0, 0.2716, 0), rot=(-90, 0, 0), color=INK, weight=0.17)
            # eyepiece: knurled ring, leather cup
            k.add('brass', _fwd([(0.150, -2.28), (0.158, -2.27), (0.158, -1.98)]), color=WHITE)
            kn = []
            for i in range(60):
                r = 0.184 if i % 2 else 0.176
                a = TAU * i / 60
                kn.append((math.cos(a) * r, math.sin(a) * r))
            k.add('brass', prism(kn, 0.085, sharp=20), at=(0, 0, -2.12), color=AGED, uv='box')
            k.add('leather', _fwd([(0.10, -2.44), (0.150, -2.475), (0.188, -2.47), (0.198, -2.44), (0.186, -2.36), (0.165, -2.28), (0.15, -2.26)]), color='#2a211c', uv='box')
            k.add('gloss', _fwd([(0, -2.418), (0.115, -2.440)]), color='#141a19', cull=False, uv='box')
            # focus knob and rack
            for sx in (-1, 1):
                k.add('brass', cyl(0.018, 0.13, seg=12, axis='x'), at=(sx * 0.32, -0.15, -0.76), color=AGED)
                k.add('brass', cyl(0.062, 0.034, seg=24, bevel=0.006, bseg=1, axis='x'), at=(sx * 0.395, -0.15, -0.76), color=WHITE)
            k.add('metal', box(0.03, 0.02, 0.62), at=(0, -0.275, -0.98), color='#8d949b')
            k.add('paint', box(0.52, 0.10, 0.12, 0.02), at=(0, -0.245, -0.74), color=GREEN)
            # finder on two rings
            fy = 0.545
            k.add('brass', _fwd([(0.050, -0.52), (0.054, -0.51), (0.054, 0.42), (0.062, 0.45), (0.074, 0.62), (0.078, 0.66), (0.070, 0.67), (0.064, 0.64)], 28), at=(0, fy, 0.15), color=WHITE)
            k.add('gloss', disc(0.066, 24, axis='z'), at=(0, fy, 0.79), color='#20302c', cull=False, uv='box')
            k.add('leather', _fwd([(0.030, -0.60), (0.046, -0.60), (0.050, -0.52)], 24), at=(0, fy, 0.15), color='#2a211c', uv='box')
            for z in (-0.10, 0.46):
                k.add('brass', _ring(0.074, 0.018, 0.034, 32, 0.004), at=(0, fy, z), color=AGED, uv='keep')
                k.add('brass', box(0.036, 0.15, 0.034, 0.006), at=(0, 0.425, z), color=AGED)
                for i in range(3):
                    with k.frame(at=(0, fy, z), rot=(0, 0, 60 + 120 * i)):
                        k.add('brass', cyl(0.008, 0.055, seg=10), at=(0, 0.092, 0), color=WHITE)
                        k.add('brass', cyl(0.0145, 0.012, seg=14, bevel=0.002), at=(0, 0.118, 0), color=WHITE)
            # name plate along the barrel, both sides
            for sx in (-1, 1):
                with k.frame(at=(sx * 0.3462, 0.0, 1.10), rot=(0, 90 * sx, 0)):
                    k.add('brass', _curved_plate(0.52, 0.12, 0.3462), color=WHITE, uv='box')
                    text(k, 'THE LONG VIEW', 0.046, at=(0, 0.012, 0.0062), color=INK, weight=0.15, fit=0.44)
                    text(k, 'DO NOT USE FOR FORECASTS', 0.017, at=(0, -0.036, 0.0044), color=INK, weight=0.15, fit=0.44)
            # counterweight under the back
            k.add('metal', rod((0, -0.33, -0.36), (0, -0.62, -0.36), 0.018, 12), color='#9aa0a6')
            k.add('paint', sphere(0.105, 22, 13), at=(0, -0.70, -0.36), color=DARK)
            k.add('brass', cyl(0.035, 0.03, seg=20, bevel=0.005), at=(0, -0.60, -0.36), color=WHITE)
    k.gap = 1.2                      # the mounting fills the rest of the box


def _look(n) -> np.ndarray:
    """Rotation whose +Z points along n."""
    z = np.array(n, float)
    z /= np.linalg.norm(z)
    up = np.array([0, 0, 1.0]) if abs(z[2]) < 0.9 else np.array([0, 1.0, 0])
    x = np.cross(up, z)
    x /= np.linalg.norm(x)
    return np.stack([x, np.cross(z, x), z], 1)


def _band(R: float, z: float, wd: float, deg: float) -> Geo:
    """Engraved line on the upper side of a tube around Z."""
    n = max(4, int(deg / 6))
    a = np.linspace(-deg / 2, deg / 2, n + 1) * DEG
    v = [(math.sin(t) * R, math.cos(t) * R, z - wd / 2) for t in a] + [(math.sin(t) * R, math.cos(t) * R, z + wd / 2) for t in a]
    f = [[i, i + n + 1, i + n + 2, i + 1] for i in range(n)]
    g = Geo(np.array(v), f, sharp=80)
    fn, _ = g.face_normals()
    return g.flip() if fn[:, 1].sum() < 0 else g


def _curved_plate(w: float, h: float, R: float, t=0.004) -> Geo:
    """Plate bent round an axis along X, facing +Z."""
    n = 6
    ys = np.linspace(-h / 2, h / 2, n + 1)
    z = np.sqrt(np.maximum(0, R * R - ys * ys)) - R
    ring = [(y, zz) for y, zz in zip(ys, z)] + [(y, zz + t) for y, zz in list(zip(ys, z))[::-1]]
    return loft([[(-w / 2, y, zz) for y, zz in ring], [(w / 2, y, zz) for y, zz in ring]], sharp=30).flip() if False else _oriented(loft([[(-w / 2, y, zz) for y, zz in ring], [(w / 2, y, zz) for y, zz in ring]], sharp=30))


def _oriented(g: Geo) -> Geo:
    """Closed shape with its faces turned outwards (by its volume)."""
    fn, a = g.face_normals()
    c = np.add.reduceat(g.v[g.lv], g.ls, axis=0) / g.lt[:, None]
    return g if ((c * fn).sum(1) * a).sum() > 0 else g.flip()


# ═════════════════════════════ 1051, 1052 windows of the waiting room ═════════════════════════════

def _run_x(profile, w: float, returns=True) -> Geo:
    """Moulding profile (z out of the wall, y up) along X, centred."""
    return _oriented(loft([[(x, y, z) for z, y in profile] for x in _dense(-w / 2, w / 2, 0.16)], sharp=30))


def _fluted(w: float, d: float, L: float, n=5) -> Geo:
    """Pilaster shaft standing on y = 0, back on z = 0."""
    f = w / (n + 0.9)
    r = f * 0.34
    pts = [(-w / 2, 0.0), (w / 2, 0.0), (w / 2, d)]
    for i in range(n):
        c = w / 2 - f * (0.95 + i)
        pts += [(c + r * math.cos(a), d - r * 0.62 * math.sin(a)) for a in np.linspace(0, math.pi, 6)]
    pts.append((-w / 2, d))
    return _oriented(loft([[(x, y, z) for x, z in pts] for y in _dense(0, L, 0.22)], sharp=30))


def _eye(k: Kit, w: float, lit: bool) -> None:
    """House eye on the XY plane: brass almond, enamel iris, the perspective square for a pupil."""
    a = w / 2
    hh = a * 0.52
    R = (a * a + hh * hh) / (2 * hh)
    t0 = math.asin(a / R)
    arc = lambda s, n=16: [(R * math.sin(t), s * (R * math.cos(t) - (R - hh))) for t in np.linspace(-t0, t0, n)]
    def almond(q):
        up = [(x * q, y * q) for x, y in arc(1)]
        dn = [(x * q, y * q) for x, y in arc(-1)]
        return up + dn[::-1][1:-1]
    k.add('brass', prism(almond(1.0), 0.020, 0.004, 1, holes=[almond(0.82)]), at=(0, 0, 0.010), color=WHITE, uv='box')
    k.add('gloss', prism(almond(0.84), 0.006), at=(0, 0, 0.003), color='#f2ead6' if lit else '#b9b29c', uv='box')
    k.add('brass', _ring(hh * 0.70, hh * 0.13, 0.014, 40, 0.003), at=(0, 0, 0.011), color=WHITE, uv='keep')
    k.add('gloss', disc(hh * 0.68, 32, axis='z'), at=(0, 0, 0.0085), color=GREEN if lit else '#4b5751', cull=False, uv='box')
    s = hh * 0.62
    sq = lambda q: [(-q, -q), (q, -q), (q, q), (-q, q)]
    k.add('brass', prism(sq(s / 2), 0.006, holes=[sq(s * 0.36)]), at=(0, 0, 0.012), color=WHITE, uv='box')
    k.add('brass', prism(sq(s * 0.21), 0.006, holes=[sq(s * 0.12)]), at=(0, 0, 0.012), color=WHITE, uv='box')
    for i in range(4):
        with k.frame(rot=(0, 0, 45 + 90 * i)):
            k.add('brass', box(s * 0.30, s * 0.07, 0.005), at=(s * 0.41, 0, 0.0115), color=WHITE, uv='box')


def _window(k: Kit, lit: bool) -> None:
    """Carved timber surround of a service window. Opening: the box width minus one metre, 0.55 … 1.50 m above the floor.
    The face of the wall is the middle of the box, because the lining of the hole goes through the wall. Nothing below 2.4 m
    stands more than 3 cm off the wall. A plain board at 2.42 … 2.76 m takes the name."""
    w = k.w
    zb = 0.0
    ow = w / 2 - 0.50                      # half of the opening
    paint = k.accent(CREAM, '#d8d2bd')
    tone = 1.0 if lit else 0.93
    br = WHITE if lit else grey(0.55)
    y0, y1 = 0.55, 1.50
    T = 0.028
    with k.frame(at=(0, k.y0, zb)):
        # backing boards
        ex = w / 2 - 0.03
        for x0_, x1_, ya, yb in ((-ex, ex, 0.0, y0), (-ex, -ow, y0, y1), (ow, ex, y0, y1), (-ex, ex, y1, 2.42)):
            k.add('paint', _sheet(x0_, x1_, ya, yb), at=(0, 0, 0.010), color=paint.shade(tone), uv='box', cull=False)
        for sx in (-1, 1):
            k.add('paint', box(0.004, 2.42, 0.010).drop('nz'), at=(sx * (ex - 0.002), 1.21, 0.005), color=paint.shade(tone), uv='box')
        # plinth and pilasters
        px = ow + 0.27
        k.add('marble', box(w, 0.17, T + 0.002, 0.003, 1).drop('nz ny'), at=(0, 0.085, T / 2 + 0.001), color='#4a5d52', grain='x')
        for sx in (-1, 1):
            k.add('paint', _fluted(0.235, T - 0.004, 1.99, 5), at=(sx * px, 0.27, 0), color=paint.shade(tone * 1.0), uv='box')
            k.add('paint', box(0.285, 0.10, T, 0.004, 1).drop('nz'), at=(sx * px, 0.22, T / 2), color=paint.shade(tone), uv='box')
            k.add('paint', box(0.265, 0.022, T, 0.006, 2).drop('nz'), at=(sx * px, 0.279, T / 2), color=paint.shade(tone), uv='box')
            # capital: necking, a row of beads, abacus
            k.add('brass', box(0.250, 0.014, T, 0.004, 1).drop('nz'), at=(sx * px, 2.262, T / 2), color=br)
            k.add('paint', box(0.255, 0.085, T, 0.004, 1).drop('nz'), at=(sx * px, 2.312, T / 2), color=paint.shade(tone), uv='box')
            for i in range(7):
                k.add('brass', sphere(0.0115, 10, 6), at=(sx * px + (i - 3) * 0.033, 2.312, T - 0.003), color=br)
            k.add('paint', box(0.290, 0.050, T + 0.001, 0.005, 1).drop('nz'), at=(sx * px, 2.380, T / 2), color=paint.shade(tone), uv='box')
        # apron: three raised panels below the sill
        n = 3 if ow > 0.9 else 2
        pw = (2 * ow + 0.08) / n
        for i in range(n):
            x = -ow - 0.04 + pw * (i + 0.5)
            k.add('paint', prism(rrect(pw - 0.05, 0.24, 0.002, 1), 0.016, 0.006, 1, holes=[rrect(pw - 0.12, 0.17, 0.002, 1)]).drop('nz'), at=(x, 0.335, 0.016), color=paint.shade(tone), uv='box')
            k.add('gloss', box(pw - 0.15, 0.14, 0.010, 0.006, 1).drop('nz'), at=(x, 0.335, 0.014), color=GREEN if lit else '#4a5b51')
        # sill: green marble, worn brass edge
        k.add('marble', box(2 * ow + 0.24, 0.042, T, 0.004, 2).drop('nz'), at=(0, y0 - 0.0215, T / 2), color='#5d7566', grain='x')
        k.add('brass', box(2 * ow + 0.25, 0.012, T + 0.002, 0.003, 1).drop('nz'), at=(0, y0 - 0.050, T / 2), color=br)
        # brass frame of the opening
        fr = 0.075
        k.add('brass', prism([(-ow - fr, y0), (ow + fr, y0), (ow + fr, y1 + fr), (-ow - fr, y1 + fr)], 0.024, 0.005, 2, holes=[[(-ow + 0.002, y0 + 0.001), (ow - 0.002, y0 + 0.001), (ow - 0.002, y1), (-ow + 0.002, y1)]]).drop('nz'),
              at=(0, 0, 0.016), color=br, uv='box')
        # marble lining of the hole itself, through the thickness of the wall
        for sx in (-1, 1):
            k.add('marble', box(0.017, y1 - y0, 0.199, 0.002, 1), at=(sx * (ow - 0.0085), (y0 + y1) / 2, -0.0985), color='#7d9685', grain='y')
        k.add('marble', box(2 * ow, 0.017, 0.199, 0.002, 1), at=(0, y1 - 0.0085, -0.0985), color='#7d9685', grain='x')
        for sx in (-1, 1):
            for y in (y0 + 0.06, (y0 + y1) / 2, y1 - 0.06):
                with k.frame(at=(sx * (ow + fr / 2), y, 0.0282)):
                    hw.screw(k, 0.0075, 'flat', '#a08b5e' if lit else '#6e6452')
        # fanlight over it: opal glass behind a sunburst
        cy = y1 + fr + 0.03
        rx, ry = ow + 0.03, 0.62
        half = lambda q, m=28: [(rx * q * math.cos(a), cy + ry * q * math.sin(a)) for a in np.linspace(0, math.pi, m)]
        k.add('brass', prism(half(1.0) + half(0.93)[::-1], 0.022, 0.004, 1).drop('nz'), at=(0, 0, 0.017), color=br, uv='box')
        k.add('brass', box(2 * rx + 0.012, 0.044, 0.028, 0.004, 1).drop('nz'), at=(0, cy + 0.006, 0.015), color=br)
        glass = [(x, y) for x, y in half(0.95)]
        gg = Geo(np.array([(x, y, 0.0) for x, y in glass] + [(0, cy, 0.0)]), [[len(glass), i, i + 1] for i in range(len(glass) - 1)], sharp=30)
        if lit:
            k.add('glow', gg, at=(0, 0, 0.0125), color=(1.45, 0.90, 0.36), cull=False,
                  vcol=lambda p, nn: 0.55 + 0.75 * np.exp(-((p[:, 0] / (rx * 0.8)) ** 2 + ((p[:, 1] - k.y0 - cy) / 0.45) ** 2)))
        else:
            k.add('gloss', gg, at=(0, 0, 0.0125), color='#3b453d', cull=False, uv='box')
        nr = 11 if ow > 0.9 else 9
        for i in range(1, nr):
            a = math.pi * i / nr
            p0 = np.array([rx * 0.26 * math.cos(a), cy + ry * 0.26 * math.sin(a), 0.018])
            p1 = np.array([rx * 0.95 * math.cos(a), cy + ry * 0.95 * math.sin(a), 0.018])
            k.add('brass', bar(p0, p1, 0.014, 0.012, 0.003, up=(0, 0, 1), seg=1), color=br)
        k.add('brass', prism(half(0.62) + half(0.585)[::-1], 0.013, 0.003, 1).drop('nz'), at=(0, 0, 0.019), color=br, uv='box')
        k.add('brass', prism(half(0.29) + [(-rx * 0.29, cy)], 0.018, 0.004, 1).drop('nz'), at=(0, 0, 0.019), color=br, uv='box')
        # spandrels: a small rosette in each corner
        for sx in (-1, 1):
            with k.frame(at=(sx * (rx - 0.055), 2.25, 0.010)):
                k.add('brass', _ring(0.052, 0.012, 0.012, 24, 0.003), at=(0, 0, 0.006), color=br, uv='keep')
                for j in range(8):
                    a = j * 45 * DEG
                    k.add('brass', sphere(0.013, 10, 6).scale(1.5, 0.75, 0.6).rot(z=j * 45), at=(math.cos(a) * 0.024, math.sin(a) * 0.024, 0.005), color=br)
        # frieze, dentils, cornice
        k.add('paint', _run_x([(0, 2.40), (0.030, 2.40), (0.036, 2.410), (0.036, 2.425), (0.030, 2.435), (0.030, 2.745), (0.036, 2.755), (0.036, 2.77), (0, 2.77)], w), color=paint.shade(tone), uv='box')
        nd = int(w / 0.066)
        for i in range(nd):
            k.add('paint', box(0.036, 0.040, 0.040, 0.002, 1).drop('nz py'), at=(-w / 2 + 0.033 + i * (w - 0.066) / (nd - 1), 2.790, 0.045), color=paint.shade(tone), uv='box')
        k.add('paint', _run_x([(0, 2.77), (0.045, 2.77), (0.045, 2.81), (0.070, 2.81), (0.074, 2.825), (0.090, 2.840), (0.108, 2.848), (0.112, 2.862), (0.112, 2.884), (0.104, 2.890), (0, 2.890)], w + 0.0), color=paint.shade(tone), uv='box')
        k.add('brass', _run_x([(0.100, 2.8905), (0.112, 2.8905), (0.112, 2.8985), (0.100, 2.8985)], w), color=br)
        # low segmental pediment with the eye
        H = k.h - 2.905
        c = w / 2 - 0.10
        R = (c * c + H * H) / (2 * H)
        t0 = math.asin(c / R)
        top = [(R * math.sin(t), 2.892 + R * math.cos(t) - (R - H)) for t in np.linspace(t0, -t0, 30)]
        inn = [(x * 0.94, 2.892 + (y - 2.892) - 0.052) for x, y in top if (y - 2.892) > 0.056]
        k.add('paint', prism(top, 0.050, sharp=30).drop('nz'), at=(0, 0, 0.025), color=paint.shade(tone * 0.92), uv='box')
        rail = [(x, y, 0.0) for x, y in top]
        k.add('paint', _oriented(sweep([(0, -0.052), (0.066, -0.052), (0.074, -0.040), (0.088, -0.030), (0.098, -0.012), (0.098, 0.0), (0, 0.0)], rail, up=(0, 1, 0), sharp=30)), color=paint.shade(tone), uv='box')
        with k.frame(at=(0, 2.892 + H * 0.46, 0.0505)):
            _eye(k, min(0.40, H * 1.55), lit)
        if not lit:  # a strip of tape across the frame
            k.add('paint', box(0.62, 0.048, 0.0015), at=(-ow * 0.1, y1 + fr / 2, 0.0300), rot=(0, 0, -3.5), color='#e3b23c')
            text(k, 'BACK IN 5 YEARS', 0.026, at=(-ow * 0.1, y1 + fr / 2, 0.0308), rot=(0, 0, -3.5), color=INK, weight=0.2, fit=0.54)
    k.gap = 0.12


@landmark(1051, budget=18000)
def service_window(k: Kit) -> None:
    _window(k, k.w > 2.8)


# ═════════════════════════════ 1053 take a number ═════════════════════════════

@landmark(1053, budget=7000)
def ticket_machine(k: Kit) -> None:
    """Enamelled ticket dispenser on a cast-iron post. A ticket hangs out."""
    w, h, d = k.w, k.h, k.d
    red = k.accent('#b8402c', '#2f5a45')
    with k.frame(at=(0, k.y0, 0)):
        r = min(w, d) / 2
        k.add('paint', lathe([(0, 0), (r, 0), (r, 0.018), (r * 0.94, 0.030), (r * 0.62, 0.042), (r * 0.42, 0.075), (0.030, 0.13), (0.026, 0.16)], 32), color=GREEN_DARK, uv='box')
        k.add('paint', lathe([(0.026, 0.15), (0.034, 0.165), (0.034, 0.185), (0.022, 0.20), (0.0195, h - 0.42), (0.030, h - 0.40), (0.030, h - 0.375), (0.020, h - 0.36)], 24), color=GREEN_DARK, uv='box')
        for i in range(4):
            a = (45 + 90 * i) * DEG
            with k.frame(at=(math.sin(a) * r * 0.8, 0.0345, math.cos(a) * r * 0.8), rot=(-90, 0, 0)):
                hw.screw(k, 0.007, 'hex', '#8b8f86')
        # snail-shaped body: round top, narrow chin
        H = 0.385
        y = h - H
        W = min(w, 0.27)
        out = [(-W * 0.34, 0.0), (W * 0.34, 0.0), (W * 0.5, 0.09)] + [(W / 2 * math.cos(a), H - W / 2 + W / 2 * math.sin(a)) for a in np.linspace(0, math.pi, 17)] + [(-W * 0.5, 0.09)]
        D = min(d, 0.20)
        k.add('gloss', prism(out, D, 0.014, 3), at=(0, y, 0), color=red, uv='box')
        zf = D / 2
        k.add('chrome', _ring(W * 0.385, 0.012, 0.008, 40, 0.003), at=(0, y + H - W / 2, zf + 0.002), color=WHITE, uv='keep')
        k.add('gloss', disc(W * 0.37, 32, axis='z'), at=(0, y + H - W / 2, zf + 0.0012), color=CREAM, cull=False, uv='box')
        text(k, 'TAKE A', 0.021, at=(0, y + H - W / 2 + 0.044, zf + 0.0018), color=INK, weight=0.18)
        text(k, 'NUMBER', 0.033, at=(0, y + H - W / 2 + 0.006, zf + 0.0018), color='#a5301f', weight=0.2, fit=W * 0.62)
        text(k, 'ANY NUMBER', 0.013, at=(0, y + H - W / 2 - 0.034, zf + 0.0018), color=INK, weight=0.17)
        # mouth and the ticket
        k.add('metal', prism(rrect(0.115, 0.030, 0.006, 2), 0.010, 0.002, 1, holes=[rrect(0.088, 0.010, 0.002, 1)]), at=(0, y + 0.085, zf + 0.003), color='#b7bcc0')
        k.add('rubber', plane(0.088, 0.011), at=(0, y + 0.085, zf + 0.0012), color='#0b0b0b', cull=False, uv='box')
        pts = [[(x, y + 0.085 + yy, zf + zz) for x in (-0.040, 0.0, 0.040)] for yy, zz in ((-0.150, 0.030), (-0.115, 0.036), (-0.080, 0.036), (-0.045, 0.030), (-0.015, 0.018), (0.0, 0.004))]
        k.add('paper', sheet(pts, 80, soft=True), color='#f4ead0', cull=False, uv='box')
        with k.frame(at=(0, y - 0.012, zf + 0.0372), rot=(-1.0, 0, 0)):
            text(k, 'NO.', 0.010, at=(-0.024, 0.026, 0), color=INK, weight=0.17)
            text(k, '4812', 0.026, at=(0, 0.0, 0.0008), color='#a5301f', weight=0.2, fit=0.066)
        for sx in (-1, 1):
            with k.frame(at=(sx * W * 0.32, y + 0.034, zf - 0.002)):
                hw.screw(k, 0.006, 'pan', '#c9ced4')
    k.gap = 0.06


def _newel(k: Kit) -> None:
    """Newel post of the gallery stairs: oak, panelled block, brass ball."""
    w, h = k.w, k.h
    oak = lin('#b98d60')
    a = w - 0.030
    top = h - 0.128
    with k.frame(at=(0, k.y0, 0)):
        k.add('oak', box(w - 0.004, 0.20, w - 0.004, 0.006, 2).drop('ny'), at=(0, 0.10, 0), color=oak.shade(0.92), grain='y')
        k.add('oak', box(w - 0.014, 0.022, w - 0.014, 0.008, 2).drop('ny'), at=(0, 0.209, 0), color=oak.shade(0.98), grain='x')
        n = 4
        L = top - 0.22
        for i in range(n):
            k.add('oak', box(a, L / n, a, 0.0).drop('py ny'), at=(0, 0.22 + L * (i + 0.5) / n, 0), color=oak, grain='y')
        for r in range(4):
            with k.frame(rot=(0, 90 * r, 0)):
                k.add('oak', prism(rrect(a - 0.026, L - 0.10, 0.004, 2), 0.004, 0.003, 1).drop('nz'), at=(0, 0.22 + L / 2, a / 2 + 0.002), color=oak.shade(1.06), grain='y')
        k.add('oak', box(w - 0.010, 0.016, w - 0.010, 0.005, 1), at=(0, top + 0.004, 0), color=oak.shade(0.95), grain='x')
        k.add('oak', box(w - 0.001, 0.026, w - 0.001, 0.007, 2), at=(0, top + 0.024, 0), color=oak.shade(0.98), grain='x')
        k.add('brass', lathe([(0.030, top + 0.036), (0.030, top + 0.041), (0.017, top + 0.047), (0.015, top + 0.056)], 20, sharp=50), color=grey(0.85), uv='keep', cull=False)
        k.add('brass', sphere(0.041, 22, 14), at=(0, top + 0.0862, 0), color=WHITE, cull=False)
    k.gap = 0.06


# ═════════════════════════════ 1056 settle ═════════════════════════════

@landmark(1056, budget=16000)
def settle(k: Kit) -> None:
    """Civic bench: iron ends, oak slats, a plate per seat. Front = +Z; the back is seen first, so it carries the words."""
    w, h, d = k.w, k.h, k.d
    if w < 0.3:
        return _newel(k)
    iron = k.accent(GREEN_DARK, '#22312a')
    v = k.r()
    sh = 0.43
    with k.frame(at=(0, k.y0, 0)):
        z0, z1 = -d / 2, d / 2
        n = max(2, round(w / 0.75)) + 1
        xs = np.linspace(-w / 2 + 0.035, w / 2 - 0.035, n)
        # curve of seat and back, (z, y), front to back
        seat = [(z1 - 0.030, sh - 0.030), (z1 - 0.085, sh - 0.002), (0.02, sh - 0.022), (z0 + 0.19, sh - 0.026)]
        back = [(z0 + 0.135, sh + 0.055), (z0 + 0.105, sh + 0.18), (z0 + 0.075, sh + 0.32), (z0 + 0.048, h - 0.070)]
        for i, x in enumerate(xs):
            # one casting: front leg, seat bearer, back leg, back post
            for path, wd in ((((z1 - 0.045, 0.02), (z1 - 0.085, 0.14), (z1 - 0.070, 0.29), (z1 - 0.115, sh - 0.045)), 0.030), (((z0 + 0.055, 0.02), (z0 + 0.125, 0.16), (z0 + 0.120, 0.30), (z0 + 0.150, sh - 0.04), (z0 + 0.085, sh + 0.16), (z0 + 0.018, h - 0.035)), 0.030),
                             (((z1 - 0.050, sh - 0.050), (0.0, sh - 0.052), (z0 + 0.130, sh - 0.050)), 0.026)):
                p = catmull([(x, y, z) for z, y in path], 6)
                k.add('paint', sweep(rrect(0.016, wd, 0.005, 2), p, up=(1, 0, 0)).rot(0, 0, 0) if False else sweep(rrect(wd, 0.016, 0.005, 2), p, up=(1, 0, 0)), color=iron, uv='box')
            k.add('paint', _ring(0.060, 0.016, 0.012, 24, 0.004).rot(y=90), at=(x, 0.245, 0.005), color=iron, uv='box')
            for a, b in (((x, 0.245, 0.062), (x, 0.262, z1 - 0.080)), ((x, 0.245, -0.055), (x, 0.258, z0 + 0.125)), ((x, 0.305, 0.004), (x, sh - 0.060, 0.004))):
                k.add('paint', rod(a, b, 0.007, 8), color=iron)
            for z in (z1 - 0.045, z0 + 0.055):
                k.add('paint', box(0.050, 0.020, 0.075, 0.006, 1), at=(x, 0.010, z), color=iron, uv='box')
                with k.frame(at=(x + 0.014, 0.020, z + 0.02), rot=(-90, 0, 0)):
                    hw.screw(k, 0.005, 'hex', '#777b74')
            # arm rest: iron scroll, oak pad
            if h > 0.8:
                arm = catmull([(x, sh - 0.01, z1 - 0.080), (x, sh + 0.12, z1 - 0.055), (x, sh + 0.205, z1 - 0.085), (x, sh + 0.215, 0.0), (x, sh + 0.215, z0 + 0.085)], 6)
                k.add('paint', sweep(rrect(0.024, 0.013, 0.004, 1), arm, up=(1, 0, 0)), color=iron, uv='box')
                k.add('oak', box(0.046, 0.022, 0.29, 0.008, 2), at=(x, sh + 0.232, 0.045), grain='z', color='#b58a5c')
        # stretcher
        k.add('paint', rod((xs[0], 0.245, 0.005), (xs[-1], 0.245, 0.005), 0.0085, 10), color=iron)
        # slats
        tone = lambda: lin('#cda678').shade(k.r(0.80, 1.05))
        for (z, y), wd, tilt in zip(seat, (0.062, 0.078, 0.095, 0.080), (18, 3, -1, -4)):
            k.add('oak', _plank(w, 0.022, wd, 0.006, 2), at=(0, y + 0.004, z), rot=(tilt, 0, 0), grain='x', color=tone())
        k.add('oak', _plank(w, 0.022, 0.085, 0.006, 2), at=(0, sh - 0.016, z0 + 0.275), rot=(-3, 0, 0), grain='x', color=tone())
        ang = (-9, -11, -12, -12)
        for (z, y), wd, a in zip(back, (0.075, 0.098, 0.098, 0.128), ang):
            k.add('oak', _plank(w, wd, 0.021, 0.006, 2), at=(0, y, z), rot=(a, 0, 0), grain='x', color=tone())
        # bolts through the slats into each casting
        for x in xs:
            for (z, y), a in zip(back, ang):
                with k.frame(at=(x, y, z), rot=(a, 0, 0)):
                    with k.frame(at=(0, 0, 0.0106)):
                        hw.screw(k, 0.007, 'pan', '#a8925e')
        # words on the back of the top rail, a number per seat on its front
        z, y = back[3]
        with k.frame(at=(0, y, z), rot=(ang[3], 0, 0)):
            with k.frame(at=(0, 0, -0.0106), rot=(0, 180, 0)):
                k.add('brass', prism(rrect(0.74, 0.074, 0.006, 2), 0.003, 0.001, 1).drop('nz'), at=(0, 0, 0.0015), color=WHITE, uv='box')
                text(k, 'DONATED BY PEOPLE WHO ARE STILL WAITING', 0.019, at=(0, 0.010, 0.0032), color=INK, weight=0.16, fit=0.66)
                text(k, 'PLEASE REMAIN IN VIEW', 0.011, at=(0, -0.019, 0.0032), color=INK, weight=0.16)
                for sx in (-1, 1):
                    with k.frame(at=(sx * 0.352, 0, 0.003)):
                        hw.screw(k, 0.0045, 'flat', '#8f7b50')
            base = 1 if k.v % 2 == 1 else 4
            for i in range(n - 1):
                x = (xs[i] + xs[i + 1]) / 2
                with k.frame(at=(x, 0, 0.0106)):
                    k.add('gloss', prism(ellipse(0.082, 0.056, 28), 0.004, 0.0015, 1).drop('nz'), at=(0, 0, 0.002), color=CREAM, uv='box')
                    text(k, str(4812 + i + (0 if k.w > 2.39 else 3)), 0.022, at=(0, 0, 0.0042), color=INK, weight=0.18, fit=0.062)
    k.gap = 0.05


# ═════════════════════════════ 1054 deposit boxes ═════════════════════════════

@landmark(1054, budget=25000)
def deposit_boxes(k: Kit) -> None:
    """Wall of steel deposit boxes, 3 cm deep, numbered. 404 is not there."""
    w, h, d = k.w, k.h, k.d
    if d > 0.3:
        return _stack_bay(k)
    zb = -d / 2
    with k.frame(at=(0, k.y0, zb)):
        k.add('metal', box(w, h, 0.006).drop('nz'), at=(0, h / 2, 0.003), color='#3a4148', grain='x')
        cols = max(3, round(w / 0.33))
        cw = w / cols
        # three sizes of doors: large at the bottom, small at eye level
        rows, y = [], 0.10
        k.add('metal', box(w, 0.095, 0.024, 0.002, 1).drop('nz ny'), at=(0, 0.0475, 0.012), color='#59626b', grain='x')
        for hh, n in ((0.40, 1), (0.27, 2), (0.165, 7), (0.27, 1)):
            for _ in range(n):
                if y + hh <= h - 0.06:
                    rows.append((y, hh))
                    y += hh
        while y + 0.20 <= h - 0.06:
            rows.append((y, 0.20))
            y += 0.20
        k.add('metal', box(w, h - y - 0.004, 0.022, 0.002, 1).drop('nz'), at=(0, (h + y) / 2, 0.011), color='#59626b', grain='x')
        gone = (min(cols - 2, cols * 2 // 3), 6)
        num = 404 - gone[1] * cols - gone[0]   # the gap falls on 404
        for r, (yy, hh) in enumerate(reversed(rows)):
            for c in range(cols):
                x = -w / 2 + cw * (c + 0.5)
                cy = yy + hh / 2
                if (c, r) == gone:
                    k.add('metal', prism(rrect(cw - 0.006, hh - 0.006, 0.002, 1), 0.016, holes=[rrect(cw - 0.050, hh - 0.050, 0.002, 1)]).drop('nz'), at=(x, cy, 0.014), color='#8b949c', grain='x', uv='box')
                    k.add('paint', plane(cw - 0.045, hh - 0.045), at=(x, cy, 0.0066), color='#050607', cull=False, uv='box')
                    k.add('gloss', plane(0.074, 0.0225), at=(x, cy + hh / 2 - 0.0145, 0.0223), color='#efe6cd', cull=False, uv='box', crevice=0)
                    text(k, '404', 0.0175, at=(x, cy + hh / 2 - 0.0145, 0.0226), color='#a5301f', weight=0.19)
                    num += 1
                    continue
                s = k.r(0.90, 1.08)
                tone = lin('#eaf0f4').shade(s)
                k.add('metal', box(cw - 0.006, hh - 0.006, 0.018, 0.0022, 1).drop('nz'), at=(x, cy, 0.014), color=tone, grain='x')
                zf = 0.0232
                # number plate, two locks, hinge
                k.add('gloss', plane(0.084, 0.034), at=(x, cy + min(hh / 2 - 0.036, 0.045), zf + 0.0004), color='#efe6cd', cull=False, uv='box', crevice=0)
                text(k, str(num), 0.0225, at=(x, cy + min(hh / 2 - 0.036, 0.045), zf + 0.0006), color=INK, weight=0.18, seg=1)
                for sx in (-1, 1):
                    k.add('metal', disc(0.0125, 8, axis='z'), at=(x + sx * 0.026, cy - min(0.022, hh * 0.13), zf + 0.0030), color='#e8edf1', cull=False, uv='box')
                    k.add('paint', plane(0.0030, 0.0105), at=(x + sx * 0.026, cy - min(0.022, hh * 0.13), zf + 0.0047), color='#0c0e10', cull=False, crevice=0, uv='box')
                k.add('metal', box(0.007, hh * 0.62, 0.005).drop('nz'), at=(x - cw / 2 + 0.0085, cy, zf + 0.0015), color='#79828a', grain='y')
                num += 1
        # a sticky note where it was
        x = -w / 2 + cw * (gone[0] + 0.5)
        yy, hh = list(reversed(rows))[gone[1]]
        k.add('paper', plane(0.075, 0.075), at=(x + cw * 0.86, yy + hh / 2 - 0.010, 0.0296), rot=(0, 0, 4), color='#f0c93d', cull=False, crevice=0)
        for i, s in enumerate(('BOX NOT', 'FOUND', '- FACILITIES')):
            text(k, s, 0.0125 if i < 2 else 0.007, at=(x + cw * 0.86 - 0.001 * i, yy + hh / 2 + 0.010 - i * 0.019, 0.0300), rot=(0, 0, 4), color='#2b2a26', weight=0.16, fit=0.062)
    k.gap = 0.03


# ═════════════════════════════ 1054 the stacks ═════════════════════════════

BUFF, REED, BLACK, OXBLOOD, STRAW = '#b9a478', '#7b8b73', '#34373a', '#7a312c', '#ddd0ad'
SHELF_TAGS = ('A - C', 'D - F', 'G - K', 'L - M', 'N - Q', 'R - S', 'T - V', 'W - Z', 'MISC', 'DITTO', 'SEE II', 'SEE III', 'LOST', 'FOUND', '1951', '1964', '1977', 'VOID', 'COPY', 'ASK')


def _ledgers(k: Kit, x0: float, x1: float, y: float, z: float, hmax: float) -> None:
    """Row of bound registers from x0 to x1, spines at z (facing +Z), 24 cm deep. One leans at the end."""
    x = x0
    tone = k.choice((OXBLOOD, BLACK, '#2f4a3c', OXBLOOD, '#5b4a33'))
    run = k.ri(3, 7)
    while True:
        t = k.r(0.044, 0.072)
        if x + t > x1:
            break
        if run <= 0:
            tone, run = k.choice((OXBLOOD, BLACK, '#2f4a3c', BUFF, '#5b4a33', OXBLOOD)), k.ri(3, 7)
        run -= 1
        h = hmax * k.r(0.86, 0.97)
        c = lin(tone).shade(k.r(0.88, 1.10))
        push = k.r(0.0, 0.014)
        cx = x + t / 2
        # rounded spine and two boards' edges in one strip, top edge of paper
        s = [(-t / 2, -0.022), (-t / 2, 0.0), (-t * 0.30, 0.0085), (0, 0.0115), (t * 0.30, 0.0085), (t / 2, 0.0), (t / 2, -0.022)]
        ys = (0.0, h * 0.5, h)
        k.add('leather', sheet([[(px, yy, pz) for px, pz in s] for yy in ys], sharp=50, soft=False), at=(cx, y, z - 0.012 - push), color=c, cull=False, uv='box', crevice=0.6)
        top = [(px, 0.0, pz) for px, pz in s[1:6]] + [(t / 2, 0.0, -0.236), (-t / 2, 0.0, -0.236)]
        lid = Geo(np.array(top), [list(range(len(top)))], sharp=30)
        k.add('paper', lid if lid.face_normals()[0][:, 1].mean() > 0 else lid.flip(), at=(cx, y + h, z - 0.012 - push), color=lin('#b9ab8a').shade(k.r(0.8, 1.0)), cull=False, crevice=0, uv='box')
        for f, hh in ((0.80, 0.0045), (0.70, 0.0045), (0.16, 0.0045)):
            k.add('brass', sheet([[(px * 1.01, yy, pz + 0.0007) for px, pz in s[1:6]] for yy in (h * f, h * f + hh)], sharp=50), at=(cx, y, z - 0.012 - push), color='#d8c08a', cull=False, uv='box', crevice=0)
        if k.r() < 0.45:
            k.add('paper', plane(t * 0.62, 0.052), at=(cx, y + h * 0.42, z + 0.0008 - push), color=STRAW, cull=False, crevice=0)
        x += t + 0.0015


def _cases(k: Kit, x0: float, x1: float, y: float, z: float, hmax: float) -> None:
    """Upright document cases, label and pull ring to the front."""
    n = max(2, round((x1 - x0) / 0.118))
    w = (x1 - x0) / n
    tone = k.choice((REED, BUFF, REED, BLACK))
    gone = k.ri(0, n * 2)
    for i in range(n):
        if i == gone:
            tone = k.choice((REED, BUFF))
            continue
        h = min(hmax, 0.36)
        push = k.r(0.0, 0.012) + (-0.018 if k.r() < 0.08 else 0)
        c = lin(tone).shade(k.r(0.90, 1.08))
        cx = x0 + w * (i + 0.5)
        k.add('paper', box(w - 0.004, h, 0.245, 0.003, 1).drop('ny'), at=(cx, y + h / 2, z - 0.1225 - push), color=c, grain='y')
        zf = z - push
        k.add('paper', plane(w * 0.62, 0.080), at=(cx, y + h * 0.70, zf + 0.0006), color=STRAW, cull=False, crevice=0)
        for q in (0.62, 0.70, 0.78):
            k.add('paint', plane(w * 0.44 * k.r(0.6, 1.0), 0.0042), at=(cx, y + h * q, zf + 0.0011), color=INK, cull=False, crevice=0, uv='box')
        k.add('brass', disc(0.0150, 12, axis='z'), at=(cx, y + h * 0.28, zf + 0.0007), color=WHITE, cull=False, uv='box', crevice=0)
        k.add('paint', disc(0.0098, 10, axis='z'), at=(cx, y + h * 0.28, zf + 0.0013), color='#14110d', cull=False, uv='box', crevice=0)


def _carton(k: Kit, w: float, h: float, d: float, x: float, y: float, col: str, lid=None) -> None:
    """Lidded records box across the whole shelf: a label and a hand hole on both ends."""
    c = lin(col).shade(k.r(0.92, 1.06))
    lh = 0.055
    with k.frame(at=(x, y, k.r(-0.008, 0.008)), rot=(0, k.r(-1.2, 1.2), 0)):
        k.add('paper', box(w - 0.010, h - 0.006, d - 0.010).drop('ny py'), at=(0, h / 2 - 0.003, 0), color=c, grain='x')
        k.add('paper', box(w, lh, d, 0.003, 1).drop('ny'), at=(0, h - lh / 2, 0), color=lin(lid).shade(1.0) if lid else c.shade(1.08), grain='x')
        for s in (0, 180):
            with k.frame(rot=(0, s, 0)):
                zf = d / 2 - 0.005
                k.add('paint', plane(0.082, 0.024), at=(0, h - lh - 0.030, zf + 0.0008), color='#15120e', uv='box', cull=False, crevice=0)
                k.add('paper', plane(0.135, 0.062), at=(0, h * 0.34, zf + 0.0008), color=STRAW, cull=False, crevice=0)
                k.add('paint', plane(0.135, 0.010), at=(0, h * 0.34 + 0.022, zf + 0.0013), color='#a5301f', cull=False, uv='box', crevice=0)
                text(k, k.choice(SHELF_TAGS), 0.024, at=(0, h * 0.34 - 0.008, zf + 0.0012), color=INK, weight=0.17, fit=0.11, seg=1)


def _bundles(k: Kit, x0: float, x1: float, y: float, z: float, hmax: float) -> None:
    """Piles of paper tied with red tape."""
    n = max(1, round((x1 - x0) / 0.25))
    w = (x1 - x0) / n
    for i in range(n):
        yy = y
        for _ in range(k.ri(1, 3)):
            h = k.r(0.07, 0.13)
            if yy + h > y + hmax:
                break
            with k.frame(at=(x0 + w * (i + 0.5) + k.r(-0.008, 0.008), yy, z - 0.125 + k.r(-0.01, 0.0)), rot=(0, k.r(-5, 5), 0)):
                pw, pd = 0.215, 0.225
                col = lin(k.choice((STRAW, '#ddd3ba', '#cdbd96')))
                k.add('paper', box(pw, h, pd, 0.004, 1).drop('ny'), at=(0, h / 2, 0), color=col.shade(k.r(0.9, 1.0)), grain='x')
                o = 0.0012
                k.add('fabric', sheet([[(sx, yy_, zz) for sx in (-0.006, 0.006)] for yy_, zz in ((0.001, pd / 2 + o), (h + o, pd / 2 + o), (h + o, -pd / 2 - o), (0.001, -pd / 2 - o))], sharp=30), color='#a5301f', cull=False, uv='box', crevice=0)
                k.add('fabric', plane(pw + 0.002, 0.012, axis='y'), at=(0, h + o + 0.0006, 0), color='#a5301f', cull=False, uv='box', crevice=0)
                k.add('fabric', box(0.034, 0.008, 0.022, 0.003, 1).drop('ny'), at=(0, h + 0.005, 0), rot=(0, 24, 0), color='#8a2718', uv='box')
            yy += h + 0.002


def _stack_bay(k: Kit) -> None:
    """One bay of iron library stacks, open on both sides: sheet uprights, folded shelves with card holders, and seventy years
    of paper in buff, reed green, oxblood and black. Somebody has used an orange lid."""
    w, d = k.w, k.d
    H = 2.38
    p = int(round((k.h - 2.40) * 100)) % 6
    iron = k.accent('#3f5d4c', '#3f5d4c')
    with k.frame(at=(0, k.y0, 0)):
        # uprights: a sheet between two folded posts at each side
        for sx in (-1, 1):
            end = p < 3 and sx < 0           # the name plate stands in front of this side
            x = sx * (w / 2 - 0.006)
            for s in (1,) if end else (-1, 1):
                k.add('paint', plane(d - 0.03, H - 0.06, 3, 7).rot(y=90 * s), at=(x + s * 0.005, H / 2 + 0.02, 0), color=iron.shade(0.86), uv='box', cull=False)
            for sz in (-1, 1):
                for j in range(3):
                    k.add('paint', box(0.030, H / 3, 0.026, 0.0).drop('py ny'), at=(sx * (w / 2 - (0.0290 if end else 0.0152)), H * (j + 0.5) / 3, sz * (d / 2 - 0.014)), color=iron, uv='box')
        levels = (0.10, 0.655, 1.21, 1.765)
        for y in levels + (H - 0.012,):
            top = y > 2
            k.add('paint', box(w - 0.034, 0.030, d - 0.008, 0.003, 1), at=(0, y - 0.015 if not top else y - 0.004, 0), color=iron.shade(1.0 if not top else 1.08), uv='box')
        k.add('paint', box(w - 0.034, 0.066, d - 0.050).drop('py ny'), at=(0, 0.036, 0), color=iron.shade(0.55), uv='box')
        # what stands on them: (kind per shelf from the bottom), both faces differ
        plans = ('cbcl', 'bccu', 'lcbc', 'cclb', 'ubcl', 'clbc')[p]
        for lv, (y, what) in enumerate(zip(levels, plans)):
            room = (levels[lv + 1] if lv < 3 else H) - y - 0.05
            a, b = -w / 2 + 0.040, w / 2 - 0.040
            if what == 'c':
                n = 3
                cw = (b - a) / n
                skip = k.ri(0, 5)
                for i in range(n):
                    if i == skip:
                        _bundles(k, a + cw * i + 0.02, a + cw * (i + 1) - 0.02, y, d / 2 - 0.02, room * 0.7)
                        continue
                    odd = p == 4 and lv == 2 and i == 1
                    h = 0.27
                    _carton(k, cw - 0.012, h, d - 0.05, a + cw * (i + 0.5), y, k.choice((BUFF, REED, BUFF, BLACK, REED)), '#c9622f' if odd else None)
                    if k.r() < 0.45:
                        _carton(k, cw - 0.016, room - h - 0.03 if room - h > 0.22 else 0.20, d - 0.06, a + cw * (i + 0.5), y + h + 0.001, k.choice((BUFF, REED, OXBLOOD, BLACK)))
            else:
                for s in (0, 180):
                    with k.frame(rot=(0, s, 0)):
                        zf = d / 2 - 0.022
                        end = b - k.r(0.0, 0.16)
                        kind = what if s == 0 else {'b': 'l', 'l': 'b', 'u': 'b'}[what]
                        if kind == 'l':
                            _ledgers(k, a, end, y, zf, min(room, 0.42))
                        elif kind == 'b':
                            _cases(k, a, b, y, zf, min(room, 0.38))
                        else:
                            _bundles(k, a, b, y, zf, room)
            # card holders on the lip
            for s in (0, 180):
                with k.frame(rot=(0, s, 0)):
                    x = k.r(-0.03, 0.03)
                    k.add('brass', prism(rrect(0.086, 0.030, 0.002, 1), 0.0022, holes=[rrect(0.076, 0.021, 0.001, 1)]).drop('nz'), at=(x, y - 0.015, d / 2 - 0.0035), color=grey(0.9), uv='box')
                    k.add('paper', plane(0.077, 0.022), at=(x, y - 0.015, d / 2 - 0.0036), color='#efe6cf', cull=False, crevice=0)
                    text(k, SHELF_TAGS[(p * 7 + lv * 3 + (5 if s else 0)) % len(SHELF_TAGS)], 0.013, at=(x, y - 0.015, d / 2 - 0.0032), color=INK, weight=0.18, fit=0.062, seg=1)
        if p < 3:
            # end of the row: framed sheet with the number of the stack and its state
            with k.frame(at=(-w / 2 + 0.0116, 0, 0), rot=(0, -90, 0)):
                W = d - 0.004
                k.add('paint', plane(W, H - 0.01, 4, 10), at=(0, H / 2, 0.0065), color=iron, uv='box', cull=False)
                for x_, y_, ww, hh in ((0, 0.07, W, 0.13), (0, H - 0.035, W, 0.05), (0, 1.18, W - 0.09, 0.045), (-W / 2 + 0.0225, H / 2, 0.045, H - 0.01), (W / 2 - 0.0225, H / 2, 0.045, H - 0.01)):
                    k.add('paint', box(ww, hh, 0.0045, 0.0018, 1).drop('nz'), at=(x_, y_, 0.0088), color=iron.shade(1.12), uv='box')
                # number and name are a painted sign of the level, so that they can be translated
                for y_ in (2.05, 1.53):
                    k.add('paint', plane(W - 0.15, 0.006), at=(0, y_, 0.0076), color='#dcb96e', cull=False, uv='box', crevice=0)
                # card frame
                k.add('brass', prism(rrect(0.150, 0.100, 0.003, 2), 0.003, 0.001, 1, holes=[rrect(0.132, 0.082, 0.001, 1)]).drop('nz'), at=(0, 1.40, 0.0085), color=WHITE, uv='box')
                k.add('paper', plane(0.134, 0.084), at=(0, 1.40, 0.0075), color='#efe6cf', cull=False, crevice=0)
                for i, line in enumerate((('A - H', 'ASK FOR I - R'), ('ALL', 'SEE ALSO: III'), ('SINCE 1951', 'ANY DAY NOW'))[p]):
                    text(k, line, (0.022, 0.0115)[i], at=(0, 1.412 - i * 0.030, 0.0078), color=INK, weight=0.17, fit=0.112, seg=1)
    k.gap = 0.08


# ═════════════════════════════ 1055 card wall ═════════════════════════════

@landmark(1055, budget=20000)
def card_wall(k: Kit) -> None:
    """Card index from floor to ceiling, 3 cm deep: oak fronts, brass label frames. The left half (wider than 1.45 m) goes from
    A to M, the right half from N to Z. One label is upside down."""
    w, h, d = k.w, k.h, k.d
    zb = -d / 2
    words = ('ACTION', 'AGENDA', 'ALIGN', 'BACKLOG', 'BLOCKER', 'BUDGET', 'CIRCLE', 'COPY', 'DEADLINE', 'DELAY', 'DRAFT', 'EPIC', 'ESCALATE', 'FEEDBACK', 'FINAL', 'FINAL 2', 'FINAL 3', 'FORM A', 'FORM B', 'GOALS', 'HOLD', 'IDEA',
             'KPI', 'LAUNCH', 'LATER', 'LOST', 'MEETING', 'MEMO', 'MINUTES', 'MISC', 'NO', 'OKR', 'PENDING', 'PIVOT', 'PLAN B', 'QUEUE', 'RISK', 'ROADMAP', 'SCOPE', 'SPRINT', 'STATUS', 'SYNC', 'TPS', 'TBD', 'URGENT', 'VISION', 'WAIT', 'WHY', 'YES', 'ZOOM')
    left = w > 1.45
    words = words[:29] if left else words[29:]
    with k.frame(at=(0, k.y0, zb)):
        k.add('walnut', box(w, h, 0.006).drop('nz'), at=(0, h / 2, 0.003), color='#8a7362', grain='y')
        cw0, ch0, st = 0.205, 0.150, 0.016
        base, cap = 0.16, 0.10
        cols = max(2, round((w - st) / (cw0 + st)))
        rows = max(2, round((h - base - cap) / (ch0 + st)))
        cw = (w - st * (cols + 1)) / cols
        ch = (h - base - cap - st * (rows + 1)) / rows
        k.add('oak', box(w, base, 0.027, 0.003, 1).drop('nz ny'), at=(0, base / 2, 0.0135), grain='x', color='#a97b4c')
        k.add('oak', box(w, cap, 0.027, 0.003, 1).drop('nz py'), at=(0, h - cap / 2, 0.0135), grain='x', color='#a97b4c')
        for c in range(cols + 1):
            k.add('oak', box(st, h - base - cap, 0.020, 0.0015, 1).drop('nz ny py'), at=(-w / 2 + st / 2 + c * (cw + st), base + (h - base - cap) / 2, 0.014), grain='y', color=lin('#b98b58').shade(k.r(0.92, 1.05)))
        for r in range(rows + 1):
            k.add('oak', box(w - 0.004, st, 0.019, 0.0015, 1).drop('nz'), at=(0, base + st / 2 + r * (ch + st), 0.0138), grain='x', color=lin('#b98b58').shade(k.r(0.92, 1.05)))
        i = 0
        N = rows * cols
        for c in range(cols):
            for r in reversed(range(rows)):
                x = -w / 2 + st + cw / 2 + c * (cw + st)
                y = base + st + ch / 2 + r * (ch + st)
                out = k.r(0.0, 0.0012) + (0.003 if k.r() < 0.1 else 0)
                k.add('oak', box(cw - 0.004, ch - 0.004, 0.016, 0.002, 1).drop('nz'), at=(x, y, 0.012 + out), grain='x', color=lin('#c89a63').shade(k.r(0.84, 1.12)))
                zf = 0.0202 + out
                k.add('brass', prism(rrect(0.094, 0.048), 0.003, holes=[rrect(0.080, 0.033)]).drop('nz'), at=(x, y + 0.018, zf + 0.0015), color=grey(k.r(0.75, 0.98)), uv='box')
                k.add('paper', plane(0.081, 0.034), at=(x, y + 0.018, zf + 0.0005), color='#efe6cf', cull=False, crevice=0)
                word = words[min(len(words) - 1, int((i + 0.5) * len(words) / N))]
                text(k, word, 0.0135, at=(x, y + 0.018, zf + 0.0007), rot=(0, 0, 180 if left and i == N // 2 + 3 else k.r(-1.2, 1.2)), color=INK, weight=0.17, fit=0.068, seg=1)
                k.add('brass', lathe([(0.0080, 0.0), (0.0125, 0.0045), (0, 0.0085)], 8, sharp=50).rot(x=90), at=(x, y - 0.034, zf), color=grey(0.85), uv='box')
                i += 1
    k.gap = 0.03


# ═════════════════════════════ 1057 reading chair ═════════════════════════════

@landmark(1057, budget=6500)
def reading_chair(k: Kit) -> None:
    """Bow-back library chair: turned legs with an H stretcher, saddled seat, seven spindles under a bent bow. Front = +Z."""
    w, h, d = k.w, k.h, k.d
    sh = 0.445
    base = lin('#9c7a56')
    tone = lambda: base.shade(k.r(0.9, 1.08))
    with k.frame(at=(0, k.y0, 0)):
        sw, sd = min(0.44, w - 0.06), min(0.42, d - 0.10)
        zc = d / 2 - sd / 2 - 0.02
        # seat: a D with a hollow for each half of the reader
        out = round_poly([(-sw / 2, sd / 2), (sw / 2, sd / 2), (sw / 2 - 0.02, -sd / 2), (-sw / 2 + 0.02, -sd / 2)], (0.05, 0.05, 0.13, 0.13), 6)
        rings = []
        for q, y in ((0.86, -0.034), (0.97, -0.022), (1.0, -0.010), (0.995, -0.003), (0.97, 0.0), (0.90, -0.002)):
            rings.append([(x * q, y, -z * q) for x, z in out])
        k.add('oak', _oriented(loft(rings, caps=True, sharp=50)), at=(0, sh, zc), color=tone(), grain='x', uv='box')
        for sx in (-1, 1):
            k.add('oak', sphere(0.105, 18, 10).scale(1.0, 0.10, 1.25), at=(sx * 0.085, sh - 0.0035, zc - 0.02), color=base.shade(0.86), grain='x', uv='box')
        # legs
        ends = {}
        for sx in (-1, 1):
            for sz in (-1, 1):
                top = np.array([sx * sw * 0.34, sh - 0.026, zc + sz * sd * 0.33])
                foot = np.array([sx * (sw * 0.47), 0.0, zc + sz * sd * 0.50 + (0.0 if sz > 0 else -0.045)])
                L = float(np.linalg.norm(top - foot))
                prof = [(0.0125, 0), (0.0145, 0.02 * L), (0.0165, 0.24 * L), (0.0225, 0.42 * L), (0.0190, 0.50 * L), (0.0215, 0.535 * L), (0.0150, 0.565 * L), (0.0205, 0.60 * L), (0.0215, 0.72 * L), (0.0150, 0.93 * L), (0.0140, L)]
                k.add('oak', lathe(prof, 14, sharp=50, grain='axis').align(top - foot, foot), color=tone(), uv='keep')
                ends[(sx, sz)] = foot + (top - foot) * 0.40
        for sx in (-1, 1):
            a, b = ends[(sx, -1)], ends[(sx, 1)]
            k.add('oak', _spindle(a, b, 0.0085, 0.0150), color=tone(), uv='keep')
        k.add('oak', _spindle((ends[(-1, -1)] + ends[(-1, 1)]) / 2, (ends[(1, -1)] + ends[(1, 1)]) / 2, 0.0085, 0.0150), color=tone(), uv='keep')
        # bow and spindles, leaning back
        H = h - sh
        z0 = zc - sd / 2 + 0.035
        zt = -d / 2 + 0.018
        hw_ = w / 2 - 0.018
        lean = lambda y: z0 + (zt - z0) * (y / H) ** 1.15
        bow = [(-sw * 0.40, -0.012), (-hw_ * 0.93, H * 0.32), (-hw_, H * 0.60), (-hw_ * 0.80, H * 0.90), (-hw_ * 0.40, H * 0.985), (0, H - 0.013)]
        bow = bow + [(-x, y) for x, y in bow[:-1][::-1]]
        path = catmull([(x, sh + y, lean(max(0, y))) for x, y in bow], 5)
        k.add('oak', sweep(rrect(0.024, 0.020, 0.007, 2), path, up=(0, 0, 1)), color=tone(), uv='box', grain='x')
        for i in range(7):
            t = (i - 3) / 3
            x0_, x1_ = t * sw * 0.31, t * hw_ * 0.80
            yy = H * (0.985 - 0.10 * abs(t) ** 2.2) - 0.012
            k.add('oak', _spindle((x0_, sh - 0.010, z0 + 0.004 * abs(t)), (x1_, sh + yy, lean(yy)), 0.0052, 0.0080), color=tone(), uv='keep')
    k.gap = 0.06


def _spindle(a, b, r0: float, r1: float) -> Geo:
    a, b = np.asarray(a, float), np.asarray(b, float)
    L = float(np.linalg.norm(b - a))
    return lathe([(r0, 0), (r1 * 0.9, L * 0.28), (r1, L * 0.45), (r1 * 0.85, L * 0.65), (r0, L)], 9, sharp=60, grain='axis').align(b - a, a)


# ═════════════════════════════ 1052 radiator ═════════════════════════════

@landmark(1052, budget=12000)
def radiator(k: Kit) -> None:
    """Cast-iron column radiator with valve, vent and the house rules on an enamel plate. Back = wall."""
    w, h, d = k.w, k.h, k.d
    iron = k.accent('#cfc7ae', '#8f9a86')
    with k.frame(at=(0, k.y0, 0)):
        foot = 0.075
        H = h - foot
        D = d - 0.022
        zc = 0.008
        x0, x1 = -w / 2 + 0.115, w / 2 - 0.045      # the valve stands on the left
        n = max(4, round((x1 - x0) / 0.066))
        p = (x1 - x0) / n
        cw = (D - 2 * 0.022) / 3
        slot = lambda z: [(z + a, b) for a, b in rrect(0.022, H - 0.165, 0.0109, 2)]
        solid = prism(rrect(D, H, 0.045, 3), p - 0.010, 0.022, 2, sharp=75).rot(y=90)
        end = prism(rrect(D, H, 0.045, 3), p - 0.010, 0.022, 2, holes=[slot(-(cw + 0.022) / 2), slot((cw + 0.022) / 2)], sharp=75).rot(y=90)
        for i in range(n):   # the gaps between the three columns only show at the ends
            k.add('paint', end if i in (0, n - 1) else solid, at=(x0 + p * (i + 0.5), foot + H / 2, zc), color=iron.shade(k.r(0.95, 1.03)), uv='box')
        for y in (foot + 0.043, h - 0.043):         # nipples between the sections
            k.add('paint', rod((x0 + 0.01, y, zc), (x1 - 0.01, y, zc), 0.024, 12), color=iron.shade(0.9))
            for x, s_ in ((x0, -1), (x1, 1)):
                k.add('paint', cyl(0.027, 0.018, seg=6, bevel=0.003, bseg=1, axis='x'), at=(x + s_ * 0.004, y, zc), color=iron)
        for i in (0, n // 2, n - 1):                # feet under three of them
            for sz in (-1, 1):
                k.add('paint', _oriented(loft([[(a * q, y, b * q + sz * o) for a, b in rrect(0.040, 0.038, 0.010, 2)] for y, q, o in ((0.0, 1.12, D * 0.36), (0.010, 1.05, D * 0.36), (0.040, 0.66, D * 0.32), (foot + 0.02, 1.0, D * 0.27))], sharp=60)),
                      at=(x0 + p * (i + 0.5), 0, zc), color=iron, uv='box')
        # supply: pipe out of the floor, brass valve, wooden wheel
        xv, yv = -w / 2 + 0.046, foot + 0.043
        k.add('paint', cyl(0.034, 0.012, seg=20, bevel=0.004, bseg=1), at=(xv, 0.006, zc), color=iron)
        k.add('paint', rod((xv, 0.0, zc), (xv, yv - 0.02, zc), 0.0135, 14), color=iron)
        k.add('brass', lathe([(0.017, -0.040), (0.021, -0.036), (0.021, -0.022), (0.025, -0.016), (0.025, 0.018), (0.019, 0.026), (0.019, 0.044), (0.010, 0.050), (0.010, 0.075)], 18), at=(xv, yv, zc), color=grey(0.86))
        k.add('brass', cyl(0.019, x0 - xv, seg=8, bevel=0.003, bseg=1, axis='x'), at=((x0 + xv) / 2, yv, zc), color=grey(0.92))
        k.add('walnut', lathe([(0.008, 0.066), (0.036, 0.070), (0.042, 0.078), (0.042, 0.088), (0.034, 0.096), (0.012, 0.099), (0, 0.099)], 18, sharp=50), at=(xv, yv, zc), color='#d8c4b0')
        # air vent at the other end, key left on it
        k.add('brass', cyl(0.008, 0.030, seg=10, axis='x'), at=(x1 + 0.018, h - 0.075, zc), color=WHITE)
        k.add('brass', box(0.004, 0.028, 0.016, 0.0015, 1), at=(x1 + 0.034, h - 0.075, zc), color=WHITE)
        # enamel plate on two hooks
        zf = zc + D / 2
        with k.frame(at=(w * 0.05, h - 0.165, zf + 0.006), rot=(-1.5, 0, 0)):
            k.add('gloss', prism(rrect(0.46, 0.135, 0.012, 2), 0.004, 0.0015, 1), color=GREEN_DARK, uv='box')
            k.add('gloss', prism(rrect(0.440, 0.115, 0.008, 2), 0.0016, holes=[rrect(0.430, 0.105, 0.006, 2)]).drop('nz'), at=(0, 0, 0.0027), color=CREAM, uv='box')
            text(k, 'HEATING SEASON', 0.032, at=(0, 0.018, 0.0024), color=CREAM, weight=0.18, fit=0.38)
            text(k, 'JUNE TO AUGUST', 0.021, at=(0, -0.026, 0.0024), color='#e0ac2f', weight=0.18, fit=0.38)
            for sx in (-1, 1):
                k.add('metal', tube([(sx * 0.195, 0.050, 0.004), (sx * 0.195, 0.100, 0.002), (sx * 0.195, 0.150, -0.004), (sx * 0.195, 0.170, -0.020), (sx * 0.195, 0.168, -0.045)], 0.0022, 6, 3), color='#9aa09a')
    k.gap = 0.03


# ═════════════════════════════ 1059 eye chart ═════════════════════════════

@landmark(1059, budget=9000, hangs=True)
def eye_chart(k: Kit) -> None:
    """Eye test for the whole company on two brass rods: enamel board in an oak frame. The left column says who is expected to
    read which line. Front = +Z, back = wall."""
    w, h, d = k.w, k.h, k.d
    rods = 0.26
    H = h - rods
    cy = -rods / 2
    zb = -d / 2
    oak = '#8d775f'
    fr = 0.075
    with k.frame(at=(0, cy, zb)):
        k.add('gloss', _sheet(-w / 2 + 0.03, w / 2 - 0.03, -H / 2 + 0.03, H / 2 - 0.03, 0.2), at=(0, 0, 0.018), color='#ece4cd', uv='box', cull=False)
        prof = [(0.0, 0.0), (0.0, d - 0.006), (0.006, d), (fr - 0.024, d), (fr - 0.018, d - 0.008), (fr - 0.006, d - 0.016), (fr, 0.022), (fr, 0.0)]
        for sx, L, rz in ((0, w, 0), (0, w, 180), (1, H, 90), (1, H, -90)):   # four mitred sides
            off = (H if sx == 0 else w) / 2
            ring = lambda x_, s_: [(x_ - s_ * (e if True else 0), -off + e, z) for e, z in prof]
            rows = [ring(x_, s_) for x_, s_ in ((-L / 2, -1), (-L / 6, 0), (L / 6, 0), (L / 2, 1))]
            k.add('oak', _oriented(loft(rows, sharp=35)), rot=(0, 0, rz), color=lin(oak).shade(k.r(0.93, 1.05)), grain='x')
        for sx in (-1, 1):
            for sy in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.028), sy * (H / 2 - 0.028), d)):
                    k.add('brass', prism([(-0.026 * sx, -0.026 * sy), (0.026 * sx, -0.026 * sy), (0.026 * sx, 0.026 * sy), (0, 0.026 * sy), (-0.026 * sx, 0.0)], 0.003, 0.001, 1), color=WHITE, uv='box')
                    hw.screw(k, 0.006, 'flat', '#a08b5e')
        # hung on two rods from hooks in the wall
        for sx in (-1, 1):
            x = sx * w * 0.33
            k.add('brass', rod((x, H / 2 - 0.01, d * 0.5), (x, H / 2 + rods - 0.02, d * 0.5), 0.0085, 10), color=WHITE)
            k.add('brass', cyl(0.030, 0.012, seg=18, bevel=0.004, bseg=1, axis='z'), at=(x, H / 2 + rods - 0.032, 0.006), color=WHITE)
            k.add('brass', cyl(0.012, d * 0.6, seg=12, axis='z'), at=(x, H / 2 + rods - 0.032, d * 0.3), color=AGED)
            k.add('brass', box(0.034, 0.030, 0.020, 0.004, 1), at=(x, H / 2 + 0.010, d * 0.5), color=AGED)
        z = 0.0185
        ihw = w / 2 - fr - 0.05
        rows = (('S', 0.420, 'CEO'), ('CO', 0.290, 'VP'), ('PEC', 0.205, 'DIRECTOR'), ('REEP', 0.150, 'MANAGER'), ('IF YOU CAN', 0.096, 'LEAD'), ('READ THIS', 0.066, 'STAFF'), ('THE SCOPE HAS GROWN', 0.043, 'INTERN'), ('AND YOU ARE STANDING TOO CLOSE', 0.022, 'LEGAL'))
        free = H - 2 * fr - 0.13 - sum(r[1] for r in rows) - 0.10
        gap = free / (len(rows) - 1)
        y = H / 2 - fr - 0.065
        for i, (s, hh, who) in enumerate(rows):
            text(k, s, hh, at=(0.055, y - hh / 2, z), color=INK, weight=0.19, track=0.55 if i < 4 else 0.42, fit=2 * ihw - 0.26, seg=9 if i < 4 else 3)
            text(k, who, 0.032, at=(-ihw, y - hh / 2, z), color='#5f5542', weight=0.18, align='left')
            y -= hh + gap
            if i in (3, 5):
                k.add('gloss', plane(2 * ihw, 0.014, 6, 1), at=(0, y + gap * 0.5, z + 0.0004), color='#b8402c' if i == 3 else GREEN, cull=False, uv='box', crevice=0)
                y -= 0.05 if i == 3 else 0.0
    k.gap = 0.03
