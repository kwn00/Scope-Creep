"""Geo — a small immutable-ish polygon mesh in GAME space (metres, +X right, +Y up, +Z front).

Everything in the kit is authored in game space; Blender's Z-up only exists inside render.py. Blender
is used as a geometry engine (bevel, boolean, subdivision, cloth, decimate …) through throw-away
datablocks, so no scene state ever leaks between models.

Every primitive is centred on the origin. Transform methods return a new Geo, so calls chain:

    box(0.4, 0.02, 0.6, r=0.002).rot(x=-4).move(y=0.7)

`uv` (per corner, metres) is optional: swept / lathed shapes bring their own metric UVs, everything else
is box-projected by Kit.add(). `soft=True` marks upholstery-like shapes: plain angle-weighted normals
instead of area-weighted ones. `sharp` is the crease angle in degrees.
"""
from __future__ import annotations

import math
from typing import Callable, Iterable, Sequence

import bpy  # noqa: I001  (first: it provides bmesh and mathutils)
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector, geometry as mgeo, noise as mnoise

DEG = math.pi / 180
TAU = math.pi * 2


def _rot_matrix(x=0.0, y=0.0, z=0.0, order='YXZ') -> np.ndarray:
    """Rotation matrix from degrees. Default order: yaw (Y) · pitch (X) · roll (Z), like three.js 'YXZ'."""
    mats = {
        'X': np.array(Matrix.Rotation(x * DEG, 3, 'X')),
        'Y': np.array(Matrix.Rotation(y * DEG, 3, 'Y')),
        'Z': np.array(Matrix.Rotation(z * DEG, 3, 'Z')),
    }
    m = np.eye(3)
    for a in order:
        m = m @ mats[a]
    return m


