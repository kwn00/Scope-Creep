"""Modelling helpers on top of common.Mesh: glyph outlines, engraving, lathes, strips and tubes."""
import math

import numpy as np

from common import cdt_panel, font_path, grid_faces, in_poly

TAU = math.pi * 2


# ───────────────────────────── glyphs ─────────────────────────────
def glyph_loops(s, size, font='Inter-Black', seg=7, tracking=0.0):
    """Closed outlines of a string, centred on the cap height: list of (N, 2) arrays, size = em in metres."""
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    from fontTools.ttLib import TTFont
    f = TTFont(font_path(font))
    gs, cmap, upm = f.getGlyphSet(), f.getBestCmap(), f['head'].unitsPerEm
    k = size / upm
    cap = f['OS/2'].sCapHeight * k
    loops = []
    x = 0.0
    for ch in s:
        g = gs[cmap[ord(ch)]]
        pen = DecomposingRecordingPen(gs)
        g.draw(pen)
        cur, start = None, None
        pts = []
        for op, a in pen.value:
            if op == 'moveTo':
                pts = [a[0]]; cur = a[0]
            elif op == 'lineTo':
                pts.append(a[0]); cur = a[0]
            elif op in ('curveTo', 'qCurveTo'):
                if op == 'qCurveTo':
                    c = [cur] + list(a)
                    for i in range(1, len(c) - 1):
                        p0 = c[i - 1] if i == 1 else ((c[i - 1][0] + c[i][0]) / 2, (c[i - 1][1] + c[i][1]) / 2)
                        p2 = c[-1] if i == len(c) - 2 else ((c[i][0] + c[i + 1][0]) / 2, (c[i][1] + c[i + 1][1]) / 2)
                        for t in np.linspace(0, 1, seg + 1)[1:]:
                            pts.append(tuple((1 - t) ** 2 * np.array(p0) + 2 * t * (1 - t) * np.array(c[i]) + t * t * np.array(p2)))
                else:
                    p0, p1, p2, p3 = (np.array(q, float) for q in (cur, *a))
                    for t in np.linspace(0, 1, seg + 1)[1:]:
                        pts.append(tuple((1 - t) ** 3 * p0 + 3 * t * (1 - t) ** 2 * p1 + 3 * t * t * (1 - t) * p2 + t ** 3 * p3))
                cur = a[-1]
            elif op in ('closePath', 'endPath') and len(pts) > 2:
                p = np.array(pts, float)
                if np.allclose(p[0], p[-1]):
                    p = p[:-1]
                q = np.roll(p, -1, 0)
                p = p[np.linalg.norm(q - p, axis=1) > 1e-3]
                loops.append(p * k + [x, 0])
        x += (g.width * k) + tracking * size
    w = x - tracking * size
    return [p - [w / 2, cap / 2] for p in loops]


def area2(p):
    q = np.roll(p, -1, 0)
    return float((p[:, 0] * q[:, 1] - q[:, 0] * p[:, 1]).sum())


def nest(loops):
    """[(outer, [holes])] with outer loops counter-clockwise and holes clockwise."""
    outer, holes = [], []
    for i, p in enumerate(loops):
        d = sum(bool(in_poly(p[:1], q)[0]) for j, q in enumerate(loops) if j != i)
        (outer if d % 2 == 0 else holes).append(p)
    out = [(p if area2(p) > 0 else p[::-1], []) for p in outer]
    for h in holes:
        for o, hs in out:
            if in_poly(h[:1], o)[0]:
                hs.append(h if area2(h) < 0 else h[::-1])
                break
    return out


def inset(p, d):
    """Move a loop to its left by d (miter joints, clamped): shrinks CCW outlines, grows CW holes."""
    a, b = np.roll(p, 1, 0), np.roll(p, -1, 0)
    e1 = p - a; e2 = b - p
    e1 /= np.linalg.norm(e1, axis=1, keepdims=True); e2 /= np.linalg.norm(e2, axis=1, keepdims=True)
    n1 = np.stack([-e1[:, 1], e1[:, 0]], 1); n2 = np.stack([-e2[:, 1], e2[:, 0]], 1)
    m = n1 + n2
    m /= np.maximum(1e-9, np.linalg.norm(m, axis=1, keepdims=True))
    c = np.maximum(0.45, (m * n1).sum(1))[:, None]
    return p + m * d / c


