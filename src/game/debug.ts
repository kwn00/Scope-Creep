/**
 * window.__scope — deterministic debug / automation API (see ScopeDebugAPI in src/types.ts).
 * Always installed (harmless); used by scripts/e2e.mjs in `?test=1` mode.
 */
import type { DebugPropState, DebugState, ScopeDebugAPI, Vec3 } from '../types';
import type { Game } from './Game';
import type { MoveInput } from './input';
import { DEG, RAD, forwardFromYawPitch, yawToward } from './util';
import * as THREE from 'three';

export interface DebugHost {
  game: Game;
  levelIds(): string[];
  /** Load a level and start it immediately (no intro), timer reset. */
  load(levelId: string): Promise<void>;
}

export function createDebugAPI(host: DebugHost): ScopeDebugAPI {
  const game = host.game;
  const eye = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const still: MoveInput = { forward: 0, right: 0, jump: false };

  const r3 = (n: number) => Math.round(n * 1000) / 1000;
  const v3 = (v: { x: number; y: number; z: number }): Vec3 => [r3(v.x), r3(v.y), r3(v.z)];

  const api: ScopeDebugAPI = {
    ready: false,

    levelIds: () => host.levelIds(),

    load: (levelId: string) => host.load(levelId),

    state(): DebugState {
      const rt = game.runtime;
      if (!rt) {
        return {
          levelId: null, complete: false, time: 0,
          player: { pos: [0, 0, 0], yaw: 0, pitch: 0, grounded: false, eye: [0, 0, 0] },
          aim: { propId: null, dist: null }, held: null, heldScale: null, signals: {}, props: {}, doors: {},
        };
      }
      const p = rt.player;
      p.eye(eye);
      forwardFromYawPitch(p.yaw, p.pitch, dir);
      const aim = rt.grab.aim(eye, dir);
      const props: Record<string, DebugPropState> = {};
      for (const pr of rt.props.list) {
        const bodyMass = pr.held ? 0 : pr.body.mass();
        props[pr.id] = {
          pos: v3(pr.curPos),
          scale: Math.round(pr.scale * 1e5) / 1e5,
          mass: Math.round((bodyMass > 0 ? bodyMass : pr.mass) * 1000) / 1000,
          sleeping: pr.held ? false : pr.body.isSleeping(),
          held: pr.held,
        };
      }
      const doors: Record<string, number> = {};
      for (const d of rt.doors) doors[d.id] = Math.round(d.openness * 1000) / 1000;
      return {
        levelId: rt.def.id,
        complete: game.complete,
        time: Math.round(game.time * 1000) / 1000,
        player: {
          pos: v3(p.feet),
          yaw: r3(p.yaw * RAD),
          pitch: r3(p.pitch * RAD),
          grounded: p.grounded,
          eye: v3(eye),
        },
        aim: { propId: aim.prop?.id ?? null, dist: aim.dist === null ? null : r3(aim.dist) },
        held: rt.grab.held?.id ?? null,
        heldScale: rt.grab.held ? Math.round(rt.grab.scale * 1e5) / 1e5 : null,
        signals: rt.signals.snapshot(),
        props,
        doors,
      };
    },

    look(yawDeg: number, pitchDeg: number): void {
      game.debugLook(yawDeg * DEG, pitchDeg * DEG);
    },

    lookAt(target: Vec3): void {
      const rt = game.runtime;
      if (!rt) return;
      rt.player.eye(eye);
      const dx = target[0] - eye.x, dy = target[1] - eye.y, dz = target[2] - eye.z;
      const yaw = yawToward(eye.x, eye.z, target[0], target[2]);
      const pitch = Math.atan2(dy, Math.hypot(dx, dz));
      game.debugLook(yaw, pitch);
    },

    move(input: { forward?: number; right?: number; jump?: boolean }, steps: number): void {
      const m: MoveInput = { forward: input.forward ?? 0, right: input.right ?? 0, jump: !!input.jump };
      if (steps > 0 && (m.forward !== 0 || m.right !== 0 || m.jump)) game.input.poke();
      for (let i = 0; i < steps; i++) game.stepOnce(m);
    },

    grab(): boolean {
      game.input.poke();
      return game.debugGrab() === 'ok';
    },

    drop(): void {
      game.debugDrop();
    },

    rotateHeld(steps: number): void {
      game.runtime?.grab.rotate(steps);
    },

    step(n: number): void {
      for (let i = 0; i < n; i++) game.stepOnce(still);
    },

    render(): void {
      game.renderFrame(0, 1);
    },

    setRealtime(on: boolean): void {
      game.realtime = on;
    },

    teleport(pos: Vec3, yawDeg?: number, pitchDeg?: number): void {
      game.debugTeleport(pos, yawDeg, pitchDeg);
    },
  };
  return api;
}
