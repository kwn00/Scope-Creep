# Scope Creep — graphics production pipeline

This document is the contract between everybody who touches graphics. `docs/SPEC.md` stays the contract
for gameplay. If the two disagree about gameplay, SPEC.md wins. Designing a level? Start with `docs/LEVEL_KIT.md`.

## 0. Goals and hard rules

**Goal.** Frames that could be mistaken for a commercially released first-person puzzle game: believable
light, rich materials, real models, clean edges, considered composition. Not "a WebGL demo".

**Why the old look read as a prototype** (do not reintroduce any of these):

1. The "sun" passed through roofs and lit every interior evenly; ceiling panels emitted no light.
2. No indirect light: walls and floors were flat colour, no falloff, no bounce, no soft contact.
3. One environment probe per level, so reflections never matched the room.
4. Weak texture detail, visible aliasing and shimmering on thin edges.
5. Floating objects (coffee machine, plant), objects with no visible support.

**Hard rules**

- Gameplay is frozen: colliding solids, props, plates, doors, beams, fields, exits, illusions, hints, spawn,
  killY and solutions never change. `tests/gameplay-freeze.test.ts` compares them with the baseline.
- Everything is original work made by scripts in this repo. No third-party art, no imitation of a specific
  existing game's characters, art, levels or look.
- Every asset has a fallback. A missing or failed download must never break a level: the old procedural
  path (textures, decor, dynamic lights) stays as the fallback.
- WebGL2 on ANGLE/Metal and ANGLE/D3D11 are the targets: **at most 16 texture samplers in any fragment
  shader**, no extensions that are not in core WebGL2 without a fallback.
- Visual-only geometry never collides. Thin cladding on walls stays ≤ 3 cm proud of the collider within
  reach of the player (below 2.4 m); above that it is free.
- The forced-perspective mechanic needs readable depth cues: a held or dropped prop always shows a soft
  shadow / occlusion where it touches or hovers over a surface.

## 1. Art direction

Realistically lit, slightly stylised corporate satire. Warm neutrals (off-white plaster, pale oak, warm grey
carpet, polished concrete) with a few confident accents (teal, coral, mustard, navy). Real materials with
wear, edge highlights and texture at arm's length.

| preset     | story |
|------------|-------|
| `office`   | Late morning. Sun shafts enter through windows and land as bright patches. Panels are neutral-warm area lights. Cool sky fill near windows, warm bounce from wood. |
| `evening`  | Golden hour. Low warm sun rakes across rooms. Most panels are dim or off; practical lamps, screens and neon carry the interior. City lit outside. |
| `basement` | Pools of cool fluorescent light with real darkness between them, warm practicals, visible light cones in the haze, damp polished concrete. |
| `atrium`   | Big daylight from the glass roof, long soft gradients, crisp sun patches, planting. |

Values: a mid-grey wall sits near 0.35–0.5 display luminance, a sun patch is 2–3 stops above the room, the
darkest corners stay readable (never crushed to black where the player must navigate).

## 2. Asset layout

```
public/gfx/basis/                    Basis transcoder (copied from three/examples/jsm/libs/basis)
public/gfx/tex/<set>.<map>.ktx2      material texture sets (map = albedo | normal | orm | emissive | height)
public/gfx/decor/<levelId>.glb.gz    that level's decor templates (Blender), quantised, meshopt, gzip
public/gfx/props/                    hero props (Blender)
public/gfx/elements/                 relief maps of plates, doors, paper (tools/blender/elements/maps.py)
public/gfx/bake/<levelId>.scb        baked lighting (codec: src/lighting/codec.ts)
public/gfx/manifest.json             every file with size and hash; what is not listed does not exist
tools/                               offline tools (Rust light baker, Blender kit, texture generators)
scripts/gfx/                         node drivers for the tools
```

Budgets: each level ≤ 5 MB decor and ≤ 5 MB baked light on top of the shared textures and props, everything together ≤ 130 MB. Files are served
immutable-cached, so names carry a version query (`?v=<hash>` from `public/gfx/manifest.json`).
§9 has the numbers of the current build.

`src/assets/index.ts` owns loading: `assetUrl()`, shared `KTX2Loader` / `GLTFLoader`, and a **preloader
registry**. Downloads are tried three times. Whoever remembers a failure asks `wasUndelivered(path)` first: the network's fault is forgotten with
the next level. Baked light and models are compared with the manifest: hosting ignores the version in the address, so a page that was open during an
update of the site gets files that do not fit its code. It then reloads itself behind the shut lift doors, straight into the same level.
A module that needs files for a level calls `registerPreloader(name, (def, quality) => Promise)`.
`Game.prepare(def)` awaits all of them before the synchronous `Game.load(def)`. Preloaders never reject:
they log and leave the module on its fallback.

## 3. Lighting model

Units follow three.js: directional light irradiance = `color × intensity × cosθ`; point light irradiance =
`color × intensity / d²`; Lambert outgoing radiance = `albedo / π × irradiance`; emissive = radiance.

| light | direct diffuse | indirect | specular |
|-------|----------------|----------|----------|
| Sun   | realtime, soft shadow map covering the whole level, **roofs and walls block it**, glass passes it | baked | realtime + reflection probes |
| Sky through windows / skylights | baked | baked | reflection probes |
| Ceiling panels, neon, screens, lamps (emissive geometry) | baked | baked | reflection probes |
| `LightDef` points and `visual.lights` | baked | baked | reflection probes |
| Element glows (plates, doors, lasers) | realtime, small, additive | – | – |

Receivers, tagged by `mesh.userData.gi`:

- `'lightmap'` — static architecture. Second UV set in attribute `uv1`, one lightmap atlas per level.
- `'vertex'` — static decor, detail, sign boards, door frames… Per-vertex baked light.
- `'volume'` — anything that moves (props, doors, held prop). Samples the level's light volume. Props that join a
  running level (the reward of a solved illusion) are picked up by `LevelLighting.update()`; anything else that is
  added to the level root after `bind()` has no baked light and renders black.
- `'none'` — unlit / emissive / transparent.

