"""Tiling detail layers (512², 64 mm per tile at scale 1): R, G = normal slope x / y (0.5 = flat),
B = brightness, A = relief / roughness / ink bleed. Applied by src/art/heroProps.ts in world scale."""
import sys

import numpy as np
from common import *  # noqa: F403

S = 512
TILE = 0.064
PXM = S / TILE


def grid():
    x, y = np.meshgrid((np.arange(S) + 0.5) / S, (np.arange(S) + 0.5) / S)
    return np.stack([x, y, np.zeros_like(x)], -1)


def pn(cells, octaves=3, seed=0, **k):
    """Periodic noise with `cells` lattice cells per tile (int or (x, y))."""
    c = (cells, cells) if np.isscalar(cells) else cells
    return fbm(grid() + [0, 0, 0.37 + seed], (c[0], c[1], 1), octaves, seed=seed, period=(c[0], c[1], 0), **k)


def wblur(a, px):
    p = int(px * 4) + 2
    return cv2.GaussianBlur(np.pad(a, p, mode='wrap').astype(np.float32), (0, 0), px)[p:-p, p:-p]


def pack(name, h, tone, relief, slope):
    """h: metres. slope: normal strength multiplier so that ±1 fills the 8-bit range sensibly."""
    p = np.pad(h, 1, mode='wrap').astype(np.float32)
    gx = (cv2.Scharr(p, cv2.CV_32F, 1, 0) / 32)[1:-1, 1:-1] * PXM
    gy = (cv2.Scharr(p, cv2.CV_32F, 0, 1) / 32)[1:-1, 1:-1] * PXM
    n = np.stack([-gx, -gy], -1) * slope
    rms = float(np.sqrt((n ** 2).mean()))
    im = np.concatenate([n * 0.5 + 0.5, (tone * 0.5 + 0.5)[..., None], (relief * 0.5 + 0.5)[..., None]], -1)
    im = np.clip(np.rint(sat(im) * 255), 0, 255).astype(np.uint8)
    cv2.imwrite(f'{out_dir()}/detail-{name}.png', im[..., [2, 1, 0, 3]], [cv2.IMWRITE_PNG_COMPRESSION, 3])
    print(f'detail-{name}: slope rms {rms:.2f} tone sd {tone.std():.2f} relief sd {relief.std():.2f}')


def norm(a):
    a = a - a.mean()
    return a / (a.std() * 3 + 1e-9)


def kraft():
    f = fibres(S, S, 2600, (30, 220), (0.45, 1.0), 1, curve=0.007)
    g = fibres(S, S, 5200, (16, 110), (0.4, 0.7), 2, curve=0.012)
    d = fibres(S, S, 90, (16, 90), (0.5, 1.0), 3, curve=0.02, signed=False)
    fl = pn(24, 4, 4)
    fine = pn(128, 2, 5)
    h = 0.000011 * f + 0.000008 * g + 0.000016 * fl + 0.000006 * fine
    tone = norm(0.6 * f + 0.45 * g + 0.5 * fl + 0.3 * fine) - 0.85 * d
    pack('kraft', wblur(h, 0.6), tone, norm(f + 0.6 * g + 0.6 * fl), 5.5)


def paper():
    f = fibres(S, S, 3000, (16, 110), (0.4, 0.8), 11, curve=0.012)
    fl = pn(48, 4, 12); fine = pn(170, 2, 13)
    pack('paper', wblur(0.000006 * f + 0.00001 * fl + 0.000006 * fine, 0.7), norm(0.5 * f + 0.5 * fl + 0.4 * fine), norm(fl + 0.5 * f), 7)


