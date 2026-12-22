"""Monitors and server racks."""
from __future__ import annotations

import math

import numpy as np

from kit import *

SCREENS = ('sheet', 'kanban', 'dash', 'code', 'call')


@kind('monitor', budget=5000)
def monitor(k: Kit) -> None:
    """Even = black, odd = white shell; four different stands. `label` replaces the picture."""
    k.gap = 0.03  # the foot stops short of the front
    w, h, d, v = k.w, k.h, k.d, k.v
    y0 = k.y0
    white = v % 2 == 1
    shell = lin(C.white if white else '#1b1d20')
    trim = lin('#c9ced4' if white else '#2a2d31')
    ph = min(h * 0.745, w * 0.585)
    tilt = 3.0
    front = min(d / 2 - 0.012, 0.034)
    metal = '#cfd4d9' if v % 4 in (0, 1, 3) else '#3a3e44'
    with k.frame(at=(0, h / 2 - ph / 2 - 0.0008, front), rot=(-tilt, 0, 0)):
        t = 0.0085
        # frame: a thin aluminium band with a black glass front
        k.add('metal' if not white else 'paint', prism(rrect(w - 0.001, ph, 0.006, 3), t, 0.0013, 2).move(z=-t / 2), color='#3b3f45' if not white else shell, grain='x', uv='box')
        bez, chin = 0.0065, 0.0165
        k.add('gloss', prism(rrect(w - 0.005, ph - 0.004, 0.0045, 3), 0.0006).drop('nz').move(z=0.0002), color='#08090a', uv='box')
        sw, sh = w - 2 * bez - 0.003, ph - bez - chin
        k.decal(SCREENS[v % 5], sw, sh, at=(0, (chin - bez) / 2, 0.0006), color=(1.15, 1.15, 1.15), label='screen')
        # chin: strip, maker's mark, light, joystick underneath
        k.add('plastic', prism(rrect(w - 0.005, chin - 0.004, 0.003, 2), 0.0012, 0.0003, 1).drop('nz'), at=(0, -ph / 2 + chin / 2 + 0.0005, 0.0009), color=trim, uv='box')
        k.add('chrome', prism([(-0.009, -0.0012), (0.006, -0.0012), (0.009, 0.0012), (-0.006, 0.0012)], 0.0006).drop('nz'), at=(0, -ph / 2 + chin / 2 + 0.0005, 0.0017), color=C.steel)
        k.add('glow', plane(0.0055, 0.0016), at=(w / 2 - 0.03, -ph / 2 + chin / 2 + 0.0005, 0.00165), color=(0.5, 1.7, 2.4), cull=False)
        k.add('plastic', cyl(0.0035, 0.004, seg=10, bevel=0.0008, bseg=1), at=(w / 2 - 0.05, -ph / 2 - 0.001, -0.006), color=trim)
        # rear shell: swells toward the middle, soft step, vents, port bay
        rings = []
        for z, sx, sy, r in ((-t + 0.001, w - 0.006, ph - 0.006, 0.006), (-t - 0.004, w - 0.02, ph - 0.02, 0.012), (-t - 0.011, w * 0.82, ph * 0.8, 0.03), (-t - 0.021, w * 0.66, ph * 0.64, 0.03), (-t - 0.0245, w * 0.63, ph * 0.6, 0.026)):
            rings.append([(x, y, z) for x, y in rrect(sx, sy, r, 4)])
        k.add('plastic', loft(rings, sharp=28).flip(), color=shell, uv='box')
        zb = -t - 0.0245
        k.add('plastic', prism(rrect(w * 0.34, 0.02, 0.006, 3), 0.0004).drop('pz'), at=(0, -ph * 0.225, zb - 0.0001), color='#090a0b', cull=False)
        with k.frame(at=(0, ph * 0.235, zb), rot=(0, 180, 0)):
            hw.louvres(k, w * 0.5, 4, 0.0062, 0.0026)
        # VESA hub
        k.add('plastic', box(0.09, 0.075, 0.016, 0.006, 2), at=(0, 0.012, zb - 0.007), color=trim)
        with k.frame(at=(0, 0.012, zb - 0.0152), rot=(0, 180, 0)):
            hw.bolts(k, [(-0.034, -0.026), (0.034, -0.026), (-0.034, 0.026), (0.034, 0.026)], 0.0032)
        for i, x in enumerate((-w * 0.1, -w * 0.05, w * 0.07)):  # plugs
            k.add('rubber', box(0.018 if i else 0.02, 0.012, 0.02, 0.003, 1), at=(x, -ph * 0.225, zb - 0.009), color=C.rubber)
        plugs = [(-w * 0.1, -ph * 0.225, zb - 0.019), (w * 0.07, -ph * 0.225, zb - 0.019)]
        hub = (0, 0.012, zb - 0.015)
    # world position of points on the tilted panel
    a = math.radians(-tilt)

    def out(p):
        x, y, z = p
        return np.array([x, h / 2 - ph / 2 + y * math.cos(a) - z * math.sin(a), front + y * math.sin(a) + z * math.cos(a)])
    H = out(hub)
    nz = max(-d / 2 + 0.018, H[2] - 0.012)
    top = H[1] + 0.03
    style = v % 4
    fz0 = -d / 2 + 0.004
    fd = min(d - 0.03, 0.19)
    fc = fz0 + fd / 2
    k.add('metal', cyl(0.011, 0.066, seg=14, bevel=0.002, axis='x'), at=(0, H[1], nz + 0.004), color=metal)
    slot = 'metal'
    if style == 0:  # flat blade with a cable hole, rectangular foot
        blade = prism(round_poly([(-0.035, 0), (0.035, 0), (0.027, top - y0), (-0.027, top - y0)], [0.002, 0.002, 0.01, 0.01], 3), 0.0075, 0.0015, 2, holes=[[(x, y + 0.085) for x, y in rrect(0.026, 0.026, 0.0129, 5)]])
        k.add(slot, blade, at=(0, y0 + 0.004, nz - 0.006), color=metal, grain='y', uv='box')
        k.add(slot, slab(min(0.25, w * 0.42), 0.0065, fd, 0.012, 0.0016, cseg=4), at=(0, y0 + 0.0045, fc), color=metal, grain='x')
    elif style == 1:  # round column on a disc
        k.add('paint', cyl(0.0155, top - y0 - 0.006, seg=20, bevel=0.003), at=(0, (top + y0) / 2 + 0.003, nz - 0.002), color=shell)
        R = min(fd / 2, 0.095)
        k.add('paint', lathe([(R - 0.001, 0), (R, 0.0012), (R - 0.001, 0.0045), (R - 0.006, 0.0068), (0.024, 0.0095), (0.017, 0.014)], 36, sharp=30), at=(0, y0 + 0.0012, fz0 + R), color=shell)
        k.add('chrome', torus(0.0162, 0.0012, 20, 6), at=(0, y0 + 0.05, nz - 0.002), color=C.steel)
    elif style == 2:  # die-cast V feet
        for sx in (-1, 1):
            p = [(0, y0 + 0.052, nz - 0.004), (sx * 0.03, y0 + 0.03, nz + 0.012), (sx * w * 0.2, y0 + 0.0065, min(fz0 + fd + 0.01, d / 2 - 0.01))]
            k.add('paint', sweep(rrect(0.022, 0.012, 0.0045, 2), catmull(p, 5), scale=lambda t: 1.15 - 0.45 * t), color=metal)
        k.add('paint', sweep(rrect(0.022, 0.012, 0.0045, 2), [(0, y0 + 0.045, nz), (0, y0 + 0.0065, fz0 + 0.008)], scale=lambda t: 1.1 - 0.3 * t), color=metal)
        k.add('paint', bar((0, y0 + 0.035, nz - 0.004), (0, top, nz - 0.004), 0.042, 0.017, 0.006, seg=3, up=(0, 0, 1)), color=metal)
        k.add('plastic', bar((0, y0 + 0.12, nz - 0.004), (0, y0 + 0.128, nz - 0.004), 0.0432, 0.0182, 0.006, up=(0, 0, 1)), color='#e65a3f')
    else:  # folded sheet stand: one bent strip
        p = fillet([(0, y0 + 0.004, fz0 + fd), (0, y0 + 0.004, nz - 0.012), (0, top, nz - 0.002)], 0.022, 6)
        k.add(slot, sweep(rrect(0.17, 0.005, 0.0015, 2), p, up=(0, 1, 0)), color=metal, grain='z')
        k.add('rubber', box(0.15, 0.002, 0.012), at=(0, y0 + 0.0006, fz0 + fd - 0.02), color=C.rubber)
    # cables gather at the column, run down it and leave at the back edge of the foot
    x1 = 0.0 if style == 0 else 0.022
    for i, p in enumerate(plugs):
        q = out(p)
        r = (0.0026, 0.0022)[i]
        zc = max(-d / 2 + 0.006, nz - 0.017)
        mid = [(x1 * (1 if i else -1) + 0.003 * i, y0 + 0.098, zc + (0.012 if style == 0 else 0)), (x1 * (1 if i else -1) * 0.8 + 0.004 * i, y0 + 0.045, max(-d / 2 + 0.004, zc - 0.002))]
        hw.cable(k, [q, q + np.array([0, -0.012, -0.012]), *mid, (0.006 * (i - 0.5) + x1 * (1 if i else -1), y0 + r, -d / 2 + 0.003)], r, C.rubber if not white or i else '#c9ccd0', per=5, seg=6)