**Quantity stored everywhere:** `L0` = irradiance / π for the surface normal (so outgoing diffuse =
`albedo × L0`), linear RGB, HDR; and `L1` = a world-space vector, luminance-weighted mean incident
direction scaled by directionality, components in [-1, 1]. A bumped normal `n` against geometric normal `ng`
uses `L0 × max(0, 1 + k·dot(L1, n)) / max(ε, 1 + k·dot(L1, ng))`, k = 1.0–1.5. The volume stores for each
cell the direction-averaged `L0` and the `L1` vector, evaluated as `L0 × (1 + k·dot(L1, n))`.

**Dynamic objects under baked light.** Props are OBBs / spheres. Baked receivers multiply their baked
diffuse by (a) analytic ambient occlusion and (b) an analytic soft shadow along the local `L1` direction,
from the nearest dynamic props (uniform array, ≤ 8). No extra shadow maps.

**Reflections.** One box-projected prefiltered probe per zone (`visual.zones`, else derived from the
level bounds), captured after the level is lit, chosen per fragment. Probe specular is multiplied by a
normalisation term from the local baked `L0`, so dark corners do not reflect a bright room. The sharp levels of a probe are filtered down
from the picture (`foot` in `probes.ts`), never sampled: glass and mirrors magnify them, and a tube would come back as a row of dashes. Screen-space
reflections (high / ultra) refine it on glossy surfaces. The picture of a probe is cut off at the brightness of a lamp before its mipmaps
are made (`probeCeiling`): one wild texel would otherwise tint a whole room.

**Translucency.** Leaves, lamp shades, curtains, banners, paper let light through, in the baker and at runtime: by material name
(`src/lighting/translucency.ts`) or `material.userData.translucency` (0…1).

**Lamps.** `visual.lights` have a photometric `profile` (`flood spot scallop par bulkhead ring gobo blinds`) and, for spots, a visible
cone (`beam`). Lamp decor is raised to the flux in `LAMP_FLUX` (`src/lighting/export.ts`).

**All tiers use the bake**, including `low` (it replaces work, it does not add any).

**Presets.** What changes a bake is in `src/lighting/presets.ts` (sun, sky, panel colour and power, how many
panels are lit): change it, bake again. What does not is in `src/art/environment.ts` (exposure key, brightness
of the view outside, grade, haze, shafts). Auto exposure works around `autoKey`; keep the two in step: a
brighter bake with the same key looks the same, only the sun-to-room ratio and the windows change. The ratio is
what decides whether a sun patch keeps its texture; a printed sign in the sun must stay readable.

## 4. Bake pipeline

`node scripts/gfx/bake.mjs [levelId…] [--quality preview|draft|final|ultra]` (no ids: the ten campaign levels; name
`sc-000` to include the dev level). `final` is the default and what ships; `draft` is for judging a change.

1. Build the app, open it headless with `?test=1&bake=1`, load each level.
2. `src/lighting/export.ts` → `window.__scopeBake.export()` returns the scene (below).
3. `tools/lightbaker` (Rust, multithreaded BVH path tracer, denoised) writes raw float arrays.
4. `scripts/gfx/pack.mjs` encodes them with `src/lighting/codec.ts` → `public/gfx/bake/<levelId>.scb`. The codec ends in an
   adaptive range coder (`src/lighting/entropy.ts`), a quarter smaller than deflate. Files from before it are still read;
   `node scripts/gfx/repack.mjs` rewrites them without a new bake and compares every value.

Export format, `scene.json` + `scene.bin` (little endian; every array is `{ offset, count }` in elements):

```ts
interface BakeScene {
  version: 1; levelId: string; geomHash: string;
  bounds: { min: Vec3; max: Vec3 };
  lightmap: { width: number; height: number };              // atlas size in texels
  materials: Array<{
    name: string; albedo: Vec3; emissive: Vec3;             // linear; emissive = radiance
    transmission: Vec3;                                     // [0,0,0] opaque; glass ≈ [0.85,0.9,0.88]
    twoSided: boolean;
  }>;
  meshes: Array<{
    name: string; role: 'lightmap' | 'vertex' | 'occluder';
    position: Ref; normal: Ref; uv1?: Ref; index: Ref;      // f32×3, f32×3, f32×2, u32
    material: Ref;                                          // u16 per triangle
    vertexOffset?: number;                                  // role 'vertex': first slot in the level's vertex stream
  }>;
  sun: { toSun: Vec3; irradiance: Vec3; angularRadius: number };
  sky: { zenith: Vec3; horizon: Vec3; ground: Vec3 };       // radiance seen by rays that leave through openings
  lights: Array<{ kind: 'point' | 'spot' | 'rect'; pos: Vec3; dir?: Vec3; right?: Vec3; size?: [number, number];
                  color: Vec3; intensity: number; angle?: number; penumbra?: number; radius?: number }>;
  volume: { min: Vec3; max: Vec3; dims: [number, number, number] };
}
```

`skyWindow` solids are painted backdrops behind openings: the exporter marks them as *portals* (material
name `skyWindow`): a ray that hits one sees the sky function, and the sun passes through them.

Raw baker output, little-endian f32 in `.bake/<levelId>/`: `lm_l0.f32` (w×h×3), `lm_l1.f32` (w×h×3),
`lm_valid.u8`, `vtx_l0.f32` (n×3), `vtx_l1.f32` (n×3), `vol_l0.f32` (x·y·z×3, x fastest then y then z),
`vol_l1.f32`, `vol_valid.u8`, `report.json` (timings, mean / percentile luminance).
Sun **direct** is not in any of them (it is realtime); sun bounce is.