class Geo:
    __slots__ = ('v', 'lt', 'lv', 'uv', 'sharp', 'soft', 'nrm')

    def __init__(self, v, faces=None, *, lt=None, lv=None, uv=None, sharp=35.0, soft=False, nrm=None):
        self.v = np.asarray(v, dtype=np.float64).reshape(-1, 3)
        if faces is not None:
            self.lt = np.array([len(f) for f in faces], dtype=np.int32)
            self.lv = np.array([i for f in faces for i in f], dtype=np.int32)
        else:
            self.lt = np.asarray(lt, dtype=np.int32)
            self.lv = np.asarray(lv, dtype=np.int32)
        self.uv = None if uv is None else np.asarray(uv, dtype=np.float64).reshape(-1, 2)
        self.nrm = None if nrm is None else np.asarray(nrm, dtype=np.float64).reshape(-1, 3)
        self.sharp = sharp
        self.soft = soft

    # ── bookkeeping ──────────────────────────────────────────────────────────
    def _like(self, v=None, **kw) -> 'Geo':
        d = dict(lt=self.lt, lv=self.lv, uv=self.uv, sharp=self.sharp, soft=self.soft, nrm=self.nrm)
        d.update(kw)
        return Geo(self.v if v is None else v, **d)

    @property
    def ls(self) -> np.ndarray:
        return np.concatenate([[0], np.cumsum(self.lt)[:-1]]).astype(np.int32) if len(self.lt) else np.zeros(0, np.int32)

    @property
    def tris(self) -> int:
        return int((self.lt - 2).sum())

    def bounds(self):
        return self.v.min(0), self.v.max(0)

    @property
    def size(self) -> np.ndarray:
        a, b = self.bounds()
        return b - a

    def shade(self, sharp: float | None = None, soft: bool | None = None) -> 'Geo':
        """Crease angle (deg) and normal mode."""
        return self._like(sharp=self.sharp if sharp is None else sharp, soft=self.soft if soft is None else soft)

    def face_normals(self):
        """(unit normals, areas) per face — Newell's method, works for any planar-ish n-gon."""
        ls, lt = self.ls, self.lt
        p = self.v[self.lv]
        nxt = np.arange(len(self.lv)) + 1
        ends = ls + lt - 1
        nxt[ends] = ls
        c = np.cross(p, p[nxt])
        n = np.add.reduceat(c, ls, axis=0) if len(ls) else np.zeros((0, 3))
        a = np.linalg.norm(n, axis=1)
        return n / np.maximum(a, 1e-20)[:, None], a / 2

    # ── transforms ───────────────────────────────────────────────────────────
    def move(self, x=0.0, y=0.0, z=0.0) -> 'Geo':
        if not np.isscalar(x):
            x, y, z = x
        return self._like(self.v + np.array([x, y, z], dtype=np.float64))

    def rot(self, x=0.0, y=0.0, z=0.0, order='YXZ') -> 'Geo':
        """Rotate about the origin (degrees). `order` 'YXZ' = roll first, then pitch, then yaw."""
        m = _rot_matrix(x, y, z, order)
        return self._like(self.v @ m.T, nrm=None if self.nrm is None else self.nrm @ m.T)

    def matrix(self, m3: np.ndarray, t=(0, 0, 0)) -> 'Geo':
        return self._like(self.v @ np.asarray(m3).T + np.asarray(t), nrm=None)

    def scale(self, x=1.0, y=None, z=None) -> 'Geo':
        y = x if y is None else y
        z = x if z is None else z
        g = self._like(self.v * np.array([x, y, z]), nrm=None)
        return g.flip() if x * y * z < 0 else g

    def mirror(self, axis='x') -> 'Geo':
        s = [1.0, 1.0, 1.0]
        s['xyz'.index(axis)] = -1.0
        return self.scale(*s)

    def flip(self) -> 'Geo':
        """Reverse the winding."""
        order = np.concatenate([np.arange(s + t - 1, s - 1, -1) for s, t in zip(self.ls, self.lt)]) if len(self.lt) else np.zeros(0, int)
        return self._like(lv=self.lv[order], uv=None if self.uv is None else self.uv[order], nrm=None if self.nrm is None else -self.nrm[order])

    def align(self, direction, at=(0, 0, 0), roll=0.0) -> 'Geo':
        """Point the local +Y axis along `direction`, then move to `at`."""
        d = Vector(direction).normalized()
        q = Vector((0, 1, 0)).rotation_difference(d)
        g = self.rot(y=roll) if roll else self
        return g.matrix(np.array(q.to_matrix()), at)

    def deform(self, fn: Callable[[np.ndarray], np.ndarray]) -> 'Geo':
        """fn(verts (n,3)) → new verts. Vectorised."""
        return self._like(np.asarray(fn(self.v.copy()), dtype=np.float64), nrm=None)

    def noise(self, amp: float, freq: float, seed=0, along: str | None = None) -> 'Geo':
        """Push vertices along their normals (or a fixed axis) by smooth noise of `amp` metres."""
        n = self.vertex_normals() if along is None else np.tile(np.eye(3)['xyz'.index(along)], (len(self.v), 1))
        o = Vector((seed * 13.7 + 3.1, seed * 7.3 + 1.7, seed * 3.9 + 0.3))
        k = np.array([mnoise.noise(Vector(p) * freq + o) for p in self.v])
        return self._like(self.v + n * (k * amp)[:, None], nrm=None)

    def vertex_normals(self) -> np.ndarray:
        fn, fa = self.face_normals()
        n = np.zeros_like(self.v)
        np.add.at(n, self.lv, np.repeat(fn * fa[:, None], self.lt, axis=0))
        return n / np.maximum(np.linalg.norm(n, axis=1), 1e-20)[:, None]

    # ── combine / select ─────────────────────────────────────────────────────
    def __add__(self, o: 'Geo') -> 'Geo':
        return join([self, o])

    def keep_faces(self, mask: np.ndarray) -> 'Geo':
        cm = np.repeat(mask, self.lt)
        g = self._like(lt=self.lt[mask], lv=self.lv[cm], uv=None if self.uv is None else self.uv[cm], nrm=None if self.nrm is None else self.nrm[cm])
        used, inv = np.unique(g.lv, return_inverse=True)
        g.v = g.v[used]
        g.lv = inv.astype(np.int32)
        return g

    def drop(self, dirs: str | Iterable[str], angle=20.0) -> 'Geo':
        """Remove faces that look along axis directions, e.g. drop('ny') = bottom faces, drop('ny nz')."""
        n, _ = self.face_normals()
        keep = np.ones(len(self.lt), bool)
        for d in (dirs.split() if isinstance(dirs, str) else dirs):
            keep &= n @ _DIR[d] < math.cos(angle * DEG)
        return self.keep_faces(keep)

    def cut(self, axis: str, at: float, side=1) -> 'Geo':
        """Slice by a plane, keep the +side (1) or −side (−1). The cut stays open."""
        def fn(bm):
            no = np.eye(3)['xyz'.index(axis)] * -side
            co = np.zeros(3)
            co['xyz'.index(axis)] = at
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True)
        return self._bm(fn)

    # ── Blender operations ───────────────────────────────────────────────────
    def to_mesh(self, name='geo') -> bpy.types.Mesh:
        me = bpy.data.meshes.new(name)
        me.vertices.add(len(self.v))
        me.vertices.foreach_set('co', self.v.astype(np.float32).ravel())
        me.loops.add(len(self.lv))
        me.loops.foreach_set('vertex_index', self.lv)
        me.polygons.add(len(self.lt))
        me.polygons.foreach_set('loop_start', self.ls)
        if self.uv is not None:
            me.uv_layers.new(name='UV').data.foreach_set('uv', self.uv.astype(np.float32).ravel())
        me.update(calc_edges=True)
        return me

    @staticmethod
    def from_mesh(me: bpy.types.Mesh, like: 'Geo | None' = None) -> 'Geo':
        v = np.empty(len(me.vertices) * 3, np.float32)
        me.vertices.foreach_get('co', v)
        lv = np.empty(len(me.loops), np.int32)
        me.loops.foreach_get('vertex_index', lv)
        lt = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get('loop_total', lt)
        uv = None
        if like is not None and like.uv is not None and me.uv_layers:
            uv = np.empty(len(me.loops) * 2, np.float32)
            me.uv_layers[0].data.foreach_get('uv', uv)
        kw = dict(sharp=like.sharp, soft=like.soft) if like is not None else {}
        return Geo(v, lt=lt, lv=lv, uv=uv, **kw)

    def _bm(self, fn) -> 'Geo':
        me = self.to_mesh()
        bm = bmesh.new()
        bm.from_mesh(me)
        fn(bm)
        bm.to_mesh(me)
        bm.free()
        g = Geo.from_mesh(me, self)
        bpy.data.meshes.remove(me)
        return g

    def modify(self, *mods: tuple[str, dict]) -> 'Geo':
        """Run a Blender modifier stack: modify(('SUBSURF', {'levels': 2}), …)."""
        me = self.to_mesh()
        ob = bpy.data.objects.new('geo', me)
        bpy.context.scene.collection.objects.link(ob)
        extra = []
        try:
            for t, p in mods:
                m = ob.modifiers.new(t.lower(), t)
                for k, val in p.items():
                    if isinstance(val, Geo):
                        o2 = bpy.data.objects.new('operand', val.to_mesh())
                        bpy.context.scene.collection.objects.link(o2)
                        extra.append(o2)
                        val = o2
                    setattr(m, k, val)
            dg = bpy.context.evaluated_depsgraph_get()
            dg.update()
            ev = ob.evaluated_get(dg)
            m2 = ev.to_mesh()
            g = Geo.from_mesh(m2, self)
            ev.to_mesh_clear()
        finally:
            for o in [ob, *extra]:
                d = o.data
                bpy.data.objects.remove(o)
                bpy.data.meshes.remove(d)
        return g

    def bevel(self, r: float, seg=2, angle=30.0, profile=0.5) -> 'Geo':
        """Round every edge sharper than `angle`. Clamped, so thin parts never self-intersect."""
        if r <= 0:
            return self
        return self.modify(('BEVEL', dict(width=r, segments=seg, limit_method='ANGLE', angle_limit=angle * DEG, profile=profile, use_clamp_overlap=True, miter_outer='MITER_ARC' if seg > 1 else 'MITER_SHARP')))

    def subsurf(self, levels=1, simple=False) -> 'Geo':
        return self.modify(('SUBSURF', dict(levels=levels, render_levels=levels, subdivision_type='SIMPLE' if simple else 'CATMULL_CLARK')))

    def solidify(self, t: float, offset=0.0, rim=True) -> 'Geo':
        """Give a sheet thickness. offset −1 = grow against the normal, 0 = both ways, 1 = along it."""
        return self.modify(('SOLIDIFY', dict(thickness=t, offset=offset, use_rim=rim, use_even_offset=True)))

    def decimate(self, tris: int | None = None, ratio: float | None = None) -> 'Geo':
        """Quadric edge collapse down to a triangle count (keeps wrinkles, drops flat areas)."""
        r = ratio if ratio is not None else tris / max(1, self.tris)
        if r >= 1:
            return self
        return self.modify(('DECIMATE', dict(decimate_type='COLLAPSE', ratio=r, use_collapse_triangulate=True)))

    def remesh(self, voxel: float) -> 'Geo':
        return self.modify(('REMESH', dict(mode='VOXEL', voxel_size=voxel, use_smooth_shade=True)))

    def boolean(self, other: 'Geo', op='DIFFERENCE') -> 'Geo':
        return self.modify(('BOOLEAN', dict(operation=op, solver='EXACT', object=other)))

    def minus(self, *cutters: 'Geo') -> 'Geo':
        """Subtract cutters (holes, recesses, chamfers). Bevel afterwards to break the new edges."""
        return self.boolean(join(list(cutters)) if len(cutters) > 1 else cutters[0]) if cutters else self

    def weld(self, dist=1e-5) -> 'Geo':
        return self._bm(lambda bm: bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist))

    def subdivide(self, cuts: int) -> 'Geo':
        return self._bm(lambda bm: bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True))

    def dissolve(self, angle=1.0) -> 'Geo':
        """Merge coplanar faces (after a boolean)."""
        return self._bm(lambda bm: bmesh.ops.dissolve_limit(bm, angle_limit=angle * DEG, verts=bm.verts, edges=bm.edges))

    # ── final arrays ─────────────────────────────────────────────────────────
    def triangulate(self) -> np.ndarray:
        """Corner indices (n,3) of a clean triangulation."""
        if len(self.lt) == 0:
            return np.zeros((0, 3), np.int32)
        if (self.lt == 3).all():
            return np.arange(len(self.lv), dtype=np.int32).reshape(-1, 3)
        me = self.to_mesh()
        me.calc_loop_triangles()
        t = np.empty(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get('loops', t)
        bpy.data.meshes.remove(me)
        return t.reshape(-1, 3)

    def corner_normals(self) -> np.ndarray:
        """Per-corner normals: smooth across edges flatter than `sharp`, weighted by face area (hard
        surface: big faces stay flat, bevels carry the curve) or by corner angle only (soft)."""
        if self.nrm is not None:
            return self.nrm
        from scipy.sparse import coo_matrix
        from scipy.sparse.csgraph import connected_components
        fn, fa = self.face_normals()
        nl = len(self.lv)
        ls, lt = self.ls, self.lt
        idx = np.arange(nl)
        face = np.repeat(np.arange(len(lt)), lt)
        nxt = idx + 1
        nxt[ls + lt - 1] = ls
        prv = idx - 1
        prv[ls] = ls + lt - 1
        # edges: corner i → nxt[i]
        a, b = self.lv, self.lv[nxt]
        lo, hi = np.minimum(a, b), np.maximum(a, b)
        key = lo.astype(np.int64) * (len(self.v) + 1) + hi
        order = np.argsort(key, kind='stable')
        ks = key[order]
        same = ks[1:] == ks[:-1]
        i0 = order[:-1][same]
        i1 = order[1:][same]
        ok = np.einsum('ij,ij->i', fn[face[i0]], fn[face[i1]]) > math.cos(self.sharp * DEG)
        i0, i1 = i0[ok], i1[ok]
        # corners that share an end vertex across the smooth edge
        same_dir = self.lv[i0] == self.lv[i1]
        s0, e0, s1, e1 = i0, nxt[i0], i1, nxt[i1]
        r = np.concatenate([s0, e0])
        c = np.concatenate([np.where(same_dir, s1, e1), np.where(same_dir, e1, s1)])
        _, lab = connected_components(coo_matrix((np.ones(len(r), np.int8), (r, c)), shape=(nl, nl)), directed=False)
        p = self.v[self.lv]
        d0 = p[nxt] - p
        d1 = p[prv] - p
        cosang = np.einsum('ij,ij->i', d0, d1) / np.maximum(np.linalg.norm(d0, axis=1) * np.linalg.norm(d1, axis=1), 1e-20)
        w = np.arccos(np.clip(cosang, -1, 1))
        if not self.soft:
            w = w * fa[face]
        out = np.zeros((lab.max() + 1, 3))
        np.add.at(out, lab, fn[face] * w[:, None])
        ln = np.linalg.norm(out, axis=1)
        n = out[lab] / np.maximum(ln[lab], 1e-20)[:, None]
        bad = ln[lab] < 1e-14
        n[bad] = fn[face[bad]]
        return n


_DIR = {'px': np.array([1.0, 0, 0]), 'nx': np.array([-1.0, 0, 0]), 'py': np.array([0, 1.0, 0]), 'ny': np.array([0, -1.0, 0]), 'pz': np.array([0, 0, 1.0]), 'nz': np.array([0, 0, -1.0])}


def join(gs: Sequence[Geo]) -> Geo:
    gs = [g for g in gs if len(g.lt)]
    off = np.cumsum([0] + [len(g.v) for g in gs])
    uv = np.concatenate([g.uv for g in gs]) if all(g.uv is not None for g in gs) else None
    return Geo(np.concatenate([g.v for g in gs]), lt=np.concatenate([g.lt for g in gs]), lv=np.concatenate([g.lv + o for g, o in zip(gs, off)]), uv=uv, sharp=max(g.sharp for g in gs), soft=all(g.soft for g in gs))


# ───────────────────────────── primitives ─────────────────────────────

def box(w: float, h: float, d: float, r=0.0, seg=2, only: str | None = None) -> Geo:
    """Box with rounded edges. `only` limits the rounding: 'x' | 'y' | 'z' = the four edges parallel to
    that axis (e.g. box(…, only='y') rounds the vertical corners of a panel), 'top' = the top rim."""
    x, y, z = w / 2, h / 2, d / 2
    v = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (3, 7, 6, 2), (1, 2, 6, 5), (0, 4, 7, 3)]
    g = Geo(v, f, sharp=50)
    r = min(r, w * 0.499, h * 0.499, d * 0.499)
    if r <= 1e-5:
        return g

    def fn(bm):
        bm.edges.ensure_lookup_table()
        es = bm.edges[:]
        if only in ('x', 'y', 'z'):
            a = 'xyz'.index(only)
            es = [e for e in es if abs((e.verts[0].co - e.verts[1].co)[a]) > 1e-6]
        elif only == 'top':
            es = [e for e in es if all(vv.co.y > 0 for vv in e.verts)]
        bmesh.ops.bevel(bm, geom=es, offset=r, offset_type='OFFSET', segments=seg, profile=0.5, affect='EDGES', clamp_overlap=True)
    return g._bm(fn)


