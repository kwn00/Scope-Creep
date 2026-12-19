# Scope Creep — Game & Architecture Spec

A first-person **forced-perspective** puzzle game that runs in the browser. Pick up an object, look
somewhere far away, let go: it keeps the size it *appeared* to have on screen, so it is now really
huge. Look at your feet and let go: it is now tiny. Hand-built levels teach and then twist that one
idea. Original IP — do not copy names, levels, art or story from any existing game.

## Theme & tone
Corporate office satire. "Scope creep" = a project's scope growing out of control. You are the new
contractor at **Parallax & Partners** (fictional), working through a backlog of "tickets" (levels
SC-101, SC-102, …). Deadpan memos from "Management" on the walls: *"Every task looks small from far
away."*, *"Please do not enlarge the CEO's mug again."* Objects are office things: moving boxes,
an "MVP" box, coffee mugs, rubber ducks, rulers, filing cabinets, story-point dice (faces 1 2 3 5 8
13), traffic cones. The exit of each level is an elevator labelled **NEXT SPRINT**. All player-facing
text is bilingual (`Txt = {en, ko}`), Korean must read naturally (not machine-literal).

Visual direction: clean, warm, stylised (not photoreal). Soft pastel office palette (off-white walls,
blue-grey carpet, teal/coral accents, light wood), emissive ceiling panels, crisp **real-time shadows**
(they are the main depth cue that sells the illusion), subtle fog for depth, ACES tone mapping, sRGB.
Everything is procedural (canvas textures, primitive geometry) — no external asset downloads.

## Tech
- Vite 8 + TypeScript 7 (strict), vanilla DOM UI (no framework), three.js 0.187, Rapier 0.21
  (`@dimforge/rapier3d-compat`, call `await RAPIER.init()` once). No other runtime deps. Do **not**
  add npm dependencies.
