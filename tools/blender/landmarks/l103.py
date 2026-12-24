"""SC-103 Downsizing: things that get smaller.

    1030  the Downsizer: huge intake (a stepped tunnel in forced perspective) and controls. Box = 4.8 × 2.3 × 0.45, front +Z.
          `color` = enamel.
    1037  what is on its back, same box: six shrinking pressure stages, a lit window in each, a tiny outlet
    1035  its name in bulbs, for the roof: every letter 0.85 of the one before; sheet metal and wiring behind
    1031  overhead parcel carousel: the track, the wheels and the parcels all shrink towards +X. Hangs from the top of its box.
    1032  spiral chute for the parcels, wall side +X, exit +Z
    1033  index wall: card drawers that shrink with height (3 cm of cladding, open drawers above 2.45 m) · 1034 the same around
          a doorway
    1036  mail cart without its canvas, which is made of solids in the level · lower than 0.6 m: the size checker that is bolted on the
          roller conveyor, 0.5 × 0.525 × 0.88 (front +Z = the near rail, whose top is 13 cm above the bottom of the box; two bars reach the far one)
    1038  rug of the dispatch desk: 1970s stripes with a bound edge and a fringe
    1039  small things, told apart by the size of the box: below 0.3 m wide the typewriter's sheet, about 0.5 m the closet's
          lamp (hangs), wider the tracking terminal (`color` = case); flatter than 5 cm the print on a pallet
"""
from __future__ import annotations

import math

import bmesh
import numpy as np

from kit import *
from kinds._lettering import GLYPHS, _round, lettering, text, width as text_width
from landmarks import landmark

GRAD = ['#33170b', '#57200e', '#80300f', '#a8430e', '#c26312', '#cf8a22', '#d9a83f', '#e3c273', '#ecd9a6']
BROWN, ORANGE, YELLOW, CREAM, INK = '#3f1f10', '#b3470f', '#d8961a', '#e6d8b6', '#1f1712'
DARK = '#0c0a08'
STEEL = '#b9bdbf'


# ═════════════════════════════ helpers ═════════════════════════════

def dense(g: Geo, step=0.3, axes='xyz') -> Geo:
    """Cut large faces every `step` metres: decor light is baked per vertex."""
    lo, hi = g.bounds()
    cuts = [('xyz'.index(a), v) for a in axes for v in np.linspace(lo['xyz'.index(a)], hi['xyz'.index(a)], max(1, round((hi - lo)['xyz'.index(a)] / step)) + 1)[1:-1]]

    def fn(bm):
        for i, v in cuts:
            no, co = np.zeros(3), np.zeros(3)
            no[i], co[i] = 1.0, v
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=co, plane_no=no)
    return g._bm(fn) if cuts else g


def flat(k: Kit, slot, w, h, at, color, rot=(0, 0, 0), lift=0.0006) -> None:
    k.add(slot, plane(w, h).move(z=lift), at, rot, color, uv='box', cull=False, crevice=0)


def bolts(k: Kit, pts, r=0.006, color: Col = STEEL, slot='metal') -> None:
    """Hexagon heads on the XY plane, 12 triangles each."""
    hx = prism([(r * math.cos(i * 60 * DEG), r * math.sin(i * 60 * DEG)) for i in range(6)], r * 0.8).drop('nz').move(z=r * 0.4)._like(uv=None)
    k.add(slot, join([hx.rot(z=k.r(0, 60)).move(x, y, z) for x, y, z in pts]), color=color, uv='box', crevice=0.4)


def up(g: Geo, z=True) -> Geo:
    """Open surface turned so that most of it faces +Z."""
    fn, _ = g.face_normals()
    return g if fn[:, 2].sum() >= 0 else g.flip()


def rr(s: float, r: float, seg=5, div=4, sy: float | None = None) -> list[tuple[float, float]]:
    """Rounded square with points along its sides, counter-clockwise; the same number of points for every size."""
    sy = sy or s
    x, y = s / 2 - r, sy / 2 - r
    c = [(x, -y, -90), (x, y, 0), (-x, y, 90), (-x, -y, 180)]
    out: list[tuple[float, float]] = []
    for i, (cx, cy, a) in enumerate(c):
        p = arc_pts(cx, cy, r, a, a + 90, seg)
        out += p
        nx, ny, na = c[(i + 1) % 4]
        q = (nx + r * math.cos(na * DEG), ny + r * math.sin(na * DEG))
        out += [(p[-1][0] + (q[0] - p[-1][0]) * j / div, p[-1][1] + (q[1] - p[-1][1]) * j / div) for j in range(1, div)]
    return out


def gauge(k: Kit, R: float, at, marks=(), title='', needle=-60.0, sweep_=240.0, red=0.0, bezel: Col = '#e9e6df') -> None:
    """Round dial facing +Z: chrome bezel, cream face, ticks, words at the rim, needle (degrees from the top, clockwise)."""
    with k.frame(at=at):
        k.add('chrome', lathe([(R * 1.12, 0), (R * 1.12, R * 0.1), (R * 1.05, R * 0.16), (R * 0.95, R * 0.13), (R * 0.93, R * 0.03)], 36, sharp=50).rot(x=90), color=bezel)
        k.add('paint', disc(R * 0.95, 32, axis='z').move(z=R * 0.035 + 0.001), color='#efe4c8', uv='box', cull=False, crevice=0.3)
        z = R * 0.035 + 0.002
        n = 25 if R > 0.12 else 13
        g = []
        for i in range(n):
            a = (90 + sweep_ / 2 - sweep_ * i / (n - 1)) * DEG
            big = i % (6 if R > 0.12 else 3) == 0
            L, W = R * (0.14 if big else 0.07), R * (0.03 if big else 0.014)
            g.append(plane(L, W).move(R * 0.86 - L / 2).rot(z=math.degrees(a))._like(uv=None))
        k.add('paint', join(g).move(z=z), color=INK, uv='box', cull=False, crevice=0)
        if red > 0:
            a0 = 90 - sweep_ / 2
            outer, inner = arc_pts(0, 0, R * 0.9, a0, a0 + sweep_ * red, 8), arc_pts(0, 0, R * 0.8, a0, a0 + sweep_ * red, 8)
            m = len(outer)
            k.add('paint', Geo([(x, y, z + 0.0004) for x, y in inner + outer], [[i, m + i, m + i + 1, i + 1] for i in range(m - 1)]), color='#b8371a', uv='box', cull=False, crevice=0)
        for i, m in enumerate(marks):
            a = (90 + sweep_ / 2 - sweep_ * i / max(1, len(marks) - 1)) * DEG
            q = R * (0.5 if i in (0, len(marks) - 1) else 0.58)                      # the outer words are wide
            text(k, m, R * 0.14, at=(q * math.cos(a), q * math.sin(a), z), color=INK, weight=0.2, seg=2)
        if title:
            text(k, title, R * 0.13, at=(0, -R * 0.5, z), color=INK, weight=0.19, seg=2, fit=R * 1.1)
        k.add('paint', prism([(-R * 0.03, -R * 0.2), (R * 0.03, -R * 0.2), (R * 0.012, R * 0.74), (-R * 0.012, R * 0.74)], 0.0015).drop('nz'), at=(0, 0, z + R * 0.03), rot=(0, 0, -needle), color='#b8371a', uv='box', cull=False, crevice=0)
        k.add('metal', cyl(R * 0.07, R * 0.05, seg=12, axis='z', caps='top').move(z=z + R * 0.03), color='#4a4640')


def lamp(k: Kit, r, at, color, on=True) -> None:
    with k.frame(at=at):
        k.add('chrome', lathe([(r * 1.35, 0), (r * 1.35, r * 0.3), (r * 1.0, r * 0.4)], 16).rot(x=90), color=STEEL)
        dome = lathe([(r, r * 0.3), (r * 0.92, r * 0.7), (r * 0.6, r * 1.0), (0, r * 1.12)], 14, sharp=80).rot(x=90)
        if on:
            k.add('glow', dome, color=color, crevice=0)
        else:
            k.add('gloss', dome, color=tuple(c * 0.25 for c in color))


def loop3(s, r, cy, z, sy=None, seg=5, div=4) -> list[tuple[float, float, float]]:
    return [(x, y + cy, z) for x, y in rr(s, r, seg, div, sy)]


def closed(g: Geo) -> Geo:
    """Closed form with its faces outwards."""
    t = g.triangulate()
    p = g.v[g.lv][t]
    return g if np.einsum('ij,ij->i', p[:, 0], np.cross(p[:, 1], p[:, 2])).sum() >= 0 else g.flip()


def bulb_row(c: str, h: float, wt: float, wide: float, pitch=0.165) -> list[tuple[float, float]]:
    """Places along the strokes of a letter set by lettering(c, h, wt, wide=wide), in its own coordinates."""
    gw, strokes = GLYPHS[c]
    half, out = wt / 2, []
    for pts, rad, closed in strokes:
        p = np.asarray(_round([(px * wide, half + py * (1 - wt)) for px, py in pts], rad, closed, 4), float)
        if closed:
            p = np.vstack([p, p[:1]])
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        n = max(1, round(L[-1] / pitch))
        for i in range(n if closed else n + 1):
            t = i / n * L[-1]
            q = (float(np.interp(t, L, p[:, 0])), float(np.interp(t, L, p[:, 1])))
            if all(math.hypot(q[0] - a, q[1] - b) > pitch * 0.7 for a, b in out):
                out.append(q)
    return [((x + half - (gw * wide + wt) / 2) * h, (y - 0.5) * h) for x, y in out]


# ═════════════════════════════ 1030 the Downsizer ═════════════════════════════

BODY_H = 2.3


