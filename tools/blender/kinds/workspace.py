"""Desks."""
from __future__ import annotations

import math

import numpy as np

from kit import *


def _drawer_unit(k: Kit, w, h, d, col, front: Color, fslot='paint', slot='paint', drawers=(0.24, 0.24, 0.52), pull='edge', gap=0.003, lock=True, ajar=0.0, sides='paint') -> None:
    """Drawer carcass standing on y = 0, centred in x/z, fronts on +Z. Used by pedestals and cabinets."""
    ft = 0.018
    cd = d - ft - 0.002
    t = 0.016 if sides != 'paint' else 0.0012
    # carcass: closed box with a dark, recessed front so the gaps read as real shadow lines
    k.add(slot, box(w, h, cd, 0.003 if slot == 'paint' else 0.0012, 2).drop('pz'), at=(0, h / 2, -d / 2 + cd / 2), color=col, grain='z' if slot == 'paint' else 'y', faces={'py': slot})
    k.add(slot, prism(rrect(w - 0.0002, h - 0.0002, 0.0028, 2), 0.0008, holes=[rrect(w - 0.012, h - 0.012, 0.001, 1)]).drop('nz'), at=(0, h / 2, -d / 2 + cd + 0.0002), color=col)
    k.add('plastic', plane(w - 0.012, h - 0.012), at=(0, h / 2, -d / 2 + cd - 0.004), color='#0b0c0d', uv='box', crevice=0, cull=False)
    tot = sum(drawers)
    y = h - gap * 0.5
    for i, f in enumerate(drawers):
        dh = (h - gap) * f / tot
        cy = y - dh / 2
        out = ajar if i == 1 else k.r(0, 0.0012)
        with k.frame(at=(0, cy, d / 2 - ft / 2 + out)):
            fw, fh = w - 0.002, dh - gap
            k.add(fslot, box(fw, fh, ft, 0.0016, 2), color=front, grain='x' if fslot in ('paint', 'walnut', 'oak') else None, uvo=(0.31, 0.2 + cy))
            if ajar and i == 1:
                k.add('metal', box(w - 0.04, fh * 0.7, ajar + 0.01).drop('pz').move(0, -fh * 0.1, -ft / 2 - ajar / 2), color=C.steel)
            if pull == 'edge':
                with k.frame(at=(0, fh / 2, ft / 2)):
                    hw.edge_pull(k, min(0.16, fw * 0.45), color='#b9bec4')
            elif pull == 'bar':
                with k.frame(at=(0, fh / 2 - min(0.045, fh * 0.3), ft / 2)):
                    hw.bar_handle(k, min(0.2, fw * 0.5))
            elif pull == 'brass':
                with k.frame(at=(0, fh / 2 - min(0.04, fh * 0.3), ft / 2)):
                    hw.bar_handle(k, min(0.16, fw * 0.42), r=0.0045, out=0.026, slot='brass', color=WHITE)
            if lock and i == 0:
                with k.frame(at=(fw / 2 - 0.03, 0.0 if pull == 'edge' else -0.0, ft / 2)):
                    hw.cam_lock(k)
        y -= dh


def _pedestal(k: Kit, at, h, d, col, front, ajar=0.0) -> None:
    """Mobile steel pedestal on casters."""
    w = 0.4
    with k.frame(at=at):
        ch = 0.0
        for sx in (-1, 1):
            for sz in (-1, 1):
                with k.frame(at=(sx * (w / 2 - 0.045), 0, sz * (d / 2 - 0.055))):
                    ch = hw.caster(k, 0.023, yaw=k.r(-60, 60) + (0 if sz > 0 else 180), stem=0.006)
        with k.frame(at=(0, ch, 0)):
            k.add('paint', box(w - 0.03, 0.012, d - 0.05).drop('py'), at=(0, -0.006, 0), color=C.graphite)
            _drawer_unit(k, w, h - ch, d, col, front, ajar=ajar)


