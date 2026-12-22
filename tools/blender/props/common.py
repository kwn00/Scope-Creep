"""
Shared kit for the hero props: texture atlas with metric islands, mesh builder, Cycles bakes and the raw
export that scripts/gfx/props.mjs packs into GLB + KTX2.

Conventions
- Metres, Y up, origin = collider centre (same as the game).
- UV origin = top-left of the image (glTF). Normal maps store (-dh/du, -dh/dv, 1) with v pointing DOWN the
  image, i.e. green points down; the runtime uses them with normalScale (1, 1).
- Albedo is painted in linear RGB and written as sRGB. ORM = occlusion, roughness, metalness.
"""
import json
import math
import os
import struct

import cv2
import numba as nb
import numpy as np
from scipy import ndimage as ndi

from noise import fbm, fibres, worley  # noqa: F401  (re-exported for the prop scripts)

cv2.setNumThreads(2)
TAU = math.pi * 2


# ───────────────────────────── colour / math helpers ─────────────────────────────
def srgb(h):
    """'#rrggbb' → linear RGB float32."""
    if not isinstance(h, str):
        return np.asarray(h, np.float32)
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb8(a):
    a = np.clip(a, 0, 1)
    s = np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.maximum(a, 1e-9), 1 / 2.4) - 0.055)
    d = (np.random.default_rng(1).random(a.shape[:2])[..., None] - 0.5) * 0.7
    return np.clip(s * 255 + 0.5 + d, 0, 255).astype(np.uint8)


def sat(x):
    return np.clip(x, 0.0, 1.0)


def smooth(a, b, x):
    t = sat((x - a) / (b - a))
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    if isinstance(t, np.ndarray) and (np.ndim(a) == t.ndim + 1 or np.ndim(b) == t.ndim + 1 or
                                      (np.ndim(a) == 1 and np.shape(a) == (3,)) or (np.ndim(b) == 1 and np.shape(b) == (3,))):
        t = t[..., None]
    return a * (1 - t) + b * t


def blur(a, px):
    if px <= 0:
        return a
    return cv2.GaussianBlur(a, (0, 0), px, borderType=cv2.BORDER_REPLICATE)


def rng(seed):
    return np.random.default_rng(seed)


# signed distances (metres) on coordinate grids
def sd_box(x, y, cx, cy, hw, hh, r=0.0, rot=0.0):
    x = x - cx; y = y - cy
    if rot:
        c, s = math.cos(rot), math.sin(rot)
        x, y = c * x + s * y, -s * x + c * y
    qx = np.abs(x) - hw + r
    qy = np.abs(y) - hh + r
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r


def sd_circle(x, y, cx, cy, r):
    return np.hypot(x - cx, y - cy) - r


def sd_seg(x, y, ax, ay, bx, by):
    px, py = x - ax, y - ay
    dx, dy = bx - ax, by - ay
    t = np.clip((px * dx + py * dy) / max(1e-12, dx * dx + dy * dy), 0, 1)
    return np.hypot(px - dx * t, py - dy * t)


