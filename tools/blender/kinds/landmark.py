"""landmark: dispatcher to tools/blender/landmarks/l<level>.py, see landmarks/__init__.py."""
import importlib

from kit import Kit
from kit.registry import kind
from landmarks import LANDMARKS


@kind('landmark', budget=60000)
def landmark(k: Kit) -> None:
    v = int(k.v)
    if v not in LANDMARKS:
        try:
            importlib.import_module(f'landmarks.l{v // 10}')
        except ModuleNotFoundError as e:
            if e.name != f'landmarks.l{v // 10}':
                raise
    if v not in LANDMARKS:
        raise KeyError(f'no landmark {v}: add @landmark({v}) to tools/blender/landmarks/l{v // 10}.py')
    fn, budget, hangs = LANDMARKS[v]
    k.hangs, k.budget = hangs, budget
    fn(k)
