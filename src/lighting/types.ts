/**
 * Baked lighting: shared types (docs/GRAPHICS.md §3, §4).
 *
 * THE INTERFACE FOR THE EXPORTER (src/lighting/export.ts) is `getBakeReceivers()` in ./index.ts, which
 * returns the `BakeReceivers` of the level that is loaded right now. Nothing else needs to be read.
 */
import type * as THREE from 'three';
import type { BakedLightDef, Vec3 } from '../types';

export type GiKind = 'lightmap' | 'vertex' | 'volume' | 'none';

/** One static mesh that stores baked light. World transform = `mesh.matrixWorld` (never moves). */
export interface BakeReceiver {
  mesh: THREE.Mesh;
  /** `mesh.userData.gi`: where the light is stored. */
  kind: 'lightmap' | 'vertex';
  /** Unique within the level (`mesh.name` + occurrence index) and stable across tiers / languages. */
  key: string;
  /**
   * 'vertex': first slot of this mesh in the level's vertex stream (`mesh.userData.scVertexOffset`).
   * Slot of vertex `i` of `mesh.geometry` = vertexOffset + i. -1 for 'lightmap'.
   */
  vertexOffset: number;
  vertexCount: number;
  /** False for decals and cut-outs (painted wall text, alpha-tested letters): light passes through them. */
  occludes: boolean;
}

/**
 * Static or closed-state mesh that blocks / emits light but stores none: glass, sky windows, closed
 * doors, unlit emissive geometry (neon, screens, `glow`), solids of the `void` material.
 */
export interface BakeOccluder {
  mesh: THREE.Mesh;
  /**
   * 'opaque'   blocks light (and emits when its material does)
   * 'glass'    filters light
   * 'portal'   skyWindow: a painted backdrop. Any ray that hits it from the room sees the SKY function (for
   *            shadow rays towards the sun: unoccluded), WHATEVER IS BEHIND IT. Many of them are
   *            panels mounted on a solid wall. The realtime sun shadow does the same.
   * 'emitter'  unlit surface: radiance = its (HDR) colour × map × vertex colour; blocks light
   */
  role: 'opaque' | 'glass' | 'portal' | 'emitter';
}

/** Light sources of the bake that are not geometry, all resolved (preset × def.visual). */
export interface BakeLighting {
  /** `irradiance` = on a surface facing the sun (linear RGB). `toSun` is a unit vector. Radius in radians. */
  sun: { toSun: Vec3; irradiance: Vec3; angularRadius: number };
  /** Radiance (linear RGB) seen by rays that leave through an opening or hit a portal. */
  sky: { zenith: Vec3; horizon: Vec3; ground: Vec3 };
  /** Level point lights (`LightDef`) + `def.visual.lights`. Colours are sRGB hex strings. */
  lights: BakedLightDef[];
}

export interface BakeVolume {
  /**
   * The cell with integer coordinate (x, y, z) stores the light at
   * `min + (index + 0.5) / dims * (max - min)`; x is the fastest index, then y, then z.
   */
  min: Vec3;
  max: Vec3;
  dims: [number, number, number];
}

export interface BakeReceivers {
  levelId: string;
  /** Changes when any receiver's positions, uv1 or vertex count change. Goes into scene.json as is. */
  geomHash: string;
  /** Lightmap atlas only (exact), and the bake-relevant parts of the level definition. */
  layoutHash: string;
  defHash: string;
  bounds: { min: Vec3; max: Vec3 };
  /**
   * Atlas size. `uv1` of lightmap receivers is in 0‥1 and chart edges sit EXACTLY on texel centres:
   * texel (i, j) covers the surface point whose uv1 = ((i + 0.5) / width, (j + 0.5) / height), with
   * j = 0 the FIRST row of the raw arrays (v = 0, no flip). Coverage must therefore include texels whose
   * centre lies exactly on a triangle's edge. Charts have ≥ 2 free texels around them (dilate into them).
   * Faces nobody can see share one 1-texel chart (all three uv1 equal: a degenerate triangle in uv
   * space, position arbitrary): skip triangles with zero uv area.
   */
  lightmap: { width: number; height: number; texelsPerMetre: number };
  /** Total number of slots of the vertex stream. */
  vertexCount: number;
  receivers: BakeReceiver[];
  occluders: BakeOccluder[];
  lighting: BakeLighting;
  volume: BakeVolume;
  /**
   * JSON-safe description of the receivers that the runtime validates against (per mesh, tolerant).
   * The exporter copies `{ layoutHash, defHash, table }` verbatim to `scene.json` as an extra member
   * `receivers`; pack.mjs stores it in the .scb.
   */
  table: ReceiverSignature[];
}

/** Rounded facts about one receiver, compared with a tolerance (never bit-exact: trig differs per browser). */
export interface ReceiverSignature {
  key: string;
  kind: 'lightmap' | 'vertex';
  offset: number;
  count: number;
  /** World AABB (min xyz, max xyz) and mean position, metres, 3 decimals. */
  box: [number, number, number, number, number, number];
  mean: [number, number, number];
}

/** Mesh-level overrides the exporter must honour (all optional, on `mesh.userData`). */
export interface GiUserData {
  /** Receiver kind. */
  gi?: GiKind;
  /** First slot in the vertex stream (kind 'vertex'). */
  scVertexOffset?: number;
  /**
   * Emitted radiance (linear RGB) of the whole mesh. When present it REPLACES what the material gives:
   * ceiling panels carry their lamp here, and [0,0,0] marks fake self-illumination and signal lamps.
   */
  giEmissive?: Vec3;
  /** Never export this mesh (shadow proxies, decals, glow cards, dynamic things). */
  giSkip?: boolean;
}
