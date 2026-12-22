"""Traffic cone: rotationally moulded PVC on a recycled rubber base, two retro-reflective sleeves, scuffed.
Collider: cylinder radius 0.13, half height 0.2."""
import numpy as np
from common import *  # noqa: F403
from mug import out_radial
from shapes import lathe, profile

HH = 0.2
BY = -HH + 0.026                       # top of the base plate
RB, RT = 0.0905, 0.0185                # cone radii at the base and the top
YT = HH
BANDS = [(0.020, 0.092), (-0.082, -0.040)]


def rad(y):
    return RB + (RT - RB) * (y - BY) / (YT - BY)


def build():
    a = Atlas(2048, 0.5)
    L = np.hypot(YT - BY, RB - RT)
    # the wall is unwrapped as a rectangle 0.5 m wide × its length: density varies with the radius
    I = {'wall': a.island('wall', 4, 4, 0.5, L + 0.03, 4080, 2900, pad=4),
         'base': a.island('base', 6, 1232, 0.262, 0.262, 3050, pad=5),
         'in': a.island('in', 830, 1232, 0.2, 0.1, 2000, pad=5)}
    m = Mesh('cone')
    seg = 72
    def up_(q):
        return q - (L + 0.03) / 2 + 0.004
    pr = profile([(RB + 0.0165, BY - 0.0004), (RB + 0.0035, BY + 0.0012, 0.006), (rad(BY + 0.012), BY + 0.012, 0.010), (rad(YT - 0.010), YT - 0.010, 0.006), (RT + 0.0024, YT - 0.0062, 0.0016), (RT + 0.0022, YT, 0.0018), (RT - 0.0016, YT, 0.0012), (RT - 0.0030, YT - 0.010)], seg=6)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
    part, tot = lathe(m, pr, seg, I['wall'], lambda t, q: ((t - 0.5) * 0.5, up_(q)), 'wall', mat='pvc', flip=False)
    out_radial(part, 1)
    # hollow top: a dark tube
    part, _ = lathe(m, np.array([[RT - 0.0030, YT - 0.010], [RT + 0.004, YT - 0.055], [0.0, YT - 0.060]]), 32, I['in'], lambda t, q: ((t - 0.5) * 0.16, 0.03 - q), 'in', mat='pvc', flip=False)
    out_radial(part, -1)
    # reflective sleeves: thin film with a real edge
    for k, (y0, y1) in enumerate(BANDS):
        e = 0.0007
        ys = np.array([y0, y0 + 0.0004, y1 - 0.0004, y1])
        of = np.array([-0.0002, e, e, -0.0002])
        pb = np.stack([rad(ys) + of, ys], -1)
        part, _ = lathe(m, pb, seg, I['wall'], lambda t, q: ((t - 0.5) * 0.5, 0 * q), f'band{k}', mat='band', flip=False)
        t = np.linspace(0, 1, seg + 1)
        T, Yv = np.meshgrid(t, ys)
        part['uv'] = I['wall'].uv((T - 0.5) * 0.5, up_(arc(pr, s, Yv))).reshape(-1, 2)
        out_radial(part, 1)
    # base plate: round with moulded grip lugs
    R = 0.13
    pb = profile([(RB + 0.004, BY - 0.0002), (0.112, BY - 0.0002, 0.003), (0.1165, BY - 0.0045, 0.003), (R - 0.0040, BY - 0.0060, 0.004), (R, BY - 0.0115, 0.004), (R, -HH + 0.003, 0.0025), (R - 0.0030, -HH, 0.002), (0.0, -HH)], seg=4)
    part, _ = lathe(m, pb, 96, I['base'], lambda t, q: (0 * t, 0 * t), 'base', mat='rubber', flip=False)
    v = part['v']
    # twelve shallow notches in the rim
    th = np.arctan2(v[:, 0], v[:, 2]); r = np.hypot(v[:, 0], v[:, 2])
    notch = smooth(0.55, 0.9, np.cos(th * 12)) * smooth(0.118, 0.129, r) * smooth(-HH + 0.001, -HH + 0.006, v[:, 1])
    k = 1 - 0.022 * notch
    part['v'] = v * np.stack([k, np.ones_like(k), k], -1)
    v = part['v']; r = np.hypot(v[:, 0], v[:, 2])
    # planar from above; the vertical rim is stretched outwards a little so it keeps texels
    k = 1 + np.clip((BY - 0.0060 - v[:, 1]) * 0.35, 0, 0.0065) / np.maximum(r, 1e-6) * (r > 0.1)
    part['uv'] = I['base'].uv(v[:, 0] * k * (0.1305 / 0.1345), -v[:, 2] * k * (0.1305 / 0.1345))
    out_radial(part, 1)
    paint(I, pr, s, up_)
    return a, m.build(), I


