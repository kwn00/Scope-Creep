"""Kind registry. A model is a function decorated with @kind; files in tools/blender/kinds are discovered
automatically, one file per family."""
from __future__ import annotations

import importlib
import os
import sys
import traceback
from dataclasses import dataclass
from typing import Callable

#: Bump when an existing kit function changes its OUTPUT (invalidates every cached template).
KIT_VERSION = 4


@dataclass
class KindDef:
    name: str
    fn: Callable
    budget: int          # triangles
    file: str
    rev: int
    crevice: float
    cull: bool
    hangs: bool = False


KINDS: dict[str, KindDef] = {}
ERRORS: dict[str, str] = {}


def kind(*names: str, budget=15000, rev=1, crevice=1.0, cull=True, hangs=False):
    """Register fn(k: Kit) as the generator of one or more DecorKinds.

    budget  triangle budget (a warning, not a clamp)
    rev     bump to force a rebuild when something outside this file changed
    crevice strength of the crevice darkening (0 = off)
    cull    automatic removal of never-visible triangles
    hangs   the box hangs in the air (lamps, mobiles, wall and ceiling pieces): undersides stay. Without it the bottom
            of the box counts as a floor. A generator may also set `k.hangs` itself, per variant.
    """
    def deco(fn):
        for n in names:
            KINDS[n] = KindDef(n, fn, budget, os.path.basename(sys.modules[fn.__module__].__file__ or ''), rev, crevice, cull, hangs)
        return fn
    return deco


def load_kinds() -> dict[str, KindDef]:
    """Import every kinds/*.py. A broken file only loses its own kinds."""
    d = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'kinds')
    root = os.path.dirname(d)
    if root not in sys.path:
        sys.path.insert(0, root)
    for f in sorted(os.listdir(d)):
        if f.endswith('.py') and not f.startswith('_'):
            try:
                importlib.import_module(f'kinds.{f[:-3]}')
            except Exception:
                ERRORS[f] = traceback.format_exc()
                print(f'[kit] kinds/{f} failed to import:\n{ERRORS[f]}', file=sys.stderr)
    return KINDS
