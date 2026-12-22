# Decor model kit

Parametric furniture and dressing for the game, modelled in Python on Blender's `bpy` / `bmesh`. A generator
builds a kind at the **exact size** a level asks for, so bevels, screws and gaps stay life-size on a 1.2 m and on
a 4 m desk.

```
tools/blender/
  kit/            the library: `from kit import *`
    core.py       Kit: add(), decal(), frame(), accent(); hidden-face removal, crevice shading, export buffers
    geo.py        shapes and mesh operations (Geo)
    parts.py      hardware, imported as `hw`: screws, welds, glides, casters, handles, locks, hinges, cables
    soft.py       upholstery: cushions (cloth simulation), foam pads, tight pads, piping, buttons
    foliage.py    leaves, stems, trunks, soil, pots, baskets
    color.py      linear colours, palette `C`
    atlas.json    names and aspects of the printed / screen atlas cells (written by decor.mjs)
  kinds/          ONE FILE PER FAMILY; `_*.py` = shared helpers (_stuff.py: cartons, totes, binders, books)
  build.py        worker of scripts/gfx/decor.mjs
  render.py       studio turntable (Cycles)
  gallery.mjs     the model in the real engine, next to the procedural one it replaces
  atlas.mjs       dumps the label / screen atlas for the turntable
scripts/gfx/decor.mjs        levels → unique templates → public/gfx/decor/<levelId>.glb.gz + manifest
src/art/decor/glb.ts         runtime loader (falls back to src/art/decor/models/* per template)
src/art/decor/key.ts         template key: kind | variant | size in cm
```

## Setup

A Python with `bpy` 5.x, `numpy`, `scipy`, `pillow` (`uv venv && uv pip install bpy numpy scipy pillow`). Point
`SCOPE_BPY` at its interpreter (or pass `--python`). The game itself needs none of this: the GLBs are committed.

## Add a kind in five steps

1. Read the procedural model in `src/art/decor/models/` (proportions, which side is the front, default colours,
   what the variants mean, labels) and `node scripts/gfx/decor.mjs --list` for the sizes and variants in use.
2. Write the generator in the file of its family.

   ```python
   """Stools and benches."""
   from __future__ import annotations
   from kit import *

   @kind('barStool', budget=6000)
   def bar_stool(k: Kit) -> None:
       """Even = walnut shell, odd = upholstered. `color` = seat."""
       w, h, d, v = k.w, k.h, k.d, k.v
       col = k.accent(C.teal_deep, C.charcoal)          # the part def.color repaints
       with k.frame(at=(0, k.y0, 0)):                   # y = 0 is now the floor
           for sx in (-1, 1):
               k.add('metal', rod((sx * .14, h * .9, .1), (sx * .2, .01, .19), .011), color=C.steel)
               with k.frame(at=(sx * .2, 0, .19)):
                   hw.glide(k, .014, .01)
           seat = soft.foam(w, .05, d, corner=.09, crown=.012)
           k.add('fabric', seat.geo, at=(0, h - .03, 0), color=col)
           k.add('fabric', seat.piping(.004), at=(0, h - .03, 0), color=col.shade(.85))
   ```
3. Turntable, all variants and the odd sizes, then close-ups from 40 cm:

   ```
   python render.py barStool --size .42 .76 .42 --variant 0 1 2 --view 34 back --out /tmp/me/a.png
   python render.py barStool --size .42 .76 .42 --view close --at .1 .3 .1 --dist .45 --yaw 30 --pitch 20 --out /tmp/me/b.png
   ```
   `--tex DIR` (or `TEX_WORK=DIR`) uses the real texture sets (`*.npz` left by `tools/textures/build.py`);
   `node tools/blender/atlas.mjs` once gives real labels and screens. `--clay` shows form only.
4. In the engine: `npx vite build --outDir /tmp/me/dist --emptyOutDir`, then
   `node tools/blender/gallery.mjs --dist /tmp/me/dist --out /tmp/me/g barStool:0 barStool:1:.42x.9x.42:#c56e4c`.
5. `node scripts/gfx/decor.mjs --kind barStool` builds every template all levels need and refreshes the GLBs and
   the manifest. While iterating use `--dist /tmp/me/dist` so that nobody else's build changes.
   `npx vitest run tests/decor-glb.test.ts` checks budgets, boxes, slots and file sizes.

No other file has to change: a registered kind is picked up by name, a kind without generator keeps its
procedural model, and a generator that raises only loses that template.

## Conventions

- **Space**: metres, Y up, front = **+Z**, box centred at the origin: x ∈ ±w/2, y ∈ ±h/2, z ∈ ±d/2. Floor =
  `k.y0`. Same as the game, *not* Blender's Z-up.
- **Fill the box.** The player collides with the whole box: what looks empty feels like an invisible wall, what
  sticks out can be walked through. Small hardware may stand proud (≤ 8 mm without a note, more via
  `k.overflow[i]`, order +x −x +y −y +z −z); `k.gap` is the tolerated inset (default 2 cm).
