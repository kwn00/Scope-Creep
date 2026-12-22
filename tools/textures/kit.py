"""
Texture authoring kit: periodic noise, scatter / stroke rasterisers, height -> normal / occlusion, normal-aware
mip chains. Everything wraps, everything is metric.

Conventions
  * A field is a float32 array [h, w]; row 0 is v = 0 (texture bottom, OpenGL), column 0 is u = 0.
    Textures are uploaded without a flip, so row 0 of the KTX2 file is v = 0 as well.
  * Sizes in the generators are millimetres; `Tile` knows millimetres per texel along u and v.
  * Heights are millimetres. Normals are true slopes (times an artistic factor near 1), OpenGL +Y.
  * Colours are linear RGB floats until they are written.
"""
from __future__ import annotations

import os

os.environ.setdefault("NUMBA_NUM_THREADS", "2")
os.environ.setdefault("OMP_NUM_THREADS", "2")

import math
from dataclasses import dataclass

import numba as nb
import numpy as np
import scipy.fft as sfft
from scipy.ndimage import map_coordinates
from scipy.spatial import cKDTree

F = np.float32
TAU = 2 * math.pi


@dataclass(frozen=True)
class Tile:
    """One texture repeat: w x h texels covering mw x mh millimetres."""
    w: int
    h: int
    mw: float
    mh: float

    @property
    def shape(self):
        return (self.h, self.w)

    @property
    def dx(self) -> float:
        return self.mw / self.w

    @property
    def dy(self) -> float:
        return self.mh / self.h

    def grid(self):
        """(x, y) in millimetres at texel centres."""
        x = (np.arange(self.w, dtype=F) + 0.5) * self.dx
        y = (np.arange(self.h, dtype=F) + 0.5) * self.dy
        return np.meshgrid(x, y)

    def scaled(self, k: int) -> "Tile":
        return Tile(self.w * k, self.h * k, self.mw, self.mh)


def rng(seed: int) -> np.random.Generator:
    return np.random.default_rng(seed)


# ───────────────────────────── scalar helpers ─────────────────────────────

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return (t * t * (3 - 2 * t)).astype(F) if isinstance(x, np.ndarray) else t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def norm01(f, lo=0.5, hi=99.5):
    a, b = np.percentile(f[::4, ::4], [lo, hi])
    return np.clip((f - a) / max(1e-9, b - a), 0, 1).astype(F)


def unit(f):
    """Zero mean, unit standard deviation."""
    f = f - f.mean()
    return (f / max(1e-9, float(f.std()))).astype(F)


