"""Landmarks of SC-109 "Stakeholder Alignment", the boardroom on the ninth floor.

    1090 chandelier      two rings of light with acrylic blades, a compass under the ceiling (3.9 × 1.12 × 3.9); its four hands
                         carry the arms of the stakeholders: coin (west), star (north), paragraph (east), question mark (south)
    1091 safe portal     steel frame around the wall safe and its door, raised above it like a blade (3.4 × 3.7 × 0.12)
    1092 teller window   closed: walnut shutter between brass bars, pigeonholes full of requests behind them; 1093 the open one with
                         its ledgers. Both have a back office in a recess of 15 cm (3.1 × 3.34 × 0.24, front 9 cm before the wall)
    1094 sunburst        folded rays of brass and red lacquer around the mouth of a stage, whole wall (14 × 3.7 × 0.04)
                         narrower than 4 m: the case around the lift, reeded walnut and brass (1.91 × 3.39 × 1.78)
    1095 sunburst window radial bars around a golden disc (4 × 2.3 × 0.06)
                         higher than 2.6 m: the same rays as bars of a glass side wall (2.7 × 2.8 × 0.04)
                         narrower than 1.5 m: the gong of the sales team on its stand (0.8 × 1.5 × 0.42)
    1096 law books       glazed oak bookcase for a recess (any width × height × 0.19)
    1097 ceiling wheel   sixteen ribs, two rings, for a round coffer (9.8 × 0.24 × 9.8)
                         wider than 11 m: the ribs go on outside the coffer to the walls, sunray veneer between them (14 × 0.05 × 12)
    1098 meeting meter   split-flap board: what this meeting has cost so far (2.6 × 1.3 × 0.03)
                         wider than 4 m: the great table, sunray veneer, a pad for every stakeholder (6 × 0.75 × 1.8)
                         narrower than 0.6 m: the microphone that is always on (0.12 × 0.39 × 0.3)
    1099 legal bench     oak, a leather top, three drawers to initial (2.4 × 1 × 2.2) · colour = leather. Hollow: the panels between
                         the frames are a solid of the level, 1 cm in front of their back
                         up to 20 cm deep: the broken pediment that belongs to it, for above head height (2.6 × 0.6 × 0.1)
                         narrower than 1.7 m: the oak panel over a door (1.56 × 0.9 × 0.06)

Front = +Z. Everything on walls keeps to 3 cm below 2.4 m; thicker parts sit above. Words that must be read from two metres
are signs of the level: small modelled letters lose their short strokes in the levels of detail.
"""
from __future__ import annotations

import math

import numpy as np

from kit import *
from landmarks import landmark

from kinds._lettering import lettering, text, width

W = '#ffffff'
OLD_GOLD = '#bdb8ae'       # multiplies the brass slot: a stop deeper than white, which is for letters and coins only
POLISH = '#c0a068'         # chrome slot: brass that is wiped every morning
BRONZE = '#9c8f82'        # multiplies the brass slot: aged brass
DARK = '#6d625a'          # darker still: oil-rubbed bronze
CORAL = '#b8492f'
OXBLOOD = '#5e2019'
GREEN = '#1f4a39'
STEEL = '#8d979f'
GUN = '#4c555d'
INK = '#15171a'
CREAM = '#efe4cb'
LIT = np.array([1.0, 0.74, 0.44])


# ═════════════════════════════ shared ═════════════════════════════

def ring(R0, R1, y0, y1, seg=96, bev=0.004) -> Geo:
    """Flat ring around Y between two radii and two heights; `bev` = 0: four plain sides."""
    if bev <= 0:
        return lathe([(R0, y0), (R1, y0), (R1, y1), (R0, y1), (R0, y0)], seg, sharp=40)._like(uv=None)
    b = min(bev, (R1 - R0) * 0.4, (y1 - y0) * 0.4)
    p = [(R0, y0 + b), (R0 + b, y0), (R1 - b, y0), (R1, y0 + b), (R1, y1 - b), (R1 - b, y1), (R0 + b, y1), (R0, y1 - b), (R0, y0 + b)]
    return lathe(p, seg, sharp=40)._like(uv=None)


def glow(k: Kit, g: Geo, L, **kw) -> None:
    k.add('glow', g, color=tuple(LIT * L), cull=False, crevice=0, **kw)


def frame(w, h, t, d, bev=0.003, r=0.002) -> Geo:
    """Flat rectangular frame, outline w × h, `t` wide, standing `d` out of z = 0."""
    return prism(rrect(w, h, r, 2), d, bev, 1, holes=[rrect(w - 2 * t, h - 2 * t, r, 2)]).move(z=d / 2)


def board(w, h, d, bev=0.002) -> Geo:
    """Flat board, back on z = 0."""
    return box(w, h, d, bev, 1).drop('nz').move(z=d / 2)


