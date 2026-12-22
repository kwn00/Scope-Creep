"""Colours. Everything inside the kit is LINEAR rgb; hex strings are sRGB.

`Color.accent` marks the part of a model that `def.color` recolours in game: the vertex colour is then a
multiplier on the accent colour, so one template serves every tint (see README, "Accent colour").
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence, Union

import numpy as np


@dataclass(frozen=True)
class Color:
    rgb: tuple[float, float, float]
    accent: bool = False

    def shade(self, k: float) -> 'Color':
        """Multiply (k < 1 darkens). Works on the accent too."""
        return Color(tuple(float(c * k) for c in self.rgb), self.accent)

    def mul(self, r: float, g: float, b: float) -> 'Color':
        return Color((self.rgb[0] * r, self.rgb[1] * g, self.rgb[2] * b), self.accent)


Col = Union[str, Color, Sequence[float]]


def lin(c: Col) -> Color:
    if isinstance(c, Color):
        return c
    if isinstance(c, str):
        h = c.lstrip('#')
        if len(h) == 3:
            h = ''.join(x * 2 for x in h)
        v = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
        return Color(tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v))
    return Color(tuple(float(x) for x in c))


def mix(a: Col, b: Col, t: float) -> Color:
    A, B = lin(a), lin(b)
    if A.accent != B.accent:
        raise ValueError('cannot mix the accent with a fixed colour (use .shade())')
    return Color(tuple(float(x + (y - x) * t) for x, y in zip(A.rgb, B.rgb)), A.accent)


def grey(v: float) -> Color:
    return Color((v, v, v))


WHITE = grey(1.0)


class C:
    """Shared palette (sRGB), same values as src/art/decor/models/common.ts plus production neutrals."""
    white = '#f1efea'
    off_white = '#e7e2d8'
    putty = '#cfc8b8'
    warm_grey = '#a8a39a'
    grey = '#8d939b'
    slate = '#5d6670'
    charcoal = '#3a3f46'
    graphite = '#2a2d32'
    black = '#1d2024'
    rubber = '#17181a'
    teal = '#3fa7a0'
    teal_deep = '#2a7c78'
    coral = '#ff7a5c'
    coral_deep = '#e65a3f'
    mustard = '#e3a93a'
    navy = '#26364d'
    sage = '#8fae8b'
    steel = '#c9ced4'
    alu = '#d7dbe0'
    brass = '#d9b777'
    terracotta = '#c56e4c'
    sand = '#d9cbb2'
    linen = '#d8d0c2'


def pick(seq, i: int):
    """Deterministic pick by variant (wraps)."""
    return seq[i % len(seq)]
