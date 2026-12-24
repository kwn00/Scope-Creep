# Architecture kit

Turns a bare room of solids into architecture: claddings, joinery, ceilings, trusses, services, lamps, inlays,
painted graphics. The data is `LevelDef.visual.arch` (types: `ArchDef` in `src/types.ts`), the helpers are in
`src/levels/arch.ts`, the builder is `src/game/arch`. Nothing in it collides, moves or changes gameplay.

```ts
import { arch, archRoom, lettering, run, spotLights, wallTrack } from './arch';

const A = archRoom(RECEPTION);                     // the RoomSpec that built the room
const track = wallTrack(A, 'e', { from: -8, to: -3, n: 4, h: 1.6 });

visual: {
  arch: arch(
    A.skin({ floor: 'terrazzo', walls: { name: 'limewash', tint: '#cbae86' }, ceiling: 'smoothCeiling' }),
    A.wall('n', { kind: 'slats', mat: 'walnut', pitch: 0.075, s: [-3.2, 6], edge: 'brass' }),
    A.wall('sew', { kind: 'moulding', profile: 'skirtRound', mat: 'walnut' }),
    A.wall('n', { kind: 'surround', style: 'timber' }),
    A.pendants('ring', [[1.6, -7.6]], { size: 1.7, glow: { flux: 60 } }),
    track,
  ),
  lights: spotLights(track, { intensity: 16 }),
}
```

## 1. How it works

- **Room box.** Every piece names the interior box of its room (`archRoom()` makes it from a `RoomSpec`; any other
  box is fine, e.g. half a ceiling). Wall pieces also name a wall: `n s e w`.
- **It finds the free wall itself.** Openings, their casings and the status lamp over a door, solids that stand
  against the wall, light strips, signs and things hung on the wall are left out. A slat wall goes around a memo; a
  thin panel (≤ 14 mm) runs on behind it. Narrow a piece down with `s` (from / to along the wall, **world** x or z)
  and `y` (from / to **above the floor** of the box).
- **Order matters** for what lies on a face: later claddings and paint cover earlier ones. Start with `skin()`.
- **Two ways to be drawn.** Whatever is flat on a face of a solid (finishes, panel fronts, joints, paint, inlays)
  replaces that part of the face and keeps the exact lightmap. Everything modelled takes vertex light. You never have
  to choose.
