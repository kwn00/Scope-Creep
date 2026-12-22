"""Office chairs. (Sofas and armchairs: upholstery.py)"""
from __future__ import annotations

import math

import numpy as np

from kit import *


def _superpt(a: float, e=0.32):
    c, s = math.cos(a), math.sin(a)
    return math.copysign(abs(c) ** e, c), math.copysign(abs(s) ** e, s)


def _hw(t: float, e=0.32) -> float:
    """Half width (0‥1) of the superellipse at height t = −1‥1."""
    n = 2 / e
    return max(0.0, 1 - abs(t) ** n) ** (1 / n)


def star_base(k: Kit, R: float, hub_y: float, slot: str, col, *, arms=5, r=0.027, thick=1.0, phase=0.3, swivel=True) -> None:
    """Five-star base: cast arms with an arched underside, casters at radius R. The hub is centred at hub_y."""
    tip = r * 1.95 + 0.004
    w0, w1 = 0.056 * thick, 0.036 * thick
    prof = []
    for t in (0.0, 0.12, 0.4, 0.75, 0.93, 1.0):
        x = 0.024 + (R - 0.024) * t
        yc = hub_y + (tip + 0.012 - hub_y) * (t ** 1.35)
        ww = w0 + (w1 - w0) * t
        hh = (0.042 - 0.02 * t ** 0.7) * thick
        if t == 1.0:
            ww, hh, x = ww * 0.62, hh * 0.55, x + 0.017
        prof.append([(x, yc + py * hh, -px * ww) for px, py in rrect(1, 1, 0.3, 3)])
    arm = loft(prof, sharp=38)
    for i in range(arms):
        a = 360 / arms * i + math.degrees(phase)
        with k.frame(rot=(0, a, 0)):
            k.add(slot, arm, color=col)
            k.add('plastic', cyl(0.0125, 0.012, seg=12, bevel=0.002), at=(R, tip - 0.001, 0), color=C.black)
            with k.frame(at=(R, 0, 0)):
                hw.caster(k, r, yaw=(k.r(0, 360) if swivel else 0) - a, stem=0.006)
    k.add(slot, lathe([(0.03, -0.03), (0.046, -0.03), (0.05, -0.02), (0.05, 0.012), (0.043, 0.024), (0.032, 0.028), (0.024, 0.028)], 24, sharp=30), at=(0, hub_y, 0), color=col)
    k.add('plastic', lathe([(0, -0.036), (0.022, -0.036), (0.03, -0.028)], 16), at=(0, hub_y, 0), color=C.black)


def gas_lift(k: Kit, y0: float, y1: float) -> None:
    """Telescopic shroud and chromed piston between hub (y0) and mechanism (y1)."""
    L = y1 - y0
    a = y0 + L * 0.42
    k.add('plastic', lathe([(0.029, 0), (0.029, L * 0.40), (0.0275, L * 0.42), (0.0245, L * 0.42)], 20, sharp=30), at=(0, y0, 0), color=C.black)
    k.add('plastic', lathe([(0.024, 0), (0.024, L * 0.24), (0.0225, L * 0.255), (0.014, L * 0.255)], 20, sharp=30), at=(0, a, 0), color=C.charcoal)
    k.add('chrome', cyl(0.0138, L * 0.4, seg=16, caps='none'), at=(0, y1 - L * 0.2, 0), color=C.steel)