`geomHash` is informative. What counts is `layoutHash` (the lightmap layout: visible solids) and, per mesh, vertex
count and bounds of the `vertex` receivers. A wrong layout hash logs one warning and the level falls back to
dynamic lighting; a single mesh that does not match falls back to the light volume. `npm test` checks the layout
hash and `defHash` (everything in the definition that changes light) and fails when a campaign level's bake is
stale.
Since `BAKE_REVISION` 2 every bake also stores what went into it (`src/lighting/inputs.ts`): resolved preset, finishes, mean colours
of the texture sets, hash of the decor file, revision of exporter and baker. The test names what changed. Raise
`BAKE_REVISION` when the exporter or the baker changes the light. All bakes in one release must have the same revision.
`defHash` rounds numbers to 0.01 mm: sines and roots differ in the last digits between engines.
The atlas keeps two texels round every chart and starts charts on even ones, because colour is stored at half resolution (`PAD` in `layout.ts`).
In the baker point lights and spots are weighed exactly for every receiver instead of going through the light tree (`sample_delta` in
`lights.rs`): lamps that point elsewhere cost no samples. Vertices that are brighter or darker than all their neighbours on the same surface are
brought back to them. A mesh with invalid numbers stops the bake and is named.
Sign fields `finish`, `mount` and `tint` are not part of it: bake again when a neon sign changes its colour.

## 5. Level visuals

```ts
interface VisualDef {
  zones?: { min: Vec3; max: Vec3; probe?: Vec3 }[];         // rooms, for reflection probes
  sun?: { azimuth?: number; elevation?: number; intensity?: number; color?: string };
  sky?: number;                                             // multiplier on sky radiance
  panels?: number;                                          // multiplier on ceiling-panel emission
  exposure?: number;                                        // multiplier
  volumetric?: number;                                      // multiplier on haze / shafts
  lights?: BakedLightDef[];                                 // bake-only lights, no runtime cost, no cap
  grade?: GradeDef;                                         // look of the picture, no new bake
  arch?: ArchDef[];                                         // architecture on the solids (docs/ARCH_KIT.md)
}
```

`GradeDef` (all optional, relative to the preset): `contrast saturation bloom vignette` (multipliers), `warmth tint` (−1…1), `shadows
highlights` (css, near white), `adapt` (0…1), `haze { density color base falloff }`, `mist { floor height density color }`, `dust`. In the engine
`GradeParams.contrast` is a slope in stops around `pivot`, 1 = none (`src/render/tonemap.ts`, `grade.ts`).

## 6. Decor and props (Blender)

`tools/blender/` is a parametric model kit: a generator per decor kind receives the exact size, variant and
detail and builds the mesh at that size (bevelled edges, weighted normals, real thickness, believable
construction). `node scripts/gfx/decor.mjs [levelId…]` reads the level definitions, builds each unique
template a level uses and writes `public/gfx/decor/<levelId>.glb.gz`. Runtime key = kind, variant, size (cm).
`--check` only lists what is stale or missing, `--kind <name>` rebuilds one kind; templates are cached by a hash of
the generator source, so a full run after a small change takes under a minute.
A template missing from the GLB falls back to the procedural model.

Meshes carry `position, normal, uv, color`; the glTF material name is the runtime **slot** (§7). UVs of tiled
slots are in metres. Slot `atlas:<rect>` has 0‥1 UVs and is mapped to the printed / screen atlas at runtime.

## 7. Materials

Big static meshes are drawn in pieces (`src/render/chunks.ts`): about 4000 triangles each, cut along the level's walls. Every
frame each piece is tested against the view and against a small depth picture of the walls and shut doors, drawn on the CPU
(`src/render/occlusion.ts`, about 0.1 ms), and picks one of three levels of detail. What is left of a material goes out as one
multi-draw with one set of uniforms, nearest first. Decor thus costs what is seen, not what is placed. For a level designer this
means: closed walls and doors save work, windows between rooms do not, and a piece is never cheaper than its material.

Pieces and levels of detail are worked out in workers (`lod.ts`, `lod.worker.ts`) and remembered in the browser; until they are
there the mesh is drawn whole. Coats of paint are never cut: they write no depth, only the order of their triangles tells which
is on top. The simplifier locks vertices where two colours meet, small lettering and curved labels, so printed
things keep their outline.

Texture sets are generated offline (`tools/textures`), 1024² or 2048², KTX2 (UASTC normals, ETC1S or UASTC
colour) with mipmaps, tileable, metric (`tools/textures/sets.json` records metres per tile). World materials
(`MaterialName`) and decor slots both draw from them.

### Slots

The complete slot vocabulary shared by the Blender kit (glTF material names), `src/art/decor/materials.ts`
(runtime materials) and `tools/textures` (texture sets). All are tinted by the vertex colour (linear) unless
noted; `u` follows the grain / brushing direction. Texture sets are authored near-white where a tint applies.

| slot | surface | metres per tile |
|------|---------|-----------------|
| `paint` | powder coat / satin lacquer, fine orange peel | 0.5 |
| `plastic`, `rubber`, `gloss` | fine-grain moulded plastic, matte rubber, glazed ceramic / glossy plastic | 0.25, 0.25, 0.5 |
| `fabric`, `boucle`, `velvet`, `felt` | plain-weave wool upholstery, bouclé, velvet, pressed acoustic felt | 0.3, 0.3, 0.5, 0.6 |
| `leather` | full-grain leather, soft creases | 0.4 |
| `oak`, `walnut`, `birch`, `ply` | real-wood veneers with visible figure (untinted unless darkened), plywood edge layers | 1.2, 1.2, 1.2, 0.3 |
| `metal`, `steel`, `chrome`, `brass` | brushed, galvanised spangle, polished, satin brass | 0.5, 0.8, –, 0.5 |
| `stone`, `marble`, `terrazzo`, `concrete` | quartz worktop, veined marble, terrazzo chips, smooth cast concrete | 0.8, 2.0, 1.2, 2.0 |
| `cardboard`, `corrugated`, `paper`, `cork` | kraft liner, flute edge, uncoated paper, cork | 0.6, 0.1, 0.3, 0.5 |
| `perf`, `mesh`, `louver` | perforated sheet (alpha), chair mesh (alpha), blind slats | 0.1, 0.05, 1 slat |
| `rug` | rug designs by variant, 0‥1 UV over the rug | – |
| `leaf`, `soil` | foliage (alpha, two-sided, translucent), potting mix | atlas, 0.4 |
| `clear`, `frost` | tinted clear glass / acrylic, frosted glass | – |
| `glow` | unlit HDR vertex colour (blooms, emits in the bake) | – |
| `atlas:<rect>` | printed / screen atlas rect, 0‥1 UV (not tinted) | – |

