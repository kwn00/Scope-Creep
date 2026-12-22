"""Three-drawer steel filing cabinet: folded carcass, separate drawer fronts with shadow gaps, recessed pulls
with a bar, riveted label holders with a card, cylinder lock, asset tag, chipped powder coat.
Half size 0.25 × 0.5 × 0.3 m, front = +Z."""
import sys

import numpy as np
from common import *  # noqa: F403
from shapes import disc, engrave, lathe, nest, profile, tube

HX, HY, HZ = 0.25, 0.5, 0.3
FRONT = 0.2745            # carcass front flange
FACE = 0.2935             # drawer fronts
D = 1280
DW, GAP = 0.4745, 0.0052
Y0, Y1 = -0.4545, 0.4875
DH = (Y1 - Y0 - 2 * GAP) / 3
DY = [Y1 - DH / 2 - i * (DH + GAP) for i in range(3)]
PULL = (0.0, -0.060, 0.086, 0.0205)      # centre x, y (from the drawer centre), half length, half height
CARD = (0.0, 0.068, 0.080, 0.036)        # centre, width, height of the visible card
TAG = (0.0, 0.0)
INK = Ink(0.75, {'card0': (0, 0, 1, 0.3375), 'card1': (0, 0.3375, 1, 0.3375), 'card2': (0, 0.675, 1, 0.3249)})


def build():
    a = Atlas(2048, 0.45)
    sd = FRONT + HZ
    zc = (FRONT - HZ) / 2
    I = {
        'side': a.island('side', 6, 6, sd, 2 * HY, D, pad=6),
        'd0': a.island('d0', 754, 6, DW, DH, D, pad=6), 'd1': a.island('d1', 754, 418, DW, DH, D, pad=6), 'd2': a.island('d2', 754, 830, DW, DH, D, pad=6),
        'top': a.island('top', 1376, 6, 2 * HX, sd, D, pad=6),
        'back': a.island('back', 1376, 756, 2 * HX, 2 * HY, 640, pad=5),
        'front': a.island('front', 1710, 756, 2 * HX, 2 * HY, 640, pad=5),
        'pocket': a.island('pocket', 6, 1300, 0.30, 0.10, D, pad=6),
        'bar': a.island('bar', 6, 1442, 0.19, 0.036, 2400, pad=6),
        'holder': a.island('holder', 480, 1442, 0.108, 0.058, 4200, pad=6),
        'card': a.island('card', 954, 1442, CARD[2], CARD[3], 4200, pad=6),
        'lock': a.island('lock', 1310, 1442, 0.034, 0.034, 8000, pad=6),
        'rim': a.island('rim', 6, 1700, 0.40, 0.012, 4200, pad=4),
        'under': a.island('under', 754, 1246, 0.3, 0.1, D, pad=6),
        'tag': a.island('tag', 1600, 1442, 0.052, 0.022, 8000, pad=6),
    }
    m = Mesh('cabinet')
    # ── carcass
    half = (HX, HY, (FRONT + HZ) / 2)
    rounded_box(m, half, 0.0045, {'+x': I['side'], '-x': _Mirror(I['side']), '+y': I['top'], '-z': I['back'], '+z': I['front'], '-y': _Fit(I['under'], 2 * HX, sd)},
                seg=3, cuts=(1, 1), center=(0, 0, zc), group='carcass', mat='paint')
    # ── drawer fronts
    r, th = 0.0036, FACE - FRONT + 0.001
    for k, y in enumerate(DY):
        isl = I[f'd{k}']
        hw, hh = DW / 2, DH / 2
        xs = bevel_axis(hw, r, 3, [-(hw - r), hw - r]); ys = bevel_axis(hh, r, 3, [-(hh - r), hh - r])
        X, Y = np.meshgrid(xs, ys)
        P = np.stack([X, Y, np.full_like(X, th / 2)], -1)
        P, NN = round_pos(P, np.array([hw, hh, th / 2]), r)
        v = P.reshape(-1, 3)
        f = grid_faces(len(ys), len(xs))
        q = (np.abs(v[:, 0]) <= hw - r + 1e-9) & (np.abs(v[:, 1]) <= hh - r + 1e-9)
        f = f[~q[f].all(1)]
        off = np.array([0, y, FACE - th / 2])
        m.add(v + off, f, isl.uv(X, Y).reshape(-1, 2), n=NN.reshape(-1, 3), group=f'dr{k}', mat='paint', out=(0, 0, 1))
        # skirts back to the carcass
        for ax, sg in ((0, 1), (0, -1), (1, 1), (1, -1)):
            h, w = (hw, hh) if ax == 0 else (hh, hw)
            t = np.array([-(w - r), w - r]); z = np.array([th / 2 - r, -th / 2])
            T, Z = np.meshgrid(t, z)
            P2 = np.zeros(T.shape + (3,)); P2[..., ax] = h * sg; P2[..., 1 - ax] = T; P2[..., 2] = Z
            nn = np.zeros(3); nn[ax] = sg
            uv = I['rim'].uv(T * 0.8, Z * 0.5)
            m.add(P2.reshape(-1, 3) + off, grid_faces(2, 2), uv.reshape(-1, 2), n=np.broadcast_to(nn, (4, 3)), group=f'sk{k}{ax}{sg}', mat='paint', out=nn)
        slot = stadium(PULL[0], PULL[1], PULL[2], PULL[3], 9)
        pv, pf = cdt_panel([(-(hw - r), -(hh - r)), (hw - r, -(hh - r)), (hw - r, hh - r), (-(hw - r), hh - r)], [slot], [])
        m.add(np.stack([pv[:, 0], pv[:, 1] + y, np.full(len(pv), FACE)], -1), pf, isl.uv(pv[:, 0], pv[:, 1]), n=np.broadcast_to([0, 0, 1.0], (len(pv), 3)), group=f'dr{k}', mat='paint', out=(0, 0, 1))
        pull(m, I, slot, y, k)
        holder(m, I, y, k)
    lock(m, I)
    tag(m, I)
    paint(a, I)
    return a, m.build()


