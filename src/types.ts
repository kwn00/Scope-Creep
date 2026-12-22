/**
 * Shared contracts for Scope Creep. Every module codes against these types.
 * Owned by the orchestrator: do NOT change existing members; additive changes only,
 * and only if strictly necessary (note them in your report).
 */

// ───────────────────────────── basics ─────────────────────────────
export type Vec3 = [number, number, number];
export type Vec2 = [number, number];

/** Bilingual text. A plain string is used for both languages. */
export type Txt = string | { en: string; ko: string };
export type Lang = 'en' | 'ko';

// ───────────────────────────── art contracts ─────────────────────────────
export type MaterialName =
  | 'carpet'        // office carpet, blue-grey with subtle pattern (floors)
  | 'carpetDark'    // darker carpet (accent floors, corridors)
  | 'wall'          // warm off-white painted drywall
  | 'wallAccent'    // muted teal/coral accent paint
  | 'ceiling'       // acoustic ceiling tiles grid
  | 'concrete'      // bare concrete (basements, shafts, pits)
  | 'tile'          // light floor tiles (kitchen/bathroom feel)
  | 'wood'          // light wood (desks, trims, planks)
  | 'metal'         // brushed grey metal
  | 'trim'          // dark baseboard/trim
  | 'glass'         // transparent tinted glass (still collides)
  | 'hazard'        // yellow/black hazard stripes (pit edges)
  | 'whiteboard'    // glossy white board
  | 'cork'          // cork board
  | 'cardboard'     // cardboard
  | 'skyWindow'     // emissive "outside" view (sky + far city), for fake windows
  | 'void'          // near-black unlit (bottomless pits, shaft bottoms)
  | 'lightPanel'    // emissive fluorescent ceiling panel
  | 'blueprint'     // blue grid paper (used by illusion fragments)
  | 'grass';        // stylised turf (rooftop / atrium planters)

/** Grabbable / physical prop kinds. Collider dimensions live in src/catalog.ts. */
export type PropKind =
  | 'crate'     // cardboard moving box
  | 'mvp'       // small box labelled "MVP"
  | 'mug'       // coffee mug (cylinder collider, mesh has a handle)
  | 'ball'      // stress ball
  | 'duck'      // rubber duck (ball collider)
  | 'plank'     // long wooden ruler/plank – bridges
  | 'cabinet'   // filing cabinet – heavy
  | 'binder'    // ring binder
  | 'die'       // story-point die (cube), faces 1 2 3 5 8 13
  | 'cone';     // traffic cone (cylinder collider)

export type SignStyle = 'memo' | 'poster' | 'ticket' | 'arrow' | 'label' | 'neon';

// ───────────────────────────── level schema ─────────────────────────────
/**
 * Coordinate system: metres, +Y up. yaw 0 looks toward -Z, positive yaw turns LEFT
 * (counter-clockwise seen from above, i.e. three.js rotation.y). pitch + looks up.
 * Player "pos" is the FEET position (bottom of capsule). Eye height = config.EYE_HEIGHT.
 */
export interface LevelDef {
  id: string;            // 'sc-101' — lowercase [a-z0-9-]
  order: number;         // 1-based play order
  title: Txt;            // ticket title e.g. "Onboarding"
  ticket: string;        // ticket key shown in HUD e.g. "SC-101"
  objective: Txt;        // one-line objective shown in HUD ticket card
  spawn: { pos: Vec3; yaw: number; pitch?: number };
  killY?: number;        // props/player below this respawn (default -20)
  lighting?: LightingPreset;
  /** Static, non-movable level geometry. */
  solids: SolidDef[];
  props: PropDef[];
  elements: ElementDef[];
  parSeconds?: number;   // "par" time shown on completion
  /** Look only (docs/GRAPHICS.md §5): reflection zones, sun override, bake-only lights. Never gameplay. */
  visual?: VisualDef;
}

/** Bake-only light: costs nothing at runtime, so there is no cap on how many a level uses. */
export interface BakedLightDef {
  kind: 'point' | 'spot' | 'rect';
  pos: Vec3;
  /** Emission direction (spot / rect), default straight down. */
  dir?: Vec3;
  /** Rect: extent along `right` and along the third axis (m). */
  size?: Vec2;
  /** Rect: world direction of the first size axis, default +X (or +Z when dir is along X). */
  right?: Vec3;
  color?: string;
  /** point / spot: candela (three.js units, like LightDef); rect: radiance. */
  intensity: number;
  /** Spot half-angle in degrees (default 40) and soft edge 0..1 (default 0.5). */
  angle?: number;
  penumbra?: number;
  /** Emitter radius for soft shadows (point / spot), default 0.06 m. */
  radius?: number;
}