- Static build deployed to Vercel. Leaderboard via Supabase PostgREST RPC with `fetch` (no SDK).
- Env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` (publishable key). Missing env ⇒ leaderboard disabled
  gracefully (game fully playable offline).

### Rapier 0.21 notes (verified)
- Scene queries (`castRay`, `intersectionWithShape`, …) only see colliders after a `world.step()` —
  a collider created/moved this frame is not queryable until the next step. Plan for it.
- Ray hit distance is `hit.timeOfImpact`.
- `collider.setShape(shape)`, `setHalfExtents`, `setRadius`, `setHalfHeight`, `setEnabled`,
  `setSensor`, `setCollisionGroups`, `setDensity` exist. Character controller:
  `world.createCharacterController(offset)`.
- Collision groups are 32-bit: `(membership << 16) | filter`. Bits in `src/config.ts`.

## Module ownership (one owner per file)
| Area | Files | Exports |
|---|---|---|
| Shared contracts (orchestrator) | `src/types.ts`, `src/catalog.ts`, `src/config.ts`, `src/i18n.ts` | read-only for everyone |
| Engine | `src/main.ts`, `src/app.ts`, `src/storage.ts`, `src/game/**`, `src/levels/builders.ts`, `src/levels/index.ts`, `src/levels/sc000.ts`, `scripts/e2e.mjs`, `tests/**` | `startApp()`; `LEVELS`, `DEV_LEVELS` |
| Art | `src/art/**` | see below |
| UI | `src/ui/**`, `index.html`, `public/**` (favicon, og image) | `createUI(): UIController` from `src/ui/index.ts` |
| Audio | `src/audio/**` | `createAudio(): AudioEngine` from `src/audio/index.ts` |
| Net | `src/net/**` | `createLeaderboard(): LeaderboardClient` from `src/net/leaderboard.ts` |
| Levels | `src/levels/sc1xx.ts` (one file per level) | `export const level: LevelDef; export const solution: SolveStep[]` |

Art exports from `src/art/index.ts`:
```ts
getMaterial(name: MaterialName, opts?: { uvScale?: number }): THREE.Material   // cached per (name, uvScale)
applyBoxUVs(geo: THREE.BufferGeometry, size: Vec3, uvScale?: number): void       // world-scale UVs so textures tile per metre
buildPropMesh(kind: PropKind, label?: string): THREE.Object3D                    // origin = collider centre, matches catalog dims at scale 1, casts/receives shadows
makeSign(opts: { text: string; style: SignStyle; size: Vec2 }): THREE.Object3D  // plane facing +Z, canvas texture, crisp text, emissive-ish so readable
setupEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, preset: LightingPreset, quality: 'low'|'high'): EnvironmentHandle
interface EnvironmentHandle { sun: THREE.DirectionalLight; update(focus: THREE.Vector3): void; dispose(): void }  // update() makes the shadow camera follow the player
```

## Core mechanic — forced perspective (engine, `src/game/grab.ts`)
**Pickup.** Crosshair ray (from eye, camera forward) up to `REACH` hits a grabbable prop ⇒ pick it up
(LMB or E). Not allowed if the player is standing on that prop. On pickup store:
- `k = scale / dist(eye, propCentre)` — the apparent-size ratio, constant while held.
- `relYaw = propYaw − cameraYaw` (held prop turns with the player; pitch does not tilt it).
- Disable the prop's collider for world collision (e.g. `setEnabled(false)` or collision groups ⇒ none)
  and make its body kinematic/sleeping; it must not collide with anything while held.

**Every fixed step while held** (`dir` = camera forward, `C` = eye):
1. `T = castRay(C, dir, MAX_HOLD_DIST)` against solid geometry + props + doors + fields, excluding the
   held prop and the player (and sensors). No hit ⇒ `T = MAX_HOLD_DIST`.
2. Clamp the search range: `tMax = min(T, MAX_SCALE / k)`, `tMin = max(MIN_HOLD_DIST, MIN_SCALE / k)`.
3. Find the **largest** `t ∈ [tMin, tMax]` such that the prop's shape scaled by `k·t`, centred at
   `C + dir·t` with yaw `cameraYaw + relYaw`, does **not** intersect any solid (world, props, closed
   doors, fields; NOT the player, NOT sensors). Method: march `t` from `tMax` down in
   `HOLD_SEARCH_STEPS` steps to find the first free sample, then binary-refine (`HOLD_REFINE_STEPS`)
   between it and the previous (intersecting) sample. Use `world.intersectionWithShape` with a fresh
   scaled `Cuboid/Ball/Cylinder` (cache shape objects per scale bucket or mutate if cheap).
   Finally `t *= HOLD_SKIN`. If nothing is free, use `tMin`.
4. Place the prop: position `C + dir·t`, uniform scale `k·t`. The visual mesh is set every *render
   frame* too (interpolate or recompute) so it never lags the camera — the held object must look
   rock-solid on screen; any jitter/lag destroys the illusion.
5. HUD: `ui.setHoldInfo({ scale, massKg })`; audio: `setScaling(d ln(scale)/dt, scale)`.

**Drop** (LMB/E again): rebuild the collider at the new scale (shape × scale, density from catalog ⇒
mass scales with scale³), re-enable collisions, make the body dynamic again with zero velocity
(optionally a tiny downward nudge). If the prop overlaps the player capsule after drop, push the
*player* out (never let the player end up inside a prop). Mouse wheel / Q,E rotate the held prop's
yaw by ±15°.

**Feel requirements:** smooth, stable placement (no frame-to-frame flicker between two t's — add
small hysteresis if needed), held prop rendered with its normal materials and shadows, prop never
clips through walls while held, player can never stand on the prop they're holding, and it must be
impossible to fling the player by dropping (zero velocities on drop).

## Player (engine, `src/game/player.ts`)
Rapier kinematic character controller with a capsule (`PLAYER_RADIUS`, `PLAYER_HALF_HEIGHT`), autostep
`STEP_HEIGHT`, snap-to-ground, max slope `MAX_SLOPE_DEG`, `JUMP_SPEED`, `GRAVITY`, coyote time ~0.1 s
and jump buffering ~0.1 s, light air control. Can stand on dynamic props (big boxes are platforms)
and pushes light props gently. Mouse look with pointer lock (sensitivity, invertY from settings),
pitch clamped to ±89°. WASD/arrow keys, Space jump. Head-bob off (motion-sickness). Footstep sfx
every ~0.45 m while grounded & moving. Falling below `killY` ⇒ respawn at spawn (props likewise
respawn to their initial pose & scale).

## Level elements (engine, `src/game/elements/*.ts`)
All elements read/write a **signal bus** (`Map<string, boolean>`), evaluated once per fixed step.
- **plate** — low slab (~6 cm) with a sensor volume above it (height ~1.2 m … scale with stacked
  props is not needed). Total mass = sum of masses of *non-held* dynamic props whose collider
  intersects the sensor and whose centre is above the plate top (+ `PLAYER_MASS` if `acceptsPlayer`
  and the player's feet are on it). Active iff `minMass ≤ total ≤ (maxMass ?? ∞)`. Visual: plate sinks
  2 cm when active, rim light red→green, and a small in-world **readout panel** next to it showing
  `total / required` in kg (e.g. `812 / 500 kg` or `48 kg (40–60)`) updated live. Sfx plateOn/Off.
- **door** — kinematic slab (thickness 0.2 m) in the opening, slides up (0.7 s, eased) when its
  requirements are met; closes when not (unless `latch`). Indicator light above the door
  (red/green). Door collider blocks player & props & held placement while not fully open.
- **beam** — thin glowing laser cylinder from `from` toward `to`; each step raycast `from→to`
  against props (and the player); visual length ends at the first hit; emitter + receiver housings.
  Signal = blocked/clear per `activeWhen`. Sfx beamBreak on change.
- **exit** — "NEXT SPRINT" elevator: three walls + back panel + glowing sign, floor pad; open front
  facing local +Z (rotY rotates). Entering the inner volume completes the level (timer stops).
- **field** — translucent animated shader (diagonal stripes, faint blue), sound hum optional.
  Colliders in group `GROUP_FIELD`: collide with props and are included in held-placement queries;
  the player does not collide. If the player enters a field volume while holding a prop, the prop is
  rejected: it is dropped at its last valid held placement on the *player's previous side*… simpler &
  acceptable: it is returned to its last resting position before pickup with a "fizz" (sfx
  fieldReject + toast).
- **sign** — `makeSign` placed at pos/rotY. **hint** — invisible trigger ⇒ `ui.toast(text)`.
- **light** — point light (no shadows) for mood; keep total ≤ 6 per level.
- **illusion** — anamorphic fragments. Build the reward prop mesh, compute its screen-space bounds
  as seen from `viewpoint`, split that rectangle into ~`pieces` cells (jittered grid). Each cell
  defines a pyramid with apex at the viewpoint (4 planes through the viewpoint). Fragment *i* = clone
  of the reward mesh with **cloned materials whose `clippingPlanes`** are that pyramid's planes,
  then the fragment object is **scaled about the viewpoint** by a random factor in `scatter`
  (planes pass through the viewpoint, so the clipped piece maps onto itself: from the viewpoint every
  fragment lines up exactly; from anywhere else it's scattered nonsense). `renderer.localClippingEnabled = true`.
  Fragments slowly bob a little (tiny) — except near alignment. A floor decal "eye" marker sits under
  the viewpoint (feet = viewpoint − EYE_HEIGHT). Solve: eye within `tolerance.dist`, looking within
  `tolerance.angleDeg` of reward centre for 0.3 s ⇒ fragments animate to factor 1 (0.4 s), then are
  replaced by the real dynamic prop at `reward.pos`; signal (if any) latches true; sfx illusionSolve.

## Props (engine, `src/game/props.ts`)
Dynamic rigid bodies from `PROP_CATALOG` with CCD enabled, friction/restitution from catalog, mass from
density. Mesh from `buildPropMesh(kind, label)` scaled uniformly. `grabbable:false` props cannot be
picked. Respawn if below `killY`. Sleeping enabled.

## Game loop (engine, `src/game/Game.ts`)
Fixed-step simulation at `FIXED_DT` with accumulator (max `MAX_STEPS_PER_FRAME`); render every RAF.
Order per step: input → player → held-object placement → `world.step()` → elements/signals →
props respawn → level-complete check. Renderer: WebGL2, antialias, ACES, sRGB, shadows (PCFSoft,
2048 map on high, 1024 & no AA on low), pixel ratio `min(devicePixelRatio, quality==='high'?2:1)`.
Camera near 0.03 (held props can be very close), far 400. Resize-aware. Pause when pointer lock is lost.

## App flow (engine, `src/app.ts`)
Boot: loading bar ⇒ RAPIER init ⇒ title. Title → Start/Continue ⇒ level intro card (ticket + title +
objective, "Click to start") ⇒ click: pointer lock + play, timer starts on first input. Esc/pointer
unlock ⇒ pause menu (Resume / Restart / Settings / Quit). Exit reached ⇒ save best time & unlock next
⇒ level complete card (time, best, par, leaderboard top-10, name field) ⇒ Next. After the last level ⇒
ending screen. `R` restarts the level. Settings persist (localStorage key `scope-creep:v1`, see
`src/storage.ts`: settings, progress, playerName, clientId). Leaderboard submit happens automatically
on completion if a player name is set (otherwise the name field submits). Fetch errors ⇒ 'offline'.

Mobile/touch: show a friendly "best on desktop with mouse & keyboard" notice on the title screen;
don't attempt touch controls.

## Test mode & debug API
`?test=1` ⇒ no title/intro, no pointer lock, no audio, realtime simulation **off** (only advanced by
`__scope.step/move`), renders every RAF still. `?level=<id>` selects a level (also outside test mode,
as a dev shortcut, it jumps straight to that level's intro). `window.__scope: ScopeDebugAPI` is always
installed (it's harmless) and `__scope.ready` flips true when the app is ready.

`scripts/e2e.mjs [levelId…] [--shots]`: builds nothing itself — expects `npm run build` done; starts
`vite preview` on a free port, launches Chromium (`--use-angle=swiftshader --enable-unsafe-swiftshader
--ignore-gpu-blocklist`, 1280×720), and for each level module (default: all in `LEVELS` + `DEV_LEVELS`)
runs its `solution` through the debug API: `walkTo` = per-step steering (yaw toward target, forward=1,
optional jump when stuck) until within `tol` (default 0.35) or `maxSteps` (default 900) ⇒ fail.
`expect` failures fail the level. After the script the level must be `complete` within 600 extra steps
⇒ PASS. Writes `e2e-artifacts/report.json` and screenshots (`shot` steps + final frame) to
`e2e-artifacts/<level>/*.png`. Exit code ≠ 0 if any level fails. The solution must be loaded in the page:
expose `window.__scopeSolutions = Record<levelId, SolveStep[]>` in test mode.

`tests/levels.test.ts` (vitest, node env, no WebGL): for every level module validate: unique ids,
door `requires` and other signal references exist (produced by some plate/beam/illusion), props/spawn
are within the level's solid bounds, no solution step uses teleport, exits present (exactly one),
texts have both en & ko, order values unique & contiguous.

## Level design rules (for level authors)
- Each level is hand-designed around ONE new idea, then a twist. 2–5 minutes for a first-timer.
- Fair: everything needed is visible; no pixel hunts; no precise jumps; no softlocks (if a key prop can
  be lost, it respawns when it falls below killY; provide a spare or make loss impossible).
- Readable spaces: rooms 6–20 m, ceilings 3–8 m (big atriums for the "whoa" moments), clear sightlines
  to far walls so enlarging is possible. Signs explain mechanics in the first levels with humour.
- Use `src/levels/builders.ts` helpers (rooms with doorway gaps, platforms, stairs, pits) rather than
  hundreds of raw boxes. Floors at y=0 unless designed otherwise.
- Use plate readouts to make mass goals legible. Typical masses: crate ×1 ≈ 19 kg, ×2 ≈ 150 kg,
  ×3 ≈ 506 kg, ×4 ≈ 1200 kg (mass ∝ scale³). Use `propMass(kind, scale)` from catalog.
- Jump apex ≈ 1.2 m. A ledge > 1.2 m needs a prop platform.
