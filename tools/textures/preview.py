"""Quick numpy preview: a lit flat patch (key light + sky + mirror-ish sun glint) for iterating on a set."""
from __future__ import annotations

from PIL import Image

from kit import *


def lit(s, crop=None, light=(-0.5, 0.35, 0.55), rep=1, view=(0, -0.6, 0.8), scale=1, exposure=1.0):
    a, n, r = s["albedo"], s["normal"], s["rough"]
    o = s["ao"]
    if crop:
        y0, y1, x0, x1 = crop
        idx = np.ix_(np.arange(y0, y1) % a.shape[0], np.arange(x0, x1) % a.shape[1])
        a, n, r, o = a[idx], n[idx], r[idx], o[idx]
    m = s.get("metal", 0.0)
    n = n / np.maximum(1e-6, np.linalg.norm(n, axis=-1, keepdims=True))
    L = np.array(light, F); L /= np.linalg.norm(L)
    V = np.array(view, F); V /= np.linalg.norm(V)
    Hh = (L + V) / np.linalg.norm(L + V)
    nl = np.clip(n @ L, 0, 1); nh = np.clip(n @ Hh, 0, 1); nv = np.clip(n @ V, 0.05, 1)
    al = np.clip(r, 0.05, 1) ** 2
    D = al ** 2 / (math.pi * ((nh ** 2) * (al ** 2 - 1) + 1) ** 2)
    vis = 0.25 / np.maximum(1e-3, (nl * (1 - al / 2) + al / 2) * (nv * (1 - al / 2) + al / 2))
    f0 = 0.04 * (1 - m) + a.mean(-1) * m
    spec = D * vis * nl * (f0 + (1 - f0) * (1 - Hh @ V) ** 5)
    sky = 0.45 + 0.2 * n[..., 1]
    c = a * (1 - m) * (nl * 1.6 + sky * o)[..., None] + (spec * 1.6)[..., None]
    c = c * exposure
    img = lin2srgb(c / (1 + 0.15 * c))
    im = Image.fromarray(_flip((np.clip(img, 0, 1) * 255).astype(np.uint8)))
    if scale != 1:
        im = im.resize((int(im.width * scale), int(im.height * scale)), Image.LANCZOS if scale < 1 else Image.BICUBIC)
    return im


def _flip(a):
    return a[::-1]


def grey(f, lo=None, hi=None):
    lo = float(f.min()) if lo is None else lo
    hi = float(f.max()) if hi is None else hi
    hi = max(hi, lo + 1e-6)
    return Image.fromarray(_flip((np.clip((f - lo) / (hi - lo), 0, 1) * 255).astype(np.uint8)))


def rgb(a):
    return Image.fromarray(_flip((lin2srgb(a) * 255).astype(np.uint8)))


def sheet(ims, cols=2, pad=6):
    w = max(i.width for i in ims); h = max(i.height for i in ims)
    rows = math.ceil(len(ims) / cols)
    S = Image.new("RGB", (cols * w + pad * (cols - 1), rows * h + pad * (rows - 1)), (12, 12, 12))
    for k, i in enumerate(ims):
        S.paste(i.convert("RGB"), ((k % cols) * (w + pad), (k // cols) * (h + pad)))
    return S