- **Long kinds** listed in `ALONG_LONGEST` (key.ts) always arrive with w ≥ d.
- **Any size must work.** Derive counts from sizes (`n = max(1, round(w / 0.6))`), clamp hardware to the panel it
  sits on, never scale hardware.
- **Deterministic**: only `k.r()`, `k.ri()`, `k.choice()`, `k.rng`; the seed comes from the template key. Baked light
  is stored per vertex, so the same input must give the same vertices.
- **Accent colour**: `k.accent(default_v0, default_v1, …)` returns a marker colour. Shade it (`.shade(0.9)`), never
  mix it with a fixed colour. It is resolved at runtime, one template serves every tint.
- **Labels**: `k.decal('dash', …, label='screen')`; styles `screen`, `exit`, `caption`. A level's `label` text
  replaces the cell. `k.decal('', …, label='caption')` exists only when there is a label.
- **Detail** `k.q` is always 2 today: every quality tier draws the same mesh.

## Slots

`docs/GRAPHICS.md` §7 is the full list; an unknown name raises. What to know when choosing:

| slot | notes |
|------|-------|
| `paint` `plastic` `rubber` `gloss` | white by themselves, colour comes from the vertex colour. UVs are projected without seams (cheap) |
| `oak` `walnut` `birch` `ply` | leave the colour near white; `u` runs along the grain, set `grain=`. End and cut edges of plywood: `faces={'px': 'ply', …}` |
| `metal` `steel` `chrome` `brass` | brushed / galvanised spangle (sheds and racks only) / polished / satin brass (white = brass). `u` = brushing direction |
| `fabric` `boucle` `velvet` `felt` `leather` | piping and seams in the same slot, `.shade(0.85)` |
| `stone` `marble` `terrazzo` `concrete` | `concrete` has a dark texture: shade > 1 for light casts |
| `perf` `mesh` | cut-out planes. Put a dark plane a few mm behind `perf` |
| `leaf` | UV 0‥1 per leaf, midrib u = 0.5, base v = 0; two-sided, one surface is enough (`foliage.leaf`) |
| `rug` | UV 0‥1 over a whole rug, only for the rug kind (use `fabric` for woven baskets) |
| `clear` | dark tint = clear glass, bright tint = milky plastic. `frost` = etched glass |
| `glow` | unlit HDR colour, e.g. `(1.5, 1.1, 0.7)`; > 1 blooms and lights the bake. `blink=(Hz, phase)` for LEDs |
| `atlas:<cell>` | through `k.decal()`; cells and aspects in `kit/atlas.json` |

## Kit in one page

`k.add(slot, geo, at=, rot=(pitch, yaw, roll)°, color=, grain=, faces=, uv=, vcol=, cull=, crevice=)`
`with k.frame(at=, rot=):` nested local space. `k.decal(cell, w, h, at=, rot=, label=)`.

Shapes (all centred unless stated): `box(w,h,d,r,seg,only)` `slab` (table tops with eased or undercut edge)
`prism(outline, depth, bevel, holes=)` `lathe(profile)` `cyl` `sphere` `torus` `plane` `disc` `loft(rings)` `sheet(grid)`
`moulded(grid, t)` (shell with thickness) `sweep(profile, path)` `tube(points)` `rod(a,b)` `bar(a,b)`.
Outlines and paths: `rrect` `round_poly` `ellipse` `arc_pts` `fillet` (bent steel) `catmull` (cables).
On a `Geo`: `.move .rot .scale .mirror .align .deform(fn) .noise .drop('ny nz') .cut .bevel .subsurf .solidify .minus
.decimate .weld .shade(sharp=, soft=) .flip`; everything returns a new `Geo`.
Hardware: `hw.screw bolts weld glide caster bar_handle bow_handle edge_pull recessed_pull cam_lock hinge grommet cable
cable_ties drape louvres port_rj45 plug_rj45 channel rhs wire_panel turned_leg` - they build on the XY plane facing +Z
(feet and casters: standing on y = 0) of the current frame.
Soft: `soft.cushion` (cloth simulation, cached: back cushions, pillows), `soft.foam` (seat and back pads that keep their
outline, optional channels), `soft.pad` (tight upholstery over a frame), `.piping()`, `soft.welt`, `soft.sit`, `soft.button`.

Done for you at the end: weighted normals, triangulation, vertex welding, removal of triangles no camera can see,
crevice darkening, random texture offsets, quantisation and compression.

## Triangle budgets

| | triangles | vertices |
|---|---|---|
| small things on tables | 300 – 1 500 | |
| chairs, stools, lamps, cabinets | 3 000 – 7 000 | |
| hero furniture (desk, office chair, sofa, counter) | 6 000 – 17 000 | ≤ 12 000 |
| shelves full of things | ≤ 22 000 | ≤ 25 000 |
| plants | ≤ 25 000 | |
| anything a level uses more than about 20 times | **≤ 6 000** | ≤ 8 500 |

