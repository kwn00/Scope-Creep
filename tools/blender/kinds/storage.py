"""Filing cabinets, shelving, counters."""
from __future__ import annotations

import math

import numpy as np

from kit import *

from ._stuff import archive_box, binder, book_row, carton, tote


@kind('filingCabinet', budget=9000)
def filing_cabinet(k: Kit) -> None:
    """Folded-steel drawers: even variants have bow handles, odd ones moulded recess pulls. `color` = paint."""
    w, h, d, v = k.w, k.h, k.d, k.v
    col = k.accent(C.putty, C.charcoal, C.white, C.teal_deep)
    plinth = 0.05 if h > 0.7 else 0.03
    cols = max(1, round(w / 0.95))
    rows = max(2, round((h - plinth) / 0.31))
    ft = 0.019
    cd = d - ft - 0.012  # leaves room for the pulls inside the box
    zf = d / 2 - 0.012
    with k.frame(at=(0, k.y0, 0)):
        k.add('plastic', box(w - 0.03, plinth, cd - 0.05).drop('py'), at=(0, plinth / 2, -d / 2 + cd / 2 + 0.005), color='#141517')
        for sx in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.06), 0, zf - 0.08)):
                hw.glide(k, 0.016, 0.01)
        H = h - plinth
        cy = plinth + H / 2
        # outer shell: one folded sheet with a rolled front lip
        k.add('paint', box(w, H, cd, 0.0045, 3).drop('pz'), at=(0, cy, -d / 2 + cd / 2), color=col, grain='y')
        k.add('paint', prism(rrect(w - 0.0004, H - 0.0004, 0.0042, 3), 0.001, holes=[rrect(w - 0.022, H - 0.026, 0.001, 1)]).drop('nz'), at=(0, cy, -d / 2 + cd + 0.0002), color=col, uv='box')
        k.add('plastic', plane(w - 0.02, H - 0.024), at=(0, cy, -d / 2 + cd - 0.005), color='#0a0a0b', uv='box', crevice=0, cull=False)
        # pressed side panels
        for s in (-1, 1):
            k.add('paint', prism(rrect(cd - 0.09, H - 0.1, 0.012, 3), 0.0016, 0.0007, 1).drop('nz').rot(y=90 * s), at=(s * (w / 2 + 0.0002), cy, -d / 2 + cd / 2), color=col, uv='box')
        cw = (w - 0.014) / cols
        rh = (H - 0.018) / rows
        for c in range(cols):
            x = -w / 2 + 0.007 + cw * (c + 0.5)
            for r in range(rows):
                y = plinth + H - 0.009 - rh * (r + 0.5)
                fw, fh = cw - 0.004, rh - 0.0045
                with k.frame(at=(x, y, zf - ft / 2 + k.r(-0.0008, 0.0004)), rot=(0, 0, k.r(-0.05, 0.05))):
                    # front with a returned top edge and a shallow stamped field
                    k.add('paint', box(fw, fh, ft, 0.0024, 2), color=col, uvo=(0.17 * r, 0.31 * c))
                    if v % 2 == 0:
                        with k.frame(at=(0, fh * 0.1, ft / 2)):
                            hw.bow_handle(k, min(0.16, fw * 0.42), out=0.0118, w=0.016, t=0.004)
                        ly = fh * 0.1 + min(0.052, fh * 0.2)
                    else:
                        with k.frame(at=(0, fh * 0.24, ft / 2 + 0.0002)):
                            hw.recessed_pull(k, min(0.17, fw * 0.45), 0.036, 0.014, color='#202226')
                        ly = -fh * 0.06
                    # card holder: folded brass-coloured frame, printed tag, slightly skewed card
                    with k.frame(at=(0, ly, ft / 2)):
                        k.add('metal', prism(rrect(0.086, 0.034, 0.002, 2), 0.0018, 0.0005, 1, holes=[rrect(0.076, 0.024, 0.001, 1)]).drop('nz'), at=(0, 0, 0.0009), color='#c3c8cd', uv='box')
                        k.decal('drawerTag', 0.078, 0.026, at=(k.r(-0.001, 0.001), 0, 0.0003), rot=(0, 0, k.r(-1, 1)))
                    # thumb latch
                    if v % 2 == 0 and fw < 0.6:
                        k.add('metal', box(0.02, 0.009, 0.006, 0.002, 2), at=(min(0.16, fw * 0.42) / 2 + 0.026, fh * 0.1, ft / 2 + 0.003), color='#aab0b6')
                    if r == 0 and c == cols - 1:
                        with k.frame(at=(fw / 2 - 0.032, fh / 2 - 0.034, ft / 2)):
                            hw.cam_lock(k)
        # shadow line between top and front, magnets and a note somebody forgot
        if v % 4 in (0, 1) and h > 0.7:
            with k.frame(at=(w / 2 + 0.0022, plinth + H * 0.74, 0.02), rot=(0, 90, 0)):
                k.decal('notice', 0.13, 0.156, rot=(0, 0, 2.2))
                k.add('gloss', cyl(0.011, 0.006, seg=16, bevel=0.0015, axis='z'), at=(0.0, 0.066, 0.003), color=C.coral)


