#!/usr/bin/env python
"""Subsets the two typefaces of the interface into src/ui/fonts/*.woff2. Re-run after Korean texts changed.

    python scripts/ui/fonts.py ARCHIVO.woff2 PRETENDARD.woff2        (needs fonttools + brotli)

    npm pack @fontsource-variable/archivo   → package/files/archivo-latin-standard-normal.woff2
    npm pack pretendard                     → package/dist/web/variable/woff2/PretendardVariable.woff2

  scope-display.woff2   Archivo, Latin, width 62-125, weight 400-900
  scope-sans.woff2      Pretendard, Latin plus every Hangul syllable used under src/ (weight 400-800)
  scope-sans-kr.woff2   the other everyday syllables (KS X 1001), fetched only when a text needs one

Both are under the SIL Open Font License 1.1. "Pretendard" is a reserved font name, so the subset carries the name
"Scope Sans" inside; the style sheet makes it known as Pretendard too because the signs in the levels ask for it.
"""
import re
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'src/ui/fonts'
LATIN = ''.join(chr(c) for c in range(0x20, 0x7F)) + ''.join(chr(c) for c in range(0xA0, 0x100)) + '–—‘’“”„•…‹›€™−×÷≈≤≥←↑→↓↗↵⏎△○□☐✓✕·₩№′″'
HANGUL = re.compile('[\uac00-\ud7a3\u3131-\u318e]')
used = set()
for f in sorted((ROOT / 'src').rglob('*.ts')):
    used |= set(HANGUL.findall(f.read_text()))
used |= set(HANGUL.findall((ROOT / 'index.html').read_text()))
common = set()
for hi in range(0xB0, 0xC9):
    for lo in range(0xA1, 0xFF):
        try:
            common.add(bytes([hi, lo]).decode('euc-kr'))
        except UnicodeDecodeError:
            pass


def make(src, name, text, out, axes, features):
    f = instantiateVariableFont(TTFont(src), axes)
    o = subset.Options()
    o.flavor = 'woff2'
    o.layout_features = features
    o.hinting = False
    o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    o.notdef_outline = True
    s = subset.Subsetter(o)
    s.populate(text=text)
    s.subset(f)
    if name:
        for r in f['name'].names:
            if r.nameID in (1, 3, 4, 6, 16, 25):
                r.string = name if r.nameID != 6 else name.replace(' ', '')
    p = OUT / out
    f.flavor = 'woff2'
    f.save(p)
    print(f'{out}: {len(f.getBestCmap())} characters, {p.stat().st_size / 1024:.0f} KB')


OUT.mkdir(parents=True, exist_ok=True)
archivo, pretendard = sys.argv[1:3]
make(archivo, None, LATIN, 'scope-display.woff2', dict(wght=(400, 900), wdth=(62, 125)), ['kern', 'liga', 'tnum', 'pnum', 'ccmp', 'locl', 'mark', 'mkmk', 'rvrn', 'frac'])
sans = ['kern', 'calt', 'case', 'ccmp', 'tnum', 'zero', 'ss05', 'cv01', 'locl']
make(pretendard, 'Scope Sans', LATIN + ''.join(sorted(used)), 'scope-sans.woff2', dict(wght=(400, 800)), sans)
rest = sorted(common - used)
make(pretendard, 'Scope Sans', ''.join(rest), 'scope-sans-kr.woff2', dict(wght=(400, 800)), sans)


def ranges(chars):
    c = sorted(map(ord, chars))
    out, a, b = [], c[0], c[0]
    for x in c[1:]:
        if x == b + 1:
            b = x
        else:
            out.append((a, b))
            a = b = x
    out.append((a, b))
    return ','.join(f'U+{a:X}' if a == b else f'U+{a:X}-{b:X}' for a, b in out)


css = f'''/* Written by scripts/ui/fonts.py. Archivo and Pretendard, SIL Open Font License 1.1 (THIRD_PARTY_NOTICES.txt). */
@font-face {{
  font-family: 'Scope Display';
  src: url('./scope-display.woff2') format('woff2');
  font-weight: 400 900;
  font-stretch: 62% 125%;
  font-display: swap;
}}
'''
for fam in ('Scope Sans', 'Pretendard'):
    # where ranges overlap the later rule wins: the big file is asked only for what the small one lacks
    for file, rng in (('scope-sans-kr', 'U+AC00-D7A3'), ('scope-sans', ranges(set(LATIN) | used))):
        css += f'''@font-face {{
  font-family: '{fam}';
  src: url('./{file}.woff2') format('woff2');
  font-weight: 400 800;
  font-display: swap;
  unicode-range: {rng};
}}
'''
(OUT / 'fonts.css').write_text(css)
print('fonts.css', len(css), 'bytes;', len(used), 'syllables in use')