# ───────────────────────────── texture atlas ─────────────────────────────
class Island:
    """A rectangular, metric part of the atlas. Local coords: x right, y up, origin at the centre."""

    def __init__(self, atlas, name, px, py, w, h, dx, dy, pad):
        self.a, self.name, self.w, self.h = atlas, name, w, h
        self.px, self.py, self.dx, self.dy, self.pad = px, py, dx, dy, pad   # d* = px per metre
        S = atlas.size
        self.x0 = max(0, int(math.floor(px - pad))); self.x1 = min(S, int(math.ceil(px + w * dx + pad)))
        self.y0 = max(0, int(math.floor(py - pad))); self.y1 = min(S, int(math.ceil(py + h * dy + pad)))
        assert px >= 0 and py >= 0 and px + w * dx <= S + 1e-3 and py + h * dy <= S + 1e-3, f'{name} leaves the atlas'
        self.sl = (slice(self.y0, self.y1), slice(self.x0, self.x1))
        cx = np.arange(self.x0, self.x1) + 0.5
        cy = np.arange(self.y0, self.y1) + 0.5
        self.X, self.Y = np.meshgrid(((cx - px) / dx - w / 2).astype(np.float32), (h / 2 - (cy - py) / dy).astype(np.float32))
        self.shape = self.X.shape
        self.P = np.stack([self.X, self.Y, np.full_like(self.X, (hash_str(name) % 997) * 0.37)], -1)

    # live views into the atlas
    alb = property(lambda s: s.a.alb[s.sl], lambda s, v: s.a.alb.__setitem__(s.sl, v))
    hgt = property(lambda s: s.a.hgt[s.sl], lambda s, v: s.a.hgt.__setitem__(s.sl, v))
    rgh = property(lambda s: s.a.rgh[s.sl], lambda s, v: s.a.rgh.__setitem__(s.sl, v))
    met = property(lambda s: s.a.met[s.sl], lambda s, v: s.a.met.__setitem__(s.sl, v))
    occ = property(lambda s: s.a.occ[s.sl], lambda s, v: s.a.occ.__setitem__(s.sl, v))

    def uv(self, x, y):
        x, y = np.asarray(x, np.float64), np.asarray(y, np.float64)
        S = self.a.size
        return np.stack([(self.px + (x + self.w / 2) * self.dx) / S, (self.py + (self.h / 2 - y) * self.dy) / S], -1)

    def cov(self, sd, soft=0.0):
        """Anti-aliased coverage of a signed distance field in metres (soft = extra ramp in metres)."""
        w = 1.0 / self.dx + soft
        return sat(0.5 - sd / w)

    def n(self, freq, octaves=4, seed=0, **k):
        return fbm(self.P, freq, octaves, seed=seed, **k)

    def paint(self, mask, col=None, rough=None, metal=None):
        if col is not None:
            self.alb = mix(self.alb, srgb(col) if isinstance(col, str) else col, mask)
        if rough is not None:
            self.rgh = mix(self.rgh, rough, mask)
        if metal is not None:
            self.met = mix(self.met, metal, mask)

    def text(self, s, cx, cy, size, font='Inter-Bold', rot=0.0, tracking=0.0, ss=4, stretch=1.0):
        """Anti-aliased text coverage; size = cap-to-baseline em size in metres, centred at (cx, cy)."""
        return self.stamp(*text_mask(s, size * self.dy * ss, font, tracking), cx, cy, rot, 1.0 / (self.dx * ss) * stretch, 1.0 / (self.dy * ss))

    def stamp(self, img, _w, _h, cx, cy, rot, mx, my):
        """Resample a mask image (rows down), pixel size mx × my metres, centred at (cx, cy)."""
        c, s = math.cos(rot), math.sin(rot)
        x, y = self.X - cx, self.Y - cy
        u = (c * x + s * y) / mx + img.shape[1] / 2 - 0.5
        v = -(-s * x + c * y) / my + img.shape[0] / 2 - 0.5
        k = max(1.0, 1.0 / (self.dx * mx))
        src = blur(img.astype(np.float32), 0.42 * k) if k > 1.2 else img.astype(np.float32)
        return cv2.remap(src, u.astype(np.float32), v.astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)


def hash_str(s):
    h = 2166136261
    for ch in s.encode():
        h = ((h ^ ch) * 16777619) & 0xFFFFFFFF
    return h


def text_mask(s, px, font='Inter-Bold', tracking=0.0):
    from PIL import Image, ImageDraw, ImageFont
    f = ImageFont.truetype(font_path(font), max(4, int(round(px))))
    adv = [f.getlength(c) for c in s]
    if tracking:
        w = sum(adv) + tracking * px * (len(s) - 1)
    else:
        w = f.getlength(s)
    asc, desc = f.getmetrics()
    W, H = int(w + px * 0.4) + 2, int(asc + desc + px * 0.2) + 2
    im = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(im)
    x = px * 0.2
    base = asc + px * 0.1
    if tracking:
        for c, a in zip(s, adv):
            d.text((x, base), c, font=f, fill=255, anchor='ls')
            x += a + tracking * px
    else:
        d.text((x, base), s, font=f, fill=255, anchor='ls')
    # centre on the cap height
    cap = f.getbbox('H', anchor='ls')
    mid = base + (cap[1] + cap[3]) / 2
    a = np.asarray(im, np.float32) / 255
    top = int(round(mid)); pad = max(top, H - top)
    out = np.zeros((pad * 2, W), np.float32)
    out[pad - top:pad - top + H] = a
    return out, W, pad * 2


def font_path(name):
    if os.path.isabs(name):
        return name
    for root in ('/usr/share/fonts/opentype/inter', '/usr/share/fonts'):
        for d, _, fs in os.walk(root):
            for f in fs:
                if os.path.splitext(f)[0].lower() == name.lower():
                    return os.path.join(d, f)
    raise FileNotFoundError(name)


