"""PNG → KTX2 for the hero props: correct mip chains (linear light albedo, renormalised normals, roughness
that absorbs the normal variance lost in minification), then the ktxenc encoder of tools/textures/ktxenc.

    python encode.py <raw dir> <out dir> <ktxenc> <tmp dir> <name.map> [<name.map> …]      e.g. crate.albedo detail-kraft
"""
import os
import struct
import subprocess
import sys

import cv2
import numpy as np

cv2.setNumThreads(2)

# name[.map] → (size, format, options). `None` keeps the painted size.
DEFAULT = {
    'albedo': (2048, 'etc1s', dict(q=170, effort=2, srgb=1)),
    'orm': (1024, 'etc1s', dict(q=170, effort=2)),
    'normal': (1024, 'uastc', dict(effort=1, rdo=4.0)),
    'detail': (512, 'etc1s', dict(q=255, effort=2, alpha=1)),       # subtle finishes: seen at 5-40 % strength
}
_GRAIN = (512, 'uastc', dict(effort=2, rdo=4.0, alpha=1))           # the two that carry a 10 m prop at arm's length
_SMALL = (1024, 'etc1s', dict(q=220, effort=2, srgb=1))
OVERRIDE = {
    'detail-kraft': _GRAIN,
    'detail-wood': _GRAIN,
    'crate.albedo': (2048, 'etc1s', dict(q=200, effort=2, srgb=1)),
    # even colour: the die's numerals are vertex paint, the binder's print is runtime ink
    **{f'{k}.albedo': _SMALL for k in ('die', 'binder')},
    # Tiling maps of the elements: a texel of 1 mm is enough. Nobody comes closer than 1.5 m to a plate on the floor, nor reads a sign
    # from less than a metre. (etc1s is a ninth of the size for the paper, but turns its soft folds into blotches in raking light.)
    'crumple.normal': (512, 'uastc', dict(effort=1, rdo=4.0)),
    'tread.normal': (512, 'uastc', dict(effort=1, rdo=4.0)),
    'tread.orm': (512, 'etc1s', dict(q=170, effort=2)),
    **{f'{k}.orm': (512, 'etc1s', dict(q=220, effort=2)) for k in ('die', 'ball', 'binder', 'cone', 'duck')},
}


def to_lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def to_srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def half(a):
    h, w = a.shape[:2]
    return cv2.resize(a, (max(1, w // 2), max(1, h // 2)), interpolation=cv2.INTER_AREA)


def load(p):
    a = cv2.imread(p, cv2.IMREAD_UNCHANGED)
    if a is None:
        raise SystemExit(f'cannot read {p}')
    a = a[..., [2, 1, 0, 3]] if a.shape[2] == 4 else a[..., ::-1]
    return a.astype(np.float32) / 255


def q8(a):
    return np.clip(np.rint(a * 255), 0, 255).astype(np.uint8)


def chain(kind, a, normal=None):
    """List of uint8 RGBA levels, largest first."""
    out = []
    if kind == 'albedo':
        lin = to_lin(a[..., :3]).astype(np.float32)
        while True:
            out.append(q8(to_srgb(lin)))
            if max(lin.shape[:2]) == 1:
                break
            lin = half(lin)
    elif kind == 'normal':
        n = a[..., :3] * 2 - 1
        while True:
            u = n / np.maximum(1e-6, np.linalg.norm(n, axis=-1, keepdims=True))
            out.append(q8(u * 0.5 + 0.5))
            if max(n.shape[:2]) == 1:
                break
            n = half(n)
    elif kind == 'orm':
        # average normal length per level → extra roughness (Toksvig)
        n = None if normal is None else normal[..., :3] * 2 - 1
        while n is not None and n.shape[0] > a.shape[0]:
            n = half(n)
        o = a[..., :3].copy()
        while True:
            lv = o.copy()
            if n is not None:
                ln = np.clip(np.linalg.norm(n, axis=-1), 0.05, 1)
                var = np.clip((1 - ln) / ln, 0, 0.35)
                al = np.clip(o[..., 1], 0.02, 1) ** 2
                lv[..., 1] = np.clip(np.sqrt(np.sqrt(al * al + var)), 0, 1)
            out.append(q8(lv))
            if max(o.shape[:2]) == 1:
                break
            o = half(o)
            if n is not None:
                n = half(n)
    else:  # detail: signed data around 0.5
        while True:
            out.append(q8(a))
            if max(a.shape[:2]) == 1:
                break
            a = half(a)
    return out


def write_mips(path, levels):
    with open(path, 'wb') as f:
        f.write(b'MIPS' + struct.pack('<I', len(levels)))
        for lv in levels:
            if lv.shape[2] == 3:
                lv = np.concatenate([lv, np.full(lv.shape[:2] + (1,), 255, np.uint8)], -1)
            f.write(struct.pack('<II', lv.shape[1], lv.shape[0]) + lv.tobytes())


def main():
    raw, out, enc, tmp = sys.argv[1:5]
    os.makedirs(out, exist_ok=True)
    os.makedirs(tmp, exist_ok=True)
    for name in sys.argv[5:]:
        kind = 'detail' if name.startswith('detail-') else name.rsplit('.', 1)[1]
        size, fmt, opt = OVERRIDE.get(name, DEFAULT[kind])
        a = load(f'{raw}/{name}.png')
        nrm = None
        if kind == 'orm' and os.path.exists(f'{raw}/{name[:-4]}.normal.png'):
            nrm = load(f'{raw}/{name[:-4]}.normal.png')
        lv = chain(kind, a, nrm)
        while size and max(lv[0].shape[:2]) > size:
            lv = lv[1:]
        mp = f'{tmp}/{name}.mips'
        write_mips(mp, lv)
        dst = f'{out}/{name}.ktx2'
        subprocess.run([enc, 'enc', mp, dst, fmt, 'threads=2'] + [f'{k}={v}' for k, v in opt.items()], check=True, stdout=subprocess.DEVNULL)
        os.remove(mp)
        print(f'{name}: {lv[0].shape[1]}² {fmt} {os.path.getsize(dst) / 1024:.0f} KB', flush=True)


if __name__ == '__main__':
    main()
