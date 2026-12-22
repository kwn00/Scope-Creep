"""Lever-arch binder: vinyl-wrapped boards with weld seams and hinge grooves, label pocket, finger ring, steel
kick rails, arch mechanism, a real paper block with dividers. Half size 0.04 × 0.15 × 0.12, spine = +Z.
The vinyl is painted neutral: the runtime tints it per label."""
import numpy as np
from common import *  # noqa: F403
from mug import out_radial
from shapes import lathe, profile, tube

HX, HY, HZ = 0.04, 0.15, 0.12
T = 0.0036
RING = (0.0, -0.098, 0.0118)
CARD = (0.0, 0.030, 0.050, 0.186)            # centre x, y, width, height on the spine
INK = Ink(1.0, {'card': (0, 0, 0.2688, 1), 'cover': (0.2688, 0, 0.7312, 0.7312 * 0.8)})


def build():
    a = Atlas(2048, 0.45)
    d = 2700
    I = {
        'cover': a.island('cover', 6, 6, 0.24, 0.30, d, pad=5),
        'spine': a.island('spine', 666, 6, 0.08, 0.30, d, pad=5),
        'inner': a.island('inner', 894, 6, 0.24, 0.30, 1350, pad=5),
        'card': a.island('card', 1232, 6, CARD[2] + 0.001, CARD[3] + 0.001, 4400, pad=5),
        'fore': a.island('fore', 1470, 6, 0.064, 0.284, 3400, pad=5),
        'ptop': a.island('ptop', 1702, 6, 0.064, 0.20, 3400, pad=5),
        'edge': a.island('edge', 6, 836, 0.31, 0.008, 4000, pad=4),
        'metal': a.island('metal', 6, 890, 0.20, 0.03, 4000, pad=4),
        'ring': a.island('ring', 830, 890, 0.08, 0.02, 4000, pad=4),
        'tabs': a.island('tabs', 1232, 850, 0.05, 0.03, 3000, pad=4),
    }
    m = Mesh('binder')
    R = 0.0014
    # ── covers
    for s in (1, -1):
        out_, in_ = ('+x', '-x') if s > 0 else ('-x', '+x')
        half = (T / 2, HY, (2 * HZ - 0.0032) / 2)
        c = (s * (HX - T / 2), 0, -0.0016)
        isl = {out_: I['cover'], in_: I['inner'], **strips(I['edge'], half, ('+y', '-y', '+z', '-z'))}
        # printed in the lower corner of the cover
        def ink(X, Y):
            return INK.uv('cover', 0.24, 0.24 * 0.8, inset=0.0015)(X, Y + 0.02)
        rounded_box(m, half, R, isl, seg=2, cuts=(1, 1), center=c, group=f'cv{s}', mat='vinyl', ink={out_: ink})
    # ── spine board with the finger hole
    half = np.array([HX, HY, T / 2]); zc = HZ - T / 2
    isl = I['spine']
    rounded_box(m, half, R, {'+z': isl, **strips(I['edge'], half, ('-z', '+x', '-x', '+y', '-y'))},
                seg=2, cuts=(1, 1), center=(0, 0, zc), group='sp', mat='vinyl')
    p = next(q for q in m.parts if q['group'] == 'sp')
    v = p['v']; f = p['f']
    q = (np.abs(v[:, 0]) <= HX - R + 1e-9) & (np.abs(v[:, 1]) <= HY - R + 1e-9)
    p['f'] = f[~q[f].all(1)]
    an = np.linspace(0, TAU, 37)[:-1]
    circ = np.stack([RING[0] + RING[2] * np.cos(an), RING[1] + RING[2] * np.sin(an)], -1)
    x1, y1 = HX - R, HY - R
    pv, pf = cdt_panel([(-x1, -y1), (x1, -y1), (x1, y1), (-x1, y1)], [circ], [])
    m.add(np.stack([pv[:, 0], pv[:, 1], np.full(len(pv), HZ)], -1), pf, isl.uv(pv[:, 0], pv[:, 1]), n=np.broadcast_to([0, 0, 1.0], (len(pv), 3)), group='sp', mat='vinyl', out=(0, 0, 1))
    # ring
    pr = profile([(RING[2] + 0.0030, -0.0002), (RING[2] + 0.0026, 0.0007, 0.0006), (RING[2] - 0.0002, 0.0007, 0.0006), (RING[2] - 0.0006, -0.001), (RING[2] - 0.0006, -T - 0.0002)], seg=4)
    part, _ = lathe(m, pr, 36, I['ring'], lambda t, s: ((t - 0.5) * 0.078, 0.009 - s), 'ring', mat='metal', flip=False)
    v = part['v'].copy(); part['v'] = np.stack([v[:, 0] + RING[0], v[:, 2] + RING[1], v[:, 1] + HZ], -1)
    f = part['f']; w = part['v']; n = np.cross(w[f[:, 1]] - w[f[:, 0]], w[f[:, 2]] - w[f[:, 0]])
    top = w[f].mean(1)[:, 2] > HZ + 0.0005
    if n[top][:, 2].sum() < 0:
        part['f'] = f[:, ::-1]
    # ── label card
    cx, cy, cw, ch = CARD
    X, Y = np.meshgrid([-cw / 2, cw / 2], [-ch / 2, ch / 2])
    m.add(np.stack([X + cx, Y + cy, np.full_like(X, HZ + 0.00025)], -1).reshape(-1, 3), grid_faces(2, 2), I['card'].uv(X, Y).reshape(-1, 2), group='card',
          ink=INK.uv('card', cw, ch, inset=0.0012)(X, Y).reshape(-1, 2), mat='card', out=(0, 0, 1))
    # ── paper block + dividers
    px, py = 0.0305, 0.1405
    z0, z1 = -0.1065, 0.090
    zc, hz = (z0 + z1) / 2, (z1 - z0) / 2
    F, P = I['fore'], I['ptop']
    rounded_box(m, (px, py, hz), 0, {'-z': F, '+z': _At(F, (0, 0.1)), '+y': P, '-y': P}, cuts=(1, 1), center=(0, 0, zc), group='paper', mat='paper')
    for i, (x, y) in enumerate(((-0.018, 0.095), (-0.004, 0.045), (0.011, -0.005))):
        t = _At(I['tabs'], (-0.017 + i * 0.017, 0))
        rounded_box(m, (0.0004, 0.021, 0.005), 0.0003, {k: t for k in ('+x', '-x', '+y', '-y', '-z')}, seg=1, cuts=(1, 1), center=(x, y, z0 - 0.0038), group=f'tab{i}', mat='card')
    # ── mechanism: base plate, two arches, lever
    M = I['metal']
    h = (0.0125, 0.075, 0.0009)
    rounded_box(m, h, 0.0006, strips(M, h, FACES, 0.0125), seg=1, cuts=(1, 1), center=(0.006, 0.02, HZ - T - 0.0012), group='plate', mat='metal')
    for y in (-0.02, 0.06):
        t = np.linspace(0, 1, 15)
        path = np.stack([0.002 + 0.0245 * np.cos(np.pi * (1 - t)) , np.full_like(t, y), HZ - T - 0.002 - 0.026 * np.sin(np.pi * t) ** 0.8], -1)
        tube(m, path, (0, 1.0, 0), 0.0016, 0.0016, M, lambda T_, S: (S - 0.04, (T_ - 0.5) * 0.028), f'arch{y}', seg=10, mat='metal')
    path = np.array([[0.0, y, HZ - T - 0.004 - 0.006 * smooth(0.09, 0.135, y)] for y in np.linspace(0.075, 0.139, 9)])
    tube(m, path, (1.0, 0, 0), 0.0062, 0.0013, M, lambda T_, S: (S - 0.04, (T_ - 0.5) * 0.028), 'lever', seg=14, mat='metal', power=3, caps=True)
    # ── kick rails on the lower edges
    for s in (1, -1):
        x = s * (HX - T / 2)
        h = (T / 2 + 0.00015, 0.0034, 0.105)
        rounded_box(m, h, 0.0010, strips(M, h, FACES), seg=2, cuts=(1, 1), center=(x, -HY + 0.0033, -0.006), group=f'rail{s}', mat='metal')
    paint(I)
    return a, m.build()