def _tray(k: Kit, w, z, y, col) -> None:
    """Sheet-metal cable tray with a power strip and its tangle, hanging under the top at height y."""
    k.add('paint', hw.channel(0.11, 0.075, w, 0.0015, 0.008), at=(0, y - 0.1, z), color=col)
    for sx in (-1, 1):
        k.add('paint', box(0.03, 0.1, 0.0015), at=(sx * w * 0.38, y - 0.05, z - 0.054), color=col)
    pw = min(0.42, w * 0.6)
    k.add('plastic', box(pw, 0.032, 0.05, 0.004, 2), at=(-w * 0.08, y - 0.082, z), color=C.off_white)
    n = max(2, int(pw / 0.075))
    for i in range(n):
        x = -w * 0.08 - pw / 2 + pw * (i + 0.5) / n
        if i % 2 == 0:
            k.add('rubber', box(0.036, 0.03, 0.036, 0.005, 2), at=(x, y - 0.052, z), color=C.rubber)
            tx = x + k.r(-0.1, 0.1)
            hw.cable(k, [(x, y - 0.045, z), (x + 0.02, y - 0.028, z + 0.02), (tx, y - 0.05, z + 0.045), (tx + 0.12, y - 0.085, z + 0.03), (tx + 0.2, y - 0.09, z - 0.03)], 0.0032, per=5, seg=6)


def _desk_cables(k: Kit, x, z0, z1, y1, floor) -> None:
    """Two leads that leave the tray, run down beside the leg and end in a flush floor box."""
    bx, bz = x + 0.17, z1 + 0.02
    with k.frame(at=(bx, floor, bz)):  # brushed floor-box lid with a cable flap
        k.add('metal', slab(0.13, 0.005, 0.13, 0.008, 0.0018), at=(0, 0.0025, 0), color='#9aa0a6', grain='x')
        k.add('metal', slab(0.1, 0.003, 0.085, 0.004, 0.001).rot(z=9), at=(0.004, 0.0125, 0), color='#a7adb3', grain='x')
        k.add('rubber', box(0.02, 0.012, 0.08), at=(-0.05, 0.006, 0), color=C.black)
    for i, (r, c) in enumerate(((0.0038, C.rubber), (0.003, '#33363b'))):
        dx = i * 0.013
        hw.cable(k, [(x + 0.16 + dx * 3, y1, z0), (x + 0.07 + dx, y1 - 0.05, z0 - 0.02), (x + dx, y1 - 0.2, z1 + 0.02), (x + dx * 1.1, floor + 0.18, z1 + 0.02), (x + 0.012 + dx, floor + 0.05, z1 + 0.018), (x + 0.045 + dx, floor + r + 0.002, z1 + 0.014 + dx), (bx - 0.05, floor + r + 0.004, bz - 0.004 + dx)], r, c, per=6, seg=7)
    for y in (floor + 0.3, y1 - 0.24):
        hw.cable_ties(k, (x + 0.006, y, z1 + 0.02), (0, 1, 0), 0.0105)