def equalise(f):
    """Rank transform to a uniform 0..1 distribution (for exact-coverage thresholds)."""
    s = np.sort(f.ravel()[:: max(1, f.size // 65536)])
    return np.interp(f, s, np.linspace(0, 1, s.size)).astype(F)


def srgb2lin(c):
    c = np.asarray(c, dtype=F)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(F)


def lin2srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055).astype(F)


def hexc(s: str) -> np.ndarray:
    """'#rrggbb' (sRGB) -> linear rgb."""
    s = s.lstrip("#")
    return srgb2lin(np.array([int(s[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=F))


def ramp(t, stops):
    """Colour ramp in a perceptual-ish space: stops = [(pos, '#hex' or linear rgb), ...] -> linear rgb field."""
    pos = np.array([p for p, _ in stops], dtype=F)
    cols = np.stack([np.cbrt(hexc(c) if isinstance(c, str) else np.asarray(c, dtype=F)) for _, c in stops])
    out = np.stack([np.interp(t, pos, cols[:, k]) for k in range(3)], axis=-1)
    return (out ** 3).astype(F)


def mix(a, b, m):
    """Blend rgb fields / constants by a mask."""
    return (np.asarray(a) + (np.asarray(b) - np.asarray(a)) * m[..., None]).astype(F)


def lum(c):
    return (c[..., 0] * 0.2126 + c[..., 1] * 0.7152 + c[..., 2] * 0.0722).astype(F)


# ───────────────────────────── spectral noise / filters ─────────────────────────────

def _freq(t: Tile):
    """Frequencies in cycles per metre."""
    fx = sfft.rfftfreq(t.w, t.dx / 1000).astype(F)
    fy = sfft.fftfreq(t.h, t.dy / 1000).astype(F)
    return np.meshgrid(fx, fy)


def _ifft(spec, t: Tile):
    return sfft.irfft2(spec, s=t.shape, workers=2).astype(F)


def noise(t: Tile, seed: int, lo: float, hi: float, beta: float = 1.0, stretch: float = 1.0, angle: float = 0.0):
    """
    Periodic Gaussian noise band-limited to feature sizes lo..hi millimetres, amplitude ~ f^-beta.
    stretch > 1 elongates features along u (then rotated by `angle` radians). Zero mean, unit std.
    """
    fx, fy = _freq(t)
    if angle:
        c, s = math.cos(angle), math.sin(angle)
        fx, fy = fx * c + fy * s, -fx * s + fy * c
    r = np.sqrt((fx * stretch) ** 2 + fy ** 2) + 1e-9
    f0, f1 = 1000.0 / hi, 1000.0 / lo
    amp = r ** (-beta)
    # soft band edges
    r[0, 0] = f0
    amp *= 1 / (1 + (f0 / r) ** 6) * 1 / (1 + (r / f1) ** 6)
    amp[0, 0] = 0
    g = rng(seed)
    white = sfft.rfft2(g.standard_normal(t.shape, dtype=F), workers=2)
    return unit(_ifft(white * amp, t))


def blur(f, t: Tile, sx: float, sy: float | None = None):
    """Periodic Gaussian blur, sigma in millimetres."""
    sy = sx if sy is None else sy
    fx, fy = _freq(t)
    k = np.exp(-2 * (math.pi ** 2) * ((fx * sx / 1000) ** 2 + (fy * sy / 1000) ** 2))
    if f.ndim == 3:
        return np.stack([blur(f[..., c], t, sx, sy) for c in range(f.shape[2])], axis=-1)
    return _ifft(sfft.rfft2(f, workers=2) * k, t)


def highpass(f, t: Tile, s: float):
    return f - blur(f, t, s)


def warp(f, dx, dy, order=1):
    """Sample f at texel + (dx, dy) texels (wraps)."""
    h, w = f.shape[:2]
    yy, xx = np.meshgrid(np.arange(h, dtype=F), np.arange(w, dtype=F), indexing="ij")
    co = np.stack([yy + dy, xx + dx])
    if f.ndim == 3:
        return np.stack([map_coordinates(f[..., c], co, order=order, mode="grid-wrap") for c in range(f.shape[2])], -1).astype(F)
    return map_coordinates(f, co, order=order, mode="grid-wrap").astype(F)


def down(f, k: int):
    """Box-filter supersampled field by k."""
    if k == 1:
        return f.astype(F)
    h, w = f.shape[0] // k, f.shape[1] // k
    if f.ndim == 3:
        return f.reshape(h, k, w, k, f.shape[2]).mean(axis=(1, 3)).astype(F)
    return f.reshape(h, k, w, k).mean(axis=(1, 3)).astype(F)


# ───────────────────────────── cells / scatter ─────────────────────────────

def poisson(t: Tile, d: float, seed: int, relax: int = 2):
    """~Blue-noise points (mm) with mean spacing d: jittered grid + Lloyd-ish relaxation, periodic."""
    g = rng(seed)
    nx, ny = max(1, round(t.mw / d)), max(1, round(t.mh / d))
    px = (np.arange(nx) + 0.5)[None, :] + g.uniform(-0.45, 0.45, (ny, nx))
    py = (np.arange(ny) + 0.5)[:, None] + g.uniform(-0.45, 0.45, (ny, nx))
    p = np.stack([px.ravel() * t.mw / nx % t.mw, py.ravel() * t.mh / ny % t.mh], -1)
    box = np.array([t.mw, t.mh])
    for _ in range(relax):
        tr = cKDTree(p, boxsize=box)
        _, idx = tr.query(p, k=7)
        dv = p[idx[:, 1:]] - p[:, None]
        dv -= box * np.round(dv / box)
        ln = np.linalg.norm(dv, axis=-1, keepdims=True) + 1e-9
        push = (-dv / ln * np.maximum(0, d - ln)).sum(1) * 0.35
        p = (p + push) % box
    return p


def voronoi(t: Tile, pts, k: int = 2, stretch=(1.0, 1.0)):
    """Distances (mm) to the k nearest points and the nearest ids. Periodic."""
    s = np.array(stretch)
    box = np.array([t.mw, t.mh]) * s
    p = (np.asarray(pts) * s) % box
    tr = cKDTree(p, boxsize=box)
    x, y = t.grid()
    q = np.stack([x.ravel() * s[0], y.ravel() * s[1]], -1) % box
    d, i = tr.query(q, k=k, workers=2)
    d = d.reshape(t.h, t.w, k).astype(F)
    i = i.reshape(t.h, t.w, k)
    return d, i


@nb.njit(parallel=False, fastmath=True, cache=True)
def _discs(out, xs, ys, rx, ry, ang, val, dx, dy, mode, power):
    h, w = out.shape
    for i in range(xs.shape[0]):
        r = max(rx[i], ry[i])
        nx = int(r / dx) + 2
        ny = int(r / dy) + 2
        cx = xs[i] / dx - 0.5
        cy = ys[i] / dy - 0.5
        c = math.cos(ang[i]); s = math.sin(ang[i])
        ix, iy = int(math.floor(cx)), int(math.floor(cy))
        for y in range(iy - ny, iy + ny + 1):
            py = (y - cy) * dy
            yy = y % h
            for x in range(ix - nx, ix + nx + 1):
                px = (x - cx) * dx
                u = (px * c + py * s) / rx[i]
                v = (-px * s + py * c) / ry[i]
                q = 1.0 - (u * u + v * v)
                if q <= 0:
                    continue
                k = val[i] * (q ** power)
                xx = x % w
                if mode == 0:
                    out[yy, xx] += k
                elif mode == 1:
                    if k > out[yy, xx]:
                        out[yy, xx] = k
                else:
                    out[yy, xx] = out[yy, xx] + (1.0 - out[yy, xx]) * k


def discs(t: Tile, pts, rx, ry=None, ang=0.0, val=1.0, mode="max", power=0.5, out=None):
    """Splat ellipses (mm radii). Profile (1-r^2)^power: 0.5 = hemisphere, 1 = parabola, 2 = soft. mode add|max|over."""
    n = len(pts)
    b = lambda a: np.broadcast_to(np.asarray(a, dtype=np.float64), (n,)).copy()
    out = np.zeros(t.shape, F) if out is None else out
    p = np.asarray(pts, dtype=np.float64)
    _discs(out, p[:, 0], p[:, 1], b(rx), b(rx if ry is None else ry), b(ang), b(val), t.dx, t.dy, {"add": 0, "max": 1, "over": 2}[mode], power)
    return out


@nb.njit(parallel=False, fastmath=True, cache=True)
def _strokes(out, tag, pts, start, rad, val, z, dx, dy, mode, profile):
    """Polylines (mm). Each stroke is a tube of radius rad: height z + r*sqrt(1-d^2) (profile 0) or val*(1-d^2) masks."""
    h, w = out.shape
    for s in range(start.shape[0] - 1):
        a, b = start[s], start[s + 1]
        r = rad[s]
        for i in range(a, b - 1):
            x0, y0 = pts[i, 0], pts[i, 1]
            x1, y1 = pts[i + 1, 0], pts[i + 1, 1]
            z0, z1 = z[i], z[i + 1]
            ex, ey = x1 - x0, y1 - y0
            ll = ex * ex + ey * ey + 1e-12
            ax = int(math.floor((min(x0, x1) - r) / dx - 0.5)); bx = int(math.ceil((max(x0, x1) + r) / dx - 0.5))
            ay = int(math.floor((min(y0, y1) - r) / dy - 0.5)); by = int(math.ceil((max(y0, y1) + r) / dy - 0.5))
            for y in range(ay, by + 1):
                py = (y + 0.5) * dy
                yy = y % h
                for x in range(ax, bx + 1):
                    px = (x + 0.5) * dx
                    k = ((px - x0) * ex + (py - y0) * ey) / ll
                    k = 0.0 if k < 0 else 1.0 if k > 1 else k
                    qx = px - (x0 + ex * k); qy = py - (y0 + ey * k)
                    q = 1.0 - (qx * qx + qy * qy) / (r * r)
                    if q <= 0:
                        continue
                    xx = x % w
                    if profile == 0:
                        v = z0 + (z1 - z0) * k + r * math.sqrt(q)
                    else:
                        v = val[s] * (z0 + (z1 - z0) * k) * (q if profile == 1 else q * q)
                    if mode == 0:
                        out[yy, xx] += v
                    elif mode == 1:
                        if v > out[yy, xx]:
                            out[yy, xx] = v
                            tag[yy, xx] = s
                    else:
                        out[yy, xx] = out[yy, xx] + (1.0 - out[yy, xx]) * v


def strokes(t: Tile, lines, rad, val=1.0, z=None, mode="max", profile="tube", out=None, tag=None):
    """lines: list of [n,2] arrays in mm. tube: height field of round fibres (z per point); mask: val * falloff."""
    n = len(lines)
    start = np.zeros(n + 1, np.int64)
    start[1:] = np.cumsum([len(l) for l in lines])
    pts = np.concatenate(lines).astype(np.float64)
    zz = (np.concatenate(z).astype(np.float64) if z is not None else (np.zeros(len(pts)) if profile == "tube" else np.ones(len(pts))))
    b = lambda a: np.broadcast_to(np.asarray(a, dtype=np.float64), (n,)).copy()
    out = (np.full(t.shape, -1e9, F) if profile == "tube" else np.zeros(t.shape, F)) if out is None else out
    tag = np.full(t.shape, -1, np.int32) if tag is None else tag
    _strokes(out, tag, pts, start, b(rad), b(val), zz, t.dx, t.dy, {"add": 0, "max": 1, "over": 2}[mode], {"tube": 0, "mask": 1, "soft": 2}[profile])
    return out, tag


def fibre_lines(t: Tile, n: int, length, wobble: float, seed: int, angle=None, spread=math.pi, seg: int = 6):
    """n short random curved lines (mm)."""
    g = rng(seed)
    x, y = g.uniform(0, t.mw, n), g.uniform(0, t.mh, n)
    a = g.uniform(-spread, spread, n) if angle is None else g.normal(angle, spread, n)
    L = g.uniform(length[0], length[1], n)
    lines = []
    for i in range(n):
        th = a[i] + np.cumsum(g.normal(0, wobble, seg))
        st = L[i] / seg
        px = x[i] + np.concatenate([[0], np.cumsum(np.cos(th) * st)])
        py = y[i] + np.concatenate([[0], np.cumsum(np.sin(th) * st)])
        lines.append(np.stack([px, py], -1))
    return lines


# ───────────────────────────── height -> normal / occlusion ─────────────────────────────

def normal(h, t: Tile, k: float = 1.0):
    """Tangent-space normal (unit vectors) from a height field in mm; k exaggerates the relief."""
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * t.dx) * k
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * t.dy) * k
    n = np.stack([-gx, -gy, np.ones_like(gx)], -1)
    return (n / np.linalg.norm(n, axis=-1, keepdims=True)).astype(F)


def blend_normal(a, b):
    """Reoriented (whiteout) blend of two normal fields."""
    n = np.stack([a[..., 0] + b[..., 0], a[..., 1] + b[..., 1], a[..., 2] * b[..., 2]], -1)
    return (n / np.linalg.norm(n, axis=-1, keepdims=True)).astype(F)


@nb.njit(parallel=True, fastmath=True, cache=True)
def _hbao(h, dx, dy, radius, dirs, steps):
    H, W = h.shape
    out = np.empty((H, W), np.float32)
    for y in nb.prange(H):
        for x in range(W):
            h0 = h[y, x]
            occ = 0.0
            for d in range(dirs):
                a = (d + 0.5 + 0.35 * ((x * 7 + y * 13) % 5) / 5) * 2 * math.pi / dirs
                ca, sa = math.cos(a), math.sin(a)
                m = 0.0
                for s in range(1, steps + 1):
                    r = radius * (s / steps) ** 1.6
                    ox = int(round(r * ca / dx)); oy = int(round(r * sa / dy))
                    if ox == 0 and oy == 0:
                        continue
                    dist = math.sqrt((ox * dx) ** 2 + (oy * dy) ** 2)
                    dh = h[(y + oy) % H, (x + ox) % W] - h0
                    if dh > 0:
                        t = dh / dist * (1.0 - 0.5 * r / radius)
                        if t > m:
                            m = t
                # cosine-weighted visibility of one azimuth slice with horizon tangent m: 1 - sin^2(h)
                occ += m * m / (1 + m * m)
            out[y, x] = 1.0 - occ / dirs
    return out


def ao(h, t: Tile, radius: float, k: float = 1.0, dirs: int = 12, steps: int = 6):
    """Cosine-weighted sky visibility of a height field (mm), horizon based."""
    return _hbao((h * k).astype(F), t.dx, t.dy, radius, dirs, steps)


# ───────────────────────────── mip chains ─────────────────────────────

def _half(a):
    h, w = a.shape[:2]
    if h > 1:
        a = 0.5 * (a[0::2] + a[1::2])
    if w > 1:
        a = 0.5 * (a[:, 0::2] + a[:, 1::2])
    return a


def mip_albedo(rgb_lin, alpha=None, keep_contrast: float = 0.0):
    """Linear-light mips -> list of uint8 sRGB RGBA levels. alpha is filtered linearly (coverage)."""
    a = np.ones(rgb_lin.shape[:2], F) if alpha is None else alpha.astype(F)
    c = np.concatenate([rgb_lin * a[..., None], a[..., None]], -1).astype(F)
    out = []
    while True:
        al = np.maximum(c[..., 3:], 1e-5)
        out.append(_u8(np.concatenate([lin2srgb(c[..., :3] / al), c[..., 3:]], -1)))
        if c.shape[0] == 1 and c.shape[1] == 1:
            return out
        c = _half(c)


def mip_data(rgb_lin, a):
    """Like mip_albedo, but the fourth channel is a value of its own (height, glaze mask), not coverage."""
    c = np.concatenate([rgb_lin, a.astype(F)[..., None]], -1).astype(F)
    out = []
    while True:
        out.append(_u8(np.concatenate([lin2srgb(c[..., :3]), c[..., 3:]], -1)))
        if c.shape[0] == 1 and c.shape[1] == 1:
            return out
        c = _half(c)


def mip_normal_orm(n, occ, rough, metal, orm_shift: int = 0, rough_from_variance: float = 1.0):
    """
    Normal and ORM chains together: each level's normal is the renormalised mean, and the lost length widens the
    GGX lobe of the same level (Toksvig / LEAN style: alpha^2 += variance), so glossy detail does not sparkle or
    turn mirror-like in the distance. orm_shift = extra halvings of the ORM relative to the normal map.
    """
    nn = n.astype(F)
    a2 = (np.clip(rough, 0.02, 1) ** 4).astype(F)          # alpha = r^2, alpha^2 = r^4
    a2 = a2 * 0 + a2
    rl = rough.astype(F)
    o, m = occ.astype(F), np.broadcast_to(np.asarray(metal, F), occ.shape).astype(F)
    nmips, omips = [], []
    level = 0
    while True:
        ln = np.linalg.norm(nn, axis=-1)
        u = nn / np.maximum(ln, 1e-6)[..., None]
        nmips.append(u)
        # variance of the slope distribution lost by filtering
        var = np.clip((1 - ln) / np.maximum(ln, 1e-3), 0, 1) * rough_from_variance
        r = np.clip(a2 + var * 1.0, 0, 1) ** 0.25
        if level >= orm_shift:
            omips.append(_u8(np.stack([o, r, m], -1)))
        if nn.shape[0] == 1 and nn.shape[1] == 1:
            return nmips, omips
        nn, a2, rl, o, m = _half(nn), _half(a2), _half(rl), _half(o), _half(m)
        level += 1


def _u8(a):
    return np.clip(np.round(a * 255), 0, 255).astype(np.uint8)


def write_mips(path, levels):
    """Raw container read by ktxenc."""
    import struct
    with open(path, "wb") as f:
        f.write(b"MIPS" + struct.pack("<I", len(levels)))
        for l in levels:
            h, w = l.shape[:2]
            if l.ndim == 2:
                l = l[..., None]
            if l.shape[2] < 4:
                l = np.concatenate([np.repeat(l, 3, 2) if l.shape[2] == 1 else l, *([np.full((h, w, 1), 255, np.uint8)] * (1 if l.shape[2] in (1, 3) else 2))], -1)
            f.write(struct.pack("<II", w, h))
            f.write(l.astype(np.uint8).tobytes())


def read_mips(path):
    import struct
    d = open(path, "rb").read()
    n = struct.unpack_from("<I", d, 4)[0]
    o, out = 8, []
    for _ in range(n):
        w, h = struct.unpack_from("<II", d, o)
        o += 8
        out.append(np.frombuffer(d, np.uint8, w * h * 4, o).reshape(h, w, 4))
        o += w * h * 4
    return out
