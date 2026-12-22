"""Living things: pot plants, troughs, hanging plants, trees and green walls.

    plant planter hangingPlant tree greenWall        (tallPlant: plants.py)

Every species has its own habit: how the stems leave the soil, how leaves sit on them, how they droop. Leaves are
instanced prototypes in the two-sided, translucent `leaf` slot: lamina() cuts them from a curved surface and spends its
few triangles on the outline. Moss, hedges and the ground of green walls are lumpy skins in `boucle`. Variants wrap;
tables in the docstrings.
"""
from __future__ import annotations

import math

import numpy as np

from kit import *
from kit.geo import _rot_matrix

# bark = (slot, multiplier): cast concrete is as smooth, pale and pocked as a ficus, bleached walnut grain has the fissures of old wood
FICUS_BARK = ('concrete', (1.22, 1.20, 1.10))
OLIVE_BARK = ('walnut', (1.55, 2.55, 3.95))
BROWN_BARK = ('walnut', (1.15, 1.75, 2.45))
BIRCH_BARK = ('concrete', (3.05, 3.15, 3.25))
TERRA = '#b5613f'


# ═════════════════════════════ leaves ═════════════════════════════

class Leaves:
    """Collects thousands of leaves as instances of a few prototypes and writes them as one mesh.

    add(proto, at, yaw, pitch, roll, size, color); `swell` = (centre, radii, amount) bends the normals towards those of an
    ellipsoid, which lights a crown as one soft mass instead of glitter."""

    def __init__(self, k: Kit, base=1.0):
        self.k = k
        self.V, self.N, self.L, self.U, self.C = [], [], [], [], []
        self.base = base
        self._cache: dict[int, tuple] = {}

    def add(self, g: Geo, at, yaw=0.0, pitch=0.0, roll=0.0, size=1.0, color=(1, 1, 1), M=None) -> None:
        c = self._cache.get(id(g))
        if c is None:
            t = g.triangulate()
            n = g.corner_normals()
            vn = np.zeros_like(g.v)
            np.add.at(vn, g.lv, n)
            vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-9)
            vu = np.zeros((len(g.v), 2))
            vu[g.lv] = g.uv
            c = self._cache[id(g)] = (g.v, vn, g.lv[t], vu, g)
        v, n, tri, uv, _ = c
        R = _rot_matrix(-pitch, yaw, roll) if M is None else M
        s = np.asarray(size, float)
        self.V.append((v * s) @ R.T + np.asarray(at, float))
        self.N.append(n @ R.T)
        self.L.append(tri)
        self.U.append(uv)
        self.C.append(np.broadcast_to(np.asarray(color, float) * self.base, (len(v), 3)))      # one colour, or one per vertex

    @property
    def tris(self) -> int:
        return sum(len(t) for t in self.L)

    def limit(self, tris: int) -> None:
        """Thin out evenly to a triangle budget (large boxes)."""
        f = tris / max(1, self.tris)
        if f < 1:
            keep = [i for i in range(len(self.V)) if int((i + 1) * f) > int(i * f)]
            for a in ('V', 'N', 'L', 'U', 'C'):
                setattr(self, a, [getattr(self, a)[i] for i in keep])

    def thin_hidden(self, W: float) -> int:
        """Drop leaves of a wall (facing +Z, repeating every W) that nobody in front of it can see behind the others."""
        from mathutils import Vector
        from mathutils.bvhtree import BVHTree
        V, _, T, _, _ = self.arrays()
        own = np.repeat(np.arange(len(self.L)), [len(t) for t in self.L])
        n, m = len(V), len(T)
        P = np.concatenate([V, V + (W, 0, 0), V - (W, 0, 0)])
        bvh = BVHTree.FromPolygons(P.tolist(), np.concatenate([T, T + n, T + 2 * n]).tolist(), all_triangles=True)
        dirs = [Vector((math.sin(a) * math.cos(b), math.sin(b), math.cos(a) * math.cos(b))) for a, b in ((0, 0), (0.5, 0.1), (-0.5, 0.1), (0.1, 0.45), (-0.1, -0.45), (0.95, -0.1), (-0.95, -0.1), (0.7, 0.5), (-0.7, 0.5))]
        cen = V[T].mean(1)
        seen = np.zeros(len(self.L), bool)
        for i in range(m):
            o = int(own[i])
            if seen[o]:
                continue
            c = Vector(cen[i])
            for d in dirs:
                hit = bvh.ray_cast(c + d * 6e-4, d)
                if hit[2] is None or own[hit[2] % m] == o and bvh.ray_cast(hit[0] + d * 6e-4, d)[2] is None:
                    seen[o] = True
                    break
        for a in ('V', 'N', 'L', 'U', 'C'):
            setattr(self, a, [q for q, s in zip(getattr(self, a), seen) if s])
        return int((~seen).sum())

    def arrays(self):
        o = np.concatenate([[0], np.cumsum([len(v) for v in self.V])])
        return (np.concatenate(self.V), np.concatenate(self.N), np.concatenate([t + a for t, a in zip(self.L, o)]), np.concatenate(self.U), np.concatenate(self.C))

    def flush(self, swell=None, inside=None, shape=None) -> None:
        """inside(points) → multiplier of the colour (deep in the crown = darker); shape(points) → moved points."""
        if not self.V:
            return
        V, N, L, U, C_ = self.arrays()
        if shape is not None:
            V = shape(V)
        if swell is not None:
            c, r, amt = swell
            e = (V - np.asarray(c)) / np.asarray(r, float) ** 2
            e /= np.maximum(np.linalg.norm(e, axis=1, keepdims=True), 1e-9)
            s = np.sign((N * e).sum(1, keepdims=True))
            s[s == 0] = 1
            N = N * (1 - amt) + e * s * amt      # keep the side the blade faces
            N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        if inside is not None:
            C_ = C_ * inside(V)[:, None]
        lv = L.ravel()
        g = Geo(V, lt=np.full(len(L), 3), lv=lv, uv=U[lv], nrm=N[lv], soft=True, sharp=80)
        cc = C_[lv]
        self.k.add('leaf', g, uv='keep', color=(1, 1, 1), cull=False, crevice=0, vcol=lambda p, n: cc)


# Half outlines (x, z), base → tip; x = 1 is half the width of the blade, z = 0 the joint with the stalk, z = 1 the tip.
OUTLINE: dict[str, list[tuple[float, float]]] = {
    'ficus': [(0, 0), (.32, .05), (.76, .18), (1, .38), (.86, .60), (.50, .80), (.15, .925), (0, 1)],
    'oval': [(0, 0), (.42, .045), (.80, .17), (1, .40), (.97, .60), (.74, .80), (.34, .935), (.07, .975), (0, 1)],
    'lance': [(0, 0), (.36, .06), (.80, .20), (1, .38), (.86, .59), (.52, .79), (.17, .935), (0, 1)],
    'paddle': [(0, 0), (.50, .045), (.86, .15), (1, .34), (.97, .58), (.76, .79), (.38, .935), (0, 1)],
    'heart': [(0, 0), (.30, -.10), (.74, -.10), (1, .09), (.97, .31), (.70, .57), (.33, .81), (.08, .945), (0, 1)],
    'arrow': [(0, 0), (.22, -.12), (.62, -.17), (.95, -.03), (1, .18), (.80, .47), (.44, .76), (.12, .94), (0, 1)],
    'calathea': [(0, 0), (.34, .02), (.72, .10), (.98, .32), (1, .52), (.86, .74), (.52, .92), (.14, .985), (0, 1)],
    # lobed ones are taken point by point
    'ivy': [(0, 0), (.24, -.14), (.60, -.11), (.62, .09), (1, .30), (.60, .42), (.44, .63), (0, 1)],
    'ivy6': [(0, 0), (.48, -.13), (.66, .08), (1, .30), (.48, .50), (0, 1)],
    'heuchera': [(0, 0), (.24, -.19), (.60, -.15), (.72, .00), (.98, .10), (.94, .36), (.86, .62), (.55, .72), (.34, .94), (0, 1)],
    'birch': [(0, 0), (.92, .15), (.80, .44), (.26, .80), (0, 1)],
    'kite': [(0, 0), (1, .42), (0, 1)],
    'lens': [(0, 0), (.86, .30), (.80, .68), (0, 1)],
    'lens3': [(0, 0), (.78, .20), (1, .48), (.72, .80), (0, 1)],
}


def _margin(half, n: int) -> np.ndarray:
    """n + 1 points on a smooth curve through the outline, closer together where it turns."""
    p = np.asarray(half, float)
    if not n:
        return p
    c = catmull(np.column_stack([p[:, 0], np.zeros(len(p)), p[:, 1]]), 12)[:, [0, 2]]
    d = np.diff(c * (0.6, 1), axis=0)
    ln = np.linalg.norm(d, axis=1)
    a = np.unwrap(np.arctan2(d[:, 1], d[:, 0]))
    turn = np.concatenate([[0], np.abs(np.diff(a))])
    w = np.concatenate([[0], np.cumsum(ln / ln.sum() + 1.1 * turn / max(turn.sum(), 1e-6))])
    q = np.linspace(0, w[-1], n + 1)
    return np.stack([np.interp(q, w, c[:, 0]), np.interp(q, w, c[:, 1])], 1)


class Bend:
    """The surface a flat blade is laid on: (x, z) of the flat leaf → point. fold = V along the rib (°), droop = bend of the rib
    over the whole length (°), curl = more of it at the tip, wave = ripple of the margin (share of the width), twist (°), cup > 0
    lets the margin fall again, sweep = the rib runs in a sideways arc (sickle)."""

    def __init__(self, hw: float, fold=14.0, droop=35.0, curl=0.0, wave=0.0, nwave=2.6, twist=0.0, cup=0.35, sweep=0.0, seed=0):
        self.hw, self.fold, self.wave, self.nw, self.tw, self.cup, self.sw = hw, math.tan(fold * DEG), wave, nwave, twist * DEG, cup, sweep
        rng = np.random.default_rng(seed + 3)
        self.ph = rng.uniform(0, TAU, 2)
        self.t = np.linspace(0, 1, 65)
        self.a = (droop * self.t ** 1.15 + curl * self.t ** 4) * DEG
        self.cz = np.concatenate([[0], np.cumsum(np.cos((self.a[1:] + self.a[:-1]) / 2)) / 64])
        self.cy = np.concatenate([[0], -np.cumsum(np.sin((self.a[1:] + self.a[:-1]) / 2)) / 64])

    def __call__(self, q: np.ndarray) -> np.ndarray:
        x, z = q[:, 0], q[:, 1]
        a = np.interp(z, self.t, self.a)
        c = np.stack([np.zeros(len(z)), np.interp(z, self.t, self.cy), np.interp(z, self.t, self.cz) + np.minimum(z, 0)], 1)
        f = np.abs(x) / self.hw
        h = np.abs(x) * self.fold * (1 - self.cup * f) + np.maximum(-z, 0) * 0.25
        if self.wave:
            h = h + self.wave * 2 * self.hw * f ** 2 * np.sin(z * self.nw * TAU + np.where(x < 0, self.ph[0], self.ph[1]))
        t = self.tw * np.clip(z, 0, 1)
        x2, h2 = x * np.cos(t) - h * np.sin(t), x * np.sin(t) + h * np.cos(t)
        x2 = x2 + self.sw * np.sin(np.clip(z, 0, 1) * math.pi)
        return c + np.stack([x2, h2 * np.cos(a), h2 * np.sin(a)], 1)

    def normal(self, q: np.ndarray) -> np.ndarray:
        e = 0.012
        ex, ez = np.array([e * self.hw * 2, 0]), np.array([0, e])
        n = np.cross(self(q + ez) - self(q - ez), self(q + ex) - self(q - ex))
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def _zip(A: list[int], B: list[int], za, zb) -> list[tuple[int, int, int]]:
    """Triangles between two chains that share their ends or start side by side."""
    F, i, j = [], 0, 0
    while i < len(A) - 1 or j < len(B) - 1:
        if j == len(B) - 1 or (i < len(A) - 1 and za[i + 1] <= zb[j + 1]):
            F.append((A[i], A[i + 1], B[j]))
            i += 1
        else:
            F.append((A[i], B[j + 1], B[j]))
            j += 1
    return [f for f in F if len(set(f)) == 3]


def lamina(shape, ratio: float, n=5, mid=2, rows=0, *, base=0.0, **bend) -> Geo:
    """Blade of unit length: `n` steps along each margin, `mid` along the rib, `rows` = 1 adds a line between them (big
    leaves). Few triangles, spent where the silhouette turns; the shading normals come from the curved surface itself.
    n = 0 takes the outline point by point. Triangles: about 2 (n + mid − 1), with rows 2 (3 n + mid − 4)."""
    hw = ratio / 2
    O = _margin(OUTLINE[shape] if isinstance(shape, str) else shape, n) * (hw, 1)
    zmin = min(0.0, float(O[:, 1].min()))
    zm = np.linspace(0, 1, mid + 1)
    Q = [(0.0, z) for z in zm]                       # the rib; joint and tip are shared by all chains
    F: list[tuple[int, int, int]] = []
    mono = np.maximum.accumulate(O[:, 1])
    for s in (-1, 1):
        o = len(Q)
        Q += [(s * x, z) for x, z in O[1:-1]]
        B = [0] + list(range(o, o + len(O) - 2)) + [mid]
        zb = mono
        if rows:
            o2 = len(Q)
            inner = [(s * x * 0.52, z * (0.94 if z < 0 else 1.0) + 0.02 * (1 - z)) for x, z in O[1:-1]]
            Q += inner
            Cc = [0] + list(range(o2, o2 + len(inner))) + [mid]
            f = []
            for i in range(len(B) - 1):
                f += [t for t in ((Cc[i], Cc[i + 1], B[i]), (Cc[i + 1], B[i + 1], B[i])) if len(set(t)) == 3]
            f += _zip(list(range(mid + 1)), Cc, zm, zb)
        else:
            f = _zip(list(range(mid + 1)), B, zm, zb)
        F += f if s > 0 else [t[::-1] for t in f]
    q = np.array(Q, float)
    sf = Bend(hw, **bend)
    nn = sf.normal(q)
    # on the rib both flanks meet: average them
    rib = q[:, 0] == 0
    e = np.array([hw * 0.08, 0])
    nn[rib] = sf.normal(q[rib] + e) + sf.normal(q[rib] - e)
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-12)
    F_ = np.array(F, int)
    p = sf(q)
    fn = np.cross(p[F_[:, 1]] - p[F_[:, 0]], p[F_[:, 2]] - p[F_[:, 0]])
    if (fn * nn[F_[:, 0]]).sum() < 0:
        F_ = F_[:, ::-1]
    if nn[:, 1].mean() < 0:
        nn = -nn
        F_ = F_[:, ::-1]
    uv = np.stack([0.5 + 0.47 * q[:, 0] / hw, 0.01 + 0.98 * (q[:, 1] - zmin) / (1 - zmin)], 1)
    lv = F_.ravel()
    return Geo(p - (0, 0, base), lt=np.full(len(F_), 3), lv=lv, uv=uv[lv], nrm=nn[lv], soft=True, sharp=80)


def set_of(shape, ratio, n=5, mid=2, rows=0, *, folds=(8, 14, 20), droops=(20, 45, 70), **kw) -> list[Geo]:
    """A few differently bent copies of one leaf."""
    return [lamina(shape, ratio, n, mid, rows, fold=f, droop=d, seed=i, **kw) for i, (f, d) in enumerate(zip(folds, droops))]


def zebra(ratio: float, bands=8, *, light=0.42, **bend) -> tuple[Geo, np.ndarray]:
    """Calathea blade painted along its side veins: every stripe is its own strip of surface, so the edges stay crisp.
    Returns (geometry, tone per vertex): 0 dark, 1 stripe, 2 rib, 3 margin."""
    hw = ratio / 2
    dense = _margin(OUTLINE['calathea'], 80)
    half = lambda z: np.interp(z, dense[:, 1], dense[:, 0]) * hw
    sf = Bend(hw, **bend)
    Q, F, T = [], [], []

    def strip(rows_, tone):
        o, m = len(Q), len(rows_[0])
        for r in rows_:
            Q.extend(r)
            T.extend([tone] * m)
        for i in range(len(rows_) - 1):
            for j in range(m - 1):
                a = o + i * m + j
                F.extend([(a, a + m, a + m + 1), (a, a + m + 1, a + 1)])
    cut = 0.88
    zs = [0.035]
    for b in range(bands):
        p = 0.925 / bands * (1.12 - 0.24 * b / (bands - 1))
        zs += [zs[-1] + p * (1 - light), zs[-1] + p]
    zs = np.array(zs) / zs[-1] * 0.955
    for s in (-1, 1):
        def line(z):                                 # a side vein leaves the rib and bends towards the tip
            r = []
            for a in (0.045, 0.32, 0.62, cut):
                zz = min(0.985, z + 0.20 * a ** 1.35 * (1 - 0.55 * z))
                r.append((s * max(0.004, a * half(zz)), zz))
            return r
        for i in range(len(zs) - 1):
            strip([line(zs[i]), line(zs[i + 1])], i % 2)
        v0 = line(zs[0])
        z1 = v0[-1][1]                               # the first vein meets the margin here
        rz = np.concatenate([[0.012, 0.035, 0.07], np.linspace(z1, 0.93, 9), [0.965]])
        lo = [(0.0, 0.0)] + [(s * cut * half(z), z) for z in rz] + [(0.0, 0.992)]
        out = [(0.0, 0.0)] + [(s * half(z), z) for z in rz] + [(0.0, 1.0)]
        strip([lo, out], 3)
        o = len(Q)                                   # the corner below the first vein
        fan = [(0.0, 0.0), *v0[:-1], (s * cut * half(z1), z1), *[(s * cut * half(z), z) for z in (0.07, 0.035, 0.012)]]
        Q.extend(fan)
        T.extend([0] * len(fan))
        F.extend((o, o + j, o + j + 1) for j in range(1, len(fan) - 1))
    strip([[(-0.045 * half(z) - 0.0012, z), (0.045 * half(z) + 0.0012, z)] for z in np.linspace(0.0, 0.975, 7)], 2)
    q = np.array(Q, float)
    p, nn = sf(q), sf.normal(q + np.where(np.abs(q[:, :1]) < 1e-4, np.array([[1e-3, 0]]), 0))
    if nn[:, 1].mean() < 0:
        nn = -nn
    F_ = np.array([f for f in F if len(set(f)) == 3], int)
    fn = np.cross(p[F_[:, 1]] - p[F_[:, 0]], p[F_[:, 2]] - p[F_[:, 0]])
    ok = np.linalg.norm(fn, axis=1) > 1e-9
    F_, fn = F_[ok], fn[ok]
    bad = (fn * nn[F_[:, 0]]).sum(1) < 0
    F_[bad] = F_[bad][:, ::-1]
    uv = np.stack([0.5 + 0.47 * q[:, 0] / hw, 0.01 + 0.98 * np.clip(q[:, 1], 0, 1)], 1)
    lv = F_.ravel()
    return Geo(p, lt=np.full(len(F_), 3), lv=lv, uv=uv[lv], nrm=nn[lv], soft=True, sharp=80), np.array(T)


def green(k: Kit, base, amount=0.14, warm=0.10) -> np.ndarray:
    """A leaf's own colour. The slot lifts what it gets (light comes through the blade), so the palette is kept a little
    greyer and bluer than it should end up: straight from the hex, young leaves turn neon in the sun."""
    c = np.array(lin(base).rgb)
    y = c @ np.array([0.2126, 0.7152, 0.0722])
    c = (y + (c - y) * 0.84) * np.array([0.98, 0.94, 1.10])
    s = 1 + k.r(-amount, amount)
    return c * s * np.array([1 + k.r(-warm, warm * 1.4), 1.0, 1 + k.r(-warm, warm * 0.6)])


def stalk(k: Kit, pts, r0, r1, color='#5d7f3a', seg=5, smooth=3, slot='paint', cr=0.4) -> None:
    k.add(slot, foliage.stem(pts, r0, r1, seg, smooth), color=color, cull=False, crevice=cr)


def reach(yaw_deg, px, pz, want, R) -> float:
    """Largest factor ≤ 1 that keeps a leaf of horizontal extent `want` from (px, pz) inside radius R."""
    a = math.radians(yaw_deg)
    dx, dz = math.sin(a), math.cos(a)
    b = px * dx + pz * dz
    c = px * px + pz * pz - R * R
    return min(1.0, max(0.2, (-b + math.sqrt(max(0.0, b * b - c))) / max(want, 1e-6)))


# ═════════════════════════════ pots ═════════════════════════════

def _uncut(k: Kit, geo: Geo) -> tuple[float, float]:
    """Texture offset for concrete things below about 2 m: the set has a saw cut every 2.4 m, which must not cross a pot."""
    m = min(1.1, float(np.abs(geo.v).max()))
    return 1.2 + k.r(-1, 1) * (1.12 - m), 1.2 + k.r(-1, 1) * (1.12 - m)


def cast(k: Kit, geo: Geo, *a, **kw) -> None:
    k.add('concrete', geo, *a, uvo=_uncut(k, geo), **kw)


def kit_pot(k: Kit, r: float, h: float, style: str, color: Col) -> float:
    """foliage.pot() with the same care for its concrete."""
    add = k.add

    def put(slot, geo, *a, **kw):
        if slot == 'concrete':
            kw['uvo'] = _uncut(k, geo)
        return add(slot, geo, *a, **kw)
    k.add = put      # type: ignore[method-assign]
    try:
        return foliage.pot(k, r, h, style, color)
    finally:
        del k.add


