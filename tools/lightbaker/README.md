# lightbaker

Offline path tracer for the baked light of Scope Creep (docs/GRAPHICS.md §3, §4). It takes the scene that
`src/lighting/export.ts` collects from the running game and computes, for every lightmap texel, every
vertex of the decor and every cell of the light volume, how much light arrives and from where.

    node scripts/gfx/bake.mjs sc-101              # build, export, bake (final), pack, manifest
    node scripts/gfx/bake.mjs sc-101 --preview    # quick look
    node scripts/gfx/bake.mjs sc-101 --views      # also PNG views and the atlas in .bake/sc-101/

Needs `cargo` (stable) and Node; nothing else. Run cargo inside this directory, `.cargo/config.toml` turns
on `target-cpu=native` (AVX2 traversal; there is a scalar fallback).

## Commands of the tool

    lightbaker bake  <sceneDir> <outDir> [--quality preview|draft|final|ultra] [--threads n] [--no-denoise]
                     [--reference] [--spp base,max,error] [--vertex-spp base,max] [--ratio r]
                     [--region x0,y0,x1,y1]
    lightbaker view  <sceneDir> <bakeDir> <out.png> --cam x,y,z,yaw,pitch[,fov] [--cam …]
                     [--mode baked,light,texels,reference] [--size 960x540] [--exposure k] [--spp n] [--raw]
                     [--pick x,y;x,y]
    lightbaker atlas <sceneDir> <bakeDir> <outPrefix>       # <prefix>-l0.png, -l1.png, -valid.png

`view` draws with the baked arrays (`baked`: albedo + sharp-ish sun, `light`: white surfaces, `texels`:
no filtering) or path traces the camera view (`reference`). `--pick` prints which mesh, material and side
the rays through a pixel meet: the first thing to try when something looks wrong. Magenta = the inside of a
one-sided surface.

## Input: `scene.json` + `scene.bin`

As in docs/GRAPHICS.md §4, with these details:

* `Ref { offset, count }` counts **elements of the array's own type** (f32 and u32: 4 bytes, u16: 2 bytes),
  not vertices and not bytes. A position array of 100 vertices has `count: 300`. Arrays start 4-byte aligned.
* World space, metres, y up. Triangles are counter-clockwise seen from their front.
* `transmission`: share of the light that goes straight through (no refraction). A closed one-sided pane
  charges it once, on entry, so the value is that of the whole pane. Materials with `albedo` below 0.05 act as
  clear glass, others as partly open sheets (leaves, mesh): the ray passes with that probability.
* A material named `skyWindow` is a portal: a ray that hits it sees the sky function whatever is behind, and
  the sun shines through it.
* `lights`: `color` linear RGB. `intensity` is candela for `point` and `spot` (`angle` = half angle in degrees),
  radiance for `rect`. They are invisible to rays. `profile` shapes the beam of a spot like a photometric file
  (`Profile` in `lights.rs`: `spot`, `scallop`, `par`, `bulkhead`, `ring`, `gobo`, `blinds`; without it `penumbra`
  softens the edge); `right` turns the picture in the beam. The intensity is that of the brightest part.
* `translucency` 0 … 0.6: share of the light a thin sheet passes on diffusely (leaves, paper, lamp shades,
  curtains). A surface then shows `albedo × ((1 − t) · light in front + t · light behind)`, for the eye and for all
  bounces. It counts only where the thing is thinner than 3 cm (`World::measure_sheets`): a cushion made of the same
  cloth as a curtain stays opaque.
* `receivers.inputs`: what the colours came from (preset, finishes, texture means, decor models); `npm test` compares it
  with the sources (`src/lighting/inputs.ts`). Raise `BAKE_REVISION` there when the baker's results change.
* Optional: `vertexCount` (slots of the vertex stream), `sky.map { width, height, rgb: Ref }` (equirectangular,
  row 0 = zenith, middle column = −Z) which replaces the three-colour gradient, `receivers` (ignored here,
  copied into the .scb by pack.mjs).

## Output

Little-endian raw arrays, see docs/GRAPHICS.md §4. `lm_valid.u8`: 1 baked, 2 filled from neighbours (buried
texel or padding), 0 unused. `vol_valid.u8`: 1 baked, 2 filled. `report.json`: timings, processor time,
luminance percentiles per kind of surface, number of buried texels.

