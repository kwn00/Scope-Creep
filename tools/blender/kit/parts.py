"""Hardware and joinery every family of kinds shares. All functions take the Kit first and build around the
CURRENT FRAME origin (see Kit.frame), front = +Z, sitting on y = 0 where that makes sense.

    with k.frame(at=(x, y, z), rot=(0, 90, 0)):
        bar_handle(k, 0.16)
"""
from __future__ import annotations

import math

import numpy as np

from .color import C, Col, Color, grey, lin
from .core import Kit
from .geo import (DEG, TAU, Geo, arc_pts, bar, box, catmull, cyl, disc, ellipse, fillet, join, lathe, plane, prism, rod, round_poly, rrect, sphere, sweep, torus, tube)

STEEL = '#c9ced4'
ZINC = '#aeb4ba'


# ───────────────────────────── fasteners ─────────────────────────────

def screw(k: Kit, r=0.004, head='pan', color: Col = ZINC, slot='metal') -> None:
    """Screw head on the XY plane facing +Z: 'pan' (hex socket button head), 'flat' (countersunk), 'hex'."""
    s = 10
    t = k.r(0, 60)
    if head == 'hex':
        k.add(slot, prism([(r * 1.15 * math.cos(i * 60 * DEG), r * 1.15 * math.sin(i * 60 * DEG)) for i in range(6)], r * 0.8, r * 0.12, 1).rot(z=t).move(z=r * 0.4), color=color, uv='box', crevice=0.5)
        return
    h = r * 0.55 if head == 'pan' else r * 0.06
    sock = r * 0.48
    pr = [(r, 0), (r * 0.9, h * 0.68), (sock, h), (sock * 0.92, h - r * 0.45), (0, h - r * 0.45)]
    g = lathe(pr, s, sharp=50).rot(x=90).rot(z=t)
    k.add(slot, g, color=color, uv='box', crevice=0.4)


def bolts(k: Kit, pts, r=0.004, head='pan', color: Col = ZINC) -> None:
    """Screws at several (x, y) positions of the current frame's XY plane."""
    for x, y in pts:
        with k.frame(at=(x, y, 0)):
            screw(k, r, head, color)