class _Mirror:
    """The −X side is the +X side seen in a mirror: front stays at the front."""
    def __init__(self, i): self.i = i
    def uv(self, x, y): return self.i.uv(-np.asarray(x), y)


class _Fit:
    def __init__(self, i, w, h): self.i, self.w, self.h = i, w, h
    def uv(self, x, y): return self.i.uv(np.asarray(x) / self.w * self.i.w, np.asarray(y) / self.h * self.i.h)


def pull(m, I, slot, y, k):
    """Drawn pocket with a rolled lip and a steel bar across it, flush with the front."""
    depth = 0.0172
    isl = I['pocket']

    def pos(px, py, z):
        return np.stack([np.asarray(px), np.asarray(py) + y, FACE - np.asarray(z)], -1)

    class Shift:
        uv = staticmethod(lambda px, py: isl.uv(px, np.asarray(py) - PULL[1]))
    sh = nest([np.asarray(slot)])
    rings = [(0, 0), (0.0005, 0.0002), (0.0011, 0.0009), (0.0014, 0.0022), (0.0024, depth - 0.004), (0.0036, depth - 0.0012), (0.0064, depth)]
    engrave(m, sh, rings, pos, Shift, f'pk{k}', mat='paint')
    # bar: flattened tube, ends sunk in the pocket walls
    L = PULL[2] - 0.0002
    path = np.array([[x, y + PULL[1] + 0.0035, FACE - 0.0062] for x in np.linspace(-L, L, 9)])
    b = I['bar']
    tube(m, path, (0, 1.0, 0), 0.0098, 0.0050, b, lambda t, s: (s - L, (t - 0.5) * 0.034), f'bar{k}', seg=20, mat='steel', power=2.6)


