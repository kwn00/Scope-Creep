"""Story pieces: sculpture, mobile, cardCatalog, libraryLadder, globe, typewriter, trophyCase, podium, infoTotem,
fountain, mannequin, filmLight, scaffold.

Organic forms (hand, torso, lay figure) are signed-distance fields turned into meshes by `_iso`: numpy only,
deterministic, with normals taken from the field, so that few triangles still shade like polished stone.

Which variant for which floor (docs/ART_BIBLE.md §4); `color` = what def.color repaints:

    kind           variants                                                              color              levels
    sculpture      0 bronze perspective cubes                                            -                  109 106 101
                   1 bent steel ribbon                                                   outside of plate   101 110 108
                   2 marble hand with a tiny brass carton                                -                  106 110 109
                   3 giant paper clip on terrazzo                                        the clip           101 102 108
                   4 receding stone doorways                                             last doorway       110 105 106
    mobile         0 balanced steel blades                                               largest blade      101 102
                   1 brass hoops with stone and glazed balls                             one ball           109 106 101 (CEO)
                   2 brand mark with the ten grabbable props as they look in play (made
                     to be huge: 8 x 6 x 8 m; its front faces +Z)                        one hoop           110
                   3 flock of paper darts                                                every third dart   105 108 102
                   4 coloured arcs that close into rings from 2.3 x width in front       a quarter of them  108
    cardCatalog    0 oak on a stand · 1 walnut, cornice · 2 1950s steel · 3 studio ply   steel / fronts     105 · 105 109 · 105 107 103 · 108
    libraryLadder  0 oak, brass · 1 black steel, walnut · 2 painted, chrome              painted wood       105 · 109 102 · 103 105
    globe          0 antique · 1 black and brass · 2 school globe                        the sea (2)        105 101 · 109 106 · 105 103 108
    typewriter     0 1930s glass keys · 1 1960s portable · 2 1970s electric              shell (1, 2)       105 · 101 108 · 103 107
    trophyCase     0 walnut, velvet · 1 black vitrine · 2 oak, cork                      back / cloth       101 109 · 106 110 · 102 105
    podium         0 walnut · 1 acrylic · 2 press lectern                                inlay / body       109 101 · 109 110 · 106 110
    infoTotem      0 light box · 1 letterboard · 2 finger post · 3 enamel, bulkhead      spine / felt / arrow / enamel   101 110 106 · 105 109 · 108 102 · 104 103 107
    fountain       0 fluted basin, lobed bowl, office tap · 1 black marble steps · 2 tiled octagon            glaze (2)          110 101 · 109 106 110 · 101 102
    mannequin      0 tailor's form · 1 shop-window figure · 2 wooden lay figure          linen / lacquer / joints        108 · 106 107 110 · 108
    filmLight      0 fresnel, barn doors · 1 1950s drum · 2 LED panel                    knobs / lacquer    108 106 · 106 108 · 108 110
    scaffold       0 tube and boards · 1 frame tower on castors · 2 tube and sheeting    frames / sheeting      104 110 · 102 108 · 110 102
    monitor        20 beige terminal · 21 round 1971 set · 22 till with receipt          case / shell / reader           105 107 104 · 103 · 102 101
    counter        20 bank counter (grille when h > 1.35) · 21 tiled coffee bar · 22 municipal counter (glass when h > 1.3)     109 · 102 101 · 105 107
"""
from __future__ import annotations

import functools
import math
import zlib

import numpy as np

from kit import *

from . import storage as _storage, tech as _tech
from . import _lettering as _let
from ._lettering import width as text_width

_V = lambda *a: np.array(a, float)


def _smooth(h, seg):
    """Corner segments a letter of cap height `h` needs before its rounding reads as a curve from 40 cm."""
    return max(seg, 1 + (h >= 0.0055) + (h >= 0.014) + (h >= 0.026) + 2 * (h >= 0.05) + 2 * (h >= 0.12))


def lettering(s: str, h: float, weight=0.17, track=0.2, seg=3, *a, **kw) -> Geo:
    return _let.lettering(s, h, weight, track, _smooth(h, seg), *a, **kw)


def text(k: Kit, s: str, h: float, at=(0, 0, 0), rot=(0, 0, 0), color='#000000', *, weight=0.17, track=0.2, wide=1.0, fit=None, seg=1, **kw) -> None:
    if fit:
        h = min(h, h * fit / max(1e-6, text_width(s, h, weight, track, wide)))
    _let.text(k, s, h, at, rot, color, weight=weight, track=track, wide=wide, seg=_smooth(h, seg), **kw)


text_round = _let.text_round


# ═════════════════════════════ implicit surfaces ═════════════════════════════

def _smin(a, b, k):
    """Polynomial smooth union: k = width of the blend in metres."""
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def _smax(a, b, k):
    return -_smin(-a, -b, k)


def _cone(p, a, b, ra, rb):
    """Distance to a capsule whose radius runs from ra to rb."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    ba = b - a
    t = np.clip((p - a) @ ba / max(ba @ ba, 1e-12), 0, 1)
    return np.linalg.norm(p - a - t[:, None] * ba, axis=1) - (ra + (rb - ra) * t)


def _ell(p, c, r, m=None):
    """Ellipsoid (first-order distance); m = 3×3 matrix whose columns are its axes."""
    q = p - np.asarray(c, float)
    if m is not None:
        q = q @ np.asarray(m)
    r = np.asarray(r, float)
    k0 = np.linalg.norm(q / r, axis=1)
    k1 = np.linalg.norm(q / (r * r), axis=1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def _boxd(p, c, half, r=0.0, m=None):
    q = p - np.asarray(c, float)
    if m is not None:
        q = q @ np.asarray(m)
    q = np.abs(q) - (np.asarray(half, float) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - r


def _grad(fn, p, e):
    g = np.empty_like(p)
    for a in range(3):
        d = np.zeros(3)
        d[a] = e
        g[:, a] = fn(p + d) - fn(p - d)
    return g / (2 * e)


def _iso(fn, lo, hi, step, tris=None, polish=3) -> Geo:
    """Zero set of fn(points) as a mesh (surface nets), pulled onto the surface, decimated to `tris`, with field normals."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    n = np.maximum(2, np.ceil((hi - lo) / step).astype(int) + 1)
    B = 4  # evaluate only blocks the surface can pass through
    nb = (n + B - 1) // B
    idx = np.stack(np.meshgrid(*[np.arange(m) for m in nb], indexing='ij'), -1).reshape(-1, 3)
    dc = fn(lo + (idx * B + (B - 1) / 2) * step)
    D = np.repeat(np.repeat(np.repeat(dc.reshape(nb), B, 0), B, 1), B, 2)
    near = idx[np.abs(dc) < step * B * 1.9]
    o = np.stack(np.meshgrid(*[np.arange(B)] * 3, indexing='ij'), -1).reshape(-1, 3)
    for i in range(0, len(near), 2048):
        q = (near[i:i + 2048, None] * B + o[None]).reshape(-1, 3)
        D[tuple(q.T)] = fn(lo + q * step)
    D = D[:n[0], :n[1], :n[2]]
    D[D == 0] = 1e-9
    S = D < 0
    cells = n - 1
    acc = np.zeros((*cells, 3))
    cnt = np.zeros(cells)
    quads = []
    E = np.eye(3, dtype=int)
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3
        sl0 = [slice(None)] * 3
        sl1 = [slice(None)] * 3
        sl0[a], sl1[a] = slice(0, -1), slice(1, None)
        s0, s1 = S[tuple(sl0)], S[tuple(sl1)]
        ijk = np.argwhere(s0 != s1)
        if not len(ijk):
            continue
        d0 = D[tuple(ijk.T)]
        d1 = D[tuple((ijk + E[a]).T)]
        pos = ijk.astype(float)
        pos[:, a] += d0 / (d0 - d1)
        for db in (0, 1):
            for dc in (0, 1):
                q = ijk - E[b] * db - E[c] * dc
                ok = ((q >= 0) & (q < cells)).all(1)
                np.add.at(acc, tuple(q[ok].T), pos[ok])
                np.add.at(cnt, tuple(q[ok].T), 1)
        ok = (ijk[:, b] > 0) & (ijk[:, c] > 0) & (ijk[:, b] < cells[b]) & (ijk[:, c] < cells[c])
        q = ijk[ok]
        ring = [q - E[b] - E[c], q - E[c], q, q - E[b]]
        f = np.stack([np.ravel_multi_index(tuple(r.T), cells) for r in ring], 1)
        out = s0[tuple(q.T)]  # inside → outside along +a
        f[~out] = f[~out][:, ::-1]
        quads.append(f)
    f = np.concatenate(quads)
    used, inv = np.unique(f, return_inverse=True)
    v = (acc.reshape(-1, 3)[used] / cnt.reshape(-1)[used][:, None]) * step + lo
    e = step * 0.35
    for _ in range(polish):
        g = _grad(fn, v, e)
        v = v - g * (fn(v) / np.maximum((g * g).sum(1), 0.04))[:, None]
    g = Geo(v, lt=np.full(len(f), 4), lv=inv.reshape(-1).astype(np.int32), sharp=80, soft=True)
    if tris and g.tris > tris:
        g = g.decimate(tris)
        for _ in range(2):
            gr = _grad(fn, g.v, e)
            g = g._like(g.v - gr * (fn(g.v) / np.maximum((gr * gr).sum(1), 0.04))[:, None])
    nn = _grad(fn, g.v, e)
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
    return g._like(nrm=nn[g.lv])


def _noise3(p, freq, seed=0, octaves=3):
    """Cheap smooth value noise (−1‥1), vectorised: sums of rotated sine products are enough for stone and terrain."""
    rng = np.random.default_rng(seed + 77)
    out = np.zeros(len(p))
    amp, tot = 1.0, 0.0
    for _ in range(octaves):
        s = np.zeros(len(p))
        for _k in range(5):
            u = rng.normal(size=3)
            w = rng.normal(size=3)
            u *= freq / np.linalg.norm(u) * rng.uniform(0.7, 1.3)
            w *= freq / np.linalg.norm(w) * rng.uniform(0.7, 1.3)
            s += np.sin(p @ u + rng.uniform(0, TAU)) * np.sin(p @ w + rng.uniform(0, TAU))
        out += amp * s / 5 * 1.6
        tot += amp
        amp *= 0.5
        freq *= 2.07
    return out / tot


# ═════════════════════════════ registration ═════════════════════════════

_BRASS = _V(1.06, 0.81, 0.41)  # what the kit multiplies into the slot


def _story(name: str, **kw):
    """@kind plus two finishing steps. Colours given to `brass` keep their lightness but little of their hue, because the slot
    is yellow already (a tan on top of it turns to orange). And decals that exist only when a level gives a label
    (`atlas:@caption`) count as air when the kit looks for hidden faces and crevices: without a label nothing is there."""
    def deco(fn):
        @kind(name, **kw)
        @functools.wraps(fn)
        def run(k: Kit) -> None:
            fn(k)
            if name in ('monitor', 'counter') and k.v < 20:
                return  # passed on untouched
            for p in k.parts:
                if p.slot == 'brass' and not p.accent:
                    c = p.C / _BRASS
                    g = c @ _V(0.35, 0.5, 0.15)
                    p.C = (c * 0.22 + g[:, None] * 0.78) * _BRASS
            opaque = k._bvh

            def _bvh():
                labels = [(p, p.slot) for p in k.parts if p.slot.startswith('atlas:@')]
                for p, _ in labels:
                    p.slot = 'glow'  # any see-through slot
                try:
                    return opaque()
                finally:
                    for p, slot in labels:
                        p.slot = slot
            k._bvh = _bvh
        return fn
    return deco


# ═════════════════════════════ shared details ═════════════════════════════

def _worn(k: Kit, slot, g: Geo, color, edge, at=(0, 0, 0), rot=(0, 0, 0), limit=0.18, **kw) -> None:
    """Add a bevelled shape with its rounded edges in another shade (rubbed-through bronze, chipped paint). Edges are the
    faces that are small compared with the biggest ones."""
    g = g._like(nrm=g.corner_normals())
    _, a = g.face_normals()
    e = np.sqrt(a) < math.sqrt(a.max()) * limit
    k.add(slot, g.keep_faces(~e), at, rot, color, **kw)
    if e.any():
        k.add(slot, g.keep_faces(e), at, rot, edge, **kw)


def _moulding(prof, path) -> Geo:
    """Sweep a (outward, up) profile along a horizontal path given clockwise seen from above (right, front, left, …)."""
    P = np.asarray(path, float)
    g = sweep(prof, P, up=(0, 1, 0))
    c = P.mean(0)
    if np.abs(g.v[:, [0, 2]] - c[[0, 2]]).max(0).sum() < np.abs(P[:, [0, 2]] - c[[0, 2]]).max(0).sum() + 1e-6:
        g = sweep([(-a, b) for a, b in prof][::-1], P, up=(0, 1, 0))
    return g


def _veins(k: Kit, w, h, seed, color, at=(0, 0, 0), rot=(0, 0, 0), n=7, slot='marble', lean=52.0, mirror=False, lift=0.0004, band=None) -> None:
    """The figure of a w × h slab of stone (XY plane), which the slot's own dark figure cannot give: broad cloudy bands (`band` =
    their colour), light veins along one direction, short cracks across it. Strips that taper, fork and stop at the edge.
    `mirror` = the other half of a book-matched pair."""
    rng = np.random.default_rng(seed)
    lay = {0: ([], [], []), 1: ([], [], [])}

    def run(p, a0, wd, L, layer=1, ragged=0.5, fork=0.7):
        v, f, sh = lay[layer]
        ds = max(0.014, min(w, h) / 15)
        P, W_, a = [p], [0.35 if layer else 0.6], a0
        for i in range(max(3, int(L / ds))):
            a = a + (a0 - a) * 0.45 + rng.normal() * 11 * DEG
            q = P[-1] + ds * rng.uniform(0.45, 1.5) * _V(math.cos(a), math.sin(a))
            if abs(q[0]) > w / 2 or abs(q[1]) > h / 2:  # cut level with the edge
                d_ = q - P[-1]
                t = min([1.0] + [(math.copysign(lim, d_[j]) - P[-1][j]) / d_[j] for j, lim in ((0, w / 2), (1, h / 2)) if abs(d_[j]) > 1e-9])
                P.append(P[-1] + d_ * max(0.0, t))
                W_.append(rng.uniform(1 - ragged, 1.0))
                break
            P.append(q)
            W_.append(rng.uniform(1 - ragged, 1.0))
        else:
            W_[-1] = 0.06
        if len(P) < 3:
            return
        P, W_ = np.array(P), np.array(W_) * wd
        t = np.gradient(P, axis=0)
        t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
        nn = np.stack([-t[:, 1], t[:, 0]], 1)
        sk = rng.uniform(0.3, 0.7, len(P))
        o, lim = len(v), _V(w / 2, h / 2)
        for a_, b_ in zip(P - nn * (W_ * sk)[:, None], P + nn * (W_ * (1 - sk))[:, None]):
            v.extend([np.clip(a_, -lim, lim), np.clip(b_, -lim, lim)])
        c_ = rng.uniform(0.60, 1.0)
        for i in range(len(P) - 1):
            f.append([o + 2 * i, o + 2 * i + 2, o + 2 * i + 3, o + 2 * i + 1])
            e = c_ * rng.uniform(0.75, 1.1)
            sh.extend([c_, e, e, c_])
        if layer and rng.random() < fork and len(P) > 4:
            j = int(rng.integers(1, len(P) - 2))
            run(P[j].copy(), a0 + rng.choice([-1, 1]) * rng.uniform(16, 38) * DEG, wd * rng.uniform(0.3, 0.6), L * rng.uniform(0.25, 0.6), 1, 0.6, 0.35)
    D = math.hypot(w, h)

    def start():  # somewhere below and beside, so that the direction crosses the slab
        x, y = rng.uniform(-0.5, 0.42) * w, rng.uniform(-0.5, 0.40) * h
        return _V(x, -h / 2) if rng.random() < 0.40 else _V(-w / 2, y) if rng.random() < 0.65 else _V(x, y)
    if band is not None:
        for i in range(max(2, n // 2)):
            run(start(), (lean + rng.uniform(-12, 12)) * DEG, D * rng.uniform(0.035, 0.085), D * rng.uniform(0.5, 1.2), 0, 0.65)
    for i in range(n):
        run(start(), (lean + rng.uniform(-13, 13)) * DEG, (0.0065 if i % 3 == 0 else 0.0024) * rng.uniform(0.6, 1.1), D * rng.uniform(0.5, 1.2))
    for i in range(n):
        run(_V(rng.uniform(-0.5, 0.5) * w, rng.uniform(-0.5, 0.5) * h), (lean - 88 + rng.uniform(-24, 24)) * DEG, 0.0017 * rng.uniform(0.5, 1.2), D * rng.uniform(0.12, 0.38), 1, 0.6, 0.4)
    for layer, col in ((0, band), (1, color)):
        v, f, sh = lay[layer]
        if not f:
            continue
        g = Geo(np.array([(-x if mirror else x, y, 0.0) for x, y in v]), f, sharp=60)
        _, ar = g.face_normals()
        ok = ar > 1e-9
        g, s_ = g.keep_faces(ok), np.array(sh)[np.repeat(ok, 4)]
        fz = g.face_normals()[0][:, 2]
        up, dn = g.keep_faces(fz > 0), g.keep_faces(fz <= 0).flip()
        su, sd = s_[np.repeat(fz > 0, 4)], s_.reshape(-1, 4)[fz <= 0][:, ::-1].ravel()
        with k.frame(at=at, rot=rot):
            for gg, ss in ((up, su), (dn, sd)):
                if len(gg.lt):
                    k.add(slot, gg, at=(0, 0, lift + 0.0003 * layer), color=col, uv='box', cull=False, crevice=0, vcol=lambda p, n_, ss=ss: ss)


def _plaque(k: Kit, lines, w, h, at=(0, 0, 0), rot=(0, 0, 0), slot='brass', color=WHITE, ink='#1a1613', size=0.0105, screws=True) -> None:
    """Small engraved plate facing +Z: title line, small print below."""
    with k.frame(at=at, rot=rot):
        k.add(slot, prism(rrect(w, h, 0.003, 2), 0.0022, 0.0007, 1).drop('nz'), at=(0, 0, 0.0011), color=color, grain='x', uv='box', cull=False)
        n = len(lines)
        gap = h / (n + 0.6)
        for i, s in enumerate(lines):
            sz = size if i == 0 else size * 0.62
            text(k, s, sz, at=(0, h / 2 - gap * (i + 0.8), 0.0023), color=ink, fit=w * 0.84, seg=2 if i == 0 else 1, weight=0.15, lift=0.0003)
        k.decal('', w * 0.94, min(h * 0.92, w * 0.94 / 4), at=(0, 0, 0.0034), label='caption')  # a level's own title
        if screws and w > 0.07:
            for sx in (-1, 1):
                k.add('metal', disc(0.0022, 8, axis='z'), at=(sx * (w / 2 - 0.0055), 0, 0.0026), color='#8d7b56', cull=False, crevice=0, uv='box')


# ═════════════════════════════ sculpture ═════════════════════════════

def _sq(a, y0=0.0):
    """Square outline, bottom edge on y0, counter-clockwise."""
    return [(-a / 2, y0), (a / 2, y0), (a / 2, y0 + a), (-a / 2, y0 + a)]


def _persp_cube(k: Kit, a, b, L, dark, edge, gold, steps=4, wall=0.085) -> None:
    """A cube 'seen in perspective': front square a (z = +L/2), back square b, flat bottom, a square tunnel through it whose
    steps shrink faster than the body does. Dark patinated outside, gilded inside."""
    f, r = _sq(a), _sq(b)
    v = [(x, y, L / 2) for x, y in f] + [(x, y, -L / 2) for x, y in r]
    t0, t1 = a * wall, b * wall
    fi, ri = _sq(a - 2 * t0, t0), _sq(b - 2 * t1, t1)
    v += [(x, y, L / 2) for x, y in fi] + [(x, y, -L / 2) for x, y in ri]
    q = []
    for i in range(4):
        j = (i + 1) % 4
        q += [[i, j, 8 + j, 8 + i], [4 + j, 4 + i, 12 + i, 12 + j], [j, i, 4 + i, 4 + j], [8 + i, 8 + j, 12 + j, 12 + i]]
    body = Geo(v, q, sharp=30)
    body = body.bevel(min(0.0045, a * 0.012), 2, angle=20)
    fr = k._stack[-1]
    _worn(k, 'brass', body, dark, edge, limit=0.12, grain='x', vcol=lambda p, n: 0.92 + 0.30 * _noise3((p - fr[1]) / a, 5.5, 41, 3))  # cloudy patina
    # receding gilded frames inside the tunnel
    for i in range(steps):
        t = (i + 0.35) / steps
        z = L / 2 - L * t * 0.97
        ao = (a - 2 * t0) + ((b - 2 * t1) - (a - 2 * t0)) * t
        yo = t0 + (t1 - t0) * t
        ai = ao * (0.93 - 0.075 * i)
        dep = L / steps * 0.52
        o, inn = _sq(ao + 0.002, yo - 0.001), _sq(ai, yo + (ao - ai) / 2)
        g = prism(o, dep, 0.0, holes=[inn])
        k.add('brass', g.bevel(0.0016, 1, angle=40), at=(0, 0, z - dep / 2), color=gold, grain='x')


def _sculpt_cubes(k: Kit, w, h, d) -> None:
    """0: 'Depth of Engagement'. Four bronze cubes in false perspective; each stands on the slope of the one below."""
    s = min(w, d, h * 0.58)
    dark, edge, gold = lin('#80705c'), lin('#d9bd90'), lin('#ffe9c0')
    # stone: low step over the full footprint, shadow gap, block
    k.add('stone', slab(w - 0.004, 0.045, d - 0.004, 0.004, 0.003), at=(0, 0.0225, 0), color='#57534f', grain='x')
    pw = s * 0.72
    figure = 1.60 * s
    ph = h - figure - 0.045 - 0.012
    k.add('metal', box(pw - 0.03, 0.012, pw - 0.03).drop('py ny'), at=(0, 0.051, 0), color='#2a2724')
    k.add('marble', box(pw, ph, pw, 0.007, 1), at=(0, 0.057 + ph / 2, 0), color='#6a6259', grain='y')
    k.add('brass', box(pw + 0.0012, 0.004, pw + 0.0012), at=(0, 0.057 + min(0.03, ph * 0.12), 0), color='#cdb788', grain='x')
    _plaque(k, ('DEPTH OF ENGAGEMENT', 'BRONZE. LARGER THAN IT APPEARS'), 0.17, 0.044, at=(0, 0.057 + ph * 0.62, pw / 2))
    # stack
    m = np.eye(3)
    p = _V(0, 0.057 + ph, 0)
    a = 0.665 * s
    yaws = (18, 186, 148, 176)  # openings front, back, front, back: every tilt is taken up by the next, and light falls through all four
    from kit.geo import _rot_matrix
    for i in range(4):
        b, L = a * 0.66, a * 0.92
        slope = math.degrees(math.atan2(a - b, L))
        m = m @ _rot_matrix(0, yaws[i], 0)
        with k.frame(at=p, m3=m):
            _persp_cube(k, a, b, L, dark, edge, gold, steps=4 if i < 3 else 3)
        # next one stands on the sloping top, a little off centre
        p = p + m @ _V(k.r(-0.012, 0.012) * s, (a + b) / 2 + 0.0004, -L * 0.03)
        m = m @ _rot_matrix(-slope, 0, 0)
        a *= 0.76
    top = p
    c = max(0.03, (h - top[1]) * 0.80)
    c = min(c, 0.12 * s)
    m = m @ _rot_matrix(0, 31, 0)
    with k.frame(at=top, m3=m):
        k.add('brass', box(c, c, c, 0.003, 2), at=(0, c / 2, 0), color=gold, grain='x')
    k.top_ = top[1] + c

def _ribbon_path(n=90):
    """Centre line, width direction and width of the steel ribbon (unit space, about 1 wide and 1.5 high): it leaves the
    ground broad, loops once and runs away into the distance, narrowing like a road."""
    P = [(-0.20, 0.0, 0.30), (-0.21, 0.13, 0.27), (-0.20, 0.33, 0.12), (-0.15, 0.55, -0.14), (-0.07, 0.83, -0.30), (0.02, 1.10, -0.20), (0.09, 1.20, 0.04), (0.15, 1.07, 0.27),
         (0.20, 0.82, 0.33), (0.23, 0.60, 0.17), (0.22, 0.56, -0.07), (0.17, 0.74, -0.25), (0.10, 1.02, -0.27), (0.05, 1.30, -0.12), (0.03, 1.50, 0.05), (0.02, 1.64, 0.10)]
    R = [0, 0, -4, -9, -10, -6, 4, 12, 14, 8, -6, -18, -26, -34, -44, -50]  # bank of the roadway, degrees
    c = catmull(P, 8)
    r = catmull([(q, i * 0.05, 0) for i, q in enumerate(R)], 8)[:, 0]
    m = min(len(c), len(r))
    c, r = c[:m], r[:m]
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
    u = np.linspace(0, L[-1], n)
    c = np.stack([np.interp(u, L, c[:, i]) for i in range(3)], 1)
    r = np.interp(u, L, r) * DEG
    tan = np.gradient(c, axis=0)
    tan /= np.linalg.norm(tan, axis=1, keepdims=True)
    b = np.tile(_V(1.0, 0, 0), (n, 1))
    b = b - tan * (b * tan).sum(1, keepdims=True)
    b /= np.linalg.norm(b, axis=1, keepdims=True)
    nn = np.cross(tan, b)
    b = b * np.cos(r)[:, None] + nn * np.sin(r)[:, None]
    s = u / u[-1]
    wd = 0.50 * (1 - s) ** 0.85 + 0.03
    return c, b, wd, s


def _sculpt_ribbon(k: Kit, w, h, d) -> None:
    """1: 'Roadmap, Revised'. One bent plate, painted outside, brushed inside, bolted to a steel disc."""
    col = k.accent('#d9482f', '#d9482f')
    s = min(w, d, h * 0.6)
    k.add('stone', slab(w - 0.004, 0.07, d - 0.004, 0.012, 0.004), at=(0, 0.035, 0), color='#c9c1b4', grain='x')
    c, b, wd, t = _ribbon_path(96)
    lo, hi = (c - b * wd[:, None] / 2).min(0), (c + b * wd[:, None] / 2).max(0)
    lo, hi = np.minimum(lo, (c + b * wd[:, None] / 2).min(0)), np.maximum(hi, (c - b * wd[:, None] / 2).max(0))
    y0 = 0.07 + 0.022
    sc = _V((w - 0.03) / (hi[0] - lo[0]), (h - y0 - 0.004) / hi[1], (d - 0.03) / (hi[2] - lo[2]))
    sc[0] = min(sc[0], sc[2] * 1.3)
    sc[2] = min(sc[2], sc[0] * 1.3)
    off = _V(-(lo[0] + hi[0]) / 2, 0, -(lo[2] + hi[2]) / 2)
    P = (c + off) * sc + _V(0, y0 - 0.004, 0)
    B_ = b * sc
    nx = 7
    grid = np.stack([P + B_ * (wd * (j / (nx - 1) - 0.5))[:, None] for j in range(nx)], 1)
    # a hint of rolled tension across the width
    du = np.gradient(grid, axis=1)
    dv = np.gradient(grid, axis=0)
    nn = np.cross(du, dv)
    nn /= np.maximum(np.linalg.norm(nn, axis=2, keepdims=True), 1e-9)
    bow = np.array([1 - (2 * j / (nx - 1) - 1) ** 2 for j in range(nx)])
    grid = grid + nn * (bow[None, :] * wd[:, None] * 0.045)[..., None]
    th = 0.011
    A, C_ = grid + nn * th / 2, grid - nn * th / 2
    k.add('paint', sheet(A, 60, soft=True, grain='rows'), color=col, uv='keep')
    k.add('metal', sheet(C_, 60, soft=True, grain='rows').flip(), color='#d6d8da', uv='keep')
    # ground edge with a bright chamfer all round
    loop = [(i, 0) for i in range(len(grid))] + [(len(grid) - 1, j) for j in range(1, nx)] + [(i, nx - 1) for i in range(len(grid) - 2, -1, -1)] + [(0, j) for j in range(nx - 2, 0, -1)]
    loop.append(loop[0])
    ra = np.array([A[i] for i in loop])
    rb = np.array([C_[i] for i in loop])
    k.add('metal', sheet(np.stack([ra, rb]), 70, grain='rows').flip(), color='#c9ccd0', cull=False)
    # foot: welded to a plate, the plate is bolted down
    fw = float(np.linalg.norm(grid[0, 0] - grid[0, -1])) + 0.05
    fx = float(np.clip(P[0][0], -w / 2 + fw / 2 + 0.012, w / 2 - fw / 2 - 0.012))
    fd = 0.17
    fz = float(np.clip(P[0][2] - 0.02, -d / 2 + fd / 2 + 0.01, d / 2 - fd / 2 - 0.006))
    k.add('metal', slab(fw, 0.02, fd, 0.012, 0.002), at=(fx, 0.08, fz), color='#8f949a', grain='x')
    for bx in (-1, 0, 1):
        with k.frame(at=(fx + bx * (fw / 2 - 0.035), 0.0902, fz - fd / 2 + 0.032), rot=(-90, 0, 0)):
            hw.screw(k, 0.009, 'hex', '#a9aeb4')
    e0, e1 = grid[0, 0], grid[0, -1]
    for sg in (-1, 1):
        o = nn[0, nx // 2] * sg * (th / 2 + 0.001)
        hw.weld(k, e0 + o + _V(0, 0.006, 0), e1 + o + _V(0, 0.006, 0), 0.004, '#7c8086', 'metal')
    # low lectern plate
    with k.frame(at=(w * 0.33, 0.07, d / 2 - 0.08), rot=(0, 0, 0)):
        k.add('metal', prism([(-0.034, 0), (0.034, 0), (0.034, 0.006), (-0.026, 0.045)], 0.17, 0.0012, 1).rot(y=-90), color='#5c6167', grain='z')
        with k.frame(at=(0, 0.0262, 0.0045), rot=(-57, 0, 0)):
            _plaque(k, ('ROADMAP, REVISED', 'STEEL PLATE. DATES INDICATIVE ONLY'), 0.158, 0.05, slot='metal', color='#cfd3d7', size=0.0115)


# hand (unit = hand length; right hand, palm toward +Z, thumb on +X) ---------------------------------------------

def _finger(base, az, flex, lens, spread=0.0):
    """Joint positions: base, then three phalanges bent toward +Z by cumulative `flex` degrees; az = lean toward ±X."""
    p = [np.asarray(base, float)]
    f = 0.0
    for a, l in zip(flex, lens):
        f += a
        u = _V(math.sin(az * DEG) * math.cos(f * DEG), math.cos(az * DEG) * math.cos(f * DEG), math.sin(f * DEG))
        p.append(p[-1] + u * l)
    return p


@functools.lru_cache(maxsize=4)
def _hand(tris=13000, step=0.0095):
    """Marble hand growing out of an unworked block. Returns (Geo, centre of the pinch, axis of the pinch)."""
    F = [
        (_finger((0.150, 0.505, 0.0), 5, (42, 50, 24), (0.232, 0.140, 0.098)), (0.054, 0.047, 0.042, 0.034)),
        (_finger((0.052, 0.525, -0.012), 1, (17, 26, 14), (0.255, 0.155, 0.105)), (0.056, 0.049, 0.043, 0.034)),
        (_finger((-0.045, 0.505, -0.010), -6, (7, 20, 12), (0.235, 0.148, 0.102)), (0.053, 0.046, 0.041, 0.033)),
        (_finger((-0.135, 0.455, 0.0), -17, (0, 12, 9), (0.180, 0.105, 0.090)), (0.046, 0.039, 0.035, 0.028)),
    ]
    thumb = [_V(0.105, 0.115, 0.035), _V(0.232, 0.280, 0.130), _V(0.262, 0.418, 0.238), _V(0.216, 0.498, 0.322)]
    tr = (0.072, 0.056, 0.050, 0.036)
    tip_i = F[0][0][-1]
    nails = []

    def digit(p, J, R, k_=0.02):
        d = None
        for i in range(len(J) - 1):
            # waist between the joints: two cones per bone
            m = J[i] * 0.45 + J[i + 1] * 0.55
            rm = (R[i] + R[i + 1]) / 2 * 0.972
            for a, b, ra, rb in ((J[i], m, R[i], rm), (m, J[i + 1], rm, R[i + 1])):
                e = _cone(p, a, b, ra, rb)
                d = e if d is None else _smin(d, e, k_)
        return d

    def frames():
        out = []
        for J, R in F + [(thumb, tr)]:
            u = J[-1] - J[-2]
            u /= np.linalg.norm(u)
            a = J[-2] - J[-3]
            side = np.cross(u, a)
            if np.linalg.norm(side) < 1e-4:
                side = _V(1, 0, 0)
            side /= np.linalg.norm(side)
            dors = np.cross(side, u)
            if dors @ (J[-3] - J[-2]) * 0 + (dors @ (a / np.linalg.norm(a))) < 0:
                dors = -dors
            out.append((J, R, u, side, dors))
        return out
    FR = frames()

    def fn(p):
        # palm: four metacarpals, thenar and hypothenar pads
        wr = _V(0.0, -0.02, -0.01)
        palm = None
        for (J, R), x in zip(F, (0.055, 0.018, -0.022, -0.058)):
            e = _cone(p, (x, 0.02, -0.004), J[0] - _V(0, 0.012, 0.004), 0.070, R[0] * 1.14)
            palm = e if palm is None else _smin(palm, e, 0.055)
        palm = _smin(palm, _ell(p, (0.105, 0.20, 0.055), (0.088, 0.165, 0.075)), 0.05)
        palm = _smin(palm, _ell(p, (-0.105, 0.19, 0.030), (0.062, 0.175, 0.066)), 0.05)
        palm = _smin(palm, _ell(p, (0.02, 0.44, 0.030), (0.175, 0.055, 0.048)), 0.05)
        # wrist and forearm
        arm = _cone(p * _V(1, 1, 1.28), (0, -0.55, -0.012), (0.0, -0.03, -0.012), 0.150, 0.112)
        palm = _smin(palm, arm, 0.09)
        for x, z in ((0.024, 0.088), (-0.012, 0.090)):  # flexor tendons at the wrist
            palm = _smin(palm, _cone(p, (x, -0.34, z * 1.05), (x * 1.5, 0.02, z * 0.82), 0.012, 0.010), 0.03)
        palm = _smin(palm, _ell(p, (-0.108, -0.075, -0.045), (0.033, 0.036, 0.034)), 0.035)  # ulna head
        fing = None
        for i, (J, R) in enumerate(F):
            e = digit(p, J, R)
            # knuckle on the back of the hand
            e = _smin(e, _ell(p, J[0] + _V(0, 0.0, -0.030), (R[0] * 0.72, R[0] * 0.8, 0.030)), 0.03)
            fing = e if fing is None else _smin(fing, e, 0.012)
        d = _smin(palm, fing, 0.045)
        for J, R in F:  # tendons fanning over the back
            d = _smin(d, _cone(p, _V(J[0][0] * 0.35, 0.05, -0.078), J[0] + _V(0, -0.02, -0.052), 0.010, 0.012), 0.028)
        th = digit(p, thumb, tr, 0.03)
        d = _smin(d, th, 0.05)
        # skin: flexion creases on the palm side, lines over the joints on the back
        for J, R, u, side, dors in FR:
            for i in range(2 if J is thumb else 1, len(J) - 1):
                ax = J[i + 1] - J[i - 1]
                ax /= np.linalg.norm(ax)
                q = p - J[i]
                near = np.exp(-(np.linalg.norm(q, axis=1) / (R[i] * 1.7)) ** 6)
                t = q @ ax
                back = q @ dors
                d = d + near * 0.0036 * np.exp(-(t / 0.0060) ** 2) * (back < 0)
                for o in (-0.017, 0.0, 0.016):
                    d = d + near * 0.0014 * np.exp(-((t - o) / 0.0048) ** 2) * np.clip(back / R[i], 0, 1)
            # nail: groove round a plate on the back of the last bone
            c = J[-1] - u * R[-1] * 0.35
            q = p - c
            a, b, n = q @ side, q @ u, q @ dors
            wn, ln = R[-1] * 0.74, R[-1] * 1.05
            f = ((np.abs(a) / wn) ** 3.2 + (np.abs(b) / ln) ** 3.2) ** (1 / 3.2) - 1
            f = f * R[-1] * 0.8
            on = np.clip(n / (R[-1] * 0.35), 0, 1)
            d = d + on * (0.0062 * np.exp(-(f / 0.0055) ** 2) - 0.0022 * (f < 0) * (1 - np.exp(-(f / 0.006) ** 2)))
        for a, b, dep in (((0.17, 0.36, 0.10), (-0.13, 0.425, 0.085), 0.005), ((0.185, 0.31, 0.12), (-0.09, 0.265, 0.09), 0.005), ((0.03, 0.06, 0.10), (0.02, 0.33, 0.10), 0.0065)):
            e = _cone(p, a, b, 0.0, 0.0)  # the lines of the palm
            d = d + dep * np.exp(-(e / 0.024) ** 2) * np.exp(-((d) / 0.02) ** 2)
        # unworked block: chisel marks, broken faces
        blk = _boxd(p, (0.0, -0.44, 0.0), (0.285, 0.185, 0.27), 0.02)
        pick = _noise3(p, 5, 9, 1)  # the point chisel changed direction from field to field
        rough = _noise3(p, 9, 3, 3) * 0.032 + 0.0065 * np.where(pick > 0.05, np.sin(p[:, 0] * 112 + p[:, 1] * 80 + p[:, 2] * 30 + 5 * _noise3(p, 6, 5, 1)), np.sin(p[:, 1] * 105 - p[:, 0] * 52 - p[:, 2] * 88 + 5 * _noise3(p, 7, 6, 1))) * np.clip(np.abs(pick - 0.05) * 5, 0, 1)
        up = np.clip((p[:, 1] + 0.56) / 0.3, 0, 1)
        blk = blk + rough + up * up * 0.05
        return _smin(d, blk, 0.06)
    g = _iso(fn, (-0.34, -0.60, -0.33), (0.36, 1.10, 0.48), step, tris)
    g = g.cut('y', -0.585, 1)
    # field normals again: cut() rebuilds the mesh
    nn = _grad(fn, g.v, step * 0.35)
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
    g = g._like(nrm=nn[g.lv])
    ut = thumb[-1] - thumb[-2]
    a, b = tip_i, thumb[-1]
    return g, (a + b) / 2, (a - b), (F[0][1][-1], tr[-1])


def _sculpt_hand(k: Kit, w, h, d) -> None:
    """2: 'A Small Ask'. A marble hand, twice the size of a person's head, holds a very small carton of solid brass."""
    g, c, ax, rr = _hand()
    dark = '#3b3836'
    k.add('stone', slab(w - 0.004, 0.05, d - 0.004, 0.004, 0.003), at=(0, 0.025, 0), color='#4b4744', grain='x')
    s = min((w - 0.06) / 0.70, (d - 0.06) / 0.80, (h - 0.42) / 1.60)
    fig = (float(g.v[:, 1].max()) + 0.585) * s + 0.003
    ph = h - fig - 0.05 - 0.012
    pw, pd = min(w - 0.12, 0.70 * s), min(d - 0.12, 0.68 * s)
    k.add('metal', box(pw - 0.03, 0.014, pd - 0.03).drop('py ny'), at=(0, 0.056, 0), color='#24211f')
    k.add('stone', box(pw, ph, pd, 0.0035, 2), at=(0, 0.062 + ph / 2, 0), color=dark, grain='x')
    _plaque(k, ('A SMALL ASK', 'MARBLE AND BRASS. TWO MINUTES, TOPS'), 0.18, 0.048, at=(0, 0.062 + ph * 0.6, pd / 2))
    y = 0.062 + ph + 0.585 * s - 0.002
    zo = -0.06 * s
    with k.frame(at=(0, y, zo)):
        k.add('marble', g.scale(s)._like(nrm=g.nrm), color='#e2dace', uv='seamless', crevice=1.4)
        # the box: a taped carton, cast in brass, its diagonal along the pinch
        size = max(0.02, (np.linalg.norm(ax) - sum(rr)) * s * 0.98)
        u = ax / np.linalg.norm(ax)
        from mathutils import Vector
        m = np.array(Vector((0, 1, 0)).rotation_difference(Vector(u)).to_matrix())
        with k.frame(at=c * s, m3=m):
            with k.frame(rot=(0, 24, 0)):
                k.add('brass', box(size * 1.25, size, size * 1.05, size * 0.03, 2), color='#fff2d8', grain='x')
                k.add('brass', box(size * 1.255, size * 1.005, size * 0.2, size * 0.01, 1), color='#cda35a', grain='x')


def _sculpt_clip(k: Kit, w, h, d) -> None:
    """3: 'See Attached'. One and a half storeys of paper clip, bent from a single bar, clipped onto a slab of terrazzo."""
    col = k.accent('#d9482f', '#d9482f', '#d9482f', '#1f8c86')
    bh = h * 0.30
    bw, bd = w * 0.74, min(0.26, d * 0.3)
    k.add('stone', slab(w - 0.004, 0.05, d - 0.004, 0.01, 0.003), at=(0, 0.025, 0), color='#6d6660', grain='x')
    k.add('terrazzo', box(bw, bh, bd, 0.004, 2), at=(0, 0.04 + bh / 2, 0), color='#f2ece2', grain='x')
    r = min(0.021, w * 0.021)
    # classic three-bend clip, 2D, drawn at unit height 1
    H = h - 0.05
    W0 = min(w * 0.60, H * 0.36)
    x1, x2, x3 = W0 / 2, W0 / 2 - W0 * 0.17, W0 / 2 - W0 * 0.34
    ro, rm, ri = W0 / 2, W0 / 2 - W0 * 0.085, W0 / 2 - W0 * 0.17
    zf, zb = bd / 2 + r, -bd / 2 - r
    top, bot = h - r - 0.002, 0.05 + r
    lean = 0.0
    pts = []

    def arc(cx, cy, rad, a0, a1, z0, z1, n=14):
        for i in range(n + 1):
            t = i / n
            a = (a0 + (a1 - a0) * t) * DEG
            pts.append((cx + rad * math.cos(a), cy + rad * math.sin(a), z0 + (z1 - z0) * (t * t * (3 - 2 * t))))
    # outer leg (front) up, over the top, down (front) … inner loop passes behind the slab
    pts.append((-x1, 0.04 + bh * 0.42, zf))
    pts.append((-x1, top - ro, zf))
    arc(0, top - ro, ro, 180, 0, zf, zf)
    y2 = 0.04 + bh * 0.22 + rm
    pts.append((x1, y2 + 0.10, zf))
    arc(x1 - rm, y2, rm, 0, -180, zf, zf)
    xl = x1 - 2 * rm
    yk = 0.04 + bh + 0.05
    pts.append((xl, yk, zf))
    pts.append((xl, yk + 0.12, zf * 0.35))
    top3 = top - W0 * 0.30 - ri
    pts.append((xl, yk + 0.30, zb * 0.2))
    pts.append((xl, top3, zb * 0.6))
    xc = xl + ri
    arc(xc, top3, ri, 180, 0, zb * 0.6, zb * 0.75)
    pts.append((xc + ri, 0.04 + bh + 0.20, zb))
    pts.append((xc + ri, 0.04 + bh * 0.55, zb))
    P = [pts[0]]
    for q in pts[1:]:
        if np.linalg.norm(np.subtract(q, P[-1])) > 1e-3:
            P.append(q)
    c = catmull(P, 3)
    k.add('paint', tube(c, r, 14, smooth=0, caps=None), color=col, uv='keep')
    for a, b in ((P[1], P[0]), (P[-2], P[-1])):  # sawn ends, bare steel
        u = np.subtract(b, a)
        u /= np.linalg.norm(u)
        k.add('metal', lathe([(r, -0.004), (r * 0.9, 0.0), (0, 0.0)], 14, sharp=40).align(u, b + u * 0.002), color='#c9ced4', uv='box')
    _plaque(k, ('SEE ATTACHED', 'PAINTED STEEL. ATTACHMENT MISSING'), 0.18, 0.04, at=(w * 0.30, 0.025, d / 2 - 0.002), slot='metal', color='#cfd3d7')



def _sculpt_portals(k: Kit, w, h, d) -> None:
    """4: 'Vanishing Point'. Stone doorways shrink toward one point and lean over as they go; the last one is metal."""
    gold = k.accent('#e9b64f', '#e9b64f', '#e9b64f', '#e9b64f', '#e9b64f')
    n = 8
    bh = 0.09
    k.add('stone', slab(w - 0.004, bh, d - 0.004, 0.004, 0.004), at=(0, bh / 2, 0), color='#4a4643', grain='x')
    H = h - bh - 0.004
    A = w - 0.05
    vy = bh + H * 0.56  # everything converges on eye height
    z = d / 2 - 0.02
    dz = (d - 0.05) / n
    f, prev = 1.0, None
    for i in range(n):
        t = dz * 0.56
        aw, ah = A * f, H * f
        cy = vy + (bh + H / 2 - vy) * f
        wall = min(aw, ah) * 0.12
        turn = 0.0 if i == 0 else i * 3.6
        last = i == n - 1
        g = prism(rrect(aw, ah, 0.003, 1), t, 0.0035 if not last else 0.002, 2, holes=[rrect(aw - 2 * wall, ah - 2 * wall, 0.002, 1)]).rot(z=turn)
        if last:
            k.add('metal', g, at=(0, cy, z - t / 2), color=gold, grain='y')
        else:
            k.add('marble', g, at=(0, cy, z - t / 2), color=mix('#efe5d6', '#c4a988', (i / n) ** 1.2), grain='y', uvo=(0.43 * i, 0.31 * i))
        if prev:  # bronze pins carry each frame on the one in front
            pw, ph, pc, pt, pz, pwall = prev
            for sx in (-1, 1):
                for sy in (-1, 1):
                    x, y = sx * (aw / 2 - wall * 0.5), sy * (ah / 2 - wall * 0.5)
                    a = turn * DEG
                    x, y = x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)
                    # end inside the stone of the bigger frame
                    a = -pt * DEG
                    qx, qy = x * math.cos(a) - (y - pc) * math.sin(a), x * math.sin(a) + (y - pc) * math.cos(a)
                    qx = math.copysign(max(abs(qx), pw / 2 - pwall * 0.75), qx)
                    qy = math.copysign(min(abs(qy), ph / 2 - pwall * 0.4), qy)
                    a = pt * DEG
                    qx, qy = qx * math.cos(a) - qy * math.sin(a), pc + qx * math.sin(a) + qy * math.cos(a)
                    k.add('brass', rod((qx, qy, pz + 0.004), (x, y, z - 0.004), 0.0065 * max(0.6, f + 0.2), 8), color='#9a7d52')
        prev = (aw, ah, cy, turn, z - t, wall)
        z -= dz
        f *= 0.79
    _plaque(k, ('VANISHING POINT', 'STONE, BRASS, OPTIMISM'), 0.17, 0.045, at=(w * 0.3, bh / 2, d / 2 - 0.002))


@_story('sculpture', budget=25000)
def sculpture(k: Kit) -> None:
    """0 = bronze perspective cubes · 1 = bent steel ribbon (`color`) · 2 = marble hand with a tiny box · 3 = giant paper clip
    (`color`) · 4 = receding stone frames, the last one metal (`color`)."""
    fn = (_sculpt_cubes, _sculpt_ribbon, _sculpt_hand, _sculpt_clip, _sculpt_portals)[k.v % 5]
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d)


# ═════════════════════════════ mobile ═════════════════════════════

MOBILE = ('#e65a3f', '#2a8f88', '#e3a93a', '#26364d', '#efe9dd')
STUDIO = ('#ef5da0', '#2c50c9', '#f08a24', '#59c3a0', '#f3eee4')


def _canopy(k: Kit, y, r=0.06, slot='metal', color='#b9bec4') -> float:
    """Ceiling rose with a swivel; returns the height the wire starts at (y = ceiling)."""
    k.add(slot, lathe([(0, -0.020), (r * 0.25, -0.020), (r * 0.9, -0.012), (r, -0.004), (r, 0.0)], 24, sharp=40), at=(0, y, 0), color=color)
    k.add(slot, cyl(0.006, 0.03, seg=10, bevel=0.0015), at=(0, y - 0.034, 0), color=color)
    k.add(slot, torus(0.0065, 0.0016, 12, 5).rot(x=90), at=(0, y - 0.0545, 0), color=color)
    return y - 0.061


def _wire(k: Kit, a, b, r=0.0011, color='#2a2d31') -> None:
    k.add('metal', rod(a, b, r, 5), color=color, crevice=0)


def _blade(kind_: str, s: float) -> list[tuple[float, float]]:
    """Outlines of sheet-metal blades about s wide; the hanging point is (0, 0), the body hangs below or beside it."""
    if kind_ == 'quad':  # a square in perspective
        p = [(-0.50, -0.86), (0.42, -1.0), (0.42, -0.10), (-0.50, -0.30)]
        return round_poly([(x * s, y * s) for x, y in p], 0.03 * s, 3)
    if kind_ == 'disc':
        return [(x, y - s * 0.52) for x, y in ellipse(s, s, 36)]
    if kind_ == 'half':
        return round_poly([(x * s, y * s) for x, y in [(math.cos(a * DEG) * 0.55, math.sin(a * DEG) * 0.55 - 0.05) for a in np.linspace(180, 360, 19)]], 0.01 * s, 1)
    if kind_ == 'fin':
        return round_poly([(-0.06 * s, 0.02 * s), (0.62 * s, -0.42 * s), (0.05 * s, -0.98 * s), (-0.20 * s, -0.5 * s)], [0.05 * s, 0.16 * s, 0.10 * s, 0.4 * s], 6)
    if kind_ == 'ell':
        return round_poly([(-0.3 * s, 0.02 * s), (0.02 * s, 0.02 * s), (0.02 * s, -0.62 * s), (0.5 * s, -0.62 * s), (0.5 * s, -0.94 * s), (-0.3 * s, -0.94 * s)], 0.035 * s, 3)
    raise KeyError(kind_)


def _area(p) -> float:
    q = np.asarray(p)
    return abs((q[:, 0] * np.roll(q[:, 1], -1) - np.roll(q[:, 0], -1) * q[:, 1]).sum()) / 2


def _balance(node):
    """Mass of a branch; stores the pivot of every arm so that the whole thing really hangs level."""
    if node[0] == 'leaf':
        node.append(_area(_blade(node[1], node[2])) + 0.006)
        return node[-1]
    ml, mr = _balance(node[3]), _balance(node[4])
    node.append(mr / (ml + mr))  # share of the arm left of the pivot
    return ml + mr + 0.01


def _hang(k: Kit, node, p, S, yaw, wire, pal, pivot_loop=True) -> None:
    p = np.asarray(p, float)
    if node[0] == 'leaf':
        _, shape, s, ci, turn, _m = node
        s = s * S
        o = _blade(shape, s)
        holes = []
        if shape == 'disc' and ci != 4:
            holes = [[(x + s * 0.13, y - s * 0.62) for x, y in ellipse(s * 0.34, s * 0.34, 24)]]
        elif shape == 'quad':  # a square in perspective, seen through a square in perspective
            holes = [round_poly([(-0.27 * s, -0.68 * s), (0.20 * s, -0.75 * s), (0.20 * s, -0.33 * s), (-0.27 * s, -0.43 * s)], 0.02 * s, 3)]
        elif shape == 'fin':
            holes = [[(x + 0.12 * s, y - 0.44 * s) for x, y in ellipse(s * 0.17, s * 0.17, 18)], [(x + 0.03 * s, y - 0.66 * s) for x, y in ellipse(s * 0.09, s * 0.09, 14)]]
        g = prism(o, 0.0032, 0.0008, 1, holes=holes)
        with k.frame(at=p, rot=(0, yaw + turn, 0)):
            k.add('metal', torus(0.006, 0.0011, 10, 5).rot(x=90), at=(0, -0.004, 0), color=wire)
            # each side in its own shade: the faces turn slowly in the draught
            k.add('paint', g.drop('nz'), at=(0, -0.008, 0), color=pal[ci], uv='box')
            k.add('paint', g.keep_faces(g.face_normals()[0][:, 2] < -0.9), at=(0, -0.008, 0), color=pal[ci] if ci != 4 else pal[3], uv='box')
            for y_ in (-0.004, 0.0085):  # the clip that carries the blade, riveted through
                k.add('metal', cyl(0.0028, 0.0078, seg=8, axis='z', bevel=0.0007, bseg=1), at=(0, -0.0215 + y_, 0), color='#c9ced4')
            k.add('metal', box(0.0095, 0.030, 0.0056, 0.0008, 1), at=(0, -0.0150, 0), color=wire)
        return
    _, L, dy, a, b, bow, share = node
    L = L * S
    u = _V(math.cos(yaw * DEG), 0, -math.sin(yaw * DEG))
    la, lb = L * share, L * (1 - share)
    pts = []
    for i in range(13):
        x = -la + L * i / 12
        t = x / (la if x < 0 else lb)
        pts.append(p + u * x + _V(0, -bow * S * t * t, 0))
    r = 0.0038 + 0.0016 * L
    k.add('metal', tube(pts, r, 7, smooth=0, scale=None, caps=None), color=wire)
    k.add('metal', torus(0.0075, 0.0016, 12, 5).rot(x=90, y=yaw), at=p + _V(0, 0.006, 0), color=wire)
    k.add('metal', cyl(r * 1.7, 0.02, seg=8, bevel=0.001, bseg=1, axis='x').rot(y=yaw), at=p, color=wire)
    for end, ch, off in ((pts[0], a, 0), (pts[-1], b, 0)):
        k.add('metal', torus(0.006, 0.0013, 10, 5).rot(x=90, y=yaw), at=end + _V(0, -0.005, 0), color=wire)
        drop = dy * S * (1 if ch is b else 0.55) if ch[0] == 'arm' else 0.02
        q = end + _V(0, -0.010 - drop, 0)
        _wire(k, end + _V(0, -0.008, 0), q)
        _hang(k, ch, q, S, yaw + (70 if ch is a else -58), wire, pal)


def _mobile_blades(k: Kit, w, h, d, pal, tree) -> None:
    """Counterweighted sheet-steel blades on bent rods; every pivot sits where the lever law puts it."""
    top = h / 2
    y = _canopy(k, top)
    _balance(tree)
    # dry run for the extents, then scale the plan to the box
    import copy
    pts = []

    def walk(node, p, S, yaw):
        if node[0] == 'leaf':
            for x, yy in _blade(node[1], node[2] * S)[::3]:
                a = (yaw + node[4]) * DEG
                pts.append((p[0] + x * math.cos(a), p[1] + yy - 0.008, p[2] - x * math.sin(a)))
            return
        _, L, dy, a, b, bow, share = node
        L *= S
        u = _V(math.cos(yaw * DEG), 0, -math.sin(yaw * DEG))
        for ch, x in ((a, -L * share), (b, L * (1 - share))):
            drop = dy * S * (1 if ch is b else 0.55) if ch[0] == 'arm' else 0.02
            walk(ch, p + u * x + _V(0, -bow * S - 0.01 - drop, 0), S, yaw + (70 if ch is a else -58))
    S, base = 1.0, 18
    best = None
    for base in range(0, 180, 12):  # the heading that uses the box best
        S = 1.0
        for _ in range(3):
            pts.clear()
            walk(tree, _V(0, 0, 0), S, base)
            q = np.array(pts)
            rx, rz = np.abs(q[:, 0]).max(), np.abs(q[:, 2]).max()
            S *= min((w / 2 - 0.02) / rx, (d / 2 - 0.02) / rz, (h - 0.16) / -q[:, 1].min())
        if best is None or S > best[0]:
            best = (S, base, -q[:, 1].min())
    S, base, _ = best
    pts.clear()
    walk(tree, _V(0, 0, 0), S, base)
    drop = -np.array(pts)[:, 1].min()
    y1 = min(y - 0.03, -h / 2 + drop * 1.0 + 0.015)
    _wire(k, (0, y, 0), (0, y1 + 0.012, 0), 0.0016)
    _hang(k, tree, (0, y1, 0), S, base, '#23262a', pal)


def _leaf(shape, s, c, turn=0):
    return ['leaf', shape, s, c, turn]


def _arm(L, dy, a, b, bow=0.03):
    return ['arm', L, dy, a, b, bow]


def _mobile_orbit(k: Kit, w, h, d) -> None:
    """1: an orrery without a sun: brass hoops one inside the other, each with its own polished stone or glass ball."""
    col = k.accent('#2a8f88', '#2f7f79')
    top = h / 2
    y = _canopy(k, top, 0.07, 'brass', WHITE)
    R = min(w, d) / 2 - 0.03
    cy = -h / 2 + max(R * 0.66, h * 0.36)
    cy = min(cy, top - 0.2)
    k.add('brass', cyl(0.004, y - cy + R * 0.0, seg=10, caps='none'), at=(0, (y + cy) / 2, 0), color=WHITE)
    rings = ((1.0, 13, 20, 0.135, 'marble', '#efe6da'), (0.77, -24, 75, 0.098, 'gloss', None), (0.56, 38, 140, 0.072, 'brass', '#ffffff'), (0.36, -52, 30, 0.052, 'marble', '#3a3634'))
    lim = (cy + h / 2 - 0.01) / R
    for i, (f, tilt, yaw, br, slot, c) in enumerate(rings):
        r = R * f
        tl = min(abs(tilt), math.degrees(math.asin(min(0.98, lim / f)))) * (1 if tilt > 0 else -1)
        with k.frame(at=(0, cy, 0), rot=(0, yaw, tl)):
            sec = (0.017 if i == 0 else 0.0135) * R / 1.17
            pts = [(r * math.cos(a), 0, r * math.sin(a)) for a in np.linspace(0, TAU, 73)[:-1]]
            k.add('brass', sweep(rrect(sec * 0.42, sec * 2.1, 0.0015, 1), pts, closed=True), color=WHITE if i % 2 == 0 else '#d9c9a8')
            # axle pins and lock nuts where the hoop turns in the next one
            for sg in (-1, 1):
                k.add('brass', cyl(0.0045, 0.05, seg=8, bevel=0.001, bseg=1, axis='x'), at=(sg * (r - 0.012), 0, 0), color='#c9b48c')
                k.add('brass', cyl(0.009, 0.012, seg=12, bevel=0.002, axis='x'), at=(sg * (r + 0.006), 0, 0), color=WHITE)
            a = (55 + 97 * i) * DEG
            b = br * min(1.6, R / 1.17)
            px, pz = math.cos(a) * r, math.sin(a) * r
            k.add(slot, sphere(b, 28, 18), at=(px, 0, pz), color=col if c is None else c, uv='box' if slot != 'marble' else 'seamless')
            for sg in (-1, 1):
                q = _V(-math.sin(a), 0, math.cos(a)) * sg
                k.add('brass', cyl(0.013, 0.007, 0.009, 14, bevel=0.0015, bseg=1).align(q, _V(px, 0, pz) + q * (b + 0.001)), color='#cbb68e')
    k.add('brass', sphere(0.036, 20, 12), at=(0, cy, 0), color=WHITE)
    k.add('brass', lathe([(0, -0.10), (0.004, -0.09), (0.011, -0.05), (0.004, -0.02), (0.004, 0.0)], 12, sharp=60), at=(0, cy - 0.02, 0), color=WHITE)


# simple solid versions of the ten things everybody here pushes around; about `s` high, centred, hook at the top
def _on_ball(k: Kit, slot, g: Geo, R, lon, lat, color, lift=0.0006, at=(0, 0, 0)) -> None:
    """Flat artwork (XY, metres) painted on a ball of radius R."""
    k.add(slot, _on_sphere(g, lon, lat, R + lift), at=at, color=color, uv='box', cull=False, crevice=0)


def _band_arc(r, wd, a0, a1, n=10) -> Geo:
    """Flat curved stroke of width wd on radius r (degrees), as quads: it can be bent round a ball."""
    t = np.linspace(a0, a1, n + 1) * DEG
    v = [(q * math.cos(a), q * math.sin(a), 0) for a in t for q in (r - wd / 2, r + wd / 2)]
    return Geo(v, [[2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2] for i in range(n)])


def _fan(o) -> Geo:
    """Convex outline as a fan of quads round its middle (needed before bending it)."""
    o = [tuple(p) for p in o]
    n = len(o)
    m = np.mean(o, 0)
    v = [(x, y, 0) for x, y in o] + [((x + m[0]) / 2, (y + m[1]) / 2, 0) for x, y in o]
    return Geo(v, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)] + [list(range(n, 2 * n))])


def _star(r, r2=0.42, n=5):
    return [(q * math.cos(a), q * math.sin(a)) for i in range(2 * n) for q, a in [(r if i % 2 == 0 else r * r2, (90 + i * 180 / n) * DEG)]]


def _flat_star(k: Kit, r, at, color, rot=(0, 0, 0)) -> None:
    p = _star(r)
    v = [(x, y, 0) for x, y in p] + [(0, 0, 0)]
    k.add('paint', Geo(v, [[10, i, (i + 1) % 10] for i in range(10)]), at=at, rot=rot, color=color, cull=False, crevice=0, uv='box')


@functools.lru_cache(maxsize=1)
def _duck_geo():
    """(body, beak) of the bath duck, about 1 high, looking along +Z, middle at the origin."""
    def fn(p):
        q = p.copy()
        q[:, 0] = np.abs(q[:, 0])
        d = _ell(p, (0, -0.215, -0.03), (0.335, 0.250, 0.405))
        d = _smin(d, _cone(p, (0, -0.10, -0.33), (0, 0.045, -0.505), 0.135, 0.030), 0.10)      # tail
        c, s_ = math.cos(24 * DEG), math.sin(24 * DEG)
        m = np.array([[1, 0, 0], [0, c, -s_], [0, s_, c]])
        d = _smin(d, _ell(q, (0.312, -0.165, -0.075), (0.058, 0.120, 0.215), m), 0.022)         # wings
        d = _smin(d, _ell(p, (0, 0.215, 0.115), (0.245, 0.235, 0.235)), 0.085)
        d = _smin(d, _ell(q, (0.105, 0.170, 0.215), (0.120, 0.105, 0.105)), 0.06)               # cheeks
        d = _smin(d, _cone(p, (0, 0.415, 0.06), (0, 0.475, -0.02), 0.030, 0.012), 0.05)         # a tuft
        return d

    def bk(p):
        up = _ell(p, (0, 0.186, 0.375), (0.098, 0.030, 0.118))
        lo = _ell(p, (0, 0.146, 0.355), (0.080, 0.024, 0.090))
        up = up + 0.006 * np.exp(-((np.abs(p[:, 0]) - 0.03) / 0.012) ** 2) * (p[:, 1] > 0.2)     # nostrils
        return _smin(up, lo, 0.012)
    return _iso(fn, (-0.42, -0.50, -0.58), (0.42, 0.52, 0.42), 0.034, 2300), _iso(bk, (-0.13, 0.10, 0.20), (0.13, 0.24, 0.51), 0.013, 420)


def _prop_shapes(k: Kit, i: int, s: float) -> float:
    """The ten things the company pushes around, `s` = their size, as they look on the floor. Returns the height of the top.
    0 crate · 1 mug · 2 stress ball · 3 duck · 4 ruler · 5 cabinet · 6 binder · 7 die · 8 cone · 9 the MVP parcel."""
    ink = '#3a2a1c'
    z4 = ((0, 0), (0, 90), (0, 180), (0, 270))
    if i == 0:
        a, h = s * 0.92, s * 0.86
        k.add('cardboard', box(a, h, a, s * 0.012, 2), color=grey(1.22).mul(1, 0.98, 0.94), grain='x')
        for sz in (-1, 1):  # the flaps meet under the tape
            k.add('cardboard', box(a * 0.985, s * 0.006, a / 2 - s * 0.006, s * 0.002, 1), at=(0, h / 2 + s * 0.002, sz * (a / 4 + s * 0.001)), color=grey(1.14).mul(1, 0.98, 0.94), grain='x')
        for sy in (1, -1):
            k.add('plastic', box(a * 1.006, s * 0.002, s * 0.135), at=(0, sy * (h / 2 + s * 0.0058), 0), color='#c08a4a')
        for sx in (-1, 1):
            k.add('plastic', box(s * 0.002, s * 0.17, s * 0.135), at=(sx * (a / 2 + s * 0.002), h / 2 - s * 0.079, 0), color='#c08a4a')
            k.add('plastic', prism(rrect(s * 0.22, s * 0.075, s * 0.036, 5), s * 0.002), at=(sx * (a / 2 + s * 0.0006), h * 0.16, 0), rot=(0, 90 * sx, 0), color='#17110c', cull=False)
        for ry in (0, 180):
            with k.frame(rot=(0, ry, 0)), k.frame(at=(0, 0, a / 2)):
                for o, c in ((0.70, 0.0085),):
                    k.add('paint', prism(rrect(s * o, s * 0.46, s * 0.02, 2), s * 0.0004, holes=[rrect(s * (o - 2 * c), s * (0.46 - 2 * c), s * 0.014, 2)]).drop('nz'), at=(0, -s * 0.10, s * 0.0008), color=ink, cull=False, uv='box', crevice=0)
                _let.text(k, 'Q3', s * 0.150, at=(0, s * 0.005, s * 0.0004), color=ink, weight=0.20)
                _let.text(k, 'SCOPE', s * 0.150, at=(0, -s * 0.205, s * 0.0004), color=ink, weight=0.20)
                for x in (0.27, 0.35):
                    _let.text(k, '↑', s * 0.085, at=(s * x, s * 0.245, s * 0.0004), color=ink, weight=0.17)
                _let.text(k, 'PARALLAX & PARTNERS', s * 0.030, at=(-s * 0.13, s * 0.245, s * 0.0004), color=ink, weight=0.15)
        with k.frame(rot=(0, 90, 0)), k.frame(at=(-s * 0.17, -s * 0.17, a / 2 + s * 0.0012), rot=(0, 0, 3)):
            k.add('paper', plane(s * 0.40, s * 0.30), color='#f4f0e6', cull=False)
            k.add('paint', plane(s * 0.40, s * 0.065), at=(0, s * 0.1175, s * 0.0006), color='#d5382c', cull=False, crevice=0)
            _let.text(k, 'PRIORITY', s * 0.036, at=(0, s * 0.1175, s * 0.0006), color='#f4f0e6')
            for j, bw in enumerate((3, 1, 2, 1, 1, 3, 2, 1, 3, 1, 2, 2, 1, 3)):
                k.add('paint', plane(s * 0.0042 * bw, s * 0.105), at=(s * (-0.155 + j * 0.0188), -s * 0.055, s * 0.0006), color='#1d1a17', cull=False, crevice=0)
            _let.text(k, 'TO: EVERYONE', s * 0.021, at=(-s * 0.02, s * 0.045, s * 0.0006), color='#1d1a17')
        return h / 2 + s * 0.006
    if i == 1:
        r, h = s * 0.34, s * 0.80
        k.add('gloss', lathe([(0, -h / 2), (r * 0.80, -h / 2), (r * 0.86, -h * 0.485), (r * 0.99, -h * 0.40), (r, -h * 0.34), (r, h * 0.47), (r * 0.985, h * 0.495), (r * 0.955, h / 2), (r * 0.925, h * 0.49), (r * 0.915, h * 0.45), (r * 0.91, h * 0.33)], 40, sharp=42), color='#f3efe6', uv='box')
        k.add('gloss', disc(r * 0.915, 36), at=(0, h * 0.345, 0), color='#2a140a', cull=False, uv='box')
        k.add('gloss', lathe([(r * 0.915, 0), (r * 0.80, 0.0005 * s)], 36), at=(0, h * 0.346, 0), color='#6b3d1e', cull=False, uv='box')
        k.add('gloss', lathe([(r + s * 0.0016, h * 0.325), (r + s * 0.0016, h * 0.405)], 40), color='#2a8f88', cull=False, uv='box')
        P = catmull([(r * 0.93, h * 0.29, 0), (r * 1.28, h * 0.335, 0), (r * 1.66, h * 0.20, 0), (r * 1.70, -h * 0.08, 0), (r * 1.42, -h * 0.29, 0), (r * 0.95, -h * 0.315, 0)], 5)
        k.add('gloss', sweep(rrect(s * 0.085, s * 0.052, s * 0.024, 3), P, up=(0, 0, 1)), color='#f3efe6')
        for yaw in (20, 200):
            text_round(k, 'P&P', s * 0.155, r, at=(0, -h * 0.02, 0), yaw=yaw, color='#26364d', weight=0.21, lift=s * 0.001)
            text_round(k, 'MEETING FUEL', s * 0.038, r, at=(0, -h * 0.19, 0), yaw=yaw, color='#2a8f88', weight=0.17, lift=s * 0.001)
        return h / 2
    if i == 2:
        R = s * 0.45
        k.add('rubber', sphere(R, 32, 18), color='#f3c93a', uv='seamless')
        e = [(x, y) for x, y in ellipse(R * 0.17, R * 0.30, 14)]
        for sg in (-1, 1):
            _on_ball(k, 'gloss', _fan(e), R, sg * 21, 12, '#4a3214', s * 0.0012)
            _on_ball(k, 'paint', _fan([(x * 0.34, y * 0.26) for x, y in e]), R, sg * 21 + 2, 17.5, '#fff6dc', s * 0.0024)
            _on_ball(k, 'paint', _fan(ellipse(R * 0.24, R * 0.13, 14)), R, sg * 37, -11, '#ef9f6a', s * 0.0012)
        _on_ball(k, 'gloss', _band_arc(R * 0.40, R * 0.062, 212, 328, 12), R, 0, 2, '#4a3214', s * 0.0012)
        k.add('rubber', torus(R + s * 0.0004, s * 0.0035, 48, 5).rot(x=90), color='#d8ab2a')  # mould seam
        g = lettering('SQUEEZE', s * 0.050, 0.17, seg=2, split=0.4)
        _on_ball(k, 'paint', g, R, 180, 0, '#b8862a', s * 0.0012)
        return R
    if i == 3:
        b, bk = _duck_geo()
        k.add('gloss', _scaled(b, s), color='#f6c62e', uv='seamless')
        k.add('gloss', _scaled(bk, s), color='#ee7f22', uv='seamless')
        for sg in (-1, 1):
            c = _V(0, 0.215, 0.115) * s
            u = _sph(sg * 33, 14) * _V(0.245, 0.235, 0.235) * s
            with k.frame(at=c + u * 0.965, rot=(-10, sg * 33, 0)):
                k.add('gloss', sphere(s * 0.037, 14, 8).scale(1, 1.25, 0.55), color='#1b1410')
                k.add('paint', disc(s * 0.0095, 8, axis='z'), at=(-sg * s * 0.008, s * 0.017, s * 0.0193), color='#ffffff', cull=False, crevice=0)
        return s * 0.475
    if i == 4:
        L, W, t = s * 1.32, s * 0.20, s * 0.034
        with k.frame(rot=(0, 0, 90)):
            k.add('birch', prism(round_poly([(-L / 2, -W / 2), (L / 2, -W / 2), (L / 2, W / 2), (-L / 2, W / 2)], s * 0.012, 2), t, s * 0.004, 2, holes=[[(x + L / 2 - s * 0.055, y) for x, y in ellipse(s * 0.036, s * 0.036, 14)]]), color='#f2e2c2', grain='x', uv='box')
            k.add('metal', box(L * 0.998, s * 0.008, t * 0.5, s * 0.001, 1), at=(0, -W / 2 - s * 0.002, 0), color='#c9ced4', grain='x')
            for sg in (1, -1):
                with k.frame(rot=(0, 0 if sg > 0 else 180, 0)), k.frame(at=(0, 0, t / 2 + s * 0.0006)):
                    for q in range(51):
                        tall = 0.055 if q % 10 == 0 else 0.040 if q % 5 == 0 else 0.026
                        k.add('paint', plane(s * 0.0032, s * tall), at=(-L * 0.46 + L * 0.88 * q / 50, -W / 2 + s * (0.006 + tall / 2), 0), color='#2b2119', cull=False, crevice=0)
                    for q in range(6):
                        _let.text(k, str(q * 10), s * 0.033, at=(-L * 0.46 + L * 0.88 * q / 5, -W / 2 + s * 0.088, 0), color='#2b2119', seg=1)
                    _let.text(k, 'APPROX.  30 CM  WHEN CONVENIENT', s * 0.026, at=(-s * 0.03, W * 0.27, 0), color='#b8362a', seg=1, weight=0.15)
        return L / 2
    if i == 5:
        w, h, d = s * 0.56, s * 1.0, s * 0.60
        c, c2 = '#8ea89c', '#7d978b'
        k.add('paint', box(w, h, d, s * 0.010, 2), color=c)
        k.add('plastic', plane(w - s * 0.05, h - s * 0.06), at=(0, 0, d / 2 + s * 0.0006), color='#101312', cull=False, uv='box')
        for q in range(3):
            y = h / 2 - s * 0.030 - (h - s * 0.06) / 3 * (q + 0.5)
            fh = (h - s * 0.06) / 3 - s * 0.010
            out = s * (0.055 if q == 1 else 0.0)  # one never closes
            with k.frame(at=(0, y, d / 2 + s * 0.012 + out)):
                k.add('paint', box(w - s * 0.060, fh, s * 0.024, s * 0.006, 2), color=c)
                if out:
                    k.add('paint', box(w - s * 0.09, fh * 0.8, out + s * 0.01), at=(0, 0, -out / 2 - s * 0.014), color=c2)
                k.add('metal', prism(rrect(s * 0.15, s * 0.070, s * 0.006, 1), s * 0.005, s * 0.001, 1, holes=[rrect(s * 0.128, s * 0.048, s * 0.003, 1)]).drop('nz'), at=(0, fh * 0.20, s * 0.014), color='#c9ced4')
                k.add('paper', plane(s * 0.13, s * 0.05), at=(0, fh * 0.20, s * 0.0128), color='#efe6cf', cull=False)
                _let.text(k, ('A-H', 'I-Q', 'R-Z')[q], s * 0.026, at=(0, fh * 0.20, s * 0.0132), color='#2b2119')
                k.add('plastic', prism(rrect(s * 0.17, s * 0.042, s * 0.010, 3), s * 0.002).drop('nz'), at=(0, -fh * 0.17, s * 0.0132), color='#121413', cull=False)
                k.add('metal', prism([(0, 0), (s * 0.016, -s * 0.004), (s * 0.017, -s * 0.015), (s * 0.013, -s * 0.015), (s * 0.011, -s * 0.008), (0, -s * 0.004)], s * 0.165, 0).rot(y=-90), at=(0, -fh * 0.17 + s * 0.019, s * 0.0128), color='#c9ced4')
        for sx in (-1, 1):
            k.add('paint', prism(rrect(d - s * 0.10, h - s * 0.12, s * 0.02, 3), s * 0.004, s * 0.0018, 1).drop('nz').rot(y=90 * sx), at=(sx * w / 2, 0, 0), color=c, uv='box')
        k.add('metal', cyl(s * 0.012, s * 0.010, seg=14, axis='z', bevel=s * 0.002), at=(w * 0.34, h / 2 - s * 0.052, d / 2 + s * 0.026), color='#d3d7db')
        return h / 2
    if i == 6:
        w, h, d = s * 0.23, s * 0.98, s * 0.86
        c = '#d9482f'
        for sx in (-1, 1):
            k.add('leather', box(s * 0.016, h, d, s * 0.005, 2), at=(sx * (w / 2 - s * 0.008), 0, 0), color=c)
        k.add('leather', box(w, h, s * 0.016, s * 0.006, 2), at=(0, 0, d / 2 - s * 0.006), color=c)
        k.add('paper', box(w - s * 0.050, h * 0.93, d * 0.86), at=(0, 0, 0.0), color='#efe9db')
        for j in range(5):  # dividers peep out
            k.add('paper', box(s * 0.0025, h * 0.93, d * 0.90), at=((j - 2) * s * 0.032, s * 0.002, -s * 0.004), color=('#e3a93a', '#2a8f88', '#efe9db', '#8ea89c', '#e3a93a')[j])
        with k.frame(at=(0, 0, d / 2 + s * 0.0025)):
            k.add('paper', plane(w * 0.74, h * 0.52), at=(0, h * 0.13, 0), color='#f4f0e6', cull=False)
            _let.text(k, 'SPECS', s * 0.105, at=(0, h * 0.13, s * 0.0004), rot=(0, 0, 90), color='#1d1a17', weight=0.2)
            k.add('plastic', disc(s * 0.050, 24, axis='z'), at=(0, -h * 0.32, s * 0.0004), color='#120d0b', cull=False, uv='box')
            k.add('metal', torus(s * 0.054, s * 0.0085, 28, 8).rot(x=90), at=(0, -h * 0.32, 0), color='#d3d7db')
        for sx in (-1, 1):
            with k.frame(at=(sx * w / 2, 0, 0), rot=(0, 90 * sx, 0)):
                k.add('paint', prism(rrect(d * 0.62, h * 0.60, s * 0.01, 1), s * 0.0004, holes=[rrect(d * 0.62 - s * 0.016, h * 0.60 - s * 0.016, s * 0.006, 1)]).drop('nz'), at=(0, 0, s * 0.0006), color='#f4e6d6', cull=False, uv='box', crevice=0)
                _let.text(k, 'SPECS', s * 0.115, at=(0, h * 0.10, 0), color='#f4e6d6', weight=0.2)
                _let.text(k, 'VERSION 9 OF 2', s * 0.032, at=(0, -h * 0.04, 0), color='#f4e6d6')
                for sy in (-1, 1):  # steel edge protectors
                    k.add('metal', box(d * 0.98, s * 0.012, s * 0.006, s * 0.001, 1), at=(0, sy * (h / 2 - s * 0.004), 0), color='#c9ced4', grain='x')
        return h / 2
    if i == 7:
        a = s * 0.72
        with k.frame(rot=(35, 45, 0)):
            k.add('gloss', box(a, a, a, a * 0.13, 4), color='#f1ece0')
            for rot, t, c in (((0, 0, 0), '1', '#2a8f88'), ((0, 90, 0), '2', '#d9482f'), ((-90, 0, 0), '3', '#2a8f88'), ((0, 180, 0), '13', '#d9482f'), ((0, -90, 0), '5', '#2a8f88'), ((90, 0, 0), '8', '#d9482f')):
                with k.frame(rot=rot), k.frame(at=(0, 0, a / 2)):
                    _let.text(k, t, a * 0.50, at=(0, a * 0.03, a * 0.0008), color=c, weight=0.24, seg=6)
                    _let.text(k, 'POINTS' if t != '1' else 'POINT', a * 0.055, at=(0, -a * 0.31, a * 0.0008), color='#8d8a82')
        return a * 0.80
    if i == 8:
        k.add('rubber', loft([[(x, y, -z) for x, z in rrect(q * s, q * s, s * r_, 4)] for y, q, r_ in ((-0.500 * s, 0.74, 0.10), (-0.462 * s, 0.76, 0.10), (-0.446 * s, 0.74, 0.10), (-0.436 * s, 0.62, 0.20))], sharp=35), color='#2b2c2e', uv='box')
        f = lambda y: s * (0.262 - (y + 0.435) * 0.218)
        k.add('rubber', lathe([(f(-0.435) + s * 0.022, -s * 0.437), (f(-0.40), -s * 0.40), (f(0.455), s * 0.455), (f(0.455) + s * 0.010, s * 0.462), (f(0.455) + s * 0.010, s * 0.486), (f(0.455) + s * 0.002, s * 0.496), (f(0.455) - s * 0.012, s * 0.496), (f(0.455) - s * 0.016, s * 0.44)], 36, sharp=35), color='#f0691e', uv='box')
        k.add('plastic', disc(f(0.455), 18), at=(0, s * 0.445, 0), color='#120b07', cull=False, uv='box')
        for y0, y1 in ((-0.150, 0.010), (0.130, 0.250)):
            k.add('paint', lathe([(f(y0) + s * 0.0022, y0 * s), (f(y1) + s * 0.0022, y1 * s)], 36), color='#e9eaea', cull=False, uv='box')
        text_round(k, 'MIND THE SCOPE', s * 0.034, f(-0.27) + s * 0.004, at=(0, -s * 0.27, 0), yaw=0, color='#4a1f0a', weight=0.18)
        return s * 0.496
    # 9: the MVP, gift-wrapped: smallest thing that anybody still believes in
    a = s * 0.80
    k.add('paper', box(a, a, a, a * 0.012, 2), color='#ea6a4c')
    k.add('paper', box(a * 1.03, a * 0.20, a * 1.03, a * 0.010, 2), at=(0, a * 0.402, 0), color='#e45c3e')
    for r_ in (0, 90):
        with k.frame(rot=(0, r_, 0)):
            k.add('velvet', box(a * 0.115, a * 1.012, a * 1.040), at=(0, a * 0.0, 0), color='#2a8f88', cull=False)
            k.add('velvet', box(a * 0.115, a * 0.006, a * 1.040), at=(0, a * 0.505, 0), color='#2a8f88')
    for q in range(6):  # the bow
        A = q * 60 + 12
        big = q % 2 == 0
        L, H = a * (0.30 if big else 0.22), a * (0.150 if big else 0.20)
        P = catmull([(0, 0, 0), (L * 0.45, H * 0.85, 0), (L * 0.95, H * 0.80, 0), (L, H * 0.25, 0), (L * 0.55, H * 0.02, 0), (0, 0.004 * a, 0)], 5)
        k.add('velvet', sweep(rrect(a * 0.105, a * 0.005), P, up=(0, 0, 1)), at=(0, a * 0.512, 0), rot=(0, A, 0), color='#2f9c94', cull=False)
    k.add('velvet', box(a * 0.10, a * 0.05, a * 0.10, a * 0.02, 2), at=(0, a * 0.535, 0), color='#2a8f88')
    for ry in (0, 90, 180, 270):
        with k.frame(rot=(0, ry, 0)), k.frame(at=(0, 0, a / 2)):
            for sx in (-1, 1):
                _let.text(k, 'MVP', a * 0.145, at=(sx * a * 0.275, -a * 0.13, a * 0.0008), color='#fbf3e4', weight=0.22, fit=a * 0.33)
                _flat_star(k, a * 0.062, (sx * a * 0.275, a * 0.12, a * 0.0014), '#fbe3a2')
                k.add('paint', plane(a * 0.27, a * 0.006), at=(sx * a * 0.275, -a * 0.26, a * 0.0012), color='#fbf3e4', cull=False, crevice=0)
                _let.text(k, 'PHASE 1 OF 1', a * 0.026, at=(sx * a * 0.275, -a * 0.31, a * 0.0008), color='#fbf3e4')
    return a * 0.56


def _face(u, v_, w_, rot):
    from kit.geo import _rot_matrix
    return _rot_matrix(*rot) @ _V(u, v_, w_)


def _scaled(g: Geo, s: float, *xyz) -> Geo:
    """Uniform scale that keeps field normals."""
    return g._like(g.v * s)


def _mobile_mark(k: Kit, w, h, d) -> None:
    """2: the atrium piece. The brand mark, two linked square hoops, turns slowly under the roof; the ten things the company
    pushes around hang from it, each one a little larger than the last."""
    col = k.accent('#2a8f88', '#2a8f88', '#2a8f88')
    top = h / 2
    y = _canopy(k, top, 0.05 * max(1.0, w / 3), 'metal', '#c9ced4')
    A = min(w, d) * 0.64
    ys = top - h * 0.24
    sec = max(0.018, A * 0.026)
    hoops = ((col, -0.14, 0.02), ('#e65a3f', 0.14, -0.02))
    tl = 21 * DEG  # the mark leans toward the people below

    def on(x, yy, z):
        return _V(x, ys + yy * math.cos(tl) - z * math.sin(tl), z * math.cos(tl) + yy * math.sin(tl))
    for i, (c, o, dy) in enumerate(hoops):
        P = [on((x + o * A), dy * A, z + o * A) for x, z in rrect(A, A, A * 0.17, 7)]
        k.add('paint', sweep(rrect(sec, sec * 1.6, sec * 0.18, 2), P, closed=True), color=c)
        for sx, sz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            q = on(sx * A * 0.45 + o * A, dy * A + sec * 0.8, sz * A * 0.45 + o * A)
            k.add('chrome', cyl(sec * 0.22, sec * 0.7, seg=8, bevel=0.001, bseg=1), at=q + _V(0, sec * 0.3, 0), color='#c9ced4')
            _wire(k, q + _V(0, sec * 0.6, 0), (0, y, 0), 0.0012 * max(1, w / 3), '#8a9097')
    s0, s1 = h * 0.105, h * 0.215
    order = (4, 1, 7, 3, 6, 2, 8, 5, 9, 0)
    spots = []
    for hoop in (0, 1):
        for u in np.linspace(0, 4, 24, endpoint=False):
            side, f = int(u), u - int(u)
            cx, cz = [(-0.5 + f, -0.5), (0.5, -0.5 + f), (0.5 - f, 0.5), (-0.5, 0.5 - f)][side]
            if abs(abs(cx) - 0.5) < 0.1 and abs(abs(cz) - 0.5) < 0.1:
                continue
            o, dy = hoops[hoop][1], hoops[hoop][2]
            spots.append(on((cx + o) * A, dy * A - sec * 0.8, (cz + o) * A))
    placed = []
    for n in range(9, -1, -1):  # the big ones choose first
        i = order[n]
        s = s0 + (s1 - s0) * n / 9
        best = None
        for p in spots:
            if abs(p[0]) > w / 2 - s * 0.7 or abs(p[2]) > d / 2 - s * 0.7:
                continue
            for t in ((0.0,) if n == 9 else (0.05, 0.2, 0.35, 0.5, 0.65)):
                yb = -h / 2 + s * 0.45 + 0.004 + t * h * 0.72
                if yb > p[1] - s * 0.85:
                    continue
                c = _V(p[0], yb, p[2])
                gap = min([min(np.linalg.norm(c - q) - (s + sq) * 0.60, np.linalg.norm((c - q)[[0, 2]]) - s * 0.35) for q, sq in placed] + [h * 0.4])
                wire = min([np.linalg.norm((c - q)[[0, 2]]) - (s if q[1] > yb else sq) * 0.62 for q, sq in placed] + [1.0])
                score = min(gap, wire * 1.3)
                if best is None or score > best[0] + 1e-9:
                    best = (score, c, p)
        _, c, p = best
        placed.append((c, s))
        with k.frame(at=c, rot=(0, (28, 20, -24, 40, -32, 14, 8, 24, 34, -16)[n], 0)):  # faces toward +Z, never quite straight
            tp = _prop_shapes(k, i, s)
        k.add('chrome', torus(max(0.006, s * 0.03), max(0.0012, s * 0.006), 12, 5).rot(x=90), at=(c[0], c[1] + tp + s * 0.02, c[2]), color='#c9ced4')
        _wire(k, (c[0], c[1] + tp + s * 0.045, c[2]), p, 0.0012 * max(1, w / 3), '#8a9097')


def _plane_model(k: Kit, s: float, c, c2) -> None:
    """Folded dart, nose toward +Z, about s long, hung by its balance point (origin)."""
    n, t = _V(0, 0, 0.5), 0
    keel = _V(0, -0.17, -0.42)
    kn = _V(0, -0.045, 0.28)
    P = {}
    for sx in (-1, 1):
        root0, root1 = _V(sx * 0.012, 0, 0.5), _V(sx * 0.022, 0.0, -0.46)
        tip = _V(sx * 0.36, 0.075, -0.44)
        wing = Geo([root0 * s, tip * s, root1 * s], [[0, 1, 2]] if sx < 0 else [[0, 2, 1]], sharp=20)
        fold = Geo([(root0 + (tip - root0) * 0.02) * s, (_V(sx * 0.03, 0.006, 0.47)) * s, (_V(sx * 0.115, 0.027, -0.45)) * s, (root1 + _V(0, 0.004, 0)) * s], [[0, 1, 2, 3]] if sx < 0 else [[0, 3, 2, 1]], sharp=20)
        body = Geo([root0 * s, root1 * s, keel * s], [[0, 1, 2]] if sx > 0 else [[0, 2, 1]], sharp=20)
        for g, cc in ((wing, c), (body, c)):
            k.add('paper', g.solidify(0.0016, 0), color=cc, uv='box')
        k.add('paper', fold.move(y=0.0022), color=lin(c2), uv='box', cull=False)


def _mobile_planes(k: Kit, w, h, d) -> None:
    """3: 'All Hands'. A flock of memos folded into darts, spiralling up from a plywood ring."""
    col = k.accent('#f2cf3c', '#f2cf3c', '#f2cf3c', '#f2cf3c')
    top = h / 2
    y = _canopy(k, top)
    R = min(w, d) / 2
    yr = top - min(0.35, h * 0.16)
    ro = R * 0.80
    g = lathe([(ro - 0.03, -0.007), (ro, -0.007), (ro, 0.007), (ro - 0.03, 0.007), (ro - 0.03, -0.007)], 64, sharp=40)
    k.add('ply', g, at=(0, yr, 0), color='#f0dfc0', uv='keep')
    for i in range(3):
        a = (i * 120 + 25) * DEG
        q = _V(math.cos(a) * (ro - 0.015), yr + 0.007, math.sin(a) * (ro - 0.015))
        _wire(k, q, (0, y, 0), 0.001)
        k.add('metal', cyl(0.005, 0.008, seg=8), at=q + _V(0, 0.003, 0), color='#3a3f46')
    n = max(9, min(30, round(17 * (R / 1.2) ** 0.5 * (h / 2.0))))
    for i in range(n):
        t = i / (n - 1)
        a = (i * 360 / 7.4 + 15) * DEG
        r = ro * (0.985 if i % 3 else 0.62)
        s = (0.46 - 0.18 * t) * min(1.6, R / 1.2) * k.r(0.92, 1.08)
        yy = -h / 2 + s * 0.28 + 0.012 + (yr - 0.16 + h / 2 - s * 0.2) * t ** 0.92
        r = min(r, R - s * 0.45)
        p = _V(math.cos(a) * r, yy, math.sin(a) * r)
        yaw = -math.degrees(a)
        with k.frame(at=p, rot=(k.r(-18, -5), yaw, k.r(12, 24))):
            memo = i % 3 == 0
            c = col if memo else lin('#f1eee6').shade(k.r(0.9, 1.0))
            _plane_model(k, s, c, c.shade(0.86) if memo else c.shade(0.82))
        # the thread meets the ring or a cross wire
        rr = ro - 0.015
        q = _V(math.cos(a) * min(r, rr), yr - 0.007, math.sin(a) * min(r, rr))
        if r < rr * 0.9:
            q[1] = yr
        _wire(k, p, q, 0.0007, '#b9bdc2')
    for i in range(3):  # spokes for the inner flight
        a = (i * 60 + 10) * DEG
        u = _V(math.cos(a), 0, math.sin(a)) * (ro - 0.02)
        k.add('metal', rod(u + _V(0, yr, 0), -u + _V(0, yr, 0), 0.0016, 5), color='#4a4f55')


def _mobile_anamorph(k: Kit, w, h, d) -> None:
    """4: loose arcs and bars at every depth. From one spot, 5.5 m in front at the height of its centre, they close into
    three clean rings round a square."""
    col = k.accent(*(['#ef5da0'] * 5))
    pal = [col, lin('#2c50c9'), lin('#f08a24'), lin('#59c3a0')]
    top = h / 2
    D = 2.3 * max(w, 2.4)  # viewer
    E = _V(0, 0, D)
    y1 = top - 0.03
    # ceiling plate: slim cross of flat steel, threads tie to it
    for yaw in (45, -45):
        k.add('paint', box(min(w, d) * 1.28, 0.012, 0.03, 0.002, 1), at=(0, top - 0.02 - (0.0 if yaw > 0 else 0.013), 0), rot=(0, yaw, 0), color='#26292d')
    k.add('paint', cyl(0.05, 0.016, seg=24, bevel=0.003), at=(0, top - 0.008, 0), color='#26292d')
    R = (min(w, h) / 2 - 0.05) / (1 + (d / 2) / D)
    cy = -h / 2 + R * (1 + (d / 2) / D) + 0.02

    def place(p2, z):
        """Point of the flat design (in the plane z = 0) moved along the line of sight to depth z."""
        f = (D - z) / D
        return p2 * f

    def piece(outline, z, c, tie, tn=0.010):
        f = (D - z) / D
        o = [(x * f, cy + y * f) for x, y in outline]
        k.add('paint', prism(o, tn, 0.0018, 1), at=(0, 0, z), color=c, uv='box')
        for x, y in tie:
            q = _V(x * f, cy + y * f, z)
            _wire(k, q, (q[0], top - 0.02, z), 0.0008, '#9aa0a6')
            k.add('metal', cyl(0.0035, 0.012, seg=8), at=q + _V(0, 0.004, 0), color='#c9ced4')

    def ring(r, wd, a0, a1):
        n = max(3, int((a1 - a0) / 7.5))
        return arc_pts(0, 0, r, a0, a1, n) + arc_pts(0, 0, r - wd, a1, a0, n)

    dz = d / 2 - 0.06
    zs = [0.92, -0.55, 0.18, -0.95, 0.62, -0.22, -0.78, 0.40, 0.02, -0.40, 0.80, -0.62]
    q = 0
    for ri, (r, wd, cuts, off) in enumerate(((R, R * 0.15, 5, 12), (R * 0.78, R * 0.13, 4, 50), (R * 0.58, R * 0.11, 3, 95))):
        for i in range(cuts):
            a0 = off + i * 360 / cuts
            a1 = a0 + 360 / cuts
            m0 = (a0 + a1) / 2
            # tie where the arc is highest
            c_ = [((r - wd * 0.3) * math.cos(a * DEG), (r - wd * 0.3) * math.sin(a * DEG)) for a in np.linspace(a0 + 6, a1 - 6, 9)]
            c_.sort(key=lambda t: -t[1])
            tie = [c_[0], max(c_[1:6], key=lambda t: abs(t[0] - c_[0][0]))]
            piece(ring(r, wd, a0, a1), zs[q % 12] * dz, pal[(ri + i) % 4], tie)
            q += 1
    s = R * 0.30
    piece([(-s, -s), (0, -s), (0, s), (-s, s)], 0.5 * dz, lin('#f3eee4'), [(-s * 0.7, s), (-s * 0.2, s)])
    piece([(0, -s), (s, -s), (s, s), (0, s)], -0.7 * dz, lin('#26292d'), [(s * 0.7, s), (s * 0.2, s)])


@_story('mobile', budget=25000, hangs=True)
def mobile(k: Kit) -> None:
    """Hangs from the top of its box. 0 = balanced steel blades (`color` = the largest) · 1 = brass hoops with stone and glazed
    balls (`color` = one ball) · 2 = the brand mark with the ten props, for the atrium (`color` = one hoop) · 3 = flock of paper
    darts (`color` = every third) · 4 = coloured arcs that close into rings from 2.3 × width in front (`color` = a quarter)."""
    w, h, d = k.w, k.h, k.d
    k.gap = 0.32 * max(w, d)  # it hangs: nobody walks into the empty corners of its box
    v = k.v % 5
    if v == 0:
        pal = [k.accent('#e65a3f'), lin('#2a8f88'), lin('#e3a93a'), lin('#26364d'), lin('#efe9dd')]
        low = _arm(0.74, 0.12, _leaf('half', 0.36, 2, 0), _arm(0.56, 0.10, _leaf('ell', 0.25, 3, 60), _leaf('disc', 0.19, 4, 10)))
        right = _arm(1.15, 0.13, _leaf('quad', 0.46, 3, 25), _arm(0.95, 0.12, _leaf('fin', 0.42, 1, 40), low))
        left = _arm(0.86, 0.10, _leaf('disc', 0.60, 0, -20), _arm(0.60, 0.10, _leaf('fin', 0.27, 2, 80), _leaf('quad', 0.22, 4, -30)))
        tree = _arm(1.35, 0.16, left, right, 0.06)
        _mobile_blades(k, w, h, d, pal, tree)
    elif v == 1:
        _mobile_orbit(k, w, h, d)
    elif v == 2:
        _mobile_mark(k, w, h, d)
    elif v == 3:
        _mobile_planes(k, w, h, d)
    else:
        _mobile_anamorph(k, w, h, d)


# ═════════════════════════════ card catalogue ═════════════════════════════

WORDS = ('AGENDA', 'ALIGN', 'ASAP', 'ASKS', 'AUDIT', 'BANDWIDTH', 'BASELINE', 'BLAME', 'BLOCKERS', 'BUDGET', 'BUY-IN', 'CC', 'CHURN', 'CLOSURE', 'CREEP', 'DEADLINES', 'DEEP DIVE',
         'DELAYS', 'EGO', 'EOD', 'EPICS', 'EXCUSES', 'FINAL', 'FINAL V2', 'FINAL V3', 'FORECAST', 'FUNNEL', 'FYI', 'GOALS', 'GOSSIP', 'GROWTH', 'HEADCOUNT', 'HINDSIGHT', 'HOLISTIC', 'IMPACT', 'INBOX',
         'JARGON', 'KPI', 'KUDOS', 'LEVERAGE', 'LOST', 'LUNCH', 'MEMOS', 'METRICS', 'MISC', 'MISC 2', 'NEXT STEPS', 'NOISE', 'OPTICS', 'OWNERS', 'PIVOT', 'POLICY', 'QUORUM', 'RED TAPE', 'RISKS',
         'ROADMAP', 'SCOPE', 'SILOS', 'SPRINT', 'STATUS', 'SYNERGY', 'TBC', 'TBD', 'TOUCH BASE', 'URGENT', 'VALUE', 'VISION', 'WINS', 'WISHES', 'YAK', 'ZERO')


def _card_pull(k: Kit, word: str, slot, col, s=1.0, skew=0.0) -> None:
    """Cast label frame with a finger lip and the knob of the card rod, on the XY plane."""
    k.add(slot, prism(rrect(0.066 * s, 0.040 * s, 0.005 * s, 2), 0.0019, holes=[rrect(0.053 * s, 0.024 * s, 0.002, 1)]).drop('nz'), at=(0, 0.012 * s, 0.00095), color=col, uv='box')
    for sx in (-1, 1):
        k.add('metal', disc(0.0014 * s, 6, axis='z'), at=(sx * 0.0298 * s, 0.012 * s, 0.0021), color='#6d5f42' if slot == 'brass' else '#7d838a', cull=False, crevice=0, uv='box')
    k.add('paper', plane(0.055 * s, 0.026 * s), at=(0, 0.012 * s, 0.0004), color='#efe6cf', cull=False, crevice=0)
    text(k, word, 0.0098 * s, at=(0, 0.012 * s, 0.0006), rot=(0, 0, skew), color='#2b2420', fit=0.045 * s, seg=1, weight=0.16)
    # cast finger lip: a shell that curls down and in, narrower at its root
    lip = [(0.0008, -0.0072), (0.0068, -0.0084), (0.0116, -0.0128), (0.0130, -0.0192)]
    wd = (0.0150, 0.0158, 0.0166, 0.0156)
    G = np.array([[(x * b * s, y * s - 0.0012 * s * x * x, z * s) for x in (-1.0, 0.0, 1.0)] for (z, y), b in zip(lip, wd)])[::-1]
    k.add(slot, sheet(G, 80, soft=True).solidify(0.0014 * s, -1).shade(50, True), color=col, uv='box')


def _card_front(k: Kit, w, h, word, style, col, open_=0.0, depth=0.36, skew=0.0) -> None:
    """One drawer front on the plane z = 0 (its face stands 1.2 mm proud); open drawers show their cards."""
    t = 0.016
    with k.frame(at=(0, 0, open_)):
        if style == 'steel':
            k.add('paint', box(w, h, t, 0.0024, 2).drop('nz' if not open_ else ''), at=(0, 0, 0.0012 - t / 2), color=col)
            with k.frame(at=(0, 0, 0.0012)):
                _card_pull(k, word, 'metal', '#c3c8cd', skew=skew)
        elif style == 'ply':
            k.add('paint', box(w, h, t, 0.0012, 1).drop('nz' if not open_ else ''), at=(0, 0, 0.0012 - t / 2), color=col, faces=None)
            k.add('plastic', disc(0.0135, 18, axis='z'), at=(0, h * 0.24, 0.0016), color='#0c0c0d', cull=False, crevice=0, uv='box')
            k.add('ply', lathe([(0.0165, 0.0), (0.0158, 0.0007), (0.0135, -0.0002)], 18, sharp=60).rot(x=90), at=(0, h * 0.24, 0.0012), color='#efdcb8', uv='keep', cull=False)
            k.add('paper', plane(min(0.075, w * 0.6), 0.021), at=(0, -h * 0.20, 0.0017), rot=(0, 0, skew), color='#f4f0e6', cull=False, crevice=0)
            text(k, word, 0.0092, at=(0, -h * 0.20, 0.0020), rot=(0, 0, skew), color='#26364d', fit=min(0.066, w * 0.52), seg=1)
        else:
            g = box(w, h, t, 0.0022, 1)
            k.add(style, g.drop('nz' if not open_ else ''), at=(0, 0, 0.0012 - t / 2), color=grey(k.r(0.86, 1.1)) if col is None else col, grain='x')
            with k.frame(at=(0, 0.002, 0.0012)):
                _card_pull(k, word, 'brass', grey(k.r(0.72, 0.95)), min(1.0, w / 0.105), skew)
            k.add('brass', lathe([(0.0040, 0.001), (0.0074, 0.006), (0.0062, 0.0108), (0, 0.0118)], 12, sharp=60).rot(x=90), at=(0, -h / 2 + 0.014, 0.0012), color='#b59c6e', uv='box')
        if open_:
            bd = open_ + 0.02
            iw, ih = w - 0.012, h * 0.62
            side = 'metal' if style == 'steel' else 'birch'
            sc = '#aab0b5' if style == 'steel' else '#e8d3ab'
            for sx in (-1, 1):
                k.add(side, box(0.008, ih, bd), at=(sx * (iw / 2 - 0.004), -h * 0.12, 0.0012 - t - bd / 2), color=sc, grain='z')
            k.add(side, box(iw, 0.005, bd), at=(0, -h * 0.12 - ih / 2, 0.0012 - t - bd / 2), color=sc, grain='z')
            # the cards: a packed block, a few loose ones fanned at the front, coloured guides
            cw, ch = iw - 0.024, h * 0.70
            cb = bd - 0.045
            k.add('paper', box(cw, ch, cb).drop('ny'), at=(0, -h * 0.12 - ih / 2 + 0.004 + ch / 2, 0.0012 - t - 0.045 - cb / 2), color='#ded2b4')
            n = max(6, int(cb / 0.011))
            for i in range(n):
                z = 0.0012 - t - 0.043 - cb * i / n
                tab = i % 6 == 2
                hh = ch * (1.0 + k.r(0.0, 0.03)) + (0.012 if tab else 0)
                cc = k.choice(('#e65a3f', '#2a8f88', '#e3a93a')) if tab else k.choice(('#efe6cf', '#e8dcc0', '#f2ecdc'))
                ww = cw * (0.34 if tab else 1.0)
                k.add('paper', box(ww, hh, 0.0008), at=((k.ri(-1, 1) * cw * 0.3 if tab else k.r(-0.001, 0.001)), -h * 0.12 - ih / 2 + 0.004 + hh / 2, z), rot=(k.r(1, 7), 0, 0), color=cc, crevice=0.6)
            lean = -h * 0.12 - ih / 2 + 0.004
            for i, a in enumerate((16, 24)):
                k.add('paper', box(cw, ch, 0.0007).move(y=ch / 2), at=(0, lean, 0.0012 - t - 0.020 - i * 0.009), rot=(-a * 0.6, 0, k.r(-1, 1)), color='#f0e8d2')


@_story('cardCatalog', budget=20000)  # 6 × 9 drawers with their own labels: 16k; the widest cabinets 19k
def card_catalog(k: Kit) -> None:
    """Index of everything that was ever discussed. 0 = oak on a stand with a writing slide · 1 = walnut to the floor with a
    cornice · 2 = 1950s steel, `color` = paint · 3 = plywood with painted fronts, `color` = every third front."""
    w, h, d = k.w, k.h, k.d
    v = k.v % 4
    col = k.accent('#c98a3c', '#7a2e22', '#70867a', '#ef5da0')
    wood = ('oak', 'walnut', 'paint', 'birch')[v]
    tone = (None, None, col, None)[v]
    tint = WHITE if v != 2 else col
    zf = d / 2 - 0.022  # drawer faces; the pulls fill the rest
    pull_open = 0.17
    k.overflow[4] = pull_open + 0.01  # one drawer stands open
    with k.frame(at=(0, k.y0, 0)):
        tall = h > 0.95
        base = {0: min(0.46, h * 0.37) if tall else 0.07, 1: 0.09, 2: 0.14 if tall else 0.06, 3: 0.12 if tall else 0.05}[v]
        topt = {0: 0.026, 1: 0.05, 2: 0.012, 3: 0.021}[v]
        slide = 0.034 if v == 0 and tall else 0.0
        frame = 0.021 if v != 2 else 0.013
        H = h - base - topt
        dh0 = 0.112 if v != 3 else 0.150
        cw0 = 0.150 if v != 3 else 0.190
        f_ = max(1.0, math.sqrt((w - 2 * frame) * (H - 2 * frame - slide) / (cw0 * dh0) / 60))  # wide cabinets get bigger drawers, not hundreds
        cols = max(2, round((w - 2 * frame) / (cw0 * f_)))
        rows = max(2, round((H - 2 * frame - slide) / (dh0 * f_)))
        rail = 0.013 if v in (0, 1) else 0.004
        cw = (w - 2 * frame - rail * (cols - 1)) / cols
        rh = (H - 2 * frame - slide - rail * (rows - 1)) / rows
        # body: sides as frame and panel, back, front lattice in one piece with dark openings behind the fronts
        depth = zf + d / 2 - 0.004
        zc = -d / 2 + 0.004 + depth / 2
        if v in (0, 1):
            for sx in (-1, 1):
                k.add(wood, box(0.018, H, depth), at=(sx * (w / 2 - 0.013), base + H / 2, zc), grain='y', color='#e9e2d8')
                for yy, hh in ((base + H - 0.04, 0.08), (base + 0.045, 0.09)):
                    k.add(wood, box(0.0075, hh, depth - 0.14, 0.002, 1), at=(sx * (w / 2 - 0.0038), yy, zc), grain='z')
                for zz in (-1, 1):
                    k.add(wood, box(0.0075, H, 0.07, 0.002, 1), at=(sx * (w / 2 - 0.0038), base + H / 2, zc + zz * (depth / 2 - 0.035)), grain='y')
        else:
            slot = 'paint' if v == 2 else 'birch'
            for sx in (-1, 1):
                k.add(slot, box(frame, H, depth, 0.002 if v == 2 else 0.0008, 1), at=(sx * (w / 2 - frame / 2), base + H / 2, zc), grain='y', color=tint, faces=None if v == 2 else {'pz': 'ply'})
            if v == 2:
                for sx in (-1, 1):  # pressed panel
                    k.add('paint', prism(rrect(depth - 0.08, H - 0.08, 0.012, 3), 0.0016, 0.0007, 1).drop('nz').rot(y=90 * sx), at=(sx * (w / 2 + 0.0002), base + H / 2, zc), color=col, uv='box')
        k.add(wood if v != 2 else 'paint', box(w - 0.02, H - 0.004, 0.008), at=(0, base + H / 2, -d / 2 + 0.006), color=tint if v == 2 else '#cfc6ba', grain='y')
        k.add(wood if v != 2 else 'paint', box(w - 0.02, frame, depth - 0.01), at=(0, base + frame / 2, zc), color=tint, grain='x')
        # rails and stiles of the front
        fz = zf - 0.010
        for r in range(rows + 1):
            y = base + frame + slide + r * (rh + rail) - rail / 2
            hh = rail if 0 < r < rows else frame
            y = y if 0 < r < rows else (base + frame / 2 + (slide if r == 0 else 0) if r == 0 else base + H - frame / 2)
            k.add(wood, box(w - (0.028 if v in (0, 1) else 2 * frame), hh, 0.02, 0.0012, 1).drop('nz'), at=(0, y, fz), color=tint, grain='x')
        for c in range(1, cols):
            x = -w / 2 + frame + c * (cw + rail) - rail / 2
            k.add(wood, box(rail, H - 2 * frame - slide, 0.019, 0.0012, 1).drop('nz ny py'), at=(x, base + frame + slide + (H - 2 * frame - slide) / 2, fz - 0.0006), color=tint, grain='y')
        k.add('plastic', plane(w - 0.04, H - 0.02), at=(0, base + H / 2, zf - 0.024), color='#0b0a09', uv='box', crevice=0, cull=False)
        # drawers
        N = rows * cols
        oc, or_ = min(cols - 1, max(1, cols * 2 // 3)), min(rows - 1, max(0, int(rows * 0.68)))
        for c in range(cols):
            for r in range(rows):
                x = -w / 2 + frame + cw / 2 + c * (cw + rail)
                y = base + frame + slide + rh / 2 + r * (rh + rail)
                idx = c * rows + (rows - 1 - r)
                word = WORDS[min(len(WORDS) - 1, int((idx + 0.5) * len(WORDS) / N))]
                opened = pull_open if (c == oc and r == or_) else (k.r(0.004, 0.011) if k.r() < 0.12 else k.r(0, 0.0008))
                st = ('oak', 'walnut', 'steel', 'ply')[v]
                cc = tone.shade(k.r(0.97, 1.04)) if v == 2 else None
                if v == 3:
                    cc = (col, lin('#f1ece1'), lin('#f1ece1'), lin('#2c50c9'), lin('#f1ece1'), lin('#59c3a0'))[(idx * 7 + c * 2) % 6]
                with k.frame(at=(x, y, zf + (opened if opened < 0.02 else 0))):
                    _card_front(k, cw - 0.0022, rh - 0.0022, word, st, cc, opened if opened > 0.02 else 0.0, skew=k.r(-1.2, 1.2) if k.r() < 0.8 else k.r(-5, 5))
        # top
        if v == 0:
            k.add('oak', slab(w, topt, d, 0.004, 0.008, under=(0.006, 0.008)), at=(0, h - topt / 2, 0), grain='x')
        elif v == 1:
            k.add('walnut', slab(w, 0.022, d, 0.003, 0.005), at=(0, h - 0.011, 0), grain='x')
            prof = [(0, 0), (0.004, 0), (0.006, 0.006), (0.012, 0.012), (0.020, 0.018), (0.021, 0.028), (0, 0.028)]
            path = [(w / 2 - 0.024, h - 0.05, -d / 2 + 0.002), (w / 2 - 0.024, h - 0.05, d / 2 - 0.024), (-w / 2 + 0.024, h - 0.05, d / 2 - 0.024), (-w / 2 + 0.024, h - 0.05, -d / 2 + 0.002)]
            k.add('walnut', _moulding(prof, path), grain=None)
            k.add('brass', box(w - 0.036, 0.003, d - 0.03), at=(0, h - 0.0515, 0.0), color='#b9a070', grain='x')
        elif v == 2:
            k.add('paint', slab(w, topt, d, 0.006, 0.003), at=(0, h - topt / 2, 0), color=col.shade(0.92))
        else:
            k.add('birch', slab(w, topt, d, 0.002, 0.0012), at=(0, h - topt / 2, 0), grain='x', faces={s_: 'ply' for s_ in ('px', 'nx', 'pz', 'nz')})
        # stands
        if v == 0 and tall:
            n = 2 if w < 1.5 else 3
            for i in range(n):
                x = -w / 2 + 0.030 + (w - 0.06) * i / (n - 1)
                for sz in (-1, 1):
                    z = sz * (d / 2 - 0.034)
                    rings = [[(x + a, y, z - b) for a, b in rrect(s_, s_, 0.002, 1)] for y, s_ in ((0.010, 0.030), (base * 0.62, 0.044), (base, 0.044))]
                    k.add('oak', loft(rings, sharp=30), grain='y', uv='box')
                    with k.frame(at=(x, 0, z)):
                        hw.glide(k, 0.013, 0.011)
            for sz in (-1, 1):
                k.add('oak', box(w - 0.10, 0.062, 0.018, 0.0015, 1), at=(0, base - 0.033, sz * (d / 2 - 0.036)), grain='x')
            for sx in (-1, 1):
                k.add('oak', box(0.018, 0.062, d - 0.11, 0.0015, 1), at=(sx * (w / 2 - 0.032), base - 0.033, 0), grain='z')
                k.add('oak', box(0.020, 0.026, d - 0.10, 0.0015, 1), at=(sx * (w / 2 - 0.030), base * 0.34, 0), grain='z')
            k.add('oak', box(w - 0.075, 0.026, 0.022, 0.0015, 1), at=(0, base * 0.34, -0.01), grain='x')
            # writing slide, left half open since 1987
            y = base + frame + slide / 2 - 0.001
            sw = min(0.46, w * 0.5)
            k.add('plastic', plane(w - 2 * frame, slide - 0.012), at=(0, y, fz + 0.006), color='#0b0a09', uv='box', crevice=0, cull=False)
            for i, x in enumerate((-w / 4 + frame / 4, w / 4 - frame / 4)):
                o = 0.055 if i == 0 else 0.0
                k.add('oak', box(w / 2 - frame - 0.004, slide - 0.016, 0.22, 0.002, 1), at=(x, y, zf - 0.11 + o), grain='x')
                with k.frame(at=(x, y, zf + o)):
                    k.add('brass', lathe([(0.0035, 0), (0.0035, 0.004), (0.008, 0.007), (0.007, 0.012), (0, 0.0135)], 12, sharp=50).rot(x=90), color='#b59c6e', uv='box')
        elif v == 2:
            k.add('paint', box(w - 0.06, base - 0.02, d - 0.09), at=(0, (base - 0.02) / 2 + 0.018, -0.012), color='#1f2122')
            for sx in (-1, 1):
                for sz in (-1, 1):
                    with k.frame(at=(sx * (w / 2 - 0.07), 0, sz * (d / 2 - 0.08))):
                        hw.glide(k, 0.02, 0.016, stem=0.006)
            k.add('metal', box(w - 0.058, 0.010, 0.003), at=(0, base - 0.012, d / 2 - 0.0565), color='#aeb4ba', grain='x')
        elif v == 3:
            for sx in (-1, 1):
                for sz in (-1, 1):
                    with k.frame(at=(sx * (w / 2 - 0.06), base, sz * (d / 2 - 0.075))):
                        hw.turned_leg(k, base, 0.017, 0.012, 'birch', '#f0dfc0', C.brass, tilt=(sx * 7, sz * 7), seg=14)
        else:
            k.add(wood, box(w - 0.012, base - 0.004, d - 0.03, 0.003, 1), at=(0, base / 2, -0.008), grain='x', color='#d8d0c6')
            if v == 1:
                k.add('walnut', box(w, 0.016, d - 0.018, 0.005, 2), at=(0, base - 0.006, -0.008), grain='x')


# ═════════════════════════════ library ladder ═════════════════════════════

@_story('libraryLadder', budget=9500)
def library_ladder(k: Kit) -> None:
    """Leans from +Z (floor wheels) to a rail along the back edge; wide boxes get a longer rail, not a wider ladder.
    0 = oak and brass · 1 = blackened steel tube with walnut treads · 2 = painted wood (`color`) with chromed fittings."""
    w, h, d, v = k.w, k.h, k.d, k.v % 3
    col = k.accent('#7b2f28', '#7b2f28', '#1f4f45')
    metal = ('brass', 'brass', 'chrome')[v]
    mc = (WHITE, '#b89f73', '#c9ced4')[v]
    k.gap = 0.03
    lw = min(0.50, w - 0.05) if w < 0.8 else 0.52
    x0 = 0.0 if w < 0.8 else (-w / 2 + lw / 2 + 0.1 + (w - lw - 0.2) * 0.62)
    with k.frame(at=(0, k.y0, 0)):
        ry = h - min(0.16, h * 0.08)
        rz = -d / 2 + 0.062
        rr = 0.0135
        # rail on stand-offs with ball ends
        k.add(metal, cyl(rr, w - 0.03, seg=18, axis='x', caps='none'), at=(0, ry, rz), color=mc, grain='x')
        for sx in (-1, 1):
            k.add(metal, sphere(0.019, 16, 10), at=(sx * (w / 2 - 0.019), ry, rz), color=mc)
            k.add(metal, cyl(0.0165, 0.008, seg=16, axis='x', bevel=0.0015), at=(sx * (w / 2 - 0.036), ry, rz), color=mc)
        nb = max(2, math.ceil(w / 1.1) + 1)
        for i in range(nb):
            x = -w / 2 + 0.075 + (w - 0.15) * i / (nb - 1)
            zz = -d / 2 + 0.002
            k.add(metal, lathe([(0.026, 0), (0.026, 0.004), (0.022, 0.007), (0.010, 0.009), (0.008, 0.013)], 18, sharp=40).rot(x=90), at=(x, ry - 0.03, zz), color=mc)
            P = fillet([(x, ry - 0.03, zz + 0.008), (x, ry - 0.03, rz), (x, ry - rr * 0.8, rz)], 0.018, 5)
            k.add(metal, tube(P, 0.0075, 10, smooth=0), color=mc)
            for a in (45, 165, 285):
                with k.frame(at=(x + 0.018 * math.cos(a * DEG), ry - 0.03 + 0.018 * math.sin(a * DEG), zz + 0.0062)):
                    hw.screw(k, 0.0028, 'flat', '#8d7b56' if v < 2 else hw.ZINC)
        # geometry of the lean
        a = _V(0, 0.062, d / 2 - 0.055)
        b = _V(0, h - 0.007, rz + 0.062)
        u = (b - a) / np.linalg.norm(b - a)
        lean = math.degrees(math.atan2(a[2] - b[2], b[1] - a[1]))
        Ls = float(np.linalg.norm(b - a))
        n = max(4, round((h - 0.2) / 0.265))
        sx_ = lw / 2 - 0.014
        with k.frame(at=(x0, 0, 0)):
            for sx in (-1, 1):
                if v == 1:
                    k.add('paint', bar(a + _V(sx * sx_, 0, 0), b + _V(sx * sx_, 0, 0), 0.025, 0.05, 0.004, up=(0, 0, 1)), color='#1d1f22')
                else:
                    o = [(-0.040, 0), (0.040, 0), (0.040, Ls - 0.04), (0.022, Ls), (-0.022, Ls), (-0.040, Ls - 0.04)]
                    g = prism(round_poly(o, [0.02, 0.02, 0.02, 0.012, 0.012, 0.02], 3), 0.026, 0.003, 2).rot(y=-90)
                    # local: x thickness, y along, z depth → tilt back
                    g = g.rot(x=-lean)
                    k.add('oak' if v == 0 else 'paint', g, at=a + _V(sx * sx_, 0, 0), color=WHITE if v == 0 else col, grain='y', uv='box')
            iw = 2 * sx_ - (0.024 if v == 1 else 0.026)
            for i in range(n):
                t = (i + 0.72) / (n + 0.1)
                p = a + (b - a) * t
                td = 0.105 if i < n - 1 else 0.15
                wood = ('oak', 'walnut', 'birch')[v]
                k.add(wood, box(iw + 0.001, 0.022, td, 0.003, 2), at=(0, p[1], p[2] + 0.006), grain='x', color=grey(k.r(0.9, 1.06)) if v < 2 else '#ecdcc0')
                if v == 0:  # worn brass nosing
                    k.add('brass', prism([(0, 0), (0.0, -0.014), (0.0014, -0.014), (0.0014, 0.0014), (-0.022, 0.0014), (-0.022, 0)], iw - 0.004, 0).rot(y=-90), at=(0, p[1] + 0.011, p[2] + 0.006 + td / 2), color=grey(0.85), grain='x', uv='box')
                    for q in range(3):
                        k.add('metal', disc(0.0024, 7), at=((q - 1) * iw * 0.4, p[1] + 0.0127, p[2] + 0.006 + td / 2 - 0.012), color='#6d5f42', cull=False, crevice=0, uv='box')
                elif v == 1:
                    for s_ in (-1, 1):
                        k.add('paint', box(0.003, 0.03, td * 0.8), at=(s_ * (iw / 2 - 0.0015), p[1] - 0.024, p[2] + 0.006), color='#1d1f22')
                        k.add('paint', box(0.03, 0.003, td * 0.8), at=(s_ * (iw / 2 - 0.016), p[1] - 0.0125, p[2] + 0.006), color='#1d1f22')
                else:  # anti-slip inlays
                    for q in (-1, 1):
                        k.add('rubber', box(iw * 0.86, 0.0012, 0.012), at=(0, p[1] + 0.0113, p[2] + 0.006 + q * td * 0.22), color=C.rubber)
                for s_ in (-1, 1):  # through bolts with cups
                    with k.frame(at=(s_ * (lw / 2 - (0.0015 if v == 1 else 0.001)), p[1], p[2] + 0.004), rot=(0, 90 * s_, 0)):
                        if v == 1:
                            hw.screw(k, 0.0048, 'pan', '#7d838a')
                        else:
                            k.add(metal, lathe([(0.0085, 0), (0.0075, 0.0022), (0.0045, 0.003), (0, 0.003)], 12, sharp=40).rot(x=90), color=mc, uv='box')
            # threaded tie rods under two treads
            for i in (1, n - 2):
                p = a + (b - a) * ((i + 0.72) / (n + 0.1))
                k.add('metal', cyl(0.004, iw, seg=8, axis='x', caps='none'), at=(0, p[1] - 0.017, p[2]), color='#8f959b')
            # hooks: forks with a grooved roller on the rail
            for sx in (-1, 1):
                X = sx * (lw / 2 - 0.045)
                k.add(metal, cyl(0.021, 0.020, seg=18, axis='x', bevel=0.004), at=(X, ry + rr + 0.019, rz), color=mc)
                k.add('metal', cyl(0.005, 0.052, seg=8, axis='x', bevel=0.001, bseg=1), at=(X, ry + rr + 0.019, rz), color='#8d7b56' if v < 2 else hw.ZINC)
                pb = a + (b - a) * ((ry + 0.03 - a[1]) / (b[1] - a[1]))
                for s_ in (-1, 1):
                    P = [(X + s_ * 0.0135, ry + rr + 0.019, rz - 0.012), (X + s_ * 0.0135, ry + rr + 0.024, rz + 0.02), (X + s_ * 0.0135, ry + 0.028, pb[2] + 0.01)]
                    k.add(metal, sweep(rrect(0.004, 0.02, 0.001, 1), P, up=(0, 1, 0)), color=mc)
                k.add(metal, box(lw * 0.0 + 0.036, 0.026, 0.02, 0.003, 1), at=(X, ry + 0.028, pb[2] + 0.004), color=mc)
            pb = a + (b - a) * ((ry + 0.03 - a[1]) / (b[1] - a[1]))
            k.add('oak' if v == 0 else 'walnut' if v == 1 else 'paint', box(iw, 0.05, 0.022, 0.003, 2), at=(0, ry + 0.028, pb[2] - 0.0), color=WHITE if v < 2 else col, grain='x')
            # floor wheels in cast forks, rolling along the wall
            for sx in (-1, 1):
                X = sx * sx_
                k.add('rubber', lathe([(0.022, -0.011), (0.034, -0.0115), (0.038, -0.008), (0.038, 0.008), (0.034, 0.0115), (0.022, 0.011)], 22, sharp=45).rot(x=90), at=(X, 0.038, a[2] + 0.004), color='#26241f' if v < 2 else '#5b5f63')
                k.add(metal, lathe([(0, -0.0075), (0.007, -0.0085), (0.022, -0.006), (0.022, 0.006), (0.007, 0.0085), (0, 0.0075)], 16, sharp=40).rot(x=90), at=(X, 0.038, a[2] + 0.004), color=mc)
                for s_ in (-1, 1):
                    k.add(metal, prism(round_poly([(-0.014, -0.012), (0.014, -0.012), (0.024, 0.045), (-0.024, 0.045)], [0.012, 0.012, 0.002, 0.002], 4), 0.004, 0.001, 1), at=(X, 0.040, a[2] + 0.004 + s_ * 0.0165), color=mc)
                    with k.frame(at=(X, 0.038, a[2] + 0.004 + s_ * 0.0187), rot=(0, 0 if s_ > 0 else 180, 0)):
                        hw.screw(k, 0.0045, 'hex', '#8d7b56' if v < 2 else hw.ZINC)
                k.add(metal, box(0.05, 0.012, 0.040, 0.003, 1), at=(X, 0.084, a[2] + 0.002), color=mc)
            # a small enamel notice on the side of a stringer and what somebody forgot
            p = a + (b - a) * 0.55
            with k.frame(at=(lw / 2 + (0.0003 if v != 1 else -0.0012), p[1], p[2]), rot=(0, 90, 0)):
                with k.frame(rot=(0, 0, lean)):
                    k.add('gloss', prism(rrect(0.036 if v == 1 else 0.052, 0.09, 0.004, 2), 0.0016).drop('nz'), color='#efe9dc', uv='box')
                    for q, s_ in enumerate(('MAX', '1', 'CAREER', 'AT A', 'TIME')):
                        text(k, s_, 0.0125 if s_ == '1' else 0.0068, at=(0, 0.031 - q * 0.0155, 0.0010), color='#9c2f22' if s_ == '1' else '#26282b', fit=0.03, seg=1)
            i = max(1, n // 2)
            p = a + (b - a) * ((i + 0.72) / (n + 0.1))
            if v == 0:  # what somebody forgot
                with k.frame(at=(iw * 0.16, p[1] + 0.0125, p[2] + 0.004), rot=(0, -7, 0)):
                    for q, (bw, bt, c) in enumerate(((0.165, 0.026, '#7a2f2a'), (0.15, 0.019, '#1f5a55'))):
                        yy = 0.0 if q == 0 else 0.0265
                        with k.frame(at=(0.004 * q, yy, 0), rot=(0, 9 * q, 0)):
                            k.add('fabric', box(bw, 0.0022, 0.112, 0.0008, 1), at=(0, 0.0011, 0), color=c)
                            k.add('fabric', box(bw, 0.0022, 0.112, 0.0008, 1), at=(0, bt - 0.0011, 0), color=c)
                            k.add('fabric', box(bw, bt, 0.003, 0.001, 1), at=(0, bt / 2, 0.0545), color=c)
                            k.add('paper', box(bw - 0.006, bt - 0.005, 0.104), at=(0, bt / 2, -0.001), color='#e4dcc8')
            elif v == 1:  # a lambswool duster, left lying on the tread; its strap hangs over the edge
                with k.frame(at=(-iw * 0.06, p[1] + 0.0115, p[2] + 0.004), rot=(0, 6, 0)):
                    with k.frame(at=(0.105, 0.0415, 0), rot=(0, 0, 90 - 8)):
                        k.add('walnut', lathe([(0, 0.0), (0.0062, 0.002), (0.0062, 0.030), (0.0086, 0.060), (0.0096, 0.105), (0.0070, 0.150), (0.0085, 0.168), (0.0065, 0.180), (0, 0.182)], 14, sharp=60, grain='axis'), at=(0, 0.075, 0), uv='keep')
                        k.add('brass', cyl(0.0085, 0.012, seg=14, bevel=0.0015), at=(0, 0.078, 0), color='#b89f73')
                        fz_ = lambda x: _ell(x, (0, 0, 0), (0.0385, 0.078, 0.0385)) + 0.0075 * _noise3(x, 105, 4, 2)
                        k.add('boucle', _iso(fz_, (-0.055, -0.10, -0.055), (0.055, 0.10, 0.055), 0.0085, 1000), color='#e9dfc8', uv='seamless')
                    k.add('leather', tube([(-0.140, 0.0085, 0.0), (-0.158, 0.004, 0.022), (-0.156, 0.003, 0.048), (-0.150, -0.022, 0.0535), (-0.146, -0.050, 0.052), (-0.142, -0.020, 0.0545), (-0.146, 0.0035, 0.046), (-0.148, 0.006, 0.020), (-0.140, 0.0085, 0.0)], 0.0014, 6, 4, closed=False), color='#5a3a22')
            else:  # somebody means to come back to this page
                with k.frame(at=(iw * 0.10, p[1] + 0.0118, p[2] + 0.006), rot=(0, 12, 0)):
                    for sg in (-1, 1):
                        with k.frame(rot=(0, 0 if sg > 0 else 180, 0)), k.frame(at=(0.0, 0.034, 0), rot=(0, 0, -25)):
                            k.add('fabric', box(0.082, 0.0024, 0.120, 0.0008, 1), at=(0.041, 0, 0), color='#c9762b')
                            k.add('paper', box(0.076, 0.0085, 0.114), at=(0.039, -0.0055, 0), color='#ece4d0')
                    k.add('fabric', tube([(0, 0.0325, -0.060), (0, 0.0335, 0.0), (0, 0.0325, 0.060)], 0.0032, 8, 2), color='#b3661f')
                    k.add('fabric', prism([(-0.004, 0), (0.004, 0), (0.004, 0.040), (0, 0.036), (-0.004, 0.040)], 0.0006).rot(x=90), at=(0.012, 0.0045, 0.056), color='#b8362a', cull=False)


# ═════════════════════════════ globe ═════════════════════════════

def _sph(lon, lat):
    """Unit vector: lon 0 = +Z, 90 = +X; lat up. Degrees."""
    lo, la = np.radians(lon), np.radians(lat)
    return np.stack([np.cos(la) * np.sin(lo), np.sin(la), np.cos(la) * np.cos(lo)], -1)


@functools.lru_cache(maxsize=1)
def _world():
    """The company's world: (land, sea, coast) as unit-sphere triangle soups; the coast is exact, not vertex-coloured. Triangles
    are halved along the coast only (midpoints toward coarse neighbours stay on the chord, so there are no cracks)."""
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1.0)
    bm.verts.ensure_lookup_table()
    V = np.array([v.co[:] for v in bm.verts])
    F = np.array([[v.index for v in f.verts] for f in bm.faces])
    bm.free()
    V = V / np.linalg.norm(V, axis=1, keepdims=True)
    unit = lambda q: q / np.linalg.norm(q, axis=-1, keepdims=True)
    isles = [(38, 26, 0.075), (44, 17, 0.055), (50, 21, 0.050), (-52, -8, 0.085), (-60, -15, 0.055), (112, 6, 0.080), (120, 13, 0.055), (106, -4, 0.050), (-140, 34, 0.085), (-148, 25, 0.060), (30, -52, 0.075),
             (-84, 48, 0.080), (92, -48, 0.080), (99, -40, 0.055), (-172, 2, 0.065), (14, 58, 0.085), (-20, -20, 0.060), (72, 44, 0.075), (-64, 22, 0.05), (24, -4, 0.06)]

    def field(p):
        f = _noise3(p, 1.75, 21, 4) * 1.1 + 0.32 * _noise3(p, 6.5, 5, 2) - 0.10
        # poles are ice; a few continents are pushed up where the names go
        for lon, lat, r, g in ((-28, 34, 0.46, 0.44), (62, 8, 0.42, 0.40), (150, 40, 0.48, 0.40), (-110, -12, 0.46, 0.42), (175, -38, 0.34, 0.35)):
            d_ = np.linalg.norm(p - _sph(lon, lat), axis=1)
            f = f + g * np.exp(-(d_ / r) ** 2)
        # bays and headlands: fine noise that only bites where the land is about to end
        f = f + (0.34 * _noise3(p, 15, 63, 2) + 0.16 * _noise3(p, 34, 71, 2)) * np.exp(-(f / 0.30) ** 2)
        for lon, lat, r in isles:
            d_ = np.linalg.norm(p - _sph(lon, lat), axis=1)
            f = np.maximum(f, (r - d_) * 3.2 + 0.05 * _noise3(p, 22, 9, 2) * (d_ < 2.5 * r))
        f = f + np.clip(np.abs(p[:, 1]) - 0.955, 0, 1) * 14
        # Scope: an island that is a suspiciously perfect square
        c = _sph(8, -22)
        e, n_ = _sph(98, 0), np.cross(c, _sph(98, 0))
        x, y = p @ e, p @ n_
        sq = np.maximum(np.abs(x), np.abs(y))
        near = p @ c > 0.5
        f = np.where(near & (np.maximum(np.abs(x), np.abs(y)) < 0.27), -0.5, f)
        f = np.where(near & (sq < 0.27), (0.135 - sq) * 3, f)
        return f
    S = field(V) > 0
    mid: dict[tuple, int] = {}
    for t in F:
        for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            mid.setdefault((min(a, b), max(a, b)), len(mid))
    ek = np.array(list(mid))
    em = unit(V[ek[:, 0]] + V[ek[:, 1]])
    es = field(em) > 0
    ei = np.array([[mid[(min(t[i], t[(i + 1) % 3]), max(t[i], t[(i + 1) % 3]))] for i in range(3)] for t in F])
    sg = np.concatenate([S[F], es[ei]], 1)
    split = sg.any(1) & ~sg.all(1)
    use = np.zeros(len(ek), int)
    np.add.at(use, ei[split].ravel(), 1)
    emp = np.where((use == 2)[:, None], em, (V[ek[:, 0]] + V[ek[:, 1]]) / 2)
    T = [V[F[~split]]]
    for t, e in zip(F[split], ei[split]):
        a, b, c = V[t]
        p, q, r = emp[e]
        T.append(np.array([[a, p, r], [p, b, q], [r, q, c], [p, q, r]]))
    T = np.concatenate(T)
    fv = field(unit(T.reshape(-1, 3))).reshape(-1, 3)
    fv[np.abs(fv) < 1e-5] = 1e-5
    land, sea, coast = [T[(fv > 0).all(1)]], [T[(fv < 0).all(1)]], []
    for P, f in zip(T, fv):
        if (f > 0).all() or (f < 0).all():
            continue
        pos, neg, cr = [], [], []
        for i in range(3):
            j = (i + 1) % 3
            (pos if f[i] > 0 else neg).append(P[i])
            if (f[i] > 0) != (f[j] > 0):
                m = P[i] + (P[j] - P[i]) * f[i] / (f[i] - f[j])
                pos.append(m)
                neg.append(m)
                cr.append((m, f[i] > 0))
        for poly, out in ((pos, land), (neg, sea)):
            for i in range(1, len(poly) - 1):
                out.append(np.array([[poly[0], poly[i], poly[i + 1]]]))
        coast.append((cr[0][0], cr[1][0]) if cr[0][1] else (cr[1][0], cr[0][0]))
    return np.concatenate(land), np.concatenate(sea), coast, field


def _tris(T) -> Geo:
    v = np.asarray(T).reshape(-1, 3)
    g = Geo(v, lt=np.full(len(v) // 3, 3), lv=np.arange(len(v)), sharp=90)
    n = v / np.linalg.norm(v, axis=1, keepdims=True)
    return g._like(nrm=n[g.lv])


def _on_sphere(g: Geo, lon, lat, R) -> Geo:
    """Wrap flat artwork (XY, metres, facing +Z) round a sphere of radius R at lon / lat."""
    q = _sph(lon + np.degrees(g.v[:, 0] / R) / max(0.2, math.cos(lat * DEG)), lat + np.degrees(g.v[:, 1] / R))
    return g._like(q * R, nrm=q[g.lv])


NAMES = (('GREAT', -30, 40, 1.25, 1), ('BACKLOG', -29, 33.5, 1.25, 1), ('SYNERGIA', 62, 10, 1.15, 1), ('UPPER MANAGEMENT', 150, 46, 1.0, 1), ('LOWER MARGINS', -110, -10, 1.05, 1), ('SCOPE', 8, -22, 0.95, 1), ('OFFSHORE', 175, -38, 1.0, 1),
         ('SEA OF EMAIL', 16, 14, 0.95, 0), ('GULF OF EXPECTATIONS', -72, 12, 0.8, 0), ('HERE BE DEADLINES', -28, -42, 0.95, 0), ('THE BOTTLENECK', 104, -22, 0.8, 0), ('UNPAID OVERTIME', 108, 32, 0.8, 0), ('LEGAL WATERS', -160, 8, 0.9, 0))


@functools.lru_cache(maxsize=1)
def _placed_names():
    """Moves every name to the nearest spot where it lies wholly on land or wholly at sea, and clear of the others."""
    field = _world()[3]
    # the coast on a two-degree raster: thousands of candidates per name
    la_, lo_ = np.meshgrid(np.arange(-90, 91, 2), np.arange(0, 360, 2), indexing='ij')
    raster = field(_sph(lo_.ravel(), la_.ravel())).reshape(la_.shape)
    out = []
    for s_, lon, lat, sz, land in NAMES:
        hw_ = text_width(s_, 0.0135 * sz, 0.15, 0.34) / 0.24 / 2
        best = None
        for dl in range(-84, 85, 4):
            for dn in range(-30, 31, 2):
                la, lo = lat + dn, lon + dl
                if abs(la) > 62:
                    continue
                t = np.linspace(-1, 1, 9)
                sp = np.degrees(hw_) / math.cos(la * DEG)
                co = np.round(((lo + t * sp) % 360) / 2).astype(int) % 180
                f = np.concatenate([raster[int(round((la + q + 90) / 2)), co] for q in (-3, 0, 3)]) * (1 if land else -1)
                bad = max(0.0, 0.02 - f.min()) * 60
                for lo2, la2, sp2 in out:
                    if abs(la - la2) < 5.2 and abs((lo - lo2 + 180) % 360 - 180) < sp + sp2 + 3:
                        bad += 40
                c = bad * 10 + abs(dl) + abs(dn) * 1.5
                if best is None or c < best[0]:
                    best = (c, lo, la, sp)
        out.append(best[1:])
    return [(n[0], o[0], o[1], n[3]) for n, o in zip(NAMES, out)]


@functools.lru_cache(maxsize=1)
def _countries():
    """Land split between a handful of sites; the borders are great circles, drawn with a ruler. ({colour: triangles}, border segments)"""
    land = _world()[0]
    rng = np.random.default_rng(12)
    S = rng.normal(size=(34, 3))
    S /= np.linalg.norm(S, axis=1, keepdims=True)
    hue = np.arange(34) % 5
    out: dict[int, list] = {}
    seg = []
    own = (land @ S.T).argmax(2)
    ice = np.abs(land[:, :, 1]).min(1) > 0.945
    for T, o, ic in zip(land, own, ice):
        if ic:
            out.setdefault(5, []).append(T)
            continue
        ids = sorted(set(o.tolist()))
        if len(ids) == 1:
            out.setdefault(int(hue[ids[0]]), []).append(T)
            continue
        for a in ids:
            poly = [p for p in T]
            for b in ids:
                if a == b or not poly:
                    continue
                n = S[a] - S[b]
                q, cut = [], []
                for i in range(len(poly)):
                    p0, p1 = poly[i], poly[(i + 1) % len(poly)]
                    d0, d1 = p0 @ n, p1 @ n
                    if d0 >= 0:
                        q.append(p0)
                    if (d0 >= 0) != (d1 >= 0):
                        m = p0 + (p1 - p0) * d0 / (d0 - d1)
                        m = m / np.linalg.norm(m)
                        q.append(m)
                        cut.append(m)
                poly = q
                if len(cut) == 2 and a < b and np.linalg.norm(cut[0] - cut[1]) > 1e-4:
                    seg.append((cut[0], cut[1]))
            for i in range(1, len(poly) - 1):
                out.setdefault(int(hue[a]), []).append(np.array([poly[0], poly[i], poly[i + 1]]))
    return {c: np.array(t) for c, t in out.items()}, seg


def _hairlines(segs, R, wd, r) -> Geo:
    """Flat ribbons along great-circle segments, at radius r."""
    q = []
    for a, b in segs:
        m = np.cross(a, b)
        m /= max(np.linalg.norm(m), 1e-9)
        e = (b - a) / max(np.linalg.norm(b - a), 1e-9) * wd * 0.35 / R
        q.append(np.array([a - e - m * wd / 2 / R, b + e - m * wd / 2 / R, b + e + m * wd / 2 / R, a - e + m * wd / 2 / R]))
    v = np.array(q).reshape(-1, 3)
    v = v / np.linalg.norm(v, axis=1, keepdims=True) * r
    f = np.arange(len(v)).reshape(-1, 4)
    fn, _ = Geo(v, lt=np.full(len(f), 4), lv=f.ravel()).face_normals()
    flip = (fn * v[f[:, 0]]).sum(1) < 0
    f[flip] = f[flip][:, ::-1]
    n = v / r
    g = Geo(v, lt=np.full(len(f), 4), lv=f.ravel(), sharp=80)
    return g._like(nrm=n[g.lv])



def _back(k: Kit, n):
    """Directions in template space → directions of the current frame."""
    return n @ k._stack[-1][0]


def _globe_ball(k: Kit, R, style, col) -> None:
    """The sphere itself around the origin, axis = Y (tilt the frame)."""
    land, sea, coast, field = _world()
    L, S = _tris(land * R), _tris(sea * R)
    if style == 0:  # printed gores, yellowed varnish
        def vl(p, n):
            e = _noise3(n, 5, 4, 3)
            a, b, c = np.array(lin('#a8702f').rgb), np.array(lin('#74803c').rgb), np.array(lin('#b98a45').rgb)
            t = np.clip(e * 1.2 + 0.5, 0, 1)[:, None]
            high = np.clip(_noise3(n, 9, 17, 3) * 1.3, -0.5, 1)[:, None]  # hill shading, washed in by hand
            return ((a * (1 - t) + b * t) * 0.65 + c * 0.35) * (1.02 - 0.26 * high)
        k.add('gloss', L, uv='box', vcol=vl, cull=False, crevice=0.5)
        k.add('gloss', S, uv='box', color='#d8c79a', vcol=lambda p, n: (0.88 + 0.14 * _noise3(n, 3, 8, 2)) * (1 - 0.20 * np.exp(-(field(_back(k, n)) / 0.16) ** 2)), cull=False, crevice=0.5)
        ink, line = '#5a3b20', '#8a6a3c'
    elif style == 1:  # black sea, land in satin metal
        k.add('metal', L, uv='box', color='#d8b67c', cull=False, crevice=0.5)
        k.add('gloss', S, uv='box', color='#121519', cull=False, crevice=0.5)
        ink, line = '#d8b67c', '#3a3f45'
    else:  # school globe: clear colours, one per country
        pal = ['#e3a93a', '#d9674a', '#8fae6b', '#efdcae', '#c98a9a', '#e9e3d2']
        by, borders = _countries()
        for i, T in by.items():
            k.add('gloss', _tris(T * R), uv='box', color=pal[i], cull=False, crevice=0.5)
        k.add('paint', _hairlines(borders, R, 0.0009 * R / 0.24, R + 0.0003), color='#6b5a4a', uv='box', cull=False, crevice=0)
        k.add('gloss', S, uv='box', color=col, vcol=lambda p, n: 0.80 + 0.06 * _noise3(n, 3, 8, 2) + 0.34 * np.exp(-(field(_back(k, n)) / 0.15) ** 2), cull=False, crevice=0.5)  # shelf seas are lighter
        ink, line = '#1f2a33', '#f1efe6'
    # coast line: one flat ribbon a millimetre and a half wide
    k.add('paint', _hairlines(coast, R, 0.0016 * R / 0.24, R + 0.0004), color=ink, uv='box', cull=False, crevice=0)
    # graticule
    gw = 0.0009 * R / 0.24

    def ribbon(P, side):
        a, b = P - side * gw / 2, P + side * gw / 2
        G = sheet(np.stack([a, b]), 80)
        fn, _ = G.face_normals()
        return G if (fn[0] @ P[0]) > 0 else G.flip()
    rl = R + 0.0003
    for lon in range(0, 180, 30):
        t = np.linspace(-78, 78, 37)
        for o in (0, 180):
            P = _sph(np.full(37, lon + o), t) * rl
            k.add('paint', ribbon(P, _sph(np.full(37, lon + o + 90), np.zeros(37))), color=line, uv='box', cull=False, crevice=0)
    for lat in (-60, -30, 0, 30, 60):
        t = np.linspace(0, 360, 73)
        P = _sph(t, np.full(73, lat)) * rl
        up = np.stack([-np.sin(np.radians(lat)) * np.sin(np.radians(t)), np.full(73, math.cos(lat * DEG)), -np.sin(np.radians(lat)) * np.cos(np.radians(t))], 1)
        k.add('paint', ribbon(P, up * (1.8 if lat == 0 else 1)), color=line, uv='box', cull=False, crevice=0)
    for s_, lon, lat, sz in _placed_names():
        g = lettering(s_, 0.0135 * sz * R / 0.24, weight=0.15, seg=1, split=0.5, track=0.34)
        on_sea = field(_sph(lon, lat)[None])[0] < 0
        k.add('paint', _on_sphere(g, lon, lat, R + 0.0007), color=ink if style != 1 or on_sea else '#17191c', uv='box', cull=False, crevice=0)


def _meridian(k: Kit, R, slot, col, full=True, w=0.012, t=0.005) -> None:
    """Graduated ring in the YZ… plane of the current frame, pivots at ±Y."""
    a = np.linspace(0, TAU, 73)[:-1] if full else np.linspace(-0.5 * math.pi - 0.12, 0.5 * math.pi + 0.12, 44)
    P = [(math.cos(q) * R, math.sin(q) * R, 0) for q in a]
    k.add(slot, sweep(rrect(w, t, t * 0.3, 1), P, closed=full, up=(1, 0, 0)), color=col)
    for i in range(0, 72, 2) if full else range(0, 34):
        q = (i * 5) * DEG if full else (-90 + i * 180 / 33) * DEG
        for s_ in (-1, 1):
            k.add('paint', plane(0.0008 if i % 3 else 0.0013, t * 0.62).rot(y=0 if s_ > 0 else 180), at=(math.cos(q) * R, math.sin(q) * R, s_ * (w / 2 + 0.0003)), rot=(0, 0, q / DEG - 90), color='#2a2119', cull=False, crevice=0)
    for s_ in (-1, 1):
        k.add(slot, lathe([(0.004, -0.012), (0.0085, -0.010), (0.0085, 0.004), (0.005, 0.008), (0.003, 0.018), (0, 0.019)], 14, sharp=45).rot(x=0 if s_ > 0 else 180), at=(0, s_ * R, 0), color=col)


@_story('globe', budget=18000)
def globe(k: Kit) -> None:
    """The world according to the company. 0 = antique library globe in a walnut stand · 1 = black and brass on a marble foot ·
    2 = school globe on a chromed tripod, `color` = the sea."""
    w, h, d, v = k.w, k.h, k.d, k.v % 3
    col = k.accent('#2f7f8c', '#2f7f8c', '#4d9fb0')
    k.gap = 0.05
    with k.frame(at=(0, k.y0, 0)):
        W = min(w, d)
        if v == 0:
            ho = W / 2 - 0.004                      # horizon ring
            rm = ho - 0.052                         # meridian (centre line)
            R = rm - 0.011
            cy = h - rm - 0.024
            ring_y = cy
            # horizon: broad walnut ring with an inlaid brass line and a printed calendar
            t = 0.022
            g = lathe([(rm + 0.010, -t / 2), (ho - 0.014, -t / 2), (ho - 0.004, -t / 2 + 0.006), (ho, 0.001), (ho - 0.001, t / 2 - 0.003), (ho - 0.004, t / 2), (rm + 0.010, t / 2), (rm + 0.010, -t / 2)], 72, sharp=30)
            k.add('walnut', g, at=(0, ring_y, 0), uv='keep')
            k.add('brass', lathe([(ho - 0.012, 0), (ho - 0.0145, 0)], 72), at=(0, ring_y + t / 2 + 0.0004, 0), color='#c9b283', cull=False)
            k.add('paper', lathe([(ho - 0.0165, 0), (rm + 0.013, 0)], 72), at=(0, ring_y + t / 2 + 0.0004, 0), color='#d9c79c', cull=False)
            for i in range(48):
                a = i * 7.5
                with k.frame(at=(0, ring_y + t / 2 + 0.0008, 0), rot=(0, a, 0)):
                    L = 0.012 if i % 4 == 0 else 0.007
                    k.add('paint', plane(0.0008, L, axis='y'), at=(0, 0, ho - 0.018 - L / 2), color='#5a3b20', cull=False, crevice=0)
            for i, s_ in enumerate(('Q1', 'Q2', 'Q3', 'Q4', 'Q5')):
                with k.frame(at=(0, ring_y + t / 2 + 0.0008, 0), rot=(0, 15 + i * 72, 0)):
                    text(k, s_, 0.010, at=(0, 0, ho - 0.034 if ho - 0.034 > rm + 0.018 else rm + 0.02), rot=(-90, 0, 0), color='#7a2f22', seg=1)
            nl = 4
            for i in range(nl):
                a = (45 + 90 * i) * DEG
                r0 = ho - 0.030
                x, z = math.sin(a) * r0, math.cos(a) * r0
                H = ring_y - t / 2
                # turned leg: vase, rings, taper
                q = [(0.0125, 0.012), (0.0125, 0.016), (0.017, 0.030), (0.0115, 0.048), (0.0135, 0.10), (0.0165, 0.20), (0.0185, 0.27), (0.0135, 0.285), (0.021, 0.297), (0.0135, 0.31), (0.020, 0.33), (0.0235, 0.40), (0.0205, 0.52), (0.0145, 0.66), (0.0125, 0.74), (0.020, 0.765), (0.0125, 0.79), (0.0145, 0.83), (0.021, 0.90), (0.021, 1.0)]
                k.add('walnut', lathe([(0, 0.012 / H * H)] + [(r, y * H if y > 0.03 else y) for r, y in q], 16, sharp=28, grain='axis'), at=(x, 0, z), uv='keep')
                k.add('brass', lathe([(0, 0), (0.012, 0), (0.0145, 0.004), (0.0135, 0.018), (0, 0.018)], 14, sharp=40), at=(x, 0, z), color='#b89f73')
            # cross stretchers, turned boss with a compass
            sy = 0.30 * (ring_y - t / 2)
            for i in range(2):
                a = (45 + 90 * i) * DEG
                r0 = ho - 0.030
                k.add('walnut', rod((math.sin(a) * r0, sy, math.cos(a) * r0), (-math.sin(a) * r0, sy, -math.cos(a) * r0), 0.0105, 12), grain=None)
            k.add('walnut', lathe([(0, -0.018), (0.030, -0.018), (0.040, -0.008), (0.040, 0.006), (0.034, 0.012), (0, 0.012)], 28, sharp=30), at=(0, sy, 0), uv='keep')
            k.add('brass', lathe([(0.027, 0), (0.0265, 0.010), (0.023, 0.012), (0.022, 0.006), (0, 0.006)], 28, sharp=40), at=(0, sy + 0.012, 0), color=WHITE)
            k.add('paper', disc(0.0215, 24), at=(0, sy + 0.0186, 0), color='#efe6cf', cull=False, crevice=0)
            k.add('paint', prism([(0, 0.018), (0.0022, 0), (0, -0.018), (-0.0022, 0)], 0.0008).rot(x=-90, y=33), at=(0, sy + 0.0196, 0), color='#9c2f22')
            k.add('clear', disc(0.0225, 24), at=(0, sy + 0.0232, 0), color=(0.05, 0.05, 0.05))
            # cradle under the meridian
            k.add('brass', cyl(0.007, cy - rm - sy - 0.012 + 0.0, seg=12, caps='none'), at=(0, (sy + 0.012 + cy - rm) / 2 + 0.006, 0), color='#c9b283')
            k.add('brass', lathe([(0.007, -0.03), (0.016, -0.006), (0.014, 0.004), (0.008, 0.006)], 14, sharp=50), at=(0, cy - rm - 0.004, 0), color='#c9b283')
            with k.frame(at=(0, cy, 0), rot=(0, 0, 0)):
                with k.frame(rot=(0, 35, -23.4)):
                    _meridian(k, rm, 'brass', '#d9c69c', True)
                    _globe_ball(k, R, 0, col)
        else:
            rm = W / 2 - 0.012
            R = rm - 0.016
            cy = h - rm - 0.026
            with k.frame(at=(0, cy, 0)):
                with k.frame(rot=(0, 24, -23.4)):
                    _meridian(k, rm, 'brass' if v == 1 else 'chrome', WHITE if v == 1 else '#c9ced4', False, 0.016, 0.006)
                    _globe_ball(k, R, v, col)
                # where the arc meets the stand: a clamp with a knurled knob
                # stand: under the middle of the arc, which faces +X of the tilted frame
            from kit.geo import _rot_matrix
            M = _rot_matrix(0, 24, -23.4)
            c = _V(0, cy, 0) + M @ _V(math.cos(-66.6 * DEG), math.sin(-66.6 * DEG), 0) * rm  # lowest point of the arc
            bx, bz = c[0], c[2]
            if v == 1:
                br = min(W * 0.31, W / 2 - 0.01)
                k.add('marble', lathe([(0, 0.004), (br - 0.004, 0.004), (br, 0.008), (br, 0.040), (br - 0.006, 0.046), (0, 0.046)], 48, sharp=35), color='#f2eee8', uv='seamless')
                k.add('rubber', cyl(br - 0.02, 0.005, seg=24), at=(0, 0.0025, 0), color=C.rubber)
                top = c[1] - 0.006
                k.add('brass', lathe([(0.034, 0.046), (0.034, 0.050), (0.016, 0.060), (0.0125, 0.075), (0.0125, top - 0.05), (0.017, top - 0.045), (0.017, top - 0.008), (0.012, top), (0, top)], 24, sharp=35), at=(bx * 0.0, 0, bz * 0.0), color=WHITE)
                k.add('brass', bar((0, top - 0.026, 0), (bx, c[1] - 0.002, bz), 0.018, 0.012, 0.003) if abs(bx) + abs(bz) > 0.004 else box(0.02, 0.012, 0.02, 0.003), color=WHITE)
                k.add('brass', cyl(0.011, 0.018, seg=16, axis='z', bevel=0.002), at=(0, top - 0.026, 0.024), color='#c9b283')
                _plaque(k, ('OUR FOOTPRINT', 'NOT TO SCALE'), 0.075, 0.022, at=(0, 0.026, br + 0.0004 - 0.0012), size=0.0068, screws=False)
            else:
                top = c[1] - 0.004
                k.add('chrome', lathe([(0.0, top - 0.10), (0.012, top - 0.095), (0.0165, top - 0.08), (0.0165, top - 0.015), (0.012, top), (0, top)], 20, sharp=40), color='#c9ced4')
                k.add('plastic', cyl(0.014, 0.020, seg=14, axis='z', bevel=0.003), at=(0, top - 0.045, 0.026), color='#1d2024')
                for i in range(3):
                    a = (30 + 120 * i) * DEG
                    u = _V(math.sin(a), 0, math.cos(a))
                    P = [_V(0, top - 0.055, 0) + u * 0.012, _V(0, top - 0.16, 0) + u * 0.035, _V(0, top * 0.42, 0) + u * W * 0.22, _V(0, 0.010, 0) + u * (W / 2 - 0.018)]
                    k.add('chrome', tube(P, 0.0075, 12, 7), color='#c9ced4')
                    with k.frame(at=u * (W / 2 - 0.018)):
                        k.add('rubber', lathe([(0, 0), (0.013, 0), (0.014, 0.004), (0.010, 0.018), (0, 0.020)], 12, sharp=40), color=C.rubber)
                rs = W * 0.17
                k.add('chrome', torus(rs, 0.0035, 36, 7), at=(0, top * 0.46, 0), color='#c9ced4')


# ═════════════════════════════ typewriter ═════════════════════════════

def _fit(k: Kit, n0: int, s, at=(0, 0, 0)) -> None:
    """Scale every part added since index n0 (small objects are built once at life size and fitted to their box)."""
    s = np.broadcast_to(np.asarray(s, float), 3)
    for p in k.parts[n0:]:
        p.P = p.P * s + np.asarray(at, float)
        if s.max() - s.min() > 1e-9:
            p.N = p.N / s
            p.N /= np.maximum(np.linalg.norm(p.N, axis=1, keepdims=True), 1e-9)


KEYROWS = ('1234567890-', 'QWERTYUIOP=', 'ASDFGHJKL:', 'ZXCVBNM,.?')
MEMO = ('DEAR ALL,', 'PER MY LAST 14', 'MEMOS, PLEASE', 'STOP WRITING', 'MEMOS.', '')


def _tw_paper(k: Kit, z, y, w, col, lines=MEMO) -> None:
    """Sheet that comes round the platen and leans back over the paper table."""
    prof = [(y - 0.010, z + 0.0185), (y + 0.004, z + 0.0192), (y + 0.014, z + 0.0135), (y + 0.030, z + 0.0030), (y + 0.055, z - 0.0085), (y + 0.080, z - 0.0190)]
    pr = catmull([(0, a, b) for a, b in prof], 3)
    G = np.array([[(x, q[1], q[2] + 0.0025 * abs(x / w * 2) ** 3) for x in np.linspace(-w / 2, w / 2, 5)] for q in pr])
    k.add('paper', sheet(G, soft=True), color=col, cull=False)
    # typed lines lie on the upper, nearly flat part
    a, b = pr[len(pr) * 2 // 5], pr[-1]
    u = (b - a) / np.linalg.norm(b - a)
    L = np.linalg.norm(b - a)
    pitch = math.degrees(math.atan2(-u[2], u[1]))
    for i, s_ in enumerate(lines):
        if not s_:
            continue
        p = a + u * (L * 0.90 - i * 0.0098)
        text(k, s_, 0.0050, at=(-w / 2 + 0.016, p[1], p[2] + 0.0011), rot=(-pitch, 0, 0), color='#2b2b33', align='left', fit=w - 0.03, seg=1, weight=0.15, track=0.34)


def _tw_keys(k: Kit, style, x0, z0, y0, dz, dy, pitch=0.0188, accent=None) -> None:
    """Four banks of keys. style: 'round' (glass caps in nickel rings on levers) | 'square' | 'low'."""
    for r, row in enumerate(KEYROWS[::-1]):
        z, y = z0 - r * dz, y0 + r * dy
        n = len(row)
        off = (0.004, -0.0045, -0.009, -0.0135)[r] + 0.004
        for i, ch in enumerate(row):
            x = (i - (n - 1) / 2) * pitch + off + (0.0045 if n == 10 else 0)
            yy = y - (0.004 if (r, i) == (2, 4) else 0)  # the E sticks
            if style == 'round':
                k.add('chrome', lathe([(0.0077, -0.0012), (0.0078, 0.0018), (0.0066, 0.0025)], 14, sharp=50), at=(x, yy, z), rot=(9, 0, 0), color='#c9ced4', uv='box')
                k.add('gloss', disc(0.0068, 14), at=(x, yy + 0.0022, z), rot=(9, 0, 0), color='#17181a', cull=False, crevice=0, uv='box')
                k.add('metal', bar((x, yy - 0.001, z), (x * 0.985, y0 - 0.006 + r * 0.0012, z0 - 3 * dz - 0.03), 0.0014, 0.0045), color='#4b4f54', crevice=0.5)
                tc = '#e9e2cf'
                th = yy + 0.0026
            else:
                g = prism(rrect(0.0155, 0.0155, 0.0034 if style == 'square' else 0.0016, 2), 0.0072 if style == 'square' else 0.0062, 0.0011, 1).rot(x=90)
                c = {'square': lin('#efe9db'), 'low': lin('#3b3733')}[style]
                if accent is not None and (r, i) == (3, 10):
                    c = accent
                k.add('gloss' if style == 'square' else 'plastic', g.drop('ny'), at=(x, yy, z), rot=(9, 0, 0), color=c)
                tc = '#2a2d31' if style == 'square' else '#e9e2cf'
                th = yy + (0.0040 if style == 'square' else 0.0034)
            text(k, ch, 0.0058, at=(x, th, z), rot=(-81, 0, 0), color=tc, seg=1, weight=0.18, lift=0.0003)
    # space bar
    z, y = z0 + dz * 1.02, y0 - dy * 1.1
    L = 0.118 if style != 'low' else 0.13
    if style == 'round':
        k.add('gloss', cyl(0.0062, L, seg=12, axis='x', bevel=0.002, bseg=1), at=(0.004, y, z), color='#17181a')
        for s_ in (-1, 1):
            k.add('metal', bar((s_ * L * 0.36 + 0.004, y - 0.002, z), (s_ * L * 0.36, y0 - 0.008, z0 - 3 * dz), 0.002, 0.005), color='#4b4f54', crevice=0.5)
    else:
        k.add('gloss' if style == 'square' else 'plastic', box(L, 0.0072, 0.0135, 0.0026, 1), at=(0.004, y, z), rot=(6, 0, 0), color='#efe9db' if style == 'square' else '#3b3733')


def _tw_carriage(k: Kit, z, y, W, body, knob, lever=True, metal='#b9bec4') -> None:
    """Platen with end knobs, bail, scale and return lever; W = overall width."""
    L = W - 0.046
    k.add('rubber', cyl(0.0165, L, seg=22, axis='x', bevel=0.001, bseg=1), at=(0, y, z), color='#191a1b')
    for s_ in (-1, 1):
        k.add('paint', prism(round_poly([(-0.030, -0.026), (0.024, -0.026), (0.026, 0.004), (0.010, 0.019), (-0.026, 0.016)], 0.007, 3), 0.006, 0.0014, 1).rot(y=90), at=(s_ * (L / 2 + 0.0035), y, z - 0.004), color=body)
        k.add('plastic', lathe([(0.004, 0), (0.0145, 0.002), (0.0155, 0.004), (0.0155, 0.0135), (0.0135, 0.0160), (0, 0.0165)], 16, sharp=40).rot(z=-90 * s_), at=(s_ * (L / 2 + 0.0066), y, z), color=knob)
        k.add('metal', disc(0.0072, 14, axis='x').rot(y=0 if s_ > 0 else 180), at=(s_ * (L / 2 + 0.0234), y, z), color=metal, cull=False, uv='box')
    # rail under the carriage, card guide, bail
    k.add('metal', box(L + 0.004, 0.008, 0.020, 0.001, 1), at=(0, y - 0.026, z - 0.004), color='#7d838a', grain='x')
    k.add('metal', box(L * 0.92, 0.0085, 0.0012), at=(0, y - 0.0065, z + 0.0212), rot=(-12, 0, 0), color=metal, grain='x')
    for i in range(25):
        k.add('paint', plane(0.0007, 0.0042 if i % 5 else 0.0064), at=(-L * 0.44 + L * 0.88 * i / 24, y - 0.0062, z + 0.0222), rot=(-12, 0, 0), color='#1d2024', cull=False, crevice=0)
    k.add('chrome', cyl(0.0019, L * 0.94, seg=8, axis='x', caps='none'), at=(0, y + 0.0185, z + 0.0125), color='#c9ced4')
    for x in (-L * 0.27, L * 0.25):
        k.add('rubber', cyl(0.0050, 0.013, seg=12, axis='x', bevel=0.001, bseg=1), at=(x, y + 0.0185, z + 0.0125), color='#26282a')
    for s_ in (-1, 1):
        k.add('chrome', bar((s_ * L * 0.47, y + 0.0185, z + 0.0125), (s_ * L * 0.47, y + 0.002, z - 0.012), 0.0016, 0.006), color='#c9ced4')
    if lever:
        P = [(-L / 2 - 0.004, y + 0.010, z + 0.012), (-L / 2 - 0.007, y + 0.018, z + 0.030), (-L / 2 + 0.006, y + 0.020, z + 0.050), (-L / 2 + 0.022, y + 0.013, z + 0.064)]
        k.add('chrome', sweep(rrect(0.0085, 0.0024, 0.0009, 1), catmull(P, 5), up=(0, 1, 0), scale=lambda t: 0.8 + 0.5 * t), color='#c9ced4')


def _tw_basket(k: Kit, z, y, r, n=26, col='#9aa0a6') -> None:
    """Type bars resting in their segment: a fan that opens toward the typist."""
    for i in range(n):
        a = (-66 + 132 * i / (n - 1)) * DEG
        p0 = _V(math.sin(a) * r * 0.30, y - 0.016, z - r * 0.18 + math.cos(a) * r * 0.30)
        p1 = _V(math.sin(a) * r, y - 0.002 - 0.004 * abs(math.sin(a)), z - r * 0.18 + math.cos(a) * r)
        k.add('metal', bar(p0, p1, 0.0012, 0.0055), color=col, crevice=0.7)
        q = p1 - (p1 - p0) / np.linalg.norm(p1 - p0) * 0.003
        k.add('metal', box(0.0030, 0.0085, 0.0045), at=q + _V(0, 0.003, 0), rot=(0, a / DEG, 0), color='#6d7278', crevice=0.5)
    k.add('metal', prism(arc_pts(0, 0, r * 0.36, 180, 360, 12) + arc_pts(0, 0, r * 0.20, 360, 180, 12), 0.012, 0.001, 1).rot(x=90), at=(0, y - 0.018, z - r * 0.18), color='#7d838a')


def _tw_antique(k: Kit) -> None:
    black, gold = '#101113', '#c9a45a'
    W, z_b = 0.29, -0.165
    side = round_poly([(0.168, 0.008), (0.170, 0.028), (0.060, 0.058), (0.046, 0.104), (-0.070, 0.112), (-0.118, 0.104), (z_b, 0.060), (z_b, 0.008)], [0.004, 0.008, 0.02, 0.016, 0.02, 0.02, 0.02, 0.004], 5)
    hole = round_poly([(0.036, 0.024), (0.028, 0.086), (-0.060, 0.092), (-0.110, 0.078), (-0.146, 0.050), (-0.146, 0.024)], 0.010, 3)
    for s_ in (-1, 1):
        x = s_ * (W / 2 - 0.006)
        k.add('gloss', prism(side, 0.012, 0.0022, 2, holes=[hole]).rot(y=-90), at=(x, 0, 0), color=black, uv='box')
        for lp, o in ((side, 0.0048), (hole, -0.0040)):  # gold lining, painted by hand
            q = np.array(lp)
            c = q.mean(0)
            e = np.roll(q, -1, 0) - np.roll(q, 1, 0)
            nn = np.stack([e[:, 1], -e[:, 0]], 1)
            nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
            if ((q - c) * nn).sum() > 0:
                nn = -nn
            i0, i1 = q + nn * o, q + nn * (o + (0.0009 if o > 0 else -0.0009))
            v = [(W / 2 * s_ + s_ * 0.0004, y, z) for z, y in i0] + [(W / 2 * s_ + s_ * 0.0004, y, z) for z, y in i1]
            n = len(i0)
            g = Geo(v, [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)], sharp=60)
            if g.face_normals()[0][0][0] * s_ < 0:
                g = g.flip()
            k.add('brass', g, color=WHITE, uv='box', cull=False, crevice=0)
    k.add('gloss', box(W - 0.02, 0.020, 0.012, 0.004, 2), at=(0, 0.018, 0.164), color=black)
    k.add('gloss', box(W - 0.02, 0.008, 0.325, 0.002, 1), at=(0, 0.012, 0.0), color='#1a1b1d')
    k.add('gloss', box(W - 0.02, 0.052, 0.006, 0.002, 1), at=(0, 0.034, z_b + 0.006), color=black)
    # top plate with the name, spool covers
    top = box(W - 0.006, 0.006, 0.092, 0.002, 2).minus(prism([(math.cos(a * DEG) * 0.058, math.sin(a * DEG) * 0.052) for a in np.linspace(0, 180, 21)] + [(-0.058, -0.022), (0.058, -0.022)], 0.03).rot(x=90).move(0, 0, -0.012))
    k.add('gloss', top, at=(0, 0.110, -0.002), color=black, uv='box')
    k.add('gloss', box(W - 0.024, 0.042, 0.006, 0.0025, 2), at=(0, 0.086, 0.046), rot=(-12, 0, 0), color=black)
    with k.frame(at=(0, 0.088, 0.0502), rot=(-12, 0, 0)):
        text(k, 'VERBATIM', 0.0115, color='#e2bd6c', slot='brass', seg=2, weight=0.13, track=0.42)
        text(k, 'NO. 7 - WE REMEMBER WHAT YOU SAID', 0.0034, at=(0, -0.0125, 0), color='#e2bd6c', slot='brass', seg=1, weight=0.14)
        for s_ in (-1, 1):
            k.add('brass', plane(0.05, 0.0007), at=(s_ * 0.098, 0.0, 0.0004), cull=False, crevice=0)
    for s_ in (-1, 1):
        k.add('gloss', lathe([(0.033, 0), (0.033, 0.010), (0.029, 0.0145), (0.010, 0.0155), (0.0085, 0.0145), (0, 0.0145)], 26, sharp=35), at=(s_ * 0.096, 0.113, 0.004), color=black)
        k.add('brass', torus(0.0302, 0.0006, 26, 4), at=(s_ * 0.096, 0.1268, 0.004))
        k.add('chrome', lathe([(0.006, 0), (0.006, 0.004), (0.0045, 0.006), (0, 0.006)], 10, sharp=45), at=(s_ * 0.096, 0.1275, 0.004), color='#c9ced4')
    _tw_basket(k, -0.008, 0.112, 0.050)
    # ribbon across the printing point
    k.add('fabric', prism([(-0.072, 0), (0.072, 0), (0.072, 0.010), (-0.072, 0.010)], 0.0006), at=(0, 0.120, -0.040), color='#17171a')
    for s_ in (-1, 1):
        k.add('chrome', box(0.003, 0.018, 0.006, 0.0008, 1), at=(s_ * 0.010, 0.122, -0.041), color='#c9ced4')
    _tw_keys(k, 'round', 0, 0.137, 0.046, 0.0205, 0.0092)
    k.add('plastic', plane(W - 0.03, 0.10), at=(0, 0.022, 0.10), rot=(-90, 0, 0), color='#0b0b0c', uv='box', cull=False)
    for s_ in (-1, 1):
        for z in (0.145, -0.14):
            k.add('rubber', cyl(0.011, 0.009, 0.009, 12, caps='bottom'), at=(s_ * 0.118, 0.0045, z), color=C.rubber)
    _tw_carriage(k, -0.074, 0.143, 0.352, black, '#17181a')
    k.add('gloss', prism(rrect(0.24, 0.042, 0.006, 2), 0.003, 0.001, 1), at=(0, 0.155, -0.104), rot=(-22, 0, 0), color=black)
    _tw_paper(k, -0.074, 0.143, 0.19, '#efe8d6')


def _tw_portable(k: Kit, col) -> None:
    W = 0.312
    side = round_poly([(0.174, 0.006), (0.176, 0.026), (0.150, 0.042), (0.052, 0.080), (0.038, 0.100), (-0.050, 0.108), (-0.128, 0.098), (-0.170, 0.052), (-0.170, 0.006)], [0.004, 0.012, 0.02, 0.03, 0.014, 0.03, 0.03, 0.03, 0.004], 5)
    body = prism(side, W).rot(y=-90)
    well = prism(rrect(0.246, 0.098, 0.012, 3), 0.05).rot(x=-90 + 21.5).move(0.0, 0.072, 0.106)
    mouth = prism([(math.cos(a * DEG) * 0.066, math.sin(a * DEG) * 0.050) for a in np.linspace(180, 360, 19)] + [(0.066, 0.034), (-0.066, 0.034)], 0.09).rot(x=90).move(0, 0.105, 0.002)
    trough = box(W + 0.02, 0.030, 0.052, 0.008, 2).move(0, 0.115, -0.074)
    body = body.minus(well).minus(mouth).minus(trough).bevel(0.0042, 2, angle=38)
    k.add('paint', body.shade(32), color=col, uv='box')
    k.add('plastic', prism(rrect(0.250, 0.102, 0.012, 3), 0.001).rot(x=-90 + 21.5), at=(0, 0.0485, 0.0985), color='#1a1c1e', cull=False)
    k.add('plastic', plane(0.15, 0.10, axis='y'), at=(0, 0.070, 0.0), color='#0d0e0f', cull=False, uv='box')
    # two-tone spool cover with a chromed name strip
    for s_ in (-1, 1):  # ribbon covers let into the shell, spools showing through
        with k.frame(at=(s_ * 0.110, 0.1040, -0.004), rot=(5.2, 0, 0)):
            lid = prism(rrect(0.072, 0.066, 0.012, 4), 0.0032, 0.0011, 2, holes=[ellipse(0.046, 0.046, 26)]).rot(x=-90)
            k.add('paint', lid, at=(0, 0.0010, 0), color='#efe9db', uv='box')
            k.add('plastic', prism(rrect(0.0755, 0.0695, 0.0135, 4), 0.0006).rot(x=-90).drop('ny'), at=(0, -0.0002, 0), color='#0e2220', cull=False)
            k.add('plastic', disc(0.0232, 24), at=(0, 0.0004, 0), color='#101112', cull=False, uv='box', crevice=0)
            k.add('fabric', lathe([(0.0195, 0.0), (0.0195, 0.0014), (0.0080, 0.0014)], 24, sharp=40), at=(0, 0.0004, 0), color='#1b1b1f')
            k.add('metal', lathe([(0.0212, 0.0010), (0.0212, 0.0017), (0.0196, 0.0017)], 24, sharp=40), at=(0, 0.0004, 0), color='#aeb4ba', cull=False)
            k.add('chrome', lathe([(0.0080, 0.0), (0.0080, 0.0026), (0.0066, 0.0034), (0.0030, 0.0034), (0.0030, 0.0056), (0.0, 0.0060)], 16, sharp=40), at=(0, 0.0004, 0), color='#c9ced4')
            for q in range(5):
                k.add('metal', plane(0.0022, 0.0066, axis='y'), at=(math.sin(q * 72 * DEG) * 0.0138, 0.0021, math.cos(q * 72 * DEG) * 0.0138), rot=(0, q * 72, 0), color='#7d838a', cull=False, crevice=0, uv='box')
    k.add('chrome', box(0.10, 0.0085, 0.002, 0.0007, 1), at=(-0.088, 0.0785, 0.0568), rot=(-62, 0, 0), color='#c9ced4')
    with k.frame(at=(-0.088, 0.0790, 0.0578), rot=(-62, 0, 0)):
        text(k, 'MEMORANDA 66', 0.0048, color='#1d2024', seg=1, track=0.36, lift=0.0004)
    _tw_basket(k, 0.004, 0.102, 0.050, 22, '#aeb4ba')
    k.add('fabric', prism([(-0.066, 0), (0.066, 0), (0.066, 0.010), (-0.066, 0.010)], 0.0006), at=(0, 0.112, -0.038), color='#17171a')
    for s_ in (-1, 1):
        k.add('chrome', box(0.003, 0.016, 0.006, 0.0008, 1), at=(s_ * 0.010, 0.114, -0.039), color='#c9ced4')
    _tw_keys(k, 'square', 0, 0.137, 0.0445, 0.0205, 0.0081, accent=lin('#e65a3f'))
    for s_ in (-1, 1):
        for z in (0.14, -0.14):
            k.add('rubber', cyl(0.010, 0.007, 0.012, 12, caps='bottom'), at=(s_ * 0.125, 0.0035, z), color=C.rubber)
    _tw_carriage(k, -0.074, 0.134, 0.352, '#efe9db', '#2a2d31')
    k.add('metal', prism(rrect(0.20, 0.046, 0.006, 2), 0.0016, 0.0005, 1), at=(0, 0.150, -0.103), rot=(-22, 0, 0), color='#c9ced4', grain='x', uv='box')
    _tw_paper(k, -0.074, 0.134, 0.19, '#f4f0e4', ('MEETING NOTES', '1. WE MET', '2. WE AGREED', '   TO MEET', ''))


def _tw_electric(k: Kit, col) -> None:
    W = 0.352
    side = round_poly([(0.176, 0.008), (0.178, 0.030), (0.070, 0.066), (0.050, 0.120), (-0.020, 0.138), (-0.128, 0.138), (-0.172, 0.110), (-0.174, 0.008)], [0.004, 0.014, 0.012, 0.014, 0.012, 0.018, 0.016, 0.004], 4)
    body = prism(side, W).rot(y=-90)
    well = prism(rrect(0.262, 0.096, 0.004, 2), 0.05).rot(x=-90 + 18.5).move(0.0, 0.074, 0.116)
    slot_ = box(W - 0.06, 0.07, 0.066, 0.006, 2).move(0, 0.150, -0.052)
    body = body.minus(well).minus(slot_).bevel(0.0034, 2, angle=38)
    k.add('plastic', body.shade(32), color=col, uv='box')
    # split lines of the housing: cheeks, hinged cover, base pan
    sd = np.array(side)
    nn = np.roll(sd, -1, 0) - np.roll(sd, 1, 0)
    nn = np.stack([nn[:, 1], -nn[:, 0]], 1)
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
    if ((sd - sd.mean(0)) * nn).sum() < 0:
        nn = -nn
    keep = [i for i in range(len(sd)) if sd[i][1] > 0.012]
    q_ = sd[keep] + nn[keep] * 0.0003
    for s_ in (-1, 1):
        x = s_ * (W / 2 - 0.0215)
        G = np.array([[(x - 0.0006, y, z) for z, y in q_], [(x + 0.0006, y, z) for z, y in q_]])
        k.add('plastic', sheet(G, 80), color='#4a4132', cull=False, crevice=0, uv='box')
        g_ = np.array([[(s_ * (W / 2 + 0.0002), 0.0205 + a, z) for z in (-0.170, 0.172)] for a in (-0.0005, 0.0005)])
        k.add('plastic', sheet(g_, 80), color='#4a4132', cull=False, crevice=0, uv='box')
    k.add('plastic', plane(W - 0.043, 0.0011), at=(0, 0.0705, 0.0690), rot=(-40, 0, 0), color='#4a4132', cull=False, crevice=0, uv='box')
    # margin scale in front of the platen
    k.add('metal', box(W - 0.075, 0.0012, 0.013, 0.0004, 1), at=(0, 0.1372, -0.0105), rot=(4, 0, 0), color='#c9c3b4', grain='x')
    for i in range(41):
        k.add('paint', plane(0.0006, (0.0062 if i % 10 == 0 else 0.0044 if i % 5 == 0 else 0.0028), axis='y'), at=(-0.128 + 0.256 * i / 40, 0.1384, -0.0125), rot=(4, 0, 0), color='#26282a', cull=False, crevice=0)
    for i in range(5):
        text(k, str(i * 20), 0.0034, at=(-0.128 + 0.064 * i, 0.1383, -0.0066), rot=(-86, 0, 0), color='#26282a')
    k.add('plastic', prism(rrect(0.266, 0.100, 0.004, 2), 0.001).rot(x=-90 + 18.5), at=(0, 0.0500, 0.1085), color='#201e1b', cull=False)
    k.add('plastic', box(W - 0.066, 0.002, 0.062), at=(0, 0.1155, -0.052), color='#161514', cull=False)
    # the printing ball on its carrier
    k.add('chrome', cyl(0.004, W - 0.07, seg=10, axis='x', caps='none'), at=(0, 0.123, -0.034), color='#aeb4ba')
    k.add('plastic', box(0.052, 0.016, 0.036, 0.003, 1), at=(-0.052, 0.127, -0.034), color='#2b2926')
    k.add('chrome', lathe([(0.008, 0), (0.0155, 0.004), (0.0175, 0.011), (0.0155, 0.018), (0.008, 0.021), (0, 0.021)], 18, sharp=50), at=(-0.052, 0.134, -0.038), color='#c9ced4')
    k.add('rubber', cyl(0.017, W - 0.062, seg=22, axis='x', caps='none'), at=(0, 0.140, -0.070), color='#191a1b')
    for s_ in (-1, 1):
        k.add('plastic', lathe([(0.004, 0), (0.017, 0.001), (0.017, 0.010), (0.015, 0.0125), (0, 0.0128)], 18, sharp=40).rot(z=-90 * s_), at=(s_ * (W / 2 - 0.0135), 0.140, -0.070), color='#2b2926')
    k.add('plastic', box(W - 0.07, 0.004, 0.030, 0.001, 1), at=(0, 0.152, -0.103), rot=(-58, 0, 0), color=lin(col).shade(0.92))
    _tw_keys(k, 'low', 0, 0.143, 0.0465, 0.0205, 0.0070)
    for i, (c, x) in enumerate((('#7d2a20', 0.146), ('#3b3733', 0.146), ('#3b3733', 0.146))):
        k.add('plastic', box(0.018, 0.0062, 0.0155 if i else 0.034, 0.0014, 1), at=(x, 0.0535 + i * 0.0105 + (0.001 if i else 0), 0.128 - i * 0.028), rot=(18, 0, 0), color=c)
    with k.frame(at=(-0.118, 0.0945, 0.0615), rot=(-70, 0, 0)):
        k.add('metal', prism(rrect(0.086, 0.014, 0.001, 1), 0.001).drop('nz'), color='#26282a', uv='box')
        text(k, 'BALLPARK E', 0.0062, color='#d8d2c4', seg=1, track=0.32, lift=0.0010)
    k.add('glow', plane(0.006, 0.002), at=(0.110, 0.0945, 0.0620), rot=(-70, 0, 0), color=(1.6, 0.35, 0.12), cull=False)
    with k.frame(at=(0, 0.055, -0.1742), rot=(0, 180, 0)):
        hw.louvres(k, 0.16, 6, 0.008, 0.0034)
    for s_ in (-1, 1):
        for z in (0.14, -0.14):
            k.add('rubber', cyl(0.012, 0.008, seg=12, caps='bottom'), at=(s_ * 0.14, 0.004, z), color=C.rubber)
    _tw_paper(k, -0.070, 0.140, 0.21, '#f6f4ee', ('FINAL VERSION', 'V2 (FINAL)', 'REVISED DRAFT', 'OF THE FINAL', ''))


@_story('typewriter', budget=13000)  # the glass-key one; the others 5–6.5k
def typewriter(k: Kit) -> None:
    """0 = black enamel with gold lines, glass keys, 1930s · 1 = 1960s portable (`color` = shell) · 2 = electric ball
    machine, 1970s (`color` = shell). A page is always half written."""
    col = k.accent('#1f7f79', '#1f7f79', '#cdbd9c')
    n0 = len(k.parts)
    v = k.v % 3
    if v == 0:
        _tw_antique(k)
    elif v == 1:
        _tw_portable(k, col)
    else:
        _tw_electric(k, col)
    k.gap = 0.03
    P = np.concatenate([p.P[p.T.ravel()] for p in k.parts[n0:]])
    lo, hi = P.min(0), P.max(0)
    s_ = np.array([k.w, k.h, k.d]) * 0.995 / (hi - lo)
    u = float(np.median(s_))
    s_ = np.clip(s_, u * 0.94, u * 1.06)
    s_ = s_ * min(1.0, *(np.array([k.w, k.h, k.d]) / ((hi - lo) * s_)))
    c = (lo + hi) / 2 * s_
    _fit(k, n0, s_, (-c[0], k.y0 - lo[1] * s_[1], -c[2]))


# ═════════════════════════════ trophies ═════════════════════════════

GOLD, SILVER = WHITE, lin('#d4d7da')


def _tr_base(k: Kit, w, h, slot='walnut', color=WHITE, title=None, steps=1, d=None) -> float:
    """Block (or stepped tower) with an engraved plate; returns its top."""
    y, hh = 0.0, h / steps
    d = d or w
    for i in range(steps):
        f = 1 - 0.17 * i
        k.add(slot, box(w * f, hh, d * f, 0.0016, 1), at=(0, y + hh / 2, 0), color=color, grain='x')
        if i == 0 and title:
            pw = w * f * 0.82
            ph = min(hh * 0.62, 0.021)
            k.add('brass', plane(pw, ph), at=(0, y + hh / 2, d * f / 2 + 0.0005), cull=False, crevice=0, uv='box')
            text(k, title, 0.0072, at=(0, y + hh / 2, d * f / 2 + 0.0008), color='#1a1613', fit=pw * 0.88, seg=1, weight=0.16)
        y += hh
    return y


def _tr_cup(k: Kit, y, h, metal, col, handles=2, lid=False, seg=18) -> None:
    r = h * 0.30
    pr = [(0, 0), (r * 0.62, 0), (r * 0.66, h * 0.02), (r * 0.60, h * 0.05), (r * 0.22, h * 0.10), (r * 0.15, h * 0.16), (r * 0.27, h * 0.20), (r * 0.15, h * 0.24), (r * 0.20, h * 0.33), (r * 0.62, h * 0.42),
          (r * 0.86, h * 0.56), (r * 0.90, h * 0.74), (r * 0.93, h * 0.80), (r * 1.0, h * 0.82), (r * 0.97, h * 0.84), (r * 0.88, h * 0.82), (r * 0.80, h * 0.62), (r * 0.3, h * 0.44), (0, h * 0.43)]
    k.add(metal, lathe(pr, seg, sharp=38), at=(0, y, 0), color=col)
    for i in range(handles):
        s_ = -1 if i else 1
        P = [(s_ * r * 0.86, y + h * 0.75, 0), (s_ * r * 1.30, y + h * 0.80, 0), (s_ * r * 1.42, y + h * 0.62, 0), (s_ * r * 1.05, y + h * 0.46, 0), (s_ * r * 0.60, y + h * 0.42, 0)]
        k.add(metal, tube(P, r * 0.062, 7, 5, caps=None), color=col)
    if lid:
        k.add(metal, lathe([(r * 0.95, 0), (r * 0.90, h * 0.03), (r * 0.5, h * 0.09), (r * 0.12, h * 0.115), (r * 0.10, h * 0.14), (r * 0.17, h * 0.165), (r * 0.10, h * 0.19), (0, h * 0.195)], seg, sharp=38), at=(0, y + h * 0.84, 0), color=col)


@functools.lru_cache(maxsize=4)
def _thumb_geo():
    """Thumb up, about 1 high, centred on x/z, standing on y = 0 (fist lying on its side)."""
    def fn(p):
        d = _boxd(p, (0, 0.30, 0), (0.17, 0.24, 0.23), 0.10)
        for i, y in enumerate((0.485, 0.365, 0.245, 0.130)):  # curled fingers toward +X
            r = (0.070, 0.074, 0.070, 0.060)[i]
            e = _cone(p, (0.10, y, 0.235), (0.215, y, 0.10), r, r)
            e = _smin(e, _cone(p, (0.215, y, 0.10), (0.195, y, -0.09), r, r * 0.9), 0.03)
            d = _smin(d, e, 0.018)
        th = _cone(p, (-0.02, 0.45, 0.11), (-0.03, 0.72, 0.13), 0.092, 0.074)
        th = _smin(th, _cone(p, (-0.03, 0.72, 0.13), (-0.03, 0.905, 0.075), 0.074, 0.070), 0.03)
        d = _smin(d, th, 0.05)
        cuff = _boxd(p, (-0.02, 0.29, -0.35), (0.15, 0.22, 0.10), 0.05)
        return _smin(np.minimum(d, cuff), _cone(p, (0, 0.29, -0.2), (0, 0.29, -0.35), 0.17, 0.17), 0.02)
    return _iso(fn, (-0.32, -0.02, -0.52), (0.40, 1.04, 0.40), 0.034, 1000)


@functools.lru_cache(maxsize=2)
def _winner_geo():
    """The figure on top of every trophy, arms up, about 1 high."""
    def fn(p):
        q = p.copy()
        q[:, 0] = np.abs(q[:, 0])
        d = _ell(p, (0, 0.90, 0.0), (0.058, 0.072, 0.064))
        t = _cone(p, (0, 0.60, 0), (0, 0.72, 0), 0.075, 0.100)
        t = _smin(t, _cone(p, (0, 0.52, 0), (0, 0.60, 0), 0.080, 0.070), 0.04)
        t = _smin(t, _cone(p, (0, 0.76, 0), (0, 0.86, 0), 0.036, 0.032), 0.03)
        leg = _smin(_cone(q, (0.045, 0.50, 0), (0.060, 0.27, 0.012), 0.068, 0.045), _cone(q, (0.060, 0.27, 0.012), (0.070, 0.05, -0.012), 0.043, 0.026), 0.03)
        leg = _smin(leg, _cone(q, (0.070, 0.025, -0.02), (0.080, 0.020, 0.065), 0.024, 0.018), 0.02)
        arm = _smin(_cone(q, (0.105, 0.755, 0), (0.185, 0.86, 0), 0.038, 0.030), _cone(q, (0.185, 0.86, 0), (0.150, 1.03, 0.01), 0.030, 0.022), 0.02)
        d = np.minimum(d, _smin(_smin(t, leg, 0.045), arm, 0.035))
        return _smin(d, _cone(p, (0, 0.76, 0), (0, 0.88, 0), 0.034, 0.034), 0.02)
    return _iso(fn, (-0.26, -0.03, -0.16), (0.26, 1.10, 0.18), 0.026, 1100)


def _trophy(k: Kit, name: str, s: float, velvet) -> float:
    """One absurd award about `s` high, standing on y = 0. Returns the width it takes."""
    if name == 'cup':  # one handle fell off; nobody noticed
        y = _tr_base(k, s * 0.34, s * 0.16, 'marble', '#3a3634', 'MOST IMPROVED')
        with k.frame(rot=(0, -20, 0)):
            _tr_cup(k, y, s * 0.80, 'brass', GOLD, 1, True)
        return s * 0.56
    if name == 'loving':
        y = _tr_base(k, s * 0.30, s * 0.14, 'walnut', WHITE, 'BEST ATTENDANCE (ONLY ONE HERE)')
        _tr_cup(k, y, s * 0.82, 'chrome', SILVER, 2)
        return s * 0.62
    if name == 'tiny':  # very large base, very small cup
        y = _tr_base(k, s * 0.44, s * 0.80, 'walnut', WHITE, 'PARTICIPATION', 4)
        _tr_cup(k, y, s * 0.16, 'brass', GOLD, 2, seg=14)
        return s * 0.48
    if name == 'thumb':
        y = _tr_base(k, s * 0.42, s * 0.16, 'marble', '#ece5db', 'GOOD ENOUGH 2021')
        k.add('brass', _scaled(_thumb_geo(), s * 0.82), at=(0.0, y - 0.001, 0.0), rot=(0, 28, 0), uv='seamless')
        return s * 0.48
    if name == 'carrier':  # the figure carries the scope
        y = _tr_base(k, s * 0.28, s * 0.13, 'marble', '#3a3634', 'SCOPE CARRIER OF THE YEAR')
        k.add('brass', _scaled(_winner_geo(), s * 0.56), at=(0, y, 0), uv='seamless')
        k.add('brass', box(s * 0.40, s * 0.27, s * 0.30, s * 0.008, 1), at=(0.006, y + s * 0.58 + s * 0.135, 0), rot=(0, 9, 3), color='#d8bf8f')
        k.add('brass', box(s * 0.402, s * 0.272, s * 0.06, s * 0.004, 1), at=(0.006, y + s * 0.58 + s * 0.135, 0), rot=(0, 9, 3), color='#a98c58')
        return s * 0.44
    if name == 'growth':  # bars rise, the last one lies down
        w = s * 0.62
        y = _tr_base(k, w, s * 0.16, 'walnut', WHITE, 'GROWTH (PROJECTED)', d=s * 0.26)
        for i in range(4):
            hh = s * (0.16 + 0.17 * i)
            k.add('brass', box(s * 0.095, hh, s * 0.095, 0.0012, 1), at=(-w / 2 + s * (0.085 + 0.118 * i), y + hh / 2, 0), grain='y')
        with k.frame(at=(w / 2 - s * 0.045, y, 0), rot=(0, 0, 0)):
            k.add('brass', box(s * 0.08, s * 0.14, s * 0.095, 0.0012, 1), at=(-s * 0.012, s * 0.068, 0), rot=(0, 0, -17), color='#b89f73')
        return s * 0.66
    if name == 'stapler':
        y = _tr_base(k, s * 0.95, s * 0.22, 'marble', '#ece5db', 'BINDING COMMITMENT AWARD', d=s * 0.40)
        L = s * 0.82
        k.add('brass', box(L, s * 0.05, s * 0.17, s * 0.02, 2), at=(0, y + s * 0.025, 0), grain='x')
        with k.frame(at=(-L * 0.42, y + s * 0.16, 0), rot=(0, 0, 11)):
            k.add('brass', box(L * 0.92, s * 0.10, s * 0.145, s * 0.032, 2), at=(L * 0.44, s * 0.05, 0), grain='x')
            k.add('brass', box(L * 0.86, s * 0.04, s * 0.09, s * 0.006, 1), at=(L * 0.42, -s * 0.015, 0), color='#a98c58', grain='x')
        for s_ in (-1, 1):
            k.add('brass', prism(round_poly([(-0.10 * s, 0), (0.06 * s, 0), (0.03 * s, 0.20 * s), (-0.07 * s, 0.20 * s)], 0.02 * s, 2), s * 0.012), at=(-L * 0.40, y + s * 0.03, s_ * s * 0.082))
        return s * 1.0
    if name == 'plane':
        y = _tr_base(k, s * 0.36, s * 0.13, 'marble', '#3a3634', 'ALL HANDS, ONE PILOT')
        P = [(-s * 0.08, y, 0), (-s * 0.05, y + s * 0.26, 0), (s * 0.02, y + s * 0.48, 0), (s * 0.04, y + s * 0.58, 0)]
        k.add('brass', tube(P, s * 0.010, 8, 6), color='#cdb788')
        n = len(k.parts)
        with k.frame(at=(s * 0.05, y + s * 0.62, 0), rot=(0, 90, 0)):
            with k.frame(rot=(-24, 0, 0)):
                _plane_model(k, s * 0.62, WHITE, '#b89f73')
        for p in k.parts[n:]:
            p.slot = 'metal'
            p.C = p.C * np.array(lin('#e0b466').rgb)
        return s * 0.56
    if name == 'crystal':  # it could have been an email
        y = _tr_base(k, s * 0.30, s * 0.10, 'gloss', '#15171a', 'COULD HAVE BEEN AN EMAIL', d=s * 0.2)
        o = [(-s * 0.13, 0), (s * 0.13, 0), (s * 0.13, s * 0.62), (-s * 0.13, s * 0.86)]
        k.add('clear', prism(o, s * 0.055, s * 0.008, 1), at=(0, y + 0.0006, 0), color=(0.16, 0.26, 0.28), uv='box')
        with k.frame(at=(0, y + s * 0.40, s * 0.0285)):
            for a, b in (((-0.075, -0.05), (0.075, -0.05)), ((0.075, -0.05), (0.075, 0.05)), ((0.075, 0.05), (-0.075, 0.05)), ((-0.075, 0.05), (-0.075, -0.05)), ((-0.075, 0.05), (0, -0.008)), ((0, -0.008), (0.075, 0.05))):
                k.add('paint', bar((a[0] * s, a[1] * s, 0), (b[0] * s, b[1] * s, 0), s * 0.009, 0.0006, up=(0, 0, 1)), color='#e8f0f0', cull=False, crevice=0)
        return s * 0.34
    if name == 'cube':
        y = _tr_base(k, s * 0.44, s * 0.14, 'walnut', WHITE, 'DEEP DIVE CHAMPION')
        with k.frame(at=(0, y, 0), rot=(0, 24, 0)):
            _persp_cube(k, s * 0.44, s * 0.27, s * 0.36, '#80705c', '#d9bd90', WHITE, 3)
        return s * 0.5
    if name == 'chair':
        y = _tr_base(k, s * 0.36, s * 0.14, 'marble', '#ece5db', 'LAST TO LEAVE THE MEETING')
        for i in range(5):
            a = i * 72 * DEG
            k.add('brass', rod((0, y + s * 0.045, 0), (math.cos(a) * s * 0.15, y + s * 0.022, math.sin(a) * s * 0.15), s * 0.011, 6))
            k.add('brass', sphere(s * 0.018, 8, 6), at=(math.cos(a) * s * 0.15, y + s * 0.018, math.sin(a) * s * 0.15))
        k.add('brass', cyl(s * 0.016, s * 0.24, seg=8), at=(0, y + s * 0.15, 0))
        with k.frame(at=(0, y + s * 0.28, 0), rot=(0, 32, 0)):
            k.add('brass', box(s * 0.26, s * 0.045, s * 0.25, s * 0.02, 2))
            k.add('brass', box(s * 0.24, s * 0.34, s * 0.03, s * 0.014, 2), at=(0, s * 0.26, -s * 0.13), rot=(-9, 0, 0))
            k.add('brass', box(s * 0.05, s * 0.12, s * 0.015), at=(0, s * 0.06, -s * 0.128), color='#a98c58')
            for s_ in (-1, 1):
                k.add('brass', tube(fillet([(s_ * s * 0.12, 0, s * 0.05), (s_ * s * 0.15, s * 0.12, s * 0.05), (s_ * s * 0.15, s * 0.12, -s * 0.09)], s * 0.03, 3), s * 0.011, 6, smooth=0))
        return s * 0.40
    if name == 'shield':  # leans against the back; three of twelve plates were ever used
        with k.frame(at=(0, s * 0.035, -s * 0.05), rot=(-10, 0, 0)):
            o = [(0, 0.0), (0.24, 0.16), (0.34, 0.42), (0.34, 0.86), (0.20, 0.92), (0, 0.98), (-0.20, 0.92), (-0.34, 0.86), (-0.34, 0.42), (-0.24, 0.16)]
            k.add('walnut', prism(round_poly([(x * s, y * s) for x, y in o], 0.04 * s, 3), s * 0.035, s * 0.008, 2), at=(0, 0, 0), grain='y')
            k.add('brass', prism(round_poly([(x * s * 0.46, (y * 0.46 + 0.36) * s) for x, y in o], 0.02 * s, 2), s * 0.012, s * 0.003, 1), at=(0, 0, s * 0.02), grain='y')
            text(k, 'Q', s * 0.16, at=(0, s * 0.60, s * 0.0262), color='#3a2f1c', seg=2)
            for i, (x, y) in enumerate(((-0.2, 0.28), (0.2, 0.28), (-0.25, 0.46), (0.25, 0.46), (-0.25, 0.64), (0.25, 0.64), (-0.25, 0.80), (0.25, 0.80), (0, 0.18), (0, 0.90))):
                k.add('brass', plane(s * 0.13, s * 0.055), at=(x * s, y * s, s * 0.0185), color=WHITE if i < 3 else '#d6c9ad', cull=False, crevice=0, uv='box')
                if i < 3:
                    text(k, ('Q1', 'Q2', 'Q5')[i], s * 0.03, at=(x * s, y * s, s * 0.0188), color='#1a1613', seg=1)
        k.add('walnut', box(s * 0.34, s * 0.075, s * 0.16, 0.002, 1), at=(0, s * 0.0375, -s * 0.045), grain='x')
        return s * 0.70
    if name == 'medal':  # velvet easel with a medal on its ribbon
        with k.frame(rot=(-14, 0, 0)):
            k.add('velvet', box(s * 0.44, s * 0.62, s * 0.03, s * 0.008, 1), at=(0, s * 0.31, 0), color=velvet)
            for s_ in (-1, 1):
                k.add('fabric', prism([(0, 0), (s_ * s * 0.05, 0), (s_ * s * 0.12, s * 0.26), (s_ * s * 0.06, s * 0.26)], 0.0012), at=(0, s * 0.30, s * 0.018), color='#e65a3f' if s_ > 0 else '#efe9dd')
            k.add('brass', cyl(s * 0.10, s * 0.018, seg=26, bevel=s * 0.004, axis='z'), at=(0, s * 0.24, s * 0.026))
            text(k, '2', s * 0.10, at=(0, s * 0.24, s * 0.0352), color='#5a4826', seg=2)
        k.add('walnut', box(s * 0.5, s * 0.05, s * 0.2, 0.002, 1), at=(0, s * 0.025, 0.004), grain='x')
        return s * 0.54
    if name == 'bulb':  # a good idea, never plugged in
        y = _tr_base(k, s * 0.36, s * 0.15, 'walnut', WHITE, 'BEST IDEA (UNUSED)')
        k.add('brass', lathe([(s * 0.085, 0), (s * 0.085, s * 0.02), (s * 0.055, s * 0.03)] + [(s * (0.055 if j % 2 else 0.062), s * (0.035 + 0.0125 * j)) for j in range(9)] + [(s * 0.050, s * 0.150), (s * 0.062, s * 0.165)], 18, sharp=50), at=(0, y, 0), uv='box')
        k.add('clear', lathe([(s * 0.058, s * 0.150), (s * 0.070, s * 0.215), (s * 0.135, s * 0.330), (s * 0.172, s * 0.450), (s * 0.165, s * 0.555), (s * 0.115, s * 0.640), (s * 0.045, s * 0.675), (0, s * 0.680)], 20, sharp=70), at=(0, y, 0), color=(0.10, 0.12, 0.11), cull=False)
        for sx in (-1, 1):
            k.add('metal', rod((sx * s * 0.018, y + s * 0.15, 0), (sx * s * 0.055, y + s * 0.40, 0), s * 0.0045, 5), color='#aeb4ba')
        P = [(s * (-0.055 + 0.11 * j / 12), y + s * (0.40 + 0.035 * (j % 2)), s * 0.012 * math.sin(j)) for j in range(13)]
        k.add('brass', tube(P, s * 0.0045, 5, smooth=0), color=WHITE)
        return s * 0.40
    if name == 'megaphone':
        y = _tr_base(k, s * 0.42, s * 0.17, 'marble', '#3a3634', 'LOUDEST REPLY-ALL', d=s * 0.30)
        k.add('brass', cyl(s * 0.018, s * 0.17, seg=10), at=(-s * 0.02, y + s * 0.085, 0), color='#cdb788')
        with k.frame(at=(0, y + s * 0.30, 0), rot=(0, 24, 0)), k.frame(rot=(0, 0, -90 + 14)):
            k.add('brass', lathe([(0, -s * 0.31), (s * 0.055, -s * 0.31), (s * 0.055, -s * 0.27), (s * 0.075, -s * 0.24), (s * 0.075, -s * 0.12), (s * 0.085, -s * 0.06), (s * 0.130, s * 0.10), (s * 0.215, s * 0.24), (s * 0.225, s * 0.245), (s * 0.222, s * 0.255), (s * 0.205, s * 0.245), (s * 0.120, s * 0.10), (s * 0.06, -s * 0.05), (0, -s * 0.06)], 22, sharp=45), uv='box')
            k.add('brass', tube([(s * 0.070, -s * 0.22, 0), (s * 0.150, -s * 0.20, 0), (s * 0.155, -s * 0.09, 0), (s * 0.078, -s * 0.08, 0)], s * 0.013, 7, 4), color='#cdb788')
        return s * 0.62
    if name == 'salver':  # an engraved plate on a wire easel
        k.add('walnut', box(s * 0.44, s * 0.07, s * 0.22, 0.002, 1), at=(0, s * 0.035, 0), grain='x')
        for sx in (-1, 1):
            k.add('brass', tube(fillet([(sx * s * 0.13, s * 0.17, s * 0.07), (sx * s * 0.13, s * 0.075, s * 0.07), (sx * s * 0.13, s * 0.075, -s * 0.05), (sx * s * 0.05, s * 0.50, -s * 0.09)], s * 0.02, 3), s * 0.008, 6, smooth=0), color='#cdb788')
        with k.frame(at=(0, s * 0.44, s * 0.012), rot=(-13, 0, 0)):
            k.add('chrome', lathe([(0, 0.0), (s * 0.25, 0.0), (s * 0.27, s * 0.010), (s * 0.35, s * 0.022), (s * 0.362, s * 0.030), (s * 0.355, s * 0.036), (s * 0.34, s * 0.030)], 32, sharp=40).rot(x=90), color=SILVER)
            k.add('chrome', lathe([(s * 0.35, s * 0.018), (s * 0.27, s * 0.002), (0, -s * 0.004)], 32, sharp=60).rot(x=90), color=SILVER.shade(0.8))
            for j, (q, z_) in enumerate((('25', 0.12), ('YEARS OF', 0.036), ('PENDING', 0.036))):
                text(k, q, s * z_, at=(0, s * (0.075, -0.045, -0.110)[j], s * 0.0012), color='#3a3f46')
        return s * 0.76
    if name == 'diploma':  # framed, leaning, signed by the person it praises
        with k.frame(at=(0, 0, s * 0.02), rot=(-12, 0, 0)):
            W, H = s * 0.86, s * 0.66
            k.add('walnut', prism(rrect(W, H), s * 0.035, s * 0.006, 1, holes=[rrect(W - s * 0.10, H - s * 0.10)]), at=(0, H / 2, 0), grain='x')
            k.add('paper', plane(W - s * 0.09, H - s * 0.09), at=(0, H / 2, s * 0.002), color='#f2ead6', cull=False)
            k.add('paint', prism(rrect(W - s * 0.15, H - s * 0.15), 0.0004, holes=[rrect(W - s * 0.165, H - s * 0.165)]).drop('nz'), at=(0, H / 2, s * 0.003), color='#a8905f', cull=False, uv='box', crevice=0)
            for q, z_, y in (('CERTIFICATE', 0.058, 0.17), ('OF EXISTENCE', 0.034, 0.10), ('AWARDED TO', 0.020, 0.035), ('THE UNDERSIGNED', 0.030, -0.02)):
                text(k, q, s * z_, at=(0, H / 2 + s * y, s * 0.003), color='#26364d')
            P = catmull([(-0.20, -0.13, 0), (-0.17, -0.09, 0), (-0.14, -0.15, 0), (-0.10, -0.10, 0), (-0.07, -0.14, 0), (0.02, -0.115, 0)], 4) * s
            k.add('paint', sweep([(-s * 0.003, 0), (s * 0.003, 0)][::-1], P + _V(0, H / 2, s * 0.0036), up=(0, 0, 1), caps=False), color='#26364d', cull=False, crevice=0)
            k.add('gloss', prism([(s * (0.050 + 0.007 * math.cos(9 * a)) * math.cos(a), s * (0.050 + 0.007 * math.cos(9 * a)) * math.sin(a)) for a in np.linspace(0, TAU, 37)[:-1]], s * 0.010, s * 0.003, 1), at=(s * 0.22, H / 2 - s * 0.12, s * 0.006), color='#8d2a22')
        k.add('walnut', bar((0, s * 0.45, -s * 0.10), (0, s * 0.004, -s * 0.26), s * 0.05, s * 0.012), color='#b9b0a6')
        return s * 0.90
    # an empty stand
    y = _tr_base(k, s * 0.46, s * 0.18, 'walnut', WHITE, 'EMPLOYEE OF THE CENTURY')
    k.add('velvet', cyl(s * 0.17, s * 0.03, seg=22, bevel=s * 0.01), at=(0, y + s * 0.015, 0), color=velvet)
    with k.frame(at=(0.004, y + s * 0.03, 0), rot=(-18, 6, 0)):
        k.add('paper', plane(s * 0.26, s * 0.15), at=(0, s * 0.075, 0), color='#f4f0e4', cull=False)
        k.add('paper', plane(s * 0.26, s * 0.15).rot(y=180), at=(0, s * 0.075, -0.0006), color='#e9e2cf', cull=False)
        text(k, 'ON LOAN', s * 0.03, at=(0, s * 0.10, 0.0003), color='#7a2f22', seg=1)
        text(k, 'TO LEGAL', s * 0.03, at=(0, s * 0.055, 0.0003), color='#7a2f22', seg=1)
    return s * 0.5


SHOW = (('cup', 'stapler', 'tiny', 'diploma', 'thumb', 'shield', 'carrier', 'bulb', 'growth', 'empty', 'salver', 'crystal', 'loving', 'chair', 'megaphone', 'medal', 'plane', 'cube'),
        ('carrier', 'bulb', 'crystal', 'plane', 'cube', 'megaphone', 'thumb', 'stapler', 'tiny', 'chair', 'growth', 'salver', 'cup', 'empty', 'loving', 'medal', 'diploma', 'shield'),
        ('loving', 'medal', 'tiny', 'shield', 'cup', 'salver', 'growth', 'plane', 'empty', 'carrier', 'megaphone', 'stapler', 'thumb', 'chair', 'bulb', 'diploma', 'crystal', 'cube'))
# (height, footprint) relative to the free height of a shelf and to the award's own size
_AWARD = {'cup': (1.0, 0.60), 'loving': (0.92, 0.66), 'tiny': (0.95, 0.50), 'thumb': (0.74, 0.52), 'carrier': (1.0, 0.50), 'growth': (0.66, 0.68), 'stapler': (0.40, 1.02), 'plane': (0.88, 0.62), 'crystal': (0.82, 0.36), 'cube': (0.66, 0.60), 'chair': (0.80, 0.44),
          'shield': (0.97, 0.72), 'medal': (0.70, 0.56), 'empty': (0.46, 0.52), 'bulb': (0.88, 0.42), 'megaphone': (0.86, 0.62), 'salver': (0.92, 0.78), 'diploma': (0.92, 0.94)}


@_story('trophyCase', budget=25000)
def trophy_case(k: Kit) -> None:
    """Awards for nothing in particular. 0 = walnut and brass cabinet, velvet back · 1 = black steel vitrine with light lines ·
    2 = oak school cabinet with a cork back and sliding glass. `color` = the back panel or cloth."""
    w, h, d, v = k.w, k.h, k.d, k.v % 3
    velvet = k.accent('#1f4a3a', '#7d1f2a', '#efe3cf')
    vd = lin(('#5c1a22', '#7d1f2a', '#26364d')[v])
    glass = (0.022, 0.028, 0.028)
    with k.frame(at=(0, k.y0, 0)):
        bays = max(1, round(w / 0.85))
        tall = h > 1.45
        if v == 0:
            bh = min(0.58, h * 0.29) if tall else 0.10
            ch = 0.115 if tall else 0.05
        elif v == 1:
            bh = min(0.42, h * 0.22) if tall else 0.08
            ch = 0.07
        else:
            bh = min(0.34, h * 0.18) if tall else 0.09
            ch = 0.078 if tall else 0.05
        gh = h - bh - ch
        y0, y1 = bh, h - ch
        wood = {0: 'walnut', 2: 'oak'}.get(v)
        inner_d = d - 0.05
        # ── case ──
        if v in (0, 2):
            t = 0.026
            if bh > 0.2:
                pl = 0.07
                k.add(wood, box(w - 0.03, pl, d - 0.045), at=(0, pl / 2, -0.006), color='#b9b0a6', grain='x')
                k.add(wood, box(w - 0.006, bh - pl, d - 0.044, 0.002, 1), at=(0, pl + (bh - pl) / 2, -0.020), grain='y')
                k.add('plastic', plane(w - 0.03, bh - pl - 0.03), at=(0, pl + (bh - pl) / 2, d / 2 - 0.0415), color='#0c0a09', cull=False, uv='box', crevice=0)
                nd = bays * 2
                dw = (w - 0.03) / nd
                for i in range(nd):
                    x = -(w - 0.03) / 2 + dw * (i + 0.5)
                    fw, fh = dw - 0.003, bh - pl - 0.036
                    with k.frame(at=(x, pl + (bh - pl) / 2, d / 2 - 0.028)):
                        k.add(wood, box(fw, fh, 0.018, 0.0016, 2), grain='y')
                        # raised field with a fine bead
                        k.add(wood, prism(rrect(fw - 0.10, fh - 0.10, 0.002, 1), 0.007, 0.0045, 1).drop('nz'), at=(0, 0, 0.0115), color='#f6efe6', grain='y')
                        if v == 0:
                            k.add('brass', sweep(rrect(0.0022, 0.0022), [(a, b, 0) for a, b in rrect(fw - 0.074, fh - 0.074)], closed=True, up=(0, 0, 1)), at=(0, 0, 0.0095), color='#c9b283')
                        with k.frame(at=((fw / 2 - 0.028) * (1 if i % 2 == 0 else -1), fh * 0.30, 0.009)):
                            k.add('brass', lathe([(0.0045, 0), (0.0045, 0.008), (0.011, 0.012), (0.010, 0.018), (0, 0.020)], 14, sharp=45).rot(x=90), color='#c9b283' if v == 0 else '#9c8a62', uv='box')
                k.add(wood, box(w, 0.022, d - 0.004, 0.004, 2), at=(0, bh - 0.011, 0), grain='x')
            else:
                k.add(wood, box(w - 0.004, bh, d - 0.006, 0.003, 2), at=(0, bh / 2, 0), grain='x')
            # posts and sides
            for sx in (-1, 1):
                k.add(wood, box(t, gh, 0.034, 0.002, 1), at=(sx * (w / 2 - t / 2 - 0.006), y0 + gh / 2, d / 2 - 0.028), grain='y')
                k.add(wood, box(t, gh, 0.045, 0.002, 1), at=(sx * (w / 2 - t / 2 - 0.006), y0 + gh / 2, -d / 2 + 0.028), grain='y')
                k.add('clear', plane(d - 0.10, gh).rot(y=90), at=(sx * (w / 2 - 0.018), y0 + gh / 2, 0), color=glass, uv='box', cull=False)
            # back
            k.add(wood, box(w - 0.02, gh, 0.012), at=(0, y0 + gh / 2, -d / 2 + 0.010), grain='y', color='#cfc6ba')
            if v == 0:
                n = max(1, round(w / 0.7))
                for i in range(n):  # padded velvet panels
                    pw = (w - 0.075) / n
                    k.add('velvet', soft.pad(pw - 0.004, gh - 0.01, 0.022, 0.01, puff=0.005, res=0.09), at=(-(w - 0.075) / 2 + pw * (i + 0.5), y0 + gh / 2, -d / 2 + 0.022), color=velvet)
            else:
                k.add('cork', plane(w - 0.07, gh), at=(0, y0 + gh / 2, -d / 2 + 0.0168), color=velvet, uv='box')
                for i, (x, y_, c) in enumerate(((-0.30, 0.80, '#e65a3f'), (0.24, 0.44, '#2a8f88'), (0.36, 0.84, '#e3a93a'))):  # pennants
                    L = 0.26
                    with k.frame(at=(x * w * 0.9, y0 + gh * y_, -d / 2 + 0.0185), rot=(0, 0, (-14, 9, -6)[i])):
                        k.add('felt', prism([(-L / 2, 0.055), (L / 2, 0.0), (-L / 2, -0.055)], 0.002), color=c, uv='box')
                        k.add('felt', box(0.012, 0.118, 0.003), at=(-L / 2, 0, 0.0004), color='#efe9dd')
                        text(k, ('Q3', 'GO', 'MEH')[i], 0.034, at=(-L * 0.24, 0, 0.0011), color='#efe9dd', slot='felt', seg=1)
            # top: cornice / flat cap with a title
            k.add(wood, box(w - 0.02, ch - 0.02, d - 0.03, 0.002, 1), at=(0, y1 + (ch - 0.02) / 2, -0.004), grain='x')
            if v == 0 and tall:
                prof = [(0, 0), (0.003, 0), (0.004, 0.010), (0.010, 0.020), (0.018, 0.026), (0.019, 0.036), (0, 0.036)]
                path = [(w / 2 - 0.0195, h - 0.05, -d / 2 + 0.004), (w / 2 - 0.0195, h - 0.05, d / 2 - 0.0215), (-w / 2 + 0.0195, h - 0.05, d / 2 - 0.0215), (-w / 2 + 0.0195, h - 0.05, -d / 2 + 0.004)]
                k.add('walnut', _moulding(prof, path))
                k.add('walnut', slab(w, 0.014, d - 0.003, 0.002, 0.004), at=(0, h - 0.007, 0), grain='x')
                text(k, 'HALL OF ADEQUACY', 0.030, at=(0, y1 + 0.030, d / 2 - 0.0190), slot='brass', color=WHITE, seg=2, track=0.5, weight=0.14, fit=w * 0.7, lift=0.0012)
            else:
                k.add(wood, slab(w, 0.020, d - 0.003, 0.002, 0.004), at=(0, h - 0.010, 0), grain='x')
                if v == 2 and tall:
                    text(k, 'SECOND PLACES', 0.030, at=(0, y1 + 0.029, d / 2 - 0.0190), color='#33210f', seg=2, track=0.5, weight=0.17, fit=w * 0.6)
            # glazed doors: slim frames, brass hinges and a lock
            if v == 0:
                nd = bays * 2
                dw = (w - 2 * t - 0.014) / nd
                for i in range(nd):
                    x = -(w - 2 * t - 0.014) / 2 + dw * (i + 0.5)
                    st = 0.026
                    fw, fh = dw - 0.003, gh - 0.004
                    k.add('walnut', prism(rrect(fw, fh, 0.001, 1), 0.020, 0.0016, 1, holes=[rrect(fw - 2 * st, fh - 2 * st, 0.001, 1)]), at=(x, y0 + gh / 2, d / 2 - 0.018), grain='y')
                    k.add('clear', plane(fw - 2 * st + 0.006, fh - 2 * st + 0.006), at=(x, y0 + gh / 2, d / 2 - 0.020), color=glass, uv='box', cull=False)
                    side = -1 if i % 2 == 0 else 1
                    for yy in (0.16, 0.84):
                        k.add('brass', cyl(0.0045, 0.05, seg=8, bevel=0.0015, bseg=1), at=(x + side * (fw / 2), y0 + gh * yy, d / 2 - 0.0065), color='#c9b283')
                    if i % 2 == 1:
                        with k.frame(at=(x - fw / 2 + st / 2, y0 + gh * 0.46, d / 2 - 0.008)):
                            k.add('brass', prism(rrect(0.012, 0.05, 0.006, 4), 0.0016, 0.0004, 1).drop('nz'), color='#c9b283', uv='box')
                            hw.cam_lock(k, 0.0048, '#8d7b56')
            else:
                np_ = bays + 1
                pw = (w - 2 * t - 0.012) / np_ + 0.03
                for i in range(np_):  # sliding panes in two tracks, ground finger pulls
                    x = -(w - 2 * t - 0.012) / 2 + pw / 2 + i * (w - 2 * t - 0.012 - pw) / max(1, np_ - 1)
                    zz = d / 2 - 0.020 - 0.010 * (i % 2)
                    k.add('clear', box(pw, gh - 0.012, 0.005).drop('ny'), at=(x, y0 + gh / 2, zz), color=glass, uv='box', cull=False)
                    k.add('frost', cyl(0.013, 0.0004, seg=18, axis='z', caps='top'), at=(x + (pw / 2 - 0.045) * (-1 if i == 0 else 1), y0 + gh * 0.45, zz + 0.0028), color=(0.8, 0.85, 0.85), cull=False)
                    for s_ in (-1, 1):
                        k.add('clear', plane(0.005, gh - 0.012).rot(y=90 * s_), at=(x + s_ * pw / 2, y0 + gh / 2, zz), color=(0.10, 0.22, 0.18), cull=False, uv='box')
                for yy in (y0 + 0.004, y1 - 0.004):
                    k.add('metal', box(w - 2 * t - 0.012, 0.008, 0.026, 0.001, 1), at=(0, yy, d / 2 - 0.025), color='#a59a80', grain='x')
        else:
            blk = '#17191c'
            p = 0.018
            if bh > 0.2:
                k.add('paint', box(w - 0.06, 0.03, d - 0.06), at=(0, 0.015, 0), color='#0f1113')
                k.add('paint', box(w, bh - 0.03, d, 0.0025, 2), at=(0, 0.03 + (bh - 0.03) / 2, 0), color=blk)
                n = max(1, round(w / 0.7))
                for i in range(n):
                    fw = (w - 0.02) / n
                    x = -(w - 0.02) / 2 + fw * (i + 0.5)
                    k.add('paint', box(fw - 0.004, bh - 0.055, 0.008, 0.0012, 1), at=(x, 0.03 + (bh - 0.03) / 2, d / 2 + 0.0015), color='#1d2024')
                    k.add('metal', box(fw * 0.4, 0.004, 0.006), at=(x, bh - 0.030, d / 2 + 0.005), color='#8f959b', grain='x')
            else:
                k.add('paint', box(w, bh, d, 0.0025, 2), at=(0, bh / 2, 0), color=blk)
            k.add('paint', box(w, ch, d, 0.0025, 2), at=(0, h - ch / 2, 0), color=blk)
            for sx in (-1, 1):
                for sz in (-1, 1):
                    k.add('paint', box(p, gh, p, 0.0015, 1).drop('ny py'), at=(sx * (w / 2 - p / 2), y0 + gh / 2, sz * (d / 2 - p / 2)), color=blk)
                    # light line set into the inner corner
                    k.add('glow', plane(0.005, gh - 0.02).rot(y=(-45 if sx > 0 else 45) if sz > 0 else (-135 if sx > 0 else 135)), at=(sx * (w / 2 - p - 0.001), y0 + gh / 2, sz * (d / 2 - p - 0.001)), rot=(0, 180 if sz > 0 else 180, 0), color=(2.3, 2.05, 1.65), cull=False)
                k.add('clear', plane(d - 2 * p, gh).rot(y=90), at=(sx * (w / 2 - p * 0.5), y0 + gh / 2, 0), color=glass, uv='box', cull=False)
            for zz in (d / 2 - p * 0.5, -d / 2 + p * 0.5):
                k.add('clear', plane(w - 2 * p, gh), at=(0, y0 + gh / 2, zz), color=glass, uv='box', cull=False)
            k.add('velvet', box(w - 2 * p - 0.004, 0.012, d - 2 * p - 0.004, 0.003, 1), at=(0, y0 + 0.006, 0), color=velvet)
            text(k, 'AWARDS WE GAVE OURSELVES', 0.020, at=(0, h - ch / 2, d / 2), color='#e8e4da', seg=2, track=0.55, weight=0.13, fit=w * 0.75)
            with k.frame(at=(w / 2 - p / 2, y0 + gh * 0.5, d / 2)):
                hw.cam_lock(k, 0.006, '#aeb4ba')
        # ── light ──
        if v != 1:
            k.add('metal', box(w - 0.10, 0.014, 0.030, 0.002, 1), at=(0, y1 - 0.008, d / 2 - 0.066), color='#8f8468' if v == 0 else '#d7dbe0', grain='x')
            k.add('glow', plane(w - 0.12, 0.020, axis='y').rot(x=180), at=(0, y1 - 0.0158, d / 2 - 0.066), color=(7.5, 5.4, 3.0) if v == 0 else (6.0, 5.6, 4.7), cull=False)
        else:
            k.add('glow', plane(w - 0.12, 0.012, axis='y').rot(x=180), at=(0, y1 - 0.0006, 0), color=(6.5, 5.8, 4.6), cull=False)
        # ── shelves and their contents ──
        ns = max(1, round((gh - 0.02) / 0.40))
        fl = y0 + (0.0125 if v == 1 else 0.001)
        gap = (gh - 0.02) / ns
        iw = w - 0.09
        show = SHOW[v]
        q = 0
        airy = max(0.0, ns * iw / 0.19 / 18 - 1)     # big cases show more air, not more triangles
        for i in range(ns):
            y = fl if i == 0 else y0 + gap * i
            sd = inner_d - (0.055 if v != 1 else 0.02)
            sz = -0.010 if v != 1 else 0.0
            if i:
                k.add('clear', box(iw + 0.02, 0.008, sd, 0.001, 1), at=(0, y - 0.004, sz), color=(0.05, 0.075, 0.07), uv='box', cull=False)
                k.add('clear', plane(iw + 0.02, 0.008), at=(0, y - 0.004, sz + sd / 2 + 0.0004), color=(0.16, 0.42, 0.34), cull=False, uv='box')
                for sx in (-1, 1):
                    for zz in (-0.36, 0.36):
                        k.add('brass' if v == 0 else 'metal', cyl(0.004, 0.022, seg=8, axis='x', bevel=0.001, bseg=1), at=(sx * (iw / 2 + 0.006), y - 0.0125, sz + zz * sd), color='#c9b283' if v == 0 else '#8f959b')
            # sizes rise and fall along a shelf; clusters with air between them
            room = min(gap - 0.055, 0.36)
            x = -iw / 2 + k.r(0.02, 0.05)
            while True:
                nm = show[q % len(show)]
                s = room * _AWARD[nm][0] * k.r(0.94, 1.04)
                s = min(s, {'stapler': 0.20, 'growth': 0.29, 'diploma': 0.30}.get(nm, 1.0), sd * 1.9)
                need = s * _AWARD[nm][1]
                if x + need > iw / 2:
                    break
                back = {'shield': -sd * 0.22, 'diploma': -sd * 0.02, 'salver': -sd * 0.12}.get(nm)
                with k.frame(at=(x + need / 2, y + 0.0006, sz + (k.r(-0.03, 0.05) if back is None else back)), rot=(0, k.r(-9, 9), 0)):
                    _trophy(k, nm, s, vd)
                q += 1
                x += need * (1 + airy) + (k.r(0.012, 0.028) if k.r() < 0.55 else k.r(0.05, 0.10)) * (1 + airy)


# ═════════════════════════════ podium ═════════════════════════════

def _gooseneck_mic(k: Kit, a, b, bend, r=0.0042, foam='#17181a', flag=None, head=0.017, metal='#2a2d32') -> None:
    """Microphone on a flexible stem from a to b, `bend` = control offset; foam cap, optional broadcaster's flag."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    m = (a + b) / 2 + np.asarray(bend, float)
    P = catmull([a, a * 0.55 + m * 0.45 + _V(0, 0.02, 0), m, b], 6)
    k.add('metal', lathe([(0.016, 0), (0.016, 0.004), (0.009, 0.007), (0.007, 0.018), (0, 0.018)], 14, sharp=40), at=a, color=metal)
    k.add('metal', tube(P, r, 8, smooth=0), color=metal)
    u = P[-1] - P[-2]
    u /= np.linalg.norm(u)
    k.add('metal', cyl(r * 1.9, 0.030, seg=12, bevel=0.001, bseg=1).align(u, b), color='#4a4f55')
    if flag:
        c, s_ = flag
        q = b + u * 0.016
        with k.frame(at=q):
            k.add('plastic', box(0.040, 0.040, 0.040, 0.0025, 1), color=c)
            for ry in (0, 180, 90, -90):
                with k.frame(rot=(0, ry, 0)):
                    text(k, s_, 0.012, at=(0, 0, 0.0202), color='#f4f0e6', fit=0.034, seg=1, weight=0.2)
        b = b + u * 0.034
    k.add('rubber', lathe([(0, -head * 0.55), (head * 0.60, -head * 0.5), (head * 0.98, head * 0.35), (head, head * 0.9), (head * 0.78, head * 1.7), (head * 0.3, head * 2.05), (0, head * 2.1)], 14, sharp=70).align(u, b + u * head * 0.6), color=foam)


def _notes(k: Kit, w, d, tilt_text=True) -> None:
    """Speech on two sheets, lying on y = 0 of the frame, readable from −Z… the speaker's side."""
    for i, (x, r) in enumerate(((-0.02, -3), (0.05, 5))):
        k.add('paper', box(0.21, 0.0009, 0.297), at=(x, 0.0006 + i * 0.0011, 0.0), rot=(0, 180 + r, 0), color='#f4f0e6' if i else '#ebe5d6', cull=False)
    with k.frame(at=(0.05, 0.0024, 0.0), rot=(0, 185, 0)):
        for j, s_ in enumerate(('THANK EVERYONE', 'BLAME Q3', 'PAUSE FOR', 'APPLAUSE (2 S)', 'LEAVE QUICKLY')):
            text(k, s_, 0.0135, at=(-0.088, 0, -0.112 + j * 0.036), rot=(-90, 0, 0), color='#24262b' if j != 1 else '#b8362a', align='left', seg=1, weight=0.13)


@_story('podium', budget=9000)
def podium(k: Kit) -> None:
    """Speaker stands on −Z, audience on +Z. 0 = walnut with a brass mark, two goosenecks and a reading lamp · 1 = acrylic on a
    brushed steel foot · 2 = press lectern, painted (`color`), six microphones. `color` on 0 and 1 = the inlay strip."""
    w, h, d, v = k.w, k.h, k.d, k.v % 3
    col = k.accent('#7d1f2a', '#2a8f88', '#26364d')
    k.gap = 0.04  # the microphones end a little below the top
    mic = min(0.24, h * 0.21)
    ht = h - mic                      # front edge of the desk
    with k.frame(at=(0, k.y0, 0)):
        slope = 15.0
        topd = d - 0.015
        dy = math.tan(slope * DEG) * topd
        yb = ht - dy                  # rear edge (speaker's side)
        if v in (0, 2):
            slot = 'walnut' if v == 0 else 'paint'
            bc = WHITE if v == 0 else col
            t = 0.022
            wf, wb = w * (0.80 if v == 0 else 0.90), w * 0.62
            if v == 2:
                wb = wf
            fz = d / 2 - 0.045
            zb = -d / 2 + 0.050
            foot = 0.055
            # plinth
            k.add('paint' if v == 2 else 'walnut', box(w - 0.06, foot - 0.008, d - 0.03, 0.004, 2), at=(0, 0.008 + (foot - 0.008) / 2, 0), color='#17191c' if v == 2 else '#a89c90', grain='x')
            for sx in (-1, 1):
                for sz in (-1, 1):
                    with k.frame(at=(sx * (w / 2 - 0.07), 0, sz * (d / 2 - 0.06))):
                        hw.glide(k, 0.016, 0.009)
            if v == 0:
                k.add('brass', box(w - 0.070, 0.005, d - 0.040), at=(0, foot + 0.0025, 0), color='#d0bb8e', grain='x')
                k.add('walnut', slab(w - 0.076, 0.012, d - 0.046, 0.002, 0.003), at=(0, foot + 0.011, 0), color='#c9beb2', grain='x')
            yb0 = foot + (0.017 if v == 0 else 0.006)
            # front: a slightly leaning board; sides follow
            hf = ht - 0.030 - yb0
            lean = 0.030 if v == 0 else 0.0
            f = Geo([(-wb / 2, yb0, fz - lean), (wb / 2, yb0, fz - lean), (wf / 2, yb0 + hf, fz), (-wf / 2, yb0 + hf, fz)], [[0, 1, 2, 3]]).solidify(t, -1).bevel(0.0015, 1)
            k.add(slot, f, color=bc, grain='y', uv='box')
            hs = yb - 0.026 - yb0
            for sx in (-1, 1):
                o = [(fz - lean - t, yb0), (zb, yb0), (zb - 0.02, yb0 + hs), (fz - t, yb0 + hf)]
                q = []
                for z, y in o:
                    x = (wb + (wf - wb) * (y - yb0) / hf) / 2
                    q.append((sx * x, y, z))
                q2 = [(x - sx * t, y, z) for x, y, z in q]
                g = Geo(q + q2, [[0, 1, 2, 3], [7, 6, 5, 4], [0, 3, 7, 4], [1, 0, 4, 5], [2, 1, 5, 6], [3, 2, 6, 7]], sharp=30)
                if (g.face_normals()[0][0][0] > 0) != (sx > 0):
                    g = g.flip()
                k.add(slot, g.bevel(0.0015, 1), color=bc, grain='y', uv='box')
                Q = np.array(q)
                c_ = Q.mean(0)
                nn = np.cross(Q[1] - Q[0], Q[3] - Q[0])
                nn /= np.linalg.norm(nn)
                nn = nn if nn[0] * sx > 0 else -nn
                side_ = [c_ + (p - c_) * _V(1, 0.80, 0.70) for p in Q]
                side_ = [_V(p[0] + (Q[0] @ nn - p @ nn) / nn[0], p[1], p[2]) for p in side_]      # back into the plane of the board
                if v == 0:  # raised field with a brass bead
                    fld = Geo(side_, [[0, 1, 2, 3]])
                    if (fld.face_normals()[0][0] @ nn) < 0:
                        fld = fld.flip()
                    k.add('walnut', fld.solidify(0.007, 1.0).bevel(0.0035, 1), color='#f4ece2', grain='y', uv='box')
                    e_ = [c_ + (p - c_) * _V(1, 0.835, 0.755) for p in Q]
                    e_ = [_V(p[0] + (Q[0] @ nn - p @ nn) / nn[0], p[1], p[2]) + nn * 0.0006 for p in e_]
                    k.add('brass', sweep(rrect(0.0030, 0.0030), e_, closed=True, up=tuple(nn)), color='#cdb788')
                else:  # recessed grip and a stencilled number
                    k.add('rubber', prism(rrect(0.115, 0.034, 0.016, 4), 0.004, 0.001, 1).drop('nz').rot(y=90 * sx), at=_V(sx * wb / 2 + sx * 0.0012, yb0 + hs * 0.80, (fz + zb) / 2), color='#14171a', uv='box')
                    text(k, 'PRESS 2', 0.030, at=_V(sx * wb / 2, yb0 + hs * 0.60, (fz + zb) / 2), rot=(0, 90 * sx, 0), color='#c9d0d8', stencil=True)
            # inside, seen by the speaker: shelf, glass of water
            ys = yb0 + hf * 0.52
            ws = wb + (wf - wb) * 0.52 - 2 * t - 0.002
            k.add(slot, box(ws, 0.018, fz - lean * 0.5 - t - zb - 0.03), at=(0, ys, (fz - t + zb) / 2), color=bc if v == 2 else '#d8cfc4', grain='x')
            k.add('clear', lathe([(0, 0.001), (0.028, 0.001), (0.033, 0.11), (0.0315, 0.11), (0.0265, 0.006), (0, 0.006)], 20, sharp=40), at=(ws * 0.28, ys + 0.009, zb + 0.10), color=(0.05, 0.06, 0.065), cull=False)
            k.add('clear', disc(0.0295, 20), at=(ws * 0.28, ys + 0.079, zb + 0.10), color=(0.08, 0.11, 0.12), cull=False)
            for q, (bw, bt, bd, yaw, c_) in enumerate(((0.225, 0.034, 0.17, 5, '#26364d'), (0.200, 0.022, 0.145, -9, '#7d1f2a'), (0.150, 0.012, 0.105, 14, '#2a8f88'))):  # speeches of other people
                yy = ys + 0.009 + (0.0, 0.0345, 0.0570)[q]
                with k.frame(at=(-ws * 0.17, yy, zb + 0.105), rot=(0, yaw, 0)):
                    k.add('paper', box(bw - 0.008, bt - 0.005, bd - 0.006), at=(0, bt / 2, 0.002), color='#e8dfc9')
                    for y_ in (0.00125, bt - 0.00125):
                        k.add('fabric', box(bw, 0.0025, bd, 0.0008, 1), at=(0, y_, 0), color=c_)
                    k.add('fabric', box(bw, bt, 0.003, 0.001, 1), at=(0, bt / 2, -bd / 2 + 0.0012), color=c_)
                    k.add('brass', plane(bw * 0.5, 0.0035).rot(y=180), at=(0, bt / 2, -bd / 2 - 0.0006), color=WHITE, cull=False, crevice=0)
            # desk
            with k.frame(at=(0, (ht + yb) / 2, 0), rot=(-slope, 0, 0)):
                L = topd / math.cos(slope * DEG) - 0.004
                g = slab(w - 0.002, 0.026, L, 0.006, 0.0025, under=(0.010, 0.010))
                k.add(slot, g, at=(0, -0.013, 0), color=bc, grain='x')
                k.add('leather' if v == 0 else 'rubber', slab(w - 0.09, 0.003, L - 0.11, 0.006, 0.001), at=(0, 0.0012, -0.012), color='#1d3a30' if v == 0 else '#1a1c1e')
                k.add('brass' if v == 0 else 'metal', box(w - 0.09, 0.014, 0.006, 0.0015, 1), at=(0, 0.007, -L / 2 + 0.030), color='#d0bb8e' if v == 0 else '#8f959b', grain='x')
                with k.frame(at=(-0.02, 0.0030, -0.012)):
                    _notes(k, w, L)
                # the clock only the speaker sees: he is fourteen minutes over
                with k.frame(at=(w * 0.5 - 0.105, 0.001, L / 2 - 0.040), rot=(0, 180, 0)):
                    k.add('plastic', prism([(-0.016, 0.0), (0.018, 0.0), (0.010, 0.030), (-0.010, 0.034)], 0.098, 0.0025, 2).rot(y=-90), color='#1b1d20')
                    with k.frame(at=(0, 0.0165, 0.0146), rot=(-15, 0, 0)):
                        k.add('gloss', plane(0.082, 0.023), color='#0b0506', cull=False, uv='box', crevice=0)
                        text(k, '-14:32', 0.0165, at=(0.001, 0, 0.0001), color=(3.0, 0.22, 0.10), slot='glow', weight=0.16, track=0.26)
            k.add('brass' if v == 0 else 'metal', box(wf - 0.012, 0.006, 0.006, 0.001, 1), at=(0, ht - 0.036, fz + 0.0020), color='#d0bb8e' if v == 0 else '#aeb4ba', grain='x')
            if v == 0:
                # fluted front field with the brand mark: two linked squares
                with k.frame(at=(0, yb0 + hf / 2, fz - lean / 2), rot=(math.degrees(math.atan2(-lean, hf)) * -1.0, 0, 0)):
                    n = 9
                    fh = hf - 0.10
                    m0 = wb - 0.10
                    for i in range(n):
                        x = -m0 / 2 + m0 * i / (n - 1)
                        k.add('walnut', prism(arc_pts(0, 0, 0.012, 0, 180, 5), fh).rot(x=90), at=(x * 1.0, 0, 0.0006), color=grey(k.r(0.88, 1.05)), grain='y', uv='box')
                    yy = fh * 0.24
                    k.add('walnut', prism(rrect(0.20, 0.20, 0.006, 2), 0.020, 0.003, 2), at=(0, yy, 0.010), grain='x')
                    for dx, c in ((-0.018, WHITE), (0.018, '#b59c6e')):
                        k.add('brass', prism(rrect(0.095, 0.095, 0.016, 3), 0.006, 0.0015, 1, holes=[rrect(0.071, 0.071, 0.009, 3)]), at=(dx, yy - dx, 0.0225 + (0.0015 if dx > 0 else 0)), color=c)
                    k.add('velvet', box(m0 + 0.05, 0.018, 0.006), at=(0, -fh / 2 - 0.026, 0.002), color=col)
                # lamp
                a = _V(0.0, ht - 0.018, d / 2 - 0.030)
                P = [a, a + _V(0, 0.10, 0.006), a + _V(0, 0.155, -0.03), a + _V(0, 0.150, -0.085)]
                k.add('brass', lathe([(0.018, 0), (0.018, 0.005), (0.007, 0.010), (0, 0.010)], 16, sharp=40), at=a + _V(0, -0.002, 0))
                k.add('brass', tube(P, 0.0048, 9, 6), color=WHITE)
                with k.frame(at=P[-1] + _V(0, -0.006, -0.004), rot=(8, 0, 0)):
                    k.add('brass', prism(arc_pts(0, 0, 0.021, 0, 180, 9) + arc_pts(0, 0, 0.0195, 180, 0, 9), 0.19, 0).rot(y=90), color=WHITE, grain='x', uv='box', cull=False)
                    for s_ in (-1, 1):
                        k.add('brass', disc(0.0205, 18, axis='x').rot(y=0 if s_ > 0 else 180), at=(s_ * 0.095, 0, 0), color='#c9b283', cull=False, uv='box')
                    k.add('glow', cyl(0.006, 0.17, seg=8, axis='x'), at=(0, 0.006, 0), color=(4.0, 2.7, 1.35), cull=False)
                for s_ in (-1, 1):
                    A = _V(s_ * w * 0.27, ht - 0.020, d / 2 - 0.035)
                    _gooseneck_mic(k, A, _V(s_ * 0.055, h - 0.055, -0.02), (s_ * 0.03, 0.05, 0.045), r=0.0038, head=0.0155, metal='#3a3f46')
            else:
                k.add('paint', box(w * 0.80, hf * 0.34, 0.004, 0.001, 1), at=(0, yb0 + hf * 0.70, fz + 0.0022), color='#efe9dd', cull=False)
                k.decal('', w * 0.62, w * 0.155, at=(0, yb0 + hf * 0.594, fz + 0.0085), label='caption')
                for dx, dy_, c in ((-0.012, 0.012, '#2a8f88'), (0.012, -0.012, '#e65a3f')):
                    k.add('paint', prism(rrect(0.075, 0.075, 0.013, 3), 0.004, 0.0008, 1, holes=[rrect(0.055, 0.055, 0.007, 3)]), at=(dx, yb0 + hf * 0.755 + dy_, fz + 0.0062), color=c)
                text(k, 'NO QUESTIONS, PLEASE', 0.020, at=(0, yb0 + hf * 0.585, fz + 0.0044), color='#26364d', fit=w * 0.58, seg=2, track=0.3)
                # chipped edge protector and gaffer tape
                for sx in (-1, 1):
                    k.add('metal', prism([(0, 0), (sx * -0.03, 0), (sx * -0.03, 0.0015), (sx * 0.0, 0.0015)], hf).rot(x=90), at=(sx * wf / 2, yb0 + hf / 2, fz + 0.0012), color='#aeb4ba', grain='y', uv='box')
                # microphones clamped on by whoever came first
                flags = (('#b8362a', 'MEMO FM'), ('#26364d', 'CH 0'), ('#e3a93a', 'QTRLY'), None, ('#2a8f88', 'P&P TV'), None)
                cs = []
                for i, fl in enumerate(flags):
                    x = -w * 0.33 + w * 0.66 * i / 5
                    A = _V(x, ht - 0.022, d / 2 - 0.032 - 0.02 * (i % 2))
                    B = _V(x * 0.66 + k.r(-0.006, 0.006), h - 0.062 - (0.0, 0.074, 0.030, 0.088, 0.004, 0.062)[i], (0.05, 0.085, 0.02, 0.07, 0.03, 0.06)[i] - 0.02)
                    _gooseneck_mic(k, A, B, (x * 0.12, 0.035, 0.02), r=0.0036, foam=('#17181a', '#17181a', '#4a4f55', '#b8362a', '#17181a', '#26364d')[i], flag=fl, head=0.0175)
                    cs.append(A)
                    P = [A + _V(0, 0.004, 0.012), A + _V(0.004, 0.004, 0.030), (A[0] * 0.75 - w * 0.10, ht - 0.050 - 0.004 * i, d / 2 - 0.012), (-w * 0.415 - 0.0032 * i, ht - 0.115, fz + 0.010), (-w * 0.413 - 0.0036 * i, yb0 + hf * 0.42, fz + 0.0075), (-w * 0.409 - 0.0034 * i, yb0 + hf * 0.08, fz + 0.0075), (-w * 0.38 - 0.010 * i, 0.012, d / 2 - 0.012)]
                    if i % 2 == 0:
                        hw.cable(k, P, 0.0030, ('#17181a', '#26282b', '#1f3040')[i // 2], per=5, seg=6)
                for y_, r_ in ((0.40, 5), (0.12, -4)):  # gaffer tape
                    k.add('fabric', box(0.075, 0.034, 0.0012), at=(-w * 0.405, yb0 + hf * y_, fz + 0.0118), rot=(0, 0, r_), color='#c9ccd0')
        else:
            # acrylic: two bent sheets held by steel edge clamps
            st = '#c3c8cd'
            k.add('metal', slab(w - 0.004, 0.014, d - 0.004, 0.02, 0.003), at=(0, 0.013, 0), color=st, grain='x')
            for sx in (-1, 1):
                for sz in (-1, 1):
                    k.add('rubber', cyl(0.012, 0.006, seg=12), at=(sx * (w / 2 - 0.05), 0.003, sz * (d / 2 - 0.05)), color=C.rubber)
            clear, edge = (0.055, 0.07, 0.075), (0.30, 0.52, 0.52)
            wf = w * 0.84
            fz = d * 0.26
            hf = ht - 0.02 - 0.02
            k.add('clear', prism([(-wf * 0.40, 0), (wf * 0.40, 0), (wf / 2, hf), (-wf / 2, hf)], 0.012), at=(0, 0.02, fz), color=clear, uv='box', cull=False)
            for sx in (-1, 1):  # polished edges catch the light
                k.add('clear', bar((sx * wf * 0.40, 0.02, fz), (sx * wf / 2, 0.02 + hf, fz), 0.0128, 0.0024, up=(sx, 0, 0)), color=edge, cull=False)
            # spine
            zc = -0.02
            k.add('metal', box(0.09, yb + dy * 0.45 - 0.02, 0.045, 0.004, 2), at=(0, 0.02 + (yb + dy * 0.45 - 0.02) / 2, zc), color=st, grain='y')
            k.add('paint', box(0.018, (yb - 0.04) * 0.98, 0.002), at=(0, 0.03 + yb / 2 - 0.02, zc - 0.0236), color=col)
            for y in (0.12, 0.02 + hf * 0.55, 0.02 + hf * 0.88):
                for sx in (-1, 1):
                    k.add('metal', cyl(0.009, fz - zc - 0.025, seg=14, axis='z', caps='none'), at=(sx * 0.028, y, (fz + zc) / 2 + 0.011), color=st)
                    k.add('metal', cyl(0.015, 0.006, seg=18, axis='z', bevel=0.0015), at=(sx * 0.028, y, fz + 0.009), color=st)
            with k.frame(at=(0, (ht + yb) / 2, 0), rot=(-slope, 0, 0)):
                L = topd / math.cos(slope * DEG) - 0.004
                k.add('clear', slab(w - 0.004, 0.012, L, 0.012, 0.0015), at=(0, -0.006, 0), color=clear, cull=False)
                o = rrect(w - 0.003, L + 0.001, 0.012, 3)
                k.add('clear', sweep(rrect(0.0016, 0.0118), [(x, -0.006, z) for x, z in o], closed=True), color=edge, cull=False)
                k.add('metal', box(w - 0.16, 0.016, 0.008, 0.0015, 1), at=(0, 0.008, -L / 2 + 0.028), color=st, grain='x')
                k.add('metal', box(0.20, 0.006, 0.14, 0.001, 1), at=(0, -0.0155, 0), color=st, grain='x')
                with k.frame(at=(-0.02, 0.0004, 0.0)):
                    _notes(k, w, L)
            for dx, c in ((-0.022, (0.86, 0.9, 0.9)), (0.022, (0.86, 0.9, 0.9))):  # sand-blasted mark
                k.add('frost', prism(rrect(0.13, 0.13, 0.022, 4), 0.0006, holes=[rrect(0.098, 0.098, 0.012, 4)]), at=(dx, 0.02 + hf * 0.70 - dx, fz + 0.0068 + (0.0006 if dx > 0 else 0)), color=c, uv='box', cull=False)
            A = _V(w * 0.20, ht - 0.012 - 0.02, d / 2 - 0.05)
            _gooseneck_mic(k, A, _V(0.03, h - 0.052, -0.01), (0.03, 0.05, 0.035), r=0.0038, head=0.0155, metal='#8f959b')
            hw.cable(k, [A + _V(0, -0.012, 0), A + _V(0.0, -0.06, -0.02), (0.05, yb - 0.10, zc + 0.03), (0.047, 0.5, zc + 0.024), (0.047, 0.05, zc + 0.024)], 0.003, C.rubber, per=5, seg=6)


# ═════════════════════════════ directory totem ═════════════════════════════

FLOORS = (('12', 'ROOFTOP DECK'), ('11', 'WAR ROOM'), ('10', 'ATRIUM, SCOPE'), ('9', 'STAKEHOLDERS'), ('8', 'BRAND AND DESIGN'), ('7', 'COMPLIANCE'), ('6', 'SECURITY THEATER'), ('5', 'RECORDS'),
          ('4', 'THIS FLOOR DOES NOT EXIST'), ('3', 'SHIPPING, SMALL'), ('2', 'RAISED BAR'), ('1', 'ONBOARDING'), ('B2', 'THE GAP (MIND IT)'))


def _mark(k: Kit, s, at=(0, 0, 0), c1='#2a8f88', c2='#e65a3f', slot='paint', t=0.003) -> None:
    """The company's mark: two linked squares, s high, on the XY plane."""
    with k.frame(at=at):
        for o, c, z in ((-0.13 * s, c1, 0.0), (0.13 * s, c2, t * 0.4)):
            k.add(slot, prism(rrect(s * 0.72, s * 0.72, s * 0.13, 4), t, 0, holes=[rrect(s * 0.51, s * 0.51, s * 0.07, 4)]).drop('nz'), at=(o, -o, t / 2 + z), color=c, uv='box', cull=False)


def _totem_lightbox(k: Kit, w, h, d, col) -> None:
    g = lin('#1b1e21')
    bt = min(d - 0.02, 0.16)
    k.add('metal', slab(w - 0.03, 0.012, d - 0.004, 0.006, 0.002), at=(0, 0.006, 0), color='#9aa0a6', grain='x')
    for sx in (-1, 1):
        for sz in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.05), 0.012, sz * (d / 2 - 0.035)), rot=(-90, 0, 0)):
                hw.screw(k, 0.007, 'hex')
    k.add('paint', box(w - 0.05, 0.07, bt - 0.03), at=(0, 0.047, 0), color='#0d0f11')
    y0, H = 0.082, h - 0.082
    # body: folded steel, slightly rounded long edges, coloured spine on one side
    k.add('paint', box(w, H, bt, 0.010, 3, only='y'), at=(0, y0 + H / 2, 0), color=g, grain='y')
    k.add('paint', box(0.050, H - 0.0006, bt + 0.004, 0.006, 2, only='y'), at=(-w / 2 + 0.024, y0 + H / 2, 0), color=col, grain='y')
    zf = bt / 2
    pw, px = w - 0.05 - 0.07, 0.0225
    ph = H * 0.80
    py = y0 + H - 0.035 - ph / 2
    # light box: recessed frame, diffuser, printed film
    k.add('metal', prism(rrect(pw + 0.024, ph + 0.024, 0.008, 3), 0.008, 0.0014, 1, holes=[rrect(pw, ph, 0.004, 3)]).drop('nz'), at=(px, py, zf + 0.004), color='#8f959b', grain='y')
    head = ph * 0.15
    k.add('glow', plane(pw, ph - head), at=(px, py - head / 2, zf + 0.0008), color=(1.75, 1.66, 1.48), cull=False, crevice=0,
          vcol=lambda p, n: 1.0 + 0.0 * p[:, 0])
    k.add('paint', plane(pw, head), at=(px, py + ph / 2 - head / 2, zf + 0.0010), color='#141a22', cull=False, crevice=0)
    with k.frame(at=(px, py + ph / 2 - head / 2, zf + 0.0016)):
        ms = head * 0.56
        for o, c, z in ((-0.13 * ms, (0.30, 1.75, 1.60), 0.0), (0.13 * ms, (2.6, 0.75, 0.38), 0.0008)):
            k.add('glow', prism(rrect(ms * 0.72, ms * 0.72, ms * 0.13, 4), 0.0004, 0, holes=[rrect(ms * 0.51, ms * 0.51, ms * 0.07, 4)]).drop('nz'), at=(-pw * 0.36 + o, -o, z), color=c, cull=False, crevice=0)
        text(k, 'PARALLAX', head * 0.24, at=(-pw * 0.36 + ms * 0.72, head * 0.13, 0), color=(1.7, 1.65, 1.55), slot='glow', align='left', weight=0.19, fit=pw * 0.56, seg=2)
        text(k, '& PARTNERS', head * 0.13, at=(-pw * 0.36 + ms * 0.72, -head * 0.17, 0), color=(0.9, 1.0, 1.05), slot='glow', align='left', weight=0.15, seg=2)
    k.decal('', pw, min(head, pw / 4), at=(px, py + ph / 2 - head / 2, zf + 0.0034), label='caption')  # covers mark and name
    n = len(FLOORS)
    top = py + ph / 2 - head - 0.030
    pitch = (ph - head - 0.05) / n
    fh = min(pitch * 0.40, 0.030)
    here = 11
    for i, (f, s_) in enumerate(FLOORS):
        y = top - pitch * (i + 0.5)
        hot = i == here
        c = '#16191d'
        if hot:
            k.add('paint', plane(pw - 0.03, pitch * 0.86), at=(px, y, zf + 0.0014), color='#e65a3f', cull=False, crevice=0)
            c = '#fff6ea'
        text(k, f, fh * 1.25, at=(px - pw / 2 + 0.075, y, zf + 0.0020), color=c, align='right', weight=0.19, seg=2)
        text(k, s_, fh * 0.90, at=(px - pw / 2 + 0.105, y, zf + 0.0020), color=c, align='left', weight=0.19, seg=1, fit=pw - 0.13, track=0.24)
        if i and not hot and i != here + 1:
            k.add('paint', plane(pw - 0.05, 0.0011), at=(px, y + pitch / 2, zf + 0.0016), color='#a9a69e', cull=False, crevice=0)
    y = y0 + (py - ph / 2 - y0) * 0.5
    text(k, 'YOU ARE HERE. PROBABLY.', 0.021, at=(px, y + 0.016, zf), color='#d8d4ca', fit=pw * 0.94, seg=1, weight=0.16)
    text(k, 'LIFTS ARE RATED FOR ONE (1) SCOPE', 0.009, at=(px, y - 0.016, zf), color='#8f959b', fit=pw * 0.9, seg=1, weight=0.14)
    # a visitor sticker nobody removed, and the back: big mark, service door
    k.add('paper', cyl(0.024, 0.0006, seg=20, axis='z', caps='top'), at=(w / 2 - 0.075, y0 + H * 0.115, zf + 0.0003), rot=(0, 0, -12), color='#f2cf3c', cull=False)
    text(k, 'VISITOR', 0.008, at=(w / 2 - 0.075, y0 + H * 0.115, zf + 0.0008), rot=(0, 0, -12), color='#26282b', seg=1)
    with k.frame(rot=(0, 180, 0)):
        _mark(k, w * 0.42, at=(0, y0 + H * 0.68, zf), t=0.004)
        k.add('paint', prism(rrect(w - 0.16, H * 0.34, 0.004, 2), 0.002, 0.0008, 1).drop('nz'), at=(0, y0 + H * 0.24, zf + 0.001), color=g.shade(1.25))
        for sy in (-1, 1):
            with k.frame(at=(w / 2 - 0.11, y0 + H * (0.24 + 0.13 * sy), zf + 0.002)):
                hw.cam_lock(k, 0.008)
        with k.frame(at=(0, y0 + H * 0.33, zf + 0.0022)):
            hw.louvres(k, w * 0.4, 5, 0.012, 0.004)


def _totem_letterboard(k: Kit, w, h, d, felt) -> None:
    """Brass frame on two posts; white letters pushed into grooved felt. One of them gave up."""
    base = 0.05
    for sx in (-1, 1):  # cast feet
        x = sx * (w / 2 - 0.035)
        rings = [[(x + a, y, b) for b, a in rrect(l, wd, 0.012, 3)] for y, l, wd in ((0.004, d - 0.006, 0.060), (0.018, d - 0.006, 0.060), (0.034, d * 0.42, 0.050), (base, 0.050, 0.040))]
        k.add('brass', loft(rings, sharp=28).bevel(0.002, 1, angle=40), color='#a8905f', uv='box')
        for sz in (-1, 1):
            k.add('rubber', cyl(0.011, 0.005, seg=10), at=(x, 0.0025, sz * (d / 2 - 0.035)), color=C.rubber)
        k.add('brass', cyl(0.0145, h - base - 0.012, seg=20, caps='none'), at=(x, base + (h - base - 0.012) / 2, 0), color='#cdb788', grain='y')
        k.add('brass', lathe([(0.0145, -0.012), (0.020, -0.008), (0.020, -0.002), (0.012, 0.002), (0.012, 0.006), (0.0, 0.012)], 18, sharp=40), at=(x, h - 0.012, 0), color=WHITE)
        for y in (base + 0.004,):
            k.add('brass', torus(0.0165, 0.004, 20, 6), at=(x, y, 0), color=WHITE)
    fw, fh = w - 0.07 - 0.032, h * 0.62
    cy = h - 0.10 - fh / 2
    t = 0.032
    k.add('brass', prism(rrect(fw, fh, 0.004, 2), t, 0.0025, 2, holes=[rrect(fw - 0.05, fh - 0.05, 0.002, 1)]), at=(0, cy, 0), color='#cdb788', grain='x')
    k.add('walnut', box(fw - 0.02, fh - 0.02, 0.010), at=(0, cy, -0.008), grain='x')
    for sx in (-1, 1):
        for y in (cy + fh * 0.36, cy - fh * 0.36):
            k.add('brass', cyl(0.007, 0.024, seg=10, axis='x', caps='none'), at=(sx * (fw / 2 + 0.006), y, 0), color='#a8905f')
    iw, ih = fw - 0.05, fh - 0.05
    pitch = 0.0095
    n = int(ih / pitch)
    zf = 0.0005
    pts = []
    for i in range(n):
        y = -ih / 2 + ih * i / n
        pts += [(y, zf + 0.0030), (y + ih / n * 0.70, zf + 0.0030), (y + ih / n * 0.72, zf), (y + ih / n * 0.98, zf)]
    pts.append((ih / 2, zf + 0.0030))
    G = np.array([[(x, a, b) for x in (-iw / 2, iw / 2)] for a, b in pts])
    k.add('felt', sheet(G, 30), at=(0, cy, 0), color=felt, cull=False)
    # hooded strip light
    k.add('brass', prism(arc_pts(0, 0, 0.026, 10, 190, 10) + arc_pts(0, 0, 0.0245, 190, 10, 10), fw * 0.72).rot(y=90), at=(0, h - 0.052, 0.040), rot=(0, 0, 0), color='#cdb788', uv='box', cull=False, grain='x')
    for sx in (-1, 1):
        k.add('brass', disc(0.026, 18, axis='x').rot(y=0 if sx > 0 else 180), at=(sx * fw * 0.36, h - 0.052, 0.040), color='#a8905f', uv='box', cull=False)
        k.add('brass', tube([(sx * fw * 0.24, cy + fh / 2 - 0.004, 0.004), (sx * fw * 0.24, h - 0.035, 0.012), (sx * fw * 0.24, h - 0.034, 0.030)], 0.005, 8, 5), color='#a8905f')
    k.add('glow', cyl(0.009, fw * 0.66, seg=10, axis='x'), at=(0, h - 0.052, 0.040), color=(6.5, 4.5, 2.4), cull=False)
    # letters
    u = ih / 15.6                                   # one line of the board
    rows = [('P&P', 1.15, 0, 1.7), ('DIRECTORY', 0.80, 0, 1.75), ('1  RECEPTION', 0.60, 1, 1.0), ('5  RECORDS', 0.60, 1, 1.0), ('5B LOST RECORDS', 0.60, 1, 1.0), ('7  FORMS', 0.60, 1, 1.0), ('8  FORMS ABOUT FORMS', 0.60, 1, 1.0), ('9  BOARDROOM', 0.60, 1, 1.0),
            ('10 SEE ABOVE', 0.60, 1, 1.85), ('SILENCE IS A', 0.62, 0, 1.0), ('FORM OF CONSENT', 0.62, 0, 1.0)]
    y = cy + ih / 2 - u * 1.15
    zl = zf + 0.0036
    for s_, hh, left, step in rows:
        hh *= u
        x = -iw / 2 + 0.032
        if s_ == '5  RECORDS':  # the second R hangs by one pin
            hh = min(hh, hh * iw * 0.62 / text_width('5  RECORDS', hh, 0.17))
            text(k, '5  RECO', hh, at=(x, y, zl), color='#f1ece0', slot='plastic', align='left', seg=2, weight=0.17)
            wd = text_width('5  RECO', hh, 0.17)
            text(k, 'R', hh, at=(x + wd + hh * 0.36, y - hh * 0.22, zl), rot=(0, 0, -34), color='#f1ece0', slot='plastic', align='left', seg=2, weight=0.17)
            text(k, 'DS', hh, at=(x + wd + hh * 1.12, y, zl), color='#f1ece0', slot='plastic', align='left', seg=2, weight=0.17)
        else:
            text(k, s_, hh, at=(x if left else 0, y, zl), color='#f1ece0', slot='plastic', align='left' if left else 'center', fit=iw - 0.060 if left else iw * 0.80, seg=1, weight=0.17)
        y -= u * step
    for i, (ch, x, r) in enumerate((('E', -0.09, 71), ('Q', 0.02, 12), ('!', 0.06, -80), ('4', 0.12, 160))):  # fallen ones
        text(k, ch, 0.022, at=(x * iw / 0.5, cy - ih / 2 + 0.013, zl + 0.001 * (i % 2)), rot=(-6, 0, r), color='#f1ece0', slot='plastic', seg=1, weight=0.17)
    k.decal('', iw * 0.8, iw * 0.2, at=(0, cy + ih / 2 - 0.09, zl + 0.002), label='caption')
    # rail and chain between the posts
    k.add('brass', cyl(0.007, w - 0.07 - 0.026, seg=12, axis='x', caps='none'), at=(0, base + (cy - fh / 2 - base) * 0.45, 0), color='#cdb788', grain='x')


def _totem_fingers(k: Kit, w, h, d, col) -> None:
    """Coloured finger post under a lit cube. The arrows disagree."""
    r = 0.032
    R = min(w, d) / 2 - 0.004
    k.add('terrazzo', lathe([(0, 0.004), (R - 0.004, 0.004), (R, 0.008), (R, 0.055), (R - 0.008, 0.064), (0, 0.064)], 40, sharp=35), color='#ece4d6', uv='box')
    k.add('rubber', cyl(R - 0.02, 0.005, seg=24), at=(0, 0.0025, 0), color=C.rubber)
    k.add('paint', lathe([(r * 1.9, 0.064), (r * 1.9, 0.072), (r * 1.2, 0.082), (r, 0.10), (r, h - 0.27)], 28, sharp=40), color='#efe9dd')
    # lantern: a cube of milky acrylic with the mark on all sides
    c = min(0.225, d - 0.05, w * 0.4)
    cy = h - c / 2 - 0.006
    k.add('paint', lathe([(r, h - 0.27), (r * 1.6, cy - c / 2 - 0.004), (r * 1.6, cy - c / 2)], 28, sharp=40), color='#26292d')
    k.add('glow', box(c, c, c, 0.012, 2), at=(0, cy, 0), color=(1.55, 1.42, 1.15), cull=False)
    for ry in (0, 90, 180, 270):
        with k.frame(at=(0, cy, 0), rot=(0, ry, 0)):
            _mark(k, c * 0.62, at=(0, 0, c / 2), t=0.0014)
    k.add('paint', slab(c + 0.012, 0.006, c + 0.012, 0.012, 0.002), at=(0, h - 0.003, 0), color='#26292d')
    signs = [('COFFEE', 1, '#ef5da0', 0), ('ALIGNMENT', -1, '#2c50c9', 6), ('NEXT STEPS', 1, None, -7), ('LAST STEPS', 1, '#59c3a0', 5), ('MEETING ABOUT', -1, '#f08a24', -4), ('EXIT (SOON)', 1, '#26292d', 9)]
    top = cy - c / 2 - 0.055
    lo = min(0.62, h * 0.36)
    n = min(len(signs), max(2, int((top - lo) / 0.115)))
    ph = min(0.095, (top - lo) / n * 0.80)
    for i in range(n):
        s_, dr, cc, yaw = signs[i]
        y = top - (top - lo) * (i + 0.5) / n
        cc = col if cc is None else cc
        a = w / 2 - 0.004
        L0, L1 = (-0.10, a) if dr > 0 else (-a, 0.10)
        with k.frame(at=(0, y, 0), rot=(0, yaw, 0)):
            zz = r + 0.007
            tip = ph * 0.52
            o = [(L0, -ph / 2), (L1 - tip, -ph / 2), (L1, 0), (L1 - tip, ph / 2), (L0, ph / 2)] if dr > 0 else [(L0 + tip, -ph / 2), (L1, -ph / 2), (L1, ph / 2), (L0 + tip, ph / 2), (L0, 0)]
            # two skins with the post between them
            for sg in (1, -1):
                with k.frame(rot=(0, 0 if sg > 0 else 180, 0)):
                    oo = o if sg > 0 else [(-x, yy) for x, yy in o]
                    k.add('paint', prism(round_poly(oo, 0.006, 2), 0.004, 0.0012, 1), at=(0, 0, zz), color=cc)
                    ll = (L0 + L1) / 2 - dr * tip * 0.35
                    text(k, s_, ph * 0.40, at=(ll * sg, 0, zz + 0.002), color='#fff8ec', fit=(L1 - L0) - tip - 0.05, seg=2, weight=0.18)
            k.add('paint', cyl(r + 0.004, ph * 0.55, seg=28, bevel=0.002), color='#26292d')
            for sx in (-0.052, 0.052):
                k.add('metal', cyl(0.004, 2 * zz + 0.006, seg=8, axis='z', bevel=0.001, bseg=1), at=(sx, 0, 0), color='#c9ced4')
    # lost-and-found note taped to the post
    with k.frame(at=(0, lo * 0.72, 0), rot=(0, 8, 0)):
        g = Geo([(x, y, 0) for y in (-0.05, 0.05) for x in np.linspace(-0.042, 0.042, 7)], [[i, i + 1, i + 8, i + 7] for i in range(6)]).deform(lambda p: np.stack([np.sin(p[:, 0] / (r + 0.001)) * (r + 0.001), p[:, 1], np.cos(p[:, 0] / (r + 0.001)) * (r + 0.001)], 1))
        k.add('paper', g, color='#f2cf3c', cull=False, uv='box')
        for j, s_ in enumerate(('LOST:', 'THE PLOT', 'IF FOUND', 'CALL 404')):
            text_round(k, s_, 0.0095, r + 0.0014, at=(0, 0.032 - j * 0.020, 0), color='#26282b')


def _totem_plant(k: Kit, w, h, d, col) -> None:
    """Enamel board on a tube frame with a bulkhead lamp: for cellars and loading bays."""
    r = 0.021
    for sx in (-1, 1):
        x = sx * (w / 2 - r - 0.018)
        k.add('steel', cyl(r, h - 0.02, seg=16, caps='none'), at=(x, 0.01 + (h - 0.02) / 2, -0.02), color='#c9ced4', grain='y')
        k.add('plastic', cyl(r + 0.001, 0.014, seg=16, bevel=0.004), at=(x, h - 0.007, -0.02), color='#17181a')
        k.add('steel', slab(0.075, 0.010, d - 0.01, 0.006, 0.002), at=(x, 0.005, 0), color='#b9bec4', grain='z')
        hw.weld(k, (x - r, 0.012, -0.02 + r * 0.7), (x + r, 0.012, -0.02 + r * 0.7), 0.004, '#7c8086', 'metal')
        for z in (-d / 2 + 0.035, d / 2 - 0.035):
            with k.frame(at=(x, 0.010, z), rot=(-90, 0, 0)):
                hw.screw(k, 0.008, 'hex', '#8d939a')
        k.add('paint', prism([(0, 0), (0.09, 0), (0, 0.13)], 0.006, 0.001, 1).rot(y=-90), at=(x, 0.010, -0.02 + r), color='#c9a02c')
    fw = w - 4 * r - 0.056
    fh = h * 0.60
    cy = h - 0.10 - fh / 2
    # enamelled sheet with rolled edges, chipped corner
    o = rrect(fw, fh, 0.018, 4)
    k.add('gloss', prism(o, 0.014, 0.004, 2), at=(0, cy, 0.006), color=col, uv='box', cull=False)
    zf = 0.0132
    k.add('gloss', prism(rrect(fw - 0.05, fh * 0.66, 0.008, 3), 0.0006).drop('nz'), at=(0, cy - fh * 0.13, zf + 0.0003), color='#efe9dc', uv='box')
    bh_ = min(fh * 0.165, fw * 0.33)
    text(k, 'B2', bh_, at=(-fw / 2 + 0.030, cy + fh * 0.348, zf + 0.0003), color='#efe9dc', align='left', weight=0.21, seg=7)
    bx = -fw / 2 + 0.030 + text_width('B2', bh_, 0.21) + 0.030
    k.add('gloss', plane(0.0035, bh_), at=(bx - 0.014, cy + fh * 0.348, zf + 0.0004), color='#efe9dc', cull=False, crevice=0)
    for q, (s_, f_) in enumerate((('SUB', 1.0), ('BASEMENT', 1.0), ('NOTHING TO SEE', 1.0))):
        text(k, s_, bh_ * (0.27 if q < 2 else 0.13), at=(bx, cy + fh * 0.348 + bh_ * (0.365, 0.02, -0.40)[q], zf + 0.0003), color='#efe9dc', align='left', fit=fw / 2 - 0.018 - bx, weight=0.2 if q < 2 else 0.16)
    items = (('←', 'BOILERS'), ('→', 'PUMPS'), ('↑', 'THE GAP'), ('←', 'STORED REGRETS'), ('→', 'LIFT, IF BRAVE'))
    ph = fh * 0.60 / len(items)
    for i, (a, s_) in enumerate(items):
        y = cy + fh * 0.17 - ph * (i + 0.5)
        text(k, a, ph * 0.44, at=(-fw / 2 + 0.07, y, zf + 0.0008), color='#1b1e21', seg=1, weight=0.2)
        text(k, s_, ph * 0.36, at=(-fw / 2 + 0.115, y, zf + 0.0008), color='#1b1e21', align='left', fit=fw - 0.17, seg=1, weight=0.17)
        if i:
            k.add('paint', plane(fw - 0.09, 0.0014), at=(0, y + ph / 2, zf + 0.0007), color='#8d8a82', cull=False, crevice=0)
    rng = np.random.default_rng(4)
    for cx, cy2, rr in ((fw / 2 - 0.022, cy - fh / 2 + 0.028, 0.017), (-fw / 2 + 0.014, cy + fh * 0.1, 0.008), (fw * 0.2, cy + fh / 2 - 0.012, 0.010)):  # rust where it was hit
        o = [(math.cos(a) * rr * rng.uniform(0.6, 1.2), math.sin(a) * rr * rng.uniform(0.6, 1.2)) for a in np.linspace(0, TAU, 11)[:-1]]
        k.add('paint', prism(o, 0.0004).drop('nz'), at=(cx, cy2, zf + 0.0009), color='#4a2a18', cull=False, uv='box')
        k.add('paint', prism([(x * 0.62, y * 0.62) for x, y in o], 0.0004).drop('nz'), at=(cx, cy2, zf + 0.0013), color='#20150f', cull=False, uv='box')
    for sx in (-1, 1):  # clamps
        for y in (cy + fh * 0.38, cy - fh * 0.38):
            x = sx * (w / 2 - r - 0.018)
            k.add('steel', torus(r + 0.003, 0.004, 18, 5).scale(1, 3, 1), at=(x, y, -0.02), color='#aeb4ba')
            k.add('steel', box(r * 1.6, 0.024, 0.006, 0.001, 1), at=(x - sx * (r + 0.012), y, -0.004), color='#aeb4ba')
            with k.frame(at=(sx * (fw / 2 - 0.018), y, zf)):
                hw.screw(k, 0.006, 'pan', '#aeb4ba')
    # caged lamp on top of the board
    ly = h - 0.055
    k.add('steel', box(fw + 0.03, 0.026, 0.03, 0.003, 1), at=(0, ly + 0.024, -0.012), color='#b9bec4', grain='x')
    with k.frame(at=(0, ly, 0.028)):
        k.add('paint', prism(ellipse(0.20, 0.082, 24), 0.034, 0.004, 2), at=(0, 0, -0.012), color='#4a4f55')
        k.add('glow', prism(ellipse(0.165, 0.060, 24), 0.030, 0.010, 2), at=(0, 0, 0.018), color=(5.2, 3.6, 1.7), cull=False)
        for i in range(4):
            x = -0.06 + 0.04 * i
            yy = 0.036 * math.sqrt(max(0.05, 1 - (x / 0.1) ** 2))
            k.add('steel', tube([(x, -yy, 0.006), (x, -yy * 0.86, 0.036), (x, 0, 0.042), (x, yy * 0.86, 0.036), (x, yy, 0.006)], 0.0024, 6, 3), color='#8d939a')
        k.add('steel', tube([(-0.092, 0, 0.004), (-0.080, 0, 0.034), (0, 0, 0.0445), (0.080, 0, 0.034), (0.092, 0, 0.004)], 0.0024, 6, 4), color='#8d939a')
    hw.cable(k, [(0.09, ly - 0.004, 0.012), (0.15, ly + 0.002, -0.02), (w / 2 - r - 0.045, ly - 0.018, -0.02 - r - 0.006), (w / 2 - r - 0.020, ly - 0.09, -0.02 - r - 0.006), (w / 2 - r - 0.017, h * 0.5, -0.02 - r - 0.005), (w / 2 - r - 0.018, 0.03, -0.02 - r - 0.006)], 0.0045, C.rubber, per=6, seg=7)
    k.decal('', fw * 0.52, fw * 0.13, at=(-fw / 2 + 0.030 + fw * 0.26, cy + fh * 0.232, zf + 0.0016), rot=(0, 0, -1.2), label='caption')  # a card taped on under the number


@_story('infoTotem', budget=15000)
def info_totem(k: Kit) -> None:
    """Directories. 0 = graphite slab with a light box (`color` = spine) · 1 = brass letterboard with a picture light
    (`color` = felt) · 2 = finger post with a lit cube (`color` = one arrow) · 3 = enamel board on steel tube with a bulkhead lamp
    (`color` = enamel). A level's label replaces the heading."""
    col = k.accent('#2a8f88', '#1d2b26', '#e3a93a', '#1f4f45')
    fn = (_totem_lightbox, _totem_letterboard, _totem_fingers, _totem_plant)[k.v % 4]
    if k.v % 4 == 0:
        k.gap = 0.05
    with k.frame(at=(0, k.y0, 0)):
        fn(k, k.w, k.h, k.d, col)


# ═════════════════════════════ fountain ═════════════════════════════

def _water(k: Kit, outline_r, y, hole=0.0, square=None, drops=((0.0, 0.0),), amp=0.0016, color=(0.016, 0.050, 0.054)) -> None:
    """Still water: a reflecting sheet whose normals carry a few dying rings. `outline_r` = radius, or half side with `square`."""
    if square:
        n = 26
        xs = np.linspace(-outline_r, outline_r, n)
        zs = np.linspace(-square, square, n)
        G = np.array([[(x, 0.0, z) for x in xs] for z in zs[::-1]])
        g = sheet(G, 90, soft=True)
    else:
        rs = np.linspace(max(hole, 0.0005), outline_r, 13)
        th = np.linspace(0, TAU, 49)
        G = np.array([[(r * math.sin(a), 0.0, r * math.cos(a)) for a in th] for r in rs[::-1]])
        g = sheet(G, 90, soft=True)
    if g.face_normals()[0][:, 1].sum() < 0:
        g = g.flip()
    nx, nz = np.zeros(len(g.v)), np.zeros(len(g.v))
    for i, (dx, dz) in enumerate(drops):
        x, z = g.v[:, 0] - dx, g.v[:, 2] - dz
        r = np.maximum(np.hypot(x, z), 1e-4)
        f = np.cos(r * TAU / (0.16 + 0.05 * i)) * np.exp(-r / (outline_r * 0.45)) * amp * TAU / 0.16
        nx -= x / r * f
        nz -= z / r * f
    nn = np.stack([nx, np.ones(len(nx)), nz], 1)
    nn /= np.linalg.norm(nn, axis=1, keepdims=True)
    k.add('clear', g._like(nrm=nn[g.lv]), at=(0, y, 0), color=color, uv='box', cull=False, crevice=0)


def _coins(k: Kit, y, place, n=34) -> None:
    for i in range(n):
        x, z = place()
        r = k.choice((0.011, 0.0125, 0.010))
        c = k.choice(('#e9c878', '#e9c878', '#c9ced4', '#b8794a'))
        k.add('metal', cyl(r, 0.0018, seg=10, caps='top'), at=(x, y + 0.001 + 0.0018 * (i % 2), z), rot=(k.r(-7, 7), k.r(0, 90), k.r(-7, 7)), color=c, cull=False, uv='box')


def _paper_boat(k: Kit, s, c) -> None:
    """Folded from a memo; floats at y = 0."""
    A, B_ = 0.5 * s, 0.16 * s
    v = [(-A * 1.0, 0.30 * s, 0), (A * 1.0, 0.30 * s, 0), (-A * 0.52, -0.03 * s, 0), (A * 0.52, -0.03 * s, 0), (0, 0.20 * s, B_), (0, 0.20 * s, -B_), (0, 0.52 * s, 0), (-A * 0.42, 0.02 * s, 0), (A * 0.42, 0.02 * s, 0)]
    for f in ([2, 3, 4], [0, 2, 4], [3, 1, 4], [3, 2, 5], [2, 0, 5], [1, 3, 5]):
        k.add('paper', Geo([v[i] for i in f], [[0, 1, 2]]).solidify(0.0012, 0), color=c, uv='box', cull=False)
    k.add('paper', Geo([v[7], v[8], v[6]], [[0, 1, 2]]).solidify(0.0016, 0), color=lin(c).shade(0.9), uv='box', cull=False)


def _wrap_flat(s_, h, r, yaw) -> Geo:
    """Lettering on a horizontal ring: read from outside, facing up."""
    g = lettering(s_, h, 0.15, seg=2, split=0.4, track=0.3)

    def f(p):
        a = p[:, 0] / r + yaw * DEG
        rr = r - p[:, 1]
        return np.stack([np.sin(a) * rr, p[:, 2], np.cos(a) * rr], 1)
    q = g.deform(f)
    return q if q.face_normals()[0][:, 1].sum() > 0 else q.flip()


def _fluted_ring(prof, n, depth, convex=False, per=6, sharp=32) -> Geo:
    """Surface of revolution whose radius is scalloped n times: prof = [(radius, y, share of `depth`)]. convex = lobes, else flutes
    with a sharp arris between them."""
    u = np.linspace(0, 1, per, endpoint=False)
    w_ = (1 - np.sin(u * math.pi) ** 0.8) if convex else np.sin(u * math.pi) ** 0.62
    a = (np.arange(n)[:, None] + u[None]).ravel() * TAU / n
    c = np.tile(w_, n) * depth
    g = loft([[(math.sin(q) * (r - e * s_), y, math.cos(q) * (r - e * s_)) for q, e in zip(a, c)] for r, y, s_ in prof], caps=False, sharp=sharp)
    m = g.v[g.lv].reshape(-1, 4, 3).mean(1)
    fn = g.face_normals()[0]
    return g if (fn[:, 0] * m[:, 0] + fn[:, 2] * m[:, 2]).sum() > 0 else g.flip()


def _fountain_round(k: Kit, w, h, d) -> None:
    """0: fluted basin and lobed bowl of warm limestone, bronze trim, a glass-mosaic floor. The architect wanted a nymph; Facilities
    had a tap."""
    R = min(w, d) / 2 - 0.004
    st = grey(0.90).mul(1.0, 0.86, 0.66)  # the marble set, warmed to limestone
    st2 = st.shade(0.80)
    wet = st.shade(0.62)
    bh = min(0.46, h * 0.46)
    ti = min(0.24, R * 0.21)
    n = 72
    f_ = min(1.0, R / 1.1)
    up = lambda G: G if G.face_normals()[0][:, 1].sum() > 0 else G.flip()
    # foot: plinth, torus, bronze line
    k.add('marble', lathe([(R - 0.018, 0), (R - 0.018, 0.034), (R - 0.022, 0.040), (R - 0.030, 0.042)], n, sharp=35), color=st2, uv='keep')
    k.add('marble', lathe([(R - 0.034, 0.040), (R - 0.024, 0.046), (R - 0.020, 0.056), (R - 0.024, 0.066), (R - 0.036, 0.072)], n, sharp=50), color=st, uv='keep')
    k.add('brass', lathe([(R - 0.040, 0.0705), (R - 0.0335, 0.0725), (R - 0.0335, 0.0785), (R - 0.040, 0.081)], n, sharp=40), color='#a08a5e')
    nf = max(24, round(TAU * R / 0.090))
    y0, y1 = 0.080, bh - 0.074
    k.add('marble', _fluted_ring([(R - 0.037, y0, 0.0), (R - 0.036, y0 + 0.012, 0.0), (R - 0.036, y0 + 0.022, 1.0), (R - 0.032, y1 - 0.030, 1.0), (R - 0.032, y1 - 0.016, 0.0), (R - 0.034, y1 + 0.010, 0.0)], nf, 0.019, per=5), color=st, uv='keep', crevice=1.3)
    k.add('marble', lathe([(R - 0.040, y1), (R - 0.022, y1 + 0.004), (R - 0.016, y1 + 0.012), (R - 0.004, y1 + 0.018), (R, y1 + 0.026), (R, bh - 0.018), (R - 0.005, bh - 0.006), (R - 0.018, bh), (R - ti + 0.018, bh), (R - ti + 0.006, bh - 0.006), (R - ti, bh - 0.018), (R - ti, bh - 0.055), (R - ti + 0.012, bh - 0.062), (R - ti + 0.012, bh - 0.075)], n, sharp=32), color=st, uv='keep')
    k.add('marble', lathe([(R - ti + 0.012, bh - 0.074), (R - ti + 0.012, 0.10)], n), color=wet, uv='keep')
    for i in range(12):  # joints of the coping stones
        a = i * 30 + 6
        with k.frame(rot=(0, a, 0)):
            k.add('stone', plane(0.0022, ti - 0.034, axis='y'), at=(0, bh + 0.0004, R - ti / 2), color='#7d705c', cull=False, crevice=0)
            k.add('stone', plane(0.0022, bh - 0.018 - y1 - 0.026), at=(0, (bh - 0.018 + y1 + 0.026) / 2, R + 0.0004), color='#a39479', cull=False, crevice=0)
    k.add('brass', _wrap_flat('MAKE A WISH   FILE A TICKET   ALLOW 5 TO 7 YEARS', 0.050, R - ti * 0.40, 0), at=(0, bh + 0.0008, 0), color='#a8905f', uv='box', cull=False, crevice=0)
    # the mosaic under the water: rings of glass tiles that shrink toward the middle, every one its own shade
    ri = R - ti + 0.011
    fl = 0.10
    k.add('stone', disc(ri, 48), at=(0, fl, 0), color='#3b4a48', cull=False, uv='box')
    rng = np.random.default_rng(8)
    V, Fc, sh = [], [], []
    r1, ring = ri - 0.004, 0
    while r1 > 0.20 * f_ and ring < 12:
        th = max(0.030, r1 * 0.105)
        r0 = r1 - th
        m = max(20, round(TAU * r1 / (th * 1.05)))
        for i in range(m):
            a0, a1 = (i + 0.045) / m * TAU, (i + 0.955) / m * TAU
            o = len(V)
            V += [(math.sin(a) * r, 0, math.cos(a) * r) for r, a in ((r0 + 0.003, a0), (r1, a0), (r1, a1), (r0 + 0.003, a1))]
            Fc.append([o, o + 1, o + 2, o + 3])
            base = _V(0.020, 0.115, 0.120) if ring % 3 else _V(0.010, 0.045, 0.075)
            if ring in (1, 5) and i % 2:
                base = _V(0.50, 0.36, 0.13)
            sh += [base * rng.uniform(0.6, 1.5)] * 4
        r1 = r0
        ring += 1
    k.add('gloss', up(Geo(np.array(V), Fc, sharp=30)), at=(0, fl + 0.0008, 0), cull=False, uv='box', vcol=lambda p, n_, sh=np.array(sh): sh, crevice=0.3)
    wy = bh - 0.075
    # pedestal: square block, turned baluster with a lobed belly and a bronze collar
    r2 = R * 0.49
    y2 = min(h * 0.80, h - 0.17)
    pb = 0.17 * f_
    k.add('marble', box(2 * pb, 0.075, 2 * pb, 0.004, 2), at=(0, fl + 0.0375, 0), rot=(0, 45, 0), color=st2, grain='x')
    yb0, yb1 = fl + 0.075, y2 * 0.76
    H = yb1 - yb0
    Y = lambda t: yb0 + H * t
    k.add('marble', lathe([(0.150 * f_, Y(0)), (0.156 * f_, Y(0.03)), (0.150 * f_, Y(0.065)), (0.118 * f_, Y(0.085)), (0.110 * f_, Y(0.13)), (0.116 * f_, Y(0.15))], 40, sharp=40), color=st, uv='keep')
    k.add('marble', _fluted_ring([(0.116 * f_, Y(0.15), 0.3), (0.136 * f_, Y(0.24), 1.0), (0.134 * f_, Y(0.36), 1.0), (0.108 * f_, Y(0.50), 0.8), (0.080 * f_, Y(0.62), 0.35), (0.074 * f_, Y(0.68), 0.0)], 14, 0.014 * f_, True, 6, 40), color=st, uv='keep', crevice=1.2)
    k.add('brass', lathe([(0.074 * f_, Y(0.675)), (0.086 * f_, Y(0.69)), (0.089 * f_, Y(0.715)), (0.086 * f_, Y(0.74)), (0.074 * f_, Y(0.755))], 32, sharp=50), color='#a08a5e', uv='box')
    k.add('marble', lathe([(0.074 * f_, Y(0.75)), (0.078 * f_, Y(0.84)), (0.100 * f_, Y(0.93)), (0.128 * f_, Y(1.0))], 40, sharp=40), color=st, uv='keep')
    # bowl: lobed underneath, a plain rolled lip
    k.add('marble', _fluted_ring([(0.120 * f_, yb1 - 0.004, 0.2), (r2 * 0.40, y2 * 0.785, 0.7), (r2 * 0.66, y2 * 0.835, 1.0), (r2 * 0.86, y2 * 0.895, 1.0), (r2 * 0.955, y2 * 0.945, 0.7), (r2 * 0.970, y2 * 0.958, 0.0)], 20, 0.022 * f_, True, 6, 40), color=st, uv='keep', crevice=1.2)
    k.add('marble', lathe([(r2 * 0.955, y2 * 0.955), (r2 * 0.985, y2 * 0.960), (r2, y2 * 0.972), (r2, y2 - 0.008), (r2 - 0.004, y2 - 0.001), (r2 - 0.014, y2 + 0.001), (r2 - 0.022, y2 - 0.004), (r2 - 0.025, y2 - 0.010)], 60, sharp=35), color=st, uv='keep')
    k.add('marble', lathe([(r2 - 0.025, y2 - 0.010), (r2 * 0.80, y2 * 0.925), (r2 * 0.4, y2 * 0.875), (0.0, y2 * 0.865)], 48, sharp=60), color=wet, uv='box', grain='x')
    _water(k, r2 - 0.0245, y2 - 0.0095, drops=((r2 * 0.40, 0.0), (0.0, 0.0)), amp=0.0022)
    _water(k, ri - 0.011, wy, drops=((ri * 0.5, ri * 0.35), (-ri * 0.55, 0.1), (0.05, -ri * 0.6)))
    # the tap: riser, body, curved outlet with a drip on it, cross handle with a porcelain button
    T = _V(0, y2 - 0.012, 0)
    e = max(0.6, min(1.5, (h - y2 + 0.006) / 0.170))
    k.add('brass', lathe([(0.044 * e, 0.0), (0.044 * e, 0.010), (0.030 * e, 0.016), (0.0145 * e, 0.022), (0.0135 * e, 0.090 * e), (0.0185 * e, 0.094 * e), (0.0215 * e, 0.104 * e), (0.0215 * e, 0.124 * e), (0.0170 * e, 0.134 * e), (0.0105 * e, 0.139 * e), (0.0105 * e, 0.156 * e), (0.0, 0.158 * e)], 24, sharp=38), at=T, color=WHITE, uv='box')
    P = catmull([(0.012 * e, 0.112 * e, 0), (0.060 * e, 0.116 * e, 0), (0.105 * e, 0.110 * e, 0), (0.128 * e, 0.086 * e, 0), (0.130 * e, 0.062 * e, 0)], 6)
    k.add('brass', tube(P + T, 0.0125 * e, 14, smooth=0, caps=None), color=WHITE)
    k.add('brass', lathe([(0.0110 * e, -0.002 * e), (0.0135 * e, -0.008 * e), (0.0165 * e, -0.006 * e), (0.0165 * e, 0.010 * e), (0.0125 * e, 0.012 * e)], 18, sharp=40), at=T + _V(0.130 * e, 0.062 * e, 0), color='#cdb788', uv='box')
    k.add('clear', _iso(lambda p: _smin(_ell(p, (0, 0, 0), (0.0058, 0.0066, 0.0058)), _cone(p, (0, 0.002, 0), (0, 0.016, 0), 0.0044, 0.0012), 0.004), (-0.01, -0.01, -0.01), (0.01, 0.02, 0.01), 0.0024, 120)._like(), at=T + _V(0.130 * e, 0.040 * e, 0), color=(0.10, 0.14, 0.15), cull=False)
    ty = min(h - y2 + 0.012 - 0.008, 0.166 * e)
    for i in range(4):
        with k.frame(at=T + _V(0, ty - 0.004, 0), rot=(0, i * 90 + 22, 0)):
            k.add('brass', tube([(0.004 * e, 0, 0), (0.024 * e, 0.001, 0), (0.040 * e, 0, 0)], 0.0042 * e, 8, 4), color='#cdb788')
            k.add('brass', sphere(0.0072 * e, 10, 7), at=(0.041 * e, 0, 0), color='#cdb788')
    k.add('brass', cyl(0.0125 * e, 0.012, seg=18, bevel=0.002), at=T + _V(0, ty - 0.003, 0), color='#cdb788')
    k.add('gloss', disc(0.0085 * e, 16), at=T + _V(0, ty + 0.0036, 0), color='#f4efe4', cull=False)
    text(k, 'C', 0.008 * e, at=T + _V(0, ty + 0.0038, 0), rot=(-90, 0, 0), color='#26364d')
    # a brown tag: Facilities are aware
    q = T + _V(0.066 * e, 0.100 * e, 0.0135 * e)
    k.add('fabric', tube([q + _V(0, 0.012 * e, 0), q + _V(0.001, 0.0, 0.002), q + _V(0, -0.014 * e, 0.001)], 0.0008, 5, 3), color='#d9cdb6')
    with k.frame(at=q + _V(0, -0.040 * e, 0.001), rot=(2, 6, -5)):
        k.add('cardboard', prism(round_poly([(-0.017 * e, -0.027 * e), (0.017 * e, -0.027 * e), (0.017 * e, 0.018 * e), (0.009 * e, 0.027 * e), (-0.009 * e, 0.027 * e), (-0.017 * e, 0.018 * e)], 0.001, 1), 0.0008), color=grey(1.3), cull=False, uv='box')
        for j, s_ in enumerate(('DRIPS', 'BY DESIGN')):
            text(k, s_, 0.0078 * e, at=(0, (0.004 - 0.013 * j) * e, 0.0004), color='#7a2f22', fit=0.029 * e)

    def spot():
        a, r = k.r(0, TAU), math.sqrt(k.r(0.12, 0.92)) * (ri - 0.03)
        return math.cos(a) * r, math.sin(a) * r
    _coins(k, fl + 0.001, spot, 40)
    with k.frame(at=(ri * 0.60, wy, ri * 0.45), rot=(0, 34, 0)):
        _paper_boat(k, 0.17, '#f2cf3c')


def _fountain_square(k: Kit, w, h, d, col) -> None:
    """1: black marble. Square rings step down under the water toward one point; a block filled to the brim stands on it."""
    W, D = w - 0.006, d - 0.006
    m = '#4b4a4d'
    bh = min(0.42, h * 0.42)
    ti = min(0.20, W * 0.085)
    k.add('paint', box(W - 0.10, 0.045, D - 0.10), at=(0, 0.0225, 0), color='#0d0e10')
    k.add('marble', prism(rrect(W, D, 0.004, 1), bh - 0.045, 0.004, 2, holes=[rrect(W - 2 * ti, D - 2 * ti, 0.003, 1)]).rot(x=90), at=(0, 0.045 + (bh - 0.045) / 2, 0), color=m, grain='x')
    # brass water line set in the inner edge
    lo = [(x, bh - 0.004, z) for x, z in rrect(W - 2 * ti - 0.001, D - 2 * ti - 0.001, 0.002, 1)]
    k.add('brass', sweep(rrect(0.004, 0.012, 0.0008, 1), lo, closed=True), color=WHITE)
    # joints
    for sx in (-1, 1):
        for sz in (-1, 1):
            L = ti * 1.414 - 0.012
            k.add('paint', plane(0.0016, L, axis='y'), at=(sx * (W / 2 - ti / 2), bh + 0.0004, sz * (D / 2 - ti / 2)), rot=(0, 45 * sx * sz, 0), color='#111113', cull=False, crevice=0)
    n = 5
    y = bh - 0.055
    iw, id_ = W - 2 * ti, D - 2 * ti
    cw = min(iw, id_) * 0.30
    for i in range(n):
        f0, f1 = 1 - i / n * (1 - cw / iw), 1 - (i + 1) / n * (1 - cw / iw)
        g0, g1 = 1 - i / n * (1 - cw / id_), 1 - (i + 1) / n * (1 - cw / id_)
        yy = y - 0.052 * (i + 0.2)
        dp = 0.052 if i else 0.02
        ring = prism(rrect(iw * f0, id_ * g0), 0.004, 0, holes=[rrect(iw * f1, id_ * g1)]).rot(x=90).drop('ny')
        k.add('marble', ring, at=(0, yy, 0), color=mix('#5c5a5e', '#1f3a40', i / (n - 1)), grain='x', cull=False)
        for sx, L, off, ry in ((1, iw * f1, id_ * g1 / 2, 0), (1, id_ * g1, iw * f1 / 2, 90), (1, iw * f1, id_ * g1 / 2, 180), (1, id_ * g1, iw * f1 / 2, 270)):
            with k.frame(at=(0, yy, 0), rot=(0, ry, 0)):  # risers face the middle
                k.add('marble', plane(L, 0.052), at=(0, -0.026, -off), color=mix('#4b4a4d', '#16292e', i / (n - 1)), cull=False, uv='box')
                k.add('brass', plane(L - 0.002, 0.0035, axis='y'), at=(0, 0.0028, -off - 0.006), color='#b89f73', cull=False, crevice=0, uv='box')
    yb = y - 0.052 * (n + 0.2)
    k.add('marble', plane(cw + 0.01, cw + 0.01, axis='y'), at=(0, yb + 0.003, 0), color='#12262b', cull=False, uv='box')
    # the block and its film of water
    bw = cw * 0.74
    k.add('brass', box(bw * 0.86, 0.05, bw * 0.86), at=(0, yb + 0.02, 0), color='#8d7852')
    H = h - 0.004 - yb - 0.045
    k.add('marble', box(bw, H, bw, 0.004, 2), at=(0, yb + 0.045 + H / 2, 0), color=m, grain='y')
    k.add('brass', prism(rrect(bw * 0.80, bw * 0.80, 0.003, 1), 0.004, 0, holes=[rrect(bw * 0.77, bw * 0.77, 0.002, 1)]).rot(x=90), at=(0, h - 0.0045, 0), color=WHITE)
    k.add('marble', plane(bw * 0.77, bw * 0.77, axis='y'), at=(0, h - 0.0036, 0), color='#101f23', cull=False, uv='box')
    _water(k, bw * 0.385, h - 0.0026, square=bw * 0.385, drops=((0, 0),), amp=0.0007)
    _water(k, iw / 2, bh - 0.024, square=id_ / 2, drops=((iw * 0.3, id_ * 0.18), (-iw * 0.28, -id_ * 0.25)), amp=0.0012)
    k.add('glow', prism(rrect(bw + 0.06, bw + 0.06), 0.003, 0, holes=[rrect(bw + 0.044, bw + 0.044)]).rot(x=90), at=(0, yb + 0.010, 0), color=(1.1, 2.6, 2.7), cull=False)

    def spot():
        while True:
            x, z = k.r(-iw / 2, iw / 2) * 0.96, k.r(-id_ / 2, id_ / 2) * 0.96
            if max(abs(x) / (iw / 2), abs(z) / (id_ / 2)) > 0.86:
                return x, z
    _coins(k, y - 0.0104 + 0.002, spot, 26)
    text(k, 'REFLECT', 0.045, at=(0, 0.045 + (bh - 0.045) * 0.5, D / 2 + 0.0002), slot='brass', color=WHITE, seg=2, track=0.7, weight=0.13)
    text(k, 'ON YOUR CHOICES', 0.014, at=(0, 0.045 + (bh - 0.045) * 0.5 - 0.048, D / 2 + 0.0002), slot='brass', color=WHITE, seg=1, track=0.6, weight=0.14)


def _fountain_tiled(k: Kit, w, h, d, col) -> None:
    """2: an octagon of hand-cut glazed tiles, timber seat, copper-coloured spout tree; every tile is its own shade."""
    R = min(w, d) / 2 - 0.004
    n = 8
    bh = min(0.45, h * 0.45)
    ap = R * math.cos(math.pi / n)                  # apothem
    ap, Rc = R, R / math.cos(math.pi / n)           # sides touch the box
    side = 2 * R * math.tan(math.pi / n)
    ti = 0.16
    ring = lambda a, y: [(a / math.cos(math.pi / n) * math.sin((i + 0.5) * TAU / n), y, a / math.cos(math.pi / n) * math.cos((i + 0.5) * TAU / n)) for i in range(n)]
    k.add('paint', loft([ring(ap - 0.055, 0), ring(ap - 0.055, 0.055)], caps=False, sharp=20), color='#26292d', uv='box')
    y0, y1 = 0.055, bh - 0.040
    k.add('stone', loft([ring(ap - 0.014, y0), ring(ap - 0.014, y1)], caps=False, sharp=20), color='#cfc6b4', uv='box')
    k.add('stone', loft([ring(ap - ti, 0.08), ring(ap - ti, y1)], caps=False, sharp=20).flip(), color='#cfc6b4', uv='box')
    rows = max(3, round((y1 - y0) / 0.095))
    cols = max(4, round((side - 0.02) / 0.095))
    tw, th = (side - 0.022) / cols, (y1 - y0) / rows
    rng = np.random.default_rng(5)
    for q in range(n):
        with k.frame(rot=(0, q * 360 / n, 0)):
            v, f, shade = [], [], []
            for r in range(rows):
                for c in range(cols):
                    x, y = -side / 2 + 0.011 + tw * (c + 0.5), y0 + th * (r + 0.5)
                    tl, tr = rng.uniform(-0.0013, 0.0013, 2)
                    a, b, e = tw / 2 - 0.0016, th / 2 - 0.0016, 0.0030
                    z = ap - 0.0085
                    o = len(v)
                    v += [(x - a, y - b, z - 0.004), (x + a, y - b, z - 0.004), (x + a, y + b, z - 0.004), (x - a, y + b, z - 0.004)]
                    v += [(x - a + e, y - b + e, z + tl), (x + a - e, y - b + e, z + tr), (x + a - e, y + b - e, z + tr - tl), (x - a + e, y + b - e, z - tl)]
                    f += [[o + 4, o + 5, o + 6, o + 7]] + [[o + i, o + (i + 1) % 4, o + 4 + (i + 1) % 4, o + 4 + i] for i in range(4)]
                    band = (r == rows - 1)
                    shade += [(1.9 if band and (c + q) % 2 else 1.0) * rng.uniform(0.62, 1.22)] * 5
            g = Geo(v, f, sharp=40)
            sh = np.repeat(np.array(shade), 4)
            k.add('gloss', g, color=col, uv='box', vcol=lambda p, n_, sh=sh: sh)
            # inner face: plain dark tiles seen through the water
            k.add('gloss', plane(2 * (ap - ti) * math.tan(math.pi / n), y1 - 0.08).rot(y=180), at=(0, (y1 + 0.08) / 2, ap - ti - 0.001), color=col.shade(0.45), cull=False, uv='box')
            # seat: two slats of oak with rounded ends, brass angle at the corners
            for j in range(3):
                a0 = ap - 0.004 - j * (ti + 0.012) / 3 - (ti + 0.012) / 6
                L = 2 * a0 * math.tan(math.pi / n) - 0.012
                k.add('oak', box(L, 0.034, (ti + 0.012) / 3 - 0.007, 0.005, 2), at=(0, bh - 0.017, a0), grain='x', color=grey(k.r(0.9, 1.08)))
                for sx in (-1, 1):
                    k.add('metal', disc(0.0045, 8), at=(sx * (L / 2 - 0.05), bh + 0.0004, a0), color='#7d838a', cull=False, crevice=0, uv='box')
            k.add('steel', box(0.05, 0.006, ti), at=(side * 0.0, bh - 0.037, ap - ti / 2), color='#8d939a')
    fl = 0.082
    k.add('gloss', Geo(ring(ap - ti, fl), [list(range(n))]), color=col.shade(0.55), cull=False, uv='box')
    wy = bh - 0.085
    # spout: three bent pipes of different height round a tiled drum
    k.add('stone', cyl(0.13, wy - fl + 0.05, seg=36, bevel=0.006), at=(0, fl + (wy - fl + 0.05) / 2, 0), color='#cfc6b4')
    for i, (hh, rr, a) in enumerate(((h - 0.045, 0.30, 20), (h * 0.80, 0.25, 145), (h * 0.66, 0.22, 262))):
        with k.frame(rot=(0, a, 0)):
            P = fillet([(0, wy + 0.02, 0.055), (0, hh, 0.055), (0, hh, 0.055 + rr), (0, hh - 0.085, 0.055 + rr)], 0.055, 8)
            k.add('metal', tube(P, 0.0165, 14, smooth=0, caps=None), color='#d98a5c')
            k.add('metal', lathe([(0.0165, -0.006), (0.021, -0.004), (0.021, 0.016), (0.0165, 0.018)], 16, sharp=40), at=(0, hh - 0.080, 0.055 + rr), color='#b5693f')
            k.add('metal', disc(0.0165, 14).flip(), at=(0, hh - 0.083, 0.055 + rr), color='#2a1c12', cull=False, uv='box')
            k.add('metal', torus(0.019, 0.004, 16, 6), at=(0, wy + 0.052, 0.055), color='#b5693f')
    dr = [(math.sin(a * DEG) * (0.055 + rr), math.cos(a * DEG) * (0.055 + rr)) for rr, a in ((0.30, 20), (0.25, 145), (0.22, 262))]
    _water(k, (ap - ti) / 1.0, wy, drops=dr, amp=0.002)

    def spot():
        a, r = k.r(0, TAU), math.sqrt(k.r(0.15, 0.95)) * (ap - ti - 0.03)
        return math.cos(a) * r, math.sin(a) * r
    _coins(k, fl, spot, 40)


@_story('fountain', budget=22000)
def fountain(k: Kit) -> None:
    """Indoor basins with still water, coins and a rim to sit on. 0 = fluted basin and lobed bowl of warm stone, fed by an ordinary tap · 1 = black marble reflecting pool
    that steps down to a point · 2 = octagon of glazed tiles with an oak seat (`color` = glaze)."""
    col = k.accent('#1f7f79', '#1f7f79', '#1c6e63')
    with k.frame(at=(0, k.y0, 0)):
        v = k.v % 3
        if v == 0:
            k.gap = max(k.gap, abs(k.w - k.d) / 2 + 0.02)
            _fountain_round(k, k.w, k.h, k.d)
        elif v == 1:
            _fountain_square(k, k.w, k.h, k.d, col)
        else:
            k.gap = max(0.035, abs(k.w - k.d) / 2 + 0.02)
            _fountain_tiled(k, k.w, k.h, k.d, col)


# ═════════════════════════════ mannequins ═════════════════════════════

def _cyl_uv(g: Geo) -> Geo:
    """Metric UVs wrapped round the Y axis (cloth on a torso): u = arc at the mean radius, v = height, one seam at the back."""
    R = float(np.hypot(g.v[:, 0], g.v[:, 2]).mean())
    a = np.arctan2(g.v[:, 0], g.v[:, 2])[g.lv]
    st = np.repeat(np.arange(len(g.lt)), g.lt)
    first = a[g.ls][st]
    a = a - np.round((a - first) / TAU) * TAU
    return g._like(uv=np.stack([a * R, g.v[g.lv][:, 1]], 1))


@functools.lru_cache(maxsize=2)
def _torso_field():
    """Dress form, metres, waist at y = 0; bust line at 0.19, neck at 0.41, hips at −0.21, cut at −0.33."""
    def fn(p):
        q = p.copy()
        q[:, 0] = np.abs(q[:, 0])
        d = _ell(p, (0, 0.18, -0.006), (0.150, 0.215, 0.108))
        d = _smin(d, _ell(q, (0.105, 0.325, -0.018), (0.098, 0.052, 0.062)), 0.09)        # shoulders
        d = _smin(d, _ell(q, (0.068, 0.170, 0.066), (0.066, 0.072, 0.062)), 0.045)        # bust
        d = _smin(d, _cone(p * _V(1, 1, 1.25), (0, 0.33, -0.022), (0, 0.47, -0.012), 0.062, 0.052), 0.06)
        w_ = _ell(p, (0, -0.20, -0.008), (0.172, 0.215, 0.122))
        w_ = _smin(w_, _ell(q, (0.070, -0.185, -0.062), (0.082, 0.105, 0.078)), 0.06)
        d = _smin(d, w_, 0.13)
        d = np.maximum(d, np.abs(p[:, 0]) * 0.93 + (p[:, 1] - 0.33) * 0.30 - 0.166)        # arm-hole planes
        d = _smax(d, p[:, 1] - 0.445, 0.006)
        return _smax(d, -(p[:, 1] + 0.335), 0.012)
    return fn, _iso(fn, (-0.24, -0.36, -0.20), (0.24, 0.47, 0.20), 0.0115, 3800)


def _surf(fn, phi, y, r0=0.4, off=0.0) -> np.ndarray:
    """Point of an implicit body on the ray from the axis at height y toward yaw phi (deg)."""
    u = _V(math.sin(phi * DEG), 0, math.cos(phi * DEG))
    lo, hi = 0.0, r0
    for _ in range(22):
        m = (lo + hi) / 2
        if fn((u * m + _V(0, y, 0))[None])[0] < 0:
            lo = m
        else:
            hi = m
    return u * (lo + off) + _V(0, y, 0)


def _surf_many(fn, phi, y, r0=0.4, off=0.0) -> np.ndarray:
    """_surf for arrays."""
    phi, y = np.asarray(phi, float), np.asarray(y, float)
    u = np.stack([np.sin(phi * DEG), np.zeros(len(phi)), np.cos(phi * DEG)], 1)
    b = np.stack([np.zeros(len(phi)), y, np.zeros(len(phi))], 1)
    lo, hi = np.zeros(len(phi)), np.full(len(phi), r0)
    for _ in range(20):
        m = (lo + hi) / 2
        ins = fn(u * m[:, None] + b) < 0
        lo, hi = np.where(ins, m, lo), np.where(ins, hi, m)
    return u * (lo + off)[:, None] + b


def _tape_on(k: Kit, pts, fn, wd, slot, col, t=0.0012, off=0.0006, up=None) -> Geo:
    """Flat tape lying on an implicit surface along points."""
    P = np.asarray(pts, float)
    n = _grad(fn, P, 0.004)
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    tan = np.gradient(P, axis=0)
    tan /= np.maximum(np.linalg.norm(tan, axis=1, keepdims=True), 1e-9)
    b = np.cross(n, tan)
    A = P + n * (off + t) - b * wd / 2
    B_ = P + n * (off + t) + b * wd / 2
    g = sheet(np.stack([A, B_]), 60, soft=True, grain='rows')
    if (g.face_normals()[0][0] @ n[0]) < 0:
        g = g.flip()
    k.add(slot, g, color=col, cull=False, crevice=0.4)
    return g


def _tripod(k: Kit, top, spread, wood, wc, metal, mc) -> None:
    """Turned column on three swept legs with a height collar. Column axis = Y, top = where the body sits."""
    k.add(wood, lathe([(0.0, 0.155), (0.016, 0.155), (0.026, 0.17), (0.030, 0.20), (0.028, 0.235), (0.018, 0.255), (0.024, 0.27), (0.024, 0.285), (0.016, 0.30), (0.0185, 0.40), (0.0205, 0.48), (0.0175, 0.56), (0.023, 0.575), (0.023, 0.59), (0.0, 0.59)], 20, sharp=32, grain='axis'), color=wc, uv='keep')
    k.add(metal, cyl(0.0105, top - 0.585, seg=16, caps='none'), at=(0, (top + 0.585) / 2, 0), color=mc)
    k.add(metal, lathe([(0.0105, 0.588), (0.021, 0.590), (0.021, 0.618), (0.0105, 0.624)], 18, sharp=40), color=mc)
    k.add(metal, cyl(0.005, 0.030, seg=8, axis='z', caps='none'), at=(0, 0.604, 0.030), color=mc)
    k.add(metal, lathe([(0.004, 0), (0.014, 0.002), (0.0155, 0.005), (0.014, 0.009), (0, 0.010)], 12, sharp=40).rot(x=90), at=(0, 0.604, 0.043), color=mc)
    for i in range(3):
        a = i * 120
        with k.frame(rot=(0, a, 0)):
            P = catmull([(0, 0.225, 0.018), (0, 0.215, 0.07), (0, 0.13, spread * 0.52), (0, 0.045, spread * 0.86), (0, 0.022, spread - 0.012)], 5)
            k.add(wood, sweep(rrect(0.024, 0.030, 0.007, 2), P, up=(0, 1, 0), scale=lambda t: 1.15 - 0.42 * t), color=wc)
            k.add(metal, lathe([(0, 0), (0.0125, 0), (0.0145, 0.006), (0.0125, 0.022), (0, 0.024)], 12, sharp=40), at=(0, 0, spread - 0.016), color=mc)


def _mannequin_form(k: Kit, h, S, col) -> None:
    """0: tailor's form, linen over papier-mâché, half way through a fitting that was never signed off."""
    fn, g = _torso_field()
    k.add('fabric', _cyl_uv(g), at=(0, 0, 0), color=col, uv='keep', crevice=0.8)
    # princess seams, side seams, centre lines: narrow ribbons a shade darker, and the tapes a tailor steers by
    for phi in (0, 180, 33, -33, 88, -88, 146, -146):
        ys = np.linspace(-0.318, 0.395 if abs(phi) in (0, 180) else 0.30 if abs(phi) < 90 and abs(phi) != 88 else 0.225 if abs(phi) == 88 else 0.31, 20)
        P = [_surf(fn, phi * (1 - 0.10 * math.cos((y + 0.05) * 7) if abs(phi) not in (0, 180) else 1), y) for y in ys]
        _tape_on(k, P, fn, 0.0030, 'fabric', col.shade(0.55), 0.0002, 0.0003)
    for y, c, wd in ((0.0, '#1d2024', 0.007), (0.172, '#1d2024', 0.0055), (-0.205, '#1d2024', 0.0055)):
        P = [_surf(fn, a, y + 0.004 * math.sin(a * DEG)) for a in np.linspace(0, 360, 49)]
        _tape_on(k, P, fn, wd, 'fabric', c, 0.0004, 0.0004)
    # neck cap and arm plates
    k.add('walnut', lathe([(0.0, 0.0), (0.049, 0.0), (0.052, 0.004), (0.050, 0.011), (0.030, 0.017), (0.012, 0.021), (0.009, 0.032), (0.016, 0.043), (0.018, 0.055), (0.012, 0.068), (0.0, 0.071)], 26, sharp=32, grain='axis').scale(1, 1, 0.9), at=(0, 0.441, -0.012), uv='keep')
    for sx in (-1, 1):
        # the plane of the arm hole
        n = _V(0.93, 0.30, 0) / math.hypot(0.93, 0.30)
        n[0] *= sx
        c = _V(sx * 0.150, 0.262, -0.014)
        lo, hi = 0.0, 0.1
        for _ in range(20):
            m = (lo + hi) / 2
            if fn((c * _V(0.6, 1, 1) + n * m)[None])[0] < 0:
                lo = m
            else:
                hi = m
        k.add('walnut', lathe([(0, 0.0), (0.040, 0.0), (0.042, 0.003), (0.039, 0.007), (0, 0.009)], 24, sharp=35, grain='axis').scale(1.35, 1, 1).align(n, c * _V(0.6, 1, 1) + n * lo, roll=90), uv='keep')
        k.add('brass', cyl(0.007, 0.003, seg=12, bevel=0.0008, bseg=1).align(n, c * _V(0.6, 1, 1) + n * (lo + 0.0095)), color='#c9b283')
    k.add('walnut', prism(ellipse(0.29, 0.205, 32), 0.016, 0.003, 2).rot(x=90), at=(0, -0.338, -0.012), color='#d8cfc4', grain='x')
    # measuring tape round the neck, both ends hanging
    R = []
    for t in np.linspace(0, 1, 72):
        if t < 0.30:
            phi, y = 24, -0.075 + (0.335 + 0.075) * (t / 0.30)
            R.append(_surf(fn, phi + 6 * math.sin(t * 9), y))
        elif t > 0.66:
            phi, y = -24, 0.335 - (0.335 - 0.035) * ((t - 0.66) / 0.34)
            R.append(_surf(fn, phi - 5 * math.sin(t * 11), y))
        else:
            q = (t - 0.30) / 0.36
            a = 24 + 308 * q
            y = 0.335 + 0.062 * math.sin(q * math.pi) ** 0.7
            R.append(_surf(fn, a, y))
    R = np.array(R)
    for _ in range(4):  # it bridges hollows instead of following them
        R[1:-1] = (R[:-2] + 2 * R[1:-1] + R[2:]) / 4
    e_ = fn(R)
    gr = _grad(fn, R, 0.004)
    R = R + gr / np.linalg.norm(gr, axis=1, keepdims=True) * np.maximum(0.0012 - e_, 0)[:, None]
    _tape_on(k, R, fn, 0.017, 'plastic', '#f2cf3c', 0.0006, 0.0022)
    P = np.array(R)
    n_ = _grad(fn, P, 0.004)
    n_ /= np.linalg.norm(n_, axis=1, keepdims=True)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    for i in range(1, int(L[-1] / 0.02)):  # centimetre marks, every second one
        u = i * 0.02
        p = _V(*[np.interp(u, L, P[:, j]) for j in range(3)])
        nn = _V(*[np.interp(u, L, n_[:, j]) for j in range(3)])
        j = min(len(P) - 2, int(np.searchsorted(L, u)) - 1)
        tan = P[j + 1] - P[j]
        tan /= np.linalg.norm(tan)
        b = np.cross(nn, tan)
        q = p + nn * 0.0034 - b * (0.004 if i % 5 else 0.0022)
        k.add('paint', bar(q - b * (0.0028 if i % 5 else 0.0046), q + b * (0.0028 if i % 5 else 0.0046), 0.0008, 0.0003, up=nn), color='#26282b', cull=False, crevice=0)
    # paper pattern pinned to the hip
    ph = np.linspace(-62, -14, 7)
    G = np.array([[_surf(fn, a, y, off=0.0028 + 0.0012 * (abs(i - 3) == 3)) for i, a in enumerate(ph)] for y in np.linspace(-0.29, -0.035, 7)])
    k.add('paper', sheet(G, 60, soft=True), color='#e6d3a6', cull=False)
    for (a, y) in ((-58, -0.05), (-18, -0.05), (-58, -0.27), (-20, -0.26)):
        p = _surf(fn, a, y, off=0.004)
        k.add('gloss', sphere(0.0036, 8, 6), at=p, color=('#e65a3f', '#2a8f88')[a > -40])
    for i, s_ in enumerate(('CUT HERE', 'THEN HERE', 'THEN AGREE', 'ON SCOPE')):
        y = -0.085 - i * 0.045
        sz = min(0.0115, 0.0115 * 0.082 / text_width(s_, 0.0115, 0.13))
        g = lettering(s_, sz, 0.13, seg=1, split=1.2)
        rr = float(np.linalg.norm(_surf(fn, -38, y)[[0, 2]]))
        g = g._like(_surf_many(fn, -38 + np.degrees(g.v[:, 0] / rr), y + g.v[:, 1], off=0.0042))
        k.add('paint', g, color='#7a2f22' if i == 3 else '#3a3f46', uv='box', cull=False, crevice=0)


@functools.lru_cache(maxsize=4)
def _slim_hand(flex=(9, 14, 10), spread=1.0):
    """Distance function of a slender lacquered hand: wrist at the origin, fingers along +Y, palm toward +Z, thumb on +X, 1 long."""
    J = []
    for (x, y, az, lens, r) in ((0.122, 0.480, 4, (0.235, 0.150, 0.110), 0.042), (0.041, 0.500, 1, (0.262, 0.166, 0.116), 0.044), (-0.040, 0.485, -1.5, (0.240, 0.155, 0.112), 0.042), (-0.114, 0.445, -4, (0.186, 0.116, 0.095), 0.036)):
        n = len(J)
        J.append((_finger((x, y, 0.0), az * spread, tuple(f * (1 + 0.14 * n) for f in flex), lens), r))
    T = [_V(0.085, 0.10, 0.015), _V(0.185, 0.235, 0.060), _V(0.225, 0.365, 0.085), _V(0.222, 0.470, 0.098)]

    def fn(p):
        arch = 0.55 * p[:, 0] ** 2  # the back of the hand is domed
        q_ = p + np.stack([np.zeros(len(p)), np.zeros(len(p)), -arch], 1)
        d = _boxd(q_ * _V(1.06, 1, 1), (0.002, 0.295, 0.0), (0.166, 0.215, 0.050), 0.048)
        d = _smin(d, _cone(p * _V(1, 1, 1.3), (0, -0.03, 0), (0, 0.14, 0), 0.118, 0.130), 0.07)
        d = _smin(d, _ell(p, (0.105, 0.185, 0.030), (0.070, 0.140, 0.056)), 0.05)
        f = None
        for pts, r in J:
            e = None
            for i in range(3):
                q = _cone(p, pts[i], pts[i + 1], r * (1 - 0.08 * i), r * (0.93 - 0.10 * i))
                e = q if e is None else _smin(e, q, 0.012)
            f = e if f is None else _smin(f, e, 0.013)
        d = _smin(d, f, 0.030)
        t = None
        for i in range(3):
            q = _cone(p, T[i], T[i + 1], (0.056, 0.047, 0.041)[i], (0.047, 0.041, 0.031)[i])
            t = q if t is None else _smin(t, q, 0.02)
        return _smax(_smin(d, t, 0.045), 0.02 - p[:, 1], 0.012)
    return fn


def _mannequin_figure(k: Kit, h, col) -> None:
    """1: shop-window figure, one hand on the hip, no face, wearing a visitor's badge."""
    S1, E1, W1 = _V(0.172, 1.375, -0.014), _V(0.211, 1.108, -0.040), _V(0.219, 0.872, 0.036)
    S2, E2, W2 = _V(-0.171, 1.375, -0.014), _V(-0.219, 1.110, -0.040), _V(-0.186, 0.884, 0.050)
    hip, kn, an = {1: _V(0.086, 0.925, 0.0), -1: _V(-0.090, 0.905, 0.004)}, {1: _V(0.094, 0.50, 0.012), -1: _V(-0.118, 0.49, 0.062)}, {1: _V(0.090, 0.085, -0.022), -1: _V(-0.150, 0.088, 0.010)}

    def fn(p):
        q = p.copy()
        q[:, 0] = np.abs(q[:, 0])
        t = _ell(p, (0.004, 1.245, -0.004), (0.126, 0.180, 0.088))                     # rib cage
        t = _smin(t, _ell(q, (0.100, 1.390, -0.014), (0.090, 0.046, 0.054)), 0.075)    # shoulder girdle
        t = _smin(t, _ell(q, (0.062, 1.275, 0.052), (0.062, 0.058, 0.044)), 0.055)     # chest
        t = _smin(t, _ell(p, (0.004, 1.085, 0.004), (0.098, 0.130, 0.074)), 0.07)      # waist
        t = _smin(t, _ell(p, (0.0, 0.955, -0.006), (0.140, 0.100, 0.092)), 0.08)       # pelvis
        t = _smin(t, _ell(q, (0.066, 0.925, -0.058), (0.070, 0.080, 0.062)), 0.05)
        t = _smin(t, _cone(p, (0.004, 1.40, -0.018), (0.008, 1.515, 0.004), 0.050, 0.043), 0.045)
        d = t
        for sx in (1, -1):
            H, K_, A = hip[sx], kn[sx], an[sx]
            l = _cone(p, H, K_ + _V(0, 0.03, 0.004), 0.084, 0.050)
            l = _smin(l, _cone(p, K_ + _V(0, 0.03, 0.004), K_ - _V(0, 0.04, 0), 0.050, 0.046), 0.02)
            l = _smin(l, _cone(p, K_ - _V(0, 0.02, 0), A, 0.047, 0.031), 0.03)
            l = _smin(l, _ell(p, K_ * 0.62 + A * 0.38 + _V(0, 0.0, -0.022), (0.042, 0.105, 0.042)), 0.035)  # calf
            f = _cone(p * _V(1, 1.25, 1), (A[0] + sx * 0.004, 0.040, A[2] - 0.020), (A[0] + sx * 0.020, 0.030, A[2] + 0.120), 0.034, 0.027)
            f = _smin(f, _ell(p, (A[0] + sx * 0.022, 0.026, A[2] + 0.135), (0.037, 0.018, 0.044)), 0.02)
            l = _smin(l, f, 0.03)
            l = _smax(l, 0.013 - p[:, 1], 0.006)
            d = _smin(d, l, 0.045 if sx > 0 else 0.045)
        head = _smin(_ell(p, (0.012, 1.632, 0.008), (0.071, 0.098, 0.086)), _ell(p, (0.012, 1.580, 0.030), (0.050, 0.066, 0.056)), 0.05)
        d = _smin(d, head, 0.022)

        def arm(S_, E_, W_):  # both hands are separate castings that plug into the wrists
            a = _cone(p, S_, E_, 0.046, 0.034)
            a = _smin(a, _cone(p, E_, E_ * 0.60 + W_ * 0.40, 0.0345, 0.0335), 0.03)
            a = _smin(a, _cone(p, E_ * 0.60 + W_ * 0.40, W_, 0.0335, 0.0225), 0.03)
            u = (W_ - E_) / np.linalg.norm(W_ - E_)
            return _smax(a, (p - W_) @ u, 0.003)
        d = _smin(d, arm(S1, E1, W1), 0.03)
        d = _smin(d, arm(S2, E2, W2), 0.02)
        # assembly joints
        for c, n, r in ((_V(0, 1.075, 0), _V(0.05, 1, 0), 0.19), (_V(0.190, 1.262, -0.02), S1 - E1, 0.07), (_V(-0.190, 1.262, -0.02), S2 - E2, 0.07), (_V(0.008, 1.478, -0.004), _V(0.05, 1, 0.12), 0.07), (kn[-1] * 0.4 + hip[-1] * 0.6, hip[-1] - kn[-1], 0.11)):
            n = n / np.linalg.norm(n)
            q_ = p - c
            d = d + 0.0032 * np.exp(-((q_ @ n) / 0.0030) ** 2) * (np.linalg.norm(q_, axis=1) < r)
        return d
    g = _iso(fn, (-0.30, -0.01, -0.17), (0.30, 1.75, 0.20), 0.0135, 8600)
    y0 = 0.018
    s_ = min((h - y0 - 0.002) / float(g.v[:, 1].max()), (k.w - 0.004) / float(np.ptp(g.v[:, 0])), (k.d - 0.004) / float(np.ptp(g.v[:, 2])))
    ox = -float(g.v[:, 0].max() + g.v[:, 0].min()) / 2 * s_
    oz = -float(g.v[:, 2].max() + g.v[:, 2].min()) / 2 * s_
    o_ = _V(ox, y0 - 0.012 * s_, oz)
    n0 = len(k.parts)
    k.add('gloss', _scaled(g, s_), at=o_, color=col, uv='seamless', crevice=1.2)
    # hands: one hangs, one rests on the thigh
    for W_, E_, y_, z_, mir in ((W1, E1, (-0.03, -0.985, 0.17), (-0.97, 0.0, -0.10), True), (W2, E2, (0.17, -0.965, 0.20), (0.42, 0.0, -0.90), False)):
        y_ = np.asarray(y_, float) / np.linalg.norm(y_)
        z_ = np.asarray(z_, float)
        z_ = z_ - y_ * (z_ @ y_)
        z_ /= np.linalg.norm(z_)
        M = np.stack([np.cross(y_, z_) * (-1 if mir else 1), y_, z_], 1)
        HL = 0.174
        if not mir:
            W_ = W_ - z_ * 0.008
        base = _slim_hand((9, 14, 10) if mir else (3, 7, 6), -0.45 if mir else -0.8)  # closed: slits finer than the mesh tear
        f_ = lambda q, M=M, W_=W_: base(((q - W_) @ M) / HL) * HL
        c = W_ + y_ * HL * 0.52
        hg = _iso(f_, c - 0.115, c + 0.115, 0.0046, 1700)
        k.add('gloss', _scaled(hg, s_), at=o_, color=col, uv='seamless', crevice=1.0)
        u = (W_ - E_) / np.linalg.norm(W_ - E_)
        k.add('chrome', cyl(0.0125 * s_, 0.012 * s_, seg=14, caps='none').align(y_ + u, W_ * s_ + u * 0.0015), at=o_, color='#c9ced4')
    # calf rod, glass-look steel foot
    a = an[1] * s_ + _V(ox, y0, oz)
    k.add('chrome', cyl(0.005, 0.26, seg=10), at=(a[0], y0 + 0.13, a[2] - 0.050), color='#c9ced4')
    k.add('chrome', rod((a[0], y0 + 0.255, a[2] - 0.050), (a[0], y0 + 0.265, a[2] - 0.012), 0.005, 10), color='#c9ced4')
    # lanyard with a badge: hangs from the neck, rests on the chest
    fs = lambda p: fn(p / s_)

    def front(x, y):  # first hit coming from the front
        z = np.linspace(0.30, 0.0, 61)
        v_ = fs(np.stack([np.full(61, x), np.full(61, y), z], 1))
        i = int(np.argmax(v_ < 0))
        return _V(x, y, z[i] + 0.0025)
    P = []
    nk = 1.466 * s_
    for sg in (-1, 1):
        pts = []
        for t in np.linspace(0, 1, 16):
            x = (0.006 + 0.039 * t ** 0.9 * sg) * s_
            y = (1.198 + (1.466 - 1.198) * t) * s_
            pts.append(front(x, y))
        pts = np.array(pts)
        for _ in range(6):  # a strap bridges hollows
            pts[1:-1] = (pts[:-2] + 2 * pts[1:-1] + pts[2:]) / 4
        pts[:, 2] = np.maximum(pts[:, 2], [front(a, b)[2] for a, b, _ in pts])
        pts[1:-1, 2] = np.maximum(pts[1:-1, 2], (pts[:-2, 2] + pts[2:, 2]) / 2)
        P.append(pts if sg > 0 else pts[::-1])
    back = [_surf(fs, q, nk + 0.012 * s_ * math.sin((q - 60) / 240 * math.pi), 0.16) for q in np.linspace(56, 304, 15)]
    for pts in P + [back]:
        _tape_on(k, pts, fs, 0.012, 'fabric', '#e65a3f', 0.0006, 0.0016)
        k.parts[-1].P += o_
    c = front(0.006 * s_, 1.190 * s_) + o_
    k.add('metal', box(0.020, 0.016, 0.0065, 0.0015, 1), at=c + _V(0, 0.012, 0.0022), rot=(4, 0, 0), color='#c9ced4')  # crimp, swivel, clip
    k.add('metal', torus(0.0052, 0.0011, 14, 6).rot(x=90), at=c + _V(0, -0.0005, 0.0042), color='#aeb4ba')
    with k.frame(at=c + _V(0, -0.0575, 0.0052), rot=(4, 3, -4)):
        k.add('clear', prism(rrect(0.066, 0.094, 0.005, 2), 0.003, 0), color=(0.10, 0.11, 0.12), cull=False, uv='box')
        k.add('paper', plane(0.060, 0.086), at=(0, 0, 0.0018), color='#f6f3ea', cull=False)
        k.add('paint', plane(0.060, 0.022), at=(0, 0.032, 0.0021), color='#2a8f88', cull=False, crevice=0)
        text(k, 'VISITOR', 0.0105, at=(0, 0.032, 0.0023), color='#ffffff', seg=1, weight=0.18)
        text(k, 'SINCE', 0.0075, at=(0, 0.008, 0.0021), color='#26282b', seg=1)
        text(k, '2014', 0.020, at=(0, -0.016, 0.0021), color='#26282b', fit=0.044, weight=0.18)
        text(k, 'ESCORT REQUIRED', 0.0042, at=(0, -0.035, 0.0021), color='#8d8a82', fit=0.05)
        k.add('metal', box(0.011, 0.018, 0.0034, 0.001, 1), at=(0, 0.049, 0.0012), color='#c9ced4')


def _limb(k: Kit, a, b, prof, slot='birch', col='#efdcb8', flat=1.0, side=(1, 0, 0), fine=False) -> None:
    """Turned wooden segment from a to b; prof = [(t, radius)], flat = depth ratio."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    L = np.linalg.norm(b - a)
    q = [(r, t * L) for t, r in prof]
    if fine:
        q = [(max(0.0, x), y) for x, y, _ in catmull([(x, y, 0) for x, y in q], 3)]
    pr = [(0.0, prof[0][0] * L)] + q + [(0.0, prof[-1][0] * L)]
    g = lathe(pr, 22 if fine else 16, sharp=48, grain='axis')
    u = (b - a) / L
    s_ = np.asarray(side, float)
    s_ = s_ - u * (s_ @ u)
    s_ /= np.linalg.norm(s_)
    M = np.stack([s_, u, np.cross(s_, u)], 1)
    g = g.scale(1, 1, flat)
    k.add(slot, g._like(g.v @ M.T + a, nrm=None), color=col, uv='keep')


def _mannequin_lay(k: Kit, h, col) -> None:
    """2: the artist's lay figure, grown to life size, looking for the spot from which everything lines up."""
    wd = '#efdcb8'
    S = (h - 0.0) / 1.80
    n0 = len(k.parts)
    J = lambda p, r: k.add('birch', sphere(r, 16, 10), at=p, color=col)
    R_ = 0.172
    k.add('birch', lathe([(0, 0), (R_, 0), (R_, 0.022), (R_ - 0.010, 0.032), (R_ - 0.016, 0.034), (0, 0.034)], 44, sharp=32), color='#e2c795', uv='box')
    k.add('metal', cyl(0.007, 0.90, seg=12, caps='none'), at=(0, 0.034 + 0.45, -0.085), color='#c9ced4')
    k.add('metal', rod((0, 0.93, -0.088), (0, 0.985, -0.045), 0.007, 10), color='#c9ced4')
    pel, che, nk, hd = _V(0, 0.975, 0), _V(0.012, 1.30, 0.0), _V(0.016, 1.485, 0.004), _V(0.020, 1.66, 0.014)
    _limb(k, (0, 0.875, 0), (0, 1.045, 0), [(0.0, 0.055), (0.10, 0.092), (0.45, 0.128), (0.80, 0.105), (0.97, 0.068), (1.0, 0.05)], flat=0.74, fine=True)
    J((0.004, 1.085, 0), 0.056)
    _limb(k, (0.006, 1.125, 0), (0.014, 1.435, 0), [(0.0, 0.050), (0.04, 0.070), (0.30, 0.108), (0.66, 0.148), (0.86, 0.140), (0.97, 0.080), (1.0, 0.045)], flat=0.66, fine=True)
    J((0.016, 1.468, 0.004), 0.034)
    _limb(k, (0.017, 1.490, 0.004), (0.026, 1.768, 0.020), [(0.0, 0.026), (0.05, 0.036), (0.22, 0.058), (0.55, 0.086), (0.80, 0.078), (0.95, 0.042), (1.0, 0.012)], flat=1.12, fine=True)
    # legs: weight on one, the other a step ahead
    for sx, K_, A, T in ((1, _V(0.094, 0.485, -0.006), _V(0.098, 0.098, -0.022), _V(0.112, 0.050, 0.095)), (-1, _V(-0.104, 0.495, 0.075), _V(-0.122, 0.100, 0.030), _V(-0.145, 0.050, 0.140))):
        H = _V(sx * 0.074, 0.872, 0.0)
        J(H, 0.046)
        u = (K_ - H) / np.linalg.norm(K_ - H)
        _limb(k, H + u * 0.025, K_ - u * 0.030, [(0.0, 0.040), (0.08, 0.064), (0.35, 0.070), (0.80, 0.048), (0.96, 0.040), (1.0, 0.028)])
        J(K_, 0.038)
        u = (A - K_) / np.linalg.norm(A - K_)
        _limb(k, K_ + u * 0.020, A - u * 0.022, [(0.0, 0.028), (0.05, 0.040), (0.30, 0.052), (0.75, 0.034), (0.96, 0.026), (1.0, 0.018)])
        J(A, 0.028)
        # foot: a wooden shoe last
        d_ = _V(T[0] - A[0], 0, T[2] - A[2])
        d_ /= np.linalg.norm(d_)
        rings = []
        for t, hw_, hh in ((-0.048, 0.018, 0.036), (-0.040, 0.029, 0.050), (0.0, 0.033, 0.056), (0.06, 0.037, 0.044), (0.115, 0.036, 0.028), (0.150, 0.020, 0.016)):
            c = _V(A[0], 0.0345, A[2]) + d_ * t
            sd = np.cross(_V(0, 1, 0), d_)
            rings.append([c + sd * (math.cos(a) * hw_) + _V(0, max(0.0, hh / 2 + math.sin(a) * hh / 2 * (1.0 if math.sin(a) > 0 else 0.98)), 0) for a in np.linspace(0, TAU, 15)[:-1]])
        k.add('birch', loft(rings, sharp=50, soft=True), color=wd, uv='keep')
    # arms: one hand shades the eyes, looking for the spot from which everything lines up; the other rests behind the hip
    for sx, S_, E_, W_ in ((-1, _V(-0.158, 1.388, 0.0), _V(-0.226, 1.520, 0.186), _V(-0.112, 1.700, 0.172)), (1, _V(0.182, 1.388, 0.0), _V(0.222, 1.118, -0.060), _V(0.170, 0.93, 0.050))):
        J(S_, 0.044)
        u = (E_ - S_) / np.linalg.norm(E_ - S_)
        _limb(k, S_ + u * 0.024, E_ - u * 0.020, [(0.0, 0.032), (0.08, 0.044), (0.40, 0.046), (0.88, 0.034), (1.0, 0.022)])
        J(E_, 0.030)
        u = (W_ - E_) / np.linalg.norm(W_ - E_)
        _limb(k, E_ + u * 0.016, W_ - u * 0.014, [(0.0, 0.022), (0.06, 0.034), (0.35, 0.038), (0.85, 0.024), (1.0, 0.016)])
        J(W_, 0.020)
        f_ = u if sx > 0 else _V(0.90, 0.30, -0.20) / np.linalg.norm(_V(0.90, 0.30, -0.20))
        side = _V(1, 0, 0) if sx > 0 else _V(0.15, 0.12, 0.98)
        # hand: a mitten block, one finger and the thumb apart
        _limb(k, W_ + f_ * 0.010, W_ + f_ * 0.090, [(0.0, 0.016), (0.10, 0.026), (0.55, 0.040), (0.92, 0.038), (1.0, 0.028)], flat=0.42, side=side)
        if sx < 0:
            side = side / np.linalg.norm(side)
            for i, q in enumerate((-0.027, -0.009, 0.009, 0.026)):  # four straight fingers over the brow
                L = (0.066, 0.078, 0.082, 0.070)[i]
                _limb(k, W_ + f_ * 0.080 + side * q, W_ + f_ * (0.084 + L) + side * q * 1.08 + _V(0, -0.012, 0), [(0.0, 0.0095), (0.1, 0.0105), (0.8, 0.0085), (1.0, 0.005)])
        else:
            _limb(k, W_ + f_ * 0.080, W_ + f_ * 0.160 + _V(-0.012, 0, 0), [(0.0, 0.034), (0.2, 0.036), (0.8, 0.026), (1.0, 0.014)], flat=0.34, side=side)
        _limb(k, W_ + f_ * 0.024 - side * 0.026, W_ + f_ * 0.080 - side * 0.056, [(0.0, 0.011), (0.3, 0.013), (0.8, 0.011), (1.0, 0.006)])
    P = np.concatenate([p.P[p.T.ravel()] for p in k.parts[n0:]])
    lo, hi = P.min(0), P.max(0)
    f_ = min((h - 0.001) / (hi[1] - k.y0), k.w * 0.998 / (hi[0] - lo[0]), k.d * 0.998 / (hi[2] - lo[2]))
    if h / f_ > (hi[1] - k.y0) * 1.03:  # a deep box may be narrow: rather a figure a little too slim than too small
        g_ = min((h - 0.001) / (hi[1] - k.y0), f_ * 1.12)
    else:
        g_ = f_
    for p in k.parts[n0:]:
        p.P = np.stack([(p.P[:, 0] - (lo[0] + hi[0]) / 2) * f_, k.y0 + (p.P[:, 1] - k.y0) * g_, (p.P[:, 2] - (lo[2] + hi[2]) / 2) * f_], 1)


@_story('mannequin', budget=14000)
def mannequin(k: Kit) -> None:
    """0 = tailor's form on a turned tripod (`color` = linen) · 1 = faceless shop-window figure with a visitor badge (`color` =
    lacquer) · 2 = life-size wooden lay figure looking into the distance (`color` = the ball joints)."""
    col = k.accent('#d9cdb6', '#efe9dd', '#d8b27a')
    v = k.v % 3
    w, h, d = k.w, k.h, k.d
    k.gap = 0.09
    with k.frame(at=(0, k.y0, 0)):
        if v == 0:
            top = h - 0.515 - 0.335
            f = min(1.25, w / 0.42, d / 0.34, h / 1.75 * 1.05)
            yb = h - 0.512 * f                       # waist height
            _tripod(k, yb - 0.338 * f, min(w, d) / 2 - 0.004, 'walnut', WHITE, 'brass', '#c9b283')
            n0 = len(k.parts)
            _mannequin_form(k, h, f, col)
            for p in k.parts[n0:]:
                p.P = (p.P - _V(0, k.y0, 0)) * f + _V(0, k.y0 + yb, 0.0)
        elif v == 1:
            R = min(w, d) / 2 - 0.004
            k.add('metal', lathe([(0, 0), (R, 0), (R, 0.006), (R - 0.004, 0.010), (0, 0.010)], 48, sharp=35), color='#c3c8cd', uv='box')
            _mannequin_figure(k, h, col)
        else:
            _mannequin_lay(k, h, col)


# ═════════════════════════════ film light ═════════════════════════════

def _light_stand(k: Kit, top, R, c1, c2, sandbag=True, wheels=False, slot='chrome') -> None:
    """Three-stage stand with a folding tripod; column axis = Y."""
    hub, sp = 0.62, 0.20
    a0 = 30
    foot = R - (0.058 if wheels else 0.030)
    for i in range(3):
        a = (a0 + 120 * i)
        with k.frame(rot=(0, a, 0)):
            y1 = 0.095 if wheels else 0.016
            P = fillet([(0, hub, 0.034), (0, hub - 0.03, 0.055), (0, y1, foot - 0.01), (0, y1 - (0.0 if wheels else 0.0), foot + 0.012)], 0.03, 4)
            k.add(slot, tube(P, 0.0115, 12, smooth=0, caps='flat'), color=c1)
            q = _V(0, hub * 0.52, 0.034 + (foot - 0.034) * 0.50)
            k.add(slot, hw.rhs((0, sp + 0.012, 0.026), q, 0.006, 0.016, 0.001), color=c1)
            for s_ in (-1, 1):
                with k.frame(at=(s_ * 0.0125, q[1], q[2]), rot=(0, 90 * s_, 0)):
                    hw.screw(k, 0.006, 'hex', '#8d939a')
            if wheels:
                k.add('metal', cyl(0.008, 0.055, seg=10), at=(0, 0.080, foot + 0.004), color='#8d939a')
                for s_ in (-1, 1):
                    k.add('rubber', lathe([(0.030, -0.009), (0.046, -0.010), (0.050, -0.006), (0.050, 0.006), (0.046, 0.010), (0.030, 0.009)], 22, sharp=45).rot(z=90), at=(s_ * 0.018, 0.050, foot + 0.004), color='#26282b')
                    k.add('metal', cyl(0.030, 0.012, seg=18, axis='x', bevel=0.002), at=(s_ * 0.018, 0.050, foot + 0.004), color='#aeb4ba')
            else:
                k.add('rubber', lathe([(0, 0), (0.017, 0), (0.019, 0.005), (0.0145, 0.030), (0, 0.032)], 14, sharp=40), at=(0, 0, foot + 0.004), color='#1d2024')
    for y, col in ((hub, c2), (sp, c2)):
        k.add('metal', cyl(0.033, 0.052 if y == hub else 0.034, seg=20, bevel=0.004), at=(0, y, 0), color=col)
        for i in range(3):
            with k.frame(at=(0, y, 0), rot=(0, a0 + 120 * i, 0)):
                k.add('metal', box(0.030, 0.032, 0.026, 0.003, 1), at=(0, 0, 0.034), color=col)
    # telescoping risers with collars and T-handles
    ys = [sp - 0.05, top * 0.52, top * 0.78, top]
    rs = [0.0175, 0.0145, 0.0115]
    for i in range(3):
        k.add(slot, cyl(rs[i], ys[i + 1] - ys[i], seg=18, caps='bottom'), at=(0, (ys[i] + ys[i + 1]) / 2, 0), color=c1)
        if i < 2:
            y = ys[i + 1]
            k.add('metal', cyl(rs[i] + 0.0075, 0.044, seg=18, bevel=0.003), at=(0, y - 0.012, 0), color=c2)
            with k.frame(at=(0, y - 0.012, 0), rot=(0, 70 - 150 * i, 0)):
                k.add('metal', cyl(0.0055, 0.030, seg=8, axis='z'), at=(0, 0, rs[i] + 0.018), color='#8d939a')
                k.add('plastic', box(0.052, 0.016, 0.014, 0.005, 2), at=(0, 0, rs[i] + 0.036), color='#1d2024')
    if sandbag:
        with k.frame(rot=(0, a0 + 120, 0)):
            t = 0.50
            c = _V(0, 0.016 + (hub - 0.05) * (1 - t) - 0.03, 0.055 + (foot - 0.065) * t)
            fn = lambda p: _smin(_boxd(p, (0.066, -0.088, 0.0), (0.046, 0.092, 0.078), 0.040) - 0.010 * np.clip(-(p[:, 1] + 0.06) / 0.1, 0, 1), _smin(_boxd(p, (-0.066, -0.086, 0.004), (0.046, 0.090, 0.076), 0.040) - 0.010 * np.clip(-(p[:, 1] + 0.06) / 0.1, 0, 1), _boxd(p, (0, -0.002, 0), (0.066, 0.011, 0.066), 0.010), 0.02), 0.012) + 0.0045 * _noise3(p, 30, 3, 2)
            k.add('fabric', _iso(fn, (-0.15, -0.20, -0.11), (0.15, 0.03, 0.11), 0.014, 900), at=c, color='#a85a22', uv='seamless')
            k.add('fabric', tube([(0, 0.010, -0.03), (0, 0.052, -0.022), (0, 0.052, 0.022), (0, 0.010, 0.03)], 0.006, 7, 6), at=c, color='#1d2024')
            for sx in (-1, 1):
                with k.frame(at=c + _V(sx * 0.137, -0.088, 0.0), rot=(0, 90 * sx, 0)):
                    text(k, '7 KG OF', 0.013, at=(0, 0.012, 0), color='#1d2024', seg=1)
                    text(k, 'EXCUSES', 0.013, at=(0, -0.010, 0), color='#1d2024', seg=1)


def _barn_doors(k: Kit, s, z, col, angles=(58, 44, 36, 36)) -> None:
    """Four folded leaves on hinged frame, opening s × s, frame at depth z."""
    k.add('paint', prism(rrect(s + 0.030, s + 0.030, 0.012, 3), 0.007, 0.0015, 1, holes=[rrect(s, s, 0.004, 2)]), at=(0, 0, z), color=col)
    for i, a in enumerate(angles):  # top, bottom, left, right
        L = s if i < 2 else s * 0.98
        dp = s * (0.78 if i < 2 else 0.62)
        with k.frame(at=(0, 0, z), rot=(0, 0, (0, 180, 90, -90)[i])):
            with k.frame(at=(0, s / 2 + 0.010, 0.006), rot=(-(90 - a) + 0.0, 0, 0)):
                o = [(-L / 2, 0.004), (L / 2, 0.004), (L / 2 + (0.05 if i < 2 else -0.05) * s / 0.3, dp), (-L / 2 - (0.05 if i < 2 else -0.05) * s / 0.3, dp)]
                g = prism(round_poly(o, 0.006, 2), 0.0016)
                k.add('paint', g, color=col, cull=False, uv='box')
                k.add('paint', box(L * 1.04, 0.006, 0.006, 0.001, 1), at=(0, dp - 0.004, 0.002), color=col.shade(1.3) if hasattr(col, 'shade') else col)
            for sx in (-0.34, 0, 0.34):
                k.add('metal', cyl(0.0042, 0.034, seg=8, axis='x'), at=(sx * L, s / 2 + 0.010, 0.006), color='#8d939a')


def _yoke(k: Kit, w, drop, col, kn) -> None:
    """U bracket round a lamp head whose tilt axis is the X axis through the origin; it stands on a spigot at −drop."""
    P = fillet([(-w / 2, 0.02, 0), (-w / 2, -drop, 0), (w / 2, -drop, 0), (w / 2, 0.02, 0)], 0.05, 5)
    k.add('paint', sweep(rrect(0.034, 0.006, 0.0015, 1), P, up=(1, 0, 0)), color=col)
    k.add('metal', lathe([(0.012, -0.07), (0.020, -0.066), (0.020, -0.012), (0.026, -0.008), (0.026, 0.004), (0, 0.004)], 18, sharp=40), at=(0, -drop, 0), color='#8d939a')
    with k.frame(at=(0, -drop - 0.040, 0), rot=(0, 25, 0)):
        k.add('metal', cyl(0.005, 0.03, seg=8, axis='z'), at=(0, 0, 0.030), color='#8d939a')
        k.add('plastic', box(0.05, 0.015, 0.013, 0.005, 2), at=(0, 0, 0.048), color='#1d2024')
    for sx in (-1, 1):
        with k.frame(at=(sx * (w / 2 + 0.003), 0, 0), rot=(0, 90 * sx, 0)):
            k.add('metal', cyl(0.018, 0.006, seg=18, axis='z', bevel=0.001), at=(0, 0, 0.003), color='#aeb4ba')
            if sx > 0:  # lobed clamp knob
                o = [((0.024 + 0.005 * math.cos(5 * a)) * math.cos(a), (0.024 + 0.005 * math.cos(5 * a)) * math.sin(a)) for a in np.linspace(0, TAU, 31)[:-1]]
                k.add('plastic', prism(o, 0.018, 0.003, 1), at=(0, 0, 0.018), color=kn)


def _lens_glow(k: Kit, r, z, L, tint, rings=9) -> None:
    """Fresnel lens: stepped glowing rings, hottest in the middle, with a glass face over them."""
    pts = []
    for i in range(rings):
        r0, r1 = r * i / rings, r * (i + 1) / rings
        pts += [(r0, 0.010 * math.sqrt(1 - (i / rings) ** 2) * 0.6), (r1 - 0.0008, 0.010 * math.sqrt(1 - (i / rings) ** 2) * 0.6 - 0.0045)]
    pr = [(a, b) for a, b in pts]
    g = lathe(pr[::-1], 36, sharp=25).rot(x=90)
    if g.face_normals()[0][:, 2].sum() < 0:
        g = g.flip()
    o = k._stack[-1]
    c = o[0] @ _V(0, 0, z) + o[1]

    def f(p, n):
        q = np.linalg.norm(p - c, axis=1) / r
        t = 0.16 + 1.45 * np.exp(-(q / 0.30) ** 2) + 0.20 * np.exp(-((q - 0.72) / 0.12) ** 2)
        x = q * rings  # each ring is a prism: dark at its foot, bright at its crest
        return t * (0.30 + 0.80 * (x - np.floor(x + 1e-3)))
    k.add('glow', g, at=(0, 0, z), color=tuple(np.array(tint) * L), vcol=f, cull=False, crevice=0)


def _head_fresnel(k: Kit, col, trim) -> None:
    """Modern spot: cast front ring, ribbed body, vents; axis +Z, tilt pivot at the origin."""
    b, L = 0.30, 0.30
    k.add('paint', box(b, b, L * 0.62, 0.030, 3), at=(0, 0, -L * 0.18), color=col)
    for i in range(5):  # cooling fins round the lamp house
        z = -L * 0.02 - i * 0.030
        k.add('paint', prism(rrect(b + 0.022, b + 0.022, 0.040, 4), 0.005, 0.001, 1), at=(0, 0, z), color=trim)
    k.add('paint', box(b * 0.80, b * 0.80, 0.05, 0.02, 2), at=(0, 0, -L * 0.52), color=trim)
    k.add('paint', prism(rrect(b + 0.012, b + 0.012, 0.030, 4), 0.050, 0.004, 2, holes=[ellipse(0.268, 0.268, 40)]), at=(0, 0, L * 0.20), color=col)
    k.add('metal', torus(0.134, 0.005, 40, 8).rot(x=90), at=(0, 0, L * 0.20 + 0.024), color='#8d939a')
    k.add('metal', lathe([(0.134, 0), (0.134, 0.028)], 36).flip().rot(x=90), at=(0, 0, L * 0.20 - 0.018), color='#6d7278', cull=False)
    _lens_glow(k, 0.131, L * 0.20 - 0.004, 9.0, (1.0, 0.72, 0.42))
    for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        with k.frame(at=(x * b * 0.44, y * b * 0.44, L * 0.20 + 0.0252)):
            hw.screw(k, 0.006)
    # rear: focus knob, dimmer, connector, whisper of a brand
    with k.frame(at=(0, 0, -L * 0.52 - 0.025), rot=(0, 180, 0)):
        k.add('plastic', cyl(0.026, 0.024, seg=20, axis='z', bevel=0.004), at=(-0.05, 0.03, 0.012), color='#1d2024')
        k.add('metal', cyl(0.017, 0.022, seg=16, axis='z', bevel=0.002), at=(0.055, -0.05, 0.010), color='#aeb4ba')
        k.add('glow', plane(0.012, 0.006), at=(0.055, 0.05, 0.0006), color=(0.4, 2.2, 0.6), cull=False)
        hw.louvres(k, 0.10, 4, 0.010, 0.004)
    text(k, 'SPOTLIGHT', 0.020, at=(0, b / 2 + 0.0065, L * 0.20 + 0.0), rot=(-90, 0, 0), color='#e8e4da', fit=0.2, seg=1)


def _head_vintage(k: Kit, col) -> None:
    """Riveted sheet-steel studio lamp of the 1950s: drum body, louvred chimney, wire guard."""
    R, L = 0.180, 0.34
    k.add('paint', lathe([(0, -L * 0.62), (R * 0.70, -L * 0.60), (R * 0.93, -L * 0.50), (R, -L * 0.34), (R, L * 0.26), (R * 1.05, L * 0.28), (R * 1.05, L * 0.40), (R * 0.985, L * 0.41), (R * 0.90, L * 0.40), (R * 0.90, L * 0.30)], 36, sharp=35).rot(x=90), color=col, uv='box')
    for z in (-L * 0.34, -L * 0.04, L * 0.24):  # bead rolls
        k.add('paint', torus(R + 0.001, 0.005, 36, 6).rot(x=90), at=(0, 0, z), color=col)
    for i in range(18):
        a = i * 20 * DEG
        for z in (-L * 0.30, L * 0.205):
            k.add('metal', lathe([(0.005, 0), (0.0035, 0.0022), (0, 0.0026)], 6, sharp=60).align(_V(math.cos(a), math.sin(a), 0), _V(math.cos(a) * R, math.sin(a) * R, z)), color='#8d939a', uv='box', crevice=0.4)
    # chimney
    k.add('paint', box(0.15, 0.055, L * 0.44, 0.012, 2), at=(0, R + 0.016, -L * 0.06), color=col)
    k.add('paint', box(0.18, 0.010, L * 0.52, 0.004, 1), at=(0, R + 0.050, -L * 0.06), color=col)
    for sx in (-1, 1):
        with k.frame(at=(sx * 0.0752, R + 0.022, -L * 0.06), rot=(0, 90 * sx, 0)):
            hw.louvres(k, L * 0.36, 2, 0.011, 0.005)
    _lens_glow(k, R * 0.89, L * 0.33, 7.5, (1.0, 0.66, 0.34), 8)
    k.add('chrome', torus(R * 0.92, 0.007, 40, 8).rot(x=90), at=(0, 0, L * 0.405), color='#c9ced4')
    for i in range(3):  # guard
        y = (-0.45 + 0.45 * i) * R
        hx = math.sqrt(max(0.0, (R * 0.92) ** 2 - y * y))
        k.add('chrome', tube([(-hx, y, L * 0.405), (-hx * 0.6, y, L * 0.405 + 0.022), (hx * 0.6, y, L * 0.405 + 0.022), (hx, y, L * 0.405)], 0.0022, 6, 5), color='#c9ced4')
    # back: handle, enamel number plate
    k.add('chrome', tube(fillet([(-0.06, 0.02, -L * 0.60), (-0.06, 0.02, -L * 0.60 - 0.045), (0.06, 0.02, -L * 0.60 - 0.045), (0.06, 0.02, -L * 0.60)], 0.015, 4), 0.0065, 10, smooth=0), color='#c9ced4')
    with k.frame(rot=(0, 0, -38)), k.frame(at=(-R - 0.0006, 0, -L * 0.17), rot=(0, -90, 0)):
        k.add('gloss', prism(rrect(0.13, 0.062, 0.006, 2), 0.004).drop('nz'), at=(0, 0, 0.002), color='#efe9dc', uv='box')
        text(k, 'STAGE 3', 0.017, at=(0, 0.010, 0.0042), color='#1d2024', seg=1)
        text(k, 'DO NOT STARE. OR DO.', 0.0085, at=(0, -0.014, 0.0042), color='#b8362a', seg=1, fit=0.115)


def _head_panel(k: Kit, col, W=0.60, H=0.42) -> None:
    """LED soft panel: honeycomb grid in a thin frame, power brick on the yoke."""
    k.add('paint', box(W, H, 0.045, 0.010, 2), at=(0, 0, -0.022), color='#1f2225')
    k.add('metal', prism(rrect(W + 0.006, H + 0.006, 0.012, 3), 0.026, 0.002, 1, holes=[rrect(W - 0.030, H - 0.030, 0.006, 2)]), at=(0, 0, 0.008), color='#8d939a', grain='x')
    iw, ih = W - 0.030, H - 0.030
    o = k._stack[-1]

    def f(p, n):
        q = (p - o[1]) @ o[0]
        return 1.0 - 0.35 * (np.abs(q[:, 0] / iw * 2) ** 3 * 0.5 + np.abs(q[:, 1] / ih * 2) ** 3 * 0.5)
    k.add('glow', plane(iw, ih, 8, 6), at=(0, 0, 0.0016), color=(3.4, 3.2, 2.95), vcol=f, cull=False, crevice=0)
    nx, ny = 10, 7
    for i in range(1, nx):
        k.add('paint', plane(0.018, ih).rot(y=90), at=(-iw / 2 + iw * i / nx, 0, 0.0115), color='#15171a', cull=False)
        k.add('paint', plane(0.018, ih).rot(y=-90), at=(-iw / 2 + iw * i / nx, 0, 0.0115), color='#15171a', cull=False)
    for j in range(1, ny):
        k.add('paint', plane(iw, 0.018).rot(x=90), at=(0, -ih / 2 + ih * j / ny, 0.0115), color='#15171a', cull=False)
        k.add('paint', plane(iw, 0.018).rot(x=-90), at=(0, -ih / 2 + ih * j / ny, 0.0115), color='#15171a', cull=False)
    with k.frame(at=(0, 0, -0.0445), rot=(0, 180, 0)):
        for i in range(9):  # heat sink
            k.add('metal', box(W * 0.62, 0.004, 0.018), at=(0, -H * 0.30 + i * H * 0.075, 0.009), color='#4a4f55', grain='x')
        k.add('paint', box(0.20, 0.10, 0.034, 0.006, 2), at=(W * 0.0, H * 0.34, 0.017), color=col)
        k.add('glow', plane(0.060, 0.022), at=(-0.045, H * 0.35, 0.0346), color=(0.25, 1.1, 1.7), cull=False)
        text(k, '5600 K', 0.011, at=(-0.045, H * 0.35, 0.0350), color='#0c1418', seg=1)
        for i in range(2):
            k.add('plastic', cyl(0.012, 0.014, seg=16, axis='z', bevel=0.002), at=(0.022 + i * 0.036, H * 0.35, 0.041), color='#1d2024')


@_story('filmLight', budget=15000)
def film_light(k: Kit) -> None:
    """Studio lamps, aimed at +Z and down; the lens lights the bake. 0 = modern fresnel with barn doors on a chrome stand, sandbag
    · 1 = 1950s drum lamp on a rolling stand (`color` = lacquer) · 2 = LED panel with a honeycomb. `color` = a few parts."""
    w, h, d, v = k.w, k.h, k.d, k.v % 3
    col = k.accent('#e3a93a', '#2a8f88', '#ef5da0')
    k.gap = 0.26 * max(w, d)  # the tripod's third leg leaves one side of the box open
    R = min(w, d) / 2
    with k.frame(at=(0, k.y0, 0)):
        tilt = (17, 13, 20)[v]
        if v == 0:
            yh = h - 0.345
            drop = 0.235
            _light_stand(k, yh - drop - 0.02, R, '#c9ced4', '#4a4f55')
            with k.frame(at=(0, yh, 0)):
                _yoke(k, 0.375, drop, '#26292d', col)
                with k.frame(rot=(tilt, 0, 0)):
                    _head_fresnel(k, lin('#202327'), lin('#2b2f34'))
                    _barn_doors(k, 0.290, 0.094, lin('#1b1d20'))
        elif v == 1:
            yh = h - 0.262
            drop = 0.255
            _light_stand(k, yh - drop - 0.02, R, '#8f959b', '#3a3f46', False, True, 'metal')
            with k.frame(at=(0, yh, 0)):
                _yoke(k, 0.415, drop, '#3a3f46', '#1d2024')
                with k.frame(rot=(tilt, 0, 0)):
                    _head_vintage(k, col)
        else:
            H = 0.42
            yh = h - 0.245
            drop = H / 2 + 0.055
            _light_stand(k, yh - drop - 0.02, R, '#26292d', '#3a3f46', True, False, 'paint')
            W = min(0.62, w - 0.10)
            with k.frame(at=(0, yh, 0)):
                _yoke(k, W + 0.045, drop, '#26292d', col)
                with k.frame(rot=(tilt, 0, 0)):
                    _head_panel(k, col, W, H)
        # cable: from the head down the stand, tied twice, a lazy coil on the floor
        zc = -0.024
        yb = h - 0.36
        a = (30 + 240) * DEG
        pts = [(0.02, yh - 0.02, -0.19 if v < 2 else -0.09), (0.05, yh - 0.16, -0.20 if v < 2 else -0.14), (0.022, yh - drop - 0.16, zc - 0.006), (0.018, (yh - drop) * 0.62, zc), (0.020, 0.30, zc - 0.012), (0.01, 0.05, -0.075), (-0.05, 0.008, -0.16)]
        hw.cable(k, pts, 0.0048, C.rubber, per=7, seg=7)
        coil = []
        for i in range(34):
            t = i / 33
            q = t * TAU * 2.7 + 2.2
            r = 0.085 + 0.016 * math.sin(q * 0.7 + 1) + 0.010 * t
            coil.append((-0.05 + 0.0 + math.cos(q) * r - math.cos(2.2) * 0.085, 0.0055 + 0.0075 * t * 1.2 + 0.002 * math.sin(q * 1.3), -0.16 + math.sin(q) * r - math.sin(2.2) * 0.085))
        hw.cable(k, coil, 0.0048, C.rubber, per=2, seg=7)
        for y in ((yh - drop) * 0.80, (yh - drop) * 0.46):
            hw.cable_ties(k, (0.010, y, zc * 0.55), (0, 1, 0), 0.024, '#e65a3f' if v == 0 else C.black)


# ═════════════════════════════ scaffold ═════════════════════════════

def _coupler(k: Kit, at, axis, col='#aeb4ba', r=0.024) -> None:
    """Right-angle clamp where a horizontal tube (along `axis` = 'x' or 'z') meets a standard."""
    with k.frame(at=at, rot=(0, 0 if axis == 'x' else 90, 0)):
        k.add('metal', prism(rrect(r * 2.7, r * 2.3, r * 0.6, 2), 0.030, 0.003, 1).rot(x=90), color=col, crevice=0.7)
        k.add('metal', prism(rrect(r * 2.3, r * 2.5, r * 0.6, 2), 0.034, 0.003, 1).rot(y=90), at=(0.0, 0, r * 1.9), color=col, crevice=0.7)
        k.add('metal', cyl(0.0055, 0.045, seg=6, axis='z'), at=(r * 1.25, 0.010, r * 1.0), color='#8d7f5a')
        k.add('metal', prism([(0.010 * math.cos(i * 60 * DEG), 0.010 * math.sin(i * 60 * DEG)) for i in range(6)], 0.010), at=(r * 1.25, 0.010, r * 1.0 + 0.026), color='#8d7f5a')


def _plank(k: Kit, L, wd, at, seed) -> None:
    """Scaffold board: rough pine, galvanised end hoops, paint drips."""
    c = '#d8b98a'
    g = box(L, 0.036, wd, 0.004, 1)
    sg = 1 if seed % 2 else -1
    k.add('oak', g, at=at, color=grey(0.95).mul(1.0, 0.94, 0.86).shade(k.r(0.80, 1.05)), grain='x')
    for sx in (-1, 1):
        k.add('metal', box(0.030, 0.0388, wd + 0.003, 0.002, 1), at=(at[0] + sx * (L / 2 - 0.022), at[1], at[2]), color='#aeb4ba', grain='z')
        for z in (-0.3, 0.3):
            k.add('metal', disc(0.004, 6), at=(at[0] + sx * (L / 2 - 0.022), at[1] + 0.0196, at[2] + z * wd), color='#6d7278', cull=False, crevice=0, uv='box')


def _drips(k: Kit, x, y, z, cols, n=9, spread=0.35) -> None:
    for i in range(n):
        r = k.r(0.006, 0.026) * (1.6 if i == 0 else 1)
        o = [(math.cos(a) * r * k.r(0.75, 1.2), math.sin(a) * r * k.r(0.75, 1.2)) for a in np.linspace(0, TAU, 11)[:-1]]
        k.add('gloss', prism(o, 0.0008).rot(x=-90).drop('ny'), at=(x + k.r(-spread, spread), y + 0.0006, z + k.r(-0.09, 0.09)), color=k.choice(cols), cull=False, uv='box')


@_story('scaffold', budget=24000)
def scaffold(k: Kit) -> None:
    """Bays from the width, lifts from the height; access ladder inside. 0 = galvanised tube and couplers, timber boards · 1 = painted
    frame tower on castors, plywood decks (`color` = frames) · 2 = like 0 behind translucent
    sheeting, with a dust sheet over the rail (`color` = sheeting)."""
    w, h, d, v = k.w, k.h, k.d, k.v % 3
    col = k.accent('#e3a93a', '#e3a93a', '#2a8f88')
    r = 0.024
    zinc = '#c3c8cc'
    k.gap = 0.04
    with k.frame(at=(0, k.y0, 0)):
        nb = max(1, round(w / 2.3))
        guard = min(1.0, h * 0.34)
        decks = max(1, round((h - guard) / 2.0))
        dh = (h - guard - 0.01) / decks              # deck level spacing
        X = [-w / 2 + 0.05 + (w - 0.10) * i / nb for i in range(nb + 1)]
        Z = (-d / 2 + 0.05, d / 2 - 0.05)
        tube_ = lambda a, b, c=zinc, rr=r, slot='steel': k.add(slot, rod(a, b, rr, 14), color=c)
        ybase = 0.040 if v != 1 else 0.20
        ladder_bay = nb - 1
        if v != 1:
            for i, x in enumerate(X):
                for z in Z:
                    k.add('oak', box(0.098, 0.034, 0.098, 0.003, 1), at=(x, 0.017, z), color='#b89a72', grain='x')
                    k.add('metal', box(0.085, 0.005, 0.085), at=(x, 0.0365, z), color='#9aa0a6')
                    k.add('steel', cyl(r, h - ybase - 0.002 - (0.0 if (i + (z > 0)) % 2 else 0.06), seg=14, caps='top'), at=(x, ybase + (h - ybase - 0.002 - (0.0 if (i + (z > 0)) % 2 else 0.06)) / 2, z), color=zinc, grain='y')
                    if k.r() < 0.5:  # joint sleeve
                        k.add('metal', cyl(r + 0.005, 0.12, seg=14, bevel=0.002, bseg=1), at=(x, h * k.r(0.35, 0.6), z), color='#aeb4ba')
            for lv in range(decks + 1):
                yl = 0.24 if lv == 0 else dh * lv - 0.075
                for z in Z:  # ledgers outside the standards
                    zz = z + math.copysign(2 * r, z) * -1.0
                    tube_((-w / 2 + 0.006, yl, zz), (w / 2 - 0.006, yl, zz))
                    for x in X:
                        _coupler(k, (x, yl, z), 'x') if z < 0 else _coupler_flip(k, (x, yl, z))
                for x in X:
                    if lv:
                        tube_((x + (2 * r if x < 0.01 else -2 * r), yl + 2 * r, -d / 2 + 0.004), (x + (2 * r if x < 0.01 else -2 * r), yl + 2 * r, d / 2 - 0.004))
            # deck boards on transoms
            for lv in range(1, decks + 1):
                y = dh * lv - 0.075 + 3 * r + 0.018
                nbd = max(2, int((d - 0.12) / 0.225))
                wd = (d - 0.14) / nbd - 0.004
                hole = lv <= decks
                for b in range(nb):
                    x0, x1 = X[b] - 0.045, X[b + 1] + 0.045
                    for j in range(nbd):
                        z = -(d - 0.14) / 2 + (wd + 0.004) * (j + 0.5)
                        if b == ladder_bay and j == nbd - 1 and nbd > 2:
                            continue                 # opening for the ladder
                        _plank(k, (x1 - x0) * (1.0 if nb == 1 else 0.998), wd, ((x0 + x1) / 2 + k.r(-0.008, 0.008), y + k.r(0, 0.002), z), j + b)
                    for z in (Z[0] + r + 0.012,):  # toe board
                        k.add('oak', box(X[b + 1] - X[b] - 0.05, 0.14, 0.022, 0.003, 1), at=((X[b] + X[b + 1]) / 2, y + 0.018 + 0.072, z), color=grey(0.9).mul(1, 0.94, 0.86), grain='x')
                if lv == decks:
                    for f in (0.50, 0.97):  # guard rails
                        yy = dh * lv + (h - dh * lv) * f - 0.03
                        for z in Z:
                            zz = z - math.copysign(2 * r, z)
                            tube_((-w / 2 + 0.006, yy, zz), (w / 2 - 0.006, yy, zz))
                            for x in (X[0], X[-1]):
                                _coupler(k, (x, yy, z), 'x') if z < 0 else _coupler_flip(k, (x, yy, z))
                        for x in (X[0], X[-1]):
                            xx = x - math.copysign(2 * r, x)
                            tube_((xx, yy - 2 * r, -d / 2 + 0.03), (xx, yy - 2 * r, d / 2 - 0.03))
                    ytop = y + 0.018
            # façade brace
            for b in range(nb):
                lo_, hi_ = 0.30, dh - 0.12
                a_, b_ = (X[b] + 0.03, lo_), (X[b + 1] - 0.03, hi_)
                if b % 2:
                    a_, b_ = (a_[0], hi_), (b_[0], lo_)
                tube_((a_[0], a_[1], Z[0] + r * 2.2 + r * 2), (b_[0], b_[1], Z[0] + r * 2.2 + r * 2))
        else:
            # frame tower: welded H frames, castors, hook-on platforms
            for x in (X if nb < 3 else X):
                for z in Z:
                    with k.frame(at=(x, 0, z), rot=(0, 0 if z < 0 else 180, 0)):
                        for s_ in (-1, 1):
                            k.add('rubber', lathe([(0.050, -0.018), (0.070, -0.020), (0.075, -0.014), (0.075, 0.014), (0.070, 0.020), (0.050, 0.018)], 24, sharp=45).rot(z=90), at=(0, 0.075, 0.03), color='#4a4f55') if s_ > 0 else None
                            k.add('metal', box(0.005, 0.10, 0.05, 0.001, 1), at=(s_ * 0.026, 0.105, 0.018), color='#aeb4ba')
                        k.add('metal', cyl(0.052, 0.034, seg=20, axis='x', bevel=0.003), at=(0, 0.075, 0.03), color='#c9ced4')
                        k.add('metal', box(0.060, 0.008, 0.07, 0.002, 1), at=(0, 0.158, 0.012), color='#aeb4ba')
                        k.add('paint', box(0.050, 0.010, 0.050, 0.003, 1), at=(0, 0.172, 0.070), rot=(14, 0, 0), color='#e65a3f')
                    zz = z
                    k.add('metal', cyl(0.015, 0.10, seg=12, caps='none'), at=(x, 0.21, zz), color='#aeb4ba')
                    k.add('paint', cyl(r, h - 0.20 - 0.004, seg=14, caps='top'), at=(x, 0.20 + (h - 0.204) / 2, zz), color=col, grain='y')
                    k.add('plastic', cyl(r + 0.0005, 0.012, seg=14, bevel=0.003), at=(x, h - 0.006, zz), color='#1d2024')
                ys = np.arange(0.42, h - 0.12, 0.42)
                for j, y in enumerate(ys):  # rungs of the end frames
                    k.add('paint', rod((x, y, Z[0]), (x, y, Z[1]), 0.016, 12), color=col)
                    for z in Z:
                        s_ = -1 if z > 0 else 1
                        k.add('paint', torus(0.0175, 0.003, 12, 5).rot(x=90), at=(x, y, z + s_ * (r + 0.001)), color=col)
            for b in range(nb):
                x0, x1 = X[b], X[b + 1]
                for z in Z:
                    zz = z - math.copysign(r + 0.012, z)
                    for a_, b_ in (((x0, 0.45), (x1, dh - 0.20)), ((x0, dh - 0.20), (x1, 0.45))) if z < 0 else (((x0, 0.45), (x1, dh - 0.20)),):
                        k.add('metal', rod((a_[0], a_[1], zz + (0.02 if a_[1] > 1 else 0)), (b_[0], b_[1], zz + (0.02 if a_[1] > 1 else 0)), 0.0125, 10), color='#c3c8cc')
                        for q in (a_, b_):
                            k.add('plastic', box(0.05, 0.03, 0.03, 0.006, 1), at=(q[0], q[1], zz), color='#e65a3f')
                for lv in range(1, decks + 1):
                    y = dh * lv
                    pw = (d - 0.10 - 2 * r - 0.012)
                    L = x1 - x0 - 2 * r - 0.004
                    k.add('birch', box(L - 0.05, 0.012, pw - 0.05), at=((x0 + x1) / 2, y - 0.007, 0), color='#a8794c', grain='x', faces={s_: 'ply' for s_ in ('px', 'nx', 'pz', 'nz')})
                    # hatch
                    hx = (x0 + x1) / 2 + L * 0.24
                    k.add('birch', box(0.56, 0.006, pw * 0.72), at=(hx, y + 0.0025, 0), color='#94683f', grain='x')
                    k.add('metal', box(0.10, 0.006, 0.02, 0.002, 1), at=(hx + 0.20, y + 0.007, 0), color='#8d939a')
                    for z in (-1, 1):
                        k.add('metal', box(L, 0.070, 0.028, 0.003, 1), at=((x0 + x1) / 2, y - 0.030, z * (pw / 2 - 0.014)), color='#c9ced4', grain='x')
                        for sx in (-1, 1):
                            k.add('metal', prism([(-0.02, -0.03), (0.03, -0.03), (0.03, 0.03), (-0.012, 0.036), (-0.034, 0.022), (-0.034, 0.004), (-0.02, 0.0)], 0.012, 0.001, 1).scale(-sx, 1, 1), at=((x0 + x1) / 2 + sx * (L / 2 - 0.028), y - 0.030, z * (pw / 2 - 0.05)), color='#aeb4ba')
                    for sx in (-1, 1):
                        k.add('metal', box(0.028, 0.060, pw - 0.05, 0.003, 1), at=((x0 + x1) / 2 + sx * (L / 2 - 0.02), y - 0.034, 0), color='#c9ced4', grain='z')
                    if lv == decks:
                        for f in (0.48, 0.95):
                            yy = y + (h - y) * f - 0.03
                            for z in Z:
                                k.add('metal', rod((x0, yy, z - math.copysign(r + 0.010, z)), (x1, yy, z - math.copysign(r + 0.010, z)), 0.0145, 12), color='#c3c8cc')
                                for q in (x0, x1):
                                    k.add('plastic', box(0.05, 0.034, 0.034, 0.006, 1), at=(q, yy, z - math.copysign(r + 0.010, z)), color='#e65a3f')
                        for z in Z:
                            k.add('birch', box(x1 - x0 - 0.05, 0.13, 0.016, 0.001, 1), at=((x0 + x1) / 2, y + 0.068, z - math.copysign(r + 0.012, z)), color='#d8b98a', grain='x')
                        ytop = y + 0.001
        # ladder leaning up through the opening
        lx = X[ladder_bay] + (X[ladder_bay + 1] - X[ladder_bay]) * 0.5
        zl = Z[1] - 0.17 if v != 1 else 0.02
        a = _V(lx - 0.42, 0.012, zl)
        b = _V(lx + (0.30 if v != 1 else (X[ladder_bay + 1] - X[ladder_bay]) * 0.22), min(h - 0.12, dh + 0.55), zl)
        if v != 1:
            u = (b - a) / np.linalg.norm(b - a)
            L = float(np.linalg.norm(b - a))
            for s_ in (-1, 1):
                k.add('metal', bar(a + _V(0, 0, s_ * 0.115), b + _V(0, 0, s_ * 0.115), 0.022, 0.055, 0.004, up=(-u[1], u[0], 0)), color='#d0d4d8')
                k.add('rubber', box(0.07, 0.024, 0.034, 0.005, 1), at=a + _V(0, 0.0, s_ * 0.115), color='#1d2024')
            for i in range(int(L / 0.28)):
                p = a + u * (0.20 + i * 0.28)
                k.add('metal', cyl(0.0145, 0.21, seg=10, axis='z', caps='none'), at=p, color='#c3c8cc')
            k.add('fabric', tube([b - u * 0.30 + _V(0.03, 0, 0.115), b - u * 0.30 + _V(0.05, 0.02, 0.14), b - u * 0.30 + _V(-0.03, 0.02, 0.145), b - u * 0.30 + _V(-0.04, 0, 0.115)], 0.006, 6, 4, closed=True), color='#e65a3f')
        # what the painters left: buckets, roller, a tag, a drip or two
        bx = X[0] + 0.33
        paints = ('#e65a3f', '#2a8f88', '#efe9dd') if v != 2 else ('#ef5da0', '#2c50c9', '#efe9dd')
        _drips(k, bx + 0.12, ytop, 0.02, paints, 10)
        for i, (dx, dz, rr, hh) in enumerate(((0, -0.06, 0.092, 0.20), (0.21, 0.03, 0.070, 0.15), (0.03, 0.14, 0.055, 0.12))):
            with k.frame(at=(bx + dx, ytop, dz), rot=(0, 40 * i, 0)):
                k.add('metal', lathe([(0, 0.002), (rr * 0.98, 0.002), (rr, 0.006), (rr, hh - 0.006), (rr + 0.003, hh), (rr - 0.004, hh + 0.001), (rr - 0.008, hh - 0.006), (rr - 0.008, hh * 0.80)], 24, sharp=40), color='#c9ced4', uv='box')
                k.add('gloss', disc(rr - 0.007, 24), at=(0, hh * 0.82, 0), color=paints[i], cull=False, uv='box')
                k.add('paper', lathe([(rr + 0.0006, hh * 0.16), (rr + 0.0006, hh * 0.80)], 24), color=paints[i] if i != 2 else '#26364d', cull=False, uv='box')
                k.add('metal', tube([(-rr, hh * 0.86, 0), (-rr * 0.8, hh * 0.55, rr * 0.9), (0, hh * 0.36, rr * 1.12), (rr * 0.8, hh * 0.55, rr * 0.9), (rr, hh * 0.86, 0)], 0.0018, 5, 4), color='#8d939a')
        # inspection tag, cable-tied to a standard at eye level
        ty = min(1.45, h * 0.48)
        with k.frame(at=(X[0] + 0.012, ty, Z[1] + r + 0.002), rot=(0, 8, 3)):
            k.add('plastic', prism(rrect(0.085, 0.15, 0.008, 2), 0.0016), color='#e3a93a' if v != 1 else '#efe9dd', cull=False, uv='box')
            for j, (s_, sz) in enumerate((('SCAFFOLD', 0.0105), ('INCOMPLETE', 0.0105), ('LIKE THE', 0.0085), ('BRIEF', 0.0085), ('INSPECTED: NO', 0.0065))):
                text(k, s_, sz, at=(0, 0.048 - j * 0.022, 0.0011), color='#1d2024', seg=1, fit=0.072, weight=0.18)
            k.add('plastic', torus(0.012, 0.0016, 12, 5).rot(x=90), at=(0, 0.080, -0.004), color='#1d2024')
        if v == 2:
            # translucent sheeting on the back, laced to the tubes, pulled in by the draught; dust sheet over the rail
            y0, y1 = 0.30, h - 0.10
            nx, ny = 30 * nb, 16
            G = []
            for j in range(ny + 1):
                t = j / ny
                row = []
                for i in range(nx + 1):
                    u = i / nx * nb
                    x = X[0] + (X[-1] - X[0]) * i / nx
                    b = math.sin(u * math.pi) ** 2                          # free between the standards
                    bill = b * (0.30 + 0.70 * math.sin(t * math.pi * decks) ** 2)
                    edge = max(0.0, 1 - min(t, 1 - t) * 7)                    # scallops between the eyelets
                    tuckd = math.sin(u * 4 * math.pi) ** 2
                    f = 0.018 + 0.040 * bill + b ** 0.6 * (0.017 * math.sin(u * 23 + 2.6 * t + 1.3 * math.sin(t * 9)) + 0.010 * math.sin(u * 9 - t * 17) + 0.006 * math.sin(u * 47 + 5 * math.sin(t * 5))) + 0.006 * edge * tuckd
                    row.append((x, y0 + (y1 - y0) * t + (0.012 if t < 0.5 else -0.012) * edge * tuckd, -d / 2 + 0.014 + max(-0.008, min(0.090, f * min(1.0, b * 6 + 0.2)))))
                G.append(row)
            k.add('frost', sheet(np.array(G), 80, soft=True), color=col, cull=False, vcol=lambda p, n: np.clip(1.10 + 1.7 * n[:, 0] + 0.6 * n[:, 1] + 0.10 * _noise3(p, 9, 6, 2), 0.40, 2.2))  # light gathers on one side of every fold
            for y in (y0, y1):
                k.add('fabric', box(X[-1] - X[0], 0.022, 0.002), at=(0, y, -d / 2 + 0.012), color=col.shade(0.7), cull=False)
            for i in range(4 * nb + 1):
                for y in (y0, y1):
                    k.add('plastic', torus(0.012, 0.0022, 10, 5).rot(x=90), at=(X[0] + (X[-1] - X[0]) * i / (4 * nb), y, -d / 2 + 0.013), color='#efe9dd')
            # sheet folded over the front guard rail
            yr = dh * decks + (h - dh * decks) * 0.50 - 0.03
            zr = Z[1] - 2 * r
            G = []
            sx0, sw = X[0] + 0.20, min(1.05, (X[-1] - X[0]) * 0.52)
            prof = [(-0.46, 0.036), (-0.34, 0.034), (-0.20, 0.031), (-0.08, 0.029), (0.004, 0.0275), (0.020, 0.0205), (0.028, 0.006), (0.028, -0.008), (0.014, -0.0255), (-0.08, -0.030), (-0.20, -0.034), (-0.31, -0.036)]
            for j, (dy_, dz_) in enumerate(prof):
                row = []
                for i in range(27):
                    t = i / 26
                    hang = max(0.0, -dy_) * 2.2
                    fold = 0.042 * min(1.0, hang * 1.5) * math.sin(t * 17 + 0.9 * math.sin(t * 7)) ** 3 + 0.009 * hang * math.sin(t * 37 + 2 * dy_ * 9) + 0.003 * math.sin(t * 41)
                    row.append((sx0 + sw * t + 0.03 * hang * math.sin(j + t * 3), yr + (dy_ * (1 + 0.10 * math.sin(t * 5.1 + 1)) if dy_ < 0 else dy_ + 0.002), zr + (max(dz_, 0.030) if dz_ > 0 and dy_ < -0.1 else dz_) + (max(fold, -0.012) if dz_ > 0 else -max(fold, -0.012))))
                G.append(row)
            k.add('fabric', sheet(np.array(G), 80, soft=True).weld(1e-6).solidify(0.0024, 0).shade(70, True), color='#d9d2c3', cull=False)


def _coupler_flip(k: Kit, at) -> None:
    with k.frame(at=at, rot=(0, 180, 0)):
        _coupler(k, (0, 0, 0), 'x')


# ═════════════════════════════ more monitors and counters ═════════════════════════════
# The everyday ones live in tech.py and storage.py (variants 0‥19 are passed on to them); period pieces are 20 and up.

def _source_rev(mod) -> int:
    """Rebuild the passed-on variants when their own file changes."""
    with open(mod.__file__, 'rb') as f:
        return zlib.crc32(f.read()) & 0x7FFFFFFF


def _crt_text(k: Kit, lines, w, h, bulge, col, size) -> None:
    """Phosphor text on a bulged tube face: XY plane, middle at the origin, `bulge` = depth of the dome."""
    rx, ry = w / 2, h / 2
    for i, s_ in enumerate(lines):
        if not s_:
            continue
        g = lettering(s_, size, 0.15, 0.34, seg=1, align='left', split=0.6).move(-rx * 0.84, ry * 0.80 - i * size * 1.75, 0)
        g = g._like(np.stack([g.v[:, 0], g.v[:, 1], g.v[:, 2] + bulge * (1 - 0.5 * (g.v[:, 0] / rx) ** 2 - 0.5 * (g.v[:, 1] / ry) ** 2) + 0.0009], 1))
        k.add('glow', g, color=col, cull=False, crevice=0)


def _tube_face(w, h, bulge, n=9) -> Geo:
    xs, ys = np.linspace(-1, 1, n), np.linspace(-1, 1, n)
    return sheet(np.array([[(x * w / 2, y * h / 2, bulge * (1 - 0.5 * x * x - 0.5 * y * y)) for x in xs] for y in ys]), 80, soft=True)


def _monitor_terminal(k: Kit) -> None:
    """20: data terminal of 1983. It has been processing the same request ever since."""
    w, h, d = k.w, k.h, k.d
    col = k.accent('#cdbf9f')
    with k.frame(at=(0, k.y0, 0)):
        fb = min(0.055, h * 0.15)
        # swivel foot
        k.add('plastic', lathe([(0, 0.003), (0.11, 0.003), (0.125, 0.006), (0.125, 0.014), (0.085, 0.024), (0.050, fb * 0.7), (0.050, fb + 0.006)], 36, sharp=35).scale(min(1.0, w / 0.36), 1, min(1.0, d / 0.28)), at=(0, 0, -d * 0.03), color=col.shade(0.92), uv='box')
        H = h - fb
        cy = fb + H / 2
        zf = d / 2 - 0.004
        r = 0.016
        rings = []
        sh = min(0.13, d * 0.42)
        for z, fx, fy, rr, dy in ((zf, 1.0, 1.0, r, 0), (zf - 0.006, 1.0, 1.0, r, 0), (zf - sh, 1.0, 1.0, r, 0), (zf - sh - 0.006, 0.965, 0.955, r, 0.003), (-d / 2 + 0.045, 0.70, 0.66, 0.03, 0.012), (-d / 2 + 0.006, 0.64, 0.60, 0.03, 0.014), (-d / 2 + 0.002, 0.60, 0.56, 0.025, 0.014)):
            rings.append([(x, cy + y + dy * H / 0.3 * 0, z) for x, y in rrect((w - 0.002) * fx, (H - 0.002) * fy, rr, 3)])
        g = loft(rings[::-1], sharp=28)
        k.add('plastic', g.keep_faces(g.face_normals()[0][:, 2] < 0.95).bevel(0.0015, 1, 35), color=col, uv='box')
        # front: frame with the deep funnel round the tube
        ow, oh = w * 0.80, H * 0.68
        iw, ih = w * 0.70, H * 0.56
        oy = cy + H * 0.075
        k.add('plastic', prism(rrect(w - 0.004, H - 0.004, r - 0.002, 3), 0.006, 0.0015, 1, holes=[[(x, y + oy - cy) for x, y in rrect(ow, oh, 0.018, 3)]]).drop('nz'), at=(0, cy, zf + 0.001), color=col, uv='box')
        fun = [[(x, oy + y, z) for x, y in rrect(a, b, rr, 4)] for a, b, rr, z in ((ow + 0.001, oh + 0.001, 0.018, zf + 0.003), (iw + 0.006, ih + 0.006, 0.024, zf - 0.024), (iw, ih, 0.022, zf - 0.030))]
        fg = loft(fun, caps=False, sharp=40)
        c_ = fg.v[fg.lv].reshape(-1, 4, 3).mean(1) - _V(0, oy, zf)
        if (fg.face_normals()[0][:, :2] * c_[:, :2]).sum() > 0:
            fg = fg.flip()
        k.add('plastic', fg, color='#3a342b', uv='box', cull=False)
        with k.frame(at=(0, oy, zf - 0.034)):
            k.add('gloss', _tube_face(iw + 0.008, ih + 0.008, 0.017), color='#0b1812', uv='box', cull=False)
            lines = ('REQUEST RECEIVED', '14 MAR 1983', '', 'STATUS: PENDING', 'QUEUE:  1 OF 1', '', '→ WAIT? Y/Y')
            _crt_text(k, lines, iw, ih, 0.017, (0.30, 1.85, 0.62), ih / 15.5)
            k.add('glow', plane(ih / 24, ih / 15), at=(-iw * 0.42 + text_width(lines[-1], ih / 15.5, 0.15, 0.34) + ih / 22, ih * 0.40 - 6 * ih / 15.5 * 1.75, 0.0156), color=(0.30, 1.85, 0.62), cull=False, blink=(1.1, 0.0))
            k.decal('', iw * 0.94, ih * 0.94, at=(0, 0, 0.0185), label='screen')
        # chin: badge, knobs, lamp
        y = fb + (oy - oh / 2 - fb) * 0.52
        k.add('metal', prism(rrect(w * 0.27, 0.013, 0.002, 1), 0.0016, 0.0004, 1).drop('nz'), at=(-w * 0.28, y, zf + 0.0045), color='#8f8468', grain='x', uv='box')
        text(k, 'DATALITH 80', 0.0065, at=(-w * 0.28, y, zf + 0.0054), color='#1d1a15', fit=w * 0.24, seg=1)
        for i in range(2):
            k.add('plastic', cyl(0.0085, 0.012, seg=16, axis='z', bevel=0.0015), at=(w * 0.19 + i * 0.026, y, zf + 0.004), color='#3a342b')
            k.add('paint', plane(0.0012, 0.006), at=(w * 0.19 + i * 0.026, y + 0.0035, zf + 0.0102), color='#efe6cf', cull=False, crevice=0)
        k.add('glow', plane(0.006, 0.0035), at=(w * 0.19 + 0.052, y, zf + 0.0044), color=(2.4, 0.35, 0.08), cull=False)
        # vents on top, ribs on the flanks, a yellow note
        for i in range(7):
            k.add('plastic', plane(w * 0.60, 0.0042, axis='y'), at=(0, fb + H + 0.0002 - 0.001, zf - 0.030 - i * 0.0105), color='#1a1713', cull=False, crevice=0, uv='box')
        for sx in (-1, 1):
            for i in range(6):
                k.add('plastic', plane(0.0042, H * 0.5).rot(y=90 * sx), at=(sx * (w / 2 - 0.0008), cy, zf - 0.028 - i * 0.0125), color='#1a1713', cull=False, crevice=0, uv='box')
        with k.frame(at=(w * 0.445, cy + H * 0.30, zf + 0.0052), rot=(-3, 0, -7)):
            k.add('paper', plane(0.048, 0.048), at=(-0.006, 0, 0), color='#f2cf3c', cull=False)
            for i, t in enumerate(('DO NOT', 'TURN OFF', '(1991)')):
                text(k, t, 0.0062, at=(-0.006, 0.012 - i * 0.012, 0.0002), color='#26282b', seg=1)
        hw.cable(k, [(-w * 0.12, cy - H * 0.16, -d / 2 + 0.004), (-w * 0.13, fb + 0.02, -d / 2 - 0.004), (-w * 0.11, 0.006, -d / 2 + 0.006), (-w * 0.10, 0.004, -d / 2 + 0.002)], 0.0038, '#6b6354', per=5, seg=6)


def _monitor_helmet(k: Kit) -> None:
    """21: 1971, when the future was round."""
    w, h, d = k.w, k.h, k.d
    col = k.accent(*(['#e06a2b'] * 2))
    with k.frame(at=(0, k.y0, 0)):
        R = min(w, h * 0.86) / 2 - 0.001
        cy = h - R - 0.022
        zr = min(R, d / 2 / 0.93)
        k.add('gloss', lathe([(0, 0.0), (R * 0.62, 0.0), (R * 0.66, 0.006), (R * 0.60, 0.018), (R * 0.34, 0.040), (R * 0.26, 0.075), (R * 0.30, cy - R * 0.90)], 36, sharp=40).scale(1, 1, min(1.0, d / 2 / (R * 0.66))), color='#efe9dd', uv='box')
        a = np.linspace(-86, 57, 20)
        sc = zr / R
        pr = [(R * math.cos(q * DEG), R * math.sin(q * DEG)) for q in a]
        ro, zo = pr[-1]
        pr = [(0.0, -R)] + pr + [(ro - 0.004, zo + 0.004), (ro - 0.013, zo + 0.003), (ro - 0.017, zo - 0.004), (ro * 0.84, zo - 0.040)]
        k.add('gloss', lathe(pr, 44, sharp=50).rot(x=90).scale(1, 1, sc), at=(0, cy, -d / 2 + zr), color=col, uv='box')
        zc = -d / 2 + zr
        rt = ro * 0.84
        k.add('chrome', torus(ro - 0.0085, 0.0032, 44, 8).rot(x=90), at=(0, cy, zc + (zo + 0.0042) * sc), color='#c9ced4')
        k.add('plastic', prism(ellipse(2 * rt, 2 * rt, 36), 0.002).drop('nz'), at=(0, cy, zc + (zo - 0.040) * sc), color='#17181a', cull=False)
        with k.frame(at=(0, cy + 0.004, zc + (zo - 0.040) * sc + 0.0025)):
            sw, sh = rt * 1.50, rt * 1.16
            k.add('plastic', prism(rrect(sw + 0.014, sh + 0.014, 0.030, 5), 0.008, 0.002, 1), color='#26282b')
            k.add('gloss', _tube_face(sw * 0.985, sh * 0.985, 0.014), at=(0, 0, 0.0035), color='#1a0f07', uv='box', cull=False)
            with k.frame(at=(0, 0, 0.0035)):
                _crt_text(k, ('GOOD MORNING', 'IT IS STILL', '1971 HERE', '', 'PARCELS: SMALL', 'HOPES: LARGE'), sw * 0.94, sh * 0.94, 0.014, (2.1, 1.02, 0.18), sh / 13.5)
                k.decal('', sw * 0.88, sh * 0.88, at=(0, 0, 0.0152), label='screen')
            for i in range(3):
                k.add('chrome', cyl(0.0065, 0.009, seg=14, axis='z', bevel=0.0015), at=((i - 1) * 0.024, -sh / 2 - 0.020, 0.004), color='#c9ced4')
        # carrying handle and aerial stub
        P = catmull([(-R * 0.30, cy + R * 0.945, zc), (-R * 0.24, h - 0.004, zc), (R * 0.24, h - 0.004, zc), (R * 0.30, cy + R * 0.945, zc)], 6)
        k.add('chrome', sweep(rrect(0.014, 0.0045, 0.0015, 1), np.minimum(P, [9, h - 0.003, 9]), up=(0, 1, 0)), color='#c9ced4')


def _monitor_till(k: Kit) -> None:
    """22: point of sale: tablet on a walnut wedge, card reader, a receipt that lists feelings."""
    w, h, d = k.w, k.h, k.d
    col = k.accent(*(['#2a8f88'] * 3))
    with k.frame(at=(0, k.y0, 0)):
        tw = min(w * 0.74, 0.27)
        th = min(tw * 0.70, h * 0.80)
        px = -w / 2 + tw / 2 + 0.004
        a = 62.0
        base = 0.016
        # wedge
        dz = min(d - 0.03, 0.17)
        k.add('walnut', slab(tw * 0.72, base, dz, 0.012, 0.002, cseg=4), at=(px, base / 2 + 0.002, -0.004), grain='x')
        k.add('walnut', prism(round_poly([(-dz * 0.34, base), (dz * 0.26, base), (-dz * 0.02, th * 0.70), (-dz * 0.13, th * 0.70)], [0.01, 0.004, 0.006, 0.02], 4), tw * 0.42, 0.002, 1).rot(y=-90), at=(px, 0.002, -0.004), grain='y', uv='box')
        with k.frame(at=(px, base + th * 0.52, dz * 0.16), rot=(-(90 - a), 0, 0)):
            k.add('metal', prism(rrect(tw, th, 0.012, 4), 0.009, 0.002, 2), color='#c9ced4', uv='box')
            k.add('gloss', prism(rrect(tw - 0.004, th - 0.004, 0.010, 4), 0.0006).drop('nz'), at=(0, 0, 0.0048), color='#0a0b0c', uv='box', cull=False)
            k.decal('dash', tw - 0.022, th - 0.022, at=(0, 0, 0.0053), label='screen')
        # receipt printer with its curl
        bw = min(0.085, w - tw - 0.012)
        if bw > 0.05:
            bx = w / 2 - bw / 2 - 0.002
            k.add('plastic', box(bw, 0.075, 0.115, 0.010, 3), at=(bx, 0.0395, -d / 2 + 0.066), color='#26282b')
            k.add('plastic', plane(bw * 0.80, 0.004, axis='y'), at=(bx, 0.0774, -d / 2 + 0.085), color='#060606', cull=False)
            k.add('glow', plane(0.004, 0.004), at=(bx + bw * 0.34, 0.060, -d / 2 + 0.1238), color=(0.3, 2.2, 0.9), cull=False)
            P = catmull([(0, 0.075, 0), (0, 0.105, 0.004), (0, 0.128, 0.024), (0, 0.118, 0.052), (0, 0.082, 0.062), (0, 0.040, 0.060), (0, 0.012, 0.072), (0, 0.004, 0.094), (0, 0.010, 0.110)], 4)
            pw = bw * 0.70
            z0 = -d / 2 + 0.085
            lim = d / 2 - 0.004 - z0
            P[:, 2] = np.minimum(P[:, 2], lim)
            G = np.array([[(bx + x, q[1], z0 + q[2]) for x in (-pw / 2, 0, pw / 2)] for q in P])
            k.add('paper', sheet(G, 80, soft=True)._like(uv=None).solidify(0.0007, 0).shade(60, True), color='#f4f1e8', cull=False, uv='box')
            for i, t in enumerate(('1 COFFEE', '1 SIGH', '2 REFILLS', 'TOTAL: TOO', 'MUCH')):
                text(k, t, 0.0052, at=(bx, 0.076 - i * 0.0098, z0 + 0.0632), rot=(2, 0, 0), color='#26282b', seg=1, fit=pw * 0.86)
        # card reader on a coiled lead
        rx = px + tw * 0.30
        with k.frame(at=(rx, 0.012, d / 2 - 0.052), rot=(-78, -9, 0)):
            k.add('plastic', prism(rrect(0.050, 0.084, 0.008, 3), 0.015, 0.003, 2), color=col)
            k.add('glow', plane(0.036, 0.020), at=(0, 0.022, 0.0078), color=(0.35, 0.85, 0.80), cull=False)
            for i in range(9):
                k.add('rubber', box(0.0085, 0.0062, 0.002, 0.0015, 1), at=((i % 3 - 1) * 0.0125, 0.0 - (i // 3) * 0.0105, 0.0082), color='#efe9dd')


@_story('monitor', budget=6500, rev=_source_rev(_tech))
def monitor(k: Kit) -> None:
    """0‥19: see tech.py. 20 = beige data terminal, 1983 (`color` = case) · 21 = round space-age set (`color` = shell) · 22 = till
    with card reader and receipt (`color` = reader)."""
    if k.v < 20:
        _tech.monitor(k)
        return
    k.gap = 0.05
    (_monitor_terminal, _monitor_helmet, _monitor_till)[(k.v - 20) % 3](k)


def _tiles(k: Kit, w, h, pitch, col, seed=3, stagger=False, band=False, joint=0.0032) -> None:
    """Hand-made glazed tiles on the XY plane, middle at the origin, each with its own tilt and shade; the grout is the caller's."""
    nx, ny = max(1, round(w / pitch)), max(1, round(h / pitch))
    tw, th = w / nx, h / ny
    rng = np.random.default_rng(seed)
    v, f, shade = [], [], []
    a, b, e = tw / 2 - joint / 2, th / 2 - joint / 2, 0.0026
    for r in range(ny):
        for c in range(nx):
            x, y = -w / 2 + tw * (c + 0.5), -h / 2 + th * (r + 0.5)
            t1, t2 = rng.uniform(-0.0011, 0.0011, 2)
            o = len(v)
            v += [(x - a, y - b, 0.0), (x + a, y - b, 0.0), (x + a, y + b, 0.0), (x - a, y + b, 0.0), (x - a + e, y - b + e, 0.005 + t1), (x + a - e, y - b + e, 0.005 + t2), (x + a - e, y + b - e, 0.005 + t2 - t1), (x - a + e, y + b - e, 0.005 - t1)]
            f += [[o + 4, o + 5, o + 6, o + 7]] + [[o + i, o + (i + 1) % 4, o + 4 + (i + 1) % 4, o + 4 + i] for i in range(4)]
            shade += [rng.uniform(0.60, 1.25) * (1.55 if band and r == ny - 1 and c % 2 else 1)] * 5
    sh = np.repeat(np.array(shade), 4)
    k.add('gloss', Geo(v, f, sharp=40), color=col, uv='box', vcol=lambda p, n, sh=sh: sh)


def _back_side(k: Kit, w, y0, y1, z, slot, col) -> None:
    """Working side of a counter, facing −Z at depth z: open bays with a shelf, a drawer row and what collects there."""
    H = y1 - y0
    n = max(1, round(w / 0.8))
    bw = w / n
    dp = 0.24
    dr = 0.115 if H > 0.5 else 0.0
    with k.frame(at=(0, 0, z), rot=(0, 180, 0)):
        k.add(slot, box(w, 0.018, dp), at=(0, y0 + 0.009, -dp / 2), color=col, grain='x')
        k.add('plastic', plane(w, H), at=(0, y0 + H / 2, -dp), color='#191715', cull=False, uv='box')
        k.add(slot, box(w - 0.02, 0.018, dp - 0.02), at=(0, y0 + (H - dr) * 0.54, -dp / 2 - 0.006), color=col, grain='x')
        for i in range(n + 1):
            k.add(slot, box(0.018, H, dp, 0.001, 1), at=(-w / 2 + 0.009 + (w - 0.018) * i / n, y0 + H / 2, -dp / 2), color=col, grain='y')
        for i in range(n):
            x = -w / 2 + bw * (i + 0.5)
            if dr:
                k.add(slot, box(bw - 0.024, dr - 0.006, 0.018, 0.0014, 1), at=(x, y1 - dr / 2, -0.009), color=col, grain='x')
                with k.frame(at=(x, y1 - dr / 2, 0.0)):
                    hw.bar_handle(k, min(0.16, bw * 0.3), out=0.0075, r=0.0035, slot='brass', color='#c9b283')
            # paper, folders, a box
            for lv in range(2):
                yy = y0 + 0.018 if lv == 0 else y0 + (H - dr) * 0.54 + 0.009
                top = (y0 + (H - dr) * 0.54 - 0.012 if lv == 0 else y1 - dr) - yy - 0.02
                xx = x - bw / 2 + 0.03
                end = x + bw / 2 - 0.02
                last = -1
                while xx < end - 0.10 and top > 0.06:
                    q = k.ri(0, 5)
                    if q == last:
                        q = (q + 1) % 6
                    last = q
                    if q == 0 and xx < end - 0.23:  # a ream or two, banded
                        hh = min(top, k.r(0.03, 0.09))
                        with k.frame(at=(xx + 0.11, yy + hh / 2, -0.12), rot=(0, k.r(-5, 5), 0)):
                            k.add('paper', box(0.21, hh, 0.17), color=k.choice(('#efe9db', '#e6dcc2', '#dfe4e2')))
                            k.add('rubber', box(0.008, hh + 0.0012, 0.1712), at=(k.r(-0.06, 0.06), 0, 0), color=k.choice(('#b8362a', '#26364d', '#c98a3c')))
                        xx += 0.235
                    elif q == 1 and xx < end - 0.21:  # lidded box
                        hh = min(top, 0.15)
                        c = k.choice(('#d9c7a4', '#a9b8b4', '#cfa68e', '#8a9aa8'))
                        with k.frame(at=(xx + 0.10, yy, -0.12), rot=(0, k.r(-3, 3), 0)):
                            k.add('paper', box(0.190, hh - 0.004, 0.175, 0.001, 1), at=(0, hh / 2, 0), color=c)
                            k.add('paper', box(0.198, 0.040, 0.183, 0.0015, 1), at=(0, hh - 0.020, 0), color=lin(c).shade(0.86))
                            k.add('paper', plane(0.085, 0.036), at=(0, hh * 0.42, 0.0882), color='#f4f0e6', cull=False)
                            text(k, k.choice(('FORMS', 'MISC', 'KEYS', 'LOST', 'STAMPS', 'IOU')), 0.015, at=(0, hh * 0.42, 0.0884), color='#26282b', seg=1)
                        xx += 0.215
                    elif q in (2, 4) and xx < end - 0.14:  # ledgers, the last one leaning
                        m = k.ri(3, 5)
                        for j in range(m):
                            t_ = k.r(0.024, 0.036)
                            hh = min(top, k.r(0.17, 0.21))
                            if xx + t_ + (hh * 0.19 if j == m - 1 else 0) > end:
                                break
                            c = k.choice(('#5c1f22', '#26364d', '#2f4a3a', '#6b4a2a', '#8a7a5c'))
                            ln = -11 if j == m - 1 and hh < top - 0.01 else 0
                            xx += hh * math.sin(11 * DEG) if ln else 0
                            with k.frame(at=(xx + t_ / 2, yy + (t_ / 2 * math.sin(11 * DEG) if ln else 0), -0.105), rot=(0, 0, -ln)):
                                k.add('fabric', box(t_, hh, 0.15, 0.002, 1), at=(0, hh / 2, 0), color=c)
                                for y_ in (0.18, 0.80):
                                    k.add('brass', plane(t_ * 0.9, 0.003), at=(0, hh * y_, 0.0753), color='#c9b283', cull=False, crevice=0)
                                k.add('paper', plane(t_ * 0.74, 0.030), at=(0, hh * 0.58, 0.0753), color='#e8dfc9', cull=False)
                            xx += t_ + 0.0015
                        xx += 0.05
                    elif q == 3 and xx < end - 0.24 and top > 0.10:  # cash box
                        with k.frame(at=(xx + 0.115, yy, -0.11), rot=(0, k.r(-4, 4), 0)):
                            k.add('paint', box(0.21, 0.080, 0.155, 0.006, 2), at=(0, 0.040, 0), color='#3f5a52')
                            k.add('plastic', plane(0.2105, 0.0016), at=(0, 0.058, 0.0778), color='#0f1514', cull=False, crevice=0)
                            k.add('chrome', tube(fillet([(-0.035, 0.080, 0), (-0.035, 0.100, 0), (0.035, 0.100, 0), (0.035, 0.080, 0)], 0.008, 3), 0.0032, 7, smooth=0), color='#c9ced4')
                            with k.frame(at=(0, 0.044, 0.0776)):
                                hw.cam_lock(k, 0.007)
                        xx += 0.26
                    else:
                        xx += 0.10


def _counter_bank(k: Kit) -> None:
    """20: the bank counter: green marble, brass, and (when the box is tall enough) a grille with one window that opens."""
    w, h, d = k.w, k.h, k.d
    col = k.accent('#235a46')
    ch = h if h < 1.35 else 1.08
    zf = d / 2
    with k.frame(at=(0, k.y0, 0)):
        pl = 0.11 * min(1, ch / 0.9)
        k.add('marble', box(w - 0.02, pl, d - 0.03, 0.003, 1), at=(0, pl / 2, -0.004), color='#343136', grain='x')
        k.add('brass', box(w - 0.016, 0.010, d - 0.022), at=(0, pl + 0.005, -0.004), color='#cdb788', grain='x')
        t = 0.038
        y0, y1 = pl + 0.010, ch - t
        H = y1 - y0
        zb = -d / 2 + 0.034 + 0.242
        k.add('marble', box(w - 0.09, H, zf - 0.072 - zb), at=(0, y0 + H / 2, (zf - 0.072 + zb) / 2), color=col.shade(0.8), grain='x')
        n = max(1, round(w / 0.75))
        bw = (w - 0.10) / n
        for i in range(n):
            x = -(w - 0.10) / 2 + bw * (i + 0.5)
            with k.frame(at=(x, y0 + H / 2, zf - 0.072)):
                # framed slab: a raised field with a brass bead
                k.add('marble', prism(rrect(bw - 0.10, H - 0.09, 0.002, 1), 0.020, 0.006, 2).drop('nz'), at=(0, 0, 0.010), color=col, grain='y', uvo=(0.7 * i, 0.4))
                _veins(k, bw - 0.114, H - 0.104, 31, '#a9c7b3', at=(0, 0, 0.020), n=7, mirror=i % 2 == 1, band='#2f6b54')  # book-matched
                k.add('brass', sweep(rrect(0.006, 0.006, 0.001, 1), [(a, b, 0.003) for a, b in rrect(bw - 0.086, H - 0.076)], closed=True, up=(0, 0, 1)), color='#cdb788')
        for i in range(n + 1):  # fluted brass pilasters with cap and base
            x = -(w - 0.10) / 2 + bw * i
            x = max(-w / 2 + 0.043, min(w / 2 - 0.043, x))
            pts = [(-0.030, 0.0), (-0.030, 0.014)]
            for q in range(4):
                c = -0.021 + q * 0.014
                pts += [(c - 0.0052, 0.020), (c - 0.0026, 0.0168), (c + 0.0026, 0.0168), (c + 0.0052, 0.020)]
            pts += [(0.030, 0.014), (0.030, 0.0)]
            k.add('brass', prism([(a, b) for a, b in pts], H - 0.062).rot(x=90), at=(x, y0 + H / 2, zf - 0.066 - 0.0), color='#d9c69c', grain='y', uv='box')
            for yy in (y0 + 0.015, y1 - 0.015):
                k.add('brass', box(0.072, 0.030, 0.036, 0.004, 2), at=(x, yy, zf - 0.054), color='#cdb788', grain='x')
        # end cheeks
        for sx in (-1, 1):
            k.add('marble', box(0.034, H, d - 0.10, 0.002, 1), at=(sx * (w / 2 - 0.030), y0 + H / 2, -0.012), color=col, grain='y')
            _veins(k, d - 0.106, H - 0.006, 57, '#a9c7b3', band='#2f6b54', at=(sx * (w / 2 - 0.013), y0 + H / 2, -0.012), rot=(0, 90 * sx, 0), n=6, mirror=sx < 0)
        _back_side(k, w - 0.10, y0, y1, -d / 2 + 0.034, 'walnut', WHITE)
        nt = max(1, math.ceil(w / 2.6))
        for i in range(nt):
            sw = w / nt
            k.add('marble', slab(sw - (0.0009 if nt > 1 else 0), t, d, 0.004, 0.010, seg=3), at=(-w / 2 + sw * (i + 0.5), ch - t / 2, 0), color='#3f3c41', grain='x', uvo=(0.6 * i, 0.2))
        k.add('brass', box(w - 0.05, 0.010, 0.006), at=(0, ch - t - 0.006, zf - 0.030), color='#cdb788', grain='x')
        if h > 1.35:
            zg = -d * 0.06
            top = h - 0.13
            k.add('brass', box(w - 0.06, 0.018, 0.045, 0.003, 1), at=(0, ch + 0.009, zg), color='#cdb788', grain='x')
            nb = max(1, round(w / 1.1))
            gw = (w - 0.06) / nb
            for i in range(nb + 1):
                x = -(w - 0.06) / 2 + gw * i
                x = max(-w / 2 + 0.045, min(w / 2 - 0.045, x))
                k.add('brass', box(0.040, top - ch, 0.040, 0.003, 1), at=(x, (top + ch) / 2, zg), color='#d9c69c', grain='y')
                for yy in (ch + 0.035, top - 0.02):
                    k.add('brass', box(0.052, 0.022, 0.052, 0.004, 1), at=(x, yy, zg), color='#cdb788')
            yo = ch + min(0.34, (top - ch) * 0.52)
            for i in range(nb):
                x0, x1 = -(w - 0.06) / 2 + gw * i + 0.022, -(w - 0.06) / 2 + gw * (i + 1) - 0.022
                xc = (x0 + x1) / 2
                ow = min(0.40, (x1 - x0) * 0.46)
                # arched window with its frame
                A = [(-ow / 2, 0.0)] + arc_pts(0, yo - ch - ow * 0.18, ow / 2, 180, 0, 12)[0:] + [(ow / 2, 0.0)]
                A = [(px, py if py > 0.001 else 0.0) for px, py in A]
                P = [(xc + px, ch + 0.018 + py, zg) for px, py in A]
                k.add('brass', sweep(rrect(0.016, 0.020, 0.003, 1), P, up=(0, 0, 1)), color='#d9c69c')
                m = max(4, round((x1 - x0) / 0.072))
                for j in range(1, m):
                    x = x0 + (x1 - x0) * j / m
                    lo = ch + 0.018
                    if abs(x - xc) < ow / 2 + 0.006:
                        q = max(0.0, (ow / 2) ** 2 - (x - xc) ** 2)
                        lo = ch + 0.018 + (yo - ch - ow * 0.18) + math.sqrt(q)
                    if top - lo < 0.03:
                        continue
                    k.add('brass', cyl(0.0058, top - lo, seg=9, caps='none'), at=(x, (top + lo) / 2, zg), color=WHITE)
                    k.add('brass', lathe([(0.0058, -0.012), (0.011, -0.004), (0.011, 0.004), (0.0058, 0.012)], 9, sharp=50), at=(x, top - (top - ch) * 0.20, zg), color='#cdb788')
                k.add('brass', box(x1 - x0, 0.010, 0.014, 0.002, 1), at=(xc, top - (top - ch) * 0.20 - 0.022, zg), color='#cdb788', grain='x')
                # worn tray in the marble, a sign behind the bars
                k.add('metal', lathe([(0.0, -0.001), (0.055, -0.001), (0.075, 0.0012), (0.080, 0.0004)], 22, sharp=60).scale(1.35, 1, 0.8), at=(xc, ch + 0.0004, zg + 0.10), color='#b9a77c', cull=False, uv='box')
                closed = i != nb // 2
                with k.frame(at=(xc, ch + 0.018 + 0.070, zg - 0.020), rot=(-4, 0, 1.6 if closed else 0)):
                    if closed:
                        k.add('walnut', box(0.22, 0.10, 0.010, 0.002, 1), grain='x')
                        text(k, 'CLOSED', 0.026, at=(0, 0.014, 0.0052), slot='brass', color=WHITE, seg=2)
                        text(k, 'TRY SALES', 0.012, at=(0, -0.026, 0.0052), slot='brass', color=WHITE, seg=1)
            # entablature
            k.add('walnut', box(w - 0.030, 0.085, 0.075, 0.003, 1), at=(0, top + 0.0425, zg), grain='x')
            k.add('brass', box(w - 0.024, 0.008, 0.083), at=(0, top + 0.004, zg), color='#cdb788', grain='x')
            k.add('walnut', slab(w - 0.004, 0.030, 0.12, 0.003, 0.010), at=(0, h - 0.030, zg), grain='x')
            k.add('brass', box(w - 0.02, 0.012, 0.10, 0.002, 1), at=(0, h - 0.008, zg), color='#cdb788', grain='x')
            text(k, 'DEPOSITS   REGRETS   WITHDRAWALS OF SUPPORT', 0.044, at=(0, top + 0.046, zg + 0.0375), slot='brass', color=WHITE, seg=2, track=0.42, fit=w * 0.88, lift=0.0012, weight=0.18)


def _counter_tiled(k: Kit) -> None:
    """21: coffee bar: glazed tiles, thick oak top with a live-looking edge radius, brass foot rail."""
    w, h, d = k.w, k.h, k.d
    col = k.accent('#1f7f79', '#1f7f79')
    t = 0.046
    ov = min(0.13, d * 0.2)                           # the top oversails where people stand
    zf = d / 2 - ov
    with k.frame(at=(0, k.y0, 0)):
        kick = 0.095
        y1 = h - t
        k.add('paint', box(w - 0.05, kick, zf + d / 2 - 0.09), at=(0, kick / 2, (zf - 0.045 - d / 2 + 0.045) / 2), color='#17181a')
        k.add('stone', box(w - 0.016, y1 - kick, zf + d / 2 - 0.02 - 0.24, 0.002, 1), at=(0, (y1 + kick) / 2, zf - 0.0055 - (zf + d / 2 - 0.26) / 2), color='#c9c0ae', grain='x')
        with k.frame(at=(0, (y1 + kick) / 2, zf - 0.0055)):
            _tiles(k, w - 0.036, y1 - kick - 0.012, 0.10, col, 7, band=True)
        for sx in (-1, 1):
            with k.frame(at=(sx * (w / 2 - 0.0080), (y1 + kick) / 2, zf - 0.012 - (zf + d / 2 - 0.05) / 2), rot=(0, 90 * sx, 0)):
                k.add('stone', box(zf + d / 2 - 0.04, y1 - kick, 0.012), at=(0, 0, -0.006), color='#c9c0ae')
                _tiles(k, zf + d / 2 - 0.05, y1 - kick - 0.012, 0.10, col, 11 + sx, band=True)
        for sx in (-1, 1):  # brass corner strips
            k.add('brass', box(0.012, y1 - kick, 0.012, 0.0015, 1), at=(sx * (w / 2 - 0.009), (y1 + kick) / 2, zf - 0.006), color='#cdb788', grain='y')
        k.add('brass', box(w - 0.012, 0.012, 0.006), at=(0, kick + 0.004, zf - 0.002), color='#cdb788', grain='x')
        nt = max(1, math.ceil(w / 3.2))
        for i in range(nt):
            sw = w / nt
            for j in range(3):  # three staves glued up, slightly different boards
                dd = d / 3
                k.add('oak', box(sw - 0.0008, t, dd + 0.0002, 0.0 if j == 1 else 0.004, 2) if j == 1 else _bullnose(sw - 0.0008, t, dd + 0.0002, 1 if j == 2 else -1), at=(-w / 2 + sw * (i + 0.5), h - t / 2, -d / 2 + dd * (j + 0.5)), color=grey((0.95, 1.05, 0.90)[(i + j) % 3]), grain='x', uvo=(0.8 * i, 0.31 * j))
        # foot rail on cast brackets
        nb = max(2, math.ceil(w / 1.0) + 1)
        zr = d / 2 - 0.036
        k.add('brass', cyl(0.019, w - 0.05, seg=20, axis='x', caps='none'), at=(0, 0.17, zr), color=WHITE, grain='x')
        for sx in (-1, 1):
            k.add('brass', sphere(0.0245, 16, 10), at=(sx * (w / 2 - 0.0245), 0.17, zr), color='#d9c69c')
        for i in range(nb):
            x = -w / 2 + 0.12 + (w - 0.24) * i / (nb - 1)
            P = catmull([(x, 0.225, zf - 0.002), (x, 0.222, zf + 0.03), (x, 0.200, zr - 0.012), (x, 0.17, zr)], 5)
            k.add('brass', sweep(rrect(0.016, 0.012, 0.004, 2), P, up=(0, 1, 0)), color='#cdb788')
            k.add('brass', torus(0.0205, 0.005, 20, 7).rot(z=90), at=(x, 0.17, zr), color='#cdb788')
            k.add('brass', lathe([(0.030, 0), (0.030, 0.004), (0.022, 0.008), (0, 0.009)], 18, sharp=40).rot(x=90), at=(x, 0.226, zf + 0.0005), color='#cdb788', uv='box')
        _back_side(k, w - 0.036, kick, y1, -d / 2 + 0.022, 'birch', '#e6d2ac')


def _bullnose(w, t, d, sg) -> Geo:
    """Board with one fully rounded long edge on the ±Z side."""
    r = t * 0.42
    o = [(-sg * d / 2, -t / 2), (sg * (d / 2 - r), -t / 2)] + [(sg * (d / 2 - r + r * math.cos(a * DEG)), math.sin(a * DEG) * t / 2) for a in np.linspace(-72, 72, 7)] + [(sg * (d / 2 - r), t / 2), (-sg * d / 2, t / 2)]
    return prism(o, w).rot(y=-90).shade(40)


def _counter_civic(k: Kit) -> None:
    """22: municipal service counter: ribbed lacquer, linoleum top with a grooved aluminium edge, etched glass above when it is tall."""
    w, h, d = k.w, k.h, k.d
    col = k.accent('#86a08c', '#86a08c', '#86a08c')
    ch = h if h < 1.30 else 1.02
    with k.frame(at=(0, k.y0, 0)):
        kick, t = 0.10, 0.030
        y1 = ch - t
        zf = d / 2 - 0.022
        k.add('rubber', box(w - 0.02, kick, d - 0.09), at=(0, kick / 2, -0.01), color='#1f2422')
        for i in range(3):
            k.add('metal', box(w - 0.018, 0.004, 0.003), at=(0, 0.024 + i * 0.026, (d - 0.09) / 2 - 0.0095), color='#a9afb5', grain='x')
        k.add('paint', box(w - 0.008, y1 - kick, zf + d / 2 - 0.026 - 0.24, 0.006, 2), at=(0, (y1 + kick) / 2, zf - 0.012 - (zf + d / 2 - 0.266) / 2), color=col)
        with k.frame(at=(0, kick, 0)):
            _storage._fluted(k, w - 0.06, y1 - kick - 0.16, zf - 0.012, col, pitch=0.046, r=0.020)
        k.add('paint', box(w - 0.02, 0.150, 0.022, 0.004, 2), at=(0, y1 - 0.075, zf - 0.008), color='#efe7d2')
        for yy in (y1 - 0.152, y1 - 0.004):
            k.add('metal', box(w - 0.018, 0.008, 0.026, 0.002, 1), at=(0, yy, zf - 0.007), color='#c3c8cd', grain='x')
        for sx in (-1, 1):
            k.add('paint', box(0.030, y1 - kick, d - 0.05, 0.006, 2), at=(sx * (w / 2 - 0.015), (y1 + kick) / 2, -0.004), color=col.shade(0.94))
        n = max(1, round(w / 1.6))
        for i in range(n):
            x = -w / 2 + w / n * (i + 0.5)
            with k.frame(at=(x, y1 - 0.078, zf + 0.0035)):
                k.add('gloss', prism(rrect(0.34, 0.085, 0.006, 2), 0.004, 0.001, 1).drop('nz'), at=(0, 0, 0.002), color='#26364d', cull=False)
                text(k, ('COUNTER A', 'COUNTER C', 'COUNTER D')[i % 3], 0.026, at=(0, 0.014, 0.0042), color='#efe7d2', seg=2)
                text(k, ('PLEASE FORM A QUEUE OF ONE', 'COUNTER B IS UNDER REVIEW', 'FOR COUNTER B SEE COUNTER A')[i % 3], 0.0105, at=(0, -0.022, 0.0042), color='#efe7d2', seg=1, fit=0.31)
        k.decal('', 0.33, 0.0825, at=(0 if n == 1 else -w / 2 + w / n / 2, y1 - 0.078, zf + 0.0092), label='caption')
        # top: linoleum with a grooved edge band
        k.add('paint', box(w - 0.006, t - 0.004, d - 0.010), at=(0, ch - t / 2, 0), color='#7c5a48')
        k.add('leather', slab(w - 0.008, 0.004, d - 0.012, 0.012, 0.001), at=(0, ch - 0.0018, 0), color='#3d4642', grain='x')
        prof = [(-0.003, -t / 2), (0.003, -t / 2), (0.0042, -0.011), (0.0028, -0.0085), (0.0042, -0.006), (0.0028, -0.0035), (0.0042, 0.0), (0.0028, 0.0035), (0.0042, 0.006), (0.0028, 0.0085), (0.0042, 0.011), (0.003, t / 2 + 0.0004), (-0.003, t / 2 + 0.0004)]
        P = [(x, ch - t / 2, z) for x, z in rrect(w - 0.0085, d - 0.0085, 0.012, 3)]
        k.add('metal', sweep(prof, P, closed=True, up=(0, 1, 0), sharp=20), color='#c9ced4')
        _back_side(k, w - 0.064, kick, y1, -d / 2 + 0.024, 'oak', WHITE)
        if h > 1.30:
            zg = -d * 0.10
            nb = max(1, round(w / 1.2))
            gw = (w - 0.02) / nb
            for i in range(nb + 1):
                x = -(w - 0.02) / 2 + gw * i
                x = max(-w / 2 + 0.032, min(w / 2 - 0.032, x))
                k.add('metal', box(0.028, h - ch, 0.034, 0.004, 2), at=(x, (h + ch) / 2, zg), color='#c3c8cd', grain='y')
                k.add('metal', box(0.06, 0.012, 0.07, 0.003, 1), at=(x, ch + 0.006, zg), color='#aeb4ba')
            k.add('metal', box(w - 0.004, 0.034, 0.040, 0.005, 2), at=(0, h - 0.017, zg), color='#c3c8cd', grain='x')
            for i in range(nb):
                x0, x1 = -(w - 0.02) / 2 + gw * i + 0.012, -(w - 0.02) / 2 + gw * (i + 1) - 0.012
                gh = h - 0.034 - ch - 0.12
                g = prism(rrect(x1 - x0, gh, 0.002, 1), 0.006, holes=[[(px, py + (0.02 if gh > 0.4 else 0)) for px, py in ellipse(0.17, 0.17, 24)]] if gh > 0.30 else ())
                k.add('clear', g, at=((x0 + x1) / 2, ch + 0.12 + gh / 2, zg), color=(0.025, 0.035, 0.033), cull=False, uv='box')
                k.add('frost', plane(x1 - x0 - 0.01, min(0.16, gh * 0.3)), at=((x0 + x1) / 2, h - 0.034 - min(0.16, gh * 0.3) / 2 - 0.004, zg + 0.0036), color=(0.72, 0.80, 0.76), cull=False)
                if gh > 0.30:
                    k.add('metal', torus(0.0865, 0.005, 26, 6).rot(x=90), at=((x0 + x1) / 2, ch + 0.12 + gh / 2 + (0.02 if gh > 0.4 else 0), zg), color='#c9ced4')
                    text(k, 'SPEAK HERE. NOT THERE.', 0.012, at=((x0 + x1) / 2, ch + 0.12 + gh / 2 - 0.105, zg + 0.0032), color='#efe7d2', seg=1, fit=0.2)


@_story('counter', budget=17000, rev=_source_rev(_storage))
def counter(k: Kit) -> None:
    """0‥19: see storage.py. 20 = bank counter of green marble and brass, with a grille when h > 1.35 (`color` = marble) · 21 = coffee
    bar with glazed tiles, oak top and foot rail (`color` = glaze) · 22 = municipal counter, etched glass when h > 1.3
    (`color` = lacquer)."""
    if k.v < 20:
        _storage.counter(k)
        return
    (_counter_bank, _counter_tiled, _counter_civic)[(k.v - 20) % 3](k)