def lathe(profile: Sequence[tuple[float, float]], seg=32, arc=360.0, sharp=35.0, grain='around') -> Geo:
    """Revolve [radius, y] points (bottom → top, outside facing out) around Y.

    An end point with radius 0 closes the shape; if it is level with its neighbour it becomes one flat
    n-gon. UVs are metric: u around / v along the profile, or swapped with grain='axis' (turned wood)."""
    pr = [(max(0.0, float(r)), float(y)) for r, y in profile]
    full = arc >= 359.999
    n = seg if full else seg + 1
    ang = np.arange(n) * (arc * DEG / seg)
    s, c = np.sin(ang), np.cos(ang)
    v, rows, L = [], [], 0.0
    rmax = max(r for r, _ in pr) or 1.0
    dist = []
    for i, (r, y) in enumerate(pr):
        if i:
            L += math.hypot(r - pr[i - 1][0], y - pr[i - 1][1])
        dist.append(L)
        if r < 1e-7:
            rows.append([len(v)] * n)
            v.append((0, y, 0))
        else:
            rows.append(list(range(len(v), len(v) + n)))
            v += [(r * s[k], y, r * c[k]) for k in range(n)]
    faces, uv = [], []
    um = TAU * rmax / seg * (arc / 360)
    for i in range(len(pr) - 1):
        (r0, y0), (r1, y1) = pr[i], pr[i + 1]
        flat = abs(y0 - y1) < 1e-7
        if full and flat and (r0 < 1e-7 or r1 < 1e-7):
            ring = rows[i + 1] if r0 < 1e-7 else rows[i]
            rr = r1 if r0 < 1e-7 else r0
            seq = list(range(n))[::-1] if r0 < 1e-7 else list(range(n))
            faces.append([ring[k] for k in seq])
            uv += [(rr * s[k], rr * c[k]) for k in seq]
            continue
        for k in range(seg):
            k1 = (k + 1) % n if full else k + 1
            q = [(rows[i][k], k, i), (rows[i][k1], k + 1, i), (rows[i + 1][k1], k + 1, i + 1), (rows[i + 1][k], k, i + 1)]
            if r0 < 1e-7:
                q = [q[0], q[2], q[3]]
            elif r1 < 1e-7:
                q = [q[0], q[1], q[2]]
            faces.append([a for a, _, _ in q])
            for _, kk, ii in q:
                p = (kk * um, dist[ii])
                uv.append(p if grain == 'around' else (p[1], p[0]))
    return Geo(v, faces, uv=uv, sharp=sharp)


