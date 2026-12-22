"""Upholstery: cloth-simulated cushions with real tension wrinkles, piping, tufts, and tight upholstery.

Simulations are cached on disk (node_modules/.cache/decor/cloth), keyed by their parameters.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
from dataclasses import dataclass

import bpy
import numpy as np

from .geo import DEG, Geo, _rot_matrix, join, tube

_CACHE = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../node_modules/.cache/decor/cloth'))
_REV = 3


@dataclass
class Cushion:
    """`geo` is centred on the origin; `seams` are closed 3D loops along the sewn edges."""
    geo: Geo
    seams: list[np.ndarray]

    def map(self, fn) -> 'Cushion':
        """Apply fn(points) to the mesh and the seams (sag, bend, lean)."""
        return Cushion(self.geo.deform(fn), [np.asarray(fn(s.copy())) for s in self.seams])

    def rot(self, x=0.0, y=0.0, z=0.0) -> 'Cushion':
        m = _rot_matrix(x, y, z)
        return Cushion(self.geo.rot(x, y, z), [s @ m.T for s in self.seams])

    def move(self, x=0.0, y=0.0, z=0.0) -> 'Cushion':
        return Cushion(self.geo.move(x, y, z), [s + np.array([x, y, z]) for s in self.seams])

    def mirror(self, axis='x') -> 'Cushion':
        s = np.ones(3)
        s['xyz'.index(axis)] = -1
        return Cushion(self.geo.mirror(axis), [q * s for q in self.seams])

    def piping(self, r=0.0045, seg=5, step=0.028, which='both') -> Geo:
        """Round welt cords along the seams ('both' | 'top' | 'bottom')."""
        out = []
        for s in {'both': self.seams, 'top': self.seams[:1], 'bottom': self.seams[1:]}[which]:
            L = np.linalg.norm(np.diff(np.vstack([s, s[:1]]), axis=0), axis=1)
            t = np.concatenate([[0], np.cumsum(L)])
            n = max(12, int(t[-1] / step))
            u = np.linspace(0, t[-1], n, endpoint=False)
            p = np.stack([np.interp(u, t, np.append(s[:, i], s[0, i])) for i in range(3)], axis=1)
            out.append(tube(p, r, seg, smooth=0, closed=True).shade(sharp=80))
        return join(out)


def _grid_box(w, h, d, res, r, tx=None, tz=None, ny=None):
    """Closed box grid with rounded vertical corners; returns verts, quads and the seam vertex loops."""
    if tx is None:
        tx = np.linspace(-0.5, 0.5, max(6, round(w / res)) + 1)
    if tz is None:
        tz = np.linspace(-0.5, 0.5, max(6, round(d / res)) + 1)
    nx, nz, ny = len(tx) - 1, len(tz) - 1, ny or max(2, round(h / res))
    idx: dict[tuple[int, int, int], int] = {}
    V: list[tuple[float, float, float]] = []

    def vid(i, j, k):
        key = (i, j, k)
        if key not in idx:
            idx[key] = len(V)
            x, y, z = tx[i] * w, (j / ny - 0.5) * h, tz[k] * d
            # squircle the plan corners so the seam can run around them
            cx, cz = w / 2 - r, d / 2 - r
            ax, az = abs(x) - cx, abs(z) - cz
            if ax > 0 and az > 0:
                m = max(ax, az)
                l = math.hypot(ax, az)
                ax, az = ax / l * m, az / l * m
                x, z = math.copysign(cx + ax, x), math.copysign(cz + az, z)
            V.append((x, y, z))
        return idx[key]
    F = []
    for i in range(nx):
        for k in range(nz):
            F.append((vid(i, ny, k), vid(i, ny, k + 1), vid(i + 1, ny, k + 1), vid(i + 1, ny, k)))
            F.append((vid(i, 0, k), vid(i + 1, 0, k), vid(i + 1, 0, k + 1), vid(i, 0, k + 1)))
    for j in range(ny):
        for i in range(nx):
            F.append((vid(i, j, nz), vid(i + 1, j, nz), vid(i + 1, j + 1, nz), vid(i, j + 1, nz)))
            F.append((vid(i, j, 0), vid(i, j + 1, 0), vid(i + 1, j + 1, 0), vid(i + 1, j, 0)))
        for k in range(nz):
            F.append((vid(nx, j, k), vid(nx, j + 1, k), vid(nx, j + 1, k + 1), vid(nx, j, k + 1)))
            F.append((vid(0, j, k), vid(0, j, k + 1), vid(0, j + 1, k + 1), vid(0, j + 1, k)))

    def rim(j):
        return [vid(i, j, 0) for i in range(nx)] + [vid(nx, j, k) for k in range(nz)] + [vid(i, j, nz) for i in range(nx, 0, -1)] + [vid(0, j, k) for k in range(nz, 0, -1)]
    return np.array(V), F, [rim(ny), rim(0)]


def cushion(w: float, h: float, d: float, *, res=0.022, corner=0.05, pressure=2.2, pucker=0.05, slack=0.02, stiff=14.0, bend=0.35,
            tufts: list[tuple[float, float]] | None = None, tuft_depth=0.0, knife=False, frames=36, seed=0, fit=True) -> Cushion:
    """Boxed (or knife-edge) cushion inflated by a cloth simulation. Lies flat: thickness = Y.

    pressure  fill: 1 = tired, 2.2 = firm foam, 4 = overstuffed down
    pucker    seam shortening 0‥0.12 → gathers and wrinkles that radiate from the piping
    slack     extra cloth on the faces 0‥0.08 → soft folds
    bend      bending stiffness: 0.1 thin cotton (many small folds) … 3 leather (few broad folds)
    tufts     [(x, z)] buttons pulled down by tuft_depth on the top side
    knife     no side boxing: a throw pillow with one seam
    fit       rescale so the inflated shape is exactly w × h × d"""
    key = json.dumps([_REV, w, h, d, res, corner, pressure, pucker, slack, stiff, bend, tufts, tuft_depth, knife, frames, seed, fit])
    path = os.path.join(_CACHE, hashlib.sha1(key.encode()).hexdigest()[:20] + '.npz')
    h0 = 0.012 if knife else h * 0.8
    V, F, rims = _grid_box(w, h0, d, res, corner)
    if knife:
        rims = rims[:1]
    if os.path.exists(path):
        P = np.load(path)['P']
    else:
        P = _simulate(V, F, rims, h, pressure, pucker, slack, stiff, bend, tufts, tuft_depth, frames, seed)
        if fit:
            lo, hi = P.min(0), P.max(0)
            P = (P - (lo + hi) / 2) * (np.array([w, h, d]) / (hi - lo))
        os.makedirs(_CACHE, exist_ok=True)
        np.savez_compressed(path[:-4] + f'.{os.getpid()}.npz', P=P)
        os.replace(path[:-4] + f'.{os.getpid()}.npz', path)
    # metric UVs from the flat rest shape: the weave follows the panel, not the fold
    n = np.repeat(np.arange(len(F)), 4)
    lv = np.array(F).ravel()
    rest = Geo(V, F)
    fn, _ = rest.face_normals()
    ax = np.abs(fn).argmax(1)[n]
    p = V[lv]
    uv = np.where((ax == 1)[:, None], p[:, [0, 2]], np.where((ax == 0)[:, None], p[:, [2, 1]], p[:, [0, 1]]))
    return Cushion(Geo(P, F, uv=uv, soft=True, sharp=75), [P[r] for r in rims])


def _simulate(V, F, rims, h, pressure, pucker, slack, stiff, bend, tufts, tuft_depth, frames, seed) -> np.ndarray:
    sc = bpy.context.scene
    rng = np.random.default_rng(seed + 101)
    me = Geo(V + rng.normal(0, 0.0006, V.shape), F).to_mesh('cloth')
    ob = bpy.data.objects.new('cloth', me)
    sc.collection.objects.link(ob)
    rim = sorted({i for r in rims for i in r})
    vg = ob.vertex_groups.new(name='shrink')
    vg.add(list(range(len(V))), 0.0, 'REPLACE')
    vg.add(rim, 1.0, 'REPLACE')
    m = ob.modifiers.new('cloth', 'CLOTH')
    s = m.settings
    s.quality = 6
    s.mass = 0.25
    s.air_damping = 2.0
    s.tension_stiffness = s.compression_stiffness = stiff
    s.shear_stiffness = stiff * 0.45
    s.tension_damping = s.compression_damping = s.shear_damping = 8
    s.bending_stiffness = bend
    s.bending_damping = 0.6
    s.use_pressure = True
    s.uniform_pressure_force = pressure
    s.vertex_group_shrink = 'shrink'
    s.shrink_min = -slack
    s.shrink_max = pucker
    s.effector_weights.gravity = 0
    if tufts and tuft_depth:
        top = V[:, 1] > V[:, 1].max() - 1e-6
        pin = ob.vertex_groups.new(name='pin')
        ids = []
        for x, z in tufts:
            q = np.where(top, np.hypot(V[:, 0] - x, V[:, 2] - z), 9)
            ids.append(int(q.argmin()))
        pin.add(ids, 1.0, 'REPLACE')
        s.vertex_group_mass = 'pin'
        s.pin_stiffness = 60
        sk0 = ob.shape_key_add(name='b')
        sk1 = ob.shape_key_add(name='t')
        for i in ids:
            sk1.data[i].co.y = V[i][1] - tuft_depth
        # pinned vertices follow the animated rest shape
        for f, val in ((1, 0.0), (int(frames * 0.6), 1.0)):
            sk1.value = val
            sk1.keyframe_insert('value', frame=f)
        s.use_dynamic_mesh = False
    m.collision_settings.use_collision = False
    m.collision_settings.use_self_collision = False
    m.point_cache.frame_start = 1
    m.point_cache.frame_end = frames
    sc.frame_start, sc.frame_end = 1, frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    m2 = ev.to_mesh()
    P = np.empty(len(m2.vertices) * 3, np.float32)
    m2.vertices.foreach_get('co', P)
    ev.to_mesh_clear()
    sc.frame_set(1)
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    P = P.reshape(-1, 3).astype(np.float64)
    if not np.isfinite(P).all():
        raise RuntimeError('cloth simulation exploded')
    return P


def foam(w: float, h: float, d: float, *, corner=0.08, crown=0.022, roll=0.05, bulge=0.004, res=0.035, channels=0, groove=0.012, wrinkle=0.0012, both=False, bottom=False, seed=0) -> Cushion:
    """Moulded-foam pad with a sewn edge that keeps its outline exactly (chair seats and backs, bench pads,
    headboards). Lies flat like cushion(): thickness = Y, sewn seams top and bottom.

    crown / roll   how far and over which distance the top rises from the seam
    channels       n sewn channels running along X (n − 1 grooves of depth `groove`)
    both           crown the underside too
    bottom         close the flat underside (off: it normally sits on a pan or shell and is never seen)"""
    def ticks(L, inner=None):
        e = roll / L
        edge = [0, 0.18 * e, 0.45 * e, e]
        a, b = -0.5 + e, 0.5 - e
        if inner is None:
            n = max(2, round((b - a) * L / res))
            mid = np.linspace(a, b, n + 1)[1:-1]
        else:
            mid = [t for t in inner if a + 0.004 < t < b - 0.004]
        t = np.array([-0.5 + x for x in edge] + list(mid) + [0.5 - x for x in reversed(edge)])
        # corners need columns of their own
        return np.unique(np.round(np.concatenate([t, [-0.5 + corner / L * f for f in (0.35, 0.7)], [0.5 - corner / L * f for f in (0.35, 0.7)]]), 6)) if corner > roll * 1.2 else np.unique(np.round(t, 6))
    inner = None
    if channels:
        lines = [i / channels - 0.5 for i in range(channels + 1)]
        g = 0.0045 / d
        inner = sorted([x for l in lines[1:-1] for x in (l - 3 * g, l - g, l, l + g, l + 3 * g)] + [(a + b) / 2 for a, b in zip(lines, lines[1:])])
    V, F, rims = _grid_box(w, h - crown - (crown if both else 0), d, res, corner, ticks(w), ticks(d, inner), 3)
    y0 = V[:, 1].min()
    H = h - crown - (crown if both else 0)
    c = np.minimum(corner, min(w, d) / 2)
    q = np.abs(V[:, [0, 2]]) - np.array([w / 2 - c, d / 2 - c])
    dist = c - (np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0))  # inside distance to the outline
    s = np.clip(dist / roll, 0, 1)
    rise = np.sqrt(1 - (1 - s) ** 2) * crown * 0.82 + crown * 0.18 * np.clip(1 - (2 * V[:, 0] / w) ** 2, 0, 1) * np.clip(1 - (2 * V[:, 2] / d) ** 2, 0, 1)
    P = V.copy()
    top = np.isclose(V[:, 1], y0 + H)
    bot = np.isclose(V[:, 1], y0)
    P[top, 1] += rise[top]
    if both:
        P[bot, 1] -= rise[bot]
    if channels:
        for l in lines[1:-1]:
            P[top, 1] -= (groove * np.exp(-(np.abs(V[:, 2] - l * d) / 0.006) ** 1.2) * np.clip(dist / 0.012, 0, 1))[top]
    # side walls swell a little between the seams
    side = ~(top | bot)
    n2 = np.maximum(q, 0)
    n2 = np.where(n2.sum(1, keepdims=True) > 0, n2, (q == q.max(1, keepdims=True)).astype(float))
    n2 = n2 / np.maximum(np.linalg.norm(n2, axis=1, keepdims=True), 1e-9) * np.sign(V[:, [0, 2]])
    P[side, 0] += bulge * n2[side, 0]
    P[side, 2] += bulge * n2[side, 1]
    geo = Geo(P, F, soft=True, sharp=75)
    if wrinkle:
        near = np.exp(-dist / (roll * 0.8))
        rng = np.random.default_rng(seed)
        ph = rng.uniform(0, 6.28, 4)
        ang = np.arctan2(V[:, 2] / d, V[:, 0] / w)
        ripple = np.sin(ang * 23 + ph[0]) * 0.5 + np.sin(ang * 41 + ph[1]) * 0.35 + np.sin(ang * 13 + ph[2]) * 0.4
        P2 = geo.v.copy()
        P2[top, 1] += (wrinkle * near * ripple * np.clip(dist / 0.01, 0, 1))[top]
        geo.v = P2
    n = np.repeat(np.arange(len(F)), 4)
    lv = np.array(F).ravel()
    ax = np.abs(Geo(V, F).face_normals()[0]).argmax(1)[n]
    p = V[lv]
    geo.uv = np.where((ax == 1)[:, None], p[:, [0, 2]], np.where((ax == 0)[:, None], p[:, [2, 1]], p[:, [0, 1]]))
    seams = [geo.v[r] for r in rims]
    if not both:
        geo = geo.keep_faces(Geo(V, F).face_normals()[0][:, 1] > -0.9)
        if bottom:
            geo = join([geo, _rings(V[rims[1]])])
    return Cushion(geo, seams)


def _rings(loop: np.ndarray, steps=(1.0, 0.94, 0.6, 0.25)) -> Geo:
    """Light, bendable underside for a closed seam loop: concentric rings and a centre fan (faces −Y)."""
    n = len(loop)
    c = loop.mean(0)
    V = np.concatenate([c + (loop - c) * f for f in steps] + [c[None]])
    F = []
    for r in range(len(steps) - 1):
        for i in range(n):
            j = (i + 1) % n
            F.append((r * n + i, r * n + j, (r + 1) * n + j, (r + 1) * n + i))
    F += [((len(steps) - 1) * n + i, (len(steps) - 1) * n + (i + 1) % n, len(V) - 1) for i in range(n)]
    g = Geo(V, F, soft=True, sharp=75)
    if g.face_normals()[0][:, 1].mean() > 0:
        g = g.flip()
    lv = np.asarray(g.lv)
    g.uv = V[lv][:, [0, 2]]
    return g


def plate(w: float, d: float, t=0.01, corner=0.08) -> Cushion:
    """Thin closed shell with the outline of foam(w, …, d, corner=corner): back shells and seat pans that must
    follow the same bend as the pad in front of them. Open towards the pad (+Y)."""
    c = foam(w, t, d, corner=corner, crown=0.0, roll=min(0.05, corner), bulge=0.0, wrinkle=0.0, bottom=True)
    fn = c.geo.face_normals()[0]
    g = c.geo.keep_faces(fn[:, 1] < 0.9)
    return Cushion(g.shade(sharp=40, soft=True), c.seams)


def pad(w: float, h: float, d: float, r=0.04, *, puff=0.008, res=0.06, rseg=2, wrinkle=0.0, seed=0) -> Geo:
    """Tight upholstery over a frame: a rounded box whose faces swell by `puff`, with an even quad grid so it
    can be bent with .deform(). `wrinkle` adds shallow pull marks toward the corners. Centred, soft shaded."""
    S = np.array([w, h, d], float)
    r = min(r, S.min() / 2 - 1e-4)

    def ticks(L):
        half = L / 2
        c = [half - r + r * math.tan(math.pi / 4 * i / rseg) for i in range(rseg + 1)]
        n = max(1, round((L - 2 * r) / res))
        mid = [-(half - r) + (L - 2 * r) * i / n for i in range(n + 1)]
        return np.array([-x for x in reversed(c)] + mid[1:-1] + c)
    T = [ticks(L) for L in S]
    V, F, off = [], [], 0
    for ax in range(3):
        a, b = (ax + 1) % 3, (ax + 2) % 3
        A, B = np.meshgrid(T[a], T[b], indexing='ij')
        for s in (-1, 1):
            p = np.zeros(A.shape + (3,))
            p[..., a], p[..., b], p[..., ax] = A, B, s * S[ax] / 2
            core = np.clip(p, -(S / 2 - r), S / 2 - r)
            dv = p - core
            q = core + r * dv / np.maximum(np.linalg.norm(dv, axis=-1, keepdims=True), 1e-12)
            f = np.clip(1 - (2 * A / S[a]) ** 2, 0, 1) * np.clip(1 - (2 * B / S[b]) ** 2, 0, 1)
            q[..., ax] += s * puff * f ** 0.6
            n0, n1 = A.shape
            ids = off + np.arange(n0 * n1).reshape(n0, n1)
            quad = np.stack([ids[:-1, :-1], ids[1:, :-1], ids[1:, 1:], ids[:-1, 1:]], -1).reshape(-1, 4)
            V.append(q.reshape(-1, 3))
            F.append(quad if s > 0 else quad[:, ::-1])
            off += n0 * n1
    g = Geo(np.concatenate(V), np.concatenate(F).tolist(), soft=True, sharp=80).weld(1e-6)
    if wrinkle:
        g = g.noise(wrinkle, 9.0, seed).noise(wrinkle * 0.5, 23.0, seed + 1)
    return g.shade(sharp=80, soft=True)


def welt(w: float, h: float, r_corner: float, r=0.004, seg=6, z=0.0) -> Geo:
    """Piping cord around a rounded rectangle in the XY plane (edge of a pad's front face)."""
    from .geo import rrect
    return tube([(x, y, z) for x, y in rrect(w, h, r_corner, 4)], r, seg, smooth=0, closed=True)


def sit(depth: float, w: float, d: float, cx=0.0, cz=0.0, spread=0.55):
    """Deformer: the dip left by years of sitting. Moves the upper half only. Use with .map()."""
    def fn(p):
        top = np.clip((p[:, 1] - p[:, 1].min()) / max(1e-6, np.ptp(p[:, 1])), 0, 1) ** 1.5
        r2 = ((p[:, 0] - cx) / (w * spread)) ** 2 + ((p[:, 2] - cz) / (d * spread)) ** 2
        p[:, 1] -= depth * np.exp(-r2 * 1.8) * top
        return p
    return fn


def button(r=0.011) -> Geo:
    """Covered upholstery button facing +Y."""
    from .geo import lathe
    return lathe([(0, -0.002), (r, -0.002), (r * 1.02, 0.0005), (r * 0.8, r * 0.36), (r * 0.4, r * 0.5), (0, r * 0.52)], 12, sharp=80)