def mechanism(k: Kit, y: float, w: float, d: float, col=C.black) -> None:
    """Synchro-tilt housing whose top is at y, with tension knob, paddles and bolts."""
    body = loft([[(px, -0.052 + 0.0, pz) for px, pz in rrect(w * 0.55, d * 0.55, 0.02, 3)],
                 [(px, -0.03, pz) for px, pz in rrect(w * 0.92, d * 0.9, 0.022, 3)],
                 [(px, 0.0, pz) for px, pz in rrect(w, d, 0.016, 3)]], sharp=40).flip()
    k.add('plastic', body, at=(0, y, 0), color=col)
    k.add('metal', box(w * 1.5, 0.004, 0.05, 0.0008, 1), at=(0, y + 0.002, d * 0.28), color='#565b62')
    k.add('metal', box(w * 1.5, 0.004, 0.05, 0.0008, 1), at=(0, y + 0.002, -d * 0.28), color='#565b62')
    for sx in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(sx * w * 0.66, y, sz * d * 0.28), rot=(90, 0, 0)):
                hw.screw(k, 0.0055, 'hex')
    # tension knob, ribbed
    n = 18
    pts = [((0.024 if i % 2 else 0.0225) * math.cos(TAU * i / n), (0.024 if i % 2 else 0.0225) * math.sin(TAU * i / n)) for i in range(n)]
    k.add('plastic', prism(pts, 0.02, 0.002, 1), at=(0, y - 0.034, d / 2 + 0.018), color=C.charcoal)
    # height and tilt paddles
    for sx, z, l in ((1, 0.035, 0.15), (-1, 0.02, 0.13)):
        path = catmull([(sx * w * 0.4, y - 0.022, z), (sx * (w / 2 + l * 0.45), y - 0.024, z + 0.006), (sx * (w / 2 + l), y - 0.034, z + 0.014)], 4)
        k.add('plastic', sweep(rrect(0.012, 0.007, 0.003, 2), path, scale=lambda t: 1 + 1.0 * t * t), color=col)


def _task_back(k: Kit, y0, y1, bw, z0, col, *, lumbar=0.03, lean=0.13, wrap=0.045):
    """Returns S(u, t) → point of the back surface (u, t in −1‥1), leaning back, with a lumbar curve."""
    bh = y1 - y0

    def S(u, t):
        f = (t + 1) / 2
        x = u * bw / 2 * (0.92 + 0.08 * math.sin(math.pi * min(1.0, f * 1.25)))
        z = z0 + lumbar * math.exp(-((f - 0.27) / 0.24) ** 2) - lean * bh * f - 0.05 * bh * f ** 3 + wrap * u * u
        return (x, y0 + bh * f, z)
    return S


def _arm_rest(k: Kit, ax, x_in, y_seat, y_top, z, s, col=C.black, post='plastic', postcol=C.black) -> None:
    """Height-adjustable arm: bracket from under the seat, outer sleeve, button, soft pad."""
    sx = 1 if ax > 0 else -1
    path = fillet([(x_in, y_seat - 0.012, z), (ax, y_seat - 0.012, z), (ax, y_top - 0.02, z)], 0.045, 5)
    k.add(post, sweep(rrect(0.052, 0.013, 0.005, 2), path, up=(0, 1, 0)), color=postcol)
    ys = y_seat + (y_top - y_seat) * 0.62
    k.add('plastic', loft([[(px, y, pz) for px, pz in rrect(ww, dd, 0.012, 3)] for y, ww, dd in ((-0.055, 0.026, 0.066), (-0.048, 0.03, 0.07), (0.05, 0.03, 0.066), (0.058, 0.024, 0.06))], sharp=35).flip(), at=(ax, ys, z), color=col)
    k.add('plastic', box(0.006, 0.016, 0.024, 0.0025, 2), at=(ax + sx * 0.0155, ys + 0.022, z), color=C.charcoal)
    k.add('plastic', box(0.05, 0.012, 0.1, 0.004, 2), at=(ax, y_top - 0.021, z), color=col)
    g = soft.pad(0.082 * min(1, s + 0.1), 0.024, 0.25 * s, 0.011, puff=0.001, res=0.03)

    def bend(p):
        f = p[:, 2] / (0.125 * s)
        p[:, 0] *= 1 - 0.16 * np.clip(-f, 0, 1) ** 2 - 0.05 * np.clip(f, 0, 1) ** 2
        p[:, 0] += -sx * 0.012 * np.clip(f, 0, 1) ** 2
        p[:, 1] -= 0.004 * (1 - np.clip(np.abs(p[:, 0]) / 0.041, 0, 1) ** 2) * (p[:, 1] > 0) + 0.006 * np.clip(f, 0, 1) ** 3
        return p
    k.add('rubber', g.deform(bend), at=(ax, y_top - 0.0065, z + 0.02 * s), color='#23262a')