class Atlas:
    def __init__(self, size=2048, rough=0.6):
        self.size = size
        self.alb = np.full((size, size, 3), 0.5, np.float32)
        self.hgt = np.zeros((size, size), np.float32)     # metres
        self.rgh = np.full((size, size), rough, np.float32)
        self.met = np.zeros((size, size), np.float32)
        self.occ = np.ones((size, size), np.float32)      # painted cavity occlusion
        self.islands = {}

    def island(self, name, px, py, w, h, dens, dens_y=None, pad=10):
        i = Island(self, name, px, py, w, h, dens, dens_y or dens, pad)
        self.islands[name] = i
        return i

    def normal(self, strength=1.0):
        """Tangent-space normals from the metric height of every island."""
        S = self.size
        n = np.zeros((S, S, 3), np.float32); n[..., 2] = 1
        for i in self.islands.values():
            h = i.hgt
            if h.shape[0] < 3 or h.shape[1] < 3:
                continue
            gx = cv2.Scharr(h, cv2.CV_32F, 1, 0, borderType=cv2.BORDER_REPLICATE) / 32 * i.dx
            gy = cv2.Scharr(h, cv2.CV_32F, 0, 1, borderType=cv2.BORDER_REPLICATE) / 32 * i.dy
            v = np.stack([-gx * strength, -gy * strength, np.ones_like(gx)], -1)
            n[i.sl] = v / np.linalg.norm(v, axis=-1, keepdims=True)
        return n

    def cavity(self, isl, radius, k):
        """Occlusion of recesses from the height field: k = strength per metre of depth below the blurred surface."""
        d = blur(isl.hgt, radius * isl.dx) - isl.hgt
        return sat(1 - np.maximum(d, 0) * k)


# ───────────────────────────── mesh ─────────────────────────────
class Mesh:
    """Triangle soup collected from parts; every part has its own vertices (UV seams are free)."""

    def __init__(self, name):
        self.name = name
        self.parts = []

    def add(self, v, f, uv, group=None, n=None, ink=None, col=None, mat='body', flip=False, out=None):
        """`out`: direction the part must face (vector, or 'away' from the given point (x, y, z, 'from'))."""
        v = np.asarray(v, np.float64).reshape(-1, 3)
        f = np.asarray(f, np.int64).reshape(-1, 3)
        if out is not None:
            a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
            d = np.asarray(out, float) if len(out) == 3 else (a + b + c) / 3 - np.asarray(out[:3], float)
            flip = float((np.cross(b - a, c - a) * d).sum()) < 0
        if flip:
            f = f[:, ::-1]
        k = len(v)
        uv = np.broadcast_to(np.asarray(uv, np.float64), (k, 2)).copy()
        part = dict(v=v, f=f, uv=uv, n=None if n is None else np.asarray(n, np.float64).reshape(-1, 3),
                    ink=np.zeros((k, 2)) if ink is None else np.broadcast_to(np.asarray(ink, np.float64), (k, 2)).copy(),
                    col=np.ones((k, 3)) if col is None else np.broadcast_to(np.asarray(col, np.float64), (k, 3)).copy(),
                    group=group if group is not None else f'_{len(self.parts)}', mat=mat)
        self.parts.append(part)
        return part

    def grid(self, xs, ys, pos, isl, uvf=None, **k):
        """Surface patch: pos(X, Y) → (…, 3) over the tensor grid xs × ys (island coords by default)."""
        X, Y = np.meshgrid(np.asarray(xs, float), np.asarray(ys, float))
        P = pos(X, Y)
        ux, uy = (X, Y) if uvf is None else uvf(X, Y)
        uv = isl.uv(ux, uy) if hasattr(isl, 'uv') else isl
        f = grid_faces(len(ys), len(xs))
        ink = k.pop('ink', None)
        if callable(ink):
            ink = ink(X, Y).reshape(-1, 2)
        return self.add(P.reshape(-1, 3), f, np.asarray(uv).reshape(-1, 2) if np.ndim(uv) > 1 else uv, ink=ink, **k)

    def deform(self, fn):
        for p in self.parts:
            p['v'] = fn(p['v'])

    def build(self):
        """Weld normals per smoothing group and flatten. Returns arrays."""
        groups = {}
        for p in self.parts:
            groups.setdefault(p['group'], []).append(p)
        for ps in groups.values():
            if all(p['n'] is not None for p in ps):
                continue
            V = np.concatenate([p['v'] for p in ps])
            off = np.cumsum([0] + [len(p['v']) for p in ps])
            F = np.concatenate([p['f'] + o for p, o in zip(ps, off)])
            N = weld_normals(V, F)
            for p, o in zip(ps, off):
                p['n'] = N[o:o + len(p['v'])]
        off = np.cumsum([0] + [len(p['v']) for p in self.parts])
        out = dict(
            v=np.concatenate([p['v'] for p in self.parts]), n=np.concatenate([p['n'] for p in self.parts]),
            uv=np.concatenate([p['uv'] for p in self.parts]), ink=np.concatenate([p['ink'] for p in self.parts]),
            col=np.concatenate([p['col'] for p in self.parts]),
            f=np.concatenate([p['f'] + o for p, o in zip(self.parts, off)]),
            fm=np.concatenate([np.full(len(p['f']), i) for i, p in enumerate(self.parts)]),
        )
        mats = []
        for p in self.parts:
            if p['mat'] not in mats:
                mats.append(p['mat'])
        out['mats'] = mats
        out['fmat'] = np.concatenate([np.full(len(p['f']), mats.index(p['mat'])) for p in self.parts])
        # drop degenerate triangles
        a, b, c = (out['v'][out['f'][:, i]] for i in range(3))
        ok = np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-13
        for k in ('f', 'fm', 'fmat'):
            out[k] = out[k][ok]
        return out


