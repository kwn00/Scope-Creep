#!/usr/bin/env python
"""Template builder (worker of scripts/gfx/decor.mjs).

    python build.py jobs.json        jobs = [{kind, variant, size:[w,h,d], detail, seed, out}]
    python build.py --list           registered kinds (JSON)

For every job writes <out>.json (header) + <out>.bin (little endian). One line of JSON per job on stdout.
"""
from __future__ import annotations

import json
import os
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
import numpy as np  # noqa: E402

from kit import Kit, load_kinds  # noqa: E402
from kit.registry import ERRORS, KINDS, KIT_VERSION  # noqa: E402


def reset() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.edit.use_global_undo = False


def build(kind: str, size=(1.0, 1.0, 1.0), variant=0, detail=2, seed=1):
    """Build one template. Returns (kit, [Buffers per slot])."""
    if not KINDS:
        load_kinds()
    kd = KINDS[kind]
    k = Kit(*map(float, size), variant=variant, detail=detail, seed=seed)
    k.crevice = kd.crevice
    k.hangs = kd.hangs
    kd.fn(k)
    bufs = k.finish(cull=kd.cull)
    budget = getattr(k, 'budget', kd.budget)
    if k.stats['tris'] > budget:
        k.notes.append(f"over budget: {k.stats['tris']} > {budget} triangles")
    return k, bufs


def write(path: str, k: Kit, bufs, meta: dict) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    blob, off, parts = [], 0, []
    for b in bufs:
        e = dict(slot=b.slot, vertices=len(b.position), indices=int(b.index.size), accent=b.accent, offset=off)
        for a in (b.position, b.normal, b.uv, b.color, b.crevice, b.index):
            d = a.tobytes()
            blob.append(d)
            off += len(d)
        parts.append(e)
    head = dict(meta, accent=list(k.accent_default.rgb), parts=parts, stats=k.stats, notes=k.notes, bounds=[k.lo.tolist(), k.hi.tolist()])
    for p, data, mode in ((path + '.bin', b''.join(blob), 'wb'), (path + '.json', json.dumps(head), 'w')):
        tmp = f'{p}.{os.getpid()}'
        with open(tmp, mode) as f:
            f.write(data)
        os.replace(tmp, p)


def main() -> None:
    load_kinds()
    if '--list' in sys.argv:
        print(json.dumps(dict(version=KIT_VERSION, errors=ERRORS, kinds={n: dict(file=d.file, rev=d.rev, budget=d.budget) for n, d in KINDS.items()})))
        return
    jobs = json.load(open(sys.argv[1]))
    reset()
    for i, j in enumerate(jobs):
        t = time.time()
        res = dict(key=j.get('key'), out=j['out'])
        try:
            if i % 40 == 39:
                reset()
            k, bufs = build(j['kind'], j['size'], j['variant'], j.get('detail', 2), j.get('seed', 1))
            write(j['out'], k, bufs, dict(key=j.get('key'), kind=j['kind'], variant=j['variant'], size=j['size']))
            res.update(ok=True, ms=round((time.time() - t) * 1000), notes=k.notes, **k.stats)
        except Exception:
            res.update(ok=False, error=traceback.format_exc())
        print(json.dumps(res), flush=True)


if __name__ == '__main__':
    main()
