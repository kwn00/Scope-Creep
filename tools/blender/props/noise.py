"""Vectorised procedural noise used by the prop texture painters (numba)."""
import math
import numba as nb
import numpy as np

nb.set_num_threads(min(2, nb.config.NUMBA_NUM_THREADS))
F = nb.float32


@nb.njit(inline='always')
def _h(ix, iy, iz, s):
    h = (ix * 374761393 + iy * 668265263 + iz * 1440662683 + s * 974634777) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 16)) * 2246822519) & 0xFFFFFFFF
    return h ^ (h >> 13)


@nb.njit(inline='always')
def _g(h, x, y, z):
    h &= 15
    u = x if h < 8 else y
    v = y if h < 4 else (x if h == 12 or h == 14 else z)
    return (u if h & 1 == 0 else -u) + (v if h & 2 == 0 else -v)


@nb.njit(inline='always')
def _f(t):
    return t * t * t * (t * (t * 6 - 15) + 10)


@nb.njit
def _p3(x, y, z, s, px, py, pz):
    fx, fy, fz = math.floor(x), math.floor(y), math.floor(z)
    ix, iy, iz = int(fx), int(fy), int(fz)
    x -= fx; y -= fy; z -= fz
    if px > 0:
        ix0, ix1 = ix % px, (ix + 1) % px
    else:
        ix0, ix1 = ix, ix + 1
    if py > 0:
        iy0, iy1 = iy % py, (iy + 1) % py
    else:
        iy0, iy1 = iy, iy + 1
    if pz > 0:
        iz0, iz1 = iz % pz, (iz + 1) % pz
    else:
        iz0, iz1 = iz, iz + 1
    u, v, w = _f(x), _f(y), _f(z)
    a = _g(_h(ix0, iy0, iz0, s), x, y, z)
    b = _g(_h(ix1, iy0, iz0, s), x - 1, y, z)
    c = _g(_h(ix0, iy1, iz0, s), x, y - 1, z)
    d = _g(_h(ix1, iy1, iz0, s), x - 1, y - 1, z)
    e = _g(_h(ix0, iy0, iz1, s), x, y, z - 1)
    f = _g(_h(ix1, iy0, iz1, s), x - 1, y, z - 1)
    g = _g(_h(ix0, iy1, iz1, s), x, y - 1, z - 1)
    h = _g(_h(ix1, iy1, iz1, s), x - 1, y - 1, z - 1)
    k0 = a + u * (b - a); k1 = c + u * (d - c); k2 = e + u * (f - e); k3 = g + u * (h - g)
    m0 = k0 + v * (k1 - k0); m1 = k2 + v * (k3 - k2)
    return m0 + w * (m1 - m0)


@nb.njit(parallel=True)
def _fbm(P, fx, fy, fz, octaves, gain, lac, seed, ridged, per):
    n = P.shape[0]
    out = np.empty(n, np.float32)
    for i in nb.prange(n):
        x, y, z = P[i, 0] * fx, P[i, 1] * fy, P[i, 2] * fz
        a = 1.0; t = 0.0; norm = 0.0; m = 1
        for o in range(octaves):
            v = _p3(x * m, y * m, z * m, seed + o * 101, per[0] * m, per[1] * m, per[2] * m)
            if ridged:
                v = 1.0 - 2.0 * abs(v)
            t += v * a
            norm += a
            a *= gain
            m *= lac
        out[i] = t / norm
    return out


def fbm(P, freq, octaves=4, gain=0.5, seed=0, ridged=False, lac=2, period=(0, 0, 0)):
    """Gradient noise in about [-1, 1] at points P (…, 3) with frequency `freq` (scalar or 3-tuple, 1/m).

    With `period` (integers, lattice cells per tile) the noise repeats: use freq so that one tile
    spans exactly `period` cells."""
    P = np.asarray(P)
    sh = P.shape[:-1]
    f = (freq,) * 3 if np.isscalar(freq) else tuple(freq)
    r = _fbm(P.reshape(-1, 3).astype(np.float64), f[0], f[1], f[2], octaves, gain, lac, seed, ridged, np.array(period, np.int64))
    return r.reshape(sh) * 1.35