export interface VisualDef {
  /** Rooms, used for box-projected reflection probes. Overlaps resolve to the smallest zone. */
  zones?: { min: Vec3; max: Vec3; probe?: Vec3 }[];
  /** Override parts of the lighting preset's sun (degrees, preset units). */
  sun?: { azimuth?: number; elevation?: number; intensity?: number; color?: string };
  /** Multipliers (default 1): sky radiance, ceiling-panel emission, exposure, haze / light shafts. */
  sky?: number;
  panels?: number;
  exposure?: number;
  volumetric?: number;
  lights?: BakedLightDef[];
}

export type LightingPreset = 'office' | 'evening' | 'basement' | 'atrium';

export interface SolidDef {
  pos: Vec3;             // centre of the box
  size: Vec3;            // full extents (x, y, z)
  rot?: Vec3;            // euler degrees (XYZ order); ramps use rot
  material: MaterialName;
  collide?: boolean;     // default true
  visible?: boolean;     // default true (invisible walls: visible:false)
  /** 'world' (default): blocks everything. 'propsOnly': blocks props & held placement, player walks through (rare). */
  layer?: 'world' | 'propsOnly';
  uvScale?: number;      // texture repeat per metre override
  /** Look only (docs/GRAPHICS.md §10): overrides the surface of all faces or of single faces. */
  finish?: Finish | Partial<Record<Face, Finish>>;
}

export type Face = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';

/** Architectural surfaces. Texture sets: tools/textures; runtime: src/art/materials.ts `finishMaterial()`. */
export type FinishName =
  // walls
  | 'plaster' | 'limewash' | 'brick' | 'brickWhite' | 'glazedBrick' | 'zellige' | 'subway' | 'boardConcrete'
  | 'woodPanel' | 'woodSlat' | 'flutedPlaster' | 'flutedWood' | 'beadboard' | 'travertine' | 'marbleWhite'
  | 'marbleGreen' | 'marbleDark' | 'feltPanel' | 'leatherPanel' | 'wallpaper' | 'corrugated' | 'perforated'
  | 'blackSteel' | 'rivetSteel' | 'plywood'
  // floors
  | 'oakPlank' | 'herringbone' | 'terrazzo' | 'limestone' | 'checker' | 'quarry' | 'epoxy' | 'polishedConcrete'
  | 'carpetPatch' | 'carpetPlush' | 'raisedFloor' | 'grating'
  // ceilings
  | 'acousticTile' | 'smoothCeiling' | 'openCell' | 'paintedConcrete';

/** `tint` multiplies (sRGB css); `scale` stretches the pattern (1 = life size); `turn` rotates it. */
export type Finish = FinishName | { name: FinishName; tint?: string; scale?: number; turn?: 0 | 90 };

export interface PropDef {
  id: string;            // unique within level
  kind: PropKind;
  pos: Vec3;             // centre position at spawn
  rotY?: number;         // degrees
  scale?: number;        // uniform scale at spawn, default 1
  grabbable?: boolean;   // default true
  label?: Txt;           // optional text printed on the prop (crate/mvp/binder)
}

export type ElementDef =
  | PlateDef | DoorDef | BeamDef | ExitDef | FieldDef
  | SignDef | HintDef | LightDef | IllusionDef | DecorDef;

/** Pressure plate. Active while total mass resting on it is within [minMass, maxMass]. */
export interface PlateDef {
  type: 'plate';
  id: string;
  pos: Vec3;               // centre of the plate's top surface (sits on a floor at pos[1])
  size?: Vec2;             // x,z footprint, default [1.4, 1.4]
  minMass: number;         // kg
  maxMass?: number;        // kg, optional upper bound ("Goldilocks" plates)
  acceptsPlayer?: boolean; // default false; player counts as config.PLAYER_MASS
  signal: string;
}

/** Sliding door filling an opening. Opens when its requirements are met. */
export interface DoorDef {
  type: 'door';
  id: string;
  pos: Vec3;               // centre of the BOTTOM edge of the doorway
  width: number;
  height: number;
  rotY?: number;           // degrees; 0 => door panel lies in the XY plane (you walk through along Z)
  requires: string[];      // signal ids; empty => always open
  mode?: 'all' | 'any';    // default 'all'
  latch?: boolean;         // once opened stays open (default false)
}

