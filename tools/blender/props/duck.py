"""Rubber duck: one-piece moulded vinyl body with a parting line, sprayed bill, pad-printed eyes, whistle plug.
Collider: ball of radius 0.1 (stands on y = −0.1)."""
import numpy as np
from common import *  # noqa: F403
from solid import cone_cap, ell, field_normals, patch, polygonise, rot, smax, smin, unwrap

HEAD, HR = np.array([0, 0.0395, 0.0085]), 0.0605


def wing_local(P):
    """Coordinates in the (right-hand) wing: x outwards, y up, z forwards; mirrored for the left one."""
    q = np.stack([np.abs(P[..., 0]), P[..., 1], P[..., 2]], -1) - [0.0745, -0.0215, -0.014]
    return q @ (rot('y', -9) @ rot('x', 17))


def wing_sd(P):
    q = wing_local(P)
    # teardrop: full in front, pointed and lifted at the back
    t = np.clip((q[..., 2] + 0.055) / 0.10, 0, 1)
    ry = 0.010 + 0.021 * np.sqrt(np.clip(t, 0, 1))
    y = q[..., 1] - 0.013 * (1 - t) ** 2
    k = np.sqrt((q[..., 0] / 0.0150) ** 2 + (y / ry) ** 2 + (q[..., 2] / 0.0535) ** 2)
    return (k - 1) * 0.0125


def base_sd(P):
    b = ell(P, (0, -0.0335, 0.000), (0.0890, 0.0720, 0.0915))
    b = smin(b, ell(P, (0, -0.030, 0.036), (0.060, 0.056, 0.056)), 0.03)
    tail = cone_cap(P, (0, -0.012, -0.056), (0, 0.0225, -0.0895), 0.034, 0.0062)
    b = smin(b, tail, 0.030)
    b = smin(b, ell(P, HEAD, (HR, HR * 0.985, HR)), 0.017)
    # brow / cheeks
    x = np.abs(P[..., 0])
    q = np.stack([x, P[..., 1], P[..., 2]], -1)
    b = smin(b, ell(q, (0.030, 0.0225, 0.040), (0.026, 0.024, 0.026)), 0.02)
    return b


def body_sd(P):
    b = smin(base_sd(P), wing_sd(P), 0.0045)
    b = smax(b, -(P[..., 1] + 0.1), 0.006)               # flat foot
    return b


def bill_sd(P):
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    zz = np.clip((z - 0.060) / 0.036, 0, 1.3)
    lift = 0.0052 * zz ** 2 - 0.0025 * np.exp(-((zz - 0.45) / 0.35) ** 2) + 6.5 * x * x
    q = np.stack([x, y - lift, z], -1)
    up = ell(q, (0, 0.0325, 0.0660), (0.0270, 0.0098, 0.0310))
    lo = ell(np.stack([x, y - lift * 0.6, z], -1), (0, 0.0238, 0.0630), (0.0190, 0.0048, 0.0215))
    d = smin(up, lo, 0.0012)
    # nostrils
    n = np.linalg.norm((np.stack([np.abs(x), y - lift, z], -1) - [0.0072, 0.0428, 0.0730]) / [1, 1, 1.7], axis=-1) - 0.0019
    return smax(d, -n, 0.0012)


def build():
    v, f, n = polygonise(body_sd, (-0.108, -0.106, -0.108), (0.108, 0.106, 0.108), 0.0016, 9000, 'X')
    bv, bf, bn = polygonise(bill_sd, (-0.032, 0.008, 0.030), (0.032, 0.054, 0.104), 0.0008, 2000, 'X')
    # drop the part of the bill that is buried deep in the head
    keep = (body_sd(bv)[bf] > -0.0035).any(1)
    bf = bf[keep]
    used, inv = np.unique(bf, return_inverse=True)
    bv, bn, bf = bv[used], bn[used], inv.reshape(-1, 3)
    eyes = []
    for s in (-1, 1):
        d = np.array([s * 0.40, 0.255, 0.90])
        eyes.append(patch(base_sd, HEAD, d, (0, 1, 0), 0.0098, 0.0128, rings=6, seg=48, bulge=0.0007))
        d2 = np.array([s * 0.40 + 0.055, 0.345, 0.90])
        eyes.append(patch(base_sd, HEAD, d2, (0, 1, 0), 0.0037, 0.0044, rings=3, seg=28, lift=0.0011))
    parts = [(v, f, n), (bv, bf, bn)] + [(p, q, r) for p, q, r, _ in eyes]
    un, dens = unwrap(parts, 2048, pad=6, weights=[1, 1.25] + [0.5] * 4)
    m = Mesh('duck')
    cols = [None, None] + [np.array([1, 1, 1.0])] * 4
    for k, (pv, pf, pn, uv, _) in enumerate(un):
        m.add(pv, pf, uv, n=pn, group=f'p{k}', mat='vinyl' if k < 2 else 'paint', col=cols[k])
        m.parts[-1]['id'] = k
    return m, dens


