"""Sofas and armchairs: tight-upholstered frames with loose, sewn cushions."""
from __future__ import annotations

import math

import numpy as np

from kit import *


def _welted_pad(k: Kit, slot, col, w, h, d, r, at, *, puff=0.008, res=0.08, wrinkle=0.0012, face='z', welt=0.0038, seed=0, dark=0.62) -> None:
    """Upholstered block with a piping cord round its front face (face='z') or its outer sides ('x')."""
    g = soft.pad(w - (2 * puff if face != 'n' else 0), h - puff, d - 2 * puff, r, puff=puff, res=res, wrinkle=wrinkle, seed=seed)
    k.add(slot, g, at=at, color=col, crevice=0.8)
    if welt and face != 'n':
        q = r * 0.3
        if face == 'z':
            c = soft.welt(w - 2 * puff - 2 * q, h - puff - 2 * q, r * 0.75, welt, z=d / 2 - puff - q)
        else:
            c = soft.welt(d - 2 * puff - 2 * q, h - puff - 2 * q, r * 0.75, welt, z=w / 2 - puff - q).rot(y=90)
        k.add(slot, c, at=at, color=col.shade(dark))


def _square_up(c: soft.Cushion, size: float, keep=0.3) -> soft.Cushion:
    """A filled square bag pulls its sides in and leaves four pointed ears: a star. Feathers push the sides out again:
    bring the outline most of the way back to a square with round corners (`keep` = share of the ears that stays)."""
    rim = c.seams[0]
    ang = np.arctan2(rim[:, 2], rim[:, 0])
    order = np.argsort(ang)
    a, r = ang[order], np.hypot(rim[:, 0], rim[:, 2])[order]
    a, r = np.concatenate([a - 2 * np.pi, a, a + 2 * np.pi]), np.tile(r, 3)
    half = size / 2

    def fn(p):
        th, rad = np.arctan2(p[:, 2], p[:, 0]), np.hypot(p[:, 0], p[:, 2])
        now = np.interp(th, a, r)
        want = half * 0.955 / (np.abs(np.cos(th)) ** 7 + np.abs(np.sin(th)) ** 7) ** (1 / 7)
        t = np.clip(rad / now, 0, 1.1)
        f = 1 + (want / now - 1) * (1 - keep) * t ** 2
        q = p.copy()
        q[:, 0] *= f
        q[:, 2] *= f
        return q
    return c.map(fn)


def throw_pillow(k: Kit, at, rot, size=0.42, slot='fabric', col=C.mustard, seed=1) -> None:
    c = soft.cushion(size, size * 0.34, size, res=size / 15, corner=0.03, pressure=3.0, pucker=0.05, slack=0.02, knife=True, bend=0.3, seed=seed % 3)
    c = _square_up(c, size)
    with k.frame(at=at, rot=rot):
        with k.frame(rot=(90, 0, 0)):
            k.add(slot, c.geo, color=col, crevice=0.8)
            k.add(slot, c.piping(0.0032, which='top'), color=lin(col).shade(0.6))


def blanket(k: Kit, x_out, x_in, y_top, y_out, y_in, z, width=0.36, col=C.off_white, stripe=C.mustard, r=0.05, seed=2) -> None:
    """Woven throw folded over an arm (section in the XY plane from outside over the top to the inside)."""
    s = 1 if x_out > x_in else -1
    e = 0.007
    path = fillet([(x_out + s * e, y_out, 0), (x_out + s * e, y_top + e, 0), (x_in - s * e, y_top + e, 0), (x_in - s * e, y_in, 0)], r, 4)
    # even steps
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    n = max(10, int(L[-1] / 0.032))
    P0 = np.stack([np.interp(np.linspace(0, L[-1], n + 1), L, path[:, i]) for i in range(3)], 1)
    rng = np.random.default_rng(seed)
    ph = rng.uniform(0, 6, 3)
    # woven bands: columns sit exactly on the stripe borders so the colours stay crisp
    us = [-0.5, -0.42, -0.38, -0.35, -0.25, -0.13, 0.0, 0.13, 0.25, 0.35, 0.38, 0.42, 0.5]
    m = len(us) - 1
    P = []
    for i, p in enumerate(P0):
        f = i / n
        hang = max(0.0, 1 - f / 0.3) + max(0.0, (f - 0.72) / 0.28) * 0.6
        nx = s if f < 0.35 else (-s if f > 0.7 else 0)
        row = []
        for j in range(m + 1):
            u = us[j]
            fold = 0.007 * hang * (math.sin(u * 15 + ph[0]) + 0.6 * math.sin(u * 27 + ph[1]) + 1.4) + 0.003
            row.append((p[0] + nx * fold, p[1] + 0.0015 * math.sin(u * 21 + f * 5) - 0.02 * (u * width + z) / 0.42 * min(1.0, max(0.0, 1 - abs(f - 0.5) * 3)), z + u * width * (1 - 0.05 * hang) + 0.012 * math.sin(f * 4 + ph[2])))
        P.append(row)
    P = np.array(P)
    if s < 0:
        P = P[:, ::-1]
    f, rim = moulded(P, 0.008, sharp=80, grain='rows')
    a, b = lin(col), lin(stripe)
    band = np.tile(np.arange(m), (len(P) - 1) * 2)  # face → column (front, then back)
    if s < 0:
        band = m - 1 - band
    on = np.isin(band, (1, 3, 8, 10))
    f = f.shade(soft=True)
    k.add('felt', f.keep_faces(~on), color=a)
    k.add('felt', f.keep_faces(on), color=b)
    k.add('felt', rim, color=a.shade(0.9))
    ends = P[0]
    fr = []
    for j in range(m * 3):
        t = j / (m * 3 - 1) * m
        i0 = min(m - 1, int(t))
        q = ends[i0] + (ends[i0 + 1] - ends[i0]) * (t - i0)
        dx, dz = rng.uniform(-0.004, 0.004, 2)
        fr.append(rod(q + np.array([0, 0.004, 0]), q + np.array([dx, -0.034 - rng.uniform(0, 0.012), dz]), 0.0019, 4))
    k.add('felt', join(fr), color=a.shade(0.92), cull=False, crevice=0.3)


