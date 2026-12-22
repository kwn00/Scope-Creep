"""Kit — accumulates the parts of one template and turns them into clean per-slot vertex buffers.

add() bakes metric UVs, tints and transforms. finish() then
  1. removes triangles nobody can ever see (against the floor, inside joints),
  2. darkens crevices a little (dirt and tight gaps; real lighting comes from the light baker),
  3. welds and merges everything into one indexed buffer per material slot.
"""
from __future__ import annotations

import contextlib
import json
import math
import os
from dataclasses import dataclass, field
from typing import Callable, Sequence

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from .color import C, Col, Color, WHITE, lin
from .geo import DEG, Geo, _rot_matrix, plane

#: Slot vocabulary (docs/GRAPHICS.md §7). `atlas:<rect>` is checked against the exported atlas.
SLOTS = set('''paint plastic rubber gloss fabric boucle velvet felt leather oak walnut birch ply metal steel
chrome brass stone marble terrazzo concrete cardboard corrugated paper cork perf mesh louver rug leaf soil
clear frost glow'''.split())
#: Slots whose surfaces let light / sight through: they never hide what is behind them.
#: Even, directionless grain: small parts in these slots get a seam-free projection (fewer vertices).
ISOTROPIC = {'paint', 'plastic', 'rubber', 'gloss', 'chrome', 'concrete', 'soil'}
SEE_THROUGH = {'perf', 'mesh', 'leaf', 'clear', 'frost', 'rug', 'glow'}

_ATLAS: dict[str, dict] | None = None


def atlas_rects() -> dict[str, dict]:
    """{rect: {atlas: 'print'|'screen', aspect: w/h}} exported from src/art/decor/atlas.ts by decor.mjs."""
    global _ATLAS
    if _ATLAS is None:
        p = os.path.join(os.path.dirname(__file__), 'atlas.json')
        _ATLAS = json.load(open(p)) if os.path.exists(p) else {}
    return _ATLAS


def rect_aspect(name: str) -> float:
    r = atlas_rects().get(name)
    return r['aspect'] if r else 1.0


@dataclass
class Part:
    slot: str
    P: np.ndarray       # corners (n,3)
    N: np.ndarray       # corner normals
    U: np.ndarray       # corner uv
    C: np.ndarray       # corner colour, linear
    accent: bool
    T: np.ndarray       # triangles → corners
    cull: bool = True
    crevice: float = 1.0


@dataclass
class Buffers:
    """One slot's final geometry. The first `accent` vertices are multiplied by the accent colour."""
    slot: str
    position: np.ndarray
    normal: np.ndarray
    uv: np.ndarray
    color: np.ndarray
    crevice: np.ndarray  # multiplier on color (n,)
    index: np.ndarray
    accent: int = 0


_FACES = ('px', 'nx', 'py', 'ny', 'pz', 'nz')


def _axis_code(n: np.ndarray, bias=(1.0, 1.02, 1.01)) -> np.ndarray:
    a = np.abs(n) * np.array(bias)
    ax = a.argmax(1)
    return ax * 2 + (n[np.arange(len(n)), ax] < 0)