`L0` = irradiance / π for the surface normal. `L1` = Σ luminance × direction / Σ luminance over the light that
arrives (cosine-weighted for surfaces, over the sphere for the volume). Sun **direct** light is in none of
them, sun bounce is in all.

## Quality presets

| preset  | lightmap spp (adaptive) | vertex spp | volume rays | cache cells | processor time of sc-101 |
|---------|-------------------------|------------|-------------|-------------|--------------------------|
| preview | 16                      | 16         | 64          | 50 k        | 49 s                     |
| draft   | 64 … 256                | 64 … 192   | 256         | 120 k       | about 150 s              |
| final   | 96 … 1024               | 64 … 256   | 512         | 220 k       | 297 s                    |
| ultra   | 256 … 2048              | 256 … 2048 | 2048        | 300 k       | not used, for references |

Divide by the number of idle cores for the wall time. Levels with more than 500 000 lightmap texels or vertices, or 40 000
volume cells get fewer samples per receiver (not with `ultra` or `--spp`).

Cross-check with Cycles on sc-101 (kitchen and lobby view, 8 × 8 pixel blocks without lamps and windows): mean
of our path-traced reference / Cycles 0.998 and 1.003; mean of the baked view / Cycles 1.004 and 0.981.

## How it works

1. `bvh.rs`: SAH BVH, 8 children per node, 8 triangles per leaf test. Glass and leaves are collected on the way
   (`Filters`), so shadow rays through several panes need one traversal.
2. `lights.rs`: light tree over all emitting triangles, portals, panes with open sky behind them and `rect` lamps; point lights and
   spots beside it, each weighed exactly for the receiver, so lamps that point elsewhere waste nothing;
   picks an emitter by its power, distance and orientation as seen from the receiver.
3. `cache.rs`: radiosity cache. Surfaces are divided into cells (hash of position and normal, 15–50 cm). Each
   cell shoots its hemisphere once and remembers which cells it saw; all bounces are then a few cheap
   iterations over those links. Direct light in the cells comes from the light tree and the sun.
4. `integrate.rs`: final gather. Every receiver traces its own hemisphere plus emitter samples, combined by
   multiple importance sampling; where a ray lands, the cache gives the reflected light. Hits closer than about
   two cells are path traced on, so contacts stay crisp and cells never show.
5. `lightmap.rs`: conservative rasterisation of `uv1`; footprint of each texel in 4 × 4 strata, strata that lie in
   other solids are not sampled (no leaks along walls, no dark fringes around furniture), texels with none left
   are buried and filled from their chart. More samples where the estimate is still noisy. The denoiser works
   on world-space planes, not on atlas neighbours: pieces that continue each other share their samples, walls
   and buried strips separate. It fits a plane (value + slope) to the measured values around a texel; a
   neighbour counts when it lies on the same slope within the measured noise. (Averages that only compare
   values turn soft gradients into terraces, which look like clouds on a white wall.) Texels of two charts at
   the same place get the same value.
6. `vertex.rs`: coincident vertices with equal normals are one receiver; rays start slightly inside the adjacent
   triangles and only on those that face the ray. Neighbours along the mesh that agree within their noise are
   averaged, on flat sheets up to 70 cm away. `volume.rs`: probes, free air is searched inside the cell.

`cargo test --release` checks furnace, analytic rect light, point and spot, sun bounce, cache against plain path
tracing, energy, glass and portals, buried texels, seams, leaks, contacts, beam profiles, light through paper and curtains.
`scripts/compare.py` renders the same view with Blender Cycles from the same scene file.

## Light sources the exporter changes

* Ceiling panels shine downwards only, with the radiance of the lighting preset (`userData.giEmissive`).
* Point lights less than 1.4 m below a ceiling become a 60 cm square shining down with the same candela: a point
  there burns a hot spot into the ceiling that no visible lamp explains.
* Desk, floor, table, pendant and wall lamps: the glow of the model is raised to a plausible flux (`LAMP_FLUX`
  in `src/lighting/export.ts`), otherwise a 3 cm bulb lights nothing; big shades are capped at twice that.
* Leaves, paper, fabrics, blinds and whatever sets `material.userData.translucency` pass light
  (`src/lighting/translucency.ts`).
* Self-illumination that only faked bounce light (white ceilings, paper signs) is ignored.

Colours are read from the textures under each triangle, including the packed sets of `src/art/pbr/surface.ts`
(chroma gain, tone, second set of floors, rug designs). Those sets load on first use: the exporter requests all of
them and waits.