@nb.njit(parallel=True)
def _wor(P, fx, fy, fz, seed, jitter, per):
    n = P.shape[0]
    f1 = np.empty(n, np.float32); f2 = np.empty(n, np.float32); idv = np.empty(n, np.float32)
    for i in nb.prange(n):
        x, y, z = P[i, 0] * fx, P[i, 1] * fy, P[i, 2] * fz
        ix, iy, iz = math.floor(x), math.floor(y), math.floor(z)
        a = 1e9; b = 1e9; k = 0
        for dz in range(-1, 2):
            for dy in range(-1, 2):
                for dx in range(-1, 2):
                    cx, cy, cz = int(ix) + dx, int(iy) + dy, int(iz) + dz
                    qx = cx % per[0] if per[0] > 0 else cx
                    qy = cy % per[1] if per[1] > 0 else cy
                    qz = cz % per[2] if per[2] > 0 else cz
                    h = _h(qx, qy, qz, seed)
                    ox = ((h & 1023) / 1023.0 - 0.5) * jitter + 0.5
                    oy = (((h >> 10) & 1023) / 1023.0 - 0.5) * jitter + 0.5
                    oz = (((h >> 20) & 1023) / 1023.0 - 0.5) * jitter + 0.5
                    d = (cx + ox - x) ** 2 + (cy + oy - y) ** 2 + (cz + oz - z) ** 2
                    if d < a:
                        b = a; a = d; k = _h(qx, qy, qz, seed + 77)
                    elif d < b:
                        b = d
        f1[i] = math.sqrt(a); f2[i] = math.sqrt(b); idv[i] = (k & 0xFFFF) / 65535.0
    return f1, f2, idv


def worley(P, freq, seed=0, jitter=1.0, period=(0, 0, 0)):
    """Cellular noise: (F1, F2, random id per cell), distances in cell units."""
    P = np.asarray(P)
    sh = P.shape[:-1]
    f = (freq,) * 3 if np.isscalar(freq) else tuple(freq)
    a, b, c = _wor(P.reshape(-1, 3).astype(np.float64), f[0], f[1], f[2], seed, jitter, np.array(period, np.int64))
    return a.reshape(sh), b.reshape(sh), c.reshape(sh)


@nb.njit(parallel=False)
def _fibres(h, w, xs, ys, ang, ln, curv, wd, val, wrap):
    acc = np.zeros((h, w), np.float32)
    for i in range(xs.shape[0]):
        x, y, a = xs[i], ys[i], ang[i]
        steps = int(ln[i] * 2)
        r = wd[i]
        R = int(math.ceil(r + 1))
        for s in range(steps):
            t = s / max(1, steps - 1)
            k = min(1.0, 4 * t, 4 * (1 - t))
            cx, cy = int(math.floor(x)), int(math.floor(y))
            for yy in range(cy - R, cy + R + 1):
                for xx in range(cx - R, cx + R + 1):
                    d = math.hypot(xx + 0.5 - x, yy + 0.5 - y)
                    c = max(0.0, min(1.0, r - d + 0.5)) * k
                    if c <= 0:
                        continue
                    if wrap:
                        u, v = xx % w, yy % h
                    else:
                        u, v = xx, yy
                        if u < 0 or v < 0 or u >= w or v >= h:
                            continue
                    q = val[i] * c
                    if abs(q) > abs(acc[v, u]):
                        acc[v, u] = q
            x += math.cos(a) * 0.5
            y += math.sin(a) * 0.5
            a += curv[i]
    return acc


def fibres(h, w, count, length, width, seed=0, angle=None, spread=math.pi, curve=0.02, wrap=True, signed=True):
    """Random curved strokes (paper / board fibres) on a pixel grid. Returns a field in [-1, 1]."""
    r = np.random.default_rng(seed)
    xs, ys = r.random(count) * w, r.random(count) * h
    ang = (r.random(count) * 2 - 1) * spread + (angle or 0.0)
    ln = length[0] + r.random(count) ** 2 * (length[1] - length[0])
    wd = width[0] + r.random(count) * (width[1] - width[0])
    val = (r.random(count) * 0.7 + 0.3) * (np.where(r.random(count) < 0.5, -1, 1) if signed else 1)
    curv = r.normal(0, curve, count)
    return _fibres(h, w, xs, ys, ang, ln, curv, wd, val.astype(np.float64), wrap)