def arc_pts(cx, cy, r, a0, a1, n=4) -> list[tuple[float, float]]:
    """Points of a 2D arc (degrees, counter-clockwise when a1 > a0)."""
    return [(cx + r * math.cos((a0 + (a1 - a0) * i / n) * DEG), cy + r * math.sin((a0 + (a1 - a0) * i / n) * DEG)) for i in range(n + 1)]


def cyl(r: float, h: float, r2: float | None = None, seg=24, bevel=0.0, bseg=2, caps='both', axis='y') -> Geo:
    """Cylinder / cone (r at the bottom, r2 at the top) with bevelled rims. caps: both | top | bottom | none."""
    r2 = r if r2 is None else r2
    y0, y1 = -h / 2, h / 2
    b = min(bevel, h * 0.49, r * 0.9 if r > 0 else 1, r2 * 0.9 if r2 > 0 else 1)
    p: list[tuple[float, float]] = []
    if caps in ('both', 'bottom'):
        p.append((0, y0))
        p += arc_pts(r - b, y0 + b, b, -90, 0, bseg) if b > 0 else [(r, y0)]
    else:
        p.append((r, y0))
    if caps in ('both', 'top'):
        p += arc_pts(r2 - b, y1 - b, b, 0, 90, bseg) if b > 0 else [(r2, y1)]
        p.append((0, y1))
    else:
        p.append((r2, y1))
    g = lathe(p, seg, sharp=50)
    return g if axis == 'y' else g.rot(z=-90) if axis == 'x' else g.rot(x=90)


