/**
 * The shot behind the results and the credits: the finished room, exactly as the player left it, seen from a good spot
 * with a slow push of the camera. Views are data (beauty.json), shared with scripts/ui/stills.mjs, which renders the
 * pictures of the level select from the first view of every level.
 */
import type { Game } from '../../game/Game';
import { prefersReducedMotion } from '../dom';
import views from './beauty.json';

export interface BeautyView {
  /** Eye position, degrees, vertical field of view. */
  eye: [number, number, number];
  yaw: number;
  pitch: number;
  fov: number;
}

const VIEWS = views as unknown as Record<string, BeautyView[]>;

export function beautyViews(levelId: string): readonly BeautyView[] {
  return VIEWS[levelId] ?? [];
}

const RAD = Math.PI / 180;

export class BeautyShot {
  private readonly game: Game;
  private raf = 0;
  private on = false;

  constructor(game: Game) {
    this.game = game;
  }

  /** Take over the camera of the finished level. False when there is no view for it (the camera stays). */
  start(levelId: string, index = 0): boolean {
    this.stop();
    const list = beautyViews(levelId);
    const v = list[index % Math.max(1, list.length)];
    if (!v || !this.game.runtime) return false;
    this.on = true;
    this.game.mode = 'complete';
    const still = prefersReducedMotion();
    const t0 = performance.now();
    const tick = (): void => {
      if (!this.on) return;
      const t = still ? 0 : (performance.now() - t0) / 1000;
      this.pose(v, t);
      if (!still) this.raf = requestAnimationFrame(tick);
    };
    tick();
    return true;
  }

  /** The camera at `t` seconds into the shot. */
  pose(v: BeautyView, t: number): void {
    const { game } = this;
    const yaw = v.yaw * RAD;
    // half a metre in and a little sideways, easing out over 40 s
    const k = 1 - Math.exp(-t / 14);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const fwd = 0.55 * k;
    const side = 0.35 * k;
    game.debugTeleport([v.eye[0] + fx * fwd + rx * side, v.eye[1] - 1.6, v.eye[2] + fz * fwd + rz * side], v.yaw + 1.6 * k, v.pitch);
    const cam = game.camera;
    const fov = 2 * Math.atan(Math.max(Math.tan((v.fov * RAD) / 2), (Math.tan((v.fov * RAD) / 2) * 1.5) / Math.max(0.5, cam.aspect))) / RAD;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  stop(): void {
    this.on = false;
    cancelAnimationFrame(this.raf);
  }
}
