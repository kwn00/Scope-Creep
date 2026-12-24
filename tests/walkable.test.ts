/**
 * Free play: a curious player goes everywhere, not only where the scripted solution does. For every level this floods
 * the places one can stand on, with the furniture that stops the player (`blocksPlayer`) and without it, and checks that
 *   - the furniture does not touch the scripted solution (same time with and without it, in the complete simulation),
 *   - everything a player needs stays within reach: props, lift, viewpoints, the scale that weighs people,
 *   - whatever lies behind or inside a model can still be picked up,
 *   - nobody ends up hanging between two edges, where one neither stands nor falls and so can never jump out.
 * Real Rapier and the real controller, no WebGL.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

vi.mock('../src/art', async () => {
  const T = await import('three');
  return { getMaterial: () => new T.MeshBasicMaterial(), applyBoxUVs: () => {}, buildPropMesh: () => new T.Group(), makeSign: () => new T.Group() };
});

import { CONFIG } from '../src/config';
import { FLAGS, GROUPS, IDENTITY_ROT, QUERY, initPhysics } from '../src/game/physics';
import { Player, PLAYER_CENTER } from '../src/game/player';
import { PropSystem } from '../src/game/props';
import { GrabSystem } from '../src/game/grab';
import { BeamElement } from '../src/game/elements/beam';
import { playerBlocker } from '../src/game/elements/decor';
import { DoorElement } from '../src/game/elements/door';
import { ExitElement } from '../src/game/elements/exit';
import { FieldElement } from '../src/game/elements/field';
import { IllusionElement } from '../src/game/elements/illusion';
import { PlateElement } from '../src/game/elements/plate';
import { Phase, SignalBus, type ElementCtx, type GameElement } from '../src/game/elements/types';
import { DisposeBin, forwardFromYawPitch } from '../src/game/util';
import { LEVELS } from '../src/levels';
import type { DecorDef, LevelDef, LevelModule, SolveStep, Vec3 } from '../src/types';

const DT = CONFIG.FIXED_DT;
const DEG = Math.PI / 180;
const audio = { play() {}, setScaling() {} };
const ui = { toast() {}, setHoldInfo() {} };

/**
 * Places where one hangs today, by level (x, z): between a low box and a wall, or a box and a piece of furniture.
 * Take an entry out together with its cause; do not add any.
 */
const HANGS: Record<string, Array<[number, number]>> = {
  'sc-101': [[-5.51, -23.51], [-6.49, -30.09], [-2.6, 0.51], [6.69, -0.31], [6.69, 7.29]],                   // behind plants
  'sc-102': [[2.9, 5.69], [3.35, 5.69], [6.76, 5.69], [7.68, 5.69], [-7.69, 5.69], [-7.65, -5.14], [-7.65, -13.69], [7.69, -13.67]],
  'sc-103': [[1.75, -1.82]],                                                                               // boxes in the closet
  'sc-107': [[5.35, -0.31]],
  'sc-108': [[-3.02, -0.35]],                                                                              // behind the green sofa
  'sc-109': [[6.55, -8.71]],                                                                               // end of the legal desk
  'sc-110': [[-10.7, -36.1], [-10.7, -36.95], [-10.69, -2.41]],
};
/** Corners where a small thing is out of reach only because of the furniture (x, z). Same rule. */
const LOST: Record<string, Array<[number, number]>> = {};

beforeAll(async () => {
  (globalThis as { document?: unknown }).document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => null }) };
  await initPhysics();
});

const furniture = (l: LevelDef): DecorDef[] => l.elements.filter((e): e is DecorDef => e.type === 'decor' && !!e.blocksPlayer);

/** Everything of a level that somebody or something can bump into, without pictures. */
class Sim {
  readonly world = new RAPIER.World({ x: 0, y: CONFIG.GRAVITY, z: 0 });
  readonly props: PropSystem;
  readonly player: Player;
  readonly grab: GrabSystem;
  readonly signals = new SignalBus();
  private readonly elements: GameElement[];
  done = false;
  steps = 0;
  private readonly eye = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();