class _Strip:
    """Narrow faces on a strip island: the long side of the face runs along x, clipped to the strip."""
    def __init__(self, i, half, face, clip=0.0040):
        U, V, _ = FACES[face]
        a, b = float(np.abs(U) @ np.asarray(half)), float(np.abs(V) @ np.asarray(half))
        self.i, self.swap, self.k, self.clip = i, b > a, min(1.0, i.w * 0.49 / max(a, b)), min(clip, i.h * 0.48)

    def uv(self, x, y):
        x, y = np.asarray(x), np.asarray(y)
        l, s = (y, x) if self.swap else (x, y)
        return self.i.uv(l * self.k, np.clip(s, -self.clip, self.clip))


def strips(i, half, faces, clip=0.0040):
    return {f: _Strip(i, half, f, clip) for f in faces}


class _At:
    def __init__(self, i, o): self.i, self.o = i, o
    def uv(self, x, y): return self.i.uv(np.asarray(x) * 0 + self.o[0], np.asarray(y) * 0 + self.o[1])


def vinyl(i, seed):
    base = 0.80
    g, _, idv = worley(i.P, 1150, seed=seed)
    big = i.n(6, 4, seed=seed + 1)
    i.alb = np.repeat((base * (1 + 0.05 * big - 0.05 * smooth(0.35, 0.6, g)))[..., None], 3, -1)
    i.hgt = -0.00005 * smooth(0.25, 0.6, g) + 0.00004 * i.n(24, 3, seed=seed + 2)
    i.rgh = 0.42 + 0.05 * big + 0.05 * smooth(0.35, 0.6, g)


