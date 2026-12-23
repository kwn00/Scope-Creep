"""SC-108 "Perspective Alignment": instruments of a design studio that lost all sense of proportion.

    1080  drafting compass, three and a half metres, leaning on the wall it has been drawing on
    1081  chandelier of six discs along one line of sight: from the photographer's platform they close to a target
    1082  colour fan on a brass bolt, thirteen blades, every name a decision somebody was afraid of
    1083  drafting table, circle study on the board      1084  the same table, one-point perspective on the board
    1085  view camera with bellows and dark cloth on a birch tripod
    1086  seamless paper background on two stands, swept out onto the floor
    1087  pencil for large ideas
    1088  halo: a line of light in a bronze channel around the rings behind the lift, down to the floor;
          less than 2 cm deep: a sheet of smoked glass with frosted spots
    1089  photo umbrella on a stand, bounces a flash back to +Z

1081 is built for a viewer at VIEW metres in front of its centre (+Z) and EYE_DY above it; the discs are cut to fit from there.
"""
from __future__ import annotations

import math

import numpy as np

from kit import *
from kit.geo import DEG, Geo, arc_pts, bar, box, cyl, disc, fillet, join, lathe, loft, plane, prism, rod, rrect, round_poly, sheet, sphere, sweep, torus, tube
from kit import parts as hw
from kinds._lettering import lettering, width
from landmarks import landmark

PINK, COBALT, ORANGE, MINT = '#e85fa2', '#2a49c9', '#f0923a', '#86d0b0'
CREAM, INK, BURG, BLUSH = '#f3eadb', '#1c1e26', '#6e2140', '#e3aba0'
STEEL_D = '#5b6168'
TAU = 2 * math.pi


def words(k: Kit, s: str, h: float, at=(0, 0, 0), rot=(0, 0, 0), color=INK, *, slot='paint', weight=0.17, track=0.2, wide=1.0, align='center', fit=None, lift=0.0006) -> None:
    """Words on the XY plane; the hidden twin in the opposite colour keeps them crisp at a distance (src/render/lod.ts)."""
    if fit:
        h = min(h, h * fit / max(1e-6, width(s, h, weight, track, wide)))
    g = lettering(s, h, weight, track, 3 if h > 0.09 else 2, False, wide, align).move(z=lift)
    k.add(slot, g, at, rot, color, uv='box', cull=False, crevice=0)
    k.add(slot, g.flip(), at, rot, INK if sum(lin(color).rgb) > 0.5 else CREAM, uv='box', cull=False, crevice=0)


def knurl(k: Kit, r: float, h: float, slot='brass', color='#ffffff', n=18, axis='z', at=(0, 0, 0)) -> None:
    """Knurled thumb screw: a toothed rim between two smooth collars."""
    o = []
    for i in range(n):
        a = TAU * i / n
        o += [((r - 0.05 * r) * math.cos(a), (r - 0.05 * r) * math.sin(a)), (r * math.cos(a + TAU / n * 0.5), r * math.sin(a + TAU / n * 0.5))]
    g = prism(o, h * 0.72, h * 0.06, 1)
    c = join([cyl(r * 0.86, h, seg=20, bevel=h * 0.08, bseg=1, axis='z')])
    if axis == 'x':
        g, c = g.rot(y=90), c.rot(y=90)
    if axis == 'y':
        g, c = g.rot(x=90), c.rot(x=90)
    k.add(slot, g, at=at, color=color, uv='box')
    k.add(slot, c, at=at, color=color, uv='box')


# ───────────────────────────── 1080 compass ─────────────────────────────

@landmark(1080, budget=16000)
def compass(k: Kit) -> None:
    H = k.h - 0.045
    k.gap = 0.12
    lean = 6.5
    leg_c = k.accent(COBALT)
    zf = k.d / 2 - 0.10
    with k.frame(at=(0, k.y0 + 0.012, zf), rot=(-lean, 0, 0)):
        py = 2.86 * H / 3.47
        up = 1.90 * H / 3.47
        phi = 24.0
        # head: cheeks, screw, yoke, grip
        k.add('brass', cyl(0.185, 0.15, seg=48, bevel=0.012, axis='z'), at=(0, py, 0))
        k.add('brass', cyl(0.13, 0.174, seg=40, bevel=0.006, axis='z'), at=(0, py, 0), color='#c9b78a')
        k.add('metal', cyl(0.075, 0.192, seg=32, bevel=0.006, axis='z'), at=(0, py, 0), color='#c9ced4')
        k.add('paint', box(0.13, 0.014, 0.004), at=(0, py, 0.0965), rot=(0, 0, 32), color=INK, crevice=0)
        for a in range(0, 360, 45):
            k.add('metal', cyl(0.010, 0.154, seg=10, axis='z', bevel=0.002), at=(0.158 * math.cos(a * DEG), py + 0.158 * math.sin(a * DEG), 0), color='#9aa0a6')
        k.add('brass', prism([(-0.095, 0.10), (0.095, 0.10), (0.062, 0.245), (-0.062, 0.245)], 0.115, 0.01, 2), at=(0, py, 0))
        g0 = py + 0.235
        gl = H - g0
        pr = [(0, 0), (0.060, 0), (0.066, 0.006), (0.066, 0.03), (0.050, 0.04)]
        n = 11
        for i in range(n):
            y = 0.05 + (gl - 0.13) * i / n
            s = (gl - 0.13) / n
            pr += [(0.056, y + s * 0.12), (0.060, y + s * 0.3), (0.060, y + s * 0.7), (0.056, y + s * 0.88)]
        pr += [(0.048, gl - 0.07), (0.064, gl - 0.06), (0.066, gl - 0.02), (0.056, gl - 0.004), (0, gl)]
        k.add('metal', lathe(pr, 30, sharp=30), at=(0, g0, 0), color='#b9bfc6', uv='box')
        # legs
        ex, ey = up * math.sin(phi * DEG), py - up * math.cos(phi * DEG)
        for s in (-1, 1):
            with k.frame(at=(0, py, 0), rot=(0, 0, s * phi)):
                o = [(-0.062, -0.10), (-0.088, -0.30), (-0.052, -up + 0.02), (0.052, -up + 0.02), (0.088, -0.30), (0.062, -0.10)]
                k.add('gloss', prism(o, 0.105, 0.010, 2), at=(0, 0, 0), color=leg_c, uv='box')
                # sunk panel with a brass bead, engraved name
                q = round_poly([(-0.046, -0.42), (-0.026, -up + 0.16), (0.026, -up + 0.16), (0.046, -0.42)], 0.02, 4)
                k.add('brass', prism(round_poly([(-0.056, -0.40), (-0.036, -up + 0.14), (0.036, -up + 0.14), (0.056, -0.40)], 0.026, 4), 0.004, 0.001, 1), at=(0, 0, 0.0535))
                k.add('gloss', prism(q, 0.004, 0), at=(0, 0, 0.0545), color=leg_c.shade(0.62), uv='box')
                # one name on each side of the bow screw
                hi, lo = -0.42 - (up * 0.5 - 0.42) / 2 + 0.02, -(up * 0.5 + (up - 0.16)) / 2 - 0.03
                for y, t in ((hi, 'PARALLAX' if s < 0 else 'NO 5'), (lo, 'INSTRUMENTS' if s < 0 else 'GOES IN CIRCLES')):
                    words(k, t, 0.050, at=(0, y, 0.0567), rot=(0, 0, 90 if s < 0 else -90), color='#e8d9a8', fit=0.62 if y == lo else 0.34, weight=0.16)
                k.add('brass', box(0.20, 0.05, 0.125, 0.008), at=(0, -0.205, 0))
                hw_y = -(up * 0.52)
            # knee, from here on the leg stands upright
            x = s * ex
            k.add('brass', cyl(0.080, 0.125, seg=36, bevel=0.010, axis='z'), at=(x, ey, 0))
            knurl(k, 0.056, 0.05, at=(x, ey, 0.085))
            k.add('metal', cyl(0.03, 0.02, seg=18, axis='z', bevel=0.004), at=(x, ey, 0.117), color='#c9ced4')
            k.add('gloss', lathe([(0, 0.40), (0.030, 0.40), (0.044, 0.43), (0.050, 0.52), (0.050, ey - 0.10), (0.040, ey - 0.07), (0, ey - 0.07)], 28), at=(x, 0, 0), color=leg_c, uv='box')
            k.add('brass', cyl(0.056, 0.05, seg=28, bevel=0.006), at=(x, ey - 0.12, 0))
            k.add('brass', cyl(0.054, 0.09, seg=28, bevel=0.008), at=(x, 0.44, 0))
            knurl(k, 0.030, 0.045, axis='x', at=(x + s * 0.075, 0.44, 0))
            k.add('metal', cyl(0.012, 0.05, seg=12, axis='x'), at=(x + s * 0.045, 0.44, 0), color='#c9ced4')
            if s < 0:  # needle in a cork puck
                k.add('chrome', lathe([(0, 0.012), (0.004, 0.02), (0.016, 0.16), (0.022, 0.20), (0.022, 0.41), (0, 0.41)], 20), at=(x, 0, 0))
                k.add('cork', cyl(0.10, 0.035, seg=32, bevel=0.005), at=(x, 0.0175, 0))
            else:      # pencil lead, cobalt or whatever the day needs
                six = [(0.036 * math.cos((i + 0.5) * TAU / 6), 0.036 * math.sin((i + 0.5) * TAU / 6)) for i in range(6)]
                k.add('gloss', prism(six, 0.20, 0.003, 1).rot(x=90), at=(x, 0.32, 0), color=PINK, uv='box')
                k.add('birch', lathe([(0.013, 0.08), (0.036, 0.222), (0, 0.222)], 24), at=(x, 0, 0))
                k.add('gloss', lathe([(0, 0.004), (0.005, 0.008), (0.0135, 0.082), (0, 0.082)], 18), at=(x, 0, 0), color=PINK, uv='box')
        # bow screw with its wheel
        ys = py - up * 0.50 * math.cos(phi * DEG)
        xs = up * 0.50 * math.sin(phi * DEG)
        k.add('metal', cyl(0.0125, 2 * xs + 0.20, seg=14, axis='x', bevel=0.003), at=(0, ys, 0), color='#c9ced4')
        th = join([torus(0.0125, 0.0028, 12, 5).rot(z=90 + 6).move(x, 0, 0) for x in np.arange(-xs + 0.07, xs - 0.06, 0.026) if abs(x) > 0.05])
        k.add('metal', th, at=(0, ys, 0), color='#aab0b6')
        knurl(k, 0.115, 0.055, axis='x', at=(0, ys, 0), n=30)
        for s in (-1, 1):
            k.add('brass', cyl(0.034, 0.135, seg=20, axis='z', bevel=0.005), at=(s * xs, ys, 0))
    # tie back to the wall behind the head
    c, si = math.cos(lean * DEG), math.sin(lean * DEG)
    yh, zh = k.y0 + py * c, zf - py * si
    zw = -k.d / 2
    k.add('metal', cyl(0.018, max(0.02, zh - 0.07 - zw), seg=14, axis='z'), at=(0, yh, (zh - 0.07 + zw) / 2), color=STEEL_D)
    with k.frame(at=(0, yh, zw)):
        k.add('metal', cyl(0.075, 0.012, seg=28, axis='z', bevel=0.003), at=(0, 0, 0.006), color=STEEL_D)
        with k.frame(at=(0, 0, 0.012)):
            hw.bolts(k, [(0.05, 0.03), (-0.05, 0.03), (0, -0.055)], 0.008, 'hex')


# ───────────────────────────── 1081 chandelier ─────────────────────────────

VIEW, EYE_DY = 10.86, -0.60
#: name, inner and outer radius as seen from the platform, distance towards the viewer
DISCS = (('blush', 0.80, 1.00, -1.95), ('cobalt', 0.165, 0.33, 1.90), ('opal', 0.33, 0.52, -1.10), ('brass', 0.665, 0.80, 1.15), ('burgundy', 0.52, 0.665, -0.25), ('eye', 0.0, 0.165, 0.50))


def ring(r0: float, r1: float, t: float, bevel=0.004, seg=64) -> Geo:
    """Flat annulus, axis = z, centred."""
    b = min(bevel, t * 0.45)
    if r0 <= 0:
        return lathe([(0, -t / 2), (r1 - b, -t / 2), (r1, -t / 2 + b), (r1, t / 2 - b), (r1 - b, t / 2), (0, t / 2)], seg, sharp=40).rot(x=90)
    m = (r0 + r1) / 2
    if b <= 0:
        return lathe([(m, -t / 2), (r1, -t / 2), (r1, t / 2), (r0, t / 2), (r0, -t / 2), (m, -t / 2)], seg, sharp=40).rot(x=90)
    p = [(m, -t / 2), (r1 - b, -t / 2), (r1, -t / 2 + b), (r1, t / 2 - b), (r1 - b, t / 2), (m, t / 2), (r0 + b, t / 2), (r0, t / 2 - b), (r0, -t / 2 + b), (r0 + b, -t / 2), (m, -t / 2)]
    return lathe(p, seg, sharp=40).rot(x=90)


@landmark(1081, budget=26000, hangs=True)
def alignment(k: Kit) -> None:
    k.gap = 0.35
    yc = k.y0 + 1.22                                   # axis of the target; the box starts 1.2 m below it
    eye = np.array([0.0, yc + EYE_DY, VIEW])
    C = np.array([0.0, yc, 0.0])
    top = k.h / 2
    # canopy: a slim rail under the ceiling
    L = k.d - 0.10
    k.add('brass', box(0.07, 0.030, L, 0.006), at=(0, top - 0.030, 0), color='#b9a77f', grain='z')
    k.add('paint', box(0.045, 0.016, L - 0.06, 0.002, 1), at=(0, top - 0.008, 0), color=INK)
    for name, r0, r1, dz in DISCS:
        s = (VIEW - dz) / VIEW
        c = eye + (C - eye) * s
        d = eye - c
        pitch = math.atan2(d[1], d[2]) / DEG
        a0, a1 = r0 * s, r1 * s
        with k.frame(at=tuple(c), rot=(-pitch, 0, 0)):
            t = 0.020
            if name == 'opal':
                k.add('glow', ring(a0 + 0.012, a1 - 0.012, 0.030, 0.008), color=(1.15, 0.80, 0.52), cull=False, crevice=0)
                for r in (a0 + 0.006, a1 - 0.006):
                    k.add('brass', ring(r - 0.006, r + 0.006, 0.040, 0), uv='box')
            elif name == 'eye':
                k.add('gloss', ring(0, a1 - 0.012, 0.024, 0.006, 56), color='#e0588f', uv='box')
                k.add('brass', ring(a1 - 0.012, a1, 0.034, 0, 48), uv='box')
                for f in (1, -1):
                    k.add('brass', sphere(0.030, 18, 8, 0, 90).rot(x=90 * f), at=(0, 0, 0.012 * f))
            elif name == 'brass':
                k.add('brass', ring(a0, a1, t, 0.003), uv='box')
                for f in (1, -1):                     # turned grooves
                    k.add('brass', join([ring(r - 0.0035, r + 0.0035, 0.003, 0, 56) for r in np.linspace(a0 + 0.03, a1 - 0.03, 3)]), at=(0, 0, f * (t / 2 + 0.0008)), color='#9b8a5e', uv='box', crevice=0)
            else:
                k.add('gloss', ring(a0 + 0.006, a1 - 0.006, t, 0.004), color={'blush': BLUSH, 'burgundy': BURG, 'cobalt': COBALT}[name], uv='box')
                for r in (a0 + 0.003, a1 - 0.003):
                    k.add('brass', ring(r - 0.003, r + 0.003, t + 0.006, 0), uv='box')
                if name == 'blush':                   # a line of light on the outer edge
                    k.add('glow', ring(a1 - 0.0015, a1 + 0.004, 0.009, 0), color=(1.5, 1.05, 0.7), cull=False, crevice=0)
            # clamps where the wires take hold
            half = min(a1 * 0.62, 0.52) if r0 > 0.2 else 0.0
            pts = [(-half, math.sqrt(max(0, a1 * a1 - half * half))), (half, math.sqrt(max(0, a1 * a1 - half * half)))] if half else [(0, a1)]
            for x, y in pts:
                k.add('brass', box(0.026, 0.050, 0.044, 0.004), at=(x, y - 0.012, 0))
                k.add('metal', cyl(0.007, 0.012, seg=10, axis='z'), at=(x, y - 0.018, 0.026), color='#c9ced4')
        cp, sp = math.cos(pitch * DEG), math.sin(pitch * DEG)
        for x, y in pts:                              # straight up to the rail
            q = (c[0] + x, c[1] + (y + 0.012) * cp, c[2] + (y + 0.012) * sp)
            hook = (0.0 if not half else math.copysign(0.02, x), top - 0.045, q[2])
            m = [tuple(np.add(q, np.subtract(hook, q) * i / 3)) for i in range(4)]
            k.add('metal', tube(m, 0.0022, 5, smooth=0, caps=None), color='#777c82', uv='box', crevice=0)
            k.add('brass', cyl(0.010, 0.026, seg=10), at=(hook[0], top - 0.056, hook[2]))
    for z in np.linspace(-L / 2 + 0.12, L / 2 - 0.12, 4):
        k.add('metal', cyl(0.012, 0.010, seg=12), at=(0, top - 0.048, z), color='#c9ced4')


# ───────────────────────────── 1082 colour fan ─────────────────────────────

BLADES = (('OXBLOOD-ISH', '#6b1f38'), ('LEGAL RED', '#a92f45'), ('NOT PINK', '#d8437f'), ('PINK', '#ee74b0'), ('SALMON, SORRY', '#f39a86'), ('ORANGE YES', '#f0802c'),
          ('CHEESE', '#f2b33a'), ('BEIGE (CEO)', '#e6d3ae'), ('MINT CONDITION', '#93d9bb'), ('TEAL AGAIN', '#2c8f88'), ('SKY, BUDGET', '#7fb2ea'), ('COBALT', '#2a4fd6'), ('AFTER HOURS', '#262a63'))


@landmark(1082, budget=16000)
def colour_fan(k: Kit) -> None:
    n = len(BLADES)
    t = (k.d - 0.045) / n
    L = min(k.h - 0.22, k.w / 2) - 0.012
    py = k.y0 + 0.20
    span = 164.0
    zb = -k.d / 2
    w0, w1 = 0.13, 0.225
    for i, (name, col) in enumerate(BLADES):
        a = span / 2 - span * i / (n - 1) + ((-1) ** i) * 0.5
        with k.frame(at=(0, py, zb + 0.012 + (i + 0.5) * t), rot=(0, 0, a)):
            o = round_poly([(-w0, -0.13), (w0, -0.13), (w1, L), (-w1, L)], [0.10, 0.10, 0.05, 0.05], 5)
            k.add('paint', prism(o, t * 0.72, 0.0012, 1), color=CREAM, uv='box')
            # printed face: colour field, a paler tint, the name on white
            e = 0.012
            f = lambda y: w0 + (w1 - w0) * (y + 0.13) / (L + 0.13) - e
            z = t * 0.36 + 0.0006
            k.add('gloss', sheet([[(-f(y), y, z), (f(y), y, z)] for y in np.linspace(0.10, L - 0.50, 7)]), color=col, uv='box', cull=False, crevice=0)
            c2 = lin(col)
            k.add('gloss', sheet([[(-f(y), y, z), (f(y), y, z)] for y in (L - 0.49, L - 0.36)]), color=tuple(0.5 * v + 0.40 for v in c2.rgb), uv='box', cull=False, crevice=0)
            words(k, name, 0.052, at=(0, L - 0.235, z), color=INK, fit=2 * f(L - 0.2) - 0.05, weight=0.18)
            words(k, f'P+P {108 + i * 7}', 0.026, at=(0, L - 0.305, z), color='#7a7468', weight=0.15)
            k.add('paint', cyl(0.018, 0.0012, seg=18, axis='z'), at=(0, L - 0.075, z), color='#3a3d44', uv='box')
    with k.frame(at=(0, py, 0)):
        zt = k.d / 2 - 0.035
        k.add('brass', cyl(0.085, 0.014, seg=40, axis='z', bevel=0.004), at=(0, 0, zt))
        k.add('brass', cyl(0.055, 0.024, seg=36, axis='z', bevel=0.006), at=(0, 0, zt + 0.016))
        k.add('paint', box(0.085, 0.010, 0.004), at=(0, 0, zt + 0.0275), rot=(0, 0, 24), color=INK, crevice=0)
    k.add('metal', box(0.30, 0.30, 0.012, 0.004), at=(0, py, zb + 0.006), color=STEEL_D)


# ───────────────────────────── 1083 / 1084 drafting table ─────────────────────────────

def drafting_table(k: Kit, drawing: str) -> None:
    w, d = k.w, k.d
    k.gap = 0.03
    y0 = k.y0
    acc = k.accent(COBALT if drawing == 'circle' else PINK)
    tilt = 17.0
    depth = (d - 0.03) / math.cos(tilt * DEG)
    yf = 0.735                                          # front edge of the board
    ym = y0 + yf + depth / 2 * math.sin(tilt * DEG)
    # trestles: two A-frames of birch ply, a beam, a foot rail
    for s in (-1, 1):
        x = s * (w / 2 - 0.17)
        for z0, z1 in ((d / 2 - 0.05, 0.05), (-d / 2 + 0.05, -0.05)):
            a, b = (x, y0 + 0.02, z0), (x, ym - 0.075, z1)
            k.add('birch', bar(a, b, 0.032, 0.075, 0.004, up=(0, 0, 1)), color='#f2e6d2', faces=None)
            with k.frame(at=(x, y0, z0)):
                hw.glide(k, 0.017, 0.018)
        k.add('birch', box(0.030, 0.065, d - 0.36, 0.004), at=(x, y0 + 0.24, 0), color='#efe2cc', grain='z')
        k.add('birch', box(0.034, 0.10, 0.24, 0.006), at=(x, ym - 0.095, 0), color='#f2e6d2', grain='z')
        # cast quadrant with a locking knob
        q = [(0.0, 0.0)] + arc_pts(0, 0, 0.17, 200, 320, 12)
        with k.frame(at=(x + s * 0.026, ym - 0.03, 0), rot=(0, 90, 0)):
            k.add('paint', prism(q, 0.010, 0.002, 1), color=acc.shade(0.8), uv='box')
            with k.frame(at=(0, -0.115, 0.0)):
                knurl(k, 0.030, 0.03, 'plastic', INK, 14, at=(0, 0, s * 0.022))
    k.add('birch', box(w - 0.34, 0.085, 0.030, 0.004), at=(0, y0 + 0.50, -0.02), color='#efe2cc', grain='x')
    k.add('paint', cyl(0.013, w - 0.34, seg=14, axis='x'), at=(0, y0 + 0.24, d / 2 - 0.20), color=acc)
    # board
    with k.frame(at=(0, ym, 0), rot=(tilt, 0, 0)):
        T = 0.026
        k.add('birch', box(w - 0.02, T, depth, 0.003), color='#f7ecd9', grain='x', faces={'px': 'ply', 'nx': 'ply', 'pz': 'ply', 'nz': 'ply'})
        t2 = T / 2
        k.add('plastic', box(w - 0.10, 0.0012, depth - 0.09), at=(0, t2 + 0.0008, 0), color='#8fbfae' if drawing == 'circle' else '#d9d4c8', uv='box')
        with k.frame(at=(0, t2 + 0.0020, 0), rot=(-90, 0, 0)):   # now x right, y towards the back edge, z up from the paper
            pw, ph = min(1.06, w - 0.36), depth - 0.20
            k.add('paper', plane(pw, ph, 5, 3), at=(-0.05, 0.02, 0.0004), rot=(0, 0, -1.6 if drawing == 'circle' else 1.2), color='#fbf8f0', cull=False)
            with k.frame(at=(-0.05, 0.02, 0.0012), rot=(0, 0, -1.6 if drawing == 'circle' else 1.2)):
                line = lambda a, b, r=0.0011, c=INK: k.add('paint', bar((a[0], a[1], 0), (b[0], b[1], 0), 2 * r, 0.0004, up=(0, 0, 1)), color=c, uv='box', cull=False, crevice=0)
                if drawing == 'circle':
                    for i, (r0, r1, c) in enumerate(((0.235, 0.29, PINK), (0.155, 0.215, COBALT), (0.075, 0.135, ORANGE), (0, 0.045, MINT))):
                        a = np.linspace(0, TAU, 65)
                        cx, cy = -0.12, 0.0
                        g = Geo([(cx + r * math.cos(t), cy + r * math.sin(t), 0.0002) for r in (max(r0, 1e-4), r1) for t in a[:-1]], [[j, 64 + j, 64 + (j + 1) % 64, (j + 1) % 64] for j in range(64)])
                        k.add('paint', g, color=c, uv='box', cull=False, crevice=0)
                        k.add('paint', g.flip(), color=INK if i % 2 else CREAM, uv='box', cull=False, crevice=0)   # keeps the circle round at a distance
                    line((-0.46, 0), (0.24, 0)); line((-0.12, -0.31), (-0.12, 0.31)); line((-0.12, 0), (0.09, 0.20), 0.0011, '#b02c3a')
                    words(k, 'R = DEPENDS', 0.040, at=(0.315, 0.205, 0.0004), weight=0.16, fit=0.31)
                    words(k, 'FROM HERE ONLY', 0.026, at=(0.315, 0.150, 0.0004), weight=0.16, fit=0.31)
                else:
                    v = (0.04, 0.09)
                    for q in ((-0.48, -0.30), (-0.24, -0.30), (0.0, -0.30), (0.24, -0.30), (0.48, -0.30), (-0.48, 0.30), (0.48, 0.30), (-0.48, 0.0), (0.48, 0.0)):
                        line(q, v)
                    for s_ in (0.72, 0.46, 0.28, 0.16):
                        x0, x1, u0, u1 = v[0] - 0.50 * s_, v[0] + 0.46 * s_, v[1] - 0.38 * s_, v[1] + 0.22 * s_
                        for a, b in (((x0, u0), (x1, u0)), ((x1, u0), (x1, u1)), ((x1, u1), (x0, u1)), ((x0, u1), (x0, u0))):
                            line(a, b, 0.0014, COBALT if s_ > 0.4 else PINK)
                    words(k, 'CAREER, ELEVATION', 0.032, at=(-0.20, -0.262, 0.0004), weight=0.16, fit=0.44)
            for sx in (-1, 1):                               # tape
                for sy in (-1, 1):
                    k.add('paint', plane(0.075, 0.022), at=(-0.05 + sx * (pw / 2 - 0.02), 0.02 + sy * (ph / 2 - 0.02), 0.0024), rot=(0, 0, 45 * sx * sy), color=PINK if sx * sy > 0 else MINT, uv='box', cull=False)
        # parallel bar on its cords
        zb = 0.10 if drawing == 'circle' else -0.14
        k.add('metal', box(w - 0.12, 0.010, 0.052, 0.003), at=(0, t2 + 0.0095, zb), color='#d7dbe0', grain='x')
        k.add('clear', box(w - 0.12, 0.003, 0.018, 0.001, 1), at=(0, t2 + 0.0065, zb - 0.034), color='#dfeff0', cull=False)
        for s in (-1, 1):
            k.add('plastic', box(0.055, 0.018, 0.070, 0.005), at=(s * (w / 2 - 0.055), t2 + 0.012, zb), color=acc)
            k.add('metal', cyl(0.0012, depth - 0.05, seg=5, axis='z', caps='none'), at=(s * (w / 2 - 0.055), t2 + 0.005, 0), color='#3a3f46', crevice=0)
        # pencil ledge along the front edge, pencils and a scale on it
        zl = depth / 2 - 0.022
        k.add('birch', box(w - 0.02, 0.024, 0.014, 0.003), at=(0, t2 + 0.012, depth / 2 - 0.008), color='#f2e6d2', grain='x')
        for i, (x, c) in enumerate(((-0.34, ORANGE), (-0.16, COBALT), (0.30, PINK), (0.44, MINT))):
            with k.frame(at=(x * w / 1.6, t2 + 0.0055, zl - 0.004), rot=(0, 90 + (i * 37) % 9 - 4, 0)):
                k.add('gloss', cyl(0.0042, 0.155, seg=6, axis='z'), color=c)
                k.add('birch', cyl(0.0042, 0.018, 0.0010, seg=6, axis='z', caps='none'), at=(0, 0, 0.0865))
        k.add('gloss', prism([(-0.013, 0), (0.013, 0), (0, 0.022)], 0.31, 0.001, 1).rot(y=90), at=(0.05, t2 + 0.0024, zl - 0.012), color=CREAM, uv='box')
    # rolled drawings in a canvas bucket hung from the trestle
    x = w / 2 - 0.36
    with k.frame(at=(x, y0 + 0.265, 0.02)):
        k.add('fabric', lathe([(0, 0), (0.075, 0), (0.080, 0.004), (0.086, 0.21), (0.082, 0.21), (0.075, 0.02), (0, 0.02)], 22), color='#cfc4ad')
        for i in range(4):
            a = i * 1.7 + 0.4
            r = 0.018 + 0.003 * (i % 3)
            p, q = np.array([0.035 * math.cos(a), 0.012, 0.035 * math.sin(a)]), np.array([0.075 * math.cos(a), 0.355 - 0.03 * i, 0.055 * math.sin(a)])
            k.add('paper', rod(p, q, r, 14), color=('#fbf8f0', '#5b86d8', '#fbf8f0', '#f6d9a2')[i])
            k.add('paint', cyl(r * 0.72, 0.0008, seg=12).align(q - p, q + (q - p) / np.linalg.norm(q - p) * 0.0006), color='#6d675c', uv='box', cull=False)
    k.add('birch', box(0.24, 0.018, 0.22, 0.003), at=(x, y0 + 0.256, 0.02), color='#efe2cc', grain='x')
    k.tuck('paper', 'paint', margin=0.002)


