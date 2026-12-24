# Level kit

Everything a level designer needs on one page. Vision and rules of composition: `ART_BIBLE.md`. How the pipeline works inside:
`GRAPHICS.md`. All parameters of the architecture pieces: `ARCH_KIT.md`. The finished example is `src/levels/sc101.ts`; read it
first, copy its structure.

## 1. The loop

```
node scripts/gfx/level.mjs sc-105                                       build, models, draft light, all fixed views
node scripts/gfx/level.mjs sc-105 --steps shots --at "desk:1.5,0,-26,90,-10;high:0,3,-4,0,-30"   look from anywhere (name:x,y,z,yaw,pitch)
node scripts/gfx/level.mjs sc-105 --steps build,shots --only spawn,desk  only grade, exposure, beam, sign text or views changed
node scripts/gfx/level.mjs sc-105 --quality final --hero --publish      final light and pictures, then into public/gfx
```

- It works in a private folder (`--out DIR`, `$LEVEL_WORK`, default `<tmp>/scope-creep-level/<id>`): pictures in `shots/`, all of them
  in `sheet.jpg`. Nothing in `public/` or `dist/` changes before `--publish`. It waits for the machine-wide job slots by itself.
- Times for sc-101 (the richest interior; 1.2 M triangles in the bake), machine otherwise idle: build 1 s · models 2 s when cached, 1–4 s per new
  template · preview bake 1 min (noisy, enough for geometry and composition) · draft bake 2 min (enough for light) · final bake 5–6 min · pictures 25 s
  plus 3 s per view (draft) or 7 s (`--hero`). With other people working it is two to three times that. So change many things per round, use
  `--steps shots --at` and `--steps build,shots` in between, and look at every picture in full size, not only at the sheet.
- **What needs what.** Any visible solid, `finish`, `visual.arch`, `visual.lights`, `sun`, `sky`, `panels`, decor that is not tiny → bake.
  `grade`, `exposure`, `volumetric`, `beam`, sign text → no bake. Moving a cup → no bake while designing (it is lit from the light volume
  and the console says so), but the final bake must come last.
- Fixed views live in `scripts/gfx/views.json`: add views of your best compositions (names `hero-…`), never remove any.
- **Verify** before you are done:
  `npx tsc --noEmit` · `npx vitest run` (gameplay freeze, bakes up to date, models complete) ·
  `scripts/gfx/slot.sh node scripts/gfx/check-support.mjs --dist DIR/dist --levels sc-105` (what floats) ·
  `scripts/gfx/slot.sh node scripts/gfx/cost.mjs --dist DIR/dist --levels sc-105 --top` (memory, downloads) ·
  `scripts/gfx/slot.sh node scripts/e2e.mjs sc-105 --dist DIR/dist --out DIR/e2e --shots` (the solution still works, same time; also shows
  props in play).

## 2. Structure of a level file

```ts
import { arch, archRoom, lettering, pane, run, spotLights, wallTrack } from './arch';
const A: RoomSpec = { …, lights: false };          // no ceiling panels: the light is designed
const RA = archRoom(A);                            // the room as the kit sees it
const COUNTER = [box(…), box(…)];                  // colliders: never touch them
solids: [ ...room(A), ...hide(COUNTER), pane(A, 'w', 4.2, 5.2, 0.42, 2.42) ],
elements: [ …, fit(COUNTER, 'counter', { rotY: -90, variant: 1 }), againstWall(A, 'n', 'bookshelf', 2, { blocksPlayer: true }) ],
visual: { zones, sun, volumetric, grade, arch: arch(RECEPTION_ARCH, …), lights: [ …spotLights(track), { kind: 'spot', … } ] },
```

- **Frozen:** colliding solids, props, plates, doors, beams, fields, exits, illusions, hints, spawn, solutions
  (`tests/gameplay-freeze.test.ts`). **Free:** `material`, `finish`, `visible` of solids; solids with `collide: false`; decor, `light`s, `visual`;
  look, text styling and place of signs *on the same wall*.