@landmark(1030, budget=25000)
def downsizer(k: Kit) -> None:
    W, D = k.w, k.d
    en = k.accent('#83903f')
    k.overflow[4] = 0.03                                 # the collar of the intake
    zf, zb = D / 2 - 0.027, -D / 2 + 0.12
    y0, y1 = 0.14, BODY_H - 0.055
    hb, ym = y1 - y0, (y0 + y1) / 2
    cw = 1.13                                            # half width of the middle bay
    S0, cy = 1.80, 1.17
    with k.frame(at=(0, k.y0, 0)):
        # plinth with a toe line, cap
        k.add('paint', dense(box(W - 0.05, 0.13, D - 0.05, 0.004, 1), 0.4), at=(0, 0.065, 0), color=BROWN)
        k.add('gloss', dense(box(W, 0.055, D, 0.016, 2), 0.4), at=(0, BODY_H - 0.0275, 0), color=BROWN)
        k.add('metal', box(W - 0.02, 0.012, D - 0.03, 0.002, 1), at=(0, y0 - 0.004, 0), color=STEEL)
        # the two cheeks: rounded outer corner in plan
        sw = W / 2 - cw - 0.004
        for s in (-1, 1):
            a, b = s * (cw + 0.004), s * (W / 2 - 0.004)
            o = round_poly([(a, -zf), (b, -zf), (b, -zb), (a, -zb)], [0.004, 0.1, 0.03, 0.004], 6)
            k.add('gloss', dense(prism(o, hb).rot(x=-90), 0.3, 'xy'), at=(0, ym, 0), color=en)
        # middle bay: plate with the hole, sheet behind
        o = [(-cw, y0 - cy), (cw, y0 - cy), (cw, y1 - cy), (-cw, y1 - cy)]
        k.add('gloss', dense(prism(o, 0.02, 0.002, 1, holes=[rr(S0 + 0.02, 0.40, 12, 6)]), 0.28, 'xy'), at=(0, cy, zf - 0.01), color=en)
        o = [(-cw, y0 - cy), (cw, y0 - cy), (cw, y1 - cy), (-cw, y1 - cy)]
        k.add('gloss', dense(prism(o, 0.012), 0.3, 'xy'), at=(0, cy, zb + 0.006), color=en)

        # ── the intake: every step is 0.82 of the one before, so 30 cm of depth look like fifteen metres
        n, q = 9, 0.815
        S = [S0 * q ** i for i in range(n + 1)]
        Z = np.linspace(zf + 0.004, zb + 0.016, n + 1)
        rad = 0.213
        for i in range(n):
            a, b = S[i], S[i + 1]
            e = max(0.0025, (a - b) * 0.07)
            sg, dv = ((11, 9), (11, 8), (10, 7), (8, 5), (7, 4), (6, 4), (5, 3), (5, 3), (4, 3))[i]
            lp = lambda q, z: loop3(q, q * rad, cy, z, seg=sg, div=dv)
            # the outer rim lies 2 mm behind the ring before: rings of different fineness must not leave a slit
            rows = [lp(a + (0.004 if i else 0), Z[i])]
            rows += [lp(a + (b - a) * t, Z[i]) for t in ((0.36, 0.7) if i < 4 else (0.5,))]
            rows += [lp(b + 2 * e, Z[i]), lp(b + 0.6 * e, Z[i] - 0.4 * e), lp(b, Z[i] - e)]
            rows += [lp(b, (Z[i] - e + Z[i + 1]) / 2)] if i < 4 else []
            rows += [lp(b, Z[i + 1] - (0.001 if i < n - 1 else 0))]
            k.add('gloss', up(loft(rows, caps=False, sharp=62)), color=GRAD[i], uv='box', cull=False, crevice=0.7)
        flat(k, 'glow', S[n], S[n], (0, cy, Z[n] + 0.0005), (1.5, 1.02, 0.46))
        k.add('gloss', up(loft([loop3(S[n] * 0.62, 0.02, cy, Z[n] + 0.004), loop3(S[n] * 0.5, 0.016, cy, Z[n] + 0.004)], caps=False)), color=GRAD[3], uv='box', cull=False)
        # collar with its bolts
        c = [(S0 + 0.15, 0.0), (S0 + 0.15, 0.018), (S0 + 0.135, 0.024), (S0 + 0.02, 0.024), (S0 - 0.004, 0.014), (S0 - 0.004, 0.0)]
        k.add('gloss', up(loft([loop3(s, (s - S0) / 2 + S0 * rad, cy, zf + z, seg=14, div=9) for s, z in c], caps=False, sharp=40)), color=CREAM, uv='box', cull=False)
        ring = rr(S0 + 0.08, 0.04 + S0 * rad, seg=4, div=6)
        bolts(k, [(x, y + cy, zf + 0.024) for x, y in ring], 0.0095, STEEL)
        text(k, 'INTAKE', 0.066, at=(-1.02, 2.196, zf), color=CREAM, align='left', weight=0.2)
        text(k, 'ANYTHING UP TO XXL', 0.066, at=(1.02, 2.196, zf), color=CREAM, align='right', weight=0.2)
        # out of order: a plastic chain across the mouth
        P = np.array([(x, 0.985 - 0.17 * (1 - (x / 0.89) ** 2), zf + 0.034) for x in np.linspace(-0.89, 0.89, 200)])
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        m = 46
        for col, off in ((ORANGE, 0), (CREAM, 1)):
            gs = []
            for i in range(off, m, 2):
                t = (i + 0.5) / m * L[-1]
                p = np.array([np.interp(t, L, P[:, j]) for j in range(3)])
                d = np.array([np.interp(t + 0.01, L, P[:, j]) for j in range(3)]) - p
                lk = torus(0.0145, 0.0044, 8, 3).rot(x=90).scale(1.75, 1, 1).rot(x=90 if i % 2 else 25)
                gs.append(lk.rot(z=math.degrees(math.atan2(d[1], d[0]))).move(*p)._like(uv=None))
            k.add('plastic', join(gs), color=col, uv='box', crevice=0.3)
        for s in (-1, 1):
            k.add('metal', lathe([(0.02, 0), (0.02, 0.006), (0.008, 0.008), (0.008, 0.022), (0.013, 0.026), (0, 0.031)], 12, sharp=40).rot(x=90), at=(s * 0.915, 0.985, zf + 0.022), color=STEEL)

        # ── left cheek: service door, louvres, maker's plate
        cx = -(cw + 0.004 + sw / 2) + 0.02
        dw = sw - 0.24
        k.add('gloss', dense(box(dw, hb - 0.16, 0.012, 0.005, 2), 0.3, 'xy'), at=(cx, ym, zf + 0.006), color=en.shade(1.05))
        zd = zf + 0.012
        for y in (0.45, 1.95):
            k.add('metal', cyl(0.009, 0.1, seg=10), at=(cx - dw / 2 - 0.004, y, zd - 0.002), color=STEEL)
        k.add('chrome', prism(rrect(0.035, 0.14, 0.015, 4), 0.01, 0.003, 2), at=(cx + dw / 2 - 0.06, 1.0, zd + 0.004), color=STEEL)
        flat(k, 'plastic', dw - 0.2, 0.42, (cx, 0.5, zd), DARK)
        for i in range(8):
            blade = dense(box(dw - 0.2, 0.046, 0.003), 0.2, 'x').rot(x=-32)
            k.add('gloss', blade, at=(cx, 0.32 + i * 0.0515, zd + 0.0155), color=en.shade(1.02), uv='box')
        for sx in (-1, 1):
            k.add('gloss', box(0.018, 0.44, 0.03, 0.003, 1), at=(cx + sx * (dw / 2 - 0.095), 0.5, zd + 0.015), color=en.shade(1.05))
        for sy in (-1, 1):
            k.add('gloss', dense(box(dw - 0.172, 0.018, 0.03, 0.003, 1), 0.2, 'x'), at=(cx, 0.5 + sy * 0.219, zd + 0.015), color=en.shade(1.05))
        k.add('metal', prism(rrect(0.56, 0.17, 0.012, 3), 0.004, 0.001, 1).drop('nz'), at=(cx, 0.86, zd + 0.002), color='#cfc6a8')
        text(k, 'DOWNSIZER 74', 0.036, at=(cx, 0.897, zd + 0.004), color=INK, weight=0.2, fit=0.5)
        text(k, 'PARALLAX & PARTNERS  NO. 103', 0.016, at=(cx, 0.849, zd + 0.004), color=INK, fit=0.5)
        text(k, 'REDUCES EVERYTHING. BUDGETS FIRST.', 0.014, at=(cx, 0.815, zd + 0.004), color=INK, fit=0.5)
        bolts(k, [(cx + sx * 0.262, 0.86 + sy * 0.066, zd + 0.004) for sx in (-1, 1) for sy in (-1, 1)], 0.005)

        # ── right cheek: the controls
        cx = cw + 0.004 + sw / 2 - 0.02
        fw, fh, fy = 1.0, 1.36, 1.41
        k.add('gloss', dense(prism(rrect(fw + 0.05, fh + 0.05, 0.115, 6), 0.012, 0.003, 1), 0.35, 'xy'), at=(cx, fy, zf + 0.006), color=CREAM)
        k.add('gloss', dense(prism(rrect(fw, fh, 0.09, 6), 0.012, 0.003, 1), 0.3, 'xy'), at=(cx, fy, zf + 0.012), color=ORANGE)
        zp = zf + 0.018
        gauge(k, 0.235, (cx, 1.79, zp), ('XXL', 'XL', 'L', 'M', 'S', 'XS'), 'SIZE', needle=-104)
        gauge(k, 0.085, (cx - 0.3, 1.42, zp), ('0', '', '9'), 'SCOPE', needle=96, red=0.3)
        gauge(k, 0.085, (cx, 1.42, zp), ('0', '', '9'), 'BUDGET', needle=-112, red=0.0)
        gauge(k, 0.085, (cx + 0.3, 1.42, zp), ('0', '', '9'), 'NERVES', needle=70, red=0.3)
        for i in range(7):
            on = i in (1, 2, 4)
            lamp(k, 0.0165, (cx - 0.36 + i * 0.12, 1.255, zp), (0.5, 0.17, 0.012) if i < 5 else (0.4, 0.02, 0.008), on)
        # selector with its words, two rows of keys, the stop button
        kx, ky = cx - 0.22, 1.02
        for i, w_ in enumerate(('XXL', 'XL', 'L', 'M', 'S', 'XS')):
            a = (150 - i * 24) * DEG
            text(k, w_, 0.024, at=(kx + 0.155 * math.cos(a), ky + 0.155 * math.sin(a), zp), color=CREAM, weight=0.2, seg=2)
        k.add('plastic', lathe([(0.105, 0), (0.105, 0.006), (0.085, 0.008), (0.08, 0.022), (0, 0.024)], 28, sharp=40).rot(x=90), at=(kx, ky, zp - 0.006), color='#241b16')
        k.add('chrome', box(0.02, 0.14, 0.012, 0.004, 2), at=(kx, ky, zp + 0.018), rot=(0, 0, 56), color=STEEL)
        for j in range(3):
            for i in range(4):
                c_ = (CREAM, YELLOW, '#8d3917', BROWN)[(i + j) % 4]
                k.add('plastic', box(0.062, 0.05, 0.022, 0.006, 1).rot(x=-7 if (i * 3 + j) % 5 else 7), at=(cx + 0.03 + i * 0.074, 1.09 - j * 0.066, zp + 0.004), color=c_)
        text(k, 'FAST    THOROUGH', 0.016, at=(cx + 0.14, 1.143, zp), color=CREAM, weight=0.2, seg=2, fit=0.29)
        k.add('gloss', cyl(0.052, 0.012, seg=24, axis='z').move(z=0.002), at=(cx + 0.33, 0.83, zp), color=YELLOW)
        k.add('plastic', lathe([(0.03, 0.006), (0.03, 0.012), (0.042, 0.016), (0.04, 0.026), (0.02, 0.031), (0, 0.032)], 24, sharp=60).rot(x=90), at=(cx + 0.33, 0.83, zp - 0.01), color='#b3200f')
        text(k, 'STOP', 0.022, at=(cx + 0.17, 0.83, zp), color=CREAM, weight=0.2)
        flat(k, 'plastic', 0.09, 0.006, (cx - 0.33, 0.85, zp), DARK)
        k.add('chrome', prism(rrect(0.12, 0.03, 0.012, 3), 0.004, 0.001, 1, holes=[rrect(0.094, 0.009, 0.002, 1)]), at=(cx - 0.33, 0.85, zp + 0.001), color=STEEL)
        text(k, 'SUGGESTIONS', 0.014, at=(cx - 0.33, 0.815, zp), color=CREAM, seg=2)
        text(k, '(SMALL ONES)', 0.011, at=(cx - 0.33, 0.793, zp), color=CREAM, seg=2)
        # kick panel with a handle and three pipes
        k.add('gloss', box(fw, 0.4, 0.012, 0.005, 2), at=(cx, 0.4, zf + 0.006), color=en.shade(1.05))
        k.add('chrome', tube(fillet([(cx - 0.12, 0.5, zf + 0.012), (cx - 0.12, 0.5, zf + 0.026), (cx + 0.12, 0.5, zf + 0.026), (cx + 0.12, 0.5, zf + 0.012)], 0.008, 3), 0.006, 8, smooth=0), color=STEEL)
        for i, (t, h_) in enumerate((('DO NOT', 0.062), ('DOWNSIZE', 0.085), ('THE OPERATOR', 0.062))):
            text(k, t, h_, at=(cx, 0.418 - i * 0.098, zf + 0.012), color=CREAM, fit=0.86, weight=0.21)


# ═════════════════════════════ 1037 the back of the Downsizer ═════════════════════════════