def vessel(k: Kit, r: float, h: float, style: str, color: Col, seg=36) -> float:
    """Pot with rim radius r standing on y = 0 of the frame. Returns the soil height."""
    c = lin(color)
    t = max(0.007, r * 0.05)
    if style == 'terracotta':
        s = r * 0.86
        cast(k, lathe([(0, 0.0), (s * 0.94, 0.0), (s, 0.004), (s * 1.02, h * 0.085), (s * 0.97, h * 0.10), (s * 0.93, h * 0.05), (0, h * 0.05)], seg, sharp=32), color=c.shade(1.45), uv='box')     # saucer
        rb = r * 0.66
        cast(k, lathe([(rb * 0.96, h * 0.045), (rb, h * 0.055), (r * 0.90, h * 0.76), (r * 0.905, h * 0.775), (r * 0.985, h * 0.79), (r, h * 0.805), (r, h * 0.965), (r * 0.985, h), (r - t * 1.1, h), (r - t * 1.4, h * 0.985), (r - t * 1.6, h * 0.7)], seg, sharp=30), color=c.shade(1.7), uv='box', cull=False,
              vcol=lambda p, n: 0.90 + 0.12 * np.sin(p[:, 1] * 90 + np.arctan2(p[:, 0], p[:, 2]) * 2) * np.sin(np.arctan2(p[:, 0], p[:, 2]) * 3 + 1))
        return h * 0.90
    if style == 'stand':         # glazed cylinder in a turned wooden stand
        lift = min(h * 0.34, r * 0.62)
        ph = h - lift
        rp = r * 0.80
        with k.frame(at=(0, lift, 0)):
            k.add('gloss', lathe([(0, 0.0), (rp * 0.94, 0.0), (rp * 0.985, 0.004), (rp, 0.012), (rp, ph - 0.006), (rp * 0.99, ph), (rp - t, ph), (rp - t * 1.2, ph - 0.006), (rp - t * 1.2, ph * 0.6)], seg, sharp=32), color=c, cull=False)
        for i in range(4):
            with k.frame(rot=(0, 45 + 90 * i, 0)):
                w = max(0.012, r * 0.085)
                x = rp + w * 0.52 + 0.001
                leg = lathe([(0, 0), (w * 0.34, 0), (w * 0.40, 0.003), (w * 0.52, lift * 0.9), (w * 0.52, lift + ph * 0.42), (w * 0.44, lift + ph * 0.55), (0, lift + ph * 0.56)], 12, sharp=50, grain='axis')
                k.add('walnut', leg, at=(x, 0, 0), color='#ffffff')
        for a in (45, 135):
            k.add('walnut', box(2 * rp + 0.01, max(0.014, r * 0.10), max(0.012, r * 0.08), 0.0015, 1), at=(0, lift - max(0.007, r * 0.05) - 0.0005 - (0.0 if a == 45 else 0.0002), 0), rot=(0, a, 0), color='#ffffff')
        return h - ph * 0.10
    if style == 'brass':
        k.add('brass', lathe([(0, 0.003), (r * 0.66, 0.003), (r * 0.68, 0), (r * 0.74, 0), (r * 0.78, 0.006), (r * 0.93, h * 0.20), (r * 0.985, h * 0.42), (r * 0.97, h * 0.66), (r * 0.90, h * 0.86), (r * 0.90, h * 0.93), (r * 0.955, h * 0.985), (r * 0.95, h), (r * 0.90, h * 0.995), (r * 0.86, h * 0.93), (r * 0.86, h * 0.7)], seg, sharp=32), color=(0.88, 0.85, 0.78), cull=False)
        for y in (0.86, 0.93):
            k.add('brass', torus(r * 0.902, r * 0.014, seg, 6), at=(0, h * y, 0), cull=False)
        for s in (-1, 1):
            k.add('brass', torus(r * 0.15, r * 0.022, 18, 6).rot(x=90), at=(0, h * 0.62, s * r * 0.985), rot=(-10 * s, 0, 0), color=(0.7, 0.66, 0.58), cull=False)
            k.add('brass', sphere(r * 0.055, 10, 6), at=(0, h * 0.62 + r * 0.15, s * r * 0.955), color=(0.7, 0.66, 0.58))
        return h * 0.88
    if style == 'faceted':       # fibre-clay prism
        n = 9
        rng = lambda rr, y, o: [(rr * math.cos(TAU * (i + o) / n), y, -rr * math.sin(TAU * (i + o) / n)) for i in range(n)]
        A, B = rng(r * 0.72, 0.0, 0.0), rng(r, h * 0.52, 0.5)
        D_ = rng(r * 0.90, h, 0.0)
        V = A + B + D_ + rng(r * 0.90 - t, h, 0.0) + rng(r * 0.88 - t, h * 0.7, 0.0)
        F = []
        for i in range(n):
            j = (i + 1) % n
            F += [(i, j, n + i), (n + i, 2 * n + j, 2 * n + i), (n + i, j, n + j), (n + i, n + j, 2 * n + j), (2 * n + i, 2 * n + j, 3 * n + j, 3 * n + i), (3 * n + i, 3 * n + j, 4 * n + j, 4 * n + i)]
        g = Geo(V, F, sharp=4).bevel(0.0012, 1, angle=8)
        cast(k, g, color=c.shade(1.75), uv='box', cull=False)
        cast(k, disc(r * 0.74, 18).flip(), at=(0, 0.0005, 0), color=c.shade(1.4))
        return h * 0.90
    return kit_pot(k, r, h, style, color)


# ═════════════════════════════ pot plants ═════════════════════════════

def rubber_plant(k: Kit, y0: float, top: float, R: float) -> None:
    """Ficus elastica: two or three straight stems, big stiff oval leaves in a spiral, a red sheath at every tip."""
    H = top - y0
    L = Leaves(k)
    P = set_of('oval', 0.54, 8, 4, 1, folds=(12, 17, 22), droops=(16, 34, 52), wave=0.012)
    n_st = 3 if H > 0.55 else 2
    for s in range(n_st):
        a = s * TAU / n_st + k.r(0, 1)
        hh = H * (0.93, 0.74, 0.60)[s]
        lean = R * (0.10, 0.26, 0.30)[s]
        P_ = catmull([(0.018 * math.cos(a), y0 - 0.02, 0.018 * math.sin(a)), (lean * 0.45 * math.cos(a), y0 + hh * 0.45, lean * 0.45 * math.sin(a)), (lean * math.cos(a), y0 + hh, lean * math.sin(a))], 6)
        k.add('cork', foliage.stem(P_, 0.0085 * max(0.7, H), 0.0045 * max(0.7, H), 7, 0), color=(0.55, 0.62, 0.62), cull=False)
        ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P_, axis=0), axis=1))])
        n = int((18, 14, 11)[s] * (0.8 + 0.3 * min(1.5, H)))
        yaw = k.r(0, 360)
        for i in range(n):
            f = 0.16 + 0.84 * (i / (n - 1))
            p = np.array([np.interp(f * ln[-1], ln, P_[:, c]) for c in range(3)])
            yaw += 137.5 + k.r(-12, 12)
            size = (0.36 - 0.14 * (i / (n - 1)) ** 2) * min(1.35, max(0.55, H / 0.88)) * k.r(0.86, 1.08)
            pitch = 14 + 52 * (i / (n - 1)) ** 2.2 + k.r(-9, 9)
            pet = 0.05 * size / 0.3
            size *= reach(yaw, p[0], p[2], (pet + size) * math.cos(pitch * DEG), R - 0.004)
            ya, pi_ = yaw * DEG, (pitch + 16) * DEG
            q = p + pet * np.array([math.sin(ya) * math.cos(pi_), math.sin(pi_), math.cos(ya) * math.cos(pi_)])
            pitch = min(pitch, math.degrees(math.asin(np.clip((top - 0.004 - q[1]) / size, 0, 1))))
            stalk(k, [p, q], 0.0036, 0.0028, '#7d8f46', 5, 0)
            young = i >= n - 2
            L.add(P[i % 3], q, yaw, pitch, k.r(-12, 12), size, green(k, '#5b7f35' if young else ('#24502c', '#2a5930', '#1f4728')[i % 3]))
        tip = P_[-1]
        k.add('gloss', lathe([(0.0042, 0), (0.0040, 0.018), (0.0018, 0.045), (0, 0.055)], 7, sharp=80), at=tuple(tip - (0, 0.004, 0)), rot=(k.r(-8, 8), 0, k.r(-8, 8)), color='#8e3028', cull=False)
    L.flush()


def coin_plant(k: Kit, y0: float, top: float, R: float) -> None:
    """Pilea: round leaves like coins on long thin petioles from one short stem. The desk size of variant 0."""
    H = top - y0
    pr = []
    for d in (0.10, 0.16, 0.22):     # shallow dish, stalk joins a third of the way in
        n = 12
        V = [(0, 0, 0)] + [(0.5 * math.cos(TAU * i / n), 0.5 * d * (0.6 + 0.4 * math.sin(TAU * i / n)), 0.5 * math.sin(TAU * i / n) + 0.16) for i in range(n)]
        g = Geo(V, [(0, 1 + (i + 1) % n, 1 + i) for i in range(n)], soft=True, sharp=80)
        g = g if g.face_normals()[0][:, 1].mean() > 0 else g.flip()
        g.uv = np.array([(0.5 + V[i][0] * 0.9, 0.16 + V[i][2] * 0.8 + 0.18) for i in g.lv], float)
        pr.append(g)
    L = Leaves(k)
    n = 26
    yaw = 0.0
    k.add('cork', foliage.stem([(0, y0 - 0.01, 0), (0.004, y0 + H * 0.34, 0.002)], 0.006, 0.004, 7, 3), color=(0.5, 0.52, 0.45), cull=False)
    for i in range(n):
        f = i / (n - 1)
        yaw += 137.5 + k.r(-10, 10)
        el = 8 + 74 * f ** 1.3
        ln = min(R * 1.02, H * 0.86) * k.r(0.72, 0.98) * (1 - 0.18 * f)
        base = np.array([0.003, y0 + H * (0.05 + 0.29 * f), 0.002])
        ya = yaw * DEG
        d = np.array([math.sin(ya) * math.cos(el * DEG), math.sin(el * DEG), math.cos(ya) * math.cos(el * DEG)])
        size = (0.30 - 0.14 * f) * min(R, H * 0.6) * k.r(0.85, 1.15) * 1.25
        q = base + d * ln
        h_ = math.hypot(q[0], q[2])
        lim = R - size * 0.62
        if h_ > lim:
            q[[0, 2]] *= lim / h_
        q[1] = min(q[1], top - size * 0.3)
        stalk(k, [base, (base + q) / 2 + (0, 0.012, 0), q], 0.0013, 0.0009, '#8a6a4c', 4, 3)
        L.add(pr[i % 3], q, yaw, 14 - 50 * (1 - f) * 0.6 + k.r(-10, 10), k.r(-12, 12), size, green(k, ('#4c8a3f', '#3f7a38', '#5c9a48')[i % 3], 0.10))
    L.flush()


def peace_lily(k: Kit, y0: float, top: float, R: float) -> None:
    """Spathiphyllum: a fountain of dark lance-shaped leaves on long petioles, white spathes above them."""
    H = top - y0
    L = Leaves(k)
    P = set_of('lance', 0.36, 7, 5, folds=(16, 24, 12), droops=(46, 74, 98), wave=0.035)
    n = 52 if H > 0.5 else 30
    yaw = k.r(0, 360)
    for i in range(n):
        f = i / (n - 1)
        yaw += 137.5 + k.r(-15, 15)
        el = 26 + 52 * f + k.r(-6, 6)
        pet = H * (0.34 + 0.20 * f) * k.r(0.85, 1.1)
        size = H * (0.46 - 0.10 * f) * k.r(0.85, 1.1)
        ya = yaw * DEG
        b = np.array([0.022 * math.sin(ya), y0 - 0.004, 0.022 * math.cos(ya)]) * (1, 1, 1)
        out = pet * math.cos(el * DEG)
        s = reach(yaw, b[0], b[2], out + size * 0.72, R - 0.004)
        out, size = out * s, size * (0.4 + 0.6 * s)
        q = b + np.array([math.sin(ya) * out, pet * math.sin(el * DEG), math.cos(ya) * out])
        q[1] = min(q[1], top - 0.02)
        m = (b + q) / 2 + (0, pet * 0.06, 0)
        stalk(k, [b, m, q], 0.0030 * max(0.6, H), 0.0019 * max(0.6, H), '#4d7a37', 5, 3)
        pt = min(el - 22 + k.r(-8, 8), math.degrees(math.asin(np.clip((top - q[1]) / size, 0, 1))) + 20)
        L.add(P[i % 3], q, yaw + k.r(-8, 8), pt, k.r(-14, 14), size, green(k, ('#25602f', '#2c6a34', '#1f5229', '#3a7a3c')[i % 4], 0.12))
    L.flush()
    F = Leaves(k)
    sp = lamina('arrow', 0.62, 9, 5, 1, fold=36, droop=-34, curl=-10, cup=0.1, seed=4)
    m = 5 if H > 0.8 else 3
    for i in range(m):
        ya = (i * 137.5 + 40) * DEG
        out = R * (0.20 + 0.10 * (i % 3))
        q = np.array([math.sin(ya) * out, y0 + H * (0.90 - 0.045 * i) - 0.06 * H, math.cos(ya) * out])
        stalk(k, [(0.01 * math.sin(ya), y0, 0.01 * math.cos(ya)), (q[0] * 0.6, (y0 + q[1]) / 2 + 0.02, q[2] * 0.6), tuple(q)], 0.0028 * max(0.6, H), 0.0020 * max(0.6, H), '#6a9448', 5, 4)
        size = 0.15 * max(0.45, min(1.2, H))
        F.add(sp, q, math.degrees(ya) + 20, 58, k.r(-15, 15), min(size, (top - q[1]) / 0.95), np.array(lin('#f3f1e2').rgb) * 0.98)
        d = np.array([math.sin(ya) * 0.22, 1, math.cos(ya) * 0.22])
        a = q + d * 0.004
        k.add('cork', lathe([(0, 0), (size * 0.045, size * 0.03), (size * 0.05, size * 0.22), (size * 0.03, size * 0.40), (0, size * 0.43)], 8, sharp=80).align(d, tuple(a)), color=(2.0, 2.7, 2.6), cull=False)
    F.flush()


def sansevieria(k: Kit, y0: float, top: float, spots, wide=0.062, n_per=9, segs=10) -> None:
    """Snake plants at `spots` = [(x, z, spread, limits (x0, x1, z0, z1))]: rosettes of stiff, slightly twisted blades with dark
    cross bands and a pale yellow edge; every rosette leans its own way."""
    H = top - y0
    V, N_, F, U, C_ = [], [], [], [], []
    G1, G2, Y = np.array(lin('#24482c').rgb), np.array(lin('#7c9878').rgb), np.array(lin('#c4ba66').rgb)
    prof = ([0, 0.05, 0.30, 0.62, 0.84, 0.95, 1], [0.50, 0.62, 0.98, 1.0, 0.66, 0.30, 0.015])
    o = 0
    for si, (sx, sz, spr, lim) in enumerate(spots):
        n = n_per + k.ri(-1, 1)
        tall = (1.0, 0.72, 0.92, 0.60, 0.84)[si % 5] if len(spots) > 3 else (1.0, 0.86, 0.94)[si % 3]
        for i in range(n):
            f = i / max(1, n - 1)
            ln = H * tall * (0.99 - 0.50 * f ** 0.9) * k.r(0.90, 1.0)
            a = i * 2.4 + si * 1.7 + k.r(-0.3, 0.3)
            rad = spr * (0.10 + 0.55 * f)
            b = np.array([sx + math.cos(a) * rad, y0 - 0.012, sz + math.sin(a) * rad])
            lean = (0.03 + 0.24 * f ** 1.2) * k.r(0.7, 1.25)
            wd = wide * min(1.0, 0.55 + H * 0.6) * k.r(0.86, 1.14) * (1 - 0.22 * f)
            tw0, tw = a + math.pi / 2 + k.r(-0.5, 0.5), k.r(-0.9, 0.9)          # the hollow side looks to the middle
            ph = k.r(0, 9)
            old = k.r(0.82, 1.12)
            for q in range(segs + 1):
                t = (q / segs) ** 0.92
                y = b[1] + ln * t * math.cos(lean * 0.6)
                cx = b[0] + math.cos(a) * ln * lean * t ** 1.5
                cz = b[2] + math.sin(a) * ln * lean * t ** 1.5
                cx, cz = float(np.clip(cx, lim[0], lim[1])), float(np.clip(cz, lim[2], lim[3]))
                w = wd * np.interp(t, *prof) / 2 * (1 + 0.05 * math.sin(t * 11 + ph))
                g_ = tw0 + tw * t
                sd = np.array([math.cos(g_), 0, math.sin(g_)])
                nn = np.array([-math.sin(g_), 0.05, math.cos(g_)])
                band = np.clip(0.5 + 0.9 * math.sin(t * ln * 88 + ph + 2.4 * math.sin(t * 13 + ph)), 0, 1)
                body = (G1 * (1 - 0.62 * band) + G2 * 0.62 * band) * old * (0.50 + 0.50 * min(1, t * 4))
                edge = Y * (0.45 + 0.55 * min(1, t * 4))
                # the margin is a real stripe, not a gradient: its inner line has two vertices
                for u, dp, c in ((-1.0, 0.0, edge), (-0.84, 0.06, edge), (-0.84, 0.06, body), (0.0, 0.30, body * 0.92), (0.84, 0.06, body), (0.84, 0.06, edge), (1.0, 0.0, edge)):
                    V.append(np.array([cx, y, cz]) + sd * w * u - nn * w * dp * 1.3)
                    N_.append(nn + sd * u * 0.42)
                    U.append((0.745 + 0.20 * u, t * ln / 0.30))              # off the rib of the texture; its side veins become the fine banding
                    C_.append(c)
                if q:
                    for e in (0, 2, 3, 5):
                        p, r_ = o + (q - 1) * 7 + e, o + q * 7 + e
                        F += [(p, p + 1, r_ + 1), (p, r_ + 1, r_)]
            o += (segs + 1) * 7
    V, N_, F, U, C_ = np.array(V), np.array(N_), np.array(F), np.array(U), np.array(C_)
    N_ /= np.linalg.norm(N_, axis=1, keepdims=True)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    if (fn * N_[F[:, 0]]).sum() < 0:          # the winding has to agree with the normals
        F = F[:, ::-1]
    lv = F.ravel()
    cc = C_[lv]
    k.add('leaf', Geo(V, lt=np.full(len(F), 3), lv=lv, uv=U[lv], nrm=N_[lv], soft=True, sharp=80), uv='keep', color=(1, 1, 1), cull=False, crevice=0, vcol=lambda p, n: cc)


_torn: dict[int, Geo] = {}


def torn(i: int) -> Geo:
    """Paddle of a strelitzia or banana: stiff keel, ripples along the side veins, slits where the wind got hold of it."""
    if i not in _torn:
        m = _margin(OUTLINE['paddle'], 11)
        cuts = ((0.34, 0.47, 0.72), (0.58,), (0.42, 0.66))[i % 3]
        h: list[tuple[float, float]] = [tuple(q) for q in m]
        f = lambda z: float(np.interp(z, m[:, 1], m[:, 0]))
        for c in cuts:
            h = [q for q in h if not c - 0.012 < q[1] < c + 0.05]
            h += [(f(c), c), (f(c) * (0.30 + 0.12 * (i % 2)), c - 0.045), (f(c + 0.03) * 0.985, c + 0.03)]
        body = [q for q in h if q not in ((0.0, 0.0), (0.0, 1.0))]
        # order along the margin: slit points sort by the height of their cut
        key = {}
        for q in body:
            key[q] = q[1]
        for c in cuts:
            inner = (f(c) * (0.30 + 0.12 * (i % 2)), c - 0.045)
            key[inner] = c + 0.001
        body.sort(key=lambda q: key[q])
        _torn[i] = lamina([(0.0, 0.0), *body, (0.0, 1.0)], (0.40, 0.44, 0.38)[i % 3], 0, 6, 0, fold=(24, 17, 21)[i % 3], droop=(26, 52, 84)[i % 3], wave=0.022, nwave=4.2, cup=0.45, seed=i)
    return _torn[i]


def strelitzia(k: Kit, y0: float, top: float, R: float) -> None:
    """Bird of paradise: paddle leaves on long channelled stalks in one fan that opens to both sides, the youngest upright in
    the middle; old blades hang and are torn."""
    H = top - y0
    L = Leaves(k)
    n = 15 if H > 0.75 else 10
    yaw0 = k.r(0, 360)
    for i in range(n):
        f = i / (n - 1)
        yaw = yaw0 + 137.5 * i + k.r(-14, 14)
        el = 88 - 30 * f - k.r(0, 6)
        pet = H * (0.60 - 0.30 * f) * k.r(0.92, 1.06)
        size = H * (0.60 - 0.13 * f) * k.r(0.90, 1.08)
        ya = yaw * DEG
        b = np.array([0.030 * f * math.sin(ya), y0 - 0.01, 0.030 * f * math.cos(ya)])
        out = pet * math.cos(el * DEG)
        g = torn((0, 1, 0, 2)[i % 4] if f < 0.6 else 2 - i % 2)
        pt = np.clip(el - 16 - 26 * f, 20, 76)
        reach_ = size * (math.cos(pt * DEG) * 0.75 + 0.25 * f)
        s = reach(yaw, b[0], b[2], out + reach_, R - 0.004)
        out *= s
        size *= 0.66 + 0.34 * s
        q = b + np.array([math.sin(ya) * out, pet * math.sin(el * DEG), math.cos(ya) * out])
        q[1] = min(q[1], top - size * 0.52)
        stalk(k, [b, b * 0.55 + q * 0.45 + (0, pet * 0.05, 0), q], 0.0095 * min(1.2, H), 0.0044 * min(1.2, H), '#56803f', 6, 4)
        pt = min(pt, math.degrees(math.asin(np.clip((top - 0.004 - q[1]) / (size * 0.97), 0, 1))))
        L.add(g, q, yaw + k.r(-16, 16), pt, k.r(-30, 30), size, green(k, ('#34703a', '#2a6033', '#3f7b3f')[i % 3] if i > 1 else '#5c9348', 0.10))
    # a rolled new leaf in the middle
    k.add('paint', foliage.stem([(0.006, y0, 0.004), (0.010, y0 + H * 0.5, 0.0), (0.004, y0 + H * 0.86, 0.008)], 0.0080 * min(1.2, H), 0.0012, 7, 4), color='#74a04e', cull=False)
    L.flush()


_FROND: dict[tuple, Geo] = {}


