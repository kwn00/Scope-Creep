"""Landmarks of SC-106 "Security Theater".

    1060 proscenium      theatre front in three parts that stand in one plane, told apart by their width:
                         header with crest, columns, rails and footlights (12 × 3.8 × 0.92) · gate with marquee (3.1 × 3.12 × 0.76) ·
                         box office (2 × 2.95 × 0.62)
    1061 baggage stage   conveyor with a small red theatre over the scanner tunnel (3.6 × 2.2 × 0.94)
    1062 rose window     circular tracery window; the firewall laser comes out of its hub · colour = glass
                         taller than wide: lancet window of the same workshop, 3 cm deep, any size (1.3 × 4.8);
                         up to 2 cm deep: a blind arch, frame and a line of light only, for walls that carry a notice
                         wider than 6 m: the net of ribs on the ceiling between two frames of the hall (16 × 0.16 × 3)
    1063 cooling organ   rank of coolant pipes on a wind chest, stands on the cooling units (3.3 × 4.7 × 0.5)
                         lower than 3 m: rack with a door like a side altar, six saints told apart by the size (1.04 × 2.2 × 0.45)
    1064 vault portal    round steel frame around the exit door (4.2 × 3.76 × 0.06)
                         wider than 6 m: a frame of the server hall, pointed arches on the cable trays and one wide arch (16 × 2.64 × 0.3)
    1065 vault leaf      the round door that belongs to it, standing open against the wall (3.4 × 3.24 × 0.55)
    1066 deposit boxes   wall of safe-deposit boxes, 3 cm deep, any size · colour = metal, or paint when the height ends in 1 cm
                         narrower than 1 m: what stands in a wall niche of the hall, hard drives and candles (0.56 × 0.9 × 0.1)
    1067 mainframe       load-bearing computer: tape drives, lamp field, louvred flanks (3.2 × 2.2 × 3.4) · colour = enamel
                         narrower than 1 m: surveillance monitor with its picture, 0.60 = the gate, 0.61 = the luggage (0.6 × 0.45 × 0.22)
    1068 lighting bar    pipe with stage lanterns under the ceiling (4 × 0.58 × 0.5)
                         up to 12 cm deep: a flown cloud, painted plywood on ropes (3 × 0.58 × 0.1)
                         14 cm deep: swagged valance with two sides (4 × 0.62 × 0.14)
                         taller than 1 m: pin rail with the ropes and sandbags of the fly loft (1.3 × 1.4 × 0.12)
    1069 badge lane      two brass-capped posts and padded rails in front of the stage door (2.2 × 1.55 × 0.9)
                         wider than 2.8 m: the front row, tip-up seats in velvet and cast iron (3.2 × 0.95 × 0.88) · colour = velvet

Front = +Z. Pieces that share a place with colliders of the level (posts, barrier, conveyor, mainframe) follow their edges.
"""
from __future__ import annotations

import math

import numpy as np

from kit import *
from landmarks import landmark

from kinds import dressing
from kit.core import Part
from kinds._lettering import lettering, text, width
from kinds.machines import _inset, _bulb_board, _xray_items, dark, dense, gauge, lines, radiograph

LAC = '#4a1218'        # oxblood lacquer
LAC_D = '#2c0c10'
CREAM = '#ecdcb8'
WINE = '#7a1420'
WARM = (1.0, 0.62, 0.27)
IRON = '#3a424c'
STEEL = '#aeb7c0'
DIM = '#7d8791'
W = '#ffffff'


# ═════════════════════════════ shared ═════════════════════════════

def bulbs(k: Kit, pts, nrm, r, L=1.2, seg=8, tint=WARM) -> None:
    """Marquee bulbs in brass sockets, 6 to 8 triangles a side each."""
    sock = lathe([(r * 1.15, 0), (r * 0.72, r * 0.42)], seg, sharp=50)._like(uv=None)
    b = lathe([(r * 0.66, r * 0.3), (r, r * 0.95), (r * 0.78, r * 1.6), (0, r * 1.95)], seg, sharp=80)._like(uv=None)
    k.add('brass', join([sock.align(nrm, p) for p in pts]), color=W, uv='box', crevice=0.4)
    k.add('glow', join([b.align(nrm, p) for p in pts]), color=tuple(np.array(tint) * L), cull=False, crevice=0)


def frame_ring(w, h, r, t, d, bev=0.002) -> Geo:
    """Flat rectangular bead: outline w × h, `t` wide, `d` deep, back on z = 0."""
    return prism(rrect(w, h, r, 4), d, bev, 1, holes=[rrect(w - 2 * t, h - 2 * t, max(r - t, 0.002), 4)]).drop('nz').move(z=d / 2)


def arch_text(k: Kit, s, h, R, at=(0, 0, 0), mid=90.0, color=W, slot='brass', weight=0.19, track=0.24, inward=False, lift=0.001) -> None:
    """Lettering on a circle of radius R in the XY plane, centred on the angle `mid` (degrees)."""
    g = lettering(s, h, weight, track, split=0.2)
    sg = -1 if inward else 1

    def bend(p):
        a = mid * DEG - sg * p[:, 0] / R
        q = R + sg * p[:, 1]
        return np.stack([q * np.cos(a), q * np.sin(a), p[:, 2] + lift], 1)
    k.add(slot, g.deform(bend), at, color=color, uv='box', cull=False, crevice=0)


def ring(R0, R1, d, bev=0.004, seg=72, y0=None) -> Geo:
    """Flat ring R1 … R0 on z = 0 … d, facing +Z; `y0` cuts it off below that height."""
    pr = [(R1, 0), (R1, d - bev), (R1 - bev, d), (R0 + bev, d), (R0, d - bev), (R0, 0)]
    g = lathe(pr, seg, sharp=40).rot(x=90)._like(uv=None)
    return g.cut('y', y0, 1) if y0 is not None else g


def mask(k: Kit, H, glad: bool, slot='brass', color=W) -> None:
    """Theatre mask in high relief on the XY plane, H tall: domed shield, brows, nose, cut eyes and mouth."""
    Wm, D, n = H * 0.82, H * 0.16, 36 if H > 0.3 else 22
    out = [(Wm / 2 * math.sin(i * TAU / n) * (1.0 - 0.20 * max(0, -math.cos(i * TAU / n)) ** 1.6), H * (0.44 if math.cos(i * TAU / n) > 0 else 0.56) * math.cos(i * TAU / n)) for i in range(n)]
    lv = ((1.0, 0.0), (1.02, 0.10), (0.97, 0.30), (0.84, 0.62), (0.62, 0.86), (0.36, 0.97), (0.02, 1.0))
    g = loft([[(x * q, y * q + H * 0.03 * (1 - q), z * D) for x, y in out] for q, z in lv], caps=False, sharp=55)
    k.add(slot, g if g.face_normals()[0][:, 2].mean() > 0 else g.flip(), color=color, uv='box')
    zf = lambda x, y: D * float(np.interp(math.hypot(2 * x / Wm, y / (0.5 * H)), (0, 0.36, 0.62, 0.84, 0.97, 1.02), (1.0, 0.97, 0.86, 0.62, 0.30, 0.1))) + 0.0016

    def hole(pts):
        """Dark opening with a raised lip."""
        c = np.mean(np.array(pts), 0)
        m = len(pts)
        q = Geo([(c[0], c[1], zf(*c) + 0.002)] + [(x, y, zf(x, y) + 0.001) for x, y in pts], [[0, 1 + i, 1 + (i + 1) % m] for i in range(m)])
        k.add('plastic', q if q.face_normals()[0][0, 2] > 0 else q.flip(), color='#140807', uv='box', cull=False, crevice=0)
        k.add(slot, tube([(x, y, zf(x, y)) for x, y in pts], H * 0.012, 4, smooth=0, closed=True), color=color)
    sg = 1 if glad else -1
    arc = lambda x0, w_, y0, bow, th: [(x0 - w_ + 2 * w_ * u, y0 + bow * (1 - (2 * u - 1) ** 2)) for u in np.linspace(0, 1, 9)] + [(x0 + w_ - 2 * w_ * u, y0 + (bow - th) * (1 - (2 * u - 1) ** 2)) for u in np.linspace(0.12, 0.88, 7)]
    for s in (-1, 1):
        hole(arc(s * Wm * 0.20, Wm * 0.125, H * 0.085, H * (0.070 if glad else -0.012), H * (0.058 if glad else 0.062)))
        by = lambda u: H * (0.205 + (0.045 * math.sin(math.pi * u) if glad else 0.065 * (1 - u) - 0.012))
        P = [(s * Wm * (0.07 + 0.29 * u), by(u), zf(s * Wm * (0.07 + 0.29 * u), by(u))) for u in np.linspace(0, 1, 7)]
        k.add(slot, tube(P, H * 0.021, 7, smooth=0, caps='round'), color=color)
    zn = zf(0, 0)
    k.add(slot, tube([(0, H * 0.14, zn - 0.004), (0, H * 0.03, zn + H * 0.02), (0, -H * 0.05, zn + H * 0.032), (0, -H * 0.085, zn - 0.002)], H * 0.036, 8, smooth=3, caps='round', scale=lambda t: 0.55 + 0.55 * t), color=color)
    m0 = -H * (0.17 if glad else 0.30)
    hole([(x, m0 - sg * (y - m0)) for x, y in arc(0, Wm * 0.26, m0, H * 0.145, H * 0.125)])


def slots(k: Kit, w, n, pitch, h, color='#040607') -> None:
    """Row of dark ventilation slots as flat strips with cut corners (hw.louvres costs eight times as much)."""
    c = h * 0.45
    o = [(-w / 2 + c, -h / 2), (w / 2 - c, -h / 2), (w / 2, 0), (w / 2 - c, h / 2), (-w / 2 + c, h / 2), (-w / 2, 0)]
    g = Geo([(x, y + (i - (n - 1) / 2) * pitch, 0.0006) for i in range(n) for x, y in o], [[i * 6 + j for j in range(6)] for i in range(n)])
    k.add('plastic', g, color=color, uv='box', cull=False, crevice=0)


# ═════════════════════════════ 1060 proscenium ═════════════════════════════

@landmark(1060, budget=25000)
def proscenium(k: Kit) -> None:
    """Three templates, because one would be too heavy: the parts share the axis of the gate posts (z = 0)."""
    w, h = k.w, k.h
    k.gap = 0.35
    XI, PW, PD = 0.746, 0.42, 0.46           # inner face of the gate posts, width and depth of the piers
    with k.frame(at=(0, k.y0, 0)):
        if w > 6:
            _header(k, w, h)
            for s in (-1, 1):
                with k.frame(at=(s * (w / 2 - 0.27), 0, 0)):
                    _column(k, 3.24)
                _rail(k, s, XI + PW + 0.01, w / 2 - 0.02, skip=(3.22, 5.06) if s > 0 else None)
                _footlights(k, s, 1.45, w / 2 - 0.62)
        elif w > 2.4:
            for s in (-1, 1):
                _pier(k, s, XI, PW, PD)
            _marquee(k)
        else:
            _box_office(k, 1.84)


def _pier(k: Kit, s, xi, pw, pd) -> None:
    x = s * (xi + pw / 2)
    # plinth with a mask, shaft with a bulb field, a recess at 1 m where the laser housing sits
    k.add('gloss', box(pw + 0.03, 0.34, pd + 0.05, 0.006, 2), at=(x + s * 0.015, 0.17, 0), color=LAC_D)
    for y, t, g in ((0.035, 0.07, 0.022), (0.345, 0.016, 0.018)):
        k.add('brass' if t < 0.05 else 'gloss', box(pw + 0.03 + g, t, pd + 0.05 + g, 0.004, 2), at=(x + s * (0.015 + g / 2), y, 0), color=W if t < 0.05 else '#17090a')
    n0, n1 = 0.87, 1.13
    top = 2.30
    k.add('gloss', dense(box(pw, n0 - 0.35, pd, 0.004, 1), 0.3, 'y'), at=(x, (n0 + 0.35) / 2, 0), color=LAC)
    k.add('gloss', dense(box(pw, top - n1, pd, 0.004, 1), 0.3, 'y'), at=(x, (n1 + top) / 2, 0), color=LAC)
    bk = 0.196                                      # depth of the recess
    k.add('gloss', box(pw - bk, n1 - n0, pd), at=(s * (xi + bk + (pw - bk) / 2), 1.0, 0), color=LAC)
    ch = 0.09
    for z in (-1, 1):
        k.add('gloss', box(bk, n1 - n0, ch), at=(s * (xi + bk / 2), 1.0, z * (pd / 2 - ch / 2)), color=LAC)
    with k.frame(at=(s * xi, 1.0, 0), rot=(0, -90 * s, 0)):
        k.add('brass', frame_ring(pd - 2 * ch + 0.05, n1 - n0 + 0.05, 0.012, 0.03, 0.006), color=W, uv='box')
        dark(k, pd - 2 * ch, n1 - n0, (0, 0, -bk + 0.0015), color='#1a0709')
        # above it two enamel cards in brass frames: everybody walks through here first, and slowly
        for yy, card in zip((0.86, 0.40), HOUSE_CARDS[s]):
            k.add('brass', frame_ring(pd - 0.10, 0.36, 0.02, 0.014, 0.007), at=(0, yy, 0), color=W, uv='box')
            with k.frame(at=(0, yy, 0)):
                _house_card(k, pd - 0.13, 0.33, card)
    ph, yc = top - 0.16 - 0.44, (top - 0.16 + 0.44) / 2 + 0.02
    for zs in (1, -1):
        with k.frame(at=(x, yc, zs * pd / 2), rot=(0, 0 if zs > 0 else 180, 0)):
            fw = pw - 0.13
            n = 9
            Yb = [(i - (n - 1) / 2) * (ph - 0.13) / (n - 1) for i in range(n)]
            if zs > 0:
                k.add('gloss', _bulb_board(fw / 2, ph / 2, Yb, 0.055).move(z=0.003), color=CREAM, uv='box', cull=False)
                bulbs(k, [(0, y, 0.003) for y in Yb], (0, 0, 1), 0.030, seg=10)
            else:
                k.add('gloss', dense(plane(fw, ph), 0.3, 'y').move(z=0.003), color=CREAM, uv='box', cull=False)
                for i in range(5):  # lacquer lozenges on the stage side
                    y = (i - 2) * ph / 5
                    k.add('gloss', prism([(0, 0.13), (0.075, 0), (0, -0.13), (-0.075, 0)], 0.008, 0.002, 1).drop('nz').move(0, y, 0.007), color=WINE, uv='box')
            k.add('brass', frame_ring(fw + 0.036, ph + 0.036, 0.02, 0.024, 0.012), color=W, uv='box')
            with k.frame(at=(s * 0.015 * (1 if zs > 0 else -1), 0.19 - yc, 0.026)):
                mask(k, 0.225, s < 0)
    # capital
    for y, g, t, c in ((top - 0.115, 0.02, 0.016, None), (top - 0.055, 0.05, 0.10, LAC_D), (top - 0.004, 0.07, 0.016, None)):
        k.add('gloss' if c else 'brass', box(pw + g / 2, t, pd + g, 0.004, 2), at=(x + s * g / 4, y, 0), color=c or W)


# what the gate has to say, by side (-1 = left of the visitor), upper and lower card: (words, cap height at most, printed in red)
HOUSE_CARDS = {
    -1: ((('HOUSE RULES', 0.040, True), ('NO LIQUIDS', 0.044, False), ('NO OPINIONS', 0.044, False)),
         (('PLEASE HOLD', 0.040, False), ('ON TO YOUR', 0.040, False), ('DIGNITY', 0.062, True))),
    1: ((('STARRING', 0.036, False), ('YOU', 0.110, True), ('AS THE SUSPECT', 0.036, False)),
        (('THIS SCREENING', 0.040, False), ('IS BEING', 0.040, False), ('SCREENED', 0.062, True))),
}


def _house_card(k: Kit, w, h, lines_) -> None:
    """Cream enamel card, printed: a line round it, a few centred words that fill it. Lies 2 mm in front of the pier."""
    k.add('gloss', dense(plane(w, h), 0.12, 'xy').move(z=0.002), color=CREAM, uv='box', cull=False, crevice=0)
    k.add('paint', frame_ring(w - 0.022, h - 0.022, 0.006, 0.0040, 0.0006), at=(0, 0, 0.0022), color=WINE, uv='box', cull=False, crevice=0)
    f = w - 0.062
    hs = [min(t, t * f / width(s, t, 0.2, 0.2)) for s, t, _ in lines_]
    gap = (h - 0.044 - sum(hs)) / (len(hs) + 1)
    y = h / 2 - 0.022
    for (s, _, red), t in zip(lines_, hs):
        y -= gap + t / 2
        text(k, s, t, at=(0, y, 0.0026), color=WINE if red else '#2a1a12', weight=0.2)
        y -= t / 2


def _marquee(k: Kit) -> None:
    mw, md, y0, y1 = 2.94, 0.62, 2.30, 3.04
    ym = (y0 + y1) / 2
    k.add('gloss', dense(box(mw, y1 - y0, md, 0.006, 2), 0.24, 'xy'), at=(0, ym, 0), color=LAC)
    for y, g, t in ((y0 + 0.012, 0.03, 0.02), (y0 + 0.135, 0.022, 0.012), (y1 - 0.01, 0.05, 0.026)):
        k.add('brass', box(mw + g, t, md + g, 0.004, 2), at=(0, y, 0), color=W)
    k.add('gloss', box(mw + 0.09, 0.045, md + 0.09, 0.008, 2), at=(0, y1 + 0.024, 0), color=LAC_D)
    # underside: a ceiling of bulbs that lights whoever walks through
    k.add('gloss', dense(plane(1.42, md - 0.10), 0.2, 'xy').rot(x=90), at=(0, y0 - 0.001, 0), color=CREAM, uv='box', cull=False)
    bulbs(k, [(x, y0 - 0.002, z) for x in np.linspace(-0.6, 0.6, 7) for z in (-0.17, 0, 0.17)], (0, -1, 0), 0.026, 1.2)
    fw, fh, yf = 2.62, 0.44, y0 + 0.40
    for zs in (1, -1):
        with k.frame(at=(0, yf, zs * md / 2), rot=(0, 0 if zs > 0 else 180, 0)):
            k.add('gloss', dense(plane(fw, fh), 0.12, 'xy').move(z=0.004), color=CREAM, uv='box', cull=False)
            k.add('brass', frame_ring(fw + 0.03, fh + 0.03, 0.03, 0.022, 0.014), color=W, uv='box')
            if zs > 0:
                text(k, 'TONIGHT AND EVERY NIGHT', 0.050, at=(0, 0.158, 0.005), color='#2a1a12', weight=0.18, fit=fw * 0.6)
                text(k, 'SECURITY THEATER', 0.205, at=(0, 0.002, 0.005), color=WINE, weight=0.21, track=0.24, fit=fw * 0.93, seg=4)
            else:
                text(k, 'THANK YOU FOR COMPLYING', 0.15, at=(0, 0.055, 0.005), color=WINE, weight=0.2, fit=fw * 0.9, seg=4)
                text(k, 'PLEASE COLLECT YOUR DIGNITY AT THE COAT CHECK', 0.058, at=(0, -0.125, 0.005), color='#2a1a12', fit=fw * 0.86)
            n = 17
            P = [((i - (n - 1) / 2) * (fw + 0.08) / (n - 1), q * (fh / 2 + 0.052), 0.002) for i in range(n) for q in (-1, 1)] + [(q * (fw + 0.17) / 2, y, 0.002) for q in (-1, 1) for y in (-0.15, 0, 0.15)]
            bulbs(k, P, (0, 0, 1), 0.024, seg=7)