def _seat(k: Kit, sw, sd, y_top, t, slot, col, pipe, *, corner=0.1, waterfall=0.04, dip=0.012, seed=1, channels=0, wrinkle=0.0012):
    """Foam seat with a waterfall front, side bolsters and a sit dip, on a black plastic pan. y_top = highest point."""
    c = soft.foam(sw, t, sd, corner=corner, crown=t * 0.34, roll=0.055, channels=channels, wrinkle=wrinkle, seed=seed)

    def form(p):
        z, x = p[:, 2], p[:, 0]
        p[:, 1] -= waterfall * np.clip((z - sd * 0.18) / (sd * 0.32), 0, 1.2) ** 2
        p[:, 1] += 0.012 * np.clip(np.abs(x) / (sw / 2), 0, 1) ** 2 - 0.012
        return p
    c = c.map(soft.sit(dip, sw, sd, cz=-0.02)).map(form)
    cy = y_top - c.geo.bounds()[1][1]
    k.add(slot, c.geo, at=(0, cy, 0), color=col, crevice=0.6)
    k.add(slot, c.piping(0.0036, which='top'), at=(0, cy, 0), color=pipe)
    pan = soft.pad(sw - 0.024, 0.03, sd - 0.024, 0.014, puff=0.0, res=0.05).deform(lambda p: _drop(p, sd, waterfall))
    k.add('plastic', pan.shade(sharp=50, soft=False), at=(0, cy - t / 2 - 0.006, 0), color=C.black)
    return cy - t / 2 - 0.021


def _drop(p, sd, waterfall):
    p[:, 1] -= waterfall * 0.8 * np.clip((p[:, 2] - sd * 0.18) / (sd * 0.32), 0, 1.2) ** 2
    return p


def _dims(k: Kit):
    s = min(k.w / 0.66, k.d / 0.66)  # plan scale
    v = min(1.12, k.h / 1.1)
    R = min(k.w, k.d) / 2 - 0.033
    return min(1.12, max(0.7, s)), v, R