def weld(k: Kit, a, b, r=0.0025, color: Col = C.charcoal, slot='paint') -> None:
    """Fillet weld bead from a to b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    n = max(4, int(np.linalg.norm(b - a) / (r * 2.2)))
    p = [a + (b - a) * i / n for i in range(n + 1)]
    k.add(slot, tube(p, r, 6, smooth=0, caps=None, scale=lambda t: 0.85 + 0.25 * abs(math.sin(t * n * math.pi))), color=color, uv='box', crevice=0.6)


# ───────────────────────────── feet and casters ─────────────────────────────

def glide(k: Kit, r=0.018, h=0.012, color: Col = C.rubber, stem=0.0) -> None:
    """Levelling foot standing on y = 0: rubber pad, zinc stem and lock nut (`stem` = exposed thread)."""
    k.add('rubber', lathe([(0, 0), (r * 0.93, 0), (r, h * 0.2), (r, h * 0.55), (r * 0.72, h), (0, h)], 14, sharp=50), color=color)
    if stem > 0:
        k.add('metal', cyl(r * 0.32, stem, seg=8, caps='none').move(y=h + stem / 2), color=ZINC)
        nut = prism([(r * 0.62 * math.cos(i * 60 * DEG), r * 0.62 * math.sin(i * 60 * DEG)) for i in range(6)], r * 0.4, r * 0.05, 1).rot(x=90)
        k.add('metal', nut.move(y=h + r * 0.22), color=ZINC)


def caster(k: Kit, r=0.025, yaw=0.0, color: Col = C.rubber, hood: Col = C.black, brake=False, stem=0.02, stem_r=0.0055) -> float:
    """Twin-wheel furniture caster standing on y = 0, trailing to −Z of its own yaw. Returns the height of
    the stem top (mount there)."""
    with k.frame(rot=(0, yaw, 0)):
        w = r * 0.58
        off = r * 0.36
        cz = -r * 0.42
        for sx in (-1, 1):
            tread = lathe([(r * 0.62, -w / 2), (r * 0.9, -w / 2), (r, -w * 0.32), (r, w * 0.32), (r * 0.9, w / 2), (r * 0.62, w / 2)], 14, sharp=50)
            hub = lathe([(r * 0.62, w / 2), (r * 0.56, w * 0.36), (r * 0.2, w * 0.3), (0, w * 0.46)], 10, sharp=50)
            hub_in = lathe([(0, -w * 0.4), (r * 0.62, -w * 0.4)], 10, sharp=50)
            m = lambda g: g.rot(z=-90 * sx).move(sx * (off + w / 2), r, cz)
            k.add('rubber', m(tread), color=color)
            k.add('plastic', m(hub), color=lin(hood).shade(1.35))
            k.add('plastic', m(hub_in), color=lin(hood))
        k.add('metal', cyl(r * 0.13, off * 2, seg=8, axis='x', caps='none').move(0, r, cz), color=ZINC)
        # hood: a curved shell over the wheels with a swivel boss
        R = r * 1.13
        a0, a1 = -25, 165
        ang = np.linspace(a0, a1, 8)
        outer = [(R * math.cos(a * DEG), R * math.sin(a * DEG)) for a in ang]
        inner = [((R - r * 0.13) * math.cos(a * DEG), (R - r * 0.13) * math.sin(a * DEG)) for a in ang[::-1]]
        shell = prism(outer + inner, off * 2 + w * 1.7, r * 0.05, 1)
        k.add('plastic', shell.rot(y=-90).move(0, r, cz), color=hood)
        k.add('plastic', box(off * 1.5, r * 0.9, r * 1.1, r * 0.12, 1).move(0, r * 1.1, cz * 0.8), color=hood)
        boss = r * 1.95
        k.add('plastic', cyl(r * 0.46, r * 0.95, r * 0.36, 12, bevel=r * 0.08, bseg=1).move(0, boss - r * 0.4, 0), color=hood)
        k.add('chrome', cyl(stem_r, stem + r * 0.1, seg=10, caps='none').move(0, boss + stem / 2, 0), color=STEEL)
        if brake:
            k.add('plastic', box(r * 0.9, r * 0.14, r * 0.55, r * 0.06, 2).rot(x=-14).move(0, r * 1.85, cz - r * 0.95), color=C.coral_deep)
    return boss + stem


# ───────────────────────────── pulls, locks, hinges ─────────────────────────────

def bar_handle(k: Kit, length=0.16, vertical=False, r=0.005, out=0.032, slot='metal', color: Col = STEEL) -> None:
    """Round bar pull on two posts, on the XY plane."""
    with k.frame(rot=(0, 0, 90 if vertical else 0)):
        k.add(slot, cyl(r, length, seg=14, bevel=r * 0.25, axis='x').move(z=out), color=color, grain='x')
        for s in (-1, 1):
            k.add(slot, cyl(r * 0.82, out, seg=10, caps='none', axis='z').move(s * (length / 2 - length * 0.13), 0, out / 2), color=color)
            k.add(slot, cyl(r * 1.25, 0.0016, seg=12, axis='z', caps='top').move(s * (length / 2 - length * 0.13), 0, 0.0008), color=color)


def bow_handle(k: Kit, length=0.128, out=0.03, w=0.012, t=0.005, slot='metal', color: Col = STEEL) -> None:
    """Flat bent-strap pull."""
    p = fillet([(-length / 2, 0, 0), (-length / 2 + 0.004, 0, out), (length / 2 - 0.004, 0, out), (length / 2, 0, 0)], 0.014, 5)
    k.add(slot, sweep(rrect(w, t, t * 0.35, 2), p, up=(0, 0, 1) if False else (0, 1, 0)), color=color)


def edge_pull(k: Kit, length=0.12, h=0.02, out=0.014, t=0.0018, slot='metal', color: Col = STEEL) -> None:
    """Folded aluminium lip pull hooked over the top edge (y = 0) of a drawer front whose face is z = 0."""
    prof = round_poly([(-0.022, 0), (out, 0), (out, -h), (out - t, -h), (out - t, -t), (-0.022, -t)], [0, 0.004, 0, 0, 0.0025, 0], 3)
    k.add(slot, prism([(x, y) for x, y in prof], length, 0.0004, 1).rot(y=-90), color=color, grain='z', uv='box')


def recessed_pull(k: Kit, w=0.13, h=0.032, depth=0.016, color: Col = C.charcoal, slot='plastic') -> None:
    """Moulded cup pull: flange on the surface, dark cavity behind (cut the panel with the same size)."""
    rim = 0.004
    o = rrect(w + 2 * rim, h + 2 * rim, 0.007, 4)
    i = rrect(w, h, 0.005, 4)
    k.add(slot, prism(o, 0.0022, 0.0006, 1, holes=[i]).move(z=0.0011), color=color, uv='box')
    ring0 = [(x, y, 0.001) for x, y in i]
    ring1 = [(x * 0.96, y * 0.9 , -depth) for x, y in i]
    n = len(i)
    v = ring0 + ring1
    f = [[(q + 1) % n, q, n + q, n + (q + 1) % n] for q in range(n)] + [list(range(n, 2 * n))]
    k.add(slot, Geo(v, f, sharp=50), color=lin(color).shade(0.75), uv='box', cull=False)


def cam_lock(k: Kit, r=0.0095, color: Col = STEEL) -> None:
    """Cylinder lock with a key slot, facing +Z."""
    k.add('metal', lathe([(r, 0), (r, 0.0016), (r * 0.88, 0.0024), (r * 0.7, 0.0024), (r * 0.66, 0.0012), (0, 0.0012)], 20, sharp=30).rot(x=90), color=color, uv='box')
    k.add('plastic', box(0.0016, r * 0.95, 0.0006).rot(z=k.r(-14, 14)).move(z=0.0014), color=C.black, cull=False, crevice=0)


def hinge(k: Kit, h=0.05, r=0.0045, color: Col = ZINC) -> None:
    """Exposed barrel hinge along Y with its knuckles."""
    n = 3
    for i in range(n):
        k.add('metal', cyl(r, h / n * 0.94, seg=12, bevel=r * 0.15).move(y=(i - 1) * h / n), color=color)


def grommet(k: Kit, r=0.03, color: Col = C.charcoal, slot='plastic', hole=True) -> None:
    """Cable grommet seen from above, on y = 0 facing +Y: flanged ring, brush slot and dark well."""
    k.add(slot, lathe([(r, 0), (r, 0.0014), (r * 0.96, 0.0026), (r * 0.8, 0.0026), (r * 0.76, 0.0016), (r * 0.76, -0.012)], 28, sharp=30), color=color)
    if hole:
        cap = [(r * 0.75 * math.cos(a * DEG), r * 0.75 * math.sin(a * DEG)) for a in np.linspace(205, 515, 26)]
        k.add(slot, prism(cap, 0.002, 0.0005, 1).rot(x=-90).move(y=0.0004), color=lin(color).shade(1.2), uv='box')
        k.add('rubber', disc(r * 0.77, 20).move(y=-0.012), color='#08090a', cull=False, crevice=0)


# ───────────────────────────── cables, vents, ports ─────────────────────────────

def cable(k: Kit, pts, r=0.003, color: Col = C.rubber, slot='rubber', per=6, seg=8) -> None:
    """Flexible cable through control points."""
    k.add(slot, tube(pts, r, seg, smooth=per), color=color, uv='box', crevice=0.8)


def cable_ties(k: Kit, p, direction, r, color: Col = C.black) -> None:
    """Hook-and-loop strap round a bundle of radius r at p."""
    k.add('fabric', torus(r + 0.0008, 0.0014, 14, 5).scale(1, 5, 1).align(direction, p), color=color)


def drape(a, b, sag: float, n=5, side=(0, 0, 0)) -> list[tuple[float, float, float]]:
    """Control points of a cable hanging between a and b (parabola of depth `sag`)."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    out = []
    for i in range(n + 1):
        t = i / n
        p = a + (b - a) * t
        p[1] -= sag * 4 * t * (1 - t)
        out.append(tuple(p + np.asarray(side) * math.sin(t * math.pi)))
    return out


