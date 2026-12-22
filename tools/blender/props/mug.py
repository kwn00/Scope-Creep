"""Stoneware office mug: wheel-thrown body with a dipped teal foot, speckled cream glaze that breaks to
brown on the rim, pulled handle, raw clay foot ring, coffee with crema. Radius 0.05, half height 0.06."""
import sys

import numpy as np
from common import *  # noqa: F403
from shapes import frames, lathe, profile, spline, tube

RO, HH = 0.05, 0.06
C = TAU * RO
D = 2048 / C / 1.0
INK = Ink(2.0, {'wrap': (0, 0, 1, 1)})
HANDLE = [(0.0470, 0.0335), (0.0530, 0.0350), (0.0645, 0.0355), (0.0765, 0.0290), (0.0815, 0.0140), (0.0795, -0.0030), (0.0715, -0.0180), (0.0605, -0.0275), (0.0520, -0.0322), (0.0470, -0.0345)]
PH = C / 2                 # print height covered by the canvas (metres)


def build():
    a = Atlas(2048, 0.25)
    dn = (2048 - 8) / C
    I = {
        'out': a.island('out', 4, 4, C, 0.128, dn, pad=4),
        'in': a.island('in', 4, 846, 0.27, 0.118, 4300, pad=6),
        'foot': a.island('foot', 1180, 846, 0.108, 0.108, 4300, pad=6),
        'coffee': a.island('coffee', 4, 1370, 0.094, 0.094, 6000, pad=6),
        'handle': a.island('handle', 600, 1370, 0.17, 0.062, 6000, pad=6),
    }
    m = Mesh('mug')
    seg = 72
    # outer wall from the foot to the inner lip
    pr = profile([(0.0445, -HH + 0.0030), (0.0478, -HH + 0.0048, 0.002), (RO, -HH + 0.013, 0.012), (RO, 0.0, 0.05), (0.0492, HH - 0.006, 0.02), (0.0482, HH, 0.0019), (0.0456, HH - 0.0002, 0.0014), (0.0450, HH - 0.008)], seg=8)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
    def uvo(t, q):
        y = np.interp(q, s, pr[:, 1])
        r = np.interp(q, s, pr[:, 0])
        # world height on the wall; the lip continues upwards by arc length
        return (t - 0.5) * C, np.minimum(q - s[-1] + 0.0635, 0.0635)
    part, L = lathe(m, pr, seg, I['out'], uvo, 'body', a0=np.pi, a1=np.pi + TAU, mat='glaze', flip=False,
                    ink=lambda t, q: np.stack([np.clip(t, 0.0004, 0.9996), np.clip(0.5 - np.interp(q, s, pr[:, 1]) / PH, 0.002, 0.998)], -1))
    out_radial(part, 1)
    # inside
    pi = profile([(0.0450, HH - 0.008), (0.0447, 0.0, 0.03), (0.0440, -HH + 0.016, 0.012), (0.030, -HH + 0.0075, 0.02), (0.0, -HH + 0.007)], seg=5)
    cof = 0.0385                                    # coffee level
    k = pi[:, 1] > cof - 0.004                       # hidden below the coffee
    pi = np.concatenate([pi[k], [[0.0447, cof - 0.004]]])
    part, _ = lathe(m, pi, seg, I['in'], lambda t, q: ((t - 0.5) * 0.262, 0.056 - q), 'body', a0=np.pi, a1=np.pi + TAU, mat='glaze', flip=False)
    out_radial(part, -1)
    # coffee with a meniscus
    pc = np.array([[0.0, cof], [0.015, cof], [0.03, cof], [0.0405, cof + 0.0001], [0.0436, cof + 0.0005], [0.0449, cof + 0.0016]])
    part, _ = lathe(m, pc, 48, I['coffee'], lambda t, q: (0 * t, 0 * t), 'coffee', mat='coffee', flip=False)
    v = part['v']; part['uv'] = I['coffee'].uv(v[:, 0], -v[:, 2]); up(part, 1)
    # foot ring (raw clay) and recessed base
    pf = profile([(0.0, -HH + 0.0035), (0.034, -HH + 0.0035, 0.001), (0.0352, -HH, 0.0008), (0.0405, -HH, 0.0012), (0.0425, -HH + 0.0026, 0.0008), (0.0447, -HH + 0.0031)], seg=3)
    part, _ = lathe(m, pf, 56, I['foot'], lambda t, q: (0 * t, 0 * t), 'foot', mat='clay', flip=False)
    v = part['v']; part['uv'] = I['foot'].uv(v[:, 0], v[:, 2]); up(part, -1)
    handle(m, I['handle'])
    paint(I, spline([(x, y, 0.0) for x, y in HANDLE], 200))
    return a, m.build()