def _mesh_chair(k: Kit) -> None:
    """Variant 0 — mesh back task chair on a polished aluminium base."""
    s, v, R = _dims(k)
    y0, top = k.y0, k.h / 2
    up = k.accent(C.charcoal, C.teal, C.navy, C.coral_deep)
    seat_y = 0.475 * v
    sw, sd = min(k.w - 0.13, 0.5 * s), min(k.d * 0.74, 0.48 * s)
    with k.frame(at=(0, y0, 0.0)):
        star_base(k, R, 0.115, 'chrome', '#c4c9cf')
        zs = 0.035 * s
        with k.frame(at=(0, 0, zs)):
            pan = _seat(k, sw, sd, seat_y, 0.066, 'fabric', up, up.shade(0.6), corner=0.1 * s, seed=3)
        mech = pan - 0.012
        gas_lift(k, 0.142, mech - 0.045)
        with k.frame(at=(0, 0, 0.005)):
            mechanism(k, mech, 0.15 * s, 0.22 * s)
        # back
        by0, by1 = seat_y + 0.055, top - y0 - 0.012
        bw = min(k.w - 0.12, 0.47 * s)
        z0 = zs - sd / 2 + 0.012
        S = _task_back(k, by0, by1, bw, z0, C.black)
        n = 44
        loop = []
        for i in range(n):
            u, t = _superpt(TAU * i / n)
            loop.append(S(u, t))
        k.add('plastic', sweep(ellipse(0.021, 0.026, 10), loop, closed=True, up=(0, 0, 1), sharp=80), color=C.black)
        rows, cols = 15, 11
        P = []
        for i in range(rows):
            t = -0.985 + 1.97 * i / (rows - 1)
            hwd = _hw(t) * 0.985
            P.append([S(-hwd + 2 * hwd * j / (cols - 1), t) for j in range(cols)])
        P = np.array(P)
        g = sheet(P, soft=True)
        for f in (g, g.flip()):
            k.add('mesh', f, color='#2b2e33', cull=False, crevice=0.4)
        # lumbar support behind the mesh
        L = [[S(-0.62 + 1.24 * j / 8, t) for j in range(9)] for t in np.linspace(-0.62, -0.38, 4)]
        L = np.array(L)
        L[..., 2] -= 0.016
        f, rim = moulded(L, 0.007)
        k.add('plastic', f, color=C.charcoal)
        k.add('plastic', rim, color=C.charcoal)
        # Y-spine: from the mechanism up to the frame
        lo, mid = S(0, -0.95), S(0, -0.32)
        base = [(0, mech - 0.02, -0.08), (0, mech - 0.022, z0 - 0.03), (0, by0 - 0.02, z0 - 0.056), (0, mid[1] - 0.02, mid[2] - 0.042)]
        k.add('plastic', sweep(rrect(0.062, 0.024, 0.009, 3), catmull(base, 6), up=(0, 1, 0), scale=lambda t: 1 - 0.28 * t), color=C.black)
        for sx in (-1, 1):
            a, b = S(sx * 0.98, -0.12), S(sx * 0.98, -0.3)
            path = catmull([(sx * 0.008, mid[1] - 0.05, mid[2] - 0.044), (sx * bw * 0.22, mid[1] + 0.01, mid[2] - 0.036), (sx * bw * 0.42, a[1] - 0.02, a[2] - 0.02), a], 6)
            k.add('plastic', sweep(rrect(0.034, 0.018, 0.007, 3), path, up=(0, 1, 0), scale=lambda t: 1 - 0.45 * t), color=C.black)
        with k.frame(at=(0, mid[1] - 0.045, mid[2] - 0.0555), rot=(7, 180, 0)):
            hw.bolts(k, [(0, -0.012), (0, 0.014)], 0.0045)
        arm_y = seat_y + 0.215 * v
        for sx in (-1, 1):
            _arm_rest(k, sx * min(sw / 2 + 0.036, k.w / 2 - 0.042), sx * sw * 0.2, pan + 0.006, arm_y, zs - 0.035, s)


def _pad_chair(k: Kit) -> None:
    """Variant 1 — fully upholstered operator chair, black nylon base."""
    s, v, R = _dims(k)
    y0, top = k.y0, k.h / 2
    up = k.accent(C.charcoal, C.teal, C.navy, C.coral_deep)
    seat_y = 0.475 * v
    sw, sd = min(k.w - 0.09, 0.5 * s), min(k.d * 0.78, 0.48 * s)
    arms = k.w > 0.6
    if arms:
        sw = min(sw, k.w - 0.14)
    with k.frame(at=(0, y0, 0.0)):
        star_base(k, R, 0.112, 'plastic', '#24272b', thick=1.12)
        zs = 0.035 * s
        with k.frame(at=(0, 0, zs)):
            pan = _seat(k, sw, sd, seat_y, 0.075, 'fabric', up, up.shade(0.55), corner=0.09 * s, seed=5)
        mech = pan - 0.012
        gas_lift(k, 0.14, mech - 0.045)
        with k.frame(at=(0, 0, 0.005)):
            mechanism(k, mech, 0.15 * s, 0.2 * s)
        # padded back: cushion bent onto the back curve, moulded outer shell
        by0, by1 = seat_y + 0.06, top - y0 - 0.006
        bh = by1 - by0
        bw = min(k.w - 0.1, 0.45 * s)
        z0 = zs - sd / 2 + 0.0
        S = _task_back(k, by0, by1, bw, z0, C.black, lumbar=0.034, lean=0.15, wrap=0.05)
        c = soft.foam(bw, 0.058, bh, corner=0.12 * s, crown=0.022, roll=0.06, seed=8).rot(x=90)

        def bend(p):
            f = np.clip(p[:, 1] / bh + 0.5, 0, 1)
            u = np.clip(p[:, 0] / (bw / 2), -1, 1)
            p[:, 0] *= 0.93 + 0.07 * np.sin(np.pi * np.minimum(1.0, f * 1.2))
            p[:, 2] += z0 + 0.034 * np.exp(-((f - 0.27) / 0.24) ** 2) - 0.15 * bh * f - 0.05 * bh * f ** 3 + 0.05 * u * u
            p[:, 1] += by0 + bh / 2
            return p
        c = c.map(bend)
        k.add('fabric', c.geo, color=up, crevice=0.6)
        k.add('fabric', c.piping(0.0036), color=up.shade(0.55))
        shell = soft.plate(bw - 0.01, bh - 0.01, 0.012, corner=0.115 * s).rot(x=90).map(bend).move(z=-0.028)
        k.add('plastic', shell.geo, color='#24272b')
        mid = S(0, -0.35)
        base = [(0, mech - 0.018, -0.06), (0, mech - 0.02, z0 - 0.03), (0, by0 - 0.03, z0 - 0.07), (0, mid[1], mid[2] - 0.046)]
        k.add('paint', sweep(rrect(0.05, 0.012, 0.004, 2), catmull(base, 6), up=(0, 1, 0)), color='#1c1e21')
        k.add('plastic', box(0.075, 0.085, 0.022, 0.008, 3).rot(x=-8), at=(0, mid[1] - 0.01, mid[2] - 0.05), color='#24272b')
        n = 14
        pts = [((0.021 if i % 2 else 0.0195) * math.cos(TAU * i / n), (0.021 if i % 2 else 0.0195) * math.sin(TAU * i / n)) for i in range(n)]
        k.add('plastic', prism(pts, 0.02, 0.002, 1).rot(x=-8), at=(0, mid[1] - 0.01, mid[2] - 0.07), color=C.charcoal)
        if arms:
            for sx in (-1, 1):
                _arm_rest(k, sx * min(sw / 2 + 0.036, k.w / 2 - 0.042), sx * sw * 0.2, pan + 0.006, seat_y + 0.2 * v, zs - 0.035, s)


