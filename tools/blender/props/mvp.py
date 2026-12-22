"""MVP gift box: rigid two-piece box wrapped in coral paper, lifted lid with thumb notch, satin ribbon tied
into a flat tailored bow. Half size 0.15 m; the bow stands 5 mm proud, the ribbon stays inside."""
import sys

import numpy as np
from common import *  # noqa: F403
from shapes import profile, resample, spline, strip

H = 0.15
LID = 0.078                 # lid height
TOP = H - 0.0032            # lid top: the ribbon and bow live in the last millimetres
LO = H - 0.0009             # lid half width (the ribbon runs over it)
BO = H - 0.0030             # base half width
TOPX = -0.045               # lid print centre (x and −z)
RIB = 0.024                 # ribbon width
RX, RZ = 0.082, 0.082       # ribbon centre lines: x of the band over ±Z, z of the band over ±X
D = 3000
INK = Ink(1.0, {'side': (0, 0, 0.6667, 1), 'top': (0.6667, 0, 0.3333, 0.3333)})
PRINT_X = {'+z': -0.034, '-z': 0.034, '+x': 0.034, '-x': -0.034}
FW = 0.2                    # printed field on the sides: 0.2 × 0.3 m, beside the ribbon


def shell(xs, half, r):
    """Rounded vertical edges of a box side: offsets along the face (u) and normal (n), unit normals."""
    c = np.clip(xs, -(half - r), half - r)
    d = np.stack([xs - c, np.full(len(xs), r)], -1)
    d /= np.linalg.norm(d, axis=1, keepdims=True)
    return c, d


def rows(c, d, half, r, straight, arc, face, up):
    """Straight rows (arrays of heights) followed by a quarter round of radius r that turns towards `up`."""
    U, V, N = FACES[face]
    P, Y = [], []
    for y in straight:
        P.append((c + d[:, 0] * r)[:, None] * U + np.broadcast_to(y, c.shape)[:, None] * V + (half - r + d[:, 1] * r)[:, None] * N)
        Y.append(np.broadcast_to(y, c.shape))
    y1 = straight[-1]
    for t in np.linspace(0, np.pi / 2, arc + 1)[1:]:
        y = np.broadcast_to(y1, c.shape) + up * r * np.sin(t)
        P.append((c + d[:, 0] * r * np.cos(t))[:, None] * U + y[:, None] * V + (half - r + d[:, 1] * r * np.cos(t))[:, None] * N)
        Y.append(y)
    return np.stack(P), np.stack(Y)


def print_cuts(face):
    return [PRINT_X[face] - FW / 2, PRINT_X[face] + FW / 2]