def frond(n=24, w=0.19, droop=70.0, seed=0, lw=1.0, taper=0.55) -> Geo:
    """Fern frond of unit length: `n` pairs of leaflets on an arching rib. A leaflet is a kite: narrow where it is attached,
    widest a third of the way out, a point at the end; that is what separates a fern from a saw blade."""
    key = (n, w, droop, seed, lw, taper)
    if key in _FROND:
        return _FROND[key]
    rng = np.random.default_rng(seed + 11)
    V, F, U, N = [], [], [], []
    ang = lambda q: droop * DEG * q ** 1.3
    ts = np.linspace(0, 1, 60)
    zc = np.concatenate([[0], np.cumsum(np.cos(ang(ts[1:])) / 59)])
    yc = np.concatenate([[0], np.cumsum(-np.sin(ang(ts[1:])) / 59)])
    at = lambda q: (np.array([0, np.interp(q, ts, yc), np.interp(q, ts, zc)]), np.array([0, -math.sin(ang(q)), math.cos(ang(q))]), np.array([0, math.cos(ang(q)), math.sin(ang(q))]))
    t = 0.07 + 0.915 * np.linspace(0, 1, n) ** 0.94
    for i, q in enumerate(t):
        c, d, up = at(q)
        L = w / 2 * min(1.0, (0.45 + q / 0.30)) * (1 - max(0.0, (q - taper) / (1 - taper)) ** 1.7 * 0.93) * rng.uniform(0.93, 1.05)
        wd = 1.06 * lw * (t[min(i + 1, n - 1)] - t[max(i - 1, 0)]) / (2 if 0 < i < n - 1 else 1) * min(1, 0.55 + L / w)
        for s in (-1, 1):
            q2 = min(1.0, q + (0.006 if s > 0 else 0.0))                 # leaflets alternate a little
            c, d, up = at(q2)
            a = np.array([s, 0, 0]) + d * (0.20 + 0.45 * q ** 3)
            a /= np.linalg.norm(a)
            sag = 0.10 + rng.uniform(0, 0.14)
            tip = c + a * L + d * wd * 0.35 - up * L * sag
            roll = rng.uniform(-0.12, 0.30) * wd                          # each one turns a little: they catch the light in turn
            p1, p2 = c + a * L * 0.36 - d * wd * 0.50 - up * roll, c + a * L * 0.30 + d * wd * 0.52 + up * roll
            o = len(V)
            V += [c, p1, tip, p2]
            U += [(0.5, 0.02), (0.10, 0.34), (0.5, 0.98), (0.90, 0.32)]
            nn = up + a * 0.22 * s * np.sign(a[0]) + d * 0.10 * roll / max(wd, 1e-6)
            N += [up, up - d * 0.35, nn, up + d * 0.35]
            F += [(o, o + 2, o + 1), (o, o + 3, o + 2)] if s > 0 else [(o, o + 1, o + 2), (o, o + 2, o + 3)]
    o, m = len(V), 8                        # the rib: a narrow ribbon a hair above the leaflets
    for i in range(m):
        c, d, up = at(i / (m - 1))
        for s in (-1, 1):
            V.append(c + up * 0.0022 + (s * (0.0085 - 0.0065 * i / (m - 1)), 0, 0))
            U.append((0.5 + 0.012 * s, i / (m - 1)))
            N.append(up)
        if i:
            e = o + 2 * i
            F += [(e - 2, e, e + 1), (e - 2, e + 1, e - 1)]
    V, F, N = np.array(V), np.array(F), np.array(N)
    N /= np.linalg.norm(N, axis=1, keepdims=True)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    bad = (fn * N[F[:, 0]]).sum(1) < 0
    F[bad] = F[bad][:, ::-1]
    lv = F.ravel()
    g = Geo(V, lt=np.full(len(F), 3), lv=lv, uv=np.array(U)[lv], nrm=N[lv], soft=True, sharp=80)
    _FROND[key] = g
    return g


FERN = ('#4b8538', '#3d7534', '#558c3d', '#67924a')


def fern(k: Kit, y0: float, top: float, R: float, low: float | None = None, n=0, L: Leaves | None = None, at=(0, 0), cols=FERN, pairs=27) -> None:
    """Boston fern: a mop of arching fronds. The young ones in the middle stand up, the old ones hang over the rim and turn yellow."""
    H = top - y0
    own = L is None
    L = L or Leaves(k)
    low = y0 if low is None else low
    n = n or 56
    # droop of the frond for its place in the mop: 0 outer … 1 inner
    P = [frond(pairs, 0.23, 122, 0), frond(pairs, 0.22, 104, 1), frond(pairs, 0.235, 84, 2), frond(pairs, 0.22, 58, 3), frond(max(8, pairs - 4), 0.20, 34, 4)]
    ext = (0.60, 0.69, 0.80, 0.90, 0.97)
    yaw = k.r(0, 360)
    for i in range(n):
        f = i / (n - 1)
        yaw += 137.5 + k.r(-18, 18)
        j = min(4, int(f * 5.2 + k.r(-0.4, 0.4))) if f < 0.97 else 4
        j = max(0, j)
        el = 24 + 60 * f ** 1.15 + k.r(-8, 8)
        size = min(R * k.r(0.90, 1.12) / max(0.30, ext[j] * math.cos(max(0, el - 34) * DEG)), H * 1.28) * (1 - 0.26 * f ** 3)
        if el > 58:
            size = min(size, H * 1.02 / max(0.5, math.sin(el * DEG) * (0.97 - 0.05 * (4 - j))))
        r0 = 0.10 * R * math.sqrt(1 - f)
        b = (at[0] + r0 * math.sin(yaw * DEG), y0, at[1] + r0 * math.cos(yaw * DEG))
        c = green(k, cols[i % len(cols)] if f > 0.07 else '#8f9a4c', 0.13) * (0.74 + 0.34 * f)
        L.add(P[j], b, yaw, el, k.r(-18, 18), size, c)
    if own:
        def keep(V):
            q = np.hypot(V[:, 0] - at[0], V[:, 2] - at[1])
            s = np.where(q > R * 0.9, (R * 0.9 + (R * 0.1 - 0.002) * np.tanh((q - R * 0.9) / (R * 0.1))) / np.maximum(q, 1e-6), 1.0)
            return np.stack([at[0] + (V[:, 0] - at[0]) * s, np.clip(V[:, 1], low + 0.004, top - 0.002), at[1] + (V[:, 2] - at[1]) * s], 1)
        L.flush(shape=keep)


def zz_plant(k: Kit, y0: float, top: float, R: float) -> None:
    """Zamioculcas: thick wands that arch outwards, polished leaflets in two ranks."""
    H = top - y0
    L = Leaves(k)
    P = set_of('ficus', 0.46, 5, 2, folds=(18, 26, 12), droops=(12, 26, 40))
    n = 13 if H > 0.5 else 9
    yaw = k.r(0, 360)
    for i in range(n):
        f = i / (n - 1)
        yaw += 137.5 + k.r(-14, 14)
        ya = yaw * DEG
        hh = H * (0.96 - 0.38 * f) * k.r(0.94, 1.0)
        out = (R * 0.90) * (0.12 + 0.76 * f ** 0.8) * k.r(0.85, 1.0)
        d = np.array([math.sin(ya), 0, math.cos(ya)])
        b = d * 0.03 * (0.4 + f) + (0, y0 - 0.01, 0)
        C3 = catmull([b, b + d * out * 0.22 + (0, hh * 0.42, 0), b + d * out * 0.60 + (0, hh * 0.82, 0), b + d * out + (0, hh - 0.012, 0)], 7)
        stalk(k, C3, 0.0085 * min(1.1, max(0.5, H)), 0.0030 * min(1.1, max(0.5, H)), '#4e7a3c', 7, 0)
        ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C3, axis=0), axis=1))])
        m = 10
        for j in range(m):
            q = 0.26 + 0.74 * j / (m - 1)
            p = np.array([np.interp(q * ln[-1], ln, C3[:, c]) for c in range(3)])
            p2 = np.array([np.interp(min(1, q + 0.03) * ln[-1], ln, C3[:, c]) for c in range(3)])
            t = p2 - p if q < 0.98 else C3[-1] - C3[-2]
            t /= np.linalg.norm(t)
            side = np.cross(t, d + (0, 0.001, 0))
            side /= max(1e-6, np.linalg.norm(side))
            size = 0.105 * min(1.25, max(0.5, H / 0.85)) * (0.75 + 0.5 * math.sin(math.pi * min(1, 0.15 + 0.75 * j / m))) * k.r(0.9, 1.1)
            for s in (-1, 1) if j < m - 1 else (0,):
                z_ = side * s * 0.80 + t * (0.62 if s else 1.0)
                z_ /= np.linalg.norm(z_)
                up = np.cross(side, t)
                up = up if up @ (0, 1, 0) + up @ d * 0.3 > 0 else -up
                x_ = np.cross(up, z_)
                x_ /= np.linalg.norm(x_)
                M = np.stack([x_, np.cross(z_, x_), z_], 1)
                pp = p + z_ * 0.004
                s_ = size * min(1.0, max(0.3, (R - 0.003 - math.hypot(pp[0], pp[2])) / max(1e-6, size * math.hypot(z_[0], z_[2])))) if math.hypot(pp[0] + z_[0] * size, pp[2] + z_[2] * size) > R - 0.003 else size
                L.add(P[(i + j) % 3], pp, size=s_, M=M, color=green(k, ('#2e6a34', '#26592c', '#39783a')[(i + j) % 3] if i > 1 else '#6fa246', 0.10))
    L.flush(shape=lambda V: np.stack([V[:, 0], np.minimum(V[:, 1], top - 0.002), V[:, 2]], 1))


def cactus_bowl(k: Kit, y0: float, top: float, R: float, r_soil: float) -> None:
    """Desert in a bowl: a clump of ribbed columns, a prickly pear, a golden barrel and rosettes in pale gravel. The columns
    keep to the back, the rest leans out over the rim."""
    H = top - y0
    s = r_soil
    SP: dict[str, list[Geo]] = {}

    def spines(P, D, ln, col, n=5, fan=0.75):
        """Clusters of needles, one triangle each; the leaf slot shows both sides of it."""
        V, F = [], []
        for p, d in zip(P, D):
            a = np.array([0, 1.0, 0]) if abs(d[1]) < 0.9 else np.array([1.0, 0, 0])
            tx = np.cross(d, a)
            tx /= np.linalg.norm(tx)
            ty = np.cross(d, tx)
            for q in range(n):
                t = TAU * q / n + k.r(-0.4, 0.4)
                e = d * k.r(0.5, 1.0) + (tx * math.cos(t) + ty * math.sin(t)) * fan * k.r(0.7, 1.1)
                e /= np.linalg.norm(e)
                w = np.cross(e, d + 0.001)
                w *= ln * 0.045 / max(1e-6, np.linalg.norm(w))
                o = len(V)
                V += [p - w, p + w, p + e * ln * k.r(0.75, 1.1)]
                F.append((o, o + 1, o + 2))
        SP.setdefault(col, []).append(Geo(np.array(V), F, sharp=20, uv=np.tile([[0.3, 0.3]], (3 * len(F), 1))))

    def ribbed(h, r, ribs, at, tilt=(0, 0, 0), col='#3f7350', spine='#e8dfc4', ln=0.0, step=0.0, tip='#8fb06a'):
        n = ribs * 4
        squat = h < r * 2.4
        rows = 11 if squat else max(8, min(12, int(h / (r * 0.95))))
        shape = np.array([1.0, 0.91, 0.77, 0.91])            # crest, flank, furrow, flank
        rings, G = [], []
        env = []
        c_ = min(0.5, r * 0.95 / h)                       # the crown is a dome, with rows where it bends
        ts = [j / rows for j in range(rows + 1)] if squat else [(1 - c_) * j / (rows - 5) for j in range(rows - 5)] + [1 - c_ + c_ * math.sin(a * DEG) for a in (0, 24, 46, 64, 79, 90)]
        for t in ts:
            if squat:
                e = math.sqrt(max(0.0, 1 - (2 * t * 0.97 - 0.94) ** 2)) ** 0.85
            else:
                e = (0.86 + 0.14 * min(1, t * 6)) * (1 if t < 1 - c_ else math.sqrt(max(0.0, 1 - ((t - 1 + c_) / c_) ** 2)))
            env.append((t, e))
            rr = max(0.0012, r * e * (1 + 0.035 * math.sin(t * 11 + r * 90)))
            rings.append([(rr * shape[i % 4] * math.cos(TAU * i / n), h * t, -rr * shape[i % 4] * math.sin(TAU * i / n)) for i in range(n)])
        M = _rot_matrix(*tilt)
        with k.frame(at=at, rot=tilt):
            furrow = np.tile(np.array([1.12, 0.95, 0.60, 0.95] * ribs), len(ts))
            g = loft(rings, sharp=70)
            fv = furrow[g.lv]
            top_ = np.clip((g.v[g.lv][:, 1] / h - 0.80) / 0.2, 0, 1)[:, None]
            C0 = np.array(lin(col).rgb) * (1 - 0.6 * top_) + np.array(lin(tip).rgb) * 0.6 * top_
            cc = C0 * fv[:, None] * (0.72 + 0.28 * np.clip(g.v[g.lv][:, 1] / (0.25 * h), 0, 1))[:, None]
            k.add('plastic', g, color=(1, 1, 1), uv='box', cull=False, crevice=0.4, vcol=lambda p, nn: cc)
        ln = ln or r * 0.36
        m = max(3, round(h / (step or r * 0.80)))
        P, D = [], []
        for i in range(ribs):
            a = TAU * i / ribs
            for j in range(m):
                t = (j + 0.6 + 0.4 * (i % 2)) / m
                if t > 0.985:
                    continue
                e = float(np.interp(t, [q[0] for q in env], [q[1] for q in env]))
                de = float(np.interp(min(1, t + 0.04), [q[0] for q in env], [q[1] for q in env])) - e
                d = np.array([math.cos(a), max(-0.2, -de * r / (0.04 * h)), -math.sin(a)])
                d /= np.linalg.norm(d)
                P.append(np.asarray(at) + M @ np.array([r * e * 1.02 * math.cos(a), h * t, -r * e * 1.02 * math.sin(a)]))
                D.append(M @ d)
        spines(P, D, ln, spine, 3 if not squat else 5)
    # columns: a clump that shares one foot
    for x, z, f, r_, tl in ((-0.26, -0.34, 0.99, 0.150, (2, 0, 2)), (0.10, -0.46, 0.74, 0.135, (-2, 20, -3)), (-0.50, -0.10, 0.52, 0.125, (3, 40, 6)), (-0.02, -0.16, 0.36, 0.105, (5, 60, -4))):
        ribbed(H * f * 0.985, s * r_, 9, (s * x, y0 - 0.006, s * z), tl, ('#3c6b50', '#46785a', '#39664b')[int(f * 10) % 3], '#d9cfb2')

    # prickly pear: thick pads that grow out of each other's rims
    def pad(at, yaw, lean, roll, size, col):
        n = 18
        prof = [(0.0, 1.0), (0.55, 0.93), (0.86, 0.62), (1.0, 0.0), (0.86, -0.62), (0.55, -0.93), (0.0, -1.0)]
        V, F = [], []
        th = size * 0.075
        out = lambda a: (0.41 * math.cos(a) * (1.0 + 0.20 * math.sin(a)), 0.5 * math.sin(a) + 0.5)
        for f, z in prof:
            for i in range(n):
                x, y = out(TAU * i / n)
                V.append((x * f * size, ((y - 0.5) * f + 0.5) * size, z * th * (0.82 + 0.18 * f)))
        for j in range(len(prof) - 1):
            for i in range(n):
                F.append((j * n + i, (j + 1) * n + i, (j + 1) * n + (i + 1) % n, j * n + (i + 1) % n))
        g = Geo(V, F, sharp=80, soft=True).weld(1e-6)
        fn, _ = g.face_normals()
        g = g if ((g.v[g.lv[g.ls]] - g.v.mean(0)) * fn).sum() > 0 else g.flip()
        c = np.array(lin(col).rgb)
        yy = np.clip(g.v[g.lv][:, 1] / size, 0, 1)[:, None]
        rim = np.clip(1 - np.abs(g.v[g.lv][:, 2:3]) / th, 0, 1) ** 2
        cc = c * (0.74 + 0.34 * yy) * (1 - 0.35 * rim) + np.array(lin('#b58a72').rgb) * 0.30 * rim * yy
        with k.frame(at=at, rot=(lean, yaw, roll)):
            k.add('plastic', g, color=(1, 1, 1), uv='box', cull=False, crevice=0.4, vcol=lambda p, nn: cc)
        M = _rot_matrix(lean, yaw, roll)
        P, D, B = [], [], []
        for sg in (-1, 1):               # areoles in a slanted grid
            for u in range(-2, 3):
                for w in range(-2, 3):
                    x, y = (u + 0.5 * (w % 2)) * 0.20, w * 0.19 + 0.5
                    if (x / 0.40) ** 2 + ((y - 0.5) / 0.47) ** 2 > 0.92:
                        continue
                    z = sg * th * (1 - ((x / 0.42) ** 2 + ((y - 0.5) / 0.5) ** 2) ** 1.4 * 0.75)
                    P.append(np.asarray(at) + M @ np.array([x * size, y * size, z]))
                    D.append(M @ np.array([0, 0.15, float(sg)]))
        spines(P, D, size * 0.062, '#e6d8a8', 3, 0.9)
        return M
    pad0 = min(H * 0.30, s * 0.66)
    todo = [((s * 0.36, y0 - pad0 * 0.10, -s * 0.12), 28.0, 4.0, -8.0, 1.0, 0)]
    q_ = 0
    while todo and q_ < 9:
        at, yaw, lean, roll, f, lv = todo.pop(0)
        size = pad0 * f
        tipy = at[1] + size
        if tipy > top - 0.004 or math.hypot(at[0], at[2]) + size * 0.30 > R:
            size *= 0.72
            if at[1] + size > top - 0.004:
                continue
        M = pad(at, yaw, lean, roll, size, ('#5a8f63', '#659a6c', '#4f8359')[q_ % 3])
        q_ += 1
        for a, g_ in ((58, 0.80), (128, 0.72)) if lv == 0 else ((70 + 34 * (q_ % 2), 0.82), (138 - 60 * (q_ % 3), 0.66)) if lv == 1 else ((95 - 20 * (q_ % 3), 0.74),) if q_ % 2 else ():
            x, y = 0.41 * math.cos(a * DEG) * 0.95, 0.5 * math.sin(a * DEG) * 0.93 + 0.5
            p = np.asarray(at) + M @ np.array([x * size, y * size, 0])
            todo.append((tuple(p), yaw + k.r(-38, 38), lean * 0.5 + k.r(-8, 8), roll * 0.5 + (a - 90) * 0.62, f * g_, lv + 1))
    # golden barrel, half sunk
    rb = min(s * 0.34, H * 0.21)
    ribbed(rb * 1.72, rb, 15, (s * 0.10, y0 - rb * 0.30, s * 0.42), (5, 0, -5), '#4f7f42', '#e3bf58', ln=rb * 0.32, step=rb * 0.34, tip='#d8c98e')
    # echeveria rosettes of two sizes
    L = Leaves(k)
    pr = lamina([(0, 0), (.42, .04), (.70, .28), (1, .68), (.72, .90), (.12, .985), (0, 1)], 0.50, 6, 2, fold=30, droop=-30, cup=0.2)
    for x, z, q, c0, c1 in ((-0.52, 0.42, 0.30, '#86ab9c', '#c08a84'), (0.62, 0.42, 0.21, '#9aa98f', '#b77f8f'), (-0.14, 0.72, 0.17, '#7fa58c', '#a9b98f')):
        m = 24
        for i in range(m):
            f = i / (m - 1)
            cc = np.tile(green(k, c0, 0.06), (len(pr.v), 1))
            cc[pr.v[:, 2] > 0.8] = np.array(lin(c1).rgb)          # blushing tips
            L.add(pr, (s * x, y0 + 0.004 + 0.10 * f * s * q, s * z), i * 137.5, 8 + 68 * f ** 0.9, 0, s * q * (1.0 - 0.60 * f), cc)
    L.flush()
    for col, gs in SP.items():
        k.add('leaf', join(gs), color=col, uv='keep', cull=False, crevice=0)
    # gravel: a pale top dressing, stones only where one looks
    g = sheet(np.array([[(rr * s * 1.02 * math.cos(-TAU * i / 26), y0 + 0.003 + 0.012 * s / 0.2 * (1 - rr) + 0.0015 * math.sin(i * 5.1 + 9 * rr), rr * s * 1.02 * math.sin(-TAU * i / 26)) for i in range(27)] for rr in (1.0, 0.66, 0.33, 0.02)]), soft=True)
    k.add('terrazzo', g if g.face_normals()[0][:, 1].mean() > 0 else g.flip(), color='#d8c8ac', uv='box', cull=False)
    stone = [sphere(1.0, 5, 3).noise(0.22, 1.3, i).scale(1, 0.66, 0.84)._like(uv=None) for i in range(3)]
    for c in range(4):
        gs = []
        for i in range(13):
            a, rr = k.r(0, TAU), s * math.sqrt(k.r(0.02, 1.0)) * 0.985
            q = k.r(0.0035, 0.0085) * (1.6 if i == 0 else 1)
            gs.append(stone[i % 3].scale(q, q, q).rot(k.r(-30, 30), k.r(0, 360), k.r(-30, 30)).move(math.cos(a) * rr, y0 + 0.005 + 0.010 * (1 - rr / s) * s / 0.2, math.sin(a) * rr))
        k.add('stone', join(gs), color=('#cfc2aa', '#a99a83', '#837968', '#e4dac6')[c], uv='box', cull=False, crevice=0)


