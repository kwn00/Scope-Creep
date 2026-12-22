"""Giant beech ruler: solid wood with real end grain, brass measuring edge, eyelet, true centimetre scale.
Half size 0.6 × 0.03 × 0.1 m. The scale is runtime ink (src/art/heroPrint.ts) over ticks engraved here: keep
TICKS in step with rulerArt."""
import sys

import numpy as np
from common import *  # noqa: F403
from shapes import lathe, profile

HX, HY, HZ = 0.6, 0.03, 0.1
R = 0.0032
D = 3400
HOLE = (0.562, 0.0, 0.0078)          # x, z, radius
BRZ, BRY = 0.0092, 0.0085            # brass: width on top, height on the side
INK = Ink(1.5, {'left': (0, 0, 1, 0.5), 'right': (0, 0.5, 1, 0.5)})


def ticks():
    """(x, z0, z1, width) of every engraved line. Centimetres from the +Z edge, inches from the −Z edge."""
    e = HZ - BRZ - 0.0012
    out = []
    for c in range(1, 120):
        l, w = (0.026, 0.0016) if c % 10 == 0 else (0.0185, 0.0012) if c % 5 == 0 else (0.0115, 0.0009)
        out.append((-HX + c * 0.01, e - l, e, w))
    for k in range(1, 95):
        l, w = (0.0125, 0.0011) if k % 2 == 0 else (0.0075, 0.0009)
        out.append((-HX + k * 0.0127, -HZ + 0.0045, -HZ + 0.0045 + l, w))
    return out