def honeycomb(u, v):
    """1 inside the cells, 0 on the weld lines; one cell per unit of u."""
    h = np.sqrt(3)
    a = np.stack([(u + 0.5) % 1 - 0.5, (v + h / 2) % h - h / 2], -1); b = np.stack([u % 1 - 0.5, v % h - h / 2], -1)
    p = np.abs(np.where(((a ** 2).sum(-1) < (b ** 2).sum(-1))[..., None], a, b))
    return smooth(0.055, 0.085, 0.5 - np.maximum(p[..., 0], p[..., 0] * 0.5 + p[..., 1] * h / 2))


def arc(pr, s, y):
    i = np.argsort(pr[:-3, 1]); return np.interp(y, pr[:-3, 1][i], s[:-3][i])


def paint(I, pr, s, up_):
    w = I['wall']
    q = w.Y + (w.h) / 2 - 0.004                       # arc length from the skirt
    y = np.interp(q, s, pr[:, 1]); r = np.interp(q, s, pr[:, 0])
    th = w.X / 0.5 * TAU
    P = np.stack([r * np.sin(th), y, r * np.cos(th)], -1)
    org, deep, sun = srgb('#ff5a14'), srgb('#d63c06'), srgb('#ff8a4a')
    cl = fbm(P, 11, 4, seed=1)
    w.alb = mix(org, sun, 0.55 * smooth(-0.2, 0.6, cl) * smooth(-0.1, 0.2, y) + 0.12)
    w.rgh = 0.40 + 0.06 * cl
    w.hgt = 0.00006 * fbm(P, 40, 3, seed=2) + 0.00002 * fbm(P, 260, 2, seed=3)
    # mould line and flow marks
    w.hgt = w.hgt + 0.00025 * np.exp(-((np.abs(np.abs(w.X) - 0.125) * r / 0.08) / 0.0006) ** 2)
    # scuffs: road contact low down, stacking rings, long scrapes
    low = smooth(0.02, -0.16, y)
    sc = fibres(*w.shape, 420, (10, 220), (0.6, 2.2), 4, angle=0.0, spread=0.7, curve=0.003, signed=False)
    sc = sc * smooth(0.15, 0.65, fbm(P, 9, 3, seed=5) + 0.35 * low + 0.1)
    w.paint(sc * 0.55, mix(srgb('#ffd0ae'), srgb('#4a2a1c'), smooth(-0.1, 0.1, fbm(P, 24, 2, seed=6))), rough=0.7)
    w.hgt = w.hgt - 0.00005 * sc
    st = np.exp(-((y - 0.128) / 0.0018) ** 2) + np.exp(-((y - 0.119) / 0.0012) ** 2)
    w.paint(st * smooth(-0.3, 0.4, fbm(P, 24, 4, seed=7)) * 0.45, '#5c2a14', rough=0.65)
    gr = smooth(0.0, 0.8, fbm(P, 15, 5, seed=8) + 0.55 * low)
    w.paint(gr * 0.40, '#6d4a35', rough=0.62)
    w.paint(smooth(BY + 0.014, BY + 0.002, y) * 0.55, '#3b2a22', rough=0.75)
    # bands
    for (y0, y1) in BANDS:
        b = smooth(y0 - 0.0003, y0 + 0.0001, y) * smooth(y1 + 0.0003, y1 - 0.0001, y)
        # high-intensity prismatic film: honeycomb cells welded to the backing (52 around, whole cells at the seam)
        cell = honeycomb(w.X / 0.5 * 52, (q - 0.05) / (TAU * rad((y0 + y1) / 2)) * 52)
        col = mix(srgb('#b4babd'), srgb('#eef1f1'), cell) * (1 + 0.04 * fbm(P, 30, 3, seed=10))[..., None]
        w.paint(b, col, rough=0.24)
        w.hgt = np.where(b > 0.5, 0.00006 * cell + 0.00004 * fbm(P, 60, 2, seed=11), w.hgt)
        # worn print side: dirt settles on the lower edge, tears show the orange
        d = smooth(-0.1, 0.7, fbm(P, 26, 5, seed=12) + 0.4 * smooth(y0 + 0.02, y0, y))
        w.paint(b * d * 0.42, '#77706a', rough=0.5)
        tear = smooth(0.0022, 0.0012, np.minimum(y - y0, y1 - y) + 0.0022 * fbm(P, 90, 3, seed=13) + 0.0018) * b
        w.paint(tear * 0.8, org * 0.8, rough=0.5)
        s2 = fibres(*w.shape, 130, (20, 260), (0.6, 1.4), 14, angle=0.0, spread=0.5, curve=0.002, signed=False)
        w.paint(b * s2 * 0.4, '#8b8f90', rough=0.45)
        ov = np.exp(-((w.X - 0.18) / 0.0009) ** 2) * b
        w.hgt = w.hgt + 0.00012 * smooth(0.18, 0.1803, w.X) * smooth(0.196, 0.1957, w.X) * b
        w.paint(ov * 0.4, '#8c9092')
    b = I['base']
    k = 0.1345 / 0.1305
    X, Z = b.X * k, -b.Y * k
    r = np.hypot(X, Z); th = np.arctan2(X, Z)
    P = np.stack([X, np.zeros_like(X), Z], -1)
    cr, _, idv = worley(P, 620, seed=20)
    b.alb = mix(srgb('#1d1e20'), srgb('#2c2d2f'), smooth(-0.3, 0.5, fbm(P, 24, 4, seed=21)))
    b.alb = mix(b.alb, srgb('#55575a'), 0.55 * smooth(0.36, 0.2, cr) * (idv > 0.86)); b.alb = mix(b.alb, srgb('#8a3a20'), 0.5 * smooth(0.36, 0.2, cr) * (idv < 0.03))
    b.rgh = 0.80 + 0.08 * fbm(P, 60, 3, seed=22)
    b.hgt = 0.00016 * smooth(0.5, 0.1, cr) * idv
    for rr in (0.1215, 0.1240):
        b.hgt = b.hgt + 0.0004 * np.exp(-((r - rr) / 0.0005) ** 2)
    dust = smooth(-0.1, 0.7, fbm(P, 14, 5, seed=23))
    b.paint(dust * 0.35, '#7b746b', rough=0.92)
    b.paint(smooth(0.1265, 0.1300, r) * smooth(-0.2, 0.5, fbm(P, 60, 4, seed=24)) * 0.35, '#8b857c')
    i = I['in']
    i.alb = mix(srgb('#b23a0a'), srgb('#1a0a05'), smooth(0.03, -0.01, i.Y)); i.rgh = np.full(i.shape, 0.6, np.float32)


def main():
    a, m, I = build()
    save_mesh('cone', m, {})
    ao = bake_ao(m, 1024, distance=0.06, samples=64)
    r = raster(m, 1024)
    ao = denoise(fill_empty(ao, r['idx']), 1.5, 0.2)
    ao = cv2.resize(ao, (2048, 2048), interpolation=cv2.INTER_CUBIC)
    save_maps('cone', a, sat(ao))


if __name__ == '__main__':
    main()
