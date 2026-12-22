"""Back-face audit of built templates: the engine draws front faces only, so a part modelled inside out is a hole.

    python tools/blender/backfaces.py [kind …] [--worst 20]        every template in node_modules/.cache/decor/tpl

Casts rays from all sides (from below too for things that hang) and reports how many first hits per 10,000 are back faces of
slots that are drawn one-sided. More than ~20 deserves a look: the slot and the colour of the culprits are printed.
"""
import json, math, os, sys
from pathlib import Path
import bpy  # noqa: F401  (brings mathutils)
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit.registry import KINDS, load_kinds  # noqa: E402

TWO = {'glow', 'leaf', 'mesh', 'perf', 'clear', 'frost', 'rug'}
SKIP = {'clear', 'frost'}
TPL = Path(__file__).resolve().parents[2] / 'node_modules/.cache/decor/tpl'


def audit(base: Path, W=110):
    head = json.loads(Path(str(base) + '.json').read_text())
    raw = Path(str(base) + '.bin').read_bytes()
    P, S, C, slots = [], [], [], []
    for p in head['parts']:
        slot = p['slot'].split(':')[0]
        if slot in SKIP:
            continue
        n, o = p['vertices'], p['offset']
        pos = np.frombuffer(raw, np.float32, n * 3, o).reshape(-1, 3)
        col = np.frombuffer(raw, np.float32, n * 3, o + n * 32).reshape(-1, 3)
        ix = np.frombuffer(raw, np.uint32, p['indices'], o + n * 48).astype(int)
        P.append(pos[ix]); C.append(col[ix[::3]]); S.append(np.full(len(ix) // 3, len(slots))); slots.append(slot)
    P, S, C = np.concatenate(P), np.concatenate(S), np.concatenate(C)
    T = P.reshape(-1, 3, 3).astype(float)
    N = np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    bvh = BVHTree.FromPolygons(P.tolist(), np.arange(len(P)).reshape(-1, 3).tolist(), all_triangles=True)
    two = np.array([s in TWO for s in slots])
    lo, hi = np.array(head['bounds'])
    mid, R = (lo + hi) / 2, np.linalg.norm(hi - lo) / 2
    kd = KINDS.get(head['kind'] if 'kind' in head else head['key'].split('|')[0])
    pitches = (-35, 5, 35) if kd and kd.hangs else (4, 20, 55)
    hits = bad = 0
    who = {}
    for yaw in range(0, 360, 45):
        for pit in pitches:
            y, q = math.radians(yaw + 7), math.radians(pit)
            d = np.array([math.sin(y) * math.cos(q), math.sin(q), math.cos(y) * math.cos(q)])
            r = np.cross([0, 1, 0], d); r /= np.linalg.norm(r)
            u = np.cross(d, r)
            g = (np.arange(W) + 0.5) / W * 2 - 1
            for a in g:
                for b in g:
                    o = mid + (r * a + u * b) * R + d * R * 3
                    i = bvh.ray_cast(Vector(o), Vector(-d))[2]
                    if i is None:
                        continue
                    hits += 1
                    if N[i] @ d < -0.02 and not two[S[i]]:
                        bad += 1
                        k = (slots[S[i]], tuple(round(float(x), 2) for x in C[i]))
                        who[k] = who.get(k, 0) + 1
    return head['key'], 1e4 * bad / max(1, hits), sorted(who.items(), key=lambda x: -x[1])[:4]


if __name__ == '__main__':
    load_kinds()
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    n = int(sys.argv[sys.argv.index('--worst') + 1]) if '--worst' in sys.argv else 0
    args = [a for a in args if a != str(n)]
    newest = {}
    for f in TPL.glob('*.json'):
        k = f.name.rsplit('-', 1)[0]
        if args and k not in args:
            continue
        key = json.loads(f.read_text())['key']
        if key not in newest or f.stat().st_mtime > newest[key].stat().st_mtime:
            newest[key] = f
    out = []
    for f in newest.values():
        r = audit(f.with_suffix(''))
        out.append(r)
        if not n and r[1] > 20:
            print(f'{r[0]}: {r[1]:.0f} per 10,000  {r[2]}', flush=True)
    out.sort(key=lambda r: -r[1])
    for r in out[:n]:
        print(f'{r[0]}: {r[1]:.0f} per 10,000  {r[2]}', flush=True)
    print(f'{len(out)} templates, {sum(r[1] > 20 for r in out)} above 20')