def build():
    a = Atlas(2048, 0.42)
    I = {
        'top': a.island('top', 12, 12, 0.3, 0.3, D),
        'baseZ': a.island('baseZ', 934, 12, 0.295, 0.228, D),
        'baseX': a.island('baseX', 934, 718, 0.295, 0.228, D),
        'lidZ': a.island('lidZ', 12, 934, 0.3, LID, D),
        'lidX': a.island('lidX', 12, 1190, 0.3, LID, D),
        'bottom': a.island('bottom', 12, 1446, 0.295, 0.295, 1960),
        'satin': a.island('satin', 616, 1450, 0.34, 0.026, 4000),
        'inner': a.island('inner', 616, 1580, 0.3, 0.05, 1500),
    }
    m = Mesh('mvp')
    y0 = TOP - LID          # lower rim of the lid
    ins = 0.009

    # ink fields: the ribbon sits right of the print on +Z / ±X and left of it on −Z
    def side_ink(face):
        cx = PRINT_X[face]
        f = INK.uv('side', FW, 0.3, inset=0.0015)
        return lambda x, y: f(np.asarray(x) - cx, y)

    # ── base: tray walls and bottom
    for face in ('+z', '-z', '+x', '-x'):
        U, V, N = FACES[face]
        isl = I['baseZ' if face[1] == 'z' else 'baseX']
        r = 0.0016
        xs = np.unique(np.concatenate([bevel_axis(BO, r, 2, np.linspace(-(BO - r), BO - r, 5)), print_cuts(face)]))
        c, d = shell(xs, BO, r)
        P, Y = rows(c, d, BO, r, np.linspace(y0 + 0.012, -H + 0.0003 + r, 6), 2, face, -1)
        X = np.broadcast_to(xs, Y.shape)
        m.add(P.reshape(-1, 3), grid_faces(len(Y), len(xs)), isl.uv(X, Y - (-H + 0.228 / 2)).reshape(-1, 2),
              group='base', ink=side_ink(face)(X, Y).reshape(-1, 2), mat='board', out=N)
    e = BO - 0.0016
    X, Y = np.meshgrid(np.linspace(-e, e, 5), np.linspace(-e, e, 5))
    m.add(np.stack([X, np.full_like(X, -H + 0.0003), -Y], -1).reshape(-1, 3), grid_faces(5, 5), I['bottom'].uv(X, Y).reshape(-1, 2), group='bot', mat='board', out=(0, -1, 0))

    # ── lid: skirt with a thumb notch on ±X, rounded wrapped edges, underside of the rim
    r = 0.0018
    n_hw, n_h = 0.021, 0.0125
    for face in ('+z', '-z', '+x', '-x'):
        U, V, N = FACES[face]
        isl = I['lidZ' if face[1] == 'z' else 'lidX']
        notch = face[1] == 'x'
        cx = 0.016 if face == '+x' else -0.016
        xs = np.unique(np.concatenate([bevel_axis(LO, r, 3, np.linspace(-(LO - r), LO - r, 5)), print_cuts(face)]))
        if notch:
            t = np.linspace(-1, 1, 17)
            xs = np.unique(np.round(np.concatenate([xs, cx + n_hw * np.sin(t * np.pi / 2)]), 9))
        low = np.full(len(xs), y0)
        if notch:
            q = np.clip(np.abs(xs - cx) / n_hw, 0, 1)
            low = y0 + n_h * np.sqrt(np.maximum(0, 1 - q ** 2.6))
        c, d = shell(xs, LO, r)
        P, Y = rows(c, d, LO, r, [low + (TOP - r - low) * k for k in np.linspace(0, 1, 6)], 3, face, 1)
        X = np.broadcast_to(xs, Y.shape)
        uvY = Y - (TOP - LID / 2)
        m.add(P.reshape(-1, 3), grid_faces(len(Y), len(xs)), isl.uv(X, uvY).reshape(-1, 2), group='lid',
              ink=side_ink(face)(X, Y).reshape(-1, 2), mat='board', out=N)
        # rim: 1.9 mm board edge, then the inside of the skirt
        E = [P[0], P[0] - N * 0.0004 * 0 - N * 0.0016]
        Pi = np.stack([E[0], E[1], E[1] + V * 0.012])
        lx = np.broadcast_to(xs, (3, len(xs)))
        ly = np.array([[-0.02], [-0.0184], [0.0]]) + np.zeros_like(lx)
        m.add(Pi[:2].reshape(-1, 3), grid_faces(2, len(xs)), I['inner'].uv(lx[:2], ly[:2]).reshape(-1, 2), group='rim' + face, mat='board', out=(0, -1, 0))
        m.add(Pi[1:].reshape(-1, 3), grid_faces(2, len(xs)), I['inner'].uv(lx[1:], ly[1:]).reshape(-1, 2), group='rin' + face, mat='board', out=-N)
    # top sheet
    xs = np.unique(np.round(np.concatenate([[-(LO - r), LO - r, 0.05], TOPX + np.array([-0.05, 0.05])]), 9))
    X, Y = np.meshgrid(xs, xs)
    ti = INK.uv('top', 0.1, 0.1, inset=0.001)
    m.add(np.stack([X, np.full_like(X, TOP), -Y], -1).reshape(-1, 3), grid_faces(len(xs), len(xs)), I['top'].uv(X, Y).reshape(-1, 2), group='lid',
          ink=ti(X - TOPX, Y - TOPX).reshape(-1, 2), mat='board', out=(0, 1, 0))

    ribbon(m, I['satin'])
    # keep the printed sides facing: ink regions only on the outer faces
    paint(a, I)
    return a, m.build()