def _header(k: Kit, w, h) -> None:
    """Beam from wall to wall with a frieze, the crest with both masks in the middle."""
    y0, y1, d = 3.26, h, 0.52
    k.add('gloss', dense(box(w - 0.004, y1 - y0, d, 0.006, 1), 0.4, 'x'), at=(0, (y0 + y1) / 2, 0), color=LAC)
    for y, g, t in ((y0 + 0.13, 0.03, 0.014), (y1 - 0.12, 0.05, 0.016)):
        k.add('brass', dense(box(w - 0.004, t, d + g, 0.004, 1), 0.8, 'x'), at=(0, y, 0), color=W)
    # lower edges in brass, between them a panelled soffit: one sheet of brass there would mirror every lamp of the stage
    for q in (-1, 1):
        k.add('brass', dense(box(w - 0.004, 0.030, 0.052, 0.004, 1), 0.8, 'x'), at=(0, y0 + 0.012, q * (d / 2 + 0.004)), color=W)
    k.add('paint', dense(plane(w - 0.01, d - 0.05), 0.35, 'xy').rot(x=90), at=(0, y0 - 0.0015, 0), color='#3a1016', uv='box', cull=False)
    for q in (-1, 1):
        x0, x1, m = 1.62, w / 2 - 0.50, 5
        for i in range(m):
            a, b = x0 + (x1 - x0) * i / m, x0 + (x1 - x0) * (i + 1) / m
            with k.frame(at=(q * (a + b) / 2, y0 - 0.0018, 0), rot=(90, 0, 0)):
                u, v = b - a - 0.05, d - 0.11
                for x, y, ww, hh in ((0, v / 2, u, 0.014), (0, -v / 2, u, 0.014), (u / 2, 0, 0.014, v), (-u / 2, 0, 0.014, v)):
                    k.add('paint', dense(box(ww, hh, 0.010).drop('nz').move(z=0.005), 0.4, 'x'), at=(x, y, 0), color='#a37a42', uv='box')
                k.add('paint', dense(plane(u - 0.06, v - 0.06), 0.3, 'x').move(z=0.0012), color='#551c22', uv='box', cull=False)
    k.add('gloss', dense(box(w - 0.004, 0.10, d + 0.14, 0.02, 3), 0.8, 'x'), at=(0, y1 - 0.055, 0), color=LAC_D)
    for zs in (1, -1):
        with k.frame(at=(0, 0, zs * d / 2), rot=(0, 0 if zs > 0 else 180, 0)):
            n = 26
            P = [((i - (n - 1) / 2) * (w - 0.3) / (n - 1), y0 + 0.072, 0.002) for i in range(n)]
            bulbs(k, [p for p in P if zs < 0 or abs(p[0]) > 0.98], (0, 0, 1), 0.023, 1.2, 6)
            m = 7  # frieze: cream fields between brass rosettes
            for q in (-1, 1):
                x0, x1 = 1.12, w / 2 - 0.58
                for i in range(m):
                    a, b = x0 + (x1 - x0) * i / m, x0 + (x1 - x0) * (i + 1) / m
                    k.add('gloss', dense(prism(rrect(b - a - 0.12, 0.165, 0.045, 2), 0.008, 0.002, 1).drop('nz'), 0.2, 'x'), at=(q * (a + b) / 2, y0 + 0.265, 0.004), color=CREAM if i % 2 == 0 else WINE, uv='box')
                    k.add('brass', lathe([(0.032, 0), (0.028, 0.009), (0.014, 0.018), (0, 0.021)], 8, sharp=45).rot(x=90), at=(q * a, y0 + 0.265, 0.0), color=W, uv='box')
    # crest above the marquee
    zc = d / 2 + 0.02
    R = 0.94
    out = [(R * math.cos(t), 0.70 * math.sin(t)) for t in np.linspace(0, math.pi, 22)]
    o2 = [(R * 0.93 * math.cos(t), 0.025 + 0.625 * math.sin(t)) for t in np.linspace(0.03, math.pi - 0.03, 22)]
    with k.frame(at=(0, 3.09, zc)):
        k.add('gloss', prism(out, 0.07, 0.006, 2), at=(0, 0, 0), color=WINE, uv='box')
        k.add('brass', prism(out, 0.02, 0.004, 1, holes=[o2]).drop('nz').move(z=0.045), color=W, uv='box')
        for t in np.linspace(0.32, math.pi - 0.32, 13):  # rays behind the masks
            a = np.array([math.cos(t) * 0.24, 0.05 + math.sin(t) * 0.18])
            b = np.array([math.cos(t) * R * 0.86, 0.05 + math.sin(t) * 0.54])
            k.add('brass', bar((a[0], a[1], 0.037), (b[0], b[1], 0.037), 0.016, 0.006, 0.001, up=(0, 0, 1)), color='#d8c8a8')
        for s in (-1, 1):
            with k.frame(at=(s * 0.27, 0.285, 0.055), rot=(0, 0, -s * 13)):
                mask(k, 0.50, s < 0)


def _column(k: Kit, H) -> None:
    """Fluted column, cream lacquer, brass base and capital; stands on the barrier line."""
    r = 0.155
    k.add('gloss', box(0.44, 0.10, 0.44, 0.006, 2), at=(0, 0.05, 0), color=LAC_D)
    k.add('gloss', box(0.40, 0.20, 0.40, 0.006, 2), at=(0, 0.20, 0), color=LAC)
    k.add('brass', lathe([(0.196, 0), (0.200, 0.018), (0.190, 0.040), (0.168, 0.050), (0.165, 0.062), (0.180, 0.076), (0.176, 0.094), (0.158, 0.104), (r, 0.112)], 32, sharp=40), at=(0, 0.30, 0), color=W)
    y0, y1 = 0.41, H - 0.34
    n = 18
    rows = []
    for y in np.linspace(y0, y1, 6):
        q = r * (1 - 0.07 * (y - y0) / (y1 - y0))
        rows.append([((q - (0.013 if j % 4 == 2 else 0.009 if j % 2 else 0.0)) * math.sin(j * TAU / (4 * n)), y, (q - (0.013 if j % 4 == 2 else 0.009 if j % 2 else 0.0)) * math.cos(j * TAU / (4 * n))) for j in range(4 * n + 1)])
    k.add('gloss', sheet(np.array(rows), sharp=38), color=CREAM, uv='box')
    k.add('brass', lathe([(r * 0.93, 0), (r * 1.04, 0.010), (r * 1.04, 0.026), (r * 0.95, 0.036), (r * 0.98, 0.10), (r * 1.18, 0.20), (r * 1.34, 0.235), (r * 1.34, 0.25)], 32, sharp=40), at=(0, y1, 0), color=W)
    for i in range(8):  # stylised leaves
        k.add('brass', prism([(-0.040, 0), (0.040, 0), (0.050, 0.10), (0, 0.17), (-0.050, 0.10)], 0.012, 0.003, 1).rot(x=14).move(0, 0.05, r * 1.02).rot(y=i * 45), at=(0, y1, 0), color='#efe2c8', uv='box')
    k.add('gloss', box(0.44, 0.075, 0.44, 0.008, 2), at=(0, y1 + 0.288, 0), color=LAC_D)


def _rail(k: Kit, s, x0, x1, skip=None) -> None:
    """Brass handrail on the glass barrier with its standards and the shoe that holds the glass."""
    spans = [(x0, x1)] if not skip else [(x0, skip[0]), (skip[1], x1)]
    for a, b in spans:
        c, L = s * (a + b) / 2, b - a
        k.add('brass', dense(box(L, 0.05, 0.13, 0.020, 3, only='x'), 0.5, 'x'), at=(c, 1.022, 0), color=W, grain='x')
        k.add('brass', dense(box(L, 0.085, 0.10, 0.010, 2, only='x'), 0.5, 'x'), at=(c, 0.043, 0), color='#e6d6ba', grain='x')
        n = max(2, round(L / 1.25) + 1)
        for i in range(n):
            x = s * (a + 0.05 + (L - 0.10) * i / (n - 1))
            k.add('brass', cyl(0.019, 0.92, seg=12, caps='none'), at=(x, 0.54, 0.058), color=W)
            for y in (0.28, 0.76):
                k.add('brass', cyl(0.030, 0.012, seg=10, axis='z', bevel=0.003, bseg=1), at=(x, y, 0.034), color=W)
                k.add('brass', cyl(0.030, 0.012, seg=10, axis='z', bevel=0.003, bseg=1), at=(x, y, -0.034), color=W)


def _footlights(k: Kit, s, x0, x1) -> None:
    """Row of brass shells along the barrier, open to the stage (−Z), a warm lamp in each."""
    n = 8
    k.add('walnut', dense(box(x1 - x0 + 0.24, 0.05, 0.15, 0.006, 1), 0.5, 'x'), at=(s * (x0 + x1) / 2, 0.027, -0.135), color='#d9c0b0', grain='x')
    rows = []
    for v in np.linspace(0.06, 1, 5):
        rows.append([(0.105 * v * math.cos(math.pi - a) * 1.08, 0.150 * v * math.sin(a) + 0.004, 0.052 * (1 - v * v) + 0.007 * v * math.cos(a * 11) - 0.03 * v * v) for a in np.linspace(0.06, math.pi - 0.06, 12)])
    g = sheet(np.array(rows), sharp=60)
    south = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
    north = south.flip().move(z=-0.0035)
    lamp_ = lathe([(0.016, 0), (0.026, 0.018), (0.022, 0.040), (0, 0.052)], 8, sharp=80)
    for i in range(n):
        at = (s * (x0 + (x1 - x0) * i / (n - 1)), 0.052, -0.125)
        k.add('brass', south, at=at, color='#f2e6cc', uv='box')
        k.add('brass', north, at=at, color='#fff6e0', uv='box', crevice=0)
        k.add('glow', lamp_, at=(at[0], 0.058, -0.150), color=tuple(np.array(WARM) * 2.2), cull=False, crevice=0)


def _box_office(k: Kit, w) -> None:
    """Ticket window on the barrier: walnut front, marble ledge, brass bars under an arch, sign with bulbs."""
    y0, y1 = 1.045, 2.60
    # apron in front of the glass
    k.add('walnut', dense(box(w, 0.93, 0.035, 0.004, 1), 0.3, 'xy'), at=(0, 0.535, 0.062), color='#d8c0b2', grain='y')
    k.add('gloss', box(w + 0.03, 0.09, 0.075, 0.004, 1), at=(0, 0.045, 0.06), color='#1a0b0c')
    for i in range(3):
        x = (i - 1) * w / 3.05
        k.add('brass', frame_ring(w / 3.3, 0.66, 0.012, 0.009, 0.006), at=(x, 0.56, 0.079), color=W, uv='box')
        k.add('walnut', prism(rrect(w / 3.3 - 0.06, 0.60, 0.008, 2), 0.012, 0.004, 1).drop('nz'), at=(x, 0.56, 0.085), color='#f0dccc', grain='y')
    k.add('gloss', prism(rrect(0.50, 0.15, 0.012, 3), 0.006, 0.0015, 1).drop('nz'), at=(0, 0.64, 0.094), color=CREAM, uv='box')
    k.add('marble', slab(w + 0.10, 0.045, 0.46, corner=0.02, ease=0.008, under=(0.012, 0.018)), at=(0, y0 + 0.022, 0.06), color='#f2e8d8')
    # frame with an arched opening
    ow, sp = w - 0.42, 1.92
    arc = [(-ow / 2, y0 + 0.045), (ow / 2, y0 + 0.045), (ow / 2, sp)] + [(ow / 2 * math.cos(t), sp + 0.36 * math.sin(t)) for t in np.linspace(0, math.pi, 20)][1:-1] + [(-ow / 2, sp)]
    outer = [(-w / 2, y0 + 0.045), (w / 2, y0 + 0.045), (w / 2, y1), (-w / 2, y1)]
    e = 0.0004  # the opening is cut through the sill edge
    hole = [(x, y + e) for x, y in arc]
    k.add('walnut', prism(outer, 0.13, 0.0, holes=[hole]), at=(0, 0, 0), color='#dcc4b6', grain='y')
    for zs in (1, -1):
        rim = [(x * 1.0, y) for x, y in arc]
        k.add('brass', tube([(x, y, zs * 0.066) for x, y in rim[1:] + rim[:1]], 0.010, 7, smooth=0), color=W)
        for q in (-1, 1):
            k.add('brass', frame_ring(0.10, 1.05, 0.01, 0.008, 0.005), at=(q * (w / 2 - 0.105), y0 + 0.66, zs * 0.065), rot=(0, 0 if zs > 0 else 180, 0), color=W, uv='box')
    # bars: fat enough to stay lines at a distance
    n = 9
    top = lambda x: sp + 0.36 * math.sqrt(max(0.0, 1 - (2 * x / ow) ** 2))
    for i in range(n):
        x = (i - (n - 1) / 2) * ow / n
        lo = y0 + (0.23 if abs(x) < 0.32 else 0.045)
        k.add('brass', cyl(0.0125, top(x) - lo, seg=8, caps='none'), at=(x, (top(x) + lo) / 2, 0), color='#e9d9b8')
    for y in (y0 + 0.23, sp - 0.02):
        k.add('brass', bar((-ow / 2, y, 0), (ow / 2, y, 0), 0.030, 0.018, 0.003), color=W, grain='x')
    k.add('brass', lathe([(0.115, 0), (0.115, 0.010), (0.098, 0.018), (0.090, 0.010)], 28, sharp=40).rot(x=90), at=(0, 1.62, 0.012), color=W, uv='box')
    k.add('perf', disc(0.092, 24, axis='z'), at=(0, 1.62, 0.016), color='#c39b54', cull=False, crevice=0, uv='box')
    dark(k, 0.128, 0.128, (0, 1.62, 0.010), color='#120608')
    # a card on a string in front of the bars, one on each side; the level writes on it in two languages
    for zs in (1, -1):
        with k.frame(at=(-0.37, 1.565, zs * 0.034), rot=(0, 0 if zs > 0 else 180, 0)):
            k.add('paper', dense(box(0.47, 0.37, 0.004), 0.2, 'xy'), color='#f3ead6')
            k.add('paint', frame_ring(0.445, 0.345, 0.0, 0.005, 0.0008, 0.0), at=(0, 0, 0.002), color=WINE, uv='box')
            k.add('rubber', tube([(-0.17, 0.17, 0), (0, 0.36, 0.004), (0.17, 0.17, 0)], 0.0035, 5, smooth=5), color='#20140e')
    # sign with bulbs
    k.add('gloss', dense(box(w + 0.06, 0.30, 0.24, 0.008, 2), 0.25, 'x'), at=(0, y1 + 0.15, 0), color=LAC)
    for y in (y1 + 0.012, y1 + 0.30):
        k.add('brass', box(w + 0.09, 0.018, 0.27, 0.004, 2), at=(0, y, 0), color=W)
    for zs in (1, -1):
        with k.frame(at=(0, y1 + 0.155, zs * 0.12), rot=(0, 0 if zs > 0 else 180, 0)):
            k.add('gloss', dense(plane(w - 0.30, 0.17), 0.15, 'x').move(z=0.003), color=CREAM, uv='box', cull=False)
            k.add('brass', frame_ring(w - 0.27, 0.20, 0.02, 0.014, 0.008), color=W, uv='box')
            text(k, 'BOX OFFICE' if zs > 0 else 'STAFF ONLY-ISH', 0.105, at=(0, 0, 0.004), color=WINE, weight=0.21, track=0.3, fit=w - 0.42)
            bulbs(k, [(q * (w / 2 - 0.055), y, 0.002) for q in (-1, 1) for y in (-0.07, 0.07)], (0, 0, 1), 0.022)


# ═════════════════════════════ 1061 baggage stage ═════════════════════════════

@landmark(1061, budget=30000)
def baggage_stage(k: Kit) -> None:
    w = k.w
    k.gap = 0.05
    k.overflow = [0.03, 0.03, 0.01, 0.01, 0.02, 0.02]          # finials and caps of the laser posts
    with k.frame(at=(0, k.y0, 0)):
        # cabinet under the belt
        k.add('gloss', box(w - 0.10, 0.09, 0.72, 0.004, 1), at=(0, 0.045, 0), color='#140a0a')
        k.add('walnut', dense(box(w - 0.004, 0.66, 0.79, 0.006, 1), 0.45, 'xy'), at=(0, 0.42, 0), color='#cdb4a6', grain='x')
        for y, t in ((0.105, 0.02), (0.735, 0.016)):
            k.add('brass', dense(box(w, t, 0.80, 0.004, 1), 0.6, 'x'), at=(0, y, 0), color=W)
        n = 6
        u = (w - 0.12) / n
        for zs in (1, -1):
            # the front has a double field in the middle, where the name plate hangs
            for i, (x, pw) in enumerate([((q - 2.5) * u, u - 0.07) for q in range(n)] if zs < 0 else [(-2.5 * u, u - 0.07), (-1.5 * u, u - 0.07), (0, 2 * u - 0.07), (1.5 * u, u - 0.07), (2.5 * u, u - 0.07)]):
                k.add('gloss', dense(prism(rrect(pw, 0.46, 0.01, 2), 0.010, 0.003, 1).drop('nz'), 0.3, 'x'), at=(x, 0.42, zs * 0.395), rot=(0, 0 if zs > 0 else 180, 0), color=LAC if i % 2 else WINE, uv='box')
                k.add('brass', frame_ring(pw + 0.024, 0.484, 0.014, 0.012, 0.009), at=(x, 0.42, zs * 0.395), rot=(0, 0 if zs > 0 else 180, 0), color=W, uv='box')
        # belt between brass guides, rollers at both ends, arrows that say where luggage goes
        k.add('rubber', dense(box(w - 0.10, 0.04, 0.62, 0.010, 2, only='z'), 0.4, 'x'), at=(0, 0.782, 0), color='#33302f')
        for s in (-1, 1):
            k.add('metal', cyl(0.024, 0.66, seg=14, axis='z'), at=(s * (w / 2 - 0.028), 0.772, 0), color=STEEL)
            k.add('brass', dense(box(w - 0.02, 0.055, 0.050, 0.014, 2, only='x'), 0.5, 'x'), at=(0, 0.800, s * 0.355), color=W, grain='x')
        for i in range(9):
            x = -w / 2 + 0.30 + i * 0.375
            k.add('paint', prism([(-0.05, -0.17), (-0.01, -0.17), (0.05, 0), (-0.01, 0.17), (-0.05, 0.17), (0.01, 0)], 0.0004).drop('nz px nx py ny').rot(x=-90), at=(x, 0.8026, 0), color='#c8a558', uv='box', cull=False, crevice=0)
        # posts that carry the laser
        for s in (-1, 1):
            x = s * (w / 2 - 0.05)
            k.add('gloss', box(0.118, 0.60, 0.118, 0.006, 2), at=(x, 1.12, 0), color=LAC)
            k.add('brass', box(0.15, 0.03, 0.15, 0.006, 2), at=(x, 0.835, 0), color=W)
            k.add('brass', box(0.15, 0.026, 0.15, 0.006, 2), at=(x, 1.425, 0), color=W)
            k.add('brass', lathe([(0.045, 0), (0.030, 0.012), (0.022, 0.024), (0.045, 0.060), (0.052, 0.090), (0.040, 0.122), (0.012, 0.142), (0.014, 0.152), (0, 0.164)], 18, sharp=45), at=(x, 1.436, 0), color=W)
        with k.frame(at=(0.90, 0, 0)):
            _tunnel(k, k.h)