The older slot names `wood` (= `oak`) and `blob` stay valid for the procedural fallback models.

## 8. Test mode and verification

- `?test=1` renders only on `__scope.render()` / `load()`. Temporal effects must converge inside that call
  (accumulate jittered sub-frames with a static camera), so screenshots are deterministic.
- `node scripts/e2e.mjs` must pass 11/11 with zero console errors and unchanged sim times.
- No GPU is available where this is built: verify looks with SwiftShader, verify cost by counting (draw
  calls, triangles, samplers, target sizes, shader instruction estimates) and keep adaptive quality working.

Tools for that (all take `--dist <dir>`; build with `npx vite build --outDir <dir>`, never two at a time into `dist`):

- `node scripts/gfx/level.mjs <level>` the whole loop of a designer in a private folder: build, models, bake, pictures, publish.
- `node scripts/gfx/shots.mjs --dist <dir> --out <dir> --levels sc-101 [--only spawn,desk] [--q high,low] --sheet`
  renders fixed views of a level (`scripts/gfx/views.json`), reports draw calls / triangles per view and the
  sampler count of every shader program. `--at "name:x,y,z,yaw,pitch;…"` looks from anywhere.
- `node scripts/gfx/motion.mjs --dist <dir> --out <dir> [--only name,…] [--q …] [--scale 0.7] [--tiles <earlier out>]` what a
  player sees from one frame to the next: real temporal pipeline along camera paths, measured against a supersampled
  reference (§12). About 5 minutes per path.
- `node scripts/gfx/cost.mjs --dist <dir> [--levels …] [--q …] [--top] [--files]` GPU memory, download size and load time per
  level; `--top` names the biggest textures, `--files` lists the texture files and which of them nothing draws with.
- `node scripts/gfx/frame.mjs --dist <dir> [--levels …] [--views …] [--sizes 1920x1080,2560x1440] [--dpr 2] [--md]` takes one
  frame apart: passes, draws, uniforms, overdraw, main thread, allocations. `--md` prints the tables of §9.
- `node scripts/gfx/startup.mjs --dist <dir> [--levels …] [--title] [--profile] [--memory]` the first minute of a player: when things
  appear, every main-thread task over 50 ms, the frames of the first seconds, memory of the browser.
- `node scripts/gfx/compare.mjs --a <dir> --b <dir> [--levels …] [--hidden]` the same views from two builds, with the difference;
  `--hidden` draws what the culling left out in red and counts the pixels that should have been there.
- `node scripts/gfx/governor.mjs [--svg file]` and `adapt.mjs --dist <dir>` how the resolution follows made-up machines: in
  the simulator, and in the running game with a made-up GPU time.
- `node scripts/gfx/robust.mjs --dist <dir>` starts the game on browsers that lack something (WebGL2, float targets, big textures,
  workers …) and takes its context away.
- `node scripts/gfx/repack.mjs [--check] [--dir <dir>]` rewrites baked light files in the smaller coding, lossless.
- `node scripts/gfx/moments.mjs --dist <dir> --out <dir> [--scenes grow,release] [--cost]` plays the moments of play (§11) and
  saves each one as a sheet of consecutive frames. `--list` names the scenes.
- `node scripts/gfx/check-support.mjs --dist <dir> [--levels …]` casts rays from every decor item: lists what floats
  or stands on less than half of its feet. Known false positives: pipes in a pit, planters sunk in a trough.
- `python tools/blender/backfaces.py [kind …]` finds parts of models that are inside out (the engine does not draw them).
- `node scripts/e2e.mjs [levelId…] --shots [--q low|medium|high|ultra] --dist <dir> --out <dir>` plays the solutions.
- `npx vitest run tests/gameplay-freeze.test.ts` proves gameplay data is unchanged. Never update its snapshots.
- `npx vitest run tests/walkable.test.ts` moves a player and small props through every level with its furniture, without pictures: names places where
  one hangs and corners that swallow a prop.
- `node scripts/gfx/manifest.mjs [--root <dir>]` must run after any file under `public/gfx` changes (loaders skip
  files that are not in the manifest). The bake, decor, props and textures scripts do it themselves.

SwiftShader screenshots at `high` take 5–20 s each; run long jobs in the background and at most two or three
at once (four cores).

Order after a change: decor / props / textures → `bake.mjs` → `npx vitest run` → build → `shots.mjs --sheet` → `e2e.mjs`.

## 9. Budgets and where the current build stands

Budget at `high`: at most 450 draw calls and 1.6 M triangles in any view (summed over all passes, shadow map
included), 16 samplers in any fragment shader, 700 MB of GPU memory at 1080p, 25 MB cold download per level, of which 5 MB decor
and 5 MB bake.

All ten levels in their redesigned form, one generation of bakes (`BAKE_REVISION` 4):

| Level | Draw calls, worst fixed view | Triangles, worst fixed view | GPU memory at 1080p | Level download | of which decor | of which bake |
|---|---|---|---|---|---|---|
| sc-101 | 253 (o-south) | 0.59 M (o-north) | 605 MB | 23.4 MB | 4.4 MB | 3.0 MB |
| sc-102 | 237 (hero-loft) | 0.74 M (hero-cleared) | 496 MB | 22.1 MB | 3.5 MB | 2.2 MB |
| sc-103 | 182 (hall-sw) | 0.39 M (hall-n2s) | 475 MB | 17.3 MB | 2.5 MB | 1.8 MB |
| sc-104 | 161 (trench-back) | 0.47 M (trench-back) | 416 MB | 18.3 MB | 2.8 MB | 2.5 MB |
| sc-105 | 274 (hero-hall) | 1.09 M (hero-hall) | 557 MB | 23.5 MB | 3.9 MB | 3.3 MB |
| sc-106 | 255 (lobby-east) | 0.75 M (hero-vaulting) | 583 MB | 22.3 MB | 2.9 MB | 3.2 MB |
| sc-107 | 260 (bay-sw) | 0.83 M (bay-sw) | 557 MB | 20.8 MB | 3.4 MB | 2.6 MB |
| sc-108 | 334 (hero-studio) | 0.80 M (hero-studio) | 555 MB | 22.3 MB | 2.7 MB | 2.1 MB |
| sc-109 | 231 (hero-from-stage) | 0.52 M (ne) | 508 MB | 20.0 MB | 2.2 MB | 1.7 MB |
| sc-110 | 315 (spawn) | 0.76 M (spawn) | 634 MB | 22.5 MB | 4.0 MB | 4.1 MB |