def diorama(k: Kit, R: float, s: float, at) -> None:
    """What the porthole shows, painted with light: the same carton on a roller track, `s` metres wide. XY plane, faces +Z."""
    x0, y0, z0 = at
    low = k.y0 + y0
    lum = 0.42                                           # unlit colours are lifted by the exposure of the room
    ringed = lathe([(R, 0.0), (R * 0.72, 0.0002), (R * 0.4, 0.0004), (0, 0.0006)], 28, sharp=80).rot(x=90)
    top_, bot = np.array(lin('#1d0a04').rgb), np.array(lin('#d97a1e').rgb)
    fade = lambda p, n: top_ + (bot - top_) * np.clip(0.5 - (p[:, 1:2] - low) / R * 0.55, 0, 1) ** 1.5
    k.add('glow', ringed, at=at, color=(lum, lum, lum), vcol=fade, cull=False, crevice=0)
    fy = y0 - R * 0.56
    half = math.sqrt(max(0.0, 1 - 0.56 ** 2)) * R
    g = lambda pts, col, z, f=1.0: k.add('glow', Geo([(x0 + x, y, z0 + z) for x, y in pts], [list(range(len(pts)))], sharp=30), color=tuple(c * f * lum for c in lin(col).rgb), cull=False, crevice=0)
    # track: a rail and its rollers
    rr_ = R * 0.07
    g([(-half, fy - rr_ * 2.9), (half, fy - rr_ * 2.9), (half, fy - rr_ * 1.9), (-half, fy - rr_ * 1.9)], '#2a120a', 0.004)
    for i in range(7):
        x = (i - 3) * half * 0.29
        k.add('glow', disc(rr_, 10, axis='z').move(z=0.0045), at=(x0 + x, fy - rr_, z0), color=lin('#7a4a22').shade(lum), cull=False, crevice=0)
    # carton: front, side and lid like the ones painted on the wall
    h, dx, dy = s * 0.8, -s * 0.24, s * 0.16
    a = -s / 2 - dx * 0.5
    b, t = a + s, fy + h
    ce, te = '#d9502f', '#1f8f86'
    g([(a, fy), (b, fy), (b, t), (a, t)], ce, 0.010)
    g([(a + dx, fy + dy), (a, fy), (a, t), (a + dx, t + dy)], ce, 0.010, 0.42)
    g([(a, t), (b, t), (b + dx, t + dy), (a + dx, t + dy)], ce, 0.010, 1.7)
    q = (0.68, 0.80)
    g([(a + s * q[0], fy), (a + s * q[1], fy), (a + s * q[1], t), (a + s * q[0], t)], te, 0.0108)
    g([(a + s * q[0], t), (a + s * q[1], t), (a + s * q[1] + dx, t + dy), (a + s * q[0] + dx, t + dy)], te, 0.0108, 1.7)
    text(k, 'MVP', s * 0.2, at=(x0 + a + s * 0.35, fy + h * 0.5, z0 + 0.0108), color=(0.27, 0.235, 0.175), slot='glow', weight=0.22, seg=2)


@landmark(1037, budget=25000)
def stages(k: Kit) -> None:
    W, D = k.w, k.d
    k.gap = 0.36                                         # shares its box with the body
    en = k.accent('#83903f')
    with k.frame(at=(0, k.y0, 0)):
        with k.frame(rot=(0, 180, 0)):
            base, cyb = D / 2 - 0.12, 1.14
            st = [('XXL', 0.98, 1.80, 1.16), ('XL', 0.80, 1.40, 0.96), ('L', 0.66, 1.08, 0.78), ('M', 0.53, 0.82, 0.62), ('S', 0.42, 0.60, 0.48), ('XS', 0.33, 0.42, 0.36)]
            depth = D / 2 - base - 0.012
            P = 0.62

            def sect(h, x, k_=1.0, dz=0.0):
                r = []
                for i in range(19):
                    t = (-90 + 180 * i / 18) * DEG
                    c_, s_ = abs(math.cos(t)) ** P, math.copysign(abs(math.sin(t)) ** P, math.sin(t))
                    r.append((x, cyb + h / 2 * k_ * s_, base + (depth * k_ + dz) * c_))
                return r

            def on_top(h, z):
                """Height of the body `z` in front of the machine, and its slope there."""
                f = lambda q: cyb + h / 2 * max(0.0, 1 - (q / depth) ** (2 / P)) ** (P / 2)
                return f(z), math.degrees(math.atan((f(z - 0.003) - f(z + 0.003)) / 0.006))
            x = W / 2 - 0.06
            cols = [GRAD[1], GRAD[3], GRAD[4], GRAD[5], GRAD[6], GRAD[7]]
            xs = []
            for i, (nm, w_, h, fill) in enumerate(st):
                a, b = x, x - w_
                xs.append((a + b) / 2)
                e = 0.02
                R = h * 0.125
                yw = cyb + h * 0.13
                zz = base + depth
                rings = [sect(h, a, 0.95), sect(h, a - e * 0.35, 0.985), sect(h, a - e, 1.0)]
                m = max(2, round(w_ / 0.16))
                rings += [sect(h, a - e - (w_ - 2 * e) * j / m, 1.0) for j in range(1, m + 1)]
                rings += [sect(h, b + e * 0.35, 0.985), sect(h, b, 0.95)]
                body = closed(loft(rings, sharp=48)).minus(cyl(R * 1.02, 0.12, seg=36, axis='z').move(xs[-1], yw, zz - 0.045 + 0.06))
                k.add('gloss', body, color=cols[i], uv='box')
                # bands of steel
                for u in (0.09, 0.91) if i < 5 else ():
                    xx = a - w_ * u
                    k.add('metal', closed(loft([sect(h, xx + 0.012, 1.0, 0.002), sect(h, xx + 0.01, 1.004, 0.005), sect(h, xx - 0.01, 1.004, 0.005), sect(h, xx - 0.012, 1.0, 0.002)], sharp=40)), color='#8f8a80', uv='box')
                # flange to the next stage
                nh = st[i + 1][2] if i + 1 < len(st) else 0.2
                fh2 = min(h * 0.94, nh * 1.12)
                k.add('paint', closed(loft([sect(fh2, b + 0.004, 0.98), sect(fh2, b - 0.028, 0.98)], sharp=40)), color='#2b2320', uv='box')
                # a round window 4 cm deep behind glass: the parcel at this stage
                diorama(k, R * 1.0, R * fill, (xs[-1], yw, zz - 0.043))
                k.add('glow', lathe([(R, -0.043), (R, -0.02), (R, 0.0)], 36, sharp=80).flip().rot(x=90), at=(xs[-1], yw, zz), color=(0.42, 0.42, 0.42), cull=False, crevice=0,
                      vcol=lambda p, n, c0=k.y0 + yw, r0=R: np.array(lin('#3a1808').rgb) + np.clip(-(p[:, 1:2] - c0) / r0, 0, 1) * np.array(lin('#a8540f').rgb))
                k.add('chrome', lathe([(R * 1.34, -0.004), (R * 1.34, 0.004), (R * 1.24, 0.011), (R * 1.05, 0.010), (R * 0.985, 0.004), (R * 0.985, -0.006)], 40, sharp=50).rot(x=90), at=(xs[-1], yw, zz), color=STEEL)
                nb = 8 if i < 3 else 6
                bolts(k, [(xs[-1] + R * 1.19 * math.cos((j + 0.5) / nb * TAU), yw + R * 1.19 * math.sin((j + 0.5) / nb * TAU), zz + 0.0105) for j in range(nb)], 0.006 + R * 0.018, '#8f8a80')
                k.add('clear', disc(R * 0.99, 28, axis='z'), at=(xs[-1], yw, zz - 0.004), color='#181310', cull=False, crevice=0)
                text(k, nm, h * 0.15, at=(xs[-1], cyb - h * 0.2, zz + 0.0008), color=CREAM if i < 3 else BROWN, weight=0.18, wide=1.15)
                # saddle down to the plinth
                yb0 = cyb - h / 2 + 0.05
                lh = yb0 - 0.12
                for s in (-1, 1):
                    k.add('gloss', box(0.045, lh, depth * 0.6, 0.004, 1), at=(xs[-1] + s * w_ * 0.27, 0.12 + lh / 2, base + depth * 0.34), color=BROWN)
                    k.add('gloss', box(0.1, 0.016, depth * 0.85, 0.003, 1), at=(xs[-1] + s * w_ * 0.27, 0.142, base + depth * 0.44), color=BROWN)
                k.add('gloss', box(w_ * 0.54 + 0.09, 0.05, depth * 0.72, 0.006, 1), at=(xs[-1], yb0 - 0.01, base + depth * 0.36), color=BROWN)
                if lh > 0.3:
                    k.add('gloss', bar((xs[-1] - w_ * 0.27, 0.2, base + depth * 0.3), (xs[-1] + w_ * 0.27, yb0 - 0.06, base + depth * 0.3), 0.03, 0.01), color=BROWN)
                x = b - 0.026
            # nozzle, the tiny chute and what came out of it
            k.add('metal', closed(loft([sect(0.22, x + 0.004, 0.9), sect(0.10, x - 0.09, 0.75), sect(0.10, x - 0.15, 0.75)], sharp=40)), color=STEEL, uv='box')
            xo = x - 0.2
            zo = base + depth * 0.45
            tray = [(-0.05, 0.05, -0.03), (-0.05, -0.012, -0.03), (-0.05, -0.05, 0.045), (-0.05, -0.034, 0.05)]
            for dx, c_ in ((-0.055, YELLOW), (0.055, YELLOW)):
                k.add('gloss', prism([(-0.035, 0.06), (0.05, -0.02), (0.05, -0.062), (-0.035, -0.02)], 0.005, 0.001, 1).rot(y=-90), at=(xo + dx, cyb - 0.02, zo), color=c_)
            k.add('metal', sheet([[(sx * 0.053, y, z) for sx in (-1, 1)] for _, y, z in tray[::-1]]), at=(xo, cyb - 0.02, zo), color=STEEL, cull=False)
            with k.frame(at=(xo + 0.008, cyb - 0.04, zo + 0.022), rot=(18, 14, 0)):
                k.add('paint', box(0.036, 0.029, 0.030, 0.001, 1), color='#d9502f')
                k.add('paint', box(0.0375, 0.0305, 0.006), at=(0, 0, -0.006), color='#1f8f86')
            text(k, 'OUT', 0.06, at=(xo, cyb + 0.135, base), color=CREAM, weight=0.22)
            text(k, '↑', 0.05, at=(xo, cyb + 0.07, base), rot=(0, 0, 180), color=CREAM, weight=0.2)
            lamp(k, 0.014, (xo, cyb + 0.205, base), (0.05, 0.75, 0.12))
            # header with one drop to every stage, longer and longer; each lands on a flange bolted to the body
            for j, (c_, y) in enumerate(((ORANGE, 2.165), (CREAM, 2.115))):
                k.add('gloss', rod((W / 2 - 0.1, y, base + 0.05), (-W / 2 + 0.12, y, base + 0.05), 0.017, 10), color=c_)
            zp = base + 0.05
            for i, (nm, w_, h, _) in enumerate(st):
                if i == 0:
                    continue
                f = 1.0 if i < 3 else 0.78
                for j, dx in enumerate((-0.16, 0.1)):
                    if i > 3 and j:
                        continue
                    xx = xs[i] + dx * w_
                    top = (2.165, 2.115)[j]
                    ys, tilt = on_top(h, 0.05)
                    k.add('gloss', rod((xx, top, zp), (xx, ys + 0.03, zp), 0.013, 10), color=(ORANGE, CREAM)[j])
                    with k.frame(at=(xx, ys, zp), rot=(-(90 - tilt), 0, 0)):
                        k.add('metal', prism(rrect(0.088 * f, 0.074 * f, 0.016 * f, 3), 0.018, 0.002, 1), at=(0, 0, 0.0), color='#a9a59b', uv='box')
                        bolts(k, [(sx * 0.031 * f, sy * 0.025 * f, 0.009) for sx in (-1, 1) for sy in (-1, 1)], 0.0062, '#6f6a60')
                    k.add('metal', lathe([(0.024, -0.004), (0.024, 0.014), (0.0185, 0.02), (0.0185, 0.042), (0.013, 0.044)], 14, sharp=40), at=(xx, ys + 0.004, zp), color=STEEL)
                    k.add('metal', cyl(0.024, 0.03, seg=12), at=(xx, top, zp), color=STEEL)
                    if (i + j) % 2:
                        k.add('gloss', torus(0.036, 0.006, 18, 6).rot(x=90), at=(xx, (top + ys) / 2 + 0.06, base + 0.085), color='#b3200f')
                        k.add('metal', cyl(0.007, 0.04, seg=8, axis='z'), at=(xx, (top + ys) / 2 + 0.06, base + 0.07), color=STEEL)
            for u in np.linspace(-0.46, 0.46, 8):
                k.add('paint', box(0.03, 0.11, 0.07, 0.003, 1), at=(u * W, 2.14, base + 0.03), color='#2b2320')
            text(k, 'PARCELS SHIPPED', 0.046, at=(-1.9, 1.88, base), color=CREAM, weight=0.2, align='center')
            k.add('plastic', box(0.5, 0.115, 0.02, 0.006, 2), at=(-1.9, 1.77, base + 0.008), color='#1c1512')
            for i, c_ in enumerate('000003'):
                flat(k, 'paint', 0.06, 0.088, (-1.9 - 0.185 + i * 0.074, 1.77, base + 0.018), '#e8dcc0')
                text(k, c_, 0.062, at=(-1.9 - 0.185 + i * 0.074, 1.77, base + 0.0188), color=INK, weight=0.2, seg=2)
            # access plates low on the small side
            for i, (px, pw) in enumerate(((-1.95, 0.62), (-1.2, 0.62))):
                k.add('gloss', box(pw, 0.36, 0.01, 0.004, 1), at=(px, 0.40, base + 0.005), color=en.shade(1.05))
                bolts(k, [(px + sx * (pw / 2 - 0.03), 0.40 + sy * 0.15, base + 0.01) for sx in (-1, 1) for sy in (-1, 1)], 0.007)
            text(k, 'WARRANTY VOID', 0.05, at=(-1.95, 0.44, base + 0.01), color=CREAM, fit=0.5, weight=0.2)
            text(k, 'IF ENLARGED', 0.05, at=(-1.95, 0.36, base + 0.01), color=CREAM, fit=0.5, weight=0.2)


