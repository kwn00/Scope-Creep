"""Story-point die: cast ivory resin, softly rounded, numerals engraved as real geometry and paint-filled.
Half size 0.08 m. Faces keep the layout of the procedural die: +X 2, −X 5, +Y 3, −Y 13, +Z 1, −Z 8."""
import sys

import numpy as np
from common import *  # noqa: F403
from shapes import engrave, glyph_loops, nest

H = 0.08
R = 0.0135
INK = {'+x': ('2', '#ff7a5c'), '-x': ('5', '#2c4a6e'), '+y': ('3', '#2f9c8f'), '-y': ('13', '#d9553c'), '+z': ('1', '#2f9c8f'), '-z': ('8', '#e0a020')}
W = 2 * H - 2 * R + 2 * R * 1.0      # island: cube-face coordinates


def build():
    a = Atlas(2048, 0.2)
    m = Mesh('die')
    dens = 660 / (2 * H)
    F = H - R
    for i, (face, (num, col)) in enumerate(INK.items()):
        isl = a.island(face, 12 + (i % 3) * 682, 12 + (i // 3) * 682, 2 * H, 2 * H, dens, pad=10)
        U, V, N = FACES[face]
        rounded_box(m, (H, H, H), R, {face: isl}, seg=6, cuts=1, group='shell')
        # drop the flat centre of the grid: the engraved panel replaces it
        p = m.parts[-1]
        q = np.abs(np.stack([p['v'] @ U, p['v'] @ V], -1))
        flat = (q <= F + 1e-9).all(1)
        p['f'] = p['f'][~flat[p['f']].all(1)]
        small = 0.0165
        loops = glyph_loops(num, 0.094 if len(num) == 1 else 0.078, 'Inter-Black', seg=8, tracking=-0.02)
        sp = [l + [0, -0.0505] for l in glyph_loops('SP', small, 'Inter-Bold', seg=5, tracking=0.12)]
        sh = nest([l + [0, 0.006] for l in loops])
        ss = nest(sp)

        def pos(x, y, z):
            return np.asarray(x)[..., None] * U + np.asarray(y)[..., None] * V + (H - np.asarray(z))[..., None] * N
        sq = [(-F, -F), (F, -F), (F, F), (-F, F)]
        holes = [o for o, _ in sh] + [o for o, _ in ss]
        v, f = cdt_panel(sq, holes, [])
        m.add(pos(v[:, 0], v[:, 1], np.zeros(len(v))), f, isl.uv(v[:, 0], v[:, 1]), n=np.broadcast_to(N, (len(v), 3)), group='shell', out=N)
        for _, hs in sh + ss:            # islands of resin inside 8, 3 …
            for h in hs:
                v, f = cdt_panel(h[::-1], [], [])
                m.add(pos(v[:, 0], v[:, 1], np.zeros(len(v))), f, isl.uv(v[:, 0], v[:, 1]), n=np.broadcast_to(N, (len(v), 3)), group='shell', out=N)
        paint = srgb(col) / 0.80
        d = 0.0019
        rings = [(0, 0), (0.00012, 0.00006), (0.0003, 0.0003), (0.0006, d - 0.0004), (0.0010, d)]
        engrave(m, sh, rings, pos, isl, f'{face}n', col=paint, mat='body')
        rings = [(0, 0), (0.00008, 0.00005), (0.0002, 0.0007)]
        engrave(m, ss, rings, pos, isl, f'{face}s', col=srgb('#5a6570') / 0.8, mat='body')
        shade(isl, i)
    return a, m.build()


def shade(i, k):
    base = srgb('#f1e9d8')
    # flow lines of the cast resin: domain-warped, soft
    P = i.P * [1, 1, 0] + [0, 0, 0.13 * k]
    w = np.stack([fbm(P, 9, 3, seed=1), fbm(P, 9, 3, seed=2), 0 * i.X], -1) * 0.055
    f1 = fbm(P + w, (7, 16, 7), 4, seed=3)
    vein = smooth(0.10, 0.0, np.abs(fbm(P + w * 1.5, (6, 11, 6), 3, seed=4)))
    c = mix(base, srgb('#fbf6ea'), smooth(-0.3, 0.5, f1))
    c = mix(c, srgb('#dcc7a2'), 0.45 * vein * smooth(-0.4, 0.4, f1))
    # tiny air bubbles just under the surface
    b1, _, _ = worley(P * 1.0, 260, seed=9)
    bub = smooth(0.16, 0.08, b1) * (i.n(40, 2, seed=8) > 0.12)
    c = mix(c, srgb('#fffaf0'), 0.5 * bub)
    i.alb = c * (0.80 / 0.80)
    # worn, handled gloss: fine scratches, a few knocks near the edges
    e = np.maximum(np.abs(i.X), np.abs(i.Y))
    rim = smooth(H - 0.03, H - 0.004, e)
    s = fibres(*i.shape, 90, (40, 340), (0.5, 0.9), 40 + k, curve=0.002, signed=False)
    smudge = i.n(16, 4, seed=12)
    i.rgh = np.clip(0.17 + 0.05 * smooth(0, 0.6, smudge) + 0.10 * s + 0.10 * rim * smooth(-0.1, 0.5, i.n(90, 3, seed=5)), 0.05, 1)
    k1, _, _ = worley(P, 120, seed=6)
    nick = smooth(0.2, 0.05, k1) * smooth(0.6, 1.0, rim) * (i.n(60, 2, seed=7) > 0.18)
    i.paint(nick * 0.35, '#c9b48c', rough=0.5)
    i.hgt = -0.00016 * nick - 0.000006 * s + 0.00002 * i.n(30, 2, seed=10)


def main():
    a, m = build()
    save_mesh('die', m, {})
    ao = bake_ao(m, 1024, distance=0.012, samples=64)
    r = raster(m, 1024)
    ao = denoise(fill_empty(ao, r['idx']), 1.5, 0.2)
    ao = cv2.resize(ao, (2048, 2048), interpolation=cv2.INTER_CUBIC)
    save_maps('die', a, sat(ao))
    return m


if __name__ == '__main__':
    m = main()
    if '--preview' in sys.argv:
        preview('die', m, [dict(eye=(0.25, 0.22, 0.33))])