def grid_faces(ny, nx):
    i = np.arange(ny * nx).reshape(ny, nx)
    a, b, c, d = i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]
    return np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)])


def weld_normals(V, F, tol=1e-6):
    key = np.round(V / tol).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    fn = np.cross(b - a, c - a)                 # area weighted
    N = np.zeros((inv.max() + 1, 3))
    # angle × area weights keep flats flat next to narrow bevels
    for i, (p, q, r) in enumerate(((a, b, c), (b, c, a), (c, a, b))):
        e1, e2 = q - p, r - p
        cs = (e1 * e2).sum(1) / np.maximum(1e-20, np.linalg.norm(e1, axis=1) * np.linalg.norm(e2, axis=1))
        w = np.arccos(np.clip(cs, -1, 1))[:, None]
        np.add.at(N, inv[F[:, i]], fn * w)
    N /= np.maximum(1e-20, np.linalg.norm(N, axis=1, keepdims=True))
    return N[inv]


def bevel_axis(half, r, seg, inner):
    """Grid coordinates −half…half with `seg` cuts per rounded edge (equal arcs) and given inner cuts."""
    a = np.tan(np.linspace(0, math.pi / 4, seg + 1)) * r            # 0…r measured from the arc start
    e = half - r + a
    return np.unique(np.round(np.concatenate([-e[::-1], np.asarray(inner, float), e]), 9))


def round_pos(p, half, r):
    """Project cube-face points onto a rounded box; returns position, normal."""
    half = np.asarray(half, float)
    q = np.clip(p, -(half - r), half - r)
    d = p - q
    l = np.linalg.norm(d, axis=-1, keepdims=True)
    n = d / np.maximum(l, 1e-12)
    return q + n * r, n


FACES = {  # name: (u axis, v axis, normal axis, sign) seen from outside, u right, v up
    '+x': (np.array([0, 0, -1.0]), np.array([0, 1.0, 0]), np.array([1.0, 0, 0])),
    '-x': (np.array([0, 0, 1.0]), np.array([0, 1.0, 0]), np.array([-1.0, 0, 0])),
    '+y': (np.array([1.0, 0, 0]), np.array([0, 0, -1.0]), np.array([0, 1.0, 0])),
    '-y': (np.array([1.0, 0, 0]), np.array([0, 0, 1.0]), np.array([0, -1.0, 0])),
    '+z': (np.array([1.0, 0, 0]), np.array([0, 1.0, 0]), np.array([0, 0, 1.0])),
    '-z': (np.array([-1.0, 0, 0]), np.array([0, 1.0, 0]), np.array([0, 0, -1.0])),
}


def rounded_box(mesh, half, r, islands, seg=3, cuts=2, center=(0, 0, 0), group=None, faces=None, ink=None, mat='body', deform=None, col=None, uvscale=None):
    """Rounded box with one island (or fixed uv) per face. `islands`: dict face → Island | (u, v)."""
    half = np.asarray(half, float)
    group = group or f'box{len(mesh.parts)}'
    for name, isl in islands.items():
        if faces and name not in faces:
            continue
        U, V, N = FACES[name]
        hu, hv, hn = abs(U @ half), abs(V @ half), abs(N @ half)
        cu = cuts if np.isscalar(cuts) else cuts[0]
        cv_ = cuts if np.isscalar(cuts) else cuts[1]
        xs = bevel_axis(hu, r, seg, np.linspace(-(hu - r), hu - r, int(cu) + 1)) if r > 0 else np.linspace(-hu, hu, int(cu) + 1)
        ys = bevel_axis(hv, r, seg, np.linspace(-(hv - r), hv - r, int(cv_) + 1)) if r > 0 else np.linspace(-hv, hv, int(cv_) + 1)
        X, Y = np.meshgrid(xs, ys)
        P = X[..., None] * U + Y[..., None] * V + hn * N
        if r > 0:
            P, NN = round_pos(P, half, r)
        else:
            NN = np.broadcast_to(N, P.shape)
        P = P + np.asarray(center, float)
        if deform is not None:
            P = deform(P); NN = None
        if hasattr(isl, 'uv'):
            uv = isl.uv(X, Y).reshape(-1, 2)
        else:
            uv = np.asarray(isl, float)
        k = None
        if ink and name in ink:
            k = ink[name](X, Y).reshape(-1, 2)
        mesh.add(P.reshape(-1, 3), grid_faces(len(ys), len(xs)), uv, group=group, n=None if NN is None else NN.reshape(-1, 3), ink=k, mat=mat, col=col)