def height(P, N, part):
    """Surface relief in metres."""
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    h = 0.000025 * fbm(P, 55, 3, seed=1)
    # parting line, trimmed by hand
    wob = 0.00012 * fbm(P * [0, 1, 1], 70, 3, seed=2)
    body = part == 0
    seam = np.exp(-((x + wob) / 0.00042) ** 2) * (0.00016 + 0.00010 * smooth(0, 0.5, fbm(P, 26, 2, seed=3)))
    h = h + seam * body
    # feathers on the wings and tail
    q = wing_local(P)
    w = smooth(0.004, 0.0, wing_sd(P)) * body
    for r0 in (0.030, 0.045, 0.060):
        rr = np.hypot((q[..., 2] - 0.026) * 1.0, (q[..., 1] + 0.004) * 1.55)
        sc = r0 + 0.0022 * np.abs(np.sin(np.arctan2(q[..., 1] + 0.004, -(q[..., 2] - 0.026)) * 4.5))
        g = np.exp(-((rr - sc) / 0.0011) ** 2) * (q[..., 2] < 0.014)
        h = h - 0.0010 * g * w
    # tail grooves
    t = smooth(-0.066, -0.076, z) * (y > -0.004) * body
    for x0 in (-0.0085, 0.0085):
        h = h - 0.0007 * np.exp(-((np.abs(x) - abs(x0)) / 0.0010) ** 2) * t * 0.5
    # bill: mouth line comes from the shape; faint pores
    h = h + (1 - body) * 0.000015 * fbm(P, 300, 2, seed=5)
    # embossed marks under the foot
    f = smooth(-0.0988, -0.0996, y) * body
    if f.any():
        im = foot_mask()
        S = im.shape[0]
        u = np.clip((x / 0.10 + 0.5) * S, 0, S - 1).astype(np.float32); vv = np.clip((0.5 + z / 0.10) * S, 0, S - 1).astype(np.float32)
        h = h + 0.00045 * f * cv2.remap(im, u, vv, cv2.INTER_LINEAR)
    return h


_foot = None


def foot_mask():
    global _foot
    if _foot is None:
        a = Atlas(1024)
        i = a.island('f', 0, 0, 0.1, 0.1, 10240, pad=0)
        # seen from below: x right, z down in the image; text must read from below → mirror x
        c = np.zeros(i.shape, np.float32)
        def T(s, y, sz, f='Inter-Black', tr=0.05):
            return i.text(s, 0, y, sz, f, tracking=tr)
        c = np.maximum(c, T('P&P', 0.0265, 0.0105)); c = np.maximum(c, T('DEBUG DUCK MK II', -0.0235, 0.0042, 'Inter-Bold')); c = np.maximum(c, T('AGES 0x03+', -0.0300, 0.0038, 'Inter-Bold'))
        r = np.hypot(i.X, i.Y)
        c = np.maximum(c, i.cov(np.abs(r - 0.0415) - 0.0005))
        _foot = blur(c, 1.2)
    return _foot


