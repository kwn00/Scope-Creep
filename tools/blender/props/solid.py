"""Free-form props: signed distance fields → low-poly meshes with exact normals, xatlas unwraps, painting
and bump mapping directly in 3D (no visible UV seams)."""
import cv2
import numpy as np

from common import metric, raster


# ───────────────────────────── distance fields ─────────────────────────────
def ell(P, c, r, R=None):
    p = P - np.asarray(c, float)
    if R is not None:
        p = p @ R
    r = np.asarray(r, float)
    k0 = np.linalg.norm(p / r, axis=-1); k1 = np.linalg.norm(p / (r * r), axis=-1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def cone_cap(P, a, b, ra, rb):
    """Round cone from a (radius ra) to b (radius rb)."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    pa, ba = P - a, b - a
    h = np.clip((pa @ ba) / (ba @ ba), 0, 1)
    return np.linalg.norm(pa - h[..., None] * ba, axis=-1) - (ra + (rb - ra) * h)


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def rot(axis, deg):
    a = np.radians(deg); c, s = np.cos(a), np.sin(a)
    return {'x': np.array([[1, 0, 0], [0, c, -s], [0, s, c]]), 'y': np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]), 'z': np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])}[axis]


def grad(f, P, e=2e-4):
    g = np.stack([f(P + d) - f(P - d) for d in np.eye(3) * e], -1)
    return g / np.maximum(1e-12, np.linalg.norm(g, axis=-1, keepdims=True))


# ───────────────────────────── meshes ─────────────────────────────
def polygonise(f, lo, hi, step, target, sym=None):
    """Marching cubes → collapse decimation (optionally symmetric in x) → snapped back to the surface."""
    from skimage.measure import marching_cubes
    ax = [np.arange(l, h + step, step) for l, h in zip(lo, hi)]
    G = np.stack(np.meshgrid(*ax, indexing='ij'), -1)
    v, t, _, _ = marching_cubes(f(G), 0.0, spacing=(step,) * 3)
    v = v + np.asarray(lo, float)
    v, t = decimate(v, t[:, ::-1], target, sym)
    for _ in range(4):
        v = v - grad(f, v) * f(v)[:, None]
    n = grad(f, v)
    a, b, c = v[t[:, 0]], v[t[:, 1]], v[t[:, 2]]
    if float((np.cross(b - a, c - a) * n[t[:, 0]]).sum()) < 0:
        t = t[:, ::-1]
    return v, t, n


def decimate(v, f, target, sym=None):
    import bpy
    from common import reset
    reset()
    me = bpy.data.meshes.new('d')
    me.from_pydata(v.tolist(), [], f.tolist()); me.update()
    o = bpy.data.objects.new('d', me); bpy.context.scene.collection.objects.link(o)
    s = o.modifiers.new('s', 'CORRECTIVE_SMOOTH'); s.iterations = 6; s.use_only_smooth = True
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = min(1.0, target / len(f))
    if sym:
        d.use_symmetry = True; d.symmetry_axis = sym
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    ev.calc_loop_triangles()
    vv = np.empty(len(ev.vertices) * 3, np.float32); ev.vertices.foreach_get('co', vv)
    ff = np.empty(len(ev.loop_triangles) * 3, np.int32); ev.loop_triangles.foreach_get('vertices', ff)
    return vv.reshape(-1, 3).astype(np.float64), ff.reshape(-1, 3).astype(np.int64)


def unwrap(parts, size, pad=6, weights=None):
    """xatlas charts for several (v, f, n) parts in one atlas → [(v, f, n, uv, source index)], texels per metre."""
    import xatlas
    at = xatlas.Atlas()
    big = 100.0                                          # xatlas drops faces below an absolute area: feed it centimetres
    for i, (v, f, n) in enumerate(parts):
        k = (weights or [1.0] * len(parts))[i]
        at.add_mesh((v * k * big).astype(np.float32), f.astype(np.uint32), n.astype(np.float32))
    co, po = xatlas.ChartOptions(), xatlas.PackOptions()
    co.max_cost = 5.0; co.normal_deviation_weight = 1.2; co.roundness_weight = 0.05; co.straightness_weight = 2.0; co.max_iterations = 3
    po.resolution = size; po.padding = pad; po.bilinear = True; po.bruteForce = False; po.texels_per_unit = 0
    at.generate(co, po)
    out = []
    W, H = at.width, at.height
    for i, (v, f, n) in enumerate(parts):
        m, idx, uv = at[i]
        e = uv[idx]; ar = np.abs((e[:, 1, 0] - e[:, 0, 0]) * (e[:, 2, 1] - e[:, 0, 1]) - (e[:, 2, 0] - e[:, 0, 0]) * (e[:, 1, 1] - e[:, 0, 1]))
        if (ar <= 0).any():
            raise SystemExit(f'unwrap: part {i} has {int((ar <= 0).sum())} faces without texels')
        out.append((v[m], idx.astype(np.int64), n[m], uv * np.array([W, H]) / max(W, H), m))
    dens = at.texels_per_unit * big * size / max(W, H)
    print(f'xatlas: {at.chart_count} charts, {W}×{H}, {dens:.0f} px/m, utilisation {at.utilization:.2f}')
    return out, dens


# ───────────────────────────── painting ─────────────────────────────
def field_normals(m, r, h, size, e=0.00012):
    """Tangent-space normals of a height field h(P, N) (metres) given in 3D."""
    P, N = r['pos'].astype(np.float64), r['nrm'].astype(np.float64)
    ax = np.where(np.abs(N[..., 1:2]) < 0.9, np.array([0, 1.0, 0]), np.array([1.0, 0, 0]))
    u = np.cross(ax, N); u /= np.linalg.norm(u, axis=-1, keepdims=True)
    v = np.cross(N, u)
    gu = (h(P + u * e, N) - h(P - u * e, N)) / (2 * e)
    gv = (h(P + v * e, N) - h(P - v * e, N)) / (2 * e)
    g = gu[..., None] * u + gv[..., None] * v
    q = N - g; q /= np.linalg.norm(q, axis=-1, keepdims=True)
    return to_tangent(m, r, q, size)


def to_tangent(m, r, q, size):
    N = r['nrm']
    du, dv = metric(m, size)
    out = []
    for d in (du, dv):
        t = d[r['tri']]
        t = t - (t * N).sum(-1, keepdims=True) * N
        t = t / np.maximum(1e-12, np.linalg.norm(t, axis=-1, keepdims=True))
        out.append((q * t).sum(-1))
    out.append((q * N).sum(-1))
    n = np.stack(out, -1).astype(np.float32)
    return n / np.maximum(1e-9, np.linalg.norm(n, axis=-1, keepdims=True))


def patch(f, c, d, up, a, b, rings=5, seg=28, lift=0.0003, bulge=0.0):
    """Oval sticker (half axes a × b) laid on the surface f around the point where the ray c + t·d meets it."""
    d = np.asarray(d, float); d /= np.linalg.norm(d)
    s = np.cross(up, d); s /= np.linalg.norm(s); u = np.cross(d, s)
    pts, rad = [np.zeros(2)], [0.0]
    for k in range(1, rings + 1):
        for t in np.linspace(0, 2 * np.pi, seg, endpoint=False):
            pts.append(np.array([np.cos(t) * a, np.sin(t) * b]) * k / rings); rad.append(k / rings)
    pts = np.array(pts); rad = np.array(rad)
    P = np.asarray(c, float) + pts[:, :1] * s + pts[:, 1:] * u + d * 0.03
    for _ in range(40):
        P = P - d * (f(P) * 0.9)[:, None]
    n = grad(f, P)
    P = P + n * (lift * np.minimum(1, (1 - rad) * rings * 2 + 0.12) + bulge * (1 - rad ** 2))[:, None]
    F = [[0, 1 + i, 1 + (i + 1) % seg] for i in range(seg)]
    for k in range(rings - 1):
        for i in range(seg):
            p, q = 1 + k * seg + i, 1 + k * seg + (i + 1) % seg
            F += [[p, p + seg, q + seg], [p, q + seg, q]]
    F = np.array(F)
    aa, bb, cc = P[F[:, 0]], P[F[:, 1]], P[F[:, 2]]
    if float((np.cross(bb - aa, cc - aa) * n[F[:, 0]]).sum()) < 0:
        F = F[:, ::-1]
    return P, F, n, pts / [a, b]


def up2(a, size):
    return cv2.resize(a, (size, size), interpolation=cv2.INTER_CUBIC)