def _leather_chair(k: Kit) -> None:
    """Variant 2 — high-back executive chair, channelled leather, polished loop arms."""
    s, v, R = _dims(k)
    y0, top = k.y0, k.h / 2
    up = k.accent(C.charcoal, C.teal, '#5a3a28', C.coral_deep)
    seat_y = 0.48 * v
    sw, sd = min(k.w - 0.14, 0.52 * s), min(k.d * 0.76, 0.5 * s)
    with k.frame(at=(0, y0, 0.0)):
        star_base(k, R, 0.118, 'chrome', '#c9ced4', thick=0.94)
        zs = 0.035 * s
        with k.frame(at=(0, 0, zs)):
            pan = _seat(k, sw, sd, seat_y, 0.085, 'leather', up, up.shade(0.7), corner=0.07 * s, seed=11, channels=5, wrinkle=0.002)
        mech = pan - 0.012
        gas_lift(k, 0.145, mech - 0.045)
        with k.frame(at=(0, 0, 0.005)):
            mechanism(k, mech, 0.16 * s, 0.22 * s, '#2a2d31')
        by0, by1 = seat_y + 0.02, top - y0 - 0.004
        bh = by1 - by0
        bw = min(k.w - 0.13, 0.5 * s)
        z0 = zs - sd / 2 + 0.03
        c = soft.foam(bw, 0.07, bh, corner=0.08 * s, crown=0.024, roll=0.05, channels=8, wrinkle=0.002, bottom=True, seed=12).rot(x=90)

        def bend(p):
            f = np.clip(p[:, 1] / bh + 0.5, 0, 1)
            u = np.clip(p[:, 0] / (bw / 2), -1, 1)
            p[:, 2] += z0 + 0.04 * np.exp(-((f - 0.25) / 0.2) ** 2) - 0.13 * bh * f - 0.05 * bh * f ** 3 + 0.03 * np.exp(-((f - 0.93) / 0.1) ** 2) + 0.045 * u * u
            p[:, 0] *= 1 - 0.1 * np.clip((f - 0.75) / 0.25, 0, 1) ** 2
            p[:, 1] += by0 + bh / 2
            return p
        flat = c.geo.v.copy()
        c = c.map(bend)
        k.add('leather', c.geo, color=up, crevice=0.6)
        k.add('leather', c.piping(0.004), color=up.shade(0.7))
        # brushed spine bar and loop arms

        def skin(f):  # rear surface of the back at height f on the centre line: flat cushion → same bend
            y = (f - 0.5) * bh
            m = (np.abs(flat[:, 0]) < 0.07) & (np.abs(flat[:, 1] - y) < 0.07)
            return float(bend(np.array([[0.0, y, flat[m, 2].min()]]))[0, 2])
        y_lo, y_hi = by0 + bh * 0.2, by0 + bh * 0.44
        path = [(0, mech - 0.02, -0.05), (0, mech - 0.022, z0 - 0.05), (0, by0 + 0.02, skin(0.2) - 0.03), (0, y_lo + 0.03, skin(0.24) - 0.012), (0, y_hi, skin(0.44) - 0.003)]
        k.add('chrome', sweep(rrect(0.07, 0.012, 0.003, 1), catmull(path, 4), up=(0, 1, 0)), color='#c9ced4')
        with k.frame(at=(0, y_hi - 0.03, skin(0.41) - 0.0105), rot=(6, 180, 0)):
            hw.bolts(k, [(-0.018, 0), (0.018, 0)], 0.0045)
        for sx in (-1, 1):
            ax = sx * min(sw / 2 + 0.03, k.w / 2 - 0.03)
            ay = seat_y + 0.2 * v
            zf, zb = zs + sd * 0.24, zs - sd * 0.36
            loop = fillet([(sx * sw * 0.3, pan - 0.001, zs + 0.02), (ax, pan - 0.001, zf - 0.05), (ax, ay, zf), (ax, ay, zb - 0.02), (sx * (bw / 2 - 0.012), ay + 0.022, z0 + 0.03 - 0.13 * (ay - by0))], 0.045, 6)
            k.add('chrome', sweep(rrect(0.036, 0.011, 0.004, 2), loop, up=(0, 1, 0)), color='#c9ced4')
            arm = soft.pad(0.056, 0.024, abs(zf - zb) * 0.86, 0.01, puff=0.002, res=0.04)
            k.add('leather', arm, at=(ax, ay + 0.0145, (zf + zb) / 2 + 0.012), color=up.shade(0.9))


