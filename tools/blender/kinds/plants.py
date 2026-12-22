"""Large potted plants."""
from __future__ import annotations

import math

import numpy as np

from kit import *

#: multiplier on the cork texture that turns it into grey-brown bark
BARK = (0.62, 0.74, 0.95)
GREENS = ('#3b7330', '#2f6529', '#4a8238', '#2a5b2c', '#58893c')


def _green(k: Kit, base: str, amount=0.16) -> Color:
    c = lin(base)
    s = 1 + k.r(-amount, amount)
    return c.mul(s * (1 + k.r(-0.10, 0.14)), s, s * (1 + k.r(-0.12, 0.06)))


def _limit(yaw_deg, px, pz, reach, R):
    """Scale factor so that a blade of horizontal `reach` from (px, pz) stays inside the radius R."""
    a = math.radians(yaw_deg)
    dx, dz = math.sin(a), math.cos(a)
    b = px * dx + pz * dz
    c = px * px + pz * pz - R * R
    lim = -b + math.sqrt(max(0.0, b * b - c))
    return min(1.0, max(0.25, lim / max(reach, 1e-6)))


def fiddle_fig(k: Kit, y_soil, top, R, trunks=2) -> None:
    """Fiddle-leaf fig: woody stems, big stiff violin leaves in a loose spiral, smaller and lighter at the tip."""
    H = top - y_soil
    sk = min(1.6, max(0.62, H / 1.5))
    for t in range(trunks):
        a = t * 2.5 + k.r(0, 6.28)
        lean = R * (0.10 + 0.17 * t)
        th = H * (0.90 - 0.24 * t) - 0.12 * sk
        kink = k.r(-0.02, 0.02) * sk
        P = catmull([(math.cos(a) * 0.03, y_soil - 0.03, math.sin(a) * 0.03), (math.cos(a) * lean * 0.35 + kink, y_soil + th * 0.33, math.sin(a) * lean * 0.35), (math.cos(a) * lean * 0.8, y_soil + th * 0.7, math.sin(a) * lean * 0.8 + kink), (math.cos(a) * lean, y_soil + th, math.sin(a) * lean)], 5)
        k.add('cork', foliage.trunk(P, 0.0165 * sk ** 0.7 * (1 - 0.2 * t), 0.006 * sk ** 0.7, seg=8, smooth=0, seed=t + k.v), color=BARK, grain='y')
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        n = int((30 if t == 0 else 19) * (1.0 if H < 2.2 else 1.35))
        yaw = k.r(0, 360)
        for i in range(n):
            u = i / (n - 1)
            f = 0.30 + 0.70 * u ** 0.85
            p = np.array([np.interp(f * L[-1], L, P[:, c]) for c in range(3)])
            yaw += 137.5 + k.r(-14, 14)
            size = (0.34 - 0.15 * u ** 1.6) * sk * k.r(0.85, 1.12)
            pitch = 8 + 58 * u ** 1.8 + k.r(-10, 10)
            petiole = 0.055 * sk * (1.1 - 0.5 * u)
            reach = (petiole + size * 0.93) * math.cos(math.radians(pitch * 0.75))
            s = _limit(yaw, p[0], p[2], reach, R - 0.004)
            size *= s
            ya, pi_ = math.radians(yaw), math.radians(pitch + 18)
            q = p + petiole * np.array([math.sin(ya) * math.cos(pi_), math.sin(pi_), math.cos(ya) * math.cos(pi_)])
            room = top - 0.004 - q[1]
            if room < size * math.sin(math.radians(max(0, pitch))):
                pitch = math.degrees(math.asin(max(0.0, min(1.0, room / size)))) * 0.9
            k.add('paint', foliage.stem([p, (p + q) / 2 + (0, 0.004, 0), q], 0.0042 * sk ** 0.5, 0.003 * sk ** 0.5, 5, 2), color='#6d8a45', cull=False, crevice=0.4)
            g = foliage.leaf(size, size * 0.60, 'fiddle', fold=k.r(7, 15), droop=k.r(26, 62) * (1 - 0.4 * u), curl=k.r(0, 14), wave=0.022, segs=9, half=2, seed=i + 40 * t)
            k.add('leaf', foliage.place(g, q, yaw, pitch, k.r(-16, 16)), uv='keep', color=_green(k, '#6f9d3f' if u > 0.93 else GREENS[i % 4]), cull=False, crevice=0.7)