Fixed views are those of `views.json` at 1280×720; at most 14 samplers in any shader. The engine round on speed had taken 24 to 78 MB of
memory and 0.7 to 3 MB of download off every level before the redesigns filled part of that again. What it did to single views, measured with the
levels as they were then:

| View | Draw calls | Triangles | Difference to the build before (mean of 255) | to the untouched geometry: before → now |
|---|---|---|---|---|
| sc-101 r-waiting | 157 → 153 | 426 k → 165 k | 0.08 | 0.06 → 0.04 |
| sc-101 o-west | 143 → 116 | 312 k → 220 k | 0.56 | 0.54 → 0.15 |
| sc-101 l-lobby | 121 → 107 | 169 k → 92 k | 0.32 | 0.37 → 0.14 |
| sc-101 hero-aisle | 297 → 248 | 785 k → 436 k | 0.15 | 0.10 → 0.10 |
| sc-101 hero-trophies | 154 → 138 | 213 k → 139 k | 0.33 | 0.30 → 0.06 |
| sc-106 lobby-south | 122 → 134 | 285 k → 163 k | 0.09 | 0.05 → 0.06 |
| sc-106 lobby-east | 330 → 221 | 895 k → 292 k | 0.12 | 0.03 → 0.10 |
| sc-106 server-aisle | 254 → 185 | 585 k → 634 k | 0.26 | 0.26 → 0.07 |
| sc-106 vault-north | 130 → 120 | 154 k → 106 k | 0.28 | 0.28 → 0.03 |
| sc-106 vault-mf | 149 → 153 | 253 k → 159 k | 0.08 | 0.05 → 0.08 |
| sc-110 rc-ne | 157 → 160 | 354 k → 164 k | 0.15 | 0.04 → 0.14 |
| sc-110 atrium | 388 → 244 | 837 k → 403 k | 0.36 | 0.22 → 0.31 |
| sc-110 l1-west | 294 → 231 | 802 k → 390 k | 0.11 | 0.09 → 0.12 |
| sc-110 l2 | 227 → 196 | 552 k → 299 k | 0.14 | 0.17 → 0.15 |
| sc-110 deck | 247 → 197 | 524 k → 184 k | 0.14 | 0.06 → 0.15 |

GPU memory is every texture, render target and buffer allocated at 1920×1080. Downloads are cold-cache; levels share most
textures and props. The app itself adds 2.9 MB. (1 MB = 2^20 bytes.) Memory that a level
leaves behind when the next one comes: none (buffers grew by 3 MB per level before).

1280×720, everything drawn in a frame counted; opened side by side the pictures cannot be told apart, except that small print the old levels of
detail had dropped is back. "Untouched geometry" is the same build with every mesh whole (`?test=1&pieces=off`,
`compare.mjs --ref`): the simplified levels of detail are judged against that, not against an older build with errors of its own. No fragment
shader used more than 14 samplers when that was last counted (`shots.mjs`). `compare.mjs --hidden` found no pixel missing behind walls in 545 places of
all ten redesigned levels.

### The frame at `high`

| pass | does | size | target | fetches / px | MP | M fetches | MB read | MB written | G ALU |
|---|---|---|---|---|---|---|---|---|---|
| opaque | G-buffer: colour, normal + depth, reflectance, probe light | 1920×1080 | RGBA16F ×2, RGBA8, R11G11B10F, D24 | 12–40 | 2.36 | 42.6 | 142 | 66 | 1.65 |
| half | depth, normal of one texel in four | 960×540 | R32F, RGBA16F | 3 | 0.52 | 1.6 | 8 | 6 | 0.01 |
| halfColor | colour for blurry reflections, mips | 960×540 | RGBA16F | 4 | 0.52 | 2.1 | 17 | 6 | 0.02 |
| ao | occlusion 3 × 4 × 2, contact shadow of the sun | 960×540 | RG8 | 26–34 | 0.52 | 14.5 | 60 | 1 | 0.22 |
| aoBlur | one direction | 960×540 | RG8 | 11 | 1.04 | 11.4 | 39 | 2 | 0.09 |
| ssrTrace | reflected rays, glossy pixels only | 960×540 | RGBA16F, R16F | 2 (rough) – 46 | 0.52 | 6.2 | 31 | 5 | 0.09 |
| ssrResolve | filter and history, glossy pixels only | 960×540 | RGBA16F | 1 (rough) – 73 | 0.52 | 9.8 | 62 | 4 | 0.13 |
| lighting | occlusion and reflections onto the colour | 1920×1080 | RGBA16F | 15 (rough) – 20 | 2.07 | 33.2 | 187 | 17 | 0.35 |
| transparent | glass, decals, light beams over it | 1920×1080 | RGBA16F | 3–20 | 0.08 | 0.8 | 3 | 1 | 0.03 |
| volumetric | haze and shafts, 14 steps | 960×540 | RGBA16F | 23 | 0.52 | 11.9 | 33 | 4 | 0.17 |
| volumetricBlur | one direction | 960×540 | RGBA16F | 14 | 1.04 | 14.5 | 87 | 8 | 0.07 |
| volumetricApply | haze over the picture | 1920×1080 | RGBA16F | 9 | 2.07 | 18.7 | 133 | 17 | 0.12 |
| taa | temporal resolve and upsampling | 1920×1080 | RGBA16F | 25–29 | 2.07 | 53.9 | 353 | 17 | 1.00 |
| bloomPrefilter | bright parts, log luminance | 960×540 | RGBA16F | 13 | 0.52 | 6.7 | 54 | 4 | 0.10 |
| bloomDown | six smaller levels | 480×270 … | RGBA16F | 13 | 0.17 | 2.2 | 18 | 1 | 0.01 |
| bloomUp | and back up | 30×16 … | RGBA16F | 9 | 0.69 | 6.2 | 50 | 11 | 0.03 |
| exposure | one texel | 1×1 | RGBA16F | 55 | 0.00 | 0.0 | 0 | 0 | 0.00 |
| output | sharpen, bloom, exposure, tone curve, grade, grain | 1920×1080 | canvas RGBA8 | 13 | 2.07 | 27.0 | 216 | 8 | 0.54 |
| **sum** | | | | | | **263** | **1492** | **179** | **4.6** |

