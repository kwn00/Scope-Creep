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
  killY and solutions never change. `scripts/gfx/check-gameplay.mjs` compares them with the baseline.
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
public/gfx/decor/<levelId>.glb       that level's decor templates (Blender), meshopt compressed
public/gfx/props/<name>.glb          hero props (Blender)
public/gfx/bake/<levelId>.scb        baked lighting (codec: src/lighting/codec.ts)
tools/                               offline tools (Rust light baker, Blender kit, texture generators)
scripts/gfx/                         node drivers for the tools
```

Budgets: common assets ≤ 14 MB, each level ≤ 6 MB on top, everything together ≤ 90 MB. Files are served
immutable-cached, so names carry a version query (`?v=<hash>` from `public/gfx/manifest.json`).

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
- `'volume'` — anything that moves (props, doors, held prop). Samples the level's light volume.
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

## 4. Bake pipeline

`node scripts/gfx/bake.mjs [levelId…] [--preview]`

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

`geomHash` covers positions, uv1 and vertex counts of all receivers. At runtime a mismatch logs one warning
and the level falls back to dynamic lighting. `npm test` fails when a campaign level's bake is stale.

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
template a level uses and writes `public/gfx/decor/<levelId>.glb`. Runtime key = kind, variant, size (cm).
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

Tools for that:

- `node scripts/gfx/shots.mjs --dist <dir> --out <dir> --levels sc-101 --sheet` renders fixed views of a level,
  reports draw calls / triangles per view and the sampler count of every shader program.
- `npx vitest run tests/gameplay-freeze.test.ts` proves gameplay data is unchanged. Never update its snapshots.
- `node scripts/gfx/manifest.mjs` must run after any file under `public/gfx` changes (loaders skip files that
  are not in the manifest).