def sphere(r: float, seg=16, rings=10, y0=-90.0, y1=90.0) -> Geo:
    """Sphere (or a band of it between latitudes y0..y1, degrees)."""
    pts = [(r * math.cos(a * DEG), r * math.sin(a * DEG)) for a in np.linspace(y0, y1, rings + 1)]
    pts = [(0.0 if abs(a) < 1e-9 else a, b) for a, b in pts]
    return lathe(pts, seg, sharp=80)


def torus(R: float, r: float, seg=32, rseg=10, arc=360.0) -> Geo:
    """Ring in the XZ plane (axis = Y)."""
    a = np.linspace(0, arc * DEG, seg + 1)
    pts = [(R * math.sin(t), 0, R * math.cos(t)) for t in a]
    if arc >= 359.999:
        return tube(pts[:-1], r, rseg, closed=True, smooth=0)
    return tube(pts, r, rseg, smooth=0)


def rrect(w: float, h: float, r=0.0, seg=3) -> list[tuple[float, float]]:
    """Rounded rectangle outline (counter-clockwise, centred)."""
    r = min(r, w / 2 - 1e-6, h / 2 - 1e-6)
    if r <= 0:
        return [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    x, y = w / 2 - r, h / 2 - r
    out = []
    for cx, cy, a in ((x, -y, -90), (x, y, 0), (-x, y, 90), (-x, -y, 180)):
        out += arc_pts(cx, cy, r, a, a + 90, seg)
    return out


def ellipse(w: float, h: float, seg=16) -> list[tuple[float, float]]:
    return [(w / 2 * math.cos(i / seg * TAU), h / 2 * math.sin(i / seg * TAU)) for i in range(seg)]


def round_poly(pts: Sequence[tuple[float, float]], r: float | Sequence[float], seg=4) -> list[tuple[float, float]]:
    """Fillet the corners of a 2D polygon (one radius or one per corner)."""
    out = []
    n = len(pts)
    for i in range(n):
        p = np.array(pts[i], float)
        a = np.array(pts[i - 1], float) - p
        b = np.array(pts[(i + 1) % n], float) - p
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        rr = r if np.isscalar(r) else r[i]
        ang = math.acos(np.clip(a @ b / (la * lb), -1, 1))
        if rr <= 0 or ang > math.pi - 1e-3:
            out.append(tuple(p))
            continue
        t = min(rr / math.tan(ang / 2), la * 0.499, lb * 0.499)
        rr = t * math.tan(ang / 2)
        p0, p1 = p + a / la * t, p + b / lb * t
        bis = (a / la + b / lb)
        c = p + bis / np.linalg.norm(bis) * (rr / math.sin(ang / 2))
        a0 = math.atan2(*(p0 - c)[::-1])
        a1 = math.atan2(*(p1 - c)[::-1])
        da = (a1 - a0 + math.pi) % TAU - math.pi
        out += [(c[0] + rr * math.cos(a0 + da * k / seg), c[1] + rr * math.sin(a0 + da * k / seg)) for k in range(seg + 1)]
    return out


def prism(outline: Sequence[tuple[float, float]], depth: float, bevel=0.0, bseg=2, holes: Sequence[Sequence[tuple[float, float]]] = (), sharp=35.0) -> Geo:
    """Extrude a 2D outline (XY, any winding) symmetrically along Z; optional holes and edge rounding."""
    z = depth / 2

    def ccw(lp):
        a = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(lp, list(lp[1:]) + [lp[0]]))
        return list(lp) if a > 0 else list(lp)[::-1]
    outline = ccw(outline)
    holes = [ccw(h) for h in holes]
    if not holes:
        n = len(outline)
        v = [(x, y, -z) for x, y in outline] + [(x, y, z) for x, y in outline]
        f = [list(range(n - 1, -1, -1)), list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
        g = Geo(v, f, sharp=sharp)
    else:
        loops = [list(outline)] + [list(h)[::-1] for h in holes]
        flat = [p for lp in loops for p in lp]
        t = mgeo.tessellate_polygon([[Vector((x, y, 0)) for x, y in lp] for lp in loops])
        n = len(flat)
        v = [(x, y, -z) for x, y in flat] + [(x, y, z) for x, y in flat]
        f = []
        for a, b, c in t:
            pa, pb, pc = flat[a], flat[b], flat[c]
            if (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]) < 0:
                b, c = c, b
            f += [[a + n, b + n, c + n], [c, b, a]]
        o = 0
        for lp in loops:
            m = len(lp)
            f += [[o + i, o + (i + 1) % m, n + o + (i + 1) % m, n + o + i] for i in range(m)]
            o += m
        g = Geo(v, f, sharp=sharp)
    return g.bevel(bevel, bseg, angle=40) if bevel > 0 else g