def holder(m, I, y, k):
    """Pressed label holder: open at the top, rolled edges, two rivets, card behind it."""
    cx, cy, w, h = CARD
    cy = cy + y
    isl, c = I['holder'], I['card']
    ow, oh = w + 0.010, h + 0.009
    t = 0.0016
    lip = 0.0026
    # frame as profile swept along a U: left, bottom, right
    pr = profile([(0, 0), (0.0004, t, 0.0008), (0.0042, t, 0.0009), (0.0052, 0.0006, 0.0004)], seg=3)      # (inward, height)
    ox, oy = ow / 2, oh / 2
    path = [(-ox, oy), (-ox, -oy), (ox, -oy), (ox, oy)]
    inw = [(1, 0), (1, 1), (-1, 1), (-1, 0)]
    V, UVs = [], []
    for (px, py), (ix, iy) in zip(path, inw):
        for d, z in pr:
            V.append([cx + px + ix * d, cy + py + iy * d, FACE + z])
            UVs.append((px + ix * d, py + iy * d))
    V = np.array(V); UVs = np.array(UVs)
    n = len(pr)
    for j in range(3):
        idx = np.arange(j * n, (j + 2) * n)
        m.add(V[idx], grid_faces(2, n), isl.uv(UVs[idx, 0], UVs[idx, 1]), group=f'hold{k}{j}', mat='steel', out=(0, 0, 1))
    for sx in (-1, 1):          # open ends of the U
        q = V[:n] if sx < 0 else V[3 * n:]
        cc = np.concatenate([q, [[q[-1][0], q[-1][1], FACE]]])
        F = [[i, i + 1, n] for i in range(n - 1)]
        m.add(cc, F, isl.uv(0.045, 0.02), group=f'hend{k}{sx}', mat='steel', out=(0, 1, 0))
        # ears with rivets
        e = profile([(0.0024, 0), (0.0022, 0.0009, 0.0006), (0, 0.0012)], seg=3)
        part, _ = lathe(m, e, 12, isl, lambda tt, s: (0.048 + 0 * tt, 0.018 + s), f'riv{k}{sx}', mat='steel', flip=False)
        vv = part['v'].copy()
        part['v'] = np.stack([vv[:, 0] + cx + sx * (ox + 0.0052), vv[:, 2] + cy, vv[:, 1] + FACE + 0.0004], -1)
        fix_out(part, (0, 0, 1))
        rounded_box(m, (0.0042, 0.0052, 0.0006), 0.0004, {'+z': _At(isl, 0.047, -0.018), '+x': _At(isl, 0.047, -0.018), '-x': _At(isl, 0.047, -0.018), '+y': _At(isl, 0.047, -0.018), '-y': _At(isl, 0.047, -0.018)},
                    seg=1, cuts=1, center=(cx + sx * (ox + 0.0046), cy, FACE + 0.0002), group=f'ear{k}{sx}', mat='steel')
    X, Y = np.meshgrid([-w / 2 - 0.001, w / 2 + 0.001], [-h / 2 - 0.001, h / 2])
    ink = INK.uv(f'card{k}', w, h, inset=0.0008)
    m.add(np.stack([X + cx, Y + cy, np.full_like(X, FACE + 0.0005)], -1).reshape(-1, 3), grid_faces(2, 2), c.uv(X, Y).reshape(-1, 2), group=f'card{k}',
          ink=ink(X, Y).reshape(-1, 2), mat='card', out=(0, 0, 1))
    # card edge at the open top
    T = np.array([[-w / 2, h / 2, 0.0005], [w / 2, h / 2, 0.0005], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]]) + [cx, cy, FACE]
    m.add(T, [[0, 1, 2], [0, 2, 3]], c.uv(0.0, 0.017), group=f'cardt{k}', mat='card', out=(0, 1, 0))


class _At:
    def __init__(self, i, x, y): self.i, self.x, self.y = i, x, y
    def uv(self, x, y): return self.i.uv(np.asarray(x) + self.x, np.asarray(y) + self.y)


def fix_out(part, d):
    f, v = part['f'], part['v']
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    if float((n @ np.asarray(d, float)).sum()) < 0:
        part['f'] = f[:, ::-1]


