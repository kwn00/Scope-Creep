"""Stress ball: moulded polyurethane foam, skinned but porous, parting line, sprue scar, pad-printed face.
Collider: ball of radius 0.12."""
import numpy as np
from common import *  # noqa: F403
from solid import field_normals

RAD = 0.12
INK = Ink(2.0, {'face': (0, 0, 0.5, 1), 'back': (0.5, 0, 0.5, 1)})
PR = 0.19                    # side of the (orthographic) print square


def build():
    m = Mesh('ball')
    N = 21
    size = 1 / 3
    pad = 5 / 2048
    for i, (face, (U, V, W)) in enumerate(FACES.items()):
        t = np.linspace(-1, 1, N)
        g = np.tan(t * np.pi / 4)
        X, Y = np.meshgrid(g, g)
        P = X[..., None] * U + Y[..., None] * V + W
        P /= np.linalg.norm(P, axis=-1, keepdims=True)
        TX, TY = np.meshgrid(t, t)
        ox, oy = (i % 3) * size, (i // 3) * size
        s = size - 2 * pad
        uv = np.stack([ox + pad + (TX * 0.5 + 0.5) * s, oy + pad + (0.5 - TY * 0.5) * s], -1)
        p = P * RAD
        ink = None
        if face in ('+z', '-z'):
            f = INK.uv('face' if face == '+z' else 'back', PR, PR, inset=0.002)
            ink = f(p @ U, p[..., 1]).reshape(-1, 2)
        m.add(p.reshape(-1, 3), grid_faces(N, N), uv.reshape(-1, 2), n=P.reshape(-1, 3), group='s', ink=ink, mat='foam', out=(0, 0, 0, 1))
    return m.build()


def pores(P):
    a, _, i1 = worley(P, 330, seed=3)
    b, _, i2 = worley(P, 620, seed=4)
    c, _, i3 = worley(P, 130, seed=5)
    return (smooth(0.34, 0.12, a) * (i1 > 0.35), smooth(0.36, 0.14, b) * (i2 > 0.3), smooth(0.13, 0.05, c) * (i3 > 0.8))


def height(P, N):
    a, b, c = pores(P)
    h = 0.00020 * fbm(P, 28, 3, seed=1) - 0.00016 * a - 0.00008 * b - 0.0005 * c
    x = P[..., 0]
    h = h + np.exp(-((x + 0.0002 * fbm(P, 50, 2, seed=2)) / 0.0006) ** 2) * 0.00028
    # finger marks and compression wrinkles
    d = np.array([0.72, 0.10, -0.68]); d /= np.linalg.norm(d)
    q = np.linalg.norm(P - d * RAD, axis=-1)
    wr = fbm(P @ np.array([[1, 0, 0], [0, 0.35, 0], [0, 0, 1.0]]), (90, 300, 90), 2, seed=6, ridged=True)
    h = h - 0.0010 * smooth(0.045, 0.0, q) - 0.00035 * smooth(0.6, 0.95, wr) * smooth(0.055, 0.02, q)
    # sprue scar at the bottom
    s = np.linalg.norm(P - [0, -RAD, 0], axis=-1)
    h = h + 0.0004 * np.exp(-((s - 0.007) / 0.0009) ** 2) - 0.0006 * smooth(0.0065, 0.005, s)
    return h


def main():
    m = build()
    save_mesh('ball', m, {'ink': INK.info()})
    S = 2048
    r = raster(m, S)
    P = r['pos'].astype(np.float64)
    a, b, c = pores(P)
    A = Atlas(S, 0.6)
    cl = fbm(P, 14, 4, seed=11)
    col = mix(srgb('#ffc62b'), srgb('#ffd860'), 0.6 * smooth(-0.2, 0.7, cl))
    col = mix(col, srgb('#e89412'), 0.45 * a + 0.22 * b); col = mix(col, srgb('#9a5f10'), 0.7 * c)
    # handled: greyed on the high spots, cleaner in the pores
    d = np.array([0.72, 0.10, -0.68]); d /= np.linalg.norm(d)
    q = np.linalg.norm(P - d * RAD, axis=-1)
    hand = smooth(0.09, 0.02, q) + 0.5 * smooth(0.1, 0.7, fbm(P, 20, 4, seed=12))
    col = mix(col, srgb('#c69a3d'), 0.35 * sat(hand) * (1 - a))
    seam = np.exp(-(P[..., 0] / 0.0011) ** 2)
    col = mix(col, srgb('#e0a01e'), 0.35 * seam)
    dirt = smooth(0.45, 0.8, fbm(P, 46, 4, seed=13))
    col = mix(col, srgb('#8c7340'), 0.35 * dirt)
    A.alb[:] = col
    A.rgh[:] = 0.60 + 0.08 * cl + 0.16 * a - 0.10 * sat(hand)
    # print wear lives in the blue channel: ink sits on the skin, not in the pores
    A.met[:] = sat(0.55 * a + 0.35 * b + 0.75 * c + 0.45 * smooth(0.0, 0.6, fbm(P, 70, 3, seed=14)) + 0.5 * smooth(0.10, 0.02, q))
    occ = 1 - 0.35 * a - 0.18 * b - 0.4 * c
    n = field_normals(m, raster(m, 1024), height, 1024, e=0.00016)
    save_maps('ball', A, sat(occ), cv2.resize(n, (S, S), interpolation=cv2.INTER_LINEAR))


if __name__ == '__main__':
    main()
