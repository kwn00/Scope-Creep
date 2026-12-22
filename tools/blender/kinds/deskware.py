"""What stands on, behind and around desks: laptops, lamps, paper, clutter, partitions, bookcases, printers, boards,
screens, coat stands, projectors, plotters, easels, paint. Every variant is a different product for a different
department (docs/ART_BIBLE.md §4); the docstring of each kind says which and what `color` repaints.

    level                    fits best (kind:variant)
    101 reception, CEO       deskLamp:4 1  deskClutter:0 1  bookshelf:0 1  coatRack:0  easel:2  laptop:0  tvScreen:3 6
    101 open plan            cubicleWall:1 4  whiteboardStand:0 3  printer:0  deskLamp:0  paperStack:0 1  deskClutter:0 2
    102 brick loft           bookshelf:4  coatRack:1  whiteboardStand:3  easel:1  laptop:1  tvScreen:3 7  deskLamp:0
    103 1970s shipping       bookshelf:6  deskLamp:3  deskClutter:5  paperStack:3  printer:2  coatRack:2  projector:2  paintCans:2
    104 sub-basement         deskLamp:5  deskClutter:4  laptop:2  cubicleWall:5  paintCans:2  tvScreen:2  paperStack:5
    105 records library      bookshelf:1 5 9 13  deskLamp:1  deskClutter:3  paperStack:2  whiteboardStand:1  cubicleWall:3  projector:3
    106 theatre, server hall printer:3  tvScreen:2 7  deskLamp:2  coatRack:4  easel:2  laptop:2
    107 quarantine, records  coatRack:3  bookshelf:7  cubicleWall:2  printer:1 2  laptop:3 2  deskLamp:2 5  paperStack:3
    108 design studio        bookshelf:2  plotter:2 0  easel:3 0  paintCans:0 3  deskClutter:2  paperStack:5  whiteboardStand:3
    109 boardroom            paperStack:2 4  deskLamp:1 4  whiteboardStand:2  projector:1  coatRack:4  bookshelf:1  deskClutter:1
    110 atrium, war room     tvScreen:1 4 5  whiteboardStand:2 0  printer:3  laptop:0 1  deskLamp:2  bookshelf:3  plotter:0  easel:2
"""
from __future__ import annotations

import math

import numpy as np

from kit import *

from ._deskware import (STICKY, binder_clip, cup_lid, drape_cloth, ink, mark, on_sheet, page, paper_cup, pen, poly, rect, ribbon, scribble, sheet_paper, slice_at, specs, sticky, text, wrap, write)
from ._stuff import BINDERS, archive_box, binder

INK = '#23272d'


def _outward(g: Geo) -> Geo:
    """Turn a (nearly) closed form so that its faces look away from its middle."""
    fn, ar = g.face_normals()
    c = np.add.reduceat(g.v[g.lv], g.ls, axis=0) / g.lt[:, None]
    return g if ((c - g.v.mean(0)) * fn).sum(1) @ ar > 0 else g.flip()


def _two(g: Geo, t: float) -> Geo:
    """Both sides of a cloth or a strip, t apart: never two faces in one plane."""
    c = g.triangulate()  # cut first: a bent quad and its mirror image would otherwise fold along different diagonals
    g = Geo(g.v, lt=np.full(len(c), 3), lv=g.lv[c].ravel(), uv=None if g.uv is None else g.uv[c.ravel()], sharp=g.sharp, soft=g.soft)
    n = g.vertex_normals()
    return join([g, g.deform(lambda p: p - n * t).flip()])


MARKERS = ('#1f2a44', '#c23b2e', '#1f7a55', '#2a66b8')

# ───────────────────────────── laptop ─────────────────────────────

_ROWS = ((1,) * 15, (1,) * 13 + (2,), (1.5,) + (1,) * 12 + (1.5,), (1.8,) + (1,) * 11 + (2.2,), (2.3,) + (1,) * 10 + (2.7,), (1.2, 1.2, 1.2, 6.0, 1.2, 1.2, 1.0, 1.0, 1.0))
_LEGENDS = {1: '1234567890-=', 2: 'QWERTYUIOP', 3: 'ASDFGHJKL', 4: 'ZXCVBNM'}
_WORDS = {(0, 0): 'ESC', (0, 14): 'OFF?', (1, 13): 'UNDO', (2, 0): 'TAB', (2, 13): '/', (3, 0): 'CAPS', (3, 12): 'ENTER', (4, 0): 'SHIFT', (4, 11): 'SHRINK', (5, 0): 'CTRL', (5, 1): 'ALT', (5, 2): 'FN', (5, 4): 'ALT', (5, 5): 'CTRL', (5, 6): '<', (5, 8): '>'}


def _keyboard(k: Kit, w, d, y, z, col, legend, *, rows=_ROWS, dish=0.0016, slot='plastic', mods=None, inset=0.0011, gap=0.0024) -> None:
    """Real keycaps on the deck: w × d field centred on (0, y, z)."""
    tot = 15.0
    px = w / tot
    f = [0.62] + [1.0] * (len(rows) - 1)
    pz = d / sum(f)
    zz = z - d / 2
    caps, special, marks = [], [], []
    for r, ks in enumerate(rows):
        kd = pz * f[r]
        x = -w / 2
        for i, u in enumerate(ks):
            kw = u * px
            a, b = kw / 2 - gap / 2, kd / 2 - gap / 2
            cx, cz = x + kw / 2, zz + kd / 2
            q = min(inset, a * 0.3, b * 0.3)
            v = [(-a, 0, b), (a, 0, b), (a, 0, -b), (-a, 0, -b), (-a + q, dish, b - q), (a - q, dish, b - q), (a - q, dish, -b + q), (-a + q, dish, -b + q)]
            g = Geo(v, [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], sharp=80).move(cx, y, cz)
            (special if mods and (u > 1.05 and u < 5 or r == 0) else caps).append(g)
            t = _LEGENDS.get(r, '')
            j = i - (0 if r == 1 else 1)
            if 0 <= j < len(t):
                s = min(kd * 0.26, 0.0045)
                for st in text(t[j], s, align='center')[0]:
                    marks.append(np.stack([st[:, 0] + cx - kw * 0.14, st[:, 1] - cz + kd * 0.05], 1))
            elif (r, i) in _WORDS and len(ks) > 8 - 1:
                t = _WORDS[r, i]
                s = min(kd * (0.17 if r else 0.24), 0.0032, (kw - gap - inset * 2) * 0.80 / text(t, 1.0)[1])
                for st in text(t, s)[0]:
                    marks.append(np.stack([st[:, 0] + cx - kw / 2 + gap / 2 + inset + s * 0.45, st[:, 1] - cz - kd * (0.24 if r else 0.12)], 1))
            x += kw
        zz += kd
    k.add(slot, join(caps), color=col, uv='seamless', crevice=0.5)
    if special:
        k.add(slot, join(special), color=mods, uv='seamless', crevice=0.5)
    if legend and marks:
        k.add('plastic', ribbon(marks, 0.00055, caps=False).rot(x=-90).move(y=y + dish + 0.00025), color=legend, cull=False, crevice=0, uv='box')


def _lid(k: Kit, w, L, t, y, z, lean, build) -> None:
    """Frame of an opened lid: origin = lower edge on the hinge line, +Y along the lid, +Z = screen side."""
    with k.frame(at=(0, y, z), rot=(-lean, 0, 0)):
        build(w, L, t)


def _stickers(k: Kit, w, L, z) -> None:
    """What five years of conferences leave on the back of a lid (frame: lid, looking at its back)."""
    with k.frame(at=(0, 0, z), rot=(0, 180, 0)):
        def st(x, y, r, g, col):
            k.add('gloss', g, at=(x, y, 0.0004), rot=(0, 0, r), color=col, cull=False, crevice=0, uv='box')
            return dict(at=(x, y, 0.0006), rot=(0, 0, r))
        q = st(-w * 0.27, L * 0.66, 8, poly(ellipse(0.062, 0.062, 28)), C.coral_deep)
        ink(k, mark(0.026), '#fff4e6', 0.0036, **q)
        q = st(w * 0.05, L * 0.72, -4, poly(rrect(0.094, 0.036, 0.004, 3)), C.mustard)
        write(k, 'WORKS ON', 0.0072, INK, at=(q['at'][0], q['at'][1] + 0.0028, 0.0006), rot=q['rot'], align='center', bold=0.18, lift=0.0002)
        write(k, 'MY SCALE', 0.0072, INK, at=(q['at'][0] - 0.001, q['at'][1] - 0.0105, 0.0006), rot=q['rot'], align='center', bold=0.18, lift=0.0002)
        q = st(w * 0.29, L * 0.42, 14, poly([(0.031 * math.cos(i * 60 * DEG), 0.031 * math.sin(i * 60 * DEG)) for i in range(6)]), C.teal)
        write(k, 'MVP', 0.0125, '#0f2b2b', at=(q['at'][0] + 0.0012, q['at'][1] - 0.006, 0.0006), rot=q['rot'], align='center', bold=0.19, lift=0.0002)
        q = st(-w * 0.16, L * 0.27, -11, poly(rrect(0.108, 0.02, 0.0098, 5)), '#eae6dc')
        write(k, 'SMALL SCOPE, BIG HOPE', 0.0052, '#8a2f22', at=(q['at'][0], q['at'][1] - 0.0026, 0.0006), rot=q['rot'], align='center', bold=0.17, lift=0.0002)
        # half torn off
        jag = [(-0.02, -0.015), (0.016, -0.015), (0.011, -0.006), (0.019, 0.002), (0.012, 0.009), (0.017, 0.015), (-0.02, 0.015)]
        st(w * 0.12, L * 0.34, 5, poly(jag), '#d9d4c8')


def _laptop_slim(k: Kit, w, h, d, shell, dark: bool) -> None:
    """Milled slab: 14 mm base, 5 mm lid, edge-to-edge glass."""
    t = min(0.0145, h * 0.08)
    lt = 0.0052
    a = np.clip(2 * (math.degrees(math.atan2(d, h - t)) - 45), 4, 38)
    L = min(d / (1 + math.sin(a * DEG)), (h - t) / math.cos(a * DEG))
    zf = d / 2
    zh = zf - L + 0.004  # hinge line
    cz = zf - L / 2
    slot = 'paint' if dark else 'metal'
    # base: a slab with a slight wedge, waisted underneath
    rings = [[(x * f, y, -z * f2) for x, z in rrect(w, L, 0.012, 4)] for y, f, f2 in ((0.0028, 0.955, 0.945), (0.0048, 0.992, 0.988), (t - 0.0012, 1.0, 1.0), (t - 0.0002, 0.9965, 0.995), (t, 0.993, 0.99))]
    k.add(slot, loft(rings, sharp=28)._like(uv=None), at=(0, 0, cz), color=shell, grain='x')
    for sx in (-1, 1):
        for zz in (cz - L * 0.38, cz + L * 0.38):
            k.add('rubber', cyl(0.007, 0.0034, seg=10, caps='none'), at=(sx * w * 0.40, 0.0017, zz), color=C.rubber)
    # keyboard field, trackpad, speakers
    kw, kd = w * 0.835, L * 0.445
    kz = zh + 0.030 + kd / 2
    k.add('plastic', poly(rrect(kw + 0.006, kd + 0.005, 0.004, 3)).rot(x=-90), at=(0, t + 0.0003, kz), color='#101114' if not dark else '#0b0c0e', cull=False, crevice=0, uv='box')
    _keyboard(k, kw, kd, t + 0.0003, kz, '#1f2125' if not dark else '#22252a', '#b9bec4')
    tw, td = w * 0.36, min(L * 0.36, zf - (kz + kd / 2) - 0.012)
    tz = kz + kd / 2 + 0.006 + td / 2
    k.add('plastic', poly(rrect(tw + 0.0016, td + 0.0016, 0.0056, 4)).rot(x=-90), at=(0, t + 0.00025, tz), color='#2a2c2f', cull=False, crevice=0, uv='box')
    k.add('paint', poly(rrect(tw, td, 0.005, 4)).rot(x=-90), at=(0, t + 0.0008, tz), color=lin(shell).shade(0.80 if not dark else 1.25), cull=False, crevice=0, uv='box')
    for sx in (-1, 1):
        k.add('perf', plane(w * 0.052, kd * 0.94, axis='y'), at=(sx * (kw / 2 + w * 0.041), t + 0.0004, kz), color='#2c2e32', cull=False, crevice=0, uv='box')
    # thumb notch, ports, hinge barrel
    k.add('plastic', prism(rrect(0.055, 0.0032, 0.0015, 2), 0.0006).drop('nz'), at=(0, t - 0.0021, zf - 0.0001), color='#0a0b0c', cull=False, crevice=0)
    for s, items in ((-1, (0.10, 0.17)), (1, (0.12,))):
        for o in items:
            k.add('plastic', prism(rrect(0.0092, 0.0032, 0.0015, 3), 0.0008).drop('nz').rot(y=90 * s), at=(s * (w / 2 - 0.00005), t * 0.56, zh + L * o), color='#07080a', cull=False, crevice=0)
    k.add('plastic', cyl(0.0042, w * 0.72, seg=12, axis='x'), at=(0, t - 0.0006, zh - 0.0018), color='#15171a')

    def lid(W, H, T):
        k.add(slot, prism(rrect(W, H, 0.011, 4), T, 0.0014, 2), at=(0, H / 2, -T / 2), color=shell, grain='x', uv='box')
        k.add('gloss', poly(rrect(W - 0.004, H - 0.004, 0.0095, 4)), at=(0, H / 2, 0.0004), color='#050607', cull=False, crevice=0, uv='box')
        sw, sh = W - 0.017, H - 0.027
        k.decal(('sheet', 'code')[dark], sw, sh, at=(0, H / 2 + 0.004, 0.0008), color=(1.1, 1.1, 1.1), label='screen')
        k.add('gloss', poly(ellipse(0.0036, 0.0036, 8)), at=(0, H - 0.0055, 0.0008), color='#1c2733', cull=False, crevice=0)
        if dark:
            k.add('fabric', poly(rrect(0.014, 0.0075, 0.001, 1)), at=(0.0012, H - 0.006, 0.0011), rot=(0, 0, 4), color=C.coral, cull=False, crevice=0)  # taped-over camera
            _stickers(k, W, H, -T - 0.0002)
        else:
            with k.frame(at=(0, H * 0.54, -T - 0.0002), rot=(0, 180, 0)):
                ink(k, mark(0.034), '#8b9097', 0.0046, slot='metal')
    _lid(k, w, L - 0.004, lt, t - 0.0004, zh + 0.0006, a, lid)


def _laptop_rugged(k: Kit, w, h, d, bump: Color) -> None:
    """Field machine: magnesium box, rubber corners, carrying handle, latch."""
    t, lt = 0.034, 0.017
    a = float(np.clip(2 * (math.degrees(math.atan2(d - 0.024, h - t)) - 45), 4, 34))
    L = min((d - 0.024) / (1 + math.sin(a * DEG)), (h - t - 0.002) / math.cos(a * DEG))
    zf = d / 2 - 0.02
    zh = zf - L
    cz = zf - L / 2
    grey_ = '#4c5055'
    dk = '#26282c'
    W = w - 0.012
    k.add('paint', prism(rrect(W, L, 0.008, 2), t - 0.006, 0.0026, 2).rot(x=90), at=(0, 0.004 + (t - 0.006) / 2, cz), color=grey_, uv='box')
    k.add('paint', prism(rrect(W - 0.008, L - 0.008, 0.007, 2), 0.004, 0.001, 1).rot(x=90), at=(0, t - 0.002, cz), color=dk, uv='box')
    kw, kd = w * 0.80, L * 0.44
    kz = zh + 0.028 + kd / 2
    k.add('plastic', poly(rrect(kw + 0.008, kd + 0.007, 0.004, 2)).rot(x=-90), at=(0, t + 0.0003, kz), color='#08090a', cull=False, crevice=0, uv='box')
    _keyboard(k, kw, kd, t + 0.0003, kz, '#2e3136', '#e6c25a', dish=0.0028, slot='rubber')
    tw, td = w * 0.24, L * 0.22
    tz = kz + kd / 2 + 0.010 + td / 2
    k.add('rubber', prism(rrect(tw, td, 0.004, 2), 0.0012, 0.0004, 1).rot(x=-90), at=(0, t + 0.0003, tz), color='#1b1d20', uv='box')
    for s in (-1, 1):
        k.add('rubber', prism(rrect(tw * 0.47, 0.011, 0.002, 2), 0.0028, 0.0008, 1).rot(x=-90), at=(s * tw * 0.25, t + 0.0008, tz + td / 2 + 0.008), color='#33363b', uv='box')
    for i in range(3):
        k.add('glow', plane(0.006, 0.0022, axis='y'), at=(w * 0.29 + i * 0.013, t + 0.0009, tz + td * 0.3), color=((0.3, 2.4, 0.7), (2.6, 1.3, 0.2), (0.3, 2.4, 0.7))[i], cull=False, crevice=0, blink=(1.6, 0.3) if i == 1 else None)
    # corner bumpers, front handle, side doors
    for sx in (-1, 1):
        for zz in (zh + 0.018, zf - 0.018):
            k.add('rubber', box(0.022, t + 0.001, 0.040, 0.006, 2), at=(sx * (w / 2 - 0.0105), (t + 0.001) / 2, zz), color=bump)
        k.add('plastic', prism(rrect(0.062, t * 0.5, 0.003, 2), 0.002, 0.0006, 1).drop('nz').rot(y=90 * sx), at=(sx * (W / 2 + 0.0003), t * 0.5, cz), color=dk, uv='box')
        k.add('paint', box(0.022, t * 0.62, 0.012, 0.003, 1), at=(sx * w * 0.24, t * 0.46, zf + 0.004), color=dk)
    k.add('rubber', tube(fillet([(-w * 0.24, t * 0.46, zf + 0.004), (-w * 0.22, t * 0.46, zf + 0.0125), (w * 0.22, t * 0.46, zf + 0.0125), (w * 0.24, t * 0.46, zf + 0.004)], 0.008, 3), 0.0072, 10, smooth=0), color='#1d1f22')
    k.add('plastic', cyl(0.0095, W * 0.24, seg=12, bevel=0.001, axis='x'), at=(-W * 0.31, t - 0.001, zh - 0.004), color=dk)
    k.add('plastic', cyl(0.0095, W * 0.24, seg=12, bevel=0.001, axis='x'), at=(W * 0.31, t - 0.001, zh - 0.004), color=dk)

    def lid(W_, H, T):
        k.add('paint', prism(rrect(W, H, 0.008, 2), T, 0.0025, 2), at=(0, H / 2, -T / 2), color=grey_, uv='box')
        k.add('plastic', prism(rrect(W - 0.014, H - 0.014, 0.005, 2), 0.0014).drop('nz'), at=(0, H / 2, 0.0004), color='#131417', uv='box')
        sh = H - 0.048
        sw = min(W - 0.052, sh * 1.6)
        k.decal('dash', sw, sh, at=(0, H / 2 + 0.005, 0.0013), color=(1.2, 1.2, 1.2), label='screen')
        for sx in (-1, 1):
            for yy in (0.016, H - 0.016):
                k.add('rubber', box(0.024, 0.034, T + 0.003, 0.006, 2), at=(sx * (w / 2 - 0.0105), yy, -T / 2), color=bump)
        # ribbed back, latch, asset label
        with k.frame(at=(0, 0, -T), rot=(0, 180, 0)):
            for i in range(5):
                k.add('paint', prism(rrect(W * 0.62, 0.0085, 0.003, 2), 0.0036, 0.0014, 1).drop('nz'), at=(0, H * (0.30 + i * 0.1), 0.0008), color=grey_, uv='box')
            k.add('paper', poly(rrect(0.074, 0.021, 0.0015, 1)), at=(-W * 0.24, H * 0.14, 0.0004), color='#e2ddcf', cull=False, crevice=0)
            write(k, 'PROPERTY OF FLOOR B2', 0.0042, INK, at=(-W * 0.24, H * 0.14 + 0.002, 0.0006), align='center', lift=0.0002)
            write(k, 'DO NOT RESIZE', 0.0042, C.coral_deep, at=(-W * 0.24, H * 0.14 - 0.0066, 0.0006), align='center', bold=0.18, lift=0.0002)
        k.add('paint', box(0.03, 0.022, 0.006, 0.002, 1), at=(0, H - 0.003, 0.002), color=dk)
    _lid(k, w, L, lt, t + 0.001, zh + 0.001, a, lid)
    # stylus on a coiled tether
    k.add('rubber', tube([(w / 2 + 0.001, t * 0.8, zh + 0.05), (w / 2 + 0.004, t * 0.72, cz - 0.01), (w / 2 + 0.002, t * 0.80, cz + 0.035)], 0.0013, 5, smooth=5), color='#0f1012')


def _laptop_1987(k: Kit, w, h, d, shell: Color) -> None:
    """Luggable of the records floor: beige wedge, brown keys, amber plasma screen, a diskette in the slot."""
    t, lt = 0.050, 0.024
    a = 13.0
    L = min((d) / (1 + math.sin(a * DEG) * 0.9), (h - t) / math.cos(a * DEG) / 0.9)
    Lh = min(L * 0.92, (h - t - 0.001) / math.cos(a * DEG))
    zf, zb = d / 2, -d / 2
    zh = zb + Lh * math.sin(a * DEG) + lt * 0.7
    # wedge housing (side profile), deck slopes toward the typist
    side = round_poly([(zb, 0.004), (zf - 0.006, 0.004), (zf, 0.014), (zf - 0.004, t * 0.55), (zh + 0.012, t), (zb + 0.004, t), (zb, t - 0.012)], [0.004, 0.003, 0.004, 0.005, 0.004, 0.005, 0.004], 2)
    k.add('plastic', prism([(-z, y) for z, y in side], w, 0.0016, 1).rot(y=90), color=shell, uv='box')
    for i in range(3):  # shadow grooves of the clam-shell
        k.add('plastic', rect(-w / 2 + 0.01, 0, w / 2 - 0.01, 0.0012), at=(0, 0.017 + i * 0.004, zf - 0.0012 - i * 0.0004), rot=(-6, 0, 0), color=shell.shade(0.45), cull=False, crevice=0)
    slope = math.degrees(math.atan2(t - t * 0.55, zf - 0.004 - zh - 0.012))
    ln = math.hypot(t * 0.45, zf - 0.004 - zh - 0.012)
    with k.frame(at=(0, (t + t * 0.55) / 2, (zf - 0.004 + zh + 0.012) / 2), rot=(slope, 0, 0)):
        kw, kd = w * 0.86, ln * 0.80
        k.add('plastic', poly(rrect(kw + 0.008, kd + 0.007, 0.004, 2)).rot(x=-90), at=(0, 0.0005, 0), color='#2a2119', cull=False, crevice=0, uv='box')
        _keyboard(k, kw, kd, 0.0006, 0, '#dcd2ba', '#4a3a28', dish=0.0052, mods='#8a6f55', inset=0.0022, gap=0.0016)
    # diskette half swallowed on the right side
    k.add('plastic', prism(rrect(0.094, 0.0052, 0.001, 1), 0.0014).drop('nz').rot(y=90), at=(w / 2, t * 0.42, zh + 0.055), color='#17120d', cull=False, crevice=0)
    k.add('plastic', box(0.022, 0.0034, 0.088, 0.0008, 1), at=(w / 2 - 0.003, t * 0.42, zh + 0.055), color='#2c4a6e')
    k.overflow[0] = 0.012

    def lid(W, H, T):
        k.add('plastic', prism(rrect(W, H, 0.007, 3), T, 0.003, 2), at=(0, H / 2, -T / 2), color=shell, uv='box')
        o, i_ = rrect(W - 0.022, H - 0.022, 0.006, 3), rrect(W * 0.70, H * 0.70, 0.008, 3)
        k.add('plastic', prism(o, 0.0016, 0.0005, 1).drop('nz'), at=(0, H / 2, 0.0006), color='#3a3027', uv='box')
        k.add('gloss', poly(i_), at=(-W * 0.05, H * 0.53, 0.0018), color='#120a04', cull=False, crevice=0)
        sw, sh = W * 0.66, H * 0.655
        with k.frame(at=(-W * 0.05, H * 0.53, 0.0022)):  # plasma: one colour, fat characters, a cursor that has waited since 1987
            am, dm = (1.55, 0.58, 0.07), (0.62, 0.22, 0.026)
            k.add('glow', rect(-sw / 2, -sh / 2, sw / 2, sh / 2), color=(0.020, 0.0065, 0.0012), cull=False, crevice=0)
            s = sh * 0.058
            put = lambda t, x, y, c, q=1.0: ink(k, ribbon([p + (x, y) for p in text(t, s * q, track=0.30, small=1)[0]], s * q * 0.17, caps=False), c, slot='glow', lift=0.0003)
            x0, y = -sw * 0.45, sh * 0.40
            for t, c in (('PARALLAX DOS 3.0', dm), ('C> DIR B:*.*', am), ('BUDGET   87   TOO BIG', am), ('BUDGET2  87   ALSO BIG', am), ('SCOPE    EXE  GROWING', am), ('LUNCH    TXT  0 BYTES', am), ('5 FILES (WE SAW 4)', dm), ('C> DEL SCOPE.EXE', am), ('ACCESS DENIED. NICE TRY.', am), ('C>', am)):
                put(t, x0, y, c)
                y -= sh * 0.092
            y += sh * 0.092
            k.add('glow', rect(x0 + s * 2.2, y - s * 0.12, x0 + s * 2.95, y + s * 1.05), at=(0, 0, 0.0003), color=am, cull=False, crevice=0, blink=(1.1, 0.0))
        k.decal('', sw, sh, at=(-W * 0.05, H * 0.53, 0.0028), color=(1.9, 0.85, 0.14), label='screen')
        write(k, 'PARALLAX 87', 0.0050, '#c9a36a', at=(-W * 0.38, H * 0.105, 0.0016), bold=0.18, small=1)
        for j in range(2):  # brightness wheels, lamp
            k.add('rubber', cyl(0.0065, 0.004, seg=14, bevel=0.0008, axis='z', caps='top'), at=(W * 0.40, H * (0.36 + j * 0.13), 0.002), color='#191512')
        k.add('glow', plane(0.0045, 0.0045), at=(W * 0.40, H * 0.80, 0.0019), color=(3.2, 0.5, 0.12), cull=False, crevice=0)
        with k.frame(at=(0, H * 0.5, -T - 0.0001), rot=(0, 180, 0)):
            k.add('plastic', prism(rrect(W * 0.56, H * 0.30, 0.012, 3), 0.0016, 0.0006, 1).drop('nz'), at=(0, H * 0.12, 0.0006), color=shell.shade(0.90), uv='box')
            ink(k, mark(0.028), '#8a6f55', 0.0042, at=(0, H * 0.12, 0.0016))
            for j in range(7):
                k.add('plastic', rect(-W * 0.36, -0.0012, W * 0.36, 0.0012), at=(0, -H * 0.20 - j * 0.0065, 0.0005), color='#1a1612', cull=False, crevice=0)
        for sx in (-1, 1):
            k.add('plastic', box(0.026, 0.009, 0.004, 0.0015, 1), at=(sx * W * 0.36, H - 0.0055, 0.0015), color='#8a6f55')
    k.add('plastic', cyl(0.009, w * 0.62, seg=12, bevel=0.0012, axis='x'), at=(0, t + 0.001, zh - 0.006), color=shell.shade(0.8))
    _lid(k, w, Lh - 0.001, lt, t + 0.0006, zh, a, lid)
    for sx in (-1, 1):
        for zz in (zf - 0.03, zb + 0.03):
            k.add('rubber', cyl(0.009, 0.005, seg=10, caps='none'), at=(sx * w * 0.42, 0.0025, zz), color=C.rubber)


@kind('laptop', budget=5500)
def laptop(k: Kit) -> None:
    """0 slim aluminium · 1 charcoal, taped camera, stickers on the lid · 2 rugged field machine · 3 beige 1987 luggable with
    an amber screen. `color` = shell (2: rubber bumpers), `label` = screen text."""
    k.gap = 0.03
    w, h, d = k.w, k.h, k.d
    col = k.accent('#c6cad0', '#34383e', '#e07b2c', '#d8ccb0')
    s = k.v % 4
    with k.frame(at=(0, k.y0, 0)):
        if s == 2:
            _laptop_rugged(k, w, h, d, col)
        elif s == 3:
            _laptop_1987(k, w, h, d, col)
        else:
            _laptop_slim(k, w, h, d, col, s == 1)


# ───────────────────────────── desk lamps ─────────────────────────────

WARM = (1.0, 0.78, 0.50)
POLISHED = (0.80, 0.545, 0.235)  # lacquered brass on the 'chrome' slot


def _inner_glow(k: Kit, prof, seg, hot, col=WARM, *, power=1.6, at=(0, 0, 0), rot=(0, 0, 0)) -> None:
    """Inside of a lit reflector: brightest near the lamp (`hot` = profile parameter 0‥1). The `glow` material is two-sided:
    keep the profile 4 mm or more away from the shade except at the rim, or it shows through from across the room."""
    g = lathe(prof, seg, sharp=80).flip()
    ys = np.array([p[1] for p in prof])
    f = (g.v[:, 1] - ys.min()) / max(1e-6, np.ptp(ys))
    lum = (0.42 + 0.9 * np.exp(-((f - hot) / 0.42) ** 2))[g.lv]
    k.add('glow', g, at=at, rot=rot, color=tuple(np.array(col) * power), vcol=lambda p, n: lum, cull=False)


def _bulb(k: Kit, r, at, rot=(0, 0, 0), col=(7.0, 5.2, 3.2)) -> None:
    k.add('glow', lathe([(r * 0.45, -r * 1.5), (r * 0.62, -r * 0.8), (r, 0), (r * 0.9, r * 0.5), (r * 0.5, r * 0.88), (0, r)], 14, sharp=80), at=at, rot=rot, color=col, cull=False)


def _spring(k: Kit, a, b, r=0.0044, turns=15) -> None:
    """Closed-coil tension spring with its two hooks."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    L = float(np.linalg.norm(b - a))
    c = L * 0.62
    pr = [(0.0, -c / 2)]
    for i in range(turns):
        y = -c / 2 + c * i / turns
        pr += [(r, y + c / turns * 0.35), (r * 0.72, y + c / turns)]
    pr += [(0.0, c / 2)]
    k.add('metal', lathe(pr, 7, sharp=85).align(b - a, (a + b) / 2), color='#a9afb5', uv='box', crevice=0.4)
    k.add('metal', rod(a, b, 0.0011, 5), color='#a9afb5')


def _knob(k: Kit, at, r, t, col, axis='x', slot='plastic') -> None:
    g = cyl(r, t, seg=14, bevel=min(r, t) * 0.22, bseg=1, axis=axis)
    k.add(slot, g, at=at, color=col)


def _flex(k: Kit, pts, r=0.0026, col='#1c1c1e', slot='rubber') -> None:
    """Lamp cord along the arms down into a grommet of the foot (last point; a cut cord behind the foot would hang in
    the air, because the lamp does not know where the desk ends)."""
    k.add(slot, tube(pts, r, 6, smooth=6), color=col)
    x, y, z = pts[-1]
    k.add('rubber', lathe([(r, 0), (r * 2.1, 0), (r * 2.3, 0.0012), (r * 2.0, 0.0034), (r, 0.0040)], 12, sharp=50), at=(x, y - 0.0008, z), color='#101113')


def _lamp_architect(k: Kit, w, h, d, col: Color) -> None:
    rb = min(w * 0.40, 0.085)
    zb = -d / 2 + max(rb + 0.006, d * 0.33)
    k.add('paint', lathe([(0, 0.0015), (rb - 0.004, 0.0015), (rb - 0.004, 0), (rb, 0.002), (rb, 0.014), (rb - 0.003, 0.0185), (rb * 0.5, 0.0205), (0, 0.0205)], 36, sharp=30), at=(0, 0, zb), color=col)
    k.add('chrome', cyl(0.0085, 0.03, seg=14, bevel=0.0015), at=(0, 0.034, zb), color=C.steel)
    k.add('paint', box(0.030, 0.026, 0.018, 0.003, 2), at=(0, 0.056, zb), color=col)
    P0 = np.array([0, 0.060, zb])
    sl = min(0.115, h * 0.26)
    head = np.array([0, h - sl * 0.66, d / 2 - sl * 0.82])
    E = np.array([0, h * 0.60, -d / 2 + 0.030])
    up = (head - E) / np.linalg.norm(head - E)
    lo = (E - P0) / np.linalg.norm(E - P0)
    head = E + up * np.linalg.norm(head - E)
    for s in (-1, 1):
        for a, b, q in ((P0, E, 0.0098), (E, head, 0.0098)):
            k.add('paint', bar(a + (s * q, 0, 0), b + (s * q, 0, 0), 0.0036, 0.009, 0.001, up=(0, 0, 1)), color=col)
        _spring(k, P0 + lo * 0.014 + (s * 0.0178, 0, 0.003), P0 + lo * min(0.17, np.linalg.norm(E - P0) * 0.8) + (s * 0.0178, 0, 0.003))
    _spring(k, E + up * 0.014, E + up * min(0.15, np.linalg.norm(head - E) * 0.74), 0.0040, 13)
    for p, ln in ((P0, 0.044), (E, 0.050), (head, 0.044)):
        k.add('chrome', cyl(0.0034, ln, seg=8, axis='x'), at=tuple(p), color=C.steel)
        for s in (-1, 1):
            _knob(k, p + (s * (0.0145 if p is not head else 0.0135), 0, 0), 0.0085, 0.004, C.black)
    _knob(k, E + (0.028, 0, 0), 0.0125, 0.012, C.black)
    _knob(k, head + (-0.027, 0, 0), 0.011, 0.011, C.black)
    # shade: spun aluminium cone, vented cap, switch, white inside
    R = min(0.066, w * 0.34)
    tilt = 32
    with k.frame(at=tuple(head + (0, 0.004, 0.020)), rot=(180 + tilt, 0, 0)):  # +Y = light direction
        pr = [(0.0, -0.040), (0.017, -0.040), (0.020, -0.036), (0.020, 0.004), (0.026, 0.010), (R * 0.70, sl * 0.50), (R - 0.0012, sl * 0.92), (R, sl * 0.94), (R, sl)]
        k.add('paint', lathe(pr, 32, sharp=32), color=col)
        inner = [(0.012, 0.020), (0.018, 0.024), (R * 0.58, sl * 0.52), (R * 0.90, sl * 0.90), (R - 0.0050, sl - 0.0022)]
        _inner_glow(k, inner, 32, 0.45)
        k.add('paint', lathe([(R, sl), (R - 0.0052, sl - 0.0020)], 32), color=col, cull=False)
        _bulb(k, min(0.026, R * 0.42), (0, sl * 0.52, 0))
        for i in range(8):
            k.add('plastic', box(0.0035, 0.012, 0.0006), at=(0.0202 * math.sin(i * TAU / 8), -0.014, 0.0202 * math.cos(i * TAU / 8)), rot=(0, i * 45, 0), color='#060607', cull=False, crevice=0)
        k.add('plastic', cyl(0.0045, 0.012, seg=10, bevel=0.0012), at=(0, -0.045, 0), color=C.black)
        k.add('paint', box(0.018, 0.022, 0.014, 0.003, 1), at=(0, -0.008, -0.022), color=col)
    # flex: follows the arms, clipped twice
    _flex(k, [tuple(head + (0.004, 0.012, -0.012)), tuple(E + up * np.linalg.norm(head - E) * 0.5 + (0.0, 0.012, -0.008)), tuple(E + (0.0, 0.017, -0.012)), tuple(E - lo * 0.05 + (0, 0, -0.017)), tuple(P0 + lo * 0.12 + (0, 0, -0.014)), tuple(P0 + (0.0, 0.004, -0.020)), (0.0, 0.034, zb - rb * 0.50), (0.0, 0.0200, zb - rb * 0.58)])


def _lamp_banker(k: Kit, w, h, d, col: Color) -> None:
    """Brass and cased glass. The glass is a glowing inner layer behind a clear skin, so it both shines and reflects."""
    zb = -d / 2 + min(0.095, d * 0.28)
    bw, bd = min(0.17, w * 0.80), min(0.19, d * 0.52)
    ov = lambda f: [(bw / 2 * f * math.cos(a), bd / 2 * f * math.sin(a)) for a in np.linspace(0, TAU, 40, endpoint=False)]
    zb = -d / 2 + bd / 2 + 0.004
    rings = [[(x, y, -z) for x, z in ov(f)] for y, f in ((0.0, 0.965), (0.0, 0.985), (0.002, 1.0), (0.008, 1.0), (0.011, 0.97), (0.012, 0.90), (0.019, 0.86), (0.022, 0.80), (0.0235, 0.58), (0.0265, 0.34), (0.032, 0.26))]
    k.add('chrome', loft(rings, sharp=30), at=(0, 0, zb), color=POLISHED)
    k.add('felt', poly(ov(0.96)).rot(x=90), at=(0, 0.0004, zb), color='#20382c', cull=False)
    stem_top = h - 0.055
    zs = zb
    # turned stem with collars, then a swan neck forward
    ys = [(0.0145, 0.030), (0.0155, 0.036), (0.0105, 0.042), (0.0072, 0.052), (0.0072, h * 0.30), (0.0098, h * 0.305), (0.0112, h * 0.315), (0.0098, h * 0.325), (0.0068, h * 0.332), (0.0068, stem_top - 0.05), (0.0096, stem_top - 0.046), (0.0096, stem_top - 0.036), (0.0, stem_top - 0.034)]
    k.add('chrome', lathe(ys, 20, sharp=32), at=(0, 0, zs), color=POLISHED)
    R = min(0.062, h * 0.14, d * 0.2)  # radius of the trough
    zc = min(d / 2 - R * 1.06, zs + 0.165)
    yc = h - R * 0.98 - 0.004
    neck = [(0, stem_top - 0.04, zs), (0, stem_top - 0.002, zs + 0.004), (0, h - 0.018 - R * 0.1, zs + 0.035), (0, yc + R * 0.86, zc - R * 0.40)]
    k.add('chrome', tube(neck, 0.0052, 12, smooth=8), color=POLISHED)
    W = w - 0.006
    tilt = -16
    with k.frame(at=(0, yc, zc), rot=(tilt * -1, 0, 0)):
        ang = np.linspace(-8, 188, 15)
        pts = [(R * math.cos(a * DEG), R * 0.98 * math.sin(a * DEG)) for a in ang]
        half = W / 2 - 0.006
        xs = np.linspace(-half, half, 9)
        P = np.array([[(x * (1 - 0.0 * abs(z)), y, z) for x in xs] for z, y in pts])
        g = sheet(P, sharp=80)
        if g.face_normals()[0][:, 1].mean() < 0:
            g = g.flip()

        def heat(p, n):
            q = p[:, 0] / half
            t = np.clip((p[:, 1] - p[:, 1].min()) / np.ptp(p[:, 1]), 0, 1)
            return (0.55 + 1.05 * np.exp(-(q / 0.55) ** 2)) * (0.55 + 0.75 * np.exp(-((t - 0.45) / 0.42) ** 2))
        k.add('glow', g, color=col, vcol=heat, cull=False)
        sk = g.deform(lambda p: p * np.array([1, 1 + 0.0016 / R, 1 + 0.0016 / R]))
        k.add('clear', sk, color=(0.02, 0.05, 0.035), cull=False, crevice=0)
        k.add('glow', g.deform(lambda p: p * np.array([1, 1 - 0.003 / R, 1 - 0.003 / R])).flip(), color=(1.55, 1.42, 1.0), vcol=heat, cull=False)
        for s in (-1, 1):  # end caps: domed glass closed by a brass ring
            cap = [(z, y) for z, y in pts]
            e = poly(cap).rot(y=90 * s)
            k.add('glow', e, at=(s * half, 0, 0), color=col.shade(0.8), cull=False)
            k.add('chrome', tube([(s * (half + 0.0008), y, z if s > 0 else z) for z, y in pts], 0.0022, 6, smooth=0), color=POLISHED)
        for z, y in (pts[0], pts[-1]):
            k.add('chrome', bar((-half, y, z), (half, y, z), 0.0034, 0.0044, 0.0008), color=POLISHED)
        k.add('chrome', box(0.026, 0.006, 0.030, 0.002, 2), at=(0, R + 0.0022, 0), color=POLISHED)
        k.add('chrome', lathe([(0.0075, 0), (0.0085, 0.003), (0.006, 0.008), (0.0035, 0.011), (0, 0.013)], 14, sharp=60), at=(0, R + 0.004, 0), color=POLISHED)
        # tube lamp under the glass
        k.add('glow', cyl(0.012, W * 0.55, seg=10, axis='x', bevel=0.003), at=(0, R * 0.30, 0), color=(6.0, 4.6, 2.9), cull=False)
        for s in (-1, 1):
            k.add('chrome', cyl(0.013, 0.02, seg=12, axis='x'), at=(s * (W * 0.275 + 0.010), R * 0.30, 0), color=POLISHED)
            k.add('chrome', bar((s * (W * 0.275 + 0.010), R * 0.30, 0), (s * (half - 0.003), R * 0.62, 0), 0.004, 0.004), color=POLISHED)
    # pull chain: beads and a turned drop
    cx, cz = w * 0.22, zc + R * 0.30
    y1, n = yc + R * 0.10, 16
    k.add('chrome', cyl(0.0006, n * 0.0040, seg=4, caps='none'), at=(cx, y1 - n * 0.0020, cz), color=POLISHED, crevice=0)
    for i in range(n):
        k.add('chrome', sphere(0.0016, 5, 3), at=(cx, y1 - i * 0.0040, cz), color=POLISHED, crevice=0)
    k.add('chrome', lathe([(0, 0), (0.0042, 0.002), (0.0052, 0.008), (0.0022, 0.019), (0, 0.020)], 12, sharp=80), at=(cx, y1 - n * 0.0040 - 0.018, cz), color=POLISHED)


def _lamp_led(k: Kit, w, h, d, col: Color) -> None:
    """A folded aluminium line of light: slab foot with a charging dish, square mast, hinge, thin head."""
    bw, bd = min(0.15, w * 0.72), min(0.17, d * 0.5)
    zb = -d / 2 + bd / 2 + 0.002
    k.add('metal', slab(bw, 0.013, bd, 0.02, 0.0022, cseg=5), at=(0, 0.0085, zb), color=col, grain='z')
    k.add('rubber', slab(bw - 0.016, 0.003, bd - 0.016, 0.014, 0, cseg=3), at=(0, 0.0012, zb), color=C.rubber)
    k.add('rubber', lathe([(0.032, 0), (0.0312, 0.0014), (0.029, 0.0014), (0.0285, 0.0008), (0, 0.0008)], 32, sharp=30), at=(0, 0.0148, zb + bd * 0.13), color='#1b1d20')
    k.add('glow', plane(0.0045, 0.0045, axis='y'), at=(bw * 0.36, 0.0156, zb + bd * 0.40), color=(0.5, 2.0, 2.6), cull=False, crevice=0)
    zs = zb - bd * 0.33
    top = h - 0.010
    k.add('metal', bar((0, 0.014, zs), (0, top - 0.004, zs), 0.020, 0.0095, 0.0016, up=(0, 0, 1)), color=col, grain='y')
    k.add('metal', cyl(0.0085, 0.026, seg=18, bevel=0.0012, axis='x'), at=(0, top - 0.0085, zs + 0.001), color=col.shade(0.8))
    with k.frame(at=(0, top - 0.0085, zs + 0.001), rot=(3, 0, 0)):
        L = d / 2 - zs - 0.006
        k.add('metal', bar((0, 0, 0.006), (0, 0, L), 0.034, 0.0075, 0.0014, up=(0, 1, 0)), color=col, grain='z')
        k.add('plastic', rect(-0.0145, -L * 0.985, 0.0145, -L * 0.30).rot(x=90).rot(y=180), at=(0, -0.0040, 0), color='#e9ecef', cull=False, crevice=0)
        k.add('glow', rect(-0.0115, -L * 0.97, 0.0115, -L * 0.32).rot(x=90).rot(y=180), at=(0, -0.0045, 0), color=(4.2, 4.5, 4.9), cull=False)
        for i in range(7):  # fins over the driver
            k.add('metal', box(0.030, 0.0022, 0.0016), at=(0, 0.0046, L * 0.12 + i * 0.0045), color=col.shade(0.75))
        k.add('plastic', cyl(0.0032, 0.001, seg=10), at=(0, 0.0042, L * 0.93), color='#17181a')


def _lamp_eyeball(k: Kit, w, h, d, col: Color) -> None:
    """1974: enamel eyeball on a chrome gooseneck."""
    R = min(0.068, w * 0.34)
    rb = min(0.080, w * 0.40)
    zb = -d / 2 + rb + 0.006
    k.add('gloss', lathe([(0, 0.002), (rb - 0.008, 0.002), (rb - 0.006, 0), (rb, 0.004), (rb + 0.0, 0.010), (rb * 0.93, 0.022), (rb * 0.70, 0.034), (rb * 0.42, 0.041), (0.017, 0.045), (0.017, 0.049), (0, 0.049)], 40, sharp=34), at=(0, 0, zb), color=col)
    k.add('chrome', torus(rb + 0.0002, 0.0026, 36, 6), at=(0, 0.0055, zb), color=C.steel)
    k.add('plastic', prism(rrect(0.020, 0.011, 0.003, 2), 0.005, 0.0012, 1), at=(0, 0.0325, zb + rb * 0.70), rot=(-58, 0, 0), color='#efe9dc')
    # ribbed neck
    C1 = np.array([0, h - R - 0.004, d / 2 - R * 1.12])
    P = catmull([(0, 0.046, zb), (0, h * 0.42, zb - 0.010), (0, h * 0.80, zb + 0.012), (0, h - 0.022, zb + 0.080), tuple(C1 + (0, R * 0.80, -R * 0.60))], 9)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    n = int(L[-1] / 0.0095)
    t = np.linspace(0, L[-1], n * 2 + 1)
    Q = np.stack([np.interp(t, L, P[:, i]) for i in range(3)], 1)
    k.add('chrome', tube(Q, 0.0058, 8, smooth=0, scale=lambda q: 1.0 if round(q * n * 2) % 2 else 0.80).shade(sharp=75), color=C.steel, crevice=0.3)
    k.add('chrome', cyl(0.009, 0.012, seg=16, bevel=0.0015), at=(0, 0.053, zb), color=C.steel)
    # eye: sphere with a cut lip, looks down at the desk
    with k.frame(at=tuple(C1), rot=(180 + 50, 0, 0)):
        a1 = 38
        outer = [(R * math.cos(a * DEG), R * math.sin(a * DEG)) for a in np.linspace(-90, a1, 15)]
        outer[0] = (0, -R)
        rl, yl = outer[-1]
        k.add('gloss', lathe(outer + [(rl + 0.0045, yl + 0.004), (rl + 0.0045, yl + 0.012), (rl + 0.003, yl + 0.0135)], 34, sharp=40), color=col)
        inner = [((R - 0.007) * math.cos(a * DEG), (R - 0.007) * math.sin(a * DEG)) for a in np.linspace(-60, a1 - 4, 8)] + [(rl - 0.0010, yl + 0.0110)]
        _inner_glow(k, inner, 34, 0.55, power=1.7)
        k.add('chrome', lathe([(0, -R - 0.0075), (0.0085, -R - 0.0075), (0.0125, -R - 0.0055), (0.0135, -R - 0.0010), (0.0165, -R + 0.0012), (0.0165, -R + 0.0035)], 24, sharp=40), color=C.steel)
        for i in range(12):  # cooling slots round the back pole
            a = i * 30.0
            q = -62 * DEG
            k.add('plastic', poly(rrect(0.0048, 0.0150, 0.0023, 2)).rot(x=62), at=((R + 0.0004) * math.cos(q) * math.sin(a * DEG), (R + 0.0004) * math.sin(q), (R + 0.0004) * math.cos(q) * math.cos(a * DEG)), rot=(0, a, 0), color='#0b0a09', cull=False, crevice=0)
        k.add('gloss', lathe([(rl + 0.0032, yl + 0.0135), (rl - 0.0012, yl + 0.0108)], 34), color=col, cull=False)
        _bulb(k, R * 0.40, (0, R * 0.22, 0))
        k.add('chrome', torus(rl + 0.0045, 0.0014, 34, 5), at=(0, yl + 0.008, 0), color=C.steel)


def _lamp_midcentury(k: Kit, w, h, d, col: Color) -> None:
    """Brass line on a marble puck, linen-white cone with a pierced crown, ball counterweight."""
    rb = min(0.070, w * 0.34)
    zb = -d / 2 + rb + 0.012
    k.add('marble', lathe([(0, 0.002), (rb - 0.004, 0.002), (rb - 0.003, 0), (rb, 0.003), (rb, 0.026), (rb - 0.002, 0.0285), (0, 0.0285)], 40, sharp=30), at=(0, 0, zb), color='#f2efe9')
    k.add('chrome', lathe([(0.018, 0), (0.018, 0.002), (0.0115, 0.0035), (0.0075, 0.010), (0, 0.010)], 20, sharp=30), at=(0, 0.0285, zb), color=POLISHED)
    piv = np.array([0, h * 0.70, zb])
    k.add('chrome', cyl(0.0042, piv[1] - 0.03, seg=12, caps='none'), at=(0, 0.03 + (piv[1] - 0.03) / 2, zb), color=POLISHED)
    R, sl = min(0.082, w * 0.40), min(0.120, h * 0.27)
    tip = np.array([0, h - 0.030, d / 2 - R * 1.12])
    dr = (tip - piv) / np.linalg.norm(tip - piv)
    tail = piv - dr * min(0.085, (zb + d / 2 - 0.018) / max(0.2, dr[2]))
    k.add('chrome', rod(tail, tip, 0.0036, 12), color=POLISHED)
    k.add('chrome', cyl(0.0098, 0.018, seg=18, bevel=0.0016, axis='x'), at=tuple(piv), color=POLISHED)
    _knob(k, piv + (0.014, 0, 0), 0.0068, 0.010, POLISHED, slot='chrome')
    k.add('chrome', sphere(0.0165, 18, 12), at=tuple(tail), color=POLISHED)
    k.add('chrome', sphere(0.0085, 14, 9), at=tuple(tip), color=POLISHED)
    with k.frame(at=tuple(tip), rot=(180 + 12, 0, 0)):
        y0 = 0.012
        k.add('chrome', cyl(0.0052, 0.02, seg=12), at=(0, 0.006, 0), color=POLISHED)
        pr = [(0.0, y0), (0.022, y0), (0.0255, y0 + 0.003), (R - 0.001, y0 + sl - 0.004), (R, y0 + sl - 0.003), (R, y0 + sl)]
        k.add('paint', lathe(pr, 40, sharp=30), color=col)
        _inner_glow(k, [(0.014, y0 + 0.012), (R * 0.60, y0 + sl * 0.58), (R * 0.90, y0 + sl * 0.92), (R - 0.0050, y0 + sl - 0.0022)], 40, 0.40, power=1.7)
        k.add('paint', lathe([(R, y0 + sl), (R - 0.0052, y0 + sl - 0.0020)], 40), color=col, cull=False)
        al = math.degrees(math.atan2(R - 0.0255, sl - 0.007))
        for ring, (f, m) in enumerate(((0.15, 14), (0.23, 14))):  # pierced crown: light escapes through small holes
            rr = 0.0255 + (R - 0.0265) * f
            for i in range(m):
                a = (i + ring * 0.5) * 360 / m
                k.add('glow', poly(ellipse(0.0044, 0.0044, 8)).rot(x=al), at=(rr * math.sin(a * DEG) * 1.006, y0 + 0.003 + (sl - 0.007) * f, rr * math.cos(a * DEG) * 1.006), rot=(0, a, 0), color=(2.4, 1.75, 1.0), cull=False)
        _bulb(k, 0.024, (0, y0 + sl * 0.60, 0))
        k.add('chrome', torus(R - 0.0004, 0.0016, 40, 5), at=(0, y0 + sl, 0), color=POLISHED)


def _lamp_machine(k: Kit, w, h, d, col: Color) -> None:
    """Machine lamp of the basement workshop: cast foot, two rigid arms with wing nuts, enamel bowl, wire guard."""
    bw, bd = min(0.15, w * 0.72), min(0.15, d * 0.42)
    zb = -d / 2 + bd / 2 + 0.004
    k.add('paint', prism(round_poly([(-bw / 2, -bd / 2), (bw / 2, -bd / 2), (bw * 0.42, bd / 2), (-bw * 0.42, bd / 2)], 0.016, 4), 0.016, 0.003, 2).rot(x=-90), at=(0, 0.008, zb), color='#33373a', uv='box')
    k.add('paint', lathe([(0.030, 0), (0.028, 0.006), (0.020, 0.018), (0.0175, 0.040), (0, 0.040)], 18, sharp=40), at=(0, 0.015, zb - bd * 0.12), color='#33373a')
    for sx in (-1, 1):
        with k.frame(at=(sx * bw * 0.35, 0.016, zb + bd * 0.30), rot=(-90, 0, 0)):
            hw.screw(k, 0.0062, 'hex', '#8b8f92')
    P0 = np.array([0, 0.064, zb - bd * 0.12])
    R = min(0.076, w * 0.36)
    sl = R * 1.12
    head = np.array([0, h - 0.048, d / 2 - R * 1.02])
    E = np.array([0, h * 0.66, zb - bd * 0.16])

    def joint(p, wing=True):
        k.add('metal', cyl(0.0155, 0.020, seg=16, bevel=0.002, axis='x'), at=tuple(p), color='#8b8f92')
        k.add('metal', cyl(0.0045, 0.046, seg=8, axis='x'), at=tuple(p), color='#a4a8ab')
        if wing:
            for s in (-1, 1):
                k.add('metal', box(0.005, 0.017, 0.012, 0.002, 1), at=tuple(p + (0.024, s * 0.010, s * 0.004)), rot=(s * 14, 0, 0), color='#a4a8ab')
            k.add('metal', cyl(0.0068, 0.009, seg=10, bevel=0.001, axis='x'), at=tuple(p + (0.021, 0, 0)), color='#a4a8ab')
    k.add('paint', rod(P0, E, 0.0082, 14), color=col)
    k.add('paint', rod(E + (0.0, 0, 0), head, 0.0076, 14), color=col)
    for p in (P0, E, head):
        joint(p)
    with k.frame(at=tuple(head + (0, -0.004, 0.012)), rot=(180 + 20, 0, 0)):
        pr = [(0, -0.024), (0.019, -0.024), (0.022, -0.020), (0.022, 0.012), (0.030, 0.020), (R * 0.82, sl * 0.46), (R * 0.98, sl * 0.80), (R + 0.003, sl * 0.86), (R + 0.003, sl * 0.90)]
        k.add('gloss', lathe(pr, 34, sharp=34), color=col)
        _inner_glow(k, [(0.015, 0.024), (0.022, 0.030), (R * 0.72, sl * 0.50), (R * 0.90, sl * 0.80), (R - 0.0020, sl * 0.88)], 34, 0.5, col=(1.0, 0.70, 0.38), power=1.7)
        k.add('gloss', lathe([(R + 0.003, sl * 0.90), (R - 0.0022, sl * 0.878)], 34), color=col, cull=False)
        _bulb(k, 0.027, (0, sl * 0.52, 0), col=(7.0, 4.4, 2.1))
        k.add('metal', cyl(0.0052, 0.012, seg=10), at=(0.0, -0.028, 0), color='#c9563a')
        # guard: two hoops and six ribs
        W = '#9da2a6'
        k.add('metal', torus(R + 0.003, 0.0021, 30, 5), at=(0, sl * 0.90, 0), color=W)
        k.add('metal', torus(R * 0.52, 0.0018, 20, 5), at=(0, sl * 1.13, 0), color=W)
        for i in range(6):
            a = i * TAU / 6
            c, s = math.cos(a), math.sin(a)
            k.add('metal', tube([(c * (R + 0.003), sl * 0.90, s * (R + 0.003)), (c * R * 0.80, sl * 1.06, s * R * 0.80), (c * R * 0.50, sl * 1.13, s * R * 0.50), (0, sl * 1.15, 0)], 0.0016, 5, smooth=3), color=W)
    up = E - P0
    ln = head - E
    _flex(k, [tuple(head + (-0.004, 0.018, -0.006)), tuple(E + ln * 0.55 + (-0.006, -0.018, 0)), tuple(E + (-0.012, 0.018, -0.020)), tuple(P0 + up * 0.55 + (-0.011, 0, 0.004)), tuple(P0 + up * 0.12 + (-0.010, 0, -0.018)), (-0.012, 0.026, zb - bd * 0.40), (-0.012, 0.0155, zb - bd * 0.43)], 0.0033, '#7a2f22', 'fabric')
    for p in (P0 + up * 0.40, E + ln * 0.42):
        k.add('plastic', torus(0.0098, 0.0016, 12, 5).align(up if p[1] < E[1] else ln, tuple(p + (-0.003, 0, 0))), color='#111214')


@kind('deskLamp', budget=7000)
def desk_lamp(k: Kit) -> None:
    """0 spring-balanced architect lamp · 1 brass banker lamp, green glass · 2 aluminium LED line, cool white · 3 1970s enamel
    eyeball on a gooseneck · 4 mid-century brass, marble foot, pierced cone · 5 caged machine lamp. The light faces +Z.
    `color` = lacquer / glass."""
    k.gap = 0.05
    k.overflow[:] = [0.012] * 6
    w, h, d = k.w, k.h, k.d
    col = k.accent('#1f2124', '#1f7a4c', '#c9cdd2', '#e0622a', '#ece4d4', '#5b7266')
    with k.frame(at=(0, k.y0, 0)):
        (_lamp_architect, _lamp_banker, _lamp_led, _lamp_eyeball, _lamp_midcentury, _lamp_machine)[k.v % 6](k, w, h, d, col)


# ───────────────────────────── paper ─────────────────────────────

def _ream(k: Kit, w, t, d, y, *, x=0.0, z=0.0, yaw=0.0, col='#e0dcd2', slot='paper', lines=True) -> None:
    """A block of loose sheets lying on y: uneven edges, a few visible sheet lines. Long side along X."""
    n = max(2, min(5, int(t / 0.0035) + 1))
    j = lambda: (k.r(-0.0011, 0.0011), k.r(-0.0011, 0.0011), k.r(-0.0010, 0.0010))
    rings = []
    for i in range(n):
        a, b, c = j()
        rings.append([(px + a, y + t * i / (n - 1), -(pz + b)) for px, pz in rrect(w + c, d + c, 0)])
    with k.frame(at=(x, 0, z), rot=(0, yaw, 0)):
        k.add(slot, loft(rings, sharp=40)._like(uv=None), color=lin(col).shade(k.r(0.93, 1.0)), grain='x')
        if lines and t > 0.004:
            m = max(1, int(t / 0.004))
            for i in range(m):
                yy = y + t * (i + k.r(0.3, 0.7)) / m
                for s, a, l, r in ((1, 0, w, d), (-1, 180, w, d), (1, 90, d, w), (-1, -90, d, w)):
                    q = k.r(0.25, 0.9)
                    o = k.r(-0.5, 0.5) * (1 - q) * l
                    k.add('paper', rect(o - q * l / 2, 0, o + q * l / 2, 0.0007), at=(math.sin(a * DEG) * (r / 2 + 0.0012), yy, math.cos(a * DEG) * (r / 2 + 0.0012)), rot=(0, a, 0), color='#a39d90', cull=False, crevice=0)


def _folder(k: Kit, w, t, d, y, col, *, x=0.0, z=0.0, yaw=0.0, tab=0.25, title='') -> None:
    """Card folder with a cut tab on the front edge, sheets inside."""
    c = lin(col)
    with k.frame(at=(x, 0, z), rot=(0, yaw, 0)):
        for yy, dd, sh in ((y + 0.0006, 0.0, 0.92), (y + t - 0.0006, -0.006, 1.0)):
            k.add('paper', prism(rrect(w, d + dd, 0.006, 2), 0.0011).rot(x=-90), at=(0, yy, dd / 2), color=c.shade(sh), uv='box')
        k.add('paper', prism([(-0.0005, -t / 2 + 0.0002), (0.0011, -t * 0.3), (0.0011, t * 0.3), (-0.0005, t / 2 - 0.0002)], w * 0.99).rot(y=90), at=(0, y + t / 2, -d / 2 - 0.0001), color=c.shade(0.9), uv='box')
        tw = min(0.085, w * 0.3)
        tx = -w / 2 + 0.02 + tw / 2 + (w - 0.04 - tw) * tab
        k.add('paper', prism(round_poly([(-tw / 2, -0.004), (tw / 2, -0.004), (tw / 2 - 0.006, 0.0135), (-tw / 2 + 0.006, 0.0135)], [0, 0, 0.004, 0.004], 2), 0.0011).rot(x=90), at=(tx, y + 0.0006, d / 2 - 0.001), color=c.shade(0.92), uv='box')
        k.add('paper', rect(-tw * 0.36, 0.001, tw * 0.36, 0.0105).rot(x=-90), at=(tx, y + 0.0016, d / 2 + 0.0125 - 0.001), color='#f0ede4', cull=False, crevice=0)
        if title:
            s = min(0.0045, tw * 0.62 / text(title, 1.0)[1])
            write(k, title, s, INK, at=(tx, y + 0.0018, d / 2 + 0.0075), rot=(-90, 0, 0), align='center', bold=0.18, hand=0.6)
    if t > 0.005:
        _ream(k, w - 0.014, t - 0.0026, d - 0.012, y + 0.0013, x=x + 0.001, z=z - 0.001, yaw=yaw + k.r(-0.5, 0.5))


def _flat(k: Kit, w, d, y, x=0.0, z=0.0, yaw=0.0, **kw) -> None:
    """A printed page lying face up on height y, head to −Z, or with its long side along X when w > d."""
    if w > d:
        page(k, d, w, at=(x, y, z), rot=(-90, yaw - 90, 0), **kw)
    else:
        page(k, w, d, at=(x, y, z), rot=(-90, yaw, 0), **kw)


def _rubber_band(k: Kit, w, d, y0, y1, *, along='z', at=0.0, bw=0.006, col='#b5654a', slot='rubber') -> None:
    e = 0.0012
    p = [(-e - w / 2, y0, 0), (-e - w / 2, y1 + e, 0), (w / 2 + e, y1 + e, 0), (w / 2 + e, y0, 0)] if along == 'x' else [(0, y0, d / 2 + e), (0, y1 + e, d / 2 + e), (0, y1 + e, -d / 2 - e), (0, y0, -d / 2 - e)]
    pts = fillet(p, 0.003, 2)
    side = np.array([0, 0, bw / 2]) if along == 'x' else np.array([bw / 2, 0, 0])
    P = np.array([[q - side, q + side] for q in pts])
    g = sheet(P, sharp=50)
    n, a = g.face_normals()
    if (n[:, 1] * a).sum() < 0:
        g = g.flip()
    k.add(slot, g, at=(0, 0, at) if along == 'x' else (at, 0, 0), color=col, cull=False, crevice=0.4)


def _flag(k: Kit, x, y, z, yaw, col) -> None:
    k.add('paper', rect(-0.006, 0, 0.006, 0.028).rot(x=-90), at=(x, y, z), rot=(0, yaw, 0), color=col, cull=False, crevice=0)
    k.add('paper', rect(-0.006, 0, 0.006, 0.028).rot(x=90), at=(x, y - 0.0003, z), rot=(0, yaw, 0), color=lin(col).shade(0.8), cull=False, crevice=0)


def _ring_stain(k: Kit, r, at, col='#a98560') -> None:
    """Dried coffee: a broken ring and one drop."""
    a0 = k.r(0, 360)
    st = [[(r * math.cos(a * DEG) * (1 + 0.012 * math.sin(a * 0.13)), r * math.sin(a * DEG)) for a in np.linspace(a0 + s, a0 + e, n)] for s, e, n in ((0, 235, 22), (246, 330, 9))]
    ink(k, ribbon(st, 0.0024, caps=True), col, at=at, rot=(-90, 0, 0), slot='paper', lift=0.0007)
    ink(k, poly(ellipse(0.005, 0.004, 9)), col, at=(at[0] + r * 1.12, at[1], at[2] + r * 0.8), rot=(-90, 0, 0), slot='paper', lift=0.0007)


def _stack_reports(k: Kit, w, h, d, col: Color) -> None:
    sw, sd = w - 0.022, d - 0.026
    y, i = 0.0, 0
    cap = 0.016
    plan = (('r', 0.26), ('f', 0.13), ('r', 0.12), ('g', 0.10), ('r', 0.22), ('f', 0.17))
    H = h - cap
    for ty, f in plan:
        t = H * f
        yaw, x, z = k.r(-2.4, 2.4), k.r(-0.003, 0.003), k.r(-0.003, 0.003)
        if ty == 'r':
            _ream(k, sw - 0.006, t, sd - 0.004, y, x=x, z=z, yaw=yaw)
        else:
            _folder(k, sw, t, sd, y, col if ty == 'f' else '#d8b77a', x=x, z=z, yaw=yaw, tab=(0.1, 0.55, 0.9)[i % 3], title=('Q3 PLAN', 'Q3 PLAN B', 'REALITY')[i % 3])
            i += 1
        y += t
    # the report on top: clipped, flagged, a pen left on it
    t = 0.006
    _ream(k, sw - 0.012, t, sd - 0.010, y, yaw=3.2, lines=False)
    _flat(k, sw - 0.012, sd - 0.010, y + t + 0.0006, yaw=3.2, style=1, title='SMALLER THINGS, FASTER')
    with k.frame(at=(-(sw - 0.012) / 2 - 0.0035, y + t / 2, 0.006), rot=(0, 90 + 3.2, 0)):
        binder_clip(k, 0.034)
    for j in range(3):
        a = 3.2 * DEG
        px, pz = (sw - 0.012) / 2 - 0.018, -sd * 0.34 + j * 0.026
        _flag(k, px * math.cos(a) + pz * math.sin(a), y + t - 0.001 + j * 0.0004, -px * math.sin(a) + pz * math.cos(a), -90 + 3.2, STICKY[(j * 2) % 5])
    pen(k, (0.052, y + t + 0.0062, 0.030), (0, 34, 0), C.navy)


def _stack_avalanche(k: Kit, w, h, d, col: Color) -> None:
    """The inbox. Leans; nobody dares to touch it."""
    y, n = 0.0, max(5, int(h / 0.0095))
    t = (h - 0.004) / n
    lean = 0.0
    for i in range(n):
        lean = 0.012 * math.sin(i * 0.9) + k.r(-0.004, 0.004)
        yaw = k.r(-7, 7) if i else 1.0
        f = k.r()
        sw, sd = w - 0.052, d - 0.052
        if i % 4 == 1:
            _folder(k, sw, t, sd, y, col, x=lean, z=k.r(-0.004, 0.004), yaw=yaw, tab=k.r(), title=k.choice(('NOW', 'URGENT', 'LATER', '?')))
        elif i % 4 == 3:
            _folder(k, sw, t, sd, y, k.choice(('#d8b77a', '#c9cdd0', '#d98a63')), x=lean, z=k.r(-0.004, 0.004), yaw=yaw, tab=k.r(), title=k.choice(('OLD', 'OLDER', 'ASK BOB')))
        else:
            _ream(k, sw - 0.004, t, sd - 0.004, y, x=lean, z=k.r(-0.006, 0.006), yaw=yaw, col=k.choice(('#e0dcd2', '#e0dcd2', '#dcd5bf', '#d3dadb')))
            if f < 0.75:  # one sheet slipped out
                _flat(k, sw - 0.004, sd - 0.004, y + t * 0.6, x=lean + k.r(-0.016, 0.016), z=k.r(0.006, 0.016), yaw=yaw + k.r(-3, 3), style=4, back=True)
        y += t
    _flat(k, w - 0.056, d - 0.056, y + 0.0009, x=lean, yaw=-5, style=3, title='RE: RE: RE: FWD: SCOPE')
    _ring_stain(k, 0.036, (0.055, y + 0.0009, 0.018))
    sticky(k, 0.062, (-0.052, y + 0.0016, 0.020), (-90, 14, 0), STICKY[0], ('READ', 'ME FIRST'), curl=0.10)
    for j in range(4):
        _flag(k, -0.05 + j * 0.03, h * (0.35 + 0.13 * j), d / 2 - 0.028 - 0.02 + k.r(-0.004, 0), k.r(-6, 6) + 180, STICKY[(j + 1) % 5])


def _stack_casefiles(k: Kit, w, h, d, col: Color) -> None:
    """Legal: five buff files held together by what the department is famous for."""
    n = max(3, round(h / 0.02))
    top = h - 0.017
    y = 0.0
    sw, sd = w - 0.020, d - 0.030
    for i in range(n):
        t = top / n * (1 + 0.25 * math.sin(i * 2.1))
        t = min(t, top - y) if i < n - 1 else top - y
        _folder(k, sw, t, sd, y, col if i % 3 != 1 else '#b9c2ae', x=k.r(-0.003, 0.003), z=k.r(-0.003, 0.003), yaw=k.r(-1.6, 1.6), tab=(0.05, 0.4, 0.75, 0.95, 0.2)[i % 5], title=('CASE 7', 'CASE 7A', 'CASE 7B', 'APPENDIX', 'CASE 7')[i % 5])
        y += t
    red = '#a8221d'
    for along, l in (('x', 0.0), ('z', -0.02)):
        _rubber_band(k, sw + 0.004, sd + 0.006, 0.0, top + (0.0005 if along == 'x' else 0.0016), along=along, at=l, bw=0.011, col=red, slot='fabric')
    # bow
    with k.frame(at=(-0.02, top + 0.002, 0), rot=(0, 24, 0)):
        for s in (-1, 1):
            loop = catmull([(0, 0.002, 0), (s * 0.022, 0.011, -0.006), (s * 0.044, 0.010, 0.0), (s * 0.036, 0.0035, 0.007), (s * 0.012, 0.0025, 0.003), (0, 0.003, 0)], 5)
            P = np.array([[q + np.array([0, 0.0, -0.005]), q + np.array([0, 0.0012, 0.005])] for q in loop])
            g = sheet(P, sharp=80)
            k.add('fabric', _two(g, 0.0007), color=red, cull=False, crevice=0.4)
            tail = catmull([(0, 0.003, 0), (s * 0.014, 0.0022, 0.016), (s * 0.030, 0.0012, 0.032), (s * 0.034, 0.0012, 0.052)], 4)
            P = np.array([[q + np.array([-0.005, 0, 0]), q + np.array([0.005, 0, 0])] for q in tail])
            g = sheet(P, sharp=80)
            g = g if (g.face_normals()[0][:, 1]).mean() > 0 else g.flip()
            k.add('fabric', g, color=lin(red).shade(0.92), cull=False, crevice=0.4)
        k.add('fabric', box(0.013, 0.009, 0.013, 0.004, 2), at=(0, 0.005, 0), rot=(0, 20, 0), color=lin(red).shade(0.9))
    with k.frame(at=(sw * 0.27, top + 0.0012, sd * 0.20), rot=(-90, 0, 0)):
        k.add('paper', rect(-0.040, -0.022, 0.040, 0.022), color='#efe8d6', cull=False, crevice=0)
        ink(k, [np.array([(-0.037, -0.019), (0.037, -0.019), (0.037, 0.019), (-0.037, 0.019), (-0.037, -0.019)])], red, 0.0008)
        write(k, 'RED TAPE', 0.0085, red, at=(0, 0.002, 0), align='center', bold=0.17)
        write(k, 'DO NOT CUT. FORM 27B', 0.0036, INK, at=(0, -0.011, 0), align='center', bold=0.16)


def _stack_fanfold(k: Kit, w, h, d, col: Color) -> None:
    """Forty metres of continuous printout, green bars, sprocket holes: the 1979 quarterly report, still printing."""
    sw, sd = w - 0.010, d - 0.022
    top = h - 0.010
    n = max(6, int(top / 0.0042))
    # zig-zag folds: alternating edges bulge front / back
    prof = []
    for i in range(n + 1):
        y = top * i / n
        prof.append((y, 0.0018 * (1 if i % 2 else -1) + k.r(-0.0006, 0.0006)))
    rings = [[(px, y, -(pz) + o * (1 if pz < 0 else 1)) for px, pz in rrect(sw, sd, 0)] for y, o in prof]
    k.add('paper', loft(rings, sharp=20)._like(uv=None), color='#dedac9', grain='x')
    y = top
    # top sheet, slightly lifted at the open fold
    P = [[(x, y + 0.0008 + 0.0085 * max(0, (zz / sd - 0.12) / 0.38) ** 2, zz) for x in (-sw / 2, sw / 2)] for zz in np.linspace(sd / 2, -sd / 2, 9)]
    hh = lambda z: y + 0.0008 + 0.0085 * max(0, (z / sd - 0.12) / 0.38) ** 2
    g = sheet(P, sharp=80)
    k.add('paper', _two(g, 0.0004), color='#e4e0d0', cull=False, crevice=0.2)
    lay = lambda q, l=0.0006: q.deform(lambda p: np.stack([p[:, 0], np.array([hh(-b) for b in p[:, 1]]) + l, -p[:, 1]], 1))
    m, nb = 0.016, 11
    bar_h = sd / (2 * nb)
    for i in range(nb):
        z0 = -sd / 2 + bar_h * (2 * i + 0.5)
        k.add('paper', lay(rect(-sw / 2 + m, z0, sw / 2 - m, z0 + bar_h)), color=col, cull=False, crevice=0)
    st = [np.array([(s * (sw / 2 - m + 0.001), -sd / 2 + sd * t) for t in np.linspace(0, 1, 9)]) for s in (-1, 1)]
    ink(k, lay(ribbon(st, 0.0004, caps=False)), '#9a968a', lift=0)
    holes = [poly(ellipse(0.0040, 0.0040, 7)).move(s * (sw / 2 - 0.0065), -sd / 2 + sd * (i + 0.5) / 18, 0) for s in (-1, 1) for i in range(18)]
    ink(k, lay(join(holes), 0.0008), '#4c473d', lift=0)
    lines = []
    for i in range(2 * nb - 2):
        yy = sd / 2 - bar_h * (i + 1.35)
        if i == 1:
            lines += [p + (-sw / 2 + m + 0.008, yy) for p in text('SCOPE FORECAST  P.1 OF 4096', bar_h * 0.62, track=0.3)[0]]
        elif i > 2:
            for c in range(7):
                if k.r() < 0.82:
                    x0 = -sw / 2 + m + 0.008 + c * (sw - 2 * m - 0.012) / 7
                    lines.append(np.array([(x0, yy + bar_h * 0.3), (x0 + k.r(0.010, 0.026), yy + bar_h * 0.3)]))
    ink(k, lay(ribbon(lines, 0.0009, caps=False), 0.0011), '#3d3f45', lift=0)
    _rubber_band(k, sw, sd, 0.0, top * 0.86, along='x', at=-sd * 0.30, bw=0.0065, col='#a9583c')
    pen(k, (sw * 0.17, top + 0.0056, -sd * 0.10), (0, -28, 0), C.mustard, length=0.165, kind_='pencil')


def _stack_trays(k: Kit, w, h, d, col: Color) -> None:
    """Two stacked letter trays: IN, and what came IN while you dealt with IN."""
    tiers = max(2, round(h / 0.055))
    th = (h - 0.010) / tiers
    t = 0.0022
    sw, sd = w - 0.006, d - 0.006
    for i in range(tiers):
        y = i * th + 0.003
        z0 = 0.0
        # folded sheet tray with a low, scooped front
        k.add('paint', prism(rrect(sw, sd, 0.010, 3), t, 0.0006, 1).rot(x=-90), at=(0, y + t / 2, z0), color=col, uv='box')
        hh = th * 0.74
        wall = fillet([(-sw / 2 + t / 2, 0, sd / 2 - 0.004), (-sw / 2 + t / 2, 0, -sd / 2 + t / 2), (sw / 2 - t / 2, 0, -sd / 2 + t / 2), (sw / 2 - t / 2, 0, sd / 2 - 0.004)], 0.010, 3)
        k.add('paint', sweep(rrect(t, hh, 0.0009, 1), wall, up=(0, 1, 0)), at=(0, y + hh / 2, 0), color=col, uv='box')
        lip = round_poly([(-sw / 2 + 0.002, 0), (sw / 2 - 0.002, 0), (sw / 2 - 0.002, hh * 0.92), (sw * 0.22, hh * 0.92), (sw * 0.16, hh * 0.34), (-sw * 0.16, hh * 0.34), (-sw * 0.22, hh * 0.92), (-sw / 2 + 0.002, hh * 0.92)], [0, 0, 0.004, 0.006, 0.006, 0.006, 0.006, 0.004], 3)
        k.add('paint', prism(lip, t, 0.0007, 1), at=(0, y, sd / 2 - 0.0035), color=col, uv='box')
        with k.frame(at=(-sw * 0.36, y + hh * 0.50, sd / 2 - 0.0023)):
            k.add('metal', prism(rrect(0.052, 0.018, 0.0016, 2), 0.0014, 0.0004, 1, holes=[rrect(0.046, 0.0125, 0.0008, 1)]).drop('nz'), at=(0, 0, 0.0006), color='#c9a76a', uv='box')
            k.add('paper', rect(-0.0235, -0.0068, 0.0235, 0.0068), at=(0, 0, 0.0002), color='#f1eee4', cull=False, crevice=0)
            write(k, ('ALSO IN', 'IN', 'STILL IN', 'IN')[i % 4], 0.0062, INK, at=(0, -0.0031, 0.0002), align='center', bold=0.19, lift=0.0004)
        for sx in (-1, 1):  # posts to the next tray
            for zz in (-sd / 2 + 0.02, sd / 2 - 0.02):
                if i < tiers - 1:
                    k.add('metal', cyl(0.0032, th - 0.001, seg=8, caps='none'), at=(sx * (sw / 2 - 0.0065), y + th / 2, zz), color=C.steel)
                if i == 0:
                    k.add('rubber', cyl(0.007, 0.0032, seg=10, caps='none'), at=(sx * (sw / 2 - 0.02), 0.0016, zz), color=C.rubber)
        # contents
        yy = y + t + 0.0004
        room = th - t - (0.006 if i < tiers - 1 else -0.004)
        if i == tiers - 1:
            _ream(k, sw - 0.030, room * 0.42, sd - 0.026, yy, yaw=-1.0)
            yy += room * 0.42
            _folder(k, sw - 0.026, room * 0.24, sd - 0.030, yy, '#d8b77a', yaw=1.8, tab=0.7, title='DO TODAY')
            yy += room * 0.24
            _ream(k, sw - 0.034, room * 0.10, sd - 0.034, yy, yaw=-2.2, lines=False)
            _flat(k, sw - 0.034, sd - 0.034, yy + room * 0.10 + 0.0008, yaw=-2.2, style=2, title='LIST OF LISTS')
            sticky(k, 0.05, (sw * 0.26, yy + room * 0.10 + 0.0016, sd * 0.16), (-90, -9, 0), STICKY[3], ('OK?',), curl=0.1)
        else:
            _ream(k, sw - 0.028, room * 0.55, sd - 0.024, yy, yaw=0.8)
            _flat(k, sw - 0.030, sd - 0.028, yy + room * 0.55 + 0.0008, z=0.004, yaw=2.6, style=0)


def _stack_drawings(k: Kit, w, h, d, col: Color) -> None:
    """Folded plans with three rolled drawings on top."""
    r = min(0.022, h * 0.23)
    top = h - 2 * r - 0.004
    n = max(2, round(top / 0.011))
    y = 0.0
    for i in range(n):
        t = top / n
        yaw = k.r(-4, 4)
        _ream(k, w - 0.050 - 0.01 * (i % 2), t, d - 0.036 - 0.012 * (i % 3), y, x=k.r(-0.006, 0.006), z=k.r(-0.004, 0.004), yaw=yaw, col=('#e8e3d3', '#7f9dbb', '#e9e5da')[i % 3], lines=True)
        y += t
    # the visible plan: a room drawn in perspective, white on blue
    sw, sd = w - 0.052, d - 0.052
    with k.frame(at=(-0.004, y + 0.0006, 0.004), rot=(-90, -3, 0)):
        k.add('paper', rect(-sw / 2, -sd / 2, sw / 2, sd / 2), color=col, cull=False, crevice=0.3)
        W = '#dfe8ee'
        a, b = sw * 0.44, sd * 0.41
        f = 0.36
        vp = np.array([-sw * 0.05, sd * 0.05])
        fr = lambda s: np.array([(vp + (np.array(c) - vp) * s) for c in ((-a, -b), (a, -b), (a, b), (-a, b), (-a, -b))])
        st = [fr(1.0), fr(f), fr(0.62)] + [np.array([fr(1.0)[i], fr(f)[i]]) for i in range(4)]
        st += [np.array([np.array([-a + 2 * a * t, -b]), vp + (np.array([-a + 2 * a * t, -b]) - vp) * f]) for t in (0.2, 0.4, 0.6, 0.8)]
        ink(k, ribbon(st, 0.0007, caps=False), W)
        write(k, 'FLOOR 9  1:1  (NOT TO SCALE)', 0.0045, W, at=(a - 0.002, -b + 0.004, 0), align='right', bold=0.15)
    # rolls
    for i, (z, yaw, l, c) in enumerate(((-r * 1.15, 3, w * 0.98, '#ece7da'), (r * 1.15, -2.5, w * 0.93, col))):
        pr = [(r * 0.80, -l / 2), (r, -l / 2), (r, l / 2), (r * 0.80, l / 2)]
        with k.frame(at=(0, y + 0.0016 + r, z), rot=(0, yaw, 0)):
            k.add('paper', lathe(pr, 20, sharp=40).rot(z=90), color=c, grain='x')
            k.add('paper', lathe([(r * 0.80, -l / 2), (r * 0.80, l / 2)], 16, sharp=80).flip().rot(z=90), color=lin(c).shade(0.7), cull=False)
            for s in (-1, 1):  # spiral edge of the sheet
                q = np.array([(r * (0.42 + 0.40 * t) * math.cos(t * 15), r * (0.42 + 0.40 * t) * math.sin(t * 15)) for t in np.linspace(0, 1, 26)])
                k.add('paper', ribbon([q], 0.0011, caps=False).rot(y=90 * s), at=(s * (l / 2 - 0.004), 0, 0), color='#f1ede2', cull=False, crevice=0)
                k.add('rubber', torus(r + 0.0006, 0.0011, 20, 5).rot(z=90), at=(s * l * 0.33, 0, 0), color=('#b5654a', C.teal_deep)[i])
            k.add('paper', sheet([[(-l / 2, (r + 0.0006) * math.sin(q * DEG), (r + 0.0006 + 0.002 * (q < 20)) * math.cos(q * DEG)), (l / 2, (r + 0.0006) * math.sin(q * DEG), (r + 0.0006 + 0.002 * (q < 20)) * math.cos(q * DEG))] for q in (10, 25, 45)], sharp=80), color=lin(c).shade(1.0), cull=False)


@kind('paperStack', budget=6500)
def paper_stack(k: Kit) -> None:
    """0 reports, clipped and flagged · 1 leaning inbox · 2 case files in red tape · 3 fan-fold printout with green bars ·
    4 letter trays · 5 plans and rolled drawings. `color` = folders (3: bars, 4: trays, 5: blueprint)."""
    k.gap = 0.04
    k.overflow[:] = [0.012] * 6
    col = k.accent(C.teal_deep, C.coral_deep, '#cdb283', '#a9c9a4', '#4a5058', '#3f6690')
    fn = (_stack_reports, _stack_avalanche, _stack_casefiles, _stack_fanfold, _stack_trays, _stack_drawings)[k.v % 6]
    turn = k.d > k.w * 1.12
    W, D = (k.d, k.w) if turn else (k.w, k.d)
    n = max(1, round(W / 0.36))  # wide boxes hold several piles side by side
    with k.frame(at=(0, k.y0, 0), rot=(0, 90 if turn else 0, 0)):
        for i in range(n):
            with k.frame(at=(-W / 2 + W / n * (i + 0.5), 0, 0)):
                fn(k, min(W / n - (0.012 if n > 1 else 0), 0.45), k.h * (1.0 if i % 2 == 0 else 0.72), min(D, 0.36), col)


# ───────────────────────────── desk clutter ─────────────────────────────

def _stapler(k: Kit, at, yaw, col) -> None:
    with k.frame(at=at, rot=(0, yaw, 0)):
        k.add('plastic', prism(rrect(0.148, 0.036, 0.012, 3), 0.0075, 0.0022, 2).rot(x=-90), at=(0, 0.0045, 0), color='#1b1d20', uv='box')
        k.add('metal', box(0.018, 0.0016, 0.014, 0.0005, 1), at=(0.054, 0.0088, 0), color=C.steel)
        k.add('metal', bar((-0.056, 0.0185, 0), (0.064, 0.0125, 0), 0.0135, 0.0075, 0.0008), color='#b9bec4')
        top = round_poly([(-0.071, 0.020), (0.066, 0.0165), (0.072, 0.021), (0.062, 0.031), (0.0, 0.0395), (-0.052, 0.046), (-0.070, 0.040)], [0.004, 0.003, 0.005, 0.02, 0.05, 0.016, 0.008], 4)
        k.add('paint', prism(top, 0.031, 0.0055, 3), color=col, uv='box')
        k.add('metal', cyl(0.0042, 0.034, seg=12, bevel=0.0008, axis='x').rot(y=90), at=(-0.056, 0.0255, 0), color='#8c9298')


def _pen_cup(k: Kit, at, items, *, r=0.036, h=0.092, col='#2a2c30', slot='perf') -> None:
    """Pencil cup with its contents leaning against the rim. items = [(kind, colour, length)]."""
    with k.frame(at=at):
        if slot == 'perf':
            k.add('perf', cyl(r, h - 0.006, seg=22, caps='none').move(y=h / 2 + 0.001), color=col, cull=False, crevice=0, uv='keep')
            k.add('plastic', cyl(r - 0.0012, h - 0.008, seg=18, caps='none').flip().move(y=h / 2), color='#0f1012', cull=False, crevice=0)
            for y in (0.003, h - 0.002):
                k.add('paint', torus(r, 0.0021, 24, 6).move(y=y), color=col)
        elif slot == 'clear':
            k.add('clear', lathe([(0, 0.001), (r - 0.002, 0.001), (r, 0.004), (r, h), (r - 0.0022, h), (r - 0.0022, 0.009), (0, 0.009)], 24, sharp=40), color=(0.10, 0.12, 0.12), cull=False, crevice=0)
        else:
            k.add(slot, lathe([(0, 0), (r - 0.002, 0), (r, 0.002), (r, h - 0.001), (r - 0.0012, h), (r - 0.003, h - 0.001), (r - 0.003, h * 0.4)], 26, sharp=40), color=col)
        k.add('plastic', disc(r * 0.95, 14).move(y=0.004 if slot != 'clear' else 0.0095), color='#0b0c0d', cull=False, crevice=0)
        n = len(items)
        for i, (ty, c, L) in enumerate(items):
            a = i * TAU / n + k.r(-0.3, 0.3)
            foot = np.array([-math.cos(a) * r * 0.55, 0.006, -math.sin(a) * r * 0.55])
            rim = np.array([math.cos(a) * r * 0.80, h, math.sin(a) * r * 0.80])
            dv = (rim - foot) / np.linalg.norm(rim - foot)
            c0 = foot + dv * L / 2
            yaw = math.degrees(math.atan2(-dv[2], dv[0]))
            pit = math.degrees(math.asin(dv[1]))
            pen(k, tuple(c0), (0, yaw, pit), c, length=L, kind_=ty)


def _phone_slab(k: Kit, at, yaw) -> None:
    with k.frame(at=at, rot=(-90, yaw, 0)):
        k.add('metal', prism(rrect(0.072, 0.150, 0.0105, 4), 0.0080, 0.0022, 2), at=(0, 0, 0.0040), color='#3b3f45', uv='box')
        k.add('gloss', poly(rrect(0.0685, 0.1465, 0.009, 4)), at=(0, 0, 0.0082), color='#040506', cull=False, crevice=0)
        g = (0.75, 0.78, 0.82)
        for t, s, y in (('17:58', 0.0125, 0.026), ('YOU HAVE 99+', 0.0040, 0.011), ('NEW PRIORITIES', 0.0040, 0.003)):
            ink(k, ribbon(text(t, s, align='center')[0], s * 0.12, caps=False), tuple(x * (1.0 if s > 0.01 else 0.6) for x in g), at=(0, y, 0.0082), slot='glow')
        for i, c in enumerate(((0.9, 0.24, 0.14), (0.10, 0.55, 0.50), (0.9, 0.24, 0.14))):
            k.add('gloss', poly(rrect(0.058, 0.0125, 0.003, 2)), at=(0, -0.014 - i * 0.0155, 0.0085), color='#15181c', cull=False, crevice=0)
            k.add('glow', poly(rrect(0.006, 0.006, 0.0015, 1)), at=(-0.022, -0.014 - i * 0.0155, 0.0089), color=c, cull=False)
            ink(k, ribbon([np.array([(-0.015, 0.002), (0.018 - i * 0.004, 0.002)]), np.array([(-0.015, -0.0022), (0.010 + i * 0.004, -0.0022)])], 0.0011, caps=False), (0.30, 0.32, 0.35), at=(0, -0.014 - i * 0.0155, 0.0086), slot='glow')


def _clip_chain(k: Kit, x, y, z, n=5) -> None:
    for i in range(n):
        a = 24 * math.sin(i * 1.7) + 30
        L, W = 0.030, 0.0072
        p = [(-L * 0.28, -W / 2), (L / 2 - W / 2, -W / 2), (L / 2, 0), (L / 2 - W / 2, W / 2), (-L / 2 + W * 0.4, W / 2), (-L / 2, W * 0.08), (-L / 2 + W * 0.4, -W * 0.34), (L * 0.30, -W * 0.34)]
        with k.frame(at=(x, y + 0.0011 + 0.0007 * (i % 2), z), rot=(0, -a, 0)):
            k.add('metal', tube([(q[0], 0, q[1]) for q in p], 0.00055, 4, smooth=2), color='#c4cad0', crevice=0)
        x += math.cos(a * DEG) * L * 0.86
        z += math.sin(a * DEG) * L * 0.86


def _story_deadline(k: Kit, w, h, d, col: Color) -> None:
    """Three coffees, one stapler, no plan."""
    X, Z = w / 2, d / 2
    H = min(h, 0.17)
    cx, cz = -X + 0.050, -Z + 0.055
    with k.frame(at=(cx, 0, cz), rot=(1.2, 0, -1.5)):  # nested cups: the lower ones show their rims only
        ch = H - 0.036
        paper_cup(k, ch, 0.041, lid=None, full=False)
        for y in (0.017, 0.034):
            k.add('paper', torus(0.0414, 0.0016, 22, 6).move(y=y + ch * 0.92), color='#efece4')
            k.add('paper', lathe([(0.0385, ch * 0.90 + y - 0.014), (0.0408, ch * 0.92 + y)], 20), color='#e6e2d8')
        k.add('plastic', lathe(cup_lid(0.041, ch), 22, sharp=35), at=(0, 0.034, 0), color='#24262a')
    _pen_cup(k, (X - 0.048, 0, -Z + 0.050), (('ball', C.navy, 0.142), ('pencil', C.mustard, 0.150), ('marker', C.coral_deep, 0.135), ('ball', '#1c1e21', 0.146), ('pencil', C.teal, 0.128)))
    _stapler(k, (0.030, 0, -Z + 0.062), -17, col)
    _phone_slab(k, (X - 0.085, 0, Z - 0.088), -22)
    # pad and three loose notes
    with k.frame(at=(-0.055, 0, Z - 0.058), rot=(0, 9, 0)):
        k.add('paper', box(0.076, 0.012, 0.076), at=(0, 0.006, 0), color=STICKY[0])
        for i in range(4):
            for a in (0, 90, 180, -90):
                k.add('paper', rect(-0.036, 0, 0.034, 0.0005), at=(math.sin(a * DEG) * 0.0384, 0.002 + i * 0.0027, math.cos(a * DEG) * 0.0384), rot=(0, a, 0), color='#c49f22', cull=False, crevice=0)
        sticky(k, 0.076, (0, 0.0126, 0), (-90, 0, 0), STICKY[0], ('TODO:', 'TODO'), curl=0.12)
    sticky(k, 0.076, (-X + 0.052, 0.0009, Z - 0.072), (-90, 24, 0), STICKY[1], ('SLEEP', '(Q4)'), curl=0.14)
    sticky(k, 0.076, (0.030, 0.0007, Z - 0.048), (-90, -14, 0), STICKY[2], lines=3, curl=0.12)
    _clip_chain(k, -0.100, 0, -0.006)


def _story_executive(k: Kit, w, h, d, col: Color) -> None:
    X, Z = w / 2, d / 2
    H = min(h, 0.18)
    # cradle on a lacquered base: five steel balls between two rods
    bw, bd = 0.140, 0.080
    cx, cz = X - bw / 2 - 0.040, -Z + bd / 2 + 0.002
    with k.frame(at=(cx, 0, cz), rot=(0, 0, 0)):
        k.add('gloss', slab(bw, 0.016, bd, 0.006, 0.002), at=(0, 0.008, 0), color='#101113')
        k.add('chrome', box(bw + 0.0006, 0.0014, bd + 0.0006), at=(0, 0.0035, 0), color=POLISHED)
        fr = lambda z: fillet([(-bw * 0.43, 0.014, z), (-bw * 0.43, H - 0.003, z), (bw * 0.43, H - 0.003, z), (bw * 0.43, 0.014, z)], 0.014, 5)
        for z in (-bd * 0.38, bd * 0.38):
            k.add('chrome', tube(fr(z), 0.0026, 8, smooth=0), color=POLISHED)
        r = 0.0112
        for i in range(5):
            a = 0.0 if i < 4 else 31.0
            top = np.array([(i - 2) * r * 2.004, H - 0.003, 0])
            L = H - 0.045
            c = top + L * np.array([math.sin(a * DEG), -math.cos(a * DEG), 0])
            k.add('chrome', sphere(r, 14, 9), at=tuple(c), color='#dfe3e7')
            for z in (-bd * 0.38, bd * 0.38):
                k.add('metal', rod(tuple(c + (0, r * 0.9, 0)), tuple(top + (0, 0, z)), 0.00035, 3), color='#9aa0a6', crevice=0)
    # name plate
    with k.frame(at=(-X + 0.112, 0, Z - 0.036), rot=(0, 5, 0)):
        k.add('walnut', prism([(-0.024, 0), (0.024, 0), (0.006, 0.047), (-0.006, 0.047)], 0.205, 0.0012, 1).rot(y=90), grain='x', uv='box')
        a = math.degrees(math.atan2(0.018, 0.047))
        with k.frame(at=(0, 0.0235, 0.0150), rot=(-a, 0, 0)):
            k.add('brass', prism(rrect(0.188, 0.036, 0.002, 2), 0.0012, 0.0004, 1), at=(0, 0, 0.0008))
            write(k, 'DECISION MAKER', 0.0118, '#1a140b', at=(0, 0.0, 0.0014), align='center', bold=0.17, small=1)
            write(k, '(ACTING)', 0.0050, '#1a140b', at=(0, -0.0115, 0.0014), align='center', bold=0.15)
    # leather notebook, fountain pen, glasses
    with k.frame(at=(0.086, 0, Z - 0.103), rot=(0, -13, 0)):
        k.add('paper', box(0.104, 0.013, 0.140), at=(-0.002, 0.0095, 0), color='#e8e1cf')
        for y in (0.0018, 0.0172):
            k.add('leather', prism(rrect(0.114, 0.149, 0.005, 3), 0.0026, 0.0009, 1).rot(x=-90), at=(0, y, 0), color=col, uv='box')
        k.add('leather', cyl(0.0093, 0.149, seg=12, axis='z', bevel=0.001), at=(-0.0555, 0.0095, 0), color=col)
        k.add('fabric', sweep(rrect(0.006, 0.0006), [(0.012, 0.006, 0.067), (0.013, 0.004, 0.078), (0.016, 0.0010, 0.089), (0.022, 0.0008, 0.098)], up=(0, 1, 0)), color='#a8221d', cull=False)
        ink(k, mark(0.022), POLISHED, 0.0026, at=(0.030, 0.0186, 0.046), rot=(-90, 0, 0), slot='chrome')
        pen(k, (0.004, 0.0246, -0.012), (0, 58, 0), '#14161a', length=0.128, kind_='fountain')
    with k.frame(at=(-0.070, 0, -Z + 0.050), rot=(0, 17, 0)):
        specs(k)
    # cards nobody has asked for
    with k.frame(at=(-X + 0.062, 0, -Z + 0.045), rot=(0, 24, 0)):
        k.add('brass', prism([(-0.022, 0), (0.022, 0), (0.022, 0.012), (0.0195, 0.012), (0.0195, 0.0024), (-0.012, 0.0024), (-0.019, 0.031), (-0.0215, 0.031)], 0.098, 0.0004, 1).rot(y=-90))
        for i in range(5):
            with k.frame(at=(k.r(-0.001, 0.001), 0.0030, 0.0125 - i * 0.0042), rot=(-15, 0, 0)):
                k.add('paper', rect(-0.0435, 0, 0.0435, 0.052), color='#efeadf', cull=False)
                k.add('paper', rect(-0.0435, 0, 0.0435, 0.052).flip(), at=(0, 0, -0.0004), color='#e2dccd', cull=False)
                if i == 0:
                    ink(k, mark(0.011), C.teal_deep, 0.0013, at=(-0.032, 0.040, 0))
                    write(k, 'VP OF VICE PRESIDENTS', 0.0036, INK, at=(-0.022, 0.0385, 0), bold=0.14)


def _story_designer(k: Kit, w, h, d, col: Color) -> None:
    X, Z = w / 2, d / 2
    H = min(h, 0.18)
    # cutting mat with a grid
    mw, md = min(0.30, w * 0.66), min(0.215, d * 0.78)
    with k.frame(at=(-0.015, 0, 0.022), rot=(0, 5, 0)):
        k.add('rubber', prism(rrect(mw, md, 0.006, 2), 0.0024, 0.0006, 1).rot(x=-90), at=(0, 0.0012, 0), color='#1f5a4e', uv='box')
        st = [np.array([(x, -md * 0.44), (x, md * 0.44)]) for x in np.linspace(-mw * 0.45, mw * 0.45, 14)] + [np.array([(-mw * 0.45, y), (mw * 0.45, y)]) for y in np.linspace(-md * 0.44, md * 0.44, 10)]
        ink(k, ribbon(st, 0.0004, caps=False), '#7fb3a4', at=(0, 0.0024, 0), rot=(-90, 0, 0), slot='rubber')
        # swatch fan
        hues = ('#e8497e', '#ef6a4c', '#f39a3c', '#f2c53d', '#b8c94a', '#4fb58a', '#3fa7a0', '#3e86c8', '#2b4fb0', '#6a4fb0', '#a8509c')
        px, pz = -0.040, 0.070
        for i, c in enumerate(hues):
            a = 52 - i * 10.5
            with k.frame(at=(px, 0.0032 + i * 0.0006, pz), rot=(-90, a, 0)):
                k.add('paper', poly([(x, y + 0.068) for x, y in rrect(0.040, 0.158, 0.004, 2)]), color='#f1eee6', cull=False, crevice=0.2)
                for j in range(4):
                    q = 0.022 + j * 0.030
                    k.add('paint', rect(-0.0175, q, 0.0175, q + 0.0265), at=(0, 0, 0.0004), color=lin(c).shade((1.0, 0.72, 0.48, 0.28)[3 - j]), cull=False, crevice=0)
        k.add('metal', lathe([(0.0055, 0), (0.0052, 0.0016), (0, 0.0022)], 14, sharp=60), at=(px, 0.0032 + len(hues) * 0.0006, pz), color='#c4c9ce')
    # cactus in a cast concrete cube
    with k.frame(at=(-X + 0.052, 0, -Z + 0.052), rot=(0, 12, 0)):
        s = 0.066
        k.add('concrete', prism(rrect(s, s, 0.005, 2), 0.056, 0.0016, 1, holes=[rrect(s - 0.012, s - 0.012, 0.004, 2)]).rot(x=-90), at=(0, 0.028, 0), color=grey(1.7), uv='box')
        k.add('soil', disc(s * 0.42, 12).move(y=0.048), color='#c9b9a4', cull=False)
        rib, n = 11, 13
        HH = H - 0.052
        rings = []
        for j in range(n):
            t = j / (n - 1)
            rr = 0.0235 * (0.80 + 0.32 * math.sin(min(1, t * 1.15) * math.pi * 0.72)) * (math.sqrt(max(0, 1 - ((t - 0.72) / 0.285) ** 2)) if t > 0.72 else 1)
            rr = max(rr, 0.0006)
            rings.append([(rr * (1 + 0.13 * math.cos(q * rib)) * math.cos(q) + 0.004 * t * t, 0.046 + HH * t, -rr * (1 + 0.13 * math.cos(q * rib)) * math.sin(q)) for q in np.linspace(0, TAU, rib * 4, endpoint=False)])
        k.add('plastic', loft(rings, sharp=80)._like(uv=None), color='#4f7f4c', vcol=lambda p, nn: 0.8 + 0.35 * np.clip((np.hypot(p[:, 0], p[:, 2]) * 0 + (p[:, 1] - p[:, 1].min()) / np.ptp(p[:, 1])), 0, 1))
        sp = []
        for j in range(2, n - 2):
            for i in range(0, rib):
                q = i / rib * TAU
                rr = rings[j]
                p = np.array(rr[(i * 4) % (rib * 4)])
                o = np.array([math.cos(q), 0, -math.sin(q)])
                for dy, dx in ((0.5, 0.6), (-0.5, 0.6), (0.0, -0.9)):
                    t_ = np.array([-o[2], 0, o[0]]) * dx * 0.0022
                    b_ = p + o * 0.0042 + t_ + np.array([0, dy * 0.0035, 0])
                    u = np.array([0, 0.00022, 0])
                    sp.append(Geo([p - u, p + u, b_], [(0, 1, 2), (2, 1, 0)]))
        k.add('paper', join(sp), color='#e9dfc2', cull=False, crevice=0)
        for i in range(7):  # it flowers in the accent colour
            a = i * TAU / 7
            pet = Geo([(0, 0, 0), (-0.0036, 0.0045, 0.006), (0, 0.0062, 0.0115), (0.0036, 0.0045, 0.006)], [(0, 1, 2, 3), (3, 2, 1, 0)], sharp=80)
            k.add('paper', pet.rot(y=math.degrees(a)), at=(0.004, H - 0.0075, 0), color=col, cull=False, crevice=0)
        k.add('paper', sphere(0.0026, 7, 5), at=(0.004, H - 0.0035, 0), color=C.mustard)
    _pen_cup(k, (X - 0.064, 0, -Z + 0.054), (('brush', '#e8497e', 0.176), ('brush', '#2b4fb0', 0.168), ('pencil', '#1c1e21', 0.152), ('brush', '#f0ead8', 0.160), ('pencil', C.teal, 0.140), ('marker', '#f39a3c', 0.130)), slot='clear', h=0.088)
    # tape rolls
    y = 0
    for i, (r, t, c) in enumerate(((0.030, 0.019, '#ef8fb0'), (0.028, 0.013, '#2b4fb0'), (0.030, 0.015, C.mustard))):
        k.add('paper', lathe([(r * 0.66, 0), (r, 0), (r, t), (r * 0.66, t), (r * 0.66, 0)], 26, sharp=40), at=(X - 0.052 + (0, 0.004, -0.002)[i], y + 0.0004, Z - 0.075 + (0, -0.003, 0.002)[i]), color=c, uv='box')
        k.add('cardboard', lathe([(r * 0.655, 0), (r * 0.655, t)], 20).flip(), at=(X - 0.052 + (0, 0.004, -0.002)[i], y + 0.0004, Z - 0.075 + (0, -0.003, 0.002)[i]), color=grey(1.1), cull=False)
        y += t + 0.0004
    pen(k, (0.085, 0.0072, Z - 0.030), (0, 11, 0), '#2b4fb0', length=0.165, kind_='pencil')


def _story_civil(k: Kit, w, h, d, col: Color) -> None:
    """Counter 4, open 10:00 to 10:15."""
    X, Z = w / 2, d / 2
    H = min(h, 0.18)
    # carousel of rubber stamps
    with k.frame(at=(-X + 0.066, 0, -Z + 0.066)):
        k.add('paint', lathe([(0, 0.001), (0.040, 0.001), (0.043, 0), (0.044, 0.004), (0.040, 0.010), (0.010, 0.016), (0.0042, 0.020), (0.0042, H - 0.020), (0, H - 0.020)], 28, sharp=34), color='#26322c')
        yy = H - 0.030
        k.add('paint', lathe([(0, 0), (0.036, 0), (0.037, 0.0010), (0.036, 0.0022), (0, 0.0022)], 28, sharp=40), at=(0, yy, 0), color='#26322c')
        k.add('brass', sphere(0.0062, 12, 8), at=(0, H - 0.015, 0))
        for i in range(6):
            if i == 1:
                continue  # one is always missing
            a = i * 60 + 12
            s = math.sin(a * DEG), math.cos(a * DEG)
            with k.frame(at=(s[0] * 0.045, 0, s[1] * 0.045), rot=(0, a, 0)):
                k.add('oak', lathe([(0.0085, -0.044), (0.0052, -0.036), (0.0050, -0.026), (0.0085, -0.015), (0.0108, -0.006), (0.0088, -0.001), (0, 0)], 12, sharp=70), at=(0, yy + 0.010, 0), color=('#8a3a24', '#8a3a24', '#5a3a22')[i % 3])
                k.add('oak', box(0.034, 0.012, 0.014, 0.001, 1), at=(0, yy - 0.039, 0), color='#d9b98a')
                k.add('rubber', box(0.033, 0.0035, 0.013), at=(0, yy - 0.0465, 0), color='#8c3f39')
                k.add('paper', rect(-0.013, -0.0035, 0.013, 0.0035), at=(0, yy - 0.039, 0.0071), color='#f0ead8', cull=False, crevice=0)
                write(k, ('NO', 'NO', 'LATER', 'DENIED', 'VOID', 'MAYBE')[i], 0.0044, INK, at=(0, yy - 0.0412, 0.0071), align='center', bold=0.18)
    # service bell
    with k.frame(at=(X - 0.050, 0, Z - 0.052)):
        k.add('walnut', lathe([(0, 0), (0.040, 0), (0.042, 0.002), (0.041, 0.010), (0.037, 0.0125), (0, 0.0125)], 28, sharp=34))
        k.add('chrome', lathe([(0.034, 0.018), (0.0352, 0.0175), (0.0348, 0.021), (0.033, 0.030), (0.027, 0.041), (0.017, 0.049), (0.006, 0.0525), (0, 0.053)], 30, sharp=50), color=POLISHED)
        k.add('rubber', cyl(0.030, 0.006, seg=18, caps='none'), at=(0, 0.0155, 0), color='#0c0c0d')
        k.add('chrome', lathe([(0.0034, 0.050), (0.0034, 0.058), (0.0066, 0.0605), (0.0066, 0.063), (0, 0.0645)], 12, sharp=50), color=POLISHED)
    # card index: oak box, tabbed cards, brass label holder
    bw, bh, bd = 0.150, 0.098, 0.118
    with k.frame(at=(X - bw / 2 - 0.012, 0, -Z + bd / 2 + 0.004), rot=(0, -4, 0)):
        t = 0.008
        for sx in (-1, 1):
            k.add('oak', box(t, bh, bd, 0.0012, 1), at=(sx * (bw / 2 - t / 2), bh / 2, 0), grain='z')
        for sz, hh in ((-1, bh), (1, bh * 0.80)):
            k.add('oak', box(bw - 2 * t, hh, t, 0.0012, 1), at=(0, hh / 2, sz * (bd / 2 - t / 2)), grain='x')
        for sx in (-1, 1):  # finger joints
            for i in range(4):
                k.add('oak', rect(-t / 2, 0, t / 2, bh * 0.10), at=(sx * (bw / 2 - t / 2), bh * (0.02 + i * 0.20), bd / 2 + 0.0004), color=grey(0.62), cull=False, crevice=0, grain='y')
        n = 15
        for i in range(n):
            z = -bd / 2 + t + 0.005 + (bd - 2 * t - 0.012) * i / (n - 1)
            tab = i % 3 == 1
            hh = bh * (0.90 + 0.02 * math.sin(i * 1.9))
            with k.frame(at=(0, 0.004, z), rot=(-5 + k.r(-1.5, 1.5), 0, 0)):
                c = '#e9dfc6' if not tab else ('#9dbf9b', '#e3a93a', '#d98a63', '#8fb0cc', '#d9b9c4')[i // 3]
                k.add('paper', box(bw - 2 * t - 0.004, hh, 0.0011 if not tab else 0.0014).drop('ny'), at=(0, hh / 2, 0), color=c)
                if tab:
                    tx = -0.045 + (i // 3) * 0.0225
                    k.add('paper', prism(round_poly([(-0.011, 0), (0.011, 0), (0.0095, 0.011), (-0.0095, 0.011)], [0, 0, 0.002, 0.002], 1), 0.0014), at=(tx, hh, 0), color=c, uv='box')
                    write(k, 'ADGNZ'[i // 3], 0.0058, INK, at=(tx, hh + 0.0022, 0.0007), align='center', bold=0.17)
        with k.frame(at=(0, bh * 0.44, bd / 2)):
            k.add('brass', prism(rrect(0.062, 0.024, 0.002, 2), 0.0016, 0.0005, 1, holes=[rrect(0.054, 0.0165, 0.001, 1)]).drop('nz'), at=(0, 0, 0.0008), uv='box')
            k.add('paper', rect(-0.0272, -0.0084, 0.0272, 0.0084), at=(0, 0, 0.0002), color='#efe6cf', cull=False, crevice=0)
            write(k, 'COMPLAINTS A-B', 0.0052, INK, at=(0, -0.0026, 0.0002), align='center', bold=0.15)
    # ink pad and the form it was used on
    with k.frame(at=(-0.022, 0, -Z + 0.062), rot=(0, 13, 0)):
        k.add('paint', prism(rrect(0.098, 0.064, 0.006, 3), 0.011, 0.002, 2, holes=[rrect(0.084, 0.050, 0.004, 2)]).rot(x=-90), at=(0, 0.0055, 0), color=col, uv='box')
        k.add('fabric', slab(0.084, 0.006, 0.050, 0.004, 0.0015), at=(0, 0.0065, 0), color='#33264f')
        with k.frame(at=(0, 0.011, -0.033), rot=(-24, 0, 0)):
            k.add('paint', prism(rrect(0.098, 0.064, 0.006, 3), 0.004, 0.0015, 1), at=(0, 0.032, 0), color=col, uv='box')
            write(k, 'EVER WET', 0.0085, '#efe6cf', at=(0, 0.028, 0.0021), align='center', bold=0.17)
    with k.frame(at=(-0.045, 0.0008, Z - 0.072), rot=(-90, 0, 0)):
        with k.frame(rot=(0, 0, 7)):
            page(k, 0.180, 0.126, style=2, title='APPLICATION FOR A FORM', tone='#ece4cf', curl=0.004)
            with k.frame(at=(0.030, -0.012, 0.0034), rot=(0, 0, 14)):
                ink(k, [np.array([(-0.050, -0.016), (0.050, -0.016), (0.050, 0.016), (-0.050, 0.016), (-0.050, -0.016)])], '#b8261f', 0.0024)
                write(k, 'DENIED', 0.0185, '#b8261f', at=(0, -0.0092, 0), align='center', bold=0.23, small=1)


def _story_engineer(k: Kit, w, h, d, col: Color) -> None:
    X, Z = w / 2, d / 2
    H = min(h, 0.24)
    # flask: hammered enamel, steel cup
    r = 0.034
    with k.frame(at=(-X + 0.042, 0, -Z + 0.044)):
        k.add('metal', cyl(r + 0.0004, 0.012, seg=26, bevel=0.0018), at=(0, 0.006, 0), color='#b4babf')
        k.add('gloss', lathe([(r, 0.011), (r, H * 0.62), (r * 0.94, H * 0.665), (r * 0.80, H * 0.69)], 26, sharp=50), color='#2f5a4c')
        k.add('metal', lathe([(r * 0.86, H * 0.68), (r * 0.90, H * 0.685), (r * 0.90, H * 0.71), (r * 0.80, H * 0.72), (r * 0.76, H * 0.96), (r * 0.70, H), (0, H)], 26, sharp=34), color='#c0c5ca')
        for q in (0.75, 0.79, 0.83):
            k.add('metal', torus(r * 0.795, 0.0011, 26, 5), at=(0, H * q, 0), color='#9aa0a6')
        with k.frame(rot=(0, 28, 0)):
            k.add('paper', wrap(sheet([[(x, y, 0) for x in np.linspace(-0.022, 0.022, 6)] for y in (0, 0.020)], sharp=80), r + 0.0005), at=(0, H * 0.24, 0), color='#e8e0c8', cull=False, crevice=0)
            write(k, 'SOUP', 0.0095, INK, at=(0, H * 0.24 + 0.0052, 0), align='center', R=r + 0.0006, hand=1, bold=0.18)
        # folding handle
        k.add('metal', tube(fillet([(-r * 0.6, H * 0.58, -r * 0.82), (-r * 0.6, H * 0.58, -r * 1.24), (-r * 0.6, H * 0.20, -r * 1.24), (-r * 0.6, H * 0.20, -r * 0.82)], 0.008, 3), 0.0022, 7, smooth=0), at=(r * 0.6, 0, 0), color='#b4babf')
    # multimeter in its rubber boot, leaning on its bail
    mw, mh, mt = 0.084, 0.166, 0.034
    with k.frame(at=(0.058, 0.0235, -Z + 0.095), rot=(-90 + 9, 14, 0)):
        body = round_poly([(-mw / 2, -mh / 2), (mw / 2, -mh / 2), (mw * 0.46, mh * 0.05), (mw / 2, mh * 0.2), (mw / 2, mh / 2), (-mw / 2, mh / 2), (-mw / 2, mh * 0.2), (-mw * 0.46, mh * 0.05)], [0.014, 0.014, 0.02, 0.02, 0.012, 0.012, 0.02, 0.02], 3)
        k.add('rubber', prism(body, mt, 0.005, 2), color=col, uv='box')
        k.add('plastic', prism(rrect(mw - 0.014, mh - 0.018, 0.008, 3), 0.004, 0.001, 1).drop('nz'), at=(0, 0, mt / 2 + 0.001), color='#24262a', uv='box')
        f = mt / 2 + 0.0031
        k.add('plastic', prism(rrect(0.058, 0.034, 0.003, 2), 0.0012, 0.0004, 1).drop('nz'), at=(0, mh * 0.30, f), color='#0c0d0e', uv='box')
        k.add('gloss', poly(rrect(0.050, 0.025, 0.0015, 1)), at=(0, mh * 0.30, f + 0.0010), color='#9aa58a', cull=False, crevice=0)
        write(k, '0.00', 0.0150, '#20261d', at=(0.004, mh * 0.30 - 0.0075, f + 0.0012), align='center', bold=0.15, slant=0.10)
        write(k, 'MORALE', 0.0030, '#20261d', at=(-0.0225, mh * 0.30 + 0.0085, f + 0.0012), bold=0.16)
        k.add('plastic', lathe([(0.0195, 0), (0.0190, 0.002), (0.0150, 0.0035), (0.0145, 0.0085), (0, 0.0088)], 26, sharp=34).rot(x=90), at=(0, -mh * 0.075, f), color='#3a3d42')
        k.add('plastic', box(0.0050, 0.027, 0.0065, 0.0015, 1), at=(0, -mh * 0.075, f + 0.0105), rot=(0, 0, -38), color='#e8e4da')
        for i in range(9):
            a = (-150 + i * 37) * DEG
            k.add('plastic', rect(-0.0008, -0.002, 0.0008, 0.002), at=(math.sin(a) * 0.0235, -mh * 0.075 + math.cos(a) * 0.0235, f + 0.0003), rot=(0, 0, -math.degrees(a)), color='#e6c25a' if i % 3 else '#e9e6de', cull=False, crevice=0)
        for i, c in enumerate(('#b02a24', '#17181a')):
            x = (-0.016, 0.016)[i]
            k.add('plastic', cyl(0.0062, 0.003, seg=14, axis='z', caps='top'), at=(x, -mh * 0.36, f + 0.0012), color=c)
            k.add('rubber', cyl(0.0052, 0.020, seg=10, axis='z', bevel=0.0012), at=(x, -mh * 0.36, f + 0.012), color=c)
    # leads: coil on the table, probe tips
    for i, c in enumerate(('#b02a24', '#17181a')):
        with k.frame(at=(0, 0, 0)):
            x0 = 0.058 + (-0.030, 0.0)[i]
            tip = Geo([((-0.016, 0.016)[i], -mh * 0.36, mt / 2 + 0.0031 + q) for q in (0.020, 0.036)], []).rot(-81, 14, 0).move(0.058, 0.0235, -Z + 0.095).v
            q1 = tip[1] + (-0.006 - 0.012 * i, -0.004, 0.024)
            pts = [tuple(tip[0]), tuple(tip[1]), tuple(q1), (x0 - 0.02, 0.0045, Z - 0.066 + 0.006 * i), (x0 - 0.055, 0.0026, Z - 0.036), (x0 - 0.115, 0.0026, Z - 0.030 - i * 0.012), (x0 - 0.150, 0.0030 + i * 0.004, Z - 0.062 - i * 0.012), (x0 - 0.105 - 0.012 * i, 0.0030 + i * 0.004, Z - 0.082), (x0 - 0.055 - 0.034 * i, 0.0070, Z - 0.052 - 0.006 * i)]
            k.add('rubber', tube(pts, 0.0019, 5, smooth=5), color=c, crevice=0.4)
            e = np.array(pts[-1])
            with k.frame(at=tuple(e), rot=(0, -40 - 22 * i, -3)):
                k.add('plastic', cyl(0.0043, 0.060, 0.0032, 9, bevel=0.0008, axis='x'), at=(0.030, -0.001, 0), color=c)
                k.add('plastic', cyl(0.0062, 0.003, seg=10, axis='x', bevel=0.0008), at=(0.052, -0.001, 0), color=c)
                k.add('metal', cyl(0.0010, 0.020, 0.0004, 6, axis='x'), at=(0.069, -0.001, 0), color=C.steel)
    # screwdrivers
    for i, (z, L, c, yaw) in enumerate(((Z - 0.022, 0.19, '#d8a12c', 4), (Z - 0.046, 0.15, '#c23b2e', -6))):
        with k.frame(at=(X - 0.105, 0.0105, z), rot=(0, yaw, 0)):
            hp = [(0, 0), (0.0072, 0.0012), (0.0092, 0.010), (0.0086, L * 0.22), (0.0070, L * 0.36), (0.0092, L * 0.42), (0.0062, L * 0.46), (0, L * 0.46)]
            g = lathe(hp, 18, sharp=50)
            g = g.deform(lambda p: p * np.stack([1 - 0.10 * (np.abs(np.cos(np.arctan2(p[:, 2], p[:, 0]) * 3)) > 0.86) * ((p[:, 1] > 0.012) & (p[:, 1] < L * 0.33)), np.ones(len(p)), 1 - 0.10 * (np.abs(np.cos(np.arctan2(p[:, 2], p[:, 0]) * 3)) > 0.86) * ((p[:, 1] > 0.012) & (p[:, 1] < L * 0.33))], 1))
            k.add('plastic', g.rot(z=-90), at=(-L / 2, 0, 0), color=c)
            k.add('chrome', cyl(0.0027, L * 0.50, seg=8, axis='x', caps='none'), at=(L * 0.20, 0, 0), color=C.steel)
            k.add('metal', Geo([(0, -0.0027, -0.0027), (0, 0.0027, -0.0027), (0, 0.0027, 0.0027), (0, -0.0027, 0.0027), (0.010, -0.0005, -0.0034), (0.010, 0.0005, -0.0034), (0.010, 0.0005, 0.0034), (0.010, -0.0005, 0.0034)], [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], sharp=40), at=(L * 0.45, 0, 0), color='#8f959b')
    # tobacco tin of screws
    with k.frame(at=(X - 0.052, 0, -Z + 0.056), rot=(0, -8, 0)):
        k.add('metal', prism(rrect(0.088, 0.070, 0.010, 3), 0.024, 0.0022, 2, holes=[rrect(0.085, 0.067, 0.009, 3)]).rot(x=-90), at=(0, 0.012, 0), color='#a7adb3', uv='box')
        k.add('metal', rect(-0.042, -0.033, 0.042, 0.033).rot(x=-90), at=(0, 0.010, 0), color='#3f4246', cull=False, crevice=0)
        for i in range(22):
            x, z, y = k.r(-0.034, 0.034), k.r(-0.026, 0.026), 0.0125 + k.r(0, 0.006)
            L = k.r(0.010, 0.019)
            brass = k.r() < 0.4
            with k.frame(at=(x, y, z), rot=(k.r(-25, 25), k.r(0, 360), 0)):
                k.add('metal', cyl(0.0013, L, 0.0007, 5, axis='z', caps='none'), color='#d6b060' if brass else '#aab0b5', crevice=0)
                k.add('metal', cyl(0.0027, 0.0016, seg=7, axis='z'), at=(0, 0, -L / 2), color='#d6b060' if brass else '#aab0b5', crevice=0)
        with k.frame(at=(0.0, 0.0235, -0.0365), rot=(-20, 0, 0)):
            k.add('metal', prism(rrect(0.090, 0.072, 0.010, 3), 0.005, 0.0018, 1), at=(0, 0.036, 0), color='#7d2f27', uv='box')
            write(k, 'NOT', 0.0085, '#e8d9b0', at=(0, 0.044, 0.0026), align='center', bold=0.18)
            write(k, 'SPARE PARTS', 0.0085, '#e8d9b0', at=(0, 0.029, 0.0026), align='center', bold=0.18)
    # insulating tape
    for i, c in enumerate(('#1a1b1d', '#2a7c78')):
        k.add('plastic', lathe([(0.013, 0), (0.026, 0), (0.0265, 0.001), (0.0265, 0.017), (0.026, 0.018), (0.013, 0.018), (0.013, 0)], 26, sharp=40), at=(-X + 0.040 + i * 0.006, 0.0002 + i * 0.0183, Z - 0.045 - i * 0.004), color=c)
        k.add('cardboard', lathe([(0.0128, 0), (0.0128, 0.018)], 16).flip(), at=(-X + 0.040 + i * 0.006, 0.0002 + i * 0.0183, Z - 0.045 - i * 0.004), color=grey(1.0), cull=False)


def _story_1978(k: Kit, w, h, d, col: Color) -> None:
    X, Z = w / 2, d / 2
    H = min(h, 0.18)
    # rotary telephone
    pw, pd = 0.196, 0.190
    ph = min(0.112, H * 0.72)
    with k.frame(at=(-X + pw / 2 + 0.026, 0, -0.012), rot=(0, 12, 0)):
        side = round_poly([(pd / 2, 0.004), (pd / 2, 0.020), (pd * 0.02, ph * 0.80), (-pd * 0.20, ph * 0.86), (-pd * 0.42, ph * 0.80), (-pd / 2, 0.030), (-pd / 2, 0.004)], [0.004, 0.012, 0.03, 0.02, 0.022, 0.03, 0.004], 4)
        body = prism([(-z, y) for z, y in side], pw, 0.0, 1).rot(y=90)
        body = body.deform(lambda p: np.stack([p[:, 0] * (1 - 0.30 * np.clip(p[:, 1] / ph, 0, 1) ** 1.6), p[:, 1], p[:, 2]], 1)).bevel(0.008, 3, angle=40)
        k.add('gloss', body, color=col, uv='box')
        for sx in (-1, 1):
            for zz in (-pd * 0.38, pd * 0.38):
                k.add('rubber', cyl(0.009, 0.005, seg=10, caps='none'), at=(sx * pw * 0.38, 0.0025, zz), color=C.rubber)
        # dial on the slope
        sl = math.degrees(math.atan2(ph * 0.80 - 0.020, pd * 0.48))
        c = np.array([0, (0.020 + ph * 0.80) / 2 + 0.0018, pd * 0.26 + 0.002])
        with k.frame(at=tuple(c), rot=(-(90 - sl), 0, 0)):
            R = 0.045
            k.add('plastic', lathe([(R * 1.10, -0.004), (R * 1.10, 0.0025), (R * 1.05, 0.0040), (R * 0.98, 0.0026), (0, 0.0026)], 40, sharp=34).rot(x=90), color='#e9e4d6')
            holes, cen = [], []
            for i in range(10):
                a = (60 + i * 28.5) * DEG
                q = (math.cos(a) * R * 0.70, math.sin(a) * R * 0.70)
                cen.append(q)
                holes.append([(q[0] + 0.0070 * math.cos(t), q[1] + 0.0070 * math.sin(t)) for t in np.linspace(0, TAU, 12, endpoint=False)])
            k.add('clear', prism([(R * 0.95 * math.cos(t), R * 0.95 * math.sin(t)) for t in np.linspace(0, TAU, 40, endpoint=False)], 0.0022, holes=holes).drop('nz'), at=(0, 0, 0.0068), color=(0.30, 0.30, 0.29), cull=False, crevice=0)
            for i, q in enumerate(cen):
                write(k, str((i + 1) % 10), 0.0068, INK, at=(q[0], q[1] - 0.0034, 0.0030), align='center', bold=0.16)
            k.add('gloss', lathe([(R * 0.40, 0.0062), (R * 0.40, 0.0085), (R * 0.37, 0.0095), (0, 0.0098)], 26, sharp=40).rot(x=90), color=col)
            k.add('paper', poly(ellipse(0.022, 0.022, 18)), at=(0, 0, 0.0102), color='#efe9da', cull=False, crevice=0)
            write(k, 'EXT. 9', 0.0042, INK, at=(0, -0.002, 0.0102), align='center', bold=0.17)
            a = -14 * DEG
            k.add('chrome', bar((math.cos(a) * R * 1.06, math.sin(a) * R * 1.06, 0.006), (math.cos(a) * R * 0.62, math.sin(a) * R * 0.62, 0.0100), 0.005, 0.0016, 0.0005, up=(0, 0, 1)), color=C.steel)
        # cradle, handset
        yc, zc = ph * 0.86, -pd * 0.20
        for sx in (-1, 1):
            for dz in (-0.017, 0.017):
                k.add('gloss', box(0.020, 0.024, 0.009, 0.0035, 2), at=(sx * 0.046, yc + 0.008, zc + dz), rot=(-dz * 700, 0, 0), color=col)
            k.add('chrome', cyl(0.0042, 0.010, seg=10, bevel=0.001), at=(sx * 0.046, yc + 0.003, zc), color=C.steel)
        hy = yc + 0.024
        arch = catmull([(-0.088, hy - 0.004, zc), (-0.060, hy + 0.004, zc), (0, hy + 0.011, zc), (0.060, hy + 0.004, zc), (0.088, hy - 0.004, zc)], 5)
        k.add('gloss', sweep(rrect(0.024, 0.019, 0.007, 3), arch, scale=lambda t: 1.0 + 0.16 * abs(2 * t - 1) ** 2), color=col, uv='box')
        for sx in (-1, 1):
            k.add('gloss', lathe([(0, 0.020), (0.016, 0.019), (0.0235, 0.010), (0.026, -0.004), (0.026, -0.013), (0.0235, -0.016), (0, -0.016)][::-1], 22, sharp=40), at=(sx * 0.092, hy - 0.004, zc), rot=(0, 0, -sx * 9), color=col)
            for rr, m in ((0.0, 1), (0.008, 6), (0.015, 10)):
                for i in range(m):
                    k.add('plastic', disc(0.0014, 6).rot(x=180), at=(sx * 0.092 + rr * math.cos(i * TAU / m), hy - 0.0204, zc + rr * math.sin(i * TAU / m)), color='#08090a', cull=False, crevice=0)
        # curly cord from the mouthpiece to the back of the set
        P = catmull([(-0.092, hy - 0.018, zc - 0.006), (-0.112, hy - 0.052, zc - 0.022), (-0.108, 0.022, zc - 0.044), (-0.086, 0.0085, -pd * 0.5 - 0.004), (-0.050, 0.011, -pd * 0.5 + 0.004)], 8)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        turns = int(L[-1] / 0.0058)
        t = np.linspace(0, L[-1], turns * 7)
        ctr = np.stack([np.interp(t, L, P[:, i]) for i in range(3)], 1)
        T = np.gradient(ctr, axis=0)
        T /= np.linalg.norm(T, axis=1)[:, None]
        e1 = np.cross(T, [0.2, 0.3, 1.0]); e1 /= np.linalg.norm(e1, axis=1)[:, None]
        e2 = np.cross(T, e1)
        ph_ = np.arange(len(t)) / 7 * TAU
        coil = ctr + (e1 * np.cos(ph_)[:, None] + e2 * np.sin(ph_)[:, None]) * 0.0042
        k.add('plastic', tube(coil, 0.0013, 4, smooth=0, caps=None), color=col.shade(0.8), crevice=0.5)
    # spike with impaled notes
    with k.frame(at=(X - 0.052, 0, -Z + 0.052)):
        k.add('brass', lathe([(0, 0), (0.034, 0), (0.0355, 0.002), (0.034, 0.005), (0.012, 0.010), (0.0025, 0.014), (0.0016, 0.02), (0.0014, H - 0.012), (0, H)], 24, sharp=36))
        cols = ('#ece5d2', '#f0d98a', '#ece5d2', '#e8b8a8', '#cfe0d2')
        for i in range(9):
            y = 0.016 + i * (H * 0.052)
            s = k.r(0.060, 0.078)
            yaw = k.r(0, 90)
            P = [[(x, 0.004 * math.sin(x * 40 + i) + 0.005 * (abs(z) / 0.04) ** 2 * (1 if i % 2 else -0.4), z) for x in np.linspace(-s / 2, s / 2, 4)] for z in np.linspace(s * 0.42, -s * 0.42, 4)]
            g = sheet(P, sharp=80)
            with k.frame(at=(k.r(-0.008, 0.008), y, k.r(-0.008, 0.008)), rot=(k.r(-5, 5), yaw, k.r(-5, 5))):
                k.add('paper', _two(g, 0.0005), color=cols[i % 5], cull=False, crevice=0.5)
                if i == 8:
                    st = [p + (-s * 0.36, s * 0.16) for p in scribble(4, s * 0.72, s * 0.11, k.rng)]
                    ink(k, ribbon(st, 0.0013, caps=False), '#3d4c78', at=(0, 0.0042, 0), rot=(-90, 0, 0))
    # flip calendar in a smoked frame
    with k.frame(at=(0.062, 0, -Z + 0.040), rot=(0, -9, 0)):
        cw, ch = 0.108, min(0.092, H * 0.6)
        k.add('gloss', prism(round_poly([(-0.026, 0), (0.026, 0), (0.010, ch), (-0.010, ch)], [0.004, 0.004, 0.006, 0.006], 3), cw, 0.003, 2).rot(y=90), color='#efe7d4', uv='box')
        a = math.degrees(math.atan2(0.016, ch))
        with k.frame(at=(0, ch / 2, 0.0181), rot=(-a, 0, 0)):
            k.add('gloss', prism(rrect(cw - 0.012, ch * 0.80, 0.005, 3), 0.0016).drop('nz'), color='#1d1712', uv='box')
            for i, (t, x, ww, c) in enumerate((('FRI', -0.022, 0.044, '#f0ead8'), ('13', 0.026, 0.040, col))):
                k.add('paper', poly(rrect(ww, ch * 0.56, 0.0025, 2)), at=(x, 0, 0.0014), color='#f0ead8', cull=False, crevice=0)
                write(k, t, (0.0155, 0.026)[i], (INK, '#b8401f')[i], at=(x, -(0.0155, 0.026)[i] / 2, 0.0014), align='center', bold=0.19, small=1)
                ink(k, rect(-ww / 2, -0.0004, ww / 2, 0.0004), '#8d8676', at=(x, 0, 0.0017))
    # message pad
    with k.frame(at=(X - 0.066, 0, Z - 0.070), rot=(0, -11, 0)):
        k.add('paper', box(0.104, 0.009, 0.130), at=(0, 0.0045, 0), color='#efe0a8')
        k.add('rubber', box(0.1045, 0.0095, 0.004), at=(0, 0.0048, -0.0635), color='#a8402c')
        with k.frame(at=(0, 0.0092, 0), rot=(-90, 0, 0)):
            k.add('paper', sheet_paper(0.103, 0.126, corner=0.012), color='#f2e5b4', cull=False, crevice=0.2)
            write(k, 'WHILE YOU WERE OUT', 0.0064, '#8a3a24', at=(0, 0.046, 0.0002), align='center', bold=0.17)
            write(k, 'SCOPE CALLED.', 0.0072, '#2b3f7a', at=(-0.042, 0.027, 0.0002), hand=1, bold=0.13)
            write(k, 'IT IS COMING', 0.0072, '#2b3f7a', at=(-0.042, 0.012, 0.0002), hand=1, bold=0.13)
            write(k, 'BACK.', 0.0072, '#2b3f7a', at=(-0.042, -0.003, 0.0004), hand=1, bold=0.13)
        pen(k, (0.004, 0.0140, 0.034), (0, 26, 0), '#b8401f', kind_='ball')


@kind('deskClutter', budget=9000)
def desk_clutter(k: Kit) -> None:
    """Six desks: 0 deadline (nested coffee cups, stapler, phone) · 1 executive (cradle, name plate, leather notebook) · 2 designer
    (swatch fan, cactus, brushes, tape) · 3 civil servant (stamp carousel, bell, card index) · 4 engineer (flask, multimeter,
    screws) · 5 1978 (dial telephone, note spike, flip calendar). `color` = stapler / notebook / flower / ink tin / meter / telephone."""
    k.gap = 0.05
    k.overflow[:] = [0.012] * 6
    col = k.accent(C.coral_deep, '#6b2f22', '#e8497e', '#2f5a44', '#e0a21e', '#d9622b')
    fn = (_story_deadline, _story_executive, _story_designer, _story_civil, _story_engineer, _story_1978)[k.v % 6]
    turn = k.d > k.w * 1.12
    with k.frame(at=(0, k.y0, 0), rot=(0, 90 if turn else 0, 0)):
        fn(k, k.d if turn else k.w, k.h, k.w if turn else k.d, col)


# ───────────────────────────── partitions ─────────────────────────────

_PIN_COLS = (C.coral_deep, C.teal, C.mustard, '#e9e6de')


def _pin(k: Kit, x, y, z, col=None) -> None:
    k.add('plastic', lathe([(0.0016, 0), (0.0022, 0.003), (0.0052, 0.0050), (0.0050, 0.0072), (0, 0.0084)], 9, sharp=50).rot(x=90), at=(x, y, z), color=col or k.choice(_PIN_COLS), crevice=0)


def _pinned(k: Kit, x, y, z, what: int, magnet=False) -> None:
    """One pinned thing on the plane z, its top edge at y. 0 memo, 1 chart, 2 note cluster, 3 postcard, 4 calendar, 5 lost poster."""
    tilt = k.r(-2.6, 2.6)
    fix = (lambda a, b: k.add('gloss', cyl(0.0085, 0.005, seg=14, bevel=0.0014, axis='z', caps='top'), at=(a, b, z + 0.003), color=C.coral_deep, crevice=0)) if magnet else (lambda a, b: _pin(k, a, b, z + 0.0008))
    if what in (0, 1):
        page(k, 0.21, 0.29, at=(x, y - 0.145, z + 0.0012), rot=(0, 0, tilt), style=3 if what == 0 else 1, title=('PLEASE STOP SHRINKING', 'WORK: SMALLER')[what], curl=0.010)
        fix(x + 0.004, y - 0.014)
    elif what == 2:
        for i in range(3):
            words = (('BUY', 'MILK'), ('CALL', 'BOB'), ('BOB', 'CALLED'))[i]
            sticky(k, 0.076, (x - 0.07 + i * 0.072 + k.r(-0.006, 0.006), y - 0.05 - (i % 2) * 0.056, z + 0.0012 + i * 0.0004), (0, 0, k.r(-7, 7)), STICKY[(i * 2) % 5], words, curl=0.12)
    elif what == 3:
        with k.frame(at=(x, y - 0.055, z + 0.0012), rot=(0, 0, tilt)):
            k.add('paper', rect(-0.078, -0.055, 0.078, 0.055), color='#f0ece2', cull=False, crevice=0.2)
            for yy, h_, c in ((0.0, 0.049, '#8fc3d6'), (-0.049, 0.049, '#e6cf9c')):
                k.add('paper', rect(-0.072, yy, 0.072, yy + h_), at=(0, 0, 0.0004), color=c, cull=False, crevice=0)
            k.add('paper', poly([(-0.02, 0.0), (0.004, 0.030), (0.028, 0.0)]), at=(0, 0, 0.0008), color='#6d8f7a', cull=False, crevice=0)
            write(k, 'GREETINGS FROM B2', 0.0075, INK, at=(0, -0.034, 0.0006), align='center', bold=0.15)
        fix(x, y - 0.007)
    elif what == 4:
        k.decal('calendar', 0.20, 0.24, at=(x, y - 0.12, z + 0.0012), rot=(0, 0, tilt * 0.4))
        k.add('metal', rod((x - 0.09, y, z + 0.003), (x + 0.09, y, z + 0.003), 0.0022, 6), color='#b9bec4')
        fix(x, y + 0.004)
    else:
        with k.frame(at=(x, y - 0.13, z + 0.0012), rot=(0, 0, tilt)):
            pw, ph = 0.19, 0.25
            k.add('paper', sheet_paper(pw, ph, curl=0.008), color='#ece6d4', cull=False, crevice=0.3)
            on = on_sheet(pw, ph, 0.008)
            put = lambda t, sz, yy, bold: ink(k, ribbon([p + (0, yy) for p in text(t, sz, align='center', small=1)[0]], sz * bold, caps=False).deform(on), INK)
            put('LOST', 0.030, 0.082, 0.20)
            ink(k, ribbon([p + (0, 0.036) for p in mark(0.062)], 0.004).deform(on), INK)
            put('ONE SENSE OF', 0.0095, -0.020, 0.14)
            put('PROPORTION', 0.0095, -0.037, 0.14)
            ink(k, ribbon([np.array([(-0.080 + i * 0.032, -0.075), (-0.080 + i * 0.032, -0.108)]) for i in (0, 2, 3, 5)], 0.0008, caps=False).deform(on), '#9a958a')
        fix(x, y - 0.018)


_PLACES = ('BOB', 'ALSO BOB', 'VACANT', 'VACANT, BUSY', 'QUIET ZONE', 'LOUD ZONE', 'HOT DESK (WARM)', 'DO NOT KNOCK', 'BOB (NEW)', 'TEAM TEAM')


def _name_plate(k: Kit, x, y, z, i: int) -> None:
    """Aluminium holder with an insert card; somebody corrects them by hand."""
    k.add('metal', prism(rrect(0.176, 0.046, 0.003, 2), 0.005, 0.0012, 1).drop('nz'), at=(x, y, z + 0.0020), color='#c3c8cd', uv='box', grain='x')
    k.add('paper', rect(-0.080, -0.0165, 0.080, 0.0165), at=(x, y, z + 0.0050), color='#eeebe1', cull=False, crevice=0)
    t = _PLACES[i % len(_PLACES)]
    write(k, t, min(0.0145, 0.140 / text(t, 1.0, small=1)[1]), INK, at=(x - 0.072, y - 0.0065, z + 0.0050), bold=0.17, small=1)


def _outlet(k: Kit, x, y, z, col='#d9d6cc') -> None:
    with k.frame(at=(x, y, z)):
        k.add('plastic', prism(rrect(0.085, 0.046, 0.004, 2), 0.004, 0.0012, 1).drop('nz'), at=(0, 0, 0.001), color=col, uv='box')
        for s in (-1, 1):
            k.add('plastic', poly(ellipse(0.028, 0.028, 16)), at=(s * 0.020, 0, 0.0034), color='#8f8c84', cull=False, crevice=0)
            for q in (-1, 1):
                k.add('plastic', poly(ellipse(0.0052, 0.0052, 7)), at=(s * 0.020 + q * 0.0065, 0, 0.0038), color='#0a0a0b', cull=False, crevice=0)


def _rail_thing(k: Kit, x, y, z, what: int, dz: float) -> None:
    """Something hooked into the tool rail of a partition (rail centre at y, wall plane z, at most dz deep). 0 letter pocket, 1 visitor badge
    on its lanyard, 2 pen cup, 3 headset, 4 clip board with the sign-out list."""
    if what in (1, 3) and dz < 0.0250:  # thin partitions: hooks and cloth flatten with the room there is
        with k.frame(at=(x, y, z), m3=np.diag([1.0, 1.0, dz / 0.0250])):
            return _rail_thing(k, 0, 0, 0, what, 1.0)
    with k.frame(at=(x, y, z)):
        if what == 0:
            w_, h_, t = 0.236, 0.175, min(0.022, dz)
            y0 = -h_ - 0.004
            c = '#d5d8da'
            k.add('paint', prism(rrect(w_, h_ + 0.030, 0.006, 2), 0.0016), at=(0, y0 + h_ / 2 + 0.014, 0.0012), color=c, uv='box')
            lip = round_poly([(-w_ / 2, 0), (w_ / 2, 0), (w_ / 2, h_ * 0.92), (w_ * 0.18, h_ * 0.62), (-w_ * 0.18, h_ * 0.62), (-w_ / 2, h_ * 0.92)], [0.006, 0.006, 0.010, 0.030, 0.030, 0.010], 4)
            k.add('paint', prism(lip, 0.0016, 0.0005, 1), at=(0, y0, t - 0.0010), color=c, uv='box')
            for sx in (-1, 1):
                k.add('paint', box(0.0016, h_ * 0.92, t - 0.001), at=(sx * (w_ / 2 - 0.0008), y0 + h_ * 0.46, t / 2), color=c)
            k.add('paint', box(w_ - 0.002, 0.0016, t - 0.001), at=(0, y0 + 0.0008, t / 2), color=c)
            for i, (dx, hh, cc, r_) in enumerate(((0.004, 0.215, '#e7e2d6', 0.6), (-0.008, 0.228, C.teal_deep, -1.4), (0.006, 0.205, '#efece3', 1.2))):
                k.add('paper', prism(rrect(0.206, hh, 0.001, 1), 0.0030 if i != 1 else 0.0022), at=(dx, y0 + 0.003 + hh / 2, 0.0050 + i * (t - 0.009) / 3), rot=(0, 0, r_), color=cc, uv='box')
            write(k, 'OUTBOX (FULL)', 0.0088, INK, at=(0, y0 + h_ * 0.30, t - 0.0001), align='center', bold=0.17)
        elif what == 1:
            k.add('metal', tube([(0, 0.004, 0.001), (0, 0.002, 0.012), (0, -0.006, 0.016), (0, -0.006, 0.020), (0, 0.004, 0.0205)], 0.0017, 6, smooth=4), color='#aeb4ba')
            yb_ = -0.235
            for s in (-1, 1):
                k.add('fabric', sweep(rrect(0.012, 0.0010), catmull([(s * 0.002, -0.004, 0.0185), (s * 0.022, -0.080, 0.0085), (s * 0.020, -0.150, 0.0060), (s * 0.004, yb_ + 0.008, 0.0055)], 3), up=(0, 0, 1)), color=C.coral_deep, cull=False)
            k.add('metal', box(0.013, 0.016, 0.004, 0.001, 1), at=(0, yb_ + 0.002, 0.0060), color='#b9bec4')
            with k.frame(at=(0, yb_ - 0.056, 0.0050), rot=(0, 0, 4)):
                k.add('paper', prism(rrect(0.070, 0.098, 0.004, 3), 0.0018), color='#f0eee7', uv='box')
                k.add('paper', rect(-0.035, 0.026, 0.035, 0.045), at=(0, 0, 0.0011), color=C.teal, cull=False, crevice=0)
                write(k, 'VISITOR', 0.0098, '#f0eee7', at=(0, 0.0305, 0.0011), align='center', bold=0.20)
                k.add('paper', rect(-0.016, -0.018, 0.016, 0.020), at=(0, 0, 0.0011), color='#c3cdd0', cull=False, crevice=0)
                k.add('paper', join([poly(ellipse(0.013, 0.015, 10)).move(0, 0.006, 0), poly([(-0.013, -0.018), (0.013, -0.018), (0.009, -0.006), (-0.009, -0.006)])]), at=(0, 0, 0.0015), color='#58646b', cull=False, crevice=0)
                write(k, 'DAY 412', 0.0068, INK, at=(0, -0.034, 0.0011), align='center', bold=0.17)
        elif what == 2:
            a = min(0.021, dz - 0.002)
            o = [(0.034 * math.cos(q * DEG), a * math.sin(q * DEG)) for q in np.linspace(0, 180, 10)]
            k.add('plastic', loft([[(px * f, py_, -(pz * f) * -1) for px, pz in o[::-1]] for py_, f in ((-0.078, 0.86), (-0.074, 0.92), (0.0, 1.0), (0.010, 1.0))], sharp=50, caps=False)._like(uv=None), at=(0, 0, 0.0015), color='#2a2d32', cull=False)
            k.add('plastic', loft([[(px * f, py_, pz * f) for px, pz in o] for py_, f in ((-0.074, 0.84), (0.010, 0.94))], sharp=50, caps=False)._like(uv=None), at=(0, 0, 0.0015), color='#17191c', cull=False)
            k.add('plastic', poly([(px * 0.86, pz * 0.86) for px, pz in o]).rot(x=90), at=(0, -0.0775, 0.0015), color='#2a2d32', cull=False)
            for i, (dx, c, kd, L, r_) in enumerate(((-0.017, C.coral_deep, 'marker', 0.130, 7), (-0.002, C.mustard, 'pencil', 0.150, -5), (0.014, C.navy, 'ball', 0.142, -11))):
                pen(k, (dx, -0.070 + L / 2, 0.0095), (0, 0, 90 + r_), c, length=L, kind_=kd)
        elif what == 3:
            k.add('metal', tube([(0, -0.002, 0.001), (0, -0.004, 0.012), (0, 0.004, 0.021)], 0.0024, 7, smooth=4), color='#aeb4ba')
            band = [(0.070 * math.sin(q * DEG), -0.074 + 0.078 * math.cos(q * DEG), 0.0125) for q in np.linspace(-104, 104, 13)]
            k.add('rubber', sweep(rrect(0.017, 0.0036, 0.0015, 1), band, up=(0, 0, 1)), color='#1d1f22')
            for s in (-1, 1):
                k.add('rubber', cyl(0.027, 0.012, seg=16, bevel=0.004, bseg=1, axis='x').scale(1, 1, 0.40), at=(s * 0.064, -0.104, 0.0125), color='#17181b')
                k.add('plastic', cyl(0.024, 0.006, seg=16, bevel=0.002, bseg=1, axis='x').scale(1, 1, 0.42), at=(s * 0.072, -0.104, 0.0125), color='#3a3e44')
            k.add('plastic', tube([(-0.075, -0.112, 0.014), (-0.070, -0.150, 0.016), (-0.040, -0.168, 0.018)], 0.0020, 6, smooth=5), color='#1d1f22')
            k.add('rubber', sphere(0.0062, 9, 6), at=(-0.038, -0.169, 0.018), color='#17181b')
        else:
            with k.frame(at=(0, -0.150, 0.0035), rot=(0, 0, -1.6)):
                k.add('walnut', prism(rrect(0.225, 0.315, 0.007, 3), 0.0032, 0.0010, 1), color=grey(1.25), uv='box', grain='y')
                page(k, 0.205, 0.285, at=(0, -0.008, 0.0024), style=2, title='WHO TOOK THE STAPLER')
                k.add('chrome', prism(rrect(0.095, 0.022, 0.006, 3), 0.0070, 0.0020, 1), at=(0, 0.142, 0.0060), color=C.steel, uv='box')


def _seam(k: Kit, w_, h_, r_, z, col, *, top_r=None, inset=0.016) -> None:
    """Double top-stitching parallel to the edge of an upholstered slab."""
    a, b = w_ / 2 - inset, h_ - 2 * inset
    tr = (top_r or r_) - inset
    o = round_poly([(-a, inset), (a, inset), (a, inset + b), (-a, inset + b)], [max(0.004, r_ - inset)] * 2 + [max(0.004, tr)] * 2, 6)
    ink(k, ribbon([np.array(o + o[:1])], 0.0030, caps=False), col, slot='felt', at=(0, 0, z), lift=0.0003)


def _tool(k: Kit, what: str, x, y, r, z) -> None:
    """Flat hand tool on two pins, its centre at (x, y), turned by r degrees."""
    st, dk_ = '#aeb4b8', '#2a2c2f'
    with k.frame(at=(x, y, z), rot=(0, 0, r)):
        if what.startswith('spanner'):
            L = float(what[7:]) / 1000
            q = L * 0.115
            head = [(q * math.cos(t * DEG), q * math.sin(t * DEG)) for t in np.linspace(62, 332, 13)] + [(q * 0.20, -q * 0.48), (-q * 0.30, 0.0 - q * 0.05), (q * 0.05, q * 0.55)]
            k.add('metal', prism(head, 0.0062, 0.0008, 1), at=(0, L / 2 - q, 0.0035), color=st, uv='box')
            k.add('metal', prism([(q * 0.9 * math.cos(t), q * 0.9 * math.sin(t)) for t in np.linspace(0, TAU, 16, endpoint=False)], 0.0072, 0.0008, 1, holes=[[(q * 0.52 * math.cos(t), q * 0.52 * math.sin(t)) for t in np.linspace(0, TAU, 6, endpoint=False)]]), at=(0, -L / 2 + q, 0.0040), color=st, uv='box')
            k.add('metal', box(q * 0.74, L - q * 3.0, 0.0044, 0.0012, 1), at=(0, 0, 0.0032), color=st, grain='y')
        elif what == 'hammer':
            k.add('oak', prism(round_poly([(-0.010, -0.150), (0.010, -0.150), (0.0125, -0.060), (0.0085, 0.030), (0.0080, 0.105), (-0.0080, 0.105), (-0.0085, 0.030), (-0.0125, -0.060)], 0.006, 2), 0.014, 0.004, 2), at=(0, 0, 0.0085), grain='y', uv='box', color=grey(0.95))
            k.add('metal', prism(round_poly([(-0.052, 0.098), (-0.052, 0.126), (-0.034, 0.124), (-0.018, 0.130), (0.020, 0.130), (0.056, 0.110), (0.055, 0.104), (0.020, 0.102), (-0.018, 0.100), (-0.034, 0.100)], [0.003, 0.003, 0.004, 0.004, 0.010, 0.001, 0.001, 0.010, 0.004, 0.004], 2), 0.017, 0.0020, 1), at=(0, 0, 0.0095), color='#7f868b', uv='box')
        elif what == 'saw':
            k.add('metal', prism([(-0.045, -0.050), (0.330, -0.018), (0.330, 0.020), (-0.045, 0.046)], 0.0014), at=(-0.10, 0, 0.0030), color='#b9bfc3', uv='box', grain='x')
            tooth = [np.array([(-0.140 + i * 0.0105, -0.0502 + i * 0.0105 * 0.0853), (-0.1348 + i * 0.0105, -0.0570 + i * 0.0105 * 0.0853), (-0.1295 + i * 0.0105, -0.0493 + i * 0.0105 * 0.0853)]) for i in range(34)]
            k.add('metal', join([poly(q) for q in tooth]), at=(0, 0, 0.0036), color='#8f969b', cull=False, crevice=0, uv='box')
            k.add('oak', prism(round_poly([(-0.232, -0.058), (-0.196, -0.066), (-0.150, -0.050), (-0.128, 0.030), (-0.140, 0.056), (-0.176, 0.058), (-0.226, 0.040), (-0.244, -0.010)], 0.012, 3), 0.016, 0.004, 2, holes=[round_poly([(-0.214, -0.034), (-0.186, -0.040), (-0.170, 0.024), (-0.206, 0.018)], 0.010, 3)]), at=(0, 0, 0.0090), uv='box', grain='y', color=lin('#c98a5a'))
        elif what == 'driver':
            k.add('plastic', lathe([(0, -0.105), (0.011, -0.103), (0.0135, -0.080), (0.0115, -0.030), (0.0135, -0.012), (0.008, -0.002), (0, 0)], 12, sharp=50), at=(0, 0, 0.0125), color='#d8402c')
            k.add('metal', cyl(0.0032, 0.120, seg=8, caps='none'), at=(0, 0.060, 0.0125), color=st)
            k.add('metal', box(0.0085, 0.014, 0.0022), at=(0, 0.124, 0.0125), color=st)


def _shadow_board(k: Kit, cx, y0, w_, h_, col: Color) -> None:
    """Steel panel with a painted outline for every tool, so that everybody sees at once what Bob has borrowed."""
    k.add('paint', prism(rrect(w_, h_, 0.008, 2), 0.004, 0.0012, 1), at=(cx, y0 + h_ / 2, 0.0050), color=col.shade(0.62), uv='box')
    y_ = '#d9a92a'
    f = min(1.0, h_ / 0.46, w_ / 0.72)
    with k.frame(at=(cx, y0 + h_ / 2, 0.0072)):
        for sx in (-1, 1):
            for sy in (-1, 1):
                with k.frame(at=(sx * (w_ / 2 - 0.016), sy * (h_ / 2 - 0.016), 0)):
                    hw.screw(k, 0.0045, 'hex', '#9aa0a6')
        items = (('hammer', -0.335, 0.010, 3), ('spanner190', -0.236, 0.030, 0), ('spanner165', -0.176, 0.042, 0), ('spanner140', -0.120, 0.054, 0), ('driver', -0.064, 0.000, 0), ('saw', 0.180, 0.100, 0))
        for i, (t, x, y, r) in enumerate(items):
            if abs(x * f) > w_ / 2 - 0.05:
                continue
            miss = i == 2
            # paint outline: a size larger than the tool
            if t == 'hammer':
                o = [(-0.018, -0.158), (0.018, -0.158), (0.019, 0.090), (0.064, 0.098), (0.064, 0.136), (-0.060, 0.136), (-0.060, 0.090), (-0.017, 0.090)]
            elif t == 'saw':
                o = [(-0.250, -0.070), (-0.150, -0.068), (0.238, -0.030), (0.238, 0.030), (-0.120, 0.064), (-0.235, 0.050), (-0.254, -0.010)]
            elif t == 'driver':
                o = [(-0.018, -0.112), (0.018, -0.112), (0.018, 0.004), (0.008, 0.014), (0.008, 0.138), (-0.008, 0.138), (-0.008, 0.014), (-0.018, 0.004)]
            else:
                L = float(t[7:]) / 1000
                o = [(-L * 0.13, -L / 2 - 0.006), (L * 0.13, -L / 2 - 0.006), (L * 0.13, -L * 0.30), (L * 0.075, -L * 0.24), (L * 0.075, L * 0.22), (L * 0.145, L * 0.30), (L * 0.145, L / 2 + 0.006), (-L * 0.145, L / 2 + 0.006), (-L * 0.145, L * 0.30), (-L * 0.075, L * 0.22), (-L * 0.075, -L * 0.24), (-L * 0.13, -L * 0.30)]
            with k.frame(at=(x * f, y * f, 0), rot=(0, 0, r)):
                k.add('paint', poly(round_poly([(a * f, b * f) for a, b in o], 0.007, 2)), at=(0, 0, 0.0004 + 0.00006 * i), color=y_, cull=False, crevice=0)
                if miss:
                    k.add('paint', poly(round_poly([(a * f * 0.80, b * f * 0.955) for a, b in o], 0.005, 2)), at=(0, 0, 0.0008), color=col.shade(0.62), cull=False, crevice=0)
            if not miss:
                _tool(k, t, x * f, y * f, r, 0.0016)
            for q in (-1, 1) if t != 'saw' else (-1, 0.2):
                k.add('metal', cyl(0.0026, 0.012, seg=7, axis='z', caps='top'), at=(x * f + q * (0.010 if t != 'saw' else 0.06), (y + (0.070 if t != 'saw' else 0.05)) * f, 0.0060), color='#c4c9ce', crevice=0)
        with k.frame(at=(-0.176 * f, -0.140 * f, 0.0004), rot=(0, 0, 3)):
            k.add('paper', rect(-0.052, -0.020, 0.052, 0.020), color='#efe9d6', cull=False, crevice=0)
            write(k, 'BORROWED.', 0.0098, '#a8321f', at=(0, 0.0035, 0.0002), align='center', hand=0.7, bold=0.16)
            write(k, 'BOB, 2016', 0.0078, INK, at=(0, -0.0125, 0.0002), align='center', hand=0.7, bold=0.15)
        # extension lead, wound up properly by somebody who has left the company
        lx, ly_ = 0.190 * f, -0.098 * f
        for i, r_ in enumerate((0.078, 0.071, 0.083, 0.066, 0.075)):
            k.add('rubber', torus(r_ * f, 0.0042, 30, 6).rot(x=90), at=(lx + (i % 3 - 1) * 0.002, ly_ - 0.003 * (i % 2), 0.0060 + 0.0042 * (i // 2)), color='#d9602b')
        k.add('metal', cyl(0.006, 0.020, seg=10, axis='z', caps='top', bevel=0.001), at=(lx, ly_ + 0.064 * f, 0.010), color='#c4c9ce')
        k.add('fabric', box(0.014, 0.034, 0.022, 0.003, 1), at=(lx + 0.052 * f, ly_ - 0.052 * f, 0.0100), rot=(0, 0, 45), color='#17181b')
        k.add('rubber', box(0.024, 0.046, 0.017, 0.005, 2), at=(lx + 0.020, ly_ - 0.030 * f, 0.0100), rot=(0, 0, 24), color='#1d1f22')
        for q in (-1, 1):
            k.add('metal', cyl(0.0022, 0.016, seg=6), at=(lx + 0.0095 + q * 0.0055, ly_ - 0.030 * f - 0.028, 0.0100), rot=(0, 0, 24), color='#d5d9dc')


@kind('cubicleWall', budget=22000)  # a run of nine modules; a single module has 1.7k to 7.4k
def cubicle_wall(k: Kit) -> None:
    """Partition along X, both faces finished, modules of about 1.5 m. 0 fabric tiles in aluminium with a tool rail that carries
    letter pockets, badges, headsets · 1 the same with a glass top · 2 1980s burlap, brown cap, wood-grain kick · 3 oak ribs with
    reeded glass, brass screws · 4 rounded felt screens, stitched, with a pocket, on flat steel feet · 5 workshop frame: perforated
    steel, shadow board with tools. `color` = fabric / felt / steel (3: back panel behind the ribs)."""
    w, h, d, v = k.w, k.h, k.d, k.v % 6
    k.gap = 0.03
    k.overflow[4] = k.overflow[5] = 0.012
    col = k.accent('#6f8290', C.teal_deep, '#a9714a', '#2f4a40', '#c9604a', '#59636b')
    n = max(1, round(w / 1.5))
    long_ = n > 3
    alu, dark = '#c3c8cd', '#23262a'
    post = min(0.036, w / 6)
    m = w / n
    with k.frame(at=(0, k.y0, 0)):
        if v == 4:  # free-standing felt slabs, zipped together
            for i in range(n):
                cx = -w / 2 + m * (i + 0.5)
                pw, ph = m - 0.010, h - 0.035
                t = d * 0.62
                c = col.shade((1.0, 0.72, 0.88, 0.60)[i % 4])
                hh = ph
                o = round_poly([(-pw / 2, 0), (pw / 2, 0), (pw / 2, hh), (-pw / 2, hh)], [0.03, 0.03, 0.14, 0.14], 7)
                k.add('felt', prism(o, t, min(0.010, t * 0.3), 3), at=(cx, 0.035, 0), color=c, uv='box', grain='x')
                for s, ry in ((1, 0), (-1, 180)):
                    with k.frame(at=(cx, 0.035, 0), rot=(0, ry, 0)):
                        gr = []  # routed V-grooves: a square seen in perspective, module after module
                        a, b = pw * 0.36, hh * 0.38
                        q = [(-a, hh / 2 - b * 0.55), (a, hh / 2 - b), (a, hh / 2 + b), (-a, hh / 2 + b * 0.55), (-a, hh / 2 - b * 0.55)] if i % 2 == 0 else None
                        gr = [np.array(q)] if q else [np.array([(-pw * 0.42, hh * (0.2 + 0.15 * j)), (pw * 0.42, hh * (0.2 + 0.15 * j))]) for j in range(5)]
                        ink(k, ribbon(gr, 0.007, caps=False), c.shade(0.42), slot='felt', at=(0, 0, t / 2 + 0.0002))
                        _seam(k, pw, hh, 0.03, t / 2, c.shade(0.55), top_r=0.14)
                        if (i + (s < 0)) % 2 == 0 and pw > 0.9:  # felt pocket with today's reading
                            px_, pw_, ph_ = pw * 0.135, 0.330, 0.250
                            for q, (dx, hh_, c_, r_) in enumerate(((0.03, 0.315, '#e9e4d6', 1.5), (-0.05, 0.300, C.navy, -2.4))):
                                with k.frame(at=(px_ + dx, 0.130 + hh_ / 2, t / 2 + 0.0024 + 0.0020 * q), rot=(0, 0, r_)):
                                    k.add('paper', prism(rrect(0.212, hh_, 0.002, 1), 0.0020), color=c_, uv='box')
                                    if q:
                                        ink(k, mark(0.052), C.mustard, 0.0066, at=(-0.050, hh_ * 0.30, 0.0011))
                                    else:
                                        write(k, 'QUIET', 0.026, C.coral_deep, at=(-0.090, hh_ * 0.35, 0.0011), bold=0.20, small=1)
                            k.add('felt', prism(round_poly([(-pw_ / 2, 0), (pw_ / 2, 0), (pw_ / 2, ph_ * 0.80), (-pw_ / 2, ph_)], [0.020, 0.020, 0.006, 0.006], 4), 0.0055, 0.0018, 1), at=(px_, 0.105, t / 2 + 0.0072), color=c.shade(0.70), uv='box')
                            st_ = np.array([(-pw_ / 2 + 0.009, ph_ - 0.016), (-pw_ / 2 + 0.009, 0.020), (-pw_ / 2 + 0.020, 0.009), (pw_ / 2 - 0.020, 0.009), (pw_ / 2 - 0.009, 0.020), (pw_ / 2 - 0.009, ph_ * 0.80 - 0.012)])
                            ink(k, ribbon([st_], 0.0022, caps=False), '#e6d3b0', slot='felt', at=(px_, 0.105, t / 2 + 0.0101))
                        if (i + (s > 0)) % 2 == 0 and i != 0:
                            _pinned(k, k.r(-pw * 0.2, pw * 0.2), hh * 0.86, t / 2 + 0.0006, k.ri(0, 5))
                for sx in (-1, 1):  # folded steel feet
                    x = cx + sx * pw * 0.36
                    k.add('paint', box(0.075, 0.005, d - 0.002, 0.0016, 1), at=(x, 0.0028, 0), color=dark)
                    for sz in (-1, 1):
                        k.add('paint', box(0.060, 0.075, 0.003, 0.0008, 1), at=(x, 0.040, sz * (t / 2 + 0.0016)), color=dark)
                        with k.frame(at=(x, 0.055, sz * (t / 2 + 0.0031)), rot=(0, 0 if sz > 0 else 180, 0)):
                            hw.bolts(k, [(-0.018, 0), (0.018, 0)], 0.0042, color='#8d939a')
                if i:
                    k.add('metal', box(0.0042, h * 0.82, 0.0035), at=(cx - m / 2, 0.035 + h * 0.43, 0), color='#9aa0a6')
                    k.add('metal', box(0.008, 0.026, 0.006, 0.0015, 1), at=(cx - m / 2, 0.035 + h * 0.80, t * 0.30), color='#c4c9ce')
            return
        foot = 0.018
        capt = 0.026
        glass = {1: min(0.42, h * 0.30), 3: min(0.46, h * 0.34)}.get(v, 0.0)
        wood = v == 3
        slot, fc = {0: ('metal', alu), 1: ('metal', alu), 2: ('plastic', '#4c3a2c'), 3: ('oak', '#ffffff'), 5: ('paint', col)}[v]
        # posts, cap, feet
        for i in range(n + 1):
            x = float(np.clip(-w / 2 + i * m, -w / 2 + post / 2, w / 2 - post / 2))
            if v == 2:
                k.add('plastic', prism(rrect(post, d, min(post, d) * 0.42, 4), h - capt * 0.5 - foot, 0).rot(x=90), at=(x, foot + (h - capt * 0.5 - foot) / 2, 0), color=fc, uv='box')
            elif v == 5:
                k.add('paint', box(post, h - capt - foot, d, 0.003, 2), at=(x, foot + (h - capt - foot) / 2, 0), color=fc, grain='y')
            else:
                k.add(slot, box(post, h - capt - foot, d, 0.0035 if not wood else 0.002, 2), at=(x, foot + (h - capt - foot) / 2, 0), color=fc, grain='y')
                if not wood:  # slot for hanging shelves
                    for s in (-1, 1):
                        k.add('plastic', plane(0.0065, h - capt - foot - 0.12).rot(y=0 if s > 0 else 180), at=(x, foot + (h - capt - foot) / 2, s * (d / 2 + 0.0004)), color='#101214', cull=False, crevice=0, uv='box')
            with k.frame(at=(x, 0, 0)):
                hw.glide(k, 0.017, 0.010, stem=foot - 0.008)
        if v == 2:
            pr = [(d / 2 * math.cos(a * DEG) , 0.004 + 0.026 * math.sin(a * DEG)) for a in np.linspace(0, 180, 9)] + [(-d / 2, 0), (d / 2, 0)]
            k.add('plastic', prism(pr, w).rot(y=90), at=(0, h - 0.030, 0), color=fc, uv='box')
        elif v == 5:
            k.add('paint', box(w, capt, d, 0.003, 2), at=(0, h - capt / 2, 0), color=fc, grain='x')
        else:
            k.add(slot, box(w, capt, d, 0.004 if not wood else 0.0025, 2), at=(0, h - capt / 2, 0), color=fc, grain='x')
        kick = min(0.11, h * 0.1)
        y0, y1 = foot + kick, h - capt
        for i in range(n):
            cx = -w / 2 + m * (i + 0.5)
            tw = m - post - 0.0015
            # base raceway
            if v == 2:
                k.add('walnut', box(tw, kick - 0.004, d * 0.80, 0.002, 1), at=(cx, foot + kick / 2, 0), grain='x', color=grey(1.15))
            elif v == 5:
                k.add('paint', box(tw, kick, d * 0.5), at=(cx, foot + kick / 2, 0), color=col.shade(0.72))
            else:
                k.add('paint' if not wood else 'oak', box(tw, kick - 0.004, d * 0.84, 0.002, 1), at=(cx, foot + kick / 2 - 0.002, 0), color='#3b4046' if not wood else grey(0.86), grain='x')
            for s, ry in ((1, 0), (-1, 180)):
                if (i + (s > 0)) % 3 == 0:
                    with k.frame(rot=(0, ry, 0)):
                        _outlet(k, s * cx + tw * 0.26, foot + kick / 2, d * (0.42 if v != 5 else 0.25) - 0.0004, '#d9d6cc' if v != 2 else '#b9a27e')
            yb, yt = y0, y1 - (glass + 0.018 if glass else 0)
            H = yt - yb
            if v in (0, 1, 2):
                rows = [(0.0, 1.0)] if H < 0.62 else ([(0, 0.40), (0.40, 1.0)] if v != 2 else [(0, 1.0)])
                for r, (a, b) in enumerate(rows):
                    hh = H * (b - a) - (0.006 if r < len(rows) - 1 else 0.002)
                    y = yb + H * a + hh / 2 + 0.001
                    c = col.shade(0.70 if r == 0 and len(rows) > 1 else 1.0)
                    if v == 2:  # three tack-board pads side by side, sewn edges
                        for q in range(3):
                            k.add('fabric', prism(rrect(tw / 3 - 0.004, hh, 0.014, 3), d * 0.66, min(0.014, d * 0.2), 2 if long_ else 3), at=(cx + (q - 1) * tw / 3, y, 0), color=c.shade((1.0, 0.94, 1.03)[(q + i) % 3]), uv='box', grain='x', uvo=(0.31 * i + 0.1 * q, 0.17))
                        k.add('plastic', box(tw, hh, d * 0.40), at=(cx, y, 0), color='#241a12')
                        continue
                    cork = r and n > 1 and i % 4 == 1  # some modules carry a cork board
                    if r and i % 4 == 3:
                        c = col.shade(0.62)  # every fourth upper tile is a tone darker
                    k.add('cork' if cork else 'fabric', prism(rrect(tw - 0.004, hh, 0.006, 2), d * 0.60, 0.0065 if not cork else 0.003, 2 if long_ else 3), at=(cx, y, 0), color=c if not cork else grey(1.0), uv='box', grain='x', uvo=(0.31 * i, 0.17 * r))
                    if cork:
                        for s, ry in ((1, 0), (-1, 180)):
                            with k.frame(at=(cx, y, 0), rot=(0, ry, 0)):
                                k.add('metal', prism(rrect(tw - 0.004, hh, 0.005, 1), 0.006, 0.001, 1, holes=[rrect(tw - 0.036, hh - 0.032, 0.003, 1)]).drop('nz'), at=(0, 0, d * 0.30 + 0.0005), color=alu, uv='box')
                    if r:  # extruded tool rail between the tiles: two lips and a dark groove
                        yr = y - hh / 2 - 0.003
                        for s, ry in ((1, 0), (-1, 180)):
                            with k.frame(at=(cx, yr, 0), rot=(0, ry, 0)):
                                k.add('metal', prism([(-zz, yy) for zz, yy in ((d * 0.20, -0.016), (d * 0.30 + 0.0055, -0.016), (d * 0.30 + 0.0070, -0.013), (d * 0.30 + 0.0070, -0.006), (d * 0.30 + 0.0020, -0.0045), (d * 0.30 + 0.0020, 0.0045), (d * 0.30 + 0.0070, 0.006), (d * 0.30 + 0.0070, 0.013), (d * 0.30 + 0.0055, 0.016), (d * 0.20, 0.016))], tw).rot(y=90).drop('px nx nz'), color=alu, grain='x', uv='box')
                                k.add('plastic', rect(-tw / 2, -0.0042, tw / 2, 0.0042), at=(0, 0, d * 0.30 + 0.0022), color='#1b1d20', cull=False, crevice=0)
                zf = d * (0.30 if v != 2 else 0.33)
            elif wood:
                k.add('paint', box(tw, H, 0.010), at=(cx, yb + H / 2, 0), color=col)
                rib = max(6, round(tw / 0.052))
                pitch = tw / rib
                rr, seg = pitch * 0.36, 3 if long_ else 5
                pr = [(rr * math.cos(a * DEG), rr * 0.80 * math.sin(a * DEG)) for a in np.linspace(180, 0, seg + 1)]
                for s, ry in ((1, 0), (-1, 180)):
                    gs = []
                    for j in range(rib):
                        x = -tw / 2 + pitch * (j + 0.5)
                        P = [[(x + a, yb if q == 0 else yt, d * 0.40 - rr * 0.80 + b) for a, b in pr] for q in (0, 1)]
                        gs.append(sheet(P, sharp=80, grain='rows'))
                        if j % 6 == 5:
                            k.add('oak', join(gs), rot=(0, ry, 0), at=(cx, 0, 0), color=grey(k.r(0.88, 1.08)), cull=False)
                            gs = []
                    if gs:
                        k.add('oak', join(gs), rot=(0, ry, 0), at=(cx, 0, 0), color=grey(k.r(0.9, 1.05)), cull=False)
                zf = d * 0.40
                for sx in (-1, 1):
                    for s, ry in ((1, 0), (-1, 180)):
                        for yy in (yb + 0.05, yt - 0.02):
                            with k.frame(at=(cx + sx * (tw / 2 + post * 0.45), yy, s * (d / 2 + 0.0002)), rot=(0, ry, 0)):
                                if sx > 0 or i == 0:
                                    k.add('brass', lathe([(0.0062, 0), (0.0056, 0.0014), (0, 0.0020)], 12, sharp=60).rot(x=90))
                                    k.add('brass', rect(-0.005, -0.0007, 0.005, 0.0007), at=(0, 0, 0.0022), rot=(0, 0, k.r(0, 180)), color='#5a4a2a', cull=False, crevice=0)
            else:
                low = H * 0.42
                k.add('paint', prism(rrect(tw, low - 0.004, 0.004, 2), 0.003, 0.0008, 1), at=(cx, yb + low / 2, 0), color=col.shade(0.8), uv='box')
                k.add('paint', box(tw, 0.026, d * 0.5, 0.002, 1), at=(cx, yb + low + 0.011, 0), color=col)
                for s, ry in ((1, 0), (-1, 180)):
                    k.add('perf', plane(tw, H - low - 0.026).rot(y=ry), at=(cx, yb + low + 0.024 + (H - low - 0.026) / 2, s * 0.0015), color=col, cull=False, uv='box', crevice=0)
                    with k.frame(at=(cx, 0, 0), rot=(0, ry, 0)):
                        for q in (-1, 1):  # pressed cross
                            ink(k, [np.array([(-q * (tw / 2 - 0.02), yb + 0.02), (q * (tw / 2 - 0.02), yb + low - 0.03)])], col.shade(0.62), 0.010, at=(0, 0, 0.0018 + 0.00015 * (q > 0)), slot='paint')
                        if (i + (s < 0)) % (4 if long_ else 2) == 0 and tw > 0.7 and H - low > 0.36:
                            bw_, bh_ = min(tw - 0.10, 0.86), min(H - low - 0.10, 0.50)
                            _shadow_board(k, 0.0, yb + low + 0.024 + (H - low - 0.026 - bh_) / 2, bw_, bh_, col)
                        if (i + (s > 0)) % 2:
                            k.add('paper', rect(-0.12, 0, 0.12, 0.09), at=(tw * 0.22, yb + low * 0.42, 0.0024), color='#e3c040', cull=False, crevice=0)
                            a, b = (('KEEP CLEAR', 'OF OPINIONS'), ('HARD HATS', 'SOFT SKILLS'), ('NO ENTRY', 'EXCEPT LATE'))[i % 3]
                            write(k, a, 0.019, INK, at=(tw * 0.22, yb + low * 0.42 + 0.052, 0.0028), align='center', bold=0.19, small=1)
                            write(k, b, 0.012, INK, at=(tw * 0.22, yb + low * 0.42 + 0.018, 0.0028), align='center', bold=0.18, small=1)
                zf = 0.002
            if glass:
                yg = yt + 0.018
                k.add(slot, box(tw, 0.018, d * 0.86, 0.002, 1), at=(cx, yt + 0.009, 0), color=fc, grain='x')
                gh = y1 - yg
                if v == 1:
                    k.add('clear', box(tw, gh + 0.006, 0.006).drop('ny py'), at=(cx, yg + gh / 2, 0), color=(0.075, 0.105, 0.10), cull=False, crevice=0)
                    k.add('frost', rect(-tw / 2, -gh * 0.5, tw / 2, -gh * 0.18), at=(cx, yg + gh / 2, 0.0036), color=(0.75, 0.80, 0.80), cull=False, crevice=0)  # etched band
                else:  # fluted glass: shallow waves
                    nf = max(8, round(tw / (0.034 if long_ else 0.026)))
                    m_ = 3 if long_ else 4  # facets per flute; the cusps between the flutes stay sharp and carry the shadow line
                    pf = tw / nf
                    xs = [(-tw / 2 + pf * (j + q / m_), 0.0058 * (1 - (2 * q / m_ - 1) ** 2), 1 - (2 * q / m_ - 1) ** 2) for j in range(nf) for q in range(m_)] + [(tw / 2, 0.0, 0.0)]
                    P = [[(x, yy, zz - 0.002) for x, zz, _ in xs] for yy in (yg - 0.002, y1 + 0.002)]
                    tone_ = lambda p_, n_: 0.62 + 0.46 * np.clip((p_[:, 2] + 0.002) / 0.0058, 0, 1) ** 0.6
                    k.add('frost', sheet(P, sharp=36), at=(cx, 0, 0), color=(0.62, 0.70, 0.66), cull=False, crevice=0, vcol=tone_)
            # name plates, a wooden rail on the 1980s panels, what people pin to it
            if v == 2:
                for s, ry in ((1, 0), (-1, 180)):
                    k.add('walnut', box(tw, 0.052, 0.009, 0.003, 2).drop('nz'), at=(cx, yb + H * 0.52, s * (d * 0.33 + 0.0035)), rot=(0, ry, 0), grain='x', color=grey(1.1))
                    zr = d * 0.33 + 0.0080
                    with k.frame(at=(cx, yb + H * 0.52, 0), rot=(0, ry, 0)):
                        for q in range(5 if n <= 2 else 0):  # brass cup hooks in the rail, most of them unemployed
                            x = tw * (-0.40 + 0.20 * q)
                            k.add('brass', cyl(0.0058, 0.0014, seg=12, axis='z', caps='top'), at=(x, 0.006, zr))
                            k.add('brass', tube([(x, 0.006, zr), (x, 0.004, zr + 0.0060), (x, -0.006, zr + 0.0095), (x, -0.012, zr + 0.0070), (x, -0.012, zr + 0.0030)], 0.0014, 6, smooth=4, caps='round'))
                    if k.r() < (1.0 if n == 1 else 0.6 if not long_ else 0.25):
                        with k.frame(at=(cx, yb + H * 0.52 - 0.012, 0), rot=(0, ry, 0)):
                            _rail_thing(k, tw * 0.20 * k.ri(-1, 1), 0.0, zr, 4 if s > 0 else 1, d / 2 + 0.010 - zr)
            if v in (0, 1, 2) and (i % 2 == 0 or not long_):
                for s, ry in ((1, 0), (-1, 180)):
                    with k.frame(at=(cx, 0, 0), rot=(0, ry, 0)):
                        _name_plate(k, tw / 2 - 0.115, yt - 0.055, zf, i * 2 + (s < 0) + (0, 1, 4)[v] + (2 if n < 3 else 0))
            if v in (0, 1) and len(rows) > 1:
                yr = yb + H * 0.40
                for s, ry in ((1, 0), (-1, 180)):
                    if k.r() < (1.0 if n == 1 else 0.66 if not long_ else 0.40):
                        with k.frame(at=(cx, 0, 0), rot=(0, ry, 0)):
                            q = k.ri(0, 4) if not long_ else k.choice((0, 1, 1, 3))  # long runs: shapes that tell from afar, no fine print
                            dz = d / 2 + 0.010 - zf - 0.007
                            _rail_thing(k, k.r(0.02, 0.24) * tw, yr, zf + 0.0068, q, dz)
                            if n <= 2 or not long_ and k.r() < 0.4:
                                _rail_thing(k, -k.r(0.16, 0.36) * tw, yr, zf + 0.0068, (q + k.ri(1, 4)) % 5, dz)
            for s, ry in ((1, 0), (-1, 180)):
                if wood or v == 5:
                    continue
                if k.r() < (0.95 if n == 1 else 0.62 if not long_ else 0.34):
                    with k.frame(at=(cx, 0, 0), rot=(0, ry, 0)):
                        a = k.r(-tw * 0.32, -tw * 0.05)
                        first = k.ri(0, 5)
                        _pinned(k, a, yt - H * 0.06 - 0.02, zf + 0.0004, first)
                        if k.r() < (0.7 if not long_ else 0.35):
                            _pinned(k, a + 0.29, yt - H * 0.10 - 0.02, zf + 0.0004, (first + k.ri(1, 4)) % 6)


# ───────────────────────────── bookcases ─────────────────────────────

_TITLES = ('AGILE YOGA', 'SYNERGY FOR ONE', '1001 QUICK LOSSES', 'THE SMALL PRINT', 'MEETINGS: A TRAGEDY', 'HOW TO SAY MAYBE', 'LEAN ELEPHANTS', 'NOTHING, VOL. 2', 'BIG THINGS, FAR AWAY',
           'THE VANISHING POINT', 'COST OF FREE LUNCH', 'YES, BUT BIGGER', 'DEPTH FOR BEGINNERS', 'BLUE SKY, GREY CARPET', 'A BRIEF HISTORY OF LATER', 'THE LONG CORRIDOR', 'PLAN B TO Z', 'CLOSER THAN IT LOOKS', 'OPEN PLAN, CLOSED DOORS',
           'STAIRS: AN OUTLOOK', 'WHO WATCHES THE SLIDES', 'SMALLER', 'ON HOLD: MEMOIRS', 'TWELVE ANGRY EMAILS', 'THE BIG PICTURE (POCKET ED.)', 'EXIT INTERVIEWS')
_PAL = {
    'office': ('#2d4760', '#9c3f30', '#d8cfb9', '#35594e', '#bf8f3c', '#1f2733', '#ddd6c6', '#b9603f', '#54788c', '#d2cab8', '#2c5f5e', '#a89f90', '#6e2f33', '#55606c', '#b3a88f', '#dcd5c5', '#2a2d31', '#c9bfa9'),
    'loft': ('#8a3f2a', '#d8cfb9', '#3f4a35', '#bd8238', '#1d1e21', '#e0d9c8', '#5a6d74', '#a8502f', '#d5cdbc', '#2f3e4e', '#b0a084', '#dad2c2', '#6b3a2c', '#c7bda8'),
    'library': ('#5a1f1c', '#23392c', '#1d2a44', '#6b4423', '#3b2a20', '#7a2f27', '#2f4a40', '#74603a', '#40252b', '#273240', '#59432c', '#6a1f24'),
    'design': ('#ddd7c9', '#d9487a', '#2f4f9e', '#dd8f3c', '#1d1e21', '#86bfa6', '#d9d2c3', '#c4bcab', '#c8402f', '#dcb340', '#4a5a8a', '#d5cdbc'),
    'records': ('#c9b78e', '#9a5a3a', '#d9cfb4', '#7c7a5a', '#b88a4a', '#5a5145', '#c4b79a', '#8a4a30'),
}
_GOOD = (0, 2, 3, 4, 7, 8, 10, 11, 12, 14)  # atlas spines whose print fits; no purple, no lime: they shout on every shelf


def _title(k: Kit) -> str:
    """A book nobody has seen on this shelf yet."""
    seen = k.__dict__.setdefault('_titles_seen', [])
    seen.append(k.choice([t for t in _TITLES if t not in seen[-16:]]))
    return seen[-1]


def _book(k: Kit, x, y, zf, bw, bh, bd, cov, deco, *, lean=0.0, lib=False, seg=3, title=None, left=False, right=False, plain=False) -> None:
    """One book, bottom-left corner of its spine at (x, y), spine toward +Z. lean > 0 tips its head to −X."""
    c = lin(cov)
    slot = 'leather' if lib else 'paper'
    with k.frame(at=(x, y, zf), rot=(0, 0, lean)):
        b = min(0.0045, bw * 0.16)
        t = 0.0026
        P = [[(bw * j / seg, yy, -b * (2 * j / seg - 1) ** 2) for j in range(seg + 1)] for yy in (0, bh)]
        g = sheet(P, sharp=80)
        if deco >= 100:
            u = np.array([(j / seg, r) for r in (0, 1) for j in range(seg + 1)])
            g = g._like(uv=u[g.lv])
            k.add(f'atlas:book{deco - 100}', g, uv='keep', cull=False, crevice=0.5)
        else:
            k.add(slot, g._like(uv=None), color=c, uv='box', cull=False, crevice=0.5)
        # head: boards and page block
        k.add('paper', rect(t, 0, bw - t, bd - 0.0035).rot(x=-90), at=(0, bh - 0.0035, -0.002), color='#ded5bf', cull=False, crevice=0.4)
        if not plain:
            for a in (0.0, bw - t):
                k.add(slot, rect(a, 0, a + t, bd).rot(x=-90), at=(0, bh, -b * 0.6), color=c.shade(0.9), cull=False, crevice=0.3)
            k.add(slot, rect(t, 0, bw - t, 0.0022).rot(x=-90), at=(0, bh, -b * 0.7), color=c.shade(0.85), cull=False, crevice=0.3)
        # boards and fore-edge on every book: a taller neighbour or an open back shows them, elsewhere the kit culls them
        L_ = bd - b * 0.5
        k.add(slot, rect(0, 0, L_, bh).rot(y=-90), at=(0, 0, -bd - b * 0.5), color=c, cull=not (left or lean < 0), crevice=0.6)
        k.add(slot, rect(0, 0, L_, bh).rot(y=90), at=(bw, 0, -b), color=c, cull=not lean > 0, crevice=0.6)
        k.add('paper', rect(t - bw, 0, -t, bh - 0.0035).rot(y=180), at=(0, 0, -bd + 0.0015), color='#d3c9b2', crevice=0.5)
        for a in (0.0, bw - t):
            k.add(slot, rect(-a - t, 0, -a, bh).rot(y=180), at=(0, 0, -bd - b * 0.5), color=c.shade(0.9), crevice=0.3)
        if lean:  # underside of a tipped book
            k.add(slot, rect(0, -bd, bw, 0).rot(x=90), at=(0, 0, -b), color=c.shade(0.8), cull=False, crevice=0.6)
        if deco >= 100:
            return
        gold = '#c9a25a' if lib or c.rgb[1] < 0.12 else INK
        gs = 'brass' if gold != INK else 'plastic'
        nx = np.linspace(0, bw, seg + 1)  # ink shares the facets of the rounded spine
        nz = -b * (2 * nx / bw - 1) ** 2
        zz = lambda q: slice_at(q, 'x', nx[1:-1]).deform(lambda p: np.stack([p[:, 0], p[:, 1], p[:, 2] + np.interp(p[:, 0], nx, nz)], 1))
        band = lambda y0, hh: Geo([(nx[j], y0 + r * hh, nz[j]) for r in (0, 1) for j in range(seg + 1)], [(j, j + 1, seg + j + 2, seg + j + 1) for j in range(seg)], sharp=80)
        if deco == 0:  # bands, and raised-looking label
            for f in ((0.08, 0.11, 0.88, 0.91) if not lib else (0.10, 0.27, 0.72, 0.90)):
                k.add(gs, band(bh * f, 0.0016), at=(0, 0, 0.0004), color=gold if gs != 'brass' else WHITE, cull=False, crevice=0)
            if lib:
                k.add('leather', band(bh * 0.745, bh * 0.135), at=(0, 0, 0.0004), color=('#7a2420', '#1f3a2c', '#1c1a1a')[int(bh * 1e4) % 3], cull=False, crevice=0)
        elif deco == 1:  # paper label
            k.add('paper', band(bh * 0.62, bh * 0.22), at=(0, 0, 0.0004), color='#ece4cf', cull=False, crevice=0)
            for j in range(3):
                k.add('plastic', zz(rect(bw * 0.22, bh * (0.68 + j * 0.045), bw * 0.78, bh * (0.68 + j * 0.045) + 0.0014)), at=(0, 0, 0.0008), color=INK, cull=False, crevice=0)
        elif deco == 2:  # stripe of a series
            k.add('paper', band(bh * 0.80, bh * 0.10), at=(0, 0, 0.0004), color='#e9e3d3' if c.rgb[1] < 0.3 else '#a63d2c', cull=False, crevice=0)
        if title:
            s = min(0.012, bw * 0.42, bh * (0.60 if deco != 1 else 0.50) / text(title, 1.0, track=0.24, small=1)[1])
            col = '#d8b46a' if lib else ('#f2ecdc' if c.rgb[1] < 0.28 else INK)
            write(k, title, s, col, at=(bw / 2 - s * 0.42, bh * (0.50 if deco != 1 else 0.33), 0.0004), rot=(0, 0, -90), align='center', bold=0.15, track=0.24, small=1, slot='plastic')


def _binder(k: Kit, w, h, d, at, idx) -> None:
    """The shared lever-arch file with its open back: two boards, paper, darkness (only open cases keep it)."""
    binder(k, w, h, d, at, idx)
    b, tint = 0.0024, BINDERS[idx % 4]
    with k.frame(at=(at[0], at[1], at[2] - d / 2)):
        for x in (-w / 2, w / 2 - b):
            k.add('plastic', rect(-x - b, 0, -x, h).rot(y=180), color=lin(tint).shade(0.85), crevice=0.3)
        for s in (-1, 1):  # inner sides of the boards
            k.add('plastic', rect(-0.014, 0, 0.0, h).rot(y=-90 * s), at=(s * (w / 2 - b), 0, 0.014 if s > 0 else 0.0), color=lin(tint).shade(0.6), crevice=0.3)
        k.add('plastic', rect(-w / 2 + b, 0, w / 2 - b, h - 0.004).rot(y=180), at=(0, 0, 0.014), color='#101113', crevice=0)
        k.add('paper', rect(-w * 0.10, 0.002, w / 2 - b, h - 0.018).rot(y=180), at=(0, 0, 0.0125), color='#d3ccba', crevice=0.5)


def _row_of_books(k: Kit, x, x1, y, zf, hmax, dmax, theme, *, lite=0, lean_p=0.55) -> float:
    """A run of books; ends in a few that lean. Returns the new x."""
    lib = theme == 'library'
    pal = _PAL[theme]
    x0, last_h = x, 0.0
    series = None
    first = True
    while x < x1 - 0.022:
        if series and series[0] > 0:
            n, bw, bh, bd, cov, deco = series
            series = (n - 1, bw, bh, bd, cov, deco)
            title = None
        else:
            series = None
            bw = k.r(0.017, 0.046) if not lib else k.r(0.026, 0.052)
            bh = min(hmax, k.r(0.17, 0.27) if not lib else k.r(0.20, 0.285))
            if theme in ('design', 'loft'):
                bh = min(hmax, k.r(0.20, 0.31))
                bw = k.r(0.010, 0.040)
            bd = min(dmax, bh * k.r(0.68, 0.80))
            cov = k.choice(pal)
            r = k.r()
            deco = 100 + k.choice(_GOOD) if theme in ('office', 'records') and r < 0.26 else k.choice((0, 0, 1, 2, 3, 3))
            title = _title(k) if deco < 100 and bw > 0.020 and k.r() < (0.42, 0.16, 0.05)[lite] else None
            if lite == 2:  # a wall of books: mass, not detail
                bw, deco = bw * 1.12, deco if k.r() < 0.45 else 3
            if deco < 100 and k.r() < (0.42 if lib else (0.13, 0.17, 0.22)[lite]):
                series = (k.ri(3, 9), bw, bh, bd, cov, deco)
        if x + bw > x1:
            break
        _book(k, x, y, zf - k.r(0.0, 0.010), bw, bh, bd, cov, deco, lib=lib, seg=2 if lite else 3, title=title, left=first, right=bh > 0, plain=lite == 2)
        x += bw + 0.0005
        last_h = bh
        first = False
        if x - x0 > 0.16 and k.r() < 0.06:
            break
    # leaners
    if last_h and k.r() < lean_p:
        a = k.r(7, 17)
        for _ in range(k.ri(1, 3)):
            bw, bh = k.r(0.018, 0.034), min(hmax * 0.97, k.r(0.18, 0.25))
            off = bh * math.sin(a * DEG) if _ == 0 else 0
            X = x + min(off, last_h * math.tan(a * DEG)) if _ == 0 else x
            if X + bw / math.cos(a * DEG) + 0.01 > x1:
                break
            _book(k, X, y, zf - k.r(0.0, 0.012), bw, bh, min(dmax, bh * 0.74), k.choice(pal), k.choice((0, 1, 2, 3)), lean=a, lib=lib, seg=2 if lite else 3)
            x = X + bw / math.cos(a * DEG) + 0.0006
    return x


def _lying_books(k: Kit, x, y, zf, hmax, dmax, theme, lite=0) -> tuple[float, float]:
    """Books stacked flat, spines to the front. Returns (width, height)."""
    pal = _PAL[theme]
    W = k.r(0.20, 0.27)
    yy = 0.0
    n = k.ri(2, 5)
    for i in range(n):
        t = k.r(0.016, 0.034)
        if yy + t > hmax * 0.62:
            break
        ww, dd = W * k.r(0.86, 1.0), min(dmax, 0.19) * k.r(0.88, 1.0)
        c = lin(k.choice(pal))
        with k.frame(at=(x + W / 2, y + yy, zf - dd / 2), rot=(0, k.r(-7, 7), 0)):
            for q in (0.0012, t - 0.0012):
                k.add('paper', box(ww, 0.0024, dd).drop('ny' if q < 0.002 and i == 0 else ''), at=(0, q, 0), color=c, crevice=0.7)
            k.add('paper', box(ww - 0.006, t - 0.004, dd - 0.006).drop('py ny'), at=(0, t / 2, -0.002), color='#ddd4be')
            P = [[(xx, t * j / 3, dd / 2 - 0.0012 + 0.0035 * (1 - (2 * j / 3 - 1) ** 2)) for xx in (-ww / 2, ww / 2)] for j in range(4)]
            k.add('paper', sheet(P, sharp=80), color=c, cull=False)
            if k.r() < (0.7, 0.45, 0.15)[lite]:
                ti = _title(k)
                s = min(t * 0.42, ww * 0.62 / text(ti, 1.0)[1])
                write(k, ti, s, '#f2ecdc' if c.rgb[1] < 0.28 else INK, at=(-ww * 0.38, t / 2 - s / 2, dd / 2 + 0.0024), bold=0.15, small=1)
        yy += t
    return W, yy


def _shelf_object(k: Kit, x, y, zc, hmax, dmax, what: str) -> float:
    """A thing between the books, its left side at x. Returns its width."""
    with k.frame(at=(x, y, zc)):
        if what == 'vase':
            r, h_ = k.r(0.036, 0.052), min(hmax * 0.80, k.r(0.16, 0.24))
            c = k.choice(('#c56e4c', '#e7e2d8', '#2f5f5b', '#d9a441', '#26364d'))
            f = k.choice(((0.62, 1.0, 0.86, 0.34, 0.42), (0.50, 0.72, 1.0, 0.52, 0.36), (0.9, 1.0, 0.92, 0.70, 0.30)))
            pts = catmull([(r * 0.55, 0), (r * f[0], h_ * 0.06), (r * f[1], h_ * 0.34), (r * f[2], h_ * 0.62), (r * f[3], h_ * 0.86), (r * f[4], h_)], 2)
            pr = [(0, 0.0005)] + [tuple(p) for p in pts] + [(r * f[4] - 0.004, h_ - 0.001), (r * f[4] - 0.006, h_ * 0.86)]
            k.add('gloss', lathe(pr, 20, sharp=60), at=(r + 0.008, 0, 0), color=c)
            k.add('plastic', disc(r * f[4], 12), at=(r + 0.008, h_ * 0.90, 0), color='#0d0b0a', cull=False, crevice=0)
            return 2 * r + 0.016
        if what == 'frame':
            fw, fh = 0.15, min(hmax * 0.86, 0.20)
            with k.frame(at=(fw / 2 + 0.01, fh / 2 + 0.002, dmax * 0.18), rot=(-9, k.r(-14, 14), 0)):
                k.add('walnut', prism(rrect(fw, fh, 0.001, 1), 0.014, 0.0014, 1, holes=[rrect(fw - 0.024, fh - 0.024, 0.0005, 1)]), color=grey(0.95), uv='box', grain='y')
                k.add('paper', rect(-fw / 2 + 0.011, -fh / 2 + 0.011, fw / 2 - 0.011, fh / 2 - 0.011), at=(0, 0, 0.001), color='#eee9dd', cull=False, crevice=0.3)
                k.decal(k.choice(('art0', 'art1', 'art2', 'art3')), fw - 0.052, fh - 0.052, at=(0, 0, 0.0014))
                k.add('cardboard', rect(-fw / 2 + 0.003, -fh / 2 + 0.003, fw / 2 - 0.003, fh / 2 - 0.003).flip(), at=(0, 0, -0.0072), cull=False)
            return fw + 0.02
        if what == 'cup':  # trophy for participation in the meeting about trophies
            s = min(1.0, hmax * 0.9 / 0.215)
            X = 0.055
            k.add('stone', box(0.064 * s, 0.034 * s, 0.064 * s, 0.002, 1), at=(X, 0.017 * s, 0), color='#2a2a2c')
            pr = [(0.0, 0.034), (0.022, 0.034), (0.022, 0.038), (0.008, 0.048), (0.006, 0.066), (0.011, 0.072), (0.006, 0.078), (0.016, 0.094), (0.036, 0.128), (0.043, 0.170), (0.0455, 0.200), (0.043, 0.200), (0.034, 0.130), (0, 0.105)]
            k.add('chrome', lathe([(a * s, b * s) for a, b in pr], 24, sharp=38), at=(X, 0, 0), color=POLISHED)
            for sx in (-1, 1):
                k.add('chrome', tube([(sx * 0.040 * s, 0.182 * s, 0), (sx * 0.066 * s, 0.180 * s, 0), (sx * 0.062 * s, 0.142 * s, 0), (sx * 0.026 * s, 0.112 * s, 0)], 0.0034 * s, 7, smooth=5), at=(X, 0, 0), color=POLISHED)
            k.add('brass', rect(-0.024 * s, 0.008 * s, 0.024 * s, 0.027 * s), at=(X, 0, 0.0325 * s), cull=False)
            write(k, '4TH', 0.0095 * s, '#2a2012', at=(X, 0.0125 * s, 0.0329 * s), align='center', bold=0.18)
            return 0.13 * s
        if what == 'files':  # magazine files
            n = k.ri(2, 4)
            c = k.choice(('#c9604a', '#2f5f5b', '#e6e1d4', '#26364d', '#c8963a'))
            hh = min(hmax * 0.96, 0.30)
            dd = min(dmax, 0.245)
            for i in range(n):
                side = [(-dd / 2, 0), (dd / 2, 0), (dd / 2, hh * 0.44), (-dd * 0.12, hh), (-dd / 2, hh)]
                with k.frame(at=(0.042 + i * 0.081, 0, 0), rot=(0, k.r(-1.5, 1.5), 0)):
                    for sx in (-1, 1):
                        k.add('paper', prism([(-z, yy) for z, yy in side], 0.0022).rot(y=90), at=(sx * 0.0385, 0, 0), color=c, uv='box')
                    k.add('paper', box(0.077, hh * 0.44, 0.0022), at=(0, hh * 0.22, dd / 2 - 0.0011), color=c)
                    k.add('paper', box(0.077, hh, 0.0022), at=(0, hh / 2, -dd / 2 + 0.0011), color=c)
                    k.add('paper', box(0.066 * k.r(0.5, 1), hh * 0.80, dd * 0.86).drop('ny'), at=(0, hh * 0.41, -0.006), color='#d9d3c4')
                    k.add('paper', rect(-0.024, 0, 0.024, 0.030), at=(0, hh * 0.13, dd / 2 + 0.0004), color='#f0ece2', cull=False, crevice=0)
                    write(k, ('2019', 'WINS', 'LOSSES', 'MISC')[(i + int(hh * 100)) % 4], 0.0085, INK, at=(0, hh * 0.13 + 0.011, dd / 2 + 0.0008), align='center', bold=0.16)
            return n * 0.081 + 0.006
        if what == 'plant':
            r = 0.045
            k.add('gloss', lathe([(0, 0), (r * 0.74, 0), (r * 0.80, 0.004), (r, 0.070), (r * 1.02, 0.076), (r * 0.94, 0.076), (r * 0.90, 0.066)], 24, sharp=40), at=(r + 0.02, 0, 0), color=k.choice(('#e7e2d8', '#c56e4c', '#3b4046')))
            k.add('soil', disc(r * 0.90, 14), at=(r + 0.02, 0.066, 0), cull=False)
            for i in range(17):
                a = i * 137.5
                L = k.r(0.06, 0.10)
                t = i / 16
                g = foliage.leaf(L, L * 0.46, 'heart', droop=60, segs=4, half=1, seed=i)
                rad = 0.012 + 0.012 * t
                k.add('leaf', foliage.place(g, (r + 0.02 + math.sin(a * DEG) * rad, 0.070 + (1 - t) * min(0.05, hmax * 0.16), math.cos(a * DEG) * rad), a, 62 - t * 60), color=lin('#5f8f45').shade(k.r(0.75, 1.15)), crevice=0.5)
            return 2 * r + 0.05
        if what == 'hourglass':
            s = min(1.0, hmax * 0.85 / 0.17)
            X = 0.045
            for yy in (0.006, 0.164):
                k.add('walnut', cyl(0.038 * s, 0.010 * s, seg=22, bevel=0.002), at=(X, yy * s, 0))
            g = [(0.026, 0.012), (0.029, 0.030), (0.026, 0.058), (0.006, 0.082), (0.0035, 0.085), (0.006, 0.088), (0.026, 0.112), (0.029, 0.140), (0.026, 0.158)]
            k.add('clear', lathe([(a * s, b * s) for a, b in g], 20, sharp=80), at=(X, 0, 0), color=(0.16, 0.18, 0.18), cull=False)
            k.add('paper', lathe([(0, 0.0125 * s), (0.0245 * s, 0.0125 * s), (0.027 * s, 0.028 * s), (0.013 * s, 0.044 * s), (0, 0.052 * s)], 16, sharp=60), at=(X, 0, 0), color=C.coral_deep)
            k.add('paper', lathe([(0.002 * s, 0.088 * s), (0.012 * s, 0.098 * s), (0, 0.096 * s)], 12, sharp=60), at=(X, 0, 0), color=C.coral_deep, cull=False)
            for i in range(3):
                a = i * TAU / 3 + 0.5
                k.add('brass', cyl(0.0024 * s, 0.150 * s, seg=7, caps='none'), at=(X + 0.032 * s * math.cos(a), 0.085 * s, 0.032 * s * math.sin(a)))
            return 0.095
        if what == 'radio':
            hh = min(0.15, hmax * 0.7)
            ww = 0.235
            k.add('walnut', box(ww, hh, 0.075, 0.010, 3), at=(ww / 2, hh / 2, 0), grain='x')
            k.add('plastic', poly(rrect(ww - 0.02, hh - 0.02, 0.005, 3)), at=(ww / 2, hh / 2, 0.0379), color='#d8ccb0', cull=False)
            for i in range(11):
                k.add('plastic', rect(-0.052, -0.0016, 0.052, 0.0016), at=(ww * 0.32, hh * 0.20 + i * hh * 0.06, 0.0383), color='#3a2a1c', cull=False, crevice=0)
            k.add('chrome', cyl(0.0185, 0.014, seg=20, bevel=0.0018, axis='z', caps='top'), at=(ww * 0.78, hh * 0.40, 0.044), color=C.steel)
            k.add('gloss', poly(rrect(0.080, 0.026, 0.002, 2)), at=(ww * 0.76, hh * 0.74, 0.0383), color='#1c130c', cull=False, crevice=0)
            ink(k, [np.array([(-0.034 + i * 0.0085, -0.002), (-0.034 + i * 0.0085, 0.004)]) for i in range(9)], '#e0a050', 0.0007, at=(ww * 0.76, hh * 0.74, 0.0386))
            k.add('plastic', rect(-0.0006, -0.010, 0.0006, 0.010), at=(ww * 0.71, hh * 0.74, 0.0392), color='#d2402a', cull=False, crevice=0)
            k.add('leather', tube([(0.03, hh - 0.002, 0), (0.05, hh + 0.016, 0), (ww - 0.05, hh + 0.016, 0), (ww - 0.03, hh - 0.002, 0)], 0.0036, 7, smooth=5), color='#3a2418')
            return ww + 0.02
        if what == 'globe':  # desk globe; the corridor continent is to scale
            s = min(1.0, hmax * 0.92 / 0.235)
            R, X, cy = 0.074 * s, 0.092 * s, 0.142 * s
            k.add('walnut', lathe([(0, 0), (0.052 * s, 0), (0.056 * s, 0.003 * s), (0.054 * s, 0.012 * s), (0.040 * s, 0.018 * s), (0.014 * s, 0.022 * s), (0.008 * s, 0.040 * s), (0, 0.040 * s)], 24, sharp=36), at=(X, 0, 0))
            with k.frame(at=(X, cy, 0), rot=(0, 24, 0)):
                with k.frame(rot=(0, 0, -23)):
                    k.add('paint', sphere(R, 24, 16), color='#4f7f86')
                    for lat, w_, c in ((0.0, 0.0022, '#e9dfc4'), (38.0, 0.0010, '#c9d2c6'), (-38.0, 0.0010, '#c9d2c6')):
                        a_, b_ = lat * DEG - w_ / R / 2, lat * DEG + w_ / R / 2
                        k.add('paint', lathe([((R + 0.0004) * math.cos(q), (R + 0.0004) * math.sin(q)) for q in (a_, b_)], 24, sharp=80), color=c, cull=False, crevice=0)
                    for j, (lo, la, e, n_) in enumerate(((10, 24, 0.52, 9), (95, -8, 0.46, 8), (170, 20, 0.60, 10), (250, 4, 0.50, 9), (305, -34, 0.34, 7), (55, 52, 0.36, 7))):  # invented continents, with coasts
                        c0 = np.array([math.cos(la * DEG) * math.sin(lo * DEG), math.sin(la * DEG), math.cos(la * DEG) * math.cos(lo * DEG)])
                        e1 = np.cross([0, 1, 0], c0); e1 /= np.linalg.norm(e1)
                        e2 = np.cross(c0, e1)
                        for q_, col_ in ((1.10, '#dfe2cf'), (1.0, ('#c9a45e', '#8f9a5a', '#b9764a')[j % 3])):
                            ring = [e * q_ * (1 + 0.24 * math.sin(3 * t + j) + 0.13 * math.sin(7 * t + 2.1 * j)) * np.array([math.cos(t), math.sin(t)]) for t in np.linspace(0, TAU, n_ * 2, endpoint=False)]
                            sp = lambda uu: (lambda v_: v_ / np.linalg.norm(v_))(c0 + e1 * uu[0] + e2 * uu[1])
                            rr = R + (0.0010 if q_ == 1.0 else 0.0006)
                            V_ = [c0 * rr] + [sp(u * 0.5) * rr for u in ring] + [sp(u) * rr for u in ring]
                            m_ = len(ring)
                            F_ = [(0, 1 + i, 1 + (i + 1) % m_) for i in range(m_)] + [(1 + i, 1 + m_ + i, 1 + m_ + (i + 1) % m_, 1 + (i + 1) % m_) for i in range(m_)]
                            k.add('paint', Geo(V_, F_, sharp=80), color=col_, crevice=0, uv='box')
                    k.add('brass', torus(R + 0.0060 * s, 0.0022 * s, 30, 6, 360).rot(x=90))
                    for sy in (-1, 1):
                        k.add('brass', cyl(0.0034 * s, 0.013 * s, seg=8, bevel=0.0008), at=(0, sy * (R + 0.0055 * s), 0))
                k.add('brass', tube([(0.010 * s, -cy + 0.034 * s, 0), (0.030 * s, -R - 0.012 * s, 0), (math.sin(23 * DEG) * -(R + 0.010 * s) * -0.2, -(R + 0.0075 * s) * 0.98, 0)], 0.0036 * s, 8, smooth=4))
            return 0.184 * s
        if what == 'mark':  # the house mark as a bronze on a stone block: right only from the left
            s = min(1.0, hmax * 0.88 / 0.21)
            X = 0.075 * s
            k.add('stone', box(0.104 * s, 0.030 * s, 0.060 * s, 0.0015, 1), at=(X, 0.015 * s, 0), color='#3a3835')
            q = [np.array(p_[:-1]) for p_ in mark(0.135 * s)][0]
            q = q + (0, 0.030 * s - q[:, 1].min() + 0.001)
            ins = q.mean(0) + (q - q.mean(0)) * 0.74
            with k.frame(at=(X, 0, 0), rot=(0, k.r(-24, -8), 0)):
                k.add('brass', prism([tuple(p_) for p_ in q], 0.016 * s, 0.0014, 1, holes=[[tuple(p_) for p_ in ins]]), uv='box')
            return 0.150 * s
        if what == 'camera':  # viewfinder camera on its leather case
            s = min(1.0, hmax * 0.90 / 0.115)
            X = 0.080 * s
            yaw = k.r(-24, 24)
            with k.frame(at=(X, 0, dmax * 0.10), rot=(0, yaw, 0), ):
                k.add('leather', prism(rrect(0.134 * s, 0.056 * s, 0.018 * s, 4), 0.034 * s, 0.002, 1).move(y=0.034 * s), color='#26211d', uv='box')
                k.add('metal', prism(rrect(0.136 * s, 0.018 * s, 0.006 * s, 3), 0.035 * s, 0.0016, 1).move(y=0.070 * s), color='#c4c8cc', uv='box', grain='x')
                k.add('metal', prism(rrect(0.136 * s, 0.006 * s, 0.002 * s, 2), 0.035 * s, 0.001, 1).move(y=0.0035 * s), color='#c4c8cc', uv='box', grain='x')
                k.add('metal', box(0.046 * s, 0.012 * s, 0.026 * s, 0.002, 1), at=(-0.012 * s, 0.084 * s, 0), color='#b4b9bd')
                for x_, w_ in ((-0.026, 0.013), (0.004, 0.009)):
                    k.add('gloss', poly(rrect(w_ * s, 0.0075 * s, 0.001, 1)), at=(x_ * s, 0.084 * s, 0.0134 * s), color='#0a0d12', cull=False, crevice=0)
                for x_, r_, h_ in ((0.036, 0.0105, 0.008), (0.056, 0.0070, 0.006), (-0.050, 0.0085, 0.007)):
                    k.add('chrome', cyl(r_ * s, h_ * s, seg=16, bevel=0.001), at=(x_ * s, (0.079 + h_ * 500 * 0.001) * s, 0), color=C.steel)
                lens = [(0, 0), (0.026, 0), (0.026, 0.006), (0.0235, 0.007), (0.0235, 0.015), (0.0220, 0.016), (0.0220, 0.024), (0.0195, 0.025), (0.0160, 0.021), (0, 0.021)]
                k.add('metal', lathe([(a * s, b * s) for a, b in lens], 26, sharp=36).rot(x=90), at=(-0.004 * s, 0.036 * s, 0.0172 * s), color='#8d9297')
                k.add('gloss', lathe([(0.0155 * s, 0), (0.009 * s, 0.0032 * s), (0, 0.0042 * s)], 20, sharp=80).rot(x=90), at=(-0.004 * s, 0.036 * s, 0.0384 * s), color='#141c33', cull=False)
                k.add('leather', tube(hw.drape((-0.067 * s, 0.062 * s, 0.004), (0.067 * s, 0.062 * s, 0.004), 0.058 * s, 9), 0.0024 * s, 5, smooth=0), at=(0, 0, 0.024 * s), color='#5a3a26')
            return 0.160 * s
        if what == 'arch':  # brass bookend: a quarter circle
            r = min(0.12, hmax * 0.55)
            q = [(0, 0)] + [(r * math.sin(a * DEG), r * math.cos(a * DEG)) for a in np.linspace(90, 0, 12)]
            k.add('brass', prism(q, 0.075, 0.0015, 1), at=(0, 0, dmax * 0.1), uv='box')
            return r + 0.01
    return 0.0


def _fill_bay(k: Kit, x0, x1, y, zf, dz, hmax, theme, *, lite=0, dens=1.0) -> None:
    """Books, stacks, things and gaps between x0 and x1, standing on y; zf = spine line, dz = usable depth."""
    x = x0 + k.r(0.004, 0.03)
    objs = {'office': ('vase', 'frame', 'cup', 'files', 'plant', 'camera', 'arch', 'mark', 'globe'), 'library': ('globe', 'hourglass', 'frame', 'mark', 'arch', 'cup', 'vase'), 'design': ('vase', 'camera', 'files', 'plant', 'radio', 'frame', 'mark'),
            'loft': ('camera', 'plant', 'radio', 'vase', 'frame', 'globe', 'mark'), 'records': ('files', 'radio', 'globe', 'cup')}[theme]

    def pick(q):  # never the same thing twice in a row, rarely twice in a case; a wall of books gets the simple things only
        q = [o for o in q if lite < 2 or o not in ('globe', 'camera', 'plant', 'cup')] or list(q)
        seen = k.__dict__.setdefault('_shelf_seen', [])
        fresh = [o for o in q if o not in seen[-4:]] or [o for o in q if o != seen[-1]] or list(q)
        seen.append(k.choice(fresh))
        return seen[-1]
    bd = min(dz, 0.23)
    zc = zf - bd / 2 - 0.004
    while x < x1 - 0.07:
        r = k.r()
        room = x1 - x
        if theme == 'records' and r < 0.62 or theme in ('office', 'design', 'loft') and r < (0.10 if lite < 2 else 0.04) and hmax > 0.26:
            if theme == 'records' and k.r() < 0.4 and room > 0.34 and hmax > 0.24:
                aw = 0.29
                archive_box(k, aw, min(0.24, hmax * 0.92), min(dz * 0.98, 0.36), (x + aw / 2, y, zf - min(dz * 0.98, 0.36) / 2), k.r(-2, 2), tone=k.choice(('#d8c69c', '#ece7db', '#c9b78e')))
                x += aw + k.r(0.01, 0.05)
                continue
            n, i0 = k.ri(3, 7), k.ri(0, 3)
            dd = min(bd * 1.15, dz, 0.28)
            for i in range(n):
                if x + 0.066 > x1:
                    break
                _binder(k, 0.0635, min(hmax * 0.97, 0.312), dd, (x + 0.032, y, zf - dd / 2 - k.r(0, 0.012)), i0 if theme != 'records' else k.choice((0, 3, 3)))
                x += 0.0645
            x += k.r(0.01, 0.05)
        elif r < 0.66 * dens + 0.08 or room < 0.14:
            x = _row_of_books(k, x, min(x1, x + k.r(0.22, 0.62)), y, zf, hmax * 0.96, bd, theme, lite=lite) + k.r(0.006, 0.03)
        elif r < 0.80 and room > 0.28:
            W, H = _lying_books(k, x, y, zf - 0.004, hmax, bd, theme, lite)
            if hmax - H > 0.17 and k.r() < 0.6:
                with k.frame(at=(0, H, 0)):
                    _shelf_object(k, x + W * 0.22, y, zc, hmax - H - 0.02, bd, pick(('plant', 'vase', 'mark', 'camera')) if theme != 'library' else pick(('globe', 'mark', 'hourglass')))
            x += W + k.r(0.015, 0.05)
        elif room > 0.27:
            x += _shelf_object(k, x, y, zc, hmax, bd, pick(objs)) + k.r(0.012, 0.07)
        else:
            x += k.r(0.05, 0.12)


def _shelf_heights(h0, h1, gap=0.345, lo=0.215) -> list[float]:
    """Split a clear height into bays; the lower ones are taller."""
    n = max(1, round((h1 - h0) / gap))
    if (h1 - h0) / n < lo:
        n = max(1, n - 1)
    f = np.array([1.0 + 0.16 * (1 - 2 * i / max(1, n - 1)) for i in range(n)]) if n > 2 else np.ones(n)
    c = np.concatenate([[0], np.cumsum(f / f.sum())]) * (h1 - h0) + h0
    return [float(x) for x in c]


def _case_library(k: Kit, w, h, d, col: Color, v) -> None:
    """Walnut library: plinth, cupboards with fielded panels, fluted stiles, cornice, brass label holders, picture lights."""
    k.overflow[4] = 0.012  # door knobs
    t = 0.026
    bays = max(1, round(w / 0.95))
    low = h < 1.15
    corn, plinth = min(0.095, h * 0.06), min(0.095, h * 0.08)
    lamps = not low and h > 1.75
    D0, zf0 = d, d / 2 - 0.022  # the base keeps the full depth ...
    zb = -d / 2
    set_back = 0.052 if lamps else 0.0  # ... the shelves stand back, which also makes room for the picture lights
    d, zm = d - set_back, -set_back / 2
    zf = zf0 - set_back
    k.add('walnut', box(w - 0.02, plinth, D0 - 0.03, 0.002, 1), at=(0, plinth / 2, -0.006), grain='x', color=grey(0.92))
    k.add('walnut', box(w, 0.020, D0 - 0.012, 0.004, 2), at=(0, 0.010, -0.002), grain='x', color=grey(0.88))
    # cornice: three steps, returned at the sides
    y = h
    for dh, o in ((0.36, 0.0), (0.34, 0.012), (0.30, 0.024)):
        hh = corn * dh
        k.add('walnut', box(w - 2 * o, hh, d - o, 0.004, 2), at=(0, y - hh / 2, zm - o / 2), grain='x', color=grey(1.0 - o * 4))
        y -= hh
    top = y
    bw = (w - 0.048) / bays
    base_h = 0.62 if h > 1.7 and D0 > 0.30 else 0.0
    yb = plinth
    k.add('walnut', plane(w - 0.05, top - yb), at=(0, (top + yb) / 2, zb + 0.008), grain='y', color=grey(0.62), cull=False)
    k.add('walnut', plane(w - 0.05, top - yb).rot(y=180), at=(0, (top + yb) / 2, zb + 0.001), grain='y', color=grey(0.7))
    split = yb + base_h
    for i in range(bays + 1):
        x = -w / 2 + 0.024 + bw * i
        for y0, y1, dd, zz, front in ([(yb, split, D0, 0.0, zf0), (split, top, d, zm, zf)] if base_h else [(yb, top, d, zm, zf)]):
            k.add('walnut', box(t, y1 - y0, dd - 0.030, 0.0015, 1), at=(x, (y1 + y0) / 2, zz - 0.006), grain='y', uvo=(0.3 * i, 0.7 + y0))
            # face stile with three flutes and a foot block
            sw = 0.046
            k.add('walnut', box(sw, y1 - y0, 0.020, 0.0018, 2), at=(x, (y1 + y0) / 2, front - 0.001), grain='y', uvo=(0.9 + 0.3 * i, 0.2 + y0))
            for j in (-1, 0, 1):
                k.add('walnut', rect(-0.0028, y0 + 0.085, 0.0028, y1 - 0.045), at=(x + j * 0.0115, 0, front + 0.0094), color=grey(0.36), grain='y', cull=False, crevice=0)
            k.add('walnut', box(sw + 0.008, 0.055, 0.026, 0.002, 1), at=(x, y0 + (0.0275 if y0 == yb else 0.041), front - 0.001), grain='x')
    if base_h:
        by = yb + base_h
        k.add('walnut', slab(w, 0.028, D0, 0.003, 0.005), at=(0, by, 0.0), grain='x')
        for i in range(bays):
            cx = -w / 2 + 0.024 + bw * (i + 0.5)
            iw = bw - 0.050
            nd = 2 if iw > 0.5 else 1
            dw = iw / nd
            hh = base_h - 0.026
            for j in range(nd):
                x = cx - iw / 2 + dw * (j + 0.5)
                o = rrect(dw - 0.003, hh - 0.004, 0.0008, 1)
                q = rrect(dw - 0.118, hh - 0.120, 0.0008, 1)
                k.add('walnut', prism(o, 0.020, 0.0016, 1, holes=[q]), at=(x, yb + 0.004 + hh / 2, zf0 - 0.003), uv='box', grain='y')
                ow, oh = dw - 0.118, hh - 0.120
                rg = lambda e, zz: [(sx_ * (ow / 2 - e), sy_ * (oh / 2 - e), zz) for sx_, sy_ in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
                pane = [(0.007, -0.0135), (0.0085, -0.0135), (0.046, -0.0035), (0.0462, -0.0008), (0.0476, 0.0)]
                k.add('walnut', loft([rg(e, zz) for e, zz in pane], sharp=12)._like(uv=None).drop('nz'), at=(x, yb + 0.004 + hh / 2, zf0 + 0.0035), uv='box', grain='y', uvo=(0.37 * (i + j), 1.1), color=grey(1.06))
                ogee = [(-0.0060, 0.0000), (-0.0045, 0.0036), (-0.0010, 0.0046), (0.0030, 0.0030), (0.0058, -0.0010), (0.0078, -0.0040), (0.0082, -0.0130)]
                k.add('walnut', loft([rg(e, zz) for e, zz in ogee], sharp=50, caps=False)._like(uv=None), at=(x, yb + 0.004 + hh / 2, zf0 + 0.0070), uv='box', grain='y', color=grey(0.90))
                kx = x + (dw / 2 - 0.030) * (1 if j == 0 and nd == 2 else -1)
                k.add('brass', lathe([(0.011, 0), (0.011, 0.0018), (0.005, 0.003), (0.0045, 0.010), (0.011, 0.016), (0.0125, 0.021), (0.009, 0.026), (0, 0.0272)], 18, sharp=40).rot(x=90), at=(kx, yb + base_h * 0.56, zf0 + 0.0055))
                k.add('brass', prism(rrect(0.014, 0.030, 0.006, 3), 0.0014, 0.0004, 1), at=(kx, yb + base_h * 0.56 - 0.052, zf0 + 0.0076), uv='box')
                k.add('plastic', poly(ellipse(0.0036, 0.008, 8)), at=(kx, yb + base_h * 0.56 - 0.053, zf0 + 0.0084), color='#0b0907', cull=False, crevice=0)
        yb = by + 0.014
    ys = _shelf_heights(yb, top, 0.33 if not low else 0.36)
    run = w * (len(ys) - 1)
    lite = 0 if run < 7.5 else 1 if run < 13 else 2
    for i in range(bays):
        cx = -w / 2 + 0.024 + bw * (i + 0.5)
        iw = bw - t
        for j, y in enumerate(ys[:-1]):
            if j or not base_h:
                k.add('walnut', box(iw, 0.024, d - 0.040, 0.0016, 1), at=(cx, y + (0.012 if j == 0 else 0), zm - 0.010), grain='x', uvo=(0.2 * j, 0.4 * i))
                k.add('walnut', box(iw - 0.020, 0.030, 0.012, 0.003, 2), at=(cx, y + (0.012 if j == 0 else 0) - 0.003, zf - 0.007), grain='x')
                with k.frame(at=(cx, y + (0.012 if j == 0 else 0) - 0.003, zf - 0.0008)):
                    k.add('brass', prism(rrect(0.070, 0.022, 0.001, 1), 0.0016, 0.0005, 1, holes=[rrect(0.063, 0.0155, 0.0005, 1)]).drop('nz'), at=(0, 0, 0.0008), uv='box')
                    k.add('paper', rect(-0.032, -0.0082, 0.032, 0.0082), at=(0, 0, 0.0002), color='#ece2c8', cull=False, crevice=0)
                    write(k, ('A-B', 'C', 'D-K', 'L-M', 'N', 'O-S', 'T-Z', '&', '?')[(i * 3 + j + v) % 9], 0.0078, INK, at=(0, -0.0039, 0.0002), align='center', bold=0.15)
            y0 = y + (0.024 if j == 0 and not base_h else 0.0125 if j else 0.0005)
            _fill_bay(k, cx - iw / 2 + 0.012, cx + iw / 2 - 0.012, y0, zf - 0.030, d - 0.075, ys[j + 1] - y0 - 0.026, 'library', lite=lite, dens=1.15)
        if lamps:  # picture light over every bay
            ly = top + corn * 0.34
            k.add('brass', tube([(cx, ly + 0.012, zf + 0.004), (cx, ly + 0.040, zf + 0.026), (cx, ly + 0.030, zf + 0.056)], 0.0044, 8, smooth=6))
            k.add('brass', lathe([(0.013, 0), (0.013, 0.002), (0.006, 0.004), (0, 0.004)], 14, sharp=40).rot(x=90), at=(cx, ly + 0.012, zf + 0.0045))
            ln = min(0.34, iw * 0.42)
            a = np.linspace(-20, 200, 9)
            P = [[(xx, 0.0135 * math.sin(q * DEG), 0.0135 * math.cos(q * DEG)) for xx in (-ln / 2, ln / 2)] for q in a]
            g = sheet(P, sharp=80)
            k.add('brass', g if g.face_normals()[0][4, 1] > 0 else g.flip(), at=(cx, ly + 0.018, zf + 0.058))
            for s in (-1, 1):
                k.add('brass', poly([(0.0135 * math.cos(q * DEG), 0.0135 * math.sin(q * DEG)) for q in a]).rot(y=90 * s), at=(cx + s * ln / 2, ly + 0.018, zf + 0.058))
            k.add('glow', rect(-ln / 2 + 0.004, -0.010, ln / 2 - 0.004, 0.010).rot(x=90), at=(cx, ly + 0.0145, zf + 0.058), color=(12.0, 8.6, 4.6), cull=False)


def _case_modern(k: Kit, w, h, d, col: Color, v, style: str) -> None:
    """The other cases. style: oak | birch | white | loft | seventies | steel."""
    theme = {'oak': 'office', 'birch': 'design', 'white': 'office', 'loft': 'loft', 'seventies': 'records', 'steel': 'records'}[style]
    bays = max(1, round(w / 0.95))
    zb, zf = -d / 2, d / 2
    if style == 'seventies':
        # stacked lacquer cells with big round corners
        cols, rows = max(1, round(w / 0.46)), max(1, round(h / 0.42))
        cw, ch = w / cols, (h - 0.05) / rows
        R = min(cw, ch) * 0.20
        k.add('plastic', box(w - 0.06, 0.05, d - 0.06).drop('py'), at=(0, 0.025, -0.01), color='#2a1c12')
        for j in range(rows):
            for i in range(cols):
                x, y = -w / 2 + cw * (i + 0.5), 0.05 + ch * (j + 0.5)
                o, q = rrect(cw - 0.003, ch - 0.003, R, 5), rrect(cw - 0.046, ch - 0.046, R * 0.82, 5)
                c = (col, col.shade(0.55), '#e8d9b8', col)[(i * 2 + j * 3 + v) % 4] if (i + j) % 3 else col
                k.add('gloss', prism(o, d - 0.004, 0.004, 2, holes=[q]), at=(x, y, 0), color=c, uv='box')
                k.add('gloss', poly(rrect(cw - 0.03, ch - 0.03, R * 0.8, 4)), at=(x, y, zb + 0.014), color='#4a2c18', cull=False)
                k.add('plastic', poly(rrect(cw - 0.03, ch - 0.03, R * 0.8, 4)).flip(), at=(x, y, zb + 0.006), color='#2a1c12', cull=False)
                iw, ih = cw - 0.050, ch - 0.050
                if (i * 5 + j * 7 + v) % 7 == 3:  # a closed cell
                    k.add('gloss', prism(rrect(cw - 0.050, ch - 0.050, R * 0.80, 5), 0.016, 0.004, 2), at=(x, y, zf - 0.016), color='#e8d9b8', uv='box')
                    k.add('chrome', torus(0.018, 0.0035, 20, 6).rot(x=90), at=(x + iw * 0.30, y, zf - 0.004), color=C.steel)
                    continue
                flat = iw / 2 - R * 0.42
                y0 = y - ih / 2 + 0.0024
                if (i + j * 2) % 4 == 1:
                    _shelf_object(k, x - 0.115 if iw > 0.25 else x - 0.05, y0, zf - 0.13, ih * 0.80, min(d - 0.05, 0.22), ('radio', 'vase', 'cup', 'vase')[(i + j + v) % 4])
                else:
                    _row_of_books(k, x - flat, x + flat, y0, zf - 0.040, ih * 0.88, min(d - 0.06, 0.22), theme, lean_p=0.9)
        return
    slot = {'oak': 'oak', 'birch': 'birch', 'white': 'paint', 'loft': 'oak', 'steel': 'paint'}[style]
    c = {'oak': WHITE, 'birch': lin('#f6ead4'), 'white': col, 'loft': grey(0.82), 'steel': col}[style]
    ends = {s: 'ply' for s in ('pz', 'nz', 'px', 'nx')} if style == 'birch' else None
    t = {'oak': 0.022, 'birch': 0.018, 'white': 0.016, 'loft': 0.030, 'steel': 0.020}[style]
    foot = {'oak': 0.17 if h > 1.2 else 0.12, 'birch': 0.055, 'white': 0.075, 'loft': 0.10, 'steel': 0.085}[style]
    bw = (w - t) / bays
    ys = _shelf_heights(foot, h - (0.012 if style == 'loft' else 0), 0.36)
    dz = d - 0.012
    if style in ('oak', 'birch', 'white', 'steel'):
        for i in range(bays + 1):
            x = -w / 2 + t / 2 + bw * i
            k.add(slot, box(t, h - foot + (foot - 0.012 if style in ('white', 'steel') and i in (0, bays) else 0), d, 0.0016 if style != 'white' else 0.0035, 2), at=(x, (h + (foot if not (style in ('white', 'steel') and i in (0, bays)) else 0.012)) / 2, 0), color=c, grain='y', faces=ends, uvo=(0.41 * i, 0.3))
    if style == 'oak':
        k.add('oak', plane(w - 0.03, h - foot - 0.01), at=(0, (h + foot) / 2, zb + 0.010), color=grey(0.74), grain='y', cull=False)
        k.add('oak', plane(w - 0.03, h - foot - 0.01).rot(y=180), at=(0, (h + foot) / 2, zb + 0.001), color=grey(0.7), grain='y')
        k.add('oak', box(w - 0.10, 0.045, 0.022, 0.002, 1), at=(0, foot - 0.0225, zf - 0.05), grain='x')
        k.add('oak', box(w - 0.10, 0.045, 0.022, 0.002, 1), at=(0, foot - 0.0225, zb + 0.05), grain='x')
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.055), foot, sz * (d / 2 - 0.050))):
                    hw.turned_leg(k, foot - 0.001, 0.0165, 0.011, 'oak', '#ffffff', tilt=(sx * 6, sz * 5))
    elif style == 'birch':
        k.add('birch', box(w - 0.03, foot, d - 0.05).drop('py ny'), at=(0, foot / 2, -0.015), color=lin('#5a4a38'), grain='x')
    elif style == 'white':
        for sz in (-1, 1):
            k.add('paint', box(w - 2 * t, 0.045, 0.014, 0.002, 1), at=(0, foot - 0.030, sz * (d / 2 - 0.03)), color=c)
        k.add('paint', plane(w - 0.02, h - foot), at=(0, (h + foot) / 2, zb + 0.008), color=c.shade(0.80), cull=False)
        k.add('paint', plane(w - 0.02, h - foot).rot(y=180), at=(0, (h + foot) / 2, zb + 0.001), color=c.shade(0.9))
    elif style == 'steel':
        k.add('paint', box(w - 2 * t, foot, 0.012), at=(0, foot / 2, zf - 0.03), color=c.shade(0.7))
        k.add('paint', plane(w - 0.02, h - foot), at=(0, (h + foot) / 2, zb + 0.008), color=c.shade(0.70), cull=False)
        k.add('paint', plane(w - 0.02, h - foot).rot(y=180), at=(0, (h + foot) / 2, zb + 0.001), color=c.shade(0.85))
        for i in range(bays + 1):
            x = -w / 2 + t / 2 + bw * i
            k.add('plastic', plane(0.0075, h - foot - 0.08), at=(x, (h + foot) / 2, zf + 0.0003), color='#17130d', cull=False, crevice=0, uv='box')
            k.add('perf', plane(0.0085, h - foot - 0.07), at=(x, (h + foot) / 2, zf + 0.0007), color=c, cull=False, crevice=0, uv='box')
    if style == 'loft':  # welded square tube, planks on tabs, cross brace at the back
        p = 0.025
        blk = col
        for i in range(bays + 1):
            x = -w / 2 + p / 2 + (w - p) / bays * i
            for sz in (-1, 1):
                k.add('paint', box(p, h - 0.008, p, 0.0022, 1), at=(x, h / 2 + 0.002, sz * (d / 2 - p / 2)), color=blk, grain='y')
                with k.frame(at=(x, 0, sz * (d / 2 - p / 2))):
                    hw.glide(k, 0.013, 0.007)
            for y in [ys[0] - t - 0.012] + [ys[-1] - 0.006]:
                k.add('paint', box(p * 0.8, p * 0.8, d - 2 * p), at=(x, y, 0), color=blk)
        for y in (ys[0] - t - 0.012, h - p / 2 - 0.001):
            for sz in (-1, 1):
                k.add('paint', box(w - 2 * p if y < h / 2 else w - 0.002, p * 0.9, p * 0.9, 0.002, 1), at=(0, y, sz * (d / 2 - p / 2)), color=blk, grain='x')
        for i in range(bays):
            xa, xb = -w / 2 + p + (w - p) / bays * i, -w / 2 + (w - p) / bays * (i + 1)
            for s, (a, b) in enumerate((((xa, ys[0]), (xb, ys[-1])), ((xa, ys[-1]), (xb, ys[0])))):
                k.add('paint', rod((a[0], a[1], zb + 0.012 + 0.008 * s), (b[0], b[1], zb + 0.012 + 0.008 * s), 0.0042, 7), color=blk)
            k.add('paint', cyl(0.022, 0.004, seg=16, bevel=0.0008, bseg=1, axis='z'), at=((xa + xb) / 2, (ys[0] + ys[-1]) / 2, zb + 0.027), color=blk)
    run = w * (len(ys) - 1)
    lite = 0 if run < 7.5 else 1 if run < 13 else 2
    hues = [col, col.shade(0.62), None, col.shade(0.80), None]
    for b in range(bays):
        cx = -w / 2 + t / 2 + bw * (b + 0.5)
        iw = bw - t
        for j, y in enumerate(ys):
            last = j == len(ys) - 1
            if style == 'loft':
                if last:
                    continue
                k.add('oak', box(bw - 0.034 if bays > 1 else w - 0.054, t, d - 0.006, 0.0025, 2), at=(cx, y - t / 2, 0), color=grey(0.80 + 0.1 * ((j + b) % 3)), grain='x', uvo=(0.3 * j, 0.6 * b))
                for sx in (-1, 1):
                    k.add('paint', box(0.040, 0.004, 0.030), at=(cx + sx * (iw / 2 - 0.006), y - t - 0.002, zf - 0.030), color=col)
            elif last:
                k.add(slot, box(iw + (0 if style != 'white' else 0), t, d - 0.001, 0.0014, 1), at=(cx, h - t / 2, 0), color=c, grain='x', faces=ends, uvo=(0.1, 0.8 * b))
                continue
            else:
                k.add(slot, box(iw, t, d - 0.008, 0.0014, 1), at=(cx, y + t / 2, 0.0), color=c, grain='x', faces=ends, uvo=(0.27 * j, 0.5 * b))
                if style in ('steel', 'white') and not lite:
                    k.add(slot, box(iw, 0.012, 0.003), at=(cx, y - 0.005, zf - 0.006), color=c)
            y0 = y + (t + 0.0004 if style != 'loft' else 0.0004)
            y1 = ys[j + 1] - (t if style == 'loft' or j == len(ys) - 2 else 0)
            hh = y1 - y0
            if style == 'oak' and j == 0 and h > 1.2:  # ribbed sliding doors in front of the lowest shelf
                for s in (-1, 1):
                    pw = iw / 2 + 0.02
                    n = max(6, round(pw / 0.030))
                    zz = zf - 0.024 - (0.012 if s > 0 else 0)
                    k.add('paint', box(pw, hh - 0.003, 0.009, 0.001, 1), at=(cx + s * (iw / 2 - pw / 2), y0 + hh / 2, zz), color=col)
                    gs = [box(pw / n * 0.56, hh - 0.004, 0.006, 0.0018, 1).drop('nz').move(-pw / 2 + pw / n * (q + 0.5), 0, 0) for q in range(n)]
                    k.add('paint', join(gs), at=(cx + s * (iw / 2 - pw / 2), y0 + hh / 2, zz + 0.0065), color=col)
                    k.add('brass', lathe([(0.013, 0.0), (0.013, 0.0020), (0.0105, 0.0022), (0.0100, 0.0006), (0, 0.0006)], 18, sharp=40).rot(x=90), at=(cx + s * (iw / 2 - 0.045), y0 + hh / 2, zz + 0.0098))
                continue
            if style == 'birch':  # shifted dividers and coloured backs
                f = (0.34, 0.62, 0.46, 0.70, 0.28, 0.55)[(j * 2 + b + v) % 6]
                xd = cx - iw / 2 + iw * f
                split = iw > 0.55
                if split:
                    k.add('birch', box(t, hh, d - 0.010, 0.0012, 1), at=(xd, y0 + hh / 2, 0), color=c, grain='y', faces={s: 'ply' for s in ('pz', 'nz')})
                spans = [(cx - iw / 2, xd - t / 2), (xd + t / 2, cx + iw / 2)] if split else [(cx - iw / 2, cx + iw / 2)]
                for q, (a, e) in enumerate(spans):
                    hc = hues[(j * 2 + q + b * 3 + v) % 5]
                    if hc is not None:
                        k.add('paint', rect(a, y0, e, y0 + hh), at=(0, 0, zb + 0.012), color=hc, cull=False)
                        k.add('paint', rect(a, y0, e, y0 + hh).flip(), at=(0, 0, zb + 0.004), color=hc, cull=False)
                    if e - a > 0.12:
                        _fill_bay(k, a + 0.004, e - 0.004, y0, zf - 0.030, dz - 0.035, hh - 0.010, theme, lite=lite, dens=0.62)
                continue
            _fill_bay(k, cx - iw / 2 + 0.004, cx + iw / 2 - 0.004, y0, zf - (0.022 if style != 'loft' else 0.016), dz - 0.035, hh - 0.012, theme, lite=lite, dens={'oak': 0.82, 'white': 0.85, 'loft': 0.72, 'steel': 0.6}[style])


@kind('bookshelf', budget=22000)
def bookshelf(k: Kit) -> None:
    """Variant mod 8: 0 oak on turned legs, ribbed sliding doors · 1, 5 walnut library with cupboards, cornice and picture lights ·
    2 birch plywood, shifted dividers, coloured backs · 3 white steel · 4 loft: black tube, oak planks, earthy books · 6 1970s lacquer
    cells · 7 institutional folded steel with files. The full variant number seeds the contents. `color` = doors / backs / steel /
    lacquer (library: unused)."""
    w, h, d, v = k.w, k.h, k.d, k.v
    col = k.accent('#3f6f6a', '#5a3a24', '#e8497e', '#d8d7d1', '#1d1f22', '#5a3a24', '#d9622b', '#b9ac8c')
    s = v % 8
    with k.frame(at=(0, k.y0, 0)):
        if s in (1, 5):
            _case_library(k, w, h, d, col, v)
        else:
            _case_modern(k, w, h, d, col, v, {0: 'oak', 2: 'birch', 3: 'white', 4: 'loft', 6: 'seventies', 7: 'steel'}[s])


# ───────────────────────────── drawing by hand ─────────────────────────────

class _Hand:
    """Marker or chalk on a board of W × H metres, origin in its centre. Strokes are collected per colour."""

    def __init__(self, k: Kit, W, H, *, width=0.0045, slot='plastic', lift=0.0006, both=False, wobble=0.0016, caps=True, warp=None):
        self.k, self.W, self.H, self.w, self.slot, self.lift, self.both, self.j, self.caps = k, W, H, width, slot, lift, both, wobble, caps
        self.warp = warp
        self.s: dict[tuple[str, float], list] = {}
        self.fills: list = []

    def line(self, pts, col, w=1.0, dash=False, rough=1.0):
        P = np.asarray(pts, float)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        n = max(len(P) if len(P) > 4 else 2, int(L[-1] / (0.075 if rough > 0.4 else 0.045)) + 1)
        t = np.unique(np.concatenate([np.linspace(0, L[-1], n), L[1:-1] if len(P) <= 8 else []]))
        Q = np.stack([np.interp(t, L, P[:, i]) for i in (0, 1)], 1)
        Q = Q + self.k.rng.normal(0, self.j * rough, Q.shape)
        out = self.s.setdefault((col, w), [])
        if dash:
            d = 0.030
            for a in np.arange(0, L[-1] - d * 0.5, d * 1.8):
                out.append(np.stack([np.interp([a, min(L[-1], a + d)], t, Q[:, i]) for i in (0, 1)], 1))
        else:
            out.append(Q)

    def curve(self, pts, col, w=1.0, dash=False):
        self.line(catmull([(x, y) for x, y in pts], 6), col, w, dash, 0.35)

    def box(self, x, y, w, h, col, wd=1.0):
        o = 0.006
        self.line([(x - w / 2 - o * 0.3, y - h / 2), (x + w / 2, y - h / 2 + o * 0.4), (x + w / 2 - o * 0.2, y + h / 2), (x - w / 2, y + h / 2 - o * 0.3), (x - w / 2 + o * 0.2, y - h / 2 - o)], col, wd)

    def ring(self, x, y, rx, ry, col, w=1.0, a0=80):
        a = np.linspace(a0, a0 + 372, 26) * DEG
        self.line(np.stack([x + rx * np.cos(a) * (1 + 0.012 * np.sin(a * 2)), y + ry * np.sin(a)], 1), col, w, rough=0.5)

    def arrow(self, a, b, col, w=1.0, head=0.028):
        a, b = np.asarray(a, float), np.asarray(b, float)
        d = (b - a) / max(1e-6, np.linalg.norm(b - a))
        n = np.array([-d[1], d[0]])
        self.line([a, b], col, w)
        self.line([b - d * head + n * head * 0.55, b, b - d * head - n * head * 0.55], col, w, rough=0.4)

    def txt(self, s, size, x, y, col, w=1.0, align='center'):
        st, W = text(s, size, align=align, hand=1.0, rng=self.k.rng)
        self.s.setdefault((col, w), []).extend(p + (x, y) for p in st)
        return W

    def figure(self, x, y, h, col, arms=0, w=1.0):
        """Stick figure standing on y."""
        r = h * 0.13
        self.ring(x, y + h - r, r, r, col, w)
        self.line([(x, y + h - 2 * r), (x, y + h * 0.36)], col, w, rough=0.5)
        self.line([(x - h * 0.15, y), (x, y + h * 0.36), (x + h * 0.15, y)], col, w, rough=0.5)
        sh = y + h * 0.62
        self.line([(x - h * 0.2, sh + h * (0.16 if arms & 1 else -0.14)), (x, sh), (x + h * 0.2, sh + h * (0.16 if arms & 2 else -0.14))], col, w, rough=0.5)

    def fill(self, pts, col):
        self.fills.append((np.asarray(pts, float), col))

    def done(self):
        for p, c in self.fills:
            g = poly(p)
            ink(self.k, join([g, g.flip()]) if self.both else g, c, slot=self.slot, lift=self.lift - 0.0003)
        for i, ((c, w), st) in enumerate(self.s.items()):
            g = ribbon(st, self.w * w, caps=self.caps)
            g = g.deform(self.warp) if self.warp else g
            ink(self.k, join([g, g.flip()]) if self.both else g, c, slot=self.slot, lift=self.lift + i * 0.00025)


def _dg_scope(b: _Hand, c) -> None:
    """Scope against time, the plan, and what we are going to do about it."""
    W, H = b.W, b.H
    s = H * 0.050
    K, R, G, B = c
    x0, y0 = -W * 0.45, -H * 0.36
    b.arrow((x0, y0), (x0, H * 0.38), K, 1.1)
    b.arrow((x0, y0), (-W * 0.02, y0), K, 1.1)
    b.txt('TIME', s * 0.8, -W * 0.06, y0 - s * 1.4, K)
    b.curve([(x0, y0 + 0.01), (x0 + W * 0.12, y0 + H * 0.05), (x0 + W * 0.23, y0 + H * 0.17), (x0 + W * 0.31, y0 + H * 0.40), (x0 + W * 0.36, y0 + H * 0.70)], R, 1.5)
    b.txt('SCOPE', s * 1.25, x0 + W * 0.25, y0 + H * 0.60, R, 1.3)
    b.line([(x0, y0 + 0.012), (x0 + W * 0.40, y0 + H * 0.15)], B, 1.0, dash=True)
    b.txt('PLAN', s * 0.85, x0 + W * 0.385, y0 + H * 0.19, B)
    b.txt('US', s * 0.8, x0 + W * 0.055, y0 + H * 0.23, K)
    b.figure(x0 + W * 0.055, y0 + H * 0.07, H * 0.13, K, 3)
    # the process
    X, Y = W * 0.24, H * 0.33
    bw, bh = W * 0.30, H * 0.115
    for i, t in enumerate(('IDEA', 'MEETING', 'MEETING 2', 'SMALL IDEA')):
        y = Y - i * H * 0.175
        b.box(X, y, bw * (1 - 0.13 * i), bh * (1 - 0.09 * i), G)
        b.txt(t, s * (0.95 - 0.10 * i), X, y - s * (0.47 - 0.05 * i), K)
        if i < 3:
            b.arrow((X, y - bh * 0.52), (X, y - H * 0.175 + bh * 0.52), G, head=0.02)
    b.curve([(X + bw * 0.42, Y - H * 0.35), (X + bw * 0.72, Y - H * 0.22), (X + bw * 0.62, Y - H * 0.03), (X + bw * 0.53, Y - 0.002)], R)
    b.txt('x 12', s * 0.8, X + bw * 0.62, Y - H * 0.40, R)
    b.ring(X, Y - 3 * H * 0.175, bw * 0.46, bh * 0.80, R, 1.0)
    b.txt('DO NOT ERASE (2019)', s * 0.62, W * 0.46, -H * 0.445, R, 0.8, 'right')


def _dg_shrink(b: _Hand, c) -> None:
    """Problem management by perspective: the company method."""
    W, H = b.W, b.H
    K, R, G, B = c
    s = H * 0.058
    b.txt('HOW TO SHRINK A PROBLEM', s * 1.15, 0, H * 0.375, K, 1.25)
    b.line([(-W * 0.36, H * 0.345), (W * 0.36, H * 0.350)], R, 1.0)
    gy, hz = -H * 0.27, H * 0.17
    ex, ey = -W * 0.42, H * 0.02
    # eye
    b.curve([(ex - 0.05, ey), (ex, ey + 0.028), (ex + 0.05, ey), (ex, ey - 0.026), (ex - 0.05, ey)], K, 1.1)
    b.ring(ex + 0.006, ey, 0.013, 0.014, K, 1.2)
    far = W * 0.33
    top, bot = lambda x: ey + (hz - ey) * (x - ex) / (far - ex) * 0.42 + 0.0, lambda x: gy + (ey - gy) * 0.0
    for q in (1, -1):
        b.line([(ex + 0.055, ey + q * 0.006), (far + W * 0.05, ey + q * H * 0.17)], B, 0.7, dash=True)
    for i, (x, t) in enumerate(((-W * 0.20, 'HUGE'), (W * 0.055, 'OK'), (far, 'WHAT PROBLEM?'))):
        h_ = (0.26, 0.16, 0.055)[i] * H
        yb = -H * 0.115
        b.box(x, yb + h_ / 2, h_ * 1.15, h_, R if i < 2 else G, 1.3)
        o = h_ * 0.24
        b.line([(x - h_ * 0.575, yb + h_), (x - h_ * 0.575 + o, yb + h_ + o), (x + h_ * 0.575 + o, yb + h_ + o), (x + h_ * 0.575 + o, yb + o), (x + h_ * 0.575, yb)], R if i < 2 else G, 0.9)
        b.line([(x + h_ * 0.575, yb + h_), (x + h_ * 0.575 + o, yb + h_ + o)], R if i < 2 else G, 0.9)
        b.txt(t, s * (0.85, 0.78, 0.66)[i], x, -H * 0.20, K)
    b.line([(-W * 0.36, -H * 0.12), (W * 0.45, -H * 0.12)], K, 0.8)
    ls = min(s * 0.80, W * 0.265 / text('3. SEND INVOICE', 1.0)[1])
    for i, t in enumerate(('1. STEP BACK', '2. LOOK AGAIN', '3. SEND INVOICE')):
        b.txt(t, ls, (-0.46, -0.17, 0.165)[i] * W, -H * 0.355, (K, K, G)[i], align='left')
    b.line([(W * 0.17, -H * 0.375), (W * 0.44, -H * 0.370)], G, 1.0)


def _dg_venn(b: _Hand, c) -> None:
    W, H = b.W, b.H
    K, R, G, B = c
    s = H * 0.055
    r = H * 0.215
    x0 = -W * 0.21
    for dx, dy, t, col, tx, ty in ((-0.6, 0.38, 'GOOD', B, -0.95, 0.62), (0.6, 0.38, 'FAST', R, 0.95, 0.62), (0, -0.62, 'SMALL', G, 0, -1.02)):
        b.ring(x0 + dx * r, dy * r + H * 0.02, r, r, col, 1.4)
        b.txt(t, s * 0.95, x0 + tx * r, ty * r + H * 0.005, col, 1.2)
    b.txt('HA', s * 0.9, x0, H * 0.02, K, 1.2)
    b.txt('PICK ZERO', s * 1.05, x0, H * 0.405, K, 1.2)
    # org chart
    X = W * 0.27
    b.box(X, H * 0.34, W * 0.13, H * 0.09, K)
    b.txt('CEO', s * 0.8, X, H * 0.34 - s * 0.4, K)
    b.line([(X, H * 0.295), (X, H * 0.24)], K)
    b.line([(X - W * 0.16, H * 0.24), (X + W * 0.16, H * 0.24)], K)
    for i in (-1, 0, 1):
        b.line([(X + i * W * 0.16, H * 0.24), (X + i * W * 0.16, H * 0.19)], K)
        b.box(X + i * W * 0.16, H * 0.145, W * 0.12, H * 0.085, B)
        b.txt('VP', s * 0.75, X + i * W * 0.16, H * 0.145 - s * 0.38, K)
        b.line([(X + i * W * 0.16, H * 0.10), (X, -H * 0.02)], K, 0.8)
    b.figure(X, -H * 0.24, H * 0.20, R, 3, 1.2)
    b.txt('BOB', s * 0.95, X + W * 0.085, -H * 0.13, R, 1.2)
    b.txt('(DOES THE WORK)', s * 0.62, X, -H * 0.31, K)
    b.txt('1 + 1 = 11', s * 1.0, -W * 0.44, -H * 0.42, K, 1.1, 'left')
    b.arrow((-W * 0.205, -H * 0.395), (-W * 0.15, -H * 0.395), K, head=0.018)
    b.txt('SYNERGY', s * 0.8, -W * 0.135, -H * 0.418, R, 1.0, 'left')


def _dg_lesson(b: _Hand, c) -> None:
    """Chalk: one-point perspective, first lesson; and lines somebody had to write."""
    W, H = b.W, b.H
    K, R, G, B = c
    s = H * 0.055
    cx, cy, a, bb = -W * 0.20, H * 0.02, W * 0.225, H * 0.30
    f = 0.34
    vp = (cx + a * 0.1, cy + bb * 0.10)
    Z = lambda x, y, q: (vp[0] + (x - vp[0]) * q, vp[1] + (y - vp[1]) * q)
    cor = [(cx - a, cy - bb), (cx + a, cy - bb), (cx + a, cy + bb), (cx - a, cy + bb)]
    b.line([*cor, cor[0]], K, 1.1)
    b.line([Z(*p, f) for p in (*cor, cor[0])], K, 1.0)
    for p in cor:
        b.line([p, Z(*p, f)], K, 0.8)
    for t in (0.25, 0.5, 0.75):
        p = (cx - a + 2 * a * t, cy - bb)
        b.line([p, Z(*p, f)], K, 0.6)
    for q in (0.72, 0.52, 0.42):
        b.line([Z(*cor[0], q), Z(*cor[1], q)], K, 0.6)
    b.ring(*vp, 0.010, 0.010, R, 1.3)
    b.arrow((vp[0] + a * 0.42, vp[1] + bb * 0.58), (vp[0] + 0.02, vp[1] + 0.016), R, 0.8, 0.02)
    b.txt('CAREER', s * 0.68, vp[0] + a * 0.42, vp[1] + bb * 0.64, R)
    b.txt('FIG. 1  THE VANISHING POINT', s * 0.66, cx, cy - bb - s * 1.35, K)
    ls = min(s * 0.72, W * 0.40 / text('I WILL NOT RESIZE THE CEO', 1.0)[1])
    for i in range(6):
        b.txt('I WILL NOT RESIZE' + (' THE CEO' if i < 4 else ' TH'), ls, W * 0.065, H * 0.30 - i * H * 0.105, K, 0.9, 'left')
    b.line([(W * 0.33, H * 0.30 - 5.1 * H * 0.105), (W * 0.42, H * 0.30 - 5.5 * H * 0.105)], K, 0.7)


_DIAGRAMS = (_dg_scope, _dg_shrink, _dg_venn, _dg_lesson)


def _marker_tray(k: Kit, w, y, z, col, chalk=False) -> None:
    """Ledge with what is needed to have an opinion."""
    prof = round_poly([(-0.002, 0), (0.062, 0), (0.066, 0.012), (0.063, 0.012), (0.060, 0.003), (0.001, 0.003), (0.001, 0.016), (-0.002, 0.016)], [0, 0.003, 0.001, 0.001, 0.002, 0, 0, 0], 2)
    k.add('metal' if not chalk else 'oak', prism([(-zz, yy) for zz, yy in prof], w).rot(y=90), at=(0, y, z), color=col, grain='x', uv='box')
    if chalk:
        for i, (x, c, L) in enumerate(((-w * 0.38, '#f1eee6', 0.062), (-w * 0.26, '#e9d27a', 0.044), (-w * 0.12, '#f1eee6', 0.028), (-w * 0.02, '#e5a0a0', 0.055))):
            k.add('paper', cyl(0.0052, L, seg=9, bevel=0.0012, bseg=1, axis='x'), at=(x, y + 0.0085, z + 0.028 + 0.004 * (i % 2)), rot=(0, k.r(-14, 14), 0), color=c)
        with k.frame(at=(w * 0.26, y + 0.003, z + 0.032), rot=(0, 7, 0)):
            k.add('felt', box(0.125, 0.018, 0.046, 0.002, 1), at=(0, 0.009, 0), color='#3b3a38')
            k.add('oak', box(0.128, 0.016, 0.040, 0.004, 2), at=(0, 0.026, 0), grain='x')
    else:
        for i, c in enumerate(MARKERS):
            pen(k, (-w * 0.34 + i * w * 0.085, y + 0.0112, z + 0.026 + 0.006 * (i % 2)), (0, k.r(-10, 10) + (180 if i == 2 else 0), 0), c, length=0.128, kind_='marker')
        with k.frame(at=(w * 0.27, y + 0.003, z + 0.032), rot=(0, -5, 0)):
            k.add('felt', box(0.128, 0.013, 0.050, 0.002, 1), at=(0, 0.0065, 0), color='#4a4d52')
            k.add('plastic', box(0.132, 0.024, 0.048, 0.007, 3), at=(0, 0.024, 0), color='#2b2e33')


@kind('whiteboardStand', budget=11000)
def whiteboard_stand(k: Kit) -> None:
    """Written on both sides. 0 rolling whiteboard in aluminium · 1 school chalkboard in oak on a trestle · 2 white glass on a
    black steel frame, neon markers · 3 birch double easel full of sticky notes. v // 4 rotates the drawings. `color` = frame
    (1: slate, 3: board)."""
    w, h, d, v = k.w, k.h, k.d, k.v
    s, turn = v % 4, v // 4
    k.gap = 0.03
    k.overflow[:] = [0.012, 0.012, 0.008, 0.0, 0.012, 0.012]
    with k.frame(at=(0, k.y0, 0)):
        if s == 0:
            col = k.accent('#c6cbd0')
            leg = w / 2 - 0.032
            bw, bh = w - 0.126, min(h * 0.60, (w - 0.1) * 0.70)
            by = h - 0.045 - bh / 2
            with k.frame(at=(0, by, 0), rot=(-3.2, 0, 0)):
                k.add('metal', prism(rrect(bw, bh, 0.016, 4), 0.026, 0.003, 2, holes=[rrect(bw - 0.036, bh - 0.036, 0.006, 3)]), color=col, uv='box', grain='x')
                for q in (-1, 1):
                    for r in (-1, 1):
                        k.add('plastic', prism(rrect(0.052, 0.052, 0.014, 4), 0.029, 0.004, 2), at=(q * (bw / 2 - 0.024), r * (bh / 2 - 0.024), 0), color='#2b2e33', uv='box')
                for ry, dg in ((0, 0), (180, 1)):
                    with k.frame(rot=(0, ry, 0)):
                        k.add('gloss', plane(bw - 0.034, bh - 0.034), at=(0, 0, 0.0085), color='#dfe2e1', cull=False, crevice=0.3)
                        for i in range(4):  # wiped, but not clean: ghosts of earlier plans
                            x, y = k.r(-0.30, 0.30) * bw, k.r(-0.30, 0.18) * bh
                            q_ = np.linspace(-0.13, 0.13, 7) * bw
                            r_ = 0.030 + 0.025 * k.r()
                            sl = k.r(-0.25, 0.25)
                            k.add('gloss', poly([(x + q, y + sl * q + r_) for q in q_] + [(x + q, y + sl * q - r_) for q in q_[::-1]]), at=(0, 0, 0.0087 + i * 0.00006), color=('#d3d9da', '#d9d6dc', '#d6dbd6')[i % 3], cull=False, crevice=0)
                        with k.frame(at=(0, 0, 0.0090)):
                            hnd = _Hand(k, bw - 0.09, bh - 0.09, width=0.0048)
                            _DIAGRAMS[(dg + turn) % 3](hnd, MARKERS)
                            hnd.done()
                            for i, (mx, my) in enumerate(((-0.46, 0.44), (-0.40, 0.45), (0.45, 0.44))):
                                k.add('gloss', cyl(0.013, 0.007, seg=16, bevel=0.002, axis='z', caps='top'), at=(mx * bw, my * bh, 0.0036), color=(C.coral_deep, C.teal, C.mustard)[i])
                _marker_tray(k, bw * 0.66, -bh / 2 - 0.004, 0.013, col)
            for sx in (-1, 1):
                k.add('metal', box(0.030, h - 0.075, 0.030, 0.004, 2), at=(sx * leg, 0.075 + (h - 0.075) / 2, 0), color=col, grain='y')
                k.add('plastic', box(0.032, 0.010, 0.032, 0.003, 1), at=(sx * leg, h - 0.004, 0), color='#2b2e33')
                k.add('metal', bar((sx * leg, 0.070, -d / 2 + 0.03), (sx * leg, 0.070, d / 2 - 0.03), 0.042, 0.026, 0.004), color=col)
                for sz in (-1, 1):
                    with k.frame(at=(sx * leg, 0, sz * (d / 2 - 0.036))):
                        hw.caster(k, 0.024, yaw=k.r(-70, 70) + (0 if sz > 0 else 180), brake=sz > 0 and sx > 0, stem=0.010)
                    k.add('plastic', box(0.044, 0.028, 0.010, 0.003, 1), at=(sx * leg, 0.070, sz * (d / 2 - 0.027)), color='#2b2e33')
                # tilt joint
                k.add('plastic', cyl(0.024, 0.022, seg=20, bevel=0.003, axis='x'), at=(sx * (leg - 0.022), by, 0), color='#2b2e33')
            k.add('metal', rod((-leg, 0.20, 0), (leg, 0.20, 0), 0.012, 14), color=col)
        elif s == 1:
            col = k.accent('#23463a')
            bw, bh = w - 0.13, min(h * 0.58, (w - 0.13) * 0.72)
            by = h - 0.05 - bh / 2
            leg = w / 2 - 0.022
            with k.frame(at=(0, by, 0), rot=(-4, 0, 0)):
                fw = 0.052
                for q in (-1, 1):
                    k.add('oak', box(bw, fw, 0.026, 0.003, 2), at=(0, q * (bh / 2 - fw / 2), 0), grain='x')
                    k.add('oak', box(fw, bh - 2 * fw + 0.0006, 0.0252, 0.002, 1), at=(q * (bw / 2 - fw / 2), 0, 0), grain='y')
                for ry, dg in ((0, 3), (180, 2)):
                    with k.frame(rot=(0, ry, 0)):
                        k.add('concrete', plane(bw - 2 * fw + 0.004, bh - 2 * fw + 0.004), at=(0, 0, 0.008), color=col.shade(2.0), cull=False, crevice=0.4)
                        # the sponge was here: paler sweeps
                        for i in range(5):
                            x, y = k.r(-0.34, 0.30) * bw, k.r(-0.26, 0.26) * bh
                            a = np.linspace(-0.12, 0.12, 6) * bw
                            r = 0.030 + 0.02 * k.r()
                            up = [(x + q, y + 0.35 * abs(q) + r) for q in a]
                            dn = [(x + q, y + 0.35 * abs(q) - r) for q in a[::-1]]
                            k.add('concrete', poly(up + dn), at=(0, 0, 0.0084 + i * 0.00008), color=col.shade(2.0 + 0.16 * (i % 3 + 1)), cull=False, crevice=0)
                        with k.frame(at=(0, 0, 0.0088)):
                            hnd = _Hand(k, bw - 2 * fw - 0.05, bh - 2 * fw - 0.04, width=0.0058, slot='paper', wobble=0.0022, caps=False)
                            _DIAGRAMS[(dg + turn) % 4 if dg == 3 else 2](hnd, ('#e9e7de', '#e9a79a', '#d9d08a', '#a9c6da'))
                            hnd.done()
                    for q in (-1, 1):
                        for r in (-1, 1):
                            with k.frame(at=(q * (bw / 2 - fw / 2), r * (bh / 2 - fw / 2), 0), rot=(0, ry, 0)):
                                k.add('brass', cyl(0.0052, 0.003, seg=10, axis='z', caps='top', bevel=0.0008), at=(0, 0, 0.0137))
                _marker_tray(k, bw * 0.90, -bh / 2 - 0.012, 0.012, WHITE, chalk=True)
            for sx in (-1, 1):
                k.add('oak', box(0.040, h - 0.03, 0.034, 0.003, 2), at=(sx * leg, 0.03 + (h - 0.03) / 2, 0), grain='y', uvo=(0.3 * sx, 0.2))
                foot = round_poly([(-d / 2, 0), (-d / 2 + 0.09, 0), (-d / 2 + 0.11, 0.016), (d / 2 - 0.11, 0.016), (d / 2 - 0.09, 0), (d / 2, 0), (d / 2, 0.026), (0.05, 0.062), (-0.05, 0.062), (-d / 2, 0.026)], [0.004, 0.004, 0.012, 0.012, 0.004, 0.004, 0.012, 0.02, 0.02, 0.012], 3)
                k.add('oak', prism(foot, 0.044, 0.003, 2).rot(y=90), at=(sx * leg, 0, 0), grain='z', uv='box')
                k.add('brass', cyl(0.015, 0.0065, seg=18, bevel=0.0015, axis='x'), at=(sx * (leg + 0.0215), by, 0))
                k.add('brass', cyl(0.007, 0.050, seg=10, axis='x'), at=(sx * (leg - 0.036), by, 0))
                for sz in (-1, 1):
                    k.add('oak', bar((sx * leg, 0.052, sz * 0.155), (sx * leg, 0.27, sz * 0.012), 0.022, 0.026, 0.002, up=(1, 0, 0)), grain=None)
            for y, hh in ((0.30, 0.060),):
                k.add('oak', box(2 * leg - 0.040, hh, 0.022, 0.003, 2), at=(0, y, 0), grain='x')
                for sx in (-1, 1):
                    k.add('oak', box(0.052, 0.030, 0.012, 0.0015, 1), at=(sx * leg, y, 0), color=grey(0.8))
        elif s == 2:
            col = k.accent('#17191c')
            p = 0.025
            gw, gh = w - 0.012, min(h * 0.62, w * 0.74)
            y1 = h - 0.004
            for sx in (-1, 1):  # A-frame side: bent square tube
                x = sx * (w / 2 - 0.16)
                path = fillet([(x, p / 2 + 0.006, d / 2 - 0.016), (x, p / 2 + 0.006, -d / 2 + 0.016)], 0.01, 2)
                k.add('paint', bar(path[0], path[-1], p, p, 0.003), color=col)
                k.add('paint', box(p, h - gh * 0.10 - p, p, 0.003, 1), at=(x, p + (h - gh * 0.10 - p) / 2, -0.020), color=col, grain='y')
                k.add('paint', bar((x, p, d / 2 - 0.10), (x, 0.34, -0.012), p * 0.8, p * 0.8, 0.003, up=(1, 0, 0)), color=col)
                for sz in (-1, 1):
                    with k.frame(at=(x, 0, sz * (d / 2 - 0.045))):
                        hw.glide(k, 0.014, 0.007)
                for yy in (h - gh * 0.16, h - gh * 0.86):  # stand-off discs through the glass
                    k.add('chrome', cyl(0.016, 0.034, seg=20, bevel=0.002, axis='z'), at=(x, yy, 0.004), color=C.steel)
                    k.add('chrome', cyl(0.018, 0.006, seg=22, bevel=0.002, axis='z', caps='top'), at=(x, yy, 0.0235), color=C.steel)
            k.add('paint', box(w - 0.32 - p, p, p, 0.003, 1), at=(0, 0.24, -0.020), color=col, grain='x')
            k.add('frost', prism(rrect(gw, gh, 0.012, 4), 0.008, 0.0012, 1), at=(0, y1 - gh / 2, 0.014), color=(0.86, 0.90, 0.90), uv='box', cull=False)
            with k.frame(at=(0, y1 - gh / 2, 0.0182)):
                hnd = _Hand(k, gw - 0.10, gh - 0.10, width=0.0060, both=False)
                _DIAGRAMS[(1 + turn) % 3](hnd, ('#1d3f8f', '#e0336b', '#0f8f66', '#e06a12'))
                hnd.done()
            with k.frame(at=(0, y1 - gh / 2, 0.0098)):  # the same ink, seen through the glass from behind
                st = {kk: [p for p in vv] for kk, vv in hnd.s.items()}
                for i, ((c, ww), q) in enumerate(st.items()):
                    k.add('plastic', ribbon(q, 0.0060 * ww).flip().move(z=-0.0004 - i * 0.0002), color=lin(c).shade(1.25), cull=False, crevice=0, uv='box')
            with k.frame(at=(0, y1 - gh - 0.004, 0.012)):
                for sx in (-1, 1):
                    k.add('paint', box(0.03, 0.05, 0.004, 0.001, 1), at=(sx * gw * 0.18, 0.012, -0.014), color=col)
                _marker_tray(k, gw * 0.46, -0.012, -0.012, '#2b2e33')
        else:
            col = k.accent('#ffffff')
            t = 0.018
            bw, bh = w - 0.004, h * 0.66
            y1 = h - 0.003
            a = math.degrees(math.atan2(d / 2 - 0.05, h * 0.92))
            for ry in (0, 180):
                with k.frame(rot=(0, ry, 0)):
                    for sx in (-1, 1):
                        A, B_ = np.array([sx * (w / 2 - 0.10), h - 0.03, 0.016]), np.array([sx * (w / 2 - 0.045), 0.0, d / 2 - 0.022])
                        k.add('birch', bar(A, B_ + np.array([0, 0.006, 0]), 0.045, t, 0.002, up=(0, 0.2, 1)), color=lin('#f3e6cd'), grain=None)
                        k.add('rubber', box(0.046, 0.008, 0.022, 0.002, 1), at=tuple(B_ + (0, 0.004, 0)), color=C.rubber)
                    k.add('birch', bar((-w / 2 + 0.06, h * 0.13, d / 2 * (0.87 * 0.90) + 0.0), (w / 2 - 0.06, h * 0.13, d / 2 * (0.87 * 0.90)), t, 0.045, 0.002), color=lin('#f3e6cd'), grain=None)
                    with k.frame(at=(0, y1, 0.030), rot=(-a, 0, 0)):
                        k.add('birch', box(bw, bh, 0.012, 0.0015, 1), at=(0, -bh / 2, 0), color=lin('#f6ead4'), grain='x', faces={q: 'ply' for q in ('px', 'nx', 'py', 'ny')})
                        k.add('paint', plane(bw - 0.05, bh - 0.05), at=(0, -bh / 2, 0.0066), color=col.shade(0.86), cull=False, crevice=0.3)
                        for sx in (-1, 1):
                            for q in (-0.03, -bh + 0.03):
                                k.add('metal', cyl(0.0062, 0.003, seg=12, axis='z', caps='top', bevel=0.0008), at=(sx * (w / 2 - 0.085 + 0.02 * (-q / bh)), q, 0.0072), color='#b9bec4')
                        with k.frame(at=(0, -bh / 2, 0.0072)):
                            _kanban(k, bw - 0.09, bh - 0.09, (0 if ry == 0 else 1) + turn)
            k.add('metal', cyl(0.006, w - 0.16, seg=10, axis='x'), at=(0, h - 0.028, 0), color='#9aa0a6')
            for sx in (-1, 1):
                p0 = np.array([sx * (w / 2 - 0.068), h * 0.44, 0])
                zz = (d / 2) * 0.55
                k.add('fabric', tube(hw.drape(p0 + (0, 0, -zz), p0 + (0, 0, zz), 0.035, 6), 0.0036, 6, smooth=4), color='#d8cdb4')


def _kanban(k: Kit, W, H, side: int) -> None:
    """Columns of sticky notes. The one that matters has been there longest."""
    b = _Hand(k, W, H, width=0.0050)
    heads = (('TO DO', 'DOING', 'DONE-ISH', 'GONE') if side % 2 == 0 else ('IDEAS', 'BAD IDEAS', 'APPROVED'))
    n = len(heads)
    cw = W / n
    s = min(H * 0.050, cw * 0.15)
    for i, t in enumerate(heads):
        b.txt(t, s, -W / 2 + cw * (i + 0.5), H / 2 - s * 1.2, INK, 1.2)
        if i:
            b.line([(-W / 2 + cw * i, H / 2 - s * 0.4), (-W / 2 + cw * i, -H / 2 + 0.01)], INK, 0.8)
    b.line([(-W / 2, H / 2 - s * 1.9), (W / 2, H / 2 - s * 1.85)], INK, 0.8)
    b.done()
    words = (('RENAME', 'THINGS'), ('SHRINK', 'BUDGET'), ('ALIGN', 'STARS'), ('FIND', 'BOB'), ('MOVE', 'NEEDLE'), ('ASK', 'WHY'), ('STOP', 'ASKING'), ('LUNCH',), ('FIX DOOR', '(BIGGER)'), ('LEVERAGE', 'LEVERS'), ('ROUND', 'CIRCLE'), ('MOVE', 'NOTES'))
    sz = min(0.078, cw * 0.40)
    rows = max(2, int((H - s * 2.6) / (sz * 1.22)))
    cnt = (0.85, 0.5, 0.42, 0.12) if side % 2 == 0 else (0.6, 0.95, 0.05)
    q = k.ri(0, 11)
    for i in range(n):
        m = max(1, round(cnt[i] * rows * 2))
        for j in range(m):
            r, c = j // 2, j % 2
            x = -W / 2 + cw * (i + (0.27 if c == 0 else 0.73)) + k.r(-0.006, 0.006)
            y = H / 2 - s * 2.5 - sz * (0.55 + r * 1.22) + k.r(-0.006, 0.006)
            sticky(k, sz, (x, y, 0.0010), (0, 0, k.r(-6, 6)), STICKY[(j * 3 + i + (k.r() < 0.3)) % 5], words[(q + j * 5 + i * 3) % 12] if (j + i) % 3 != 1 else None, curl=k.r(0.08, 0.26))


# ───────────────────────────── screens ─────────────────────────────

_UI = dict(bg=(0.010, 0.016, 0.026), panel=(0.026, 0.038, 0.056), text=(0.80, 0.84, 0.88), dim=(0.20, 0.25, 0.31), teal=(0.10, 0.62, 0.56), coral=(1.05, 0.22, 0.10), mustard=(0.95, 0.52, 0.08), green=(0.12, 0.70, 0.28))


def _screen_art(k: Kit, W, H, idx: int) -> None:
    """Sharp picture drawn in light (frame: centre of the screen). For screens without a label."""
    U = _UI
    lay = [0.0]

    def up():
        lay[0] += 0.0006  # what lies on what: 24 bits of depth resolve 0.45 mm at 15 m

    def g(geo, c):
        ink(k, geo, tuple(q * 1.15 for q in c), slot='glow', lift=0.0002 + lay[0])

    def t(s, size, x, y, c, align='left', bold=0.15, small=0.8):
        g(ribbon([p + (x, y) for p in text(s, size, align=align, small=small)[0]], size * bold, caps=False), c)
    g(rect(-W / 2, -H / 2, W / 2, H / 2), U['bg'])
    up()
    m = min(W, H) * 0.055
    x0, x1, y0, y1 = -W / 2 + m, W / 2 - m, -H / 2 + m, H / 2 - m
    u = H * 0.1
    if idx % 4 == 0:  # velocity board
        t('SCOPE, LIVE', u * 0.62, x0, y1 - u * 0.62, U['text'])
        g(poly(ellipse(u * 0.26, u * 0.26, 16)).move(x1 - u * 0.15, y1 - u * 0.30, 0), U['coral'])
        t('REC', u * 0.38, x1 - u * 0.45, y1 - u * 0.49, U['dim'], 'right')
        pw = (x1 - x0) * 0.60
        yt = y1 - u * 1.3
        g(rect(x0, y0 + u * 1.1, x0 + pw, yt), U['panel'])
        px = np.linspace(x0 + u * 0.4, x0 + pw - u * 0.4, 13)
        base = y0 + u * 1.5
        hh = yt - base - u * 0.6
        rx = x0 + pw + u * 0.45
        for i in range(3):
            ph = (yt - y0 - u * 1.1 - u * 0.5) / 3
            g(rect(rx, yt - i * (ph + u * 0.25) - ph, x1, yt - i * (ph + u * 0.25)), U['panel'])
        up()
        g(ribbon([np.array([(px[0], base + hh * f), (px[-1], base + hh * f)]) for f in (0.0, 0.25, 0.5, 0.75, 1.0)], u * 0.022, caps=False), U['dim'])
        cur = np.array([0.10, 0.14, 0.12, 0.20, 0.19, 0.28, 0.34, 0.33, 0.46, 0.58, 0.66, 0.84, 1.02])
        up()
        g(join([Geo([(px[i], base, 0), (px[i + 1], base, 0), (px[i + 1], base + hh * cur[i + 1], 0), (px[i], base + hh * cur[i], 0)], [(0, 1, 2, 3)], sharp=80) for i in range(12)]), tuple(q * 0.16 for q in U['coral']))
        up()
        g(ribbon([np.stack([px, base + hh * cur], 1)], u * 0.10), U['coral'])
        up()
        g(ribbon([np.array([(px[0] + (px[-1] - px[0]) * a, base + hh * (0.55 - 0.45 * a)), (px[0] + (px[-1] - px[0]) * (a + 0.05), base + hh * (0.55 - 0.45 * (a + 0.05)))]) for a in np.arange(0, 0.95, 0.09)], u * 0.05, caps=False), U['teal'])
        rx = x0 + pw + u * 0.45
        for i, (a, b, c) in enumerate((('SCOPE', '+318%', U['coral']), ('BUDGET', '= 0', U['mustard']), ('MORALE', 'OK', U['green']))):
            ph = (yt - y0 - u * 1.1 - u * 0.5) / 3
            y = yt - i * (ph + u * 0.25)
            t(a, u * 0.32, rx + u * 0.3, y - u * 0.56, U['dim'])
            t(b, min(ph * 0.38, (x1 - rx - u * 0.6) / text(b, 1)[1]), rx + u * 0.3, y - ph + u * 0.32, c, bold=0.17, small=1)
        news = 'BREAKING: EVERYTHING IS A PRIORITY  \u00b7  Q3 MOVED TO Q5'
        t(news, min(u * 0.40, (x1 - x0) / text(news, 1.0)[1]), x0, y0 + u * 0.15, U['text'])
    elif idx % 4 == 1:  # room booking
        t('ROOM 4.1', u * 1.25, x0, y1 - u * 1.35, U['text'], bold=0.13)
        t('09:41', u * 1.25, x1, y1 - u * 1.35, U['teal'], 'right', 0.11)
        rows = (('09:00', 'STAND-UP (SEATED)', 0.5, U['teal']), ('09:30', 'MEETING ABOUT MEETINGS', 2.0, U['coral']), ('11:30', 'PRE-LUNCH ALIGNMENT', 0.5, U['mustard']), ('12:00', 'LUNCH (TENTATIVE)', 0.35, U['dim']), ('12:20', 'MEETING ABOUT LUNCH', 1.0, U['coral']))
        y = y1 - u * 2.05
        tot = sum(r[2] ** 0.5 for r in rows)
        room = y - y0
        for a, b, w_, c in rows:
            rh = room * w_ ** 0.5 / tot
            lay[0] = 0.0006
            g(rect(x0 + u * 1.75, y - rh + u * 0.12, x1, y), U['panel'])
            up()
            g(rect(x0 + u * 1.75, y - rh + u * 0.12, x0 + u * 1.87, y), c)
            s = min(u * 0.52, rh * 0.45)
            t(a, u * 0.38, x0, y - u * 0.62, U['dim'])
            t(b, min(s, (x1 - x0 - u * 2.6) / text(b, 1)[1]), x0 + u * 2.2, y - rh * 0.5 - s * 0.42 + u * 0.06, U['text'])
            y -= rh
    elif idx % 4 == 2:  # house mark over a vanishing grid
        vy = u * 0.6
        st = []
        for i in range(-7, 8):
            xb = i * W * 0.16
            xa = i * W * 0.016
            f = 1.0 if abs(xb) <= W / 2 else (W / 2 - abs(xa)) / (abs(xb) - abs(xa))
            st.append(np.array([(xa, vy - u * 0.9), (xa + (xb - xa) * f, vy - u * 0.9 + (-H / 2 - vy + u * 0.9) * f)]))
        for j in range(1, 8):
            y = vy - u * 0.9 - (H / 2 + vy - u * 0.9) * (j / 7) ** 2.2
            xe = min(W / 2, W * 0.112 + (W * 1.12 - W * 0.112) * (j / 7) ** 2.2)
            st.append(np.array([(-xe, y), (xe, y)]))
        hz_ = -u * 2.05
        st = [np.array([(a + (b - a) * np.clip((hz_ - a[1]) / (b[1] - a[1]), 0, 1)) if a[1] > hz_ else a, b]) if a[1] != b[1] else s_ for s_ in st for a, b in [s_] if b[1] < hz_ - u * 0.05]
        g(ribbon(st, u * 0.03, caps=False), tuple(q * 0.55 for q in U['teal']))
        g(ribbon([p + (0, u * 1.7) for p in mark(u * 2.6)], u * 0.34, caps=False), U['coral'])
        s = min(u * 0.80, W * 0.80 / text('PARALLAX & PARTNERS', 1.0, small=1)[1])
        t('PARALLAX & PARTNERS', s, 0, -u * 1.05, U['text'], 'center', 0.15, 1)
        t('CLOSER THAN WE APPEAR', s * 0.52, 0, -u * 1.05 - s * 0.95, U['dim'], 'center', 0.14, 1)
    else:  # security desk
        t('THREAT LEVEL', u * 0.45, x0, y1 - u * 0.5, U['dim'])
        t('BEIGE', u * 1.05, x0, y1 - u * 1.85, (0.75, 0.62, 0.40), bold=0.17, small=1)
        cw = (x1 - x0 - u * 0.4) / 2
        for i, n_ in enumerate(('CAM 1 LOBBY', 'CAM 2 LOBBY AGAIN', 'CAM 3 CAM 2', 'CAM 4 NO')):
            cx, ch = x0 + (i % 2) * (cw + u * 0.4), (y1 - u * 2.4 - y0 - u * 0.35) / 2
            cy = y0 + (1 - i // 2) * (ch + u * 0.35)
            lay[0] = 0.0006
            g(rect(cx, cy, cx + cw, cy + ch), (0.022, 0.040, 0.040) if i < 3 else (0.03, 0.03, 0.03))
            up()
            if i < 3:  # a corridor in perspective
                a, b, vx, vy = cw * 0.5, ch * 0.5, cx + cw * (0.42, 0.60, 0.5)[i], cy + ch * 0.56
                cor = [(cx, cy), (cx + cw, cy), (cx + cw, cy + ch), (cx, cy + ch)]
                f = 0.26
                inn = [(vx + (p[0] - vx) * f, vy + (p[1] - vy) * f) for p in cor]
                g(ribbon([np.array([p, q]) for p, q in zip(cor, inn)] + [np.array(inn + inn[:1])], u * 0.035, caps=False), (0.10, 0.24, 0.22))
                up()
                g(rect(vx - ch * 0.03, vy - ch * 0.10, vx + ch * 0.03, vy + ch * 0.03), U['coral'] if i == 1 else (0.2, 0.42, 0.38))
            else:
                g(ribbon([np.array([(cx + cw * 0.3, cy + ch * 0.3), (cx + cw * 0.7, cy + ch * 0.7)]), np.array([(cx + cw * 0.7, cy + ch * 0.3), (cx + cw * 0.3, cy + ch * 0.7)])], u * 0.05), U['dim'])
            t(n_, u * 0.30, cx + u * 0.18, cy + ch - u * 0.50, U['text'])
        t('BADGE. BAG. BELT. BUDGET.', u * 0.42, x1, y1 - u * 1.80, U['mustard'], 'right')


def _screen_slides(k: Kit, W, H, idx: int) -> None:
    """What the meeting-room screens show when a level gives them no text: 0 burndown, 1 all-hands slide, 2 dashboard, 3 video call.
    Drawn, not printed: a cell of the atlas has 3 mm per pixel on a big screen."""
    U = _UI
    z = [0.0]
    dz = 0.0003 if idx == 3 else 0.0006  # the 24-bit depth buffer resolves 0.2 mm at 10 m, 0.45 mm at 15 m

    def up():
        z[0] += dz

    def g(geo, c):
        ink(k, geo, tuple(q * 1.1 for q in c), slot='glow', lift=0.0002 + z[0])

    def t(s, size, x, y, c, align='left', bold=0.15, small=1.0):
        g(ribbon([p + (x, y) for p in text(s, size, align=align, small=small)[0]], size * bold, caps=False), c)

    def fit(s, size, room, small=1.0):
        return min(size, room / text(s, 1.0, small=small)[1])

    def ground(c0, c1, x0=-W / 2, y0=-H / 2, x1=W / 2, y1=H / 2):  # vertical gradient
        a, b = np.array(c0, float), np.array(c1, float)
        m = sheet([[(x, y0 + (y1 - y0) * j / 6, 0) for x in (x0, x1)] for j in range(7)], sharp=80)
        f = np.repeat(np.clip((m.v[m.lv][:, 1] - y0) / (y1 - y0), 0, 1)[:, None], 3, 1)
        k.add('glow', m, at=(0, 0, 0.0002 + z[0]), color=(1.0, 1.0, 1.0), cull=False, crevice=0, vcol=lambda p_, n_: a + (b - a) * f)
    m = min(W, H) * 0.06
    x0, x1, y0, y1 = -W / 2 + m, W / 2 - m, -H / 2 + m, H / 2 - m
    u = H * 0.1
    if idx == 0:
        ground((0.007, 0.010, 0.018), (0.016, 0.024, 0.040))
        up()
        t('SPRINT 42', u * 0.80, x0, y1 - u * 0.80, U['text'], bold=0.17)
        t('BURNDOWN', u * 0.80, x0 + text('SPRINT 42 ', u * 0.80, small=1)[1] + u * 0.18, y1 - u * 0.80, U['coral'], bold=0.17)
        t('DAY 9 OF 10', u * 0.42, x1, y1 - u * 0.62, U['dim'], 'right')
        cx0, cx1, cy0, cy1 = x0 + u * 0.95, x1 - u * 0.2, y0 + u * 1.35, y1 - u * 1.45
        X, Y = lambda q: cx0 + (cx1 - cx0) * q, lambda q: cy0 + (cy1 - cy0) * q
        g(ribbon([np.array([(cx0, Y(q)), (cx1, Y(q))]) for q in np.linspace(0, 1, 6)], u * 0.018, caps=False), (0.055, 0.075, 0.105))
        for q, s in ((0.0, '0'), (0.4, '40'), (0.8, '80')):
            t(s, u * 0.30, cx0 - u * 0.18, Y(q) - u * 0.15, U['dim'], 'right')
        for i in range(10):
            t(str(i + 1), u * 0.28, X(i / 9), cy0 - u * 0.52, U['dim'], 'center')
        re = np.array([0.80, 0.77, 0.74, 0.70, 0.735, 0.80, 0.80, 0.86, 0.94, 1.0])
        idl = np.array([0.86 - 0.86 * i / 9 for i in range(10)])
        up()
        g(join([Geo([(X(i / 9), Y(max(idl[i], 0)), 0), (X((i + 1) / 9), Y(max(idl[i + 1], 0)), 0), (X((i + 1) / 9), Y(re[i + 1]), 0), (X(i / 9), Y(re[i]), 0)], [(0, 1, 2, 3)], sharp=80) for i in range(1, 9)]), (0.16, 0.030, 0.016))
        up()
        g(ribbon([np.array([(X(a), Y(0.86 - 0.86 * a)), (X(a + 0.028), Y(0.86 - 0.86 * (a + 0.028)))]) for a in np.arange(0, 0.97, 0.05)], u * 0.055, caps=False), (0.16, 0.38, 0.85))
        g(ribbon([np.array([(X(i / 9), Y(re[i])) for i in range(10)])], u * 0.105), U['coral'])
        up()
        g(join([poly(ellipse(u * 0.21, u * 0.21, 12)).move(X(i / 9), Y(re[i]), 0) for i in range(10)]), (1.1, 0.62, 0.50))
        t('PLAN', u * 0.40, X(0.60), Y(0.20), (0.30, 0.52, 0.95))
        t('REALITY', u * 0.40, X(0.56), Y(0.62), (1.05, 0.42, 0.28))
        t('NOTE: THE CHART IS FINE. IT IS THE LINE THAT IS WRONG.', fit('NOTE: THE CHART IS FINE. IT IS THE LINE THAT IS WRONG.', u * 0.34, (x1 - x0) * 0.92), x0, y0 - u * 0.02, U['dim'], bold=0.14)
    elif idx == 1:
        ground((0.010, 0.016, 0.036), (0.030, 0.046, 0.088))
        up()
        # a square seen in perspective, once more and once more, towards the sun
        R = H * 0.74
        cx, cy = x1 - R * 0.456, H * 0.015
        g(poly(ellipse(R * 0.62, R * 0.62, 44)).move(cx + R * 0.05, cy + R * 0.02, 0), (0.95, 0.30, 0.14))
        up()
        for i, c in enumerate(((0.05, 0.40, 0.38), (0.06, 0.28, 0.30), (0.05, 0.19, 0.23), (0.045, 0.125, 0.17), (0.035, 0.080, 0.125))):
            s = R * (1.06 - 0.185 * i)
            g(ribbon([p + (cx + R * 0.028 * i, cy) for p in mark(s)], s * 0.050), c)
        up()
        sz = fit('Q4 ALL-HANDS', u * 1.55, W * 0.44)
        yt = H * 0.10
        g(rect(x0, yt - sz * 1.95, x0 + sz * 0.14, yt + sz * 1.05), U['teal'])
        xx = x0 + sz * 0.42
        t('Q4 ALL-HANDS', sz, xx, yt, U['text'], bold=0.18)
        t('DOING MORE WITH MORE SCOPE', fit('DOING MORE WITH MORE SCOPE', sz * 0.46, W * 0.44), xx, yt - sz * 0.82, (0.42, 0.50, 0.62), bold=0.15)
        t('PARALLAX & PARTNERS', fit('PARALLAX & PARTNERS', sz * 0.34, W * 0.36), xx, yt - sz * 1.55, U['teal'], bold=0.17)
        foot = 'SLIDE 1 OF 214.  QUESTIONS WILL BE COLLECTED, NOT ANSWERED.'
        t(foot, fit(foot, u * 0.32, W * 0.52), x0, y0, (0.27, 0.33, 0.42), bold=0.14)
    elif idx == 2:
        ground((0.006, 0.010, 0.017), (0.012, 0.019, 0.031))
        up()
        g(rect(-W / 2, H / 2 - u * 0.10, W / 2, H / 2), U['teal'])
        t('FLOOR STATUS', u * 0.52, x0, y1 - u * 0.62, U['text'], bold=0.17)
        t('UPDATED: SOON', u * 0.32, x1, y1 - u * 0.54, U['dim'], 'right')
        gap = u * 0.24
        cw = (x1 - x0 - 2 * gap) / 3
        ky1, ky0 = y1 - u * 1.05, y1 - u * 3.35
        for i, (a, b, c, sp) in enumerate((('VELOCITY', '42', U['teal'], (0.2, 0.35, 0.3, 0.5, 0.42, 0.6)), ('SCOPE', '+318%', U['coral'], (0.1, 0.16, 0.3, 0.44, 0.7, 1.0)), ('MORALE', 'OK', U['mustard'], (0.5, 0.5, 0.52, 0.5, 0.48, 0.5)))):
            a0 = x0 + i * (cw + gap)
            g(poly([(q[0] + a0 + cw / 2, q[1] + (ky0 + ky1) / 2) for q in rrect(cw, ky1 - ky0, u * 0.16, 3)]), U['panel'])
        ly1, lw = ky0 - gap, (x1 - x0) * 0.60
        for a, b in ((x0, x0 + lw), (x0 + lw + gap, x1)):
            g(poly([(q[0] + (a + b) / 2, q[1] + (y0 + ly1) / 2) for q in rrect(b - a, ly1 - y0, u * 0.16, 3)]), U['panel'])
        up()
        for i, (a, b, c, sp) in enumerate((('VELOCITY', '42', U['teal'], (0.2, 0.35, 0.3, 0.5, 0.42, 0.6)), ('SCOPE', '+318%', U['coral'], (0.1, 0.16, 0.3, 0.44, 0.7, 1.0)), ('MORALE', 'OK', U['mustard'], (0.5, 0.5, 0.52, 0.5, 0.48, 0.5)))):
            a0 = x0 + i * (cw + gap)
            t(a, u * 0.34, a0 + u * 0.28, ky1 - u * 0.62, (0.34, 0.41, 0.50))
            t(b, fit(b, u * 1.02, cw * 0.56), a0 + u * 0.28, ky0 + u * 0.38, c, bold=0.17)
            bx = a0 + cw * 0.70
            g(join([rect(bx + q * cw * 0.042, ky0 + u * 0.38, bx + q * cw * 0.042 + cw * 0.028, ky0 + u * 0.38 + u * 1.2 * v_) for q, v_ in enumerate(sp)]), tuple(q * 0.55 for q in c))
        X, Y = lambda q: x0 + u * 0.4 + (lw - u * 0.8) * q, lambda q: y0 + u * 0.45 + (ly1 - y0 - u * 1.0) * q
        g(ribbon([np.array([(X(0), Y(q)), (X(1), Y(q))]) for q in (0, 0.25, 0.5, 0.75, 1.0)], u * 0.018, caps=False), (0.070, 0.095, 0.130))
        a_, b_ = np.array([0.18, 0.40, 0.30, 0.52, 0.44, 0.62, 0.50, 0.70, 0.60, 0.84, 0.72, 0.80]), np.array([0.04, 0.05, 0.05, 0.08, 0.12, 0.17, 0.25, 0.36, 0.50, 0.68, 0.88, 1.06])
        q = np.linspace(0, 1, 12)
        up()
        g(join([Geo([(X(q[i]), Y(0), 0), (X(q[i + 1]), Y(0), 0), (X(q[i + 1]), Y(b_[i + 1]), 0), (X(q[i]), Y(b_[i]), 0)], [(0, 1, 2, 3)], sharp=80) for i in range(11)]), (0.12, 0.030, 0.020))
        up()
        g(ribbon([np.stack([X(q), Y(a_)], 1)], u * 0.075), U['teal'])
        up()
        g(ribbon([np.stack([X(q), Y(b_)], 1)], u * 0.085), U['coral'])
        cx, cy = (x0 + lw + gap + x1) / 2, (y0 + ly1) / 2 + u * 0.30
        R = min((x1 - x0 - lw - gap) * 0.34, (ly1 - y0) * 0.33)
        for i, (a, b, c) in enumerate(((92, 262, U['coral']), (266, 352, U['mustard']), (356, 448, U['teal']))):
            an = np.linspace(a, b, 24) * DEG
            g(ribbon([np.stack([cx + R * np.cos(an), cy + R * np.sin(an)], 1)], R * 0.36, caps=False), c)
        t('99%', R * 0.42, cx, cy - R * 0.20, U['text'], 'center', bold=0.17)
        t('OF TIME: MEETINGS', fit('OF TIME: MEETINGS', u * 0.32, (x1 - x0 - lw - gap) * 0.84), cx, y0 + u * 0.32, (0.34, 0.41, 0.50), 'center')
    else:
        ground((0.006, 0.008, 0.012), (0.010, 0.013, 0.019))
        up()
        z_ = z[0]
        gap, bar = u * 0.16, u * 1.05
        tw, th = (W - 3 * gap) / 2, (H - bar - 2 * gap) / 2
        people = (('BOB', (0.24, 0.10, 0.055), (0.030, 0.017, 0.010), (0.075, 0.13, 0.22), (0.10, 0.17, 0.20)), ('BOB (ALSO)', (0.62, 0.36, 0.22), (0.22, 0.09, 0.03), (0.50, 0.42, 0.28), (0.30, 0.24, 0.16)),
                  ("BOB'S PHONE", (0.45, 0.24, 0.13), (0.012, 0.010, 0.010), (0.20, 0.07, 0.06), (0.12, 0.11, 0.10)), ('YOU (MUTED)', (0.70, 0.46, 0.33), (0.10, 0.10, 0.11), (0.05, 0.24, 0.23), (0.16, 0.20, 0.26)))
        for i, (nm, skin, hair, shirt, wall) in enumerate(people):
            ax, ay = -W / 2 + gap + (i % 2) * (tw + gap), H / 2 - gap - th - (i // 2) * (th + gap)
            cx = ax + tw * (0.5, 0.46, 0.60, 0.52)[i]
            S = th * (1.0, 1.0, 1.75, 1.05)[i]
            base = ay - (0, 0, th * 0.62, 0)[i]  # one of them films his forehead
            clip = lambda pts: [(min(max(x, ax), ax + tw), min(max(y, ay), ay + th)) for x, y in pts]
            z[0] = z_
            ground(tuple(q * 0.55 for q in wall), wall, ax, ay, ax + tw, ay + th)
            up()
            if i == 0:  # shelf
                g(join([rect(ax, ay + th * q, ax + tw * 0.34, ay + th * (q + 0.02)) for q in (0.46, 0.74)]), (0.20, 0.13, 0.07))
                g(join([rect(ax + tw * (0.02 + 0.034 * j), ay + th * (0.48 if j < 8 else 0.76), ax + tw * (0.046 + 0.034 * j), ay + th * ((0.48 if j < 8 else 0.76) + 0.12 + 0.05 * ((j * 7) % 3))) for j in range(8)]), (0.30, 0.10, 0.06))
            elif i == 1:  # a beach nobody believes
                g(rect(ax, ay, ax + tw, ay + th * 0.34), (0.62, 0.50, 0.30))
                g(rect(ax, ay + th * 0.34, ax + tw, ay + th * 0.52), (0.05, 0.36, 0.44))
                g(rect(ax, ay + th * 0.52, ax + tw, ay + th), (0.28, 0.52, 0.72))
                up()
                g(poly(ellipse(th * 0.17, th * 0.17, 18)).move(ax + tw * 0.82, ay + th * 0.80, 0), (1.05, 0.86, 0.42))
            elif i == 2:  # ceiling
                g(join([poly(clip([(ax + tw * 0.08, ay + th * 0.98), (ax + tw * 0.36, ay + th * 0.98), (ax + tw * 0.30, ay + th * 0.74), (ax + tw * 0.10, ay + th * 0.74)]))]), (0.85, 0.84, 0.78))
            elif i == 3:
                g(rect(ax + tw * 0.70, ay + th * 0.42, ax + tw * 0.93, ay + th * 0.90), (0.42, 0.55, 0.66))
                up()
                g(join([rect(ax + tw * 0.70, ay + th * 0.65, ax + tw * 0.93, ay + th * 0.665), rect(ax + tw * 0.810, ay + th * 0.42, ax + tw * 0.820, ay + th * 0.90)]), (0.08, 0.09, 0.11))
            sh = round_poly([(-0.42, 0.0), (0.42, 0.0), (0.38, 0.20), (0.26, 0.285), (0.10, 0.33), (-0.10, 0.33), (-0.26, 0.285), (-0.38, 0.20)], [0, 0, 0.08, 0.06, 0.03, 0.03, 0.06, 0.08], 3)
            z[0] = z_ + dz * 2

            def put(pts, c):
                up()
                g(poly(clip([(cx + x * S, base + y * S) for x, y in pts])), c)
            if i != 2:
                put(sh, shirt)
                put([(-0.075, 0.30), (0.075, 0.30), (0.065, 0.46), (-0.065, 0.46)], tuple(q * 0.72 for q in skin))
            put([(0.0 + 0.150 * math.cos(a), 0.60 + 0.195 * math.sin(a)) for a in np.linspace(0, TAU, 22, endpoint=False)], hair)
            put([(0.0 + 0.128 * math.cos(a), 0.565 + 0.172 * math.sin(a)) for a in np.linspace(0, TAU, 22, endpoint=False)], skin)
            put([(0.142 * math.cos(a), 0.655 + 0.130 * math.sin(a)) for a in np.linspace(12 * DEG, 168 * DEG, 12)] + [(-0.10, 0.665), (0.03, 0.70)], hair)
            up()
            g(join([poly(clip([(cx + (s * 0.050 + 0.0115 * math.cos(a)) * S, base + (0.565 + 0.0125 * math.sin(a)) * S) for a in np.linspace(0, TAU, 8, endpoint=False)])) for s in (-1, 1)]), (0.018, 0.013, 0.012))
            if i != 2:
                g(ribbon([np.array([(cx - 0.030 * S, base + 0.485 * S), (cx + (0.034 if i != 1 else 0.040) * S, base + (0.485 if i != 1 else 0.497) * S)])], 0.0095 * S), tuple(q * 0.38 for q in skin))
            up()
            if i == 1:
                g(ribbon([np.array([(cx + (s * 0.052 + 0.034 * math.cos(a)) * S, base + (0.565 + 0.030 * math.sin(a)) * S) for a in np.linspace(0, TAU, 13)]) for s in (-1, 1)], 0.007 * S, caps=False), (0.020, 0.018, 0.018))
            tg = u * 0.34
            wd = text(nm, tg, small=1)[1]
            g(rect(ax + u * 0.14, ay + u * 0.12, ax + u * 0.42 + wd, ay + u * 0.68), (0.010, 0.012, 0.016))
            up()
            t(nm, tg, ax + u * 0.28, ay + u * 0.23, U['text'], bold=0.15)
            if i == 0:
                g(ribbon([np.array([(ax, ay), (ax + tw, ay), (ax + tw, ay + th), (ax, ay + th), (ax, ay)])], u * 0.09, caps=False), U['teal'])
        by = -H / 2 + bar * 0.48
        z[0] = z_
        for j, (s, c) in enumerate((('MUTE', U['coral']), ('CAM', (0.10, 0.13, 0.17)), ('NOD', (0.10, 0.13, 0.17)), ('LEAVE (NO)', (0.62, 0.07, 0.05)))):
            bw = u * (1.5 if j < 3 else 2.7)
            bx = (-3.6 + j * 1.75 + (0.62 if j == 3 else 0)) * u + u * 0.35
            g(poly([(q[0] + bx, q[1] + by) for q in rrect(bw, bar * 0.58, bar * 0.20, 3)]), c)
        up()
        for j, s in enumerate(('MUTE', 'CAM', 'NOD', 'LEAVE (NO)')):
            bx = (-3.6 + j * 1.75 + (0.62 if j == 3 else 0)) * u + u * 0.35
            t(s, u * 0.27, bx, by - u * 0.135, U['text'], 'center', bold=0.16)
        t('1:47:03', u * 0.40, x0, by - u * 0.20, U['text'])
        t('THIS COULD HAVE BEEN A MEMO', fit('THIS COULD HAVE BEEN A MEMO', u * 0.30, W * 0.19), x1, by - u * 0.15, U['dim'], 'right')


@kind('tvScreen', budget=9000)
def tv_screen(k: Kit) -> None:
    """Style v % 4: 0 slim black display · 1 video wall (tiles from the size) · 2 steel info display with visor and conduit · 3 oak-framed
    gallery screen with a cloth sound bar. v % 8 < 4 shows the level's `label`, without one a drawn picture (0 burndown, 1 all-hands slide,
    2 dashboard, 3 video call); 4‥7 ignore labels: 4 velocity board, 5 room booking, 6 house mark, 7 security desk. Deep, tall boxes get a rolling stand.
    `color` = frame / housing / sound bar cloth."""
    w, h, d, v = k.w, k.h, k.d, k.v
    s = v % 4
    k.gap = 0.05
    col = k.accent('#24272b', '#1a1c1f', '#4a5750', '#b9b2a2')
    stand = d > 0.3 and h > w * 0.9
    H = min(h * 0.5, w * 0.60) if stand else h
    T = min(0.034, d * 0.7) if not stand else 0.036
    y = (h / 2 - H / 2) if stand else 0.0
    zf = d / 2 - 0.002 if not stand else 0.050
    if s in (1, 2) and not stand:
        zf = d / 2 - (0.004 if s == 1 else 0.014)

    def picture(W, HH, yy, z):
        with k.frame(at=(0, yy, z)):
            if v % 8 < 4:
                _screen_slides(k, W, HH, s)
                k.decal('', W, HH, at=(0, 0, 0.0030 if s != 3 else 0.0046), color=(1.15, 1.15, 1.15), label='screen')  # only with a level's own text
            else:
                _screen_art(k, W, HH, v)
    with k.frame(at=(0, y, 0)):
        if s == 0 or stand and s == 1:
            k.add('metal', prism(rrect(w, H, 0.007, 3), T, 0.0018, 2), at=(0, 0, zf - T / 2), color=col, uv='box', grain='x')
            k.add('gloss', poly(rrect(w - 0.005, H - 0.005, 0.005, 3)), at=(0, 0, zf + 0.0004), color='#040506', cull=False, crevice=0)
            bz, chin = 0.008, 0.016
            picture(w - 2 * bz, H - bz - chin, (chin - bz) / 2, zf + 0.0008)
            k.add('metal', prism(rrect(0.075, 0.006, 0.0015, 1), 0.0016).drop('nz'), at=(0, -H / 2 + 0.0075, zf + 0.0010), color='#6d737a')
            k.add('glow', plane(0.007, 0.0022), at=(w * 0.5 - 0.030, -H / 2 + 0.0075, zf + 0.0012), color=(2.0, 0.35, 0.20), cull=False, crevice=0)
        elif s == 1:
            nx, ny = max(1, round(w / 1.07)), max(1, round(h / 0.60))
            nx, ny = (nx, ny) if w > 1.9 else (2, 2)
            k.add('paint', box(w - 0.004, h - 0.004, T, 0.001, 1), at=(0, 0, zf - T / 2 - 0.004), color=col)
            k.add('gloss', plane(w, h), at=(0, 0, zf - 0.0032), color='#040506', cull=False, crevice=0)
            picture(w - 0.007, h - 0.007, 0, zf - 0.0028)
            for i in range(nx + 1):
                x = float(np.clip(-w / 2 + w * i / nx, -w / 2 + 0.002, w / 2 - 0.002))
                k.add('plastic', box(0.0044 if 0 < i < nx else 0.004, h, 0.006, 0.0008, 1).drop('nz'), at=(x, 0, zf - 0.0026), color='#0c0d0f', crevice=0)
            for j in range(ny + 1):
                yy = float(np.clip(-h / 2 + h * j / ny, -h / 2 + 0.002, h / 2 - 0.002))
                k.add('plastic', box(w, 0.0044 if 0 < j < ny else 0.004, 0.0056, 0.0008, 1).drop('nz'), at=(0, yy, zf - 0.0026), color='#0c0d0f', crevice=0)
            # one tile has a dead column; facilities knows
            tx, ty = -w / 2 + w / nx * 0.68, h / 2 - h / ny * 0.5
            k.add('glow', rect(-0.0009, -h / ny * 0.5 + 0.004, 0.0009, h / ny * 0.5 - 0.004), at=(tx, ty, zf + 0.0001), color=(0.7, 0.08, 0.55), cull=False, crevice=0)
            for sx in (-1, 1):  # wall rails
                k.add('metal', box(0.045, h * 0.86, d - T - 0.006), at=(sx * (w / 2 - 0.16), 0, -d / 2 + (d - T - 0.006) / 2 + 0.001), color='#7c838a')
        elif s == 2:
            k.add('paint', prism(rrect(w, H, 0.022, 4), T + 0.012, 0.005, 2, holes=[rrect(w - 0.066, H - 0.086, 0.010, 3)]), at=(0, 0, zf - (T + 0.012) / 2), color=col, uv='box')
            k.add('plastic', plane(w - 0.05, H - 0.07), at=(0, 0, zf - 0.014), color='#060708', cull=False, crevice=0)
            k.add('paint', plane(w - 0.05, H - 0.07).rot(y=180), at=(0, 0, zf - T - 0.006), color=col.shade(0.75), cull=False)
            picture(w - 0.076, H - 0.096, 0.004, zf - 0.013)
            k.add('paint', sheet([[(x, H / 2 - 0.040 + a, zf + b) for x in (-w / 2 + 0.018, w / 2 - 0.018)] for a, b in ((0.0, -0.002), (0.0035, 0.021), (0.0055, 0.021), (0.0055, -0.002))], sharp=30), color=col, cull=False)
            with k.frame(at=(0, -H / 2 + 0.018, zf + 0.0002)):
                hw.louvres(k, w * 0.42, 2, 0.008, 0.0034)
                k.add('metal', rect(-0.034, -0.0075, 0.034, 0.0075), at=(-w * 0.36, 0, 0.0004), color='#b9bec4', cull=False, crevice=0)
                write(k, 'UNIT 7 / INFORM ONLY', 0.0040, INK, at=(-w * 0.36, -0.002, 0.0006), align='center', bold=0.16)
                k.add('glow', plane(0.006, 0.006), at=(w * 0.36, 0, 0.0006), color=(0.3, 2.6, 0.8), cull=False, crevice=0)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    with k.frame(at=(sx * (w / 2 - 0.017), sy * (H / 2 - 0.018), zf + 0.0002)):
                        hw.screw(k, 0.0055, 'hex', '#9aa0a6')
            if not stand:
                k.add('metal', cyl(0.0125, 0.05, seg=14, caps='none'), at=(w * 0.32, H / 2 - 0.02, -d / 2 + 0.014), color='#8d949b')
                k.add('paint', box(w * 0.5, H * 0.5, max(0.004, d - T - 0.012)), at=(0, 0, -d / 2 + (d - T - 0.012) / 2), color='#2b2f33')
        else:
            sb = min(0.085, H * 0.11) if H > 0.5 else 0.0
            fh = H - (sb + 0.012 if sb else 0)
            fy = H / 2 - fh / 2
            fw = 0.024
            for sy in (-1, 1):
                k.add('oak', prism([(-w / 2, sy * fh / 2), (w / 2, sy * fh / 2), (w / 2 - fw, sy * (fh / 2 - fw)), (-w / 2 + fw, sy * (fh / 2 - fw))], T, 0.0016, 1), at=(0, fy, zf - T / 2), grain='x', uv='box', color=grey(0.92))
            for sx in (-1, 1):
                k.add('oak', prism([(sx * w / 2, -fh / 2), (sx * w / 2, fh / 2), (sx * (w / 2 - fw), fh / 2 - fw), (sx * (w / 2 - fw), -fh / 2 + fw)], T, 0.0016, 1), at=(0, fy, zf - T / 2), grain='y', uv='box', color=grey(1.0))
            k.add('gloss', plane(w - 2 * fw + 0.004, fh - 2 * fw + 0.004), at=(0, fy, zf - 0.007), color='#050607', cull=False, crevice=0)
            picture(w - 2 * fw - 0.010, fh - 2 * fw - 0.010, fy, zf - 0.0064)
            k.add('plastic', box(w - 0.05, fh - 0.05, 0.02), at=(0, fy, zf - T - 0.002), color='#1b1d20')
            if sb:
                bw = min(w * 0.72, 1.3)
                k.add('fabric', prism(rrect(bw, sb, sb * 0.32, 4), T, 0.007, 3), at=(0, -H / 2 + sb / 2, zf - T / 2), color=col, uv='box', grain='x')
                for sx in (-1, 1):
                    k.add('oak', prism(rrect(0.012, sb + 0.002, 0.004, 2), T + 0.002, 0.002, 1), at=(sx * (bw / 2 + 0.004), -H / 2 + sb / 2, zf - T / 2), uv='box', grain='y')
                k.add('glow', plane(0.004, 0.004), at=(bw * 0.44, -H / 2 + sb * 0.30, zf + 0.0006), color=(1.6, 1.6, 1.5), cull=False, crevice=0)
        if not stand and s in (0, 3):  # wall plate, cable drop behind the panel
            dd = max(0.004, d - T - 0.002)
            k.add('paint', box(min(0.42, w * 0.4), min(0.26, H * 0.4), dd), at=(0, 0, -d / 2 + dd / 2 + 0.0005), color='#2b2f33')
        # camera on top of meeting-room screens
        if stand:
            k.add('plastic', box(0.09, 0.024, 0.030, 0.009, 3), at=(0, H / 2 - 0.010, zf - T - 0.006), color='#17191c')
    if stand:
        yb = -h / 2
        with k.frame(at=(0, yb, 0)):
            mt = lin(C.graphite)
            zc = zf - T - 0.045
            k.add('plastic', box(w * 0.55, H * 0.52, 0.026, 0.010, 2), at=(0, h - H / 2, zf - T - 0.012), color='#1b1d20')
            with k.frame(at=(0, h - H / 2 + H * 0.10, zf - T - 0.0256), rot=(0, 180, 0)):
                hw.louvres(k, w * 0.36, 6, 0.010, 0.0036)
            for sx in (-1, 1):
                k.add('paint', box(0.040, h * 0.93 - 0.08, 0.030, 0.004, 2), at=(sx * 0.055, 0.08 + (h * 0.93 - 0.08) / 2, zc), color=mt, grain='y')
            k.add('paint', box(0.34, 0.05, 0.006, 0.001, 1), at=(0, h - H / 2 + H * 0.16, zc + 0.018), color=mt)
            k.add('paint', box(0.34, 0.05, 0.006, 0.001, 1), at=(0, h - H / 2 - H * 0.16, zc + 0.018), color=mt)
            fx = min(w * 0.36, 0.44)
            k.add('paint', box(2 * fx, 0.040, 0.050, 0.005, 2), at=(0, 0.085, zc), color=mt, grain='x')
            for sx in (-1, 1):
                k.add('paint', bar((sx * fx, 0.085, -d / 2 + 0.030), (sx * fx, 0.085, d / 2 - 0.030), 0.050, 0.030, 0.005), color=mt)
                for sz in (-1, 1):
                    k.add('plastic', box(0.052, 0.032, 0.012, 0.003, 1), at=(sx * fx, 0.085, sz * (d / 2 - 0.028)), color=C.black)
                    with k.frame(at=(sx * fx, 0, sz * (d / 2 - 0.045))):
                        hw.caster(k, 0.027, yaw=k.r(-60, 60) + (0 if sz > 0 else 180), brake=sz > 0, stem=0.012)
            sy = min(0.62, h - H - 0.10)
            if sy > 0.3:  # shelf with the remote nobody can find
                k.add('oak', slab(min(0.52, w * 0.5), 0.018, min(0.30, d * 0.55), 0.012, 0.002), at=(0, sy, zc + 0.10), grain='x')
                for sx in (-1, 1):
                    k.add('paint', prism([(0, 0), (0.11, 0), (0, -0.06)], 0.004, 0.0005, 1).rot(y=-90), at=(sx * 0.055, sy - 0.0095, zc + 0.014), color=mt)
                with k.frame(at=(0.10, sy + 0.009, zc + 0.12), rot=(-90, 24, 0)):
                    k.add('plastic', prism(rrect(0.042, 0.155, 0.012, 4), 0.016, 0.004, 2), at=(0, 0, 0.008), color='#1b1d20', uv='box')
                    for i in range(12):
                        k.add('rubber', poly(ellipse(0.0075, 0.0060, 8)), at=(-0.011 + (i % 3) * 0.011, 0.050 - (i // 3) * 0.015, 0.0163), color='#5a6068' if i else '#c2402e', cull=False, crevice=0)
            p = [(0.0, h - H * 0.62, zc - 0.012), (0.0, h * 0.42, zc - 0.020), (0.012, 0.16, zc - 0.022), (0.05, 0.02, zc - 0.05), (0.10, 0.006, -d / 2 + 0.03)]
            hw.cable(k, p, 0.0042, C.rubber, per=6, seg=7)
            hw.cable_ties(k, (0.004, h * 0.34, zc - 0.021), (0, 1, 0), 0.0050)


# ───────────────────────────── printers ─────────────────────────────

def _notice(k: Kit, w, h, lines, at, rot, *, tape='#d9c98a', tone='#efece4', cols=None) -> None:
    """Sheet with big hand lettering, taped at the top corners."""
    with k.frame(at=at, rot=rot):
        k.add('paper', sheet_paper(w, h, curl=0.007, corner=0.010), color=tone, cull=False, crevice=0.3)
        hnd = _Hand(k, w, h, width=0.0034, lift=0.0009, warp=on_sheet(w, h, 0.007, 0.010))
        tot = sum(f for _, f in lines)
        y = h * 0.42
        for i, (t, f) in enumerate(lines):
            room = h * 0.78 * f / tot
            sz = min(room * 0.74, w * 0.84 / text(t, 1.0)[1])
            y -= room
            hnd.txt(t, sz, 0, y + (room - sz) * 0.5, (cols or {}).get(i, INK), w=max(0.55, min(1.3, sz / 0.022)))
        hnd.done()
        for s in (-1, 1):
            k.add('paper', rect(-0.022, -0.008, 0.022, 0.008), at=(s * w * 0.44, h * 0.47, 0.0008), rot=(0, 0, -s * 38), color=tape, cull=False, crevice=0)


def _lead(k: Kit, pts, r=0.004, col: Col = C.rubber) -> None:
    """Mains lead that lies on the floor (y = 0) without dipping under it."""
    p = catmull(pts, 7)
    p[:, 1] = np.maximum(p[:, 1], r + 0.0002)
    k.add('rubber', tube(p, r, 7, smooth=0), color=col, uv='box', crevice=0.8)


def _office_printer(k: Kit, w, h, d, col: Color, dark: bool) -> None:
    """Multifunction machine: paper bank, output well with a jam, scanner, document feeder, tilting console."""
    shell = lin('#d2d3cf' if not dark else '#34383d')
    trim = lin('#3a3f45' if not dark else '#17191c')
    pale = shell.shade(0.90)
    up = min(0.50, h * 0.62)  # height of the engine; the rest is paper bank
    low = h - up
    floor_ = 0.0
    if low > 0.10:
        ch = 0.058
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.055), 0, sz * (d / 2 - 0.06))):
                    ch = hw.caster(k, 0.022, yaw=k.r(-60, 60) + (0 if sz > 0 else 180), brake=sz > 0, stem=0.008)
        bh = low - ch
        zd = d / 2 - 0.0125  # face of the drawers, a little behind the engine above
        k.add('paint', box(w - 0.008, bh, d - 0.036, 0.007, 2).drop('pz py'), at=(0, ch + bh / 2, -0.008), color=pale)
        k.add('plastic', plane(w - 0.03, bh - 0.004), at=(0, ch + bh / 2, zd - 0.024), color='#08090a', cull=False, crevice=0)
        for s in (-1, 1):  # corner posts of the frame
            k.add('plastic', box(0.021, bh - 0.001, 0.022, 0.0055, 3), at=(s * (w / 2 - 0.0145), ch + bh / 2, zd - 0.0135), color=shell, grain='y')
        k.add('plastic', box(w - 0.046, 0.016, 0.020, 0.002, 1), at=(0, ch + 0.008, zd - 0.0135), color=trim)
        y0 = ch + 0.018
        n = max(1, round((bh - 0.018) / 0.142))
        dh = (bh - 0.018) / n
        names = ('A4', 'A4 (SMALL)', 'A5', 'A6 (JUST IN CASE)', 'A7')
        fw, fh = w - 0.050, dh - 0.0040
        gw = min(0.150, fw * 0.34)
        for i in range(n):
            y = y0 + (bh - 0.018) - dh * (i + 0.5)
            out = 0.011 if i == 1 else 0.0  # never closes
            with k.frame(at=(0, y, zd - 0.0110 + out)):
                o = round_poly([(-fw / 2, -fh / 2), (fw / 2, -fh / 2), (fw / 2, fh / 2), (gw / 2 + 0.012, fh / 2), (gw / 2 - 0.004, fh / 2 - 0.024), (-gw / 2 + 0.004, fh / 2 - 0.024), (-gw / 2 - 0.012, fh / 2), (-fw / 2, fh / 2)], [0.004, 0.004, 0.004, 0.006, 0.010, 0.010, 0.006, 0.004], 3)
                k.add('plastic', prism(o, 0.022, 0.0032, 2), color=shell, uv='box')
                k.add('plastic', sheet([[(-gw / 2 - 0.010, yy, zz), (gw / 2 + 0.010, yy, zz)] for yy, zz in ((fh / 2 - 0.025, 0.0085), (fh / 2 - 0.019, -0.004), (fh / 2 + 0.0005, -0.010))], sharp=60), color=trim, cull=False, crevice=0.8)  # finger scoop
                if i == 1:
                    k.add('plastic', box(fw - 0.03, fh * 0.86, 0.02), at=(0, 0, -0.020), color='#8f9397')
                # gauge, numeral, size card
                k.add('plastic', prism(rrect(0.012, 0.054, 0.003, 3), 0.0012, 0.0004, 1).drop('nz'), at=(fw / 2 - 0.034, -fh * 0.06, 0.0113), color=trim, uv='box')
                k.add('gloss', poly(rrect(0.0070, 0.046, 0.0015, 2)), at=(fw / 2 - 0.034, -fh * 0.06, 0.0121), color='#0a0b0c', cull=False, crevice=0)
                k.add('plastic', rect(-0.0030, -0.021, 0.0030, -0.021 + 0.042 * (0.85, 0.12, 0.55, 0.9, 0.3)[i % 5]), at=(fw / 2 - 0.034, -fh * 0.06, 0.0125), color=col, cull=False, crevice=0)
                write(k, str(i + 1), 0.021, trim.shade(1.8) if dark else '#8d9398', at=(-fw / 2 + 0.020, -0.0105, 0.0110), bold=0.17, small=1)
                k.add('paper', rect(-0.030, -0.0085, 0.030, 0.0085), at=(-fw / 2 + 0.074, 0.0, 0.0113), color='#f1eee6', cull=False, crevice=0)
                t = names[i % 5]
                write(k, t, min(0.0085, 0.052 / text(t, 1.0)[1]), INK, at=(-fw / 2 + 0.074, -0.004, 0.0113), align='center', bold=0.17)
        for s in (-1, 1):  # flanks: folded panel, recessed lifting grips, inspection sticker
            with k.frame(at=(s * (w / 2 - 0.0040), ch + bh / 2, -0.012), rot=(0, 90 * s, 0)):
                k.add('paint', prism(rrect(d - 0.105, bh - 0.055, 0.010, 3), 0.0044, 0.0018, 1).drop('nz'), at=(0, 0, 0.0006), color=pale.shade(0.97), uv='box')
                with k.frame(at=(0, bh * 0.5 - 0.075, 0.0030)):
                    k.add('plastic', prism(rrect(0.128, 0.034, 0.008, 4), 0.0030, 0.0010, 1).drop('nz'), at=(0, 0, 0.0008), color=trim, uv='box')
                    k.add('plastic', poly(rrect(0.114, 0.022, 0.006, 3)), at=(0, -0.001, 0.0025), color='#060708', cull=False, crevice=0)
                    k.add('plastic', box(0.112, 0.005, 0.0016, 0.0006, 1), at=(0, 0.0085, 0.0028), color=trim.shade(1.5))
                if s > 0:
                    k.add('paper', poly(rrect(0.066, 0.044, 0.002, 1)), at=(-d * 0.22, -bh * 0.5 + 0.075, 0.0032), color='#e9c84a', cull=False, crevice=0)
                    write(k, 'INSPECTED', 0.0075, INK, at=(-d * 0.22, -bh * 0.5 + 0.082, 0.0034), align='center', bold=0.17)
                    write(k, 'FROM A DISTANCE', 0.0052, INK, at=(-d * 0.22, -bh * 0.5 + 0.067, 0.0034), align='center', bold=0.17)
        floor_ = low
    u = up / 0.50
    Y = lambda t: floor_ + t * u
    # engine block
    eng, well0, well1 = Y(0.115), Y(0.125), Y(0.255)
    k.add('plastic', box(w, 0.112 * u, d - 0.012, 0.010, 3), at=(0, floor_ + 0.002 + 0.056 * u, -0.002), color=shell, uv='box')
    k.add('plastic', box(w - 0.05, 0.004, 0.003), at=(0, floor_ + 0.064 * u, d / 2 - 0.0080), color=trim, crevice=0)  # front door joint
    k.add('plastic', prism(rrect(0.16, 0.020, 0.007, 3), 0.004, 0.0012, 1).drop('nz'), at=(w * 0.16, floor_ + 0.090 * u, d / 2 - 0.0076), color=trim, uv='box')
    ink(k, mark(0.024), col, 0.0034, at=(-w / 2 + 0.050, floor_ + 0.036 * u, d / 2 - 0.0082))
    # well: back wall, right column, left lip, sloping tray
    k.add('plastic', box(w - 0.02, well1 - eng + 0.02, 0.05), at=(0, (well1 + eng) / 2, -d / 2 + 0.036), color=trim)
    k.add('plastic', box(0.105, well1 - eng + 0.012, d - 0.040, 0.010, 2), at=(w / 2 - 0.0555, (well1 + eng) / 2, -0.012), color=shell, uv='box')
    k.add('plastic', box(0.030, well1 - eng + 0.012, d * 0.46, 0.008, 2), at=(-w / 2 + 0.018, (well1 + eng) / 2, -d * 0.24), color=shell, uv='box')
    tl = w - 0.128
    slope = 7.0
    with k.frame(at=(-0.045, eng + 0.0185, 0.004), rot=(0, 0, slope)):
        k.add('plastic', box(tl, 0.012, d - 0.055, 0.004, 1), color=trim)
        for i in range(5):
            k.add('plastic', box(tl * 0.86, 0.003, 0.004), at=(0, 0.0068, -d * 0.30 + i * d * 0.15), color=trim.shade(1.4))
        yy = 0.0075
        for i, (yaw, st) in enumerate(((1.5, 4), (-3.0, 2), (2.2, 0))):
            _flat(k, 0.285 * min(1, tl / 0.36), 0.205 * min(1, d / 0.5), yy + 0.0025 + i * 0.0016, x=-0.012 + 0.008 * i, z=0.02 + 0.01 * i, yaw=yaw, style=st, title='P. 1 OF 1 OF 400' if i == 2 else None)
        # the jam: a sheet that came out as an accordion
        nn = 9
        P = [[(tl / 2 + 0.030 - 0.150 * i / nn, 0.050 * u + (0.016 if i % 2 else -0.008) * (1 - i / nn * 0.45) - 0.0040 * i + 0.010 * math.sin(z * 17 + i), z) for i in range(nn + 1)] for z in np.linspace(0.135, -0.085, 5)]
        g = sheet(P, sharp=50)
        k.add('paper', _two(g, 0.0005), color='#efece4', cull=False, crevice=0.8)
    # scanner head
    sy0, sy1 = well1, Y(0.355)
    k.add('plastic', box(w, sy1 - sy0, d - 0.022, 0.012, 3), at=(0, (sy0 + sy1) / 2, -0.009), color=shell, uv='box')
    k.add('plastic', box(w + 0.0012, 0.006, d - 0.021, 0.001, 1), at=(0, sy0 + (sy1 - sy0) * 0.34, -0.009), color=col)
    k.add('plastic', plane(w - 0.05, d - 0.10, axis='y').flip(), at=(0, sy0 + 0.0004, -0.01), color=trim, cull=False)
    k.add('glow', rect(-0.05, -0.0015, 0.05, 0.0015), at=(-w * 0.18, sy0 + 0.009, d / 2 - 0.0194), color=(0.3, 1.5, 1.1), cull=False, crevice=0)
    # lid and document feeder
    k.add('plastic', box(w - 0.016, 0.020, d - 0.050, 0.007, 2), at=(0, sy1 + 0.011, -0.022), color=pale, uv='box')
    ay = sy1 + 0.021
    ah = h - ay - 0.004
    fw = w * 0.44
    fx = -w / 2 + 0.010 + fw / 2
    prof = round_poly([(-fw / 2, 0), (fw / 2, 0), (fw / 2, ah * 0.42), (fw * 0.10, ah * 0.92), (-fw * 0.34, ah), (-fw / 2, ah * 0.70)], [0.004, 0.004, 0.012, 0.03, 0.02, 0.016], 4)
    k.add('plastic', prism(prof, d - 0.115, 0.007, 2), at=(fx, ay, -0.040), color=shell, uv='box')
    k.add('plastic', box(fw * 0.62, 0.0018, d - 0.15), at=(fx - fw * 0.10, ay + ah * 0.955, -0.040), rot=(0, 0, -5), color=trim, crevice=0)
    with k.frame(at=(fx + fw * 0.44, ay + ah * 0.40, -0.040), rot=(0, 0, 9)):  # input tray with originals
        L = w / 2 - (fx + fw * 0.44) - 0.012
        k.add('plastic', box(L, 0.007, d - 0.17, 0.003, 1), at=(L / 2, 0, 0), color=pale)
        for s in (-1, 1):
            k.add('plastic', box(L * 0.34, 0.017, 0.005, 0.0015, 1), at=(L * 0.24, 0.011, s * 0.112), color=trim)
        _ream(k, L * 0.92 + 0.05, 0.005, 0.212, 0.0040, x=L * 0.44 - 0.03, yaw=0.8, lines=False)
        _flat(k, L * 0.92 + 0.05, 0.212, 0.0096, x=L * 0.44 - 0.03, yaw=0.8, style=2)
    # console
    cw_, cd_ = min(0.235, w * 0.42), 0.125
    with k.frame(at=(w / 2 - cw_ / 2 - 0.018, sy1 + 0.016, d / 2 - 0.036), rot=(-38, 0, 0)):  # looks up at whoever is waiting
        k.add('plastic', prism(rrect(cw_, cd_, 0.010, 4), 0.020, 0.005, 2), at=(0, 0, 0), color=trim, uv='box')
        k.add('gloss', poly(rrect(cw_ - 0.010, cd_ - 0.010, 0.007, 4)), at=(0, 0, 0.0104), color='#07080a', cull=False, crevice=0)
        sw, sh = cw_ * 0.62, cd_ * 0.72
        with k.frame(at=(-cw_ * 0.14, 0.004, 0.0108)):
            U = _UI
            ink(k, rect(-sw / 2, -sh / 2, sw / 2, sh / 2), (0.020, 0.050, 0.062), slot='glow', lift=0.0001)
            write(k, 'READY-ISH', sh * 0.17, tuple(q * 1.3 for q in U['teal']), at=(-sw * 0.44, sh * 0.22, 0.0002), slot='glow', bold=0.17, caps=False)
            write(k, 'TRAY 2: OPINIONS LOW', sh * 0.085, U['text'], at=(-sw * 0.44, sh * 0.02, 0.0002), slot='glow', bold=0.15, caps=False)
            for i, c in enumerate(('teal', 'mustard', 'coral')):
                ink(k, poly(rrect(sw * 0.26, sh * 0.24, 0.002, 2)), tuple(q * 0.45 for q in U[c]), at=(-sw * 0.31 + i * sw * 0.31, -sh * 0.27, 0), slot='glow', lift=0.0003)
        for i in range(9):
            k.add('rubber', poly(rrect(0.0095, 0.0075, 0.002, 2)), at=(cw_ * 0.29 + (i % 3) * 0.0125, 0.034 - (i // 3) * 0.0115, 0.0112), color='#6d747c', cull=False, crevice=0)
        k.add('plastic', cyl(0.0085, 0.004, seg=16, bevel=0.0012, axis='z', caps='top'), at=(cw_ * 0.345, -0.026, 0.0115), color='#2f9a5a')
        k.add('glow', poly(ellipse(0.0045, 0.0045, 10)), at=(cw_ * 0.345, -0.026, 0.0139), color=(0.4, 3.0, 1.0), cull=False, crevice=0, blink=(0.35, 0.4))
    # sides: bypass flap, vents; back: cover, mains lead
    for s in (-1, 1):
        with k.frame(at=(s * (w / 2 + 0.0002), floor_ + 0.058 * u, 0), rot=(0, 90 * s, 0)):
            if s > 0:
                k.add('plastic', prism(rrect(d * 0.56, 0.082 * u, 0.006, 3), 0.004, 0.0014, 1).drop('nz'), at=(0.02, 0, 0.0008), color=pale, uv='box')
                k.add('plastic', prism(rrect(0.070, 0.014, 0.005, 3), 0.0010).drop('nz'), at=(0.02, 0.026 * u, 0.0030), color=trim, uv='box', cull=False)
            else:
                hw.louvres(k, d * 0.40, 7, 0.0098, 0.0042)
    k.add('plastic', prism(rrect(w * 0.7, 0.10 * u, 0.008, 3), 0.004, 0.001, 1).drop('pz'), at=(0, floor_ + 0.058 * u, -d / 2 + 0.0045), color=pale, uv='box')
    _lead(k, [(w * 0.36, floor_ + 0.03, -d / 2 + 0.010), (w * 0.38, floor_ * 0.8 + 0.01, -d / 2 + 0.004), (w * 0.37, floor_ * 0.35 + 0.005, -d / 2 + 0.006), (w * 0.30, 0.0045, -d / 2 + 0.012), (w * 0.12, 0.0042, -d / 2 + 0.006)], 0.0040, C.rubber)
    if low > 0.3 and not dark:
        bh = low - 0.06
        _notice(k, 0.21, 0.148, (('OUT OF ORDER', 1.0), ('SINCE Q2', 0.62)), (-w * 0.10, Y(0.355) - 0.072, d / 2 - 0.0194), (0, 0, -2.4), cols={0: '#b8261f'})
    elif dark and w > 0.5:
        _notice(k, 0.15, 0.105, (('THIS PRINTER', 0.7), ('IS LISTENING', 1.0)), (-w * 0.22, Y(0.355) - 0.056, d / 2 - 0.0194), (0, 0, 2.0), tone='#e9dfae')


def _copier_1984(k: Kit, w, h, d, col: Color) -> None:
    """Beige copier on its cupboard: book under the lid, green light, a sorter that has seen things."""
    brown, dk = '#5b4230', '#2a221b'
    side = min(0.20, w - 0.50) if w >= 0.68 else 0.0
    bw = w - side - (0.028 if side else 0.0)
    bx = w / 2 - bw / 2
    ub = min(0.44, h * 0.5)
    low = h - ub
    # cupboard
    ch = 0.0
    for sx in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(bx + sx * (bw / 2 - 0.055), 0, sz * (d / 2 - 0.065))):
                ch = hw.caster(k, 0.022, yaw=k.r(-60, 60) + (0 if sz > 0 else 180), stem=0.006, hood='#4a4038')
    H = low - ch - 0.004
    k.add('paint', box(bw - 0.024, H, d - 0.044, 0.004, 2).drop('pz'), at=(bx, ch + H / 2, -0.010), color=col.shade(0.92))
    k.add('plastic', plane(bw - 0.034, H - 0.01), at=(bx, ch + H / 2, d / 2 - 0.042), color='#0d0a08', cull=False, crevice=0)
    cas = 0.086 if H > 0.42 else 0.0
    nc = 2 if H > 0.52 else 1 if cas else 0
    for i in range(nc):  # paper drawers with a smoked window and a pressed grip
        y = ch + H - cas * (i + 0.5) - 0.002
        with k.frame(at=(bx, y, d / 2 - 0.022)):
            cw_ = bw - 0.030
            k.add('plastic', prism(rrect(cw_, cas - 0.005, 0.005, 3), 0.026, 0.0035, 3), at=(0, 0, 0), color=col.shade(1.0 if i == 0 else 0.97), uv='box')
            k.add('plastic', prism(rrect(0.150, 0.030, 0.006, 3), 0.0030, 0.0010, 1, holes=[rrect(0.138, 0.018, 0.004, 3)]).drop('nz'), at=(0, 0.004, 0.0140), color=brown, uv='box')
            k.add('plastic', poly(rrect(0.140, 0.020, 0.004, 3)), at=(0, 0.004, 0.0133), color='#120c08', cull=False, crevice=0)
            k.add('gloss', poly(rrect(0.012, 0.046, 0.003, 2)), at=(cw_ / 2 - 0.034, 0, 0.0133), color='#1c130c', cull=False, crevice=0)
            k.add('paper', rect(-0.0042, -0.020, 0.0042, -0.020 + (0.030, 0.006)[i]), at=(cw_ / 2 - 0.034, 0, 0.0137), color='#e9e4d6', cull=False, crevice=0)
            k.add('paper', rect(-0.030, -0.009, 0.030, 0.009), at=(-cw_ / 2 + 0.050, 0.002, 0.0134), color='#efe7d0', cull=False, crevice=0)
            write(k, ('TRAY I', 'TRAY II')[i], 0.0085, '#5b3a24', at=(-cw_ / 2 + 0.050, -0.0022, 0.0134), align='center', bold=0.17)
    H = H - nc * cas - (0.004 if nc else 0)
    for s in (-1, 1):  # teak laminate doors in a painted frame, brown edge band
        dw = (bw - 0.030) / 2
        with k.frame(at=(bx + s * dw / 2, ch + H / 2, d / 2 - 0.036)):
            k.add('plastic', prism(rrect(dw - 0.003, H - 0.010, 0.003, 2), 0.018, 0.0022, 1), at=(0, 0, 0), color=brown, uv='box')
            k.add('walnut', prism(rrect(dw - 0.011, H - 0.018, 0.0015, 1), 0.002).drop('nz'), at=(0, 0, 0.0086), color=lin('#ffe2bd').shade(1.45), uv='box', grain='y', uvo=(0.2 + 0.3 * s, 0.4))
        with k.frame(at=(bx + s * 0.036, ch + H - 0.075, d / 2 - 0.0250)):
            hw.recessed_pull(k, 0.026, 0.070, 0.012, color=dk)
    with k.frame(at=(bx + bw * 0.5 - 0.040, ch + H - 0.070, d / 2 - 0.0252)):
        hw.cam_lock(k, 0.0085)
    # body with a brown belt and a sloping control panel
    y0 = low
    yb = y0 + ub * 0.60
    k.add('plastic', box(bw, ub * 0.60 - 0.075, d - 0.010, 0.012, 3), at=(bx, y0 + ub * 0.30 - 0.0375, -0.003), color=col, uv='box')
    k.add('plastic', box(bw + 0.001, ub * 0.12, d - 0.009, 0.004, 1), at=(bx, y0 + ub * 0.10, -0.003), color=brown, uv='box')
    ps = round_poly([(d / 2 - 0.006, yb - 0.10), (d / 2 - 0.004, yb - 0.055), (d / 2 - 0.110, yb + 0.030), (-d / 2 + 0.004, yb + 0.030), (-d / 2 + 0.004, yb - 0.10)], [0.004, 0.010, 0.010, 0.012, 0.004], 3)
    k.add('plastic', prism([(-z, y) for z, y in ps], bw - 0.002, 0.004, 1).rot(y=90), at=(bx, 0, 0), color=col, uv='box')
    a = math.degrees(math.atan2(0.085, 0.106))
    with k.frame(at=(bx, yb - 0.0125, d / 2 - 0.057), rot=(-90 + a, 0, 0)):
        pw = bw - 0.050
        k.add('plastic', poly(rrect(pw, 0.098, 0.006, 3)), at=(0, 0, 0.0012), color=brown, cull=False, crevice=0)
        k.add('gloss', poly(rrect(0.070, 0.036, 0.003, 2)), at=(-pw * 0.02, 0.012, 0.0018), color='#170605', cull=False, crevice=0)
        write(k, '99', 0.0235, (3.4, 0.35, 0.16), at=(-pw * 0.02 + 0.002, 0.0005, 0.0020), slot='glow', align='center', bold=0.15, slant=0.08)
        for i in range(12):
            k.add('plastic', prism(rrect(0.014, 0.011, 0.002, 2), 0.005, 0.0012, 1).drop('nz'), at=(pw * 0.17 + (i % 3) * 0.018, 0.026 - (i // 3) * 0.0152, 0.0030), color='#e9e1cd', uv='box')
        for c, x, r in (('#2e8b4f', 0.40, 0.017), ('#b33a26', 0.40 + 0.034 / pw, 0.0095)):
            if x * pw + r < pw / 2:
                k.add('gloss', cyl(r, 0.010, seg=22, bevel=0.0026, axis='z', caps='top'), at=(pw * x, -0.004, 0.0050), color=c)
        write(k, 'COPY', 0.0055, '#e9e1cd', at=(pw * 0.40, 0.022, 0.0014), align='center', bold=0.17)
        for i in range(3):
            k.add('plastic', prism(rrect(0.032, 0.013, 0.003, 2), 0.006, 0.0014, 1).drop('nz'), at=(-pw * 0.40 + i * 0.040, 0.020, 0.0032), color=('#d9a441', '#e9e1cd', '#e9e1cd')[i], uv='box')
            write(k, ('BIG', 'SAME', 'TINY')[i], 0.0048, '#e9e1cd', at=(-pw * 0.40 + i * 0.040, 0.001, 0.0014), align='center', bold=0.17)
        write(k, 'PARALLAX REPRO 84', 0.0062, '#c9a36a', at=(-pw * 0.47, -0.030, 0.0014), bold=0.18)
    # glass, light, a book, the lid that no longer closes
    gy = yb + 0.0305
    gd = d - 0.150
    k.add('plastic', box(bw - 0.030, 0.006, gd, 0.002, 1), at=(bx, gy + 0.002, -d / 2 + gd / 2 + 0.014), color=dk)
    k.add('glow', rect(-bw / 2 + 0.05, -gd / 2 + 0.03, bw / 2 - 0.05, gd / 2 - 0.006).rot(x=-90), at=(bx, gy + 0.0056, -d / 2 + gd / 2 + 0.014), color=(0.9, 2.6, 1.4), cull=False)
    with k.frame(at=(bx - bw * 0.05, gy + 0.0065, -d / 2 + gd * 0.58), rot=(0, 4, 0)):
        ww, dd, t = min(0.30, bw * 0.62), 0.21, 0.020
        for s in (-1, 1):  # open book face down
            with k.frame(rot=(0, 0, s * 4)):
                k.add('paper', box(ww / 2, t * 0.62, dd), at=(s * ww / 4, t * 0.45, 0), color='#ddd4be')
                k.add('paper', box(ww / 2 + 0.004, 0.0026, dd + 0.008, 0.0008, 1), at=(s * ww / 4, t * 0.80, 0), color='#7a2f27')
        k.add('paper', box(0.018, 0.004, dd + 0.008, 0.0012, 1), at=(0, t * 0.80, 0), color='#6a2820')
    tilt = 11.0
    with k.frame(at=(bx, gy + 0.010, -d / 2 + 0.012), rot=(-tilt, 0, 0)):
        lt = 0.026
        k.add('plastic', prism(rrect(bw - 0.012, gd + 0.006, 0.014, 4), lt, 0.007, 3).rot(x=-90), at=(0, lt / 2 + 0.004, gd / 2), color=brown, uv='box')
        k.add('paper', rect(-bw / 2 + 0.02, -gd / 2 + 0.01, bw / 2 - 0.02, gd / 2 - 0.01).rot(x=90), at=(0, 0.0036, gd / 2), color='#f3f1ea', cull=False)
        for sx in (-1, 1):
            k.add('plastic', box(0.050, 0.020, 0.030, 0.004, 2), at=(sx * bw * 0.30, 0.008, 0.006), color=dk)
        k.add('plastic', prism(rrect(0.13, 0.018, 0.006, 3), 0.010, 0.003, 2), at=(0, lt * 0.55, gd + 0.006), color=dk, uv='box')
    # cassette on the right, sorter on the left
    if side:
        x0 = -w / 2
        n = 9
        ty0, ty1 = low * 0.62, h - 0.10
        for sz in (-1, 1):
            k.add('plastic', box(0.050, ty1 - ty0 + 0.05, 0.016, 0.004, 1), at=(x0 + side - 0.012, (ty0 + ty1) / 2, sz * (d * 0.31)), color=brown)
        for i in range(n):
            y = ty0 + (ty1 - ty0) * i / (n - 1)
            with k.frame(at=(x0 + side - 0.010, y, 0), rot=(0, 0, -16)):
                k.add('plastic', box(side - 0.012, 0.0035, d * 0.58, 0.001, 1), at=(-(side - 0.012) / 2, 0, 0), color=col.shade(0.96))
                if i in (0, 2, 3, 6, 8):
                    t = (0.016, 0, 0.007, 0.010, 0, 0, 0.004, 0, 0.012)[i]
                    k.add('paper', box(side * 0.92, t, d * 0.46), at=(-side * 0.47, 0.002 + t / 2, k.r(-0.01, 0.01)), rot=(0, k.r(-2, 2), 0), color='#e9e4d6')
        for sx in (0.35, 0.85):
            k.add('metal', rod((x0 + side * sx, ty0 - 0.02, d * 0.295), (x0 + side * sx, ty1 + 0.02, d * 0.295), 0.0032, 7), color='#9aa0a6')
        k.add('plastic', box(0.050, 0.060, d * 0.64, 0.006, 2), at=(x0 + side - 0.014, ty0 - 0.03, 0), color=brown)
    fz = d / 2 - 0.0080
    fy, fh = y0 + ub * 0.265, ub * 0.21
    k.add('plastic', prism(rrect(bw * 0.60, fh, 0.005, 3), 0.004, 0.0014, 1).drop('nz'), at=(bx - bw * 0.155, fy, fz + 0.0010), color=col.shade(0.94), uv='box')  # toner flap
    k.add('plastic', prism(rrect(0.090, 0.016, 0.005, 3), 0.0024, 0.0008, 1).drop('nz'), at=(bx - bw * 0.155, fy + fh * 0.5 - 0.013, fz + 0.0036), color=brown, uv='box')
    write(k, 'TONER: BROWN ONLY', 0.0078, '#8a6a48', at=(bx - bw * 0.155 - bw * 0.27, fy - fh * 0.30, fz + 0.0032), bold=0.16)
    with k.frame(at=(bx + bw * 0.325, fy + fh * 0.12, fz + 0.0010)):  # mechanical counter that was never reset
        k.add('plastic', prism(rrect(0.098, 0.036, 0.004, 2), 0.0040, 0.0012, 1).drop('nz'), at=(0, 0, 0.0010), color=dk, uv='box')
        for i, t in enumerate('999999'):
            k.add('paper', rect(-0.0058, -0.0095, 0.0058, 0.0095), at=(-0.0325 + i * 0.013, 0, 0.0033), color='#efe7d0' if i < 5 else '#b8402a', cull=False, crevice=0)
            write(k, t, 0.0118, INK if i < 5 else '#efe7d0', at=(-0.0325 + i * 0.013, -0.0059, 0.0033), align='center', bold=0.16, small=1)
    write(k, 'COPIES, SO FAR', 0.0066, '#8a6a48', at=(bx + bw * 0.325, fy - fh * 0.30, fz + 0.0002), align='center', bold=0.16)
    for s in (-1, 1):
        with k.frame(at=(bx + s * (bw / 2 + 0.0002), y0 + ub * 0.30, -d * 0.10), rot=(0, 90 * s, 0)):
            hw.louvres(k, d * 0.42, 6, 0.0110, 0.0050)
    _notice(k, 0.17, 0.115, (('1 COPY = 1 COPY', 0.8), ('NO ENLARGING STAFF', 1.0)), (bx + bw * 0.16, ch + H * 0.58, d / 2 - 0.0264), (0, 0, 1.8), tone='#e8dcb8')
    _lead(k, [(bx + bw * 0.3, y0 + 0.04, -d / 2 + 0.008), (bx + bw * 0.33, low * 0.5, -d / 2 + 0.006), (bx + bw * 0.28, 0.005, -d / 2 + 0.010), (bx, 0.0045, -d / 2 + 0.006)], 0.0042, '#4a4038')


def _dot_matrix(k: Kit, w, h, d, col: Color) -> None:
    """Line printer on a tube stand: box of fan-fold below, paper up through the platen, down into the basket behind."""
    shell, dk = lin('#d9cfb6'), '#2b2620'
    pw, ph, pd = w - 0.036, 0.150, min(0.36, d * 0.62)
    arch = min(0.19, h * 0.19)
    top = h - arch - ph
    # stand: two bent loops, shelf, casters
    r = 0.0125
    fx = w / 2 - 0.028
    ch = 0.0
    for s in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(s * fx, 0, sz * (d / 2 - 0.040))):
                ch = hw.caster(k, 0.021, yaw=k.r(-60, 60) + (0 if sz > 0 else 180), stem=0.008)
        y0 = ch + r
        k.add('paint', rod((s * fx, y0, d / 2 - 0.018), (s * fx, y0, -d / 2 + 0.018), r, 12), color=col)
        up = fillet([(s * fx, y0, d * 0.02 - 0.12), (s * fx, top - r, d * 0.02 - 0.12), (s * fx, top - r, d * 0.02 + 0.14)], 0.05, 5)
        k.add('paint', tube(up, r, 12, smooth=0), color=col)
        k.add('paint', rod((s * fx, y0, d * 0.02 + 0.10), (s * fx, top * 0.55, d * 0.02 - 0.115), 0.008, 9), color=col)
    sh = max(ch + 0.05, top * 0.26)
    k.add('paint', rod((-fx, sh - 0.012, d * 0.02 - 0.12), (fx, sh - 0.012, d * 0.02 - 0.12), 0.009, 10), color=col)
    k.add('paint', slab(2 * fx + 0.01, 0.014, d * 0.72, 0.010, 0.002), at=(0, sh, d * 0.05), color=col.shade(0.9))
    k.add('paint', slab(2 * fx + 0.02, 0.016, pd + 0.02, 0.012, 0.002), at=(0, top + 0.004, 0.02), color=col.shade(0.9))
    # paper supply
    bw, bd, bh = min(0.42, w * 0.76), 0.26, min(0.17, top * 0.34)
    bz = d * 0.06
    k.add('cardboard', box(bw, bh, bd).drop('py ny'), at=(0, sh + 0.007 + bh / 2, bz), color=grey(1.05), grain='x')
    k.add('cardboard', box(bw - 0.005, bh, bd - 0.005).drop('py ny').flip(), at=(0, sh + 0.007 + bh / 2, bz), color=grey(0.86), grain='x')
    for s in (-1, 1):
        with k.frame(at=(0, sh + 0.007 + bh, bz + s * bd / 2), rot=(s * -52, 0, 0)):
            k.add('cardboard', box(bw - 0.002, 0.0035, 0.075), at=(0, 0, s * 0.0375), color=grey(1.08), grain='x', faces={'pz' if s > 0 else 'nz': 'corrugated'})
    k.add('paper', box(bw - 0.012, 0.02, bd - 0.012).drop('ny'), at=(0, sh + 0.007 + bh * 0.72, bz), color='#ece8da')
    write(k, 'PAPER, ENDLESS', 0.016, dk, at=(0, sh + 0.007 + bh * 0.56, bz + bd / 2 + 0.0004), align='center', bold=0.18)
    write(k, 'THIS WAY UP, PROBABLY', 0.0095, dk, at=(0, sh + 0.007 + bh * 0.30, bz + bd / 2 + 0.0004), align='center', bold=0.17)
    # printer body: low wedge with a smoked cover
    y0 = top + 0.013
    zc = 0.020
    prof = round_poly([(pd / 2, 0), (pd / 2, ph * 0.34), (pd * 0.30, ph * 0.72), (pd * 0.02, ph * 0.92), (-pd * 0.30, ph * 0.92), (-pd / 2, ph * 0.60), (-pd / 2, 0)], [0.006, 0.014, 0.010, 0.012, 0.03, 0.02, 0.006], 4)
    k.add('plastic', prism([(-z, y) for z, y in prof], pw, 0.004, 2).rot(y=90), at=(0, y0, zc), color=shell, uv='box')
    for s in (-1, 1):
        k.add('plastic', cyl(0.021, 0.014, seg=22, bevel=0.002, axis='x'), at=(s * (pw / 2 + 0.0065), y0 + ph * 0.55, zc - pd * 0.10), color=dk)
    a = math.degrees(math.atan2(ph * 0.20, pd * 0.28))
    with k.frame(at=(-pw * 0.02, y0 + ph * 0.828, zc + pd * 0.155), rot=(-90 + a, 0, 0)):
        k.add('plastic', poly(rrect(pw * 0.80, 0.088, 0.004, 2)), at=(0, 0, 0.0010), color='#0f0c09', cull=False, crevice=0)
        k.add('chrome', cyl(0.0045, pw * 0.78, seg=10, axis='x', caps='none'), at=(0, -0.012, 0.004), color=C.steel)
        k.add('plastic', box(0.052, 0.040, 0.018, 0.003, 1), at=(-pw * 0.12, -0.002, 0.009), color='#3a332b')
        k.add('fabric', sweep(rrect(0.010, 0.0012), [(-pw * 0.12 + 0.02, -0.004, 0.014), (0.03, -0.010, 0.013), (pw * 0.22, -0.018, 0.012), (pw * 0.30, -0.030, 0.006)], up=(0, 1, 0)), color='#17130f', cull=False)
        k.add('clear', poly(rrect(pw * 0.82, 0.094, 0.004, 2)), at=(0, 0, 0.021), color=(0.055, 0.045, 0.035), cull=False, crevice=0)
        for s in (-1, 1):
            k.add('plastic', box(0.008, 0.094, 0.022, 0.002, 1), at=(s * pw * 0.41, 0, 0.0105), color=shell.shade(0.9))
    # keys on the front lip
    with k.frame(at=(pw * 0.30, y0 + ph * 0.52, zc + pd * 0.402), rot=(-42, 0, 0)):
        for i, c in enumerate(('#e9e1cd', '#e9e1cd', '#b8562e')):
            k.add('plastic', prism(rrect(0.024, 0.013, 0.002, 2), 0.006, 0.0014, 1).drop('nz'), at=(-0.030 + i * 0.030, 0, 0.0028), color=c, uv='box')
        k.add('glow', plane(0.004, 0.004), at=(-0.056, 0, 0.0012), color=(2.8, 0.5, 0.1), cull=False, crevice=0)
        write(k, 'ON-ISH', 0.0046, '#5b4a36', at=(-0.118, -0.002, 0.0006), bold=0.17)
    ink(k, mark(0.018), '#8a5a36', 0.0026, at=(-pw * 0.40, y0 + ph * 0.18, zc + pd / 2 + 0.0002))
    write(k, 'LINE WRITER 132', 0.0072, '#5b4a36', at=(-pw * 0.40 + 0.018, y0 + ph * 0.18 - 0.0036, zc + pd / 2 + 0.0002), bold=0.16)
    # the paper web: out of the platen, over, down behind into the basket
    wp = min(0.36, pw * 0.72)
    zp = zc - pd * 0.02
    path = catmull([(y0 + ph * 0.86, zp), (y0 + ph + arch * 0.48, zp - 0.012), (h - 0.004, zp - 0.085), (h - 0.030, zp - 0.168), (y0 + ph * 0.55, -d / 2 + 0.040), (top - 0.10, -d / 2 + 0.028), (top * 0.52, -d / 2 + 0.030)], 5)
    P = np.array([[(x, y, z) for x in (-wp / 2, wp / 2)] for y, z in path])
    g = sheet(P, sharp=80)
    g = g.flip() if g.face_normals()[0][0, 2] < 0 else g
    k.add('paper', g, color='#efebdd', cull=False, crevice=0.2)
    gn = g.vertex_normals()
    k.add('paper', g.deform(lambda p: p - gn * 0.0005).flip(), color='#e7e2d2', cull=False, crevice=0.2)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    T = np.gradient(path, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]

    def lay(q, off=0.0008):
        def f(p):
            y = np.interp(p[:, 1], L, path[:, 0]); z = np.interp(p[:, 1], L, path[:, 1])
            ty = np.interp(p[:, 1], L, T[:, 0]); tz = np.interp(p[:, 1], L, T[:, 1])
            return np.stack([p[:, 0], y - tz * off * 1.0, z + ty * off], 1)
        return q.deform(f)
    bars, holes, txt = [], [], []
    for i in range(int(L[-1] / 0.0254)):
        s0 = 0.006 + i * 0.0254
        if s0 + 0.0127 < L[-1]:
            bars.append(rect(-wp / 2 + 0.018, s0, wp / 2 - 0.018, s0 + 0.0127))
        for q in (0.004, 0.0167):
            for s in (-1, 1):
                holes.append(poly(ellipse(0.0044, 0.0044, 6)).move(s * (wp / 2 - 0.0075), s0 + q, 0))
        for q in range(3):
            x = -wp / 2 + 0.026
            if i in (3, 4) and q == 1:
                txt += [p + (x, s0 + 0.002) for p in text(('ERROR 0x5C0PE', 'ERROR: NO ERROR')[i - 3], 0.0075, track=0.3)[0]]
                break
            for c in range(6):
                if k.r() < 0.8:
                    txt.append(np.array([(x + c * (wp - 0.05) / 6, s0 + 0.003 + q * 0.0085), (x + c * (wp - 0.05) / 6 + k.r(0.012, 0.036), s0 + 0.003 + q * 0.0085)]))
    k.add('paper', lay(join(bars)), color='#a9c9a4', cull=False, crevice=0)
    ink(k, lay(join(holes), 0.0012), '#4c473d', lift=0)
    ink(k, lay(ribbon(txt, 0.0012, caps=False), 0.0014), '#3d3f45', lift=0)
    # wire basket behind catches it
    by0, by1 = top * 0.36, top * 0.60
    for y in (by0, (by0 + by1) / 2, by1):
        k.add('metal', tube(fillet([(-wp / 2 - 0.02, y, -d / 2 + 0.14), (-wp / 2 - 0.02, y, -d / 2 + 0.006), (wp / 2 + 0.02, y, -d / 2 + 0.006), (wp / 2 + 0.02, y, -d / 2 + 0.14)], 0.02, 3), 0.0024, 6, smooth=0), color='#9aa0a6')
    for i in range(7):
        x = -wp / 2 - 0.01 + (wp + 0.02) * i / 6
        k.add('metal', tube([(x, by1, -d / 2 + 0.006), (x, by0, -d / 2 + 0.006), (x, by0, -d / 2 + 0.14)], 0.0018, 5, smooth=0), color='#9aa0a6')
    for i in range(7):  # folded pile
        k.add('paper', box(wp, 0.0085, 0.118 + 0.008 * (i % 2)), at=(0, by0 + 0.006 + i * 0.0088, -d / 2 + 0.072 + (0.004 if i % 2 else -0.002)), rot=(k.r(-2, 2), k.r(-1, 1), 0), color='#e9e5d6')


@kind('printer', budget=12500)
def printer(k: Kit) -> None:
    """0 white office multifunction machine, jammed · 1 beige 1984 copier with teak doors, green light under the lid, sorter when wider than 68 cm ·
    2 dot-matrix printer on a tube stand, fan-fold paper · 3 the graphite machine of the security floor. `color` = accent band
    and toner (1: housing, 2: stand)."""
    k.gap = 0.035
    k.overflow[:] = [0.012, 0.012, 0.004, 0.0, 0.012, 0.008]
    col = k.accent(C.teal, '#cbbf9f', '#a5502c', C.coral_deep)
    s = k.v % 4
    with k.frame(at=(0, k.y0, 0)):
        if s == 1:
            _copier_1984(k, k.w, k.h, k.d, col)
        elif s == 2:
            _dot_matrix(k, k.w, k.h, k.d, col)
        else:
            _office_printer(k, k.w, k.h, k.d, col, s == 3)


# ───────────────────────────── coat stands ─────────────────────────────

def _coat_mesh(L, *, shoulder=0.44, chest=0.27, hem=0.34, sleeve=0.60, n=11, rows=32, arm=8, q=20, closed=(3, 21)):
    """Flat-cut coat in rest pose, hanging point (nape) at the origin, front = +Z, down = −Y.

    One connected mesh: back, two front halves with an opening in the middle, two sleeves; front and back share the
    side seams. The fronts are joined over the rows `closed` (buttoned). Returns vertices, quads, rest UV per vertex and index grids."""
    V, UV, F, key = [], [], [], {}

    def vert(name, p, uv):
        if name not in key:
            key[name] = len(V)
            V.append(p)
            UV.append(uv)
        return key[name]
    t = np.linspace(0, 1, rows + 1)
    un = 0.30  # neck half width / shoulder half width
    ytop = lambda u: 0.0 if abs(u) < un else -0.055 * (abs(u) - un) / (1 - un)
    armr = arm
    hw = lambda s: np.interp(s, [0, armr / rows, 0.45, 1.0], [shoulder / 2, chest, chest * 0.98, hem])

    def body(side, i, j):  # side −1 back, +1 front; i = −n‥n
        u = i / n
        s = t[j]
        y0 = ytop(u)
        if side > 0 and abs(u) < un:
            y0 = -0.075 * (1 - (u / un) ** 2)
        y = y0 * (1 - s) ** 3 - L * s
        x = u * hw(s)
        bulge = math.sqrt(max(0.0, 1 - u * u))
        z = side * (0.060 + 0.030 * s) * bulge
        return x, y, z

    def bid(side, i, j):
        shared = (j == 0 and abs(i) >= un * n - 1e-6) or (abs(i) == n and j >= armr)
        x, y, z = body(side, i, j)
        if shared:
            return vert(('s', i, j), (x, y, 0.0), (x, y))
        return vert((side, i, j), (x, y, z), (x + (3 if side > 0 else 0), y))
    B = np.array([[bid(-1, i, j) for i in range(-n, n + 1)] for j in range(rows + 1)])
    Fr = np.array([[bid(1, i, j) for i in range(-n, n + 1)] for j in range(rows + 1)])
    # opening: the left half gets its own centre column, laid under the right one
    cl = []
    for j in range(rows + 1):
        x, y, z = V[Fr[j, n]]
        if closed[0] <= j <= closed[1]:
            cl.append(int(Fr[j, n]))
            continue
        cl.append(vert(('c', j), (x + 0.024, y, z - 0.010), (3 + x + 0.024, y)))
        V[Fr[j, n]] = (x - 0.004, y, z + 0.004)
    FL = Fr.copy()
    FL[:, n] = cl
    for j in range(rows):
        for i in range(2 * n):
            F.append((B[j, i], B[j, i + 1], B[j + 1, i + 1], B[j + 1, i]))
            G = Fr if i < n else FL
            F.append((G[j, i], G[j + 1, i], G[j + 1, i + 1], G[j, i + 1]))
    slv = []
    for s in (-1, 1):
        i = s * n
        a = 14.0 * DEG
        dr = np.array([s * math.sin(a), -math.cos(a), 0.0])
        grids = {}
        for side in (-1, 1):
            g = []
            for m in range(q + 1):
                f = m / q
                row = []
                for p in range(armr + 1):
                    w = p / armr
                    if m == 0:
                        row.append((Fr if side > 0 else B)[p, 0 if s < 0 else 2 * n] if s < 0 or side < 0 else FL[p, 2 * n])
                        continue
                    top0, bot0 = np.array(body(1, i, 0)), np.array(body(1, i, armr))
                    wd = 0.175 + (0.135 - 0.175) * f
                    nrm = np.array([-dr[1] * -s, dr[0] * -s, 0.0]) * -1  # across the sleeve, away from the body
                    c = (top0 + bot0) / 2 * (1 - 0) + dr * (0.06 + sleeve * f)
                    c = c + np.array([s * 0.045, 0, 0])
                    P1 = c + np.array([s * 1.0, 0.18, 0]) / 1.016 * wd * (0.5 - w)
                    P0 = top0 + (bot0 - top0) * w
                    e = min(1.0, f * 3.2)
                    e = e * e * (3 - 2 * e)
                    P = P0 * (1 - e) + P1 * e
                    z = side * 0.045 * math.sin(w * math.pi) if 0 < p < armr else 0.0
                    nm = ('sl', s, m, p) if p in (0, armr) else ('sl', s, side, m, p)
                    row.append(vert(nm, (P[0], P[1], z), (6 + s * 2 + (w * wd if side > 0 else -w * wd), -f * sleeve)))
                g.append(row)
            grids[side] = np.array(g)
            for m in range(q):
                for p in range(armr):
                    quad = (g[m][p], g[m][p + 1], g[m + 1][p + 1], g[m + 1][p])
                    F.append(quad if (side > 0) != (s < 0) else quad[::-1])
        slv.append(grids)
    return np.array(V), F, np.array(UV), dict(back=B, front=Fr, left=FL, sleeves=slv, n=n, rows=rows, q=q, arm=armr)


def _coat(k: Kit, L, col, lining, *, tag='coat', seed=0, tris=2800, slot='fabric', shoulder=0.44, chest=0.27, hem=0.34, sleeve=0.60, bend=0.5, buttons='#3a2a1c', closed=(3, 21), double=True, collar=0.075, flaps=True, belt=False, back_r=0.030, form=1.0, wall=False) -> dict:
    """A coat that hangs from the frame origin by its loop, back toward −Z where the pole is."""
    V, F, UV, G = _coat_mesh(L, shoulder=shoulder, chest=chest, hem=hem, sleeve=sleeve, closed=closed)
    rng = np.random.default_rng(seed + 11)
    n = G['n']
    V0 = V + rng.normal(0, 0.0015, V.shape)
    pins = [int(G['back'][0, n + i]) for i in (-1, 0, 1)] + [int(G['back'][1, n + i]) for i in (-1, 0, 1)]
    # the loop gathers the nape
    for i in (-1, 0, 1):
        for j in (0, 1):
            q = G['back'][j, n + i]
            V0[q] = (i * 0.013, -0.004 - 0.030 * j, -0.012)
    pole = cyl(back_r, 3.0, seg=16).move(0, -0.9, -0.012 - back_r - 0.020)
    # an unseen form inside keeps the shoulders from collapsing to a rope
    cs = [(-0.035, 0.018, 0.012), (-0.075, 0.085, 0.030), (-0.12, 0.150, 0.050), (-0.22, 0.165, 0.070), (-0.45, 0.150, 0.075), (-0.62, 0.12, 0.06), (-0.70, 0.03, 0.02)]
    inner = loft([[(a * form * math.cos(q), y, 0.052 + b * form * math.sin(q)) for q in np.linspace(0, TAU, 20, endpoint=False)] for y, a, b in cs])
    cols_ = (pole, inner)
    if wall:  # two coats on one stand: an unseen board through the pole keeps them out of each other
        cols_ += (box(1.1, 1.5, 0.010).move(0, -0.66, -0.012 - back_r - 0.020),)
    P = drape_cloth(f'{tag}{seed}', V0, F, pins, frames=75, colliders=cols_, bend=bend, stiff=20, mass=0.45, gap=0.005, self_gap=0.005, quality=8, rev=5)
    g = Geo(P, F, uv=UV[np.array(F).ravel()], soft=True, sharp=85)
    # the cloth above the collar seam is cut away, as a tailor would
    Fi, keep, w2 = np.array(F), np.ones(len(F), bool), 2 * n
    extra = []
    for j in range(3):
        for i in range(n - 3 + j, n):
            keep[(j * w2 + i) * 2 + 1] = keep[(j * w2 + (w2 - 1 - i)) * 2 + 1] = False
        fr_, fl_ = G['front'], G['left']
        a_ = n - 3 + j
        extra += [(fr_[j, a_], fr_[j + 1, a_], fr_[j + 1, a_ + 1])] if a_ + 1 <= n else []
        b_ = n + 3 - j
        extra += [(fl_[j, b_], fl_[j + 1, b_ - 1], fl_[j + 1, b_])]
    F2 = [tuple(f_) for f_ in Fi[keep]] + [tuple(int(q) for q in f_) for f_ in extra]
    out = Geo(P, F2, uv=UV[np.array([q for f_ in F2 for q in f_])], soft=True, sharp=85).subsurf(1).decimate(tris)
    k.add(slot, out, color=col, cull=False, crevice=1.0, uv='keep')
    # lining = the same facets, 3 mm further in; the kit drops what neither neck, slit nor hem lets one see
    k.add('fabric', out.deform(lambda p: p - out.vertex_normals() * 0.003).flip(), color=lining, crevice=1.0, uv='keep')
    N = g.vertex_normals()
    c = lin(col)

    def patch(idx, off, colr, sl=slot):  # raised copy of a part of the grid: pocket flaps, belt, storm flap
        idx = np.asarray(idx)
        gp = sheet([[P[q] + N[q] * off for q in row] for row in idx[::-1]], sharp=85, soft=True)
        fn, ar = gp.face_normals()
        k.add(sl, gp if (fn * ar[:, None]).sum(0) @ N[idx.ravel()].sum(0) > 0 else gp.flip(), color=colr, cull=False, crevice=0.7)
    # turned collar: a low stand on the neck seam, then the fall, which lies on shoulders and chest
    bk, fr, fl = G['back'], G['front'], G['left']
    neck = [fr[2, n - 1], fr[1, n - 2], fr[0, n - 3]] + [bk[0, n + i] for i in range(-3, 4)] + [fl[0, n + 3], fl[1, n + 2], fl[2, n + 1]]
    fall = [fr[5, n - 3], fr[4, n - 5], fr[2, n - 6]] + [bk[2, n + i] for i in (-6, -4, -2, 0, 2, 4, 6)] + [fl[2, n + 6], fl[4, n + 5], fl[5, n + 3]]
    A_, An = P[neck], N[neck]
    F_, Fn = P[fall], N[fall]
    ctr = A_.mean(0)
    o = A_ - ctr
    o[:, 1] = 0
    o /= np.maximum(np.linalg.norm(o, axis=1), 1e-6)[:, None]
    e = np.abs(np.linspace(-1, 1, len(neck)))[:, None]
    up = np.array([0, 1.0, 0]) * collar * 0.46 * (1 - 0.55 * e ** 2)
    f_ = np.clip(collar / 0.075, 0.6, 1.25)
    top = A_ + up + o * 0.004
    rows_ = [A_ - An * 0.0055 - (0, 0.014, 0), A_ + up * 0.55 - o * 0.001, top, top + o * 0.0075 + (0, 0.0015, 0), top + o * 0.0135 - (0, 0.006, 0)]
    low_ = A_ + (F_ - A_) * f_ * (0.86 + 0.14 * e) + Fn * 0.0085
    mid_ = (rows_[-1] + low_) / 2 + (Fn * 0.6 + o * 0.4) * 0.010
    rows_ += [mid_, low_]
    R = np.array([catmull(r, 2) for r in np.array([catmull(c_, 2) for c_ in np.array(rows_).transpose(1, 0, 2)]).transpose(1, 0, 2)])
    cg = sheet(R, sharp=85, soft=True)
    cn = cg.vertex_normals()
    k.add(slot, join([cg, cg.deform(lambda p_: p_ - cn * 0.0022).flip()]), color=c.shade(0.90), cull=False, crevice=1.0)
    # placket, buttons and flaps follow the cloth
    j0, j1 = closed
    patch(fr[j0:j1 + 1, n - (2 if double else 1):n + 2], 0.0055, c.shade(1.0))
    if buttons:
        for j in range(j0 + 2, j1 + 1, max(3, (j1 - j0 - 1) // 4)):
            for i in ((n - 1, n + 1) if double else (n,)):
                q = fr[j, i]
                g_ = lathe([(0, 0.0032), (0.006, 0.0032), (0.0095, 0.0042), (0.0105, 0.0024), (0.0105, 0)][::-1], 12, sharp=50)
                k.add('plastic', g_.align(N[q], P[q] + N[q] * 0.0066), color=buttons, crevice=0.4)
    if flaps:
        r0 = int(G['rows'] * 0.56)
        for gg, a in ((fr, 3), (fl, 2 * n - 6)):
            patch(gg[r0:r0 + 3, a:a + 4], 0.007, c.shade(0.93))
    if belt:
        r0 = int(G['rows'] * 0.42)
        for gg, a, b in ((bk, 0, 2 * n + 1), (fr, 0, n + 1), (fl, n, 2 * n + 1)):
            patch(gg[r0:r0 + 2, a:b], 0.009, c.shade(0.86))
    for s in range(2):  # cuff straps
        for side in (-1, 1):
            patch(G['sleeves'][s][side][G['q'] - 3:G['q'] - 1, :], 0.004, c.shade(0.88))
    # hanger loop
    k.add('fabric', tube([P[pins[0]] + (0, 0, -0.004), (0, 0.012, -0.010), P[pins[2]] + (0, 0, -0.004)], 0.0024, 6, smooth=5), color=c.shade(0.5), cull=False)
    return dict(P=P, N=N, G=G)


def _scarf(k: Kit, y, cols, *, front=0.72, back=0.55, width=0.075, rad=0.016) -> None:
    """Wool scarf laid over a peg (frame: peg axis = Z, origin under the peg point), striped, fringed."""
    A, B_ = lin(cols[0]), lin(cols[1])
    path = [(-0.035, y - back)] + [(-0.033 + 0.004 * math.sin(i), y - back + (back - 0.03) * i / 7) for i in range(1, 7)] + [(-0.026, y - 0.022), (0.0, y + 0.006), (0.026, y - 0.022)] + [(0.034 + 0.005 * math.sin(i * 1.3), y - 0.03 - (front - 0.03) * i / 9) for i in range(1, 10)]
    p = catmull(path, 3)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    m = 11
    G = []
    for i, (x, yy) in enumerate(p):
        g = min(1.0, abs(L[i] - L[len(p) * 2 // 5]) / 0.25)  # gathered on the peg, opening downward
        ww = width * (0.55 + 0.75 * g)
        row = []
        for j in range(m):
            u = j / (m - 1) * 2 - 1
            row.append((x + 0.010 * math.sin(u * 7.0 + L[i] * 5) * (0.6 + 0.5 * g) + rad * 0.2 * u, yy - 0.006 * abs(u), u * ww + 0.006 * math.sin(L[i] * 14 + u * 2)))
        G.append(row)
    G = np.array(G)
    n = len(G)
    i = 0
    stripe = 0
    while i < n - 1:
        q = min(n - 1, i + (3 if stripe % 2 == 0 else 1))
        g = sheet(G[i:q + 1], sharp=85, soft=True)
        end = min(L[i], L[-1] - L[i]) < 0.22
        c = B_ if (stripe % 2 and end) else A
        k.add('boucle', _two(g, 0.0024), color=c, cull=False, crevice=0.8)
        i = q
        stripe += 1
    fr = []
    for e, d in ((0, -1), (-1, -1)):
        for j in range(0, m - 1):
            for f in (0.25, 0.75):
                a = G[e][j] * (1 - f) + G[e][j + 1] * f
                fr.append(np.array([a + (0, 0, -0.0016), a + (0, 0, 0.0016), a + (0.004 * math.sin(j * 3 + f), -0.045, 0.0008 + 0.002 * math.sin(j * 5)), a + (0.004 * math.sin(j * 3 + f), -0.045, -0.0008 + 0.002 * math.sin(j * 5))]))
    g = join([Geo(q, [(0, 1, 2, 3), (3, 2, 1, 0)], sharp=85) for q in fr])
    k.add('boucle', g, color=A.shade(0.9), cull=False, crevice=0)


def _umbrella(k: Kit, foot, lean, col, *, L=0.86, crook='#7a4a28') -> None:
    """Rolled umbrella standing on `foot`, leaning by lean = (dx, dz) over its length."""
    a = np.asarray(foot, float)
    b = a + np.array([lean[0], math.sqrt(max(0.1, L * L - lean[0] ** 2 - lean[1] ** 2)), lean[1]])
    d = (b - a) / L
    Al = lambda g: g.align(d, tuple(a))
    k.add('metal', Al(lathe([(0, 0), (0.0032, 0.001), (0.0038, 0.052)], 8)), color='#8d939a')
    nf = 8
    prof = [(0.050, 0.0065), (0.10, 0.013), (0.24, 0.0215), (0.42, 0.027), (0.52, 0.0285), (0.58, 0.026), (0.625, 0.017)]
    prof = [(y * L / 0.86, r) for y, r in prof]
    rings = []
    for i, (y, r) in enumerate(prof):
        rings.append([(r * (1 + 0.20 * math.cos(q * nf + 0.9 * math.sin(q * nf))) * math.cos(q + y * 2.2), y, -r * (1 + 0.20 * math.cos(q * nf + 0.9 * math.sin(q * nf))) * math.sin(q + y * 2.2)) for q in np.linspace(0, TAU, nf * 4, endpoint=False)])
    k.add('fabric', Al(loft(rings, sharp=60)._like(uv=None)), color=col)
    y = 0.44 * L / 0.86
    k.add('fabric', Al(torus(0.0315, 0.0045, 18, 5).scale(1, 2.0, 1).move(y=y)), color=lin(col).shade(0.7))
    k.add('plastic', Al(cyl(0.007, 0.004, seg=10, bevel=0.001, axis='z').move(0, y, 0.0365)), color=C.steel)
    k.add('metal', Al(cyl(0.0042, L * 0.16, seg=8, caps='none').move(y=L * 0.80)), color='#8d939a')
    h = catmull([(0, L * 0.86, 0), (0, L * 0.955, 0), (0.012, L * 0.992, 0), (0.042, L, 0), (0.068, L * 0.982, 0), (0.074, L * 0.945, 0)], 5)
    k.add('oak', Al(tube(h, 0.0092, 10, smooth=0, caps='round')), color=crook)
    k.add('metal', Al(cyl(0.0102, 0.012, seg=12, bevel=0.001).move(y=L * 0.865)), color='#c9a76a')


def _fedora(k: Kit, at, rot, col, band) -> None:
    with k.frame(at=at, rot=rot):
        n = 32
        q = np.linspace(0, TAU, n, endpoint=False)
        cx, sz = np.cos(q), np.sin(q)

        def ring(rx, rz, y, wave=0.0, pinch=0.0):
            return [(rx * a * (1 - pinch * max(0, b) ** 3), y + wave * (a * a - 0.55 * b * b - 0.25 * b), -(-rz * b)) for a, b in zip(cx, sz)]
        brim = [ring(0.082, 0.098, 0.004, 0.0), ring(0.105, 0.124, 0.003, 0.006), ring(0.128, 0.150, 0.004, 0.018), ring(0.131, 0.153, 0.0055, 0.020)]
        g = loft(brim, caps=False, sharp=80, soft=True)
        g = g if (g.face_normals()[0][:, 1]).mean() > 0 else g.flip()
        k.add('felt', _two(g, 0.0018)._like(uv=None), color=col, cull=False)
        cr = [ring(0.081, 0.097, 0.003), ring(0.080, 0.095, 0.040), ring(0.075, 0.090, 0.078, 0, 0.10), ring(0.066, 0.083, 0.098, 0.004, 0.22), ring(0.050, 0.070, 0.105, 0.010, 0.30), ring(0.026, 0.056, 0.100, 0.012, 0.30), ring(0.006, 0.045, 0.092, 0.0, 0.2)]
        g = loft(cr, caps=False, sharp=80, soft=True)
        g = join([g, Geo(np.array(cr[-1]), [list(range(n))], sharp=80, soft=True)]).weld()
        k.add('felt', _outward(g)._like(uv=None), color=col, cull=False)
        # what one sees of a hat on a hook: satin lining and leather sweatband
        li = loft([[(x * 0.972, y - 0.0016, z * 0.972) for x, y, z in r_] for r_ in cr[1:]], caps=False, sharp=80, soft=True)
        li = join([li, Geo(np.array(cr[-1]) * (0.972, 1, 0.972) - (0, 0.0016, 0), [list(range(n))], sharp=80, soft=True)]).weld()
        k.add('fabric', _outward(li).flip()._like(uv=None), color='#5a2430')
        k.add('leather', _outward(loft([[(x * 0.968, y, z * 0.968) for x, y, z in ring(0.081, 0.097, y_)] for y_ in (0.002, 0.041)], caps=False, sharp=80)).flip()._like(uv=None), color='#4a2f1c')
        bd = loft([ring(0.0822, 0.0982, 0.005), ring(0.0815, 0.0970, 0.030)], caps=False, sharp=80)
        o = bd.face_normals()[0]
        c = bd.v[bd.lv[:4]].mean(0)
        k.add('fabric', bd if o[0] @ c > 0 else bd.flip(), color=band, cull=False)
        k.add('fabric', box(0.004, 0.026, 0.030, 0.0015, 1), at=(-0.0835, 0.018, 0.010), color=lin(band).shade(0.8))


def _tote(k: Kit, y, col, words) -> None:
    """Canvas bag hanging from a peg (peg point = origin of the frame at height y)."""
    w, h_ = 0.265, 0.32
    y1 = y - 0.24
    for s in (-1, 1):
        P = [[(x * w * (0.92 + 0.08 * (1 - v)), y1 - h_ * v, s * (0.012 + 0.030 * math.sin(v * math.pi * 0.62) * (1 - (2 * x) ** 4 * 0.9)) + 0.004 * math.sin(x * 21 + v * 5)) for x in np.linspace(-0.5, 0.5, 11)] for v in np.linspace(1, 0, 9)]
        g = sheet(P, sharp=85, soft=True)
        g = g if s > 0 else g.flip()
        k.add('fabric', g, color=col, cull=False, crevice=0.25)
        k.add('fabric', g.flip().move(z=-s * 0.001), color=lin(col).shade(0.6), cull=False)
        st = [(-w * 0.24, y1 + 0.004, s * 0.013), (-w * 0.16, y1 + 0.11, s * 0.011), (-0.012, y + 0.002, s * 0.004), (0.012, y + 0.002, s * 0.004), (w * 0.16, y1 + 0.11, s * 0.011), (w * 0.24, y1 + 0.004, s * 0.013)]
        k.add('fabric', sweep(rrect(0.022, 0.0022), catmull(st, 5), up=(0, 0, 1)), color=lin(col).shade(0.92), cull=False)
    for i, t in enumerate(words):
        sz = min(0.034, w * 0.72 / text(t, 1.0)[1])
        g = ribbon([p + (0, y1 - h_ * 0.34 - i * 0.052) for p in text(t, sz, align='center', small=1)[0]], sz * 0.18)

        def lay(p):
            v = (y1 - p[:, 1]) / h_
            x = p[:, 0] / (w * (0.92 + 0.08 * (1 - v)))
            return np.stack([p[:, 0], p[:, 1], 0.012 + 0.030 * np.sin(v * math.pi * 0.62) * (1 - (2 * x) ** 4 * 0.9) + 0.004 * np.sin(x * 21 + v * 5) + 0.0016], 1)
        ink(k, g.deform(lay), INK, lift=0)


def _peg_out(k: Kit, y, ang, L, rise, r, slot, col, tip=None) -> np.ndarray:
    """Straight peg from the pole axis outward; returns the point where things hang."""
    s, c = math.sin(ang * DEG), math.cos(ang * DEG)
    a = np.array([s * 0.010, y, c * 0.010])
    b = np.array([s * L, y + rise, c * L])
    k.add(slot, lathe([(r * 0.8, 0), (r, np.linalg.norm(b - a) * 0.5), (r * 1.25, np.linalg.norm(b - a) * 0.90), (r * 1.1, np.linalg.norm(b - a) * 0.98), (0, np.linalg.norm(b - a))], 12, sharp=60, grain='axis').align(b - a, tuple(a)), color=col)
    if tip:
        tip(b, b - a)
    return a + (b - a) * 0.72


@kind('coatRack', budget=22000)
def coat_rack(k: Kit) -> None:
    """0 walnut tree with brass caps: camel trench coat, striped scarf, umbrella, fedora · 1 black steel in a concrete foot: denim jacket,
    canvas bag · 2 chrome with coloured knobs: mustard raincoat, umbrella · 3 white steel of the laboratory: two lab coats · 4 bentwood:
    dark overcoat, red scarf, hat, umbrella. `color` = the (first) coat."""
    w, h, d = k.w, k.h, k.d
    s = k.v % 5
    k.gap = 0.09
    k.overflow[:] = [0.012, 0.012, 0.010, 0.004, 0.012, 0.012]
    R = min(w, d) / 2
    col = k.accent('#b08a5a', '#38567a', '#d9a02c', '#d9d9d3', '#2b2d33')
    hy = h - ((0.155, 0.075, 0.055, 0.055, 0.165)[s])  # height of the upper pegs
    f = min(1.0, (h - 0.35) / 1.40)

    def hang(ang, y, r=0.064):
        return k.frame(at=(math.sin(ang * DEG) * r, y, math.cos(ang * DEG) * r), rot=(0, ang, 0))
    with k.frame(at=(0, k.y0, 0)):
        if s == 0:
            pts = [(0, 0.10), (0.014, 0.10), (0.0205, 0.125), (0.0205, 0.34), (0.0185, 0.36), (0.0175, hy * 0.6), (0.0150, hy + 0.02), (0.0150, hy + 0.055), (0.011, hy + 0.072), (0, hy + 0.075)]
            k.add('walnut', lathe(pts, 18, sharp=50, grain='axis'))
            for i in range(3):
                a = (i * 120 + 30) * DEG
                c, q = math.sin(a), math.cos(a)
                rr = R - 0.020
                p = catmull([(c * 0.014, 0.315, q * 0.014), (c * rr * 0.42, 0.235, q * rr * 0.42), (c * rr * 0.82, 0.075, q * rr * 0.82), (c * rr, 0.010, q * rr)], 6)
                k.add('walnut', sweep(rrect(0.020, 0.034, 0.007, 3), p, scale=lambda t: 1.0 - 0.38 * t))
                k.add('brass', cyl(0.0085, 0.010, seg=12, bevel=0.0015), at=(c * rr, 0.005, q * rr))
            for y in (0.350, hy - 0.052):
                k.add('brass', lathe([(0.0195, 0), (0.0225, 0.001), (0.0225, 0.011), (0.0195, 0.012)], 20, sharp=40), at=(0, y, 0))
            cap = lambda b, dv: k.add('brass', sphere(0.0092, 12, 8), at=tuple(b))
            for i in range(6):
                _peg_out(k, hy + (0 if i % 2 == 0 else -0.045), i * 60 + 0, 0.092, 0.052, 0.0072, 'walnut', WHITE, cap)
            with hang(-60, hy + 0.024):
                _coat(k, 1.06 * f, col, '#6a2c22', belt=True, seed=1, form=0.82)
            with k.frame(rot=(0, 60, 0)):
                with k.frame(at=(0, hy + 0.024, 0.064)):
                    _scarf(k, 0.006, ('#2f5f5b', '#e2d6bb'), front=0.78 * f, back=0.60 * f)
            # umbrella ring and dish between the legs
            k.add('brass', torus(0.060, 0.0032, 26, 6), at=(math.sin(90 * DEG) * 0.085, 0.42, math.cos(90 * DEG) * 0.085))
            _umbrella(k, (0.137, 0.004, 0.0), (-0.050, 0.006), '#26364d')
            _fedora(k, (0.004, hy + 0.044, 0.0), (6, 24, -7), '#6d5a45', '#2a211a')
        elif s == 1:
            k.add('concrete', lathe([(0, 0), (R * 0.72, 0), (R * 0.74, 0.004), (R * 0.74, 0.062), (R * 0.72, 0.068), (0, 0.068)], 36, sharp=34), color=grey(1.5))
            k.add('paint', cyl(0.0135, h - 0.075, seg=16, bevel=0.002), at=(0, 0.066 + (h - 0.075) / 2, 0), color='#1a1c1f')
            k.add('paint', lathe([(0.036, 0), (0.036, 0.004), (0.017, 0.006), (0.0145, 0.016)], 18, sharp=40), at=(0, 0.068, 0), color='#1a1c1f')
            for i, (y, a) in enumerate(((hy, -95), (hy - 0.16, 62), (hy - 0.18, 180), (hy - 0.05, 235), (hy - 0.08, 30))):
                c, q = math.sin(a * DEG), math.cos(a * DEG)
                p = fillet([(c * 0.012, y - 0.045, q * 0.012), (c * 0.045, y - 0.052, q * 0.045), (c * (0.085 if i != 1 else 0.135), y + 0.028, q * (0.085 if i != 1 else 0.135))], 0.018, 4)
                k.add('paint', tube(p, 0.0052, 9, smooth=0, caps='round'), color='#1a1c1f')
            with hang(-95, hy + 0.0):
                _coat(k, 0.72 * f, col, '#c9a77a', hem=0.285, double=False, seed=3, bend=1.6, closed=(3, 25), buttons='#b98a4a', collar=0.065, form=0.8)
            with k.frame(at=(0.112, hy - 0.150, 0.060), rot=(0, 26, 0)):
                _tote(k, 0.0, '#e4dcc6', ('BAG FOR A', 'SMALLER BAG'))
            with k.frame(rot=(0, 180, 0)):
                with k.frame(at=(0, hy - 0.182, 0.064)):
                    _scarf(k, 0.004, ('#c9604a', '#c9604a'), front=0.55 * f, back=0.42 * f, width=0.060)
            k.add('boucle', lathe([(0.080, 0.0), (0.085, 0.010), (0.086, 0.038), (0.082, 0.041), (0.080, 0.066), (0.066, 0.098), (0.036, 0.117), (0, 0.122)], 26, sharp=80).deform(lambda p: p * np.array([1.0, 1.0, 1.08]) + np.stack([0 * p[:, 0], 0 * p[:, 0], -0.10 * p[:, 1]], 1)), at=(0.0, h - 0.094, 0.006), rot=(10, -20, 7), color='#3f7a74')
        elif s == 2:
            k.add('gloss', lathe([(0, 0.004), (R * 0.70, 0.004), (R * 0.72, 0.006), (R * 0.70, 0.014), (R * 0.42, 0.026), (R * 0.16, 0.040), (0.020, 0.070), (0.013, 0.074), (0, 0.074)], 36, sharp=34), color='#1c1a19')
            k.add('rubber', cyl(R * 0.66, 0.006, seg=24, caps='none'), at=(0, 0.003, 0), color=C.rubber)
            k.add('chrome', cyl(0.0125, h - 0.09, seg=18, bevel=0.0015), at=(0, 0.072 + (h - 0.09) / 2, 0), color=C.steel)
            knobs = ('#d9622b', '#3f8f8a', '#e3a93a', '#8a2f3a', '#e9e2d0', '#3a5a8a')
            for i in range(6):
                a = i * 60
                y = hy - (0.0 if i % 2 == 0 else 0.10)
                c, q = math.sin(a * DEG), math.cos(a * DEG)
                b = np.array([c * 0.098, y + 0.048, q * 0.098])
                k.add('chrome', tube(catmull([(c * 0.010, y - 0.02, q * 0.010), (c * 0.050, y - 0.012, q * 0.050), tuple(b)], 5), 0.0044, 8, smooth=0), color=C.steel)
                k.add('gloss', sphere(0.0150, 14, 10), at=tuple(b), color=knobs[i])
            k.add('gloss', sphere(0.021, 16, 11), at=(0, h - 0.020, 0), color=knobs[0])
            with hang(-60, hy + 0.004):
                _coat(k, 1.00 * f, col, '#e9dfc6', slot='plastic', double=False, seed=5, bend=3.0, closed=(3, 24), buttons='#3a2a1c', collar=0.060, form=0.85, wall=True)
            with hang(120, hy + 0.004):
                _coat(k, 0.84 * f, '#6a4a3a', '#3a2a22', double=True, seed=6, bend=1.0, closed=(4, 22), form=0.7, hem=0.30, wall=True)
            ry = 0.40
            k.add('chrome', torus(0.150, 0.0040, 36, 6), at=(0, ry, 0), color=C.steel)
            for i in range(3):
                a = (i * 120 + 60) * DEG
                k.add('chrome', rod((0.012 * math.sin(a), ry, 0.012 * math.cos(a)), (0.150 * math.sin(a), ry, 0.150 * math.cos(a)), 0.0036, 7), color=C.steel)
            _umbrella(k, (0.098, 0.024, 0.088), (0.008, 0.006), '#a8402c', L=0.80, crook='#1d1c1b')
        elif s == 3:
            wc = '#e3e5e6'
            for i in range(4):
                a = (i * 90 + 45) * DEG
                rr = R - 0.03
                k.add('paint', bar((0, 0.052, 0), (math.sin(a) * rr, 0.040, math.cos(a) * rr), 0.030, 0.018, 0.004), color=wc)
                with k.frame(at=(math.sin(a) * (rr - 0.012), 0, math.cos(a) * (rr - 0.012))):
                    hw.glide(k, 0.017, 0.012, stem=0.022)
            k.add('paint', cyl(0.024, 0.05, seg=20, bevel=0.003), at=(0, 0.062, 0), color=wc)
            k.add('paint', cyl(0.0150, h - 0.075, seg=18, bevel=0.002), at=(0, 0.07 + (h - 0.075) / 2, 0), color=wc)
            k.add('plastic', sphere(0.0185, 14, 9), at=(0, h - 0.018, 0), color='#3f8f8a')
            for i in range(4):
                a = i * 90 - 45
                c, q = math.sin(a * DEG), math.cos(a * DEG)
                p = fillet([(c * 0.013, hy - 0.05, q * 0.013), (c * 0.050, hy - 0.055, q * 0.050), (c * 0.088, hy + 0.030, q * 0.088)], 0.02, 4)
                k.add('metal', tube(p, 0.0050, 9, smooth=0, caps='round'), color='#b9bec4')
            with hang(-45, hy - 0.002):
                g = _coat(k, 1.04 * f, col, '#cfd3d2', double=False, seed=8, bend=1.1, closed=(4, 19), buttons='#c9cdd0', collar=0.058, form=0.9, wall=True)
                # badge on the breast pocket
                q = g['G']['left'][9, g['G']['n'] + 5]
                P, N = g['P'][q], g['N'][q]
                yaw = math.degrees(math.atan2(N[0], N[2]))
                with k.frame(at=tuple(P + N * 0.010), rot=(0, yaw, 3)):
                    k.add('paper', box(0.058, 0.086, 0.0016, 0.0005, 1), color='#f2f2ee')
                    k.add('paper', rect(-0.029, 0.022, 0.029, 0.043), at=(0, 0, 0.0010), color='#3f8f8a', cull=False, crevice=0)
                    k.add('paper', rect(-0.018, -0.018, 0.018, 0.016), at=(0, 0, 0.0010), color='#b9c4c6', cull=False, crevice=0)
                    write(k, 'DR. MAYBE', 0.0062, INK, at=(0, -0.031, 0.0010), align='center', bold=0.17)
                    k.add('metal', box(0.012, 0.012, 0.003, 0.001, 1), at=(0, 0.047, 0), color=C.steel)
            with hang(135, hy - 0.002):
                _coat(k, 0.98 * f, '#d3d6d3', '#bfc4c2', double=False, seed=9, bend=0.8, closed=(5, 23), buttons='#c9cdd0', collar=0.058, form=0.7, wall=True)
            # goggles on their strap
            with k.frame(rot=(0, 45, 0)):
                with k.frame(at=(0, hy - 0.115, 0.066)):
                    k.add('rubber', tube([(-0.070, 0.0, 0.0), (-0.030, 0.085, -0.002), (0, 0.117, 0.004), (0.030, 0.085, -0.002), (0.070, 0.0, 0.0)], 0.0036, 6, smooth=6), color='#24272a')
                    k.add('rubber', prism(round_poly([(-0.075, -0.034), (-0.018, -0.040), (0, -0.018), (0.018, -0.040), (0.075, -0.034), (0.080, 0.022), (0.0, 0.030), (-0.080, 0.022)], [0.014, 0.012, 0.010, 0.012, 0.014, 0.016, 0.03, 0.016], 3), 0.034, 0.005, 2), at=(0, -0.010, 0.010), color='#3f8f8a', uv='box')
                    k.add('clear', prism(round_poly([(-0.068, -0.027), (-0.020, -0.032), (0, -0.010), (0.020, -0.032), (0.068, -0.027), (0.072, 0.016), (0.0, 0.023), (-0.072, 0.016)], [0.011, 0.010, 0.010, 0.010, 0.011, 0.013, 0.03, 0.013], 3), 0.003).drop('nz'), at=(0, -0.010, 0.028), color=(0.10, 0.13, 0.13), cull=False, crevice=0)
        else:
            c0 = lin('#c98a52')
            k.add('walnut', lathe([(0, 0.05), (0.013, 0.05), (0.0165, 0.07), (0.0165, 0.30), (0.0150, 0.32), (0.0150, h - 0.26), (0.0135, h - 0.10), (0.018, h - 0.085), (0.021, h - 0.060), (0.013, h - 0.030), (0.008, h - 0.022), (0, h - 0.020)], 18, sharp=60, grain='axis'), color=grey(1.1))
            for i in range(4):  # bent feet and S-shaped heads, one length of beech each in spirit
                a = (i * 90 + 45) * DEG
                c, q = math.sin(a), math.cos(a)
                rr = R - 0.016
                p = catmull([(c * 0.020, 0.46, q * 0.020), (c * 0.030, 0.36, q * 0.030), (c * rr * 0.60, 0.235, q * rr * 0.60), (c * rr * 0.96, 0.10, q * rr * 0.96), (c * rr, 0.011, q * rr)], 6)
                k.add('walnut', tube(p, 0.0110, 10, smooth=0, scale=lambda t: 1.0 + 0.1 * math.sin(t * 3)), color=grey(1.05))
                k.add('rubber', cyl(0.0115, 0.006, seg=12), at=(c * rr, 0.003, q * rr), color=C.rubber)
            for i in range(6):
                a = (i * 60) * DEG
                c, q = math.sin(a), math.cos(a)
                y = hy
                p = catmull([(c * 0.017, y - 0.20, q * 0.017), (c * 0.026, y - 0.10, q * 0.026), (c * 0.090, y - 0.035, q * 0.090), (c * 0.128, y + 0.020, q * 0.128), (c * 0.112, y + 0.075, q * 0.112), (c * 0.076, y + 0.072, q * 0.076)], 6)
                k.add('walnut', tube(p, 0.0086, 10, smooth=0, caps='round', scale=lambda t: 1.05 - 0.25 * t), color=grey(1.05))
            for y, r in ((0.40, 0.034), (hy - 0.15, 0.030)):
                k.add('walnut', torus(r, 0.0075, 26, 8), at=(0, y, 0), color=grey(0.95))
            ry = 0.52
            k.add('walnut', torus(R * 0.62, 0.0085, 40, 8), at=(0, ry, 0), color=grey(1.0))
            for i in range(4):
                a = (i * 90 + 45) * DEG
                k.add('walnut', rod((0.014 * math.sin(a), ry, 0.014 * math.cos(a)), (R * 0.62 * math.sin(a), ry, R * 0.62 * math.cos(a)), 0.0060, 8), color=grey(1.0))
            with hang(-60, hy - 0.012, 0.090):
                _coat(k, 1.08 * f, col, '#5a1f24', seed=12, bend=1.4, belt=False, collar=0.085, form=0.85, back_r=0.036)
            with k.frame(rot=(0, 60, 0)):
                with k.frame(at=(0, hy - 0.014, 0.094)):
                    _scarf(k, 0.006, ('#8f1f22', '#8f1f22'), front=0.86 * f, back=0.64 * f, width=0.066)
            _umbrella(k, (math.sin(95 * DEG) * 0.105, 0.012, math.cos(95 * DEG) * 0.105), (math.sin(95 * DEG) * 0.012, math.cos(95 * DEG) * 0.012), '#17191c', L=0.88)
            with k.frame(rot=(0, 100, 0)):
                _fedora(k, (0, hy + 0.052, 0.104), (38, 10, 4), '#3a3632', '#17150f')
    k.tuck('fabric', 'boucle', 'plastic', 'felt', 'oak', soft=0.32, margin=-0.010)


# ───────────────────────────── projectors ─────────────────────────────

def _lens(k: Kit, x, y, z, r, L, *, glow=(5.5, 5.8, 6.4), ring=C.graphite, trim=None) -> None:
    """Zoom lens along +Z starting at z: barrel, ribbed focus ring, coated front element with the lamp behind it."""
    with k.frame(at=(x, y, z)):
        pr = [(0, 0), (r * 0.98, 0), (r, 0.001), (r, L * 0.30), (r * 0.94, L * 0.33), (r * 0.94, L * 0.42)]
        k.add('plastic', lathe(pr, 28, sharp=36).rot(x=90), color='#1a1b1e')
        n = 30
        rib = [(r * (1.04 if i % 2 else 0.99) * math.cos(i * TAU / (2 * n)), r * (1.04 if i % 2 else 0.99) * math.sin(i * TAU / (2 * n))) for i in range(2 * n)]
        k.add('rubber', prism(rib, L * 0.30, 0), at=(0, 0, L * 0.57), color=ring)
        k.add('plastic', lathe([(r * 0.94, L * 0.72), (r * 0.98, L * 0.75), (r * 0.98, L * 0.98), (r * 0.93, L), (r * 0.80, L), (r * 0.76, L * 0.86), (0, L * 0.86)], 28, sharp=36).rot(x=90), color='#1a1b1e')
        if trim:
            k.add('chrome', torus(r * 0.985, 0.0012, 28, 5).rot(x=90), at=(0, 0, L * 0.80), color=trim)
        k.add('glow', lathe([(r * 0.74, 0), (r * 0.55, r * 0.13), (r * 0.28, r * 0.19), (0, r * 0.21)], 24, sharp=80).rot(x=90), at=(0, 0, L * 0.865), color=glow, cull=False, vcol=lambda p, nn: 0.30 + 0.70 * np.clip(1 - np.hypot(p[:, 0] - p[:, 0].mean(), p[:, 1] - p[:, 1].mean()) / (r * 0.75), 0, 1))
        k.add('clear', lathe([(r * 0.78, 0), (r * 0.50, r * 0.17), (0, r * 0.25)], 24, sharp=80).rot(x=90), at=(0, 0, L * 0.88), color=(0.05, 0.03, 0.09), cull=False, crevice=0)


def _projector_body(k: Kit, w, h, d, col: Color, seen_below=False) -> None:
    """White cinema projector: soft shell, offset lens, cheek louvres, keys. Stands on y = 0, front +Z."""
    rings = []
    for y, f, r in ((0.004, 0.93, 0.030), (0.012, 0.985, 0.036), (h * 0.40, 1.0, 0.040), (h * 0.80, 0.985, 0.040), (h * 0.94, 0.955, 0.036), (h, 0.905, 0.030)):
        rings.append([(x, y, -z) for x, z in rrect(w * f, (d - 0.050) * f, r, 5)])
    k.add('plastic', loft(rings, sharp=50)._like(uv=None), at=(0, 0, -0.022), color=col, cull=not seen_below)
    zf = (d - 0.050) / 2 - 0.022
    lx = w * 0.20
    r = min(0.040, h * 0.36)
    y = h * 0.50
    # grille face with the lens well
    k.add('plastic', prism(rrect(w * 0.80, h * 0.56, 0.014, 4), 0.006, 0.002, 1), at=(0, y, zf - 0.0010), color='#24272b', uv='box')
    with k.frame(at=(-w * 0.16, y, zf + 0.0020)):
        hw.louvres(k, w * 0.36, max(4, int(h * 0.44 / 0.0075)), 0.0075, 0.0040)
        for i in range(max(4, int(h * 0.44 / 0.0075))):
            k.add('plastic', box(w * 0.37, 0.0022, 0.003), at=(0, (i + 0.5 - max(4, int(h * 0.44 / 0.0075)) / 2) * 0.0075, 0.0014), color='#33373c', crevice=0)
    k.add('plastic', lathe([(r * 1.34, 0), (r * 1.36, 0.004), (r * 1.24, 0.008), (r * 1.10, 0.003), (r * 1.06, -0.010)], 30, sharp=40).rot(x=90), at=(lx, y, zf + 0.0020), color='#3a3e44')
    _lens(k, lx, y, zf - 0.002, r, d / 2 - zf - 0.001, trim='#c98a52')
    # top: keys, light, maker
    ty = h + 0.0004
    k.add('plastic', prism(rrect(0.088, 0.030, 0.006, 3), 0.0012).rot(x=-90), at=(-w * 0.18, ty, -d * 0.10), color='#c9cbcb', uv='box', cull=False)
    for i in range(5):
        k.add('rubber', cyl(0.0055, 0.0030, seg=12, bevel=0.0008), at=(-w * 0.18 - 0.034 + i * 0.017, ty + 0.0012, -d * 0.10), color='#4a4e54')
    k.add('glow', plane(0.005, 0.0022, axis='y'), at=(-w * 0.18 + 0.030, ty + 0.0010, -d * 0.10 + 0.010), color=(0.3, 1.6, 2.6), cull=False, crevice=0)
    ink(k, ribbon(mark(0.030), 0.0044), '#b4b7b8', at=(w * 0.22, ty, -d * 0.12), rot=(-90, 0, 0))
    for s in (-1, 1):
        with k.frame(at=(s * w * 0.4995, y, -0.05), rot=(0, 90 * s, 0)):
            hw.louvres(k, d * 0.30, 6, 0.0080, 0.0036)
    # back: sockets and the leads that never reach
    zb = -(d - 0.050) / 2 - 0.022
    k.add('plastic', prism(rrect(w * 0.62, h * 0.46, 0.006, 3), 0.003, 0.0008, 1).drop('pz'), at=(0, h * 0.46, zb - 0.0004), color='#2b2e33', uv='box')
    for i, (x, ww) in enumerate(((-0.075, 0.018), (-0.040, 0.016), (0.0, 0.026), (0.05, 0.030))):
        k.add('plastic', rect(x - ww / 2, -0.005, x + ww / 2, 0.005), at=(0, h * 0.46, zb - 0.0024), rot=(0, 180, 0), color='#050506', cull=False, crevice=0)


def _projector_table(k: Kit, w, h, d, col: Color) -> None:
    """Levelled with literature."""
    bh = min(0.034, h * 0.2)
    H = min(h - bh - 0.010, 0.165)
    with k.frame(at=(0.02, 0, -0.01), rot=(0, -9, 0)):  # the book under it
        ww, dd = min(0.24, w * 0.62), min(0.17, d * 0.52)
        for y in (0.0014, bh - 0.0014):
            k.add('paper', box(ww, 0.0028, dd, 0.0006, 1), at=(0, y, 0), color='#a63d2c')
        k.add('paper', box(ww - 0.008, bh - 0.004, dd - 0.008).drop('py ny'), at=(0, bh / 2, 0), color='#e2dac6')
        P = [[(x, bh * j / 3, dd / 2 - 0.0012 + 0.004 * (1 - (2 * j / 3 - 1) ** 2)) for x in (-ww / 2, ww / 2)] for j in range(4)]
        k.add('paper', sheet(P, sharp=80), color='#a63d2c', cull=False)
        write(k, 'KEYSTONES OF MANAGEMENT', min(0.0092, ww * 0.8 / text('KEYSTONES OF MANAGEMENT', 1.0, small=1)[1]), '#f0e6cf', at=(0, bh * 0.36, dd / 2 + 0.0030), align='center', bold=0.17, small=1)
    for x, z in ((-w * 0.36, d * 0.24), (w * 0.36, d * 0.24), (0, -d * 0.36)):
        k.add('rubber', cyl(0.011, 0.006, seg=12, bevel=0.001), at=(x, 0.003, z), color=C.rubber)
        k.add('metal', cyl(0.0042, bh + 0.006, seg=8, caps='none'), at=(x, 0.003 + (bh + 0.006) / 2, z), color='#aeb4ba')
    with k.frame(at=(0, bh + 0.0045, 0), rot=(0, 0, 0)):
        _projector_body(k, w, H, d, col)
    hw.cable(k, [(-0.075, bh + H * 0.46, -d / 2 + 0.012), (-0.080, bh + H * 0.30, -d / 2 + 0.004), (-0.110, 0.012, -d / 2 + 0.010), (-0.150, 0.0035, -d / 2 + 0.030), (-w / 2 + 0.012, 0.0032, -d / 2 + 0.020)], 0.0028, '#d9d9d5', per=6, seg=6)
    # cap on its string
    k.add('plastic', lathe([(0, 0), (0.034, 0), (0.036, 0.002), (0.036, 0.011), (0.033, 0.011), (0.033, 0.004), (0, 0.004)], 24, sharp=40), at=(w * 0.36, 0.0005, d / 2 - 0.045), color='#1b1c1f')
    k.add('fabric', tube([(w * 0.36 - 0.034, 0.006, d / 2 - 0.045), (w * 0.28, 0.003, d / 2 - 0.060), (w * 0.31, bh * 0.8, d / 2 - 0.066), (w * 0.30, bh + H * 0.22, d / 2 - 0.070)], 0.0009, 4, smooth=5), color='#1b1c1f')


def _projector_ceiling(k: Kit, w, h, d, col: Color) -> None:
    """Hangs upside down from the top of the box: plate, tube, ball joint, spider arms."""
    H = min(0.135, h * 0.62)
    top = h
    yb = H + 0.004  # underside of the machine (which now looks up)
    k.add('paint', prism(rrect(0.150, 0.150, 0.012, 4), 0.005, 0.0014, 1).rot(x=-90), at=(0, top - 0.0025, -0.02), color='#d9dbdb', uv='box')
    with k.frame(at=(0, top - 0.005, -0.02), rot=(90, 0, 0)):
        hw.bolts(k, [(x, z) for x in (-0.055, 0.055) for z in (-0.055, 0.055)], 0.005)
    y1 = yb + 0.030
    if top - 0.005 - y1 > 0.01:
        k.add('metal', cyl(0.021, top - 0.005 - y1, seg=20, caps='none'), at=(0, (top - 0.005 + y1) / 2, -0.02), color='#cfd3d6')
        k.add('paint', lathe([(0.046, 0), (0.044, -0.006), (0.024, -0.014), (0.022, -0.014)][::-1], 24, sharp=40), at=(0, top - 0.005, -0.02), color='#d9dbdb')
    k.add('metal', cyl(0.030, 0.022, seg=20, bevel=0.003), at=(0, y1, -0.02), color='#9aa0a6')
    for i in range(4):
        a = (i * 90 + 45) * DEG
        x, z = math.sin(a) * w * 0.33, math.cos(a) * d * 0.30
        p = fillet([(math.sin(a) * 0.022, y1 - 0.004, -0.02 + math.cos(a) * 0.022), (x * 0.86, y1 - 0.006, -0.02 + z * 0.86), (x, yb - 0.004, -0.02 + z)], 0.010, 3)
        k.add('metal', sweep(rrect(0.014, 0.0035, 0.001, 1), p, up=(0, 1, 0)), color='#c3c8cc')
        with k.frame(at=(x * 0.92, y1 - 0.0035, -0.02 + z * 0.92), rot=(-90, 0, 0)):
            hw.screw(k, 0.0045)
    with k.frame(at=(0, yb, 0), rot=(0, 0, 180)):
        _projector_body(k, w, H, d, col, True)
    hw.cable(k, [(0.075, yb - H * 0.46, -d / 2 + 0.010), (0.070, yb + 0.004, -d / 2 + 0.002), (0.040, y1 + 0.012, -d * 0.26), (0.023, min(top - 0.02, y1 + 0.03), -0.044), (0.020, top - 0.006, -0.046)], 0.0030, '#d9d9d5', per=6, seg=6)
    with k.frame(at=(-w * 0.20, 0.0, d * 0.06), rot=(90, 0, 0)):  # stuck to the underside, for whoever looks up
        k.add('paper', rect(-0.045, -0.016, 0.045, 0.016), at=(0, 0, -0.0034), color='#e9dfae', cull=False, crevice=0)
        write(k, 'THIS SIDE UP', 0.0090, '#b8261f', at=(0, -0.0045, -0.0034), align='center', bold=0.19, small=1)


def _projector_slides(k: Kit, w, h, d, col: Color) -> None:
    """Holiday-slide machine of 1968: enamel housing, chrome lens, tray with eighty identical sunsets."""
    R = min(w * 0.33, d * 0.36, 0.135)
    th = min(0.062, h * 0.32)
    H = h - th - 0.004
    bw, bd = w * 0.72, d - 0.075
    zc = -0.030
    k.add('gloss', prism(rrect(bw, bd, 0.030, 5), H - 0.020, 0.007, 3).rot(x=-90), at=(0, 0.014 + (H - 0.020) / 2, zc), color=col, uv='box')
    k.add('metal', prism(rrect(bw + 0.004, bd + 0.004, 0.032, 5), 0.010, 0.002, 1).rot(x=-90), at=(0, 0.014 + (H - 0.020) * 0.60, zc), color='#c4c9ce', uv='box')
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.add('rubber', cyl(0.011, 0.015, seg=12, bevel=0.002), at=(sx * bw * 0.40, 0.0075, zc + sz * bd * 0.40), color=C.rubber)
    zf = zc + bd / 2
    _lens(k, -bw * 0.14, 0.014 + H * 0.42, zf - 0.004, min(0.030, H * 0.30), d / 2 - zf + 0.003, glow=(6.5, 5.2, 3.4), ring='#c4c9ce', trim=C.steel)
    with k.frame(at=(bw * 0.27, 0.014 + H * 0.32, zf)):
        hw.louvres(k, bw * 0.30, 5, 0.0085, 0.0040)
    k.add('chrome', prism(rrect(0.074, 0.013, 0.003, 2), 0.003, 0.001, 1).drop('nz'), at=(bw * 0.27, 0.014 + H * 0.80, zf + 0.0012), color=C.steel, uv='box')
    write(k, 'PANORAMAT 80', 0.0062, INK, at=(bw * 0.27, 0.014 + H * 0.80 - 0.0031, zf + 0.0028), align='center', bold=0.17, small=1)
    # control strip on the right flank
    for i, c in enumerate(('#e9e4d6', '#e9e4d6', '#c2402e')):
        k.add('plastic', box(0.006, 0.012, 0.022, 0.002, 1), at=(bw / 2 + 0.002, 0.014 + H * 0.34, zc + 0.06 - i * 0.032), color=c)
    # tray
    ty = H - 0.004
    n = 48
    k.add('plastic', cyl(R + 0.006, 0.006, seg=44, bevel=0.0015), at=(0, ty + 0.003, zc), color='#17181b')
    k.add('plastic', lathe([(R * 0.44, 0.006), (R * 0.44, th * 0.72), (R * 0.40, th * 0.78), (R * 0.20, th * 0.80), (R * 0.18, th), (R * 0.10, th + 0.003), (0, th + 0.003)], 32, sharp=36), at=(0, ty, zc), color='#1d1e21')
    k.add('metal', lathe([(R * 0.30, 0), (R * 0.30, 0.0016), (R * 0.21, 0.0016)], 28, sharp=40), at=(0, ty + th * 0.797, zc), color='#b9bec4')
    k.add('plastic', lathe([(R * 0.98, 0.004), (R * 1.0, 0.006), (R * 1.0, th * 0.40), (R * 0.975, th * 0.40), (R * 0.975, 0.006)], 44, sharp=40), at=(0, ty, zc), color='#17181b')
    fr = []
    sw, shh = R * 0.50, th * 0.84
    for i in range(n):
        a = i * 360 / n
        up = 0.010 if i in (7, 31) else 0.0
        if i in (12, 13, 40):
            continue
        g = box(0.0024, shh, sw).drop('ny').rot(y=0).move(0, shh / 2 + 0.004 + up, R * 0.72).rot(y=a)
        fr.append(g)
    k.add('paper', join(fr), at=(0, ty, zc), color='#ece9e0')
    for i in range(0, n, 4):  # numbers on the rim
        a = i * 360 / n
        with k.frame(at=(math.sin(a * DEG) * (R + 0.0002), ty + th * 0.17, zc + math.cos(a * DEG) * (R + 0.0002)), rot=(0, a, 0)):
            write(k, str(i + 1), 0.0060, '#d8d4c8', align='center', bold=0.15, caps=False)
    # wired remote on the table
    k.add('plastic', prism(rrect(0.028, 0.080, 0.010, 4), 0.016, 0.004, 2).rot(x=-90), at=(w / 2 - 0.022, 0.0082, d * 0.18), rot=(0, 8, 0), color='#e4dcc8', uv='box')
    for z, c in ((0.018, '#2e8b4f'), (-0.004, '#1d1e21')):
        k.add('plastic', cyl(0.0062, 0.004, seg=14, bevel=0.001), at=(w / 2 - 0.022, 0.017, d * 0.18 - z), color=c)
    hw.cable(k, [(w / 2 - 0.028, 0.007, d * 0.18 - 0.040), (w / 2 - 0.040, 0.003, 0.0), (w / 2 - 0.018, 0.003, -d * 0.18), (w / 2 - 0.045, 0.003, -d * 0.36), (bw * 0.40, 0.020, -d * 0.40)], 0.0024, '#1d1e21', per=6, seg=6)


def _projector_film(k: Kit, w, h, d, col: Color) -> None:
    """16 mm sound projector: hammered case, two reel arms, film through the gate. The taller the box, the larger the reels."""
    R = min(d * 0.243, h * 0.27, 0.16)
    bw, bh, bd = min(0.17, w * 0.45), h - 2 * R - 0.012 if h > 0.3 else h * 0.45, d * 0.62
    bh = max(0.09, min(bh, 0.24))
    R = min(R, (h - bh - 0.006) / 2 if h > 0.3 else R)
    zc = 0.0
    k.add('gloss', prism(rrect(bd, bh - 0.016, 0.014, 4), bw, 0.004, 2).rot(y=90), at=(0, 0.014 + (bh - 0.016) / 2, zc), color=col, uv='box')
    yl = 0.014 + (bh - 0.016) * 0.70
    for y_, hh_, c_ in ((yl, 0.0065, '#c9ccce'), (0.021, 0.0050, '#c9ccce')):  # nickel bands where lid and foot meet the case
        k.add('metal', prism(rrect(bw + 0.0022, bd + 0.0022, 0.005, 2), hh_, 0.0008, 1).rot(x=-90), at=(0, y_, zc), color=c_, uv='box')
    with k.frame(at=(0, 0, zc + bd / 2)):  # front: maker's plate, two suitcase latches, volume and tone
        k.add('metal', prism(rrect(bw * 0.66, bh * 0.30, 0.006, 3), 0.0024, 0.0008, 1).drop('nz'), at=(-bw * 0.06, 0.014 + bh * 0.30, 0.0008), color='#26332f', uv='box')
        for i, t_ in enumerate(('LOUD', 'LOUDER')):
            x_ = -bw * 0.06 + (i - 0.5) * bw * 0.32
            k.add('plastic', lathe([(0.0125, 0), (0.0125, 0.003), (0.0100, 0.0042), (0.0094, 0.0110), (0, 0.0114)], 20, sharp=36).rot(x=90), at=(x_, 0.014 + bh * 0.335, 0.0018), color='#e6dfcc')
            k.add('plastic', rect(-0.0008, 0.001, 0.0008, 0.009), at=(x_, 0.014 + bh * 0.335, 0.0134), rot=(0, 0, -50 + 95 * i), color='#26332f', cull=False, crevice=0)
            write(k, t_, 0.0046, '#d8cfb4', at=(x_, 0.014 + bh * 0.205, 0.0022), align='center', bold=0.16, small=1)
        for s in (-1, 1):
            k.add('chrome', prism(rrect(0.017, 0.030, 0.003, 2), 0.0034, 0.0010, 1).drop('nz'), at=(s * bw * 0.30, yl + 0.001, 0.0024), color=C.steel, uv='box')
            k.add('chrome', cyl(0.0036, 0.014, seg=8, axis='x'), at=(s * bw * 0.30, yl - 0.009, 0.0050), color=C.steel)
    for sx in (-1, 1):  # corner guards
        for sz in (-1, 1):
            k.add('metal', box(0.024, 0.024, 0.024, 0.005, 2), at=(sx * (bw / 2 - 0.0108), bh - 0.0128, zc + sz * (bd / 2 - 0.0108)), color='#c9ccce')
    for sx in (-1, 1):
        for sz in (-1, 1):
            k.add('rubber', cyl(0.012, 0.014, seg=12, bevel=0.002), at=(sx * bw * 0.36, 0.007, zc + sz * bd * 0.40), color=C.rubber)
    side = bw / 2
    # gate, sprockets, lens on the right flank, where the film runs
    k.add('metal', box(0.034, bh * 0.62, 0.050, 0.003, 2), at=(side + 0.016, 0.014 + bh * 0.52, zc + bd * 0.30), color='#aeb4ba')
    _lens(k, side + 0.016, 0.014 + bh * 0.56, zc + bd * 0.30 + 0.024, 0.0185, d / 2 - (zc + bd * 0.30 + 0.024) - 0.002, glow=(7.0, 5.4, 3.3), ring='#c4c9ce', trim=POLISHED)
    cx = side + 0.020
    A = np.array([cx, bh + R + 0.004, zc + R * 0.98])
    B_ = np.array([cx, bh + R * 0.94 + 0.004, zc - R * 1.04])
    for p, full in ((A, 0.92), (B_, 0.46)):
        for s in (-1, 1):
            holes = [[(R * 0.60 * math.cos(q * TAU / 5) + R * 0.20 * math.cos(t), R * 0.60 * math.sin(q * TAU / 5) + R * 0.20 * math.sin(t)) for t in np.linspace(0, TAU, 14, endpoint=False)] for q in range(5)]
            g = prism([(R * math.cos(t), R * math.sin(t)) for t in np.linspace(0, TAU, 40, endpoint=False)], 0.0016, holes=holes)
            k.add('metal', g.rot(z=17 if p is A else 40).rot(y=90), at=tuple(p + (s * 0.0095, 0, 0)), color='#c0c5ca', cull=False)
        k.add('plastic', cyl(R * full, 0.0165, seg=36, axis='x'), at=tuple(p), color='#241a14')
        k.add('chrome', cyl(0.008, 0.034, seg=14, bevel=0.0015, axis='x'), at=tuple(p + (0.004, 0, 0)), color=C.steel)
        base = np.array([side - 0.004, bh * 0.92, zc + (0.05 if p is A else -0.05)])
        k.add('metal', bar(base, p + (-0.018, 0, 0), 0.007, 0.020, 0.002, up=(0, 0.3, 1)), color='#8d939a')
        k.add('metal', cyl(0.014, 0.010, seg=16, bevel=0.0015, axis='x'), at=tuple(base + (0.004, 0, 0)), color='#8d939a')
    gt = np.array([cx - 0.002, 0.014 + bh * 0.84, zc + bd * 0.30 + 0.026])
    gb = np.array([cx - 0.002, 0.014 + bh * 0.22, zc + bd * 0.30 + 0.026])
    film = catmull([tuple(A + (0, -R * 0.60, R * 0.70)), tuple(gt + (0, 0.045, 0.020)), tuple(gt), tuple(gb), tuple(gb + (0, -0.022, -0.020)), (cx, 0.014 + bh * 0.16, zc), (cx, 0.014 + bh * 0.40, zc - bd * 0.40), tuple(B_ + (0, -R * 0.44, 0.02))], 6)
    P = np.array([[q + (-0.0078, 0, 0), q + (0.0078, 0, 0)] for q in film])
    g = sheet(P, sharp=80)
    k.add('gloss', _two(g, 0.0005), color='#33211a', cull=False, crevice=0)
    for y, z in ((0.24, 0.05), (0.30, -0.10)):
        k.add('metal', cyl(0.012, 0.020, seg=16, bevel=0.0015, axis='x'), at=(side + 0.011, 0.014 + bh * y, zc + z), color='#c4c9ce')
    # flank: dial, plate, carrying handle
    k.add('plastic', cyl(0.022, 0.012, seg=22, bevel=0.002, axis='x'), at=(side + 0.006, 0.014 + bh * 0.26, zc - bd * 0.34), color='#1d1e21')
    with k.frame(at=(-side - 0.0002, 0.014 + bh * 0.56, zc), rot=(0, -90, 0)):
        hw.louvres(k, bd * 0.44, 7, 0.0090, 0.0042)
        k.add('brass', prism(rrect(0.090, 0.020, 0.002, 2), 0.0014, 0.0004, 1).drop('nz'), at=(0, -bh * 0.36, 0.0006), uv='box')
        write(k, 'CINE-SCOPE 16', 0.0080, '#2a2012', at=(0, -bh * 0.36 - 0.0040, 0.0012), align='center', bold=0.17, small=1)
    k.add('leather', tube(catmull([(-0.02, bh, zc - 0.055), (-0.02, bh + 0.026, zc - 0.038), (-0.02, bh + 0.026, zc + 0.038), (-0.02, bh, zc + 0.055)], 6), 0.0058, 9, smooth=0), color='#2a1c14')


@kind('projector', budget=9000)
def projector(k: Kit) -> None:
    """Light comes out toward +Z. 0 table projector, levelled with a book · 1 ceiling mount (tube grows with the height of the box,
    machine hangs at the bottom) · 2 slide projector with a round tray · 3 film projector with two reels (wants a taller box,
    0.42 × 0.45 × 0.36). `color` = housing."""
    k.gap = 0.06
    k.overflow[:] = [0.012, 0.012, 0.006, 0.0, 0.012, 0.012]
    col = k.accent('#d9d7d0', '#d9d7d0', '#6f8f86', '#3f5a52')
    with k.frame(at=(0, k.y0, 0)):
        if k.v % 4 == 3:
            with k.frame(at=(k.w / 2 - min(0.17, k.w * 0.45) / 2 - 0.056, 0, 0)):
                _projector_film(k, k.w, k.h, k.d, col)
            # cans of the main feature
            r = min(0.085, k.w * 0.2)
            for i, (t, c) in enumerate((('PART 1 OF 1', '#9fa5aa'), ('PART 2 OF 1', '#b9a27e'))):
                y = i * 0.027
                k.add('metal', lathe([(0, 0), (r - 0.002, 0), (r, 0.002), (r, 0.014), (r + 0.0014, 0.0145), (r + 0.0014, 0.024), (r - 0.001, 0.0258), (r * 0.86, 0.0258), (r * 0.84, 0.0246), (0, 0.0246)], 34, sharp=36), at=(-k.w / 2 + r + 0.004 + 0.006 * i, y, k.d * 0.10 - 0.010 * i), color=c)
                with k.frame(at=(-k.w / 2 + r + 0.004 + 0.006 * i, y + 0.0252, k.d * 0.10 - 0.010 * i), rot=(-90, 12, 0)):
                    if i:
                        k.add('paper', poly(rrect(r * 1.1, 0.036, 0.003, 2)), color='#ece4cf', cull=False, crevice=0)
                        write(k, t, 0.0095, INK, at=(0, -0.0045, 0.0002), align='center', hand=0.8, bold=0.15)
        else:
            (_projector_table, _projector_ceiling, _projector_slides)[k.v % 4](k, k.w, k.h, k.d, col)


# ───────────────────────────── plotter ─────────────────────────────

def _on_path(path, L, T, off):
    """Lay flat ink (x, s) on a web that follows path = [(y, z)], s = arc length from its start."""
    def f(p):
        y, z = np.interp(p[:, 1], L, path[:, 0]), np.interp(p[:, 1], L, path[:, 1])
        ty, tz = np.interp(p[:, 1], L, T[:, 0]), np.interp(p[:, 1], L, T[:, 1])
        return np.stack([p[:, 0], y + tz * off, z - ty * off], 1)
    return f


def _strips(x0, x1, s0, s1, n=8) -> Geo:
    return Geo([(x, s0 + (s1 - s0) * i / n, 0) for i in range(n + 1) for x in (x0, x1)], [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(n)], sharp=80)


def _poster(k: Kit, idx: int, W, S, folds, lay) -> None:
    """Poster on the web: x across (±W/2), s = 0 at the print head, growing toward the leading edge, which is the poster's foot.
    So the picture stands upright in front of the machine and its upper part has yet to be printed."""
    def put(g, c, i):
        k.add('paper', slice_at(g, 'y', folds).deform(lay(0.0008 + i * 0.00035)), color=c, cull=False, crevice=0)

    def flipy(g):  # drawn with y up → web coordinates (keeps the winding right)
        return g.deform(lambda p: np.stack([p[:, 0], S - p[:, 1], p[:, 2]], 1))
    top = S - 0.004  # printed so far
    m = W * 0.05
    if idx % 3 == 0:  # THINK BIGGER (as far as it got)
        put(flipy(_strips(-W / 2 + m, W / 2 - m, m, top, 1)), '#1f6f6a', 0)
        n = 7
        for i in range(n):  # a square seen in perspective, again and again, toward the reader
            f = 1 - i * 0.115
            q = [p * 1.0 for p in mark(W * 0.80 * f)]
            cy = S * 0.80
            P = np.concatenate([p + (W * 0.02 * i, cy) for p in q])
            P[:, 1] = np.clip(P[:, 1], m, top)
            g = Geo(np.column_stack([P[:-1], np.zeros(4)]), [(0, 1, 2, 3)], sharp=80)
            put(flipy(g), ('#17544f', '#e65a3f', '#f0e6d2', '#e3a93a', '#26364d', '#e65a3f', '#f0e6d2')[i], 1 + i)
        sz = W * 0.74 / max(1e-6, text('BIGGER', 1.0, small=1, track=0.31)[1])
        st = text('BIGGER', sz, align='center', small=1, track=0.31)[0]
        put(flipy(ribbon([p + (0, m * 2.4) for p in (st)], sz * 0.20, caps=False)), '#f0e6d2', 9)
        put(flipy(ribbon([p + (0, m * 1.45) for p in text('RESOLUTION PERMITTING', W * 0.022, align='center', small=1, track=0.34)[0]], W * 0.0038, caps=False)), '#f0e6d2', 9)
    elif idx % 3 == 1:  # floor plan on blueprint
        put(flipy(_strips(-W / 2 + m * 0.4, W / 2 - m * 0.4, m * 0.4, top, 1)), '#2d5b86', 0)
        w_ = '#dfe8ee'
        a, b0, b1 = W * 0.40, m * 3.2, top - 0.001
        st = [np.array([(-a, b1), (-a, b0), (a, b0), (a, b1)])]
        vp = (W * 0.04, S * 0.60)
        for t in np.linspace(-1, 1, 9):
            st.append(np.array([(a * t, b0), (vp[0] + (a * t - vp[0]) * 0.25, vp[1] + (b0 - vp[1]) * 0.25)]))
        for f in (0.80, 0.60, 0.44, 0.33, 0.25):
            q = [(vp[0] + (x - vp[0]) * f, vp[1] + (y - vp[1]) * f) for x, y in ((-a, S * 1.02), (-a, b0), (a, b0), (a, S * 1.02))]
            q = [(x, min(y, b1)) for x, y in q]
            st.append(np.array(q))
        put(flipy(ribbon((st), 0.0032, caps=False)), w_, 1)
        for i, (t, x) in enumerate((('CORRIDOR 9', -a), ('LENGTH: DEPENDS', 0.0))):
            put(flipy(ribbon([p + (x + 0.01, b0 - m * 1.3) for p in (text(t, W * 0.030, small=1)[0])], W * 0.0052, caps=False)), w_, 1)
        put(flipy(ribbon(([np.array([(-a, b0 - m * 0.5), (a, b0 - m * 0.5)]), np.array([(-a, b0 - m * 0.8), (-a, b0 - m * 0.2)]), np.array([(a, b0 - m * 0.8), (a, b0 - m * 0.2)])]), 0.0022, caps=False)), w_, 1)
    else:  # rings that close only from the right spot
        put(flipy(_strips(-W / 2 + m, W / 2 - m, m, top, 1)), '#f3ead8', 0)
        cx, cy = W * 0.06, S * 0.66
        for i, c in enumerate(('#2b4fb0', '#e8497e', '#f39a3c', '#8fd3b6', '#e8497e')):
            r = W * (0.40 - i * 0.078)
            off = (0.0, 0.016, -0.010, 0.008, 0.0)[i] * W
            t = np.linspace(0, TAU, 60)
            P = np.stack([cx + off + r * np.cos(t), cy + r * np.sin(t)], 1)
            P[:, 1] = np.clip(P[:, 1], m, top)
            P[:, 0] = np.clip(P[:, 0], -W / 2 + m, W / 2 - m)
            put(flipy(ribbon([P], W * 0.052, caps=False)), c, 1 + i)
        put(flipy(_strips(-W / 2 + m, W / 2 - m, m, m * 3.95, 1)), '#f3ead8', 7)
        sz = W * 0.64 / text('STAND HERE', 1.0, small=1, track=0.30)[1]
        put(flipy(ribbon([p + (-W * 0.40, m * 2.3) for p in (text('STAND HERE', sz, small=1, track=0.30)[0])], sz * 0.20, caps=False)), '#17181a', 8)
        put(flipy(ribbon([p + (-W * 0.40, m * 1.35) for p in text('NO, THERE. A BIT LEFT.', W * 0.024, small=1, track=0.28)[0]], W * 0.0040, caps=False)), '#17181a', 8)


@kind('plotter', budget=11000)
def plotter(k: Kit) -> None:
    """Large-format printer on its stand; the poster hangs from the slot into the cloth bin, its upper part not printed yet.
    0 charcoal and white, teal poster · 1 beige 1980s drafting plotter, blueprint · 2 white with bright caps, ring poster.
    `color` = end caps."""
    w, h, d, v = k.w, k.h, k.d, k.v % 3
    k.gap = 0.04
    k.overflow[:] = [0.01, 0.01, 0.006, 0.0, 0.012, 0.012]
    col = k.accent(C.teal, '#8a5a36', '#2b4fb0')
    shell = lin(('#d6d6d2', '#c6b999', '#dcdad3')[v])
    deck = lin(('#2a2d32', '#3a2f26', '#24262a')[v])
    leg = lin(('#3a3f45', '#5a4a3a', '#d9dbdc')[v])
    bh = min(0.27, h * 0.30)  # machine height
    y0 = h - bh - 0.050
    bd = min(0.36, d * 0.54)
    zc = -d / 2 + bd / 2 + 0.055
    with k.frame(at=(0, k.y0, 0)):
        # stand
        lx = w / 2 - 0.13
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * lx, 0, sz * (d / 2 - 0.045))):
                    ch = hw.caster(k, 0.028, yaw=k.r(-60, 60) + (0 if sz > 0 else 180), brake=sz > 0, stem=0.010)
            foot = [[(sx * lx + px, ch + 0.016 + py, z) for px, py in rrect(0.058, hh, 0.008, 3)] for z, hh in ((-d / 2 + 0.012, 0.022), (-d / 2 + 0.05, 0.030), (zc - 0.02, 0.040), (zc + 0.08, 0.040), (d / 2 - 0.05, 0.028), (d / 2 - 0.012, 0.020))]
            g = loft(foot, sharp=32)
            k.add('paint', g._like(uv=None), color=leg)
            k.add('paint', box(0.060, y0 - ch - 0.03, 0.085, 0.006, 2), at=(sx * lx, ch + 0.03 + (y0 - ch - 0.03) / 2, zc), color=leg, grain='y')
            k.add('paint', box(0.10, 0.012, 0.16, 0.002, 1), at=(sx * lx, y0 - 0.006, zc), color=leg)
        k.add('paint', box(2 * lx - 0.058, 0.055, 0.030, 0.005, 2), at=(0, ch + 0.16, zc - 0.01), color=leg, grain='x')
        # machine: extruded profile with an open throat, end caps
        prof = round_poly([(bd / 2 - 0.004, 0.010), (bd / 2, 0.050), (bd / 2 - 0.012, bh * 0.44), (bd * 0.30, bh * 0.50), (bd * 0.28, bh * 0.62), (bd / 2 - 0.03, bh * 0.70), (bd * 0.30, bh * 0.93), (0.0, bh), (-bd * 0.36, bh * 0.97), (-bd / 2, bh * 0.72), (-bd / 2, 0.02), (-bd / 2 + 0.02, 0), (bd / 2 - 0.03, 0)], [0.008, 0.02, 0.012, 0.010, 0.010, 0.014, 0.05, 0.06, 0.05, 0.05, 0.014, 0.01, 0.01], 3)
        cap = 0.118
        k.add('plastic', prism([(-z, y) for z, y in prof], w - 2 * cap).rot(y=90), at=(0, y0, zc), color=shell, uv='box', grain='x')
        # throat: dark lining, rail, carriage at work
        tw = w - 2 * cap - 0.004
        ty = y0 + bh * 0.56
        k.add('plastic', box(tw, bh * 0.115, 0.010), at=(0, ty, zc + bd * 0.292), color='#0b0c0e')
        k.add('chrome', cyl(0.0045, tw, seg=10, axis='x', caps='none'), at=(0, ty + 0.004, zc + bd * 0.33), color=C.steel)
        k.add('plastic', box(0.095, bh * 0.15, 0.052, 0.005, 2), at=(tw * 0.17, ty + 0.006, zc + bd * 0.345), color=deck)
        for i, c in enumerate(('#1a1b1d', '#2aa3b8', '#c23b6e', '#e3b92a')):
            k.add('plastic', box(0.014, bh * 0.07, 0.004, 0.001, 1), at=(tw * 0.17 - 0.030 + i * 0.020, ty + 0.012, zc + bd * 0.345 + 0.0265), color=c)
        k.add('glow', plane(0.05, 0.003), at=(tw * 0.17, ty - 0.012, zc + bd * 0.345 + 0.0268), color=(1.8, 2.2, 2.6), cull=False, crevice=0)
        # smoked window over the platen
        with k.frame(at=(0, y0 + bh * 0.83, zc + bd * 0.355), rot=(-37, 0, 0)):
            k.add('clear', poly(rrect(tw * 0.94, bh * 0.20, 0.006, 2)), at=(0, 0, 0.013), color=(0.05, 0.055, 0.06), cull=False, crevice=0)
            k.add('plastic', poly(rrect(tw * 0.95, bh * 0.21, 0.006, 2)), at=(0, 0, 0.0092), color='#0d0e10', cull=False, crevice=0)
        for s in (-1, 1):  # end caps: a size larger, coloured cheek
            x = s * (w / 2 - cap / 2)
            solid = round_poly([(bd * 0.52, 0.004), (bd * 0.52, bh * 0.62), (bd * 0.33, bh * 0.98), (0, bh * 1.03), (-bd * 0.40, bh * 1.0), (-bd * 0.52, bh * 0.70), (-bd * 0.52, 0.004)], [0.02, 0.04, 0.05, 0.08, 0.05, 0.05, 0.02], 4)
            k.add('plastic', prism([(-z, y) for z, y in solid], cap - 0.004, 0.007, 3).rot(y=90), at=(x, y0, zc), color=shell.shade(0.97) if v != 2 else shell, uv='box')
            k.add('plastic', prism([(-z * 0.80, (y - bh / 2) * 0.76 + bh / 2) for z, y in solid], 0.006, 0.002, 1).rot(y=90), at=(s * (w / 2 - 0.0005), y0, zc), color=col, uv='box')
        # control panel on the right cap
        with k.frame(at=(w / 2 - cap / 2, y0 + bh * 0.815, zc + bd * 0.425), rot=(-36, 0, 0)):
            k.add('plastic', prism(rrect(cap - 0.022, bh * 0.36, 0.006, 3), 0.009, 0.001, 1).drop('nz'), at=(0, 0, 0.0027), color=deck, uv='box')
            pw, ph = cap - 0.036, bh * 0.17
            ink(k, poly(rrect(pw, ph, 0.002, 2)), (0.020, 0.052, 0.062), at=(0, bh * 0.065, 0.0074), slot='glow', lift=0)
            write(k, '47%', ph * 0.42, (0.5, 1.1, 1.0), at=(-pw * 0.42, bh * 0.065 - ph * 0.02, 0.0076), slot='glow', caps=False, bold=0.16)
            write(k, 'ETA: Q3', ph * 0.20, (0.45, 0.55, 0.60), at=(-pw * 0.42, bh * 0.065 - ph * 0.36, 0.0076), slot='glow', caps=False, bold=0.15)
            for i in range(6):
                k.add('rubber', prism(rrect(0.014, 0.010, 0.003, 2), 0.003, 0.0008, 1).drop('nz'), at=(-0.022 + (i % 3) * 0.022, -bh * 0.075 - (i // 3) * 0.018, 0.0080), color=('#e65a3f', '#c4c8cc', '#c4c8cc', '#c4c8cc', '#c4c8cc', '#3fa060')[i], uv='box')
        ink(k, mark(0.040), col, 0.0056, at=(-w / 2 + cap / 2, y0 + bh * 0.30, zc + bd * 0.52 + 0.0004))
        write(k, ('WIDEFORMAT 44', 'DRAFTSCOPE 86', 'WIDEFORMAT 44')[v], 0.0085, deck, at=(-w * 0.30, y0 + 0.022, zc + bd / 2 + 0.0002), bold=0.17, small=1)
        # paper roll on its cradle behind
        ry, rz, rr = h - 0.062, zc - bd * 0.34, 0.058
        rw = tw * 0.88
        k.add('paper', cyl(rr, rw, seg=28, axis='x', bevel=0.001), at=(0, ry, rz), color='#efece4')
        for s in (-1, 1):
            k.add('cardboard', cyl(0.030, 0.004, seg=18, axis='x'), at=(s * (rw / 2 + 0.001), ry, rz), color=grey(1.2))
            k.add('plastic', cyl(0.040, 0.016, seg=22, bevel=0.003, axis='x'), at=(s * (rw / 2 + 0.012), ry, rz), color=col)
            k.add('plastic', box(0.024, 0.090, 0.050, 0.006, 2), at=(s * (rw / 2 + 0.028), ry - 0.050, rz), color=deck)
        # web: throat → over the lip → down → into the bin
        z1 = zc + bd * 0.52
        by = max(0.20, y0 * 0.40)
        path = catmull([(ty - 0.004, zc + bd * 0.33), (ty - 0.010, zc + bd * 0.46), (ty - 0.045, z1 + 0.022), (y0 - 0.02, z1 + 0.030), ((y0 + by) / 2 + 0.05, z1 + 0.052), (by + 0.045, z1 + 0.085), (by + 0.012, min(d / 2 - 0.035, z1 + 0.125))], 7)
        L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        T = np.gradient(path, axis=0)
        T /= np.linalg.norm(T, axis=1)[:, None]
        S = float(L[-1])
        P = np.array([[(x, y, z) for x in (-rw / 2, rw / 2)] for y, z in path])
        g = sheet(P[::-1], sharp=80)
        g = g.flip() if g.face_normals()[0][0, 2] < 0 else g
        k.add('paper', g, color='#e4e1d8', cull=False, crevice=0.3)
        gn = g.vertex_normals()
        k.add('paper', g.deform(lambda p: p - gn * 0.0008).flip(), color='#e6e2d8', cull=False, crevice=0.3)
        _poster(k, v, rw - 0.016, S - 0.03, L, lambda off: _on_path(path, L, T, off))
        # cloth bin: sling between two rods
        a, b = np.array([by + 0.105, zc + bd * 0.30]), np.array([by + 0.085, d / 2 - 0.016])
        q = [(a[0] + (b[0] - a[0]) * t - 0.115 * math.sin(t * math.pi) ** 0.8, a[1] + (b[1] - a[1]) * t) for t in np.linspace(0, 1, 11)]
        Sg = [[(x * (rw + 0.10), y - 0.010 * math.cos(x * math.pi) * math.sin(i / 10 * math.pi) + 0.004 * math.sin(x * 17 + i), z) for x in np.linspace(-0.5, 0.5, 11)] for i, (y, z) in enumerate(q)]
        g = sheet(Sg, sharp=85, soft=True)
        g = g if g.face_normals()[0][:, 1].mean() > 0 else g.flip()
        k.add('fabric', _two(g, 0.002), color='#4a4f55' if v != 1 else '#7a6a52', cull=False)
        for (y, z) in (a, b):
            k.add('metal', cyl(0.0065, rw + 0.15, seg=10, bevel=0.001, axis='x'), at=(0, y, z), color='#b9bec4')
        for s in (-1, 1):
            x = s * lx
            k.add('paint', bar((x, a[0], zc + 0.04), (x, b[0], b[1]), 0.010, 0.020, 0.002), color=leg)
            for (y, z) in (a, b):
                k.add('plastic', cyl(0.0115, 0.016, seg=12, bevel=0.002, axis='x'), at=(x, y, z), color=deck)


# ───────────────────────────── easels ─────────────────────────────

def _painting(k: Kit, w, h, idx: int) -> None:
    """Canvas centred in the frame, painted side +Z: thick flat shapes, visible strokes, an unfinished corner."""
    t = 0.018
    k.add('fabric', box(w, h, t, 0.0025, 2), at=(0, 0, 0), color='#e6dfcf')
    lay = [0.0]

    def pt(g, c, step=0.00022):
        lay[0] += step
        ink(k, g, c, slot='paint', at=(0, 0, t / 2 + 0.0002 + lay[0]), lift=0)

    def dab(x, y, L, ww, a, c, n=5):  # one brush stroke with frayed ends
        p = np.array([(-L / 2 + L * i / n, 0.006 * L * math.sin(i * 1.7 + x * 9) * 3) for i in range(n + 1)])
        ca, sa = math.cos(a * DEG), math.sin(a * DEG)
        p = np.stack([x + p[:, 0] * ca - p[:, 1] * sa, y + p[:, 0] * sa + p[:, 1] * ca], 1)
        p[:, 0] = np.clip(p[:, 0], -w / 2 + ww, w / 2 - ww)
        p[:, 1] = np.clip(p[:, 1], -h / 2 + ww, h / 2 - ww)
        z0 = lay[0]  # dabs lie side by side: all of them share the same three films
        pt(ribbon([p], ww), c, 0.00022 + 0.00003 * (len(k.parts) % 4))
        for q in (-0.36, -0.05, 0.30):  # bristle marks
            o = p + np.array([-sa, ca]) * ww * q
            pt(ribbon([o[1:] if q > -0.1 else o[:-1]], ww * 0.07, caps=False), lin(c).shade(1.22 if q > 0 else 0.84), 0.00015 if q < -0.2 else 0.0)
        lay[0] = z0
    vx, vy = w * 0.10, h * 0.08
    if idx % 2 == 0:  # corridor in one-point perspective, warm light at the end
        co = [np.array(q) for q in ((-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2))]
        V_ = np.array([vx, vy])
        Z = lambda q, s: V_ + (np.asarray(q) - V_) * s
        mix = lambda a, b, t: tuple(np.array(lin(a).rgb) * (1 - t) + np.array(lin(b).rgb) * t)
        cuts = [1.0, 0.80, 0.635, 0.50, 0.39, 0.30, 0.225]
        z0 = lay[0]
        for i, (near, far) in enumerate((('#4e2219', '#c8743f'), ('#12403f', '#3f9b91'), ('#b9a888', '#fbedc8'), ('#1d5a58', '#63b6a6'))):
            a, b = co[i], co[(i + 1) % 4]
            for j, (s0, s1) in enumerate(zip(cuts, cuts[1:])):  # every bay of the corridor a little lighter than the one before
                lay[0] = z0
                jj = lambda: 1 + k.r(-0.012, 0.012) * (0 < j)
                pt(poly([Z(a, s0 * jj()), Z(b, s0 * jj()), Z(b, s1 * 0.985), Z(a, s1 * 0.985)]), mix(near, far, (j / 5) ** 1.25))
        lay[0] = z0 + 0.00022
        for j, s in enumerate(cuts[1:-1]):  # pilasters and beams: a dark and a lit edge at every joint
            for i in range(4):
                a, b = Z(co[i], s), Z(co[(i + 1) % 4], s)
                pt(ribbon([np.array([a, b])], 0.0075 * s, caps=False), ('#2f130e', '#0c2f2e', '#93815f', '#123f3e')[i], 0.0)
            pt(ribbon([np.array([Z(co[i], s * 0.985), Z(co[i + 1], s * 0.985)]) for i in (1, 2)] + [np.array([Z(co[3], s * 0.985), Z(co[0], s * 0.985)])], 0.0042 * s, caps=False), '#e9d3a0', 0.00004 if j == 0 else 0.0)
        D = [Z(q, cuts[-1]) for q in co]
        pt(poly(D), '#f7dc8f')
        dw_, y0_ = (D[1][0] - D[0][0]), D[0][1]
        pt(rect(D[0][0] + dw_ * 0.24, y0_, D[1][0] - dw_ * 0.24, D[2][1] - (D[2][1] - y0_) * 0.18), '#fff8e2')
        # light spilling out of the door along the floor, doors in the walls, lamps
        pt(poly([(vx - dw_ * 0.26, y0_), (vx + dw_ * 0.26, y0_), (vx + w * 0.17, -h / 2), (vx - w * 0.21, -h / 2)]), '#d98a4a')
        pt(poly([(vx - dw_ * 0.15, y0_), (vx + dw_ * 0.15, y0_), (vx + w * 0.035, -h / 2), (vx - w * 0.085, -h / 2)]), '#f0b56a')
        z0 = lay[0]
        for side in (-1, 1):
            for j in range(4):
                s0, s1 = cuts[j] * 0.955, cuts[j + 1] * 1.055
                X = side * w / 2
                base, hd = -h / 2, h * 0.10
                lay[0] = z0
                pt(poly([Z((X, base), s0), Z((X, base), s1), Z((X, hd), s1), Z((X, hd), s0)]), mix('#0d2f33', '#2d7a74', (j / 4)) if side > 0 else mix('#123b3f', '#3a8d83', (j / 4)))
                pt(poly([Z((X, base + h * 0.02), s0 * 0.985), Z((X, base + h * 0.02), s0 * 0.955), Z((X, hd), s0 * 0.955), Z((X, hd), s0 * 0.985)]), mix('#5f9a8c', '#d8e2b8', j / 4))
        for j in range(5):
            s0, s1 = cuts[j] * 0.93, cuts[j] * 0.86
            pt(poly([Z((-w * 0.11 + vx * 0.4, h / 2), s0), Z((w * 0.11 + vx * 0.4, h / 2), s0), Z((w * 0.11 + vx * 0.4, h / 2), s1), Z((-w * 0.11 + vx * 0.4, h / 2), s1)]), '#fffbe9', 0.00022 if j == 0 else 0.0)
        # a small figure who is, in truth, very large; and its shadow, which reaches the frame
        pt(poly([(vx - w * 0.010, y0_ + 0.001), (vx + w * 0.012, y0_ + 0.001), (vx + w * 0.050, -h / 2), (vx - w * 0.040, -h / 2)]), '#6a321f')
        pt(poly([(vx - w * 0.013, y0_), (vx + w * 0.013, y0_), (vx + w * 0.011, y0_ + h * 0.056), (vx + w * 0.004, y0_ + h * 0.066), (vx - w * 0.004, y0_ + h * 0.066), (vx - w * 0.011, y0_ + h * 0.056)]), '#1d1a22')
        pt(poly(ellipse(w * 0.0150, w * 0.0175, 10)).move(vx, y0_ + h * 0.076, 0), '#1d1a22')
        lay[0] += 0.0002
        z0 = lay[0]
        for i in range(26):  # broad strokes that follow the vanishing lines, tone in tone, on floor and ceiling
            s = (i % 3 % 2) * 2
            u = k.r(-0.92, 0.92)
            base = np.array([(u * w / 2, -h / 2), (w / 2, u * h / 2), (u * w / 2, h / 2), (-w / 2, u * h / 2)][s])
            q0 = k.r(0.42, 0.97)
            q1 = q0 * k.r(0.72, 0.90)
            if s == 0 and abs(u) < 0.42:
                continue
            a, b = Z(base, q0), Z(base, q1)
            t_ = float(np.clip((1 - q0) * 1.6, 0, 1))
            c = mix(*(('#4e2219', '#c8743f'), ('#12403f', '#3f9b91'), ('#b9a888', '#fbedc8'), ('#1d5a58', '#63b6a6'))[s], t_)
            f = (1.16 if i % 3 else 0.86) if s == 0 else (1.05 if i % 2 else 0.93)
            lay[0] = z0 + 0.00006 * (i % 3)
            ln = np.array([a + (b - a) * t + np.array([0.0, 0.0012 * math.sin(t * 9 + i)]) for t in np.linspace(0, 1, 5)])
            pt(ribbon([ln], w * 0.026 * q0), tuple(min(1.0, v * f) for v in c), 0.0001)
            nn_ = np.array([-(b - a)[1], (b - a)[0]]) / max(1e-6, np.linalg.norm(b - a))
            pt(ribbon([ln[1:] + nn_ * w * 0.006 * q0, ln[:-1] - nn_ * w * 0.005 * q0], w * 0.0022 * q0, caps=False), tuple(min(1.0, v * f * 1.22) for v in c), 0.0001)
        lay[0] = z0 + 0.0006
    else:  # broken circles
        pt(rect(-w / 2 + 0.0, -h / 2, w / 2, h / 2), '#efe3cd')
        for i in range(9):
            dab(k.r(-0.35, 0.35) * w, h * (0.40 - i * 0.10), w * k.r(0.4, 0.8), h * 0.055, k.r(-8, 8), ('#f3d9c0', '#f6e9d2', '#ecd2bd')[i % 3])
        lay[0] += 0.0008
        for i, (c, r, x, y, a0, a1) in enumerate((('#2b4fb0', 0.36, 0.02, 0.05, 20, 235), ('#e8497e', 0.29, 0.00, 0.04, 110, 400), ('#f39a3c', 0.22, 0.03, 0.06, -60, 190), ('#8fd3b6', 0.15, 0.01, 0.03, 60, 330), ('#17181a', 0.065, 0.05, 0.05, 0, 372))):
            q = np.linspace(a0, a1, 34) * DEG
            p = np.stack([x * w + r * w * np.cos(q), y * h + r * w * np.sin(q)], 1)
            pt(ribbon([p], w * 0.052), c)
            for o in (-0.36, 0.30):
                rr = r + 0.052 * o
                pt(ribbon([np.stack([x * w + rr * w * np.cos(q[2:-3]), y * h + rr * w * np.sin(q[2:-3])], 1)], w * 0.004, caps=False), lin(c).shade(1.3 if o > 0 else 0.75))
        for i in range(4):  # drips
            rx_, cx_, cy_, an = ((0.36, 0.02, 0.05, 214), (0.29, 0.00, 0.04, 246), (0.22, 0.03, 0.06, -52), (0.29, 0.00, 0.04, 300))[i]  # each starts in its ring
            xx = (cx_ + rx_ * math.cos(an * DEG)) * w
            y1 = cy_ * h + (rx_ * math.sin(an * DEG) - 0.022) * w
            pt(ribbon([np.array([(xx, y1), (xx + 0.001, y1 - h * 0.10), (xx, y1 - h * (0.14 + 0.05 * (i % 2)))])], 0.0058), ('#2b4fb0', '#e8497e', '#f39a3c', '#e8497e')[i])
            pt(poly(ellipse(0.0105, 0.0140, 10)).move(xx, y1 - h * (0.14 + 0.05 * (i % 2)), 0), ('#2b4fb0', '#e8497e', '#f39a3c', '#e8497e')[i])


def _flipchart(k: Kit, w, h, d, col: Color) -> None:
    """Aluminium tripod with a half-used pad. The agenda is the agenda."""
    bw, bh = w - 0.03, min(h * 0.58, 1.02)
    top = h - 0.055
    lean = 7.0
    z0 = d * 0.10
    y_ = top - bh / 2
    legc = '#c3c8cd'
    tz = lambda y: z0 + (top - y) * math.tan(lean * DEG)
    hub = np.array([0, top - 0.05, z0 - 0.045])
    for s in (-1, 1):
        a, b = hub + (s * 0.05, 0, 0.004), np.array([s * (w / 2 - 0.05), 0.010, d / 2 - 0.040])
        m = a + (b - a) * 0.52
        k.add('metal', rod(a, b, 0.0105, 12), color=legc)
        k.add('metal', rod(a, m, 0.0140, 14, 0.002), color=legc)
        k.add('plastic', cyl(0.0175, 0.045, seg=14, bevel=0.003).align(b - a, tuple(m)), color=C.black)
        k.add('plastic', box(0.010, 0.030, 0.012, 0.003, 1), at=tuple(m + (0, 0, 0.018)), color=col)
        k.add('rubber', lathe([(0, 0), (0.016, 0), (0.017, 0.004), (0.012, 0.030), (0, 0.032)], 14, sharp=50), at=(b[0], 0, b[2]), color=C.rubber)
    b = np.array([0, 0.010, -d / 2 + 0.030])
    k.add('metal', rod(hub, b, 0.0105, 12), color=legc)
    k.add('metal', rod(hub, hub + (b - hub) * 0.52, 0.0140, 14, 0.002), color=legc)
    k.add('plastic', cyl(0.0175, 0.045, seg=14, bevel=0.003).align(b - hub, tuple(hub + (b - hub) * 0.52)), color=C.black)
    k.add('rubber', lathe([(0, 0), (0.016, 0), (0.017, 0.004), (0.012, 0.030), (0, 0.032)], 14, sharp=50), at=(b[0], 0, b[2]), color=C.rubber)
    with k.frame(at=(0, y_, tz(y_)), rot=(-lean, 0, 0)):
        k.add('paint', prism(rrect(bw, bh, 0.014, 4), 0.012, 0.003, 2), color='#e9eaea', uv='box')
        k.add('plastic', box(0.14, 0.10, 0.030, 0.006, 2), at=(0, bh * 0.36, -0.020), color=C.black)
        k.add('metal', box(bw * 0.86, 0.034, 0.016, 0.004, 2), at=(0, bh / 2 - 0.022, 0.014), color='#aeb4ba', grain='x')
        for s in (-1, 1):
            k.add('plastic', cyl(0.013, 0.018, seg=16, bevel=0.003, axis='z', caps='top'), at=(s * bw * 0.36, bh / 2 - 0.022, 0.028), color=col)
        pw, ph = bw * 0.90, bh * 0.90
        pt = 0.012
        yt = bh / 2 - 0.040
        k.add('paper', box(pw, ph, pt), at=(0, yt - ph / 2, 0.006 + pt / 2), color='#efece4')
        # used sheets thrown over the back
        P = [[(x, y, z) for x in (-pw / 2, pw / 2)] for y, z in catmull([(yt - 0.012, 0.0200), (bh / 2 + 0.020, 0.0225), (bh / 2 + 0.036, 0.002), (bh / 2 + 0.018, -0.026), (bh * 0.30, -0.046), (bh * 0.02, -0.040)], 4)]
        g = sheet(P[::-1], sharp=80)
        k.add('paper', _two(g, 0.0008), color='#e9e5da', cull=False)
        with k.frame(at=(0, yt - ph / 2, 0.006 + pt)):
            curl, cor = 0.020, 0.030
            k.add('paper', _two(sheet_paper(pw - 0.004, ph - 0.004, curl=curl, corner=cor, ny=8), 0.0005), at=(0, 0, 0.0012), color='#e4e1d8', cull=False, crevice=0.3)
            hnd = _Hand(k, pw - 0.004, ph - 0.004, width=0.0072, lift=0.0024, warp=on_sheet(pw - 0.004, ph - 0.004, curl, cor))
            s = pw * 0.092
            K, R, G, B = MARKERS
            hnd.txt('AGENDA', s * 1.15, 0, ph * 0.355, B, 1.25)
            hnd.line([(-pw * 0.30, ph * 0.330), (pw * 0.31, ph * 0.336)], R, 1.2)
            x = -pw * 0.42
            for i, t in enumerate(('1. AGENDA', '2. REVIEW 1.', '3. SHRINK 2.', '4. LUNCH', '5. SCOPE')):
                hnd.txt(t, s * (0.72 - 0.035 * i), x, ph * (0.215 - i * 0.115), K, 1.0, 'left')
            hnd.line([(x + pw * 0.10, ph * -0.115), (x + pw * 0.52, ph * -0.105)], R, 1.1)
            hnd.txt('CREEP!', s * 0.70, pw * 0.27, ph * -0.300, R, 1.2)
            hnd.ring(-pw * 0.13, ph * -0.226, pw * 0.27, ph * 0.050, R, 1.0)
            hnd.txt('\u2713', s * 0.75, pw * 0.16, ph * 0.212, G, 1.4)
            hnd.line([(-pw * 0.40, -ph * 0.40), (-pw * 0.10, -ph * 0.40)], B, 0.8, dash=True)
            hnd.done()
        _marker_tray(k, bw * 0.52, -bh / 2 - 0.004, 0.006, '#aeb4ba')


def _easel_studio(k: Kit, w, h, d, col: Color, splat: bool) -> None:
    """Oak A-frame with a hinged rear leg, canvas on a peg ledge, clamp on the mast."""
    zt = -d * 0.02
    lean = float(np.clip(math.degrees(math.atan2(d / 2 - 0.032 - zt, h - 0.10)), 6, 14))
    A = np.array([0, h - 0.10, zt])
    wood = grey(0.98)
    ty = lambda y: zt + (h - 0.10 - y) * math.tan(lean * DEG)
    fx = w / 2 - 0.030
    zf = ty(0.0)
    zf = min(zf, d / 2 - 0.030)
    for s in (-1, 1):
        a, b = np.array([s * 0.055, h - 0.10, zt]), np.array([s * fx, 0.012, zf])
        k.add('oak', bar(a, b, 0.040, 0.022, 0.003, up=(0, 0, 1)), color=wood)
        k.add('rubber', box(0.044, 0.014, 0.028, 0.003, 1), at=(b[0], 0.007, b[2]), color=C.rubber)
    k.add('oak', bar((0, h - 0.06, zt - 0.020), (0, 0.010, -d / 2 + 0.022), 0.036, 0.022, 0.003, up=(0, 0, 1)), color=grey(0.92))
    k.add('rubber', box(0.040, 0.014, 0.028, 0.003, 1), at=(0, 0.007, -d / 2 + 0.024), color=C.rubber)
    mast_t = h - 0.004
    k.add('oak', bar((0, h * 0.17, ty(h * 0.17) + 0.018), (0, mast_t, ty(mast_t) + 0.018), 0.044, 0.018, 0.0025, up=(0, 0, 1)), color=grey(1.05))
    k.add('oak', box(0.150, 0.050, 0.024, 0.003, 2), at=(0, h - 0.115, zt), color=wood)
    for x in (-0.055, 0.0, 0.055):
        with k.frame(at=(x, h - 0.115, zt + 0.0125)):
            k.add('brass', lathe([(0.0085, 0), (0.0078, 0.002), (0, 0.0032)], 12, sharp=60).rot(x=90))
    for y, hh in ((h * 0.20, 0.045),):
        f = (h - 0.10 - y) / (h - 0.112)
        k.add('oak', box(2 * (0.055 + (fx - 0.055) * f), hh, 0.020, 0.003, 2), at=(0, y, ty(y) - 0.002), color=wood, grain='x')
    # ledge, canvas, clamp
    ly = h * 0.40
    cw, ch = min(w - 0.03, 0.78), min(h * 0.50, 0.92)
    k.add('oak', box(w - 0.06, 0.020, 0.085, 0.003, 2), at=(0, ly, ty(ly) + 0.050), color=wood, grain='x')
    k.add('oak', box(w - 0.06, 0.028, 0.012, 0.003, 2), at=(0, ly + 0.006, ty(ly) + 0.090), color=wood, grain='x')
    k.add('brass', cyl(0.014, 0.030, seg=16, bevel=0.002, axis='z'), at=(0, ly - 0.026, ty(ly) + 0.040))
    cy = ly + 0.011 + ch / 2 * math.cos(lean * DEG)
    with k.frame(at=(0, cy, ty(cy) + 0.040), rot=(-lean, 0, 0)):
        _painting(k, cw, ch, 1 if splat else 0)
        k.add('oak', box(0.050, 0.036, 0.050, 0.004, 2), at=(0, ch / 2 + 0.012, 0.004), color=wood)
        k.add('brass', cyl(0.011, 0.022, seg=14, bevel=0.002, axis='z'), at=(0, ch / 2 + 0.014, 0.034))
        for sx in (-1, 1):  # stretcher on the back
            k.add('oak', box(0.040, ch - 0.01, 0.014), at=(sx * (cw / 2 - 0.022), 0, -0.014), color=grey(0.9), grain='y')
            k.add('oak', box(cw - 0.084, 0.040, 0.014), at=(0, sx * (ch / 2 - 0.022), -0.014), color=grey(0.9), grain='x')
    # brushes and a tube on the ledge, rag over the brace, chain
    zz = ty(ly) + 0.070
    pen(k, (-w * 0.24, ly + 0.0155, zz), (0, 6, 0), '#e8497e' if splat else '#7a3f2c', length=0.23, kind_='brush')
    pen(k, (-w * 0.18, ly + 0.0155, zz - 0.014), (0, -5, 0), '#f39a3c' if splat else '#f4d98c', length=0.20, kind_='brush')
    with k.frame(at=(w * 0.24, ly + 0.019, zz - 0.004), rot=(0, 14, 0)):  # squeezed tube
        P = [[(-0.050 + 0.085 * t, 0.0085 * math.sin(q) * (0.15 + 0.85 * min(1, t * 1.6)), 0.013 * math.cos(q) * (1.15 - 0.25 * t)) for q in np.linspace(0, TAU, 13)] for t in np.linspace(0, 1, 6)]
        g = sheet(P, sharp=80)
        c = g.v[g.lv[:4]].mean(0)
        k.add('metal', g if g.face_normals()[0][0] @ (c * (0, 1, 1)) > 0 else g.flip(), color='#c9ccce', cull=False)
        k.add('paper', lathe([(0.0108, -0.018), (0.0112, -0.014), (0.0112, 0.014), (0.0108, 0.018)], 14, sharp=60).rot(z=-90).scale(1, 0.78, 1.18), at=(0.004, 0, 0), color=col, cull=False)
        k.add('plastic', cyl(0.0075, 0.014, 0.0065, 12, bevel=0.001, axis='x'), at=(0.044, 0, 0), color='#1c1d20')
    rx, ry_ = w * 0.20, h * 0.20 + 0.026
    P = [[(rx + x + 0.006 * math.sin(i * 2 + x * 60), ry_ - yy, ty(h * 0.2) + z + 0.006 * math.sin(x * 70)) for x in np.linspace(-0.055, 0.055, 8)] for i, (yy, z) in enumerate(((0.17, 0.020), (0.10, 0.019), (0.03, 0.016), (0.0, 0.006), (0.0, -0.010), (0.04, -0.020), (0.13, -0.022)))]
    g = sheet(P, sharp=85, soft=True)
    g = g if g.face_normals()[0][0, 2] > 0 else g.flip()
    k.add('fabric', _two(g, 0.0014), color='#cfc5b0', cull=False)
    for i, (x, yy, r) in enumerate(((-0.02, 0.12, 0.012), (0.024, 0.07, 0.015), (-0.005, 0.045, 0.009))):
        k.add('paint', poly(ellipse(r * 2, r * 1.6, 9)), at=(rx + x, ry_ - yy, ty(h * 0.2) + 0.0275), color=('#e65a3f', '#2b4fb0', '#e3a93a')[i], cull=False, crevice=0)
    k.add('metal', tube(hw.drape((0, h * 0.30, ty(h * 0.30) - 0.004), (0, h * 0.30, -d * 0.36), 0.04, 6), 0.0016, 5, smooth=4), color='#b9bec4')
    if splat:  # years of work on the timber
        for i in range(34):
            s = (-1, 1)[i % 2]
            t = k.r(0.1, 0.95)
            a, b = np.array([s * 0.055, h - 0.10, zt]), np.array([s * fx, 0.012, zf])
            p = a + (b - a) * t
            r = k.r(0.002, 0.009)
            k.add('paint', poly(ellipse(r * 2, r * k.r(1.6, 3.4), 8)), at=tuple(p + (k.r(-0.010, 0.010), 0, 0.0122)), rot=(-lean, 0, 0), color=k.choice(('#2b4fb0', '#e8497e', '#f39a3c', '#8fd3b6', '#f0ece2', '#17181a')), cull=False, crevice=0)
        for i in range(16):
            r = k.r(0.002, 0.008)
            k.add('paint', poly(ellipse(r * 2, r * 1.8, 8)).rot(x=-90), at=(k.r(-0.42, 0.42) * w, ly + 0.0106, ty(ly) + k.r(0.056, 0.080)), color=k.choice(('#2b4fb0', '#e8497e', '#f39a3c', '#8fd3b6', '#f0ece2')), cull=False, crevice=0)


def _easel_display(k: Kit, w, h, d, col: Color) -> None:
    """Brass display easel with a gilt frame: the portrait of the employee of the month, position vacant."""
    zt = -d * 0.06
    lean = float(np.clip(math.degrees(math.atan2(d / 2 - 0.024 - zt, h)), 6, 14))
    ty = lambda y: zt + (h - y) * math.tan(lean * DEG)
    zf = min(d / 2 - 0.022, ty(0))
    ly = h * 0.36
    for s in (-1, 1):
        a, b = np.array([s * 0.018, h - 0.13, zt + 0.02]), np.array([s * (w / 2 - 0.035), 0.006, zf])
        k.add('brass', rod(a, b, 0.0088, 14))
        k.add('brass', sphere(0.0130, 14, 9), at=(b[0], 0.013, b[2]))
        f = (h - 0.13 - ly) / (h - 0.136)
        p = a + (b - a) * f
        # curled hook that carries the frame
        hk = [tuple(p), tuple(p + (0, 0.000, 0.045)), tuple(p + (0, 0.004, 0.070)), tuple(p + (0, 0.030, 0.076)), tuple(p + (0, 0.040, 0.062))]
        k.add('brass', tube(hk, 0.0065, 10, smooth=6, caps='round'))
        k.add('brass', lathe([(0.0125, -0.012), (0.0135, -0.010), (0.0135, 0.010), (0.0125, 0.012)], 16, sharp=40).align(b - a, tuple(p)))
    k.add('brass', rod((0, h - 0.13, zt), (0, 0.008, -d / 2 + 0.022), 0.0080, 12))
    k.add('brass', sphere(0.0120, 14, 9), at=(0, 0.012, -d / 2 + 0.022))
    k.add('brass', lathe([(0, 0), (0.020, 0.002), (0.026, 0.012), (0.020, 0.024), (0.010, 0.032), (0.0085, 0.060), (0.014, 0.072), (0.016, 0.084), (0.010, 0.098), (0.004, 0.118), (0, 0.128)], 20, sharp=60), at=(0, h - 0.150, zt + 0.010))
    y = h * 0.22
    f = (h - 0.13 - y) / (h - 0.136)
    k.add('brass', rod((-(0.018 + (w / 2 - 0.053) * f), y, ty(y) * 0.98), ((0.018 + (w / 2 - 0.053) * f), y, ty(y) * 0.98), 0.0058, 10))
    k.add('metal', tube(hw.drape((0, h * 0.22, ty(h * 0.22) - 0.01), (0, h * 0.24, -d * 0.40), 0.05, 6), 0.0014, 5, smooth=4), color='#c9a25a')
    fw, fh = min(w - 0.05, 0.66), min(h * 0.50, 0.86)
    cy = ly + 0.008 + fh / 2 * math.cos(lean * DEG)
    with k.frame(at=(0, cy, ty(cy) + 0.040), rot=(-lean, 0, 0)):
        m = 0.062
        prof = round_poly([(0, -0.014), (m, -0.014), (m, -0.002), (m * 0.80, 0.004), (m * 0.66, 0.002), (m * 0.40, 0.014), (m * 0.16, 0.020), (0, 0.010)], [0, 0, 0.001, 0.003, 0.004, 0.012, 0.008, 0.004], 2)
        for s, (l, r) in ((0, (fw, 0)), (1, (fw, 180)), (2, (fh, 90)), (3, (fh, -90))):
            o = (fh if s < 2 else fw) / 2
            pts = []
            for q, zz in prof:
                pts.append((q, zz))
            Pm = [[(x * (l / 2 - q), -(o - q), zz) for q, zz in pts + pts[:1]] for x in (-1, 1)]
            g = sheet(np.array(Pm).transpose(1, 0, 2), sharp=34)
            g = g.rot(z=r)
            k.add('brass', _outward(g)._like(uv=None), color=grey(0.86 + 0.08 * (s % 3)), cull=False)
        iw, ih = fw - 2 * m, fh - 2 * m
        k.add('walnut', rect(-fw / 2 + 0.01, -fh / 2 + 0.01, fw / 2 - 0.01, fh / 2 - 0.01).flip(), at=(0, 0, -0.0135), color=grey(0.8), cull=False)
        k.add('paint', rect(-iw / 2, -ih / 2, iw / 2, ih / 2), at=(0, 0, -0.004), color=col, cull=False, crevice=0.6)
        # vignette, chair, nobody
        vg = sheet([[(x, y, 0) for x in np.linspace(-iw / 2, iw / 2, 13)] for y in np.linspace(-ih / 2, ih / 2, 15)], sharp=80)
        pool = np.array([0.45 + 2.6 * math.exp(-(((q[0] + iw * 0.06) / (iw * 0.34)) ** 2 + ((q[1] - ih * 0.10) / (ih * 0.34)) ** 2)) for q in vg.v])[vg.lv]
        k.add('paint', vg, at=(0, 0, -0.0034), color=col, cull=False, crevice=0, vcol=lambda p_, n_: pool)
        c1, c1h, c1d = '#7c4124', '#b87a45', '#4a2413'
        c2, c2h, c2d = '#9c2f28', '#cf5a48', '#651a18'
        pz = [-0.0026]

        def put(pts, c, step=0.00022):
            pz[0] += step
            k.add('paint', poly(pts), at=(0, -ih * 0.03, pz[0]), color=c, cull=False, crevice=0)
        u = iw * 0.62
        fy = -0.80 * u
        # boards of the floor and the long shadow of nobody
        k.add('paint', rect(-iw / 2, -ih / 2, iw / 2, -ih * 0.03 + fy + 0.16 * u), at=(0, 0, -0.0027), color=col.shade(0.55), cull=False, crevice=0)
        put([(0.04 * u, fy + 0.02 * u), (0.60 * u, fy + 0.02 * u), (0.79 * u, fy + 0.12 * u), (0.30 * u, fy + 0.12 * u)], '#0f1412')
        arch_ = lambda s_, yb, yt, yc: round_poly([(-s_ * u, yb * u), (s_ * u, yb * u), (s_ * 1.08 * u, yt * u), (0.0, yc * u), (-s_ * 1.08 * u, yt * u)], 0.09 * u, 5)
        put(arch_(0.42, -0.10, 0.62, 0.82), c1d)
        put([(x - 0.012 * u, y + 0.010 * u) for x, y in arch_(0.415, -0.10, 0.62, 0.81)], c1)
        put([(x * 0.93 - 0.020 * u, y * 0.985 + 0.012 * u) for x, y in arch_(0.40, -0.10, 0.62, 0.80)], c1h)
        put([(x * 0.92 - 0.006 * u, y * 0.975) for x, y in arch_(0.40, -0.10, 0.62, 0.80)], c1)
        put(arch_(0.335, -0.06, 0.555, 0.705), c2d)
        put([(x * 0.965 - 0.010 * u, y * 0.985 + 0.004 * u) for x, y in arch_(0.335, -0.06, 0.555, 0.705)], c2)
        # tufting: folds run from button to button, each with a lit and a dark side
        bt = [(-0.20, 0.42), (0.0, 0.42), (0.20, 0.42), (-0.10, 0.26), (0.10, 0.26), (-0.20, 0.10), (0.0, 0.10), (0.20, 0.10)]
        fold, lite_ = [], []
        for i, a_ in enumerate(bt):
            for b_ in bt[i + 1:]:
                if 0.15 < abs(a_[1] - b_[1]) < 0.17 and abs(a_[0] - b_[0]) < 0.11:
                    fold.append(np.array([a_, b_]) * u)
                    lite_.append(np.array([a_, b_]) * u + (-0.012 * u, 0.006 * u))
        for st_, c_, w_ in ((fold, c2d, 0.013), (lite_, c2h, 0.007)):
            pz[0] += 0.00022
            k.add('paint', ribbon(st_, w_ * u), at=(0, -ih * 0.03, pz[0]), color=c_, cull=False, crevice=0)
        pz[0] += 0.00022
        k.add('paint', join([poly(ellipse(0.034 * u, 0.034 * u, 9)).move(x_ * u, y_ * u, 0) for x_, y_ in bt]), at=(0, -ih * 0.03, pz[0]), color='#c9a25a', cull=False, crevice=0)
        # legs behind, seat, arms, front legs: every member a dark, a middle and a light plane
        for s in (-1, 1):
            put([(s * 0.36 * u, fy + 0.13 * u), (s * 0.42 * u, fy + 0.13 * u), (s * 0.40 * u, -0.30 * u), (s * 0.33 * u, -0.30 * u)], c1d, 0.0)
        put(round_poly([(-0.50 * u, -0.36 * u), (0.50 * u, -0.36 * u), (0.49 * u, -0.08 * u), (-0.49 * u, -0.08 * u)], 0.07 * u, 4), c2d)
        put(round_poly([(-0.49 * u, -0.29 * u), (0.47 * u, -0.29 * u), (0.46 * u, -0.07 * u), (-0.48 * u, -0.07 * u)], 0.08 * u, 4), c2)
        put(round_poly([(-0.45 * u, -0.14 * u), (0.30 * u, -0.14 * u), (0.36 * u, -0.085 * u), (-0.44 * u, -0.085 * u)], 0.026 * u, 3), c2h)
        put(round_poly([(-0.51 * u, -0.43 * u), (0.51 * u, -0.43 * u), (0.51 * u, -0.355 * u), (-0.51 * u, -0.355 * u)], 0.012 * u, 2), c1)
        put([(-0.50 * u, -0.372 * u), (0.50 * u, -0.372 * u), (0.50 * u, -0.357 * u), (-0.50 * u, -0.357 * u)], c1h)
        for s in (-1, 1):
            x_ = s * 0.485 * u
            put(round_poly([(x_ - 0.040 * u, fy), (x_ + 0.030 * u, fy), (x_ + 0.048 * u, -0.40 * u), (x_ + 0.042 * u, 0.06 * u), (x_ - 0.042 * u, 0.06 * u), (x_ - 0.048 * u, -0.40 * u)], 0.010 * u, 2), c1d)
            put(round_poly([(x_ - 0.038 * u, fy + 0.004 * u), (x_ + 0.006 * u, fy + 0.004 * u), (x_ + 0.020 * u, -0.40 * u), (x_ + 0.014 * u, 0.06 * u), (x_ - 0.040 * u, 0.06 * u), (x_ - 0.046 * u, -0.40 * u)], 0.008 * u, 2), c1)
            put([(x_ - 0.034 * u, fy + 0.02 * u), (x_ - 0.022 * u, fy + 0.02 * u), (x_ - 0.026 * u, 0.05 * u), (x_ - 0.036 * u, 0.05 * u)], c1h)
            put(round_poly([(x_ - 0.062 * u, 0.045 * u), (x_ + 0.062 * u, 0.045 * u), (x_ + 0.066 * u, 0.105 * u), (x_ - 0.066 * u, 0.105 * u)], 0.024 * u, 3), c1)
            put(round_poly([(x_ - 0.054 * u, 0.082 * u), (x_ + 0.030 * u, 0.082 * u), (x_ + 0.040 * u, 0.099 * u), (x_ - 0.052 * u, 0.099 * u)], 0.007 * u, 2), c1h)
        # the crown carved into the back, because nobody deserves less
        put([(q[0] * u * 0.11, q[1] * u * 0.075 + 0.735 * u) for q in ((-0.9, -0.5), (0.9, -0.5), (1.1, 0.55), (0.45, 0.0), (0.0, 0.85), (-0.45, 0.0), (-1.1, 0.55))], '#c9a25a')
        # brass plate, note
        k.add('brass', prism(rrect(fw * 0.52, 0.040, 0.003, 2), 0.003, 0.0008, 1).drop('nz'), at=(0, -fh / 2 + m * 0.52, 0.0205), color=WHITE, uv='box')
        write(k, 'EMPLOYEE OF THE MONTH', min(0.0105, fw * 0.46 / text('EMPLOYEE OF THE MONTH', 1.0, small=1)[1]), '#2a2012', at=(0, -fh / 2 + m * 0.52 + 0.0015, 0.0222), align='center', bold=0.16, small=1)
        write(k, '(POSITION VACANT)', 0.0068, '#2a2012', at=(0, -fh / 2 + m * 0.52 - 0.0125, 0.0222), align='center', bold=0.15, small=1)


@kind('easel', budget=10000)
def easel(k: Kit) -> None:
    """0 oak studio easel, corridor painting · 1 flip chart on an aluminium tripod · 2 brass display easel with a gilt portrait of an empty
    chair · 3 the studio easel after ten years of design: paint splashes, broken circles. `color` = paint tube / clamps / ground
    of the portrait."""
    k.gap = 0.05
    k.overflow[:] = [0.012, 0.012, 0.006, 0.0, 0.012, 0.012]
    col = k.accent('#2c6a68', C.coral_deep, '#23312c', '#e8497e')
    s = k.v % 4
    with k.frame(at=(0, k.y0, 0)):
        if s == 1:
            _flipchart(k, k.w, k.h, k.d, col)
        elif s == 2:
            _easel_display(k, k.w, k.h, k.d, col)
        else:
            _easel_studio(k, k.w, k.h, k.d, col, s == 3)


# ───────────────────────────── paint ─────────────────────────────

def _can(k: Kit, r, h, paint, *, open_=False, label=None, tag='#ece7da', drips=5, dents=0.0, lid_off=False, bail=20.0, body='#c3c8cc') -> None:
    """Tinplate paint can standing on y = 0. The label turns toward +Z; paint runs down from the rim."""
    c = lin(paint)
    lw = h * 0.62
    prof = [(r * 0.985, 0.0), (r, 0.0012), (r, 0.005), (r * 0.982, 0.0065), (r * 0.982, h - 0.012), (r * 0.996, h - 0.010), (r * 1.012, h - 0.006), (r * 1.012, h - 0.001), (r * 0.995, h), (r * 0.90, h), (r * 0.885, h - 0.004), (r * 0.885, h - 0.011)]
    seg = 26
    g = lathe(prof, seg, sharp=34)
    if dents:
        g = g.deform(lambda p: p * (1 - dents * np.exp(-(((np.arctan2(p[:, 0], p[:, 2]) - 0.7) / 0.35) ** 2 + ((p[:, 1] - h * 0.42) / (h * 0.16)) ** 2)))[:, None] * np.array([1, 0, 1]) + p * np.array([0, 1, 0]))
    k.add('metal', g, color=body, uv='keep')
    # paper wrap
    y0 = h * 0.16
    k.add('paper', cyl(r * 0.985 + 0.0004, lw, seg=seg, caps='none').move(y=y0 + lw / 2), color=tag, crevice=0.6)
    R = r * 0.985 + 0.0004
    wrapd = lambda q, up=0.0006: wrap(q.move(z=up), R, seg)
    ink(k, wrapd(rect(-R * 1.05, y0 + lw * 0.10, R * 1.05, y0 + lw * 0.46), 0.0004), c, slot='paint', lift=0)
    if label:
        a, b = label
        sz = min(lw * 0.17, R * 1.65 / text(a, 1.0, small=1)[1])
        ink(k, wrapd(ribbon([p + (0, y0 + lw * 0.66) for p in text(a, sz, align='center', small=1)[0]], sz * 0.18, caps=False)), INK, lift=0)
        sz = min(lw * 0.075, R * 1.65 / text(b, 1.0)[1])
        ink(k, wrapd(ribbon([p + (0, y0 + lw * 0.54) for p in text(b, sz, align='center')[0]], sz * 0.15, caps=False)), INK, lift=0)
    if open_:
        k.add('gloss', lathe([(0, h - 0.026), (r * 0.6, h - 0.0262), (r * 0.86, h - 0.0245), (r * 0.885, h - 0.021)][::-1], 26, sharp=80), color=c, cull=False)
        k.add('gloss', lathe([(r * 0.884, h - 0.026), (r * 0.884, h - 0.004), (r * 0.899, h + 0.0008), (r * 0.960, h + 0.0009)], 26, sharp=60, arc=240).flip(), color=c, cull=False)
        k.add('metal', lathe([(r * 0.882, h - 0.026), (r * 0.882, h - 0.004)], 26).flip(), color='#8d9398', cull=False)
    else:
        k.add('metal', lathe([(r * 0.885, h - 0.003), (r * 0.86, h - 0.0045), (r * 0.80, h - 0.0045), (r * 0.78, h - 0.002), (0, h - 0.002)], 28, sharp=30), color='#d2d6d9')
        k.add('gloss', poly(ellipse(r * 0.55, r * 0.55, 22)).rot(x=-90), at=(0, h - 0.0012, 0), color=c, cull=False, crevice=0)
    # runs: rounded ridges with a drop at the end
    for i in range(drips):
        a = (i * 137.5 + 40) % 360 - 180
        L = h * (0.18 + 0.55 * ((i * 0.618) % 1.0) ** 1.6)
        wd = 0.0042 + 0.0030 * ((i * 0.37) % 1.0)
        path = [(0, h - 0.002, r * 1.000), (0, h - 0.006, r * 1.022), (0, h - 0.014, r * 1.010), (0, h - L * 0.6, r * 0.994), (0, h - L, r * 0.994)]
        g = tube(path, wd * 0.5, 7, smooth=3, caps='round', scale=lambda t: 0.75 + 0.75 * max(0, (t - 0.72) / 0.28) ** 1.5 + 0.4 * max(0, 0.25 - t))
        k.add('gloss', g.scale(1.25, 1, 0.8).move(z=r * 0.2), rot=(0, a, 0), color=c, crevice=0.6)
    # ears and wire bail, fallen to one side
    for s in (-1, 1):
        k.add('metal', cyl(0.0085, 0.005, seg=14, bevel=0.0014, axis='x'), at=(s * (r * 0.985 + 0.0024), h * 0.84, 0), color='#aeb4b9')
    q = np.linspace(180, 0, 13) * DEG
    arc = [((r + 0.005) * math.cos(t), -(r * 1.05) * math.sin(t), 0) for t in q]
    k.add('metal', tube([(x, y, z) for x, y, z in arc], 0.0014, 6, smooth=0), at=(0, h * 0.84, 0), rot=(-bail, 0, 0), color='#9aa0a6')


def _paint_brush(k: Kit, at, rot, paint, *, w=0.05, L=0.24, handle='#c98a52') -> None:
    """Flat brush lying along +X on its broad side, bristles toward +X, loaded with paint."""
    with k.frame(at=at, rot=rot):
        out = [(-L / 2, 0.006), (-L * 0.42, 0.012), (-L * 0.25, 0.009), (-L * 0.08, 0.012), (0.0, w * 0.46), (0.0, -w * 0.46), (-L * 0.08, -0.012), (-L * 0.25, -0.009), (-L * 0.42, -0.012), (-L / 2, -0.006)]
        k.add('oak', prism(round_poly(out, 0.004, 2), 0.012, 0.0035, 2, holes=[[(-L * 0.445 + 0.003 * math.cos(t), 0.003 * math.sin(t)) for t in np.linspace(0, TAU, 8, endpoint=False)]]).rot(x=-90), color=handle, uv='box', grain='x')
        k.add('metal', box(0.034, 0.0135, w, 0.002, 1), at=(0.015, 0, 0), color='#c9a76a')
        P = lambda ww, hh, x: [(x, y, z) for y, z in ((-hh, ww), (-hh, -ww), (hh, -ww), (hh, ww))]
        k.add('fabric', loft([P(w * 0.47, 0.0056, 0.030), P(w * 0.50, 0.0066, 0.052), P(w * 0.49, 0.0050, 0.062)], sharp=60, caps=False)._like(uv=None), color='#d8c39a', cull=False)
        k.add('gloss', loft([P(w * 0.505, 0.0070, 0.050), P(w * 0.51, 0.0070, 0.066), P(w * 0.44, 0.0030, 0.084), P(w * 0.30, 0.0008, 0.090)], sharp=60)._like(uv=None), color=paint, cull=False)


def _blob(k: Kit, r, at, c, seed) -> None:
    """Spilled paint: flat, glossy, rounded lobes."""
    n = 34 if r > 0.018 else 14
    a_, b_ = (0.13, 0.09) if r > 0.018 else (0.05, 0.03)  # a splash has lobes, a drop is round
    pts = [(r * (1 + a_ * math.sin(t * 3 + seed) + b_ * math.sin(t * 5 + seed * 2.3)) * math.cos(t), r * 0.86 * (1 + a_ * math.sin(t * 3 + seed) + b_ * math.sin(t * 5 + seed * 2.3)) * math.sin(t)) for t in np.linspace(0, TAU, n, endpoint=False)]
    k.add('gloss', loft([[(x * f, y, -z * f) for x, z in pts] for y, f in ((0.0002, 1.0), (0.0016, 0.97), (0.0022, 0.90))], sharp=80, caps=True)._like(uv=None), at=at, color=c)


def _roller_tray(k: Kit, w, d, paint) -> None:
    """Sloping tray with a puddle and the roller resting in it (frame: centre, floor y = 0; deep end toward −Z)."""
    c = lin(paint)
    t = 0.0016
    side = [(-d / 2, 0.050), (-d / 2, 0.004), (-d * 0.16, 0.004), (d * 0.40, 0.040), (d / 2, 0.046)]
    P = [[(x, y + 0.0, z) for x in (-w / 2 + 0.012, w / 2 - 0.012)] for z, y in fillet([(a, b, 0) for a, b in side], 0.02, 4)[:, :2]]
    g = sheet(P, sharp=50)
    g = g if g.face_normals()[0][:, 1].mean() > 0 else g.flip()
    k.add('metal', _two(g, t), color='#b9bec3', cull=False)
    for s in (-1, 1):
        k.add('metal', prism([(z, y) for z, y in ((-d / 2, 0.052), (-d / 2, 0.046), (-d * 0.40, 0.040), (d * 0.16, 0.003), (d / 2, 0.003), (d / 2, 0.052))], t).rot(y=90), at=(s * (w / 2 - 0.012), 0, 0), color='#b9bec3', uv='box', cull=False)
        k.add('metal', box(0.013, 0.0022, d, 0.0008, 1), at=(s * (w / 2 - 0.0065), 0.052, 0), color='#c3c8cc')
    for z in (-d / 2 + 0.002, d / 2 - 0.004):
        k.add('metal', cyl(0.0032, w, seg=8, axis='x'), at=(0, 0.051 if z < 0 else 0.047, z), color='#c3c8cc')
    k.add('gloss', rect(-w / 2 + 0.014, -d * 0.02, w / 2 - 0.014, d / 2 - 0.004).rot(x=-90), at=(0, 0.016, 0), color=c, cull=False, crevice=0.4)
    for i in range(6):  # ribs that wring the roller, stained
        z = d * (0.06 + 0.055 * i)
        y = 0.0045 + (z + d * 0.16) / (d * 0.56) * 0.036
        k.add('metal' if i > 3 else 'gloss', box(w - 0.05, 0.003, 0.0035), at=(0, y + 0.001, z), color=c if i <= 3 else '#c3c8cc', crevice=0.4)
    rw, rr = w * 0.72, 0.024
    ry, rz = 0.050, d * 0.05
    k.add('boucle', cyl(rr, rw, seg=22, bevel=0.004, axis='x'), at=(-0.006, ry, rz), color=c)
    for s in (-1, 1):
        k.add('plastic', cyl(rr * 0.55, 0.004, seg=14, axis='x'), at=(-0.006 + s * (rw / 2 + 0.001), ry, rz), color='#e9e6de')
    x1 = -0.006 + rw / 2 + 0.018
    k.add('metal', tube(fillet([(-0.006 + rw / 2, ry, rz), (x1, ry, rz), (x1, ry + 0.030, rz + 0.075), (0.0, ry + 0.040, rz + 0.098), (0.0, ry + 0.052, rz + 0.130)], 0.010, 3), 0.0032, 8, smooth=0), color='#aeb4ba')
    a = np.array([0.0, ry + 0.052, rz + 0.130])
    e = a + np.array([0, 0.045, 0.110])
    k.add('plastic', lathe([(0.006, 0), (0.0115, 0.004), (0.0125, 0.04), (0.0100, 0.075), (0.0130, 0.110), (0.0105, 0.1215), (0, 0.1225)], 14, sharp=60).align(e - a, tuple(a)), color='#e0622a')


@kind('paintCans', budget=14000)
def paint_cans(k: Kit) -> None:
    """0 studio brights with brushes and spilled drops · 1 renovation: neutrals, roller tray, folded cloth · 2 workshop: dented cans, stencil,
    hazard yellow · 3 spray cans in a crate, tape. `color` = paint of the open can (3: crate)."""
    w, h, d, v = k.w, k.h, k.d, k.v % 4
    k.gap = 0.05
    k.overflow[:] = [0.012, 0.012, 0.012, 0.0, 0.012, 0.012]
    col = k.accent('#e8497e', '#8fb0a0', '#e3b51f', '#2b4fb0')
    H = min(h, 0.44)
    X, Z = w / 2, d / 2
    with k.frame(at=(0, k.y0, 0)):
        if v == 3:
            # beer-crate sized plywood box of spray cans
            cw, cd, ch = min(0.36, w * 0.62), min(0.25, d * 0.64), min(0.13, h * 0.36)
            lift = 0.0
            if h > 0.32:  # last year's crate underneath, nailed shut
                lift = ch + 0.012
                with k.frame(at=(-X + cw / 2 + 0.010, 0, -Z + cd / 2 + 0.012), rot=(0, -1.5, 0)):
                    k.add('birch', box(cw, ch, cd, 0.0012, 1), at=(0, ch / 2, 0), color=lin('#d9c29a'), grain='x', faces={'px': 'birch', 'nx': 'birch'})
                    for q in (-1, 1):
                        k.add('birch', box(0.034, ch, 0.008, 0.001, 1), at=(q * (cw / 2 - 0.022), ch / 2, cd / 2 + 0.004), color=lin('#cdb488'), grain='y')
                        for yy in (0.2, 0.8):
                            k.add('metal', cyl(0.003, 0.0012, seg=7, axis='z', caps='top'), at=(q * (cw / 2 - 0.022), ch * yy, cd / 2 + 0.0085), color='#8d9398', crevice=0)
                    k.add('birch', box(cw + 0.004, 0.010, cd + 0.010, 0.0012, 1), at=(0, ch + 0.005, 0.002), color=lin('#d9c29a'), grain='x', faces={q: 'ply' for q in ('px', 'nx', 'pz')})
                    write(k, 'LOGO, OLD', ch * 0.24, INK, at=(0, ch * 0.48, cd / 2 + 0.0004), align='center', bold=0.19, small=1)
                    write(k, 'DO NOT OPEN UNTIL REBRAND', ch * 0.095, INK, at=(0, ch * 0.24, cd / 2 + 0.0004), align='center', bold=0.17, small=1)
            with k.frame(at=(-X + cw / 2 + 0.008, lift, -Z + cd / 2 + 0.010), rot=(0, 3, 0)):
                t = 0.012
                for s in (-1, 1):
                    k.add('birch', box(cw, ch, t, 0.001, 1), at=(0, ch / 2, s * (cd / 2 - t / 2)), color=lin('#f3e6cd'), grain='x', faces={q: 'ply' for q in ('px', 'nx', 'py')})
                    k.add('birch', prism([(-cd / 2 + t, 0), (cd / 2 - t, 0), (cd / 2 - t, ch * 1.55), (-cd / 2 + t, ch * 1.55)], t, 0.001, 1, holes=[[(x, y + ch * 1.28) for x, y in rrect(0.095, 0.026, 0.0128, 5)]]).rot(y=90), at=(s * (cw / 2 - t / 2), 0, 0), color=lin('#f3e6cd'), uv='box')
                k.add('birch', box(cw - 2 * t, 0.008, cd - 2 * t), at=(0, 0.006, 0), color=lin('#e0d0b0'))
                k.add('paint', rect(-cw / 2 + 0.012, 0.014, cw / 2 - 0.012, ch - 0.014), at=(0, 0, cd / 2 + 0.0004), color=col, cull=False, crevice=0)
                write(k, 'FINAL_FINAL', min(ch * 0.36, (cw - 0.05) / text('FINAL_FINAL', 1.0, small=1, track=0.28)[1]), '#f3eee2', at=(0, ch * 0.32, cd / 2 + 0.0008), align='center', bold=0.20, small=1)
                nx, nz = max(3, int((cw - 0.03) / 0.066)), max(2, int((cd - 0.03) / 0.066))
                hues = ('#e8497e', '#2b4fb0', '#f39a3c', '#8fd3b6', '#17181a', '#f0ece2', '#e3402e', '#f2c53d', '#6a4fb0')
                for i in range(nx):
                    for j in range(nz):
                        if (i, j) in ((1, nz - 1),):
                            continue  # the missing one stands outside
                        with k.frame(at=(-(nx - 1) * 0.033 + i * 0.066 + k.r(-0.002, 0.002), 0.012, -(nz - 1) * 0.033 + j * 0.066), rot=(0, k.r(-40, 40), 0)):
                            _spray(k, 0.031, min(0.215, H * 0.55), hues[(i * 2 + j * 5) % 9], cap=(i + j * 2) % 4 != 3)
            with k.frame(at=(X - 0.075, 0, -Z + 0.085), rot=(0, 20, 0)):
                _spray(k, 0.033, min(0.235, H * 0.62), '#f39a3c', cap=False)
            with k.frame(at=(X - 0.052, 0.0, Z - 0.100), rot=(0, -30, 0)):
                k.add('plastic', cyl(0.027, 0.030, 0.025, 20, bevel=0.002), at=(0, 0.015, 0), color='#f39a3c')
            y = 0.0
            for r, t, c in ((0.052, 0.024, '#d9c08a'), (0.050, 0.019, '#3f7fc0'), (0.052, 0.026, '#d9c08a')):
                k.add('paper', lathe([(r * 0.72, 0), (r, 0), (r, t), (r * 0.72, t), (r * 0.72, 0)], 30, sharp=40), at=(X - 0.165 + y * 0.08, y + 0.0004, Z - 0.068 - y * 0.05), color=c, uv='box')
                k.add('cardboard', lathe([(r * 0.715, 0), (r * 0.715, t)], 22).flip(), at=(X - 0.165 + y * 0.08, y + 0.0004, Z - 0.068 - y * 0.05), color=grey(1.1), cull=False)
                y += t + 0.0004
            # stencil card leaning on the crate
            with k.frame(at=(-X + cw * 0.36, 0.002, -Z + cd + 0.052), rot=(-22, 5, 0)):
                sw, sh = 0.20, 0.125
                holes = []
                q = mark(0.070)[0][:-1]
                holes.append([tuple(p + (-0.045, 0.062)) for p in q])
                k.add('cardboard', prism([(-sw / 2, 0), (sw / 2, 0), (sw / 2, sh), (-sw / 2, sh)], 0.0016, holes=holes), color=grey(1.15), uv='box', cull=False)
                k.add('paint', poly(ellipse(0.105, 0.098, 20)).move(-0.045, 0.062, 0), at=(0, 0, -0.0016), color='#e8497e', cull=False, crevice=0)
                for i, t in enumerate(('BRAND', 'MARK', 'V.41')):
                    write(k, t, 0.0125, INK, at=(0.012, 0.084 - i * 0.022, 0.0008), bold=0.18, small=1)
            return
        r1 = min(0.088, w * 0.15, d * 0.23)
        h1 = min(0.195, H * 0.50)
        sets = {
            0: dict(p=(col, '#2b4fb0', '#f39a3c', '#8fd3b6'), n=(('PINK NOISE', 'MATT, LOUD'), ('DEEP COBALT', '5 L OF BLUE'), ('SUNSET 17:58', 'EGGSHELL'), ('MINT CONDITION', 'GLOSS')), tag='#efebe0', dents=0.0),
            1: dict(p=(col, '#e6dcc6', '#c8b79a', '#2f5f5b'), n=(('SAGE ADVICE', 'WASHABLE'), ('CREAM ON CREAM', 'AS BEFORE'), ('BEIGE, AGAIN', 'SEE FLOOR 3'), ('BRAND TEAL', '5-15 %')), tag='#e9e4d6', dents=0.0),
            2: dict(p=(col, '#8a3a24', '#6d7479', '#2f5a44'), n=(('HAZARD', 'APPLY TO HAZARDS'), ('RED OXIDE', 'PRIMER'), ('PIPE GREY', 'OR WALL GREY'), ('PIPE GREEN', 'NOT FOR PIPES')), tag='#d8cfb4', dents=0.09),
        }[v]
        P_, N_ = sets['p'], sets['n']
        # tower of two at the back left, an open can in front, a small one beside it
        with k.frame(at=(-X + r1 * 1.12 + 0.004, 0, -Z + r1 * 1.10), rot=(0, 16, 0)):
            _can(k, r1, h1, P_[1], label=N_[1], tag=sets['tag'], drips=4, dents=sets['dents'], bail=8)
        with k.frame(at=(-X + r1 * 1.12 + 0.010, h1 + 0.0006, -Z + r1 * 1.10 + 0.004), rot=(0, -14, 0)):
            _can(k, r1 * 0.94, H - h1 - 0.002, P_[2], label=N_[2], tag=sets['tag'], drips=5, dents=sets['dents'], bail=10)
        ox, oz = -X + r1 * 3.05, -Z + r1 * 1.42
        with k.frame(at=(ox, 0, oz), rot=(0, 10, 0)):
            _can(k, r1, h1, P_[0], open_=True, label=N_[0], tag=sets['tag'], drips=7, dents=0.0, bail=14)
        # stir stick and brush in / on the open can
        a, b = np.array([ox - r1 * 0.45, h1 * 0.45, oz + r1 * 0.3]), np.array([ox + r1 * 0.92, h1 + 0.105, oz - r1 * 0.75])
        k.add('birch', bar(a, b, 0.024, 0.004, 0.0008, up=(0.3, 1, 0.5)), color=lin('#efdcb8'))
        m = a + (b - a) * 0.52
        k.add('gloss', bar(a + (b - a) * 0.2, m, 0.0246, 0.0046, 0.0008, up=(0.3, 1, 0.5)), color=P_[0])
        _paint_brush(k, (ox + r1 * 0.05, h1 + 0.0072, oz + r1 * 0.34), (0, 196, 0), P_[0], w=0.052, L=0.21)
        # its lid, wet side up
        lx, lz = X - r1 * 1.02, Z - r1 * 1.02
        if v != 1:
            k.add('metal', lathe([(0, 0.0004), (r1 * 0.88, 0.0004), (r1 * 0.90, 0.003), (r1 * 0.87, 0.0085), (r1 * 0.80, 0.0085), (r1 * 0.78, 0.003), (0, 0.003)], 30, sharp=34), at=(lx, 0, lz), color='#c9cdd0')
            k.add('gloss', poly(ellipse(r1 * 1.36, r1 * 1.20, 24)).rot(x=-90), at=(lx, 0.0034, lz), color=P_[0], cull=False, crevice=0)
            _paint_brush(k, (lx - 0.018, 0.0150, lz + 0.004), (0, 28, 4), P_[1], w=0.040, L=0.19, handle='#a8402c')
            r3 = r1 * 0.62
            with k.frame(at=(X - r3 * 1.15, 0, -Z + r3 * 1.3), rot=(0, -24, 0)):
                _can(k, r3, h1 * 0.66, P_[3], label=N_[3], tag=sets['tag'], drips=3, dents=sets['dents'], bail=16)
        else:
            tw, td = min(0.27, w * 0.46), min(0.30, d * 0.73)
            with k.frame(at=(X - tw / 2 - 0.002, 0, Z - td / 2 - 0.006), rot=(0, 176, 0)):
                _roller_tray(k, tw, td * 0.80, P_[0])
        # drops on the floor
        for i in range(7):
            k.r()
            _blob(k, k.r(0.004, 0.013) if i else 0.030, (ox + k.r(-0.10, 0.12) if i else ox + r1 * 0.75, 0.0, min(Z - 0.02, oz + r1 * 1.05 + k.r(0.0, 0.10)) if i else oz + r1 * 1.12), (P_[0], P_[0], P_[1], P_[0], P_[2], P_[0], P_[3])[i], i * 1.7)
        if v == 2:  # stencil plate leaning on the open can
            with k.frame(at=(-X + r1 * 1.7, 0.002, Z - 0.066), rot=(-24, 8, 0)):
                sw, sh = 0.215, 0.135
                k.add('metal', prism([(-sw / 2, 0), (sw / 2, 0), (sw / 2, sh), (-sw / 2, sh)], 0.0014), color='#8f9498', uv='box')
                k.add('paint', poly(rrect(sw * 0.80, sh * 0.70, 0.02, 3)).move(0, sh * 0.48, 0), at=(0, 0, 0.0011), color=P_[0], cull=False, crevice=0)
                st = text('B2', sh * 0.50, align='center', small=1)[0]
                ink(k, ribbon([p + (0, sh * 0.22) for p in st], sh * 0.115, caps=False), '#1d1e20', at=(0, 0, 0.0012))
                for q in (0.36, 0.60):
                    ink(k, rect(-sw * 0.30, sh * q, sw * 0.30, sh * q + 0.005), P_[0], at=(0, 0, 0.0018), slot='paint')


def _spray(k: Kit, r, h, paint, *, cap=True) -> None:
    c = lin(paint)
    hb = h * 0.80
    k.add('metal', lathe([(r * 0.90, 0), (r * 0.98, 0.002), (r * 0.99, 0.006), (r * 0.96, 0.008), (r * 0.96, hb), (r * 0.99, hb + 0.002), (r * 0.97, hb + 0.005), (r * 0.62, hb + h * 0.055), (r * 0.44, hb + h * 0.066), (r * 0.44, hb + h * 0.080), (0, hb + h * 0.080)], 22, sharp=34), color='#c6cacd')
    k.add('gloss', cyl(r * 0.965, hb * 0.80, seg=22, caps='none').move(y=hb * 0.55), color=c)
    k.add('paper', cyl(r * 0.965, hb * 0.09, seg=22, caps='none').move(y=hb * 0.085), color='#ece8dc')
    R = r * 0.965
    dk = INK if c.rgb[1] > 0.22 else '#f1ede2'
    ink(k, wrap(ribbon([p + (0, hb * 0.62) for p in mark(r * 0.95)], 0.0036, caps=False).move(z=0.0005), R, 22), dk, lift=0)
    sz = R * 1.35 / text('NO GRID', 1.0, small=1)[1]
    ink(k, wrap(ribbon([p + (0, hb * 0.36) for p in text('NO GRID', sz, align='center', small=1)[0]], sz * 0.17, caps=False).move(z=0.0005), R, 22), dk, lift=0)
    if cap:
        k.add('plastic', lathe([(r * 0.93, hb + 0.003), (r * 0.94, hb + 0.005), (r * 0.90, h - 0.004), (r * 0.84, h), (0, h)], 22, sharp=36), color=c)
    else:
        k.add('plastic', cyl(0.0068, h * 0.075, seg=12, bevel=0.0014), at=(0, hb + h * 0.112, 0), color='#ece8dc')
        k.add('plastic', poly(ellipse(0.003, 0.003, 7)), at=(0, hb + h * 0.120, 0.0069), color=c, cull=False, crevice=0)