View `hero-aisle` of sc-101. Fetches, bytes and ALU are counted from the shaders (`PASSES` in `frame.mjs`), before any cache and good to a
third; draws, sizes and overdraw are measured. Opaque surfaces lie 1.14 layers deep (1.39 before), transparent ones 0.04. In the other
sizes of the same view:

| screen | drawn | canvas | render targets | M fetches | GB read | MB written | G ALU |
|---|---|---|---|---|---|---|---|
| 1920×1080 | 1920×1080 | 1920×1080 | 156 MB | 263 | 1.5 | 179 | 4.6 |
| 2560×1440 | 2176×1224 | 2560×1440 | 218 MB | 386 | 2.3 | 250 | 6.8 |
| 1512×982, Retina | 2034×1321 | 2542×1651 | 229 MB | 410 | 2.4 | 260 | 7.2 |

What grows with the screen are the passes at the size of the canvas (taa, output); the rest stays within `maxPixels`.

Main thread, all of a frame's scripts with drawing switched off: 2.0 ms in sc-101 and 2.8 ms in sc-110 on one busy core of this machine (2.7 and
3.3 before), 100 kB allocated per frame (155 to 178 before). Most of what is left are the renderer's own uniform uploads and the physics binding.
A frame of `hero-aisle` sets 988 uniforms and uploads no buffer.

What went, because nobody saw it:

- Rooms behind walls and shut doors (§7). It saves draws, uniforms and vertices rather than pixels: those failed the depth test before.
- A second and third uniform set for pieces of the same material: one multi-draw.
- 16 MB of colour attachment on each 4096² shadow map that no shader ever read.
- Two material switches per frame for every two-sided pane: two meshes, one per side.
- Reflections of rough pixels: the first fetch ends the trace, the resolve and the composite's lookups.
- Every other light-volume lookup of the haze: its cells are half a metre wide.
- Programs thrown away and compiled again when the governor switched a feature: every variant exists before play begins.

What is *not* done every frame: the static half of the sun's shadow map (drawn once, copied when something moves near it),
reflections for rough pixels (first fetch decides), the light of a level, probes, the city outside (a cube, captured once), and
anything behind a wall or a shut door (`occlusion.ts`; niches are cut out of their walls first, `niches()` in
`staticWorld.ts`: a new kind of piece that opens a wall must be listed there, or what stands in it disappears).

**Frame time on a real GPU has never been measured.** The estimate for an M1 at `high` (header of `src/render/pipeline.ts`) is
counted from the shaders. That is why the game measures itself:

### Which tier, and how it adapts

- **Tier.** The name of the GPU gives a first guess (`quality.ts`). Behind the first loading bar `Game.calibrate()` times
  real frames (GPU timer query where the browser has one, otherwise a fence) and `autoTier.ts` picks the tier. A few small frames
  come first, and the best of them counts: a machine that is slow with those never gets a full one. The result is remembered per GPU
  and window size, apart from the settings; a choice of the player is never overruled. A level that ran at the bottom of its tier takes
  the tier below next time; a later visit may go up again, but only with plenty of room and never to a tier that failed in play.
- **Resolution.** `quality.ts` sets a budget of drawn pixels (`maxPixels`) and of shown ones (`maxOutput`). TAA fills the second from
  the first, so a dense display gets a sharp picture without paying for all of its pixels.
- **Governor** (`governor.ts`). Late frames decide that something changes, the GPU time decides what and how far: resolution first
  (down to 0.6), then reflections, ray-marched haze (the closed form that replaces it, also on `medium`, takes its light from the same volume:
  same colours, no shafts), fine occlusion. Without a GPU timer most frames have to be late, not just some, and for
  longer when all was well before: a page that stumbles is not a slow GPU. The rate of the display is learned while nothing is drawn (`idle()`): a
  slow machine on 144 Hz would never show it. Each further retreat doubles the wait before the next
  attempt to go up. Frames of a hidden tab, and the first ones after a pause or a load, do not count.

Traces of `node scripts/gfx/governor.mjs` (made-up machines, one to four minutes each; `--svg` draws them):

| machine | what happens |
|---|---|
| fast, 60 and 144 Hz, with hitches | nothing changes |
| 9.5 ms at 144 Hz | nothing: 72 steady frames at the full picture |
| 8.1 ms at 120 Hz | 0.90 after 3.2 s, which buys 120 frames |
| 27 ms, with / without timer | 0.60 after 0.4 s / 1.0 s, 60 frames; without a timer three attempts to go up in the first 18 s, then none |
| 17.5 ms, no timer | settles at 0.90; one or two attempts a minute |
| 60 ms, no timer | 0.60 after 0.9 s, all features off after 2.2 s |
| busy main thread, with / without timer | nothing / tries for 1.6 s, sees that it does not help, puts the picture back |
| energy saver (30 frames) | one try of 1.6 s, then the full picture |
| ten seconds of other load, with timer | 0.60 within half a second, full picture 2.4 s after it is over |
| the same without timer | 0.70 after 0.8 s, then 0.60; the full picture is back a minute after it is over |

The running game on made-up GPUs (`adapt.mjs`, sc-109, 25 seconds of play; the time given is that of a full frame at `high`, 1280×720). It ran on a
busy computer whose own stumbles are in it:

| GPU | tier found behind the doors | during play |
|---|---|---|
| 3 ms, with and without timer | `ultra`, full resolution | no change |
| 6 ms, five times that from second 8 to 14, timer | `high`, full resolution | 0.60 after 0.4 s; full picture 2.5 s after it is over |
| 26 ms, timer | `medium` at 0.95 | between 0.80 and 0.85, 60 frames |
| 26 ms, no timer | `medium` at 0.95 | full resolution after 5 s, 50 frames |
| 95 ms, no timer | `low` at 0.60 | no change, 59 frames |
| 6 ms, tab hidden from second 5 to 10 | `high`, full resolution | nothing changes because of the tab |

### Loading

From the page to play, nothing cached, straight into the level (`startup.mjs --mute`: drawing switched off, so what is left is the work of
the scripts, the workers and the driver), on four busy cores without a GPU; the better of two runs each, both builds taking turns:

| Level | shown after | longest task while loading | page blocked while loading | longest task in the first 8 s of play |
|---|---|---|---|---|
| sc-101 | 11.5 → 9.0 s | 8.4 s → 243 ms | 8.7 → 1.3 s | 178 → 372 ms |
| sc-109 | 5.7 → 5.6 s | 3.4 s → 86 ms | 3.4 → 0.2 s | 50 → 86 ms |
| sc-110 | 7.8 → 10.2 s | 5.0 s → 218 ms | 5.1 → 1.3 s | 256 → 99 ms |

sc-110 is shown later than before, because everything is on the GPU by then: before, the rooms further back sent their textures and built their
shaders while one walked. "Blocked" is the part of all tasks beyond 50 ms.

A level is built by generators that yield wherever they can stop (`src/render/slices.ts`): `runInSlices()` lets go of the main thread
every 10 ms and gives the time in which a level waits for workers or the driver to its texture uploads and shaders. `Game.load()` runs
the same steps at once, for a restart. Rules for new code:

- A step that takes more than a few milliseconds yields in between; whatever does not need the page goes to a worker.
- Shaders are built ahead (`src/render/warm.ts`), with `KHR_parallel_shader_compile` where there is one. A program that is first asked for in
  the middle of play is a stutter: `warmScene()` and the `materials` of an effect must name every variant the governor can switch to.