def monstera(k: Kit, y_soil, top, R) -> None:
    """Swiss-cheese plant: long arching petioles from the centre, slit leaves hanging off their ends, a mossy pole."""
    H = top - y_soil
    sk = min(1.5, max(0.6, H / 1.35))
    pole = H * 0.62
    k.add('cork', foliage.trunk([(0, y_soil - 0.02, 0), (0.004, y_soil + pole * 0.5, 0), (0, y_soil + pole, 0)], 0.021 * sk, 0.019 * sk, seg=9, rough=0.3, smooth=5), color=(0.42, 0.44, 0.5), grain='y')
    n = 21 if H < 1.8 else 28
    yaw = k.r(0, 360)
    for i in range(n):
        u = i / (n - 1)
        yaw += 137.5 + k.r(-18, 18)
        ya = math.radians(yaw)
        y0 = y_soil + pole * (0.04 + 0.92 * u)
        size = (0.36 - 0.10 * abs(u - 0.45)) * sk * k.r(0.8, 1.08)
        out = (R * 0.98 - size * 0.62) * k.r(0.62, 1.0) * (1.0 - 0.42 * u)
        out = max(0.04, out)
        rise = min(top - 0.03 - y0, (0.16 + 0.30 * k.r()) * sk * (0.75 + 0.6 * u))
        A = np.array([0.018 * math.sin(ya), y0, 0.018 * math.cos(ya)])
        B = np.array([out * math.sin(ya), y0 + rise, out * math.cos(ya)])
        M = A * 0.45 + B * 0.55 + (0, rise * 0.30, 0)
        M[1] = min(M[1], top - 0.02)
        k.add('paint', foliage.stem([A, M, B], 0.0068 * sk ** 0.6, 0.0040 * sk ** 0.6, 6, 4), color='#4f7a35', cull=False, crevice=0.4)
        tilt = -k.r(14, 46)
        size *= _limit(yaw, B[0], B[2], size * 0.9, R - 0.004)
        g = foliage.split_leaf(size, size * 0.92, cuts=5 if size > 0.24 else 4, depth=k.r(0.52, 0.66), fold=k.r(6, 14), droop=k.r(18, 48), seed=i)
        k.add('leaf', foliage.place(g, B, yaw + k.r(-24, 24), tilt, k.r(-14, 14)), uv='keep', color=_green(k, GREENS[(i * 3) % 5] if u < 0.9 else '#7aa845'), cull=False, crevice=0.7)
    # aerial roots
    for i in range(4):
        a = k.r(0, 6.28)
        y1 = y_soil + pole * k.r(0.2, 0.6)
        rr = R * 0.22
        k.add('cork', foliage.stem([(0.02 * math.cos(a), y1, 0.02 * math.sin(a)), (rr * 0.7 * math.cos(a), y1 * 0.6 + y_soil * 0.4, rr * 0.7 * math.sin(a)), (rr * 0.8 * math.cos(a + 0.2), y_soil + 0.0, rr * 0.8 * math.sin(a + 0.2))], 0.0036, 0.0022, 5, 4), color=(0.5, 0.52, 0.55), cull=False)