def ribbon(m, isl):
    th = 0.0006
    off = 0.0005

    def loop(axis, c):
        """Closed band around the box in the plane ⟂ axis: over the lid step and pulled tight at the corners."""
        a, b = LO + off, TOP + off
        lo = -H + 0.0006
        y0 = TOP - LID
        w = BO + off
        pts = profile([(0, b), (a, b, 0.003), (a, y0 - 0.001, 0.002), (w + 0.0002, y0 - 0.014, 0.01), (w, lo, 0.003), (0, lo)], seg=4)
        half = np.concatenate([pts, (pts * [-1, 1])[::-1][1:]])
        P = np.zeros((len(half), 3))
        if axis == 'x':
            P[:, 0] = c; P[:, 2] = half[:, 0]; side = (1.0, 0, 0)
        else:
            P[:, 2] = c; P[:, 0] = half[:, 0]; side = (0, 0, 1.0)
        P[:, 1] = half[:, 1]
        # subdivide the long runs so the satin can sag a hair
        out = [P[0]]
        for p, q in zip(P[:-1], P[1:]):
            n = max(1, int(np.linalg.norm(q - p) / 0.03))
            for t in np.linspace(0, 1, n + 1)[1:]:
                out.append(p + (q - p) * t)
        P = np.array(out)
        s = np.asarray(side)
        t = np.gradient(P, axis=0)
        n = np.cross(s, t)
        ctr = (n * P * [1 - s[0], 1, 1 - s[2]]).sum()
        strip(m, P, s * (1 if ctr > 0 else -1), RIB, th, isl, f'rib{axis}', mat='satin', cuts=4, crown=0.00025, both=True, ends=False)
    loop('x', RX)
    loop('z', RZ)

    # ── bow: two flat loops and two tails, tied on the crossing, lying in the lid's plane
    cx, cz, y = RX, RZ, TOP + 0.0011
    rng_ = rng(5)

    def lp(ang, L, hgt, w, name, lift=0.0, sq=1.0):
        """One loop: out along `ang`, folded back over itself (an elongated teardrop in side view)."""
        d = np.array([np.cos(ang), 0, -np.sin(ang)]); s = np.array([np.sin(ang), 0, np.cos(ang)])
        q = [(0.001, 0.0022), (L * 0.25, 0.0009), (L * 0.6, 0.0004), (L * 0.88, 0.0006), (L, hgt * 0.42), (L * 0.9, hgt * 0.86), (L * 0.6, hgt * 1.0), (L * 0.28, hgt * 0.8), (0.002, 0.0036)]
        P = spline([d * u + np.array([0, v + lift, 0]) for u, v in q], 34) + [cx, y, cz]
        u = np.linalg.norm((P - [cx, y, cz])[:, [0, 2]], axis=1) / L
        width = w * (0.42 + 0.58 * smooth(0.0, 0.42, u))
        strip(m, P, s, width, th, isl, name, mat='satin', cuts=6, crown=0.0011 * (1), both=True)

    def tail(ang, L, name, bend):
        d = np.array([np.cos(ang), 0, -np.sin(ang)]); s0 = np.array([np.sin(ang), 0, np.cos(ang)])
        t = np.linspace(0, 1, 18)
        off = bend * np.sin(t * np.pi * 0.8)
        P = np.array([cx, y, cz]) + d * (0.004 + L * t)[:, None] + s0 * off[:, None] + np.stack([0 * t, 0.0016 * (1 - t) ** 2 + 0.0008 * np.sin(t * 7) ** 2, 0 * t], -1)
        tg = np.gradient(P, axis=0); tg /= np.linalg.norm(tg, axis=1, keepdims=True)
        s = np.cross(tg, [0, 1.0, 0]); s /= np.linalg.norm(s, axis=1, keepdims=True)
        w = RIB * 0.92 * (0.45 + 0.55 * smooth(0, 0.3, t))
        k = len(m.parts)
        strip(m, P, -s, w, th, isl, name, mat='satin', cuts=8, crown=0.0004, both=True)
        # swallow-tail cut: push the middle of the end inwards
        for p in m.parts[k:]:
            v = p['v'] - np.array([cx, y, cz])
            u = v @ d; q = v @ s0 - bend * np.sin(0.8 * np.pi)
            e = smooth(L * 0.72, L + 0.004, u)
            p['v'] = p['v'] - np.outer(e * 0.011 * (1 - np.minimum(1, np.abs(q) / (RIB * 0.46))), d)
    base = np.radians(135)           # towards the free corner of the lid
    tail(base + 1.02, 0.078, 'tl', -0.006)
    tail(base - 1.02, 0.074, 'tr', 0.007)
    lp(base + np.radians(90) - 0.16 + 0.0, 0.054, 0.0068, RIB * 1.0, 'l1')
    lp(base - np.radians(90) + 0.16, 0.052, 0.0068, RIB * 1.0, 'l2')
    # knot
    d = np.array([np.cos(base + np.pi / 2), 0, -np.sin(base + np.pi / 2)]); s = np.array([np.cos(base), 0, -np.sin(base)])
    q = [(-0.0066, 0.0002), (-0.0074, 0.0024), (-0.005, 0.0058), (0, 0.0066), (0.005, 0.0058), (0.0074, 0.0024), (0.0066, 0.0002)]
    P = spline([d * u + np.array([0, v, 0]) for u, v in q], 16) + [cx, y, cz]
    n = np.cross(s, np.gradient(P, axis=0))
    strip(m, P, s * (1 if n[8, 1] > 0 else -1), 0.015, 0.0007, isl, 'knot', mat='satin', cuts=6, crown=0.0009, both=True)


def wear(i, mask):
    i.met = np.maximum(i.met, sat(mask))