# ───────────────────────────── server rack ─────────────────────────────

U = 0.04445
EIA = 0.4826  # 19 inch panel width over the ears
STEEL_DK = '#2b2f35'


def _tile(k: Kit, slot, w, h, t, at, col, crevice=0.6) -> None:
    """Small raised rectangle: a real block on hero racks, a floating face on racks that fill a hall."""
    if k.lite:
        k.add(slot, plane(w, h), at=(at[0], at[1], at[2] + t / 2), color=col, cull=False, crevice=0, uv='box')
    else:
        k.add(slot, box(w, h, t).drop('nz'), at=at, color=col, crevice=crevice)


def _screw(k: Kit, x, y, z) -> None:
    if k.lite:
        k.add('metal', plane(0.0062, 0.0062).rot(z=33), at=(x, y, z + 0.0012), color='#b7bcc2', cull=False, crevice=0, uv='box')
    else:
        k.add('metal', disc(0.0036, 8, axis='z'), at=(x, y, z + 0.0014), color='#b7bcc2', cull=False, crevice=0, uv='box')


def _ears(k: Kit, hh, col, handles=False) -> None:
    for sx in (-1, 1):
        x = sx * (EIA / 2 - 0.0085)
        _tile(k, 'paint', 0.017, hh - 0.0012, 0.0024, (x, hh / 2, 0.0012), col, 1.0)
        n = 2 if hh > U * 1.4 else 1
        for i in range(n):
            y = hh / 2 if n == 1 else (0.0105 if i == 0 else hh - 0.0105)
            _screw(k, x, y, 0.0035)
        if handles and not k.lite:
            pts = [(x, 0.008, 0.002), (x, 0.008, 0.024), (x, hh - 0.008, 0.024), (x, hh - 0.008, 0.002)]
            k.add('metal', sweep(rrect(0.005, 0.0075) if k.lite else rrect(0.005, 0.0075, 0.0015, 1), pts if k.lite else fillet(pts, 0.006, 2), up=(1, 0, 0), caps=False), color='#8e949b')


