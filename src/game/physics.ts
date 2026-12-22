/**
 * Rapier bootstrap, collision-group layout and shape helpers.
 *
 * Group layout (32-bit: membership << 16 | filter). A pair interacts only if each side's membership
 * intersects the other side's filter — this applies both to the contact solver and to scene queries
 * (where the query's own groups play one side).
 *
 *   collider          membership    filter
 *   world solid       WORLD         everything
 *   door / plate pad  WORLD         everything            (kinematic bodies)
 *   propsOnly solid   PROPS_ONLY    PROP
 *   field             FIELD         PROP
 *   prop              PROP          WORLD|PROP|PLAYER|FIELD|PROPS_ONLY|SENSOR
 *   player capsule    PLAYER        0                     (only used by the character controller)
 *   player blocker    PLAYER_ONLY   PLAYER                (decor with `blocksPlayer`)
 *
 * Because the player capsule's filter is 0 no contact pair is ever created with it: dynamic props
 * never receive infinite-mass shoves from the kinematic player. The character controller still sees
 * props/world because the *query* groups (QUERY.playerMove) match their filters.
 *
 * A player blocker has a membership bit that no filter except the two player queries contains: props, held
 * placement, the crosshair, beams and plate sensors cannot see it.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../config';
import type { ColliderSpec } from '../catalog';

export { RAPIER };

let initPromise: Promise<void> | null = null;

/** Initialise the Rapier WASM module (idempotent). */
export function initPhysics(): Promise<void> {
  if (!initPromise) {
    // rapier3d-compat logs a deprecation notice for the no-arg form in some builds; harmless.
    initPromise = RAPIER.init();
  }
  return initPromise;
}

export function groups(membership: number, filter: number): number {
  return (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
}

const { GROUP_WORLD: W, GROUP_PROP: P, GROUP_PLAYER: PL, GROUP_SENSOR: S, GROUP_FIELD: F, GROUP_PROPS_ONLY: PO } = CONFIG;
/** Membership of colliders that exist for the player alone. */
const BLOCK = 0x0040;

export const GROUPS = {
  world: groups(W, 0xffff),
  propsOnly: groups(PO, P),
  field: groups(F, P),
  prop: groups(P, W | P | PL | F | PO | S),
  player: groups(PL, 0),
  playerOnly: groups(BLOCK, PL),
} as const;

export const QUERY = {
  /** Held placement + crosshair: everything a prop can collide with. */
  hold: groups(P, W | P | F | PO),
  /** Character controller sweep. */
  playerMove: groups(PL, W | P | BLOCK),
  /** World + kinematic (doors) only, used when pushing the player out of overlaps. */
  playerWorld: groups(PL, W | BLOCK),
  /** Plate sensors: props only. */
  sensorProps: groups(S, P),
  /** Beams: world (to cut the visual) + props. */
  beam: groups(S, W | P),
} as const;

export const FLAGS = RAPIER.QueryFilterFlags;

/** Rapier shape for a catalog collider at uniform `scale` (fresh object). */
export function makeShape(spec: ColliderSpec, scale: number): RAPIER.Shape {
  switch (spec.shape) {
    case 'box': return new RAPIER.Cuboid(spec.half[0] * scale, spec.half[1] * scale, spec.half[2] * scale);
    case 'ball': return new RAPIER.Ball(spec.radius * scale);
    case 'cylinder': return new RAPIER.Cylinder(spec.halfHeight * scale, spec.radius * scale);
  }
}

export function colliderDesc(spec: ColliderSpec, scale: number): RAPIER.ColliderDesc {
  switch (spec.shape) {
    case 'box': return RAPIER.ColliderDesc.cuboid(spec.half[0] * scale, spec.half[1] * scale, spec.half[2] * scale);
    case 'ball': return RAPIER.ColliderDesc.ball(spec.radius * scale);
    case 'cylinder': return RAPIER.ColliderDesc.cylinder(spec.halfHeight * scale, spec.radius * scale);
  }
}

/**
 * A single reusable query shape whose size is mutated in place. Rapier converts JS shapes to raw
 * WASM shapes on every query anyway, so mutating the JS fields is the cheapest way to query many
 * different scales without allocating new JS objects in hot loops.
 */
export class ScaledShape {
  readonly shape: RAPIER.Shape;
  private readonly spec: ColliderSpec;
  constructor(spec: ColliderSpec) {
    this.spec = spec;
    this.shape = makeShape(spec, 1);
  }
  set(scale: number): RAPIER.Shape {
    const s = this.spec;
    const sh = this.shape as unknown as { halfExtents?: { x: number; y: number; z: number }; radius?: number; halfHeight?: number };
    if (s.shape === 'box') {
      const he = sh.halfExtents!;
      he.x = s.half[0] * scale; he.y = s.half[1] * scale; he.z = s.half[2] * scale;
    } else if (s.shape === 'ball') {
      sh.radius = s.radius * scale;
    } else {
      sh.halfHeight = s.halfHeight * scale;
      sh.radius = s.radius * scale;
    }
    return this.shape;
  }
}

/**
 * Lowest Y of a catalog collider at `scale`, centred at the origin, rotated by quaternion `q`.
 * Returned as a positive "half extent along Y" (bottom = centre.y - result).
 */
export function halfExtentY(spec: ColliderSpec, scale: number, q: { x: number; y: number; z: number; w: number }): number {
  const { x, y, z, w } = q;
  // second row of the rotation matrix (world Y of each local axis)
  const r10 = 2 * (x * y + w * z);
  const r11 = 1 - 2 * (x * x + z * z);
  const r12 = 2 * (y * z - w * x);
  switch (spec.shape) {
    case 'box':
      return scale * (Math.abs(r10) * spec.half[0] + Math.abs(r11) * spec.half[1] + Math.abs(r12) * spec.half[2]);
    case 'ball':
      return scale * spec.radius;
    case 'cylinder': {
      const c = Math.abs(r11);
      return scale * (c * spec.halfHeight + Math.sqrt(Math.max(0, 1 - c * c)) * spec.radius);
    }
  }
}

export const IDENTITY_ROT: Readonly<{ x: number; y: number; z: number; w: number }> = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });
