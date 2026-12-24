"""SC-110, the atrium.

    1100  "To scale": ten things of ten sizes and the house mark, hung under the glass roof. From one spot behind the
          gate everything is the same size and stands in a ring round the mark; from anywhere else it is a giant duck
    1101  gridshell: barrel of white steel tubes on box ribs with cast feet, between the piers of the atrium (two halves)
    1102  the decorative escalator: steps, combs, glass balustrades, clad truss with lettering
    1103  key rack of the reception: 110 pigeonholes, one per ticket
    1104  bellhop's cart with other people's baggage
    1105  hanging garden, trough with ivy and pothos (any size); below 1.2 m of height: planting for a planter · 1106 in flower
    1107  banner, every letter larger than the one before: SCOPE · in a box deeper than 0.145 m: CREEP · narrower than 1 m: a drape for a
          window of eight metres (the one of kinds/dressing.py is made for rooms and has six times the triangles)
    1108  the tree of the ground floor: low fork, wide crown to walk under, a trunk with bark and buttresses
    1109  the investigation: who added this to the scope?

1100 to 1102 are drawn in world coordinates of the level (see the box centres below).
"""
from __future__ import annotations

import math

import numpy as np

from kinds._lettering import lettering, width
from kinds.greenery import IVY, POTHOS, Leaves, _bed, cards, crown_points, dress_twigs, fern, grass_tuft, green, grow, limbs, set_of, vine
from kinds.machines import dense
from kinds.story import _prop_shapes
from kit import *
from kit.color import Color
from kit.core import Part
from kit.geo import TAU, catmull, fillet
from landmarks import landmark

WHITE_STEEL = '#eceae2'
INK = '#1d2426'
TEAL = '#1f7a74'
CORAL = '#e0694f'
OCHRE = '#dca03a'
WIRE = '#737b80'
CREAM = '#f1e8d4'


#: the light is stored per vertex: src/lighting/tessellate.ts halves every edge longer than 0.48 m, and turns the two long triangles of a
#: thin bar into twenty-seven on the way. Bars that are cut before cost a quarter
CUT = 0.45


def V(*a) -> np.ndarray:
    return np.array(a, float)


def _steps(a, b) -> list:
    """Points from a to b, b not included, no further apart than CUT."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    n = max(1, math.ceil(float(np.linalg.norm(b - a)) / CUT))
    return [tuple(a + (b - a) * j / n) for j in range(n)]


def wire(a, b, r: float, seg: int) -> Geo:
    """Straight round bar, cable or strut from a to b."""
    return tube([*_steps(a, b), tuple(b)], r, seg, smooth=0)


def pins(k: Kit, slot, P, N, U, color, size=0.002) -> None:
    """Where two colours meet in one place the level-of-detail builder (src/render/lod.ts) keeps the vertices. So every corner of a print
    gets a splinter of the opposite colour that faces the ground and is never seen, and letters stay letters at every distance.
    Splinters and not a second copy of the letters: a copy would keep the light from the plate behind it and leave smears."""
    i = np.unique(np.round(P, 5), axis=0, return_index=True)[1]
    P, N, U = P[i], N[i], U[i]
    e = np.cross(N, np.where(np.abs(N[:, 1:2]) < 0.8, [[0.0, 1.0, 0.0]], [[1.0, 0.0, 0.0]]))
    e /= np.linalg.norm(e, axis=1, keepdims=True)
    f = np.cross(N, e)
    n = len(P)
    Q = np.stack([P, P + f * size, P + e * size], 1).reshape(-1, 3)
    c = np.tile(np.array(lin(INK if float(sum(color)) > 0.6 else CREAM).rgb), (3 * n, 1))
    k.parts.append(Part(slot, Q, np.repeat(-N, 3, 0), np.repeat(U, 3, 0), c, False, np.arange(3 * n).reshape(-1, 3), False, 0))


def ink(k: Kit, g: Geo, at=(0, 0, 0), rot=(0, 0, 0), color: Col = INK) -> None:
    """Flat print (see `pins`)."""
    k.add('paint', g, at, rot, color, uv='box', cull=False, crevice=0)
    p = k.parts[-1]
    pins(k, 'paint', p.P, p.N, p.U, lin(color).rgb)


def printed(k: Kit, s: str, h: float, at=(0, 0, 0), rot=(0, 0, 0), color: Col = INK, lift=0.002, fit=None, weight=0.18, align='center', seg=2, small=False) -> None:
    """`small`: only read from close by, so it needs no pins."""
    if fit:
        h = min(h, h * fit / max(1e-6, width(s, h, weight)))
    g = lettering(s, h, weight, seg=seg, align=align).move(z=lift)
    if small:
        k.add('paint', g, at, rot, color, uv='box', cull=False, crevice=0)
    else:
        ink(k, g, at, rot, color)


def raise_print(k: Kit, since: int, lift: float, least=0.45) -> None:
    """The artwork of kinds/story.py lies half a millimetre off its ground: right for a thing in the hand, too little for one of three
    metres seen from thirty. Lifts all print added after part `since` and pins it (see `pins`)."""
    for p in list(k.parts[since:]):
        if p.crevice == 0 and p.slot in ('paint', 'gloss') and len(p.T) < 900:
            p.P = p.P + p.N * lift
            if np.ptp(p.P, axis=0).max() > least:      # the small print may go
                pins(k, p.slot, p.P, p.N, p.U, p.C.mean(0))


# ═════════════════════════════ 1100 to scale ═════════════════════════════

def _cone(k: Kit, n0: int, s: float) -> None:
    """The traffic cone of kinds/story.py has sleeves for stripes, five millimetres proud: at twenty metres the simplified cone comes
    through them. Here the stripes are cut into the cone itself, and their edges stay on every level of detail."""
    col = next(p.C[0] for p in k.parts[n0:] if p.slot == 'rubber' and p.C[0][0] > 0.4)
    k.parts[n0:] = [p for p in k.parts[n0:] if not (p.slot == 'rubber' and p.C[0][0] > 0.4 or p.slot == 'paint' and p.crevice)]
    f = lambda y: s * (0.262 - (y + 0.435) * 0.218)
    ys = (-0.437, -0.150, 0.010, 0.130, 0.250, 0.455)
    for i, (a, b) in enumerate(zip(ys, ys[1:])):
        k.add('rubber', lathe([(f(a), a * s), (f(b), b * s)], 24), color='#e9eaea' if i % 2 else Color(tuple(float(x) for x in col)), cull=False)
    t = f(0.455)
    k.add('rubber', lathe([(t, 0.455 * s), (t + s * 0.010, 0.464 * s), (t + s * 0.010, 0.486 * s), (t - s * 0.004, 0.496 * s), (t - s * 0.012, 0.44 * s)], 24, sharp=50), color=Color(tuple(float(x) for x in col)), cull=False)


EYE = V(0, 1.6, -13.0)          # eyes of somebody who has just walked through the gate
PITCH, RING, APP = 44 * DEG, 16 * DEG, 0.118
AXIS = V(0, math.sin(PITCH), -math.cos(PITCH))
RIGHT, UP = V(1, 0, 0), V(0, math.cos(PITCH), math.sin(PITCH))
#: thing (see _prop_shapes), degrees clockwise from the top, distance from the eye. (The crate keeps its distance from the deck: at the
#: height of the eyes up there it looked like the answer to the plate)
THINGS = ((9, 18, 16.5, 18), (3, 54, 23.5, -34), (7, 90, 12.6, 0), (0, 126, 17.0, -24), (8, 162, 17.1, 10),
          (5, 198, 19.2, 14), (6, 234, 17.0, 26), (1, 270, 22.8, -30), (2, 306, 12.9, 12), (4, 342, 9.9, -12))
WITH_MARK = (0, 4, 6, 9)
MOBILE_C = V(0, 18.3, -24.4)    # centre of the box, 16 × 19.4 × 14.4
ROOF = 27.99


@landmark(1100, budget=25000, hangs=True)
def to_scale(k: Kit) -> None:
    """In two halves, because a model may have 25 000 triangles: the box of 14.4 m depth holds the house mark and four things, the one
    of 14.5 m (same centre) the other six."""
    k.gap = 3.6
    mark = k.d < 14.45
    with k.frame(at=tuple(-MOBILE_C)):
        for i, th, t, yaw in THINGS:
            if (i in WITH_MARK) != mark:
                continue
            a = th * DEG
            d = AXIS * math.cos(RING) + math.sin(RING) * (RIGHT * math.sin(a) + UP * math.cos(a))
            p, s = EYE + d * t, APP * t
            face = math.degrees(math.atan2(EYE[0] - p[0], EYE[2] - p[2]))
            with k.frame(at=tuple(p), rot=(0, face + yaw * 0.6, 0)):
                n0 = len(k.parts)
                top = _prop_shapes(k, i, s)
                raise_print(k, n0, 0.002 + 0.003 * s, 0.0 if i == 2 else 0.45)      # the ball keeps its eyes
                if i == 8:
                    _cone(k, n0, s)
                    for q, w_ in enumerate(('MIND', 'YOUR', 'HEAD')):
                        ink(k, lettering(w_, s * 0.155, 0.22).move(z=0.006), (0, -s * 0.5, s * 0.205 - s * 0.205 * q), (90, 0, 0), '#f1ece0')
                k.add('metal', cyl(0.05 + s * 0.02, 0.03, seg=14, bevel=0.006), at=(0, top + 0.012, 0), color='#c9ced4')
                k.add('metal', torus(0.075, 0.016, 10, 4).rot(x=90), at=(0, top + 0.09, 0), color='#c9ced4')
            k.add('metal', wire((p[0], p[1] + top + 0.15, p[2]), (p[0], ROOF, p[2]), 0.012, 3), color=WIRE, crevice=0)
            with k.frame(at=(p[0], ROOF - 0.05, p[2])):
                k.add('paint', cyl(0.09, 0.10, seg=12, bevel=0.01), color=WHITE_STEEL)
        for p_ in k.parts:              # the ruler is oak here: one texture set less for the level
            if p_.slot == 'birch':
                p_.slot = 'oak'
        if not mark:
            return
        # the house mark: two equal squares, one behind the other. Perspective does the rest
        S, d1, d2 = 3.4, 12.4, 21.5
        q = lambda dist, x, y: tuple(EYE + AXIS * dist + RIGHT * x + UP * y)
        R = [p_ for a, b in zip(rrect(S, S, 0.16, 3), rrect(S, S, 0.16, 3)[1:] + rrect(S, S, 0.16, 3)[:1]) for p_ in _steps(a, b)]
        for dist, c, w in ((d1, TEAL, 0.17), (d2, CORAL, 0.17)):
            P = [q(dist, x, y) for x, y in R]
            k.add('paint', sweep(rrect(w, 0.11, 0.012, 1), P, closed=True, up=tuple(AXIS)), color=c)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    e = V(*q(dist, sx * (S / 2 - 0.02), sy * (S / 2 - 0.02)))
                    k.add('metal', cyl(0.05, 0.26, seg=10, bevel=0.01).align(AXIS, e), color='#c9ced4')
                e = V(*q(dist, sx * (S / 2), S / 2))
                k.add('metal', wire((e[0], e[1] + 0.05, e[2]), (e[0], ROOF, e[2]), 0.012, 3), color=WIRE, crevice=0)
        for sx in (-1, 1):
            for sy in (-1, 1):
                a, b = V(*q(d1, sx * S / 2, sy * S / 2)), V(*q(d2, sx * S / 2, sy * S / 2))
                k.add('paint', wire(a, b, 0.042, 6), color=WHITE_STEEL)
        # one opinion on the front, the other one on the back
        M = np.stack([RIGHT, UP, -AXIS], 1)
        with k.frame(at=q(d2 - 0.02, 0, 0), m3=M):
            for y, a_, b_, h in ((0.24, 'ACTUAL', 'NOT TO', 0.40), (-0.36, 'SIZE', 'SCALE', 0.40)):
                ink(k, lettering(a_, h, 0.2).move(z=0.028), (0, y, 0), color=INK)
                ink(k, lettering(b_, h, 0.2).move(z=0.028), (0, y, 0), (0, 180, 0), CORAL)
            for y in (0.02, 0.46, -0.58):
                k.add('metal', rod((-S / 2 + 0.05, y, 0), (S / 2 - 0.05, y, 0), 0.012, 6), color='#c9ced4')
            k.add('paint', box(2.7, 1.36, 0.03, 0.01, 1), at=(0, -0.06, 0), color='#f1ece0')


# ═════════════════════════════ 1101 gridshell ═════════════════════════════

VAULT_S, VAULT_N = V(0, 24.45, -22.25), V(0, 24.45, -41.1)  # two halves, 22 × 6.4 × 20.4 and 18.1; they meet at the fifth rib
Y_SPRING, RISE = 22.25, 5.15
RIBS = (-12.32, -17.16, -22.12, -27.08, -32.16, -36.53, -41.02, -45.51, -49.88)


def _shell(n: int, half=10.86):
    """n + 1 points at equal distances along the section, and the direction out of the vault."""
    f = np.linspace(0, math.pi, 400)
    P = np.stack([-np.cos(f) * half, Y_SPRING + np.sin(f) * RISE], 1)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    s = np.linspace(0, L[-1], n + 1)
    p = np.stack([np.interp(s, L, P[:, 0]), np.interp(s, L, P[:, 1])], 1)
    nn = np.stack([p[:, 0] / half ** 2, (p[:, 1] - Y_SPRING) / RISE ** 2 + 1e-6], 1)
    return p, nn / np.linalg.norm(nn, axis=1)[:, None]


@landmark(1101, budget=25000, hangs=True)
def gridshell(k: Kit) -> None:
    k.gap = 0.6
    col = k.accent(WHITE_STEEL)
    south = k.d > 19
    RB = RIBS[:5] if south else RIBS[4:]            # the bays of this half
    with k.frame(at=tuple(-(VAULT_S if south else VAULT_N))):
        # box ribs with flanges, tapering toward the crown
        sec = [(-0.11, -0.17), (0.11, -0.17), (0.11, -0.135), (0.065, -0.135), (0.065, 0.17), (-0.065, 0.17), (-0.065, -0.135), (-0.11, -0.135)]
        p, nn = _shell(58)
        for z in RB if south else RB[1:]:
            P = [(x - q[0] * 0.16, y - q[1] * 0.16, z) for (x, y), q in zip(p, nn)]
            k.add('paint', sweep(sec, P, up=(nn[0][0], nn[0][1], 0), sharp=30), color=col, uv='box')
            for sx in (-1, 1):      # cast foot, pin and wall plate
                with k.frame(at=(sx * 10.72, Y_SPRING - 0.02, z)):
                    k.add('paint', box(0.10, 0.92, 0.46, 0.012, 1), at=(sx * 0.23, -0.36, 0), color=col.shade(0.96))
                    k.add('paint', prism([(-0.17, 0.05), (0.17, 0.05), (0.20, -0.62), (0.10, -0.62)] if sx > 0 else [(-0.17, 0.05), (0.17, 0.05), (-0.10, -0.62), (-0.20, -0.62)], 0.05, 0.006, 1), at=(0, -0.10, 0.11), color=col.shade(0.96))
                    k.add('paint', prism([(-0.17, 0.05), (0.17, 0.05), (0.20, -0.62), (0.10, -0.62)] if sx > 0 else [(-0.17, 0.05), (0.17, 0.05), (-0.10, -0.62), (-0.20, -0.62)], 0.05, 0.006, 1), at=(0, -0.10, -0.11), color=col.shade(0.96))
                    k.add('metal', cyl(0.075, 0.34, seg=16, bevel=0.012, axis='z'), at=(0, -0.10, 0), color='#c3c8cc')
                    for sy in (-0.70, -0.04):
                        for sz in (-0.17, 0.17):
                            k.add('metal', cyl(0.028, 0.03, seg=6, axis='x'), at=(sx * 0.165, sy, sz), color='#c3c8cc')
        # lamellas: a net of diamonds, one and a half metres from node to node
        n = 16
        q, qn = _shell(n)
        zs = []
        for a, b in zip(RIBS[:-1], RIBS[1:]):
            zs += [a + (b - a) * j / 3 for j in range(3)]
        zs.append(RIBS[-1])
        J = range(0, 12) if south else range(12, 24)
        gs = []
        for i in range(n):
            for j in J:
                (a, b) = ((i, j), (i + 1, j + 1)) if (i + j) % 2 == 0 else ((i, j + 1), (i + 1, j))
                A, B = V(*q[a[0]], zs[a[1]]), V(*q[b[0]], zs[b[1]])
                gs.append(dense(cyl(0.056, float(np.linalg.norm(B - A)), seg=6, caps='none'), CUT, 'y').align(B - A, (A + B) / 2))
        k.add('paint', join(gs), color=col, cull=False)
        # cast nodes with a cap screw
        gn = []
        for i in range(1, n):
            for j in J:
                if (i + j) % 2 == 0 and j % 3:
                    gn.append(lathe([(0.0, -0.085), (0.115, -0.055), (0.125, 0.045)], 6, sharp=80).align((qn[i][0], qn[i][1], 0), V(*q[i], zs[j])))
        k.add('paint', join(gn), color=col.shade(0.97), cull=False)
        # ridge and haunch purlins
        for i in (3, 8, 13):
            k.add('paint', wire((*(q[i] + qn[i] * 0.1), RB[0]), (*(q[i] + qn[i] * 0.1), RB[-1]), 0.07, 6), color=col)
        # edge beams on the walls
        for sx in (-1, 1):
            a, b = RB[0], RB[-1]
            k.add('paint', dense(box(0.12, 0.30, a - b), CUT, 'z'), at=(sx * 10.92, Y_SPRING + 0.05, (a + b) / 2), color=col.shade(0.96))


# ═════════════════════════════ 1102 the decorative escalator ═════════════════════════════

ESC_C = V(0, 2.745, -17.735)    # 3.3 × 5.49 × 9.66
Z0, Z1, H1 = -13.4, -22.0, 4.5


#: dark bronze under the glass
SKIRT = '#4a423a'


def _between(poly, t_of, t: float, sg: int) -> list:
    """The part of a convex polygon where sg · (t_of(p) − t) ≥ 0."""
    out = []
    for p, q in zip(poly, [*poly[1:], *poly[:1]]):
        a, b = sg * (t_of(*p) - t), sg * (t_of(*q) - t)
        if a >= 0:
            out.append(p)
        if a * b < 0:
            f = a / (a - b)
            out.append((p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f))
    return out


@landmark(1102, budget=25000, hangs=True)
def escalator(k: Kit) -> None:
    k.gap = 0.3
    k.overflow = [0.03] * 6
    clad = k.accent('#f0ede4')
    sl = H1 / (Z0 - Z1)
    ang = math.degrees(math.atan(sl))
    yat = lambda z: (Z0 - z) * sl
    n, W = 22, 2.94
    run, rise = (Z0 - Z1) / n, H1 / n
    c, s = math.cos(ang * DEG), math.sin(ang * DEG)
    with k.frame(at=tuple(-ESC_C)):
        # the steps themselves are solids of the level (their light is exact there); here is what is painted on them
        for i in range(n):
            z, y = Z0 - run * i, rise * i
            k.add('paint', dense(plane(W, 0.034), 0.5, 'x'), at=(0, y + 0.004, z - 0.017), rot=(-90, 0, 0), color='#e6b422', cull=False, crevice=0)
            for sx in (-1, 1):
                k.add('paint', plane(0.05, run - 0.03), at=(sx * (W / 2 - 0.025), y + 0.004, z - run / 2 + 0.015), rot=(-90, 0, 0), color='#e6b422', cull=False, crevice=0)
            k.add('paint', dense(plane(W, 0.026), 0.5, 'x'), at=(0, y + 0.003, z - run + 0.013), rot=(-90, 0, 0), color='#23282a', cull=False, crevice=0)
        # nobody looks through the joints between the steps
        za = Z0 - (rise + 0.05) / sl
        k.add('paint', dense(plane(W + 0.12, math.hypot(za - Z1, yat(Z1) - yat(za))), 0.6, 'xy').rot(x=ang - 90), at=(0, (yat(za) + yat(Z1)) / 2 - rise - 0.03, (za + Z1) / 2), color='#191c1d', cull=False, crevice=0)
        # combs and floor plates
        for z, y, sg in ((Z0 + 0.225, 0.004, 1), (Z1 - 0.225, H1 + 0.004, -1)):
            k.add('metal', box(3.3, 0.006, 0.44), at=(0, y, z), color='#aab1b5', grain='x')
            k.add('paint', box(W, 0.0022, 0.05), at=(0, y + 0.004, z - sg * 0.19), color='#e6b422', cull=False)
            with k.frame(at=(0, y + 0.0032, z), rot=(-90, 0, 0)):
                printed(k, 'PLEASE WALK' if sg > 0 else 'YOU DID THAT YOURSELF', 0.085, color='#4a5256', lift=0.0012)
        for sx in (-1, 1):
            X = sx * 1.56
            # skirt, inner deck, light line above the steps
            along = lambda dy, z0=Z0 + 0.02, z1=Z1 - 0.05, st=0.25: [(X, yat(z) + dy, z) for z in np.linspace(z0, z1, max(2, round((z0 - z1) / st)))]
            k.add('paint', sweep([(-0.045, -0.13), (0.045, -0.13), (0.045, 0.20), (-0.045, 0.20)], along(0, Z0 - 0.25), up=(0, 1, 0)), color=SKIRT)
            k.add('glow', sweep(rrect(0.012, 0.018), [(X - sx * 0.05, y, z) for _, y, z in along(0.165)], up=(0, 1, 0), caps=False), color=(1.5, 1.12, 0.72), cull=False)
            # glass, in panes of 1.2 m with their clamps
            np_ = 7
            zz = np.linspace(Z0 - 0.12, Z1 + 0.10, np_ + 1)
            for a, b in zip(zz[:-1], zz[1:]):
                a, b = a - 0.012, b + 0.012
                o = [(a, yat(a) + 0.18), (b, yat(b) + 0.18), (b, yat(b) + 0.92), (a, yat(a) + 0.92)]
                g = Geo([(-0.008, y, z) for z, y in o] + [(0.008, y, z) for z, y in o], [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
                k.add('clear', g, at=(X, 0, 0), color='#bfd6cf', cull=False)
                for z in (a - 0.12, b + 0.12):
                    k.add('metal', box(0.045, 0.09, 0.07, 0.004, 1), at=(X, yat(z) + 0.215, z), rot=(ang, 0, 0), color='#aab1b5')
            # handrail: rubber on a steel guide, rounded newels at both ends
            top = 0.95
            r = 0.30
            foot = [(X, 0.16, Z0 + 0.02)] + [(X, yat(Z0) + top - r + r * math.sin(a * DEG), Z0 + 0.02 - r + r * math.cos(a * DEG) + 0.0) for a in (0, 30, 60, 90)]
            foot = [(x, y, z + 0.30) for x, y, z in foot]
            head = [(X, yat(Z1) + top + 0.02, Z1 - 0.05)] + [(X, H1 + top - r + r * math.sin(a * DEG) + 0.02, Z1 - 0.20 - r * math.cos(a * DEG)) for a in (90, 60, 30, 0)] + [(X, H1 + 0.16, Z1 - 0.50)]
            path = foot + [(X, yat(z) + top, z) for z in np.linspace(Z0 - 0.35, Z1 + 0.3, 9)] + head
            path = fillet(path, 0.10, 3)
            k.add('metal', sweep(rrect(0.045, 0.03, 0.004, 1), [(x, y - 0.022, z) for x, y, z in path], up=(1, 0, 0)), color='#b9bfc2')
            k.add('rubber', sweep(rrect(0.036, 0.085, 0.016, 1), path, up=(1, 0, 0)), color='#1b1d1e')
            # newel foot
            k.add('paint', box(0.10, 0.20, 0.66, 0.012, 2), at=(X, 0.10, Z0 + 0.01), color=SKIRT)
            k.add('paint', box(0.10, 0.18, 0.56, 0.012, 2), at=(X, H1 + 0.09, Z1 - 0.28), color=SKIRT)
            # cladding of the truss: panels with open joints square to the slope, and only where the lettering has a gap; big letters
            D, word, hh, wt = 0.94, 'STRICTLY DECORATIVE', 0.42, 0.2
            hh = min(hh, hh * 5.7 / width(word, hh, wt))
            zt, yt = -18.95, yat(-18.95) - 0.505
            t_of = lambda z, y: (Z0 - z) * c + y * s
            full = width(word, hh, wt)
            gaps = []
            for i in range(1, len(word)):       # middle of the gap behind letter i, metres from the middle of the line
                x0_ = width(word[:i], hh, wt)
                x1_ = full - width(word[i:], hh, wt)
                gaps.append(t_of(zt, yt) + sx * ((x0_ + x1_) / 2 - full / 2))
            base = [(Z0 - 0.094 / sl, 0.004), (Z0 - (D + 0.004) / sl, 0.004), (Z1, H1 - D), (Z1, H1 - 0.09)]
            t0, t1 = min(t_of(*q) for q in base), max(t_of(*q) for q in base)
            cuts = [t0 - 1]
            for q in range(1, 8):
                want = t0 + (t1 - t0) * q / 8
                near = min(gaps, key=lambda g: abs(g - want))
                cuts.append(near if min(gaps) - 0.3 < want < max(gaps) + 0.3 else want)
            cuts = sorted(set(cuts)) + [t1 + 1]
            for a, b in zip(cuts[:-1], cuts[1:]):
                q = _between(_between(base, t_of, a + 0.005, 1), t_of, b - 0.005, -1)
                if len(q) > 2:
                    k.add('paint', dense(prism(q, 0.022, 0.003, 1).rot(y=-90), 0.45, 'z'), at=(sx * 1.625, 0, 0), color=clad, uv='box')
            # letters follow the slope
            with k.frame(at=(sx * 1.638, yt, zt), rot=(0, 90 * sx, 0)):
                with k.frame(rot=(0, 0, ang * sx)):
                    printed(k, word, hh, color=TEAL if sx > 0 else CORAL, lift=0.003, weight=wt, seg=6)
        # underside: oak boards between two dark rails, one line of light
        zb = Z0 - D / sl
        L = math.hypot(zb - Z1, H1 - D)
        with k.frame(at=(0, (H1 - D) / 2, (zb + Z1) / 2), rot=(ang, 0, 0)):
            nb = 14
            for i in range(nb):
                x = -1.5 + 3.0 * (i + 0.5) / nb
                if i in (4, 9):
                    k.add('glow', dense(box(0.10, 0.01, L - 0.2).drop('py'), 0.8, 'z'), at=(x, 0.03, 0), color=(1.3, 1.0, 0.66), cull=False)
                    continue
                k.add('oak', dense(box(3.0 / nb - 0.022, 0.024, L - 0.02, 0.003, 1).drop('py'), 0.8, 'z'), at=(x, 0.012, 0), color=('#ffffff', '#efe2d2', '#f7ecdf')[i % 3], grain='z')
            k.add('paint', plane(3.1, L).rot(x=90), at=(0, 0.045, 0), color='#191c1d', cull=False)
            k.add('paint', plane(3.1, L).rot(x=-90), at=(0, 0.047, 0), color='#191c1d', cull=False)      # no lamp shines through the steps


# ═════════════════════════════ 1103 key rack ═════════════════════════════

@landmark(1103, budget=25000)
def key_rack(k: Kit) -> None:
    """Oak rack on the wall, 11 × 10 pigeonholes with brass numbers, keys on coral tags, mail that nobody collects."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.05
    k.overflow[4] = 0.03
    oak = '#ffffff'
    nx, ny = 11, 10
    fr, t = 0.045, 0.012
    with k.frame(at=(0, 0, -d / 2)):
        k.add('walnut', plane(w - 0.04, h - 0.04), at=(0, 0, 0.012), color='#8d7a68', cull=False)
        for sx in (-1, 1):
            k.add('oak', box(fr, h, d, 0.004, 1), at=(sx * (w / 2 - fr / 2), 0, d / 2), color=oak, grain='y')
        for sy in (-1, 1):
            k.add('oak', box(w - 2 * fr, fr, d, 0.004, 1), at=(0, sy * (h / 2 - fr / 2), d / 2), color=oak, grain='x')
        k.add('oak', box(w + 0.0, 0.03, d + 0.02, 0.006, 2), at=(0, h / 2 - 0.015, d / 2 + 0.01), color=oak, grain='x')
        iw, ih = w - 2 * fr, h - 2 * fr
        cw, ch = iw / nx, ih / ny
        for i in range(1, nx):
            k.add('oak', box(t, ih, d - 0.02), at=(-iw / 2 + cw * i, 0, d / 2 - 0.004), color='#f3e6d6', grain='y')
        for j in range(1, ny):
            k.add('oak', box(iw, t, d - 0.016), at=(0, -ih / 2 + ch * j, d / 2 - 0.002), color='#f3e6d6', grain='x')
        for j in range(ny):
            for i in range(nx):
                num = j * nx + i + 1
                x, y = -iw / 2 + cw * (i + 0.5), ih / 2 - ch * (j + 0.5)
                # brass number on the shelf edge, a hook, the key
                with k.frame(at=(x, y + ch * 0.32, 0.016)):
                    k.add('brass', plane(0.062, 0.030).move(z=0.001), color='#e9dcc0', cull=False)
                    k.add('paint', lettering(str(num), 0.017, 0.2, seg=1).move(z=0.0026), color=INK, uv='box', cull=False, crevice=0)
                    k.add('brass', rod((0, -0.030, 0), (0, -0.030, 0.022), 0.0028, 4), color='#d9c9a8')
                r = k.r()
                last = num == 110
                if last or r < 0.62:
                    c = CORAL if last else (TEAL, TEAL, OCHRE, TEAL)[k.ri(0, 3)]
                    with k.frame(at=(x, y + ch * 0.32 - 0.034, 0.030), rot=(0, k.r(-10, 10), k.r(-5, 5))):
                        k.add('brass', torus(0.010, 0.0016, 8, 4).rot(x=90), at=(0, -0.008, 0), color='#e2d2ae')
                        k.add('brass', prism([(-0.004, 0), (0.004, 0), (0.004, -0.044), (0.011, -0.044), (0.011, -0.050), (0.004, -0.050), (0.004, -0.056), (0.011, -0.056), (0.011, -0.062), (-0.004, -0.062)], 0.0026).drop('nz'), at=(-0.010, -0.018, 0), color='#e2d2ae')
                        k.add('leather', prism(round_poly([(-0.014, 0), (0.014, 0), (0.019, -0.062), (-0.019, -0.062)], 0.005, 1), 0.004).drop('nz'), at=(0.015, -0.020, 0.003), color=c)
                        if last:
                            printed(k, '110', 0.014, at=(0.015, -0.055, 0.0055), color='#f6eedd')
                elif r < 0.9:       # letters and rolled forms
                    if r < 0.78:
                        for q in range(k.ri(1, 3)):
                            k.add('paper', box(0.012, ch * 0.62, d * 0.72).drop('nz'), at=(x + cw * (-0.22 + q * 0.13), y - ch * 0.16, d * 0.42), rot=(0, 0, k.r(4, 13)), color=('#f1ead8', '#f2d877', '#e9e2d0')[k.ri(0, 2)])
                    else:
                        k.add('paper', cyl(0.024, d * 0.92, seg=12, axis='z'), at=(x + k.r(-0.02, 0.02), y - ch / 2 + 0.03, d * 0.50), color='#f1ead8')
                        k.add('fabric', cyl(0.0246, 0.008, seg=12, caps='none', axis='z'), at=(x, y - ch / 2 + 0.03, d * 0.6), color=CORAL, cull=False)
        with k.frame(at=(0, h / 2 - fr / 2 - 0.002, d + 0.001)):
            printed(k, 'ONE KEY PER TICKET. ONE TICKET PER KEY. NO KEYS.', 0.018, color='#5a3b20', lift=0.0012, small=True)


# ═════════════════════════════ 1104 bellhop's cart ═════════════════════════════

def _case(k: Kit, w, h, d, color, label, slot='leather', straps=True) -> None:
    """Suitcase lying flat on its large side, handle toward +Z, lower face at y = 0."""
    k.add(slot, box(w, h, d, min(0.026, h * 0.2), 3), at=(0, h / 2, 0), color=color)
    k.add('metal', box(w + 0.004, 0.008, d + 0.004), at=(0, h * 0.52, 0), color='#b9a677')
    for sx in (-1, 1):
        if straps:
            k.add('leather', box(0.034, h + 0.006, d + 0.008, 0.004, 1), at=(sx * w * 0.28, h / 2, 0), color='#6b4326')
            k.add('brass', prism(rrect(0.048, 0.034, 0.006, 2), 0.006, holes=[rrect(0.030, 0.018, 0.003, 1)]), at=(sx * w * 0.28, h * 0.52, d / 2 + 0.008))
        for q in (-1, 1):
            k.add('brass', box(0.05, h * 0.9, 0.05, 0.02, 2), at=(sx * (w / 2 - 0.018), h / 2, q * (d / 2 - 0.018)), color='#d9c9a8')
    hy = h - 0.058
    k.add('leather', tube(catmull([(-0.075, hy, d / 2), (-0.06, hy, d / 2 + 0.035), (0.06, hy, d / 2 + 0.035), (0.075, hy, d / 2)], 5), 0.010, 8, smooth=0), color='#6b4326')
    if label:
        ph = min(0.062, h * 0.34)
        with k.frame(at=(0, 0.034 + ph / 2, d / 2 + 0.003)):
            k.add('paint', box(w * 0.46, ph, 0.006, 0.0025, 1), color='#efe6d2')
            printed(k, label, ph * 0.60, color=INK, fit=w * 0.42, lift=0.0046, weight=0.2)


@landmark(1104, budget=20000)
def bellhop(k: Kit) -> None:
    """Birdcage trolley in brass; front +Z. 0.62 × 1.85 × 1.1 upward."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.05
    with k.frame(at=(0, k.y0, 0)):
        yb = 0.235
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.10), 0, sz * (d / 2 - 0.12))):
                    k.add('rubber', cyl(0.085, 0.032, seg=24, bevel=0.006, axis='x'), at=(0, 0.085, 0), color='#e9e3d6')
                    k.add('brass', cyl(0.055, 0.036, seg=18, bevel=0.004, axis='x'), at=(0, 0.085, 0))
                    k.add('metal', box(0.052, 0.012, 0.07, 0.004, 1), at=(0, 0.186, 0), color='#c9ced4')
                    for q in (-1, 1):
                        k.add('metal', box(0.005, 0.10, 0.05, 0.002, 1), at=(q * 0.024, 0.138, 0), color='#c9ced4')
        k.add('walnut', box(w - 0.04, 0.035, d - 0.04, 0.012, 2), at=(0, yb - 0.022, 0), grain='z')
        k.add('fabric', box(w - 0.09, 0.012, d - 0.09, 0.004, 1), at=(0, yb, 0), color='#7e2f2a')
        k.add('rubber', sweep(rrect(0.022, 0.036, 0.008, 2), [(x, yb - 0.022, z) for x, z in rrect(w - 0.03, d - 0.03, 0.07, 5)], closed=True), color='#22292a')
        # four hoops meet in the crown
        for sx in (-1, 1):
            for sz in (-1, 1):
                a, b = V(sx * (w / 2 - 0.07), yb, sz * (d / 2 - 0.09)), V(0, h - 0.05, 0)
                pts = [a, a + V(0, 0.55, 0), a + V(0, 1.02, 0), V(a[0] * 0.86, h - 0.24, a[2] * 0.86), V(a[0] * 0.45, h - 0.075, a[2] * 0.45), b]
                k.add('brass', tube(pts, 0.0155, 10, smooth=6))
                k.add('brass', cyl(0.030, 0.02, 0.022, seg=16, bevel=0.003), at=(a[0], yb + 0.012, a[2]))
        k.add('brass', sphere(0.034, 18, 12), at=(0, h - 0.036, 0))
        for sz in (-1, 1):
            k.add('brass', rod((-w / 2 + 0.10, 1.30, sz * (d / 2 - 0.10)), (w / 2 - 0.10, 1.30, sz * (d / 2 - 0.10)), 0.010, 8))
        # a garment bag and a hat box for the way back
        with k.frame(at=(0.02, yb + 0.006, -0.02)):
            y = 0.0
            for (cw, ch, cd, c, lb, yaw, sl) in ((min(0.92, d - 0.2), 0.27, w - 0.20, '#8a5a34', 'LEGACY', 90, 'leather'), (min(0.82, d - 0.3), 0.21, w - 0.24, '#1f6a63', 'TECH DEBT', 88, 'leather'),
                                             (min(0.70, d - 0.35), 0.18, w - 0.28, '#b04a34', 'EMOTIONAL', 94, 'leather')):
                with k.frame(at=(k.r(-0.01, 0.01), y, k.r(-0.03, 0.03)), rot=(0, yaw, 0)):
                    _case(k, cw, ch, cd, c, lb, sl)
                y += ch + 0.002
            with k.frame(at=(-0.02, y, 0.16)):
                k.add('gloss', cyl(0.135, 0.15, seg=30, bevel=0.006), at=(0, 0.075, 0), color='#efe6d2')
                k.add('gloss', cyl(0.140, 0.035, seg=30, bevel=0.006), at=(0, 0.150, 0), color='#dca03a')
                k.add('fabric', box(0.02, 0.154, 0.284), at=(0, 0.093, 0), color='#7e2f2a')


# ═════════════════════════════ 1105, 1106 hanging garden ═════════════════════════════

BLOOM = ('#e2647c', '#d94f68', '#ef8a86', '#c94a72')


_big: dict[str, list[Geo]] = {}


def _foliage() -> dict[str, list[Geo]]:
    """Leaves for a garden that is looked at from ten metres: few triangles, good outlines."""
    if not _big:
        _big['heart'] = set_of('heart', 0.84, 3, 1, folds=(10, 18, 14), droops=(18, 38, 60))
        _big['round'] = set_of('heart', 0.98, 3, 1, folds=(6, 14, 10), droops=(12, 30, 48))
    return _big


def _garden(k: Kit, flower: bool) -> None:
    """Trough along x, back against a wall (−d/2) with plants on top and a cascade down to the bottom of the box. High ones are
    planted with big leaves (they hang far away), low ones with small ones."""
    W, H, D = k.w, k.h, k.d
    k.gap = 0.5
    col = k.accent(WHITE_STEEL)
    L = Leaves(k)
    far = H > 2.6
    head = min(0.62, H * 0.24)
    th, dt = 0.34, min(D * 0.66, 0.50)
    yt = H / 2 - head
    zt = -D / 2 + dt / 2
    zf = zt + dt / 2
    # folded steel with a bead, brackets and the drip line
    sec = [(-dt / 2, -th), (dt / 2 - 0.02, -th), (dt / 2, -th + 0.02), (dt / 2, -0.03), (dt / 2 + 0.012, -0.024), (dt / 2 + 0.012, 0), (dt / 2 - 0.012, 0), (dt / 2 - 0.012, -0.05), (-dt / 2, -0.05)]
    k.add('paint', dense(prism([(z, y) for z, y in sec], W - 0.02, 0.0).rot(y=-90)._like(uv=None), 0.7, 'x'), at=(0, yt, zt), color=col, uv='box', cull=False)
    nb = max(2, round(W / 1.5))
    for i in range(nb):
        x = -W / 2 + W * (i + 0.5) / nb
        k.add('paint', prism([(-dt / 2, 0), (dt / 2 - 0.04, 0), (-dt / 2, -0.34)], 0.014, 0.0).rot(y=-90), at=(x, yt - th - 0.001, zt), color=col.shade(0.9))
    _bed(k, W - 0.05, dt - 0.04, yt - 0.03, zt)
    P, Pr = (_foliage()['heart'], _foliage()['round']) if far else (cards('heart'), cards('round'))
    Pv = _foliage()['round'] if far else cards('ivy6')
    u = 1.0 if far else 0.62                # size of everything that grows
    y0 = -H / 2
    fall = yt - y0
    n = max(8, round(W / (0.15 * u ** 0.7)))
    ph = [k.r(0, TAU) for _ in range(3)]
    for i in range(n):
        x = -W / 2 + W * (i + 0.5) / n + k.r(-0.05, 0.05)
        env = 0.76 + 0.20 * math.sin(x * 1.5 + ph[0]) + 0.10 * math.sin(x * 4.3 + ph[1])
        ln = fall * min(0.99, max(0.14, env * (0.22 + 0.78 * ((i * 0.6180339 + 0.31) % 1.0) ** 1.1)))
        if i == n // 3:
            ln = fall * 0.985
        fl = flower and math.sin(x * 1.9 + ph[2]) > -0.45 and i % 4
        iv = math.sin(x * 2.1 + ph[2]) + k.r(-0.5, 0.5) > 0.1
        size = (0.235 if fl else 0.26 if iv else 0.32) * u * k.r(0.85, 1.15)
        zo = min(D / 2 - 0.12, zf + k.r(0.03, 0.17))
        m = max(3, int(ln / 0.42))
        path = [(x, yt - 0.02, zt), (x, yt + 0.06, zf - 0.05), (x, yt - 0.02, zf + 0.04)]
        dx = dz = 0.0
        for j in range(1, m + 1):
            dx += k.r(-0.07, 0.07)
            dz = 0.6 * dz + k.r(-0.03, 0.03)
            path.append((x + dx, yt - ln * j / m, zo + dz))
        path = [(float(np.clip(a, -W / 2 + 0.03, W / 2 - 0.03)), b, float(np.clip(c, -D / 2 + 0.03, D / 2 - 0.03))) for a, b, c in path]
        n0 = len(k.parts)
        vine(k, L, path, Pr if fl else Pv if iv else P, size, BLOOM if fl else IVY if iv else POTHOS, gap=(0.13 if far else 0.142) * u, out=(0.0, 1.0), twirl=85, hang_=(-80, -24), tip=0.55, per=1, r=0.004)
        if far:                             # eight millimetres of stem at ten metres: nobody will miss it
            del k.parts[n0:]
    for i in range(int(W * (20 if far else 16) / u)):        # a mound over the rim: nobody sees the soil
        x, z = k.r(-W / 2 + 0.08, W / 2 - 0.08), zt + k.r(-dt / 2 + 0.05, dt / 2 + 0.10)
        c = BLOOM[i % 4] if flower and k.r() < 0.5 else (IVY if i % 2 else POTHOS)[i % 4]
        L.add((Pv if i % 2 else P)[k.ri(0, 2)], (x, yt + k.r(0, 0.16), z), k.r(-90, 90), k.r(-20, 55), k.r(-26, 26), k.r(0.22, 0.36) * u, green(k, c))
    m = max(2, round(W / 0.62))
    for i in range(m):
        x = -W / 2 + W * (i + 0.5) / m + k.r(-0.10, 0.10)
        if i % 2:
            grass_tuft(k, L, (x, yt - 0.01, zt), head * 0.96, 0.1, 9)
        else:
            for j in range(9):          # big paddles between the grasses
                a = j * 137.5 + k.r(-20, 20)
                L.add(_foliage()['heart'][j % 3], (x + 0.03 * math.sin(a * DEG), yt + 0.05 + 0.03 * j, zt + 0.03 * math.cos(a * DEG)), a, k.r(20, 66), k.r(-15, 15), k.r(0.30, 0.46) * min(1, head / 0.5), green(k, POTHOS[j % 4]))
    lim = lambda q: np.stack([np.clip(q[:, 0], -W / 2 + 0.002, W / 2 - 0.002), np.clip(q[:, 1], y0 + 0.002, H / 2 - 0.002), np.clip(q[:, 2], -D / 2 + 0.002, D / 2 - 0.002)], 1)
    L.flush(shape=lim)


def _infill(k: Kit, flower: bool) -> None:
    """Planting for a masonry planter: soil at the bottom of the box, ground cover to the rim, ferns, grasses and big leaves above."""
    W, H, D = k.w, k.h, k.d
    k.gap = 0.5
    L = Leaves(k)
    y0 = -H / 2
    k.accent(WHITE_STEEL)
    k.add('metal', sweep(rrect(0.008, 0.05), [(x, y0 + 0.025, z) for x, z in rrect(W - 0.16, D - 0.16, 0.03, 2)], closed=True), color='#4a4038', cull=False)
    _bed(k, W - 0.17, D - 0.17, y0 + 0.028, 0)
    P, Pv, Pr = cards('heart'), cards('ivy6'), cards('round')
    for i in range(int(W * D * 62)):
        x, z = k.r(-W / 2 + 0.06, W / 2 - 0.06), k.r(-D / 2 + 0.06, D / 2 - 0.06)
        edge = max(abs(x) / (W / 2), abs(z) / (D / 2))
        c = BLOOM[i % 4] if flower and k.r() < 0.30 else (IVY if i % 3 else POTHOS)[i % 4]
        yaw = math.degrees(math.atan2(x, z)) + k.r(-70, 70)
        L.add((Pr if flower and i % 3 == 0 else Pv if i % 2 else P)[k.ri(0, 2)], (x, y0 + 0.05 + k.r(0, 0.13) * (1.3 - edge), z), yaw, k.r(-30, 50), k.r(-26, 26), k.r(0.13, 0.21), green(k, c))
    m = max(3, round(W * D / 0.22))
    for i in range(m):
        a = i * 2.4
        q = math.sqrt((i + 0.4) / m) * 0.80
        x, z = (W / 2 - 0.12) * q * math.cos(a), (D / 2 - 0.12) * q * math.sin(a)
        h = (H - 0.06) * (1.0 - 0.35 * q) * k.r(0.8, 1.0)
        if i % 3 == 0:
            fern(k, y0 + 0.03, y0 + h, min(0.46, W * 0.3, D * 0.34), n=8, L=L, at=(x, z), pairs=7)
        elif i % 3 == 1:
            grass_tuft(k, L, (x, y0 + 0.03, z), h, 0.1, 10)
        else:
            for j in range(8):
                b = j * 137.5 + k.r(-20, 20)
                L.add(P[j % 3], (x + 0.03 * math.sin(b * DEG), y0 + 0.08 + 0.35 * h * j / 8, z + 0.03 * math.cos(b * DEG)), b, k.r(24, 70), k.r(-15, 15), k.r(0.5, 0.75) * h, green(k, POTHOS[j % 4]))
    lim = lambda q: np.stack([np.clip(q[:, 0], -W / 2 + 0.002, W / 2 - 0.002), np.clip(q[:, 1], y0 + 0.03, H / 2 - 0.002), np.clip(q[:, 2], -D / 2 + 0.002, D / 2 - 0.002)], 1)
    L.flush(shape=lim)


@landmark(1105, budget=25000, hangs=True)
def garden(k: Kit) -> None:
    """Box higher than 1.2 m: trough with a cascade. Lower: planting for a planter, soil at the bottom of the box."""
    (_garden if k.h > 1.2 else _infill)(k, False)


@landmark(1106, budget=25000, hangs=True)
def garden_bloom(k: Kit) -> None:
    (_garden if k.h > 1.2 else _infill)(k, True)


# ═════════════════════════════ 1107, 1108 banners ═════════════════════════════

def _banner(k: Kit, word: str, foot: str) -> None:
    """Woven banner on an oak pole. The letters creep."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.05
    cloth = k.accent('#1d5a58', '#c4553a')
    y0, y1 = -h / 2 + 0.10, h / 2 - 0.10
    wave = lambda y: 0.0 * y
    ny, nx = max(6, round((y1 - y0) / 0.42)), max(2, round(w / 0.5))
    for sg in (1, -1):
        G = [[(x * (w - 0.10) / 2, y, float(wave(np.array(y))) + sg * 0.0025) for x in np.linspace(-1, 1, nx + 1) * sg] for y in np.linspace(y0, y1, ny + 1)]
        g = Geo(np.array(G).reshape(-1, 3), [[j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i] for j in range(ny) for i in range(nx)], soft=True)
        k.add('fabric', g, color=cloth, uv='box', grain='y', cull=False, crevice=0)
        with k.frame(rot=(0, 0 if sg > 0 else 180, 0)):
            put = lambda geo, at, c: ink(k, dense(geo.move(*at), 0.5, 'y').move(z=0.014), color=c)
            put(plane(w - 0.30, 0.05), (0, y1 - 0.34, 0), CREAM)
            put(plane(w - 0.30, 0.05), (0, y0 + 0.30, 0), CREAM)
            # letters: each 1.32 times the last
            n, q = len(word), 1.32
            area = (y1 - 0.62) - (y0 + 0.95)
            u = area / (sum(q ** i for i in range(n)) * 1.16)
            y = y1 - 0.62
            for i, ch in enumerate(word):
                hh = u * q ** i
                ww = min(1.0, (w - 0.36) / max(1e-6, width(ch, hh, 0.2)))
                y -= hh * 1.16
                put(lettering(ch, hh, 0.2, seg=9, wide=min(1.35, ww) if ww < 1 else min(1.35, ww)), (0, y + hh * 0.58, 0), '#f1e8d4')
            put(lettering(foot, 0.105, 0.17), (0, y0 + 0.50, 0), '#f1e8d4')
    for y in (y1 + 0.04, y0 - 0.03):
        k.add('oak', cyl(0.036, w, seg=14, bevel=0.006, axis='x'), at=(0, y, 0))
        for sx in (-1, 1):
            k.add('brass', cyl(0.042, 0.05, seg=16, bevel=0.008, axis='x'), at=(sx * (w / 2 - 0.02), y, 0))
            k.add('paint', box(0.05, 0.05, d / 2, 0.004, 1), at=(sx * (w / 2 - 0.30), y, -d / 4), color='#2b2723')
            k.add('paint', box(0.10, 0.16, 0.012, 0.003, 1), at=(sx * (w / 2 - 0.30), y, -d / 2 + 0.007), color='#2b2723')