# ───────────────────────────── shelving ─────────────────────────────

def _fill_shelf(k: Kit, x0, x1, y, dz, bay_h, kind_: str) -> None:
    """Put things on one shelf between x0 and x1 (deck top at y, usable depth dz, clear height bay_h)."""
    x = x0 + k.r(0.01, 0.05)
    while x < x1 - 0.1:
        r = k.r()
        room = x1 - x
        if kind_ == 'books':
            r = 0.82 if r < 0.72 else (0.62 if r < 0.84 else 0.99)
        if r < 0.40:
            w = min(room, k.r(0.24, 0.42))
            if w < 0.15:
                break
            hh = min(bay_h * 0.88, k.r(0.16, 0.33))
            dd = min(dz * 0.94, max(0.16, w * k.r(0.7, 1.0)))
            carton(k, w, hh, dd, (x + w / 2, y, k.r(-0.5, 0.5) * (dz - dd) * 0.7), k.r(-4, 4), label=k.choice(('label', 'label', 'fragile', None)), tone=k.r(0.86, 1.06))
            if bay_h - hh > 0.14 and w > 0.26 and k.r() < 0.45:
                w2, h2 = w * k.r(0.55, 0.8), min(bay_h - hh - 0.03, k.r(0.1, 0.17))
                carton(k, w2, h2, dd * 0.7, (x + w / 2 + k.r(-0.02, 0.02), y + hh + 0.002, 0), k.r(-9, 9), label=None, tone=k.r(0.9, 1.1))
            x += w + k.r(0.012, 0.04)
        elif r < 0.58 and dz > 0.3:
            w = min(room, k.r(0.27, 0.36))
            if w < 0.2:
                break
            hh = min(bay_h * 0.8, k.r(0.15, 0.22))
            tc = k.choice((C.teal, '#c98f2e', C.slate, C.coral_deep, '#cfd2d4'))
            tote(k, w, hh, min(dz * 0.92, 0.42), (x + w / 2, y, (dz - min(dz * 0.92, 0.42)) * 0.35), k.r(-2, 2), tc, lid=k.r() < 0.7)
            if bay_h > 2 * hh + 0.04 and k.r() < 0.35:
                tote(k, w, hh, min(dz * 0.92, 0.42), (x + w / 2 + 0.003, y + hh + 0.002, (dz - min(dz * 0.92, 0.42)) * 0.35), k.r(-3, 3), tc, lid=True)
            x += w + k.r(0.015, 0.05)
        elif r < 0.70 and bay_h > 0.3:
            n = int(k.r(3, 8))
            idx = int(k.r(0, 4))
            dd = min(dz * 0.9, 0.285)
            for i in range(n):
                if x + 0.07 > x1:
                    break
                last = i == n - 1 and x + 0.13 < x1
                binder(k, 0.066, min(bay_h * 0.94, 0.315), dd, (x + 0.034 + (0.02 if last else 0), y, dz / 2 - dd / 2 - k.r(0.004, 0.02)), idx if k.r() < 0.8 else idx + 1, lean=-9 if last else 0)
                x += 0.0675
            x += k.r(0.05, 0.1)
        elif r < 0.9:
            end = min(x1, x + k.r(0.25, 0.7 if kind_ == 'books' else 0.4))
            x = book_row(k, x, end, y, dz / 2 - 0.008, bay_h * 0.93, dz * 0.92) + k.r(0.02, 0.08)
        elif r < 0.96 and dz > 0.28 and bay_h > 0.25:
            w = min(room, 0.32)
            if w < 0.25:
                break
            archive_box(k, w, 0.24, min(dz * 0.9, 0.38), (x + w / 2, y, 0), k.r(-3, 3))
            x += w + 0.03
        else:
            x += k.r(0.08, 0.22)  # empty space is part of the picture


