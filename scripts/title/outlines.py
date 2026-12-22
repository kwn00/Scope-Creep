#!/usr/bin/env python
"""Flattens the outlines of the wordmark letters (Archivo, OFL-1.1) into scripts/title/letters.json.

    python scripts/title/outlines.py Archivo[wdth,wght].woff2        (needs fonttools + brotli)

The result is committed: only a change of the letterforms needs this again.
Units: cap height = 1. Each glyph: advance, bounds, loops (outer loops counter-clockwise, holes clockwise).
"""
import json
import math
import sys
from pathlib import Path

from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

AXES = dict(wdth=112, wght=830)
STEP = 0.045  # longest flattened piece, in cap heights

f = instantiateVariableFont(TTFont(sys.argv[1]), AXES)
gs = f.getGlyphSet()
cap = f['OS/2'].sCapHeight
cmap = f.getBestCmap()


def flatten(name):
    pen = DecomposingRecordingPen(gs)
    gs[name].draw(pen)
    loops, cur = [], []
    for op, a in pen.value:
        if op == 'moveTo':
            cur = [a[0]]
        elif op == 'lineTo':
            cur.append(a[0])
        elif op == 'qCurveTo':
            pts = [cur[-1], *a]
            # implied on-curve points between consecutive off-curve ones
            on = [pts[0]]
            segs = []
            offs = pts[1:-1]
            for i, o in enumerate(offs):
                e = pts[-1] if i == len(offs) - 1 else ((o[0] + offs[i + 1][0]) / 2, (o[1] + offs[i + 1][1]) / 2)
                segs.append((on[-1], o, e))
                on.append(e)
            for p0, p1, p2 in segs:
                n = max(2, math.ceil((math.dist(p0, p1) + math.dist(p1, p2)) / cap / STEP))
                for i in range(1, n + 1):
                    t = i / n
                    cur.append(tuple((1 - t) ** 2 * p0[k] + 2 * t * (1 - t) * p1[k] + t * t * p2[k] for k in (0, 1)))
        elif op == 'curveTo':
            p0, (p1, p2, p3) = cur[-1], a
            n = max(3, math.ceil((math.dist(p0, p1) + math.dist(p1, p2) + math.dist(p2, p3)) / cap / STEP))
            for i in range(1, n + 1):
                t = i / n
                cur.append(tuple((1 - t) ** 3 * p0[k] + 3 * t * (1 - t) ** 2 * p1[k] + 3 * t * t * (1 - t) * p2[k] + t ** 3 * p3[k] for k in (0, 1)))
        elif op in ('closePath', 'endPath'):
            if math.dist(cur[0], cur[-1]) < 1:
                cur.pop()
            loops.append(cur)
    out = []
    for lp in loops:
        lp = [(x / cap, y / cap) for x, y in lp]
        area = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(lp, lp[1:] + lp[:1])) / 2
        out.append((area, [[round(x, 5), round(y, 5)] for x, y in lp]))
    # TrueType: outer loops clockwise. Outer = largest.
    big = max(out, key=lambda o: abs(o[0]))
    outer = [lp if a > 0 else lp[::-1] for a, lp in out if a * big[0] > 0]
    holes = [lp if a < 0 else lp[::-1] for a, lp in out if a * big[0] < 0]
    xs = [p[0] for lp in outer for p in lp]
    return dict(advance=round(f['hmtx'][name][0] / cap, 5), x0=min(xs), x1=max(xs), outer=outer, holes=holes)


chars = sys.argv[2] if len(sys.argv) > 2 else 'SCOPER'
data = dict(font='Archivo', axes=AXES, glyphs={c: flatten(cmap[ord(c)]) for c in dict.fromkeys(chars)})
p = Path(__file__).with_name('letters.json')
p.write_text(json.dumps(data, separators=(',', ':')) + '\n')
print(p, p.stat().st_size, {c: (g['advance'], round(g['x0'], 3), round(g['x1'], 3), len(g['outer'][0]), len(g['holes'])) for c, g in data['glyphs'].items()})