def catmull(pts: Sequence[Sequence[float]], per=8, closed=False, alpha=0.5) -> np.ndarray:
    """Centripetal Catmull-Rom through the points (no overshoot loops)."""
    p = np.asarray(pts, float)
    n = len(p)
    if n < 3 and not closed:
        return np.linspace(p[0], p[-1], per + 1)
    get = (lambda i: p[i % n]) if closed else (lambda i: p[i] if 0 <= i < n else (2 * p[0] - p[1] if i < 0 else 2 * p[-1] - p[-2]))
    out = []
    for i in range(n if closed else n - 1):
        P = [get(i - 1), get(i), get(i + 1), get(i + 2)]
        t = [0.0]
        for a, b in zip(P, P[1:]):
            t.append(t[-1] + max(1e-6, np.linalg.norm(b - a)) ** alpha)
        for k in range(per):
            u = t[1] + (t[2] - t[1]) * k / per
            A = [((t[j + 1] - u) * P[j] + (u - t[j]) * P[j + 1]) / (t[j + 1] - t[j]) for j in range(3)]
            B = [((t[j + 2] - u) * A[j] + (u - t[j]) * A[j + 1]) / (t[j + 2] - t[j]) for j in range(2)]
            out.append(((t[2] - u) * B[0] + (u - t[1]) * B[1]) / (t[2] - t[1]))
    if not closed:
        out.append(p[-1])
    return np.array(out)


def fillet(pts: Sequence[Sequence[float]], r: float, seg=5, closed=False) -> np.ndarray:
    """Round the corners of a 3D polyline with true arcs — bent tube / rod frames."""
    p = np.asarray(pts, float)
    n = len(p)
    out = []
    for i in range(n):
        if not closed and i in (0, n - 1):
            out.append(p[i])
            continue
        a, b = p[i - 1] - p[i], p[(i + 1) % n] - p[i]
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        a, b = a / la, b / lb
        ang = math.acos(np.clip(a @ b, -1, 1))
        if ang > math.pi - 1e-3:
            out.append(p[i])
            continue
        t = min(r / math.tan(ang / 2), la * 0.499, lb * 0.499)
        rr = t * math.tan(ang / 2)
        bis = (a + b) / np.linalg.norm(a + b)
        c = p[i] + bis * (rr / math.sin(ang / 2))
        u = p[i] + a * t - c
        w = p[i] + b * t - c
        th = math.acos(np.clip(u @ w / (rr * rr), -1, 1))
        for k in range(seg + 1):
            f = k / seg
            out.append(c + (math.sin((1 - f) * th) * u + math.sin(f * th) * w) / math.sin(th))
    return np.array(out)


