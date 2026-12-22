# Scope Creep — graphics production pipeline

This document is the contract between everybody who touches graphics. `docs/SPEC.md` stays the contract
for gameplay. If the two disagree about gameplay, SPEC.md wins.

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
public/gfx/bake/<levelId>.scb        baked lighting (codec: src/lighting/codec.ts)
public/gfx/manifest.json             every file with size and hash; what is not listed does not exist
tools/                               offline tools (Rust light baker, Blender kit, texture generators)
scripts/gfx/                         node drivers for the tools
```

Budgets: common assets ≤ 14 MB, each level ≤ 6 MB on top, everything together ≤ 90 MB. Files are served
immutable-cached, so names carry a version query (`?v=<hash>` from `public/gfx/manifest.json`).
§9 has the numbers of the current build.

`src/assets/index.ts` owns loading: `assetUrl()`, shared `KTX2Loader` / `GLTFLoader`, and a **preloader
registry**. A module that needs files for a level calls `registerPreloader(name, (def, quality) => Promise)`.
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
normalisation term from the local baked `L0`, so dark corners do not reflect a bright room. Screen-space
reflections (high / ultra) refine it on glossy surfaces.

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
4. `scripts/gfx/pack.mjs` encodes them with `src/lighting/codec.ts` → `public/gfx/bake/<levelId>.scb`.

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
A change of `presets.ts`, of a material's mean colour or of a decor model does **not** make the test fail but does
make the bake wrong: bake again after any of them.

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
}
```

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
| `stone`, `marble`, `terrazzo`, `concrete` | quartz worktop, veined marble, terrazzo chips, smooth cast concrete | 0.8, 2.0, 1.0, 2.0 |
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

- `node scripts/gfx/shots.mjs --dist <dir> --out <dir> --levels sc-101 [--only spawn,desk] [--q high,low] --sheet`
  renders fixed views of a level (`scripts/gfx/views.json`), reports draw calls / triangles per view and the
  sampler count of every shader program.
- `node scripts/gfx/cost.mjs --dist <dir> [--levels …] [--q …] [--top]` GPU memory, download size and load time per level.
- `node scripts/gfx/check-support.mjs --dist <dir> [--levels …]` casts rays from every decor item: lists what floats
  or stands on less than half of its feet. Known false positives: pipes in a pit, planters sunk in a trough.
- `node scripts/e2e.mjs [levelId…] --shots [--q low|medium|high|ultra] --dist <dir> --out <dir>` plays the solutions.
- `npx vitest run tests/gameplay-freeze.test.ts` proves gameplay data is unchanged. Never update its snapshots.
- `node scripts/gfx/manifest.mjs [--root <dir>]` must run after any file under `public/gfx` changes (loaders skip
  files that are not in the manifest). The bake, decor, props and textures scripts do it themselves.

SwiftShader screenshots at `high` take 5–20 s each; run long jobs in the background and at most two or three
at once (four cores).

Order after a change: decor / props / textures → `bake.mjs` → `npx vitest run` → build → `shots.mjs --sheet` → `e2e.mjs`.

## 9. Budgets and where the current build stands

Budget at `high`: at most 450 draw calls and 1.6 M triangles in any view (summed over all passes, shadow map
included), 16 samplers in any fragment shader, 3 MB per bake.

| Level | Draw calls | Triangles | Samplers | GPU memory | Level download | of which bake |
|---|---|---|---|---|---|---|
| sc-101 | 238 | 704 k | 11 | 548 MB | 18.7 MB | 1.9 MB |
| sc-102 | 169 | 406 k | 14 | 452 MB | 14.3 MB | 1.2 MB |
| sc-103 | 166 | 311 k | 14 | 413 MB | 12.1 MB | 1.0 MB |
| sc-104 | 114 | 461 k | 12 | 357 MB | 9.7 MB | 1.5 MB |
| sc-105 | 217 | 604 k | 14 | 484 MB | 16.4 MB | 1.8 MB |
| sc-106 | 289 | 1302 k | 11 | 576 MB | 18.0 MB | 3.5 MB |
| sc-107 | 232 | 601 k | 14 | 491 MB | 15.5 MB | 1.9 MB |
| sc-108 | 313 | 854 k | 14 | 515 MB | 17.6 MB | 1.8 MB |
| sc-109 | 184 | 320 k | 14 | 444 MB | 14.3 MB | 0.9 MB |
| sc-110 | 303 | 1258 k | 14 | 652 MB | 20.4 MB | 3.3 MB |

Draw calls and triangles are the worst of the fixed views in `views.json` (1280×720), not of every spot a player can
reach. GPU memory is every texture, render target and buffer allocated at 1920×1080. Downloads are cold-cache; levels
share most textures and props, so the whole of `public/gfx` is 48 MB. The app itself adds 2.1 MB. (1 MB = 2^20 bytes.)

Over budget: the bakes of sc-106 (3.5 MB) and sc-110 (3.3 MB).

Tiers, measured on sc-106: `low` 325 MB, `medium` 494 MB, `high` 576 MB, `ultra` 636 MB. The tiers change render
targets, post passes and texture memory but hardly any geometry: `low` still draws about 1.2 M triangles there, so weak integrated GPUs
would gain most from decor LODs.

**Frame time on a real GPU has never been measured.** The estimate for an M1 at `high` (about 5.2 ms of passes plus
3–4.5 ms of scene at 2.8 MP, see the header of `src/render/pipeline.ts`) is counted from the shaders. Check it on
hardware before relying on it.

## 10. Finishes and architecture

Design brief: `docs/ART_BIBLE.md`. Contracts:

- `SolidDef.finish?: Finish | Partial<Record<Face, Finish>>` changes how a solid (or one face: `px nx py ny pz nz`)
  looks without touching `material`, which keeps its gameplay meaning (glass, void, skyWindow and hazard keep their
  look). `Finish = { name: FinishName, tint?: string, scale?: number, turn?: 0 | 90 }` or just the name.
- `LevelDef.visual.arch?: ArchDef[]`: cladding, trims, coves, ceilings, light fittings, supergraphics, floor inlays.
  Pure decoration built by `src/game/arch`, batched, static, lit by the bake; emissive parts light the room.
- The automatic detail (`src/game/detail`) follows the finishes: T-grid fixtures only in acoustic-tile ceilings.
- `DecorDef.blocksPlayer`: see `src/types.ts`.
- Machine-wide job slots: run browsers, bakes and Blender renders through `scripts/gfx/slot.sh <command>`.