@kind('shelfUnit', budget=22000)
def shelf_unit(k: Kit) -> None:
    """Boltless steel shelving with stock (deep) or books (shallow). Even = painted steel decks, odd = ply decks.
    The variant also seeds what lies on the shelves. `color` = steel."""
    w, h, d, v = k.w, k.h, k.d, k.v
    frame = k.accent(C.charcoal, '#b9bec4', C.teal_deep)
    beamc = frame.shade(0.94)
    p = 0.04
    bays = max(1, round(w / 1.25))
    shallow = d < 0.3
    n = max(2, round(h / (0.36 if shallow else 0.45)))
    first = 0.085
    gap = (h - 0.028 - first) / (n - 1)
    bw = (w - p) / bays
    with k.frame(at=(0, k.y0, 0)):
        # uprights: folded angle posts with a punched strip, feet, tie bars
        for i in range(bays + 1):
            x = -w / 2 + p / 2 + bw * i
            for sz in (-1, 1):
                z = sz * (d / 2 - p / 2)
                sx = 1 if i == 0 else -1
                t = 0.0035
                L = [(0, 0), (p, 0), (p, t), (t, t), (t, p), (0, p)]
                L = [((a - p / 2) * sx, (b - p / 2) * -sz) for a, b in L]
                k.add('paint', prism(L, h - 0.006, 0.0008, 1).rot(x=90), at=(x, h / 2, z), color=frame, uv='box', grain='y')
                k.add('plastic', plane(0.0125, h - 0.06).rot(y=0 if sz > 0 else 180), at=(x, h / 2, z + sz * (p / 2 + 0.0002)), color='#0b0c0e', cull=False, crevice=0, uv='box')
                k.add('perf', plane(0.014, h - 0.05).rot(y=0 if sz > 0 else 180), at=(x, h / 2, z + sz * (p / 2 + 0.0006)), color=frame, cull=False, crevice=0, uv='box')
                k.add('plastic', box(p + 0.012, 0.012, p + 0.012, 0.002, 1), at=(x - sx * 0.0, 0.006, z), color=C.black)
            if i in (0, bays):
                for y in (first + gap * 0.42, h - 0.1):
                    k.add('paint', box(0.003, 0.035, d - 2 * p + 0.01), at=(x, y, 0), color=frame)
        # rear cross bracing
        if not shallow:
            for i in range(bays):
                xa, xb = -w / 2 + p / 2 + bw * i, -w / 2 + p / 2 + bw * (i + 1)
                lo, hi = first + gap * 0.1, first + gap * min(2, n - 1) - 0.03
                for (a, b, o) in (((xa, lo), (xb, hi), 0.0), ((xa, hi), (xb, lo), 0.003)):
                    k.add('metal', bar((a[0], a[1], -d / 2 + 0.002 + o), (b[0], b[1], -d / 2 + 0.002 + o), 0.0025, 0.018, up=(0, 1, 0)), color='#aeb4ba', cull=False)
                with k.frame(at=((xa + xb) / 2, (lo + hi) / 2, -d / 2 - 0.0002), rot=(0, 180, 0)):
                    hw.screw(k, 0.005, 'hex')
        wood = v % 2 == 1
        for i in range(n):
            y = first + i * gap  # deck top = y + 0.012
            for b in range(bays):
                x = -w / 2 + p / 2 + bw * (b + 0.5)
                ln = bw - p + 0.034
                for sz in (-1, 1):  # step beams hooked into the posts
                    zc = sz * (d / 2 - 0.0095)
                    prof = [(-0.008, -0.026), (0.008, -0.026), (0.008, 0.012), (0.0, 0.012), (0.0, 0.0), (-0.008, 0.0)]
                    prof = [(a * sz, b2) for a, b2 in prof]
                    g = sweep(prof if sz > 0 else prof[::-1], [(-ln / 2 + 0.006, 0, 0), (ln / 2 - 0.006, 0, 0)], up=(0, 1, 0))
                    if g.v[:, 2].max() < 0.0079:
                        g = g.mirror('z')
                    k.add('paint', g, at=(x, y, zc), color=beamc, uv='box')
                    for s in (-1, 1):
                        k.add('paint', box(0.022, 0.058, 0.0028, 0.0006, 1), at=(x + s * (ln / 2 - 0.004), y - 0.008, sz * (d / 2 + 0.0006)), color=beamc)
                        for yy in (0.012, -0.016):
                            k.add('metal', disc(0.0042, 8, axis='z').rot(y=0 if sz > 0 else 180), at=(x + s * (ln / 2 - 0.004), y - 0.006 + yy, sz * (d / 2 + 0.0024)), color='#b9bec4', cull=False, crevice=0.4, uv='box')
                dk = (ln - 0.012, 0.0115, d - 0.022)
                if wood:
                    k.add('birch', box(*dk), at=(x, y + 0.006, 0), grain='x', faces={s: 'ply' for s in ('pz', 'nz', 'px', 'nx')}, uvo=(0.37 * i, 0.21 * b), color='#efe2c8')
                else:
                    k.add('paint', box(*dk), at=(x, y + 0.006, 0), color=frame.shade(1.12))
                if i < n - 1:
                    _fill_shelf(k, x - bw / 2 + p * 0.7, x + bw / 2 - p * 0.7, y + 0.0121, d - 0.03, gap - 0.045, 'books' if shallow else 'stock')