def prayer_plant(k: Kit, y0: float, top: float, R: float) -> None:
    """Calathea: broad oval leaves painted like a zebra along the side veins, wine-red below; leaves stand on thin red stalks
    and overlap like roof tiles."""
    H = top - y0
    L = Leaves(k)
    n = 25 if H > 0.45 else 16
    pat = [zebra(0.62, 8, fold=8, droop=34, wave=0.022, seed=5), zebra(0.58, 8, fold=13, droop=58, wave=0.026, seed=6), zebra(0.60, 7, fold=20, droop=16, wave=0.016, seed=7)]
    under = [lamina('calathea', r, 11, 6, 1, fold=f, droop=d, wave=w, seed=s) for r, f, d, w, s in ((0.62, 8, 34, 0.022, 5), (0.58, 13, 58, 0.026, 6), (0.60, 20, 16, 0.016, 7))]
    tones = np.array([lin(c).rgb for c in ('#224a2b', '#9fb98d', '#a9bd74', '#1f4527')]) * (1.0, 0.95, 1.0)
    red = np.array(lin('#6d2a3c').rgb)
    yaw = k.r(0, 360)
    for i in range(n):
        f = i / (n - 1)          # 0 outer … 1 inner
        yaw += 137.5 + k.r(-15, 15)
        el = 26 + 58 * f ** 0.9 + k.r(-5, 5)
        size = min(R * 1.06, H * 0.56) * k.r(0.88, 1.06) * (1 - 0.18 * f)
        pet = H * (0.24 + 0.44 * f) * k.r(0.90, 1.06)
        ya = yaw * DEG
        out = pet * math.cos(el * DEG)
        s = reach(yaw, 0, 0, out + size * 0.80, R - 0.004)
        out *= max(0.25, s * 1.15 - 0.15)
        size *= 0.72 + 0.28 * s
        q = np.array([math.sin(ya) * out, y0 + pet * math.sin(el * DEG), math.cos(ya) * out])
        q[1] = min(q[1], top - size * 0.40)
        stalk(k, [(0.012 * math.sin(ya), y0 - 0.004, 0.012 * math.cos(ya)), q * 0.55 + (0, (y0 * 0.45 + 0.02), 0), q], 0.0024 * max(0.6, H), 0.0015 * max(0.6, H), '#7a4a4c', 5, 4)
        j = 1 if f < 0.45 and i % 3 else 2 if f > 0.8 else 0
        g, t = pat[j]
        pt, rl, yw = (10 + 36 * f + k.r(-8, 8)), k.r(-20, 20), yaw + k.r(-14, 14)
        c = tones[t] * (0.86 + 0.24 * k.r()) * np.array([1 + k.r(-0.05, 0.08), 1, 1])
        L.add(g, q, yw, pt, rl, size, c)
        nn = _rot_matrix(-pt, yw, rl) @ np.array([0, 1.0, 0])
        L.add(under[j], q - nn * 0.0034, yw, pt, rl, size * 0.988, red * k.r(0.85, 1.15))
    if n:        # one leaf is still rolled up
        k.add('paint', foliage.stem([(0.004, y0, 0.006), (0.010, y0 + H * 0.45, 0.004), (0.016, y0 + H * 0.84, 0.0)], 0.0052 * max(0.6, H), 0.0010, 7, 4), color='#8fae72', cull=False)
    L.flush(shape=lambda V: np.stack([V[:, 0], np.minimum(V[:, 1], top - 0.002), V[:, 2]], 1))


@kind('plant', budget=15000)
def plant(k: Kit) -> None:
    """Pot plants of 0.2 to 1.5 m, drawn for their real size: a species that never stays small has a desk-sized cousin.

    0 rubber plant (below 0.5 m: a coin plant)          terracotta with saucer    101, 105, 109
    1 peace lily with white spathes                     glazed pot on a walnut stand    101, 109, 106 lobby
    2 snake plant                                       fluted concrete    102, 107, 108, 104 (nothing kills it)
    3 bird of paradise                                  woven basket       102, 110, 108
    4 Boston fern                                       brass cachepot     105, 106 lobby, 109
    5 zamioculcas                                       faceted fibre clay 101, 107, 110, dark rooms
    6 cactus company in gravel                          low glazed bowl    108, 103, 101 desks
    7 calathea, striped leaves                          glazed belly pot   108, 102, 110
    `color` tints the pot (not the basket of 3 nor the brass of 4: there it tints nothing)."""
    v = k.v % 8
    W, H, D = k.w, k.h, k.d
    R = min(W, D) / 2
    k.gap = 0.3
    small = H < 0.5
    styles = ('terracotta', 'stand', 'fluted', 'basket', 'brass', 'faceted', 'bowl', 'ceramic')
    col = k.accent(TERRA, '#e9e4d8', '#cfc6b6', '#c9a77a', '#c9a55c', '#3d4a4a', '#2a7c78', '#c9785a')
    st = styles[v]
    r = min(R * 0.60, H * 0.21 + 0.02, 0.21)
    ph = min(H * 0.36, r * 1.65)
    if v == 1 and not small:
        r, ph = min(R * 0.62, 0.19), min(H * 0.42, 0.40)
    if v == 4 and not small:
        r = min(R * 0.43, H * 0.18)
        ph = r * 1.42
    if v == 2:
        r = min(R * 0.72, 0.19)
        ph = min(H * 0.36, r * 1.5)
    if v == 6:
        r, ph = R * 0.92, min(H * 0.30, R * 0.8)
    if small:
        r = min(R * 0.72, H * 0.30)
        ph = min(H * 0.42, r * 1.55)
        if st in ('stand', 'fluted'):
            st = 'cylinder' if v == 2 else 'ceramic'
        if v == 2:
            r = min(R * 0.62, H * 0.24)
            ph = r * 1.5
        if v == 6:
            r, ph = R * 0.94, min(H * 0.34, R * 0.85)
    lift = max(0.0, H - (ph + R * (1.42 if v == 4 else 2.25))) if v in (4, 6) and not small else 0.0
    if lift < 0.20:
        lift = 0.0
    with k.frame(at=(0, k.y0, 0)):
        if lift:         # in a tall box fern and cacti stand on a plant stand
            q_ = min(r, R * 0.80)
            for i in range(3):
                a = TAU * i / 3 + 0.5
                c, q = math.cos(a), math.sin(a)
                k.add('brass', tube(fillet([(q_ * 1.10 * c, 0.003, q_ * 1.10 * q), (q_ * 0.60 * c, lift * 0.45, q_ * 0.60 * q), (q_ * 0.80 * c, lift - 0.004, q_ * 0.80 * q)], 0.10, 6), 0.0055, 8, smooth=0), color=(0.85, 0.80, 0.70))
                k.add('rubber', cyl(0.0085, 0.006, seg=10), at=(q_ * 1.10 * c, 0.003, q_ * 1.10 * q), color=C.rubber)
            k.add('brass', torus(q_ * 0.615, 0.0042, 28, 6), at=(0, lift * 0.45, 0), color=(0.85, 0.80, 0.70), cull=False)
            k.add('marble', cyl(q_ * 0.92, 0.016, seg=36, bevel=0.003), at=(0, lift - 0.008, 0), color='#ffffff')
    with k.frame(at=(0, k.y0 + lift, 0)):
        H -= lift
        if st == 'bowl':
            k.add('gloss', lathe([(0, 0.004), (r * 0.42, 0.004), (r * 0.44, 0), (r * 0.50, 0), (r * 0.52, 0.005), (r * 0.80, ph * 0.30), (r * 0.96, ph * 0.70), (r, ph * 0.95), (r * 0.985, ph), (r * 0.95, ph * 0.985), (r * 0.91, ph * 0.7)], 40, sharp=50), color=col, cull=False)
            ys = ph * 0.86
        else:
            ys = vessel(k, r, ph, st, col)
        rs = {'terracotta': 0.88, 'stand': 0.74, 'brass': 0.84, 'faceted': 0.84, 'bowl': 0.90, 'basket': 0.90, 'fluted': 0.90, 'cylinder': 0.92, 'ceramic': 0.88}[st] * r
        foliage.soil(k, rs, ys, seed=k.v, bark=0 if v == 6 else (6 if small else 10))
        top = H - 0.002
        y = ys + 0.004
        if v == 0:
            (coin_plant if small else rubber_plant)(k, y, top, R)
        elif v == 1:
            peace_lily(k, y, top, R)
        elif v == 2:
            lim = (-R + 0.02, R - 0.02, -R + 0.02, R - 0.02)
            spots = [(0, 0, rs * 0.5, lim)] if small else [(rs * 0.40 * math.cos(a), rs * 0.40 * math.sin(a), rs * 0.55, lim) for a in (0.6, 2.7, 4.8)]
            sansevieria(k, y, top, spots, wide=0.070 if not small else 0.046, n_per=11 if not small else 9)
        elif v == 3:
            strelitzia(k, y, top, R)
        elif v == 4:
            fern(k, y, top, R, low=ph * 0.30, n=62 if not small else 44, pairs=27 if not small else 19)
        elif v == 5:
            zz_plant(k, y, top, R)
        elif v == 6:
            cactus_bowl(k, y, top, R, rs)
        else:
            prayer_plant(k, y, top, R)
    k.tuck('leaf', 'paint', *(('plastic',) if v == 6 else ()))


# ═════════════════════════════ vines and small fillers ═════════════════════════════

_cards: dict[str, list[Geo]] = {}