def sweep(profile: Sequence[tuple[float, float]], path: Sequence[Sequence[float]], closed=False, up=(0, 1, 0), caps=True, sharp=35.0, scale: Callable[[float], float] | None = None, roll: Callable[[float], float] | None = None) -> Geo:
    """Sweep a closed 2D profile (x = side, y = `up`) along a polyline, with mitred corners.

    The frame is parallel-transported from `up`, so nothing twists. scale(t) / roll(t) (t = 0‥1 along
    the length; roll in degrees) vary the section. UVs are metric, u along the path."""
    P = np.asarray(path, float)
    n = len(P)
    m = len(profile)
    pr = np.asarray(profile, float)
    seg = np.diff(np.vstack([P, P[:1]]) if closed else P, axis=0)
    sl = np.linalg.norm(seg, axis=1)
    sd = seg / np.maximum(sl, 1e-12)[:, None]
    L = np.concatenate([[0], np.cumsum(sl)])
    tan = np.empty_like(P)
    for i in range(n):
        a = sd[i - 1] if (i > 0 or closed) else sd[0]
        b = sd[i] if (i < n - 1 or closed) else sd[-1]
        t = a + b
        tan[i] = t / max(1e-12, np.linalg.norm(t)) if np.linalg.norm(t) > 1e-9 else b
    u = np.asarray(up, float)
    if abs(u @ tan[0]) > 0.98:
        u = np.array([0.0, 0, 1]) if abs(tan[0][2]) < 0.9 else np.array([1.0, 0, 0])
    u = u - tan[0] * (u @ tan[0])
    u /= np.linalg.norm(u)
    frames = []
    for i in range(n):
        if i:
            q = Vector(tan[i - 1]).rotation_difference(Vector(tan[i]))
            u = np.array(q @ Vector(u))
            u -= tan[i] * (u @ tan[i])
            u /= np.linalg.norm(u)
        frames.append(u.copy())
    twist = 0.0
    if closed:
        q = Vector(tan[-1]).rotation_difference(Vector(tan[0]))
        ue = np.array(q @ Vector(frames[-1]))
        s0 = np.cross(tan[0], frames[0])
        twist = math.atan2(ue @ s0, ue @ frames[0])
    v = np.empty((n * m, 3))
    for i in range(n):
        t = L[i] / max(L[-1], 1e-9)
        ui = frames[i]
        si = np.cross(ui, tan[i])
        ang = (-twist * t if closed else 0.0) + (roll(t) * DEG if roll else 0.0)
        ca, sa = math.cos(ang), math.sin(ang)
        ui, si = ui * ca + si * sa, si * ca - ui * sa
        off = pr[:, :1] * si + pr[:, 1:] * ui
        if scale:
            off = off * scale(t)
        if (0 < i < n - 1) or closed:
            a, b = sd[i - 1], sd[i % len(sd)]
            cosh = math.sqrt(max(0.02, (1 + a @ b) / 2))
            if cosh < 0.9999:
                bd = b - a
                bd = bd / np.linalg.norm(bd)
                off = off + np.outer(off @ bd, bd) * (1 / cosh - 1)
        v[i * m:(i + 1) * m] = P[i] + off
    per = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(np.vstack([pr, pr[:1]]), axis=0), axis=1))])
    faces, uv = [], []
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        for k in range(m):
            k1 = (k + 1) % m
            faces.append([i * m + k, i * m + k1, j * m + k1, j * m + k])
            uv += [(L[i], per[k]), (L[i], per[k + 1]), (L[i + 1], per[k + 1]), (L[i + 1], per[k])]
    if caps and not closed:
        faces.append([k for k in range(m - 1, -1, -1)])
        uv += [tuple(pr[k]) for k in range(m - 1, -1, -1)]
        faces.append([(n - 1) * m + k for k in range(m)])
        uv += [tuple(pr[k]) for k in range(m)]
    g = Geo(v, faces, uv=uv, sharp=sharp)
    fn, _ = g.face_normals()
    # orientation check on the first ring (profile winding / handedness)
    c0 = g.v[g.lv[:4]].mean(0) - P[0]
    axis = sd[0]
    c0 = c0 - axis * (c0 @ axis)
    return g if fn[0] @ c0 >= 0 else g.flip()


def tube(pts: Sequence[Sequence[float]], r: float, seg=10, smooth=8, closed=False, caps='flat', scale=None) -> Geo:
    """Round tube / wire / cable. `smooth` = Catmull-Rom steps per span (0 = straight polyline — combine
    with fillet() for bent steel). caps: 'flat' | 'round' | None."""
    p = catmull(pts, smooth, closed) if smooth and len(pts) > 2 else np.asarray(pts, float)
    prof = [(r * math.cos(k / seg * TAU), r * math.sin(k / seg * TAU)) for k in range(seg)]
    g = sweep(prof, p, closed=closed, caps=caps == 'flat', sharp=60, scale=scale)
    if caps == 'round' and not closed:
        k = 3 if seg >= 8 else 2
        dome = lambda: lathe([(r * math.cos(a * DEG), r * math.sin(a * DEG)) if a < 90 else (0, r) for a in np.linspace(0, 90, k + 1)], seg, sharp=80)
        g = join([g, dome().align(p[0] - p[1], p[0]), dome().align(p[-1] - p[-2], p[-1])])
    return g