def _shell_chair(k: Kit) -> None:
    """Variant 3 — moulded walnut shell with a loose seat pad."""
    s, v, R = _dims(k)
    y0, top = k.y0, k.h / 2
    up = k.accent(C.charcoal, C.teal, C.navy, C.coral_deep)
    seat_y = 0.47 * v
    W = min(k.w - 0.04, 0.54 * s)
    D = min(k.d - 0.06, 0.52 * s)
    back = top - y0 - 0.006 - seat_y
    # centre line from the front lip to the top of the back: (z, y, half width, side lift)
    line = np.array([(0.50, -0.070, 0.30, 0.0), (0.495, -0.052, 0.40, 0.0), (0.46, -0.024, 0.455, 0.0), (0.36, -0.002, 0.485, 0.004), (0.12, -0.008, 0.5, 0.014), (-0.12, -0.014, 0.495, 0.032), (-0.30, 0.006, 0.475, 0.045), (-0.385, 0.075, 0.455, 0.042), (-0.415, 0.19, 0.438, 0.028),
                     (-0.43, 0.36, 0.44, 0.02), (-0.465, 0.6, 0.45, 0.026), (-0.515, 0.84, 0.425, 0.028), (-0.542, 0.95, 0.37, 0.02), (-0.552, 0.985, 0.31, 0.014), (-0.556, 1.0, 0.24, 0.008)])
    ys = np.array([y * 0.45 if y < 0 else y * (0.45 + (back - 0.45) * min(1.0, y / 0.36)) for y in line[:, 1]])
    c4 = np.stack([line[:, 0] * D + 0.03, seat_y - 0.012 + ys, line[:, 2] * W, line[:, 3]], 1)
    per = 3
    t0 = np.arange(len(line))
    tt = np.linspace(0, len(line) - 1, (len(line) - 1) * per + 1)
    from scipy.interpolate import PchipInterpolator
    pts = PchipInterpolator(t0, c4, axis=0)(tt)
    dirs = np.gradient(pts[:, :2], axis=0)
    dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    P = []
    for (z, y, hw_, lift), (dz, dy) in zip(pts, dirs):
        nz, ny = dy, -dz  # towards the sitter
        P.append([(u * hw_, y + ny * lift * u * u * 1.6, z + nz * lift * u * u * 1.6) for u in np.linspace(-1, 1, 13)])
    P = np.array(P)
    with k.frame(at=(0, y0, 0)):
        f, rim = moulded(P, 0.011, grain='rows')
        k.add('walnut', f)
        k.add('ply', rim)
        # pad follows the shell
        from scipy.interpolate import LinearNDInterpolator
        q = P[per:7 * per].reshape(-1, 3)
        surf = LinearNDInterpolator(q[:, [0, 2]], q[:, 1])
        c = soft.foam(W * 0.84, 0.03, D * 0.68, corner=0.07 * s, crown=0.013, roll=0.035, bulge=0.002, seed=21)

        def lay(p):
            z = p[:, 2] + 0.045 + 0.06 * D
            y = surf(p[:, 0], z)
            p[:, 1] += np.where(np.isnan(y), np.nanmean(y), y) + 0.0155
            p[:, 2] = z
            return p
        c = c.map(lay)
        k.add('fabric', c.geo, color=up, crevice=0.6)
        k.add('fabric', c.piping(0.003), color=up.shade(0.6))
        under = seat_y - 0.03
        star_base(k, R, 0.105, 'paint', '#1f2226', thick=0.82, r=0.025)
        k.add('chrome', cyl(0.0138, under - 0.15, seg=16, caps='none'), at=(0, 0.13 + (under - 0.15) / 2, 0), color=C.steel)
        k.add('paint', lathe([(0.031, 0), (0.031, 0.1), (0.024, 0.115), (0.015, 0.115)], 20, sharp=30), at=(0, 0.13, 0), color='#1f2226')
        k.add('paint', box(0.2 * s, 0.01, 0.2 * s, 0.003, 2, only='y'), at=(0, under - 0.012, 0.0), color='#1f2226')
        k.add('plastic', cyl(0.05, 0.03, 0.062, 20, bevel=0.004), at=(0, under - 0.032, 0), color=C.black)
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * 0.082 * s, under - 0.0172, sz * 0.082 * s), rot=(90, 0, 0)):
                    hw.screw(k, 0.0055)
        path = catmull([(0.03, under - 0.03, 0.03), (0.12, under - 0.032, 0.05), (0.18, under - 0.04, 0.06)], 4)
        k.add('plastic', sweep(rrect(0.012, 0.006, 0.0025, 2), path, scale=lambda t: 1 + t * t), color=C.black)


@kind('officeChair', budget=17500)  # the leather one; the others 9–15k
def office_chair(k: Kit) -> None:
    """0 = mesh task chair · 1 = upholstered operator chair · 2 = leather executive · 3 = walnut shell. `color` = upholstery."""
    k.gap = 0.07  # the star base and the seat front keep clear of the box
    (_mesh_chair, _pad_chair, _leather_chair, _shell_chair)[k.v % 4](k)
    # shallow boxes: sit the back up until it stays inside (linear shear above the seat, a few degrees at most)
    lim, ys = -k.d / 2 + 0.002, k.y0 + 0.45 * k.h
    lean = 0.0
    for p in k.parts:
        f = np.clip((p.P[:, 1] - ys) / (k.h / 2 - ys), 0, 1)
        m = f > 0.35
        if m.any():
            lean = max(lean, float(((lim - p.P[m, 2]) / f[m]).max()))
    if lean > 0:
        for p in k.parts:
            p.P[:, 2] += min(lean, 0.06) * np.clip((p.P[:, 1] - ys) / (k.h / 2 - ys), 0, 1)
    k.tuck(*{p.slot for p in k.parts}, soft=0.12)