# ═════════════════════════════ 1035 its name, on the roof ═════════════════════════════

@landmark(1035, budget=17000)
def name(k: Kit) -> None:
    """DOWNSIZER downsizes itself, bulbs included."""
    k.gap = 0.11
    W = k.w
    with k.frame(at=(0, k.y0, 0)):
        word = 'DOWNSIZER'
        hs = [0.60 * (0.165 / 0.60) ** (i / 8) for i in range(9)]
        wt, tr = 0.27, 0.13
        adv = lambda wide: sum((text_width(c, h, wt, 0, wide) + (wt + tr) * h) for c, h in zip(word, hs))
        lo_, hi_ = 0.6, 3.0
        for _ in range(40):
            mid = (lo_ + hi_) / 2
            lo_, hi_ = (mid, hi_) if adv(mid) < W - 0.16 else (lo_, mid)
        x = -W / 2 + 0.08
        yb = 0.045
        for c, h in zip(word, hs):
            w_ = text_width(c, h, wt, 0, lo_) + wt * h
            at = (x + w_ / 2, yb + h / 2, 0.0)
            sg = 8 if h > 0.35 else 5
            k.add('gloss', lettering(c, h, wt, 0, sg, wide=lo_).solidify(0.06 * h / 0.6 + 0.012, offset=0), at, color=BROWN, uv='box')
            k.add('gloss', lettering(c, h * 0.93, wt * 0.62, 0, sg, wide=lo_ * (1 + (wt - wt * 0.62) / lo_ * 0.45)), (at[0], at[1], at[2] + 0.0305 * h / 0.6 + 0.0075), color='#b8621a', uv='box', cull=False, crevice=0)
            # bulbs: as many in the R as in the D, each a quarter of the size; two have died, one is about to
            br = 0.03 * h + 0.0015
            dome = lathe([(br, 0), (br * 0.92, br * 0.5), (br * 0.55, br * 0.88), (0, br)], 8, sharp=80).rot(x=90)._like(uv=None)
            spots = bulb_row(c, h, wt, lo_)
            dead = {('O', 3), ('Z', 5)}
            zf_ = at[2] + 0.0305 * h / 0.6 + 0.0075
            on = [dome.move(x_, y_, 0) for i, (x_, y_) in enumerate(spots) if (c, i) not in dead and (c, i) != ('N', 4)]
            k.add('glow', join(on), (at[0], at[1], zf_), color=(1.35, 0.98, 0.56), crevice=0)
            for i, (x_, y_) in enumerate(spots):
                if (c, i) in dead:
                    k.add('plastic', dome, (at[0] + x_, at[1] + y_, zf_), color='#6b6358')
                elif (c, i) == ('N', 4):
                    k.add('glow', dome, (at[0] + x_, at[1] + y_, zf_), color=(1.35, 0.98, 0.56), crevice=0, blink=(0.6, 0.3))
            for dx in (-0.28, 0.28):
                k.add('paint', box(0.012, 0.06 + h * 0.3, 0.012), at=(at[0] + dx * w_, 0.03 + h * 0.15, -0.034), color=BROWN)
            # behind: bare sheet metal, a socket for every second bulb, the lead from one to the next
            zb_ = -(0.03 * h / 0.6 + 0.006) - 0.0008
            k.add('paint', lettering(c, h * 0.95, wt * 0.74, 0, sg, wide=lo_ * (1 + (wt - wt * 0.74) / lo_ * 0.45)).flip(), (at[0], at[1], zb_), color='#c2b69b', uv='box', cull=False, crevice=0)
            sk = prism([(math.cos(q * 60 * DEG) * 0.034 * h, math.sin(q * 60 * DEG) * 0.034 * h) for q in range(6)], 0.012 * h + 0.003).drop('pz')._like(uv=None)
            k.add('plastic', join([sk.move(x_, y_, 0) for x_, y_ in spots[::2]]), (at[0], at[1], zb_ - 0.006 * h), color='#2a1a12', uv='box', crevice=0)
            way = [(at[0] + x_, at[1] + y_, zb_ - 0.014 * h - 0.004) for x_, y_ in spots[:max(3, len(spots) // 2)]]
            k.add('rubber', tube(np.array(way), 0.0028 + 0.004 * h, 4, smooth=0), color='#7c2f0e', crevice=0)
            x += w_ + tr * h
        k.add('paint', rod((-W / 2 + 0.1, 0.028, -0.034), (W / 2 - 0.1, 0.028, -0.034), 0.012, 8), color=BROWN)


# ═════════════════════════════ 1031 the carousel ═════════════════════════════

@landmark(1031, budget=30000, hangs=True)
def carousel(k: Kit) -> None:
    k.overflow[:] = [0.014] * 6
    W, H, D = k.w, k.h, k.d
    top = H / 2
    k.gap = 0.05
    R, r = D / 2 - 0.18, 0.42
    xa, xb = -W / 2 + D / 2 + 0.05, W / 2 - r - 0.05
    d = xb - xa
    th = math.acos((R - r) / d)
    yb = top - 0.15                                      # middle of the beam

    def arc(cx, rad, a0, a1, n):
        return [(cx + rad * math.cos(a), rad * math.sin(a)) for a in np.linspace(a0, a1, n)]
    pa = arc(xa, R, th, TAU - th, 26)
    pb = arc(xb, r, -th, th, 12)
    line = lambda p, q, n: [tuple(np.array(p) + (np.array(q) - np.array(p)) * i / n) for i in range(1, n)]
    path2 = pa + line(pa[-1], pb[0], 12) + pb + line(pb[-1], pa[0], 12)
    P = np.array([(x, yb, z) for x, z in path2])
    ib = [(-0.03, -0.05), (0.03, -0.05), (0.03, -0.04), (0.006, -0.036), (0.006, 0.036), (0.03, 0.04), (0.03, 0.05), (-0.03, 0.05), (-0.03, 0.04), (-0.006, 0.036), (-0.006, -0.036), (-0.03, -0.04)]
    k.add('gloss', sweep([(x * 1.5, y) for x, y in ib], P, closed=True), color='#e6ab35', uv='box')
    k.add('metal', tube(P - (0, 0.075, 0), 0.007, 5, smooth=0, closed=True), color='#4b4640', crevice=0)
    Q = np.vstack([P, P[:1]])
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))])
    pos = lambda s: np.array([np.interp(s % L[-1], L, Q[:, j]) for j in range(3)])
    # hangers
    for i in range(18):
        p = pos((i + 0.5) / 18 * L[-1])
        k.add('paint', box(0.09, 0.012, 0.09), at=(p[0], top - 0.006, p[2]), color=BROWN)
        k.add('paint', box(0.016, top - yb - 0.04, 0.05), at=(p[0], (top + yb + 0.05) / 2, p[2]), color=BROWN)
    # wheels with spokes
    for cx, rad, ns in ((xa, R - 0.07, 10), (xb, r - 0.07, 6)):
        t = 0.02 + rad * 0.018
        ringp = [(cx + rad * math.cos(a), yb - 0.02, rad * math.sin(a)) for a in np.linspace(0, TAU, 40 if rad > 1 else 22, endpoint=False)]
        k.add('gloss', sweep(rrect(t, t * 1.7, t * 0.3, 2), ringp, closed=True), color=ORANGE, uv='box')
        hub = 0.07 + rad * 0.05
        for i in range(ns):
            a = i / ns * TAU
            c_, s_ = math.cos(a), math.sin(a)
            k.add('gloss', bar((cx + hub * 0.8 * c_, yb - 0.02, hub * 0.8 * s_), (cx + rad * c_, yb - 0.02, rad * s_), t * 1.1, t * 0.8), color=ORANGE, uv='box')
        k.add('gloss', lathe([(0, -0.05), (hub * 0.6, -0.05), (hub, -0.03), (hub, 0.03), (hub * 0.5, 0.045), (hub * 0.4, top - yb + 0.02)], 20, sharp=40), at=(cx, yb - 0.02, 0), color=BROWN)
        k.add('gloss', lathe([(0, -0.058), (hub * 0.42, -0.058), (hub * 0.42, -0.05)], 14), at=(cx, yb - 0.02, 0), color=YELLOW)
    # what hangs on it
    lo_, hi_ = xa - R, xb + r
    names = [('XXL', 0.385), ('XL', 0.30), ('L', 0.232), ('M', 0.178), ('S', 0.136), ('XS', 0.104)]
    ends = [0.235, 0.42, 0.575, 0.715, 0.86, 9.0]        # share of the length at which the next size begins
    tone = [CREAM, '#e0a63a', '#c9581c']
    s, i = 0.2, 0
    parts: dict[tuple[str, str], list[Geo]] = {}
    put = lambda slot, col, g: parts.setdefault((slot, col), []).append(g._like(uv=None))
    while s < L[-1] - 0.16:
        p = pos(s)
        a = pos(s + 0.02) - p
        yaw = -math.degrees(math.atan2(a[2], a[0]))
        u = (p[0] - lo_) / (hi_ - lo_)
        nm, z_ = names[next(j for j, e_ in enumerate(ends) if u < e_)]
        sc = z_ / 0.355
        w_, h_, d_ = z_ * 1.22, z_ * 0.84, z_ * 0.86
        f = lambda g: g.rot(y=yaw + k.r(-3, 3)).move(*p)
        put('paint', '#2b2320', f(box(0.05 * sc + 0.02, 0.05, 0.075).move(y=-0.05)))
        ty = top - 0.225 - yb
        put('metal', STEEL, f(rod((0, -0.07, 0), (0, ty + 0.012, 0), 0.0045 * (0.5 + sc / 2), 5)))
        c_ = tone[i % 3]
        turn = yaw + k.r(-4, 4)
        f = lambda g: g.rot(y=turn).move(*p)
        put('paint', c_, f(box(w_, h_, d_, 0.004 * sc + 0.0005, 1).move(y=ty - h_ / 2)))
        e = 0.0012
        put('paint', BROWN, f(box(0.07 * sc + 0.003, h_ + 2 * e, d_ + 2 * e).move(x=-w_ * 0.27, y=ty - h_ / 2)))
        if sc > 0.45:                                    # its size, legible on both sides
            word = lettering(nm, h_ * 0.42, 0.22, 0.16, 2).move(w_ * 0.12, ty - h_ * 0.55, d_ / 2 + e)
            for q in (0, 180):
                put('paint', BROWN if c_ != tone[2] else CREAM, f(word.rot(y=q) if q else word))
        s += w_ * 1.62
        i += 1
    for (slot, col), gs in parts.items():
        k.add(slot, join(gs), color=col, uv='box', crevice=0.4)


# ═════════════════════════════ 1032 the spiral chute ═════════════════════════════

