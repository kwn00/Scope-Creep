"""Plant room, checkpoint and laboratory: everything with a motor, a pressure, a voltage or an opinion about luggage.

    breakerPanel boiler pump gasCylinders oilDrum workLight floorFan coolingUnit
    labBench warningBeacon cctvCamera stanchion bodyScanner xrayMachine

Variants wrap (v % count). What each one is, and what `color` repaints, stands in the docstring of its kind. Which suits
which level (docs/ART_BIBLE.md):

    SC-101  stanchion 1, 0 · cctvCamera 0, 4 · gasCylinders 3 · floorFan 1, 2 · workLight 2 · oilDrum 4
    SC-102  boiler 3 · breakerPanel 2 · pump 2 · workLight 2, 0 · stanchion 3 · oilDrum 4 · floorFan 0 · gasCylinders 2
    SC-103  breakerPanel 3 · boiler 2 · xrayMachine 1 · oilDrum 0, 1 · floorFan 0 · coolingUnit 1 · cctvCamera 2
            gasCylinders 0, 2 · stanchion 2 · warningBeacon 1 · pump 0 · workLight 3
    SC-104  boiler 0, 1 · breakerPanel 0, 1, 3 · pump 0, 2, 1 · gasCylinders 0 · oilDrum 0, 1, 3 · workLight 0, 3
            floorFan 3 · coolingUnit 3, 2 · warningBeacon 0, 1 · labBench 1 · stanchion 2
    SC-105  labBench 2 · breakerPanel 2 · coolingUnit 1 · cctvCamera 2 · floorFan 1 · boiler 2
    SC-106  bodyScanner 2, 1, 0 · xrayMachine 2, 0 · stanchion 0 · cctvCamera 3, 1 · coolingUnit 0 · breakerPanel 4
            warningBeacon 0 (server hall: the graphite ones; lobby: brass and velvet)
    SC-107  labBench 0, 3 · bodyScanner 3, 1 · xrayMachine 3 · pump 3, 1 · gasCylinders 1 · oilDrum 2 · coolingUnit 2
            warningBeacon 3, 2 · breakerPanel 4 · records: coolingUnit 1, xrayMachine 1, boiler 2
    SC-108  workLight 1, 2 · floorFan 2 · stanchion 3 · oilDrum 4 · gasCylinders 2
    SC-109  stanchion 0 · breakerPanel 2 · cctvCamera 1 · floorFan 1
    SC-110  stanchion 0, 3 · boiler 3 · pump 1 (fountain) · cctvCamera 1, 4 · warningBeacon 3 and labBench 1 (war room)
            coolingUnit 0 · gasCylinders 3 · oilDrum 4

Light: lamps glow as bright as a lamp looks, not as strongly as it shines (a work light gives about a fifth of a ceiling
panel, a beacon far less). Where one has to carry a room, put a baked light in front of it, e.g. for a halogen head
visual.lights { kind: 'spot', color: '#ffc98f', intensity: 34, angle: 52, penumbra: 0.6, beam: 0.35 }.
Glow colours stay well below 1 wherever the hue matters (screens, embers, beacons, light bars): the exposure lifts them about
three times by day and up to eight times in the basement, and what starts at 1 ends white there. Only the sources themselves (filaments, tubes) burn.
One-sided surfaces: a lathe profile runs bottom → top seen from outside, so a cap ends at radius 0 and never starts there.
All small print is cut geometry (kinds/_lettering.py): sharp at any distance.
"""
from __future__ import annotations

import math

import bmesh
import numpy as np
from mathutils import Vector, noise as mnoise

from kit import *

from ._lettering import lettering, text_round, width as text_width
from ._lettering import text as _text

INK = '#1b1d20'
DARK = '#0a0b0c'
BARE = '#8f959b'        # steel showing through worn paint
COPPER = '#d98a63'      # × metal slot
CAST = '#5b6066'        # × metal slot = raw cast iron, machined
IVORY = '#efe7d3'
SAFETY_Y = '#e0a81e'
SAFETY_R = '#b8261b'
BRASS_OLD = (0.66, 0.63, 0.56)  # × brass slot
RED, GREEN, AMBER, BLUE = (0.85, 0.024, 0.008), (0.028, 0.75, 0.11), (0.85, 0.26, 0.014), (0.045, 0.21, 0.95)


# ═════════════════════════════ small helpers ═════════════════════════════

def _led(c, cap=2.6):
    """Signal colours keep their hue only below about 2.6: above, the tone curve turns them white."""
    if isinstance(c, (Color, str)):
        return c
    m = max(c)
    return tuple(float(x) * min(1.0, cap / m) for x in c)


def text(k: Kit, s: str, h: float, *a, **kw) -> None:
    """kinds/_lettering.py text(); in the glow slot the colour is limited, so that signs stay coloured."""
    if kw.get('slot') == 'glow':
        kw['color'] = _led(kw['color'])
    _text(k, s, h, *a, **kw)


def ax(d, roll=0.0) -> np.ndarray:
    """Frame matrix whose local +Y points along `d`."""
    q = Vector((0, 1, 0)).rotation_difference(Vector(d).normalized())
    m = np.array(q.to_matrix())
    if roll:
        c, s = math.cos(roll * DEG), math.sin(roll * DEG)
        m = m @ np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
    return m


def solid(g: Geo) -> Geo:
    """Closed shape with its faces turned outward (lofts: ring direction does not matter)."""
    t = g.triangulate()
    p = g.v[g.lv][t]
    return g if np.einsum('ij,ij->i', p[:, 0], np.cross(p[:, 1], p[:, 2])).sum() >= 0 else g.flip()


def dark(k: Kit, w, h, at=(0, 0, 0), rot=(0, 0, 0), color: Col = DARK) -> None:
    """Never-culled dark sheet behind gaps and openings."""
    k.add('plastic', plane(w, h), at, rot, color, uv='box', cull=False, crevice=0)


def flat(k: Kit, slot, w, h, at, color, rot=(0, 0, 0), lift=0.0005) -> None:
    """Floating printed rectangle, 2 triangles."""
    k.add(slot, plane(w, h).move(z=lift), at, rot, color, uv='box', cull=False, crevice=0)


def dense(g: Geo, step=0.3, axes='xyz') -> Geo:
    """Cut large flat faces every `step` metres. Decor light is baked per vertex: a big panel next to a lamp or in a sun
    patch needs vertices inside it, or its light smears along the triangles."""
    lo, hi = g.bounds()
    cuts = [('xyz'.index(a), v) for a in axes for v in np.linspace(lo['xyz'.index(a)], hi['xyz'.index(a)], max(1, round((hi - lo)['xyz'.index(a)] / step)) + 1)[1:-1]]

    def fn(bm):
        for i, v in cuts:
            no, co = np.zeros(3), np.zeros(3)
            no[i], co[i] = 1.0, v
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=co, plane_no=no)
    return g._bm(fn) if cuts else g


def grime(k: Kit, low=0.62, reach=0.5, tint=(1.0, 0.95, 0.88), mottle=0.1, freq=5.0, top=None):
    """vcol: dirt that collects toward the floor (and `top` = dust multiplier on surfaces that face up), with
    slow blotches. Needs some vertices to work on."""
    y0, o = -k.h / 2, k.r(0, 90)

    def f(P, N):
        t = np.clip((P[:, 1] - y0) / max(reach, 1e-6), 0, 1)
        t = t * t * (3 - 2 * t)
        m = low + (1 - low) * t
        if mottle:
            nz = np.array([mnoise.noise(Vector((p[0] * freq + o, p[1] * freq, p[2] * freq))) for p in np.round(P, 4)])
            m = m * (1 + nz * mottle)
        c = np.outer(m, np.ones(3))
        w = (1 - m)[:, None].clip(0, 1)
        c = c * (1 - w + w * np.array(tint))
        if top is not None:
            up = np.clip(N[:, 1], 0, 1)[:, None] ** 2
            c = c * (1 - up) + c * np.array(top) * up
        return c
    return f


def bolt_geo(r=0.005, h=0.0035, seg=6, washer=True) -> Geo:
    """Cheap hexagon bolt head on the XY plane (washer included), ~30 triangles."""
    hx = prism([(r * math.cos(i * 60 * DEG), r * math.sin(i * 60 * DEG)) for i in range(6)], h).drop('nz').move(z=h / 2 + (r * 0.2 if washer else 0))
    if not washer:
        return hx._like(uv=None)
    ws = cyl(r * 1.45, r * 0.2, seg=10, axis='z', caps='top').move(z=r * 0.1)
    return join([hx._like(uv=None), ws._like(uv=None)])


def bolt_row(k: Kit, pts, r=0.005, color: Col = '#aeb4ba', slot='metal', washer=True, z=0.0) -> None:
    g = [bolt_geo(r, r * 0.75, washer=washer).rot(z=k.r(0, 60)).move(x, y, z) for x, y in pts]
    k.add(slot, join(g), color=color, uv='box', crevice=0.5)


def rivets(k: Kit, pts, r=0.006, color: Col = C.charcoal, slot='paint', seg=8) -> None:
    """Domed rivet heads at (point, normal) pairs."""
    dome = lathe([(r, 0), (r * 0.86, r * 0.36), (r * 0.5, r * 0.6), (0, r * 0.68)], seg, sharp=85)._like(uv=None)
    k.add(slot, join([dome.align(n, p) for p, n in pts]), color=color, uv='box', crevice=0.4)


def chips(k: Kit, n: int, w: float, h: float, size=0.006, color: Col = BARE, slot='metal', edge=True) -> None:
    """Paint chips on a w × h area of the XY plane, along its rim by default."""
    gs = []
    for _ in range(n):
        s = size * k.r(0.35, 1.25)
        x, y = k.r(-w / 2, w / 2), k.r(-h / 2, h / 2)
        if edge:
            if k.r() < w / (w + h):
                y = math.copysign(h / 2 - s * 0.35, y)
            else:
                x = math.copysign(w / 2 - s * 0.35, x)
        m = k.ri(4, 6)
        a0, st = k.r(0, TAU), k.r(1.0, 2.4)
        p = [(x + s * k.r(0.55, 1.0) * st ** 0.5 * math.cos(a0 + i * TAU / m), y + s * k.r(0.55, 1.0) / st ** 0.5 * math.sin(a0 + i * TAU / m), 0.00035) for i in range(m)]
        gs.append(Geo([(min(max(a, -w / 2), w / 2), min(max(b, -h / 2), h / 2), c) for a, b, c in p], [list(range(m))]))
    if gs:
        k.add(slot, join(gs), color=color, uv='box', cull=False, crevice=0)


def streak(k: Kit, x, y, length, w=0.012, color: Col = '#5a3a22', lift=0.0006) -> None:
    """A run of rust or oil down a vertical face: widest near the top, ragged end."""
    n = 5
    L, R = [], []
    for i in range(n + 1):
        t = i / n
        ww = w * (0.55 + 0.45 * math.sin((t + 0.12) * 2.6)) * (1 - t) ** 0.55 + 0.0004
        c = x + w * 0.25 * math.sin(t * 5 + x * 80)
        L.append((c - ww / 2, y - length * t, lift))
        R.append((c + ww / 2, y - length * t, lift))
    k.add('paint', Geo(L + R, [[i, i + 1, n + 2 + i, n + 1 + i] for i in range(n)]), color=color, uv='box', cull=False, crevice=0)


# ───────────────────────────── signs, plates, tags ─────────────────────────────

def lines(k: Kit, rows, h, at=(0, 0, 0), color: Col = INK, fit=None, gap=1.65, slot='paint', align='center', weight=0.17, seg=2, lift=0.0006) -> None:
    """Rows of small print, first row on top, block centred on `at`. A row may be (text, scale)."""
    rs = [(r, 1.0) if isinstance(r, str) else r for r in rows]
    tot = sum(s for _, s in rs) * h * gap
    y = at[1] + tot / 2
    for s, sc in rs:
        y -= sc * h * gap / 2
        if s:
            text(k, s, h * sc, at=(at[0], y, at[2]), color=color, fit=fit, slot=slot, align=align, weight=weight, seg=seg, lift=lift)
        y -= sc * h * gap / 2


def plate(k: Kit, w, h, rows, size=0.012, at=(0, 0, 0), rot=(0, 0, 0), bg: Col = '#d9dcdf', fg: Col = INK, slot='metal', screws=True, r=0.003, t=0.0014) -> None:
    """Engraved or enamelled plate on the XY plane with its screws."""
    with k.frame(at=at, rot=rot):
        k.add(slot, prism(rrect(w, h, r, 3), t, t * 0.3, 1).drop('nz').move(z=t / 2), color=bg, uv='box', grain='x' if slot in ('metal', 'brass') else None)
        lines(k, rows, size, (0, 0, t), fg, fit=w - (0.02 if screws and w > 0.07 else 0.008))
        if screws and w > 0.045:
            q = [(-w / 2 + 0.006, 0), (w / 2 - 0.006, 0)] if h < 0.045 else [(sx * (w / 2 - 0.006), sy * (h / 2 - 0.006)) for sx in (-1, 1) for sy in (-1, 1)]
            k.add('metal', join([disc(0.0026, 7, axis='z').move(x, y, t + 0.0007)._like(uv=None) for x, y in q]), color='#a7adb3', uv='box', cull=False, crevice=0)


def warn(k: Kit, s, glyph='bolt', at=(0, 0, 0), rot=(0, 0, 0), bg: Col = '#f2c230') -> None:
    """Triangular warning sticker, side length s. Glyphs: bolt, bang, hot, fan."""
    with k.frame(at=at, rot=rot):
        R = s / math.sqrt(3)
        tri = lambda q, r: round_poly([(q * math.cos((90 + i * 120) * DEG), q * math.sin((90 + i * 120) * DEG)) for i in range(3)], r, 3)
        k.add('paint', prism(tri(R, s * 0.07), 0.0003).drop('nz px nx py ny').move(z=0.0005), color=INK, uv='box', cull=False, crevice=0)
        k.add('paint', prism(tri(R * 0.8, s * 0.03), 0.0003).drop('nz px nx py ny').move(z=0.0009), color=bg, uv='box', cull=False, crevice=0)
        z = 0.0014
        if glyph == 'bolt':
            p = [(0.06, 0.42), (-0.14, 0.03), (-0.01, 0.05), (-0.07, -0.30), (0.15, 0.13), (0.02, 0.11)]
        elif glyph == 'bang':
            p = [(-0.055, 0.36), (0.055, 0.36), (0.03, -0.04), (-0.03, -0.04)]
            k.add('paint', disc(s * 0.045, 8, axis='z').move(0, -s * 0.13, z), color=INK, cull=False, crevice=0, uv='box')
        elif glyph == 'hot':
            for x in (-0.14, 0, 0.14):
                q = [(x + 0.035 * math.sin(t * 7), -0.02 + 0.28 * t) for t in np.linspace(0, 1, 6)]
                k.add('paint', Geo([(a - 0.018, b, 0) for a, b in q] + [(a + 0.018, b, 0) for a, b in q], [[i, 6 + i, 7 + i, i + 1] for i in range(5)]).scale(s, s, 1).move(z=z), color=INK, cull=False, crevice=0, uv='box')
            p = [(-0.24, -0.12), (0.24, -0.12), (0.24, -0.075), (-0.24, -0.075)]
        else:
            for a in (90, 210, 330):
                q = [(0, 0), (0.07, 0.10), (0.02, 0.24), (-0.10, 0.19)]
                k.add('paint', prism(q, 0.0002).drop('nz px nx py ny').rot(z=a).scale(s, s, 1).move(z=z), color=INK, cull=False, crevice=0, uv='box')
            p = rrect(0.09, 0.09, 0.04, 2)
        if glyph == 'bolt':  # concave: two halves
            for q in ([p[0], p[1], p[5]], [p[1], p[2], p[4], p[5]], [p[2], p[3], p[4]]):
                k.add('paint', prism(q, 0.0002).drop('nz px nx py ny').scale(s, s, 1).move(z=z), color=INK, cull=False, crevice=0, uv='box')
        else:
            k.add('paint', prism(p, 0.0002).drop('nz px nx py ny').scale(s, s, 1).move(z=z), color=INK, cull=False, crevice=0, uv='box')


def tag(k: Kit, w, h, rows, size=0.007, bg: Col = '#f4efe0', head: Col | None = None, title='', roll=None, string=0.03, tilt=6.0, slot='paper') -> None:
    """Card on a string: hangs from the origin, front +Z. `head` = coloured header band with `title`."""
    roll = k.r(-7, 7) if roll is None else roll
    k.add('fabric', tube([(0, 0, 0), (0.002, -string * 0.5, 0.003), (0, -string - 0.004, 0.004)], 0.0007, 4, smooth=3, caps=None), color='#cbbd9a', uv='box', crevice=0)
    with k.frame(at=(0, -string, 0.004), rot=(-tilt, 0, roll)):
        c = min(w * 0.22, 0.012)
        o = [(-w / 2, -h), (w / 2, -h), (w / 2, -c), (w / 2 - c, 0), (-w / 2 + c, 0), (-w / 2, -c)]
        k.add(slot, prism(o, 0.0006), color=bg, uv='box')
        k.add('metal', torus(0.0032, 0.0008, 10, 4).rot(x=90).move(0, -0.0065, 0.0004), color='#c79d4c')
        top = -0.013
        if head is not None:
            hh = max(0.013, size * 2.3)
            flat(k, 'paint', w - 0.004, hh, (0, top - hh / 2, 0.0004), head)
            text(k, title, size * 1.35, at=(0, top - hh / 2, 0.0008), color='#ffffff', fit=w - 0.012, seg=2)
            top -= hh
        lines(k, rows, size, (0, (top - h) / 2, 0.0004), INK, fit=w - 0.009, gap=1.6)


def padlock(k: Kit, s=1.0, body: Col = '#ffffff', slot='brass') -> None:
    """Padlock hanging from the origin (top of the shackle) in the XY plane."""
    w, h, t, r = 0.034 * s, 0.03 * s, 0.014 * s, 0.0112 * s
    top = -0.028 * s
    pts = [(-r, top - 0.002, 0), (-r, -r, 0)] + [(r * math.cos(a * DEG), -r + r * math.sin(a * DEG), 0) for a in (145, 90, 35)] + [(r, -r, 0), (r, top - 0.002, 0)]
    k.add('chrome', tube(pts, 0.003 * s, 6, smooth=0, caps=None), color=C.steel)
    k.add(slot, box(w, h, t, 0.0028 * s, 2), at=(0, top - h / 2, 0), color=body)
    k.add('plastic', disc(0.004 * s, 8, axis='z'), at=(0, top - h * 0.62, t / 2 + 0.0003), color=DARK, cull=False, crevice=0, uv='box')


# ───────────────────────────── plumbing ─────────────────────────────

def pipe(k: Kit, pts, r, color: Col, slot='paint', bend=None, seg=14, caps=None, per=5, **kw) -> None:
    """Bent pipe through corner points, true-arc elbows."""
    p = fillet(pts, bend or r * 2.6, per) if len(pts) > 2 else pts
    k.add(slot, tube(p, r, seg, smooth=0, caps=caps), color=color, uv='box' if slot in ('paint', 'plastic', 'rubber') else 'auto', **kw)


def flange(k: Kit, p, d, r, color: Col, R=None, t=0.012, bolts=6, slot='paint', pair=True, bolt_color: Col = '#9ba1a7', seg=20) -> None:
    """Bolted pipe joint at p along d: two faces, a dark gasket and through-bolts with nuts."""
    R = R or r * 1.75
    with k.frame(at=p, m3=ax(d, k.r(0, 60))):
        g = 0.0016
        prof = [(r * 0.98, -t / 2), (R - 0.001, -t / 2), (R, -t / 2 + 0.001), (R, t / 2 - 0.001), (R - 0.001, t / 2), (r * 0.98, t / 2)]
        neck = [(r * 1.0, -r * 0.35 - t / 2), (r * 1.22, -t / 2)]
        for s in ((-1, 1) if pair else (-1,)):
            off = s * (t / 2 + g) if pair else -t / 2
            k.add(slot, lathe(prof, seg, sharp=40).move(y=off), color=color, uv='box')
            nk = lathe(neck, seg, sharp=60)
            k.add(slot, (nk if s < 0 else nk.scale(1, -1, 1)).move(y=off), color=color, uv='box')
        if pair:
            k.add('rubber', cyl(R * 0.93, g * 2, seg=seg, caps='none'), color='#26292b', crevice=0)
        rb = (r + R) / 2 + r * 0.06
        br = min(0.007, (R - r) * 0.26)
        top = t * (2 if pair else 0) / 2 + (g if pair else 0)
        gs = []
        for i in range(bolts):
            a = (i + 0.5) * TAU / bolts
            x, z = rb * math.cos(a), rb * math.sin(a)
            gs.append(bolt_geo(br, br * 0.8, washer=False).rot(x=-90).move(x, top, z))
            if pair:
                gs.append(bolt_geo(br, br * 0.8, washer=False).rot(x=90).move(x, -top, z))
                gs.append(cyl(br * 0.5, br * 1.0, seg=6, caps='bottom').move(x, -top - br * 1.2, z)._like(uv=None))
        k.add('metal', join(gs), color=bolt_color, uv='box', crevice=0.3)


def handwheel(k: Kit, R, color: Col = SAFETY_R, spokes=5, r=None, dish=0.18, seg=28) -> None:
    """Cast handwheel, axis = +Y, hub on the origin, nut on top."""
    r = r or max(0.004, R * 0.085)
    y = R * dish
    k.add('paint', torus(R - r, r, seg, 8).move(y=y), color=color)
    a0 = k.r(0, 90)
    for i in range(spokes):
        a = a0 * DEG + i * TAU / spokes
        c, s = math.cos(a), math.sin(a)
        p = [(R * 0.14 * c, 0.0, R * 0.14 * s), (R * 0.5 * c, y * 0.35, R * 0.5 * s), ((R - r) * c, y, (R - r) * s)]
        k.add('paint', sweep(rrect(r * 1.5, r * 1.05, r * 0.4, 2), catmull(p, 3), caps=False), color=color)
    k.add('paint', lathe([(0, -R * 0.1), (R * 0.2, -R * 0.1), (R * 0.21, R * 0.06), (R * 0.15, R * 0.12), (0, R * 0.12)], 14, sharp=40), color=color)
    k.add('metal', bolt_geo(R * 0.1, R * 0.09).rot(x=-90).move(y=R * 0.12), color='#b5a37a')


def gate_valve(k: Kit, p, d, up, r, color: Col, wheel: Col = SAFETY_R, wheel_r=None, flanged=True, turn=0.0) -> None:
    """Gate valve at p in a pipe along d, spindle along `up`: wedge body, bonnet, gland, yoke-less rising stem."""
    d, up = np.asarray(d, float), np.asarray(up, float)
    M = np.stack([d, up, np.cross(d, up)], 1)
    W = wheel_r or r * 2.1
    with k.frame(at=p, m3=M):
        k.add('paint', lathe([(r * 1.02, -r * 1.9), (r * 1.3, -r * 1.3), (r * 1.42, 0), (r * 1.3, r * 1.3), (r * 1.02, r * 1.9)], 16, sharp=60).rot(z=-90), color=color, uv='box')
        k.add('paint', solid(loft([[(x, y, z) for x, z in rrect(w, dd, rr, 3)] for y, w, dd, rr in ((-r * 1.35, r * 1.2, r * 1.0, r * 0.4), (-r * 0.6, r * 1.7, r * 1.9, r * 0.5), (r * 1.1, r * 1.8, r * 2.0, r * 0.5), (r * 1.75, r * 1.7, r * 1.9, r * 0.5))], sharp=50)), color=color, uv='box')
        k.add('paint', prism(rrect(r * 2.7, r * 2.9, r * 0.7, 4), r * 0.42, r * 0.06, 1).rot(x=90).move(y=r * 1.95), color=color, uv='box')
        with k.frame(at=(0, r * 2.16, 0), rot=(-90, 0, 0)):
            bolt_row(k, [(sx * r * 1.0, sy * r * 1.1) for sx in (-1, 1) for sy in (-1, 1)], max(0.003, r * 0.17), washer=False)
        k.add('paint', lathe([(r * 0.95, r * 2.1), (r * 0.7, r * 2.7), (r * 0.52, r * 3.3), (r * 0.52, r * 3.5)], 14, sharp=50), color=color, uv='box')
        k.add('brass', prism([(r * 0.6 * math.cos(i * 60 * DEG), r * 0.6 * math.sin(i * 60 * DEG)) for i in range(6)], r * 0.5, r * 0.06, 1).rot(x=90).move(y=r * 3.7), color=BRASS_OLD, uv='box')
        k.add('metal', cyl(r * 0.2, r * 2.4, seg=8, caps='top').move(y=r * 4.9), color='#c4b48c')
        with k.frame(at=(0, r * 4.9, 0), rot=(0, turn, 0)):
            handwheel(k, W, wheel, spokes=5 if W > 0.05 else 4, seg=24)
    if flanged:
        for sg in (-1, 1):
            flange(k, np.asarray(p) + d * sg * r * 2.1, d * sg, r, color, bolts=6, t=max(0.008, r * 0.36), seg=18)


def ball_valve(k: Kit, p, d, up, r, lever: Col = '#c23b2e', closed=False, slot='brass', color: Col = BRASS_OLD) -> None:
    """Small lever valve: hexagon ends, round body, stamped lever (across the pipe when closed)."""
    d, up = np.asarray(d, float), np.asarray(up, float)
    M = np.stack([d, up, np.cross(d, up)], 1)
    with k.frame(at=p, m3=M):
        for s in (-1, 1):
            k.add(slot, prism([(r * 1.45 * math.cos(i * 60 * DEG), r * 1.45 * math.sin(i * 60 * DEG)) for i in range(6)], r * 1.1, r * 0.1, 1).rot(y=90).move(x=s * r * 1.7), color=color, uv='box')
        k.add(slot, lathe([(r * 1.1, -r * 1.3), (r * 1.6, -r * 0.8), (r * 1.7, 0), (r * 1.6, r * 0.8), (r * 1.1, r * 1.3)], 14, sharp=60).rot(z=-90), color=color, uv='box')
        k.add(slot, cyl(r * 0.6, r * 1.1, seg=10).move(y=r * 1.9), color=color)
        with k.frame(at=(0, r * 2.4, 0), rot=(0, 90 if closed else 0, 0)):
            L = max(0.07, r * 6)
            q = [(-r * 0.6, 0, 0), (r * 0.9, 0, 0), (r * 1.9, r * 0.9, 0), (L, r * 1.3, 0)]
            k.add('metal', sweep(rrect(r * 1.0, 0.0026), fillet(q, r * 0.8, 3), up=(0, 1, 0)), color='#c2c7cc')
            k.add('rubber', sweep(rrect(r * 1.15, 0.0062, 0.002, 2), [(L * 0.42, r * 1.02, 0), (L + 0.002, r * 1.31, 0)], up=(0, 1, 0)), color=lever)
            with k.frame(rot=(-90, 0, 0)):
                bolt_row(k, [(0, 0)], r * 0.36, z=0.0015)


def tick_ring(n, r0, r1, w, a0, a1, z=0.0, major=0) -> Geo:
    """Dial marks from angle a0 to a1 (degrees, clockwise from 12 o'clock); every `major`-th is longer and wider."""
    v, f = [], []
    for i in range(n):
        a = (a0 + (a1 - a0) * i / (n - 1)) * DEG
        big = major and i % major == 0
        ra, ww = r0 - (r1 - r0) * 0.7 if big else r0, w * (1.8 if big else 1)
        dx, dy = math.sin(a), math.cos(a)
        o = len(v)
        for rr, s in ((ra, -1), (ra, 1), (r1, 1), (r1, -1)):
            v.append((dx * rr + dy * s * ww / 2, dy * rr - dx * s * ww / 2, z))
        f.append([o, o + 3, o + 2, o + 1])
    g = Geo(v, f)
    return g if g.face_normals()[0][0, 2] > 0 else g.flip()


def arc_band(r0, r1, a0, a1, n=8, z=0.0) -> Geo:
    v = []
    for i in range(n + 1):
        a = (a0 + (a1 - a0) * i / n) * DEG
        v += [(math.sin(a) * r0, math.cos(a) * r0, z), (math.sin(a) * r1, math.cos(a) * r1, z)]
    g = Geo(v, [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2] for i in range(n)])
    return g if g.face_normals()[0][0, 2] > 0 else g.flip()


def gauge(k: Kit, R, val=0.55, name='BAR', rim='brass', rim_color: Col = '#ffffff', face: Col = '#f2ecdc', zone=(0.78, 1.0), depth=None, sub='', numbers=None) -> None:
    """Round instrument on the XY plane, facing +Z: turned rim, printed dial, red zone, needle, flat glass."""
    D = depth or R * 0.62
    n = 40 if R > 0.065 else 26 if R > 0.035 else 18
    k.add(rim, lathe([(R * 0.9, 0), (R * 0.94, D * 0.12), (R * 0.94, D * 0.55), (R, D * 0.6), (R, D * 0.86), (R * 0.95, D), (R * 0.88, D), (R * 0.85, D * 0.84)], n, sharp=40).rot(x=90), color=rim_color, uv='box')
    k.add(rim, disc(R * 0.9, n, axis='z').flip(), color=rim_color, uv='box')
    z = D * 0.8
    f = INK if sum(lin(face).rgb) > 0.6 else '#f1ece0'
    k.add('paint', disc(R * 0.87, n, axis='z').move(z=z), color=face, uv='box', cull=False, crevice=0)
    if zone:
        k.add('paint', arc_band(R * 0.66, R * 0.74, -135 + 270 * zone[0], -135 + 270 * zone[1], 6, z + 0.0004), color='#c8321f', uv='box', cull=False, crevice=0)
    k.add('paint', tick_ring(21, R * 0.68, R * 0.78, R * 0.022, -135, 135, z + 0.0007, 5), color=f, uv='box', cull=False, crevice=0)
    for i, s in enumerate(numbers or ()):
        a = (-135 + 270 * i / max(1, len(numbers) - 1)) * DEG
        text(k, s, R * 0.13, at=(math.sin(a) * R * 0.48, math.cos(a) * R * 0.48, z), color=f, seg=1)
    text(k, name, R * (0.13 if numbers else 0.17), at=(0, -R * (0.62 if numbers else 0.36), z), color=f, fit=R * 0.7, seg=2)
    if sub:
        text(k, sub, R * 0.1, at=(0, -R * 0.56, z), color=f, fit=R * 0.6, seg=1)
    with k.frame(at=(0, 0, z + 0.0016), rot=(0, 0, 135 - 270 * val)):
        k.add('paint', Geo([(-R * 0.045, -R * 0.2, 0), (R * 0.045, -R * 0.2, 0), (R * 0.012, R * 0.7, 0), (-R * 0.012, R * 0.7, 0)], [[0, 1, 2, 3]]), color='#b3231a' if f != INK else INK, uv='box', cull=False, crevice=0)
        k.add('metal', disc(R * 0.075, 10, axis='z').move(z=0.0008), color='#8c8578', uv='box', cull=False, crevice=0)
    k.add('clear', disc(R * 0.87, n, axis='z').move(z=D * 0.93), color=(0.03, 0.035, 0.035), cull=False, crevice=0)


def fire(k: Kit, w, h, at=(0, 0, 0), power=1.0, nx=9, ny=6, round_=False) -> None:
    """Sheet of flame seen through an opening: white-yellow at the grate, deep orange licks above."""
    o = k.r(0, 50)
    pts = np.array([[[x, y, 0.0] for x in np.linspace(-w / 2, w / 2, nx)] for y in np.linspace(-h / 2, h / 2, ny)])
    if round_:  # square grid pressed into the ellipse
        u, v_ = pts[..., 0] / (w / 2), pts[..., 1] / (h / 2)
        pts = np.stack([u * np.sqrt(1 - v_ * v_ / 2) * w / 2, v_ * np.sqrt(1 - u * u / 2) * h / 2, pts[..., 2]], -1)
    R, t = k._stack[-1]
    P0 = R @ np.asarray(at, float) + t

    def f(P, N):
        q = (P - P0) @ R
        n1 = np.array([mnoise.noise(Vector((a * 38 + o, b * 17, o))) for a, b, _ in q])
        u = np.clip(0.62 - q[:, 1] / h + n1 * 0.75, 0, 1)
        return np.stack([0.35 + 0.9 * u, 0.22 + 1.15 * u ** 1.6, 0.25 + 2.2 * u ** 3], 1)
    k.add('glow', sheet(pts), at, color=(0.34 * power, 0.060 * power, 0.0030 * power), vcol=f, cull=False, crevice=0)


def lamp(k: Kit, r, color, on=True, rim='chrome', rim_color: Col = C.steel, blink=None) -> None:
    """Pilot light facing +Z: bezel and domed lens."""
    k.add(rim, lathe([(r * 1.35, 0), (r * 1.35, r * 0.3), (r * 1.15, r * 0.5), (r, r * 0.5)], 14, sharp=40).rot(x=90), color=rim_color, uv='box', crevice=0.4)
    g = lathe([(r, 0), (r * 0.8, r * 0.42), (r * 0.42, r * 0.66), (0, r * 0.72)], 12, sharp=80).rot(x=90).move(z=r * 0.4)
    if on:
        k.add('glow', g, color=_led(color, 3.0), cull=False, crevice=0, blink=blink)
    else:
        c = np.array(color) / max(color)
        k.add('gloss', g, color=tuple(c * 0.25 + 0.015), uv='box', crevice=0)


def button(k: Kit, r, color: Col, collar: Col = '#c9ced4') -> None:
    k.add('metal', lathe([(r * 1.35, 0), (r * 1.35, r * 0.25), (r * 1.1, r * 0.4), (r * 1.05, r * 0.4)], 14, sharp=40).rot(x=90), color=collar, uv='box', crevice=0.4)
    k.add('plastic', cyl(r, r * 0.8, seg=14, bevel=r * 0.18, axis='z', caps='top').move(z=r * 0.4), color=color)


_SEG = {'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g', ' ': '', 'E': 'afged', 'r': 'eg', 'o': 'cdeg', 'C': 'afed', 'F': 'afge', 'H': 'fegbc', 'L': 'fed', 'P': 'abfge', 'A': 'abcefg', 'n': 'ceg', 'd': 'bcdeg', 'b': 'cdefg', 'U': 'bcdef', 'S': 'afgcd', 't': 'fged', '°': 'abfg'}


def seven(k: Kit, s: str, h: float, color, at=(0, 0, 0), slant=8.0, align='center') -> None:
    """Seven-segment read-out in light. '.' joins the digit before it."""
    w, t = h * 0.5, h * 0.12
    seg = {'a': ((0, h / 2), 0), 'd': ((0, -h / 2), 0), 'g': ((0, 0), 0), 'b': ((w / 2, h / 4), 1), 'c': ((w / 2, -h / 4), 1), 'e': ((-w / 2, -h / 4), 1), 'f': ((-w / 2, h / 4), 1)}
    adv, x, gs = w * 1.55, 0.0, []

    def bar_(cx, cy, vert):
        L = (h / 2 if vert else w) - t * 0.35
        p = [(-L / 2, 0), (-L / 2 + t / 2, -t / 2), (L / 2 - t / 2, -t / 2), (L / 2, 0), (L / 2 - t / 2, t / 2), (-L / 2 + t / 2, t / 2)]
        g = Geo([(a, b, 0) for a, b in p], [list(range(6))])
        return (g.rot(z=90) if vert else g).move(cx, cy)
    for ch in s:
        if ch == '.':
            gs.append(plane(t, t).move(x - adv + w / 2 + t * 1.3, -h / 2)._like(uv=None))
            continue
        for q in _SEG.get(ch, ''):
            (cx, cy), v = seg[q]
            gs.append(bar_(x + cx, cy, v))
        x += adv
    if gs:
        W = x - adv
        g = join(gs).move({'center': -W / 2, 'left': w / 2, 'right': -W - w / 2}[align])
        sl = math.tan(slant * DEG)
        k.add('glow', g.deform(lambda p: p + np.outer(p[:, 1] * sl, (1, 0, 0))).move(z=0.0007), at, color=_led(color), cull=False, crevice=0)


def chain(k: Kit, pts, link=0.028, r=0.0028, color: Col = '#a5abb1', slot='metal') -> None:
    """Welded-link chain along a polyline (resampled), alternate links turned by 90°."""
    P = np.asarray(pts, float)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    pitch = link * 0.72
    n = max(2, round(L[-1] / pitch))
    at = np.stack([np.interp(np.linspace(0, L[-1], n + 1), L, P[:, i]) for i in range(3)], 1)
    a, b = link / 2 - r * 1.8, r * 1.75
    ring = [(b, -a * 0.6), (b, a * 0.6), (b * 0.6, a + r * 0.3), (-b * 0.6, a + r * 0.3), (-b, a * 0.6), (-b, -a * 0.6), (-b * 0.6, -a - r * 0.3), (b * 0.6, -a - r * 0.3)]
    base = tube([(x, y, 0) for x, y in ring], r, 5, smooth=0, closed=True)._like(uv=None)
    gs = []
    for i in range(n):
        d = at[i + 1] - at[i]
        gs.append(base.align(d, (at[i] + at[i + 1]) / 2, roll=90.0 * (i % 2) + 20))
    k.add(slot, join(gs), color=color, uv='box', crevice=0.6)


def hose(k: Kit, pts, r, color: Col, ribs=0.012, depth=0.12, slot='rubber', seg=12, per=6) -> None:
    """Corrugated flexible hose."""
    c = catmull(pts, per)
    L = float(np.linalg.norm(np.diff(c, axis=0), axis=1).sum())
    n = max(4, int(L / ribs)) * 2
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
    p = np.stack([np.interp(np.linspace(0, L, n + 1), s, c[:, i]) for i in range(3)], 1)
    k.add(slot, tube(p, r, seg, smooth=0, caps=None, scale=lambda t: 1 - depth * (round(t * n) % 2)).shade(sharp=30), color=color, uv='box', crevice=0.5)


def enclosure(k: Kit, w, h, d, col: Col, t=0.0016, lip=0.012, r=0.006, back=True, inside: Col | None = None) -> None:
    """Folded steel box open to +Z, back on z = 0, with a returned lip round the opening."""
    o = rrect(w, h, r, 3)
    k.add('paint', prism(o, d, holes=[rrect(w - 2 * t, h - 2 * t, max(0.001, r - t), 3)]).move(z=d / 2), color=col, uv='box')
    k.add('paint', prism(o, t, t * 0.4, 1, holes=[rrect(w - 2 * lip, h - 2 * lip, 0.003, 2)]).move(z=d - t / 2 + 0.0002), color=col, uv='box')
    if back:
        k.add('paint', plane(w - 2 * t, h - 2 * t).move(z=t), color=inside or col, uv='box', cull=False)


def cord(k: Kit, pts, r, color: Col = C.rubber, slot='rubber', per=6, seg=7, floor=0.0) -> None:
    """Cable that comes to rest on y = `floor` instead of dipping below it."""
    c = catmull(pts, per)
    c[:, 1] = np.maximum(c[:, 1], floor + r * 1.03)
    k.add(slot, tube(c, r, seg, smooth=0), color=color, uv='box')


def conduit(k: Kit, x, y0, y1, zf, zw, r, color: Col = '#a4a9ae', clip=True) -> None:
    """Conduit that rises (or drops) from y0 to y1 at depth zf and bends back into the wall at zw, with its gland,
    wall rose and one saddle."""
    s = 1 if y1 > y0 else -1
    b = min(r * 3.0, abs(y1 - y0) * 0.6)
    ye = y1 - s * r * 1.9
    pipe(k, [(x, y0, zf), (x, ye, zf), (x, ye, zw)], r, color, 'steel', bend=b, seg=12, per=5)
    k.add('metal', prism([(r * 1.7 * math.cos(i * 60 * DEG), r * 1.7 * math.sin(i * 60 * DEG)) for i in range(6)], r * 0.7, r * 0.1, 1).rot(x=90).move(x, y0 + s * r * 0.4, zf), color='#b9bec3', uv='box')
    k.add('metal', cyl(r * 1.35, r * 0.8, seg=12).move(x, y0 + s * r * 1.1, zf), color='#b9bec3')
    k.add('steel', cyl(r * 1.9, 0.003, seg=16, axis='z', caps='top').move(x, ye, zw + 0.0015), color='#a4a9ae')


def bundle(k: Kit, pts, colors, r=0.0026, spread=1.15, seed=0, seg=5, per=4) -> None:
    """Loose loom: one wire per colour around a common centre line."""
    P = np.asarray(pts, float)
    for i, c in enumerate(colors):
        q = 0 if i == 0 else 1 if i < 7 else 2
        a = i * 2.4 + seed
        o = np.array([math.cos(a), math.sin(a) * 0.5, math.sin(a)]) * r * 2 * q * spread
        k.add('rubber', tube(P + o * np.linspace(0.75, 1.2, len(P))[:, None], r, seg, smooth=per, caps=None), color=c, uv='box', crevice=0.4)


# ═════════════════════════════ breaker panel ═════════════════════════════

CIRCUITS = ('LIGHTS', 'OTHER LIGHTS', 'COFFEE - CRITICAL', 'SERVER FAN', 'SPARE', 'ALSO COFFEE', 'NOT THE LIFT', 'THE LIFT', 'UNKNOWN, HUMS', 'KEVIN', 'KEVIN (NEW)', 'DO NOT ASK', 'DOORBELL', 'MORALE', 'HEATING', 'COOLING', 'BOTH', 'REGRETS')


def _breaker(k: Kit, w, h, on=True, amp='20', handle: Col = '#16181a', side=1, body: Col = '#1d1f22', dz=0.0) -> None:
    """Moulded breaker lying across a panel, centred, front +Z at z = 0; `side` = outer (cable) end."""
    k.add('plastic', prism([(-w / 2, -0.03), (w / 2, -0.03), (w / 2, -0.007), (w * 0.24, 0), (-w * 0.3, 0), (-w / 2, -0.007)] if side > 0 else [(-w / 2, -0.03), (w / 2, -0.03), (w / 2, -0.007), (w * 0.3, 0), (-w * 0.24, 0), (-w / 2, -0.007)], h - 0.0012).rot(x=90).drop('nz'), color=body, uv='box')
    x = -side * w * 0.02
    k.add('plastic', plane(w * 0.3, h * 0.62).move(z=0.0004), at=(x, 0, 0), color='#060607', cull=False, crevice=0, uv='box')
    t = side * (1 if on else -1)
    k.add('plastic', prism(round_poly([(-h * 0.24, 0), (h * 0.24, 0), (h * 0.16, 0.013), (-h * 0.16, 0.013)], 0.0015, 2), h * 0.5).rot(x=90).rot(y=24 * t).drop('nz'), at=(x - t * 0.006, 0, -0.0005), color=handle, uv='box')
    text(k, amp, h * 0.27, at=(-side * w * 0.40, -h * 0.02, -0.0033), rot=(0, -side * 23, 0), color='#e9e6dc', seg=1)
    flat(k, 'paper', w * 0.13, h * 0.5, (side * w * 0.2, 0, 0.0002), '#e8e4d8')


def _directory(k: Kit, w, h, n) -> None:
    """Hand-kept circuit list in its frame."""
    k.add('paint', prism(rrect(w + 0.012, h + 0.012, 0.003, 2), 0.002, holes=[rrect(w, h, 0.001, 1)]).move(z=0.001), color='#8b9096', uv='box')
    flat(k, 'paper', w, h, (0, 0, 0), '#efe8d2')
    text(k, 'CIRCUITS', 0.0085, at=(0, h / 2 - 0.013, 0.0006), color='#23314a', fit=w * 0.6, seg=2)
    m = min(n, int((h - 0.035) / 0.0165))
    for i in range(m):
        y = h / 2 - 0.032 - i * (h - 0.04) / m
        flat(k, 'paint', w * 0.92, 0.0004, (0, y - 0.0055, 0.0002), '#a8b4c4')
        text(k, str(i + 1), 0.0062, at=(-w * 0.45, y, 0.0006), color='#7d8694', align='left', seg=1)
        s = CIRCUITS[(i + k.v) % len(CIRCUITS)]
        ink = '#23449c' if i % 5 else '#a3261c'
        text(k, s, 0.0068 * k.r(0.92, 1.06), at=(-w * 0.32, y, 0.0006), rot=(0, 0, k.r(-1.2, 1.2)), color=ink, align='left', fit=w * 0.74, seg=1, weight=0.14)
        if i in (3, 9):
            flat(k, 'paint', w * 0.5, 0.0009, (-w * 0.08, y, 0.0012), ink, rot=(0, 0, 2))


def _hasp(k: Kit, locks, s=1.0) -> None:
    """Scissor lockout hasp hanging from the origin with a fan of padlocks and their tags."""
    for m in (-1, 1):
        pts = [(m * 0.004, 0.0, 0), (m * 0.012, -0.012, 0), (m * 0.011, -0.028, 0), (m * 0.002, -0.04, 0)]
        k.add('paint', tube(catmull(pts, 4), 0.0032 * s, 7, smooth=0), color=SAFETY_R)
    k.add('paint', prism(rrect(0.044 * s, 0.062 * s, 0.006, 3), 0.004, 0.001, 1), at=(0, -0.066 * s, 0.001), color=SAFETY_R, uv='box')
    for i, (c, slot) in enumerate(locks):
        x = (i - (len(locks) - 1) / 2) * 0.026
        with k.frame(at=(x, -0.072 * s - (i % 2) * 0.014, 0.0045 + 0.0012 * i), rot=(-4, 0, k.r(-9, 9) + x * 380)):
            padlock(k, 0.92, c, slot)


@kind('breakerPanel', budget=20000)
def breaker_panel(k: Kit) -> None:
    """Hangs on a wall (back = −Z). `color` repaints the sheet metal.
    0 open load centre: door folded back, live wiring, hand-kept directory, taped breaker (104, 102, 108)
    1 closed main isolator, locked out by three people, tags, pilot lights, meters (104, 103, 107)
    2 marble switchboard with knife switches, porcelain fuses and brass instruments (102, 105, 109)
    3 cluster of enclosures on a plywood backboard: side lever, glass meter, conduit (103, 104)
    4 data-hall distribution: smoked glass, lit rows, display (106, 107, 110)"""
    [_panel_open, _panel_locked, _panel_marble, _panel_cluster, _panel_data][k.v % 5](k)


def _panel_open(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#9aa39f')
    zb = -d / 2
    cw = w * 0.545
    ch = h * 0.80
    cy = -h / 2 + ch / 2 + 0.035
    cx = w / 2 - cw / 2
    D = min(d - 0.055, 0.15)
    with k.frame(at=(cx, cy, zb)):
        enclosure(k, cw, ch, D, col, inside='#c3c8c4')
        # bus and breakers
        bw = min(0.082, cw * 0.2)
        pitch = 0.0262
        top = ch / 2 - 0.075
        rows = max(4, int((ch * 0.72 - 0.10) / pitch))
        y0 = top - 0.12
        k.add('steel', box(bw * 2 + 0.03, rows * pitch + 0.15, 0.004).drop('nz'), at=(0, y0 - rows * pitch / 2 + 0.05, 0.028), color='#9aa0a4')
        for sx in (-1, 1):
            k.add('metal', box(0.011, rows * pitch + 0.03, 0.006).drop('nz'), at=(sx * 0.013, y0 - rows * pitch / 2 + 0.012, 0.037), color=COPPER)
        # main breaker
        with k.frame(at=(0, top - 0.03, 0.10)):
            k.add('plastic', box(bw * 1.9, 0.1, 0.075, 0.003, 2).drop('nz'), at=(0, 0, -0.0375), color='#202327')
            k.add('plastic', plane(0.03, 0.045).move(z=0.0005), color='#050506', cull=False, crevice=0, uv='box')
            k.add('plastic', prism(round_poly([(-0.011, 0), (0.011, 0), (0.0075, 0.026), (-0.0075, 0.026)], 0.003, 3), 0.018, 0.001, 1).rot(x=90).rot(z=90).rot(x=-20).move(0, 0.006, 0), color='#d8d5cc', uv='box')
            text(k, '200', 0.008, at=(0, 0.036, 0.0002), color='#e9e6dc', seg=2)
            text(k, 'ON-ISH', 0.0055, at=(0.034, 0.02, 0.0002), color='#e9e6dc', seg=1)
            text(k, 'OFF?', 0.0055, at=(0.034, -0.022, 0.0002), color='#e9e6dc', seg=1)
            for i in range(3):  # lugs and tails
                x = (i - 1) * 0.042
                k.add('metal', box(0.018, 0.022, 0.02, 0.0015, 1), at=(x, 0.058, -0.045), color='#b9bdc1')
                k.add('rubber', tube([(x, 0.062, -0.045), (x * 1.05, 0.09, -0.05), (x * 0.9 + 0.02, ch / 2 - top + 0.024, -0.055)], 0.0068, 8, smooth=4, caps=None), color=('#16181a', '#a8281e', '#23458f')[i], uv='box')
        off = {k.ri(1, rows - 2): 1, k.ri(1, rows - 2): -1}
        taped = 2
        cols = ('#17191b', '#b02a20', '#2a4c9c', '#17191b', '#d9d4c6')
        gut = cw / 2 - (0.012 + bw)
        for i in range(rows):
            y = y0 - 0.028 - i * pitch
            for sx in (-1, 1):
                if (i, sx) in ((rows - 1, 1), (rows - 2, 1)):  # two knock-out blanks
                    k.add('paint', box(bw * 0.96, pitch - 0.002, 0.002).drop('nz'), at=(sx * (0.004 + bw / 2), y, 0.064), color='#b4bab6')
                    continue
                on = off.get(i) != sx
                with k.frame(at=(sx * (0.004 + bw / 2), y, 0.07)):
                    _breaker(k, bw, pitch, on, ('20', '16', '20', '10', '32')[(i * 3 + sx) % 5], side=sx, handle='#d2452f' if not on else '#4b4f53')
                    text(k, str(i * 2 + (1 if sx < 0 else 2)), 0.006, at=(sx * bw * 0.2, 0, 0.0004), color=INK, seg=1)
                    if i == taped and sx > 0:
                        k.add('fabric', box(0.034, pitch * 1.15, 0.0145, 0.003, 2).drop('nz'), at=(-0.004, 0.0004, 0.0075), color='#d9c26a')
                        text(k, 'NO', 0.011, at=(-0.004, 0, 0.0147), rot=(0, 0, 5), color='#a3261c', seg=2)
                # one conductor each, bending into the gutter
                xo = sx * (0.004 + bw)
                gx = sx * (0.004 + bw + gut * (0.34 + 0.42 * ((i * 7) % 5) / 4))
                dn = 1 if i < rows * 0.45 else -1
                ye = (ch / 2 - 0.004) if dn > 0 else (-ch / 2 + 0.004)
                zz = 0.04 + 0.016 * ((i * 3) % 4) / 3
                k.add('metal', cyl(0.0032, 0.004, seg=6, axis='x', caps='none').move(xo, y, 0.052), color='#b9bdc1', crevice=0)
                k.add('rubber', tube([(xo - sx * 0.002, y, 0.052), (xo + sx * gut * 0.3, y + 0.004 * dn, 0.056), (gx, y + 0.03 * dn, zz), (gx + sx * 0.003, (y + ye) / 2, zz - 0.004 * ((i * 5) % 3 - 1)), (gx - sx * gut * 0.1 * ((i % 3) - 1), ye, 0.05)], 0.0027, 5, smooth=4, caps=None), color=cols[(i * 2 + (sx > 0)) % 5], uv='box', crevice=0.4)
        # neutral and earth bars at the bottom
        yb = -ch / 2 + 0.055
        for sx, c, m in ((-1, '#d9d4c6', '#b9bdc1'), (1, '#2f8a4a', COPPER)):
            xb = sx * (cw / 2 - 0.05)
            k.add('metal', box(0.07, 0.013, 0.011, 0.001, 1), at=(xb, yb, 0.03), color=m)
            for i in range(6):
                x = xb + (i - 2.5) * 0.011
                k.add('metal', disc(0.0028, 6, axis='z').move(x, yb, 0.0358), color='#8f959b', cull=False, crevice=0, uv='box')
                if i % 5 != 4:
                    k.add('rubber', tube([(x, yb + 0.004, 0.03), (x + sx * 0.002, yb + 0.028, 0.036), (sx * (cw / 2 - 0.014 - 0.004 * (i % 3)), yb + 0.062 + 0.012 * i, 0.03 + 0.004 * (i % 3)), (sx * (cw / 2 - 0.012 - 0.004 * (i % 3)), yb + 0.2, 0.03)], 0.0024, 5, smooth=3, caps=None), color=c, uv='box', crevice=0.4)
        warn(k, 0.052, 'bolt', at=(0, -ch / 2 + 0.052, D * 0.42), rot=(0, 0, 0))
        k.add('steel', box(0.08, 0.07, 0.0016).drop('nz'), at=(0, -ch / 2 + 0.052, D * 0.42 - 0.001), color='#b4bab6')
        bolt_row(k, [(sx * (cw / 2 - 0.0065), sy * (ch / 2 - 0.03)) for sx in (-1, 1) for sy in (-1, 1)], 0.003, z=D, washer=False)
        for i in range(3):
            x = (-0.3 + i * 0.3) * cw
            conduit(k, x, ch / 2, h / 2 - cy - 0.004, D * (0.42 if i != 1 else 0.5), 0, (0.0165, 0.013, 0.0165)[i])
        conduit(k, -cw * 0.28, -ch / 2, -ch / 2 - 0.032, D * 0.45, 0, 0.0065)
    # door folded back on its hinges, inside out
    dw, dh = w - cw - 0.008, ch - 0.004
    with k.frame(at=(cx - cw / 2 - 0.001, cy, zb + D * 0.62), rot=(0, -165.5, 0)):
        t = 0.0018
        with k.frame(at=(dw / 2 + 0.002, 0, 0)):
            k.add('paint', prism(rrect(dw, dh, 0.005, 3), t, t * 0.4, 1), color=col, uv='box')
            for s in (-1, 1):
                k.add('paint', box(0.0018, dh - 0.004, 0.016), at=(s * (dw / 2 - 0.001), 0, -0.008), color=col)
                k.add('paint', box(dw - 0.004, 0.0018, 0.016), at=(0, s * (dh / 2 - 0.001), -0.008), color=col)
            with k.frame(at=(0, 0, -t / 2 - 0.0002), rot=(0, 180, 0)):  # the inside of the door
                k.add('paint', box(0.032, dh * 0.86, 0.012, 0.003, 1).drop('nz'), at=(dw * 0.34, -dh * 0.02, 0.006), color=col.shade(0.94))
                with k.frame(at=(-dw * 0.09, dh * 0.17, 0)):
                    _directory(k, min(dw * 0.66, 0.22), min(dh * 0.46, 0.42), 18)
                with k.frame(at=(-dw * 0.09, -dh * 0.21, 0)):
                    plate(k, min(dw * 0.6, 0.2), 0.075, [('DANGER', 1.6), 'CONTAINS ELECTRICITY', 'AND SOME DUST'], 0.0085, bg='#c8371f', fg='#ffffff', slot='paint')
                # pocket with a forgotten fuse box and keys on a hook
                k.add('paint', box(min(dw * 0.6, 0.2), 0.07, 0.016, 0.002, 1).drop('nz py'), at=(-dw * 0.09, -dh * 0.385, 0.008), color=col.shade(0.9))
                k.add('paper', box(0.11, 0.10, 0.004).rot(z=4), at=(-dw * 0.12, -dh * 0.35, 0.009), color='#d9cfae')
            # latch
            with k.frame(at=(dw / 2 - 0.02, 0.0, t / 2)):
                hw.cam_lock(k, 0.009)
        for yy in (-0.36, 0.0, 0.36):
            with k.frame(at=(0, dh * yy, 0.0)):
                hw.hinge(k, 0.05, 0.0045)


def _panel_locked(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#7f8f86')
    zb = -d / 2
    ch, D = h * 0.84, d - 0.072
    cy = -h / 2 + ch / 2 + 0.016
    with k.frame(at=(0, cy, zb)):
        k.add('paint', dense(box(w, ch, D, 0.004, 2).drop('nz'), 0.3), at=(0, 0, D / 2), color=col, vcol=grime(k, 0.78, 0.6))
        k.add('paint', prism([(-D / 2, 0), (D / 2 + 0.008, 0), (D / 2 + 0.008, 0.006), (-D / 2, 0.024)], w + 0.012, 0.001, 1).rot(y=-90), at=(0, ch / 2 - 0.001, D / 2), color=col)
        # two doors in their gaskets, wide left, narrow right
        gapx = w * 0.13
        doors = ((-w / 2 + 0.012, gapx - 0.003, 1), (gapx + 0.003, w / 2 - 0.012, -1))
        dh = ch - 0.026
        for x0, x1, sgn in doors:
            dw = x1 - x0
            c = (x0 + x1) / 2
            k.add('rubber', plane(dw + 0.006, dh + 0.006), at=(c, 0, D + 0.0006), color='#141618', cull=False, uv='box')
            k.add('paint', dense(box(dw, dh, 0.017, 0.0035, 2).drop('nz'), 0.2, 'xy'), at=(c, 0, D + 0.0095), color=col, vcol=grime(k, 0.8, 0.6))
            for yy in (-0.39, 0.39):
                with k.frame(at=(x0 + 0.0 if sgn > 0 else x1, dh * yy, D + 0.012)):
                    hw.hinge(k, 0.055, 0.0055, '#8b9197')
        F = D + 0.018
        xl, wl = (doors[0][0] + doors[0][1]) / 2, doors[0][1] - doors[0][0]
        xr, wr = (doors[1][0] + doors[1][1]) / 2, doors[1][1] - doors[1][0]
        # main isolator: yellow plate, red pistol-grip handle turned to OFF
        with k.frame(at=(xl - wl * 0.05, ch * 0.13, F)):
            k.add('paint', prism(rrect(0.176, 0.176, 0.008, 3), 0.003, 0.0008, 1).drop('nz').move(z=0.0015), color=SAFETY_Y, uv='box')
            k.add('paint', arc_band(0.049, 0.066, -78, 90, 14, 0.0034), color=INK, uv='box', cull=False, crevice=0)
            text(k, 'ON', 0.0095, at=(0, 0.0755, 0.003), color=INK, seg=2)
            text(k, 'OFF', 0.0095, at=(-0.0715, 0, 0.003), color=INK, seg=2)
            text(k, 'MAYBE', 0.0078, at=(math.sin(44 * DEG) * 0.0575, math.cos(44 * DEG) * 0.0575, 0.0037), rot=(0, 0, -44), color='#f0e9d2', seg=1)
            k.add('plastic', lathe([(0.045, 0), (0.045, 0.012), (0.04, 0.016), (0.034, 0.016)], 28, sharp=40).rot(x=90).move(z=0.003), color='#17191b', uv='box')
            with k.frame(at=(0, 0, 0.017), rot=(0, 0, 90)):
                k.add('plastic', cyl(0.036, 0.012, 0.033, seg=26, bevel=0.002, axis='z', caps='top').move(z=0.006), color=SAFETY_R)
                k.add('plastic', solid(loft([[(x, y, z) for x, y in rrect(a, b, min(a, b) * 0.42, 4)] for z, a, b in ((0.010, 0.026, 0.084), (0.024, 0.023, 0.082), (0.031, 0.016, 0.074))], sharp=50)), color=SAFETY_R, uv='box')
                flat(k, 'paint', 0.0035, 0.03, (0, 0.022, 0.0312), '#ffffff')
        # hasp through the handle, three locks, three opinions
        with k.frame(at=(xl - wl * 0.05 - 0.03, ch * 0.13 - 0.008, F + 0.022)):
            _hasp(k, [('#c8321f', 'paint'), ('#ffffff', 'brass'), ('#2456a8', 'paint')])
        for i, (x, y, rows, hd, ti, bg) in enumerate((
                (-0.075, -0.125, ['KEVIN LOCKED', 'THIS. KEVIN', 'HAS LEFT.'], SAFETY_R, 'DANGER', '#f4efe0'),
                (0.012, -0.142, ['KEY IS INSIDE', 'THE PANEL'], '#2456a8', 'NOTICE', '#eef0f2'),
                (0.098, -0.118, ['ME TOO', '- PRIYA'], None, '', '#f0c23a'))):
            with k.frame(at=(xl - wl * 0.05 - 0.03 + x * min(1, wl / 0.45), ch * 0.13 + y + 0.024, F + 0.012 + i * 0.001)):
                tag(k, 0.074, 0.115 if hd else 0.07, rows, 0.0074, bg=bg, head=hd, title=ti, roll=(-6, 3, 9)[i], string=0.032)
                if i == 2:  # on a self-tapping screw, against regulations
                    k.add('metal', cyl(0.0022, 0.016, seg=7, axis='z').move(0, 0.001, -0.006), color='#a4a9ae')
                    k.add('metal', bolt_geo(0.0048, 0.0035).move(0, 0.001, 0.0015), color='#a4a9ae', uv='box')
        plate(k, min(0.26, wl * 0.62), 0.05, [('MAIN SWITCH', 1.3), 'TURNS OFF THE BUILDING. ALLEGEDLY.'], 0.0088, at=(xl, ch * 0.36, F), slot='metal')
        warn(k, 0.075, 'bolt', at=(xl - wl * 0.36, ch * 0.36 - 0.002, F))
        text(k, 'B2', 0.075, at=(xl + wl * 0.33, -ch * 0.40, F), color='#e9e5d6', stencil=True, slot='paint')
        with k.frame(at=(xl - wl * 0.16, -ch * 0.4, F)):
            for i in range(5):
                y = (2 - i) * 0.0135
                k.add('paint', Geo([(-0.075, y + 0.004, 0), (0.075, y + 0.004, 0), (0.071, y - 0.004, 0.0055), (-0.071, y - 0.004, 0.0055)], [[3, 2, 1, 0]]), color=col, uv='box', cull=False)
                dark(k, 0.146, 0.0035, (0, y - 0.0052, 0.0004))
        # right door: meters, lights, buttons
        R = min(0.052, wr * 0.32)
        for i, (nm, val, z) in enumerate((('VOLTS', 0.62, (0.85, 1)), ('OOMPH', 0.93, (0.8, 1)))):
            y = ch * 0.36 - i * (R * 2.5)
            with k.frame(at=(xr, y, F)):
                gauge(k, R, val, nm, rim='plastic', rim_color='#15171a', face='#f1eee4', zone=z, depth=R * 0.36)
        for i, (c, on, nm) in enumerate(((RED, True, 'POWER'), (AMBER, False, 'FAULT'), (GREEN, True, 'FINE'))):
            y = -ch * 0.045 - i * 0.055
            with k.frame(at=(xr - wr * 0.22, y, F)):
                lamp(k, 0.0105, c, on)
            text(k, nm, 0.008, at=(xr - wr * 0.06, y, F), color='#f0ede2', align='left', fit=wr * 0.5, seg=2)
        for i, (c, nm) in enumerate((('#2c9a55', 'START'), ('#c23023', 'STOP'))):
            with k.frame(at=(xr + (-0.24, 0.24)[i] * wr, -ch * 0.3, F)):
                button(k, 0.013, c)
            text(k, nm, 0.0075, at=(xr + (-0.24, 0.24)[i] * wr, -ch * 0.3 + 0.029, F), color='#f0ede2', seg=2)
        plate(k, wr * 0.7, 0.03, ['CALL FACILITIES', '(THEY WILL NOT COME)'], 0.0062, at=(xr, -ch * 0.41, F))
        # swing handles
        for x, s in ((doors[0][1] - 0.022, 1), (doors[1][0] + 0.022, -1)):
            with k.frame(at=(x, 0.02, F)):
                k.add('chrome', prism(rrect(0.022, 0.11, 0.007, 3), 0.003, 0.0008, 1).drop('nz').move(z=0.0015), color=C.steel, uv='box')
                k.add('chrome', solid(loft([[(x_, y_, z_) for x_, y_ in rrect(a, b, a * 0.45, 3)] for z_, a, b in ((0.003, 0.014, 0.086), (0.010, 0.013, 0.084), (0.0135, 0.008, 0.076))], sharp=50)).move(y=0.004), color='#b8bec4', uv='box')
                with k.frame(at=(0, -0.046, 0.003)):
                    hw.cam_lock(k, 0.006)
        for x0, x1, _ in doors:
            with k.frame(at=((x0 + x1) / 2, 0, F)):
                chips(k, 9, x1 - x0 - 0.004, dh - 0.004, 0.005)
        streak(k, xl - wl * 0.40, ch * 0.33, 0.09, 0.006, '#6b4a2e', lift=F + 0.0006)
        # services: big armoured feed and three conduits
        ht = h / 2 - cy - 0.004
        for x, r_, c in ((-w * 0.32, 0.027, '#2a2d30'), (-w * 0.05, 0.0165, '#a4a9ae'), (w * 0.12, 0.0165, '#a4a9ae'), (w * 0.33, 0.013, '#a4a9ae')):
            conduit(k, x, ch / 2 + 0.012, ht, D * 0.5, 0, r_, c)


def _knife_switch(k: Kit, w, h, closed: bool, poles=2) -> None:
    """Open knife switch on a panel (XY plane): copper jaws, blades, ebonite crossbar and handle."""
    cu = '#c98058'
    for i in range(poles):
        x = (i - (poles - 1) / 2) * w / max(1, poles - 0.2)
        for s in (-1, 1):
            k.add('metal', box(0.018, 0.02, 0.006, 0.001, 1).drop('nz'), at=(x, s * h * 0.38, 0.003), color=cu)
            for q in (-1, 1):
                k.add('metal', box(0.0022, 0.016, 0.026, 0.0006, 1), at=(x + q * 0.0042, s * h * 0.38, 0.018), color=cu)
            k.add('metal', bolt_geo(0.0055, 0.0045), at=(x, s * (h * 0.38 + 0.018), 0.001), color='#d6b06a', uv='box')
            k.add('metal', cyl(0.0032, 0.018, seg=8, axis='x').move(x, s * h * 0.38, 0.023), color='#d6b06a')
        with k.frame(at=(x, -h * 0.38, 0.023), rot=(0 if closed else 22, 0, 0)):
            k.add('metal', box(0.0055, h * 0.84, 0.013, 0.001, 1), at=(0, h * 0.4, 0), color=cu)
    with k.frame(at=(0, -h * 0.38, 0.023), rot=(0 if closed else 22, 0, 0)):
        k.add('gloss', box(w * 0.95, 0.014, 0.014, 0.004, 2), at=(0, h * 0.62, 0.007), color='#1a1412')
        k.add('gloss', lathe([(0, 0), (0.006, 0), (0.0065, 0.012), (0.0095, 0.03), (0.011, 0.05), (0.008, 0.062), (0, 0.066)], 12, sharp=60).rot(x=90), at=(0, h * 0.62, 0.012), color='#1a1412')


def _panel_marble(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    zb = -d / 2
    frame = k.accent('#23262a')
    slab_t = 0.026
    zf = zb + min(0.062, d * 0.34)       # front of the slab, off the wall on studs
    # angle-iron frame on stand-offs
    for sx in (-1, 1):
        k.add('paint', prism([(0, 0), (0.034, 0), (0.034, 0.005), (0.005, 0.005), (0.005, 0.034), (0, 0.034)], h, 0.0008, 1).rot(x=-90).scale(sx, 1, 1), at=(-sx * 0 + sx * (w / 2 - 0.034), 0, zf - slab_t - 0.001), color=frame, uv='box')
        for sy in (-1, 1):
            k.add('paint', rod((sx * (w / 2 - 0.017), sy * h * 0.36, zb), (sx * (w / 2 - 0.017), sy * h * 0.36, zf - slab_t), 0.009, 10), color=frame)
            k.add('paint', cyl(0.024, 0.005, seg=14, axis='z', caps='top').move(sx * (w / 2 - 0.017), sy * h * 0.36, zb + 0.0025), color=frame)
    # three slabs of marble with polished arrises
    n = max(2, round(h / 0.42))
    sw, gap = w - 0.012, 0.0025
    sh = (h - gap * (n - 1)) / n
    ys = [h / 2 - sh / 2 - i * (sh + gap) for i in range(n)]
    for y in ys:
        k.add('marble', dense(box(sw, sh, slab_t, 0.0025, 2), 0.25, 'xy'), at=(0, y, zf - slab_t / 2), color='#f3f0ea', grain='x')
        for sx in (-1, 1):
            for sy in (-1, 1):
                with k.frame(at=(sx * (sw / 2 - 0.022), y + sy * (sh / 2 - 0.022), zf)):
                    k.add('brass', lathe([(0.009, 0), (0.009, 0.002), (0.007, 0.005), (0, 0.0062)], 12, sharp=50).rot(x=90), color='#ffffff', uv='box')
    dark(k, w - 0.03, h - 0.01, (0, 0, zf - slab_t - 0.002), color='#141210')
    # top slab: instruments under a brass gallery lamp
    R = min(0.082, sw * 0.13, sh * 0.27)
    top = ys[0]
    nm = [('AMPERES', 0.42, ''), ('VOLTS', 0.7, ''), ('PATIENCE', 0.06, '')] if sw > 0.62 else [('AMPERES', 0.42, ''), ('PATIENCE', 0.06, '')]
    for i, (s, val, _) in enumerate(nm):
        x = (i - (len(nm) - 1) / 2) * sw * 0.31
        with k.frame(at=(x, top - sh * 0.06 + (0.012 if i % 2 else 0), zf)):
            gauge(k, R * (1.12 if len(nm) == 3 and i == 1 else 1), val, s, rim='brass', face='#f5efdd' if i != 1 else '#17191b', zone=(0.8, 1.0) if i != 2 else (0, 0.2), depth=R * 0.42, numbers=('0', '25', '50', '75', '100', '125'))
    plate(k, 0.19, 0.026, ['LIGHT, HEAT AND POWER'], 0.0095, at=(0, top + sh * 0.39, zf), slot='brass', bg='#ffffff')
    # middle: knife switches with engraved labels
    mid = ys[1]
    cnt = max(2, int(sw / 0.22))
    labels = ('DAY', 'NIGHT', 'NEITHER', 'DAY AGAIN', 'SUNDAYS')
    for i in range(cnt):
        x = (i - (cnt - 1) / 2) * sw * 0.92 / cnt
        with k.frame(at=(x, mid - sh * 0.0, zf)):
            _knife_switch(k, 0.085, min(0.21, sh * 0.62), i != 1)
        plate(k, 0.072, 0.018, [labels[i % 5]], 0.0085, at=(x, mid - sh * 0.42, zf), slot='brass', bg='#ffffff')
        if i < cnt - 1:  # bus link
            k.add('metal', box(sw * 0.92 / cnt - 0.044, 0.013, 0.004, 0.0006, 1), at=(x + sw * 0.46 / cnt, mid + min(0.21, sh * 0.62) * 0.38, zf + 0.0025), color='#c98058')
    # bottom: porcelain fuses, one replaced by a spoon handle
    for j, y in enumerate(ys[2:]):
        m = max(3, int(sw / 0.105))
        for i in range(m):
            x = (i - (m - 1) / 2) * sw * 0.9 / m
            with k.frame(at=(x, y + sh * 0.06, zf)):
                k.add('gloss', box(0.052, 0.15, 0.018, 0.005, 2).drop('nz'), at=(0, 0, 0.009), color='#efe9da')
                for s in (-1, 1):
                    k.add('brass', box(0.02, 0.014, 0.012, 0.001, 1), at=(0, s * 0.058, 0.021), color='#ffffff')
                    k.add('brass', bolt_geo(0.004, 0.003), at=(0, s * 0.058, 0.027), color=BRASS_OLD, uv='box')
                if (i, j) == (m - 2, 0):
                    p = [(0, -0.066, 0.0335), (0, 0.02, 0.0345), (0, 0.05, 0.033)]
                    k.add('chrome', sweep(rrect(0.009, 0.0016), catmull(p, 4), up=(0, 0, 1), scale=lambda t: 1.15 - 0.5 * math.sin(t * 2.6)), color='#cfd3d7')
                    bowl = sphere(0.017, 14, 5, -90, 0).scale(0.8, 0.32, 1.25).rot(x=90).flip()
                    k.add('chrome', bowl.move(0, 0.07, 0.0385), color='#cfd3d7', cull=False)
                    k.add('chrome', bowl.flip().move(0, 0.07, 0.0378), color='#cfd3d7', cull=False)
                else:
                    k.add('gloss', solid(loft([[(a, yy, b) for a, b in rrect(ww, dd, rr, 3)] for yy, ww, dd, rr in ((-0.042, 0.03, 0.02, 0.006), (-0.03, 0.036, 0.024, 0.008), (0.03, 0.036, 0.024, 0.008), (0.042, 0.03, 0.02, 0.006))], sharp=50)), at=(0, 0, 0.03), color='#f3eee1', uv='box')
                    for s in (-1, 1):
                        k.add('brass', box(0.012, 0.018, 0.005, 0.0006, 1), at=(0, s * 0.05, 0.029), color='#ffffff')
            text(k, str(i + 1 + j * m), 0.011, at=(x, y - sh * 0.24, zf), color='#4a4238', seg=2)
        if j == 0:
            plate(k, 0.26, 0.02, ['FUSE 5 IS LOAD BEARING'], 0.0075, at=(0, y - sh * 0.38, zf), slot='brass', bg='#ffffff')
    # cloth-covered tails gather behind the slab and leave upwards
    for i in range(4):
        x = (-0.33 + i * 0.22) * w
        k.add('fabric', tube([(x, -h * 0.28 + i * 0.05, zf - slab_t - 0.012), (x + 0.01, 0, zb + 0.03), (x * 0.9, h / 2 - 0.004, zb + 0.026)], 0.0062, 7, smooth=5, caps=None), color=('#4a3a28', '#6d2a22', '#4a3a28', '#2f3a2c')[i], uv='box')


def _panel_cluster(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#c9702a')
    zb = -d / 2
    bt = 0.018
    k.add('ply', dense(box(w, h, bt, 0.0012, 1).drop('nz'), 0.3, 'xy'), at=(0, 0, zb + bt / 2), color='#f6eee0', faces={'pz': 'birch'}, grain='y')
    F = zb + bt
    with k.frame(at=(0, 0, F)):
        bolt_row(k, [(sx * (w / 2 - 0.028), sy * (h / 2 - 0.03)) for sx in (-1, 1) for sy in (-1, 0, 1)], 0.005)
        D = d - bt
        # A: big disconnect with a side lever
        aw, ah, ad = w * 0.44, h * 0.44, min(D * 0.78, 0.14)
        xa, ya = -w * 0.18, -h * 0.13
        with k.frame(at=(xa, ya, 0)):
            k.add('paint', box(aw, ah, ad * 0.86, 0.004, 2).drop('nz'), at=(0, 0, ad * 0.43), color=col, vcol=grime(k, 0.8, 0.8))
            k.add('paint', box(aw + 0.006, ah + 0.004, 0.02, 0.004, 2), at=(0, 0, ad * 0.86 + 0.008), color=col)
            z = ad * 0.86 + 0.0182
            with k.frame(at=(0, ah * 0.17, z)):
                plate(k, aw * 0.72, 0.052, [('CONVEYOR 1', 1.25), 'FAST / FASTER / SORRY'], 0.0085, bg='#e9e4d4', slot='paint')
            warn(k, 0.07, 'bolt', at=(-aw * 0.22, -ah * 0.18, z))
            text(k, '400 V', 0.02, at=(aw * 0.16, -ah * 0.18, z), color=INK, weight=0.2)
            with k.frame(at=(0, 0, z)):
                chips(k, 12, aw, ah, 0.006)
            for s in (-1, 1):
                k.add('metal', prism([(-0.012, 0), (0.012, 0), (0.012, 0.02), (0.004, 0.028), (-0.012, 0.028)], 0.004, 0.0006, 1), at=(s * aw * 0.32, ah / 2 - 0.002, ad * 0.86 + 0.006), color='#b9bec3', uv='box')
            # lever on the right side, pulled halfway
            with k.frame(at=(aw / 2, ah * 0.1, ad * 0.45), rot=(0, 90, 0)):
                k.add('metal', cyl(0.03, 0.012, seg=18, bevel=0.002, axis='z', caps='top').move(z=0.006), color='#8e949a')
                with k.frame(rot=(0, 0, 32)):
                    p = fillet([(0, 0, 0.014), (0, 0.03, 0.014), (0, 0.045, 0.026), (0, 0.17, 0.026)], 0.02, 4)
                    k.add('metal', sweep(rrect(0.02, 0.007, 0.0015, 1), p, up=(0, 0, 1)), color='#a5abb1')
                    k.add('plastic', lathe([(0, 0), (0.012, 0), (0.0145, 0.02), (0.0145, 0.06), (0.012, 0.08), (0, 0.084)], 14, sharp=50), at=(0, 0.11, 0.026), color=SAFETY_R)
                    k.add('metal', bolt_geo(0.008, 0.006), at=(0, 0, 0.0175), color='#b9bec3', uv='box')
        # B: round glass meter in its socket box
        R = min(0.082, w * 0.105)
        xb, yb_ = w * 0.27, h * 0.24
        with k.frame(at=(xb, yb_, 0)):
            mw, mh = R * 2.5, R * 3.5
            k.add('paint', box(mw, mh, 0.075, 0.005, 2).drop('nz'), at=(0, -R * 0.35, 0.0375), color='#8d938f')
            with k.frame(at=(0, 0, 0.075)):
                k.add('metal', lathe([(R * 1.08, 0), (R * 1.08, 0.012), (R * 1.0, 0.016), (R * 0.95, 0.016), (R * 0.945, 0.001)], 34, sharp=40).rot(x=90), color='#c1c6ca', uv='box')
                k.add('paint', disc(R * 0.95, 26, axis='z').move(z=0.008), color='#e8e2cf', uv='box', cull=False, crevice=0)
                flat(k, 'paint', R * 1.15, R * 0.3, (0, R * 0.42, 0.009), INK)
                for i, s in enumerate('99998'):
                    text(k, s, R * 0.19, at=((i - 2) * R * 0.22, R * 0.42, 0.0098), color='#f3eee0' if i < 4 else '#ff9a7a', seg=1)
                text(k, 'KILOWATT HOURS', R * 0.095, at=(0, R * 0.14, 0.0086), color=INK, seg=1)
                k.add('metal', cyl(R * 0.62, 0.0014, seg=28).move(0, -R * 0.12, 0.018), color='#d7dbe0')
                k.add('paint', box(R * 0.05, 0.0018, R * 0.2), at=(R * 0.12, -R * 0.12, 0.018 + R * 0.5), color='#b3231a')
                text(k, 'SPINS WHEN HAPPY', R * 0.085, at=(0, -R * 0.44, 0.0086), color=INK, seg=1)
                k.add('clear', lathe([(R * 0.93, 0.012), (R * 0.9, 0.032), (R * 0.72, 0.045), (R * 0.35, 0.051), (0, 0.052)], 26, sharp=80).rot(x=90), color=(0.05, 0.055, 0.055), cull=False, crevice=0)
            plate(k, mw * 0.72, 0.02, ['DO NOT TIP METER'], 0.006, at=(0, -R * 1.62, 0.075))
        # C: motor starter with buttons, D: junction box
        xc, yc, cw_, chh = w * 0.27, -h * 0.2, w * 0.3, h * 0.24
        with k.frame(at=(xc, yc, 0)):
            k.add('paint', box(cw_, chh, 0.085, 0.006, 2).drop('nz'), at=(0, 0, 0.0425), color='#c5c9c4')
            k.add('paint', box(cw_ - 0.01, chh - 0.01, 0.012, 0.005, 2).drop('nz'), at=(0, 0, 0.09), color='#d2d5cf')
            with k.frame(at=(-cw_ * 0.18, chh * 0.13, 0.096)):
                button(k, 0.017, '#2c9a55', '#17191b')
            with k.frame(at=(-cw_ * 0.18, -chh * 0.2, 0.096)):
                button(k, 0.021, '#c23023', '#17191b')
            with k.frame(at=(cw_ * 0.24, chh * 0.13, 0.096)):
                lamp(k, 0.010, AMBER)
            lines(k, ['GO', '', '', 'NO'], 0.0125, (cw_ * 0.24, -chh * 0.13, 0.096), INK)
        jy, jx, js = h * 0.32, -w * 0.18, min(0.15, w * 0.2)
        with k.frame(at=(jx, jy, 0)):
            k.add('steel', box(js, js, 0.05, 0.003, 1).drop('nz'), at=(0, 0, 0.025), color='#a9aeb2')
            k.add('steel', box(js + 0.004, js + 0.004, 0.003, 0.0012, 1).drop('nz'), at=(0, 0, 0.0515), color='#b6bbbf')
            bolt_row(k, [(sx * js * 0.4, sy * js * 0.4) for sx in (-1, 1) for sy in (-1, 1)], 0.0035, z=0.053, washer=False)
            text(k, 'LIVE', 0.02, at=(0, 0.004, 0.0532), rot=(0, 0, 7), color='#a3261c', weight=0.13)
            text(k, 'PROBABLY', 0.009, at=(0.004, -0.019, 0.0532), rot=(0, 0, 4), color='#a3261c', weight=0.13)
        # conduit runs with couplings
        z = 0.03
        r_ = 0.0125

        def run(pts, r=r_):
            pipe(k, pts, r, '#a9aeb2', 'steel', bend=r * 3.2, seg=10, per=4)
            for a, b in ((pts[0], pts[1]), (pts[-1], pts[-2])):
                a, b = np.array(a, float), np.array(b, float)
                u = (b - a) / np.linalg.norm(b - a)
                k.add('metal', cyl(r * 1.4, r * 1.3, seg=10).align(u, a + u * r * 0.65), color='#c1c6ca')
        run([(jx, jy - js / 2, z), (jx, ya + ah / 2, z)])
        run([(jx + js / 2, jy, z), (xb - R * 1.25, jy, z)])
        run([(xb, yb_ - R * 2.1, z), (xb, yc + chh / 2, z)])
        run([(jx - w * 0.02, jy + js / 2, z), (jx - w * 0.02, h / 2 - 0.002, z)], 0.016)
        run([(xc - cw_ * 0.1, yc - chh / 2, z), (xc - cw_ * 0.1, -h * 0.43, z), (xa + aw * 0.1, -h * 0.43, z), (xa + aw * 0.1, ya - ah / 2, z)])
        for x, y, v_ in ((jx - w * 0.02, h * 0.45, 0), (xa + aw * 0.55, -h * 0.43, 1)):
            with k.frame(at=(x, y, 0), rot=(0, 0, 90 * v_)):
                k.add('steel', box(0.055, 0.014, 0.0025, 0.0008, 1), at=(0, 0, 0.0015), color='#9aa0a5')
                q = [(-0.018, 0, 0.002), (-0.016, 0, 0.03), (0, 0, 0.047), (0.016, 0, 0.03), (0.018, 0, 0.002)]
                k.add('steel', sweep(rrect(0.013, 0.002), catmull(q, 3), up=(0, 1, 0)), color='#b6bbbf')
        with k.frame(at=(-w * 0.41, h * 0.39, 0.004)):
            tag(k, 0.062, 0.09, ['LAST TESTED', '1974', 'PASSED OUT'], 0.0066, head='#2f6f4a', title='CHECK', string=0.022)


def _panel_data(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    shell = k.accent('#23272c')
    zb = -d / 2
    D = d - 0.022
    with k.frame(at=(0, 0, zb)):
        k.add('paint', box(w, h, D, 0.003, 2).drop('nz'), at=(0, 0, D / 2), color=shell)
        dark(k, w - 0.05, h - 0.05, (0, 0, D + 0.0008), color='#0c0e10')
        # rows of modules behind the glass
        head = min(0.2, h * 0.17)
        iw, ih = w - 0.09, h - head - 0.1
        n = max(2, round(ih / 0.165))
        ry = ih / n
        ytop = h / 2 - head - 0.035
        mw = 0.0178
        for r_ in range(n):
            y = ytop - ry * (r_ + 0.5)
            k.add('steel', box(iw, 0.035, 0.0012), at=(0, y, D + 0.0016), color='#8b9197', cull=False)
            m = int((iw - 0.02) / mw)
            x = -m * mw / 2
            i = 0
            pat = (3, 1, 1, 1, 3, 1, 1, 2, 1, 1, 1, 3, 2, 1)
            q = r_ * 5
            while i < m:
                c = min(pat[q % len(pat)], m - i)
                q += 1
                cx = x + c * mw / 2
                fill = not (r_ == n - 1 and i > m * 0.55)
                k.add('plastic', box(c * mw - 0.0008, 0.084, 0.007).drop('nz'), at=(cx, y, D + 0.0045), color='#d3d7da' if fill else '#1b1e22', crevice=0.4)
                if fill:
                    k.add('plastic', box(c * mw - 0.0008, 0.043, 0.006).drop('nz'), at=(cx, y, D + 0.0105), color='#dde0e2', crevice=0.4)
                    on = (q * 7 + r_) % 13 != 0
                    k.add('plastic', box(c * mw * 0.62, 0.011, 0.006).drop('nz'), at=(cx, y + (0.006 if on else -0.006), D + 0.0155), color='#20242a' if c != 2 else '#2a62b8')
                    k.add('glow', plane(0.0036, 0.0036).move(z=0.0005), at=(cx, y + 0.0155, D + 0.0135), color=GREEN if on else RED, cull=False, crevice=0, blink=(k.r(0.4, 1.4), k.r()) if q % 5 == 0 else None)
                i += c
                x += c * mw
            flat(k, 'paint', iw, 0.009, (0, y - 0.052, D + 0.0012), '#c9d2da')
            for j in range(m):
                if j % 3 == 0:
                    text(k, f'{r_ + 1}{chr(65 + (j // 3) % 26)}', 0.0055, at=(-m * mw / 2 + (j + 0.7) * mw, y - 0.052, D + 0.0016), color=INK, seg=1)
        # smoked glass door with a frame, hinges left, handle right
        zd = D + 0.0195
        dh = h - head - 0.035
        cyd = -h / 2 + 0.012 + dh / 2
        with k.frame(at=(0, cyd, zd - 0.004)):
            k.add('paint', prism(rrect(w - 0.024, dh, 0.004, 3), 0.012, 0.0014, 2, holes=[rrect(w - 0.095, dh - 0.07, 0.006, 3)]), color=shell.shade(1.15), uv='box')
            k.add('clear', plane(w - 0.09, dh - 0.065).move(z=0.002), color=(0.045, 0.055, 0.065), cull=False, crevice=0)
            with k.frame(at=(w / 2 - 0.03, 0, 0.006)):
                k.add('chrome', prism(rrect(0.017, 0.15, 0.006, 3), 0.005, 0.0012, 1).drop('nz').move(z=0.0025), color='#9ba2a9', uv='box')
                with k.frame(at=(0, -0.058, 0.005)):
                    hw.cam_lock(k, 0.0055)
        # head: display, status strip
        yh = h / 2 - head / 2 - 0.012
        with k.frame(at=(0, yh, D)):
            k.add('paint', box(w - 0.024, head - 0.016, 0.018, 0.003, 2).drop('nz'), at=(0, 0, 0.009), color=shell.shade(1.15))
            sw, sh = min(0.21, w * 0.32), head * 0.58
            with k.frame(at=(-w / 2 + 0.045 + sw / 2, 0, 0.018)):
                k.add('gloss', prism(rrect(sw + 0.014, sh + 0.014, 0.006, 3), 0.002, 0.0006, 1).drop('nz').move(z=0.001), color='#07090b', uv='box')
                text(k, 'LOAD', 0.009, at=(-sw * 0.46, sh * 0.34, 0.0022), color=(0.35, 1.0, 2.2), slot='glow', align='left', seg=1)
                seven(k, '98.6', sh * 0.42, (0.5, 1.7, 3.4), at=(-sw * 0.16, -sh * 0.06, 0.002))
                text(k, 'KW', 0.013, at=(sw * 0.2, -sh * 0.18, 0.0022), color=(0.35, 1.0, 2.2), slot='glow', align='left', seg=1)
                for i in range(9):
                    b = 0.2 + 0.75 * abs(math.sin(i * 1.7 + 0.6))
                    k.add('glow', plane(sw * 0.028, sh * 0.34 * b).move(sw * (0.05 + i * 0.048), sh * (0.12 + 0.17 * b), 0.0024), color=(0.3, 1.2, 2.6) if i != 6 else (3.4, 1.0, 0.25), cull=False, crevice=0)
                text(k, 'NOMINAL. SOMEHOW.', 0.0075, at=(-sw * 0.46, -sh * 0.4, 0.0022), color=(0.3, 1.6, 0.7), slot='glow', align='left', seg=1)
            text(k, 'PDU 07', 0.026, at=(w / 2 - 0.05, 0.012, 0.018), color='#c9d2da', align='right', seg=3)
            text(k, 'FEEDS THE CLOUD', 0.0095, at=(w / 2 - 0.05, -0.022, 0.018), color='#8c98a4', align='right', seg=2)
            k.add('glow', plane(w - 0.05, 0.0045).move(z=0.0006), at=(0, -head / 2 + 0.013, 0.018), color=(0.08, 0.52, 1.9), cull=False, crevice=0)
        for sx in (-1, 1):
            with k.frame(at=(sx * (w / 2 + 0.0002), h * 0.3, D * 0.5), rot=(0, 90 * sx, 0)):
                hw.louvres(k, D * 0.6, 6, 0.011, 0.004)


# ═════════════════════════════ boiler ═════════════════════════════

def ring_band(k: Kit, R, y, h, t=0.004, color: Col = '#ffffff', slot='brass', seg=48, clamp=None) -> None:
    """Strap round a vertical vessel; `clamp` = angle (deg from +Z) of its tension bolt."""
    k.add(slot, lathe([(R - 0.001, y - h / 2), (R + t, y - h / 2 + t * 0.3), (R + t, y + h / 2 - t * 0.3), (R - 0.001, y + h / 2)], seg, sharp=40), color=color)
    if clamp is not None:
        a = clamp * DEG
        with k.frame(at=(math.sin(a) * (R + t), y, math.cos(a) * (R + t)), rot=(0, clamp, 0)):
            for s in (-1, 1):
                k.add(slot, box(0.004, h, 0.018, 0.001, 1), at=(s * 0.011, 0, 0.008), color=color)
            k.add('metal', cyl(0.0032, 0.05, seg=6, axis='x').move(0, 0, 0.011), color='#aeb4ba')
            for s in (-1, 1):
                k.add('metal', bolt_geo(0.0062, 0.005, washer=False).rot(y=90 * s).move(s * 0.0135, 0, 0.011), color='#aeb4ba', uv='box')


def lagged(k: Kit, pts, r, color: Col = '#ddd6c6', bend=None, bands=0.28, slot='fabric', band: Col = '#b9bec3', seg=16) -> None:
    """Insulated pipe: cloth or foil sleeve with metal straps every `bands` metres."""
    p = fillet(pts, bend or r * 2.2, 5) if len(pts) > 2 else np.asarray(pts, float)
    k.add(slot, tube(p, r, seg, smooth=0), color=color)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    n = max(1, int(L[-1] / bands))
    for i in range(n):
        s = L[-1] * (i + 0.5) / n
        j = min(len(L) - 2, int(np.searchsorted(L, s) - 1))
        d = (p[j + 1] - p[j]) / np.linalg.norm(p[j + 1] - p[j])
        k.add('metal', cyl(r + 0.0014, 0.014, seg=seg, caps='none').align(d, p[j] + d * (s - L[j])), color=band)


def flow_label(k: Kit, p, r, s, bg: Col, h=0.02, vertical=True, yaw=0.0, fg: Col = '#ffffff') -> None:
    """Pipe marker: coloured sleeve with the medium printed along the pipe."""
    L = text_width(s, h) + h * 1.6
    with k.frame(at=p, rot=(0, yaw, 0)):
        if vertical:
            k.add('paint', cyl(r + 0.0012, L, seg=16, caps='none'), color=bg)
            g = lettering(s, h, seg=2, split=0.4).rot(z=90)
            k.add('paint', g.deform(lambda q: np.stack([np.sin(q[:, 0] / r) * (r + 0.0018), q[:, 1], np.cos(q[:, 0] / r) * (r + 0.0018)], 1)), color=fg, uv='box', cull=False, crevice=0)
        else:
            k.add('paint', cyl(r + 0.0012, L, seg=16, caps='none', axis='x'), color=bg)
            g = lettering(s, h, seg=2, split=0.4)
            k.add('paint', g.deform(lambda q: np.stack([q[:, 0], np.sin(q[:, 1] / r) * (r + 0.0018), np.cos(q[:, 1] / r) * (r + 0.0018)], 1)), color=fg, uv='box', cull=False, crevice=0)


def plinth(k: Kit, w, d, h, color: Col = (1.5, 1.47, 1.42), stripe=False) -> None:
    """House-keeping plinth of cast concrete with eased, slightly broken edges."""
    k.add('concrete', dense(box(w, h, d, 0.008, 2).drop('ny'), 0.25, 'xz'), at=(0, h / 2, 0), color=color)
    if stripe:
        n = max(8, round(w / 0.075))
        y0, y1, lo, hi = 0.006, h - 0.007, -w / 2 + 0.006, w / 2 - 0.006
        for i in range(-1, n + 1):  # painted by hand along a board: slanted, clipped at the corners, a little worn
            e, sl = (hi - lo) / n, (y1 - y0) * 0.75
            xa = lo + i * e
            q = [(xa, y0), (xa + e, y0), (xa + e + sl, y1), (xa + sl, y1)]
            for ax_, lim, sg in ((0, lo, 1), (0, hi, -1)):  # clip against both ends
                out = []
                for a, b in zip(q, q[1:] + q[:1]):
                    ia, ib = (a[0] - lim) * sg >= 0, (b[0] - lim) * sg >= 0
                    if ia:
                        out.append(a)
                    if ia != ib:
                        t = (lim - a[0]) / (b[0] - a[0])
                        out.append((lim, a[1] + (b[1] - a[1]) * t))
                q = out
                if len(q) < 3:
                    break
            if len(q) >= 3:
                k.add('paint', Geo([(a, b, d / 2 + 0.0007) for a, b in q], [list(range(len(q)))]), color=lin(SAFETY_Y).shade(k.r(0.78, 1.0)) if i % 2 else '#2a2b2c', uv='box', cull=False, crevice=0)
        k.r(0, 1)


@kind('boiler', budget=25000)
def boiler(k: Kit) -> None:
    """Free-standing on its own plinth, flue leaves through the wall behind (−Z).
    0 riveted vertical steam boiler, glowing fire door, brass fittings (104, 102) · colour = shell paint
    1 clad pressure vessel, flanged red and blue mains, controller, torn insulation (104, 107) · colour = hot main
    2 streamlined enamel boiler of the 1950s with chrome dials (103, 105, 107) · colour = enamel
    3 polished copper kettle with onion dome on a tiled drum (102 coffee bar, 110) · colour = tiles"""
    with k.frame(at=(0, k.y0, 0)):
        [_boiler_steam, _boiler_clad, _boiler_enamel, _boiler_copper][k.v % 4](k)


def _flue(k: Kit, R, y0, y1, z0, zb, color: Col, slot='metal') -> None:
    """Stove pipe: rises from y0, turns at y1 into the wall at zb; crimped joints, damper, wall rose."""
    p = fillet([(0, y0, z0), (0, y1, z0), (0, y1, zb)], R * 1.35, 5)
    k.add(slot, tube(p, R, 24, smooth=0, caps=None), color=color)
    for y in (y0 + 0.02, y1 - R * 1.6):
        if y0 < y < y1:
            k.add(slot, torus(R + 0.001, 0.004, 24, 6).move(0, y, z0), color=color)
    k.add(slot, lathe([(R, 0), (R * 1.75, 0), (R * 1.7, 0.008), (R * 1.06, 0.02), (R, 0.02)], 26, sharp=40).rot(x=90).move(0, y1, zb), color=color, uv='box')


def _boiler_steam(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#2c4a3b')
    ph = 0.085
    plinth(k, w - 0.012, d - 0.012, ph)
    R = min(w * 0.355, d * 0.365)
    zc = -d * 0.055
    yb, yt = ph + 0.07, ph + (h - ph) * 0.665
    iron = '#23262a'
    dirt = grime(k, 0.66, 0.9, mottle=0.12)
    with k.frame(at=(0, 0, zc)):
        # cast base ring with ash-pit feet
        k.add('paint', lathe([(R + 0.035, ph), (R + 0.045, ph + 0.012), (R + 0.045, ph + 0.03), (R + 0.018, ph + 0.05), (R + 0.012, yb), (R, yb)], 48, sharp=40), color=iron, vcol=dirt)
        dome = [(R * math.cos(a * DEG), yt + R * 0.46 * math.sin(a * DEG)) for a in np.linspace(0, 72, 7)]
        ys = np.linspace(yb, yt, 9)
        k.add('paint', lathe([(R, y) for y in ys] + dome[1:], 48, sharp=50), color=col, vcol=dirt)
        ytop = dome[-1][1]
        # laps and rivets: two courses, top flange, vertical seam at the back right
        ym = yb + (yt - yb) * 0.47
        for y, hh in ((yb + 0.02, 0.05), (ym, 0.07), (yt - 0.012, 0.05)):
            k.add('paint', lathe([(R, y - hh / 2), (R + 0.0055, y - hh / 2 + 0.0015), (R + 0.0055, y + hh / 2 - 0.0015), (R, y + hh / 2)], 48, sharp=40), color=col.shade(0.94), vcol=dirt)
        n = int(TAU * R / 0.062)
        pts = []
        for y, off in ((ym - 0.02, 0), (ym + 0.02, 0.5), (yb + 0.02, 0.25), (yt - 0.012, 0.25)):
            for i in range(n):
                a = (i + off) * TAU / n
                q = (math.sin(a), 0.0, math.cos(a))
                pts.append(((q[0] * (R + 0.0055), y, q[2] * (R + 0.0055)), q))
        for i in range(int((yt - ym) / 0.06)):
            for da in (-0.05, 0.05):
                a = 100 * DEG + da
                q = (math.sin(a), 0.0, math.cos(a))
                pts.append(((q[0] * (R + 0.001), ym + 0.06 + i * 0.06, q[2] * (R + 0.001)), q))
        rivets(k, pts, 0.0095, col.shade(1.06), seg=8)
        for y in (yb + (ym - yb) * 0.5, ym + (yt - ym) * 0.52):
            ring_band(k, R, y, 0.032, 0.0025, BRASS_OLD, 'brass', clamp=64)
        # ── fire door front ──
        fw, fh = R * 1.0, min(0.40, (ym - yb) * 0.86)
        zf = R + 0.034
        y0 = yb + 0.018
        arch = lambda a, b, r: round_poly([(-a / 2, 0), (a / 2, 0), (a / 2, b), (-a / 2, b)], [r * 0.2, r * 0.2, r, r], 6)
        k.add('paint', prism(arch(fw, fh, 0.1), 0.18, 0.006, 2).drop('nz'), at=(0, y0, zf - 0.09), color=iron, uv='box', vcol=dirt)
        with k.frame(at=(0, y0, zf)):
            # ash door below: butterfly damper with fire behind its slots
            ah = fh * 0.27
            k.add('paint', prism(rrect(fw * 0.82, ah, 0.012, 3), 0.014, 0.003, 2).drop('nz'), at=(0, 0.022 + ah / 2, 0.007), color='#2d3136', uv='box')
            for x in (-1, 1):
                with k.frame(at=(x * fw * 0.2, 0.022 + ah / 2, 0.0142)):
                    r_ = ah * 0.38
                    fire(k, r_ * 2.12, r_ * 2.12, (0, 0, 0.0002), 0.85, 6, 6, True)
                    for i in range(6):
                        q = arc_band(r_ * 0.22, r_ * 1.06, i * 60 + 14, i * 60 + 46, 3, 0.0)
                        k.add('paint', q.move(z=0.0016), color='#3a3f45', uv='box', cull=False, crevice=0)
                    k.add('paint', lathe([(r_ * 1.0, 0), (r_ * 1.14, 0), (r_ * 1.14, 0.005), (r_ * 1.0, 0.005)], 20, sharp=40).rot(x=90), color='#3a3f45', uv='box')
                    k.add('brass', lathe([(r_ * 0.24, 0), (r_ * 0.24, 0.004), (r_ * 0.13, 0.008), (r_ * 0.16, 0.018), (0, 0.022)], 12, sharp=50).rot(x=90), color='#ffffff', uv='box')
            # fire door, slightly ajar: a hot line all round
            y1 = 0.022 + ah + 0.016
            dh = fh - y1 - 0.02
            dw = fw * 0.82
            o = round_poly([(-dw / 2, 0), (dw / 2, 0), (dw / 2, dh), (-dw / 2, dh)], [0.012, 0.012, 0.075, 0.075], 6)
            k.add('glow', prism([(x * 0.985, y * 0.985 + 0.002) for x, y in o], 0.0003).drop('nz px nx py ny').move(0, y1, 0.0006), color=(0.36, 0.055, 0.003), cull=False, crevice=0)
            with k.frame(at=(-dw / 2 - 0.004, y1, 0.004), rot=(0, -3.2, 0)):
                k.add('paint', prism([(x * 0.985, y * 0.985) for x, y in o], 0.02, 0.004, 2, holes=[[(x * 0.5, dh * 0.62 + y) for x, y in rrect(dw * 0.62, 0.052, 0.022, 4)]]), at=(dw / 2 + 0.004, 0, 0.01), color='#31353a', uv='box')
                with k.frame(at=(dw / 2 + 0.004, 0, 0.0205)):
                    # mica window with bars
                    fire(k, dw * 0.35, 0.062, (0, dh * 0.62, -0.012), 1.1, 11, 6)
                    for i in range(4):
                        k.add('paint', box(0.006, 0.056, 0.006, 0.001, 1), at=((i - 1.5) * dw * 0.062, dh * 0.62, -0.006), color='#25282c')
                    k.add('brass', prism(rrect(dw * 0.40, 0.076, 0.03, 5), 0.005, 0.0012, 1, holes=[rrect(dw * 0.32, 0.052, 0.02, 4)]).drop('nz'), at=(0, dh * 0.62, 0.0022), color=BRASS_OLD, uv='box')
                    text(k, 'HOT AIR DEPT.', 0.019, at=(0, dh * 0.30, 0.0002), color='#c9a45e', fit=dw * 0.78, weight=0.2, slot='paint')
                    for y in (dh * 0.16, dh * 0.86):  # strap hinges
                        k.add('paint', prism([(-dw / 2 - 0.016, -0.013), (dw * 0.12, -0.008), (dw * 0.17, 0), (dw * 0.12, 0.008), (-dw / 2 - 0.016, 0.013)], 0.006, 0.0012, 1), at=(0, y, 0.003), color='#1c1f22', uv='box')
                        k.add('metal', cyl(0.008, 0.036, seg=10, bevel=0.001), at=(-dw / 2 - 0.016, y, 0.0), color='#7b8187')
                        bolt_row(k, [(-dw * 0.32, y), (-dw * 0.08, y)], 0.0048, '#7b8187', z=0.006, washer=False)
                    with k.frame(at=(dw * 0.40, dh * 0.42, 0)):  # latch with coil-spring grip
                        k.add('metal', box(0.02, 0.05, 0.012, 0.002, 1), at=(0, 0, 0.006), color='#7b8187')
                        k.add('metal', rod((0, 0, 0.01), (0, 0, 0.04), 0.0055, 8), color='#8b9197')
                        coil = [(0.0095 * math.cos(t), -0.01 - 0.0011 * t * 1.45, 0.04 + 0.0095 * math.sin(t)) for t in np.linspace(0, TAU * 8, 89)]
                        k.add('chrome', tube(coil, 0.0024, 5, smooth=0), color=C.steel)
                        k.add('metal', rod((0, 0.006, 0.04), (0, -0.09, 0.04), 0.0045, 8), color='#8b9197')
        # maker's plate
        with k.frame(at=(0, ym + (yt - ym) * 0.27, R - 0.004)):
            o = ellipse(R * 0.82, 0.13, 28)
            k.add('brass', prism(o, 0.016, 0.002, 1).drop('nz'), at=(0, 0, 0.006), color=BRASS_OLD, uv='box')
            k.add('paint', prism(ellipse(R * 0.76, 0.115, 28), 0.0004).drop('nz px nx py ny'), at=(0, 0, 0.0148), color='#6d1f1a', uv='box', cull=False, crevice=0)
            lines(k, [('PARALLAX WORKS', 1.0), ('VERTICAL BOILER NO. 2', 0.62), ('NO. 1 WAS HORIZONTAL', 0.5)], 0.02, (0, 0, 0.0152), '#e8cf94', fit=R * 0.62)
        # water gauge on the left shoulder
        a = -46 * DEG
        gx, gz = math.sin(a) * R, math.cos(a) * R
        ga, gb = ym + 0.09, ym + (yt - ym) * 0.78
        with k.frame(at=(gx, 0, gz), rot=(0, -46, 0)):
            for y in (ga, gb):
                k.add('brass', cyl(0.018, 0.006, seg=14, axis='z').move(0, y, 0.003), color='#ffffff')
                k.add('brass', cyl(0.009, 0.05, seg=12, axis='z').move(0, y, 0.026), color='#ffffff')
                k.add('brass', box(0.026, 0.03, 0.026, 0.005, 2), at=(0, y, 0.052), color='#ffffff')
                k.add('brass', cyl(0.0055, 0.03, seg=8, axis='x').move(0.024, y, 0.052), color='#ffffff')
                k.add('gloss', sphere(0.0095, 10, 6).move(0.043, y, 0.052), color='#1a1412')
            k.add('clear', cyl(0.0085, gb - ga - 0.02, seg=12, caps='none').move(0, (ga + gb) / 2, 0.052), color=(0.07, 0.08, 0.08), cull=False, crevice=0)
            wl = (gb - ga) * 0.36
            k.add('gloss', cyl(0.0062, wl, seg=10, caps='top').move(0, ga + wl / 2 + 0.012, 0.052), color='#7fa8a4', cull=False)
            for s in (-1, 1):
                k.add('brass', rod((s * 0.017, ga, 0.058), (s * 0.017, gb, 0.058), 0.0022, 6), color='#ffffff')
            k.add('paint', box(0.03, 0.004, 0.0015), at=(0, ga + (gb - ga) * 0.6, 0.0725), color=SAFETY_R)
        # pressure gauge on its syphon
        gy = yt - 0.09
        k.add('brass', tube(catmull([(0.03, gy - 0.05, R - 0.004), (0.03, gy - 0.05, R + 0.03), (0.055, gy - 0.075, R + 0.034), (0.03, gy - 0.10, R + 0.036), (0.005, gy - 0.075, R + 0.038), (0.03, gy - 0.05, R + 0.04), (0.03, gy + 0.0, R + 0.036)], 5), 0.0058, 8, smooth=0), color='#ffffff')
        with k.frame(at=(0.03, gy + 0.062, R + 0.022)):
            gauge(k, 0.078, 0.71, 'STEAM', rim='brass', face='#f5eedb', zone=(0.7, 1.0), depth=0.05, numbers=('0', '2', '4', '6', '8', '10'))
        # crown: collar, damper, flue
        fr = R * 0.29
        k.add('paint', lathe([(R * 0.60, ytop - 0.012), (R * 0.62, ytop + 0.012), (R * 0.42, ytop + 0.02), (fr + 0.02, ytop + 0.075), (fr + 0.016, ytop + 0.12), (fr, ytop + 0.12)], 32, sharp=40), color=iron)
        bolt_row_ring(k, R * 0.54, ytop + 0.0145, 12, 0.0075)
        _flue(k, fr, ytop + 0.1, h - fr * 1.78, 0, -d / 2 - zc, '#6c7177')
        ydm = ytop + 0.2
        if h - fr * 2.4 - ydm > 0:
            k.add('metal', rod((-fr - 0.03, ydm, 0), (fr + 0.02, ydm, 0), 0.005, 8), color='#9ba1a7')
            k.add('metal', sweep(rrect(0.012, 0.004, 0.001, 1), [(-fr - 0.03, ydm, 0), (-fr - 0.034, ydm - 0.07, 0.02)], up=(1, 0, 0)), color='#9ba1a7')
        # safety valve: lever and ball weight on the left of the crown
        vx, vz = -R * 0.66, R * 0.24
        vy = yt + R * 0.46 * math.sin(math.acos(min(1, math.hypot(vx, vz) / R)))
        with k.frame(at=(vx, vy - 0.012, vz), rot=(0, -78, 0)):
            k.add('brass', lathe([(0.036, 0), (0.036, 0.014), (0.02, 0.02), (0.02, 0.05), (0.03, 0.062), (0.03, 0.075), (0.012, 0.085), (0.012, 0.095), (0, 0.095)], 16, sharp=40), color='#ffffff')
            k.add('brass', box(0.012, 0.05, 0.018, 0.002, 1), at=(-0.026, 0.09, 0), color='#ffffff')
            k.add('metal', box(0.26, 0.012, 0.007, 0.001, 1), at=(0.098, 0.104, 0), color='#9ba1a7')
            k.add('paint', sphere(0.031, 16, 10).move(0.185, 0.092, 0), color=iron)
            k.add('metal', cyl(0.0035, 0.024, seg=8).move(0.185, 0.118, 0), color='#9ba1a7')
            tagp = (0.12, 0.098, 0.004)
            with k.frame(at=tagp):
                tag(k, 0.052, 0.072, ['HISSING', 'IS A', 'FEATURE'], 0.0072, bg='#ead9a6', string=0.018)
        # whistle with a pull chain
        with k.frame(at=(R * 0.42, yt + R * 0.46 * math.sin(math.acos(0.5)) - 0.012, R * 0.27)):
            k.add('brass', lathe([(0.016, 0), (0.016, 0.014), (0.008, 0.018), (0.008, 0.045), (0.014, 0.05), (0.014, 0.056), (0.0045, 0.058), (0.0045, 0.068), (0.0135, 0.066), (0.0135, 0.115), (0.007, 0.124), (0, 0.128)], 14, sharp=40), color='#ffffff')
            chain(k, [(0.012, 0.03, 0.004), (0.034, 0.0, 0.03), (0.036, -0.10, 0.058)], 0.016, 0.0016, '#d2b06b')
            k.add('oak', lathe([(0, -0.045), (0.007, -0.042), (0.0085, -0.02), (0.005, 0), (0, 0)], 10, sharp=60, grain='axis').move(0.036, -0.10, 0.058), color='#c9a37a')
    # steam main on the right: lagged, valve, down to the floor
    xr = w / 2 - 0.074
    ys_ = min(ytop + 0.03, h - 0.26)
    rs = 0.026
    zs = zc
    px = R * 0.45
    k.add('paint', lathe([(0.052, -0.03), (0.052, 0.012), (0.03, 0.018), (0.03, 0.05)], 16, sharp=40).move(px, yt + R * 0.40, zs), color=iron)
    pipe(k, [(px, yt + R * 0.36, zs), (px, ys_ + 0.12, zs), (xr, ys_ + 0.12, zs), (xr, ys_ - 0.13, zs)], rs, '#8c3a2c', bend=0.075, seg=14)
    gate_valve(k, (xr, ys_ - 0.21, zs), (0, -1, 0), (0, 0, 1), rs, '#33383d', SAFETY_R, wheel_r=0.075, turn=20)
    lagged(k, [(xr, ys_ - 0.285, zs), (xr, ph + 0.05, zs)], rs + 0.016, bands=0.24)
    flange(k, (xr, ph + 0.03, zs), (0, -1, 0), rs + 0.004, '#33383d', pair=False, t=0.014, R=0.056)
    flow_label(k, (xr, (ys_ + ph) / 2 - 0.02, zs), rs + 0.0166, 'STEAM', '#8c3a2c', 0.024, yaw=12)
    # feed on the left: thin green pipe with check valve and stop cock
    xl = -w / 2 + 0.05
    yf = yb + 0.20
    pipe(k, [(xl, ph, zs + 0.05), (xl, yf, zs + 0.05), (-R * 0.9, yf, zs + 0.05)], 0.0165, '#35684b', bend=0.05, seg=12)
    k.add('metal', cyl(0.032, 0.006, seg=16, caps='top').move(xl, ph + 0.003, zs + 0.05), color='#9ba1a7')
    ball_valve(k, (xl, ph + 0.13, zs + 0.05), (0, 1, 0), (0, 0, 1), 0.0165, '#2456a8')
    # blow-down stain and puddle of rust on the plinth
    for i in range(3):
        rr = 0.05 + 0.03 * i
        k.add('paint', disc(1, 14).scale(rr * 1.3, 1, rr * 0.7).move(xl + 0.07 + i * 0.03, ph + 0.0007 + i * 0.0002, zs + 0.13 + i * 0.02) if i == 2 else disc(1, 12).scale(0.012, 1, 0.010).move(xl + 0.16 + i * 0.04, ph + 0.0009, zs + 0.23), color=('#4a3b2c', '#4a3b2c', '#5d5348')[i], uv='box', cull=False, crevice=0)


def bolt_row_ring(k: Kit, r, y, n, s, color: Col = '#8b9197', up=1) -> None:
    """Bolts on a horizontal pitch circle."""
    o = k.r(0, 1)
    k.add('metal', join([bolt_geo(s, s * 0.7, washer=False).rot(x=-90 * up).move(math.sin((i + o) * TAU / n) * r, y, math.cos((i + o) * TAU / n) * r) for i in range(n)]), color=color, uv='box', crevice=0.4)


def _boiler_clad(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    hot = k.accent('#b23a2a')
    ph = 0.09
    plinth(k, w - 0.012, d - 0.012, ph, stripe=True)
    R = min(w * 0.335, d * 0.36)
    zc = -d * 0.04
    yb, yt = ph + 0.30, h - 0.36
    alu = '#c3c8cb'
    with k.frame(at=(0, 0, zc)):
        # legs: channel feet with base plates
        for i in range(4):
            a = (45 + 90 * i) * DEG
            x, z = math.sin(a) * R * 0.82, math.cos(a) * R * 0.82
            k.add('paint', bar((x, ph + 0.012, z), (x, yb + 0.05, z), 0.05, 0.05, 0.004, up=(math.sin(a), 0, math.cos(a))), color='#3b4148')
            k.add('paint', box(0.12, 0.012, 0.12, 0.002, 1), at=(x, ph + 0.006, z), rot=(0, math.degrees(a), 0), color='#3b4148')
            with k.frame(at=(x, ph + 0.012, z), rot=(0, math.degrees(a), 0)):
                with k.frame(rot=(-90, 0, 0)):
                    bolt_row(k, [(0.043, 0.043), (-0.043, 0.043)], 0.007)
        # jacket: courses with rolled beads, lap seams and screws
        n = max(3, round((yt - yb) / 0.42))
        hh = (yt - yb) / n
        for i in range(n):
            y0, y1 = yb + i * hh, yb + (i + 1) * hh
            r0 = R - 0.002 * (i % 2)
            body = lathe([(r0, y0), (r0 + 0.0045, y0 + 0.008), (r0, y0 + 0.016), (r0, (y0 + y1) / 2), (r0, y1)], 40, sharp=60)
            k.add('metal', body.noise(0.0022, 9, seed=i + 3), color=alu, grain='y', vcol=grime(k, 0.78, 0.9, mottle=0.06))
            sa = (24 + 118 * i) % 360
            with k.frame(rot=(0, sa, 0)):
                k.add('metal', box(0.034, hh - 0.02, 0.0016).drop('nz'), at=(0, (y0 + y1) / 2 + 0.006, r0 + 0.0018), color=alu, grain='y')
                m = int(hh / 0.075)
                k.add('metal', join([disc(0.0042, 7, axis='z').move(0.009, y0 + 0.03 + j * (hh - 0.05) / max(1, m - 1), r0 + 0.0032)._like(uv=None) for j in range(m)]), color='#8d9399', uv='box', cull=False, crevice=0)
        # dished heads, bottom outlet
        top = [(R + 0.004, yt - 0.012), (R + 0.004, yt), (R * 0.97, yt + 0.02), (R * 0.80, yt + 0.075), (R * 0.5, yt + 0.115), (R * 0.2, yt + 0.128), (0, yt + 0.13)]
        k.add('metal', lathe(top, 40, sharp=30), color=alu)
        for i in range(8):
            a = i * 45 + 11
            with k.frame(rot=(0, a, 0)):
                k.add('metal', sweep(rrect(0.012, 0.003), [(0, y + 0.0014, r * 0.995) for r, y in top[2:6]], up=(0, 1, 0)), color='#b5babe')
        k.add('metal', lathe([(0, yb - 0.09), (R * 0.3, yb - 0.085), (R * 0.75, yb - 0.05), (R, yb), (R, yb + 0.002)], 40, sharp=50), color='#a9aeb2')
        for y in (yb + hh * 0.98, yt - hh * 0.98):
            ring_band(k, R + 0.001, y + 0.02, 0.022, 0.0014, '#d3d8dc', 'metal', seg=40, clamp=-52)
        # torn patch with glass wool
        with k.frame(rot=(0, -36, 0)):
            y = yb + hh * 0.56
            tw, th = 0.20, 0.17
            jag = [(-1, -0.7), (-0.5, -1), (0.2, -0.86), (0.75, -1), (1, -0.4), (0.86, 0.3), (1, 0.9), (0.3, 0.8), (-0.3, 1), (-0.9, 0.7), (-0.8, 0.0)]
            bend = lambda off: lambda p: np.stack([np.sin(p[:, 0] / R) * (R + off + p[:, 2]), p[:, 1], np.cos(p[:, 0] / R) * (R + off + p[:, 2])], 1)
            m = 33  # outline of the hole, resampled; wool swells out of it, the sheet lip curls up all round
            J = np.array(jag + jag[:1], float) * (tw / 2, th / 2)
            cum = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(J, axis=0), axis=1))])
            sj = np.linspace(0, cum[-1], m)
            rim = np.stack([np.interp(sj, cum, J[:, 0]), np.interp(sj, cum, J[:, 1])], 1)
            wool = sheet(np.array([[(x * t, yy * t, 0.018 * (1 - t ** 3) - 0.001) for x, yy in rim] for t in (1.0, 0.9, 0.72, 0.5, 0.28, 0.02)]))
            wool = wool.noise(0.017, 34, seed=5)
            wool = wool if wool.face_normals()[0][:, 2].mean() > 0 else wool.flip()
            k.add('boucle', wool.deform(bend(0.0)).move(y=y), color='#d9b04c', cull=False)
            lip = sheet(np.array([[(x * t, yy * t, zz) for x, yy in rim] for t, zz in ((1.10, 0.0022), (1.03, 0.0045), (0.97, 0.0095))]), sharp=80)
            lip = lip if lip.face_normals()[0][:, 2].mean() > 0 else lip.flip()
            k.add('metal', lip.deform(bend(0.0)).move(y=y), color='#dfe3e5', cull=False)
            k.add('metal', lip.flip().deform(bend(-0.0004)).move(y=y), color='#7b8187', cull=False)
            for (ax_, ay), (bx, by), curl in ((jag[0], jag[2], 0.05), (jag[4], jag[6], 0.045), (jag[7], jag[9], 0.06)):  # peeled flaps
                p0, p1 = np.array([ax_ * tw / 2, ay * th / 2]), np.array([bx * tw / 2, by * th / 2])
                m = (p0 + p1) / 2
                out = m / np.linalg.norm(m)
                g = []
                for t in np.linspace(0, 1, 5):
                    e = 1 - 0.75 * t
                    c = m + out * curl * math.sin(t * 1.9) * 0.7
                    g.append([(c[0] + (p[0] - m[0]) * e, c[1] + (p[1] - m[1]) * e, 0.006 + curl * (1 - math.cos(t * 1.9)) * 0.75) for p in (p0, p1)])
                f = sheet(np.array(g), sharp=60).deform(bend(0.0)).move(y=y)
                k.add('metal', f, color=alu, cull=False)
                k.add('metal', f.flip(), color='#a9aeb2', cull=False)
        # controller
        yk = yb + (yt - yb) * 0.60
        with k.frame(at=(0, yk, R - 0.01)):
            for x in (-0.07, 0.07):
                k.add('steel', box(0.03, 0.30, 0.03, 0.002, 1), at=(x, 0, 0.012), color='#9aa0a5')
            k.add('plastic', box(0.25, 0.27, 0.075, 0.008, 3).drop('nz'), at=(0, 0, 0.062), color='#dfe2e2')
            k.add('plastic', prism(rrect(0.226, 0.246, 0.006, 3), 0.004, 0.0012, 1).drop('nz'), at=(0, 0, 0.1015), color='#cdd1d3', uv='box')
            with k.frame(at=(0, 0.052, 0.1036)):
                k.add('gloss', prism(rrect(0.19, 0.1, 0.005, 3), 0.002).drop('nz').move(z=0.001), color='#06090a', uv='box')
                seven(k, '82.0', 0.042, (0.5, 3.6, 1.3), at=(-0.012, 0.012, 0.0022))
                text(k, '°C', 0.013, at=(0.066, 0.026, 0.0022), color=(0.4, 2.8, 1.0), slot='glow', seg=2)
                text(k, 'TARGET 21. OH WELL.', 0.0085, at=(0, -0.033, 0.0022), color=(3.2, 1.6, 0.3), slot='glow', seg=1, fit=0.17)
            for i, (c, on) in enumerate(((GREEN, False), (AMBER, True), (RED, True))):
                with k.frame(at=(-0.082 + i * 0.03, -0.028, 0.1036)):
                    lamp(k, 0.0055, c, on, blink=(1.5, 0.2) if i == 2 else None)
            for i in range(4):
                k.add('plastic', box(0.022, 0.016, 0.004, 0.0015, 1).drop('nz'), at=(-0.079 + i * 0.03, -0.062, 0.1055), color=('#5a6168', '#5a6168', '#5a6168', '#c8642e')[i])
            plate(k, 0.15, 0.024, ['PRESSURE IS A PRIVILEGE'], 0.0068, at=(-0.02, -0.098, 0.1036), slot='metal')
            with k.frame(at=(0.082, -0.048, 0.1036)):
                k.add('plastic', cyl(0.018, 0.012, 0.0155, seg=18, bevel=0.002, axis='z', caps='top').move(z=0.006), color='#23272b')
                flat(k, 'paint', 0.002, 0.012, (0.005, 0.007, 0.0121), '#ffffff', rot=(0, 0, -40))
            k.add('rubber', tube([(0.06, -0.135, 0.05), (0.063, -0.2, 0.05), (0.09, -0.32, 0.032), (0.075, yb - yk + 0.02, 0.026), (0.085, yb - yk - 0.10, 0.0), (0.08, ph - yk + 0.06, -0.03), (0.12, ph - yk + 0.008, -0.05), (0.2, ph - yk + 0.006, -0.10)], 0.006, 7, smooth=5, caps=None), color='#33383d', uv='box')
        # crown fittings: nozzle, relief valve, vent, thermometer pocket
        k.add('metal', lathe([(0.075, yt + 0.09), (0.075, yt + 0.17)], 20), color=alu)
        with k.frame(at=(-R * 0.5, yt + 0.095, R * 0.25)):
            k.add('brass', prism([(0.018 * math.cos(i * 60 * DEG), 0.018 * math.sin(i * 60 * DEG)) for i in range(6)], 0.03, 0.002, 1).rot(x=90).move(y=0.015), color=BRASS_OLD, uv='box')
            k.add('brass', lathe([(0.015, 0.03), (0.019, 0.04), (0.019, 0.07), (0.013, 0.08), (0.013, 0.11), (0.006, 0.116), (0, 0.116)], 14, sharp=40), color=BRASS_OLD)
            k.add('brass', cyl(0.011, 0.04, seg=10, axis='x').move(-0.028, 0.055, 0), color=BRASS_OLD)
            pipe(k, [(-0.046, 0.055, 0), (-(w / 2 - R * 0.5 - 0.03), 0.055, 0), (-(w / 2 - R * 0.5 - 0.03), ph + 0.10 - yt - 0.095, 0)], 0.0085, COPPER, 'metal', bend=0.035, seg=8)
        k.add('chrome', lathe([(0.012, 0), (0.012, 0.03), (0.02, 0.034), (0.02, 0.05), (0.006, 0.056), (0, 0.056)], 12, sharp=40).move(R * 0.1, yt + 0.12, -R * 0.45), color=C.steel)
    # mains: hot flow over the top to the right, cold return low on the left, each with valve, gauge and arrows
    r = 0.036
    xr, xl = w / 2 - 0.09, -w / 2 + 0.078
    yv = h - r - 0.006
    pipe(k, [(0, yt + 0.16, zc), (0, yv, zc), (xr, yv, zc), (xr, h * 0.55, zc)], r, hot, bend=0.085, seg=18)
    flange(k, (0, yt + 0.185, zc), (0, 1, 0), r, hot, bolts=8)
    gate_valve(k, (xr, h * 0.55 - 0.10, zc), (0, -1, 0), (0, 0, 1), r, hot, '#26292d', wheel_r=0.085)
    pipe(k, [(xr, h * 0.55 - 0.2, zc), (xr, ph + 0.02, zc)], r, hot, seg=18)
    k.add('metal', cyl(r * 1.8, 0.008, seg=20, caps='top').move(xr, ph + 0.004, zc), color='#9ba1a7')
    flow_label(k, (xr, h * 0.255, zc), r, 'HOT', '#f0ece0', 0.03, yaw=16, fg='#a3261c')
    cold = '#2d5f93'
    yc = yb + 0.12
    pipe(k, [(xl, ph + 0.02, zc + 0.1), (xl, yc, zc + 0.1), (-R * 0.85, yc, zc + 0.1)], r, cold, bend=0.085, seg=18)
    k.add('metal', cyl(r * 1.8, 0.008, seg=20, caps='top').move(xl, ph + 0.004, zc + 0.1), color='#9ba1a7')
    flange(k, (xl, ph + 0.10, zc + 0.1), (0, 1, 0), r, cold, bolts=8)
    flow_label(k, (xl, ph + 0.235, zc + 0.1), r, 'LESS', '#f0ece0', 0.026, yaw=-10, fg='#23456e')
    with k.frame(at=(xr, yv - 0.10, zc + r)):
        k.add('brass', cyl(0.009, 0.03, seg=8, axis='z').move(z=0.012), color=BRASS_OLD)
        with k.frame(at=(0, 0, 0.024)):
            gauge(k, 0.042, 0.83, 'BAR', rim='metal', rim_color='#b5babe', depth=0.024)


def _boiler_enamel(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#e6dcc0', '#e6dcc0')
    trim = '#23262a'
    bw, bd = w - 0.05, d - 0.165
    bh = h * 0.755
    foot = 0.11
    zc = 0.026
    r = min(0.13, bw * 0.16)
    dirt = grime(k, 0.80, 0.7, mottle=0.05)
    with k.frame(at=(0, 0, zc)):
        # recessed black toe, cast feet
        k.add('paint', prism(rrect(bw - 0.12, bd - 0.12, r * 0.7, 4), foot - 0.02).rot(x=90), at=(0, foot / 2 + 0.01, 0), color=trim, uv='box')
        for sx in (-1, 1):
            for sz in (-1, 1):
                k.add('chrome', lathe([(0.026, 0), (0.028, 0.004), (0.018, 0.03), (0.03, foot - 0.006), (0.03, foot + 0.004)], 14, sharp=50), at=(sx * (bw / 2 - 0.10), 0, sz * (bd / 2 - 0.10)), color='#c4c9cd')
        k.add('rubber', box(w - 0.004, 0.006, bd + 0.05, 0.002, 1), at=(0, 0.003, 0), color='#2a2c2e')
        # body: one deep-drawn shell, crowned top
        o = lambda e, rr: [(x, z) for x, z in rrect(bw - e, bd - e, rr, 7)]
        prof = [(foot, 0.012, r), (foot + 0.012, 0.0, r)] + [(foot + (bh - foot) * t, 0.0, r) for t in (0.3, 0.6, 0.86)] + [(bh - 0.05, 0.004, r), (bh - 0.02, 0.022, r), (bh - 0.004, 0.06, r), (bh + 0.012, 0.16, r * 0.8), (bh + 0.022, 0.34, r * 0.6)]
        k.add('gloss', solid(loft([[(x, y, z) for x, z in o(e, rr)] for y, e, rr in prof], sharp=40)), color=col, uv='box', vcol=dirt)
        # three speed lines round the shoulder and the waist
        F = bd / 2
        for y in (bh * 0.545, bh * 0.545 + 0.021, bh * 0.545 + 0.042):
            path = [(x, y, z) for x, z in rrect(bw + 0.001, bd + 0.001, r, 7)]
            k.add('chrome', sweep(rrect(0.006, 0.008, 0.002, 2), path, closed=True), color='#cfd4d8')
        # instrument island
        yi = bh * 0.775
        iw, ih = bw * 0.72, bh * 0.23
        k.add('chrome', prism(rrect(iw + 0.018, ih + 0.018, ih * 0.42, 9), 0.014, 0.004, 2).drop('nz'), at=(0, yi, F + 0.005), color='#c4c9cd', uv='box')
        k.add('gloss', prism(rrect(iw, ih, ih * 0.40, 9), 0.004, 0.001, 1).drop('nz'), at=(0, yi, F + 0.0125), color='#1f2a2c', uv='box')
        R = ih * 0.36
        for x, nm, val, zn in ((-iw * 0.27, 'WARMTH', 0.36, (0.75, 1)), (iw * 0.27, 'REGRET', 0.88, (0.6, 1))):
            with k.frame(at=(x, yi + ih * 0.03, F + 0.0145)):
                gauge(k, R, val, nm, rim='chrome', rim_color=C.steel, face='#f4ecd6', zone=zn, depth=0.028)
        with k.frame(at=(0, yi + ih * 0.10, F + 0.0145)):
            lamp(k, 0.013, (5.0, 1.6, 0.2))
        with k.frame(at=(0, yi - ih * 0.22, F + 0.0145)):
            k.add('gloss', lathe([(0.027, 0), (0.027, 0.004), (0.021, 0.008), (0.020, 0.022), (0.016, 0.026), (0, 0.026)], 20, sharp=40).rot(x=90), color='#e8dfc6', uv='box')
            flat(k, 'paint', 0.003, 0.014, (0, 0.009, 0.0262), '#a3261c')
        # badge: chrome script bar with enamel shield
        yb_ = bh * 0.545 + 0.021
        k.add('gloss', prism(round_poly([(-0.052, 0.045), (0.052, 0.045), (0.052, -0.01), (0, -0.058), (-0.052, -0.01)], [0.01, 0.01, 0.02, 0.006, 0.02], 4), 0.014, 0.003, 2).drop('nz'), at=(0, yb_, F + 0.007), color='#a62c20', uv='box')
        lines(k, [('ELDORAD-ISH', 1.0), ('NO. 5', 1.5)], 0.0105, (0, yb_ + 0.008, F + 0.0142), '#f5e9c8', fit=0.09)
        # fire door with ventilated chrome handle, and the lower service flap
        dw, dh = bw * 0.62, bh * 0.27
        yd = bh * 0.355
        k.add('rubber', prism(rrect(dw + 0.012, dh + 0.012, 0.045, 6), 0.0006).drop('nz').move(z=0.0004), at=(0, yd, F), color='#101112', uv='box', cull=False)
        k.add('gloss', solid(loft([[(x, y, z) for x, y in rrect(dw - e, dh - e, 0.042, 6)] for z, e in ((0, 0), (0.016, 0.0), (0.024, 0.008), (0.028, 0.03), (0.030, 0.08))], sharp=40)), at=(0, yd, F), color=col.shade(0.98), uv='box')
        with k.frame(at=(-dw * 0.02, yd + dh * 0.12, F + 0.030)):
            k.add('chrome', prism(rrect(dw * 0.5, 0.05, 0.022, 6), 0.006, 0.0018, 2, holes=[rrect(dw * 0.44, 0.034, 0.014, 5)]).drop('nz'), at=(0, 0, 0.002), color=C.steel, uv='box')
            fire(k, dw * 0.45, 0.036, (0, 0, 0.0004), 0.8, 13, 4)
            for i in range(5):
                k.add('paint', box(0.004, 0.036, 0.003).drop('nz'), at=((i - 2) * dw * 0.075, 0, 0.0018), color='#17191b')
        with k.frame(at=(dw * 0.40, yd, F + 0.024)):
            k.add('chrome', solid(loft([[(x, y, z) for x, y in rrect(a, b, a * 0.48, 4)] for z, a, b in ((0, 0.024, 0.034), (0.022, 0.018, 0.028))], sharp=50)), at=(0, 0.03, 0), color=C.steel, uv='box')
            k.add('chrome', solid(loft([[(x, y, z) for x, y in rrect(a, b, a * 0.48, 4)] for z, a, b in ((0.018, 0.018, 0.128), (0.03, 0.022, 0.134), (0.036, 0.012, 0.124))], sharp=50)), at=(0, -0.01, 0), color=C.steel, uv='box')
        for s in (-1, 1):
            k.add('chrome', cyl(0.007, 0.05, seg=10, bevel=0.0015), at=(-dw / 2 - 0.004, yd + s * dh * 0.3, F + 0.012), color=C.steel)
        yv = foot + (yd - dh / 2 - foot) * 0.5
        m = 5
        for i in range(m):
            y = yv + (i - (m - 1) / 2) * 0.0175
            L = bw * (0.5 - 0.04 * abs(i - 2))
            dark(k, L, 0.007, (0, y, F + 0.0006))
            k.add('chrome', box(L, 0.0035, 0.008, 0.001, 1).drop('nz'), at=(0, y + 0.005, F + 0.003), color='#c4c9cd')
        # side: rubber-stamped service sticker, inspection screws
        with k.frame(at=(bw / 2, bh * 0.70, 0), rot=(0, 90, 0)):
            plate(k, 0.16, 0.09, [('SERVICE LOG', 1.2), '1957  FINE', '1962  FINE', '1988  SMELLS FINE'], 0.0085, bg='#efe7d0', slot='paint')
        # flue
        fr = min(0.085, bd * 0.13)
        k.add('gloss', lathe([(fr * 2.1, bh + 0.010), (fr * 2.0, bh + 0.03), (fr * 1.3, bh + 0.042), (fr * 1.16, bh + 0.09), (fr, bh + 0.09)], 28, sharp=40).move(0, 0, -bd * 0.12), color=col.shade(0.96), uv='box')
        _flue(k, fr, bh + 0.05, h - fr * 1.78, -bd * 0.12, -d / 2 - zc, col.shade(0.9), 'gloss')
        # water pipes into the back
        for x, c in ((-bw * 0.36, '#c98a63'), (bw * 0.36, '#c98a63')):
            pipe(k, [(x, bh - 0.01, -bd * 0.28), (x, bh + 0.13, -bd * 0.28), (x, bh + 0.13, -d / 2 - zc)], 0.014, c, 'metal', bend=0.04, seg=10)
            k.add('brass', prism([(0.022 * math.cos(i * 60 * DEG), 0.022 * math.sin(i * 60 * DEG)) for i in range(6)], 0.018, 0.0015, 1).rot(x=90).move(x, bh + 0.035, -bd * 0.28), color='#ffffff', uv='box')
        with k.frame(at=(bw * 0.36, bh + 0.055, -bd * 0.28)):
            with k.frame(at=(0.0, 0, 0.012)):
                tag(k, 0.05, 0.075, ['WARM', 'ON', 'TUESDAYS'], 0.0074, bg='#f0c23a', string=0.03)


def _boiler_copper(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    tile = k.accent('#1f5c56')
    R = min(w, d) / 2 - 0.035
    base = h * 0.31
    cu = lin('#dc8f68')
    # tiled drum: courses of upright glazed tiles with a brass foot rail and stone top
    n = max(24, int(TAU * R / 0.066) // 2 * 2)
    k.add('stone', lathe([(R + 0.03, 0), (R + 0.034, 0.006), (R + 0.034, 0.05), (R + 0.022, 0.062), (R, 0.062)], 48, sharp=40), color='#6f6a62')
    k.add('paint', cyl(R - 0.004, base - 0.1, seg=48, caps='none').move(y=(base - 0.1) / 2 + 0.06), color='#cfc7b6')
    hh = (base - 0.06 - 0.035) / max(1, round((base - 0.1) / 0.2))
    rows = max(1, round((base - 0.1) / 0.2))
    for j in range(rows):
        for i in range(n):
            a = (i + 0.5 * (j % 2)) * 360 / n
            tw = TAU * R / n - 0.0032
            s = k.r(0.72, 1.18)
            with k.frame(rot=(0, a, 0)):
                k.add('gloss', box(tw, hh - 0.0032, 0.011, 0.0025, 1).drop('nz'), at=(0, 0.062 + hh * (j + 0.5), R - 0.001), rot=(k.r(-0.5, 0.5), k.r(-0.7, 0.7), 0), color=tile.shade(s), uv='box', crevice=0.5)
    k.add('stone', lathe([(R - 0.01, base - 0.036), (R + 0.026, base - 0.034), (R + 0.030, base - 0.028), (R + 0.030, base - 0.006), (R + 0.024, base), (R * 0.8, base)], 48, sharp=40), color='#e6e0d4')
    # kettle: straight wall, bulged belt, onion dome, chimney
    rk = R * 0.93
    y0, y1 = base, h * 0.60
    bodyp = [(rk * 0.93, y0), (rk * 0.955, y0 + 0.01), (rk * 0.955, y0 + 0.03)] + [(rk * (0.95 + 0.05 * math.sin(t * math.pi * 0.5)), y0 + 0.03 + (y1 - y0 - 0.03) * t) for t in np.linspace(0, 1, 7)]
    k.add('metal', lathe(bodyp, 56, sharp=50).noise(0.0010, 14, seed=2), color=cu, grain=None)
    yt = h * 0.845
    dp = []
    for t in np.linspace(0, 1, 15):  # onion: bulge, then a long S into the neck
        a = t * math.pi
        rr = rk * (1 - 0.80 * (t - math.sin(TAU * t) / TAU * 0.92))
        dp.append((rr + 0.016 * math.sin(a), y1 + 0.03 + (yt - y1 - 0.03) * t ** 0.92))
    k.add('metal', lathe(dp, 56, sharp=50), color=cu.shade(1.03))
    # joint flange with a ring of brass acorn nuts
    k.add('brass', lathe([(rk, y1 - 0.004), (rk + 0.026, y1), (rk + 0.028, y1 + 0.004), (rk + 0.028, y1 + 0.012), (rk + 0.026, y1 + 0.016), (rk + 0.026, y1 + 0.02), (rk + 0.028, y1 + 0.024), (rk + 0.026, y1 + 0.03), (rk, y1 + 0.034)], 56, sharp=40), color='#ffffff')
    acorn = lathe([(0.0085, 0), (0.0085, 0.007), (0.0065, 0.009), (0.0065, 0.0125), (0.004, 0.0165), (0, 0.018)], 8, sharp=50)._like(uv=None)
    k.add('brass', join([acorn.move(math.sin(i * TAU / 28) * (rk + 0.016), y1 + 0.031, math.cos(i * TAU / 28) * (rk + 0.016)) for i in range(28)]), color='#ffffff', uv='box', crevice=0.4)
    for y in (y0 + (y1 - y0) * 0.36, y0 + (y1 - y0) * 0.72):
        rr = rk * (0.95 + 0.05 * math.sin((y - y0 - 0.03) / (y1 - y0 - 0.03) * math.pi * 0.5))
        k.add('brass', lathe([(rr, y - 0.013), (rr + 0.003, y - 0.011), (rr + 0.004, y), (rr + 0.003, y + 0.011), (rr, y + 0.013)], 56, sharp=60), color='#ffffff')
    # neck and vapour pipe, turned into the wall
    nr = dp[-1][0]
    k.add('brass', torus(nr + 0.004, 0.008, 28, 8).move(y=yt), color='#ffffff')
    pz = fillet([(0, yt - 0.004, 0), (0, h - nr * 1.72, 0), (0, h - nr * 1.72, -d / 2)], nr * 1.4, 6)
    k.add('metal', tube(pz, nr, 28, smooth=0, caps=None), color=cu)
    k.add('brass', lathe([(nr, 0), (nr * 1.7, 0), (nr * 1.62, 0.01), (nr * 1.06, 0.02), (nr, 0.02)], 28, sharp=40).rot(x=90).move(0, h - nr * 1.72, -d / 2), color='#ffffff', uv='box')
    # manway: round brass door on the dome front, hinged, with a lit window
    td = 0.33
    i0 = int(td * 14)
    (ra, ya), (rb, yb) = dp[i0], dp[i0 + 1]
    tilt = math.degrees(math.atan2(ra - rb, yb - ya))
    with k.frame(at=(0, (ya + yb) / 2, (ra + rb) / 2 - 0.012), rot=(-tilt, 0, 0)):
        Rm = rk * 0.33
        k.add('metal', cyl(Rm * 1.05, 0.06, seg=32, axis='z', caps='none'), color=cu.shade(0.95))
        k.add('brass', lathe([(Rm * 1.05, 0.02), (Rm * 1.16, 0.022), (Rm * 1.16, 0.034), (Rm * 1.05, 0.036)], 32, sharp=40).rot(x=90), color='#ffffff', uv='box')
        k.add('metal', lathe([(Rm * 1.1, 0.038), (Rm * 1.1, 0.046), (Rm * 0.9, 0.056), (Rm * 0.62, 0.062), (Rm * 0.62, 0.05)], 32, sharp=35).rot(x=90), color=cu, uv='box')
        k.add('brass', lathe([(Rm * 0.62, 0.05), (Rm * 0.62, 0.068), (Rm * 0.56, 0.072), (Rm * 0.5, 0.068), (Rm * 0.5, 0.055)], 28, sharp=40).rot(x=90), color='#ffffff', uv='box')
        # lit from inside: vapour glows above, the brew swirls below, froth along the line, drops on the glass
        Rw, yl = Rm * 0.53, -Rm * 0.06
        Rt, tt_ = k._stack[-1]
        o_ = k.r(0, 50)

        def brew(P, N):
            q = (P - tt_) @ Rt
            nz = np.array([mnoise.noise(Vector((x * 26 + o_, y * 34, 0.0))) for x, y, _ in q])
            rr = np.hypot(q[:, 0] - Rw * 0.2, q[:, 1] - Rw * 0.45) / Rw
            up = (0.28 + 1.25 * np.exp(-(rr / 0.62) ** 2))[:, None] * np.array((0.36, 0.165, 0.040))
            dep = np.clip((yl - q[:, 1]) / Rw, 0, 1)
            dn = (0.10 + 0.55 * np.exp(-dep / 0.30) + 0.16 * nz)[:, None].clip(0.03, 2) * np.array((0.26, 0.076, 0.010))
            return np.where((q[:, 1] > yl)[:, None], up, dn)
        ys = np.concatenate([np.linspace(-1, yl / Rw - 1e-4, 9), np.linspace(yl / Rw + 1e-4, 1, 9)])
        g = np.array([[(x * math.sqrt(max(1e-6, 1 - y * y)) * Rw, y * Rw, 0.053) for x in np.linspace(-1, 1, 11)] for y in ys])
        k.add('glow', sheet(g), color=(1, 1, 1), vcol=brew, cull=False, crevice=0)
        k.add('glow', Geo([(math.sqrt(max(0, Rw * Rw - yl * yl)) * u, yl + dy * Rw, 0.0536) for dy in (-0.045, 0.030) for u in (-1, -0.5, 0, 0.5, 1)], [[i, i + 1, i + 6, i + 5] for i in range(4)]), color=(0.34, 0.17, 0.052), cull=False, crevice=0)
        for i in range(16):  # froth
            r_ = k.r(0.0025, 0.0062)
            x_ = (i - 7.5) * Rw * 0.115 + k.r(-0.003, 0.003)
            k.add('gloss', sphere(r_, 9, 4, 0, 90).rot(x=90).move(x_, yl + k.r(-0.5, 1.2) * r_, 0.0536), color=('#d9a05a', '#c98a45', '#e6bd7e')[i % 3], uv='box', crevice=0)
        for i in range(9):  # condensation on the inside
            a_, q_ = k.r(20, 160) * DEG, Rw * k.r(0.35, 0.86)
            k.add('glow', sphere(k.r(0.0011, 0.0022), 6, 3, 0, 90).rot(x=90).scale(1, 1.25, 1).move(math.cos(a_) * q_, math.sin(a_) * q_, 0.0545), color=(0.75, 0.50, 0.22), cull=False, crevice=0)
        k.add('clear', disc(Rm * 0.52, 24, axis='z').move(z=0.066), color=(0.05, 0.05, 0.04), cull=False, crevice=0)
        for a in (40, 140, 220, 320):
            with k.frame(at=(math.cos(a * DEG) * Rm * 1.1, math.sin(a * DEG) * Rm * 1.1, 0.04), rot=(0, 0, a - 90)):
                k.add('brass', box(0.012, 0.03, 0.012, 0.003, 1), at=(0, 0.004, 0.004), color='#ffffff')
                k.add('brass', box(0.04, 0.007, 0.007, 0.0025, 1), at=(0, 0.002, 0.018), color='#ffffff')
        k.add('brass', cyl(0.009, Rm * 0.7, seg=10, bevel=0.002).move(-Rm * 1.24, 0, 0.034), color='#ffffff')
        for s in (-1, 1):
            k.add('brass', box(Rm * 0.36, 0.02, 0.009, 0.002, 1), at=(-Rm * 1.08, s * Rm * 0.22, 0.044), color='#ffffff')
    # front of the kettle: gauge, thermometer, tap
    zf = lambda y: rk * (0.95 + 0.05 * math.sin(max(0, min(1, (y - y0 - 0.03) / (y1 - y0 - 0.03))) * math.pi * 0.5))
    ym = y0 + (y1 - y0) * 0.54
    with k.frame(at=(0, ym, zf(ym) - 0.004)):
        plate(k, 0.24, 0.074, [('SMALL BATCH', 1.25), 'DECISIONS, SLOWLY DISTILLED'], 0.0115, slot='brass', bg='#ffffff', t=0.012)
    for a, nm, val in ((-34, 'BODY', 0.62), (34, 'FINISH', 0.31)):
        with k.frame(rot=(0, a, 0)):
            with k.frame(at=(0, ym + 0.02, zf(ym) - 0.004)):
                k.add('brass', cyl(0.014, 0.02, seg=12, axis='z').move(z=0.01), color='#ffffff')
                with k.frame(at=(0, 0, 0.018)):
                    gauge(k, 0.05, val, nm, rim='brass', face='#f6efdc', zone=None, depth=0.026)
    with k.frame(at=(0, y0 + 0.062, zf(y0 + 0.06) - 0.006)):
        k.add('brass', lathe([(0.03, 0), (0.03, 0.006), (0.015, 0.01), (0.015, 0.03)], 16, sharp=40).rot(x=90), color='#ffffff', uv='box')
        k.add('brass', tube(catmull([(0, 0, 0.02), (0, 0.001, 0.045), (0, -0.008, 0.062), (0, -0.034, 0.068)], 5), 0.0115, 12, smooth=0), color='#ffffff')
        k.add('brass', cyl(0.0085, 0.03, seg=10).move(0, 0.02, 0.036), color='#ffffff')
        k.add('walnut', lathe([(0, 0), (0.009, 0), (0.012, 0.012), (0.0085, 0.03), (0.0125, 0.05), (0.009, 0.062), (0, 0.064)], 12, sharp=60, grain='axis').move(0, 0.033, 0.036), color='#d9c4b4')
    # side feed with small wheel
    with k.frame(rot=(0, 78, 0)):
        yq = y0 + 0.12
        zz = zf(yq)
        k.add('brass', cyl(0.024, 0.008, seg=16, axis='z').move(0, yq, zz), color='#ffffff')
        k.add('brass', cyl(0.011, 0.022, seg=12, axis='z').move(0, yq, zz + 0.012), color='#ffffff')
        with k.frame(at=(0, yq, zz + 0.022), rot=(90, 0, 0)):
            handwheel(k, 0.03, '#7a1f18', spokes=4, seg=18)


# ═════════════════════════════ pumps ═════════════════════════════

def motor(k: Kit, L, R, col: Color, fins=26, box_side='top', plate_rows=None, feet=True, drop=None) -> None:
    """Finned induction motor lying along X, drive end at −X, shaft on the origin axis. `drop` = height of the feet
    below the shaft."""
    f0, f1 = -L * 0.5 + L * 0.12, L * 0.5 - L * 0.22
    k.add('paint', cyl(R * 0.86, f1 - f0, seg=28, caps='none', axis='x').move((f0 + f1) / 2), color=col.shade(0.8), uv='box')
    gs = []
    for i in range(fins):
        a = 360 * i / fins
        if box_side == 'top' and (a < 38 or a > 322):
            continue
        gs.append(box(f1 - f0 - 0.006, R * 0.17, 0.0036).drop('ny').move((f0 + f1) / 2, R * 0.93, 0).rot(x=a)._like(uv=None))
    k.add('paint', join(gs), color=col, uv='box', crevice=0.7)
    # drive-end bell with register, bearing cap, bolts
    k.add('paint', lathe([(R * 0.88, 0), (R * 1.03, 0.004), (R * 1.05, 0.012), (R * 1.05, L * 0.05), (R * 0.99, L * 0.07), (R * 0.62, L * 0.10), (R * 0.42, L * 0.12), (R * 0.40, L * 0.135), (0, L * 0.135)], 28, sharp=40).rot(z=90).move(f0 + 0.004), color=col, uv='box')
    for i in range(4):
        a = (45 + i * 90) * DEG
        k.add('metal', bolt_geo(R * 0.055, R * 0.05).rot(y=-90).move(f0 - L * 0.062, math.cos(a) * R * 0.92, math.sin(a) * R * 0.92), color='#8b9197', uv='box')
    # fan cowl: pressed sheet with a guard grille
    k.add('paint', lathe([(R * 0.90, 0), (R * 1.04, 0.002), (R * 1.06, L * 0.06), (R * 1.05, L * 0.17), (R * 0.98, L * 0.205), (R * 0.80, L * 0.22), (R * 0.79, L * 0.185)], 28, sharp=40).rot(z=-90).move(f1 - 0.004), color=col.shade(0.92), uv='box')
    xg = f1 - 0.004 + L * 0.21
    k.add('plastic', disc(R * 0.8, 24, axis='x').move(xg - 0.006), color='#070809', cull=False, crevice=0, uv='box')
    k.add('paint', join([torus(R * q, 0.0016, 24, 4)._like(uv=None) for q in (0.2, 0.36, 0.52, 0.68)] + [bar((0, 0.0012, 0), (R * 0.79 * math.cos(b), 0.0012, R * 0.79 * math.sin(b)), 0.004, 0.0018)._like(uv=None) for b in np.arange(6) * TAU / 6]).rot(z=-90).move(xg), color=col.shade(0.92), uv='box', cull=False)
    # terminal box
    if box_side == 'top':
        bx, bw, bh = (f0 + f1) / 2 - 0.01, min(0.13, L * 0.33), R * 0.5
        k.add('paint', box(bw * 0.8, R * 0.3, R * 0.8, 0.004, 1).drop('ny py'), at=(bx, R * 0.92, 0), color=col, uv='box')
        k.add('paint', box(bw, bh, R * 1.05, 0.008, 2), at=(bx, R * 1.07 + bh / 2, 0), color=col, uv='box')
        k.add('paint', box(bw + 0.008, 0.008, R * 1.05 + 0.008, 0.003, 1), at=(bx, R * 1.07 + bh + 0.003, 0), color=col.shade(1.08), uv='box')
        with k.frame(at=(bx, R * 1.07 + bh + 0.007, 0), rot=(-90, 0, 0)):
            bolt_row(k, [(sx * bw * 0.4, sy * R * 0.42) for sx in (-1, 1) for sy in (-1, 1)], 0.0032, washer=False)
        k.gland = (bx, R * 1.07 + bh * 0.45, R * 0.525)
        with k.frame(at=k.gland):
            k.add('plastic', prism([(0.0145 * math.cos(i * 60 * DEG), 0.0145 * math.sin(i * 60 * DEG)) for i in range(6)], 0.012, 0.0015, 1).move(z=0.006), color='#23262a', uv='box')
            k.add('plastic', lathe([(0.0125, 0.012), (0.012, 0.02), (0.008, 0.026)], 12, sharp=50).rot(x=90), color='#23262a', uv='box')
    # lifting eye
    k.add('metal', torus(R * 0.13, R * 0.035, 14, 6).rot(x=90).rot(y=90).move(f0 + 0.02, R * 1.18, 0), color='#8b9197')
    # rating plate
    with k.frame(at=((f0 + f1) / 2, R * 0.18, R * 1.015)):
        k.add('paint', box(0.10, 0.066, 0.02).drop('nz'), at=(0, 0, -0.011), color=col.shade(0.9))
        plate(k, 0.094, 0.06, plate_rows or [('MOTOR', 1.3), '7.5 KW  400 V', 'SOUND: CONCERNING'], 0.0072)
    if feet:
        H = drop or R * 1.2
        for x in (f0 + L * 0.12, f1 - L * 0.12):
            for sz in (-1, 1):
                k.add('paint', prism([(R * 0.40, 0), (R * 1.18, 0), (R * 1.18, 0.012), (R * 0.88, 0.016), (R * 0.80, H * 0.62), (R * 0.40, H * 0.62)], L * 0.085, 0.002, 1).rot(y=-90).scale(1, 1, sz), at=(x, -H, 0), color=col.shade(0.94), uv='box')
                k.add('metal', bolt_geo(0.0085, 0.007).rot(x=-90).move(x, -H + 0.013, sz * R * 1.05), color='#8b9197', uv='box')


def coupling_guard(k: Kit, x0, x1, r, drop, color: Col = SAFETY_Y) -> None:
    """Perforated arch over a coupling, bolted to the frame."""
    p = [(r, -drop), (r, 0)] + [(r * math.cos(a * DEG), r * math.sin(a * DEG)) for a in np.linspace(18, 162, 9)] + [(-r, 0), (-r, -drop)]
    g = [[(x, y, z) for z, y in p] for x in (x0 + 0.012, x1 - 0.012)]
    sh = sheet(np.array(g))
    n_, c_ = sh.face_normals()[0], sh.v[sh.lv].reshape(-1, 4, 3).mean(1)
    sh = sh if (n_[:, 1] * (c_[:, 1] + drop) + n_[:, 2] * c_[:, 2]).sum() > 0 else sh.flip()
    k.add('perf', sh, color=color, cull=False, crevice=0)
    k.add('perf', sh.flip(), color=color.shade(0.55) if isinstance(color, Color) else lin(color).shade(0.55), cull=False, crevice=0)
    for x in (x0 + 0.007, x1 - 0.007):
        k.add('paint', sweep([(-0.007, 0), (0.007, 0), (0.007, 0.002), (-0.007, 0.002)], [(x, y, z) for z, y in p], up=(1, 0, 0)), color=color, uv='box')
    for s in (-1, 1):
        k.add('paint', box(x1 - x0, 0.0025, 0.036, 0.0008, 1), at=((x0 + x1) / 2, -drop + 0.0013, s * (r + 0.017)), color=color)
        for x in (x0 + 0.02, x1 - 0.02):
            k.add('metal', bolt_geo(0.006, 0.005).rot(x=-90).move(x, -drop + 0.0026, s * (r + 0.018)), color='#8b9197', uv='box')


def skid(k: Kit, w, d, h, color: Col, cross=4, y0=0.0) -> None:
    """Welded channel frame standing on y0, webs outside, with foundation bolts."""
    for s in (-1, 1):
        g = hw.channel(h, 0.045, w, 0.005, 0, 0.003)
        k.add('paint', g.rot(x=90 * s).move(0, y0 + h / 2, s * (d / 2)), color=color, uv='box')
        with k.frame(at=(0, y0, s * d / 2)):
            for x in (-w * 0.42, w * 0.42):
                k.add('paint', box(0.07, 0.01, 0.06, 0.0015, 1), at=(x, 0.005, s * 0.0), color=color)
                k.add('metal', rod((x, 0.0, s * 0.017), (x, 0.045, s * 0.017), 0.006, 8), color='#8b9197')
                k.add('metal', bolt_geo(0.011, 0.01).rot(x=-90).move(x, 0.0105, s * 0.017), color='#8b9197', uv='box')
    for i in range(cross):
        x = -w / 2 + 0.03 + (w - 0.06) * i / (cross - 1)
        k.add('paint', box(0.05, h * 0.8, d - 0.012, 0.002, 1), at=(x, y0 + h / 2, 0), color=color)


@kind('pump', budget=22000)
def pump(k: Kit) -> None:
    """Shaft along X, all pipework ends in the plinth or at the back of the box (−Z).
    0 end-suction pump with finned motor, volute casing, coupling guard (104, 103) · colour = pump and motor
    1 pair of stainless multistage pumps with manifolds and drive panel (107, 110, 104) · colour = motors
    2 antique piston pump: flywheel, flat belt, copper air vessel (102, 104, 105) · colour = ironwork
    3 dosing station: two carboys, roller pumps, coiled tubing (107) · colour = first liquid"""
    with k.frame(at=(0, k.y0, 0)):
        [_pump_centrifugal, _pump_twin, _pump_antique, _pump_dosing][k.v % 4](k)


def _pump_centrifugal(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#23608c')
    ph = 0.055
    plinth(k, w - 0.008, d - 0.008, ph)
    fh = 0.085
    fd = d * 0.66
    steel = '#2b3036'
    skid(k, w * 0.90, fd, fh, steel, 4, ph)
    k.add('paint', box(w * 0.56, 0.012, fd - 0.02, 0.002, 1), at=(w * 0.16, ph + fh + 0.004, 0), color=steel)
    y = ph + fh + 0.01
    R = min(0.135, h * 0.155, d * 0.23)
    hs = y + R * 1.22
    Lm = min(w * 0.37, 0.55)
    xm = w * 0.45 - Lm * 0.5
    with k.frame(at=(xm, hs, 0)):
        motor(k, Lm, R, col, drop=R * 1.22, plate_rows=[('PUMP 1 OF 1', 1.25), '7.5 KW  400 V', 'SOUND: CONCERNING'])
        g = k.gland
        k.add('rubber', tube([(g[0], g[1], g[2] + 0.02), (g[0], g[1] - 0.01, g[2] + 0.07), (g[0] + 0.085, -R * 0.5, R * 1.3 + 0.02), (g[0] + 0.115, -hs + ph + 0.05, d * 0.385), (g[0] + 0.10, -hs + ph + 0.0085, d * 0.42), (g[0] + 0.03, -hs + ph + 0.0085, d * 0.445), (g[0] - 0.02, -hs + ph - 0.02, d * 0.45)], 0.0085, 8, smooth=6), color=C.rubber, uv='box')
    x_m0 = xm - Lm * 0.5            # drive end
    # shaft, coupling, guard
    xb = -w * 0.105
    k.add('metal', cyl(R * 0.17, x_m0 - xb + 0.06, seg=14, axis='x').move((x_m0 + xb) / 2, hs, 0), color='#c4c9cd')
    for x in (-0.018, 0.018):
        k.add('metal', cyl(R * 0.42, 0.028, seg=18, bevel=0.003, axis='x').move((x_m0 + xb) / 2 + x, hs, 0), color='#8b9197')
    with k.frame(at=(0, hs, 0)):
        coupling_guard(k, xb + 0.012, x_m0 - 0.002, R * 0.66, hs - y)
    # bearing bracket with oil bottle and sight glass
    lb = w * 0.12
    k.add('paint', lathe([(R * 0.42, 0), (R * 0.56, 0.004), (R * 0.56, lb * 0.25), (R * 0.5, lb * 0.32), (R * 0.5, lb * 0.72), (R * 0.72, lb * 1.0), (R * 0.98, lb * 1.12), (R * 0.98, lb * 1.2)], 26, sharp=45).rot(z=90).move(xb + 0.012, hs, 0), color=col, uv='box')
    k.add('paint', prism([(-0.05, 0), (0.05, 0), (0.05, 0.012), (0.026, 0.02), (0.02, hs - y - R * 0.42), (-0.02, hs - y - R * 0.42), (-0.026, 0.02), (-0.05, 0.012)], 0.05, 0.003, 1), at=(xb - lb * 0.42, y, 0), color=col, uv='box')
    with k.frame(at=(xb - lb * 0.46, hs, R * 0.5)):
        k.add('brass', cyl(0.014, 0.006, seg=14, axis='z').move(0, -0.01, 0.002), color='#ffffff')
        k.add('gloss', disc(0.010, 12, axis='z').move(0, -0.01, 0.0056), color='#8a5a16', cull=False, crevice=0)
        k.add('brass', tube(catmull([(-0.028, 0.012, -0.006), (-0.028, 0.012, 0.022), (-0.028, 0.03, 0.03)], 4), 0.005, 8, smooth=0), color='#ffffff')
        k.add('clear', lathe([(0.012, 0.03), (0.017, 0.036), (0.017, 0.07), (0.010, 0.08), (0, 0.081)], 14, sharp=60).move(-0.028, 0, 0.03), color=(0.2, 0.12, 0.03), cull=False, crevice=0)
        k.add('gloss', cyl(0.0155, 0.026, seg=12, caps='top').move(-0.028, 0.05, 0.03), color='#9a6417', cull=False, crevice=0)
    # volute: a snail that swells into the discharge nozzle
    xv = xb - lb * 1.2 - 0.035
    r0, r1 = R * 0.30, R * 0.50
    Rv = R * 1.12
    ang = np.linspace(0, 1, 24)
    ring = [(xv, hs + Rv * (0.84 + 0.14 * t) * math.sin(a), Rv * (0.84 + 0.14 * t) * math.cos(a)) for t, a in zip(ang, np.linspace(128, 128 - 308, 24) * DEG)]
    ye = min(h - 0.20, hs + Rv + 0.13)
    yn = max(0.25 * R, ye - hs - Rv * 0.95)
    neck = catmull([ring[-2], ring[-1], (xv, hs + Rv * 0.42, -Rv * 0.93), (xv, hs + Rv * 0.92, -Rv * 0.46), (xv, hs + Rv * 1.02 + yn * 0.35, -Rv * 0.06), (xv, ye, 0.0)], 4)
    ring = ring[:-2] + [tuple(p) for p in neck]
    k.add('paint', solid(sweep([(math.cos(t) * r1, math.sin(t) * r1) for t in np.arange(18) * TAU / 18], ring, scale=lambda t: (r0 + (r1 - r0) * min(1.0, t * 1.45)) / r1 * (1 if t < 0.8 else 1 - 0.2 * ((t - 0.8) / 0.2)), sharp=60)), color=col, uv='box')
    k.add('paint', lathe([(0, -0.05), (Rv * 0.86, -0.05), (Rv * 0.9, -0.044), (Rv * 0.9, 0.044), (Rv * 0.86, 0.05), (0, 0.05)], 32, sharp=40).rot(z=90).move(xv, hs, 0), color=col, uv='box')
    # nozzle flange, elbow into the wall
    zt = 0.0
    rp = r1 * 0.80
    flange(k, (xv, ye + 0.012, zt), (0, 1, 0), rp, col, bolts=8, t=0.014)
    yw = h - rp * 1.7 - 0.002
    green = '#35684b'
    pipe(k, [(xv, ye + 0.03, zt), (xv, yw, zt), (xv, yw, -d / 2)], rp, green, bend=rp * 1.9, seg=18)
    k.add('metal', lathe([(rp, 0), (rp * 1.7, 0), (rp * 1.7, 0.006), (rp * 1.1, 0.012), (rp, 0.012)], 20, sharp=40).rot(x=90).move(xv, yw, -d / 2), color='#9ba1a7', uv='box')
    # suction cover, ring of bolts, elbow down through the plinth
    cx = xv - 0.05
    k.add('paint', lathe([(Rv * 0.86, 0), (Rv * 0.86, 0.012), (Rv * 0.6, 0.02), (rp * 1.35, 0.045), (rp * 1.18, 0.07)], 30, sharp=40).rot(z=90).move(cx, hs, 0), color=col.shade(0.95), uv='box')
    for i in range(10):
        a = (i + 0.5) * TAU / 10
        k.add('metal', bolt_geo(0.0072, 0.006).rot(y=-90).move(cx - 0.012, hs + math.sin(a) * Rv * 0.76, math.cos(a) * Rv * 0.76), color='#8b9197', uv='box')
    rs = rp * 1.12
    xs = -w / 2 + rs * 1.75 + 0.004
    flange(k, (cx - 0.082, hs, 0), (-1, 0, 0), rs, col, bolts=8, t=0.012)
    pipe(k, [(cx - 0.096, hs, 0), (xs, hs, 0), (xs, ph + 0.01, 0)], rs, green, bend=max(rs * 1.05, cx - 0.10 - xs), seg=18, per=7)
    flange(k, (xs, ph + 0.022, 0), (0, -1, 0), rs, '#4a5157', pair=False, t=0.014, bolts=6)
    # small things: gauge on the nozzle, drain cock, vent, arrow, drip
    zg = rp * 1.75 + 0.018                                       # far enough out to pass the flange
    with k.frame(at=(xv, ye - 0.048, 0)):
        k.add('brass', cyl(0.0095, 0.012, seg=6, axis='z').move(z=rp * 1.02), color='#ffffff')
        k.add('brass', cyl(0.0055, zg - rp * 0.95, seg=10, axis='z').move(z=(zg + rp * 0.95) / 2), color='#ffffff')
        k.add('brass', cyl(0.0085, 0.020, seg=10, axis='z').move(z=rp * 1.02 + (zg - rp) * 0.55), color='#ffffff')
        k.add('paint', box(0.030, 0.0035, 0.008, 0.001, 1), at=(0, 0.014, rp * 1.02 + (zg - rp) * 0.55), color=SAFETY_R)
        k.add('brass', cyl(0.003, 0.012, seg=7).move(0, 0.010, rp * 1.02 + (zg - rp) * 0.55), color='#ffffff')
        k.add('brass', sphere(0.0085, 12, 8).move(0, 0, zg), color='#ffffff')
        k.add('brass', cyl(0.0055, 0.034, seg=10).move(0, 0.017, zg), color='#ffffff')
        k.add('brass', cyl(0.0088, 0.009, seg=6).move(0, 0.031, zg), color='#ffffff')
        with k.frame(at=(0, 0.034 + 0.040, zg - 0.011)):
            gauge(k, 0.040, 0.66, 'BAR', rim='metal', rim_color='#b9bec3', depth=0.022)
    k.add('brass', cyl(0.007, 0.03, seg=8, axis='z').move(xv, hs - Rv * 0.93, r1 * 0.8), color=BRASS_OLD)
    warn(k, 0.05, 'bang', at=((xb + x_m0) / 2, hs + 0.012, R * 0.66 + 0.0016))
    k.add('paint', disc(1, 14).scale(0.055, 1, 0.038).move(xv + 0.02, ph + 0.0012, r1 + 0.12), color='#4a4034', uv='box', cull=False, crevice=0)
    k.add('gloss', disc(1, 12).scale(0.032, 1, 0.022).move(xv + 0.024, ph + 0.0018, r1 + 0.12), color='#1d1914', uv='box', cull=False, crevice=0)


def _pump_twin(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#2c7f78')
    inox = '#c9ced1'
    # skid: stainless plate on feet
    ph = 0.075
    k.add('metal', box(w - 0.01, 0.012, d - 0.01, 0.002, 1), at=(0, ph - 0.006, 0), color=inox, grain='x')
    for s in (-1, 1):
        k.add('metal', box(w - 0.01, 0.04, 0.006, 0.001, 1), at=(0, ph - 0.03, s * (d / 2 - 0.008)), color=inox, grain='x')
    for sx in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.06))):
                hw.glide(k, 0.026, 0.014, stem=0.05)
    px = (-w * 0.30, -w * 0.02)
    zc = -d * 0.04
    rh = 0.031
    ysu = ph + 0.075
    for j, x in enumerate(px):
        with k.frame(at=(x, ph, zc)):
            k.add('metal', prism(rrect(0.19, 0.19, 0.02, 4), 0.018, 0.003, 1).rot(x=90), at=(0, 0.009, 0), color='#6e747a', uv='box')
            with k.frame(at=(0, 0.018, 0), rot=(-90, 0, 0)):
                bolt_row(k, [(sx * 0.078, sy * 0.078) for sx in (-1, 1) for sy in (-1, 1)], 0.0075)
            k.add('metal', lathe([(0.07, 0.018), (0.072, 0.03), (0.075, 0.045), (0.075, 0.10), (0.068, 0.112)], 28, sharp=40), color='#6e747a')
            yb, yt = 0.112, h * 0.50
            m = 5
            pr = []
            for i in range(m):  # rolled stages of the stainless barrel
                a, b = yb + (yt - yb) * i / m, yb + (yt - yb) * (i + 1) / m
                pr += [(0.0595, a + 0.003), (0.062, a + 0.008), (0.062, b - 0.008), (0.0595, b - 0.003)]
            k.add('metal', lathe(pr, 30, sharp=50), color='#dfe3e6')
            for i in range(4):
                a = (45 + 90 * i) * DEG
                k.add('metal', rod((0.079 * math.cos(a), 0.10, 0.079 * math.sin(a)), (0.079 * math.cos(a), yt + 0.03, 0.079 * math.sin(a)), 0.0055, 8), color='#b0b5b9')
                k.add('metal', bolt_geo(0.0095, 0.009).rot(x=-90).move(0.079 * math.cos(a), yt + 0.022, 0.079 * math.sin(a)), color='#8b9197', uv='box')
            k.add('metal', lathe([(0.062, yt - 0.004), (0.092, yt), (0.092, yt + 0.02), (0.066, yt + 0.024), (0.022, yt + 0.024)], 28, sharp=40), color='#6e747a')
            # lantern with the coupling showing through
            yl = yt + 0.095
            k.add('metal', cyl(0.024, 0.075, seg=16).move(y=yt + 0.058), color='#a9aeb2')
            for a in (0, 90, 180, 270):
                k.add('paint', bar((0.062 * math.cos(a * DEG + 0.8), yt + 0.022, 0.062 * math.sin(a * DEG + 0.8)), (0.062 * math.cos(a * DEG + 0.8), yl, 0.062 * math.sin(a * DEG + 0.8)), 0.034, 0.012, 0.003, up=(math.cos(a * DEG + 0.8), 0, math.sin(a * DEG + 0.8))), color=col.shade(0.9))
            k.add('paint', lathe([(0.02, yl), (0.09, yl), (0.092, yl + 0.004), (0.092, yl + 0.014), (0.03, yl + 0.018)], 28, sharp=40), color=col)
            # motor stands on its head: turn X into −Y
            Lm = h - yl - ph - 0.022
            with k.frame(at=(0, yl + 0.01 + Lm / 2, 0), m3=np.array([[0.0, 0, 1], [1, 0, 0], [0, 1, 0]]) @ np.eye(3)):
                motor(k, Lm, 0.078, col, fins=22, box_side='none', feet=False, plate_rows=[(('A', 'B')[j], 1.8), ('RUNS', 'RUNS IF A STOPS')[j]])
        # branch pipes: suction header low in front, delivery header behind
        for z0, z1, yy, c in ((zc + 0.07, d / 2 - 0.075, ysu, inox), (zc - 0.07, -d / 2 + 0.05, ysu, inox)):
            k.add('metal', rod((x, yy, z0 - 0.03 * (1 if z1 > z0 else -1)), (x, yy, z1), 0.0215, 16), color=c)
        ball_valve(k, (x, ysu, d / 2 - 0.15), (0, 0, -1), (0, 1, 0), 0.0185, '#2456a8', slot='metal', color='#b4b9bd')
        flange(k, (x, ysu, zc + 0.098), (0, 0, 1), 0.0215, '#a9aeb2', slot='metal', R=0.044, t=0.009, bolts=4, seg=18)
        flange(k, (x, ysu, zc - 0.098), (0, 0, -1), 0.0215, '#a9aeb2', slot='metal', R=0.044, t=0.009, bolts=4, seg=18)
    # headers
    x0, x1 = -w / 2 + 0.02, px[1] + 0.12
    for z, c in ((d / 2 - 0.075, 0), (-d / 2 + 0.05, 1)):
        k.add('metal', rod((x0 + 0.01, ysu, z), (x1, ysu, z), rh, 20), color=inox)
        for x in (x0 + 0.008,):
            k.add('metal', cyl(rh * 1.75, 0.012, seg=20, bevel=0.002, axis='x').move(x, ysu, z), color='#a9aeb2')
            for i in range(6):
                a = i * TAU / 6
                k.add('metal', bolt_geo(0.0062, 0.005).rot(y=-90).move(x - 0.006, ysu + math.sin(a) * rh * 1.4, z + math.cos(a) * rh * 1.4), color='#8b9197', uv='box')
        k.add('metal', sphere(rh, 18, 6, 0, 90).rot(z=-90).move(x1, ysu, z), color=inox)
        for x in (-w * 0.38, x1 - 0.06):
            k.add('metal', box(0.03, ysu - ph - rh * 0.7, 0.05, 0.002, 1), at=(x, (ysu + ph - rh * 0.7) / 2, z), color='#8b9197')
    flow_label(k, ((px[0] + px[1]) / 2, ysu, d / 2 - 0.075), rh, 'IN', '#2d5f93', 0.026, vertical=False)
    flow_label(k, ((px[0] + px[1]) / 2, ysu, -d / 2 + 0.05), rh, 'OUT', '#2f7a4a', 0.026, vertical=False)
    # control cabinet on a post, right end
    xc = w / 2 - 0.17
    cw, ch, cd = 0.30, min(0.46, h * 0.5), 0.16
    yc = h - ch / 2 - 0.012
    for s in (-1, 1):
        k.add('metal', box(0.03, yc - ch / 2 - ph + 0.02, 0.03, 0.002, 1), at=(xc + s * 0.10, (yc - ch / 2 + ph) / 2, zc - 0.02), color=inox, grain='y')
        k.add('metal', box(0.08, 0.008, 0.08, 0.001, 1), at=(xc + s * 0.10, ph + 0.004, zc - 0.02), color=inox)
    with k.frame(at=(xc, yc, zc)):
        k.add('paint', box(cw, ch, cd, 0.004, 2), color='#d5d8d6')
        k.add('paint', box(cw - 0.012, ch - 0.012, 0.014, 0.003, 2).drop('nz'), at=(0, 0, cd / 2 + 0.008), color='#dfe2e0')
        F = cd / 2 + 0.0152
        for j, x in enumerate((-cw * 0.24, cw * 0.24)):  # two drives with displays
            with k.frame(at=(x, ch * 0.2, F)):
                k.add('plastic', box(cw * 0.38, ch * 0.42, 0.014, 0.004, 2).drop('nz'), at=(0, 0, 0.007), color='#33383d')
                k.add('gloss', prism(rrect(cw * 0.32, ch * 0.13, 0.003, 2), 0.001).drop('nz').move(z=0.0005), at=(0, ch * 0.11, 0.014), color='#06090a', uv='box')
                seven(k, ('49.8', '0.0')[j], ch * 0.075, (0.5, 3.4, 1.4) if j == 0 else (3.8, 1.5, 0.2), at=(0, ch * 0.11, 0.0152))
                k.add('plastic', cyl(0.015, 0.008, seg=18, bevel=0.0015, axis='z', caps='top').move(0, -ch * 0.03, 0.018), color='#1a1d20')
                for i in range(3):
                    k.add('plastic', box(0.015, 0.009, 0.003, 0.001, 1).drop('nz'), at=((i - 1) * 0.021, -ch * 0.135, 0.0155), color=('#2c9a55', '#5a6168', '#c23023')[i])
        text(k, 'A', 0.026, at=(-cw * 0.24, -ch * 0.09, F), color=INK)
        text(k, 'B', 0.026, at=(cw * 0.24, -ch * 0.09, F), color=INK)
        with k.frame(at=(0, -ch * 0.30, F)):
            k.add('plastic', cyl(0.030, 0.004, seg=22, axis='z', caps='top').move(z=0.002), color=SAFETY_Y)
            k.add('plastic', cyl(0.012, 0.02, seg=14, axis='z').move(z=0.012), color='#17191b')
            k.add('plastic', lathe([(0.014, 0.02), (0.0205, 0.024), (0.021, 0.03), (0.018, 0.036), (0, 0.038)], 20, sharp=50).rot(x=90), color='#c8261a', uv='box')
        plate(k, 0.085, 0.034, ['A/B TESTING', 'SINCE 2009'], 0.0068, at=(cw * 0.29, -ch * 0.36, F))
        with k.frame(at=(-cw * 0.31, -ch * 0.30, F)):
            lamp(k, 0.008, GREEN)
        for i, x in enumerate((-0.09, -0.05, 0.04)):
            k.add('plastic', cyl(0.011, 0.016, seg=8).move(x, -ch / 2 - 0.007, 0.0), color='#23262a')
            dst = [(-0.30 - x * 0.5 + 0.02 * i, ph - yc + 0.012, 0.02 + i * 0.03), (px[1] - xc + 0.12, ph - yc + 0.01, 0.03 + i * 0.03)] if i < 2 else [(0.10, ph - yc + 0.02, 0.05), (0.13, ph - yc + 0.008, 0.10)]
            k.add('rubber', tube([(x, -ch / 2 - 0.014, 0), (x - 0.004, -ch / 2 - 0.10, 0.004), *dst], 0.0065, 7, smooth=5), color=C.rubber, uv='box')
    # expansion vessel
    k.add('paint', lathe([(0.076 * math.cos(a * DEG) ** 0.8, 0.1075 + 0.0535 * math.copysign(1, a) + 0.054 * math.sin(a * DEG)) if abs(a) < 90 else (0, 0.0 if a < 0 else 0.215) for a in (-90, -76, -62, -48, -34, -20, -8, 8, 20, 34, 48, 62, 76, 90)], 28, sharp=60).move(x1 - 0.045, ysu + rh + 0.055, -d / 2 + 0.085), color='#a3281e')
    k.add('metal', rod((x1 - 0.045, ysu + rh * 0.6, -d / 2 + 0.06), (x1 - 0.045, ysu + rh + 0.06, -d / 2 + 0.08), 0.012, 10), color='#a9aeb2')
    k.add('paint', torus(0.0765, 0.004, 24, 6).move(x1 - 0.045, ysu + rh + 0.055 + 0.11, -d / 2 + 0.085), color='#8d2219')
    with k.frame(at=(x0 + 0.075, ysu + rh * 0.9, d / 2 - 0.075)):
        k.add('metal', cyl(0.007, 0.04, seg=8).move(y=0.015), color='#b4b9bd')
        with k.frame(at=(0, 0.072, -0.01)):
            gauge(k, 0.04, 0.44, 'BAR', rim='chrome', rim_color=C.steel, depth=0.022)


def _pump_antique(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#2f4a3c')
    ph = 0.05
    oak = '#a68c74'
    # oak bed on two cast sills
    for z in (-d * 0.33, d * 0.33):
        k.add('oak', box(w - 0.006, ph * 1.5, 0.13, 0.005, 2), at=(0, ph * 0.75, z), color=oak, grain='x')
    for x in (-w * 0.44, w * 0.44, 0.02):
        k.add('oak', box(0.10, 0.045, d - 0.008, 0.004, 2), at=(x, ph * 1.5 + 0.02, 0), color='#94795f', grain='z')
        for z in (-d * 0.33, d * 0.33):
            k.add('metal', bolt_geo(0.013, 0.01).rot(x=-90).move(x, ph * 1.5 + 0.0425, z), color='#5a6066', uv='box')
    y0 = ph * 1.5 + 0.042
    # flywheel, axle along Z
    Rf = min((h - y0) * 0.485, w * 0.31)
    xf, yf = w / 2 - Rf - 0.006, h - Rf - 0.006
    zf = -d * 0.182
    red = '#8e2a1f'
    with k.frame(at=(xf, yf, zf), rot=(90, 0, 0)):
        t = 0.034
        k.add('paint', lathe([(Rf * 0.86, -t), (Rf - 0.006, -t), (Rf, -t + 0.005), (Rf + 0.0015, 0), (Rf, t - 0.005), (Rf - 0.006, t), (Rf * 0.86, t), (Rf * 0.85, t * 0.6), (Rf * 0.85, -t * 0.6), (Rf * 0.86, -t)], 48, sharp=40), color=red, uv='box')
        for i in range(6):
            a = i * 60 + 13
            k.add('paint', solid(loft([[(r, x, z) for x, z in ellipse(ww, tt, 10)] for r, ww, tt in ((Rf * 0.12, 0.062, 0.036), (Rf * 0.3, 0.046, 0.030), (Rf * 0.6, 0.038, 0.026), (Rf * 0.82, 0.046, 0.032), (Rf * 0.87, 0.075, 0.04))], sharp=70)).rot(x=90).rot(y=a), color=red, uv='box')
        k.add('paint', lathe([(0, -0.052), (0.044, -0.052), (0.05, -0.046), (0.054, 0), (0.05, 0.046), (0.044, 0.052), (0, 0.052)], 20, sharp=40), color=red, uv='box')
        for s in (-1, 1):  # gilded pin-stripe
            k.add('paint', arc_band(Rf * 0.90, Rf * 0.915, 0, 360, 48).rot(x=-90 * s).move(y=s * (t + 0.0006)), color='#c9a45e', uv='box', cull=False, crevice=0)
    zfr = d * 0.17
    k.add('metal', rod((xf, yf, -d / 2 + 0.03), (xf, yf, zfr + 0.05), 0.02, 16), color='#c4c9cd')
    # A-frame pedestals with split bearings and oil cups
    for z in (zfr - 0.055, -d / 2 + 0.055):
        o = round_poly([(-0.16, 0), (0.16, 0), (0.16, 0.022), (0.05, yf - y0 - 0.02), (-0.05, yf - y0 - 0.02), (-0.16, 0.022)], [0.004, 0.004, 0.01, 0.02, 0.02, 0.01], 3)
        hole = round_poly([(-0.095, 0.05), (0.095, 0.05), (0.035, yf - y0 - 0.09), (-0.035, yf - y0 - 0.09)], 0.02, 3)
        k.add('paint', prism(o, 0.034, 0.004, 1, holes=[hole]), at=(xf, y0, z), color=col, uv='box')
        k.add('paint', cyl(0.042, 0.062, seg=22, bevel=0.004, axis='z').move(xf, yf, z), color=col, uv='box')
        k.add('brass', cyl(0.029, 0.068, seg=18, axis='z').move(xf, yf, z), color='#ffffff')
        for s in (-1, 1):
            k.add('metal', bolt_geo(0.009, 0.008).rot(x=-90).move(xf + s * 0.036, yf + 0.026, z), color='#7b8187', uv='box')
            k.add('metal', bolt_geo(0.011, 0.009).rot(x=-90).move(xf + s * 0.13, y0 + 0.022, z), color='#7b8187', uv='box')
        with k.frame(at=(xf, yf + 0.04, z)):
            k.add('brass', cyl(0.005, 0.018, seg=8).move(y=0.006), color='#ffffff')
            k.add('clear', cyl(0.012, 0.024, seg=12, caps='none').move(y=0.028), color=(0.12, 0.08, 0.02), cull=False, crevice=0)
            k.add('gloss', cyl(0.0105, 0.014, seg=10, caps='top').move(y=0.022), color='#9a6417', cull=False, crevice=0)
            k.add('brass', lathe([(0.0135, 0.04), (0.0135, 0.045), (0.006, 0.052), (0, 0.054)], 12, sharp=50), color='#ffffff')
    # crank, connecting rod, crosshead guide, horizontal cylinder on the left
    ca = 152 * DEG
    rc = 0.085
    zc = zfr + 0.066
    pin = np.array([xf + rc * math.cos(ca), yf + rc * math.sin(ca), zc])
    k.add('metal', solid(loft([[(xf + (pin[0] - xf) * t + x * -math.sin(ca), yf + (pin[1] - yf) * t + x * math.cos(ca), zc - 0.012 + z) for x, z in rrect(ww, 0.024, 0.004, 2)] for t, ww in ((-0.55, 0.05), (-0.2, 0.082), (0.35, 0.072), (1.0, 0.056), (1.28, 0.03))], sharp=40)), color='#b4b9bd', uv='box')
    k.add('metal', cyl(0.024, 0.05, seg=16, bevel=0.003, axis='z').move(xf, yf, zc), color='#c4c9cd')
    k.add('metal', cyl(0.014, 0.06, seg=14, bevel=0.002, axis='z').move(pin[0], pin[1], zc + 0.022), color='#c4c9cd')
    xcyl = -w * 0.31
    xhd = pin[0] - math.sqrt(max(0.01, 0.30 ** 2 - (pin[1] - yf) ** 2))
    k.add('metal', bar((pin[0], pin[1], zc + 0.026), (xhd, yf, zc + 0.026), 0.032, 0.014, 0.003), color='#c4c9cd')
    for p in (pin, (xhd, yf, zc)):
        k.add('brass', cyl(0.026, 0.024, seg=18, bevel=0.002, axis='z').move(p[0], p[1], zc + 0.026), color='#ffffff')
    k.add('metal', box(0.05, 0.052, 0.045, 0.004, 1), at=(xhd - 0.008, yf, zc - 0.004), color='#9ba1a7')
    Lc = w * 0.225
    xe = xcyl + Lc / 2
    for s in (-1, 1):  # slide bars
        k.add('metal', box(xhd + 0.05 - xe, 0.014, 0.04, 0.002, 1), at=((xhd + 0.05 + xe) / 2, yf + s * 0.035, zc - 0.004), color='#aeb4ba', grain='x')
    k.add('metal', rod((xe - 0.01, yf, zc - 0.004), (xhd, yf, zc - 0.004), 0.011, 12), color='#d3d8dc')
    Rc = 0.072
    with k.frame(at=(xcyl, yf, zc - 0.004), rot=(0, 0, -90)):
        k.add('paint', lathe([(0, -Lc / 2 - 0.012), (Rc * 1.0, -Lc / 2 - 0.012), (Rc * 1.24, -Lc / 2 - 0.008), (Rc * 1.24, -Lc / 2 + 0.012), (Rc, -Lc / 2 + 0.02), (Rc, Lc / 2 - 0.02), (Rc * 1.24, Lc / 2 - 0.012), (Rc * 1.24, Lc / 2 + 0.008), (Rc * 0.5, Lc / 2 + 0.014), (Rc * 0.4, Lc / 2 + 0.035), (0, Lc / 2 + 0.035)], 30, sharp=40), color=col, uv='box')
        for y in (-Lc * 0.2, Lc * 0.2):
            k.add('brass', cyl(Rc + 0.0025, 0.016, seg=30, caps='none').move(y=y), color='#ffffff')
        k.add('brass', cyl(Rc * 0.34, 0.012, seg=14).move(y=Lc / 2 + 0.036), color='#ffffff')
        bolt_row_ring(k, Rc * 1.1, Lc / 2 + 0.0085, 8, 0.0068)
        bolt_row_ring(k, Rc * 1.1, -Lc / 2 - 0.0125, 8, 0.0068, up=-1)
    # cylinder pedestal
    k.add('paint', solid(loft([[(xcyl + x, yy, zc - 0.004 + z) for x, z in rrect(a, b, 0.012, 3)] for yy, a, b in ((y0, 0.24, 0.17), (y0 + 0.02, 0.24, 0.17), (y0 + 0.035, 0.16, 0.10), (yf - Rc * 0.9, 0.12, 0.10), (yf - Rc * 0.55, 0.18, 0.12))], sharp=45)), color=col, uv='box')
    for sx in (-1, 1):
        k.add('metal', bolt_geo(0.011, 0.009).rot(x=-90).move(xcyl + sx * 0.10, y0 + 0.02, zc + 0.055), color='#7b8187', uv='box')
    # valve chest and copper air vessel
    k.add('paint', box(0.13, 0.05, 0.10, 0.006, 2), at=(xcyl, yf + Rc + 0.016, zc - 0.004), color=col, uv='box')
    ya = yf + Rc + 0.04
    va = min(h - ya - 0.004, 0.25)
    k.add('brass', lathe([(0.045, 0), (0.045, 0.008), (0.026, 0.014), (0.026, 0.03)], 20, sharp=40).move(xcyl, ya, zc - 0.004), color='#ffffff')
    k.add('metal', lathe([(0.026, 0.028), (0.045, va * 0.24), (0.068, va * 0.42), (0.072, va * 0.62), (0.06, va * 0.8), (0.034, va * 0.92), (0.0, va * 0.955)], 28, sharp=70).move(xcyl, ya, zc - 0.004), color=COPPER)
    k.add('brass', torus(0.0725, 0.0035, 28, 6).move(xcyl, ya + va * 0.58, zc - 0.004), color='#ffffff')
    k.add('brass', lathe([(0.01, va * 0.94), (0.008, va * 0.965), (0.0045, va * 0.98), (0, va)], 10, sharp=60).move(xcyl, ya, zc - 0.004), color='#ffffff')
    # delivery and suction pipes to the back
    pipe(k, [(xcyl - 0.02, yf + Rc + 0.016, zc - 0.05), (xcyl - 0.02, yf + Rc + 0.016, -d / 2 + 0.002)], 0.021, COPPER, 'metal', seg=14)
    k.add('brass', cyl(0.036, 0.008, seg=18, axis='z').move(xcyl - 0.02, yf + Rc + 0.016, -d / 2 + 0.006), color='#ffffff')
    xs_ = xcyl + Lc * 0.30
    pipe(k, [(xs_, yf - Rc * 0.8, zc - 0.045), (xs_, yf - Rc - 0.06, zc - 0.045), (xs_ + 0.06, yf - Rc - 0.06, zc - 0.045), (xs_ + 0.06, 0.002, zc - 0.045)], 0.022, COPPER, 'metal', bend=0.045, seg=14)
    k.add('brass', cyl(0.042, 0.008, seg=18, bevel=0.0015).move(xs_ + 0.06, 0.005, zc - 0.045), color='#ffffff')
    k.add('brass', prism([(0.032 * math.cos(i * 60 * DEG), 0.032 * math.sin(i * 60 * DEG)) for i in range(6)], 0.024, 0.002, 1).rot(x=90).move(xs_ + 0.06, yf * 0.52, zc - 0.045), color='#ffffff', uv='box')
    with k.frame(at=(xcyl + 0.0, yf + 0.002, zc + Rc - 0.003)):
        plate(k, 0.12, 0.034, ['ANNUAL TARGETS'], 0.0095, slot='brass', bg='#ffffff')
    # belt drive: little open motor at the back left, leather belt round the flywheel
    Rm = 0.034
    xm, ym = -w / 2 + 0.13, y0 + 0.115
    zb = zf
    loop = _belt_loop((xm, ym, Rm), (xf, yf, Rf + 0.0015), 0.0022)
    k.add('leather', sweep([(-0.021, -0.0018), (0.021, -0.0018), (0.021, 0.0018), (-0.021, 0.0018)], [(x, y, zb) for x, y in loop], closed=True, up=(1, 0, 0)), color='#7a4a2c', cull=False)
    k.add('metal', cyl(Rm, 0.055, seg=20, bevel=0.003, axis='z').move(xm, ym, zb), color='#8b9197')
    with k.frame(at=(xm, ym, zb - 0.115), rot=(90, 0, 0)):
        k.add('paint', lathe([(0, -0.075), (0.03, -0.075), (0.066, -0.05), (0.078, -0.04), (0.078, 0.04), (0.066, 0.05), (0.03, 0.075), (0, 0.075)], 24, sharp=40), color=col.shade(0.8), uv='box')
        for i in range(8):
            with k.frame(rot=(0, 45 * i, 0)):
                k.add('plastic', prism(rrect(0.022, 0.04, 0.01, 3), 0.0004).drop('nz px nx py ny').move(z=0.0786), color='#070707', cull=False, crevice=0, uv='box')
    k.add('metal', rod((xm, ym, zb - 0.05), (xm, ym, zb + 0.032), 0.009, 10), color='#c4c9cd')
    k.add('paint', box(0.17, ym - y0 - 0.055, 0.13, 0.006, 1), at=(xm, (ym + y0 - 0.055) / 2, zb - 0.115), color=col.shade(0.8), uv='box')
    k.add('paint', box(0.17, 0.02, 0.24, 0.004, 1), at=(xm, y0 + 0.01, zb - 0.07), color=col.shade(0.8), uv='box')
    k.add('fabric', tube([(xm - 0.06, ym - 0.02, zb - 0.10), (xm - 0.095, ym - 0.03, zb - 0.09), (xm - 0.10, y0 + 0.02, zb - 0.04), (xm - 0.06, y0 + 0.006, zb + 0.10)], 0.0055, 7, smooth=5), color='#4a3a28', uv='box')


def _belt_loop(a, b, t):
    """Outline (closed, x-y) of a belt round two pulleys (x, y, r)."""
    (x0, y0, r0), (x1, y1, r1) = a, b
    r0, r1 = r0 + t, r1 + t
    dx, dy = x1 - x0, y1 - y0
    D = math.hypot(dx, dy)
    base = math.atan2(dy, dx)
    g = math.acos((r0 - r1) / D)
    out = []
    n0, n1 = 8, 40
    # around the small pulley (far side), then the large one
    for i in range(n0 + 1):
        q = base + g + (TAU - 2 * g) * i / n0
        out.append((x0 + r0 * math.cos(q), y0 + r0 * math.sin(q)))
    for i in range(n1 + 1):
        q = base - g + 2 * g * i / n1
        out.append((x1 + r1 * math.cos(q), y1 + r1 * math.sin(q)))
    return out


def _pump_dosing(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    liq = k.accent('#2f8fc4')
    inox = '#c9ced1'
    r = 0.0155
    # tubular stainless trolley, brakes on the front casters
    H = 0.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.065), 0, sz * (d / 2 - 0.055))):
                H = hw.caster(k, 0.036, yaw=k.r(-60, 60), hood='#5a6168', brake=sz > 0, stem=0.018)
    y1 = H + r
    xs, zs = w / 2 - 0.052, d / 2 - 0.055
    for y in (y1,):
        k.add('metal', tube(fillet([(-xs, y, -zs), (xs, y, -zs), (xs, y, zs), (-xs, y, zs)], 0.05, 5, closed=True), r, 12, smooth=0, closed=True), color=inox)
    k.add('metal', box(2 * xs - 0.02, 0.0016, 2 * zs - 0.02), at=(0, y1 + 0.004, 0), color=inox, grain='x')
    # rear goalpost with a panel
    k.add('metal', tube(fillet([(-xs, y1, -zs), (-xs, h - r - 0.002, -zs), (xs, h - r - 0.002, -zs), (xs, y1, -zs)], 0.07, 6), r, 12, smooth=0), color=inox)
    py0, py1 = h * 0.52, h - 0.05
    k.add('paint', box(2 * xs - 0.05, py1 - py0, 0.022, 0.005, 2), at=(0, (py0 + py1) / 2, -zs), color='#e4e7e6')
    F = -zs + 0.0112
    # two carboys in a retaining tray
    Rb = min(0.155, d * 0.27)
    bx = (-w * 0.27, w * 0.055)
    hb = min(h * 0.47, 0.40)
    kids = ((liq, 'CAFFEINE', 0.72), ('#d9952a', 'OPTIMISM', 0.16))
    tray = [(-w * 0.27 - Rb - 0.03, -Rb - 0.04), (w * 0.055 + Rb + 0.03, -Rb - 0.04), (w * 0.055 + Rb + 0.03, Rb + 0.04), (-w * 0.27 - Rb - 0.03, Rb + 0.04)]
    tx = (tray[0][0] + tray[1][0]) / 2
    tw = tray[1][0] - tray[0][0]
    zb = 0.035
    k.add('plastic', prism(rrect(tw, 2 * Rb + 0.08, 0.03, 4), 0.055, 0.004, 1, holes=[rrect(tw - 0.012, 2 * Rb + 0.068, 0.025, 4)]).rot(x=90), at=(tx, y1 + 0.033, zb), color='#3a4046', uv='box')
    k.add('plastic', prism(rrect(tw - 0.01, 2 * Rb + 0.07, 0.026, 4), 0.004).rot(x=90), at=(tx, y1 + 0.009, zb), color='#3a4046', uv='box')
    tops = []
    for (c, nm, lv), x in zip(kids, bx):
        with k.frame(at=(x, y1 + 0.012, zb)):
            prof = [(Rb * 0.82, 0), (Rb * 0.97, 0.012), (Rb, 0.03), (Rb, hb * 0.18), (Rb * 0.985, hb * 0.20), (Rb, hb * 0.22), (Rb, hb * 0.42), (Rb * 0.985, hb * 0.44), (Rb, hb * 0.46), (Rb, hb * 0.60)] + [(Rb * (0.36 + 0.64 * math.cos(a * DEG) ** 0.72), hb * (0.60 + 0.30 * math.sin(a * DEG))) for a in (12, 24, 36, 48, 60, 72, 82)] + [(Rb * 0.36, hb * 0.915), (Rb * 0.33, hb * 0.98)]
            k.add('clear', lathe(prof, 40, sharp=70), color=(0.16, 0.18, 0.19), cull=False, crevice=0)
            # liquid body with its surface
            hl = max(0.03, hb * 0.86 * lv)
            pr = [(0, 0.008)] + [(rr * 0.965, yy) for rr, yy in prof if yy < hl and yy > 0.005]
            rr = np.interp(hl, [p[1] for p in prof], [p[0] for p in prof]) * 0.965
            k.add('gloss', lathe(pr + [(rr, hl)], 32, sharp=60), color=c, uv='box', crevice=0.2)
            k.add('gloss', disc(rr, 32).move(y=hl), color=c.shade(1.25) if isinstance(c, Color) else lin(c).shade(1.2), uv='box', crevice=0)
            k.add('plastic', cyl(Rb * 0.39, 0.032, seg=24, bevel=0.003).move(y=hb * 0.98 + 0.012), color='#23262a')
            for i in range(5):  # graduation
                yy = hb * (0.12 + i * 0.12)
                k.add('paint', sheet(np.array([[(math.sin(a) * (Rb + 0.0008), yy + dy, math.cos(a) * (Rb + 0.0008)) for a in np.linspace(-0.62, -0.62 + (0.16 if i % 2 else 0.24), 4)] for dy in (0, 0.0024)])), color='#f0ede2', cull=False, crevice=0, uv='box')
            k.add('paper', sheet(np.array([[(math.sin(a) * (Rb + 0.0008), yy, math.cos(a) * (Rb + 0.0008)) for a in np.linspace(-0.36, 0.52, 9)] for yy in (hb * 0.25, hb * 0.56)])), color='#f4f1e6', cull=False, crevice=0, uv='box')
            text_round(k, nm, 0.026, Rb + 0.001, at=(0, hb * 0.45, 0), yaw=math.degrees(0.08), color=INK, fit=Rb * 0.78)
            text_round(k, ('2 PARTS PER MEETING', 'DILUTE BEFORE USE')[nm == 'OPTIMISM'], 0.0085, Rb + 0.001, at=(0, hb * 0.33, 0), yaw=math.degrees(0.08), color='#8a2a20', fit=Rb * 0.78)
            k.add('plastic', cyl(0.0065, 0.03, seg=8).move(0.012, hb + 0.03, 0), color='#c9ced1')
        tops.append((x + 0.012, y1 + 0.012 + hb + 0.04, zb))
    # peristaltic pump heads on the panel with rollers behind acrylic
    px = (-w * 0.27, w * 0.0)
    yp = (py0 + py1) / 2
    rp = min(0.066, (py1 - py0) * 0.36)
    for i, x in enumerate(px):
        with k.frame(at=(x, yp, F)):
            k.add('plastic', prism(rrect(rp * 2.5, rp * 2.5, 0.014, 4), 0.03, 0.004, 2).drop('nz'), at=(0, 0, 0.015), color='#4a5157', uv='box')
            k.add('plastic', disc(rp * 1.02, 28, axis='z').move(z=0.0306), color='#0d0f10', cull=False, crevice=0, uv='box')
            for q in range(3):
                a = q * 120 + 35 + i * 50
                k.add('metal', cyl(rp * 0.17, 0.016, seg=14, bevel=0.0015, axis='z', caps='top').move(rp * 0.62 * math.cos(a * DEG), rp * 0.62 * math.sin(a * DEG), 0.039), color='#dfe3e5')
                k.add('metal', box(rp * 0.62, rp * 0.2, 0.004, 0.001, 1).move(rp * 0.31, 0, 0.034).rot(z=a), color='#9ba1a7')
            k.add('metal', cyl(rp * 0.2, 0.014, seg=16, axis='z', caps='top').move(z=0.038), color='#8b9197')
            c = kids[i][0]
            ringp = [(rp * 0.87 * math.cos(a), rp * 0.87 * math.sin(a), 0.037) for a in np.linspace(200, -20, 15) * DEG]
            tcol = c.shade(0.9) if isinstance(c, Color) else lin(c).shade(0.9)
            k.add('gloss', tube(ringp, 0.0062, 8, smooth=0, caps=None), color=tcol, uv='box')
            k.add('clear', prism(rrect(rp * 2.3, rp * 2.3, 0.01, 3), 0.004).drop('nz').move(z=0.048), color=(0.05, 0.055, 0.06), cull=False, crevice=0)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    k.add('metal', cyl(0.0055, 0.022, seg=10, axis='z', caps='top').move(sx * rp * 0.98, sy * rp * 0.98, 0.041), color='#b4b9bd')
            # suction hose from the carboy, delivery coil to the manifold
            T = np.array(tops[i]) - (x, yp, F)
            pa = np.array(ringp[0])
            k.add('gloss', tube([pa, pa + (-0.012, -0.05, 0.004), (T[0] - 0.03, T[1] + 0.07, T[2] * 0.6), T + (0, 0.02, 0), T], 0.0062, 8, smooth=6, caps=None), color=tcol, uv='box')
            pb = np.array(ringp[-1])
            X = w * 0.27 - x
            k.add('gloss', tube([pb, pb + (0.016, -0.05, 0.01), pb + (0.05, -0.09, 0.03), (X - 0.06, -0.06 - 0.02 * i, 0.03), (X - 0.02 + i * 0.03, 0.02, 0.022)], 0.0062, 8, smooth=6, caps=None), color=tcol, uv='box')
    # control unit at the right
    xc = w * 0.31
    with k.frame(at=(xc, yp, F)):
        cw, ch = w * 0.24, (py1 - py0) * 0.82
        k.add('plastic', prism(rrect(cw, ch, 0.012, 4), 0.045, 0.004, 2).drop('nz'), at=(0, 0, 0.0225), color='#eef0ee', uv='box')
        k.add('gloss', prism(rrect(cw * 0.86, ch * 0.42, 0.005, 3), 0.001).drop('nz').move(z=0.0005), at=(0, ch * 0.2, 0.045), color='#06090b', uv='box')
        seven(k, '3.14', ch * 0.17, (0.5, 1.9, 3.6), at=(-cw * 0.08, ch * 0.23, 0.0465))
        text(k, 'ML', ch * 0.05, at=(cw * 0.33, ch * 0.17, 0.0465), color=(0.4, 1.4, 2.8), slot='glow', seg=1)
        text(k, 'PER DEADLINE', ch * 0.042, at=(0, ch * 0.055, 0.0465), color=(0.4, 1.4, 2.8), slot='glow', seg=1)
        for i in range(4):
            k.add('plastic', cyl(0.0085, 0.004, seg=14, axis='z', caps='top').move((i - 1.5) * cw * 0.2, -ch * 0.14, 0.047), color=('#5a6168', '#5a6168', '#2c9a55', '#c23023')[i])
        text(k, 'TITRATION STATION', 0.0085, at=(0, -ch * 0.31, 0.045), color='#3a4046', fit=cw * 0.84, seg=2)
        k.add('rubber', tube([(cw * 0.3, -ch / 2, 0.02), (cw * 0.32, -ch / 2 - 0.08, 0.022), (cw * 0.36, -0.36, 0.05), (cw * 0.30, y1 - yp + 0.03, 0.14), (cw * 0.0, y1 - yp + 0.012, 0.2)], 0.0055, 7, smooth=5), color=C.rubber, uv='box')
    # delivery manifold under the unit: beaker on the shelf
    with k.frame(at=(w * 0.33, y1 + 0.006, 0.06)):
        rb = 0.062
        k.add('clear', lathe([(0, 0.002), (rb * 0.94, 0.002), (rb, 0.008), (rb, 0.17), (rb * 1.05, 0.176)], 26, sharp=50), color=(0.06, 0.07, 0.07), cull=False, crevice=0)
        k.add('gloss', lathe([(0, 0.004), (rb * 0.95, 0.004), (rb * 0.95, 0.05), (0, 0.05)], 24, sharp=40), color='#7a5a2c', uv='box', crevice=0.2)
        k.add('chrome', tube([(-0.02, 0.012, 0.01), (0.03, 0.12, 0.018), (0.05, 0.215, 0.022)], 0.003, 6, smooth=4, caps='flat'), color=C.steel)
    with k.frame(at=(0, yp, -zs - 0.0112), rot=(0, 180, 0)):  # back of the panel
        lines(k, [('THIS SIDE TOWARDS AUDIT', 1.0)], 0.02, (0, (py1 - py0) * 0.2, 0), '#9aa3a8')
        for sx in (-1, 1):
            for sy in (-1, 1):
                k.add('metal', box(0.05, 0.028, 0.012, 0.003, 1), at=(sx * (xs - 0.03), sy * (py1 - py0) * 0.36, -0.002), color='#b4b9bd')
        bolt_row(k, [(px[0] * -1 + a * rp, b * rp) for a in (-1, 1) for b in (-1, 1)] + [(px[1] * -1 + a * rp, b * rp) for a in (-1, 1) for b in (-1, 1)], 0.0045)
        for i, x in enumerate(px):
            k.add('metal', cyl(0.03, 0.036, seg=18, bevel=0.003, axis='z', caps='top').move(-x, 0, 0.018), color='#6e747a')
    warn(k, 0.055, 'bang', at=(w * 0.135, yp + (py1 - py0) * 0.22, F))
    text(k, 'SPILLS', 0.0095, at=(w * 0.135, yp - 0.012, F), color=INK, seg=2)
    text(k, 'ARE LEARNINGS', 0.0068, at=(w * 0.135, yp - 0.030, F), color=INK, seg=2)


# ═════════════════════════════ gas cylinders ═════════════════════════════

def _cylinder(k: Kit, r, h, body: Col, shoulder: Col, neck='valve', collar: Col = '#8b9197', foot=True, dirt=None, band=None, seg=26, slot='paint') -> float:
    """Steel gas cylinder standing on the origin. Returns the height of the valve seat."""
    hs = h - r * 0.78
    pr = [(0, 0.006), (r * 0.86, 0.006), (r * 0.97, 0.014), (r, 0.032)] + [(r, hs * t) for t in (0.18, 0.36, 0.54, 0.77, 1.0)]
    k.add(slot, lathe(pr, seg, sharp=50), color=body, vcol=dirt)
    dome = [(r * math.cos(a * DEG) ** 0.9, hs + r * 0.74 * math.sin(a * DEG)) for a in (0, 14, 28, 42, 56, 68)] + [(r * 0.27, hs + r * 0.72), (r * 0.25, h)]
    k.add(slot, lathe(dome, seg, sharp=60), color=shoulder, vcol=dirt)
    if band is not None:
        k.add(slot, lathe([(r + 0.0004, hs - 0.05), (r + 0.0004, hs - 0.02)], seg), color=band)
    if foot:
        k.add(slot, lathe([(r * 0.9, 0.0), (r * 1.015, 0.0), (r * 1.02, 0.03), (r * 1.0, 0.034)], seg, sharp=40), color='#33383d')
    k.add('metal', lathe([(r * 0.36, h - r * 0.10), (r * 0.36, h), (r * 0.2, h + 0.002)], 16, sharp=40), color=collar)
    if neck == 'cap':  # screwed protection cap with two windows
        c = r * 0.44
        k.add('paint', lathe([(c, h - 0.004), (c, h + r * 0.75), (c * 0.86, h + r * 0.98), (c * 0.5, h + r * 1.08), (0, h + r * 1.1)], 18, sharp=50), color='#4a5157', vcol=dirt)
        for a in (20, 200):
            with k.frame(rot=(0, a, 0)):
                k.add('plastic', prism(rrect(c * 0.7, r * 0.42, c * 0.3, 4), 0.0006).drop('nz').move(0, h + r * 0.38, c * 0.985), color='#0b0c0d', cull=False, uv='box', crevice=0)
    return h


def _cyl_valve(k: Kit, y, r, yaw=0.0, wheel: Col = '#26292d') -> tuple:
    """Brass cylinder valve on a neck at height y, outlet toward the frame's +Z after `yaw`. Returns the outlet."""
    with k.frame(at=(0, y, 0), rot=(0, yaw, 0)):
        k.add('brass', prism([(0.014 * math.cos(i * 60 * DEG), 0.014 * math.sin(i * 60 * DEG)) for i in range(6)], 0.014, 0.0012, 1).rot(x=90).move(y=0.007), color=BRASS_OLD, uv='box')
        k.add('brass', lathe([(0.0105, 0.012), (0.012, 0.016), (0.012, 0.05), (0.008, 0.055), (0.0045, 0.057), (0.0045, 0.072)], 14, sharp=40), color=BRASS_OLD)
        k.add('brass', cyl(0.0085, 0.026, seg=12, axis='z').move(0, 0.032, 0.014), color=BRASS_OLD)
        with k.frame(at=(0, 0.070, 0)):
            handwheel(k, 0.030, wheel, spokes=4, seg=16, r=0.0042)
    c, s = math.cos(yaw * DEG), math.sin(yaw * DEG)
    return (s * 0.027, y + 0.032, c * 0.027)


def _regulator(k: Kit, at, yaw=0.0, col: Col = '#ffffff', a='FULL', b='EMPTY', va=0.7, vb=0.2, s=1.0) -> tuple:
    """Two-gauge pressure regulator screwed to an outlet; returns the hose tail (template-frame point)."""
    with k.frame(at=at, rot=(0, yaw, 0)):
        k.add('brass', prism([(0.013 * s * math.cos(i * 60 * DEG), 0.013 * s * math.sin(i * 60 * DEG)) for i in range(6)], 0.014 * s, 0.001, 1).move(z=0.004), color='#ffffff', uv='box')
        k.add('brass', cyl(0.0075 * s, 0.03 * s, seg=10, axis='z').move(z=0.018 * s), color='#ffffff')
        k.add('brass', lathe([(0.022 * s, 0), (0.024 * s, 0.003), (0.024 * s, 0.014 * s), (0.028 * s, 0.017 * s), (0.028 * s, 0.024 * s), (0.02 * s, 0.03 * s), (0.013 * s, 0.045 * s), (0.013 * s, 0.05 * s)], 20, sharp=40).rot(x=90).move(z=0.03 * s), color=col, uv='box')
        k.add('plastic', prism([(0.017 * s * math.cos(q * DEG) * (1 if i % 2 else 0.86), 0.017 * s * math.sin(q * DEG) * (1 if i % 2 else 0.86)) for i, q in enumerate(range(0, 360, 30))], 0.024 * s, 0.002, 1).move(z=0.092 * s), color='#17191b', uv='box')
        for sx, nm, v in ((-1, a, va), (1, b, vb)):
            k.add('brass', rod((sx * 0.012 * s, 0.012 * s, 0.038 * s), (sx * 0.03 * s, 0.032 * s, 0.038 * s), 0.0045 * s, 8), color='#ffffff')
            with k.frame(at=(sx * 0.036 * s, 0.046 * s, 0.030 * s), rot=(0, 0, 0)):
                gauge(k, 0.026 * s, v, nm, rim='chrome', rim_color=C.steel, depth=0.017 * s)
        k.add('brass', cyl(0.005 * s, 0.026 * s, seg=8).move(0, -0.032 * s, 0.042 * s), color='#ffffff')
    c, sn = math.cos(yaw * DEG), math.sin(yaw * DEG)
    return (at[0] + sn * 0.042 * s, at[1] - 0.045 * s, at[2] + c * 0.042 * s)


def _cyl_label(k: Kit, r, y, name, sub, bg: Col = '#f2eee0', fg: Col = INK, yaw=0.0, wd=0.9, h=0.11) -> None:
    """Curved paper label with a coloured name band."""
    a = np.linspace(-wd / 2, wd / 2, 9) + yaw * DEG
    band = lambda y0, y1, rr: sheet(np.array([[(math.sin(q) * rr, yy, math.cos(q) * rr) for q in a] for yy in (y0, y1)]))
    k.add('paper', band(y - h / 2, y + h / 2, r + 0.0006), color=bg, uv='box', cull=False, crevice=0)
    text_round(k, name, h * 0.26, r + 0.0009, at=(0, y + h * 0.2, 0), yaw=yaw, color=fg, fit=r * wd * 0.86)
    for i, t in enumerate(sub):
        text_round(k, t, h * 0.105, r + 0.0009, at=(0, y - h * (0.1 + 0.19 * i), 0), yaw=yaw, color=fg, fit=r * wd * 0.86)


@kind('gasCylinders', budget=18000)
def gas_cylinders(k: Kit) -> None:
    """Row against a wall (back = −Z), chained. The number follows the width.
    0 tall steel bottles with safety caps, one tapped, chain on a wall rail (104, 103) · colour = first shoulder
    1 laboratory gases in white with regulators and manifold on a stainless rack (107) · colour = label bands
    2 welding set on a two-wheeled trolley with twin hose (103, 104, 102, 108) · colour = trolley
    3 morale station: pastel helium bottles, one deflated balloon (101, 110) · colour = the balloon"""
    with k.frame(at=(0, k.y0, 0)):
        [_gas_chain, _gas_lab, _gas_trolley, _gas_helium][k.v % 4](k)


def _gas_chain(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    first = k.accent('#c23a24')
    r = min(0.118, (d - 0.085) / 2, w / 4)
    n = max(1, int((w - 0.01) / (r * 2 + 0.018)))
    pitch = min(0.30, (w - 2 * r - 0.012) / max(1, n - 1)) if n > 1 else 0
    zc = d / 2 - r - 0.012
    gas = ((first, 'HOT AIR', ['FOR PRESENTATIONS', 'DO NOT EXHALE']), ('#e3c04a', 'BUZZ', ['CONTENTS UNDER', 'QUARTERLY PRESSURE']), ('#2f6fa8', 'SILENCE', ['VERY RARE', 'HANDLE GENTLY']), ('#6c7a70', 'SPARE', ['PROBABLY AIR']))
    dirt = grime(k, 0.62, 0.7, mottle=0.13)
    for i in range(n):
        x = (i - (n - 1) / 2) * pitch
        hh = h - r * 1.12 - 0.012 - (0.0, 0.10, 0.03, 0.07)[i % 4] * h * 0.6
        c, nm, sub = gas[i % 4]
        with k.frame(at=(x, 0, zc - (0.02 if i % 2 else 0)), rot=(0, k.r(-14, 14), 0)):
            tapped = i == 1 or n == 1
            y = _cylinder(k, r, hh if not tapped else hh - 0.02, '#77807f' if i % 2 == 0 else '#6a7274', c, 'cap' if not tapped else 'valve', dirt=dirt, band='#e9e5d8' if i % 2 == 0 else None)
            _cyl_label(k, r, hh * 0.68, nm, sub, bg='#efe9d6', yaw=(0, -30, 0)[i % 3], wd=1.25, h=0.15)
            if tapped:
                o = _cyl_valve(k, y, r, 0, '#26292d')
                t = _regulator(k, o, 0, a='LOTS', b='SOME', va=0.62, vb=0.3)
                on = lambda a, yy, off=0.0095: (math.sin(a * DEG) * (r + off), yy, math.cos(a * DEG) * (r + off))
                dome_r = lambda yy: r * math.cos(math.asin(min(0.93, max(0.0, (yy - (y - r * 0.78)) / (r * 0.74))))) ** 0.9
                sh = lambda a, yy, off=0.0125: (math.sin(a * DEG) * (dome_r(yy) + off), yy, math.cos(a * DEG) * (dome_r(yy) + off))
                k.add('rubber', tube([t, (t[0] + 0.001, t[1] - 0.012, t[2] + 0.003), sh(6, y - 0.040, 0.016), sh(13, y - 0.066), sh(20, y - 0.095), on(27, y - 0.14, 0.0105), on(38, y - 0.24), on(46, y - 0.52), on(40, y * 0.40), on(47, y * 0.17), on(44, 0.045, 0.011), on(30, 0.0085, 0.024), on(-10, 0.0085, 0.028), on(-52, 0.0085, 0.02)], 0.0072, 8, smooth=6), color='#8e2a1f', uv='box')
    # wall rail with chain and turnbuckle hooks
    yr = h * 0.56
    zb = -d / 2
    k.add('steel', hw.channel(0.041, 0.022, w - 0.012, 0.0025, 0.007).rot(x=90).move(0, yr, zb + 0.002), color='#a4a9ae', grain='x')
    for sx in (-1, 1):
        k.add('metal', torus(0.013, 0.003, 14, 6).rot(x=90).move(sx * (w / 2 - 0.026), yr, zb + 0.036), color='#b4b9bd')
        k.add('metal', bolt_geo(0.008, 0.007).move(sx * (w / 2 - 0.026), yr, zb + 0.022), color='#b4b9bd', uv='box')
    X = [(i - (n - 1) / 2) * pitch for i in range(n)]
    zf = zc + r + 0.0055
    pts = [(-w / 2 + 0.026, yr - 0.008, zb + 0.042), (min(-w / 2 + 0.012 + r * 0.0, X[0] - r * 0.98 + 0.004), yr - 0.02, zc - r * 0.2), (X[0] - r * 0.72, yr - 0.028, zc + r * 0.72)]
    for i, x in enumerate(X):
        zz = zf - (0.02 if i % 2 else 0)
        pts.append((x, yr - 0.034, zz))
        if i < n - 1:
            pts.append((x + pitch / 2, yr - 0.052, zf - 0.028))
    pts += [(X[-1] + r * 0.72, yr - 0.028, zc + r * 0.72), (max(w / 2 - 0.012, X[-1] + r * 0.98 - 0.004), yr - 0.02, zc - r * 0.2), (w / 2 - 0.026, yr - 0.008, zb + 0.042)]
    chain(k, catmull(pts, 6), 0.034, 0.0033, '#b0b5b9')
    with k.frame(at=(X[0] + pitch * 0.5 if n > 1 else 0, yr - 0.058, zf - 0.018)):
        padlock(k, 0.95)
        with k.frame(at=(0.012, -0.006, 0.006)):
            tag(k, 0.062, 0.085, ['CHAINED FOR', 'YOUR SAFETY.', 'NOT THEIRS.'], 0.0066, head='#2456a8', title='GAS', string=0.03)


def _gas_lab(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    band = k.accent('#2f8fc4')
    inox = '#c9ced1'
    r = min(0.098, (d - 0.11) / 2)
    n = max(1, int((w - 0.03) / (2 * r + 0.045)))
    pitch = (w - 0.03) / n
    zc = d / 2 - r - 0.029
    # floor tray and back frame
    k.add('metal', box(w - 0.004, 0.012, d - 0.004, 0.002, 1), at=(0, 0.012, 0), color=inox, grain='x')
    for s in (-1, 1):
        k.add('metal', box(w - 0.004, 0.03, 0.004, 0.001, 1), at=(0, 0.021, s * (d / 2 - 0.004)), color=inox, grain='x')
        k.add('metal', bar((s * (w / 2 - 0.02), 0.012, -d / 2 + 0.02), (s * (w / 2 - 0.02), h - 0.002, -d / 2 + 0.02), 0.03, 0.03, 0.003, up=(0, 0, 1)), color=inox)
    for y in (h * 0.34, h * 0.60, h - 0.03):
        k.add('metal', box(w - 0.07, 0.04, 0.02, 0.002, 1), at=(0, y, -d / 2 + 0.02), color=inox, grain='x')
    gas = (('AIR', ['ORDINARY', 'STREET GRADE'], 0.72), ('AIR+', ['PREMIUM', 'WINDOW SEAT'], 0.9), ('N0', ['LAUGHING', 'WITHHELD'], 0.35), ('CO-2', ['LEGACY', 'DO NOT REMIND'], 0.5))
    ym = h * 0.955
    for i in range(n):
        x = (i - (n - 1) / 2) * pitch
        hh = h * (0.70 if i % 2 == 0 else 0.655)
        nm, sub, val = gas[i % 4]
        with k.frame(at=(x, 0.018, zc)):
            y = _cylinder(k, r, hh, '#e7e9e7', ('#e7e9e7', '#20262b', '#7a8f3a', '#8b9197')[i % 4], foot=True, seg=26)
            k.add('paint', lathe([(r + 0.0005, hh * 0.63), (r + 0.0005, hh * 0.69)], 26), color=band)
            text_round(k, nm, 0.052, r + 0.0009, at=(0, hh * 0.55, 0), color=INK, fit=r * 1.3)
            for q, t in enumerate(sub):
                text_round(k, t, 0.0125, r + 0.0009, at=(0, hh * 0.475 - q * 0.024, 0), color='#4a5157', fit=r * 1.2)
            o = _cyl_valve(k, y, r, 0, '#2c3036')
            t = _regulator(k, o, 0, '#ffffff', 'IN', 'OUT', val, val * 0.5)
            # stainless riser to the manifold
            zz = -d / 2 - zc + 0.052
            pipe(k, [(t[0], t[1] + 0.01, t[2]), (t[0], t[1] - 0.03, t[2]), (r * 0.62, t[1] - 0.03, t[2] - 0.0), (r * 0.62, ym - 0.018, t[2] - 0.0), (r * 0.62, ym - 0.018, zz)], 0.004, '#dfe3e5', 'metal', bend=0.018, seg=8, per=4)
            ball_valve(k, (r * 0.62, ym - 0.018, t[2] - 0.075), (0, 0, 1), (0, 1, 0), 0.006, '#2f8fc4')
            # nylon strap with buckle
            for yy in (hh * 0.86,):
                a = np.linspace(-118, 118, 19) * DEG
                st = sheet(np.array([[(math.sin(q) * (r + 0.0016), yy + dy, math.cos(q) * (r + 0.0016)) for q in a] for dy in (-0.013, 0.013)]))
                k.add('fabric', st, color='#23272b', cull=False)
                k.add('fabric', st.flip(), color='#191c1f', cull=False)
                for s in (-1, 1):
                    st = sheet(np.array([[(s * math.sin(118 * DEG) * (r + 0.0016), yy + dy, math.cos(118 * DEG) * (r + 0.0016)), (s * r * 0.86, yy + dy, -d / 2 - zc + 0.03)] for dy in ((-0.013, 0.013) if s > 0 else (0.013, -0.013))]))
                    k.add('fabric', st, color='#23272b', cull=False)
                    k.add('fabric', st.flip(), color='#191c1f', cull=False)
                with k.frame(at=(math.sin(0.5) * (r + 0.002), yy, math.cos(0.5) * (r + 0.002)), rot=(0, 28, 0)):
                    k.add('metal', prism(rrect(0.042, 0.036, 0.004, 2), 0.005, 0.001, 1, holes=[rrect(0.012, 0.028, 0.002, 1)]), color='#b4b9bd', uv='box')
    # manifold with gauge and vent
    k.add('metal', rod((-w / 2 + 0.05, ym - 0.018, -d / 2 + 0.055), (w / 2 - 0.05, ym - 0.018, -d / 2 + 0.055), 0.0125, 14), color='#dfe3e5')
    for s in (-1, 1):
        k.add('metal', cyl(0.017, 0.022, seg=12, bevel=0.002, axis='x').move(s * (w / 2 - 0.05), ym - 0.018, -d / 2 + 0.055), color='#b4b9bd')
        k.add('metal', box(0.02, 0.03, 0.05, 0.002, 1), at=(s * w * 0.26, ym - 0.018, -d / 2 + 0.038), color='#8b9197')


def _gas_trolley(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#c8641f')
    rw = min(0.125, d * 0.36)
    zb = -d / 2
    W = min(w - 0.10, 0.56)
    zc = 0.028
    r1, r2 = min(0.088, W * 0.17), min(0.105, W * 0.20)
    x1, x2 = -W * 0.22, W * 0.215
    tr = 0.0145
    y0 = 0.045
    # frame: two bent uprights that become the push handle, cross straps, toe plate, wheels on an axle
    zu = zb + 0.072
    zx = zb + rw + 0.003
    for s in (-1, 1):
        k.add('paint', tube(fillet([(s * W * 0.42, y0 + 0.004, zu), (s * W * 0.42, h * 0.80, zu), (s * W * 0.42, h - tr - 0.002, zu - 0.045 if zu - 0.045 - tr > zb else zb + tr), (0, h - tr - 0.002, zu - 0.045 if zu - 0.045 - tr > zb else zb + tr)], 0.055, 5), tr, 12, smooth=0, caps=None), color=col)
        k.add('rubber', cyl(tr + 0.004, 0.13, seg=12, bevel=0.003, axis='x').move(s * W * 0.20, h - tr - 0.002, max(zu - 0.045, zb + tr)), color='#17181a')
    for yy in (h * 0.22, h * 0.42, h * 0.62):
        k.add('paint', box(W * 0.84, 0.034, 0.006, 0.0015, 1), at=(0, yy, zu + tr + 0.002), color=col)
    k.add('paint', box(W * 0.98, 0.006, d * 0.66, 0.0015, 1), at=(0, y0, zc + 0.012), color=col)
    for s in (-1, 1):
        k.add('paint', prism([(0, 0), (d * 0.42, 0), (0, 0.10)], 0.005, 0.0008, 1).rot(y=-90), at=(s * W * 0.485, y0, zu - 0.005), color=col, uv='box')
    k.add('metal', rod((-w / 2 + 0.012, rw, zx), (w / 2 - 0.012, rw, zx), 0.009, 10), color='#a4a9ae')
    for s in (-1, 1):
        k.add('paint', box(0.012, rw - y0 + 0.03, zx - zu + 0.034, 0.002, 1), at=(s * W * 0.42, (rw + y0) / 2, (zu + zx) / 2), color=col)
        with k.frame(at=(s * (w / 2 - 0.034), rw, zx), rot=(0, 0, -90 * s)):
            k.add('rubber', lathe([(rw * 0.66, -0.024), (rw * 0.9, -0.024), (rw * 0.985, -0.014), (rw, 0), (rw * 0.985, 0.014), (rw * 0.9, 0.024), (rw * 0.66, 0.024)], 32, sharp=40), color='#1b1c1e')
            k.add('paint', lathe([(rw * 0.67, -0.022), (rw * 0.67, 0.022), (rw * 0.6, 0.02), (rw * 0.54, 0.004), (rw * 0.26, 0.002), (rw * 0.22, 0.026), (rw * 0.1, 0.028), (0, 0.028)], 28, sharp=40), color='#e2ded0')
            k.add('paint', lathe([(0, -0.02), (rw * 0.6, -0.01), (rw * 0.67, -0.022)], 28, sharp=40), color='#c9c4b4')
    # cylinders
    dirt = grime(k, 0.66, 0.6, mottle=0.12)
    data = ((x1, r1, h * 0.79, '#2a3a6b', '#e9e5d8', 'OXYGENISH', ['OPEN WIDE'], '#2f6fa8'), (x2, r2, h * 0.62, '#7a2a22', '#7a2a22', 'ACETYLEN(T)', ['KEEP UPRIGHT.', 'EMOTIONALLY TOO.'], '#a8281e'))
    ends = []
    for i, (x, r, hh, b, s_, nm, sub, hc) in enumerate(data):
        with k.frame(at=(x, y0 + 0.003, zc), rot=(0, (-8, 11)[i], 0)):
            y = _cylinder(k, r, hh, b, s_, foot=False, dirt=dirt)
            _cyl_label(k, r, hh * (0.66 if i == 0 else 0.30), nm, sub, yaw=0, h=0.13, wd=1.25)
            o = _cyl_valve(k, y, r, 0)
            t = _regulator(k, o, 0, a='GO', b='GO GO', va=0.66 - 0.3 * i, vb=0.35, s=0.95)
        a = (-8, 11)[i] * DEG
        ends.append((np.array([x + math.cos(a) * t[0] + math.sin(a) * t[2], y0 + 0.003 + t[1], zc - math.sin(a) * t[0] + math.cos(a) * t[2]]), hc))
    # chain around both
    yq = h * 0.42
    P = [(-W * 0.42, yq + 0.012, zu + 0.016), (x1 - r1 - 0.004, yq, zc + 0.0), (x1 - r1 * 0.55, yq - 0.006, zc + r1 * 0.88), (x1 + r1 * 0.1, yq - 0.01, zc + r1 + 0.007), (x2 - r2 * 0.1, yq - 0.012, zc + r2 + 0.007), (x2 + r2 * 0.68, yq - 0.006, zc + r2 * 0.78), (x2 + r2 + 0.004, yq, zc - 0.01), (W * 0.42, yq + 0.012, zu + 0.016)]
    chain(k, catmull(P, 5), 0.03, 0.0029, '#b0b5b9')
    # twin hose: from the regulators over to a hook on the right upright, coiled there, torch in its clip
    cx, cy = (W * 0.42 + w / 2) / 2 + 0.004, h * 0.60
    Rx, Ry = max(0.045, (w / 2 - W * 0.42) / 2 - 0.022), h * 0.115
    k.add('metal', tube(fillet([(W * 0.42, cy + Ry * 0.80, zu), (cx + 0.012, cy + Ry * 0.80, zu), (cx + 0.012, cy + Ry * 0.80, zu + 0.075), (cx + 0.012, cy + Ry * 1.05, zu + 0.075)], 0.02, 4), 0.006, 8, smooth=0), color='#a4a9ae')
    for i, (e, hc) in enumerate(ends):
        z0 = zu + 0.014 + 0.013 * i
        loops = []
        for q in range(2):
            for t in np.arange(0, 1, 0.125):
                a = 100 * DEG - t * TAU
                loops.append((cx + (Rx + 0.004 * q - 0.002 * i) * math.cos(a), cy + (Ry + 0.010 * q + 0.004 * i) * math.sin(a), z0 + 0.024 * (q + t)))
        way = [(x1 + 0.07, y0 + h * 0.79 + 0.055, zc + 0.05), (x2 + 0.02, y0 + h * 0.62 + 0.20, zc + 0.03)] if i == 0 else [(x2 + r2 * 0.72, y0 + h * 0.62 + 0.03, zc + 0.05)]
        T = (cx + 0.004 + 0.012 * (i - 0.5), h * 0.36, zu + 0.072)
        p = [tuple(e), tuple(e + (0.002, -0.022, 0.006))] + way + loops + [(cx + Rx * 0.2, cy + Ry * 0.9, z0 + 0.052), (cx + Rx * 0.95, cy - Ry * 0.1, z0 + 0.052), (cx + 0.014, cy - Ry * 1.25, zu + 0.07), T]
        k.add('rubber', tube(np.clip(p, (-w / 2 + 0.01, 0.01, zb + 0.01), (w / 2 - 0.009, h, d / 2 - 0.009)), 0.0062, 7, smooth=7), color=hc, uv='box')
    T0 = np.array([cx + 0.004, h * 0.36 - 0.045, zu + 0.072])
    k.add('paint', box(cx - W * 0.42 + 0.02, 0.022, 0.004, 0.001, 1), at=((cx + W * 0.42) / 2, T0[1] + 0.012, zu + 0.056), color=col)
    k.add('paint', box(0.004, 0.022, 0.05, 0.001, 1), at=(W * 0.42 + 0.004, T0[1] + 0.012, zu + 0.034), color=col)
    k.add('brass', rod(T0 + (0, -0.01, 0), T0 + (0, 0.05, 0), 0.0105, 10), color='#ffffff')
    k.add('brass', tube(fillet([T0 + (0, -0.01, 0), T0 + (-0.002, -0.10, 0.002), T0 + (-0.045, -0.135, 0.004)], 0.03, 4), 0.005, 8, smooth=0), color='#ffffff')
    for s in (-1, 1):
        k.add('gloss', cyl(0.008, 0.008, seg=10, axis='x').move(*(T0 + (s * 0.015, 0.02, 0))), color='#2456a8' if s < 0 else '#a8281e')


def _gas_helium(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    bal = k.accent('#f07a62')
    r = min(0.121, (d - 0.03) / 2, w / 4.2)
    zc = -0.012
    x = -w / 2 + r + 0.022
    cols = (('#f0c8bd', '#f7efe6'), ('#bfe0dc', '#f7efe6'), ('#f0dca6', '#f7efe6'))
    # wire rack base in white
    k.add('paint', tube(fillet([(-w / 2 + 0.012, 0.03, -d / 2 + 0.012), (w / 2 - 0.012, 0.03, -d / 2 + 0.012), (w / 2 - 0.012, 0.03, d / 2 - 0.012), (-w / 2 + 0.012, 0.03, d / 2 - 0.012)], 0.05, 5, closed=True), 0.008, 10, smooth=0, closed=True), color='#e9e6de')
    k.add('ply', box(w - 0.03, 0.018, d - 0.03, 0.002, 1), at=(0, 0.018, 0), color='#ffffff', faces={'py': 'birch'}, grain='x')
    n = max(2, int((w - 0.03) / (2 * r + 0.012)))
    pitch = (w - 0.044 - 2 * r) / (n - 1)
    hs = [h * 0.68, h * 0.50, h * 0.60, h * 0.45]
    for i in range(n):
        X = x + i * pitch
        rr = r * (1.0 if i % 2 == 0 else 0.9)
        b, s_ = cols[i % 3]
        with k.frame(at=(X, 0.028, zc), rot=(0, (10, -12, 6)[i % 3], 0)):
            y = _cylinder(k, rr, hs[i % 4], b, s_, seg=30, slot='gloss')
            nm = ('MORALE', 'SPARE MORALE', 'MORALE LITE')[i % 3]
            text_round(k, nm, 0.042, rr + 0.0006, at=(0, hs[i % 4] * 0.50, 0), color='#3b4a52', fit=rr * 1.5)
            text_round(k, ('REFILL QUARTERLY', 'BREAK GLASS', '0 % FAT')[i % 3], 0.0125, rr + 0.0006, at=(0, hs[i % 4] * 0.50 - 0.045, 0), color='#3b4a52', fit=rr * 1.4)
            for q in range(3):
                k.add('gloss', lathe([(rr + 0.0004, hs[i % 4] * 0.2 + q * 0.022), (rr + 0.0004, hs[i % 4] * 0.2 + 0.011 + q * 0.022)], 30), color='#f7efe6')
            o = _cyl_valve(k, y, rr, 0, '#3b4a52')
            # filling nozzle: bent rubber tip
            k.add('brass', cyl(0.007, 0.03, seg=10, axis='z').move(o[0], o[1], o[2] + 0.012), color='#ffffff')
            k.add('rubber', lathe([(0.0105, 0), (0.0095, 0.02), (0.0055, 0.045), (0.004, 0.047)], 12, sharp=60).rot(x=66).move(o[0], o[1], o[2] + 0.024), color='#2c3036', uv='box')
            if i == 0:  # the balloon: long past its best, knotted to the valve
                zz = rr + 0.026
                tip = np.array([0.012, y - 0.10, zz])
                k.add('fabric', tube([(o[0], o[1] + 0.006, o[2] + 0.014), (0.004, y + 0.005, rr * 0.62), (0.010, y - 0.045, rr * 0.99 + 0.004), tip + (0.0, -0.045, -0.012), tip + (0.0, -0.115, 0.0)], 0.0011, 4, smooth=4, caps=None), color='#f2ecdc', uv='box')
                pr = [(0.0055, 0), (0.0034, -0.005), (0.0034, -0.009), (0.007, -0.015)] + [tuple(q[:2]) for q in catmull([(0.007, -0.015, 0), (0.024, -0.034, 0), (0.037, -0.062, 0), (0.040, -0.090, 0), (0.031, -0.118, 0), (0.014, -0.134, 0), (0.0, -0.138, 0)], 3)[1:]]
                g = lathe([(max(0.0, a), b_) for a, b_ in pr[::-1]], 30, sharp=85)
                wr = k.r(0, 9)

                def crumple(p):
                    t = np.clip(-p[:, 1] / 0.138, 0, 1)
                    a = np.arctan2(p[:, 0], p[:, 2])
                    m = 1 - 0.20 * t * (1 - t) * 4 * (0.5 + 0.5 * np.sin(a * 5 + p[:, 1] * 60 + wr))
                    return np.stack([p[:, 0] * m + 0.012 * t * t, p[:, 1], p[:, 2] * m * 0.62], 1)
                k.add('gloss', g.deform(crumple), at=tip + (0, -0.113, 0.0), color=bal, uv='box')
    # sign: mounted on a stem at the back
    xs = w * 0.24
    k.add('paint', rod((xs, 0.03, -d / 2 + 0.03), (xs, h - 0.02, -d / 2 + 0.03), 0.008, 10), color='#e9e6de')
    sw, sh = min(0.34, w * 0.42), 0.22
    with k.frame(at=(xs, h - sh / 2 - 0.003, -d / 2 + 0.042), rot=(-3, 0, 0)):
        k.add('birch', prism(rrect(sw, sh, 0.02, 4), 0.008, 0.001, 1), color='#ffffff', uv='box', grain='x')
        k.add('gloss', prism(rrect(sw - 0.014, sh - 0.014, 0.014, 4), 0.0004).drop('nz px nx py ny').move(z=0.0046), color='#fbf6ea', uv='box', cull=False, crevice=0)
        lines(k, [('MANDATORY', 1.0), ('FUN', 2.5), ('ONE BALLOON PER GRADE', 0.42)], 0.027, (0, 0, 0.0048), '#2a7c78', fit=sw - 0.05)


# ═════════════════════════════ oil drum ═════════════════════════════

def _drum(k: Kit, R, H, col: Col, dirt=None, bungs=True, lid=True, dents=0.0, clamp=False, seg=36, slot='paint', lidcol: Col | None = None) -> None:
    """Tight-head steel drum (or open-head with a clamp ring) standing on the origin."""
    seg = 26 if getattr(k, 'many', False) and seg == 36 else seg
    b = 0.0085
    hoop = lambda y: [(R - 0.004, y - 0.022), (R - 0.002, y - 0.014), (R + b * 0.6, y - 0.005), (R + b * 0.6, y + 0.005), (R - 0.002, y + 0.014), (R - 0.004, y + 0.022)]
    body = [(R - 0.010, 0.0), (R + 0.002, 0.0), (R + 0.0045, 0.006), (R + 0.0045, 0.014), (R - 0.002, 0.020), (R - 0.004, 0.032), (R - 0.004, H * 0.18)]
    body += hoop(H * 0.35) + [(R - 0.004, H * 0.5)] + hoop(H * 0.65)
    body += [(R - 0.004, H * 0.82), (R - 0.004, H - 0.032), (R - 0.002, H - 0.020)]
    if not clamp:
        body += [(R + 0.0045, H - 0.014), (R + 0.0045, H - 0.004), (R + 0.002, H), (R - 0.004, H), (R - 0.0065, H - 0.004), (R - 0.0085, H - 0.018)]
    else:
        body += [(R - 0.003, H - 0.014)]
    g = lathe(body, seg, sharp=50)
    if dents:
        o = Vector((k.r(0, 50), k.r(0, 50), k.r(0, 50)))
        spots = [(k.r(0, 360) * DEG, k.r(0.12, 0.9) * H, k.r(0.05, 0.11), k.r(0.3, 1.0) * dents) for _ in range(5)]

        def dent(p):
            q = p.copy()
            rr = np.hypot(p[:, 0], p[:, 2])
            aa = np.arctan2(p[:, 0], p[:, 2])
            m = np.zeros(len(p))
            for a, y, s, dep in spots:
                da = (aa - a + math.pi) % TAU - math.pi
                m += dep * np.exp(-((da * R) ** 2 + ((p[:, 1] - y) * 0.8) ** 2) / (s * s))
            f = np.where(rr > R * 0.9, 1 - m / R, 1)
            q[:, 0] *= f
            q[:, 2] *= f
            return q
        g = g.deform(dent)
    k.add(slot, g, color=col, vcol=dirt)
    if not lid:
        return
    lc = lidcol if lidcol is not None else (col.shade(0.96) if isinstance(col, Color) else lin(col).shade(0.96))
    if clamp:
        k.add(slot, lathe([(R + 0.002, H - 0.012), (R + 0.004, H - 0.002), (R - 0.010, H), (R - 0.016, H - 0.008), (R * 0.8, H - 0.008), (R * 0.78, H - 0.004), (R * 0.4, H - 0.004), (0, H - 0.003)], seg, sharp=40), color=lc, vcol=dirt)
        k.add('steel', torus(R + 0.004, 0.0062, seg, 8).move(y=H - 0.0075), color='#b4b9bd')
        with k.frame(at=(0, H - 0.0075, R + 0.011), rot=(0, 0, 0)):
            k.add('metal', box(0.07, 0.011, 0.008, 0.002, 1), color='#9ba1a7')
            k.add('metal', cyl(0.004, 0.03, seg=8, axis='x').move(-0.045, 0, 0), color='#c4c9cd')
    else:
        k.add(slot, lathe([(R - 0.0085, H - 0.018), (R * 0.9, H - 0.017), (R * 0.88, H - 0.0135), (R * 0.5, H - 0.0125), (0, H - 0.0125)], seg, sharp=40), color=lc, vcol=dirt)
        if bungs:
            for x, r_ in ((R * 0.62, 0.030), (-R * 0.60, 0.016)):
                k.add('metal', lathe([(r_ * 1.25, H - 0.0135), (r_ * 1.25, H - 0.009), (r_ * 1.05, H - 0.007), (r_, H - 0.0045), (r_ * 0.75, H - 0.0045), (r_ * 0.7, H - 0.008), (0, H - 0.008)], 18, sharp=40).move(x, 0, 0), color='#8b9197')
                k.add('metal', box(r_ * 1.3, 0.004, r_ * 0.28).move(x, H - 0.0065, 0), color='#8b9197')


@kind('oilDrum', budget=14000)
def oil_drum(k: Kit) -> None:
    """One drum per 0.6 m of floor, second layer on a pallet when the box is taller than 1.5 m.
    0 dented steel drum, closed (104, 103) · colour = paint
    1 drum on a drip tray with a rotary hand pump, a can and a leak (104, 103) · colour = paint
    2 blue polymer clamp-ring drums, sealed and labelled (107) · colour = polymer
    3 rusted open brazier drum with a glowing fire (104) · no colour
    4 retired drum as a side table: lacquer, oak top, brass feet (102, 108, 101, 110) · colour = lacquer"""
    with k.frame(at=(0, k.y0, 0)):
        w, h, d, v = k.w, k.h, k.d, k.v % 5
        nx, nz = max(1, round(w / 0.62)), max(1, round(d / 0.62))
        layers = 2 if h > 1.45 and v in (0, 2) else 1
        lh = h if layers == 1 else (h - 0.12) / 2
        k.many = nx * nz * layers > 2
        for ly in range(layers):
            y = ly * (lh + 0.12)
            if ly:  # pallet between the layers
                for z in np.linspace(-d / 2 + 0.05, d / 2 - 0.05, max(5, round(d / 0.14))):
                    k.add('oak', box(w - 0.02, 0.018, 0.09, 0.002, 1), at=(0, y - 0.0095, z), color='#cbb79a', grain='x')
                for x in np.linspace(-w / 2 + 0.06, w / 2 - 0.06, 3):
                    k.add('oak', box(0.09, 0.08, d - 0.02, 0.002, 1), at=(x, y - 0.06, 0), color='#b9a486', grain='z')
                for z in np.linspace(-d / 2 + 0.06, d / 2 - 0.06, 3):
                    k.add('oak', box(w - 0.02, 0.018, 0.09, 0.002, 1), at=(0, y - 0.1105, z), color='#cbb79a', grain='x')
            for i in range(nx):
                for j in range(nz):
                    cx, cz = (i + 0.5) * w / nx - w / 2, (j + 0.5) * d / nz - d / 2
                    R = min(w / nx, d / nz) / 2 - 0.008
                    first = (i, j, ly) == (0, nz - 1, 0)
                    if nx * nz > 1:
                        R = min(R, 0.295)
                    with k.frame(at=(cx, y, cz), rot=(0, 0 if first and (nx * nz == 1 or v == 1) else k.r(-60, 60), 0)):
                        [_drum_steel, _drum_pump, _drum_blue, _drum_fire, _drum_table][v](k, R, lh, i + j * nx + ly * 3, first)


def _drum_steel(k: Kit, R, H, i, first) -> None:
    pal = ('#2f5f8f', '#8e2a1f', '#d9a326', '#3f5a47')
    base = k.accent(pal[0])
    col = base if i % 3 != 2 else base.shade(0.72)
    dirt = grime(k, 0.60, 0.55, mottle=0.16, freq=7)
    _drum(k, R, H, col, dirt, dents=0.011)
    # painted middle belt and stencils
    r = R - 0.0036
    k.add('paint', lathe([(r, H * 0.385), (r, H * 0.615)], 36), color='#e6e1d2', vcol=dirt)
    rows = ((('SLIPPERY SLOPE', 1.3), ('GRADE 30 LUBRICANT', 0.75), ('FOR ARGUMENTS ONLY', 0.6)), (('SNAKE OIL', 1.5), ('EXTRA VIRGIN', 0.8), ('SHAKE BEFORE PITCH', 0.6)), (('CRUDE', 1.6), ('LANGUAGE', 1.1), ('200 L', 0.8)))[i % 3]
    y = H * 0.5 + 0.055
    for t, s in rows:
        y -= 0.026 * s
        text_round(k, t, 0.034 * s, r + 0.0005, at=(0, y, 0), color='#23282d', weight=0.2, fit=R * 1.35)
        y -= 0.034 * s
    text_round(k, f'P&P  {i * 13 + 47:03d}', 0.05, R - 0.0035, at=(0, H * 0.82, 0), color='#e6e1d2')
    # scratches, oil runs under the bung, a wet ring on the floor
    for q in range(6 if k.many else 16):
        a, yy = k.r(0, 360), k.choice((H * 0.35, H * 0.65, 0.012, H - 0.008))
        fw, fh = k.r(0.005, 0.024), k.r(0.0016, 0.0042)
        m = 9
        rim = [(fw * k.r(0.7, 1.1) * math.cos(t), fh * k.r(0.6, 1.2) * math.sin(t)) for t in np.arange(m) * TAU / m]
        zc = R + (0.0053 if yy not in (0.012, H - 0.008) else 0.0048)
        wrap = lambda pts, dz: Geo([(math.sin(x / R) * (zc + dz), yy + y_, math.cos(x / R) * (zc + dz)) for x, y_ in pts], [list(range(len(pts)))])
        with k.frame(rot=(0, a, 0)):  # knocked paint: primer and rust round a core of bare steel
            k.add('paint', wrap(rim, 0.0), color='#4a2f20', uv='box', cull=False, crevice=0)
            k.add('metal', wrap([(x * 0.70 + fw * 0.06, y_ * 0.62) for x, y_ in rim], 0.0005), color='#a4a9ad', uv='box', cull=False, crevice=0)
    for a, L, w_ in ((62, 0.34, 0.012), (71, 0.20, 0.008), (57, 0.13, 0.006)):
        with k.frame(rot=(0, a, 0)):
            streak(k, 0, H - 0.03, min(L, H * 0.30), w_, '#17130e', lift=R - 0.0034)


def _drum_pump(k: Kit, R, H, i, first) -> None:
    col = k.accent('#d9a326')
    dirt = grime(k, 0.62, 0.6, mottle=0.14, freq=7)
    if not first:
        _drum(k, R, H, col.shade(0.8), dirt, dents=0.012)
        return
    hp = min(0.30, H * 0.33)
    Hd = H - hp
    R2 = R * 0.86
    # drip tray, square with rolled edge
    s = R * 2 - 0.002
    k.add('steel', prism(rrect(s, s, 0.03, 4), 0.055, 0.003, 1, holes=[rrect(s - 0.008, s - 0.008, 0.027, 4)]).rot(x=90), at=(0, 0.0275, 0), color='#8f959a', uv='box')
    k.add('steel', prism(rrect(s - 0.006, s - 0.006, 0.027, 4), 0.004).rot(x=90), at=(0, 0.004, 0), color='#7c8288', uv='box')
    with k.frame(at=(-R * 0.08, 0.007, -R * 0.08)):
        _drum(k, R2, Hd, col, dirt, bungs=False, dents=0.009)
        r = R2 - 0.0036
        k.add('paint', lathe([(r, Hd * 0.40), (r, Hd * 0.60)], 36), color='#26292c', vcol=dirt)
        text_round(k, 'ELBOW GREASE', 0.052, r + 0.0005, at=(0, Hd * 0.52, 0), yaw=8, color='#e6e1d2', stencil=True, fit=R2 * 1.5)
        text_round(k, 'IMPORTED. SOMEBODY ELSE\'S.', 0.016, r + 0.0005, at=(0, Hd * 0.44, 0), yaw=8, color='#e6e1d2', fit=R2 * 1.4)
        # rotary pump in the bung
        px, pz = R2 * 0.45, R2 * 0.30
        k.add('metal', prism([(0.035 * math.cos(q * 60 * DEG), 0.035 * math.sin(q * 60 * DEG)) for q in range(6)], 0.022, 0.002, 1).rot(x=90).move(px, Hd - 0.002, pz), color='#8b9197', uv='box')
        k.add('metal', cyl(0.018, hp * 0.42, seg=14).move(px, Hd + hp * 0.2, pz), color='#9ba1a7')
        yh = Hd + hp * 0.52
        with k.frame(at=(px, yh, pz)):
            rr = min(0.052, hp * 0.24)
            k.add('paint', lathe([(0, -0.03), (rr * 0.5, -0.03), (rr, -0.024), (rr * 1.12, -0.02), (rr * 1.12, 0.02), (rr, 0.024), (rr * 0.5, 0.03), (0, 0.03)], 24, sharp=40).rot(x=90), color='#a8281e', uv='box')
            for q in range(5):
                a = q * TAU / 5 + 0.4
                k.add('metal', bolt_geo(0.0052, 0.004, washer=False).move(math.cos(a) * rr * 1.0, math.sin(a) * rr * 1.0, 0.0225), color='#8b9197', uv='box')
            text(k, 'SLOWLY', 0.011, at=(0, -rr * 0.45, 0.0302), color='#f0ece0', fit=rr * 1.1, seg=1)
            # crank toward the top of the box
            k.add('metal', cyl(0.009, 0.03, seg=10, axis='z').move(z=0.04), color='#b4b9bd')
            ca = 62 * DEG
            L = min(0.15, hp * 0.44)
            k.add('metal', bar((0, 0, 0.05), (math.cos(ca) * L, math.sin(ca) * L, 0.05), 0.018, 0.006, 0.002), color='#9ba1a7')
            k.add('plastic', lathe([(0, 0), (0.010, 0.002), (0.0135, 0.02), (0.0135, 0.05), (0.010, 0.066), (0, 0.068)], 12, sharp=60).rot(x=90).move(math.cos(ca) * L, math.sin(ca) * L, 0.053), color='#17191b', uv='box')
            # spout with a hook end, a drop on its way
            k.add('metal', tube(fillet([(rr * 0.8, 0.0, 0.0), (rr * 0.8 + 0.045, 0.0, 0.03), (rr * 0.8 + 0.05, -0.05, 0.05)], 0.03, 5), 0.0125, 12, smooth=0, caps=None), color='#9ba1a7')
    # oil can under the spout stands in the tray corner; puddle with a skin
    ox, oz = R * 0.68, R * 0.70
    k.add('gloss', disc(1, 20).scale(R * 0.42, 1, R * 0.30).move(ox * 0.72, 0.0075, oz * 0.86), color='#15110c', uv='box', cull=False, crevice=0)
    with k.frame(at=(ox * 0.98, 0.006, oz * 0.98), rot=(0, -30, 0)):
        rc = R * 0.21
        k.add('metal', lathe([(0, 0), (rc, 0), (rc, 0.006), (rc * 0.98, 0.09), (rc * 1.04, 0.094), (rc * 0.96, 0.10), (rc * 0.35, 0.135), (rc * 0.2, 0.14), (rc * 0.2, 0.155)], 22, sharp=40), color='#b89a5c')
        k.add('metal', tube([(0, 0.15, 0), (-0.005, 0.18, 0.0), (-0.05, 0.235, -0.01), (-0.065, 0.24, -0.012)], 0.0045, 7, smooth=4, scale=lambda t: 1 - 0.5 * t), color='#b89a5c')
        k.add('metal', sweep(rrect(0.011, 0.002), catmull([(rc * 0.98, 0.085, 0), (rc + 0.03, 0.08, 0), (rc + 0.026, 0.025, 0), (rc, 0.018, 0)], 5), up=(0, 0, 1)), color='#b89a5c')


def _drum_blue(k: Kit, R, H, i, first) -> None:
    col = k.accent('#1f5fae')
    sg = 28 if k.many else 40
    pr = [(R - 0.03, 0), (R - 0.012, 0.002), (R - 0.003, 0.014), (R - 0.006, 0.03), (R - 0.006, H * 0.28), (R, H * 0.30), (R, H * 0.335), (R - 0.006, H * 0.355), (R - 0.006, H * 0.64), (R, H * 0.66), (R, H * 0.695), (R - 0.006, H * 0.715), (R - 0.006, H * 0.86), (R - 0.02, H * 0.90), (R - 0.02, H - 0.05), (R - 0.012, H - 0.045), (R - 0.012, H - 0.03)]
    k.add('plastic', lathe(pr, sg, sharp=30), color=col)
    # black lid, galvanised clamp ring with lever and seal
    k.add('plastic', lathe([(R - 0.014, H - 0.03), (R - 0.010, H - 0.012), (R - 0.018, H - 0.004), (R - 0.05, H - 0.004), (R - 0.056, H - 0.016), (R * 0.45, H - 0.016), (R * 0.43, H - 0.010), (0, H - 0.010)], sg, sharp=35), color='#1c1f22')
    for a in range(0, 360, 45):
        k.add('plastic', box(R * 0.36, 0.005, 0.008, 0.001, 1).drop('ny').move(R * 0.64, H - 0.0145, 0).rot(y=a + 10), color='#1c1f22')
    k.add('steel', lathe([(R - 0.012, H - 0.044), (R + 0.0, H - 0.040), (R + 0.0, H - 0.014), (R - 0.012, H - 0.010)], sg, sharp=40), color='#c4c9cd')
    with k.frame(rot=(0, 22, 0)):
        k.add('metal', box(0.085, 0.022, 0.006, 0.002, 1), at=(0.03, H - 0.027, R + 0.001), color='#aeb4ba')
        k.add('metal', box(0.018, 0.03, 0.009, 0.002, 1), at=(-0.025, H - 0.027, R), color='#8b9197')
        k.add('plastic', box(0.018, 0.034, 0.002).rot(z=8), at=(0.06, H - 0.055, R + 0.003), color='#d9402a')
        k.add('plastic', tube([(0.055, H - 0.026, R + 0.004), (0.062, H - 0.034, R + 0.006), (0.06, H - 0.042, R + 0.004)], 0.0012, 4, smooth=3, caps=None), color='#d9402a')
    rows = ((('NON-COMPLIANT', 1.3), ('LIQUID', 1.0), ('FAILED FORM 7B', 0.6)), (('MIXED FEEDBACK', 1.2), ('DO NOT POUR', 0.9), ('INTO MEETINGS', 0.7)), (('RESIDUAL HOPE', 1.3), ('UNDER 0.1 %', 1.0), ('SEALED 2019', 0.6)))[i % 3]
    r = R - 0.0055
    wd, hh = min(0.30, R * 1.1), H * 0.20
    a = np.linspace(-wd / R / 2, wd / R / 2, 11)
    y = H * 0.50
    band = lambda y0, y1, rr: sheet(np.array([[(math.sin(q) * rr, yy, math.cos(q) * rr) for q in a] for yy in (y0, y1)]))
    k.add('paper', band(y - hh / 2, y + hh * 0.30, r), color='#f4f2ea', uv='box', cull=False, crevice=0)
    k.add('paint', band(y + hh * 0.30, y + hh * 0.5, r), color='#e08a1e', uv='box', cull=False, crevice=0)
    text_round(k, 'QUARANTINE', hh * 0.13, r + 0.0006, at=(0, y + hh * 0.40, 0), color='#ffffff', fit=wd * 0.8)
    yy = y + hh * 0.24
    for t, s in rows:
        yy -= hh * 0.105 * s
        text_round(k, t, hh * 0.125 * s, r + 0.0004, at=(0, yy, 0), color=INK, fit=wd * 0.86)
        yy -= hh * 0.105 * s
    with k.frame(rot=(0, 0, 0)):  # diamond
        s = 0.052
        for q, c, l in ((1.0, INK, 0.0008), (0.86, '#f2c230', 0.0014)):
            g_ = np.array([[(math.sin(x / R) * (r + l), H * 0.79 + yy_, math.cos(x / R) * (r + l)) for x in np.linspace(-(s * q - abs(yy_)) - 1e-4, s * q - abs(yy_) + 1e-4, 5)] for yy_ in np.linspace(-s * q, s * q, 5)])
            k.add('paint', sheet(g_), color=c, uv='box', cull=False, crevice=0)
        text_round(k, '?', 0.05, r + 0.0018, at=(0, H * 0.79, 0), color=INK)


def _drum_fire(k: Kit, R, H, i, first) -> None:
    dirt = grime(k, 0.55, 0.5, mottle=0.35, freq=9, tint=(0.9, 0.9, 0.95))
    yf = H * 0.845
    # shell with burnt, wavy rim; two rows of punched holes that show the fire
    o = k.r(0, 20)
    b = 0.0085
    r = R - 0.004
    ys = [0.0, 0.006, 0.02, H * 0.07, H * 0.13, H * 0.19, H * 0.26, H * 0.335, H * 0.343, H * 0.35, H * 0.357, H * 0.365, H * 0.42, H * 0.475, H * 0.53, H * 0.585, H * 0.635, H * 0.643, H * 0.65, H * 0.657, H * 0.665, H * 0.72, H * 0.775, H * 0.83, H * 0.88, H * 0.93, H - 0.03]
    rs = [R, R + 0.004] + [r] * 5 + [r, r + b * 0.7, r + b, r + b * 0.7, r] + [r] * 4 + [r, r + b * 0.7, r + b, r + b * 0.7, r] + [r] * 6

    def rust(P, N):
        """Scale, streaks and soot: old steel that has been through fire more than once."""
        y_ = (P[:, 1] + k.h / 2) / H
        a_ = np.arctan2(P[:, 0], P[:, 2])
        ns = lambda f1, f2, z: np.array([mnoise.noise(Vector((math.cos(t) * f1 + o, math.sin(t) * f1, q * f2 + z))) for t, q in zip(np.round(a_, 4), np.round(y_, 4))])
        n1, n2 = ns(1.6, 3.2, 0.0), ns(5.0, 3.0, 9.0)
        m = np.clip(0.52 + 0.75 * n1 + 0.45 * n2, 0, 1)[:, None]
        c = (1 - m) * np.array((0.050, 0.021, 0.012)) + m * np.array((0.31, 0.105, 0.032))
        soot = np.clip((y_ - 0.72 - 0.10 * n2) / 0.24, 0, 1)[:, None] ** 0.8
        c = c * (1 - 0.86 * soot) + np.array((0.012, 0.011, 0.011)) * soot
        return c * (0.62 + 0.38 * np.clip(y_ / 0.3, 0, 1))[:, None] * 1.9
    seg = 40
    def shell(off, col, flip=False, c2=None):
        g = lathe([(a + off, y) for a, y in zip(rs, ys)], seg, sharp=50)
        def bend(p):
            t = np.clip((p[:, 1] - H * 0.8) / (H * 0.2), 0, 1)
            a = np.arctan2(p[:, 0], p[:, 2])
            n = np.array([mnoise.noise(Vector((math.cos(q) * 1.6 + o, math.sin(q) * 1.6, 0))) for q in a])
            m = 1 + t * 0.045 * n
            return np.stack([p[:, 0] * m, p[:, 1] + t * (0.035 * n), p[:, 2] * m], 1)
        g = g.deform(bend)
        k.add('concrete' if off == 0 else 'paint', g.flip() if flip else g, color=(1, 1, 1) if off == 0 else col, vcol=rust if off == 0 else c2, cull=off == 0, uv='box' if off == 0 else 'auto')
    shell(0, '#a8643c')

    def hot(P, N):  # inner wall glows toward the coals
        t = np.clip((P[:, 1] + k.h / 2) / H, 0, 1)
        return np.stack([0.5 + 1.6 * np.exp(-((t - 0.8) / 0.1) ** 2), 0.5 + 0.5 * np.exp(-((t - 0.8) / 0.1) ** 2), np.full(len(P), 0.5)], 1)
    shell(-0.003, '#3a2418', True, hot)
    for row, yy in ((0, H * 0.10), (1, H * 0.255), (2, H * 0.745)):
        n = 10
        for q in range(n):
            a = (q + 0.5 * (row % 2)) * 360 / n + k.r(-3, 3)
            rr = 0.0145
            with k.frame(rot=(0, a, 0)):
                k.add('glow', disc(rr, 12, axis='z').move(0, yy, r + 0.0015), color=((0.34, 0.052, 0.0025), (0.26, 0.034, 0.0018), (0.42, 0.076, 0.004))[row], cull=False, crevice=0)
                k.add('paint', lathe([(rr * 1.45, 0.0), (rr * 1.2, 0.0030), (rr * 0.92, 0.0)], 12, sharp=80).rot(x=90).move(0, yy, r + 0.001), color='#3a1d10', uv='box')
    # coals, burning files, flame tongues
    # glowing bed: a crust with cracks of light, coals with ash on their backs and fire in their bellies
    m_, n_ = 9, 26
    bed = np.array([[(math.sin(j * TAU / n_) * r * 0.965 * i / m_, yf - 0.030 + 0.012 * mnoise.noise(Vector((math.sin(j * TAU / n_) * i * 0.7 + o, math.cos(j * TAU / n_) * i * 0.7, 3.0))), math.cos(j * TAU / n_) * r * 0.965 * i / m_) for j in range(n_ + 1)] for i in range(m_ + 1)])
    ember = np.array((0.30, 0.050, 0.0025))       # low on purpose: the exposure of a dark room multiplies it by up to eight

    def crust(P, N):
        c = np.array([abs(mnoise.noise(Vector((p[0] * 15 + o, p[2] * 15, 1.0)))) for p in P])
        f2 = np.array([0.5 + 0.5 * mnoise.noise(Vector((p[0] * 6 + o, p[2] * 6, 7.0))) for p in P])
        q = np.exp(-(c / 0.10) ** 2) * (0.35 + 0.9 * f2) + 0.05
        return np.outer(q, ember) + np.outer(np.clip(q - 0.7, 0, 1), (0.10, 0.10, 0.012))
    g = sheet(bed, sharp=80)
    k.add('glow', g if g.face_normals()[0][:, 1].mean() > 0 else g.flip(), color=(1, 1, 1), vcol=crust, cull=False, crevice=0)
    for q in range(30):
        a, q_ = k.r(0, TAU), math.sqrt(k.r()) * r * 0.86
        s = k.r(0.024, 0.052)
        g = sphere(1, 9, 6).scale(s, s * 0.72, s * 0.85).noise(s * 0.42, 1 / s * 0.7, seed=q).rot(y=k.r(0, 360))
        at_ = (math.cos(a) * q_, yf - 0.020 + k.r(-0.008, 0.014), math.sin(a) * q_)
        if q % 5 == 4:
            k.add('paint', g.shade(sharp=30), at=at_, color='#1a1614', uv='box')
            continue
        heat, y_ = k.r(0.55, 1.15), at_[1] + k.y0

        def coal(P, N, heat=heat, y_=y_, s=s, q=q):
            t = np.clip((P[:, 1] - y_) / (s * 0.62), -1, 1)                    # −1 belly … +1 back
            nz = np.array([mnoise.noise(Vector((p[0] * 60 + q, p[1] * 60, p[2] * 60))) for p in P])
            f3 = np.clip(0.52 - 0.62 * t + 0.55 * nz, 0.0, 1.3) ** 1.7 * heat
            ash = np.clip(t + 0.4 * nz, 0, 1)[:, None] * np.array((0.0070, 0.0046, 0.0034))
            return np.outer(f3, ember) + np.outer(np.clip(f3 - 0.75, 0, 1), (0.10, 0.08, 0.010)) + ash
        k.add('glow', g, at=at_, color=(1, 1, 1), vcol=coal, cull=True, crevice=0)
    for q in range(6):  # pallet wood sticking out
        a = q * 60 * DEG + k.r(-0.4, 0.4)
        p0 = np.array([math.cos(a) * r * 0.35, yf - 0.03, math.sin(a) * r * 0.35])
        a2 = a + k.r(2.2, 3.6)
        p1 = np.array([math.cos(a2) * r * k.r(0.5, 0.86), min(H - 0.012, H * k.r(0.955, 0.99)), math.sin(a2) * r * k.r(0.5, 0.86)])
        k.add('oak', bar(p0, p1, k.r(0.03, 0.05), 0.014, 0.002), color='#5a4636' if q % 2 else '#33271e')
    def scorch(P, N):
        t = np.clip((P[:, 1] - (k.y0 + yf + 0.02)) / 0.05, 0, 1)
        return np.outer(0.10 + 0.9 * t, (1.0, 0.92, 0.8))
    for q, (a, lean, s_) in enumerate(((20, 16, 1.0), (52, 22, 0.9), (205, 19, 1.0), (238, 12, 0.85))):  # folders on their way out
        with k.frame(at=(math.sin(a * DEG) * r * 0.46, yf - 0.03, math.cos(a * DEG) * r * 0.46), rot=(0, a, 0)):
            with k.frame(rot=(lean, 0, k.r(-9, 9))):
                hf = (H - yf + 0.018) * s_
                g = box(0.20 * s_, hf, 0.007, 0.001, 1).subdivide(3).move(y=hf / 2)
                k.add('paper', g, color=('#d9b36a', '#e9e2cc', '#c98f5a', '#d9b36a')[q], vcol=scorch)
                k.add('paper', box(0.07, 0.014, 0.007).move(0.045, hf + 0.004, 0), color=('#d9b36a', '#e9e2cc', '#c98f5a', '#d9b36a')[q])
    text_round(k, 'EXIT INTERVIEWS', 0.045, r + 0.0008, at=(0, H * 0.52, 0), color='#cfc3a8', stencil=True, fit=R * 1.4)


def _drum_table(k: Kit, R, H, i, first) -> None:
    col = k.accent('#c8553c')
    Rd = R - 0.028
    top = 0.030
    foot = 0.05
    for q in range(4):
        a = (45 + 90 * q) * DEG
        k.add('brass', lathe([(0, 0), (0.020, 0), (0.022, 0.003), (0.022, foot * 0.4), (0.014, foot * 0.6), (0.016, foot), (0.016, foot + 0.01)], 16, sharp=40).move(math.cos(a) * Rd * 0.78, 0, math.sin(a) * Rd * 0.78), color='#ffffff')
    with k.frame(at=(0, foot, 0)):
        _drum(k, Rd, H - foot - top, col, None, dents=0.0, seg=44, slot='gloss', bungs=False)
        r = Rd - 0.0035
        h2 = H - foot - top
        text_round(k, 'WE USED TO', 0.05, r + 0.0005, at=(0, h2 * 0.55, 0), color='#f3ead6', fit=Rd * 1.5, slot='gloss')
        text_round(k, 'MAKE THINGS', 0.05, r + 0.0005, at=(0, h2 * 0.46, 0), color='#f3ead6', fit=Rd * 1.5, slot='gloss')
    # oak top with an eased edge, three boards, brass inlay ring
    ys = H - top
    for j in range(3):
        x0, x1 = -R + 0.004 + j * (2 * R - 0.008) / 3, -R + 0.004 + (j + 1) * (2 * R - 0.008) / 3
        rr = R - 0.004
        m = 12
        xs = np.linspace(x0 + 0.0004, x1 - 0.0004, m)
        o = [(x, -math.sqrt(max(0, rr * rr - x * x))) for x in xs] + [(x, math.sqrt(max(0, rr * rr - x * x))) for x in xs[::-1]]
        o = [p for q, p in enumerate(o) if q == 0 or math.hypot(p[0] - o[q - 1][0], p[1] - o[q - 1][1]) > 1e-4]
        k.add('oak', prism(o, top, 0.0022, 2).rot(x=-90), at=(0, ys + top / 2, 0), color=('#ffffff', '#efe4d4', '#fbf3e6')[j], uv='box', grain='z')
    k.add('brass', arc_band(R * 0.60, R * 0.60 + 0.004, 0, 360, 40).rot(x=-90).move(y=H + 0.0005), color='#ffffff', uv='box', cull=False, crevice=0)


# ═════════════════════════════ work lights ═════════════════════════════

HALOGEN = np.array([1.0, 0.70, 0.40])
DAYLIGHT = np.array([0.93, 1.0, 1.06])
SODIUM = np.array([1.0, 0.40, 0.045])


def tripod(k: Kit, yh, R, r, color: Col, slot='paint', yaw=90.0, brace=0.36, foot: Col = C.rubber, hub: Col = '#17191b', shoe_slot='rubber') -> None:
    """Three tubular legs from a hub at height yh, braces to a sliding collar on the pole."""
    yc = yh * brace
    k.add('plastic', lathe([(0.022, yh - 0.045), (0.034, yh - 0.04), (0.034, yh + 0.004), (0.026, yh + 0.012), (0.018, yh + 0.012)], 18, sharp=40), color=hub)
    k.add('plastic', lathe([(0.018, yc - 0.018), (0.027, yc - 0.014), (0.027, yc + 0.012), (0.018, yc + 0.016)], 16, sharp=40), color=hub)
    for i in range(3):
        a = (yaw + 120 * i) * DEG
        d = np.array([math.cos(a), 0, math.sin(a)])
        s = np.array([-math.sin(a), 0, math.cos(a)])
        A, B = d * 0.036 + (0, yh - 0.02, 0), d * R + (0, 0.012, 0)
        k.add(slot, rod(A, B, r, 12), color=color)
        k.add(shoe_slot, lathe([(0, -0.012), (r * 1.45, -0.012), (r * 1.6, -0.006), (r * 1.35, 0.03), (r, 0.032)], 12, sharp=50).align(A - B, B), color=foot)
        for q in (-1, 1):  # hub ears
            k.add('metal', box(0.03, 0.03, 0.003, 0.001, 1).rot(y=-math.degrees(a)).move(*(d * 0.043 + s * q * (r + 0.0025) + (0, yh - 0.021, 0))), color='#8b9197')
        m = A + (B - A) * 0.52
        p0 = d * 0.027 + (0, yc, 0)
        k.add('metal', bar(p0, m, 0.013, 0.004, 0.001, up=tuple(s)), color='#a4a9ae')
        k.add('metal', cyl(0.0045, 2 * r + 0.012, seg=8, axis='z').rot(y=-math.degrees(a)).move(*m), color='#8b9197')


def _knob(k: Kit, at, yaw, r=0.017, color: Col = '#17191b') -> None:
    """Star knob sticking out horizontally toward `yaw`."""
    with k.frame(at=at, rot=(0, yaw, 0)):
        k.add('metal', cyl(0.0042, 0.03, seg=8, axis='z').move(z=0.012), color='#a4a9ae')
        k.add('plastic', prism([(r * (1.0 if i % 2 else 0.78) * math.cos(i * 36 * DEG), r * (1.0 if i % 2 else 0.78) * math.sin(i * 36 * DEG)) for i in range(10)], 0.014, 0.003, 1).move(z=0.031), color=color, uv='box')


def _flood_head(k: Kit, w, h, color: Col, L, tint, body: Col = '#1b1d20') -> None:
    """Halogen flood: finned die-cast shell, folded reflector, quartz tube, glass, wire guard. Centre = pivot, +Z = light."""
    dp = h * 0.62
    rings = [[(x, y, z) for x, y in rrect(a, b, 0.012, 3)] for z, a, b in ((-dp * 0.62, w * 0.52, h * 0.42), (-dp * 0.56, w * 0.60, h * 0.52), (-dp * 0.1, w * 0.93, h * 0.9), (dp * 0.18, w * 0.96, h * 0.96), (dp * 0.22, w, h), (dp * 0.36, w, h))]
    k.add('paint', solid(loft(rings, sharp=35)).drop('pz'), color=body, uv='box')
    k.add('paint', join([prism([(-dp * 0.16, h * 0.42), (-dp * 0.74, h * 0.22), (-dp * 0.74, -h * 0.22), (-dp * 0.16, -h * 0.42)], 0.0026).rot(y=-90).move((i - 4) * w * 0.062)._like(uv=None) for i in range(9)]), color=body, uv='box', crevice=0.8)
    # front frame
    k.add('paint', prism(rrect(w, h, 0.012, 3), 0.012, 0.002, 1, holes=[rrect(w - 0.030, h - 0.030, 0.006, 3)]).move(z=dp * 0.36 + 0.006), color=color, uv='box')
    zi = dp * 0.36 + 0.004
    iw, ih = w - 0.030, h - 0.030
    # reflector: four folded faces that glow, brightest round the tube
    n = 7
    grid = np.array([[[(u - 0.5) * iw * (0.99 - 0.36 * math.sin(math.pi * v) * 0.3), (v - 0.5) * ih, zi - 0.002 - dp * 0.42 * math.sin(math.pi * v) ** 0.7] for u in np.linspace(0, 1, 9)] for v in np.linspace(0, 1, n)])
    R, t = k._stack[-1]

    def heat(P, N):
        q = (P - t) @ R
        r2 = (q[:, 0] / (iw * 0.5)) ** 2 * 0.9 + (q[:, 1] / (ih * 0.5)) ** 2 * 1.3
        return np.outer(0.016 + 1.0 * np.exp(-r2 * 3.4), (1.0, 1.0, 1.0)) * (1 - np.clip(r2, 0, 1)[:, None] * np.array((0.0, 0.18, 0.42)))
    k.add('glow', sheet(grid), color=tuple(np.array(tint) * L), vcol=heat, cull=False, crevice=0)
    for s in (-1, 1):
        k.add('glow', Geo([(s * iw * 0.495, -ih / 2, zi - 0.002), (s * iw * 0.495, ih / 2, zi - 0.002), (s * iw * 0.42, 0, zi - 0.002 - dp * 0.42)], [[0, 1, 2]]), color=tuple(np.array(tint) * L * 0.10), cull=False, crevice=0)
    k.add('glow', plane(iw, ih).move(z=zi - 0.0035 - dp * 0.42), color=tuple(np.array(tint) * L * 0.10), cull=False, crevice=0)
    k.add('glow', cyl(0.0052, iw * 0.66, seg=8, axis='x').move(0, 0, zi - dp * 0.16), color=tuple(np.array(tint) ** 0.6 * L * 3.2), cull=False, crevice=0)
    for s in (-1, 1):
        k.add('gloss', box(0.018, 0.02, 0.022, 0.003, 1), at=(s * iw * 0.40, 0, zi - dp * 0.18), color='#e9e5da')
    k.add('clear', plane(iw, ih).move(z=zi + 0.006), color=(0.02, 0.02, 0.018), cull=False, crevice=0)
    # guard: bent wires
    zg = zi + 0.034
    wires = []
    for i in range(4):
        x = (i - 1.5) * iw * 0.27
        wires.append(tube(fillet([(x, -h / 2 - 0.002, zi - 0.004), (x, -h / 2 + 0.010, zg), (x, h / 2 - 0.010, zg), (x, h / 2 + 0.002, zi - 0.004)], 0.016, 3), 0.0021, 6, smooth=0)._like(uv=None))
    for i in range(3):
        y = (i - 1) * ih * 0.32
        wires.append(rod((-iw * 0.46, y, zg - 0.0035), (iw * 0.46, y, zg - 0.0035), 0.0019, 6)._like(uv=None))
    k.add('chrome', join(wires), color='#c4c9cd', uv='box', crevice=0.2)
    # terminal pod and handle
    k.add('paint', box(w * 0.34, 0.034, dp * 0.4, 0.006, 2), at=(0, -h * 0.40, -dp * 0.52), color=body)
    k.add('plastic', cyl(0.009, 0.02, seg=10).move(w * 0.1, -h * 0.40 - 0.022, -dp * 0.52), color='#26292d')


@kind('workLight', budget=12000)
def work_light(k: Kit) -> None:
    """Throws its light toward +Z. Stands on three legs: the box corners stay empty.
    0 twin halogen flood on a yellow tripod, coiled lead (104, 103, 102) · colour = tripod and frames
    1 slim LED slab on a black tripod, neutral white (106, 107, 108) · colour = lamp frame
    2 enamel dome with a big caged bulb on a walnut and brass tripod (102, 101, 108) · colour = dome
    3 sodium 'cannon' on a ballast trolley, deep amber (104, 103) · colour = steelwork"""
    k.gap = 0.21  # tripods leave the rear corners of the box free
    with k.frame(at=(0, k.y0, 0)):
        [_wl_halogen, _wl_led, _wl_dome, _wl_sodium][k.v % 4](k)


def _wl_halogen(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent(SAFETY_Y)
    R = min(w / 2 / math.cos(30 * DEG), d / 2) - 0.012
    yh = h * 0.40
    tripod(k, yh, R, 0.0125, col, yaw=90)
    yb = h - 0.205
    k.add('paint', cyl(0.0165, yh * 0.95 + 0.10 - yh * 0.18, seg=16).move(y=(yh * 0.95 + 0.10 + yh * 0.18) / 2 + 0.06), color=col)
    yt = yh * 1.0 + 0.16
    k.add('plastic', lathe([(0.0165, yt - 0.05), (0.024, yt - 0.045), (0.024, yt - 0.01), (0.0145, yt - 0.004)], 16, sharp=40), color='#17191b')
    _knob(k, (0, yt - 0.028, 0.022), 35)
    _knob(k, (0, yh - 0.02, 0.03), 200)
    k.add('chrome', cyl(0.0125, yb - yt + 0.02, seg=14).move(y=(yb + yt) / 2), color='#b8bec4')
    # crossbar with T-socket and carrying handle
    W = w * 0.80
    k.add('metal', prism([(0.022 * math.cos(i * 60 * DEG), 0.022 * math.sin(i * 60 * DEG)) for i in range(6)], 0.05, 0.003, 1).rot(x=90).move(y=yb - 0.012), color='#33383d', uv='box')
    k.add('paint', hw.rhs((-W / 2, yb + 0.012, 0), (W / 2, yb + 0.012, 0), 0.026, 0.026, 0.004), color=col)
    hwid, hh = min(0.235, W * 0.44), 0.165
    for s in (-1, 1):
        x = s * (W / 2 - hwid * 0.42)
        tiltx, yaw = (14 if s < 0 else 9), (-9 if s < 0 else 17)
        with k.frame(at=(x, yb + 0.036 + hh * 0.52, 0.0), rot=(0, yaw, 0)):
            # U bracket
            u = hwid / 2 + 0.012
            k.add('metal', sweep(rrect(0.024, 0.004, 0.001, 1), fillet([(-u, 0.012, 0), (-u, -hh * 0.52 - 0.008, 0), (u, -hh * 0.52 - 0.008, 0), (u, 0.012, 0)], 0.018, 4), up=(0, 0, 1)), color='#33383d')
            for q in (-1, 1):
                k.add('plastic', cyl(0.017, 0.013, seg=12, bevel=0.002, axis='x').move(q * (u + 0.008), 0, 0), color='#17191b')
            with k.frame(rot=(tiltx, 0, 0)):
                _flood_head(k, hwid, hh, col, 34.0, HALOGEN)
        # lead from the pod down to the pole
        k.add('rubber', tube([(x + 0.024, yb + 0.042 + hh * 0.05, -0.055), (x * 0.9, yb - 0.02, -0.05), (x * 0.4, yb - 0.10, -0.035), (0.0, yb - 0.16, -0.022)], 0.0045, 7, smooth=5), color=C.rubber, uv='box')
    k.add('plastic', cyl(0.0205, 0.018, seg=12).move(0, yb - 0.17, -0.004), color='#17191b')
    # cable: down the pole, hung in loops on a hook, plug on the floor
    yk = yh + 0.055
    k.add('rubber', tube([(0, yb - 0.16, -0.022), (0.004, (yb + yt) / 2, -0.020), (0.0, yt - 0.02, -0.031), (0.012, yk + 0.02, -0.034)], 0.0052, 7, smooth=6), color=C.rubber, uv='box')
    k.add('metal', tube(fillet([(0.0, yk, -0.016), (0.0, yk, -0.075), (0.0, yk + 0.03, -0.075)], 0.012, 3), 0.004, 7, smooth=0), color='#a4a9ae')
    loops = []
    for q in range(4):
        for t in np.arange(0, 1, 0.125):
            a = 90 * DEG - t * TAU
            loops.append(((0.068 + 0.004 * (q % 3)) * math.cos(a) + 0.003 * math.sin(q * 3), yk - 0.105 + (0.112 + 0.006 * (q % 2)) * math.sin(a), -0.036 - 0.0085 * (q + t)))
    cord(k, [(0.012, yk + 0.02, -0.034)] + loops + [(0.04, yk - 0.02, -0.075), (0.085, yk - 0.20, -0.09), (0.10, 0.16, -0.12), (0.115, 0.012, -0.13), (0.06, 0.0065, -0.155), (-0.02, 0.0065, -0.135)], 0.0052, C.rubber, 'rubber', 3, 7)
    with k.frame(at=(-0.02, 0.018, -0.135), rot=(0, 258, 0)):
        k.add('rubber', solid(loft([[(x, y, z) for x, y in rrect(a, b, 0.006, 3)] for z, a, b in ((0, 0.012, 0.012), (0.012, 0.024, 0.024), (0.034, 0.034, 0.030), (0.040, 0.034, 0.030))], sharp=50)), color='#d9641f', uv='box')
        for q in (-1, 1):
            k.add('brass', box(0.0022, 0.0065, 0.018).move(q * 0.0065, 0, 0.048), color='#ffffff')
    with k.frame(at=(0.0, yt + 0.24, 0.013)):
        tag(k, 0.07, 0.092, ['DO NOT LOOK', 'DIRECTLY AT', 'THE BUDGET'], 0.0072, head='#1b1d20', title='CAUTION', bg='#f0c23a', string=0.03)


def _wl_led(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#f0a020')
    blk = '#1f2226'
    R = min(w / 2 / math.cos(30 * DEG), d / 2) - 0.012
    yh = h * 0.36
    tripod(k, yh, R, 0.011, blk, yaw=90, brace=0.40)
    lh, lw = min(0.40, h * 0.23), min(0.56, w * 0.82)
    yb = h - lh - 0.012
    k.add('metal', cyl(0.015, yh + 0.12 - yh * 0.3, seg=16).move(y=(yh * 1.3 + 0.12) / 2), color='#3a3f45')
    yt = yh + 0.12
    k.add('plastic', lathe([(0.015, yt - 0.04), (0.022, yt - 0.036), (0.022, yt), (0.012, yt + 0.004)], 16, sharp=40), color=blk)
    k.add('plastic', solid(loft([[(x, y, z) for x, y in rrect(a, b, 0.004, 2)] for z, a, b in ((0, 0.016, 0.03), (0.03, 0.012, 0.05))], sharp=50)), at=(0, yt - 0.018, 0.018), color=col, uv='box')
    k.add('metal', cyl(0.0115, yb - yt + 0.03, seg=14).move(y=(yb + yt) / 2), color='#8b9197')
    # yoke: folded strap with friction discs
    u = lw / 2 + 0.014
    yc = yb + lh / 2 + 0.004
    k.add('paint', sweep(rrect(0.032, 0.0045, 0.001, 1), fillet([(-u, yc + 0.02, 0), (-u, yb - 0.012, 0), (u, yb - 0.012, 0), (u, yc + 0.02, 0)], 0.03, 5), up=(0, 0, 1)), color=blk)
    k.add('plastic', cyl(0.028, 0.03, seg=18, bevel=0.003).move(y=yb - 0.028), color=blk)
    for s in (-1, 1):
        k.add('plastic', cyl(0.021, 0.014, seg=16, bevel=0.0025, axis='x').move(s * (u + 0.0085), yc, 0), color='#33383d')
    with k.frame(at=(0, yc, 0.0), rot=(11, 0, 0)):
        t = 0.034
        # slab with corner bumpers, cooling fins behind
        k.add('paint', prism(rrect(lw, lh, 0.016, 4), t, 0.004, 2, holes=[]).move(z=-0.006), color=col, uv='box')
        for sx in (-1, 1):
            for sy in (-1, 1):
                k.add('rubber', box(0.052, 0.052, t + 0.014, 0.010, 2), at=(sx * (lw / 2 - 0.019), sy * (lh / 2 - 0.019), -0.006), color=blk)
        k.add('paint', join([box(0.0035, lh * 0.74, 0.02).drop('pz').move((i - 11) * lw * 0.034, 0, -0.033)._like(uv=None) for i in range(23)]), color='#2b2f34', uv='box', crevice=0.8)
        F = t / 2 - 0.006
        gw, gh = lw - 0.075, lh - 0.075
        k.add('gloss', prism(rrect(gw + 0.018, gh + 0.018, 0.008, 3), 0.0012).drop('nz').move(z=F + 0.0006), color='#0b0c0e', uv='box')
        # emitter: bright field with the raster of the diodes
        nx, ny = max(6, round(gw / 0.036)), max(4, round(gh / 0.036))
        k.add('glow', plane(gw, gh).move(z=F + 0.0016), color=tuple(DAYLIGHT * 0.62), cull=False, crevice=0)
        dots = [plane(gw / nx * 0.46, gh / ny * 0.46).rot(z=45).move((i + 0.5) * gw / nx - gw / 2, (j + 0.5) * gh / ny - gh / 2, F + 0.0022)._like(uv=None) for i in range(nx) for j in range(ny)]
        k.add('glow', join(dots), color=tuple(DAYLIGHT * 42.0), cull=False, crevice=0)
        k.add('clear', plane(gw + 0.016, gh + 0.016).move(z=F + 0.0036), color=(0.03, 0.03, 0.03), cull=False, crevice=0)
        text(k, 'BRUTAL HONESTY 5000', 0.0125, at=(0, -lh / 2 + 0.021, F), color=INK, seg=2, fit=lw - 0.13)
        # battery on the back with a charge bar
        k.add('plastic', box(0.16, 0.10, 0.05, 0.007, 2), at=(0, -lh * 0.12, -0.062), color='#2b2f34')
        for i in range(4):
            k.add('glow', plane(0.014, 0.0055).rot(y=180).move((i - 1.5) * 0.02, -lh * 0.12 + 0.03, -0.0876), color=GREEN if i > 1 else (0.05, 0.08, 0.06), cull=False, crevice=0)
        k.add('plastic', tube(fillet([(-0.10, lh / 2 - 0.004, -0.012), (-0.10, lh / 2 + 0.0, -0.05), (0.10, lh / 2 + 0.0, -0.05), (0.10, lh / 2 - 0.004, -0.012)], 0.02, 4), 0.0075, 8, smooth=0), color=blk, uv='box')
    with k.frame(at=(0, yh * 0.72, 0.0)):  # canvas ballast bag between the legs
        k.add('fabric', tube([(0, -0.02, 0.012), (0, -0.09, 0.03)], 0.004, 6, smooth=0), color='#2b2f34')
        k.add('fabric', solid(loft([[(x, y, z) for x, z in ellipse(a, b, 16)] for y, a, b in ((-0.30, 0.10, 0.07), (-0.285, 0.15, 0.115), (-0.22, 0.165, 0.13), (-0.14, 0.13, 0.10), (-0.095, 0.05, 0.04), (-0.08, 0.055, 0.045))], sharp=80)), color='#c8501f', uv='box')
        with k.frame(at=(0, -0.205, 0.0655), rot=(6, 0, 0)):
            lines(k, [('BALLAST', 1.0), ('(OLD MEMOS)', 0.7)], 0.0135, (0, 0, 0.0008), '#f3ead6', fit=0.10, slot='paint')


def _wl_dome(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#2a7c78')
    R = min(w / 2 / math.cos(30 * DEG), d / 2) - 0.018
    yh = h * 0.60
    # timber legs, tapered, with brass shoes and a brass spreader ring
    for i in range(3):
        a = (90 + 120 * i) * DEG
        dv = np.array([math.cos(a), 0, math.sin(a)])
        A, B = dv * 0.035 + (0, yh, 0), dv * R + (0, 0.045, 0)
        L = float(np.linalg.norm(A - B))
        g = solid(loft([[(x, y * L, z) for x, z in rrect(ww, tt, min(ww, tt) * 0.32, 3)] for y, ww, tt in ((0, 0.022, 0.026), (0.3, 0.029, 0.033), (0.62, 0.031, 0.036), (1.0, 0.024, 0.030))], sharp=50))
        k.add('walnut', g.rot(y=-math.degrees(a) + 90).align(A - B, B), color='#ffffff', uv='box', grain='y')
        u = (A - B) / L
        k.add('brass', lathe([(0, -0.044), (0.010, -0.044), (0.012, -0.036), (0.0175, 0.022), (0.016, 0.026), (0, 0.026)], 14, sharp=40).align(u, B), color='#ffffff')
        m = B + (A - B) * 0.36
        k.add('brass', rod((0, m[1] + 0.02, 0) + dv * 0.02, m, 0.0045, 8), color='#ffffff')
        k.add('brass', cyl(0.007, 0.036, seg=10, axis='x').rot(y=-math.degrees(a) + 90).move(*(A + B * 0 + (0, -0.012, 0))), color='#ffffff')
        if i == 0:
            ym = m[1] + 0.02
    k.add('brass', lathe([(0, ym - 0.012), (0.018, ym - 0.012), (0.022, ym - 0.004), (0.022, ym + 0.004), (0.018, ym + 0.012), (0, ym + 0.012)], 16, sharp=40), color='#ffffff')
    k.add('brass', lathe([(0, yh - 0.035), (0.03, yh - 0.035), (0.05, yh - 0.02), (0.052, yh + 0.012), (0.044, yh + 0.022), (0.02, yh + 0.026), (0.016, yh + 0.06), (0.0125, yh + 0.062)], 24, sharp=40), color='#ffffff')
    # brass column with a tilting stirrup
    Rd = min(0.215, w * 0.31)
    yc = h - Rd * 1.08
    k.add('brass', cyl(0.0125, yc - 0.27 * 0.5 - yh, seg=16).move(y=(yc - 0.135 + yh) / 2 + 0.02), color='#ffffff')
    _knob(k, (0, yh + 0.045, 0.016), 60, 0.015, '#3a2418')
    tl = 24
    zc = -0.03
    u = Rd * 0.62
    p = [(-u, yc, zc)] + [(-u * math.cos(a * DEG), yc - 0.20 * math.sin(a * DEG) - 0.0, zc + 0.03 * math.sin(a * DEG)) for a in (30, 60, 90, 120, 150)] + [(u, yc, zc)]
    k.add('brass', sweep(rrect(0.018, 0.0055, 0.0015, 1), catmull(p, 3), up=(0, 0, 1)), color='#ffffff')
    k.add('brass', cyl(0.019, 0.03, seg=16, bevel=0.002).move(0, yc - 0.205, zc + 0.03), color='#ffffff')
    k.add('brass', cyl(0.0125, 0.03, seg=14).move(0, yc - 0.225, 0.0), color='#ffffff')
    with k.frame(at=(0, yc, zc), rot=(90 - 8 + tl * 0, 0, 0)):  # local +Y now points toward +Z: the dome opens along it
        out = [(0.032, -0.155), (0.04, -0.15), (0.044, -0.10), (0.06, -0.075), (Rd * 0.52, -0.052), (Rd * 0.80, -0.012), (Rd * 0.95, 0.045), (Rd * 0.995, 0.095), (Rd, 0.118), (Rd * 1.012, 0.122), (Rd * 1.012, 0.128), (Rd * 0.99, 0.130)]
        k.add('gloss', lathe(out, 40, sharp=50), color=col)
        inn = [(Rd * 0.99, 0.130), (Rd * 0.975, 0.095), (Rd * 0.93, 0.05), (Rd * 0.78, -0.004), (Rd * 0.5, -0.044), (0.05, -0.066), (0, -0.068)]
        tint = np.array([1.0, 0.72, 0.42])
        L0 = 1.25
        Rm, tt = k._stack[-1]

        def inner(P, N):
            q = (P - tt) @ Rm
            r_ = np.hypot(q[:, 0], q[:, 2]) / Rd
            return 0.10 + 1.25 * np.exp(-(r_ / 0.30) ** 2)
        k.add('glow', lathe(inn, 40, sharp=80), color=tuple(tint * L0), vcol=inner, cull=False, crevice=0)
        k.add('gloss', lathe([(0, -0.172), (0.022, -0.17), (0.03, -0.16), (0.032, -0.154)], 20, sharp=60), color='#1a1412')
        for i in range(10):
            a = i * TAU / 10
            k.add('plastic', prism(rrect(0.006, 0.026, 0.003, 2), 0.0004).drop('nz px nx py ny').move(z=0.0425).rot(y=math.degrees(a)).move(0, -0.128, 0), color='#080808', cull=False, crevice=0, uv='box')
        # globe bulb with a spiral filament, wire cage over the mouth
        k.add('brass', cyl(0.019, 0.05, seg=16).move(y=-0.05), color='#ffffff')
        k.add('clear', lathe([(0.017, -0.03), (0.02, -0.01), (0.036, 0.018), (0.048, 0.05), (0.045, 0.078), (0.028, 0.098), (0, 0.104)], 24, sharp=80), color=(0.10, 0.08, 0.05), cull=False, crevice=0)
        fil = [(0.018 * math.cos(t * 2.0) * (0.6 + 0.4 * math.sin(t * 0.7)), 0.022 + 0.0085 * t * 0.62, 0.018 * math.sin(t * 2.0) * (0.6 + 0.4 * math.sin(t * 0.7))) for t in np.linspace(0, 9.5, 26)]
        k.add('glow', tube(fil, 0.0024, 5, smooth=0), color=tuple(tint ** 0.6 * 85.0), cull=False, crevice=0)
        k.add('glow', sphere(0.024, 12, 8).scale(1, 1.25, 1).move(0, 0.048, 0), color=tuple(tint * 26.0), cull=False, crevice=0)
        wires = []
        for q, (rr, yy) in enumerate(((0.99, 0.128), (0.70, 0.150), (0.40, 0.164), (0.12, 0.170))):
            wires.append(torus(Rd * rr, 0.0022, 36 if q < 2 else 20, 6).move(y=yy)._like(uv=None))
        for i in range(8):
            a = i * TAU / 8
            c_, s_ = math.cos(a), math.sin(a)
            wires.append(tube(catmull([(Rd * 0.99 * c_, 0.128, Rd * 0.99 * s_), (Rd * 0.70 * c_, 0.151, Rd * 0.70 * s_), (Rd * 0.40 * c_, 0.165, Rd * 0.40 * s_), (Rd * 0.12 * c_, 0.171, Rd * 0.12 * s_)], 3), 0.0018, 6, smooth=0, caps=None)._like(uv=None))
        k.add('brass', join(wires), color='#ffffff', uv='box', crevice=0.2)
        for s in (-1, 1):
            k.add('brass', cyl(0.013, 0.03, seg=14, bevel=0.002, axis='x').move(s * (u - 0.006), 0, 0), color='#ffffff')
    # cloth cord down one leg
    a = 210 * DEG
    dv = np.array([math.cos(a), 0, math.sin(a)])
    cord(k, [(0, yc - 0.02, zc - 0.17), (0.0, yc - 0.12, zc - 0.17), (-0.03, yh + 0.12, -0.10), *(tuple(dv * (0.03 + (R - 0.03) * t) + (0.016, yh * (1 - t) + 0.03 + 0.012 * t, -0.018)) for t in (0.06, 0.4, 0.8)), tuple(dv * R * 0.98 + (0.03, 0.0062, 0.02)), (-0.12, 0.0062, -0.10), (0.0, 0.0062, -0.155), (0.09, 0.0062, -0.12), (0.02, 0.0062, -0.06), (-0.05, 0.0062, -0.13)], 0.0042, '#b8a88a', 'fabric', 6, 7)


def _wl_sodium(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#3a4a3f')
    dirt = grime(k, 0.6, 0.9, mottle=0.15)
    # trolley: welded angle base with two rubber wheels at the back, ballast box as counterweight
    B, D = w - 0.012, d - 0.03
    rw = 0.075
    for s in (-1, 1):
        k.add('paint', hw.rhs((s * (B / 2 - 0.075), rw, -D / 2 + 0.05), (s * (B / 2 - 0.075), 0.045, D / 2 - 0.015), 0.04, 0.04, 0.004), color=col, vcol=dirt)
        with k.frame(at=(s * (B / 2 - 0.022), rw, -D / 2 + rw + 0.002), rot=(0, 0, -90 * s)):
            k.add('rubber', lathe([(rw * 0.62, -0.018), (rw * 0.92, -0.018), (rw, -0.008), (rw, 0.008), (rw * 0.92, 0.018), (rw * 0.62, 0.018)], 28, sharp=40), color='#1b1c1e')
            k.add('paint', lathe([(rw * 0.63, 0.017), (rw * 0.56, 0.004), (rw * 0.26, 0.004), (rw * 0.2, 0.016), (0, 0.016)], 24, sharp=40), color='#b9b4a6')
            k.add('paint', lathe([(0, -0.012), (rw * 0.24, -0.012), (rw * 0.28, -0.006), (rw * 0.58, -0.006), (rw * 0.63, -0.017)], 24, sharp=40), color='#8f8b80')
            k.add('metal', bolt_geo(0.008, 0.008).rot(x=-90).move(y=0.016), color='#8b9197', uv='box')
        k.add('rubber', cyl(0.024, 0.026, seg=14, bevel=0.003).move(s * (B / 2 - 0.075), 0.013, D / 2 - 0.04), color=C.rubber)
    k.add('metal', rod((-B / 2 + 0.03, rw, -D / 2 + rw), (B / 2 - 0.03, rw, -D / 2 + rw), 0.008, 10), color='#8b9197')
    k.add('paint', hw.rhs((-B / 2 + 0.075, 0.05, D / 2 - 0.10), (B / 2 - 0.075, 0.05, D / 2 - 0.10), 0.04, 0.04, 0.004), color=col, vcol=dirt)
    bw, bh, bd = B * 0.52, 0.24, D * 0.42
    with k.frame(at=(0, rw + 0.03, -0.02)):
        k.add('paint', box(B - 0.12, 0.008, bd + 0.05, 0.001, 1), at=(0, 0, 0), color=col)
        k.add('paint', box(bw, bh, bd, 0.006, 2), at=(0, bh / 2 + 0.004, 0), color='#7b8187', vcol=dirt)
        with k.frame(at=(0, bh / 2 + 0.004, bd / 2)):
            for i in range(4):
                y = (1.5 - i) * 0.016 - 0.04
                k.add('paint', Geo([(-bw * 0.36, y + 0.005, 0), (bw * 0.36, y + 0.005, 0), (bw * 0.35, y - 0.005, 0.007), (-bw * 0.35, y - 0.005, 0.007)], [[3, 2, 1, 0]]), color='#7b8187', uv='box', cull=False)
                dark(k, bw * 0.7, 0.0045, (0, y - 0.0065, 0.0004))
            plate(k, bw * 0.62, 0.05, [('BALLAST', 1.3), 'HUMS IN B FLAT'], 0.0095, at=(-bw * 0.10, bh * 0.28, 0))
            with k.frame(at=(bw * 0.36, bh * 0.28, 0)):
                k.add('plastic', box(0.024, 0.036, 0.01, 0.002, 1).drop('nz'), at=(0, 0, 0.005), color='#17191b')
                k.add('plastic', box(0.012, 0.018, 0.008, 0.002, 1), at=(0, 0.004, 0.011), rot=(-14, 0, 0), color=SAFETY_R)
    # mast: two uprights with rungs, tube handle
    ym = h - 0.27
    zb = -0.02 - bd / 2 - 0.03
    for s in (-1, 1):
        k.add('paint', hw.rhs((s * 0.085, rw, zb), (s * 0.085, ym, zb), 0.03, 0.03, 0.004), color=col, vcol=dirt)
    for y in (0.45, 0.72, 0.99, 1.26):
        if y < ym - 0.08:
            k.add('paint', rod((-0.085, y, zb), (0.085, y, zb), 0.008, 8), color=col)
    k.add('paint', box(0.22, 0.06, 0.022, 0.004, 1), at=(0, ym - 0.02, zb - 0.006), color=col)   # clear of the bowl
    # lamp: spun reflector bowl, ribbed gear housing behind
    Rl = min(0.262, w * 0.385)
    yl = h - Rl - 0.006
    zl = zb + 0.10
    for s in (-1, 1):
        k.add('paint', bar((s * 0.10, ym - 0.03, zb), (s * (Rl * 0.66), yl, zl - 0.09), 0.034, 0.008, 0.002, up=(s, 0, 0.4)), color=col)
    with k.frame(at=(0, yl, zl), rot=(90 + 9, 0, 0)):
        out = [(0.0, -0.235), (0.055, -0.235), (0.066, -0.226), (0.07, -0.12), (0.085, -0.112), (0.09, -0.098), (Rl * 0.52, -0.075), (Rl * 0.78, -0.03), (Rl * 0.93, 0.03), (Rl * 0.985, 0.095), (Rl, 0.125), (Rl + 0.008, 0.13), (Rl + 0.008, 0.142), (Rl - 0.004, 0.146)]
        k.add('metal', lathe(out, 44, sharp=40), color='#b4b9bb')
        for i in range(16):
            k.add('metal', box(0.0035, 0.085, 0.022).drop('nz').move(0, -0.17, 0.077).rot(y=i * 22.5), color='#8b9197')
        inn = [(Rl - 0.004, 0.146), (Rl * 0.965, 0.09), (Rl * 0.90, 0.032), (Rl * 0.74, -0.022), (Rl * 0.5, -0.058), (0.06, -0.075), (0, -0.076)]
        Rm, tt = k._stack[-1]

        def inner(P, N):
            q = (P - tt) @ Rm
            r_ = np.hypot(q[:, 0], q[:, 2]) / Rl
            return 0.22 + 0.95 * np.exp(-((r_ - 0.18) / 0.36) ** 2)
        k.add('glow', lathe(inn, 44, sharp=80), color=tuple(SODIUM * 3.2), vcol=inner, cull=False, crevice=0)
        k.add('glow', cyl(0.021, 0.04, seg=16).move(y=-0.055), color=tuple(np.array([1.0, 0.62, 0.22]) * 3.2), cull=False, crevice=0)   # porcelain socket, lit through and through
        k.add('glow', lathe([(0.016, -0.034), (0.027, -0.015), (0.030, 0.03), (0.027, 0.085), (0.014, 0.105), (0, 0.108)], 18, sharp=80), color=tuple(np.array([1.0, 0.52, 0.12]) * 42.0), cull=False, crevice=0)
        k.add('clear', disc(Rl * 0.985, 40).move(y=0.135), color=(0.035, 0.03, 0.02), cull=False, crevice=0)
        k.add('rubber', torus(Rl * 0.985, 0.0055, 44, 6).move(y=0.140), color='#26292b')
        for i in range(4):
            a = i * 90 + 45
            k.add('chrome', box(0.018, 0.034, 0.008, 0.002, 1).move(0, 0.135, Rl + 0.010).rot(y=a), color='#b4b9bd')
        for s in (-1, 1):
            k.add('metal', cyl(0.016, 0.024, seg=12, axis='x').move(s * Rl * 0.70, -0.06, 0), color='#8b9197')
    k.add('rubber', tube([(0, yl - 0.02, zl - 0.235), (0.0, yl - 0.10, zl - 0.25), (0.05, ym - 0.12, zb - 0.026), (0.052, 0.8, zb - 0.022), (0.05, 0.36, zb - 0.02), (0.06, rw + 0.14, zb + 0.02)], 0.0085, 8, smooth=6), color=C.rubber, uv='box')


# ═════════════════════════════ fans ═════════════════════════════

def _blades(k: Kit, n, r0, r1, chord, pitch, color: Col, slot='paint', z=0.0, spin=0.0, tip=1.0, camber=0.10, skew=0.35, t=0.0022, m=6, round_=0.0) -> None:
    """Fan rotor in the XY plane: twisted, cambered blades of real thickness."""
    gs = []
    for b in range(n):
        g = []
        us = [i / m for i in range(m + 1)] if not round_ else list(np.linspace(0, 1 - round_, m - 3)) + [1 - round_ * (1 - q) for q in (0.36, 0.64, 0.84, 0.95, 1.0)]
        for u in us:
            r = r0 + (r1 - r0) * u
            c = chord * (0.62 + 0.38 * math.sin(math.pi * min(1, 0.25 + u * 0.72))) * (tip if u > 0.99 and not round_ else 1)
            if round_ and u > 1 - round_:  # broad, rounded paddle
                c *= max(0.12, math.sqrt(max(0.0, 1 - ((u - 1 + round_) / round_) ** 2.4)))
            pt = (pitch * (1.35 - 0.6 * u)) * DEG
            row = []
            for j in range(7):
                v = j / 6 - 0.5
                along = c * v + skew * chord * u * u
                lift = camber * c * (1 - 4 * v * v)
                a = along / r
                row.append((r * math.sin(a), r * math.cos(a), along * 0 + c * v * math.sin(pt) + lift * math.cos(pt)))
            g.append(row)
        s = sheet(np.array(g), sharp=60)._like(uv=None)
        gs.append(s.rot(z=spin + 360 * b / n))
    front = join(gs)
    front = front if front.face_normals()[0][:, 2].mean() > 0 else front.flip()
    k.add(slot, front.move(z=z + t / 2), color=color, uv='box', cull=False)
    k.add(slot, front.flip().move(z=z - t / 2), color=color, uv='box', cull=False)


def _guard(k: Kit, R, z, dome, rings, spokes, r=0.0018, color: Col = '#c4c9cd', slot='chrome', hub=0.0, curl=0.0, seg=40, start=0.2) -> None:
    """Wire grille: concentric rings on a shallow dome plus radial wires (`curl` bends them), +Z side."""
    f = lambda rr: z + dome * (1 - (rr / R) ** 2)
    gs = [torus(R * q, r, max(14, int(seg * (0.45 + 0.55 * q)) // 2 * 2), 5).rot(x=90).move(z=f(R * q)) for q in np.linspace(start, 1.0, rings)]
    for i in range(spokes):
        a0 = i * TAU / spokes
        pts = [(rr * math.cos(a0 + curl * (rr / R)), rr * math.sin(a0 + curl * (rr / R)), f(rr) + (r * 1.6 if dome >= 0 else -r * 1.6)) for rr in np.linspace(max(hub, R * start * 0.5), R, 7 if curl or abs(dome) > 0.01 else 2)]
        gs.append(tube(pts, r * 1.05, 5, smooth=0, caps=None))
    k.add(slot, join([g._like(uv=None) for g in gs]), color=color, uv='box', crevice=0.2)


@kind('floorFan', budget=15000)
def floor_fan(k: Kit) -> None:
    """Blows toward +Z.
    0 industrial drum fan on a wheeled cradle (103, 104, 106) · colour = drum
    1 streamlined fan of the 1950s: chrome cage, brass blades, enamel foot (105, 101, 109) · colour = foot and motor
    2 quiet white air circulator, square, birch legs (108, 102, 110) · colour = shell
    3 flood dryer: moulded snail blower, stackable (104, 107) · colour = shell"""
    with k.frame(at=(0, k.y0, 0)):
        [_fan_drum, _fan_retro, _fan_box, _fan_snail][k.v % 4](k)


def _fan_drum(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent(SAFETY_Y)
    blk = '#1d2023'
    R = min(w / 2 - 0.041, (h - 0.075) / 2)
    yc = h - R - 0.012
    D = min(d - 0.10, R * 0.74)
    with k.frame(at=(0, yc, 0.0), rot=(-7, 0, 0)):
        # drum: rolled sheet with beaded rims
        z0, z1 = -D / 2, D / 2
        prof = [(R - 0.006, z0), (R, z0 + 0.003), (R, z0 + 0.012), (R - 0.006, z0 + 0.018), (R - 0.006, z0 + D * 0.32), (R - 0.001, z0 + D * 0.36), (R - 0.001, z0 + D * 0.40), (R - 0.006, z0 + D * 0.44), (R - 0.006, z1 - 0.018), (R, z1 - 0.012), (R, z1 - 0.003), (R - 0.006, z1)]
        k.add('paint', lathe(prof, 48, sharp=50).rot(x=90), color=col, uv='box', vcol=grime(k, 0.75, 0.5, mottle=0.08))
        k.add('paint', lathe([(R - 0.006, z1), (R - 0.0085, z1 - 0.01), (R - 0.0085, z0 + 0.01), (R - 0.006, z0)], 48, sharp=50).rot(x=90), color='#33383d', uv='box')
        # motor on three struts
        rm = R * 0.24
        k.add('paint', lathe([(0, -0.07), (rm * 0.7, -0.07), (rm, -0.055), (rm, 0.045), (rm * 0.8, 0.055), (0, 0.055)], 26, sharp=40).rot(x=90).move(z=-D * 0.17), color=blk, uv='box')
        for i in range(3):
            a = (90 + i * 120) * DEG
            k.add('paint', bar((math.cos(a) * rm * 0.9, math.sin(a) * rm * 0.9, -D * 0.2), (math.cos(a) * (R - 0.01), math.sin(a) * (R - 0.01), -D * 0.2), 0.034, 0.008, 0.002, up=(0, 0, 1)), color=blk)
        _blades(k, 3, rm * 0.75, R * 0.93, R * 0.62, 30, '#a9aeb2', 'metal', z=D * 0.10, spin=22, skew=0.28)
        k.add('metal', lathe([(0, -0.03), (rm * 0.86, -0.03), (rm * 0.86, 0.02), (rm * 0.6, 0.03), (0, 0.032)], 20, sharp=40).rot(x=90).move(z=D * 0.10), color='#6e747a', uv='box')
        _guard(k, R - 0.006, z1 - 0.008, 0.022, 11, 9, 0.0021, '#33383d', 'paint', start=0.2)
        _guard(k, R - 0.006, z0 + 0.008, -0.004, 7, 6, 0.0024, '#33383d', 'paint', start=0.3)
        # badge in the middle of the grille
        k.add('paint', lathe([(0, 0), (R * 0.2, 0), (R * 0.2, 0.005), (R * 0.18, 0.008), (0, 0.008)], 24, sharp=40).rot(x=90).move(z=z1 + 0.0145), color=col, uv='box')
        lines(k, [('BIG', 1.0), ('FAN', 1.0), ('OF YOURS', 0.42)], R * 0.072, (0, 0, z1 + 0.0225), INK, fit=R * 0.32, gap=1.45)
        for s in (-1, 1):  # trunnions
            k.add('metal', cyl(0.026, 0.012, seg=16, axis='x').move(s * (R + 0.004), 0, 0), color='#8b9197')
        # rear switch box and lead
        k.add('plastic', box(0.09, 0.06, 0.04, 0.005, 2), at=(R * 0.50, R * 0.62, z0 - 0.004), color=blk)
        k.add('plastic', cyl(0.014, 0.012, 0.011, seg=12, axis='z').rot(x=180).move(R * 0.50, R * 0.62, z0 - 0.03), color=col)
    # cradle: tube frame with wheels at the back, rubber feet in front
    tr = 0.0135
    xs = R + 0.018
    zf, zb = d / 2 - 0.02, -d / 2 + 0.045
    rw = 0.042
    for s in (-1, 1):
        k.add('paint', tube(fillet([(s * (xs - 0.05), 0.022, zf), (s * xs, 0.022, zf - 0.03), (s * xs, rw + 0.004, zb)], 0.03, 3), tr, 12, smooth=0), color=blk)
        k.add('paint', prism([(-0.055, 0), (0.055, 0), (0.018, yc - 0.035), (-0.018, yc - 0.035)], 0.007, 0.0015, 1).rot(y=90), at=(s * (xs - 0.001), 0.03, 0.0), color=blk, uv='box')
        k.add('paint', cyl(0.028, 0.009, seg=16, axis='x').move(s * (xs - 0.001), yc, 0), color=blk)
        with k.frame(at=(s * (xs + 0.012), yc, 0)):
            k.add('plastic', cyl(0.019, 0.016, 0.015, seg=12, bevel=0.002, axis='x').scale(s, 1, 1), color='#33383d')
        with k.frame(at=(s * (xs - 0.02), rw, zb), rot=(0, 0, -90 * s)):
            k.add('rubber', lathe([(rw * 0.6, -0.013), (rw * 0.94, -0.013), (rw, -0.006), (rw, 0.006), (rw * 0.94, 0.013), (rw * 0.6, 0.013)], 22, sharp=40), color='#17181a')
            k.add('plastic', lathe([(rw * 0.61, 0.0125), (rw * 0.3, 0.004), (rw * 0.25, 0.012), (0, 0.012)], 20, sharp=40), color='#8b9197')
            k.add('plastic', lathe([(0, -0.010), (rw * 0.25, -0.010), (rw * 0.3, -0.004), (rw * 0.61, -0.0125)], 20, sharp=40), color='#6e747a')
    k.add('paint', rod((-xs, 0.022, zf - 0.03), (xs, 0.022, zf - 0.03), tr, 12), color=blk)
    k.add('metal', rod((-xs + 0.0, rw, zb), (xs, rw, zb), 0.007, 8), color='#8b9197')
    for s in (-1, 1):
        k.add('rubber', box(0.05, 0.012, 0.032, 0.003, 1), at=(s * xs * 0.72, 0.006, zf - 0.03), color=C.rubber)
    cord(k, [(R * 0.50, yc + R * 0.58, -D / 2 - 0.045), (R * 0.72, yc + R * 0.1, -D / 2 - 0.040), (R * 0.7, 0.18, -D / 2 - 0.02), (R * 0.5, 0.0072, -D / 2 - 0.0), (R * 0.1, 0.0068, 0.0), (-R * 0.4, 0.0068, 0.05), (-R * 0.52, 0.0068, -0.04)], 0.0055, C.rubber, 'rubber', 6, 7)


def _fan_retro(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#2f4a45')
    R = min(w / 2 - 0.012, h * 0.415)
    yc = h - R - 0.006
    # stepped cast foot with speed lines and a bakelite switch
    fr = min(d / 2 - 0.012, w * 0.30)
    k.add('gloss', lathe([(fr * 0.96, 0.004), (fr, 0.012), (fr, 0.022), (fr * 0.95, 0.032), (fr * 0.80, 0.042), (fr * 0.77, 0.052), (fr * 0.62, 0.066), (fr * 0.34, 0.084), (fr * 0.22, 0.105), (0.024, yc * 0.62), (0.021, yc - R * 0.18)], 44, sharp=35), color=col)
    k.add('felt', lathe([(0, 0), (fr * 0.95, 0), (fr * 0.95, 0.005)], 32), color='#23282a')
    k.add('chrome', torus(fr * 0.795, 0.0028, 40, 6).move(y=0.0455), color=C.steel)
    k.add('chrome', torus(fr * 0.985, 0.0028, 44, 6).move(y=0.027), color=C.steel)
    sx = fr * 0.60
    with k.frame(at=(0, 0.0675, sx), rot=(-68, 0, 0)):
        k.add('chrome', cyl(0.027, 0.003, seg=22, axis='z', caps='top').move(z=0.002), color=C.steel)
        for i, (a, s) in enumerate(((-52, '0'), (-18, '1'), (18, '2'), (52, '3'))):
            text(k, s, 0.0055, at=(math.sin(a * DEG) * 0.0225, math.cos(a * DEG) * 0.0225, 0.0036), color=INK, seg=1)
        k.add('gloss', solid(loft([[(x, y, z) for x, y in ellipse(a, b, 16)] for z, a, b in ((0.003, 0.026, 0.026), (0.010, 0.024, 0.024), (0.011, 0.007, 0.024), (0.021, 0.0055, 0.022))], sharp=40)).rot(z=-18), color='#2a1a12', uv='box')
    # motor pod: teardrop, with louvres and the oscillator knob
    zp = -d / 2 + 0.018
    with k.frame(at=(0, yc, 0), rot=(-4, 0, 0)):
        zr = zp + 0.0
        pod = [(0, zr + 0.002), (0.026, zr + 0.006), (0.052, zr + 0.026), (0.066, zr + 0.055), (0.07, zr + 0.085), (0.066, zr + 0.115), (0.05, zr + 0.125), (0.045, zr + 0.135), (0, zr + 0.135)]
        k.add('gloss', lathe(pod, 32, sharp=45).rot(x=90), color=col, uv='box')
        k.add('chrome', torus(0.0685, 0.003, 32, 6).rot(x=90).move(z=zr + 0.105), color=C.steel)
        for i in range(12):
            a = i * 30
            k.add('plastic', prism(rrect(0.006, 0.03, 0.003, 2), 0.0004).drop('nz px nx py ny').rot(x=-72).move(0, 0.0622, zr + 0.044).rot(z=a), color='#070707', cull=False, crevice=0, uv='box')
        k.add('chrome', lathe([(0.004, 0.064), (0.004, 0.088), (0.009, 0.096), (0.007, 0.104), (0, 0.105)], 14, sharp=50).move(0, 0, zr + 0.075), color=C.steel)
        k.add('gloss', box(0.04, R * 0.22, 0.05, 0.012, 3), at=(0, -0.075, zr + 0.082), color=col)
        k.add('metal', cyl(0.007, 0.07, seg=10, axis='z').move(z=zr + 0.16), color='#c4c9cd')
        # four broad brass blades
        zb = zr + 0.185
        _blades(k, 4, 0.03, R * 0.88, R * 0.70, 26, '#ffffff', 'brass', z=zb, spin=31, camber=0.13, skew=0.40, m=8, round_=0.34)
        k.add('brass', lathe([(0, -0.024), (0.040, -0.024), (0.040, 0.0), (0.034, 0.018), (0.012, 0.030), (0, 0.032)], 28, sharp=40).rot(x=90).move(z=zb), color='#ffffff', uv='box')
        # cage: rim band, swept S-wires front and back
        zrim = zb - 0.006
        k.add('chrome', torus(R - 0.004, 0.0042, 52, 8).rot(x=90).move(z=zrim), color=C.steel)
        gs = []
        n = 24
        for sgn, dz, rin in ((1, min(0.062, d / 2 - 0.012 - zrim), 0.036), (-1, -0.05, 0.066)):
            for i in range(n):
                a0 = i * TAU / n + (0.1 if sgn < 0 else 0)
                pts = []
                for u in np.linspace(0, 1, 9):
                    rr = rin + (R - 0.004 - rin) * u
                    aa = a0 + 0.62 * math.sin(u * math.pi * 0.5) * sgn
                    pts.append((rr * math.cos(aa), rr * math.sin(aa), zrim + dz * (1 - u ** 3.2)))
                gs.append(tube(pts, 0.0017, 5, smooth=0, caps=None)._like(uv=None))
            for q in (0.40, 0.70):
                u = (R * q - rin) / (R - 0.004 - rin)
                gs.append(torus(R * q, 0.0019, 40, 5).rot(x=90).move(z=zrim + dz * (1 - u ** 3.2) - 0.0022 * sgn)._like(uv=None))
        k.add('chrome', join(gs), color=C.steel, uv='box', crevice=0.2)
        zf = zrim + min(0.062, d / 2 - 0.012 - zrim)
        k.add('chrome', lathe([(0, -0.004), (0.039, -0.004), (0.039, 0.0), (0.034, 0.004), (0.0, 0.006)], 28, sharp=40).rot(x=90).move(z=zf), color=C.steel, uv='box')
        k.add('gloss', disc(0.030, 24, axis='z').move(z=zf + 0.0058), color=col, uv='box', cull=False, crevice=0)
        lines(k, [('GALE-ISH', 1.0), ('GENTLY OPINIONATED', 0.42)], 0.0088, (0, 0, zf + 0.0062), '#f3ead6', fit=0.05)
        k.add('fabric', tube([(0, -0.05, zr + 0.03), (0.01, -0.12, zr + 0.012), (0.03, -yc * 0.7, zr + 0.02), (0.05, -yc + 0.02, zr + 0.02), (0.13, -yc + 0.006, zr + 0.012)], 0.0036, 7, smooth=6), color='#6a5238', uv='box')


def _fan_box(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#ecebe6')
    leg = min(0.16, h * 0.2)
    S = min(w - 0.02, h - leg + 0.03)
    yc = h - S / 2 - 0.016
    D = d * 0.60
    for sx in (-1, 1):  # splayed birch legs, brass pins
        for sz in (-1, 1):
            A, B = (sx * S * 0.32, yc - S / 2 + 0.03, sz * D * 0.22), (sx * (S * 0.42), 0.004, sz * (d / 2 - 0.02))
            g = lathe([(0, 0), (0.0085, 0), (0.0095, 0.003), (0.0155, 1.0), (0, 1.0)], 14, sharp=50, grain='axis')
            L = float(np.linalg.norm(np.array(A) - np.array(B)))
            k.add('birch', g.scale(1, L, 1).align(np.array(A) - np.array(B), B), color='#ffffff')
            k.add('rubber', cyl(0.0095, 0.004, seg=12).move(B[0], 0.002, B[2]), color='#c9c4b8')
    with k.frame(at=(0, yc, 0), rot=(-5, 0, 0)):
        ang = np.arange(80) * TAU / 80
        ang = ang + 0.155 * np.sin(4 * ang)              # denser where the corners turn

        def o(e, r):  # rounded square sampled by angle, so that it blends into the round mouth
            H_, c = (S - e) / 2, (S - e) / 2 - r
            out = []
            for a in ang:
                x, y = abs(math.cos(a)), abs(math.sin(a))
                t = H_ / max(x, y)
                if min(x, y) * t > c:  # corner arc
                    p = (x + y) * c
                    t = p + math.sqrt(max(0.0, p * p - 2 * c * c + r * r))
                out.append((t * math.cos(a), t * math.sin(a)))
            return out
        rr = S * 0.17
        rin = S * 0.415
        ringp = lambda r, z: [(r * math.cos(a), r * math.sin(a), z) for a in ang]
        front = [[(x, y, -D / 2 + 0.006) for x, y in o(0.03, rr * 0.92)], [(x, y, -D / 2 + 0.028) for x, y in o(0, rr)], [(x, y, D / 2 - 0.028) for x, y in o(0, rr)], [(x, y, D / 2 - 0.010) for x, y in o(0.012, rr * 0.97)], [(x, y, D / 2 - 0.001) for x, y in o(0.04, rr * 0.9)], [(x, y, D / 2) for x, y in o(0.056, rr * 0.86)], ringp(rin + 0.010, D / 2 - 0.002), ringp(rin, D / 2 - 0.010), ringp(rin - 0.008, 0.0), ringp(rin - 0.004, -D / 2 + 0.01)]
        k.add('gloss', loft(front, caps=False, sharp=32), color=col, uv='box')
        k.add('gloss', loft([ringp(rin - 0.004, -D / 2 + 0.01), [(x, y, -D / 2 + 0.006) for x, y in o(0.03, rr * 0.92)]], caps=False, sharp=32), color=col, uv='box')
        # turbine: seven pale blades with a coral hub
        _blades(k, 7, 0.03, rin * 0.93, rin * 0.44, 30, '#d8d6cf', 'plastic', z=-0.01, spin=8, camber=0.12, skew=0.6)
        k.add('plastic', lathe([(0, -0.03), (0.052, -0.03), (0.05, 0.012), (0.03, 0.026), (0, 0.03)], 28, sharp=40).rot(x=90).move(z=0.0), color='#d8d6cf', uv='box')
        k.add('plastic', lathe([(0, -0.05), (0.06, -0.05), (0.066, -0.04), (0.066, 0.02), (0, 0.02)], 26, sharp=40).rot(x=90).move(z=-D * 0.28), color='#b9b7b0', uv='box')
        # swirl grille: moulded vanes
        gs = []
        m = 40
        for i in range(m):
            a0 = i * TAU / m
            pts = [(r_ * math.cos(a0 + 0.55 * (r_ / rin) ** 1.4), r_ * math.sin(a0 + 0.55 * (r_ / rin) ** 1.4), D / 2 - 0.014 + 0.012 * (1 - (r_ / rin) ** 2)) for r_ in np.linspace(rin * 0.20, rin * 1.0, 6)]
            gs.append(sweep([(-0.0012, -0.007), (0.0012, -0.007), (0.0012, 0.0), (-0.0012, 0.0)], pts, up=(0, 0, 1), caps=False)._like(uv=None))
        for q in (0.50, 0.76):
            gs.append(torus(rin * q, 0.002, 44, 5).rot(x=90).move(z=D / 2 - 0.018 + 0.012 * (1 - q * q))._like(uv=None))
        k.add('plastic', join(gs), color=col, uv='box', crevice=0.4)
        zf = D / 2 - 0.004
        k.add('gloss', lathe([(rin * 0.215, -0.012), (rin * 0.215, 0.0), (rin * 0.19, 0.004), (0, 0.0055)], 32, sharp=40).rot(x=90).move(z=zf), color=col, uv='box')
        k.add('glow', arc_band(rin * 0.150, rin * 0.163, -135, 60, 22, zf + 0.0055), color=(0.6, 2.6, 2.2), cull=False, crevice=0)
        text(k, '3', rin * 0.10, at=(0, 0, zf + 0.0056), color=(0.6, 2.6, 2.2), slot='glow', weight=0.15)
        text(k, 'WHISPERS', 0.011, at=(S * 0.36, -S * 0.43, D / 2 - 0.0004), color='#8c8a83', align='right', seg=2)
        for i in range(5):  # touch keys on the top edge
            k.add('paint', disc(0.0045, 12).move((i - 2) * 0.026 + S * 0.22, S / 2 + 0.0006, 0), color='#a7a59d', uv='box', cull=False, crevice=0)
        # tan leather handle
        k.add('leather', sweep(rrect(0.03, 0.0045, 0.0015, 1), catmull([(-0.075, S / 2 + 0.001, 0), (-0.05, S / 2 + 0.003 + 0.0, 0), (0, S / 2 + 0.004, 0), (0.05, S / 2 + 0.003, 0), (0.075, S / 2 + 0.001, 0)], 3), up=(0, 0, 1)), color='#b0764a')
        for s in (-1, 1):
            k.add('brass', cyl(0.0065, 0.004, seg=12, bevel=0.001, caps='top').move(s * 0.066, S / 2 + 0.005, 0), color='#ffffff')
        # back: moulded grille
        with k.frame(rot=(0, 180, 0)):
            _guard(k, rin - 0.004, D / 2 - 0.012, 0.006, 9, 12, 0.002, col, 'plastic', start=0.22)
    cord(k, [(-S * 0.33, yc - S * 0.40, -D / 2 + 0.012), (-S * 0.35, yc - S * 0.47, -D / 2 - 0.015), (-S * 0.36, 0.03, -D / 2 - 0.02), (-S * 0.28, 0.004, -D / 2 + 0.03), (-S * 0.02, 0.004, -D / 2 - 0.0), (S * 0.10, 0.004, -d / 2 + 0.006)], 0.0035, '#c9c4b8', 'fabric', 6, 7)


def _fan_snail(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#d9512c')
    n = max(1, round(h / (d * 1.16)))
    hh = h / n
    for i in range(n):
        with k.frame(at=(0, i * hh, 0)):
            _snail(k, w - 0.012, hh, d - 0.012, col if i % 2 == 0 else col.shade(0.86), i)


def _snail(k: Kit, W, H, D, col: Color, i) -> None:
    """Carpet dryer: scroll housing (axis X), slot nozzle toward +Z, round grilles left and right."""
    b = W * 0.66                                   # width of the scroll
    zc = -D * 0.12
    R = min(H * 0.43, D * 0.40)
    Ry = min(R * 1.25, H * 0.425)
    yc = H - 0.05 - Ry
    # scroll outline in (z, y): grows from the tongue round the back and over the top into the nozzle
    pts = [(D * 0.50, 0.016), (D * 0.50, H * 0.215)]
    pts += [(D * 0.36, H * 0.26), (zc + R * 0.94, H * 0.36)]
    for a in np.linspace(10, 262, 20):
        r = R * (0.92 + 0.12 * (a - 10) / 252)
        pts.append((zc + r * math.cos(a * DEG), yc + r * math.sin(a * DEG) * Ry / R))
    pts += [(zc - R * 0.05 + 0.0, max(0.016, yc - Ry * 1.06)), (0.0, 0.016)]
    pts = [(min(D / 2 - 0.001, max(-D / 2 + 0.001, z)), min(H - 0.004, max(0.014, y))) for z, y in pts]
    out = [pts[0]]
    for p in pts[1:]:
        if math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) > 0.004:
            out.append(p)
    c = np.array(out).mean(0)
    inset = lambda e: [(z + (c[0] - z) * e / max(0.05, math.hypot(c[0] - z, c[1] - y)), y + (c[1] - y) * e / max(0.05, math.hypot(c[0] - z, c[1] - y))) for z, y in out]
    ring = lambda x, e: [(x, y, z) for z, y in inset(e)]
    k.add('plastic', solid(loft([ring(-b / 2, 0.022), ring(-b / 2 + 0.005, 0.007), ring(-b / 2 + 0.018, 0.0), ring(-0.012, 0.0), ring(-0.008, 0.004), ring(0.008, 0.004), ring(0.012, 0.0), ring(b / 2 - 0.018, 0.0), ring(b / 2 - 0.005, 0.007), ring(b / 2, 0.022)], sharp=40)), color=col, uv='box')
    # nozzle mouth with vanes
    zf = D / 2 - 0.0005
    nh = H * 0.215 - 0.03
    dark(k, b - 0.05, nh, (0, 0.016 + 0.008 + nh / 2, zf + 0.0006), color='#0a0b0c')
    k.add('plastic', prism(rrect(b - 0.012, nh + 0.024, 0.01, 3), 0.012, 0.002, 1, holes=[rrect(b - 0.046, nh, 0.006, 3)]).drop('nz'), at=(0, 0.024 + nh / 2, zf + 0.002), color=col.shade(0.9), uv='box')
    for q in range(9):
        k.add('plastic', box(0.0035, nh, 0.008).drop('nz'), at=((q - 4) * (b - 0.06) / 9, 0.024 + nh / 2, zf + 0.003), color='#1d2023')
    for s in (-1, 1):
        # intake: moulded ring, wire grille, wheel behind it
        with k.frame(at=(s * b / 2, yc, zc), rot=(0, 90 * s, 0)):
            Ri = R * 0.72
            k.add('plastic', lathe([(Ri * 1.16, -0.004), (Ri * 1.12, 0.010), (Ri * 1.02, 0.014), (Ri, 0.008), (Ri * 0.99, -0.004)], 36, sharp=50).rot(x=90), color='#1d2023', uv='box')
            k.add('plastic', disc(Ri, 30, axis='z').move(z=0.0008), color='#08090a', cull=False, crevice=0, uv='box')
            for q in range(18):
                a = q * 20
                k.add('metal', box(0.0025, Ri * 0.34, 0.012).drop('nz').move(0, Ri * 0.72, 0.003).rot(z=a), color='#5a6066', cull=False)
            k.add('paint', lathe([(Ri * 0.46, 0.001), (Ri * 0.4, 0.007), (0, 0.008)], 22, sharp=40).rot(x=90), color='#33383d', uv='box')
            _guard(k, Ri * 1.04, 0.010, 0.014, 5, 6, 0.0021, '#c4c9cd', start=0.24, seg=30)
        # roll cage of bent tube: carries the shell, and the next blower
        xt = s * (W / 2 - 0.012)
        z0, z1 = -D * 0.5 + 0.013, D * 0.40
        k.add('paint', tube(fillet([(xt, 0.0135, z0), (xt, 0.0135, z1), (xt, H - 0.013, z1), (xt, H - 0.013, z0)], 0.045, 4, closed=True), 0.0115, 10, smooth=0, closed=True), color='#23272b')
        for y, z in ((0.0135, -D * 0.30), (0.0135, D * 0.26)):
            k.add('paint', rod((xt, y, z), (s * (b / 2 - 0.01), y + 0.012, z), 0.0095, 10), color='#23272b')
        k.add('paint', rod((xt, yc + Ry * 0.35, z0), (s * (b / 2 - 0.014), yc + Ry * 0.28, zc - R * 0.70), 0.0095, 10), color='#23272b')
        for z in (z0 + 0.05, z1 - 0.05):
            k.add('rubber', cyl(0.0145, 0.03, seg=12, bevel=0.003, axis='z').move(xt, 0.0145, z), color=C.rubber)
    # handle over the top, control pod with a rotary switch
    yt = min(H - 0.004, yc + Ry * 1.18)
    k.add('rubber', tube(fillet([(-b * 0.30, yt - 0.075, zc + R * 0.50), (-b * 0.30, yt + 0.0 - 0.012, zc + R * 0.42), (b * 0.30, yt - 0.012, zc + R * 0.42), (b * 0.30, yt - 0.075, zc + R * 0.50)], 0.03, 4), 0.0135, 10, smooth=0), color='#1d2023', uv='box')
    with k.frame(at=(0, yc + Ry * 0.60, zc + R * 0.755), rot=(-34, 0, 0)):
        pw, phh = b * 0.62, R * 0.44
        k.add('plastic', prism(rrect(pw, phh, 0.012, 4), 0.02, 0.004, 2).drop('nz'), color='#1d2023', uv='box')
        k.add('plastic', solid(loft([[(x, y, z) for x, y in ellipse(a, b_, 18)] for z, a, b_ in ((0.010, 0.05, 0.05), (0.018, 0.046, 0.046), (0.019, 0.013, 0.046), (0.031, 0.010, 0.042))], sharp=40)).rot(z=-28), at=(-pw * 0.26, -0.002, 0), color='#e9e6de', uv='box')
        lines(k, [('LOW', 1), ('HIGH', 1), ('Q4', 1)], 0.0085, (-pw * 0.055, 0, 0.010), '#e9e6de', fit=pw * 0.13)
        with k.frame(at=(pw * 0.20, phh * 0.18, 0.010)):
            lamp(k, 0.006, GREEN, i == 0)
        text(k, 'FLOOD MITIGATION', 0.0085, at=(pw * 0.25, -phh * 0.2, 0.010), color='#e9e6de', fit=pw * 0.36, seg=1)
    # lead coiled in the left bay of the cage
    if i == 0:
        x = -(b / 2 + (W - b) / 4) - 0.002
        lp = [(x + 0.012 * (t % 2 - 0.5) + 0.006 * math.sin(t * 5), 0.032 + 0.006 * t + (0.055 + 0.004 * t) * (1 + math.sin(t * TAU)), 0.10 * D + 0.26 * D * math.cos(t * TAU)) for t in np.arange(0, 3.2, 0.125)]
        k.add('rubber', tube([(-b * 0.5 + 0.012, yc - Ry * 0.55, zc - R * 0.55), (-b * 0.5 - 0.02, yc - Ry * 0.62, zc - R * 0.55)] + lp, 0.0052, 7, smooth=3), color='#d9b32a', uv='box')


# ═════════════════════════════ cooling units ═════════════════════════════

def _hood_row(k: Kit, w, n, pitch, out, color: Col, slot='paint', bar=0.72) -> None:
    """Louvre blades (real thickness, sloping down to the front) on the XY plane over a dark opening."""
    dark(k, w, n * pitch, (0, 0, 0.0006))
    for i in range(n):
        y = ((n - 1) / 2 - i) * pitch
        g = prism([(0, pitch * bar / 2), (out, -pitch * bar / 2), (out + 0.0012, -pitch * bar / 2 + 0.0016), (0.0004, pitch * bar / 2 + 0.0028)], w).rot(y=-90)
        k.add(slot, g.move(0, y, 0.001), color=color, uv='box', crevice=0.7)


@kind('coolingUnit', budget=20000)
def cooling_unit(k: Kit) -> None:
    """Front = +Z.
    0 data-hall precision cooler: graphite, perforated doors, big display, light line (106, 110) · colour = shell
    1 beige climate cabinet of the 1980s with streamers on the outlet (107 records, 105, 103) · colour = shell
    2 portable spot cooler: two flexible snouts, castors, condensate bucket (104, 103, 107) · colour = shell
    3 unit opened for service: coil with somebody's lunch, blower, compressor, panel leaning in front (104, 107) · colour = shell"""
    with k.frame(at=(0, k.y0, 0)):
        [_cool_crac, _cool_beige, _cool_spot, _cool_open][k.v % 4](k)


def _cool_crac(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    sh = k.accent('#2b2f35')
    dk = sh.shade(0.62)
    ph = 0.075
    k.add('paint', box(w - 0.03, ph, d - 0.05, 0.002, 1), at=(0, ph / 2, -0.01), color='#15171a')
    for sx in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.07))):
                hw.glide(k, 0.022, 0.012)
    F = d / 2 - 0.026
    bh = h - ph
    # carcass: corner posts, recessed side panels with latches
    k.add('paint', dense(box(w, bh, F + d / 2, 0.004, 2).drop('pz'), 0.4), at=(0, ph + bh / 2, (F - d / 2) / 2), color=sh)
    for s in (-1, 1):
        for i, (za, zb_) in enumerate(((-d / 2 + 0.03, -0.012), (0.012, F - 0.03))):
            k.add('paint', dense(box(zb_ - za, bh - 0.10, 0.004, 0.0015, 1).drop('nz').rot(y=90 * s), 0.4, 'y'), at=(s * (w / 2 + 0.0012), ph + bh / 2, (za + zb_) / 2), color=sh.shade(1.16), grain=None)
            for yy in (0.2, 0.8):
                with k.frame(at=(s * (w / 2 + 0.0034), ph + bh * yy, (za + zb_) / 2 + (zb_ - za) * 0.38), rot=(0, 90 * s, 0)):
                    k.add('plastic', prism(rrect(0.028, 0.028, 0.005, 3), 0.002).drop('nz').move(z=0.001), color='#0f1113', uv='box')
                    k.add('metal', box(0.004, 0.016, 0.002).rot(z=20), at=(0, 0, 0.002), color='#8b9197')
    k.add('plastic', plane(w - 0.004, bh - 0.004).move(z=F - 0.02), at=(0, ph + bh / 2, 0), color='#050607', uv='box', cull=False, crevice=0)
    k.add('paint', prism(rrect(w, bh, 0.004, 2), 0.03, 0.002, 1, holes=[rrect(w - 0.036, bh - 0.036, 0.003, 2)]).move(z=F - 0.013), at=(0, ph + bh / 2, 0), color=sh, uv='box')
    # three doors: control head, perforated intake, kick panel
    hd = min(0.40, bh * 0.22)
    lk = 0.20
    dw = w - 0.024
    yt = h - 0.014
    y_h = yt - hd / 2
    y_p0, y_p1 = ph + lk + 0.018, yt - hd - 0.008
    with k.frame(at=(0, y_h, F)):
        k.add('paint', box(dw, hd, 0.022, 0.004, 2).drop('nz'), at=(0, 0, 0.011), color=sh.shade(1.16))
        z = 0.0222
        sw, s_h = dw * 0.60, hd * 0.66
        with k.frame(at=(-dw / 2 + 0.03 + sw / 2, 0, z)):
            k.add('gloss', prism(rrect(sw + 0.012, s_h + 0.012, 0.007, 3), 0.004, 0.001, 1).drop('nz').move(z=0.001), color='#05070a', uv='box')
            g = 0.0036
            cy = (0.35, 1.5, 3.2)
            text(k, 'SUPPLY AIR', 0.012, at=(-sw * 0.46, s_h * 0.38, g), color=cy, slot='glow', align='left', seg=1)
            seven(k, '18.0', s_h * 0.36, (0.7, 2.6, 5.0), at=(-sw * 0.46, s_h * 0.03, g - 0.0006), align='left')
            text(k, '°C', 0.017, at=(sw * 0.045, s_h * 0.15, g), color=cy, slot='glow', align='left', seg=2)
            text(k, 'FEELS LIKE MONDAY', 0.0105, at=(-sw * 0.46, -s_h * 0.27, g), color=(3.4, 1.5, 0.3), slot='glow', align='left', seg=1)
            text(k, 'RH 45 %   FAN 80 %', 0.0085, at=(-sw * 0.46, -s_h * 0.39, g), color=(0.25, 1.1, 2.3), slot='glow', align='left', seg=1)
            # trend graph
            gx0, gx1, gy0, gy1 = sw * 0.14, sw * 0.46, -s_h * 0.40, s_h * 0.30
            for i in range(4):
                y = gy0 + (gy1 - gy0) * i / 3
                k.add('glow', plane(gx1 - gx0, 0.0008).move((gx0 + gx1) / 2, y, g), color=(0.06, 0.22, 0.45), cull=False, crevice=0)
            xs = np.linspace(gx0, gx1, 22)
            ys = [gy0 + (gy1 - gy0) * (0.52 + 0.24 * math.sin(i * 0.7) * math.exp(-i * 0.05) + (0.18 if 13 < i < 17 else 0)) for i in range(22)]
            for c, off, tt in (((0.5, 2.6, 1.2), 0, 0.0022), ((0.35, 1.2, 3.0), -s_h * 0.12, 0.0016)):
                v_ = [(x, y + off - tt / 2, g + 0.0002) for x, y in zip(xs, ys)] + [(x, y * (1 if off == 0 else 0.6) * 0 + y + off + tt / 2, g + 0.0002) for x, y in zip(xs, ys)]
                k.add('glow', Geo(v_, [[i, i + 1, 23 + i, 22 + i] for i in range(21)]), color=c, cull=False, crevice=0)
        xk = dw / 2 - 0.045
        for i in range(3):
            with k.frame(at=(xk - 0.045 * i, -hd * 0.30, z)):
                lamp(k, 0.005, (GREEN, AMBER, RED)[2 - i], i == 2, 'plastic', '#0f1113')
        with k.frame(at=(xk, hd * 0.12, z)):
            hw.cam_lock(k, 0.008)
        text(k, 'COLD SHOULDER', 0.019, at=(dw / 2 - 0.03, hd * 0.36, z), color='#d5dbe0', align='right', fit=dw * 0.30)
        text(k, 'MODEL 40 KW', 0.0095, at=(dw / 2 - 0.03, hd * 0.27, z), color='#8c98a4', align='right', seg=2)
    # perforated double door with folded frames
    H = y_p1 - y_p0
    for s in (-1, 1):
        lw = dw / 2 - 0.0025
        with k.frame(at=(s * (dw / 4 + 0.00125), (y_p0 + y_p1) / 2, F)):
            k.add('paint', prism(rrect(lw, H, 0.004, 2), 0.022, 0.003, 2, holes=[rrect(lw - 0.056, H - 0.056, 0.006, 3)]).drop('nz').move(z=0.011), color=sh.shade(1.16), uv='box')
            k.add('perf', plane(lw - 0.054, H - 0.054).move(z=0.012), color=sh.shade(2.6), cull=False, crevice=0, uv='box')
            for y in (-H / 6, H / 6):
                k.add('paint', box(lw - 0.05, 0.016, 0.008, 0.001, 1), at=(0, y, 0.006), color=dk)
            # slim vertical grip
            k.add('metal', box(0.012, 0.34, 0.012, 0.003, 2).drop('nz'), at=(-s * (lw / 2 - 0.017), 0.0, 0.028), color='#aeb5bb', grain='y')
            for yy in (0.42, -0.42):
                k.add('metal', cyl(0.0055, 0.045, seg=10, bevel=0.001).move(s * (lw / 2 + 0.0015), H * yy, 0.012), color='#6e747a')
    # light seam between head and doors, and round the kick panel
    k.add('glow', plane(dw - 0.02, 0.0045).move(0, y_p1 + 0.0038, F + 0.006), color=(0.09, 0.56, 2.0), cull=False, crevice=0)
    with k.frame(at=(0, ph + lk / 2 + 0.008, F)):
        k.add('paint', box(dw, lk, 0.022, 0.004, 2).drop('nz'), at=(0, 0, 0.011), color=sh.shade(1.16))
        with k.frame(at=(0, 0, 0.022)):
            _hood_row(k, dw * 0.86, 5, 0.026, 0.004, sh.shade(1.0))
    # top: fan openings with finger guards, two quick connectors
    for z in (-d * 0.21, d * 0.13):
        R = min(w, d) * 0.17
        with k.frame(at=(0, h - 0.0005, z), rot=(-90, 0, 0)):
            k.add('plastic', disc(R, 30, axis='z').move(z=0.0004), color='#060708', cull=False, crevice=0, uv='box')
            _guard(k, R, 0.0018, 0.0, 6, 6, 0.0018, '#3a4046', 'paint', seg=32)
    with k.frame(at=(0, ph + bh / 2, -d / 2), rot=(0, 180, 0)):
        k.add('paint', box(w - 0.10, bh - 0.10, 0.004, 0.0015, 1).drop('nz').move(z=0.001), color=sh.shade(1.16))
        with k.frame(at=(0, bh * 0.28, 0.003)):
            hw.louvres(k, w * 0.6, 12, 0.02, 0.006)
        warn(k, 0.09, 'fan', at=(-w * 0.26, 0, 0.003))
        lines(k, [('REAR ACCESS', 1.2), ('EMOTIONAL BAGGAGE', 0.7), ('STAYS OUTSIDE', 0.7)], 0.016, (w * 0.05, 0, 0.003), '#aeb5bb')


def _cool_beige(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    sh = k.accent('#d5c8a8')
    brown = '#4a382a'
    ph = 0.07
    dirt = grime(k, 0.76, 0.9, tint=(1.0, 0.94, 0.80), mottle=0.06)
    k.add('paint', box(w - 0.06, ph, d - 0.08, 0.002, 1), at=(0, ph / 2, -0.02), color='#2a2320')
    F = d / 2 - 0.047
    Hc = h - ph
    # cabinet with generously rounded front corners
    o = round_poly([(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, F), (-w / 2, F)], [0.006, 0.006, 0.05, 0.05], 5)
    k.add('paint', dense(prism(o, Hc, 0.004, 1).rot(x=90), 0.4), at=(0, ph + Hc / 2, 0), color=sh, uv='box', vcol=dirt)
    # outlet: deep brown frame with vertical and horizontal vanes
    ow, oh = w * 0.80, h * 0.135
    yo = h - 0.075 - oh / 2
    with k.frame(at=(0, yo, F)):
        k.add('plastic', prism(rrect(ow + 0.05, oh + 0.05, 0.022, 4), 0.03, 0.005, 2, holes=[rrect(ow, oh, 0.01, 3)]).drop('nz').move(z=0.010), color=brown, uv='box')
        dark(k, ow, oh, (0, 0, 0.0006))
        n = 7
        for i in range(n):
            y = (i - (n - 1) / 2) * oh / n
            k.add('plastic', box(ow, 0.0035, 0.028, 0.001, 1), at=(0, y, 0.010), rot=(24, 0, 0), color='#e6dcc2')
        for i in range(9):
            k.add('plastic', box(0.003, oh, 0.014).drop('nz'), at=((i - 4) * ow / 9, 0, -0.006 + 0.008), rot=(0, 0, 0), color=brown)
        # streamers: somebody wanted proof
        for j, (x, c) in enumerate(((-0.30, '#e65a3f'), (-0.22, '#f0dca6'), (-0.02, '#2a7c78'), (0.17, '#e65a3f'), (0.25, '#f0dca6'))):
            L = 0.17 + 0.05 * ((j * 3) % 4) / 3
            pts = []
            zmax = d / 2 - F - 0.006
            for t in np.linspace(0, 1, 9):
                pts.append((x * ow / 0.64 + 0.008 * math.sin(t * 5 + j), -oh * 0.20 - L * (t ** 1.25), min(zmax, 0.035 + 0.003 * math.sin(math.pi * min(1, t * 2.2)) + 0.006 * math.sin(t * 8 + j * 1.7) * t)))
            pts = np.array(pts)
            g = np.stack([pts + np.array([-0.0075, 0, 0.0]) , pts + np.array([0.0075, 0, 0.002 * (1 if j % 2 else -1)])], 1)
            s_ = sheet(g, sharp=80)
            s_ = s_ if s_.face_normals()[0][:, 2].mean() > 0 else s_.flip()
            k.add('paper', s_, color=c, cull=False)
            k.add('paper', s_.flip().move(z=-0.0004), color=c, cull=False)
            k.add('paper', box(0.02, 0.007, 0.005), at=(pts[0][0], pts[0][1] + 0.002, 0.030), color=c)
    # sloping control shelf: two dials, rocker row, knobs under a flip lid
    yc = yo - oh / 2 - 0.145
    cw, ch = w * 0.80, 0.15
    with k.frame(at=(0, yc, F)):
        k.add('oak', prism([(0, -ch / 2 - 0.012), (0.026, -ch / 2 - 0.012), (0.010, ch / 2 + 0.012), (0, ch / 2 + 0.012)], cw + 0.05, 0.002, 1).rot(y=-90), color='#8a6a4e', grain='x')
        a = math.degrees(math.atan2(0.016, ch + 0.024))
        with k.frame(at=(0, 0, 0.0185), rot=(-a, 0, 0)):
            k.add('metal', prism(rrect(cw, ch, 0.008, 3), 0.003, 0.0008, 1).drop('nz').move(z=0.0015), color='#c9c3b4', uv='box', grain='x')
            z = 0.003
            R = ch * 0.40
            for i, (nm, v, x) in enumerate((('TEMP', 0.38, -0.37), ('DAMP', 0.72, -0.13))):
                with k.frame(at=(x * cw, 0.004, z)):
                    gauge(k, R, v, nm, rim='plastic', rim_color='#221c18', face='#f0e8d0', depth=0.012, zone=(0.7, 1))
            for i, (s, on) in enumerate((('COOL', True), ('COOLER', True), ('SULK', False), ('OFF', False))):
                x = cw * (0.055 + i * 0.075)
                with k.frame(at=(x, ch * 0.10, z)):
                    k.add('plastic', prism(rrect(0.036, 0.05, 0.003, 2), 0.004, 0.0008, 1).drop('nz').move(z=0.001), color='#221c18', uv='box')
                    k.add('plastic', box(0.027, 0.041, 0.010, 0.002, 1).drop('nz'), at=(0, 0, 0.0055), rot=(-7 if on else 7, 0, 0), color=('#d9702a', '#d9702a', '#efe6cf', '#efe6cf')[i])
                text(k, s, 0.0072, at=(x, -ch * 0.24, z), color=INK, fit=0.045, seg=1)
            with k.frame(at=(cw * 0.42, ch * 0.02, z)):
                k.add('plastic', lathe([(0.032, 0), (0.032, 0.004), (0.024, 0.007), (0.022, 0.022), (0.018, 0.025), (0, 0.025)], 24, sharp=40).rot(x=90), color='#221c18', uv='box')
                flat(k, 'paint', 0.003, 0.016, (-0.009, 0.010, 0.0251), '#efe6cf', rot=(0, 0, 42))
                k.add('paint', tick_ring(9, 0.036, 0.041, 0.0014, -130, 130, 0.0006), color=INK, uv='box', cull=False, crevice=0)
    with k.frame(at=(0, yc - ch / 2 - 0.06, F)):
        k.add('metal', prism(rrect(0.19, 0.032, 0.004, 2), 0.003, 0.0008, 1).drop('nz').move(z=0.0015), at=(-w * 0.40 + 0.095, 0, 0), color='#c9c3b4', uv='box', grain='x')
        text(k, 'CLIMATE 3000', 0.016, at=(-w * 0.40 + 0.095, 0, 0.003), color=brown, fit=0.17)
        text(k, 'THE WEATHER, INDOORS', 0.0098, at=(w * 0.40, 0, 0), color=brown, align='right', seg=2)
    # laminated panels: upper door and slatted intake
    y1 = yc - ch / 2 - 0.095
    y0 = ph + 0.03
    split = y0 + (y1 - y0) * 0.56
    pw = w - 0.075
    with k.frame(at=(0, (split + y1) / 2, F)):
        hh = y1 - split - 0.006
        k.add('paint', box(pw, hh, 0.018, 0.004, 2).drop('nz'), at=(0, 0, 0.009), color=sh.shade(0.94), vcol=dirt)
        for x in (-pw * 0.46, pw * 0.46):
            k.add('metal', cyl(0.008, 0.003, seg=12, axis='z', caps='top').move(x, hh * 0.36, 0.0195), color='#b8b2a2')
            k.add('metal', cyl(0.008, 0.003, seg=12, axis='z', caps='top').move(x, -hh * 0.36, 0.0195), color='#b8b2a2')
        with k.frame(at=(pw * 0.30, hh * 0.10, 0.0184), rot=(0, 0, -2.5)):  # filter record, taped on
            k.add('paper', prism(rrect(0.12, 0.155, 0.002, 1), 0.0006).move(z=0.0004), color='#f2ecd8', uv='box')
            lines(k, [('FILTER CHANGED', 1.15), '', '1983', '1986', '1991', 'NEXT: 1992'], 0.0085, (0, 0, 0.0008), '#2c3f66', fit=0.10, weight=0.14)
            for sx in (-1, 1):
                k.add('clear', plane(0.034, 0.014).rot(z=sx * -35).move(sx * 0.055, 0.074, 0.0014), color=(0.55, 0.5, 0.36), cull=False, crevice=0)
        # a dent from the trolley
    with k.frame(at=(0, (split + y0) / 2, F)):
        hh = split - y0 - 0.006
        k.add('plastic', prism(rrect(pw, hh, 0.012, 3), 0.024, 0.004, 2, holes=[rrect(pw - 0.05, hh - 0.05, 0.006, 3)]).drop('nz').move(z=0.010), color=brown, uv='box')
        dark(k, pw - 0.048, hh - 0.048, (0, 0, 0.0008), color='#0d0b0a')
        m = int((pw - 0.05) / 0.0165)
        k.add('plastic', join([box(0.0075, hh - 0.05, 0.016, 0.0015, 1).drop('nz ny py').move((i - (m - 1) / 2) * 0.0165, 0, 0.0095)._like(uv=None) for i in range(m)]), color='#e6dcc2', uv='box', crevice=0.8, vcol=dirt)
        for yy in (-0.22, 0.22):
            k.add('plastic', box(pw - 0.05, 0.006, 0.006), at=(0, hh * yy, 0.003), color=brown)
    # yellowed side label, mains lead
    with k.frame(at=(w / 2 + 0.0002, h * 0.60, -d * 0.10), rot=(0, 90, 0)):
        hw.louvres(k, d * 0.5, 7, 0.018, 0.005)
        plate(k, 0.13, 0.07, [('220 V  1.4 KW', 1.1), 'DO NOT COVER.', 'DO NOT DISCOVER.'], 0.0085, at=(0, -0.12, 0))
    with k.frame(at=(-w / 2 - 0.0002, h * 0.60, -d * 0.10), rot=(0, -90, 0)):
        hw.louvres(k, d * 0.5, 7, 0.018, 0.005)


def _cool_spot(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    sh = k.accent('#e7e9e6')
    gr = '#3a4046'
    orange = '#e07a24'
    H = 0.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.075), 0, sz * (d / 2 - 0.075))):
                H = hw.caster(k, 0.040, yaw=k.r(-70, 70), hood=gr, brake=sz > 0, stem=0.012)
    bw, bd = w - 0.03, d - 0.04
    yb, yt = H, h * 0.605
    bh = yt - yb
    with k.frame(at=(0, yb, 0)):
        k.add('paint', box(bw + 0.004, 0.03, bd + 0.004, 0.004, 1), at=(0, 0.015, 0), color=gr)
        k.add('paint', solid(loft([[(x, y, z) for x, z in rrect(bw - e, bd - e, 0.035, 5)] for y, e in ((0.03, 0), (bh * 0.55, 0), (bh - 0.03, 0.0), (bh - 0.008, 0.012), (bh, 0.05))], sharp=35)), color=sh, uv='box', vcol=grime(k, 0.78, 0.5, mottle=0.06))
        F = bd / 2
        # orange waist band, logo
        k.add('paint', solid(loft([[(x, y, z) for x, z in rrect(bw + 0.003, bd + 0.003, 0.036, 5)] for y in (bh * 0.60, bh * 0.67)], sharp=50)).drop('py ny'), color=orange, uv='box')
        text(k, 'COLD FEET', 0.042, at=(-bw * 0.42, bh * 0.635, F + 0.0016), color='#ffffff', align='left', weight=0.2, fit=bw * 0.5)
        # control strip above the band
        with k.frame(at=(bw * 0.16, bh * 0.82, F)):
            k.add('plastic', prism(rrect(bw * 0.58, bh * 0.17, 0.01, 3), 0.010, 0.002, 1).drop('nz').move(z=0.004), color='#22262a', uv='box')
            with k.frame(at=(-bw * 0.17, 0, 0.0092)):
                k.add('gloss', prism(rrect(0.10, bh * 0.10, 0.004, 2), 0.001).drop('nz').move(z=0.0005), color='#0a0504', uv='box')
                seven(k, '-4', bh * 0.062, (3.0, 0.22, 0.06), at=(-0.012, 0, 0.001))
                text(k, '°C', 0.010, at=(0.034, bh * 0.015, 0.0012), color=(4.0, 0.6, 0.2), slot='glow', seg=1)
            for i in range(4):
                with k.frame(at=(bw * (0.01 + 0.065 * i), 0.004, 0.0092)):
                    k.add('plastic', cyl(0.0105, 0.005, seg=14, bevel=0.001, axis='z', caps='top').move(z=0.002), color=(orange, '#6e767d', '#6e767d', '#6e767d')[i])
            text(k, 'ON  COLD  COLDER  WHY', 0.0062, at=(bw * 0.108, -bh * 0.052, 0.0092), color='#c9ced1', seg=1, fit=bw * 0.26)
        # rear and front intake: filter behind bars
        iw, ih = bw * 0.80, bh * 0.44
        for s in (1, -1):
            with k.frame(at=(0, bh * 0.315, 0), rot=(0, 0 if s > 0 else 180, 0)):
                with k.frame(at=(0, 0, F)):
                    k.add('plastic', prism(rrect(iw + 0.03, ih + 0.03, 0.012, 3), 0.012, 0.003, 1, holes=[rrect(iw, ih, 0.006, 3)]).drop('nz').move(z=0.003), color=gr, uv='box')
                    k.add('perf', plane(iw, ih).move(z=0.002), color='#7c848b', cull=False, crevice=0, uv='box')
                    dark(k, iw, ih, (0, 0, 0.0008))
                    n = 9
                    k.add('plastic', join([box(iw, 0.006, 0.010, 0.001, 1).drop('nz').move(0, (i - (n - 1) / 2) * ih / n, 0.006)._like(uv=None) for i in range(n)]), color=gr, uv='box', crevice=0.6)
        # push handles on the sides
        for s in (-1, 1):
            k.add('metal', tube(fillet([(s * (bw / 2 - 0.004), bh * 0.86, -bd * 0.20), (s * (w / 2 - 0.0085), bh * 0.86, -bd * 0.20), (s * (w / 2 - 0.0085), bh * 0.86, bd * 0.20), (s * (bw / 2 - 0.004), bh * 0.86, bd * 0.20)], 0.012, 3), 0.0075, 8, smooth=0), color='#8b9197')
        with k.frame(at=(bw / 2 + 0.0002, bh * 0.30, bd * 0.02), rot=(0, 90, 0)):
            warn(k, 0.08, 'fan', at=(-0.05, 0.06, 0))
            lines(k, [('EXHAUSTS HEAT', 1.0), ('INTO THE NEXT', 1.0), ('DEPARTMENT', 1.0)], 0.013, (0.06, 0.055, 0), INK)
    # two flexible snouts rise, curl over and look forward and slightly apart
    rs = 0.068
    top = yt
    for i, s in enumerate((-1, 1)):
        x0 = s * w * 0.20
        z0 = -d * 0.12
        ytop = h - rs - 0.012 - 0.05 * i
        pts = [(x0, top - 0.02, z0), (x0, top + 0.16, z0 - 0.012), (x0 + s * 0.004, ytop - 0.10, z0 + 0.004), (x0 + s * 0.012, ytop, z0 + 0.12), (x0 + s * 0.022, ytop - 0.045 - 0.05 * i, z0 + 0.27)]
        k.add('paint', lathe([(rs + 0.032, 0), (rs + 0.030, 0.014), (rs + 0.012, 0.022), (rs + 0.012, 0.075), (rs, 0.08)], 28, sharp=40).move(x0, top - 0.002, z0), color=gr)
        c = catmull(pts, 14)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
        n = int(L[-1] / 0.0175)
        q = np.stack([np.interp(np.linspace(0, L[-1], 2 * n + 1), L, c[:, j]) for j in range(3)], 1)
        k.add('rubber', tube(q, rs, 20, smooth=0, caps=None, scale=lambda t: 1.0 if round(t * 2 * n) % 2 else 0.90).shade(sharp=25), color='#33383d', uv='box', crevice=0.6)
        # hose clamp and nozzle
        k.add('metal', torus(rs * 0.97, 0.004, 24, 6).align(q[2] - q[0], (x0, top + 0.066, z0)), color='#b4b9bd')
        dv = q[-1] - q[-3]
        dv /= np.linalg.norm(dv)
        with k.frame(at=q[-1], m3=ax(dv)):
            k.add('plastic', lathe([(rs * 0.92, -0.03), (rs * 1.08, -0.026), (rs * 1.08, 0.004), (rs * 0.98, 0.02), (rs * 0.92, 0.075), (rs * 0.95, 0.085), (rs * 0.88, 0.085), (rs * 0.86, 0.06)], 28, sharp=40), color=orange)
            k.add('plastic', disc(rs * 0.87, 26).move(y=0.045), color='#0a0b0c', cull=False, crevice=0, uv='box')
            for j in range(5):
                xx = (j - 2) * rs * 0.32
                hh_ = math.sqrt(max(0, (rs * 0.87) ** 2 - xx * xx))
                k.add('plastic', box(0.0025, 0.03, 2 * hh_), at=(xx, 0.062, 0), color='#22262a')
    # condensate: a hose into the bucket that stands on top, nearly full
    with k.frame(at=(w * 0.21, top, d * 0.235)):  # bucket stands on top
        rb = 0.095
        k.add('plastic', lathe([(0, 0.002), (rb * 0.78, 0.002), (rb * 0.80, 0.006), (rb * 0.97, 0.165), (rb * 1.04, 0.168), (rb * 1.04, 0.182), (rb * 0.98, 0.184), (rb * 0.96, 0.17), (rb * 0.92, 0.13)], 28, sharp=40), color='#d9b32a')
        k.add('gloss', disc(rb * 0.925, 26).move(y=0.142), color='#5b7a80', uv='box', cull=False, crevice=0)
        k.add('metal', tube([(-rb * 1.05, 0.165, 0), (-rb * 0.8, 0.12, rb * 0.9), (0, 0.095, rb * 1.12), (rb * 0.8, 0.12, rb * 0.9), (rb * 1.05, 0.165, 0)], 0.0022, 6, smooth=5), color='#b4b9bd')
        lines(k, [('LEAKS', 1.0), ('(OUR OWN)', 0.55)], 0.022, (0, 0.066, rb * 0.905), INK, fit=0.10)
    k.add('gloss', tube([(w * 0.02, top - 0.01, -d * 0.30), (w * 0.03, top + 0.08, -d * 0.28), (w * 0.12, top + 0.25, d * 0.04), (w * 0.185, top + 0.21, d * 0.19), (w * 0.20, top + 0.10, d * 0.225)], 0.0075, 8, smooth=7), color='#b9cac6', uv='box')


def _cool_open(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    sh = k.accent('#8fa39b')
    ph = 0.08
    dirt = grime(k, 0.66, 0.8, mottle=0.12)
    F = d / 2 - 0.13                       # the removed front leans in the space before it
    zb = -d / 2
    D = F - zb
    zc = (F + zb) / 2
    t = 0.028
    # frame: base, folded shell of 28 mm sandwich panels open to the front
    k.add('paint', box(w, ph, D, 0.003, 1), at=(0, ph / 2, zc), color='#33383d', vcol=dirt)
    k.add('paint', dense(box(t, h - ph, D, 0.003, 1), 0.35, 'yz'), at=(-w / 2 + t / 2, (h + ph) / 2, zc), color=sh, vcol=dirt)
    k.add('paint', dense(box(t, h - ph, D, 0.003, 1), 0.35, 'yz'), at=(w / 2 - t / 2, (h + ph) / 2, zc), color=sh, vcol=dirt)
    k.add('paint', dense(box(w - 2 * t, h - ph, t, 0.003, 1), 0.35, 'xy'), at=(0, (h + ph) / 2, zb + t / 2), color=sh.shade(0.8), vcol=dirt)
    k.add('paint', box(w - 2 * t, t, D, 0.003, 1), at=(0, h - t / 2, zc), color=sh)
    iw = w - 2 * t
    y_mid = h * 0.47
    k.add('paint', box(iw, 0.02, D - 0.02, 0.002, 1), at=(0, y_mid, zc), color='#6e767d')
    # insulation faced in foil inside the upper chamber
    k.add('metal', plane(iw, h - y_mid - 0.05).move(z=zb + t + 0.002), at=(0, (h + y_mid) / 2, 0), color='#b9bfc3', uv='box', cull=False)
    for s in (-1, 1):
        k.add('metal', plane(D - 0.05, h - y_mid - 0.05).rot(y=-90 * s), at=(s * (iw / 2 - 0.0008), (h + y_mid) / 2, zc), color='#b9bfc3', uv='box', cull=False)
    # upper chamber: slanted fin coil with copper return bends, header, drip pan
    cb, ct = y_mid + 0.09, h - 0.12
    ca = 14.0
    Lc = (ct - cb) / math.cos(ca * DEG)
    with k.frame(at=(-0.02, (cb + ct) / 2, zc - 0.03), rot=(ca, 0, 0)):
        cw = iw - 0.17
        k.add('metal', box(cw, Lc, 0.055), color='#5e666c', grain='y')
        nf = int(cw / 0.0135)
        k.add('metal', join([box(0.0016, Lc - 0.01, 0.014).drop('nz').move((i - (nf - 1) / 2) * 0.0135, 0, 0.034)._like(uv=None) for i in range(nf)]), color='#c9cfd3', uv='box', crevice=0.9)
        for y in (-Lc / 2, Lc / 2):
            k.add('steel', box(cw + 0.03, 0.022, 0.085, 0.002, 1), at=(0, y, 0.002), color='#b4b9bd')
        for s in (-1, 1):
            k.add('steel', box(0.012, Lc, 0.085, 0.002, 1), at=(s * (cw / 2 + 0.008), 0, 0.002), color='#b4b9bd')
        nb = max(4, int(Lc / 0.085))
        for i in range(nb):
            y = (i - (nb - 1) / 2) * Lc / nb
            for zz in (-0.014, 0.018):
                k.add('metal', tube(arc_u((cw / 2 + 0.012, y, zz), 0.0165, 0.034), 0.0065, 8, smooth=0, caps=None), color=COPPER)
        k.add('metal', rod((-cw / 2 - 0.032, -Lc * 0.44, 0.018), (-cw / 2 - 0.032, Lc * 0.44, 0.018), 0.013, 14), color=COPPER)
        for i in range(nb):
            y = (i - (nb - 1) / 2) * Lc / nb
            k.add('metal', rod((-cw / 2 - 0.034, y, 0.018), (-cw / 2 + 0.0, y, 0.012), 0.005, 8), color=COPPER)
    k.add('steel', box(iw - 0.02, 0.03, D * 0.62, 0.002, 1), at=(0, y_mid + 0.045, zc), color='#a4a9ae')
    # and somebody keeps lunch on the ledge
    yl, zl = y_mid + 0.0105, F - 0.085
    with k.frame(at=(iw * 0.18, yl, zl), rot=(0, -9, 0)):
        k.add('plastic', box(0.21, 0.075, 0.13, 0.012, 3), at=(0, 0.0385, 0), color='#2a7c78')
        k.add('plastic', box(0.216, 0.02, 0.136, 0.007, 2), at=(0, 0.085, 0), color='#e8e2d2')
        for sx in (-1, 1):
            k.add('plastic', box(0.03, 0.03, 0.006, 0.002, 1), at=(sx * 0.06, 0.076, 0.069), color='#e65a3f')
        lines(k, [("KEVIN'S", 1.0), ('KEEP COOL', 0.62)], 0.017, (0, 0.034, 0.0652), '#f3ead6', fit=0.15)
    with k.frame(at=(iw * 0.36, yl, zl - 0.012), rot=(0, 24, 0)):
        k.add('paper', solid(loft([[(x, y, z) for x, z in rrect(a, b, 0.002, 1)] for y, a, b in ((0, 0.066, 0.066), (0.15, 0.066, 0.066), (0.196, 0.066, 0.004), (0.214, 0.066, 0.003))], sharp=30)), color='#f2f0ea', uv='box')
        k.add('paper', box(0.0665, 0.045, 0.0665), at=(0, 0.055, 0), color='#3f79b8')
        text(k, 'MILK', 0.021, at=(0, 0.118, 0.0334), color='#3f79b8', fit=0.05)
        text(k, '(WAS)', 0.0085, at=(0, 0.096, 0.0334), color='#3f79b8', seg=1)
    # lower chamber left: blower scroll with its motor; right: compressor, receiver, valves
    Rs = min(0.17, (y_mid - ph) * 0.36)
    xs = -iw * 0.24
    with k.frame(at=(xs, y_mid - Rs - 0.05, zc - 0.02), rot=(0, 0, 0)):
        k.add('steel', lathe([(Rs * 0.97, -0.10), (Rs, -0.096), (Rs, 0.096), (Rs * 0.97, 0.10)], 32, sharp=40).rot(x=90), color='#a4a9ae', uv='box')
        k.add('steel', prism([(0, Rs * 1.0), (0, 0), (Rs, 0), (Rs, Rs * 1.18), (0, Rs * 1.18)], 0.19, 0.002, 1).drop('nz'), at=(0.0, 0, 0), color='#a4a9ae', uv='box')
        k.add('steel', lathe([(Rs * 0.97, 0.10), (Rs * 0.62, 0.10), (Rs * 0.61, 0.03)], 34).rot(x=90), color='#a4a9ae', uv='box')
        k.add('steel', torus(Rs * 0.62, 0.007, 30, 8).rot(x=90).move(z=0.102), color='#b4b9bd')
        k.add('plastic', disc(Rs * 0.6, 28, axis='z').move(z=0.02), color='#0b0c0d', cull=False, crevice=0, uv='box')
        nb = 24
        k.add('metal', join([box(0.0022, 0.016, 0.075).drop('nz').move(0, Rs * 0.55, 0.055).rot(z=i * 360 / nb)._like(uv=None) for i in range(nb)]), color='#8b9197', uv='box', cull=False)
        k.add('paint', lathe([(Rs * 0.30, 0.02), (Rs * 0.30, 0.085), (Rs * 0.22, 0.10), (0, 0.105)], 24, sharp=40).rot(x=90), color='#23486e', uv='box')
        for i in range(3):
            k.add('metal', bar((0, 0, 0.07), (math.cos(i * 120 * DEG + 0.5) * Rs * 0.62, math.sin(i * 120 * DEG + 0.5) * Rs * 0.62, 0.104), 0.014, 0.004, 0.001, up=(0, 0, 1)), color='#8b9197')
    for s in (-1, 1):
        k.add('steel', box(0.02, y_mid - 2 * Rs - 0.05 - ph + 0.04, 0.18, 0.001, 1), at=(xs + s * Rs * 0.6, (y_mid - 2 * Rs - 0.05 + ph + 0.02) / 2, zc - 0.02), color='#8b9197')
    xk, rk = iw * 0.25, 0.092
    hk = min(0.30, (y_mid - ph) * 0.48)
    with k.frame(at=(xk, ph, zc + 0.03)):
        for a in range(4):
            aa = (45 + 90 * a) * DEG
            k.add('rubber', cyl(0.014, 0.024, seg=10, bevel=0.002).move(math.cos(aa) * rk * 1.05, 0.012, math.sin(aa) * rk * 1.05), color='#1b1d20')
        k.add('paint', prism(rrect(rk * 2.3, rk * 2.3, 0.03, 3), 0.006, 0.001, 1).rot(x=90).move(y=0.027), color='#17191b', uv='box')
        k.add('paint', lathe([(0, 0.03), (rk * 0.8, 0.032), (rk, 0.055), (rk, hk * 0.52), (rk + 0.005, hk * 0.53), (rk + 0.005, hk * 0.56), (rk, hk * 0.57), (rk, hk * 0.80), (rk * 0.86, hk * 0.93), (rk * 0.5, hk), (0, hk * 1.02)], 30, sharp=50), color='#17191b')
        with k.frame(at=(0, hk * 0.32, rk + 0.0004)):
            plate(k, 0.075, 0.05, [('HEART', 1.4), 'OF THE MATTER'], 0.0085, bg='#e9e4d4', slot='paint', screws=False)
        k.add('plastic', box(0.05, 0.06, 0.03, 0.005, 2), at=(-rk * 0.75, hk * 0.70, rk * 0.72), rot=(0, -45, 0), color='#33383d')
        # suction and discharge lines
        ytop = y_mid - ph + 0.01
        lagged(k, [(rk * 0.4, hk * 0.9, 0.0), (rk * 0.4, hk + 0.10, 0.0), (rk * 0.95, hk + 0.10, -0.04), (rk * 0.95, ytop, -0.04)], 0.018, '#1d1f22', bend=0.045, bands=9, slot='rubber')
        pipe(k, [(-rk * 0.4, hk * 0.92, 0.0), (-rk * 0.4, hk + 0.06, 0.0), (-rk * 0.4, hk + 0.06, 0.085), (rk * 0.2, hk + 0.06, 0.085), (rk * 0.2, ytop, 0.085)], 0.0075, COPPER, 'metal', bend=0.022, seg=8)
    # receiver, filter drier with sight glass
    k.add('paint', lathe([(0, 0), (0.03, 0.006), (0.044, 0.03), (0.045, 0.19), (0.03, 0.215), (0, 0.22)], 20, sharp=60).move(xk + 0.02, ph + 0.012, zc - D * 0.30), color='#2f5f8f')
    with k.frame(at=(xk + 0.055, y_mid - 0.16, zc + D * 0.30)):
        pipe(k, [(0, 0.16, 0), (0, -0.09, 0), (-0.10, -0.09, 0), (-0.10, -0.09, -0.12)], 0.0065, COPPER, 'metal', bend=0.02, seg=8)
        k.add('paint', lathe([(0.008, -0.045), (0.022, -0.034), (0.022, 0.034), (0.008, 0.045)], 16, sharp=40).move(0, 0.05, 0), color='#3f7a55')
        k.add('brass', cyl(0.013, 0.018, seg=14, axis='z').move(0, -0.03, 0.004), color='#ffffff')
        k.add('gloss', disc(0.0085, 12, axis='z').move(0, -0.03, 0.0135), color='#7fc4a2', uv='box', cull=False, crevice=0)
    # wiring: junction box with a bundle, one wire not connected to anything
    with k.frame(at=(iw * 0.02, y_mid - 0.075, zc + D * 0.36)):
        k.add('plastic', box(0.10, 0.075, 0.05, 0.004, 2), color='#c9ced1')
        k.add('plastic', box(0.104, 0.079, 0.008, 0.003, 1), at=(0, 0, 0.026), color='#d9dddf')
        text(k, 'MAGIC', 0.014, at=(0, 0, 0.0302), color=INK)
    bundle(k, [(iw * 0.02 - 0.03, y_mid - 0.11, zc + D * 0.36), (iw * 0.01, y_mid - 0.2, zc + D * 0.37), (xs + Rs * 0.6, y_mid - 0.27, zc + 0.12), (xs, y_mid - Rs - 0.05, zc + 0.085)], ('#a8281e', '#e0a81e', '#23458f', '#1b1d20'), 0.0026, spread=1.2)
    bundle(k, [(iw * 0.02 + 0.03, y_mid - 0.11, zc + D * 0.36), (iw * 0.10, y_mid - 0.22, zc + D * 0.36), (xk - rk * 0.95, ph + hk * 0.86, zc + 0.12), (xk - rk * 0.75, ph + hk * 0.74, zc + 0.10)], ('#1b1d20', '#a8281e', '#8b9197'), 0.0026, spread=1.2, seed=1)
    k.add('rubber', tube([(iw * 0.02, y_mid - 0.11, zc + D * 0.37), (iw * 0.03, y_mid - 0.18, zc + D * 0.40), (-iw * 0.01, y_mid - 0.25, zc + D * 0.42), (-iw * 0.02, y_mid - 0.235, zc + D * 0.45)], 0.0024, 5, smooth=5), color='#3f9a4a', uv='box')
    k.add('metal', cyl(0.0016, 0.012, seg=6).move(-iw * 0.02, y_mid - 0.229, zc + D * 0.455), color=COPPER)
    # screw lugs round the opening
    with k.frame(at=(0, 0, F)):
        k.add('rubber', prism(rrect(w - 0.02, h - ph - 0.02, 0.01, 2), 0.004, holes=[rrect(w - 0.036, h - ph - 0.036, 0.006, 2)]).move(0, (h + ph) / 2, 0.0015), color='#1b1d20', uv='box')
        bolt_row(k, [(s * (w / 2 - 0.010), y) for s in (-1, 1) for y in np.linspace(ph + 0.08, h - 0.08, 6)], 0.0045, washer=False, z=0.0005)
    # upper front panel still in place: with a controller and a note
    pt, pb = h - 0.004, h - 0.34
    with k.frame(at=(0, (pt + pb) / 2, F + 0.004)):
        k.add('paint', box(w - 0.006, pt - pb, 0.024, 0.004, 2), at=(0, 0, 0.012), color=sh, vcol=dirt)
        with k.frame(at=(-w * 0.20, 0.03, 0.0242)):
            k.add('plastic', prism(rrect(0.22, 0.12, 0.008, 3), 0.008, 0.002, 1).drop('nz').move(z=0.003), color='#22262a', uv='box')
            k.add('gloss', prism(rrect(0.12, 0.06, 0.004, 2), 0.001).drop('nz').move(z=0.0005), at=(-0.035, 0.012, 0.007), color='#0a0504', uv='box')
            seven(k, 'Err', 0.036, (3.0, 0.50, 0.06), at=(-0.035, 0.012, 0.008))
            with k.frame(at=(0.06, 0.02, 0.007)):
                lamp(k, 0.007, RED, True, blink=(1.2, 0.3))
            with k.frame(at=(0.06, -0.022, 0.007)):
                button(k, 0.009, '#2456a8')
            text(k, 'RESET (HARDER)', 0.0075, at=(-0.035, -0.036, 0.007), color='#c9ced1', seg=1)
        with k.frame(at=(w * 0.24, 0.02, 0.0245), rot=(0, 0, 3)):
            k.add('paper', prism(rrect(0.15, 0.19, 0.001, 1), 0.0005).move(z=0.0004), color='#f2d24a', uv='box')
            lines(k, [('ENGINEER', 1.0), ('BACK IN', 1.0), ('5 MIN', 1.7), ('', 0.4), ('14 MARCH', 0.8)], 0.0145, (0, 0, 0.0008), INK, fit=0.125)
    # the lower panel leans against the unit, screws in a tin on the floor
    Lp = min(h * 0.385, 0.80)
    pw = w * 0.62
    za = F + 0.034
    lean = math.degrees(math.asin(min(0.9, (d / 2 - za - 0.028) / Lp)))
    with k.frame(at=(-w * 0.165, 0.0, d / 2 - 0.028), rot=(-lean, 0, 1.3)):
        k.add('paint', box(pw, Lp, 0.024, 0.004, 2), at=(0, Lp / 2, 0.012), color=sh.shade(1.04), vcol=dirt)
        with k.frame(at=(0, Lp * 0.66, 0.0242)):
            _hood_row(k, pw * 0.72, 9, 0.022, 0.006, sh.shade(1.0))
        with k.frame(at=(0, Lp * 0.24, 0.0242)):
            warn(k, 0.085, 'fan', at=(-pw * 0.27, 0, 0))
            lines(k, [('DO NOT REMOVE', 1.15), ('THIS PANEL', 1.15)], 0.021, (pw * 0.08, 0, 0), INK, fit=pw * 0.55)
        bolt_row(k, [(sx * (pw / 2 - 0.012), y) for sx in (-1, 1) for y in (0.05, Lp * 0.5, Lp - 0.05)], 0.003, color='#16181a', washer=False, z=0.0236)
    with k.frame(at=(w * 0.42, 0, d / 2 - 0.055)):
        k.add('metal', lathe([(0, 0.001), (0.042, 0.001), (0.043, 0.02), (0.045, 0.022), (0.043, 0.024), (0.040, 0.02), (0.039, 0.006), (0, 0.006)], 22, sharp=40), color='#c4a15a')
        for i in range(7):
            a, q = i * 2.4, 0.008 + 0.0032 * i
            k.add('metal', cyl(0.0028, 0.014, seg=6).rot(z=78, y=k.r(0, 360)).move(math.cos(a) * q, 0.0095, math.sin(a) * q), color='#8b9197')


def arc_u(p, r, reach, n=6):
    """Hairpin bend in the XY plane at p: two ends at y ± r, bulging toward +X by `reach`."""
    x, y, z = p
    pts = [(x, y - r, z), (x + reach - r, y - r, z)]
    pts += [(x + reach - r + r * math.sin(a), y - r * math.cos(a), z) for a in np.linspace(0, math.pi, n + 2)[1:-1]]
    return pts + [(x + reach - r, y + r, z), (x, y + r, z)]


# ═════════════════════════════ laboratory ═════════════════════════════

GLASS = (0.055, 0.065, 0.068)


def _vessel(k: Kit, prof, level=0.0, liquid: Col = '#3f8fb0', seg=20, tint=GLASS, stopper: Col | None = None, foam=False) -> None:
    """Glass body of revolution (outer profile bottom → top) with a liquid filled to `level` (m) and a stopper."""
    k.add('clear', lathe([(0, prof[0][1] + 0.0006)] + list(prof) if prof[0][0] > 1e-6 else prof, seg, sharp=50), color=tint, cull=False, crevice=0)
    if level > 0:
        pr = [(0, 0.0022)] + [(r * 0.93, max(0.0022, y)) for r, y in prof if y < level]
        rr = float(np.interp(level, [p[1] for p in prof], [p[0] for p in prof])) * 0.93
        k.add('gloss', lathe(pr + [(rr, level)], seg, sharp=60), color=liquid, uv='box', crevice=0.2)
        k.add('gloss', disc(rr, seg).move(y=level), color=lin(liquid).shade(1.35), uv='box', crevice=0, cull=False)
    top_r, top_y = prof[-1]
    if stopper is not None:
        k.add('cork' if stopper == 'cork' else 'plastic', lathe([(0, -0.012), (top_r * 0.86, -0.012), (top_r * 1.02, 0.012), (0, 0.012)], 14, sharp=40).move(y=top_y), color='#ffffff' if stopper == 'cork' else stopper)


def erlenmeyer(r=0.045, h=0.115):
    return [(r * 0.92, 0), (r, 0.006), (r * 0.98, 0.012), (r * 0.36, h * 0.70), (r * 0.32, h * 0.78), (r * 0.32, h * 0.96), (r * 0.42, h)]


def beaker(r=0.036, h=0.095):
    return [(r * 0.93, 0), (r, 0.006), (r, h * 0.96), (r * 1.07, h)]


def round_flask(r=0.05, neck=0.07):
    p = [(r * math.cos(a * DEG), r + r * math.sin(a * DEG)) for a in np.linspace(-90, 72, 10)]
    p[0] = (0.0, 0.0)
    return p + [(r * 0.27, r * 2 + neck * 0.2), (r * 0.27, r * 2 + neck * 0.92), (r * 0.36, r * 2 + neck)]


def _bottle(k: Kit, r, h, color: Col, cap: Col = '#1b1d20', label='', glass=True, level=0.6) -> None:
    """Reagent bottle with a paper label."""
    prof = [(r * 0.9, 0), (r, 0.006), (r, h * 0.62), (r * 0.92, h * 0.70), (r * 0.45, h * 0.80), (r * 0.40, h * 0.86)]
    if glass:
        _vessel(k, prof, h * 0.62 * level, color, 14)
    else:
        k.add('gloss', lathe([(0, 0)] + prof, 14, sharp=50), color=color)
    k.add('plastic', cyl(r * 0.50, h * 0.14, seg=12, bevel=0.0012, bseg=1, caps='top').move(y=h * 0.92), color=cap)
    if label:
        a = np.linspace(-0.95, 0.95, 7)
        y0, y1 = h * 0.20, h * 0.52
        k.add('paper', sheet(np.array([[(math.sin(q) * (r + 0.0005), y, math.cos(q) * (r + 0.0005)) for q in a] for y in (y0, y1)])), color='#f4f1e6', uv='box', cull=False, crevice=0)
        text_round(k, label, min(0.011, h * 0.09), r + 0.0008, at=(0, (y0 + y1) / 2, 0), color=INK, fit=r * 1.6)


def drawer_unit(k: Kit, w, h, d, n, col: Col, front: Col, slot='paint', handle='edge', casters=True, label=()) -> None:
    """Under-bench cabinet standing on y = 0, front +Z; `n` drawers (last one deep) or 0 = door."""
    y0 = 0.0
    if casters:
        for sx in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.045), 0, d / 2 - 0.05)):
                y0 = hw.caster(k, 0.022, yaw=k.r(-80, 80), hood='#3a4046', stem=0.008)
            k.add('rubber', cyl(0.022, 0.026, seg=12, axis='x').rot(y=k.r(0, 90)).move(sx * (w / 2 - 0.045), 0.022, -d / 2 + 0.05), color=C.rubber)
            k.add('plastic', box(0.03, 0.03, 0.03).move(sx * (w / 2 - 0.045), y0 - 0.012, -d / 2 + 0.05), color='#3a4046')
    H = h - y0
    k.add(slot, dense(box(w, H, d - 0.02, 0.0025, 1), 0.35, 'yz'), at=(0, y0 + H / 2, -0.01), color=col, grain='y' if slot in ('oak', 'walnut', 'birch') else None)
    z = d / 2 - 0.02
    dark(k, w - 0.006, H - 0.006, (0, y0 + H / 2, z + 0.0006))
    m = max(1, n)
    hs = [1.0] * m
    if n > 1:
        hs[-1] = 1.9
    tot = sum(hs)
    y = y0 + H - 0.004
    for i in range(m):
        hh = (H - 0.008) * hs[i] / tot
        with k.frame(at=(0, y - hh / 2, z + 0.010 + k.r(0, 0.0012))):
            k.add(slot, box(w - 0.007, hh - 0.0035, 0.018, 0.0015, 2).drop('nz'), color=front, grain='x' if slot in ('oak', 'walnut', 'birch') else None)
            with k.frame(at=(0, hh / 2 - 0.0035 if handle == 'edge' else hh * 0.12, 0.009)):
                if handle == 'edge':
                    k.add('metal', box(w * 0.42, 0.014, 0.012, 0.002, 1), at=(0, -0.010, 0.006), color='#c4c9cd', grain='x')
                elif handle == 'knob':
                    k.add('brass', lathe([(0.012, 0), (0.012, 0.002), (0.005, 0.004), (0.005, 0.012), (0.0115, 0.018), (0.0105, 0.025), (0, 0.027)], 16, sharp=50).rot(x=90), color=BRASS_OLD, uv='box')
                else:
                    hw.bar_handle(k, min(0.16, w * 0.4))
            if i < len(label) and label[i]:
                k.add('paper', plane(0.07, 0.018).move(z=0.0095), at=(0, -hh * 0.14 if handle == 'edge' else -hh * 0.20, 0), color='#f1ead6', cull=False, crevice=0)
                text(k, label[i], 0.0085, at=(0, -hh * 0.14 if handle == 'edge' else -hh * 0.20, 0.0096), color=INK, fit=0.062, seg=1)
        y -= hh


def microscope(k: Kit, s=1.0, body: Col = '#e9ebe8', trim: Col = '#22262a') -> None:
    """Upright microscope, 0.40 m tall at s = 1, eyepieces toward +Z (the user), standing on y = 0."""
    with k.frame():
        S = s
        b = lambda *a, **kw: k.add('paint', *a, color=body, uv='box', **kw)
        # Y-shaped base with field lens
        b(solid(loft([[(x * S, y * S, z * S) for x, z in rrect(a, c, 0.03, 4)] for y, a, c in ((0, 0.17, 0.215), (0.028, 0.17, 0.215), (0.036, 0.155, 0.20))], sharp=40)), at=(0, 0, -0.012 * S))
        k.add('metal', lathe([(0.030, 0), (0.030, 0.018), (0.024, 0.022), (0.022, 0.018), (0, 0.018)], 22, sharp=40).scale(S), at=(0, 0.034 * S, 0.028 * S), color='#8b9197')
        k.add('glow', disc(0.021 * S, 18).move(0, 0.0535 * S, 0.028 * S), color=(5.5, 5.0, 3.8), cull=False, crevice=0)
        # curved arm
        arm = [(0.0, 0.02, -0.088), (0.0, 0.10, -0.098), (0.0, 0.20, -0.095), (0.0, 0.262, -0.068), (0.0, 0.284, -0.01), (0.0, 0.286, 0.035)]
        k.add('paint', sweep([(x * S, y * S) for x, y in rrect(0.046, 0.044, 0.012, 3)], [tuple(np.array(p) * S) for p in catmull(arm, 4)], up=(1, 0, 0), sharp=45), color=body, uv='box')
        # stage with clips, slide and condenser
        k.add('paint', box(0.155 * S, 0.012 * S, 0.135 * S, 0.003, 2), at=(0, 0.128 * S, 0.026 * S), color=trim)
        k.add('paint', box(0.06 * S, 0.03 * S, 0.05 * S, 0.003, 1), at=(0, 0.110 * S, -0.055 * S), color=trim)
        k.add('clear', box(0.072 * S, 0.0014, 0.025 * S), at=(0.004, 0.1352 * S, 0.028 * S), color=(0.12, 0.14, 0.15), cull=False, crevice=0)
        k.add('gloss', disc(0.006 * S, 10).move(0.004, 0.1364 * S, 0.028 * S), color='#c23b5e', cull=False, crevice=0)
        for q in (-1, 1):
            k.add('metal', box(0.007 * S, 0.0018, 0.05 * S), at=(q * 0.034 * S, 0.137 * S, 0.022 * S), rot=(0, q * 24, 0), color='#c4c9cd')
        k.add('metal', lathe([(0.017, 0.074), (0.022, 0.078), (0.022, 0.112), (0.012, 0.120)], 18, sharp=40).scale(S), at=(0, 0, 0.028 * S), color='#5a6066')
        # turret with three objectives
        with k.frame(at=(0, 0.262 * S, 0.030 * S), rot=(12, 0, 0)):
            k.add('metal', lathe([(0, -0.018), (0.020, -0.016), (0.031, -0.006), (0.031, 0.006), (0.026, 0.012), (0, 0.012)], 24, sharp=40).scale(S), color='#aeb4ba')
            for a, L, c in ((90, 0.062, '#e0a81e'), (210, 0.046, '#c23b2e'), (330, 0.052, '#2f6fd0')):
                dv = np.array([math.cos(a * DEG) * 0.36, -1, math.sin(a * DEG) * 0.36])
                dv /= np.linalg.norm(dv)
                o = np.array([math.cos(a * DEG) * 0.017, -0.010, math.sin(a * DEG) * 0.017]) * S
                k.add('chrome', lathe([(0.0105, 0), (0.0105, L * 0.55), (0.008, L * 0.7), (0.0055, L), (0, L)], 14, sharp=40).scale(S).align(dv, o), color='#c4c9cd')
                k.add('paint', cyl(0.0108 * S, 0.0035 * S, seg=14, caps='none').align(dv, o + dv * L * 0.42 * S), color=c)
        # head and inclined twin eyepieces
        with k.frame(at=(0, 0.300 * S, 0.022 * S)):
            k.add('paint', lathe([(0.030, -0.006), (0.034, 0.0), (0.034, 0.012), (0.026, 0.022), (0, 0.022)], 24, sharp=40).scale(S), color=body)
            k.add('paint', box(0.085 * S, 0.046 * S, 0.062 * S, 0.012 * S, 3), at=(0, 0.036 * S, 0.012 * S), rot=(38, 0, 0), color=body)
            for q in (-1, 1):
                dv = np.array([0, math.sin(38 * DEG) + 0.12, math.cos(38 * DEG) * 0.86])
                dv /= np.linalg.norm(dv)
                o = np.array([q * 0.029, 0.044, 0.030]) * S
                k.add('paint', lathe([(0.0145, 0), (0.0145, 0.045), (0.0125, 0.048)], 16, sharp=40).scale(S).align(dv, o), color=body)
                k.add('rubber', lathe([(0.0125, 0.044), (0.0125, 0.068), (0.0165, 0.074), (0.0175, 0.084), (0.013, 0.086), (0.010, 0.080), (0, 0.080)], 16, sharp=40).scale(S).align(dv, o), color=trim)
        # coaxial focus knobs both sides
        for q in (-1, 1):
            k.add('plastic', cyl(0.026 * S, 0.018 * S, seg=22, bevel=0.002, axis='x').move(q * 0.036 * S, 0.068 * S, -0.090 * S), color=trim)
            k.add('plastic', cyl(0.015 * S, 0.014 * S, seg=18, bevel=0.0015, axis='x').move(q * 0.050 * S, 0.068 * S, -0.090 * S), color='#5a6066')


def oscilloscope(k: Kit, w, h, d, wave=0, body: Col = '#5d6670', face: Col = '#d9d6cb') -> None:
    """Bench scope standing on y = 0, front +Z: round-cornered tube with graticule and a live trace, rows of knobs."""
    k.add('paint', box(w, h - 0.012, d - 0.012, 0.006, 2), at=(0, h / 2 + 0.004, -0.006), color=body)
    for sx in (-1, 1):
        for z in (-d * 0.36, d * 0.36):
            k.add('rubber', cyl(0.010, 0.012, seg=10).move(sx * w * 0.4, 0.006, z), color=C.rubber)
    with k.frame(at=(0, h / 2 + 0.004, d / 2 - 0.012)):
        fw, fh = w - 0.012, h - 0.024
        k.add('paint', prism(rrect(fw, fh, 0.006, 3), 0.010, 0.002, 1).drop('nz').move(z=0.004), color=face, uv='box')
        z = 0.0092
        sw = min(fw * 0.50, fh * 1.18)
        sh = fh * 0.74
        xs = -fw / 2 + 0.014 + sw / 2
        k.add('plastic', prism(rrect(sw + 0.016, sh + 0.016, 0.012, 4), 0.006, 0.002, 1, holes=[rrect(sw, sh, 0.008, 4)]).drop('nz').move(xs, 0, z + 0.002), color='#17191b', uv='box')
        k.add('gloss', prism(rrect(sw, sh, 0.008, 4), 0.0004).drop('nz px nx py ny').move(xs, 0, z + 0.0006), color='#04120c', uv='box', cull=False, crevice=0)
        g = [plane(0.0006, sh * 0.92).move(xs + (i - 5) * sw * 0.092, 0, z + 0.0010)._like(uv=None) for i in range(11)] + [plane(sw * 0.92, 0.0006).move(xs, (i - 4) * sh * 0.115, z + 0.0010)._like(uv=None) for i in range(9)]
        k.add('glow', join(g), color=(0.02, 0.16, 0.09), cull=False, crevice=0)
        n = 60
        t = np.linspace(-1, 1, n + 1)
        y = {0: 0.62 * np.sin(t * 9.4), 1: np.sign(np.sin(t * 11)) * 0.55, 2: np.exp(-((t * 3 + 0.9) ** 2) * 2) * 0.9 - np.exp(-((t * 3 - 0.2) ** 2) * 14) * 0.7 - 0.1, 3: 0.75 * np.sin(t * 9) * np.exp(-(t + 1) * 1.1), 4: 0.6 * np.sin(t * 9.4) * (1 + 0.25 * np.sin(t * 40))}[wave % 5]
        X, Y = xs + t * sw * 0.46, y * sh * 0.40
        L, R_ = [], []
        for i in range(n + 1):
            a, b = max(0, i - 1), min(n, i + 1)
            nx, ny = -(Y[b] - Y[a]), X[b] - X[a]
            q = 0.0009 / math.hypot(nx, ny)
            L.append((X[i] + nx * q, Y[i] + ny * q, z + 0.0014))
            R_.append((X[i] - nx * q, Y[i] - ny * q, z + 0.0014))
        k.add('glow', Geo(L + R_, [[i, n + 1 + i, n + 2 + i, i + 1] for i in range(n)]), color=(0.35, 3.6, 1.5), cull=False, crevice=0)
        # controls: knob grid, connectors
        x0, x1 = xs + sw / 2 + 0.018, fw / 2 - 0.010
        nx, ny = max(2, int((x1 - x0) / 0.030)), max(2, int((fh - 0.04) / 0.032))
        for i in range(nx):
            for j in range(ny):
                x, yy = x0 + (i + 0.5) * (x1 - x0) / nx, fh / 2 - 0.018 - (j + 0.5) * (fh - 0.045) / ny
                r = 0.0095 if (i + j) % 3 else 0.0065
                k.add('plastic', lathe([(r * 1.15, 0), (r, 0.003), (r * 0.88, 0.011), (0, 0.012)], 12, sharp=40).rot(x=90).move(x, yy, z), color=('#2b2f34', '#5a6066', '#c8642e', '#2b2f34')[(i * 2 + j + wave) % 4], uv='box')
        for i in range(2):
            k.add('metal', cyl(0.0058, 0.012, seg=12, axis='z').move(x0 + 0.012 + i * 0.026, -fh / 2 + 0.014, z + 0.005), color='#c4c9cd')
        k.add('glow', plane(0.005, 0.005).move(x1 - 0.004, -fh / 2 + 0.014, z + 0.0006), color=RED, cull=False, crevice=0)
        k.scope_bnc = (x0 + 0.012, h / 2 + 0.004 - fh / 2 + 0.014, d / 2 - 0.012 + z + 0.011)
    # carrying handle folded back over the top
    k.add('plastic', tube(fillet([(-w / 2 - 0.004, h * 0.62, d * 0.18), (-w / 2 - 0.004, h + 0.010, -d * 0.18), (w / 2 + 0.004, h + 0.010, -d * 0.18), (w / 2 + 0.004, h * 0.62, d * 0.18)], 0.02, 4), 0.0062, 8, smooth=0), color='#23272b', uv='box')


@kind('labBench', budget=25000)
def lab_bench(k: Kit) -> None:
    """Worktop at 0.6 × height, shelf or apparatus above, front = +Z.
    0 white wet lab: epoxy top, reagent shelf, microscope, centrifuge, cultures (107, 106) · colour = drawer fronts
    1 electronics bench: birch top, scopes with live traces, supplies, parts bins (104, 106, 110 war room) · colour = frame and bins
    2 old teaching laboratory: teak cupboards, tiles, brass, a distillation nobody ordered (105, 107, 102) · colour = main liquid
    3 glove box: sealed chamber with gauntlets round one dangerous paper clip (107) · colour = gloves"""
    with k.frame(at=(0, k.y0, 0)):
        [_lab_wet, _lab_electronics, _lab_teak, _lab_glovebox][k.v % 4](k)


def _lab_frame(k: Kit, w, yt, d, col: Col, slot='paint', t=0.03) -> None:
    """C-leg steel under-frame with levelling feet up to the underside yt."""
    n = 2 if w < 2.2 else 3
    for i in range(n):
        x = -w / 2 + 0.035 + i * (w - 0.07) / (n - 1)
        z0, z1 = -d / 2 + 0.05, d / 2 - 0.06
        k.add(slot, tube_rect([(x, yt - 0.022, z1), (x, yt - 0.022, z0), (x, 0.045, z0), (x, 0.045, z1)], 0.03, 0.045), color=col, uv='box')
        for z in (z0 + 0.01, z1 - 0.03):
            with k.frame(at=(x, 0, z)):
                hw.glide(k, 0.018, 0.012, stem=0.02)
    k.add(slot, box(w - 0.07, 0.05, 0.025, 0.002, 1), at=(0, yt - 0.03, -d / 2 + 0.05), color=col)
    k.add(slot, box(w - 0.07, 0.05, 0.025, 0.002, 1), at=(0, 0.20, -d / 2 + 0.05), color=col)


def tube_rect(pts, w, h, r=0.05) -> Geo:
    return sweep(rrect(w, h, 0.004, 2), fillet(pts, r, 4), up=(1, 0, 0))


def _lab_wet(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    front = k.accent('#7fb4c8')
    yt = h * 0.60
    white = '#e6e9e7'
    _lab_frame(k, w, yt - 0.025, d, '#aeb5ba')
    # black epoxy top with a marine lip
    k.add('stone', dense(slab(w, 0.025, d, 0.006, 0.003), 0.25, 'xz'), at=(0, yt - 0.0125, 0), color='#24272a')
    k.add('stone', box(w - 0.004, 0.007, 0.012, 0.002, 1), at=(0, yt + 0.003, d / 2 - 0.008), color='#24272a')
    # two mobile cabinets, gap for knees
    cw = min(0.48, w * 0.28)
    hc = yt - 0.085
    with k.frame(at=(-w / 2 + 0.09 + cw / 2, 0, 0.0)):
        drawer_unit(k, cw, hc, d - 0.12, 4, white, front, label=('CLEAN', 'CLEANER', 'KEVIN', 'EVIDENCE'))
    with k.frame(at=(w / 2 - 0.09 - cw / 2, 0, 0.0)):
        drawer_unit(k, cw, hc, d - 0.12, 0, white, front, handle='bar')
        text(k, 'DO NOT OPEN', 0.018, at=(0, hc * 0.35, (d - 0.12) / 2 + 0.0005), color=INK)
        text(k, '(SMELL)', 0.010, at=(0, hc * 0.31, (d - 0.12) / 2 + 0.0005), color=INK, seg=2)
    # service spine and glass reagent shelf on aluminium posts
    zb = -d / 2 + 0.06
    k.add('paint', box(w - 0.02, 0.11, 0.10, 0.004, 2), at=(0, yt + 0.055, zb), color=white)
    for i in range(max(3, int(w / 0.42))):
        x = -w / 2 + 0.22 + i * 0.42
        if x > w / 2 - 0.12:
            break
        with k.frame(at=(x, yt + 0.058, zb + 0.0502)):
            k.add('plastic', prism(rrect(0.13, 0.06, 0.006, 3), 0.006, 0.0015, 1).drop('nz').move(z=0.002), color='#f1f2f0', uv='box')
            for sx in (-1, 1):
                k.add('plastic', disc(0.019, 16, axis='z').move(sx * 0.031, 0, 0.0055), color='#d5d8d6', cull=False, crevice=0, uv='box')
                for q in (-1, 1):
                    k.add('plastic', disc(0.0028, 7, axis='z').move(sx * 0.031 + q * 0.0095, 0, 0.0061), color='#101112', cull=False, crevice=0, uv='box')
    ys = h - 0.19
    for x in (-w / 2 + 0.03, 0.0, w / 2 - 0.03):
        k.add('metal', box(0.028, h - yt - 0.11 - 0.002, 0.04, 0.003, 1), at=(x, (h + yt + 0.11) / 2 - 0.001, zb - 0.02), color='#c9ced1', grain='y')
        k.add('metal', prism([(0, 0), (0.17, 0), (0.17, 0.008), (0, 0.035)], 0.006, 0.0008, 1).rot(y=-90), at=(x, ys - 0.037, zb), color='#c9ced1', uv='box')
    k.add('clear', box(w - 0.03, 0.008, 0.20, 0.001, 1), at=(0, ys, zb + 0.075), color=(0.10, 0.16, 0.15), cull=False, crevice=0)
    k.add('metal', rod((-w / 2 + 0.03, ys + 0.045, zb + 0.172), (w / 2 - 0.03, ys + 0.045, zb + 0.172), 0.004, 8), color='#c9ced1')
    for x in (-w / 2 + 0.03, w / 2 - 0.03):
        k.add('metal', rod((x, ys, zb + 0.172), (x, ys + 0.047, zb + 0.172), 0.004, 8), color='#c9ced1')
    # bottles: clusters with gaps
    names = ('WATER', 'WATERISH', 'HYPE', 'TEARS', 'SAMPLE B', 'NOPE', 'SPIT', 'pH OK', 'SYNERGY')
    cols = ('#7fb8c4', '#c9a227', '#4f8f5a', '#b8562a', '#3a5fa8', '#8a3a6a')
    x, i = -w / 2 + 0.10, 0
    while x < w / 2 - 0.17:
        r, hh = k.choice(((0.026, 0.125), (0.034, 0.15), (0.022, 0.105), (0.030, 0.165)))
        if i % 5 == 4:
            x += 0.09
        with k.frame(at=(x + r, ys + 0.004, zb + 0.065 + k.r(-0.03, 0.05)), rot=(0, k.r(-25, 25), 0)):
            if i % 4 == 3:
                _bottle(k, r, hh, '#5a3416', '#1b1d20', names[i % 9], glass=False)
            else:
                _bottle(k, r, hh, cols[i % 6], ('#2456a8', '#1b1d20', '#c23b2e')[i % 3], names[i % 9] if i % 2 == 0 else '', level=k.r(0.3, 0.95))
        x += 2 * r + k.r(0.008, 0.024)
        i += 1
    # microscope left of centre, stool side
    with k.frame(at=(-w * 0.17, yt, d * 0.08), rot=(0, 14, 0)):
        microscope(k, min(1.0, (ys - yt - 0.03) / 0.39))
    # flat screen on an arm: live view of the culture
    sw, sh = 0.34, 0.215
    with k.frame(at=(w * 0.115, yt + 0.255, -d * 0.02), rot=(-3, -9, 0)):
        k.add('plastic', prism(rrect(sw, sh, 0.008, 3), 0.016, 0.003, 2), color='#22262a', uv='box')
        k.add('gloss', prism(rrect(sw - 0.012, sh - 0.012, 0.005, 3), 0.0004).drop('nz px nx py ny').move(z=0.0084), color='#04070a', uv='box', cull=False, crevice=0)
        z = 0.0092
        k.add('glow', disc(sh * 0.40, 30, axis='z').move(-sw * 0.16, 0, z), color=(0.05, 0.20, 0.24), cull=False, crevice=0)
        for q in range(17):  # cells that have started to look like office furniture
            a, rr = q * 2.4, sh * 0.088 * math.sqrt(q)
            r_ = k.r(0.007, 0.0145)
            o = [(r_ * (1 + 0.22 * math.sin(3 * t + q)) * math.cos(t), r_ * (1 + 0.22 * math.sin(3 * t + q)) * math.sin(t)) for t in np.arange(10) * TAU / 10]
            c = (1.5, 0.55, 0.9) if q % 5 else (2.6, 1.6, 0.3)
            k.add('glow', prism(o, 0.0002).drop('nz px nx py ny').move(-sw * 0.16 + rr * math.cos(a), rr * math.sin(a), z + 0.0006), color=c, cull=False, crevice=0)
            k.add('glow', disc(r_ * 0.35, 7, axis='z').move(-sw * 0.16 + rr * math.cos(a) + 0.001, rr * math.sin(a), z + 0.0012), color=(0.35, 0.08, 0.35), cull=False, crevice=0)
        lines_glow(k, [('SCOPE', 1.7), ('GROWTH', 1.0), ('+14 % / DAY', 0.8), ('', 0.5), ('CONTAINED:', 0.8), ('NO', 1.7)], 0.0092, (sw * 0.295, 0, z), (0.5, 2.4, 1.8), fit=sw * 0.30)
        k.add('metal', box(0.06, 0.06, 0.02, 0.003, 1), at=(0, 0, -0.016), color='#8b9197')
    k.add('metal', bar((w * 0.115 + 0.004, yt + 0.255, -d * 0.02 - 0.026), (w * 0.115 + 0.02, yt + 0.10, zb + 0.03), 0.03, 0.018, 0.004), color='#8b9197')
    # bench-top centrifuge with its lid up
    with k.frame(at=(w * 0.36, yt, d * 0.02), rot=(0, -12, 0)):
        k.add('paint', solid(loft([[(x, y, z) for x, z in rrect(a, a * 0.98, a * 0.30, 6)] for y, a in ((0.006, 0.27), (0.02, 0.285), (0.10, 0.275), (0.122, 0.262), (0.128, 0.250))], sharp=45)).drop('py'), color='#dfe4e3', uv='box')
        k.add('paint', prism(rrect(0.250, 0.245, 0.075, 6), 0.004, holes=[[(0.098 * math.cos(t), 0.098 * math.sin(t)) for t in np.arange(28) * TAU / 28]]).rot(x=-90).drop('ny'), at=(0, 0.126, 0), color='#dfe4e3', uv='box')
        k.add('metal', lathe([(0.101, 0.128), (0.101, 0.1300), (0.097, 0.1300), (0.094, 0.124), (0.090, 0.10), (0.0, 0.10)], 28, sharp=40), color='#8b9197')
        k.add('paint', lathe([(0.078, 0.102), (0.075, 0.112), (0.03, 0.126), (0, 0.128)], 28, sharp=50), color='#2b2f34')
        for q in range(8):
            a = q * TAU / 8
            k.add('plastic', cyl(0.0085, 0.016, seg=10, caps='top').move(math.cos(a) * 0.056, 0.124, math.sin(a) * 0.056), color=('#c23b2e', '#e0a81e', '#2f6fd0', '#4f8f5a')[q % 4])
        with k.frame(at=(0, 0.13, -0.118), rot=(-68, 0, 0)):
            k.add('clear', lathe([(0, 0.022), (0.05, 0.020), (0.09, 0.010), (0.105, -0.004)], 26, sharp=70).move(0, 0, 0.118), color=(0.30, 0.36, 0.38), cull=False, crevice=0)
            k.add('paint', torus(0.107, 0.0055, 34, 7).move(0, -0.004, 0.118), color='#dfe4e3')
            for s in (-1, 1):  # hinge arms up to the lid ring
                k.add('paint', bar((s * 0.040, 0.000, -0.004), (s * 0.034, -0.003, 0.020), 0.020, 0.010, 0.003, up=(0, 1, 0)), color='#dfe4e3')
            k.add('metal', cyl(0.0065, 0.112, seg=12, axis='x'), at=(0, 0.0, -0.004), color='#8b9197')
            k.add('plastic', box(0.030, 0.012, 0.016, 0.003, 1), at=(0, -0.004, 0.230), color='#22262a')
        for s in (-1, 1):
            k.add('paint', box(0.018, 0.022, 0.026, 0.004, 2), at=(s * 0.048, 0.130, -0.120), color='#c9d0cf')
        with k.frame(at=(0, 0.052, 0.140), rot=(-6, 0, 0)):
            k.add('gloss', prism(rrect(0.075, 0.03, 0.004, 2), 0.002).drop('nz').move(z=0.001), color='#07090a', uv='box')
            seven(k, '9000', 0.017, (3.0, 0.22, 0.06), at=(0, 0, 0.0016))
            for q in (-1, 1):
                k.add('plastic', cyl(0.008, 0.008, seg=12, axis='z', caps='top').move(q * 0.055, 0, 0.003), color=('#2c9a55', '#c23023')[q > 0])
    # tubes in a rack, petri dishes, pipette on its hook
    with k.frame(at=(-w * 0.36, yt, d * 0.18), rot=(0, 8, 0)):
        for y in (0.022, 0.066):
            k.add('plastic', prism(rrect(0.21, 0.066, 0.006, 3), 0.004).rot(x=90).move(y=y), color='#f0f1ee', uv='box')
        for sx in (-1, 1):
            k.add('plastic', box(0.004, 0.074, 0.066, 0.001, 1), at=(sx * 0.105, 0.037, 0), color='#f0f1ee')
        for i in range(6):
            for j in range(2):
                if (i, j) in ((4, 1), (2, 0)):
                    continue
                with k.frame(at=(-0.083 + i * 0.033, 0.006, -0.016 + j * 0.032)):
                    _vessel(k, [(0.0, 0), (0.0082, 0.006), (0.0082, 0.112), (0.0092, 0.115)], k.r(0.03, 0.08), cols[(i + j * 2) % 6], 8)
    with k.frame(at=(-w * 0.02, yt, d * 0.30)):
        for q, (x, z, n) in enumerate(((0, 0, 3), (0.105, -0.02, 1), (0.05, 0.03, 0))):
            for i in range(n):
                with k.frame(at=(x + k.r(-0.002, 0.002), i * 0.0165, z)):
                    k.add('clear', lathe([(0, 0.001), (0.042, 0.001), (0.043, 0.002), (0.043, 0.0155), (0, 0.0155)], 24, sharp=40), color=(0.09, 0.10, 0.10), cull=False, crevice=0)
                    k.add('gloss', disc(0.040, 22).move(y=0.006), color=('#c98f4a', '#7a2c34', '#c98f4a', '#8f9c4a')[(i + q) % 4], uv='box', cull=False, crevice=0)
                    for b_ in range(5):
                        k.add('gloss', sphere(k.r(0.003, 0.007), 6, 2, 0, 90).move(k.r(-0.022, 0.022), 0.006, k.r(-0.022, 0.022)), color='#efe6cf', uv='box', crevice=0)
    with k.frame(at=(-w * 0.44, yt, -d * 0.10)):
        k.add('metal', lathe([(0, 0), (0.045, 0), (0.045, 0.006), (0.006, 0.010), (0.006, 0.26), (0, 0.262)], 18, sharp=40), color='#8b9197')
        k.add('plastic', prism([(0.030 * math.cos(q * TAU / 12), 0.030 * math.sin(q * TAU / 12)) for q in range(12)], 0.010, 0.002, 1).rot(x=90).move(y=0.225), color='#e9ebe8', uv='box')
        for a, c in ((60, '#e0a81e'), (150, '#2f6fd0'), (20, '#c23b2e')):
            with k.frame(rot=(0, a, 0)):
                with k.frame(at=(0, 0.218, 0.036), rot=(4, 0, 0)):
                    k.add('plastic', lathe([(0, -0.165), (0.0022, -0.165), (0.0045, -0.10), (0.0085, -0.09), (0.011, -0.02), (0.0125, 0.03), (0.008, 0.036), (0.008, 0.05), (0.0095, 0.052), (0.0095, 0.058), (0, 0.058)], 10, sharp=40), color='#f0f1ee')
                    k.add('plastic', cyl(0.0098, 0.005, seg=10).move(y=0.056), color=c)


def lines_glow(k: Kit, rows, h, at, color, fit=None, gap=1.65) -> None:
    lines(k, rows, h, at, color, fit=fit, gap=gap, slot='glow', seg=1)


def _lab_electronics(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#2a5f78')
    yt = h * 0.60
    # steel frame with square legs, birch top with ply edge, back uprights and lit shelf
    for sx in (-1, 1):
        for z in (-d / 2 + 0.04, d / 2 - 0.05):
            k.add('paint', box(0.05, yt - 0.05, 0.05, 0.004, 1), at=(sx * (w / 2 - 0.035), (yt - 0.05) / 2 + 0.018, z), color=col)
            with k.frame(at=(sx * (w / 2 - 0.035), 0, z)):
                hw.glide(k, 0.020, 0.012, stem=0.012)
        k.add('paint', box(0.03, 0.05, d - 0.14, 0.003, 1), at=(sx * (w / 2 - 0.035), 0.16, 0), color=col)
        k.add('paint', box(0.05, h - yt - 0.004, 0.05, 0.004, 1), at=(sx * (w / 2 - 0.035), (h + yt) / 2 - 0.002, -d / 2 + 0.04), color=col)
    for z in (-d / 2 + 0.04, d / 2 - 0.05):
        k.add('paint', box(w - 0.12, 0.06, 0.03, 0.003, 1), at=(0, yt - 0.062, z), color=col)
    k.add('birch', dense(slab(w, 0.032, d, 0.006, 0.002), 0.25, 'xz'), at=(0, yt - 0.016, 0), color='#ffffff', faces={'pz': 'ply', 'px': 'ply', 'nx': 'ply'}, grain='x')
    with k.frame(at=(-w / 2 + 0.33, 0, 0.02)):
        drawer_unit(k, 0.42, yt - 0.10, d - 0.16, 5, '#c9cdc8', col, casters=False, label=('BOLTS', 'NUTS', 'BOLTS (2)', 'SPARES', 'SPARE SPARES'))
    # lower shelf with a dead monitor and a coil of cable
    k.add('paint', box(w - 0.68, 0.02, d - 0.24, 0.002, 1), at=(0.27 * 1.0, 0.17, -0.02), color='#c9cdc8')
    with k.frame(at=(w * 0.16, 0.18, -0.02), rot=(0, 18, 0)):
        k.add('plastic', solid(loft([[(x, y + 0.17, z) for x, y in rrect(a, b, 0.02, 3)] for z, a, b in ((-0.17, 0.20, 0.16), (-0.12, 0.24, 0.20), (0.06, 0.36, 0.30), (0.10, 0.37, 0.31), (0.13, 0.37, 0.31))], sharp=40)), color='#cfc6ae', uv='box')
        k.add('gloss', solid(loft([[(x, y + 0.176, z) for x, y in rrect(a, b, 0.02, 4)] for z, a, b in ((0.128, 0.30, 0.225), (0.134, 0.29, 0.215), (0.137, 0.22, 0.15))], sharp=60)), color='#1a201e', uv='box')
        k.add('paper', plane(0.10, 0.07).rot(z=-6).move(0.05, 0.19, 0.1385), color='#f2d24a', cull=False, crevice=0)
        text(k, 'WORKS', 0.017, at=(0.05, 0.198, 0.139), rot=(0, 0, -6), color=INK, weight=0.14)
        text(k, 'EMOTIONALLY', 0.0085, at=(0.048, 0.178, 0.139), rot=(0, 0, -6), color=INK, weight=0.14, seg=1)
    for q in range(5):
        k.add('rubber', torus(0.10 + 0.006 * (q % 2), 0.0085, 26, 7).move(w * 0.38 + 0.004 * q, 0.19 + q * 0.013, 0.02 - 0.003 * q), color=('#d9641f', '#d9641f', '#1b1d20', '#d9641f', '#1b1d20')[q])
    # mat, instrument stack
    k.add('rubber', prism(rrect(w * 0.50, d * 0.56, 0.02, 3), 0.003, 0.0006, 1).rot(x=90), at=(w * 0.02, yt + 0.0016, d * 0.13), color='#2f7d74', uv='box')
    k.add('rubber', prism(rrect(w * 0.48, d * 0.53, 0.016, 3), 0.0002, holes=[rrect(w * 0.476, d * 0.522, 0.015, 3)]).drop('nz px nx py ny').rot(x=-90), at=(w * 0.02, yt + 0.0037, d * 0.13), color='#8fc4bb', uv='box', cull=False, crevice=0)
    zi = -d * 0.18
    with k.frame(at=(-w * 0.30, yt, zi), rot=(0, 7, 0)):
        oscilloscope(k, 0.36, 0.175, 0.30, 0)
        bncA = np.array(k.scope_bnc)
        with k.frame(at=(0.012, 0.187, -0.01), rot=(0, -2, 0)):
            oscilloscope(k, 0.33, 0.150, 0.28, 2, '#3d4a57', '#c9c3b0')
    # triple power supply with meters in light and binding posts, multimeter on top
    with k.frame(at=(w * 0.035, yt, zi - 0.01), rot=(0, -3, 0)):
        pw, phh, pd = 0.255, 0.155, 0.27
        k.add('paint', box(pw, phh, pd, 0.004, 2), at=(0, phh / 2 + 0.006, 0), color='#33383d')
        with k.frame(at=(0, phh / 2 + 0.006, pd / 2)):
            k.add('paint', prism(rrect(pw - 0.008, phh - 0.008, 0.004, 2), 0.004).drop('nz').move(z=0.002), color='#dcdfdc', uv='box')
            for i, (t_, c) in enumerate((('5.00', (0.4, 4.0, 1.0)), ('12.6', (0.4, 4.0, 1.0)), ('13.0', (3.0, 0.16, 0.05)))):
                x = (i - 1) * 0.080
                k.add('gloss', prism(rrect(0.068, 0.034, 0.003, 2), 0.001).drop('nz').move(x, 0.045, 0.0045), color='#060808', uv='box')
                seven(k, t_, 0.019, c, at=(x, 0.045, 0.0048))
                for q in range(2):
                    k.add('plastic', cyl(0.0095, 0.013, 0.0085, seg=14, axis='z', caps='top').move(x - 0.016 + q * 0.032, 0.006, 0.010), color='#2b2f34')
                for q, cc in enumerate(('#c23b2e', '#1b1d20')):
                    k.add('plastic', cyl(0.0068, 0.016, seg=10, axis='z', caps='top').move(x - 0.014 + q * 0.028, -0.040, 0.012), color=cc)
                    k.add('metal', cyl(0.003, 0.004, seg=8, axis='z', caps='top').move(x - 0.014 + q * 0.028, -0.040, 0.0215), color='#c9a45e')
        for q, cc, tx in ((0, '#c23b2e', -0.06), (1, '#1b1d20', 0.02)):
            k.add('rubber', tube([(-0.014 + q * 0.028, 0.043, pd / 2 + 0.024), (-0.014 + q * 0.03, 0.035, pd / 2 + 0.055), (tx, 0.012, pd / 2 + 0.085), (tx - 0.02, 0.0075, pd / 2 + 0.16)], 0.0026, 6, smooth=6), color=cc, uv='box')
        with k.frame(at=(0.035, phh + 0.012, 0.02), rot=(-58, 14, 0)):  # leaning meter
            k.add('plastic', prism(rrect(0.078, 0.155, 0.010, 3), 0.030, 0.005, 2), at=(0, 0.075, 0), color=SAFETY_Y, uv='box')
            k.add('plastic', prism(rrect(0.066, 0.140, 0.006, 3), 0.002, 0.0006, 1).drop('nz'), at=(0, 0.075, 0.0155), color='#26292d', uv='box')
            k.add('gloss', prism(rrect(0.056, 0.034, 0.002, 2), 0.0004).drop('nz px nx py ny'), at=(0, 0.118, 0.0168), color='#8f9c84', uv='box', cull=False, crevice=0)
            text(k, '- 0.7', 0.018, at=(0, 0.118, 0.017), color='#1b1d20', seg=1)
            k.add('plastic', cyl(0.020, 0.010, seg=20, bevel=0.001, axis='z', caps='top').move(0, 0.062, 0.020), color='#4a5157')
            k.add('paint', tick_ring(13, 0.023, 0.0265, 0.0010, -140, 140, 0.0).move(0, 0.062, 0.0168), color='#e9e6dc', uv='box', cull=False, crevice=0)
    # patient on the mat: circuit board with parts, probe on it, soldering iron in its spring
    with k.frame(at=(w * 0.00, yt + 0.0036, d * 0.16), rot=(0, -11, 0)):
        k.add('paint', box(0.19, 0.0018, 0.13), at=(0, 0.010, 0), color='#1f5a3c')
        for sx in (-1, 1):
            for sz in (-1, 1):
                k.add('brass', cyl(0.0028, 0.010, seg=6).move(sx * 0.087, 0.005, sz * 0.057), color='#ffffff')
        for q in range(16):
            x, z = k.r(-0.078, 0.078), k.r(-0.05, 0.05)
            t_ = q % 4
            if t_ == 0:
                k.add('plastic', box(k.r(0.014, 0.034), 0.004, k.r(0.010, 0.016), 0.0006, 1), at=(x, 0.013, z), color='#17191b')
            elif t_ == 1:
                k.add('gloss', cyl(0.004, 0.013, seg=9, bevel=0.0008).move(x, 0.0172, z), color=('#23458f', '#1b1d20')[q % 8 == 1])
            elif t_ == 2:
                k.add('gloss', cyl(0.0018, 0.008, seg=6, axis='x').move(x, 0.0128, z), color='#d9b98a')
            else:
                k.add('plastic', box(0.006, 0.006, 0.006), at=(x, 0.014, z), color='#c9ced1')
        for q in range(7):
            x0, z0, L = k.r(-0.08, 0.02), k.r(-0.055, 0.055), k.r(0.03, 0.07)
            k.add('metal', box(L, 0.0004, 0.0012), at=(x0 + L / 2, 0.0112, z0), color='#c9a45e')
        k.add('glow', sphere(0.0022, 7, 4).move(0.06, 0.0135, 0.04), color=RED, cull=False, crevice=0)
        # probe from the scope
        pb = np.array([0.02, 0.014, -0.02])
        dv = np.array([-0.5, 0.75, -0.42]) / 0.996
        k.add('plastic', lathe([(0, 0), (0.0012, 0.002), (0.0022, 0.02), (0.0052, 0.028), (0.0048, 0.085), (0.003, 0.105), (0, 0.106)], 9, sharp=50).align(dv, pb), color='#4a5157')
        endp = pb + dv * 0.104
    a = math.radians(-11)
    E = np.array([w * 0.0 + endp[0] * math.cos(a) + endp[2] * math.sin(a), yt + 0.0036 + endp[1], d * 0.16 - endp[0] * math.sin(a) + endp[2] * math.cos(a)])
    b7 = math.radians(7)
    B0 = np.array([-w * 0.30 + bncA[0] * math.cos(b7) + bncA[2] * math.sin(b7), yt + bncA[1], zi - bncA[0] * math.sin(b7) + bncA[2] * math.cos(b7)])
    k.add('rubber', tube([B0, B0 + (0.004, -0.004, 0.03), (B0[0] + 0.05, yt + 0.008, B0[2] + 0.10), (B0[0] + 0.16, yt + 0.008, B0[2] + 0.10), E + (-0.035, 0.03, -0.03), E], 0.0024, 6, smooth=7), color=C.rubber, uv='box')
    with k.frame(at=(w * 0.235, yt, d * 0.10), rot=(0, -24, 0)):
        k.add('paint', box(0.105, 0.085, 0.13, 0.006, 2), at=(0, 0.045, 0), color='#3a4046')
        with k.frame(at=(0, 0.045, 0.0652)):
            k.add('gloss', prism(rrect(0.066, 0.028, 0.003, 2), 0.001).drop('nz').move(z=0.0005), at=(0, 0.016, 0), color='#060808', uv='box')
            seven(k, '350', 0.017, (3.0, 0.50, 0.06), at=(0, 0.016, 0.0006))
            k.add('plastic', cyl(0.011, 0.012, 0.0095, seg=14, axis='z', caps='top').move(0.018, -0.018, 0.006), color='#c8642e')
        k.add('metal', prism(rrect(0.085, 0.085, 0.008, 2), 0.006, 0.001, 1).rot(x=90), at=(0.115, 0.003, 0.02), color='#33383d', uv='box')
        coil = [(0.115 + (0.011 + 0.003 * t / 8) * math.cos(t * TAU), 0.035 + 0.0088 * t, 0.02 - 0.0045 * t + (0.011 + 0.003 * t / 8) * math.sin(t * TAU)) for t in np.arange(0, 8.01, 0.125)]
        k.add('chrome', tube(coil, 0.0013, 4, smooth=0), color=C.steel)
        k.add('metal', rod((0.115, 0.006, 0.03), (0.115, 0.04, 0.03), 0.003, 6), color='#8b9197')
        dv = np.array([0, 0.89, -0.455])
        k.add('rubber', lathe([(0, 0.075), (0.0075, 0.078), (0.011, 0.10), (0.0095, 0.17), (0.006, 0.19), (0, 0.19)], 12, sharp=50).align(dv, (0.115, 0.03, 0.022)), color='#2456a8')
        k.add('rubber', tube([(0.115, 0.20, -0.064), (0.115, 0.235, -0.085), (0.09, 0.18, -0.10), (0.05, 0.04, -0.08), (0.03, 0.03, -0.066)], 0.003, 6, smooth=6), color=C.rubber, uv='box')
    # bins on the upper shelf, strip light under it, pegs with leads
    ys = h - 0.215
    k.add('paint', box(w - 0.06, 0.02, 0.26, 0.002, 1), at=(0, ys, -d / 2 + 0.15), color='#c9cdc8')
    k.add('paint', box(w - 0.12, 0.17, 0.004, 0.001, 1), at=(0, ys + 0.10, -d / 2 + 0.03), color='#c9cdc8')
    k.add('paint', box(w * 0.62, 0.026, 0.05, 0.003, 1), at=(0, ys - 0.023, -d / 2 + 0.235), color='#33383d')
    k.add('glow', plane(w * 0.60, 0.034, axis='y').flip().move(0, ys - 0.0365, -d / 2 + 0.235), color=(7.5, 7.0, 6.0), cull=False, crevice=0)
    n = max(4, int((w - 0.12) / 0.155))
    pal = (col, '#d9a326', '#c8501f', col.shade(0.7), '#8b9197')
    for i in range(n):
        x = -w / 2 + 0.06 + (i + 0.5) * (w - 0.12) / n
        for j in range(1):
            bw, bh, bd = (w - 0.12) / n - 0.008, 0.095 if i % 3 else 0.125, 0.20
            with k.frame(at=(x, ys + 0.010, -d / 2 + 0.145)):
                p = [(-bd / 2, 0.002), (bd / 2 - 0.02, 0.002), (bd / 2, bh * 0.45), (bd / 2 - 0.035, bh * 0.62), (bd / 2 - 0.06, bh), (-bd / 2, bh)]
                for s in (-1, 1):
                    k.add('plastic', prism(p, 0.0028).rot(y=-90), at=(s * (bw / 2 - 0.0014), 0, 0), color=pal[i % 5], uv='box')
                k.add('plastic', box(bw - 0.005, 0.0028, bd - 0.02), at=(0, 0.0034, -0.01), color=pal[i % 5])
                k.add('plastic', Geo([(-bw / 2 + 0.002, 0.002, bd / 2 - 0.02), (bw / 2 - 0.002, 0.002, bd / 2 - 0.02), (bw / 2 - 0.002, bh * 0.45, bd / 2), (-bw / 2 + 0.002, bh * 0.45, bd / 2)], [[0, 1, 2, 3], [3, 2, 1, 0]]), color=pal[i % 5], uv='box', cull=False)
                k.add('plastic', box(bw - 0.004, bh * 0.94, 0.0028), at=(0, bh * 0.48, -bd / 2 + 0.002), color=pal[i % 5])
                tb_ = math.degrees(math.atan2(0.02, bh * 0.45 - 0.002))
                k.add('paper', plane(bw * 0.7, 0.022), at=(0, bh * 0.23, bd / 2 - 0.0085), rot=(tb_, 0, 0), color='#f1ead6', cull=False, crevice=0)
                text(k, ('RESISTORS', 'RESISTANCE', 'FUSES', 'EXCUSES', 'KNOBS', 'MISC', 'MISC MISC', 'LEGACY', 'BLUE ONES', 'NO')[i % 10], 0.0095, at=(0, bh * 0.23, bd / 2 - 0.0082), rot=(tb_, 0, 0), color=INK, fit=bw * 0.62, seg=1)
                fill = np.array([[(xx, bh * 0.42 + k.r(-0.006, 0.008), zz) for xx in np.linspace(-bw / 2 + 0.004, bw / 2 - 0.004, 6)] for zz in np.linspace(bd / 2 - 0.012, -bd / 2 + 0.006, 6)])
                k.add('metal' if i % 2 else 'plastic', sheet(fill, sharp=10), color=('#8b9197', '#c9a45e', '#b8562a', '#8b9197', '#3a4046')[i % 5], cull=False, uv='box')
    for i in range(7):
        x = w * 0.30 + i * 0.026
        c = ('#c23b2e', '#1b1d20', '#e0a81e', '#2f6fd0', '#c23b2e', '#3f9a4a', '#1b1d20')[i]
        L = 0.17 + 0.05 * ((i * 3) % 4) / 3
        z = -d / 2 + 0.052
        k.add('metal', rod((x, ys - 0.022, -d / 2 + 0.03), (x, ys - 0.018, z + 0.012), 0.002, 5), color='#8b9197')
        k.add('rubber', tube([(x - 0.005, ys - 0.022 - L, z), (x - 0.006, ys - 0.022 - L * 0.4, z), (x, ys - 0.016, z), (x + 0.006, ys - 0.022 - L * 0.4, z + 0.003), (x + 0.004, ys - 0.03 - L * 1.05, z + 0.002)], 0.0024, 5, smooth=4), color=c, uv='box')


def _lab_teak(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    liq = k.accent('#3f9a6a')
    yt = h * 0.60
    teak = '#c08e62'
    # plinth, three cupboards with panelled doors and drawers above
    k.add('walnut', box(w - 0.04, 0.08, d - 0.09, 0.002, 1), at=(0, 0.04, -0.02), color='#6a5444', grain='x')
    bh = yt - 0.035 - 0.08
    k.add('oak', dense(box(w - 0.02, bh, d - 0.055, 0.003, 1), 0.35), at=(0, 0.08 + bh / 2, -0.018), color=teak, grain='y')
    n = max(2, round(w / 0.6))
    F = d / 2 - 0.0455
    bw = (w - 0.03) / n
    for i in range(n):
        x = -w / 2 + 0.015 + (i + 0.5) * bw
        dhh = 0.15
        with k.frame(at=(x, yt - 0.04 - dhh / 2, F)):
            k.add('oak', box(bw - 0.008, dhh - 0.008, 0.018, 0.003, 2).drop('nz'), at=(0, 0, 0.009), color='#cf9c6e', grain='x')
            k.add('brass', prism(rrect(0.085, 0.034, 0.004, 2), 0.0016, 0.0004, 1, holes=[rrect(0.066, 0.018, 0.001, 1)]).drop('nz'), at=(0, 0.012, 0.0188), color=BRASS_OLD, uv='box')
            k.add('paper', plane(0.068, 0.02).move(0, 0.012, 0.0184), color='#efe4c6', cull=False, crevice=0)
            text(k, ('ACIDS', 'BASES', 'OPINIONS', 'STRING', 'MATCHES')[i % 5], 0.0095, at=(0, 0.012, 0.0186), color='#3a2c1e', seg=1, fit=0.058)
            k.add('brass', sweep(rrect(0.008, 0.003, 0.001, 1), catmull([(-0.03, -0.024, 0.002), (-0.026, -0.030, 0.018), (0, -0.036, 0.024), (0.026, -0.030, 0.018), (0.03, -0.024, 0.002)], 4), up=(0, 1, 0)), at=(0, 0, 0.018), color=BRASS_OLD)
        dh = bh - dhh - 0.012
        with k.frame(at=(x, 0.086 + dh / 2, F)):
            # frame-and-panel door
            for sx in (-1, 1):
                k.add('oak', box(0.062, dh, 0.022, 0.002, 1).drop('nz'), at=(sx * (bw / 2 - 0.035), 0, 0.011), color='#cf9c6e', grain='y')
            for sy in (-1, 1):
                k.add('oak', box(bw - 0.132, 0.062, 0.022, 0.002, 1).drop('nz'), at=(0, sy * (dh / 2 - 0.031), 0.011), color='#c49265', grain='x')
            k.add('oak', prism(rrect(bw - 0.134, dh - 0.126, 0.002, 1), 0.012, 0.005, 1).drop('nz'), at=(0, 0, 0.006), color='#d6a476', uv='box', grain='y')
            sx = 1 if i % 2 == 0 else -1
            with k.frame(at=(sx * (bw / 2 - 0.035), 0.02, 0.022)):
                k.add('brass', lathe([(0.013, 0), (0.013, 0.002), (0.0055, 0.005), (0.0055, 0.014), (0.0135, 0.021), (0.012, 0.03), (0, 0.032)], 18, sharp=50).rot(x=90), color=BRASS_OLD, uv='box')
                k.add('brass', prism(ellipse(0.014, 0.026, 12), 0.0012).drop('nz').move(0, -0.045, 0.0006), color=BRASS_OLD, uv='box')
                k.add('plastic', box(0.002, 0.009, 0.0004).move(0, -0.046, 0.0014), color=DARK, cull=False, crevice=0)
            for yy in (-0.36, 0.36):
                k.add('brass', cyl(0.004, 0.045, seg=8, bevel=0.0008).move(-sx * (bw / 2 - 0.003), dh * yy, 0.020), color=BRASS_OLD)
    # teak-edged tiled top
    k.add('oak', prism(rrect(w, d, 0.006, 2), 0.035, 0.003, 2, holes=[rrect(w - 0.09, d - 0.09, 0.002, 1)]).rot(x=90), at=(0, yt - 0.0175, 0), color='#a97a54', uv='box', grain='x')
    nx, nz = max(4, round((w - 0.09) / 0.10)), max(3, round((d - 0.09) / 0.10))
    k.add('paint', plane(w - 0.09, d - 0.09, axis='y').move(y=yt - 0.0045), color='#8d877a', uv='box', cull=False)
    sx_, sz_ = (w - 0.092) / nx, (d - 0.092) / nz
    for i in range(nx):
        for j in range(nz):
            s = k.r(0.86, 1.06)
            k.add('gloss', box(sx_ - 0.0028, 0.006, sz_ - 0.0028, 0.0014, 1).drop('ny px nx pz nz'), at=((i + 0.5) * sx_ - (w - 0.092) / 2, yt - 0.0035, (j + 0.5) * sz_ - (d - 0.092) / 2), color=lin('#ebe5d4').shade(s if (i * 7 + j * 3) % 17 else 0.62), uv='box', crevice=0.3)
    y = yt
    # distillation: spirit burner, tripod, round flask, condenser down to a receiver
    fx, fz = -w * 0.20, -d * 0.02
    with k.frame(at=(fx, y, fz)):
        # retort stand behind
        with k.frame(at=(-0.02, 0, -0.115)):
            k.add('paint', box(0.20, 0.016, 0.125, 0.005, 2), at=(0, 0.008, 0.02), color='#26292d')
            k.add('metal', cyl(0.006, h - yt - 0.02, seg=10, bevel=0.001).move(0, (h - yt - 0.02) / 2 + 0.014, 0), color='#c4c9cd')
            for yy, z1 in ((0.335, 0.115),):
                k.add('metal', box(0.022, 0.022, 0.03, 0.003, 1), at=(0, yy, 0), color='#8b9197')
                k.add('metal', rod((0, yy, 0.01), (0.012, yy, z1 - 0.022), 0.0042, 8), color='#8b9197')
                k.add('metal', torus(0.0185, 0.0035, 14, 6, 300).move(0.02, yy, z1), color='#8b9197')
        k.add('metal', torus(0.062, 0.003, 22, 6).move(y=0.165), color='#5a6066')
        for a in (30, 150, 270):
            k.add('metal', rod((0.062 * math.cos(a * DEG), 0.165, 0.062 * math.sin(a * DEG)), (0.092 * math.cos(a * DEG), 0.002, 0.092 * math.sin(a * DEG)), 0.0032, 7), color='#5a6066')
        k.add('mesh', plane(0.125, 0.125, axis='y').move(y=0.1695), color='#8b9197', cull=False, crevice=0)
        k.add('brass', lathe([(0, 0), (0.034, 0), (0.037, 0.004), (0.037, 0.03), (0.028, 0.044), (0.012, 0.05), (0.012, 0.062), (0.0085, 0.064), (0, 0.064)], 22, sharp=40), color='#ffffff')
        fl = lathe([(0.0, 0.0), (0.0075, 0.010), (0.0105, 0.024), (0.0085, 0.046), (0.004, 0.072), (0, 0.086)], 12, sharp=80)

        def flame(P, N, y0=k.y0 + y + 0.066):
            t = np.clip((P[:, 1] - y0) / 0.085, 0, 1)
            return np.stack([0.12 + 0.9 * t, 0.25 + 0.55 * t, 1.3 - 1.2 * t], 1)
        k.add('glow', fl, at=(0, 0.066, 0), color=(6.0, 4.4, 3.0), vcol=flame, cull=False, crevice=0)
        with k.frame(at=(0, 0.171, 0)):
            _vessel(k, round_flask(0.066, 0.085), 0.075, liq, 26)
            for q in range(9):
                a, rr = q * 2.4, 0.011 * math.sqrt(q + 1)
                k.add('gloss', sphere(k.r(0.003, 0.0062), 7, 3, 0, 90).move(rr * math.cos(a), 0.075, rr * math.sin(a)), color=liq.shade(1.9), uv='box', crevice=0)
            k.add('cork', cyl(0.018, 0.022, 0.021, seg=14).move(y=0.215), color='#ffffff')
    # condenser: jacketed tube sloping down to the right
    A = np.array([fx, y + 0.171 + 0.217, fz])
    p0, p1 = A + (0.065, 0.045, 0), np.array([w * 0.13, y + 0.235, fz + 0.01])
    k.add('clear', tube(fillet([A + (0, -0.01, 0), A + (0, 0.055, 0), p0 + (0.02, -0.002, 0)], 0.018, 5), 0.0075, 10, smooth=0, caps=None), color=(0.13, 0.15, 0.15), cull=False, crevice=0)
    k.add('clear', tube(np.array([p0 + (0.0, 0.008, 0), p1]), 0.0065, 10, smooth=0, caps=None), color=(0.13, 0.15, 0.15), cull=False, crevice=0)
    u = (p1 - p0) / np.linalg.norm(p1 - p0)
    L = float(np.linalg.norm(p1 - p0))
    k.add('clear', lathe([(0.008, L * 0.10), (0.018, L * 0.14), (0.018, L * 0.84), (0.008, L * 0.88)], 16, sharp=50).align(u, p0), color=(0.085, 0.10, 0.105), cull=False, crevice=0)
    k.add('gloss', tube([p0 + u * (L * (0.17 + 0.64 * t)) + np.array([0, math.cos(t * 44) * 0.0105, math.sin(t * 44) * 0.0105]) for t in np.linspace(0, 1, 66)], 0.0026, 5, smooth=0), color=liq.shade(0.9), uv='box')
    for t, up in ((0.20, 1), (0.78, -1)):  # water hoses
        q = p0 + u * L * t
        nrm = np.array([-u[1], u[0], 0]) * up
        k.add('clear', cyl(0.004, 0.024, seg=8, caps='none').align(nrm, q + nrm * 0.028), color=(0.13, 0.15, 0.15), cull=False, crevice=0)
        e = q + nrm * 0.038
        k.add('rubber', tube([e, e + nrm * 0.03, e + nrm * 0.05 + (0.03, 0.0, -0.05), (min(e[0] + 0.08, w * 0.12), y + 0.17 if up > 0 else y + 0.07, -d * 0.34), (w * 0.135 - 0.050, y + 0.105 + 0.045 * up, -d / 2 + 0.075), (w * 0.135 - 0.012, y + 0.105 + 0.045 * up, -d / 2 + 0.048)], 0.0055, 8, smooth=7), color='#a4542e', uv='box')
    with k.frame(at=(w * 0.135, y, -d / 2 + 0.040)):
        k.add('brass', lathe([(0.030, 0), (0.030, 0.005), (0.013, 0.012), (0.0115, 0.020), (0.0115, 0.196), (0.015, 0.200), (0.015, 0.208), (0.007, 0.216), (0, 0.217)], 20, sharp=40), color='#ffffff')
        for up in (1, -1):
            yy = 0.105 + 0.045 * up
            dv = np.array((-0.82, 0.0, 0.57))
            k.add('brass', sphere(0.0165, 14, 9).move(0, yy, 0), color='#ffffff')
            k.add('brass', lathe([(0.0075, 0.0), (0.0075, 0.018), (0.0052, 0.020), (0.0062, 0.026), (0.0046, 0.029), (0.0058, 0.035), (0.004, 0.038)], 12, sharp=40).align(dv, (0, yy, 0)), color='#ffffff')
            k.add('brass', cyl(0.005, 0.026, seg=10, axis='z').move(0, yy, 0.018), color='#ffffff')
            with k.frame(at=(0, yy, 0.032), rot=(0, 0, 20 if up > 0 else -35)):
                k.add('gloss', prism(rrect(0.036, 0.011, 0.005, 3), 0.007, 0.002, 1), color='#2f6fa8' if up > 0 else '#a8322a', uv='box')
    with k.frame(at=(p0 + u * L * 0.5 + (0, 0, -0.105))):
        yy = float((p0 + u * L * 0.5)[1] - y)
        k.add('paint', box(0.13, 0.014, 0.12, 0.004, 2), at=(0, -yy + 0.007, 0.02), color='#26292d')
        k.add('metal', cyl(0.0055, yy + 0.06, seg=10).move(0, -yy / 2 + 0.03, 0), color='#c4c9cd')
        k.add('metal', rod((0, -0.006, 0), (0, -0.012, 0.085), 0.004, 8), color='#8b9197')
        k.add('metal', torus(0.0205, 0.0035, 14, 6).align(u, (0, 0, 0.105)), color='#8b9197')
    with k.frame(at=(p1[0] + 0.012, y, p1[2])):
        k.add('clear', tube(fillet([(-0.012, 0.235, 0), (0.0, 0.222, 0), (0.0, 0.10, 0)], 0.02, 4), 0.0065, 10, smooth=0, caps=None), color=(0.13, 0.15, 0.15), cull=False, crevice=0)
        _vessel(k, erlenmeyer(0.052, 0.135), 0.016, liq, 22)
    # rack of old apothecary bottles on a small shelf at the right, brass tap and sink cup
    xs = w * 0.33
    for sx in (-1, 1):
        k.add('oak', box(0.018, h - yt - 0.004, 0.15, 0.002, 1), at=(xs + sx * w * 0.135, (h + yt) / 2 - 0.002, -d / 2 + 0.10), color=teak, grain='y')
    for yy in (y + (h - yt) * 0.46, h - 0.055):
        k.add('oak', box(w * 0.27 - 0.018, 0.016, 0.15, 0.002, 1), at=(xs, yy, -d / 2 + 0.10), color=teak, grain='x')
    nm = ('ETHER', 'NEITHER', 'SALT', 'WIT', 'ARSNIC?', 'TEA')
    cols = ('#7a3a16', '#2f5f8f', '#5a3416', '#3f7a55', '#5a3416', '#8a2a3a')
    for j, y_ in enumerate((y + 0.0, y + (h - yt) * 0.46 + 0.008)):
        m = max(3, int((w * 0.27 - 0.03) / 0.072))
        for i in range(m):
            q = i + j * m
            r = 0.027 if (i + j) % 2 else 0.031
            hh = (0.15, 0.125, 0.165, 0.14)[(i + j) % 4]
            with k.frame(at=(xs - w * 0.135 + 0.018 + (i + 0.5) * (w * 0.27 - 0.036) / m, y_, -d / 2 + 0.105), rot=(0, k.r(-14, 14), 0)):
                k.add('gloss', lathe([(0, 0), (r * 0.93, 0), (r, 0.005), (r, hh * 0.62), (r * 0.85, hh * 0.72), (r * 0.42, hh * 0.78), (r * 0.38, hh * 0.88), (r * 0.52, hh * 0.90), (r * 0.52, hh * 0.92), (0, hh * 0.92)], 16, sharp=45), color=cols[q % 6])
                k.add('gloss', lathe([(r * 0.3, 0), (r * 0.36, hh * 0.05), (r * 0.2, hh * 0.08), (0, hh * 0.085)], 12, sharp=70).move(y=hh * 0.92), color=cols[q % 6])
                a_ = np.linspace(-0.8, 0.8, 7)
                k.add('paper', sheet(np.array([[(math.sin(t) * (r + 0.0005), yy, math.cos(t) * (r + 0.0005)) for t in a_] for yy in (hh * 0.20, hh * 0.50)])), color='#efe4c6', uv='box', cull=False, crevice=0)
                text_round(k, nm[q % 6], 0.0115, r + 0.0008, at=(0, hh * 0.35, 0), color='#3a2c1e', fit=r * 1.35)
    with k.frame(at=(xs + 0.0, y, d * 0.10)):
        k.add('gloss', lathe([(0.092, 0.0), (0.090, 0.006), (0.084, 0.0085), (0.078, 0.0065), (0.073, 0.0012)], 34, sharp=60), color='#efe9da')
        k.add('gloss', lathe([(0.0735, 0.0016), (0.050, 0.0010), (0.016, 0.0008)], 34, sharp=60), color='#b9b3a4', vcol=lambda P, N: 0.35 + 0.65 * np.clip(np.hypot(P[:, 0] - xs, P[:, 2] - d * 0.10) / 0.0735, 0, 1) ** 1.5)
        k.add('brass', lathe([(0.017, 0.0010), (0.0165, 0.0026), (0.012, 0.0022), (0.0, 0.0018)], 20, sharp=50), color='#ffffff')
        for q in range(6):
            k.add('plastic', disc(0.0022, 7).move(0.0075 * math.cos(q * TAU / 6), 0.0030, 0.0075 * math.sin(q * TAU / 6)), color='#0b0b0b', cull=False, crevice=0, uv='box')
        with k.frame(at=(0.0, 0, -0.115)):
            k.add('brass', lathe([(0.026, 0), (0.026, 0.006), (0.012, 0.012), (0.011, 0.15), (0.014, 0.155)], 16, sharp=40), color='#ffffff')
            k.add('brass', tube(catmull([(0, 0.15, 0), (0, 0.215, 0.004), (0, 0.24, 0.05), (0, 0.215, 0.10), (0, 0.17, 0.108)], 5), 0.0085, 10, smooth=0), color='#ffffff')
            k.add('brass', cyl(0.0065, 0.05, seg=8, axis='x').move(0.028, 0.10, 0), color='#ffffff')
            for a in (0, 90):
                k.add('brass', box(0.006, 0.052, 0.010, 0.003, 1).rot(x=a), at=(0.055, 0.10, 0), color='#ffffff')
    # mortar, open notebook, and a duster of glass rods in a beaker
    with k.frame(at=(-w * 0.40, y, d * 0.12)):
        k.add('gloss', lathe([(0, 0), (0.034, 0), (0.036, 0.006), (0.03, 0.014), (0.052, 0.045), (0.060, 0.072), (0.063, 0.074), (0.056, 0.073), (0.045, 0.045), (0.0, 0.028)], 24, sharp=45), color='#efe9da')
        k.add('gloss', lathe([(0, 0), (0.015, 0.004), (0.016, 0.018), (0.008, 0.04), (0.007, 0.10), (0.010, 0.115), (0, 0.12)], 14, sharp=60).align((0.55, 1, 0.25), (-0.004, 0.034, 0.0)), color='#efe9da')
    with k.frame(at=(-w * 0.08, y + 0.0008, d * 0.29), rot=(0, 6, 0)):
        for s in (-1, 1):
            g = sheet(np.array([[(s * (0.002 + 0.115 * t), 0.012 * math.sin(math.pi * min(1, t * 1.25)) ** 0.6 * (1 - t * 0.45) + 0.002, z) for t in np.linspace(0, 1, 7)] for z in (0.082, -0.082)]))
            k.add('paper', g if g.face_normals()[0][:, 1].mean() > 0 else g.flip(), color='#f2ead2', cull=False)
        k.add('leather', box(0.245, 0.003, 0.172, 0.001, 1), at=(0, 0.0014, 0), color='#5a2a22')
        for s in (-1, 1):
            for i in range(6 if s < 0 else 3):
                flat(k, 'paint', 0.075 - 0.014 * (i % 3), 0.0016, (s * 0.058, 0.0132, -0.05 + i * 0.017), '#2a3a5a', rot=(-90, s * -2, 0))
        with k.frame(at=(0.062, 0.0134, 0.032), rot=(-90, 0, 0)):
            text(k, 'IT BIT ME', 0.0145, at=(0, 0, 0), rot=(0, 0, 4), color='#a3261c', weight=0.13)
        k.add('gloss', cyl(0.0035, 0.14, seg=8, bevel=0.001, axis='x').rot(y=32).move(0.10, 0.016, -0.02), color='#e0a81e')
    with k.frame(at=(-w * 0.455 + 0.02, y, -d * 0.16)):
        _vessel(k, beaker(0.038, 0.105), 0.0, liq, 20)
        for i in range(5):
            k.add('chrome' if i % 2 else 'clear', rod((k.r(-0.02, 0.02), 0.004, k.r(-0.02, 0.02)), (k.r(-0.045, 0.045), 0.20 + k.r(0, 0.05), k.r(-0.045, 0.045)), 0.0026, 6), color=(0.2, 0.23, 0.23) if i % 2 == 0 else C.steel, cull=False)


def _lab_glovebox(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    glove = k.accent('#1d1f22', '#1d1f22')
    inox = '#c9ced1'
    yt = h * 0.55
    # stainless trestle with adjustable feet and a shelf carrying the filter unit
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.add('metal', box(0.045, yt - 0.04, 0.045, 0.004, 1), at=(sx * (w / 2 - 0.12), (yt - 0.04) / 2 + 0.018, sz * (d / 2 - 0.09)), color=inox, grain='y')
            with k.frame(at=(sx * (w / 2 - 0.12), 0, sz * (d / 2 - 0.09))):
                hw.glide(k, 0.022, 0.012, stem=0.012)
        k.add('metal', box(0.03, 0.04, d - 0.22, 0.003, 1), at=(sx * (w / 2 - 0.12), 0.18, 0), color=inox)
    k.add('metal', box(w - 0.26, 0.02, d - 0.20, 0.002, 1), at=(0, 0.205, 0), color=inox, grain='x')
    k.add('metal', box(w - 0.02, 0.04, d - 0.03, 0.004, 1), at=(0, yt - 0.02, 0), color=inox, grain='x')
    with k.frame(at=(-w * 0.17, 0.215, 0)):
        k.add('paint', box(0.46, yt - 0.33, 0.42, 0.006, 2), at=(0, (yt - 0.33) / 2, 0), color='#e4e7e6')
        with k.frame(at=(0, (yt - 0.33) / 2, 0.21)):
            k.add('perf', plane(0.24, 0.26).move(-0.07, 0, 0.0016), color='#8b9197', cull=False, crevice=0, uv='box')
            dark(k, 0.24, 0.26, (-0.07, 0, 0.0006))
            with k.frame(at=(0.13, 0.07, 0.0)):
                gauge(k, 0.045, 0.32, 'VACUUM', rim='metal', rim_color='#8b9197', depth=0.022, sub='OF TALENT')
            with k.frame(at=(0.13, -0.045, 0.0)):
                lamp(k, 0.009, GREEN)
            text(k, 'HEPA-ISH', 0.013, at=(0.13, -0.085, 0.0), color=INK)
    hose(k, [(-w * 0.17 + 0.14, yt - 0.13, 0.0), (-w * 0.17 + 0.30, yt - 0.10, 0.0), (w * 0.10, yt - 0.22, 0.02), (w * 0.20, yt - 0.10, 0.0), (w * 0.20, yt - 0.035, 0.0)], 0.034, '#4a5157', 0.013, 0.12, seg=14)
    for i, (x, c, hh) in enumerate(((w * 0.20, '#d9b32a', 0.20), (w * 0.29, '#2f5f8f', 0.16))):
        k.add('plastic', solid(loft([[(xx, y, z) for xx, z in rrect(a, b, 0.02, 4)] for y, a, b in ((0, 0.115, 0.16), (0.01, 0.12, 0.165), (hh, 0.12, 0.165), (hh + 0.025, 0.09, 0.12))], sharp=40)), at=(x + 0.02 * i, 0.215, 0.02), color=c, uv='box')
        k.add('plastic', cyl(0.02, 0.03, seg=14, bevel=0.002).move(x + 0.02 * i, 0.215 + hh + 0.035, 0.06), color='#1b1d20')
    # chamber: stainless floor, back, end walls with a round airlock; sloped acrylic front
    y0, y1 = yt, h - 0.004
    D = d - 0.05
    xl, xr = -w / 2 + 0.075, w / 2 - 0.27
    zf0, zf1, zb = D / 2 - 0.004, D / 2 - 0.26, -D / 2
    ym = y0 + 0.055
    prof = [(zb, y0), (zf0, y0), (zf0, ym), (zf1, y1 - 0.03), (zf1 - 0.02, y1), (zb, y1)]
    t = 0.012
    for x in (xl, xr):
        k.add('metal', prism([(z, y) for z, y in prof], t, 0.002, 1).rot(y=-90), at=(x, 0, 0), color=inox, uv='box')
    W = xr - xl
    xc = (xl + xr) / 2
    k.add('paint', dense(box(W, 0.010, zf0 - zb), 0.2, 'xz'), at=(xc, y0 + 0.005, (zf0 + zb) / 2), color='#cfd6d5')
    k.add('paint', dense(box(W, y1 - y0, 0.010), 0.2, 'xy'), at=(xc, (y0 + y1) / 2, zb + 0.005), color='#dfe5e4')
    k.add('metal', box(W, 0.012, zf1 - 0.02 - zb), at=(xc, y1 - 0.006, (zf1 - 0.02 + zb) / 2), color=inox, grain='x')
    k.add('metal', box(W, ym - y0, 0.010), at=(xc, (ym + y0) / 2, zf0 - 0.005), color=inox, grain='x')
    # light bar inside at the top
    k.add('paint', box(W * 0.72, 0.022, 0.07, 0.004, 1), at=(xc, y1 - 0.024, zb + 0.16), color='#e4e7e6')
    k.add('glow', plane(W * 0.70, 0.052, axis='y').flip().move(xc, y1 - 0.0358, zb + 0.16), color=(7.0, 7.4, 7.8), cull=False, crevice=0)
    # window in a gasket frame
    A, B = np.array([ym, zf0]), np.array([y1 - 0.03, zf1])
    Lw = float(np.linalg.norm(B - A))
    slope = math.degrees(math.atan2(A[1] - B[1], B[0] - A[0]))
    gx = (-W * 0.20, W * 0.20)
    with k.frame(at=(xc, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2), rot=(-slope, 0, 0)):
        k.add('metal', prism(rrect(W + 0.012, Lw + 0.012, 0.008, 3), 0.012, 0.002, 1, holes=[rrect(W - 0.05, Lw - 0.05, 0.02, 4)]), color=inox, uv='box')
        k.add('rubber', prism(rrect(W - 0.046, Lw - 0.046, 0.021, 4), 0.016, holes=[rrect(W - 0.062, Lw - 0.062, 0.016, 4)]), color='#1b1d20', uv='box')
        k.add('clear', plane(W - 0.05, Lw - 0.05), color=(0.045, 0.05, 0.052), cull=False, crevice=0)
        bolt_row(k, [(s * (W / 2 - 0.010), yy * Lw) for s in (-1, 1) for yy in (-0.42, -0.14, 0.14, 0.42)] + [(xx * W, s * (Lw / 2 - 0.009)) for s in (-1, 1) for xx in (-0.36, -0.12, 0.12, 0.36)], 0.0055, z=0.006)
        for q, x in enumerate(gx):  # glove ports
            k.add('metal', lathe([(0.106, -0.002), (0.106, 0.014), (0.10, 0.022), (0.088, 0.022), (0.082, 0.014), (0.082, 0.0005)], 36, sharp=40).rot(x=90).move(x, -Lw * 0.10, 0), color='#dfe3e5', uv='box')
            k.add('rubber', torus(0.0935, 0.0055, 32, 8).rot(x=90).move(x, -Lw * 0.10, 0.022), color='#1b1d20')
    # gauntlets: reach in, hands half closed round the specimen
    R = np.array([[1, 0, 0], [0, math.cos(slope * DEG), math.sin(slope * DEG)], [0, -math.sin(slope * DEG), math.cos(slope * DEG)]])
    ctr = np.array([xc, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2])
    for q, x in enumerate(gx):
        s = -1 if q == 0 else 1
        P = ctr + R @ np.array([x, -Lw * 0.10, 0.0])
        nin = R @ np.array([0, 0, -1.0])
        wrist = np.array([xc + s * 0.112, y0 + 0.115, zf0 - 0.36 + 0.02 * q])
        path = catmull([P + nin * -0.012, P + nin * 0.05, (P + wrist) / 2 + (0, 0.004, -0.02), wrist, wrist + (-s * 0.020, -0.012, -0.035)], 6)
        n = len(path)
        rad = lambda t: (0.080 - 0.047 * min(1, t * 1.15) ** 0.7) * (1 + 0.035 * math.sin(t * 60) * min(1.0, t * 7)) / 0.080
        slv = tube(path, 0.080, 24, smooth=0, caps=None, scale=rad).shade(sharp=70)
        k.add('rubber', slv, color=glove, uv='box', cull=False)
        k.add('rubber', tube(path, 0.0795, 24, smooth=0, caps=None, scale=rad).shade(sharp=70).flip(), color='#0c0d0e', uv='box', cull=False)   # looking down the sleeve from outside
        hand = path[-1]
        hd = np.array([-s * 0.30, -0.46, -0.84])
        hd /= np.linalg.norm(hd)
        side = np.cross(hd, (0, 1, 0))
        side /= np.linalg.norm(side)
        upv = np.cross(side, hd)
        palm = [[tuple(hand + hd * a + side * x_ * ww + upv * y_ * tt) for x_, y_ in ellipse(1, 1, 12)] for a, ww, tt in ((-0.016, 0.062, 0.058), (0.012, 0.074, 0.046), (0.045, 0.088, 0.040), (0.072, 0.084, 0.034), (0.082, 0.070, 0.026))]
        k.add('rubber', solid(loft(palm, sharp=80)), color=glove, uv='box')
        for f in range(4):
            o = hand + hd * 0.074 + side * (f - 1.5) * 0.0205
            L = (0.062, 0.072, 0.068, 0.054)[f]
            curl = 0.7 + 0.12 * f
            p = [o, o + hd * L * 0.42 - upv * L * 0.08 * curl, o + hd * L * 0.72 - upv * L * 0.36 * curl, o + hd * L * 0.80 - upv * L * 0.72 * curl]
            k.add('rubber', tube(p, 0.0118, 9, smooth=3, caps='round', scale=lambda t: 1.0 - 0.22 * t), color=glove, uv='box')
        o = hand + hd * 0.022 + side * (0.036 * -s)
        k.add('rubber', tube([o, o + side * (-s) * 0.026 + hd * 0.020 - upv * 0.012, o + side * (-s) * 0.022 + hd * 0.052 - upv * 0.030], 0.0135, 9, smooth=3, caps='round'), color=glove, uv='box')
    # the specimen: one paper clip on a pedestal under a tiny bell jar
    with k.frame(at=(xc, y0 + 0.010, zf0 - 0.47)):
        k.add('gloss', lathe([(0, 0), (0.05, 0), (0.05, 0.008), (0.042, 0.016), (0.042, 0.05), (0.05, 0.058), (0.05, 0.064), (0, 0.064)], 26, sharp=40), color='#e9ebe8')
        clip = fillet([(-0.006, 0, 0.0), (-0.006, 0.030, 0.0), (0.006, 0.030, 0.0), (0.006, -0.006, 0.0), (-0.0095, -0.006, 0.0), (-0.0095, 0.036, 0.0), (0.0095, 0.036, 0.0), (0.0095, 0.004, 0.0)], 0.0055, 4)
        k.add('chrome', tube(np.asarray(clip) * 1.25, 0.0012, 6, smooth=0), at=(0, 0.074, 0), rot=(-14, 18, 5), color='#dfe3e5')
        k.add('clear', lathe([(0.040, 0.064), (0.040, 0.11), (0.032, 0.135), (0.014, 0.147), (0.006, 0.149), (0.006, 0.156), (0.009, 0.162), (0, 0.166)], 24, sharp=60), color=GLASS, cull=False, crevice=0)
        with k.frame(at=(0, 0.032, 0.0425)):
            k.add('paper', plane(0.05, 0.018), color='#f2d24a', cull=False, crevice=0)
            text(k, 'IT BENDS', 0.0075, at=(0, 0, 0), color=INK, seg=1)
    # tools on a rail inside, a thermometer strip
    for i, x in enumerate((-0.40, -0.33, 0.36)):
        with k.frame(at=(xc + x * W, y0 + 0.27, zb + 0.02)):
            k.add('metal', rod((0, 0.04, -0.01), (0, 0.045, 0.02), 0.003, 6), color='#8b9197')
            if i == 0:
                k.add('chrome', bar((0, 0.035, 0.012), (0.004, -0.10, 0.012), 0.006, 0.002, 0.0005), color=C.steel)
                k.add('chrome', bar((0.0, 0.035, 0.014), (-0.006, -0.10, 0.014), 0.006, 0.002, 0.0005), color=C.steel)
            elif i == 1:
                k.add('plastic', rod((0, 0.03, 0.012), (0, -0.04, 0.012), 0.006, 8), color='#c23b2e')
                k.add('chrome', rod((0, -0.04, 0.012), (0, -0.11, 0.012), 0.0018, 6), color=C.steel)
            else:
                k.add('plastic', box(0.10, 0.13, 0.006, 0.003, 1), at=(0, -0.02, 0.006), color='#f1f2f0')
                lines(k, [('DAYS WITHOUT', 0.8), ('INCIDENT', 0.8), ('0', 3.0)], 0.0135, (0, -0.02, 0.0092), INK, fit=0.085)
    # airlock drum on the right with a spoked door, purge valves, control pad
    ya = (y0 + y1) / 2 - 0.015
    ra = min(0.155, (y1 - y0) * 0.33)
    za = -0.05
    with k.frame(at=(xr + 0.006, ya, za), rot=(0, 0, -90)):
        L = w / 2 - xr - 0.03
        k.add('metal', lathe([(ra * 1.18, 0), (ra * 1.18, 0.012), (ra, 0.014), (ra, L - 0.05), (ra * 1.12, L - 0.048), (ra * 1.12, L - 0.03)], 36, sharp=40), color=inox)
        k.add('metal', lathe([(ra * 1.12, L - 0.028), (ra * 1.14, L - 0.026), (ra * 1.14, L - 0.012), (ra * 1.08, L - 0.004), (ra * 0.6, L), (0, L + 0.002)], 36, sharp=40), color='#dfe3e5')
        k.add('rubber', cyl(ra * 1.10, 0.004, seg=36, caps='none').move(y=L - 0.029), color='#1b1d20')
        with k.frame(at=(0, L + 0.004, 0)):
            handwheel(k, min(0.075, ra * 0.5), '#2b2f34', spokes=3, seg=24, dish=0.12)
        bolt_row_ring(k, ra * 1.09, 0.013, 10, 0.006)
    for i, z in enumerate((za - 0.10, za + 0.06, za + 0.12)):
        x = xr + 0.10 + 0.03 * (i % 2)
        if i < 2:
            k.add('metal', rod((x, y0 - 0.02, z + 0.02), (x, y0 + 0.055, z + 0.02), 0.007, 8), color=inox)
    with k.frame(at=(xr + 0.135, y1 - 0.075, zf1 - 0.02), rot=(-18, 0, 0)):
        k.add('metal', box(0.03, 0.05, 0.10, 0.003, 1), at=(-0.05, -0.02, -0.05), color=inox)
        k.add('plastic', box(0.20, 0.115, 0.035, 0.006, 2), color='#e4e7e6')
        k.add('gloss', prism(rrect(0.115, 0.062, 0.004, 2), 0.001).drop('nz').move(-0.03, 0.012, 0.018), color='#05080a', uv='box')
        seven(k, '-250', 0.026, (0.5, 1.9, 3.8), at=(-0.034, 0.018, 0.0188))
        text(k, 'PASCAL (NICE GUY)', 0.0065, at=(-0.03, -0.008, 0.0188), color=(0.4, 1.4, 2.8), slot='glow', seg=1, fit=0.10)
        for i, c in enumerate(('#2c9a55', '#e0a81e', '#c23023')):
            k.add('plastic', cyl(0.0085, 0.006, seg=12, axis='z', caps='top').move(0.06, 0.030 - i * 0.025, 0.019), color=c)
    # warnings on the sill
    warn(k, 0.05, 'bang', at=(xl + 0.06, (y0 + ym) / 2, zf0 + 0.0002))
    text(k, 'OFFICE SUPPLIES - LEVEL 4 CONTAINMENT', 0.017, at=(xc, (y0 + ym) / 2, zf0), color='#a3261c', fit=W * 0.70)
    # left end: capped transfer port fills the box
    with k.frame(at=(xl - 0.006, ya, za), rot=(0, 0, 90)):
        k.add('metal', lathe([(0.10, 0), (0.10, 0.012), (0.085, 0.014), (0.085, 0.045), (0.094, 0.047), (0.094, 0.058), (0.05, 0.062), (0, 0.062)], 28, sharp=40), color=inox)
        for a in (0, 120, 240):
            k.add('metal', box(0.022, 0.028, 0.03, 0.003, 1).move(0, 0.048, 0.094).rot(y=a), color='#8b9197')


# ═════════════════════════════ warning beacon ═════════════════════════════

@kind('warningBeacon', budget=5000, hangs=True)
def warning_beacon(k: Kit) -> None:
    """Stands on y = 0 of its box (a shelf, a wall bracket, a machine). `color` = the light itself.
    0 red rotating lamp: fluted lens, mirror inside, junction-box foot (104, 106, 107)
    1 amber strobe in a wire cage on a cast base (104, 103)
    2 three-stage signal column on a pole (107, 103, 106) · colour = the stage that is lit
    3 flat blue light ring on a graphite puck (106, 107 barrier, 110 war room)"""
    with k.frame(at=(0, k.y0, 0)):
        [_beacon_rotary, _beacon_strobe, _beacon_stack, _beacon_puck][k.v % 4](k)


def _lens(k: Kit, prof, col: Color, L, y0, y1, hot=0.5, seg=40, flutes=0.03, core=0.35, rows=12, dark_=0.42, beam=None, ribs=0) -> None:
    """Coloured lens lit from inside. The light is painted per vertex: brightest around the bulb height `hot`, darker in
    every second flute (or horizontal rib), `beam` = (azimuth, half width) of the mirror's hot spot."""
    base = k.y0
    p = np.asarray(prof, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    t = np.unique(np.concatenate([np.linspace(0, s[-1], rows + 1), s]))
    t = t[np.concatenate([[True], np.diff(t) > s[-1] / rows * 0.3])]
    pr = [(float(np.interp(q, s, p[:, 0])), float(np.interp(q, s, p[:, 1]))) for q in t]
    if prof[-1][0] < 1e-6:
        pr[-1] = (0.0, prof[-1][1])
    R0 = p[:, 0].max()
    rowy = np.array([y for _, y in pr])

    def lum(P, N):
        y = P[:, 1] - base
        q = (y - y0) / (y1 - y0)
        a = np.arctan2(P[:, 0], P[:, 2])
        m = 0.20 + 0.90 * np.exp(-((q - hot) / core) ** 2)
        if ribs:
            i = np.abs(rowy[None] - y[:, None]).argmin(1)
            m = m * np.where(i % 2, 1.0, dark_)
        elif flutes:
            i = np.round(a / (TAU / seg)).astype(int)
            m = m * np.where(i % 2, dark_ + (1 - dark_) * np.clip(1 - np.hypot(P[:, 0], P[:, 2]) / R0, 0, 1), 1.0)
        if beam:
            da = (a - beam[0] * DEG + math.pi) % TAU - math.pi
            m = m * (0.55 + 2.0 * np.exp(-(da / (beam[1] * DEG)) ** 2 - ((q - hot) / (core * 0.75)) ** 2))
        return m
    g = lathe(pr, seg, sharp=60)
    if flutes:
        def fl(v):
            a = np.round(np.arctan2(v[:, 0], v[:, 2]) / (TAU / seg)).astype(int)
            m = 1 - flutes * (a % 2)
            return np.stack([v[:, 0] * m, v[:, 1], v[:, 2] * m], 1)
        g = g.deform(fl)
    k.add('glow', g, color=col.shade(L), vcol=lum, cull=False, crevice=0)
    k.add('clear', lathe([(r * 1.02 + 0.0006, y + 0.0004) for r, y in prof], 28, sharp=80), color=(0.04, 0.035, 0.03), cull=False, crevice=0)


def _beacon_rotary(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#ff2a14')
    R = min(w, d) / 2 - 0.004
    # square junction box with gland and four screws, then the turned foot
    bh = h * 0.20
    s = R * 2
    k.add('paint', prism(rrect(s, s, R * 0.22, 4), bh, 0.003, 2).rot(x=90), at=(0, bh / 2, 0), color='#3a4046', uv='box')
    k.add('rubber', prism(rrect(s * 0.985, s * 0.985, R * 0.2, 4), 0.0022).rot(x=90), at=(0, bh * 0.72, 0), color='#15171a', uv='box')
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.add('metal', bolt_geo(0.0045, 0.0032, washer=False).rot(x=-90).move(sx * s * 0.42, bh, sz * s * 0.42), color='#a4a9ae', uv='box')
    with k.frame(at=(0, bh * 0.42, s / 2)):
        plate(k, s * 0.56, bh * 0.42, ['MILD ALARM'], 0.0082, bg='#d9dcdf', screws=False)
    k.add('plastic', prism([(0.011 * math.cos(i * 60 * DEG), 0.011 * math.sin(i * 60 * DEG)) for i in range(6)], 0.008, 0.001, 1).rot(y=90).move(s / 2 - 0.001, bh * 0.4, 0), color='#17191b', uv='box')
    k.add('metal', lathe([(R * 0.98, bh - 0.002), (R * 0.98, bh + 0.006), (R * 0.86, bh + 0.012), (R * 0.84, bh + 0.030), (R * 0.90, bh + 0.034), (R * 0.90, bh + 0.042), (R * 0.80, bh + 0.044)], 36, sharp=40), color='#b4b9bd')
    y0 = bh + 0.042
    H = h - y0 - 0.002
    r = R * 0.80
    prof = [(r, y0), (r, y0 + H * 0.55)] + [(r * math.cos(a * DEG), y0 + H * 0.55 + H * 0.45 * math.sin(a * DEG)) for a in np.arange(9, 90, 9)] + [(0, y0 + H)]
    _lens(k, prof, col, 0.24, y0, y0 + H, 0.40, 44, 0.035, 0.42, 14, beam=(24, 34))
    for yy in (y0 + 0.004, y0 + H * 0.55):
        k.add('chrome' if yy < y0 + 0.01 else 'metal', torus(r * 1.012, 0.0022, 36, 6).move(y=yy), color='#8b9197')


def _beacon_strobe(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#ff9a1e')
    R = min(w, d) / 2 - 0.004
    k.add('paint', lathe([(R * 0.97, 0), (R, 0.004), (R, 0.012), (R * 0.93, 0.018), (R * 0.72, 0.026), (R * 0.70, h * 0.22), (R * 0.80, h * 0.235), (R * 0.80, h * 0.27), (R * 0.62, h * 0.28)], 36, sharp=40), color='#d9a326', vcol=grime(k, 0.7, 0.1, mottle=0.2, freq=20))
    for i in range(3):
        a = (30 + 120 * i) * DEG
        k.add('metal', bolt_geo(0.0065, 0.005).rot(x=-90).move(math.cos(a) * R * 0.85, 0.0195, math.sin(a) * R * 0.85), color='#8b9197', uv='box')
    y0, H = h * 0.275, h * 0.66
    r = R * 0.62
    prof = [(r, y0), (r * 1.02, y0 + H * 0.3), (r, y0 + H * 0.52)] + [(r * math.cos(a * DEG) ** 0.85, y0 + H * 0.52 + H * 0.48 * math.sin(a * DEG)) for a in (12, 24, 36, 48, 60, 71, 81)] + [(0, y0 + H)]
    _lens(k, prof, col, 0.36, y0, y0 + H, 0.42, 30, 0.0, 0.42, 19, 0.50, ribs=1)
    # cage: four bent bars, two hoops, padlock lug
    gs = []
    rc = R * 0.88
    for i in range(4):
        a = (45 + 90 * i) * DEG
        c, s_ = math.cos(a), math.sin(a)
        p = [(R * 0.755, h * 0.262), (rc * 0.97, h * 0.285), (rc, h * 0.36), (rc, h * 0.72), (rc * 0.72, h * 0.93), (rc * 0.18, h - 0.004)]
        gs.append(tube(catmull([(c * q, y, s_ * q) for q, y in p], 4), 0.0028, 6, smooth=0, caps=None)._like(uv=None))
    for y, q in ((h * 0.272, 0.86), (h * 0.42, 1.0), (h * 0.68, 1.005)):
        gs.append(torus(rc * q, 0.0026, 32, 6).move(y=y)._like(uv=None))
    gs.append(torus(rc * 0.18, 0.0028, 14, 6).move(y=h - 0.004)._like(uv=None))
    k.add('metal', join(gs), color='#a4a9ae', uv='box', crevice=0.3)
    text_round(k, 'PANIC', 0.016, R * 0.713, at=(0, h * 0.155, 0), color=INK, fit=R * 1.0, weight=0.2)


def _beacon_stack(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#ff3a1c')
    R = min(w, d) / 2 - 0.004
    k.add('plastic', lathe([(R * 0.98, 0), (R, 0.003), (R, 0.012), (R * 0.9, 0.019), (R * 0.42, 0.024), (0.020, 0.036), (0.018, 0.036)], 36, sharp=40), color='#23272b')
    for i in range(3):
        a = (90 + 120 * i) * DEG
        k.add('metal', bolt_geo(0.006, 0.0045).rot(x=-90).move(math.cos(a) * R * 0.72, 0.0212, math.sin(a) * R * 0.72), color='#a4a9ae', uv='box')
    yp = h * 0.30
    k.add('metal', cyl(0.0135, yp - 0.03, seg=18).move(y=(yp + 0.03) / 2), color='#c9ced1')
    r = min(0.036, R * 0.42)
    n = 3
    sh = (h - yp - 0.030) / n
    k.add('plastic', lathe([(0.0135, yp - 0.018), (r * 0.7, yp - 0.012), (r * 1.06, yp), (r * 1.06, yp + 0.006), (r * 0.93, yp + 0.0072)], 30, sharp=40), color='#23272b')
    y = yp + 0.006
    for i in range(n):  # green, amber, red from the bottom; the lit one takes the accent
        lit = i == n - 1
        prof = [(r, y + 0.001), (r, y + sh - 0.007)]
        if lit:
            _lens(k, prof, col, 0.42, y, y + sh, 0.5, 36, 0.04, 0.55, 4)
        else:
            c = ((0.03, 0.30, 0.10), (0.55, 0.26, 0.02))[i]
            g = lathe([(r * (1 - 0.0), a) for a in (y + 0.001, y + sh - 0.007)], 36)

            def fl(p):
                a = np.round(np.arctan2(p[:, 0], p[:, 2]) / (TAU / 36)).astype(int)
                m = 1 - 0.04 * (a % 2)
                return np.stack([p[:, 0] * m, p[:, 1], p[:, 2] * m], 1)
            k.add('gloss', g.deform(fl).shade(sharp=8), color=c, uv='box')
        k.add('plastic', lathe([(r * 0.93, y + sh - 0.0072), (r * 1.06, y + sh - 0.006), (r * 1.06, y + sh), (r * 0.93, y + sh + 0.0012)], 30, sharp=40), color='#23272b')
        y += sh
    k.add('plastic', lathe([(r * 1.06, y - 0.001), (r * 1.06, y + 0.010), (r * 0.9, y + 0.018), (r * 0.4, y + 0.022), (0, y + 0.0225)], 28, sharp=40), color='#23272b')
    with k.frame(at=(0.014, h * 0.20, 0.004)):
        tag(k, 0.046, 0.032, ['RED = FRIDAY'], 0.0052, bg='#f0c23a', string=0.010, roll=6)


def _beacon_puck(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#2f8fff')
    R = min(w, d) / 2 - 0.003
    # stem and foot in graphite, floating light ring, black glass cap
    k.add('metal', lathe([(R * 0.80, 0), (R * 0.82, 0.003), (R * 0.82, 0.010), (R * 0.74, 0.014), (R * 0.30, 0.020), (R * 0.22, 0.034), (R * 0.20, h * 0.44), (R * 0.30, h * 0.52), (R * 0.84, h * 0.60)], 40, sharp=40), color='#4a5157')
    y0 = h * 0.60
    k.add('plastic', lathe([(R * 0.84, y0), (R * 0.93, y0 + 0.004), (R * 0.93, y0 + 0.012), (R * 0.88, y0 + 0.0125)], 48, sharp=40), color='#17191b')
    y1, y2 = y0 + 0.012, h - 0.026
    base = k.y0

    def lum(P, N):
        t = (P[:, 1] - base - y1) / (y2 - y1)
        a = np.round(np.arctan2(P[:, 0], P[:, 2]) / (TAU / 48)).astype(int)
        return (0.30 + 0.80 * np.sin(np.clip(t, 0, 1) * math.pi)) * np.where(a % 2, 0.52, 1.0)
    k.add('glow', lathe([(R * 0.90, y1), (R * 0.955, y1 + (y2 - y1) * 0.25), (R * 0.97, (y1 + y2) / 2), (R * 0.955, y2 - (y2 - y1) * 0.25), (R * 0.90, y2)], 48, sharp=80), color=col.shade(0.50), vcol=lum, cull=False, crevice=0)
    k.add('clear', lathe([(R * 0.92, y1), (R * 0.978, y1 + (y2 - y1) * 0.25), (R * 0.995, (y1 + y2) / 2), (R * 0.978, y2 - (y2 - y1) * 0.25), (R * 0.92, y2)], 48, sharp=80), color=(0.05, 0.06, 0.07), cull=False, crevice=0)
    k.add('gloss', lathe([(R * 0.88, y2 - 0.0005), (R * 0.93, y2), (R * 0.965, y2 + 0.003), (R * 0.97, y2 + 0.009), (R * 0.945, y2 + 0.016), (R * 0.88, h - 0.0055), (R * 0.74, h - 0.002), (0, h)], 56, sharp=60), color='#0c0e10')
    k.add('glow', arc_band(R * 0.30, R * 0.33, 0, 300, 28).rot(x=-90).move(y=h - 0.0010), color=col.shade(2.2), cull=False, crevice=0)
    with k.frame(at=(0, h - 0.0012, 0), rot=(-90, 0, 0)):
        text(k, '!', R * 0.26, at=(0, 0, 0.0004), color=col.shade(2.2), slot='glow')


# ═════════════════════════════ cameras ═════════════════════════════

@kind('cctvCamera', budget=6500, hangs=True)
def cctv_camera(k: Kit) -> None:
    """Back of the box (−Z) = wall, looking toward +Z and down; variant 4 hangs from the top (ceiling).
    0 white bullet camera with sun hood and infrared ring (106, 107, 101) · colour = housing
    1 smoked dome on a wall arm (106, 109, 110) · colour = housing
    2 boxy camera of the 1970s with a long lens and a red eye (103, 105, 104) · colour = housing
    3 opera glasses: brass twin-lens camera for the theatre of security (106 lobby, 101) · colour = leather
    4 ceiling dome (all)"""
    k.gap = 0.045  # small things on an arm: nobody walks into them
    [_cam_bullet, _cam_dome, _cam_retro, _cam_opera, _cam_ceiling][k.v % 5](k)


def _cam_lens(k: Kit, r, irs=0, body: Col = '#101214') -> None:
    """Front element facing +Z at the origin: recessed barrel rings, coated glass, optional infrared diodes."""
    k.add('plastic', lathe([(r * 1.04, -0.005), (r * 1.0, -0.0012), (r * 1.0, 0.0), (r * 0.98, 0.002), (r * 0.62, 0.0012), (r * 0.56, -0.004), (r * 0.46, -0.006)], 24, sharp=40).rot(x=90), color=body, uv='box')
    k.add('plastic', lathe([(r * 0.46, -0.006), (r * 0.40, -0.010), (0, -0.010)], 20, sharp=40).rot(x=90), color='#050607', uv='box')
    k.add('gloss', lathe([(r * 0.40, -0.0095), (r * 0.30, -0.0062), (r * 0.16, -0.0044), (0, -0.0038)], 18, sharp=80).rot(x=90), color=(0.018, 0.022, 0.05), uv='box', crevice=0)
    zg = lambda q: -0.0095 + 0.0057 * (1 - (q / 0.40) ** 2)
    k.add('glow', arc_band(r * 0.24, r * 0.32, -78, -18, 5, zg(0.28) + 0.0006), color=(0.10, 0.16, 0.34), cull=False, crevice=0)
    k.add('glow', arc_band(r * 0.20, r * 0.25, 112, 150, 3, zg(0.22) + 0.0006), color=(0.12, 0.05, 0.16), cull=False, crevice=0)
    k.add('glow', prism(rrect(r * 0.10, r * 0.13, r * 0.02, 1), 0.0001).drop('nz px nx py ny').rot(z=18).move(-r * 0.12, r * 0.14, zg(0.18) + 0.0009), color=(0.5, 0.6, 0.8), cull=False, crevice=0)
    for i in range(irs):
        a = (i + 0.5) * TAU / irs
        k.add('gloss', sphere(r * 0.075, 7, 3, 0, 90).rot(x=90).move(math.cos(a) * r * 0.80, math.sin(a) * r * 0.80, 0.0012), color='#3a1418', uv='box', crevice=0)


def _wall_plate(k: Kit, z, y, r, col, slot='paint') -> None:
    k.add(slot, lathe([(r, 0), (r, 0.006), (r * 0.93, 0.010), (0, 0.010)], 26, sharp=40).rot(x=90).move(0, y, z), color=col, uv='box')
    k.add('metal', join([bolt_geo(0.0034, 0.0025, washer=False).rot(z=20 * i).move(math.cos((45 + 90 * i) * DEG) * r * 0.74, y + math.sin((45 + 90 * i) * DEG) * r * 0.74, z + 0.010) for i in range(4)]), color='#a4a9ae', uv='box')


def _cam_bullet(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#eceeec')
    zb = -d / 2
    rp = min(0.050, h * 0.27)
    yp = -h / 2 + rp + 0.003
    _wall_plate(k, zb, yp, rp, col)
    rb = min(0.040, w * 0.27)
    L = d * 0.60
    c = np.array([0, h / 2 - rb - 0.024, d / 2 - L / 2 - 0.030])
    # cast arm with ball joint and cable
    k.add('paint', sweep(rrect(0.024, 0.030, 0.009, 3), catmull([(0, yp, zb + 0.008), (0, yp, zb + 0.045), (0, yp + 0.02, zb + 0.085), (0, c[1] - rb - 0.012, c[2] - L * 0.14)], 5), up=(1, 0, 0), scale=lambda t: 1.15 - 0.3 * t), color=col, uv='box')
    k.add('metal', sphere(0.0145, 14, 8).move(0, c[1] - rb - 0.006, c[2] - L * 0.13), color='#b4b9bd')
    with k.frame(at=tuple(c), rot=(-9 * -1, 0, 0)):
        k.add('paint', lathe([(0, -L / 2), (rb * 0.62, -L / 2), (rb * 0.92, -L / 2 + 0.010), (rb, -L / 2 + 0.022), (rb, L * 0.30), (rb * 1.045, L * 0.31), (rb * 1.045, L * 0.36), (rb, L * 0.37), (rb, L / 2 - 0.004), (rb * 0.96, L / 2)], 30, sharp=40).rot(x=90), color=col, uv='box')
        with k.frame(at=(0, 0, L / 2 - 0.0015)):
            _cam_lens(k, rb * 0.95, 14)
        # sun hood: bent sheet on two screws, slightly forward
        a = np.linspace(-62, 62, 13)
        rh = rb + 0.0075
        for r_, flip in ((rh, False), (rh - 0.0016, True)):
            g = sheet(np.array([[(math.sin(q * DEG) * r_, math.cos(q * DEG) * r_, z) for q in a] for z in (-L * 0.36, L / 2 + 0.024)]))
            n_ = g.face_normals()[0]
            up = (n_ @ np.array([0, 1.0, 0])).mean() > 0
            k.add('paint', g if up != flip else g.flip(), color=col.shade(0.97), uv='box', cull=False)
        k.add('paint', prism([(rh * math.sin(q * DEG), rh * math.cos(q * DEG)) for q in a] + [((rh - 0.0016) * math.sin(q * DEG), (rh - 0.0016) * math.cos(q * DEG)) for q in a[::-1]], 0.0012).move(z=L / 2 + 0.0236), color=col, uv='box')
        for z in (-L * 0.22, L * 0.20):
            k.add('metal', bolt_geo(0.004, 0.003).rot(x=-90).move(0, rh, z), color='#a4a9ae', uv='box')
        k.add('glow', plane(0.003, 0.003).move(rb * 0.0, -rb * 0.80, L / 2 + 0.0012), color=RED, cull=False, crevice=0, blink=(0.8, 0.3))
        with k.frame(at=(rb * 0.99, 0, -L * 0.05), rot=(0, 90, 0)):
            text(k, 'HI KEVIN', 0.0085, color='#5a6168', seg=1, lift=0.0012)
    k.add('rubber', tube([(0, c[1] - 0.012, c[2] - L / 2 + 0.004), (0.004, c[1] - 0.03, c[2] - L / 2 - 0.028), (0.016, yp + 0.030, zb + 0.050), (0.012, yp + 0.018, zb + 0.008)], 0.0036, 7, smooth=6), color='#d9dbd9', uv='box')


def _cam_dome(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#d9dcdc')
    zb = -d / 2
    R = min(w / 2 - 0.004, 0.09)
    yp = h / 2 - 0.034
    k.add('paint', prism(rrect(0.075, 0.062, 0.008, 3), 0.010, 0.002, 1), at=(0, yp, zb + 0.005), color=col, uv='box')
    k.add('metal', join([bolt_geo(0.0034, 0.0025, washer=False).move(sx * 0.028, yp + sy * 0.021, zb + 0.010) for sx in (-1, 1) for sy in (-1, 1)]), color='#a4a9ae', uv='box')
    zc = d / 2 - R - 0.004
    k.add('paint', tube(fillet([(0, yp, zb + 0.008), (0, yp, zc), (0, yp - 0.05, zc)], 0.026, 6), 0.0145, 16, smooth=0), color=col, uv='box')
    y = yp - 0.018
    k.add('paint', lathe([(R * 0.98, y - 0.062), (R, y - 0.058), (R, y - 0.044), (R * 0.95, y - 0.036), (R * 0.62, y - 0.020), (R * 0.32, y - 0.012), (0.016, y - 0.004), (0, y - 0.004)], 36, sharp=40).move(z=zc), color=col, uv='box')
    yb = y - 0.060
    Hd = min(R * 0.86, yb + h / 2 - 0.002)
    # eye behind smoked glass
    k.add('plastic', disc(R * 0.92, 28).flip().move(0, yb + 0.002, zc), color='#0c0d0f', cull=False, crevice=0, uv='box')
    with k.frame(at=(0, yb - Hd * 0.34, zc + 0.012), rot=(38, -24, 0)):
        k.add('plastic', sphere(R * 0.42, 24, 14), color='#24282c')
        zl = R * 0.42 + 0.0105                                   # the glass lies in front of the ball, not in it
        k.add('metal', lathe([(R * 0.31, 0), (R * 0.31, zl - R * 0.27 - 0.002), (R * 0.295, zl - R * 0.27), (R * 0.27, zl - R * 0.27)], 26, sharp=40).rot(x=90).move(z=R * 0.27), color='#8b9197', uv='box')
        with k.frame(at=(0, 0, zl)):
            _cam_lens(k, R * 0.275, 6)
    k.add('clear', lathe([(0, yb - Hd)] + [(R * 0.94 * math.cos(a * DEG), yb + Hd * math.sin(a * DEG)) for a in range(-84, 1, 7)], 48, sharp=80).move(z=zc), color=(0.035, 0.038, 0.045), cull=False, crevice=0)
    k.add('paint', torus(R * 0.955, 0.0042, 36, 6).move(0, yb, zc), color=col.shade(0.92))
    k.add('glow', disc(0.0018, 7).flip().move(R * 0.6, yb + 0.0010, zc + R * 0.4), color=RED, cull=False, crevice=0)


def _cam_retro(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#b9b19a')
    zb = -d / 2
    # cast wall bracket with a knuckle
    k.add('paint', prism(rrect(0.062, 0.085, 0.006, 2), 0.010, 0.002, 1), at=(0, -h / 2 + 0.046, zb + 0.005), color='#3a3f45', uv='box')
    for sy in (-1, 1):
        k.add('metal', bolt_geo(0.0055, 0.004).move(0, -h / 2 + 0.046 + sy * 0.032, zb + 0.010), color='#8b9197', uv='box')
    bh, bw, L = min(0.082, h * 0.45), min(0.082, w * 0.52), d * 0.50
    yc = h / 2 - bh / 2 - 0.020
    zc = zb + 0.055 + L / 2
    k.add('paint', prism(round_poly([(zb + 0.008, -h / 2 + 0.024), (zb + 0.030, -h / 2 + 0.024), (zc + 0.012, yc - bh / 2 - 0.020), (zc + 0.012, yc - bh / 2 - 0.004), (zc - 0.030, yc - bh / 2 - 0.004), (zb + 0.008, -h / 2 + 0.072)], 0.006, 2), 0.020, 0.0025, 1).rot(y=-90), color='#3a3f45', uv='box')
    k.add('metal', cyl(0.013, 0.034, seg=14, bevel=0.002, axis='x').move(0, yc - bh / 2 - 0.013, zc), color='#8b9197')
    with k.frame(at=(0, yc, zc), rot=(6, 0, 0)):
        k.add('paint', box(bw, bh, L, 0.004, 2), color=col, vcol=None)
        # ribbed cover, vents, top seam, brand plate, lamp hood
        k.add('paint', box(bw + 0.003, 0.004, L + 0.003, 0.001, 1), at=(0, bh * 0.26, 0), color=col.shade(0.86))
        for s in (-1, 1):
            with k.frame(at=(s * bw / 2, -bh * 0.12, -L * 0.22), rot=(0, 90 * s, 0)):
                hw.louvres(k, L * 0.36, 5, 0.0085, 0.003)
            with k.frame(at=(s * bw / 2, -bh * 0.10, L * 0.24), rot=(0, 90 * s, 0)):
                plate(k, 0.058, 0.020, ['PRYVISION'], 0.0068, slot='metal', screws=False)
        for i in range(5):
            k.add('paint', box(bw * 0.72, 0.003, 0.006, 0.0008, 1), at=(0, bh / 2 + 0.0012, -L * 0.36 + i * 0.013), color=col.shade(0.9))
        k.add('plastic', prism(rrect(bw - 0.008, bh - 0.008, 0.004, 2), 0.004, 0.001, 1).drop('nz').move(z=L / 2 + 0.001), color='#26292d', uv='box')
        with k.frame(at=(bw * 0.30, bh * 0.30, L / 2 + 0.003)):
            lamp(k, 0.0062, (3.0, 0.10, 0.04), True, blink=(0.7, 0.1))
        # stepped lens with knurled rings and depth marks
        rl = min(0.031, bh * 0.40)
        zl = L / 2 + 0.003
        Lz = d / 2 - (zc + zl) - 0.006
        with k.frame(at=(-bw * 0.04, -bh * 0.04, zl)):
            k.add('metal', lathe([(rl * 0.96, 0), (rl * 0.96, Lz * 0.18), (rl * 0.88, Lz * 0.2), (rl * 0.88, Lz * 0.26)], 28, sharp=40).rot(x=90), color='#8b9197', uv='box')
            kn = [(rl * (1.0 if i % 2 else 0.95) * math.cos(i * TAU / 40), rl * (1.0 if i % 2 else 0.95) * math.sin(i * TAU / 40)) for i in range(40)]
            k.add('plastic', prism(kn, Lz * 0.26, sharp=10).move(z=Lz * 0.39), color='#1b1d20', uv='box')
            k.add('metal', lathe([(rl * 0.86, Lz * 0.52), (rl * 0.86, Lz * 0.66), (rl * 1.0, Lz * 0.70), (rl * 1.0, Lz * 0.98), (rl * 0.94, Lz)], 28, sharp=40).rot(x=90), color='#2b2e33', uv='box')
            k.add('paint', cyl(rl * 0.866, 0.0016, seg=26, caps='none', axis='z').move(z=Lz * 0.59), color='#e9e4d4')
            with k.frame(at=(0, 0, Lz - 0.001)):
                _cam_lens(k, rl * 0.94)
    k.add('rubber', tube([(bw * 0.2, yc - bh * 0.1, zc - L / 2 + 0.004), (bw * 0.2, yc - bh * 0.2, zc - L / 2 - 0.026), (bw * 0.42, yc - bh * 0.8, zb + 0.026), (bw * 0.35, -h / 2 + 0.012, zb + 0.012), (bw * 0.3, -h / 2 + 0.006, zb + 0.004)], 0.0042, 7, smooth=6), color=C.rubber, uv='box')


def _cam_opera(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    leather = k.accent('#6a1f26')
    zb = -d / 2
    # rosette on the wall, S-scroll arm
    ry = -h / 2 + 0.050
    k.add('brass', lathe([(0.046, 0), (0.046, 0.004), (0.040, 0.008), (0.034, 0.008), (0.028, 0.014), (0.014, 0.018), (0, 0.018)], 32, sharp=35).rot(x=90).move(0, ry, zb), color='#ffffff', uv='box')
    for i in range(12):
        a = i * TAU / 12
        k.add('brass', sphere(0.0032, 7, 3, 0, 90).rot(x=90).move(math.cos(a) * 0.0405, ry + math.sin(a) * 0.0405, zb + 0.0055), color='#ffffff', crevice=0.3)
    yc, zc = h * 0.135, d * 0.13
    k.add('brass', tube(catmull([(0, ry, zb + 0.014), (0, ry - 0.008, zb + 0.050), (0, ry + 0.010, zb + 0.092), (0, ry + 0.030, zc - 0.045), (0, yc - 0.042, zc - 0.012)], 6), 0.0066, 12, smooth=0), color='#ffffff')
    spiral = [(0, ry - 0.008 - 0.017 * t * math.cos(t * 7.0) * 0.9 - 0.006, zb + 0.060 + 0.017 * t * math.sin(t * 7.0)) for t in np.linspace(1, 0.2, 18)]
    k.add('brass', tube(spiral, 0.0042, 8, smooth=0, caps='round'), color='#ffffff')
    k.add('brass', sphere(0.013, 16, 10).move(0, yc - 0.040, zc - 0.012), color='#ffffff')
    sep = min(0.037, w * 0.235)
    with k.frame(at=(0, yc, zc), rot=(9, 0, 0)):
        L = d * 0.60
        for s in (-1, 1):
            r0, r1 = 0.0225, min(0.0345, w / 2 - sep - 0.0035)
            z0, z1 = -L * 0.42, L * 0.50
            k.add('leather', lathe([(r0 * 1.0, z0 + L * 0.20), (r0 * 1.06, z0 + L * 0.3), (r1 * 0.86, z0 + L * 0.62), (r1 * 0.90, z0 + L * 0.70)], 28, sharp=60).rot(x=90).move(s * sep), color=leather, uv='box')
            k.add('brass', lathe([(r0 * 0.55, z0), (r0 * 0.92, z0 + 0.002), (r0 * 0.98, z0 + 0.012), (r0 * 0.80, z0 + 0.018), (r0 * 0.80, z0 + L * 0.10), (r0 * 1.06, z0 + L * 0.12), (r0 * 1.10, z0 + L * 0.19), (r0 * 1.0, z0 + L * 0.205)], 28, sharp=40).rot(x=90).move(s * sep), color='#ffffff', uv='box')
            k.add('brass', lathe([(r1 * 0.90, z0 + L * 0.69), (r1 * 0.97, z0 + L * 0.705), (r1 * 0.97, z0 + L * 0.76), (r1 * 0.88, z0 + L * 0.78), (r1 * 0.92, z1 - 0.018), (r1, z1 - 0.012), (r1, z1 - 0.002), (r1 * 0.95, z1)], 30, sharp=40).rot(x=90).move(s * sep), color='#ffffff', uv='box')
            k.add('plastic', disc(r0 * 0.56, 16, axis='z').flip().move(s * sep, 0, z0 + 0.0004), color='#0b0c0d', cull=False, crevice=0, uv='box')
            with k.frame(at=(s * sep, 0, z1 - 0.0025)):
                _cam_lens(k, r1 * 0.94, 0, '#1a1412')
            for z in (z0 + L * 0.30, z0 + L * 0.62):
                rr = r0 * 1.075 if z < 0 else r1 * 0.875
                k.add('brass', torus(rr, 0.0014, 28, 5).rot(x=90).move(s * sep, 0, z), color='#ffffff')
        # bridges and the central focus wheel
        for z, hh in ((-L * 0.18, 0.016), (L * 0.24, 0.018)):
            k.add('brass', box(sep * 2 - 0.036, 0.0075, hh, 0.002, 1), at=(0, 0, z), color='#ffffff')
        k.add('brass', cyl(0.0048, L * 0.44, seg=12, axis='z').move(z=L * 0.02), color='#ffffff')
        kn = [(0.0135 * (1.0 if i % 2 else 0.93) * math.cos(i * TAU / 32), 0.0135 * (1.0 if i % 2 else 0.93) * math.sin(i * TAU / 32)) for i in range(32)]
        k.add('brass', prism(kn, 0.015, sharp=10).move(z=L * 0.03), color='#ffffff', uv='box')
        k.add('glow', disc(0.0024, 8, axis='z').move(0, 0.0, L * 0.24 + 0.0096), color=(3.0, 0.10, 0.04), cull=False, crevice=0, blink=(0.6, 0.4))
        # a swag of cord with a tassel
        k.add('velvet', tube([(-sep, -0.026, -L * 0.10), (-sep * 0.4, -0.052, -L * 0.02), (sep * 0.5, -0.050, L * 0.02), (sep, -0.026, -L * 0.06)], 0.0030, 7, smooth=6, caps=None), color='#8a2430', uv='box')
        k.add('velvet', lathe([(0.0068, -0.040), (0.0062, -0.020), (0.0036, -0.010), (0.0050, -0.006), (0.0030, 0.0), (0, 0.001)], 14, sharp=50).move(sep * 0.05, -0.052, L * 0.005), color='#8a2430')
        k.add('brass', torus(0.0042, 0.0014, 12, 5).move(sep * 0.05, -0.0612, L * 0.005), color='#ffffff')


def _cam_ceiling(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#eceeec')
    k.gap = max(0.02, abs(d - w) / 2 + 0.01)  # a round thing in a long box: hangs centred from the top
    R = min(w, d) / 2 - 0.003
    yt = h / 2
    Hd = min(R * 0.92, h - 0.045)
    k.gap = max(k.gap, h - Hd - 0.03)
    k.add('paint', lathe([(R * 0.90, yt - 0.034), (R * 0.985, yt - 0.030), (R, yt - 0.022), (R, yt - 0.006), (R * 0.985, yt)], 40, sharp=40), color=col, uv='box')
    yb = yt - 0.033
    k.add('plastic', disc(R * 0.92, 30).flip().move(y=yb + 0.0006), color='#0c0d0f', cull=False, crevice=0, uv='box')
    with k.frame(at=(0, yb - Hd * 0.22, 0.008), rot=(34, 21, 0)):
        k.add('plastic', sphere(R * 0.44, 24, 14), color='#dfe2e2')
        zl = R * 0.44 + 0.0105                                   # the glass lies in front of the ball, not in it
        k.add('plastic', cyl(R * 0.30, zl - R * 0.27, seg=26, axis='z', caps='none').move(z=(zl + R * 0.27) / 2), color='#1b1e21')
        with k.frame(at=(0, 0, zl)):
            _cam_lens(k, R * 0.285, 6)
    k.add('clear', lathe([(0, yb - Hd)] + [(R * 0.86 * math.cos(a * DEG), yb + Hd * math.sin(a * DEG)) for a in range(-84, 1, 7)], 48, sharp=80), color=(0.05, 0.055, 0.06), cull=False, crevice=0)
    k.add('paint', torus(R * 0.875, 0.0038, 36, 6).move(y=yb), color=col.shade(0.92))
    k.add('glow', disc(0.002, 7).flip().move(R * 0.62, yb - 0.0008, R * 0.3), color=RED, cull=False, crevice=0, blink=(0.5, 0.7))


# ═════════════════════════════ stanchions ═════════════════════════════

@kind('stanchion', budget=16000)
def stanchion(k: Kit) -> None:
    """Row of posts along X, one bay per about 1.5 m; ropes sag, belts do not.
    0 polished brass, burgundy velvet rope (106 lobby, 102, 109, 110) · colour = rope
    1 graphite post with a printed retracting belt (101, 106, 107) · colour = belt
    2 yellow and black polymer posts with a plastic chain and a sign (103, 104) · colour = posts
    3 oak and blackened steel with hemp rope (102, 108, 110) · colour = rope"""
    v = k.v % 4
    w, h, d = k.w, k.h, k.d
    R = min(d / 2 - 0.004, w * 0.24)
    n = max(2, round((w - 2 * R) / 1.5) + 1)
    X = np.linspace(-w / 2 + R + 0.003, w / 2 - R - 0.003, n)
    with k.frame(at=(0, k.y0, 0)):
        [_st_brass, _st_belt, _st_chain, _st_oak][v](k, X, h, R)


def _st_brass(k: Kit, X, h, R) -> None:
    rope = k.accent('#7a1626')
    yr = h - 0.135
    for i, x in enumerate(X):
        with k.frame(at=(x, 0, 0)):
            k.add('brass', lathe([(R * 0.985, 0.003), (R, 0.007), (R, 0.015), (R * 0.985, 0.020), (R * 0.93, 0.024), (R * 0.90, 0.028), (R * 0.60, 0.043), (R * 0.36, 0.060), (R * 0.27, 0.075), (0.030, 0.092), (0.027, 0.098), (0.0225, 0.104)], 48, sharp=40), color='#ffffff')
            k.add('rubber', lathe([(R * 0.9, 0), (R * 0.985, 0), (R * 0.985, 0.0035)], 36), color=C.rubber)
            k.add('brass', cyl(0.0205, h - 0.20, seg=24, caps='none').move(y=(h - 0.20) / 2 + 0.09), color='#ffffff')
            for y in (h * 0.36, h * 0.38):
                k.add('brass', torus(0.0208, 0.0022, 24, 6).move(y=y), color='#ffffff')
            # head: collar with rings, urn and ball
            k.add('brass', lathe([(0.0205, h - 0.165), (0.031, h - 0.160), (0.033, h - 0.154), (0.033, h - 0.120), (0.031, h - 0.114), (0.022, h - 0.108), (0.019, h - 0.096), (0.027, h - 0.086), (0.029, h - 0.080), (0.022, h - 0.073), (0.012, h - 0.067), (0.012, h - 0.060)] + [(0.029 * math.cos(a * DEG), h - 0.0325 + 0.029 * math.sin(a * DEG)) for a in (-62, -40, -20, 0, 20, 40, 60, 78)] + [(0, h - 0.0035)], 30, sharp=35), color='#ffffff')
            for s in (-1, 1):
                if (i == 0 and s < 0) or (i == len(X) - 1 and s > 0):
                    continue
                k.add('brass', torus(0.0125, 0.0032, 16, 6).rot(x=90).move(s * 0.0445, yr, 0), color='#ffffff')
    for a, b in zip(X, X[1:]):  # velvet rope: snap hooks, ferrules, a rope with a visible twist
        A, B = np.array([a + 0.053, yr - 0.010, 0]), np.array([b - 0.053, yr - 0.010, 0])
        L = b - a
        sag = min(h * 0.36, 0.19 * L + 0.05)
        t = np.linspace(-1, 1, 25)
        c = 1.55
        y = (np.cosh(c * t) - np.cosh(c)) / (np.cosh(c) - 1)
        P = np.stack([A[0] + (B[0] - A[0]) * (t * 0.5 + 0.5), A[1] - 0.045 + y * sag, np.zeros(25)], 1)
        P[0], P[-1] = A + (0.012, -0.052, 0), B + (-0.012, -0.052, 0)
        k.add('velvet', tube(P, 0.0185, 16, smooth=0, caps='flat', scale=lambda q: 1 + 0.035 * math.sin(q * 150)), color=rope)
        for e, q in ((A, P[0] - P[1]), (B, P[-1] - P[-2])):
            u = q / np.linalg.norm(q)
            o = P[0] if e is A else P[-1]
            k.add('brass', lathe([(0.0215, -0.045), (0.0225, -0.040), (0.0215, -0.012), (0.017, -0.004), (0.009, 0.004), (0.006, 0.012), (0, 0.012)], 20, sharp=40).align(u, o + u * 0.012), color='#ffffff')
            top = o + u * 0.024
            k.add('brass', tube(catmull([top, top + (0.006, 0.008, 0), e + (0.007, 0.006, 0), e + (0.0, 0.012, 0), e + (-0.007, 0.004, 0), e + (-0.003, -0.012, 0)] if e is A else [top, top + (-0.006, 0.008, 0), e + (-0.007, 0.006, 0), e + (0.0, 0.012, 0), e + (0.007, 0.004, 0), e + (0.003, -0.012, 0)], 4), 0.0032, 7, smooth=0, caps='round'), color='#ffffff')


def _st_belt(k: Kit, X, h, R) -> None:
    belt = k.accent('#2a7c78')
    dk = '#23262a'
    yb = h - 0.062
    for i, x in enumerate(X):
        with k.frame(at=(x, 0, 0)):
            k.add('paint', lathe([(R * 0.975, 0.004), (R, 0.009), (R, 0.018), (R * 0.97, 0.024), (R * 0.90, 0.029), (R * 0.34, 0.043), (0.045, 0.048), (0.042, 0.056), (0.0325, 0.058)], 44, sharp=35), color=dk)
            k.add('rubber', lathe([(R * 0.9, 0), (R * 0.965, 0), (R * 0.965, 0.0045)], 32), color=C.rubber)
            k.add('paint', cyl(0.0315, h - 0.175, seg=28, caps='none').move(y=(h - 0.175) / 2 + 0.056), color=dk)
            # cassette head with slots on four sides and a domed cap
            k.add('plastic', lathe([(0.0315, h - 0.122), (0.0345, h - 0.118), (0.0345, h - 0.022), (0.033, h - 0.012), (0.026, h - 0.004), (0, h - 0.002)], 28, sharp=40), color='#17191b')
            k.add('metal', cyl(0.0322, 0.006, seg=28, caps='none').move(y=h - 0.128), color='#a4a9ae')
            for a in range(4):
                with k.frame(rot=(0, 90 * a, 0)):
                    k.add('plastic', prism(rrect(0.020, 0.060, 0.004, 2), 0.004, 0.001, 1).drop('nz').move(0, yb, 0.0335), color='#2b2f34', uv='box')
                    k.add('plastic', plane(0.009, 0.050).move(0, yb, 0.0358), color='#08090a', cull=False, crevice=0, uv='box')
            with k.frame(at=(0, h - 0.0018, 0), rot=(-90, 0, 0)):
                k.add('metal', disc(0.020, 22, axis='z').move(z=0.0006), color='#a4a9ae', cull=False, crevice=0, uv='box')
                text(k, 'P&P', 0.011, at=(0, 0, 0.0008), color=dk, seg=2)
    for a, b in zip(X, X[1:]):
        x0, x1 = a + 0.034, b - 0.036
        bh = 0.048
        for s in (-1, 1):  # two faces, a hair apart; a slight belly
            t = np.linspace(0, 1, 17)
            g = sheet(np.array([[(x0 + (x1 - x0) * q, yb + dy - 0.006 * math.sin(math.pi * q), s * 0.0007 + 0.004 * math.sin(math.pi * q)) for q in t] for dy in (-bh / 2, bh / 2)]))
            k.add('fabric', g if (g.face_normals()[0][:, 2].mean() > 0) == (s > 0) else g.flip(), color=belt, cull=False)
        for dy in (-bh / 2 + 0.003, bh / 2 - 0.003):
            for s in (-1, 1):
                p = [(x0 + (x1 - x0) * q, yb + dy - 0.006 * math.sin(math.pi * q), s * 0.0011 + 0.004 * math.sin(math.pi * q)) for q in np.linspace(0, 1, 17)]
                k.add('fabric', sweep([(-0.0012, 0), (0.0012, 0), (0.0012, 0.0004 * s), (-0.0012, 0.0004 * s)], p, up=(0, 0, 1)), color=belt.shade(0.72), cull=False)
        s_ = 'PLEASE QUEUE FOR THE QUEUE'
        sz = min(0.021, 0.021 * (x1 - x0) * 0.72 / max(0.01, text_width(s_, 0.021)))
        for s in (-1, 1):
            g = lettering(s_, sz, 0.18, seg=2, split=0.0)
            f = lambda p, s=s: np.stack([p[:, 0] * s + (x0 + x1) / 2, p[:, 1] + yb - 0.006 * np.sin(math.pi * np.clip((p[:, 0] * s + (x0 + x1) / 2 - x0) / (x1 - x0), 0, 1)), s * 0.0019 + 0.004 * np.sin(math.pi * np.clip((p[:, 0] * s + (x0 + x1) / 2 - x0) / (x1 - x0), 0, 1))], 1)
            gg = g.deform(f)
            k.add('paint', gg if (gg.face_normals()[0][:, 2].mean() > 0) == (s > 0) else gg.flip(), color='#f3efe2', uv='box', cull=False, crevice=0)
        k.add('plastic', box(0.012, 0.056, 0.012, 0.003, 2), at=(x1 + 0.001, yb, 0), color='#17191b')


def _st_chain(k: Kit, X, h, R) -> None:
    col = k.accent('#e8b51e')
    blk = '#1b1d20'
    dirt = grime(k, 0.62, 0.5, mottle=0.14, freq=9)
    yr = h - 0.085
    r = 0.024
    for i, x in enumerate(X):
        with k.frame(at=(x, 0, 0)):
            # recycled-rubber foot, octagonal, with a moulded grip
            k.add('rubber', prism([(R * math.cos((22.5 + 45 * q) * DEG), R * math.sin((22.5 + 45 * q) * DEG)) for q in range(8)], 0.036, 0.006, 2).rot(x=90).move(y=0.019), color='#232527', uv='box')
            k.add('rubber', lathe([(R * 0.62, 0.036), (R * 0.56, 0.050), (0.040, 0.064), (0.034, 0.090), (r, 0.092)], 24, sharp=40), color='#232527')
            for q in range(4):
                a = 45 + 90 * q
                k.add('gloss', box(0.036, 0.012, 0.004, 0.001, 1).move(0, 0.022, R * math.cos(22.5 * DEG) + 0.001).rot(y=a - 45), color='#d9641f')
            y0, y1 = 0.085, h - 0.05
            m = max(4, int((y1 - y0) / 0.12))
            for q in range(m):
                a, b = y0 + (y1 - y0) * q / m, y0 + (y1 - y0) * (q + 1) / m
                k.add('plastic', cyl(r, b - a, seg=20, caps='none').move(y=(a + b) / 2), color=col if q % 2 == 0 else blk, vcol=dirt)
            k.add('plastic', lathe([(r, h - 0.052), (r * 1.22, h - 0.048), (r * 1.22, h - 0.020), (r * 1.05, h - 0.008), (r * 0.5, h - 0.002), (0, h - 0.001)], 22, sharp=40), color=blk)
            for s in (-1, 1):
                if (i == 0 and s < 0) or (i == len(X) - 1 and s > 0):
                    continue
                k.add('plastic', tube(fillet([(s * r, yr + 0.028, 0), (s * (r + 0.020), yr + 0.028, 0), (s * (r + 0.020), yr + 0.002, 0), (s * (r + 0.010), yr - 0.004, 0)], 0.008, 3), 0.0042, 7, smooth=0), color=blk, uv='box')
    for a, b in zip(X, X[1:]):
        A, B = np.array([a + r + 0.018, yr + 0.010, 0]), np.array([b - r - 0.018, yr + 0.010, 0])
        L = b - a
        sag = min(h * 0.30, 0.13 * L + 0.05)
        t = np.linspace(-1, 1, 21)
        y = (np.cosh(1.4 * t) - np.cosh(1.4)) / (np.cosh(1.4) - 1)
        P = np.stack([A[0] + (B[0] - A[0]) * (t * 0.5 + 0.5), A[1] + y * sag, np.zeros(21)], 1)
        S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        link, pr = 0.056, 0.0042
        n = int(S[-1] / (link * 0.74))
        q = np.stack([np.interp(np.linspace(0, S[-1], n + 1), S, P[:, j]) for j in range(3)], 1)
        la, lb = link / 2 - pr, 0.0115
        ring = [(lb, -la * 0.55), (lb, la * 0.55), (lb * 0.55, la), (-lb * 0.55, la), (-lb, la * 0.55), (-lb, -la * 0.55), (-lb * 0.55, -la), (lb * 0.55, -la)]
        base = tube([(x_, y_, 0) for x_, y_ in ring], pr, 6, smooth=0, closed=True)._like(uv=None)
        for c in (0, 1):
            k.add('plastic', join([base.align(q[i + 1] - q[i], (q[i] + q[i + 1]) / 2, roll=90.0 * (i % 2)) for i in range(n) if i % 2 == c]), color=col if c == 0 else blk, uv='box', crevice=0.5)
        m = q[n // 2]
        with k.frame(at=(m[0], m[1] - 0.010, 0.004), rot=(-2, 0, 2)):
            sw, sh = min(0.34, L * 0.34), 0.17
            for s in (-1, 1):
                k.add('metal', tube([(s * sw * 0.36, 0.012, 0), (s * sw * 0.36, -0.020, 0.002)], 0.0018, 5, smooth=0), color='#a4a9ae')
            k.add('plastic', prism(rrect(sw, sh, 0.012, 3), 0.004, 0.001, 1), at=(0, -0.018 - sh / 2, 0), color='#f1ede0', uv='box')
            for s in (1, -1):
                with k.frame(at=(0, -0.018 - sh / 2, s * 0.0021), rot=(0, 0 if s > 0 else 180, 0)):
                    k.add('paint', prism(rrect(sw - 0.014, 0.044, 0.006, 2), 0.0002).drop('nz px nx py ny').move(0, sh / 2 - 0.031, 0.0005), color='#b8261b', uv='box', cull=False, crevice=0)
                    text(k, 'NO ENTRY', 0.024, at=(0, sh / 2 - 0.031, 0.0008), color='#ffffff', fit=sw - 0.05)
                    lines(k, [('NO EXIT', 1.0), ('PLEASE CARRY ON', 0.72)], 0.021, (0, -0.030, 0.0002), INK, fit=sw - 0.05)


def _st_oak(k: Kit, X, h, R) -> None:
    rope = k.accent('#c9a777')
    st = '#26282b'
    yr = h - 0.12
    for i, x in enumerate(X):
        with k.frame(at=(x, 0, 0), rot=(0, k.r(-4, 4), 0)):
            k.add('paint', lathe([(R * 0.985, 0.003), (R, 0.006), (R, 0.012), (R * 0.985, 0.015), (0.045, 0.016), (0.043, 0.050), (0.040, 0.052)], 44, sharp=40), color=st)
            k.add('felt', lathe([(0, 0), (R * 0.97, 0), (R * 0.97, 0.0035)], 32), color='#1a1b1c')
            for q in range(3):
                a = (q * 120 + 30) * DEG
                k.add('metal', bolt_geo(0.006, 0.0045).rot(x=-90).move(math.cos(a) * 0.075, 0.0155, math.sin(a) * 0.075), color='#5a6066', uv='box')
            k.add('oak', lathe([(0.0375, 0.045), (0.0375, 0.055), (0.0345, h * 0.55), (0.0300, h - 0.075), (0.0290, h - 0.072)], 26, sharp=50, grain='axis'), color='#ffffff')
            k.add('paint', lathe([(0.0305, h - 0.150), (0.0345, h - 0.148), (0.0345, h - 0.094), (0.0305, h - 0.092)], 26, sharp=40), color=st)
            k.add('oak', lathe([(0.0290, h - 0.074), (0.031, h - 0.066), (0.0315, h - 0.030), (0.027, h - 0.010), (0.015, h - 0.002), (0, h - 0.001)], 26, sharp=50, grain='axis'), color='#f3e6d2')
            k.add('brass', cyl(0.0302, 0.004, seg=26, caps='none').move(y=h - 0.076), color='#ffffff')
            for s in (-1, 1):
                if (i == 0 and s < 0) or (i == len(X) - 1 and s > 0):
                    continue
                k.add('paint', torus(0.0165, 0.0045, 18, 7).rot(x=90).move(s * 0.050, yr, 0), color=st)
    for a, b in zip(X, X[1:]):
        A, B = np.array([a + 0.056, yr - 0.012, 0]), np.array([b - 0.056, yr - 0.012, 0])
        L = b - a
        sag = min(h * 0.32, 0.15 * L + 0.05)
        t = np.linspace(-1, 1, 41)
        y = (np.cosh(1.5 * t) - np.cosh(1.5)) / (np.cosh(1.5) - 1)
        P = np.stack([A[0] + (B[0] - A[0]) * (t * 0.5 + 0.5), A[1] - 0.028 + y * sag, np.zeros(41)], 1)
        P[0], P[-1] = A + (0.006, -0.010, 0), B + (-0.006, -0.010, 0)
        S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        N = max(60, int(S[-1] / 0.010))
        q = np.stack([np.interp(np.linspace(0, S[-1], N + 1), S, P[:, j]) for j in range(3)], 1)
        tg = np.gradient(q, axis=0)
        tg /= np.linalg.norm(tg, axis=1)[:, None]
        nz = np.array([0.0, 0, 1])
        up = np.cross(nz, tg)
        for s in range(3):  # three laid strands
            ph = np.linspace(0, S[-1] / 0.075 * TAU, N + 1) + s * TAU / 3
            c = q + (up * np.cos(ph)[:, None] + nz * np.sin(ph)[:, None]) * 0.0082
            k.add('fabric', tube(c, 0.0092, 6, smooth=0, caps='flat'), color=rope.shade((1.0, 0.94, 1.05)[s]), uv='box', crevice=1.0)
        for o, u, ring in ((P[0], P[1] - P[0], A + (-0.006, 0.012, 0)), (P[-1], P[-2] - P[-1], B + (0.006, 0.012, 0))):  # eye splice with whipping
            u = u / np.linalg.norm(u)
            k.add('fabric', torus(0.0195, 0.0085, 16, 7).rot(x=90).scale(0.9, 1.1, 1).move(*(o + (0, 0.010, 0))), color=rope.shade(0.95), uv='box')
            for j in range(4):
                k.add('leather', torus(0.0180, 0.0022, 14, 5).align(u, o + u * (0.030 + 0.0042 * j)), color='#5a2a1e')


# ═════════════════════════════ checkpoint ═════════════════════════════

BODY = [(0.0, 0.985), (0.028, 0.975), (0.040, 0.945), (0.036, 0.905), (0.020, 0.880), (0.022, 0.862), (0.070, 0.845), (0.112, 0.815), (0.125, 0.770), (0.140, 0.660), (0.150, 0.560), (0.158, 0.500), (0.140, 0.480), (0.124, 0.510), (0.112, 0.600), (0.098, 0.700), (0.090, 0.720), (0.086, 0.600), (0.094, 0.520), (0.090, 0.400), (0.074, 0.250), (0.066, 0.120), (0.066, 0.040), (0.084, 0.012), (0.080, 0.0), (0.030, 0.0), (0.026, 0.040), (0.022, 0.200), (0.012, 0.420), (0.0, 0.450)]


def body_outline(k: Kit, H, at, color, w=0.0035, slot='glow') -> None:
    """Standing figure as a line of light, H tall, feet on `at`."""
    p = [(x * H, y * H) for x, y in BODY] + [(-x * H, y * H) for x, y in BODY[::-1]]
    P = np.array([q for i, q in enumerate(p) if i == 0 or math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) > 1e-5])
    n = len(P)
    L, R = [], []
    for i in range(n):
        a, b = P[i - 1], P[(i + 1) % n]
        t = b - a
        t /= max(1e-9, np.linalg.norm(t))
        nrm = np.array([-t[1], t[0]]) * w / 2
        L.append((*(P[i] + nrm), 0))
        R.append((*(P[i] - nrm), 0))
    g = Geo(L + R, [[i, n + i, n + (i + 1) % n, (i + 1) % n] for i in range(n)])
    k.add(slot, g if g.face_normals()[0][:, 2].mean() > 0 else g.flip(), at, color=color, cull=False, crevice=0)


def footprints(k: Kit, at, s=0.27, color: Col = '#f0c23a', slot='paint') -> None:
    """A pair of shoe prints on a floor (facing +Y), toes toward −Z: treaded sole and a separate heel."""
    Y = np.array([-0.150, -0.143, -0.128, -0.105, -0.075, -0.040, 0.000, 0.035, 0.062, 0.100, 0.125, 0.140, 0.150])
    L = np.array([-0.010, -0.024, -0.036, -0.043, -0.046, -0.043, -0.035, -0.029, -0.031, -0.033, -0.029, -0.020, -0.008])
    R = np.array([0.013, 0.025, 0.034, 0.040, 0.044, 0.046, 0.042, 0.035, 0.033, 0.034, 0.030, 0.021, 0.009])
    bands = [(-0.150, -0.112)] + [(-0.107 + i * 0.0225, -0.107 + i * 0.0225 + 0.0175) for i in range(6)] + [(0.028, 0.046), (0.062, 0.096), (0.101, 0.150)]
    f = s / 0.30
    gs = []
    for q in (-1, 1):
        for y0, y1 in bands:
            ys = np.unique(np.concatenate([[y0, y1], Y[(Y > y0) & (Y < y1)]]))
            m = len(ys)
            v = [(np.interp(y, Y, L) * q, 0.0, y) for y in ys] + [(np.interp(y, Y, R) * q, 0.0, y) for y in ys]
            g = Geo(v, [[i, i + 1, m + i + 1, m + i] for i in range(m - 1)])
            g = g if g.face_normals()[0][:, 1].mean() > 0 else g.flip()
            gs.append(g.rot(y=-7 * q).scale(f, 1, f).move(q * 0.088 * f, 0.0006, 0))
    k.add(slot, join(gs), at, color=color, uv='box', cull=False, crevice=0)


@kind('bodyScanner', budget=25000)
def body_scanner(k: Kit) -> None:
    """Walk-through along Z; front = +Z.
    0 graphite detector arch with zone lights and a counter (106 lobby, 107) · colour = side panels
    1 round imaging booth: curved glass, scanning mast, outline on a screen (106, 107) · colour = shell
    2 security theatre: lacquer and brass proscenium with bulbs and velvet (106 lobby) · colour = velvet
    3 decontamination arch: nozzles, strip curtain, blue light, foot bath (107) · colour = frame"""
    with k.frame(at=(0, k.y0, 0)):
        [_scan_arch, _scan_booth, _scan_theatre, _scan_decon][k.v % 4](k)


def _scan_arch(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    k.overflow[0] = 0.02  # the hand wand in its holster on the outer face
    col = k.accent('#2c3a44')
    dk = '#17191c'
    pw = min(0.19, w * 0.145)
    hh = min(0.30, h * 0.135)
    ph = 0.018
    zr = d / 2
    # base plate with ribbed rubber mat and ramps
    k.add('metal', prism([(-zr + 0.002, 0), (zr - 0.002, 0), (zr - 0.05, ph), (-zr + 0.05, ph)], w - 2 * pw + 0.03, 0.001, 1).rot(y=-90), at=(0, 0, 0), color='#8b9197', uv='box')
    k.add('rubber', box(w - 2 * pw - 0.03, 0.004, d - 0.14, 0.0015, 1), at=(0, ph + 0.001, 0), color='#1d1f22')
    footprints(k, (0, ph + 0.0032, 0.02), 0.27, '#e0a81e')
    H = h - hh
    for s in (-1, 1):
        x = s * (w / 2 - pw / 2)
        # column: moulded shell with a recessed fabric-dark inner panel and coloured outer face
        o = rrect(pw, d - 0.004, 0.030, 5)
        k.add('paint', prism(o, 0.075, 0.004, 2).rot(x=90), at=(x, 0.0375, 0), color=dk, uv='box')
        k.add('plastic', dense(prism(rrect(pw - 0.008, d - 0.012, 0.028, 5), H - 0.075).rot(x=90), 0.3, 'yz'), at=(x, 0.075 + (H - 0.075) / 2, 0), color='#22262a', uv='box')
        k.add('paint', dense(box(0.010, H - 0.19, d - 0.16, 0.004, 2), 0.3, 'yz'), at=(s * (w / 2 - 0.0035), 0.075 + (H - 0.075) / 2, 0), color=col)
        xi = s * (w / 2 - pw)
        k.add('plastic', dense(box(0.006, H - 0.19, d - 0.16, 0.002, 1), 0.2, 'yz'), at=(xi + s * 0.004, 0.075 + (H - 0.075) / 2, 0), color='#101214')
        nz_ = 5
        zh = (H - 0.21) / nz_
        for q in range(nz_):  # five antenna zones: frame, perforated sheet, a row of lit receivers glimmering behind it
            yc = 0.085 + (q + 0.5) * zh
            with k.frame(at=(xi, yc, 0), rot=(0, -90 * s, 0)):
                fw, fh = d - 0.17, zh - 0.010
                k.add('paint', prism(rrect(fw, fh, 0.012, 3), 0.006, 0.002, 1, holes=[rrect(fw - 0.044, fh - 0.044, 0.008, 3)]).drop('nz'), at=(0, 0, 0.003), color=col.shade(0.92), uv='box')
                k.add('perf', plane(fw - 0.042, fh - 0.042).move(z=0.0032), color='#6e7880', cull=False, crevice=0, uv='box')
                hot = s > 0 and q == 3
                for e in range(3):
                    k.add('glow', plane(fw - 0.10, 0.007).move(0, (e - 1) * fh * 0.27, 0.0014), color=((0.10, 1.15, 0.45) if not hot else (1.5, 0.12, 0.03)) if e == 1 else ((0.03, 0.36, 0.15) if not hot else (0.48, 0.04, 0.01)), cull=False, crevice=0)
                for sx in (-1, 1):
                    for sy in (-1, 1):
                        k.add('metal', disc(0.0036, 7, axis='z').move(sx * (fw / 2 - 0.011), sy * (fh / 2 - 0.011), 0.0062)._like(uv=None), color='#8b9197', uv='box', cull=False, crevice=0)
        # vertical light bars on both ends, zones that answer: green, one amber, one red
        for zs in (1, -1):
            zf = zs * (d / 2 - 0.0055)
            y0, y1 = 0.17, H - 0.09
            m = 8
            k.add('gloss', prism(rrect(0.040, y1 - y0 + 0.03, 0.012, 4), 0.006, 0.0015, 1).drop('nz'), at=(x, (y0 + y1) / 2, zf), rot=(0, 0 if zs > 0 else 180, 0), color='#0a0c0d', uv='box')
            for q in range(m):
                ya, yb = y0 + (y1 - y0) * q / m + 0.008, y0 + (y1 - y0) * (q + 1) / m - 0.008
                c = (0.05, 1.35, 0.30) if not (s > 0 and q in (4, 5)) else ((1.5, 0.48, 0.025) if q == 5 else (1.5, 0.05, 0.014))
                k.add('glow', prism(rrect(0.013, yb - ya, 0.0064, 4), 0.0003).drop('nz px nx py ny'), at=(x, (ya + yb) / 2, zf + zs * 0.0036), rot=(0, 0 if zs > 0 else 180, 0), color=c, cull=False, crevice=0)
        for sz in (-1, 1):
            k.add('metal', bolt_geo(0.008, 0.007).rot(x=-90).move(s * (w / 2 - pw - 0.012), ph + 0.001, sz * d * 0.36), color='#a4a9ae', uv='box')
    # bridge with display, brass rule, title and cable gland on top
    yb = H + hh / 2
    k.add('plastic', dense(prism(rrect(d - 0.004, hh, 0.030, 5), w - 0.004, 0.004, 1).rot(y=90), 0.25, 'xz'), at=(0, yb, 0), color='#22262a', uv='box')
    k.add('paint', box(w - 0.10, hh * 0.72, 0.008, 0.003, 2), at=(0, yb, d / 2 - 0.0015), color=col)
    k.add('paint', box(w - 0.10, hh * 0.72, 0.008, 0.003, 2), at=(0, yb, -d / 2 + 0.0015), color=col)
    F = d / 2 + 0.0025
    k.add('glow', plane(w - 2 * pw - 0.04, 0.05, axis='y').flip().move(0, H - 0.0006, 0), color=(3.4, 3.5, 3.6), cull=False, crevice=0)
    with k.frame(at=(-w * 0.13, yb, F)):
        sw, sh = w * 0.50, hh * 0.50
        k.add('gloss', prism(rrect(sw, sh, 0.008, 3), 0.004, 0.001, 1).drop('nz').move(z=0.001), color='#06080a', uv='box')
        text(k, 'NEXT, PLEASE', sh * 0.34, at=(0, sh * 0.13, 0.0032), color=(0.5, 3.6, 1.6), slot='glow', fit=sw * 0.86, weight=0.16)
        text(k, 'REMOVE BELT, SHOES, DOUBTS', sh * 0.13, at=(0, -sh * 0.27, 0.0032), color=(0.35, 1.9, 1.0), slot='glow', fit=sw * 0.86, seg=1)
    with k.frame(at=(w * 0.275, yb, F)):
        k.add('gloss', prism(rrect(w * 0.20, hh * 0.50, 0.008, 3), 0.004, 0.001, 1).drop('nz').move(z=0.001), color='#0a0504', uv='box')
        seven(k, '0041', hh * 0.24, (3.0, 0.22, 0.05), at=(0, hh * 0.04, 0.0030))
        text(k, 'SUSPECTS TODAY', hh * 0.045, at=(0, -hh * 0.175, 0.0032), color=(3.0, 0.5, 0.2), slot='glow', fit=w * 0.17, seg=1)
    with k.frame(at=(0, yb, -F), rot=(0, 180, 0)):
        text(k, 'THANK YOU FOR YOUR SUSPICION', hh * 0.13, at=(0, 0, 0), color='#c9ced1', fit=w * 0.74)
    # camera eye and loudspeaker under the bridge
    for sx, ty in ((-1, 'eye'), (1, 'voice')):
        with k.frame(at=(sx * (w / 2 - pw - 0.075), H - 0.0004, d * 0.30), rot=(90, 0, 0)):
            k.add('plastic', lathe([(0.036, 0), (0.036, 0.008), (0.031, 0.013), (0.026, 0.013)], 24, sharp=40).rot(x=90), color='#17191b', uv='box')
            if ty == 'eye':
                with k.frame(at=(0, 0, 0.0128)):
                    _cam_lens(k, 0.027, 8)
            else:
                k.add('plastic', disc(0.027, 20, axis='z').move(z=0.0128), color='#26292d', uv='box', cull=False)
                k.add('plastic', join([disc(0.0022, 6, axis='z').move(x, y, 0.0132)._like(uv=None) for x, y in [(0, 0)] + [(q * 0.0085 * math.cos(t), q * 0.0085 * math.sin(t)) for q in (1, 2) for t in np.arange(0, TAU - 0.01, TAU / (6 * q))]]), color='#050506', uv='box', cull=False, crevice=0)
    # hand wand in its holster on the outside of the right column, coiled lead below, zone numbers for the operator
    with k.frame(at=(w / 2 - 0.0012, h * 0.46, d * 0.10), rot=(0, 90, 0)):
        k.add('plastic', prism(rrect(0.090, 0.085, 0.010, 3), 0.008, 0.002, 1).drop('nz').move(z=0.004), at=(0, -0.045, 0), color=dk, uv='box')
        with k.frame(at=(0, 0, 0.0095), rot=(0, 0, 3)):
            k.add('plastic', prism(round_poly([(-0.022, -0.005), (0.022, -0.005), (0.029, 0.05), (0.029, 0.215), (-0.029, 0.215), (-0.029, 0.05)], [0.004, 0.004, 0.02, 0.028, 0.028, 0.02], 4), 0.013, 0.004, 2), color='#e0a81e', uv='box')
            k.add('plastic', prism([(x, y + 0.145) for x, y in rrect(0.036, 0.115, 0.016, 4)], 0.004, 0.0015, 1).drop('nz').move(z=0.0075), color=dk, uv='box')
            k.add('plastic', prism([(x, y - 0.078) for x, y in rrect(0.032, 0.150, 0.013, 4)], 0.014, 0.004, 2), color=dk, uv='box')
            k.add('glow', disc(0.0032, 8, axis='z').move(0, 0.018, 0.0072), color=(0.16, 2.6, 0.7), cull=False, crevice=0)
        text(k, 'WAND. NOT MAGIC.', 0.0085, at=(0, -0.185, 0.0006), color='#c9ced1', seg=1)
    with k.frame(at=(-(w / 2 - pw / 2), 0.115, d / 2 - 0.0015)):
        plate(k, pw * 0.72, 0.042, [('CALIBRATED ON', 1.0), ('KEVIN', 1.5)], 0.0082)


def _scan_booth(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    sh = k.accent('#dfe3e4')
    dk = '#2b3036'
    R = min(d / 2 - 0.006, w * 0.40)
    xc = -(w / 2 - R - 0.006)
    # base disc with a light joint, floor mat, footprints
    with k.frame(at=(xc, 0, 0)):
        k.add('paint', lathe([(0, 0), (R - 0.004, 0), (R, 0.004), (R, 0.045), (R - 0.012, 0.055), (R - 0.05, 0.056), (0, 0.056)], 64, sharp=40), color=dk)
        k.add('glow', lathe([(R + 0.0006, 0.018), (R + 0.0006, 0.027)], 64), color=(0.09, 0.58, 2.0), cull=False, crevice=0)
        k.add('rubber', cyl(R - 0.085, 0.004, seg=48, bevel=0.0015).move(y=0.058), color='#1a1c1f')
        footprints(k, (0, 0.0602, 0.0), 0.28, '#f0c23a')
        k.add('paint', arc_band(R * 0.70, R * 0.72, 0, 360, 48).rot(x=-90).move(y=0.0604), color='#f0c23a', uv='box', cull=False, crevice=0)
        # canopy: shallow drum with ring light and cooling slots
        yt = h - 0.17
        # canopy with a real shadow gap: a painted band would sink into the curve at the coarser levels of detail
        k.add('paint', lathe([(0, yt), (R - 0.02, yt), (R - 0.004, yt + 0.006), (R, yt + 0.02), (R, yt + 0.060), (R - 0.007, yt + 0.060)], 64, sharp=35), color=sh)
        k.add('paint', lathe([(R - 0.007, yt + 0.060), (R - 0.007, yt + 0.075)], 64), color=dk)
        k.add('paint', lathe([(R - 0.007, yt + 0.075), (R, yt + 0.075), (R, h - 0.05), (R - 0.012, h - 0.022), (R - 0.06, h - 0.006), (R * 0.4, h - 0.001), (0, h - 0.001)], 64, sharp=35), color=sh)
        k.add('glow', arc_band(R * 0.60, R * 0.72, 0, 360, 56).rot(x=90).move(y=yt - 0.0008), color=(5.0, 5.4, 6.0), cull=False, crevice=0)
        # two curved glass walls left and right, in slim edge profiles
        a0, a1 = 42, 138
        rg = R - 0.022
        for s in (-1, 1):
            aa = np.linspace(a0, a1, 15) * s * DEG
            g = sheet(np.array([[(math.sin(a) * rg, y, math.cos(a) * rg) for a in aa] for y in (0.056, yt)]), sharp=80)
            k.add('clear', g, color=(0.055, 0.075, 0.085), cull=False, crevice=0)
            for a in (aa[0], aa[-1]):
                k.add('metal', box(0.020, yt - 0.056, 0.030, 0.004, 2).rot(y=math.degrees(a)), at=(math.sin(a) * rg, (yt + 0.056) / 2, math.cos(a) * rg), color='#b4b9bd', grain='y')
            for y in (0.066, yt - 0.010):
                k.add('metal', sweep(rrect(0.026, 0.018, 0.003, 1), [(math.sin(a) * rg, y, math.cos(a) * rg) for a in aa], up=(0, 1, 0)), color='#b4b9bd')
            # frosted band with a line of small print
            k.add('frost', sheet(np.array([[(math.sin(a) * (rg + 0.0015), y, math.cos(a) * (rg + 0.0015)) for a in aa] for y in (1.18, 1.30)]), sharp=80), color='#dfe8ea', cull=False, crevice=0)
            text_round(k, 'HANDS UP. NOT LIKE THAT.', 0.042, rg + 0.0032, at=(0, 1.24, 0), yaw=(74 if s > 0 else -74), color='#3a4a55', fit=R * 0.98)
        # scanning masts: two opposite curved columns riding inside the glass, turned a little
        for a in (118, 298):
            with k.frame(rot=(0, a, 0)):
                k.add('paint', solid(loft([[(x, y, z) for x, z in round_poly([(-0.105, rg - 0.045), (0.105, rg - 0.045), (0.070, rg - 0.105), (-0.070, rg - 0.105)], [0.01, 0.01, 0.028, 0.028], 4)] for y in (0.066, yt - 0.004)], sharp=35)), color=sh, uv='box')
                k.add('gloss', box(0.060, yt - 0.30, 0.004, 0.0015, 1), at=(0, (yt + 0.066) / 2, rg - 0.106), color='#0a0c0e')
                k.add('glow', box(0.006, yt - 0.36, 0.0012), at=(0, (yt + 0.066) / 2, rg - 0.1088), color=(0.11, 0.70, 2.3), cull=False, crevice=0)
                for y in (0.10, yt - 0.06):
                    k.add('rubber', cyl(0.016, 0.03, seg=12).move(0.0, y - 0.02, rg - 0.045), color='#17191b')
    # operator column on the right with the picture nobody asked for
    xo = w / 2 - 0.118
    cw = 0.18
    k.add('paint', solid(loft([[(x + xo, y, z) for x, z in rrect(cw, dd, 0.04, 5)] for y, dd in ((0, 0.34), (0.9, 0.30), (1.02, 0.26), (1.04, 0.22))], sharp=35)), color=dk, uv='box')
    k.add('glow', plane(0.006, 0.62).move(xo + 0.05, 0.50, 0.159), rot=(-1.2, 0, 0), color=(0.09, 0.58, 2.0), cull=False, crevice=0)
    k.add('metal', bar((xo, 1.02, 0), (xo, 1.20, 0.03), 0.06, 0.03, 0.006), color='#8b9197')
    with k.frame(at=(xo - 0.005, 1.52, 0.075), rot=(-4, -13, 0)):
        sw, shh = 0.235, 0.60
        k.add('plastic', prism(rrect(sw, shh, 0.014, 4), 0.030, 0.005, 2), color='#1d2024', uv='box')
        k.add('gloss', prism(rrect(sw - 0.016, shh - 0.016, 0.009, 3), 0.0004).drop('nz px nx py ny').move(z=0.0154), color='#04080b', uv='box', cull=False, crevice=0)
        z = 0.0162
        body_outline(k, 0.40, (0, -0.205, z), (0.5, 1.9, 2.8), 0.0030)
        for x, y, ww, hh_, c in ((0.0, 0.135, 0.05, 0.03, (3.6, 1.6, 0.2)), (0.030, -0.008, 0.046, 0.034, (4.6, 0.5, 0.2)), (-0.022, -0.182, 0.040, 0.026, (3.6, 1.6, 0.2))):
            k.add('glow', prism(rrect(ww, hh_, 0.003, 2), 0.0002, holes=[rrect(ww - 0.005, hh_ - 0.005, 0.001, 1)]).drop('nz px nx py ny').move(x, y, z + 0.0006), color=c, cull=False, crevice=0)
        text(k, 'TIE: TOO SHORT', 0.0098, at=(0.034, 0.152, z), color=(3.6, 1.6, 0.2), slot='glow', align='left', seg=1, fit=0.074)
        text(k, 'KEYS TO', 0.0098, at=(0.060, -0.001, z), color=(4.6, 0.5, 0.2), slot='glow', seg=1, fit=0.046, align='left')
        text(k, 'WHAT?', 0.0098, at=(0.060, -0.016, z), color=(4.6, 0.5, 0.2), slot='glow', seg=1, fit=0.046, align='left')
        text(k, 'SUBJECT 41', 0.0125, at=(-0.098, 0.262, z), color=(0.5, 1.9, 2.8), slot='glow', align='left', seg=1)
        text(k, 'GUILT 12 %  (NORMAL)', 0.0098, at=(-0.098, -0.252, z), color=(0.5, 3.0, 1.3), slot='glow', align='left', seg=1)
    with k.frame(at=(xo, 0.86, 0.1545), rot=(-3, 0, 0)):
        k.add('gloss', prism(rrect(0.13, 0.20, 0.010, 3), 0.004, 0.001, 1).drop('nz').move(z=0.001), color='#0a0c0e', uv='box')
        for i in range(9):
            k.add('plastic', box(0.024, 0.018, 0.006, 0.002, 1).drop('nz'), at=((i % 3 - 1) * 0.032, 0.062 - (i // 3) * 0.027, 0.005), color='#4a5157' if i != 8 else '#2c9a55')
        with k.frame(at=(-0.022, -0.055, 0.003)):
            k.add('plastic', cyl(0.024, 0.005, seg=20, axis='z', caps='top').move(z=0.002), color=SAFETY_Y)
            k.add('plastic', lathe([(0.012, 0.004), (0.0165, 0.014), (0.017, 0.020), (0.013, 0.026), (0, 0.027)], 18, sharp=50).rot(x=90), color='#c8261a', uv='box')
        with k.frame(at=(0.034, -0.055, 0.003)):
            hw.cam_lock(k, 0.009)
    k.add('metal', bar((xo, 1.18, 0.028), (xo - 0.003, 1.34, 0.055), 0.05, 0.02, 0.004), color='#8b9197')
    k.add('paint', box(0.06, 0.006, 0.05, 0.002, 1), at=(xo, 1.04, 0.0), color='#8b9197')


def _bulb_row(k: Kit, pts, nrm, r, tint, L) -> None:
    """Round marquee bulbs in small brass sockets."""
    sock = lathe([(r * 0.92, 0), (r * 0.98, r * 0.12), (r * 0.70, r * 0.30), (r * 0.62, r * 0.45)], 10, sharp=50)._like(uv=None)
    b = lathe([(r * 0.62, r * 0.35), (r * 0.94, r * 0.70), (r, r * 1.08), (r * 0.80, r * 1.62), (0, r * 1.98)], 13, sharp=80)._like(uv=None)
    k.add('brass', join([sock.align(nrm, p) for p in pts]), color='#ffffff', uv='box', crevice=0.4)
    k.add('glow', join([b.align(nrm, p) for p in pts]), color=tuple(np.array(tint) * L), cull=False, crevice=0)


def _mask(k: Kit, H, glad: bool) -> None:
    """Theatre mask in low relief on the XY plane, H tall: domed shield, brows, nose, cut eyes and mouth."""
    W = H * 0.80
    n = 26
    out = []
    for i in range(n):
        t = i * TAU / n
        x, y = math.sin(t), math.cos(t)
        out.append((W / 2 * x * (1.0 - 0.20 * max(0, -y) ** 1.6), H * (0.44 * y if y > 0 else 0.56 * y)))
    rings = [[(x * q, y * q + H * 0.03 * (1 - q), z) for x, y in out] for q, z in ((1.0, 0.0), (1.0, 0.003), (0.93, 0.0085), (0.72, 0.0135), (0.42, 0.0165), (0.02, 0.0175))]
    g = loft(rings, caps=False, sharp=55)
    k.add('brass', g if g.face_normals()[0][:, 2].mean() > 0 else g.flip(), color='#ffffff', uv='box')
    zf = lambda x, y: float(np.interp(math.hypot(2 * x / W, y / (0.5 * H)), (0, 0.42, 0.72, 0.93, 1.0), (0.0175, 0.0165, 0.0135, 0.0085, 0.003))) + 0.0007

    def hole(pts):
        c = np.mean(np.array(pts), 0)
        fan = [(c[0], c[1], zf(*c))] + [(x, y, zf(x, y)) for x, y in pts]
        m = len(pts)
        q = Geo(fan, [[0, 1 + i, 1 + (i + 1) % m] for i in range(m)])
        k.add('plastic', q if q.face_normals()[0][0, 2] > 0 else q.flip(), color='#120807', uv='box', cull=False, crevice=0)
    sg = 1 if glad else -1
    arc = lambda x0, w_, y0, bow, th: [(x0 - w_ + 2 * w_ * u, y0 + bow * (1 - (2 * u - 1) ** 2)) for u in np.linspace(0, 1, 8)] + [(x0 + w_ - 2 * w_ * u, y0 + (bow - th) * (1 - (2 * u - 1) ** 2)) for u in np.linspace(0.12, 0.88, 7)]
    for s in (-1, 1):
        hole(arc(s * W * 0.20, W * 0.115, H * 0.085, H * (0.060 if glad else -0.012), H * (0.050 if glad else 0.055)))
        by = lambda u: H * (0.195 + (0.040 * math.sin(math.pi * u) if glad else 0.055 * (1 - u) - 0.010))
        P = [(s * W * (0.075 + 0.27 * u), by(u), zf(s * W * (0.075 + 0.27 * u), by(u)) + 0.0008) for u in np.linspace(0, 1, 6)]
        k.add('brass', tube(P, H * 0.017, 6, smooth=0, caps='round'), color='#ffffff')
    nose = [(0, H * 0.13, zf(0, H * 0.13) - 0.001), (0, H * 0.03, 0.0205), (0, -H * 0.045, 0.0225), (0, -H * 0.075, zf(0, -H * 0.075) - 0.001)]
    k.add('brass', tube(nose, H * 0.030, 8, smooth=3, caps='round', scale=lambda t: 0.55 + 0.55 * t), color='#ffffff')
    m0 = -H * (0.17 if glad else 0.30)
    hole([(x, m0 - sg * (y - m0)) for x, y in arc(0, W * 0.24, m0, H * 0.135, H * 0.115)])


def _bulb_board(hw_, hh, Yb, r) -> Geo:
    """Flat strip behind a column of bulbs at (0, y): a ring of vertices round every bulb, so that the light baked per vertex
    falls off in circles and not along the triangles of a grid."""
    v, f = [], []
    for i, y in enumerate(Yb):
        lo = -hh if i == 0 else (Yb[i - 1] + y) / 2
        hi = hh if i == len(Yb) - 1 else (Yb[i + 1] + y) / 2
        o = len(v)
        v.append((0, y, 0))
        for q in (1.0, 1.55):
            e = 0.70 if q == 1.0 else 0.88                      # both rings stay inside the cell
            v += [(min(hw_ * e, r * q) * math.cos(t), y + min(((hi - y) if math.sin(t) > 0 else (y - lo)) * e, r * q) * math.sin(t), 0) for t in np.arange(16) * TAU / 16]
        for a in range(16):  # rectangle, met at its corners, sides and quarters
            c, s_ = math.cos(a * TAU / 16), math.sin(a * TAU / 16)
            m = max(abs(c), abs(s_))
            v.append((hw_ * c / m, y + (hi - y if s_ > 0 else y - lo) * s_ / m, 0))
        for a in range(16):
            b = (a + 1) % 16
            f.append([o, o + 1 + a, o + 1 + b])
            f += [[o + 1 + j * 16 + a, o + 17 + j * 16 + a, o + 17 + j * 16 + b, o + 1 + j * 16 + b] for j in (0, 1)]
    return Geo(v, f)


def _scan_theatre(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    velvet = k.accent('#7a1420')
    pw = min(0.24, w * 0.18)
    hh = min(0.42, h * 0.18)
    dd = d * 0.62
    lac = '#3a1014'
    cream = '#efe2c4'
    y0 = 0.10
    # walnut stage: step all round with brass edge and carpet runner
    k.add('walnut', box(w - 0.004, y0 * 0.5, d - 0.004, 0.004, 2), at=(0, y0 * 0.25, 0), color='#c9b4a4', grain='x')
    k.add('walnut', box(w - 0.10, y0 * 0.5, d - 0.16, 0.004, 2), at=(0, y0 * 0.75, 0), color='#e6d3c4', grain='x')
    for y, ww, zz in ((y0 * 0.5 - 0.004, w - 0.002, d / 2 - 0.004), (y0 - 0.004, w - 0.098, d / 2 - 0.082)):
        for s in (-1, 1):
            k.add('brass', box(ww, 0.006, 0.006, 0.0015, 1), at=(0, y + 0.0015, s * (zz + 0.0005)), color='#ffffff')
    cw = w - 2 * pw - 0.10
    k.add('velvet', box(cw, 0.006, d - 0.165, 0.002, 1), at=(0, y0 + 0.003, 0), color=velvet)
    for s in (-1, 1):
        k.add('velvet', box(cw, y0 * 0.5, 0.006, 0.002, 1), at=(0, y0 * 0.75 + 0.002, s * (d / 2 - 0.079)), color=velvet)
        k.add('velvet', box(cw, 0.005, 0.082, 0.002, 1), at=(0, y0 * 0.5 + 0.002, s * (d / 2 - 0.041)), color=velvet)
        k.add('brass', rod((-cw / 2 - 0.02, y0 * 0.5 + 0.008, s * (d / 2 - 0.074)), (cw / 2 + 0.02, y0 * 0.5 + 0.008, s * (d / 2 - 0.074)), 0.005, 8), color='#ffffff')
    footprints(k, (0, y0 + 0.0062, 0.02), 0.27, '#d9b35a')
    # pillars: lacquered boxes with cream field, brass beads, fluted bases and capitals
    H = h - hh
    for s in (-1, 1):
        x = s * (w / 2 - pw / 2 - 0.004)
        k.add('gloss', box(pw + 0.0, 0.16, dd + 0.02, 0.006, 2), at=(x - s * 0.0, y0 + 0.08, 0), color=lac)
        k.add('gloss', dense(box(pw - 0.024, H - y0 - 0.16 - 0.06, dd - 0.02, 0.005, 2), 0.3, 'yz'), at=(x, y0 + 0.16 + (H - y0 - 0.22) / 2, 0), color=lac)
        k.add('gloss', box(pw, 0.06, dd + 0.02, 0.006, 2), at=(x, H - 0.03, 0), color=lac)
        for y, t in ((y0 + 0.166, 0.012), (H - 0.066, 0.012), (y0 + 0.020, 0.008)):
            k.add('brass', box(pw + 0.006 - (0.020 if y != y0 + 0.020 else 0.0), t, dd + 0.004 + (0.022 if y == y0 + 0.020 else 0.0), 0.003, 2), at=(x, y, 0), color='#ffffff')
        for zs in (1, -1):
            zf = zs * (dd / 2 - 0.0095)
            ph = H - y0 - 0.30
            yc = y0 + 0.16 + (H - y0 - 0.22) / 2
            with k.frame(at=(x, yc, zf), rot=(0, 0 if zs > 0 else 180, 0)):
                if zs > 0:
                    n = max(6, round((ph - 0.05) / 0.15))
                    Yb = [(i - (n - 1) / 2) * (ph - 0.08) / (n - 1) for i in range(n)]
                    k.add('gloss', _bulb_board((pw - 0.075) / 2, ph / 2, Yb, 0.040).move(z=0.002), color=cream, uv='box', cull=False)
                else:
                    k.add('gloss', prism(rrect(pw - 0.075, ph, 0.012, 4), 0.004, 0.001, 1).drop('nz'), color=cream, uv='box')
                k.add('brass', prism(rrect(pw - 0.060, ph + 0.015, 0.018, 4), 0.008, 0.002, 1, holes=[rrect(pw - 0.082, ph - 0.007, 0.010, 4)]).drop('nz'), at=(0, 0, 0.002), color='#ffffff', uv='box')
                if zs > 0:
                    _bulb_row(k, [(0, y, 0.002) for y in Yb], (0, 0, 1), 0.0225, (1.0, 0.66, 0.32), 3.0)
        # inside faces: brass sensor grille with a green and a red eye
        with k.frame(at=(s * (w / 2 - pw + 0.006), h * 0.50, 0), rot=(0, -90 * s, 0)):
            k.add('brass', prism(rrect(dd * 0.62, h * 0.38, 0.02, 4), 0.006, 0.0015, 1, holes=[rrect(dd * 0.62 - 0.03, h * 0.38 - 0.03, 0.01, 4)]).drop('nz'), at=(0, 0, 0.003), color='#ffffff', uv='box')
            k.add('perf', plane(dd * 0.62 - 0.028, h * 0.38 - 0.028).move(z=0.002), color='#c9a45e', cull=False, crevice=0, uv='box')
            dark(k, dd * 0.62 - 0.028, h * 0.38 - 0.028, (0, 0, 0.0010))
    # entablature: stepped cornice, marquee field with letters, bulbs all along
    yb = H + hh / 2
    k.add('gloss', dense(box(w - 0.008, hh - 0.05, dd, 0.006, 2), 0.2, 'xz'), at=(0, yb - 0.02, 0), color=lac)
    k.add('gloss', box(w - 0.002, 0.034, dd + 0.05, 0.006, 2), at=(0, h - 0.020, 0), color=lac)
    k.add('brass', box(w - 0.004, 0.012, dd + 0.030, 0.003, 2), at=(0, h - 0.043, 0), color='#ffffff')
    k.add('brass', box(w - 0.004, 0.012, dd + 0.012, 0.003, 2), at=(0, H + 0.008, 0), color='#ffffff')
    fw, fh = w - 0.20, hh - 0.165
    for zs in (1, -1):
        with k.frame(at=(0, yb - 0.018, zs * dd / 2), rot=(0, 0 if zs > 0 else 180, 0)):
            k.add('gloss', dense(prism(rrect(fw, fh, 0.02, 5), 0.006, 0.0015, 1).drop('nz'), 0.11, 'xy'), at=(0, 0, 0.002), color=cream, uv='box')
            k.add('brass', prism(rrect(fw + 0.018, fh + 0.018, 0.028, 5), 0.010, 0.002, 1, holes=[rrect(fw - 0.006, fh - 0.006, 0.017, 5)]).drop('nz'), at=(0, 0, 0.004), color='#ffffff', uv='box')
            if zs > 0:
                lines(k, [('SECURITY THEATRE', 1.55), ('NOW SHOWING: YOU', 0.86)], fh * 0.235, (0, 0, 0.0052), '#7a1420', fit=fw * 0.90, weight=0.19, seg=3)
                n = max(8, round(fw / 0.105))
                rb = 0.0185
                P = [((i - (n - 1) / 2) * (w - 0.10) / (n - 1), s * (fh / 2 + 0.034), 0.001) for i in range(n) for s in (-1, 1)] + [(s * (w - 0.10) / 2, 0, 0.001) for s in (-1, 1)]
                _bulb_row(k, P, (0, 0, 1), rb, (1.0, 0.66, 0.32), 3.0)
            else:
                lines(k, [('EXIT, PURSUED', 1.3), ('BY A FORM', 1.0)], fh * 0.22, (0, 0, 0.0052), '#7a1420', fit=fw * 0.8, seg=3)
    # masks in brass on the plinths: one amused, one bored
    for s in (-1, 1):
        with k.frame(at=(s * (w / 2 - pw / 2 - 0.004), y0 + 0.094, dd / 2 + 0.0095)):
            _mask(k, min(0.118, pw * 0.50), s < 0)
    # velvet: swagged valance under the bridge and gathered legs tied back to the pillars
    xw = w / 2 - pw + 0.004
    for zs in (1, -1):
        zc = zs * (dd / 2 - 0.055)
        top, n = H - 0.004, 48
        pts = []
        for v_ in np.linspace(0, 1, 8):
            row = []
            for i in range(n + 1):
                u = i / n * 2 - 1
                sw = abs(math.sin(u * math.pi * 1.5))      # three swags
                drop = (0.115 + 0.10 * sw) * v_
                fold = 0.011 * math.sin(v_ * (8 + 12 * sw)) * sw + 0.007 * math.cos(u * math.pi * 1.5 * 6) * (1 - sw) * v_
                row.append((u * xw, top - drop, zc + fold * (0.3 + v_)))
            pts.append(row)
        g = sheet(np.array(pts), sharp=80)
        g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
        k.add('velvet', g, color=velvet, cull=False, crevice=0)          # two sheets back to back would shade each other in blotches
        k.add('velvet', g.flip().move(z=-0.0008), color=velvet.shade(0.8), cull=False, crevice=0)
        hem = [pts[-1][i] for i in range(0, n + 1)]
        k.add('brass', tube(np.array(hem), 0.0042, 6, smooth=0, caps=None), color='#ffffff')
        for s in (-1, 1):  # curtain legs
            rows = []
            yt_, yk = H - 0.03, 1.02
            m = 26
            for y in list(np.linspace(yt_, yk, 7)) + list(np.linspace(yk - 0.05, y0 + 0.016, 5)):
                t = (yt_ - y) / (yt_ - yk)
                if t <= 1:
                    wd = 0.19 * (1 - t) ** 1.6 + 0.052
                else:
                    wd = 0.052 + 0.055 * min(1, (t - 1) * 2.4) ** 0.8
                row = []
                for i in range(m + 1):
                    u = i / m
                    amp = 0.013 * (0.55 + 0.45 * min(1, abs(t - 1) * 3))
                    row.append((s * (xw - 0.004 - wd * u), y, zc - zs * 0.040 + amp * math.sin(u * math.pi * 9 + s) + 0.004 * math.sin(u * 40 + t * 3)))
                rows.append(row)
            g = sheet(np.array(rows), sharp=80)
            g = g if (g.face_normals()[0][:, 2].mean() > 0) else g.flip()
            k.add('velvet', g, color=velvet, cull=False)
            k.add('velvet', g.flip().move(z=-0.0008), color=velvet.shade(0.8), cull=False)
            c = np.array([s * (xw - 0.030), yk, zc - zs * 0.040])
            k.add('brass', torus(0.034, 0.0055, 20, 7).rot(z=12 * s).scale(1.05, 1, 0.75).move(*c), color='#ffffff')
            k.add('velvet', lathe([(0.012, -0.085), (0.011, -0.045), (0.006, -0.026), (0.009, -0.016), (0.005, 0), (0, 0.001)], 12, sharp=50).move(c[0] - s * 0.02, yk - 0.012, c[2] + zs * 0.030), color='#d9b35a')


def _scan_decon(k: Kit) -> None:
    w, h, d = k.w, k.h, k.d
    col = k.accent('#e4e8e7')
    inox = '#c9ced1'
    blue = (0.09, 0.58, 2.0)
    pw = min(0.16, w * 0.125)
    hh = 0.24
    H = h - hh
    # sump with grating: foot bath
    bh = 0.075
    k.add('metal', prism(rrect(w - 0.006, d - 0.006, 0.02, 3), bh, 0.003, 1, holes=[rrect(w - 2 * pw - 0.05, d - 0.10, 0.012, 3)]).rot(x=90), at=(0, bh / 2, 0), color=inox, uv='box', grain='x')
    gw, gd = w - 2 * pw - 0.052, d - 0.102
    k.add('gloss', plane(gw, gd, axis='y').move(y=bh * 0.45), color='#3f7f93', uv='box', cull=False, crevice=0)
    n = int(gw / 0.032)
    k.add('metal', join([box(0.0045, 0.022, gd).drop('ny').move((i - (n - 1) / 2) * gw / n, bh - 0.012, 0)._like(uv=None) for i in range(n)]), color='#aeb4ba', uv='box', crevice=0.8)
    for z in (-gd * 0.3, 0, gd * 0.3):
        k.add('metal', rod((-gw / 2, bh - 0.014, z), (gw / 2, bh - 0.014, z), 0.0035, 6), color='#aeb4ba')
    for s in (-1, 1):  # non-slip ramps' yellow nosing
        m = max(6, round((w - 2 * pw) / 0.11))
        for i in range(m):
            x0 = -(w / 2 - pw) + i * (w - 2 * pw) / m
            x1 = x0 + (w - 2 * pw) / m
            k.add('paint', Geo([(x0, bh + 0.0006, s * (d / 2 - 0.044)), (x1, bh + 0.0006, s * (d / 2 - 0.044)), (x1, bh + 0.0006, s * (d / 2 - 0.012)), (x0, bh + 0.0006, s * (d / 2 - 0.012))], [[3, 2, 1, 0]]), color=SAFETY_Y if i % 2 else INK, uv='box', cull=False, crevice=0)
    for s in (-1, 1):
        x = s * (w / 2 - pw / 2 - 0.002)
        k.add('paint', dense(prism(rrect(pw, d - 0.05, 0.035, 5), H - bh, 0.003, 1).rot(x=90), 0.3, 'yz'), at=(x, (H + bh) / 2, 0), color=col, uv='box')
        xi = s * (w / 2 - pw - 0.0025)
        # inner face: stainless splash panel, spray manifolds with nozzles, blue light strips
        wz, ykk = d - 0.17, bh + 0.05 + (H - bh - 0.10) * 0.30
        k.add('plastic', box(0.004, H - bh - 0.10, wz, 0.001, 1), at=(xi, (H + bh) / 2, 0), color='#7f8b8f')
        nzt, nyt = max(4, round(wz / 0.145)), max(6, round((H - 0.05 - ykk) / 0.145))
        tz, ty = wz / nzt, (H - 0.05 - ykk) / nyt
        g3 = [[], [], []]
        for a_ in range(nzt):
            for b_ in range(nyt):
                g3[0 if (a_ + b_ * 3) % 7 else 1 + (b_ % 2)].append(box(0.007, ty - 0.004, tz - 0.004, 0.0022, 1).drop('nx' if s < 0 else 'px').rot(y=k.r(-0.25, 0.25), z=k.r(-0.25, 0.25)).move(xi - s * 0.0022, ykk + (b_ + 0.5) * ty, -wz / 2 + (a_ + 0.5) * tz)._like(uv=None))
        for g_, c_ in zip(g3, ('#dfe7e6', '#c9dadb', '#8fb7c4')):
            if g_:
                k.add('gloss', join(g_), color=c_, uv='box')
        k.add('metal', dense(box(0.008, ykk - bh - 0.052, wz, 0.002, 1), 0.15, 'yz'), at=(xi - s * 0.002, (ykk + bh + 0.05) / 2, 0), color='#dfe3e5', grain='z')
        k.add('metal', box(0.012, 0.010, wz, 0.003, 1), at=(xi - s * 0.004, ykk, 0), color='#c9ced1', grain='z')
        for z in (-d * 0.20, d * 0.20):
            k.add('metal', rod((xi - s * 0.026, bh + 0.10, z), (xi - s * 0.026, H - 0.03, z), 0.0095, 12), color='#b4b9bd')
            k.add('metal', sphere(0.0125, 12, 6).move(xi - s * 0.026, bh + 0.10, z), color='#b4b9bd')
            for q in range(5):
                y = bh + 0.24 + q * (H - bh - 0.42) / 4
                k.add('metal', box(0.026, 0.016, 0.028, 0.002, 1), at=(xi - s * 0.016, y - 0.08, z), color='#8b9197')
                dv = np.array([-s * 1.0, (0.35, 0.18, 0, -0.18, -0.35)[q], -0.35 * (1 if z > 0 else -1)])
                dv /= np.linalg.norm(dv)
                o = np.array([xi - s * 0.026, y, z])
                k.add('brass', lathe([(0.0085, 0.004), (0.0115, 0.010), (0.0115, 0.022), (0.007, 0.030), (0.0035, 0.034), (0, 0.033)], 12, sharp=40).align(dv, o), color='#ffffff')
        for zs in (-1, 1):
            k.add('glow', prism(rrect(0.016, H - bh - 0.24, 0.0078, 4), 0.003, 0.0008, 1).drop('nz'), at=(x, (H + bh) / 2, zs * (d / 2 - 0.0255)), rot=(0, 0 if zs > 0 else 180, 0), color=blue, cull=False, crevice=0)
        k.add('plastic', box(0.010, H - ykk - 0.09, 0.034, 0.003, 1), at=(xi - s * 0.006, (H - 0.05 + ykk) / 2, 0), color='#c9ced1')
        k.add('glow', plane(0.016, H - ykk - 0.13).rot(y=-90 * s).move(xi - s * 0.0116, (H - 0.05 + ykk) / 2, 0), color=tuple(np.array(blue) * 0.8), cull=False, crevice=0)
    # bridge with title, tank and pump lines on top
    yb = H + hh * 0.36
    bhh = hh * 0.72
    k.add('paint', dense(prism(rrect(w - 0.004, bhh, 0.02, 4), d - 0.05, 0.003, 1), 0.3, 'xz'), at=(0, yb, 0), color=col, uv='box')
    F = d / 2 - 0.025
    k.add('paint', prism(rrect(w * 0.78, bhh * 0.62, 0.010, 3), 0.004, 0.001, 1).drop('nz'), at=(0, yb, F + 0.0015), color='#1f5f8f', uv='box')
    text(k, 'DECONTAMINATION', bhh * 0.27, at=(0, yb + bhh * 0.09, F + 0.0036), color='#ffffff', fit=w * 0.70, weight=0.2, seg=3)
    text(k, 'OF CALENDARS', bhh * 0.12, at=(0, yb - bhh * 0.17, F + 0.0036), color='#cfe4ee', fit=w * 0.5, seg=2)
    with k.frame(at=(0, yb, -F), rot=(0, 180, 0)):
        text(k, 'CLEAN SIDE (RELATIVELY)', bhh * 0.22, at=(0, 0, 0), color='#1f5f8f', fit=w * 0.7)
    k.add('glow', plane(w - 2 * pw - 0.10, 0.09, axis='y').flip().move(0, H - 0.0010, 0), color=(2.4, 3.6, 5.4), cull=False, crevice=0)
    k.add('metal', lathe([(0, 0), (0.05, 0.004), (0.068, 0.022), (0.068, w * 0.36), (0.05, w * 0.36 + 0.018), (0, w * 0.36 + 0.022)], 26, sharp=60).rot(z=-90).move(-w * 0.32, h - 0.0705, -d * 0.12), color='#b4b9bd')
    for x in (-w * 0.24, -w * 0.02):
        k.add('metal', box(0.03, 0.030, 0.15, 0.002, 1), at=(x, H + bhh + 0.006, -d * 0.12), color='#8b9197')
        k.add('metal', cyl(0.0695, 0.018, seg=26, caps='none', axis='x').move(x, h - 0.0705, -d * 0.12), color='#8b9197')
    pipe(k, [(w * 0.05, h - 0.0705, -d * 0.12), (w * 0.14, h - 0.0705, -d * 0.12), (w * 0.14, h - 0.0705, d * 0.12), (w * 0.40, h - 0.0705, d * 0.12), (w * 0.40, H + bhh - 0.004, d * 0.12)], 0.013, '#2f6fa8', bend=0.035, seg=12)
    ball_valve(k, (w * 0.27, h - 0.0705, d * 0.12), (1, 0, 0), (0, 0, 1), 0.012, '#c23b2e')
    # strip curtain at the back half: overlapping milky strips
    ns = max(5, round((w - 2 * pw) / 0.135))
    sw = (w - 2 * pw - 0.016) / ns
    for i in range(ns):
        x = -(w - 2 * pw) / 2 + 0.008 + (i + 0.5) * sw
        z = -d * 0.36 + (0.007 if i % 2 else 0)
        k.add('clear', sheet(np.array([[(x + (u - 0.5) * (sw + 0.026), y, z + 0.010 * math.sin(math.pi * u) + 0.012 * math.sin(i * 1.7) * ((H - y) / H) ** 2) for u in np.linspace(0, 1, 5)] for y in np.linspace(H - 0.004, bh + 0.02, 4)]), sharp=80), color=(0.62, 0.80, 0.90) if i % 4 else (0.80, 0.62, 0.16), cull=False, crevice=0)
    k.add('metal', box(w - 2 * pw - 0.01, 0.045, 0.02, 0.002, 1), at=(0, H - 0.0225, -d * 0.36 + 0.020), color='#b4b9bd')
    xr = w / 2 - pw / 2 - 0.002
    with k.frame(at=(-xr, H - 0.045, F + 0.0006)):
        text(k, 'WET', 0.030, at=(0, 0, 0), color='#1f5f8f', fit=pw * 0.8)
    with k.frame(at=(xr, H - 0.045, F + 0.0006)):
        text(k, 'DRY', 0.030, at=(0, 0, 0), color='#1f5f8f', fit=pw * 0.8)


# ───────────────────────────── baggage scanner ─────────────────────────────

def _inset(p, e) -> np.ndarray:
    """Outline moved inward by e (mitred, clamped); p counter-clockwise."""
    p = np.asarray(p, float)
    a, b = p - np.roll(p, 1, 0), np.roll(p, -1, 0) - p
    a, b = (q / np.maximum(np.linalg.norm(q, axis=1), 1e-12)[:, None] for q in (a, b))
    na, nb = np.stack([-a[:, 1], a[:, 0]], 1), np.stack([-b[:, 1], b[:, 0]], 1)
    m = na + nb
    m /= np.maximum(np.linalg.norm(m, axis=1), 1e-9)[:, None]
    return p + m * (e / np.maximum((m * na).sum(1), 0.5))[:, None]


def _outline_distance(P, p) -> np.ndarray:
    a, b = p, np.roll(p, -1, 0)
    d = b - a
    t = np.clip(((P[:, None] - a) * d).sum(2) / np.maximum((d * d).sum(1), 1e-18), 0, 1)
    return np.linalg.norm(P[:, None] - a - d * t[..., None], axis=2).min(1)


def _outline_contains(P, p) -> np.ndarray:
    a, b = p, np.roll(p, -1, 0)
    y = P[:, 1:2]
    c = (a[:, 1] > y) != (b[:, 1] > y)
    x = a[:, 0] + (y - a[:, 1]) * (b[:, 0] - a[:, 0]) / np.where(np.abs(b[:, 1] - a[:, 1]) < 1e-15, 1e-15, b[:, 1] - a[:, 1])
    return ((c & (P[:, 0:1] < x)).sum(1) % 2) == 1


def radiograph(k: Kit, w, h, items, z=0.0, light=0.12) -> None:
    """Transmission picture on the XY plane: overlapping objects absorb light, as in a real baggage scanner.
    items = [(kind, outline or [outline, hole…], profile)]; kind o organic, g mixed, b metal; profile = [(distance from the
    outline, thickness)…]: thick at the rim = a hollow thing, thick in the middle = a solid one. All outlines are cut into one
    flat triangulation, so every overlap gets its own true colour."""
    from mathutils.geometry import delaunay_2d_cdt
    absorb = dict(o=(0.10, 0.66, 2.3), g=(1.55, 0.44, 1.35), b=(2.3, 1.30, 0.42))
    V, E, S = [], [], []

    def ring(p):
        o = len(V)
        V.extend(Vector(q) for q in p)
        E.extend((o + i, o + (i + 1) % len(p)) for i in range(len(p)))
    ring([(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)])
    for ty, shape, prof in items:
        loops = [np.asarray(q, float) for q in (shape if isinstance(shape[0][0], (tuple, list, np.ndarray)) else [shape])]
        fixed = []
        for i, q in enumerate(loops):
            q = np.clip(q, (-w / 2 + 1e-5, -h / 2 + 1e-5), (w / 2 - 1e-5, h / 2 - 1e-5))
            area = (q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]).sum()
            q = q if (area > 0) == (i == 0) else q[::-1]
            fixed.append(q)
            ring(q)
            for d, _ in prof[1:]:
                ring(_inset(q, d))
        S.append((np.array(absorb[ty]), fixed, np.array(prof, float)))
    vv, _, ff, *_ = delaunay_2d_cdt(V, E, [], 0, 1e-6)
    vv = np.array([tuple(q) for q in vv])
    ff = np.array([f for f in ff if len(f) == 3])
    c = vv[ff].mean(1)
    tau = np.zeros((len(ff), 3, 3))
    for a, loops, prof in S:
        m = _outline_contains(c, loops[0])
        for q in loops[1:]:
            m &= ~_outline_contains(c, q)
        if not m.any():
            continue
        P = vv[ff[m]].reshape(-1, 2)
        d = np.min([_outline_distance(P, q) for q in loops], 0)
        tau[m] += np.interp(d, prof[:, 0], prof[:, 1]).reshape(-1, 3, 1) * a
    col = light * np.array((1.0, 1.02, 1.05)) * np.exp(-tau)
    p, q = vv[ff[:, 1]] - vv[ff[:, 0]], vv[ff[:, 2]] - vv[ff[:, 0]]
    n = p[:, 0] * q[:, 1] - p[:, 1] * q[:, 0]
    ff = np.where(n[:, None] < 0, ff[:, ::-1], ff)
    col = np.where(n[:, None, None] < 0, col[:, ::-1], col)
    k.add('glow', Geo([(x, y, z) for x, y in vv], ff.tolist()), color=(1, 1, 1), vcol=lambda P, N: col.reshape(-1, 3), cull=False, crevice=0)


def _bag_items(cx, cy, s, depth, tilt=0.0) -> list:
    """X-ray of a travelling case, width s: shell, frame, locks, handle; the case inside the case follows."""
    ww, hh, out = s, s * 0.66, []
    ca, sa = math.cos(tilt * DEG), math.sin(tilt * DEG)
    at = lambda pts: [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts]
    sg = 4 if depth < 2 else 2
    out.append(('o', at(rrect(ww, hh, s * 0.09, sg)), [(0, 0.80), (s * 0.016, 0.62), (s * 0.032, 0.17)]))
    if depth < 3:
        out.append(('b', [at(rrect(ww - s * 0.036, hh - s * 0.036, s * 0.075, sg)), at(rrect(ww - s * 0.056, hh - s * 0.056, s * 0.066, sg))], [(0, 0.62)]))
        hd = lambda a, b: round_poly([(-a, 0), (a, 0), (a * 0.86, b), (-a * 0.86, b)], [0.001, 0.001, s * 0.03, s * 0.03], 3)
        out.append(('b', [at([(x, y + hh / 2) for x, y in hd(s * 0.15, s * 0.105)]), at([(x, y + hh / 2 + s * 0.001) for x, y in hd(s * 0.118, s * 0.074)])], [(0, 0.55)]))
        for sx in (-1, 1):
            out.append(('b', at([(x + sx * ww * 0.31, y + hh * 0.455) for x, y in rrect(s * 0.075, s * 0.042, s * 0.008, 2)]), [(0, 1.1)]))
            out.append(('b', at([(x + sx * ww * 0.31, y - hh * 0.475) for x, y in rrect(s * 0.09, s * 0.026, s * 0.006, 2)]), [(0, 1.0)]))
    return out


def xray_picture(k: Kit, w, h, z=0.0, variant=0) -> None:
    """What the machine sees: a bag that contains a smaller bag that contains a smaller bag… and a duck."""
    radiograph(k, w, h, _xray_items(w, h), z)
    # tool strip of the viewer: materials legend
    for i, c in enumerate(((0.62, 0.30, 0.05), (0.13, 0.42, 0.16), (0.06, 0.17, 0.42))):
        k.add('glow', prism([(x + w * 0.460, y + h * (0.32 - i * 0.13)) for x, y in rrect(w * 0.042, h * 0.085, 0.002, 2)], 0.0001).drop('nz px nx py ny').move(z=z + 0.0005), color=tuple(np.array(c) * 0.28), cull=False, crevice=0)


def _xray_items(w, h) -> list:
    """One traveller's luggage: a case holding a smaller case holding a smaller case, and what else one needs."""
    s = min(w * 0.80, h * 1.12)
    cx, cy = -w * 0.035, -h * 0.045
    I = _bag_items(cx, cy, s, 0)
    P = lambda pts, x=0.0, y=0.0, f=1.0, a=0.0: [(cx + (x + f * (p * math.cos(a * DEG) - q * math.sin(a * DEG))) * s, cy + (y + f * (p * math.sin(a * DEG) + q * math.cos(a * DEG))) * s) for p, q in pts]
    arc = lambda r, a0, a1, n: [(r * math.cos(t * DEG), r * math.sin(t * DEG)) for t in np.linspace(a0, a1, n)]
    circ = lambda r, n=14: arc(r, 0, 360 - 360 / n, n)
    e = s * 0.001
    # a jumper, a report nobody has read, a laptop nobody has opened
    I.append(('o', P(catmull([(-0.40, -0.27, 0), (-0.43, -0.12, 0), (-0.34, -0.02, 0), (-0.16, -0.05, 0), (0.02, 0.00, 0), (0.20, -0.06, 0), (0.40, -0.03, 0), (0.44, -0.18, 0), (0.38, -0.28, 0), (0.0, -0.295, 0)], 3, closed=True)[:, :2]), [(0, 0.10), (20 * e, 0.24), (60 * e, 0.34)]))
    I.append(('o', P(rrect(0.23, 0.30, 0.004, 1), -0.17, -0.03, 1, 9), [(0, 0.42)]))
    I.append(('o', P(rrect(0.015, 0.30, 0.002, 1), -0.277, -0.047, 1, 9), [(0, 0.5)]))
    I.append(('g', P(rrect(0.36, 0.25, 0.012, 2), 0.20, 0.115, 1, -3), [(0, 0.45), (6 * e, 0.24)]))
    for q in range(3):
        I.append(('b', P(rrect(0.074, 0.040, 0.004, 1), 0.10 + q * 0.082, 0.03 - q * 0.0043, 1, -3), [(0, 0.42)]))
    I.append(('b', P(rrect(0.055, 0.055, 0.004, 1), 0.285, 0.185, 1, -3), [(0, 0.55)]))
    # umbrella along the top: canopy folded round its ribs, steel shaft, wooden crook
    I.append(('g', P([(-0.27, -0.004), (-0.25, -0.012), (0.10, -0.026), (0.115, -0.012), (0.115, 0.012), (0.10, 0.026), (-0.25, 0.012), (-0.27, 0.004)], -0.10, 0.205, 1, 3), [(0, 0.35), (7 * e, 1.0)]))
    I.append(('b', P([(-0.31, -0.0035), (0.20, -0.0035), (0.20, 0.0035), (-0.31, 0.0035)], -0.10, 0.205, 1, 3), [(0, 1.0)]))
    I.append(('o', P([(0.185, -0.011), (0.185, 0.011)] + [(0.245 + 0.045 * math.cos(t), -0.034 + 0.045 * math.sin(t)) for t in np.linspace(math.pi / 2, -math.pi / 2, 8)] + [(0.245 + 0.023 * math.cos(t), -0.034 + 0.023 * math.sin(t)) for t in np.linspace(-math.pi / 2, math.pi / 2, 7)], -0.10, 0.205, 1, 3), [(0, 1.0)]))
    # rubber duck, hollow
    duck = catmull([(-0.115, 0.018, 0), (-0.098, -0.040, 0), (-0.045, -0.066, 0), (0.045, -0.064, 0), (0.082, -0.030, 0), (0.074, 0.014, 0), (0.060, 0.030, 0), (0.092, 0.058, 0), (0.088, 0.104, 0), (0.045, 0.126, 0), (0.004, 0.106, 0), (-0.006, 0.060, 0), (-0.004, 0.030, 0), (-0.050, 0.014, 0)], 3, closed=True)[:, :2]
    I.append(('o', P(duck, -0.285, 0.045), [(0, 1.15), (6 * e, 0.95), (14 * e, 0.26)]))
    I.append(('o', P([(0.088, 0.088), (0.128, 0.080), (0.128, 0.066), (0.090, 0.062)], -0.285, 0.045), [(0, 0.7)]))
    # stapler, asleep on the bottom
    I.append(('b', P([(-0.13, 0), (0.12, 0), (0.12, 0.014), (-0.13, 0.014)], -0.265, -0.262), [(0, 1.1)]))
    I.append(('b', P([(-0.13, 0.020), (0.10, 0.034), (0.125, 0.044), (0.115, 0.066), (0.05, 0.072), (-0.10, 0.056), (-0.135, 0.042)], -0.265, -0.262), [(0, 0.7), (8 * e, 0.42)]))
    I.append(('b', [P(circ(0.0085, 8), -0.385, -0.232)], [(0, 1.4)]))
    # mug with a spoon in it
    I.append(('g', P(round_poly([(-0.050, -0.056), (0.050, -0.056), (0.054, 0.056), (-0.054, 0.056)], 0.012, 2), -0.105, -0.205), [(0, 1.5), (7 * e, 1.1), (15 * e, 0.42)]))
    I.append(('g', [P([(0.050 + 0.040 * math.cos(t), 0.036 * math.sin(t)) for t in np.linspace(-1.45, 1.45, 8)], -0.105, -0.205), P([(0.050 + 0.026 * math.cos(t), 0.024 * math.sin(t)) for t in np.linspace(-1.35, 1.35, 7)], -0.105, -0.205)], [(0, 1.0)]))
    I.append(('b', P([(-0.003, -0.05), (0.003, -0.05), (0.004, 0.075), (0.012, 0.09), (0.012, 0.112), (0, 0.122), (-0.012, 0.112), (-0.012, 0.09), (-0.004, 0.075)], -0.125, -0.20, 1, -13), [(0, 1.3)]))
    # banana, brought from home
    ban = [(0.130 * math.cos(t), 0.130 * math.sin(t)) for t in np.linspace(-2.75, -0.45, 10)] + [((0.130 - 0.040 * math.sin(math.pi * u) ** 0.7 - 0.006) * math.cos(-0.45 - 2.30 * u), (0.130 - 0.040 * math.sin(math.pi * u) ** 0.7 - 0.006) * math.sin(-0.45 - 2.30 * u)) for u in np.linspace(0.0, 1.0, 10)]
    I.append(('o', P(ban, -0.24, -0.055, 1, 14), [(0, 0.35), (13 * e, 1.05)]))
    # the case in the case in the case
    c1x, c1y, s1 = cx + s * 0.225, cy - s * 0.085, s * 0.44
    I += _bag_items(c1x, c1y, s1, 1, -4)
    I += _bag_items(c1x + s1 * 0.05, c1y - s1 * 0.05, s1 * 0.60, 2, 5)
    I += _bag_items(c1x + s1 * 0.07, c1y - s1 * 0.06, s1 * 0.33, 3, -8)
    I.append(('b', [(c1x + s1 * 0.07 + s1 * 0.05 * math.cos(t), c1y - s1 * 0.06 + s1 * 0.05 * math.sin(t)) for t in np.linspace(0, TAU, 10)[:-1]], [(0, 1.8)]))
    # charger: plug and a lead wound twice
    for r in (0.052, 0.041):
        I.append(('b', [P(circ(r), 0.115, 0.095), P(circ(r - 0.0042), 0.115, 0.095)], [(0, 0.75)]))
    I.append(('g', P(rrect(0.052, 0.044, 0.008, 2), 0.19, 0.115, 1, 20), [(0, 1.2), (6 * e, 0.8)]))
    for q in (-0.010, 0.010):
        I.append(('b', P([(-0.002 + q, 0.02), (0.002 + q, 0.02), (0.002 + q, 0.048), (-0.002 + q, 0.048)], 0.19, 0.115, 1, 20), [(0, 1.6)]))
    # keys, coins
    for x, y, r in ((0.335, 0.165, 0.014), (0.362, 0.152, 0.011), (0.318, 0.190, 0.012)):
        I.append(('b', P(circ(r, 9), x, y), [(0, 1.5)]))
    return I


def _cabin_case(k: Kit, w, h, d, col: Col) -> None:
    """Ribbed polycarbonate cabin case lying on its long side, wheels to the left, on y = 0; seen from +Z."""
    c = lin(col)
    for s in (-1, 1):  # two shells, zip between them
        shell = solid(loft([[(x, y + h / 2, s * z) for x, y in rrect(w - e, h - e, r, 5)] for z, e, r in ((0.004, 0.004, 0.036), (d / 2 - 0.022, 0.0, 0.038), (d / 2 - 0.007, 0.010, 0.036), (d / 2, 0.034, 0.028))], sharp=40))
        k.add('plastic', shell, color=c, uv='box')
        n = max(5, round(h / 0.034))
        for i in range(n):
            y = 0.034 + (h - 0.068) * i / (n - 1)
            L = w - 0.075 - (0.02 if i in (0, n - 1) else 0)
            k.add('plastic', solid(loft([[(x, y + yy, s * (d / 2 + z)) for x, yy in rrect(L - 2 * e, 0.015 - 2 * e, 0.007 - e, 2)] for z, e in ((-0.004, 0.0), (0.0024, 0.001), (0.0042, 0.0045))], sharp=50)), color=c.shade(1.06), uv='box')
    k.add('fabric', prism(rrect(w - 0.010, h - 0.010, 0.032, 5), 0.010), at=(0, h / 2, 0), color='#1b1d20', uv='box')
    for sy in (0.17, 0.83):  # wheels in their forks
        for s in (-1, 1):
            k.add('plastic', box(0.020, 0.044, 0.030, 0.006, 2), at=(-w / 2 - 0.004, h * sy, s * d * 0.30), color='#1b1d20')
            k.add('rubber', cyl(0.019, 0.014, seg=16, axis='z', bevel=0.003), at=(-w / 2 - 0.020, h * sy, s * d * 0.30), color='#2a2d30')
    for s in (-1, 1):  # telescopic handle, pushed in
        k.add('metal', cyl(0.006, 0.026, seg=8, axis='x'), at=(w / 2 + 0.009, h * (0.5 + s * 0.20), -d * 0.18), color='#aeb4ba')
    k.add('plastic', box(0.018, h * 0.46, 0.030, 0.006, 2), at=(w / 2 + 0.024, h / 2, -d * 0.18), color='#1b1d20')
    k.add('plastic', sweep(rrect(0.020, 0.011, 0.004, 2), catmull([(-0.062, h - 0.002, 0), (-0.050, h + 0.022, 0), (0.050, h + 0.022, 0), (0.062, h - 0.002, 0)], 4), up=(0, 0, 1)), color='#1b1d20')
    with k.frame(at=(w * 0.32, h * 0.93, d * 0.10)):  # priority tag, hanging over the front
        k.add('rubber', tube([(-0.004, 0.012, 0.0), (-0.004, 0.022, d * 0.36), (0.0, 0.004, d * 0.44)], 0.0016, 5, smooth=5), color='#1b1d20', uv='box')
        with k.frame(at=(0.0, 0.006, d * 0.44), rot=(-3, 0, 5)):
            k.add('plastic', prism([(x, y - 0.040) for x, y in rrect(0.042, 0.088, 0.008, 3)], 0.003, 0.0008, 1), color='#e0b13a', uv='box')
            lines(k, [('LATE', 1.35), ('AND', 0.6), ('OVERSIZE', 0.72)], 0.0105, (0, -0.042, 0.0015), INK, fit=0.034)


def _hat_box(k: Kit, r, h, col: Col) -> None:
    k.add('paper', cyl(r, h, seg=36, caps='bottom').move(y=h / 2), color=col)
    k.add('paper', lathe([(r + 0.003, h * 0.74), (r + 0.003, h), (r - 0.002, h + 0.003), (0, h + 0.004)], 36, sharp=40), color=lin(col).shade(1.05))
    for i in range(18):
        a = (i + 0.5) * TAU / 18
        q = [(math.sin(a + da) * (r + 0.0005), y, math.cos(a + da) * (r + 0.0005)) for da, y in ((-0.075, 0.004), (0.075, 0.004), (0.075, h * 0.735), (-0.075, h * 0.735))]
        k.add('paint', Geo(q, [[0, 1, 2, 3]]), color='#7a1f28', uv='box', cull=False, crevice=0)
    k.add('leather', sweep(rrect(0.012, 0.0022), [(math.sin(t) * (r + 0.004), h * 0.84 + (h * 0.55 * math.cos(t)) * (1 if abs(t) < math.pi / 2 else 0), math.cos(t) * 0.0) for t in np.linspace(-math.pi / 2, math.pi / 2, 13)], up=(0, 0, 1)), color='#3a2418')


def _curtain(k: Kit, ow, oh, s, slot='rubber', col: Col = '#2b2e31', back: Col = '#1f2124', wake=True) -> None:
    """Lead curtain in a mouth, on the XY plane, top at oh/2: two staggered rows of heavy strips; `wake` = something just passed."""
    ns = 9
    for row in (0, 1):
        for i in range(ns - row):
            sw = (ow - 0.02) / ns
            x = (i + 0.5 + 0.5 * row) * sw - (ow - 0.02) / 2
            lift = 0.55 if wake and row == 0 and i in (4, 5) else 0.0
            pts = []
            for q in range(6):
                t = q / 5
                pts.append((oh / 2 - 0.012 - (oh - 0.020) * t * (1 - 0.04 * lift), -0.020 - 0.020 * row + 0.010 * math.sin(i * 2.3 + row) * t * t + lift * 0.06 * t ** 1.5))
            g = sheet(np.array([[(x + (u - 0.5) * (sw - 0.0035), yy, zz) for u in (0, 1)] for yy, zz in pts]), sharp=60)
            k.add(slot, g if g.face_normals()[0][:, 2].mean() > 0 else g.flip(), color=col if row == 0 else back, cull=False, uv='box', crevice=0.5)


def _velvet_mouth(k: Kit, ow, oh, velvet: Col) -> None:
    """Velvet instead of lead: a scalloped pelmet with gold fringe over two gathered halves that part a little."""
    v_ = lin(velvet) if not isinstance(velvet, Color) else velvet
    for s in (-1, 1):
        rows = []
        for j, t in enumerate(np.linspace(0, 1, 7)):
            y = oh / 2 - 0.006 - (oh - 0.014) * t
            edge = 0.010 + 0.085 * math.sin(t * math.pi * 0.62) ** 2           # the halves lean apart towards the belt
            rows.append([(s * (ow / 2 - 0.004 - (ow / 2 - 0.004 - edge) * u), y, -0.020 + 0.011 * math.sin(u * 8.5 * math.pi + s) * (0.6 + 0.4 * t)) for u in np.linspace(0, 1, 27)])
        g = sheet(np.array(rows), sharp=80)
        k.add('velvet', g if g.face_normals()[0][:, 2].mean() > 0 else g.flip(), color=v_, cull=False)
    n = 40
    rows, hem = [], []
    for t in np.linspace(0, 1, 5):
        row = []
        for i in range(n + 1):
            u = i / n
            sc = abs(math.sin(u * 4 * math.pi))
            row.append(((u - 0.5) * (ow - 0.006), oh / 2 - 0.002 - (0.036 + 0.030 * sc) * t, -0.010 + 0.006 * math.sin(t * 6) * sc))
        rows.append(row)
    g = sheet(np.array(rows), sharp=80)
    k.add('velvet', g if g.face_normals()[0][:, 2].mean() > 0 else g.flip(), color=v_.shade(1.12), cull=False)
    k.add('brass', tube(np.array(rows[-1]) + (0, 0, 0.001), 0.0036, 5, smooth=0, caps=None), color='#ffffff')


def _roller_table(k: Kit, s, xa, xb, yb, zo, ow, S, theatre=False) -> None:
    """Gravity rollers between side channels, end stop, guide rail at the back, a pair of braced legs at the far end."""
    L = xb - xa
    if L < 0.12:
        return
    rt = 0.021
    chan = ('walnut', '#d9c4b4') if theatre else ('metal', '#b4b9bd')
    trim = ('brass', '#ffffff') if theatre else ('metal', '#c9ced2')
    leg = ('walnut', '#d9c4b4') if theatre else ('paint', S['leg'])
    for z in (-1, 1):
        zz = zo + z * (ow / 2 + 0.018)
        k.add(chan[0], box(L, 0.075, 0.024 if theatre else 0.014, 0.003, 1), at=((xa + xb) / 2, yb - 0.016, zz), color=chan[1], grain='x')
        if theatre:
            k.add('brass', box(L, 0.006, 0.026, 0.002, 1), at=((xa + xb) / 2, yb + 0.0245, zz), color='#ffffff')
        else:
            k.add('metal', box(L, 0.0035, 0.024, 0.001, 1), at=((xa + xb) / 2, yb + 0.0222, zz + z * 0.005), color=chan[1], grain='x')   # folded top flange
    n = max(3, int(L / 0.062))
    for i in range(n):
        x = xa + (i + 0.5) * L / n
        k.add(S['roll'][0], cyl(rt, ow + 0.014, seg=14, axis='z', caps='none').move(x, yb - rt + 0.002, zo), color=S['roll'][1], crevice=0.6)
        k.add('metal', bolt_geo(0.0055, 0.004, washer=False).move(x, yb - rt + 0.002, zo + (ow / 2 + 0.0255 + (0.005 if theatre else 0))), color='#6e747a', uv='box')
    xe = xa + 0.012 if s < 0 else xb - 0.012
    k.add(trim[0], box(0.014, 0.115, ow + 0.05, 0.004, 1), at=(xe, yb + 0.004, zo), color=trim[1])
    # guide rail along the back
    zr, yr = zo - ow / 2 - 0.018, yb + 0.085
    x0, x1 = (xa + 0.05, xb - 0.03) if s < 0 else (xa + 0.03, xb - 0.05)
    k.add(trim[0], tube(fillet([(x0, yb + 0.02, zr), (x0, yr, zr), (x1, yr, zr), (x1, yb + 0.02, zr)], 0.03, 4), 0.008, 10, smooth=0, caps=None), color=trim[1])
    k.add(trim[0], cyl(0.006, yr - yb - 0.02, seg=8, caps='none').move((x0 + x1) / 2, (yr + yb + 0.02) / 2, zr), color=trim[1])
    xl = xa + 0.06 if s < 0 else xb - 0.06
    for z in (-1, 1):
        zz = zo + z * (ow / 2 - 0.02)
        k.add(leg[0], box(0.042, yb - 0.075, 0.042, 0.003, 1), at=(xl, (yb - 0.035) / 2, zz), color=leg[1], grain='y' if theatre else None)
        if not theatre:  # gusset and its bolts
            xg = xl - s * 0.021
            g = prism([(0, 0), (-s * 0.075, 0), (0, -0.075)], 0.004)
            k.add('paint', g if s < 0 else g, at=(xg, yb - 0.053, zz + z * 0.0215), color=leg[1], uv='box')
        with k.frame(at=(xl, 0, zz)):
            hw.glide(k, 0.024, 0.014, stem=0.012) if not theatre else k.add('brass', cyl(0.028, 0.022, seg=16, bevel=0.003).move(y=0.011), color='#ffffff')
    b = ('brass', '#ffffff') if theatre else leg
    k.add(b[0], rod((xl, 0.16, zo - ow / 2 + 0.03), (xl, 0.16, zo + ow / 2 - 0.03), 0.010, 10), color=b[1])
    k.add(b[0], rod((xl, 0.16, zo), (xb + 0.10 if s < 0 else xa - 0.10, 0.16, zo), 0.010, 10), color=b[1])


def _keys(k: Kit, nx, ny, p, caps, h=0.007) -> None:
    """Keyboard on the XY plane: sculpted caps without bevels, 10 triangles each; caps(i, j) = colour."""
    by: dict = {}
    for j in range(ny):
        i = 0
        while i < nx:
            span = 4 if (j == ny - 1 and i == nx // 2 - 2) else 1
            x = (i + (span - 1) / 2 - (nx - 1) / 2) * p
            y = ((ny - 1) / 2 - j) * p
            a, b = p * span * 0.90, p * 0.90
            g = loft([[(x - a / 2, y - b / 2, 0), (x + a / 2, y - b / 2, 0), (x + a / 2, y + b / 2, 0), (x - a / 2, y + b / 2, 0)],
                      [(x - a / 2 + p * 0.10, y - b / 2 + p * 0.08, h), (x + a / 2 - p * 0.10, y - b / 2 + p * 0.08, h), (x + a / 2 - p * 0.10, y + b / 2 - p * 0.14, h), (x - a / 2 + p * 0.10, y + b / 2 - p * 0.14, h)]], sharp=20)
            by.setdefault(caps(i, j), []).append(solid(g).drop('nz')._like(uv=None))
            i += span
    for c, gs in by.items():
        k.add('plastic', join(gs), color=c, uv='box', crevice=0.7)


def _xray_console(k: Kit, W, fc, yk, x, z, col: Col, lip: Col, v) -> float:
    """Sloping operator's desk across the front, W wide, fc deep, back edge on (x, yk, z). Returns its slope in degrees."""
    dy = fc * 0.36
    o = round_poly([(0, -0.165), (fc - 0.012, -dy - 0.058), (fc - 0.002, -dy - 0.040), (fc - 0.006, -dy), (0, 0)], [0.001, 0.006, 0.006, 0.010, 0.001], 3)
    k.add('plastic' if v == 0 else 'paint', dense(prism([(-zz, y) for zz, y in o], W, 0.004, 2).rot(y=90), 0.2, 'x'), at=(x, yk, z), color=col, uv='box')
    k.add('metal', box(W - 0.02, 0.010, 0.003, 0.001, 1), at=(x, yk - dy - 0.030, z + fc - 0.0015), color=lip, grain='x')
    sl = math.degrees(math.atan2(dy, fc - 0.006))
    with k.frame(at=(x, yk - dy / 2, z + (fc - 0.006) / 2), rot=(-90 + sl, 0, 0)):
        kw, kh = 12 * 0.0185, 4 * 0.0185
        k.add('plastic', prism(rrect(kw + 0.022, kh + 0.016, 0.006, 3), 0.006, 0.0015, 1).drop('nz').move(z=0.003), at=(-W * 0.10, 0.002, 0), color='#15171a' if v == 0 else '#4a382a', uv='box')
        with k.frame(at=(-W * 0.10, 0.002, 0.006)):
            if v == 0:
                _keys(k, 12, 4, 0.0185, lambda i, j: '#c23b2e' if (i, j) == (0, 0) else '#2c9a55' if (i, j) == (11, 3) else '#5a6168' if j == 0 or i == 11 else '#343a40')
            else:
                _keys(k, 12, 4, 0.0185, lambda i, j: '#d9702a' if j == 0 and i > 7 else '#b8261b' if (i, j) == (0, 0) else '#8a7a62' if j == 0 or i in (0, 11) else '#efe6cf', 0.009)
        # trackball in its cup
        xb = W * 0.20
        k.add('plastic', lathe([(0.0375, 0), (0.0375, 0.004), (0.030, 0.006), (0.0245, 0.003)], 24, sharp=40).rot(x=90), at=(xb, 0, 0), color='#2a2e33' if v == 0 else '#6a4a34', uv='box')
        k.add('gloss', sphere(0.0235, 20, 7, 5, 90).rot(x=90), at=(xb, 0, 0), color='#0e1012' if v == 0 else '#b8261b')
        for i in (-1, 1):
            k.add('plastic', box(0.030, 0.012, 0.006, 0.002, 1).drop('nz'), at=(xb + i * 0.017, 0.047 if fc > 0.12 else 0.04, 0.003), color='#5a6168' if v == 0 else '#efe6cf')
        # emergency stop on its yellow collar, three lamps, key switch
        xs = W / 2 - 0.055
        with k.frame(at=(xs, 0.004, 0)):
            k.add('plastic', cyl(0.030, 0.006, seg=24, axis='z', caps='top').move(z=0.003), color=SAFETY_Y)
            k.add('plastic', cyl(0.011, 0.018, seg=14, axis='z').move(z=0.013), color='#17191b')
            k.add('plastic', lathe([(0.014, 0.018), (0.022, 0.022), (0.0225, 0.029), (0.018, 0.036), (0, 0.038)], 22, sharp=50).rot(x=90), color='#c8261a', uv='box')
        for i in range(3):
            with k.frame(at=(-W / 2 + 0.050 + i * 0.030, 0.026, 0)):
                lamp(k, 0.0080, (GREEN, AMBER, RED)[i], i != 1)
        with k.frame(at=(-W / 2 + 0.056, -0.020, 0)):
            hw.cam_lock(k, 0.010)
            k.add('metal', box(0.0022, 0.020, 0.020, 0.0008, 1), at=(0, 0, 0.012), color='#c9a45e')
            k.add('metal', torus(0.010, 0.0012, 14, 5).rot(z=90).move(0, -0.006, 0.026), color='#c4c9cd')
        text(k, 'STAFF' if v == 0 else 'KEY', 0.0072, at=(-W / 2 + 0.056, -0.044, 0), color='#c9ced1' if v == 0 else INK, seg=1)
    return sl


def _screen(k: Kit, sw, sh, t=0.026) -> None:
    """Flat monitor on the XY plane, glass at z = t/2 + 0.0004."""
    k.add('plastic', prism(rrect(sw, sh, 0.009, 3), t, 0.004, 2), color='#17191c', uv='box')
    k.add('gloss', prism(rrect(sw - 0.012, sh - 0.012, 0.006, 3), 0.0004).drop('nz px nx py ny').move(z=t / 2 + 0.0004), color='#04070a', uv='box', cull=False, crevice=0)


def _queue_page(k: Kit, sw, sh, z) -> None:
    """Second screen: what the machine thinks of the bag."""
    text(k, 'QUEUE  114', 0.017, at=(-sw / 2 + 0.018, sh / 2 - 0.026, z), color=(0.5, 1.9, 2.8), slot='glow', align='left', seg=1)
    text(k, 'BAG 0041', 0.010, at=(sw / 2 - 0.018, sh / 2 - 0.025, z), color=(0.9, 1.0, 1.1), slot='glow', align='right', seg=1)
    for q, (nm, vv, c) in enumerate((('METAL', 0.42, (0.4, 1.5, 3.4)), ('LIQUID', 0.88, (3.2, 1.3, 0.2)), ('HOPE', 0.12, (0.4, 2.6, 0.9)), ('DUCKS', 1.0, (3.0, 0.4, 0.12)))):
        yy = sh / 2 - 0.060 - q * (sh - 0.10) / 3.6
        text(k, nm, 0.0110, at=(-sw / 2 + 0.018, yy, z), color=(1.4, 1.5, 1.6), slot='glow', align='left', seg=1)
        L = sw * 0.52
        k.add('glow', plane(L, 0.011).move(sw * 0.20, yy, z), color=(0.06, 0.09, 0.12), cull=False, crevice=0)
        k.add('glow', plane(L * vv, 0.011).move(sw * 0.20 - L * (1 - vv) / 2, yy, z + 0.0004), color=c, cull=False, crevice=0)
    text(k, 'VERDICT: NEXT', 0.0125, at=(0, -sh / 2 + 0.020, z), color=(0.4, 3.0, 1.0), slot='glow', seg=1)


def _xray_modern(k: Kit, q: dict) -> None:
    w, h, d, T, xt, x0, x1, yb, oh, top, zc, dt, Fz, fc, base, ch = (q[n] for n in ('w', 'h', 'd', 'T', 'xt', 'x0', 'x1', 'yb', 'oh', 'top', 'zc', 'dt', 'Fz', 'fc', 'base', 'ch'))
    # roof: generator hatch with louvres and lifting eyes, status dome
    k.add('paint', dense(box(T * 0.62, h - 0.004 - top + 0.01, dt * 0.50, 0.010, 2).drop('ny'), 0.25, 'xz'), at=(xt + T * 0.04, (h - 0.004 + top - 0.01) / 2, zc - dt * 0.12), color='#3a4047')
    with k.frame(at=(xt + T * 0.04, (h + top) / 2 - 0.003, zc + dt * 0.13)):
        hw.louvres(k, T * 0.50, 3, 0.011, 0.004)
    for sx in (-1, 1):
        k.add('metal', torus(0.016, 0.0042, 14, 7, 180).rot(z=0).move(xt + sx * T * 0.42, top - 0.001, zc - dt * 0.12), color='#aeb4ba')
    with k.frame(at=(x0 + ch / 2, top - 0.001, zc - 0.03)):
        k.add('plastic', lathe([(0.030, 0), (0.030, 0.006), (0.026, 0.010), (0.026, 0.012)], 24, sharp=40), color='#17191b')
        k.add('glow', lathe([(0.0245, 0.011), (0.0245, 0.028), (0.020, 0.037), (0.011, 0.043), (0, 0.045)], 24, sharp=60), color=(0.24, 0.012, 0.003), cull=False, crevice=0)
    _xray_console(k, T - 2 * ch - 0.012, fc, yb - 0.015, xt, Fz - 0.002, '#1f2327', '#8b9197', 0)
    # two monitors on a common rail, leaning back a little
    Wm = T - 2 * ch - 0.01
    sw = (Wm - 0.014) / 2
    sh = min(sw * 0.72, oh * 0.62)
    ys = yb + 0.026 + sh / 2
    k.add('paint', box(Wm * 0.7, 0.05, 0.040, 0.003, 1), at=(xt, ys, Fz + 0.016), color='#17191b')
    for i in (0, 1):
        with k.frame(at=(xt + (i - 0.5) * (sw + 0.014), ys, Fz + 0.054), rot=(-9, 0, 0)):
            _screen(k, sw, sh)
            if i == 0:
                xray_picture(k, sw - 0.026, sh - 0.044, 0.0142, 0)
                text(k, 'CONTAINS: BAG', 0.0088, at=(-sw / 2 + 0.014, -sh / 2 + 0.0125, 0.0142), color=(3.0, 1.5, 0.3), slot='glow', align='left', seg=1)
                text(k, 'ENHANCE?', 0.0088, at=(sw / 2 - 0.014, -sh / 2 + 0.0125, 0.0142), color=(0.4, 1.6, 2.6), slot='glow', align='right', seg=1)
            else:
                _queue_page(k, sw, sh, 0.0142)
    # name in raised letters over a coloured rule
    yn = yb + oh * 0.80 + 0.03
    k.add('paint', box(Wm, 0.012, 0.004, 0.0015, 1), at=(xt, yn - 0.042, Fz + 0.0015), color=base)
    text(k, 'BAGGAGE', 0.052, at=(xt - Wm / 2 + 0.018, yn, Fz), color='#eef1ef', align='left', weight=0.21, seg=3, fit=Wm * 0.62)
    if Wm > 0.58:
        text(k, 'EMOTIONAL AND OTHERWISE', 0.0135, at=(xt + Wm / 2 - 0.004, yn - 0.018, Fz), color='#b9c4c6', align='right', seg=2, fit=Wm * 0.42)
    with k.frame(at=(x1 - ch / 2, yb - 0.09, Fz)):  # intercom on the cheek
        k.add('plastic', prism(rrect(ch * 0.62, 0.11, 0.008, 3), 0.010, 0.003, 2).drop('nz').move(z=0.005), color='#17191b', uv='box')
        for i in range(4):
            dark(k, ch * 0.36, 0.0035, (0, 0.034 - i * 0.0085, 0.0104), color='#050506')
        k.add('metal', cyl(0.010, 0.004, seg=14, axis='z', caps='top').move(0, -0.026, 0.012), color='#c4c9cd')


def _xray_retro(k: Kit, q: dict) -> None:
    w, h, d, T, xt, x0, x1, yb, oh, top, zc, dt, Fz, fc, base, ch = (q[n] for n in ('w', 'h', 'd', 'T', 'xt', 'x0', 'x1', 'yb', 'oh', 'top', 'zc', 'dt', 'Fz', 'fc', 'base', 'ch'))
    # racing stripes on the slanted forehead, name plate between them
    a, b = np.array([yb + oh + 0.030, Fz]), np.array([top, Fz - 0.190])
    L = float(np.linalg.norm(b - a))
    with k.frame(at=(xt, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2), rot=(-math.degrees(math.atan2(0.190, top - a[0])), 0, 0)):
        Wi = T - 2 * ch - 0.016
        for i, c in enumerate(('#b8562a', '#d9912a', '#6a4a30')):
            k.add('paint', plane(Wi, 0.018).move(0, L * 0.5 - 0.034 - i * 0.021, 0.0007), color=c, uv='box', cull=False, crevice=0)
        text(k, 'PEEKMASTER II', 0.050, at=(-Wi / 2 + 0.02, -L * 0.17, 0), color='#4a3424', align='left', weight=0.22, seg=3, fit=Wi * 0.66)
        with k.frame(at=(Wi * 0.36, -L * 0.17, 0)):
            hw.louvres(k, Wi * 0.20, 6, 0.011, 0.005)
    _xray_console(k, T - 2 * ch - 0.012, fc, yb - 0.012, xt, Fz - 0.002, base.shade(0.94), '#6a4a34', 1)
    # swollen green tube in a hood that leans over the desk
    cw, chh = T * 0.56, oh * 0.92
    xk, yk = xt - T * 0.12, yb + 0.022 + chh / 2
    with k.frame(at=(xk, yk, Fz)):
        dz = fc * 0.92
        lean = lambda t: (lambda y: t * dz * (0.66 + 0.34 * (y / chh + 0.5)))
        k.add('plastic', solid(loft([[(x, y, z(y)) for x, y in rrect(a_, b_, 0.024, 4)] for z, a_, b_ in ((lambda y: -0.002, cw, chh), (lean(0.93), cw * 0.99, chh * 0.99), (lean(1.0), cw * 0.965, chh * 0.955))], sharp=40)).drop('pz'), color='#6a4a34', uv='box')
        tw, th = cw * 0.80, chh * 0.78
        z0 = dz * 0.38
        ring = [[(x, y, z(y)) for x, y in rrect(a_, b_, r__, 5)] for z, a_, b_, r__ in ((lean(1.0), cw * 0.965, chh * 0.955, 0.024), (lean(0.985), cw * 0.925, chh * 0.90, 0.030), (lambda y: z0 + 0.006, tw * 1.01, th * 1.01, 0.040), (lambda y: z0, tw, th, 0.040))]
        k.add('plastic', loft(ring, caps=False, sharp=40), color='#33241a', uv='box')
        bulge = lambda x, y: z0 + 0.014 * (1 - (2 * x / tw) ** 2) * (1 - (2 * y / th) ** 2)
        g = np.array([[(x, y, bulge(x, y)) for x in np.linspace(-tw / 2, tw / 2, 9)] for y in np.linspace(-th / 2, th / 2, 7)])
        k.add('gloss', sheet(g, sharp=80), color='#07150e', uv='box')
        zz = z0 + 0.0152
        for i in range(22):  # scan lines, bent with the tube
            y = (i - 10.5) * th * 0.041
            r0 = tw * 0.42 * math.sqrt(max(0.05, 1 - (2 * y / th) ** 6))
            k.add('glow', plane(2 * r0, 0.0009).move(0, y, zz - 0.0003), color=(0.02, 0.20, 0.08), cull=False, crevice=0)
        G = (0.25, 2.6, 0.9)
        ol = lambda o, t_: k.add('glow', prism(o, 0.0002, holes=[_inset(np.array(o), t_)]).drop('nz px nx py ny').move(z=zz), color=G, cull=False, crevice=0)
        for n, sc in enumerate((1.0, 0.60, 0.36, 0.21)):  # the bag in the bag, by an electron beam
            ww, hh_ = tw * 0.60 * sc, th * 0.54 * sc
            cx, cy = tw * (0.0, 0.055, 0.075, 0.082)[n], -th * (0.04, 0.075, 0.09, 0.095)[n]
            ol([(x + cx, y + cy) for x, y in rrect(ww, hh_, 0.010 * sc, 2)], 0.0022)
            ol([(x + cx, y + cy + hh_ / 2) for x, y in ((-ww * 0.16, 0.0004), (ww * 0.16, 0.0004), (ww * 0.12, hh_ * 0.17), (-ww * 0.12, hh_ * 0.17))], 0.0020)
        dk = [(tw * -0.20 + x * tw * 0.75, -th * 0.12 + y * tw * 0.75) for x, y in ((-0.115, 0.018), (-0.098, -0.040), (-0.045, -0.066), (0.045, -0.064), (0.082, -0.030), (0.074, 0.014), (0.060, 0.030), (0.092, 0.052), (0.125, 0.060), (0.095, 0.080), (0.084, 0.108), (0.045, 0.126), (0.004, 0.106), (-0.006, 0.060), (-0.004, 0.030), (-0.050, 0.014))]
        ol(catmull([(a_, b_, 0) for a_, b_ in dk], 2, closed=True)[:, :2], 0.0018)
        text(k, 'BAG FOUND', 0.013, at=(-tw * 0.39, th * 0.37, zz), color=G, slot='glow', align='left', seg=1)
        text(k, 'IN BAG', 0.013, at=(tw * 0.39, -th * 0.40, zz), color=G, slot='glow', align='right', seg=1)
        for i in range(3):  # brightness, contrast, denial
            k.add('plastic', lathe([(0.009, 0), (0.0085, 0.010), (0.007, 0.012), (0, 0.012)], 14, sharp=40).rot(x=90), at=(cw * 0.36 + (i - 1) * 0.024 - 0.03, -chh * 0.434, dz * 0.70), color='#c9bda2', uv='box')
    xr = xk + cw / 2 + (x1 - ch - xk - cw / 2) / 2
    with k.frame(at=(xr, yk, Fz)):
        pw = min(0.17, x1 - ch - xk - cw / 2 - 0.03)
        k.add('metal', prism(rrect(pw, chh * 0.96, 0.006, 3), 0.004, 0.001, 1).drop('nz'), at=(0, 0, 0.002), color='#c9c3b4', uv='box', grain='y')
        for i in range(3):
            for j in range(4):
                k.add('plastic', box(pw * 0.21, pw * 0.18, 0.012, 0.0025, 1).drop('nz'), at=((i - 1) * pw * 0.27, chh * 0.34 - j * pw * 0.24, 0.0095), color=('#efe6cf', '#efe6cf', '#d9702a', '#efe6cf', '#b8261b')[(i * 2 + j) % 5])
        with k.frame(at=(0, -chh * 0.20, 0.004)):
            gauge(k, pw * 0.34, 0.9, 'RAYS', rim='plastic', rim_color='#1b1d20', depth=pw * 0.16)


def _xray_theatre(k: Kit, q: dict) -> None:
    w, h, d, T, xt, x0, x1, yb, oh, top, zc, dt, Fz, base, ch = (q[n] for n in ('w', 'h', 'd', 'T', 'xt', 'x0', 'x1', 'yb', 'oh', 'top', 'zc', 'dt', 'Fz', 'base', 'ch'))
    cream = '#efe2c4'
    # corner pilasters: brass beads down the cheeks; ledge with a rail under the porthole
    for s in (-1, 1):
        k.add('brass', prism(rrect(ch * 0.62, top - yb + 0.04, 0.012, 3), 0.006, 0.002, 1, holes=[rrect(ch * 0.62 - 0.014, top - yb + 0.026, 0.007, 3)]).drop('nz'), at=(xt + s * (T / 2 - ch / 2), (top + yb) / 2 - 0.045, Fz + 0.002), color='#ffffff', uv='box')
    k.add('brass', box(T - 2 * ch - 0.03, 0.007, 0.007, 0.002, 1), at=(xt, yb + oh + 0.052, Fz + 0.002), color='#ffffff')
    k.add('walnut', box(T - 2 * ch - 0.02, 0.022, 0.050, 0.005, 2), at=(xt, yb - 0.083, Fz + 0.022), color='#d9c4b4', grain='x')
    yr = yb - 0.050
    for s in (-1, 0, 1):
        k.add('brass', lathe([(0.008, 0), (0.008, 0.003), (0.004, 0.006), (0.004, 0.024), (0.0065, 0.030), (0.0055, 0.036), (0, 0.038)], 10, sharp=40), at=(xt + s * (T / 2 - ch - 0.04), yb - 0.072, Fz + 0.036), color='#ffffff')
    k.add('brass', rod((xt - T / 2 + ch + 0.03, yr + 0.006, Fz + 0.036), (xt + T / 2 - ch - 0.03, yr + 0.006, Fz + 0.036), 0.0045, 8), color='#ffffff')
    # brass porthole with the picture
    Rp = min(oh * 0.50, T * 0.23)
    with k.frame(at=(xt - T * 0.10, yb + oh * 0.55, Fz)):
        k.add('brass', lathe([(Rp * 1.24, 0), (Rp * 1.24, 0.008), (Rp * 1.18, 0.016), (Rp * 1.13, 0.016), (Rp * 1.09, 0.030), (Rp * 1.03, 0.034), (Rp * 0.97, 0.026), (Rp * 0.96, 0.004)], 48, sharp=35).rot(x=90), color='#ffffff', uv='box')
        for i in range(12):
            a = i * TAU / 12
            k.add('brass', sphere(0.0065, 8, 3, 0, 90).rot(x=90).move(math.cos(a) * Rp * 1.165, math.sin(a) * Rp * 1.165, 0.0155), color='#ffffff', crevice=0.3)
        k.add('glow', disc(Rp * 0.97, 40, axis='z').move(z=0.0046), color=(0.12, 0.1224, 0.126), cull=False, crevice=0)
        xray_picture(k, Rp * 1.50, Rp * 1.12, 0.0056, 2)
        k.add('clear', lathe([(Rp * 0.96, 0.020), (Rp * 0.6, 0.0245), (0, 0.026)], 36, sharp=80).rot(x=90), color=(0.035, 0.035, 0.03), cull=False, crevice=0)
        for s in (-1, 1):  # hinge and dog of the glass
            k.add('brass', box(0.024, 0.044, 0.022, 0.004, 1), at=(s * Rp * 1.25, 0, 0.010), color='#ffffff')
    with k.frame(at=(xt + T * 0.27, yb + oh * 0.70, Fz)):
        gauge(k, 0.055, 0.86, 'DRAMA', rim='brass', face='#f5efdd', depth=0.028, zone=(0.75, 1.0))
    with k.frame(at=(xt + T * 0.27, yb + oh * 0.28, Fz)):  # big brass telegraph lever
        k.add('brass', lathe([(0.046, 0), (0.046, 0.005), (0.036, 0.009), (0.014, 0.012), (0.012, 0.024)], 24, sharp=40).rot(x=90), color='#ffffff', uv='box')
        k.add('brass', bar((0, 0, 0.024), (0.036, 0.052, 0.024), 0.012, 0.007, 0.002, up=(0, 0, 1)), color='#ffffff')
        k.add('gloss', sphere(0.013, 14, 9).move(0.038, 0.055, 0.026), color='#1a1412')
        text(k, 'APPLAUSE', 0.0095, at=(0, -0.062, 0), color='#d9b35a', seg=1)
    for i in range(3):
        with k.frame(at=(xt + T * 0.27 + (i - 1) * 0.034, yb - 0.020, Fz)):
            lamp(k, 0.0085, (RED, AMBER, GREEN)[i], i != 1, 'brass', '#ffffff')
    # cornice and an arched pediment with its own billing
    k.add('walnut', dense(box(T + 0.012, 0.030, dt + 0.012, 0.006, 2), 0.25, 'xz'), at=(xt, top - 0.003, zc), color='#d9c4b4', grain='x')
    k.add('brass', box(T + 0.004, 0.006, dt + 0.004, 0.002, 1), at=(xt, top - 0.022, zc), color='#ffffff')
    W, y0, y1 = T * 0.80, top + 0.012, h - 0.004
    H = y1 - y0
    n = 18
    sh = H * 0.42
    arch = lambda e: [(-W / 2 + e, y0 + e), (W / 2 - e, y0 + e), (W / 2 - e, y0 + sh)] + [((W * 0.44 - e) * math.cos(t), y0 + sh + (H - sh - e) * math.sin(t) ** 0.9) for t in np.linspace(0.0, math.pi, n)][0:] + [(-W / 2 + e, y0 + sh)]
    zp = Fz - 0.030
    k.add('gloss', prism(arch(0.0), 0.050, 0.004, 2).drop('ny'), at=(xt, 0, zp), color=base, uv='box')
    k.add('brass', prism(arch(0.012), 0.006, 0.002, 1, holes=[arch(0.021)]).drop('nz'), at=(xt, 0, zp + 0.0275), color='#ffffff', uv='box')
    k.add('gloss', prism(arch(0.022), 0.002).drop('nz'), at=(xt, 0, zp + 0.026), color=cream, uv='box')
    lines(k, [('THE BAGGAGE', 1.45), ('A TRAGEDY IN ONE CASE', 0.62)], H * 0.185, (xt, y0 + H * 0.40, zp + 0.027), '#7a1420', fit=W * 0.60, weight=0.2, seg=3, gap=1.45)
    P = [((W * 0.44 - 0.016) * math.cos(t), y0 + sh + (H - sh - 0.016) * math.sin(t) ** 0.9 - 0.001) for t in np.linspace(0.16, math.pi - 0.16, 9)]
    _bulb_row(k, [(xt + x * 1.0, y, zp + 0.0305) for x, y in P], (0, 0, 1), 0.0135, (1.0, 0.66, 0.32), 2.6)
    for s in (-1, 1):  # finials
        k.add('brass', lathe([(0.016, 0), (0.016, 0.008), (0.008, 0.014), (0.017, 0.032), (0.010, 0.050), (0.004, 0.058), (0.006, 0.066), (0, 0.072)], 14, sharp=45), at=(xt + s * (T / 2 - 0.035), top + 0.012, Fz - 0.035), color='#ffffff')


def _xray_lab(k: Kit, q: dict) -> None:
    T, xt, x0, x1, yb, oh, top, zc, dt, Fz, base, ch = (q[n] for n in ('T', 'xt', 'x0', 'x1', 'yb', 'oh', 'top', 'zc', 'dt', 'Fz', 'base', 'ch'))
    Wm = T - 2 * ch - 0.03
    yn = yb + oh * 0.86
    k.add('glow', plane(Wm, 0.010).move(xt, yn - 0.024, Fz + 0.0008), color=(0.09, 0.58, 2.0), cull=False, crevice=0)
    text(k, 'SAMPLE TUNNEL 7', 0.026, at=(xt - Wm / 2, yn, Fz), color='#2f3a44', align='left', weight=0.16, fit=Wm * 0.6)
    text(k, 'ONE BANANA AT A TIME', 0.011, at=(xt + Wm / 2, yn - 0.004, Fz), color='#6a767f', align='right', seg=2)
    sw = min(Wm, 0.50)
    sh = min(sw * 0.56, oh * 0.62)
    ys = yb + oh * 0.36
    with k.frame(at=(xt, ys, Fz + 0.013)):
        _screen(k, sw, sh)
        xray_picture(k, sw - 0.026, sh - 0.044, 0.0142, 3)
        text(k, 'CONTAINS: BAG', 0.0088, at=(-sw / 2 + 0.014, -sh / 2 + 0.0125, 0.0142), color=(3.0, 1.5, 0.3), slot='glow', align='left', seg=1)
        text(k, 'PEEL: NOT DETECTED', 0.0088, at=(sw / 2 - 0.014, -sh / 2 + 0.0125, 0.0142), color=(0.4, 1.6, 2.6), slot='glow', align='right', seg=1)
    # touch strip under the screen, emergency stop at the end
    yk = ys - sh / 2 - 0.044
    k.add('gloss', prism(rrect(sw * 0.72, 0.036, 0.016, 4), 0.004, 0.001, 1).drop('nz'), at=(xt - sw * 0.10, yk, Fz + 0.002), color='#0c0f12', uv='box')
    for i in range(6):
        c = ((0.4, 2.4, 0.9), (0.5, 1.6, 2.6), (0.5, 1.6, 2.6), (0.5, 1.6, 2.6), (2.4, 1.0, 0.15), (2.6, 0.3, 0.1))[i]
        k.add('glow', prism(rrect(0.012, 0.012, 0.003 if i else 0.006, 3), 0.0002, holes=[rrect(0.008, 0.008, 0.001, 3)] if i % 2 else ()).drop('nz px nx py ny'), at=(xt - sw * 0.10 + (i - 2.5) * sw * 0.115, yk, Fz + 0.0044), color=c, cull=False, crevice=0)
    with k.frame(at=(xt + sw * 0.38, yk, Fz)):
        k.add('plastic', cyl(0.028, 0.006, seg=24, axis='z', caps='top').move(z=0.003), color=SAFETY_Y)
        k.add('plastic', lathe([(0.012, 0.004), (0.020, 0.012), (0.0205, 0.018), (0.016, 0.025), (0, 0.027)], 22, sharp=50).rot(x=90), color='#c8261a', uv='box')


@kind('xrayMachine', budget=25000)
def xray_machine(k: Kit) -> None:
    """Belt along X, operator side = +Z, lead curtain at both mouths.
    0 graphite scanner: cowled mouths with light rings, sloping desk, double screen, cabin case (106, 107) · colour = cheeks and cowls
    1 wedge of the 1980s: walnut cheeks, hooded green tube over a keyboard desk (103, 107 records, 105) · colour = shell
    2 theatre model: lacquer cabinet, brass porthole, velvet at the mouths, pediment with bulbs (106 lobby) · colour = lacquer and velvet
    3 laboratory sample tunnel: white pod with blue rings on one smooth foot (107) · colour = shell"""
    with k.frame(at=(0, k.y0, 0)):
        _xray(k, k.v % 4)


def _suitcase(k: Kit, w, h, d, col: Col, slot='leather', trim='brass') -> None:
    """Small travelling case standing on y = 0, upright, seen from +Z."""
    k.add(slot, box(w, h, d, 0.018, 4), at=(0, h / 2, 0), color=col)
    k.add(slot, prism(rrect(w + 0.003, h + 0.003, 0.020, 4), 0.012, 0.002, 1), at=(0, h / 2, d * 0.18), color=lin(col).shade(0.7), uv='box')
    for sx in (-1, 1):
        k.add(slot, box(0.024, h + 0.004, d + 0.004, 0.003, 1), at=(sx * w * 0.28, h / 2, 0), color=lin(col).shade(0.62))
        k.add(trim, box(0.024, 0.018, 0.008, 0.002, 1), at=(sx * w * 0.28, h * 0.80, d / 2 + 0.004), color='#ffffff')
        for sy in (0, 1):
            k.add(trim, box(0.036, 0.036, d + 0.005, 0.012, 2), at=(sx * (w / 2 - 0.0165), 0.0165 + sy * (h - 0.033), 0), color='#ffffff')
    k.add(slot, sweep(rrect(0.020, 0.010, 0.004, 2), catmull([(-0.055, h + 0.001, 0), (-0.045, h + 0.028, 0), (0.045, h + 0.028, 0), (0.055, h + 0.001, 0)], 4), up=(0, 0, 1)), color=lin(col).shade(0.6))
    with k.frame(at=(w * 0.08, h * 0.45, d / 2 + 0.0004), rot=(0, 0, -12)):
        k.add('paper', prism(rrect(0.095, 0.060, 0.004, 2), 0.0006), color='#f0c23a', uv='box')
        lines(k, [('THIS BAG IS', 0.8), ('A METAPHOR', 0.9)], 0.0105, (0, 0, 0.0002), INK, fit=0.08)


def _xray(k: Kit, v: int) -> None:
    w, h, d = k.w, k.h, k.d
    base = k.accent('#2a7c78', '#d8cba9', '#5a1019', '#e9ecea')
    S = (dict(shell='#2f343a', cheek=base, slot='paint', leg='#202327', roll=('metal', '#c4c9cd'), edge='#17191b'),
         dict(shell=base, cheek='#e2c8b0', slot='paint', leg='#4a382a', roll=('metal', '#a9aeb2'), edge='#3a2c20'),
         dict(shell=base, cheek=base.shade(0.9), slot='gloss', leg='#1d1412', roll=('brass', '#ffffff'), edge='#1d1412'),
         dict(shell=base, cheek='#8f979d', slot='paint', leg='#c9ced1', roll=('metal', '#dfe3e5'), edge='#5a6168'))[v]
    # depth: rear wall, housing, and what the operator leans on
    fc = min((0.155, 0.155, 0.050, 0.030)[v], d * 0.17)
    zb = -d / 2 + 0.016
    dt = d - 0.016 - fc - 0.004
    zc, Fz = zb + dt / 2, zb + dt
    yb = h * 0.50                                       # belt level
    cw = w * (0.052, 0.0, 0.0, 0.048)[v]                # cowls over both ends of the tunnel
    T = w * (0.36, 0.43, 0.42, 0.36)[v]
    xt = -w * 0.02
    x0, x1 = xt - T / 2, xt + T / 2
    top = h - (0.052, 0.004, min(0.175, h * 0.125), 0.004)[v]
    ow, oh = min(dt * 0.70, 0.60), h * 0.31             # mouth
    zo = zc
    yl = yb - (0.19 if v != 3 else 0.17)                # underside of the housing
    # ── housing: a sleeve along X in three pieces with real shadow gaps, the outer ones in the second colour
    H_ = top - yl
    if v == 0:
        o = round_poly([(-dt / 2, yl), (dt / 2, yl), (dt / 2, top - 0.085), (dt / 2 - 0.115, top), (-dt / 2, top)], [0.012, 0.012, 0.030, 0.030, 0.030], 4)
    elif v == 1:
        o = round_poly([(-dt / 2, yl), (dt / 2, yl), (dt / 2, yb + oh + 0.030), (dt / 2 - 0.190, top), (-dt / 2, top)], [0.008, 0.008, 0.012, 0.012, 0.010], 3)
    elif v == 2:
        o = [(x, y + (top + yl) / 2) for x, y in rrect(dt, H_, 0.008, 2)]
    else:
        o = [(x, y + (top + yl) / 2) for x, y in rrect(dt, H_, min(0.17, H_ * 0.3), 9)]
    hole = [(z, y + yb + oh / 2 + 0.004) for z, y in rrect(ow, oh, 0.014, 3)]
    ch = T * (0.115, 0.075, 0.085, 0.110)[v]
    gap = 0.005
    vc = grime(k, 0.80, 0.9, mottle=0.05)
    for a, b, c, sl_ in ((x0, x0 + ch, S['cheek'], 'walnut' if v == 1 else S['slot']), (x0 + ch + gap, x1 - ch - gap, S['shell'], S['slot']), (x1 - ch, x1, S['cheek'], 'walnut' if v == 1 else S['slot'])):
        g = prism([(-z, y) for z, y in o], b - a, 0.0035, 2, holes=[[(-z, y) for z, y in hole]]).rot(y=90)
        k.add(sl_, dense(g, 0.2), at=((a + b) / 2, 0, zc), color=c, uv='box', grain='y' if sl_ == 'walnut' else None, vcol=vc)
    core = prism([(-z * (1 - 0.018 / dt), (y - yl) * (1 - 0.018 / H_) + yl + 0.009) for z, y in o], T - 0.02).drop('pz nz')   # only seen in the gaps
    k.add('plastic', core.rot(y=90), at=(xt, 0, zc), color='#08090a', uv='box', cull=False, crevice=0)
    # tunnel liner, warm or cold light inside
    ex = cw + (0.004 if cw else -0.004)
    r_ = [(xt + s * (T / 2 + ex), y + yb + oh / 2 + 0.004, z + zo) for s in (-1, 1) for z, y in rrect(ow - 0.004, oh - 0.004, 0.012, 3)]
    m = len(r_) // 2
    k.add('plastic', Geo(r_, [[i, (i + 1) % m, m + (i + 1) % m, m + i] for i in range(m)]), color='#0b0c0d', uv='box', cull=False)
    k.add('plastic', Geo(r_, [[m + i, m + (i + 1) % m, (i + 1) % m, i] for i in range(m)]), color='#0b0c0d', uv='box', cull=False)
    k.add('glow', plane(0.02, ow * 0.7, axis='y').flip().move(xt, yb + oh - 0.001, zo), color=(3.2, 0.5, 0.2) if v != 3 else (0.6, 2.2, 5.0), cull=False, crevice=0)
    k.add('rubber', box(T + 2 * cw - 0.01, 0.010, ow - 0.05, 0.002, 1), at=(xt, yb - 0.003, zo), color='#1c1e20')
    # ── mouths
    for s in (-1, 1):
        xm = xt + s * (T / 2 + cw)
        with k.frame(at=(xm, yb + oh / 2 + 0.004, zo), rot=(0, 90 * s, 0)):
            if cw:  # cowl: tapering hood, front frame with a light ring that says go
                A = [(cw + 0.001, 0.150, 0.165, 0.050), (cw * 0.55, 0.128, 0.142, 0.050), (0.006, 0.082, 0.094, 0.044)]
                og = loft([[(x, y, -z) for x, y in rrect(ow + a, oh + b, r, 5)] for z, a, b, r in A], caps=False, sharp=40)
                n_ = og.face_normals()[0]
                c_ = og.v[og.lv].reshape(-1, 4, 3).mean(1)
                k.add(S['slot'], og if (n_[:, :2] * c_[:, :2]).sum() > 0 else og.flip(), color=S['cheek'] if v == 0 else S['shell'], uv='box')
                k.add(S['slot'], prism(rrect(ow + 0.082, oh + 0.094, 0.044, 5), 0.014, 0.004, 2, holes=[rrect(ow - 0.003, oh - 0.003, 0.012, 3)]).drop('nz'), at=(0, 0, 0), color=S['cheek'] if v == 0 else S['shell'], uv='box')
                k.add('rubber', prism(rrect(ow + 0.066, oh + 0.074, 0.037, 5), 0.003, 0.001, 1, holes=[rrect(ow - 0.003, oh - 0.003, 0.012, 3)]).drop('nz'), at=(0, 0, 0.0078), color=S['edge'], uv='box')
                k.add('glow', prism(rrect(ow + 0.046, oh + 0.052, 0.028, 5), 0.0006, holes=[rrect(ow + 0.034, oh + 0.040, 0.023, 5)]).drop('nz px nx py ny'), at=(0, 0, 0.0098), color=(0.05, 1.30, 0.42) if v == 0 else (0.09, 0.56, 1.9), cull=False, crevice=0)
            elif v == 2:
                k.add('brass', prism(rrect(ow + 0.040, oh + 0.040, 0.030, 5), 0.012, 0.003, 2, holes=[rrect(ow - 0.004, oh - 0.004, 0.012, 3)]).drop('nz'), at=(0, 0, 0.004), color='#ffffff', uv='box')
                bolt_row(k, [(sx * (ow / 2 + 0.0095), sy * oh * 0.34) for sx in (-1, 1) for sy in (-1, 0, 1)], 0.0034, '#c9a45e', z=0.010, washer=False)
            else:
                k.add('rubber', prism(rrect(ow + 0.036, oh + 0.036, 0.026, 5), 0.016, 0.004, 2, holes=[rrect(ow - 0.004, oh - 0.004, 0.012, 3)]).drop('nz'), at=(0, 0, 0.004), color=S['edge'], uv='box')
            if v == 2:
                _velvet_mouth(k, ow, oh, base.shade(1.7))
            else:
                _curtain(k, ow, oh, s, wake=s > 0)
    for s, xa, xb in ((-1, -w / 2 + 0.004, x0 - cw - 0.018), (1, x1 + cw + 0.018, w / 2 - 0.004)):
        _roller_table(k, s, xa, xb, yb, zo, ow, S, v == 2)
    # ── pedestal: service doors, vents, castors or plinth
    pf = 0.055 if v < 2 else 0.028                       # how far it stands back from the housing
    pd = dt - pf - 0.02
    pz = zb + 0.02 + pd / 2
    PT = T - (0.05 if v != 3 else 0.12)
    pt = yl + 0.004
    py0 = 0.085 if v == 0 else 0.05
    if v == 0:
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(xt + sx * (PT / 2 - 0.075), 0, pz + sz * (pd / 2 - 0.075))):
                    hw.caster(k, 0.036, yaw=k.r(-60, 60), hood='#3a4046', brake=sz > 0, stem=0.012)
    if v != 0:
        k.add('paint', prism(rrect(PT - 0.07, pd - 0.07, 0.055 if v == 3 else 0.002, 5 if v == 3 else 1), 0.05, 0.001, 1).rot(x=90), at=(xt, 0.025, pz), color='#15171a', uv='box')
    F = pz + pd / 2
    if v == 3:  # one smooth foot, light in the toe recess
        k.add('paint', dense(prism(rrect(PT, pd, 0.085, 7), pt - py0, 0.004, 2).rot(x=90), 0.12, 'y'), at=(xt, (pt + py0) / 2, pz), color=S['shell'].shade(0.96), uv='box', vcol=grime(k, 0.84, 0.5, mottle=0.04))
        k.add('glow', prism(rrect(PT - 0.055, pd - 0.055, 0.060, 7), 0.006).drop('pz nz').rot(x=90), at=(xt, py0 - 0.004, pz), color=(0.07, 0.44, 1.6), cull=False, crevice=0)
    else:
        k.add(S['slot'], dense(box(PT, pt - py0, pd, 0.006, 2), 0.16, 'y'), at=(xt, (pt + py0) / 2, pz), color='#24282d' if v == 0 else S['shell'].shade(0.92), vcol=grime(k, 0.74, 0.7, mottle=0.06))
    dw = (PT - 0.03) / 2 if v != 3 else (PT - 0.20) / 2
    dh = pt - py0 - (0.02 if v != 3 else 0.06)
    for i, s in enumerate((-1, 1)):
        with k.frame(at=(xt + s * (dw / 2 + 0.002), (pt + py0) / 2, F)):
            slot_, c = ('walnut', '#ffffff') if v == 2 else ('walnut', '#e2c8b0') if v == 1 else (S['slot'], '#3a4047' if v == 0 else base.shade(0.95))
            if v == 3:
                dark(k, dw + 0.004, dh + 0.004, (0, 0, 0.0005))
            k.add(slot_, dense(box(dw - 0.004, dh, 0.014 if v != 3 else 0.004, 0.003 if v != 3 else 0.0015, 2).drop('nz'), 0.12, 'y'), at=(0, 0, 0.007 if v != 3 else 0.0025), color=c, grain='x' if slot_ == 'walnut' else None)
            zf = 0.0142 if v != 3 else 0.0047
            with k.frame(at=(-s * (dw / 2 - 0.035), dh * 0.30, zf)):
                hw.cam_lock(k, 0.009)
            if i == 1:
                with k.frame(at=(0, -dh * 0.16, zf)):
                    if v == 2:
                        k.add('brass', prism(rrect(dw * 0.62, dh * 0.36, 0.01, 3), 0.003, 0.001, 1, holes=[rrect(dw * 0.62 - 0.02, dh * 0.36 - 0.02, 0.004, 2)]).drop('nz').move(z=0.001), color='#ffffff', uv='box')
                        k.add('perf', plane(dw * 0.62 - 0.018, dh * 0.36 - 0.018).move(z=0.0012), color='#c9a45e', cull=False, crevice=0, uv='box')
                        dark(k, dw * 0.62 - 0.018, dh * 0.36 - 0.018, (0, 0, 0.0005))
                    else:
                        _hood_row(k, dw * 0.66, 5, 0.022, 0.006, '#4a382a' if v == 1 else c)
            else:
                with k.frame(at=(0, -dh * 0.10, zf)):
                    if v == 2:
                        plate(k, dw * 0.76, 0.07, [('GRAND ILLUMINATOR', 1.25), 'SEES THROUGH EVERYTHING BUT YOU'], 0.0125, slot='brass', bg='#ffffff')
                    else:
                        warn(k, min(0.085, dw * 0.26), 'bang', at=(-dw * 0.26, 0, 0), bg='#f2c230')
                        lines(k, [('X-RAYS ON', 1.1), ('WHEN LIT.', 0.8), ('OR WHEN NOT.', 0.8)], 0.0145, (dw * 0.13, 0, 0), '#e9ece9' if v == 0 else '#f0e4c8' if v == 1 else INK, fit=dw * 0.45)
    # ── the side nobody films: ventilation, service plate, mains gland
    with k.frame(at=(xt, 0, zb), rot=(0, 180, 0)):
        with k.frame(at=(T * 0.15, yb + oh * 0.42, 0)):
            _hood_row(k, T * 0.36, 9, 0.024, 0.007, '#4a5057' if v == 0 else S['shell'], 'paint')
        with k.frame(at=(-T * 0.20, yb + oh * 0.50, 0)):
            plate(k, 0.20, 0.10, [('REAR', 1.5), 'NOTHING TO SEE HERE.', 'WE CHECKED.'], 0.0115, slot='brass' if v == 2 else 'metal', bg='#ffffff' if v == 2 else '#d9dcdf')
        bolt_row(k, [(sx * (T / 2 - ch / 2), yy) for sx in (-1, 1) for yy in (yb - 0.05, yb + oh, top - 0.07 if v != 3 else yb + oh * 0.5)], 0.006, color='#8b9197', washer=True)
    with k.frame(at=(xt - PT / 2 + 0.06, 0.215, zb + 0.02), rot=(0, 180, 0)):
        k.add('plastic', prism([(0.018 * math.cos(i * 60 * DEG), 0.018 * math.sin(i * 60 * DEG)) for i in range(6)], 0.014, 0.002, 1).move(z=0.006), color='#17191b', uv='box')
    [_xray_modern, _xray_retro, _xray_theatre, _xray_lab][v](k, dict(w=w, h=h, d=d, T=T, xt=xt, x0=x0, x1=x1, ch=ch, yb=yb, oh=oh, ow=ow, top=top, zc=zc, dt=dt, Fz=Fz, fc=fc, base=base, zb=zb))
    # ── what is on the rollers
    xe1, xe0 = x1 + cw, x0 - cw
    Lb = w / 2 - xe1 - 0.05
    if v == 3:
        with k.frame(at=(xe1 + 0.04 + Lb * 0.46, yb + 0.002, zo)):
            tray_(k, min(0.40, Lb * 0.80), min(0.32, ow - 0.06), '#dfe4e3')
            for i in range(6):
                with k.frame(at=(-0.10 + (i % 3) * 0.075, 0.006, -0.05 + (i // 3) * 0.10)):
                    _bottle(k, 0.026, 0.11, ('#4f8f5a', '#c9a227', '#8a3a6a', '#3a5fa8', '#b8562a', '#7fb8c4')[i], ('#2456a8', '#1b1d20', '#c23b2e')[i % 3], ('A', 'B', 'NO')[i % 3])
    else:
        bw = min(0.40, Lb * 0.78)
        with k.frame(at=(xe1 + 0.05 + min(0.23, Lb * 0.44), yb + 0.002, zo + 0.01), rot=(0, (7, -5, 6)[v], 0)):
            if v == 0:
                _cabin_case(k, bw, min(0.27, oh - 0.03), 0.17, '#d9603f')
            else:
                _suitcase(k, bw, min(0.27, oh - 0.03), 0.15, ('', '#3f5a6a', '#6a4a2c')[v], trim='brass')
        if v == 2 and Lb > 0.5:
            with k.frame(at=(xe1 + 0.05 + min(0.23, Lb * 0.44) - 0.03, yb + 0.002, zo - 0.185), rot=(0, 20, 0)):
                _hat_box(k, 0.095, 0.115, '#ead9b8')
    La = xe0 + w / 2 - 0.05
    with k.frame(at=(xe0 - 0.045 - La * 0.44, yb + 0.002, zo + 0.0), rot=(0, (-6, 4, -3, 5)[v], 0)):
        tw_, td_ = min(0.42, La * 0.84), min(0.33, ow - 0.05)
        tray_(k, tw_, td_, ('#9aa3a8', '#8a5a2c', '#7a1f28', '#c9d2d2')[v])
        if v != 3:  # belt, keys, a phone, a name badge and somebody's watch
            bel = [(0.075 * math.cos(a) * (1 - 0.055 * a / TAU) - tw_ * 0.14, 0.0225, 0.060 * math.sin(a) * (1 - 0.055 * a / TAU)) for a in np.linspace(0, TAU * 2.2, 46)]
            k.add('leather', sweep([(-0.0014, -0.0165), (0.0014, -0.0165), (0.0014, 0.0165), (-0.0014, 0.0165)], bel, up=(0, 1, 0)), color='#3a2418')
            k.add('brass', box(0.004, 0.040, 0.034, 0.003, 1), at=(bel[-1][0], 0.026, bel[-1][2]), color='#ffffff')
            k.add('gloss', box(0.072, 0.008, 0.145, 0.004, 2), at=(tw_ * 0.22, 0.010, -td_ * 0.12), rot=(0, 24, 0), color='#101214')
            k.add('metal', torus(0.012, 0.0014, 14, 5).move(tw_ * 0.10, 0.0085, td_ * 0.30), color='#c4c9cd')
            for a in (20, 75, 130):
                k.add('metal', box(0.034, 0.0018, 0.009, 0.0005, 1).move(0.026, 0, 0).rot(y=a), at=(tw_ * 0.10, 0.0085 + a * 0.00002, td_ * 0.30), color='#c9a45e' if a == 75 else '#a4a9ae')
            k.add('plastic', box(0.055, 0.0024, 0.085, 0.001, 1), at=(tw_ * 0.31, 0.0095, td_ * 0.16), rot=(0, -15, 0), color='#f1f3f1')
        else:
            k.add('gloss', tube(catmull([(-0.09, 0.022, 0.02), (-0.05, 0.026, -0.025), (0.01, 0.028, -0.035), (0.07, 0.028, -0.01), (0.10, 0.030, 0.03)], 5), 0.017, 10, smooth=0, scale=lambda t: 0.30 + 0.75 * math.sin(math.pi * (0.08 + 0.84 * t)) ** 0.5), color='#e3bd2a')
            k.add('plastic', cyl(0.004, 0.02, seg=7).align((0.3, 0.1, 0.5), (0.106, 0.031, 0.036)), color='#5a4a1e')
    # mains lead to the floor
    xg = xt - PT / 2 + 0.06
    cord(k, [(xg, 0.215, zb + 0.024), (xg, 0.205, -d / 2 + 0.012), (xg - 0.01, 0.15, -d / 2 + 0.011), (xg - 0.03, 0.03, -d / 2 + 0.011), (xg - 0.13, 0.008, zb + 0.05), (xg - 0.18, 0.0085, -d / 2 + 0.012)], 0.0075, C.rubber, 'rubber', 6, 8)


def tray_(k: Kit, w, d, col: Col) -> None:
    """Security tray: thin moulded tub with a rolled rim and grips."""
    o = lambda e, r: rrect(w - e, d - e, r, 4)
    H = 0.075
    rings = [[(x, y, z) for x, z in o(e, r)] for y, e, r in ((0.004, 0.090, 0.020), (0.004, 0.050, 0.030), (0.008, 0.040, 0.034), (H - 0.004, 0.012, 0.042), (H, 0.006, 0.045), (H, 0.0, 0.048), (H - 0.010, 0.0, 0.048))]
    inner = loft(rings[:6], caps=False, sharp=35)
    k.add('plastic', inner if inner.face_normals()[0][:, 1].mean() > 0 else inner.flip(), color=col, uv='box', cull=False)
    k.add('plastic', prism(o(0.089, 0.0205), 0.003).rot(x=90).move(y=0.0025), color=col, uv='box')
    outer = loft([[(x, y, z) for x, z in o(e, r)] for y, e, r in ((0.001, 0.052, 0.030), (0.006, 0.038, 0.034), (H - 0.010, 0.009, 0.042))], caps=False, sharp=35)
    n = outer.face_normals()[0]
    c = outer.v[outer.lv].reshape(-1, 4, 3).mean(1)
    k.add('plastic', outer if (n[:, 0] * c[:, 0] + n[:, 2] * c[:, 2]).sum() > 0 else outer.flip(), color=lin(col).shade(0.92) if not isinstance(col, Color) else col.shade(0.92), uv='box', cull=False)
    lip = loft([[(x, y, z) for x, z in o(e, r)] for y, e, r in ((H, 0.0, 0.048), (H - 0.010, 0.0, 0.048))], caps=False, sharp=35)
    n, c = lip.face_normals()[0], lip.v[lip.lv].reshape(-1, 4, 3).mean(1)
    k.add('plastic', lip if (n[:, 0] * c[:, 0] + n[:, 2] * c[:, 2]).sum() > 0 else lip.flip(), color=col, uv='box', cull=False)