def _bench_desk(k: Kit, w, d) -> None:
    """Variant 0 — oak on a welded steel frame."""
    h, y0, top = k.h, k.y0, k.h / 2
    t = 0.026
    col = k.accent(C.white)
    k.add('oak', slab(w, t, d, corner=0.006, ease=0.0022), at=(0, top - t / 2, 0), grain='x', faces={s: 'ply' for s in ('px', 'nx', 'pz', 'nz')})
    under = top - t
    # closed loop legs, 50 × 25 tube, welded mitres
    lw, lt = 0.05, 0.025
    foot = 0.014
    lx = w / 2 - 0.09
    lz = d / 2 - 0.045
    yb, yt = y0 + foot + lt / 2, under - 0.006 - lt / 2
    n_mid = 1 if w > 2.4 else 0
    xs = [-lx, lx] + [0.0] * n_mid
    for x in xs:
        loop = [(x, yb, -lz), (x, yb, lz), (x, yt, lz), (x, yt, -lz)]
        k.add('paint', sweep(rrect(lw, lt, 0.0035, 2), fillet(loop, 0.006, 2, closed=True), closed=True, up=(0, 1, 0)), color=col)
        for z in (-lz, lz):
            s = 1 if z > 0 else -1
            hw.weld(k, (x - lw / 2 + 0.004, yb + lt / 2, z - s * lt / 2), (x + lw / 2 - 0.004, yb + lt / 2, z - s * lt / 2), 0.0018, col)
            hw.weld(k, (x - lw / 2 + 0.004, yt - lt / 2, z - s * lt / 2), (x + lw / 2 - 0.004, yt - lt / 2, z - s * lt / 2), 0.0018, col)
            with k.frame(at=(x, y0, z * 0.9)):
                hw.glide(k, 0.017, 0.009, stem=0.008)
        # rubber spacers: a shadow gap between steel and wood
        for z in (-lz * 0.7, lz * 0.7):
            k.add('rubber', cyl(0.011, 0.007, seg=12, caps='none'), at=(x, under - 0.0035, z), color=C.rubber)
    # rails with fish-plates
    for z in (-lz * 0.52, lz * 0.52):
        k.add('paint', hw.rhs((-lx + lw / 2, yt, z), (lx - lw / 2, yt, z), 0.03, 0.022, 0.003), color=col)
        for x in (-lx, lx):
            s = -1 if x > 0 else 1
            k.add('paint', box(0.07, 0.03, 0.003, 0.0005, 1), at=(x + s * 0.06, yt - 0.002, z + 0.0168), color=col.shade(0.96))
            with k.frame(at=(x + s * 0.06, yt - 0.002, z + 0.0185)):
                hw.bolts(k, [(-0.022, 0), (0.022, 0)], 0.0042)
    # modesty panel: folded perforated sheet on stand-offs
    mh = min(0.34, (h - t) * 0.48)
    mz = -lz - 0.004
    mw = w - 0.3
    k.add('perf', plane(mw - 0.03, mh - 0.03).solidify(0.0014), at=(0, under - 0.05 - mh / 2, mz), color=col, uv='box', grain='x')
    fr = [(-mw / 2, -mh / 2), (mw / 2, -mh / 2), (mw / 2, mh / 2), (-mw / 2, mh / 2)]
    k.add('paint', sweep(rrect(0.008, 0.016, 0.0015, 1), fillet([(x, y, 0) for x, y in fr], 0.012, 3, closed=True), closed=True, up=(0, 0, 1)), at=(0, under - 0.05 - mh / 2, mz + 0.004), color=col)
    for x in (-mw * 0.38, mw * 0.38):
        k.add('paint', box(0.03, 0.05, 0.004, 0.0008, 1), at=(x, under - 0.03, mz + 0.012), color=col)
        with k.frame(at=(x, under - 0.066, mz - 0.0015), rot=(0, 180, 0)):
            hw.screw(k, 0.0045)
    _tray(k, min(w * 0.55, 1.1), -lz * 0.52 + 0.09, under - 0.012, C.graphite)
    _desk_cables(k, -lx + 0.045, -lz * 0.52 + 0.08, -lz + 0.03, under - 0.1, y0)
    with k.frame(at=(-w / 2 + 0.25, top, -d / 2 + 0.08)):
        hw.grommet(k)
    if n_mid:
        with k.frame(at=(w / 2 - 0.4, top, -d / 2 + 0.08)):
            hw.grommet(k)
    if w >= 1.15 and 0.55 < h < 1.0 and d >= 0.6:
        pd = min(0.56, d - 0.18)
        ph = under - y0 - 0.055
        pc = lin(C.white)
        _pedestal(k, (w / 2 - 0.13 - 0.2 - 0.05, y0, d / 2 - pd / 2 - 0.075), ph, pd, pc, pc, ajar=0.007)
    elif h >= 1.0:
        k.add('oak', slab(w - 0.26, 0.018, d * 0.55, 0.004, 0.0015), at=(0, y0 + h * 0.3, 0), grain='x', faces={s: 'ply' for s in ('px', 'nx', 'pz', 'nz')})
        for x in (-lx, lx):
            s = -1 if x > 0 else 1
            k.add('paint', box(0.09, 0.003, d * 0.5, 0.0005, 1), at=(x + s * 0.04, y0 + h * 0.3 - 0.0106, 0), color=col)