def lock(m, I):
    isl = I['lock']
    cx, cy = 0.186, DY[0] + 0.112
    pr = profile([(0.0142, -0.0004), (0.0138, 0.0022, 0.0010), (0.0108, 0.0030, 0.0008), (0.0100, 0.0012, 0.0004), (0.0098, 0.0012), (0.0094, 0.0026, 0.0006), (0.0, 0.0028)], seg=3)
    part, L = lathe(m, pr, 36, isl, lambda t, s: (0 * t, 0 * t), 'lock', mat='steel', flip=False)
    v = part['v'].copy()
    part['uv'] = isl.uv(v[:, 0], v[:, 2])
    part['v'] = np.stack([v[:, 0] + cx, v[:, 2] + cy, v[:, 1] + FACE], -1)
    fix_out(part, (0, 0, 1))


def tag(m, I):
    """Anodised asset plate, lower left of the bottom drawer."""
    isl = I['tag']
    c = (-0.186, DY[2] - 0.122, FACE + 0.0004)
    rounded_box(m, (0.026, 0.011, 0.0005), 0.0004, {'+z': isl, '+x': isl, '-x': isl, '+y': isl, '-y': isl}, seg=1, cuts=1, center=c, group='tag', mat='steel')


# ───────────────────────────── painting ─────────────────────────────
SAGE, SAGE2 = srgb('#8fa7a1'), srgb('#a3b8b1')
STEEL = srgb('#a9acad')


def coat(i, col, seed):
    cl = i.n(3.5, 4, seed=seed)
    i.alb = col * (1 + 0.05 * cl + 0.012 * i.n(240, 2, seed=seed + 1))[..., None]
    i.rgh = 0.40 + 0.05 * i.n(7, 4, seed=seed + 2) + 0.03 * i.n(160, 2, seed=seed + 3)
    i.hgt = 0.000018 * i.n(420, 2, seed=seed + 4) + 0.00006 * i.n(9, 2, seed=seed + 5)
    i.met = np.zeros(i.shape, np.float32)


def chips(i, e, seed, w=0.0016, amount=0.5):
    """Powder coat broken off along edges: bright steel, raised paint lip, a hint of rust."""
    nz = i.n(330, 3, seed=seed); big = i.n(13, 3, seed=seed + 1)
    d = e + w * 0.9 * nz + w * 2.6 * (amount * 0.6 - big)
    c = smooth(w * 0.7, w * 0.45, d)
    lipm = smooth(w * 1.3, w * 0.8, d) * (1 - c)
    rust = smooth(0.0, 0.7, i.n(110, 4, seed=seed + 2)) * smooth(0.35, 0.75, i.n(5, 2, seed=seed + 3) + 0.3)
    i.paint(lipm * 0.35, i.alb * 0.72)
    i.paint(c, STEEL, rough=0.42, metal=1.0)
    i.paint(c * rust * 0.8, '#7a4a2c', rough=0.8, metal=0.1)
    i.hgt = i.hgt - 0.00012 * c
    return c


def scratches(i, n, seed, ln=(40, 300), deep=0.3):
    s = fibres(*i.shape, n, ln, (0.6, 1.2), seed, curve=0.0007, signed=False)
    i.alb = mix(i.alb, np.minimum(1, i.alb * 1.45 + 0.03), 0.55 * s)
    i.rgh = i.rgh + 0.12 * s
    i.hgt = i.hgt - 0.00002 * s
    k = smooth(1 - deep, 1.0, s)
    i.paint(k * 0.7, STEEL, rough=0.45, metal=0.8)


def grime(i, m_, col='#4c5a55', k=0.35, rough=0.12):
    i.paint(sat(m_) * k, col)
    i.rgh = i.rgh + rough * sat(m_)