def louvres(k: Kit, w: float, n: int, pitch=0.008, slot_h=0.0035, depth=0.004, color: Col = C.black, slot='plastic') -> None:
    """Row of dark ventilation slots (recessed look) centred on the XY plane, n rows stacked along Y."""
    for i in range(n):
        y = (i - (n - 1) / 2) * pitch
        k.add(slot, prism(rrect(w, slot_h, slot_h * 0.49, 3), 0.0002).drop('nz').move(0, y, 0.0002), color='#060708', cull=False, crevice=0, uv='box')


def port_rj45(k: Kit, color: Col = '#101214', s=1.0) -> None:
    """Ethernet jack facing +Z (well with a keyed notch)."""
    o = rrect(0.0155 * s, 0.0135 * s, 0.0008 * s, 1)
    i = [(-0.0058 * s, -0.0045 * s), (0.0058 * s, -0.0045 * s), (0.0058 * s, 0.003 * s), (0.003 * s, 0.003 * s), (0.003 * s, 0.005 * s), (-0.003 * s, 0.005 * s), (-0.003 * s, 0.003 * s), (-0.0058 * s, 0.003 * s)]
    k.add('plastic', prism(o, 0.003 * s, holes=[i]).drop('nz').move(z=0.0015 * s), color=color, uv='box')
    k.add('plastic', plane(0.0125 * s, 0.011 * s).move(z=0.0002), color='#030303', cull=False, crevice=0)