All decor of a level is merged into a few meshes and light is baked per vertex, so **every placement costs its
vertices again**: memory, bake size, shadow pass. `decor.mjs` prints placed totals per level; keep a level
below 1 M vertices and its file below 3 MB (both tested). Flat-shaded little boxes are expensive (24 vertices for 12
triangles): use floating `plane`s for things under a centimetre, see `k.lite` in `kinds/tech.py`.

## Quality checklist

Look at it from 3 m, 1 m and 40 cm, in the turntable *and* in the engine.

- Would a furniture maker build it like this? Every part rests on, or is fixed to, something: joints, brackets,
  screws, welds. Nothing floats, nothing passes through anything.
- Real thickness everywhere (sheet 1–2 mm folded, boards 16–25 mm, tops 25–40 mm), 2–4 mm shadow gaps between
  doors, drawers and panels, feet or glides on the floor.
- No razor edges: 0.4 mm on steel, 1–2 mm on wood, 3–6 mm on plastics. Two bevel segments are enough.
- Three scales of detail: silhouette, construction, hardware. One small story (a leaning binder, a skewed card,
  a worn-in seat), not ten.
- Slight irregularity: drawers ± 0.5 mm, cushions, cable sag. No mirrored left / right halves on hero pieces.
- Grain follows the length of each part, plywood edges show plies, neighbouring boards differ.
- The back and the underside exist if a level shows them (freestanding desks, sofas in the middle of a room).
- Accent colour readable, second colour quieter; no pure black (use `C.rubber`) and no pure white.

## Pitfalls

- `sweep` / `tube` on thin sections: pass `up=` for flat profiles, `fillet()` the corners, `smooth=0` for polylines.
- `lathe` profiles run bottom → top with the outside facing out; for a hollow pot continue down the inside.
- A thin cloth-simulated cushion buckles its outline: use `soft.foam` for anything that must line up with a frame.
- Coplanar faces flicker: decals are lifted 0.4 mm, lay other sheets ≥ 0.8 mm apart, or cut the panel.
- `cull=False` for open sheets and cut-outs seen from both sides; the automatic culling is right for closed parts.
- Automatic culling removes what nobody can see: viewers around the model and sample points every 3.5 cm of each large
  triangle vote. `python tools/blender/cullcheck.py kind:variant:w:h:d`
  counts holes with other rays: 0–2 wrong hits in 10,000 is normal, more means a leak. `cull=False` on the dark sheet behind drawer fronts and doors
  anyway: only 2–3 mm slits of it are visible, and a light back panel shining through a gap is the first thing one sees.
- decor.mjs ends with a list of `!` notes (outside the box, gaps, budget). None may stay unexplained: fix the model,
  pull strays in with `k.tuck('leaf', …)` as the last call, or declare the feature with `k.overflow[axis]` / `k.gap` and a comment.
- Slot `brass` is tinted by the kit: pass white (or `C.brass`), a darker grey for aged brass.
- Colours are linear inside the kit; hex strings are sRGB. Multiplying hex values by hand is wrong, use `.shade()`.
- Template cache = hash of the family file + `kinds/_*.py` + key. After changing the *output* of an existing function
  in `kit/`, bump `KIT_VERSION` in `kit/registry.py` (rebuilds all, about 10 minutes); new functions need no bump.
  Do not edit a family file while decor.mjs is building it.
- `vcol` receives positions in template space (y from −h/2), not in the current frame.
- In a shared working tree only ever build into your own `--dist`; run the full build once at the end.

- **Inside out = invisible.** The engine draws front faces only, Cycles draws both. A lathe profile runs bottom to top as seen
  from outside and must *end* at radius 0, never start there. A test like `(normals * area).sum() > 0` is always 0 for
  closed forms: orient them by their volume. Audit: `python tools/blender/backfaces.py <kind …> [--worst 20]` (after a
  build with `scripts/gfx/decor.mjs`; more than about 20 per 10,000 deserves a look; the back of curtains does not count).
- **Hanging things** need `@kind(..., hangs=True)` (or `k.hangs = True` per variant), or the hidden-face pass takes the bottom of
  the box for a floor and removes the undersides.
- **Glow colours** stay well below 1 where the hue matters: exposure lifts them about 3× by day and up to 8× in the basement;
  a (3, 2, 1) lamp is white in the picture. Real light comes from `visual.lights`, not from small glowing parts.
- Flat prints and lettering keep their outline at every distance because the simplifier (`src/render/lod.ts`) locks vertices
  where two colours meet. That works only when both colours are vertices at exactly the same place: share the coordinates.

## File format

`public/gfx/decor/<levelId>.glb.gz` is a gzipped, standard GLB (`KHR_mesh_quantization`, `EXT_meshopt_compression`), one
node per template with `extras {key, hash, accent, tris, verts}`. Material name = slot (`atlas:<cell>`,
`atlas:<cell>@<label style>`). `node.scale` undoes the position quantisation (≤ 0.05 mm for furniture);
`primitive.extras {uv: [u0, v0, su, sv], col, accent}` undoes the UV and colour ranges: linear colour =
rgb² · col · alpha, alpha = crevice shading, the first `accent` vertices are multiplied with the accent colour.
Blender and three.js' GLTFLoader open the unzipped file.
