"""Tiling maps of the gameplay elements (plates, consoles, paper signs) → public/gfx/elements/*.ktx2

    KTXENC=<ktxenc> python tools/blender/elements/maps.py [work dir]          then: node scripts/gfx/manifest.mjs

    tread     normal, orm   steel tread plate, 0.48 m per tile: lens lugs at ±45°, polished tops, dirt at their feet
    crumple   normal        a sheet that was crushed and smoothed out again, 0.6 m per tile, with paper fibre
    smudge    orm           wiped glass: greasy arcs, finger marks, dust (roughness only), 0.5 m per tile

Everything is original and computed here. Rows run towards +v (KTX2 is not flipped), so green = −∂h/∂row.
"""
import os
import subprocess
import sys
import tempfile

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '../../..'))
OUT = os.path.join(ROOT, 'public/gfx/elements')
RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(tempfile.gettempdir(), 'scope-creep-elements')
cv2.setNumThreads(2)


def noise(s, cells, seed, octaves=4, gain=0.5):
    """Periodic value noise, zero mean, about ±1."""
    r = np.random.default_rng(seed)
    out = np.zeros((s, s), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        n = cells * 2 ** o
        if n > s:
            break
        a = r.uniform(-1, 1, (n, n)).astype(np.float32)
        a = np.pad(a, 3, mode='wrap')
        k = s / n
        big = cv2.resize(a, (int((n + 6) * k), int((n + 6) * k)), interpolation=cv2.INTER_CUBIC)
        p = int(3 * k)
        out += amp * big[p:p + s, p:p + s]
        tot += amp
        amp *= gain
    return out / tot


def wblur(a, px):
    p = int(px * 4) + 2
    return cv2.GaussianBlur(np.pad(a, p, mode='wrap').astype(np.float32), (0, 0), px)[p:-p, p:-p]


def lines(s, n, length, seed, curve=0.0, width=(0.5, 1.0)):
    """Periodic field of n thin strokes, 0‥1."""
    r = np.random.default_rng(seed)
    out = np.zeros((s, s), np.float32)
    for _ in range(n):
        x, y = r.uniform(0, s, 2)
        a = r.uniform(0, np.pi)
        L = r.uniform(*length)
        c = r.normal(0, curve)
        m = max(4, int(L / 6))
        t = np.linspace(0, L, m)
        ang = a + c * t
        px = x + np.cumsum(np.cos(ang)) * (L / m)
        py = y + np.cumsum(np.sin(ang)) * (L / m)
        v = r.uniform(0.3, 1.0)
        pts = np.stack([px, py], -1)
        for ox in (-s, 0, s):
            for oy in (-s, 0, s):
                q = pts + [ox, oy]
                if q[:, 0].max() < 0 or q[:, 1].max() < 0 or q[:, 0].min() > s or q[:, 1].min() > s:
                    continue
                layer = (q * 16).astype(np.int32)
                cv2.polylines(out, [layer], False, float(v), 1, cv2.LINE_AA, 4)
    return np.clip(out, 0, 1)


def normal(h, pxm, gain=1.0):
    """h in metres, pxm = pixels per metre."""
    p = np.pad(h, 1, mode='wrap').astype(np.float32)
    gx = (cv2.Scharr(p, cv2.CV_32F, 1, 0) / 32)[1:-1, 1:-1] * pxm * gain
    gy = (cv2.Scharr(p, cv2.CV_32F, 0, 1) / 32)[1:-1, 1:-1] * pxm * gain
    n = np.stack([-gx, -gy, np.ones_like(gx)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def save(name, a):
    a = np.clip(np.rint(a * 255), 0, 255).astype(np.uint8)
    cv2.imwrite(f'{RAW}/{name}.png', a[..., ::-1])


def tread():
    S, T = 1024, 0.48
    pxm = S / T
    cells = 14
    y, x = np.meshgrid((np.arange(S) + 0.5) / S * cells, (np.arange(S) + 0.5) / S * cells, indexing='ij')
    h = np.zeros((S, S), np.float32)
    c45 = np.sqrt(0.5)
    for j in range(-1, 2):
        for i in range(-1, 2):
            cx, cy = np.floor(x) + i, np.floor(y) + j
            s = np.where(((cx + cy) % 2) == 0, 1.0, -1.0)
            dx, dy = x - cx - 0.5, y - cy - 0.5
            u, v = (dx + s * dy) * c45, (-s * dx + dy) * c45
            # lens: two arcs meeting in points, with a steep flank and a flat crown
            half = 0.15 * (1 - np.clip(np.abs(u) / 0.5, 0, 1) ** 2.0)
            e = half - np.abs(v)
            h = np.maximum(h, np.where(np.abs(u) < 0.5, np.clip(e / 0.07, 0, 1), 0))
    lug = h * h * (3 - 2 * h)
    foot = np.clip(wblur(lug, 9) * 2.2, 0, 1) * (1 - lug)
    dents = noise(S, 6, 3, 3)
    mill = noise(S, 160, 9, 2)
    scr = lines(S, 260, (60, 420), 5, 0.0012)
    scr2 = lines(S, 1400, (20, 120), 6, 0.004)
    height = 0.0016 * lug + 0.00016 * dents + 0.000012 * mill - 0.00002 * scr
    save('tread.normal', normal(wblur(height, 0.6), pxm) * 0.5 + 0.5)
    grime = np.clip(0.5 + 0.9 * noise(S, 5, 21, 4), 0, 1)
    rough = 0.52 + 0.05 * mill + 0.08 * noise(S, 24, 12, 3) - 0.19 * lug - 0.1 * scr - 0.05 * scr2 + foot * (0.12 + 0.2 * grime)
    ao = 0.74 + 0.26 * np.clip(wblur(lug, 1.2) * 1.3, 0, 1) - 0.34 * foot * (0.5 + 0.7 * grime) + 0.05 * scr
    metal = 1 - 0.55 * np.clip(foot * grime * 1.5 - 0.1, 0, 1)
    save('tread.orm', np.stack([ao, np.clip(rough, 0.16, 0.95), metal], -1))


def crumple():
    """Folded-paper relief: creases of two sizes, both ways, plus fibre."""
    S, T = 1024, 0.6
    pxm = S / T
    yy, xx = np.meshgrid(np.arange(S) / S, np.arange(S) / S, indexing='ij')

    def ridges(n, seed, tilt):
        """Lower envelope of n tilted cones: flat facets that meet in sharp, continuous creases."""
        q = np.random.default_rng(seed)
        out = np.full((S, S), 9.0, np.float32)
        for (px, py), (tx, ty), lift in zip(q.uniform(0, 1, (n, 2)), q.normal(0, tilt, (n, 2)), q.uniform(0, 0.25 / np.sqrt(n), n)):
            t = max(1.0, np.hypot(tx, ty) / 0.75)
            for ox in (-1, 0, 1):
                for oy in (-1, 0, 1):
                    dx, dy = xx - px - ox, yy - py - oy
                    out = np.minimum(out, (lift + np.hypot(dx, dy) + (tx * dx + ty * dy) / t).astype(np.float32))
        return out

    big = ridges(20, 1, 0.6) - ridges(16, 2, 0.6)
    mid = ridges(90, 3, 0.6) - ridges(70, 4, 0.6)
    warp = noise(S, 4, 4, 3) * 16
    gx, gy = np.meshgrid(np.arange(S, dtype=np.float32), np.arange(S, dtype=np.float32))
    mx, my = (gx + warp) % S, (gy + np.roll(warp, 311, 0)) % S
    h = np.zeros((S, S), np.float32)
    for layer, k in ((big, 0.055), (mid, 0.05)):
        h += cv2.remap(np.pad(layer, 1, mode='wrap'), mx + 1, my + 1, cv2.INTER_LINEAR) * k * T
    h = wblur(h, 1.3)
    fib = lines(S, 5200, (8, 34), 8, 0.02)
    h = h + 0.000012 * fib + 0.00001 * noise(S, 200, 5, 2)
    save('crumple.normal', normal(h, pxm) * 0.5 + 0.5)


def smudge():
    S = 512
    a = np.clip(noise(S, 3, 31, 3) * 0.9 + 0.1, 0, 1)
    arcs = wblur(lines(S, 60, (180, 620), 41, 0.006), 2.0) * 2.2
    streak = wblur(lines(S, 240, (60, 260), 42, 0.004), 0.8)
    r = np.random.default_rng(4)
    tips = np.zeros((S, S), np.float32)
    yy, xx = np.meshgrid(np.arange(S), np.arange(S), indexing='ij')
    for _ in range(16):
        cx, cy, an = r.uniform(0, S), r.uniform(0, S), r.uniform(0, np.pi)
        dx = (xx - cx + S / 2) % S - S / 2
        dy = (yy - cy + S / 2) % S - S / 2
        u, v = dx * np.cos(an) + dy * np.sin(an), -dx * np.sin(an) + dy * np.cos(an)
        e = np.hypot(u / 11, v / 8)
        ridge = 0.6 + 0.4 * np.sin(np.hypot(u, v * 1.3) * 2.4)
        tips += np.clip(1.15 - e, 0, 1) ** 0.5 * ridge * r.uniform(0.3, 0.8)
    dust = (r.uniform(0, 1, (S, S)) > 0.9985).astype(np.float32)
    rough = 0.05 + 0.2 * a * np.clip(arcs, 0, 1) + 0.14 * streak * a + 0.3 * np.clip(tips, 0, 1) * a + 0.5 * wblur(dust, 0.7)
    save('smudge.orm', np.stack([np.ones((S, S)), np.clip(rough, 0.03, 0.8), np.zeros((S, S))], -1))


if __name__ == '__main__':
    os.makedirs(RAW, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    tread()
    crumple()
    smudge()
    enc = os.environ.get('KTXENC', 'ktxenc')
    subprocess.run([sys.executable, os.path.join(HERE, '../props/encode.py'), RAW, OUT, enc, os.path.join(RAW, 'tmp'),
                    'tread.normal', 'tread.orm', 'crumple.normal', 'smudge.orm'], check=True)
