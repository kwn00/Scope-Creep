/**
 * The end of a level: inside the lift the camera steps back and turns round, sees the doors shut on the room that was
 * just solved, and feels the car leave. Runs after the level is complete (the clock has stopped, nobody plays any more),
 * in front of the results. Enter, Space, Escape or a click ends it at once. (While the mouse is captured the browser keeps Escape to
 * itself and only lets go of the mouse: that ends it too.)
 */
import * as THREE from 'three';
import type { Game } from '../../game/Game';
import { ExitElement } from '../../game/elements/exit';
import { prefersReducedMotion } from '../dom';

/** Seconds until the results may come: on the clock of the lift, so that picture and doors stay together on a slow machine. */
const LENGTH = 2.1;
/** They come in any case after this long (s). */
const PATIENCE = 5;
const ease = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

export class LiftRide {
  private readonly game: Game;
  private cancel: (() => void) | null = null;

  constructor(game: Game) {
    this.game = game;
  }

  /** Resolves when the results may be shown. Never rejects. */
  start(): Promise<void> {
    this.stop();
    const { game } = this;
    const rt = game.runtime;
    const lift = rt?.elements.find((e): e is ExitElement => e instanceof ExitElement);
    if (!rt || !lift || prefersReducedMotion()) return Promise.resolve();
    const { player } = rt;
    const { pos, depth, yaw } = lift.car;
    const from = player.feet.clone();
    // the middle of the car, a little towards the mirror
    const back = depth * 0.2;
    const to = new THREE.Vector3(pos[0] - Math.sin(yaw) * back, from.y, pos[2] - Math.cos(yaw) * back);
    const y0 = player.yaw, p0 = player.pitch;
    // out of the door, the shorter way round
    let turn = yaw + Math.PI - y0;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    return new Promise((resolve) => {
      let raf = 0;
      const t0 = performance.now();
      const done = (): void => {
        if (!this.cancel) return;
        this.cancel = null;
        cancelAnimationFrame(raf);
        for (const k of ['keydown', 'pointerdown'] as const) window.removeEventListener(k, skip, true);
        document.removeEventListener('pointerlockchange', freed);
        resolve();
      };
      const skip = (e: Event): void => {
        // the keys that brought the player here are still down
        if (e instanceof KeyboardEvent && (e.repeat || !['Escape', 'Enter', ' '].includes(e.key))) return;
        e.stopPropagation();
        // The results come up at once and put the focus on their first button: without this the rest of the same key stroke presses it.
        if (e instanceof KeyboardEvent) e.preventDefault();
        done();
      };
      const freed = (): void => {
        if (!document.pointerLockElement) done();
      };
      const tick = (): void => {
        if (!this.cancel || game.runtime !== rt) {
          done();
          return;
        }
        const t = lift.ridden;
        this.pose(from, to, y0, turn, p0, t);
        if (t >= LENGTH || performance.now() - t0 > PATIENCE * 1000) done();
        else raf = requestAnimationFrame(tick);
      };
      this.cancel = done;
      for (const k of ['keydown', 'pointerdown'] as const) window.addEventListener(k, skip, true);
      document.addEventListener('pointerlockchange', freed);
      tick();
    });
  }

  private pose(from: THREE.Vector3, to: THREE.Vector3, yaw: number, turn: number, pitch: number, t: number): void {
    const p = this.game.runtime!.player;
    const k = ease(t / 0.95), a = ease((t - 0.06) / 0.86);
    // the car sets off: a slight give in the knees
    const sag = t > 1 ? -0.022 * Math.sin((t - 1) * 9) * Math.exp(-(t - 1) * 4.5) : 0;
    p.feet.lerpVectors(from, to, k);
    p.feet.y += sag;
    p.prevFeet.copy(p.feet);
    p.setLook(yaw + turn * a, pitch * (1 - k) + 0.03 * k);
  }

  stop(): void {
    this.cancel?.();
  }
}