# ───────────────────────────── counters ─────────────────────────────

def _fronts(k: Kit, w, h, d_front, col, *, drawers_at=(), slot='paint', pull='edge', gap=0.003, sink=-1) -> None:
    """Row of cabinet fronts on the plane z = d_front, standing on y = 0."""
    n = max(1, round(w / 0.6))
    dw = w / n
    for i in range(n):
        x = -w / 2 + dw * (i + 0.5)
        hs = (0.24, 0.36, 0.40) if i in drawers_at and h > 0.45 else (1.0,)
        y = h
        for j, f in enumerate(hs):
            ph = h * f
            with k.frame(at=(x, y - ph / 2, d_front - 0.009 + k.r(-0.0005, 0.0005))):
                fw, fh = dw - gap, ph - gap
                k.add(slot, box(fw, fh, 0.018, 0.0016, 2), color=col, grain='y' if slot != 'paint' else None, uvo=(0.3 * i, 0.2 * j))
                if pull == 'edge':
                    with k.frame(at=(0, fh / 2, 0.009)):
                        hw.edge_pull(k, min(0.18, fw * 0.5), color='#b0b5bb', out=0.011)
                else:
                    if len(hs) > 1:
                        with k.frame(at=(0, fh / 2 - 0.035, 0.009)):
                            hw.bar_handle(k, min(0.22, fw * 0.5), out=0.02, slot=pull, color=WHITE if pull == 'brass' else C.steel)
                    else:
                        with k.frame(at=((1 if i % 2 == 0 else -1) * (fw / 2 - 0.035), fh / 2 - min(0.13, fh * 0.35), 0.009)):
                            hw.bar_handle(k, min(0.2, fh * 0.4), vertical=True, out=0.02, slot=pull, color=WHITE if pull == 'brass' else C.steel)
            y -= ph


def _worktop(k: Kit, w, t, d, slot, col=WHITE, cut=None) -> None:
    """Stone slabs (joint every ≤ 2.6 m) with an eased edge, top at y = 0; cut = (x, z, w, d) sink opening."""
    n = max(1, math.ceil(w / 2.6))
    sw = w / n
    for i in range(n):
        x = -w / 2 + sw * (i + 0.5)
        g = slab(sw - (0.0009 if n > 1 else 0), t, d, corner=0.0025, ease=0.0025)
        if cut and abs(cut[0] - x) < sw / 2 + cut[2] / 2:
            g = g.minus(prism(rrect(cut[2], cut[3], 0.03, 4), t * 4).rot(x=90).move(cut[0] - x, 0, cut[1]))
        k.add(slot, g, at=(x, -t / 2, 0), color=col, grain='x', uvo=(0.71 * i, 0.13))