- **The automatic detail steps back.** No sockets in a slat wall, no diffusers in a timber ceiling, no second skirting
  (the level's own `trim` solids disappear where a skirting, a dado or a panelling stands), no second casing.
- **Bake again** after any change of `visual.arch` (`npm test` says so): pieces throw shadows and lamps give light.
- Missing textures, or a piece that throws, never break a level: the wall behind it is simply there.
- **Odd places.** A box need not be a room. The face of a mezzanine, a pit wall, the outside of a kiosk: take a box in
  front of it, `new ArchRoom([x0, y0, z0, x1, y1, z1])`, whose `n` side is the face, and dress wall `n`. The kit looks for
  solids whose face lies within 3 cm of the side of the box.
- **Light.** The sun needs a closed shell: a doorway without a room behind it lets the whole level count as "outside"
  (no sun, wrong exposure). Close it with a solid.

## 2. Materials

`ArchMat` is a string: a **slot** (`paint gloss plastic rubber oak walnut birch ply metal steel chrome brass felt fabric
velvet leather marble stone concrete cork perf`) or a **finish** (`brick`, `marbleGreen`, `travertine` …), with an
optional colour that multiplies: `'paint#22313a'`, `'walnut#c9a27e'`, `'brass'` (satin brass, `#d9a85c`; the other metals are pale without a tint). Colours are vertex colours: a hundred of
them cost nothing, but every further **slot or finish** is one more draw call per room.

Where a whole surface is meant (`field`, `floor`, `skin()`, `niche.back`) it is a `Finish`:
`{ name, tint, scale, turn }`.

`ArchGlow = { color, flux, look }`: `look` is how bright the lamp appears (1 = white paper, default about 5), `flux` how
much light it gives in the bake. A 0.6 × 1.2 m ceiling panel has 17; strips and coves count per metre. The defaults
suit a room of 40–60 m². A room without panels needs about **1.5–3 flux per m² of floor** (dark finishes: more); a cove
of 4 per metre is already the brightest thing in it. The samples (§7) are good starting points.

## 3. Catalogue

`A.wall(walls, piece…)` for wall pieces, `A.add(piece…)` / `A.top(piece…)` for the rest. `walls` = `'n'`, `'ew'`, `'all'`.

### Walls

| kind | what it is | main parameters |
|---|---|---|
| `field` | cladding: any finish, flush or as real panels with joints, thickness and bevels | `finish`, `size: [w, h]`, `bond: 'running'`, `gap`, `thick`, `joint: 'brass'`, `book`, `tints: [...]`, `edge` |
| `slats` | battens as geometry on a dark felt | `mat`, `shape: square · round · vee · flute`, `dir: 'h'`, `pitch`, `width`, `depth`, `wave`, `back`, `glow: { every }`, `edge` |
| `panelling` | wainscot and full-height joinery | `style: raised · flat · bead · moulded · padded`, `y`, `rows: [1, 2]`, `pitch`, `stile`, `infill`, `bead`, `cap` |
| `moulding` | profile run along the wall, mitred in the corners | `profile` (below), `at`, `size` |
| `cove` | hidden LED behind a pelmet, lights the ceiling (`up`, default) or washes the wall | `mat`, `drop`, `out`, `up`, `glow` |
| `piers` | pilasters, posts | `style: flat · fluted · panel · steelH · deco · brick`, `at` or `every`, `w`, `d`, `base`, `capital` |
| `niche` | recess cut into the wall, lined and lit (the collider stays flush: prefer `glass: true` in reach) | `at`, `w`, `y`, `depth`, `shelves`, `back`, `frame`, `glow` |
| `tiles` | acoustic tiles | `pattern: square · hex · triangle · diamond · plank · arc · scale`, `colors`, `size`, `mix: random · bands · fade`, `fill` < 1 = loose edge |
| `pegboard` | drilled plywood with pegs, shelves (14 cm deep: only behind furniture) | `shelves`, `pitch` |
| `surround` | casing instead of the automatic one, with sill for windows | `style: steel · timber · bronze · civic · stone · brick · deco`, `to: doors · windows · all`, `at` |
| `glazing` | window bars, transom, bands | `cols`, `rows`, `transom`, `frost: [y0, y1]`, `reeded`, `tints`: coloured panes (filter the view; the baked light stays white) |
| `grille` | metal bars in front of or in an opening: bank counter, service window | `style: bars · lattice · deco`, `s`, `y`, `pitch`, `z` (negative: inside the opening) |
| `wallLight` | lamps | `type: bulkhead · batten · washer · picture · globe · updown · strip`, `at` / `every`, `h`, `w`, `glow`, `vertical` |

Profiles: floor `skirt skirtTall skirtRound skirtSteel skirtShadow` · wall `dadoRail pictureRail bullnose cap bumper line
ledge` · ceiling `cornice corniceSmall corniceDeco corniceStep shadowGap angle`.

`field` with `size` cuts each panel out of one slab of the finish, so its own joints never fall inside a panel; with
`book: true` neighbours are mirrored.

### Ceilings

| kind | what it is | main parameters |
|---|---|---|
| `floor` with `on: 'ceiling'` | a finish on the ceiling | also in `skin({ ceiling })` |
| `coffers` | dropped plane with deep openings | `shape: rect · round · octagon`, `grid`, `rib`, `depth`, `steps`, `field`, `bead`, `glow: { type: 'cove' \| 'ring' }` |
| `rafts` | floating panels, rectangles or rounds | `rafts: [[x, z, w, d]]`, `round`, `drop`, `glow` (from above) |
| `ceilingSlats` | slats, optionally bent into a barrel vault | `along`, `pitch`, `width`, `depth`, `drop`, `vault`, `back`, `glow: { every }` |
| `baffles` | felt baffles on wires | `along`, `colors`, `shape: straight · wave · peak · round`, `pitch`, `h`, `len` |
| `cells` | open grid | `cell`, `depth`, `drop` |
| `beams` | beams, joists, purlins | `along`, `at` / `every`, `w`, `h`, `type: timber · concrete · steelI · steelC`, `brackets` |
| `trusses` | roof trusses | `span`, `type: king · queen · warren · tube`, `at` / `every`, `h`, `purlins` |
| `deck` | trapezoidal metal deck | `along`, `pitch`, `depth` |
| `crane` | rail with trolley and hook | `along`, `at`, `trolley`, `hook` |

### Lamps

| kind | what it is | main parameters |
|---|---|---|
| `pendants` | `linear ring globe cluster dome cylinder cone disc sputnik` | `at: [[x, z]]`, `size`, `drop` (ceiling to lower edge), `along`, `mat`, `glow`; `A.pendantGrid(type, nx, nz, o)` |
| `track` | track with spots that point at `aim` | make it with `wallTrack()`, add `spotLights(track)` to `visual.lights`: the cones start in the fittings |
| `strip` | luminous line in ceiling, wall or floor | `on`, `lines`, `w`, `h` (depth of the trough, for decks), `glow` |

Whatever covers a ceiling leaves `strip`s and the level's own light panels free. Under a dropped ceiling (`coffers`) give
lamps and tracks a `drop` larger than its depth.

Light is sharp on flat surfaces (lightmap, about 6 cm per texel) and soft on modelled ones (one value every 5–50 cm). Aim
lamps that draw a shape on the wall (`updown`, `picture`, scallops) at a `field`, plaster or stone, not at slats or
padded panels.

### Services

`run(type, path, options)`; `path` in world coordinates, corners are bent. `hang` = height of the ceiling for the hangers.

| type | options |
|---|---|
| `duct` (round), `ductRect` | `r` / `size: [w, h]`, `outlets` every so many metres |
| `pipe` | `r`, `n` side by side, `pitch`, `mats` one per pipe, `valves` (metres along the path), `band` code colour |
| `tray`, `conduit` | `size`, `cables` colours / `n` |
| `festoon` | `bulbs` spacing, `sag`, `glow` per bulb |

### Floors and columns

| kind | what it is | main parameters |
|---|---|---|
| `floor` | another finish on parts of the floor | `rects: [[x0, z0, x1, z1]]`, `border: [distance, width]`, `edge: 'brass'` |
| `inlay` | flush metal and stone | `pattern: grid · border · rays · perspective · compass · rings · lines · medallion`, `at`, `size`, `n`, `w`, `mat2`, `mat3` |
| `floorItem` | `drain channel box threshold mat` | `at: [[x, z, w, d]]` |
| `corners` | angle trims on outer corners | `at`, `h`, `leg` |
| `columns` | dresses square columns (found by themselves) | `style: jacket · slats · fluted · tile · bands · panel`, `base`, `capital`, `bands`, `at` |

`inlay` with `perspective` draws lines that run to the vanishing point `at` and cross lines that get closer: the
strongest depth cue there is.

Rails and skirtings stop at `piers`; cornices run over them.

### Paint

`A.paint(face, [at], shapes, { wear, mode, turn, scale })`. Shapes are in metres, x to the right, y up as the reader sees
them: `rect circle poly line arrow hazard text`. `mode: 'surface'` keeps the relief of brick or concrete under the
paint. `wear` 0 … 1 (default 0.15); more than 0.25 eats letters below 40 cm.

Paint over paint works: later shapes lie on earlier ones (up to six coats). Colours and coats cost nothing; every further
finish or `wear` value is a draw call.

- `lettering('RAISE', 1.05, '#c9502e', { style: 'solid' · 'stencil' · 'triple' · 'outline', weight, align })`: our own
  display face, capitals and digits; at any size it stays sharp.
- `heightScale({ from: 0, to: 5, color })`: ticks and numbers.
- `A.stripes('nesw', { colors, y, w: [0.24, 0.5] })`: 1970s bands that climb over the doors of the room and grow along the
  other walls. Doors that belong to a neighbour's `RoomSpec`: `doors: { n: [{ at, width, top }] }`.
- `A.anamorph(eye, look, shapes)`: the drawing stands in the air at `look` as seen from `eye` and is projected onto
  walls, floor, ceiling and columns. It closes only at that point. Put `eye` at 1.62 m.

## 4. Limits (art bible §3)

- Below 2.4 m nothing stands more than 3 cm off the wall; the defaults keep to it. Pegboard shelves, bulkheads, picture
  lamps, washers and globes are deeper: above 2.4 m, or behind furniture with a collider.
- Ceiling pieces end 0.6 m below the ceiling, except lamps, trusses and services in tall rooms: keep those out of the
  volume a solution uses to grow a prop.
- Budget of a rich room: 60 k triangles (after the refinement for vertex light) and 12 more draw calls.
  `solveArch(def).stats` lists triangles per kind. Expensive: `ceilingSlats` and `slats` over long walls (pitch!),
  `deck`, `trusses`, `panelling` with small pitch. Cheap: `field`, `floor`, `inlay`, paint, `moulding`.
- Never put a piece in front of a plate console, a beam housing or a door: they are kept free, your `s` / `y` need not.

## 5. Per-face finishes on solids

`SolidDef.finish` works without any arch piece: one finish, or one per face (`{ pz: 'brick', py: 'terrazzo' }`; `px` is the
face that looks to +x). `finishRoom(solids, A, skin)` in `src/levels/arch.ts` sets it on every solid around a room,
including mezzanine edges. Glass, sky windows, light panels, voids and hazard stripes keep their look.

## 6. A start for each department

Starting points, not rooms: `A` is the `ArchRoom`, `x0 … z1` its box, `h` its height. Narrow them with `s` and `y`, then add
furniture, signs and light.

```ts
// SC-101 open plan: pale concrete, felt baffles, black lines of light, a path of brass in the carpet
const openPlan = [
  A.skin({ floor: { name: 'carpetPatch', tint: '#3f7f86' }, ceiling: { name: 'paintedConcrete', tint: '#e9e4d8' }, walls: 'plaster' }),
  A.top({ kind: 'baffles', along: 'x', shape: 'wave', colors: ['#e2725b', '#1f6f66'], pitch: 0.6, len: 2.4 }),
  A.pendantGrid('linear', 2, 3, { along: 'z', size: 2.4, mat: 'paint#17181a' }),
  A.add({ kind: 'inlay', pattern: 'perspective', mat: 'brass', at: [x1 - 2, z0], size: 3 }),
  A.paint('w', [(z0 + z1) / 2, 0.4], [lettering('101', 2.2, '#e2725b', { align: 'c', weight: 0.26 })]),
];
// SC-102 loft: whitewashed brick, trusses, festoon, the bar that keeps rising
const loft = [
  A.skin({ floor: 'herringbone', walls: 'brickWhite', ceiling: { name: 'plywood', tint: '#a87c50' } }),
  A.top({ kind: 'trusses', mat: 'oak#a9825a', span: 'x', type: 'queen', every: 3, h: 0.9, purlins: 4 }),
  A.wall('e', { kind: 'surround', style: 'brick', to: 'windows' }, { kind: 'glazing', mat: 'paint#1c1f22', cols: 4, rows: 5 }),
  A.pendants('cluster', [[0, -5]], { drop: 1.4 }),
  A.paint('w', [-6, 0], [heightScale({ from: 0.5, to: h - 1, step: 0.5, color: '#22313a' })], { mode: 'surface', wear: 0.35 }),
];
// SC-103 shipping floor: stripes over the doors, glazed brick, deck, crane
const shipping = [
  A.skin({ floor: 'quarry', walls: { name: 'plaster', tint: '#efe3c8' } }),
  A.dado('all', { h: 1.4, finish: 'glazedBrick', railMat: 'paint#5b2e1c' }),
  A.stripes('nesw', { colors: ['#5b2e1c', '#cf5a26', '#d9a02b'], y: 1.55, w: 0.24, gap: 0.05 }),
  A.top({ kind: 'deck', mat: 'paint#cfc8b4', along: 'x' }, { kind: 'crane', mat: 'paint#e2a51d', along: 'z', at: 0 }),
  A.add({ kind: 'columns', style: 'bands', mat: 'paint#efe3c8', bands: [{ y: [0, 1.3], mat: 'paint#e2a51d' }] }),
];
// SC-104 sub-basement: board-marked concrete, flood line, coded pipes, caged lamps
const basement = [
  A.skin({ floor: { name: 'polishedConcrete', tint: '#8b8f8a' }, walls: 'boardConcrete', ceiling: 'boardConcrete' }),
  A.paint('w', [(z0 + z1) / 2, 1.42], [{ t: 'rect', x: z0 / 2, y: 0, w: z1 - z0, h: 0.05, color: '#2e7d4a' }], { wear: 0.5 }),
  A.wall('ew', { kind: 'wallLight', type: 'bulkhead', every: 4, h: 2.5, glow: { color: '#ffc27a', flux: 20 } }),
  run('pipe', [[x0 + 0.3, h - 0.5, z0], [x0 + 0.3, h - 0.5, z1]], { n: 3, r: 0.07, mats: ['paint#2f6f73', 'paint#a63a2a', 'paint#c8a02c'], hang: h, valves: [3], band: '#ffffff' }),
];
// SC-105 archive: oak wainscot, green walls, vault of slats, medallion
const archive = [
  A.skin({ floor: 'herringbone', walls: { name: 'plaster', tint: '#2c4a3e' } }),
  A.wall('nesw', { kind: 'panelling', mat: 'oak#b98a5a', style: 'raised', y: [0, 2.2], rows: [1, 2.4], cap: 'oak#b98a5a' }),
  A.wall('nesw', { kind: 'piers', mat: 'oak#b98a5a', style: 'fluted', every: 3.6, capital: 'oak#b98a5a' }),
  A.top({ kind: 'ceilingSlats', mat: 'oak#b98a5a', along: 'x', vault: 0.5, pitch: 0.16 }),
  A.add({ kind: 'inlay', pattern: 'medallion', mat: 'brass', mat2: 'marble#3c5a4c', mat3: 'marble#d9cdb4', at: [0, -5], size: 1.6 }),
];
// SC-106 server hall: seams of light in the raised floor, open cells, trays
const servers = [
  A.skin({ floor: { name: 'raisedFloor', tint: '#5a6472' }, walls: { name: 'blackSteel', tint: '#7f8ea6' }, ceiling: { name: 'smoothCeiling', tint: '#1b2230' } }),
  A.add({ kind: 'strip', on: 'floor', w: 0.03, lines: [[x0 + 2.4, z0, x0 + 2.4, z1], [x1 - 2.4, z0, x1 - 2.4, z1]], glow: { color: '#6fb8ff' } }),
  A.top({ kind: 'cells', mat: 'paint#1c222c', cell: 0.6 }),
  run('tray', [[0, h - 0.7, z0], [0, h - 0.7, z1]], { hang: h, cables: ['#2446c8', '#1b2f7a', '#3f6bd8'] }),
];
// SC-107 clean room: white disc with hazard rays, ring of light, tiles to the shoulder
const lab = [
  A.skin({ floor: { name: 'epoxy', tint: '#eef1f2' }, walls: 'boardConcrete' }),
  A.dado('nesw', { h: 2.1, finish: { name: 'zellige', tint: '#e8f1f0' }, railMat: 'steel' }),
  A.paint('floor', [0, -5], [{ t: 'circle', x: 0, y: 0, r: 2.4, hole: 2.2, color: '#e2a51d' }, { t: 'hazard', x: -1, y: -2.9, w: 2, h: 0.25, color: '#e2a51d' }]),
  A.pendants('ring', [[0, -5]], { size: 2.4, drop: 0.6, glow: { color: '#dff0ff', flux: 80 } }),
];
// SC-108 studio: the drawing closes only from the eye point
const studio = [
  A.skin({ floor: 'polishedConcrete', walls: { name: 'plaster', tint: '#f3eee4' } }),
  A.anamorph([-1, 1.62, z1 - 1.4], [1, 1.8, z0 + 2], [{ t: 'circle', x: 0, y: 0.4, r: 2, color: '#e8467c' }, { t: 'circle', x: 2, y: 0, r: 1.5, hole: 1, color: '#2446c8' }]),
  A.wall('e', { kind: 'pegboard', s: [-9.5, -7], y: [0.9, 2.6] }),
];
// SC-109 power room: coffer with a cove, book-matched marble, compass in the carpet
const boardroom = [
  A.skin({ floor: { name: 'carpetPlush', tint: '#26344f' }, walls: 'limewash' }),
  A.top({ kind: 'coffers', mat: 'paint#e9e2d4', shape: 'round', grid: [1, 1], rib: 1, glow: { type: 'cove', flux: 4 } }),
  A.wall('n', { kind: 'field', finish: 'marbleGreen', size: [1.2, 1.5], book: true, joint: 'brass' }),
  A.wall('e', { kind: 'panelling', mat: 'walnut', infill: 'leather#6e2c25', style: 'padded', y: [0, 3], pitch: 1.1, rows: [1, 1, 1] }),
  A.add({ kind: 'inlay', pattern: 'compass', mat: 'brass', mat2: 'felt#8fa3bd', mat3: 'felt#c9b27a', at: [0, -5], size: 2.4 }),
];
// SC-110 atrium: white lattice, brass perspective grid that runs to the lift, concrete, timber soffit
const atrium = [
  A.skin({ floor: 'limestone', walls: 'boardConcrete' }),
  A.top({ kind: 'trusses', mat: 'paint#f1f0ea', span: 'x', type: 'tube', every: 2.4, h: 0.8, size: 0.09, purlins: 5 }),
  A.add({ kind: 'inlay', pattern: 'perspective', mat: 'brass', at: [0, z0], size: 5, w: 0.03 }),
  A.wall('w', { kind: 'slats', mat: 'oak', y: [2.6, h - 0.8], wave: 1, edge: 'brass' }),
];
```

## 7. Samples and tools

`src/game/arch/gallery.ts` has seven finished rooms (reception, loft, shipping floor, library, boardroom, bunker, studio);
`src/game/arch/catalog.ts` shows every piece in a labelled bay. Neither is part of the game.

```
node src/game/arch/build-gallery.mjs --out DIR --build                      private build with the samples
scripts/gfx/slot.sh node src/game/arch/build-gallery.mjs --out DIR --decor  furniture models for them
scripts/gfx/slot.sh node src/game/arch/build-gallery.mjs --out DIR --bake draft --levels sc-901
scripts/gfx/slot.sh node src/game/arch/build-gallery.mjs --out DIR --shots --levels sc-901 --w 960 --h 540 --aa 2
   … --extra src/game/arch/catalog.ts --views src/game/arch/catalog.views.json --levels sc-911,sc-912,sc-913   the catalogue
ARCH_STATS=1 npx vitest run --silent=false tests/arch.test.ts tests/arch-static.test.ts   triangles, meshes, patches per room
```

### For maintainers

| file | |
|---|---|
| `mesh.ts` | sink, pens, bevelled boxes, swept profiles, tubes, lathes, plates |
| `surface.ts` | a face of a room minus openings, solids, signs: `Face.region()`; `Region` = set of rectangles |
| `skin.ts` | patches and paint on the faces of solids, with the atlas of `src/lighting/layout.ts` |
| `ctx.ts` | what a piece gets; claims for `src/game/detail` |
| `walls openings ceilings services lamps floors graphic font profiles` | the pieces |

Lamps are drawn with the unlit slot `glow` and light the bake through invisible quads (`ctx.emit`), so brightness on
screen and flux are independent. Anything added to `ArchDef` needs an entry in `BUILD` (`index.ts`), a bay in
`catalog.ts` and a line here.