def canopy_tree(k: Kit, y_soil, top, R) -> None:
    """Indoor tree on one bare trunk: forking limbs, fine twigs and a cloud of small glossy leaves."""
    H = top - y_soil
    sk = H / 1.5
    r0 = 0.02 * min(2.2, sk) ** 0.8
    fork = y_soil + H * 0.44
    a0 = k.r(0, 6.28)
    b = 0.04 * sk
    T = catmull([(0, y_soil - 0.03, 0), (b * 0.7 * math.cos(a0), y_soil + H * 0.16, b * 0.7 * math.sin(a0)), (-b * 0.3 * math.cos(a0), y_soil + H * 0.31, b * 0.3), (0, fork, 0)], 6)
    k.add('cork', foliage.trunk(T, r0, r0 * 0.72, seg=10, smooth=0, rough=0.10, seed=k.v), color=BARK, grain='y')
    cy, ry = fork + (top - fork) * 0.50, (top - fork) * 0.50
    tips = []
    limbs = 6 if H < 2.4 else 9
    for i in range(limbs):
        a = TAU * i / limbs + k.r(-0.3, 0.3)
        e = k.r(0.1, 0.95)
        E_ = np.array([math.cos(a) * R * 0.62 * math.cos(e), cy + ry * 0.62 * math.sin(e) - ry * 0.12, math.sin(a) * R * 0.62 * math.cos(e)])
        if i == 0:  # the leader keeps the crown from parting in the middle
            E_ = np.array([0.02 * sk, cy + ry * 0.72, -0.015 * sk])
        S = np.array([0, fork - H * 0.10 * (i % 3) / 2 * k.r(0.6, 1), 0]) + (np.array(T[np.abs(T[:, 1] - (fork - H * 0.05)).argmin()]) * (1, 0, 1)) * 0.6 * (i % 3) / 2
        M = S * 0.5 + E_ * 0.5 + (k.r(-0.03, 0.03) * sk, 0.05 * sk, k.r(-0.03, 0.03) * sk)
        k.add('cork', foliage.stem([S, M, E_], r0 * 0.5, r0 * 0.16, 6, 4), color=BARK, cull=False)
        tips += [(E_, a), ((M + E_) / 2, a + k.r(-0.5, 0.5))]
        for j in range(3):
            aa = a + (j - 1) * 0.8 + k.r(-0.2, 0.2)
            F_ = M * 0.35 + E_ * 0.65 + np.array([math.cos(aa) * R * 0.30, k.r(-0.10, 0.26) * ry, math.sin(aa) * R * 0.30])
            k.add('cork', foliage.stem([M * 0.4 + E_ * 0.6, (E_ + F_) / 2 + (0, 0.02 * sk, 0), F_], r0 * 0.2, r0 * 0.09, 5, 3), color='#7d8a55', cull=False)
            tips += [(F_, aa), ((E_ + F_) / 2, aa)]
    total = int(480 if H < 2.4 else 760)
    ls = 0.085 * min(1.9, sk ** 0.75)
    proto = [foliage.leaf(1, 0.42, 'ovate', fold=16, droop=d_, curl=8, segs=4, half=1, seed=s) for s, d_ in enumerate((18, 34, 52, 26))]
    batch: dict[int, list] = {}
    for i in range(total):
        t, a = tips[i % len(tips)]
        d_ = np.array([k.r(-1, 1), k.r(-0.75, 0.9), k.r(-1, 1)])
        p = np.array(t) + d_ * np.array([R * 0.36, ry * 0.46, R * 0.36]) + (0, ry * 0.10, 0)
        # keep inside the crown ellipsoid
        q = np.array([p[0] / (R - ls * 0.75), (p[1] - cy) / (ry - ls * 0.1), p[2] / (R - ls * 0.75)])
        l = np.linalg.norm(q)
        if l > 1:
            p = np.array([p[0] / l, cy + (p[1] - cy) / l, p[2] / l]) if l < 1.5 else np.array([p[0] / l * 0.8, cy + (p[1] - cy) / l * 0.8, p[2] / l * 0.8])
        yaw = math.degrees(math.atan2(p[0], p[2])) + k.r(-75, 75)
        g = proto[i % 4].scale(ls * k.r(0.75, 1.2))
        up = (p[1] - cy) / ry
        g = foliage.place(g, p, yaw, 22 * up + k.r(-42, 22), k.r(-30, 30))
        batch.setdefault(i % 14, []).append(g)
    for i, gs in batch.items():
        k.add('leaf', join(gs), uv='keep', color=_green(k, GREENS[i % 5], 0.2), cull=False, crevice=0)