def plug_rj45(k: Kit, color: Col, s=1.0) -> None:
    """Patch-cable plug with its boot, coming out of a port toward +Z; the cable leaves from z ≈ 3.2 cm."""
    k.add('clear', box(0.011 * s, 0.0075 * s, 0.012 * s).move(z=0.004 * s), color=(0.5, 0.52, 0.55))
    k.add('rubber', box(0.0115 * s, 0.0095 * s, 0.013 * s, 0.002 * s, 2).move(z=0.0135 * s), color=color)
    k.add('rubber', cyl(0.0042 * s, 0.012 * s, 0.003 * s, 8, caps='top', axis='z').move(z=0.026 * s), color=color)


# ───────────────────────────── sheet metal and tubes ─────────────────────────────

def channel(w: float, h: float, length: float, t=0.0015, lip=0.0, r=0.002) -> Geo:
    """Folded U channel (open side up) running along X, base centred on y = 0."""
    p = [(-w / 2, 0), (w / 2, 0), (w / 2, h)]
    if lip:
        p += [(w / 2 - lip, h), (w / 2 - lip, h - t)]
    p += [(w / 2 - t, h - (t if lip else 0)), (w / 2 - t, t), (-w / 2 + t, t), (-w / 2 + t, h - (t if lip else 0))]
    if lip:
        p += [(-w / 2 + lip, h - t), (-w / 2 + lip, h)]
    p += [(-w / 2, h)]
    return prism(round_poly(p, [r, r] + [0] * (len(p) - 2), 2), length, 0.0003, 1).rot(y=90)


def rhs(a, b, w: float, h: float, r=0.003, up=(0, 1, 0), seg=2) -> Geo:
    """Rectangular hollow section between two points (rolled corners, closed ends)."""
    return bar(a, b, w, h, r, up=up, seg=seg)


def wire_panel(w: float, h: float, pitch_x: float, pitch_y: float, r=0.0015, frame=0.003, seg=5) -> Geo:
    """Welded wire grid in the XY plane with a heavier border wire (real geometry, use for coarse meshes)."""
    gs = []
    nx, ny = max(1, round(w / pitch_x)), max(1, round(h / pitch_y))
    for i in range(1, nx):
        gs.append(rod((-w / 2 + w * i / nx, -h / 2, 0), (-w / 2 + w * i / nx, h / 2, 0), r, seg))
    for j in range(1, ny):
        gs.append(rod((-w / 2, -h / 2 + h * j / ny, r * 1.6), (w / 2, -h / 2 + h * j / ny, r * 1.6), r, seg))
    if frame:
        gs.append(tube(fillet([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)], frame * 2.5, 3, closed=True), frame, 8, smooth=0, closed=True))
    return join([g._like(uv=None) for g in gs])


def turned_leg(k: Kit, h: float, r_top=0.018, r_bot=0.011, slot='walnut', color: Col = '#ffffff', tip: Col | None = C.brass, tilt=(0.0, 0.0), seg=18) -> None:
    """Tapered round leg hanging from the origin down to y = −h, splayed by `tilt` = (toward +x, +z) deg."""
    tip_h = 0.022 if tip else 0.0
    f = lambda t: r_top + (r_bot - r_top) * t
    pr = [(0, -h + tip_h), (f(1 - tip_h / h), -h + tip_h)] + [(f(t) + 0.0012 * math.sin(t * math.pi), -h * t) for t in np.linspace(1 - tip_h / h, 0, 6)[1:]] + [(0, 0)]
    ax, az = tilt
    L = lambda g: g.scale(1, 1 / math.cos(math.atan(math.hypot(math.tan(ax * DEG), math.tan(az * DEG)))), 1).align((-math.tan(ax * DEG), 1, -math.tan(az * DEG)))
    k.add(slot, L(lathe(pr, seg, sharp=40, grain='axis')), color=color)
    if tip:
        b = f(1 - tip_h / h) + 0.0006
        k.add('brass', L(lathe([(0, -h), (r_bot * 0.94, -h), (r_bot, -h + 0.0015), (b, -h + tip_h), (b - 0.001, -h + tip_h + 0.0008), (0, -h + tip_h + 0.0008)], seg, sharp=35)), color='#ffffff')