def build():
    a = Atlas(2048, 0.45)
    I = {
        'topL': a.island('topL', 4, 6, HX, 2 * HZ, D, pad=5), 'topR': a.island('topR', 4, 698, HX, 2 * HZ, D, pad=5),
        'sideL': a.island('sideL', 4, 1390, HX, 2 * HY, D, pad=5), 'sideR': a.island('sideR', 4, 1602, HX, 2 * HY, D, pad=5),
        'end': a.island('end', 4, 1814, 2 * HZ, 2 * HY, 2900, pad=5),
        'brass': a.island('brass', 600, 1814, 0.42, 0.02, D, pad=5),
        'eye': a.island('eye', 600, 1900, 0.1, 0.03, D, pad=5),
    }
    m = Mesh('plank')
    half = np.array([HX, HY, HZ])
    left = INK.uv('left', HX, 2 * HZ * 1.0, inset=0.0005)
    right = INK.uv('right', HX, 2 * HZ * 1.0, inset=0.0005)
    none = lambda x, y: np.zeros(np.shape(x) + (2,))
    for face in ('+y', '-y', '+z', '-z'):
        U, V, N = FACES[face]
        hv = HZ if face[1] == 'y' else HY
        hn = HY if face[1] == 'y' else HZ
        ys = bevel_axis(hv, R, 3, [-(hv - R), hv - R])
        for sd in (-1, 1):
            # world x of local x: U is ±x
            sx = float(U[0])
            xs = bevel_axis(HX, R, 3, [0.0])
            xs = xs[xs <= 1e-9] if sd * sx < 0 else xs[xs >= -1e-9]
            right_half = sd > 0
            isl = I[('top' if face[1] == 'y' else 'side') + ('R' if right_half else 'L')]
            X, Y = np.meshgrid(xs, ys)
            P = X[..., None] * U + Y[..., None] * V + hn * N
            P, NN = round_pos(P, half, R)
            lx = X * sx - sd * HX / 2          # island x follows world x, so the grain is continuous
            ly = Y if face in ('+y', '+z') else -Y if face == '-y' else Y
            f = grid_faces(len(ys), len(xs))
            v = P.reshape(-1, 3)
            uvl = isl.uv(lx, ly).reshape(-1, 2)
            ink = (right if right_half else left)(lx, Y).reshape(-1, 2) if face == '+y' else None
            hole = face[1] == 'y' and right_half
            if hole:
                q = (np.abs(v[:, 0] - 0) <= HX - R + 1e-9) & (v[:, 0] >= -1e-9) & (np.abs(v[:, 2]) <= HZ - R + 1e-9)
                f = f[~q[f].all(1)]
            m.add(v, f, uvl, n=NN.reshape(-1, 3), group='wood', ink=ink, mat='wood', out=N)
            if hole:
                a_ = np.linspace(0, TAU, 33)[:-1]
                circ = np.stack([HOLE[0] + HOLE[2] * np.cos(a_), HOLE[1] + HOLE[2] * np.sin(a_)], -1)
                x0, x1, z1 = 0.0, HX - R, HZ - R
                pv, pf = cdt_panel([(x0, -z1), (x1, -z1), (x1, z1), (x0, z1)], [circ], [])
                p3 = np.stack([pv[:, 0], np.full(len(pv), HY * N[1]), pv[:, 1]], -1)
                lx = pv[:, 0] - HX / 2; ly = -pv[:, 1]
                m.add(p3, pf, isl.uv(lx, ly), n=np.broadcast_to(N, p3.shape), group='wood', ink=right(lx, ly) if face == '+y' else None, mat='wood', out=N)
    for face in ('+x', '-x'):
        U, V, N = FACES[face]
        xs = bevel_axis(HZ, R, 3, [-(HZ - R), HZ - R]); ys = bevel_axis(HY, R, 3, [-(HY - R), HY - R])
        X, Y = np.meshgrid(xs, ys)
        P, NN = round_pos(X[..., None] * U + Y[..., None] * V + HX * N, half, R)
        m.add(P.reshape(-1, 3), grid_faces(len(ys), len(xs)), I['end'].uv(X, Y).reshape(-1, 2), n=NN.reshape(-1, 3), group='wood', mat='wood', out=N)

    # ── brass angle over the +Z edge
    t = 0.00022
    pr = profile([(HZ - BRZ, HY - 0.0006), (HZ - BRZ, HY + t, 0.0002), (HZ + t, HY + t, 0.0026), (HZ + t, HY - BRY, 0.0002), (HZ - 0.0006, HY - BRY)], seg=6)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
    L = 2 * HX - 2 * 0.0036
    nx = 7
    xs = np.linspace(-L / 2, L / 2, nx)
    for k in range(nx - 1):                       # tiles of 0.2 m reuse the brushed island
        x = np.array([xs[k], xs[k + 1]])
        X, S = np.meshgrid(x, s)
        P = np.stack([X, np.broadcast_to(pr[:, 1][:, None], X.shape), np.broadcast_to(pr[:, 0][:, None], X.shape)], -1)
        ux = (X - x.mean()) * (1 if k % 2 == 0 else -1) + (0.105 if k % 3 else -0.105)
        m.add(P.reshape(-1, 3), grid_faces(len(s), 2), I['brass'].uv(ux, 0.009 - S).reshape(-1, 2), group='brass', mat='brass', out=(0, 1, 1))
    for sg in (-1, 1):
        q = pr[1:-1]
        c = np.array([[HZ - 0.004, HY - 0.004]])
        V2 = np.concatenate([q, c])
        P = np.stack([np.full(len(V2), sg * L / 2), V2[:, 1], V2[:, 0]], -1)
        F = [[i, i + 1, len(q)] for i in range(len(q) - 1)]
        m.add(P, F, I['brass'].uv(0.2, 0.0), group=f'brc{sg}', mat='brass', out=(sg, 0, 0))

    # ── eyelet
    r = HOLE[2]
    y = HY + 0.00035
    pf = profile([(r + 0.0042, HY - 0.0004), (r + 0.0038, y, 0.0006), (r - 0.0004, y, 0.0009), (r - 0.0008, HY - 0.002, 0.001), (r - 0.0008, 0.0)], seg=5)
    full = np.concatenate([pf, (pf * [1, -1])[::-1][1:]])
    part, tot = lathe(m, full, 32, I['eye'], lambda t, s: ((t - 0.5) * 0.098, 0.0135 - (s % 0.027)), 'eye', mat='brass', flip=False)
    part['v'] += [HOLE[0], 0, HOLE[1]]
    c = np.array([HOLE[0], HY, HOLE[1]])
    k = part['f']; v = part['v']
    n = np.cross(v[k[:, 1]] - v[k[:, 0]], v[k[:, 2]] - v[k[:, 0]])
    top = v[k].mean(1)[:, 1] > HY
    if n[top][:, 1].sum() < 0:
        part['f'] = k[:, ::-1]
    paint(a, I)
    return a, m.build()