  constructor(readonly def: LevelDef, blockers: boolean) {
    const { world } = this;
    world.timestep = DT;
    world.numSolverIterations = 8;
    const q = new THREE.Quaternion();
    for (const s of def.solids) {
      if (s.collide === false) continue;
      const r = s.rot ?? [0, 0, 0];
      q.setFromEuler(new THREE.Euler(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ'));
      world.createCollider(RAPIER.ColliderDesc.cuboid(s.size[0] / 2, s.size[1] / 2, s.size[2] / 2).setTranslation(...s.pos).setRotation(q)
        .setFriction(0.9).setCollisionGroups(s.layer === 'propsOnly' ? GROUPS.propsOnly : GROUPS.world));
    }
    const root = new THREE.Group();
    this.props = new PropSystem(world, root, audio);
    this.player = new Player(world, this.props, audio);
    this.player.teleport(...def.spawn.pos, def.spawn.yaw * DEG, (def.spawn.pitch ?? 0) * DEG);
    this.grab = new GrabSystem(world, this.props, this.player, { ui, audio });
    for (const p of def.props) this.props.add(p);
    const ctx: ElementCtx = {
      world, root, signals: this.signals, player: this.player, props: this.props, grab: this.grab, bin: new DisposeBin(), ui, audio,
      complete: () => { this.done = true; }, isComplete: () => this.done,
    };
    const made = def.elements.flatMap((e): GameElement[] => {
      switch (e.type) {
        case 'plate': return [new PlateElement(ctx, e, { x: def.spawn.pos[0], z: def.spawn.pos[2] }, def.solids)];
        case 'door': return [new DoorElement(ctx, e)];
        case 'exit': return [new ExitElement(ctx, e)];
        case 'field': return [new FieldElement(ctx, e)];
        case 'beam': return [new BeamElement(ctx, e)];
        case 'illusion': return [new IllusionElement(ctx, e)];
        default: return [];
      }
    });
    this.elements = made.sort((a, b) => a.phase - b.phase);
    this.props.beforeStep();
    world.step();
    this.props.afterStep(DT);
    for (const e of made) if (e.phase === Phase.Produce) e.update?.(DT);
    for (const e of made) e.prime?.();
    if (blockers) for (const d of furniture(def)) playerBlocker(world, d);
  }

  step(forward = 0, right = 0, jump = false): void {
    const p = this.player;
    p.step({ forward, right, jump }, jump, DT);
    this.look();
    this.grab.update(this.eye, this.dir, p.yaw, DT);
    this.props.beforeStep();
    this.world.step();
    this.props.afterStep(DT);
    p.resolveOverlaps();
    for (const e of this.elements) e.update?.(DT);
    this.props.respawnFallen(this.def.killY ?? -20);
    if (!this.done) this.steps++;
  }

  private look(): void {
    this.player.eye(this.eye);
    forwardFromYawPitch(this.player.yaw, this.player.pitch, this.dir);
  }

  /** One step of a scripted solution, as scripts/e2e.mjs does it. */
  play(s: SolveStep): string | null {
    const p = this.player;
    if (s.op === 'walkTo') {
      let best = Infinity, since = 0;
      for (let i = 0; i < (s.maxSteps ?? 900); i++) {
        const dx = s.to[0] - p.feet.x, dz = s.to[1] - p.feet.z, d = Math.hypot(dx, dz);
        if (d <= (s.tol ?? 0.35)) return null;
        p.setLook(Math.atan2(-dx, -dz), p.pitch);
        if (d < best - 0.01) { best = d; since = 0; } else since++;
        const jump = !!s.jump && since > 10 && p.grounded;
        if (jump) since = 0;
        this.step(Math.min(1, Math.max(0.12, d / 0.9)), 0, jump);
      }
      return `cannot walk to ${s.to}, stopped at ${p.feet.toArray().map((v) => v.toFixed(2))}`;
    }
    if (s.op === 'move') for (let i = 0; i < s.steps; i++) this.step(s.forward ?? 0, s.right ?? 0, !!s.jump);
    if (s.op === 'wait') for (let i = 0; i < s.steps; i++) this.step();
    if (s.op === 'look') p.setLook(s.yaw * DEG, s.pitch * DEG);
    if (s.op === 'lookAt') {
      this.look();
      const [dx, dy, dz] = [s.target[0] - this.eye.x, s.target[1] - this.eye.y, s.target[2] - this.eye.z];
      p.setLook(Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
    }
    if (s.op === 'rotate') this.grab.rotate(s.steps);
    this.look();
    if (s.op === 'grab' && this.grab.tryGrab(this.eye, this.dir, p.yaw, true) !== 'ok') return 'nothing to grab';
    if (s.op === 'grab' && s.expect && this.grab.held?.id !== s.expect) return `grabbed ${this.grab.held?.id}`;
    if (s.op === 'drop' && !this.grab.drop(this.eye, this.dir, p.yaw)) return 'no room to drop';
    if (s.op === 'expect' && s.signal !== undefined && this.signals.get(s.signal) !== (s.value ?? true)) return `signal ${s.signal}`;
    return null;
  }
}

/** Plays the solution; every tenth of a second where the player was. */
function solve(m: LevelModule, blockers: boolean): { steps: number; path: Vec3[]; error: string | null } {
  const s = new Sim(m.level, blockers);
  const path: Vec3[] = [];
  let error: string | null = null;
  for (const st of m.solution) {
    if ((error = s.play(st))) break;
    if (s.player.grounded) path.push(s.player.feet.toArray() as Vec3);
  }
  for (let i = 0; i < 600 && !s.done; i++) s.step();
  const out = { steps: s.steps, path, error: error ?? (s.done ? null : 'not complete') };
  s.world.free();
  return out;
}

// ───────────────────────────── where can one stand? ─────────────────────────────

/** Grid of the search (m). */
const G = 0.1;
/** What the controller steps up while walking, and what a jump clears (builders.ts, config.ts). */
const RISE = 0.18, JUMP = 1.15;
const R = CONFIG.PLAYER_RADIUS;
type V3 = { x: number; y: number; z: number };

/** The rooms with all doors open and without any props. */
class Rooms {
  readonly world: RAPIER.World;
  readonly player: Player;
  /** Places to stand, by column and height. */
  readonly spots: Vec3[] = [];
  private readonly columns = new Map<number, number[]>();
  /** Where the ground under a column is an edge and something else stands in the way of sliding off it. */
  private readonly edges = new Map<string, Vec3>();
  private readonly capsule = new RAPIER.Capsule(CONFIG.PLAYER_HALF_HEIGHT, R + 0.004);
  private readonly p: V3 = { x: 0, y: 0, z: 0 };

  constructor(readonly def: LevelDef, blockers: boolean) {
    const open: LevelDef = { ...def, props: [], elements: def.elements.filter((e) => ['plate', 'exit', 'field'].includes(e.type)) };
    const s = new Sim(open, false);
    this.world = s.world;
    this.player = s.player;
    if (blockers) for (const d of furniture(def)) playerBlocker(this.world, d);
    this.world.step();
  }

  private free(x: number, feet: number, z: number): boolean {
    this.p.x = x; this.p.y = feet + PLAYER_CENTER; this.p.z = z;
    return !this.world.intersectionWithShape(this.p, IDENTITY_ROT, this.capsule, FLAGS.EXCLUDE_SENSORS, QUERY.playerMove, this.player.collider);
  }

  /** Lands somebody who lets himself down in this column. */
  private down(x: number, feet: number, z: number): { y: number; n: V3 } | null {
    this.p.x = x; this.p.y = feet + PLAYER_CENTER; this.p.z = z;
    const h = this.world.castShape(this.p, IDENTITY_ROT, { x: 0, y: -1, z: 0 }, this.capsule, 0, 60, true, FLAGS.EXCLUDE_SENSORS, QUERY.playerMove, this.player.collider);
    return h && { y: feet - h.time_of_impact + 0.011, n: h.normal1 };
  }

  private at(ix: number, iz: number, y: number, tol: number): number {
    return this.columns.get(ix * 10000 + iz)?.find((i) => Math.abs(this.spots[i][1] - y) < tol) ?? -1;
  }

  /** Whether one can stand within `r` (m) of a place at about its height. */
  near([x, y, z]: Vec3, r: number, tol = 0.4): boolean {
    const n = Math.ceil(r / G);
    const cx = Math.round(x / G) + 5000, cz = Math.round(z / G) + 5000;
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) if (Math.hypot(a, b) * G <= r + 1e-6 && this.at(cx + a, cz + b, y, tol) >= 0) return true;
    return false;
  }

  /** Walks, steps, jumps and falls from the given places to wherever that leads. */
  flood(from: Vec3[]): this {
    const queue: number[] = [];
    const add = (ix: number, iz: number, y: number): void => {
      if (this.at(ix, iz, y, 0.04) >= 0) return;
      const k = ix * 10000 + iz;
      this.columns.set(k, [...(this.columns.get(k) ?? []), this.spots.length]);
      queue.push(this.spots.length);
      this.spots.push([(ix - 5000) * G, y, (iz - 5000) * G]);
    };
    const killY = this.def.killY ?? -20;
    const enter = (ix: number, iz: number, feet: number): void => {
      const x = (ix - 5000) * G, z = (iz - 5000) * G;
      const g = this.down(x, feet, z);
      if (!g || g.y < killY) return;
      const slope = Math.hypot(g.n.x, g.n.z);
      if (slope > 0.05) {
        const [u, w] = [(0.34 * g.n.x) / slope, (0.34 * g.n.z) / slope];
        if (!this.free(x + u, g.y - 0.12, z + w) && !this.free(x - u, g.y - 0.12, z - w)) this.edges.set(`${ix},${iz},${Math.round(g.y / 0.1)}`, [x, g.y, z]);
      }
      add(ix, iz, g.y);
    };
    for (const [x, y, z] of from) for (const a of [0, 1, -1]) for (const b of [0, 1, -1]) {
      const ix = Math.round(x / G) + 5000 + a, iz = Math.round(z / G) + 5000 + b;
      if (this.free((ix - 5000) * G, y + 0.03, (iz - 5000) * G)) enter(ix, iz, y + 0.03);
    }
    while (queue.length) {
      const [x, y, z] = this.spots[queue.pop()!];
      const ix = Math.round(x / G) + 5000, iz = Math.round(z / G) + 5000;
      let head: boolean | null = null;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
        if ((!a && !b) || this.at(ix + a, iz + b, y, 0.02) >= 0) continue;
        const nx = x + a * G, nz = z + b * G;
        if (this.free(nx, y + 0.012, nz)) enter(ix + a, iz + b, y + 0.012);
        else if (this.free(nx, y + RISE, nz)) enter(ix + a, iz + b, y + RISE);
        else if ((head ??= this.free(x, y + JUMP, z)) && this.free(nx, y + JUMP, nz)) enter(ix + a, iz + b, y + JUMP);
      }
    }
    return this;
  }

  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });

  /** Only the places that `other` does not have. */
  without(other: Rooms): Rooms {
    const out: Rooms = Object.create(this, { spots: { value: this.spots }, columns: { value: new Map<number, number[]>() } });
    this.spots.forEach((s, i) => {
      if (other.near(s, G, 0.1)) return;
      const k = (Math.round(s[0] / G) + 5000) * 10000 + Math.round(s[2] / G) + 5000;
      out.columns.set(k, [...(out.columns.get(k) ?? []), i]);
    });
    return out;
  }

  /** Can a ball of radius r at p be picked up from one of the places to stand? */
  reaches(p: Vec3, r: number): boolean {
    const n = Math.ceil((CONFIG.REACH + r) / G);
    const cx = Math.round(p[0] / G) + 5000, cz = Math.round(p[2] / G) + 5000;
    const { origin: o, dir: d } = this.ray;
    for (let ring = 0; ring <= n; ring++) for (let a = -ring; a <= ring; a++) for (let b = -ring; b <= ring; b += Math.abs(a) === ring ? 1 : 2 * ring || 1) {
      for (const i of this.columns.get((cx + a) * 10000 + cz + b) ?? []) {
        const s = this.spots[i];
        o.x = s[0]; o.y = s[1] + CONFIG.EYE_HEIGHT; o.z = s[2];
        const h = Math.hypot(p[0] - o.x, p[2] - o.z) || 1;
        const [ux, uz] = [(p[0] - o.x) / h, (p[2] - o.z) / h];
        for (const [f, u, w] of [[0, 0.9, 0], [-0.8, 0.5, 0], [0, 0.2, 0.9], [0, 0.2, -0.9]]) {
          d.x = p[0] + (f * ux - w * uz) * r - o.x; d.y = p[1] + u * r - o.y; d.z = p[2] + (f * uz + w * ux) * r - o.z;
          const l = Math.hypot(d.x, d.y, d.z);
          if (l > CONFIG.REACH) continue;
          d.x /= l; d.y /= l; d.z /= l;
          const hit = this.world.castRay(this.ray, l, true, FLAGS.EXCLUDE_SENSORS, QUERY.hold);
          if (!hit || hit.timeOfImpact > l - 0.004) return true;
        }
      }
    }
    return false;
  }

  /** One step of the real controller; the world stands still. */
  private walk(forward: number, jump: boolean): void {
    const p = this.player;
    p.step({ forward, right: 0, jump }, jump, DT);
    p.body.setTranslation({ x: p.feet.x, y: p.feet.y + PLAYER_CENTER, z: p.feet.z }, true);
    p.collider.setTranslation({ x: p.feet.x, y: p.feet.y + PLAYER_CENTER, z: p.feet.z });
  }

  /**
   * Places where one is caught: no ground under the feet, and no way on, whichever of 24 directions is held (and the
   * jump key pressed) for two seconds. Looks at every such edge: lets go around there, and leans into eight directions.
   */
  hangs(): Vec3[] {
    const p = this.player;
    const found: Vec3[] = [];
    const tried = new Set<string>();
    const caught = (): boolean => {
      for (let i = 0, still = 0; i < 90; i++) {
        const { x, y, z } = p.feet;
        this.walk(p.yaw < 0 ? 0 : 1, false);
        if (p.grounded) return false;
        still = Math.hypot(p.feet.x - x, p.feet.y - y, p.feet.z - z) < 1e-3 ? still + 1 : 0;
        if (still > 9) return true;
      }
      return false;
    };
    const wayOut = (x: number, y: number, z: number): boolean => {
      for (let k = 0; k < 24; k++) {
        p.teleport(x, y, z, (k * 7 * Math.PI) / 12);
        p.vel.y = -8; // half a second of falling on the spot
        for (let i = 0; i < 120; i++) {
          this.walk(1, i % 12 === 0);
          if (p.grounded || Math.hypot(p.feet.x - x, p.feet.z - z) > 0.5 || p.feet.y < y - 0.6) return true;
        }
      }
      return false;
    };
    for (const [ex, ey, ez] of this.edges.values()) for (let k = -5; k < 8; k++) {
      const x0 = ex + (k === -4 ? 0.045 : k === -3 ? -0.045 : 0), z0 = ez + (k === -2 ? 0.045 : k === -1 ? -0.045 : 0);
      if (!this.free(x0, ey + 0.02, z0)) continue;
      p.teleport(x0, ey + 0.02, z0, k < 0 ? -1 : (k * Math.PI) / 4);
      if (!caught()) continue;
      const [x, y, z] = p.feet.toArray();
      const key = `${Math.round(x / 0.08)},${Math.round(y / 0.2)},${Math.round(z / 0.08)}`;
      if (tried.has(key) || found.some((f) => Math.hypot(f[0] - x, f[2] - z) < 0.3 && Math.abs(f[1] - y) < 0.5)) continue;
      tried.add(key);
      if (!wayOut(x, y, z)) found.push([x, y, z]);
    }
    return found;
  }
}