def _tunnel(k: Kit, H) -> None:
    """Small red theatre over the belt; the wall faces carry a memo (front) and a porthole (back)."""
    tw, y0, y1, zw = 0.90, 0.80, 1.75, 0.458
    for s in (-1, 1):
        k.add('gloss', dense(box(tw, y1 - y0, 0.058, 0.004, 1), 0.22, 'xy'), at=(0, (y0 + y1) / 2, s * (zw - 0.029)), color=LAC)
        k.add('velvet', plane(tw - 0.02, y1 - y0 - 0.06, 3, 3), at=(0, (y0 + y1) / 2 + 0.02, s * (zw - 0.060)), rot=(0, 180 if s > 0 else 0, 0), color='#5a0f18', cull=False)
        for x in (-1, 1):  # corner pilasters
            k.add('brass', box(0.030, y1 - y0, 0.012, 0.004, 1), at=(x * (tw / 2 - 0.022), (y0 + y1) / 2, s * (zw + 0.004)), color=W)
    k.add('gloss', dense(box(tw + 0.02, 0.10, 2 * zw + 0.02, 0.006, 2), 0.3, 'xz'), at=(0, y1 - 0.05, 0), color=LAC_D)
    k.add('brass', box(tw + 0.05, 0.022, 2 * zw + 0.05, 0.005, 2), at=(0, y1 - 0.004, 0), color=W)
    k.add('brass', box(tw + 0.03, 0.014, 2 * zw + 0.03, 0.004, 2), at=(0, y1 - 0.10, 0), color=W)
    # mouths: brass arch and velvet tied to the sides, the laser passes in the middle
    for s in (-1, 1):
        with k.frame(at=(s * tw / 2, 0, 0), rot=(0, 90 * s, 0)):
            k.add('brass', prism([(-zw, y0), (zw, y0), (zw, y1 - 0.10), (-zw, y1 - 0.10)], 0.014, 0.0, holes=[[(-zw + 0.05, y0 + 0.002), (zw - 0.05, y0 + 0.002), (zw - 0.05, 1.42)] + [((zw - 0.05) * math.cos(t), 1.42 + 0.19 * math.sin(t)) for t in np.linspace(0.12, math.pi - 0.12, 14)] + [(-zw + 0.05, 1.42)]]), at=(0, 0, 0.004), color=W, uv='box')
            for q in (-1, 1):
                rows = []
                for v in np.linspace(0, 1, 9):
                    y = 1.60 - v * 0.76
                    wd = 0.30 - 0.20 * math.sin(min(1.0, v / 0.62) * math.pi / 2) ** 2 + 0.05 * max(0.0, v - 0.62) / 0.38
                    rows.append([(q * (zw - 0.045 - wd * u), y, -0.030 - 0.022 * math.cos(u * math.pi * 6) * (0.45 + 0.55 * v)) for u in np.linspace(0, 1, 19)])
                g = sheet(np.array(rows), sharp=80)
                g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
                k.add('velvet', g, color='#8a1826', cull=False, crevice=0)
                k.add('velvet', g.flip().move(z=-0.001), color='#6a121c', cull=False, crevice=0)
                k.add('brass', tube([(q * (zw - 0.045), 1.13, -0.004), (q * (zw - 0.11), 1.115, 0.004), (q * (zw - 0.155), 1.125, -0.03)], 0.008, 6, smooth=4), color=W)
            k.add('velvet', dense(box(2 * zw - 0.10, 0.13, 0.02, 0.006, 1), 0.2, 'x'), at=(0, 1.565, -0.045), color='#8a1826')
    # back: porthole with what the machine sees
    with k.frame(at=(0, 1.215, -zw - 0.001), rot=(0, 180, 0)):
        Rp = 0.235
        k.add('brass', lathe([(Rp * 1.22, 0), (Rp * 1.22, 0.010), (Rp * 1.12, 0.022), (Rp * 1.03, 0.030), (Rp * 0.97, 0.022), (Rp * 0.96, 0.004)], 44, sharp=35).rot(x=90), color=W, uv='box')
        hw.bolts(k, [(math.cos(i * TAU / 12) * Rp * 1.165, math.sin(i * TAU / 12) * Rp * 1.165) for i in range(12)], 0.008, 'pan', '#e8d6b0')
        # the picture fills the glass: drawn on a square, cut along a circle of its own points, darker towards the rim
        n0 = len(k.parts)
        rings = [('o', [(Rp * q * math.cos(t), Rp * q * math.sin(t)) for t in np.linspace(0, TAU, 49)[:-1]], [(0, 0.0)]) for q in (0.97, 0.86, 0.74)]
        radiograph(k, Rp * 2, Rp * 2, rings + _xray_items(Rp * 1.62, Rp * 1.20), 0.005)
        c = np.array([0.90, 1.215 + k.y0])
        for part in k.parts[n0:]:
            r = np.linalg.norm(part.P[:, :2] - c, axis=1)
            part.C = part.C * (1 - 0.5 * np.clip(r / Rp, 0, 1) ** 3)[:, None]
            part.T = part.T[r[part.T].max(1) < Rp * 0.975]
    # billing on both sides, with bulbs
    for zs in (1, -1):
        zp = zs * (zw - 0.045)
        W_, h0 = tw * 0.98, y1 + 0.012
        hh = H - 0.01 - h0
        P = [(-W_ / 2, h0), (W_ / 2, h0), (W_ / 2, h0 + hh * 0.42)] + [(W_ * 0.46 * math.cos(t), h0 + hh * 0.42 + hh * 0.58 * math.sin(t)) for t in np.linspace(0, math.pi, 22)] + [(-W_ / 2, h0 + hh * 0.42)]
        with k.frame(at=(0, 0, zp), rot=(0, 0 if zs > 0 else 180, 0)):
            k.add('gloss', prism(P, 0.06, 0.005, 2).drop('ny'), color=LAC, uv='box')
            inner = _inset(np.array(P), 0.030)
            k.add('gloss', prism(inner, 0.004).drop('nz'), at=(0, 0, 0.031), color=CREAM, uv='box')
            k.add('brass', prism(_inset(np.array(P), 0.018), 0.010, 0.002, 1, holes=[_inset(np.array(P), 0.032)]).drop('nz'), at=(0, 0, 0.035), color=W, uv='box')
            a, b = (('BAGGAGE CLAIMS', 'NONE OF THEM PROVEN') if zs > 0 else ('CONTENTS: BAG', 'CONTENTS OF BAG: SEE BAG'))
            text(k, a, 0.092, at=(0, h0 + hh * 0.51, 0.034), color=WINE, weight=0.21, fit=W_ * 0.70, seg=4)
            text(k, b, 0.040, at=(0, h0 + hh * 0.24, 0.034), color='#2a1a12', fit=W_ * 0.74)
            bulbs(k, [(W_ * 0.445 * math.cos(t), h0 + hh * 0.43 + hh * 0.545 * math.sin(t), 0.040) for t in np.linspace(0.05, math.pi - 0.05, 11)], (0, 0, 1), 0.017)


# ═════════════════════════════ 1062 rose window ═════════════════════════════