def runs(p, sharp=28.0):
    """Split a closed loop at corners sharper than `sharp` degrees → list of index runs (each closed on the next)."""
    a, b = np.roll(p, 1, 0), np.roll(p, -1, 0)
    e1 = p - a; e2 = b - p
    cs = (e1 * e2).sum(1) / (np.linalg.norm(e1, axis=1) * np.linalg.norm(e2, axis=1) + 1e-20)
    k = np.where(cs < math.cos(math.radians(sharp)))[0]
    n = len(p)
    if len(k) == 0:
        return [np.arange(n + 1) % n]
    return [np.arange(k[i], (k[(i + 1) % len(k)] - k[i] - 1) % n + k[i] + 2) % n for i in range(len(k))]


def engrave(m, shapes, rings, pos, isl, group, **kw):
    """Walls and floor of engraved shapes. `rings`: [(inset, depth), …], first (0, 0); pos(x, y, depth) → 3D."""
    for si, (o, hs) in enumerate(shapes):
        for li, loop in enumerate([o] + hs):
            lv = [inset(loop, d) if d else loop for d, _ in rings]
            for ri, r in enumerate(runs(loop)):
                P = np.concatenate([pos(l[r][:, 0], l[r][:, 1], np.full(len(r), z)) for l, (_, z) in zip(lv, rings)])
                L = np.concatenate([l[r] for l in lv])
                n = len(r)
                # the wall must look to the left of the loop (into the opening): test the first quad of the
                # steepest ring only, a curved run turns too far for one average direction
                e = lv[0][r[1]] - lv[0][r[0]]
                left = np.array([-e[1], e[0]]) / np.linalg.norm(e) * 1e-3
                q0 = pos(*(np.array([v]) for v in (*lv[0][r[0]], 0.0)))[0]
                q1 = pos(*(np.array([v]) for v in (*(lv[0][r[0]] + left), 0.0)))[0]
                j = int(np.argmax(np.diff([z for _, z in rings])))
                c = np.cross(P[j * n + 1] - P[j * n], P[(j + 1) * n + 1] - P[j * n])
                m.add(P, grid_faces(len(rings), n), isl.uv(L[:, 0], L[:, 1]), group=f'{group}-w{si}.{li}.{ri}', flip=float(c @ (q1 - q0)) < 0, **kw)
        d, z = rings[-1]
        v, f = cdt_panel(inset(o, d), [inset(h, d) for h in hs], [])
        P = pos(v[:, 0], v[:, 1], np.full(len(v), z))
        up = pos(v[:1, 0], v[:1, 1], np.zeros(1))[0] - P[0]
        m.add(P, f, isl.uv(v[:, 0], v[:, 1]), group=f'{group}-f{si}', out=up, **kw)


# ───────────────────────────── surfaces ─────────────────────────────
def lathe(m, prof, seg, isl, uvf, group, a0=0.0, a1=TAU, mat='body', out=None, ink=None, flip=None, closed_n=True, **kw):
    """Revolve (r, y) points around Y. uvf(t, s) → island coords, t = angle 0‥1, s = arc length along the profile."""
    prof = np.asarray(prof, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(prof, axis=0), axis=1))])
    t = np.linspace(0, 1, seg + 1)
    a = a0 + (a1 - a0) * t
    T, Sg = np.meshgrid(t, s)
    R = prof[:, 0][:, None]; Y = prof[:, 1][:, None]
    P = np.stack([R * np.sin(a)[None], np.broadcast_to(Y, T.shape), R * np.cos(a)[None]], -1)
    if a1 - a0 > TAU - 1e-9:
        P[:, -1] = P[:, 0]
    ux, uy = uvf(T, Sg)
    uv = isl.uv(ux, uy).reshape(-1, 2)
    kwargs = dict(group=group, mat=mat, **kw)
    if ink is not None:
        kwargs['ink'] = ink(T, Sg).reshape(-1, 2)
    f = grid_faces(len(prof), seg + 1)
    if out is not None:
        kwargs['out'] = out
    if flip is not None:
        kwargs['flip'] = flip
    return m.add(P.reshape(-1, 3), f, uv, **kwargs), s[-1]