def film():
    r = rng(21)
    s = fibres(S, S, 150, (30, 380), (0.4, 0.8), 22, curve=0.004, signed=False)
    e = fibres(S, S, 60, (120, 460), (0.5, 1.1), 23, angle=0.0, spread=0.12, curve=0.002, signed=False)
    peel = pn(40, 3, 24)
    dust = (r.random((S, S)) > 0.9994).astype(np.float32); dust = np.clip(wblur(dust, 0.9) * 6, 0, 1)
    h = -0.000004 * s - 0.000004 * e + 0.000012 * peel + 0.000005 * dust
    pack('film', wblur(h, 0.6), norm(peel) * 0.3 + 0.4 * s + 0.8 * dust, 0.7 * s + 0.8 * e + 0.5 * norm(peel) + dust, 9)


def powder():
    """Orange peel of powder coat, moulded vinyl and rubber."""
    a = pn(48, 2, 31); b = pn(110, 2, 32); c = pn(20, 2, 33)
    r = rng(34)
    pit = np.clip(wblur((r.random((S, S)) > 0.9988).astype(np.float32), 1.0) * 7, 0, 1)
    h = 0.000022 * a + 0.000006 * b + 0.00002 * c - 0.00001 * pit
    pack('powder', wblur(h, 0.8), norm(a) * 0.4 + norm(b) * 0.3 - 0.5 * pit, norm(a + 0.6 * b) + 0.6 * pit, 6)


def brushed():
    s = fibres(S, S, 9000, (120, 500), (0.35, 0.8), 41, angle=0.0, spread=0.004, curve=0.0)
    d = fibres(S, S, 500, (200, 511), (0.4, 0.9), 42, angle=0.0, spread=0.008, curve=0.0)
    b = pn((3, 90), 3, 43)
    h = 0.000006 * s + 0.000008 * d + 0.000004 * b
    pack('brushed', h, norm(s + d + b), norm(s + 0.8 * d + 0.6 * b), 7)


def wood():
    """Fine beech: short dark pores and flecks along u, faint silky fibre."""
    f = fibres(S, S, 9000, (24, 160), (0.4, 0.9), 51, angle=0.0, spread=0.03, curve=0.003)
    p = fibres(S, S, 700, (10, 46), (0.7, 1.4), 52, angle=0.0, spread=0.05, curve=0.003, signed=False)
    b = pn((5, 40), 3, 53)
    h = 0.000006 * f - 0.00003 * p + 0.000008 * b
    pack('wood', wblur(h, 0.5), norm(f) * 0.55 + norm(b) * 0.5 - 0.95 * p, norm(f + b) + 0.7 * p, 5)


def satin():
    """Warp-faced satin: long floats along u with staggered ties, 0.33 mm threads."""
    n = 192
    y = (np.arange(S) + 0.5) / S * n
    x = (np.arange(S) + 0.5) / S
    X, Y = np.meshgrid(x, y)
    k = np.floor(Y).astype(int); t = Y - k
    r = rng(61)
    off = (k * 5 % 16) / 16 + r.uniform(-0.015, 0.015, n)[k % n]
    u = X * 24 + off
    tie = np.exp(-(((u % 1) - 0.5) / 0.07) ** 2)
    prof = np.sqrt(np.clip(1 - (2 * t - 1) ** 2, 0, 1))
    vary = r.normal(0, 1, n)[k % n]
    h = 0.00006 * prof * (1 - 0.55 * tie) + 0.000006 * vary + 0.000008 * pn((9, 60), 2, 62)
    tone = 0.55 * (prof - 0.75) - 0.7 * tie * prof + 0.12 * vary + 0.25 * pn((10, 24), 2, 63)
    pack('satin', wblur(h, 0.6), wblur(tone.astype(np.float32), 0.5), wblur((0.3 * vary - 0.6 * (prof - 0.75) + 0.6 * tie).astype(np.float32), 0.5), 2.2)


KINDS = {'kraft': kraft, 'paper': paper, 'film': film, 'powder': powder, 'brushed': brushed, 'wood': wood, 'satin': satin}

if __name__ == '__main__':
    for k in [a for a in sys.argv[1:] if a in KINDS] or KINDS:
        KINDS[k]()
