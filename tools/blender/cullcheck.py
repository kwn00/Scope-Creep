"""Independent test of the hidden-face removal: how many view rays first hit a triangle that was culled (= a hole)?

    python tools/blender/cullcheck.py sofa:1:2.2:0.91:0.85 [kind:variant:w:h:d …]
"""
import sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import numpy as np, bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from kit.registry import KINDS, load_kinds
from kit import Kit
from kit.core import SEE_THROUGH, _hemisphere
load_kinds()
for spec in sys.argv[1:]:
    kind, v, w, h, d = spec.split(':')
    kd = KINDS[kind]
    k = Kit(float(w), float(h), float(d), int(v), 2, 1); kd.fn(k)
    parts = list(k.parts)
    full = [(p.P[p.T], p.slot.split(':')[0] in SEE_THROUGH) for p in parts]
    before = {id(p): p.T.copy() for p in parts}
    bvh = k._bvh(); t = time.time(); n = k._cull_hidden(bvh); dt = time.time() - t
    kept = []
    for p in parts:
        T0 = before[id(p)]
        s = {tuple(r) for r in p.T.tolist()} if any(q is p for q in k.parts) else set()
        kept.append(np.array([tuple(r) in s for r in T0.tolist()]))
    V, K = [], []
    for (tri, see), kk in zip(full, kept):
        if see: continue
        V.append(tri); K.append(kk)
    V = np.concatenate(V); K = np.concatenate(K)
    B = BVHTree.FromPolygons(V.reshape(-1, 3).tolist(), np.arange(len(V) * 3).reshape(-1, 3).tolist(), all_triangles=True)
    rng = np.random.default_rng(5); R = np.linalg.norm([k.w, k.h, k.d]); bad = hit = 0; badset = {}
    for i in range(40):
        u = rng.normal(size=3); u /= np.linalg.norm(u); u[1] = abs(u[1]) * (1 if i % 5 else -0.0)
        eye = u / np.linalg.norm(u) * R * rng.uniform(0.8, 1.8)
        if eye[1] < k.y0 + 0.05: eye[1] = k.y0 + 0.05
        for _ in range(2500):
            tgt = (rng.uniform(-0.5, 0.5, 3)) * [k.w, k.h, k.d]
            dr = tgt - eye; dr /= np.linalg.norm(dr)
            loc, nn, idx, dist = B.ray_cast(Vector(eye), Vector(dr))
            if idx is None: continue
            fn = np.cross(V[idx][1] - V[idx][0], V[idx][2] - V[idx][0])
            if fn @ dr >= 0: continue  # a back face: not drawn either way
            hit += 1
            if not K[idx]: bad += 1; badset[idx] = badset.get(idx, 0) + 1
    print(f'{spec}: {len(K)} tris, culled {n} in {dt:.1f} s, wrong first hits {bad}/{hit} = {1000 * bad / hit:.2f} permille on {len(badset)} triangles', flush=True)