def profile(pts, r=0.0, seg=4):
    """Polyline with rounded corners: pts = [(x, y[, r])]."""
    pts = [tuple(p) + ((r,) if len(p) == 2 else ()) for p in pts]
    out = [np.array(pts[0][:2], float)]
    for i in range(1, len(pts) - 1):
        a, b, c = (np.array(pts[j][:2], float) for j in (i - 1, i, i + 1))
        rr = pts[i][2]
        u, v = a - b, c - b
        lu, lv = np.linalg.norm(u), np.linalg.norm(v)
        u /= lu; v /= lv
        ang = math.acos(np.clip(u @ v, -1, 1))
        if rr <= 0 or ang > math.pi - 1e-3:
            out.append(b)
            continue
        d = min(rr / math.tan(ang / 2), lu * 0.499, lv * 0.499)
        p0, p1 = b + u * d, b + v * d
        rr = d * math.tan(ang / 2)
        ctr = b + (u + v) / np.linalg.norm(u + v) * (rr / math.sin(ang / 2))
        v0, v1 = p0 - ctr, p1 - ctr
        tot = math.acos(np.clip(v0 @ v1 / (np.linalg.norm(v0) * np.linalg.norm(v1)), -1, 1))
        n = max(1, int(math.ceil(seg * tot / (math.pi / 2))))
        for t in np.linspace(0, 1, n + 1):
            out.append(ctr + (math.sin((1 - t) * tot) * v0 + math.sin(t * tot) * v1) / math.sin(tot))
    out.append(np.array(pts[-1][:2], float))
    q = np.array(out)
    keep = np.concatenate([[True], np.linalg.norm(np.diff(q, axis=0), axis=1) > 1e-7])
    return q[keep]


def spline(pts, n):
    """Centripetal-ish Catmull–Rom through 3D points, resampled to n points of equal arc length."""
    p = np.asarray(pts, float)
    q = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])
    out = []
    for i in range(1, len(q) - 2):
        t = np.linspace(0, 1, 24, endpoint=False)[:, None]
        a, b, c, d = q[i - 1], q[i], q[i + 1], q[i + 2]
        out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    out = np.concatenate(out + [p[-1:]])
    return resample(out, n)


def resample(p, n):
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    t = np.linspace(0, s[-1], n)
    return np.stack([np.interp(t, s, p[:, k]) for k in range(p.shape[1])], -1)


def tangents(p):
    t = np.gradient(p, axis=0)
    return t / np.maximum(1e-12, np.linalg.norm(t, axis=1, keepdims=True))


def strip(m, path, side, width, thick, isl, group, u0=0.0, mat='body', cuts=4, crown=0.0, both=True, edge_uv=None, ends=True):
    """Flat band along `path` (N×3) with width direction `side` (3 or N×3): top (left of the path × side),
    underside and rounded edges. Island coords: x along the path (starting at u0, wrapped into the island by
    reflection), y across."""
    path = np.asarray(path, float); n = len(path)
    t = tangents(path)
    side = np.broadcast_to(np.asarray(side, float), path.shape)
    w = np.broadcast_to(np.asarray(width, float), (n,))[:, None]
    nrm = np.cross(side, t); nrm /= np.maximum(1e-12, np.linalg.norm(nrm, axis=1, keepdims=True))
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]) + u0
    L = isl.w
    ux = np.abs(((s + L / 2) % (2 * L)) - L) - L / 2 if s[-1] > L / 2 or s[0] < -L / 2 else s
    ys = np.linspace(-0.5, 0.5, cuts + 1)
    prof = [(y, 0.5 * thick + crown * (1 - (2 * y) ** 2)) for y in ys]
    P = np.stack([path + side * (w * y) + nrm * h for y, h in prof])
    f = grid_faces(len(prof), n)
    X, Y = np.meshgrid(ux, ys * isl.h * 0.98)
    ctr = nrm.mean(0)
    m.add(P.reshape(-1, 3), f, isl.uv(X, Y).reshape(-1, 2), group=group, mat=mat, flip=_strip_flip(P, f, nrm, n))
    if both:
        Q = np.stack([path + side * (w * y) + nrm * (h - thick) for y, h in prof])
        m.add(Q.reshape(-1, 3), f, isl.uv(X, Y).reshape(-1, 2), group=group + 'b', mat=mat, flip=not _strip_flip(Q, f, nrm, n))
        for sg, y in ((-1, 0), (1, -1)):
            E = np.stack([P[y], Q[y]])
            ex, ey = np.meshgrid(ux, [sg * isl.h * 0.49, sg * isl.h * 0.47])
            m.add(E.reshape(-1, 3), grid_faces(2, n), isl.uv(ex, ey).reshape(-1, 2), group=f'{group}e{sg}', mat=mat,
                  flip=_edge_flip(E, side * sg))
        if ends:
            for i, sg in ((0, -1), (n - 1, 1)):
                E = np.stack([P[:, i], Q[:, i]])
                ex, ey = np.meshgrid(ys * isl.h * 0.98, [0, 0.0005])
                m.add(E.reshape(-1, 3), grid_faces(2, len(prof)), isl.uv(ey * 0 + ux[i], ex).reshape(-1, 2), group=f'{group}c{sg}', mat=mat, out=t[i] * sg)
    return s[-1]