def out_radial(part, sg):
    f, v = part['f'], part['v']
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]); c = v[f].mean(1); c[:, 1] = 0
    if float((n * c).sum()) * sg < 0:
        part['f'] = f[:, ::-1]


def up(part, sg):
    f, v = part['f'], part['v']
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    if n[:, 1].sum() * sg < 0:
        part['f'] = f[:, ::-1]


def handle(m, isl):
    """Pulled strap handle: leaves the wall, thins, curls back in; the ends flare into the body."""
    pts = HANDLE
    P = spline([(x, y, 0.0) for x, y in pts], 44)
    t = np.linspace(0, 1, len(P))
    fl = np.exp(-(t / 0.055) ** 2) + np.exp(-((1 - t) / 0.055) ** 2)
    ra = 0.0082 - 0.0014 * np.sin(np.pi * t) + 0.0062 * fl         # across (z)
    rb = 0.0042 - 0.0004 * np.sin(np.pi * t) + 0.0040 * fl         # thickness
    k = len(m.parts)
    L = [0]
    ring = tube(m, P, (0, 0, 1.0), ra, rb, isl, lambda T, S: (S - 0.069, ((T + 0.25) % 1.0 - 0.5) * 0.058), 'handle', seg=24, mat='glaze', power=2.25)
    # uv seam: T wraps once inside the island → keep it monotonic
    p = m.parts[k]
    n = 25
    T = np.linspace(0, 1, n)[None].repeat(len(P), 0)
    S = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])[:, None].repeat(n, 1)
    p['uv'] = isl.uv(S - 0.069, (T - 0.5) * 0.058).reshape(-1, 2)
    # shading normals melt into the wall at both ends
    m_ = p['v']; f = p['f']
    N = weld_normals(m_, f)
    rad = m_ * [1, 0, 1]; rad /= np.linalg.norm(rad, axis=1, keepdims=True)
    d = np.hypot(m_[:, 0], m_[:, 2]) - RO
    w = smooth(0.0042, 0.0002, d)[:, None]
    N = N * (1 - w) + rad * w
    p['n'] = N / np.linalg.norm(N, axis=1, keepdims=True)
    # the ends stay inside the 5 mm wall: drop what is buried, never let it reach the inner surface
    r = np.hypot(m_[:, 0], m_[:, 2])
    p['f'] = f[(r[f] > 0.0482).any(1)]
    k = np.maximum(1, 0.0466 / np.maximum(r, 1e-6))
    p['v'] = m_ * np.stack([k, np.ones_like(k), k], -1)


def glaze(i, h, P, seed):
    """Cream reactive glaze; h = height of every texel above the table side (metres)."""
    cream = srgb('#efe6d3')
    cl = fbm(P, 26, 4, seed=seed)
    c = mix(cream, srgb('#e2d3b6'), smooth(-0.2, 0.7, cl))
    # iron speckle: three sizes, some bleeding
    for fr, th, col, k in ((520, 0.17, '#5d4028', 0.75), (260, 0.13, '#4a3120', 0.85), (1100, 0.22, '#8a6a48', 0.55)):
        w, _, idv = worley(P, fr, seed=seed + int(fr))
        on = idv > (0.62 if fr < 1000 else 0.5)
        sp = smooth(th, th * 0.35, w + 0.10 * (idv - 0.8)) * on
        c = mix(c, srgb(col), k * sp)
        halo = smooth(th * 2.6, th, w) * on
        c = mix(c, srgb('#c9a878'), 0.28 * halo)
    i.alb = c
    i.rgh = 0.16 + 0.05 * smooth(-0.3, 0.6, cl)
    i.hgt = 0.00006 * fbm(P, 55, 3, seed=seed + 3) + 0.00003 * fbm(P, 240, 2, seed=seed + 4)
    pin, _, idv = worley(P, 380, seed=seed + 9)
    ph = smooth(0.10, 0.03, pin) * (idv > 0.86)
    i.hgt = i.hgt - 0.00010 * ph; i.paint(ph * 0.5, '#6a4b30', rough=0.4)