def paint(a, I):
    for nm in ('side', 'top', 'back', 'front', 'under'):
        i = I[nm]
        coat(i, SAGE, hash_str(nm) % 97)
        ex, ey = i.w / 2 - np.abs(i.X), i.h / 2 - np.abs(i.Y)
        e = np.minimum(ex, ey)
        if nm == 'side':
            # hem and spot welds of the front flange, floor line grime, two rivet rows at the back
            xf = i.w / 2 - i.X if False else i.X + i.w / 2       # distance from the front edge (+Z is on the left seen from +X)
            hem = i.cov(np.abs(xf - 0.021) - 0.0004)
            i.hgt = i.hgt - 0.0003 * blur(hem, 0.9) + 0.0002 * smooth(0.021, 0.0205, xf)
            for r in range(9):
                yy = -0.44 + r * 0.11
                d = np.hypot(xf - 0.0105, i.Y - yy)
                i.hgt = i.hgt - 0.00025 * smooth(0.0042, 0.0022, d) + 0.00006 * smooth(0.0058, 0.0046, d) * smooth(0.0034, 0.0046, d)
            seam = i.cov(np.abs((i.w - xf) - 0.012) - 0.00035)
            i.hgt = i.hgt - 0.0002 * blur(seam, 0.8)
            grime(i, seam + hem, k=0.25)
            grime(i, smooth(0.11, 0.0, i.Y + HY) * smooth(-0.5, 0.5, i.n((14, 5, 1), 4, seed=61)), k=0.42)
            bd = sd_box(i.X, i.Y, 0.012, 0.0, i.w / 2 - 0.066, HY - 0.055, 0.03)
            i.hgt = i.hgt - 0.0011 * np.exp(-(bd / 0.0030) ** 2)
            i.occ = i.occ * (1 - 0.16 * np.exp(-(bd / 0.0030) ** 2))
            grime(i, np.exp(-(bd / 0.0036) ** 2) * smooth(-0.4, 0.4, i.n(12, 3, seed=66)), k=0.22)
            # scuffs from years of moving
            c1, _, _ = worley(i.P, 7, seed=62)
            i.hgt = i.hgt - 0.0011 * smooth(0.42, 0.0, c1) * smooth(0.2, 0.6, i.n(3, 2, seed=63) + 0.2)
            scratches(i, 46, 64)
        if nm == 'top':
            ring = np.abs(np.hypot(i.X + 0.08, i.Y - 0.06) - 0.041)
            i.paint(i.cov(ring - 0.0011, 0.0007) * smooth(-0.35, 0.3, i.n(30, 3, seed=71)) * 0.55, '#5d4a37', rough=0.5)
            grime(i, smooth(-0.1, 0.7, i.n(6, 5, seed=72)), col='#b9b7a8', k=0.22)
            scratches(i, 60, 73)
        if nm in ('back', 'under'):
            scratches(i, 14, 76)
            for x in (-0.2, 0.2):
                d = i.cov(np.abs(i.X - x) - 0.0008)
                i.hgt = i.hgt - 0.0002 * d
            if nm == 'back':
                for r in range(7):          # punched vents, screws, data plate shadow
                    q = sd_box(i.X, i.Y, 0, 0.30 - r * 0.018, 0.085, 0.0042, 0.0042)
                    i.paint(i.cov(q), '#1a201e', rough=0.8); i.hgt = i.hgt - 0.0014 * smooth(0.0016, -0.0010, q) + 0.0004 * np.exp(-((q - 0.003) / 0.0014) ** 2)
                for x in (-0.236, 0.236):
                    for y in (-0.47, -0.16, 0.16, 0.47):
                        d = np.hypot(i.X - x, i.Y - y)
                        i.paint(i.cov(d - 0.0045), STEEL, rough=0.4, metal=1.0); i.hgt = i.hgt + 0.0008 * smooth(0.0056, 0.0038, d)
                        i.paint(i.cov(np.minimum(sd_box(i.X, i.Y, x, y, 0.0028, 0.0006), sd_box(i.X, i.Y, x, y, 0.0006, 0.0028))), '#1c1f20', rough=0.7, metal=0.2)
        if nm == 'front':
            # only visible through the gaps and as the plinth
            pl = smooth(Y0 - 0.001, Y0 - 0.004, i.Y)
            i.alb = mix(i.alb * 0.45, i.alb * 0.8, pl)
            grime(i, pl * smooth(0.04, 0.0, i.Y + HY), k=0.6)
        if nm != 'under':
            grime(i, smooth(0.02, 0.002, e) * smooth(-0.2, 0.5, i.n(24, 4, seed=78)), k=0.2)
            chips(i, e, 80 + hash_str(nm) % 11, amount=0.18 if nm != 'side' else 0.26)
    for k in range(3):
        i = I[f'd{k}']
        s = 100 + 13 * k
        coat(i, SAGE2, s)
        ex, ey = i.w / 2 - np.abs(i.X), i.h / 2 - np.abs(i.Y)
        e = np.minimum(ex, ey)
        # pressed bead that stiffens the front
        bd = sd_box(i.X, i.Y, 0, 0, i.w / 2 - 0.0165, i.h / 2 - 0.0165, 0.012)
        i.hgt = i.hgt - 0.0009 * np.exp(-(bd / 0.0021) ** 2)
        i.occ = i.occ * (1 - 0.22 * np.exp(-(bd / 0.0022) ** 2))
        # hands: darker, polished around the pull; dust line above the bead
        px, py = i.X - PULL[0], i.Y - PULL[1]
        g = np.exp(-((px / 0.115) ** 2 + ((py + 0.012) / 0.052) ** 2) * 1.4) * smooth(-0.6, 0.5, i.n(26, 4, seed=s + 6))
        grime(i, g, k=0.34, rough=-0.10)
        grime(i, np.exp(-((bd + 0.0) / 0.0026) ** 2) * smooth(-0.4, 0.4, i.n(18, 3, seed=s + 7)), k=0.30)
        d = sd_box(i.X, i.Y, PULL[0], PULL[1], PULL[2], PULL[3], PULL[3])
        chips(i, np.where(d > 0, d, 0.0005), s + 8, w=0.0010, amount=0.02)
        chips(i, e, s + 9, w=0.0013, amount=[0.20, 0.16, 0.30][k])
        scratches(i, [16, 12, 24][k], s + 10)
        if k == 0:
            r = np.hypot(i.X - 0.186, i.Y - 0.112)
            ar = smooth(0.030, 0.015, r) * smooth(0.2, 0.9, fibres(*i.shape, 900, (10, 60), (0.5, 0.9), 131, curve=0.03, signed=False))
            i.paint(ar * 0.6, STEEL, rough=0.45, metal=0.7)
        if k == 2:
            c1 = np.hypot(i.X - 0.12, (i.Y + 0.09) * 1.3)
            i.hgt = i.hgt - 0.0014 * smooth(0.055, 0.0, c1)
        # remains of an old sticker on the middle drawer
        if k == 1:
            q = sd_box(i.X, i.Y, 0.165, 0.062, 0.034, 0.024, 0.003, rot=0.06)
            st = i.cov(q) * smooth(0.05, 0.35, i.n(70, 4, seed=140) + 0.25 * smooth(-0.02, 0.02, i.X - 0.165))
            i.paint(st * 0.75, '#d9d6c8', rough=0.8); i.hgt = i.hgt + 0.00006 * st
            i.paint(i.cov(q) * (1 - st) * 0.25, '#7f8b84', rough=0.6)
    p = I['pocket']
    coat(p, SAGE2 * 0.82, 160)
    grime(p, smooth(-0.3, 0.6, p.n(40, 4, seed=161)), k=0.4)
    g = I['rim']
    coat(g, SAGE2 * 0.7, 165)
    for nm, seed in (('bar', 170), ('holder', 171), ('lock', 172)):
        i = I[nm]
        br = i.n((26, 2200, 1), 3, seed=seed); tar = i.n(60, 4, seed=seed + 20)
        i.alb = mix(srgb('#d3d6d6'), srgb('#a3a6a5'), sat(0.35 + 0.5 * tar)) * (1 + 0.05 * br)[..., None]
        i.met = np.ones(i.shape, np.float32)
        i.rgh = 0.27 + 0.10 * tar + 0.04 * br
        i.hgt = 0.000006 * br
    b = I['bar']
    b.rgh = b.rgh - 0.06 * smooth(0.06, 0.0, np.abs(b.X))
    h = I['holder']
    q = np.minimum(np.abs(h.X), 0.0385) * 0
    grime(h, smooth(0.0, 0.6, h.n(90, 4, seed=181)), col='#6d6a60', k=0.4)
    l = I['lock']
    rr = np.hypot(l.X, l.Y)
    l.rgh = l.rgh + 0.08 * np.sin(rr * 9000) * smooth(0.0105, 0.0095, rr)
    sl = sd_box(l.X, l.Y, 0, 0, 0.0012, 0.0056, 0.0004)
    kh = l.cov(np.minimum(sl, sd_circle(l.X, l.Y, 0, 0, 0.0027)))
    l.paint(kh, '#0a0a0b', rough=0.7, metal=0.0); l.hgt = l.hgt - 0.0012 * smooth(0.0002, -0.0004, np.minimum(sl, sd_circle(l.X, l.Y, 0, 0, 0.0027)))
    for t in np.linspace(0, TAU, 9)[:-1]:
        l.paint(l.cov(sd_seg(l.X, l.Y, 0.0118 * np.sin(t), 0.0118 * np.cos(t), 0.0128 * np.sin(t), 0.0128 * np.cos(t)) - 0.0002) * 0.6, '#3b3d3e')
    c = I['card']
    c.alb = mix(srgb('#f5efdf'), srgb('#e6dcc4'), smooth(-0.3, 0.6, c.n(50, 4, seed=190))) * (1 + 0.02 * c.n(900, 2, seed=191))[..., None]
    c.rgh = np.full(c.shape, 0.62, np.float32)
    c.met = np.zeros(c.shape, np.float32)
    edge = smooth(0.004, 0.0, np.minimum(c.w / 2 - np.abs(c.X), c.h / 2 - np.abs(c.Y)))
    c.alb = mix(c.alb, srgb('#c9b893'), 0.35 * edge)
    t = I['tag']
    t.alb = srgb('#b9bcbe') * (1 + 0.04 * t.n((30, 2500, 1), 2, seed=195))[..., None]; t.met = np.ones(t.shape, np.float32); t.rgh = np.full(t.shape, 0.4, np.float32)
    dk = '#20262b'
    fr = sd_box(t.X, t.Y, 0, 0, 0.0245, 0.0095, 0.0012)
    t.paint(t.cov(np.abs(fr + 0.0004) - 0.00018), dk, rough=0.5, metal=0)
    t.paint(t.cov(sd_box(t.X, t.Y, 0, 0.0056, 0.0238, 0.0030)), dk, rough=0.5, metal=0)
    t.paint(t.text('PROPERTY OF PARALLAX & PARTNERS', 0, 0.0056, 0.00235, 'Inter-Bold', tracking=0.04), '#c9cccd', rough=0.4, metal=1)
    r = rng(7); x = -0.022
    while x < 0.004:
        w = 0.00022 * r.integers(1, 4)
        t.paint(t.cov(sd_box(t.X, t.Y, x + w / 2, -0.0032, w / 2, 0.0040)), dk, rough=0.5, metal=0)
        x += w + 0.00022 * r.integers(1, 4)
    t.paint(t.text('04-0621', 0.0145, -0.0020, 0.0042, 'Inter-Bold'), dk, rough=0.5, metal=0)
    t.paint(t.text('DO NOT REMOVE', 0.0145, -0.0062, 0.0017, 'Inter-SemiBold', tracking=0.05), dk, rough=0.5, metal=0)
    for x in (-0.0236, 0.0236):
        pass


def main():
    a, m = build()
    save_mesh('cabinet', m, {'ink': INK.info()})
    ao = bake_ao(m, 1024, distance=0.05, samples=96)
    r = raster(m, 1024)
    ao = denoise(fill_empty(ao, r['idx']), 1.5, 0.2)
    ao = cv2.resize(ao, (2048, 2048), interpolation=cv2.INTER_CUBIC)
    save_maps('cabinet', a, sat(ao))
    return m


if __name__ == '__main__':
    m = main()