class Kit:
    """Fields: w, h, d (box, metres) · y0 (floor) · v (variant) · q (detail 0‥3) · rng (seeded numpy)."""

    def __init__(self, w: float, h: float, d: float, variant=0, detail=2, seed=1):
        self.w, self.h, self.d = w, h, d
        self.v, self.q = variant, detail
        self.y0 = -h / 2
        self.rng = np.random.default_rng(seed)
        self.parts: list[Part] = []
        self.accent_default: Color = WHITE
        self._stack: list[tuple[np.ndarray, np.ndarray]] = [(np.eye(3), np.zeros(3))]
        self.overflow = [0.008] * 6  # allowed excess beyond the box without a note: +x −x +y −y +z −z
        self.gap = 0.02  # allowed distance between the model and its box (plants: more)
        self.crevice = 1.0
        self.hangs = False  # nothing under the box: undersides are visible (registry.py)
        self.notes: list[str] = []

    # ── helpers ──────────────────────────────────────────────────────────────
    def accent(self, *defaults: Col) -> Color:
        """The recolourable colour of this template. `defaults`: palette, chosen by variant when the level
        gives no `color`. Shade it freely: k.accent('#2a7c78').shade(0.9)."""
        self.accent_default = lin(defaults[self.v % len(defaults)])
        return Color((1.0, 1.0, 1.0), True)

    def r(self, a=0.0, b=1.0) -> float:
        return float(self.rng.uniform(a, b))

    def ri(self, a: int, b: int) -> int:
        """Random integer in [a, b]."""
        return int(self.rng.integers(a, b + 1))

    def choice(self, seq):
        return seq[int(self.rng.integers(len(seq)))]

    def seg(self, n: int) -> int:
        """Segment count scaled by the detail level (2 = as written)."""
        return max(4, int(round(n * (0.6, 0.8, 1.0, 1.35)[self.q] / 2)) * 2)

    @contextlib.contextmanager
    def frame(self, at=(0, 0, 0), rot=(0, 0, 0), m3: np.ndarray | None = None):
        """Nested local frame: everything added inside is built around the origin and moved here."""
        R, t = self._stack[-1]
        M = _rot_matrix(*rot) if m3 is None else np.asarray(m3)
        self._stack.append((R @ M, R @ np.asarray(at, float) + t))
        try:
            yield self
        finally:
            self._stack.pop()

    # ── adding geometry ──────────────────────────────────────────────────────
    def add(self, slot: str, geo: Geo, at=(0, 0, 0), rot=(0, 0, 0), color: Col = WHITE, *, grain: str | None = None,
            uv: str = 'auto', faces: dict[str, str] | None = None, windows: dict[str, tuple] | None = None, uvo=None,
            vcol: Callable[[np.ndarray, np.ndarray], np.ndarray] | None = None, cull=True, crevice=1.0, blink=None) -> 'Kit':
        """Add a shape to a material slot.

        at / rot   position (m) and rotation (degrees, yaw·pitch·roll) in the current frame
        color      '#hex' (sRGB), linear triple, or k.accent(); multiplies the material's texture
                   (white 'brass' = satin brass, white 'oak' = natural oak; plain slots are white by themselves)
        grain      'x'|'y'|'z': local axis the texture's u (wood figure, brushing, weave) follows;
                   default = longest side
        uv         'auto' (shape's own metric UVs, else box; small parts in plain slots: 'seamless') ·
                   'box' · 'seamless' · 'fit' (0‥1 per side, for atlas slots) · 'keep'
        faces      other slots for some sides, e.g. {'px': 'ply', 'nx': 'ply'} or {'pz': 'atlas:book3'}
        windows    with 'fit': sub-window (u0, v0, u1, v1) of the rect for a side
        uvo        texture offset (u, v) in metres; default random, so no two boards share their figure
        vcol       f(positions, normals) → multiplier (n,) or (n,3) in template space
        blink      glow only: (rate Hz, phase 0‥1)
        """
        if len(geo.lt) == 0:
            return self
        atlas = slot.startswith('atlas:')
        col = lin(color)
        if slot == 'brass' and not col.accent:  # the slot shares the brushed-metal set: its hue comes from here
            if np.allclose(col.rgb, lin(C.brass).rgb):  # asked for by its palette name: same thing as white
                col = lin('#ffffff')
            col = col.mul(1.06, 0.81, 0.41)  # × the set's albedo of 0.8 = satin brass (0.85, 0.65, 0.33)
        N = geo.corner_normals()
        T = geo.triangulate()
        P = geo.v[geo.lv]
        fn, _ = geo.face_normals()
        code_f = _axis_code(fn)
        code = np.repeat(code_f, geo.lt)
        if uv == 'auto':
            uv = 'keep' if (geo.uv is not None and grain is None) else ('fit' if atlas else 'box')
        if uv == 'keep' and geo.uv is not None and slot in ISOTROPIC and not atlas:
            uv = 'seamless'
        if uv == 'box' and grain is None and not faces and (slot in ISOTROPIC and geo.size.max() < 0.3 or slot == 'metal' and geo.size.max() < 0.05):
            uv = 'seamless'
        if uv == 'keep' and geo.uv is None:
            uv = 'fit' if atlas else 'box'
        if slot == 'glow':
            U = np.tile(np.array(blink or (0.0, 0.0), float), (len(P), 1))
        elif uv == 'keep':
            U = geo.uv.copy()
        elif uv == 'seamless':
            U = np.stack([P[:, 0] + 0.61 * P[:, 2], P[:, 1] + 0.37 * P[:, 2]], axis=1)
        elif uv == 'fit':
            U = self._fit(P, code, windows)
        else:
            if grain is None:
                s = geo.size
                grain = 'xyz'[int(np.argmax(s))]
            U = self._boxuv(P, code, grain)
        if not atlas and slot != 'glow' and slot != 'leaf' and uv != 'fit':
            o = self.rng.uniform(0, 4, 2) if uvo is None else np.asarray(uvo, float)
            U = U + o
        R, t = self._stack[-1]
        M = R @ _rot_matrix(*rot)
        off = R @ np.asarray(at, float) + t
        P = P @ M.T + off
        N = N @ M.T
        ok = np.isfinite(P).all() and np.isfinite(N).all()
        if not ok:
            raise ValueError(f'non-finite geometry in slot {slot}')
        Cc = np.tile(np.array(col.rgb), (len(P), 1))
        if vcol is not None:
            m = np.asarray(vcol(P, N), float)
            Cc = Cc * (m[:, None] if m.ndim == 1 else m)

        groups: dict[str, np.ndarray] = {}
        if faces:
            tri_face = code[T[:, 0]]
            done = np.zeros(len(T), bool)
            for f, s in faces.items():
                m = tri_face == _FACES.index(f)
                done |= m
                if s is not None:
                    groups[s] = groups.get(s, np.zeros(len(T), bool)) | m
            groups[slot] = groups.get(slot, np.zeros(len(T), bool)) | ~done
        else:
            groups[slot] = np.ones(len(T), bool)
        for s, m in groups.items():
            if not m.any():
                continue
            self._check(s)
            tt = T[m]
            Us = U
            if s.startswith('atlas:') and uv not in ('fit', 'keep'):
                Us = self._fit(geo.v[geo.lv], code, windows)
            plain = s != slot and not (s.startswith('atlas:') and s == slot)
            cc = np.ones_like(Cc) if plain and s.startswith('atlas:') else Cc
            self.parts.append(Part(s, P, N, Us, cc, col.accent and not (plain and s.startswith('atlas:')), tt, cull and s not in ('leaf',), crevice))
        return self

    def _check(self, slot: str) -> None:
        if slot.startswith('atlas:'):
            name = slot[6:].split('@')[0]
            if name and atlas_rects() and name not in atlas_rects():
                raise ValueError(f'unknown atlas rect "{name}"')
        elif slot not in SLOTS:
            raise ValueError(f'unknown slot "{slot}" (docs/GRAPHICS.md §7)')

    @staticmethod
    def _boxuv(P, code, grain) -> np.ndarray:
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        ax = code >> 1
        g = 'xyz'.index(grain)
        U = np.empty((len(P), 2))
        # (u, v) per projection axis with u along the grain when it lies in the face
        for a, (ua, va) in enumerate((((2, 1)), ((0, 2)), ((0, 1)))):
            if g == va:
                ua, va = va, ua
            m = ax == a
            U[m, 0] = P[m, ua]
            U[m, 1] = P[m, va]
        return U

    @staticmethod
    def _fit(P, code, windows) -> np.ndarray:
        lo, hi = P.min(0), P.max(0)
        f = (P - lo) / np.maximum(hi - lo, 1e-9)
        U = np.empty((len(P), 2))
        m = {0: (1 - f[:, 2], f[:, 1]), 1: (f[:, 2], f[:, 1]), 2: (f[:, 0], 1 - f[:, 2]), 3: (f[:, 0], f[:, 2]), 4: (f[:, 0], f[:, 1]), 5: (1 - f[:, 0], f[:, 1])}
        for c, (u, v) in m.items():
            s = code == c
            U[s, 0], U[s, 1] = u[s], v[s]
            w = (windows or {}).get(_FACES[c])
            if w:
                U[s, 0] = w[0] + U[s, 0] * (w[2] - w[0])
                U[s, 1] = w[1] + U[s, 1] * (w[3] - w[1])
        return U

    def decal(self, rect: str, w: float, h: float, at=(0, 0, 0), rot=(0, 0, 0), color: Col = WHITE, crop=True, label: str | None = None, lift=0.0004) -> 'Kit':
        """Printed / screen atlas rectangle facing +Z, lifted off the surface. `crop` keeps the print's
        aspect. `label` ('screen' | 'exit' | 'caption') lets a level's `label` text replace it at runtime;
        rect '' means the decal only exists when there is a label."""
        g = plane(w, h)
        if crop and rect:
            a, want = rect_aspect(rect), w / h
            u, v = (1.0, a / want) if want > a else (want / a, 1.0)
            g = g._like(uv=(g.uv - 0.5) * np.array([u, v]) + 0.5)
        return self.add('atlas:' + rect + (f'@{label}' if label else ''), g.move(z=lift), at, rot, color, uv='keep', cull=False, crevice=0)

    # ── finishing ────────────────────────────────────────────────────────────
    def bounds(self):
        P = np.concatenate([p.P[p.T.ravel()] for p in self.parts])
        return P.min(0), P.max(0)

    @property
    def tris(self) -> int:
        return sum(len(p.T) for p in self.parts)

    def _bvh(self):
        vs, ts, own, o = [], [], [], 0
        for pi, p in enumerate(self.parts):
            if p.slot.split(':')[0] in SEE_THROUGH:
                continue
            u, inv = np.unique(p.T, return_inverse=True)
            vs.append(p.P[u])
            ts.append(inv.reshape(-1, 3) + o)
            own.append(np.stack([np.full(len(p.T), pi), np.arange(len(p.T))], 1))
            o += len(u)
        if not vs:
            return None
        self._owner = np.concatenate(own)  # BVH triangle → (part, triangle)
        return BVHTree.FromPolygons(np.concatenate(vs).tolist(), np.concatenate(ts).tolist(), all_triangles=True)

    def _seen_from_outside(self, bvh, eyes=140, rays=2600) -> list[np.ndarray]:
        """Per part: the triangles that viewers around the model hit first. Back faces are not drawn, so rays pass them."""
        seen = [np.zeros(len(p.T), bool) for p in self.parts]
        rng = np.random.default_rng(90210)
        size = np.array([self.w, self.h, self.d])
        R = float(np.linalg.norm(size))
        for i in range(eyes):
            u = rng.normal(size=3)
            u[1] = (abs(u[1]) if not self.hangs or i % 2 else -abs(u[1])) if i % 4 else 0.0
            eye = u / np.linalg.norm(u) * (R / 2 + (0.15 + 0.35 * (i % 5)) * max(R, 0.4))
            if not self.hangs:
                eye[1] = max(eye[1], self.y0 + 0.03)
            D = rng.uniform(-0.5, 0.5, (rays, 3)) * size - eye
            D /= np.linalg.norm(D, axis=1)[:, None]
            for dr in D.tolist():
                at, dv = Vector(eye), Vector(dr)
                for _ in range(6):
                    loc, nrm, idx, _d = bvh.ray_cast(at, dv)
                    if idx is None:
                        break
                    if nrm.dot(dv) < 0:
                        a, b = self._owner[idx]
                        seen[a][b] = True
                        break
                    at = loc + dv * 2e-4
        return seen

    def _cull_hidden(self, bvh, rays=40) -> int:
        """Drop triangles nobody can see. A triangle stays when a viewer outside hits it, or when any of its sample
        points (every ~3.5 cm, right up to the edges) sees out of the model: thin slits count."""
        lo, hi = self.bounds()
        lo, hi = lo - 1e-3, hi + 1e-3
        floor = self.y0 - (4.0 if self.hangs else 0.0)
        dirs = _hemisphere(rays)
        turns = [(math.cos(2.399963 * j), math.sin(2.399963 * j)) for j in range(64)]
        seen = self._seen_from_outside(bvh)
        removed = 0
        for pi, p in enumerate(self.parts):
            if not p.cull:
                continue
            tri = p.P[p.T]
            fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
            area = np.linalg.norm(fn, axis=1) / 2
            keep = area > 1e-12
            fn = fn / np.maximum(area * 2, 1e-20)[:, None]
            cen = tri.mean(1)
            for i in np.nonzero(keep & ~seen[pi])[0]:
                n = fn[i]
                a = np.array([1.0, 0, 0]) if abs(n[0]) < 0.8 else np.array([0, 1.0, 0])
                tx = np.cross(n, a)
                tx /= np.linalg.norm(tx)
                ty = np.cross(n, tx)
                e = tri[i]
                pts = [cen[i]] + [cen[i] * 0.12 + e[k] * 0.88 for k in range(3)] + [cen[i] * 0.2 + (e[k] + e[(k + 1) % 3]) * 0.4 for k in range(3)]
                m = min(9, math.ceil(max(np.linalg.norm(e[k] - e[k - 1]) for k in range(3)) / 0.035))
                if m > 2:
                    pts += [cen[i] * 0.03 + 0.97 * (e[0] * x + e[1] * y + e[2] * (m - x - y)) / m for x in range(m + 1) for y in range(m + 1 - x)]
                vis = False
                for j, q in enumerate(pts):
                    q = q + n * 2e-4
                    if q[1] < floor + 1e-4 and n[1] < -0.5:
                        continue
                    c, s = turns[j % 64]
                    for dvec in dirs @ np.array([tx * c + ty * s, ty * c - tx * s, n]):
                        if dvec[1] < -1e-6:  # must leave the footprint before reaching the floor
                            t = (q[1] - floor) / -dvec[1]
                            ex, ez = q[0] + dvec[0] * t, q[2] + dvec[2] * t
                            if lo[0] < ex < hi[0] and lo[2] < ez < hi[2]:
                                continue
                        if bvh.ray_cast(Vector(q), Vector(dvec))[0] is None:
                            vis = True
                            break
                    if vis:
                        break
                keep[i] = vis
            removed += int((~keep).sum())
            p.T = p.T[keep]
        self.parts = [p for p in self.parts if len(p.T)]
        return removed

    def tuck(self, *slots: str, soft=0.2, margin=0.001) -> 'Kit':
        """Pull what sticks out of the box back in (leaf tips, cables, tassels). Per side, the outer `soft` share of
        the half box is compressed just enough; whatever already fits stays untouched. Call it last."""
        half = np.array([self.w, self.h, self.d]) / 2 - margin
        ps = [p for p in self.parts if p.slot in slots]
        for ax in range(3):
            for sg in (1.0, -1.0):
                far = max((float((p.P[:, ax] * sg).max()) for p in ps if len(p.P)), default=0.0)
                k0 = half[ax] * (1 - soft)
                if far <= half[ax]:
                    continue
                f = (half[ax] - k0) / (far - k0)
                for p in ps:
                    a = p.P[:, ax] * sg
                    p.P[:, ax] = np.where(a > k0, k0 + (a - k0) * f, a) * sg
        return self

    def finish(self, cull=True, crevice=True, radius=0.03, strength=0.42) -> list[Buffers]:
        """Final per-slot buffers (sorted by slot name, deterministic vertex order)."""
        lo, hi = self.bounds()
        half = np.array([self.w, self.h, self.d]) / 2
        over = np.array([hi - half, -half - lo])
        allow = np.array(self.overflow).reshape(3, 2).T
        if (over > allow + 0.002).any():
            self.notes.append(f'exceeds the box by +{np.round(over[0], 3).tolist()} -{np.round(over[1], 3).tolist()} m')
        under = (allow * 0 - over).max()
        if under > self.gap:
            self.notes.append(f'does not fill the box: gap up to {under:.3f} m (+{np.round(-over[0], 3).tolist()} -{np.round(-over[1], 3).tolist()})')
        self.lo, self.hi = lo, hi
        bvh = self._bvh()
        n0 = self.tris
        self.culled = self._cull_hidden(bvh) if cull and bvh else 0
        by: dict[str, list[Part]] = {}
        for p in self.parts:
            by.setdefault(p.slot, []).append(p)
        out = []
        dirs = _hemisphere(18)
        for slot in sorted(by):
            groups = []
            for acc in (True, False):
                ps = [p for p in by[slot] if p.accent == acc]
                if not ps:
                    continue
                Ps, Ns, Us, Cs, Ks, Is, o = [], [], [], [], [], [], 0
                for p in ps:
                    c = p.T.ravel()
                    # edge scale per corner: long flat triangles must not smear a dark corner
                    tri = p.P[p.T]
                    el = np.linalg.norm(tri - tri[:, [1, 2, 0]], axis=2).max(1)
                    Ps.append(p.P[c]); Ns.append(p.N[c]); Us.append(p.U[c]); Cs.append(p.C[c])
                    Ks.append(np.repeat(np.clip(radius * 3 / np.maximum(el, 1e-6), 0, 1), 3) * p.crevice)
                    Is.append(np.arange(len(c)) + o)
                    o += len(c)
                groups.append([np.concatenate(a) for a in (Ps, Ns, Us, Cs, Ks, Is)])
            vp, vn, vu, vc, vk, vi, acc_n, base = [], [], [], [], [], [], 0, 0
            for gi, (P, N, U, Cc, K, _) in enumerate(groups):
                key = np.concatenate([np.round(P * 2e4), np.round(N * 400), np.round(U * 1e4), np.round(Cc * 2000)], axis=1).astype(np.int64)
                _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
                inv = inv.ravel()
                # keep first-seen order (coherent, deterministic)
                order = np.argsort(first, kind='stable')
                rank = np.empty_like(order)
                rank[order] = np.arange(len(order))
                sel = first[order]
                idx = rank[inv]
                P2, N2, U2, C2 = P[sel], N[sel], U[sel], Cc[sel]
                K2 = np.ones(len(sel))
                k = np.zeros(len(sel))
                cnt = np.zeros(len(sel))
                np.add.at(k, idx, K)
                np.add.at(cnt, idx, 1)
                k /= np.maximum(cnt, 1)
                if crevice and bvh and slot.split(':')[0] not in SEE_THROUGH and self.crevice > 0:
                    occ = np.zeros(len(sel))
                    for i in np.nonzero(k > 0.05)[0]:
                        n = N2[i]
                        a = np.array([1.0, 0, 0]) if abs(n[0]) < 0.8 else np.array([0, 1.0, 0])
                        tx = np.cross(n, a)
                        tx /= max(1e-9, np.linalg.norm(tx))
                        D = dirs @ np.array([tx, np.cross(n, tx), n])
                        q = Vector(P2[i] + n * 6e-4)
                        s = 0.0
                        for dvec in D:
                            hit = bvh.ray_cast(q, Vector(dvec), radius)
                            if hit[0] is not None:
                                s += 1 - hit[3] / radius
                        occ[i] = s / len(D)
                    K2 = 1 - np.clip(occ * 1.6, 0, 1) * strength * self.crevice * k
                tri = idx.reshape(-1, 3)
                good = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
                tri = tri[good]
                vp.append(P2); vn.append(N2); vu.append(U2); vc.append(C2); vk.append(K2); vi.append(tri + base)
                base += len(sel)
                if gi == 0 and any(p.accent for p in by[slot]):
                    acc_n = len(sel)
            out.append(Buffers(slot, np.concatenate(vp).astype(np.float32), np.concatenate(vn).astype(np.float32), np.concatenate(vu).astype(np.float32), np.concatenate(vc).astype(np.float32), np.concatenate(vk).astype(np.float32), np.concatenate(vi).astype(np.uint32), acc_n))
        self.stats = dict(tris=sum(len(b.index) for b in out), verts=sum(len(b.position) for b in out), culled=self.culled, authored=n0)
        return out


def _hemisphere(n: int) -> np.ndarray:
    """Cosine-weighted directions around +Z (deterministic spiral, starts at the pole)."""
    i = np.arange(n) + 0.5
    r = np.sqrt(i / n)
    a = i * 2.399963229728653
    return np.stack([r * np.cos(a), r * np.sin(a), np.sqrt(np.maximum(0, 1 - r * r))], axis=1)