@landmark(1083, budget=15000)
def drafting_circle(k: Kit) -> None:
    drafting_table(k, 'circle')


@landmark(1084, budget=15000)
def drafting_perspective(k: Kit) -> None:
    drafting_table(k, 'perspective')


# ───────────────────────────── 1085 view camera ─────────────────────────────

@landmark(1085, budget=14000)
def view_camera(k: Kit) -> None:
    """Looks to +Z. Box about 0.62 × 1.62 × 0.66."""
    k.gap = 0.09
    y0, top = k.y0, k.h / 2
    yh = top - 0.40                                     # tripod head
    for i in range(3):
        a = (90 + 120 * i) * DEG
        c, s = math.cos(a), math.sin(a)
        R = min(k.w, k.d) / 2 - 0.03
        foot, head = np.array([R * c, y0 + 0.03, R * s]), np.array([0.05 * c, yh - 0.05, 0.05 * s])
        side = np.array([-s, 0, c]) * 0.022
        for f in (-1, 1):                               # double upper rails, single lower one
            m = foot + (head - foot) * 0.36
            k.add('birch', bar(tuple(m + side * f), tuple(head + side * f * 0.8), 0.014, 0.024, 0.002, up=(c, 0, s)), color='#ecd9b8')
        k.add('birch', bar(tuple(foot), tuple(foot + (head - foot) * 0.56), 0.026, 0.022, 0.002, up=(c, 0, s)), color='#e6d0ac')
        m = foot + (head - foot) * 0.40
        k.add('brass', box(0.075, 0.032, 0.036, 0.004), at=tuple(m), rot=(0, -a / DEG + 90, 0))
        k.add('metal', cyl(0.010, 0.035, 0.0035, seg=12), at=tuple(foot - np.array([0, 0.012, 0])), rot=(180, 0, 0), color='#8b9094')
    k.add('brass', cyl(0.075, 0.028, seg=32, bevel=0.005), at=(0, yh - 0.03, 0))
    k.add('paint', cyl(0.045, 0.05, seg=24, bevel=0.006), at=(0, yh + 0.005, 0), color=INK)
    # rail and standards
    k.add('walnut', box(0.13, 0.026, 0.40, 0.004), at=(0, yh + 0.045, 0.01), grain='z')
    for s in (-1, 1):
        k.add('brass', box(0.010, 0.014, 0.39, 0.002, 1), at=(s * 0.052, yh + 0.063, 0.01), grain='z')
    cy = yh + 0.205
    for z, sz, t in ((-0.13, 0.27, 0.040), (0.15, 0.22, 0.030)):
        k.add('walnut', prism(rrect(sz, sz, 0.012, 3), t, 0.003, 1, holes=[rrect(sz - 0.055, sz - 0.055, 0.004, 2)]), at=(0, cy, z))
        for s in (-1, 1):
            k.add('brass', box(0.008, 0.20, 0.022, 0.002, 1), at=(s * (sz / 2 + 0.006), cy - 0.06, z))
            with k.frame(at=(s * (sz / 2 + 0.018), cy, z)):
                knurl(k, 0.016, 0.016, axis='x', n=16)
    # bellows
    n, z0, z1 = 9, -0.11, 0.135
    rings = []
    for i in range(2 * n + 1):
        t = i / (2 * n)
        q = (0.225 - 0.055 * t) - (0.022 if i % 2 else 0.0)
        rings.append([(x, cy + y, z0 + (z1 - z0) * t) for x, y in rrect(q, q, 0.012, 1)])
    k.add('leather', loft(rings, caps=False, sharp=20), color='#7a2238', uv='box', cull=False)
    # lens board, lens, ground glass, cloth
    k.add('walnut', box(0.165, 0.165, 0.012, 0.002, 1), at=(0, cy, 0.150))
    k.add('brass', lathe([(0.052, 0), (0.052, 0.008), (0.040, 0.012), (0.040, 0.050), (0.046, 0.054), (0.046, 0.092), (0.049, 0.096), (0.049, 0.104), (0.040, 0.104), (0.036, 0.085)], 32).rot(x=90), at=(0, cy, 0.156), uv='box')
    k.add('gloss', lathe([(0.0365, 0.086), (0.020, 0.095), (0, 0.098)], 24, sharp=80).rot(x=90), at=(0, cy, 0.156), color='#141a33', uv='box', cull=False)
    k.add('clear', plane(0.215, 0.215).rot(y=180), at=(0, cy, -0.148), color='#e6efe9', cull=False)
    P = []
    for i, u in enumerate(np.linspace(0, 1, 9)):       # dark cloth thrown over the back half
        row = []
        for v in np.linspace(-1, 1, 19):
            a = v * 1.0
            x = 0.150 * max(-1, min(1, a * 1.9)) * (1 + 0.10 * u)
            y = cy + 0.150 - max(0, abs(a) - 0.52) * (0.62 + 0.10 * math.sin(3 * u))
            row.append((x + 0.010 * math.sin(v * 17 + u * 2) * (abs(v) > 0.5), y + 0.004 * math.sin(v * 9) - 0.02 * u * u, 0.03 - 0.30 * u + 0.012 * math.sin(v * 13)))
        P.append(row)
    g = sheet(P, soft=True)
    k.add('velvet', g, color='#23202b', cull=False)
    k.add('velvet', sheet([[(x * 0.965, y - 0.006, z) for x, y, z in r] for r in P], soft=True).flip(), color='#8f2b48', cull=False)
    hw.cable(k, [(0.04, cy, 0.20), (0.10, cy - 0.10, 0.19), (0.13, cy - 0.22, 0.10), (0.15, cy - 0.34, 0.06)], 0.003, INK)
    k.add('brass', cyl(0.007, 0.05, seg=12), at=(0.15, cy - 0.365, 0.06))