def _sink(k: Kit, x, z, w, d) -> None:
    """Undermount steel basin with a waste, and a gooseneck tap behind it. y = 0 is the worktop surface."""
    dep = 0.19
    o = [[(px, y, -pz) for px, pz in rrect(w * f, d * f, 0.03 * f, 4)] for y, f in ((-dep, 0.86), (-dep + 0.02, 0.94), (-0.03, 1.0), (-0.024, 1.03))]
    k.add('metal', loft(o, caps=False, sharp=60).flip(), at=(x, 0, z), color='#c5cacf', cull=False, crevice=0.6)
    k.add('metal', prism(rrect(w * 0.86, d * 0.86, 0.026, 4), 0.0005).rot(x=-90).drop('ny'), at=(x, -dep, z), color='#b9bec4', cull=False, crevice=0.6, uv='box')
    k.add('chrome', lathe([(0.045, 0), (0.043, 0.003), (0.03, 0.0035), (0.028, 0.001), (0, 0.001)], 22, sharp=40), at=(x, -dep, z), color='#aab0b6')
    k.add('plastic', disc(0.021, 14), at=(x, -dep + 0.002, z), color='#0a0b0c', cull=False, crevice=0, uv='box')
    tx, tz = x + w * 0.0, z - d / 2 - 0.055
    k.add('chrome', lathe([(0.027, 0), (0.027, 0.004), (0.0225, 0.007), (0.0225, 0.075), (0.019, 0.08), (0.0135, 0.082)], 22, sharp=35), at=(tx, 0, tz), color=C.steel)
    neck = catmull([(tx, 0.08, tz), (tx, 0.22, tz), (tx, 0.31, tz + 0.045), (tx, 0.325, tz + 0.115), (tx, 0.27, tz + 0.175), (tx, 0.225, tz + 0.185)], 5)
    k.add('chrome', tube(neck, 0.0125, 14, smooth=0), color=C.steel)
    k.add('rubber', cyl(0.0105, 0.004, seg=14), at=(tx, 0.224, tz + 0.185), color=C.black)
    k.add('chrome', cyl(0.0105, 0.05, seg=14, axis='x', bevel=0.002), at=(tx + 0.036, 0.048, tz), color=C.steel)
    k.add('chrome', bar((tx + 0.056, 0.05, tz), (tx + 0.075, 0.115, tz + 0.012), 0.011, 0.005, 0.002), color=C.steel)


def _fluted(k: Kit, w, h, z, col, slot='paint', pitch=0.032, r=0.0135) -> None:
    """Half-round vertical fluting on the plane z (faces +Z), standing on y = 0."""
    n = max(4, round(w / pitch))
    pw = w / n
    pts = []
    for i in range(n):
        x0 = -w / 2 + pw * i
        pts += [(x0 + pw / 2 - r * math.cos(a), r * math.sin(a)) for a in np.linspace(0, math.pi, 6)]
    pts = [(-w / 2, 0.0)] + pts + [(w / 2, 0.0)]
    A = np.array([[(x, y, z + zz) for x, zz in pts] for y in (0.0, h)])
    k.add(slot, sheet(A, sharp=62, grain='cols'), color=col, grain='y', uv='box', cull=False)