def half_rod(a, b, r, seg=8) -> Geo:
    """Half-round bar on z = 0 between two points of the XY plane."""
    pr = [(r * math.cos(t), r * math.sin(t)) for t in np.linspace(0, math.pi, seg // 2 + 2)]
    return sweep(pr, [(a[0], a[1], 0), (b[0], b[1], 0)], up=(0, 0, 1), sharp=60)


def disc_z(r, z=0.0, seg=28) -> Geo:
    return disc(r, seg, 'z').move(z=z)


def star(R, r, n=5, a0=90.0) -> list:
    return [((R if i % 2 == 0 else r) * math.cos((a0 + i * 180 / n) * DEG), (R if i % 2 == 0 else r) * math.sin((a0 + i * 180 / n) * DEG)) for i in range(2 * n)]


def paragraph(k: Kit, h, at=(0, 0, 0), color=W, slot='brass', rot=(0, 0, 0)) -> None:
    """The section sign as two hooked strokes."""
    r, t = h * 0.155, h * 0.075
    up = [(r * math.cos(a * DEG), h * 0.335 + r * math.sin(a * DEG), 0) for a in range(35, 181, 18)]
    mid = catmull([(-r, h * 0.335, 0), (-r * 0.72, h * 0.225, 0), (0, h * 0.13, 0), (r * 0.86, h * 0.02, 0), (r * 1.08, -h * 0.085, 0), (r * 0.62, -h * 0.175, 0), (r * 0.12, -h * 0.2, 0)], 5)
    one = up + [tuple(p) for p in mid[1:]]
    two = [(-x, -y, 0) for x, y, _ in one]
    with k.frame(at=at, rot=rot):
        for s in (one, two):
            k.add(slot, tube(s, t / 2, 6, smooth=0, caps='round'), color=color)


# ═════════════════════════════ 1090 chandelier ═════════════════════════════

@landmark(1090, budget=25000, hangs=True)
def chandelier(k: Kit) -> None:
    T, R, R2 = k.h / 2, 1.70, 1.02
    k.gap = 0.17
    yb = -k.h / 2 + 0.36          # underside of the big ring
    # rose under the ceiling
    k.add('brass', lathe([(0, T - 0.10), (0.05, T - 0.10), (0.07, T - 0.075), (0.24, T - 0.055), (0.27, T - 0.04), (0.33, T - 0.032), (0.36, T - 0.015), (0.36, T)], 48, sharp=30), color=BRONZE)
    # stem with knops, hub, finial
    hub = yb + 0.14
    k.add('brass', lathe([(0.017, hub), (0.017, hub + 0.20), (0.032, hub + 0.22), (0.032, hub + 0.245), (0.017, hub + 0.265), (0.017, T - 0.18), (0.034, T - 0.16), (0.034, T - 0.13), (0.02, T - 0.115), (0.02, T - 0.09)], 18, sharp=30), color=W)
    k.add('brass', lathe([(0, hub - 0.23), (0.012, hub - 0.222), (0.018, hub - 0.20), (0.010, hub - 0.18), (0.028, hub - 0.15), (0.075, hub - 0.115), (0.115, hub - 0.06), (0.125, hub), (0.115, hub + 0.05), (0.07, hub + 0.085), (0.03, hub + 0.10), (0.017, hub + 0.105)], 32, sharp=30), color=W)
    k.add('brass', torus(0.128, 0.009, 36, 6), at=(0, hub, 0), color=BRONZE)

    def halo(R, y, hh, n, L0, L1, bw, bright):
        """Channel of bronze, opal band inside and out, blades under it."""
        k.add('brass', ring(R - 0.030, R + 0.030, y + hh, y + hh + 0.022, 66), color=W)
        k.add('brass', ring(R - 0.024, R + 0.024, y + hh + 0.022, y + hh + 0.034, 66, 0), color=BRONZE)
        k.add('brass', ring(R - 0.027, R + 0.027, y - 0.014, y, 66), color=W)
        for s in (-1, 1):
            q = R + s * 0.018
            g = lathe([(q, y), (q, y + hh)] if s > 0 else [(q, y + hh), (q, y)], 66, sharp=80)
            glow(k, g, bright)
        k.add('brass', ring(R - 0.004, R + 0.004, y - 0.030, y - 0.014, 66, 0), color=BRONZE)
        # blades of cut glass: light enters at the top edge, runs down and leaves at the end. Six sides, each with a
        # brightness of its own, so that they glitter instead of looking like paper; every fourth one is brass
        clip = box(0.014, 0.024, 0.016).drop('py')
        blades, metal, clips = [], [], []
        for i in range(n):
            a = (i + 0.5) / n * TAU
            c = 0.5 + 0.5 * math.cos(4 * a)                # longest towards the four stakeholders
            L = (L0 + (L1 - L0) * c ** 1.5) * (0.74 if i % 2 else 1.0)
            m = lambda g: g.move(z=R).rot(y=a / DEG)
            if i % 4 == 2:
                metal.append(m(cyl(0.0055, L * 0.86, seg=6, bevel=0).drop('py').move(y=y - 0.034 - L * 0.43)))
                continue
            clips.append(m(clip.move(y=y - 0.034)))
            h_ = bw / 2
            sec = ((-h_, 0.0), (-h_ * 0.42, -0.0075), (h_ * 0.42, -0.0075), (h_, 0.0), (h_ * 0.42, 0.0075), (-h_ * 0.42, 0.0075))
            rows = [[(x, -L * z - (0.016 * (x / h_ + 1) / 2 if z == 1.0 else 0), t) for x, t in sec] for z in (0.0, 0.42, 1.0)]
            blades.append(m(loft(rows[::-1], sharp=5).move(y=y - 0.034)))
        top, Lm = y - 0.034, L1

        def fall(P, N):
            t = np.clip((top - P[:, 1]) / Lm, 0, 1)
            r = np.maximum(1e-6, np.hypot(P[:, 0], P[:, 2]))
            side = (P[:, 2] * N[:, 0] - P[:, 0] * N[:, 2]) / r        # which facet: left, front, right
            out = (P[:, 0] * N[:, 0] + P[:, 2] * N[:, 2]) / r
            facet = np.select([side > 0.25, side < -0.25], [1.55, 0.42], 0.80) * np.where(out < 0, 0.8, 1.0)
            end = np.abs(N[:, 1]) > 0.5
            k_ = np.where(end, 5.0, (0.20 + 1.35 * np.exp(-1.8 * t)) * facet)
            # amber at the lamp, neutral glass further down
            q = np.where(end, 0.25, t)[:, None]
            return k_[:, None] * (np.array([1.0, 0.66, 0.36]) * (1 - q) + np.array([0.96, 0.86, 0.74]) * q)
        k.add('glow', join(blades), color=(0.78, 0.78, 0.78), vcol=fall, cull=False, crevice=0)
        k.add('brass', join(metal), color=W, uv='box')
        k.add('brass', join(clips), color=BRONZE)

    halo(R, yb, 0.062, 168, 0.19, 0.305, 0.038, 2.6)
    halo(R2, yb + 0.26, 0.05, 100, 0.14, 0.22, 0.038, 2.6)

    # four hands with the arms of the stakeholders; each a tapered blade over both rings
    for i in range(4):
        with k.frame(rot=(0, 90 * i, 0)):             # local +z: south, east, north, west
            zr = [(-0.013, 0.12), (0.013, 0.12)]
            y = yb + 0.112
            k.add('brass', loft([[(-0.020, y, 0.10), (0.020, y, 0.10), (0.020, y + 0.030, 0.10), (-0.020, y + 0.030, 0.10)],
                                 [(-0.011, y, R + 0.05), (0.011, y, R + 0.05), (0.011, y + 0.020, R + 0.05), (-0.011, y + 0.020, R + 0.05)]], sharp=30), color=W)
            k.add('brass', rod((0, y + 0.02, R2), (0, yb + 0.26, R2), 0.007, 8), color=W)
            # medallion before the ring
            with k.frame(at=(0, yb + 0.03, R + 0.075)):
                k.add('brass', prism(ellipse(0.27, 0.27, 40), 0.018, 0.004, 1), color=W)
                k.add('brass', rod((0, 0.05, -0.05), (0, 0.05, 0), 0.010, 8), color=W)
                col = (('#24303f', '#6d241b', '#c14f38', '#1f5a43')[i])
                for s in (0, 180):
                    with k.frame(rot=(0, s, 0)):
                        k.add('gloss', disc_z(0.112, 0.0100, 40), color=col, uv='box')
                        if i == 0:
                            text(k, '?', 0.13, at=(0, 0, 0.0102), color='#e7c987', slot='brass', weight=0.2)
                        elif i == 1:
                            paragraph(k, 0.17, at=(0, 0, 0.011))
                        elif i == 2:
                            k.add('brass', prism(star(0.088, 0.036), 0.006, 0.0015, 1), at=(0, 0, 0.012), color=W)
                        else:
                            for q in (0.082, 0.052):
                                k.add('brass', torus(q, 0.0055, 32, 5).rot(x=90), at=(0, 0, 0.012), color=W)
                            k.add('brass', prism(rrect(0.045, 0.045, 0.003, 2), 0.006, 0.0015, 1), at=(0, 0, 0.012), color=W)
    # cables from the rose to the big ring
    for i in range(8):
        a = (i + 0.5) * 45 * DEG
        p, q = (0.27 * math.sin(a), T - 0.045, 0.27 * math.cos(a)), (R * math.sin(a), yb + 0.096, R * math.cos(a))
        k.add('metal', rod(p, q, 0.0045, 6), color='#5d574f', cull=False)
        k.add('brass', cyl(0.011, 0.04, seg=10, bevel=0.002).align(np.array(q) - np.array(p), q), color=W)


# ═════════════════════════════ 1097 ceiling wheel ═════════════════════════════

@landmark(1097, budget=16000, hangs=True)
def ceiling_wheel(k: Kit) -> None:
    """Ribs of a round coffer: shallow at the hub, deep at the rim where the light comes from."""
    T, R = k.h / 2, k.w / 2
    k.gap = 0.05
    n = 16
    wal = '#a88f7d'
    if k.w > 11:
        # sunray veneer between the ribs, like the table below: one leaf per field, its figure pointing at the middle
        cz = [math.atan2(sx * k.w / 2, sz * k.d / 2) for sx in (-1, 1) for sz in (-1, 1)]
        far = lambda a: min(k.w / 2 / max(abs(math.sin(a)), 1e-9), k.d / 2 / max(abs(math.cos(a)), 1e-9)) - 0.004
        for i in range(2 * n):
            a0, a1 = i * math.pi / n, (i + 1) * math.pi / n
            m = (a0 + a1) / 2
            cols = sorted([a0, m, a1] + [c + q for c in cz for q in (0, TAU) if a0 + 0.01 < c + q < a1 - 0.01])
            rr = 5.02
            # narrow rows along the wall, where the light of the cornice falls off quickly
            if len(cols) < 5:
                cols = sorted(cols + [(p + q) / 2 for p, q in zip(cols[:-1], cols[1:])])
            Lm = max(far(a) for a in cols) - rr
            ds = [0.0, 0.07, 0.15, 0.25, 0.38, 0.55, 0.78] + list(np.arange(1.08, Lm - 0.15, 0.36)) + [Lm]
            ds = [q for q in ds[:-1] if q < Lm - 0.12] + [Lm]
            at_ = lambda a, q: far(a) - q * (far(a) - rr) / Lm
            rows = [[(at_(a, q) * math.sin(a - m), 0.0, at_(a, q) * math.cos(a - m)) for a in cols] for q in ds[::-1]]
            g = sheet(rows, sharp=80)._like(uv=None)
            g = g if g.face_normals()[0][:, 1].mean() < 0 else g.flip()
            with k.frame(rot=(0, m / DEG, 0)):
                k.add('walnut', g, at=(0, k.h / 2 - 0.008, 0), color='#e4dad2' if i % 2 else '#c4b8ae', grain='z', cull=False, crevice=0)
        # trim around the coffer; the ribs run into it
        k.add('walnut', ring(4.995, 5.115, -k.h * 0.36, k.h / 2 - 0.001, 128, 0.005), color=wal)
        for i in range(2 * n):
            a = (i * 180 / n) * DEG
            big = i % 2 == 0
            s_, c_ = abs(math.sin(a)), abs(math.cos(a))
            end = min(k.w / 2 / max(s_, 1e-9), k.d / 2 / max(c_, 1e-9)) - 0.06
            R0 = 5.08
            if end - R0 < 0.3:
                continue
            m = max(1, round((end - R0) / 0.3))
            with k.frame(rot=(0, i * 180 / n, 0)):
                for j in range(m):
                    L = (end - R0) / m
                    if not big:
                        k.add('walnut', box(0.055, k.h * 0.7, L).drop('py nz pz'), at=(0, k.h * 0.15, R0 + L * (j + 0.5)), color='#8a7262', grain='z')
                        continue
                    k.add('walnut', box(0.105, k.h, L).drop('py nz pz'), at=(0, 0, R0 + L * (j + 0.5)), color='#8a7262', grain='z')
                    k.add('brass', plane(0.030, L, axis='y').rot(z=180), at=(0, -k.h / 2 - 0.0008, R0 + L * (j + 0.5)), color=BRONZE, uv='box', cull=False)
        return
    dep = lambda r: 0.07 + (k.h - 0.075) * (max(0, (r - 0.8) / (R - 0.8)) ** 1.6)
    for i in range(n):
        big = i % 2 == 0
        with k.frame(rot=(0, i * 360 / n, 0)):
            rs = np.linspace(0.84 if big else 2.86, R, 15 if big else 9)
            rows = []
            for r in rs:
                hw_ = (0.030 + 0.022 * r / R) * (1.0 if big else 0.72)
                y = T - dep(r) * (1.0 if big else 0.72)
                rows.append([(-hw_, T, r), (-hw_, y + 0.010, r), (-hw_ + 0.010, y, r), (hw_ - 0.010, y, r), (hw_, y + 0.010, r), (hw_, T, r)])
            k.add('walnut', loft(rows, sharp=25)._like(uv=None), color=wal, grain='z')
    for r, h_, w_ in ((0.84, 0.10, 0.075), (2.86, 0.115, 0.06)):
        k.add('walnut', ring(r - w_ / 2, r + w_ / 2, T - h_, T, 96, 0.006), color=wal)
        k.add('brass', ring(r - 0.016, r + 0.016, T - h_ - 0.008, T - h_ + 0.001, 96, 0.003), color=W)


# ═════════════════════════════ 1091 safe portal ═════════════════════════════

def rivets(k: Kit, pts, r=0.012, color=STEEL, slot='metal', z=0.0, seg=9) -> None:
    b = lathe([(r, 0), (r * 0.92, r * 0.35), (r * 0.6, r * 0.62), (0, r * 0.74)] if seg > 6 else [(r, 0), (r * 0.7, r * 0.55), (0, r * 0.74)], seg, sharp=60).rot(x=90)._like(uv=None)
    k.add(slot, join([b.move(p[0], p[1], z) for p in pts]), color=color, uv='box', crevice=0.4)


def along(x0, x1, step) -> list:
    n = max(1, round((x1 - x0) / step))
    return [x0 + (x1 - x0) * i / n for i in range(n + 1)]


def dial(k: Kit, r, words, name, needle, ticks=24) -> None:
    """Round instrument on z = 0."""
    k.add('brass', lathe([(r * 1.14, 0), (r * 1.16, 0.012), (r * 1.06, 0.024), (r * 0.98, 0.020), (r * 0.98, 0.010)], 40, sharp=35).rot(x=90), color=W)
    k.add('paper', disc_z(r, 0.0105, 40), color='#e9dfc6', uv='box', crevice=0.4)
    L = [plane(0.0016 if i % 4 else 0.0032, r * (0.10 if i % 4 else 0.17)).move(y=r * 0.86).rot(z=-(-125 + 250 * i / ticks)) for i in range(ticks + 1)]
    k.add('paint', join(L).move(z=0.0112), color=INK, uv='box', cull=False, crevice=0)
    k.add('paint', prism(arc_pts(0, 0, r * 0.74, -35, 5, 6) + arc_pts(0, 0, r * 0.66, 5, -35, 6), 0.0002), at=(0, 0, 0.0113), color='#b23a28', cull=False, crevice=0)
    for (t, a) in words:
        q = (90 - a) * DEG
        text(k, t, r * 0.15, at=(math.cos(q) * r * 0.52, math.sin(q) * r * 0.52, 0.0112), color=INK)
    text(k, name, r * 0.155, at=(0, -r * 0.52, 0.0112), color=INK)
    k.add('paint', prism([(-r * 0.03, -r * 0.18), (r * 0.03, -r * 0.18), (r * 0.012, r * 0.78), (-r * 0.012, r * 0.78)], 0.0015).rot(z=-needle), at=(0, 0, 0.014), color='#8c1f16', cull=False)
    k.add('brass', lathe([(r * 0.10, 0), (r * 0.09, 0.006), (0, 0.009)], 16).rot(x=90), at=(0, 0, 0.0135), color=W)
    k.add('clear', disc_z(r * 0.99, 0.0195, 32), color='#20262a', cull=False, crevice=0)


@landmark(1091, budget=25000)
def safe_portal(k: Kit) -> None:
    w, h = k.w, k.h
    zb = -k.d / 2
    k.gap = 0.18                                         # rails stand inside the box, the ground is the wall
    MW, M0, M1 = 1.2, 0.70, 2.0                       # mouth
    LOW = 0.029
    with k.frame(at=(0, k.y0, zb)):
        # frame of the mouth: two steps of steel, a brass bead that catches the light
        cy, ch = (M0 + M1) / 2, M1 - M0
        with k.frame(at=(0, cy, 0)):
            k.add('metal', frame(2 * MW + 0.44, ch + 0.40, 0.205, 0.018, 0.004), color=GUN, grain='x')
            k.add('metal', frame(2 * MW + 0.20, ch + 0.18, 0.085, LOW, 0.006), color=STEEL, grain='x')
            k.add('brass', frame(2 * MW + 0.035, ch + 0.035, 0.0165, LOW + 0.003, 0.003), color=W)
            pts = [(x, s * (ch / 2 + 0.145)) for s in (-1, 1) for x in along(-MW - 0.16, MW + 0.16, 0.155)] + [(s * (MW + 0.16), y) for s in (-1, 1) for y in along(-ch / 2, ch / 2, 0.155)]
            rivets(k, pts, 0.0145, STEEL, z=0.018)
        # guide rails up to the ceiling
        for s in (-1, 1):
            x = s * (MW + 0.285)
            k.add('metal', board(0.075, h, LOW), at=(x, h / 2, 0), color=GUN, grain='y')
            k.add('metal', board(0.022, h, LOW + 0.0005), at=(x - s * 0.0255, h / 2, 0), color=STEEL, grain='y')
            k.add('metal', board(0.022, h - 2.42, 0.075), at=(x - s * 0.0255, (h + 2.42) / 2, 0), color=STEEL, grain='y')
            k.add('metal', board(0.022, h - 2.42, 0.075), at=(x + s * 0.0265, (h + 2.42) / 2, 0), color=STEEL, grain='y')
            rivets(k, [(x + s * 0.026, y) for y in along(0.15, 2.3, 0.21)], 0.007, W, 'brass', LOW)
            # chain in the rail
            z = 0.052
            links = []
            for i, y in enumerate(np.arange(2.46, h - 0.02, 0.043)):
                links.append(prism(rrect(0.024, 0.052, 0.011, 3), 0.004, holes=[rrect(0.009, 0.034, 0.004, 2)]).move(x, y, z + (0.006 if i % 2 else -0.002)))
            k.add('metal', join(links), color='#b9bcb8')
        # the door: a plate as wide as the mouth, hanging above it
        DW, D0, DH = 2 * MW + 0.10, M1 + 0.13, 1.34
        with k.frame(at=(0, D0 + DH / 2, 0)):
            k.add('metal', board(DW, DH, LOW, 0.006), color=STEEL, grain='x')
            # bolts under the edge: this is what would drop into the sill
            for x in np.linspace(-DW / 2 + 0.16, DW / 2 - 0.16, 9):
                k.add('metal', board(0.085, 0.10, 0.0285, 0.006), at=(x, -DH / 2 - 0.036, 0), color='#c2c8cc', grain='y')
            pts = [(x, s * (DH / 2 - 0.045)) for s in (-1, 1) for x in along(-DW / 2 + 0.05, DW / 2 - 0.05, 0.151)] + [(s * (DW / 2 - 0.05), y) for s in (-1, 1) for y in along(-DH / 2 + 0.045, DH / 2 - 0.045, 0.156)]
            rivets(k, pts, 0.0125, STEEL, z=LOW)
            # the thick part, above head height
            y0 = 2.565 - (D0 + DH / 2)                      # the plaque of the level hangs below it
            PH = DH / 2 - 0.095 - y0
            with k.frame(at=(0, y0 + PH / 2, LOW)):
                k.add('metal', board(DW - 0.22, PH, 0.030, 0.008), color=GUN, grain='x')
                k.add('brass', frame(DW - 0.30, PH - 0.08, 0.014, 0.0335, 0.003), color=W)
                with k.frame(at=(0, 0, 0.030)):
                    # locking bars left and right of the wheel
                    for s in (-1, 1):
                        for q in (-1, 1):
                            y = q * PH * 0.24
                            k.add('metal', half_rod((s * 0.12, y), (s * (DW / 2 - 0.20), y), 0.018), color='#c9ced2')
                            for x in (0.42, 0.93):
                                if x < DW / 2 - 0.25:
                                    k.add('brass', board(0.052, 0.074, 0.026, 0.005), at=(s * x, y, 0), color=BRONZE)
                    # the wheel: five spokes, rim and grips
                    Rw = min(0.315, PH * 0.44)
                    k.add('metal', cyl(0.125, 0.014, seg=36, bevel=0.004, axis='z'), at=(0, 0, 0.007), color=STEEL)
                    rivets(k, [(0.103 * math.cos(a * DEG), 0.103 * math.sin(a * DEG)) for a in range(0, 360, 45)], 0.008, W, 'brass', 0.014)
                    k.add('chrome', torus(Rw, 0.013, 56, 10).rot(x=90), at=(0, 0, 0.036), color=POLISH)
                    for i in range(5):
                        a = (90 + 72 * i + 11) * DEG
                        c_, s_ = math.cos(a), math.sin(a)
                        k.add('brass', loft([[(0.03 * c_ - q * s_ * 0.013, 0.03 * s_ + q * c_ * 0.013, z) for q, z in ((-1, 0.020), (1, 0.020), (1, 0.034), (-1, 0.034))],
                                             [(Rw * c_ - q * s_ * 0.008, Rw * s_ + q * c_ * 0.008, z) for q, z in ((-1, 0.030), (1, 0.030), (1, 0.042), (-1, 0.042))]], sharp=30), color=OLD_GOLD)
                        k.add('brass', sphere(0.018, 12, 8), at=((Rw + 0.012) * c_, (Rw + 0.012) * s_, 0.036), color=W)
                    k.add('brass', lathe([(0.052, 0), (0.052, 0.026), (0.040, 0.042), (0.018, 0.048), (0, 0.048)], 24, sharp=30).rot(x=90), color=W)
                    # instruments
                    with k.frame(at=(-0.70, 0, 0)):
                        dial(k, min(0.135, PH * 0.21), [('SOLID', -72), ('LIQUID', 0), ('GAS', 74)], 'LIQUIDITY', -112)
                    with k.frame(at=(0.70, 0, 0)):
                        dial(k, min(0.135, PH * 0.21), [('NO', -78), ('NO', -26), ('NO', 26), ('NO', 78)], 'APPROVAL', 40)
        # corbels: the cornice of the hall ends on them
        for s in (-1, 1):
            k.add('brass', board(0.06, 0.30, 0.155, 0.006), at=(s * (w / 2 - 0.03), 3.49, 0), color=DARK)
        # header that takes the plaque of the level
        hy = (D0 + DH + 0.03 + h) / 2
        k.add('brass', board(2 * MW + 0.62, h - (D0 + DH + 0.03), 0.060, 0.006), at=(0, hy, 0), color=DARK)
        # sill plate, worn where the numbers go in
        k.add('brass', board(2 * MW + 0.44, 0.055, LOW, 0.006), at=(0, M0 - 0.225, 0), color=W)
        # hazard: nobody reads it
        for s in (-1, 1):
            k.add('brass', board(0.13, 0.09, 0.0045, 0.001), at=(s * (MW + 0.09), M0 - 0.225, LOW - 0.004), color=BRONZE)


# ═════════════════════════════ 1092 / 1093 teller windows ═════════════════════════════

def _cage(k: Kit, w, h, name, open_: bool) -> None:
    """Brass cage: posts, bars, rails, arched head with lettering. z = 0 is the wall."""
    LOW = 0.028
    Y0, Y1 = 1.03, 2.44                                 # counter, head of the bars
    X = w / 2 - 0.05
    # counter edge and the shelf under it
    k.add('marble', board(w, 0.055, LOW + 0.002, 0.008), at=(0, Y0 - 0.0275, 0), color='#2a2c2b')
    k.add('brass', board(w - 0.02, 0.018, LOW - 0.004, 0.004), at=(0, Y0 - 0.066, 0), color=BRONZE)
    # posts with base and capital
    for s in (-1, 1):
        for x, r in ((X, 0.034), (0.76, 0.030)):
            k.add('chrome', loft([[(s * x + r * math.cos(t) * q, y, max(0, r * 0.82 * math.sin(t) * q)) for t in np.linspace(0, math.pi, 9)] for y, q in
                                 ((Y0, 1.25), (Y0 + 0.05, 1.25), (Y0 + 0.07, 0.95), (Y1 - 0.09, 0.88), (Y1 - 0.07, 1.2), (Y1 - 0.02, 1.25))][::-1], sharp=40), color=POLISH)
    # rails
    for y, hh, z in ((Y0 + 0.045, 0.040, 0.018), (1.80, 0.034, 0.016), (Y1 - 0.03, 0.060, LOW)):
        for s in (-1, 1):
            k.add('brass', board(X - 0.76, hh, z, 0.004), at=(s * (X + 0.76) / 2, y, 0), color=BRONZE if y < 1.2 else OLD_GOLD)
    # bars left and right of the opening, with a collar where they cross the middle rail
    for s in (-1, 1):
        for x in np.linspace(0.76, X, 6)[1:-1]:
            k.add('chrome', half_rod((s * x, Y0 + 0.02), (s * x, Y1 - 0.04), 0.0135, 10), color=POLISH)
            k.add('brass', prism(ellipse(0.046, 0.046, 12), 0.010, 0.003, 1), at=(s * x, 1.80, 0.018), color=BRONZE)
    # frieze and arched head, above reach: up to 9 cm deep
    k.add('brass', board(w, 0.050, 0.062, 0.008), at=(0, Y1 + 0.025, 0), color=OLD_GOLD)
    FH = 0.30
    k.add('marble', board(w - 0.05, FH, 0.040, 0.004), at=(0, Y1 + 0.05 + FH / 2, 0), color='#1f5a44')
    text(k, name, 0.155, at=(0, Y1 + 0.05 + FH / 2, 0.040), slot='brass', color='#fff2d8', weight=0.17, track=0.34)
    for s in (-1, 1):
        k.add('brass', prism(rrect(0.12, 0.12, 0.004, 1), 0.012, 0.004, 1).rot(z=45), at=(s * (w / 2 - 0.20), Y1 + 0.05 + FH / 2, 0.046), color=OLD_GOLD)
    y2 = Y1 + 0.05 + FH
    k.add('brass', board(w, 0.032, 0.062, 0.006), at=(0, y2 + 0.016, 0), color=OLD_GOLD)
    k.add('brass', board(w + 0.0, 0.020, 0.085, 0.006), at=(0, y2 + 0.042, 0), color=BRONZE)
    # crest: segmental arch with a coin
    y3, RH = y2 + 0.052, h - y2 - 0.052 - 0.01
    a = [(x, y3 + RH * math.sqrt(max(0, 1 - (x / (w * 0.36)) ** 2))) for x in np.linspace(-w * 0.36, w * 0.36, 25)]
    inner = [(x, y3 + (RH - 0.045) * math.sqrt(max(0, 1 - (x / (w * 0.36 - 0.05)) ** 2))) for x in np.linspace(w * 0.36 - 0.05, -w * 0.36 + 0.05, 25)]
    k.add('brass', prism(a + inner, 0.045, 0.005, 1).move(z=0.0225), color=OLD_GOLD)
    k.add('marble', prism([(x, y) for x, y in inner], 0.02).move(z=0.010), color='#1f5a44')
    for q in np.linspace(12, 168, 9):
        c_, s_ = math.cos(q * DEG), math.sin(q * DEG)
        k.add('brass', half_rod((0.13 * c_, y3 + 0.0 + 0.13 * s_), ((w * 0.36 - 0.06) * c_, y3 + (RH - 0.05) * s_), 0.0105), at=(0, 0, 0.020), color=OLD_GOLD)
    coin = lathe([(0.145, 0), (0.145, 0.016), (0.132, 0.022), (0.124, 0.014), (0, 0.014)], 40, sharp=30).rot(x=90)
    k.add('brass', coin, at=(0, y3 + 0.105, 0.022), color='#e8d8bc')
    k.add('brass', frame(0.105, 0.105, 0.013, 0.008, 0.002), at=(0, y3 + 0.105, 0.036), color='#c9b79c')
    k.add('brass', frame(0.045, 0.045, 0.009, 0.008, 0.002), at=(0.012, y3 + 0.117, 0.036), color='#c9b79c')


def _pigeonholes(k: Kit, x0, x1, y0, y1, D) -> None:
    """What has been requested so far. Everything is still here."""
    nx, ny = 3, 6
    cw, ch = (x1 - x0) / nx, (y1 - y0) / ny
    for i in range(nx + 1):
        k.add('walnut', box(0.012, y1 - y0, 0.115, 0.001, 1).drop('nz'), at=(x0 + i * cw, (y0 + y1) / 2, -D + 0.0575), color='#a9927f', grain='y')
    for j in range(ny + 1):
        k.add('walnut', box(x1 - x0, 0.012, 0.112, 0.001, 1).drop('nz'), at=((x0 + x1) / 2, y0 + j * ch, -D + 0.056), color='#a9927f', grain='x')
    for i in range(nx):
        for j in range(ny):
            if k.r() < 0.10:
                continue
            fill = k.r(0.35, 0.92) * (ch - 0.02)
            y = y0 + j * ch + 0.006
            top = y + fill
            while y < top:
                t = k.r(0.008, 0.030)
                tone = k.choice(['#efe6d0', '#e9dcc0', '#d9c79c', '#f3ecdc', '#c7a86a', '#b9c4b6'])
                k.add('paper', box(cw - k.r(0.03, 0.05), t, 0.10, 0).drop('nz'), at=(x0 + (i + 0.5) * cw + k.r(-0.006, 0.006), y + t / 2, -D + 0.05 + k.r(0.0, 0.028)),
                      rot=(0, k.r(-4, 4), k.r(-2.5, 2.5)), color=tone, cull=False)
                y += t + 0.0015
            if k.r() < 0.3:                                 # a red tag: urgent, 1987
                k.add('paint', plane(0.022, 0.045), at=(x0 + (i + 0.5) * cw + k.r(-0.03, 0.03), y0 + j * ch + 0.035, -D + 0.133), color='#a8321f', uv='box', cull=False)


@landmark(1092, budget=24000)
def teller_closed(k: Kit) -> None:
    """The requests are in. z = 0 of the inner frame is the wall, pigeonholes have negative z."""
    k.gap = 1.1
    D = 0.145
    with k.frame(at=(0, k.y0, -k.d / 2 + D + 0.005)):
        _cage(k, k.w, k.h, 'REQUESTS', False)
        for s in (-1, 1):
            _pigeonholes(k, *sorted((s * 0.76, s * 1.44)), 1.045, 2.405, D)
        # shutter of walnut laths on a closed board, between the inner posts: the notice of the level hangs on it
        k.add('walnut', box(1.47, 1.38, 0.030, 0.002, 1), at=(0, 1.735, -0.008), color='#5d5048', grain='x')
        for i in range(19):
            k.add('walnut', board(1.46, 0.066, 0.013, 0.007), at=(0, 1.095 + i * 0.0715, 0.007), color='#b9a493' if i % 2 else '#a9927f', grain='x')
        k.add('brass', board(1.46, 0.040, 0.026, 0.006), at=(0, 1.052, 0), color=OLD_GOLD)
        k.add('brass', board(0.17, 0.014, 0.030, 0.004), at=(0, 1.052, 0), color=BRONZE)


@landmark(1093, budget=24000)
def teller_open(k: Kit) -> None:
    """The back office: a recess of 15 cm. z = 0 of the inner frame is the wall, contents have negative z."""
    k.gap = 1.1
    D = 0.145
    with k.frame(at=(0, k.y0, -k.d / 2 + D + 0.005)):
        _cage(k, k.w, k.h, 'REFUSALS', True)
        Y0 = 1.03
        # ledger shelves behind
        for j, y in enumerate((1.44, 1.80, 2.14)):
            k.add('walnut', box(2.86, 0.018, 0.135, 0.002, 1), at=(0, y, -D / 2 - 0.004), color='#a9927f', grain='x')
            x = -1.40
            i = 0
            while x < 1.36:
                bw = k.r(0.032, 0.058)
                run = k.ri(3, 7)
                col = k.choice(['#1f4536', '#55241c', '#3a3226', '#1b362f', '#6b5c40'])
                bh = k.r(0.235, 0.285)
                for q in range(run):
                    if x + bw > 1.38:
                        break
                    if 0.10 < abs(x + bw / 2) < 0.34 and j == 0:
                        x += bw
                        continue
                    k.add('leather', box(bw - 0.002, bh, 0.105, 0.003, 1).drop('nz ny'), at=(x + bw / 2, y + 0.009 + bh / 2, -D + 0.060), color=col)
                    for v in (0.80, 0.70, 0.18):
                        k.add('brass', plane(bw - 0.005, 0.007), at=(x + bw / 2, y + 0.009 + bh * v, -D + 0.1150), color=W, uv='box', cull=False, crevice=0)
                    x += bw
                x += k.r(0.0, 0.10) if k.r() < 0.5 else 0.002
                i += 1
        # on the counter: scales, adding machine, stamps, coins, a bell and the usual card
        _scales(k, (-0.44, Y0, -0.070), 0.32)
        with k.frame(at=(0.38, Y0, -0.078)):
            k.add('paint', box(0.26, 0.11, 0.115, 0.012, 2), at=(0, 0.055, 0), color='#33473f')
            for r_ in range(4):
                for c_ in range(6):
                    k.add('plastic', cyl(0.0088, 0.012, seg=8, bevel=0.002, axis='z'), at=(-0.085 + c_ * 0.027, 0.028 + r_ * 0.022, 0.060), color=CREAM if c_ < 5 else CORAL)
            k.add('paper', sheet([[(x, 0.11 + 0.10 * math.sin(t * 2.2), -0.025 + 0.050 * (1 - math.cos(t * 2.2))) for x in (-0.035, 0.035)] for t in np.linspace(0, 1, 8)]), at=(-0.03, 0, 0), color='#efe9d8', cull=False)
            k.add('metal', rod((0.135, 0.03, 0.02), (0.150, 0.15, 0.03), 0.004, 8), color=STEEL)
            k.add('plastic', sphere(0.011, 10, 6), at=(0.151, 0.155, 0.031), color=INK)
        for i, (x, n) in enumerate(((0.045, 7), (0.085, 4), (0.125, 9), (0.075, 2))):
            for j in range(n):
                k.add('brass', cyl(0.0155, 0.0050, seg=14, bevel=0.001), at=(x + k.r(-0.001, 0.001), Y0 + 0.0027 + j * 0.0053, -0.055 - 0.034 * (i == 3)), color=W)
        k.add('walnut', box(0.20, 0.012, 0.030, 0.002, 1), at=(-0.10, Y0 + 0.006, -0.046), rot=(0, 6, 0), color='#a9927f')   # foot of the card BACK IN FIVE QUARTERS
        # opening between the inner posts: a pass-through with a bowl worn by hands
        k.add('brass', board(1.44, 0.024, 0.024, 0.004), at=(0, 2.38, 0), color=OLD_GOLD)
        arch_ = [(0.70 * math.cos(t * DEG), 1.70 + 0.62 * math.sin(t * DEG), 0) for t in np.linspace(0, 180, 25)]
        k.add('chrome', tube([(0.70, Y0, 0)] + arch_ + [(-0.70, Y0, 0)], 0.0145, 10, smooth=0), at=(0, 0, 0.0145), color=POLISH)
        for t in (22, 45, 67.5, 90, 112.5, 135, 158):
            c_, s_ = math.cos(t * DEG), math.sin(t * DEG)
            e = min(0.72 / max(1e-6, abs(c_)), 0.67 / max(1e-6, s_))
            k.add('chrome', half_rod((0.70 * c_, 1.70 + 0.62 * s_), (e * c_, 1.70 + e * s_), 0.010), color=POLISH)


def _scales(k: Kit, at, H) -> None:
    """Coin balance: numbers on one side, hope on the other."""
    with k.frame(at=at):
        k.add('walnut', box(0.20, 0.022, 0.085, 0.003, 1), at=(0, 0.011, 0), color='#a9927f')
        k.add('brass', lathe([(0.030, 0.022), (0.026, 0.030), (0.008, 0.045), (0.006, H * 0.9), (0.010, H * 0.92), (0.010, H * 0.96), (0, H)], 14), color=W)
        a = 9 * DEG
        L = 0.125
        k.add('brass', tube([(-L * math.cos(a), H * 0.86 - L * math.sin(a), 0), (0, H * 0.90, 0), (L * math.cos(a), H * 0.86 + L * math.sin(a), 0)], 0.0045, 7, smooth=4), color=W)
        for s in (-1, 1):
            x, y = s * L * math.cos(a), H * 0.86 + s * L * math.sin(a)
            for q in (-1, 0, 1):
                k.add('metal', rod((x, y, 0), (x + q * 0.042, y - 0.13, 0.012 * (1 if q == 0 else -1)), 0.0011, 4), color='#cdb98e', cull=False)
            k.add('brass', lathe([(0, 0), (0.034, 0.003), (0.046, 0.012), (0.044, 0.013), (0.032, 0.005), (0, 0.003)], 18), at=(x, y - 0.140, 0), color=W)
            if s < 0:
                for j in range(3):
                    k.add('brass', cyl(0.013, 0.012, seg=12, bevel=0.002), at=(x - 0.012 + j * 0.013, y - 0.130, 0.008 * (j % 2)), color=BRONZE)


# ═════════════════════════════ 1094 sunburst ═════════════════════════════

@landmark(1094, budget=25000)
def sunburst(k: Kit) -> None:
    """Rays of folded sheet around the stage. All planes run through the axis x = 0, y = 1.62 m (eye height), so they carry
    on in the painted stripes of the stage behind the opening."""
    if k.w < 4:
        _lift_case(k, k.w, k.h, k.d)
        return
    k.gap = 0.1
    Wh, H, CY = k.w / 2, k.h, 1.62
    MX, MY = 2.6 + 0.20, 3.35 + 0.0                     # rays start behind the architrave
    zb = -k.d / 2
    inner = lambda a: min(MX / max(1e-9, abs(math.cos(a))), (MY + 0.02 - CY) / max(1e-9, math.sin(a)) if math.sin(a) > 0 else 1e9)
    outer = lambda a: min(Wh / max(1e-9, abs(math.cos(a))), (H - CY) / max(1e-9, math.sin(a)) if math.sin(a) > 0 else (CY - 0.13) / max(1e-9, -math.sin(a)))
    corners = [math.atan2(H - CY, Wh), math.atan2(MY + 0.02 - CY, MX), math.atan2(-(CY - 0.13), Wh), math.atan2(H - CY, MX)]
    # one half from straight down to straight up: (degrees, kind)
    seq = [('i', 8.0), ('g', 3.4), ('i', 8.0), ('c', 1.6)]
    rays, a, j = [], -52.0, 0
    while a < 90 - 1e-6:
        c, s = seq[j % 4]
        rays.append((a, min(90.0, a + s), c))
        a += s
        j += 1
    parts: dict[str, list] = {'g': [], 'c': []}
    for a0, a1, c in rays:
        if c == 'i':                                    # the wall itself
            continue
        m = (a0 + a1) / 2
        ends = sorted(set([a0, m, a1] + [q / DEG for q in corners if a0 < q / DEG < a1]))
        top = 0.0285 if c != 'c' else 0.018
        hz = lambda q: 0.004 + (top - 0.004) * (1 - abs(q - m) / ((a1 - a0) / 2))
        for e0, e1 in zip(ends[:-1], ends[1:]):
            r0, r1, s0, s1 = inner(e0 * DEG), inner(e1 * DEG), outer(e0 * DEG), outer(e1 * DEG)
            if max(s0 - r0, s1 - r1) < 0.02:
                continue
            n = max(2, int(max(s0 - r0, s1 - r1) / 0.18))
            rows = []
            for i in range(n + 1):
                p0, p1 = r0 + max(0, s0 - r0) * i / n, r1 + max(0, s1 - r1) * i / n
                rows.append([(p0 * math.cos(e0 * DEG), CY + p0 * math.sin(e0 * DEG), hz(e0)), (p1 * math.cos(e1 * DEG), CY + p1 * math.sin(e1 * DEG), hz(e1))])
            g = sheet(rows, sharp=10)._like(uv=None)
            g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
            parts[c] += [g, g.mirror('x')]
    with k.frame(at=(0, k.y0, zb)):
        k.add('brass', join(parts['g']), color='#e8dcc6', uv='box', cull=False)
        k.add('gloss', join(parts['c']), color=CORAL, uv='box', cull=False)
        # architrave: three steps, gold inside
        def arch_(x0, x1, z, slot, col):
            # posts and head cut into lengths: the light on them is stored per corner
            top = 3.35 + x0
            for s in (-1, 1):
                for i in range(12):
                    k.add(slot, box(x1 - x0, top / 12, z).drop('nz ny py'), at=(s * (2.6 + (x0 + x1) / 2), top * (i + 0.5) / 12, z / 2), color=col, grain='y')
            for i in range(18):
                L = (5.2 + 2 * x1) / 18
                k.add(slot, box(L, x1 - x0, z).drop('nz nx px'), at=(-2.6 - x1 + L * (i + 0.5), 3.35 + (x0 + x1) / 2, z / 2), color=col, grain='x')
        arch_(0.0, 0.055, 0.0395, 'brass', W)
        arch_(0.055, 0.15, 0.031, 'gloss', '#2a2523')
        arch_(0.15, 0.20, 0.036, 'brass', W)
        # skirting
        for s in (-1, 1):
            L = Wh - 2.8
            k.add('gloss', board(L, 0.13, 0.030, 0.006), at=(s * (2.8 + L / 2), 0.065, 0), color='#2a2523')


def _lift_case(k: Kit, w, h, d) -> None:
    """Joinery around the car of the lift, open in front (+z) and at the back: two reeded cheeks and a fascia above the sign.
    The car stands inside: 1.86 wide, 3.12 high, its front edge 1 cm behind the box."""
    k.gap = 1.0
    wal, dark = '#c9b2a1', '#6d5b50'
    F = 3.13                                             # underside of the fascia
    with k.frame(at=(0, k.y0, 0)):
        for s in (-1, 1):
            with k.frame(at=(s * w / 2, 0, 0), rot=(0, 90 * s, 0)):          # local: x along the depth, z outwards
                z1 = -0.004
                k.add('walnut', box(d, h, 0.016).drop('nz'), at=(0, h / 2, -0.026), color=dark, grain='y')
                # skirting, belt rail, head rail and two stiles
                k.add('gloss', board(d, 0.14, 0.016, 0.004), at=(0, 0.07, -0.018), color='#17181a')
                for y, hh in ((0.185, 0.09), (1.255, 0.085), (F + 0.02, 0.085)):
                    k.add('walnut', board(d, hh, 0.014, 0.003), at=(0, y, -0.018), color=wal, grain='x')
                for x in (-d / 2 + 0.05, d / 2 - 0.05):
                    k.add('walnut', board(0.10, h, 0.0145, 0.003), at=(x, h / 2, -0.018), color=wal, grain='y')
                for y in (1.255,):
                    k.add('brass', board(d - 0.20, 0.012, 0.0165, 0.002), at=(0, y, -0.018), color=OLD_GOLD)
                # reeds
                n = 24
                pw = (d - 0.20) / n
                pr = [(pw * 0.47 * math.cos(t), 0.013 * math.sin(t)) for t in np.linspace(0, math.pi, 5)]
                for y0, y1 in ((0.23, 1.2125), (1.2975, F - 0.0225)):
                    ys = np.linspace(y0, y1, 2 + int((y1 - y0) / 0.45))
                    for i in range(n):
                        x = -d / 2 + 0.10 + (i + 0.5) * pw
                        g = loft([[(x + a, y, b) for a, b in pr] for y in ys], caps=False, closed_ring=False, sharp=60)._like(uv=None)
                        g = g if g.face_normals()[0][:, 2].sum() > 0 else g.flip()
                        k.add('walnut', g, at=(0, 0, -0.018), color=wal if i % 2 else '#b9a08e', grain='y', cull=False)
        # fascia over the front, a lid, a brass lip that hides the top of the steel frame
        k.add('walnut', board(w, h - F, 0.020, 0.003), at=(0, (F + h) / 2, d / 2 - 0.022), color=wal, grain='x')
        for y in (F + 0.012, h - 0.030):
            k.add('brass', board(w, 0.014, 0.024, 0.002), at=(0, y, d / 2 - 0.022), color=OLD_GOLD)
        k.add('walnut', box(w - 0.02, 0.012, d - 0.03).drop('ny'), at=(0, h - 0.006, -0.01), color=dark, grain='z')


# ═════════════════════════════ 1095 sunburst window ═════════════════════════════

@landmark(1095, budget=12000, hangs=True)
def burst_window(k: Kit) -> None:
    w, h = k.w, k.h
    if w < 1.5:
        k.hangs = False
        _gong(k, w, h, k.d)
        return
    if h > 2.6:
        _side_glazing(k, w, h, k.d)
        return
    cy = 1.62 - 0.40 - h / 2                            # eye height above the sill
    k.gap = 0.03
    col = '#3a3029'
    k.add('paint', prism(rrect(w, h, 0.004, 1), 0.055, 0.004, 1, holes=[rrect(w - 0.12, h - 0.12, 0.004, 1)]), color=col)
    n = 24
    R0 = 0.44
    for i in range(n):
        a = (i + 0.5) / n * TAU
        c_, s_ = math.cos(a), math.sin(a)
        r1 = min((w / 2 - 0.05) / max(1e-9, abs(c_)), ((h / 2 - 0.05 - cy) if s_ > 0 else (h / 2 - 0.05 + cy)) / max(1e-9, abs(s_)))
        t = lambda r: 0.012 + 0.010 * r
        k.add('paint', loft([[(r * c_ - q * s_ * t(r), cy + r * s_ + q * c_ * t(r), z) for q, z in ((-1, -0.014), (1, -0.014), (1, 0.016), (-1, 0.016))] for r in (R0, r1)], sharp=30), color=col)
    # disc: stepped gold, an arrow that goes up and to the right
    k.add('brass', lathe([(R0 + 0.03, -0.018), (R0 + 0.03, 0.012), (R0, 0.022), (R0 - 0.03, 0.022), (R0 - 0.045, 0.010), (0.30, 0.010), (0.285, 0.018), (0.27, 0.018), (0.255, 0.008), (0, 0.008)], 72, sharp=25).rot(x=90), at=(0, cy, 0), color=W)
    k.add('brass', lathe([(R0 + 0.03, 0.0), (0.0, 0.0)], 48).rot(x=-90), at=(0, cy, -0.018), color=BRONZE, cull=False)
    arrow = [(-0.17, -0.115), (-0.075, 0.0), (-0.02, -0.06), (0.085, 0.065)]
    k.add('gloss', sweep(rrect(0.040, 0.012, 0.003, 1), [(x, y, 0) for x, y in arrow], up=(0, 0, 1)), at=(0, cy, 0.014), color=CORAL)
    k.add('gloss', prism([(0.155, 0.148), (0.040, 0.100), (0.118, 0.022)], 0.012, 0.002, 1), at=(0, cy, 0.014), color=CORAL)


def _side_glazing(k: Kit, w, h, d) -> None:
    """Glass wall 2.6 m beside the axis of the sunburst: its transoms are the rays, at the heights where the planes meet the glass.
    The middle of the box is 1.87 m above the floor."""
    k.gap = 0.05
    k.hangs = True
    dark = '#3a3029'
    zb, Y = -d / 2, 1.87
    D = 2.57                                              # from the axis to the middle of the bars
    with k.frame(at=(0, 0, zb)):
        k.add('paint', frame(w, h, 0.055, 0.034, 0.004), color=dark)
        for x in (-w / 6, w / 6):
            k.add('paint', board(0.040, h - 0.10, 0.030, 0.004), at=(x, 0, 0), color=dark, grain='y')
        a = -52.0 - 42.0
        for j in range(60):
            c, q = (('i', 8.0), ('g', 3.4), ('i', 8.0), ('c', 1.6))[j % 4]
            y0, y1 = 1.62 + D * math.tan(max(-85.0, a) * DEG) - Y, 1.62 + D * math.tan(min(85.0, a + q) * DEG) - Y
            a += q
            if c == 'i' or y0 < -h / 2 + 0.03 or y1 > h / 2 - 0.03:
                continue
            m = max(2, int(w / 0.3))
            xs = np.linspace(-w / 2 + 0.05, w / 2 - 0.05, m + 1)
            rise = 0.040 if c == 'g' else 0.036
            sec = ((y0, 0.012), (y0, 0.030), ((y0 + y1) / 2, rise), (y1, 0.030), (y1, 0.012))
            g = sheet([[(x, y, z) for y, z in sec] for x in xs], sharp=10)._like(uv=None)
            g = g if g.face_normals()[0][:, 2].sum() > 0 else g.flip()
            k.add('brass' if c == 'g' else 'gloss', g, color='#d9c4a0' if c == 'g' else CORAL, uv='box', cull=False)


def _gong(k: Kit, w, h, d) -> None:
    """Struck for every deal. The words on its plaque are a sign of the level."""
    k.gap = 0.03
    lac = '#7a2a1c'
    X = w / 2 - 0.045
    R = min(0.29, w / 2 - 0.11)
    with k.frame(at=(0, k.y0, 0)):
        for s in (-1, 1):
            k.add('gloss', box(0.052, h - 0.10, 0.052, 0.007), at=(s * X, 0.045 + (h - 0.10) / 2, 0), color=lac)
            k.add('gloss', prism([(-d / 2, 0), (d / 2, 0), (d / 2 - 0.05, 0.055), (0.05, 0.085), (-0.05, 0.085), (-d / 2 + 0.05, 0.055)], 0.05, 0.006).rot(y=90), at=(s * X, 0.004, 0), color='#241b17')
            k.add('brass', box(0.060, 0.030, 0.060, 0.004), at=(s * X, h - 0.115, 0), color=W)
            k.add('brass', lathe([(0.030, 0), (0.032, 0.008), (0.014, 0.018), (0.020, 0.034), (0.012, 0.050), (0, 0.054)], 20), at=(s * X, h - 0.056, 0), color=W)
        k.add('gloss', box(w - 0.02, 0.055, 0.048, 0.007), at=(0, h - 0.075, 0), color=lac)
        k.add('gloss', box(w - 0.13, 0.045, 0.040, 0.006), at=(0, 0.30, 0), color=lac)
        cy = h - 0.19 - R
        # the disc: rim turned back, hammered rings, boss
        pr = [(0, 0.030), (R * 0.20, 0.028), (R * 0.27, 0.014), (R * 0.42, 0.010), (R * 0.62, 0.012), (R * 0.86, 0.008), (R * 0.96, 0.002), (R, -0.012), (R, -0.045), (R - 0.006, -0.045), (R - 0.006, -0.012)]
        g = lathe(pr[::-1], 64, sharp=60).rot(x=90)
        g = g if g.v[np.argmax(g.v[:, 2])][2] > 0 else g.flip()
        k.add('brass', g, at=(0, cy, 0), color='#c9b08c', cull=False, vcol=lambda P, N: 0.82 + 0.18 * np.sin(np.hypot(P[:, 0], P[:, 1] - (cy + k.y0)) * 160) ** 2)
        k.add('brass', disc_z(R * 0.97, -0.004, 48).rot(y=180), at=(0, cy, 0), color=DARK, cull=False)
        for s in (-1, 1):
            a = (s * R * 0.62, cy + R * 0.76, -0.02)
            k.add('fabric', rod(a, (a[0], h - 0.10, 0), 0.006, 8), color='#d9c9a4')
        # mallet in its loop
        k.add('walnut', rod((X - 0.02, h - 0.25, 0.050), (X - 0.10, h - 0.72, 0.056), 0.009, 10), color='#a9927f')
        k.add('felt', cyl(0.036, 0.075, seg=18, bevel=0.012).rot(z=90 - 9), at=(X - 0.105, h - 0.75, 0.056), color='#efe4cb')
        k.add('leather', torus(0.013, 0.003, 14, 6).rot(x=90), at=(X - 0.018, h - 0.235, 0.040), color='#3a2418')
        # plaque
        k.add('brass', box(0.52, 0.20, 0.006, 0.002, 1), at=(0, 0.31, 0.026), color='#e2cda6')


# ═════════════════════════════ 1096 law books ═════════════════════════════

SERIES = [('#5e1f1a', 1.0), ('#7a5632', 1.0), ('#1f3b33', 1.0), ('#6b241d', 0.96), ('#2a2622', 1.0), ('#8a6a42', 0.94), ('#4a1a17', 1.0), ('#27343f', 0.97)]
SHELF_TAGS = ['TERMS', 'CONDITIONS', 'EXCEPTIONS', 'EXCEPTIONS TO EXCEPTIONS', 'SEE ABOVE', 'SEE BELOW', 'FINE PRINT', 'FINER PRINT', 'WHEREAS', 'NOTWITHSTANDING']


@landmark(1096, budget=22000)
def law_books(k: Kit) -> None:
    """Contents 15 cm deep behind z_front − 3 cm, glazed doors in front. Fits a recess; the last 3 cm stand before the wall."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.03
    zf = d / 2 - 0.028                                 # wall face
    zi = -d / 2 + 0.004
    oak = '#b98d62'
    n = max(1, round(w / 0.82))
    pw = w / n
    rows = max(2, round((h - 0.1) / 0.36))
    ph = (h - 0.09) / rows
    sh_ = k.ri(0, 9)
    for j in range(rows):
        y = -h / 2 + 0.045 + j * ph
        k.add('oak', box(w - 0.04, 0.020, zf - 0.02 - zi, 0.002, 1), at=(0, y, (zf - 0.02 + zi) / 2), color='#9c7650', grain='x')
        x, s = -w / 2 + 0.03, k.ri(0, 7)
        top = ph - 0.055
        while x < w / 2 - 0.05:
            bw = k.r(0.036, 0.056)
            col, f = SERIES[s % len(SERIES)]
            bh = min(top, k.r(0.25, 0.31) * f)
            run = k.ri(5, 13)
            tone = k.r(0.85, 1.1)
            lab = k.choice(['#1b1714', '#7d1f18', '#20342c'])
            for q in range(run):
                if x + bw > w / 2 - 0.03:
                    x = w
                    break
                if k.r() < 0.035:                       # somebody is reading it
                    x += bw
                    continue
                zq = zf - 0.045 - k.r(0, 0.006)
                bd = 0.10
                pr = [(-bw / 2 + 0.0008, 0), (-bw / 2 + 0.0008, bd - 0.006), (-bw * 0.22, bd), (bw * 0.22, bd), (bw / 2 - 0.0008, bd - 0.006), (bw / 2 - 0.0008, 0)]
                g = loft([[(px, yy, zq - bd + pz) for px, pz in pr] for yy in (0.0, bh)], sharp=50)._like(uv=None).drop('nz ny')
                k.add('leather', g, at=(x + bw / 2, y + 0.010, 0), color=lin(col).shade(tone * k.r(0.93, 1.07)), uv='box', cull=False, crevice=0.25)
                for v, t in ((0.90, 0.004), (0.60, 0.004), (0.34, 0.004), (0.08, 0.008)):
                    k.add('brass', plane(bw * 0.46, t), at=(x + bw / 2, y + 0.010 + bh * v, zq + 0.0006), color=W, uv='box', cull=False, crevice=0)
                k.add('leather', plane(bw * 0.45, bh * 0.135), at=(x + bw / 2, y + 0.010 + bh * 0.75, zq + 0.0006), color=lab, uv='box', cull=False, crevice=0)
                x += bw
            s += k.ri(1, 3)
            if k.r() < 0.18 and x < w / 2 - 0.25:       # a lying pair and a gap
                for q in range(k.ri(2, 4)):
                    k.add('leather', box(0.20, 0.036, 0.10, 0.004, 1), at=(x + 0.11 + k.r(-0.006, 0.006), y + 0.029 + q * 0.037, zf - 0.10), color=lin(k.choice(SERIES)[0]).shade(k.r(0.9, 1.1)))
                x += 0.23
    # oak frame, doors with glazing bars, shelf tags in brass
    k.add('oak', frame(w, h, 0.045, 0.028, 0.004), at=(0, 0, zf), color=oak, grain='y')
    for i in range(n):
        cx = -w / 2 + pw * (i + 0.5)
        k.add('oak', frame(pw - 0.012, h - 0.052, 0.048, 0.021, 0.005), at=(cx, 0, zf), color=oak, grain='y')
        for j in range(1, rows):
            y = -h / 2 + 0.045 + j * ph
            k.add('oak', board(pw - 0.10, 0.034, 0.016, 0.004), at=(cx, y - 0.004, zf), color=oak, grain='x')
            tag = SHELF_TAGS[(sh_ + j + 3 * i) % len(SHELF_TAGS)]
            tw = min(pw * 0.62, width(tag, 0.013, 0.16) + 0.05)
            k.add('brass', board(tw, 0.024, 0.0035, 0.0008), at=(cx, y - 0.004, zf + 0.016), color=W)
            text(k, tag, 0.014, at=(cx, y - 0.004, zf + 0.0195), color=INK, weight=0.18, fit=tw - 0.016, lift=0.0028)
        s = 1 if i % 2 == 0 else -1
        k.add('brass', sphere(0.012, 10, 7), at=(cx + s * (pw / 2 - 0.030), -h * 0.06, zf + 0.021), color=W)


def _microphone(k: Kit, h, d) -> None:
    """Conference microphone on its foot; the red ring never goes out."""
    k.gap = 0.09
    with k.frame(at=(0, k.y0, -d / 2 + 0.06)):
        k.add('metal', lathe([(0.050, 0), (0.050, 0.010), (0.044, 0.016), (0.014, 0.022), (0.009, 0.034), (0, 0.034)], 28), color='#3b3a39')
        k.add('plastic', cyl(0.006, 0.003, seg=12), at=(0.022, 0.0195, 0.020), color='#a5281d')
        k.add('rubber', tube([(0, 0.030, 0), (0, h * 0.36, -0.010), (0, h * 0.64, 0.016), (0, h * 0.80, 0.075)], 0.0042, 7, smooth=5), color='#26262a')
        tip, nx = np.array([0, h * 0.80, 0.075]), np.array([0, 0.08, 0.20])
        nx = nx / np.linalg.norm(nx)
        k.add('metal', lathe([(0.0055, 0), (0.0085, 0.006), (0.0085, 0.050), (0, 0.052)], 14).align(nx, tip), color='#4a4a4c')
        k.add('rubber', lathe([(0.011, 0.048), (0.0135, 0.058), (0.0130, 0.082), (0, 0.094)], 14, sharp=80).align(nx, tip), color='#1b1b1d')
        k.add('glow', torus(0.0098, 0.0020, 16, 6).move(y=0.047).align(nx, tip), color=(1.6, 0.12, 0.05), cull=False, crevice=0)


def _great_table(k: Kit, w, h, d) -> None:
    """Top of matched rays on a reeded plinth. Seats: north-west Finance, north-east Legal, south-west Sales, south-east you."""
    k.gap = 0.02
    N = 5.0                                              # exponent of the outline: between an ellipse and a box

    def edge(a, off=0.0):
        """Point of the outline in direction `a`, `off` metres further in."""
        A, B = w / 2 - off, d / 2 - off
        c_, s_ = math.cos(a), math.sin(a)
        q = (abs(c_ / A) ** N + abs(s_ / B) ** N) ** (-1 / N)
        return q * c_, q * s_

    # directions spread evenly along the rim, not by angle
    fine = np.linspace(0, TAU, 721)
    P = np.array([edge(a) for a in fine])
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    dirs = np.interp(np.linspace(0, L[-1], 121)[:-1], L, fine)
    ring_at = lambda off, y: [(edge(a, off)[0], y, -edge(a, off)[1]) for a in dirs]
    with k.frame(at=(0, k.y0, 0)):
        EB = 0.135
        # rim: ebonised, its underside cut back to a thin line
        k.add('walnut', loft([ring_at(0.16, h - 0.068), ring_at(0.012, h - 0.036), ring_at(0.0, h - 0.028), ring_at(0.0, h - 0.007), ring_at(0.002, h - 0.002), ring_at(0.007, h), ring_at(EB, h)], caps=False, sharp=28)._like(uv=None), color='#4a3a30', uv='box')
        k.add('brass', loft([ring_at(EB, h), ring_at(EB + 0.012, h)], caps=False)._like(uv=None), color=W, uv='box')
        # field: rays from the middle
        n = 32
        a_ = np.interp(np.linspace(0, L[-1], n + 1), L, fine)
        for i in range(n):
            m = (a_[i] + a_[i + 1]) / 2
            cols = []
            for a in (a_[i], m, a_[i + 1]):
                e = np.array(edge(a, EB + 0.012))
                cols.append(e)
            t = np.linspace(0, 1, 11)
            c_, s_ = math.cos(m), math.sin(m)
            rows = [[(float(q @ (c_, s_)) * u, 0.0, -float(q @ (-s_, c_)) * u) for q in cols] for u in t]
            g = sheet(rows)._like(uv=None)
            g = g if g.face_normals()[0][:, 1].mean() > 0 else g.flip()
            k.add('walnut', g, at=(0, h, 0), rot=(0, m / DEG, 0), color='#a38a78' if i % 2 else '#8a7262', grain='x', cull=False, crevice=0)
        # compass of brass and ebony in the middle, flush
        k.add('brass', disc(0.205, 48), at=(0, h + 0.0008, 0), color=W, uv='box', cull=False, crevice=0)
        k.add('gloss', disc(0.192, 48), at=(0, h + 0.0014, 0), color='#1c1714', uv='box', cull=False, crevice=0)
        with k.frame(at=(0, h + 0.002, 0), rot=(-90, 0, 0)):
            for i in range(8):
                a, R1 = i * 45, 0.150 if i % 2 == 0 else 0.092
                for s_, c in ((-1, W), (1, BRONZE)):
                    q = lambda r, b: (r * math.cos(b * DEG), r * math.sin(b * DEG), 0)
                    tri = [(0, 0, 0), q(0.034, a + 45 * s_), q(R1, a)]
                    g = Geo(tri, [[0, 1, 2]])
                    k.add('brass', g if g.face_normals()[0][0, 2] > 0 else g.flip(), color=c, uv='box', cull=False, crevice=0)
            for t, x, y in (('F', -0.170, 0), ('S', 0, 0.170), ('L', 0.170, 0), ('?', 0, -0.170)):
                text(k, t, 0.024, at=(x, y, 0.0004), color='#e8cf9a', slot='brass', weight=0.2)
        # a writing pad for everyone in the house colour, brass corners
        for x, z, col in ((-2.25, -0.46, '#1a4a38'), (2.25, -0.46, '#5e2019'), (-2.25, 0.46, '#93402c'), (2.25, 0.46, '#2a3a56')):
            s_ = 1 if z > 0 else -1
            with k.frame(at=(x, h, z), rot=(0, 0 if z > 0 else 180, 0)):
                k.add('leather', box(0.66, 0.0024, 0.42, 0.0008, 1).drop('ny'), at=(0, 0.0014, 0.02), color=col, uv='box', cull=False)
                for cx, cz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    k.add('brass', prism([(0, 0), (0.045, 0), (0, 0.045)], 0.0006).rot(x=-90).scale(-cx, 1, cz), at=(cx * 0.331, 0.0031, 0.02 + cz * 0.211), color=W, cull=False)
        # plinth: reeds around a long oval, brass at the foot, a dark gap under the top
        PW, PD, top = 5.34, 1.14, h - 0.062
        R = PD / 2
        per, st = [], (PW - PD)
        total = 2 * st + TAU * R
        reeds = int(total / 0.058)

        def on(u):
            """Point and outward normal of the oval at length u."""
            u %= total
            if u < st:
                return (-st / 2 + u, R), (0, 1)
            u -= st
            if u < math.pi * R:
                a = math.pi / 2 - u / R
                return (st / 2 + R * math.cos(a), R * math.sin(a)), (math.cos(a), math.sin(a))
            u -= math.pi * R
            if u < st:
                return (st / 2 - u, -R), (0, -1)
            u -= st
            a = -math.pi / 2 - u / R
            return (-st / 2 + R * math.cos(a), R * math.sin(a)), (math.cos(a), math.sin(a))

        def oval(off, wave=0.0):
            out = []
            for i in range(reeds):
                for f, z in ((0.02, 0.0), (0.22, 0.75), (0.5, 1.0), (0.78, 0.75)):
                    (x, y), (nx, ny) = on((i + f) * total / reeds)
                    o = off + wave * z
                    out.append((x + nx * o, y + ny * o))
            return out
        rings = [[(x, y, -z) for x, z in oval(-0.018, 0.018)] for y in np.linspace(0.055, top - 0.030, 5)]
        g = loft(rings, caps=False, sharp=25)._like(uv=None)
        k.add('walnut', g if (g.face_normals()[0] * np.array([1, 0, 1]) * (g.v[g.lv[np.concatenate([[0], np.cumsum(g.lt)[:-1]])]])).sum() > 0 else g.flip(), color='#b79c89', grain='y')
        smooth = lambda off, y: [(on(u)[0][0] + on(u)[1][0] * off, y, -(on(u)[0][1] + on(u)[1][1] * off)) for u in np.linspace(0, total, 97)[:-1]]
        for o0, y0_, y1_, slot, col in ((0.006, 0.0, 0.055, 'brass', W), (-0.050, top - 0.030, top + 0.02, 'paint', '#15110f')):
            g = loft([smooth(o0, y0_), smooth(o0, y1_ - 0.004), smooth(o0 - 0.004, y1_), smooth(o0 - 0.05, y1_)], caps=False, sharp=30)._like(uv=None)
            k.add(slot, g if (g.face_normals()[0] * np.array([1, 0, 1]) * (g.v[g.lv[np.concatenate([[0], np.cumsum(g.lt)[:-1]])]])).sum() > 0 else g.flip(), color=col, uv='box')
        # a line of light under the rim, so that the top floats
        g = loft([smooth(0.030, top - 0.004), smooth(0.042, top - 0.004)], caps=False)._like(uv=None)
        glow(k, g if g.face_normals()[0][0, 1] < 0 else g.flip(), 1.6)
        g = loft([smooth(0.026, top - 0.010), smooth(0.026, top + 0.012)], caps=False)._like(uv=None)
        k.add('paint', g, color='#15110f', uv='box', cull=False)


# ═════════════════════════════ 1098 meeting meter ═════════════════════════════

@landmark(1098, budget=25000)
def meeting_meter(k: Kit) -> None:
    w, h = k.w, k.h
    if w > 4:
        _great_table(k, w, h, k.d)
        return
    if w < 0.6:
        k.hangs = False
        _microphone(k, h, k.d)
        return
    k.gap = 0.03
    with k.frame(at=(0, 0, -k.d / 2)):
        k.add('walnut', frame(w, h, 0.060, 0.029, 0.005), color='#a9927f', grain='x')
        k.add('paint', board(w - 0.11, h - 0.11, 0.010, 0.001), color='#1c1f24')
        k.add('brass', frame(w - 0.118, h - 0.118, 0.012, 0.020, 0.003), color=W)

        def flaps(s, x0, y, fw, fh, col=CREAM, gap=0.008):
            """Split-flap characters; x0 = left edge."""
            x = x0
            cards, pins = [], []
            for ch in s:
                for q in (-1, 1):
                    cards.append(box(fw, fh / 2 - 0.0022, 0.0065, 0.004, 1, only='z').drop('nz').move(x + fw / 2, y + q * (fh / 4 + 0.0004), 0.0135))
                pins += [box(0.006, fh * 0.16, 0.0085, 0.001, 1).move(x + e, y, 0.0135) for e in (0.003, fw - 0.003)]
                if ch != ' ':
                    g = lettering(ch, fh * 0.70, 0.15, 0.2, wide=0.62)
                    for q in (-1, 1):
                        p = g.cut('y', q * 0.0016, -q)
                        k.add('paint', p.move(x + fw / 2, y, 0.0173 + 0.0002), color=col, uv='box', cull=False, crevice=0)
                x += fw + gap
            k.add('plastic', join(cards), color='#2b2f35', uv='box')
            k.add('metal', join(pins), color='#8b8f92')
            return x

        L = -w / 2 + 0.17
        r1, r2, r3 = h * 0.27, -h * 0.035, -h * 0.315
        H1 = h * 0.225
        text(k, 'THIS MEETING', 0.052, at=(L, r1 + 0.036, 0.010), color=CREAM, align='left', weight=0.15)
        text(k, 'HAS COST SO FAR', 0.034, at=(L, r1 - 0.045, 0.010), color='#b9a77f', align='left', weight=0.15)
        text(k, 'DECISIONS', 0.052, at=(L, r2 + 0.036, 0.010), color=CREAM, align='left', weight=0.15)
        text(k, 'TAKEN SINCE 1974', 0.034, at=(L, r2 - 0.045, 0.010), color='#b9a77f', align='left', weight=0.15)
        text(k, 'NEXT ITEM', 0.052, at=(L, r3 + 0.036, 0.010), color=CREAM, align='left', weight=0.15)
        text(k, 'ON THE AGENDA', 0.034, at=(L, r3 - 0.045, 0.010), color='#b9a77f', align='left', weight=0.15)
        X = L + 0.62                                      # the margin on the right is the one on the left
        fw = (w / 2 - 0.17 + 0.008 - X) / 12 - 0.008
        flaps('  1 284 306', X, r1, fw, H1)
        flaps('          0', X, r2, fw, H1, '#ff8d6b')
        flaps('THIS MEETING', X, r3, fw, H1)


# ═════════════════════════════ 1099 legal bench ═════════════════════════════

@landmark(1099, budget=25000)
def legal_bench(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent(OXBLOOD)
    k.gap = 0.03
    oak = '#b07f52'
    if d < 0.2 and w < 1.7:
        _overdoor(k, w, h, d, oak)
        return
    if d < 0.2:
        _pediment(k, w, h, d, oak)
        return
    top = 0.060
    BW, BD, BH = w - 0.20, d - 0.20, h - top
    with k.frame(at=(0, k.y0, 0)):
        k.add('oak', slab(w, top, d, 0.03, 0.006, (0.018, 0.022)), at=(0, h - top / 2, 0), color=oak, grain='x')
        k.add('brass', box(BW + 0.03, 0.012, BD + 0.03, 0.002, 1), at=(0, h - top - 0.006, 0), color=W)
        # leather let into the top in front of and beside the tray
        k.add('leather', box(w - 0.16, 0.002, d - 0.16, 0.03, 2, only='y').drop('ny'), at=(0, h + 0.0002, 0), color=col.shade(0.8), uv='box', cull=False)
        k.add('oak', box(BW + 0.02, 0.10, BD + 0.02, 0.008, 1), at=(0, 0.05, 0), color='#6d4a30', grain='x')
        FH = BH - 0.10 - 0.012

        def side(L, n):
            """Framed leather panels on the XY plane, front +Z, y from 0 to FH."""
            st = 0.075
            pw = (L - st) / n
            for y in (st / 2, FH - st / 2):
                k.add('oak', board(L, st, 0.030, 0.003), at=(0, y, 0), color=oak, grain='x')
            for i in range(n + 1):
                k.add('oak', board(st, FH - 2 * st, 0.0295, 0.003), at=(-L / 2 + st / 2 + i * pw, FH / 2, 0), color=oak, grain='y')
            for i in range(n):
                _leather(k, -L / 2 + st / 2 + (i + 0.5) * pw, FH / 2, pw - st, FH - 2 * st, col)

        for i, (L, n) in enumerate(((BW, 3), (BD, 3), (BW, 3), (BD, 3))):
            with k.frame(at=(0, 0.10, 0), rot=(0, 90 * i, 0)):
                off = (BD if i % 2 == 0 else BW) / 2 - 0.028
                with k.frame(at=(0, 0, off)):
                    if i == 0:
                        _bench_front(k, L, FH, col, oak)
                    else:
                        side(L, n)


def _pediment(k: Kit, w, h, d, oak) -> None:
    """Cornice, two raking halves and the section sign between them on a disc of oxblood."""
    k.gap = 0.05
    with k.frame(at=(0, k.y0, -d / 2)):
        k.add('oak', board(w - 0.08, 0.050, d * 0.62, 0.006), at=(0, 0.025, 0), color=oak, grain='x')
        for i in range(int((w - 0.2) / 0.075)):              # dentils
            k.add('oak', board(0.042, 0.034, d * 0.80, 0.004), at=(-w / 2 + 0.13 + i * 0.075, 0.069, 0), color='#c39465', grain='y')
        k.add('oak', board(w, 0.030, d, 0.008), at=(0, 0.103, 0), color=oak, grain='x')
        rise = h - 0.20
        for s in (-1, 1):
            lo, hi = (s * w / 2, 0.118), (s * 0.30, 0.118 + rise)
            for off, t, z in ((0.0, 0.055, d * 0.72), (0.055, 0.030, d * 0.96)):
                o = [(lo[0], lo[1] + off), (hi[0], hi[1] + off), (hi[0], hi[1] + off + t), (lo[0], lo[1] + off + t)]
                k.add('oak', prism(o, z, 0.005, 1).move(z=z / 2), color=oak if off else '#9c7048', grain='x')
            k.add('leather', prism([(s * w / 2 - s * 0.12, 0.118), (s * 0.30, 0.118), (s * 0.30, 0.118 + rise)], 0.014).move(z=0.007), color=OXBLOOD, uv='box')
            k.add('oak', lathe([(0.062, 0), (0.060, d * 0.8), (0.044, d * 0.92), (0.040, d * 0.86), (0, d * 0.86)], 28, sharp=30).rot(x=90), at=(s * 0.30, 0.118 + rise + 0.012, 0), color='#c39465')
        R = min(0.215, (h - 0.118) / 2 - 0.004)
        with k.frame(at=(0, 0.118 + R, 0)):
            k.add('brass', lathe([(R, 0), (R, d * 0.55), (R - 0.014, d * 0.66), (R - 0.030, d * 0.55), (0, d * 0.55)], 56, sharp=30).rot(x=90), color=W)
            k.add('leather', disc_z(R - 0.030, d * 0.55 + 0.001, 48), color=OXBLOOD, uv='box')
            paragraph(k, R * 1.42, at=(0, 0, d * 0.55 + 0.008))


def _overdoor(k: Kit, w, h, d, oak) -> None:
    """One panel in a deep frame, plain enough for the exit sign and the lamp of the lock."""
    k.gap = 0.05
    with k.frame(at=(0, 0, -d / 2)):
        k.add('oak', plane(w - 0.17, h - 0.17, 12, 6), at=(0, 0, 0.017), color='#a87748', grain='x', cull=False)
        k.add('oak', frame(w, h, 0.095, 0.030, 0.006), color=oak, grain='x')
        k.add('brass', frame(w - 0.170, h - 0.170, 0.012, 0.024, 0.002), color=OLD_GOLD)


def _leather(k: Kit, cx, cy, iw, ih, col) -> None:
    """Row of nails along the edge of a leather panel. The leather itself is part of the level (a solid 1 cm in front of
    z = 0): its light is stored in the lightmap, without the stains that light per corner leaves on large plain panels."""
    e = 0.016
    pts = [(cx + x, cy + s * (ih / 2 - e)) for s in (-1, 1) for x in along(-iw / 2 + e, iw / 2 - e, 0.042)]
    pts += [(cx + s * (iw / 2 - e), cy + y) for s in (-1, 1) for y in along(-ih / 2 + e + 0.042, ih / 2 - e - 0.042, 0.042)]
    rivets(k, pts, 0.0072, W, 'brass', 0.0105, 6)


def _bench_front(k: Kit, L, FH, col, oak) -> None:
    """Drawers in the middle (their labels are signs of the level: HERE, HERE, AND HERE), leather left and right."""
    st = 0.075
    pw = (L - st) / 3
    for y in (st / 2, FH - st / 2):
        k.add('oak', board(L, st, 0.030, 0.003), at=(0, y, 0), color=oak, grain='x')
    for i in range(4):
        k.add('oak', board(st, FH - 2 * st, 0.0295, 0.003), at=(-L / 2 + st / 2 + i * pw, FH / 2, 0), color=oak, grain='y')
    iw, ih = pw - st, FH - 2 * st
    for i in (0, 2):
        _leather(k, -L / 2 + st / 2 + (i + 0.5) * pw, FH / 2, iw, ih, col)
    dh = ih / 3
    for j in range(3):
        cy = st + ih - dh * (j + 0.5)
        k.add('oak', board(iw - 0.008, dh - 0.008, 0.024, 0.004), at=(0, cy, 0), color='#c39465', grain='x')
        with k.frame(at=(0, cy - 0.062, 0.024)):
            hw.bow_handle(k, 0.13, 0.026, 0.013, 0.006, slot='brass', color=W)