@landmark(1032, budget=9000, hangs=True)
def chute(k: Kit) -> None:
    W, H, D = k.w, k.h, k.d
    R = min(W, D) / 2 - 0.02
    y0, y1 = -H / 2, H / 2
    turns, n = 2.75, 88
    k.add('gloss', cyl(0.036, H, seg=16), color=BROWN)
    k.add('gloss', lathe([(0.036, 0), (0.11, 0), (0.11, 0.012), (0.05, 0.03), (0.036, 0.06)], 18, sharp=40), at=(0, y0, 0), color=BROWN)
    a_end = 90.0                                         # leaves towards +Z
    ang = lambda t: (a_end + 360 * turns * t) * DEG
    yy = lambda t: y0 + 0.07 + (H - 0.3) * t

    def ring(sec, t):
        a = ang(t)
        return [(q * math.cos(a), yy(t) + v, q * math.sin(a)) for q, v in sec]
    floor_ = [(0.03, 0.02), (R * 0.55, 0.0), (R - 0.03, 0.012), (R - 0.008, 0.03), (R - 0.008, 0.018), (R - 0.03, -0.002), (R * 0.55, -0.014), (0.03, 0.008)]
    lip = [(R - 0.012, 0.01), (R - 0.004, 0.13), (R + 0.002, 0.135), (R + 0.006, 0.13), (R + 0.0, -0.01), (R - 0.03, -0.022)]
    fix = lambda g: g if (lambda p: np.einsum('ij,ij->i', p[:, 0], np.cross(p[:, 1], p[:, 2])).sum())(g.v[g.lv][g.triangulate()]) >= 0 else g.flip()
    k.add('metal', fix(loft([ring(floor_, i / n) for i in range(n + 1)], sharp=40)), color='#c4c2b8', uv='box')
    k.add('gloss', fix(loft([ring(lip, i / n) for i in range(n + 1)], sharp=40)), color=YELLOW, uv='box')
    # arms to the wall
    for t in (0.12, 0.42, 0.72, 0.985):
        y = y0 + H * t
        k.add('gloss', rod((0, y, 0), (W / 2 - 0.012, y, 0), 0.014, 10), color=BROWN)
        k.add('gloss', box(0.012, 0.11, 0.11, 0.003, 1), at=(W / 2 - 0.006, y, 0), color=BROWN)
        k.add('gloss', cyl(0.048, 0.05, seg=14), at=(0, y, 0), color=ORANGE)
    # travellers
    for t, s in ((0.86, 0.15), (0.66, 0.125), (0.47, 0.1), (0.3, 0.085), (0.13, 0.07)):
        a = ang(t)
        q = R * 0.66
        with k.frame(at=(q * math.cos(a), yy(t) + 0.004 + s * 0.42, q * math.sin(a)), rot=(0, -math.degrees(a) + k.r(-14, 14), -9)):
            k.add('cardboard', box(s, s * 0.8, s * 1.25, 0.002, 1), color='#ffffff')
            k.add('paint', box(s + 0.002, s * 0.8 + 0.002, 0.012), color=k.choice([ORANGE, CREAM, BROWN]))


# ═════════════════════════════ 1033 / 1034 index wall ═════════════════════════════

CARDS = ['TO DO', 'MISC', 'MISC 2', 'LATER', 'NEVER', 'OLD', 'OLDER', 'FINAL', 'FINAL 2', 'FINAL 3', 'KEYS', 'NOT KEYS', 'A - AB', 'AC', 'IDEAS', 'BAD IDEAS', 'EXCUSES', 'Q5', 'URGENT 1974',
         'LOST', 'FOUND', 'MINUTES', 'HOURS', 'STRING', 'MORE STRING', 'TINY', 'VERY TINY', 'LEFT', 'RIGHT', 'CEO', 'EX-CEOS', 'BUDGET', 'NO BUDGET', 'WHY', 'BECAUSE', 'PENS', 'LIDS', 'SCOPE', 'CREEP', 'X',
         'DRAFT', 'DRAFT 2', 'UNREAD', 'SMALL PRINT', 'TAPE', 'RED TAPE', 'THINGS', 'OTHER THINGS', 'ODD', 'EVEN', 'MONDAYS', 'FRIDAYS', 'APOLOGIES', 'SPARE LIDS']


#: Heights of the rows, the same on every wall: the joint above row 7 lies on the cap of the door's casing.
JOINT = 2.4285


def rows() -> list[tuple[float, float]]:
    """(lower edge, height) of every row: each 0.9 of the one below."""
    base, top = 0.16, 4.0 - 0.1
    hs = [0.43 * 0.9 ** i for i in range(20)]
    low, high = hs[:7], [h for h in hs[7:] if h > 0.095]
    low = [h * (JOINT - base) / sum(low) for h in low]
    high = [h * (top - JOINT) / sum(high) for h in high]
    out, y = [], base
    for h in low + high:
        out.append((y, h))
        y += h
    return out


@landmark(1033, budget=25000)
def index_wall(k: Kit, door=False) -> None:
    W, H, D = k.w, k.h, 0.03                             # the cladding; the box is 16 cm deep for the open drawers above 2.45 m
    k.gap = 0.14
    z0 = -k.d / 2
    lin3 = (222, 182, 138)
    wood = lambda: ('#%02x%02x%02x' % tuple(int(c * f) for c, f in zip(lin3, [k.r(0.82, 1.06)] * 3)))
    pile: list[str] = []

    def card() -> str:
        """Every word once before one comes again."""
        if not pile:
            pile.extend(sorted(CARDS, key=lambda _: k.r()))
        return pile.pop()
    PAPER = ['#eadfc4', '#efe6d0', '#e2d2ac', '#d8c79f']
    post = 0.6 + 0.108                                   # outer edge of the timber casing round the door

    def front(x0, x1, a, b, row, z=0.0, tone=None, rot=(0, 0, 0), slot='oak', name=None) -> None:
        """One drawer front with holder, card and knob between the given edges; `z` = how far it is pulled out."""
        w_, h_ = x1 - x0, b - a
        h = h_
        t = 0.017 + k.r(-0.0012, 0.0012)
        e = 0.0028 if row < 4 else 0.0022
        vs = [(-w_ / 2, -h_ / 2, 0.0055), (w_ / 2, -h_ / 2, 0.0055), (w_ / 2, h_ / 2, 0.0055), (-w_ / 2, h_ / 2, 0.0055),
              (-w_ / 2, -h_ / 2, t - e), (w_ / 2, -h_ / 2, t - e), (w_ / 2, h_ / 2, t - e), (-w_ / 2, h_ / 2, t - e),
              (-w_ / 2 + e, -h_ / 2 + e, t), (w_ / 2 - e, -h_ / 2 + e, t), (w_ / 2 - e, h_ / 2 - e, t), (-w_ / 2 + e, h_ / 2 - e, t)]
        fs = [[8, 9, 10, 11]] + [[4 + j, 4 + (j + 1) % 4, 8 + (j + 1) % 4, 8 + j] for j in range(4)]
        if row < 7 or z:
            fs += [[j, (j + 1) % 4, 4 + (j + 1) % 4, 4 + j] for j in range(4)]
        with k.frame(at=((x0 + x1) / 2, (a + b) / 2, z), rot=rot):
            k.add(slot, Geo(vs, fs, sharp=25), color=tone or wood(), grain='x', uv='box', cull=False, crevice=0.6)
            cw_, ch = h * 0.54, h * 0.21
            if w_ < cw_ * 1.2:
                return
            yc = h * 0.17
            tilt = k.r(-1.5, 1.5) if k.r() < 0.2 else 0
            if name and name.startswith('~'):            # its card has slipped
                name, tilt = name[1:], -7.5
            room = D - t - 0.0008 if not z else 0.02
            if row < 6:                                  # card holder: a cast frame with a lip to pull the card out by
                g = prism(rrect(cw_, ch, ch * 0.1, 1), min(0.0052, room), holes=[rrect(cw_ * 0.87, ch * 0.66)]).drop('nz')
                k.add('brass', g, at=(0, yc, t + min(0.0052, room) / 2), color='#fff2d8', uv='box', cull=False, crevice=0.3)
                k.add('brass', box(cw_ * 0.3, ch * 0.13, min(0.0068, room)).drop('nz'), at=(0, yc - ch * 0.40, t + min(0.0068, room) / 2), color='#fff2d8', uv='box', cull=False, crevice=0.3)
                for sx in (-1, 1) if row < 4 else ():
                    k.add('metal', disc(ch * 0.055, 6, axis='z'), at=(sx * cw_ * 0.468, yc, t + min(0.0052, room) + 0.0003), color='#5b5040', cull=False, crevice=0, uv='box')
            elif row < 9:
                k.add('brass', prism(rrect(cw_, ch), 0.0022, holes=[rrect(cw_ * 0.86, ch * 0.68)]).drop('nz'), at=(0, yc, t + 0.0011), color='#b9ad97', uv='box', cull=False, crevice=0.3)
            else:
                flat(k, 'brass', cw_, ch, (0, yc, t), '#b9ad97', lift=0.0006)
            flat(k, 'paper', cw_ * 0.86, ch * 0.66, (0, yc, t), k.choice(PAPER), (0, 0, tilt), lift=0.0009)
            if row < 7:
                text(k, name or card(), ch * 0.34, at=(0, yc + (ch * 0.07 if row < 3 else 0), t + 0.0010), rot=(0, 0, tilt), color='#3a2a22', weight=0.18, seg=2, fit=cw_ * 0.74)
                if row < 3:
                    flat(k, 'paint', cw_ * 0.5, ch * 0.045, (0, yc - ch * 0.2, t + 0.0011), '#a33b1c', (0, 0, tilt), lift=0.0002)
            else:
                flat(k, 'paint', cw_ * 0.5, ch * 0.16, (0, yc, t + 0.0010), '#4a372c', lift=0.0002)
            yp = -h * 0.2
            pr = h * 0.078
            if row < 6:                                  # turned knob: rose, neck, ball with a flat face
                prof = [(pr * 1.18, 0), (pr * 1.18, room * 0.10), (pr * 1.0, room * 0.17), (pr * 0.52, room * 0.27), (pr * 0.50, room * 0.44), (pr * 0.90, room * 0.62), (pr, room * 0.78), (pr * 0.82, room * 0.95), (0, room)]
                if row > 3:
                    prof = [prof[0], *prof[2:5], *prof[6:]]
                k.add('brass', lathe(prof, (16 if W < 4 else 14) if row < 4 else 11, sharp=48).rot(x=90), at=(0, yp, t), color='#fff2d8', uv='box', crevice=0.3)
            elif row < 9:
                prof = [(pr * 0.7, 0), (pr * 0.62, room * 0.45), (pr, room * 0.72), (pr * 0.8, room * 0.96), (0, room)]
                k.add('brass', lathe(prof, 8, sharp=60).rot(x=90), at=(0, yp, t), color='#c2b69e', uv='box', crevice=0.3)
            else:
                k.add('brass', lathe([(pr, room * 0.1), (0, room)], 6, sharp=20).rot(x=90), at=(0, yp, t), color='#c2b69e', uv='box', crevice=0)

    def pulled(x0, x1, a, b, row, z, kind) -> None:
        """A drawer that stands open: its box, and what is in it. 'cards' spill over the front, 'roll' = a plan has jammed it."""
        w_, h_ = x1 - x0, b - a
        cx = (x0 + x1) / 2
        for sx in (-1, 1):
            k.add('oak', box(0.008, h_ * 0.8, z), at=(cx + sx * (w_ / 2 - 0.012), a + h_ * 0.43, 0.006 + z / 2), color='#a98a66', grain='z', cull=False)
        k.add('oak', box(w_ - 0.02, 0.006, z), at=(cx, a + h_ * 0.05, 0.006 + z / 2), color='#8d7152', grain='x', cull=False)
        if kind == 'cards':
            n = max(5, int(z / 0.007))
            for i in range(n):
                u = (i + 0.5) / n
                ch_ = h_ * k.r(0.80, 0.93)
                k.add('paper', plane(w_ * k.r(0.80, 0.88), ch_), at=(cx + k.r(-0.004, 0.004), a + 0.01 + ch_ / 2 + (0.02 if k.r() < 0.2 else 0), 0.008 + u * (z - 0.004)), rot=(k.r(-7, 2), 0, k.r(-1.5, 1.5)), color=k.choice(PAPER), cull=False, crevice=0.2)
            for i in range(3):                           # over the edge
                q = w_ * k.r(0.30, 0.42)
                k.add('paper', plane(q, h_ * 0.62), at=(cx + (i - 1) * w_ * 0.25, b - h_ * k.r(0.16, 0.3), z + 0.0215 + i * 0.0012), rot=(k.r(-5, 1), 0, k.r(-26, 26)), color=PAPER[i], cull=False, crevice=0.2)
        elif kind == 'roll':
            r_ = h_ * 0.16
            g = cyl(r_, 0.13, seg=14, axis='z', caps='none')
            for q in range(3):
                k.add('paper', g, at=(cx + (q - 1) * r_ * 2.05, b + r_ * 0.35 - 0.02 * (q != 1), 0.086 + 0.004 * q), rot=(6 + q * 2, (q - 1) * 7, 0), color=('#dfe6e6', '#e8dfc8', '#5f86a3')[q], cull=False)
        front(x0, x1, a, b, row, z=z)

    # what stands open: (height in the wall, share of the width, how far, what is in it)
    want = {'door': [(2.62, 0.24, 0.055, 'cards'), (3.04, 0.76, 0.07, 'cards'), (3.30, 0.10, 0.05, '')],
            330: [(2.98, 0.60, 0.09, 'cards'), (2.55, 0.86, 0.065, 'cards'), (3.22, 0.30, 0.05, ''), (3.18, 0.80, 0.0, 'hole')],
            290: [(2.55, 0.62, 0.075, 'cards'), (3.02, 0.42, 0.10, 'roll'), (2.78, 0.90, 0.05, 'cards')],
            230: [(2.55, 0.72, 0.06, 'cards'), (2.78, 0.30, 0.085, 'roll'), (3.24, 0.60, 0.05, 'cards')],
            210: [(3.02, 0.33, 0.07, 'cards'), (3.24, 0.80, 0.0, 'hole'), (2.55, 0.90, 0.05, 'cards')]}['door' if door else round(W * 100)]
    AJAR = {(1, 1): 0.009, (3, 2): 0.0085, (5, 4): 0.0095}
    with k.frame(at=(0, k.y0, z0)):
        # carcass: what shows in the gaps, as good as black
        segs = [(-W / 2, -post, 0, JOINT), (post, W / 2, 0, JOINT), (-W / 2, W / 2, JOINT, H)] if door else [(-W / 2, W / 2, 0, H)]
        for x0, x1, a, b in segs:
            k.add('walnut', dense(plane(x1 - x0, b - a), 0.4, 'xy').move((x0 + x1) / 2, (a + b) / 2, 0.0025), color='#241610', uv='box', cull=False, crevice=0)
            if a == 0:
                k.add('walnut', dense(box(x1 - x0, 0.16 - 0.012, 0.022, 0.003, 1), 0.5, 'x'), at=((x0 + x1) / 2, (0.16 - 0.012) / 2, 0.011), color='#7d5f49', grain='x')
        top = H - 0.1
        k.add('walnut', dense(box(W, H - top - 0.004, 0.028, 0.004, 1), 0.5, 'x'), at=(0, (H + top + 0.004) / 2, 0.014), color='#7d5f49', grain='x')
        for row, (y, h) in enumerate(rows()):
            spans = [(-W / 2, -post), (post, W / 2)] if door and y < JOINT - 0.01 else [(-W / 2, W / 2)]
            g = 0.0056 if row < 6 else 0.0046
            for q, (xa, xb) in enumerate(spans):
                n = max(1, round((xb - xa) / (h * 1.42)))
                dw = (xb - xa) / n
                hit = [(int(u * n), z, kd) for yy, u, z, kd in want if y <= yy < y + h]
                for i in range(n):
                    x0, x1 = xa + i * dw + g / 2, xa + (i + 1) * dw - g / 2
                    a, b = y + g / 2, y + h - g / 2
                    op = next(((z, kd) for j, z, kd in hit if j == i), None)
                    if op and op[1] == 'hole':           # somebody took this one home
                        flat(k, 'plastic', x1 - x0, b - a, ((x0 + x1) / 2, (a + b) / 2, 0.0032), '#070504')
                        for sx in (-1, 1):
                            k.add('oak', box(0.007, 0.012, 0.016), at=((x0 + x1) / 2 + sx * ((x1 - x0) / 2 - 0.004), a + 0.008, 0.009), color='#8d7152')
                        k.add('paper', plane((b - a) * 0.62, (b - a) * 0.4), at=((x0 + x1) / 2 + 0.01, a + (b - a) * 0.3, 0.012), rot=(-8, 0, -9), color='#efe6d0', cull=False)
                        continue
                    if op:
                        pulled(x0, x1, a, b, row, op[0], op[1])
                        continue
                    tone, name, slot, rot, z = None, None, 'oak', (0, 0, 0), 0.0
                    if (round(W * 100), row, i) in ((330, 2, 3), (230, 1, 0)):     # the replacement
                        tone, name, slot = '#6f8060', 'SPARE' if W > 3 else 'STEEL AGE', 'paint'
                    if (row, i) in AJAR and not door:
                        rot = (0, -math.degrees(math.asin(AJAR[(row, i)] / (x1 - x0))), 0)
                    if not door and (row, i) in ((2, 2), (4, 1)):
                        name = '~' + card()
                    front(x0, x1, a, b, row, z, tone, rot, slot, name)