def wood_at(i, P, end=False):
    """Solid beech: growth rings around a pith far below the board, rays, fine figure."""
    q = P * [1.0, 1, 1]
    warp = np.stack([0 * i.X, 0.010 * fbm(q, (0.9, 5, 5), 3, seed=1), 0.012 * fbm(q, (1.1, 5, 5), 3, seed=2)], -1)
    p = q + warp
    d = np.hypot(p[..., 1] + 0.21 + 0.05 * p[..., 0], p[..., 2] - 0.045 + 0.03 * p[..., 0])
    ph = d / 0.0052 + 0.5 * fbm(q, (2, 30, 30), 2, seed=3)
    fr = ph - np.floor(ph)
    late = smooth(0.45, 0.95, fr) * smooth(1.0, 0.965, fr)
    yr = _hash1(np.floor(ph))
    broad = fbm(q, (0.8, 9, 9), 3, seed=4)
    streak = fbm(q, (3.0, 420, 420), 3, seed=5)
    return late * (0.55 + 0.45 * yr), broad, streak


def _hash1(k):
    return (np.sin(k * 127.1 + 311.7) * 43758.5453) % 1.0


def paint(a, I):
    light, dark, deep = srgb('#e2bd8c'), srgb('#c4935c'), srgb('#8a5c34')
    tk = ticks()
    for nm, i in I.items():
        if nm in ('brass', 'eye'):
            continue
        if nm == 'end':
            P = np.stack([np.full(i.shape, HX, np.float32), i.Y, -i.X], -1)
        elif nm.startswith('top'):
            P = np.stack([i.X + (-HX / 2 if nm[-1] == 'L' else HX / 2), np.full(i.shape, HY, np.float32), -i.Y], -1)
        else:
            P = np.stack([i.X + (-HX / 2 if nm[-1] == 'L' else HX / 2), i.Y, np.full(i.shape, HZ, np.float32)], -1)
        late, broad, streak = wood_at(i, P)
        base = mix(light, dark, sat(0.62 * late + 0.18 + 0.30 * broad))
        base = base * (1 + 0.07 * streak)[..., None]
        seed = hash_str(nm) % 1000
        if nm != 'end':
            # medullary flecks: short brown spindles along the grain
            fl = fibres(*i.shape, int(i.shape[0] * i.shape[1] * 0.0016), (5, 13), (0.8, 1.7), seed, angle=0.0, spread=0.02, curve=0.0, signed=False)
            fl2 = fibres(*i.shape, int(i.shape[0] * i.shape[1] * 0.0007), (14, 40), (0.6, 1.2), seed + 1, angle=0.0, spread=0.02, curve=0.0, signed=False)
            base = mix(base, deep, 0.42 * fl); base = mix(base, deep, 0.25 * fl2)
            i.hgt = 0.00001 * streak - 0.00002 * fl - 0.00002 * fl2 - 0.00003 * late
            i.rgh = 0.40 + 0.06 * broad + 0.05 * late + 0.08 * fl
        else:
            pores, _, _ = worley(P * [0, 1, 1], 2200, seed=8)
            po = smooth(0.34, 0.16, pores)
            base = mix(base * 0.80, deep, 0.5 * po)
            ck = smooth(0.965, 1.0, fbm(P, (1, 26, 60), 2, seed=9, ridged=True)) * smooth(0.25, 0.6, fbm(P, (1, 40, 40), 2, seed=19))
            base = mix(base, deep * 0.5, 0.6 * ck)
            i.hgt = -0.00005 * po - 0.0002 * ck - 0.00004 * late
            i.rgh = 0.62 + 0.1 * po
        i.alb = base
        # distance to the nearest box edges (all islands are full faces)
        x = np.abs(P[..., 0]); hx = HX - x
        ey = (HZ - np.abs(P[..., 2])) if nm.startswith('top') else (HY - np.abs(P[..., 1]))
        e = np.minimum(hx, ey) if nm != 'end' else np.minimum(HY - np.abs(P[..., 1]), HZ - np.abs(P[..., 2]))
        nz = i.n(260, 3, seed=seed + 5); big = i.n(9, 3, seed=seed + 6)
        w = smooth(0.0042, 0.0012, e + 0.0022 * nz + 0.0030 * (0.15 - big))
        if nm.startswith('top'):
            w = w * np.where((P[..., 2] > HZ - 0.02) & (hx > 0.012), 0, 1)
        i.paint(w * 0.55, '#eed2a6', rough=0.62)                          # rubbed raw
        i.met = np.maximum(i.met, sat(w * 0.9))
        dirt = smooth(0.012, 0.003, e) * smooth(-0.15, 0.5, i.n(40, 4, seed=seed + 7)) * (1 - w)
        i.paint(dirt * 0.38, deep, rough=0.5)
        # dents and scratches
        c1, _, _ = worley(P * [1, 0, 1] if nm.startswith('top') else P * [1, 1, 0], 26, seed=seed + 8)
        dn = smooth(0.12, 0.0, c1)
        i.hgt = i.hgt - 0.00035 * dn; i.paint(dn * 0.16, deep)
        sc = fibres(*i.shape, 22 if nm.startswith('top') else 8, (60, 420), (0.7, 1.4), seed + 9, curve=0.003, signed=False)
        i.paint(sc * 0.4, '#efd7b0', rough=0.6); i.hgt = i.hgt - 0.00004 * sc
        i.met = np.maximum(i.met, 0.8 * sc)
        if nm.startswith('top'):
            off = -HX / 2 if nm[-1] == 'L' else HX / 2
            for tx, z0, z1, wd in tk:
                if abs(tx - off) > HX / 2 + 0.01:
                    continue
                sdf = sd_box(i.X, i.Y, tx - off, -(z0 + z1) / 2, wd / 2 + 0.0001, (z1 - z0) / 2 + 0.0001, 0.0003)
                sl = np.abs(i.X - (tx - off)) < 0.003
                g = smooth(0.0002, -0.0003, sdf) * sl
                i.hgt = i.hgt - 0.00022 * g
            # ink never prints evenly in wood: patchy wear of the scale
            i.met = np.maximum(i.met, 0.40 * smooth(-0.1, 0.8, i.n((60, 160, 1), 4, seed=seed + 11)) + 0.0)
            if nm[-1] == 'R':
                rr = np.hypot(i.X - (HOLE[0] - HX / 2), i.Y)
                h = smooth(0.020, 0.0125, rr)
                i.paint(h * 0.45, deep, rough=0.45)
                i.met = np.where(rr < 0.013, 1, i.met)
    for nm in ('brass', 'eye'):
        i = I[nm]
        br = i.n((30, 2600, 1), 3, seed=31); tar = i.n(70, 4, seed=32)
        i.alb = mix(srgb('#e0b765'), srgb('#a87a3a'), sat(0.35 + 0.5 * tar)) * (1 + 0.05 * br)[..., None]
        i.met = np.ones(i.shape, np.float32)
        i.rgh = 0.35 + 0.10 * tar + 0.05 * br
        i.hgt = 0.000006 * br
        s = fibres(*i.shape, 40, (20, 160), (0.6, 1.2), 33, curve=0.003, signed=False)
        i.rgh = i.rgh + 0.12 * s; i.alb = mix(i.alb, srgb('#f2d79a'), 0.4 * s)


def main():
    a, m = build()
    save_mesh('plank', m, {'ink': INK.info()})
    ao = bake_ao(m, 1024, distance=0.012, samples=64)
    r = raster(m, 1024)
    ao = denoise(fill_empty(ao, r['idx']), 1.5, 0.2)
    ao = cv2.resize(ao, (2048, 2048), interpolation=cv2.INTER_CUBIC)
    for k in ('brass', 'eye'):
        ao[a.islands[k].sl] = 1.0
    save_maps('plank', a, sat(ao))
    return m


if __name__ == '__main__':
    m = main()