def paint(I, hp):
    i = I['out']
    th = i.X / RO
    P = np.stack([RO * np.sin(th), i.Y, RO * np.cos(th)], -1)
    y = np.minimum(i.Y, HH)                         # world height on the wall
    glaze(i, y, P, 1)
    # throwing rings
    i.hgt = i.hgt + 0.000062 * (1 + 0.8 * fbm(P * [0.15, 1, 0.15], 60, 2, seed=25)) * np.sin(y * 1380 + 2.6 * fbm(P * [0.3, 1, 0.3], 26, 2, seed=20)) * smooth(-0.055, -0.03, y)
    # dipped teal glaze on the lower part with a run-out edge and drips
    drip = 0.0024 * fbm(P * [1, 0, 1], 30, 3, seed=21) + 0.0050 * smooth(0.35, 0.75, fbm(P * [1, 0, 1], 46, 1, seed=22))
    e = -0.0245 - drip - y                          # > 0 inside the teal
    teal = mix(srgb('#1f7f77'), srgb('#0f4f52'), smooth(-0.3, 0.6, fbm(P, 34, 4, seed=23)))
    teal = mix(teal, srgb('#4fb0a0'), 0.5 * smooth(0.25, 0.75, fbm(P, 90, 4, seed=24)))
    k = smooth(-0.0002, 0.0002, e)
    band = np.exp(-((e - 0.0006) / 0.0013) ** 2)
    i.paint(k, teal, rough=0.13)
    i.paint(band * 0.75, '#6b4a2a', rough=0.2)      # overlap breaks brown
    i.hgt = i.hgt + 0.00028 * smooth(-0.0006, 0.0010, e) * smooth(0.02, 0.0, e) + 0.00012 * k
    # rim: glaze thins and breaks
    q = smooth(0.0575, 0.0602, i.Y + 0.0011 * fbm(P, 70, 3, seed=25))
    i.paint(q * 0.8, '#8a5d34', rough=0.24)
    i.paint(smooth(0.0535, 0.0575, i.Y) * (1 - q) * 0.35, '#c79a63')
    # raw clay below the glaze line
    cl = -0.0548 + 0.0007 * fbm(P * [1, 0, 1], 60, 3, seed=26)
    raw = smooth(cl + 0.0002, cl - 0.0002, y)
    clay(i, P, raw)
    i.hgt = i.hgt - 0.00030 * raw
    # tea stain runs from the lip
    st = smooth(0.80, 0.98, fbm(P * [1, 0.05, 1], (70, 70, 70), 2, seed=27) * 0.5 + 0.5) * smooth(0.01, 0.055, y)
    i.paint(st * 0.12, '#7a4f2c')

    n = I['in']
    th = n.X / 0.0417
    P = np.stack([0.044 * np.sin(th), n.Y, 0.044 * np.cos(th)], -1)
    glaze(n, n.Y, P, 40)
    n.paint(smooth(0.0465, 0.0425, n.Y + 0.0012 * fbm(P, 60, 3, seed=41)) * 0.55, '#8b5c33', rough=0.3)       # coffee tide marks
    n.paint(np.exp(-((n.Y - 0.0482) / 0.0006) ** 2) * smooth(-0.2, 0.4, fbm(P, 40, 3, seed=42)) * 0.35, '#8b5c33')

    h = I['handle']
    P = np.stack([h.X, h.Y, 0.02 * np.sin(h.Y * 100)], -1)
    glaze(h, h.Y, P, 60)
    h.hgt = h.hgt + 0.00012 * np.sin(h.Y * 900 + 1.5 * fbm(P, 20, 2, seed=61))
    # the lower end went into the teal with the body
    hs = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(hp, axis=0), axis=1))])
    hy = np.interp(h.X + 0.069, hs, hp[:, 1])
    e = -0.0262 - hy - 0.0016 * h.n(40, 3, seed=63) + 0.0012 * np.sin(TAU * h.Y / 0.058)
    e = np.where(h.X > 0, e, -1)
    h.paint(smooth(-0.0002, 0.0002, e), mix(srgb('#1f7f77'), srgb('#0f4f52'), smooth(-0.3, 0.6, h.n(34, 4, seed=64))), rough=0.13)
    h.paint(np.exp(-((e - 0.0006) / 0.0013) ** 2) * 0.75, '#6b4a2a', rough=0.2)
    ed = smooth(0.35, 0.9, np.abs(np.cos(TAU * h.Y / 0.058))) * (e < 0)
    h.paint(ed * smooth(-0.1, 0.5, h.n(50, 3, seed=62)) * 0.22, '#a57a4a')

    f = I['foot']
    P = np.stack([f.X, f.Y, np.zeros_like(f.X)], -1)
    clay(f, P, np.ones(f.shape, np.float32))
    r = np.hypot(f.X, f.Y)
    f.hgt = f.hgt + 0.00008 * np.sin(r * 2600)
    f.paint(smooth(0.0335, 0.0325, r + 0.0008 * f.n(60, 3, seed=71)), '#d9cbb0', rough=0.24)
    st = np.maximum(f.cov(np.abs(np.hypot(f.X, f.Y) - 0.0125) - 0.0005), np.maximum(f.text('P&P', 0, 0.0014, 0.0088, 'Inter-Black'), f.text('STONEWARE', 0, -0.0052, 0.0024, 'Inter-Bold', tracking=0.08)))
    f.hgt = f.hgt - 0.0004 * blur(st, 1.2); f.paint(st * 0.7, '#6d4a2d')
    f.paint(smooth(0.0402, 0.0385, r) * smooth(0.0350, 0.0365, r) * 0.35, '#7d6a55', rough=0.8)

    c = I['coffee']
    r = np.hypot(c.X, c.Y)
    P = np.stack([c.X, c.Y, np.zeros_like(c.X)], -1)
    sw = np.arctan2(c.Y, c.X) * 0.6 + r * 60
    w = np.stack([np.cos(sw), np.sin(sw), 0 * sw], -1) * 0.004
    foam = smooth(0.05, 0.6, fbm(P + w, 90, 5, seed=81) + 1.5 * smooth(0.024, 0.044, r) - 0.62)
    c.alb = mix(srgb('#2a130a'), srgb('#a8703c'), foam * 0.85)
    b, _, idv = worley(P, 620, seed=82)
    bb = smooth(0.42, 0.30, b) * (idv > 0.45) * foam
    ringb = np.exp(-((b - 0.36) / 0.07) ** 2) * (idv > 0.45) * foam
    c.alb = mix(c.alb, srgb('#c99a5f'), 0.5 * ringb); c.alb = mix(c.alb, srgb('#7a4722'), 0.35 * bb)
    c.rgh = 0.07 + 0.38 * foam
    c.hgt = 0.00010 * bb + 0.00005 * foam
    c.paint(smooth(0.0425, 0.0440, r) * 0.5, '#5a2f14')


def clay(i, P, k):
    g = fbm(P, 900, 3, seed=90); cl = fbm(P, 40, 3, seed=91)
    col = mix(srgb('#c9a57c'), srgb('#b08a60'), smooth(-0.4, 0.5, cl)) * (1 + 0.12 * g)[..., None]
    w, _, idv = worley(P, 900, seed=92)
    col = mix(col, srgb('#5b3d26'), 0.6 * smooth(0.25, 0.1, w) * (idv > 0.7))
    i.paint(k, col, rough=0.88)
    i.hgt = i.hgt * (1 - k) + k * (i.hgt + 0.00004 * g)


def main():
    a, m = build()
    save_mesh('mug', m, {'ink': INK.info()})
    ao = bake_ao(m, 1024, distance=0.03, samples=96)
    r = raster(m, 1024)
    ao = denoise(fill_empty(ao, r['idx']), 1.5, 0.2)
    ao = cv2.resize(ao, (2048, 2048), interpolation=cv2.INTER_CUBIC)
    hd = a.islands['handle'].sl                      # texels inside the wall bleed out as a black line at the joint
    ao[hd] = np.maximum(ao[hd], 0.42)
    save_maps('mug', a, sat(ao))
    return m


if __name__ == '__main__':
    main()