@landmark(1034, budget=25000)
def index_wall_door(k: Kit) -> None:
    index_wall(k, door=True)


# ═════════════════════════════ 1036 the mail cart ═════════════════════════════

@landmark(1036, budget=16000)
def on_the_way(k: Kit) -> None:
    (size_checker if k.h < 0.6 else mail_cart)(k)


def size_checker(k: Kit) -> None:
    """Stands across the rollers since 1974 and prints a label for whatever is too big. So far everything was. `color` = enamel."""
    w, h, d = k.w, 0.45, 0.55                            # the case itself; below it hang the labels, behind it the bars reach the far rail
    en = k.accent('#83903f')
    k.gap = 0.03
    rail = 0.055
    bw = w - 0.07
    with k.frame(at=(0, k.y0 + k.h - h, (k.d - d) / 2)):
        # two flat bars from rail to rail, clamped at the near one; the bed plate on them
        for s in (-1, 1):
            x = s * (w / 2 - 0.05)
            k.add('metal', box(0.045, 0.008, d / 2 + 0.25 + 0.33, 0.0015, 1), at=(x, rail + 0.004, (0.25 - d / 2 - 0.33) / 2), color='#a9afb5', grain='z')
            k.add('metal', box(0.045, 0.075, 0.006, 0.0015, 1), at=(x, rail - 0.030, 0.256), color='#a9afb5')
            for y in (rail - 0.012, rail - 0.048):
                bolts(k, [(x, y, 0.259)], 0.0075)
        k.add('paint', box(w, 0.012, 0.44, 0.003, 1), at=(0, rail + 0.014, 0.0), color=BROWN)
        y0, y1 = rail + 0.020, 0.335
        # enamel case with a sloping face, cream band below it
        side = round_poly([(-0.205, y0), (0.205, y0), (0.205, y0 + 0.105), (0.115, y1), (-0.205, y1)], [0.012, 0.012, 0.03, 0.05, 0.05], 6)
        k.add('gloss', dense(prism(side, bw, 0.010, 3).rot(y=-90), 0.12, 'xy'), at=(0, 0, 0), color=en)
        for s in (-1, 1):                                # cooling slots in the cheeks
            for i in range(5):
                k.add('plastic', prism(rrect(0.13, 0.008, 0.004, 3), 0.001).drop('nz').rot(y=90 * s), at=(s * (bw / 2 + 0.0006), y0 + 0.055 + i * 0.020, -0.075), color=DARK, uv='box', cull=False, crevice=0)
        zf = 0.2055
        k.add('gloss', prism(rrect(bw - 0.05, 0.072, 0.012, 4), 0.006, 0.002, 1), at=(0, y0 + 0.052, zf + 0.002), color=CREAM)
        text(k, 'NOTHING', 0.021, at=(-bw / 2 + 0.042, y0 + 0.061, zf + 0.005), color=INK, align='left', weight=0.21)
        text(k, 'OVER M', 0.021, at=(-bw / 2 + 0.042, y0 + 0.032, zf + 0.005), color=ORANGE, align='left', weight=0.21)
        # the slot and what hangs out of it: three labels, longer every time
        sx, sw = bw / 2 - 0.095, 0.092
        k.add('chrome', prism(rrect(sw + 0.030, 0.026, 0.008, 3), 0.007, 0.002, 1), at=(sx, y0 + 0.062, zf + 0.007), color=STEEL)
        flat(k, 'plastic', sw + 0.012, 0.009, (sx, y0 + 0.062, zf + 0.0108), DARK)
        path = [(y0 + 0.062, zf + 0.004), (y0 + 0.063, zf + 0.030), (y0 + 0.054, zf + 0.052), (y0 + 0.034, zf + 0.062), (0.040, zf + 0.0645), (-0.012, zf + 0.0640), (-0.052, zf + 0.0600), (-0.066, zf + 0.0560)]
        P = catmull([(0, y, z) for y, z in path], 5)
        k.add('paper', up(sheet(np.array([[(sx + a * sw / 2, y, z) for a in (-1, 1)] for _, y, z in P]), sharp=80, soft=True)), color='#efe6cf', uv='box', cull=False, crevice=0)
        for y in (0.047, -0.010):
            flat(k, 'paint', sw, 0.0022, (sx, y, zf + 0.0650), '#c9bd9c', lift=0.0004)
        text(k, 'XL', 0.034, at=(sx, 0.012, zf + 0.0652), color='#b8371a', weight=0.24, lift=0.0004)
        text(k, 'XXL', 0.026, at=(sx, -0.036, zf + 0.0637), rot=(4, 0, 0), color='#b8371a', weight=0.24, fit=sw * 0.8, lift=0.0008)
        # on the slope: the dial, its lamps, a selector nobody turns
        a = math.degrees(math.atan2(0.09, y1 - y0 - 0.105))
        with k.frame(at=(0, y0 + 0.105 + (y1 - y0 - 0.105) * 0.50, 0.160 + 0.0006), rot=(-a, 0, 0)):
            gauge(k, 0.058, (-bw * 0.24, 0, 0), ('XS', 'S', 'M', 'L', 'XL'), '', needle=128, red=0.4)
            text(k, 'SIZE CHECK', 0.019, at=(bw * 0.20, 0.040, 0), color=CREAM, weight=0.2)
            for i, (c_, on) in enumerate((((0.05, 0.22, 0.03), False), ((0.5, 0.2, 0.012), False), ((0.62, 0.035, 0.012), True))):
                lamp(k, 0.0105, (bw * (0.09 + 0.11 * i), 0.004, 0), c_, on)
            for i, t in enumerate(('YES', 'NO', 'NO')):
                text(k, t, 0.0085, at=(bw * (0.09 + 0.11 * i), -0.021, 0), color=CREAM, weight=0.2, seg=2)
            text(k, 'NEXT SERVICE: 1975', 0.0085, at=(bw * 0.20, -0.044, 0), color=CREAM, weight=0.18, seg=2)
        # a reel of blank labels on top, between two brackets
        R, yr = 0.072, h - 0.0745
        for s in (-1, 1):
            o = round_poly([(-0.045, y1 - 0.006), (0.045, y1 - 0.006), (0.016, yr + 0.018), (-0.016, yr + 0.018)], [0.002, 0.002, 0.014, 0.014], 4)
            k.add('metal', prism(o, 0.004, 0.001, 1).rot(y=-90), at=(sx - 0.004 + s * 0.066, 0, -0.055), color='#a9afb5')
            k.add('metal', lathe([(0.013, 0), (0.013, 0.006), (0.006, 0.010), (0, 0.011)], 12, sharp=40).rot(z=-90 * s), at=(sx - 0.004 + s * 0.068, yr, -0.055), color=STEEL)
        k.add('paper', lathe([(0.020, -sw / 2), (R, -sw / 2), (R, sw / 2), (0.020, sw / 2)], 36, sharp=40).rot(z=90), at=(sx - 0.004, yr, -0.055), color='#efe6cf', uv='box')
        k.add('cardboard', lathe([(0.021, -sw / 2 - 0.001), (0.021, sw / 2 + 0.001)], 20).rot(z=90), at=(sx - 0.004, yr, -0.055), color='#b98f5c', cull=False)
        k.add('metal', cyl(0.0075, 0.15, seg=10, axis='x'), at=(sx - 0.004, yr, -0.055), color='#8f9498')
        # hood where the tape goes in, a carrying handle, the cable
        k.add('gloss', dense(box(0.135, 0.022, 0.040, 0.007, 2), 0.1, 'x'), at=(sx - 0.004, y1 + 0.006, 0.035), color=en.shade(0.9))
        k.add('paper', plane(sw, 0.066).move(y=0.033).rot(x=-38), at=(sx - 0.004, y1 + 0.012, 0.030), color='#efe6cf', uv='box', cull=False, crevice=0)
        k.add('chrome', tube(fillet([(-0.165, y1 - 0.002, -0.09), (-0.165, y1 + 0.040, -0.09), (-0.045, y1 + 0.040, -0.09), (-0.045, y1 - 0.002, -0.09)], 0.016, 4), 0.0065, 10, smooth=0), color=STEEL)
        k.add('rubber', tube(catmull([(-0.13, y0 + 0.035, -0.20), (-0.13, y0 + 0.030, -0.27), (-0.15, rail + 0.018, -0.36), (-0.17, rail + 0.016, -0.50), (-0.17, rail + 0.016, -0.598)], 6), 0.006, 8, smooth=0), color='#1d1a17')