def main():
    m0, dens = build()
    m = m0.build()
    S = 2048
    r = raster(m, S)
    P, N = r['pos'].astype(np.float64), r['nrm'].astype(np.float64)
    pid = np.array([p['id'] for p in m0.parts])[m['fm'][r['tri']]]
    ao = bake_ao(m, 1024, distance=0.05, samples=128, apart=('paint',))
    r1 = raster(m, 1024)
    ao = denoise(fill_empty(ao, r1['idx']), 1.5, 0.2)
    ao = cv2.resize(ao, (S, S), interpolation=cv2.INTER_CUBIC)
    a = Atlas(S, 0.35)
    body, bill, eye = pid == 0, pid == 1, (pid == 2) | (pid == 4)
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    yel, deep, pale = srgb('#fec91c'), srgb('#f59d10'), srgb('#ffdb55')
    cl = fbm(P, 16, 4, seed=11)
    c = mix(yel, pale, 0.35 * smooth(-0.1, 0.7, cl))
    # airbrushed shading: under the wings, belly, tail tip, cheeks
    w = smooth(0.0065, 0.0, wing_sd(P)) * smooth(0.02, -0.055, wing_local(P)[..., 2])
    c = mix(c, deep, 0.55 * w)
    c = mix(c, deep, 0.40 * smooth(-0.060, -0.092, z) * smooth(-0.02, 0.01, y))
    c = mix(c, deep, 0.30 * smooth(-0.055, -0.098, y))
    q = np.stack([np.abs(x), y, z], -1) - HEAD
    dr = q / np.linalg.norm(q, axis=-1, keepdims=True)
    ck = np.array([0.66, -0.12, 0.72]); ck /= np.linalg.norm(ck)
    c = mix(c, srgb('#ff8f5e'), 0.55 * smooth(0.955, 0.995, (dr * ck).sum(-1)) * body)
    # dirt collects in the creases, the high spots are polished
    crease = smooth(0.80, 0.45, ao)
    c = mix(c, srgb('#a8701a'), 0.38 * crease * smooth(-0.5, 0.5, fbm(P, 60, 4, seed=12)))
    rough = 0.36 + 0.06 * cl + 0.10 * crease
    # sprayed bill with a little overspray on the face
    over = smooth(0.0050, 0.0, bill_sd(P)) * body * smooth(-0.3, 0.6, fbm(P, 420, 2, seed=13) + 0.4)
    c = mix(c, srgb('#f07a14'), 0.45 * over)
    b = mix(srgb('#f47b12'), srgb('#e25f08'), smooth(-0.3, 0.5, fbm(P, 60, 3, seed=14)))
    b = mix(b, srgb('#8a3306'), 0.5 * crease)
    c = np.where(bill[..., None], b, c); rough = np.where(bill, 0.30, rough)
    # scuffs, stray ink
    k1, _, idv = worley(P, 130, seed=15)
    sp = smooth(0.12, 0.05, k1) * (idv > 0.86) * body
    c = mix(c, srgb('#7a5a20'), 0.5 * sp)
    s1 = smooth(0.90, 0.99, 1 - np.abs(fbm(P @ rot('y', 33), (40, 360, 40), 2, seed=16))) * smooth(0.25, 0.6, fbm(P, 22, 2, seed=17))
    rough = rough + 0.10 * s1 * body
    # whistle plug under the foot
    rr = np.hypot(x, z)
    ft = smooth(-0.0988, -0.0996, y) * body
    c = mix(c, srgb('#e9e4d6'), ft * smooth(0.0092, 0.0088, rr)); c = mix(c, srgb('#15110c'), ft * smooth(0.0034, 0.0030, rr))
    c = mix(c, srgb('#8f6417'), 0.35 * ft * smooth(-0.3, 0.4, fbm(P, 90, 4, seed=18)) * smooth(0.0092, 0.0098, rr))
    # eyes
    c = np.where((pid >= 2)[..., None], np.where(eye[..., None], srgb('#14100f'), srgb('#ffffff')), c)
    rough = np.where(pid >= 2, 0.30, rough)
    a.alb[:] = c; a.rgh[:] = rough
    occ = np.where(pid >= 2, 1.0, ao)

    def h(p, n):
        return height(p, n, np.where(pid1 == 0, 0, 1)) * (pid1 < 2)
    pid1 = np.array([p['id'] for p in m0.parts])[m['fm'][r1['tri']]]
    nrm = field_normals(m, r1, h, 1024)
    nrm = cv2.resize(nrm, (S, S), interpolation=cv2.INTER_LINEAR)
    save_mesh('duck', m, {'density': round(dens)})
    save_maps('duck', a, sat(occ), nrm)


if __name__ == '__main__':
    main()
