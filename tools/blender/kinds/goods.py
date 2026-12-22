"""Goods in, goods out: lockers, benches, tools, pallets, cartons, carts, bins, extinguishers, ducts, conveyors,
cages, ladders and cable drums. Everything the back of house of ten departments is made of.

Variants wrap (v % count); what each one is stands in the docstring of its kind. Which suits which level (docs/ART_BIBLE.md):

    SC-101  locker 4 · trolley 2 · trashBin 3 · fireExtinguisher 3 · boxStack 5 · ductPipe 0, 1 painted pale
    SC-102  workbench 0 · toolPegboard 1 · handTruck 2 · ladder 1 · cableSpool 2 · boxStack 4 · ductPipe 0
    SC-103  conveyor 0-2 · parcelCage 0-2 · handTruck 0, 2 · pallet 0, 1 · boxStack 0-3 · workbench 2 · ladder 3 · trashBin 5
    SC-104  ductPipe 2, 3 · workbench 1, 3 · toolPegboard 0, 2 · locker 0, 1, 3 · cableSpool 0, 1 · ladder 2 · trashBin 5
    SC-105  trolley 3 · boxStack 3 · ladder 1 · trashBin 3 · fireExtinguisher 3
    SC-106  locker 2 · ductPipe 4, 1 · fireExtinguisher 4 · cableSpool 1 · boxStack 1 · trolley 2 (lobby)
    SC-107  locker 5 · toolPegboard 3 · trolley 4 · pallet 2 · boxStack 1, 5 · trashBin 2 · fireExtinguisher 2
    SC-108  toolPegboard 1 · workbench 0, 2 · ladder 0, 1 · trashBin 4 · handTruck 1
    SC-109  fireExtinguisher 2, 3 · trolley 2 · trashBin 3 · locker 4
    SC-110  trashBin 3, 4 · ductPipe 1 · handTruck 1 · ladder 3 · boxStack 4 · cableSpool 2
"""
from __future__ import annotations

import math

import numpy as np

from kit import *

from ._lettering import lettering, text, text_round, width as text_width  # noqa: F401
from ._stuff import binder, book_row, tote

DARK = '#0b0c0e'
BARE = '#8f959b'       # steel showing through worn paint
BLEACHED = lin('#f3efe6')     # white and ivory board: 'paper' slot, the kraft texture would mottle
IVORY = lin('#e8dcc2')
YELLOW = '#dfa728'
SAFETY = '#d9601f'
PINE = Color((1.36, 1.44, 1.52))     # sawn softwood: the slot 'oak' lightened
OLD = Color((0.72, 0.80, 0.98))      # the same after ten winters outside


# ───────────────────────────── shared details ─────────────────────────────

def solid(g: Geo) -> Geo:
    """Closed shape with its faces outwards (sweeps of a concave profile may come out inside-out)."""
    T = g.triangulate()
    a, b, c = (g.v[g.lv[T[:, i]]] - g.v.mean(0) for i in range(3))
    return g if np.einsum('ij,ij->', a, np.cross(b, c)) >= 0 else g.flip()


def dark(k: Kit, w: float, h: float, at=(0, 0, 0), rot=(0, 0, 0), color: Col = DARK) -> None:
    """Unlit-looking sheet behind gaps and openings (never culled)."""
    k.add('plastic', plane(w, h), at, rot, color, uv='box', cull=False, crevice=0)


def louvre_row(k: Kit, w: float, n: int, pitch=0.018, out=0.0065, color: Col = '#ffffff', slot='paint') -> None:
    """Pressed ventilation louvres on the XY plane: sloping hoods that open downwards over a dark slit."""
    hh = pitch * 0.62
    for i in range(n):
        y = ((n - 1) / 2 - i) * pitch
        x0, x1 = -w / 2, w / 2
        e = out * 0.9
        v = [(x0, y + hh / 2, 0), (x1, y + hh / 2, 0), (x1 - e, y - hh / 2, out), (x0 + e, y - hh / 2, out), (x0 + e * 0.4, y - hh / 2, 0), (x1 - e * 0.4, y - hh / 2, 0)]
        k.add(slot, Geo(v, [(3, 2, 1, 0), (0, 4, 3), (1, 2, 5)], sharp=20), color=color, uv='box', cull=False, crevice=0.4)
        k.add('plastic', Geo([v[4], v[5], (x1 - e, y - hh / 2 + 0.0002, out * 0.93), (x0 + e, y - hh / 2 + 0.0002, out * 0.93)], [(0, 1, 2, 3)]), color='#050506', uv='box', cull=False, crevice=0)


def chips(k: Kit, n: int, w: float, h: float, size=0.006, color: Col = BARE, slot='metal', edge=False) -> None:
    """Paint chips scattered over a w × h area of the XY plane (edge = along its rim only): ragged flakes, a few of them
    big, most just specks; those on an edge run along it."""
    for _ in range(n):
        s = size * (0.16 + 0.95 * k.r() ** 2.2)
        x, y = k.r(-w / 2, w / 2), k.r(-h / 2, h / 2)
        st, a0 = k.r(1.0, 2.4) ** 0.5, k.r(0, TAU)
        if edge:
            st, a0 = k.r(1.3, 4.0) ** 0.5, 0.0
            if k.r() < w / (w + h):
                y = math.copysign(h / 2 - s * 0.12, y)
            else:
                x, a0 = math.copysign(w / 2 - s * 0.12, x), math.pi / 2
        m = k.ri(7, 10) if s > size * 0.3 else 5
        c0, s0 = math.cos(a0), math.sin(a0)
        p = []
        for i in range(m):
            q = (i + k.r(-0.3, 0.3)) * TAU / m
            u, v = s * k.r(0.45, 1.0) * st * math.cos(q), s * k.r(0.45, 1.0) / st * math.sin(q)
            p.append((min(max(x + u * c0 - v * s0, -w / 2), w / 2), min(max(y + u * s0 + v * c0, -h / 2), h / 2), 0.0003))
        k.add(slot, Geo(p, [list(range(m))]), color=color, uv='box', cull=False, crevice=0)


def padlock(k: Kit, s=1.0, body: Col = '#ffffff', slot='brass') -> None:
    """Padlock hanging from the origin (shackle top) in the XY plane."""
    w, h, t = 0.034 * s, 0.028 * s, 0.013 * s
    r = 0.0115 * s
    top = -0.030 * s
    pts = [(-r, top - 0.002, 0), (-r, -r, 0)] + [(r * math.cos(a * DEG), -r + r * math.sin(a * DEG), 0) for a in (150, 120, 90, 60, 30)] + [(r, -r, 0), (r, top - 0.002, 0)]
    k.add('chrome', tube(pts, 0.0032 * s, 7, smooth=0, caps=None), color=C.steel)
    k.add(slot, box(w, h, t, 0.0025 * s, 2), at=(0, top - h / 2, 0), color=body)
    k.add('plastic', disc(0.0042 * s, 10, axis='z'), at=(0, top - h * 0.62, t / 2 + 0.0003), color='#0c0c0d', cull=False, crevice=0, uv='box')


def strap(k: Kit, loop, w=0.016, t=0.0008, color: Col = '#17181a', slot='plastic', up=None) -> None:
    """Flat band along a closed loop of points (packing strap, hoop, webbing); `up` = band's width direction."""
    P = np.asarray(loop, float)
    if up is None:
        up = np.cross(P[1] - P[0], P[2] - P[1])
        up /= np.linalg.norm(up)
    u = np.asarray(up, float) * w / 2
    ring = np.vstack([P, P[:1]])
    g = sheet(np.array([ring - u, ring + u]), sharp=50)
    c = P.mean(0)
    fn, _ = g.face_normals()
    if (fn * (g.v[g.lv].reshape(-1, 4, 3).mean(1) - c)).sum() < 0:
        g = g.flip()
    k.add(slot, g, color=color, uv='box', cull=False, crevice=0.4)


def band(k: Kit, hx, hy, hz, axis='x', at=(0, 0, 0), w=0.016, color: Col = '#17181a', slot='plastic', off=0.0015, r=0.004, buckle: Col | None = None) -> None:
    """Strap tight round a box of half sizes (hx, hy, hz) with rounded corners; `axis` = direction it is wide in."""
    a, b = {'x': (hz, hy), 'z': (hx, hy), 'y': (hx, hz)}[axis]
    o = rrect(2 * (a + off), 2 * (b + off), r, 2)
    P = {'x': lambda q: (0, q[1], q[0]), 'z': lambda q: (q[0], q[1], 0), 'y': lambda q: (q[0], 0, q[1])}[axis]
    with k.frame(at=at):
        strap(k, [P(q) for q in o], w, color=color, slot=slot, up={'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}[axis])
        if buckle is not None:
            if axis == 'x':
                k.add('metal', box(w * 1.5, 0.034, 0.004, 0.0012, 1), at=(0, b * 0.55, a + off + 0.0022), color=buckle)
            elif axis == 'z':
                k.add('metal', box(0.034, 0.004, w * 1.5, 0.0012, 1), at=(a * 0.4, b + off + 0.0022, 0), color=buckle)
            else:
                k.add('metal', box(0.034, w * 1.5, 0.004, 0.0012, 1), at=(a * 0.55, 0, b + off + 0.0022), color=buckle)


def plate(k: Kit, w, h, words, *, at=(0, 0, 0), rot=(0, 0, 0), ground: Col = '#e8e5dc', ink: Col = C.black, slot='paint', t=0.0012, screws=True,
          size=None, r=0.003, border=False) -> None:
    """Small enamel or engraved plate with lines of text (list of strings or (string, relative size)) and two screws."""
    with k.frame(at=at, rot=rot):
        k.add(slot, prism(rrect(w, h, r, 2), t, t * 0.35, 1).drop('nz'), at=(0, 0, t / 2), color=ground, uv='box')
        z = t + 0.0003
        if border:
            o, i = rrect(w - 0.004, h - 0.004, r * 0.8, 2), rrect(w - 0.0065, h - 0.0065, r * 0.6, 2)
            n = len(o)
            v = [(*p, z) for p in o] + [(*p, z) for p in i]
            k.add('paint', Geo(v, [(q, (q + 1) % n, n + (q + 1) % n, n + q) for q in range(n)]), color=ink, uv='box', cull=False, crevice=0)
        lines = [(a, 1.0) if isinstance(a, str) else a for a in words]
        tot = sum(s for _, s in lines) + 0.55 * (len(lines) - 1)
        free = h * (0.72 if len(lines) > 1 else 0.5)
        u = size or free / tot
        y = tot * u / 2
        wmax = w - (0.028 if screws else 0.010)
        for s, rel in lines:
            text(k, s, u * rel, at=(0, y - u * rel / 2, z), color=ink, fit=wmax)
            y -= u * (rel + 0.55)
        if screws:
            for sx in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.006), 0, t)):
                    hw.screw(k, 0.0024, 'flat', color='#c8ccd0')


def wheel(k: Kit, r: float, w: float, *, tyre: Col = C.rubber, hub: Col = '#c9ced4', spokes=0, axle_r=0.008, seg=22, tread=False) -> None:
    """Rigid wheel standing on y = 0, axis X, centred on the origin: rubber tyre, pressed hub, bearing cap."""
    ri = r * 0.66
    b = w * 0.3
    prof = [(ri, -w / 2 * 0.9), (r - b, -w / 2)] + arc_pts(r - b, -w / 2 + b, b, -90, 0, 3)[1:] + arc_pts(r - b, w / 2 - b, b, 0, 90, 3) + [(ri, w / 2 * 0.9)]
    m = lambda g: g.rot(z=-90).move(0, r, 0)
    k.add('rubber', m(lathe(prof, seg, sharp=40)), color=tyre)
    if tread:
        for i in range(seg):
            a = (i + 0.5) / seg * TAU
            k.add('rubber', box(w * 0.62, 0.0022, r * 0.10).rot(y=18 if i % 2 else -18).move(0, r, 0).rot(x=a / DEG), at=(0, r, 0), color=lin(tyre).shade(0.8), crevice=0.3)
    h = w * 0.36
    dish = [(ri * 1.004, w * 0.44), (ri * 0.95, w * 0.46), (ri * 0.88, h), (ri * 0.8, h * 0.35), (ri * 0.42, h * 0.35), (ri * 0.34, h * 1.1), (axle_r * 1.4, h * 1.15), (axle_r * 1.4, h * 1.5), (0, h * 1.5)]
    for s in (1, -1):
        g = lathe(dish, seg, sharp=35)
        k.add('paint', (g if s > 0 else g.scale(1, -1, 1)).rot(z=-90).move(0, r, 0), color=hub)
        for i in range(spokes):
            a = (i + 0.5) / spokes * TAU
            k.add('plastic', disc(ri * 0.13, 10, axis='x'), at=(s * (h * 0.35 + 0.0004), r + math.sin(a) * ri * 0.61, math.cos(a) * ri * 0.61), rot=(0, 0 if s > 0 else 180, 0), color='#0d0e10', cull=False, crevice=0, uv='box')


def plate_caster(k: Kit, r=0.05, yaw=0.0, *, tyre: Col = '#23262a', brake=False, swivel=True, stem=0.0) -> float:
    """Industrial caster standing on y = 0: top plate (or a stem socket of radius `stem`), ball race, pressed fork, solid
    wheel. Returns its height."""
    H = r * 2 + 0.034
    w = max(0.022, r * 0.52)
    with k.frame(rot=(0, yaw, 0)):
        off = -r * 0.55 if swivel else 0.0
        with k.frame(at=(0, 0, off)):
            wheel(k, r, w, tyre=tyre, hub='#9aa1a8', axle_r=0.006, seg=18)
            k.add('metal', cyl(0.005, w + 0.03, seg=8, axis='x'), at=(0, r, 0), color=hw.ZINC)
        t = 0.003
        for s in (-1, 1):  # fork cheeks, a trapezoid that leans towards the pivot
            o = round_poly([(off - r * 0.3, r * 0.72), (off + r * 0.3, r * 0.72), (r * 0.42, H - 0.012), (-r * 0.5, H - 0.012)], [r * 0.28, r * 0.28, 0.004, 0.004], 3)
            k.add('metal', prism([(-z, y) for z, y in o], t, 0.0005, 1).rot(y=90), at=(s * (w / 2 + 0.006), 0, 0), color='#b4bac0', uv='box')
        k.add('metal', box(w + 0.018, t, r * 0.92, 0.0008, 1), at=(0, H - 0.0125, -r * 0.04), color='#b4bac0')
        if swivel:
            k.add('metal', lathe([(r * 0.5, 0), (r * 0.56, 0.003), (r * 0.5, 0.007), (r * 0.3, 0.007)], 16, sharp=40), at=(0, H - 0.011, 0), color='#9aa0a6')
        if stem:
            k.add('metal', cyl(stem, 0.03, seg=14, bevel=0.002, bseg=1), at=(0, H - 0.001, 0), color='#aab0b6')
        else:
            k.add('metal', box(max(0.06, r * 1.35), 0.004, max(0.06, r * 1.5), 0.0012, 1), at=(0, H - 0.002, 0), color='#b9bec4')
        if brake:
            k.add('metal', box(w * 1.1, 0.004, 0.05, 0.0012, 1).rot(x=-18), at=(0, r * 1.35, off - r * 1.05), color=C.coral_deep)
            k.add('metal', bar((0, r * 1.42, off - r * 0.8), (0, H - 0.014, -r * 0.35), w * 0.7, 0.003, 0.0008), color='#a7adb3')
    return H


def dial(k: Kit, r: float, at=(0, 0, 0), rot=(0, 0, 0)) -> None:
    """Round pressure-gauge face from the print atlas."""
    a = np.arange(18) * TAU / 18
    v = np.stack([r * np.cos(a), r * np.sin(a), np.zeros(18)], 1)
    k.add('atlas:gauge', Geo(v, [list(range(18))], uv=np.stack([0.5 + 0.485 * np.cos(a), 0.5 + 0.485 * np.sin(a)], 1)), at, rot, uv='keep', cull=False, crevice=0)


def hex_nut(r: float, h: float) -> Geo:
    return prism([(r * math.cos(i * 60 * DEG), r * math.sin(i * 60 * DEG)) for i in range(6)], h, h * 0.15, 1)


def wire_grid(w: float, h: float, px: float, py: float, r=0.002, seg=4, frame=0.0) -> Geo:
    """Welded wire panel in XY. Square wires (seg = 4) are plenty below 3 mm."""
    return hw.wire_panel(w, h, px, py, r, frame, seg)


# ───────────────────────────── locker ─────────────────────────────

NAMES = ('TEMP', 'TEMP (SINCE 1994)', 'NOT KEVIN', 'KEVIN', 'VACANT', 'PENDING', 'HR (EMPTY)', 'DO NOT ASK', 'SHOES ONLY', 'LEGACY', 'SEE 04', 'BACKLOG')
BIN_WORDS = ('M6', 'M6-ISH', 'M8', 'LEFT', 'OTHER LEFT', 'SPARE', 'SPARE SPARE', 'SPRINGS', 'RATTLES', 'FOUND', 'LOOSE', 'TIGHT', 'ROUND', 'LESS ROUND', 'NO IDEA', 'BUGS')
BAND_WORDS = ('FEELINGS', 'LEFTOVERS', 'HOLES, ASSORTED', 'YESTERDAY', 'NEARLY NEW', 'OTHER HALF', 'ECHOES', 'THE REST', 'LOOSE ENDS', 'AIR FROM 1974', 'BIG IDEAS (S)')
STICKERS = (('PUSH', 'HARDER', '#d9a428', '#1d1f22'), ('I SURVIVED', 'RE-ORG 4', '#b8322a', '#f3ecdc'), ('SYNERGY', '1987-1988', '#2f7a70', '#f3ecdc'), ('NO STICKERS', 'ON DOORS', '#efe9da', '#a33a2a'))


def _number(i: int) -> str:
    return '12A' if i == 13 else f'{i:02d}'


def _necktie(k: Kit, x, y, z, color: Col, stripe: Col = '#d9c9a3') -> None:
    """A tie caught in a door gap: hangs from (x, y), slightly twisted, club stripes woven on the bias."""
    L = 0.36

    def at(t, s):     # t along the blade, s = −1 0 1 across
        hw_ = 0.011 + 0.026 * min(t, 0.88) / 0.88
        yy = y - L * t + (0.036 * (t - 0.88) / 0.12 * abs(s) if t > 0.88 else 0.0)
        return x + 0.014 * t + s * hw_, yy, z + 0.0032 + 0.005 * (math.sin(t * 5.0) + 0.5 * s * math.sin(t * 4.0)) * t + (0.0 if s else 0.0018)
    cuts = [0.0]
    while cuts[-1] < 0.86:
        cuts.append(min(0.86, cuts[-1] + (0.085 if len(cuts) % 2 else 0.028)))
    cuts.append(1.0)
    for i, (a, b) in enumerate(zip(cuts[:-1], cuts[1:])):
        sl = lambda t, s: t + 0.034 * s if 0.03 < t < 0.95 else t     # bias
        rows = [[at(max(0.0, sl(t, s)), s) for s in (-1, 0, 1)] for t in ((a, (a + b) / 2, b) if b - a > 0.05 else (a, b))]
        k.add('fabric', sheet(np.array(rows[::-1]), sharp=80), color=stripe if i % 2 else color, uv='box', cull=False, crevice=0.3)


def _cell(k: Kit, w, h, dep, col, seed=0, slot='paint', wood=False) -> None:
    """Open compartment behind the XY plane: lining with enough vertices to hold a light gradient, and somebody's life."""
    nx, ny, nz = 2, max(2, round(h / 0.16)), max(2, round(dep / 0.14))
    cc = col.shade(0.86)
    kw = dict(uv='box', cull=False)
    k.add(slot, plane(w, h, nx, ny), at=(0, 0, -dep), color=cc.shade(0.92), grain='y', **kw)
    for s in (-1, 1):
        k.add(slot, plane(dep, h, nz, ny).rot(y=-90 * s), at=(s * w / 2, 0, -dep / 2), color=cc, grain='y', **kw)
    k.add(slot, plane(w, dep, nx, nz, axis='y'), at=(0, -h / 2, -dep / 2), color=cc, grain='x', **kw)
    k.add(slot, plane(w, dep, nx, nz).rot(x=90), at=(0, h / 2, -dep / 2), color=cc.shade(0.9), grain='x', **kw)
    fl = -h / 2 + 0.0006
    if wood:
        return
    coats = (('#a5834f', '#8c2f2a'), ('#4a5a70', '#d0982e'), ('#7d8272', None), ('#8a4038', '#d0c4ac'))
    if h > 0.55:
        shelf = h / 2 - min(0.29, h * 0.30)
        if h > 1.0:
            k.add('paint', box(w - 0.002, 0.016, dep - 0.03, 0.002, 1), at=(0, shelf, -dep / 2 - 0.008), color=col.shade(0.8), grain='x')
            with k.frame(at=(0.004, shelf + 0.008, -dep * 0.48), rot=(0, 20, 0)):
                _bowler(k, min(0.098, w * 0.36, dep * 0.36), ('#6b5a48', '#8a8378')[seed % 2])
            top = shelf - 0.050
        else:
            top = h / 2 - 0.075
        hz = -min(dep * 0.52, 0.20)
        k.add('metal', cyl(0.0065, w, seg=8, axis='x', caps='none'), at=(0, top - 0.004, hz), color='#b9bec3')
        a, b = coats[seed % 4]
        with k.frame(at=(-0.006, top + 0.004, hz), rot=(0, k.r(-14, 6), 0)):
            _coat(k, min(1.02, h - (h / 2 - top) - 0.14), min(0.42, w * 0.97), a, scarf=b, thin=min(1.0, dep / 0.30))
    elif h > 0.27 and w > 0.24:
        _lunchbox(k, (-w * 0.10, fl, -min(0.13, dep * 0.4)), k.r(4, 16), ('#b8322a', '#2b66a8', '#d9a428')[seed % 3])
        _flask(k, (w * 0.32, fl, -min(0.09, dep * 0.3)), ('#2f7a70', '#e0a526', '#37505f')[seed % 3])
    else:
        _folded(k, w * 0.66, min(0.2, dep * 0.6), (0, fl, -min(0.13, dep * 0.45)), 4, ('#d8d0c2', '#a5482b', '#37505f')[: max(1, int(h / 0.06))])
    if h > 0.55 and w > 0.2:
        for s in (-1, 1):
            with k.frame(at=(s * min(0.052, w * 0.19) + 0.004, fl, -0.155 if dep > 0.3 else -dep / 2 - 0.004), rot=(0, s * 5 + k.r(-4, 4), 0)):
                _shoe(k, min(0.285, dep - 0.02), ('#4a2a1a', '#221d1b')[seed % 2], s < 0)


def _lunchbox(k: Kit, at, yaw, col: Col) -> None:
    with k.frame(at=at, rot=(0, yaw, 0)):
        c = lin(col)
        k.add('paint', box(0.20, 0.072, 0.13, 0.014, 3), at=(0, 0.036, 0), color=c)
        k.add('paint', box(0.203, 0.050, 0.133, 0.016, 3), at=(0, 0.100, 0), color=c.shade(0.94))
        k.add('plastic', box(0.196, 0.006, 0.126), at=(0, 0.0735, 0), color='#101113')
        for s in (-1, 1):
            k.add('metal', box(0.018, 0.028, 0.004, 0.0012, 1), at=(s * 0.055, 0.076, 0.068), color='#c9cdd1')
        k.add('metal', tube(fillet([(-0.045, 0.122, 0), (-0.045, 0.142, 0), (0.045, 0.142, 0), (0.045, 0.122, 0)], 0.010, 3), 0.0028, 6, smooth=0), color='#c9cdd1')
        text(k, 'NOT YOURS', 0.012, at=(0, 0.034, 0.0653), color='#efe8d6', fit=0.15)


def _flask(k: Kit, at, col: Col, s=1.0) -> None:
    with k.frame(at=at, rot=(0, k.r(0, 360), 0)):
        k.add('paint', lathe([(0.031, 0.0), (0.034, 0.002), (0.034, 0.150), (0.030, 0.166), (0.024, 0.172)], 20, sharp=40).scale(s), color=col)
        k.add('chrome', lathe([(0.0345, 0.008), (0.0352, 0.010), (0.0352, 0.018), (0.0345, 0.020)], 20, sharp=30).scale(s), color=C.steel, cull=False)
        k.add('metal', lathe([(0.025, 0.170), (0.030, 0.174), (0.030, 0.212), (0.027, 0.219), (0, 0.220)], 20, sharp=40).scale(s), color='#c4c9cd')


def _folded(k: Kit, w, d, at, yaw, cols, t=0.034) -> None:
    """Pile of folded jumpers or towels: each a soft slab with its fold towards the front."""
    with k.frame(at=at, rot=(0, yaw, 0)):
        for i, c in enumerate(cols):
            g = box(w * k.r(0.94, 1.0), t, d * k.r(0.94, 1.0), t * 0.42, 3)
            ph = k.r(0, 6)
            k.add('fabric', g.deform(lambda p: p + np.stack([p[:, 0] * 0, 0.003 * np.sin(p[:, 0] * 24 + ph) * (p[:, 1] > 0), p[:, 0] * 0], 1)).shade(80), at=(k.r(-0.006, 0.006), t * (i + 0.5), k.r(-0.006, 0.006)), rot=(0, k.r(-3, 3), 0), color=c, grain='x')
            k.add('fabric', plane(w * 0.86, 0.0022), at=(0, t * (i + 0.5), d / 2 + 0.0008), color=lin(c).shade(0.35), cull=False, crevice=0, uv='box')


def _towel_roll(k: Kit, r, L, at, yaw, color: Col) -> None:
    """Rolled hand towel, axis along Z of its own yaw, resting on y = 0."""
    with k.frame(at=at, rot=(0, yaw, 0)):
        c = lin(color)
        k.add('boucle', cyl(r, L, seg=16, bevel=r * 0.28, axis='z').scale(1.03, 0.96, 1).shade(80), at=(0, r * 0.96, 0), color=c, uv='box')
        a = np.linspace(0, TAU * 2.2, 26)
        sp = [[(((r * 0.90 * (1 - 0.36 * q / TAU) + w_) * math.cos(q)) * 1.03, ((r * 0.90 * (1 - 0.36 * q / TAU) + w_) * math.sin(q)) * 0.96, 0) for q in a] for w_ in (0.0, r * 0.055)]
        g = sheet(np.array(sp))
        k.add('fabric', g if g.face_normals()[0][:, 2].sum() > 0 else g.flip(), at=(0, r * 0.96, L / 2 + 0.0006), color=c.shade(0.35), cull=False, uv='box', crevice=0)


def _bowler(k: Kit, r=0.10, col: Col = '#1c1b1d') -> None:
    """Hat resting on its brim, y = 0."""
    k.add('felt', lathe([(r * 0.70, 0.004), (r * 1.18, 0.012), (r * 1.26, 0.021), (r * 1.25, 0.024), (r * 1.10, 0.015), (r * 0.78, 0.010), (r * 0.775, 0.03), (r * 0.76, r * 0.66), (r * 0.66, r * 0.92), (r * 0.42, r * 1.08), (0, r * 1.12)], 26, sharp=60).scale(0.92, 1, 1.06), color=col)
    k.add('fabric', lathe([(r * 0.79, 0.011), (r * 0.785, 0.034)], 26, sharp=60).scale(0.92, 1, 1.06), color=lin(col).shade(0.45), cull=False)


def _coat(k: Kit, H: float, W: float, color: Col, buttons: Col = '#2b2320', scarf: Col | None = None, thin=1.0) -> None:
    """Overcoat on a wooden hanger, hanging from the origin (hook) down to −H, front towards +Z."""
    c = lin(color)
    k.add('chrome', tube([(0, -0.052, 0), (0, -0.014, 0), (0.010, 0.0, 0), (0.0, 0.011, 0), (-0.011, 0.002, 0)], 0.0019, 6, 4), color=C.steel)
    y0 = -0.055
    body = H + y0
    sh = W * 0.5
    ph = k.r(0, 9)
    key = np.array([(0.0, 0.84, 0.066), (0.2, 0.80, 0.062), (0.45, 0.74, 0.056), (0.62, 0.74, 0.058), (0.80, 0.80, 0.064), (0.90, 0.78, 0.058), (0.955, 0.60, 0.046), (0.985, 0.36, 0.040), (1.0, 0.24, 0.036)])
    n = 24

    def ring(t):
        w_, d_ = np.interp(t, key[:, 0], key[:, 1]) * sh, np.interp(t, key[:, 0], key[:, 2]) * thin
        y = y0 - body * (1 - t)
        o = []
        for i in range(n):
            a = i / n * TAU
            ca, sa = math.cos(a), math.sin(a)
            f = thin * (0.010 * math.sin(5 * a + ph) + 0.006 * math.sin(8 * a + 1.7 * ph)) * (1 - t) ** 0.8 + 0.002 * thin * math.sin(11 * a + t * 20)
            o.append((w_ * math.copysign(abs(ca) ** 0.85, ca) + f * 0.4 * ca, y - 0.030 * abs(ca) ** 1.5 * max(0, t - 0.88) / 0.12, -(d_ + f) * math.copysign(abs(sa) ** 0.85, sa)))
        return o
    ts = (0.0, 0.10, 0.22, 0.36, 0.50, 0.62, 0.72, 0.80, 0.86, 0.91, 0.945, 0.97, 0.988, 1.0)
    R = [ring(t) for t in ts]
    k.add('fabric', loft(R, sharp=80, soft=True), color=c, uv='box')
    front = lambda t, x: float(np.interp(x, np.array(ring(t))[n // 2 + 1:n][:, 0], np.array(ring(t))[n // 2 + 1:n][:, 2]))
    # overlap of the two fronts, buttons, lapels, welt pockets
    e = [[(0.006 + 0.014 * (t < 0.7), y0 - body * (1 - t), front(t, 0.012) + 0.0035), (0.017 + 0.010 * (t < 0.7), y0 - body * (1 - t), front(t, 0.02) + 0.0008)] for t in np.linspace(0.0, 0.72, 8)]
    k.add('fabric', sheet(np.array(e), sharp=50), color=c.shade(0.72), uv='box', cull=False, crevice=0.4)
    for t in (0.42, 0.53, 0.64, 0.73):
        k.add('gloss', cyl(0.0072, 0.003, seg=10, axis='z', caps='top', bevel=0.001, bseg=1), at=(-0.012, y0 - body * (1 - t), front(t, -0.012) + 0.002), color=buttons)
    for s in (-1, 1):
        zz = lambda t, x: front(t, s * x) + 0.0065
        T = lambda t: y0 - body * (1 - t)
        lp = [(s * 0.004, T(0.75), zz(0.75, 0.004)), (s * sh * 0.40, T(0.875), zz(0.875, sh * 0.40) + 0.003), (s * sh * 0.30, T(0.90), zz(0.90, sh * 0.3) + 0.003), (s * sh * 0.36, T(0.925), zz(0.925, sh * 0.36) + 0.003), (s * 0.026, T(0.985), zz(0.985, 0.026) + 0.004)]
        g = Geo(lp, [(0, 1, 2, 3, 4)])
        fn, _ = g.face_normals()
        k.add('fabric', g if fn[0][2] > 0 else g.flip(), color=c.shade(0.88), uv='box', cull=False, crevice=0.3)
        with k.frame(at=(s * sh * 0.42, T(0.40), zz(0.40, sh * 0.42) - 0.003), rot=(0, s * 14, s * 12)):
            k.add('fabric', box(sh * 0.36, 0.017, 0.004, 0.0015, 1), color=c.shade(0.85))
        rr = min(0.044, W * 0.135) * (0.55 + 0.45 * thin)
        room_ = sh * 0.97 - rr                       # sleeves hang forward of the body and stay inside the shoulders
        a0 = np.array([s * min(sh * 0.70, room_), T(0.90), 0.002])
        zf_ = 0.052 * thin
        pts = [a0, np.array([s * room_, T(0.90) - 0.05, 0.010 * thin]), np.array([s * room_ * 0.99, T(0.90) - body * 0.25, zf_ * 0.6]), np.array([s * room_ * 0.95, T(0.90) - body * 0.42, zf_]), np.array([s * room_ * 0.90, T(0.90) - min(0.52, body * 0.52), zf_ * 1.15])]
        P = catmull(pts, 3)
        k.add('fabric', tube(P, rr, 10, smooth=0, scale=lambda t: (1.05 - 0.22 * t) * (0.7 + 0.3 * min(1.0, t * 6)) + 0.05 * math.sin(t * 23 + ph + s)).shade(80, True), color=c.shade(0.94), uv='box')
        k.add('plastic', disc(rr * 0.72, 10).rot(x=180), at=tuple(P[-1] + (0, 0.004, 0)), color='#0d0c0c', cull=False, crevice=0, uv='box')
    k.add('fabric', loft([[(0.046 * f * math.cos(i / 14 * TAU), y0 + dy + 0.012 * math.sin(i / 14 * TAU), -0.040 * f * (0.25 + 0.75 * thin) * math.sin(i / 14 * TAU)) for i in range(14)] for dy, f in ((-0.022, 1.45), (-0.004, 1.30), (0.014, 1.12), (0.010, 1.0))], caps=False, sharp=80), color=c.shade(0.86), uv='box', cull=False)
    k.add('oak', sweep(rrect(0.012, 0.024, 0.005, 2), [(-0.045, y0 - 0.008, 0), (0, y0 + 0.004, 0), (0.045, y0 - 0.008, 0)]), color='#c9b9a2')
    if scarf is not None:       # once round the collar, ends hanging unequally
        c_ = lin(scarf)
        k.add('fabric', loft([[((0.052 + 0.012 * f) * math.cos(i / 16 * TAU), y0 - 0.012 + dy + 0.016 * math.sin(i / 16 * TAU + 0.5) * f, -(0.042 + 0.014 * f) * (0.45 + 0.55 * thin) * math.sin(i / 16 * TAU)) for i in range(16)] for dy, f in ((-0.030, 0.75), (-0.022, 1.25), (-0.004, 1.45), (0.014, 1.2), (0.022, 0.7))], caps=False, sharp=80, soft=True), color=c_, uv='box', cull=False)
        for q, L in ((-1, body * 0.44), (1, body * 0.34)):
            P = []
            for u in np.linspace(0, 1, 9):
                hw_ = 0.021 + 0.009 * min(1, u * 2.2)
                zc = (0.054 + 0.030 * min(1, u * 2.5)) * (0.5 + 0.5 * thin)
                P.append([(q * (0.020 + 0.022 * u ** 0.7) + a * hw_ + 0.004 * math.sin(u * 7 + q), y0 - 0.020 - L * u, zc + 0.0065 * math.cos(a * 2.6 + q) * (1 - 0.4 * u) + 0.003 * math.sin(9 * u + a * 2)) for a in (-1, -0.6, -0.2, 0.2, 0.6, 1)])
            k.add('fabric', sheet(np.array(P[::-1]), sharp=80, soft=True), color=c_.shade(0.94 if q > 0 else 1.0), uv='box', cull=False)
            e = np.array(P[-1])
            for m in range(7):
                a = e[0] + (e[-1] - e[0]) * (m + 0.5) / 7
                k.add('fabric', plane(0.0042, 0.024), at=(a[0], a[1] - 0.010, zc + 0.002), rot=(0, 0, k.r(-9, 9)), color=c_.shade(0.8), cull=False, uv='box', crevice=0)


def _shoe(k: Kit, L=0.29, col: Col = '#4a2a1a', left=False, slot='leather') -> None:
    """Oxford shoe standing on y = 0, toe towards +Z."""
    c = lin(col)
    st = [(0.00, 0.020, 0.048, 0.000), (0.05, 0.030, 0.060, 0.000), (0.16, 0.034, 0.066, 0.001), (0.30, 0.033, 0.066, 0.002), (0.42, 0.031, 0.066, 0.003), (0.54, 0.034, 0.058, 0.004),
          (0.66, 0.040, 0.044, 0.005), (0.78, 0.042, 0.035, 0.006), (0.89, 0.036, 0.030, 0.005), (0.96, 0.024, 0.025, 0.003), (1.0, 0.010, 0.018, 0.002)]
    n = 12
    y0 = 0.018
    rings = []
    for t, a, hh, sh in st:
        r = []
        for i in range(n):
            q = i / n * TAU
            cx, sy = math.cos(q), math.sin(q)
            yy = y0 + (hh * abs(sy) ** 0.72 if sy > 0 else 0.0)
            r.append(((-1 if left else 1) * sh + a * math.copysign(abs(cx) ** 0.62, cx) * (1 - 0.30 * max(0, sy) ** 2), yy, (t - 0.5) * L))
        rings.append(r)
    g = loft(rings, sharp=80, soft=True)
    k.add(slot, g if g.face_normals()[0][0][2] < 0 or True else g, color=c, uv='box')
    # sole welt and heel, laces, the dark opening with its padded rim
    plan = [((-1 if left else 1) * sh + (a + 0.004), (t - 0.5) * L) for t, a, hh, sh in st] + [((-1 if left else 1) * sh - (a + 0.004), (t - 0.5) * L) for t, a, hh, sh in st[::-1]]
    k.add('rubber', prism([(p, -q) for p, q in plan], 0.007, 0.0015, 1).rot(x=-90), at=(0, y0 - 0.0015, 0), color='#1b1512', uv='box')
    k.add('rubber', box(0.062, 0.015, L * 0.27, 0.003, 1), at=(0, 0.0075, -L * 0.36), color='#15110f')
    top = y0 + 0.0675
    k.add('plastic', disc(1.0, 14).scale(0.021, 1, L * 0.15), at=(0, top - 0.0005, -L * 0.23), color='#0b0807', cull=False, crevice=0, uv='box')
    k.add(slot, tube([(0.0225 * math.cos(q), 0.004 * math.sin(q) ** 2, L * 0.155 * math.sin(q)) for q in np.linspace(0, TAU, 15)[:-1]], 0.0036, 6, closed=True, smooth=0), at=(0, top - 0.002, -L * 0.23), color=c.shade(0.8))
    for i in range(4):
        z_ = L * (-0.055 + 0.043 * i)
        k.add('fabric', rod((-0.015, 0, 0.004), (0.015, 0, -0.004), 0.0019, 5), at=(0, y0 + float(np.interp(z_ / L + 0.5, [s[0] for s in st], [s[2] for s in st])) + 0.0012, z_), color='#1d1613')


def _suit(k: Kit, H: float, W: float, color: Col, visor: Col = '#20262b') -> None:
    """Protective overall hanging from the origin (hanger hook) down to −H: hood, taped seams, gauntlets."""
    c = lin(color)
    k.add('metal', tube([(0, 0.0, 0), (0.012, 0.012, 0), (0.0, 0.026, 0), (-0.012, 0.014, 0)], 0.0022, 6, 4), color=C.steel)
    k.add('metal', rod((0, 0.004, 0), (0, -0.05, 0), 0.002, 6), color=C.steel)
    y0 = -0.045
    sh = min(0.19, W * 0.42)
    body = H * 0.47
    ph = k.r(0, 9)
    n = 20
    # torso: (fraction from hem to neck, half width, half depth)
    key = np.array([(0.0, 0.86, 0.074), (0.10, 0.87, 0.082), (0.24, 0.80, 0.080), (0.36, 0.72, 0.070), (0.42, 0.72, 0.069), (0.55, 0.82, 0.080), (0.72, 0.90, 0.082), (0.84, 0.91, 0.074), (0.92, 0.80, 0.064), (0.97, 0.52, 0.054), (1.0, 0.34, 0.048)])

    def ring(t, grow=0.0):
        w_, d_ = np.interp(t, key[:, 0], key[:, 1]) * sh, np.interp(t, key[:, 0], key[:, 2])
        y = y0 - body * (1 - t)
        out = []
        for i in range(n):
            a = i / n * TAU
            ca, sa = math.cos(a), math.sin(a)
            e = 2 / 2.35
            fold = 0.008 * math.sin(3 * a + ph) * (1 - t) + 0.0045 * math.sin(7 * a + 2 * ph + t * 9) * (1 - t * 0.7)
            pinch = 0.0055 * math.sin(t * 60 + 2.0 * math.sin(a * 2 + ph)) * math.exp(-((t - 0.40) / 0.14) ** 2)
            r_ = 1 + (fold + pinch) / 0.08 * 0.62
            droop = -0.010 * abs(ca) * max(0, t - 0.86) / 0.14
            out.append(((w_ + grow) * math.copysign(abs(ca) ** e, ca) * (1 + (r_ - 1) * 0.35), y + droop, -(d_ + grow) * math.copysign(abs(sa) ** e, sa) * r_))
        return out
    k.add('fabric', loft([ring(t) for t in (0.0, 0.06, 0.13, 0.21, 0.29, 0.345, 0.39, 0.43, 0.49, 0.57, 0.66, 0.75, 0.83, 0.89, 0.94, 0.975, 1.0)], sharp=80, soft=True), color=c, uv='box')
    # reflective waist band and taped yoke follow the cloth
    for t0, t1, cc in ((0.385, 0.425, '#d8dcdc'), (0.372, 0.385, '#d9601f'), (0.425, 0.438, '#d9601f')):
        k.add('gloss', loft([ring(t0, 0.0022), ring(t1, 0.0022)], caps=False, sharp=80), color=cc, uv='box', cull=False, crevice=0.2)
    # storm flap down the front, with press studs
    fl = []
    for t in np.linspace(0.02, 0.93, 13):
        R_ = np.array(ring(t))
        z = np.interp(0.0, R_[n // 2 + 1:n][:, 0], R_[n // 2 + 1:n][:, 2])
        y = R_[:, 1].mean()
        fl.append([(-0.013, y, z + 0.0015), (-0.008, y, z + 0.0045), (0.010, y, z + 0.0045), (0.015, y, z + 0.0012)])
    k.add('fabric', sheet(np.array(fl), sharp=50), color=c.shade(0.86), uv='box', cull=False)
    for i in (2, 5, 8, 11):
        x_, y_, z_ = (np.array(fl[i][1]) + np.array(fl[i][2])) / 2
        k.add('metal', disc(0.0042, 8, axis='z'), at=(x_, y_, z_ + 0.0006), color='#c4c9cd', cull=False, uv='box')
    for s in (-1, 1):
        # sleeves grow out of the shoulder; cuffs taped to long gauntlets
        a0 = np.array([s * sh * 0.66, y0 - 0.074, 0.0])
        pts = [a0, a0 + (s * sh * 0.22, -0.045, 0.002), a0 + (s * sh * 0.34, -0.13, 0.008), a0 + (s * sh * 0.38, -H * 0.22, 0.012), a0 + (s * sh * 0.36, -H * 0.33, 0.024), a0 + (s * sh * 0.33, -H * 0.41, 0.034)]
        P = catmull(pts, 4)
        k.add('fabric', tube(P, 0.043, 11, smooth=0, caps='round', scale=lambda t: (1.12 - 0.34 * t) * (0.74 + 0.26 * min(1.0, t * 5)) + 0.075 * math.sin(t * 44 + ph) * (0.25 + t) + 0.05 * math.exp(-((t - 0.55) / 0.07) ** 2)).shade(80, True), color=c.shade(0.97), uv='box')
        e, d_ = P[-1], (P[-1] - P[-3]) / np.linalg.norm(P[-1] - P[-3])
        k.add('gloss', cyl(0.0345, 0.022, seg=12, caps='none').align(d_, e - d_ * 0.004), color='#d9601f')
        gl = [e, e + d_ * 0.05 + (0, 0, 0.004), e + d_ * 0.095 + (0, 0, 0.012), e + d_ * 0.14 + (0, 0, 0.022), e + d_ * 0.17 + (0, 0, 0.030)]
        k.add('rubber', tube(gl, 0.033, 10, 3, caps='round', scale=lambda t: 0.98 - 0.12 * math.sin(t * 3) + 0.10 * math.exp(-((t - 0.62) / 0.16) ** 2) - 0.45 * max(0, t - 0.8) / 0.2), color='#2a6a60')
        k.add('rubber', tube([e + d_ * 0.075 + (-s * 0.016, 0, 0.02), e + d_ * 0.11 + (-s * 0.034, 0, 0.034), e + d_ * 0.135 + (-s * 0.034, 0, 0.044)], 0.0105, 8, 3, caps='round'), color='#2a6a60')
        # legs with a knee that has been knelt on
        L0, L1 = y0 - body + 0.05, y0 - H + 0.20
        lp = [np.array([s * (sh * 0.43 - 0.012 * t), L0 + (L1 - L0) * t, 0.012 * math.sin(t * 3.4 + 0.4)]) for t in np.linspace(0, 1, 15)]
        k.add('fabric', tube(lp, 0.069, 13, smooth=0, scale=lambda t: (1.02 - 0.15 * t) * (0.80 + 0.20 * min(1.0, t * 7)) + 0.030 * math.sin(t * 47 + s + ph) * (0.35 + 0.8 * t) + 0.045 * math.exp(-((t - 0.45) / 0.06) ** 2)).shade(80, True), color=c.shade(0.95), uv='box')
        k.add('gloss', cyl(0.0685, 0.020, seg=14, caps='none'), at=lp[9], color='#d8dcdc')
        k.add('plastic', disc(0.052, 12).rot(x=180), at=lp[-1] - (0, 0.0006, 0), color='#141618', cull=False, uv='box')
    # chest badge, hood with a taped rim and a curved visor, collar
    with k.frame(at=(sh * 0.42, y0 - body * 0.30, 0.0835), rot=(-3, 8, 0)):
        k.add('paper', plane(0.062, 0.030), color='#f2efe6', uv='box', cull=False, crevice=0)
        text(k, 'VISITOR', 0.0095, at=(0, 0.004, 0.0003), color='#22303f')
        text(k, 'WASH TWICE', 0.0045, at=(0, -0.008, 0.0003), color='#22303f')
    hy = y0 + 0.058
    k.add('fabric', loft([[(0.062 * f * math.cos(i / 14 * TAU), y0 + dy, -0.052 * f * math.sin(i / 14 * TAU)) for i in range(14)] for dy, f in ((-0.012, 1.12), (0.004, 1.02), (0.018, 1.10))], caps=False, sharp=80), color=c.shade(0.9), uv='box', cull=False)
    k.add('fabric', sphere(0.102, 18, 11).scale(0.90, 1.08, 0.86).noise(0.005, 14, 3).shade(90, True), at=(0, hy, -0.008), color=c, uv='box')
    vis = lambda r_, f: [[(r_ * math.sin(a) * math.cos(b) * 0.90, r_ * math.sin(b) * 1.02, r_ * math.cos(a) * math.cos(b) * 0.90) for a in np.linspace(-58 * f, 58 * f, 11) * DEG] for b in np.linspace(-24 * f - 3, 30 * f - 3, 7) * DEG]
    k.add('rubber', sheet(np.array(vis(0.1068, 1.0)), sharp=80), at=(0, hy, -0.006), color='#17191c', cull=False, uv='box')
    k.add('gloss', sheet(np.array(vis(0.1088, 0.88)), sharp=80), at=(0, hy, -0.006), color=visor, cull=False, uv='box')


@kind('locker', budget=22000)
def locker(k: Kit) -> None:
    """0 = single-tier steel staff lockers with a sloping top · 1 = two-tier steel · 2 = control cabinet: meters, lamps,
    selector switches, filter fans · 3 = four-tier box lockers · 4 = members' lockers: reeded oak doors under a band of open
    niches, painted carcass, brass numbers and pulls · 5 = glazed quarantine locker with hanging suits, lit inside. In every
    steel block one door is missing and shows what people keep at work.
    `color` = steel doors and body (0-3), carcass (4), body (5)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 6
    col = k.accent(*(('#4a6a72', '#4f6b80', '#6d757c', '#7a8a5e', '#2b3440', '#e4e6e3')))
    if st == 4:
        return _members_locker(k, col)
    if st == 5:
        return _hazmat_locker(k, col)
    if st == 2:
        return _equipment_cabinet(k, col)
    room = 0.010            # doors, handles and a door left ajar stay inside the box
    plinth = min(0.09, h * 0.07)
    cw = 0.30 if st != 3 else 0.32
    n = max(1, round(w / cw))
    tiers = {0: 1, 1: 2, 3: 4}[st]
    if h < 1.25:
        tiers = max(1, round(tiers * h / 1.8))
    count = n * tiers
    lite = count > 14
    cd = d - room
    zf = -d / 2 + cd        # plane of the door faces
    t = 0.016
    H = h - plinth
    slope = 0.11 if st == 0 and h > 1.5 and d > 0.35 else 0.0     # nothing can be left on top of a sloping top
    Hf = H - slope
    pw = (w - 0.022) / n
    # somebody's door has gone missing: never the outer column when there is a choice, on eye level when there are tiers
    gone = -1
    if count > 1 and pw > 0.2 and Hf / tiers > 0.2:
        gone = (1 if n == 3 else k.ri(0, n - 1) if n < 3 else k.ri(1, n - 2)) * tiers + (0 if tiers < 3 else 1)
    ajar = k.ri(0, count - 1)
    ajar = ajar if ajar != gone else (ajar + tiers) % count
    tie = (gone + tiers) % count if gone >= 0 else 0
    locked = {i for i in range(count) if k.r() < (0.22 if lite else 0.55)} - {ajar}
    k.overflow[4] = 0.018    # padlocks, and one door that never quite closes
    with k.frame(at=(0, k.y0, 0)):
        # plinth, set back, with adjustable feet
        k.add('paint', box(w - 0.012, plinth - 0.018, cd - 0.045).drop('py'), at=(0, 0.018 + (plinth - 0.018) / 2, -0.022 - room / 2), color='#17191c')
        for sx in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.05), 0, zf - 0.075)):
                hw.glide(k, 0.017, 0.010, stem=0.012)
        # carcass: folded steel, top with a rolled front lip
        zb, zc = -d / 2, zf - t
        k.add('paint', prism([(-zc, 0), (-zb, 0), (-zb, H), (-zc, Hf)], w, 0.0025, 2).rot(y=90).drop('pz'), at=(0, plinth, 0), color=col.shade(0.93), grain='y', uv='box')
        if slope:
            a = math.atan2(slope, zc - zb)
            with k.frame(at=(0, plinth + Hf, zc), rot=(a / DEG, 0, 0)):
                k.add('paint', box(w + 0.001, 0.0016, 0.05, 0.0006, 1), at=(0, 0.0012, -0.022), color=col.shade(0.9))
                k.add('paint', box(w + 0.001, 0.020, 0.0018, 0.0006, 1), at=(0, -0.008, 0.0032), color=col.shade(0.9))
        fr = 0.011
        k.add('paint', prism(rrect(w, Hf, 0.003, 2), 0.004, 0.0008, 1, holes=[rrect(w - 2 * fr, Hf - 2 * fr, 0.001, 1)]).drop('nz'), at=(0, plinth + Hf / 2, zf - t + 0.002), color=col.shade(0.93), uv='box')
        # one seam between every two columns: the lockers come in blocks
        ph = (Hf - 2 * fr) / tiers
        for i in range(n):
            if i:
                k.add('paint', box(0.010, Hf - 2 * fr, 0.004).drop('nz'), at=(-w / 2 + fr + pw * i, plinth + Hf / 2, zf - t + 0.0015), color=col.shade(0.88), grain='y')
            for j in range(tiers):
                m = i * tiers + (tiers - 1 - j)
                x = -w / 2 + fr + pw * (i + 0.5)
                y = plinth + fr + ph * (j + 0.5)
                fw, fh = pw - 0.007, ph - 0.006
                if m == gone:
                    with k.frame(at=(x, y, zf - t)):
                        lip = 0.014   # folded return of the opening, bare hinge pins, latch keeper, the note
                        k.add('paint', prism(rrect(pw, ph, 0.001, 1), 0.004, 0.0006, 1, holes=[rrect(pw - 2 * lip, ph - 2 * lip, 0.002, 1)]).drop('nz'), at=(0, 0, 0.0024), color=col.shade(0.9), uv='box')
                        for q in range(0 if ph < 0.5 else 1):
                            for f in (-0.36, 0.36):
                                k.add('metal', cyl(0.0032, 0.030, seg=6), at=(-pw / 2 + 0.006, fh * f, 0.0075), color='#b9bec3')
                        k.add('metal', box(0.004, 0.05, 0.012, 0.001, 1), at=(pw / 2 - lip - 0.001, 0.0, -0.004), color='#aeb4b9')
                        _cell(k, pw - 2 * lip, ph - 2 * lip, zc - zb - 0.010, col, k.v // 6 + st + n)
                        if ph > 0.55:
                            with k.frame(at=(pw * 0.20, ph / 2 - 0.036, 0.0062), rot=(-1.5, 0, -4)):
                                k.add('paper', plane(0.098, 0.056), color='#efd98a', cull=False, uv='box', crevice=0)
                                text(k, 'DOOR ON LOAN', 0.0092, at=(0, 0.009, 0.0002), color='#23314a', fit=0.086)
                                text(k, 'TO 12A. SINCE MARCH.', 0.0058, at=(0, -0.010, 0.0002), color='#23314a', fit=0.086)
                    continue
                dark(k, pw, ph, at=(x, y, zf - t - 0.004))
                open_ = 2.0 if m == ajar and fw < 0.4 else k.r(0, 0.15)
                with k.frame(at=(x - fw / 2, y, zf - t), rot=(0, -open_, 0)):
                    with k.frame(at=(fw / 2, 0, 0)):
                        _steel_door(k, fw, fh, t, col.shade(k.r(0.965, 1.02)), m, st, lite, m in locked)
                # hinge knuckles on the left
                for f in ((-0.36, 0.36) if fh < 0.9 or lite else (-0.4, 0, 0.4)):
                    k.add('paint', cyl(0.004, 0.042, seg=5 if lite else 6), at=(x - fw / 2 - 0.0022, y + fh * f, zf - 0.0045), color=col.shade(0.85), crevice=0.5)
                if m == tie and fw > 0.2 and fh > 0.75:
                    _necktie(k, x + fw / 2 - 0.034, y - fh * 0.12, zf + (0.012 if m == ajar else 0.002), '#7a2622')
        # what has been put on top and forgotten: a sun-bleached outline and a sticker on the flank
        if d > 0.3:
            for s in (-1, 1):
                k.add('paint', prism(rrect(cd - t - 0.09, Hf - 0.11, 0.014, 3), 0.0016, 0.0007, 1).drop('nz').rot(y=90 * s), at=(s * (w / 2 + 0.0002), plinth + Hf / 2, -d / 2 + (cd - t) / 2), color=col.shade(0.93), uv='box')
                with k.frame(at=(s * (w / 2 + 0.0002), plinth + 0.02, -d / 2 + (cd - t) / 2), rot=(0, 90 * s, 0)):
                    chips(k, 8, cd - t - 0.02, 0.05, 0.007, edge=True)
            with k.frame(at=(w / 2 + 0.0018, plinth + H * 0.72, 0.0), rot=(0, 90, 0)):
                k.decal('notice', 0.12, 0.144, rot=(0, 0, -2.4))


def _steel_door(k: Kit, fw, fh, t, col, m, st, lite, locked) -> None:
    """One folded door, hinge edge at −x, back plane z = 0."""
    k.add('paint', box(fw, fh, t, 0.0022, 1 if lite else 2), at=(0, 0, t / 2), color=col, grain='y', uvo=(0.37 * m, 0.21 * m))
    with k.frame(at=(0, 0, t)):
        # shallow pressed field: stiffens the sheet and catches the light
        if fh > 0.5 and not lite:
            k.add('paint', prism(rrect(fw - 0.05, fh - 0.06, 0.012, 3), 0.0024, 0.0011, 1).drop('nz'), at=(0, 0, 0.0012), color=col, uv='box')
        z = 0.0024 if fh > 0.5 and not lite else 0.0
        with k.frame(at=(0, 0, z)):
            lw = min(0.15, fw * 0.55)
            nl = 6 if fh > 1.2 else 4 if fh > 0.6 and not lite else 3
            if fh > 0.3:
                with k.frame(at=(0, fh / 2 - 0.07 - nl * 0.009, 0)):
                    louvre_row(k, lw, nl, color=col)
            if fh > 0.6:
                with k.frame(at=(0, -fh / 2 + 0.07 + nl * 0.009, 0)):
                    louvre_row(k, lw, nl, color=col)
            # number plate and card
            top = fh / 2 - 0.07 - nl * 0.018 - 0.05 if fh > 0.3 else fh / 2 - 0.045
            k.add('metal', prism(rrect(0.062, 0.036, 0.004, 1), 0.0014).drop('nz') if lite else prism(rrect(0.062, 0.036, 0.004, 2), 0.0014, 0.0004, 1).drop('nz'), at=(0, top, 0.0007), color='#cfd3d6', uv='box')
            text(k, _number(m + 1), 0.021, at=(0, top, 0.0016), color='#16181b', weight=0.2, seg=2 if lite else 3)
            for sx in (-1, 1) if not lite else ():
                k.add('metal', disc(0.0022, 7, axis='z'), at=(sx * 0.026, top, 0.0017), color='#7d838a', cull=False, crevice=0, uv='box')
            if fh > 0.55 and not (lite and m % 4):
                cy = top - 0.055
                k.add('metal', prism(rrect(0.092, 0.027, 0.002, 1), 0.0016, 0.0004, 1, holes=[rrect(0.083, 0.018, 0.001, 1)]).drop('nz'), at=(0, cy, 0.0008), color='#b9bec3', uv='box')
                k.add('paper', plane(0.085, 0.020), at=(0, cy, 0.0004), color='#ece6d6', cull=False, crevice=0.3, uv='box')
                text(k, NAMES[(m * 5 + k.v) % len(NAMES)], 0.0085, at=(k.r(-0.003, 0.003), cy, 0.0006), rot=(0, 0, k.r(-1, 1)), color='#23314a', fit=0.074)
            # lift latch in a recessed cup, hasp and padlock
            hx = fw / 2 - 0.040
            hy = -0.02 if fh > 0.6 else -fh * 0.12
            ch = min(0.135, fh * 0.42)
            with k.frame(at=(hx, hy, 0)):
                if lite:        # long rows: the well is painted on its frame
                    k.add('metal', prism(rrect(0.044, ch + 0.008, 0.009, 1), 0.0030).drop('nz'), at=(0, 0, 0.0015), color='#aeb4b9', uv='box')
                    k.add('plastic', prism(rrect(0.031, ch - 0.005, 0.005, 1), 0.0004).drop('nz'), at=(0, 0, 0.0036), color='#101114', uv='box', cull=False, crevice=0)
                else:
                    k.add('plastic', prism(rrect(0.036, ch, 0.006, 2), 0.0004).drop('nz'), at=(0, 0, 0.0003), color='#101114', uv='box', cull=False, crevice=0)
                    k.add('metal', prism(rrect(0.044, ch + 0.008, 0.009, 1 if lite else 2), 0.0036, 0.0 if lite else 0.0010, 1, holes=[rrect(0.031, ch - 0.005, 0.005, 1 if lite else 2)]).drop('nz'), at=(0, 0, 0.0018), color='#aeb4b9', uv='box')
                k.add('metal', box(0.018, ch * 0.5, 0.007, 0.0024, 1), at=(0, ch * 0.12, 0.0042), color='#d2d6da')
                if not lite or locked:
                    k.add('metal', torus(0.007, 0.0017, 7 if lite else 9, 4 if lite else 5).rot(x=90).rot(y=90), at=(0, -ch * 0.24, 0.006), color='#b9bec4', cull=False)
                if locked:
                    with k.frame(at=(0, -ch * 0.24 + 0.004, 0.0052), rot=(-3, k.r(-8, 8), k.r(-7, 7))):
                        padlock(k, 0.72, body='#ffffff' if m % 3 else '#aeb4ba', slot='brass' if m % 3 else 'metal')
            if not lite:
                with k.frame(at=(hx - 0.004, hy, 0)):
                    chips(k, 9, 0.07, ch + 0.06, 0.005, edge=True)
            if fh > 0.34 and fw > 0.22 and m % (9 if lite else 4) == 3:
                sy = (top - 0.085 - fh / 2 + 0.11 + nl * 0.018) / 2 if fh > 0.6 else -fh * 0.22
                with k.frame(at=(-fw * 0.14, min(top - 0.12, sy + 0.12) if fh > 0.6 else sy, 0), rot=(0, 0, k.r(-14, 14))):
                    _sticker(k, m // 4 + k.v, 0.066 if fh > 0.5 else 0.05)
        if not lite:
            chips(k, 12, fw - 0.004, fh - 0.004, 0.008, edge=True)
            with k.frame(at=(0, -fh / 2 + 0.02, 0)):
                chips(k, 5, fw * 0.9, 0.03, 0.005)


def _selector(k: Kit, at, a, names, r=0.017) -> None:
    """Rotary switch with an engraved legend plate; `a` = pointer angle."""
    with k.frame(at=at):
        k.add('metal', prism(rrect(r * 3.2, r * 3.4, 0.003, 2), 0.0014, 0.0004, 1).drop('nz'), at=(0, r * 0.22, 0.0007), color='#c9cdd1', uv='box')
        k.add('plastic', cyl(r, 0.008, seg=20, axis='z', bevel=0.0015, bseg=1), at=(0, 0, 0.0052), color='#1b1d20')
        with k.frame(at=(0, 0, 0.009), rot=(0, 0, a)):
            k.add('plastic', box(r * 0.62, r * 1.9, 0.014, 0.003, 2), at=(0, 0, 0.007), color='#26292e')
            k.add('paint', plane(0.0022, r * 0.7), at=(0, r * 0.5, 0.0143), color='#f2efe6', cull=False, crevice=0, uv='box')
        for s, q in zip((-1, 1), names):
            text(k, q, 0.0062, at=(s * r * 0.92, r * 1.52, 0.0016), color='#1b1d20', fit=r * 1.35)


def _pilot(k: Kit, at, c, r=0.0095, blink=None) -> None:
    with k.frame(at=at):
        k.add('chrome', torus(r * 1.18, r * 0.24, 14, 5).rot(x=90), at=(0, 0, 0.0012), color='#c4c9cd', cull=False)
        k.add('glow', sphere(r * 1.7, 10, 3, 52, 90).rot(x=90), at=(0, 0, -r * 1.05), color=c, blink=blink, cull=False)


def _filter_fan(k: Kit, s: float) -> None:
    """Ventilation filter on the XY plane: moulded frame, downward slats over a dark filter mat."""
    k.add('plastic', prism(rrect(s, s, 0.010, 3), 0.012, 0.003, 2, holes=[rrect(s - 0.034, s - 0.034, 0.005, 2)]).drop('nz'), at=(0, 0, 0.006), color='#565c64', uv='box')
    k.add('plastic', plane(s - 0.03, s - 0.03), at=(0, 0, 0.0008), color='#070809', cull=False, crevice=0, uv='box')
    n = max(4, round((s - 0.036) / 0.021))
    p = (s - 0.036) / n
    for i in range(n):
        y = (i - (n - 1) / 2) * p
        v = [(-s / 2 + 0.016, y + p * 0.20, 0.0030), (s / 2 - 0.016, y + p * 0.20, 0.0030), (s / 2 - 0.016, y - p * 0.34, 0.0085), (-s / 2 + 0.016, y - p * 0.34, 0.0085), (-s / 2 + 0.016, y - p * 0.38, 0.0060), (s / 2 - 0.016, y - p * 0.38, 0.0060)]      # half the pitch stays open: dark lines from any height
        k.add('plastic', Geo(v, [(3, 2, 1, 0), (4, 5, 2, 3)], sharp=30), color='#6d737b', uv='box', cull=False, crevice=0.3)


def _sticker(k: Kit, i: int, s=0.062) -> None:
    """Round or square sticker on the XY plane, a little scuffed at the rim."""
    a, b, bg, ink = STICKERS[i % 4]
    if i % 2:
        k.add('paint', disc(s / 2, 24, axis='z'), at=(0, 0, 0.0003), color=bg, cull=False, crevice=0, uv='box')
        n = 24
        ring = [(s * q * math.cos(j / n * TAU), s * q * math.sin(j / n * TAU), 0.0006) for q in (0.455, 0.435) for j in range(n)]
        k.add('paint', Geo(ring, [(j, (j + 1) % n, n + (j + 1) % n, n + j) for j in range(n)]), color=ink, cull=False, crevice=0, uv='box')
    else:
        k.add('paint', prism(rrect(s * 1.25, s * 0.66, 0.005, 3), 0.0004).drop('nz'), at=(0, 0, 0.0002), color=bg, cull=False, crevice=0, uv='box')
    text(k, a, s * 0.15, at=(0, s * 0.10, 0.0007), color=ink, fit=s * (0.72 if i % 2 else 1.1), weight=0.19)
    text(k, b, s * 0.095, at=(0, -s * 0.12, 0.0007), color=ink, fit=s * (0.66 if i % 2 else 1.1))


def _equipment_cabinet(k: Kit, col) -> None:
    """Control cabinet: instrument door with meters, lamps and switches, filter fans, lifting eyes. Things that hum."""
    w, h, d = k.w, k.h, k.d
    room = 0.016
    eyes = 0.042 if h > 1.3 else 0.0
    base = 0.09 if h > 0.7 else 0.05
    cd = d - room
    zf = -d / 2 + cd
    t = 0.022
    n = max(1, round(w / 0.62))
    top = h - eyes
    H = top - base
    k.overflow[4] = 0.022      # selector knobs and the emergency stop
    with k.frame(at=(0, k.y0, 0)):
        # channel base with fork openings
        k.add('paint', box(w - 0.02, base, cd - 0.03).drop('py'), at=(0, base / 2, -room / 2), color='#1d2024')
        for s in (-1, 1):
            k.add('plastic', prism(rrect(min(0.16, w * 0.18), base * 0.45, 0.006, 2), 0.0006).drop('nz'), at=(s * w * 0.24, base * 0.5, -room / 2 + (cd - 0.03) / 2 + 0.0004), color='#050506', cull=False, crevice=0, uv='box')
            with k.frame(at=(s * (w / 2 - 0.045), base * 0.5, -room / 2 + (cd - 0.03) / 2)):
                hw.screw(k, 0.008, 'hex')
        k.add('paint', box(w, H - 0.02, cd - t, 0.003, 2).drop('pz'), at=(0, base + (H - 0.02) / 2, -d / 2 + (cd - t) / 2), color=col.shade(0.95), grain='y')
        k.add('paint', slab(w, 0.024, cd, corner=0.006, ease=0.006, seg=2), at=(0, top - 0.012, -room / 2), color=col.shade(0.9), uv='box')
        if eyes:
            for sx in (-1, 1):
                for sz in (-1, 1):
                    with k.frame(at=(sx * (w / 2 - 0.045), top, sz * (cd / 2 - 0.05) - room / 2)):
                        k.add('metal', cyl(0.014, 0.008, seg=14, bevel=0.002, bseg=1), at=(0, 0.004, 0), color='#aab0b6')
                        k.add('metal', torus(0.0125, 0.0042, 14, 6).rot(x=90), at=(0, 0.0245, 0), rot=(0, 45 * sx * sz, 0), color='#aab0b6')
        for s in (-1, 1):       # breathing flanks
            with k.frame(at=(s * w / 2, base + H * 0.80, -room / 2 - t / 2), rot=(0, 90 * s, 0)):
                louvre_row(k, min(0.30, cd * 0.55), max(3, min(8, int(H * 0.11 / 0.018))), color=col.shade(0.95))
        dark(k, w - 0.01, H - 0.03, at=(0, base + (H - 0.02) / 2, zf - t - 0.003))
        dw = (w - 0.012) / n
        fh = H - 0.036
        cy = base + 0.006 + fh / 2
        for i in range(n):
            x = -w / 2 + 0.006 + dw * (i + 0.5)
            fw = dw - 0.006
            sg = 1 if i % 2 == 0 else -1     # handle side: pairs close against each other
            with k.frame(at=(x, cy, zf - t / 2 + k.r(-0.0006, 0.0004))):
                k.add('paint', box(fw, fh, t, 0.0035, 2), color=col, grain='y', uvo=(0.4 * i, 0.1))
                with k.frame(at=(0, 0, t / 2)):
                    # swing handle in its dish
                    with k.frame(at=(sg * (fw / 2 - 0.040), fh * 0.02 if fh > 1.2 else 0.0, 0)):
                        L = min(0.20, fh * 0.32)
                        k.add('plastic', prism(rrect(0.040, L + 0.036, 0.014, 4), 0.005, 0.0016, 1).drop('nz'), at=(0, 0, 0.0025), color='#1c1f23', uv='box')
                        k.add('plastic', prism(rrect(0.025, L, 0.010, 3), 0.009, 0.003, 2).drop('nz'), at=(0, 0.002, 0.0075), color='#3b4046', uv='box')
                        k.add('chrome', cyl(0.0068, 0.002, seg=12, axis='z'), at=(0, -L / 2 + 0.016, 0.0126), color=C.steel)
                        k.add('plastic', box(0.0014, 0.008, 0.0004), at=(0, -L / 2 + 0.016, 0.0138), color=C.black, cull=False, crevice=0)
                    for f in (-0.4, 0.0, 0.4) if fh > 1.2 else (-0.36, 0.36):
                        k.add('metal', cyl(0.0065, 0.06, seg=10, bevel=0.0015, bseg=1), at=(-sg * (fw / 2 - 0.001), fh * f, t / 2 * 0 + 0.0015), color='#8f959b')
                    fs = min(0.25, fw * 0.36, fh * 0.30)
                    yb = -fh / 2 + 0.05 + fs / 2
                    if i % 3 == 0:
                        _instrument_panel(k, fw, fh, k.v + i, yb + fs / 2 + 0.05)
                        for sx in ((-0.5, 0.5) if fw > 0.55 and fh > 0.9 else (0,)):
                            with k.frame(at=(sx * (fs + 0.04), yb, 0)):
                                _filter_fan(k, fs) if fh > 0.75 else louvre_row(k, fs, 4, color=col)
                    elif i % 3 == 2:
                        for y_ in (yb, fh / 2 - 0.06 - fs / 2):
                            with k.frame(at=(0, y_, 0)):
                                _filter_fan(k, fs)
                        with k.frame(at=(0, (yb + fh / 2 - 0.06 - fs / 2) / 2, 0)):
                            text(k, 'EXHALE', 0.030, color=col.shade(0.42), stencil=True, fit=fw * 0.5)
                    else:
                        pw_ = min(0.24, fw * 0.55)
                        plate(k, pw_, pw_ * 0.52, [('DANGER', 1.5), 'HIGH VOLTAGE', 'LOW MORALE'], at=(0.0, fh / 2 - min(0.17, fh * 0.2), 0), ground=YELLOW, ink='#15161a', border=True)
                        with k.frame(at=(0, yb, 0)):
                            _filter_fan(k, fs)
                        if fh > 1.0:
                            text(k, 'RESERVED FOR', 0.034, at=(0, fh * 0.07, 0.0002), color=col.shade(0.42), stencil=True, fit=fw * 0.6)
                            text(k, 'FUTURE HEAT', 0.034, at=(0, fh * 0.07 - 0.055, 0.0002), color=col.shade(0.42), stencil=True, fit=fw * 0.6)
                    chips(k, 9, fw - 0.004, fh - 0.004, 0.009, edge=True)


def _reeded_door(k: Kit, fw, fh, t, i) -> None:
    """Oak door whose field is a run of half-round reeds between flat rails; front face at z = t / 2."""
    dp = 0.006
    k.add('oak', box(fw, fh, t - dp, 0.0012, 1), at=(0, 0, -dp / 2), color=grey(0.90), grain='y', uvo=(0.41 * i, 0.0))
    m = max(5, round((fw - 0.036) / 0.0185))
    p = (fw - 0.036) / m
    y1 = fh / 2 - 0.040
    z = t / 2 - dp
    for y, hh in ((fh / 2 - 0.019, 0.038), (-fh / 2 + 0.019, 0.038)):
        k.add('oak', box(fw, hh, dp + 0.001, 0.0014, 2).drop('nz'), at=(0, y, z + dp / 2 - 0.0005), color=grey(k.r(0.93, 1.03)), grain='x', uvo=(k.r(0, 3), 0.2))
    for s in (-1, 1):
        k.add('oak', box(0.017, 2 * y1 + 0.0006, dp + 0.001, 0.0014, 2).drop('nz ny py'), at=(s * (fw / 2 - 0.0085), 0, z + dp / 2 - 0.0005), color=grey(k.r(0.93, 1.03)), grain='y')
    xs, zs = [], []
    for j in range(m):
        for q in (0.0, 0.16, 0.5, 0.84):
            xs.append(-fw / 2 + 0.018 + p * (j + q))
            zs.append(z + 0.0004 + dp * 0.92 * math.sin(math.pi * q) ** 0.55)
    xs.append(fw / 2 - 0.018)
    zs.append(z + 0.0004)
    k.add('oak', sheet(np.array([[(a, y, b) for a, b in zip(xs, zs)] for y in (-y1, y1)]), sharp=66, grain='rows'), color=grey(k.r(0.96, 1.04)), grain='y', uv='box', uvo=(0.41 * i + 0.3, 0.1), cull=False,
          vcol=lambda P, N: 0.52 + 0.50 * np.clip((P[:, 2] - P[:, 2].min()) / max(1e-6, np.ptp(P[:, 2])), 0, 1) ** 0.7)     # grooves gather shade and polish


def _instrument_panel(k: Kit, fw, fh, seed, floor_) -> None:
    """Bezel with two dials and a display, a row of lamps with engraved names, switches and the big red button."""
    pw = min(0.44, fw * 0.74)
    y1 = fh / 2 - min(0.10, fh * 0.09)
    avail = y1 - floor_
    big = avail > 0.42 and pw > 0.24
    ph = min(0.20 if big else 0.13, avail)
    with k.frame(at=(0, y1 - ph / 2, 0)):
        k.add('plastic', prism(rrect(pw, ph, 0.010, 3), 0.009, 0.003, 2).drop('nz'), at=(0, 0, 0.0045), color='#22262b', uv='box')
        r = min(0.046, ph * 0.30)
        gx = pw / 2 - r - 0.022
        for q in (0, 1) if big else (0,):
            with k.frame(at=(gx - q * (2 * r + 0.018), ph * 0.10, 0.009)):
                k.add('chrome', torus(r, 0.0036, 24, 6).rot(x=90), color='#c4c9cd', cull=False)
                dial(k, r * 0.98, at=(0, 0, 0.0004), rot=(0, 0, 0))
                text(k, ('HUM', 'DRAW')[q], 0.0082, at=(0, -r - 0.017, 0.0002), color='#d9dcdc')
        lw = pw - (2 * r + 0.018) * (2 if big else 1) - 0.052
        lx = -pw / 2 + 0.020 + lw / 2
        k.decal('lcd0' if seed % 4 else 'lcd1', lw, min(lw * 0.375, ph * 0.5), at=(lx, ph * 0.16, 0.0092))
        text(k, 'LOAD: OPINIONS', 0.0085, at=(lx, -ph * 0.30, 0.0092), color='#c9d0d4', fit=lw)
    if not big:
        for j, c in enumerate(((0.25, 2.6, 0.7), (2.6, 1.3, 0.15), (0.35, 0.05, 0.04))):
            if avail > ph + 0.05:
                _pilot(k, ((j - 1) * 0.045, y1 - ph - 0.034, 0), c, 0.008, (0.7, 0.3) if j == 1 else None)
        return
    # lamps
    y = y1 - ph - 0.052
    m = max(4, int(pw / 0.075))
    names = ('ON', 'STILL ON', 'WARM', 'FINE', 'FINE?', 'ASK', 'NO')
    cs = ((0.25, 2.6, 0.7), (0.25, 2.6, 0.7), (2.6, 1.3, 0.15), (0.25, 2.6, 0.7), (2.6, 1.3, 0.15), (0.06, 0.07, 0.09), (0.35, 0.05, 0.04))
    for j in range(m):
        x = (j - (m - 1) / 2) * pw / m
        _pilot(k, (x, y, 0), cs[j % 7], 0.0098, (0.6, 0.3) if j == 4 else None)
        k.add('metal', prism(rrect(0.046, 0.013, 0.002, 1), 0.001).drop('nz'), at=(x, y - 0.026, 0.0005), color='#c9cdd1', uv='box', cull=False)
        text(k, names[j % 7], 0.0068, at=(x, y - 0.026, 0.0012), color='#1b1d20', fit=0.040)
    # switches and the button everybody wants to press
    y -= 0.088
    if y - 0.05 > floor_:
        for j, (a, nm) in enumerate(((42, ('OFF', 'ON')), (-42, ('BUSY', 'BUSIER')), (42, ('COLD', 'COLDER')))[: 3 if pw > 0.36 else 2]):
            _selector(k, (-pw / 2 + 0.040 + j * 0.082, y, 0), a, nm)
        with k.frame(at=(pw / 2 - 0.044, y, 0)):
            k.add('paint', prism(rrect(0.074, 0.074, 0.006, 3), 0.002, 0.0006, 1).drop('nz'), at=(0, 0, 0.001), color=YELLOW, uv='box')
            k.add('plastic', cyl(0.018, 0.014, seg=18, axis='z'), at=(0, 0, 0.008), color='#22252a')
            k.add('gloss', lathe([(0.012, 0.012), (0.021, 0.015), (0.0245, 0.019), (0.0235, 0.025), (0.014, 0.0285), (0, 0.0295)], 24, sharp=60).rot(x=90), color='#b3201a')
            text(k, 'NOT YET', 0.0068, at=(0, -0.031, 0.0022), color='#15161a', fit=0.06)
        y -= 0.075
    # mimic diagram: where the current is supposed to go
    mh = min(0.17, y - floor_ - 0.03)
    if mh > 0.10:
        with k.frame(at=(-0.0 if fw < 0.7 else -0.02, y - 0.012 - mh / 2, 0)):
            mw = pw * 0.92
            k.add('paint', prism(rrect(mw, mh, 0.004, 2), 0.0014, 0.0004, 1).drop('nz'), at=(0, 0, 0.0007), color='#dcd8cc', uv='box')
            ln = lambda x0, y0, x1, y1_, c='#1d4e7a': k.add('paint', plane(abs(x1 - x0) + 0.0032, abs(y1_ - y0) + 0.0032), at=((x0 + x1) / 2, (y0 + y1_) / 2, 0.0017), color=c, cull=False, crevice=0, uv='box')
            a, b = mw / 2 - 0.03, mh / 2 - 0.028
            ln(-a, b, a, b)
            for j in range(4):
                x = -a + 0.02 + j * (2 * a - 0.04) / 3
                ln(x, b, x, -b * 0.25)
                k.add('paint', prism(rrect(0.030, 0.020, 0.002, 1), 0.0008).drop('nz'), at=(x, -b * 0.55, 0.0018), color=('#1d4e7a', '#1d4e7a', '#a33a2a', '#1d4e7a')[j], uv='box', cull=False)
                k.add('paint', prism(rrect(0.025, 0.015, 0.001, 1), 0.0008).drop('nz'), at=(x, -b * 0.55, 0.0024), color='#dcd8cc', uv='box', cull=False)
                text(k, ('HEAT', 'LIGHT', '?', 'KEVIN')[j], 0.0062, at=(x, -b * 1.12, 0.0016), color='#1b1d20', fit=0.05)


def _status_plate(k: Kit, fw, fh, seed) -> None:
    """Rebated panel with a small display and three indicator lamps."""
    y = fh / 2 - min(0.17, fh * 0.2)
    pw, ph = min(0.24, fw * 0.55), min(0.15, fh * 0.26)
    with k.frame(at=(0, y, 0)):
        k.add('plastic', prism(rrect(pw, ph, 0.008, 3), 0.007, 0.002, 2).drop('nz'), at=(0, 0, 0.0035), color='#22262b', uv='box')
        k.decal('lcd0' if seed % 4 else 'lcd1', pw * 0.56, pw * 0.21, at=(-pw * 0.14, ph * 0.12, 0.0071))
        for j, c in enumerate(((0.25, 2.6, 0.7), (2.6, 1.3, 0.15), (0.35, 0.05, 0.04))):
            y_ = ph * 0.26 - j * ph * 0.24
            k.add('metal', torus(0.0075, 0.0014, 12, 5).rot(x=90), at=(pw * 0.34, y_, 0.0075), color='#b9bec4', cull=False)
            k.add('glow', disc(0.0062, 10, axis='z'), at=(pw * 0.34, y_, 0.0078), color=c, blink=(0.7, 0.3) if j == 1 else None, cull=False)
        text(k, 'LOAD: OPINIONS', 0.007, at=(-pw * 0.14, -ph * 0.27, 0.0071), color='#c9d0d4', fit=pw * 0.56)


def _members_locker(k: Kit, col) -> None:
    w, h, d = k.w, k.h, k.d
    t = 0.020
    toe = min(0.08, h * 0.08)
    n = max(1, round(w / 0.32))
    zf = d / 2 - 0.012
    H = h - toe
    k.overflow[4] = 0.022       # brass pulls
    with k.frame(at=(0, k.y0, 0)):
        k.add('paint', box(w - 0.02, toe, d - 0.06).drop('py'), at=(0, toe / 2, -0.024), color='#131416')
        k.add('brass', box(w - 0.018, 0.010, d - 0.058), at=(0, toe - 0.005, -0.024), grain='x', color=grey(0.85))
        # carcass boards, 25 mm, proud of the doors by 6 mm
        b = 0.025
        cz = (zf + 0.007 - d / 2) / 2
        cd = zf + 0.007 + d / 2
        for s in (-1, 1):
            k.add('paint', box(b, H, cd, 0.002, 2), at=(s * (w / 2 - b / 2), toe + H / 2, cz), color=col, grain='y')
        for y in (toe + b / 2, h - b / 2):
            k.add('paint', box(w - 2 * b, b, cd, 0.002, 2), at=(0, y, cz), color=col, grain='x')
        k.add('paint', box(w - 2 * b, H - 2 * b, 0.008), at=(0, toe + H / 2, -d / 2 + 0.006), color=col.shade(0.8))
        iw = (w - 2 * b) / n
        ih = H - 2 * b
        y0 = toe + b
        # below: tall reeded doors; a band of open niches at eye level; short flat doors above
        niche = 0.27 if ih > 1.25 and d > 0.24 else 0.0
        up = 0.0 if ih < 1.25 else max(0.28, min(0.42, ih * 0.22))
        low = ih - niche - up
        parts = [(y0, low, True)] + ([(y0 + low + niche, up, False)] if up else [])
        for ya, ph, _ in parts:
            dark(k, w - 2 * b, ph, at=(0, ya + ph / 2, zf - t - 0.004))
        if niche:
            yn = y0 + low + niche / 2
            sh = 0.020
            for y in (yn - niche / 2 + sh / 2, yn + niche / 2 - sh / 2):
                k.add('oak', box(w - 2 * b, sh, cd - 0.010, 0.0015, 1), at=(0, y, cz + 0.001), color=grey(0.96), grain='x')
            dep = min(0.34, d - 0.05)
            for i in range(n):
                x = -w / 2 + b + iw * (i + 0.5)
                if i:
                    k.add('oak', box(0.018, niche - 2 * sh, cd - 0.014, 0.0015, 1), at=(x - iw / 2, yn, cz), color=grey(0.92), grain='y')
                nw, nh = iw - 0.018, niche - 2 * sh
                with k.frame(at=(x, yn, zf - 0.004)):
                    _cell(k, nw - 0.001, nh - 0.001, dep, grey(0.92), wood=True, slot='oak')
                    fl = -nh / 2 + 0.001
                    k.add('brass', cyl(0.0042, nw, seg=8, axis='x', caps='none'), at=(0, fl + 0.030, 0.0), color=grey(0.95))
                    q = (i + k.v // 6) % 5
                    zc = -min(0.15, dep * 0.48)
                    if q == 0:
                        for a, bx in ((0.0, -0.062), (0.0, 0.062), (0.107, 0.0)):
                            if a < nh - 0.12:
                                _towel_roll(k, 0.056, 0.23 if dep > 0.26 else dep - 0.03, (bx, fl + a * 0.92, zc), k.r(-3, 3), ('#efe9dc', '#efe9dc', '#2f6a66')[1 if a == 0 else 2])
                    elif q == 1:
                        with k.frame(at=(0.0, fl, zc), rot=(0, 25, 0)):
                            _bowler(k, min(0.105, nw * 0.36))
                    elif q == 2:
                        for s in (-1, 1):
                            with k.frame(at=(s * 0.054, fl, zc - 0.004), rot=(0, s * 4 + k.r(-3, 3), 0)):
                                _shoe(k, min(0.285, dep - 0.03), '#6a3a20', s < 0)
                    elif q == 3:
                        _folded(k, nw * 0.76, min(0.22, dep * 0.7), (0, fl, zc), k.r(-3, 3), ('#26364d', '#c9b68e', '#7c2f28'))
                    else:
                        _flask(k, (nw * 0.26, fl, zc + 0.02), '#2f5a50')
                        book_row(k, -nw / 2 + 0.01, nw * 0.10, fl, zc + 0.10, min(0.20, nh - 0.02), 0.17)
        for i in range(n):
            x = -w / 2 + b + iw * (i + 0.5)
            for j, (ya, ph, tall) in enumerate(parts):
                fw, fh = iw - 0.005, ph - 0.005
                num = i * len(parts) + j + 1
                with k.frame(at=(x, ya + ph / 2, zf - t / 2 + k.r(-0.0006, 0.0004))):
                    if tall:
                        _reeded_door(k, fw, fh, t, i)
                    else:
                        k.add('oak', box(fw, fh, t, 0.0018, 2), color=grey(0.94 + 0.12 * k.r()), grain='y', uvo=(0.41 * i + 0.1, 0.0), cull=True)
                    with k.frame(at=(0, 0, t / 2)):
                        # brass number disc on a turned rim
                        r = 0.030
                        ny = fh / 2 - 0.105 if tall else 0.045
                        k.add('brass', lathe([(r, 0), (r, 0.0016), (r - 0.0016, 0.0030), (r - 0.0034, 0.0030), (r - 0.0042, 0.0022), (0, 0.0022)], 30, sharp=30).rot(x=90), at=(0, ny, 0), color=grey(0.95))
                        text(k, _number(num), 0.023, at=(0, ny, 0.0026), color='#1a1410', weight=0.17)
                        if not tall:
                            k.add('brass', prism(rrect(0.092, 0.028, 0.002, 1), 0.0018, 0.0005, 1, holes=[rrect(0.083, 0.019, 0.001, 1)]).drop('nz'), at=(0, -0.022, 0.0009), uv='box')
                            k.add('paper', plane(0.085, 0.021), at=(0, -0.022, 0.0004), color='#efe7d4', cull=False, crevice=0.3, uv='box')
                            text(k, NAMES[(i * 7 + j * 3 + k.v) % len(NAMES)], 0.0088, at=(0, -0.022, 0.0006), color='#1f2a3c', fit=0.074)
                        # vertical bar pull and a keyhole escutcheon
                        s = 1 if i % 2 == 0 else -1
                        kx = s * (fw / 2 - 0.022 if tall else fw / 2 - 0.030)
                        PL = 0.26 if tall else 0.11
                        ky = fh / 2 - 0.34 if tall and fh > 0.8 else 0.0 if tall else -fh / 2 + 0.085
                        with k.frame(at=(kx - (s * 0.004 if tall else 0), ky, 0)):
                            k.add('brass', cyl(0.0062, PL, seg=14, bevel=0.0015, bseg=1), at=(0, 0, 0.026), color=grey(0.98))
                            for q in (-1, 1):
                                k.add('brass', cyl(0.0045, 0.022, seg=10, axis='z', caps='none'), at=(0, q * (PL / 2 - 0.022), 0.012))
                                k.add('brass', cyl(0.0095, 0.002, seg=14, axis='z', caps='top', bevel=0.0006, bseg=1), at=(0, q * (PL / 2 - 0.022), 0.001))
                        if tall:
                            ey = ky - PL / 2 - 0.045
                            k.add('brass', prism(rrect(0.014, 0.030, 0.0068, 4), 0.0012, 0.0004, 1).drop('nz'), at=(kx + s * 0.010, ey, 0.0006))
                            k.add('plastic', disc(0.0024, 8, axis='z'), at=(kx + s * 0.010, ey + 0.003, 0.0014), color='#050505', cull=False, crevice=0, uv='box')
                            k.add('plastic', box(0.0019, 0.009, 0.0002), at=(kx + s * 0.010, ey - 0.003, 0.0013), color='#050505', cull=False, crevice=0)
                            # a key left in one lock with its numbered fob
                            if i == n // 2:
                                with k.frame(at=(kx + s * 0.010, ey, 0)):
                                    k.add('metal', box(0.0016, 0.004, 0.010), at=(0, 0, 0.006), color='#c4c9ce')
                                    k.add('metal', torus(0.008, 0.0009, 12, 4).rot(x=80), at=(0, -0.008, 0.0098), color='#c4c9ce', cull=False)
                                    k.add('leather', prism(rrect(0.027, 0.044, 0.0125, 4), 0.004, 0.001, 1), at=(0.001, -0.037, 0.0088), rot=(-3, 0, 6), color='#9b3f2b')
                                    with k.frame(at=(0.001, -0.037, 0.0112), rot=(-3, 0, 6)):
                                        text(k, _number(num), 0.011, color='#e8d9b4', lift=0.0006)


def _hazmat_locker(k: Kit, col) -> None:
    w, h, d = k.w, k.h, k.d
    t = 0.022
    base = 0.07
    head = min(0.16, h * 0.1)
    n = max(1, round(w / 0.48))
    zf = d / 2 - 0.010
    H = h - base - head
    with k.frame(at=(0, k.y0, 0)):
        k.add('metal', box(w - 0.02, base, d - 0.05).drop('py'), at=(0, base / 2, -0.015), color='#8d949a', grain='x')
        s_ = 0.016
        ch = h - base - 0.018
        for s in (-1, 1):
            k.add('paint', box(s_, ch, zf + d / 2 - t, 0.002, 1), at=(s * (w / 2 - s_ / 2), base + ch / 2, (zf - t - d / 2) / 2), color=col, grain='y')
        k.add('paint', box(w, 0.018, zf + d / 2, 0.004, 2), at=(0, h - 0.009, (zf - d / 2) / 2), color=col)
        k.add('paint', box(w - 2 * s_, ch - 0.02, 0.006), at=(0, base + ch / 2, -d / 2 + 0.004), color='#cdd3d3')
        k.add('perf', plane(w - 2 * s_, zf + d / 2 - t - 0.01, axis='y'), at=(0, base + 0.03, (zf - t - d / 2) / 2), color='#b8bec2', cull=False)
        dark(k, w - 2 * s_, zf + d / 2 - t - 0.01, at=(0, base + 0.012, (zf - t - d / 2) / 2), rot=(-90, 0, 0))
        # illuminated head panel
        k.add('paint', box(w, head - 0.018, t + 0.02, 0.003, 2), at=(0, h - 0.018 - (head - 0.018) / 2, zf - t / 2 - 0.01), color=col)
        with k.frame(at=(0, h - 0.018 - (head - 0.018) / 2, zf)):
            hh = head - 0.05
            k.add('paint', prism(rrect(w - 0.05, hh, 0.006, 3), 0.0016, 0.0005, 1).drop('nz'), at=(0, 0, 0.0008), color=YELLOW, uv='box')
            text(k, 'QUARANTINE WEAR', hh * 0.42, at=(0, hh * 0.13, 0.0018), color='#15161a', fit=w - 0.12, weight=0.19)
            text(k, 'ONE SIZE FITS NOBODY. RETURN CLEANER THAN YOU ARE.', 0.0085, at=(0, -hh * 0.32, 0.0018), color='#15161a', fit=w - 0.12)
        # light trough behind the head, washing the suits
        k.add('glow', plane(w - 0.08, 0.03), at=(0, h - head - 0.004, zf - t - 0.05), rot=(90, 0, 0), color=(8.0, 8.8, 9.2), cull=False)
        k.add('paint', box(w - 2 * s_, 0.010, 0.06), at=(0, h - head + 0.004, zf - t - 0.05), color='#dfe3e3')
        rail = h - head - 0.12
        k.add('chrome', cyl(0.009, w - 2 * s_, seg=10, axis='x', caps='none'), at=(0, rail, -0.03), color=C.steel)
        dw = w / n
        for i in range(n):
            x = -w / 2 + dw * (i + 0.5)
            if i:
                k.add('paint', box(0.010, H, zf + d / 2 - t - 0.01), at=(x - dw / 2, base + H / 2, (zf - t - d / 2) / 2), color=col.shade(0.96), grain='y')
            with k.frame(at=(x + k.r(-0.012, 0.012), rail - 0.012, -0.03), rot=(0, k.r(-9, 9), 0)):
                _suit(k, H - 0.33, dw - 0.04, (YELLOW, '#e9ebea', YELLOW, SAFETY)[(i + k.v // 6) % 4])
            for s in (-1, 1):  # boots
                with k.frame(at=(x + s * 0.062 + k.r(-0.008, 0.008), base + 0.032, 0.03), rot=(0, s * k.r(0, 10), 0)):
                    o = round_poly([(-0.055, 0), (0.12, 0), (0.12, 0.045), (0.045, 0.085), (0.04, 0.2), (-0.06, 0.2)], [0.012, 0.02, 0.03, 0.03, 0.004, 0.004], 3)
                    k.add('rubber', prism([(-a, b_) for a, b_ in o], 0.072, 0.016, 3).rot(y=90), color='#22342f', uv='box')
                    k.add('rubber', box(0.078, 0.014, 0.176, 0.004, 1), at=(0, 0.007, 0.032), color='#b9a24a')
                    k.add('rubber', prism(rrect(0.072, 0.100, 0.022, 4), 0.012, 0.0, 1, holes=[rrect(0.058, 0.086, 0.018, 4)]).rot(x=-90), at=(0, 0.200, -0.010), color='#b9a24a', uv='box')
                    k.add('plastic', disc(0.038, 12).scale(0.8, 1, 1.15), at=(0, 0.2012, -0.010), color='#0a0b0c', cull=False, crevice=0, uv='box')
            # framed glass door
            fw, fh = dw - 0.005, H - 0.004
            with k.frame(at=(x, base + H / 2, zf - t / 2)):
                b = 0.045
                k.add('paint', prism(rrect(fw, fh, 0.006, 3), t, 0.002, 2, holes=[rrect(fw - 2 * b, fh - 2 * b, 0.03, 4)]), color=col.shade(0.97), uv='box')
                k.add('rubber', prism(rrect(fw - 2 * b + 0.006, fh - 2 * b + 0.006, 0.032, 4), t + 0.003, 0.001, 1, holes=[rrect(fw - 2 * b - 0.010, fh - 2 * b - 0.010, 0.026, 4)]), color='#1a1c1f', uv='box')
                k.add('clear', prism(rrect(fw - 2 * b, fh - 2 * b, 0.03, 4), 0.0005).drop('nz'), color=(0.05, 0.065, 0.065), cull=False, uv='box')
                sg = 1 if i % 2 == 0 else -1
                with k.frame(at=(sg * (fw / 2 - b / 2), 0, t / 2)):
                    hw.bar_handle(k, 0.2, vertical=True, r=0.0045, out=0.0095, slot='chrome')
                for f in (-0.4, 0.4):
                    k.add('metal', box(0.012, 0.06, 0.006, 0.002, 1), at=(-sg * (fw / 2 - 0.003), fh * f, t / 2), color='#a9afb5')
                k.decal('fragile', 0.076, 0.038, at=(0, -fh / 2 + b * 0.5, t / 2 + 0.0002))
                # tamper seal across the gap between two doors
                if n > 1:
                    k.add('paper', plane(0.07, 0.018), at=(sg * (fw / 2 - 0.02), fh * 0.24, t / 2 + 0.0014), rot=(0, 0, k.r(-4, 4)), color=C.coral, cull=False, crevice=0, uv='box')


# ───────────────────────────── hand tools ─────────────────────────────
# Every tool lies in the XY plane of the current frame, back on z = 0, and hangs from the origin downwards.

def spanner(k: Kit, L: float, *, color: Col = '#d4d8dc', slot='metal') -> None:
    """Combination spanner: ring on top (hung on it), open jaw at the bottom."""
    s = L / 0.2
    r = 0.0125 * s ** 0.8
    t = 0.0055 * s ** 0.6
    sh = 0.0052 * s ** 0.8
    yb = -L + 0.016 * s
    ring = [(r * math.cos(a), -r * 0 + r * math.sin(a)) for a in np.linspace(-65 * DEG, 245 * DEG, 14)]
    R = r * 1.35
    jaw = [(R * math.cos(a), yb + R * math.sin(a)) for a in np.linspace(118 * DEG, 232 * DEG, 7)]
    jaw2 = [(R * math.cos(a), yb + R * math.sin(a)) for a in np.linspace(-82 * DEG, 62 * DEG, 8)]
    a = 15 * DEG
    ax, ay = math.sin(a), -math.cos(a)
    g = R * 0.52
    c = lambda u, v: (u * math.cos(a) + v * ax, yb + u * math.sin(a) + v * ay)
    mouth = [c(-g, R * 0.98), c(-g, R * 0.05), c(-g * 0.4, -R * 0.30), c(g * 0.4, -R * 0.30), c(g, R * 0.05), c(g, R * 0.98)]
    o = ring + [(-sh * 1.05, -r * 1.35), (-sh * 0.8, -L * 0.45), (-sh, yb + R * 1.25)] + jaw + mouth + jaw2 + [(sh, yb + R * 1.25), (sh * 0.8, -L * 0.45), (sh * 1.05, -r * 1.35)]
    hole = [(r * 0.62 * math.cos(q * TAU / 12), r * 0.62 * math.sin(q * TAU / 12)) for q in range(12)]
    k.add(slot, prism(o, t, 0.0008 if L > 0.19 else 0.0, 1, holes=[hole], sharp=40), at=(0, 0, t / 2), color=color, uv='box', grain='y')


def adjustable(k: Kit, L=0.25, grip: Col = '#b8322a') -> None:
    t = 0.012
    with k.frame(at=(0, -0.05, t / 2), rot=(0, 0, 16)):  # the jaws open 16 degrees off the shank
        head = round_poly([(-0.026, 0.050), (-0.009, 0.050), (-0.009, 0.014), (0.027, 0.014), (0.026, -0.008), (0.010, -0.030), (-0.016, -0.036), (-0.030, -0.010), (-0.034, 0.018)],
                          [0.007, 0.002, 0.003, 0.003, 0.010, 0.012, 0.012, 0.014, 0.02], 2)
        k.add('metal', prism(head, t, 0.0015, 1), color='#c3c8cc', uv='box')
        k.add('metal', prism(round_poly([(0.008, 0.048), (0.008, 0.012), (0.024, 0.012), (0.028, 0.030), (0.018, 0.048)], [0.002, 0.002, 0.003, 0.010, 0.006], 2), t * 0.86, 0.001, 1), color='#dadee1', uv='box')
        k.add('plastic', prism(rrect(0.012, 0.017, 0.001, 1), 0.0005).drop('nz'), at=(0.010, -0.001, t / 2 + 0.0002), color='#0c0d0e', uv='box', cull=False, crevice=0)
        k.add('metal', cyl(0.0052, 0.015, seg=9), at=(0.010, -0.001, t / 2 - 0.002), color='#8c9298', uv='box')
        k.add('plastic', disc(0.004, 8, axis='z'), at=(-0.018, 0.0, t / 2 + 0.0003), color='#0c0d0e', cull=False, crevice=0, uv='box')
    o = round_poly([(-0.010, 0), (0.010, 0), (0.0125, -L + 0.075), (-0.0125, -L + 0.075)], [0, 0, 0.012, 0.012], 3)
    k.add('metal', prism(o, t * 0.62, 0.001, 1), at=(0, -0.1, t / 2), color='#c3c8cc', uv='box', grain='y')
    k.add('rubber', prism(round_poly([(-0.0135, 0), (0.0135, 0), (0.0155, -L + 0.13), (-0.0155, -L + 0.13)], [0.003, 0.003, 0.014, 0.014], 3), 0.014, 0.004, 2), at=(0, -0.145, 0.0075), color=grip)
    k.add('plastic', disc(0.004, 8, axis='z'), at=(0, -L + 0.012, 0.0148), color='#0c0c0d', cull=False, crevice=0, uv='box')


def screwdriver(k: Kit, L=0.21, color: Col = '#b8322a', tip='flat') -> None:
    """Handle up, blade down."""
    hl = 0.095
    r = 0.0145
    prof = [(0, -hl), (0.007, -hl), (0.0085, -hl * 0.93), (0.0088, -hl * 0.82), (r * 0.9, -hl * 0.66), (r, -hl * 0.3), (r * 0.92, -hl * 0.1), (r * 0.6, -0.001), (0, 0)]
    g = lathe(prof, 12, sharp=40)
    flute = lambda p: np.stack([p[:, 0] * (1 - 0.10 * (np.cos(6 * np.arctan2(p[:, 0], p[:, 2])) < 0) * ((p[:, 1] < -hl * 0.08) & (p[:, 1] > -hl * 0.72))), p[:, 1], p[:, 2] * (1 - 0.10 * (np.cos(6 * np.arctan2(p[:, 0], p[:, 2])) < 0) * ((p[:, 1] < -hl * 0.08) & (p[:, 1] > -hl * 0.72)))], 1)
    k.add('gloss', g.deform(flute), at=(0, 0, r), color=color)
    k.add('plastic', cyl(r * 0.97, 0.006, seg=12, caps='none'), at=(0, -hl * 0.3, r), color='#15171a')
    k.add('chrome', cyl(0.0032, L - hl - 0.008, seg=8, caps='none'), at=(0, -hl - (L - hl - 0.008) / 2, r), color=C.steel)
    if tip == 'flat':
        k.add('chrome', loft([[(-0.0045, -L, 0.0004), (0.0045, -L, 0.0004), (0.0045, -L, -0.0004), (-0.0045, -L, -0.0004)], [(-0.0045, -L + 0.006, 0.0014), (0.0045, -L + 0.006, 0.0014), (0.0045, -L + 0.006, -0.0014), (-0.0045, -L + 0.006, -0.0014)], [(-0.003, -L + 0.010, 0.003), (0.003, -L + 0.010, 0.003), (0.003, -L + 0.010, -0.003), (-0.003, -L + 0.010, -0.003)]]), at=(0, 0, r), color='#9ea4aa', uv='box')
    else:
        k.add('metal', cyl(0.0008, 0.009, 0.0032, seg=8), at=(0, -L + 0.0045, r), color='#6c7278')


def claw_hammer(k: Kit, L=0.33, handle: Col = '#f3e3c4', slot='oak', head: Col = '#7f858b') -> None:
    """Head across the top, face to the right, hung by the head."""
    t = 0.024
    o = [(0.062, 0.013), (0.062, -0.013), (0.050, -0.015), (0.046, -0.010), (0.030, -0.009), (0.016, -0.018), (-0.014, -0.018), (-0.030, -0.006), (-0.056, -0.020), (-0.072, -0.040), (-0.076, -0.038), (-0.066, -0.010), (-0.044, 0.012), (-0.014, 0.017), (0.016, 0.017), (0.030, 0.009), (0.046, 0.010), (0.050, 0.015)]
    k.add('metal', prism(o, t, 0.002, 1), at=(0, -0.015, t / 2 + 0.002), color=head, uv='box')
    k.add('metal', cyl(0.0135, 0.004, seg=14, axis='x', bevel=0.001, bseg=1), at=(0.0635, -0.015, t / 2 + 0.002), color='#cfd3d7')
    k.add('plastic', box(0.004, 0.0004, 0.02).move(-0.045, 0.0055, 0), at=(0, 0, t / 2 + 0.002), color='#0a0a0b', crevice=0)
    rows = []
    for y, a, b in ((-L, 0.012, 0.008), (-L + 0.006, 0.0165, 0.0115), (-L + 0.05, 0.0165, 0.0115), (-L + 0.12, 0.0135, 0.010), (-L * 0.45, 0.0115, 0.0088), (-0.04, 0.012, 0.0092), (0.0035, 0.011, 0.0088)):
        rows.append([(a * math.cos(q * TAU / 12), y, -b * math.sin(q * TAU / 12)) for q in range(12)])
    k.add(slot, loft(rows, sharp=50, soft=True), at=(0, 0, t / 2 + 0.002), color=handle, grain='y', uv='box')


def pliers(k: Kit, L=0.19, grip: Col = '#b8322a', nose=0.0) -> None:
    """Jaws up. `nose` > 0 = long-nosed."""
    t = 0.010
    jaw = 0.05 + nose
    for s in (-1, 1):
        o = round_poly([(0.0006, 0), (0.0045 + (0 if nose else 0.004), -0.001), (0.0125, -jaw + 0.008), (0.0135, -jaw - 0.008), (-0.008, -jaw - 0.018), (-0.010, -jaw - 0.002), (0.0006, -jaw + 0.012)], [0, 0.002, 0.006, 0.006, 0.006, 0.006, 0], 2)
        k.add('metal', prism([(a * s, b) for a, b in o], t, 0.0012, 1), at=(0, 0, t / 2 + (0.0008 if s > 0 else 0)), color='#a9afb5', uv='box')
        pts = [(-s * 0.004, -jaw - 0.012, t / 2), (-s * 0.013, -jaw - 0.03, t / 2), (-s * 0.022, -jaw - 0.07, t / 2 + 0.001), (-s * 0.020, -L + 0.02, t / 2 + 0.001), (-s * 0.0235, -L, t / 2 + 0.001)]
        k.add('rubber', sweep(rrect(0.0125, 0.012, 0.0045, 2), catmull(pts, 4), up=(0, 0, 1), scale=lambda q: 0.7 + 0.42 * min(1, q * 5) - 0.12 * q), color=grip)
    k.add('metal', lathe([(0.0068, 0), (0.0068, 0.0018), (0.005, 0.0024), (0, 0.0024)], 12, sharp=40).rot(x=90), at=(0, -jaw - 0.004, t + 0.0008), color='#cfd4d8', uv='box')


def hand_saw(k: Kit, L=0.5, handle='walnut') -> None:
    """Lies horizontally, handle right, teeth down; hung from the middle of its back."""
    bl = L - 0.115
    x0, x1 = -L / 2, -L / 2 + bl
    n = int(bl / 0.009)
    teeth = []
    for i in range(n + 1):
        x = x1 - bl * i / n
        teeth += [(x, -0.112), (x - bl / n * 0.35, -0.1075)] if i < n else [(x, -0.112)]
    back = [(x0, -0.066), (x0 + 0.02, -0.052), (x1, 0.0)]
    k.add('metal', prism(back + teeth, 0.0012), at=(0, 0, 0.012), color='#d3d8dc', uv='box', grain='x')
    o = round_poly([(-0.028, 0.010), (0.030, 0.022), (0.072, 0.014), (0.080, -0.014), (0.062, -0.036), (0.064, -0.080), (0.086, -0.112), (0.066, -0.132), (0.020, -0.122), (-0.030, -0.118), (-0.012, -0.070)],
                   [0.004, 0.012, 0.014, 0.012, 0.014, 0.016, 0.014, 0.012, 0.012, 0.006, 0.02], 3)
    hole = round_poly([(0.012, -0.020), (0.036, -0.018), (0.042, -0.040), (0.042, -0.084), (0.030, -0.100), (0.014, -0.096), (0.018, -0.058)], 0.010, 2)
    k.add(handle, prism(o, 0.022, 0.005, 2, holes=[hole]), at=(x1 + 0.024, 0.002, 0.012), color='#ffffff', uv='box', grain='y')
    for x, y in ((0.004, -0.004), (-0.004, -0.106), (0.004, -0.112)):
        k.add('brass', cyl(0.0052, 0.0012, seg=10, axis='z'), at=(x1 + 0.022 + x, y + 0.006, 0.0236))
    text(k, 'CUTS CORNERS', 0.010, at=(x0 + bl * 0.60, -0.068, 0.0127), rot=(0, 0, 3), color='#5b6268')


def tape_measure(k: Kit, col: Col = YELLOW) -> None:
    o = round_poly([(-0.036, 0), (0.030, 0), (0.038, -0.02), (0.038, -0.070), (-0.036, -0.070)], [0.016, 0.022, 0.02, 0.004, 0.012], 4)
    k.add('plastic', prism(o, 0.036, 0.006, 2), at=(0, 0, 0.019), color=col, uv='box')
    k.add('rubber', prism(round_poly([(-0.038, 0.002), (-0.012, 0.002), (-0.018, -0.03), (-0.018, -0.072), (-0.038, -0.072)], [0.016, 0.01, 0.01, 0.004, 0.012], 3), 0.039, 0.005, 1), at=(0, 0, 0.019), color='#1d1f23')
    k.add('metal', cyl(0.021, 0.0012, seg=20, axis='z'), at=(0.006, -0.034, 0.0376), color='#d7dbdf')
    text(k, '5 M', 0.010, at=(0.006, -0.031, 0.0382), color='#1b1d20')
    text(k, 'ISH', 0.005, at=(0.006, -0.041, 0.0382), color='#1b1d20')
    k.add('metal', box(0.006, 0.0008, 0.022).move(0.041, -0.068, 0), at=(0, 0, 0.019), color='#dde1e4')
    k.add('metal', box(0.0008, 0.010, 0.022).move(0.044, -0.0728, 0), at=(0, 0, 0.019), color='#dde1e4')


def spirit_level(k: Kit, L=0.6, col: Col = '#b8322a') -> None:
    """Horizontal, hung by its top edge."""
    h = 0.052
    k.add('paint', box(L, h, 0.022, 0.002, 1), at=(0, -h / 2, 0.012), color=col, grain='x')
    k.add('metal', box(L - 0.004, 0.0015, 0.018), at=(0, 0.0002, 0.012), color='#d4d8dc')
    for sx in (-1, 1):
        k.add('rubber', box(0.014, h + 0.002, 0.024, 0.003, 1), at=(sx * (L / 2 - 0.005), -h / 2, 0.012), color='#17191c')
        k.add('plastic', prism(rrect(0.034, 0.030, 0.015, 4), 0.0006).drop('nz'), at=(sx * L * 0.36, -h / 2, 0.0232), color='#101214', cull=False, crevice=0, uv='box')
    k.add('plastic', prism(rrect(0.06, 0.022, 0.004, 2), 0.0006).drop('nz'), at=(0, -h * 0.36, 0.0232), color='#eceee8', cull=False, crevice=0, uv='box')
    k.add('gloss', cyl(0.0058, 0.044, seg=8, axis='x'), at=(0, -h * 0.36, 0.0215), color='#a9d63a')
    for sx in (-1, 1):
        k.add('gloss', cyl(0.0058, 0.026, seg=8), at=(sx * L * 0.36, -h / 2, 0.0215), color='#a9d63a')
        k.add('plastic', box(0.0008, 0.0125, 0.0008), at=(sx * 0.008, -h * 0.36, 0.0274), color='#101214', cull=False)
    text(k, 'STRAIGHT ENOUGH', 0.011, at=(-L * 0.19, -h * 0.5, 0.0232), color='#f4efe2', fit=L * 0.2)


def try_square(k: Kit, L=0.3) -> None:
    """Steel framing square with ticks; corner top left at the origin."""
    b, t = 0.032, 0.0022
    o = [(-0.0, 0.0), (L * 0.62, 0.0), (L * 0.62, -b * 0.8), (b, -b * 0.8), (b, -L), (0, -L)]
    k.add('metal', prism(o, t, 0.0003, 1), at=(0, 0, t / 2 + 0.002), color='#cdd2d6', uv='box', grain='y')
    n = int(L / 0.01)
    for i in range(3, n):
        ln = 0.011 if i % 5 == 0 else 0.006
        k.add('plastic', plane(ln, 0.0009), at=(b - ln / 2, -i * 0.01, t + 0.0024), color='#1b1d20', cull=False, crevice=0, uv='box')
    for i in range(3, int(L * 0.62 / 0.01)):
        ln = 0.011 if i % 5 == 0 else 0.006
        k.add('plastic', plane(0.0009, ln), at=(i * 0.01, -b * 0.8 + ln / 2, t + 0.0024), color='#1b1d20', cull=False, crevice=0, uv='box')


def f_clamp(k: Kit, L=0.34, col: Col = SAFETY) -> None:
    """Bar clamp, bar vertical, jaws to the right."""
    k.add('metal', box(0.018, L, 0.0065, 0.0012, 1), at=(0, -L / 2, 0.014), color='#a9afb5', grain='y')
    for i in range(int(L / 0.012) - 3):
        k.add('plastic', plane(0.0006, 0.007).rot(z=20), at=(-0.0094, -0.02 - i * 0.012, 0.014), rot=(0, -90, 0), color='#3a3e43', cull=False, crevice=0, uv='box')
    for y in (-0.012, -L * 0.56):
        o = round_poly([(-0.014, 0.014), (0.02, 0.012), (0.082, 0.005), (0.086, -0.008), (0.066, -0.012), (0.02, -0.014), (-0.014, -0.020)], [0.004, 0.02, 0.005, 0.004, 0.006, 0.01, 0.004], 2)
        k.add('paint', prism(o, 0.018, 0.0025, 1), at=(0, y, 0.014), color=col, uv='box')
    y = -L * 0.56
    k.add('metal', cyl(0.005, 0.11, seg=8), at=(0.072, y - 0.005, 0.014), color='#9ba1a7')
    k.add('oak', lathe([(0.004, -0.1), (0.011, -0.096), (0.014, -0.07), (0.011, -0.03), (0.0135, -0.006), (0.008, 0), (0, 0)], 10, sharp=50), at=(0.072, y - 0.055, 0.014), color='#a39282')
    k.add('plastic', cyl(0.0125, 0.008, 0.010, 12), at=(0.072, y + 0.054, 0.014), color='#b8322a')
    k.add('plastic', cyl(0.0125, 0.006, seg=12), at=(0.072, -0.024, 0.014), color='#b8322a')


def scissors(k: Kit, L=0.24, grip: Col = '#22252a') -> None:
    """Points down, hung by the bows."""
    for s in (-1, 1):
        o = round_poly([(-0.002 * s, -L), (0.008 * s, -L * 0.52), (0.010 * s, -L * 0.42), (-0.004 * s, -L * 0.36), (-0.008 * s, -L * 0.5)], [0, 0.004, 0.006, 0.004, 0.006], 2)
        k.add('chrome', prism(o, 0.0024), at=(0, 0, 0.006 + 0.0026 * s), color='#cfd4d8', uv='box')
        cx = 0.024 * s
        loop = [(cx + 0.018 * math.cos(a), -0.028 + 0.028 * math.sin(a), 0.007) for a in np.linspace(0, TAU, 13)[:-1]]
        k.add('plastic', tube(loop, 0.0056, 7, closed=True, smooth=0), color=grip)
        k.add('plastic', sweep(rrect(0.010, 0.009, 0.003, 2), [(cx * 0.75, -0.053, 0.007), (0.007 * s, -L * 0.34, 0.007), (0.003 * s, -L * 0.42, 0.007)], up=(0, 0, 1)), color=grip)
    k.add('metal', cyl(0.0058, 0.003, seg=10, axis='z'), at=(0.0, -L * 0.43, 0.0115), color='#8f959b')


def paint_brush(k: Kit, w=0.05, bristle: Col = '#5a4632', dip: Col | None = None, handle: Col = '#b8322a', slot='gloss') -> None:
    """Hung by the hole in its handle, bristles down."""
    o = round_poly([(-0.007, 0), (0.007, 0), (0.010, -0.03), (0.0065, -0.075), (w * 0.42, -0.11), (-w * 0.42, -0.11), (-0.0065, -0.075), (-0.010, -0.03)], [0.006, 0.006, 0.02, 0.03, 0.004, 0.004, 0.03, 0.02], 2)
    k.add(slot, prism(o, 0.013, 0.004, 2), at=(0, 0, 0.010), color=handle, uv='box')
    k.add('plastic', disc(0.0032, 8, axis='z'), at=(0, -0.010, 0.0167), color='#0c0c0d', cull=False, crevice=0, uv='box')
    k.add('metal', box(w, 0.032, 0.016, 0.003, 1), at=(0, -0.124, 0.010), color='#cdd1d4')
    for y in (-0.114, -0.119, -0.134):
        k.add('metal', box(w + 0.0012, 0.0016, 0.0172), at=(0, y, 0.010), color='#a9aeb3', crevice=0.4)
    b = (lin(bristle).rgb[0] / 0.145 * 1.2, lin(bristle).rgb[1] / 0.074 * 1.2, lin(bristle).rgb[2] / 0.040 * 1.2)      # the figure of dark timber, seen this small, is hair
    ph = k.r(0, 9)
    tip = lambda u, y: y + (0.007 * u * u - 0.003 + 0.0014 * math.sin(u * 9 + ph)) * (y < -0.19)
    rings = lambda ys: [[(u * w * 0.5 * a, tip(u, y), 0.010 + s * 0.0074 * c) for u, s in [(q, 1) for q in np.linspace(-1, 1, 6)] + [(q, -1) for q in np.linspace(1, -1, 6)]] for y, a, c in ys]
    g = loft(rings(((-0.205, 0.97, 0.18), (-0.194, 1.02, 0.62), (-0.165, 1.03, 1.0), (-0.139, 0.97, 1.0))), sharp=50)
    k.add('walnut', g._like(uv=g.uv * (2.5, 7.0)), color=b)
    if dip:
        k.add('gloss', loft([[(x * 1.02, y - 0.0012, 0.010 + (z - 0.010) * 1.10) for x, y, z in r] for r in rings(((-0.205, 0.97, 0.22), (-0.194, 1.02, 0.66), (-0.178, 1.03, 0.95)))], sharp=50), color=dip, uv='box')


def tape_roll(k: Kit, r=0.05, w=0.025, col: Col = '#c9a26a') -> None:
    """Roll of tape hanging on a peg through its core (origin = top of the core)."""
    ri = r * 0.68
    k.add('gloss', lathe([(r, -w / 2), (r, w / 2 - 0.0012), (r - 0.0012, w / 2), (ri, w / 2)], 22, sharp=40).rot(x=90), at=(0, -ri, w / 2 + 0.002), color=col)
    k.add('cardboard', lathe([(ri, w / 2 + 0.0004), (ri * 0.93, w / 2 + 0.0004), (ri * 0.93, -w / 2)], 22, sharp=40).rot(x=90), at=(0, -ri, w / 2 + 0.002), color=grey(1.3), cull=False)
    with k.frame(at=(0, -ri, w / 2 + 0.002), rot=(0, 0, k.r(-60, 60))):     # the end somebody will look for later
        k.add('gloss', box(0.010, 0.0012, w - 0.001), at=(0, r + 0.0005, 0), color=lin(col).shade(0.8))


def perspective_glasses(k: Kit) -> None:
    """Cardboard spectacles with one red and one cyan foil, hung over a peg by the bridge."""
    o = round_poly([(-0.070, 0.004), (-0.012, 0.004), (0, -0.004), (0.012, 0.004), (0.070, 0.004), (0.070, -0.040), (0.016, -0.040), (0, -0.018), (-0.016, -0.040), (-0.070, -0.040)], [0.006, 0.006, 0.01, 0.006, 0.006, 0.008, 0.010, 0.012, 0.010, 0.008], 3)
    win = [rrect(0.040, 0.026, 0.004, 2)]
    holes = [[(x + s * 0.041, y - 0.018) for x, y in win[0]] for s in (-1, 1)]
    k.add('paper', prism(o, 0.0012, holes=holes), at=(0, 0, 0.012), color='#f4f0e6', uv='box')
    for s, c in ((-1, '#c22a22'), (1, '#1f9fb8')):
        k.add('gloss', plane(0.044, 0.030), at=(s * 0.041, -0.018, 0.0117), color=c, cull=False, uv='box')
        k.add('paper', prism(round_poly([(0, 0.004), (0.074, 0.000), (0.092, -0.016), (0.086, -0.022), (0.070, -0.010), (0, -0.016)], [0, 0.004, 0.006, 0.004, 0.008, 0], 3), 0.0012).rot(y=-172 if s < 0 else -8), at=(s * 0.069, 0.0, 0.0105), color='#e6e0d2', uv='box')
    text(k, 'SIDE A', 0.0052, at=(0.041, -0.0365, 0.0128), color='#2b2d31')


def paint_tube(k: Kit, col: Col, L=0.115, w=0.030) -> None:
    """Squeezed artist's tube hanging by its crimp from a bulldog clip, cap down (origin = peg)."""
    k.add('metal', prism(round_poly([(-0.014, 0.004), (0.014, 0.004), (0.017, -0.012), (-0.017, -0.012)], 0.002, 1), 0.007, 0.0012, 1).drop('nz'), at=(0, 0, 0.009), color='#30343a', uv='box')
    y0 = -0.010
    n = 8
    sq = k.r(0.35, 0.8)
    ring = lambda y, a, b: [(a * math.cos(i / n * TAU), y, 0.010 - b * math.sin(i / n * TAU)) for i in range(n)]
    dep = lambda t: 0.0012 + (0.0085 * (min(1, max(0, t - sq * 0.4) / (1 - sq * 0.4))) ** 0.7)
    R = [ring(y0 - L * t, w * (0.5 - 0.06 * t), dep(t)) for t in (0.0, 0.08, 0.20, 0.36, 0.58, 0.72, 0.84)]
    k.add('metal', loft(R[2::-1], sharp=50, caps=False), color='#d9dde0', uv='box')
    k.add('gloss', loft(R[5:1:-1], sharp=50, caps=False), color=col, uv='box')
    k.add('metal', loft([ring(y0 - L * 0.93, 0.0055, 0.0055), ring(y0 - L * 0.90, 0.007, 0.007), R[6], R[5]], sharp=40, caps=False), color='#d9dde0', uv='box')
    k.add('plastic', cyl(0.0085, 0.016, 0.0095, seg=9, bevel=0.0015, bseg=1), at=(0, y0 - L * 0.93 - 0.007, 0.010), color='#1d1f22')
    for t in (0.03, 0.07):
        k.add('metal', box(w * 0.98, 0.0012, 0.0034), at=(0, y0 - L * t, 0.010), color='#b9bec3')


def goggles(k: Kit, tint: Col = (0.05, 0.08, 0.09)) -> None:
    """Safety goggles hanging by their strap."""
    o = round_poly([(-0.082, 0.030), (0.082, 0.030), (0.086, -0.020), (0.034, -0.040), (0.012, -0.016), (-0.012, -0.016), (-0.034, -0.040), (-0.086, -0.020)], [0.022, 0.022, 0.026, 0.02, 0.01, 0.01, 0.02, 0.026], 4)
    i = [(x * 0.88, y * 0.82 - 0.0005) for x, y in o]
    y0 = -0.105
    k.add('rubber', prism(o, 0.030, 0.007, 2, holes=[i]).shade(50), at=(0, y0, 0.020), color='#e8b93a')
    k.add('clear', prism(i, 0.001).drop('nz'), at=(0, y0, 0.030), color=tint, cull=False, uv='box')
    for q in range(5):      # vents in the brow
        k.add('plastic', box(0.012, 0.0008, 0.005), at=((q - 2) * 0.021, y0 + 0.0302, 0.020), color='#1b1c1e', cull=False, crevice=0)
    for s in (-1, 1):
        k.add('plastic', box(0.012, 0.026, 0.014, 0.003, 2), at=(s * 0.087, y0 + 0.004, 0.018), color='#22252a')
        k.add('metal', box(0.006, 0.030, 0.004, 0.001, 1), at=(s * 0.0925, y0 + 0.012, 0.016), color='#b9bec3')
    k.add('fabric', sweep(rrect(0.003, 0.020, 0.001, 1), catmull([(-0.09, y0 + 0.004, 0.012), (-0.074, -0.05, 0.010), (-0.03, -0.012, 0.012), (0.0, 0.0, 0.012), (0.03, -0.012, 0.012), (0.074, -0.05, 0.010), (0.09, y0 + 0.004, 0.012)], 6), up=(0, 0, 1)), color='#2b2f35')


def glove(k: Kit, col: Col = '#2d6a8a', flip=1, s=1.0) -> None:
    """Rubber gauntlet pegged at the cuff, fingers down."""
    o = [(-0.052, 0), (0.052, 0), (0.046, -0.085), (0.05, -0.125), (0.072, -0.165), (0.066, -0.185), (0.050, -0.180), (0.036, -0.160), (0.037, -0.215), (0.029, -0.226), (0.020, -0.216), (0.017, -0.178), (0.014, -0.232), (0.004, -0.242), (-0.005, -0.232), (-0.006, -0.180), (-0.012, -0.226), (-0.021, -0.234), (-0.029, -0.224), (-0.026, -0.176), (-0.035, -0.206), (-0.043, -0.211), (-0.050, -0.202), (-0.046, -0.125), (-0.044, -0.085)]
    pr = [(x * flip * s, y * s) for x, y in o]
    k.add('rubber', prism(pr, 0.016, 0.006, 2, sharp=60), at=(0, 0, 0.011), color=col)
    k.add('rubber', box(0.110 * s, 0.010, 0.020, 0.004, 1), at=(0, -0.004, 0.011), color=lin(col).shade(0.8))


def ear_defenders(k: Kit, col: Col = '#b8322a') -> None:
    pts = [(-0.070, -0.105, 0.022), (-0.078, -0.055, 0.022), (-0.050, -0.012, 0.022), (0, 0.002, 0.022), (0.050, -0.012, 0.022), (0.078, -0.055, 0.022), (0.070, -0.105, 0.022)]
    k.add('plastic', sweep(rrect(0.005, 0.026, 0.002, 2), catmull(pts, 6), up=(0, 0, 1)), color='#22252a')
    k.add('rubber', sweep(rrect(0.010, 0.029, 0.004, 2), catmull(pts, 6)[14:23] - (0, 0.004, 0), up=(0, 0, 1)), color='#15171a')
    for s in (-1, 1):
        k.add('chrome', rod((s * 0.0715, -0.098, 0.022), (s * 0.0745, -0.070, 0.022), 0.0022, 6), color=C.steel)
        with k.frame(at=(s * 0.064, -0.118, 0.023), rot=(0, 0, s * 6)):
            k.add('plastic', prism(rrect(0.030, 0.086, 0.014, 4), 0.044, 0.012, 2).shade(50), at=(s * 0.006, 0, 0), color=col, uv='box')
            k.add('rubber', prism(rrect(0.017, 0.080, 0.008, 3), 0.044, 0.007, 1).shade(50), at=(-s * 0.017, 0, 0), color='#17191c')
            k.add('paint', prism(rrect(0.0012, 0.030, 0.0004, 1), 0.016), at=(s * 0.0214, 0.0, 0), color='#efe9da', uv='box')


def respirator(k: Kit, col: Col = '#3a4047') -> None:
    """Half mask: moulded face piece with a nose bridge, two filters, an exhale valve."""
    y0 = -0.10

    def face(p):
        x, y, z = p[:, 0], p[:, 1], p[:, 2]
        nose = np.exp(-(x / 0.016) ** 2) * np.clip((y + 0.01) / 0.05, 0, 1)
        return np.stack([x * (1 - 0.42 * np.clip(y / 0.052, 0, 1) ** 1.3), y * 1.12, np.maximum(z, 0) * (1 + 0.5 * nose)], 1)
    k.add('rubber', sphere(0.052, 18, 10).scale(0.98, 1.0, 0.62).deform(face).shade(80, True), at=(0, y0, 0.010), color=col)
    k.add('rubber', tube([(0.053 * math.cos(q) * (1 - 0.42 * max(0, math.sin(q)) ** 1.3), 0.060 * math.sin(q), 0) for q in np.linspace(0, TAU, 21)[:-1]], 0.0055, 6, closed=True, smooth=0), at=(0, y0, 0.011), color=lin(col).shade(0.7))
    for s in (-1, 1):
        with k.frame(at=(s * 0.043, y0 - 0.014, 0.028), rot=(0, s * 38, 0)):
            k.add('plastic', lathe([(0.020, -0.018), (0.020, -0.010), (0.028, -0.009), (0.030, -0.006), (0.030, 0.007), (0.0275, 0.0095), (0.0235, 0.0095), (0.0235, 0.0065), (0, 0.0065)], 20, sharp=35).rot(x=90), color='#c7498f')
            for q in range(5):
                k.add('plastic', plane(0.040 - 0.008 * abs(q - 2), 0.0026), at=(0, (q - 2) * 0.0072, 0.0069), color='#1a1b1e', cull=False, crevice=0, uv='box')
    k.add('plastic', lathe([(0.015, 0), (0.015, 0.010), (0.0125, 0.013), (0.0075, 0.013), (0.0065, 0.0105), (0, 0.0105)], 18, sharp=35).rot(x=90), at=(0, y0 - 0.010, 0.036), color='#1d2024')
    k.add('fabric', sweep(rrect(0.002, 0.014, 0.0008, 1), catmull([(-0.044, y0 + 0.02, 0.014), (-0.040, -0.04, 0.010), (0, 0.0, 0.010), (0.040, -0.04, 0.010), (0.044, y0 + 0.02, 0.014)], 6), up=(0, 0, 1)), color='#8d2f2a')


def knee_pad(k: Kit, col: Col = '#22262b') -> None:
    """One of a pair, strap over the peg: quilted pad with a hard cap."""
    k.add('fabric', sweep(rrect(0.002, 0.024, 0.0008, 1), catmull([(-0.045, -0.05, 0.010), (-0.036, -0.018, 0.008), (0, 0.0, 0.010), (0.036, -0.018, 0.008), (0.045, -0.05, 0.010)], 5), up=(0, 0, 1)), color='#1b1d20')
    k.add('fabric', prism(round_poly([(-0.050, -0.028), (0.050, -0.028), (0.058, -0.10), (0.042, -0.19), (-0.042, -0.19), (-0.058, -0.10)], [0.02, 0.02, 0.05, 0.02, 0.02, 0.05], 4), 0.020, 0.008, 3).shade(50), at=(0, 0, 0.013), color=col, uv='box')
    cap = [[(x * (0.040 - 0.004 * abs(v)), -0.106 + 0.060 * v, 0.022 + 0.016 * math.sqrt(max(0.0, 1 - 0.75 * x * x)) * math.sqrt(max(0.0, 1 - 0.55 * v * v)) + (0.0022 if abs(v) < 0.75 and int((v + 1) * 5.99) % 2 else 0)) for x in np.linspace(-1, 1, 9)] for v in np.linspace(-1, 1, 13)]
    k.add('plastic', sheet(np.array(cap), sharp=40), color=SAFETY, uv='box')
    k.add('plastic', prism(rrect(0.080, 0.122, 0.018, 4), 0.010, 0.002, 1), at=(0, -0.106, 0.021), color='#c4541b', uv='box')
    text(k, 'L', 0.012, at=(0, -0.176, 0.0232), color='#c9cdd1')


def dust_mask(k: Kit) -> None:
    y0 = -0.095
    k.add('paper', sphere(0.050, 20, 10).deform(lambda p: np.stack([p[:, 0] * (1.0 - 0.25 * np.clip(p[:, 1] / 0.05, 0, 1)), p[:, 1] * 1.12, np.maximum(p[:, 2], 0) * 0.62 * (1 + 0.10 * np.cos(p[:, 1] * 150))], 1)).shade(80, True), at=(0, y0, 0.010), color='#eeeade', uv='box')
    k.add('paper', prism(ellipse(0.114, 0.124, 26), 0.0024, 0.0008, 1).deform(lambda p: np.stack([p[:, 0] * (1 - 0.2 * np.clip(p[:, 1] / 0.06, 0, 1)), p[:, 1], p[:, 2]], 1)), at=(0, y0, 0.010), color='#e2dccd', uv='box')
    k.add('metal', box(0.040, 0.005, 0.0012, 0.0004, 1), at=(0, y0 + 0.041, 0.026), rot=(-52, 0, 0), color='#c9cdd1')
    k.add('plastic', prism(rrect(0.026, 0.022, 0.004, 3), 0.006, 0.0015, 1), at=(0, y0 - 0.010, 0.0405), color='#e9b52c', uv='box')
    k.add('fabric', sweep(rrect(0.0014, 0.006, 0.0004, 1), catmull([(-0.050, y0 + 0.006, 0.010), (-0.040, -0.034, 0.009), (0, 0.0, 0.010), (0.040, -0.034, 0.009), (0.050, y0 + 0.006, 0.010)], 6), up=(0, 0, 1)), color='#e0a526')


def l_hook(k: Kit, out=0.03, color: Col = '#aeb4ba') -> None:
    """Pegboard hook at the origin: leaves the board, turns up."""
    k.add('metal', tube(fillet([(0, 0, 0), (0, 0, out), (0, 0.012, out)], 0.005, 2), 0.0022, 5, smooth=0, caps='flat'), color=color)


def _grow(o, e):
    """Offset an outline outwards by about e (painted shadows)."""
    P = np.array(o, float)
    A = 0.5 * np.sum(P[:, 0] * np.roll(P[:, 1], -1) - np.roll(P[:, 0], -1) * P[:, 1])
    if A < 0:
        P = P[::-1]
    d0 = P - np.roll(P, 1, 0)
    d1 = np.roll(P, -1, 0) - P
    n0 = np.stack([d0[:, 1], -d0[:, 0]], 1) / np.maximum(np.linalg.norm(d0, axis=1), 1e-9)[:, None]
    n1 = np.stack([d1[:, 1], -d1[:, 0]], 1) / np.maximum(np.linalg.norm(d1, axis=1), 1e-9)[:, None]
    m = n0 + n1
    q = np.maximum((m * m).sum(1), 0.7)
    return [tuple(p) for p in P + m * (2 * e / q)[:, None]]


def shadow(k: Kit, o, color: Col, e=0.005, z=0.0004) -> None:
    """Painted silhouette of a tool on the board."""
    q = _grow(o, e)
    k.add('paint', Geo([(x, y, z) for x, y in q], [list(range(len(q)))]), color=color, uv='box', cull=False, crevice=0)


HAMMER_SHADOW = [(0.064, 0.0), (0.064, -0.03), (0.02, -0.034), (0.014, -0.06), (0.018, -0.33), (-0.018, -0.33), (-0.014, -0.06), (-0.018, -0.034), (-0.056, -0.036), (-0.078, -0.056), (-0.068, -0.02), (-0.044, 0.0)]


# ───────────────────────────── tool pegboard ─────────────────────────────

def _holes(k: Kit, w, h, z, pitch, s, shape='square', color: Col = '#0a0b0c') -> None:
    """Grid of holes as one mesh of tiny dark facets."""
    nx, ny = int((w - 0.02) / pitch), int((h - 0.02) / pitch)
    m = 4 if shape == 'square' else 9
    a0 = math.pi / 4 if shape == 'square' else 0
    rr = s / math.sqrt(2) if shape == 'square' else s / 2
    v, f = [], []
    for i in range(nx + 1):
        for j in range(ny + 1):
            cx, cy = (i - nx / 2) * pitch, (j - ny / 2) * pitch
            f.append([len(v) + q for q in range(m)])
            v += [(cx + rr * math.cos(a0 + q * TAU / m), cy + rr * math.sin(a0 + q * TAU / m), z) for q in range(m)]
    k.add('plastic', Geo(v, f), color=color, uv='box', cull=False, crevice=0)


@kind('toolPegboard', budget=22000)
def tool_pegboard(k: Kit) -> None:
    """0 = perforated steel shadow board with hand tools, one of them long gone · 1 = birch board with dowels, drawing
    and paint tools (design studio) · 2 = louvred panel with parts bins, spanners and clamps · 3 = protective-equipment
    board. `color` = panel (0, 2, 3), painted dowel tips and shelf edge (1)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 4
    col = k.accent('#c9cfd2', '#e2795a', '#37505f', '#eef0ee')
    zb = -d / 2
    [_shadow_board, _studio_board, _louvre_board, _ppe_board][st](k, w, h, d, zb, col)


def _steel_panel(k: Kit, w, h, zb, col, holes=True) -> float:
    """Folded steel panels (≤ 0.62 m wide) on two wall rails. Returns the front plane."""
    t = 0.014
    n = max(1, round(w / 0.55))
    pw = w / n
    for y in (-1, 1):
        k.add('metal', box(w - 0.06, 0.03, 0.006), at=(0, y * (h / 2 - 0.09), zb + 0.003), color='#8f959b')
    for i in range(n):
        x = -w / 2 + pw * (i + 0.5)
        k.add('paint', box(pw - 0.0016, h, t, 0.0035, 2).drop('nz'), at=(x, 0, zb + 0.004 + t / 2), color=col, grain='y', uvo=(0.3 * i, 0))
        z = zb + 0.004 + t
        with k.frame(at=(x, 0, z)):
            if holes:
                _holes(k, pw - 0.03, h - 0.03, 0.0003, 0.038, 0.0095)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    with k.frame(at=(sx * (pw / 2 - 0.011), sy * (h / 2 - 0.011), 0)):
                        hw.screw(k, 0.0045)
    return zb + 0.004 + t


def _shadow_board(k: Kit, w, h, d, zb, col) -> None:
    z = _steel_panel(k, w, h, zb, col)
    ink = '#33474f'
    m = 0.055 if h < 0.8 else 0.07
    with k.frame(at=(0, 0, z)):
        y = h / 2 - m
        # header strip
        k.add('paint', prism(rrect(w - 0.05, 0.026, 0.004, 2), 0.0006).drop('nz'), at=(0, h / 2 - 0.024, 0.0004), color=ink, uv='box', cull=False)
        with k.frame(at=(-w / 2 + 0.04, h / 2 - 0.024, 0.0009)):
            text(k, 'IF IT IS NOT HERE, IT WAS NEVER HERE', 0.0125, align='left', color='#ece7da', fit=w - 0.12)
        x = -w / 2 + 0.10
        low = -h / 2 + 0.05

        def hook(dx=0.0, dy=0.0, out=0.026):
            with k.frame(at=(dx, dy, 0)):
                l_hook(k, out)
        # the hammer that never came back: only its shadow, and a tag
        with k.frame(at=(x, y, 0)):
            shadow(k, HAMMER_SHADOW, ink)
            hook(-0.022, -0.004), hook(0.022, -0.004)
            k.add('paper', plane(0.05, 0.032), at=(0.004, -0.05, 0.028), rot=(-6, 0, -5), color='#efe3b4', cull=False, uv='box')
            with k.frame(at=(0.004, -0.05, 0.0284), rot=(-6, 0, -5)):
                text(k, 'BORROWED', 0.0062, at=(0, 0.005, 0), color='#23314a')
                text(k, '1998', 0.0062, at=(0, -0.006, 0), color='#23314a')
        x += 0.185
        with k.frame(at=(x, y, 0)):
            shadow(k, HAMMER_SHADOW, ink)
            hook(-0.022, -0.034), hook(0.022, -0.034)
            with k.frame(at=(0, 0, 0.002), rot=(0, 0, k.r(-1.5, 1.5))):
                claw_hammer(k)
        x += 0.13
        # spanners, large to small
        ns = min(8, max(3, int((w * 0.5 - 0.30) / 0.032) + 3))
        for i in range(ns):
            L = 0.255 - 0.021 * i
            if x + 0.02 > w / 2 - 0.05:
                break
            with k.frame(at=(x, y, 0)):
                s = (L / 0.2) ** 0.8
                shadow(k, [(-0.0125 * s, 0.011 * s), (0.0125 * s, 0.011 * s), (0.0125 * s, -0.012 * s), (0.006 * s, -0.02 * s), (0.006 * s, -L + 0.03 * s), (0.017 * s, -L + 0.016 * s), (0.012 * s, -L), (-0.012 * s, -L), (-0.017 * s, -L + 0.016 * s), (-0.006 * s, -L + 0.03 * s), (-0.006 * s, -0.02 * s), (-0.0125 * s, -0.012 * s)], ink, 0.003)
                hook(out=0.018)
                with k.frame(at=(0, 0, 0.005), rot=(0, 0, k.r(-2.5, 2.5))):
                    spanner(k, L)
            x += 0.040 - 0.0018 * i
        x += 0.035
        cols = ('#b8322a', YELLOW, '#2b66a8', '#2f7a55', '#b8322a', '#22252a')
        # screwdrivers in a rack
        nd = min(6, max(0, int((w / 2 - 0.05 - x) / 0.036)))
        if nd >= 2:
            k.add('metal', box(nd * 0.036 + 0.006, 0.003, 0.034, 0.0008, 1), at=(x + (nd - 1) * 0.018, y - 0.062, 0.017), color='#b9bec4')
            k.add('metal', box(nd * 0.036 + 0.006, 0.026, 0.002), at=(x + (nd - 1) * 0.018, y - 0.05, 0.001), color='#b9bec4')
            for i in range(nd):
                with k.frame(at=(x, y + 0.0, 0.004), rot=(0, 0, k.r(-1.0, 1.0))):
                    screwdriver(k, 0.23 - 0.018 * i, cols[i % 6], 'flat' if i % 2 == 0 else 'cross')
                x += 0.036
        x += 0.05
        npl = 0
        while x < w / 2 - 0.05 and npl < 3:
            npl += 1
            with k.frame(at=(x, y, 0)):
                shadow(k, [(-0.01, 0), (0.01, 0), (0.024, -0.075), (0.03, -0.19), (-0.03, -0.19), (-0.024, -0.075)], ink, 0.004)
                hook(-0.012, -0.066, 0.018), hook(0.012, -0.066, 0.018)
                with k.frame(at=(0, 0, 0.003), rot=(0, 0, k.r(-2, 2))):
                    pliers(k, 0.19, k.choice(('#b8322a', '#2b66a8', YELLOW)))
            x += 0.085
        # lower field: long tools, stacked
        yl = y - 0.375
        room = yl - low
        if room > 0.05:
            wl = min(0.52, w * 0.46)
            with k.frame(at=(-w / 2 + 0.055 + wl / 2, yl - 0.012, 0)):
                bl = wl - 0.115
                shadow(k, [(-wl / 2, -0.066), (-wl / 2 + bl, 0.004), (wl / 2 - 0.005, 0.012), (wl / 2 + 0.002, -0.02), (wl / 2 - 0.02, -0.06), (wl / 2, -0.122), (wl / 2 - 0.06, -0.128), (-wl / 2 + bl, -0.114), (-wl / 2, -0.112)], ink, 0.005)
                hook(-wl * 0.12, -0.045, 0.02), hook(wl / 2 - 0.055, -0.03, 0.02)
                with k.frame(at=(0, 0, 0.003), rot=(0, 0, -0.8)):
                    hand_saw(k, wl)
            xr = -w / 2 + 0.055 + wl + 0.075
            with k.frame(at=(xr, yl + 0.0, 0)):
                shadow(k, [(-0.036, 0), (0.038, 0), (0.038, -0.07), (-0.036, -0.07)], ink, 0.004)
                hook(-0.018, 0.0, 0.04)
                tape_measure(k)
            xr += 0.09
            if xr + 0.04 < w / 2:
                with k.frame(at=(xr, yl + 0.075, 0)):
                    shadow(k, [(-0.036, 0.0), (0.030, 0.0), (0.034, -0.05), (0.014, -0.1), (0.016, -0.25), (-0.016, -0.25), (-0.012, -0.1), (-0.036, -0.07)], ink, 0.003)
                    hook(0, -0.105, 0.02)
                    adjustable(k)
                xr += 0.075
            if room > 0.2 and xr < w / 2:
                L = min(0.6, w - 0.12)
                with k.frame(at=(-w / 2 + 0.055 + L / 2, yl - 0.175, 0)):
                    shadow(k, [(-L / 2, 0), (L / 2, 0), (L / 2, -0.052), (-L / 2, -0.052)], ink, 0.004)
                    hook(-L * 0.25, -0.052, 0.03), hook(L * 0.25, -0.052, 0.03)
                    spirit_level(k, L)
            if xr + 0.16 < w / 2:
                with k.frame(at=(xr, yl + 0.075, 0)):
                    shadow(k, [(0, 0), (0.186, 0), (0.186, -0.026), (0.032, -0.026), (0.032, -0.3), (0, -0.3)], ink, 0.003)
                    hook(0.016, -0.03, 0.012)
                    try_square(k)
        # bottom rail: shears, a tin of keys nobody can match, a rack of hex keys
        if room > 0.33:
            yb = low + 0.13
            with k.frame(at=(-w / 2 + 0.12, yb + 0.03, 0)):
                shadow(k, [(-0.05, 0.0), (0.05, 0.0), (0.05, -0.06), (0.014, -0.10), (0.008, -0.155), (-0.008, -0.155), (-0.014, -0.10), (-0.05, -0.06)], ink, 0.004)
                hook(-0.024, -0.004), hook(0.024, -0.004)
                with k.frame(at=(0, 0.002, 0.003), rot=(0, 0, k.r(-2, 2))):
                    scissors(k, 0.16, '#b8322a')
            nk = 7
            xk = -w / 2 + 0.24
            k.add('plastic', box(nk * 0.021 + 0.012, 0.020, 0.022, 0.003, 1), at=(xk + nk * 0.0105, yb, 0.011), color='#1d2024')
            for i in range(nk):
                L, r_ = 0.115 - 0.010 * i, 0.0036 - 0.00033 * i
                x_ = xk + 0.016 + i * 0.021
                p = fillet([(x_, yb + 0.02, 0.012), (x_, yb - L, 0.012), (x_ + 0.014 + L * 0.12, yb - L, 0.012)], r_ * 2.6, 3)
                k.add('metal', tube(p, r_, 6, smooth=0), color='#50565d')
            xb = xk + nk * 0.021 + 0.05
            nb = int((w / 2 - 0.04 - xb) / 0.108)
            for i in range(max(0, nb)):
                with k.frame(at=(xb + 0.052 + i * 0.108, low - 0.01, 0)):
                    _bin(k, 0.104, 0.08, min(0.036, d / 2 - z - 0.002), '#b8322a' if i != nb - 1 else YELLOW, i)
        chips(k, 10, w - 0.01, h - 0.01, 0.005, edge=True)


def _studio_board(k: Kit, w, h, d, zb, col) -> None:
    """Birch board with a painted field that runs on over the tools: drawing instruments, brushes, colour, tape."""
    t = 0.018
    k.add('birch', box(w, h, t, 0.0012, 2), at=(0, 0, zb + 0.012 + t / 2), grain='x', faces={f: 'ply' for f in ('px', 'nx', 'py', 'ny')}, color='#f8f6f2')
    for sy in (-1, 1):
        k.add('birch', box(w - 0.12, 0.05, 0.012), at=(0, sy * (h / 2 - 0.1), zb + 0.006), grain='x')
    z = zb + 0.012 + t
    pitch = 0.05
    with k.frame(at=(0, 0, z)):
        # quarter disc and band in two house colours, cut off by the edge of the board
        R = min(h * 0.86, w * 0.62)
        q = np.linspace(90, 180, 26) * DEG
        k.add('paint', Geo([(w / 2 - 0.001, -h / 2 + 0.001, 0.0004)] + [(w / 2 - 0.001 + R * math.cos(a), -h / 2 + 0.001 + R * math.sin(a), 0.0004) for a in q], [list(range(27))]), color=col, uv='box', cull=False, crevice=0)
        r0, r1 = R * 1.04, R * 1.16
        v = [(w / 2 - 0.001 + r * math.cos(a), -h / 2 + 0.001 + r * math.sin(a), 0.0004) for r in (r1, r0) for a in q]
        v = [(max(-w / 2 + 0.001, x), min(h / 2 - 0.001, y), zz) for x, y, zz in v]
        k.add('paint', Geo(v, [(i, i + 1, 27 + i, 26 + i) for i in range(25)]), color='#2f55c8', uv='box', cull=False, crevice=0)
        _holes(k, w - 0.03, h - 0.03, 0.0010, pitch, 0.0085, 'round', color='#2a1c10')
        nx, ny = int((w - 0.05) / pitch), int((h - 0.05) / pitch)
        P = lambda i, j: ((i - nx / 2) * pitch, (ny / 2 - j) * pitch)
        room = d - 0.012 - t - 0.002

        def dowel(i, j, out=0.024):
            x, y = P(i, j)
            k.add('birch', cyl(0.0055, out, seg=10, axis='z', caps='none'), at=(x, y, out / 2), color='#e8e3d9')
            k.add('paint', cyl(0.0057, 0.006, seg=10, axis='z', bevel=0.0012, bseg=1), at=(x, y, out + 0.002), color='#f4f0e6')
            return x, y
        # left: rule, set square, French curve
        i = 1
        x, y = dowel(i, 0)
        L = min(0.52, h - 0.2)
        with k.frame(at=(x, y + 0.012, 0.004), rot=(0, 0, k.r(-0.8, 0.8))):
            k.add('metal', prism(round_poly([(-0.018, 0), (0.018, 0), (0.018, -L), (-0.018, -L)], [0.018, 0.018, 0.001, 0.001], 4), 0.0014, 0.0003, 1), color='#d5d9dd', uv='box', grain='y')
            for q_ in range(3, int(L / 0.01)):
                ln = 0.012 if q_ % 5 == 0 else 0.006
                k.add('plastic', plane(ln, 0.0009), at=(0.018 - ln / 2, -q_ * 0.01, 0.0011), color='#1b1d20', cull=False, crevice=0, uv='box')
            text(k, 'APPROXIMATE', 0.013, at=(-0.006, -L * 0.62, 0.0011), rot=(0, 0, 90), color='#c33b2c')
        i += 1
        x, y = dowel(i, 0)
        with k.frame(at=(x + 0.030, y + 0.012, 0.006), rot=(0, 0, k.r(-2, 2))):
            o = [(-0.045, 0), (0.19, -0.0), (-0.045, -0.235)]
            hole = [(0.0, -0.045), (0.082, -0.045), (0.0, -0.127)]
            k.add('gloss', prism(o, 0.0034, 0.0006, 1, holes=[hole]), color='#e8601c', uv='box')
        x, y = P(4, 5)
        if h > 0.7:
            x, y = dowel(4, 5)
            with k.frame(at=(x, y, 0.010), rot=(0, 0, 14)):      # French curve: a comma of cobalt acrylic
                c0 = catmull([(-0.014, 0.012, 0), (0.030, 0.016, 0), (0.066, -0.022, 0), (0.070, -0.078, 0), (0.036, -0.128, 0), (-0.024, -0.168, 0), (-0.070, -0.176, 0), (-0.032, -0.142, 0), (-0.006, -0.100, 0), (0.004, -0.062, 0), (-0.022, -0.030, 0)], 4, closed=True)
                ring = [(0.036 + 0.017 * math.cos(a), -0.050 + 0.024 * math.sin(a)) for a in np.linspace(0, TAU, 15)[:-1]]
                k.add('gloss', prism([(a, b) for a, b, _ in c0], 0.0034, 0.0006, 1, holes=[ring]), color='#2f55c8', uv='box')
        # scissors, then brushes in ascending width, dipped in the house colours
        i = 7
        if nx >= 12:
            x, y = dowel(i, 0)
            with k.frame(at=(x, y + 0.004, 0.003), rot=(0, 0, k.r(-3, 3))):
                scissors(k)
            i += 2
        dips = ('#e85d8a', '#2f55c8', '#f08a2c', '#7ac9a8', None, '#e85d8a', '#f4c430')
        j = 0
        bx = P(i, 0)[0]
        while j < 7:
            bw = 0.028 + 0.007 * j
            if bx + bw * 0.5 > w / 2 - 0.02:
                break
            i_ = round(bx / pitch + nx / 2)
            x, y = dowel(i_, 0, 0.020)
            with k.frame(at=(x, y + 0.002, 0.002), rot=(0, 0, k.r(-3, 3))):
                paint_brush(k, bw, dip=dips[j], handle=('#ffffff', '#e9d9bd', '#2f55c8', '#e9d9bd', '#ffffff', '#e9d9bd', '#23262b')[j], slot='birch' if j % 2 else 'gloss')
            bx = P(i_ + 1, 0)[0] + (0.0 if j < 1 else pitch * 0.5 if bw < 0.045 else pitch)
            j += 1
        # paint tubes in clips, a gap where the good red was
        cols = ('#e85d8a', '#c22a4a', '#f08a2c', '#f4c430', '#7ac9a8', '#2f8f7a', '#2f55c8', '#26364d', '#7a4aa0', '#efe9da', '#23262b')
        j0 = 5
        rowy = lambda j: P(0, j)[1]
        if ny > 13:
            n = 0
            for i in range(8 if nx >= 16 else 5, nx):
                x, y = P(i, j0)
                if n != 6:
                    k.add('metal', cyl(0.0018, 0.016, seg=6, axis='z'), at=(x, y, 0.008), color='#b9bec3')
                    with k.frame(at=(x, y - 0.002, 0.0), rot=(0, 0, k.r(-3, 3))):
                        paint_tube(k, cols[n % 11])
                n += 1
        # tape rolls: two deep on the long dowels
        tc = ('#d8577f', '#efe6d4', '#2c4fae', '#d9a428', '#79b89c', '#c9a26a', '#23262b')
        jr = 9 if ny > 13 else min(ny - 2, max(5, ny // 2))
        n = 0
        for i in range(nx - 1, 8 if nx >= 16 else 3, -2):
            if n > 4:
                break
            deep = room > 0.026
            x, y = dowel(i, jr + (n % 2 if ny > 13 else 0), 0.032 if deep else 0.020)
            with k.frame(at=(x, y + 0.006, 0)):
                tape_roll(k, 0.044 + 0.005 * (n % 3), 0.012, tc[(n + k.v // 4) % 7])
            if not deep:
                n += 1
                continue
            with k.frame(at=(x, y + 0.006, 0.0145), rot=(0, 0, k.r(-20, 20))):
                tape_roll(k, 0.042 + 0.004 * ((n + 1) % 3), 0.014, tc[(n + 3 + k.v // 4) % 7])
            n += 1
        # colour cards, taped up in a grid that somebody stopped caring about
        if h > 0.7:
            cw, ch = 0.082, 0.112
            nc = max(3, min(6, int(w * 0.50 / (cw + 0.012))))
            names = (('PINK', '#d8577f'), ('PINKER', '#e58aa5'), ('COBALT', '#2c4fae'), ('DEBT', '#a33a2a'), ('MINT', '#79b89c'), ('OLD MINT', '#5e8f7c'), ('ORANGE', '#e07f2e'), ('PEACH', '#eab48a'), ('BEIGE 7', '#d9cdb6'), ('BEIGE 8', '#d8ccb5'), ('NAVY', '#26364d'), ('BLACK-ISH', '#2b2d31'))
            for q_ in range(2 * nc):
                i_, r_ = q_ % nc, q_ // nc
                x = w / 2 - 0.040 - cw / 2 - (nc - 1 - i_) * (cw + 0.012)
                y = -h / 2 + 0.040 + ch / 2 + (1 - r_) * (ch + 0.014)
                nm, cc = names[(q_ * 5 + k.v // 4) % 12]
                a_ = k.r(-1.2, 1.2) if q_ != nc + 1 else -9.0
                with k.frame(at=(x, y, 0.0014 + (0.0012 if a_ < -5 else 0)), rot=(0, 0, a_)):
                    k.add('paper', plane(cw, ch), color='#f6f3ea', uv='box', cull=False, crevice=0.2)
                    k.add('paint', plane(cw - 0.002, ch * 0.74), at=(0, ch * 0.125, 0.0004), color=cc, uv='box', cull=False, crevice=0)
                    text(k, nm, 0.0095, at=(-cw / 2 + 0.006, -ch * 0.375, 0.0004), align='left', color='#2b2d31', fit=cw - 0.012)
                    k.add('metal', cyl(0.0028, 0.004, seg=8, axis='z', caps='top'), at=(0, ch * 0.44, 0.002), color='#c9cdd1')
        # little shelf with ink pots and a hand-lettered box
        sy = -h / 2 + 0.085
        sw = min(0.42, w * 0.36)
        sx = -w / 2 + 0.07 + sw / 2
        k.add('birch', box(sw, 0.012, room - 0.004, 0.0012, 1), at=(sx, sy, (room - 0.004) / 2), grain='x', faces={'pz': 'ply', 'px': 'ply', 'nx': 'ply'})
        k.add('paint', box(sw, 0.02, 0.004, 0.001, 1), at=(sx, sy + 0.004, room - 0.003), color=col)
        px = sx - sw / 2 + 0.026
        for q_, c in enumerate(('#e85d8a', '#2f55c8', '#f08a2c', '#7ac9a8', '#23262b')):
            if px > sx + sw / 2 - 0.03:
                break
            k.add('clear', cyl(0.0125, 0.042, seg=14, bevel=0.002, bseg=1), at=(px, sy + 0.027, 0.0135), color=lin(c).shade(0.4))
            k.add('gloss', cyl(0.0112, 0.026, seg=14), at=(px, sy + 0.020, 0.0135), color=c)
            k.add('plastic', cyl(0.0095, 0.014, seg=14, bevel=0.0015, bseg=1), at=(px, sy + 0.055, 0.0135), color='#1c1e21')
            px += 0.030 + k.r(0, 0.005)
        if px + 0.12 < sx + sw / 2:
            k.add('cardboard', box(0.10, 0.055, 0.02, 0.001, 1), at=(px + 0.055, sy + 0.034, 0.012), color=grey(1.35))
            text(k, 'BLUE-ISH', 0.013, at=(px + 0.055, sy + 0.038, 0.0222), color='#2f55c8')
        # the studio's own spectacles, left where the anamorphs are checked
        if h > 0.82:
            gx, gy = P(4, ny - 7)
            k.add('birch', cyl(0.0055, 0.026, seg=10, axis='z'), at=(gx, gy, 0.013), color='#e8e3d9')
            with k.frame(at=(gx, gy + 0.004, 0.006), rot=(0, 0, -5)):
                perspective_glasses(k)
        for sgn in (-1, 1):
            for sy_ in (-1, 1):
                with k.frame(at=(sgn * (w / 2 - 0.012), sy_ * (h / 2 - 0.012), 0.0004)):
                    hw.screw(k, 0.005, 'flat', color='#c4c8cc')


def _bin(k: Kit, w, h, dd, col: Col, fill: int) -> None:
    """Open-fronted parts bin hanging on the panel (origin = back, bottom centre)."""
    c = lin(col)
    side = [(0, 0), (dd * 0.86, 0), (dd, h * 0.45), (dd * 0.62, h), (0, h)]
    t = 0.002
    for s in (-1, 1):
        k.add('plastic', prism([(-a, b) for a, b in side], t).rot(y=90), at=(s * (w / 2 - t / 2), 0, 0), color=c, uv='box')
    k.add('plastic', box(w - 2 * t, t, dd * 0.86), at=(0, t / 2, dd * 0.43), color=c.shade(0.9))
    k.add('plastic', bar((0, t / 2, dd * 0.86), (0, h * 0.45, dd), w - 2 * t, t, 0, up=(0, 0, 1)), color=c)
    k.add('plastic', box(w - 2 * t, h, t), at=(0, h / 2, t / 2), color=c.shade(0.85))
    k.add('plastic', cyl(0.0022, w, seg=6, axis='x'), at=(0, h * 0.45, dd), color=c)
    with k.frame(at=(0, h * 0.23, dd * 0.93 + 0.0022), rot=(math.atan2(dd * 0.14, h * 0.45) / DEG, 0, 0)):
        k.add('paper', plane(w * 0.66, h * 0.24), color='#efeade', cull=False, uv='box', crevice=0)
        text(k, BIN_WORDS[(fill * 5 + 3) % len(BIN_WORDS)], h * 0.125, at=(0, 0, 0.0003), color='#23262b', fit=w * 0.58, seg=2)
    kind_ = fill % 4
    fy = h * 0.42
    if kind_ == 0:
        for _ in range(5):
            k.add('metal', hex_nut(0.008, 0.006), at=(k.r(-w / 2 + 0.01, w / 2 - 0.01), fy, k.r(0.01, dd * 0.8)), rot=(k.r(50, 130), k.r(0, 180), 0), color='#c1c6cb')
    elif kind_ == 1:
        for _ in range(5):
            k.add('metal', cyl(0.0028, 0.036, seg=5), at=(k.r(-w / 2 + 0.018, w / 2 - 0.018), fy + 0.003, k.r(0.012, dd * 0.75)), rot=(k.r(75, 105), k.r(0, 180), 0), color='#d9b777')
    elif kind_ == 2:
        for q in range(3):
            k.add('rubber', torus(0.012, 0.0026, 9, 4), at=(k.r(-w / 2 + 0.018, w / 2 - 0.018), fy + 0.004 * q * 0.5, k.r(0.016, dd * 0.7)), rot=(k.r(-20, 20), 0, k.r(-20, 20)), color='#1c1e21')
    k.add('plastic', plane(w - 2 * t, dd * 0.88, axis='y'), at=(0, h * (0.36 if kind_ != 3 else 0.08), dd * 0.44), color='#2a2d31' if kind_ != 3 else c.shade(0.5), cull=False, uv='box', crevice=0)


def _hacksaw(k: Kit, L=0.40) -> None:
    """Hacksaw hung by its back: bent tube frame, taut blade, pistol grip."""
    f = fillet([(-L / 2, -0.115, 0.010), (-L / 2, -0.012, 0.010), (L / 2 - 0.05, -0.012, 0.010), (L / 2 - 0.05, -0.115, 0.010)], 0.022, 5)
    k.add('metal', sweep(rrect(0.007, 0.013, 0.002, 1), f, up=(0, 0, 1)), color='#b9bec3')
    k.add('metal', box(L - 0.052, 0.012, 0.0010), at=(-0.025, -0.108, 0.010), color='#3f4a63')
    m = int((L - 0.06) / 0.006)
    v = [(-L / 2 + 0.006 + 0.006 * i, -0.114 - (0.0028 if i % 2 else 0), 0.0106) for i in range(m)] + [(-L / 2 + 0.006 + 0.006 * i, -0.112, 0.0106) for i in range(m)]
    k.add('metal', Geo(v, [(i, i + 1, m + i + 1, m + i) for i in range(m - 1)]), color='#3f4a63', cull=False, uv='box', crevice=0)
    for x in (-L / 2, L / 2 - 0.05):
        k.add('metal', cyl(0.0042, 0.016, seg=8, axis='z'), at=(x, -0.108, 0.012), color='#8f959b')
    g = round_poly([(L / 2 - 0.052, -0.050), (L / 2 - 0.020, -0.046), (L / 2 + 0.034, -0.150), (L / 2 + 0.006, -0.166), (L / 2 - 0.030, -0.112), (L / 2 - 0.052, -0.110)], [0.006, 0.014, 0.012, 0.012, 0.012, 0.004], 4)
    k.add('plastic', prism(g, 0.026, 0.008, 3).shade(50), at=(0, 0, 0.015), color=SAFETY, uv='box')
    k.add('metal', prism(ellipse(0.022, 0.030, 12), 0.027), at=(L / 2 - 0.030, -0.078, 0.015), color='#2a2d31', uv='box')


def _socket_rail(k: Kit, L) -> None:
    """Chrome sockets by size on a clip rail, one clip empty, with the ratchet that drives them hanging below."""
    k.add('metal', box(L, 0.020, 0.004, 0.0008, 1), at=(0, 0, 0.0055), color='#b8322a')
    x, i = -L / 2 + 0.020, 0
    n = int((L - 0.03) / 0.032)
    while x + 0.014 < L / 2:
        r = 0.0085 + 0.0075 * i / max(1, n - 1)
        x += r
        if i != n - 3:
            with k.frame(at=(x, 0, 0.0075)):
                D = 0.020 + r * 0.7
                k.add('chrome', lathe([(r, 0), (r, D * 0.42), (r * 0.93, D * 0.48), (r * 0.98, D * 0.55), (r * 0.98, D - 0.001), (r * 0.90, D), (r * 0.70, D)], 12, sharp=35).rot(x=90), color='#cfd4d8')
                k.add('plastic', prism([(r * 0.71 * math.cos(q * 60 * DEG), r * 0.71 * math.sin(q * 60 * DEG)) for q in range(6)], 0.0006).drop('nz'), at=(0, 0, D - 0.0012), color='#08090a', cull=False, crevice=0, uv='box')
        else:
            k.add('metal', box(0.010, 0.012, 0.006, 0.002, 1), at=(x, 0, 0.010), color='#8f959b')
        x += r + 0.0055
        i += 1


def _louvre_board(k: Kit, w, h, d, zb, col) -> None:
    z = _steel_panel(k, w, h, zb, col, holes=False)
    room = d / 2 - z
    with k.frame(at=(0, 0, z)):
        # rows of pressed hooks (louvres), merged
        ny, nx = int((h - 0.05) / 0.05), int((w - 0.04) / 0.075)
        for j in range(ny):
            for i in range(nx):
                x, y = (i - (nx - 1) / 2) * 0.075, (j - (ny - 1) / 2) * 0.05
                ww, e = 0.026, 0.005
                v = [(x - ww, y - 0.007, 0), (x + ww, y - 0.007, 0), (x + ww - 0.004, y + 0.006, e), (x - ww + 0.004, y + 0.006, e), (x - ww + 0.002, y + 0.0062, 0.0003), (x + ww - 0.002, y + 0.0062, 0.0003)]
                k.add('paint', Geo(v, [(0, 1, 2, 3)]), color=col.shade(1.10), uv='box', cull=False, crevice=0.3)
                k.add('plastic', Geo([v[3], v[2], v[5], v[4]], [(0, 1, 2, 3)]), color='#08090a', uv='box', cull=False, crevice=0)
        # bins: two sizes, bottom rows
        y = -h / 2 + 0.03
        cs = ('#a93228', '#a93228', '#d9a428', '#2b5f94', '#2b5f94', '#2b5f94')
        q = 0
        rows = [(0.082, 0.128), (0.058, 0.094)] + ([(0.058, 0.094)] if h > 0.85 else [])
        for r, (bh, bw) in enumerate(rows):
            n = int((w - 0.05) / (bw + 0.004))
            skip = k.ri(1, n - 1) if r else -1
            for i in range(n):
                x = (i - (n - 1) / 2) * (bw + 0.004)
                if i != skip:
                    with k.frame(at=(x, y, 0.004), rot=(0, 0, 0)):
                        _bin(k, bw, bh, min(room - 0.004, 0.036), cs[(i // 2 + r * 2) % 6], q)
                q += 1
            y += bh + (0.030 if h > 0.85 else 0.026)
        # above: spanners on a rail, sockets, saw, clamps, coil of cable
        top = h / 2 - 0.05
        fr = top - y
        x = -w / 2 + 0.06
        if fr > 0.2:
            i = 0
            rail = min(w * 0.45, 0.5)
            two = fr > 0.42       # room for a second row
            Ls = min(0.26 if two else 0.30, fr - 0.03)
            k.add('metal', box(rail, 0.022, 0.003, 0.0006, 1), at=(-w / 2 + 0.04 + rail / 2, top, 0.0055), color='#aeb4ba')
            while x < -w / 2 + rail + 0.02 and i < 11:
                with k.frame(at=(x, top, 0)):
                    l_hook(k, 0.018)
                    with k.frame(at=(0, 0, 0.008), rot=(0, 0, k.r(-1.0, 1.0))):
                        spanner(k, Ls * (1 - 0.055 * i), color='#c9ced2')
                x += 0.049 - 0.0016 * i
                i += 1
            if two:
                with k.frame(at=(-w / 2 + 0.04 + rail / 2, (y + top - Ls) / 2 - 0.004, 0)):
                    _socket_rail(k, min(rail, 0.44))
            x = -w / 2 + 0.04 + rail + 0.05
            R = min(0.085, fr * 0.32)
            n = 0
            while x < w / 2 - 2 * R - 0.12 and fr > 0.27 and n < 3:
                with k.frame(at=(x, top + 0.02, 0)):
                    f_clamp(k, min(0.36 - 0.045 * n, fr), (SAFETY, '#2f6fae', SAFETY)[n])
                x += 0.105
                n += 1
            # orange flex, coiled and tied; the saw under it
            cx = w / 2 - R - 0.035
            with k.frame(at=(cx, top, 0)):
                l_hook(k, 0.032)
                for j in range(4):
                    a = [(R * (1 - 0.02 * j) * math.sin(t), -R * 1.12 + R * 1.12 * math.cos(t) + 0.002 * math.sin(5 * t + 2 * j), 0.008 + 0.0068 * j + 0.002 * math.sin(3 * t + j)) for t in np.linspace(0, TAU, 25)[:-1]]
                    k.add('rubber', tube(a, 0.0036, 6, closed=True, smooth=0), color=SAFETY)
                k.add('fabric', box(0.014, 0.018, 0.034, 0.004, 1), at=(0, -2.24 * R, 0.0185), color='#17191c')
            sw = w / 2 - 0.04 - (x - 0.055 if n else -w / 2 + 0.04 + rail + 0.03)
            sy = top - 2.24 * R - 0.055
            if sy - 0.17 > y - 0.02 and w > 0.85:
                sl = min(0.36, 2 * R + 0.13)
                with k.frame(at=(w / 2 - 0.075 - sl / 2, sy, 0.002)):
                    for hx in (-sl * 0.28, sl * 0.12):
                        with k.frame(at=(hx, 0, 0)):
                            l_hook(k, 0.024)
                    _hacksaw(k, sl)


def _ppe_board(k: Kit, w, h, d, zb, col) -> None:
    t = 0.008
    k.add('plastic', prism(rrect(w, h, 0.012, 4), t, 0.0015, 1), at=(0, 0, zb + 0.004 + t / 2), color=col, uv='box')
    z = zb + 0.004 + t
    with k.frame(at=(0, 0, z)):
        hh = min(0.095, h * 0.13)
        k.add('paint', prism(rrect(w - 0.02, hh, 0.006, 3), 0.0008).drop('nz'), at=(0, h / 2 - 0.010 - hh / 2, 0.0004), color='#1c5fa8', uv='box', cull=False)
        fit = w - 0.10 - (0.16 if w > 0.7 else 0)
        text(k, 'PROTECTIVE EQUIPMENT', hh * 0.38, at=(0, h / 2 - 0.010 - hh * 0.38, 0.0010), color='#ffffff', fit=fit, weight=0.19)
        text(k, 'PROTECTS THE EQUIPMENT', hh * 0.18, at=(0, h / 2 - 0.010 - hh * 0.77, 0.0010), color='#ffffff', fit=fit)
        if w > 0.7:     # mandatory signs
            for s in (-1, 1):
                with k.frame(at=(s * (w / 2 - 0.02 - hh / 2), h / 2 - 0.010 - hh / 2, 0.0010)):
                    r = hh * 0.40
                    k.add('paint', disc(r, 26, axis='z'), color='#f4f1e8', cull=False, crevice=0, uv='box')
                    text(k, '!', r * 1.25, at=(0, 0, 0.0004), color='#1c5fa8', weight=0.26)
        ink = '#c3d2e2'
        n = max(2, round((w - 0.04) / 0.20))
        slot_w = (w - 0.03) / n
        x0 = -(n - 1) * slot_w / 2
        avail = h - hh - 0.034
        rows = max(1, round(avail / 0.35))
        ph = avail / rows
        q = 0
        items = ('goggles', 'ears', 'mask', 'gloves', 'gone', 'dust', 'knees', 'hot', 'loud', 'goggles', 'gloves', 'mask')
        lab = {'goggles': 'EYES', 'ears': 'EARS', 'mask': 'OPINIONS', 'gloves': 'HANDS', 'gone': 'COURAGE', 'dust': 'SMALL TALK', 'knees': 'NEGOTIATION', 'hot': 'HANDS (TIED)', 'loud': 'ALL-HANDS'}
        for r in range(rows):
            for i in range(n):
                it = items[(q + k.v // 4) % len(items)]
                cy = h / 2 - 0.018 - hh - ph * (r + 0.5)
                with k.frame(at=(x0 + i * slot_w, cy, 0)):
                    k.add('paint', prism(rrect(slot_w - 0.012, ph - 0.012, 0.01, 3), 0.0006).drop('nz'), at=(0, 0, 0.0004), color=ink, uv='box', cull=False, crevice=0.2)
                    k.add('paint', prism(rrect(slot_w - 0.012, 0.034, 0.008, 3), 0.0006).drop('nz'), at=(0, -ph / 2 + 0.023, 0.0010), color='#1c5fa8', uv='box', cull=False, crevice=0)
                    text(k, lab[it], 0.0150, at=(0, -ph / 2 + 0.023, 0.0015), color='#f4f1e8', fit=slot_w - 0.03)
                    top = min(ph / 2 - 0.032, 0.125)
                    with k.frame(at=(0, top, 0)):
                        k.add('metal', cyl(0.004, 0.034, seg=8, axis='z'), at=(0, 0.004, 0.017), color='#b9bec4')
                        k.add('metal', cyl(0.009, 0.002, seg=12, axis='z'), at=(0, 0.004, 0.0015), color='#b9bec4')
                        with k.frame(at=(0, 0, 0.002), rot=(0, 0, k.r(-2, 2))):
                            if it == 'goggles':
                                goggles(k)
                            elif it in ('ears', 'loud'):
                                ear_defenders(k, YELLOW if it == 'ears' else '#b8322a')
                            elif it == 'mask':
                                respirator(k)
                            elif it == 'dust':
                                dust_mask(k)
                            elif it == 'knees':
                                with k.frame(at=(-0.014, 0, 0), rot=(0, 0, 4)):
                                    knee_pad(k)
                            elif it in ('gloves', 'hot'):
                                c = '#2f7a70' if it == 'gloves' else '#c4541b'
                                with k.frame(at=(-0.026, -0.004, 0), rot=(0, 0, 3)):
                                    glove(k, c, 1, 0.88)
                                with k.frame(at=(0.030, -0.006, 0.014), rot=(0, 0, -4)):
                                    glove(k, c, -1, 0.88)
                            else:
                                text(k, '?', 0.105, at=(0, -0.105, 0), color='#8fa9c4')
                q += 1
        for sx in (-1, 1):
            for sy in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.012), sy * (h / 2 - 0.012), 0)):
                    hw.screw(k, 0.004)


# ───────────────────────────── workbench ─────────────────────────────

def vise(k: Kit, s=1.0, col: Col = '#2f5d8a') -> None:
    """Engineer's vise standing on y = 0, screw axis along Z, moving jaw towards +Z. About 0.16 m wide at s = 1."""
    c = lin(col)
    with k.frame():
        P = lambda g: g.scale(s) if s != 1 else g
        k.add('paint', P(prism(round_poly([(-0.07, -0.075), (0.07, -0.075), (0.07, 0.02), (0.035, 0.055), (-0.035, 0.055), (-0.07, 0.02)], 0.014, 3), 0.018, 0.004, 2).rot(x=-90).move(y=0.009)), color=c, uv='box')
        for x, z in ((-0.052, 0.055), (0.052, 0.055), (0, -0.035)):
            with k.frame(at=(x * s, 0.018 * s, z * s), rot=(-90, 0, 0)):
                hw.screw(k, 0.0075 * s, 'hex')
        k.add('paint', P(lathe([(0.048, 0.016), (0.046, 0.024), (0.036, 0.034), (0.034, 0.045)], 18, sharp=40)), color=c.shade(0.9))
        # body: a casting that swells under the fixed jaw
        body = loft([[(x * a, y, zc - z * b) for x, z in rrect(0.09, 0.11, 0.02, 3)] for y, a, b, zc in ((0.040, 0.85, 0.7, -0.01), (0.055, 1.0, 1.15, 0.0), (0.082, 1.0, 1.2, 0.0), (0.092, 0.92, 1.1, 0.0))], sharp=40)
        k.add('paint', P(body), color=c, uv='box')
        k.add('paint', P(prism(round_poly([(-0.02, 0.06), (0.045, 0.06), (0.03, 0.092), (0.016, 0.105), (0.016, 0.142), (-0.018, 0.142), (-0.055, 0.092), (-0.066, 0.075)], [0, 0.01, 0.01, 0.004, 0.003, 0.012, 0.012, 0.008], 3), 0.15, 0.004, 2).rot(y=-90)), color=c, uv='box')
        # moving jaw on its slide
        k.add('metal', P(box(0.052, 0.034, 0.15, 0.003, 1).move(0, 0.074, 0.09)), color='#9aa0a6', grain='z')
        jaw = prism(round_poly([(-0.030, 0.052), (0.030, 0.052), (0.034, 0.09), (0.0, 0.142), (-0.030, 0.142)], [0.006, 0.010, 0.02, 0.012, 0.003], 3), 0.15, 0.004, 2).rot(y=-90)
        k.add('paint', P(jaw.scale(1, 1, -1).move(0, 0, 0.082)), color=c, uv='box')
        for z, sg in ((0.0185, 1), (0.0475, -1)):  # hardened jaw plates with cross-hatching
            k.add('metal', P(box(0.148, 0.026, 0.006, 0.0008, 1).move(0, 0.128, z)), color='#c4c9cd', grain='x')
            for i in range(14):
                k.add('metal', P(box(0.0016, 0.022, 0.0008).move(-0.068 + i * 0.0105, 0.128, z + sg * 0.0033)), color='#7d838a', crevice=0)
        # screw, collar, tommy bar with knobs
        k.add('metal', P(cyl(0.0105, 0.05, seg=14, axis='z').move(0, 0.074, 0.178)), color='#b4b9be')
        k.add('metal', P(cyl(0.0165, 0.022, seg=16, axis='z', bevel=0.003).move(0, 0.074, 0.198)), color='#8d9399')
        a = k.r(12, 28)
        with k.frame(at=(0, 0.074 * s, 0.198 * s), rot=(0, 0, a)):
            k.add('chrome', P(cyl(0.0052, 0.17, seg=10, axis='x').move(0.028, 0, 0)), color=C.steel)
            for x in (-0.057, 0.113):
                k.add('chrome', P(sphere(0.0088, 10, 6).move(x, 0, 0)), color=C.steel)


def toolbox(k: Kit, w=0.42, h=0.17, d=0.2, col: Col = '#b8322a') -> None:
    """Steel toolbox standing on y = 0: pressed ribs, lid with a ridge, catches, carrying handle."""
    c = lin(col)
    bh = h * 0.62
    k.add('paint', box(w, bh, d, 0.006, 2).drop('ny py'), at=(0, bh / 2, 0), color=c, grain='x')
    for y in (bh * 0.35, bh * 0.62):
        k.add('paint', box(w - 0.03, 0.008, d + 0.004, 0.0035, 1), at=(0, y, 0), color=c)
    k.add('plastic', box(w - 0.004, 0.003, d - 0.004), at=(0, bh, 0), color=DARK)
    lid = [(-d / 2 - 0.003, 0), (-d / 2 - 0.003, h * 0.10), (-d * 0.22, h * 0.30), (d * 0.22, h * 0.30), (d / 2 + 0.003, h * 0.10), (d / 2 + 0.003, 0)]
    k.add('paint', prism(round_poly(lid, [0, 0.008, 0.012, 0.012, 0.008, 0], 3), w + 0.006, 0.0025, 1).rot(y=90), at=(0, bh + 0.002, 0), color=c.shade(0.96), uv='box')
    top = bh + h * 0.30 + 0.002
    hp = fillet([(-w * 0.2, top - 0.002, 0), (-w * 0.2, top + 0.022, 0), (w * 0.2, top + 0.022, 0), (w * 0.2, top - 0.002, 0)], 0.014, 4)
    k.add('chrome', tube(hp, 0.004, 8, smooth=0), color=C.steel)
    k.add('rubber', cyl(0.009, w * 0.24, seg=12, axis='x', bevel=0.003, bseg=1), at=(0, top + 0.022, 0), color='#17191c')
    for s in (-1, 1):
        k.add('metal', box(0.026, 0.042, 0.004, 0.0015, 1), at=(s * w * 0.3, bh - 0.002, d / 2 + 0.006), color='#c4c9ce')
        k.add('metal', cyl(0.004, 0.028, seg=8, axis='x'), at=(s * w * 0.3, bh + 0.016, d / 2 + 0.007), color='#a9afb5')
    with k.frame(at=(0, bh * 0.48, d / 2 + 0.0024)):
        text(k, 'BLUNT INSTRUMENTS', 0.013, color='#f1ece0', fit=w * 0.36)
        chips(k, 6, w * 0.9, bh * 0.8, 0.005)


def _bench_legs(k: Kit, w, d, h, s, col, zoff=0.0, foot=True) -> None:
    for sx in (-1, 1):
        for sz in (-1, 1):
            x, z = sx * (w / 2 - s / 2), zoff + sz * (d / 2 - s / 2)
            k.add('paint', box(s, h - (0.022 if foot else 0), s, 0.0035, 2).drop('py ny'), at=(x, h / 2 + (0.011 if foot else 0), z), color=col, grain='y')
            if foot:
                k.add('plastic', box(s - 0.004, 0.004, s - 0.004), at=(x, 0.022, z), color='#101114')
                with k.frame(at=(x, 0, z)):
                    hw.glide(k, 0.021, 0.011, stem=0.014)


@kind('workbench', budget=17000)
def workbench(k: Kit) -> None:
    """0 = joiner's bench, laminated top with bench dogs and a face vice · 1 = steel assembly bench: drawers, engineer's
    vise, power rail, toolbox · 2 = packing bench: paper roll, tape gun, cartons laid flat · 3 = welding table: drilled
    steel plate, clamps, chequer shelf. `color` = legs and frame (1-3), painted stretcher rail and drawer (0).
    The front two thirds of the top stay clear: levels put things there."""
    st = k.v % 4
    col = k.accent('#4d7a6a', '#2f5d8a', '#e0a526', '#5c3a34')
    k.overflow[2] = 0.2
    [_joiners_bench, _steel_bench, _packing_bench, _welding_table][st](k, k.w, k.h, k.d, col)


def _joiners_bench(k: Kit, w, h, d, col) -> None:
    t = min(0.075, h * 0.1)
    k.overflow[4] = 0.05  # vice handle
    with k.frame(at=(0, k.y0, 0)):
        # laminated top: staves of beech, a tool well at the back
        well = 0.17 if d > 0.6 else 0.0
        jw = 0.032              # the jaw of the face vice closes against the front stave
        td = d - well - jw - 0.001
        n = max(5, round(td / 0.052))
        sw = td / n
        z0 = -d / 2 + well
        for i in range(n):
            g = box(w - 0.10, t, sw - 0.0003, 0.0009, 1) if i not in (0, n - 1) else box(w - 0.10, t, sw - 0.0003, 0.003, 2)
            k.add('oak', g, at=(0, h - t / 2, z0 + sw * (i + 0.5)), color=lin('#f5f1ec').shade(k.r(0.80, 1.04)), grain='x', uvo=(k.r(0, 4), 0.07 * i))
        for s in (-1, 1):  # breadboard ends
            k.add('oak', box(0.05, t + 0.002, d - jw - 0.001, 0.003, 2), at=(s * (w / 2 - 0.025), h - t / 2, -(jw + 0.001) / 2), color='#e3ded6', grain='z')
            for q in (-0.3, 0.3):
                with k.frame(at=(s * w / 2, h - t / 2, q * d), rot=(0, 90 * s, 0)):
                    hw.screw(k, 0.007, 'hex')
        if well:
            k.add('birch', box(w - 0.10, 0.012, well), at=(0, h - t + 0.006, -d / 2 + well / 2), color='#cbc5bb', grain='x')
            k.add('oak', box(w - 0.10, t, 0.022, 0.002, 1), at=(0, h - t / 2, -d / 2 + 0.011), color='#ded9d0', grain='x')
        # bench dogs
        nd = int((w - 0.5) / 0.14)
        for i in range(nd):
            x = -w / 2 + 0.42 + i * 0.14
            up = i in (1, nd - 2)
            if up:
                k.add('brass', box(0.018, 0.022, 0.024, 0.002, 1), at=(x, h + 0.009, d / 2 - 0.105), color=grey(0.8))
            else:
                k.add('plastic', plane(0.020, 0.026, axis='y'), at=(x, h + 0.0003, d / 2 - 0.105), color='#1a110a', cull=False, crevice=0, uv='box')
        # legs, stretchers with wedged tenons
        lw = 0.085
        ly = h - t
        for sx in (-1, 1):
            x = sx * (w / 2 - 0.17)
            for sz in (-1, 1):
                k.add('oak', box(lw, ly, lw * 0.8, 0.003, 2), at=(x, ly / 2, sz * (d / 2 - 0.085)), color=grey(k.r(0.86, 0.98)), grain='y')
            for y, hh in ((0.10, 0.08), (ly - 0.05, 0.09)):
                k.add('oak', box(lw * 0.62, hh, d - 0.24, 0.002, 1), at=(x, y, 0), color=grey(0.88), grain='z')
            for y in (0.10,):
                for zz in (-1, 1):
                    k.add('oak', box(lw * 0.46, 0.055, 0.003, 0.001, 1), at=(x, y, zz * (d / 2 - 0.085 + lw * 0.4 + 0.0012)), color='#b39a80', grain='x')
                    for q in (-1, 1):
                        k.add('walnut', box(0.0035, 0.053, 0.0034), at=(x + q * lw * 0.10, y, zz * (d / 2 - 0.085 + lw * 0.4 + 0.0014)), color=grey(1.6), grain='y')
        for sz in (-1, 1):
            z = sz * (d / 2 - 0.085)
            k.add('paint', box(w - 0.34 - lw, 0.11, 0.032, 0.0025, 2), at=(0, 0.23, z), color=col, grain='x')
        # slatted shelf on the stretchers
        ns = 5
        for i in range(ns):
            zz = -(d - 0.30) / 2 + (d - 0.30) * (i + 0.5) / ns
            k.add('birch', box(w - 0.34 + lw * 0.4, 0.018, (d - 0.30) / ns - 0.008, 0.0015, 1), at=(0, 0.294, zz), color=lin('#e9e4dc').shade(k.r(0.85, 1.05)), grain='x')
        # offcuts too good to throw away, and the box they were meant to become
        x = -w / 2 + 0.36
        for i in range(6):
            L = min(w - 0.75, 1.0) * k.r(0.45, 0.8)
            k.add(('oak', 'walnut', 'birch')[i % 3], box(L, 0.022, 0.07 + 0.02 * (i % 2), 0.0012, 1), at=(x + L / 2 + k.r(0, 0.08), 0.315 + 0.0225 * (i // 2), -0.10 + 0.115 * (i % 2)), rot=(0, k.r(-3, 3), 0), grain='x')
        bx = w / 2 - 0.45
        for s in (-1, 1):
            k.add('birch', box(0.34, 0.12, 0.012, 0.001, 1), at=(bx, 0.303 + 0.06, 0.02 + s * 0.09), grain='x', faces={'py': 'ply'})
            k.add('birch', prism(round_poly([(-0.096, 0), (0.096, 0), (0.096, 0.12), (0.022, 0.21), (-0.022, 0.21), (-0.096, 0.12)], [0, 0, 0.01, 0.012, 0.012, 0.01], 3), 0.012, 0.001, 1).rot(y=90), at=(bx + s * 0.17, 0.303, 0.02), grain='y', uv='box')
        k.add('birch', cyl(0.012, 0.36, seg=12, axis='x'), at=(bx, 0.303 + 0.185, 0.02), color='#e6e0d5')
        k.add('birch', box(0.33, 0.008, 0.17), at=(bx, 0.309, 0.02))
        for i in range(4):
            with k.frame(at=(bx - 0.12 + i * 0.075, 0.33, 0.02 + k.r(-0.05, 0.05)), rot=(k.r(-14, 14), 0, 180 + k.r(-16, 16))):
                with k.frame(at=(0, 0.0, 0), rot=(0, 0, 180)):
                    k.add('oak', cyl(0.013, 0.15, 0.011, 9, bevel=0.003, bseg=1), at=(0, 0.10, 0), color=('#a39282', '#b8322a', '#cfc7bb', '#2b66a8')[i])
        # shallow drawer under the top
        dw = min(0.5, w * 0.3)
        k.add('paint', box(dw, 0.09, 0.02, 0.002, 2), at=(w * 0.08, ly - 0.05, d / 2 - 0.085), color=col, grain='x')
        k.add('birch', box(dw - 0.03, 0.075, d - 0.24), at=(w * 0.08, ly - 0.05, -0.01), grain='z')
        with k.frame(at=(w * 0.08, ly - 0.05, d / 2 - 0.075)):
            k.add('brass', prism(round_poly([(-0.04, 0.012), (0.04, 0.012), (0.034, -0.014), (-0.034, -0.014)], [0.002, 0.002, 0.012, 0.012], 4), 0.016, 0.005, 2).drop('nz'), at=(0, 0, 0.008), color=grey(0.85), uv='box')
        # face vice on the left: chunky jaw, screw, turned handle
        vw = min(0.3, w * 0.22)
        vx = -w / 2 + 0.17 + 0.03
        k.add('oak', box(vw, 0.16, jw, 0.005, 2), at=(vx, h - 0.081, d / 2 - jw / 2), color='#cfc7bb', grain='x')
        for s in (-1, 1):
            k.add('metal', cyl(0.009, 0.10, seg=10, axis='z'), at=(vx + s * vw * 0.3, h - 0.115, d / 2 - 0.05), color='#a9afb5')
            k.add('metal', disc(0.0085, 10, axis='z'), at=(vx + s * vw * 0.3, h - 0.115, d / 2 + 0.0006), color='#7d838a', cull=False)
        k.add('metal', cyl(0.019, 0.022, seg=16, axis='z', bevel=0.003), at=(vx, h - 0.095, d / 2 + 0.012), color='#83898f')
        with k.frame(at=(vx, h - 0.095, d / 2 + 0.014), rot=(0, 0, 66)):
            k.add('oak', lathe([(0, -0.13), (0.009, -0.13), (0.0115, -0.122), (0.008, -0.112), (0.0085, 0), (0.008, 0.112), (0.0115, 0.122), (0.009, 0.13), (0, 0.13)], 12, sharp=45).rot(z=90), at=(0.03, 0, 0.004), color='#9c8e80')
        # in the tool well: mallet, plane, chisels, pencil and yesterday's shavings
        if well:
            zz, yy = -d / 2 + 0.095, h - t + 0.012
            _hand_plane(k, (-w * 0.18, h, -d / 2 + well + 0.055), 5)
            for i in range(4):
                with k.frame(at=(w * 0.10 + i * 0.036, yy + 0.014, zz + 0.045 - 0.0), rot=(-90, k.r(-3, 3), 0)):
                    screwdriver(k, 0.15, ('#e2c49c', '#b8322a')[i % 2])
            with k.frame(at=(w * 0.36, yy + 0.034, -d / 2 + 0.095), rot=(0, -5, 0)):
                k.add('oak', box(0.12, 0.068, 0.07, 0.006, 2), color='#baafa1', grain='y')
                k.add('oak', cyl(0.0125, 0.21, seg=10, axis='x', bevel=0.004), at=(-0.16, 0, 0), color='#d8d1c5')
        for i in range(9):  # curled shavings
            r = k.r(0.007, 0.014)
            tt = np.linspace(0, k.r(5, 9), 20)
            x, z = -w * 0.18 + k.r(-0.2, 0.24), k.r(-d / 2 + well + 0.03, 0.02)
            c = np.array([[(x + r * (1 - 0.05 * a) * math.cos(a), h + r + r * (1 - 0.05 * a) * math.sin(a), z + 0.0035 * a * 0.4 + ww) for a in tt] for ww in (0.0, 0.016)])
            k.add('birch', sheet(c, sharp=80), color='#f1ede4', cull=False, uv='box', crevice=0.3, )
        with k.frame(at=(-w * 0.02, h + 0.004, -0.04), rot=(0, 24, 0)):
            k.add('paint', cyl(0.0038, 0.16, seg=6, axis='x'), color=C.mustard)
            k.add('oak', cyl(0.0038, 0.016, 0.0005, 6, axis='x'), at=(0.088, 0, 0), color='#e4ded5')


def _hand_plane(k: Kit, at, yaw) -> None:
    x, y, z = at
    with k.frame(at=(x, y, z), rot=(0, yaw, 0)):
        k.add('metal', prism(round_poly([(-0.12, -0.026), (0.12, -0.026), (0.12, 0.026), (-0.12, 0.026)], [0.004, 0.012, 0.012, 0.004], 3), 0.006, 0.001, 1).rot(x=-90), at=(0, 0.003, 0), color='#8d9399', uv='box')
        for s in (-1, 1):
            o = round_poly([(-0.10, 0), (0.09, 0), (0.05, 0.016), (0.02, 0.036), (-0.03, 0.036), (-0.06, 0.014)], [0, 0, 0.02, 0.012, 0.012, 0.02], 3)
            k.add('metal', prism(o, 0.003, 0.0006, 1), at=(0, 0.005, s * 0.0245), color='#8d9399', uv='box')
        k.add('metal', bar((0.012, 0.01, 0), (-0.045, 0.072, 0), 0.042, 0.004, 0.001, up=(1, 1, 0)), color='#cfd4d8')
        k.add('brass', cyl(0.010, 0.006, seg=12, bevel=0.001, bseg=1).rot(z=42), at=(-0.022, 0.052, 0))
        k.add('walnut', lathe([(0.010, 0), (0.0075, 0.012), (0.009, 0.022), (0.015, 0.034), (0.013, 0.046), (0, 0.049)], 14, sharp=60), at=(0.078, 0.006, 0), color=grey(1.5))
        k.add('walnut', prism(round_poly([(-0.014, 0), (0.022, 0), (0.008, 0.03), (0.012, 0.062), (-0.012, 0.078), (-0.026, 0.066), (-0.012, 0.04)], [0.003, 0.003, 0.02, 0.01, 0.01, 0.008, 0.02], 3), 0.022, 0.006, 2), at=(-0.082, 0.006, 0), color=grey(1.5), uv='box')


def _power_rail(k: Kit, L) -> None:
    """Socket strip facing +Z, on y = 0 centre line."""
    k.add('metal', box(L, 0.048, 0.036, 0.003, 1), color='#c3c8cc', grain='x')
    n = int((L - 0.12) / 0.062)
    for i in range(n):
        x = -L / 2 + 0.045 + i * 0.062
        with k.frame(at=(x, 0, 0.018)):
            k.add('plastic', prism(rrect(0.044, 0.040, 0.005, 2), 0.003, 0.001, 1).drop('nz'), at=(0, 0, 0.0015), color='#26292e', uv='box')
            for sx in (-1, 1):
                k.add('plastic', disc(0.0026, 8, axis='z'), at=(sx * 0.0095, 0, 0.0033), color='#020202', cull=False, crevice=0, uv='box')
    k.add('glow', plane(0.012, 0.018), at=(L / 2 - 0.035, 0, 0.0184), color=(2.4, 0.35, 0.12), cull=False)


def _steel_bench(k: Kit, w, h, d, col) -> None:
    t = 0.042
    k.overflow[4] = 0.16  # the vise overhangs the front edge as vises do
    s = 0.05
    with k.frame(at=(0, k.y0, 0)):
        ly = h - t
        _bench_legs(k, w - 0.02, d - 0.05, ly, s, col, zoff=-0.01)
        fr = col.shade(0.95)
        for sx in (-1, 1):
            x = sx * (w / 2 - 0.01 - s / 2)
            for y in (0.14, ly - 0.03):
                k.add('paint', box(0.04, 0.04 if y < 0.3 else 0.06, d - 0.05 - 2 * s, 0.003, 1), at=(x, y, -0.01), color=fr, grain='z')
        for y, z in ((ly - 0.03, -d / 2 + 0.035), (ly - 0.03, d / 2 - 0.055), (0.14, -d / 2 + 0.035)):
            k.add('paint', box(w - 0.02 - 2 * s, 0.06 if y > 0.3 else 0.04, 0.03, 0.003, 1), at=(0, y, z), color=fr, grain='x')
        # top: thick beech ply with a galvanised front nosing, dents and rings
        k.add('birch', slab(w, t, d, corner=0.004, ease=0.0025), at=(0, h - t / 2, 0), grain='x', color='#e9e5dd', faces={f: 'ply' for f in ('px', 'nx', 'nz', 'pz')})
        k.add('steel', prism([(0, 0.0012), (-0.03, 0.0012), (-0.03, 0.0004), (-0.0004, 0.0004), (-0.0004, -t + 0.006), (0.0014, -t + 0.006), (0.0014, 0.0)], w - 0.001, 0).rot(y=-90), at=(0, h, d / 2), color='#c9ced2', uv='box', grain='z')
        for x, z, r in ((w * 0.04, 0.10, 0.041), (w * 0.12, 0.14, 0.041), (-w * 0.12, 0.02, 0.030)):
            a0 = k.r(0, 360)
            ring = [(r * m * math.cos(q * DEG), r * m * math.sin(q * DEG)) for m in (1.0, 0.93) for q in np.linspace(a0, a0 + 250, 13)]
            v = [(x + p, h + 0.0003, z + q) for p, q in ring]
            k.add('plastic', Geo(v, [(i + 1, i, 13 + i, 14 + i) for i in range(12)]).flip(), color='#8a6a45', uv='box', cull=False, crevice=0)
        # upstand with a socket rail
        uh = 0.09
        k.add('paint', box(w - 0.03, uh, 0.014, 0.003, 2), at=(0, h + uh / 2, -d / 2 + 0.008), color=col, grain='x')
        with k.frame(at=(w * 0.16, h + uh * 0.52, -d / 2 + 0.034)):
            _power_rail(k, min(0.7, w * 0.42))
        # lower shelf
        k.add('paint', box(w - 0.04, 0.018, d - 0.10, 0.002, 1), at=(0, 0.168, -0.01), color='#7d848b')
        # drawer pedestal, right
        dw = min(0.46, w * 0.3)
        dh = min(0.40, (ly - 0.2) * 0.62)
        dx = w / 2 - 0.01 - s - dw / 2 - 0.012
        top = ly - 0.063
        k.add('paint', box(dw, dh, d - 0.14, 0.003, 1), at=(dx, top - dh / 2, -0.01), color='#373d44')
        zf = -0.01 + (d - 0.14) / 2
        hs = (0.24, 0.33, 0.43)
        y = top - 0.004
        for i, f in enumerate(hs):
            fh = (dh - 0.008) * f
            with k.frame(at=(dx, y - fh / 2, zf + 0.009 + (0.012 if i == 1 else 0.0))):
                k.add('paint', box(dw - 0.008, fh - 0.004, 0.018, 0.002, 2), color='#c9cdd0' if i else col, grain='x')
                with k.frame(at=(0, fh / 2 - 0.002, 0.009)):
                    hw.edge_pull(k, dw - 0.03, h=0.018, out=0.012, color='#b9bec3')
                k.add('paper', plane(0.085, 0.022), at=(-dw * 0.24, -fh * 0.08, 0.0094), color='#ece6d6', cull=False, uv='box', crevice=0)
                text(k, ('SMALL', 'SMALLER', 'MISC. (ALL)')[i], 0.0105, at=(-dw * 0.24, -fh * 0.08, 0.0096), color='#22262b', fit=0.075)
            y -= fh
        # things on the shelf
        sx0 = -w / 2 + 0.12
        room = dx - dw / 2 - sx0 - 0.03
        x = sx0
        cs = (C.teal, '#c98f2e', C.slate)
        i = 0
        while x + 0.3 < sx0 + room + dw:
            clear = ly - 0.09 - 0.18 if x + 0.3 < dx - dw / 2 else top - dh - 0.19
            if i == 2 and clear > 0.2:
                goods_carton(k, 0.28, 0.17, 0.30, (x + 0.15, 0.177, 0.0), k.r(-6, 6), 1, tone=1.2, faces=(0, 180))
            elif clear > 0.12:
                tote(k, 0.29, min(0.19, clear - 0.02), min(0.42, d - 0.16), (x + 0.15, 0.177, 0.02), k.r(-3, 3), cs[i % 3], lid=i % 2 == 0)
            x += 0.33 + k.r(0, 0.05)
            i += 1
        with k.frame(at=(-w / 2 + 0.17, h, d / 2 - 0.075)):
            vise(k, 0.95, col=col.shade(0.92))
        with k.frame(at=(-w * 0.08, h, -d / 2 + 0.15), rot=(0, k.r(-7, 7), 0)):
            toolbox(k, 0.40, 0.165, 0.18, '#b8322a')
        # flex from the rail down the leg
        k.add('rubber', tube([(w / 2 - 0.10, h + 0.05, -d / 2 + 0.03), (w / 2 - 0.04, h + 0.045, -d / 2 + 0.024), (w / 2 - 0.012, h + 0.0, -d / 2 + 0.012), (w / 2 - 0.018, h * 0.5, -d / 2 + 0.006), (w / 2 - 0.05, 0.03, -d / 2 + 0.02), (w / 2 - 0.2, 0.006, -d / 2 + 0.03)], 0.004, 7, 5), color='#15171a')


def _packing_bench(k: Kit, w, h, d, col) -> None:
    t = 0.032
    with k.frame(at=(0, k.y0, 0)):
        ly = h - t
        # T-feet with height adjustment: outer sleeve, inner post with a row of holes
        for sx in (-1, 1):
            x = sx * (w / 2 - 0.11)
            k.add('paint', box(0.06, 0.045, d - 0.02, 0.006, 2), at=(x, 0.034, 0), color=col, grain='z')
            for sz in (-1, 1):
                with k.frame(at=(x, 0, sz * (d / 2 - 0.05))):
                    hw.glide(k, 0.020, 0.013)
            zz = -d * 0.12
            k.add('paint', box(0.06, (ly) * 0.55, 0.08, 0.004, 2), at=(x, 0.055 + ly * 0.275, zz), color=col, grain='y')
            k.add('metal', box(0.05, ly - 0.09, 0.07, 0.003, 1), at=(x, 0.055 + (ly - 0.09) / 2 + 0.03, zz), color='#c1c6ca', grain='y')
            for i in range(5):
                k.add('plastic', disc(0.006, 10, axis='z'), at=(x, ly * 0.62 + 0.055 + i * 0.035, zz + 0.0356), color='#0a0b0c', cull=False, crevice=0, uv='box')
            with k.frame(at=(x + sx * 0.03, ly * 0.55, zz), rot=(0, 90 * sx, 0)):
                k.add('plastic', cyl(0.017, 0.022, seg=8, axis='z', bevel=0.004, bseg=1), at=(0, 0, 0.012), color='#1b1d20')
            k.add('paint', box(0.05, 0.05, d - 0.10, 0.004, 1), at=(x, ly - 0.026, 0), color=col, grain='z')
            k.add('paint', prism([(0, 0), (0.16, 0), (0, -0.16)], 0.004, 0.0008, 1).rot(y=-90), at=(x, ly - 0.05, zz + 0.04), color=col, uv='box')
        k.add('paint', box(w - 0.28, 0.07, 0.03, 0.003, 1), at=(0, ly * 0.45, -d * 0.12), color=col, grain='x')
        # worktop: grey laminate on ply, front edge worn back to the wood, printed rule along it
        k.add('plastic', slab(w, t, d, corner=0.02, ease=0.003), at=(0, h - t / 2, 0), color='#a9adaa', faces={f: 'ply' for f in ('px', 'nx', 'nz', 'pz')}, uv='box')
        zf = d / 2 - 0.03
        k.add('paint', plane(w - 0.10, 0.034, axis='y'), at=(0, h + 0.0004, zf - 0.004), color='#e9c33c', uv='box', cull=False, crevice=0)
        for i in range(int((w - 0.10) / 0.05) + 1):
            ln = 0.022 if i % 4 == 0 else 0.012
            x = -(w - 0.10) / 2 + i * 0.05
            k.add('plastic', plane(0.0022, ln, axis='y'), at=(x, h + 0.0009, zf + 0.012 - ln / 2), color='#1b1d20', cull=False, crevice=0, uv='box')
            if i % 4 == 0 and i:
                with k.frame(at=(x - 0.004, h + 0.0009, zf - 0.008), rot=(-90, 0, 0)):
                    text(k, ('S', 'M', 'L', 'XL', 'XXL', 'NO', 'NO', 'NO', 'NO')[min(8, i // 4 - 1)], 0.011, align='right', color='#1b1d20', lift=0)
        # paper roll on an axle across the back, sheet running to a serrated cutter
        rr = 0.062
        rz, ry = -d / 2 + rr + 0.012, h + 0.012 + rr
        rl = min(0.62, w * 0.4)
        rx = -w / 2 + 0.09 + rl / 2
        for sx in (-1, 1):
            k.add('metal', prism(round_poly([(-0.035, 0), (0.035, 0), (0.016, 0.012 + rr + 0.014), (-0.016, 0.012 + rr + 0.014)], [0.003, 0.003, 0.014, 0.014], 3), 0.004, 0.0008, 1).rot(y=90), at=(rx + sx * (rl / 2 + 0.014), h, rz), color='#9ba1a7', uv='box')
        k.add('metal', cyl(0.008, rl + 0.07, seg=10, axis='x'), at=(rx, ry, rz), color='#b9bec3')
        roll = lathe([(rr * 0.3, -rl / 2), (rr, -rl / 2), (rr, rl / 2), (rr * 0.3, rl / 2)], 26, sharp=40).rot(z=-90)
        k.add('cardboard', roll, at=(rx, ry, rz), color=grey(1.45), uv='box', grain='y')
        for sx in (-1, 1):
            k.add('cardboard', lathe([(rr * 0.3, 0), (rr * 0.36, 0.001), (rr * 0.36, 0.0)], 16).rot(z=-90 * sx), at=(rx + sx * rl / 2, ry, rz), color=grey(0.9), cull=False)
        z1 = rz + rr + 0.11
        P = [(ry + 0.0, rz + rr), (h + 0.03, rz + rr + 0.004), (h + 0.006, rz + rr + 0.022), (h + 0.0024, rz + rr + 0.06), (h + 0.0024, z1), (h + 0.012, z1 + 0.028)]
        c = catmull([(0, a, b) for a, b in P], 3)
        k.add('cardboard', sheet(np.array([[(rx + x, p[1], p[2]) for x in np.linspace(-rl / 2 + 0.004, rl / 2 - 0.004, 2)] for p in c[::-1]]), sharp=80), color=grey(1.45), cull=False, uv='box', grain='z')
        k.add('metal', box(rl + 0.04, 0.010, 0.022, 0.002, 1), at=(rx, h + 0.009, z1), color='#c4c9cd', grain='x')
        teeth = [(-(rl + 0.04) / 2 + i * 0.008, 0.0 if i % 2 else 0.005) for i in range(int((rl + 0.04) / 0.008) + 1)]
        v = [(x, 0, z) for x, z in teeth] + [(x, 0, -0.008) for x, _ in teeth]
        m = len(teeth)
        k.add('metal', Geo(v, [(i, i + 1, m + i + 1, m + i) for i in range(m - 1)]), at=(rx, h + 0.0145, z1 + 0.012), color='#dfe3e6', cull=False, uv='box')
        # tape gun, marker, stack of labels
        with k.frame(at=(w * 0.20, h, -d * 0.16), rot=(0, 34, 0)):
            k.add('paint', prism(round_poly([(-0.02, 0.004), (0.03, 0.02), (0.09, 0.055), (0.08, 0.075), (0.02, 0.05), (-0.03, 0.03)], 0.008, 2), 0.004, 0.0008, 1), at=(0, 0.0, 0.029), color='#b8322a', uv='box')
            k.add('gloss', lathe([(0.034, -0.025), (0.052, -0.025), (0.052, 0.025), (0.034, 0.025)], 22, sharp=40).rot(x=90), at=(0.02, 0.052, 0), color='#c9a26a')
            k.add('plastic', cyl(0.033, 0.05, seg=18, axis='z', bevel=0.003, bseg=1), at=(0.02, 0.052, 0), color='#b8322a')
            k.add('plastic', bar((-0.02, 0.045, 0), (-0.09, 0.022, 0), 0.03, 0.028, 0.010), color='#1f2226')
            k.add('metal', box(0.022, 0.002, 0.056), at=(0.082, 0.062, 0), rot=(0, 0, 28), color='#cfd4d8')
        with k.frame(at=(w * 0.38, h, -d * 0.24), rot=(0, -9, 0)):
            for i in range(3):
                k.add('paper', box(0.105, 0.010, 0.066), at=(k.r(-0.003, 0.003), 0.005 + i * 0.0102, k.r(-0.003, 0.003)), rot=(0, k.r(-5, 5), 0), color='#e9e4d8')
            with k.frame(at=(0, 0.0309, 0), rot=(-90, 0, 0)):
                k.decal('label', 0.10, 0.0625)
            k.add('plastic', cyl(0.0065, 0.13, seg=10, axis='x', bevel=0.002, bseg=1), at=(0.01, 0.0065, 0.06), rot=(0, 18, 0), color='#b8322a')
        # second roll slung under the top: pink antistatic foam, its free end taped back
        fr, fl_ = min(0.105, ly * 0.14), w - 0.62
        if ly > 0.6 and fl_ > 0.4:
            fy, fz = ly - 0.055 - fr, -d * 0.12 + 0.045 + fr + 0.02
            fz = min(fz, d / 2 - fr - 0.10)
            for sx in (-1, 1):
                k.add('metal', prism(round_poly([(-0.022, 0.0), (0.022, 0.0), (0.014, -fr - 0.075), (-0.014, -fr - 0.075)], [0.002, 0.002, 0.012, 0.012], 3), 0.004, 0.0008, 1).rot(y=90), at=(sx * (fl_ / 2 + 0.035), ly - 0.001, fz), color='#9ba1a7', uv='box')
            k.add('metal', cyl(0.010, fl_ + 0.09, seg=10, axis='x'), at=(0, fy, fz), color='#b9bec3')
            pink = lin('#d99aa6')
            k.add('plastic', cyl(fr, fl_, seg=26, axis='x', caps='none'), at=(0, fy, fz), color=pink)
            for sx in (-1, 1):
                k.add('plastic', disc(fr, 26, axis='x').rot(y=0 if sx > 0 else 180), at=(sx * fl_ / 2, fy, fz), color=pink.shade(0.92), uv='box')
                k.add('cardboard', cyl(0.030, 0.004, seg=16, axis='x'), at=(sx * (fl_ / 2 + 0.001), fy, fz), color=grey(1.1))
                a = np.linspace(0.6, TAU * 3.2, 54)
                rr_ = lambda q: 0.034 + (fr - 0.036) * q / a[-1]
                sp = np.array([[(0, (rr_(q) + o) * math.sin(q), (rr_(q) + o) * math.cos(q)) for q in a] for o in (0.0, 0.0022)])
                g = sheet(sp)
                g = g if g.face_normals()[0][:, 0].sum() * sx > 0 else g.flip()
                k.add('plastic', g, at=(sx * (fl_ / 2 + 0.0008), fy, fz), color=pink.shade(0.5), cull=False, crevice=0, uv='box')
            k.add('plastic', box(fl_ - 0.002, 0.12, 0.004, 0.001, 1), at=(0, fy - 0.045, fz + fr * 0.995), color=pink.shade(1.04))
            k.add('gloss', plane(0.16, 0.05), at=(-fl_ * 0.12, fy - 0.10, fz + fr * 0.995 + 0.003), rot=(0, 0, 8), color='#b98a4e', cull=False, uv='box')
        # flat cartons standing on edge underneath
        y = 0.12
        k.add('paint', box(w - 0.28, 0.018, d * 0.62, 0.003, 1), at=(0, y, 0.0), color=col.shade(0.92))
        x = -w / 2 + 0.20
        fh = min(0.46, ly * 0.45 - y - 0.06)
        while x < w / 2 - 0.22:
            if k.r() < 0.12:
                x += 0.05
                continue
            tk = k.r(0.006, 0.009)
            hh, dd = fh * k.r(0.75, 1.0), d * k.r(0.42, 0.6)
            k.add('cardboard', box(tk, hh, dd, 0), at=(x, y + 0.009 + hh / 2, k.r(-0.02, 0.02)), rot=(0, 0, k.r(-1.5, 0.5)), color=grey(k.r(0.95, 1.35)), grain='z', faces={f: 'corrugated' for f in ('pz', 'nz', 'py')})
            x += tk + k.r(0.001, 0.004)


def _welding_table(k: Kit, w, h, d, col) -> None:
    t = 0.016
    k.overflow[4] = 0.16
    with k.frame(at=(0, k.y0, 0)):
        ly = h - t
        s = 0.07
        _bench_legs(k, w - 0.06, d - 0.06, ly, s, col)
        plate_ = box(w, t, d, 0.0016, 2)
        k.add('metal', plate_, at=(0, h - t / 2, 0), color='#6b6f73', grain='x')
        # 16 mm fixture holes on a 100 mm grid, chamfered; a scorched patch and a bead or two
        nx, nz = int((w - 0.06) / 0.1), int((d - 0.06) / 0.1)
        for i in range(nx + 1):
            for j in range(nz + 1):
                x, z = (i - nx / 2) * 0.1, (j - nz / 2) * 0.1
                k.add('metal', lathe([(0.0098, 0.0003), (0.0082, 0.0002)], 10, sharp=80).flip(), at=(x, h, z), color='#a9adb1', cull=False, crevice=0)
                k.add('plastic', disc(0.0082, 10), at=(x, h + 0.0003, z), color='#050505', cull=False, crevice=0, uv='box')
        for sx in (-1, 1):
            for sz in (-1, 1):
                x, z = sx * (w / 2 - 0.03 - s / 2), sz * (d / 2 - 0.03 - s / 2)
                k.add('paint', prism([(0, 0), (0.12, 0), (0, -0.12)], 0.006, 0.0008, 1).scale(-sx, 1, 1), at=(x - sx * s / 2, ly - 0.05, z), color=col, uv='box')
                with k.frame(at=(x - sx * s / 2, ly - 0.05, z + sz * 0.003)):
                    hw.weld(k, (0, -0.005, 0), (0, -0.115, 0), 0.003, color=col.shade(0.8))
        for z in (-1, 1):
            k.add('paint', box(w - 0.06 - 2 * s, 0.05, 0.05, 0.004, 1), at=(0, ly - 0.025, z * (d / 2 - 0.03 - s / 2)), color=col, grain='x')
            k.add('paint', box(w - 0.06 - 2 * s, 0.05, 0.04, 0.004, 1), at=(0, 0.17, z * (d / 2 - 0.03 - s / 2)), color=col, grain='x')
        for x in (-1, 1):
            k.add('paint', box(0.05, 0.05, d - 0.06 - 2 * s, 0.004, 1), at=(x * (w / 2 - 0.03 - s / 2), ly - 0.025, 0), color=col, grain='z')
            k.add('paint', box(0.04, 0.05, d - 0.06 - 2 * s, 0.004, 1), at=(x * (w / 2 - 0.03 - s / 2), 0.17, 0), color=col, grain='z')
        # chequer-plate shelf: raised lozenges in one mesh
        k.add('metal', box(w - 0.09, 0.005, d - 0.09, 0.001, 1), at=(0, 0.1975, 0), color='#8f9499', grain='x')
        v, f = [], []
        px = 0.032
        for i in range(int((w - 0.12) / px)):
            for j in range(int((d - 0.12) / px)):
                x, z = -(w - 0.12) / 2 + (i + 0.5) * px, -(d - 0.12) / 2 + (j + 0.5) * px
                if z < d / 2 - 0.34 and abs(x) < w / 2 - 0.3 and j % 3:
                    continue  # under the stock nobody sees it
                a = 45 * DEG * (1 if (i + j) % 2 else -1)
                ux, uz = math.cos(a) * 0.012, math.sin(a) * 0.012
                n0 = len(v)
                v += [(x - ux, 0.2003, z - uz), (x + uz * 0.24, 0.2018, z - ux * 0.24), (x + ux, 0.2003, z + uz), (x - uz * 0.24, 0.2018, z + ux * 0.24)]
                f.append((n0 + 3, n0 + 2, n0 + 1, n0))
        g = Geo(v, f)
        fn, _ = g.face_normals()
        k.add('metal', g if fn[:, 1].mean() > 0 else g.flip(), color='#c3c7cb', cull=False, uv='box', crevice=0)
        # stock on the shelf: angle, tube, rod, an off-cut box
        L = min(w - 0.28, 1.2)
        for i in range(5):
            y, z = 0.2 + 0.021 + (0.040 if i > 2 else 0), -d / 2 + 0.16 + (i % 3) * 0.045 + (0.022 if i > 2 else 0)
            k.add('steel' if i % 2 else 'metal', box(L * k.r(0.8, 1.0), 0.038, 0.038, 0.003, 1), at=(k.r(-0.05, 0.05), y, z), color=('#b9bec3', '#8a5a43', '#c9ced2')[i % 3], grain='x')
        with k.frame(at=(w * 0.22, 0.2, 0.06), rot=(0, k.r(-8, 8), 0)):
            tote(k, 0.32, 0.17, 0.24, (0, 0, 0), 0, '#3a4047', lid=False)
            for i in range(9):
                k.add('metal', cyl(0.006, k.r(0.1, 0.24), seg=6, axis='x'), at=(k.r(-0.05, 0.05), 0.12 + 0.02 * (i % 2), k.r(-0.07, 0.07)), rot=(0, k.r(0, 180), k.r(-20, 20)), color=k.choice(('#b9bec3', '#8a5a43', '#d9b777')))
        with k.frame(at=(-w / 2 + 0.19, h, d / 2 - 0.075)):
            vise(k, 1.05, col=col)
        with k.frame(at=(min(w * 0.30, w / 2 - 0.42), h, -d / 2 + 0.17), rot=(-90, 78, 0)):
            f_clamp(k, 0.36, SAFETY)
        with k.frame(at=(w * 0.02, h, -d / 2 + 0.12), rot=(0, 20, 0)):  # magnetic square, chalk
            k.add('paint', prism([(0, 0), (0.12, 0), (0, 0.12)], 0.018, 0.0015, 1), at=(-0.05, 0, 0), color='#b8322a', uv='box')
            k.add('plastic', disc(0.012, 12, axis='z'), at=(-0.012, 0.036, 0.0094), color='#0a0a0b', cull=False, crevice=0, uv='box')
        with k.frame(at=(0, h - t / 2 - 0.0, d / 2)):
            text(k, 'FLAT TO WITHIN AN OPINION', 0.009, at=(w * 0.2, 0, 0.0002), color='#e4e2da', fit=w * 0.4)
        with k.frame(at=(0, ly - 0.026, d / 2 - 0.03 - s / 2 + 0.025)):
            text(k, 'HOT WORK. WARM WORK AFTER 5 PM.', 0.018, at=(0, 0, 0.0002), color='#e9e2cf', stencil=True, fit=w * 0.55)


# ───────────────────────────── pallet ─────────────────────────────

def _board(k: Kit, w, t, d, at, color, grain='x', warp=0.0012, uvo=None, end: Col | None = None, slot='oak', knots=1.1) -> None:
    """Rough-sawn softwood board with a hint of cup and twist and a knot or two (`knots` = how many per metre)."""
    g = box(w, t, d, 0.0018, 1)
    a, b = k.r(-warp, warp), k.r(-warp, warp)
    L = w if grain == 'x' else d

    def bend(p):
        u = (p[:, 0] if grain == 'x' else p[:, 2]) / L * 2
        v = (p[:, 2] / d if grain == 'x' else p[:, 0] / w) * 2
        p[:, 1] += a * u * v + b * v * v * 0.5
        return p
    k.add(slot, g.deform(bend), at=at, color=color, grain=grain, uvo=uvo)
    c = lin(color)
    B = d if grain == 'x' else w
    for _ in range(int(knots * L + k.r())):
        r = k.r(0.0055, 0.0115) * min(1.0, B / 0.09)
        u, v = k.r(-0.44, 0.44) * L, k.r(-0.34, 0.34) * B
        st = k.r(1.15, 1.7)
        for f, sh, dz in ((1.75, (0.62, 0.55, 0.50), 0.0006), (1.0, (0.24, 0.17, 0.13), 0.0010)):
            y_ = a * (u / L * 2) * (v / B * 2) + b * (v / B * 2) ** 2 * 0.5 + t / 2 + dz
            q = [(u + r * f * st * math.cos(i * TAU / 9), y_, v + r * f * math.sin(i * TAU / 9)) for i in range(9)]
            P = [(p[0], p[1], -p[2]) if grain == 'x' else (p[2], p[1], p[0]) for p in q]
            gg = Geo(P, [list(range(9))])
            k.add(slot, gg if gg.face_normals()[0][0][1] > 0 else gg.flip(), at=at, color=c.mul(*sh), uv='box', cull=False, crevice=0)


def _nails(k: Kit, pts, y, color: Col = '#4b4744') -> None:
    v, f = [], []
    for x, z in pts:
        a0 = k.r(0, 1)
        f.append([len(v) + q for q in range(6)])
        v += [(x + 0.0042 * math.sin(a0 + q * TAU / 6), y, z + 0.0042 * math.cos(a0 + q * TAU / 6)) for q in range(6)]
    k.add('metal', Geo(v, f), color=color, uv='box', cull=False, crevice=0)


def _wood_pallet(k: Kit, w, h, d, tone, spread, blocks, old, mark=True) -> None:
    """One four-way block pallet standing on y = 0, deck boards along Z (depth)."""
    t = min(0.022, h * 0.16)
    bh = h - 3 * t if h > 0.09 else h - 2 * t
    tn = lin(tone)

    def c():
        s = k.r(1 - spread, 1 + spread * 0.6)
        g_ = k.r(-0.05, 0.05)
        return tn.mul(s * (1 + g_), s, s * (1 - g_))
    n = max(5, round(w / 0.17))
    bw = min(0.145, w / n * 0.82)
    xs = [-w / 2 + bw / 2 + i * (w - bw) / (n - 1) for i in range(n)]
    gone = k.ri(1, n - 2) if old else -1
    if gone == n // 2:
        gone += 1
    zs = [-(d / 2 - 0.05), 0.0, d / 2 - 0.05]
    nails = []
    for i, x in enumerate(xs):
        x += k.r(-0.003, 0.003)
        wd = bw * (k.r(0.90, 1.0) if 0 < i < n - 1 else 1.0)
        if i == gone:   # snapped off: a stump at one end, fresh yellow break
            L = d * 0.32
            _board(k, wd, t, L, (x, h - t / 2, d / 2 - L / 2), c(), 'z')
            for q in range(7):      # splinters
                sx, sl, sw = -wd / 2 + wd * (q + 0.5) / 7, k.r(0.018, 0.085), wd / 7 * k.r(0.6, 1.0)
                k.add('oak', prism([(-sw / 2, 0), (sw / 2, 0), (sw * k.r(-0.3, 0.3), sl)], t * k.r(0.35, 0.8), 0).rot(x=-90), at=(x + sx, h - t / 2 + k.r(-0.004, 0.004), d / 2 - L + 0.002), rot=(k.r(-5, 5), k.r(-5, 5), 0), color=PINE.shade(1.06), grain='z', uv='box')
        else:
            fresh = old and i == n - 2
            _board(k, wd, t, d - (k.r(0, 0.008) if i % 2 else 0), (x, h - t / 2 - (0.0005 if i % 3 else 0), k.r(-0.002, 0.002)), PINE.shade(1.02) if fresh else c(), 'z')
        for z in zs:
            if i == gone and z < d * 0.2:
                continue
            nails += [(x - bw * 0.26 + k.r(-0.006, 0.006), z + k.r(-0.018, 0.018)), (x + bw * 0.27 + k.r(-0.006, 0.006), z + k.r(-0.018, 0.018))]
    _nails(k, nails, h + 0.0014)
    three = h > 0.09
    for z in zs:
        if three:
            _board(k, w, t, 0.1, (0, h - 1.5 * t, z), c(), 'x', knots=0)
    y0 = t
    bh = h - (3 if three else 2) * t
    for x in (-(w / 2 - 0.0725), 0.0, w / 2 - 0.0725):
        _board(k, 0.1, t, d, (x, t / 2, 0), c(), 'z', knots=0)
        for z in zs:
            g = box(0.145, bh, 0.1, 0.003, 1)
            col = blocks if blocks is not None else c()
            k.add('paint' if blocks is not None else 'oak', g, at=(x, y0 + bh / 2, z), color=col if blocks is None else col.shade(k.r(0.86, 1.04)), grain='z')
            if blocks is None and abs(z) > 0.01:     # end grain: growth rings on the sawn face
                with k.frame(at=(x, y0 + bh / 2, z + math.copysign(0.0505, z)), rot=(0, 0 if z > 0 else 180, 0)):
                    ox, oy = k.r(-0.05, 0.05), k.choice((-1, 1)) * bh * k.r(0.7, 1.3)
                    for r_ in np.arange(0.018, 0.16, 0.014):
                        a = [(ox + r_ * math.cos(q), oy + r_ * math.sin(q)) for q in np.linspace(0, TAU, 40)]
                        run = [p for p in a if abs(p[0]) < 0.068 and abs(p[1]) < bh / 2 - 0.004]
                        if len(run) > 3 and np.abs(np.diff(np.array(run), axis=0)).max() < 0.05:
                            A = np.array(run)
                            C_ = np.array([ox, oy])
                            nrm = (A - C_) / r_
                            v = [(*p, 0) for p in A] + [(*p, 0) for p in A + nrm * 0.0024]
                            gg = Geo(v, [(i, i + 1, len(A) + i + 1, len(A) + i) for i in range(len(A) - 1)])
                            k.add('oak', gg if gg.face_normals()[0][0][2] > 0 else gg.flip(), color=tn.mul(0.52, 0.44, 0.38), uv='box', cull=False, crevice=0)
    if mark and bh > 0.05:
        s0 = 'oak' if blocks is None else 'paint'
        ink = '#3a2416' if blocks is None else '#f0e6d2'
        with k.frame(at=(-(w / 2 - 0.0725), y0 + bh / 2, d / 2 + 0.0012)):
            text(k, 'SC' if not old else 'NOT YOURS', min(0.040, bh * 0.5), color=ink, stencil=True, fit=0.12, slot=s0, weight=0.2)
        with k.frame(at=(w / 2 - 0.0725, y0 + bh / 2, d / 2 + 0.0012)):
            text(k, 'HT 0.1' if not old else 'V. 0.1', min(0.026, bh * 0.34), color=ink, fit=0.11, slot=s0)
    if blocks is not None:
        for z in (-1, 1):
            for x in (-(w / 2 - 0.0725), 0.0, w / 2 - 0.0725):
                with k.frame(at=(x, y0 + bh / 2, z * d / 2 + z * 0.0002), rot=(0, 0 if z > 0 else 180, 0)):
                    chips(k, 9, 0.14, bh, 0.014, color=PINE.shade(0.8), slot='oak', edge=True)


def _plastic_pallet(k: Kit, w, h, d, col) -> None:
    rim, dk = 0.028, min(0.045, h * 0.36)
    # nine tapering feet, skids under them
    for x in (-(w / 2 - 0.075), 0.0, w / 2 - 0.075):
        k.add('plastic', box(0.115, 0.016, d - 0.006, 0.005, 1), at=(x, 0.008, 0), color=col.shade(0.92), grain='z')
        for z in (-(d / 2 - 0.075), 0.0, d / 2 - 0.075):
            ring = lambda y, f: [(px * f, y, -pz * f) for px, pz in rrect(0.142, 0.142, 0.03, 3)]
            k.add('plastic', loft([ring(0.014, 0.84), ring(h - dk + 0.002, 1.0)], sharp=40), at=(x, 0, z), color=col.shade(0.95), uv='box')
    y = h - dk / 2
    k.add('plastic', prism(rrect(w, d, 0.03, 4), dk, 0.004, 2, holes=[rrect(w - 2 * rim, d - 2 * rim, 0.012, 2)]).rot(x=-90), at=(0, y, 0), color=col, uv='box')
    nx, nz = max(4, round((w - 2 * rim) / 0.062)), max(4, round((d - 2 * rim) / 0.062))
    for i in range(1, nx):
        wd = 0.02 if i % 4 == 0 else 0.009
        k.add('plastic', box(wd, dk * 0.8, d - 2 * rim).drop('ny nz pz'), at=(-w / 2 + rim + (w - 2 * rim) * i / nx, h - dk * 0.4 - 0.0004, 0), color=col, grain='z')
    for j in range(1, nz):
        wd = 0.02 if j % 4 == 0 else 0.009
        k.add('plastic', box(w - 2 * rim, dk * 0.8, wd).drop('ny nx px'), at=(0, h - dk * 0.4 - 0.0007, -d / 2 + rim + (d - 2 * rim) * j / nz), color=col, grain='x')
    # solid pads over the feet, with rubber anti-slip studs
    for x in (-(w / 2 - 0.09), 0.0, w / 2 - 0.09):
        for z in (-(d / 2 - 0.09), 0.0, d / 2 - 0.09):
            k.add('plastic', box(0.125, 0.012, 0.125, 0.002, 1), at=(x, h - 0.0062, z), color=col.shade(1.04))
            k.add('rubber', cyl(0.019, 0.0022, seg=14, caps='top', bevel=0.0008, bseg=1), at=(x, h + 0.0004, z), color='#c9552f')
    k.add('metal', prism(rrect(0.12, 0.026, 0.003, 2), 0.0012).drop('nz'), at=(0, y, d / 2 + 0.0006), color='#b9bec4', uv='box', cull=False)
    text(k, 'SC-P 007  MAX 1 T  (FEELINGS: 0.2 T)', 0.0085, at=(0, y, d / 2 + 0.0012), color='#1b1d20', fit=0.11)


@kind('pallet', budget=9000)
def pallet(k: Kit) -> None:
    """0 = new pine · 1 = veteran with painted blocks, a snapped board and one fresh repair · 2 = moulded plastic for clean
    rooms. A box taller than about 0.25 m becomes a stack of them. `color` = painted blocks (1), plastic (2)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 3
    col = k.accent('#c9a26a', '#a5482b', '#31536b')
    n = max(1, round(h / 0.146))
    ph = h / n
    with k.frame(at=(0, k.y0, 0)):
        for i in range(n):
            j = 0 if i == n - 1 else 1
            with k.frame(at=(k.r(-0.004, 0.004) * j, i * ph, k.r(-0.004, 0.004) * j), rot=(0, k.r(-0.5, 0.5) * (1 if n > 1 else 0), 0)):
                iw, id_ = (w - 0.02, d - 0.02) if n > 1 else (w, d)
                if st == 2:
                    _plastic_pallet(k, iw, ph, id_, col)
                elif st == 0:
                    _wood_pallet(k, iw, ph, id_, PINE.shade((1.0, 0.92)[i % 2]), 0.16, None, False)
                else:
                    _wood_pallet(k, iw, ph, id_, OLD, 0.24, col, i == n - 1)


# ───────────────────────────── stacked goods ─────────────────────────────

PRINTS = (
    ('THIS WAY UP', '(PROBABLY)'), ('FRAGILE EGO', 'HANDLE WITH PRAISE'), ('CONTENTS:', 'SMALLER BOX'), ('DO NOT STACK', 'STACKED BY: FACILITIES'),
    ('KEEP DRY', 'LIKE THE MEMOS'), ('Q3 GOALS', 'RETURN TO SENDER'), ('AIR', 'PREMIUM, 40 LITRES'), ('SPARE DEADLINES', '12 PCS'),
)


def _split(k: Kit, x0, x1, z0, z1, big=0.62, small=0.26):
    """Guillotine cut of a layer's footprint into carton-sized rectangles that fill it completely."""
    w, d = x1 - x0, z1 - z0
    if (w > big or d > big) and max(w, d) > 2 * small:
        f = k.choice((0.5, 0.42, 0.58, 0.5))
        if w >= d:
            m = x0 + w * f
            return _split(k, x0, m, z0, z1, big, small) + _split(k, m, x1, z0, z1, big, small)
        m = z0 + d * f
        return _split(k, x0, x1, z0, m, big, small) + _split(k, x0, x1, m, z1, big, small)
    return [(x0, x1, z0, z1)]


def _icons(k: Kit, s, color: Col) -> None:
    """Two up-arrows over a bar, printed on a carton."""
    for x in (-0.28, 0.28):
        v = [(x - 0.09, -0.36), (x + 0.09, -0.36), (x + 0.09, 0.08), (x + 0.21, 0.08), (x, 0.5), (x - 0.21, 0.08), (x - 0.09, 0.08)]
        k.add('paper', Geo([(a * s, b * s, 0) for a, b in v], [(0, 1, 2, 6), (3, 4, 5)]), color=color, uv='box', cull=False, crevice=0)
    k.add('paper', plane(s * 1.0, s * 0.09), at=(0, -0.46 * s, 0), color=color, uv='box', cull=False, crevice=0)


def _case(k: Kit, w, h, d, *, tone=1.0, tape_col: Col | None = '#b98a4e', slot='cardboard') -> None:
    """Closed shipping carton on y = 0: walls that belly out, knocked corners, two lid flaps under a run of packing tape
    with torn ends that turns down over the narrow sides (±x)."""
    c = tone if isinstance(tone, Color) else grey(tone)
    b = 0.0034 if min(w, h, d) > 0.12 else 0.0015
    t = 0.0032
    dent = np.array([[k.r(0, 1) ** 3 * 0.007 for _ in range(3)] for _ in range(8)])

    def knock(p):
        f = np.stack([np.clip(1 - (2 * p[:, i] / s) ** 2, 0, 1) for i, s in enumerate((w, h, d))], 1)
        o = p.copy()
        for i, s, u, v in ((0, w, 1, 2), (2, d, 0, 1)):
            o[:, i] += np.where(np.abs(p[:, i]) > s / 2 - 1e-4, np.sign(p[:, i]) * b * 0.8 * f[:, u] * f[:, v], 0)
        i = (p[:, 0] > 0) * 1 + (p[:, 1] > 0) * 2 + (p[:, 2] > 0) * 4
        near = (np.abs(p[:, 0]) > w / 2 - 1e-4) & (np.abs(p[:, 2]) > d / 2 - 1e-4) & (np.abs(p[:, 1]) > h / 2 - 1e-4)
        o -= np.sign(p) * dent[i] * near[:, None] * (1, 0, 1)
        return o
    k.add(slot, box(w, h - t, d).drop('py ny').subdivide(1).deform(knock), at=(0, (h - t) / 2, 0), color=c, grain='x')
    fd = d / 2 - 0.0012
    for s in (-1, 1):
        with k.frame(at=(0, h - t / 2, s * d / 2), rot=(s * k.r(0.1, 0.9), 0, 0)):
            k.add(slot, box(w - 0.001, t, fd, 0.0012, 1).drop('ny'), at=(0, 0, -s * fd / 2), color=c.shade(1.03), grain='x', faces={'pz' if s < 0 else 'nz': 'corrugated'} if slot == 'cardboard' else None)
    k.add('plastic', plane(w - 0.006, 0.008, axis='y'), at=(0, h - t - 0.003, 0), color='#1a140e', cull=False, crevice=0, uv='box')
    if tape_col is not None:
        tw = min(0.052, d * 0.3)
        x0 = w / 2 + 0.0012
        cols = np.linspace(-1, 1, 7)
        dr = [min(0.075, h * 0.32) * k.r(0.75, 1.1) for _ in range(2)]
        saw = lambda i: 0.0030 * (i % 2)
        P = [[(-x0, h - dr[0] + saw(i), u * tw / 2) for i, u in enumerate(cols)], [(-x0, h - 0.004, u * tw / 2) for u in cols], [(-x0 + 0.003, h + 0.0012, u * tw / 2) for u in cols],
             [(x0 - 0.003, h + 0.0012, u * tw / 2) for u in cols], [(x0, h - 0.004, u * tw / 2) for u in cols], [(x0, h - dr[1] + saw(i), u * tw / 2) for i, u in enumerate(cols)]]
        k.add('gloss', sheet(np.array(P), sharp=60), color=tape_col, cull=False, crevice=0.3)


def _plain_carton(k: Kit, w, h, d, at, yaw, tone: Color) -> None:
    """Coloured-board carton."""
    with k.frame(at=at, rot=(0, yaw, 0)):
        _case(k, w, h, d, tone=tone, tape_col='#e9e4d6', slot='paper')


def goods_carton(k: Kit, w, h, d, at, yaw, i, *, tone=1.0, tape_col=None, faces=(0,), sizes=True) -> None:
    """A carton with its print: words, arrows, size code, colour band or courier label, on the sides in `faces` (degrees of yaw)."""
    white = isinstance(tone, Color)
    with k.frame(at=at, rot=(0, yaw, 0)):
        _case(k, w, h, d, tone=tone, tape_col=tape_col or ('#e9e4d6' if white else ('#b98a4e', '#b98a4e', '#ddd3bd', '#8a5a2c')[i % 4]), slot='paper' if white else 'cardboard')
        ink = '#2a1f17' if (i * 7) % 5 else '#8f2a1f'
        hue = ('#2f7a70', '#c4541b', '#26364d', '#c08a1c')[(i * 3) % 4]
        for q, a in enumerate(faces):
            fw, off = (w, d / 2) if a % 180 == 0 else (d, w / 2)
            with k.frame(at=(0, h / 2, 0), rot=(0, a, 0)):
                with k.frame(at=(0, 0, off + 0.0033)):
                    m = (i * 5 + q * 3) % 8
                    if m == 0 or (m == 3 and h < 0.2):
                        lw = min(0.13, fw * 0.42)
                        k.decal('label', lw, lw * 0.62, at=(k.r(-0.5, 0.5) * (fw - lw) * 0.6, k.r(-0.12, 0.06) * h, 0.0002), rot=(0, 0, k.r(-3, 3)))
                    elif m in (1, 4):
                        a_, b_ = PRINTS[(i * 3 + q) % len(PRINTS)]
                        s = min(0.05, h * 0.17)
                        text(k, a_, s, at=(0, h * 0.04, 0), color=ink, slot='paper', fit=fw * 0.78, weight=0.19)
                        text(k, b_, s * 0.42, at=(0, h * 0.04 - s * 1.15, 0), color=ink, slot='paper', fit=fw * 0.7)
                    elif m == 2:
                        s = min(0.11, h * 0.4, fw * 0.4)
                        with k.frame(at=(fw * 0.5 - s * 0.85, h * 0.04, 0.0004)):
                            _icons(k, s, ink)
                    elif m == 3 and sizes:
                        s = ('S', 'M', 'L', 'XL')[min(3, int((w * h * d) / 0.022))]
                        g = min(0.16, h * 0.5)
                        text(k, s, g, at=(-fw * 0.36, -h * 0.08, 0), color=ink, slot='paper', stencil=True, weight=0.2, align='left')
                        text(k, 'SIZE', g * 0.22, at=(-fw * 0.36, -h * 0.08 + g * 0.66, 0), color=ink, slot='paper', align='left')
                    elif m == 5:
                        lw = min(0.12, fw * 0.4)
                        k.decal('fragile', lw, lw * 0.5, at=(k.r(-0.4, 0.4) * (fw - lw) * 0.6, h * 0.05, 0.0002), rot=(0, 0, k.r(-4, 4)))
                    elif m == 6:        # colour band round the foot with the words left blank in it
                        bh = min(0.10, h * 0.34)
                        k.add('paper', plane(fw - 0.004, bh), at=(0, -h * 0.22, 0.0002), color=hue, uv='box', cull=False, crevice=0.2)
                        text(k, BAND_WORDS[(i * 3 + q * 5) % len(BAND_WORDS)], bh * 0.44, at=(-fw / 2 + 0.03, -h * 0.22, 0.0006), color='#efe3cc', slot='paper', fit=fw - 0.07, align='left', weight=0.19)
                    else:               # big spot with a batch number
                        r = min(0.075, h * 0.26, fw * 0.28)
                        k.add('paper', disc(r, 28, axis='z'), at=(fw * 0.5 - r - 0.03, -h * 0.02, 0.0002), color=hue, uv='box', cull=False, crevice=0.2)
                        text(k, str(1 + (i * 3) % 9), r * 1.05, at=(fw * 0.5 - r - 0.03, -h * 0.02, 0.0006), color='#efe3cc', slot='paper', weight=0.2)
                        if fw > 0.36:
                            text(k, 'OF 6', r * 0.34, at=(fw * 0.5 - 2 * r - 0.05, -h * 0.02 - r * 0.7, 0.0002), color=ink, slot='paper', align='right')


def _layers(k: Kit, w, h, d, lh=0.34):
    n = max(1, round(h / lh))
    hs = np.array([k.r(0.85, 1.15) for _ in range(n)])
    return list(hs / hs.sum() * h)


def carton_pile(k: Kit, w, h, d, *, inset=0.0, tone=None, tape_col=None, big=0.62, uneven=True) -> None:
    """Cartons bricked up to exactly fill w × h × d on y = 0: kraft of every shade, a white one here and there, some set back."""
    y = 0.0
    q = k.ri(0, 5)
    hs = _layers(k, w, h, d)
    for li, lh in enumerate(hs):
        last = li == len(hs) - 1
        cells = _split(k, -w / 2 + inset, w / 2 - inset, -d / 2 + inset, d / 2 - inset, big * (1.0 if li % 2 == 0 else 0.80))
        full = k.ri(0, len(cells) - 1)
        for ci, (x0, x1, z0, z1) in enumerate(cells):
            cw, cd = x1 - x0 - 0.006, z1 - z0 - 0.006
            ch = lh - 0.002
            if last and uneven and ci != full and len(cells) > 1:
                ch *= k.r(0.72, 0.97)
            fc = []
            if z1 > d / 2 - inset - 0.01:
                fc.append(0)
            if x1 > w / 2 - inset - 0.01:
                fc.append(90)
            if x0 < -w / 2 + inset + 0.01:
                fc.append(270)
            if z0 < -d / 2 + inset + 0.01:
                fc.append(180)
            turn = cd > cw * 1.25
            cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
            if len(cells) > 1 and k.r() < 0.45:       # not pushed home: a step in the face of the stack
                s = k.r(0.006, 0.016)
                cw, cd = cw - s, cd - s
                cx += (s / 2) * k.choice((-1, 1)) * 0.6
                cz -= s / 2 if 0 in fc else 0
            t_ = tone(q) if tone else BLEACHED.shade(k.r(0.86, 0.98)) if (q * 5) % 7 == 3 else k.r(0.62, 0.8) if (q * 5) % 7 == 5 else k.r(1.0, 1.42)
            if turn:
                goods_carton(k, cd, ch, cw, (cx, y, cz), 90 + k.r(-0.7, 0.7), q, tone=t_, tape_col=tape_col, faces=tuple((a - 90) % 360 for a in fc))
            else:
                goods_carton(k, cw, ch, cd, (cx, y, cz), k.r(-0.7, 0.7), q, tone=t_, tape_col=tape_col, faces=tuple(fc))
            q += 1
        y += lh


def _film(k: Kit, w, h, d, r=0.05, top=True) -> None:
    """Stretch film round a load: taut over the corners, sucked in between, ripples, a loose tail."""
    o = rrect(w, d, r, 4)
    per = np.vstack([o, o[:1]])
    # resample the perimeter
    seg = np.linalg.norm(np.diff(per, axis=0), axis=1)
    L = np.concatenate([[0], np.cumsum(seg)])
    m = max(28, int(L[-1] / 0.075))
    s = np.linspace(0, L[-1], m + 1)[:-1]
    px, pz = np.interp(s, L, per[:, 0]), np.interp(s, L, per[:, 1])
    ny = max(6, int(h / 0.10))
    rows = []
    ph = k.r(0, 9)
    for j in range(ny + 1):
        y = h * j / ny
        mid = np.where(np.abs(px) > w / 2 - 1e-3, 1 - (2 * pz / d) ** 2, 1 - (2 * px / w) ** 2)
        wob = 0.0035 * np.sin(y * 46 + s * 9 + ph) + 0.002 * np.sin(y * 21 - s * 23)
        inn = 0.0055 * np.clip(mid, 0, 1) + wob * np.clip(mid * 3, 0, 1)
        dx, dz = np.where(np.abs(px) > w / 2 - 1e-3, np.sign(px), 0), np.where(np.abs(pz) > d / 2 - 1e-3, np.sign(pz), 0)
        rows.append([(a - ex * i_, y, -(b - ez * i_)) for a, b, ex, ez, i_ in zip(px, pz, dx, dz, inn)])
    if top:   # gathered over the edge of the top
        for f, dy in ((0.93, 0.002), (0.80, -0.004), (0.74, -0.002)):
            rows.append([(a * f, h + dy + 0.003 * math.sin(i * 1.7 + ph), -b * f) for i, (a, b) in enumerate(zip(px, pz))])
    R = np.array(rows)
    R = np.concatenate([R, R[:, :1]], axis=1)
    k.add('clear', sheet(R, sharp=60), color=(0.24, 0.26, 0.27), cull=False, uv='box', crevice=0)
    # creases catching the light: narrow, brighter ribbons running round at a slant
    for _ in range(max(4, int(h / 0.11))):
        y0 = k.r(0.06, 0.92) * h
        sl = k.r(-0.05, 0.05)
        i0, n_ = k.ri(0, m - 1), k.ri(8, 18)
        ln = []
        for e in range(n_ + 1):
            i = (i0 + e) % m
            j = min(ny, max(0, y0 / h * ny))
            a = R[int(j)][i] * (1 - (j % 1)) + R[min(ny, int(j) + 1)][i] * (j % 1)
            out = np.array([a[0] / w, 0, a[2] / d])
            out /= max(1e-6, np.linalg.norm(out))
            ln.append(np.array([a[0], y0 + sl * e / n_, a[2]]) + out * 0.0016)
        ln = np.array(ln)
        wd = k.r(0.0022, 0.005)
        k.add('clear', sheet(np.array([ln - (0, wd, 0), ln + (0, wd * 0.6, 0)]), sharp=80), color=(0.72, 0.76, 0.78), cull=False, uv='box', crevice=0)


def _webbing(k: Kit, w, h, d, col, pitch=0.17, bw=0.022) -> None:
    """Cargo net over the load: vertical and horizontal belts, stitched crossings, hooks at the hem."""
    e = 0.005
    W, D = w / 2 + e, d / 2 + e
    nx, nz = max(2, round(w / pitch)), max(2, round(d / pitch))
    ny = max(2, round(h / pitch))
    c = lin(col) if not isinstance(col, Color) else col
    up = lambda pts, u, cc: k.add('fabric', sheet(np.array([np.asarray(pts) - np.asarray(u) * bw / 2, np.asarray(pts) + np.asarray(u) * bw / 2]), sharp=50), color=cc, uv='box', cull=False, crevice=0.3)
    for i in range(nx + 1):
        x = -w / 2 + 0.03 + (w - 0.06) * i / nx
        up([(x, 0.05, D), (x, h - 0.012, D), (x, h + e, D - 0.012), (x, h + e, -D + 0.012), (x, h - 0.012, -D), (x, 0.05, -D)], (-1, 0, 0), c)
    for i in range(nz + 1):
        z = -d / 2 + 0.03 + (d - 0.06) * i / nz
        up([(W, 0.05, z), (W, h - 0.012, z), (W - 0.012, h + e + 0.0012, z), (-W + 0.012, h + e + 0.0012, z), (-W, h - 0.012, z), (-W, 0.05, z)], (0, 0, 1), c.shade(0.94))
    ring = [(q[0], q[1]) for q in rrect(2 * W + 0.0024, 2 * D + 0.0024, 0.012, 2)]
    for j in range(ny + 1):
        y = 0.05 + (h - 0.09) * j / ny
        with k.frame(at=(0, y, 0)):
            strap(k, [(a, 0, -b) for a, b in ring], bw, color=c.shade(0.88 if j % 2 else 1.0), slot='fabric', up=(0, 1, 0))
        # bar-tacked patches at the front crossings
        if j:
            for i in range(nx + 1):
                x = -w / 2 + 0.03 + (w - 0.06) * i / nx
                k.add('fabric', plane(bw * 0.7, bw * 0.7), at=(x, y, D + 0.0024), color='#c4bba6', uv='box', cull=False, crevice=0)
    for i in range(nx + 1):
        x = -w / 2 + 0.03 + (w - 0.06) * i / nx
        for s in (-1, 1):
            k.add('metal', tube([(x, 0.052, s * (D + 0.002)), (x, 0.03, s * (D + 0.004)), (x, 0.012, s * (D + 0.002)), (x, 0.010, s * (D - 0.014))], 0.0032, 6, 3), color='#b9bec4')


def _ratchet(k: Kit) -> None:
    """Ratchet buckle on the XY plane, strap running along Y."""
    for s in (-1, 1):
        k.add('metal', prism(round_poly([(0.0, -0.05), (0.022, -0.045), (0.026, 0.03), (0.0, 0.055)], [0.003, 0.012, 0.012, 0.003], 3), 0.003, 0.0006, 1).rot(y=-90), at=(s * 0.019, 0, 0), color='#c2a24a', uv='box')
    k.add('metal', cyl(0.008, 0.05, seg=10, axis='x'), at=(0, 0.004, 0.013), color='#9aa0a6')
    k.add('metal', box(0.034, 0.07, 0.004, 0.0012, 1), at=(0, 0.052, 0.022), rot=(-12, 0, 0), color='#c2a24a')
    k.add('rubber', box(0.038, 0.024, 0.010, 0.003, 1), at=(0, 0.082, 0.015), rot=(-12, 0, 0), color='#1b1d20')


def crate(k: Kit, w, h, d, col, words=('ONE (1) OPINION', 'UNSOLICITED'), seed=0) -> None:
    """Ply crate with pine battens, corner irons, rope handles and stencils, standing on y = 0."""
    t = 0.014 if min(w, h, d) > 0.35 else 0.007
    b = min(0.085, min(w, h, d) * 0.17)
    bt = t * 1.35
    lift = min(0.05, h * 0.08)
    W, D = w - 2 * bt, d - 2 * bt
    H = h - lift
    ply = lin('#efeae0')
    tone = PINE.shade(0.96)
    pc = lambda: tone.shade(k.r(0.80, 1.04))
    k.add('birch', box(W, H - bt, D), at=(0, lift + (H - bt) / 2, 0), color=ply, grain='x')
    for s in (-1, 1):
        k.add('oak', box(w - 0.01, lift, b, 0.002, 1), at=(0, lift / 2, s * (d / 2 - b * 0.8)), color=tone.shade(0.7), grain='x')
    faces = ((D / 2, 0, w), (W / 2, 90, D), (D / 2, 180, w), (W / 2, 270, D))
    nails = []
    for off, yaw, ow in faces:
        with k.frame(at=(0, lift + (H - bt) / 2, 0), rot=(0, yaw, 0)):
            Hh = H - bt
            for sy in (-1, 1):
                k.add('oak', box(ow, b, bt, 0.0022, 1), at=(0, sy * (Hh / 2 - b / 2), off + bt / 2), color=pc(), grain='x', uvo=(k.r(0, 4), k.r(0, 4)))
            nb = max(2, round(ow / 0.55) + 1)
            for i in range(nb):
                x = -ow / 2 + b / 2 + (ow - b) * i / (nb - 1)
                k.add('oak', box(b, Hh - 2 * b - 0.002, bt, 0.0022, 1), at=(x, 0, off + bt / 2), color=pc(), grain='y', uvo=(k.r(0, 4), k.r(0, 4)))
                for sy in (-1, 1):
                    for q in (-0.25, 0.25):
                        k.add('metal', disc(0.0036, 6, axis='z'), at=(x + b * q, sy * (Hh / 2 - b * 0.5), off + bt + 0.0004), color='#4a4743', cull=False, crevice=0, uv='box')
            span = (ow - b) / (nb - 1) - b
            if nb == 2 and span > 0.30 and Hh > 0.34 and yaw in (90, 270):      # diagonal brace on the narrow sides
                L = math.hypot(span, Hh - 2 * b)
                an = math.atan2(Hh - 2 * b, span) / DEG
                o = [(-span / 2, -(Hh / 2 - b)), (-span / 2 + b * 0.62, -(Hh / 2 - b)), (span / 2, Hh / 2 - b - b * 0.5), (span / 2, Hh / 2 - b), (span / 2 - b * 0.62, Hh / 2 - b), (-span / 2, -(Hh / 2 - b) + b * 0.5)]
                k.add('oak', prism(o, bt * 0.8, 0.0018, 1).rot(z=-an).rot(z=an), at=(0, 0, off + bt * 0.4), color=pc(), uv='box', grain='x')
            # words on the ply between the battens
            if yaw in (0, 90) and h > 0.2:
                x = 0 if nb == 2 else -(ow - b) / 2 + (ow - b) / (nb - 1) * 0.5
                s = min(0.085, (Hh - 2 * b) * 0.24)
                with k.frame(at=(x, 0, off + 0.0006)):
                    if yaw == 0:
                        text(k, words[0], s, at=(0, s * 0.8, 0), color=col, stencil=True, fit=span * 0.86, weight=0.2)
                        text(k, words[1], s * 0.6, at=(0, -s * 0.5, 0), color=col, stencil=True, fit=span * 0.86)
                        if nb > 2:
                            with k.frame(at=((ow - b) / (nb - 1), 0, 0)):
                                _icons(k, min(0.16, span * 0.6, (Hh - 2 * b) * 0.6), col)
                    elif nb > 2 or span <= 0.30 or Hh <= 0.34:
                        _icons(k, min(0.16, span * 0.6, (Hh - 2 * b) * 0.6), col)
            # rope becket on the front
            if yaw in (0, 180) and h > 0.36 and ow > 0.5:
                for sx in (-1, 1):
                    x = sx * (ow / 2 - b * 0.5)
                    y1 = Hh * 0.10
                    P = [(x, y1 + 0.05, off + bt - 0.004), (x, y1 + 0.048, off + bt + 0.010), (x + sx * 0.002, y1 - 0.004, off + bt + 0.014), (x, y1 - 0.048, off + bt + 0.010), (x, y1 - 0.05, off + bt - 0.004)]
                    c_ = catmull(P, 5)
                    k.add('fabric', tube(c_, 0.0068, 8, smooth=0, scale=lambda t_: 1.0 + 0.10 * math.sin(t_ * 75)), color='#b89a68', uv='box')
    # lid boards
    n = max(2, round(d / 0.16))
    for i in range(n):
        z = -d / 2 + d / n * (i + 0.5)
        _board(k, w, bt, d / n - 0.006, (0, h - bt / 2, z), pc(), 'x', 0.0006, knots=1.4)
        nails += [(sx * (w / 2 - b * 0.5) + k.r(-0.005, 0.005), z + q * d / n * 0.26) for sx in (-1, 1) for q in (-1, 1)]
    _nails(k, nails, h + 0.0012)
    # folded corner irons
    for sx in (-1, 1):
        for sz in (-1, 1):
            for y in (lift + b * 0.5, h - bt - b * 0.5):
                e = min(0.05, b * 0.7)
                k.add('steel', box(e, e, 0.0016), at=(sx * (w / 2 - e / 2 + 0.0012), y, sz * (d / 2 + 0.0009)), color='#c4c9cd')
                k.add('steel', box(0.0016, e, e), at=(sx * (w / 2 + 0.0009), y, sz * (d / 2 - e / 2 + 0.0012)), color='#c4c9cd')
                for q in (-0.25, 0.25):
                    k.add('metal', disc(0.0034, 6, axis='z').rot(y=0 if sz > 0 else 180), at=(sx * (w / 2 - e * 0.62), y + q * e, sz * (d / 2 + 0.0021)), color='#5a5753', cull=False, crevice=0, uv='box')
                    k.add('metal', disc(0.0034, 6, axis='x').rot(y=0 if sx > 0 else 180), at=(sx * (w / 2 + 0.0021), y + q * e, sz * (d / 2 - e * 0.62)), color='#5a5753', cull=False, crevice=0, uv='box')


CRATES = (('ONE (1) OPINION', 'UNSOLICITED'), ('BRIDGE, SMALL', 'SOME ASSEMBLY'), ('SCOPE', 'DO NOT LET OUT'), ('SPARE FLOOR', 'SEE GAP'), ('ART', 'OR INSURANCE'))


@kind('boxStack', budget=16000)
def box_stack(k: Kit) -> None:
    """Goods that are clearly not for the taking. 0 = strapped cartons with corner boards and a top cap · 1 = cartons in
    stretch film · 2 = cartons under a cargo net · 3 = white archive boxes with a ratchet strap · 4 = stencilled ply crates ·
    5 = strapped plastic totes. The variant's tens change the arrangement. `color` = straps, net, stencil or totes."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 6
    col = k.accent('#1f2a36', '#c9a26a', '#a5481d', '#a5481d', '#2b2320', '#3a747b')
    single = max(w, h, d) < 0.56
    if st == 4:
        k.overflow[4] = k.overflow[5] = 0.03      # rope beckets on the crates
    with k.frame(at=(0, k.y0, 0)):
        if st == 0:
            cap = 0.0 if single else 0.03
            carton_pile(k, w - 0.012, h - cap * 0.2 - 0.004, d - 0.012, uneven=False)
            H = h - 0.004
            if not single:
                k.add('cardboard', box(w - 0.004, cap, d - 0.004, 0.002, 1).drop('ny'), at=(0, H - cap / 2, 0), color=grey(1.15), grain='x')
                for sx in (-1, 1):   # corner boards
                    for sz in (-1, 1):
                        o = [(0, 0), (0.055, 0), (0.055, 0.004), (0.004, 0.004), (0.004, 0.055), (0, 0.055)]
                        k.add('cardboard', prism([(a * -sx, b * -sz) for a, b in o], H - cap - 0.004).rot(x=90), at=(sx * (w / 2 - 0.002), (H - cap) / 2, sz * (d / 2 - 0.002)), color=grey(1.3), uv='box', grain='y')
            nx = max(1, round(w / 0.55))
            for i in range(nx):
                x = (i - (nx - 1) / 2) * w / nx if nx > 1 else 0.0
                band(k, 0, H / 2, d / 2 - 0.002, 'x', at=(x, H / 2, 0), color=col, w=0.015, buckle='#b9bec4', off=0.003)
            nz = max(1, round(d / 0.7))
            for i in range(nz):
                z = (i - (nz - 1) / 2) * d / nz if nz > 1 else 0.0
                band(k, w / 2 - 0.002, H / 2, 0, 'z', at=(0, H / 2, z), color=col, w=0.015, off=0.0042)
        elif st == 1:
            m = 0.012
            carton_pile(k, w - 2 * m, h - 0.012, d - 2 * m, tape_col=None, uneven=False)
            _film(k, w - 0.004, h - 0.012, d - 0.004)
            with k.frame(at=(w * (0.12 if not single else -0.20), h * (0.62 if not single else 0.66), d / 2 + 0.0004)):
                k.decal('label', min(0.15, w * 0.4), min(0.094, w * 0.25), rot=(0, 0, -2))
        elif st == 2:
            m = 0.010
            carton_pile(k, w - 2 * m, h - 0.012, d - 2 * m, uneven=False)
            _webbing(k, w - 0.018, h - 0.012, d - 0.018, col, pitch=0.17 if not single else 0.10, bw=0.022 if not single else 0.014)
        elif st == 3:
            _archive_pile(k, w, h, d, col, single)
        elif st == 4:
            n = 1 if h < 0.75 else 2
            y = 0.0
            for i in range(n):
                ch = h * (0.56 if i == 0 else 0.44) if n == 2 else h
                f = 1.0 if i == 0 else 0.86
                nm = CRATES[(k.v // 6 + i) % len(CRATES)]
                if w > 1.15 and n == 2 and i == 1:
                    for s in (-1, 1):
                        with k.frame(at=(s * w * 0.255, y, k.r(-0.01, 0.01)), rot=(0, k.r(-3, 3), 0)):
                            crate(k, w * 0.44, ch * (1.0 if s > 0 else 0.8), d * 0.84, col, CRATES[(k.v // 6 + 2 + s) % 5])
                else:
                    with k.frame(at=((1 - f) * w * 0.3 * k.r(-1, 1), y, 0), rot=(0, k.r(-2.5, 2.5) if i else 0, 0)):
                        crate(k, w * f, ch, d * f, col, nm)
                y += ch
        else:
            _tote_pile(k, w, h, d, col, single)


def _archive_pile(k: Kit, w, h, d, col, single) -> None:
    """Lidded record boxes of several decades: buff, white, grey-green and marbled dark board, metal-edged corners, cotton
    tape, papers that did not quite fit."""
    nx, nz = max(1, round(w / 0.40)), max(1, round(d / 0.42))
    ny = max(1, round(h / 0.27))
    bw, bd, bh = w / nx, d / nz, h / ny
    marks = ('1974-1974', 'LOST', 'FOUND', 'KEEP', 'KEEP (WHY?)', 'SHREDDED', 'TAXES, GOOD', 'TAXES, BAD', 'MINUTES', 'HOURS', 'SEE OTHER BOX', 'THIS BOX')
    boards = ((BLEACHED.shade(0.88), 'paper'), (IVORY.shade(0.90), 'paper'), (grey(1.25), 'cardboard'), (lin('#8b9488'), 'paper'), (grey(0.95), 'cardboard'), (IVORY.shade(0.80), 'paper'), (lin('#4c5a56'), 'paper'))
    q = k.ri(0, 11)
    for j in range(ny):
        for i in range(nx):
            for m in range(nz):
                x, z = -w / 2 + bw * (i + 0.5), -d / 2 + bd * (m + 0.5)
                tone, board = boards[(q * 4 + j) % 7]
                front = m == nz - 1
                edged = board == 'paper' and q % 2 == 0
                with k.frame(at=(x + k.r(-0.003, 0.003), j * bh, z - k.r(0.0, 0.010) * (nz > 0)), rot=(0, k.r(-1.6, 1.6), 0)):
                    ww, dd, hh = bw - 0.014, bd - 0.014, bh - 0.001
                    lh = min(0.05, hh * 0.24)
                    sag = k.r(0.0005, 0.0025)

                    def belly(p):
                        f = np.clip(1 - (2 * p[:, 0] / ww) ** 2, 0, 1) * np.clip(1 - (2 * p[:, 1] / hh) ** 2, 0, 1)
                        p[:, 2] += np.sign(p[:, 2]) * sag * f
                        return p
                    k.add(board, box(ww - 0.007, hh - 0.002, dd - 0.007).drop('ny py').subdivide(1).deform(belly), at=(0, hh / 2, 0), color=tone.shade(0.93), grain='x')
                    k.add(board, box(ww, lh, dd, 0.0020, 1).drop('ny'), at=(0, hh - lh / 2, 0), color=tone, grain='x')
                    k.add('plastic', plane(ww - 0.002, dd - 0.002).rot(x=90), at=(0, hh - lh + 0.0008, 0), color='#17130e', cull=False, crevice=0, uv='box')
                    if front and q % 4 == 1:      # papers caught under the lid
                        for e in range(3):
                            pw = ww * k.r(0.35, 0.6)
                            k.add('paper', box(pw, 0.0009, 0.05), at=(k.r(-0.3, 0.3) * (ww - pw), hh - lh - 0.0022 - 0.0013 * e, dd / 2 - 0.0225 - k.r(0, 0.005)), rot=(k.r(2, 7), k.r(-3, 3), 0), color=('#efe9dc', '#e9dfb8', '#dfe6ea')[e])
                    for a, fw, fd, vis in ((0, ww, dd, front), (90, dd, ww, i == nx - 1), (180, ww, dd, m == 0), (270, dd, ww, i == 0)):
                        if not vis:
                            continue
                        off = fd / 2
                        with k.frame(rot=(0, a, 0)):
                            zf = off - 0.0035 + (sag if a % 180 == 0 else 0)
                            if a in (0, 90, 270):
                                k.add('plastic', prism(rrect(min(0.085, fw * 0.36), 0.024, 0.0115, 3), 0.0004).drop('nz'), at=(0, hh - lh - 0.028, zf + 0.0004), color='#15120e', uv='box', cull=False, crevice=0)
                            if edged:       # folded metal corners
                                for s in (-1, 1):
                                    for y, o in ((0.016, off - 0.0035), (hh - lh * 0.5, off)):
                                        k.add('metal', box(0.022, 0.030 if y < 0.05 else lh * 0.7, 0.0010), at=(s * (fw / 2 - (0.0145 if y < 0.05 else 0.0108)), y, o + 0.0005), color='#9d9a90', crevice=0.4)
                            if a == 0 or a != 180 and (q + a) % 3 == 0:
                                lw = min(0.16, fw * 0.55)
                                hb = 0.066
                                k.add('paper', plane(lw, hb), at=(0, hh * 0.34, zf + 0.0006), rot=(0, 0, k.r(-0.8, 0.8)), color='#f3efe2', cull=False, uv='box', crevice=0)
                                k.add('paint', plane(lw - 0.002, 0.012), at=(0, hh * 0.34 + 0.0265, zf + 0.0012), color=col, cull=False, uv='box', crevice=0)
                                text(k, marks[q % 12], 0.021, at=(0, hh * 0.34 - 0.002, zf + 0.0010), rot=(0, 0, k.r(-2, 2)), color='#23314a', slot='paper', fit=lw * 0.86, weight=0.14)
                                k.add('paint', plane(lw * 0.84, 0.0008), at=(0, hh * 0.34 - 0.020, zf + 0.0011), color='#b9b2a2', cull=False, uv='box', crevice=0)
                    if (q * 3) % 7 == 2 and not single:      # tied with cotton tape, bow at the front
                        for ax in ('x', 'z'):
                            band(k, ww / 2, hh / 2, dd / 2, ax, at=(0, hh / 2, 0), w=0.009, color='#d8cdb0', slot='fabric', off=0.0015, r=0.003)
                        for s in (-1, 1):
                            k.add('fabric', tube([(0, 0, 0), (s * 0.016, 0.012, 0.005), (s * 0.034, 0.006, 0.006), (s * 0.030, -0.008, 0.005), (s * 0.010, -0.004, 0.003), (0, 0, 0)], 0.0020, 5, 3), at=(0.0, hh - 0.012, dd / 2 + 0.004), color='#d8cdb0')
                            k.add('fabric', tube([(0, 0, 0), (s * 0.012, -0.018, 0.003), (s * 0.018, -0.042, 0.001)], 0.0018, 5, 3), at=(0, hh - 0.012, dd / 2 + 0.004), color='#d8cdb0')
                q += 1
    H = h - 0.001
    if not single:
        x = -w / 2 + bw * (nx - 0.5) + bw * 0.33
        band(k, 0, H / 2, d / 2 - 0.004, 'x', at=(x, H / 2, 0), w=0.032, color=col, slot='fabric', off=0.0035, r=0.01)
        with k.frame(at=(x, h * 0.62, d / 2 - 0.003)):
            _ratchet(k)
        k.overflow[4] = 0.03
    else:
        band(k, w / 2 - 0.004, H / 2, 0, 'z', at=(0, H / 2, 0), w=0.014, color=col, off=0.0025)


def _tote_pile(k: Kit, w, h, d, col, single) -> None:
    g = 1.0 if w * h * d < 1.4 else 1.25      # big piles are made of bigger totes
    nx, nz = max(1, round(w / (0.5 * g))), max(1, round(d / (0.42 * g)))
    ny = max(1, round(h / (0.27 * g)))
    bw, bd, bh = w / nx, d / nz, h / ny
    for j in range(ny):
        for i in range(nx):
            for m in range(nz):
                x, z = -w / 2 + bw * (i + 0.5), -d / 2 + bd * (m + 0.5)
                alt = (i + j * 2 + m) % 4 == 3
                vis = [a for a, on in ((0, m == nz - 1), (90, i == nx - 1), (180, m == 0), (270, i == 0)) if on]
                _tote2(k, bw - 0.012, bh - 0.002, bd - 0.012, (x, j * bh, z), k.r(-0.8, 0.8), '#c9cccb' if alt else col.shade(k.r(0.93, 1.05)), (i + j * nx + k.v // 6) % 5, vis, j == ny - 1)
    H = h
    for i in range(nx):
        x = -w / 2 + bw * (i + 0.5) + bw * (0.22 if bw > 0.3 else 0.38)
        band(k, 0, H / 2, d / 2 - 0.004, 'x', at=(x, H / 2, 0), color='#1b1d20', w=0.016, buckle='#d9a428', off=0.004, r=0.012)


def _tote2(k: Kit, w, h, d, at, yaw, col, lab, vis=(0, 90, 180, 270), lid=True) -> None:
    """Attached-lid distribution tote: ribs, two interlocking lid halves, numbered security seal."""
    c = lin(col)
    with k.frame(at=at, rot=(0, yaw, 0)):
        r = min(0.02, w * 0.08)
        lidh = min(0.03, h * 0.14)
        H = h - lidh
        ring = lambda y, f: [(x * f, y, -z * f) for x, z in rrect(w - 0.016, d - 0.016, r, 2)]
        k.add('plastic', loft([ring(0.0, 0.88), ring(0.006, 0.90), ring(H - 0.05, 0.985), ring(H, 0.99)], sharp=40), color=c, uv='box')
        k.add('plastic', prism(rrect(w - 0.002, d - 0.002, r, 2), 0.02, 0.003, 1).rot(x=90), at=(0, H - 0.012, 0), color=c.shade(0.95), uv='box')
        tilt = math.atan2(0.05 * d, H) / DEG
        for a, L, off in ((0, w, d / 2), (180, w, d / 2), (90, d, w / 2), (270, d, w / 2)):
            if a not in vis:
                continue
            n = max(2, round(L / 0.13))
            f = lambda y: (off - 0.008) * (0.90 + 0.085 * y / H)
            with k.frame(rot=(0, a, 0)):
                for i in range(n + 1):
                    x = (L - 0.07) * (i / n - 0.5) * 0.93
                    y0, y1 = 0.012, H - 0.03
                    k.add('plastic', Geo([(x - 0.004, y0, f(y0) + 0.005), (x + 0.004, y0, f(y0) + 0.005), (x + 0.004, y1, f(y1) + 0.005), (x - 0.004, y1, f(y1) + 0.005),
                                          (x - 0.006, y0, f(y0) - 0.001), (x + 0.006, y0, f(y0) - 0.001), (x + 0.006, y1, f(y1) - 0.001), (x - 0.006, y1, f(y1) - 0.001)],
                                         [(0, 1, 2, 3), (4, 0, 3, 7), (1, 5, 6, 2)], sharp=20), color=c.shade(0.97), uv='box', crevice=0.5)
                if a == 0 or (a == 90 and lab % 2):
                    y = H * 0.5
                    with k.frame(at=(0, y, f(y) + 0.0080), rot=(tilt, 0, 0)):
                        pw = min(0.13, L * 0.4)
                        k.add('plastic', prism(rrect(pw, 0.062, 0.004, 2), 0.004, 0.001, 1).drop('nz'), at=(0, 0, 0), color=c.shade(0.85), uv='box')
                        k.add('paper', plane(pw - 0.012, 0.050), at=(0, 0, 0.0023), color='#f2efe6', uv='box', cull=False, crevice=0)
                        a_, b_ = (('CABLES', 'MIXED EMOTIONS'), ('MUGS', 'ORPHANED'), ('CHARGERS', 'NONE FIT'), ('DESK 14', 'WHOLE LIFE'), ('LANYARDS', '4,000 PCS'))[(lab + (a > 0)) % 5]
                        text(k, a_, 0.014, at=(0, 0.009, 0.0025), color='#1d2433', fit=pw - 0.024, weight=0.19)
                        text(k, b_, 0.0075, at=(0, -0.012, 0.0025), color='#1d2433', fit=pw - 0.024)
                elif L > 0.3 and a in (90, 270):       # moulded grip
                    y = H * 0.70
                    with k.frame(at=(0, y, f(y) + 0.0066), rot=(tilt, 0, 0)):
                        k.add('plastic', prism(rrect(min(0.14, L * 0.4), 0.042, 0.010, 2), 0.005, holes=[rrect(min(0.116, L * 0.4 - 0.024), 0.024, 0.0115, 3)]).drop('nz'), color=c.shade(0.97), uv='box')
                        k.add('plastic', prism(rrect(min(0.118, L * 0.4 - 0.022), 0.026, 0.012, 3), 0.0004).drop('nz'), at=(0, 0, -0.0010), color=c.shade(0.16), uv='box', cull=False, crevice=0)
        # lid halves meeting in a zigzag
        z0 = 0.006
        for s in (-1, 1):
            k.add('plastic', box(w - 0.006, lidh * 0.7, d / 2 - 0.006, 0.003, 1), at=(0, H + lidh * 0.35, s * (d / 4 + z0 * 0.3)), color=c.shade(1.04))
            if lid:
                k.add('plastic', box(w - 0.06, lidh * 0.3, d / 2 - 0.05, 0.003, 1), at=(0, h - lidh * 0.15 - 0.0004, s * (d / 4 - 0.002)), color=c.shade(1.04))
        k.add('gloss', box(0.018, 0.008, 0.026, 0.002, 1), at=(w / 2 - 0.05, h - 0.002, 0), color='#b8322a')


# ───────────────────────────── trolleys ─────────────────────────────

def _platform_trolley(k: Kit, w, h, d, col) -> None:
    r = 0.062 if h > 0.7 else 0.05
    hz = -d / 2 + 0.030
    with k.frame(at=(0, k.y0, 0)):
        H = 0.0
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.085), 0, sz * (d / 2 - 0.11))):
                    H = plate_caster(k, r, 0 if sz > 0 else k.r(-28, 28) + 180, brake=sz < 0 and sx > 0, swivel=sz < 0)
        # pressed steel tray: rolled rim, longitudinal swages, rubber mat, bump strip
        t = 0.036
        y = H + t / 2
        k.add('paint', prism(rrect(w - 0.012, d - 0.012, 0.045, 5), t, 0.006, 3).rot(x=-90), at=(0, y, 0), color='#3d444c', uv='box')
        k.add('rubber', prism(rrect(w - 0.002, d - 0.002, 0.05, 5), 0.016, 0.005, 2, holes=[rrect(w - 0.022, d - 0.022, 0.042, 5)]).rot(x=-90), at=(0, y - 0.002, 0), color='#17191c', uv='box')
        k.add('rubber', prism(rrect(w - 0.05, d - 0.10, 0.03, 4), 0.004, 0.001, 1).rot(x=-90), at=(0, H + t + 0.0015, 0.02), color='#23262a', uv='box')
        n = int((w - 0.09) / 0.024)
        for i in range(n + 1):
            x = -(w - 0.09) / 2 + (w - 0.09) * i / n
            k.add('rubber', box(0.009, 0.0026, d - 0.14, 0.0010, 1).drop('ny'), at=(x, H + t + 0.0042, 0.02), color='#1b1d20', grain='z')
        top = H + t + 0.0055
        # folding handle: bent tube in two sockets, foam grip, cross stay
        tr = 0.0135
        hw_ = w / 2 - 0.055
        ht = h - tr - 0.006
        p = fillet([(-hw_, H + 0.01, hz), (-hw_, ht, hz), (hw_, ht, hz), (hw_, H + 0.01, hz)], 0.085, 9)
        k.add('paint', tube(p, tr, 14, smooth=0), color=col)
        k.add('rubber', cyl(tr + 0.006, w * 0.46, seg=16, axis='x', bevel=0.004), at=(0, ht, hz), color='#17191c')
        k.add('paint', cyl(0.009, hw_ * 2, seg=10, axis='x', caps='none'), at=(0, H + (h - H) * 0.42, hz), color=col)
        for s in (-1, 1):
            k.add('metal', box(0.05, 0.075, 0.036, 0.006, 2), at=(s * hw_, H + t + 0.030, hz), color='#aab0b6')
            k.add('metal', cyl(0.0065, 0.066, seg=10, axis='x'), at=(s * hw_, H + t + 0.045, hz), color='#7d838a')
            k.add('metal', tube(fillet([(s * (hw_ - 0.03), H + t + 0.012, hz + 0.02), (s * (hw_ - 0.03), H + t + 0.012, hz + 0.075), (s * (hw_ + 0.02), H + t + 0.012, hz + 0.075)], 0.012, 3), 0.004, 7, smooth=0), color='#b8322a')
        plate(k, 0.15, 0.045, [('MAX 300 KG', 1.0), ('OR ONE REORG', 0.7)], at=(0, H + (h - H) * 0.42 + 0.034, hz + 0.004), ground='#e8e5dc')
        # load: strapped down, so nobody gets ideas
        if h > 0.6:
            lw, ld = w * 0.72, min(0.62, d * 0.62)
            lh = min(0.46, (h - top) * 0.62)
            zc = 0.035 + (d - 0.10 - ld) * 0.12
            with k.frame(at=(0, top, zc)):
                n = 2 if lh > 0.3 else 1
                goods_carton(k, lw, lh * (0.58 if n == 2 else 1), ld, (0, 0, 0), 0.0, 1 + k.v, tone=1.18, faces=(0, 90, 270, 180))
                if n == 2:
                    goods_carton(k, lw * 0.94, lh * 0.42, ld * 0.90, (0.0, lh * 0.58 + 0.001, -0.01), 0.0, 4 + k.v, tone=1.34, faces=(0, 90, 270, 180))
                # belt over the load and down to the deck edge
                e = 0.004
                pts = [(-w / 2 + 0.004, -0.02, 0), (-lw / 2 - e, lh * 0.55, 0), (-lw * 0.47 - e, lh, 0), (-lw * 0.47, lh + e, 0), (lw * 0.47, lh + e, 0), (lw * 0.47 + e, lh, 0), (lw / 2 + e, lh * 0.55, 0), (w / 2 - 0.004, -0.02, 0)]
                P = np.array(pts)
                g = sheet(np.array([P - (0, 0, -0.018), P + (0, 0, -0.018)]), sharp=40)
                k.add('fabric', g, color=col, uv='box', cull=False, crevice=0.4)
                with k.frame(at=(lw / 2 + e + 0.002, lh * 0.40, 0), rot=(0, 90, -3)):
                    _ratchet(k)
                for s in (-1, 1):
                    k.add('metal', box(0.004, 0.05, 0.046, 0.0015, 1), at=(s * (w / 2 + 0.0012), -0.022, 0), color='#b9bec4')


def _tray(k: Kit, w, d, y, col, lip=0.05, r=0.03) -> None:
    """Moulded tray with a real basin; top of the lip at y."""
    t = 0.006
    o = rrect(w, d, r, 4)
    k.add('plastic', prism(o, lip, 0.004, 2, holes=[rrect(w - 2 * t - 0.012, d - 2 * t - 0.012, r - 0.006, 4)]).rot(x=-90), at=(0, y - lip / 2, 0), color=col, uv='box')
    k.add('plastic', prism(rrect(w - 0.008, d - 0.008, r - 0.004, 4), 0.012, 0.002, 1).rot(x=-90), at=(0, y - lip + 0.006, 0), color=col.shade(0.96), uv='box')
    for i in range(3):
        k.add('plastic', box(w - 0.09, 0.002, 0.012, 0.001, 1), at=(0, y - lip + 0.0125, (i - 1) * d * 0.24), color=col.shade(1.02))


def _utility_cart(k: Kit, w, h, d, col) -> None:
    with k.frame(at=(0, k.y0, 0)):
        r = 0.045
        H = 0.0
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.055), 0, sz * (d / 2 - 0.075))):
                    H = plate_caster(k, r, k.r(-30, 30) + 180 if sz < 0 else k.r(-9, 9), brake=sz > 0)
        hd = 0.075          # handle beyond the trays, at the back
        td = d - hd
        zc = hd / 2
        ys = [H + 0.052, H + (h - H) * 0.52, h - 0.060]
        for i, y in enumerate(ys):
            with k.frame(at=(0, 0, zc)):
                _tray(k, w - 0.004, td, y, col.shade(1.0 if i != 1 else 0.98))
        # posts: moulded, tapered, with a groove
        for sx in (-1, 1):
            for sz in (-1, 1):
                x, z = sx * (w / 2 - 0.034), zc + sz * (td / 2 - 0.036)
                for y0, y1 in ((ys[0] - 0.045, ys[1] - 0.045), (ys[1] - 0.045, ys[2] - 0.045)):
                    k.add('plastic', box(0.040, y1 - y0, 0.046, 0.010, 2).drop('py ny'), at=(x, (y0 + y1) / 2, z), color=col.shade(0.93), grain='y')
                    k.add('plastic', box(0.012, y1 - y0 - 0.02, 0.0008), at=(x, (y0 + y1) / 2 + 0.012, z + sz * 0.0232), color=col.shade(0.5), cull=False, crevice=0)
        # moulded push handle
        y = h - 0.088
        p = fillet([(-w / 2 + 0.03, y, -d / 2 + hd + 0.02), (-w / 2 + 0.045, y, -d / 2 + 0.017), (w / 2 - 0.045, y, -d / 2 + 0.017), (w / 2 - 0.03, y, -d / 2 + hd + 0.02)], 0.04, 6)
        k.add('plastic', sweep(rrect(0.030, 0.026, 0.011, 3), p, up=(0, 1, 0)), color=col.shade(0.93))
        k.add('rubber', box(w * 0.42, 0.029, 0.033, 0.012, 3), at=(0, y, -d / 2 + 0.018), color='#17191c')
        # cargo: cleaning and care, held by a rail and a bungee
        fl = [ys[0] - 0.05 + 0.014, ys[1] - 0.05 + 0.014, ys[2] - 0.05 + 0.014]
        for i in range(4):
            binder(k, 0.062, 0.29, 0.25, (-w * 0.30 + i * 0.0655, fl[0], zc + 0.03), idx=i + k.v, lean=-7 if i == 3 else 0)
        tote(k, 0.2, 0.17, 0.26, (w * 0.24, fl[0], zc + 0.02), -4, '#c9cccb', lid=True)
        # middle: folded cloths, spray bottles
        for i in range(5):
            k.add('fabric', box(0.21, 0.024, 0.27, 0.009, 2), at=(-w * 0.18 + k.r(-0.004, 0.004), fl[1] + 0.013 + i * 0.0235, zc - 0.02), rot=(0, k.r(-3, 3), 0), color=('#e4ded0', '#b7c9c4', '#e4ded0', '#d98f72', '#e4ded0')[i])
        for i in range(3):
            _spray_bottle(k, (w * 0.10 + 0.085 * i, fl[1], zc + 0.10 - 0.05 * (i % 2)), k.r(-40, 40), ('#5fa7b8', '#d9a428', '#c25a78')[i])
        # top: clipboard, a roll, gloves; everything lower than the lip or laid flat
        with k.frame(at=(w * 0.12, fl[2], zc - 0.05), rot=(0, 9, 0)):
            k.add('birch', box(0.225, 0.004, 0.31, 0.0015, 1), at=(0, 0.002, 0), color='#b3aa9d', grain='z')
            with k.frame(at=(0, 0.0046, 0.008), rot=(-90, 0, 0)):
                k.decal('paper', 0.21, 0.2625)
            k.add('metal', box(0.10, 0.010, 0.026, 0.003, 1), at=(0, 0.008, -0.142), color='#b9bec4')
        k.add('paper', lathe([(0.019, -0.115), (0.050, -0.115), (0.050, 0.115), (0.019, 0.115)], 20, sharp=40).rot(x=90), at=(-w * 0.28, fl[2] + 0.050, zc + 0.03), color='#f2efe8')
        k.add('cardboard', cyl(0.0195, 0.231, seg=14, axis='z', caps='none').flip(), at=(-w * 0.28, fl[2] + 0.050, zc + 0.03), color=grey(1.2), cull=False)
        with k.frame(at=(0, ys[2] - 0.025, d / 2 + 0.0002)):
            text(k, 'PROPERTY OF FACILITIES', 0.012, color=col.shade(0.42), stencil=True, fit=w * 0.6)


def _spray_bottle(k: Kit, at, yaw, liquid: Col) -> None:
    with k.frame(at=at, rot=(0, yaw, 0)):
        k.add('plastic', lathe([(0, 0), (0.030, 0), (0.033, 0.005), (0.033, 0.095), (0.026, 0.122), (0.0125, 0.142), (0.0125, 0.150), (0, 0.150)], 16, sharp=35), color='#eceae2')
        k.add('gloss', cyl(0.0335, 0.055, seg=16, caps='none'), at=(0, 0.052, 0), color=liquid)
        k.add('plastic', cyl(0.0145, 0.018, seg=14), at=(0, 0.158, 0), color='#22262b')
        k.add('plastic', prism(round_poly([(-0.016, 0), (0.014, 0), (0.044, 0.018), (0.044, 0.034), (-0.030, 0.034), (-0.030, 0.022)], 0.006, 2), 0.018, 0.004, 1), at=(0, 0.166, 0), color='#22262b')
        k.add('plastic', box(0.006, 0.034, 0.010, 0.002, 1), at=(0.022, 0.158, 0), rot=(0, 0, 18), color='#b8322a')


def _bar_trolley(k: Kit, w, h, d, col) -> None:
    """Mid-century serving trolley: brass hoops, tinted glass or lacquer shelves, big spoked wheels at the back."""
    r = min(0.075, h * 0.085)
    tr = 0.0095
    with k.frame(at=(0, k.y0, 0)):
        hw_ = w / 2 - 0.015
        z0, z1 = -d / 2 + r * 1.25 + 0.002, d / 2 - r * 0.75 - 0.002
        # two side hoops
        for s in (-1, 1):
            p = fillet([(s * hw_, r * 1.3, z1), (s * hw_, h - tr, z1), (s * hw_, h - tr, z0), (s * hw_, r * 1.3, z0)], 0.13, 10)
            k.add('brass', tube(p, tr, 14, smooth=0))
        for z in (z0, z1):
            for y in (0.30 * h, ):
                k.add('brass', cyl(tr * 0.75, 2 * hw_, seg=10, axis='x', caps='none'), at=(0, y - 0.022, z))
        k.add('brass', cyl(tr, 2 * hw_, seg=12, axis='x', caps='none'), at=(0, h - tr - 0.10, z0 - 0.0))
        k.add('walnut', cyl(tr + 0.007, 2 * hw_ - 0.10, seg=16, axis='x', bevel=0.005), at=(0, h - tr - 0.10, z0), color=grey(1.35))
        for y in (0.30 * h, h * 0.74):
            # shelf: lacquered tray with a brass gallery
            sw, sd = 2 * hw_ - 2 * tr - 0.002, z1 - z0 - 0.03
            zm = (z0 + z1) / 2
            k.add('gloss' if y > h * 0.5 else 'walnut', slab(sw, 0.016, sd, corner=0.03, ease=0.004), at=(0, y, zm), color=col if y > h * 0.5 else grey(1.15), grain='z')
            ring = [(x, y + 0.036, zm - z) for x, z in rrect(sw - 0.012, sd - 0.012, 0.026, 4)]
            k.add('brass', tube(ring, 0.0036, 8, closed=True, smooth=0))
            for x, z in ((-1, -1), (0, -1), (1, -1), (-1, 1), (0, 1), (1, 1), (-1, 0), (1, 0)):
                k.add('brass', cyl(0.003, 0.03, seg=8), at=(x * (sw / 2 - 0.02 if z else sw / 2 - 0.006), y + 0.022, zm + z * (sd / 2 - 0.006)))
            for s in (-1, 1):
                for z in (z0 + 0.04, z1 - 0.04):
                    k.add('brass', box(0.014, 0.010, 0.022, 0.002, 1), at=(s * (hw_ - 0.004), y - 0.006, z))
        # wheels
        for s in (-1, 1):
            for z, R in ((z0, r * 1.25), (z1, r * 0.75)):
                with k.frame(at=(s * hw_, 0, z)):
                    k.add('rubber', tube([(0, R + (R - 0.006) * math.sin(a), (R - 0.006) * math.cos(a)) for a in np.linspace(0, TAU, 25)[:-1]], 0.006, 8, closed=True, smooth=0), color='#17181a')
                    k.add('brass', tube([(0, R + (R - 0.014) * math.sin(a), (R - 0.014) * math.cos(a)) for a in np.linspace(0, TAU, 25)[:-1]], 0.0045, 6, closed=True, smooth=0))
                    for i in range(8):
                        a = i * TAU / 8 + 0.2
                        k.add('brass', rod((0, R, 0), (0, R + (R - 0.016) * math.sin(a), (R - 0.016) * math.cos(a)), 0.0022, 6))
                    k.add('brass', cyl(0.010, 0.026, seg=12, axis='x', bevel=0.003), at=(0, R, 0))
                    k.add('brass', bar((0, R, 0), (0, max(R * 2 + 0.012, r * 1.3), 0), 0.018, 0.006, 0.002, up=(0, 0, 1)))
        # what is served: carafe, glasses, a bowl of lemons, folded napkins, a very small cake under glass
        y = h * 0.74 + 0.0085
        k.add('clear', lathe([(0, 0.002), (0.045, 0.002), (0.050, 0.012), (0.046, 0.05), (0.020, 0.105), (0.017, 0.140), (0.023, 0.160)], 20, sharp=60), at=(-w * 0.16, y, -d * 0.10), color=(0.05, 0.06, 0.06), cull=False)
        k.add('gloss', lathe([(0, 0.004), (0.043, 0.004), (0.046, 0.014), (0.042, 0.050), (0.0, 0.050)], 18, sharp=60), at=(-w * 0.16, y, -d * 0.10), color='#8a4a1c')
        for i in range(4):
            x, z = -w * 0.18 + 0.066 * (i % 2) + k.r(-0.004, 0.004), d * 0.07 + 0.072 * (i // 2)
            k.add('clear', lathe([(0, 0.004), (0.024, 0.002), (0.029, 0.008), (0.031, 0.072), (0.0295, 0.072), (0.027, 0.012), (0, 0.012)], 16, sharp=40), at=(x, y, z), color=(0.07, 0.08, 0.08), cull=False)
        cx, cz = w * 0.17, d * 0.04
        k.add('gloss', lathe([(0, 0), (0.035, 0), (0.030, 0.006), (0.010, 0.012), (0.010, 0.045), (0.030, 0.052), (0.088, 0.055), (0.090, 0.060), (0.0, 0.061)], 26, sharp=35), at=(cx, y, cz), color='#ece6d8')
        k.add('fabric', prism(arc_pts(0, 0, 0.062, 40, 340, 16) + [(0, 0)], 0.045, 0.004, 1).rot(x=-90), at=(cx, y + 0.084, cz), color='#7a4a2a', uv='box')
        k.add('gloss', prism(arc_pts(0, 0, 0.063, 40, 340, 16) + [(0, 0)], 0.008, 0.003, 1).rot(x=-90), at=(cx, y + 0.109, cz), color='#f0dfd2', uv='box')
        k.add('clear', lathe([(0.082, 0.062), (0.082, 0.120), (0.066, 0.152), (0.030, 0.168), (0, 0.172)], 24, sharp=60), at=(cx, y, cz), color=(0.04, 0.05, 0.05), cull=False)
        k.add('brass', sphere(0.010, 12, 8), at=(cx, y + 0.180, cz))
        y2 = 0.30 * h + 0.0085
        for i in range(3):
            k.add('gloss', lathe([(0, 0), (0.05, 0), (0.085, 0.014), (0.094, 0.018), (0.092, 0.020), (0.05, 0.004), (0, 0.004)], 24, sharp=40), at=(-w * 0.10, y2 + i * 0.0065, -d * 0.12), color='#ece6d8')
        for i in range(4):
            k.add('fabric', box(0.13, 0.008, 0.13, 0.003, 1), at=(w * 0.16, y2 + 0.005 + i * 0.0078, d * 0.10), rot=(0, k.r(-4, 4), 0), color='#e7dfcf')
        with k.frame(at=(-w * 0.12, y2, d * 0.13)):
            k.add('clear', lathe([(0, 0.002), (0.034, 0.002), (0.037, 0.010), (0.037, 0.12), (0.015, 0.16), (0.013, 0.20), (0.016, 0.204), (0.016, 0.21)], 18, sharp=60), color=(0.05, 0.16, 0.07), cull=False)
            k.add('paper', cyl(0.0375, 0.055, seg=18, caps='none'), at=(0, 0.062, 0), color='#efe6cf')
            text_round(k, 'WATER', 0.013, 0.0377, at=(0, 0.070, 0), yaw=20, color='#1e2b22')
            text_round(k, 'VINTAGE: TUESDAY', 0.006, 0.0377, at=(0, 0.052, 0), yaw=20, color='#1e2b22')
            k.add('cork', cyl(0.0125, 0.02, seg=12, bevel=0.002, bseg=1), at=(0, 0.216, 0))
        plate(k, 0.07, 0.018, ['FOR GUESTS'], at=(0, h * 0.74 - 0.001, z1 - 0.0148), ground='#d9b777', slot='brass', size=0.007, screws=False)


def _book_truck(k: Kit, w, h, d, col) -> None:
    """Library truck: two sloping shelves a side in painted steel ends with oak tops, spines outwards (±X)."""
    r = 0.05
    with k.frame(at=(0, k.y0, 0)):
        H = 0.0
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.075), 0, sz * (d / 2 - 0.09))):
                    H = plate_caster(k, r, k.r(-50, 50) if sz < 0 else 0, brake=sz > 0 and sx > 0, swivel=sz < 0)
        t = 0.022
        eh = h - H
        for s in (-1, 1):   # end panels with a hand hole, waisted
            o = round_poly([(-w / 2 + 0.01, 0), (w / 2 - 0.01, 0), (w / 2 - 0.004, eh * 0.45), (w * 0.34, eh), (-w * 0.34, eh), (-w / 2 + 0.004, eh * 0.45)], [0.02, 0.02, 0.10, 0.045, 0.045, 0.10], 5)
            hole = [(a, b + eh - 0.062) for a, b in rrect(0.15, 0.036, 0.017, 5)]
            k.add('paint', prism(o, t, 0.003, 2, holes=[hole]), at=(0, H, s * (d / 2 - t / 2)), color=col, uv='box', grain='y')
            k.add('oak', prism(round_poly([(-0.085, -0.026), (0.085, -0.026), (0.085, 0.026), (-0.085, 0.026)], 0.024, 5), t + 0.010, 0.004, 2, holes=[rrect(0.142, 0.030, 0.014, 5)]), at=(0, H + eh - 0.062, s * (d / 2 - t / 2)), color='#ffffff', uv='box', grain='x')
        L = d - 2 * t
        # steel base the casters bolt to, spine board and sloping shelves on both sides
        k.add('paint', box(w - 0.075, 0.024, L - 0.001, 0.002, 1), at=(0, H + 0.0125, 0), color=col.shade(0.7), grain='z')
        k.add('oak', box(0.018, eh * 0.80, L), at=(0, H + eh * 0.46, 0), grain='z')
        tiers = 2 if h > 0.8 else 1
        for j in range(tiers):
            yb = H + 0.075 + j * (eh - 0.16) / 2 * 1.02
            for s in (-1, 1):
                sd = w / 2 - 0.030 - (0.045 if j else 0.0)
                with k.frame(at=(s * 0.010, yb, 0), rot=(0, 0, -s * -11)):
                    k.add('oak', box(sd, 0.018, L - 0.001, 0.0015, 1), at=(s * sd / 2, 0, 0), grain='z')
                    # books: spines face outwards
                    with k.frame(at=(s * sd * 0.5, 0.0095, 0), rot=(0, 90 * s, 0)):
                        x = -L / 2 + 0.012
                        end = L / 2 - (0.02 if (j + (s > 0)) % 2 else L * k.r(0.10, 0.3))
                        x = book_row(k, x, end, 0, sd / 2 - 0.012, min(0.29, eh * 0.36), sd - 0.03)
                        if x < L / 2 - 0.08:   # book end and a card
                            k.add('metal', box(0.002, 0.13, 0.09, 0.0006, 1), at=(x + 0.012, 0.065, sd / 2 - 0.07), color='#8d9399')
        # returns slip on the top edge: a flat tray with a few returned books lying down
        k.add('oak', slab(w * 0.56, 0.018, L - 0.001, corner=0.0, ease=0.002), at=(0, H + eh * 0.875, 0), grain='z')
        ty = H + eh * 0.875 + 0.009
        for i in range(3):
            bw, bh, bd = 0.15 - 0.01 * i, 0.030 - 0.004 * i, 0.21 - 0.012 * i
            with k.frame(at=(k.r(-0.02, 0.02), ty, -L * 0.18), rot=(0, k.r(-14, 14), 0)):
                k.add('paper', box(bw, bh, bd, 0.0015, 1), at=(0, bh / 2, 0), color=('#2d4760', '#933e30', '#3b6b5c')[i])
                k.add('paper', plane(bd - 0.008, bh - 0.007).rot(y=90), at=(bw / 2 + 0.0003, bh / 2, 0), color='#e2dccb', cull=False, crevice=0, uv='box')
            ty += bh
        for s in (-1, 1):
            with k.frame(at=(0, H + eh * 0.34, s * d / 2), rot=(0, 0 if s > 0 else 180, 0)):
                k.add('brass', prism(rrect(0.13, 0.05, 0.003, 2), 0.002, 0.0006, 1, holes=[rrect(0.116, 0.036, 0.002, 1)]).drop('nz'), at=(0, 0, 0.001), uv='box')
                k.add('paper', plane(0.118, 0.038), at=(0, 0, 0.0006), color='#efe7d4', cull=False, crevice=0, uv='box')
                text(k, 'RETURNS', 0.0125, at=(0, 0.006, 0.0009), color='#22303f')
                text(k, 'SOME OF THEM', 0.0065, at=(0, -0.010, 0.0009), color='#22303f')


def _lab_cart(k: Kit, w, h, d, col) -> None:
    """Stainless instrument cart: round tube frame, three folded trays, instruments under a dust cover."""
    r = 0.045
    tr = 0.0125
    with k.frame(at=(0, k.y0, 0)):
        H = 0.0
        px, pz = w / 2 - 0.030, d / 2 - 0.045
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * px, 0, sz * pz)):
                    H = plate_caster(k, r, k.r(-32, 32) + 180 if sz < 0 else k.r(-9, 9), brake=sz > 0, stem=tr + 0.004)
        for sx in (-1, 1):
            k.add('chrome', tube([(sx * px, H, pz), (sx * px, h - 0.05, pz)], tr, 14, smooth=0), color=C.steel)
            k.add('chrome', tube(fillet([(sx * px, H, -pz), (sx * px, h - tr, -pz), (sx * px, h - tr, -d / 2 + tr), ], 0.03, 5), tr, 14, smooth=0), color=C.steel)
        k.add('chrome', cyl(tr, 2 * px, seg=14, axis='x', caps='none'), at=(0, h - tr, -d / 2 + tr), color=C.steel)
        k.add('rubber', cyl(tr + 0.005, 2 * px * 0.6, seg=16, axis='x', bevel=0.004), at=(0, h - tr, -d / 2 + tr), color=col)
        ys = [H + 0.05, H + (h - H) * 0.46, h - 0.06]
        for i, y in enumerate(ys):
            k.add('metal', prism(rrect(w - 0.050, d - 0.085, 0.012, 3), 0.0025).rot(x=-90), at=(0, y, 0), color='#c9ced2', uv='box', grain='z')
            o = [(x, y + 0.012, -z) for x, z in rrect(w - 0.050, d - 0.085, 0.012, 3)]
            k.add('metal', sweep(rrect(0.003, 0.030, 0.001, 1), o, closed=True), color='#d3d8dc')
            for sx in (-1, 1):
                for sz in (-1, 1):
                    k.add('metal', cyl(tr + 0.004, 0.026, seg=14, bevel=0.002, bseg=1), at=(sx * px, y + 0.010, sz * pz), color='#aab0b6')
        # top: tray of instruments, centrifuge-ish box, sealed samples
        y = ys[2] + 0.0015
        k.add('gloss', box(0.21, 0.004, 0.30, 0.0015, 1), at=(-w * 0.14, y + 0.002, d * 0.06), color='#2f7a70')
        for i in range(6):
            k.add('chrome', bar((-w * 0.14 - 0.07 + i * 0.026, y + 0.006, d * 0.06 - 0.09), (-w * 0.14 - 0.07 + i * 0.026 + k.r(-0.004, 0.004), y + 0.006, d * 0.06 + 0.10 - 0.012 * i), 0.006, 0.003, 0.001), color=C.steel)
        y = ys[1] + 0.0015
        with k.frame(at=(-w * 0.10, y, 0.0)):
            k.add('plastic', prism(rrect(0.28, 0.36, 0.03, 4), 0.17, 0.012, 3).rot(x=-90), at=(0, 0.095, 0), color='#e4e6e4', uv='box')
            for sx in (-1, 1):
                for sz in (-1, 1):
                    k.add('rubber', cyl(0.012, 0.012, seg=10), at=(sx * 0.11, 0.006, sz * 0.15), color='#17191c')
            k.add('clear', sphere(0.115, 22, 6, 0, 90).scale(1, 0.35, 1), at=(0, 0.178, -0.03), color=(0.10, 0.12, 0.12), cull=False)
            k.add('plastic', disc(0.105, 22), at=(0, 0.1815, -0.03), color='#2b3036', cull=False, uv='box')
            for i in range(8):
                a = i * TAU / 8
                k.add('gloss', cyl(0.010, 0.016, 0.008, 8), at=(0.07 * math.cos(a), 0.188, -0.03 + 0.07 * math.sin(a)), color=('#b8322a', '#dfa728', '#2f7a70', '#e4e6e4')[i % 4])
            with k.frame(at=(0, 0.10, 0.18)):
                k.decal('lcd0', 0.10, 0.0375, at=(-0.03, 0.012, 0.0004))
                k.add('glow', disc(0.004, 8, axis='z'), at=(0.06, 0.02, 0.0006), color=(0.3, 2.4, 0.6), cull=False)
                k.add('plastic', cyl(0.013, 0.012, seg=14, axis='z', bevel=0.002, bseg=1), at=(0.06, -0.012, 0.006), color='#3a4047')
                text(k, 'SPINS NEWS', 0.010, at=(-0.03, -0.022, 0.0004), color='#3a4047')
        y = ys[0] + 0.0015
        k.add('plastic', box(0.20, 0.15, 0.30, 0.012, 2), at=(-w * 0.16, y + 0.075, 0.0), color=YELLOW)
        k.add('plastic', box(0.21, 0.03, 0.31, 0.010, 2), at=(-w * 0.16, y + 0.155, 0.0), color='#b8322a')
        with k.frame(at=(-w * 0.16, y + 0.08, 0.1502)):
            text(k, 'SHARP', 0.022, at=(0, 0.014, 0), color='#1b1d20')
            text(k, 'COMMENTS', 0.015, at=(0, -0.016, 0), color='#1b1d20')
        for i in range(3):
            k.add('clear', lathe([(0, 0.002), (0.036, 0.002), (0.040, 0.010), (0.040, 0.11), (0.018, 0.145), (0.018, 0.17)], 18, sharp=50), at=(w * 0.22, y, -d * 0.22 + i * 0.10), color=((0.02, 0.10, 0.12), (0.16, 0.08, 0.02), (0.05, 0.12, 0.05))[i], cull=False)
            k.add('gloss', lathe([(0, 0.006), (0.036, 0.006), (0.037, 0.012), (0.037, 0.075), (0, 0.075)], 16, sharp=40), at=(w * 0.22, y, -d * 0.22 + i * 0.10), color=('#3f8fa3', '#c27a24', '#4f8a5a')[i])
            k.add('plastic', cyl(0.021, 0.022, seg=16, bevel=0.002, bseg=1), at=(w * 0.22, y + 0.178, -d * 0.22 + i * 0.10), color='#22262b')


@kind('trolley', budget=14000)
def trolley(k: Kit) -> None:
    """0 = platform trolley, strapped load · 1 = moulded three-tray housekeeping cart · 2 = brass serving trolley ·
    3 = library book truck · 4 = stainless instrument cart. Handle at the back (−Z).
    `color` = handle and strap (0), body (1), lacquered shelf (2), end panels (3), grip (4)."""
    st = k.v % 5
    col = k.accent('#c4502f', '#3d5a5e', '#1f4a44', '#2f5146', '#2f7a70')
    [_platform_trolley, _utility_cart, _bar_trolley, _book_truck, _lab_cart][st](k, k.w, k.h, k.d, col)


# ───────────────────────────── bins ─────────────────────────────

def _paper_ball(k: Kit, r, at, seed) -> None:
    """Crumpled sheet: a ball squeezed by a dozen random planes, creased all over."""
    rng = np.random.default_rng(seed * 7 + 11)
    g = sphere(r, 15, 10)
    v = g.v.copy()
    for _ in range(20):
        n = rng.normal(size=3)
        n /= np.linalg.norm(n)
        o = r * rng.uniform(0.62, 0.95)
        s = v @ n - o
        v -= np.outer(np.maximum(s, 0) * rng.uniform(0.9, 1.7), n)
    g = Geo(v, lt=g.lt, lv=g.lv).noise(r * 0.22, 3.2 / r, seed)
    k.add('paper', Geo(g.v, lt=g.lt, lv=g.lv, sharp=16), at=at, rot=(k.r(0, 360), k.r(0, 360), 0), color=('#efece3', '#efe9d2', '#dfe7ec')[seed % 3 if seed % 4 == 1 else 0], uv='box', crevice=0.8)


def _liner(k: Kit, r, y, drop, color: Col = '#1a1c1f', seed=0, squash=1.0, taper=0.0) -> None:
    """Bin bag folded over a round rim: gathered skirt outside, the mouth falling inside. `taper` = how much the wall
    of the bin draws in per metre of depth."""
    n = 40
    rows = []
    for f, yy, amp, inn in ((1.030, y - drop, 0.0050, 0), (1.028, y - drop * 0.6, 0.0030, 0), (1.020, y - drop * 0.15, 0.0014, 0), (1.008, y + 0.003, 0.0010, 0), (0.985, y + 0.005, 0.0012, 1), (0.955, y - 0.003, 0.0016, 1), (0.93, y - 0.05, 0.0030, 1), (0.90, y - 0.13, 0.0036, 1)):
        row = []
        for i in range(n):
            t = i / n * TAU
            a = amp * (0.62 * math.sin(7 * t + seed) + 0.38 * math.sin(17 * t + 2 * seed + yy * 40))
            q = r * f - taper * (y - yy) * inn + (a if not inn else -abs(a) * 1.4) + (0.0035 if yy < y - 0.02 and not inn else 0)
            dy = amp * 1.6 * math.sin(5 * t + seed) if yy == y - drop else 0.0
            row.append((q * math.sin(t), yy + dy, q * math.cos(t) * squash))
        rows.append(row)
    R = np.array(rows)
    R = np.concatenate([R, R[:, :1]], axis=1)
    k.add('plastic', sheet(R, sharp=50), color=color, cull=False, uv='box', crevice=0.7)


def _wrap_label(k: Kit, r, y, w, h, slope, color: Col = '#ece6d6', lift=0.0012, yaw=0.0) -> None:
    """Paper label that follows a tapering round wall (radius r at y, widening by `slope` per metre)."""
    a = np.linspace(-w / 2 / r, w / 2 / r, 7) + yaw * DEG
    k.add('paper', sheet(np.array([[((r + slope * dy + lift) * math.sin(q), y + dy, (r + slope * dy + lift) * math.cos(q)) for q in a] for dy in (-h / 2, h / 2)]), sharp=80), color=color, cull=False, uv='box', crevice=0)


@kind('trashBin', budget=6000)
def trash_bin(k: Kit) -> None:
    """0 = moulded office bin with a liner (a low, wide one becomes a bucket with a bail) · 1 = perforated steel basket ·
    2 = pedal bin · 3 = walnut and brass lobby bin · 4 = recycling station with three openings · 5 = ribbed galvanised
    dustbin. `color` = body (0, 1, 2, 5), upper band (3), lids (4)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 6
    col = k.accent('#4c5661', '#2a2d32', '#d8d5cc', '#1c1e21', '#3f7f86', '#ffffff')
    r = min(w, d) / 2 - 0.004
    with k.frame(at=(0, k.y0, 0)):
        if st == 0 and h < w * 1.12:
            _bucket(k, r, h, col)
        elif st == 0:
            pr = [(0, 0.004), (r * 0.70, 0.004), (r * 0.72, 0), (r * 0.76, 0.002), (r * 0.775, 0.012), (r * 0.93, h - 0.045), (r * 0.955, h - 0.040), (r * 0.965, h - 0.012), (r * 0.985, h - 0.008), (r * 0.99, h - 0.003), (r * 0.975, h)]
            k.add('plastic', lathe(pr, 32, sharp=35), color=col, uv='box')
            for i in range(24):   # moulded flutes on the lower body
                a = i / 24 * TAU
                f = lambda y: r * (0.775 + 0.155 * (y - 0.012) / (h - 0.057))
                y0, y1 = 0.05, h * 0.62
                k.add('plastic', bar((f(y0) * math.sin(a), y0, f(y0) * math.cos(a)), (f(y1) * math.sin(a), y1, f(y1) * math.cos(a)), 0.012, 0.004, 0.0015, up=(math.sin(a), 0, math.cos(a)), seg=1), color=col.shade(0.97), uv='box', crevice=0.4)
            _liner(k, r * 1.0, h - 0.003, 0.05, seed=k.v, taper=r * 0.155 / (h - 0.057))
            for i, (x, y, z) in enumerate(((0.060, 0.062, 0.035), (-0.052, 0.058, 0.050), (0.0, 0.052, -0.062), (0.010, 0.030, 0.012))):
                _paper_ball(k, 0.036 + 0.006 * (i % 2), (x * r / 0.17, h - y, z * r / 0.17), i + k.v)
            k.add('plastic', disc(r * 0.88, 20), at=(0, h - 0.115, 0), color='#0d0e10', cull=False, crevice=0, uv='box')
            sl = r * 0.155 / (h - 0.057)
            wr = lambda y: r * 0.775 + sl * (y - 0.012)
            yl = h * 0.76
            _wrap_label(k, wr(yl), yl, 0.115, 0.050, sl)
            text_round(k, 'IDEAS', 0.0185, wr(yl + 0.007) + 0.0015, at=(0, yl + 0.007, 0), color='#1e2a3a', weight=0.19)
            text_round(k, 'EMPTIED QUARTERLY', 0.0065, wr(yl - 0.013) + 0.0015, at=(0, yl - 0.013, 0), color='#1e2a3a')
        elif st == 1:
            y0, y1 = 0.022, h - 0.010
            r0, r1 = r * 0.80, r * 0.965
            k.add('perf', lathe([(r0, y0), (r1, y1)], 32, sharp=60), color=col, cull=False, crevice=0.4)
            k.add('perf', lathe([(r1 - 0.0012, y1), (r0 - 0.0012, y0)], 32, sharp=60), color=col.shade(0.7), cull=False, crevice=0.4)
            k.add('paint', lathe([(r0 * 0.96, 0), (r0 + 0.004, 0), (r0 + 0.004, y0 + 0.010), (r0 - 0.002, y0 + 0.010)], 32, sharp=35), color=col)
            k.add('paint', disc(r0, 26), at=(0, 0.012, 0), color=col.shade(0.6), cull=False, uv='box')
            k.add('paint', torus(r1, 0.0055, 36, 8), at=(0, y1 + 0.003, 0), color=col)
            # inner liner, two thirds full
            n = 26
            rows = [[((r0 + (r1 - r0) * q) * 0.965 * (1 + 0.012 * math.sin(i * 2.1 + q * 9)) * math.sin(i / n * TAU), y0 + (y1 - y0) * q, (r0 + (r1 - r0) * q) * 0.965 * (1 + 0.012 * math.sin(i * 2.1 + q * 9)) * math.cos(i / n * TAU)) for i in range(n + 1)] for q in (0.02, 0.3, 0.6, 0.9)]
            k.add('plastic', sheet(np.array(rows), sharp=70), color='#e6e3da', cull=False, uv='box')
            k.add('plastic', sheet((np.array(rows) * (0.996, 1, 0.996))[::-1], sharp=70), color='#cfccc3', cull=False, uv='box')
            k.add('plastic', disc(r1 * 0.93, 22), at=(0, h * 0.66, 0), color='#8e8b83', cull=False, uv='box', crevice=0)
            for i in range(5):
                a = i * 2.4
                _paper_ball(k, 0.04, (math.cos(a) * r * 0.42, h * 0.70 + 0.012 * (i % 2), math.sin(a) * r * 0.42), i + k.v)
            # the one that missed the brief: a rolled-up plan
            k.add('paper', cyl(0.016, h * 0.42, seg=14, caps='none'), at=(r * 0.40, h * 0.86, -r * 0.30), rot=(12, 20, -14), color='#e9eef2', cull=False)
            k.overflow[2] = h * 0.12
        elif st == 2:
            y0 = 0.03
            ly = h - min(0.10, h * 0.17)
            k.add('plastic', lathe([(0, 0), (r * 0.90, 0), (r * 0.955, 0.004), (r * 0.965, 0.028), (r * 0.93, y0 + 0.004)], 32, sharp=35), color='#1b1d20')
            k.add('paint', lathe([(r * 0.92, y0), (r * 0.945, y0 + 0.004), (r * 0.945, ly - 0.008), (r * 0.93, ly)], 36, sharp=35), color=col)
            k.add('rubber', lathe([(r * 0.915, ly - 0.004), (r * 0.95, ly - 0.002), (r * 0.95, ly + 0.006), (r * 0.91, ly + 0.008)], 36, sharp=35), color='#1b1d20')
            H = h - ly
            dome = [(r * 0.965, ly + 0.006), (r * 0.972, ly + 0.016), (r * 0.95, ly + 0.030)] + [(r * 0.95 * math.cos(a), ly + 0.030 + (H - 0.031) * math.sin(a)) for a in np.linspace(0.12, math.pi / 2, 7)]
            dome[-1] = (0, h - 0.001)
            k.add('metal', lathe(dome, 36, sharp=40), color='#c9ced2')
            k.add('plastic', box(0.09, 0.05, 0.024, 0.006, 2), at=(0, ly - 0.004, -r * 0.955), color='#1b1d20')
            # pedal through a slot in the base
            k.add('metal', prism(round_poly([(-0.042, 0), (0.042, 0), (0.034, 0.052), (-0.034, 0.052)], [0, 0, 0.012, 0.012], 4), 0.004, 0.0012, 1).rot(x=90), at=(0, 0.018, r * 0.90 + 0.0), color='#b9bec4', uv='box')
            k.add('rubber', box(0.052, 0.004, 0.026, 0.0015, 1), at=(0, 0.0215, r * 0.90 + 0.034), color='#17191c')
            k.overflow[4] = 0.05
            text_round(k, 'PLEASE BIN RESPONSIBILITY RESPONSIBLY', 0.010, r * 0.945, at=(0, ly - 0.055, 0), color=col.shade(0.35), fit=r * 1.5)
            pts = catmull([(-0.075, ly - 0.03, -r * 0.93), (-0.105, ly - 0.09, -r * 0.86), (0.0, ly - 0.125, -r * 0.99), (0.105, ly - 0.09, -r * 0.86), (0.075, ly - 0.03, -r * 0.93)], 5)
            k.add('metal', tube(pts, 0.0035, 7, smooth=0), color='#9aa0a6')
        elif st == 3:
            _lobby_bin(k, w, h, d, col)
        elif st == 4:
            _recycling(k, w, h, d, col)
        else:
            _dustbin(k, r, h, col)


def _bucket(k: Kit, r, h, col) -> None:
    H = h - 0.004
    pr = [(0, 0.006), (r * 0.66, 0.006), (r * 0.68, 0), (r * 0.72, 0.002), (r * 0.735, 0.014), (r * 0.90, H - 0.05), (r * 0.905, H - 0.048), (r * 0.925, H - 0.044), (r * 0.935, H - 0.012), (r * 0.975, H - 0.010), (r * 0.99, H - 0.004), (r * 0.975, H), (r * 0.925, H), (r * 0.895, H - 0.05), (r * 0.71, 0.016), (0, 0.016)]
    k.add('plastic', lathe(pr, 32, sharp=35), color=col, uv='box')
    for y, f in ((H * 0.42, 0.80), (H * 0.46, 0.807)):
        k.add('plastic', torus(r * f + 0.002, 0.0025, 32, 5), at=(0, y, 0), color=col.shade(0.95))
    for s in (-1, 1):
        with k.frame(at=(s * r * 0.925, H - 0.03, 0), rot=(0, 90 * s, 0)):
            k.add('plastic', prism(round_poly([(-0.022, -0.026), (0.022, -0.026), (0.022, 0.012), (-0.022, 0.012)], 0.008, 3), 0.010, 0.002, 1), at=(0, 0, 0.002), color=col.shade(0.92), uv='box')
    R = r * 0.94
    a = [(R * math.cos(t), H - 0.032 - 0.02 * math.sin(t) + 0.0, R * 1.005 * math.sin(t)) for t in np.linspace(0, math.pi, 17)]
    k.add('metal', tube(a, 0.0028, 7, smooth=0), color='#b4bac0')
    k.add('plastic', tube(a[6:11], 0.009, 9, smooth=0), color='#1b1d20')
    # scale moulded on the front, dirty water inside
    wall = lambda y: r * (0.735 + 0.165 * (y - 0.014) / (H - 0.064))
    for i in range(3):
        y = H * (0.2 + 0.15 * i)
        k.add('plastic', plane(0.034 if i % 2 == 0 else 0.022, 0.003), at=(0.0, y, wall(y) + 0.0008), rot=(math.atan2(r * 0.165, H) / DEG, 0, 0), color='#cfd3d6', cull=False, crevice=0, uv='box')
    text_round(k, 'EFFORT', 0.020, wall(H * 0.66) + 0.0014, at=(0, H * 0.66, 0), color='#cfd3d6', weight=0.19)
    k.add('gloss', disc(r * 0.82, 26), at=(0, H * 0.55, 0), color='#3b4644', cull=False, uv='box')


def _lobby_bin(k: Kit, w, h, d, col) -> None:
    """Tapered walnut staves between brass hoops, a painted collar with a slot, sand tray on top."""
    r = min(w, d) / 2 - 0.004
    n = 20
    y0, y1 = 0.035, h - 0.13
    k.add('plastic', lathe([(0, 0), (r * 0.80, 0), (r * 0.80, y0 + 0.01), (0, y0 + 0.01)], 28, sharp=35), color='#121315')
    k.add('plastic', lathe([(r * 0.90, y0), (r * 0.93, y1)], 28), color='#0f0c0a')
    for i in range(n):
        a = i / n * 360
        ww0, ww1 = 2 * r * 0.925 * math.tan(math.pi / n) - 0.003, 2 * r * 0.965 * math.tan(math.pi / n) - 0.003
        g = loft([[(-ww / 2, y, rr), (ww / 2, y, rr), (ww / 2 * 0.99, y, rr - 0.012), (-ww / 2 * 0.99, y, rr - 0.012)][::-1] for y, rr, ww in ((y0, r * 0.925, ww0), (y1, r * 0.965, ww1))], sharp=40).bevel(0.0014, 1)
        fn, fa = g.face_normals()
        g = g.flip() if (fn * (g.v[g.lv[g.ls]] - g.v.mean(0))).sum(1) @ fa < 0 else g
        k.add('walnut', g, rot=(0, a, 0), color=grey(k.r(0.95, 1.5)), grain='y', uv='box', uvo=(k.r(0, 4), k.r(0, 4)))
    for y, f in ((y0 + 0.05, 0.93), (y1 - 0.05, 0.968)):
        k.add('brass', lathe([(r * f, y - 0.011), (r * f + 0.0025, y - 0.010), (r * f + 0.0025, y + 0.010), (r * f, y + 0.011)], 40, sharp=35))
    k.add('paint', lathe([(r * 0.93, y1 + 0.004), (r * 0.955, y1 + 0.006), (r * 0.955, h - 0.028), (r * 0.93, h - 0.026)], 40, sharp=35), color=col)
    for a in (0, 180):
        with k.frame(rot=(0, a, 0)):
            lw, lh = r * 1.0, 0.042
            yc = (y1 + h) / 2 - 0.012
            m = 9
            arc = [(lw / 2 * t / (r * 0.955)) for t in np.linspace(-1, 1, m)]
            R = r * 0.9562
            P = np.array([[(R * math.sin(q), yy, R * math.cos(q)) for q in arc] for yy in (yc - lh / 2, yc + lh / 2)])
            k.add('plastic', sheet(P, sharp=80), color='#050505', cull=False, crevice=0, uv='box')
            for yy in (yc - lh / 2, yc + lh / 2):
                k.add('brass', tube([(R * math.sin(q), yy, R * math.cos(q)) for q in arc], 0.0028, 6, smooth=0))
            for q in (arc[0], arc[-1]):
                k.add('brass', rod((R * math.sin(q), yc - lh / 2 - 0.002, R * math.cos(q)), (R * math.sin(q), yc + lh / 2 + 0.002, R * math.cos(q)), 0.0028, 6))
    k.add('brass', lathe([(r * 0.93, h - 0.030), (r * 0.985, h - 0.026), (r * 0.99, h - 0.006), (r * 0.975, h), (r * 0.90, h), (r * 0.835, h - 0.008), (r * 0.83, h - 0.018), (0, h - 0.018)], 40, sharp=35))
    # raked white sand, one intruder
    m = 11
    for i in range(m):
        z = (i - (m - 1) / 2) * r * 1.66 / m
        L = 2 * math.sqrt(max(1e-4, (r * 0.862) ** 2 - z * z))
        k.add('concrete', prism([(-0.5 * r * 1.66 / m, 0), (0, 0.004), (0.5 * r * 1.66 / m, 0)], L, 0).rot(y=90), at=(0, h - 0.0165, z), color=grey(2.1), cull=False, uv='box')
    with k.frame(at=(r * 0.22, h - 0.004, r * 0.10), rot=(14, 40, 0)):
        k.add('paint', cyl(0.0036, 0.05, seg=6, axis='x'), color=C.mustard)


def _recycling(k: Kit, w, h, d, col) -> None:
    n = 3 if w >= 0.55 else 1 if w < 0.3 else 2
    names = (('PAPER', '#2b5f94', 'slot'), ('PLASTIC', '#d9a428', 'round'), ('REGRETS', '#3a4047', 'open'))
    top = min(0.16, h * 0.24)
    k.add('plastic', box(w - 0.03, 0.04, d - 0.03).drop('py'), at=(0, 0.02, 0), color='#141517')
    body = h - 0.04 - 0.002
    k.add('birch', box(w - 0.006, body - top, d - 0.032, 0.003, 2), at=(0, 0.04 + (body - top) / 2, -0.013), grain='x', color='#e6e2da')
    k.add('paint', box(w, 0.022, d, 0.004, 2), at=(0, h - 0.011, 0), color=col.shade(0.96))
    cw = w / n
    k.add('plastic', box(w - 0.02, top, d - 0.03), at=(0, h - 0.02 - top / 2, -0.008), color='#0a0b0c')
    for i in range(n):
        nm, cc, kind_ = names[i if n == 3 else (i * 2 if n == 2 else 0)]
        x = -w / 2 + cw * (i + 0.5)
        fw, fh = cw - 0.004, body - top - 0.012
        zf = d / 2 - 0.009
        with k.frame(at=(x, 0.046 + fh / 2, zf - 0.009)):
            k.add('birch', box(fw - 0.004, fh, 0.018, 0.0016, 2), grain='y', color=lin('#eeeae3').shade(k.r(0.94, 1.02)), uvo=(0.3 * i, 0.4))
            with k.frame(at=(0, fh / 2 - 0.05, 0.009)):
                s = min(0.030, fw * 0.12)
                text(k, nm, s, color=cc if cc != '#d9a428' else '#8f6410', fit=fw * 0.78, weight=0.2, slot='paint')
                text(k, ('YES, THIS ONE', 'MOSTLY FEELINGS', 'NO RETURNS')[i if n == 3 else i * 2], s * 0.36, at=(0, -s * 0.95, 0), color='#3a3f46', fit=fw * 0.78)
            k.add('plastic', prism(rrect(min(0.09, fw * 0.5), 0.014, 0.006, 3), 0.0006).drop('nz'), at=(0, -fh / 2 + 0.028, 0.0093), color='#120e0a', cull=False, crevice=0, uv='box')
        # coloured throat with its own opening
        with k.frame(at=(x, h - 0.0145 - top / 2, zf - 0.006)):
            pw, ph = cw - 0.006, top - 0.021
            hole = rrect(pw * 0.68, 0.030, 0.012, 3) if kind_ == 'slot' else ellipse(min(pw, ph) * 0.78, min(pw, ph) * 0.78, 28) if kind_ == 'round' else rrect(pw * 0.62, ph * 0.62, 0.02, 4)
            k.add('paint', prism(rrect(pw, ph, 0.004, 2), 0.012, 0.0015, 1, holes=[hole]), color=cc if n > 1 else col, uv='box')


def _dustbin(k: Kit, r, h, col) -> None:
    """Corrugated galvanised dustbin, lid slightly skewed, dents."""
    R = r * 0.94
    lh = min(0.085, h * 0.15)
    H = h - lh
    n = 44
    rows = []
    ys = [0.012, 0.05, 0.075, H - 0.09, H - 0.065, H - 0.03, H - 0.004]
    amp = [0.0, 0.0, 0.0085, 0.0085, 0.0, 0.0, 0.0]
    dent = k.r(0, TAU)
    for y, a_ in zip(ys, amp):
        base = R * (0.86 + 0.10 * y / H)
        row = []
        for i in range(n + 1):
            t = i / n * TAU
            q = base + a_ * (1 if i % 2 else -1)
            q -= 0.010 * math.exp(-((((t - dent + math.pi) % TAU) - math.pi) / 0.35) ** 2) * math.exp(-((y - H * 0.7) / 0.12) ** 2)
            row.append((q * math.sin(t), y, q * math.cos(t)))
        rows.append(row)
    k.add('steel', sheet(np.array(rows), sharp=28), color=col, uv='box', cull=False)
    k.add('steel', torus(R * 0.962, 0.005, 36, 7), at=(0, H - 0.003, 0), color=col)
    k.add('steel', lathe([(0, 0.012), (R * 0.84, 0.012), (R * 0.865, 0.0), (R * 0.88, 0.004), (R * 0.872, 0.018)], 36, sharp=35), color=col.shade(0.9))
    for y in (0.05, H - 0.045):
        k.add('steel', torus(R * (0.86 + 0.10 * y / H) + 0.001, 0.0045, 36, 6), at=(0, y, 0), color=col.shade(0.95))
    for s in (-1, 1):
        with k.frame(at=(s * R * 0.945, H - 0.115, 0), rot=(0, 90 * s, 0)):
            for q in (-1, 1):
                k.add('metal', box(0.022, 0.034, 0.004, 0.001, 1), at=(q * 0.055, 0.0, 0.004), color='#9aa0a6')
            k.add('metal', tube(fillet([(-0.055, 0, 0.008), (-0.055, -0.045, 0.016), (0.055, -0.045, 0.016), (0.055, 0, 0.008)], 0.02, 4), 0.004, 7, smooth=0), color='#9aa0a6')
    with k.frame(at=(0.004, H - 0.004, -0.004), rot=(k.r(-1.5, 1.5), 0, k.r(1.0, 2.4))):
        k.add('steel', lathe([(R * 1.0, -0.018), (R * 1.012, -0.016), (R * 1.012, 0.004), (R * 0.95, 0.012), (R * 0.90, 0.018), (R * 0.55, lh * 0.55), (R * 0.2, lh * 0.66), (0, lh * 0.66)], 36, sharp=25), color=col, cull=False)
        k.add('metal', tube(fillet([(-0.055, lh * 0.60, 0), (-0.045, lh * 0.96, 0), (0.045, lh * 0.96, 0), (0.055, lh * 0.60, 0)], 0.014, 4), 0.0048, 8, smooth=0), color='#9aa0a6')
    text_round(k, 'SCOPE', 0.05, R * 0.925, at=(0, H * 0.5, 0), color='#2a2d31', stencil=True, lift=0.0105)


# ───────────────────────────── fire extinguishers ─────────────────────────────

def _ext_body(k: Kit, r, H, col, *, label=True, shoulder=0.05, seg=30) -> float:
    """Pressed steel cylinder on y = 0 with a neck; returns the y of the neck top."""
    sh = min(shoulder, H * 0.18)
    pr = [(0, 0.012), (r * 0.80, 0.012), (r * 0.86, 0.0), (r * 0.93, 0.0), (r * 0.96, 0.010), (r * 0.985, 0.016), (r, 0.026), (r, H - sh)]
    pr += [(r * math.cos(a) * (1 - 0.0) + 0.0, H - sh + sh * math.sin(a)) for a in np.linspace(0.18, 1.18, 6)]
    pr += [(0.021, H + 0.002), (0.018, H + 0.004), (0.018, H + 0.016), (0, H + 0.016)]
    k.add('paint', lathe(pr, seg, sharp=32), color=col, uv='box')
    k.add('plastic', lathe([(r * 0.93, 0.0), (r * 1.012, 0.0), (r * 1.018, 0.006), (r * 1.012, 0.030), (r * 0.99, 0.034)], seg, sharp=35), color='#191b1e')
    return H + 0.016


def _ext_label(k: Kit, r, y, hh) -> None:
    """Wrapped instruction label: header, three little pictures of a person getting it wrong, small print."""
    n = 12
    a = np.linspace(-68, 68, n + 1) * DEG
    ring = lambda yy, l: [((r + l) * math.sin(q), yy, (r + l) * math.cos(q)) for q in a]
    k.add('paper', sheet(np.array([ring(y - hh / 2, 0.0008), ring(y + hh / 2, 0.0008)]), sharp=80), color='#f1ece0', uv='box', cull=False, crevice=0)
    k.add('paint', sheet(np.array([ring(y + hh * 0.26, 0.0012), ring(y + hh / 2, 0.0012)]), sharp=80), color='#b3261c', uv='box', cull=False, crevice=0)
    text_round(k, 'FIRE. PROBABLY.', hh * 0.12, r, at=(0, y + hh * 0.385, 0), color='#ffffff', lift=0.0017, fit=r * 2.0, weight=0.2)
    text_round(k, '1 PULL PIN   2 AIM   3 BLAME', hh * 0.050, r, at=(0, y + hh * 0.17, 0), color='#22262b', lift=0.0014, fit=r * 2.1)

    def bend(g, l):
        return g.deform(lambda p: np.stack([np.sin(p[:, 0] / r) * (r + l), p[:, 1] + y, np.cos(p[:, 0] / r) * (r + l)], 1)).shade(60)
    s = hh * 0.30
    for i in range(3):
        cx = (i - 1) * s * 1.25
        fr = join([plane(s * 0.04, s * 1.06).move(cx + e * s * 0.51, -hh * 0.07, 0) for e in (-1, 1)] + [plane(s * 0.98, s * 0.04, 4).move(cx, -hh * 0.07 + e * s * 0.51, 0) for e in (-1, 1)])
        k.add('paint', bend(fr, 0.0014), color='#22262b', uv='box', cull=False, crevice=0)
        cy = -hh * 0.07
        head = [(cx - s * 0.18 + s * 0.085 * math.cos(e * TAU / 8), cy + s * 0.24 + s * 0.085 * math.sin(e * TAU / 8), 0) for e in range(8)]
        body = [(-0.27, -0.36), (-0.21, -0.36), (-0.18, -0.12), (-0.15, -0.36), (-0.09, -0.36), (-0.09, 0.12), (-0.27, 0.12)]
        k.add('paint', bend(Geo(head, [list(range(8))]), 0.0014), color='#22262b', uv='box', cull=False, crevice=0)
        k.add('paint', bend(Geo([(cx + a_ * s, cy + b_ * s, 0) for a_, b_ in body], [(0, 1, 2, 6), (2, 5, 6), (2, 3, 4, 5)]), 0.0014), color='#22262b', uv='box', cull=False, crevice=0)
        arm = [[(-0.10, 0.10), (0.14, 0.02), (0.14, -0.05), (-0.10, 0.03)], [(-0.10, 0.10), (0.18, 0.10), (0.18, 0.03), (-0.10, 0.03)], [(-0.10, 0.10), (0.20, 0.26), (0.24, 0.20), (-0.10, 0.02)]][i]
        k.add('paint', bend(Geo([(cx + a_ * s, cy + b_ * s, 0) for a_, b_ in arm], [(0, 3, 2, 1)]), 0.0014), color='#22262b', uv='box', cull=False, crevice=0)
        if i < 2:
            can = [(0.14, -0.30), (0.30, -0.30), (0.30, 0.06), (0.14, 0.06)]
            k.add('paint', bend(Geo([(cx + a_ * s, cy + b_ * s, 0) for a_, b_ in can], [(0, 1, 2, 3)]), 0.0014), color='#b3261c', uv='box', cull=False, crevice=0)
        else:   # somebody to point at
            h2 = [(cx + s * 0.32 + s * 0.075 * math.cos(e * TAU / 8), cy + s * 0.10 + s * 0.075 * math.sin(e * TAU / 8), 0) for e in range(8)]
            k.add('paint', bend(Geo(h2, [list(range(8))]), 0.0014), color='#b3261c', uv='box', cull=False, crevice=0)
            k.add('paint', bend(Geo([(cx + a_ * s, cy + b_ * s, 0) for a_, b_ in [(0.25, -0.36), (0.39, -0.36), (0.39, 0.0), (0.25, 0.0)]], [(0, 1, 2, 3)]), 0.0014), color='#b3261c', uv='box', cull=False, crevice=0)
    for i in range(3):
        k.add('paint', bend(plane(r * (1.9 - 0.3 * i), hh * 0.012, 12).move(0, -hh * (0.32 + 0.045 * i), 0), 0.0016), color='#8c8a83', uv='box', cull=False, crevice=0)


def _ext_valve(k: Kit, y, *, gauge=True, brass=False) -> None:
    """Squeeze valve standing on the neck at height y: levers point to −X, outlet to +X."""
    m = 'brass' if brass else 'metal'
    c = '#ffffff' if brass else '#b9bec4'
    k.add(m, cyl(0.0175, 0.016, seg=16, bevel=0.002, bseg=1), at=(0, y + 0.006, 0), color=c)
    k.add(m, box(0.030, 0.040, 0.026, 0.004, 2), at=(0, y + 0.030, 0), color=c)
    k.add(m, cyl(0.0095, 0.032, seg=12, axis='x', bevel=0.0015, bseg=1), at=(0.024, y + 0.026, 0), color=c)
    for yy, a, L in ((0.048, 5, 0.098), (0.068, -11, 0.106)):   # carrying handle, operating lever
        with k.frame(at=(0.012, y + yy, 0), rot=(0, 0, a)):
            o = round_poly([(-L, -0.004), (-L * 0.92, -0.012), (0.008, -0.006), (0.010, 0.006), (-L * 0.9, 0.0), (-L, 0.004)], [0.003, 0.004, 0.004, 0.004, 0.006, 0.003], 2)
            k.add('paint', prism(o, 0.022, 0.003, 1), color='#17191c' if yy < 0.06 else '#a92a20', uv='box')
    for s in (-1, 1):   # cheeks that carry both pivots
        k.add(m, prism(round_poly([(-0.012, 0.030), (0.016, 0.030), (0.018, 0.070), (0.010, 0.080), (-0.004, 0.074)], 0.005, 2), 0.0035, 0.0008, 1), at=(0.002, y, s * 0.0135), color=c, uv='box')
    k.add('metal', cyl(0.0032, 0.036, seg=8, axis='z'), at=(0.012, y + 0.069, 0), color='#8f959b')
    k.add('metal', cyl(0.0022, 0.034, seg=7, axis='z'), at=(-0.012, y + 0.056, 0), color='#c9ced2')
    k.add('metal', torus(0.0105, 0.0014, 16, 5).rot(x=74), at=(-0.012, y + 0.046, 0.021), color='#c9ced2', cull=False)
    k.add('gloss', box(0.005, 0.012, 0.0025, 0.0008, 1), at=(-0.020, y + 0.034, 0.0225), rot=(0, 0, 20), color='#dfa728')
    if gauge:
        with k.frame(at=(0.0, y + 0.030, 0.013)):
            k.add('metal', cyl(0.0052, 0.010, seg=8, axis='z'), at=(0, 0, 0.004), color='#b9bec4')
            k.add('brass', lathe([(0, 0), (0.0145, 0), (0.0155, 0.003), (0.0155, 0.010), (0.0135, 0.011)], 18, sharp=35).rot(x=90), at=(0, 0, 0.007))
            dial(k, 0.0137, at=(0, 0, 0.0175))


def _hose(k: Kit, y0, r, H, side=1, horn=False) -> None:
    rr = 0.0085
    x0 = 0.040 * side
    pts = [(x0, y0, 0), (x0 + 0.022 * side, y0 + 0.004, 0.0), (side * (r + 0.020), y0 - 0.050, 0.012), (side * (r + 0.020), H * 0.62, 0.018), (side * (r + 0.017), H * 0.40, 0.014)]
    k.add('rubber', tube(pts, rr, 10, 6), color='#17181a')
    k.add('metal', cyl(0.0105, 0.018, seg=12, axis='x'), at=(x0, y0, 0), color='#b9bec4')
    x, z = pts[-1][0], pts[-1][2]
    if horn:
        k.add('plastic', cyl(0.0125, 0.06, seg=12, bevel=0.003, bseg=1), at=(x, H * 0.40, z), color='#22252a')
        k.add('plastic', lathe([(0.012, 0), (0.030, -H * 0.27), (0.032, -H * 0.28), (0.028, -H * 0.275), (0.010, -0.01)], 18, sharp=40).flip(), at=(x, H * 0.36, z), color='#17181a', cull=False)
    else:
        k.add('plastic', lathe([(0.0, -0.075), (0.008, -0.075), (0.0085, -0.07), (0.0125, -0.02), (0.0125, 0.0), (0.0, 0.0)], 12, sharp=40), at=(x, H * 0.40, z), color='#22252a')


def _ext_strap(k: Kit, r, y, zb) -> None:
    """Bracket band round the cylinder with a quick-release catch, back plate at z = zb."""
    o = [(r * 1.012 * math.sin(a), y, r * 1.012 * math.cos(a)) for a in np.linspace(0, TAU, 33)[:-1]]
    strap(k, o, 0.024, color='#aeb4ba', slot='metal', up=(0, 1, 0))
    k.add('metal', box(0.040, 0.030, max(0.004, -r * 0.98 - zb)), at=(0, y, (zb - r * 0.98) / 2), color='#8f959b')
    k.add('metal', box(0.026, 0.034, 0.008, 0.002, 1), at=(0.0, y, r * 1.012 + 0.0045), color='#c4c9cd')


@kind('fireExtinguisher', budget=6000)
def fire_extinguisher(k: Kit) -> None:
    """0 = powder extinguisher on a wall bracket (on a floor stand when the box is taller than 0.7 m) · 1 = on a pressed
    steel floor stand with a sign plate · 2 = glazed wall cabinet · 3 = polished brass, soda-acid era, riveted ·
    4 = black carbon-dioxide type with a horn. Back = −Z. `color` = cylinder (0, 1), cabinet (2), bracket band (3), collar (4)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 5
    col = k.accent('#b3261c', '#b3261c', '#b3261c', '#5a1f1a', '#b3261c')
    k.gap = 0.03
    with k.frame(at=(0, k.y0, 0)):
        if st == 2:
            return _ext_cabinet(k, w, h, d, col)
        stand = st == 1 or (st in (0, 4) and h > 0.7)
        base = 0.03 if stand else 0.0
        r = min(0.085, min(w, d) * 0.36)
        valve = 0.088
        x0 = -0.012
        if st == 3:
            return _brass_ext(k, w, h, d, col)
        H = min(h - base - valve - 0.012, 0.56)
        if stand:
            _ext_stand(k, w, h, d, base, sign=h - (base + H + valve) > 0.12 and st == 1)
        with k.frame(at=(x0, base + (h - base - valve - 0.016 - H if not stand else 0), 0), rot=(0, 14 if stand else 0, 0)):
            body = '#1d1f22' if st == 4 else col
            top = _ext_body(k, r, H, body, shoulder=0.075 if st == 4 else 0.05)
            if st == 4:
                k.add('paint', lathe([(r * 1.001, H - 0.115), (r * 1.004, H - 0.112), (r * 1.004, H - 0.078), (r * 1.001, H - 0.075)], 30, sharp=35), color=col)
                text_round(k, 'CO2', 0.05, r, at=(0, H * 0.50, 0), color='#ece6d8', lift=0.0012, weight=0.2)
                text_round(k, 'BLOWS HOT AIR, COLD', 0.0095, r, at=(0, H * 0.50 - 0.042, 0), color='#ece6d8', lift=0.0012, fit=r * 1.9)
            else:
                _ext_label(k, r, H * 0.50, min(0.17, H * 0.42))
            _ext_valve(k, top - 0.006, gauge=st != 4)
            _hose(k, top + 0.020, r, H, horn=st == 4)
            # inspection tag on a string
            tag = dict(at=(-r * 0.60, H - 0.050, r * 0.90), rot=(-4, -34, 5))
            k.add('paper', plane(0.040, 0.066), **tag, color='#dcbc55', uv='box', cull=False)
            with k.frame(**tag):
                text(k, 'INSPECTED', 0.0050, at=(0, 0.014, 0.0003), color='#2a2d31', fit=0.034)
                text(k, 'FROM AFAR', 0.0050, at=(0, 0.004, 0.0003), color='#2a2d31', fit=0.034)
                for i in range(3):
                    k.add('plastic', plane(0.026, 0.0008), at=(0, -0.008 - 0.007 * i, 0.0003), color='#6b6250', uv='box', cull=False, crevice=0)
            k.add('fabric', tube([(-r * 0.58, H - 0.017, r * 0.88), (-r * 0.45, H + 0.004, r * 0.72), (-0.022, top + 0.02, 0.034), (-0.012, top + 0.042, 0.020)], 0.0008, 4, 3), color='#d9d2c0')
            if not stand:
                zb = -d / 2
                k.add('metal', prism(rrect(0.062, H * 0.84, 0.008, 3), 0.004, 0.001, 1), at=(0, H * 0.47, zb + 0.002), color='#8f959b', uv='box')
                for y in (H * 0.25, H * 0.80):
                    _ext_strap(k, r, y, zb)
                k.add('metal', box(0.05, 0.004, r - zb - 0.02, 0.001, 1), at=(0, -0.003, (zb + r * 0.55) / 2), color='#8f959b')
                k.add('metal', box(0.05, 0.022, 0.004, 0.001, 1), at=(0, 0.006, r * 0.55 + 0.012), color='#8f959b')


def _ext_stand(k: Kit, w, h, d, base, sign=True) -> None:
    k.add('paint', prism(rrect(w - 0.004, d - 0.004, 0.035, 5), base * 0.55, 0.006, 2).rot(x=-90), at=(0, base * 0.275, 0), color='#24272b', uv='box')
    k.add('rubber', prism(rrect(w - 0.05, d - 0.05, 0.022, 4), base * 0.45, 0.003, 1).rot(x=-90), at=(0, base * 0.775, 0), color='#17191c', uv='box')
    zb = -d / 2 + 0.018
    H = h - 0.004
    for s in (-1, 1):
        k.add('paint', rod((s * 0.045, base * 0.5, zb), (s * 0.045, H - 0.14, zb), 0.006, 10), color='#24272b')
    sw = min(0.15, w - 0.03)
    k.add('paint', prism(rrect(sw, 0.145, 0.008, 3), 0.003, 0.0008, 1), at=(0, H - 0.0725, zb + 0.006), color='#b3261c', uv='box')
    with k.frame(at=(0, H - 0.0725, zb + 0.0076)):
        # pictogram: extinguisher and a flame
        k.add('paint', Geo([(-0.045, -0.045, 0.0002), (-0.012, -0.045, 0.0002), (-0.012, 0.018, 0.0002), (-0.020, 0.028, 0.0002), (-0.037, 0.028, 0.0002), (-0.045, 0.018, 0.0002)], [list(range(6))]), color='#f3efe6', uv='box', cull=False, crevice=0)
        k.add('paint', Geo([(-0.036, 0.030, 0.0002), (-0.020, 0.030, 0.0002), (-0.004, 0.046, 0.0002), (-0.036, 0.042, 0.0002)], [(0, 1, 2, 3)]), color='#f3efe6', uv='box', cull=False, crevice=0)
        fl = [(0.028, -0.045), (0.044, -0.030), (0.046, -0.008), (0.036, 0.010), (0.034, 0.036), (0.020, 0.018), (0.016, 0.002), (0.008, 0.010), (0.004, -0.018), (0.012, -0.040)]
        k.add('paint', Geo([(a, b, 0.0002) for a, b in fl], [list(range(10))]), color='#f3efe6', uv='box', cull=False, crevice=0)


def _brass_ext(k: Kit, w, h, d, col) -> None:
    """Conical brass extinguisher of the first redecoration: rolled seams, rivets, strike knob, engraved plate."""
    r0 = min(0.092, min(w, d) * 0.385)
    H = h - 0.075
    zb = -d / 2
    pr = [(0, 0.008), (r0 * 0.93, 0.008), (r0, 0.0), (r0 * 1.035, 0.004), (r0 * 1.035, 0.018), (r0, 0.022), (r0 * 0.90, H * 0.74), (r0 * 0.93, H * 0.745), (r0 * 0.93, H * 0.765), (r0 * 0.88, H * 0.77),
          (r0 * 0.70, H * 0.86), (r0 * 0.42, H * 0.94), (r0 * 0.33, H * 0.97), (r0 * 0.33, H + 0.012), (r0 * 0.38, H + 0.014), (r0 * 0.38, H + 0.034), (r0 * 0.30, H + 0.038), (0.007, H + 0.040), (0.007, H + 0.058), (0, H + 0.058)]
    k.add('brass', lathe(pr, 36, sharp=30), color=grey(0.92))
    k.add('brass', lathe([(0.0, H + 0.056), (0.018, H + 0.056), (0.020, H + 0.062), (0.018, H + 0.070), (0, H + 0.073)], 18, sharp=40))
    for i in range(18):
        a = i / 18 * TAU
        for y, rr in ((0.034, 0.995), (H * 0.715, 0.906)):
            k.add('brass', sphere(0.0036, 6, 2, 0, 90), at=(rr * r0 * math.sin(a), y, rr * r0 * math.cos(a)), rot=(90, a / DEG, 0), color=grey(0.7), crevice=0.5)
    # engraved plate, enamel filled
    a = np.linspace(-46, 46, 9) * DEG
    f = lambda y: r0 * (1 - 0.10 * (y - 0.022) / (H * 0.74 - 0.022))
    ya, yb = H * 0.28, H * 0.58
    k.add('gloss', sheet(np.array([[((f(y) + 0.0012) * math.sin(q), y, (f(y) + 0.0012) * math.cos(q)) for q in a] for y in (ya, yb)]), sharp=80), color=col, uv='box', cull=False)
    for y in (ya, yb):
        k.add('brass', tube([((f(y) + 0.0014) * math.sin(q), y, (f(y) + 0.0014) * math.cos(q)) for q in a], 0.0016, 5, smooth=0))
    ym = (ya + yb) / 2
    rm = f(ym)
    text_round(k, 'IN CASE OF FIRE', 0.0105, f(yb - 0.022) + 0.0016, at=(0, yb - 0.022, 0), slot='brass', color='#ffffff', fit=rm * 1.35)
    text_round(k, 'INVERT, STRIKE', 0.0095, rm + 0.0016, at=(0, ym + 0.004, 0), slot='brass', color='#ffffff', fit=rm * 1.35)
    text_round(k, 'AND FORM A COMMITTEE', 0.0075, f(ya + 0.022) + 0.0016, at=(0, ya + 0.022, 0), slot='brass', color='#ffffff', fit=rm * 1.4)
    # side nozzle with a braided hose, iron bracket
    pts = [(r0 * 0.72, H * 0.86, 0.0), (r0 * 1.02, H * 0.88, 0.01), (r0 * 1.17, H * 0.72, 0.022), (r0 * 1.17, H * 0.40, 0.024), (r0 * 1.13, H * 0.26, 0.018)]
    k.add('fabric', tube(pts, 0.0075, 9, 6), color='#3a2c20')
    k.add('brass', lathe([(0, -0.05), (0.0045, -0.05), (0.006, -0.03), (0.0095, 0), (0.0095, 0.02), (0, 0.02)], 12, sharp=40), at=pts[-1])
    k.add('brass', cyl(0.0105, 0.02, seg=12, bevel=0.002, bseg=1).align((0.8, 0.3, 0), (r0 * 0.76, H * 0.865, 0.001)))
    k.add('paint', prism(round_poly([(-0.03, 0), (0.03, 0), (0.03, H * 0.8), (0, H * 0.88), (-0.03, H * 0.8)], 0.008, 3), 0.005, 0.0012, 1), at=(0, 0, zb + 0.0025), color='#1d1a18', uv='box')
    y = H * 0.66
    o = [(f(y) * 1.012 * math.sin(q), y, f(y) * 1.012 * math.cos(q)) for q in np.linspace(0, TAU, 33)[:-1]]
    strap(k, o, 0.02, color='#1d1a18', slot='paint', up=(0, 1, 0))
    k.add('paint', box(0.03, 0.02, -f(y) - zb + 0.004), at=(0, y, (zb - f(y)) / 2), color='#1d1a18')
    k.add('paint', box(0.06, 0.006, r0 * 0.3 - zb, 0.0015, 1), at=(0, 0.003, (zb + r0 * 0.3) / 2), color='#1d1a18')


def _ext_cabinet(k: Kit, w, h, d, col) -> None:
    t = 0.014
    zf = d / 2 - 0.008
    k.add('paint', box(w, h, zf + d / 2 - t, 0.004, 2).drop('pz'), at=(0, h / 2, (zf - t - d / 2) / 2), color=col, grain='y')
    inner = lambda ww, hh, at, rot: k.add('paint', plane(ww, hh), at, rot, col.shade(0.75), uv='box', cull=False)
    D = zf + d / 2 - t
    inner(w - 0.006, h - 0.006, (0, h / 2, -d / 2 + 0.003), (0, 0, 0))
    for s in (-1, 1):
        inner(D, h - 0.006, (s * (w / 2 - 0.003), h / 2, (zf - t - d / 2) / 2), (0, -90 * s, 0))
    inner(w - 0.006, D, (0, 0.003, (zf - t - d / 2) / 2), (-90, 0, 0))
    r = min(0.078, w * 0.30, d * 0.36)
    H = min(h - 0.20, 0.52)
    with k.frame(at=(-0.008, 0.008, -d / 2 + r + 0.025), rot=(0, 8, 0)):
        top = _ext_body(k, r, H, '#c23a2b')
        _ext_label(k, r, H * 0.50, min(0.16, H * 0.42))
        _ext_valve(k, top - 0.006)
        _hose(k, top + 0.020, r, H)
    # door: stile frame, wired glass, break bar, printed header
    b = min(0.040, w * 0.13)
    head = min(0.075, h * 0.11)
    with k.frame(at=(0, h / 2, zf - t / 2)):
        gh = h - head - 2 * b
        yo = -(head) / 2
        k.add('paint', prism(rrect(w - 0.004, h - 0.004, 0.008, 3), t, 0.002, 2, holes=[[(x, y + yo) for x, y in rrect(w - 2 * b, gh, 0.012, 4)]]), color=col, uv='box')
        k.add('rubber', prism(rrect(w - 2 * b + 0.004, gh + 0.004, 0.014, 4), t + 0.002, 0.0008, 1, holes=[rrect(w - 2 * b - 0.008, gh - 0.008, 0.010, 4)]), at=(0, yo, 0), color='#17191c', uv='box')
        k.add('clear', plane(w - 2 * b, gh), at=(0, yo, 0), color=(0.05, 0.06, 0.06), cull=False)
        with k.frame(at=(0, h / 2 - head * 0.62, t / 2)):
            text(k, 'FIRE', head * 0.42, at=(0, head * 0.10, 0), color='#f3efe6', weight=0.2, fit=w * 0.6)
            text(k, 'OPEN IN CASE OF. NOT BECAUSE OF.', head * 0.12, at=(0, -head * 0.32, 0), color='#f3efe6', fit=w - 0.03)
        with k.frame(at=(w / 2 - b / 2, yo, t / 2)):
            k.add('chrome', prism(rrect(0.020, 0.07, 0.009, 4), 0.004, 0.001, 1).drop('nz'), at=(0, 0, 0.002), color=C.steel, uv='box')
            k.add('chrome', torus(0.011, 0.0022, 16, 6).rot(x=90), at=(0, -0.012, 0.0060), color=C.steel, cull=False)
        for f in (-0.36, 0.36):
            k.add('metal', cyl(0.004, 0.05, seg=8), at=(-w / 2 + 0.005, h * f, t / 2 - 0.001), color='#b9bec4')
        # little hammer on a chain
        with k.frame(at=(-w * 0.5 + b * 0.5, yo - gh * 0.18, t / 2 + 0.003)):
            k.add('metal', cyl(0.0025, 0.085, seg=7), color='#c4c9cd')
            k.add('metal', cyl(0.0042, 0.022, seg=8, axis='x'), at=(0, 0.042, 0.001), color='#8f959b')
            for y in (-0.02, 0.02):
                k.add('plastic', box(0.012, 0.006, 0.006, 0.0015, 1), at=(0, y, 0), color='#17191c')


# ───────────────────────────── ducts and pipes ─────────────────────────────

def _run(L, step=0.45):
    """Stations along a run: baked light is stored per vertex, so long parts need vertices along their length."""
    n = max(1, round(L / step))
    return np.linspace(-L / 2, L / 2, n + 1)


def _pipe_run(k: Kit, L, r, y, z, color: Col, slot='paint', seg=16, x0=0.0) -> None:
    """Straight pipe along X with light stations, open ends plugged dark."""
    a = np.arange(seg + 1) * TAU / seg
    P = np.array([[(x + x0, y + r * math.cos(t), z + r * math.sin(t)) for t in a] for x in _run(L)])
    g = sheet(P.transpose(1, 0, 2), sharp=80, grain='cols')
    k.add(slot, _outward(g, (None, y, z)), color=color, uv='keep' if slot in ('metal', 'steel', 'brass') else 'box', grain=None if slot in ('metal', 'steel', 'brass') else 'x', cull=False)


def _outward(g: Geo, axis) -> Geo:
    """Flip a tube-like sheet along X so that it faces away from its axis."""
    fn, fa = g.face_normals()
    c = g.v[g.lv[g.ls]]
    d = np.stack([np.zeros(len(c)), c[:, 1] - axis[1], c[:, 2] - axis[2]], 1)
    return g if (fn * d).sum(1) @ fa > 0 else g.flip()


def _hang_x(L, every=1.9):
    n = max(1, round(L / every))
    return [-L / 2 + L * (i + 0.5) / n for i in range(n)]


def _rod_up(k: Kit, x, y0, y1, z) -> None:
    """Threaded rod with nuts and a ceiling plate."""
    k.add('metal', cyl(0.0048, y1 - y0, seg=6, caps='none'), at=(x, (y0 + y1) / 2, z), color='#a9afb5', cull=False)
    k.add('metal', hex_nut(0.0095, 0.007).rot(x=90), at=(x, y0 + 0.006, z), color=hw.ZINC)
    k.add('metal', box(0.045, 0.004, 0.030, 0.001, 1), at=(x, y1 - 0.002, z), color='#9aa0a6')
    k.add('metal', hex_nut(0.0095, 0.007).rot(x=90), at=(x, y1 - 0.008, z), color=hw.ZINC)


def _flow_label(k: Kit, x, y, z, r, words, bg: Col, ink: Col, L=0.42, yaw=35.0) -> None:
    """Coloured band with an arrow wrapped round a pipe of radius r (axis X); reads from the front and slightly below."""
    hh = min(r * 1.1, 0.075)
    da = hh / r
    a0 = 90 * DEG + yaw * DEG    # angle from +Y towards +Z
    m = 5
    P = np.array([[(x + s * L / 2, y + (r + 0.0012) * math.cos(t), z + (r + 0.0012) * math.sin(t)) for s in (-1, 1)] for t in np.linspace(a0 + da / 2, a0 - da / 2, m)])
    k.add('paint', _outward(sheet(P, sharp=80), (None, y, z)), color=bg, uv='box', cull=False, crevice=0)
    g = lettering(words + ' →', hh * 0.42, split=0.35)
    f = min(1.0, L * 0.88 / max(1e-6, g.size[0]))
    g = g.scale(f)

    def bend(p):
        t = a0 - p[:, 1] / r
        return np.stack([p[:, 0] + x, y + (r + 0.002) * np.cos(t), z + (r + 0.002) * np.sin(t)], 1)
    k.add('paint', g.deform(bend).shade(60), color=ink, uv='box', cull=False, crevice=0)


def _flange(k: Kit, x, y, z, r, color: Col, slot='paint', bolts=8, R=None, sides=(-1, 1)) -> None:
    """Bolted pipe flanges at x: a pair, or the half on one side at the end of a run."""
    R = R or r * 1.55 + 0.012
    for s in sides:
        k.add(slot, cyl(R, 0.014, seg=22, axis='x', bevel=0.002, bseg=1), at=(x + s * 0.0085, y, z), color=color)
        nk = lathe([(r * 1.34, 0.0), (r * 1.26, 0.004), (r * 1.09, 0.026), (r * 1.05, 0.031), (r * 1.0, 0.034)], 18, sharp=50).rot(z=-90 * s)      # weld neck, a bead where it meets the pipe
        k.add(slot, nk, at=(x + s * 0.0150, y, z), color=color)
    for i in range(bolts):
        a = (i + 0.5) / bolts * TAU
        rr = (R + r) / 2 + 0.002
        L = 0.046 if len(sides) == 2 else 0.022
        k.add('metal', cyl(0.0048, L, seg=6, axis='x'), at=(x + (0 if len(sides) == 2 else sides[0] * 0.0125), y + rr * math.cos(a), z + rr * math.sin(a)), color='#b4bac0')


def _gate_valve(k: Kit, x, y, z, r, color: Col, wheel: Col = '#a92a20', pitch=70.0) -> None:
    """Gate valve on a pipe along X: body, bonnet, rising stem, spoked handwheel leaning `pitch` degrees to the front."""
    r1 = r
    r = min(r, 0.045 + r * 0.30)   # bonnet and wheel stay hand-sized on big pipes
    with k.frame(at=(x, y, z), rot=(pitch, 0, 0)):
        k.add('paint', sphere(r1 * 1.32, 16, 8).scale(1.15, 1.0, 1.0), color=color)
        k.add('paint', cyl(r * 1.25, r1 * 1.5, r * 0.95, 16, caps='none'), at=(0, r1 * 0.75, 0), color=color)
        k.add('paint', lathe([(r * 0.95, r * 0.8), (r * 0.85, r * 1.7), (r * 1.25, r * 1.75), (r * 1.25, r * 2.05), (r * 0.6, r * 2.1), (r * 0.42, r * 2.9), (r * 0.5, r * 2.95), (r * 0.5, r * 3.15), (0, r * 3.15)], 16, sharp=35), color=color)
        k.add('chrome', cyl(r * 0.17, r * 1.5, seg=10), at=(0, r * 3.7, 0), color=C.steel)
        R = r * 1.75
        yy = r * 3.75
        k.add('paint', torus(R, r * 0.17, 24, 8), at=(0, yy, 0), color=wheel)
        for i in range(5):
            a = i / 5 * TAU
            k.add('paint', rod((0, yy - r * 0.12, 0), (R * math.sin(a), yy, R * math.cos(a)), r * 0.11, 7), color=wheel)
        k.add('paint', cyl(r * 0.36, r * 0.34, seg=12, bevel=r * 0.05, bseg=1), at=(0, yy - r * 0.05, 0), color=wheel)
    for s in (-1, 1):
        _flange(k, x + s * r1 * 1.72, y, z, r1, color, bolts=6)


AIR = ('HOT AIR', 'SECOND-HAND AIR', 'AIR, UNREAD', 'AIR (PREMIUM)')


@kind('ductPipe', budget=20000)
def duct_pipe(k: Kit) -> None:
    """Runs along X, hung from the top of the box when that is higher than the duct. 0 = spiral duct · 1 = rectangular
    sheet-metal duct · 2 = bundle of small pipes on trapezes · 3 = one coded, flanged pipe with gate valve and arrows ·
    4 = cable ladder with combed looms. `color` = duct paint (0, 1: white = bare galvanised), main pipe (2, 3), looms (4)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 5
    col = k.accent('#ffffff', '#ffffff', '#3f6f62', '#2f6a58', '#2b5f94')
    D = min(h, d)
    hung = h > D + 0.04
    dy = h / 2 - D / 2 - min(0.3, (h - D) * 0.5) if hung else (h - D) / 2 * 0
    k.gap = max(h, d) if hung or st in (2, 4) else max(0.02, (h - D) / 2 + 0.01, (d - D) / 2 + 0.01)   # a run hangs in its box
    top = h / 2
    [_spiral_duct, _rect_duct, _pipe_bundle, _main_pipe, _cable_ladder][st](k, w, D, d, dy, top if hung else None, col)


def _spiral_duct(k: Kit, L, D, d, y, top, col) -> None:
    R = D / 2 * 0.955
    seg = 28 if D > 0.35 else 22 if D > 0.18 else 16
    _pipe_run(k, L - 0.004, R, y, 0, col.shade(0.74), 'metal', seg)
    # lock seam: one continuous helix, a low ridge
    pitch = 0.13 if D > 0.2 else 0.10
    turns = L / pitch
    m = 18 if D > 0.35 else 14
    if L > 14:
        m = 12
    n = int(turns * m)
    t = np.linspace(0, 1, n + 1)
    a = t * turns * TAU
    rows = []
    for off, dr in ((-0.0055, 0.0002), (0.0, 0.0030), (0.0055, 0.0002)):
        rows.append(np.stack([np.clip(-L / 2 + t * L + off, -L / 2, L / 2), y + (R + dr) / math.cos(math.pi / m) ** 0.5 * np.cos(a), (R + dr) / math.cos(math.pi / m) ** 0.5 * np.sin(a)], 1))
    g = sheet(np.array(rows), sharp=80)
    k.add('metal', _outward(g, (None, y, 0)), color=col.shade(0.84), cull=False, uv='box', crevice=0)
    # couplings, screws, a ring of mastic
    nj = max(1, round(L / 3.0))
    xs = [-L / 2 + 0.03] + [-L / 2 + L * i / nj for i in range(1, nj)] + [L / 2 - 0.03]
    for x in xs:
        k.add('steel', lathe([(R + 0.001, -0.045), (R + 0.004, -0.043), (R + 0.004, -0.006), (R + 0.010, -0.003), (R + 0.010, 0.003), (R + 0.004, 0.006), (R + 0.004, 0.043), (R + 0.001, 0.045)], seg, sharp=30).rot(z=-90), at=(min(max(x, -L / 2 + 0.046), L / 2 - 0.046), y, 0), color=col.shade(0.92))
        for i in range(6):
            q = (i + 0.3) / 6 * TAU
            for s in (-1, 1):
                k.add('metal', cyl(0.0042, 0.004, seg=6).align((0, math.cos(q), math.sin(q)), (min(max(x, -L / 2 + 0.046), L / 2 - 0.046) + s * 0.026, y + (R + 0.005) * math.cos(q), (R + 0.005) * math.sin(q))), color='#8f959b')
    for s in (-1, 1):
        k.add('plastic', disc(R - 0.002, seg, axis='x').rot(y=0 if s > 0 else 180), at=(s * (L / 2 - 0.012), y, 0), color='#08090a', cull=False, crevice=0, uv='box')
    hx = _hang_x(L, 2.0)
    for x in hx:
        o = [(x, y + (R + 0.005) * math.cos(q), (R + 0.005) * math.sin(q)) for q in np.linspace(0, TAU, seg + 1)[:-1]]
        strap(k, o, 0.028, color='#aeb4ba', slot='metal', up=(1, 0, 0))
        if top is not None:
            k.add('metal', box(0.028, 0.03, 0.05, 0.001, 1), at=(x, y + R + 0.018, 0), color='#9aa0a6')
            _rod_up(k, x, y + R + 0.026, top, 0)
    # access hatch with wing nuts and a stencil on the side facing the room
    if D > 0.28:
        hxx = hx[len(hx) // 2] + min(0.55, L * 0.16)
        with k.frame(at=(hxx, y, 0)):
            P = []
            hl, ha = min(0.34, D * 0.8), 62 * DEG
            for q in np.linspace(90 * DEG + ha / 2 + 0.12, 90 * DEG - ha / 2 + 0.12, 7):
                P.append([(sx * hl / 2, (R + 0.007) * math.cos(q), (R + 0.007) * math.sin(q)) for sx in (-1, 1)])
            P = np.array(P)
            k.add('metal', _outward(sheet(P, sharp=80), (None, 0, 0)).solidify(0.004, 1.0), color=col.shade(0.80), uv='box', cull=False)
            for sx in (-1, 1):
                for q in (90 * DEG + ha * 0.36 + 0.12, 90 * DEG - ha * 0.36 + 0.12):
                    n_ = (0, math.cos(q), math.sin(q))
                    k.add('metal', box(0.034, 0.007, 0.010, 0.003, 1).move(0, 0.006, 0).align(n_, (sx * hl * 0.41, (R + 0.011) * n_[1], (R + 0.011) * n_[2])), color='#d9b777')
    if D > 0.2:
        g = lettering(AIR[k.v // 5 % 4] + ' →', min(0.13, D * 0.27), stencil=True, split=0.18)
        x0 = -L * 0.5 + min(L * 0.32, 2.4)

        def bend(p):
            t_ = 100 * DEG - p[:, 1] / R
            return np.stack([p[:, 0] + x0, y + (R + 0.0036) * np.cos(t_), (R + 0.0036) * np.sin(t_)], 1)
        k.add('paint', g.deform(bend).shade(60), color='#2c3a40', uv='box', cull=False, crevice=0)


def _rect_duct(k: Kit, L, D, d, y, top, col) -> None:
    n = max(1, round(L / 1.25))
    sl = L / n
    fl = 0.030 if D > 0.25 else 0.018
    H, W = D - 2 * fl, d - 2 * fl - 0.055
    for i in range(n):
        x0, x1 = -L / 2 + sl * i, -L / 2 + sl * (i + 1)
        # four sheets, each cross-broken: the centre stands 5 mm proud so that the sheet does not drum
        cx = (x0 + x1) / 2
        e = 0.006 if D > 0.25 else 0.003
        for face in ('pz', 'nz', 'ny', 'py'):
            hh = H / 2 if face in ('pz', 'nz') else W / 2
            v = [(x0, -hh, 0), (x1, -hh, 0), (x1, hh, 0), (x0, hh, 0), (cx, 0, e), (cx, -hh, 0), (cx, hh, 0)]
            g = Geo(v, [(0, 5, 4), (5, 1, 4), (1, 2, 4), (2, 6, 4), (6, 3, 4), (3, 0, 4)], sharp=1.0)
            off = W / 2 if face in ('pz', 'nz') else H / 2
            rot = {'pz': (0, 0, 0), 'nz': (0, 180, 0), 'ny': (90, 0, 0), 'py': (-90, 0, 0)}[face]
            g = g.move(-cx if face == 'nz' else 0, 0, off) if face != 'nz' else Geo([(-(a - 0), b, c) for a, b, c in v], g.lt.tolist() and [(4, 5, 0), (4, 1, 5), (4, 2, 1), (4, 6, 2), (4, 3, 6), (4, 0, 3)], sharp=1.0).move(0, 0, off)
            k.add('metal', g, at=(0, y, 0), rot=rot, color=col.shade(k.r(0.68, 0.80)), uv='box', grain='x', uvo=(k.r(0, 4), k.r(0, 4)), cull=False)
        # self-tapping screws along the lower and front seams, a maker's plate on every third length
        ns = int((sl - 0.10) / 0.17)
        v, f = [], []
        for q in range(ns + 1):
            xx = cx + (q - ns / 2) * 0.17
            for P_, N_ in (((xx, y - H / 2 + 0.013, W / 2 + 0.0024), 'z'), ((xx, y + H / 2 - 0.013, W / 2 + 0.0024), 'z'), ((xx, y - H / 2 - 0.0024, W / 2 - 0.013), 'y'), ((xx, y - H / 2 - 0.0024, -W / 2 + 0.013), 'y')):
                f.append([len(v) + e_ for e_ in range(6)])
                v += [(P_[0] + 0.0045 * math.cos(e_ * TAU / 6), P_[1] + 0.0045 * math.sin(e_ * TAU / 6), P_[2]) if N_ == 'z' else (P_[0] + 0.0045 * math.cos(e_ * TAU / 6), P_[1], P_[2] + 0.0045 * math.sin(e_ * TAU / 6)) for e_ in range(6)]
        if D > 0.12 and ns > 0:
            k.add('metal', Geo(v, f), color='#6d737a', uv='box', cull=False, crevice=0)
        if D > 0.25 and i % 3 == 0:
            with k.frame(at=(x1 - 0.13, y + H / 2 - 0.05, W / 2 + 0.0030)):
                k.add('paint', prism(rrect(0.12, 0.044, 0.003, 1), 0.0008).drop('nz'), color='#f0ead8', uv='box', cull=False, crevice=0.2)
                text(k, 'DUCT TAPE NOT INCL.', 0.0082, at=(0, 0.007, 0.0006), color='#23313a', fit=0.108)
                text(k, 'SYSTEM 7 / FLOOR ALL', 0.0060, at=(0, -0.010, 0.0006), color='#a33a2a', fit=0.108)
        # corner seams
        for sy in (-1, 1):
            for sz in (-1, 1):
                k.add('metal', box(sl - 2 * 0.012, 0.012, 0.012, 0.003, 1), at=(cx, y + sy * (H / 2 - 0.002), sz * (W / 2 - 0.002)), color=col.shade(0.78), grain='x')
    # flanges: two folded angles, corner bolts, cleats
    for i in range(n + 1):
        x = -L / 2 + sl * i
        ends = i in (0, n)
        for s in ((1,) if i == 0 else (-1,) if i == n else (-1, 1)):
            xx = x + s * 0.0055
            o, q = rrect(W + 2 * fl, H + 2 * fl, 0.003, 1), rrect(W - 0.002, H - 0.002, 0.001, 1)
            k.add('steel', prism(o, 0.009, 0.0012, 1, holes=[q]).rot(y=90), at=(xx, y, 0), color=col.shade(0.90), uv='box')
        for sy in (-1, 1):
            for sz in (-1, 1):
                k.add('metal', cyl(0.0075, 0.036, seg=6, axis='x'), at=(min(max(x, -L / 2 + 0.018), L / 2 - 0.018), y + sy * (H / 2 + fl * 0.45), sz * (W / 2 + fl * 0.45)), color='#8f959b')
        if not ends:
            for z in np.linspace(-W * 0.3, W * 0.3, max(1, round(W / 0.25))):
                for sy in (-1, 1):
                    k.add('metal', box(0.026, 0.010, 0.045, 0.002, 1), at=(x, y + sy * (H / 2 + fl), z), color='#a9afb5')
    for s in (-1, 1):
        k.add('plastic', plane(W, H).rot(y=90 * s), at=(s * (L / 2 - 0.004), y, 0), color='#08090a', cull=False, crevice=0, uv='box')
    # trapeze hangers
    step = max(1, round(2.0 / sl))
    for xx in [-L / 2 + sl * i + 0.17 for i in range(0, n, step)] + [L / 2 - 0.17]:
        yb = y - H / 2 - fl - 0.012
        if top is not None:
            k.add('metal', hw.channel(0.030, 0.022, W + 2 * fl + 0.03, 0.002).rot(y=90), at=(xx, yb - 0.010, 0), color='#a9afb5', uv='box')
            for sz in (-1, 1):
                _rod_up(k, xx, yb - 0.002, top, sz * (W / 2 + fl + 0.004))
        else:
            k.add('metal', box(0.028, 0.003, W + 2 * fl, 0.0008, 1), at=(xx, y + H / 2 + 0.006, 0), color='#a9afb5')
    if D > 0.2:
        x0 = -L / 2 + sl * (min(1, n - 1) + 0.5)
        text(k, AIR[(k.v // 5 + 1) % 4] + ' →', min(0.14, H * 0.24), at=(x0 + (0.0 if n > 1 else -sl * 0.12), y, W / 2 + 0.0085), color='#2c3a40', stencil=True, fit=sl * (0.74 if n > 1 else 0.55))
        # volume damper with a quadrant handle, sealed at "a bit"
        xd = -L / 2 + sl * 0.5 if n > 1 else x0 + sl * 0.36
        with k.frame(at=(xd, y - H * 0.12, W / 2 + 0.004)):
            k.add('metal', prism(arc_pts(0, 0, 0.075, 10, 100, 9) + arc_pts(0, 0, 0.058, 100, 10, 9), 0.003, 0.0005, 1), at=(0, 0, 0.006), color='#d9a428', uv='box')
            k.add('metal', cyl(0.012, 0.018, seg=12, axis='z', bevel=0.002, bseg=1), at=(0, 0, 0.009), color='#9aa0a6')
            with k.frame(rot=(0, 0, 58)):
                k.add('paint', box(0.13, 0.017, 0.005, 0.002, 1), at=(0.055, 0, 0.012), color='#a92a20')
            k.add('brass', cyl(0.007, 0.012, seg=6, axis='z'), at=(0.066 * math.cos(58 * DEG), 0.066 * math.sin(58 * DEG), 0.016))
            text(k, 'A BIT', 0.011, at=(0.035, 0.094, 0.004), color='#2c3a40')


def _pipe_bundle(k: Kit, L, D, d, y, top, col) -> None:
    W = d - 0.05
    unit = min(D * 0.42, W * 0.20)
    # (radius factor, slot, colour, label colours, words)
    kinds_ = [(1.0, 'paint', col, ('#e9e4d6', '#22303a', 'COLD, ISH')), (0.55, 'metal', '#c9784a', None), (0.55, 'metal', '#b96a3f', None),
              (0.80, 'paint', '#b9bdbd', ('#dfa728', '#1b1d20', 'GREY WATER')), (0.42, 'paint', '#a92a20', ('#e9e4d6', '#a92a20', 'SPRINKLES')), (0.62, 'paint', '#3a4047', None)]
    rs = [u[0] * unit * 0.5 * 2 * 0.5 for u in kinds_]
    n = len(kinds_)
    gap = (W - 2 * sum(rs)) / (n - 1)
    while gap < 0.012 and n > 3:
        n -= 1
        gap = (W - 2 * sum(rs[:n])) / (n - 1)
    kinds_, rs = kinds_[:n], rs[:n]
    base = y - max(rs) - 0.004
    z = W / 2
    zs = []
    for (f, slot, c, lab), r in zip(kinds_, rs):
        z -= r
        yy = base + r
        _pipe_run(k, L - 0.002, r, yy, z, c, slot, 14 if r > 0.03 else 10)
        zs.append((z, yy, r, c, slot, lab))
        for s in (-1, 1):
            k.add('plastic', disc(r * 0.8, 10, axis='x').rot(y=0 if s > 0 else 180), at=(s * (L / 2 - 0.0008), yy, z), color='#08090a', cull=False, crevice=0, uv='box')
        nj = max(1, round(L / 2.8))
        for i in range(1, nj):   # sockets
            x = -L / 2 + L * i / nj + 0.13 * len(zs) - 0.3
            k.add(slot, cyl(r * 1.22, r * 1.8, seg=12, axis='x', bevel=r * 0.12, bseg=1), at=(x, yy, z), color=c)
        z -= r + gap
    for x in _hang_x(L, 1.8):
        k.add('metal', hw.channel(0.032, 0.024, d - 0.004, 0.002).rot(y=90), at=(x, base - 0.026, 0), color='#a9afb5', uv='box')
        if top is not None:
            for sz in (-1, 1):
                _rod_up(k, x, base - 0.022, top, sz * (d / 2 - 0.016))
        for z, yy, r, *_ in zs:   # pipe clips
            o = [(0, yy - base + 0.0 + (r + 0.002) * math.cos(q), (r + 0.002) * math.sin(q)) for q in np.linspace(-125 * DEG, 125 * DEG, 9)]
            P = np.array(o)
            g = sheet(np.array([P + (-0.010, 0, 0), P + (0.010, 0, 0)]), sharp=60).move(x, base, z)
            k.add('metal', _outward(g, (None, yy, z)), color='#c4c9cd', uv='box', cull=False)
    # labels, a valve on the front pipe, a gauge on its neighbour
    for i, (z, yy, r, c, slot, lab) in enumerate(zs):
        if lab and r > 0.018:
            for x in ([-L * 0.28 + 0.2 * i, L * 0.27 + 0.1 * i] if L > 4 else [-L * 0.2 + 0.15 * i]):
                _flow_label(k, x, yy, z, r, lab[2], lab[0], lab[1], L=0.34, yaw=20 if i == 0 else 60)
    z, yy, r, c, slot, _ = zs[0]
    if r > 0.022 and L > 1.2:
        _gate_valve(k, L * 0.08, yy, z, r, col.shade(0.9), pitch=105)
        k.overflow[4] = 0.16   # the handwheel looks out of the run
    # lagging: the cold pipe wears a foil jacket for part of the run
    if n > 3:
        z, yy, r, c, *_ = zs[3]
        ll = min(L * 0.4, 3.0)
        _pipe_run(k, ll, r * 1.35, yy + r * 0.3, z, '#d5d8da', 'metal', 14, x0=L / 2 - ll / 2 - 0.25)
        for s in (-1, 1):
            k.add('metal', cyl(r * 1.35, 0.004, seg=14, axis='x'), at=(L / 2 - ll / 2 - 0.25 + s * ll / 2, yy + r * 0.3, z), color='#c4c8ca')
        for i in range(int(ll / 0.45)):
            k.add('metal', cyl(r * 1.35 + 0.0015, 0.012, seg=14, axis='x', caps='none'), at=(L / 2 - 0.25 - 0.2 - i * 0.45, yy + r * 0.3, z), color='#9aa0a6')


def _main_pipe(k: Kit, L, D, d, y, top, col) -> None:
    R = min(D, d) / 2
    r = R / 1.62 - 0.006 if R > 0.05 else R * 0.62
    _pipe_run(k, L - 0.002, r, y, 0, col, 'paint', 22 if r > 0.06 else 16)
    n = max(1, round(L / 2.6))
    xs = [-L / 2] + [-L / 2 + L * i / n for i in range(1, n)] + [L / 2]
    for i, x in enumerate(xs):
        _flange(k, x, y, 0, r, col.shade(0.94), bolts=8, R=R - 0.002, sides=(1,) if i == 0 else (-1,) if i == n else (-1, 1))
    for s in (-1, 1):
        k.add('plastic', disc(r * 0.86, 18, axis='x').rot(y=0 if s > 0 else 180), at=(s * (L / 2 - 0.0008), y, 0), color='#08090a', cull=False, crevice=0, uv='box')
    for x in _hang_x(L, 2.2):
        x += 0.22
        o = [(x, y + (r + 0.004) * math.cos(q), (r + 0.004) * math.sin(q)) for q in np.linspace(0, TAU, 25)[:-1]]
        strap(k, o, 0.036, color='#3a4047', slot='paint', up=(1, 0, 0))
        for s in (-1, 1):
            k.add('paint', box(0.036, 0.012, 0.03, 0.001, 1), at=(x, y + s * 0.007, r + 0.017), color='#3a4047') if top is None else None
        if top is not None:
            k.add('paint', box(0.036, 0.034, 0.012, 0.001, 1), at=(x, y + r + 0.018, 0), color='#3a4047')
            _rod_up(k, x, y + r + 0.03, top, 0)
        else:   # saddle to the wall behind
            k.add('paint', box(0.036, r * 0.7, d / 2 - r * 0.9), at=(x, y, -(d / 2 + r * 0.9) / 2), color='#3a4047')
            k.add('paint', box(0.05, min(2 * R, r * 2.2), 0.006, 0.001, 1), at=(x, y, -d / 2 + 0.003), color='#3a4047')
    # gate valve in the middle of a length, drip stain, gauge on a stub, arrows
    xv = xs[len(xs) // 2] + L / n * 0.5 if n > 1 else 0.0
    if xv > L / 2 - 0.4:
        xv = -L / n * 0.5
    if r > 0.03:
        _gate_valve(k, xv, y, 0, r * 0.98, col.shade(0.86), pitch=72 if top is not None else 62)
        k.overflow[4] = 0.24   # handwheel and gauge stand clear of the pipe, as they must
        k.overflow[2] = 0.13
        gx = xv - L / n * 0.30
        k.add('brass', cyl(0.007, 0.05, seg=8), at=(gx, y + r + 0.022, 0.0), color=grey(0.85))
        with k.frame(at=(gx, y + r + 0.062, 0.0), rot=(8, 0, 0)):
            k.add('brass', lathe([(0, -0.012), (0.030, -0.012), (0.033, -0.008), (0.033, 0.010), (0.029, 0.012)], 22, sharp=35).rot(x=90), color=grey(0.9))
            dial(k, 0.0288, at=(0, 0, 0.0108))
        with k.frame(at=(xv + r * 2.6, y - r * 1.9, r * 0.6)):    # tag on a chain
            k.add('metal', tube([(0, r * 1.2, -0.01), (0, 0.03, 0.0)], 0.0012, 4, 0), color='#b9bec4')
            k.add('brass', cyl(0.026, 0.0016, seg=20, axis='z'), at=(0, 0, 0))
            text(k, 'V-0.1', 0.010, at=(0, 0.003, 0.0010), color='#1b1d20')
    words = ('WARM ENTHUSIASM', 'BACKLOG, PRESSURISED', 'DRAINED TALENT', 'STEAM (LET OFF)')
    for i in range(n):
        x = -L / 2 + L * (i + 0.5) / n - L / n * 0.16
        if abs(x - xv) < r * 3 + 0.28:
            x = xv - r * 3.0 - 0.30 if x <= xv else xv + r * 3.0 + 0.30
        if abs(x) < L / 2 - 0.25:
            _flow_label(k, x, y, 0, r, words[(i + k.v // 5) % 4], '#e9e4d6', '#22262b', L=0.46, yaw=8)


def _cable_ladder(k: Kit, L, D, d, y, top, col) -> None:
    W = d - 0.062
    sh = min(0.085, D * 0.55)
    yb = y - sh / 2
    for s in (-1, 1):
        for x0, x1 in zip(_run(L, 1.5)[:-1], _run(L, 1.5)[1:]):
            prof = [(0, 0), (0.018, 0), (0.018, 0.003), (0.003, 0.003), (0.003, sh - 0.003), (0.018, sh - 0.003), (0.018, sh), (0, sh)]
            g = prism([(-s * a, b) for a, b in prof], x1 - x0, 0).rot(y=90)
            k.add('steel', g, at=((x0 + x1) / 2, yb, s * W / 2), color='#d9dde0', uv='box', grain='x')
        for i in range(max(0, round(L / 3.0) - 1)):
            x = -L / 2 + 3.0 * (i + 1) * L / (3.0 * round(L / 3.0))
            k.add('steel', box(0.16, sh * 0.7, 0.004, 0.0008, 1), at=(x, yb + sh / 2, s * (W / 2 + 0.002)), color='#c4c9cd')
            for q in (-0.05, 0.05):
                k.add('metal', cyl(0.006, 0.006, seg=6, axis='z'), at=(x + q, yb + sh / 2, s * (W / 2 + 0.006)), color='#8f959b')
    nr = max(2, round(L / 0.30))
    for i in range(nr):
        x = -L / 2 + L * (i + 0.5) / nr
        k.add('steel', box(0.03, 0.014, W - 0.004).drop('pz nz'), at=(x, yb + 0.016, 0), color='#c9ced2', grain='z')
    # looms: combed bundles, each one a corrugated half-round so that single cables read from below and from the side
    cols = [col, col.shade(0.86), lin('#d5d8da'), col.shade(1.08), lin('#dfa728')]
    n = max(2, int((W - 0.03) / 0.095))
    bw = (W - 0.03) / n
    xs = _run(L, 0.5 if L < 8 else 0.9)     # the renderer refines long edges for baked light on its own
    for b in range(n):
        zc = -W / 2 + 0.015 + bw * (b + 0.5)
        hh = min(0.055, sh * 0.72) * (1.0 if b % 2 == 0 else 0.8)
        m = 6
        cw = (bw - 0.010) / m
        pts = []
        for j in range(m):
            for q in np.linspace(math.pi, 0, 4)[(0 if j == 0 else 1):]:
                pts.append((zc - (bw - 0.010) / 2 + cw * (j + 0.5) + cw / 2 * math.cos(q) * 0.98, hh - cw / 2 + cw / 2 * math.sin(q)))
        bot = [(a, 0.0 - (b_ - hh + cw / 2)) for a, b_ in pts[::-1]]
        sec = [(pts[0][0], 0.0)] + pts + [(pts[-1][0], 0.0)] + bot
        P = np.array([[(x, yb + 0.024 + cw / 2 + b_ + 0.0015 * math.sin(x * 1.9 + b), a + 0.004 * math.sin(x * 1.3 + b * 2)) for x in xs] for a, b_ in sec])
        k.add('rubber', _outward(sheet(P, sharp=100), (None, yb + 0.024 + hh / 2, zc)), color=cols[b % 5], uv='box', cull=False)
        for x in _run(L, 0.6)[1:-1]:
            k.add('fabric', box(0.018, hh + cw * 0.6 + 0.004, bw - 0.006).drop('ny'), at=(x + 0.05 * (b % 3), yb + 0.024 + cw / 2 + hh / 2 - cw * 0.25, zc), color='#17191c')
        for s in (-1, 1):
            k.add('rubber', plane(bw - 0.012, hh).rot(y=90 * s), at=(s * (L / 2 - 0.0005), yb + 0.024 + hh / 2, zc), color='#0c0d0f', cull=False, uv='box')
    for x in _hang_x(L, 1.8):
        if top is not None:
            k.add('metal', hw.channel(0.036, 0.022, d - 0.002, 0.002).rot(y=90), at=(x, yb - 0.023, 0), color='#a9afb5', uv='box')
            for sz in (-1, 1):
                _rod_up(k, x, yb - 0.02, top, sz * (W / 2 + 0.014))


# ───────────────────────────── hand truck ─────────────────────────────

def _pneumatic(k: Kit, x, r, z, w=0.075, rim: Col = '#c9ced2', tread=True) -> None:
    with k.frame(at=(x, 0, z)):
        ri = r * 0.55
        prof = [(ri, -w * 0.30), (r * 0.72, -w * 0.46), (r * 0.86, -w * 0.50), (r * 0.95, -w * 0.40), (r * 0.985, -w * 0.22), (r, 0), (r * 0.985, w * 0.22), (r * 0.95, w * 0.40), (r * 0.86, w * 0.50), (r * 0.72, w * 0.46), (ri, w * 0.30)]
        m = lambda g: g.rot(z=-90).move(0, r, 0)
        k.add('rubber', m(lathe(prof, 26, sharp=50)), color='#1d1f22')
        if tread:
            for i in range(26):
                for s in (-1, 1):
                    a = (i + (0.5 if s > 0 else 0)) / 26 * 360
                    k.add('rubber', box(w * 0.30, 0.0035, r * 0.09, 0).rot(y=s * 24).move(s * w * 0.2, r * 0.989, 0).rot(x=a), at=(0, r, 0), color='#26292d', crevice=0.4)
        for s in (-1, 1):
            g = lathe([(ri * 1.02, w * 0.30), (ri * 1.0, w * 0.34), (ri * 0.9, w * 0.32), (ri * 0.82, w * 0.16), (ri * 0.45, w * 0.20), (ri * 0.36, w * 0.42), (ri * 0.2, w * 0.44), (0.0, w * 0.44)], 22, sharp=32)
            k.add('paint', m(g if s > 0 else g.scale(1, -1, 1)), color=rim)
            for i in range(4):
                a = (i + 0.5) * TAU / 4
                k.add('plastic', disc(ri * 0.11, 10, axis='x').rot(y=0 if s > 0 else 180), at=(s * w * 0.182, r + math.sin(a) * ri * 0.63, math.cos(a) * ri * 0.63), color='#0d0e10', cull=False, crevice=0, uv='box')


@kind('handTruck', budget=8500)
def hand_truck(k: Kit) -> None:
    """0 = tubular steel sack truck with pneumatic tyres · 1 = aluminium delivery truck with stair glides and a crossed
    strap · 2 = ash-and-iron warehouse truck with spoked cast wheels. Stands upright, toe plate to the front (+Z).
    `color` = frame (0), plastic nodes and strap (1), painted boards (2)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 3
    col = k.accent('#a92a20', '#d9812a', '#33564c')
    with k.frame(at=(0, k.y0, 0)):
        if st == 0:
            _sack_truck(k, w, h, d, col)
        elif st == 1:
            _alu_truck(k, w, h, d, col)
        else:
            _wooden_truck(k, w, h, d, col)


def _sack_truck(k: Kit, w, h, d, col) -> None:
    r, tw = min(0.13, h * 0.11), 0.074
    zw = -d / 2 + r + 0.002
    zf = zw + 0.115            # frame plane
    fx = w / 2 - tw - 0.045
    tr = 0.0135
    for s in (-1, 1):
        _pneumatic(k, s * (w / 2 - tw / 2 - 0.002), r, zw, tw, rim='#d5cfbf')
    k.add('metal', cyl(0.010, w - 0.03, seg=12, axis='x'), at=(0, r, zw), color='#a9afb5')
    # frame: two tubes that run up, lean back and close in a pistol-grip loop
    p = fillet([(-fx, 0.03, zf), (-fx, h * 0.72, zf), (-fx * 0.94, h * 0.90, zf - 0.075), (-fx * 0.5, h - tr, zf - 0.14), (fx * 0.5, h - tr, zf - 0.14), (fx * 0.94, h * 0.90, zf - 0.075), (fx, h * 0.72, zf), (fx, 0.03, zf)], 0.075, 6)
    k.add('paint', tube(p, tr, 12, smooth=0), color=col)
    k.add('rubber', tube(fillet([(-fx * 0.62, h * 0.975, zf - 0.128), (-fx * 0.5, h - tr, zf - 0.14), (fx * 0.5, h - tr, zf - 0.14), (fx * 0.62, h * 0.975, zf - 0.128)], 0.03, 5), tr + 0.005, 12, smooth=0), color='#17191c')
    # dished cross straps, for barrels and other heavy subjects
    for y in (0.20, 0.42, 0.64):
        yy = h * y + 0.02
        pts = [(x, yy, zf - 0.030 * (1 - (x / fx) ** 2)) for x in np.linspace(-fx, fx, 9)]
        k.add('paint', sweep(rrect(0.004, 0.034, 0.001, 1), pts, up=(0, 1, 0)), color=col.shade(0.95))
        for s in (-1, 1):
            with k.frame(at=(s * fx, yy, zf)):
                hw.weld(k, (-s * tr, 0.017, 0.004), (-s * tr, -0.017, 0.004), 0.0028, color=col.shade(0.8))
    k.add('paint', cyl(0.009, 2 * fx, seg=10, axis='x', caps='none'), at=(0, h * 0.72, zf), color=col)
    # axle brackets and rear struts
    for s in (-1, 1):
        k.add('paint', prism(round_poly([(zw - 0.028, r - 0.02), (zw + 0.01, r - 0.03), (zf, 0.05), (zf, r + 0.12), (zw - 0.02, r + 0.03)], [0.02, 0.02, 0.003, 0.003, 0.02], 3), 0.005, 0.001, 1).rot(y=-90), at=(s * fx, 0, 0), color=col.shade(0.92), uv='box')
        # stair skids
        k.add('paint', tube(fillet([(s * (fx - 0.002), r + 0.055, zf - 0.004), (s * (fx - 0.045), r + 0.035, zw - 0.012), (s * (fx - 0.045), h * 0.39, zf - 0.060), (s * (fx - 0.045), h * 0.42 + 0.02, zf - 0.024)], 0.04, 4), 0.007, 8, smooth=0), color='#3a4047')
    # toe plate: 6 mm steel, front edge polished by use, corners cut
    td = d / 2 - zf - 0.004
    o = round_poly([(-w * 0.40, 0), (w * 0.40, 0), (w * 0.40, td * 0.72), (w * 0.32, td), (-w * 0.32, td), (-w * 0.40, td * 0.72)], [0.004, 0.004, 0.02, 0.02, 0.02, 0.02], 3)
    k.add('paint', prism([(a, -b) for a, b in o], 0.006, 0.0012, 1).rot(x=-90), at=(0, 0.004, zf), color=col.shade(0.9), uv='box')
    k.add('metal', prism([(-w * 0.31, 0), (w * 0.31, 0), (w * 0.29, 0.03), (-w * 0.29, 0.024)], 0.0004).rot(x=90), at=(0, 0.0074, zf + td - 0.034), color='#a9afb5', cull=False, uv='box')
    k.add('paint', box(w * 0.80, 0.09, 0.005, 0.001, 1), at=(0, 0.052, zf + 0.003 + tr), color=col.shade(0.9))
    for s in (-1, 1):
        k.add('paint', prism([(0, 0), (0.07, 0), (0, 0.075)], 0.005, 0.0008, 1).rot(y=-90), at=(s * w * 0.36, 0.007, zf + tr + 0.004), color=col.shade(0.9), uv='box')
    plate(k, 0.112, 0.034, [('250 KG', 1.0), ('OR ONE ACTION ITEM', 0.5)], at=(0, h * 0.64 + 0.02, zf - 0.0235), ground='#e8e5dc')
    with k.frame(at=(0, 0.052, zf + tr + 0.0058)):
        text(k, 'MIND TOES', 0.028, color='#e9e2cf', stencil=True)
        chips(k, 9, w * 0.72, 0.08, 0.010)


def _alu_truck(k: Kit, w, h, d, col) -> None:
    r, tw = min(0.125, h * 0.105), 0.055
    zw = -d / 2 + r + 0.002
    zf = zw + 0.105
    fx = w / 2 - tw - 0.050
    for s in (-1, 1):
        with k.frame(at=(s * (w / 2 - tw / 2 - 0.002), 0, zw)):
            wheel(k, r, tw, hub='#3a4047', spokes=6, seg=26)
        k.add('metal', cyl(0.009, 0.06, seg=10, axis='x'), at=(s * (w / 2 - tw - 0.02), r, zw), color='#a9afb5')
    k.add('metal', cyl(0.009, 2 * fx + 0.06, seg=10, axis='x', caps='none'), at=(0, r, zw), color='#a9afb5')
    # extruded side rails (grooved), with cast nodes
    rail = [(-0.014, -0.022), (0.014, -0.022), (0.014, -0.006), (0.009, -0.004), (0.009, 0.004), (0.014, 0.006), (0.014, 0.022), (-0.014, 0.022), (-0.014, 0.006), (-0.009, 0.004), (-0.009, -0.004), (-0.014, -0.006)]
    yt = h * 0.76
    for s in (-1, 1):
        k.add('metal', prism(rail, yt - 0.03, 0.0008, 1).rot(x=90), at=(s * fx, 0.03 + (yt - 0.03) / 2, zf), color='#d3d8dc', uv='box', grain='y')
    for i, y in enumerate((0.10, 0.27, 0.46, 0.65)):
        yy = h * y
        k.add('metal', box(2 * fx - 0.02, 0.052, 0.014, 0.004, 2), at=(0, yy, zf - 0.004), color='#d3d8dc', grain='x')
        for s in (-1, 1):
            k.add('plastic', box(0.040, 0.070, 0.056, 0.007, 2), at=(s * fx, yy, zf), color=col if i in (0, 3) else '#2a2e33')
            with k.frame(at=(s * fx, yy, zf + 0.028)):
                hw.bolts(k, [(0, 0.02), (0, -0.02)], 0.0048, 'pan')
    # double-grip loop handle
    tr = 0.0125
    p = fillet([(-fx, yt - 0.06, zf), (-fx, h - tr, zf - 0.02), (fx, h - tr, zf - 0.02), (fx, yt - 0.06, zf)], 0.10, 8)
    k.add('metal', tube(p, tr, 14, smooth=0), color='#d9dde0')
    k.add('rubber', cyl(tr + 0.005, 2 * fx * 0.55, seg=16, axis='x', bevel=0.004), at=(0, h - tr - 0.004, zf - 0.02), color='#17191c')
    q = fillet([(-fx, yt, zf - 0.01), (-fx, yt + 0.02, zf - 0.13), (fx, yt + 0.02, zf - 0.13), (fx, yt, zf - 0.01)], 0.05, 5)
    k.add('metal', tube(q, 0.010, 12, smooth=0), color='#d9dde0')
    k.add('rubber', cyl(0.0145, 2 * fx * 0.5, seg=14, axis='x', bevel=0.003), at=(0, yt + 0.02, zf - 0.13), color='#17191c')
    for s in (-1, 1):   # stair glides, axle hangers
        k.add('plastic', prism(round_poly([(zf - 0.02, r + 0.08), (zw - r * 0.62, r + 0.055), (zw - r * 0.55, r + 0.10), (zf - 0.02, h * 0.42)], [0.004, 0.02, 0.05, 0.004], 4), 0.018, 0.003, 1).rot(y=-90), at=(s * (fx - 0.045), 0, 0), color='#2a2e33', uv='box')
        k.add('metal', prism(round_poly([(zw - 0.024, r - 0.018), (zw + 0.02, r - 0.024), (zf - 0.01, r + 0.0), (zf - 0.01, r + 0.09), (zw - 0.016, r + 0.026)], 0.008, 3), 0.008, 0.001, 1).rot(y=-90), at=(s * (fx + 0.0), 0, 0), color='#b9bec4', uv='box')
    # ribbed cast nose plate
    td = d / 2 - zf - 0.004
    k.add('metal', prism(round_poly([(-w * 0.40, 0), (w * 0.40, 0), (w * 0.36, -td), (-w * 0.36, -td)], [0.004, 0.004, 0.03, 0.03], 4), 0.008, 0.002, 1).rot(x=-90), at=(0, 0.006, zf), color='#c9ced2', uv='box')
    for i in range(7):
        x = (i - 3) * w * 0.105
        k.add('metal', box(0.008, 0.003, td * 0.8, 0.001, 1), at=(x, 0.0112, zf + td * 0.46), color='#d9dde0')
    k.add('metal', box(w * 0.78, 0.07, 0.010, 0.003, 1), at=(0, 0.044, zf + 0.020), color='#c9ced2', grain='x')
    # webbing strap crossed over the frame, cam buckle
    for a, b in (((-fx, h * 0.62), (fx, h * 0.30)), ((fx, h * 0.62), (-fx, h * 0.30))):
        pts = np.array([(a[0], a[1], zf + 0.026), (0, (a[1] + b[1]) / 2, zf + 0.034 + (0.002 if a[0] > 0 else 0)), (b[0], b[1], zf + 0.026)])
        dd = np.array([pts[2][1] - pts[0][1], pts[0][0] - pts[2][0], 0.0])
        dd = dd / np.linalg.norm(dd) * 0.013
        g = sheet(np.array([pts - dd, pts + dd]), sharp=80)
        fn, _ = g.face_normals()
        k.add('fabric', g if fn[:, 2].sum() > 0 else g.flip(), color=col, uv='box', cull=False)
    k.add('metal', box(0.05, 0.034, 0.012, 0.003, 1), at=(0, h * 0.46, zf + 0.043), color='#3a4047')
    with k.frame(at=(0, h * 0.65, zf + 0.0032)):
        text(k, 'LEVERAGE', 0.020, color='#2a2e33', fit=2 * fx - 0.08)


def _wooden_truck(k: Kit, w, h, d, col) -> None:
    r, tw = min(0.12, h * 0.10), 0.05
    zw = -d / 2 + r + 0.002
    zf = zw + 0.12
    fx = w / 2 - tw - 0.050
    # cast-iron wheels with six spokes and a bare worn tread
    for s in (-1, 1):
        with k.frame(at=(s * (w / 2 - tw / 2 - 0.002), 0, zw)):
            k.add('paint', lathe([(r * 0.82, -tw / 2), (r, -tw / 2), (r, tw / 2), (r * 0.82, tw / 2), (r * 0.80, 0), (r * 0.82, -tw / 2)], 26, sharp=35).rot(z=-90).move(0, r, 0), color='#26282b')
            k.add('metal', cyl(r + 0.0006, tw * 0.8, seg=26, axis='x', caps='none'), at=(0, r, 0), color='#8f959b')
            for i in range(6):
                a = i / 6 * TAU + 0.3
                k.add('paint', bar((0, r, 0), (0, r + math.sin(a) * r * 0.84, math.cos(a) * r * 0.84), 0.022, 0.014, 0.004, up=(1, 0, 0), seg=1), color='#26282b')
            k.add('paint', cyl(r * 0.25, tw * 1.1, seg=14, axis='x', bevel=0.004, bseg=1), at=(0, r, 0), color='#26282b')
    k.add('metal', cyl(0.012, w - 0.02, seg=12, axis='x', bevel=0.002, bseg=1), at=(0, r, zw), color='#6d7277')
    # two ash beams, tapering to turned handles that sweep back
    for s in (-1, 1):
        rings = []
        for y, z, a, b, p in ((0.02, zf, 0.021, 0.029, 0.15), (h * 0.55, zf, 0.021, 0.029, 0.15), (h * 0.72, zf - 0.004, 0.020, 0.027, 0.2), (h * 0.80, zf - 0.016, 0.0165, 0.0185, 0.6), (h * 0.86, zf - 0.034, 0.015, 0.0155, 1.0), (h * 0.95, zf - 0.070, 0.0165, 0.0165, 1.0), (h * 0.985, zf - 0.086, 0.0175, 0.0175, 1.0), (h - 0.002, zf - 0.094, 0.010, 0.010, 1.0)):
            pt = []
            for i in range(16):
                t = i / 16 * TAU
                c, n_ = math.cos(t), math.sin(t)
                e = 2 / (2 + (1 - p) * 9)
                pt.append((s * (fx - 0.02 * max(0, (y / h - 0.5))) + a * math.copysign(abs(c) ** e, c), y, z - b * math.copysign(abs(n_) ** e, n_)))
            rings.append(pt)
        k.add('oak', loft(rings, sharp=45), color=grey(0.92 + 0.1 * (s > 0)), grain='y', uv='box')
        # iron shoes and straps
        k.add('paint', box(0.050, 0.11, 0.066, 0.002, 1), at=(s * fx, 0.065, zf), color='#26282b')
        k.add('paint', prism(round_poly([(zw - 0.022, r - 0.022), (zw + 0.02, r - 0.022), (zf - 0.02, 0.06), (zf - 0.02, r + 0.13), (zw - 0.018, r + 0.022)], [0.02, 0.02, 0.003, 0.003, 0.02], 3), 0.008, 0.0015, 1).rot(y=-90), at=(s * fx, 0, 0), color='#26282b', uv='box')
        for y in (0.34, 0.60):
            k.add('paint', box(0.048, 0.022, 0.064, 0.0015, 1), at=(s * fx, h * y, zf), color='#26282b')
            with k.frame(at=(s * fx, h * y, zf + 0.032)):
                hw.screw(k, 0.0055, 'pan', color='#6d7277')
    # painted boards let into the beams, curved iron cross bar above
    for i, y in enumerate((0.16, 0.34, 0.47, 0.60)):
        ww = 2 * fx - 0.040
        hh = 0.09 if i in (0, 3) else 0.058
        k.add('paint', box(ww, hh, 0.020, 0.0025, 2), at=(0, h * y, zf), color=col.shade(k.r(0.94, 1.04)), grain='x')
        with k.frame(at=(0, h * y, zf + 0.0101)):
            chips(k, 4, ww * 0.95, hh, 0.012, color='#c9a77a', slot='birch', edge=True)
    text(k, 'PARCELS DEPT.', 0.030, at=(0, h * 0.60, zf + 0.0104), color='#d9c48a', fit=2 * fx - 0.08, weight=0.15)
    k.add('paint', tube([(-fx, h * 0.70, zf + 0.004), (-fx * 0.5, h * 0.715, zf - 0.028), (fx * 0.5, h * 0.715, zf - 0.028), (fx, h * 0.70, zf + 0.004)], 0.008, 9, 5), color='#26282b')
    td = d / 2 - zf - 0.004
    k.add('metal', prism(round_poly([(-fx - 0.03, 0), (fx + 0.03, 0), (fx * 0.92, -td), (-fx * 0.92, -td)], [0.003, 0.003, 0.015, 0.015], 3), 0.008, 0.002, 1).rot(x=-90), at=(0, 0.005, zf + 0.02 - 0.02), color='#7d8288', uv='box')
    k.add('paint', box(2 * fx + 0.06, 0.06, 0.007, 0.0015, 1), at=(0, 0.036, zf + 0.034), color='#26282b')
    with k.frame(at=(0, 0.036, zf + 0.0376)):
        hw.bolts(k, [(-fx * 0.85, 0), (-fx * 0.3, 0), (fx * 0.3, 0), (fx * 0.85, 0)], 0.006, 'pan', color='#6d7277')


# ───────────────────────────── conveyor ─────────────────────────────

@kind('conveyor', budget=24000)     # about 9 k at the default 3 m; long runs grow with their rollers
def conveyor(k: Kit) -> None:
    """Line section along X; both ends are flush and the roller pitch divides the length, so sections of any size join
    without a visible seam. 0 = gravity rollers between painted channels · 1 = belt conveyor with drive and stop button ·
    2 = skate-wheel conveyor on an open frame. Transport height = top − 0.08 m; the side guides reach the top.
    `color` = channels and legs (0, 2), side covers (1)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 3
    col = k.accent('#c98a1f', '#43606b', '#a5482b')
    guide = min(0.08, h * 0.12)
    top = h - guide
    ch = 0.11
    with k.frame(at=(0, k.y0, 0)):
        iw = d - 0.05
        # side channels, flanges outwards, with a splice plate half at each end
        stations = _run(w, 0.75)
        for s in (-1, 1):
            z = s * (d / 2 - 0.022)
            prof = [(0, 0), (0.020, 0), (0.020, 0.0035), (0.0035, 0.0035), (0.0035, ch - 0.0035), (0.020, ch - 0.0035), (0.020, ch), (0, ch)]
            for x0, x1 in zip(stations[:-1], stations[1:]):
                g = prism([(-s * a, b) for a, b in prof], x1 - x0, 0).drop('nz pz').rot(y=90)
                k.add('paint', g, at=((x0 + x1) / 2, top - ch + 0.012, z), color=col, uv='box', grain='x')
            for e in (-1, 1):
                k.add('paint', box(0.075, ch * 0.62, 0.004, 0.0008, 1).drop('px' if e > 0 else 'nx'), at=(e * (w / 2 - 0.0375), top - ch / 2 + 0.012, z + s * 0.005), color=col.shade(0.88))
                for y in (-0.018, 0.018):
                    with k.frame(at=(e * (w / 2 - 0.035), top - ch / 2 + 0.012 + y, z + s * 0.007), rot=(0, 0 if s > 0 else 180, 0)):
                        hw.screw(k, 0.0065, 'hex')
            # guide rail: C-rail with a plastic wear strip on brackets
            yg = h - 0.020
            for x0, x1 in zip(stations[:-1], stations[1:]):
                k.add('metal', box(x1 - x0, 0.036, 0.012, 0).drop('px nx'), at=((x0 + x1) / 2, yg, s * (d / 2 - 0.011)), color='#c9ced2', grain='x')
                k.add('plastic', box(x1 - x0, 0.022, 0.008, 0).drop('px nx'), at=((x0 + x1) / 2, yg, s * (d / 2 - 0.020)), color='#2f7a55' if st != 1 else '#e4e2da', grain='x')
            nb = max(2, round(w / 0.75))
            for i in range(nb):
                x = -w / 2 + w * (i + 0.5) / nb
                k.add('metal', box(0.030, guide + 0.05, 0.004, 0.0008, 1), at=(x, h - 0.036 - (guide + 0.02) / 2, s * (d / 2 - 0.003)), color='#a9afb5')
                with k.frame(at=(x, top - 0.022, s * (d / 2 - 0.001)), rot=(0, 0 if s > 0 else 180, 0)):
                    hw.screw(k, 0.006, 'hex')
        if st == 0:
            _rollers(k, w, iw - 0.012, top, col)
        elif st == 1:
            _belt(k, w, h, d, iw, top, ch, col)
        else:
            _skates(k, w, iw - 0.012, top, col)
        # cross ties and legs; the legs keep clear of the joints
        n = max(1, round(w / 1.5))
        for i in range(n):
            x = -w / 2 + w * (i + 0.5) / n
            _conveyor_leg(k, x, d, top - ch + 0.012, col, st)
        for i in range(n + 1):
            x = -w / 2 + w * i / n
            x = min(max(x, -w / 2 + 0.16), w / 2 - 0.16)
            k.add('paint', box(0.04, 0.03, d - 0.055, 0.002, 1), at=(x, top - ch + 0.032, 0), color=col.shade(0.9), grain='z')
        bay = w / max(2, round(w / 0.75))     # words sit between two guide brackets
        words = (('KEEP THINGS MOVING', 'ANY THINGS'), ('BELT RUNS WITHOUT', 'WARNING OR REASON'), ('GRAVITY-FED', '(LIKE MORALE)'))[st]
        for i in range(min(2, max(2, round(w / 0.75)) - 1)):
            with k.frame(at=(-w / 2 + bay * (i + 1), top - ch / 2 + 0.012 + (-0.013 if st != 1 else 0), d / 2 - 0.0178)):
                text(k, words[i], 0.024, color='#f0e9d8' if st != 1 else '#d8dde0', stencil=True, fit=bay - 0.12)
        with k.frame(at=(0, top - ch / 2 + 0.012, d / 2 - 0.018)):
            chips(k, 16, w * 0.96, ch * 0.8, 0.012, edge=True)


def _conveyor_leg(k: Kit, x, d, top, col, st) -> None:
    foot = 0.012
    for s in (-1, 1):
        z = s * (d / 2 - 0.045)
        k.add('paint', box(0.050, top * 0.62, 0.036, 0.002, 1), at=(x, top - top * 0.31, z), color=col, grain='y')
        k.add('metal', box(0.040, top * 0.5, 0.028, 0.0015, 1), at=(x, foot + top * 0.25, z), color='#aeb4ba', grain='y')
        for i in range(4):   # height adjustment holes
            for q in (-1, 1):
                k.add('plastic', disc(0.0055, 8, axis='x').rot(y=0 if q > 0 else 180), at=(x + q * 0.0203, foot + top * 0.10 + i * 0.045, z), color='#0a0b0c', cull=False, crevice=0, uv='box')
        with k.frame(at=(x, top * 0.42, z + s * 0.0182), rot=(0, 0 if s > 0 else 180, 0)):
            hw.bolts(k, [(0, 0.0), (0, 0.035)], 0.007, 'hex')
        k.add('metal', box(0.12, 0.007, 0.085, 0.001, 1), at=(x, 0.0035, z), color='#a9afb5')
        for q in (-1, 1):
            k.add('metal', hex_nut(0.011, 0.009).rot(x=90), at=(x + q * 0.042, 0.0115, z), color=hw.ZINC)
            k.add('metal', cyl(0.0055, 0.018, seg=7), at=(x + q * 0.042, 0.016, z), color='#8f959b')
        # gusset to the channel
        k.add('paint', prism([(-0.10, 0), (0.10, 0), (0.025, -0.09), (-0.025, -0.09)], 0.004, 0.0008, 1), at=(x, top + 0.002, z + s * 0.020), color=col.shade(0.92), uv='box')
    for y in (0.24, 0.60):
        k.add('paint', box(0.036, 0.036, d - 0.12, 0.002, 1), at=(x, top * y, 0), color=col.shade(0.94), grain='z')


def _rollers(k: Kit, w, L, top, col) -> None:
    n = max(3, round(w / 0.095))
    p = w / n
    r = min(0.027, p * 0.40)
    for i in range(n):
        x = -w / 2 + p * (i + 0.5)
        dead = i == n // 3      # one that has not turned since the reorganisation
        k.add('metal', cyl(r, L - 0.012, seg=12, axis='z', bevel=0.0025, bseg=1), at=(x, top - r, 0), color='#c4c9cd' if not dead else '#8a6a55', grain='z')
        for s in (-1, 1):
            k.add('plastic', cyl(r * 0.72, 0.010, seg=8, axis='z', caps='none'), at=(x, top - r, s * (L / 2 - 0.002)), color='#22252a')
            k.add('metal', cyl(0.0072, 0.010, seg=6, axis='z', caps='top' if s > 0 else 'bottom'), at=(x, top - r, s * (L / 2 + 0.024)), color='#9aa0a6', rot=(0, 0, k.r(0, 60)))


def _skates(k: Kit, w, L, top, col) -> None:
    n = max(3, round(w / 0.115))
    p = w / n
    r = 0.024
    m = max(3, round(L / 0.12))
    for i in range(n):
        x = -w / 2 + p * (i + 0.5)
        k.add('metal', cyl(0.004, L + 0.03, seg=6, axis='z', caps='none'), at=(x, top - r, 0), color='#a9afb5')
        for j in range(m):
            z = (j - (m - 1) / 2 + (0.25 if i % 2 else -0.25)) * L / m * 0.94
            k.add('plastic' if (i + j) % 7 else 'metal', cyl(r, 0.016, seg=13, axis='z'), at=(x, top - r, z), color='#2b3036' if (i + j) % 7 else '#c4c9cd')
        for s in (-1, 1):
            k.add('metal', cyl(0.007, 0.008, seg=6, axis='z', caps='top' if s > 0 else 'bottom'), at=(x, top - r, s * (L / 2 + 0.024)), color='#9aa0a6')


def _belt(k: Kit, w, h, d, iw, top, ch, col) -> None:
    k.overflow[4] = 0.02     # stop button
    # slider bed, belt with a faint herringbone and return strand
    for x0, x1 in zip(_run(w, 0.5)[:-1], _run(w, 0.5)[1:]):
        k.add('rubber', plane(x1 - x0, iw - 0.03, 1, 3, axis='y'), at=((x0 + x1) / 2, top, 0), color='#26292d', uv='box', cull=False, crevice=0.6)
    v, f = [], []
    np_ = round(w / 0.10)
    for i in range(np_):
        x = -w / 2 + w * (i + 0.5) / np_
        for s in (-1, 1):
            a = len(v)
            v += [(x - 0.004, top + 0.0009, 0.0), (x + 0.004, top + 0.0009, 0.0), (x + 0.034, top + 0.0009, s * (iw / 2 - 0.025)), (x + 0.026, top + 0.0009, s * (iw / 2 - 0.025))]
            f.append((a, a + 1, a + 2, a + 3) if s < 0 else (a + 3, a + 2, a + 1, a))
    g = Geo(v, f)
    fn, _ = g.face_normals()
    k.add('rubber', Geo(v, [q if y > 0 else q[::-1] for q, y in zip(f, fn[:, 1])]), color='#383c41', uv='box', cull=False, crevice=0)
    for s in (-1, 1):
        k.add('metal', box(w, 0.012, 0.016, 0).drop('px nx'), at=(0, top - 0.004, s * (iw / 2 - 0.008)), color='#b9bec4', grain='x')
        # cover panels under the channel, 0.75 m each
        n = max(1, round(w / 0.75))
        for i in range(n):
            x = -w / 2 + w * (i + 0.5) / n
            k.add('paint', box(w / n - 0.002, 0.075, 0.003, 0.0008, 1), at=(x, top - ch - 0.026, s * (d / 2 - 0.026)), color=col.shade(0.94), grain='x')
            for q in (-0.4, 0.4):
                with k.frame(at=(x + q * w / n, top - ch - 0.046, s * (d / 2 - 0.0245)), rot=(0, 0 if s > 0 else 180, 0)):
                    hw.screw(k, 0.005)
    for x0, x1 in zip(_run(w, 0.75)[:-1], _run(w, 0.75)[1:]):
        k.add('rubber', plane(x1 - x0, iw - 0.03).rot(x=90), at=((x0 + x1) / 2, top - ch - 0.055, 0), color='#1b1d20', cull=False, uv='box')
    # drive: geared motor slung underneath, control box, pull cord along the side
    nl = max(1, round(w / 1.5))
    leg = -w / 2 + w * (nl - 0.5) / nl
    mx, bx = max(leg - 0.27, -w / 2 + 0.1), min(leg + 0.15, w / 2 - 0.08)
    with k.frame(at=(mx, top - ch - 0.13, 0.0)):
        k.add('paint', cyl(0.062, 0.21, seg=20, axis='z', bevel=0.008), at=(0, 0, 0.06), color='#3a4047')
        for i in range(10):
            k.add('paint', cyl(0.069, 0.004, seg=20, axis='z'), at=(0, 0, -0.01 + i * 0.015), color='#3a4047')
        k.add('paint', box(0.15, 0.15, 0.12, 0.012, 2), at=(0, 0, -0.10), color='#3a4047')
        k.add('paint', box(0.07, 0.05, 0.09, 0.006, 1), at=(0.03, 0.075, 0.07), color='#2a2e33')
        plate(k, 0.05, 0.03, [('0.75 KW', 1), ('ON GOOD DAYS', 0.6)], at=(-0.063, 0.01, 0.07), rot=(0, -90, 0), screws=False)
        k.add('rubber', tube([(0.05, 0.08, 0.10), (0.12, 0.05, 0.16), (0.20, 0.02, 0.20), (bx - mx - 0.05, 0.03, d / 2 - 0.07)], 0.006, 7, 5), color='#17181a')
    with k.frame(at=(bx, top - ch - 0.105, d / 2 - 0.045)):
        k.add('paint', box(0.13, 0.17, 0.062, 0.005, 2), color='#d5d2c8')
        with k.frame(at=(0, 0, 0.031)):
            k.add('plastic', cyl(0.026, 0.006, seg=20, axis='z', bevel=0.0015, bseg=1), at=(0, 0.035, 0.003), color=YELLOW)
            k.add('plastic', lathe([(0.010, 0.0), (0.010, 0.010), (0.021, 0.013), (0.022, 0.018), (0.017, 0.024), (0, 0.026)], 20, sharp=40).rot(x=90), at=(0, 0.035, 0.004), color='#b3261c')
            for q, c in ((-1, (0.25, 2.2, 0.5)), (1, (0.5, 0.35, 0.05))):
                k.add('glow', disc(0.0075, 12, axis='z'), at=(q * 0.028, -0.025, 0.0022), color=c, cull=False)
                k.add('metal', torus(0.009, 0.0018, 14, 5).rot(x=90), at=(q * 0.028, -0.025, 0.0018), color='#b9bec4', cull=False)
            text(k, 'STOP', 0.011, at=(0, 0.071, 0.0004), color='#22262b')
            text(k, 'GO     GO?', 0.008, at=(0, -0.045, 0.0004), color='#22262b')
            text(k, 'ASK FACILITIES', 0.0065, at=(0, -0.066, 0.0004), color='#22262b', fit=0.11)
        k.add('paint', box(0.03, 0.07, 0.03), at=(0, 0.115, -0.01), color='#a9afb5')


# ───────────────────────────── parcel cage ─────────────────────────────

@kind('parcelCage', budget=18000)
def parcel_cage(k: Kit) -> None:
    """Roll cage on casters. 0 = open-fronted galvanised cage, two thirds full, webbing across the front · 1 = locked
    security cage, painted, crammed · 2 = canvas mail hopper on a steel frame. `color` = webbing (0), frame (1), canvas (2)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 3
    col = k.accent('#a5481d', '#2f5d73', '#b9a67c')
    with k.frame(at=(0, k.y0, 0)):
        if st == 2:
            return _mail_hopper(k, w, h, d, col)
        r = 0.055
        H = 0.0
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.065), 0, sz * (d / 2 - 0.075))):
                    H = plate_caster(k, r, k.r(-24, 24) + (180 if sz < 0 else 0), brake=sz > 0 and sx < 0, swivel=sz < 0)
        fr = col if st == 1 else lin('#c4c9cd')
        slot = 'paint' if st == 1 else 'metal'
        # base: tray with a moulded deck
        k.add(slot, prism(rrect(w - 0.004, d - 0.004, 0.018, 3), 0.032, 0.0022, 1, holes=[rrect(w - 0.064, d - 0.064, 0.012, 2)]).rot(x=-90), at=(0, H + 0.016, 0), color=fr, uv='box')
        k.add('plastic', prism(rrect(w - 0.05, d - 0.05, 0.012, 3), 0.016, 0.003, 1).rot(x=-90), at=(0, H + 0.030, 0), color='#3a4047', uv='box')
        y0 = H + 0.040
        t = 0.013
        # bent tube frames with welded mesh: back, two sides (front: door or webbing)
        X, Z = w / 2 - t - 0.002, d / 2 - t - 0.002
        def panel_(L, at, yaw, top_h=h, slot_=slot, mesh=True):
            with k.frame(at=at, rot=(0, yaw, 0)):
                p = fillet([(-L / 2, H + 0.02, 0), (-L / 2, top_h - t, 0), (L / 2, top_h - t, 0), (L / 2, H + 0.02, 0)], 0.05, 5)
                k.add(slot_, tube(p, t, 10, smooth=0), color=fr)
                if mesh:
                    ph = top_h - y0 - 2 * t - 0.02
                    k.add('metal' if st == 0 else 'paint', wire_grid(L - 0.012, ph, 0.062, 0.115, 0.0022, 4).move(0, y0 + 0.02 + ph / 2, 0), color='#b9bec4' if st == 0 else fr.shade(0.92), uv='box', crevice=0.3)
        panel_(2 * X, (0, 0, -Z), 0)
        for s in (-1, 1):
            panel_(2 * Z - 2 * t - 0.004, (s * X, 0, 0), 90)
        for s in (-1, 1):   # corner clips
            for y in (0.35, 0.75):
                k.add('metal', box(0.034, 0.03, 0.034, 0.003, 1), at=(s * (X - 0.002), H + (h - H) * y, -Z + t), color='#8f959b')
        # load
        lw, ld = 2 * X - 2 * t - 0.03, 2 * Z - 2 * t - 0.03
        fill = (h - y0) * (0.62 if st == 0 else 0.90)
        with k.frame(at=(0, y0, 0.0)):
            _mixed_parcels(k, lw, fill, ld, st)
        if st == 0:
            k.overflow[4] = 0.02      # webbing sags out a little
            for i, y in enumerate((0.34, 0.56, 0.78)):
                yy = H + (h - H) * y
                pts = [(x, yy - 0.018 * (1 - (x / X) ** 2) * (1 + i), Z - 0.004 + 0.016 * (1 - (x / X) ** 2)) for x in np.linspace(-X, X, 9)]
                P = np.array(pts)
                k.add('fabric', sheet(np.array([P - (0, 0.020, 0), P + (0, 0.020, 0)]), sharp=80), color=col.shade(0.95 + 0.05 * i), uv='box', cull=False)
                for s in (-1, 1):
                    k.add('metal', torus(t + 0.004, 0.003, 12, 6), at=(s * X, yy, Z), color='#8f959b', cull=False)
                with k.frame(at=(X * 0.42, yy - 0.015 * (1 + i), Z + 0.010), rot=(0, 4, 3)):     # cam buckle: frame, bar, lever, the loose end
                    k.add('metal', prism(rrect(0.050, 0.054, 0.004, 2), 0.004, 0.0010, 1, holes=[rrect(0.036, 0.042, 0.002, 1)]), at=(0, 0, 0.003), color='#c2a24a', uv='box')
                    k.add('metal', cyl(0.0035, 0.046, seg=7), at=(-0.012, 0, 0.006), color='#9aa0a6')
                    k.add('metal', box(0.024, 0.036, 0.004, 0.0014, 1), at=(0.007, 0, 0.0095), rot=(0, -14, 0), color='#c2a24a')
                    k.add('fabric', sheet(np.array([[(-0.030, -0.020 - 0.055 * q, 0.004 + 0.012 * math.sin(q * 2.8)), (0.008, -0.020 - 0.055 * q, 0.004 + 0.012 * math.sin(q * 2.8))] for q in np.linspace(1, 0, 6)]), sharp=80), at=(0, 0, 0.004), color=col.shade(0.9), uv='box', cull=False)
            for s in (-1, 1):
                k.add(slot, cyl(t, h - H - 0.02, seg=10), at=(s * X, H + 0.02 + (h - H - 0.02) / 2 - 0.012, Z), color=fr)
            plate(k, 0.22, 0.12, [('SIZE M', 1.3), 'OR SIMILAR'], at=(w / 2 + 0.0, h - 0.24, 0), rot=(0, 90, 0), ground='#e6e2d6', border=True, t=0.002)
        else:
            # hinged half doors with hasp, padlock and a mesh lid
            k.overflow[4] = 0.016
            for s in (-1, 1):
                L = X - 0.004
                with k.frame(at=(s * (X / 2 + 0.001), 0, Z)):
                    p = fillet([(-L / 2, y0 + 0.01, 0), (-L / 2, h - t, 0), (L / 2, h - t, 0), (L / 2, y0 + 0.01, 0)], 0.03, 4, closed=True)
                    k.add('paint', tube(p, 0.010, 9, smooth=0, closed=True), color=fr)
                    ph = h - y0 - 0.05
                    k.add('paint', wire_grid(L - 0.01, ph, 0.062, 0.115, 0.0022, 4).move(0, y0 + 0.018 + ph / 2, 0), color=fr.shade(0.92), uv='box', crevice=0.3)
                    k.add('paint', box(L - 0.01, 0.045, 0.012, 0.002, 1), at=(0, H + (h - H) * 0.48, 0.002), color=fr)
                for y in (0.18, 0.5, 0.84):
                    k.add('metal', cyl(0.009, 0.05, seg=10), at=(s * X, H + (h - H) * y, Z + 0.006), color='#8f959b')
            yy = H + (h - H) * 0.48
            k.add('metal', box(0.12, 0.03, 0.005, 0.0015, 1), at=(0, yy, Z + 0.012), color='#b9bec4')
            with k.frame(at=(0.03, yy + 0.008, Z + 0.021), rot=(0, 0, 4)):
                padlock(k, 1.25)
            k.add('paint', wire_grid(2 * X, 2 * Z, 0.062, 0.115, 0.0022, 4).rot(x=-90), at=(0, h - 0.012, 0), color=fr.shade(0.92), uv='box', crevice=0.3)
            plate(k, 0.26, 0.15, [('CONFIDENTIAL', 1.0), ('SURPLUS', 1.0), ('PLEASE STOP LOOKING', 0.45)], at=(-X * 0.5, h * 0.74, Z + 0.011), ground='#e6e2d6', ink='#8c2219', border=True, t=0.002)


def _mixed_parcels(k: Kit, w, h, d, st) -> None:
    """Parcels of every sort, stacked to fill w × h × d from y = 0: cartons, mail sacks, tubes, padded bags."""
    y = 0.0
    q = k.ri(0, 5)
    while y < h - 0.10:
        lh = min(h - y, k.r(0.20, 0.33))
        if h - y - lh < 0.11:
            lh = h - y
        cells = _split(k, -w / 2, w / 2, -d / 2, d / 2, 0.56, 0.2)
        for x0, x1, z0, z1 in cells:
            cw, cd = x1 - x0 - 0.008, z1 - z0 - 0.008
            ch = lh * (k.r(0.80, 0.99) if y + lh < h - 0.05 else k.r(0.62, 1.0) if st else 0.985)
            at = ((x0 + x1) / 2, y, (z0 + z1) / 2)
            if (q * 3) % 7 == 4 and cw > 0.2:
                g = box(cw * 0.97, ch, cd * 0.97).subdivide(3).deform(lambda p: p * np.array([1, 1, 1]) * (1 - 0.13 * ((2 * p[:, 0:1] / cw) ** 2 * (2 * p[:, 1:2] / ch) ** 2 + (2 * p[:, 2:3] / cd) ** 2 * (2 * p[:, 1:2] / ch) ** 2))).noise(0.022, 7, q)
                k.add('fabric', g.shade(80), at=(at[0], y + ch / 2, at[2]), color=('#b9a67c', '#8c8f86')[q % 2], uv='box')
                with k.frame(at=(at[0], y + ch * 0.52, z1 + 0.004)):
                    text(k, 'MAIL', min(0.07, ch * 0.3), color='#33302a', stencil=True, fit=cw * 0.6)
            else:
                tc = (None, '#b3261c', None, '#3f7f86', None)[q % 5]
                fc = [0] if z1 > d / 2 - 0.02 else []
                fc += [90] if x1 > w / 2 - 0.02 else []
                fc += [270] if x0 < -w / 2 + 0.02 else []
                goods_carton(k, cw, ch, cd, at, k.r(-1.0, 1.0), q, tone=(1.2, 1.36, 1.0, 1.28, IVORY)[q % 5], tape_col=tc, faces=tuple(fc))
            q += 1
        y += lh
    # loose things on top of the pile
    if st == 0:
        k.add('cardboard', cyl(0.036, min(0.52, w * 0.8), seg=14, axis='x'), at=(-0.02, y + 0.034, -d * 0.18), rot=(0, 14, 0), color=grey(1.5))
        for s in (-1, 1):
            k.add('plastic', cyl(0.0365, 0.014, seg=14, axis='x').move(s * (min(0.52, w * 0.8) / 2 - 0.004), 0, 0).rot(y=14), at=(-0.02, y + 0.034, -d * 0.18), color='#e8e5dc')
        k.add('paper', box(0.26, 0.022, 0.19, 0.010, 2).noise(0.004, 12, 2), at=(w * 0.12, y + 0.009, d * 0.16), rot=(0, -18, 0), color='#c9973f')


def _mail_hopper(k: Kit, w, h, d, col) -> None:
    r = 0.05
    H = 0.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.07), 0, sz * (d / 2 - 0.08))):
                H = plate_caster(k, r, k.r(-24, 24) + (180 if sz < 0 else 0), brake=sz > 0 and sx > 0, swivel=sz < 0)
    k.add('birch', box(w - 0.03, 0.024, d - 0.03, 0.003, 1), at=(0, H + 0.012, 0), grain='x', color='#d7d0c4', faces={f: 'ply' for f in ('px', 'nx', 'pz', 'nz')})
    t = 0.012
    X, Z = w / 2 - t - 0.004, d / 2 - t - 0.004
    yt = h - t - 0.004
    ring = [(X, -Z), (X, Z), (-X, Z), (-X, -Z)]
    k.add('metal', tube(fillet([(a, yt, b) for a, b in ring], 0.05, 5, closed=True), t, 10, closed=True, smooth=0), color='#aeb4ba')
    for a, b in ring:
        k.add('metal', cyl(t * 0.9, yt - H - 0.02, seg=10, caps='none'), at=(a * 0.955, H + 0.02 + (yt - H - 0.02) / 2, b * 0.945), color='#aeb4ba')
        k.add('metal', lathe([(0.024, 0), (0.024, 0.006), (0.014, 0.010), (0.014, 0.03)], 14, sharp=35), at=(a * 0.955, H + 0.024, b * 0.945), color='#8f959b')
    # canvas bag: rolled over the rail, bellies out, leather corners
    o = np.array(rrect(2 * X + 0.004, 2 * Z + 0.004, 0.05, 5))
    o = np.vstack([o, o[:1]])
    L_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(o, axis=0), axis=1))])
    m_ = 46
    base = [(float(np.interp(q, L_, o[:, 0])), float(np.interp(q, L_, o[:, 1]))) for q in np.linspace(0, L_[-1], m_ + 1)[:-1]]
    levels = [(yt - 0.10, 1.012, 0.0), (yt - 0.05, 1.020, 0.0), (yt + 0.006, 1.022, 0.0), (yt + t + 0.003, 1.000, 0.0), (yt + 0.004, 0.955, 0), (yt - 0.06, 0.945, 0.0)]
    P = [[(a * f, y, -b * f) for a, b in base] for y, f, _ in levels]
    P = np.array(P)
    P = np.concatenate([P, P[:, :1]], axis=1)
    k.add('fabric', sheet(P, sharp=60), color=col.shade(0.92), uv='box', cull=False)
    yb = H + 0.030
    body = []
    for i in range(9):
        q = i / 8
        y = yb + (yt - 0.05 - yb) * q
        belly = 0.965 + 0.022 * math.sin(q * math.pi) - 0.05 * (1 - q) ** 3
        row = []
        for j, (a, b) in enumerate(base):
            t_ = j / m_ * TAU
            calm = 1 - 0.75 * math.exp(-(a / (0.5 * X)) ** 2) * (b > 0)      # the lettered front hangs straight
            fold = (0.014 * math.sin(5 * t_ + q * 2.0) * (1 - q * 0.6) + 0.009 * math.sin(9 * t_ + q * 6) * (1 - q * 0.5) + 0.005 * math.sin(17 * t_ - q * 5)) * calm
            sag = -0.030 * math.exp(-((q - 0.10) / 0.10) ** 2) + 0.012 * math.sin(q * 9 + 4 * t_) * (1 - q) * calm
            f = belly + fold + sag * 0.6
            row.append((a * f, y - 0.006 * math.sin(3 * t_) * (1 - q), -b * f))
        body.append(row)
    B_ = np.array(body)
    B_ = np.concatenate([B_, B_[:, :1]], axis=1)
    k.add('fabric', sheet(B_, sharp=70), color=col, uv='box', cull=False)
    # lacing eyelets, webbing bands, leather patches
    for s in (-1, 1):
        for i in range(max(4, round(w / 0.12))):
            nn = max(4, round(w / 0.12))
            x = -X * 0.86 + 2 * X * 0.86 * i / (nn - 1)
            k.add('brass', torus(0.008, 0.0028, 10, 5).rot(x=90), at=(x, yt - 0.078, s * (Z * 1.018 + 0.003)), cull=False)
        for x in (-X * 0.55, X * 0.55):
            pts = np.array([(x, yb + (yt - 0.10 - yb) * q, s * (Z * (0.968 + 0.024 * math.sin(q * math.pi) - 0.05 * (1 - q) ** 3) + 0.010)) for q in np.linspace(0, 1, 7)])
            g = sheet(np.array([pts - (0.022, 0, 0), pts + (0.022, 0, 0)]), sharp=80)
            fn, _ = g.face_normals()
            k.add('fabric', g if fn[:, 2].sum() * s > 0 else g.flip(), color='#6b4a2f', uv='box', cull=False)
    with k.frame(at=(0, yb + (yt - yb) * 0.52, Z * 0.992 + 0.013)):
        s = min(0.13, (yt - yb) * 0.16)
        text(k, 'MAIL', s, at=(0, s * 0.55, 0), color='#2b2f3a', stencil=True, fit=X * 0.92, weight=0.2)
        text(k, 'REAL, ON PAPER', s * 0.30, at=(0, -s * 0.45, 0), color='#2b2f3a', stencil=True, fit=X * 0.92)
    # contents, heaped just below the rim
    k.add('fabric', plane(2 * X * 0.93, 2 * Z * 0.93, axis='y'), at=(0, yt - 0.16, 0), color=col.shade(0.35), cull=False, uv='box', crevice=0)
    yy = yt - 0.155
    for i in range(16):
        ww, dd = k.r(0.16, 0.26), k.r(0.11, 0.18)
        md = math.hypot(ww, dd) / 2
        rx_, rz_ = max(0.0, X * 0.92 - md), max(0.0, Z * 0.92 - md)
        x, z = k.r(-rx_, rx_), k.r(-rz_, rz_)
        c = k.choice(('#ece6d6', '#e2d3ad', '#d8dde0', '#c9973f', '#ece6d6', '#b6c7c9'))
        with k.frame(at=(x, yy + 0.006 * i + 0.012, z), rot=(k.r(-16, 16), k.r(0, 360), k.r(-14, 14))):
            k.add('paper', box(ww, k.r(0.004, 0.02), dd, 0.0015, 1), color=c)
            if i % 2:
                k.add('paint', plane(0.022, 0.026, axis='y'), at=(ww / 2 - 0.018, 0.0125, -dd / 2 + 0.022), color=k.choice(('#a92a20', '#2b5f94', '#2f7a55')), cull=False, uv='box', crevice=0)
    k.add('cardboard', cyl(0.034, 0.5, seg=14), at=(X * 0.62, yt - 0.10, -Z * 0.5), rot=(-10, 0, -12), color=grey(1.5))
    k.add('plastic', cyl(0.0345, 0.012, seg=14).move(0, 0.246, 0).rot(x=-10, z=-12), at=(X * 0.62, yt - 0.10, -Z * 0.5), color='#e8e5dc')
    k.overflow[2] = 0.17   # a poster tube looks out


# ───────────────────────────── ladders ─────────────────────────────

@kind('ladder', budget=9000)
def ladder(k: Kit) -> None:
    """0 = fibreglass step ladder with tool tray · 1 = painter's wooden step ladder, dripped on by three redecorations ·
    2 = fixed steel wall ladder with stand-off brackets and, above 2.6 m, a safety hoop cage (back = −Z on the wall) ·
    3 = rolling warehouse steps with handrails. Climbing side = +Z. `color` = rails (0), splashes (1), steel (2), frame (3)."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 4
    col = k.accent('#d0701f', '#d8577f', '#d9a428', '#2f6a58')
    with k.frame(at=(0, k.y0, 0)):
        [_step_ladder, _painters_ladder, _wall_ladder, _warehouse_steps][st](k, w, h, d, col)


def _lerp(a, b, t):
    return a + (b - a) * t


def _step_ladder(k: Kit, w, h, d, col) -> None:
    ty = h - 0.055                       # top cap
    zt, zf, zb = -d * 0.06, d / 2 - 0.052, -d / 2 + 0.040
    xt, xb = w * 0.33, w / 2 - 0.020
    n = max(3, round((ty) / 0.30))
    # front rails: pultruded channels, splayed
    for s in (-1, 1):
        a, b = np.array([s * xb, 0.02, zf]), np.array([s * xt, ty, zt + 0.055])
        prof = [(-0.036, 0), (0.036, 0), (0.036, -0.020), (0.032, -0.020), (0.032, -0.004), (-0.032, -0.004), (-0.032, -0.020), (-0.036, -0.020)]
        g = sweep([(x_, y_ * 1.0) for x_, y_ in prof], [a, (a + b) / 2, b], up=(s, 0, 0))
        k.add('plastic', solid(g), color=col, uv='box', grain='y')
        a2, b2 = np.array([s * (xb - 0.02), 0.02, zb]), np.array([s * (xt - 0.022), ty + 0.004, zt - 0.045])
        g = sweep([(x_ * 0.72, y_ * 0.9) for x_, y_ in prof], [a2, (a2 + b2) / 2, b2], up=(s, 0, 0))
        k.add('plastic', solid(g), color=col.shade(0.96), uv='box', grain='y')
        # rubber shoes on hinged aluminium boots
        for p, sz in ((a, 1.0), (a2, 0.75)):
            k.add('metal', box(0.030, 0.07, 0.085 * sz, 0.003, 1), at=(p[0], 0.050, p[2]), color='#b9bec4')
            k.add('rubber', box(0.040, 0.020, 0.10 * sz, 0.004, 1), at=(p[0], 0.010, p[2]), color='#17191c')
        # spreader bars, folded flat links with a centre pivot
        y = h * 0.46
        q0 = _lerp(a, b, y / ty)
        q1 = _lerp(a2, b2, y / ty)
        mid = (q0 + q1) / 2 - (0, 0.012, 0)
        for u, v_ in ((q0, mid), (mid, q1)):
            k.add('metal', bar(u - (s * 0.026, 0, 0), v_ - (s * 0.026, 0, 0), 0.0035, 0.020, 0.0008, up=(0, 1, 0)), color='#c4c9cd')
        k.add('metal', cyl(0.009, 0.010, seg=10, axis='x'), at=mid - (s * 0.026, 0, 0), color='#8f959b')
    # treads: ribbed aluminium, riveted knees
    for i in range(1, n):
        t = i / n
        y = ty * t
        z = _lerp(zf, zt + 0.055, y / ty)
        x = _lerp(xb, xt, y / ty) - 0.006
        k.add('metal', box(2 * x, 0.026, 0.085, 0.003, 1), at=(0, y, z), color='#cdd2d6', grain='x')
        for r_ in range(5):
            k.add('metal', box(2 * x - 0.03, 0.0022, 0.005), at=(0, y + 0.0138, z - 0.03 + r_ * 0.015), color='#9aa0a6', grain='x')
        for s in (-1, 1):
            with k.frame(at=(s * (_lerp(xb, xt, y / ty) + 0.0006), y, z), rot=(0, 90 * s, 0)):
                hw.bolts(k, [(-0.02, 0), (0.02, 0)], 0.0055, 'pan', color='#d3d8dc')
            k.add('metal', prism([(0, 0), (0.055, 0), (0, -0.055)], 0.003).scale(-s, 1, 1), at=(s * (x - 0.002), y - 0.013, z), color='#b9bec4', uv='box')
    for i in (1, 2, 3):
        y = ty * i / 4
        x = _lerp(xb - 0.02, xt - 0.022, y / ty)
        z = _lerp(zb, zt - 0.045, y / ty)
        k.add('metal', bar((-x, y, z), (x, y, z), 0.010, 0.034, 0.002, up=(0, 1, 0)), color='#c4c9cd')
    # moulded top cap with tool slots, a magnet dish, and what is in it
    cw = 2 * xt + 0.075
    cd = 0.21
    k.add('plastic', prism(rrect(cw, cd, 0.03, 4), 0.055, 0.008, 2, holes=[ellipse(0.034, 0.034, 12), [(x + cw * 0.28, y) for x, y in rrect(0.018, 0.10, 0.006, 2)]]).rot(x=-90), at=(0, h - 0.0275, zt), color='#1f2226', uv='box')
    k.add('plastic', prism(rrect(0.11, 0.13, 0.02, 3), 0.0006).rot(x=-90).drop('ny'), at=(-cw * 0.27, h + 0.0002, zt), color='#121416', cull=False, uv='box', crevice=0)
    for i in range(5):
        k.add('metal', hex_nut(0.006, 0.005) if i % 2 else cyl(0.0024, 0.03, seg=6, axis='x'), at=(-cw * 0.27 + k.r(-0.035, 0.035), h + 0.003, zt + k.r(-0.045, 0.045)), rot=(90 if i % 2 else 0, k.r(0, 180), 0), color='#c9ced2')
    k.overflow[2] = 0.03
    with k.frame(at=(0, h - 0.028, zt + cd / 2 + 0.0002)):
        text(k, 'NOT A STEP', 0.020, color=YELLOW, fit=cw * 0.7, weight=0.2)
    s = 1
    y = ty * 0.60
    p = _lerp(np.array([xb, 0.02, zf]), np.array([xt, ty, zt + 0.055]), y / ty)
    lean = math.atan2(xb - xt, ty) / DEG
    with k.frame(at=(p[0] + 0.0012, y, p[2]), rot=(0, 90, 0)):
        with k.frame(rot=(-0.0, 0, math.atan2(zf - zt - 0.055, ty) / DEG)):
            with k.frame(rot=(-lean, 0, 0)):
                k.add('paper', plane(0.046, 0.15), at=(0, 0, 0.0004), color='#efe9da', uv='box', cull=False, crevice=0)
                k.add('paint', plane(0.046, 0.022), at=(0, 0.064, 0.0007), color='#dfa728', uv='box', cull=False, crevice=0)
                text(k, 'CAREER', 0.0085, at=(0, 0.064, 0.0009), color='#1b1d20')
                for j, tt in enumerate(('GOES UP', 'COMES', 'DOWN', 'FASTER')):
                    text(k, tt, 0.0060, at=(0, 0.036 - j * 0.014, 0.0007), color='#1b1d20', fit=0.04)


def _painters_ladder(k: Kit, w, h, d, col) -> None:
    zt, zf, zb = -0.02, d / 2 - 0.033, -d / 2 + 0.025
    xt, xb = w * 0.30, w / 2 - 0.016
    ty = h - 0.026
    n = max(3, round(ty / 0.27))
    wood = PINE.shade(0.94)
    paints = [col, lin('#e9e4d6'), lin('#3f7f86'), lin('#c98a1f')]

    def splash(n_, L, at, rot):
        with k.frame(at=at, rot=rot):
            for _ in range(n_):
                c = paints[k.ri(0, 3)] if k.r() < 0.6 else col
                x, y, r = k.r(-L[0] / 2, L[0] / 2), k.r(-L[1] / 2, L[1] / 2), 0.004 + 0.016 * k.r() ** 2.5
                p1, p2 = k.r(0, TAU), k.r(0, TAU)
                drops = [(x, y, r)] + ([(x + r * 1.7 * math.cos(p1), y + r * 1.7 * math.sin(p1), r * 0.22)] if r > 0.007 else [])
                for x_, y_, r_ in drops:
                    m = 12 if r_ > 0.008 else 7
                    v = []
                    for i in range(m):
                        q = i / m * TAU
                        rr = r_ * (1 + 0.13 * math.sin(2 * q + p1) + 0.10 * math.sin(3 * q + p2))
                        v.append((min(max(x_ + rr * math.cos(q), -L[0] / 2), L[0] / 2), min(max(y_ + rr * math.sin(q), -L[1] / 2), L[1] / 2), 0.0007))
                    k.add('gloss', Geo(v, [list(range(m))]), color=c, cull=False, uv='box', crevice=0)
    for s in (-1, 1):
        for (xa, za, xb_, zb_, hh, ww) in ((xb, zf, xt, zt + 0.036, 0.062, 0.022), (xb - 0.024, zb, xt - 0.024, zt - 0.030, 0.045, 0.020)):
            a, b = np.array([s * xa, 0.0, za]), np.array([s * xb_, ty, zb_])
            g = bar(a - (b - a) * 0.0, b, hh, ww, 0.003, up=(1, 0, 0), seg=1)
            v = g.v.copy()
            v[:, 1] = np.clip(v[:, 1], 0.001, ty)
            k.add('oak', g._like(v), color=wood.shade(k.r(0.92, 1.03)), uv='box', grain='y')
    for i in range(1, n):
        y = ty * i / n
        z = _lerp(zf, zt + 0.036, i / n)
        x = _lerp(xb, xt, i / n) - 0.009
        worn = 0.9 if i < 4 else 1.0
        k.add('oak', box(2 * x, 0.020, 0.090, 0.003, 2), at=(0, y, z), color=wood.shade(worn * k.r(0.94, 1.02)), grain='x')
        k.add('oak', bar((-x, y - 0.024, z - 0.02), (x, y - 0.024, z - 0.02), 0.012, 0.026, 0.0015, seg=1), color=wood.shade(0.93), grain='x', uv='box')
        splash(8 if i < n - 2 else 13, (2 * x - 0.02, 0.080), (0, y + 0.0102, z), (-90, 0, 0))
        splash(5, (2 * x - 0.02, 0.018), (0, y, z + 0.0452), (0, 0, 0))
        for s in (-1, 1):    # steel tie rod ends under every other tread
            if i % 2:
                k.add('metal', cyl(0.006, 0.004, seg=8, axis='x'), at=(s * (_lerp(xb, xt, i / n) + 0.013), y - 0.028, z + 0.004), color='#8f959b')
        if i % 2:
            k.add('metal', cyl(0.003, 2 * x + 0.02, seg=6, axis='x', caps='none'), at=(0, y - 0.028, z + 0.004), color='#8f959b')
    # rear frame: rungs and a diagonal
    pts = {}
    for i, t in enumerate((0.12, 0.45, 0.78)):
        x, z = _lerp(xb - 0.024, xt - 0.024, t), _lerp(zb, zt - 0.030, t)
        k.add('oak', bar((-x, ty * t, z - 0.004), (x, ty * t, z - 0.004), 0.016, 0.045, 0.002, seg=1), color=wood.shade(0.95), grain='x', uv='box')
        pts[i] = (x, ty * t, z - 0.013)
    a, b = pts[0], pts[1]
    k.add('oak', bar((-a[0] * 0.92, a[1], a[2] - 0.004), (b[0] * 0.92, b[1], b[2] - 0.004), 0.010, 0.035, 0.0015, seg=1), color=wood.shade(0.9), grain='x', uv='box')
    # top board, hinges, cord between the frames, S-hook with a paint tin lid
    k.add('oak', box(2 * xt + 0.09, 0.026, 0.17, 0.004, 2), at=(0, h - 0.013, zt), color=wood, grain='x')
    splash(18, (2 * xt + 0.06, 0.15), (0, h + 0.0002, zt), (-90, 0, 0))
    ring = [(0.043 * math.cos(q), h + 0.0009, zt + 0.043 * math.sin(q)) for q in np.linspace(0.3, 5.7, 20)]
    ri = [(p[0] * 0.93, p[1], zt + (p[2] - zt) * 0.93) for p in ring]
    g = sheet(np.array([ring, ri]), sharp=80)
    fn, _ = g.face_normals()
    k.add('gloss', g if fn[:, 1].sum() > 0 else g.flip(), color=col, cull=False, uv='box', crevice=0)
    for s in (-1, 1):
        k.add('metal', box(0.004, 0.09, 0.055, 0.001, 1), at=(s * (xt + 0.012), ty - 0.055, zt), color='#8f959b')
        k.add('metal', cyl(0.007, 0.014, seg=10, axis='x'), at=(s * (xt + 0.014), ty - 0.045, zt), color='#6d7277')
        t = 0.33
        p0 = (s * _lerp(xb, xt, t) - s * 0.012, ty * t, _lerp(zf, zt + 0.036, t) - 0.03)
        p1 = (s * _lerp(xb - 0.024, xt - 0.024, t) - s * 0.004, ty * t, _lerp(zb, zt - 0.03, t) + 0.022)
        k.add('fabric', tube(hw.drape(p0, p1, 0.05, 6), 0.0036, 6, 3), color='#d9ccb0')
    # a long run of paint down one rail
    a, b = np.array([xb, 0.0, zf]), np.array([xt, ty, zt + 0.036])
    ln = np.linalg.norm(b - a)
    for q in range(4):
        t0 = k.r(0.35, 0.85)
        L = k.r(0.05, 0.16)
        c = _lerp(a, b, t0)
        dd = (a - b) / ln
        off = np.array([0.0112, 0.0022, 0])
        ww = 0.004
        zz = k.r(-0.018, 0.018)
        v = [c + off + (0, 0, zz - ww), c + off + (0, 0, zz + ww), c + off + dd * L + (0, 0, zz + ww * 0.9), c + off + dd * (L + 0.006) + (0, 0, zz), c + off + dd * L + (0, 0, zz - ww * 0.9)]
        g = Geo(v, [(4, 3, 2, 1, 0)])
        fn, _ = g.face_normals()
        k.add('gloss', g if fn[0][0] > 0 else g.flip(), color=paints[q % 4], cull=False, uv='box', crevice=0)


def _wall_ladder(k: Kit, w, h, d, col) -> None:
    cage = h > 2.6 and d > 0.5
    rw = min(w, 0.55)
    zl = -d / 2 + (0.18 if d > 0.24 else d - 0.03)
    if not cage and d > 0.24:
        zl = d / 2 - 0.028 if d < 0.45 else zl
    x = rw / 2 - 0.044
    k.overflow[4] = 0.03         # the notice hangs in front of the rungs
    k.gap = max(0.02, d, w)      # without a cage the rungs stand 18 cm off the wall whatever the box says
    top = h - 0.02
    for s in (-1, 1):
        ys = np.linspace(0, top, max(2, int(h / 0.6)) + 1)
        for y0, y1 in zip(ys[:-1], ys[1:]):
            k.add('paint', box(0.012, y1 - y0, 0.052, 0.0).drop('py ny'), at=(s * x, (y0 + y1) / 2, zl), color=col, grain='y')
        k.add('paint', box(0.012, 0.02, 0.052, 0.004, 2), at=(s * x, h - 0.012, zl), color=col)
        nb = max(2, round(h / 1.3) + 1)
        for i in range(nb):
            y = 0.18 + (top - 0.36) * i / (nb - 1)
            L = zl + d / 2
            k.add('paint', bar((s * (x + 0.009), y, zl + 0.012), (s * (x + 0.009), y, -d / 2 + 0.004), 0.006, 0.05, 0.001, seg=1), color=col.shade(0.92))
            k.add('paint', box(0.07, 0.11, 0.007, 0.0015, 1), at=(s * (x + 0.006), y, -d / 2 + 0.0035), color=col.shade(0.92))
            with k.frame(at=(s * (x + 0.006), y, -d / 2 + 0.007)):
                hw.bolts(k, [(0.018 * s, 0.036), (0.018 * s, -0.036)], 0.0085, 'hex')
            with k.frame(at=(s * (x + 0.012), y, zl), rot=(0, 90 * s, 0)):
                hw.bolts(k, [(0, 0.012), (0, -0.012)], 0.0065, 'hex')
        k.add('paint', box(0.06, 0.008, 0.10, 0.0015, 1), at=(s * x, 0.004, zl), color=col.shade(0.92))
    n = max(2, round((top - 0.15) / 0.28))
    for i in range(n):
        y = 0.24 + (top - 0.34) * i / (n - 1)
        k.add('metal', cyl(0.0125, 2 * x - 0.010, seg=10, axis='x', caps='none'), at=(0, y, zl), color='#aeb4ba')
        for s in (-1, 1):
            k.add('paint', torus(0.0132, 0.0032, 10, 5).rot(z=90), at=(s * (x - 0.007), y, zl), color=col.shade(0.86), crevice=0.5)
        # polished by hands and boots in the middle, knurled sleeves
        k.add('rubber', cyl(0.0138, x * 1.1, seg=10, axis='x', caps='none'), at=(0, y, zl), color='#2a2d31' if i % 2 == 0 else '#33373c')
    if cage:
        R = min(0.36, (d / 2 - zl) / 2 + 0.02, w / 2 - 0.005)
        zc = d / 2 - R - 0.004
        y0 = 2.2
        nh = max(2, round((h - y0 - 0.05) / 0.7) + 1)
        a = np.linspace(-128, 128, 17) * DEG
        ringp = lambda y, rr: [(rr * math.sin(q), y, zc + rr * math.cos(q)) for q in a]
        for i in range(nh):
            y = y0 + (h - 0.06 - y0) * i / (nh - 1)
            rr = R * (1.06 if i == 0 else 1.0) if w / 2 > R * 1.06 else R
            p = [(-x, y, zl)] + ringp(y, rr) + [(x, y, zl)]
            P = np.array(p)
            k.add('paint', sweep([(-0.003, -0.022), (0.003, -0.022), (0.003, 0.022), (-0.003, 0.022)], P, up=(0, 1, 0)), color=col, uv='box')
        for q in np.linspace(-105, 105, 7) * DEG:
            k.add('paint', bar((R * 0.985 * math.sin(q), y0 - 0.02, zc + R * 0.985 * math.cos(q)), (R * 0.985 * math.sin(q), h - 0.03, zc + R * 0.985 * math.cos(q)), 0.030, 0.005, 0, up=(math.sin(q), 0, math.cos(q)), seg=1), color=col.shade(0.96))
    # notice wired to a rung
    rung = (top - 0.34) / (n - 1)
    with k.frame(at=(0, 0.24 + rung * (min(4, n - 2) + 0.42), zl + 0.022)):
        plate(k, 0.24, 0.15, [('NO ACCESS', 1.0), ('ABOVE YOUR GRADE', 0.6)], ground='#ece7da', ink='#8c2219', border=True, screws=False)
        for s in (-1, 1):
            k.add('metal', torus(0.014, 0.0012, 10, 4).rot(z=90), at=(s * 0.09, 0.072, -0.012), color='#b9bec4', cull=False)


def _warehouse_steps(k: Kit, w, h, d, col) -> None:
    rail = min(0.95, h * 0.42)
    ph = h - rail                      # platform height
    n = max(2, round(ph / 0.24))
    pd = max(0.24, d * 0.30)           # platform depth
    z0, z1 = d / 2 - 0.03, -d / 2 + pd
    x = w / 2 - 0.022
    tr = 0.0145
    run = (z0 - z1) / max(1, n - 1)
    for s in (-1, 1):
        # stringer frames: front tube climbs, rear leg vertical, base runner
        p = fillet([(s * x, 0.05, z0), (s * x, 0.24, z0), (s * x, ph, z1 + 0.02), (s * x, ph + rail - tr, z1 + 0.0), (s * x, ph + rail - tr, -d / 2 + tr + 0.004), (s * x, 0.06, -d / 2 + tr + 0.004)], 0.07, 5)
        k.add('paint', tube(p, tr, 12, smooth=0), color=col)
        # hand rail parallel to the flight
        q = fillet([(s * x, 0.30, z0 - 0.01), (s * x, 0.30 + 0.62, z0 - 0.01), (s * x, ph + rail * 0.62, z1 + 0.03)], 0.07, 5)
        k.add('paint', tube(q, tr * 0.86, 10, smooth=0), color=col)
        k.add('paint', rod((s * x, 0.10, z0 - 0.02), (s * x, 0.10, -d / 2 + 0.03), tr * 0.86, 10), color=col.shade(0.94))
        k.add('paint', rod((s * x, ph + rail * 0.48, z1), (s * x, ph + rail * 0.48, -d / 2 + 0.02), tr * 0.8, 10), color=col)
        k.add('paint', rod((s * x, 0.12, z0 - 0.06), (s * x, ph * 0.92, -d / 2 + 0.02), tr * 0.7, 8), color=col.shade(0.94))
        for zz, rr in ((z0 - 0.03, 0.048), (-d / 2 + 0.07, 0.048)):
            with k.frame(at=(s * (x - 0.034), 0, zz)):
                wheel(k, rr, 0.026, tyre='#23262a', hub='#9aa1a8', axle_r=0.005, seg=16)
                for e in (-1, 1):
                    k.add('metal', box(0.003, 0.085, 0.044, 0.001, 1), at=(e * 0.0185, rr + 0.028, 0), color='#b4bac0')
                k.add('metal', box(0.040, 0.004, 0.044, 0.001, 1), at=(0, rr + 0.069, 0), color='#b4bac0')
    k.add('paint', cyl(tr, 2 * x, seg=12, axis='x', caps='none'), at=(0, ph + rail - tr, -d / 2 + tr + 0.004), color=col)
    k.add('paint', cyl(tr * 0.8, 2 * x, seg=10, axis='x', caps='none'), at=(0, ph + rail * 0.48, -d / 2 + 0.02), color=col)
    for zz in (z0 - 0.02, -d / 2 + 0.03):
        k.add('paint', cyl(tr * 0.86, 2 * x, seg=10, axis='x', caps='none'), at=(0, 0.10, zz), color=col.shade(0.94))
    for a, b in ((-1, 1), (1, -1)):
        k.add('metal', bar((a * x, 0.14, -d / 2 + 0.020), (b * x, ph - 0.10, -d / 2 + 0.020 + 0.004 * a), 0.003, 0.022, 0.0006, up=(0, 1, 0), seg=1), color='#a9afb5')
    # treads: folded grating with a yellow nosing
    for i in range(n):
        y = ph * (i + 1) / n
        last = i == n - 1
        dd = pd - 0.01 if last else max(0.16, run * 0.95)
        z = -d / 2 + 0.01 + dd / 2 if last else z0 - 0.02 - run * i - dd / 2 + 0.06
        z = min(z, d / 2 - 0.004 - dd / 2)
        W = 2 * x - 2 * tr - 0.002
        k.add('metal', box(W, 0.030, dd, 0.002, 1), at=(0, y - 0.015, z), color='#a9afb5', grain='x')
        k.add('perf', plane(W - 0.02, dd - 0.045, axis='y'), at=(0, y + 0.0006, z - 0.012), color='#c4c9cd', cull=False, crevice=0)
        dark(k, W - 0.02, dd - 0.045, at=(0, y + 0.0003, z - 0.012), rot=(-90, 0, 0), color='#24272b')
        k.add('paint', box(W, 0.006, 0.028, 0.001, 1), at=(0, y + 0.0015, z + dd / 2 - 0.015), color=YELLOW)
        for q in range(5):
            xx = (q - 2) * W / 5
            k.add('paint', Geo([(xx - 0.018, y + 0.0050, z + dd / 2 - 0.028), (xx + 0.002, y + 0.0050, z + dd / 2 - 0.028), (xx + 0.018, y + 0.0050, z + dd / 2 - 0.002), (xx - 0.002, y + 0.0050, z + dd / 2 - 0.002)], [(3, 2, 1, 0)]), color='#1b1d20', cull=False, uv='box', crevice=0)
        if i < 3:
            with k.frame(at=(0, y - 0.016, z + dd / 2 + 0.0002)):
                text(k, ('STEP 1: AIM', 'STEP 2: ALIGN', 'STEP 3: ASK')[i], 0.014, color='#22262b', fit=W * 0.7)
    # safety chain across the top of the flight
    p = hw.drape((-x, ph + rail * 0.52, z1 + 0.01), (x, ph + rail * 0.52, z1 + 0.01), 0.07, 8)
    for i, (a, b) in enumerate(zip(p[:-1], p[1:])):
        a, b = np.array(a), np.array(b)
        m = max(1, int(np.linalg.norm(b - a) / 0.026))
        for j in range(m):
            c = a + (b - a) * (j + 0.5) / m
            g = tube([(0.017 * math.cos(q), 0.0075 * math.sin(q), 0) for q in np.linspace(0, TAU, 9)[:-1]], 0.0026, 4, closed=True, smooth=0)
            ang = math.atan2(b[1] - a[1], b[0] - a[0]) / DEG
            k.add('plastic', g.rot(x=90 if j % 2 else 0).rot(z=ang), at=c, color='#d9a428' if (i + j) % 4 < 2 else '#1b1d20', cull=False)


# ───────────────────────────── cable drum ─────────────────────────────

@kind('cableSpool', budget=14500)
def cable_spool(k: Kit) -> None:
    """0 = timber drum standing on its rims with chocks, black cable · 1 = steel reel on a stand, coloured flex ·
    2 = big drum lying on its side as a table. Axis along Z (0, 1) or up (2); the box should be about as wide as high for
    0 and 1, as wide as deep for 2. `color` = cable."""
    w, h, d = k.w, k.h, k.d
    st = k.v % 3
    col = k.accent('#2a2d31', '#c4502f', '#3f7f86')
    with k.frame(at=(0, k.y0, 0)):
        if st == 2:
            R = min(w, d) / 2 - 0.003
            k.overflow[2] = 0.016    # bolt heads
            with k.frame(at=(0, h / 2 + 0.006, 0), rot=(-90, 0, 0)):
                _timber_drum(k, R, h - 0.012, col, table=True)
        elif st == 0:
            R = min(w, h) / 2 - 0.002
            k.overflow[4] = k.overflow[5] = 0.013   # bolt heads
            with k.frame(at=(0, R, 0), rot=(0, 0, k.r(-20, 20))):
                _timber_drum(k, R, d, col)
            for s in (-1, 1):    # wedges under the front rim and the back rim
                for z in (-1, 1):
                    o = [(0, 0), (0.13, 0), (0.13, 0.010), (0.01, 0.062)]
                    x0 = math.sqrt(max(0, R * R - (R - 0.055) ** 2)) - 0.012
                    k.add('oak', prism([(s * (x0 + a), b) for a, b in o], 0.05, 0.002, 1), at=(0, 0, z * (d / 2 - 0.030)), color=PINE.shade(0.85), grain='x', uv='box')
            k.gap = max(0.02, h - 2 * R + 0.02, w - 2 * R)
        else:
            _steel_reel(k, w, h, d, col)


def _wound(k: Kit, r0, L, dia, color: Col, slot='rubber', seg=34, fill=1.0) -> None:
    """Top layer of tightly wound cable (axis Z): ropes as a scalloped surface, last layer only partly laid."""
    n = min(28, max(3, int(L / dia)))
    dia = L / n
    full = n if fill >= 1 else max(2, int(n * fill))
    pr = []
    for i in range(n):
        up = dia * 0.86 if i < full else 0.0
        z = -L / 2 + dia * (i + 0.5)
        for q in ((-0.5, -0.27, 0.0, 0.27, 0.5) if n < 20 else (-0.49, -0.2, 0.2, 0.49)):
            pr.append((r0 + up + dia * 0.5 * (math.sqrt(max(0.0, 1 - (2 * q) ** 2)) * 0.92), z + q * dia * 0.98))
    g = lathe([(r, y) for r, y in pr], seg, sharp=75).rot(x=90)
    # lay angle: every turn climbs by one cable width
    k.add(slot, g, color=color, uv='box', cull=False)


def _timber_drum(k: Kit, R, L, col, table=False) -> None:
    """Axis Z, centred on the origin."""
    t = 0.042 if R > 0.3 else 0.026
    core = R * 0.42
    inner = L - 2 * t
    for s in (-1, 1):
        # flange: two crossed layers of planks cut to a circle
        for layer in (0, 1):
            n = max(5, round(2 * R / 0.14))
            pw = 2 * R / n
            z = s * (L / 2 - t * (0.25 if layer == 0 else 0.75))
            for i in range(n):
                y0, y1 = -R + pw * i + 0.0012, -R + pw * (i + 1) - 0.0012
                m = 5
                right = [(math.sqrt(max(0.0, R * R - y * y)), y) for y in np.linspace(y0, y1, m)]
                left = [(-a, b) for a, b in right[::-1]]
                o = [p for p in right + left]
                o = [p for j, p in enumerate(o) if j == 0 or abs(p[0] - o[j - 1][0]) + abs(p[1] - o[j - 1][1]) > 1e-4]
                if len(o) < 3:
                    continue
                if layer == 0:
                    g = prism(o, t * 0.5 - 0.0006, 0.0014, 1)
                else:
                    g = prism(o, t * 0.5 - 0.0006).rot(z=90)
                k.add('oak', g, at=(0, 0, z), color=PINE.shade(k.r(0.62, 0.92) * (0.9 if layer else 1.0)), grain='x' if layer == 0 else 'y', uv='box', uvo=(k.r(0, 4), k.r(0, 4)))
        zf = s * L / 2
        flip = (0, 0 if s > 0 else 180, 0)
        with k.frame(at=(0, 0, zf), rot=flip):
            # nails in two rings, steel hub plate, through bolts, axle hole
            v, f = [], []
            for rr, cnt in ((R * 0.92, 22), (R * 0.47, 12)):
                for i in range(cnt):
                    a = i / cnt * TAU + 0.1
                    if cnt < 20 and abs(math.sin(a)) > 0.55:      # not through the lettering
                        continue
                    f.append([len(v) + q for q in range(6)])
                    v += [(rr * math.cos(a) + 0.0045 * math.cos(q * TAU / 6), rr * math.sin(a) + 0.0045 * math.sin(q * TAU / 6), 0.0004) for q in range(6)]
            k.add('metal', Geo(v, f), color='#6a6663', cull=False, uv='box', crevice=0)
            hp = min(0.11, R * 0.28)
            k.add('steel', prism([(hp * math.cos(a), hp * math.sin(a)) for a in np.linspace(0, TAU, 9)[:-1] + TAU / 16], 0.006, 0.001, 1, holes=[ellipse(hp * 0.72, hp * 0.72, 16)]).drop('nz'), at=(0, 0, 0.003), color='#b9bec4', uv='box')
            k.add('plastic', disc(hp * 0.37, 16, axis='z'), at=(0, 0, 0.0006), color='#060606', cull=False, crevice=0, uv='box')
            for i in range(4):
                a = (i + 0.5) * TAU / 4
                with k.frame(at=(core * 0.86 * math.cos(a), core * 0.86 * math.sin(a), 0)):
                    k.add('steel', cyl(0.020, 0.003, seg=14, axis='z'), at=(0, 0, 0.0015), color='#a9afb5')
                    k.add('metal', cyl(0.0125, 0.010, seg=6, axis='z'), at=(0, 0, 0.007), color=hw.ZINC)
            if not table or s > 0:
                ts = min(0.085, R * 0.20)
                ink = '#2a211a'
                text(k, 'ROLL ME' if not table else 'TABLE 4', ts, at=(0, R * 0.66, 0.0006), color=ink, stencil=True, fit=R * 0.98, weight=0.19)
                text(k, 'BUT NOT THIS WAY' if not table else '(TEMPORARY, SINCE 1998)', ts * 0.42, at=(0, R * 0.66 - ts * 0.92, 0.0006), color=ink, stencil=True, fit=R * 1.10)
                with k.frame(at=(0, -R * 0.62, 0.0006), rot=(0, 0, 0)):
                    text(k, '300 M - 7 M USED', ts * 0.46, color=ink, stencil=True, fit=R * 1.0)
                # direction arrow, curved
                a = np.linspace(158, 206, 9) * DEG
                rr = R * 0.80
                g = sheet(np.array([[((rr + e) * math.cos(q), (rr + e) * math.sin(q), 0.0006) for q in a] for e in (-0.008, 0.008)]), sharp=80)
                fn, _ = g.face_normals()
                k.add('paint', g if fn[:, 2].sum() > 0 else g.flip(), color=ink, cull=False, uv='box', crevice=0)
                e = a[0]
                tip = [((rr + 0.024) * math.cos(e), (rr + 0.024) * math.sin(e), 0.0006), (rr * math.cos(e - 0.075), rr * math.sin(e - 0.075), 0.0006), ((rr - 0.024) * math.cos(e), (rr - 0.024) * math.sin(e), 0.0006)]
                g = Geo(tip, [(0, 1, 2)])
                fn, _ = g.face_normals()
                k.add('paint', g if fn[0][2] > 0 else g.flip(), color=ink, cull=False, uv='box', crevice=0)
        # steel tyre on the rim
        if not table:
            k.add('steel', lathe([(R + 0.0002, -0.016), (R + 0.0018, -0.016), (R + 0.0018, 0.016), (R + 0.0002, 0.016)], 44, sharp=35).rot(x=90), at=(0, 0, s * (L / 2 - t * 0.5)), color='#8f857a', cull=False)
    wr = core + (R - core) * (0.62 if not table else 0.34)
    dia = max(0.024 if R > 0.3 else 0.015, inner / 26)
    _wound(k, wr, inner - 0.002, dia, col, fill=0.7, seg=36)
    # the free end, stapled to the flange
    a0 = 60 * DEG
    zz = inner / 2 - dia * 0.7
    re = wr + dia * 1.35
    pts = [(re * math.cos(a0 + q), re * math.sin(a0 + q), zz - 0.012 * i) for i, q in enumerate((0.0, 0.25, 0.5, 0.75))]
    k.add('rubber', tube(pts, dia * 0.46, 9, 5), color=col)
    e = np.array(pts[0])
    k.add('metal', cyl(dia * 0.50, 0.02, seg=10).align((math.sin(a0), -math.cos(a0), 0), e), color='#c9784a')
    k.add('gloss', cyl(dia * 0.52, 0.035, seg=10, caps='none').align((math.sin(a0), -math.cos(a0), 0.1), np.array(pts[0]) * 0.3 + np.array(pts[1]) * 0.7), color='#a92a20')


def _steel_reel(k: Kit, w, h, d, col) -> None:
    """Pressed-steel reel on an A-stand with a crank and a brake."""
    base = 0.05
    R = min((h - base) / 2 - 0.004, w / 2 - 0.02)
    cy = h - R - 0.004
    L = d - 0.11
    st = lin('#3a4047')
    # stand
    for s in (-1, 1):
        z = s * (d / 2 - 0.018)
        for q in (-1, 1):
            k.add('paint', tube([(0, cy, z), (q * w * 0.40, 0.03, z)], 0.013, 10, smooth=0), color=st)
        k.add('paint', rod((-w / 2 + 0.03, 0.016, z), (w / 2 - 0.03, 0.016, z), 0.0145, 10), color=st)
        for q in (-1, 1):
            k.add('rubber', cyl(0.018, 0.04, seg=12, axis='x', bevel=0.003, bseg=1), at=(q * (w / 2 - 0.022), 0.018, z), color='#17191c')
        k.add('paint', cyl(0.036, 0.022, seg=18, axis='z', bevel=0.003), at=(0, cy, z), color=st)
    for q in (-1, 1):
        k.add('paint', rod((q * w * 0.40, 0.03, -d / 2 + 0.018), (q * w * 0.40, 0.03, d / 2 - 0.018), 0.011, 10), color=st)
    k.add('metal', cyl(0.011, d - 0.03, seg=12, axis='z', caps='none'), at=(0, cy, 0), color='#b9bec4')
    # flanges: pressed ribs, lightening holes, rolled rim
    for s in (-1, 1):
        with k.frame(at=(0, cy, s * L / 2), rot=(0, 0 if s > 0 else 180, 0)):
            holes = [[(R * 0.60 * math.cos(a) + x, R * 0.60 * math.sin(a) + y) for x, y in ellipse(R * 0.30, R * 0.30, 12)] for a in np.linspace(0, TAU, 7)[:-1]]
            k.add('metal', prism(ellipse(2 * R - 0.008, 2 * R - 0.008, 44), 0.003, holes=holes), color='#d9dde0', uv='box')
            k.add('metal', torus(R - 0.004, 0.0055, 44, 7).rot(x=90), color='#c9ced2')
            for a in np.linspace(0, TAU, 7)[:-1] + TAU / 12:
                k.add('metal', bar((R * 0.22 * math.cos(a), R * 0.22 * math.sin(a), 0.002), (R * 0.90 * math.cos(a), R * 0.90 * math.sin(a), 0.002), 0.026, 0.008, 0.003, up=(0, 0, 1), seg=1), color='#d3d8db')
            k.add('metal', lathe([(R * 0.24, 0), (R * 0.22, 0.010), (R * 0.12, 0.012), (0.012, 0.012)], 24, sharp=40).rot(x=90), at=(0, 0, 0.0016), color='#c9ced2')
    with k.frame(at=(0, cy, 0)):
        _wound(k, R * 0.66, L - 0.006, 0.0155, col, fill=0.6, seg=30)
        k.add('metal', cyl(R * 0.45, L - 0.004, seg=24, axis='z', caps='none'), color='#a9afb5')
        # flanks of the winding, seen through the lightening holes: layer upon layer
        nl = max(3, round(R * 0.25 / 0.0155))
        dl = R * 0.25 / nl
        pr = [(R * 0.45 + dl * (i + q), 0.0045 * (math.sqrt(max(0.0, 1 - (2 * q - 1) ** 2)) - 1)) for i in range(nl) for q in ((0.02, 0.25, 0.75) if i < nl - 1 else (0.02, 0.25, 0.75, 0.98))]
        for s in (-1, 1):
            g = lathe(pr[::-1], 30, sharp=75)
            g = g if g.face_normals()[0][:, 1].sum() > 0 else g.flip()
            k.add('rubber', g.rot(x=90 * s), at=(0, 0, s * (L / 2 - 0.005)), color=col, uv='box', cull=False)
    # crank, brake screw, plug on the free end hooked over the stand
    with k.frame(at=(0, cy, d / 2 - 0.006), rot=(0, 0, k.r(-60, -20))):
        k.add('metal', box(R * 0.62, 0.022, 0.006, 0.002, 1), at=(R * 0.27, 0, 0.002), color='#b9bec4')
        k.add('metal', cyl(0.015, 0.012, seg=6, axis='z'), at=(0, 0, 0.004), color='#8f959b')
        k.add('rubber', cyl(0.015, 0.075, 0.013, 14, bevel=0.004, axis='z'), at=(R * 0.54, 0, 0.042), color='#17191c')
        k.overflow[4] = 0.08
    pts = [(R * 0.70, cy + R * 0.10, L / 2 - 0.05), (R * 0.86, cy - R * 0.30, L / 2 - 0.02), (R * 0.78, cy - R * 0.75, L / 2 + 0.02), (R * 0.60, 0.09, d / 2 - 0.05), (R * 0.34, 0.036, d / 2 - 0.045)]
    k.add('rubber', tube(pts, 0.0072, 9, 6), color=col)
    with k.frame(at=(R * 0.34 - 0.03, 0.036, d / 2 - 0.045), rot=(0, 0, 4)):
        k.add('rubber', lathe([(0, -0.045), (0.024, -0.045), (0.026, -0.02), (0.020, 0.02), (0.012, 0.04), (0, 0.04)], 16, sharp=45).rot(z=-90), color='#17191c')
        for q in (-1, 1):
            k.add('brass', cyl(0.0025, 0.02, seg=8, axis='x', bevel=0.001, bseg=1), at=(-0.054, 0, q * 0.0095))
    plate(k, min(0.16, w * 0.3), 0.045, [('50 M (47)', 1.0), ('UNWIND FULLY. YOU TOO.', 0.5)], at=(0, 0.055, d / 2 - 0.004), ground='#e6e2d6', screws=False)
    k.add('paint', box(min(0.17, w * 0.32), 0.06, 0.004, 0.001, 1), at=(0, 0.052, d / 2 - 0.0075), color=st)