/** Security laser between two points. Its signal is true when activeWhen matches. */
export interface BeamDef {
  type: 'beam';
  id: string;
  from: Vec3;
  to: Vec3;
  signal: string;
  activeWhen: 'blocked' | 'clear';
}

/** Level exit volume ("NEXT SPRINT" elevator). Player entering it completes the level. */
export interface ExitDef {
  type: 'exit';
  pos: Vec3;               // floor centre
  size?: Vec3;             // default [1.6, 2.6, 1.6]
  rotY?: number;
}

/** Scope barrier: translucent field. Player walks through; props cannot pass and cannot be carried through. */
export interface FieldDef {
  type: 'field';
  id: string;
  pos: Vec3;               // centre
  size: Vec3;
}

export interface SignDef {
  type: 'sign';
  pos: Vec3;               // centre of the sign plane
  rotY?: number;           // degrees; 0 => sign faces +Z
  size: Vec2;              // width, height (m)
  text: Txt;
  style?: SignStyle;       // default 'memo'
}

/** Invisible trigger volume that shows a HUD toast when the player enters it. */
export interface HintDef {
  type: 'hint';
  pos: Vec3;               // centre
  size: Vec3;
  text: Txt;
  once?: boolean;          // default true
}

export interface LightDef {
  type: 'light';
  pos: Vec3;
  color?: string;          // css colour, default '#fff3e0'
  intensity?: number;      // default 8
  distance?: number;       // default 12
}

/**
 * Anamorphic illusion: the reward prop is shattered into fragments scattered along view rays from
 * `viewpoint`. Seen from the viewpoint it looks whole; from anywhere else it's noise.
 * When the player's eye is within tolerance.dist of viewpoint and looks within tolerance.angleDeg
 * of the target centre for ~0.3 s, it snaps together and becomes a real prop (+ optional signal).
 */
export interface IllusionDef {
  type: 'illusion';
  id: string;
  viewpoint: Vec3;         // EYE position
  reward: PropDef;         // spawned (at reward.pos) when solved; its silhouette is what gets painted
  pieces?: number;         // default 24
  scatter?: Vec2;          // depth multipliers along view rays, default [0.45, 1.9]
  tolerance?: { dist: number; angleDeg: number }; // default {dist: 0.45, angleDeg: 7}
  signal?: string;
}

/**
 * Visual-only furniture / set dressing (detailed procedural models from src/art/decor).
 * The model is FITTED into the box `size` centred at `pos` (rotated by rotY), so a decor element can
 * replace the look of a SolidDef box 1:1: keep the box for collisions (set it `visible: false`) and add
 * a decor with the same pos/size. Decor never affects gameplay unless `collide` is true.
 */
export type DecorKind =
  // workspace
  | 'desk' | 'officeChair' | 'monitor' | 'laptop' | 'deskLamp' | 'paperStack' | 'deskClutter'
  | 'cubicleWall' | 'filingCabinet' | 'bookshelf' | 'shelfUnit' | 'locker' | 'printer'
  // lounge / kitchen / meeting
  | 'sofa' | 'armchair' | 'coffeeTable' | 'meetingTable' | 'counter' | 'barStool' | 'waterCooler'
  | 'coffeeMachine' | 'vendingMachine' | 'fridge' | 'tvScreen' | 'whiteboardStand' | 'rug'
  // plants
  | 'plant' | 'tallPlant' | 'planter' | 'hangingPlant'
  // utility / industrial
  | 'serverRack' | 'workbench' | 'toolPegboard' | 'pallet' | 'boxStack' | 'trolley' | 'trashBin'
  | 'fireExtinguisher' | 'ductPipe' | 'column' | 'railing' | 'bench' | 'reception'
  // wall / ceiling dressing
  | 'wallClock' | 'pictureFrame' | 'pendantLamp' | 'floorLamp' | 'exitSign' | 'ventGrille' | 'blinds'
  | StoryDecorKind;