- Nothing asks the driver a question (`readPixels`, `getError`, `checkFramebufferStatus`, a program's uniforms) while work is queued:
  the answer waits for all of it. `gpuDone()` waits without blocking.
- Never draw a big canvas onto itself: the browser copies all of it each time (the gutters of the sign atlas took a second that way).
- What a level needs next time is remembered: pieces and levels of detail in the browser's database, the tier and its measurement in
  `localStorage`; a restart also keeps the reflections, the signs and the city.

### When something is missing

`robust.mjs` takes things away and looks at the result:

| missing | what the game does |
|---|---|
| WebGL2 | says so, names browsers that have it and hardware acceleration |
| float render targets, or fewer than four draw buffers | draws straight to the canvas like `low`; baked light and reflections stay |
| textures over 2048² | atlases, shadow map and probes shrink to what there is |
| workers, `KHR_parallel_shader_compile`, `WEBGL_multi_draw`, IndexedDB | meshes stay whole; compiles in slices and waits for a fence; one draw per piece; pieces are worked out on every visit |
| a desktop GPU | phones and tablets start at `low` or `medium` |
| the GPU itself (lost context) | play pauses; if it comes back, everything that was drawn once (city, probes, environment, clouds) is drawn again; after 0.7 s a note, after 10 s a button to reload. While a level is being built the build starts again behind the doors |
| an answer from the browser's database or from the workers | goes on without after 2 and 15 seconds |

A new cache of something drawn only once must be added to `forgetDrawn()` in `Game.ts`; a new pass or effect to `warmScene()` in
`pipeline.ts` or to `materials` of its class, or its shader is built in the middle of play.

## 10. Finishes and architecture

Design brief: `docs/ART_BIBLE.md`. Reference for designers: `docs/LEVEL_KIT.md` (finishes with tints, every piece with an example, every
model with its variants, signs, light). Pieces in detail: `docs/ARCH_KIT.md`. Contracts:

- `SolidDef.finish?: Finish | Partial<Record<Face, Finish>>` changes how a solid (or one face: `px nx py ny pz nz`)
  looks without touching `material`, which keeps its gameplay meaning (glass, void, skyWindow and hazard keep their
  look). `Finish = { name: FinishName, tint?: string, scale?: number, turn?: 0 | 90, matte?: number }` or just the name (`matte` = factor on the roughness).
- `finishMaterial(finish, { vertexColors? })` in `src/art/materials.ts` makes the shared material (never mutate or dispose it); UVs in
  metres. Structure (slab rasters, bonds, slats, T-grid, padding) is drawn by the surface shader and filtered with distance; maps carry
  only the stone or the paint. `finishTextureSets()` / `addSetProvider()` tell the preloader what a level needs,
  `releaseTextures(levelId)` frees the GPU copies of all other sets (Game calls it once a level has replaced the previous one).
- `LevelDef.visual.arch?: ArchDef[]`: cladding, trims, coves, ceilings, light fittings, supergraphics, floor inlays.
  Pure decoration built by `src/game/arch`, batched, static, lit by the bake; emissive parts light the room.
- The automatic detail (`src/game/detail`) follows the finishes: T-grid fixtures only in acoustic-tile ceilings.
- `DecorDef.blocksPlayer`: see `src/types.ts` and LEVEL_KIT.md §6.
- Machine-wide job slots: run browsers, bakes and Blender renders through `scripts/gfx/slot.sh <command>`.

## 11. Moments of play

What happens when somebody plays is directed in one place, `src/ui/world/fx.ts`, and in the elements themselves (`src/game/elements`).
The rule for all of it: **it only looks**. No collider, force, timer, signal or view direction depends on it;
`tests/moments.test.ts` simulates a scene with everything drawn and with nothing drawn and compares every number. Visual offsets are added to meshes
after they got their pose (`Game.decorate`, called for every picture between the elements and the lighting) and are gone in the next one.

| moment | what is seen | where |
|---|---|---|
| hold | footprint and soft shadow where it would land, projection lines, its true size in cm or m, a line-drawn person of 1.75 m beside it; the outline warms while it grows, cools while it shrinks | `guide.ts`, `outline.ts` |
| refuse | the object shakes, coral outline | `fx.ts` |
| release | the outline runs outwards, the footprint snaps shut, the readout stamps its value | `outline.ts`, `guide.ts`, `hud.ts` |
| landing | all from ½·m·v² on a logarithmic scale: thin fast air, slow billows, crumbs, a dip of the picture (never the aim), threads of dust from the ceiling (from about 9 kJ on); soft things give; leaves, paper and curtains near it tremble (`src/render/shock.ts`), small props hop | `fx.ts`, `particles.ts` |
| plate | the pad gives under any load, travels 2 cm under the right one; the new state runs round the rim and closes with a flash; two dips of the light say no; the dial counts | `plate.ts` |
| door | the lamp speaks first, the leaf jolts out of its latch, the jambs turn green up to its edge; draught and dust; light of the brighter room falls on the floor of the darker one | `door.ts`, `spill.ts` |
| laser | the far part dies out, the spot heats up, sparks and a thread of smoke; free again it shoots through and the spot cools down | `beam.ts` |
| barrier | amber runs out from the place that was touched; what it sends back comes apart there and together at home | `field.ts` |
| illusion | the pieces lock from the middle outwards, each with a line of light round its cut, one short flash | `illusion.ts` |
| lift | stands shut and lit, opens for whoever comes near; at the end the doors close, the wall of the shaft and one lit floor go by, then the results (`ride.ts`; Enter, Space, Escape or a click skips it) | `exit.ts` |
| start | plates, lasers and things to pick up show themselves once, nearest first | `fx.ts` |

`render(dt)` with `dt = 0` means "a still picture": every element then shows where its movement ends, so screenshots of the test mode do not
depend on time. With reduced motion the camera stays still, nothing shakes, trembles or hops, and the results come at once. Tier `low` draws half of the
particles and no light through doorways. All particles are one instanced draw call (at most 560), the guide is another one.

New effects: add particles in `fx.ts` (`dust.add`), never a system of their own; take light from `LevelLighting.ambientAt()` so that they belong to the
room; add their material to `WorldFx.materials`; then look at the scene with `scripts/gfx/moments.mjs` and add one if there is none for it.

## 12. Image stability

Pictures with `--aa` show the converged image. Players see one jittered sample per pixel and frame, merged with what the
last frames left. Judge every change of shading, thin geometry or post passes with `scripts/gfx/motion.mjs` as well.

Rules that came out of it:

- **The history is stored tone-mapped** (`scResolved()` in `fullscreen.ts` decodes it). Filtering linear HDR while walking widens
  every bright strip by half a pixel per frame.
- **Moving costs sharpness per step, not per second.** The history counts 32 frames while the picture stands still and 3.5 as soon as
  it moves by a quarter of a pixel.
- **Thin and bright** (bars, beads, wires below a pixel): the resolve keeps how much each spot has been changing (second target of
  `taa.ts`) and clips the history there more loosely, most of all while the view is still. `normal` changes within a pixel widen the highlight
  (`gbuffer.ts`, specular anti-aliasing). Prefer 20 mm and more for polished bars all the same; 6 mm of brass is a pixel at 5 m.
- **What a window shows** moves at the distance of the buildings, not of the pane: `outsideMotion()` in `exterior/glsl.ts` writes it
  next to the normal. A new kind of painted view must do the same, else it smears when the player walks.
- **What one looks through** (scope barriers) writes no depth: its lines would move with the wall behind them and leave a row of copies.
  `userData.motion = sheetMotion(…)` (`passes/velocity.ts`) draws the motion of the sheet where the picture is its own; the rest is marked as
  "seen through", and the history there never counts for more than the neighbourhood allows. Path `barrier` in `motion.json` measures it.
- **Displays whose picture changes** (running text, scrolling arrows) get `liveDisplay(material)`, else old and new frames mix for
  half a second.
- **Lamps that show a state** (door frames, plates, the ring of a beam) get `liveLamp(material, watched)`: while the colour or a watched value
  changes they count as a live display, the rest of the time they are filtered like everything else. Without it single pixels
  keep the old colour; with `liveDisplay` instead a thin line of light far away would never hold still. `ledStrip()` does it itself.
- **Things lying on things**: 24 bits of depth from 0.05 m to 400 m tell 0.1 mm apart at 9 m, 0.5 mm at 20 m, 2 mm at 40 m.
  Glows, screens and prints carry a constant depth offset (`ON_TOP`); other overlays need 2 mm or an offset of their own. Never
  `polygonOffsetFactor`: it grows with the slope and pulls a lamp through the lip that hides it, as a row of white dots. The software
  rasteriser used here rounds corners to 1/16 pixel and shows such conflicts much earlier than a graphics card.
- **Cracks**: pieces that do not quite touch let the sky through. In a level that nothing opens to the outside
  (`layout.open` is false) the backdrop is black and `patchHole()` in `lighting.ts` closes gaps up to two pixels wide. Levels with
  outer glass keep the sky, so close the geometry there.
- **Uncovered surfaces** drop their history: the resolve compares 1 / view depth with the last frame's. What moves by itself must be in
  the list of `describeFrame()` (props, `door-panel`), else its old picture stays behind on the wall.
- **Reflections** (`ssr.ts`) reuse old texels only from the same face (normal, roughness, reflectance, depth), and are upsampled only within
  it. A strip two texels wide searches a little further along itself; a first sample without any history is capped in brightness.
  Whether a ray hits is chance and averages over frames; the fade towards the edge of the screen is not, so the history never counts
  for more than the hits of this frame do.
- **Levels of detail switch at once**, without a fade: the finer and the coarser one must look the same at that distance. Leaves
  vanish instead of moving, so they switch 2.5 times later than their error says; labels keep their outline on every level.
- **`low` has no temporal filter**: edges crawl there. It does show the same colours: white adaptation, automatic exposure,
  contrast, tints and vignette sit in one uniform block that the tone curve of every material reads (`direct.ts`). Transparent effects that add light or multiply what
  is there go through `addsLight()` / `multipliesLight()` (`tonemap.ts`): on `low` they meet display values, not light, and a red
  beam in front of a pale wall would come out white.