def paint(I):
    for nm in ('cover', 'spine', 'inner', 'edge'):
        i = I[nm]
        vinyl(i, 10 + hash_str(nm) % 50)
        ex, ey = i.w / 2 - np.abs(i.X), i.h / 2 - np.abs(i.Y)
        e = np.minimum(ex, ey)
        if nm in ('cover', 'spine'):
            # high-frequency weld 4 mm inside the edge: a flat, shinier line with fine cross ribs
            w = np.exp(-((e - 0.0040) / 0.0009) ** 2)
            rib = 0.5 + 0.5 * np.sin((i.X + i.Y) * TAU / 0.0011)
            i.hgt = i.hgt * (1 - w) - 0.00035 * w + 0.00005 * w * rib
            i.rgh = i.rgh - 0.12 * w; i.alb = i.alb * (1 - 0.12 * w)[..., None]
        if nm == 'cover':
            # hinge groove along both long edges (the two covers share the island, mirrored)
            g = np.exp(-((np.abs(i.X) - 0.1070) / 0.0016) ** 2) * (np.abs(i.X) > 0)
            i.hgt = i.hgt - 0.0007 * g; i.occ = i.occ * (1 - 0.35 * g)
        wear_ = smooth(0.0022, 0.0004, e + 0.0011 * i.n(300, 3, seed=31) + 0.0016 * (0.2 - i.n(14, 3, seed=32)))
        if nm != 'edge':
            i.paint(wear_ * 0.6, srgb('#ffffff') * 0.95, rough=0.65)
            i.alb = i.alb * (1 - 0.18 * smooth(-0.1, 0.7, i.n(9, 5, seed=33)))[..., None]
            s = fibres(*i.shape, 36, (30, 320), (0.6, 1.2), 34, curve=0.0008, signed=False)
            i.rgh = i.rgh + 0.15 * s; i.alb = mix(i.alb, srgb('#ffffff'), 0.22 * s)
        else:
            i.alb = i.alb * 1.05
    s = I['spine']
    # clear label pocket welded to the spine
    cx, cy, cw, ch = CARD
    d = sd_box(s.X, s.Y, cx, cy, cw / 2 + 0.0035, ch / 2 + 0.0035, 0.002)
    k = smooth(0.0002, -0.0002, d)
    s.hgt = s.hgt * (1 - k) + 0.00022 * k
    s.rgh = mix(s.rgh, 0.12, k); s.alb = mix(s.alb, s.alb * 1.12, k)
    w = np.exp(-((d + 0.0014) / 0.0005) ** 2)
    s.hgt = s.hgt - 0.00012 * w
    r = np.hypot(s.X - RING[0], s.Y - RING[1])
    s.alb = s.alb * (1 - 0.35 * np.exp(-((r - 0.0158) / 0.0014) ** 2))[..., None]
    c = I['card']
    c.alb = mix(srgb('#f6f2e6'), srgb('#eae2cd'), smooth(-0.3, 0.6, c.n(30, 4, seed=41))); c.rgh = np.full(c.shape, 0.55, np.float32)
    # page edges: thousands of sheets
    for nm in ('fore', 'ptop'):
        p = I[nm]
        ln = fbm(np.stack([p.X, p.Y * 0.004, 0 * p.X], -1), (3800, 1, 1), 2, seed=51)
        bn = fbm(np.stack([p.X, p.Y * 0.05, 0 * p.X], -1), (420, 8, 1), 3, seed=52)
        p.alb = mix(srgb('#f2ecdc'), srgb('#c9bfa6'), sat(0.32 + 0.45 * ln + 0.35 * bn))
        p.hgt = 0.00012 * ln + 0.00025 * bn; p.rgh = np.full(p.shape, 0.82, np.float32)
        p.occ = p.occ * (0.86 + 0.14 * smooth(-0.4, 0.3, ln + bn))
        for x, col in ((-0.018, '#e8684a'), (-0.004, '#2f9c8f'), (0.011, '#e0a92a')):
            p.paint(p.cov(np.abs(p.X - x) - 0.0004), col, rough=0.6)
        g = smooth(0.012, 0.0, p.h / 2 - np.abs(p.Y)) if nm == 'fore' else 0 * p.X
        p.paint(0.2 * g + 0.15 * smooth(0.1, 0.7, p.n(20, 4, seed=53)), '#a59678')
    t = I['tabs']
    for k, col in enumerate(('#e8684a', '#2f9c8f', '#e0a92a')):
        t.paint((np.abs(t.X - (-0.017 + k * 0.017)) < 0.0083).astype(np.float32), col, rough=0.5)
    for nm in ('metal', 'ring'):
        i = I[nm]
        br = i.n((30, 2400, 1), 3, seed=61); tar = i.n(50, 4, seed=62)
        i.alb = mix(srgb('#d6d9da'), srgb('#a7abac'), sat(0.35 + 0.5 * tar)) * (1 + 0.04 * br)[..., None]
        i.met = np.ones(i.shape, np.float32); i.rgh = 0.24 + 0.10 * tar + 0.03 * br; i.hgt = 0.000005 * br


def main():
    a, m = build()
    save_mesh('binder', m, {'ink': INK.info()})
    ao = bake_ao(m, 1024, distance=0.03, samples=64, apart=('card', 'metal'))
    r = raster(m, 1024)
    ao = denoise(fill_empty(ao, r['idx']), 1.5, 0.2)
    ao = cv2.resize(ao, (2048, 2048), interpolation=cv2.INTER_CUBIC)
    for k in ('metal', 'edge', 'tabs'):
        ao[a.islands[k].sl] = 0.9
    save_maps('binder', a, sat(ao))


if __name__ == '__main__':
    main()