def _seating(k: Kit, seats: int) -> None:
    w, h, d, v = k.w, k.h, k.d, k.v
    col = k.accent(C.teal_deep, '#c9654e', '#7b8590', C.navy, C.mustard)
    nordic = v % 2 == 0
    slot = ('boucle', 'fabric', 'fabric', 'velvet')[v % 4]
    leg = 0.135 if nordic else 0.075
    arm_w = min(0.13 if nordic else 0.175, w * 0.16)
    seat_h = min(0.46, max(0.36, h * 0.48))
    arm_h = min(0.63, h * 0.74)
    back_d = min(0.17, d * 0.2)
    cush = min(0.155, h * 0.17)
    inner = w - 2 * arm_w
    seat_d = d - back_d
    base_h = seat_h - cush - leg
    with k.frame(at=(0, k.y0, 0)):
        ax = w / 2 - arm_w / 2
        # frame
        if nordic:
            rail = 0.034
            rw, rd = w - 0.13, d - 0.12
            loop = [(-rw / 2, 0, -rd / 2), (rw / 2, 0, -rd / 2), (rw / 2, 0, rd / 2), (-rw / 2, 0, rd / 2)]
            k.add('walnut', sweep(rrect(0.045, rail, 0.004, 2), fillet(loop, 0.03, 4, closed=True), closed=True, up=(0, 1, 0)), at=(0, leg - rail / 2 + 0.002, 0))
            xs = [-rw / 2 + 0.035, rw / 2 - 0.035] + ([0.0] if w > 2.6 else [])
            for x in xs:
                for sz in (-1, 1):
                    with k.frame(at=(x, leg - rail + 0.001, sz * (rd / 2 - 0.035))):
                        hw.turned_leg(k, leg - rail, 0.0175, 0.0105, tilt=(0 if x == 0 else (9 if x > 0 else -9), sz * 9), seg=16)
        else:
            for x in ((-1, 1) if w <= 2.6 else (-1, 0, 1)):
                rx = x * (w / 2 - 0.13)
                rd = d - 0.1
                loop = [(rx, 0.006, -rd / 2), (rx, 0.006, rd / 2), (rx, leg - 0.006, rd / 2), (rx, leg - 0.006, -rd / 2)]
                k.add('paint', sweep(rrect(0.04, 0.012, 0.002, 2), fillet(loop, 0.012, 3, closed=True), closed=True, up=(0, 1, 0)), color='#1e2023')
                for sz in (-1, 1):
                    k.add('rubber', box(0.036, 0.004, 0.05), at=(rx, 0.0005, sz * (rd / 2 - 0.05)), color=C.rubber)
        body = leg + (0.002 if nordic else 0.0)
        # base, arms, back
        r = 0.045 if nordic else 0.024
        _welted_pad(k, slot, col, inner + 0.03, base_h, d - 0.03, 0.02, (0, body + base_h / 2, -0.005), face='n', seed=3, res=0.12)
        # sewn split line of the front border
        k.add(slot, tube([(-inner / 2, 0, 0), (inner / 2, 0, 0)], 0.0034, 6, smooth=0, caps=None), at=(0, body + 0.03, d / 2 - 0.0145), color=col.shade(0.62))
        for sx in (-1, 1):
            hh = arm_h - body
            if nordic:
                g = soft.pad(arm_w - 0.012, hh - 0.006, d - 0.012, 0.05, puff=0.006, res=0.075, wrinkle=0.0012, seed=5 + sx)

                def flare(p, sx=sx, hh=hh):
                    f = np.clip(p[:, 1] / hh + 0.5, 0, 1)
                    p[:, 0] -= sx * 0.018 * (1 - f) ** 1.5  # narrower foot, soft outward lean
                    p[:, 1] -= 0.02 * np.clip(p[:, 2] / (d / 2), -1, 1) * f  # slopes gently to the front
                    return p
                k.add(slot, g.deform(flare), at=(sx * ax, body + hh / 2 - 0.004, 0), color=col, crevice=0.8)
            else:
                _welted_pad(k, slot, col, arm_w, hh, d, r, (sx * ax, body + hh / 2, 0), seed=5 + sx, puff=0.006)
        bh = h - body
        g = soft.pad(inner + 0.02, bh - 0.006, back_d - 0.004, 0.045 if nordic else 0.03, puff=0.006, res=0.1, wrinkle=0.001, seed=9)
        k.add(slot, g, at=(0, body + bh / 2 - 0.002, -d / 2 + back_d / 2), color=col, crevice=0.8)
        # seat cushions: firm, slightly sat-in, never perfectly aligned
        gap = 0.004
        cw = inner / seats
        sd = seat_d - 0.012
        top = seat_h - cush
        for i in range(seats):
            cx = -inner / 2 + cw * (i + 0.5)
            use = k.r(0.006, 0.018)
            c = soft.foam(cw - gap, cush, sd, corner=0.045, crown=0.034, roll=0.1, bulge=0.007, wrinkle=0.0028, res=0.06, seed=i * 7 + v)
            c = c.map(soft.sit(use, cw, sd, cx=k.r(-0.03, 0.03), cz=-0.02))
            at = (cx, body + base_h + (seat_h - body - base_h) / 2, d / 2 - sd / 2 - k.r(0.002, 0.009))
            k.add(slot, c.geo, at=at, color=col, crevice=0.8)
            k.add(slot, c.piping(0.0042, step=0.05), at=at, color=col.shade(0.62))
        # back cushions: softer fill, leaning, resting on the seat
        bt = 0.17 if d > 0.7 else 0.1
        bch = h - seat_h - (0.03 if nordic else 0.05)
        lean = 11 if d > 0.7 else 5
        for i in range(seats):
            cx = -inner / 2 + cw * (i + 0.5)
            c = soft.cushion(round(cw - 0.01, 3), bt, round(bch, 3), res=0.046, corner=0.05, pressure=2.6, pucker=0.05, slack=0.03, bend=0.5, seed=i % 2 + 1)
            if i == 2:
                c = c.mirror('x')

            def settle(p):
                f = np.clip(p[:, 2] / bch + 0.5, 0, 1)  # 0 = top, 1 = bottom before the turn
                p[:, 1] *= 0.86 + 0.26 * f ** 1.5  # filling slides down
                return p
            c = c.map(settle).rot(x=90)
            with k.frame(at=(cx, seat_h - 0.012 + bch / 2, -d / 2 + back_d + bt * 0.5 + 0.012 + math.sin(math.radians(lean)) * bch * 0.42), rot=(-lean + k.r(-1.2, 1.2), k.r(-1.5, 1.5), k.r(-0.8, 0.8))):
                k.add(slot, c.geo, color=col, crevice=0.8)
                k.add(slot, c.piping(0.0042, step=0.05), color=col.shade(0.62))
        # throw pillows and a blanket
        pz = -d / 2 + back_d + bt + 0.10 + math.sin(math.radians(lean)) * 0.1
        if seats >= 2 and d > 0.7:
            a, b = pick(((C.mustard, '#d8cdb8'), ('#ddd3c1', '#2f3f55'), (C.coral, '#e4dccd'), ('#ddd3c1', C.mustard)), v)
            ps = min(0.42, h - seat_h - 0.02)
            throw_pillow(k, (-inner / 2 + ps * 0.55, seat_h + ps * 0.46, pz), (-20, 16, 7), ps, 'velvet' if slot != 'velvet' else 'boucle', a, v)
            if seats >= 3:
                throw_pillow(k, (inner / 2 - ps * 0.5, seat_h + ps * 0.42, pz + 0.005), (-22, -13, -5), ps * 0.9, 'fabric', b, v + 1)
            if nordic and d > 0.75:
                blanket(k, w / 2 - 0.006, w / 2 - arm_w, arm_h - 0.004, body + 0.12, seat_h + 0.015, d * 0.12, min(0.36, d * 0.4), C.off_white, a, r=0.05, seed=v)


@kind('sofa', budget=20500)  # the two 3 m sofas need 18–20k, usual sizes 11–17k
def sofa(k: Kit) -> None:
    """Even variants: walnut-railed Nordic sofa · odd: track-arm lounge sofa on steel runners. `color` = cover."""
    k.overflow[0] = 0.03  # the throw hangs over the outside of the right arm
    _seating(k, 3 if k.w > 1.7 else 2 if k.w > 1.1 else 1)


@kind('armchair', budget=11000)
def armchair(k: Kit) -> None:
    """Single-seat version of the sofas."""
    _seating(k, 1)