def _drape(k: Kit) -> None:
    """Velvet from the rail to the floor, held together by a rope at the height of a hand. Front +Z."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.08
    k.overflow = [0.02] * 6
    cloth = k.accent('#2f6b55')
    n, per = 5, 7                      # folds, columns in each
    ys = np.unique(np.concatenate([np.linspace(0, h - 0.03, 18), [0.85, 1.0, 1.15, 1.3, 1.5]]))
    G = []
    for y in ys:
        tie = math.exp(-((y - 1.15) / 0.42) ** 2)
        low = max(0.0, 1.0 - y / 1.15)
        ww = (w - 0.03) * (1 - 0.30 * tie - 0.10 * low)
        for i in range(n * per + 1):
            t = i / (n * per)
            a = t * n * TAU + 0.35 * math.sin(y * 0.8 + t * 5)
            z = (0.5 - 0.5 * math.cos(a)) ** 0.8
            G.append(((t - 0.5) * ww + 0.012 * math.sin(2 * a), k.y0 + y, -d / 2 + 0.02 + z * (d - 0.05) * (1 - 0.35 * tie)))
    m = n * per + 1
    F = [[j * m + i, j * m + i + 1, (j + 1) * m + i + 1, (j + 1) * m + i] for j in range(len(ys) - 1) for i in range(m - 1)]
    P = np.array(G)
    deep = lambda p, nn: 0.50 + 0.50 * np.clip((p[:, 2] + d / 2 - 0.02) / (d - 0.06), 0, 1) ** 0.7
    k.add('velvet', Geo(P, F, soft=True), color=cloth, uv='box', grain='y', cull=False, crevice=0, vcol=deep)
    k.add('paint', box(w, 0.035, 0.05, 0.004, 1), at=(0, k.y0 + h - 0.018, 0), color='#2b2723')
    with k.frame(at=(0, k.y0 + 1.15, 0.01)):
        k.add('brass', tube([(math.cos(a) * w * 0.36, 0.012 * math.sin(a * 2), math.sin(a) * (d * 0.46)) for a in np.linspace(0, TAU, 17)[:-1]], 0.013, 6, smooth=0, closed=True), color='#d9c08a')


@landmark(1107, budget=14000, hangs=True)
def banner(k: Kit) -> None:
    if k.w < 1:
        _drape(k)
    elif k.d < 0.145:
        _banner(k, 'SCOPE', 'SPRINT 1: SMALL')
    else:
        _banner(k, 'CREEP', 'SPRINT 110: SEE ABOVE')


# ═════════════════════════════ 1108 atrium tree ═════════════════════════════

@landmark(1108, budget=25000)
def atrium_tree(k: Kit) -> None:
    """Grown like the umbrella tree of kinds/greenery.py, for a place where people stand under it: leaves as long as a hand is wide
    (small ones are the first thing the coarse levels of detail drop, and the tree stands there bare), bark instead of a planed board,
    a trunk that spreads into the soil."""
    W, H, D = k.w, k.h, k.d
    R = min(W, D) / 2
    k.gap = 0.45
    ys, top = k.y0, H / 2 - 0.01
    T = top - ys
    m = min(1.5, max(0.65, T / 3.4))
    L = Leaves(k)
    blobs = [((0, ys + T * 0.805, 0), (R * 0.93, T * 0.165, R * 0.93)), ((0, ys + T * 0.86, 0), (R * 0.62, T * 0.13, R * 0.62))]
    for d_, hh, a, q in ((0.56, 0.62, 0.4, 0.40), (0.60, 0.69, 2.5, 0.38), (0.55, 0.57, 4.4, 0.36), (0.50, 0.52, 1.5, 0.26)):
        blobs.append(((math.cos(a) * d_ * R, ys + T * hh, math.sin(a) * d_ * R), (R * q, T * 0.06, R * q)))
    f0 = T * 0.30
    stem = catmull([(0, ys - 0.02, 0), (0.05 * m, ys + f0 * 0.4, -0.04 * m), (-0.03 * m, ys + f0, 0.04 * m)], 4)
    seeds = [(p, i - 1) for i, p in enumerate(stem)]
    o = len(seeds) - 1
    for i in range(4):
        a = TAU * i / 4 + k.r(-0.3, 0.3)
        r = R * k.r(0.40, 0.54)
        j = [k.r(-0.10, 0.10) * m for _ in range(4)]
        c, q = math.cos(a), math.sin(a)
        B = catmull([stem[-1], stem[-1] + V(r * 0.30 * c + j[0], T * 0.10, r * 0.30 * q - j[1]), stem[-1] + V(r * 0.52 * c - j[2], T * 0.24, r * 0.52 * q + j[0]), stem[-1] + V(r * 1.05 * c + j[3], T * 0.40, r * 1.05 * q + j[1])], 3)[1:]
        for n, p in enumerate(B):
            seeds.append((p, o if n == 0 else len(seeds) - 1))
    A = crown_points(k, blobs, 560)
    X, par = grow(k, seeds, A, step=0.135 * m, near=0.95 * m, kill=0.17 * m, pull=(0, 0.05, 0), wob=0.30, cap=560)
    size = 0.185 * m ** 0.5
    up = np.clip((X[:, 1] - ys) / (T * 0.35), 0, 1)
    fit = [float(np.clip((half - size * 1.15) / max(1e-3, np.abs(X[:, c]).max()), 0.80, 1.45)) for half, c in ((W / 2, 0), (D / 2, 2))]
    fy = float(np.clip((top - size * 0.75 - ys) / max(1e-3, X[:, 1].max() - ys), 0.85, 1.25))
    X = np.stack([X[:, 0] * (1 + (fit[0] - 1) * up), ys + (X[:, 1] - ys) * np.where(X[:, 1] > ys, fy, 1), X[:, 2] * (1 + (fit[1] - 1) * up)], 1)
    rb = 0.074 * m
    rad, ch = limbs(k, X, par, 0.0030 * m, rb, BARK, rough=0.30, flare=1.0, lobes=6, muscle=0.24, thin=0.0042)
    for i in range(6):              # surface roots
        a = -TAU * i / 6
        b = a + k.r(-0.5, 0.5)
        e = rb * k.r(3.0, 4.4)
        x, z = X[0][0], X[0][2]
        P = catmull([(x + rb * math.cos(a), ys + rb * 0.6, z + rb * math.sin(a)), (x + rb * 1.9 * math.cos(a), ys + rb * 0.18, z + rb * 1.9 * math.sin(a)), (x + e * math.cos(b), ys + 0.005, z + e * math.sin(b))], 3)
        k.add(BARK[0], tube(P, 1.0, 7, smooth=0, scale=lambda t: rb * (0.42 - 0.32 * t)), color=tuple(np.array(BARK[1]) * 0.8), uv='box', cull=False, crevice=0.4)
    for p in k.parts:               # grains drawn out along the wood become fissures; nothing reaches through the soil
        if p.slot == BARK[0]:
            p.U = p.U * (0.075, 0.42)
            p.P[:, 1] = np.maximum(p.P[:, 1], ys - 0.008)
    cc = np.mean([c for c, _ in blobs], 0)
    nz = [k.r(0, 6.28) for _ in range(3)]
    tone = lambda p: 1.0 + 0.16 * math.sin(p[0] * 3.1 / m + nz[0]) * math.sin(p[1] * 2.7 / m + nz[1]) + 0.08 * math.sin(p[2] * 4.3 / m + nz[2])
    pr = set_of('lens3', 0.60, 0, 1, folds=(10, 20, 14), droops=(12, 30, 46))
    per = float(np.mean([len(g.lt) for g in pr]))
    count = int(np.clip((LEAF_TRIS - k.tris) / per, 900, 4200))
    dress_twigs(k, X, par, rad, ch, L, pr, size, count, ('#5a8f3c', '#6da548', '#497f36', '#84b357'), thick=0.0092 * m, away=cc, tone=tone, hang_=(-30, 20), spread=1.0)
    cen, rr = np.array([c for c, _ in blobs]), np.array([r_ for _, r_ in blobs])

    def inside(P):
        q = np.sqrt((((P[:, None] - cen[None]) / rr[None]) ** 2).sum(2)).min(1)
        return 0.55 + 0.45 * np.clip(q, 0, 1) ** 1.6

    def keep(P):
        q = np.sqrt((P[:, 0] / (W / 2)) ** 2 + (P[:, 2] / (D / 2)) ** 2)
        f = np.where(q > 0.93, (0.93 + 0.065 * np.tanh((q - 0.93) / 0.10)) / np.maximum(q, 1e-6), 1.0)
        return np.stack([P[:, 0] * f, np.clip(P[:, 1], ys + 0.004, top), P[:, 2] * f], 1)
    L.flush(swell=(cc, (R, max(0.3, np.ptp(cen[:, 1]) / 2 + rr[:, 1].mean()), R), 0.25), inside=inside, shape=keep)


#: pressed cork is the only bark among the textures of the level
BARK = ('cork', (0.46, 0.61, 0.82))
LEAF_TRIS = 18500


# ═════════════════════════════ 1109 the investigation ═════════════════════════════

@landmark(1109, budget=16000)
def investigation(k: Kit) -> None:
    """Cork wall in a steel frame: notes, photographs, red string. All of it leads to the middle."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.03
    k.overflow[4] = 0.012
    with k.frame(at=(0, 0, -d / 2)):
        k.add('cork', dense(box(w - 0.06, h - 0.06, 0.012).drop('nz'), 0.5, 'xy'), at=(0, 0, 0.006), color='#b98d5d')
        for sx in (-1, 1):
            k.add('metal', box(0.03, h, 0.024, 0.003, 1), at=(sx * (w / 2 - 0.015), 0, 0.012), color='#8f989c')
        for sy in (-1, 1):
            k.add('metal', box(w - 0.06, 0.03, 0.024, 0.003, 1), at=(0, sy * (h / 2 - 0.015), 0.012), color='#8f989c')
        z = 0.0126
        pins = []

        def paper(x, y, pw, ph, c, rows, rot=None, size=None, fg=INK) -> None:
            r = k.r(-6, 6) if rot is None else rot
            with k.frame(at=(x, y, z + 0.0015 * (len(pins) % 3)), rot=(0, 0, r)):
                k.add('paper', plane(pw, ph).move(z=0.001), color=c, cull=False)
                sz = size or min(0.050, ph / (len(rows) * 1.8 + 0.6))
                for i, s in enumerate(rows):
                    printed(k, s, sz, at=(0, ph * 0.5 - (i + 0.85) * ph / (len(rows) + 0.7), 0.001), color=fg, fit=pw * 0.86, lift=0.0034)
            pins.append((x, y + ph * 0.42))
        paper(0, 0.02, 0.92, 0.50, '#f6f0df', ['WHO ADDED THIS', 'TO THE SCOPE?'], 0, 0.095, '#b3301f')
        Y, B, R_ = '#f3d64e', '#cfe0e2', '#f0a48f'
        notes = [(-0.78, 0.62, ['DAY 1', 'ONE BUTTON']), (-0.42, 0.80, ['DAY 9', 'TWO BUTTONS']), (0.05, 0.72, ['DAY 30', 'A DASHBOARD']), (0.50, 0.80, ['DAY 41', 'FOR BUTTONS']), (0.80, 0.55, ['DAY 77', 'BLOCKCHAIN?']),
                 (-0.86, 0.02, ['SALES', 'PROMISED IT']), (0.86, -0.04, ['THE DUCK', 'KNOWS']), (-0.74, -0.58, ['ALIBI:', 'ON HOLIDAY']), (-0.30, -0.78, ['QUICK CALL', '9 HOURS']), (0.22, -0.72, ['JUST A SMALL', 'CHANGE']), (0.70, -0.66, ['MOTIVE:', 'SYNERGY'])]
        for i, (fx, fy, rows) in enumerate(notes):
            paper(fx * w * 0.5, fy * h * 0.5, 0.40, 0.29, (Y, Y, B, Y, R_, Y, R_, B, Y, Y, B)[i], rows)
        # instant photographs of suspects: silhouettes only
        for i, (fx, fy) in enumerate(((-0.56, 0.28), (0.52, 0.24), (0.56, -0.32), (-0.50, -0.26))):
            x, y = fx * w * 0.5, fy * h * 0.5
            with k.frame(at=(x, y, z + 0.001), rot=(0, 0, k.r(-7, 7))):
                k.add('paper', plane(0.27, 0.33).move(z=0.001), color='#f8f5ec', cull=False)
                k.add('paint', plane(0.225, 0.225), at=(0, 0.032, 0.0036), color=('#5f7f86', '#a8876a', '#6d7f62', '#7a6a86')[i], cull=False, crevice=0)
                k.add('paint', disc(0.042, 18, axis='z'), at=(0, 0.062, 0.0062), color='#22282b', cull=False, crevice=0)
                k.add('paint', disc(0.088, 20, axis='z').cut('y', 0.0, 1), at=(0, -0.080, 0.0062), color='#22282b', cull=False, crevice=0)
                printed(k, ('PRODUCT', 'SALES', 'LEGAL', 'YOU?')[i], 0.026, at=(0, -0.125, 0.001), lift=0.0036, small=True)
            pins.append((x, y + 0.15))
        for x, y in pins:
            k.add('gloss', sphere(0.011, 10, 6), at=(x, y, z + 0.016), color='#d8362a')
        hub = pins[0]
        order = [(i, 0) for i in (1, 3, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15)] + [(1, 2), (2, 3), (3, 4), (4, 5), (12, 6), (13, 7), (8, 9), (10, 11), (13, 4)]
        for a, b in order:
            if a < len(pins) and b < len(pins):
                p, q = pins[a], pins[b] if b else (hub[0] + k.r(-0.3, 0.3), hub[1])
                k.add('fabric', tube([(p[0], p[1], z + 0.018), ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - 0.015, z + 0.017), (q[0], q[1], z + 0.018)], 0.0024, 4, smooth=3, caps=None), color='#c22a20', cull=False, crevice=0)