def _strip_flip(P, f, nrm, n):
    v = P.reshape(-1, 3)
    c = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    return float((c * nrm[f[:, 0] % n]).sum()) < 0


def _edge_flip(E, d):
    v = E.reshape(-1, 3); n = E.shape[1]
    f = grid_faces(2, n)
    c = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    return float((c * d[f[:, 0] % n]).sum()) < 0


def frames(path, ref):
    """Side / up vectors along a path that stay close to `ref` (3 or N×3)."""
    t = tangents(path)
    ref = np.broadcast_to(np.asarray(ref, float), path.shape)
    s = ref - (ref * t).sum(1, keepdims=True) * t
    s /= np.maximum(1e-12, np.linalg.norm(s, axis=1, keepdims=True))
    return t, s, np.cross(t, s)


def tube(m, path, ref, ra, rb, isl, uvf, group, seg=16, mat='body', power=2.0, caps=False, **kw):
    """Super-elliptic tube: ra along `ref`, rb across. uvf(t 0‥1 around, s arc length) → island coords."""
    path = np.asarray(path, float); n = len(path)
    t, s, u = frames(path, ref)
    ra = np.broadcast_to(np.asarray(ra, float), (n,))[:, None, None]; rb = np.broadcast_to(np.asarray(rb, float), (n,))[:, None, None]
    a = np.linspace(0, TAU, seg + 1)
    c, d = np.cos(a), np.sin(a)
    e = 2.0 / power
    c = np.sign(c) * np.abs(c) ** e; d = np.sign(d) * np.abs(d) ** e
    P = path[:, None] + ra * c[None, :, None] * s[:, None] + rb * d[None, :, None] * u[:, None]
    P[:, -1] = P[:, 0]
    sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    T, S = np.meshgrid(a / TAU, sl)
    ux, uy = uvf(T, S)
    f = grid_faces(n, seg + 1)
    v = P.reshape(-1, 3)
    cr = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    ctr = path[f[:, 0] // (seg + 1)]
    flip = float((cr * ((v[f[:, 0]] + v[f[:, 1]] + v[f[:, 2]]) / 3 - ctr)).sum()) < 0
    m.add(v, f, isl.uv(ux, uy).reshape(-1, 2), group=group, mat=mat, flip=flip, **kw)
    if caps:
        for i, sg in ((0, -1), (n - 1, 1)):
            ring = P[i, :-1]
            V = np.concatenate([ring, ring.mean(0, keepdims=True)])
            k = len(ring)
            F = np.array([[j, (j + 1) % k, k] for j in range(k)])
            m.add(V, F, isl.uv(np.full(k + 1, ux[i, 0]), np.full(k + 1, uy[i, 0])), group=f'{group}cap{i}', mat=mat, out=t[i] * sg, **kw)
    return P


def disc(m, c, r, axis, isl, uvc, group, seg=32, r0=0.0, mat='body', uvr=None, **kw):
    """Flat disc or ring facing `axis`. uvc = island centre (x, y); uvr = radius in island metres."""
    axis = np.asarray(axis, float); axis = axis / np.linalg.norm(axis)
    h = np.array([1.0, 0, 0]) if abs(axis[0]) < 0.9 else np.array([0, 1.0, 0])
    u = np.cross(h, axis); u /= np.linalg.norm(u)
    v = np.cross(axis, u)
    a = np.linspace(0, TAU, seg + 1)
    rr = np.array([r0, r])
    R, A = np.meshgrid(rr, a)
    P = np.asarray(c, float) + (R * np.cos(A))[..., None] * u + (R * np.sin(A))[..., None] * v
    k = (uvr or r) / r
    m.add(P.reshape(-1, 3), grid_faces(len(a), 2), isl.uv(uvc[0] + R * np.cos(A) * k, uvc[1] + R * np.sin(A) * k).reshape(-1, 2), group=group, mat=mat, out=axis, **kw)