def paint(a, I):
    coral = srgb('#f4745a'); deep = srgb('#d9553f'); pale = srgb('#f6cbb9')
    for k, nm in enumerate(('top', 'baseZ', 'baseX', 'lidZ', 'lidX')):
        i = I[nm]
        cl = i.n(6, 4, seed=3 + k); fib = i.n((900, 260, 1), 2, seed=5)
        lin = i.n((420, 420, 1), 3, seed=11)
        i.alb = mix(coral, coral * 0.93, smooth(-0.5, 0.6, cl)) * (1 + 0.035 * fib + 0.03 * lin)[..., None]
        i.rgh = 0.44 + 0.05 * lin + 0.05 * smooth(-0.2, 0.6, cl)
        i.hgt = 0.000012 * lin + 0.000008 * fib
        # corner wear: the wrap scuffs through to the white core
        hw, hh = i.w / 2, i.h / 2
        ex = hw - np.abs(i.X); ey = hh - np.abs(i.Y)
        e = np.minimum(ex, ey) if nm == 'top' else (np.minimum(ex, hh - i.Y) if nm.startswith('lid') else np.minimum(ex, i.Y + hh))
        corner = smooth(0.03, 0.0, np.hypot(np.maximum(0, 0.03 - ex), np.maximum(0, 0.03 - ey)) * -1 + 0.03)
        nz = i.n(420, 3, seed=21 + k); big = i.n(24, 3, seed=31 + k)
        w = smooth(0.0011, 0.0004, e + 0.0009 * nz + 0.0011 * (0.25 - big))
        i.paint(w * 0.85, pale, rough=0.75)
        wear(i, w)
        rub = smooth(0.006, 0.0015, e) * smooth(-0.1, 0.6, big)
        i.paint(rub * 0.22, deep, rough=0.36)
        # hairline scuffs
        s = fibres(*i.shape, 26, (30, 260), (0.6, 1.1), 50 + k, curve=0.004, signed=False)
        i.rgh = i.rgh + 0.12 * s
        i.alb = mix(i.alb, coral * 1.12, 0.22 * s)
        # paper wrap seam near the edge of the base
        if nm.startswith('base'):
            ln = i.cov(np.abs(i.X - (hw - 0.0125)) - 0.00018)
            i.hgt = i.hgt - 0.00004 * ln + 0.00005 * smooth(-0.0002, 0.0002, i.X - (hw - 0.0125))
            i.paint(ln * 0.3, deep)
            # contact shadow of the lid is baked; add the darker, unfaded paper under it
            i.alb = mix(i.alb, i.alb * 0.92, smooth(hh - 0.013, hh - 0.010, i.Y))
        if nm.startswith('lid'):
            # turned-in paper edge along the rim
            r = i.cov(np.abs(i.Y + hh - 0.0012) - 0.00015)
            i.hgt = i.hgt - 0.00003 * r
    b = I['bottom']
    b.alb = mix(srgb('#e9e2d4'), srgb('#d8ceba'), smooth(-0.4, 0.5, b.n(9, 4, seed=71))) * (1 + 0.04 * b.n(500, 2, seed=72))[..., None]
    rim = smooth(0.0135, 0.0125, np.minimum(b.w / 2 - np.abs(b.X), b.h / 2 - np.abs(b.Y)) + 0.0006 * b.n(60, 3, seed=73))
    b.paint(rim, coral * 0.92); b.rgh = 0.7 - 0.2 * rim; b.hgt = 0.0001 * rim
    n = I['inner']
    n.alb = mix(srgb('#efe9dd'), srgb('#d9cfbe'), smooth(-0.4, 0.5, n.n(30, 3, seed=75)))
    n.rgh = np.full(n.shape, 0.78, np.float32)
    s = I['satin']
    teal = srgb('#2fa195')
    fold = s.n((22, 60, 1), 3, seed=81)
    s.alb = teal * (1 + 0.10 * fold + 0.04 * s.n((60, 1500, 1), 2, seed=82))[..., None]
    hem = smooth(0.0016, 0.0010, s.h * 0.49 - np.abs(s.Y))
    s.alb = mix(s.alb, srgb('#1f7f75'), 0.55 * hem)
    s.rgh = 0.3 + 0.06 * fold + 0.12 * hem
    s.hgt = 0.00012 * fold + 0.0001 * hem + 0.00006 * s.n((60, 300, 1), 2, seed=83)


def main():
    a, m = build()
    save_mesh('mvp', m, {'ink': INK.info()})
    ao = bake_ao(m, 1024, distance=0.03, samples=96, apart=('satin',))
    r = raster(m, 1024)
    ao = denoise(fill_empty(ao, r['idx']), 1.5, 0.2)
    ao = cv2.resize(ao, (2048, 2048), interpolation=cv2.INTER_CUBIC)
    ao[a.islands['satin'].sl] = 0.92
    save_maps('mvp', a, sat(ao))
    return m


if __name__ == '__main__':
    m = main()
    if '--preview' in sys.argv:
        preview('mvp', m, [dict(eye=(0.35, 0.34, 0.55))])