/** Kinds that exist only as Blender models (docs/ART_BIBLE.md); without one they draw as a plain block. */
export type StoryDecorKind =
  // office and studio
  | 'coatRack' | 'projector' | 'plotter' | 'easel' | 'paintCans'
  // goods, plant room
  | 'handTruck' | 'conveyor' | 'parcelCage' | 'ladder' | 'cableSpool' | 'breakerPanel' | 'boiler' | 'pump'
  | 'gasCylinders' | 'oilDrum' | 'workLight' | 'floorFan' | 'coolingUnit'
  // lab, security
  | 'labBench' | 'warningBeacon' | 'cctvCamera' | 'stanchion' | 'bodyScanner' | 'xrayMachine'
  // lounge, meeting
  | 'sideTable' | 'pouf' | 'phoneBooth' | 'magazineRack'
  // walls, windows, ceilings
  | 'wallSconce' | 'curtain' | 'banner'
  // planting
  | 'tree' | 'greenWall'
  // story pieces
  | 'sculpture' | 'mobile' | 'cardCatalog' | 'libraryLadder' | 'globe' | 'typewriter' | 'trophyCase' | 'podium'
  | 'infoTotem' | 'fountain' | 'mannequin' | 'filmLight' | 'scaffold';

export interface DecorDef {
  type: 'decor';
  kind: DecorKind;
  pos: Vec3;               // centre of the fitted bounding box
  size: Vec3;              // full extents x, y, z of the bounding box (before rotY)
  rotY?: number;           // degrees; 0 => the model's front faces +Z
  variant?: number;        // 0,1,2… picks a colour/shape variant (deterministic)
  color?: string;          // optional accent colour (upholstery, cabinet paint…)
  label?: Txt;             // optional text (screens, picture captions, exit signs)
  collide?: boolean;       // default false: add a fixed cuboid collider of `size` (rarely needed)
  /**
   * Stops the player, nothing else: props, the held prop and every ray ignore it, so it cannot change a
   * puzzle. The blocker reaches at least 2.5 m up so that it can never be climbed. For furniture that has no
   * collider of its own; keep it within reach (3 m) of open floor so no prop can get lost behind it.
   */
  blocksPlayer?: boolean;
}

// ───────────────────────────── solutions (automated playtests) ─────────────────────────────
/**
 * Scripted solution executed by scripts/e2e.mjs through window.__scope. Solutions must be
 * achievable by a human: NO teleports. Movement only via walkTo / move.
 */
export type SolveStep =
  | { op: 'walkTo'; to: Vec2; tol?: number; maxSteps?: number; jump?: boolean } // steer on XZ plane
  | { op: 'move'; forward?: number; right?: number; jump?: boolean; steps: number }
  | { op: 'look'; yaw: number; pitch: number }
  | { op: 'lookAt'; target: Vec3 }
  | { op: 'grab'; expect?: string }      // must succeed; expect = prop id
  | { op: 'drop' }
  | { op: 'rotate'; steps: number }      // held-object yaw, 15° per step
  | { op: 'wait'; steps: number }        // fixed 1/60 s steps
  | { op: 'expect'; signal?: string; value?: boolean; complete?: boolean; heldScaleMin?: number; heldScaleMax?: number }
  | { op: 'shot'; name: string };        // screenshot for visual review

export interface LevelModule {
  level: LevelDef;
  solution: SolveStep[];
}

// ───────────────────────────── runtime debug API (window.__scope) ─────────────────────────────
export interface DebugPropState { pos: Vec3; scale: number; mass: number; sleeping: boolean; held: boolean }
export interface DebugState {
  levelId: string | null;
  complete: boolean;
  time: number;                        // level timer seconds
  player: { pos: Vec3; yaw: number; pitch: number; grounded: boolean; eye: Vec3 };
  aim: { propId: string | null; dist: number | null }; // what the crosshair is on
  held: string | null;
  heldScale: number | null;
  signals: Record<string, boolean>;
  props: Record<string, DebugPropState>;
  doors: Record<string, number>;       // 0 closed … 1 open
}

export interface ScopeDebugAPI {
  ready: boolean;
  levelIds(): string[];
  load(levelId: string): Promise<void>; // loads + starts immediately (no intro), timer reset
  state(): DebugState;
  look(yawDeg: number, pitchDeg: number): void;
  lookAt(target: Vec3): void;
  /** Hold movement input for `steps` fixed steps (advances the simulation). */
  move(input: { forward?: number; right?: number; jump?: boolean }, steps: number): void;
  grab(): boolean;                     // pick up the prop under the crosshair (within reach)
  drop(): void;
  rotateHeld(steps: number): void;
  step(n: number): void;               // advance n fixed steps with no input
  render(): void;                      // force a render (for screenshots)
  setRealtime(on: boolean): void;
  /** Dev only: teleport. Never used by solutions. */
  teleport(pos: Vec3, yawDeg?: number, pitchDeg?: number): void;
}