def rod(a: Sequence[float], b: Sequence[float], r: float, seg=12, bevel=0.0) -> Geo:
    """Straight round bar from a to b."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    return cyl(r, float(np.linalg.norm(b - a)), seg=seg, bevel=bevel).align(b - a, (a + b) / 2)


def bar(a: Sequence[float], b: Sequence[float], w: float, h: float, r=0.0, up=(0, 1, 0), seg=2) -> Geo:
    """Straight bar with a rounded rectangular section (w = side, h = along `up`)."""
    return sweep(rrect(w, h, r, seg), [a, b], up=up)


def loft(rings: Sequence[Sequence[Sequence[float]]], caps=True, closed_ring=True, sharp=35.0, soft=False) -> Geo:
    """Skin a list of rings (all with the same point count, counter-clockwise seen from the end)."""
    R = np.asarray(rings, float)
    n, m = R.shape[:2]
    du = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(R, axis=0), axis=2).mean(1))])
    ring = np.concatenate([R, R[:, :1]], axis=1) if closed_ring else R
    dv = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(ring, axis=1), axis=2).mean(0))])
    faces, uv = [], []
    for i in range(n - 1):
        for k in range(m if closed_ring else m - 1):
            k1 = (k + 1) % m
            faces.append([i * m + k, i * m + k1, (i + 1) * m + k1, (i + 1) * m + k])
            uv += [(du[i], dv[k]), (du[i], dv[k + 1]), (du[i + 1], dv[k + 1]), (du[i + 1], dv[k])]
    if caps and closed_ring:
        for idx, rev in ((0, True), (n - 1, False)):
            ks = list(range(m))[::-1] if rev else list(range(m))
            faces.append([idx * m + k for k in ks])
            c = R[idx].mean(0)
            e1 = R[idx][0] - c
            e1 /= max(1e-9, np.linalg.norm(e1))
            nn = np.cross(R[idx][m // 4] - c, R[idx][0] - c)
            nn /= max(1e-9, np.linalg.norm(nn))
            e2 = np.cross(nn, e1)
            uv += [((R[idx][k] - c) @ e1, (R[idx][k] - c) @ e2) for k in ks]
    return Geo(R.reshape(-1, 3), faces, uv=uv, sharp=sharp, soft=soft)


def slab(w: float, t: float, d: float, corner=0.0, ease=0.0015, under=(0.0, 0.0), seg=2, cseg=4) -> Geo:
    """Table top / shelf board lying flat: plan corners rounded by `corner`, upper rim eased by `ease`,
    underside undercut by under=(inset, height) — the knife edge that makes a thick board look light."""
    prof = []  # (inset, y) bottom → top
    ui, uh = under
    if ui > 0:
        prof += [(ui, -t / 2), (0.0, -t / 2 + uh)]
    else:
        e = min(ease, 0.001)
        prof += [(e, -t / 2), (0.0, -t / 2 + e)] if e else [(0.0, -t / 2)]
    if ease > 0:
        for i in range(seg + 1):
            a = i / seg * math.pi / 2
            prof.append((ease * (1 - math.cos(a)), t / 2 - ease + ease * math.sin(a)))
    else:
        prof.append((0.0, t / 2))
    rings = []
    for ins, y in prof:
        c = max(corner - ins, 0.0004 if corner > 0 else 0.0)
        rings.append([(x, y, -z) for x, z in rrect(w - 2 * ins, d - 2 * ins, c, cseg)])
    g = loft(rings, sharp=40)
    return g._like(uv=None)


def sheet(points, sharp=60.0, soft=False, grain='cols') -> Geo:
    """Open surface from a grid of points [rows][cols] (rows going up, cols going right → faces you).
    Metric UVs, u along the columns' direction (grain='cols') or along the rows ('rows')."""
    g = loft(points, caps=False, closed_ring=False, sharp=sharp, soft=soft)
    return g._like(uv=g.uv[:, ::-1]) if grain == 'cols' else g


def plane(w: float, h: float, nx=1, ny=1, axis='z') -> Geo:
    """Flat rectangle facing +Z (or axis 'y' = facing up, 'x' = facing right) with 0‥1 UVs."""
    xs, ys = np.linspace(-w / 2, w / 2, nx + 1), np.linspace(-h / 2, h / 2, ny + 1)
    v = [(x, y, 0) for y in ys for x in xs]
    f, uv = [], []
    for j in range(ny):
        for i in range(nx):
            a = j * (nx + 1) + i
            f.append([a, a + 1, a + nx + 2, a + nx + 1])
            uv += [(i / nx, j / ny), ((i + 1) / nx, j / ny), ((i + 1) / nx, (j + 1) / ny), (i / nx, (j + 1) / ny)]
    g = Geo(v, f, uv=uv)
    return g if axis == 'z' else g.rot(x=-90) if axis == 'y' else g.rot(y=90)


def disc(r: float, seg=24, axis='y') -> Geo:
    """Flat disc facing +Y (or +Z / +X), 0‥1 UVs."""
    a = np.arange(seg) / seg * TAU
    v = [(r * math.cos(t), r * math.sin(t), 0) for t in a]
    g = Geo(v, [list(range(seg))], uv=[(0.5 + 0.5 * math.cos(t), 0.5 + 0.5 * math.sin(t)) for t in a])
    return g if axis == 'z' else g.rot(x=-90) if axis == 'y' else g.rot(y=90)


def moulded(points, t: float, sharp=60.0, grain='rows') -> tuple[Geo, Geo]:
    """Shell of thickness t from a grid of points [rows][cols] (faces you like sheet()): moulded ply, plastic
    seat shells, bent sheet metal. Returns (faces, rim) so the cut edge can use another slot (e.g. 'ply').
    Rows whose points nearly coincide (rounded ends) are fine."""
    P = np.asarray(points, float)
    du = np.gradient(P, axis=1)
    dv = np.gradient(P, axis=0)
    n = np.cross(du, dv)
    l = np.linalg.norm(n, axis=2, keepdims=True)
    n = n / np.maximum(l, 1e-12)
    # degenerate rows take the normal of their neighbour
    bad = l[..., 0] < 1e-10
    for i, j in zip(*np.nonzero(bad)):
        n[i, j] = n[min(max(i, 1), len(P) - 2), min(max(j, 1), P.shape[1] - 2)]
    A, B = P + n * t / 2, P - n * t / 2
    faces = join([sheet(A, sharp, grain=grain), sheet(B, sharp, grain=grain).flip()])
    loop = [(0, j) for j in range(P.shape[1])] + [(i, P.shape[1] - 1) for i in range(1, len(P))] + [(len(P) - 1, j) for j in range(P.shape[1] - 2, -1, -1)] + [(i, 0) for i in range(len(P) - 2, 0, -1)]
    loop.append(loop[0])
    ra = np.array([A[i, j] for i, j in loop])
    rb = np.array([B[i, j] for i, j in loop])
    # slightly proud middle row: an eased edge instead of a razor cut
    mid = (ra + rb) / 2
    c = mid.mean(0)
    tang = np.gradient(mid, axis=0)
    out = np.cross(tang, ra - rb)
    out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)
    if ((mid - c) * out).sum() < 0:
        out = -out
    rim = sheet(np.stack([rb, mid + out * t * 0.22, ra]), sharp=70, grain='rows')
    return faces, rim