/** Distance (m, from above) to the box of a piece of furniture. */
function apart(d: DecorDef, x: number, z: number): number {
  const a = (d.rotY ?? 0) * DEG, dx = x - d.pos[0], dz = z - d.pos[2];
  const u = Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) - d.size[0] / 2, v = Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) - d.size[2] / 2;
  return Math.hypot(Math.max(0, u), Math.max(0, v));
}

const say = (p: Vec3): string => p.map((v) => v.toFixed(2)).join(' ');
const known = (list: Record<string, Array<[number, number]>>, id: string, p: Vec3): boolean => (list[id] ?? []).some(([x, z]) => Math.hypot(p[0] - x, p[2] - z) < 0.4);

describe.each(LEVELS.map((m) => [m.level.id, m] as const))('free play in %s', (id, m) => {
  const L = m.level;

  it('leaves room to walk, takes nothing out of reach, catches nobody', () => {
    // the furniture may not even brush the player who follows the script
    const bare = solve(m, false), now = solve(m, true);
    expect(now.error).toBeNull();
    expect(now.steps, 'the solution takes longer with the furniture').toBe(bare.steps);

    const seeds: Vec3[] = [L.spawn.pos, ...now.path];
    const before = new Rooms(L, false).flood(seeds);
    const after = new Rooms(L, true).flood(seeds);
    for (const p of [...L.props, ...L.elements.flatMap((e) => (e.type === 'illusion' ? [e.reward] : []))]) {
      const r = 0.05 * (p.scale ?? 1);
      if (before.reaches(p.pos, r)) expect(after.reaches(p.pos, r), `prop ${p.id} is out of reach`).toBe(true);
    }
    for (const e of L.elements) {
      if (e.type === 'exit') expect(after.near(e.pos, 0.4), 'no way into the lift').toBe(true);
      if (e.type === 'plate' && e.acceptsPlayer) expect(after.near(e.pos, 0.3), `scale ${e.id}`).toBe(true);
      if (e.type === 'illusion') expect(after.near([e.viewpoint[0], e.viewpoint[1] - CONFIG.EYE_HEIGHT, e.viewpoint[2]], (e.tolerance?.dist ?? 0.45) / 2), `viewpoint of ${e.id}`).toBe(true);
    }

    // a small thing that rolls behind or into the furniture, or into a corner it closes
    const r = 0.06;
    const gone = before.without(after);
    const lost: string[] = [];
    const seen = new Set<string>();
    const ball = new RAPIER.Ball(r);
    const spot = (x: number, feet: number, z: number): void => {
      const k = `${Math.round(x / G)},${Math.round(z / G)},${Math.round(feet / 0.3)}`;
      if (seen.has(k)) return;
      seen.add(k);
      const p = { x, y: feet + 0.4, z };
      if (after.world.intersectionWithShape(p, IDENTITY_ROT, ball, FLAGS.EXCLUDE_SENSORS, QUERY.hold)) return;
      const h = after.world.castShape(p, IDENTITY_ROT, { x: 0, y: -1, z: 0 }, ball, 0, 1, true, FLAGS.EXCLUDE_SENSORS, QUERY.hold);
      if (!h) return;
      const at: Vec3 = [x, p.y - h.time_of_impact, z];
      if (gone.reaches(at, r) && !after.reaches(at, r) && !known(LOST, id, at)) lost.push(say(at));
    };
    for (const d of furniture(L)) {
      const reach = Math.hypot(d.size[0], d.size[2]) / 2 + 1.5;
      for (let x = d.pos[0] - reach; x <= d.pos[0] + reach; x += G) for (let z = d.pos[2] - reach; z <= d.pos[2] + reach; z += G) if (apart(d, x, z) < 1.5) spot(x, d.pos[1] - d.size[1] / 2, z);
    }
    expect(lost, 'a thing that comes to lie there can no longer be picked up').toEqual([]);

    const hangs = after.hangs().filter((p) => !known(HANGS, id, p)).map(say);
    expect(hangs, 'between two edges, no ground under the feet, no way out').toEqual([]);
    before.world.free();
    after.world.free();
  }, 120_000);
});