// ───────────────────────────── persistence ─────────────────────────────
/** Graphics tier. low: no post FX, 1× pixels · medium: SSAO-lite + bloom · high: full post FX · ultra: + extra resolution/effects. */
export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export interface Settings {
  lang: Lang;
  sensitivity: number;    // 0.2 … 3, default 1
  invertY: boolean;
  fov: number;            // 60 … 100, default 75
  quality: Quality;
  masterVolume: number;   // 0 … 1
  music: boolean;
  showTimer: boolean;
}

export interface Progress {
  unlocked: number;                     // highest level order unlocked (1-based)
  best: Record<string, number>;         // levelId -> best ms
  completed: Record<string, boolean>;
}

// ───────────────────────────── UI contracts ─────────────────────────────
export interface LevelMeta { id: string; order: number; ticket: string; title: Txt; objective: Txt; parSeconds?: number }
export type CrosshairState = 'idle' | 'grabbable' | 'holding' | 'blocked';

export interface LeaderboardRow { rank: number; name: string; timeMs: number; isYou?: boolean }

export interface LevelResult {
  level: LevelMeta;
  timeMs: number;
  bestMs: number | null;      // previous best (before this run)
  isNewBest: boolean;
  hasNext: boolean;
}

export interface EndingSummary { totalBestMs: number | null; levelsCompleted: number; levelsTotal: number }

/** Events the UI emits; implemented by the App controller (src/app.ts). */
export interface UIEvents {
  onStart(): void;                       // title "Start"/"Continue"
  onSelectLevel(levelId: string): void;
  onIntroDismissed(): void;              // user clicked the intro card (request pointer lock here)
  onResume(): void;
  onRestart(): void;
  onQuitToTitle(): void;
  onNextLevel(): void;
  onSubmitName(name: string): void;      // leaderboard name entered/changed
  onSettingsChanged(s: Settings): void;
  onOpenLeaderboard(levelId: string): void;
}

export interface UIController {
  mount(root: HTMLElement, events: UIEvents, settings: Settings): void;
  setLang(lang: Lang): void;
  showTitle(info: { continueLevel: LevelMeta | null; levels: LevelMeta[]; progress: Progress }): void;
  showLevelSelect(levels: LevelMeta[], progress: Progress): void;
  showLevelIntro(level: LevelMeta): void;
  showPlaying(level: LevelMeta): void;
  showPause(level: LevelMeta): void;
  showLevelComplete(result: LevelResult, playerName: string | null): void;
  showEnding(summary: EndingSummary): void;
  showSettings(): void;
  // HUD (cheap; may be called every frame)
  setTimer(seconds: number): void;
  setCrosshair(state: CrosshairState): void;
  setHoldInfo(info: { scale: number; massKg: number } | null): void;
  toast(text: Txt, opts?: { ms?: number; kind?: 'hint' | 'memo' | 'warn' | 'good' }): void;
  /** Dismiss every visible toast (level load / restart / next level). Optional (additive). */
  clearToasts?(): void;
  // leaderboard panel (on level complete / leaderboard screen)
  setLeaderboard(levelId: string, rows: LeaderboardRow[] | 'loading' | 'offline'): void;
  setSubmitState(state: 'idle' | 'sending' | 'sent' | 'offline' | 'rejected', rank?: number): void;
  setLoading(progress: number | null): void; // boot loading bar (null hides)
}

// ───────────────────────────── audio contract ─────────────────────────────
export type Sfx =
  | 'grab' | 'drop' | 'land' | 'plateOn' | 'plateOff' | 'doorOpen' | 'doorClose'
  | 'beamBreak' | 'fieldReject' | 'illusionSolve' | 'levelComplete' | 'step' | 'jump'
  | 'uiClick' | 'uiHover' | 'deny';

export interface AudioEngine {
  /** Call from a user gesture. Safe to call multiple times. */
  unlock(): void;
  play(name: Sfx, opts?: { volume?: number; pitch?: number }): void;
  /** Continuous scaling "whoosh": rate = d(ln scale)/dt (signed), scale = current scale. 0 → silent. */
  setScaling(rate: number, scale: number): void;
  setMusic(on: boolean): void;
  setMasterVolume(v: number): void;
  setPaused(paused: boolean): void;
}

// ───────────────────────────── leaderboard contract ─────────────────────────────
export interface LeaderboardClient {
  readonly enabled: boolean;              // false when env not configured
  top(levelId: string, limit?: number): Promise<LeaderboardRow[]>;
  submit(levelId: string, name: string, timeMs: number): Promise<{ ok: boolean; rank?: number; reason?: string }>;
  stats(): Promise<Record<string, number> | null>; // levelId -> completions
}