# ───────────────────────────── rasteriser ─────────────────────────────
@nb.njit
def _raster(S, uv, f, attrs, out, cover, ssm):
    for t in range(f.shape[0]):
        i0, i1, i2 = f[t]
        x0, y0 = uv[i0, 0] * S - 0.5, uv[i0, 1] * S - 0.5
        x1, y1 = uv[i1, 0] * S - 0.5, uv[i1, 1] * S - 0.5
        x2, y2 = uv[i2, 0] * S - 0.5, uv[i2, 1] * S - 0.5
        d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(d) < 1e-12:
            continue
        ax = max(0, int(math.floor(min(x0, x1, x2)))); bx = min(S - 1, int(math.ceil(max(x0, x1, x2))))
        ay = max(0, int(math.floor(min(y0, y1, y2)))); by = min(S - 1, int(math.ceil(max(y0, y1, y2))))
        for y in range(ay, by + 1):
            for x in range(ax, bx + 1):
                w1 = ((x - x0) * (y2 - y0) - (x2 - x0) * (y - y0)) / d
                w2 = ((x1 - x0) * (y - y0) - (x - x0) * (y1 - y0)) / d
                w0 = 1 - w1 - w2
                if w0 >= -1e-4 and w1 >= -1e-4 and w2 >= -1e-4:
                    cover[y, x] = t + 1
                    for k in range(attrs.shape[1]):
                        out[y, x, k] = w0 * attrs[i0, k] + w1 * attrs[i1, k] + w2 * attrs[i2, k]


def raster(m, size):
    """UV-space maps of position and normal plus the triangle id per texel; empty texels take the nearest."""
    at = np.concatenate([m['v'], m['n']], 1).astype(np.float64)
    out = np.zeros((size, size, 6), np.float32); cov = np.zeros((size, size), np.int32)
    _raster(size, m['uv'], m['f'], at, out, cov, 1)
    mask = cov > 0
    idx = ndi.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    out = out[idx[0], idx[1]]
    pos = out[..., :3]
    nrm = out[..., 3:] / np.maximum(1e-9, np.linalg.norm(out[..., 3:], axis=-1, keepdims=True))
    return dict(pos=pos, nrm=nrm, mask=mask, tri=cov[idx[0], idx[1]] - 1, idx=idx)


def metric(m, size):
    """Per-triangle metres per texel along u and v (for turning heights into normals on free-form UVs)."""
    V, UV, F = m['v'], m['uv'] * size, m['f']
    e1, e2 = V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]
    d1, d2 = UV[F[:, 1]] - UV[F[:, 0]], UV[F[:, 2]] - UV[F[:, 0]]
    det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    det = np.where(np.abs(det) < 1e-12, 1e-12, det)
    du = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / det[:, None]
    dv = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) / det[:, None]
    return du, dv


def normals_from_height(h, m, r, size, strength=1.0):
    """Height (metres, atlas space) → tangent normals using the mesh's own metric (free-form unwraps)."""
    du, dv = metric(m, size)
    lu = np.linalg.norm(du, axis=1)[r['tri']].astype(np.float32)
    lv = np.linalg.norm(dv, axis=1)[r['tri']].astype(np.float32)
    gx = cv2.Scharr(h, cv2.CV_32F, 1, 0) / 32
    gy = cv2.Scharr(h, cv2.CV_32F, 0, 1) / 32
    v = np.stack([-gx / np.maximum(lu, 1e-6) * strength, -gy / np.maximum(lv, 1e-6) * strength, np.ones_like(gx)], -1)
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


# ───────────────────────────── Blender ─────────────────────────────
def reset():
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.render.threads_mode = 'FIXED'
    sc.render.threads = 2
    sc.world = bpy.data.worlds.new('w')
    return sc


def to_blender(m, name='prop', select=True):
    """Mesh arrays → object. Blender is Z up: (x, y, z) → (x, −z, y). UV v is flipped back to bottom-left."""
    import bpy
    me = bpy.data.meshes.new(name)
    v = m['v']; f = m['f']
    me.vertices.add(len(v)); me.vertices.foreach_set('co', np.stack([v[:, 0], -v[:, 2], v[:, 1]], -1).astype(np.float32).ravel())
    me.loops.add(len(f) * 3); me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel())
    me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, len(f) * 3, 3, dtype=np.int32))
    me.polygons.foreach_set('loop_total', np.full(len(f), 3, np.int32))
    uvl = me.uv_layers.new(name='UVMap')
    uv = m['uv'][f.ravel()]
    uvl.data.foreach_set('uv', np.stack([uv[:, 0], 1 - uv[:, 1]], -1).astype(np.float32).ravel())
    if 'fmat' in m:
        me.polygons.foreach_set('material_index', m['fmat'].astype(np.int32))
    me.update(calc_edges=True)
    n = m['n']
    me.normals_split_custom_set_from_vertices(np.stack([n[:, 0], -n[:, 2], n[:, 1]], -1).astype(np.float32).tolist())
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    if select:
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
    return o