def _led(k: Kit, x, y, col, blink=None, s=0.0035, z=0.0006) -> None:
    k.add('glow', plane(s, s * 0.6), at=(x, y, z), color=col, cull=False, crevice=0, blink=blink)


GREEN, BLUE, AMBER = (0.35, 4.2, 0.9), (0.45, 1.3, 5.0), (5.0, 2.2, 0.25)


def _chassis(k: Kit, hh, depth, col=STEEL_DK) -> None:
    if k.lite:  # a face plate is all anybody sees of a machine in a closed row
        k.add('paint', plane(0.45, hh - 0.0014), at=(0, hh / 2, 0), color=col, cull=False, crevice=0.7)
    else:
        k.add('paint', box(0.44, hh - 0.0014, depth).drop('nz'), at=(0, hh / 2, -depth / 2), color=col)


def _server_1u(k: Kit, depth, bay=8, tone=STEEL_DK) -> None:
    hh = U
    _chassis(k, hh, depth, tone)
    _ears(k, hh, tone)
    # drive caddies on the left, honeycomb intake on the right
    bw = 0.0355
    if k.lite:  # wider caddies: a third of the parts, same rhythm from two metres away
        bay = max(2, bay // 2)
        bw *= 2
    for i in range(bay):
        x = -0.216 + bw * (i + 0.5)
        for j in range(2):
            y = 0.0125 + j * 0.0195
            _tile(k, 'plastic', bw - 0.0016, 0.0178, 0.007, (x, y, 0.0024), '#26292e' if (i + j) % 5 else '#2d3138')
            if k.lite:
                k.add('metal', plane(0.0026, 0.0135), at=(x + bw / 2 - 0.004, y, 0.0064), color='#9aa1a9', cull=False, crevice=0)
            else:
                _tile(k, 'metal', 0.0022, 0.0135, 0.0016, (x + bw / 2 - 0.0035, y, 0.0067), '#9aa1a9', 0)
            _led(k, x - bw / 2 + 0.0042, y + 0.0045, GREEN if (i * 3 + j) % 11 else AMBER, (k.r(1.5, 9), k.r()), 0.0026, 0.0063)
    x0 = -0.216 + bw * bay + 0.006
    ww = 0.216 - x0 - 0.02
    if ww > 0.03:
        k.add('plastic', plane(ww, hh - 0.012), at=(x0 + ww / 2, hh / 2, 0.0004), color='#050506', cull=False, crevice=0, uv='box')
        k.add('perf', plane(ww + 0.004, hh - 0.009), at=(x0 + ww / 2, hh / 2, 0.0016), color='#3a3f46', cull=False, uv='box', crevice=0)
    k.add('plastic', cyl(0.0042, 0.002, seg=12, axis='z', caps='top'), at=(0.207, hh * 0.68, 0.001), color='#0b0c0d', crevice=0)
    _led(k, 0.207, hh * 0.68, BLUE, None, 0.004, 0.0022)
    _led(k, 0.207, hh * 0.3, GREEN, (k.r(1, 4), k.r()), 0.003, 0.0006)


def _storage_2u(k: Kit, depth, tone='#202328') -> None:
    hh = 2 * U
    _chassis(k, hh, depth, tone)
    _ears(k, hh, tone, handles=True)
    rows = 2 if k.lite else 3
    cw, ch = 0.104, 0.0804 / rows
    for c in range(4):
        for r in range(rows):
            x, y = -0.156 + c * cw, 0.0031 + ch * 1.037 * (r + 0.5)
            _tile(k, 'plastic', cw - 0.0022, ch - 0.0014, 0.008, (x, y, 0.003), '#2b2f35')
            k.add('perf', plane(cw * 0.52, ch * 0.56), at=(x - cw * 0.08, y, 0.0074), color='#4a4f57', cull=False, uv='box', crevice=0)
            if k.lite:
                k.add('metal', plane(0.013, ch * 0.7), at=(x + cw * 0.38, y, 0.0076), color='#a9b0b8' if (c + r) % 4 else '#c8643c', cull=False, crevice=0)
            else:
                _tile(k, 'metal', 0.013, ch * 0.7, 0.0026, (x + cw * 0.38, y, 0.0082), '#a9b0b8' if (c + r) % 4 else '#c8643c', 0)
            _led(k, x - cw * 0.43, y + 0.005, GREEN, (k.r(2, 10), k.r()), 0.0028, 0.0074)
            if not k.lite:
                _led(k, x - cw * 0.43, y - 0.004, BLUE if (c * r) % 5 else AMBER, None, 0.0024, 0.0074)


def _switch(k: Kit, depth, cables, tone='#dfe2e5') -> list:
    """24-port switch; returns the positions of the ports that carry a cable."""
    hh = U
    dark = tone != '#dfe2e5'
    _chassis(k, hh, min(depth, 0.26), tone)
    _ears(k, hh, tone)
    out = []
    for i in range(12):
        x = -0.17 + i * 0.0168 + (i // 6) * 0.006
        for j in range(2):
            y = 0.0135 + j * 0.0165
            k.add('plastic', plane(0.0132, 0.0118), at=(x, y, 0.0005), color='#0a0b0c', cull=False, crevice=0, uv='box')
            if not k.lite:
                k.add('metal', plane(0.0145, 0.0012), at=(x, y + 0.0066, 0.0007), color='#8d949b', cull=False, crevice=0)
            if not k.lite or (i + j) % 2:
                _led(k, x - 0.004, hh - 0.0035 if j else 0.0042, GREEN, (k.r(4, 14), k.r()), 0.0024)
            if (i * 2 + j) in cables:
                out.append((x, y, 0.0))
    for i in range(4):
        _tile(k, 'metal', 0.0145, 0.0125, 0.003, (0.075 + i * 0.0172, hh / 2, 0.0012), '#7a8087')
        k.add('plastic', plane(0.0115, 0.0092), at=(0.075 + i * 0.0172, hh / 2, 0.0029), color='#050505', cull=False, crevice=0)
    _led(k, 0.17, hh * 0.65, GREEN)
    _led(k, 0.182, hh * 0.65, BLUE, (k.r(1, 3), k.r()))
    k.add('plastic', prism(rrect(0.03, 0.0022, 0.001, 1), 0.0004).drop('nz'), at=(0.178, hh * 0.35, 0.0002), color='#3b4046' if not dark else '#8a9098', crevice=0)
    return out


def _patch_panel(k: Kit, cables) -> list:
    hh = U
    k.add('paint', box(0.45, hh - 0.0014, 0.012).drop('nz'), at=(0, hh / 2, -0.005), color=STEEL_DK)
    _ears(k, hh, STEEL_DK)
    out = []
    for i in range(24):
        x = -0.203 + i * 0.0168 + (i // 6) * 0.0066
        if not k.lite:
            _tile(k, 'plastic', 0.0148, 0.0148, 0.0024, (x, 0.0175, 0.0018), '#1c1e22', 0)
        k.add('plastic', plane(0.0102, 0.0088), at=(x, 0.0168, 0.0032), color='#000000', cull=False, crevice=0)
        if i in cables:
            out.append((x, 0.0168, 0.002))
    for g in range(4):
        x = -0.203 + (g * 6 + 2.5) * 0.0168 + g * 0.0066
        k.add('paper', plane(0.096, 0.0072), at=(x, 0.034, 0.0014), color='#e9e6dc', cull=False, crevice=0)
    return out


def _blank(k: Kit, n) -> None:
    hh = n * U
    k.add('paint', box(EIA, hh - 0.0014, 0.002, 0.0004, 1).drop('nz'), at=(0, hh / 2, 0.001), color='#24272c')
    k.add('plastic', plane(0.36, hh * 0.5), at=(0, hh / 2, 0.0023), color='#060607', cull=False, crevice=0, uv='box')
    k.add('louver' if n == 1 else 'perf', plane(0.362, hh * 0.52), at=(0, hh / 2, 0.0028), color='#30343a', cull=False, crevice=0, uv='box')
    for sx in (-1, 1):
        _screw(k, sx * (EIA / 2 - 0.0085), hh / 2, 0.003)


def _ups(k: Kit, depth) -> None:
    hh = 3 * U
    _chassis(k, hh, depth, '#17191c')
    k.add('plastic', prism(rrect(0.445, hh - 0.003, 0.006, 3), 0.014, 0.003, 2).drop('nz'), at=(0, hh / 2, 0.006), color='#1c1f23', uv='box')
    _ears(k, hh, '#17191c')
    k.add('louver', plane(0.17, hh * 0.72), at=(-0.115, hh / 2, 0.0136), color='#33373d', cull=False, uv='box', crevice=0)
    k.add('gloss', prism(rrect(0.1, 0.062, 0.005, 3), 0.002).drop('nz'), at=(0.09, hh * 0.56, 0.0138), color='#050607')
    k.decal('lcd0', 0.082, 0.044, at=(0.09, hh * 0.56, 0.0149), color=(1.4, 1.4, 1.4))
    for i in range(4):
        k.add('plastic', cyl(0.004, 0.003, seg=10, axis='z', caps='top'), at=(0.06 + i * 0.02, hh * 0.22, 0.0145), color='#50555c', crevice=0)
    _led(k, 0.175, hh * 0.72, GREEN, None, 0.006, 0.0137)
    _led(k, 0.175, hh * 0.56, AMBER, (0.7, 0.2), 0.006, 0.0137)


CABLES = ('#2f6fd0', '#d8a930', '#3fa7a0', '#d2543b', '#e4e6e8', '#6a53b8')


def _cabinet(k: Kit, w, h, d, v, door: str, rear='perf', lite=False) -> None:
    """One cabinet standing on y = 0, centred, front = +Z. door: 'none' | 'glass' | 'perf'. `lite`: a third of
    the triangles, for halls with dozens of racks."""
    k.lite = lite
    n_lead = 4 if lite else 8
    lead = (lambda pts, r: tube(pts, r * 1.15, 3, smooth=2, caps=None)) if lite else (lambda pts, r: tube(pts, r, 5, smooth=3, caps=None))
    col = lin('#50565e')
    dark = lin('#30353b')
    foot, plinth = 0.022, 0.075
    s = 0.0016
    top = h
    for sx in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05))):
                if lite:
                    k.add('rubber', cyl(0.02, foot, seg=7, caps='none'), at=(0, foot / 2, 0), color=C.rubber, crevice=0)
                else:
                    hw.glide(k, 0.021, foot - 0.006, stem=0.008)
    y0 = foot
    # plinth and roof
    k.add('paint', box(w - 0.006, plinth - 0.004, d - 0.006, 0.003, 1), at=(0, y0 + plinth / 2 - 0.002, 0), color=dark)
    k.add('paint', box(w, 0.03, d, 0.0035, 2), at=(0, top - 0.015, 0), color=col)
    k.add('perf', plane(w * 0.5, d * 0.34, axis='y'), at=(0, top + 0.0004, d * 0.12), color='#4b5058', cull=False, uv='box', crevice=0)
    k.add('plastic', slab(w * 0.42, 0.004, 0.07, 0.02), at=(0, top + 0.0005, -d * 0.3), color='#060708')
    ya, yb = y0 + plinth, top - 0.03
    H = yb - ya
    # side panels: folded sheet with a shadow gap, latches
    bays = max(1, round(d / 1.0)) if d > 1.6 else 1  # deep boxes read as cabinets bolted back to back
    bd = d / bays
    for sx in (-1, 1):
        for i in range(bays):
            zc = -d / 2 + bd * (i + 0.5)
            k.add('paint', box(0.014, H - 0.006, bd - 0.05, 0.003, 2), at=(sx * (w / 2 - 0.007), ya + H / 2, zc), color=col, grain='y')
            for sz in (-1, 1):
                k.add('paint', box(0.03, H, 0.024, 0.003, 1), at=(sx * (w / 2 - 0.016), ya + H / 2, zc + sz * (bd / 2 - 0.0125)), color=dark, grain='y')
            for yy in (0.18, 0.82):
                with k.frame(at=(sx * (w / 2 + 0.0002), ya + H * yy, zc), rot=(0, 90 * sx, 0)):
                    if lite:
                        k.add('plastic', plane(0.026, 0.06), at=(0, 0, 0.0008), color='#0c0d0f', uv='box', cull=False, crevice=0)
                        k.add('metal', plane(0.016, 0.034), at=(0, 0.004, 0.0016), color='#80868d', cull=False, crevice=0)
                    else:
                        k.add('plastic', prism(rrect(0.026, 0.06, 0.004, 2), 0.0016).drop('nz'), color='#0c0d0f', uv='box')
                        k.add('metal', prism(rrect(0.016, 0.034, 0.003, 2), 0.002).drop('nz'), at=(0, 0.004, 0.0006), color='#80868d')
    # rear
    k.add('paint', plane(w - 0.03, H).rot(y=180), at=(0, ya + H / 2, -d / 2 + 0.016), color='#17191c', uv='box')
    if rear == 'perf':
        k.add('perf', plane(w - 0.09, H - 0.05).rot(y=180), at=(0, ya + H / 2, -d / 2 + 0.0005), color='#4a4f57', uv='box', cull=False)
        fr = [(-(w - 0.05) / 2, -(H - 0.012) / 2), ((w - 0.05) / 2, -(H - 0.012) / 2), ((w - 0.05) / 2, (H - 0.012) / 2), (-(w - 0.05) / 2, (H - 0.012) / 2)]
        k.add('paint', sweep(rrect(0.014, 0.03, 0.002, 1), [(x, y, 0) for x, y in fr], closed=True, up=(0, 0, 1)), at=(0, ya + H / 2, -d / 2 + 0.008), color=col)
    # rails
    fz = d / 2 - (0.075 if door != 'none' else 0.05)
    for sx in (-1, 1):
        x = sx * (EIA / 2 - 0.0085)
        k.add('steel', box(0.0175, H, 0.002).drop('nz'), at=(x, ya + H / 2, fz - 0.0012), color='#8a9199', grain='y')
        k.add('steel', box(0.002, H, 0.04), at=(x + sx * 0.0085, ya + H / 2, fz - 0.021), color='#7c838b', grain='y')
        k.add('perf', plane(0.011, H), at=(x, ya + H / 2, fz + 0.0002), color='#6d747c', cull=False, crevice=0, uv='box')
        # vertical cable manager in the remaining width
        gap = w / 2 - 0.03 - EIA / 2
        if gap > 0.04:
            gx = sx * (EIA / 2 + gap / 2)
            k.add('plastic', box(gap - 0.006, H, 0.003).drop('nz'), at=(gx, ya + H / 2, fz - 0.05), color='#111316', uv='box')
            pitch = 0.42 if lite else 0.16
            for i in range(int(H / pitch)):
                y = ya + 0.09 + i * pitch
                if lite:
                    k.add('plastic', box(gap * 0.72, 0.006, 0.058).drop('nz px nx'), at=(gx, y, fz - 0.018), color='#1b1e22', crevice=0)
                    continue
                ring = [(gx - gap * 0.36, y, fz - 0.048), (gx - gap * 0.36, y, fz + 0.012), (gx + gap * 0.36, y, fz + 0.012), (gx + gap * 0.36, y, fz - 0.048)]
                k.add('plastic', sweep(rrect(0.006, 0.0045), fillet(ring, 0.012, 2), caps=False), color='#1b1e22')
    k.add('plastic', plane(w - 0.06, H), at=(0, ya + H / 2, -d / 2 + 0.03), color='#050607', uv='box', crevice=0)
    # equipment, bottom to top
    depth = min(d - 0.14, 0.72)
    pats = (
        'u 2 1 s p b 1 1 2 2 b s p 1 1 1 2 b 1 2 1 s p 1',
        'u 1 1 1 2 b 2 s p 1 1 b 2 2 1 s p 1 1 1 b 2 1 1',
        'u 2 2 2 b 1 s p s p 1 1 b 2 1 1 1 2 b 1 1 s p 2',
        'u b 1 1 s p 2 1 1 2 b 1 1 1 s p 2 2 b 1 1 1 2 1',
        'u 1 2 1 2 s p b 1 1 1 1 b 2 2 s p 1 b 2 1 1 1 1',
        'u 2 1 1 b s p s p 2 2 1 1 b 1 1 2 1 s p 1 2 b 1')
    seq = pats[v % 6].split()
    y = ya + 0.004
    i = 0
    pend = None
    while True:
        t = seq[i % len(seq)]
        n = {'u': 3, '1': 1, '2': 2, 's': 1, 'p': 1, 'b': 1 + (i + v) % 2}[t]
        if t == 'u' and i:
            t, n = '1', 1
        left = (yb - 0.004 - y) / U
        if left < 1:
            break
        if n > left:
            t, n = 'b', int(left)
        with k.frame(at=(0, y, fz)):
            if t == 'u':
                _ups(k, depth)
            elif t == '1':
                _server_1u(k, depth, (8, 6, 4)[(i + v) % 3], (STEEL_DK, '#2b2f35', STEEL_DK, '#3c4148')[(i * 2 + v) % 4])
            elif t == '2':
                _storage_2u(k, depth, ('#202328', '#2a2e34')[(i + v) % 2])
            elif t == 's':
                pend = (y, _switch(k, depth, set(int(x) for x in k.rng.choice(24, n_lead, replace=False)), ('#dfe2e5', '#23262b')[(v + i // 8) % 2]))
            elif t == 'p':
                ports = _patch_panel(k, set(int(x) for x in k.rng.choice(24, n_lead, replace=False)))
            else:
                _blank(k, n)
        if t == 'p' and pend:
            # patch leads: switch port → sag in front of the rack → patch panel, some to the side manager
            ps, pp = pend[1], ports
            for j, (a, b) in enumerate(zip(ps, pp)):
                c = CABLES[(j // 3 + v) % 6]
                A, B = np.array(a) + (0, pend[0], fz), np.array(b) + (0, y, fz)
                for q in (A, B):
                    k.add('rubber', box(0.0112, 0.0094, 0.02).drop('nz ny' if lite else 'nz'), at=q + (0, 0, 0.011), color=c, crevice=0.5)
                sag = k.r(0.05, 0.12)
                m = (A + B) / 2 + (k.r(-0.03, 0.03), -sag * 0.6, 0.052 + k.r(-0.008, 0.008))
                if lite:
                    pts = [A + (0, 0, 0.019), A * 0.75 + m * 0.25 + (0, -0.012, 0.030), m, B * 0.75 + m * 0.25 + (0, -0.018, 0.030), B + (0, 0, 0.019)]
                    k.add('rubber', lead(pts, 0.0029), color=c, crevice=0.3)
                    continue
                k.add('rubber', lead([A + (0, 0, 0.019), A + (0, -0.008, 0.036), m, B + (0, -0.012, 0.038), B + (0, 0, 0.019)], 0.0029), color=c, crevice=0.3)
            side = 1 if v % 2 else -1
            gx = side * (EIA / 2 + max(0.02, (w / 2 - 0.03 - EIA / 2) / 2))
            for j in range(1 if lite else 3):
                b = pp[j * 3 % len(pp)]
                B = np.array(b) + (0.0, y, fz)
                gz = fz - 0.012 + j * 0.007
                k.add('rubber', lead([B + (0, 0, 0.012), B + (side * 0.02, -0.016, 0.04), (side * (EIA / 2 - 0.02), y - 0.012 - j * 0.004, fz + 0.03), (gx + j * 0.006 - 0.006, y - 0.09, gz), (gx + 0.004 * j, ya + 0.002, gz - 0.01)], 0.0031), color=CABLES[(j + v + 1) % 6], crevice=0.3)
            pend = None
        y += n * U
        i += 1
    if door == 'none':
        return
    # front door
    dw, dh = w - 0.012, H - 0.004
    dz = d / 2 - 0.009
    cy = ya + H / 2
    fr = [(-dw / 2 + 0.022, -dh / 2 + 0.022), (dw / 2 - 0.022, -dh / 2 + 0.022), (dw / 2 - 0.022, dh / 2 - 0.022), (-dw / 2 + 0.022, dh / 2 - 0.022)]
    k.add('paint', sweep(rrect(0.014, 0.044, 0.003, 2), [(x, y, 0) for x, y in fr], closed=True, up=(0, 0, 1)), at=(0, cy, dz), color=col)
    if door == 'glass':
        k.add('clear', plane(dw - 0.08, dh - 0.08), at=(0, cy, dz + 0.002), color=(0.09, 0.10, 0.11), cull=False, crevice=0)
        k.add('gloss', sweep(rrect(0.004, 0.006, 0.0005, 1), [(x * 0.965, y * 0.988, 0) for x, y in fr], closed=True, up=(0, 0, 1)), at=(0, cy, dz + 0.004), color='#050506')
    else:
        k.add('perf', plane(dw - 0.08, dh - 0.08), at=(0, cy, dz + 0.002), color='#50565e', cull=False, crevice=0, uv='box')
    with k.frame(at=(dw / 2 - 0.022, cy, dz + 0.0068)):
        k.add('plastic', prism(rrect(0.032, 0.19, 0.008, 3), 0.004, 0.001, 1).drop('nz'), at=(0, 0, 0.001), color='#0e0f11', uv='box')
        k.add('chrome', box(0.019, 0.135, 0.007, 0.0025, 2).drop('nz'), at=(0, 0.012, 0.0045), color='#a9b0b7')
        with k.frame(at=(0, -0.075, 0.003)):
            hw.cam_lock(k, 0.0075)
    for yy in (0.08, 0.5, 0.92):
        with k.frame(at=(-dw / 2 + 0.002, ya + H * yy, dz + 0.006)):
            hw.hinge(k, 0.05, 0.0045, '#5b6068')


@kind('serverRack', budget=24000)
def server_rack(k: Kit) -> None:
    """Even = open front with patch leads, odd = tinted glass door. Boxes deeper than 1.6 m read as several
    cabinets bolted back to back."""
    w, h, d, v = k.w, k.h, k.d, k.v
    k.overflow[4] = 0.014
    with k.frame(at=(0, k.y0, 0)):
        _cabinet(k, w, h, d, v, 'glass' if v % 2 else 'none', lite=d < 0.6 or d > 1.6)
