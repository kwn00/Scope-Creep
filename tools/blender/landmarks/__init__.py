"""One-off hero models that belong to a single level. One file per level, l102.py … l110.py, so that nobody shares a file.

    from landmarks import landmark
    from kit import Kit
    from kit.geo import *

    @landmark(1021, budget=20000, hangs=False)      # variant = level number × 10 + 0 … 9
    def rising_bar(k: Kit) -> None: ...

In the level: onFloor('landmark', x, z, 0, { size: [w, h, d], variant: 1021, blocksPlayer: true }) or decor('landmark', …).
Only the file of the level is part of the cache key: changing l105.py rebuilds the landmarks of sc-105 and nothing else.
The kit functions are those of every other kind (tools/blender/README.md); `hangs` keeps the undersides.
"""
from __future__ import annotations

from typing import Callable

LANDMARKS: dict[int, tuple[Callable, int, bool]] = {}


def landmark(variant: int, budget=20000, hangs=False):
    def deco(fn):
        LANDMARKS[variant] = (fn, budget, hangs)
        return fn
    return deco
