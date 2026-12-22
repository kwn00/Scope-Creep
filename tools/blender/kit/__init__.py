"""Scope Creep Blender decor kit. `from kit import *` gives a model file everything it needs (README.md)."""
from .color import C, WHITE, Color, grey, lin, mix, pick  # noqa: F401
from .geo import (DEG, TAU, Geo, arc_pts, bar, box, catmull, cyl, disc, ellipse, fillet, join, lathe, loft, moulded, plane,  # noqa: F401
                  prism, rod, round_poly, rrect, sheet, slab, sphere, sweep, torus, tube)
from .core import Kit, atlas_rects, rect_aspect  # noqa: F401
from .registry import KINDS, kind, load_kinds  # noqa: F401
from . import parts as hw  # noqa: F401
from . import soft  # noqa: F401
from . import foliage  # noqa: F401