- **Hide and fit:** furniture boxes stay as invisible colliders, `fit()` puts a model of any kind on their bounds. The model may be taller
  than its box above head height (a big plant on a pot's collider), never wider at floor level.
- **Windows:** a `skyWindow` solid (2 cm, no collider) on the inner face of any wall is a real window: sun, sky light, view.
  `pane(room, side, at, width, sill, height)` makes one; casing and bars come from `surround` and `glazing`. New windows are the strongest change you can make to a room.
- `room({ lights: false })` drops the ceiling panels. The automatic skirting of `room()` disappears where a skirting piece or a dado stands.
- **Plates under a slab:** an invisible slab (`visible: false`) over a plate makes the plate draw itself as a taller weighbridge.

## 3. Light

One sun per level. Decide it first: pick the room that matters, compute where the patch lands, then place the windows of the other rooms so
that they profit too.

```ts
sun: { azimuth: -80, elevation: 26, intensity: 8, color: '#ffe6c2' }
// azimuth of the sun: 0 = south (+z), 90 = east (+x), 180 = north, -90 = west. Light travels the other way.
// a window edge at height h throws its light h / tan(elevation) metres into the room: 2.8 m at 26° → 5.7 m
```

| field | effect | re-bake |
|---|---|---|
| `lighting` | preset `office · evening · basement · atrium`: sun, sky, panels, exposure key, grade | yes |
| `sun`, `sky`, `panels` | override / multipliers | yes |
| `lights` | bake-only lights, any number, no runtime cost | yes |
| `exposure` | multiplier, 1 | no |
| `volumetric` | haze and shafts: 0.5–0.8 in rooms that look into the sun, 1–1.5 for drama without it | no |
| `grade` | `contrast 0.9–1.1`, `saturation`, `bloom`, `vignette`, `warmth -1…1`, `tint`, `shadows` / `highlights` (css near white), `adapt`, `haze { density, color, base, falloff }`, `mist { floor, height, density 2–3, color }`, `dust` | no |
| `zones` | one box per room, for reflections: `[A, B].map((r) => ({ min: [r.x0, 0, r.z0], max: [r.x1, r.height, r.z1] }))` | no |

**Amounts that worked in sc-101** (sun irradiance 8):
- cove or slot washing a wall: 13 per metre in a sunny room, 26 when it must glow across 20 m; coves in coffers 4; round coffer 4
- ring pendant 95, linear pendant 17 per metre, globes 9–14 each; floor strip 0.7
- spot from 3.2 m: 8 cd on a paper sign (more burns the text out), 25 on a pale rug, 40 on a picture, 60–90 on a wall or a desk, 300 for a
  golden pool on dark carpet; `angle` is the half angle: 22–30
- a dark room (walnut, deep green) needs three times the light of a pale one. Under about 1.5 flux per m² of floor it turns into a cave.

```ts
const track = wallTrack(RA, 's', { from: -1.9, to: 1.9, n: 3, h: 1.7, off: 1.3 });   // fittings …
lights: [ ...spotLights(track, { intensity: 14, angle: 30, profile: 'scallop' }),      // … and their light
  { kind: 'spot', pos: [0, 3.22, -29.1], dir: [0, -1, -0.16], color: '#ffd08c', intensity: 300, angle: 26, penumbra: 0.5, profile: 'spot', beam: 1 } ]
```
`profile`: `flood` even · `spot` bright core · `scallop` arch on a wall (aim at flat surfaces) · `par` theatre · `bulkhead` caged · `ring` · `gobo`
leaves · `blinds` slats. `beam`: visible cone (0 = none). Colours: `#ffdcae` warm LED, `#ffd08c` golden, `#ffeed6` office, `#dff0ff` cold.
Lamps in decor (`deskLamp`, `floorLamp`, `pendantLamp`, `wallSconce`) are raised to a sensible flux by themselves; screens, embers, beacons and
trophy-case strips are not: put a spot in front of them.

## 4. Finishes

`{ name, tint?, scale?, turn?, matte? }` on faces (`SolidDef.finish`), in `skin()`, `field`, `floor`, `dado`, `niche.back`; the name alone works too.
**T** = the tint *is* the colour (the map is near white); otherwise it multiplies a natural colour. `matte` multiplies the roughness: 1.3–1.6
for a floor whose strip in the low sun mirrors it and burns out (boards, `checker`, `polishedConcrete`); a different `matte` is a different material, one more draw call.

### Walls
| finish | looks like | T | good tints |
|---|---|---|---|
| `plaster` | rolled wall paint, faint hand marks | T | `#e2d6c0` warm white, `#1d4f52` petrol, `#2c4a3e` library green, `#f3eee4` gallery |
| `limewash` | lime paint in soft brushed clouds | T | `#dcc29b` sand, `#5d7d69` sage, `#c98f6a` terracotta, `#e8d8b4` straw |
| `brick` / `brickWhite` | old red brick / the same, whitewashed; real relief up close | – | `#f6efe4`, `#d9c2b2` |
| `glazedBrick` | glossy 22 × 7 cm brick, header courses | T | `#ece7d8`, `#c9a24a`, `#2f5d50` |
| `zellige` | hand-made 10 cm tiles, every one different | T | `#2f6b58` bottle, `#e4d9bd` cream, `#2f7d6b`; muted tints are calmer |
| `subway` | 15 × 7.5 cm metro tiles | T | `#f0eee6`, `#8fb0a6` |
| `boardConcrete` | shuttered concrete with timber marks | – | `#cfcac0`, `#8b8f8a` |
| `woodPanel` / `woodSlat` / `flutedWood` | book-matched walnut 1.2 × 2.4 / 48 mm slats / 36 mm flutes | – | leave white; `#e8c9a4` warmer |
| `flutedPlaster` / `beadboard` | 70 mm flutes / 90 mm tongue and groove | T | `#ebe4d6`, `#d8dcc8`, `#7d2f3a` |
| `travertine` | 1.2 × 0.6 honed slabs | – | `#efe2cc` |
| `marbleWhite` / `marbleGreen` / `marbleDark` | veined slabs 1.2 × 2.4 | – | leave; dark ones need spots |
| `feltPanel` / `leatherPanel` | acoustic felt 0.6 × 1.2 / padded leather 0.6 | T | `#2c5f63`, `#c9785a` / `#6e2c25` oxblood |
| `wallpaper` | small woven pattern | T | `#4c7a72`, `#7f9a86` |
| `corrugated` / `perforated` / `blackSteel` / `rivetSteel` | sheet metals | T T – – | `#c9cdcb`, `#e2a51d` / – |
| `plywood` | birch ply sheets with joints | – | `#a87c50` as a stained ceiling |

### Floors and ceilings
| finish | looks like | T | good tints |
|---|---|---|---|
| `terrazzo` | fine Venetian chips, brass strips every 1.2 m | – | `#cfc3ae` (in the sun, or it burns out), `#5d7a6b` green band |
| `limestone` | 0.9 × 0.6 slabs in running bond | – | `#d9d2c2` |
| `oakPlank` / `herringbone` | boards / blocks 54 × 9 cm | – | leave, `#b58a62` darker |
| `checker` | 40 cm linoleum, tint = the dark tile | T | `#2c3b37`, `#6e2c25` |
| `quarry` | red-brown 15 cm tiles, sealed | – | `#e8d2c4` |
| `epoxy` / `polishedConcrete` | resin floor / ground concrete | T – | `#c9ced0` / `#8b8f8a` |
| `carpetPatch` / `carpetPlush` | 50 cm tiles in four related tones / deep pile | T | `#35686b`, `#7a4a33` / `#29503f`, `#26344f`, `#b79a6e` |
| `raisedFloor` / `grating` | data-hall panels / open bar grating | T | `#5a6472` / `#8f9499` |
| `acousticTile` | T-grid ceiling (the only one that gets grilles and sprinklers in a grid) | T | – |
| `smoothCeiling` / `paintedConcrete` / `openCell` | plaster / painted slab with shutter joints / egg-crate | T | `#f4ecdc` / `#dcd4c4` / `#1b2230` |

Ribs and slats run vertically; `turn: 90` turns them. Finishes with ribs go flat beyond about 10 m: use the `slats` piece where the rhythm must
carry. See them: `scripts/gfx/slot.sh node scripts/gfx/textures.mjs --gallery DIR --finishes brick,zellige@#2f7d6b,oakPlank^90`.

## 5. Architecture pieces

`R.wall('ns', piece…)`, `R.top(piece…)` / `R.add(piece…)`; order matters, later covers earlier; start with `skin()`. Pieces find free wall by
themselves. `s` = from / to in **world** x or z, `y` above the floor. Materials: slot or finish with a colour (`'paint#17181a'`, `'oak#d2a878'`,
`'walnut'`, `'brass'`). `R.part(x0, z0, x1, z1)` is a part of the room for ceilings, floors and lamps.

```ts
// ── skins and claddings
R.skin({ floor: { name: 'terrazzo', tint: '#cfc3ae' }, walls: { name: 'limewash', tint: '#dcc29b' }, n: 'brick', ceiling: 'smoothCeiling' })
R.dado('nesw', { h: 1.4, finish: 'glazedBrick', above: { name: 'plaster', tint: '#efe3c8' }, rail: 'dadoRail', railMat: 'paint#5b2e1c' })
R.wall('n', { kind: 'field', finish: 'marbleGreen', size: [1.2, 1.5], book: true, joint: 'brass' })                // slabs with real joints
R.wall('n', { kind: 'slats', mat: 'walnut', pitch: 0.08, width: 0.05, s: [0.36, 7], back: 'felt#1b1512', edge: 'brass' })
R.wall('nesw', { kind: 'panelling', mat: 'walnut', style: 'raised', y: [0, 2.42], rows: [1, 2.5], pitch: 0.92, bead: 'brass', cap: 'walnut' })
R.wall('s', { kind: 'tiles', pattern: 'arc', colors: ['#b5532f', '#dca03a', '#1f6f66', '#e8d9bd'], size: 0.42, s: [-1.75, 1.7], y: [0.95, 2.75] })
R.wall('e', { kind: 'pegboard', s: [-9.5, -7], y: [0.9, 2.6] })                                                    // behind furniture only
R.wall('w', { kind: 'niche', at: -4, w: 1.6, y: [0.9, 2.2], shelves: 2, back: 'travertine', glow: {}, glass: true })
// ── trims and rhythm
R.wall('nesw', { kind: 'moulding', profile: 'skirtRound', mat: 'walnut' }, { kind: 'moulding', profile: 'cornice', mat: 'paint#e8dcc7' })
R.wall('ew', { kind: 'piers', style: 'fluted', mat: 'oak#b98a5a', every: 3.6, capital: 'oak#b98a5a' })
R.wall('n', { kind: 'cove', mat: 'paint#dcd4c4', up: false, drop: 0.18, out: 0.2, s: [0.4, 7], glow: { color: '#ffdcae', flux: 13 } })  // up: true lights the ceiling
// ── openings
R.wall('w', { kind: 'surround', style: 'timber', mat: 'walnut', to: 'windows' }, { kind: 'glazing', mat: 'walnut', cols: 4, rows: 1, transom: 2.2 })
R.wall('n', { kind: 'surround', style: 'bronze', to: 'doors' })          // steel · timber · bronze · civic · stone · brick · deco
R.wall('e', { kind: 'grille', style: 'deco', mat: 'brass', s: [-3, -1], y: [1.1, 2.2] })
R.wall('ew', { kind: 'wallLight', type: 'bulkhead', every: 4, h: 2.5, glow: { color: '#ffc27a', flux: 20 } })
// ── ceilings
R.top({ kind: 'coffers', mat: 'walnut', grid: [3, 3], rib: 0.42, depth: 0.3, steps: 2, field: { name: 'limewash', tint: '#e8d8b4' }, bead: 'brass', glow: { type: 'cove', flux: 4 } })
R.top({ kind: 'coffers', mat: 'paint#e8dcc7', shape: 'round', grid: [1, 1], rib: 0.8, depth: 0.3, glow: { type: 'cove', flux: 4 } })
R.top({ kind: 'ceilingSlats', mat: 'oak#d2a878', along: 'z', pitch: 0.12, width: 0.032, depth: 0.09, drop: 0.04, vault: 0, back: 'paint#2a221c' })
R.top({ kind: 'baffles', along: 'x', shape: 'wave', colors: ['#e0694f', '#d9c9a8', '#1f7a74'], pitch: 0.62, h: 0.3, len: 3.9, drop: 0.12 })
R.top({ kind: 'rafts', mat: 'felt#e8d9bd', rafts: [[0, -5, 2.4, 2.4]], round: true, drop: 0.4, glow: { flux: 20 } })
R.top({ kind: 'beams', mat: 'paintedConcrete#d3cab8', along: 'z', at: [-2.6, 2.6], w: 0.42, h: 0.34, type: 'concrete' })       // timber · steelI · steelC
R.top({ kind: 'trusses', mat: 'oak#a9825a', span: 'x', type: 'queen', every: 3, h: 0.9, purlins: 4 }, { kind: 'cells', mat: 'paint#1c222c', cell: 0.6 })
R.top({ kind: 'deck', mat: 'paint#cfc8b4', along: 'x' }, { kind: 'crane', mat: 'paint#e2a51d', along: 'z', at: 0 })
// ── lamps
R.pendants('ring', [[4.95, 3.3]], { size: 1.9, drop: 0.82, mat: 'brass', glow: { flux: 95 } })     // linear globe cluster dome cylinder cone disc sputnik
R.pendantGrid('linear', 2, 3, { along: 'z', size: 2.4, mat: 'paint#17181a', glow: { flux: 17 } })
wallTrack(R, 's', { from: -2, to: 2, n: 3, h: 1.7, off: 1.3 })                                     // plus spotLights(track) in visual.lights
R.add({ kind: 'strip', on: 'floor', w: 0.028, lines: [[-1.27, -21.8, -1.27, -0.2]], glow: { flux: 0.7, look: 3 } })
// ── services, floors, columns
run('duct', [[-1.85, 3.86, -21.7], [-1.85, 3.86, -0.3]], { r: 0.17, hang: 4.2, outlets: 3.6, mat: 'steel' })
run('pipe', path, { n: 3, r: 0.07, mats: ['paint#2f6f73', 'paint#a63a2a'], hang: 4.2, valves: [3], band: '#ffffff' })
run('tray', path, { size: [0.3, 0.06], hang: 4.2, cables: ['#1f7a74', '#e0694f'] })                // also conduit, festoon { bulbs, sag }
R.add({ kind: 'floor', finish: { name: 'carpetPlush', tint: '#b79a6e' }, rects: [[-1.2, -21.9, 1.2, -0.1]], edge: 'brass' })
R.add({ kind: 'floor', finish: { name: 'terrazzo', tint: '#5d7a6b' }, border: [0.32, 0.2], edge: 'brass' })
R.add({ kind: 'inlay', pattern: 'perspective', mat: 'brass', at: [0, z0], size: 5, w: 0.02 })      // grid border rays compass rings lines medallion
R.add({ kind: 'floorItem', type: 'drain', at: [[0, -4, 0.3, 0.3]] })
R.add({ kind: 'columns', style: 'slats', mat: 'oak#d2a878', h: 2.5, base: 'paint#17181a', capital: 'paint#17181a' })  // needs visible column solids
R.add({ kind: 'corners', mat: 'brass', h: 1.5 })
// ── paint
R.paint('e', [-10.6, 0], [{ t: 'rect', x: -2.1, y: 0, w: 4.2, h: 3.5, color: '#1d4f52' }, lettering('400', 1.15, '#eadfc9', { align: 'c', y: 2.05, weight: 0.2 })], { wear: 0.03 })
R.stripes('nesw', { colors: ['#5b2e1c', '#cf5a26', '#d9a02b'], y: 1.55, w: 0.24, gap: 0.05 })      // climbs over doors
R.anamorph([-0.4, 1.62, -0.7], [0, 0, -4.7], [lettering('SAME SIZE', 0.14, '#7a5f38', { align: 'c' })], { on: ['floor'] })   // closes only from the eye point
R.paint('w', [-6, 0], [heightScale({ from: 0, to: 5, color: '#22313a' })], { mode: 'surface', wear: 0.3 })
```
Cheap: `field`, `floor`, `inlay`, paint, `moulding`. Expensive: long `slats` (pitch below 0.08), `ceilingSlats`, `trusses`, `deck`. All of sc-101 together: 130 k
triangles. Statistics: `ARCH_STATS=1 npx vitest run --silent=false tests/arch.test.ts`.

## 6. Furniture: how it is placed

`onFloor(kind, x, z, floorY, opts)` · `againstWall(room, side, kind, at, opts)` · `wallDecor(room, side, kind, at, y, opts)` (y = centre) · `decor(kind, pos, opts)`
· `fit(boxes, kind, opts)`. `opts`: `size [w, h, d]` (before `rotY`; every kind builds at any size), `rotY` (0 = front to +z), `variant`, `color`, `label`, `blocksPlayer`.
Wall and ceiling kinds take the box centre; `curtain`, `greenWall`, `breakerPanel` take the floor (`[x, 0, z]`), `mobile` hangs from the top of its box.

**`blocksPlayer: true`** stops the player and nothing else. Use it for everything without a collider that one could walk into and that is higher than about
0.3 m. Rules: never in or beside a solution path, a doorway, a plate or the way of a prop that grows; 1.2 m of circulation stays free; the back of
it within 3 m of open floor, and nothing deeper than 1 m away from a wall, so that no prop can get lost behind it. Props fly through decor without a
collider: keep such pieces out of the zones where props are thrown. Rugs, small things on tables, ceiling and wall pieces do not need it.
Only for pieces without colliders of their own: over a solid (a `fit()` box, a pot's collider) the blocker ends at that solid, 0.4 m above the
floor, and becomes one more edge to get stuck on.

**Contact:** things on a table get the height of the table top as `floorY` (`topOf(box)`); check-support lists what floats.

## 7. Kinds, variants, where they belong

`color` repaints the part in brackets. Numbers behind the kind: default size in m. Variants wrap around.

### Desks and offices
| kind | variants |
|---|---|
| `desk` 1.6×.75×.8 | 0 oak bench desk · 1 walnut executive · 2 electric sit-stand (steel) |
| `officeChair` .66×1.1×.66 | 0 mesh · 1 upholstered · 2 leather executive · 3 walnut shell (upholstery) |
| `monitor` .6×.45×.22 | even black, odd white; 20 beige terminal · 21 round 1971 set · 22 till; `label` = picture |
| `laptop` .34×.24×.27 | 0 aluminium · 1 charcoal, stickers · 2 rugged · 3 beige 1987, amber screen |
| `deskLamp` .22×.48×.36 | 0 architect · 1 brass banker · 2 LED line · 3 1970s eyeball · 4 mid-century brass · 5 caged machine lamp (shade) |
| `paperStack` .32×.1×.24 | 0 reports · 1 leaning inbox · 2 red tape · 3 fan-fold · 4 letter trays · 5 plans and rolls |
| `deskClutter` .46×.16×.28 | 0 deadline · 1 executive · 2 designer · 3 civil servant · 4 engineer · 5 1978 |
| `cubicleWall` w×1.4×.06 | 0 fabric + rail · 1 glass top · 2 1980s burlap · 3 oak ribs, reeded glass · 4 stitched felt · 5 steel, shadow board (fabric) |
| `filingCabinet` .46×1.32×.62 | even bow handles, odd recess pulls (paint) |
| `bookshelf` .9×1.8×.32 | 0 oak · 1, 5 walnut library · 2 birch · 3 white steel · 4 loft, finished behind · 6 1970s cells · 7 steel with files; higher numbers change the books |
| `shelfUnit` 1×1.8×.45 | boltless steel; even painted decks, odd ply; shallow = books |
| `printer` .6×1.1×.6 | 0 multifunction · 1 1984 copier, teak · 2 dot matrix · 3 graphite |
| `plotter` · `projector` · `easel` · `whiteboardStand` | 0 BIGGER, 1 blueprint, 2 STAND HERE · 0 table, 1 ceiling (`onFloor: false`), 2 slides, 3 film · 0 oak, 1 flip chart, 2 gilt portrait, 3 splashed · 0 board, 1 chalk, 2 glass, 3 sticky notes |
| `tvScreen` 1.4×.82×.06 | 0 slim · 1 video wall · 2 steel · 3 oak + sound bar (own picture or `label`) · 4 velocity · 5 room booking · 6 house mark · 7 threat level |
| `paintCans` · `coatRack` | 0 brights, 1 renovation, 2 workshop, 3 spray crate · 0 walnut, trench coat · 1 steel, denim · 2 chrome, raincoat · 3 lab coats · 4 bentwood |
| `typewriter` · `cardCatalog` | 0 1930s, 1 1960s portable, 2 1970s electric · 0 oak on stand, 1 walnut, 2 1950s steel, 3 studio ply (one drawer sticks out 17 cm) |

### Lounge, reception, meeting
| kind | variants |
|---|---|
| `sofa` 2×.82×.9 · `armchair` | even walnut-railed Nordic · odd track-arm on steel (cover) |
| `coffeeTable` 1.1×.42×.6 | 0 walnut boat · 1 marble on steel · 2 travertine pill · 3 lacquer pedestal, magazine well · 4 birch ply |
| `sideTable` .45×.5×.45 | 0 walnut tripod · 1 steel C · 2 fluted stone · 3 lacquer tulip · 4 bent ply |
| `pouf` .55×.42×.55 | 0 leather · 1 velvet on brass · 2 chunky knit · 3 strapped felt |
| `bench` 1.6×.45×.45 | 0 oak slats · 1 channelled pad on walnut · 2 cast block, light below (light colours) · 3 ministry · 4 perforated steel |
| `barStool` · `magazineRack` | 0 oak saddle, 1 velvet, 2 cast-iron, 3 chrome diner, 4 birch · 0 steel + oak, 1 newspapers on sticks, 2 walnut + leather, 3 birch display |
| `meetingTable` 2.8×.75×1.2 (1–7 m) | 0 oak boat · 1 great table · 2 mirror-matched marble on bronze · 3 linoleum + oak drawers · 4 lacquer, glass trough |
| `rug` w×.012×d | 0 cut-outs · 1 kilim · 2 contour lines · 3 discs · 4 compass · 5 1970s stripes · 6 braided oval · 7 perspective corridor (ground) |
| `reception` 2.6×1.1×.9 | 0 walnut tambour, travertine leaf · 1 marble monolith · 2 grand hotel desk (green leather) · 3 service counter WINDOW 1 OF 1; nothing rises above the top |
| `counter` 2.4×.92×.65 | 0 fluted · 1 kitchen with sink · 2 oak bar · 20 bank counter (with grille at 2.1 m) · 21 tiled coffee bar · 22 municipal |
| `phoneBooth` 1.1×2.25×1.1 | 0 pod ON MUTE · 1 walnut TELEPHONE · 2 fibreglass HOLD, PLEASE · 3 steel ECHO CHAMBER neon; door = front |
| `coffeeMachine` · `waterCooler` | 0 espresso, 1 bean-to-cup, 2 brass boiler, 3 filter · 0 HYDRATE OR ESCALATE, 1 enamel, 2 steel tower, 3 bottle filler |
| `vendingMachine` · `fridge` | 0 SNACK OVERFLOW, 1 LIQUID ASSETS, 2 AUTOMAT · 0 steel with notes, 1 retro, 2 SAMPLES |

### Walls, windows, lamps
| kind | variants |
|---|---|
| `pictureFrame` .6×.8×.04 | 0 arches · 1 vanishing squares · 2 tiles · 3 The Founder · 4 landscape · 5 stones · 6 certificate · 7 blueprint · 8 lanes; `label` = caption |
| `banner` .9×2.4×.04 | 0 bar of the year · 1 house · 2 tapestry · 3 velvet guild · 4 slogans · 5 safety record (landscape) · 6 festival; +7 = next edition |
| `wallClock` | 0 black · 1 mid-century · 2 walnut · 3 workshop · 4 enamel · 5 ship's |
| `wallSconce` .16×.36×.14 | 0 opal globe · 1 up/down · 2 caged bulkhead · 3 opal fan · 4 reading · 5 picture light (wider than .3) |
| `pendantLamp` .5×1×.5 | 0 dome · 1 cone · 2 globe · 3 ring · 4 glass cluster · 5 warehouse · 6 linear · 7 schoolhouse · 8 oak lantern |
| `floorLamp` | even brass stem, odd oak tripod |
| `curtain` w×2.6×.16 | 0 velvet · 1 voile · 2 / 3 stage drape held left / right · 4 PVC strips · 5 linen · 6 swagged valance (centre, `onFloor: false`); backs are open: only in front of a wall |
| `blinds` | 0 aluminium · 1 wood · 2 roller · 3 vanes · 4 reed · 5 worn; they throw no sun stripes: use `profile: 'blinds'` or `glazing` |
| `exitSign` · `ventGrille` | 0 box, 1 glass, 2 brass, 3 guarded · 0 cone, 1 swirl, 2 valve, 3 brass lattice |
| `column` · `railing` | 0 fluted, 1 painted concrete, 2 riveted, 3 oak, 4 round, 5 stone, 6 tiles · 0 glass, 1 rods, 2 brass, 3 mesh, 4 barrier, 5 ropes |

### Planting
| kind | variants |
|---|---|
| `plant` .55×.95×.55 | 0 rubber plant (below .5 m coin plant) · 1 peace lily · 2 snake plant · 3 bird of paradise · 4 Boston fern · 5 zamioculcas · 6 cactus bowl · 7 calathea |
| `tallPlant` .8×1.9×.8 | 0 fiddle-leaf fig · 1 monstera · 2 small tree · 3 areca palm (pot 0, 2) |
| `tree` 2.4×4.2×2.4 | 0 ficus · 1 olive in jar · 2 bare ficus · 3 birch · 4 kentia palm · 5 bare olive · 6 umbrella tree 4–7 m; 24 k triangles each |
| `planter` 1.6×.9×.45 | 0 walnut, snake plants · 1 steel, jungle · 2 grasses · 3 brass, hedge · 4 concrete, box balls and lavender |
| `hangingPlant` .55×.9×.55 | 0 pothos · 1 ivy on chains · 2 fern · 3 cascade · 4 cascade with ferns (3, 4 fill the box: 2.4×2.6×.6) |
| `greenWall` 2×2.4×.24 | 0 jungle · 1 ivy · 2 preserved moss · 3 climber on steel ropes; 0–2 join without a seam |

### Goods, workshop, plant room
| kind | variants |
|---|---|
| `boxStack` 1×1×.8 | 0 strapped cartons · 1 stretch film · 2 cargo net · 3 archive boxes · 4 ply crates · 5 totes; +6 = other arrangement |
| `pallet` · `handTruck` · `trolley` | 0 pine, 1 veteran, 2 plastic · 0 steel, 1 aluminium, 2 ash · 0 platform, 1 housekeeping, 2 brass serving, 3 book truck, 4 lab |
| `conveyor` 3×.85×.7 · `parcelCage` .8×1.7×.7 | 0 rollers, 1 belt, 2 skate wheels · 0 open, 1 locked, 2 canvas hopper |
| `locker` .9×1.8×.5 | 0 single · 1 two-tier · 2 control cabinet · 3 four-tier · 4 members', reeded oak · 5 quarantine suits, lit |
| `workbench` · `toolPegboard` | 0 joiner's, 1 steel, 2 packing, 3 welding · 0 shadow board, 1 studio, 2 louvre, 3 protective equipment |
| `ladder` .6×2.1×.9 · `scaffold` 2×3×1 | 0 step, 1 painter's, 2 wall, 3 rolling · 0 tube, 1 tower on castors, 2 sheeted |
| `cableSpool` · `trashBin` | 0 drum, 1 steel reel, 2 TABLE 4 · 0 office, 1 perforated, 2 pedal, 3 walnut + brass, 4 recycling, 5 dustbin |
| `ductPipe` 4×.6×.45 | 0 spiral · 1 rectangular · 2 bundle · 3 flanged main · 4 cable ladder (prefer `run()` for long ones) |
| `fireExtinguisher` | 0 bracket · 1 stand · 2 cabinet · 3 brass · 4 CO2 |
| `breakerPanel` .8×1.2×.2 | 0 open load centre · 1 locked out · 2 marble switchboard · 3 on plywood · 4 PDU |
| `boiler` 1×2.2×1 · `pump` 1.2×.9×.6 | 0 riveted, 1 clad, 2 enamel, 3 copper kettle · 0 centrifugal, 1 multistage, 2 piston, 3 dosing |
| `gasCylinders` · `oilDrum` | 0 chained, 1 lab rack, 2 welding, 3 helium · 0 steel, 1 tray + pump, 2 quarantine, 3 brazier, 4 side table |
| `workLight` .7×1.9×.7 · `floorFan` | 0 halogen, 1 LED slab, 2 enamel dome, 3 sodium · 0 drum, 1 brass 1950s, 2 white, 3 flood dryers |
| `coolingUnit` .8×2×.9 · `serverRack` .6×2×1 | 0 COLD SHOULDER, 1 CLIMATE 3000, 2 spot cooler, 3 opened · even open front, odd glass |

### Laboratory, security, stage
| kind | variants |
|---|---|
| `labBench` 1.8×1.5×.75 | 0 wet · 1 electronics · 2 teak, distillation · 3 glove box |
| `warningBeacon` · `cctvCamera` | 0 red, 1 amber caged, 2 stack light, 3 blue · 0 bullet, 1 dome on arm, 2 1970s, 3 opera glasses, 4 ceiling dome |
| `stanchion` 1.6×1×.32 | 0 brass + velvet · 1 belt · 2 chain and sign · 3 oak + hemp |
| `bodyScanner` 1.4×2.35×1 · `xrayMachine` 2.4×1.4×.95 | 0 graphite, 1 glass booth, 2 SECURITY THEATRE, 3 decontamination · 0 graphite, 1 PEEKMASTER II, 2 THE BAGGAGE, 3 SAMPLE TUNNEL 7 |
| `filmLight` .9×2.3×.9 · `mannequin` .5×1.75×.4 | 0 fresnel, 1 1950s drum, 2 LED · 0 tailor's form, 1 shop window, 2 wooden lay figure |

### Story pieces
| kind | variants |
|---|---|
| `sculpture` 1×2×1 | 0 bronze perspective cubes · 1 steel ribbon · 2 marble hand, tiny carton · 3 giant paper clip · 4 receding doorways; `label` = plaque |
| `landmark` | one-off hero models that you build yourself for your level: `tools/blender/landmarks/l102.py`, `@landmark(1020 … 1029)`, see `landmarks/__init__.py`; `label` works, always give `size` |
| `mobile` 2.4×2×2.4 | 0 steel blades · 1 brass hoops · 2 house mark of the ten props (8×6×8 m) · 3 memo darts · 4 arcs that close to rings |
| `trophyCase` 1.4×2×.42 · `globe` | 0 walnut + velvet, 1 black vitrine, 2 oak + cork · 0 antique, 1 black + brass, 2 school |
| `podium` · `infoTotem` .7×2×.3 | 0 walnut, 1 acrylic, 2 press lectern · 0 light box, 1 brass letterboard, 2 finger post, 3 enamel B2; `label` = heading |
| `fountain` 2.4×1×2.4 · `libraryLadder` .55×2.6×.8 | 0 fluted, office tap, 1 black steps, 2 tiled octagon · 0 oak, 1 black steel, 2 painted |

One or two hero pieces per room (over 15 k triangles: coat racks, card catalogues, trees, x-ray, hotel desk), the rest from the lighter ones.

## 8. Signs

`{ type: 'sign', pos, rotY, size, text, style, finish?, mount?, tint? }`. Look only; leave them out and a stable look follows from the text.

| style | `finish` | notes |
|---|---|---|
| `memo` | `letter` printed · `legal` handwritten pad · `sticky` · `form` clipboard · `tiled` A3 sheets | keep them pale or yellow and lit softly (8 cd): they carry the hints |
| `poster` | `black oak walnut brass bare` | the picture follows from the first word |
| `label` | `steel brass enamel plastic painted` | brass in warm light looks yellow: `tint: '#c9a46c'` |
| `arrow` | like label | |
| `neon` | `smoked` board · `open` tubes on the wall | lights the room in the bake; `tint` = tube colour, `[teal] [coral] [amber]` in the text |

`mount`: `pin tape clip magnet screws none`. Signs sit on the wall by themselves (up to 2.6 cm); on a model put them 1–2 cm in front of its face.

## 9. Pitfalls found so far

- **Everything goes dark first.** Walnut, bottle green and petrol swallow light. Get the fill right (coves, sky windows) before you touch exposure
  or contrast; contrast below 1 opens shadows better than exposure does.
- **Orange soup.** A warm lamp on an ochre surface multiplies to orange. Keep one of the two near neutral: straw ceiling + `#ffdcae` light.
- Pale things under a spot burn out: terrazzo, marble, paper, cream rugs. Darken the tint, not the lamp, if the rest of the room is right.
- The base exposure follows the median brightness of the bake: raise `sky` or flood one room and every other room gets darker. Set `exposure`
  (no bake) after the light is right; sc-101 has `sky: 1.4`, `exposure: 1.3`.
- Haze in front of a sunny window turns the wall beside it to milk: `volumetric` 0.7 or less.
- Light shapes (`scallop`, `updown`, `picture`) need flat surfaces; on slats and panelling they are soft.
- Under `coffers` a sign or a window head higher than ceiling minus depth disappears behind the dropped plane.
- `reception` desks are high only in their front half: things that lie on the collider behind it hang in the air. Move the model so that the ledge is
  under them (sc101.ts) or use a `counter`.
- The box of a `hangingPlant`, `pendantLamp` or `mobile` has to reach up to what it hangs from; check-support finds the ones that do not.
- A box for `wall()` pieces must be the room, not half of it, or edges and corners end in mid-air; for ceilings and floors half a room is fine.
- `wear` above 0.05 on a big flat colour block looks like a fault; use it for letters on brick.
- The sun needs a closed shell: a doorway to nowhere has to be closed by a solid, or the level counts as outdoors and loses its sun.
- `columns` pieces dress visible column solids: give the solid a finish instead of hiding it.
- Two metal or stone veneers next to each other need a joint or a trim, or the seam looks like an error.
- Colours in decor (`color`) are darker in the picture than in css: go one step lighter than you think.
- Nothing decorative may look grabbable: small cartons, mugs, balls, ducks, dice and cones belong on shelves or in stacks.
- Budgets at `high`: ≤ 450 draw calls and ≤ 1.6 M triangles in the worst view (`shots.log`), ≤ 700 MB (`cost.mjs`), each room adds 25–40 calls. What helps: fewer different
  finishes and slots per room, rooms behind closed doors, no 20 k model in the background.
- A material that is covered everywhere is still downloaded: once every surface of a room has a finish, make its `RoomSpec` plain
  (`floor: 'wall', ceiling: 'wall'`, no `wallBySide`). That is worth up to 4 MB and 50 MB of GPU memory per level.
- **Thin things on walls.** A solid that stands less than 3.1 cm off a wall counts as part of it and gets its finish: rails made of solids need 3.6 cm. A visible
  solid under 1 cm lying on a floor is not drawn: use a `floor` piece or paint. Ledges of hidden solids narrower than 3 cm and over a metre long show as a row of
  dots: draw them flush. A visible box that stands on the floor and touches the wall strip cuts the floor: lift it by 2 mm.
- **Signs seat themselves** on the solid behind them. On a cladding or on a model with a solid just behind it they sink in: keep 1.5 cm between the two.
- Paint falls on the lower one of two claddings that lie on top of each other: one cladding per place.
- Slab and tile rasters of floors start at the origin of the world, not at the wall: inlays that follow the joints use multiples of the slab size.
- **The goal has no rivals.** One lit sign, one bright place, one warm colour per view points the way. A second neon, a broken screen or a lamp beam
  beside it costs the player minutes: sc-102 lost its dashboard for that, sc-107 lights the target brighter than the barrier in front of it.
- **Nobody gets stuck.** Furniture makes slots that the frozen colliders never had: `npx vitest run tests/walkable.test.ts` walks and throws things around in
  every level and names corners where a player hangs or a small prop is out of reach. Close such a slot with a thing in front of it (`blocksPlayer`)
  or move the furniture; the test has no list of exceptions any more.
- **Doors in a cladded wall:** the cladding ends 8 cm beside the opening, the `steel` surround is 5 cm wide unless told otherwise. On a dark cladding the
  strip between them shows as a white line: `w: 0.085`.
- **Rectangular `coffers` with a cove** are open below the hidden light: from far off one looks up into the trough. Plant a flat board on every rib
  (`coffer()` in sc101.ts). Round ones are closed.
- The lining inside an opening is dark steel whatever finish its reveal has; thin plates cover it (the safe in sc109.ts).
- A sky window lower than 40 cm gets no casing, bars or tint. The sun comes through it all the same, and glass does not dim it: bars in front of a
  far wall turn into a row of light beads, one pane into a band.
- A lamp half a metre in front of a notice burns its letterhead and leaves the last line dark: put the light 1 m out, keep a tenth of it at the lamp.
- A wall in one flat coat: use a `field`, not `paint`. Paint is for lettering, stripes and signs on top of it.
- **Landmarks** have ten numbers per level. One number may build different models, told apart by size or proportion (l106.py starts with a table of them). Every
  template has at most 25 000 triangles; decor.mjs says which one has more, also when it comes from the cache.
- Notices and boards with a strong spot in front: weak and close (8 cd from 2–3 m) or a `rect` washer; a cone of several hundred candela belongs on floors.
- `views.json` and `tests/` are shared by everybody: add to them with small edits, do not reformat.