def _executive_desk(k: Kit, w, d) -> None:
    """Variant 1 — walnut slab desk: mitred panels, brass reveal, inlaid leather."""
    h, y0, top = k.h, k.y0, k.h / 2
    t = 0.034
    # top with an undercut edge; leather inlay sits flush in a routed groove
    lw = min(0.86, w * 0.42)
    ld = min(0.46, d * 0.5)
    inlay = w >= 1.5 and h < 1.0
    seg_n = max(1, round(w / 2.2))
    for i in range(seg_n):  # long tops are book-matched panels with a hairline joint
        sw = w / seg_n
        g = slab(sw - (0.0008 if seg_n > 1 else 0), t, d, corner=0.002, ease=0.0025, under=(0.014, 0.014))
        cx = -w / 2 + sw * (i + 0.5)
        if inlay and abs(cx) < lw / 2 + sw / 2 and (seg_n % 2 == 1 and i == seg_n // 2):
            g = g.minus(box(lw + 0.004, 0.006, ld + 0.004).move(0, t / 2, d / 2 - ld / 2 - 0.07))
        k.add('walnut', g, at=(cx, top - t / 2, 0), grain='x')
    if inlay and seg_n % 2 == 1:
        z = d / 2 - ld / 2 - 0.07
        k.add('leather', slab(lw, 0.004, ld, 0.004, 0.0012), at=(0, top - 0.0022, z), color='#2b2622', grain='x')
        # hand-stitched border
        n = 1
        for a, b in (((-lw / 2 + 0.012, -ld / 2 + 0.012), (lw / 2 - 0.012, -ld / 2 + 0.012)), ((lw / 2 - 0.012, -ld / 2 + 0.012), (lw / 2 - 0.012, ld / 2 - 0.012)), ((lw / 2 - 0.012, ld / 2 - 0.012), (-lw / 2 + 0.012, ld / 2 - 0.012)), ((-lw / 2 + 0.012, ld / 2 - 0.012), (-lw / 2 + 0.012, -ld / 2 + 0.012))):
            k.add('fabric', hw.rhs((a[0], 0, a[1]), (b[0], 0, b[1]), 0.0011, 0.0006, 0, up=(0, 1, 0)), at=(0, top - 0.0001, z), color='#8a7556', cull=False, crevice=0)
    under = top - t
    # recessed black plinth + brass line between top and body
    pt = 0.036
    lx = w / 2 - pt / 2 - 0.03
    gap = 0.012
    bd = d - 0.07
    k.add('paint', box(w - 0.12, gap + 0.004, bd - 0.05).drop('py'), at=(0, under - gap / 2, 0), color=C.graphite)
    legh = under - gap - y0 - 0.006
    ly = y0 + 0.006 + legh / 2
    for sx in (-1, 1):
        k.add('walnut', box(pt, legh, bd, 0.0018, 2), at=(sx * lx, ly, 0), grain='y')
        k.add('brass', box(pt + 0.0012, 0.004, bd + 0.0012), at=(sx * lx, under - gap - 0.05, 0), color=WHITE, grain='z')
        for sz in (-1, 1):
            with k.frame(at=(sx * lx, y0, sz * (bd / 2 - 0.05))):
                hw.glide(k, 0.014, 0.0062)
    iw = 2 * lx - pt
    # modesty panel: three boards with V-joints, recessed between the legs
    full = h < 1.0
    mh = legh * 0.72 if full else legh * 0.45
    boards = max(2, round(iw / 0.9))
    for i in range(boards):
        bw = iw / boards
        k.add('walnut', box(bw - 0.0006, mh, 0.018, 0.0022, 1), at=(-iw / 2 + bw * (i + 0.5), under - gap - mh / 2, -bd / 2 + 0.03), grain='x', uvo=(1.3 + i * bw, 0.4))
    k.add('brass', box(iw, 0.004, 0.0192), at=(0, under - gap - mh - 0.002, -bd / 2 + 0.03), grain='x')
    # drawer pedestals hang from the top
    pw = 0.42
    if full and w >= 1.4:
        pd = min(0.6, bd - 0.1)
        ph = legh * 0.62
        sides = (1, -1) if w > 2.1 else (1,)
        for s in sides:
            px = s * (lx - pt / 2 - pw / 2 - 0.0005)
            with k.frame(at=(px, under - gap - ph, bd / 2 - pd / 2 - 0.02)):
                _drawer_unit(k, pw, ph, pd, WHITE, WHITE, fslot='walnut', slot='walnut', drawers=(0.3, 0.7) if s < 0 else (0.28, 0.32, 0.4), pull='brass', sides='wood', lock=s > 0)
        # slim centre drawer
        cw = (2 * lx - pt) - pw * len(sides) - 0.004
        cx = 0.0 if len(sides) == 2 else -pw / 2
        if cw > 0.4:
            with k.frame(at=(cx, under - gap - 0.045, bd / 2 - 0.11)):
                k.add('walnut', box(min(cw, 1.2), 0.075, 0.018, 0.0016, 2), grain='x', color=WHITE)
                k.add('plastic', box(min(cw, 1.2) - 0.03, 0.06, 0.3).drop('pz'), at=(0, 0, -0.16), color=C.graphite)
    elif not full:
        for f in (0.36,):
            k.add('walnut', slab(iw, 0.022, bd * 0.6, 0, 0.0015), at=(0, y0 + legh * f, -bd * 0.12), grain='x')
        k.add('brass', cyl(0.011, iw, seg=16, axis='x', caps='none'), at=(0, y0 + 0.2, bd / 2 - 0.07))
    for x in ((-w / 2 + 0.25,) if w < 2.4 else (-w / 2 + 0.35, w / 2 - 0.35)):
        with k.frame(at=(x, top, -d / 2 + 0.085)):
            hw.grommet(k, 0.029, C.black)


def _sitstand_desk(k: Kit, w, d) -> None:
    """Variant 2 — electric sit-stand desk: white laminate on birch ply, telescopic columns, handset."""
    h, y0, top = k.h, k.y0, k.h / 2
    t = 0.025
    k.add('paint', slab(w, 0.002, d, 0.018, 0.0008, cseg=6), at=(0, top - 0.001, 0), color=C.white, uv='box')
    k.add('birch', slab(w - 0.0006, t - 0.002, d - 0.0006, 0.018, 0.0, under=(0.012, 0.012), cseg=6), at=(0, top - 0.002 - (t - 0.002) / 2, 0), grain='x', faces={s: 'ply' for s in ('px', 'nx', 'pz', 'nz')})
    under = top - t
    col = k.accent(C.graphite)
    lx = w / 2 - min(0.26, w * 0.2)
    fz = d / 2 - 0.05
    colh = under - y0 - 0.05
    n_mid = 1 if w > 2.4 else 0
    for x in [-lx, lx] + [0.0] * n_mid:
        # foot: tapered bar with rounded ends
        rings = []
        for z, ww, hh in ((-fz, 0.07, 0.016), (-fz + 0.02, 0.08, 0.022), (-0.09, 0.08, 0.034), (0.09, 0.08, 0.034), (fz - 0.02, 0.08, 0.022), (fz, 0.07, 0.016)):
            rings.append([(px, py + hh / 2, z) for px, py in rrect(ww, hh, 0.006, 3)])
        k.add('paint', loft(rings, sharp=30).bevel(0.0025, 2, angle=40)._like(uv=None), at=(x, y0 + 0.009, 0), color=col)
        for z in (-fz + 0.045, fz - 0.045):
            with k.frame(at=(x, y0, z)):
                hw.glide(k, 0.02, 0.0095)
        base = y0 + 0.042
        # telescopic column: three nested sections with glide collars
        secs = ((0.085, 0.055, 0.0, 0.5), (0.077, 0.047, 0.5, 0.78), (0.069, 0.039, 0.78, 1.0))
        H = under - 0.045 - base
        for i, (cw, cd, a, b) in enumerate(secs):
            k.add('paint', bar((x, base + H * a, 0), (x, base + H * b, 0), cw, cd, 0.006, seg=3), color=col if i != 2 else col.shade(1.05))
            if i < 2:
                k.add('plastic', bar((x, base + H * b - 0.001, 0), (x, base + H * b + 0.004, 0), cw - 0.002, cd - 0.002, 0.005, seg=2), color=C.black)
        # motor housing + side bracket
        k.add('paint', box(0.13, 0.05, 0.075, 0.004, 2), at=(x, under - 0.03, 0), color=col)
        k.add('paint', box(0.075, 0.004, d * 0.7, 0.0008, 1), at=(x, under - 0.0025, 0), color=col)
        for z in (-d * 0.3, d * 0.3):
            with k.frame(at=(x, under - 0.0045, z), rot=(90, 0, 0)):
                hw.bolts(k, [(-0.02, 0), (0.02, 0)], 0.004)
    # C-channel cross beams
    for z in (-0.032, 0.032):
        k.add('paint', hw.rhs((-lx + 0.06, under - 0.03, z), (lx - 0.06, under - 0.03, z), 0.012, 0.04, 0.002), color=col)
    # control box and handset
    k.add('plastic', box(0.26, 0.036, 0.09, 0.005, 2), at=(0.05, under - 0.019, -0.13), color=C.graphite)
    with k.frame(at=(w / 2 - min(0.3, w * 0.25), under - 0.012, d / 2 - 0.012), rot=(12, 0, 0)):
        k.add('plastic', box(0.13, 0.022, 0.034, 0.005, 3), color=C.black)
        for i in range(5):
            k.add('rubber', cyl(0.0042, 0.002, seg=12, bevel=0.0007, axis='z', caps='top'), at=(-0.045 + i * 0.013, 0, 0.0178), color='#4a4e54')
        k.add('glow', plane(0.026, 0.009), at=(0.042, 0, 0.0174), color=(0.35, 0.9, 1.1), cull=False)
    # modesty screen: soft felt panel in a slim rail
    mh = min(0.34, colh * 0.45)
    mw = w - 0.24
    fz2 = -d / 2 + 0.055
    k.add('felt', prism(rrect(mw, mh, 0.03, 5), 0.012, 0.003, 2), at=(0, under - 0.035 - mh / 2, fz2), color=C.warm_grey, grain='x', uv='box')
    for x in (-mw * 0.36, mw * 0.36):
        k.add('metal', box(0.03, 0.06, 0.02, 0.002, 2), at=(x, under - 0.03, fz2), color=C.alu)
        with k.frame(at=(x, under - 0.045, fz2 - 0.0102), rot=(0, 180, 0)):
            hw.screw(k, 0.004)
    _tray(k, min(w * 0.5, 0.9), -0.22 if d > 0.6 else -0.15, under - 0.002, C.graphite)
    # energy chain from the tray to the floor
    x0, z0 = -lx + 0.12, -0.2 if d > 0.6 else -0.13
    n = int((under - 0.1 - y0) / 0.026)
    for i in range(n):
        f = i / max(1, n - 1)
        y = y0 + 0.012 + i * 0.026
        k.add('plastic', box(0.052, 0.018, 0.02, 0.004, 1), at=(x0 + 0.02 * math.sin(f * 3.1), y, z0 + 0.03 * math.sin(f * math.pi)), rot=(0, 0, -6 * math.cos(f * 3.1)), color=C.black, crevice=0.5)
        if i:
            k.add('plastic', box(0.02, 0.012, 0.012), at=(x0 + 0.02 * math.sin((f - 0.5 / n) * 3.1), y - 0.013, z0 + 0.03 * math.sin(f * math.pi)), color=C.black, crevice=0)
    with k.frame(at=(-w / 2 + 0.25, top, -d / 2 + 0.08)):
        hw.grommet(k, 0.03, C.off_white)
    if w >= 1.15 and 0.55 < h < 1.0 and d >= 0.6:
        pd = min(0.52, d - 0.2)
        _pedestal(k, (lx - 0.29, y0, d / 2 - pd / 2 - 0.07), min(0.56, under - y0 - 0.09), pd, lin(C.graphite), lin(C.white), ajar=0.0)


@kind('desk', budget=15000)
def desk(k: Kit) -> None:
    """0 = oak bench desk · 1 = walnut executive · 2 = electric sit-stand. `color` tints the steel."""
    fn = (_bench_desk, _executive_desk, _sitstand_desk)[k.v % 3]
    if k.d > k.w * 1.3:
        with k.frame(rot=(0, 90, 0)):
            fn(k, k.d, k.w)
    else:
        fn(k, k.w, k.d)
