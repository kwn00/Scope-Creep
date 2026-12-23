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
  /** Spot: visible beam in the haze, multiplier (default 1; 0 = none). Needs tier high. Scales with the haze density. */
  beam?: number;
  /**
   * Spot: how the light spreads, like the photometric file of a real luminaire. 'flood' (default) even with a soft
   * edge · 'spot' bright core, wide faint skirt · 'scallop' wall washer: crisp arched edge with a bright rim ·
   * 'par' two-stage beam of a theatre can · 'bulkhead' caged lamp: bars and a dark centre · 'ring' halo ·
   * 'gobo' broken by leaves · 'blinds' striped by slats. Lights of any level are baked: no runtime cost.
   */
  profile?: 'flood' | 'spot' | 'scallop' | 'par' | 'bulkhead' | 'ring' | 'gobo' | 'blinds';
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
  /** Look of the picture, relative to the lighting preset (src/art/environment.ts applyGrade). Never needs a new bake. */
  grade?: GradeDef;
  lights?: BakedLightDef[];
  /** Architecture on top of the solids (docs/ARCH_KIT.md): static, never collides, lit by and lighting the bake. */
  arch?: ArchDef[];
}

/** Per-level grade: everything is optional and relative to the lighting preset; 1 (or 0, or absent) changes nothing. */
export interface GradeDef {
  /** Multipliers: tonal contrast around mid grey, colour saturation, glow of bright things, corner darkening. */
  contrast?: number;
  saturation?: number;
  bloom?: number;
  vignette?: number;
  /** White balance, -1 (cooler) … 1 (warmer), and -1 (greener) … 1 (more magenta). */
  warmth?: number;
  tint?: number;
  /** Tint of the dark / bright parts (css, near white: '#dfe6ff'). Replaces the preset's. */
  shadows?: string;
  highlights?: string;
  /** How far the eye adapts to coloured light: 0 = orange light stays orange … 1 = a white wall is always white. */
  adapt?: number;
  /** Air: density is a multiplier; `falloff` per metre of height above `base`. */
  haze?: { density?: number; color?: string; base?: number; falloff?: number };
  /** Low-lying mist: top of the layer above `floor` (m), density (1 = clearly visible) and colour (css). */
  mist?: { floor?: number; height?: number; density?: number; color?: string };
  /** Dust motes in beams of light, multiplier (0 = none). */
  dust?: number;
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

/**
 * `tint` multiplies (sRGB css); `scale` stretches the pattern (1 = life size); `turn` rotates it; `matte` multiplies the
 * roughness (1 = as it comes, 1.6 = a waxed floor worn dull, for patches of low sun that would mirror it).
 */
export type Finish = FinishName | { name: FinishName; tint?: string; scale?: number; turn?: 0 | 90; matte?: number };

// ───────────────────────────── architecture kit (docs/ARCH_KIT.md; built by src/game/arch) ─────────────────────────────
/** Interior box of a room: x0, y0 (floor), z0, x1, y1 (ceiling), z1. Wall pieces sit on its faces. */
export type ArchBox = [number, number, number, number, number, number];
export type WallSide = 'n' | 's' | 'e' | 'w';

/** Decor slots (docs/GRAPHICS.md §7) a modelled part can be made of. */
export type ArchSlot =
  | 'paint' | 'gloss' | 'plastic' | 'rubber' | 'oak' | 'walnut' | 'birch' | 'ply' | 'metal' | 'steel' | 'chrome' | 'brass'
  | 'felt' | 'fabric' | 'velvet' | 'leather' | 'marble' | 'stone' | 'concrete' | 'cork' | 'perf';
/**
 * Material of a part: a slot or a finish, with an optional colour: 'brass', 'paint#22313a', 'walnut#c9a27e',
 * 'marbleGreen'. The colour multiplies (wood, metal and stone are coloured already) and costs no draw call.
 */
export type ArchMat = ArchSlot | FinishName | `${ArchSlot | FinishName}#${string}`;

/** Light given off by a piece. `flux`: a 0.6 × 1.2 m ceiling panel gives 17; per metre for strips, per lamp else. */
export interface ArchGlow {
  color?: string;
  /** Light in the bake (0 = decoration only). Every light has a sensible default. */
  flux?: number;
  /** How bright the lamp itself looks (display white = 1), default 5. */
  look?: number;
}

/** Wall pieces: which part of a wall. Openings, wall ends and signs are left out by themselves. */
export interface OnWall {
  box: ArchBox;
  wall: WallSide;
  /** From / to along the wall, world coordinates (x on n / s, z on e / w). Default: all of it. */
  s?: Vec2;
  /** From / to above the floor of the box (m). Default: floor to ceiling. */
  y?: Vec2;
}

export type MouldingProfile =
  // at the floor
  | 'skirt' | 'skirtTall' | 'skirtRound' | 'skirtSteel' | 'skirtShadow'
  // on the wall
  | 'dadoRail' | 'pictureRail' | 'bullnose' | 'cap' | 'bumper' | 'line' | 'ledge'
  // under the ceiling
  | 'cornice' | 'corniceSmall' | 'corniceDeco' | 'corniceStep' | 'shadowGap' | 'angle';

export type ArchDef =
  // ── walls
  /**
   * Cladding field: puts a finish on the wall itself (exact lightmap). `size` divides it into boards or slabs
   * with real joints (`gap`), a thickness and bevelled edges; without `size` it is one flush surface.
   */
  | (OnWall & {
      kind: 'field'; finish: Finish;
      /** Width × height of a panel (stretched a little to fit); 0 = undivided in that direction. */
      size?: Vec2;
      bond?: 'stack' | 'running';
      /** Joint width (default 0.006) and how far the panels stand off the wall (default 0.012, 0 = flush). */
      gap?: number; thick?: number;
      /** What shows in the joints: a metal strip or a dark shadow (default). */
      joint?: ArchMat;
      /** Strip around the field and its openings. */
      edge?: ArchMat;
      /** Mirror every second panel (book-matched stone, veneer). */
      book?: boolean;
      /** Colours (css, multiply) used panel by panel instead of the finish's tint. */
      tints?: string[];
    })
  /** Slats, battens, flutes, fins as true geometry on a backing. */
  | (OnWall & {
      kind: 'slats'; mat: ArchMat;
      shape?: 'square' | 'round' | 'vee' | 'flute';
      dir?: 'v' | 'h';
      /** Centre distance (default 0.06), width (default 0.6 × pitch) and depth (default 0.028; ≤ 0.03 below 2.4 m). */
      pitch?: number; width?: number; depth?: number;
      /** Backing behind the slats (default: dark felt). `false`: the wall. */
      back?: ArchMat | false;
      /** Every n-th gap is a light strip. */
      glow?: ArchGlow & { every: number };
      /** Slow wave in the depth (0..1). */
      wave?: number;
      edge?: ArchMat;
    })
  /** Framed joinery: stiles, rails and panels in rows from the bottom up. */
  | (OnWall & {
      kind: 'panelling'; mat: ArchMat;
      style?: 'raised' | 'flat' | 'bead' | 'moulded' | 'padded';
      /** Heights of the rows (relative; default one row). */
      rows?: number[];
      /** Panel width aimed at (default 0.9) and width of the frame (default 0.09). */
      pitch?: number; stile?: number;
      /** Material of the infill (default `mat`), of the bead around it, of the cap. */
      infill?: ArchMat; bead?: ArchMat; cap?: ArchMat | false;
    })
  /** A profile run along the wall: skirtings, rails, cornices. Interrupted by openings, mitred in the corners. */
  | (OnWall & {
      kind: 'moulding'; profile: MouldingProfile; mat: ArchMat;
      /** Height of the lower edge above the floor (default: where the profile belongs). */
      at?: number;
      /** Scale of the profile (default 1). */
      size?: number;
    })
  /** Hidden LED behind a timber, plaster or metal pelmet; washes the ceiling (`up`) or the wall. */
  | (OnWall & { kind: 'cove'; mat: ArchMat; drop?: number; out?: number; up?: boolean; glow?: ArchGlow })
  /** Pilasters, piers, buttresses, steel posts. */
  | (OnWall & {
      kind: 'piers'; mat: ArchMat;
      style?: 'flat' | 'fluted' | 'panel' | 'steelH' | 'brick' | 'deco';
      /** Centres (world, along the wall) or a rhythm that keeps clear of openings. */
      at?: number[]; every?: number;
      w?: number; d?: number;
      base?: ArchMat | false; capital?: ArchMat | false;
    })
  /** Recess cut into the wall (the collider stays flush), lined, lit, with shelves. */
  | (OnWall & {
      kind: 'niche'; at: number; w: number;
      depth?: number;
      mat?: ArchMat; back?: Finish; shelves?: number;
      frame?: ArchMat; glow?: ArchGlow | false; glass?: boolean;
    })
  /** Acoustic tiles in a pattern. */
  | (OnWall & {
      kind: 'tiles'; pattern: 'square' | 'hex' | 'triangle' | 'diamond' | 'plank' | 'arc' | 'scale';
      colors: string[]; mat?: ArchSlot;
      size?: number; thick?: number;
      /** Share of tiles that is there (default 1; less = a loose edge) and how colours spread. */
      fill?: number; mix?: 'random' | 'bands' | 'fade'; seed?: number;
    })
  /** Drilled board with pegs and small shelves. */
  | (OnWall & { kind: 'pegboard'; mat?: ArchMat; pegs?: ArchMat; pitch?: number; shelves?: number; seed?: number })
  /** Casing around doors and windows, instead of the automatic frame. */
  | (OnWall & {
      kind: 'surround'; style: 'steel' | 'timber' | 'bronze' | 'civic' | 'stone' | 'brick' | 'deco';
      mat?: ArchMat;
      to?: 'doors' | 'windows' | 'all';
      /** Only the opening nearest to this place (world, along the wall). */
      at?: number;
      w?: number;
      /** Window sill (default: like the casing). */
      sill?: ArchMat;
    })
  /** Glazing bars, transoms, frosted or reeded bands on windows and glass partitions. */
  | (OnWall & {
      kind: 'glazing'; mat: ArchMat; at?: number;
      cols?: number; rows?: number; transom?: number; bar?: number;
      /** Band of frosted glass, heights above the floor. */
      frost?: Vec2; reeded?: Vec2;
      /** Coloured panes. */
      tints?: string[];
    })
  /** Metal grille in front of or in an opening (bank counter, service window, shaft): `s` and `y` give its size. */
  | (OnWall & {
      kind: 'grille'; mat: ArchMat; style?: 'bars' | 'lattice' | 'deco';
      pitch?: number;
      /** Middle of the bars, metres out of the wall (default 0.018; negative: inside the opening). */
      z?: number;
    })
  /** Lamps on a wall. `at` = centres, or `every` metres. */
  | (OnWall & {
      kind: 'wallLight'; type: 'bulkhead' | 'batten' | 'washer' | 'picture' | 'globe' | 'updown' | 'strip';
      at?: number[]; every?: number; h: number;
      w?: number; mat?: ArchMat; glow?: ArchGlow; vertical?: boolean;
    })
  // ── painted
  /** Shapes and big type, painted on: crisp, lit like the wall, slightly worn. */
  | {
      kind: 'graphic';
      box: ArchBox;
      /** Where: walls, floor, ceiling. Without `eye` one face, with `eye` all that the picture falls on. */
      on: WallSide | 'floor' | 'ceiling' | Array<WallSide | 'floor' | 'ceiling'>;
      /** Origin of the drawing (m): along the wall / above the floor; floor and ceiling: x, z. */
      at?: Vec2;
      /** Turns floor and ceiling drawings (degrees; 0: the top of the letters points north). */
      turn?: number;
      scale?: number;
      shapes: ArchShape[];
      /** 'paint' (default) or 'surface': colour in the finish of the wall itself (brick, concrete). */
      mode?: 'paint' | 'surface';
      /** 0 crisp … 1 half gone. Default 0.15. */
      wear?: number;
      /**
       * Anamorphic: the drawing stands upright in the air, `look` metres in front of `eye` (world), and is
       * projected from there onto every face of `on`, columns and solids in between included.
       */
      eye?: Vec3; look?: Vec3;
    }
  // ── ceilings
  /** Coffered ceiling: a dropped plane with deep openings. */
  | {
      kind: 'coffers'; box: ArchBox; mat: ArchMat;
      shape?: 'rect' | 'round' | 'octagon';
      /** Openings across x and z. */
      grid: Vec2;
      /** Width of the ribs (default 0.3), depth ≤ 0.6 (default 0.28), steps in the sides. */
      rib?: number; depth?: number; steps?: 1 | 2 | 3;
      /** Finish of the ceiling inside. */
      field?: Finish;
      /** Hidden light around each opening, or a visible ring. */
      glow?: ArchGlow & { type?: 'cove' | 'ring' };
      /** Rosette, or a bead of another material around the opening. */
      bead?: ArchMat;
    }
  /** Panels hanging free: rectangles, rounds, clouds. */
  | {
      kind: 'rafts'; box: ArchBox; mat: ArchMat; edge?: ArchMat;
      /** x, z, width, depth (round: diameter in width) of every raft. */
      rafts: Array<[number, number, number, number]>;
      round?: boolean; drop?: number; thick?: number; glow?: ArchGlow;
    }
  /** Slats under the ceiling; `vault` bends the field into a barrel (sides that much lower). */
  | {
      kind: 'ceilingSlats'; box: ArchBox; mat: ArchMat;
      along: 'x' | 'z';
      pitch?: number; width?: number; depth?: number; drop?: number; vault?: number;
      back?: ArchMat | false;
      /** Every n-th slat is a light line. */
      glow?: ArchGlow & { every: number };
    }
  /** Acoustic baffles on wires. */
  | {
      kind: 'baffles'; box: ArchBox; along: 'x' | 'z'; colors: string[];
      pitch?: number; h?: number; thick?: number; drop?: number; len?: number; gapLen?: number;
      shape?: 'straight' | 'wave' | 'peak' | 'round'; mat?: ArchSlot;
    }
  /** Open grid. */
  | { kind: 'cells'; box: ArchBox; mat: ArchMat; cell?: number; depth?: number; drop?: number; blade?: number; back?: ArchMat | false }
  /** Beams, joists, purlins. */
  | {
      kind: 'beams'; box: ArchBox; mat: ArchMat; along: 'x' | 'z';
      at?: number[]; every?: number; w?: number; h?: number; drop?: number;
      type?: 'timber' | 'concrete' | 'steelI' | 'steelC';
      brackets?: ArchMat;
    }
  /** Roof trusses. `h` = depth, hanging from `drop` below the ceiling. */
  | {
      kind: 'trusses'; box: ArchBox; mat: ArchMat; span: 'x' | 'z';
      type?: 'king' | 'queen' | 'warren' | 'tube';
      at?: number[]; every?: number; h?: number; drop?: number; size?: number; steel?: ArchMat; purlins?: number;
    }
  /** Trapezoidal metal deck. */
  | { kind: 'deck'; box: ArchBox; mat: ArchMat; along: 'x' | 'z'; pitch?: number; depth?: number }
  /** Crane rail with trolley and hook. */
  | { kind: 'crane'; box: ArchBox; mat: ArchMat; along: 'x' | 'z'; at: number; trolley?: number; hook?: number; drop?: number; text?: string }
  // ── services
  /** Ducts, pipes, trays, conduits and light strings along a path. */
  | {
      kind: 'run'; type: 'duct' | 'ductRect' | 'pipe' | 'tray' | 'conduit' | 'festoon';
      path: Vec3[]; mat?: ArchMat;
      /** Radius of round ones, width × height of the others. */
      r?: number; size?: Vec2;
      /** Pipes side by side: number and distance. */
      n?: number; pitch?: number; mats?: ArchMat[];
      /** Height of the ceiling the hangers go up to; without it: no hangers. */
      hang?: number;
      /** Flanges, valves (m along the path), outlets every so many metres, code bands. */
      valves?: number[]; outlets?: number; band?: string;
      /** Cables in a tray, bulbs on a string. */
      cables?: string[]; glow?: ArchGlow; bulbs?: number; sag?: number;
    }
  // ── lamps under the ceiling
  | {
      kind: 'pendants'; box: ArchBox;
      type: 'linear' | 'ring' | 'globe' | 'cluster' | 'dome' | 'cylinder' | 'cone' | 'disc' | 'sputnik';
      /** x, z of every lamp (y: `drop` from the ceiling to its lower edge). */
      at: Vec2[];
      size?: number; drop?: number; along?: 'x' | 'z';
      mat?: ArchMat; cord?: ArchMat; glow?: ArchGlow;
      /** cluster: number of globes. */
      n?: number; seed?: number;
    }
  /** Lighting track with spots that point at `aim`. Combine with `spotLights()` from src/levels/arch.ts. */
  | { kind: 'track'; box: ArchBox; from: Vec2; to: Vec2; aim: Vec3[]; mat?: ArchMat; drop?: number; glow?: ArchGlow }
  /** Luminous strip or panel flush in a ceiling, wall or floor: LED seams, light slots, glowing skylight strips. */
  | {
      kind: 'strip'; box: ArchBox; on: 'floor' | 'ceiling' | WallSide;
      /** Pairs of points (x, z; on walls: along, height). */
      lines: Array<[number, number, number, number]>;
      /** Width, height of the trough (default: nearly flush). */
      w?: number; h?: number; mat?: ArchMat; glow?: ArchGlow;
    }
  // ── floors
  /** Finish on (parts of) the floor or the ceiling: all of it, `rects`, or a `border` [distance from the walls, width]. */
  | {
      kind: 'floor'; box: ArchBox; finish: Finish; on?: 'floor' | 'ceiling';
      /** x0, z0, x1, z1. */
      rects?: Array<[number, number, number, number]>;
      border?: Vec2;
      /** Strip along the edges. */
      edge?: ArchMat; edgeW?: number;
    }
  /** Flush inlays: strips of brass or stone, medallions, patterns that lead the eye. */
  | {
      kind: 'inlay'; box: ArchBox; mat: ArchMat;
      pattern: 'grid' | 'border' | 'rays' | 'perspective' | 'compass' | 'rings' | 'lines' | 'medallion';
      /** Centre / vanishing point (x, z). */
      at?: Vec2;
      size?: number; pitch?: number | Vec2; w?: number; n?: number;
      /** Second and third material (compass, medallion). */
      mat2?: ArchMat; mat3?: ArchMat;
      lines?: Array<[number, number, number, number]>;
    }
  /** Drains, floor boxes, thresholds. */
  | { kind: 'floorItem'; box: ArchBox; type: 'drain' | 'channel' | 'box' | 'threshold' | 'mat'; at: Array<[number, number, number, number]>; mat?: ArchMat }
  // ── columns, corners
  /** Angles on the outer corners of walls and columns in the box (all, or the ones nearest to `at`). */
  | { kind: 'corners'; box: ArchBox; mat: ArchMat; at?: Vec2[]; h?: number; leg?: number }
  /** Cladding for square columns (solids up to 1.3 m wide): all in the box, or the ones nearest to `at`. */
  | {
      kind: 'columns'; box: ArchBox; mat: ArchMat;
      style?: 'jacket' | 'slats' | 'fluted' | 'tile' | 'bands' | 'panel';
      at?: Vec2[]; h?: number;
      base?: ArchMat | false; capital?: ArchMat | false; trim?: ArchMat;
      bands?: Array<{ y: Vec2; mat: ArchMat }>;
    };

/** Drawing primitives of a `graphic`, metres, x to the right, y up (as seen by the reader). */
export type ArchShape = {
  color: string;
  /** Metallic or lit paint instead of matt. */
  mat?: ArchMat;
} & (
  | { t: 'rect'; x: number; y: number; w: number; h: number; turn?: number; r?: number }
  | { t: 'circle'; x: number; y: number; r: number; /** Ring: inner radius. */ hole?: number; /** Degrees, 0 = +x, counter-clockwise. */ arc?: Vec2 }
  | { t: 'poly'; pts: Vec2[] }
  | { t: 'line'; pts: Vec2[]; w: number; r?: number; closed?: boolean; dash?: Vec2 }
  | { t: 'arrow'; x: number; y: number; len: number; w: number; turn?: number }
  | { t: 'hazard'; x: number; y: number; w: number; h: number; pitch?: number }
  | {
      t: 'text'; text: string; x: number; y: number;
      /** Height of the capitals. */
      h: number;
      align?: 'l' | 'c' | 'r'; weight?: number; width?: number; track?: number; turn?: number;
      style?: 'solid' | 'stencil' | 'triple' | 'outline';
    }
);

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
  /** Look only: what the sign is made of. Left out, it follows from style, size and text (src/art/signs.ts). */
  finish?: SignFinish;
  /** Look only: what holds it. */
  mount?: SignMount;
  /** Look only: colour (sRGB css) of the paper, enamel, plastic, painted letters, picture frame or neon tube. */
  tint?: string;
}

export type SignFinish =
  | 'letter' | 'legal' | 'sticky' | 'form' | 'tiled'        // memo: printed sheet, handwritten pad page, sticky note, form on a clipboard, A3 sheets taped together
  | 'black' | 'oak' | 'walnut' | 'brass' | 'bare'           // poster: picture frame, or no frame at all
  | 'steel' | 'enamel' | 'plastic' | 'painted'              // label and arrow (also 'brass'): plate, or paint straight on the wall
  | 'smoked' | 'open';                                      // neon: smoked acrylic board, or tubes straight on the wall

export type SignMount = 'pin' | 'tape' | 'clip' | 'magnet' | 'screws' | 'none';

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
  | 'infoTotem' | 'fountain' | 'mannequin' | 'filmLight' | 'scaffold'
  // one-off hero models of a single level: variant = level number × 10 + 0 … 9, tools/blender/landmarks
  | 'landmark';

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