def cards(kind_: str) -> list[Geo]:
    """Leaves for vines, walls and ground cover, 8 – 16 triangles each."""
    if not _cards:
        _cards['heart'] = set_of('heart', 0.84, 5, 1, folds=(9, 17, 13), droops=(16, 34, 56), wave=0.02)
        _cards['heart2'] = set_of('heart', 0.82, 7, 2, folds=(9, 17, 13), droops=(16, 34, 56), wave=0.03)
        _cards['ivy'] = set_of('ivy', 0.98, 0, 1, folds=(7, 14, 10), droops=(12, 26, 44))
        _cards['ivy6'] = set_of('ivy6', 0.96, 0, 1, folds=(7, 14, 10), droops=(12, 26, 44))
        _cards['round'] = set_of('heuchera', 1.10, 0, 1, folds=(5, 12, 9), droops=(10, 24, 40), wave=0.05)
        _cards['phil'] = set_of('arrow', 0.66, 6, 3, folds=(10, 18, 14), droops=(26, 46, 64), wave=0.02)
        for i, (w, d) in enumerate(((0.050, 70), (0.056, 98), (0.050, 126))):     # strap: a folded ribbon
            t = np.linspace(0, 1, 6)
            a = d * DEG * t ** 1.2
            z = np.concatenate([[0], np.cumsum(np.cos(a[1:]) / 5)])
            y = np.concatenate([[0], np.cumsum(-np.sin(a[1:]) / 5)])
            ww = np.array([0.62, 0.94, 1.0, 0.86, 0.55, 0.05]) * w / 2
            V = [(s * ww[j], y[j], z[j]) for j in range(6) for s in (-1, 1)]
            g = Geo(V, [(2 * j, 2 * j + 2, 2 * j + 3, 2 * j + 1) for j in range(5)], soft=True, sharp=88)
            g = g if g.face_normals()[0][0][1] > 0 else g.flip()
            g.uv = np.array([(0.06 + 0.88 * (q % 2), t[q // 2]) for q in g.lv], float)
            _cards.setdefault('strap', []).append(g)
    return _cards[kind_]


def vine(k: Kit, L: Leaves, path, protos_, size: float, cols, *, gap=0.055, out=(0, 0), stem='#66753c', r=0.0018, twirl=70, tip=0.55, hang_=(-72, -28), per=3) -> None:
    """Trailing shoot: leaves alternate along `path`, hang from short stalks and shrink towards the tip."""
    P = catmull(path, per)
    k.add('paint', foliage.stem(P, r, r * 0.45, 3, 0), color=stem, cull=False, crevice=0.3)
    ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    m = max(2, int(ln[-1] / gap))
    yaw0 = math.degrees(math.atan2(out[0], out[1])) if out != (0, 0) else k.r(0, 360)
    tone = k.r(0.84, 1.10)                 # every shoot has its own light
    for i in range(m):
        f = (i + k.r(0.1, 0.9)) / m
        p = np.array([np.interp(f * ln[-1], ln, P[:, c]) for c in range(3)])
        s = size * (1 - (1 - tip) * f) * k.r(0.74, 1.16)
        yaw = yaw0 + (1 if i % 2 else -1) * k.r(12, twirl) + k.r(-14, 14)
        ya = yaw * DEG
        q = p + np.array([math.sin(ya), 0.35, math.cos(ya)]) * s * 0.20
        L.add(protos_[i % len(protos_)], q, yaw, k.r(*hang_), k.r(-24, 24), s, green(k, cols[int(k.r(0, len(cols)))] if f < 0.86 else '#84a052', 0.12) * tone)


POTHOS = ('#4a7f3c', '#3b6f36', '#578a44', '#76964f')
IVY = ('#2f5c35', '#264f2e', '#3b6b3b', '#4b7b45')


def grass_tuft(k: Kit, L: Leaves, at, h: float, spread: float, n=26, cols=('#7d9a4a', '#6a8a42', '#93a85a'), pr=None) -> None:
    pr = pr or _grass_protos()
    for i in range(n):
        f = i / (n - 1)
        yaw = i * 137.5 + k.r(-20, 20)
        el = 86 - 34 * f ** 1.2 + k.r(-5, 5)
        L.add(pr[i % 3], (at[0] + 0.02 * math.sin(yaw * DEG), at[1], at[2] + 0.02 * math.cos(yaw * DEG)), yaw, el, k.r(-20, 20), h * (1.12 - 0.28 * f) * k.r(0.88, 1.06), green(k, cols[i % len(cols)], 0.12))


_gp: list[Geo] = []


def _grass_protos() -> list[Geo]:
    if not _gp:
        blade_ = [(0.55, 0), (0.9, 0.10), (1, 0.35), (0.80, 0.66), (0.40, 0.88), (0, 1)]
        _gp.extend(lamina([(0, 0), *blade_], 0.026, 0, 5, fold=20, droop=d, curl=10, twist=t, seed=i) for i, (d, t) in enumerate(((34, 30), (66, -40), (98, 20))))
    return _gp


# ═════════════════════════════ hanging plant ═════════════════════════════

@kind('hangingPlant', budget=22000, hangs=True)
def hanging_plant(k: Kit) -> None:
    """Hangs from the top of the box (0 – 2) or fills it as a cascade from a trough (3, 4: any width, back at −d/2).

    0 pothos in a macrame hanger, glazed pot               101, 102, 108
    1 ivy spilling from a bowl on three brass chains       105, 106 lobby, 109
    2 Boston fern in a brass ring                          102, 110, 101
    3 green curtain: ivy and pothos from a steel trough    110 terraces (e.g. 2.4 × 2.6 × 0.6), 108
    4 the same with ferns and grasses on top      110, 102 mezzanine
    `color` tints pot (0, 1) or trough (3, 4)."""
    v = k.v % 5
    W, H, D = k.w, k.h, k.d
    R = min(W, D) / 2
    top, y0 = H / 2, -H / 2
    k.gap = 0.35
    col = k.accent('#e9e4d8', '#2f4f4a', '#d9cbb2', '#4a4640', '#5b5148')
    L = Leaves(k)
    lim = lambda V: np.stack([np.clip(V[:, 0], -W / 2 + 0.002, W / 2 - 0.002), np.clip(V[:, 1], y0 + 0.002, top - 0.002), np.clip(V[:, 2], -D / 2 + 0.002, D / 2 - 0.002)], 1)
    if v in (0, 1, 2):
        r = min(R * 0.48, 0.17)
        ph = r * (1.25 if v == 0 else 0.92)
        drop = max(0.24, min(H * 0.36, 0.55)) if v != 2 else max(0.28, H - ph - R * 0.62)
        yp = top - drop - ph          # underside of the pot
        # hook and eye in the ceiling
        k.add('brass', lathe([(0, -0.010), (0.016, -0.010), (0.019, -0.006), (0.019, 0)], 18, sharp=28), at=(0, top, 0))
        k.add('brass', tube([(0, top - 0.008, 0), (0, top - 0.022, 0), (0.010, top - 0.032, 0), (0.0095, top - 0.045, 0), (0, top - 0.050, 0), (-0.009, top - 0.044, 0)], 0.0022, 6, smooth=4), cull=False)
        k.add('brass', torus(0.017, 0.0024, 18, 6).rot(x=90), at=(0, top - 0.064, 0), cull=False)
        yr = top - 0.081
        with k.frame(at=(0, yp, 0)):
            if v == 0:
                k.add('gloss', lathe([(0, 0), (r * 0.70, 0), (r * 0.76, 0.004), (r * 0.94, ph * 0.40), (r, ph * 0.74), (r * 0.985, ph * 0.97), (r * 0.96, ph), (r * 0.91, ph * 0.99), (r * 0.89, ph * 0.7)], 32, sharp=50), color=col, cull=False)
            elif v == 1:
                k.add('gloss', lathe([(0, 0), (r * 0.30, 0), (r * 0.34, 0.004), (r * 0.72, ph * 0.22), (r * 0.94, ph * 0.52), (r, ph * 0.82), (r * 1.02, ph * 0.90), (r * 1.02, ph * 0.97), (r * 0.99, ph), (r * 0.94, ph * 0.98), (r * 0.91, ph * 0.7)], 34, sharp=50), color=col, cull=False)
            else:
                cast(k, lathe([(0, 0), (r * 0.60, 0), (r * 0.66, 0.004), (r * 0.94, ph * 0.70), (r * 0.99, ph * 0.93), (r * 0.97, ph), (r * 0.90, ph), (r * 0.88, ph * 0.7)], 32, sharp=50), color=lin(col).shade(1.6), uv='box', cull=False)
        ys = yp + ph * 0.90
        with k.frame():
            foliage.soil(k, r * 0.88, ys, seed=k.v, bark=6)
        if v == 0:           # macrame: four pairs of cords, square knots, a gathering below with a fringe
            cord = '#dccdb0'
            for i in range(4):
                a = TAU * (i + 0.5) / 4
                c, s = math.cos(a), math.sin(a)
                for q in (-1, 1):
                    t = np.array([-s, 0, c]) * 0.0036 * q
                    P = [np.array([0.004 * c, yr, 0.004 * s]) + t * 0.4, np.array([r * 0.55 * c, yp + ph + drop * 0.34, r * 0.55 * s]) + t, np.array([(r + 0.005) * c, yp + ph * 0.97, (r + 0.005) * s]) + t * 1.2,
                         np.array([(r + 0.004) * c, yp + ph * 0.70, (r + 0.004) * s]) + t * 1.2, np.array([r * 0.80 * c, yp + ph * 0.10, r * 0.80 * s]) + t * 2.0, np.array([r * 0.42 * c, yp - 0.010, r * 0.42 * s]) + t, np.array([0.004 * c, yp - 0.030, 0.004 * s])]
                    k.add('fabric', tube(P, 0.0024, 5, smooth=5, caps=None), color=cord, cull=False)
                for yk, rk in ((yp + ph + drop * 0.34, r * 0.55), (yp + ph + drop * 0.34 - 0.014, r * 0.575), (yp + ph * 0.985, r + 0.006), (yp + ph * 0.70, r + 0.005)):
                    k.add('fabric', sphere(0.0068, 8, 5).scale(1, 0.85, 1), at=(rk * c, yk, rk * s), color=cord, cull=False)
                # net: half hitches swing over to the neighbours
                a2 = a + TAU / 4
                m = [((r + 0.004) * math.cos(a + (a2 - a) * f), yp + ph * (0.70 - 0.34 * math.sin(math.pi * f)), (r + 0.004) * math.sin(a + (a2 - a) * f)) for f in np.linspace(0, 1, 7)]
                k.add('fabric', tube(m, 0.0021, 5, smooth=0, caps=None), color=cord, cull=False)
            for yk in (yp - 0.030, yr + 0.004):
                k.add('fabric', lathe([(0.004, -0.016), (0.0085, -0.012), (0.0095, 0), (0.0085, 0.012), (0.004, 0.016)], 12, sharp=70), at=(0, yk, 0), color=lin(cord).shade(0.9), cull=False)
            for i in range(14):
                a = TAU * i / 14
                l_ = k.r(0.085, 0.125)
                k.add('fabric', tube([(0.004 * math.cos(a), yp - 0.040, 0.004 * math.sin(a)), (0.012 * math.cos(a), yp - 0.040 - l_ * 0.5, 0.012 * math.sin(a)), (0.016 * math.cos(a), yp - 0.040 - l_, 0.016 * math.sin(a))], 0.0019, 4, smooth=2, caps=None), color=cord, cull=False)
        elif v == 1:
            for i in range(3):
                a = TAU * i / 3 + 0.4
                A = np.array([(r * 0.985) * math.cos(a), yp + ph * 0.93, (r * 0.985) * math.sin(a)])
                B = np.array([0.006 * math.cos(a), yr, 0.006 * math.sin(a)])
                n = int(np.linalg.norm(B - A) / 0.020)
                d = (B - A) / n
                lk = tube([(x, y, 0) for x, y in rrect(0.0092, 0.0240, 0.0045, 1)], 0.0013, 4, smooth=0, closed=True)
                k.add('brass', join([lk.rot(y=90 * (q % 2)).align(d, A + d * (q + 0.5)) for q in range(n)]), color=(0.85, 0.8, 0.7), cull=False, crevice=0)
                k.add('brass', torus(0.0075, 0.0018, 12, 5).rot(x=90, y=-math.degrees(a)), at=tuple(A), cull=False)
        else:
            for i in range(3):
                a = TAU * i / 3 + 0.2
                k.add('brass', rod((r * 1.045 * math.cos(a), yp + ph * 0.80, r * 1.045 * math.sin(a)), (0.004 * math.cos(a), yr, 0.004 * math.sin(a)), 0.0022, 6), cull=False)
                k.add('brass', sphere(0.0052, 10, 6), at=(r * 1.045 * math.cos(a), yp + ph * 0.80, r * 1.045 * math.sin(a)))
            k.add('brass', torus(r * 1.02, 0.0042, 40, 8), at=(0, yp + ph * 0.80, 0), cull=False)
        if v == 2:
            fern(k, ys + 0.006, min(top - 0.06, ys + min(drop * 0.75, R * 1.3)), R, low=y0, n=64, L=L)
        else:
            P = cards('heart2') if v == 0 else cards('ivy')
            cols = POTHOS if v == 0 else IVY
            size = (0.082 if v == 0 else 0.066) * min(1.35, max(0.8, R / 0.27))
            n = 16 if v == 0 else 19
            for i in range(n):
                a = TAU * i / n + k.r(-0.18, 0.18)
                c, s = math.cos(a), math.sin(a)
                o = min(R - size * 0.72, r * k.r(1.12, 1.36))
                ln = (ys - y0 - 0.03) * (k.r(0.26, 0.62) if i % 3 else k.r(0.80, 0.99))
                b = k.r(-0.4, 0.4)
                w_ = [(o * math.cos(a + b * f) * k.r(0.90, 1.04), ys - ln * f, o * math.sin(a + b * f) * k.r(0.90, 1.04)) for f in (0.30, 0.55, 0.78, 1.0)]
                vine(k, L, [(r * 0.45 * c, ys + 0.006, r * 0.45 * s), (r * 0.90 * c, ys + 0.028, r * 0.90 * s), (r * 1.10 * c, ys + 0.004, r * 1.10 * s), *w_], P, size, cols, gap=size * 0.62, out=(c, s))
            m = 46
            for i in range(m):     # crown over the pot
                a = i * 2.4
                q = r * math.sqrt((i + 0.5) / m) * 1.02
                L.add(P[i % len(P)], (q * math.cos(a), ys + 0.02 + 0.075 * (1 - q / r) + k.r(0, 0.022), q * math.sin(a)), math.degrees(math.atan2(math.cos(a), math.sin(a))) + k.r(-35, 35), k.r(-14, 46), k.r(-26, 26), size * k.r(0.9, 1.25), green(k, cols[i % 4]))
    else:
        th = min(0.24, H * 0.16)
        head = min(0.26, H * 0.16) if v == 4 else min(0.14, H * 0.10)
        yt = top - head               # rim of the trough
        dt = min(D * 0.55, 0.36)
        zt = -D / 2 + dt / 2 + 0.002
        w = W - 0.004
        o = rrect(w, dt, 0.006, 2)
        ring = lambda ins, y: [(x * (1 - 2 * ins / w), y, -z_ * (1 - 2 * ins / dt) + zt) for x, z_ in o]
        k.add('paint', loft([ring(0.004, yt - th), ring(0, yt - th + 0.003), ring(0, yt - 0.003), ring(0.001, yt), ring(0.004, yt), ring(0.005, yt - 0.003), ring(0.005, yt - 0.05)], sharp=32), color=col, cull=False)
        for x in np.linspace(-w / 2, w / 2, max(2, round(W / 1.2)) + 1)[1:-1]:
            k.add('paint', box(0.004, th - 0.004, 0.0012), at=(x, yt - th / 2, zt + dt / 2 + 0.0006), color=col.shade(0.6), cull=False)
        foliage.soil(k, 0, yt - 0.025, square=(w - 0.012, dt - 0.012), bark=0, seed=k.v) if zt == 0 else _bed(k, w - 0.012, dt - 0.012, yt - 0.022, zt)
        P, Pv = cards('heart'), cards('ivy6')
        fall = yt - y0
        z0 = zt + dt / 2
        n = int(np.clip(W / 0.042, 12, 64))
        # a veil, not a row of strings: many short shoots thicken the top, few reach the floor, all of them wander
        ph = [k.r(0, TAU) for _ in range(3)]
        ln_ = []
        for i in range(n):
            env = 0.80 + 0.16 * math.sin(i / n * W * 2.3 + ph[0]) + 0.08 * math.sin(i / n * W * 6.1 + ph[1])
            ln_.append(fall * min(0.992, env * (0.16 + 0.84 * ((i * 0.6180339 + 0.31) % 1.0) ** 1.35)))
        ln_[n // 3] = fall * 0.992
        gap0 = max(0.030, sum(ln_) * 8 / 14200)
        for i, ln in enumerate(ln_):
            x = -W / 2 + W * (i + 0.5) / n + k.r(-0.03, 0.03)
            iv = math.sin(x * 2.1 + ph[2]) + 0.6 * math.sin(x * 5.3) + k.r(-0.5, 0.5) > 0.15      # both species keep to patches
            zo = min(D / 2 - 0.045, z0 + k.r(0.010, 0.11))
            size = (0.074 if iv else 0.090) * k.r(0.86, 1.14) * (1.0 + 0.10 * (ln < fall * 0.4))
            m = max(3, int(ln / 0.26))
            path = [(x, yt - 0.02, zt + dt * 0.1), (x, yt + 0.030, z0 - 0.03), (x + k.r(-0.01, 0.01), yt - 0.006, z0 + 0.022)]
            dx, dz = 0.0, 0.0
            for j in range(1, m + 1):
                dx += k.r(-0.045, 0.045)
                dz = 0.6 * dz + k.r(-0.022, 0.022)
                path.append((x + dx, yt - ln * j / m, zo + dz))
            path = [(float(np.clip(a, -W / 2 + 0.02, W / 2 - 0.02)), b, float(np.clip(c, -D / 2 + 0.02, D / 2 - 0.02))) for a, b, c in path]
            vine(k, L, path, Pv if iv else P, size, IVY if iv else POTHOS, gap=gap0 * (0.88 if iv else 1.1), out=(0.0, 1.0), twirl=88, hang_=(-82, -26), tip=0.50, per=2)
        for i in range(int(W * dt / 0.0032)):         # the surface is overgrown
            iv = k.r() < 0.4
            x, z_ = k.r(-w / 2 + 0.03, w / 2 - 0.03), zt + k.r(-dt / 2 + 0.02, dt / 2 + 0.02)
            L.add(Pv[i % 3] if iv else P[i % 3], (x, yt + k.r(-0.01, 0.055), z_), k.r(-90, 90), k.r(-24, 50), k.r(-26, 26), k.r(0.070, 0.115), green(k, (IVY if iv else POTHOS)[i % 4]))
        if v == 4:
            m = max(2, round(W / 0.36))
            for i in range(m):
                x = -W / 2 + W * (i + 0.5) / m + k.r(-0.05, 0.05)
                if i % 2 == 0:
                    fern(k, yt - 0.01, top - 0.005, min(0.32, head * 1.35), n=15, L=L, at=(x, zt + 0.02), pairs=15)
                else:
                    grass_tuft(k, L, (x, yt - 0.01, zt), head * 0.98, 0.1, 18)
    L.limit(21000 - k.tris)
    L.flush(shape=lim)
    k.tuck('paint')


def _bed(k: Kit, w: float, d: float, y: float, z: float, x=0.0) -> None:
    """Flat strip of potting mix with a slight crown."""
    nx = max(2, round(w / 0.25))
    P = [[(x - w / 2 + w * i / nx, y + (0.012 if j == 1 else 0.0) + 0.004 * math.sin(i * 2.1 + j), z + d / 2 - d * j / 2) for i in range(nx + 1)] for j in range(3)]
    g = sheet(np.array(P), soft=True)
    k.add('soil', g if g.face_normals()[0][:, 1].mean() > 0 else g.flip(), uv='box', cull=False)


# ═════════════════════════════ planter ═════════════════════════════

@kind('planter', budget=23000)
def planter(k: Kit) -> None:
    """Trough along x with a planting that suits it. The trough is min(0.45 h, 0.5 m) high: levels sink it into concrete boxes.

    0 walnut slats on steel feet, snake plants                       101, 109, 107
    1 powder-coated steel (`color`), jungle mix of fern, pothos and strelitzia    101, 102, 108, 110
    2 dark liner for concrete boxes: grasses, ivy over the rim       110 (atrium, deck)
    3 fluted brass, clipped box hedge                                109, 106 lobby, 110 reception
    4 board-marked concrete trough (`color`): clipped box balls, lavender, feather grass      110 deck, 102"""
    v = k.v % 5
    W, H, D = k.w, k.h, k.d
    y0 = -H / 2
    ph = min(H * 0.45, 0.5)
    k.gap = 0.3
    yt = y0 + ph
    col = k.accent('#3a2a20', '#2f5a52', '#3b3a37', '#c9a55c', '#cfc6b8')
    wall = 0.016
    if v == 0:
        n = max(3, round((ph - 0.03) / 0.075))
        bh = (ph - 0.030) / n
        k.add('plastic', box(W - 0.05, ph - 0.05, D - 0.05).drop('py'), at=(0, y0 + 0.035 + (ph - 0.05) / 2, 0), color='#121314', cull=False)
        for i in range(n):
            y = y0 + 0.030 + bh * (i + 0.5)
            s = 1 + k.r(-0.12, 0.10)
            for sz in (-1, 1):
                k.add('walnut', box(W - 0.0, bh - 0.007, 0.018, 0.0025, 1), at=(0, y, sz * (D / 2 - 0.009)), color=(s, s, s), grain='x')
            for sx in (-1, 1):
                k.add('walnut', box(0.018, bh - 0.007, D - 0.037, 0.0025, 1), at=(sx * (W / 2 - 0.009), y, 0), color=(s * 0.96, s * 0.96, s * 0.96), grain='z')
        m = max(2, round(W / 0.8) + 1)
        for i in range(m):
            x = -W / 2 + 0.07 + (W - 0.14) * i / (m - 1)
            k.add('paint', box(0.030, 0.030, D - 0.03, 0.002, 1), at=(x, y0 + 0.015, 0), color='#1b1c1e')
            for sz in (-1, 1):
                for j in (0, n - 1):
                    with k.frame(at=(x, y0 + 0.030 + bh * (j + 0.5), sz * D / 2), rot=(0, 0 if sz > 0 else 180, 0)):
                        hw.screw(k, 0.0038, 'flat', '#8a7a55', 'brass')
        wall = 0.022
    elif v in (1, 2):
        g_ = 0.024 if v == 1 else 0.0        # shoots hang in front of the steel
        w1, d1 = W - 2 * g_, D - 2 * g_
        o = rrect(w1, d1, 0.012, 3)
        ring = lambda ins, y: [(x * (1 - 2 * ins / w1), y, -z * (1 - 2 * ins / d1)) for x, z in o]
        foot = 0.018 if v == 1 else 0.0
        k.add('paint', loft([ring(0.004, y0 + foot), ring(0.0, y0 + foot + 0.004), ring(0, yt - 0.004), ring(0.0015, yt), ring(0.024, yt), ring(0.026, yt - 0.003), ring(0.026, yt - 0.08)], sharp=32), color=col, cull=False)
        if foot:
            k.add('rubber', box(w1 - 0.05, foot, d1 - 0.05), at=(0, y0 + foot / 2, 0), color='#141516')
            for x in np.linspace(-W / 2, W / 2, max(1, round(W / 1.1)) + 1)[1:-1]:
                for sz in (-1, 1):
                    k.add('paint', box(0.0025, ph - foot - 0.004, 0.0010), at=(x, (y0 + foot + yt) / 2, sz * (d1 / 2 + 0.0001)), color=col.shade(0.4), cull=False, crevice=0)
        wall = 0.026 + g_
    elif v == 3:
        # convex reeds between two plain bands
        n = max(6, round((2 * (W + D)) / 0.034 / 4) * 4)
        k.add('brass', box(W, 0.030, D, 0.003, 1), at=(0, y0 + 0.015, 0), color=(0.5, 0.44, 0.36), grain='x')
        k.add('brass', box(W - 0.018, ph - 0.03, D - 0.018).drop('py ny'), at=(0, (y0 + yt) / 2, 0), color=(0.42, 0.36, 0.28), grain='y')
        for q in range(4):
            L_, f = (W, D / 2) if q % 2 == 0 else (D, W / 2)
            m = max(2, round((L_ - 0.02) / 0.034))
            with k.frame(rot=(0, 90 * q, 0)):
                r = (L_ - 0.02) / m / 2
                half = [(r * 0.96 * math.cos(a), r * 0.62 * math.sin(a)) for a in np.linspace(0, math.pi, 7)]
                gs = [loft([[(x + -L_ / 2 + 0.01 + r * (2 * i + 1), y, z) for x, z in half] for y in (y0 + 0.030, yt - 0.030)], caps=False, closed_ring=False, sharp=60) for i in range(m)]
                gs = [g if (g.face_normals()[0][:, 2]).sum() > 0 else g.flip() for g in gs]
                k.add('brass', join([g._like(uv=None) for g in gs]), at=(0, 0, f - 0.0095), color=(0.95, 0.90, 0.80), grain='y', uv='box', cull=False)
        o = rrect(W, D, 0.004, 2)
        ring = lambda ins, y: [(x * (1 - 2 * ins / W), y, -z * (1 - 2 * ins / D)) for x, z in o]
        k.add('brass', loft([ring(0.004, yt - 0.034), ring(0, yt - 0.031), ring(0, yt - 0.002), ring(0.002, yt), ring(0.016, yt), ring(0.018, yt - 0.002), ring(0.018, yt - 0.08)], caps=False, sharp=32), cull=False)
        wall = 0.018
    else:
        t = 0.045
        o = rrect(W, D, 0.0)
        ring = lambda ins, y: [(x * (1 - 2 * ins / W), y, -z * (1 - 2 * ins / D)) for x, z in o]
        n = max(2, round(ph / 0.11))
        rows = []
        for i in range(n):         # board joints as fine ridges
            a, b = y0 + ph * i / n, y0 + ph * (i + 1) / n
            e = k.r(0, 0.0012)
            rows += [ring(0.0022, a + 0.0004), ring(0.0004 + e, a + 0.004), ring(0.0004 + e, b - 0.004)]
        cast(k, loft(rows + [ring(0.003, yt - 0.001), ring(0.005, yt), ring(t - 0.004, yt), ring(t, yt - 0.004), ring(t, yt - 0.09)], caps=False, sharp=18), color=lin(col).shade(1.75) if not col.accent else col.shade(1.75), uv='box', cull=False)
        for sz in (-1, 1):
            for x in np.linspace(-W / 2, W / 2, max(1, round(W / 0.9)) + 1)[1:-1] if W > 1.3 else (0,):
                cast(k, disc(0.013, 12, 'z'), at=(x, y0 + ph * 0.55, sz * (D / 2 + 0.0003)), rot=(0, 0 if sz > 0 else 180, 0), color=(0.55, 0.55, 0.55), cull=False, crevice=0)
        wall = t
    ys = yt - 0.030
    _bed(k, W - 2 * wall, D - 2 * wall, ys, 0)
    iw, idp = W - 2 * wall, D - 2 * wall
    top = H / 2 - 0.003
    h = top - ys
    L = Leaves(k)
    lim = lambda V: np.stack([np.clip(V[:, 0], -W / 2 + 0.002, W / 2 - 0.002), np.clip(V[:, 1], y0 + 0.004, H / 2 - 0.001), np.clip(V[:, 2], -D / 2 + 0.002, D / 2 - 0.002)], 1)
    if v == 0:
        # clumps of different age, crowded in places; none stands on the centre line
        n = max(1, round(iw / (0.155 if W < 2.2 else 0.20)))
        lim_ = (-W / 2 + 0.03, W / 2 - 0.03, -D / 2 + 0.03, D / 2 - 0.03)
        spots = [(float(np.clip(-iw / 2 + iw * (i + 0.5) / n + k.r(-0.055, 0.055), -iw / 2 + 0.07, iw / 2 - 0.07)), ((-1) ** i * 0.20 + k.r(-0.10, 0.10)) * idp, min(0.105, idp * 0.30) * k.r(0.85, 1.15), lim_) for i in range(n)]
        sansevieria(k, ys + 0.004, top, spots, n_per=9 if W < 2.6 else 8, segs=9)
    elif v == 1:
        n = max(3, round(iw / (0.27 if W < 3.2 else 0.36)))
        for i in range(n):
            x = -iw / 2 + iw * (i + 0.5) / n + k.r(-0.03, 0.03)
            z = (0.16 if i % 2 else -0.16) * idp + k.r(-0.05, 0.05) * idp
            t = (i * 2 + k.v // 5) % 3
            if t == 0:
                fern(k, ys, min(top, ys + h * 0.72), min(0.36, D * 0.62), low=y0 + ph * 0.4, n=30, L=L, at=(x, z), pairs=16)
            elif t == 1:       # strelitzia-like paddles
                pr = [torn(i) for i in range(3)]
                for q in range(9):
                    f = q / 8
                    ya = (q * 137.5 + i * 40) * DEG
                    pet = h * (0.62 - 0.22 * f)
                    el = (87 - 30 * f) * DEG
                    out = pet * math.cos(el)
                    a = np.array([x, ys, z])
                    b = a + (math.sin(ya) * out, pet * math.sin(el), math.cos(ya) * out * min(1, D * 0.9))
                    stalk(k, [a, (a + b) / 2 + (0, 0.01, 0), b], 0.0070, 0.0036, '#5f8a45', 5, 2)
                    size = min(h * 0.44, top - b[1] + 0.05)
                    L.add(pr[q % 3], b, math.degrees(ya), 62 - 30 * f, k.r(-20, 20), size, green(k, ('#3f7a3a', '#2f6a35', '#4c8740')[q % 3], 0.1))
            else:              # philodendron: hearts on stalks
                pr = cards('phil')
                for q in range(24):
                    f = q / 23
                    ya = (q * 137.5) * DEG
                    pet = h * 0.62 * k.r(0.6, 1.0) * (0.55 + 0.45 * f)
                    el = (30 + 50 * f) * DEG
                    out = min(pet * math.cos(el), 0.26)
                    a = np.array([x, ys, z])
                    b = a + (math.sin(ya) * out, pet * math.sin(el), math.cos(ya) * min(out, D * 0.42))
                    if q % 2:
                        stalk(k, [a, b], 0.0022, 0.0016, '#7d9a4a', 4, 0)
                    L.add(pr[q % 3], b, math.degrees(ya) + k.r(-20, 20), k.r(-30, 22), k.r(-18, 18), k.r(0.13, 0.19), green(k, POTHOS[q % 4]))
        # low edge: pothos trailing over the front and back
        P = cards('heart')
        m = max(5, round(2 * iw / 0.12))
        for i in range(m):
            x = -iw / 2 + iw * (i + 0.5) / m + k.r(-0.03, 0.03)
            sz = 1 if i % 2 else -1
            ln = ph * k.r(0.25, 0.8)
            zf = D / 2 - 0.013
            vine(k, L, [(x, ys, sz * idp * 0.2), (x, yt + 0.030, sz * (D / 2 - 0.055)), (x + k.r(-0.02, 0.02), yt + 0.004, sz * zf), (x + k.r(-0.04, 0.04), yt - ln * 0.5, sz * zf), (x + k.r(-0.05, 0.05), yt - ln, sz * zf)], P, 0.075, POTHOS, gap=0.050, out=(0, sz), hang_=(-84, -50))
    elif v == 2:
        n = min(26, max(3, round(iw / 0.17)) * max(1, round(idp / 0.26)))
        for i in range(n):
            x = -iw / 2 + iw * ((i * 0.6180339) % 1.0)
            z = -idp / 2 + idp * (0.15 + 0.70 * ((i * 0.7548777) % 1.0))
            t = i % 4
            hh = h * (1.0, 0.76, 0.90, 0.66)[t] * k.r(0.88, 1.0)
            grass_tuft(k, L, (x, ys, z), hh, 0.1, 40 if n < 14 else 26, (('#6a8744', '#7b9450', '#59763c'), ('#94945c', '#83884b', '#a29c68'), ('#4f7d3c', '#648f45', '#3f6d35'), ('#7f9a4d', '#6a8a42', '#93a85a'))[t])
        iv = cards('ivy6')
        for i in range(int(min(900, iw * idp / 0.0016))):      # ivy covers the soil and leans over the rim
            x, z = -iw / 2 + iw * ((i * 0.6180339 + 0.2) % 1.0), -idp / 2 + idp * ((i * 0.7548777 + 0.1) % 1.0)
            edge = min(iw / 2 - abs(x), idp / 2 - abs(z)) < 0.06
            yaw = math.degrees(math.atan2(x / iw, z / idp)) + k.r(-60, 60) if edge else k.r(0, 360)
            L.add(iv[i % 2], (x, ys + k.r(0.004, 0.030) + (0.026 if edge else 0), z), yaw, k.r(-14, 14) if edge else k.r(0, 34), k.r(-20, 20), k.r(0.055, 0.085), green(k, IVY[i % 4]))
    elif v == 3:
        hedge(k, L, iw + 0.02, h, idp + 0.02, ys)
    else:
        # clipped balls with lavender and feather grass between them: nothing of it is on the same grid
        n = max(2, round(iw / (0.40 if W < 2.4 else 0.52)))
        gp = _grass_protos()
        balls = [i for i in range(n) if i % 3 == 0] or [0]
        bt = min(1500, 7800 // (5 * len(balls)))
        for i in range(n):
            x = -iw / 2 + iw * (i + 0.5) / n + k.r(-0.02, 0.02)
            z = k.r(-0.10, 0.10) * idp
            if i % 3 == 0:
                rr = min(0.23, idp * 0.56, h * 0.44) * (1.0, 0.84, 0.92)[(i // 3) % 3]
                c = np.array([x, ys + rr * 0.86, z * 0.4])
                g = sphere(1.0, 26, 18)
                leafy(k, c + g.v * (rr - 0.014), g.v, np.split(g.lv, np.cumsum(g.lt)[:-1]))
                u = np.array([_sphere_dir(q, bt) for q in range(bt)])
                skin(k, L, c + u * rr, u, 4 * math.pi * rr * rr, BOX)
            elif i % 3 == 1:              # lavender
                m = 150
                for q in range(m):
                    a, rad = q * 2.4, 0.16 * math.sqrt((q + 0.5) / m)
                    p = (x + rad * math.cos(a) * 1.25, ys, z + rad * math.sin(a) * min(1, idp / 0.34))
                    hh = h * k.r(0.40, 0.58)
                    yaw = math.degrees(math.atan2(math.cos(a), math.sin(a)))
                    el = 86 - 34 * rad / 0.16 + k.r(-5, 5)
                    L.add(gp[0], p, yaw, el, k.r(-20, 20), hh, green(k, ('#7d9279', '#6c846b')[q % 2], 0.1) * (0.70 + 0.3 * (q / m)))
                    if q % 3 == 0:        # spikes stand well above the leaves
                        e2 = (el - 2) * DEG
                        d = np.array([math.sin(yaw * DEG) * math.cos(e2), math.sin(e2), math.cos(yaw * DEG) * math.cos(e2)])
                        hs = h * k.r(0.70, 0.93)
                        e = np.array(p) + d * hs
                        k.add('paint', foliage.stem([np.array(p) + d * hh * 0.5, e], 0.0011, 0.0009, 3, 0), color='#7f9674', cull=False, crevice=0)
                        sp = lathe([(0, 0), (0.0062, 0.008), (0.0044, 0.0145), (0.0074, 0.020), (0.0048, 0.028), (0.0068, 0.033), (0.0040, 0.042), (0.0048, 0.047), (0, 0.060)], 5, sharp=50)
                        k.add('fabric', sp.align(d, tuple(e - d * 0.055)), color=('#75649f', '#8a78b4', '#64548f')[(q // 3) % 3], cull=False, crevice=0)
            else:                         # feather grass
                grass_tuft(k, L, (x, ys, z), h * 1.02, 0.1, 64, ('#a3a06e', '#8d9562', '#b5ab7c'))
    L.limit(21500 - k.tris)
    L.flush(shape=lim)
    k.tuck('paint', 'fabric')


def _sphere_dir(i: int, n: int) -> np.ndarray:
    y = 1 - 2 * (i + 0.5) / n
    r = math.sqrt(max(0, 1 - y * y))
    a = i * 2.399963
    return np.array([r * math.cos(a), y, r * math.sin(a)])


BOX = ('#3b6b35', '#2f5a2d', '#4b7f3f', '#2a4f29')


def skin(k: Kit, L: Leaves, P, N, area: float, cols, *, thick=0.022) -> None:
    """Clipped foliage: small leaves on a surface, most of them lying like shingles, some sticking out where the shears missed
    them. What is behind the skin is darker, the outermost tips are this year's growth."""
    pr = [lamina(q, w, 0, 1, fold=f, droop=d, seed=i) for i, (q, w, f, d) in enumerate((('lens3', 0.62, 10, 18), ('lens', 0.64, 18, 40), ('lens', 0.60, 14, 8)))]
    n = len(P)
    size = min(0.058, math.sqrt(area / n) * 1.95)
    for i in range(n):
        dep = k.r(0, 1) ** 1.5 * thick
        nn = N[i]
        yaw = math.degrees(math.atan2(nn[0], nn[2])) + k.r(-75, 75)
        up = math.degrees(math.asin(np.clip(nn[1], -1, 1)))
        loose = i % 9 == 0
        pitch = (k.r(-20, 60) if loose else up * 0.35 + k.r(-62, -14) * (1 - 0.8 * abs(nn[1]))) if nn[1] < 0.8 else k.r(-8, 58 if loose else 26)
        c = green(k, cols[i % len(cols)] if not (loose and dep < thick * 0.3) else '#6f9a4c', 0.13)
        L.add(pr[i % 3], P[i] - nn * (dep + 0.006), yaw, pitch, k.r(-40, 40), size * k.r(0.80, 1.14), c * (1.10 - 0.34 * dep / thick))


def leafy(k: Kit, P: np.ndarray, N: np.ndarray, F, color='#2f4d24') -> None:
    """The mass of a clipped plant behind its outer leaves: a lumpy skin whose looped texture reads as thousands of tiny leaves."""
    x, y, z = P.T
    q = np.sin(x * 47 + 3 * np.sin(z * 19)) * np.sin(y * 43 + 2 * np.sin(x * 23)) * np.cos(z * 45 + y * 9)
    q2 = np.sin(x * 103 + y * 31) * np.sin(y * 97 + z * 41) * np.cos(z * 91 - x * 27)
    V = P + N * (0.011 * q + 0.006 * q2)[:, None]
    g = Geo(V, F, soft=True, sharp=80).weld(1e-5)
    g = g._like(uv=None)
    tone = lambda p, n: 0.72 + 0.30 * np.clip(0.5 + 0.5 * np.sin(p[:, 0] * 47 + 3 * np.sin(p[:, 2] * 19)) * np.sin(p[:, 1] * 43 + 2 * np.sin(p[:, 0] * 23)) * np.cos(p[:, 2] * 45 + p[:, 1] * 9) + 0.25 * np.sin(p[:, 0] * 13 + p[:, 1] * 11), 0, 1)
    k.add('boucle', g, color=color, uv='box', cull=False, crevice=0, vcol=tone)


def hedge(k: Kit, L: Leaves, w: float, h: float, d: float, y0: float) -> None:
    """Clipped box."""
    c = np.array([0, y0 + h / 2, 0])

    def soften(q, nn, ins=0.0):              # the edges are broken, not sharp
        r = np.array([w, h, d]) / 2 - ins - 0.030
        o = np.maximum(np.abs(q - c) - r, 0) * np.sign(q - c)
        lo = np.linalg.norm(o)
        if (np.abs(o) > 1e-6).sum() > 1:
            nn = o / lo
        return (c + np.clip(q - c, -r, r) + nn * 0.030), nn
    e = 0.020
    P, N, F = [], [], []
    st = max(0.042, math.sqrt((2 * h * (w + d) + w * d) / 2400))
    for ax, sg in ((2, 1), (2, -1), (0, 1), (0, -1), (1, 1)):
        a_, b_ = [i for i in range(3) if i != ax]
        dim = np.array([w, h, d]) - 2 * e
        na, nb = max(2, round(dim[a_] / st)), max(2, round(dim[b_] / st))
        o = len(P)
        for j in range(nb + 1):
            for i in range(na + 1):
                q = c.copy()
                q[a_] += dim[a_] * (i / na - 0.5)
                q[b_] += dim[b_] * (j / nb - 0.5)
                q[ax] += sg * dim[ax] / 2
                nn = np.zeros(3)
                nn[ax] = sg
                q, nn = soften(q, nn, e)
                P.append(q)
                N.append(nn)
        out = np.zeros(3)
        out[ax] = sg
        for j in range(nb):
            for i in range(na):
                f = [o + j * (na + 1) + i, o + j * (na + 1) + i + 1, o + (j + 1) * (na + 1) + i + 1, o + (j + 1) * (na + 1) + i]
                m = np.cross(P[f[1]] - P[f[0]], P[f[2]] - P[f[0]]) @ out
                F.append(f if m > 0 else f[::-1])
    leafy(k, np.array(P), np.array(N), F)
    area = 2 * h * (w + d) + w * d
    n = int(min(3900, area / 0.00048))
    faces = [w * h, w * h, d * h, d * h, w * d * 1.8]          # one looks down on a hedge: more leaves on top
    cum = np.cumsum(faces) / sum(faces)
    P, N = [], []
    for i in range(n):
        f = min(4, int(np.searchsorted(cum, (i + 0.5) / n)))
        a, b = (i * 0.6180339887) % 1.0, (i * 0.7548776662 + 0.3) % 1.0
        nn = np.array([(0, 0, 1), (0, 0, -1), (1, 0, 0), (-1, 0, 0), (0, 1, 0)][f], float)
        if f < 2:
            p = ((a - 0.5) * w, y0 + 0.01 + b * (h - 0.01), nn[2] * d / 2)
        elif f < 4:
            p = (nn[0] * w / 2, y0 + 0.01 + b * (h - 0.01), (a - 0.5) * d)
        else:
            p = ((a - 0.5) * w, y0 + h, (b - 0.5) * d)
        q, nn = soften(np.array(p), nn)
        P.append(q - nn * 0.004 * math.sin(p[0] * 9 + p[1] * 7 + 1) ** 2)
        N.append(nn)
    skin(k, L, np.array(P), np.array(N), area, BOX)


# ═════════════════════════════ tree ═════════════════════════════

def grow(k: Kit, seeds, attract: np.ndarray, *, step: float, near: float, kill: float, pull=(0, 0.1, 0), wob=0.25, iters=90, cap=900):
    """Space colonisation: branches grow towards free places in the crown. seeds = [(pos, parent index)]. Returns nodes, parents."""
    from scipy.spatial import cKDTree
    X = [np.asarray(p, float) for p, _ in seeds]
    par = [q for _, q in seeds]
    A = np.asarray(attract, float)
    pull = np.asarray(pull, float)
    alive = np.ones(len(A), bool)
    kids: dict[int, int] = {}
    for _ in range(iters):
        if not alive.any() or len(X) > cap:
            break
        tr = cKDTree(np.array(X))
        d, j = tr.query(A[alive])
        ok = d < near
        if not ok.any():
            # nothing in reach: walk the closest tip towards the crown
            i = int(np.argmin(d))
            tgt = A[alive][i]
            b = int(j[i])
            v = tgt - X[b]
            X.append(X[b] + v / np.linalg.norm(v) * step)
            par.append(b)
            continue
        dirs: dict[int, np.ndarray] = {}
        for a, b in zip(A[alive][ok], j[ok]):
            v = a - X[b]
            dirs[int(b)] = dirs.get(int(b), np.zeros(3)) + v / max(1e-6, np.linalg.norm(v))
        grew = False
        for b in sorted(dirs):
            if kids.get(b, 0) >= 3:
                continue
            v = dirs[b]
            v = v / max(1e-6, np.linalg.norm(v)) + pull + k.rng.uniform(-wob, wob, 3)
            p = X[b] + v / np.linalg.norm(v) * step
            X.append(p)
            par.append(b)
            kids[b] = kids.get(b, 0) + 1
            grew = True
        d2, _ = cKDTree(np.array(X)).query(A)
        alive &= d2 > kill
        if not grew:
            break
    return np.array(X), np.array(par)


def limbs(k: Kit, X, par, r_tip: float, r_base: float, color, *, e=2.35, rough=0.10, thin=0.0032, seg0=11, flare=0.0, lobes=5, muscle=0.0):
    """Wood for a grown skeleton: pipe-model radii, one tapered tube per chain. Returns radii and the list of leaf twigs.
    flare: how far the foot of the trunk swells into root buttresses; muscle: depth of the strands that wind up an old trunk."""
    n = len(X)
    ch: list[list[int]] = [[] for _ in range(n)]
    for i, q in enumerate(par):
        if q >= 0:
            ch[q].append(i)
    r = np.zeros(n)
    for i in range(n - 1, -1, -1):        # parents always come first
        r[i] = max(r_tip, sum(r[c] ** e for c in ch[i]) ** (1 / e)) if ch[i] else r_tip
    f = math.log(r_base / r_tip) / max(1e-6, math.log(r[0] / r_tip))
    r = r_tip * (r / r_tip) ** f
    size = [1] * n
    for i in range(n - 1, 0, -1):
        if par[i] >= 0:
            size[par[i]] += size[i]
    starts = [i for i in range(n) if par[i] < 0]
    done = set()
    while starts:
        i = starts.pop()
        chain = [par[i], i] if par[i] >= 0 else [i]
        while ch[chain[-1]]:
            cs = sorted(ch[chain[-1]], key=lambda c: (-r[c], -size[c], c))
            starts += cs[1:]
            chain.append(cs[0])
        rr = np.array([min(r[c], r[i] * 1.02) for c in chain])
        if len(rr) > 4:                    # wood tapers, it does not step down where a limb leaves
            for _ in range(3):
                rr[1:-1] = (rr[:-2] + 2 * rr[1:-1] + rr[2:]) / 4
        if par[i] >= 0:                    # collar where the branch leaves its parent
            rr[0] = min(r[par[i]] * 0.92, rr[1] * 1.75)
        if max(rr) < thin and len(chain) < 3:
            continue
        keep = [0] + [q for q in range(1, len(chain) - 1) if q % (1 if rr[q] > 0.02 else 2) == 0] + [len(chain) - 1]
        P, Q = X[[chain[q] for q in keep]], rr[keep]
        if len(P) < 2:
            continue
        ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
        if ln[-1] < 1e-6:
            continue
        ln /= ln[-1]
        big = float(Q[0] if par[i] < 0 else Q[1])
        root = par[i] < 0 and flare > 0
        seg = (26 if flare > 0.7 else 18) if root else seg0 if big > r_base * 0.5 else 7 if big > 0.018 else 5 if big > 0.007 else 3
        if root:             # more rows where the foot swells
            total = float(ln[-1] and np.linalg.norm(np.diff(P, axis=0), axis=1).sum())
            t_ = np.unique(np.concatenate([ln, np.linspace(0, min(0.9, r_base * 7 / total), 9) ** 1.0]))
            t_ = t_[np.concatenate([[True], np.diff(t_) > 0.004])]
            t_[-1] = 1.0
            P, Q, ln = np.stack([np.interp(t_, ln, P[:, c]) for c in range(3)], 1), np.interp(t_, ln, Q), t_
        g = tube(P, 1.0, seg, smooth=0, caps='flat' if big > 0.007 else None, scale=lambda t, ln=ln, Q=Q: float(np.interp(t, ln, Q)))
        g.uv = g.uv * (1.0, big)        # the unit tube was scaled: bark keeps its real size round the stem
        if big > 0.012:
            g = g.noise(big * rough, 0.10 / big, k.v + len(chain)).shade(soft=True, sharp=80)
        if root:
            ph = 0.0

            def foot(p, P=P, Q=Q, ph=ph):
                y0_ = P[0][1]
                c = np.stack([np.interp(p[:, 1], P[:, 1], P[:, 0]), p[:, 1], np.interp(p[:, 1], P[:, 1], P[:, 2])], 1) if (np.diff(P[:, 1]) > 0).all() else np.stack([np.full(len(p), P[0][0]), p[:, 1], np.full(len(p), P[0][2])], 1)
                d = p - c
                a = np.arctan2(d[:, 2], d[:, 0])
                h = np.clip(p[:, 1] - y0_, 0, None) / r_base
                f = np.exp(-(h / 1.7) ** 0.95)
                lobe = 0.5 + 0.5 * np.cos(lobes * a)
                m_ = muscle * np.exp(-h / 26) * (0.6 * np.cos(3 * a + h * 0.42 + ph) + 0.4 * np.cos(5 * a - h * 0.27 + 2 * ph))
                return c + d * (1 + flare * f * (0.45 + 0.85 * lobe) + m_ * (1 - 0.6 * f))[:, None]
            g = g.deform(foot).shade(soft=True, sharp=80)
        def weather(p, nn, ph=len(chain)):       # rain streaks, darker towards the ground
            q = 0.93 + 0.09 * np.sin(p[:, 0] * 61 + p[:, 2] * 47 + ph) * np.sin(p[:, 1] * 5.1 + ph)
            return q * (0.74 + 0.26 * np.clip((p[:, 1] - X[0][1]) / (r_base * 5), 0, 1)) if root else q
        k.add(color[0], g, color=color[1], grain=None, uv='keep', cull=False, crevice=0.5 if big > 0.01 else 0, vcol=weather, uvo=(0.12 + k.r(0, 0.2), 1.2 + k.r(-0.8, 0.8)))
        done.add(i)
    return r, ch


def tub(k: Kit, r: float, h: float, style: str, col: Col) -> float:
    """Large planter on the floor of the frame; returns the soil height."""
    if style == 'orangery':
        a = r * 1.72
        p = max(0.05, a * 0.075)
        fz = 0.05
        for sx in (-1, 1):
            for sz in (-1, 1):
                k.add('paint', box(p, h, p, 0.003, 1), at=(sx * (a / 2 - p / 2), h / 2 + 0.02, sz * (a / 2 - p / 2)), color=col, grain='y')
                k.add('brass', lathe([(p * 0.34, 0), (p * 0.40, 0.004), (p * 0.24, 0.010), (p * 0.30, 0.018), (p * 0.52, 0.018 + p * 0.45), (p * 0.38, 0.018 + p * 0.85), (0, 0.018 + p * 1.0)], 18, sharp=40), at=(sx * (a / 2 - p / 2), h + 0.020, sz * (a / 2 - p / 2)))
                k.add('brass', cyl(p * 0.42, 0.02, seg=14, bevel=0.002, bseg=1), at=(sx * (a / 2 - p / 2), 0.010, sz * (a / 2 - p / 2)), color=(0.6, 0.55, 0.48))
        for q in range(4):
            with k.frame(rot=(0, 90 * q, 0)):
                w = a - 2 * p
                z = a / 2 - p * 0.5
                for y, hh in ((0.02 + fz + p * 0.6, p * 1.2), (h + 0.02 - p * 0.75, p * 1.1)):
                    k.add('paint', box(w, hh, p * 0.62, 0.0025, 1), at=(0, y, z), color=col, grain='x')
                n = max(3, round(w / 0.085))
                ya, yb = 0.02 + fz + p * 1.2, h + 0.02 - p * 1.3
                for i in range(n):
                    k.add('paint', box(w / n - 0.004, yb - ya, p * 0.34, 0.002, 1), at=(-w / 2 + w * (i + 0.5) / n, (ya + yb) / 2, z), color=col.shade(0.94), grain='y')
                k.add('brass', torus(min(0.05, a * 0.07), 0.0045, 22, 7).rot(x=90), at=(0, (ya + yb) / 2 - 0.01, z + p * 0.24), color=(0.75, 0.70, 0.60), cull=False)
                k.add('brass', sphere(0.011, 12, 8), at=(0, (ya + yb) / 2 - 0.01 + min(0.05, a * 0.07), z + p * 0.20))
        ys = h - 0.03
        k.add('paint', box(a - 2 * p, 0.30, a - 2 * p).drop('py ny').flip(), at=(0, ys - 0.115, 0), color=col.shade(0.6), cull=False)
        foliage.soil(k, 0, ys, square=(a - 2 * p, a - 2 * p), bark=14, seed=k.v)
        return ys
    if style == 'jar':
        # thrown on a wheel: one soft curve with three raised cords
        b = catmull([(0.58, 0.0, 0), (0.70, 0.10, 0), (0.86, 0.24, 0), (0.965, 0.40, 0), (0.985, 0.54, 0), (0.93, 0.70, 0), (0.845, 0.83, 0), (0.815, 0.885, 0)], 6)
        fx = lambda y: float(np.interp(y, b[:, 1], b[:, 0]))
        cords = (0.31, 0.53, 0.735)
        ys_ = sorted([*np.linspace(0.02, 0.875, 15), *[q + e for q in cords for e in (-0.013, -0.006, 0.006, 0.013)]])
        ys_ = [y for y in ys_ if all(abs(y - q) > 0.0135 or min(abs(y - q - e) for e in (-0.013, -0.006, 0.006, 0.013)) < 1e-6 for q in cords)]
        pr = [(0, 0.004), (r * 0.50, 0.004), (r * 0.54, 0), (r * 0.57, 0)]
        pr += [(r * (fx(y) + (0.020 if any(abs(abs(y - q) - 0.006) < 1e-6 for q in cords) else 0.0)), h * y) for y in ys_]
        pr += [(r * x, h * f) for f, x in ((0.90, 0.845), (0.915, 0.885), (0.94, 0.905), (0.972, 0.90), (0.992, 0.875), (1.0, 0.845), (0.995, 0.80), (0.94, 0.765), (0.7, 0.78))]
        cast(k, lathe(pr, 44, sharp=34), color=lin(col).shade(1.75) if not col.accent else col.shade(1.75), uv='box', cull=False,
              vcol=lambda p, n: (0.90 + 0.13 * np.sin(p[:, 1] * 23 + 3 * np.sin(np.arctan2(p[:, 0], p[:, 2]) * 2)))[:, None] * np.array([1.0, 0.99, 0.97]))
        foliage.soil(k, r * 0.77, h * 0.93, bark=12, seed=k.v)
        return h * 0.93
    # fibre-clay drum with a recessed foot and a steel hoop
    k.add('plastic', cyl(r * 0.90, 0.03, seg=40), at=(0, 0.015, 0), color='#121314')
    cast(k, lathe([(0, 0.022), (r * 0.955, 0.022), (r * 0.975, 0.028), (r, h - 0.012), (r * 0.996, h - 0.003), (r * 0.985, h), (r * 0.93, h), (r * 0.92, h - 0.006), (r * 0.915, h * 0.7)], 52, sharp=30), color=col.shade(1.75), uv='box', cull=False)
    k.add('metal', lathe([(r * 0.985, h * 0.70), (r * 0.992 + 0.003, h * 0.702), (r * 0.992 + 0.003, h * 0.70 + 0.034), (r * 0.99, h * 0.70 + 0.036)], 52, sharp=30), color='#6d5a44')
    foliage.soil(k, r * 0.92, h * 0.93, bark=16, seed=k.v)
    return h * 0.93


def crown_points(k: Kit, blobs, n: int) -> np.ndarray:
    """Random points in a union of ellipsoids [(centre, radii)], denser towards the skin."""
    w = np.array([r[0] * r[1] * r[2] for _, r in blobs]) ** 0.8
    w /= w.sum()
    out = []
    for i in range(n):
        c, r = blobs[int(np.searchsorted(np.cumsum(w), k.r(0, 0.9999)))]
        u = k.rng.normal(size=3)
        u /= np.linalg.norm(u)
        out.append(np.asarray(c) + u * np.asarray(r) * k.r(0.12, 1.0) ** 0.45)
    return np.array(out)


def dress_twigs(k: Kit, X, par, r, ch, L: Leaves, protos_, size, count, cols, *, thick, hang_=(-40, 25), spread=0.9, away=(0, 0, 0), tone=None, skin=None) -> None:
    """Leaves on every shoot thinner than `thick`: a few per node, sides alternating, pointing out of the crown."""
    tw = [i for i in range(len(X)) if par[i] >= 0 and r[i] <= thick]
    if not tw:
        return
    ends = [i for i in tw if not ch[i]]
    seq = tw + ends * 2
    c0 = np.asarray(away, float)
    for q in range(count):
        i = seq[(q * 7919) % len(seq)]
        a, b = X[par[i]], X[i]
        t = b - a
        tl = np.linalg.norm(t)
        t = t / max(tl, 1e-6)
        f = k.r(0, 1.25)
        u = k.rng.normal(size=3)
        u -= t * (u @ t)
        u /= max(1e-6, np.linalg.norm(u))
        s = size * k.r(0.78, 1.16)
        o = b - c0
        o /= max(1e-6, np.linalg.norm(o))
        d = u * spread + t * 0.55 + o * 0.35
        d /= np.linalg.norm(d)
        p = a + t * tl * f + d * s * k.r(0.15, 0.8)
        yaw = math.degrees(math.atan2(d[0], d[2])) + k.r(-18, 18)
        pitch = math.degrees(math.asin(np.clip(d[1], -1, 1))) * 0.45 + k.r(*hang_)
        c = green(k, cols[int(k.r(0, len(cols)))], 0.12)
        L.add(protos_[q % len(protos_)], p, yaw, pitch, k.r(-28, 28), s, c if tone is None else c * tone(p))


@kind('tree', budget=25000)
def tree(k: Kit) -> None:
    """Grown, not assembled: the branches look for light inside the crown, the wood follows the leaves it carries.
    Boxes from about 1.2 × 2.6 to 4 × 7 m; the crown fills the box.

    0 ficus with a dense egg-shaped crown, fibre-clay drum with a hoop     101 reception, 109, 110
    1 old olive, twisted trunk, silver leaves, terracotta jar              102, 108, 110 deck, 106 lobby
    2 ficus without a tub: trunk with root flare, for planters and floor openings   110 atrium
    3 birch clump, white stems, light crown, no tub                        110 terraces and deck, 108
    4 kentia palm in an orangery box with brass balls                      110 reception, 106 lobby, 109
    5 olive without a jar                                                  110, 102
    6 umbrella tree: low fork, arching limbs, wide shallow crown to walk under, no tub   110 (4 – 7 m), 102
    `color` tints tub, jar or box."""
    v = k.v % 7
    W, H, D = k.w, k.h, k.d
    R = min(W, D) / 2
    k.gap = 0.45
    ex, ez = W / 2 / R, D / 2 / R
    col = k.accent('#d6cfc0', '#b5613f', '#8a7a66', '#8a7a66', '#26443a', '#8a7a66', '#8a7a66')
    y0 = k.y0
    top = H / 2 - 0.01
    with k.frame():
        ys = y0
        if v in (0, 1, 4):
            r = {0: min(R * 0.44, 0.42), 1: min(R * 0.46, 0.44), 4: min(R * 0.36, 0.36)}[v]
            h = {0: r * 1.55, 1: r * 1.75, 4: r * 1.7}[v]
            h = min(h, H * 0.2)
            with k.frame(at=(0, y0, 0)):
                ys = y0 + tub(k, r, h, {0: 'drum', 1: 'jar', 4: 'orangery'}[v], col) + 0.01
        dip = 0.03 if v in (0, 1, 4) else 0.0       # stems go into the soil, bare ones stand on the floor
        T = top - ys                      # height of the living part
        L = Leaves(k)
        m = min(1.5, max(0.65, T / 3.4))
        if v == 4:
            kentia(k, L, ys, top, R)
            swell = inside = None
        else:
            if v in (0, 2):
                trunk_h = T * (0.40 if v == 0 else 0.46)
                cy, ry = ys + trunk_h + (T - trunk_h) * 0.50, (T - trunk_h) * 0.50
                blobs = [((0, cy - 0.02 * T, 0), (R * 0.86 * ex, ry * 0.93, R * 0.86 * ez)), ((R * 0.05, cy - ry * 0.34, 0), (R * 0.93 * ex, ry * 0.60, R * 0.92 * ez)), ((-R * 0.12, cy + ry * 0.36, R * 0.06), (R * 0.58 * ex, ry * 0.52, R * 0.58 * ez))]
                a0 = k.r(0, TAU)
                b = 0.032 * m
                T_ = catmull([(0, ys - dip, 0), (b * math.cos(a0), ys + trunk_h * 0.35, b * math.sin(a0)), (-b * 0.5 * math.cos(a0), ys + trunk_h * 0.72, b * 0.6 * math.sin(a0)), (0, ys + trunk_h, 0), (b * 1.5 * math.sin(a0), ys + trunk_h + ry * 0.45, -b * math.cos(a0)), (0, ys + trunk_h + ry * 0.86, 0)], 4)
                seeds = [(p, i - 1) for i, p in enumerate(T_)]
                rb, wood = 0.050 * m ** 0.9, FICUS_BARK
                size, area, cols = 0.124 * m ** 0.55, 0.36, ('#2d6334', '#37723a', '#25542c', '#4a8443')
                pr = set_of('ficus', 0.46, 4, 1, folds=(20, 13, 26), droops=(24, 46, 12))
                kw = dict(hang_=(-58, 16))
                lai = 2.7
            elif v in (1, 5):
                trunk_h = T * (0.30 if v == 1 else 0.34)
                q = [(0.44, 0.66, 0.2, 0.50), (0.46, 0.60, 2.3, 0.50), (0.42, 0.74, 4.2, 0.48), (0.22, 0.84, 5.4, 0.46), (0.40, 0.50, 3.3, 0.40), (0.40, 0.46, 0.9, 0.36)]
                blobs = []
                for d_, hh, a, s in q:
                    s *= k.r(0.92, 1.06)
                    blobs.append(((math.cos(a) * d_ * R * ex, ys + T * min(hh, 1 - s * R * 0.80 / T), math.sin(a) * d_ * R * ez), (R * s, R * s * 0.80, R * s)))
                a0 = k.r(0, TAU)
                b = 0.10 * m
                T_ = catmull([(0, ys - dip, 0), (b * math.cos(a0), ys + trunk_h * 0.30, b * math.sin(a0)), (b * 0.3 * math.cos(a0 + 2), ys + trunk_h * 0.62, b * 0.9 * math.sin(a0 + 2)), (b * 0.9 * math.cos(a0 + 0.8), ys + trunk_h, b * 0.9 * math.sin(a0 + 0.8))], 4)
                seeds = [(p, i - 1) for i, p in enumerate(T_)]
                rb, wood = 0.085 * m, OLIVE_BARK
                size, area, cols = 0.086 * m ** 0.5, 0.18, ('#71896a', '#879d7c', '#5f785a', '#9db091')
                pr = [lamina(q_, w_, 0, 1, fold=f, droop=d, seed=i) for i, (q_, w_, f, d) in enumerate((('lens', 0.27, 14, 12), ('kite', 0.29, 22, 0), ('kite', 0.27, 8, 0)))]
                kw = dict(hang_=(-24, 44), spread=1.0)
                lai = 2.6
            elif v == 3:
                blobs = [((0, ys + T * 0.74, 0), (R * 0.62 * ex, T * 0.25, R * 0.62 * ez)), ((R * 0.16, ys + T * 0.60, R * 0.1), (R * 0.74 * ex, T * 0.22, R * 0.74 * ez)), ((-R * 0.18, ys + T * 0.52, -R * 0.12), (R * 0.66 * ex, T * 0.17, R * 0.66 * ez))]
                seeds = []
                for s in range(4):
                    a = TAU * s / 4 + k.r(-0.4, 0.4)
                    lean = R * (0.16, 0.44, 0.52, 0.48)[s] * k.r(0.9, 1.1)
                    ht = T * (0.95, 0.84, 0.76, 0.66)[s]
                    c, s_ = math.cos(a), math.sin(a)
                    w1 = k.r(-0.05, 0.05) * m
                    T_ = catmull([(0.07 * m * c, ys - dip, 0.07 * m * s_), (0.16 * m * c + w1, ys + ht * 0.24, 0.16 * m * s_ - w1), (lean * 0.55 * c - w1, ys + ht * 0.55, lean * 0.55 * s_), (lean * 0.92 * c, ys + ht * 0.82, lean * 0.92 * s_ + w1), (lean * c, ys + ht, lean * s_)], 5)
                    o = len(seeds)
                    seeds += [(p, -1 if i == 0 else o + i - 1) for i, p in enumerate(T_)]
                rb, wood = 0.040 * m, BIRCH_BARK
                size, area, cols = 0.066 * m ** 0.5, 0.50, ('#6b9244', '#80a350', '#5a843c', '#95ae60')
                pr = set_of('birch', 0.76, 0, 1, folds=(8, 16, 12), droops=(16, 34, 6))
                kw = dict(hang_=(-74, -18), spread=0.8)
                lai = 1.75
            else:
                # umbrella: low fork, arching limbs, a wide shallow crown with a few shelves below it
                blobs = [((0, ys + T * 0.805, 0), (R * 0.93 * ex, T * 0.165, R * 0.93 * ez)), ((0, ys + T * 0.86, 0), (R * 0.62 * ex, T * 0.13, R * 0.62 * ez))]
                for i, (d_, hh, a, s) in enumerate(((0.56, 0.64, 0.4, 0.38), (0.60, 0.70, 2.5, 0.36), (0.55, 0.60, 4.4, 0.34))):
                    blobs.append(((math.cos(a) * d_ * R * ex, ys + T * hh, math.sin(a) * d_ * R * ez), (R * s, T * 0.055, R * s)))
                f0 = T * 0.30
                T_ = catmull([(0, ys - dip, 0), (0.04 * m, ys + f0 * 0.4, -0.03 * m), (-0.02 * m, ys + f0, 0.03 * m)], 4)
                seeds = [(p, i - 1) for i, p in enumerate(T_)]
                o = len(seeds) - 1
                for i in range(4):        # main limbs leave the fork steeply and bend outwards
                    a = TAU * i / 4 + k.r(-0.3, 0.3)
                    rr = R * k.r(0.40, 0.54)
                    j_ = [k.r(-0.10, 0.10) * m for _ in range(4)]
                    B = catmull([T_[-1], T_[-1] + (rr * 0.30 * math.cos(a) + j_[0], T * 0.10, rr * 0.30 * math.sin(a) - j_[1]), T_[-1] + (rr * 0.52 * math.cos(a) - j_[2], T * 0.24, rr * 0.52 * math.sin(a) + j_[0]), T_[-1] + (rr * 1.05 * math.cos(a) + j_[3], T * (0.40 - 0.03 * i), rr * 1.05 * math.sin(a) + j_[1])], 4)[1:]
                    for j, p in enumerate(B):
                        seeds.append((p, o if j == 0 else len(seeds) - 1))
                rb, wood = 0.062 * m, BROWN_BARK
                size, area, cols = 0.106 * m ** 0.5, 0.42, ('#5a8f3c', '#6da548', '#497f36', '#84b357')
                pr = set_of('lens3', 0.56, 0, 1, folds=(10, 18, 14), droops=(10, 28, 44))
                kw = dict(hang_=(-30, 20), spread=1.0)
                lai = 2.1
            nA = {0: 640, 2: 640, 6: 620}.get(v, 440)
            A = crown_points(k, blobs, nA)
            X, par = grow(k, seeds, A, step=0.105 * m * (1.0 if v != 3 else 0.9), near=0.95 * m, kill=(0.150 if v in (0, 2, 6) else 0.17) * m, pull=(0, {1: 0.02, 5: 0.02, 6: 0.05, 3: 0.42}.get(v, 0.12), 0), wob=0.26 if v not in (1, 5) else 0.42, cap=720)
            if v == 3:       # silver birch: the ends of all twigs hang
                kid = set(par.tolist())
                ends = [i for i in range(len(X)) if i not in kid and X[i][1] > ys + T * 0.30]
                X, par = list(X), list(par)
                for i in ends:
                    d = np.array([X[i][0], 0, X[i][2]])
                    d = d / max(1e-6, np.linalg.norm(d)) * 0.035 * m + k.rng.uniform(-0.02, 0.02, 3) * m
                    b = i
                    for j in range(k.ri(2, 4)):
                        X.append(X[b] + d + (0, -(0.030 + 0.050 * j) * m, 0))
                        par.append(b)
                        b = len(X) - 1
                        d = d * 0.55
                X, par = np.array(X), np.array(par)
            pad_ = size * 1.15
            fit = [float(np.clip((half - pad_) / max(1e-3, np.abs(X[:, c]).max()), 0.80, 1.45)) for half, c in ((W / 2, 0), (D / 2, 2))]
            fy = float(np.clip((top - size * 0.75 - ys) / max(1e-3, X[:, 1].max() - ys), 0.85, 1.25))
            up_ = np.clip((X[:, 1] - ys) / (T * 0.35), 0, 1)         # the foot of the trunk keeps its shape
            X = np.stack([X[:, 0] * (1 + (fit[0] - 1) * up_), ys + (X[:, 1] - ys) * np.where(X[:, 1] > ys, fy, 1), X[:, 2] * (1 + (fit[1] - 1) * up_)], 1)
            blobs = [((c[0] * fit[0], ys + (c[1] - ys) * fy, c[2] * fit[1]), (q[0] * fit[0], q[1] * fy, q[2] * fit[1])) for c, q in blobs]
            rad, ch = limbs(k, X, par, 0.0024 * m, rb, wood, rough={1: 0.20, 5: 0.20}.get(v, 0.08), flare={0: 0.55, 1: 0.60, 2: 0.95, 3: 0.35, 5: 0.90, 6: 0.90}[v], lobes={1: 4, 5: 4, 3: 3}.get(v, 5), muscle={1: 0.16, 5: 0.16, 6: 0.05}.get(v, 0.03))
            if v != 3 and not dip:       # surface roots run on from the buttresses and dive
                nl = 4 if v == 5 else 5
                for i in range(nl):
                    a = -TAU * i / nl
                    e = rb * k.r(3.2, 4.8)
                    c, q = math.cos(a), math.sin(a)
                    b = a + k.r(-0.55, 0.55)
                    x0, z0 = X[0][0], X[0][2]
                    mid = (a + b) / 2
                    P_ = [(x0 + rb * 1.0 * c, ys + rb * 0.55, z0 + rb * 1.0 * q), (x0 + rb * 1.9 * c, ys + rb * 0.16, z0 + rb * 1.9 * q), (x0 + e * 0.75 * math.cos(mid), ys - rb * 0.02, z0 + e * 0.75 * math.sin(mid)), (x0 + e * math.cos(b), ys - rb * 0.22, z0 + e * math.sin(b))]
                    k.add(wood[0], foliage.stem(P_, rb * 0.40, rb * 0.10, 8, 4), color=tuple(np.array(wood[1]) * 0.76), cull=False, crevice=0.5, uvo=(0.15, 1.2))
            elif v == 3:     # black scars on the white stems
                gs = []
                for i in range(1, len(X)):
                    if par[i] < 0 or rad[i] < rb * 0.45:
                        continue
                    for _ in range(2):
                        f = k.r()
                        p = X[par[i]] * (1 - f) + X[i] * f
                        a = k.r(0, TAU)
                        rr_ = (rad[par[i]] * (1 - f) + rad[i] * f) * 1.05
                        w_ = k.r(0.5, 1.1)
                        h_ = k.r(0.004, 0.011) * m
                        pts = [(math.sin(a + w_ * (t - 0.5)) * rr_, 0, math.cos(a + w_ * (t - 0.5)) * rr_) for t in (0, 0.33, 0.67, 1)]
                        V = [p + pts[0]] + [p + np.array(q) + (0, h_, 0) for q in pts[1:3]] + [p + pts[3]] + [p + np.array(q) - (0, h_, 0) for q in pts[1:3][::-1]]
                        g = Geo(V, [(0, 1, 5), (1, 2, 4, 5), (2, 3, 4)], sharp=80)
                        out = np.array([math.sin(a), 0, math.cos(a)])
                        gs.append(g if (g.face_normals()[0] @ out).mean() > 0 else g.flip())
                if gs:
                    k.add('rubber', join(gs), color='#2a2622', uv='box', cull=False, crevice=0)
            wood_t = k.tris
            cover = sum(math.pi * r_[0] * r_[2] for _, r_ in blobs) * (0.62 if v in (1, 5) else 0.72)
            count = int(cover * lai / (size * size * area * 0.62))
            per = np.mean([len(q.lt) for q in pr])
            count = int(np.clip(count, 900, max(900, min(7400, int((24200 - wood_t) / per)))))
            cc = np.mean([c for c, _ in blobs], 0)
            nz = [k.r(0, 6.28) for _ in range(3)]
            tone = lambda p: 1.0 + 0.16 * math.sin(p[0] * 3.1 / m + nz[0]) * math.sin(p[1] * 2.7 / m + nz[1]) + 0.08 * math.sin(p[2] * 4.3 / m + nz[2])
            dress_twigs(k, X, par, rad, ch, L, pr, size, count, cols, thick=0.0072 * m, away=cc, tone=tone, **kw)
            cen = np.array([c for c, _ in blobs])
            rr = np.array([r_ for _, r_ in blobs])

            def inside(V):
                # nearest blob: 0 in its middle, 1 on the skin
                q = np.sqrt((((V[:, None] - cen[None]) / rr[None]) ** 2).sum(2)).min(1)
                return 0.55 + 0.45 * np.clip(q, 0, 1) ** 1.6
            swell = (cc, (R, max(0.3, np.ptp(cen[:, 1]) / 2 + rr[:, 1].mean()), R), 0.42 if v != 6 else 0.25)
        lo = np.array([-W / 2 + 0.002, y0 + 0.004, -D / 2 + 0.002])

        def keep(V):
            q = np.sqrt((V[:, 0] / (W / 2)) ** 2 + (V[:, 2] / (D / 2)) ** 2)
            s = np.where(q > 0.93, (0.93 + 0.065 * np.tanh((q - 0.93) / 0.10)) / np.maximum(q, 1e-6), 1.0)
            y = np.where(V[:, 1] > top - 0.12, top - 0.12 + 0.115 * np.tanh((V[:, 1] - top + 0.12) / 0.115), V[:, 1])
            return np.maximum(np.stack([V[:, 0] * s, y, V[:, 2] * s], 1), lo)
        L.flush(swell=swell, inside=inside, shape=keep)
    k.tuck('cork', 'paint', 'concrete', 'walnut', soft=0.1) if v not in (0, 1, 4) else k.tuck('cork', 'paint', soft=0.1)


def kentia(k: Kit, L: Leaves, ys: float, top: float, R: float) -> None:
    """Three slender ringed stems of different age, arching fronds whose leaflets hang from the rib."""
    T = top - ys
    m = min(1.5, max(0.65, T / 3.0))
    pr = [foliage.leaf(1.0, 0.070, 'strap', fold=20, droop=d, curl=8, segs=4, half=1, seed=i) for i, d in enumerate((26, 44, 64))]
    for s, (hf, of, ph) in enumerate(((0.46, 0.05, 0.3), (0.30, 0.16, 2.5), (0.16, 0.18, 4.4))):
        b = np.array([math.cos(ph) * of * R * 0.55, ys - 0.02, math.sin(ph) * of * R * 0.55])
        c = np.array([math.cos(ph) * of * R * 1.3, ys + T * hf, math.sin(ph) * of * R * 1.3])
        r = 0.034 * m * (1.0, 0.86, 0.72)[s]
        n = max(8, int(T * hf / (0.075 * m)))
        P = catmull([b, (b + c) / 2 + (0.01 * m, 0, 0.012 * m), c], n // 2)
        # leaf scars: fine rings, green towards the crown
        g = tube(P, r, 10, smooth=0, scale=lambda t, n=n: (1.25 - 0.35 * min(1, t * 4)) * (1 + 0.05 * math.cos(t * n * math.pi)))
        hh = c[1] - b[1]
        # pale rings on a smooth skin that is still green near the crown
        k.add('concrete', g, color=(1, 1, 1), uv='keep', cull=False, uvo=(0.2, 1.2), vcol=lambda p, nn, b=b, hh=hh, n=n: (0.86 + 0.20 * np.cos((p[:, 1] - b[1]) / hh * n * math.pi))[:, None] * np.stack([0.92 - 0.46 * np.clip((p[:, 1] - b[1]) / hh, 0, 1), 0.96 - 0.12 * np.clip((p[:, 1] - b[1]) / hh, 0, 1), 0.80 - 0.46 * np.clip((p[:, 1] - b[1]) / hh, 0, 1)], 1))
        k.add('paint', foliage.stem([c - (0, 0.02, 0), c + (0, 0.17 * m, 0), c + (0, 0.34 * m, 0)], r * 1.05, r * 0.40, 9, 3), color='#5f8a45', cull=False)
        nf = (8, 6, 5)[s]
        for i in range(nf):
            f = i / (nf - 1)
            ya = (i * 137.5 + s * 50 + k.r(-10, 10)) * DEG
            d = np.array([math.sin(ya), 0, math.cos(ya)])
            o = c + (0, 0.30 * m, 0)
            room = R - 0.03 - (o[0] * d[0] + o[2] * d[2])
            out = min(room, 1.55 * m) * (0.98 - 0.44 * f)
            rise = min(top - 0.02 - o[1], T * (0.26 + 0.24 * f)) * (1.0 if s == 0 else 0.86)
            end = o + d * out + (0, rise * (0.34 + 0.50 * f), 0)
            C3 = catmull([o - (0, 0.05 * m, 0), o + d * out * 0.14 + (0, rise * 0.58, 0), o + d * out * 0.48 + (0, rise * 0.98, 0), o + d * out * 0.76 + (0, rise * (0.86 + 0.08 * f), 0), end], 5)
            C3[:, 1] = np.minimum(C3[:, 1], top - 0.01)
            stalk(k, C3, 0.0115 * m, 0.0030 * m, '#6b8f48', 5, 0)
            ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C3, axis=0), axis=1))])
            nl = 23
            for j in range(nl):
                q = 0.30 + 0.70 * j / (nl - 1)
                p = np.array([np.interp(q * ln[-1], ln, C3[:, c_]) for c_ in range(3)])
                p2 = np.array([np.interp(min(1, q + 0.02) * ln[-1], ln, C3[:, c_]) for c_ in range(3)])
                t = (p2 - p) if q < 0.99 else C3[-1] - C3[-2]
                t /= max(1e-6, np.linalg.norm(t))
                sd = np.cross(t, (0, 1, 0))
                sd /= max(1e-6, np.linalg.norm(sd))
                size = 0.50 * m * (0.42 + 0.58 * math.sin(math.pi * min(1, 0.22 + 0.66 * j / nl))) * k.r(0.92, 1.06)
                for s_ in (-1, 1):
                    z_ = sd * s_ * 0.86 + t * 0.52 + np.array([0, 0.16, 0])
                    z_ /= np.linalg.norm(z_)
                    up = np.cross(z_, np.cross((0, 1, 0), z_))
                    up /= np.linalg.norm(up)
                    x_ = np.cross(up, z_)
                    L.add(pr[(i + j) % 3], p, size=size, M=np.stack([x_, up, z_], 1), color=green(k, ('#3f7d38', '#356e33', '#4d8c42')[(i + j) % 3], 0.10))


# ═════════════════════════════ green wall ═════════════════════════════

@kind('greenWall', budget=25000)
def green_wall(k: Kit) -> None:
    """Living wall, back at −d/2. Leaves that cross the left or right edge are cut there and continue on the other side:
    panels of the same variant and size join without a seam (0 – 2; the ropes of 3 keep their pitch across the joint).

    0 jungle: sweeping fields of fern, pothos, philodendron and purple heuchera     110 terraces, 101 reception
    1 ivy and liriope, quiet and dark, for tall walls and backdrops                 110, 102, 108
    2 preserved moss: cushions, flat moss and a few ferns, needs no water, no light    101 phone booths, 107, 109, meeting rooms
    3 climber on steel ropes: the wall shows through, denser at the foot, reaching for the top    102 brick, 110 concrete, 108
    `color`: frame edge (0 - 2), rope fittings (3)."""
    v = k.v % 4
    W, H, D = k.w, k.h, k.d
    zb = -D / 2
    k.gap = 0.09
    col = k.accent('#26292b', '#26292b', '#6b4a33', '#a9afb5')
    if v == 2:
        moss_wall(k, col)
        return
    if v == 3:
        climber(k, col)
        return
    bt = min(0.045, D * 0.25)
    # behind the leaves: cushions of moss and small-leaved cover instead of bare felt, periodic in x like everything here
    nx, ny = max(6, min(26, round(W / 0.075))), max(6, min(30, round(H / 0.085)))
    X, Y = np.meshgrid(np.linspace(-W / 2, W / 2, nx + 1), np.linspace(-H / 2 + 0.018, H / 2 - 0.018, ny + 1))
    X[1::2, 1:-1] += W / nx * 0.45
    pa, pb, pc = k.r(0, TAU), k.r(0, TAU), k.r(0, TAU)
    bump = lambda x, y: np.sin(TAU / W * 5 * x + y * 9 + pa) * np.sin(y * 21 + 2 * np.sin(TAU / W * 3 * x + pb)) + 0.6 * np.sin(TAU / W * 11 * x - y * 17 + pc) * np.sin(y * 33 + pa)
    g = sheet(np.stack([X, Y, zb + bt + 0.004 + min(0.012, D * 0.05) * (1 + bump(X, Y) / 1.6)], 2), sharp=88, soft=True)
    g = g if g.face_normals()[0][:, 2].mean() > 0 else g.flip()
    k.add('boucle', g._like(uv=None), color='#3f6136', uv='box', cull=False, crevice=0, vcol=lambda p, n: 0.62 + 0.30 * np.clip(0.5 + bump(p[:, 0], p[:, 1]) / 2.4, 0, 1), uvo=(0, 0))
    for s in (-1, 1):
        k.add('paint', box(W, 0.020, bt + 0.012, 0.0015, 1), at=(0, s * (H / 2 - 0.010), zb + (bt + 0.012) / 2), color=col)
        k.add('felt', plane(bt, H - 0.04), at=(s * W / 2, 0, zb + bt / 2), rot=(0, 90 * s, 0), color='#1b1f17', uv='box', cull=False, crevice=0)
    k.add('plastic', cyl(0.008, W, seg=8, axis='x', caps='none'), at=(0, H / 2 - 0.045, zb + bt + 0.006), color='#0e0f10', cull=False)
    L = Leaves(k)
    P = {
        'heart': cards('heart'), 'ivy': cards('ivy6'), 'round': cards('round'), 'strap': cards('strap'), 'phil': cards('phil'),
        'fern': [frond(13, 0.30, 84, 5, 1.0), frond(12, 0.32, 112, 6, 1.0), frond(12, 0.28, 60, 7, 1.0)],
    }
    # species drift across the wall in broad diagonal sweeps; the noise is periodic in x so that panels continue each other
    ph = [k.r(0, TAU) for _ in range(5)]
    px = TAU / W * max(1, round(W / 2.2))

    def field(x, y):
        return math.sin(px * x + y * 1.35 + ph[0]) + 0.42 * math.sin(2 * px * x - y * 2.3 + ph[1]) + 0.16 * math.sin(3 * px * x + y * 5.2 + ph[2])
    if v == 0:       # share of the wall, in the order of the drifts
        order = (('fern', 0.20), ('phil', 0.17), ('heart', 0.19), ('round', 0.15), ('strap', 0.13), ('ivy', 0.16))
    else:
        order = (('ivy', 0.34), ('fern', 0.12), ('heart', 0.18), ('strap', 0.16), ('ivy', 0.20))
    cum = np.cumsum([q for _, q in order])
    pal = {'fern': ('#4d8240', '#41743a', '#5d8f49'), 'heart': POTHOS, 'phil': ('#2c5f36', '#35703d', '#244f2e'), 'round': ('#5e3644', '#744654', '#4d3338'), 'strap': ('#4a7a41', '#648f4e', '#3a6536'), 'ivy': IVY}
    # n per plant, size, pitch (low, high), stalk: how far the leaf stands off the felt
    habit = {'fern': (8, 0.26, 0.40, -6, 44, 0.0), 'heart': (13, 0.105, 0.165, -64, 4, 0.8), 'phil': (10, 0.14, 0.215, -56, 14, 1.0), 'round': (13, 0.095, 0.150, -72, -6, 0.70), 'strap': (17, 0.22, 0.36, 6, 60, 0.0), 'ivy': (17, 0.080, 0.130, -80, 0, 0.6)}
    area = W * H
    cell = 0.135 * max(1.0, math.sqrt(area / 4.9))
    nx, ny = max(3, round(W / cell)), max(3, round(H / cell))
    big = cell / 0.135
    lim_z = D / 2 - 0.004
    q0 = np.sort([field(a, b) for a in np.linspace(-W / 2, W / 2, 40) for b in np.linspace(-H / 2, H / 2, 40)])
    for j in range(ny):
        for i in range(nx):
            x = -W / 2 + W * (i + 0.5 + (0.5 if j % 2 else 0) + k.r(-0.24, 0.24)) / nx
            y = -H / 2 + 0.03 + (H - 0.05) * (j + 0.5 + k.r(-0.24, 0.24)) / ny
            rank = np.searchsorted(q0, field(x, y) + k.r(-0.10, 0.10)) / len(q0) * cum[-1]
            sp = order[min(len(order) - 1, int(np.searchsorted(cum, rank)))][0]
            if k.r() < 0.05:
                sp = order[k.ri(0, len(order) - 1)][0]
            n, s0, s1, p0, p1, st0 = habit[sp]
            base = np.array([x, y, zb + bt])
            tone = k.r(0.82, 1.12)
            for e in range(n):
                yaw = k.r(-80, 80)
                pt = k.r(p0, p1)
                s = k.r(s0, s1) * big ** 0.8
                if not st0:
                    b = base + (k.r(-0.02, 0.02), k.r(-0.02, 0.02), 0.004)
                    deep = 1.0
                else:                  # a stalk lifts the blade off the felt
                    ya = yaw * DEG
                    st = k.r(0.015, min(0.100, D * 0.42)) * st0
                    b = base + (math.sin(ya) * st * 0.8 + k.r(-0.055, 0.055) * big, k.r(-0.055, 0.055) * big, st)
                    deep = 0.80 + 0.36 * np.clip(st / 0.07, 0, 1)
                L.add(P[sp][e % 3], b, yaw, pt, k.r(-28, 28), s, green(k, pal[sp][e % len(pal[sp])], 0.13) * 1.16 * deep * tone)
    # depth: squeeze what reaches past the front; keep top and bottom inside
    def press(V):
        V = V.copy()
        V[:, 2] = np.where(V[:, 2] > lim_z - 0.05, lim_z - 0.05 + 0.049 * np.tanh((V[:, 2] - lim_z + 0.05) / 0.05), V[:, 2])
        V[:, 2] = np.maximum(V[:, 2], zb + bt + 0.002)
        V[:, 1] = np.clip(V[:, 1], -H / 2 + 0.003, H / 2 - 0.003)
        return V
    L.V = [press(q) for q in L.V]
    L.thin_hidden(W)
    L.limit(int(min(23000, area * 6400)) - 2 * nx * ny - 200)
    _seam(k, *L.arrays(), W)


def climber(k: Kit, col: Color) -> None:
    """Star jasmine and ivy on a net of steel ropes that stands a hand's breadth off the wall: old wood and thick cover at the
    foot, thin shoots that wind up the ropes, bare rope at the top. Ropes sit at the same pitch on both edges, so panels join."""
    W, H, D = k.w, k.h, k.d
    k.gap = 0.12
    zb = -D / 2
    zr = zb + min(0.075, D * 0.40)
    n = max(2, round(W / 0.40))
    xs = [-W / 2 + W * (i + 0.5) / n for i in range(n)]
    m = max(2, round(H / 0.60))
    ys = [-H / 2 + 0.06 + (H - 0.12) * j / (m - 1) for j in range(m)]
    for x in xs:
        k.add('metal', cyl(0.0021, H - 0.02, seg=5, caps='none'), at=(x, 0, zr), color='#c3c8cd', cull=False, crevice=0, grain='y')
    for y in ys[1:-1]:
        k.add('metal', cyl(0.0017, W, seg=5, axis='x', caps='none'), at=(0, y, zr - 0.003), color='#c3c8cd', cull=False, crevice=0, grain='x')
    for x in xs:                    # stand-offs: rosette, rod, clamp
        for j, y in enumerate(ys):
            if 0 < j < m - 1 and j % 2:
                continue
            k.add('metal', lathe([(0.017, 0), (0.017, 0.003), (0.014, 0.005), (0.0055, 0.006), (0.0055, zr - zb - 0.008), (0.0095, zr - zb - 0.007), (0.0095, zr - zb + 0.007), (0.007, zr - zb + 0.009), (0, zr - zb + 0.009)], 12, sharp=30).rot(x=90), at=(x, y, zb), color=col, uv='box')
    L = Leaves(k)
    P, Q = cards('ivy6'), cards('heart')
    lim = lambda q: (float(np.clip(q[0], -W / 2 + 0.02, W / 2 - 0.02)), float(np.clip(q[1], -H / 2 + 0.003, H / 2 - 0.02)), float(np.clip(q[2], zb + 0.012, D / 2 - 0.03)))
    ns = max(6, round(W / 0.085))
    runs = []
    for i in range(ns):
        home = xs[i % n]
        u = (i * 0.6180339 + 0.17) % 1.0
        top = H * (0.32 + 0.66 * u ** 1.1) * (0.86 + 0.14 * math.sin(home * 3.1 + 1.3))
        path = []
        x = home + k.r(-0.05, 0.05)
        t0 = k.r(0, TAU)
        steps = max(4, int(top / 0.14))
        for j in range(steps + 1):
            f = j / steps
            y = -H / 2 + top * f
            # near a rope the shoot winds round it; in between it strays to the neighbour and comes back
            x += k.r(-0.075, 0.075) + (home - x) * 0.17
            a = t0 + f * top * 13
            path.append(lim((x + 0.012 * math.sin(a), y, zr + 0.010 + 0.014 * math.cos(a) + k.r(0, 0.02) * (1 - f))))
        r = (0.011 if u > 0.8 else 0.006 if u > 0.5 else 0.0035) * min(1.3, max(0.7, H / 2.4))
        k.add('walnut' if r > 0.005 else 'paint', foliage.stem(path, r, 0.0012, 6 if r > 0.005 else 4, 2), color=(1.2, 1.8, 2.5) if r > 0.005 else '#6d6a45', cull=False, crevice=0.4)
        runs.append((np.array(path), top))
        for _ in range(3 if u > 0.4 else 1):       # side shoots
            j = k.ri(1, max(1, steps - 1))
            q = np.array(path[j])
            sd = k.choice((-1, 1))
            ln = k.r(0.16, 0.52)
            pts = [tuple(q)] + [lim((q[0] + sd * ln * f, q[1] + ln * (0.55 * f - 0.45 * f * f) + k.r(-0.02, 0.02), q[2] + 0.030 * f + 0.02 * math.sin(f * 5))) for f in (0.35, 0.7, 1.0)]
            k.add('paint', foliage.stem(pts, 0.0020, 0.0008, 3, 2), color='#6d7a45', cull=False, crevice=0)
            runs.append((np.array(pts), ln))
    want = int(min(2050, W * H * 520))
    tot = sum(t for _, t in runs)
    for p, t in runs:
        ln = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
        c = max(3, round(want * t / tot))
        ivy = math.sin(p[0, 0] * 2.3 + 0.7) > -0.2
        tone = k.r(0.84, 1.12)
        for i in range(c):
            f = ((i + k.r(0, 1)) / c) ** 1.12
            a = np.array([np.interp(f * ln[-1], ln, p[:, q]) for q in range(3)])
            hh = (a[1] + H / 2) / H
            s = k.r(0.052, 0.090) * (1.18 - 0.42 * hh)
            yaw = k.r(-82, 82)
            st = k.r(0.010, 0.060) * (1.2 - 0.7 * hh)
            b = a + np.array([math.sin(yaw * DEG) * st, k.r(-0.03, 0.03), st * 0.9])
            col_ = IVY[i % 4] if ivy else ('#3f7040', '#356338', '#4d8049', '#2f5a34')[i % 4]
            L.add((P if ivy else Q)[i % 3], b, yaw, k.r(-76, 0), k.r(-30, 30), s, green(k, col_ if f < 0.93 else '#86a358', 0.13) * tone * (0.80 + 0.30 * min(1, st / 0.045)))
            if not ivy and i % 23 == 5:              # a few white stars of jasmine
                for e in range(5):
                    L.add(Q[0], b + (0, 0.006, 0.014), 0, 0, 0, 0.019, np.array(lin('#efeee2').rgb) * 0.9, M=_rot_matrix(0, 0, 72 * e) @ np.array([[1, 0, 0], [0, 0, 1.0], [0, 1.0, 0]]))
    L.limit(int(23800 - k.tris))
    L.flush(shape=lambda V: np.stack([np.clip(V[:, 0], -W / 2 + 0.002, W / 2 - 0.002), np.clip(V[:, 1], -H / 2 + 0.003, H / 2 - 0.003), np.clip(V[:, 2], zb + 0.004, D / 2 - 0.004)], 1))


def _seam(k: Kit, V, N, T, U, C_, W: float) -> None:
    _seam_rows(k, np.concatenate([V, N, U, C_], 1)[T].reshape(-1, 11), W, 'leaf', 1.0)


def _seam_rows(k: Kit, rows: np.ndarray, W: float, slot: str, gain: float) -> None:
    """Triangle soup (position 3, normal 3, uv 2, colour 3 per corner): cut at x = ±W/2, carry the remainder over to the
    other side, so that equal panels continue each other; then write it to a slot."""

    def clip(tri, side):
        """Sutherland–Hodgman against x·side ≤ W/2; tri = list of rows (pos3, nrm3, uv2, col3)."""
        res = []
        for a, b in zip(tri, tri[1:] + tri[:1]):
            da, db = W / 2 - side * a[0], W / 2 - side * b[0]
            if da >= 0:
                res.append(a)
            if (da >= 0) != (db >= 0):
                res.append(a + (b - a) * (da / (da - db)))
        return res
    R0 = rows.reshape(-1, 3, 11)
    X = R0[:, :, 0]
    easy = (X.max(1) <= W / 2) & (X.min(1) >= -W / 2)
    parts = [R0[easy].reshape(-1, 11)]
    for t in R0[~easy]:
        tri = [t[0], t[1], t[2]]
        for shift in (0.0, -W, W):
            p = [q + np.concatenate([[shift], np.zeros(10)]) for q in tri]
            p = clip(p, 1)
            p = clip(p, -1) if len(p) > 2 else []
            for i in range(1, len(p) - 1):
                parts.append(np.stack([p[0], p[i], p[i + 1]]))
    R_ = np.concatenate(parts)
    n = R_[:, 3:6]
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    g = Geo(R_[:, :3], lt=np.full(len(R_) // 3, 3), lv=np.arange(len(R_)), uv=R_[:, 6:8], nrm=n, soft=True, sharp=80)
    cc = R_[:, 8:11] * gain
    k.add(slot, g, uv='keep', color=(1, 1, 1), cull=False, crevice=0, vcol=lambda p, nn: cc, uvo=(0, 0))


def moss_wall(k: Kit, col: Color) -> None:
    """Preserved moss: one continuous relief of cushions that press against each other, grouped by size like stones in a
    stream, with flat moss between and grey lichen in the hollows. A height field, so nothing intersects and the light runs over it."""
    W, H, D = k.w, k.h, k.d
    zb = -D / 2
    fr = 0.022
    fd = min(0.075, D * 0.5)
    for s in (-1, 1):
        k.add('walnut', box(W, fr, fd, 0.0025, 1), at=(0, s * (H / 2 - fr / 2), zb + fd / 2), color='#ffffff', grain='x')
    ih = H - 2 * fr
    q_ = max(1.0, math.sqrt(W * ih / 4.8))
    # cushions, biggest first; distances wrap round the panel
    C3: list[tuple[float, float, float]] = []
    ph = [k.r(0, TAU) for _ in range(4)]
    calm = lambda x, y: math.sin(x * TAU / W + y * 1.7 + ph[0]) + 0.5 * math.sin(2 * x * TAU / W - y * 2.9 + ph[1])     # where the big ones gather
    for r0, share, lo in ((0.150, 0.26, 0.1), (0.112, 0.26, -0.5), (0.080, 0.22, -0.9), (0.054, 0.16, -2), (0.036, 0.09, -2)):
        want = W * ih * share / (math.pi * r0 * r0 * q_ * q_)
        tries = 0
        while want > 0 and tries < 900:
            tries += 1
            r = r0 * q_ * k.r(0.84, 1.16)
            x, y = k.r(-W / 2, W / 2), k.r(-ih / 2 + r * 0.5, ih / 2 - r * 0.5) if ih > r else 0.0
            if calm(x, y) < lo and k.r() < 0.93:
                continue
            if all(math.hypot(min(abs(x - a), W - abs(x - a)), y - b) > (r + c) * 0.70 for a, b, c in C3):
                C3.append((x, y, r))
                want -= 1
    step = max(0.0215, math.sqrt(2 * W * ih / 18300))
    nx, ny = max(8, round(W / step)), max(6, round(ih / step))
    A = np.array(C3)
    HH = np.array([min(D - 0.040, r * k.r(0.50, 0.70)) for _, _, r in C3])
    shape = np.array([[k.r(0, TAU), k.r(0, TAU), k.r(0.86, 1.0)] for _ in C3])
    pal = [np.array(lin(c).rgb) for c in ('#5b7339', '#66803d', '#4a6432', '#788c4a', '#3f572d', '#869655', '#546d42')]
    tint = np.array([pal[int(k.r(0, 7))] * k.r(0.88, 1.12) for _ in C3])
    lichen = np.array(lin('#9fae92').rgb)
    flat = np.array(lin('#3f5a2a').rgb)

    def field(x, y):
        """Height, which cushion, how far towards its rim (1)."""
        dx = x[:, None] - A[None, :, 0]
        dx = dx - W * np.round(dx / W)
        dy = y[:, None] - A[None, :, 1]
        a = np.arctan2(dy, dx)
        r = A[None, :, 2] * (1 + 0.07 * np.sin(2 * a + shape[None, :, 0]) + 0.05 * np.sin(3 * a + shape[None, :, 1]))
        f = np.hypot(dx, dy) / r
        dome = HH[None] * np.maximum(0, 1 - f ** 2.6) ** 0.62
        base = 0.006 + 0.004 * np.sin(x * TAU / W * 5 + y * 13) * np.sin(y * 17 + x * TAU / W * 3) + 0.003 * np.sin(x * TAU / W * 11 + y * 31)
        i = dome.argmax(1)
        h = dome[np.arange(len(x)), i]
        soft_ = 0.0035 * np.sin(x * TAU / W * 17 + 3 * y) * np.sin(y * 47 + ph[2]) + 0.0025 * np.sin(x * TAU / W * 29 - y * 21) * np.sin(y * 71)
        return zb + 0.010 + np.maximum(base, h) + soft_ * np.clip(h / 0.02, 0.3, 1), i, np.where(h > base, np.clip(f[np.arange(len(x)), i], 0, 1), 2.0)
    gx, gy = np.meshgrid(np.linspace(-W / 2, W / 2, nx + 1), np.linspace(-ih / 2, ih / 2, ny + 1))
    # rows are staggered (not at the seam), which hides the grid in the silhouettes of the domes
    gx[1::2, 1:-1] += W / nx * 0.5 * np.sin(np.linspace(0, math.pi, nx - 1)) ** 0.2
    gx[1::2, -2] = np.minimum(gx[1::2, -2], W / 2 - W / nx * 0.3)
    x, y = gx.ravel(), gy.ravel()
    z, own, f = field(x, y)
    e = 0.004
    n = np.stack([-(field(x + e, y)[0] - field(x - e, y)[0]) / (2 * e), -(field(x, y + e)[0] - field(x, y - e)[0]) / (2 * e), np.ones(len(x))], 1)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    # darker where cushions meet, paler on the crowns; lichen settles in some of the hollows
    lum = np.where(f < 1.5, 0.34 + 0.78 * (1 - f ** 2.2) ** 0.55, 0.62)
    c = tint[own] * lum[:, None]
    li = np.clip((np.sin(x * TAU / W * 2 + y * 3.1 + ph[3]) + 0.6 * np.sin(x * TAU / W * 7 - y * 9) - 0.5) * 2, 0, 1)[:, None]
    fl = (flat * (1 - li) + lichen * 0.8 * li) * (0.72 + 0.28 * np.sin(x * TAU / W * 23 + y * 67))[:, None]
    c = np.where((f > 1.5)[:, None], fl, c)
    c = c * (1 + 0.07 * np.sin(x * TAU / W * 13 + y * 29) * np.sin(y * 41))[:, None]
    F = []
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            q = (a, a + 1, a + nx + 2, a + nx + 1)
            F += [(q[0], q[1], q[3]), (q[1], q[2], q[3])] if j % 2 else [(q[0], q[1], q[2]), (q[0], q[2], q[3])]
    F = np.array(F)
    lv = F.ravel()
    cc = c[lv] * 1.25
    V = np.stack([x, y, z], 1)
    k.add('boucle', Geo(V, lt=np.full(len(F), 3), lv=lv, uv=np.stack([x, y], 1)[lv], nrm=n[lv], soft=True, sharp=80), uv='keep', color=(1, 1, 1), cull=False, crevice=0, vcol=lambda p, nn: cc, uvo=(0, 0))
    for s in (-1, 1):           # the cut edge of the panel
        q = np.arange(ny + 1) * (nx + 1) + (0 if s < 0 else nx)
        w_ = np.array([[(s * (W / 2 - 0.0006), yy, zb + 0.001) for yy in V[q, 1]], [(s * (W / 2 - 0.0006), yy, zz) for yy, zz in V[q, 1:]]])
        g = sheet(w_, sharp=80)
        k.add('boucle', g if g.face_normals()[0][:, 0].mean() * s > 0 else g.flip(), uv='box', color='#3c5228', cull=False, crevice=0)
        k.add('paint', box(0.004, H - 2 * fr, 0.012), at=(s * (W / 2 - 0.002), 0, zb + 0.006), color=col)
    L = Leaves(k)
    pr = [frond(15, 0.27, 70, 8), frond(14, 0.25, 96, 9), frond(14, 0.26, 44, 10)]
    for i in range(int(np.clip(W * ih * 1.3, 2, 9))):        # ferns grow out of the gaps
        for _ in range(30):
            x, y = k.r(-W / 2 + 0.22, W / 2 - 0.22) if W > 0.6 else 0.0, k.r(-H / 2 + 0.22, H / 2 - 0.2) if H > 0.6 else 0.0
            zz, _, f = field(np.array([x]), np.array([y]))
            if f[0] > 0.86:
                break
        for e_ in range(9):
            L.add(pr[e_ % 3], (x, y, float(zz[0]) - 0.008), (e_ - 4) * 21 + k.r(-10, 10), k.r(8, 62), k.r(-15, 15), min(0.26, D * 1.1) * k.r(0.7, 1.1), green(k, ('#4a7639', '#5a8641', '#6b9150')[e_ % 3], 0.1))

    def keep(V):
        return np.stack([np.clip(V[:, 0], -W / 2 + 0.002, W / 2 - 0.002), np.clip(V[:, 1], -H / 2 + 0.004, H / 2 - 0.004), np.maximum(np.minimum(V[:, 2], D / 2 - 0.004), zb + 0.02)], 1)
    L.flush(shape=keep)