def palm(k: Kit, y_soil, top, R) -> None:
    """Areca palm: a clump of canes, arching fronds with two rows of narrow leaflets."""
    H = top - y_soil
    sk = min(1.8, H / 1.45)
    n = 15 if H < 2.2 else 20
    yaw = k.r(0, 360)
    for i in range(n):
        u = i / (n - 1)
        yaw += 137.5 + k.r(-12, 12)
        ya = math.radians(yaw)
        base = np.array([math.sin(ya) * R * 0.10 * (1 - 0.5 * u), y_soil - 0.02, math.cos(ya) * R * 0.10 * (1 - 0.5 * u)])
        reach = R * (0.93 - 0.52 * u) * k.r(0.86, 1.0)
        apex = y_soil + H * (0.58 + 0.42 * u ** 0.7) * k.r(0.94, 1.0) - 0.02
        tipy = apex - H * (0.24 - 0.20 * u)
        dirv = np.array([math.sin(ya), 0, math.cos(ya)])
        P = catmull([base, base + dirv * reach * 0.08 + (0, (apex - y_soil) * 0.5, 0), dirv * reach * 0.42 + (0, apex, 0), dirv * reach * 0.80 + (0, (apex + tipy) / 2 + 0.02, 0), dirv * reach + (0, tipy, 0)], 6)
        P[:, 1] = np.minimum(P[:, 1], top - 0.006)
        k.add('paint', foliage.stem(P[::1], 0.0068 * sk ** 0.6, 0.0016, 6, 0), color='#94993f' if i % 3 else '#7c9340', cull=False, crevice=0.4)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        m = 17
        gs = []
        for j in range(m):
            f = 0.42 + 0.575 * j / (m - 1)
            p = np.array([np.interp(f * L[-1], L, P[:, c]) for c in range(3)])
            p2 = np.array([np.interp(min(1, f + 0.02) * L[-1], L, P[:, c]) for c in range(3)])
            slope = math.degrees(math.atan2(p2[1] - p[1], math.hypot(p2[0] - p[0], p2[2] - p[2]) + 1e-9))
            ll = (0.30 * math.sin(math.pi * min(1.0, 0.16 + 0.80 * (j + 1) / m)) + 0.05) * sk * k.r(0.9, 1.08)
            for s in (-1, 1):
                aa = 58 - 34 * j / m
                g = foliage.leaf(ll, 0.030 * sk ** 0.7, 'strap', fold=26, droop=k.r(28, 60), curl=6, segs=4, half=1, seed=j)
                g = g.rot(y=s * aa).rot(x=-slope * 0.85 - 10, z=0)
                q = p
                g = g.rot(y=yaw).move(*q)
                lo, hi = g.bounds()
                gs.append(g)
        g = join(gs)
        # tuck strays back inside the box
        rr = np.linalg.norm(g.v[:, [0, 2]], axis=1)
        f = np.minimum(1, (R - 0.003) / np.maximum(rr, 1e-6))
        g = g.deform(lambda p, f=f: np.stack([p[:, 0] * f, np.minimum(p[:, 1], top - 0.002), p[:, 2] * f], 1))
        k.add('leaf', g, uv='keep', color=_green(k, ('#4b8a35', '#5f9a3c', '#3f7c33')[i % 3]), cull=False, crevice=0)


@kind('tallPlant', budget=25000)
def tall_plant(k: Kit) -> None:
    """0 fiddle-leaf fig (ceramic) · 1 monstera (basket) · 2 small tree (fluted concrete) · 3 areca palm (basket).
    `color` tints the pot (0, 2)."""
    w, h, d, v = k.w, k.h, k.d, k.v
    R = min(w, d) / 2
    k.gap = 0.3  # a plant is not a box
    s = v % 4
    if h > 3 and s in (0, 1):
        s = 2  # atrium sizes read as trees
    r = min(R * (0.52 if s in (1, 3) else 0.50), 0.24 * max(1.0, h / 2.4))
    ph = min(h * 0.25, r * (1.55 if s != 2 else 1.4))
    ex, ez = w / 2 / R, d / 2 / R
    with k.frame(at=(0, k.y0, 0)):
        if s == 0:
            y = foliage.pot(k, r, ph, 'ceramic', k.accent(C.white, C.charcoal, '#d9cbb2'))
        elif s == 2:
            y = foliage.pot(k, r, ph, 'fluted', k.accent('#c9c2b6', C.charcoal, '#cdbfa8'))
        else:
            y = foliage.pot(k, r, ph, 'basket', '#c9a77a')
        foliage.soil(k, r * 0.9, y, seed=v)
        with k.frame(m3=np.diag([ex, 1.0, ez])) if max(ex, ez) > 1.02 else k.frame():
            (fiddle_fig, monstera, canopy_tree, palm)[s](k, y, h, R)
    k.tuck('leaf')