# ───────────────────────────── 1086 paper background ─────────────────────────────

@landmark(1086, budget=14000)
def seamless(k: Kit) -> None:
    """Paper from a roll between two stands, down the wall and out over the floor (+Z). See PAPER in src/levels/sc108.ts."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.08
    y0, zb = k.y0, -d / 2
    col = k.accent(ORANGE)
    pw = w - 0.30
    yr, zr, R = y0 + h - 0.13, zb + 0.115, 0.066
    # The two flat sheets are solids of the level (exact baked light); the model has the sweep between them and the last
    # turn around the roll.
    r = 0.16
    zend = d / 2 - 0.04
    zp = zr + R
    k.add('paint', sheet([[(x, y0 + 0.006 + (r - 0.006) * (1 - math.sin(a)), zp + r * (1 - math.cos(a))) for x in np.linspace(-pw / 2, pw / 2, 13)] for a in np.linspace(0, math.pi / 2, 13)][::-1], soft=True), color=col, cull=False, uv='box', crevice=0)
    k.add('paint', cyl(R, pw, seg=30, axis='x', bevel=0.001), at=(0, yr, zr), color=col, uv='box')
    for s in (-1, 1):
        k.add('paint', cyl(R * 0.55, 0.004, seg=20, axis='x'), at=(s * (pw / 2 + 0.001), yr, zr), color='#a88a5c', uv='box')
        x = s * (w / 2 - 0.10)
        # stand: three sections, spread feet along the wall
        for a, b, rr in ((0.10, 1.25, 0.0175), (1.20, 2.25, 0.0145), (2.20, h - 0.13, 0.0115)):
            k.add('metal', cyl(rr, b - a, seg=16), at=(x, y0 + (a + b) / 2, zr), color='#c3c9cf', grain='y')
        for y in (1.22, 2.22):
            k.add('plastic', cyl(0.026, 0.055, seg=18, bevel=0.004), at=(x, y0 + y, zr), color=INK)
            k.add('plastic', cyl(0.013, 0.035, seg=12, axis='x', bevel=0.003), at=(x + s * 0.036, y0 + y, zr), color=PINK)
        for a in (0, 135, 225):
            c, q = math.cos(a * DEG), math.sin(a * DEG)
            ex = 0.085 if s * c > 0 else 0.34
            foot = (x + (0.085 if c > 0 else -0.34) * (1 if s > 0 else 1) * (1 if a == 0 else 0.7), y0 + 0.012, zr + (0 if a == 0 else math.copysign(0.10, q)))
            if s < 0:
                foot = (x - (foot[0] - x), foot[1], foot[2])
            k.add('metal', bar((x, y0 + 0.40, zr), foot, 0.018, 0.008, 0.002), color='#aab0b6')
            k.add('rubber', cyl(0.012, 0.022, seg=10, bevel=0.003), at=(foot[0], y0 + 0.011, foot[2]), color=INK)
        k.add('plastic', cyl(0.028, 0.045, seg=18, bevel=0.004), at=(x, y0 + 0.40, zr), color=INK)
        k.add('paint', box(0.030, 0.075, 0.06, 0.006), at=(x - s * 0.005, yr, zr), color=INK)
        # spring clamp that stops the roll
        with k.frame(at=(s * (pw / 2 - 0.14), yr + 0.02, zr + R * 0.8), rot=(-35, 0, 0)):
            k.add('gloss', box(0.030, 0.10, 0.012, 0.004), at=(0, 0.05, 0.012), rot=(14, 0, 0), color=PINK)
            k.add('gloss', box(0.030, 0.10, 0.012, 0.004), at=(0, 0.05, -0.012), rot=(-14, 0, 0), color=PINK)
            k.add('metal', cyl(0.007, 0.034, seg=10, axis='x'), color='#c9ced4')
        # tape on the floor
        k.add('paint', plane(0.05, 0.16, axis='y'), at=(s * (pw / 2 - 0.01), y0 + 0.0072, zend - 0.18), rot=(0, 8 * s, 0), color=CREAM, uv='box', cull=False)
    k.add('metal', cyl(0.014, w - 0.20, seg=14, axis='x'), at=(0, yr, zr), color='#c3c9cf', grain='x')
    # chain to pull it down
    x = w / 2 - 0.175
    k.add('plastic', tube([(x, yr, zr + 0.05), (x, yr - 0.7, zr + 0.055), (x, yr - 1.35, zr + 0.05), (x + 0.012, yr - 1.38, zr + 0.03), (x, yr - 1.35, zr + 0.01), (x, yr - 0.7, zr + 0.008), (x, yr, zr + 0.01)], 0.0028, 6, smooth=2, caps=None), color=CREAM, crevice=0)


# ───────────────────────────── 1087 pencil ─────────────────────────────

@landmark(1087, budget=6000)
def pencil(k: Kit) -> None:
    """Leans on the wall (-Z), point up."""
    L = k.h - 0.02
    k.gap = 0.08
    a = math.atan2(k.d - 0.26, L)
    R = 0.115
    col = k.accent(COBALT)
    with k.frame(at=(0, k.y0, k.d / 2 - 0.135), rot=(-a / DEG, 0, 0)):
        L = L / math.cos(a) - 0.03
        with k.frame(at=(0, 0.02, 0), rot=(0, 30, 0)):
            six = lambda r, y: [(r * math.cos(-(i + 0.5) * TAU / 6), y, r * math.sin(-(i + 0.5) * TAU / 6)) for i in range(6)]
            # rubber, ferrule, barrel, cut cone, lead
            k.add('rubber', lathe([(0, 0.0), (0.085, 0.0), (0.100, 0.012), (0.106, 0.03), (0.106, 0.20), (0, 0.20)], 32), color='#ef8fb8')
            pr = [(0.108, 0.185)]
            for i in range(4):
                y = 0.20 + 0.036 * i
                pr += [(0.114, y), (0.114, y + 0.018), (0.108, y + 0.024), (0.108, y + 0.032)]
            pr += [(0.114, 0.36), (0.116, 0.42), (0.100, 0.424)]
            k.add('brass', lathe(pr, 36, sharp=30), uv='box')
            yc = L - 0.46
            n = 8
            k.add('gloss', loft([six(R * 1.08, 0.42 + (yc + 0.03 - 0.42) * i / n) for i in range(n + 1)], sharp=25), color=col, uv='box')
            k.add('gloss', loft([six(R * 1.088, y) for y in (0.50, 0.56)], sharp=25), color=CREAM, uv='box')
            k.add('gloss', loft([six(R * 1.088, y) for y in (0.60, 0.62)], sharp=25), color=PINK, uv='box')
            # scalloped edge of the sharpened end: the cone cuts the hexagon
            m = 48
            rim = []
            for i in range(m):
                t = -TAU * i / m
                f = ((t / (TAU / 6)) % 1.0 - 0.5) * (TAU / 6)
                rf = R * 1.08 * math.cos(math.pi / 6) / math.cos(f)
                rim.append((rf, t))
            slope = (0.46 - 0.03) / (R * 1.08)
            base = [(r * 1.001 * math.cos(t), L - 0.03 - r * slope - 0.012, r * 1.001 * math.sin(t)) for r, t in rim]
            r1 = 0.030
            tip = [(r1 * math.cos(t), L - 0.03 - r1 * slope, r1 * math.sin(t)) for _, t in rim]
            k.add('birch', loft([base, [tuple(np.add(np.multiply(b, 0.5), np.multiply(c, 0.5))) for b, c in zip(base, tip)], tip], caps=False, sharp=60), color='#f0d9b4', uv='box', cull=False)
            k.add('gloss', lathe([(r1, L - 0.03 - r1 * slope - 0.002), (0.012, L - 0.035), (0.007, L - 0.022), (0, L - 0.020)], 24), color='#23252e', uv='box')
        # foil stamping on the face towards the room
        zf = R * 1.08 * math.cos(math.pi / 6) + 0.0006
        words(k, '2B OR NOT 2B', 0.105, at=(0, 1.18, zf), rot=(0, 0, 90), color='#f0d894', weight=0.18, fit=1.05)
        words(k, 'PARALLAX & PARTNERS', 0.045, at=(0, 2.12, zf), rot=(0, 0, 90), color='#f0d894', weight=0.16, fit=0.6)


# ───────────────────────────── 1088 halo ─────────────────────────────

def smoked_sheet(k: Kit) -> None:
    """One sheet of clear smoked glass in the middle of the box, ground edges, and at chest height a row of frosted spots
    against walking into it."""
    w, h = k.w, k.h
    k.add('clear', plane(w, h), color='#120d10', uv='box', cull=False, crevice=0)
    y = k.y0 + 1.36
    if w > 0.5:
        n = max(1, round((w - 0.14) / 0.17))
        spot = join([disc(0.021, 14, 'z').move(x=(i - (n - 1) / 2) * (w - 0.14) / n, y=y) for i in range(n)])
        k.add('frost', spot, at=(0, 0, 0.0022), color='#e9dcd6', cull=False, crevice=0)


@landmark(1088, budget=8000)
def halo(k: Kit) -> None:
    """Back on the wall (-Z). The box reaches from the floor to the top of the circle. A box thinner than 2 cm is a sheet of
    smoked glass instead."""
    if k.d < 0.02:
        smoked_sheet(k)
        return
    R, zb = k.w / 2 - 0.022, -k.d / 2
    cy = k.h / 2 - 0.022 - R
    lim = math.degrees(math.asin((cy - k.y0) / R))
    n = 88
    ang = np.linspace(-lim, 180 + lim, n + 1)

    def run(slot, sec, color):
        P = [[((R + r) * math.cos(a * DEG), max(k.y0, cy + (R + r) * math.sin(a * DEG)), zb + z) for r, z in sec] for a in ang]
        g = loft(P, caps=False, closed_ring=False, sharp=30)
        fn, _ = g.face_normals()
        k.add(slot, g.flip() if fn[:, 2].sum() < 0 else g, color=color, uv='box', cull=False, crevice=0)
    e, d = 0.022, k.d - 0.004
    run('metal', [(e, 0), (e, d), (0.012, d), (0.012, d * 0.55)], '#5d4a3a')
    run('metal', [(-0.012, d * 0.55), (-0.012, d), (-e, d), (-e, 0)], '#5d4a3a')
    run('glow', [(0.0118, d * 0.62), (0.006, d * 0.80), (-0.006, d * 0.80), (-0.0118, d * 0.62)], (1.5, 1.08, 0.70))
    for a in ang[4::10]:                                    # clips
        with k.frame(at=(R * math.cos(a * DEG), cy + R * math.sin(a * DEG), zb + d), rot=(0, 0, a)):
            k.add('metal', box(0.052, 0.018, 0.005, 0.001, 1), color='#6d5846', crevice=0)
    k.tuck('metal', 'glow', margin=0.001)


# ───────────────────────────── 1089 photo umbrella ─────────────────────────────

@landmark(1089, budget=7000)
def umbrella(k: Kit) -> None:
    k.gap = 0.12
    w, h, d = k.w, k.h, k.d
    y0 = k.y0
    R = w / 2 - 0.02
    yc, zc = y0 + h - R * 0.98, -d / 2 + 0.10
    # stand
    for i in range(3):
        a = (90 + 120 * i) * DEG
        foot = (0.40 * math.cos(a), y0 + 0.012, 0.40 * math.sin(a) - 0.02)
        k.add('metal', bar((0, y0 + 0.46, 0), foot, 0.018, 0.008, 0.002), color='#aab0b6')
        k.add('rubber', cyl(0.012, 0.024, seg=10, bevel=0.003), at=(foot[0], y0 + 0.012, foot[2]), color=INK)
    k.add('metal', cyl(0.0165, yc - y0 - 0.30, seg=16), at=(0, y0 + 0.16 + (yc - y0 - 0.30) / 2, 0), color='#c3c9cf', grain='y')
    k.add('metal', cyl(0.0125, 0.36, seg=14), at=(0, yc - 0.24, 0), color='#d7dbe0', grain='y')
    for y in (y0 + 0.46, yc - 0.32):
        k.add('plastic', cyl(0.027, 0.05, seg=18, bevel=0.004), at=(0, y, 0), color=INK)
    k.add('plastic', cyl(0.013, 0.036, seg=12, axis='x', bevel=0.003), at=(0.036, yc - 0.32, 0), color=PINK)
    # tilting head, flash that fires into the umbrella
    k.add('plastic', box(0.05, 0.085, 0.06, 0.008), at=(0, yc - 0.045, 0), color=INK)
    k.add('plastic', box(0.105, 0.13, 0.20, 0.016), at=(0, yc + 0.075, 0.10), color='#24272d')
    k.add('metal', cyl(0.050, 0.045, 0.062, seg=28, axis='z').rot(y=180), at=(0, yc + 0.075, -0.022), color='#c9ced4', cull=False)
    k.add('gloss', box(0.075, 0.034, 0.003, 0.001, 1), at=(0, yc + 0.09, 0.2015), color='#3b6d5e')
    with k.frame(at=(0, yc, zc)):
        # canopy: eight gores, hollow between the ribs
        n, m, depth = 8, 6, 0.24
        P, Q = [], []
        for j in range(m + 1):
            t = j / m
            row, back = [], []
            for i in range(n * 4 + 1):
                a = TAU * i / (n * 4) + TAU / 16
                f = abs(((i / 4) % 1.0) - 0.5) * 2                   # 1 on a rib, 0 between two
                r_ = R * t * (1 - 0.085 * (1 - f * f) * t * t)
                z = depth * t * t * 0.92 - 0.02 * (1 - f * f) * t * (1 - t)
                row.append((r_ * math.cos(a), r_ * math.sin(a), z))
                back.append((r_ * 1.004 * math.cos(a), r_ * 1.004 * math.sin(a), z - 0.004))
            P.append(row)
            Q.append(back)
        g, b = sheet(P, soft=True), sheet(Q, soft=True)
        front = lambda q, s: q if q.face_normals()[0][:, 2].sum() * s > 0 else q.flip()
        # satin with a flash behind it: a lamp of its own, an even white
        k.add('glow', front(g, 1), color=(0.62, 0.59, 0.53), vcol=lambda P, N: 0.55 + 1.25 * np.exp(-(P[:, 0] ** 2 + (P[:, 1] - yc) ** 2) / (0.42 * R) ** 2), cull=False, crevice=0)
        k.add('fabric', front(b, -1), color=k.accent(COBALT), cull=False, uv='box')
        for i in range(n):
            a = TAU * i / n + TAU / 16
            c, q = math.cos(a), math.sin(a)
            rib = [(R * t * c, R * t * q, depth * t * t * 0.92 + 0.006) for t in np.linspace(0.02, 1.0, 6)]
            k.add('metal', tube(rib, 0.0022, 6, smooth=0, caps=None), color='#9aa0a6')
            k.add('metal', rod((0, 0, 0.22), rib[3], 0.0018, 6), color='#9aa0a6')
            k.add('plastic', sphere(0.006, 8, 5), at=rib[-1], color=PINK)
        k.add('metal', cyl(0.0042, 0.40, seg=10, axis='z'), at=(0, 0, 0.185), color='#c9ced4')
        k.add('plastic', cyl(0.012, 0.03, seg=12, axis='z', bevel=0.002), at=(0, 0, 0.22), color=INK)
        k.add('plastic', cyl(0.009, 0.05, 0.004, seg=10, axis='z').rot(y=180), at=(0, 0, -0.028), color=INK)
    # sand bag over one leg
    k.add('fabric', box(0.16, 0.11, 0.09, 0.03, 3), at=(0.0, y0 + 0.17, 0.225), rot=(24, 0, 0), color=ORANGE)