@kind('counter', budget=16000)
def counter(k: Kit) -> None:
    """0 = fluted service / reception counter · 1 = kitchen run with sink · 2 = oak-slatted bar or bench.
    `color` = painted fronts (0, 1) or the plinth and frame (2)."""
    w, h, d, v = k.w, k.h, k.d, k.v
    col = k.accent(C.white, C.teal_deep, C.navy, '#d8cbb5')
    style = v % 3
    t = 0.03 if h > 0.6 else 0.026
    kick = min(0.1, h * 0.13)
    with k.frame(at=(0, k.y0, 0)):
        body = h - t - kick
        if style == 0:
            ov = 0.022
            shadow = 0.012
            bh = body - shadow
            bw, bd = w - 2 * ov, d - 2 * ov
            k.add('plastic', box(bw - 0.03, kick, bd - 0.08), at=(0, kick / 2, -0.02), color='#0f1012')
            k.add('brass', box(bw - 0.028, 0.012, bd - 0.078), at=(0, kick - 0.006, -0.02), grain='x')
            k.add('paint', box(bw, bh, bd - 0.016, 0.002, 1), at=(0, kick + bh / 2, -0.008), color=col)
            with k.frame(at=(0, kick, 0)):
                _fluted(k, bw - 0.002, bh, bd / 2 - 0.016, col)
            # end panels run past the fluting
            for s in (-1, 1):
                k.add('paint', box(0.02, bh, bd, 0.002, 2), at=(s * (bw / 2 - 0.009), kick + bh / 2, 0), color=col)
            # recessed neck with a warm light line under the top
            k.add('plastic', box(bw - 0.05, shadow + 0.002, bd - 0.05), at=(0, kick + bh + shadow / 2, 0), color='#0f1012')
            k.add('glow', plane(bw - 0.08, 0.005), at=(0, kick + bh + shadow - 0.004, bd / 2 - 0.0245), color=(1.7, 1.15, 0.62), cull=False)
            # working side: doors and an open bay
            with k.frame(at=(0, kick + 0.004, 0), rot=(0, 180, 0)):
                _fronts(k, bw - 0.044, bh - 0.008, bd / 2 + 0.0085, col.shade(0.94), pull='edge')
            with k.frame(at=(0, h, 0)):
                _worktop(k, w, t, d, 'marble')
        elif style == 1:
            cd = d - 0.032
            zc = -0.016
            k.add('plastic', box(w - 0.004, kick, cd - 0.055).drop('py'), at=(0, kick / 2, zc - 0.0275), color='#101113')
            k.add('metal', box(w - 0.006, kick - 0.012, 0.002), at=(0, kick / 2, zc + cd / 2 - 0.0545), color='#7f858c', grain='x')
            n = max(1, round((w - 0.036) / 0.6))
            si = n // 2
            fw = w - 0.036
            sx = -fw / 2 + fw / n * (si + 0.5)
            # carcass as an open-topped shell so the basin has room
            for s in (-1, 1):
                k.add('oak', box(0.018, body, d - 0.012, 0.0012, 1), at=(s * (w / 2 - 0.009), kick + body / 2, -0.004), grain='y')
            k.add('paint', box(fw, body, 0.012), at=(0, kick + body / 2, -d / 2 + 0.008), color='#d9d6cf')
            k.add('plastic', plane(fw, body - 0.002), at=(0, kick + body / 2, zc + cd / 2 - 0.0195), color='#0b0b0c', uv='box', crevice=0, cull=False)
            with k.frame(at=(0, kick + 0.002, 0)):
                dr = {0, n - 1} - {si} if n > 2 else {0} - {si}
                _fronts(k, fw, body - 0.008, zc + cd / 2, col, drawers_at=dr, pull='brass')
            sw, sd = min(0.52, fw / n - 0.07), min(0.38, d - 0.22)
            sz = 0.035 if d < 0.7 else 0.06
            k.overflow[2] = 0.35  # the tap
            with k.frame(at=(0, h, 0)):
                _worktop(k, w, t, d, 'terrazzo', cut=(sx, sz, sw, sd))
                _sink(k, sx, sz, sw, sd)
        else:
            bw, bd = w - 0.05, d - 0.05
            k.add('paint', box(bw - 0.06, kick, bd - 0.06), at=(0, kick / 2, 0), color='#17181a')
            k.add('paint', box(bw - 0.028, body, bd - 0.028).drop('py ny'), at=(0, kick + body / 2, 0), color='#1b1c1e')
            # battens all round, a painted base rail and cap
            for y, hh in ((kick + 0.0125, 0.025), (kick + body - 0.0125, 0.025)):
                loop = [(-bw / 2 + 0.01, y, -bd / 2 + 0.01), (bw / 2 - 0.01, y, -bd / 2 + 0.01), (bw / 2 - 0.01, y, bd / 2 - 0.01), (-bw / 2 + 0.01, y, bd / 2 - 0.01)]
                k.add('paint', sweep(rrect(0.024, hh, 0.002, 1), loop, closed=True), color=col)
            sh = body - 0.05
            faces = ((bw, bd / 2, 0), (bd, bw / 2, 90), (bw, bd / 2, 180), (bd, bw / 2, 270))
            for L, off, yaw in faces:
                m = max(3, round((L - 0.05) / 0.045))
                with k.frame(at=(0, kick + body / 2, 0), rot=(0, yaw, 0)):
                    for i in range(m):
                        x = -(L - 0.05) / 2 + (L - 0.05) * (i + 0.5) / m
                        k.add('oak', box(0.028, sh, 0.02, 0.0022, 1).drop('nz py ny'), at=(x, 0, off - 0.011), grain='y', uvo=(0.137 * i, 0.31 * i), color=grey(0.9 + 0.16 * k.r()))
            with k.frame(at=(0, h, 0)):
                top = 'oak' if h < 0.62 else 'terrazzo'
                _worktop(k, w, t, d, top)