def mail_cart(k: Kit) -> None:
    """What holds the canvas of the mail cart: tray, castors, leather corners, hem, print and post. The four cloth panels themselves are
    solids of the level (CART in sc103.ts): large pale faces look clean only with a light map, light per vertex leaves them mottled.
    Panels: outer faces at x = ±0.355, z = ±0.305, from 0.17 to 1.125 m above the floor."""
    w, h, d = k.w, k.h, k.d
    k.overflow[2] = 0.034                                # a poster tube looks out
    k.accent('#d9c596')
    GREY = '#a9a89e'
    LEATHER = lin('#5c2c17')
    cx, cz, yb, yt = 0.355, 0.305, 0.17, 1.125
    with k.frame(at=(0, k.y0, 0)):
        H = 0.0
        for sx in (-1, 1):
            for sz in (-1, 1):
                r = 0.055
                with k.frame(at=(sx * (w / 2 - 0.09), 0, sz * (d / 2 - 0.09)), rot=(0, k.r(-28, 28), 0)):
                    k.add('rubber', lathe([(0, -0.014), (r - 0.004, -0.014), (r, -0.009), (r, 0.009), (r - 0.004, 0.014), (0, 0.014)], 24, sharp=40).rot(z=90), at=(0, r, -0.018), color='#2a2622')
                    k.add('metal', lathe([(0, -0.0155), (r * 0.42, -0.0155), (r * 0.42, 0.0155), (0, 0.0155)], 14, sharp=40).rot(z=90), at=(0, r, -0.018), color=GREY)
                    for q in (-1, 1):
                        k.add('metal', prism(round_poly([(-0.034, 0.0), (0.012, -0.0), (0.030, 0.066), (-0.030, 0.066)], 0.006, 2), 0.003).rot(y=90), at=(q * 0.020, r * 0.86, 0.0), color=GREY)
                    k.add('metal', box(0.062, 0.006, 0.066, 0.002, 1), at=(0, r * 0.86 + 0.068, 0.0), color=GREY)
                    H = r * 0.86 + 0.071
        # tray of pressed steel with a rubber bumper round it
        k.add('gloss', dense(prism(rrect(w - 0.03, d - 0.03, 0.06, 6), 0.052, 0.006, 2).rot(x=-90), 0.2, 'xz'), at=(0, H + 0.026, 0), color=ORANGE)
        k.add('rubber', tube(np.array([(a, H + 0.026, -b) for a, b in rrect(w - 0.018, d - 0.018, 0.066, 6)]), 0.0085, 8, closed=True, smooth=0), color='#2a2622')
        # leather corners, riveted; the hem over the rail
        for sx in (-1, 1):
            for sz in (-1, 1):
                r = 0.0095
                arc_ = [(cx - r + 0.003 + r * math.cos(t), cz - r + 0.003 + r * math.sin(t)) for t in np.linspace(0, math.pi / 2, 5)]
                prof = [(cx + 0.003, cz - 0.075), *arc_, (cx - 0.075, cz + 0.003)]
                g = sheet(np.array([[(sx * a, y, sz * b) for a, b in prof] for y in np.linspace(yb, yt, 4)]), sharp=70, soft=True)
                fn, _ = g.face_normals()
                cn = g.v[g.lv].reshape(-1, 4, 3).mean(1)
                k.add('leather', g if (fn[:, 0] * cn[:, 0] + fn[:, 2] * cn[:, 2]).sum() > 0 else g.flip(), color=LEATHER, uv='box', cull=False, crevice=0)
                for y in np.linspace(yb + 0.05, yt - 0.06, 6):
                    k.add('brass', lathe([(0.0062, 0), (0.0052, 0.002), (0, 0.0032)], 8, sharp=80).rot(x=90, y=90 * sx), at=(sx * (cx + 0.003), y, sz * (cz - 0.062)), color='#fff2d8')
                    k.add('brass', lathe([(0.0062, 0), (0.0052, 0.002), (0, 0.0032)], 8, sharp=80).rot(x=90 * sz), at=(sx * (cx - 0.062), y, sz * (cz + 0.003)), color='#fff2d8')
        k.add('leather', tube(np.array([(a, yt + 0.002, -b) for a, b in rrect(2 * cx - 0.008, 2 * cz - 0.008, 0.014, 5)]), 0.0145, 8, closed=True, smooth=0), color=LEATHER, uv='box')
        # print on the cloth
        for yaw, at_, wide_, small_ in ((0, cz, 2 * cx, 'REAL, ON PAPER'), (180, cz, 2 * cx, 'REAL, ON PAPER'), (90, cx, 2 * cz, 'NOTHING OVER M'), (270, cx, 2 * cz, 'NOTHING OVER M')):
            with k.frame(rot=(0, yaw, 0)):
                text(k, 'MAIL', 0.165, at=(0, 0.80, at_), color='#3a2115', stencil=True, fit=wide_ * 0.62, weight=0.21, seg=4, lift=0.0010)
                text(k, small_, 0.046, at=(0, 0.655, at_), color='#a03a10', fit=wide_ * 0.62, weight=0.21, seg=3, lift=0.0010)
        cx, cz = cx - 0.02, cz - 0.02
        # contents, heaped just below the rim
        yf = yt - 0.20
        k.add('felt', prism(rrect(2 * cx - 0.06, 2 * cz - 0.06, 0.08, 4), 0.002).drop('nz').rot(x=-90), at=(0, yf, 0), color='#3a2c1c', cull=False, uv='box', crevice=0)
        for i in range(22):
            ww, dd = k.r(0.17, 0.27), k.r(0.11, 0.18)
            md = math.hypot(ww, dd) / 2
            rx_, rz_ = max(0.0, cx * 0.92 - md), max(0.0, cz * 0.92 - md)
            c = k.choice(('#ece6d6', '#e2d3ad', '#efe9dc', '#d79a3c', '#ece6d6', '#c65a2a'))
            with k.frame(at=(k.r(-rx_, rx_), yf + 0.0065 * i + 0.012, k.r(-rz_, rz_)), rot=(k.r(-15, 15), k.r(0, 360), k.r(-13, 13))):
                th = k.r(0.004, 0.018)
                k.add('paper', box(ww, th, dd, 0.0015, 1), color=c)
                if i % 2:
                    k.add('paint', plane(0.022, 0.026, axis='y'), at=(ww / 2 - 0.018, th / 2 + 0.0006, -dd / 2 + 0.022), color=k.choice(('#a92a20', '#1f8f86', '#b8621a')), cull=False, uv='box', crevice=0)
        k.add('cardboard', cyl(0.034, 0.46, seg=16), at=(cx * 0.60, yt - 0.18, -cz * 0.5), rot=(-10, 0, -10), color='#ffffff')
        k.add('plastic', cyl(0.0348, 0.014, seg=16).move(0, 0.226, 0).rot(x=-10, z=-10), at=(cx * 0.60, yt - 0.18, -cz * 0.5), color='#e8e5dc')


# ═════════════════════════════ 1038 the rug at the dispatch desk ═════════════════════════════

@landmark(1038, budget=22000)
def desk_rug(k: Kit) -> None:
    """Five stripes that turn round and leave, like the ones on the walls. Bound in brown, fringed on the narrow sides, and one corner that
    the chair keeps catching. `color` = ground."""
    from kinds import lounge as L
    W, D, T = k.w, k.d, 0.011
    k.gap = 0.05
    k.overflow[2] = 0.035
    fr, e = 0.075, 0.020
    w, d = W - 2 * fr, D - 0.01
    ground = k.accent('#c4ab78')
    n0 = len(k.parts)
    # ground, then four bands from the left edge round a quarter turn to the front edge, and the disc they came from
    s = 0.125
    cols = ['#3f2114', '#a83f1c', '#dc7426', '#e6b03a']
    regs = []
    cx, cy = w * 0.10, -d * 0.18

    def bent(q0, q1, m=40):
        f = lambda q: [(-W, cy + q)] + [(cx + q * math.cos(t), cy + q * math.sin(t)) for t in np.linspace(math.pi / 2, 0, m)] + [(cx + q, -D * 2)]
        return f(q1) + f(q0)[::-1]
    for i in range(4):
        regs.append((bent(0.30 + s * i, 0.30 + s * (i + 1)), i + 1))
    regs.append((L.circle(-w * 0.27, -d * 0.24, 0.27, 90), 2))
    regs.append((L.circle(-w * 0.27, -d * 0.24, 0.165, 72), 4))
    o = np.array(rrect(w, d, 0.02, 3))
    pts = []
    for a, b in zip(o, np.roll(o, -1, 0)):
        n = max(1, round(np.linalg.norm(b - a) / 0.09))
        pts += [tuple(a + (b - a) * i / n) for i in range(n)]
    P, Tn, lab = L.planar(L.inset(pts, e * 0.8), regs, 0.12)
    ph = [k.r(0, 6.28) for _ in range(4)]

    def abrash(p, n_):                                   # dye lots across the weave, worn paler where feet go
        walk = np.exp(-(((p[:, 0] - 0.1) / 0.7) ** 2 + ((p[:, 2] + 0.3) / 0.45) ** 2))
        return 1 + 0.05 * (np.sin(p[:, 0] * 5.3 + ph[0]) * 0.5 + np.sin(p[:, 0] * 13.1 + ph[1]) * 0.35 + np.sin(p[:, 2] * 3.7 + ph[2]) * 0.3) + 0.09 * walk
    for i in np.unique(lab):
        k.add('boucle', L._faceup(P, Tn[lab == i], T), color=ground if i == 0 else lin(cols[i - 1]), uv='box', grain='x', cull=False, crevice=0, vcol=abrash)
    # whipped edge: a round bead of wool, with the turns showing
    line = L.inset(pts, e * 0.45)
    Q = np.array([(x, T * 0.52, -y) for x, y in line])
    L_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.vstack([Q, Q[:1]]), axis=0), axis=1))])
    k.add('boucle', sweep([(e * 0.55, -T * 0.4), (e * 0.55, T * 0.15), (e * 0.28, T * 0.62), (-e * 0.28, T * 0.62), (-e * 0.55, T * 0.15), (-e * 0.55, -T * 0.4)], Q, closed=True, sharp=80)._like(uv=None), color='#4a2718', uv='box', cull=False, crevice=0)
    # fringe
    step = 0.017
    n = int((d - 0.03) / step)
    for sx in (-1, 1):
        gs = []
        for i in range(n):
            z = -d / 2 + 0.015 + (d - 0.03) * (i + 0.5) / n
            Lf = fr * k.r(0.78, 0.97)
            sw = k.r(-0.013, 0.013)
            x0 = w / 2 - 0.004
            p = [(sx * x0, T * 0.55, z), (sx * (x0 + 0.014), 0.0052, z), (sx * (x0 + 0.045), 0.0036, z + sw * 0.5), (sx * (x0 + Lf), 0.0028, z + sw)]
            gs.append(sweep([(-0.5, -0.35), (0.5, -0.35), (0.0, 0.65)], p, up=(0, 1, 0), caps=False, sharp=80, scale=lambda u: 0.0070 if u < 0.05 else 0.0085 if u < 0.25 else 0.0066 if u < 0.75 else 0.0105)._like(uv=None))
        k.add('felt', join(gs), color='#e2d5b4', uv='box', cull=False, crevice=0)

    # nothing woven lies perfectly flat: the edge breathes, one corner has been kicked over
    def lie(p):
        x, z = p[:, 0], p[:, 2]
        ed = np.clip(1 - np.minimum(w / 2 - np.abs(x), d / 2 - np.abs(z)) / 0.16, 0, 1.5)
        y = p[:, 1] + 0.0022 * ed ** 2 * (1 + np.sin(x * 4.1 + ph[0]) * np.sin(z * 5.3 + ph[1]))
        u = np.clip((x + z - (w / 2 + d / 2 - 0.30)) / 0.30, 0, 1.6)      # front right corner
        y = y + 0.026 * u ** 2.2
        return np.stack([x - 0.02 * u ** 2, y, z - 0.02 * u ** 2], 1)
    with_y0 = k.y0
    for part in k.parts[n0:]:
        part.P = lie(part.P) + (0, with_y0, 0)