@landmark(1062, budget=26000, hangs=True)
def rose_window(k: Kit) -> None:
    """Circular tracery; twelve lancets of glass with circuit traces instead of saints. The hub is open for a laser housing."""
    if k.w > 6:
        return _rib_net(k)
    if k.h > k.w * 1.3:
        return _lancet_window(k) if k.d > 0.021 else _blind_arch(k)
    R, d = min(k.w, k.h) / 2, k.d
    big = R > 0.9
    glass = k.accent('#2f7bff')
    n = 12 if big else 8
    zb = -d / 2
    hub = max(0.17, R * 0.125)

    def lancet(a, r0, r1, half0, half1, m=6):
        """Pointed pane between radii r0 and r1 around the angle a: straight sides, an arch at the outer end."""
        rs = r1 - (r1 - r0) * 0.46
        pts = [(r0, -half0), (rs, -half1)]
        ogive = lambda t: half1 * (1 - t ** 1.75)
        pts += [(rs + (r1 - rs) * t, -ogive(t)) for t in np.linspace(0, 1, m + 1)[1:]]
        pts += [(rs + (r1 - rs) * t, ogive(t)) for t in np.linspace(1, 0, m + 1)[1:]]
        pts += [(r0, half0)]
        c, s = math.cos(a), math.sin(a)
        return [(x * c - y * s, x * s + y * c) for x, y in pts]
    st = TAU / n
    r0, r1, r2, r3 = hub + R * 0.075, R * 0.36, R * 0.40, R * 0.885
    panes = []
    for i in range(n):
        a = i * st
        panes.append((lancet(a, r2, r3, r2 * math.tan(st / 2) - R * 0.022, R * 0.72 * math.tan(st / 2) - R * 0.026), 0.55 + 0.18 * (i % 3), i, 0))
        b = a + st / 2                                                     # drops between the points
        ro = R * 0.045
        panes.append(([(R * 0.838 * math.cos(b) + ro * 1.0 * math.cos(t), R * 0.838 * math.sin(b) + ro * math.sin(t)) for t in np.linspace(0, TAU, 13)[:-1]], 1.25, i, 1))
        t0, t1 = b - st / 2 + 0.05, b + st / 2 - 0.05                      # inner circle
        panes.append(([(r0 * math.cos(t), r0 * math.sin(t)) for t in np.linspace(t0, t1, 4)] + [(r1 * math.cos(t), r1 * math.sin(t)) for t in np.linspace(t1, t0, 5)], 0.75 + 0.25 * (i % 2), i, 2))
    disc_ = [(R * 0.93 * math.cos(t), R * 0.93 * math.sin(t)) for t in np.linspace(0, TAU, 73)[:-1]]
    hole = [(hub * math.cos(t), hub * math.sin(t)) for t in np.linspace(0, TAU, 29)[:-1]]
    k.add('metal', prism(disc_, d * 0.42, 0.006, 1, holes=[p for p, *_ in panes] + [hole]), at=(0, 0, zb + d * 0.47), color='#4a5462', uv='box')
    # heavy rim in two steps, bolted
    k.add('metal', lathe([(R, 0), (R, d * 0.55), (R * 0.985, d * 0.80), (R * 0.955, d * 0.98), (R * 0.925, d * 0.98), (R * 0.905, d * 0.78), (R * 0.895, d * 0.5)], 96, sharp=35).rot(x=90), at=(0, 0, zb), color='#5b6675', uv='box')
    m = 24 if big else 12
    with k.frame(at=(0, 0, zb + d * 0.985)):
        hw.bolts(k, [(R * 0.94 * math.cos((i + 0.5) * TAU / m), R * 0.94 * math.sin((i + 0.5) * TAU / m)) for i in range(m)], 0.014 if big else 0.009, 'hex', '#9aa6b4')
    k.add('metal', lathe([(hub * 1.42, 0), (hub * 1.42, d * 0.80), (hub * 1.30, d * 0.97), (hub * 1.08, d * 0.97), (hub, d * 0.86), (hub, 0)], 44, sharp=35).rot(x=90), at=(0, 0, zb), color='#8b97a6', uv='box')
    with k.frame(at=(0, 0, zb + d * 0.97)):
        hw.bolts(k, [(hub * 1.19 * math.cos(i * TAU / 8), hub * 1.19 * math.sin(i * TAU / 8)) for i in range(8)], 0.010, 'hex', '#c4ccd6')
    dark(k, hub * 2, hub * 2, (0, 0, zb + 0.002), color='#050607')
    # glass: unlit, brighter towards the middle of each pane, every pane its own blue
    hues = ((0.55, 0.85, 1.15), (0.75, 1.0, 1.0), (0.35, 0.62, 1.05), (1.1, 1.05, 1.0), (0.5, 1.1, 0.95))
    zg = zb + d * 0.30
    for p, L, i, kind_ in panes:
        q = np.array(p)
        c = q.mean(0)
        t = 1.05
        v = [(c[0], c[1], 0)] + [(c[0] + (x - c[0]) * 0.55, c[1] + (y - c[1]) * 0.55, 0) for x, y in p] + [(c[0] + (x - c[0]) * t, c[1] + (y - c[1]) * t, 0) for x, y in p]
        N = len(p)
        f = [[0, 1 + j, 1 + (j + 1) % N] for j in range(N)] + [[1 + j, 1 + N + j, 1 + N + (j + 1) % N, 1 + (j + 1) % N] for j in range(N)]
        g = Geo(v, f)
        g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
        far = np.linalg.norm(q - c, axis=1).max()
        hue = hues[(i * 2 + kind_ * 3) % 5]
        k.add('glow', g.move(z=zg), color=glass.mul(*[0.72 * L * x for x in hue]), cull=False, crevice=0,
              vcol=lambda P, _n, c=c, far=far: 1.15 - 0.85 * np.clip(np.linalg.norm(P[:, :2] - c, axis=1) / far, 0, 1))
        if kind_ == 0:  # leading: a trace up the middle with pads, two that branch off
            a = i * st
            ca, sa = math.cos(a), math.sin(a)
            Z = zg + 0.004
            to = lambda x, y: (x * ca - y * sa, x * sa + y * ca, Z)
            wd = R * 0.0055
            e = R * 0.030
            q0, q1, q2, q3 = (0.76, 0.62, 0.70, 0.55) if i % 2 else (0.68, 0.74, 0.58, 0.66)
            for path in ([(r2, -e * 0.5), (R * q0, -e * 0.5)], [(r2, e * 0.5), (R * q1, e * 0.5)],
                         [(R * 0.47, -e * 1.5), (R * 0.51, -e * 2.0), (R * q2, -e * 2.0)], [(R * 0.47, e * 1.5), (R * 0.51, e * 2.0), (R * q3, e * 2.0)]):
                k.add('paint', join([bar(to(*a_), to(*b_), 2 * wd, 0.003, 0, up=(0, 0, 1)).drop('nz') for a_, b_ in zip(path, path[1:])]), color='#0b0f16', uv='box', cull=False, crevice=0)
                x, y = path[-1]
                k.add('paint', prism([(px * R * 0.016, py * R * 0.016) for px, py in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 0.002).drop('nz px nx py ny').rot(z=math.degrees(a)), at=to(x, y), color='#0b0f16', uv='box', cull=False, crevice=0)
                k.add('glow', plane(R * 0.017, R * 0.017).rot(z=math.degrees(a)), at=to(x, y)[:2] + (Z + 0.0022,), color=glass.mul(1.3, 1.5, 1.4), cull=False, crevice=0)


def _ogive(w, y0, ys, h, m=9, q=0.0):
    """Outline of a pointed arch, counter-clockwise from the lower right corner; `q` insets it."""
    a = w / 2 - q
    r = w * 1.4 - q
    top = ys + (h - ys) * (1 - q * 1.35 / w)
    end = math.acos(max(-1.0, 1 - a / r))
    right = [(a - r + r * math.cos(t), ys + (top - ys) * math.sin(t) / math.sin(end)) for t in np.linspace(0, end, m)]
    right[-1] = (0.0, top)
    return [(a, y0 + q)] + right + [(-x, y) for x, y in right[-2::-1]] + [(-a, y0 + q)]


def _blind_arch(k: Kit) -> None:
    """The frame of a lancet without its window: two steel steps and a hair of light, open in the middle."""
    w, h, d = k.w, k.h, k.d
    ys = h - w * 0.98
    zb = -d / 2
    glass = k.accent('#2f7bff')
    with k.frame(at=(0, k.y0, 0)):
        def rim(q0, q1, t, z, c, m=15):
            o, i_ = _ogive(w, 0, ys, h, m, q0), _ogive(w, 0, ys, h, m, q1)
            o = [(x, max(y, 0.002) if j in (0, len(o) - 1) else y) for j, (x, y) in enumerate(o)]
            band = [(o[0][0], 0.002)] + o[1:-1] + [(o[-1][0], 0.002)] + [(i_[-1][0], 0.002)] + i_[-2:0:-1] + [(i_[0][0], 0.002)]
            k.add('metal', prism(band, t, 0.002, 1).drop('nz'), at=(0, 0, z + t / 2), color=c, uv='box')
        rim(0.0, 0.085, d * 0.55, zb, '#4f5b6e')
        rim(0.014, 0.044, d * 0.42, zb + d * 0.55, '#7b8aa2')
        line_ = _ogive(w, 0.03, ys, h, 15, 0.0655)[0:]
        k.add('glow', tube([(x, y, zb + d * 0.55 + 0.002) for x, y in line_], 0.0055, 5, smooth=0), color=glass.mul(1.5, 1.5, 1.35), cull=False, crevice=0)
        for q in (-1, 1):
            k.add('metal', box(0.105, 0.16, d * 0.96, 0.003, 1), at=(q * (w / 2 - 0.052), 0.08, 0), color='#7b8aa2')


def _lancet_window(k: Kit) -> None:
    """Two lights under a pointed arch with a small wheel between their heads: dark steel tracery, lozenges of blue glass, a trace
    of copper running up every light. Flat enough (3 cm) to hang where people walk."""
    w, h, d = k.w, k.h, k.d
    glass = k.accent('#2f7bff')
    zb = -d / 2
    ys = h - w * 0.98                                             # spring line of the big arch
    fw, mw = 0.075, 0.046                                         # frame, mullion
    outer = _ogive(w, 0, ys, h, 13)
    inner = _ogive(w, 0, ys, h, 13, fw)
    with k.frame(at=(0, k.y0, 0)):
        k.add('metal', prism(outer, d * 0.60, 0.003, 1, holes=[inner]).drop('nz'), at=(0, 0, zb + d * 0.30), color='#4f5b6e', uv='box')
        o2, i2 = _ogive(w, 0, ys, h, 13, 0.012), _ogive(w, 0, ys, h, 13, 0.040)
        k.add('metal', prism(o2, d * 0.40, 0.004, 1, holes=[i2]).drop('nz'), at=(0, 0, zb + d * 0.80), color='#7b8aa2', uv='box')
        dark_ = Geo([(x, y, 0) for x, y in outer], [list(range(len(outer)))])
        k.add('plastic', dark_ if dark_.face_normals()[0][0, 2] > 0 else dark_.flip(), at=(0, 0, zb + 0.0015), color='#05070b', uv='box', cull=False, crevice=0)
        # the two lights
        lw = (w - 2 * fw - mw) / 2
        lh = ys + w * 0.30
        ls = lh - lw * 0.98
        zg, zt = zb + d * 0.22, zb + d * 0.40
        hues = ((0.60, 0.90, 1.10), (0.35, 0.62, 1.05), (0.80, 1.05, 1.0), (0.45, 0.75, 1.1))
        rows = max(2, round((ls - fw) / (lw * 1.55)))
        step = (ls - fw) / rows
        leads = []

        def pane(pts, L, hue, amber=False):
            q = np.array(pts)
            c = q.mean(0)
            N = len(pts)
            g = Geo([(c[0], c[1], 0)] + [(x, y, 0) for x, y in pts], [[0, 1 + j, 1 + (j + 1) % N] for j in range(N)])
            g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
            far = np.linalg.norm(q - c, axis=1).max()
            v = 0.13 + 0.42 * (c[1] / h) ** 1.4                    # brighter towards the vault
            col = (0.95 * v * L, 0.42 * v * L, 0.11 * v * L) if amber else glass.mul(*[1.05 * v * L * x for x in hue])
            k.add('glow', g, at=(0, 0, zg), color=col, cull=False, crevice=0, vcol=lambda P, _n, c=c, far=far: 1.12 - 0.62 * np.clip(np.linalg.norm(P[:, :2] - np.array([c[0], c[1] + (k.y0 if P[:, 1].min() < 0 else 0)]), axis=1) / far, 0, 1))
            leads.extend(zip(pts, pts[1:] + pts[:1]))
        for s in (-1, 1):
            cx = s * (mw / 2 + lw / 2)
            x0, x1 = cx - lw / 2, cx + lw / 2
            for j in range(rows):
                ya, yb_ = fw + j * step, fw + (j + 1) * step
                ym = (ya + yb_) / 2
                e = lw * 0.10
                L = [0.85, 1.05, 0.95, 1.15][(j * 3 + (s > 0)) % 4]
                loz = [(cx, ya), (x1, ym), (cx, yb_), (x0, ym)]
                ci = [(cx, ym - step * 0.24), (cx + lw * 0.24, ym), (cx, ym + step * 0.24), (cx - lw * 0.24, ym)]
                for a_ in range(4):                                # the lozenge in four, a stone in the middle
                    b_ = (a_ + 1) % 4
                    pane([loz[a_], loz[b_], ci[b_], ci[a_]], L * (1.0 if (a_ + j) % 2 else 0.72), hues[(j + a_) % 4])
                pane(ci, 1.75, hues[2], amber=(j + (s > 0)) % 3 == 1)
                for (px, py), (qx, qy), (rx, ry) in (((cx, ya), (x1, ya), (x1, ym)), ((x1, ym), (x1, yb_), (cx, yb_)), ((cx, yb_), (x0, yb_), (x0, ym)), ((x0, ym), (x0, ya), (cx, ya))):
                    pane([(px, py), (qx, qy), (rx, ry)], 0.60, hues[1])
            head = [(x + cx, y) for x, y in _ogive(lw, 0, ls, lh, 7)][1:-1]
            mid = len(head) // 2
            pane(head[:mid + 1] + [(cx, ls)], 1.1, hues[0])
            pane([(cx, ls)] + head[mid:], 0.9, hues[3])
        # the wheel between the heads
        ry, rr = ys + w * 0.44, w * 0.155
        for i in range(6):
            a0, a1 = i * TAU / 6 + 0.26, (i + 1) * TAU / 6 + 0.26
            pane([(rr * 0.30 * math.cos(a0), ry + rr * 0.30 * math.sin(a0))] + [(rr * math.cos(t), ry + rr * math.sin(t)) for t in np.linspace(a0, a1, 5)] + [(rr * 0.30 * math.cos(a1), ry + rr * 0.30 * math.sin(a1))], 1.25 if i % 2 else 0.95, hues[i % 4])
        pane([(rr * 0.30 * math.cos(t), ry + rr * 0.30 * math.sin(t)) for t in np.linspace(0, TAU, 9)[:-1]], 2.2, hues[2], amber=True)
        # lead: flat dark strips over every seam
        done, strips = set(), []
        for (ax, ay), (bx, by) in leads:
            key = tuple(sorted(((round(ax, 3), round(ay, 3)), (round(bx, 3), round(by, 3)))))
            L = math.hypot(bx - ax, by - ay)
            if key in done or L < 0.004:
                continue
            done.add(key)
            nx, ny = -(by - ay) / L * 0.0062, (bx - ax) / L * 0.0062
            strips.append(Geo([(ax - nx, ay - ny, 0), (bx - nx, by - ny, 0), (bx + nx, by + ny, 0), (ax + nx, ay + ny, 0)], [[0, 1, 2, 3]]))
        g = join(strips)
        k.add('plastic', g, at=(0, 0, zg + 0.0016), color='#070a10', uv='box', cull=False, crevice=0)
        # tracery in front: mullion, heads of the two lights, ring of the wheel, saddle bars
        k.add('metal', box(mw, ls + w * 0.05, d * 0.42, 0.004, 1), at=(0, (ls + w * 0.05) / 2, zt), color='#6d7b91')
        for s in (-1, 1):
            cx = s * (mw / 2 + lw / 2)
            o, i_ = _ogive(lw + 0.052, ls - 0.02, ls, lh + 0.034, 8), _ogive(lw - 0.006, ls - 0.021, ls, lh - 0.006, 8)
            band = [(x + cx, y) for x, y in o] + [(x + cx, y) for x, y in i_[::-1]]
            k.add('metal', prism(band, d * 0.36, 0.003, 1).drop('nz'), at=(0, 0, zt), color='#6d7b91', uv='box')
        k.add('metal', prism([(rr * 1.20 * math.cos(t), ry + rr * 1.20 * math.sin(t)) for t in np.linspace(0, TAU, 29)[:-1]], d * 0.40, 0.003, 1, holes=[[(rr * 0.98 * math.cos(t), ry + rr * 0.98 * math.sin(t)) for t in np.linspace(0, TAU, 29)[:-1]]]).drop('nz'), at=(0, 0, zt), color='#7b8aa2', uv='box')
        # what is left between arch, heads and wheel is steel
        for j in range(1, rows + 1):
            k.add('metal', box(w - 2 * fw + 0.02, 0.017, d * 0.22, 0.002, 1), at=(0, fw + j * step, zg + 0.0045), color='#3c4656')
        k.add('metal', box(w - 0.004, 0.075, d * 0.98, 0.005, 2), at=(0, 0.0375, 0), color='#7b8aa2')
        plate_ = _ogive(w, ls, ys, h, 13, fw * 0.6)
        holes = [[(x + s * (mw / 2 + lw / 2), y) for x, y in _ogive(lw, ls + 0.004, ls + 0.005, lh, 7)] for s in (-1, 1)] + [[(rr * 1.02 * math.cos(t), ry + rr * 1.02 * math.sin(t)) for t in np.linspace(0, TAU, 25)[:-1]]]
        k.add('metal', prism(plate_, 0.004, 0.0, holes=holes).drop('nz'), at=(0, 0, zg + 0.003), color='#323b4a', uv='box')


# ═════════════════════════════ 1063 cooling organ ═════════════════════════════

@landmark(1063, budget=24000)
def cooling_organ(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    if h < 3:
        return _saint_rack(k)
    k.gap = 0.06
    ch = 0.70
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', dense(box(w - 0.02, ch, d - 0.02, 0.006, 1), 0.4, 'x'), at=(0, ch / 2, 0), color='#1d232c')
        k.add('metal', box(w, 0.035, d, 0.006, 2), at=(0, ch, 0), color=DIM)
        k.add('metal', box(w, 0.030, d, 0.006, 2), at=(0, 0.02, 0), color=DIM)
        zf = d / 2 - 0.009
        for i in range(5):
            x = (i - 2) * w / 5
            if i == 2:
                k.add('brass', prism(rrect(w / 5 - 0.06, 0.34, 0.01, 3), 0.004, 0.001, 1).drop('nz'), at=(x, ch * 0.52, zf), color=W, uv='box')
                lines(k, [('COOLING ORGAN', 1.3), ('OPUS 404 IN B FLAT', 0.8), ('FOR FORTY FANS', 0.8), ('AND NO AUDIENCE', 0.8)], 0.034, (x, ch * 0.52, zf + 0.0025), '#20150c', fit=w / 5 - 0.12)
                continue
            k.add('paint', frame_ring(w / 5 - 0.05, 0.50, 0.008, 0.02, 0.008), at=(x, ch * 0.5, zf), color='#39424e', uv='box')
            with k.frame(at=(x, ch * 0.5, zf)):
                slots(k, w / 5 - 0.14, 15, 0.029, 0.013)
        k.add('glow', dense(box(w - 0.10, 0.010, 0.012), 0.3, 'x'), at=(0, ch + 0.030, d / 2 - 0.03), color=(0.10, 0.38, 1.05), cull=False, crevice=0)
        # ranks: (number, half width of the rank, height at its middle, at its edges, bulge, colour)
        yb = ch + 0.02
        copper = '#b08c78'
        ranks = []
        x = -w / 2 + 0.05
        spec = [(5, 0.115, 0.86, 0.66, 0.10, DIM), (6, 0.078, 0.50, 0.72, 0.0, STEEL), (7, 0.128, 1.0, 0.70, 0.13, copper), (6, 0.078, 0.72, 0.50, 0.0, STEEL), (5, 0.115, 0.86, 0.66, 0.10, DIM)]
        tot = sum(n * pitch for n, pitch, *_ in spec) + 4 * 0.075
        f = (w - 0.10) / tot
        for n, pitch, a, b, bulge, col in spec:
            ranks.append((x, n, pitch * f, a, b, bulge, col))
            x += n * pitch * f + 0.075 * f
        HH = h - yb - 0.012
        for j, (x0, n, p, a, b, bulge, col) in enumerate(ranks):
            for i in range(n):
                u = (i + 0.5) / n * 2 - 1
                top = (a + (b - a) * abs(u)) if bulge else (a + (b - a) * (u + 1) / 2)
                _pipe(k, x0 + (i + 0.5) * p, yb, bulge * (1 - u * u), p * 0.46 * (1.0 if bulge else 0.94), HH * top, col, 0.30 + 0.05 * (i % 2 if bulge else 0) + (0.05 * (1 - abs(u)) if bulge else 0))
            if j:  # posts between the ranks
                xp = x0 - 0.0375 * f
                k.add('paint', dense(box(0.05, HH * 0.80, 0.09, 0.006, 1), 0.5, 'y'), at=(xp, yb + HH * 0.40, -0.02), color='#262e39')
                k.add('metal', cyl(0.036, 0.16, 0.002, 4), at=(xp, yb + HH * 0.80 + 0.08, -0.02), rot=(0, 45, 0), color=STEEL)
            # the band that holds a rank
            for yy in (0.36, 0.52):
                hh = yb + HH * (min(a, b) * 0.72 if yy > 0.4 else 0.30)
                arc = [(x0 + n * p * t, hh, bulge * (1 - (2 * t - 1) ** 2) + p * 0.46 + 0.008) for t in np.linspace(0.02, 0.98, 9 if bulge else 2)]
                k.add('metal', sweep(rrect(0.012, 0.045, 0.003, 1), arc), color='#2b333e', uv='box')
        k.add('paint', box(w - 0.06, HH * 0.52, 0.03), at=(0, yb + HH * 0.26, -d / 2 + 0.03), color='#0c0f14')


def _pipe(k: Kit, x, y0, z, r, H, col, foot) -> None:
    """Organ pipe: cone foot, mouth with lip and ears, body with an open top."""
    f = foot
    k.add('metal', lathe([(r * 0.34, 0), (r * 0.42, f * 0.1), (r, f), (r, f + 0.012)], 12, sharp=30), at=(x, y0, z), color=col, uv='keep')
    body = lathe([(r, f + 0.012)] + [(r, y) for y in np.linspace(f + 0.012, H - 0.010, max(3, round((H - f) / 0.45)))[1:]] + [(r * 1.05, H - 0.008), (r * 1.05, H), (r * 0.92, H), (r * 0.90, H - 0.06)], 14, sharp=40, grain='axis')
    k.add('metal', body, at=(x, y0, z), color=col, uv='keep')
    k.add('plastic', disc(r * 0.91, 12), at=(x, y0 + H - 0.05, z), color='#050607', cull=False, crevice=0)
    m = r * 1.15
    k.add('plastic', plane(m, m * 0.42), at=(x, y0 + f + m * 0.26, z + r * 0.985 + 0.001), color='#040506', cull=False, crevice=0)
    k.add('metal', prism([(-m / 2, 0), (m / 2, 0), (m / 2, m * 0.5), (0, m * 1.5), (-m / 2, m * 0.5)], 0.004, 0.001, 1).rot(x=-3), at=(x, y0 + f + m * 0.46, z + r * 0.99), color=col, uv='box', crevice=0.6)
    for s in (-1, 1):
        k.add('metal', box(0.005, m * 0.62, r * 0.42), at=(x + s * m * 0.54, y0 + f + m * 0.26, z + r * 0.90), color=col, crevice=0.6)


# ═════════════════════════════ 1064 / 1065 bank vault ═════════════════════════════

VR, VY = 1.62, 1.66        # clear radius of the portal and the height of its centre


@landmark(1064, budget=26000)
def vault_portal(k: Kit) -> None:
    """Round steel frame on a wall, cut off by the floor; the door in its middle belongs to the level (1.6 × 2.6 m)."""
    if k.w > 6:
        return _hall_frame(k)
    k.gap = 0.05
    k.overflow = [0.01] * 6
    zb = -k.d / 2
    with k.frame(at=(0, k.y0 + VY, zb)):
        fl = -VY + 0.004
        # plate between door and ring: four sheets with joints and rivets
        dw, dh, lw, lh = 0.965, 2.735 - VY, 0.36, 2.90 - VY
        half = [(R_ * math.cos(t), R_ * math.sin(t)) for R_ in (VR + 0.02,) for t in np.linspace(math.asin(fl / (VR + 0.02)) if abs(fl) < VR else -math.pi / 2, math.pi - math.asin(fl / (VR + 0.02)) if abs(fl) < VR else 1.5 * math.pi, 60)]
        if abs(fl) >= VR:
            half = [(x, max(y, fl)) for x, y in half]
        door = [(-dw, fl + 0.001), (dw, fl + 0.001), (dw, dh), (lw, dh), (lw, lh), (-lw, lh), (-lw, dh), (-dw, dh)]
        g = prism(half, 0.012, 0.0, holes=[door]).drop('nz')
        k.add('metal', dense(g, 0.28, 'xy'), at=(0, 0, 0.006), color='#6f7a86', uv='box', grain='y')
        for x, y0_, y1_ in ((0.0, lh, VR), ):
            k.add('metal', box(0.10, y1_ - y0_, 0.008, 0.002, 1), at=(x, (y0_ + y1_) / 2, 0.015), color='#8d98a4')
        for s in (-1, 1):
            k.add('metal', box(VR - dw - 0.02, 0.10, 0.008, 0.002, 1), at=(s * (VR + dw) / 2, 0.42, 0.015), color='#8d98a4')
            for i in range(5):
                with k.frame(at=(s * (dw + 0.06 + i * (VR - dw - 0.12) / 4), 0.42, 0.019)):
                    hw.screw(k, 0.012, 'pan', '#c4ccd4')
        for i in range(7):
            with k.frame(at=(0, lh + 0.03 + i * (VR - lh - 0.06) / 6, 0.019)):
                hw.screw(k, 0.012, 'pan', '#c4ccd4')
        # the ring itself: three steps, lower part cut by the floor
        for R0, R1, d_, c in ((VR + 0.30, VR + 0.48, 0.016, '#5c6672'), (VR + 0.02, VR + 0.32, 0.026, '#a3adb8'), (VR - 0.045, VR + 0.045, 0.030, '#cdd5dc')):
            k.add('metal', ring(R0, R1, d_, 0.005, 108, y0=fl), color=c, uv='box')
        k.add('brass', ring(VR + 0.300, VR + 0.330, 0.031, 0.004, 108, y0=fl), color=W, uv='box')
        n = 30
        for i in range(n):  # sockets for the bolts of the door, screws on the outer flange
            a = (i + 0.5) * TAU / n
            x, y = math.cos(a), math.sin(a)
            if y * (VR + 0.11) > fl + 0.07:
                with k.frame(at=(x * (VR + 0.105), y * (VR + 0.105), 0.026)):
                    k.add('brass', lathe([(0.040, 0), (0.040, 0.004), (0.030, 0.0045)], 18, sharp=40).rot(x=90), color=W, uv='box')
                    k.add('plastic', disc(0.0305, 16, axis='z').move(z=0.002), color='#040506', cull=False, crevice=0)
            if y * (VR + 0.40) > fl + 0.05:
                with k.frame(at=(math.cos(a + TAU / n / 2) * (VR + 0.405), math.sin(a + TAU / n / 2) * (VR + 0.405), 0.016)):
                    hw.screw(k, 0.020, 'hex', '#aab4be')
        arch_text(k, 'PARALLAX & PARTNERS TRUST', 0.092, VR + 0.222, (0, 0, 0.0265), 90, '#1c232b', 'paint', 0.2)
        arch_text(k, 'IN PROCESS WE', 0.062, VR + 0.222, (0, 0, 0.0265), 158, '#1c232b', 'paint', 0.19)
        arch_text(k, 'DOORS MAY BE IMAGINARY', 0.050, VR + 0.222, (0, 0, 0.0265), 22, '#1c232b', 'paint', 0.19)
        # line of light on the inner edge
        a0 = math.asin((fl + 0.02) / (VR - 0.05)) if abs(fl) < VR - 0.05 else -1.38
        pts = [((VR - 0.052) * math.cos(t), (VR - 0.052) * math.sin(t), 0.020) for t in np.linspace(a0, math.pi - a0, 80)]
        k.add('glow', tube(pts, 0.0075, 6, smooth=0, caps=None), color=(1.55, 0.92, 0.36), cull=False, crevice=0)


@landmark(1065, budget=40000)
def vault_leaf(k: Kit) -> None:
    """The round door, seen from inside: stepped plug, bolts drawn back, bolt work under brass, hand wheel."""
    k.gap = 0.06
    k.overflow = [0.02] * 6
    cx = -0.10
    R = 1.60
    zb = -k.d / 2 + 0.004
    with k.frame(at=(cx, k.y0 + R + 0.012, zb)):
        steps = [(R, 0), (R, 0.075), (R - 0.012, 0.087), (R - 0.085, 0.092), (R - 0.10, 0.10), (R - 0.10, 0.165), (R - 0.115, 0.177), (R - 0.185, 0.182), (R - 0.20, 0.19), (R - 0.20, 0.300), (R - 0.235, 0.335), (R - 0.29, 0.335), (R - 0.30, 0.322)]
        k.add('metal', lathe(steps, 80, sharp=30).rot(x=90), color='#b4bdc7', uv='box')
        for q, z in ((R - 0.052, 0.0925), (R - 0.152, 0.1825)):  # brass seals on the steps
            k.add('brass', ring(q - 0.010, q + 0.010, 0.004, 0.0015, 80), at=(0, 0, z - 0.002), color=W, uv='box')
        n = 24
        for i in range(n):  # bolts, half drawn
            a = (i + 0.5) * TAU / n
            u = np.array([math.cos(a), math.sin(a), 0])
            k.add('chrome', cyl(0.042, 0.185, seg=14, bevel=0.008, bseg=1).align(u, u * (R - 0.1375) + np.array([0, 0, 0.245])), color='#e6ebf0')
            k.add('brass', cyl(0.056, 0.022, seg=14, bevel=0.005, bseg=1).align(u, u * (R - 0.194) + np.array([0, 0, 0.245])), color=W)
        Rf = R - 0.30
        zf = 0.290
        # face plate, engine-turned in rings, brass border with screws
        k.add('metal', _face(Rf, 8, 60), at=(0, 0, zf), color='#39434e', uv='box', cull=False)
        k.add('brass', ring(Rf - 0.075, Rf + 0.006, 0.036, 0.006, 80), at=(0, 0, zf), color='#eadcc0', uv='box')
        with k.frame(at=(0, 0, zf + 0.036)):
            k.add('metal', join([cyl(0.012, 0.008, 0.009, seg=8, axis='z').move((Rf - 0.036) * math.cos(i * TAU / 36), (Rf - 0.036) * math.sin(i * TAU / 36), 0.004) for i in range(36)]), color='#8a8272')
        # bolt work: rods from the cam ring to every bolt, guides on the way
        for i in range(n):
            a = (i + 0.5) * TAU / n
            u = np.array([math.cos(a), math.sin(a), 0])
            near = abs(u[0]) < 0.26          # behind the clocks and the name plate the rods start further out
            r0 = 1.0 if near else 0.60 if i % 2 else 0.50
            k.add('metal', rod(u * r0 + (0, 0, zf + 0.040), u * (Rf - 0.06) + (0, 0, zf + 0.040), 0.019 if i % 2 else 0.024, 10), color='#c8d0d8' if i % 2 else '#dfe5ea', uv='box')
            for r_ in ((1.12,) if near else (0.78, 1.10) if i % 2 == 0 else (0.94,)):
                with k.frame(at=tuple(u * r_ + (0, 0, zf + 0.030)), rot=(0, 0, math.degrees(a))):
                    k.add('brass' if i % 2 == 0 else 'metal', box(0.075, 0.10, 0.058, 0.007, 1), at=(0, 0, 0.010), color=W if i % 2 == 0 else '#6d7783')
                    k.add('metal', join([cyl(0.0085, 0.006, 0.0065, seg=8, axis='z').move(0, q * 0.037, 0.042) for q in (-1, 1)]), color='#5b6068')
        # cam ring with teeth, turned by a pinion
        teeth = 40
        o = [(rr * math.cos((j + q) * TAU / teeth), rr * math.sin((j + q) * TAU / teeth)) for j in range(teeth) for q, rr in ((0.0, 0.552), (0.30, 0.552), (0.42, 0.582), (0.86, 0.582))]
        k.add('brass', prism(o, 0.030, 0.0, holes=[[(0.445 * math.cos(t), 0.445 * math.sin(t)) for t in np.linspace(0, TAU, 49)[:-1]]]), at=(0, 0, zf + 0.075), color='#f0e4cc', uv='box')
        for i in range(6):
            a = i * TAU / 6 + 0.2
            k.add('metal', cyl(0.022, 0.03, seg=12, axis='z', bevel=0.004), at=(0.50 * math.cos(a), 0.50 * math.sin(a), zf + 0.095), color='#6d7783')
        k.add('metal', lathe([(0.40, 0), (0.40, 0.05), (0.385, 0.07), (0.30, 0.078), (0.285, 0.095), (0.13, 0.105), (0.115, 0.13), (0, 0.13)], 56, sharp=35).rot(x=90), at=(0, 0, zf + 0.02), color='#7d8894', uv='box')
        arch_text(k, 'TURN TO FEEL SAFE', 0.046, 0.345, (0, 0, zf + 0.0955), 90, '#14191f', 'paint', 0.2)
        arch_text(k, 'TURN BACK TO FEEL SAFER', 0.036, 0.345, (0, 0, zf + 0.0955), -90, '#14191f', 'paint', 0.19, inward=True)
        # hand wheel
        zw = k.d - 0.045
        with k.frame(at=(0, 0, 0), rot=(0, 0, 11)):
            k.add('brass', torus(0.36, 0.021, 60, 10).rot(x=90), at=(0, 0, zw), color=W, uv='box')
            k.add('brass', lathe([(0.052, zf + 0.12), (0.052, zw - 0.03), (0.085, zw - 0.025), (0.085, zw + 0.012), (0.060, zw + 0.030), (0, zw + 0.036)], 28, sharp=40).rot(x=90), color=W, uv='box')
            for i in range(6):
                a = i * TAU / 6
                u = np.array([math.cos(a), math.sin(a), 0])
                k.add('brass', tube([u * 0.07 + (0, 0, zw), u * 0.21 + (0, 0, zw - 0.006), u * 0.36 + (0, 0, zw)], 0.0145, 8, smooth=3), color=W)
                k.add('walnut', lathe([(0.0145, 0), (0.021, 0.018), (0.024, 0.055), (0.019, 0.095), (0.022, 0.112), (0, 0.122)], 12, sharp=50, grain='axis').align(u, u * 0.375 + np.array([0, 0, zw])), color='#e8cdb8')
        # three time locks that disagree
        with k.frame(at=(0, 0.79, zf + 0.012)):
            k.add('brass', box(0.62, 0.25, 0.06, 0.012, 2), at=(0, 0, 0.026), color='#eadcc0')
            k.add('gloss', plane(0.585, 0.215), at=(0, 0, 0.0566), color='#0f1318', cull=False)
            for i, (v, nm) in enumerate(((0.18, 'MONDAY'), (0.52, 'SOON'), (0.97, 'NEVER'))):
                with k.frame(at=((i - 1) * 0.19, 0.012, 0.054)):
                    gauge(k, 0.076, v, nm, rim='brass', depth=0.018, zone=None)
        with k.frame(at=(0, -0.80, zf + 0.004)):
            k.add('brass', prism(rrect(0.56, 0.17, 0.012, 3), 0.010, 0.002, 1).drop('nz'), at=(0, 0, 0.05), color=W, uv='box')
            for q in (-1, 1):
                k.add('metal', box(0.05, 0.05, 0.05), at=(q * 0.22, 0, 0.024), color='#5c6672')
            lines(k, [('MODEL 1953', 1.3), ('WITHSTANDS FIRE, FLOOD, FOLLOW-UP', 0.62)], 0.040, (0, 0, 0.0555), '#1a140c', fit=0.50)
        # hinge: two knuckles and a crane strap that reaches over the ring of the portal
        for y in (-0.78, 0.78):
            k.add('metal', box(0.62, 0.20, 0.085, 0.014, 2), at=(R - 0.24, y, 0.045), color='#7d8894')
            k.add('metal', cyl(0.082, 0.36, seg=22, bevel=0.012), at=(R + 0.10, y, 0.10), color='#c3cbd3')
            for q in (-1, 1):
                k.add('brass', cyl(0.086, 0.018, seg=22, bevel=0.004, bseg=1), at=(R + 0.10, y + q * 0.10, 0.10), color=W)
        k.add('metal', cyl(0.040, 1.24, seg=18, caps='none'), at=(R + 0.10, 0, 0.10), color='#8d98a4')


def _face(R, nr, ns) -> Geo:
    """Flat disc facing +Z with rings of vertices, so that light on it stays round."""
    v, f = [(0, 0, 0)], []
    for j in range(1, nr + 1):
        v += [(R * j / nr * math.cos(i * TAU / ns), R * j / nr * math.sin(i * TAU / ns), 0) for i in range(ns)]
    for i in range(ns):
        f.append([0, 1 + i, 1 + (i + 1) % ns])
        for j in range(nr - 1):
            a, b = 1 + j * ns, 1 + (j + 1) * ns
            f.append([a + i, b + i, b + (i + 1) % ns, a + (i + 1) % ns])
    return Geo(v, f)


# ═════════════════════════════ 1066 deposit boxes ═════════════════════════════

@landmark(1066, budget=22000)
def deposit_boxes(k: Kit) -> None:
    """Safe-deposit boxes in rows of different height; every door with its number and two locks. One is not quite shut."""
    w, h, d = k.w, k.h, k.d
    if w < 1:
        return _votive(k)
    met = k.accent('#c2cad2')
    face = 'paint' if round(h * 100) % 10 == 1 else 'metal'      # 2.41 m high: painted doors, which do not mirror the room
    k.gap = 0.03
    k.overflow[4] = 0.05                                        # the door that is not quite shut
    zb = -d / 2
    fr = 0.035
    k.add('metal', dense(box(w, h, d * 0.42, 0.002, 1).drop('nz'), 0.4, 'xy'), at=(0, 0, zb + d * 0.21), color='#1c2127')
    k.add('metal', frame_ring(w, h, 0.004, fr, d * 0.78), at=(0, 0, zb), color=met.shade(0.72), uv='box')
    iw, ih = w - 2 * fr, h - 2 * fr
    nc = max(1, round(iw / 0.60))
    cw = iw / nc
    rows_ = [0.15, 0.15, 0.15, 0.21, 0.21, 0.15, 0.15, 0.30, 0.30, 0.46]
    hs, s = [], 0.0
    i = 0
    while s < ih - 0.06:
        hs.append(rows_[i % len(rows_)])
        s += hs[-1]
        i += 1
    hs = [q * ih / s for q in hs]
    num = 100 + k.ri(0, 5) * 100 + 1
    odd = (k.ri(0, nc - 1), k.ri(3, max(3, len(hs) - 5)))
    y = ih / 2
    zf = zb + d * 0.42
    for r, rh in enumerate(hs):
        sub = 2 if rh < 0.23 else 1
        for c in range(nc):
            for q in range(sub):
                bw = cw / sub
                x = -iw / 2 + c * cw + (q + 0.5) * bw
                yc = y - rh / 2
                ajar = (c, r) == odd and q == 0
                t = d * 0.46
                g = box(bw - 0.009, rh - 0.009, t, 0.0028, 1).drop('nz')
                sh = 0.90 + 0.2 * k.r()
                with k.frame(at=(x - (bw / 2 - 0.005 if ajar else 0), yc, zf + t / 2), rot=(0, -4 if ajar else 0, 0)):
                    ox = bw / 2 - 0.005 if ajar else 0
                    k.add(face, g, at=(ox, 0, 0), color=met.shade(sh), grain='x')
                    zz = t / 2
                    lx = bw / 2 - 0.055
                    for yy in ((-0.024, 0.024) if rh > 0.11 else (0,)):
                        k.add('brass', disc(0.013, 9, axis='z'), at=(ox + lx, yy, zz + 0.0008), color=W, uv='box', cull=False, crevice=0)
                        k.add('plastic', plane(0.003, 0.012), at=(ox + lx, yy, zz + 0.0014), rot=(0, 0, k.r(-20, 20)), color='#0a0a0b', cull=False, crevice=0)
                    k.add('brass', plane(0.074, 0.032).move(z=zz + 0.0006), at=(ox - bw / 2 + 0.065, 0.0 if rh < 0.2 else rh / 2 - 0.05, 0), color='#f4e8cc', uv='box', cull=False, crevice=0)
                    text(k, str(num), 0.021, at=(ox - bw / 2 + 0.065, 0.0 if rh < 0.2 else rh / 2 - 0.05, zz + 0.0008), color='#1a140c', seg=1, weight=0.2)
                    if rh > 0.3:
                        k.add('metal', frame_ring(bw - 0.10, rh - 0.16, 0.006, 0.006, 0.003), at=(ox, -0.02, zz), color=met.shade(0.8), uv='box')
                        text(k, ('PLAN B', 'HONESTY', 'SPARE SCOPE', 'BONUSES', 'APOLOGIES', 'Q5')[(num * 7 + c) % 6], 0.040, at=(ox, -0.02, zz), color='#20262c', stencil=True, fit=bw - 0.22)
                if ajar:
                    dark(k, bw - 0.01, rh - 0.01, (x, yc, zf + 0.001), color='#020203')
                    k.add('fabric', plane(0.020, 0.17), at=(x + bw * 0.38, yc - rh * 0.42, zf + t + 0.001), rot=(0, 0, 8), color='#b2231c', cull=False, crevice=0)
                num += 1
        y -= rh


# ═════════════════════════════ 1067 mainframe ═════════════════════════════

@landmark(1067, budget=36000)
def mainframe(k: Kit) -> None:
    """Big iron, load-bearing. Front: two tape drives beside a console; the middle of the front stays flat for a sign at 1.4 m
    and has a port at 0.6 m where the lower laser ends. Flanks: louvred doors with a flat field for a second sign."""
    w, h, d = k.w, k.h, k.d
    if w < 1:
        return _cctv(k)
    en = k.accent('#1f5458')
    k.gap = 0.03
    k.overflow = [0.015, 0.015, 0.006, 0.01, 0.03, 0.03]       # lifting eyes, hubs of the reels
    cream = '#e2d6b8'
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', box(w - 0.08, 0.10, d - 0.08), at=(0, 0.05, 0), color='#101214')
        k.add('metal', dense(box(w, 0.05, d, 0.004, 1), 0.6, 'xz'), at=(0, 0.115, 0), color=DIM)
        T = h - 0.10
        # carcass behind the skins
        k.add('paint', box(w - 0.04, T - 0.14, d - 0.05), at=(0, (T + 0.14) / 2, 0), color='#0d1012')
        # deck: walkable plates, painted warning
        k.add('metal', dense(box(w, 0.10, d, 0.012, 2), 0.45, 'xz'), at=(0, h - 0.05, 0), color='#99a3ad')
        for i in range(4):
            for j in (-1, 1):
                k.add('metal', box(w / 2 - 0.12, 0.004, d / 4 - 0.07, 0.0015, 1), at=(j * w / 4, h + 0.0005, (i - 1.5) * d / 4), color='#7c8690')
        k.add('paint', lettering('NOT A SHELF', 0.30, 0.2, stencil=True).rot(x=-90), at=(0, h + 0.0034, 0.25), rot=(0, 0, 0), color='#e0a81e', uv='box', cull=False, crevice=0)
        for sx in (-1, 1):
            for sz in (-1, 1):
                k.add('metal', torus(0.045, 0.010, 18, 7).rot(x=90), at=(sx * (w / 2 - 0.10), h - 0.052, sz * (d / 2 + 0.0)), color=STEEL)
        # front
        with k.frame(at=(0, 0, d / 2)):
            tw = 0.86
            for s in (-1, 1):
                with k.frame(at=(s * (w / 2 - tw / 2 - 0.015), 0, 0)):
                    _tape_drive(k, tw - 0.03, 0.15, T - 0.02, en, cream, s)
            _console(k, w - 2 * tw - 0.04, 0.15, T - 0.02, en, cream)
        # flanks and back
        for yaw, L, sg in ((90, d, 1), (-90, d, 0), (180, w, 0)):
            with k.frame(rot=(0, yaw, 0)):
                with k.frame(at=(0, 0, (w if yaw != 180 else d) / 2)):
                    n = 4
                    p = L / n
                    for i in range(n):
                        with k.frame(at=((i - (n - 1) / 2) * p, 0, 0)):
                            k.add('paint', dense(box(p - 0.012, T - 0.17, 0.022, 0.004, 1).drop('nz'), 0.32, 'xy'), at=(0, (T + 0.13) / 2, -0.011), color=en)
                            k.add('paint', dense(plane(p - 0.012, 0.16), 0.4, 'x'), at=(0, T - 0.16, 0.0008), color=cream, uv='box', cull=False)
                            with k.frame(at=(0, 0.55, 0)):
                                k.add('paint', frame_ring(p - 0.20, 0.56, 0.01, 0.014, 0.004), color=en.shade(0.7), uv='box')
                                slots(k, p - 0.26, 16, 0.032, 0.015)
                            with k.frame(at=(p / 2 - 0.06, 1.12, 0)):
                                k.add('chrome', box(0.022, 0.13, 0.016, 0.005, 2), at=(0, 0, 0.004), color='#dfe4e8')
                                with k.frame(at=(0, -0.10, 0)):
                                    hw.cam_lock(k, 0.011)
        for s in (-1, 1):  # corner posts
            for z in (-1, 1):
                k.add('metal', box(0.030, T - 0.13, 0.030, 0.006, 2), at=(s * (w / 2 - 0.014), (T + 0.14) / 2, z * (d / 2 - 0.014)), color=STEEL)


def _tape_drive(k: Kit, w, y0, y1, en, cream, s) -> None:
    H = y1 - y0
    k.add('paint', dense(box(w, H, 0.022, 0.006, 1).drop('nz'), 0.25, 'xy'), at=(0, (y0 + y1) / 2, -0.011), color=en)
    k.add('paint', dense(plane(w - 0.012, 0.14), 0.3, 'x'), at=(0, y1 - 0.08, 0.001), color=cream, uv='box', cull=False)
    text(k, 'TAPE A' if s < 0 else 'TAPE B', 0.055, at=(-w / 2 + 0.05, y1 - 0.08, 0.0014), color='#17383a', align='left', weight=0.2)
    for i in range(4):
        k.add('glow', box(0.020, 0.020, 0.004), at=(w / 2 - 0.055 - i * 0.045, y1 - 0.08, 0.003), color=((0.9, 0.05, 0.02), (0.75, 0.28, 0.02), (0.04, 0.62, 0.14), (0.04, 0.62, 0.14))[i], blink=((0, 0), (1.7, 0.2), (3.1, 0.5), (5.3, 0.8))[i], cull=False, crevice=0)
    gw, gh = w - 0.12, H - 0.62
    yc = y1 - 0.20 - gh / 2
    k.add('chrome', frame_ring(gw + 0.05, gh + 0.05, 0.05, 0.028, 0.012), at=(0, yc, 0), color='#d5dbe0', uv='box')
    dark(k, gw, gh, (0, yc, 0.0014), color='#11171a')
    R = min(gw * 0.36, gh * 0.235)
    for j, (yy, fill, tn) in enumerate(((yc + gh * 0.25, 0.88, 12), (yc - gh * 0.23, 0.62, 47))):
        with k.frame(at=((0.05 if j else -0.03) * s, yy, 0.002), rot=(0, 0, tn)):
            k.add('metal', ring(R * 0.92, R, 0.006, 0.001, 40), color='#dfe5e9', uv='box')
            k.add('plastic', prism([(R * fill * math.cos(t), R * fill * math.sin(t)) for t in np.linspace(0, TAU, 37)[:-1]], 0.004).drop('nz'), at=(0, 0, 0.002), color='#3a2418', uv='box')
            for q in range(3):  # spokes of the flange
                a = q * TAU / 3
                k.add('metal', prism([(R * 0.24 * math.cos(a - 0.7), R * 0.24 * math.sin(a - 0.7)), (R * 0.95 * math.cos(a - 0.28), R * 0.95 * math.sin(a - 0.28)), (R * 0.95 * math.cos(a), R * 0.95 * math.sin(a)), (R * 0.95 * math.cos(a + 0.28), R * 0.95 * math.sin(a + 0.28)), (R * 0.24 * math.cos(a + 0.7), R * 0.24 * math.sin(a + 0.7))], 0.003).drop('nz'), at=(0, 0, 0.0058), color='#cfd6dc', uv='box')
            k.add('gloss', lathe([(R * 0.30, 0), (R * 0.30, 0.012), (R * 0.24, 0.016), (R * 0.09, 0.016), (R * 0.08, 0.022), (0, 0.022)], 24, sharp=40).rot(x=90), at=(0, 0, 0.004), color='#c23a26', uv='box')
    yy = yc + 0.01
    k.add('plastic', tube([(-R * 0.98 * 0.86 - 0.03 * s, yc + gh * 0.25 - R * 0.2, 0.006), (-gw * 0.42, yy, 0.006), (-R * 0.60 + 0.05 * s, yc - gh * 0.23, 0.006)], 0.004, 4, smooth=0), color='#3a2418')
    for x, y in ((-gw * 0.42, yy), (gw * 0.40, yy + 0.03), (0, yy - 0.015)):
        k.add('metal', cyl(0.024, 0.022, seg=14, axis='z', bevel=0.003), at=(x, y, 0.012), color='#c9d0d6')
    k.add('metal', box(0.13, 0.05, 0.024, 0.005, 2), at=(gw * 0.18, yy + 0.02, 0.014), color='#8a949d')
    # lower door with a grille
    with k.frame(at=(0, y0 + 0.20, 0)):
        k.add('paint', frame_ring(w - 0.12, 0.28, 0.01, 0.012, 0.004), color=en.shade(0.7), uv='box')
        slots(k, w - 0.20, 7, 0.032, 0.014)


def _console(k: Kit, w, y0, y1, en, cream) -> None:
    H = y1 - y0
    port = rrect(0.32, 0.32, 0.03, 4)
    out = [(-w / 2, y0), (w / 2, y0), (w / 2, y1), (-w / 2, y1)]
    k.add('paint', dense(prism(out, 0.022, 0.0, holes=[[(x, y + 0.60) for x, y in port]]).drop('nz'), 0.25, 'xy'), at=(0, 0, -0.011), color=en, uv='box')
    # laser port: hazard frame, dark throat
    with k.frame(at=(0, 0.60, 0)):
        k.add('paint', frame_ring(0.44, 0.44, 0.03, 0.058, 0.006), color='#e0a81e', uv='box')
        for i in range(12):
            a = i * 30 + 15
            x, y = 0.19 * math.copysign(min(1, abs(math.cos(a * DEG)) * 1.35), math.cos(a * DEG)), 0.19 * math.copysign(min(1, abs(math.sin(a * DEG)) * 1.35), math.sin(a * DEG))
            k.add('paint', prism([(-0.02, -0.026), (0.004, -0.026), (0.02, 0.026), (-0.004, 0.026)], 0.0005).drop('nz px nx py ny'), at=(x, y, 0.0068), color='#16181a', uv='box', cull=False, crevice=0)
        for s in (-1, 1):
            k.add('paint', plane(0.32, 0.14), at=(0, s * 0.16, -0.07), rot=(90 * s, 0, 0), color='#16191c', cull=False)
            k.add('paint', plane(0.14, 0.32), at=(s * 0.16, 0, -0.07), rot=(0, -90 * s, 0), color='#16191c', cull=False)
        dark(k, 0.33, 0.33, (0, 0, -0.139), color='#0a0c0e')
    # field of lamps under a cream brow: it thinks, visibly
    k.add('paint', dense(plane(w - 0.012, 0.14), 0.3, 'x'), at=(0, y1 - 0.08, 0.001), color=cream, uv='box', cull=False)
    text(k, 'CENTRAL OPINION UNIT', 0.052, at=(0, y1 - 0.08, 0.0014), color='#17383a', weight=0.2, fit=w - 0.12)
    lw, lh = w - 0.14, 0.27
    yl = y1 - 0.32
    k.add('metal', frame_ring(lw + 0.04, lh + 0.04, 0.014, 0.018, 0.008), at=(0, yl, 0), color='#cdd3d8', uv='box')
    dark(k, lw + 0.01, lh + 0.01, (0, yl, 0.0014), color='#07090b')
    nx, ny = 26, 6
    for j in range(ny):
        for i in range(nx):
            c = ((0.95, 0.30, 0.03), (0.95, 0.30, 0.03), (0.80, 0.05, 0.02), (0.05, 0.55, 0.60))[k.ri(0, 3)]
            on = k.r() < 0.62
            k.add('glow', plane(0.018, 0.018), at=((i - (nx - 1) / 2) * lw / nx, yl + (j - (ny - 1) / 2) * lh / ny, 0.003), color=tuple(np.array(c) * (0.9 if on else 0.05)), blink=(k.r(0.4, 6.0), k.r()) if on and k.r() < 0.6 else (0, 0), cull=False, crevice=0)
    # switches and three gauges below the sign
    ys = 1.03
    k.add('metal', prism(rrect(w - 0.14, 0.20, 0.01, 3), 0.006, 0.0015, 1).drop('nz'), at=(0, ys, 0.003), color='#b9c1c8', uv='box')
    for i in range(14):
        k.add('plastic', box(0.026, 0.055, 0.016, 0.004, 1).rot(x=k.choice((-16, 16))), at=(-w / 2 + 0.12 + i * 0.052, ys + 0.035, 0.012), color=('#e8e0c8', '#c23a26', '#e8e0c8', '#1f6a6e')[i % 4])
        k.add('paint', plane(0.030, 0.004), at=(-w / 2 + 0.12 + i * 0.052, ys - 0.012, 0.0066), color='#1b1d20', cull=False, crevice=0, uv='box')
    text(k, 'HYPOTHESES', 0.020, at=(-w / 2 + 0.10, ys - 0.045, 0.0062), color='#1b1d20', align='left')
    for i, (v, nm) in enumerate(((0.92, 'LOAD'), (0.85, 'EGO'))):
        with k.frame(at=(w / 2 - 0.29 + i * 0.145, ys, 0.004)):
            gauge(k, 0.062, v, nm, rim='chrome', depth=0.020)


# ═════════════════════════════ 1068 lighting bar ═════════════════════════════

@landmark(1068, budget=16000, hangs=True)
def lighting_bar(k: Kit) -> None:
    """Pipe on clamps with stage lanterns that look forward and down, every one with its barn doors and safety chain."""
    w, h, d = k.w, k.h, k.d
    if h > 1:
        return _pin_rail(k)
    if d < 0.13:
        return _cloud(k)
    if d < 0.2:
        return _swags(k)
    k.gap = 0.14
    k.overflow[3] = 0.03                                        # barn doors
    yp = h / 2 - 0.19
    k.add('metal', cyl(0.0242, w - 0.02, seg=14, axis='x', bevel=0.004), at=(0, yp, -0.06), color='#c3c9cf', grain='x')
    for x in (-w * 0.36, 0, w * 0.36):
        k.add('metal', cyl(0.008, 0.19, seg=8, caps='none'), at=(x, h / 2 - 0.095, -0.06), color=STEEL)
        k.add('paint', box(0.09, 0.012, 0.09, 0.003, 1), at=(x, h / 2 - 0.006, -0.06), color='#1a1c1f')
        k.add('paint', box(0.045, 0.075, 0.066, 0.008, 2), at=(x, yp + 0.008, -0.06), color='#1a1c1f')
    n = max(2, round(w / 0.85))
    gels = ((1.9, 1.18, 0.55), (1.9, 0.30, 0.12), (1.9, 1.18, 0.55), (1.9, 0.95, 0.30))
    pts = []
    for i in range(n):
        x = (i - (n - 1) / 2) * (w - 0.55) / max(1, n - 1)
        yaw, tilt = (k.r(-22, 22), k.r(38, 52))
        k.add('paint', box(0.05, 0.075, 0.06, 0.008, 2), at=(x, yp - 0.012, -0.06), color='#1a1c1f')
        with k.frame(at=(x, yp - 0.160, -0.045), rot=(0, yaw, 0)):
            r = 0.082
            k.add('metal', sweep(rrect(0.030, 0.005, 0.001, 1), fillet([(-0.112, 0.0, 0), (-0.112, 0.135, 0), (0.112, 0.135, 0), (0.112, 0.0, 0)], 0.02, 3), up=(0, 0, 1)), color='#33383d')
            with k.frame(rot=(tilt, 0, 0)):
                k.add('paint', lathe([(0.030, -0.135), (0.055, -0.130), (0.066, -0.105), (0.066, -0.085), (0.072, -0.082), (0.066, -0.079), (0.066, -0.055), (0.072, -0.052), (0.066, -0.049), (0.066, -0.02), (r, 0.0), (r, 0.105), (r * 1.10, 0.108), (r * 1.10, 0.122), (r * 0.96, 0.122), (r * 0.94, 0.095)], 14, sharp=35).rot(x=90), color='#16181b', uv='box')
                k.add('paint', disc(0.032, 14, axis='z').flip(), at=(0, 0, -0.134), color='#101113', uv='box')
                k.add('glow', lathe([(r * 0.93, 0.094), (r * 0.6, 0.106), (0, 0.111)], 16, sharp=80).rot(x=90), color=gels[i % 4], cull=False, crevice=0)
                for a in (0, 90, 180, 270):  # barn doors
                    with k.frame(rot=(0, 0, a)):
                        k.add('paint', prism([(-0.062, 0), (0.062, 0), (0.080, 0.085), (-0.080, 0.085)], 0.0022).rot(x=62).move(0, r * 1.02, 0.121), color='#16181b', uv='box', cull=False)
            for q in (-1, 1):
                k.add('plastic', cyl(0.018, 0.02, seg=10, axis='x', bevel=0.003), at=(q * 0.122, 0, 0), color='#0d0e10')
        pts.append(x)
        hw.cable(k, [(x, yp - 0.10, -0.12), (x + 0.05, yp - 0.03, -0.15), (x + 0.16, yp + 0.012, -0.085)], 0.005, '#0c0d0e')
    k.add('rubber', join([torus(0.030, 0.004, 12, 5).rot(z=90).move(x, yp, -0.06) for x in np.arange(-w / 2 + 0.3, w / 2 - 0.2, 0.55)]), color='#0c0d0e')
    hw.cable(k, [(-w / 2 + 0.12, yp + 0.03, -0.075)] + [(x, yp + 0.03 - 0.018 * (i % 2), -0.085) for i, x in enumerate(np.linspace(-w / 2 + 0.4, w / 2 - 0.3, 9))], 0.006, '#0c0d0e')


def _swags(k: Kit) -> None:
    """The swagged valance of the kit with a back: here it hangs free, and the stage looks at it from behind."""
    front, plain, v = dressing.cloth, dressing.fringe, k.v

    def behind(n0) -> None:
        for q in list(k.parts[n0:]):
            k.parts.append(Part(q.slot, q.P - q.N * 0.0016, -q.N, q.U, q.C * 0.92, q.accent, q.T[:, ::-1], False, 0.0))

    def cloth(*a, **o) -> None:
        n0 = len(k.parts)
        front(*a, **{**o, 'back': False})
        behind(n0)

    def fringe(*a) -> None:
        n0 = len(k.parts)
        plain(*a)
        behind(n0 + 1)                                              # the braid is round, only the threads are flat
    dressing.cloth, dressing.fringe, k.v = cloth, fringe, 6
    try:
        dressing.curtain(k)
    finally:
        dressing.cloth, dressing.fringe, k.v = front, plain, v


def _cloud(k: Kit) -> None:
    """Scenery from the fly loft: a cloud cut from plywood in three layers with gilded edges; battens and a stencil on the back.
    Its light is painted on (slot glow, far below 1): layers this thin catch baked vertex light in patches."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.12
    H = h - 0.15
    n = max(5, round(w / 0.34))
    base = -h / 2 + 0.035

    def shape(q, lift, seed):
        """Scalloped outline: round puffs strung along a hill, a flat belly with a few shallow ones."""
        rng = np.random.default_rng(seed)
        W, m = w * q, max(4, round(n * (0.45 + 0.55 * q)))
        us = np.linspace(0, 1, m + 1)
        us[1:-1] += (rng.random(m - 1) - 0.5) * 0.32 / m
        hill = [0.055 + (H * 0.72 - lift - 0.055) * math.sin(math.pi * u) ** 0.75 * (0.90 + 0.10 * rng.random()) for u in us]
        P = [(-W / 2 + W * u, base + lift + y) for u, y in zip(us, hill)]

        def puff(A, B, sag, k_=8):
            """Arc from A to B that swells to the left of the way by `sag` of its length."""
            A, B = np.array(A), np.array(B)
            t = B - A
            L = np.linalg.norm(t)
            nrm = np.array([-t[1], t[0]]) / L
            f = sag * L
            R = (L * L / 4 + f * f) / (2 * f)
            c = (A + B) / 2 - nrm * (R - f)
            a0, a1 = math.atan2(*(A - c)[::-1]), math.atan2(*(B - c)[::-1])
            while a1 > a0:
                a1 -= TAU
            return [tuple(c + R * np.array([math.cos(x), math.sin(x)])) for x in np.linspace(a0, a1, k_ + 1)[:-1]]
        top = [p for A, B in zip(P, P[1:]) for p in puff(A, B, min(0.34, 0.085 / np.linalg.norm(np.subtract(B, A)) + 0.12))]
        mb = max(3, round(m * 0.6))
        Q = [(W / 2 - W * j / mb, P[0][1] - (0.0 if j in (0, mb) else 0.030)) for j in range(mb + 1)]
        belly = [p for A, B in zip(Q, Q[1:]) for p in puff(A, B, 0.035, 5)]
        return (top + belly)[::-1]

    def grow(pts, g):
        a = np.array(pts)
        t = np.roll(a, -1, 0) - np.roll(a, 1, 0)
        t /= np.maximum(np.linalg.norm(t, axis=1), 1e-6)[:, None]
        return [tuple(p) for p in a + np.stack([t[:, 1], -t[:, 0]], 1) * g]
    s0 = round(w * 100)
    for i, (q, lift, col, edge) in enumerate(((0.93, 0.0, (0.050, 0.088, 0.094), '#c9a766'), (0.74, 0.012, (0.130, 0.098, 0.078), '#e2c58c'), (0.52, 0.024, (0.235, 0.188, 0.134), '#f0d9a4'))):
        z = -d / 2 + 0.052 + i * 0.016
        out = shape(q, lift, s0 + i)
        k.add('glow', dense(prism(out, 0.012, 0.0), 0.07, 'y'), at=(0, 0, z), color=col, cull=False, crevice=0, vcol=lambda P, _n: 0.55 + 0.62 * np.clip((P[:, 1] - base) / H, 0, 1))
        k.add('brass', prism(out, 0.0024, 0.0, holes=[grow(out, -0.013)]).drop('nz'), at=(0, 0, z + 0.0074), color=edge, uv='box')
    text(k, 'THE CLOUD', 0.098, at=(0, base + 0.135, -d / 2 + 0.052 + 0.032 + 0.0068), color=(0.085, 0.007, 0.010), slot='glow', weight=0.2, track=0.24, fit=w * 0.40)
    # back: battens, stencil, and what it hangs from
    zb = -d / 2 + 0.046
    k.add('birch', box(w * 0.86, 0.045, 0.020, 0.002, 1), at=(0, base + 0.11, zb - 0.010), color='#caa27c', grain='x')
    with k.frame(at=(0, base + 0.225, zb - 0.0006), rot=(0, 180, 0)):
        text(k, 'PROPERTY OF I.T.  DO NOT MIGRATE', 0.055, color='#20262b', weight=0.19, fit=w * 0.42)
    for q in (-1, 1):
        x = q * w * 0.27
        k.add('birch', box(0.045, H * 0.55, 0.018, 0.002, 1), at=(x, base + 0.06 + H * 0.275, zb - 0.009), color='#caa27c', grain='y')
        k.add('rubber', cyl(0.0065, h / 2 - (base + H * 0.42), seg=7, caps='none'), at=(x, (h / 2 + base + H * 0.42) / 2, zb - 0.024), color='#b39a6e')
        k.add('rubber', torus(0.014, 0.006, 10, 6).rot(z=90), at=(x, base + H * 0.44, zb - 0.024), color='#b39a6e')
        k.add('paint', box(0.07, 0.012, 0.05, 0.003, 1), at=(x, h / 2 - 0.006, zb - 0.020), color='#1a1c1f')


# ═════════════════════════════ 1069 badge lane ═════════════════════════════

@landmark(1069, budget=34000)
def badge_lane(k: Kit) -> None:
    """Posts for the badge laser and padded rails back to the wall. Local z: the posts stand at the front (+Z)."""
    if k.w > 2.8:
        return _front_row(k)
    d = k.d
    k.gap = 0.08
    zp = d / 2 - 0.10
    with k.frame(at=(0, k.y0, 0)):
        for s in (-1, 1):
            x = s * 1.0
            k.add('gloss', box(0.20, 0.10, 0.20, 0.006, 2), at=(x, 0.05, zp), color=LAC_D)
            k.add('brass', box(0.17, 0.02, 0.17, 0.004, 2), at=(x, 0.11, zp), color=W)
            k.add('gloss', dense(box(0.118, 1.26, 0.118, 0.006, 2), 0.3, 'y'), at=(x, 0.75, zp), color=LAC)
            for zs in (1, -1):
                k.add('brass', frame_ring(0.078, 0.74, 0.008, 0.006, 0.004), at=(x, 0.54, zp + zs * 0.059), rot=(0, 0 if zs > 0 else 180, 0), color=W, uv='box')
            k.add('brass', box(0.155, 0.03, 0.155, 0.006, 2), at=(x, 1.385, zp), color=W)
            R = 0.056
            k.add('brass', lathe([(0.040, 0), (0.044, 0.004), (0.040, 0.012), (0.024, 0.018), (0.022, 0.026), (0.030, 0.032)] + [(R * math.cos(a), 0.080 + R * math.sin(a)) for a in np.linspace(-0.95, math.pi / 2, 11)[:-1]] + [(0, 0.080 + R)], 20, sharp=48), at=(x, 1.398, zp), color=W)
            # rail: brass tube over a velvet pad in five upright channels
            z0, z1 = -d / 2 + 0.004, zp - 0.06
            L = z1 - z0
            k.add('brass', cyl(0.028, L, seg=14, axis='z', caps='none'), at=(x, 0.975, (z0 + z1) / 2), color=W)
            k.add('gloss', box(0.056, 0.08, L, 0.004, 1), at=(x, 0.04, (z0 + z1) / 2), color=LAC_D)
            k.add('brass', box(0.058, 0.014, L, 0.003, 1), at=(x, 0.088, (z0 + z1) / 2), color=W)
            n = 5
            for q in (-1, 1):
                rows = []
                for y, e in ((0.098, 0.0), (0.112, 0.72), (0.15, 1.0), (0.40, 1.0), (0.65, 1.0), (0.895, 1.0), (0.932, 0.72), (0.946, 0.0)):
                    rows.append([(x + q * (0.006 + 0.024 * e * math.sqrt(max(0.0, 1 - (2 * (i / 6) - 1) ** 2))), y, z0 + L * (c + i / 6) / n) for c in range(n) for i in range(6 + (c == n - 1))])
                g = sheet(np.array(rows), sharp=62)
                g = g if g.face_normals()[0][:, 0].mean() * q > 0 else g.flip()
                k.add('velvet', g, color='#8a1826', cull=False, crevice=0, vcol=lambda P, N, x=x + 0.0, q=q: 0.42 + 0.58 * np.clip((np.abs(P[:, 0] - x) - 0.006) / 0.016, 0, 1))
                for yy in (0.102, 0.942):                        # welt at both ends of the channels
                    k.add('velvet', cyl(0.0055, L, seg=6, axis='z', caps='none'), at=(x + q * 0.012, yy, (z0 + z1) / 2), color='#5a1019', cull=False)


def _front_row(k: Kit) -> None:
    """Five tip-up seats of an old theatre: cast-iron standards, walnut shells and arm caps, buttoned velvet, brass numbers. The last
    one is tipped up and reserved."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.08
    vel = k.accent('#7d1420')
    n = max(2, round(w / 0.63))
    end = 0.05
    p = (w - 2 * end) / n
    iron, gold = '#1d2226', '#c9a766'
    zb = -d / 2
    lean = 11.0
    with k.frame(at=(0, k.y0, 0)):
        k.add('walnut', box(w - 0.02, 0.022, d - 0.10, 0.004, 1), at=(0, 0.011, -0.02), color='#7a5c4a', grain='x')      # the rail the row is bolted to
        # standards: scrolled casting, seen from the side
        side = round_poly([(-0.30, 0.0), (0.22, 0.0), (0.22, 0.045), (0.05, 0.10), (0.02, 0.24), (0.10, 0.40), (0.30, 0.50), (0.335, 0.60), (0.28, 0.632), (-0.20, 0.632), (-0.33, 0.90), (-0.40, 0.88), (-0.26, 0.56), (-0.13, 0.36), (-0.14, 0.12), (-0.30, 0.045)], [0.004, 0.006, 0.012, 0.05, 0.09, 0.10, 0.05, 0.03, 0.02, 0.04, 0.02, 0.02, 0.10, 0.10, 0.05, 0.012], 3)
        for i in range(n + 1):
            x = -w / 2 + end + i * p
            last = i in (0, n)
            sg = -1 if i == 0 else 1
            k.add('metal', prism([(z, y) for z, y in side], 0.030, 0.005, 1).rot(y=-90), at=(x, 0.022, 0), color=iron, uv='box')
            k.add('walnut', soft.pad(0.058, 0.026, 0.40, 0.012, puff=0.002, res=0.05), at=(x, 0.665, 0.085), color='#b08468', grain='z')
            for z in (-0.24, 0.15):
                with k.frame(at=(x, 0.040, z + 0.02), rot=(-90, 0, 0)):
                    hw.screw(k, 0.008, 'hex', '#8b8f92')
            if last:                                                                    # end plate: raised rim, letter of the row
                with k.frame(at=(x + sg * 0.016, 0, 0), rot=(0, sg * 90, 0)):
                    q = -sg
                    rim = round_poly([(-0.10, 0.14), (0.02, 0.14), (0.02, 0.30), (0.17, 0.46), (0.24, 0.58), (-0.17, 0.58), (-0.16, 0.42)], [0.02, 0.02, 0.05, 0.05, 0.04, 0.04, 0.05], 3)
                    k.add('brass', tube([(q * z, y, 0.001) for z, y in rim], 0.0055, 6, smooth=0, closed=True), color='#d8b878')
                    k.add('brass', lathe([(0.052, 0), (0.052, 0.005), (0.046, 0.009), (0, 0.009)], 24, sharp=40).rot(x=90), at=(q * 0.02, 0.49, 0.0), color=gold, uv='box')
                    text(k, 'A', 0.058, at=(q * 0.02, 0.49, 0.0095), color='#24170e', weight=0.22)
        for i in range(n):
            x = -w / 2 + end + (i + 0.5) * p
            sw = p - 0.052
            up = i == n - 1
            # back: bent walnut shell with a round top, buttoned pad in front of it
            bh = 0.60
            top = lambda u: 0.055 * (1 - (2 * u - 1) ** 2)
            with k.frame(at=(x, 0.335, zb + 0.275), rot=(-lean, 0, 0)):
                out = [(-sw / 2, 0), (sw / 2, 0)] + [(sw / 2 - sw * u, bh - 0.055 + top(u)) for u in np.linspace(0, 1, 11)]
                k.add('walnut', prism(out, 0.016, 0.004, 2), at=(0, 0, -0.045), color='#a87c62', grain='y')
                pad = soft.foam(sw - 0.045, 0.062, bh - 0.12, corner=0.055, crown=0.030, roll=0.08, wrinkle=0.0018, res=0.075, seed=i)
                pad = pad.rot(x=90)
                k.add('velvet', pad.geo, at=(0, 0.075 + (bh - 0.12) / 2, -0.006), color=vel.shade(1.0 if i % 2 else 0.93))
                k.add('velvet', pad.piping(0.0045, seg=4, step=0.05), at=(0, 0.075 + (bh - 0.12) / 2, -0.006), color=vel.shade(0.7))
                for bx, by in ((-0.11, 0.24), (0.11, 0.24), (0, 0.34), (-0.11, 0.44), (0.11, 0.44)):
                    k.add('velvet', soft.button(0.013).rot(x=90), at=(bx * sw / 0.55, by, 0.052), color=vel.shade(0.62))
                # number at the top of the shell, front and back
                for zs in (1, -1):
                    with k.frame(at=(0, bh - 0.032, -0.045 + zs * 0.0085), rot=(0, 0 if zs > 0 else 180, 0)):
                        k.add('brass', lathe([(0.021, 0), (0.021, 0.0016), (0.019, 0.003), (0, 0.003)], 18, sharp=40).rot(x=90), color=gold, uv='box')
                        text(k, str(9 + i), 0.018, at=(0, 0, 0.0034), color='#24170e', weight=0.2)
            # seat: pan and pad on a hinge between the standards
            sd = 0.47
            with k.frame(at=(x, 0.345, zb + 0.325), rot=(-(82.0) if up else 2.5, 0, 0)):
                k.add('walnut', box(sw - 0.012, 0.018, sd - 0.03, 0.006, 2), at=(0, 0.0, sd / 2 - 0.02), color='#a87c62', grain='x')
                pad = soft.foam(sw - 0.016, 0.082, sd, corner=0.05, crown=0.022, roll=0.06, wrinkle=0.002, res=0.075, seed=20 + i)
                k.add('velvet', pad.geo, at=(0, 0.045, sd / 2 - 0.02), color=vel.shade(0.96 if i % 2 else 1.0))
                k.add('velvet', pad.piping(0.0045, seg=4, step=0.05), at=(0, 0.045, sd / 2 - 0.02), color=vel.shade(0.7))
                for q in (-1, 1):
                    k.add('metal', cyl(0.020, 0.022, seg=14, axis='x', bevel=0.003), at=(q * (sw / 2 + 0.004), 0.0, 0.02), color='#8b8f92')
            if up:                                                                       # RESERVED, on the tipped seat's underside
                with k.frame(at=(x, 0.56, zb + 0.325 + 0.052), rot=(-(82.0 - 90), 0, -3)):
                    k.add('paper', box(0.24, 0.15, 0.0014), color='#f3ead6')
                    lines(k, [('RESERVED', 1.0), ('FOR THE THREAT', 0.72)], 0.026, (0, 0, 0.0009), '#7a1420', fit=0.21)
        # somebody left a programme
        x = -w / 2 + end + 1.5 * p
        with k.frame(at=(x + 0.05, 0.448, zb + 0.56), rot=(-87.5, 0, 17)):
            k.add('paper', box(0.15, 0.21, 0.004), color='#e8d6ae')
            lines(k, [('PROGRAMME', 1.15), ('', 0.5), ('ACT I  LASERS', 0.8), ('ACT II  FORMS', 0.8), ('ACT III  MORE LASERS', 0.8)], 0.0125, (0, 0.01, 0.0022), '#5d1a22', fit=0.128)


# ═════════════════════════════ server hall: frames, rib net, racks, votives ═════════════════════════════

HX = 2.0                               # x of the middle of the hall in the level; the models are drawn round it
ROWS = (-4.4, -1.8, 0.8)               # rack rows, their cable trays lie at 3.5 m
FRAME, RIB, CHORD = '#3b475c', '#73829a', '#2f3a4c'
LINE = (0.045, 0.135, 0.42)              # drawn light of the hall: blue, never white


def _pointed(xa, xb, rise, m=9):
    """Two arcs that meet in the middle, from (xa, 0) to (xb, 0)."""
    a = (xb - xa) / 2
    r = (a * a + rise * rise) / (2 * a)
    end = math.atan2(rise, r - a)
    right = [(xb - r + r * math.cos(t), r * math.sin(t)) for t in np.linspace(0, end, m)]
    left = [(xa + xb - x, y) for x, y in right]
    return left[:-1] + right[::-1]


def _wide(xa, xb, rise, m=14):
    """Flat pointed arch for the nave: steep at the walls, nearly level where big cabinets are thrown."""
    a = (xb - xa) / 2
    L = [(a * t, rise * (0.86 * (1 - (1 - t) ** 3) ** (1 / 3) + 0.14 * t)) for t in np.linspace(0, 1, m) ** 1.9]
    return [(xa + x, y) for x, y in L] + [(xb - x, y) for x, y in L[-2::-1]]


def _quatrefoil(k: Kit, x, y, r, warm=False) -> None:
    """Small stained window in a spandrel, the same on both sides."""
    for zs in (1, -1):
        with k.frame(at=(x, y, zs * 0.030), rot=(0, 0 if zs > 0 else 180, 0)):
            k.add('metal', lathe([(r, 0), (r, 0.016), (r * 0.94, 0.024), (r * 0.84, 0.024), (r * 0.80, 0.0)], 20, sharp=40).rot(x=90), color=RIB, uv='box')
            dark(k, r * 1.5, r * 1.5, (0, 0, 0.002), color='#05070c')
            for i in range(4):
                a = (i + 0.5) * TAU / 4
                k.add('glow', disc(r * 0.33, 10, axis='z'), at=(r * 0.40 * math.cos(a), r * 0.40 * math.sin(a), 0.006), color=(0.018, 0.075, 0.25) if i % 2 else (0.030, 0.115, 0.26), cull=False, crevice=0)
            k.add('glow', plane(r * 0.40, r * 0.40).rot(z=45), at=(0, 0, 0.008), color=(0.40, 0.14, 0.025) if warm else (0.10, 0.22, 0.36), cull=False, crevice=0)


def _hall_frame(k: Kit) -> None:
    """Transverse frame of the server hall. It carries the three cable trays between slender double shafts; pointed arches over
    trays and aisles, one flat pointed arch over the open floor. Local y = 0 is the foot of the shafts (3.34 m in the level)."""
    w, h, d = k.w, k.h, k.d
    k.hangs, k.gap = True, 0.12
    S, Y0 = 0.475, 0.88                                             # half distance of a pair of shafts, spring line
    top = h - 0.10
    xl, xr = -w / 2 + 0.047, w / 2 - 0.047
    xs = [r - HX + q * S for r in ROWS for q in (-1, 1)]
    e = 0.030
    arches = [(_pointed(xl + e, xs[0] - e, 1.24, 7), 1.24)]
    for i in range(3):
        arches.append((_pointed(xs[2 * i] + e, xs[2 * i + 1] - e, 0.92, 6), 0.92))
        if i < 2:
            arches.append((_pointed(xs[2 * i + 1] + e, xs[2 * i + 2] - e, 1.44, 9), 1.44))
    arches.append((_wide(xs[5] + e, xr - e, 1.50), 1.50))
    zt = 0.028
    with k.frame(at=(0, k.y0, 0)):
        for A, _ in arches:
            P = [(x, Y0 + y) for x, y in A]
            # web above the arch, both faces: columns of quads from the arch to the chord
            for zs in (1, -1):
                rows = [[(x, y + (top - y) * f, zs * zt) for x, y in P] for f in (0.0, 0.3, 0.65, 1.0)]
                g = sheet(np.array(rows), sharp=80)
                g = g if g.face_normals()[0][:, 2].mean() * zs > 0 else g.flip()
                k.add('paint', g, color=FRAME, uv='box', cull=False, crevice=0)
            path = [(x, y, 0) for x, y in P]
            k.add('metal', sweep(rrect(0.050, 0.120, 0.016, 1), path, up=(0, 0, 1), sharp=52), color=RIB, uv='box', cull=False)
            # a hair of light along the rib
            Q = np.array(P)
            t = np.gradient(Q, axis=0)
            nrm = np.stack([-t[:, 1], t[:, 0]], 1) / np.maximum(np.linalg.norm(t, axis=1), 1e-9)[:, None]
            for zs in (1, -1):
                o, i_ = Q + nrm * 0.032, Q + nrm * 0.052
                g = sheet(np.array([[(x, y, zs * (zt + 0.0025)) for x, y in o], [(x, y, zs * (zt + 0.0025)) for x, y in i_]]), sharp=80)
                g = g if g.face_normals()[0][:, 2].mean() * zs > 0 else g.flip()
                k.add('glow', g, color=LINE, cull=False, crevice=0)
        # piers between two arches: a strip of web, shaft, capital
        for x in [xl] + xs + [xr]:
            wall = x in (xl, xr)
            for zs in (1, -1):
                k.add('paint', dense(plane(2 * e + 0.004, top - Y0), 0.4, 'y'), at=(x, (top + Y0) / 2, zs * zt), rot=(0, 0 if zs > 0 else 180, 0), color=FRAME, uv='box', cull=False, crevice=0)
            foot = 0.36 if wall else 0.10
            k.add('metal', cyl(0.030, Y0 - 0.05 - foot, seg=10, caps='none'), at=(x, (Y0 - 0.05 + foot) / 2, 0), color=RIB)
            for z in (-0.042, 0.042):
                k.add('metal', cyl(0.013, Y0 - 0.05 - foot, seg=6, caps='none'), at=(x, (Y0 - 0.05 + foot) / 2, z), color='#8b99ae')
            k.add('metal', box(0.090, 0.030, 0.150, 0.006, 1), at=(x, Y0 - 0.030, 0), color='#9aa7ba')
            k.add('metal', box(0.074, 0.030, 0.126, 0.010, 1), at=(x, Y0 - 0.062, 0), color=RIB)
            if wall:                                                # corbel
                k.add('metal', lathe([(0.004, 0), (0.020, 0.030), (0.034, 0.095), (0.052, 0.120), (0.052, 0.140)], 12, sharp=45), at=(x, foot - 0.13, 0), color=RIB)
            else:                                                   # shoe that grips the tray
                k.add('metal', box(0.050, 0.20, 0.120, 0.006, 1), at=(x, 0.17, 0), color=CHORD)
        for r in ROWS:                                              # cross plates under the trays
            k.add('metal', box(2 * S + 0.05, 0.030, 0.090, 0.004, 1), at=(r - HX, 0.095, 0), color=CHORD)
        # chord under the ceiling
        k.add('paint', dense(box(w - 0.006, 0.10, 0.150, 0.006, 1), 0.5, 'x'), at=(0, h - 0.052, 0), color=CHORD)
        k.add('metal', dense(box(w - 0.006, 0.016, 0.180, 0.004, 1), 0.5, 'x'), at=(0, top - 0.002, 0), color=RIB)
        for i, r in enumerate(ROWS):
            _quatrefoil(k, r - HX, Y0 + 1.22, 0.165, warm=i == 1)
        _quatrefoil(k, xs[5] + 0.26, Y0 + 1.36, 0.125, warm=True)
        _quatrefoil(k, xr - 0.26, Y0 + 1.36, 0.125, warm=True)


def _rib_net(k: Kit) -> None:
    """Ribs on the ceiling between two frames: crosses over the aisles, a net of lozenges over the open floor, a boss where they meet."""
    w, h, d = k.w, k.h, k.d
    k.hangs, k.gap = True, 0.05
    yt = h / 2 - 0.034
    S = 0.475
    xs = [r - HX + q * S for r in ROWS for q in (-1, 1)]
    xl, xr = -w / 2 + 0.02, w / 2 - 0.02
    z0, z1 = -d / 2 + 0.03, d / 2 - 0.03

    def rib(a, b, big=True, light=False):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        n = max(1, round(L / 0.42))
        P = [(a[0] + (b[0] - a[0]) * i / n, yt, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]
        ww, hh = (0.070, 0.066) if big else (0.044, 0.046)
        y = h / 2 - hh / 2
        k.add('metal', sweep([(-ww / 2, hh / 2), (-ww / 2, -hh * 0.1), (-ww * 0.22, -hh / 2), (ww * 0.22, -hh / 2), (ww / 2, -hh * 0.1), (ww / 2, hh / 2)], [(p[0], y, p[2]) for p in P], up=(0, 1, 0), caps=False, sharp=30), color=RIB if big else '#5e6c83', uv='box', cull=False)
        if light:
            t = (b[0] - a[0]) / L, (b[1] - a[1]) / L
            m = 0.012
            yy = h / 2 - hh - 0.0012
            g = Geo([(a[0] - t[1] * m, yy, a[1] + t[0] * m), (b[0] - t[1] * m, yy, b[1] + t[0] * m), (b[0] + t[1] * m, yy, b[1] - t[0] * m), (a[0] + t[1] * m, yy, a[1] - t[0] * m)], [[0, 1, 2, 3]])
            k.add('glow', g if g.face_normals()[0][0, 1] < 0 else g.flip(), color=LINE, cull=False, crevice=0)

    def boss(x, z, r, gold=False):
        k.add('metal', lathe([(r, 0), (r, 0.030), (r * 0.80, 0.052), (r * 0.46, 0.058), (r * 0.34, 0.086), (0, 0.094)], 16, sharp=40).rot(x=180), at=(x, h / 2, z), color='#9aa7ba')
        k.add('glow', disc(r * 0.24, 8).flip(), at=(x, h / 2 - 0.0955, z), color=(0.75, 0.34, 0.09) if gold else (0.12, 0.34, 0.85), cull=False, crevice=0)
    # aisles
    for a, b in ((xl, xs[0]), (xs[1], xs[2]), (xs[3], xs[4])):
        c = ((a + b) / 2, 0.0)
        for p in ((a, z0), (a, z1), (b, z0), (b, z1)):
            rib(p, c, big=False)
        boss(*c, 0.075)
    # nave
    a, b = xs[5], xr
    m = (a + b) / 2
    p1, p2, p3 = (a + (b - a) * 0.25, 0.0), (m, 0.0), (a + (b - a) * 0.75, 0.0)
    for x, p in ((a, p1), (b, p3)):
        rib((x, z0), p, light=True)
        rib((x, z1), p, light=True)
    for p in (p1, p3):
        rib(p, (m, z0), light=True)
        rib(p, (m, z1), light=True)
        rib(p, p2, big=False)
    rib((m, z0), (m, z1), big=False)
    for p in (p1, p3):
        boss(*p, 0.105)
    boss(*p2, 0.135, gold=True)


SAINTS = (('ST. UPTIME', 'PATRON OF PAGERS'), ('ST. BACKUP', 'PATRON OF REGRET'), ('ST. LATENCY', 'PATRON OF WAITING'),
          ('ST. LEGACY', 'PATRON OF DO NOT TOUCH'), ('ST. PATCH', 'PATRON OF TUESDAYS'), ('ST. CACHE', 'PATRON OF FORGETTING'))
U_ = 0.04445


def _saint_rack(k: Kit) -> None:
    """Rack of the hall: machines in one half, in the other a steel door with a pointed window of lamps and the plate of its patron.
    Drawn for rows (no sides, no back), flat parts wherever nobody can tell: forty-five of them stand in the hall."""
    w, h, d = k.w, k.h, k.d
    v = (round(w * 100) - 102) + (3 if round(d * 100) > 45 else 0)
    k.gap = 0.03
    sd = 1 if v % 2 else -1                                          # side of the machines
    col, dk = '#58626f', '#343b45'
    zf = d / 2
    G, D = -sd * 0.0 + sd * 0.252, -sd * 0.256                        # middle of both halves
    tile = lambda slot, tw, th, x, y, z, c: k.add(slot, plane(tw, th), at=(x, y, z), color=c, uv='box', cull=False, crevice=0)
    led = lambda x, y, z, c, s=0.0042, b=None: k.add('glow', plane(s, s * 0.7), at=(x, y, z), color=c, cull=False, crevice=0, blink=b)
    green, blue, amber = (0.30, 3.2, 0.8), (0.40, 1.1, 4.2), (4.2, 1.8, 0.2)
    with k.frame(at=(0, k.y0, 0)):
        # frame
        k.add('paint', box(w - 0.010, 0.095, d - 0.03, 0.004, 1).drop('ny nz'), at=(0, 0.0475, -0.015), color='#1d2228')
        k.add('paint', box(w, 0.075, d, 0.005, 1).drop('nz'), at=(0, h - 0.0375, 0), color=col)
        for x, ww in ((-w / 2 + 0.018, 0.036), (w / 2 - 0.018, 0.036), (sd * 0.004, 0.036)):
            k.add('paint', dense(box(ww, h - 0.17, 0.060, 0.004, 1, only='y').drop('nz ny py'), 0.7, 'y'), at=(x, 0.095 + (h - 0.17) / 2, zf - 0.030), color=col, grain='y')
        dark(k, w - 0.03, h - 0.12, (0, h / 2, zf - 0.105), color='#07090c')
        tile('brass', 0.20, 0.030, G, h - 0.0375, zf + 0.0007, '#d8c090')
        text(k, 'RELIQUARY %s' % 'ABCDEF'[v], 0.013, at=(G, h - 0.0375, zf + 0.0013), color='#1c130a', seg=1)
        # machines, bottom to top
        zm = zf - 0.044
        y = 0.115
        W19 = 0.4600
        seq = ('4 2 1 1 s p 1 2 4 1 2 s p 1 4 2 1 1 b 2 1', '2 4 1 s p 2 1 1 4 b 2 1 s p 1 2 4 1 1 2 1', '1 2 4 2 s p 1 1 2 4 1 b s p 4 2 1 1 2 1 1',
               '4 1 1 2 s p 4 1 2 b 1 1 s p 2 4 1 1 2 2 1', '2 2 1 4 s p 1 2 1 4 1 s p b 1 4 2 1 1 2 1', '1 4 2 1 s p 2 1 4 b 1 2 s p 1 1 4 2 2 1 1')[v].split()
        pend = None
        for i, t in enumerate(seq * 2):
            n = {'4': 4, '2': 2, 'b': 2}.get(t, 1)
            left = int((h - 0.085 - y) / U_)
            if left < 1:
                break
            n = min(n, left)
            if n < 4 and t == '4':
                t = '2' if n >= 2 else '1'
                n = 2 if t == '2' else 1
            H = n * U_
            c = (('#2b3038', '#343a43', '#262b32')[(i + v) % 3])
            pale = t == 's'
            k.add('paint', box(W19, H - 0.0030, 0.020).drop('nz'), at=(G, y + H / 2, zm - 0.010), color='#66707c' if pale else c, crevice=0.6)
            yy = y + H / 2
            if t == '4':                                             # shelf of discs
                for a in range(4):
                    for b in range(3):
                        x_, y_ = G + (a - 1.5) * 0.107, y + (b + 0.5) * H / 3
                        tile('plastic', 0.101, H / 3 - 0.007, x_, y_, zm + 0.0010, '#1c2026' if (a + b) % 3 else '#20252c')
                        tile('perf', 0.056, H / 3 - 0.022, x_ - 0.010, y_, zm + 0.0018, '#59616c')
                        tile('metal', 0.010, H / 3 - 0.016, x_ + 0.040, y_, zm + 0.0020, '#a9b2bd' if (a * 3 + b + v) % 7 else '#c4683c')
                        led(x_ - 0.045, y_ + 0.012, zm + 0.0022, green if (a * 5 + b + i) % 9 else amber, b=(k.r(2, 9), k.r()))
            elif t in '12':
                tile('plastic', 0.200, H - 0.014, G + 0.115, yy, zm + 0.0008, '#050607')
                tile('perf', 0.204, H - 0.011, G + 0.115, yy, zm + 0.0016, '#4f5863')
                m = 4 if t == '1' else 3
                for a in range(m):
                    ww = 0.216 / m
                    tile('plastic', ww - 0.004, H - 0.012, G - 0.212 + ww * (a + 0.5), yy, zm + 0.0010, '#1b1f25')
                    tile('metal', 0.0032, H - 0.020, G - 0.212 + ww * (a + 1) - 0.008, yy, zm + 0.0018, '#98a2ae')
                    led(G - 0.212 + ww * a + 0.009, yy + (H / 2 - 0.014 if t == '2' else 0.004), zm + 0.0020, green if (a + i * 3) % 8 else amber, b=(k.r(1.5, 9), k.r()))
                led(G + 0.222, yy, zm + 0.0014, blue)
            elif t == 'b':
                tile('perf', 0.40, H - 0.030, G, yy, zm + 0.0012, '#3f4852')
            else:
                ports = []
                for a in range(12):
                    for b in ((0,) if t == 'p' else (0, 1)):
                        x_ = G - 0.205 + a * 0.0335 + (a // 6) * 0.010 + (0 if t == 's' else 0.004)
                        y_ = yy + ((b - 0.5) * 0.0185 if t == 's' else -0.005)
                        tile('plastic', 0.024, 0.0135 if t == 's' else 0.013, x_, y_, zm + 0.0008, '#07080a')
                        ports.append((x_, y_))
                if t == 'p':
                    for g_ in range(2):
                        tile('paper', 0.185, 0.0085, G - 0.112 + g_ * 0.211, yy + 0.0145, zm + 0.0010, '#a8a394')
                for a in range(6 if t == 's' else 0):
                    led(G - 0.200 + a * 0.067, y + H - 0.0045, zm + 0.0012, green, 0.0034, (k.r(4, 14), k.r()))
                if t == 's':
                    pend = [ports[j] for j in k.rng.choice(24, 5, replace=False)]
                elif pend:                                           # patch leads sag in front of the two plates
                    for j, A in enumerate(pend):
                        B = ports[int(k.rng.integers(12))]
                        cc = ('#2f6fd0', '#d8a930', '#3fa7a0', '#d2543b', '#c9ced4')[(j + v) % 5]
                        a_, b_ = np.array([A[0], A[1], zm]), np.array([B[0], B[1], zm])
                        mid = (a_ + b_) / 2 + (0, -k.r(0.02, 0.055), 0.036)
                        k.add('rubber', tube([a_, a_ * 0.72 + mid * 0.28 + (0, 0, 0.018), mid, b_ * 0.72 + mid * 0.28 + (0, 0, 0.018), b_], 0.0036, 4, smooth=2, caps=None), color=cc, crevice=0, cull=False)
                    pend = None
            y += H
        # the other half: door with a pointed window
        dw, y0, y1 = w / 2 - 0.052, 0.108, h - 0.088
        zd = zf - 0.012
        k.add('paint', dense(box(dw, y1 - y0, 0.018, 0.004, 1).drop('nz'), 0.5, 'y'), at=(D, (y0 + y1) / 2, zd - 0.009), color=dk, grain='y')
        aw, ya, yt = 0.30, 0.64, y1 - 0.10
        A = [(x + D, y_) for x, y_ in _ogive(aw, ya, yt - aw * 0.95, yt, 11)]
        pane_ = lambda q: Geo([(x, y_, 0) for x, y_ in q], [list(range(len(q)))])
        g = pane_(A)
        g = g if g.face_normals()[0][0, 2] > 0 else g.flip()
        k.add('plastic', g, at=(0, 0, zd + 0.0010), color='#04060a', uv='box', cull=False, crevice=0)
        # lamps behind the mesh: a small picture for every saint
        pal = (blue, (0.35, 1.9, 3.2), amber, green)
        for r in range(13):
            yy = ya + 0.055 + r * (yt - 0.16 - ya) / 12
            for c_ in range(5):
                x_ = D + (c_ - 2) * 0.050
                if r > 9 and abs(c_ - 2) > 12 - r:
                    continue
                ac = abs(c_ - 2)
                on = ((r + ac) % 3 != 1, ac <= r % 4, (r + ac) % 2 == 0, (r // 2 + ac) % 3 != 0, ac >= abs(6 - r) % 3, (r * r + ac) % 4 < 2)[v]
                if not on:
                    continue
                q = pal[(r // 3 + v) % 4 if (r + ac * 2) % 5 == 0 else (0 if (r + v) % 3 else 1)]
                k.add('glow', plane(0.031, 0.031).rot(z=45), at=(x_, yy, zd + 0.0036), color=tuple(np.array(q) * 0.075), cull=False, crevice=0, blink=(k.r(0.4, 2.5), k.r()) if (r + c_) % 4 == 0 else None)
        k.add('perf', g, at=(0, 0, zd + 0.0026), color='#5d6877', uv='box', cull=False, crevice=0)
        k.add('metal', sweep([(-0.009, 0), (0.009, 0), (0.006, 0.010), (-0.006, 0.010)], [(x, y_, zd) for x, y_ in A], closed=True, up=(0, 0, 1), sharp=30), color='#8f9bab', uv='box', cull=False)
        tile('brass', 0.235, 0.115, D, 0.475, zd + 0.0012, '#dcc79a')
        k.add('brass', frame_ring(0.243, 0.123, 0.0, 0.006, 0.004), at=(D, 0.475, zd), color='#c9b283', uv='box')
        text(k, SAINTS[v][0], 0.030, at=(D, 0.490, zd + 0.0018), color='#20150c', seg=1, weight=0.2, fit=0.205)
        text(k, SAINTS[v][1], 0.0125, at=(D, 0.450, zd + 0.0018), color='#20150c', seg=1, fit=0.205)
        tile('louver', dw - 0.10, 0.20, D, 0.255, zd + 0.0012, '#59626e')
        k.add('chrome', box(0.018, 0.17, 0.018, 0.004, 1).drop('nz'), at=(D + sd * (dw / 2 - 0.030), 1.12, zd + 0.010), color='#b4bcc6')


def _votive(k: Kit) -> None:
    """Shelf of a side altar for dead hard drives: two boards of discs and plates, candles with small flames. Stands in a wall niche."""
    w, h, d = k.w, k.h, k.d
    v = round(w * 100) - 54
    k.gap = 0.05
    zb = -d / 2
    ys = (0.0, h * 0.52)

    def drive(x, y, tilt=0.0, face=0):
        with k.frame(at=(x, y, zb + 0.026), rot=(-9, tilt, 0)):
            k.add('metal', box(0.101, 0.146, 0.024, 0.003, 1), at=(0, 0.074, 0), color='#c4ccd6')
            if face == 0:                                            # opened: the platter shows
                k.add('plastic', prism(rrect(0.090, 0.132, 0.012, 2), 0.001).drop('nz'), at=(0, 0.074, 0.0125), color='#12151a', uv='box')
                k.add('chrome', lathe([(0.041, 0), (0.041, 0.002), (0.012, 0.002), (0.012, 0.005), (0, 0.005)], 24, sharp=30).rot(x=90), at=(0, 0.086, 0.0135), color='#e9eef4', uv='box')
                k.add('metal', bar((0.034, 0.018, 0.0175), (0.006, 0.066, 0.0175), 0.010, 0.002, 0), color='#aeb7c2')
            else:
                k.add('paper', plane(0.082, 0.090), at=(0, 0.082, 0.0128), color='#e9e2cd', cull=False, crevice=0)
                lines(k, [('R.I.P.', 1.5), (('2009 - 2016', 0.9), ('FINAL.V7', 0.9), ('NO BACKUP', 0.9))[(face - 1) % 3]], 0.012, (0, 0.082, 0.0134), '#23170d', fit=0.070)

    def candle(x, y, z, H, r=0.013):
        k.add('paint', lathe([(r * 1.7, 0), (r * 1.7, 0.004), (r * 1.1, 0.006), (r, 0.008), (r * 0.98, H - 0.003), (r * 0.7, H), (0, H - 0.004)], 10, sharp=40), at=(x, y, z), color='#efe3c6')
        k.add('glow', lathe([(0.0008, 0), (0.0052, 0.008), (0.0045, 0.015), (0, 0.032)], 7, sharp=80), at=(x, y + H + 0.002, z), color=(3.4, 1.5, 0.35), cull=False, crevice=0, blink=(k.r(0.6, 1.4), k.r()))
    with k.frame(at=(0, k.y0, 0)):
        k.add('metal', box(w, 0.004, d, 0.001, 1), at=(0, 0.002, 0), color='#3a424c')
        drive(-0.15, ys[0] + 0.004, 8, v)
        drive(0.12, ys[0] + 0.004, -6, 0)
        candle(-0.24, ys[0] + 0.004, 0.012, 0.115)
        candle(-0.03, ys[0] + 0.004, 0.022, 0.070, 0.016)
        candle(0.235, ys[0] + 0.004, 0.006, 0.150)
        k.add('metal', box(w, 0.018, d - 0.01, 0.003, 1), at=(0, ys[1] - 0.009, -0.004), color='#8b97a6')
        drive(0.0, ys[1], 0, 0 if v % 2 else 2)
        candle(-0.12, ys[1], 0.012, 0.125)
        candle(-0.19, ys[1], 0.020, 0.062, 0.016)
        candle(0.125, ys[1], 0.016, 0.092)
        candle(0.20, ys[1], 0.004, 0.170)
        k.add('brass', prism(rrect(0.20, 0.034, 0.003, 1), 0.002).drop('nz'), at=(0, ys[1] - 0.030, d / 2 - 0.008), color=W, uv='box')
        text(k, ('SPINNING IN PEACE', 'IN LOVING MEMORY', 'CLICK. CLICK. AMEN.')[v % 3], 0.0125, at=(0, ys[1] - 0.030, d / 2 - 0.0066), color='#20150c', seg=1, fit=0.18)


# ═════════════════════════════ lobby: surveillance, fly loft ═════════════════════════════

def _cctv(k: Kit) -> None:
    """Monitor of the guard: steel case, grey-green picture of flat shapes. 0.60 m wide: the gate and you in it; 0.61 m: laser and bag."""
    w, h, d = k.w, k.h, k.d
    two = round(w * 100) > 60
    k.gap = 0.04
    zf = d / 2
    with k.frame(at=(0, k.y0, 0)):
        for x in (-1, 1):
            k.add('rubber', box(0.05, 0.018, d * 0.72), at=(x * w * 0.36, 0.009, 0), color='#15181b')
        k.add('paint', box(w, h - 0.018, d - 0.03, 0.012, 2), at=(0, h / 2 + 0.009, -0.015), color='#3d4347')
        k.add('paint', prism(rrect(w - 0.004, h - 0.022, 0.014, 3), 0.032, 0.006, 2, holes=[rrect(0.462, 0.342, 0.03, 4)]), at=(0, h / 2 + 0.009, zf - 0.017), color='#2a2f33', uv='box')
        cy = h / 2 + 0.012
        zs = zf - 0.022
        P = lambda pts, c, z: k.add('glow', (lambda g: g if g.face_normals()[0][0, 2] > 0 else g.flip())(Geo([(x, y + cy, 0) for x, y in pts], [list(range(len(pts)))])), at=(0, 0, zs + z), color=tuple(np.array(c) * 1.15), cull=False, crevice=0)
        R = lambda x0, y0, x1, y1, c, z: P([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], c, z)
        g0, g1, g2, g3, g4 = (0.016, 0.026, 0.021), (0.034, 0.052, 0.043), (0.070, 0.098, 0.082), (0.135, 0.180, 0.150), (0.30, 0.38, 0.32)
        R(-0.24, -0.18, 0.24, 0.18, g1, 0)
        if not two:                                                  # the gate from above, somebody in it
            P([(-0.24, -0.18), (0.24, -0.18), (0.24, 0.005), (-0.24, 0.005)], g2, 0.0004)
            P([(-0.075, -0.18), (0.075, -0.18), (0.030, 0.005), (-0.030, 0.005)], g1, 0.0008)
            for s in (-1, 1):
                R(s * 0.105 - 0.025, -0.085, s * 0.105 + 0.025, 0.080, g0, 0.0012)
                R(s * 0.105 - 0.008, -0.070, s * 0.105 + 0.008, 0.070, g3, 0.0016)
                R(min(s * 0.13, s * 0.24), -0.055, max(s * 0.13, s * 0.24), -0.050, g3, 0.0012)
            R(-0.145, 0.080, 0.145, 0.135, g0, 0.0012)
            R(-0.130, 0.090, 0.130, 0.126, g3, 0.0016)
            text(k, 'SECURITY THEATER', 0.017, at=(0, cy + 0.108, zs + 0.0019), color=g0, slot='glow', seg=1, fit=0.23)
            fig = [(-0.012, -0.108), (-0.003, -0.108), (0.0, -0.062), (0.003, -0.108), (0.013, -0.108), (0.013, -0.050), (0.019, -0.052), (0.021, -0.008), (0.010, 0.004), (-0.010, 0.004), (-0.021, -0.008), (-0.019, -0.052), (-0.012, -0.050)]
            P(fig, g4, 0.0020)
            P([(0.0125 * math.cos(t), 0.018 + 0.0145 * math.sin(t)) for t in np.linspace(0, TAU, 13)[:-1]], g4, 0.0020)
            P([(-0.012, -0.108), (0.013, -0.108), (0.075, -0.135), (0.050, -0.138)], g1, 0.0012)
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):        # a tracking frame round the visitor
                x, y = a * 0.034, -0.040 + b * 0.080
                R(min(x, x - a * 0.014), y - 0.0012, max(x, x - a * 0.014), y + 0.0012, g4, 0.0024)
                R(x - 0.0012, min(y, y - b * 0.014), x + 0.0012, max(y, y - b * 0.014), g4, 0.0024)
            text(k, 'SUSPECT: YES', 0.0125, at=(0.112, cy - 0.118, zs + 0.0024), color=g4, slot='glow', seg=1)
        else:                                                        # the luggage in its laser
            P([(-0.24, -0.18), (0.24, -0.18), (0.24, -0.075), (-0.24, -0.075)], g2, 0.0004)
            R(-0.215, -0.120, 0.215, -0.045, g0, 0.0008)
            R(-0.215, -0.050, 0.215, -0.042, g3, 0.0012)
            for x in (-0.205, 0.205):
                R(x - 0.010, -0.045, x + 0.010, 0.050, g0, 0.0012)
            R(0.055, -0.045, 0.165, 0.110, g0, 0.0016)
            P([(0.110 + 0.030 * math.cos(t), 0.030 + 0.030 * math.sin(t)) for t in np.linspace(0, TAU, 15)[:-1]], g3, 0.0020)
            P([(-0.130, -0.042), (-0.030, -0.042), (-0.030, 0.045), (-0.130, 0.045)], g3, 0.0016)
            P([(-0.130, 0.045), (-0.030, 0.045), (-0.012, 0.060), (-0.112, 0.060)], g4, 0.0016)
            P([(-0.030, -0.042), (-0.012, -0.030), (-0.012, 0.060), (-0.030, 0.045)], g2, 0.0016)
            R(-0.112, -0.012, -0.048, 0.018, g0, 0.0020)
            for a, b, z in ((-0.200, -0.130, 0.0024), (-0.012, 0.055, 0.0012)):
                R(a, 0.004, b, 0.010, (0.95, 0.06, 0.035) if z > 0.002 else (0.12, 0.05, 0.04), z)
            text(k, 'BAG: ALONE', 0.0135, at=(-0.080, cy + 0.082, zs + 0.0024), color=g4, slot='glow', seg=1)
        for i in range(15):                                          # scan lines
            y = -0.168 + i * 0.024
            R(-0.24, y - 0.0016, 0.24, y + 0.0016, g0, 0.0029)
        text(k, 'CAM 2' if two else 'CAM 1', 0.015, at=(-0.180, cy + 0.150, zs + 0.0034), color=g4, slot='glow', seg=1)
        text(k, '18:42:07', 0.015, at=(0.155, cy + 0.150, zs + 0.0034), color=g4, slot='glow', seg=1)
        k.add('glow', disc(0.0058, 10, axis='z'), at=(-0.216, cy - 0.151, zs + 0.0034), color=(1.6, 0.10, 0.06), cull=False, crevice=0, blink=(0.8, 0.0))
        text(k, 'REC', 0.013, at=(-0.190, cy - 0.151, zs + 0.0034), color=g4, slot='glow', seg=1)
        k.add('clear', plane(0.46, 0.34), at=(0, cy, zf - 0.012), color=(0.03, 0.035, 0.035), cull=False, crevice=0)
        for i in range(3):
            k.add('plastic', cyl(0.007, 0.008, seg=10, axis='z', bevel=0.002, bseg=1), at=(w / 2 - 0.036 - i * 0.026, 0.034, zf + 0.001), color='#111417')
        k.add('glow', plane(0.007, 0.004), at=(-w / 2 + 0.04, 0.034, zf - 0.0004), color=(0.2, 2.2, 0.5), cull=False, crevice=0)
        k.decal('', 0.17, 0.024, at=(-0.10, 0.034, zf - 0.0008), label='caption')


def _pin_rail(k: Kit) -> None:
    """Pin rail of the fly loft, high on the wall: two rails with belaying pins, ropes made fast and going up, coils, three sandbags."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.06
    k.hangs = True
    zb = -d / 2
    rope, wood = '#c2a673', '#a87c62'
    with k.frame(at=(0, k.y0, 0)):
        for y in (0.30, 0.62):
            k.add('walnut', dense(box(w, 0.075, 0.034, 0.006, 2), 0.4, 'x'), at=(0, y, zb + 0.048), color=wood, grain='x')
            for x in (-w * 0.42, 0, w * 0.42):
                k.add('paint', box(0.05, 0.12, 0.032, 0.003, 1), at=(x, y, zb + 0.016), color='#1c1f22')
        n = 7
        for i in range(n):
            x = (i - (n - 1) / 2) * (w - 0.16) / (n - 1)
            y = 0.30 if i % 2 else 0.62
            zr = zb + 0.078
            k.add('brass', lathe([(0.007, 0), (0.009, 0.03), (0.008, 0.10), (0.016, 0.115), (0.013, 0.155), (0.011, 0.20), (0, 0.206)], 10, sharp=50), at=(x, y - 0.10, zr + 0.004), color='#d8c090')
            # figure of eight round the pin, then up to the grid
            for q in range(3):
                k.add('rubber', torus(0.020, 0.0062, 12, 5).scale(1, 1, 1.0).rot(x=8 * q, z=(-16, 14, -8)[q]), at=(x, y + 0.004 + q * 0.012 - 0.050, zr + 0.004), color=rope, cull=False)
            k.add('rubber', tube([(x + 0.018, y - 0.03, zr), (x + 0.004, y + 0.12, zr - 0.012), (x, h * 0.75, zb + 0.05), (x, h - 0.004, zb + 0.05)], 0.0068, 6, smooth=3, caps=None), color=rope, cull=False)
        for x, y, s in ((-w * 0.30, 0.92, 'SCOPE'), (0.02, 1.10, 'RISK'), (w * 0.335, 0.86, 'BLAME')):  # counterweights
            k.add('fabric', lathe([(0.030, 0.0), (0.049, 0.010), (0.055, 0.050), (0.053, 0.110), (0.044, 0.160), (0.018, 0.182), (0.014, 0.192), (0.020, 0.205), (0.010, 0.214), (0, 0.214)], 14, sharp=70), at=(x, y - 0.10, zb + 0.062), color='#b7a27c')
            k.add('rubber', torus(0.0165, 0.0042, 10, 5), at=(x, y + 0.090, zb + 0.062), color=rope, cull=False)
            k.add('rubber', cyl(0.0058, h - y - 0.105, seg=6, caps='none'), at=(x, (h + y + 0.105) / 2, zb + 0.062), color=rope, cull=False)
            g = lettering(s, 0.021, 0.2, 0.2, split=0.3)
            r = 0.0562
            k.add('paint', g.deform(lambda p: np.stack([r * np.sin(p[:, 0] / r), p[:, 1], r * np.cos(p[:, 0] / r)], 1)), at=(x, y - 0.030, zb + 0.062), color='#3a1a16', uv='box', cull=False, crevice=0)