def from_blender(o, tris=True):
    """Evaluated object → dict(v, f, n per vertex) in game axes (no UV)."""
    import bpy
    dg = bpy.context.evaluated_depsgraph_get()
    me = o.evaluated_get(dg).to_mesh()
    me.calc_loop_triangles()
    v = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
    f = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('vertices', f); f = f.reshape(-1, 3)
    M = np.array(o.matrix_world)
    v = v @ M[:3, :3].T + M[:3, 3]
    return np.stack([v[:, 0], v[:, 2], -v[:, 1]], -1).astype(np.float64), f.astype(np.int64)


def _bake_image(o, img_name, size, setup, bake_type, samples, margin=0):
    import bpy
    sc = bpy.context.scene
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    img = bpy.data.images.new(img_name, size, size, float_buffer=True, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    mat = bpy.data.materials.new('bake')
    mat.use_nodes = True
    nt = mat.node_tree
    tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = img
    if setup:
        setup(nt)
    nt.nodes.active = tn
    o.data.materials.clear()
    o.data.materials.append(mat)
    o.data.polygons.foreach_set('material_index', np.zeros(len(o.data.polygons), np.int32))
    sc.render.bake.margin = margin
    sc.render.bake.use_clear = True
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    kw = {}
    if bake_type == 'EMIT':
        kw = {}
    bpy.ops.object.bake(type=bake_type, margin=margin, **kw)
    a = np.empty(size * size * 4, np.float32); img.pixels.foreach_get(a)
    return a.reshape(size, size, 4)[::-1, :, :3].copy()


def bake_ao(m, size, distance=0.1, samples=48, extra=None, inside=False, apart=()):
    """Cycles ambient occlusion in UV space (0‥1). `extra`: occluder meshes, `inside` = thickness instead,
    `apart`: material slots that must not darken the rest (thin stickers, tape): baked on their own."""
    import bpy
    reset()
    if apart:
        m = dict(m, v=m['v'].copy())
        for i, s in enumerate(apart):
            m['v'][np.unique(m['f'][m['fmat'] == m['mats'].index(s)])] += (i + 1) * 100.0
    o = to_blender(m)
    for e in extra or []:
        to_blender(e, 'occ', select=False)

    def setup(nt):
        ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
        ao.inputs['Distance'].default_value = distance
        ao.samples = 16
        ao.inside = inside
        em = nt.nodes.new('ShaderNodeEmission')
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        nt.links.new(ao.outputs['AO'], em.inputs['Color'])
        nt.links.new(em.outputs[0], out.inputs['Surface'])
    a = _bake_image(o, 'ao', size, setup, 'EMIT', max(1, samples // 8))[..., 0]
    return a


def bake_edges(m, size, radius=0.002, samples=24):
    """1 on convex edges, 0 on flats (difference between the shading normal and a bevelled normal)."""
    import bpy
    reset()
    o = to_blender(m)

    def setup(nt):
        bev = nt.nodes.new('ShaderNodeBevel'); bev.inputs['Radius'].default_value = radius; bev.samples = 8
        geo = nt.nodes.new('ShaderNodeNewGeometry')
        dot = nt.nodes.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'
        em = nt.nodes.new('ShaderNodeEmission')
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        nt.links.new(bev.outputs[0], dot.inputs[0]); nt.links.new(geo.outputs['Normal'], dot.inputs[1])
        nt.links.new(dot.outputs['Value'], em.inputs['Color']); nt.links.new(em.outputs[0], out.inputs['Surface'])
    a = _bake_image(o, 'edge', size, setup, 'EMIT', max(1, samples // 8))[..., 0]
    return sat(1 - a)


def fill_empty(a, idx):
    return a[idx[0], idx[1]]


def denoise(a, sigma=1.0, eps=0.1):
    """Edge-preserving smoothing of a noisy 0‥1 bake."""
    return cv2.bilateralFilter(a.astype(np.float32), 5, eps, sigma * 2)


# ───────────────────────────── output ─────────────────────────────
def out_dir():
    d = os.environ.get('PROPS_OUT', '/tmp/props-raw')
    os.makedirs(d, exist_ok=True)
    return d


def save_maps(name, atlas, ao, normal=None, extra_occ=True):
    """<name>.albedo.png (sRGB), .normal.png, .orm.png"""
    d = out_dir()
    cv2.imwrite(f'{d}/{name}.albedo.png', to_srgb8(atlas.alb)[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 3])
    n = atlas.normal() if normal is None else normal
    cv2.imwrite(f'{d}/{name}.normal.png', np.clip(np.rint(n * 127.5 + 127.5), 0, 255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 3])
    occ = sat(ao * atlas.occ)
    orm = np.stack([occ, sat(atlas.rgh), sat(atlas.met)], -1)
    cv2.imwrite(f'{d}/{name}.orm.png', np.clip(np.rint(orm * 255), 0, 255).astype(np.uint8)[..., ::-1], [cv2.IMWRITE_PNG_COMPRESSION, 3])


def save_mesh(name, m, info=None):
    """Raw arrays for scripts/gfx/props.mjs: <name>.bin + <name>.json (one primitive per material slot)."""
    d = out_dir()
    v = m['v']
    blob = b''
    prims = []
    for k, slot in enumerate(m['mats']):
        f = m['f'][m['fmat'] == k]
        used, inv = np.unique(f.ravel(), return_inverse=True)
        idx = inv.reshape(-1).astype(np.uint32)
        rec = {'slot': slot, 'vertices': int(len(used)), 'indices': int(len(idx))}
        for key, arr, ty in (('position', v[used], np.float32), ('normal', m['n'][used], np.float32), ('uv', m['uv'][used], np.float32),
                             ('ink', m['ink'][used], np.float32), ('color', m['col'][used], np.float32)):
            rec[key] = len(blob)
            blob += arr.astype(ty).tobytes()
        rec['index'] = len(blob)
        blob += idx.tobytes()
        prims.append(rec)
    with open(f'{d}/{name}.bin', 'wb') as fh:
        fh.write(blob)
    lo, hi = v.min(0), v.max(0)
    js = {'name': name, 'prims': prims, 'min': lo.tolist(), 'max': hi.tolist(), 'info': info or {}}
    with open(f'{d}/{name}.json', 'w') as fh:
        json.dump(js, fh, indent=1)
    print(f'{name}: {len(m["f"])} tris, {len(v)} verts, bounds {np.round(lo, 4).tolist()} {np.round(hi, 4).tolist()}')


# ───────────────────────────── Cycles look check ─────────────────────────────
def preview(name, m, views, size=(900, 700), samples=48, floor=None, suffix=''):
    """Quick studio render with the painted maps (no runtime ink)."""
    import bpy
    d = out_dir()
    sc = reset()
    o = to_blender(m)
    mat = bpy.data.materials.new('p'); mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')

    def tex(kind, cs):
        t = nt.nodes.new('ShaderNodeTexImage')
        im = bpy.data.images.load(f'{d}/{name}.{kind}.png', check_existing=False)
        im.colorspace_settings.name = cs
        t.image = im
        return t
    a = tex('albedo', 'sRGB'); nt.links.new(a.outputs[0], bsdf.inputs['Base Color'])
    r = tex('orm', 'Non-Color'); s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(r.outputs[0], s.inputs[0])
    nt.links.new(s.outputs[1], bsdf.inputs['Roughness']); nt.links.new(s.outputs[2], bsdf.inputs['Metallic'])
    n = tex('normal', 'Non-Color')
    sp = nt.nodes.new('ShaderNodeSeparateColor'); inv = nt.nodes.new('ShaderNodeMath'); inv.operation = 'SUBTRACT'; inv.inputs[0].default_value = 1
    cb = nt.nodes.new('ShaderNodeCombineColor')
    nt.links.new(n.outputs[0], sp.inputs[0]); nt.links.new(sp.outputs[0], cb.inputs[0]); nt.links.new(sp.outputs[1], inv.inputs[1])
    nt.links.new(inv.outputs[0], cb.inputs[1]); nt.links.new(sp.outputs[2], cb.inputs[2])
    nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(cb.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], bsdf.inputs['Normal'])
    o.data.materials.clear(); o.data.materials.append(mat)
    o.data.polygons.foreach_set('material_index', np.zeros(len(o.data.polygons), np.int32))
    R = float(np.linalg.norm(m['v'].max(0) - m['v'].min(0))) / 2
    z0 = m['v'][:, 1].min() if floor is None else floor
    bpy.ops.mesh.primitive_plane_add(size=R * 40, location=(0, 0, z0))
    fl = bpy.context.object
    fm = bpy.data.materials.new('f'); fm.use_nodes = True
    fb = next(q for q in fm.node_tree.nodes if q.type == 'BSDF_PRINCIPLED'); fb.inputs['Base Color'].default_value = (0.42, 0.40, 0.38, 1); fb.inputs['Roughness'].default_value = 0.6
    fl.data.materials.append(fm)
    sc.world.use_nodes = True
    bg = next(q for q in sc.world.node_tree.nodes if q.type == 'BACKGROUND'); bg.inputs[0].default_value = (0.75, 0.82, 0.95, 1); bg.inputs[1].default_value = 0.45

    def area(loc, sz, e, col):
        L = bpy.data.lights.new('a', 'AREA'); L.size = sz * R; L.energy = e * R * R; L.color = col
        ob = bpy.data.objects.new('a', L); sc.collection.objects.link(ob); ob.location = [c * R for c in loc]
        import mathutils
        ob.rotation_euler = (mathutils.Vector((0, 0, 0)) - ob.location).to_track_quat('-Z', 'Y').to_euler()
    area((-3.5, -3, 4.5), 2.2, 330, (1.0, 0.94, 0.86))
    area((4, -1.5, 2.0), 1.5, 80, (0.8, 0.9, 1.0))
    area((0.5, 4, 3.5), 2, 110, (1, 1, 1))
    cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    cam.clip_start = 0.001
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = 'AgX'
    import mathutils
    for i, vw in enumerate(views):
        eye = vw['eye']; at = vw.get('at', (0, 0, 0)); cam.lens = vw.get('lens', 50)
        e = mathutils.Vector((eye[0], -eye[2], eye[1])); t = mathutils.Vector((at[0], -at[2], at[1]))
        co.location = e
        co.rotation_euler = (t - e).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = f'{d}/preview/{name}{suffix}-{i}.png'
        bpy.ops.render.render(write_still=True)


# ───────────────────────────── runtime print regions ─────────────────────────────
class Ink:
    """Second UV set: maps parts of the surface into the runtime print canvas (spot-colour masks).

    regions: name → (x, y, w, h) in 0‥1 of the canvas, top-left origin; `size` metres (w, h) of the printed area."""

    def __init__(self, aspect, regions):
        self.aspect, self.regions = aspect, regions

    def uv(self, name, w, h, inset=0.002):
        rx, ry, rw, rh = self.regions[name]

        def f(X, Y):
            u = np.clip(np.asarray(X) / w + 0.5, 0, 1)
            v = np.clip(0.5 - np.asarray(Y) / h, 0, 1)
            return np.stack([rx + np.clip(u * rw, inset, rw - inset), ry + np.clip(v * rh, inset, rh - inset)], -1)
        return f

    def info(self):
        return {'aspect': self.aspect, 'regions': {k: list(v) for k, v in self.regions.items()}}


def cdt_panel(outline_pts, holes, inner_pts):
    """Constrained Delaunay triangulation of a planar panel with holes. Returns (points, faces) CCW."""
    import bpy  # noqa: F401  (makes mathutils importable)
    from mathutils import Vector
    from mathutils.geometry import delaunay_2d_cdt
    pts = [Vector(p) for p in outline_pts]
    n0 = len(pts)
    edges = [(i, (i + 1) % n0) for i in range(n0)]
    for h in holes:
        o = len(pts)
        pts += [Vector(p) for p in h]
        edges += [(o + i, o + (i + 1) % len(h)) for i in range(len(h))]
    pts += [Vector(p) for p in inner_pts]
    v, _, f, _, _, _ = delaunay_2d_cdt(pts, edges, [], 1, 1e-7)
    V = np.array([[p.x, p.y] for p in v]); F = np.array(f)
    c = V[F].mean(1)
    keep = np.ones(len(F), bool)
    for h in holes:
        keep &= ~in_poly(c, np.asarray(h))
    keep &= in_poly(c, np.asarray(outline_pts))
    F = F[keep]
    a = V[F]
    area = (a[:, 1, 0] - a[:, 0, 0]) * (a[:, 2, 1] - a[:, 0, 1]) - (a[:, 2, 0] - a[:, 0, 0]) * (a[:, 1, 1] - a[:, 0, 1])
    F[area < 0] = F[area < 0][:, ::-1]
    return V, F[np.abs(area) > 1e-14]


def in_poly(p, poly):
    x, y = p[:, 0], p[:, 1]
    x0, y0 = poly[:, 0], poly[:, 1]
    x1, y1 = np.roll(x0, -1), np.roll(y0, -1)
    r = np.zeros(len(p), bool)
    for a, b, c, d in zip(x0, y0, x1, y1):
        cond = (b > y) != (d > y)
        with np.errstate(divide='ignore', invalid='ignore'):
            r ^= cond & (x < (c - a) * (y - b) / (d - b + 1e-30) + a)
    return r


def stadium(cx, cy, hl, hh, n=10):
    """Rounded slot outline (counter-clockwise)."""
    a = np.linspace(-math.pi / 2, math.pi / 2, n + 1)
    r = [(cx + hl - hh + hh * math.cos(t), cy + hh * math.sin(t)) for t in a]
    l = [(cx - hl + hh - hh * math.cos(t), cy - hh * math.sin(t)) for t in a]
    return np.array(r + l)


def cavity_h(h, px, k):
    """0‥1 occlusion of dips in a height field (metres): k per metre below the blurred surface."""
    return sat(1 - np.maximum(blur(h, px) - h, 0) * k)