# ═════════════════════════════ 1039 small things ═════════════════════════════

@landmark(1039, budget=9000)
def small(k: Kit) -> None:
    if k.h > 1.0:
        return closet_lamp(k)
    if k.h < 0.05:
        return pallet_cap(k)
    if k.w < 0.45:
        return typed_sheet(k)
    terminal(k)


def pallet_cap(k: Kit) -> None:
    """Print on the cap of a strapped pallet, read from the south; a delivery note in its pouch."""
    k.gap = 0.2
    with k.frame(at=(0, k.y0 + 0.0008, 0), rot=(-90, 0, 0)):
        # the straps run at x = ±0.265 and through the middle: everything keeps clear of them
        for s, h, y in (('THIS PALLET', 0.078, 0.385), ('CONTAINS A', 0.078, 0.275), ('SMALLER', 0.125, 0.125), ('PALLET', 0.125, -0.125)):
            text(k, s, h, at=(0, y, 0), color='#5a2a12', weight=0.21, fit=0.44)     # (no stencil: its loose bits vanish from the coarse levels)
        for x in (-0.395, 0.395):                        # this side up, twice, for people who were not listening
            text(k, '↑', 0.17, at=(x, 0.27, 0), color='#5a2a12', weight=0.2)
            k.add('paint', plane(0.13, 0.013), at=(x, 0.155, 0.0004), color='#5a2a12', uv='box', cull=False, crevice=0)
        with k.frame(at=(0.03, -0.335, 0.0006), rot=(0, 0, -4)):
            k.add('paper', plane(0.30, 0.215), color='#f1e9d6', cull=False, crevice=0)
            k.add('paint', plane(0.30, 0.036), at=(0, 0.0895, 0.0004), color='#b8431a', cull=False, crevice=0, uv='box')
            text(k, 'DELIVERY NOTE', 0.018, at=(0, 0.0895, 0.0006), color='#f1e9d6', weight=0.2)
            for i, t in enumerate(('1 PALLET, XXL', '1 PALLET, XL', '1 PALLET, L', '1 MUG (CEO)')):
                text(k, t, 0.017, at=(-0.13, 0.05 - i * 0.032, 0.0004), color='#2b2b33', align='left', weight=0.17)


def typed_sheet(k: Kit) -> None:
    """The page in the electric typewriter (box = the typewriter's): one sentence that can be read from the chair."""
    from kinds.story import _tw_paper
    k.gap = 0.5
    k.overflow[2] = 0.03
    with k.frame(at=(0, k.y0, 0)):
        _tw_paper(k, -0.0665, 0.1405, 0.212, '#f3efe2', ())
        prof = [(0.1405 + 0.030, -0.0665 + 0.0030), (0.1405 + 0.080, -0.0665 - 0.0190)]
        (y0, z0), (y1, z1) = prof
        tilt = math.degrees(math.atan2(z0 - z1, y1 - y0))
        for i, t in enumerate(('DEAR MVP,', 'PLEASE SHRINK.', 'REGARDS, SCALE')):
            u = 0.80 - i * 0.36
            text(k, t, 0.0118, at=(-0.092, y0 + (y1 - y0) * u, z0 + (z1 - z0) * u + 0.0012), rot=(-tilt, 0, 0), color='#2b2b33', align='left', weight=0.17, track=0.26, seg=2, fit=0.184)


def terminal(k: Kit) -> None:
    """Data terminal with amber phosphor. `color` = case."""
    from kinds import story as S
    k.gap = 0.05
    S._monitor_terminal(k)
    k.parts = [p for p in k.parts if p.slot != 'glow' and not p.slot.startswith('atlas:')]
    w, h, d = k.w, k.h, k.d
    fb = min(0.055, h * 0.15)
    H = h - fb
    cy, zf = fb + H / 2, d / 2 - 0.004
    iw, ih, oy = w * 0.70, H * 0.56, cy + H * 0.075
    amber, dim = (0.95, 0.40, 0.045), (0.42, 0.17, 0.02)
    bul = lambda x, y: 0.017 * (1 - 0.5 * (x / (iw / 2)) ** 2 - 0.5 * (y / (ih / 2)) ** 2) + 0.0010

    def line(s, size, x, y, col, align='left', fit=None) -> float:
        wd = text_width(s, size, 0.17, 0.26)
        if fit and wd > fit:
            size *= fit / wd
            wd = fit
        g = lettering(s, size, 0.17, 0.26, 2, align=align, split=0.6).move(x, y, 0)
        g = g._like(np.stack([g.v[:, 0], g.v[:, 1], g.v[:, 2] + bul(g.v[:, 0], g.v[:, 1])], 1))
        k.add('glow', g, color=col, cull=False, crevice=0)
        return wd
    with k.frame(at=(0, k.y0 + oy, zf - 0.034)):
        x0, z = -iw * 0.42, ih / 9
        line('TRACKING  #MVP-001', z * 0.62, x0, ih * 0.36, dim, fit=iw * 0.84)
        bar_ = plane(iw * 0.84, 0.0016, 12, 1).move(0, ih * 0.28, 0)
        k.add('glow', bar_._like(np.stack([bar_.v[:, 0], bar_.v[:, 1], bul(bar_.v[:, 0], bar_.v[:, 1])], 1)), color=dim, cull=False, crevice=0)
        line('WEIGHT', z * 0.62, x0, ih * 0.17, dim)
        line('5,400 KG', z * 1.15, x0, ih * 0.025, amber, fit=iw * 0.84)
        line('STATUS', z * 0.62, x0, -ih * 0.14, dim)
        wd = line('SCOPE CREEP', z * 1.15, x0, -ih * 0.285, amber, fit=iw * 0.74)
        cur = plane(z * 0.62, z * 1.15).move(x0 + wd + z * 0.62, -ih * 0.285, 0)
        k.add('glow', cur._like(np.stack([cur.v[:, 0], cur.v[:, 1], bul(cur.v[:, 0], cur.v[:, 1])], 1)), color=amber, cull=False, crevice=0, blink=(1.1, 0.0))
    y = fb + (oy - H * 0.34 - fb) * 0.52
    k.add('glow', plane(0.006, 0.0035), at=(w * 0.19 + 0.052, k.y0 + y, zf + 0.0044), color=(0.9, 0.16, 0.02), cull=False)


def closet_lamp(k: Kit) -> None:
    """Enamel shade on a cloth-covered flex, a clear bulb with its filament inside. Hangs from the top of its box; the rim is its lower
    edge. `color` = enamel outside."""
    k.hangs = True
    k.gap = 0.05
    en = k.accent('#6f7a35')
    R = k.w / 2 - 0.004
    yt = k.h / 2
    with k.frame(at=(0, k.y0, 0)):
        hs = R * 0.86
        # deep bowl with a rolled rim; outside and inside are two skins 5 mm apart
        prof = [(R + 0.003, 0.004), (R + 0.0035, 0.0), (R, -0.0002 + 0.001), (R - 0.001, 0.006)]
        arc_ = lambda q: [(q * math.cos(a * DEG) ** 0.92, 0.012 + (hs - 0.012) * math.sin(a * DEG)) for a in np.linspace(3, 78, 12)]
        k.add('gloss', lathe(arc_(R) + [(0.046, hs + 0.004), (0.046, hs + 0.05), (0.036, hs + 0.066), (0.017, hs + 0.078), (0.017, hs + 0.105), (0, hs + 0.107)], 44, sharp=42), color=en)
        k.add('gloss', lathe([(R - 0.003, 0.012), (R - 0.001, 0.003), (R + 0.002, 0.0), (R + 0.004, 0.004), (R + 0.0025, 0.012), (R - 0.0005, 0.016)], 44, sharp=80), color='#1f1a12')
        # vents in the neck
        for i in range(8):
            k.add('plastic', plane(0.009, 0.022), at=(0.0466 * math.sin(i * TAU / 8), hs + 0.028, 0.0466 * math.cos(i * TAU / 8)), rot=(0, i * 45, 0), color=(0.32, 0.16, 0.05), cull=False, crevice=0)
        # inside: cream enamel, hot round the bulb, duller towards the rim
        inner = [(a - 0.006 if a > 0.05 else a * 0.8, b - 0.006) for a, b in arc_(R)]
        inner[0] = (R - 0.0035, 0.010)
        inner += [(0.028, hs - 0.010), (0, hs - 0.012)]
        yb = hs * 0.40
        y0_ = k.y0
        def warm(p, n):
            q = np.sqrt(p[:, 0:1] ** 2 + p[:, 2:3] ** 2)
            up_ = p[:, 1:2] - y0_
            dist = np.sqrt(q ** 2 + (up_ - yb) ** 2)
            f = np.clip((0.092 / np.maximum(dist, 0.05)) ** 2.1, 0.07, 1.5)
            return f * np.array([[0.98, 0.52, 0.17]])
        k.add('glow', lathe(inner, 44, sharp=80).flip(), color=(1, 1, 1), vcol=warm, cull=False, crevice=0)
        # bulb: cap, glass, stem, filament
        k.add('brass', lathe([(0.0135, 0.0), (0.0145, 0.004), (0.0135, 0.008), (0.0145, 0.012), (0.0135, 0.016), (0.0145, 0.020), (0.0205, 0.024), (0.0205, 0.052)], 18, sharp=40), at=(0, yb + 0.046, 0), color='#c9bda6')
        glass = [(0, -0.040), (0.018, -0.0365), (0.031, -0.026), (0.0375, -0.010), (0.0385, 0.004), (0.034, 0.020), (0.024, 0.034), (0.0155, 0.044), (0.0140, 0.050)]
        k.add('clear', lathe(glass, 24, sharp=80), at=(0, yb, 0), color='#241a10', cull=False)
        k.add('glow', lathe([(0.0045, 0.045), (0.0052, 0.024), (0.0012, 0.012), (0.0012, 0.004)][::-1], 8, sharp=80), at=(0, yb, 0), color=(0.9, 0.62, 0.34), cull=False)
        fil = [(0.018 * math.cos(a), 0.006 * math.sin(a * 5) + 0.002, 0.018 * math.sin(a)) for a in np.linspace(0.3, TAU - 0.3, 40)]
        k.add('glow', tube(np.array(fil), 0.0042, 5, smooth=0), at=(0, yb, 0), color=(14.0, 9.0, 4.2), cull=False)
        for a in (0.3, TAU / 2, TAU - 0.3):
            k.add('metal', rod((0.017 * math.cos(a), 0.001, 0.017 * math.sin(a)), (0.0025 * math.cos(a), 0.024, 0.0025 * math.sin(a)), 0.0006, 4), at=(0, yb, 0), color='#8f8a80', cull=False)
        # flex and rose
        top = k.h
        k.add('fabric', cyl(0.0045, top - hs - 0.10, seg=8, caps='none'), at=(0, (top + hs + 0.10) / 2, 0), color='#6b4a2f')
        k.add('gloss', lathe([(0, top - 0.05), (0.012, top - 0.05), (0.020, top - 0.043), (0.052, top - 0.020), (0.056, top - 0.004), (0.056, top - 0.0005)], 24, sharp=40), color='#efe4c8')
