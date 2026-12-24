/**
 * Runs the title scene in the game's renderer: moves the camera along the path (./path.ts) with a little parallax from
 * the mouse, and adds depth of field. The simulation stands still; the game draws its frames as always.
 */
import * as THREE from 'three';
import type { Game } from '../game/Game';
import { DepthOfField } from './dof';
import { Dust } from './dust';
import { halfFor, LOOP, poseAt, type TitlePose } from './path';

const RAD = 180 / Math.PI;
/** Reach of the mouse parallax (m) at the edge of the window. */
const PARALLAX: [number, number] = [0.05, 0.028];

export class TitleStage {
  private readonly game: Game;
  private readonly dof = new DepthOfField();
  private readonly dust = new Dust();
  private raf = 0;
  private running = false;
  private clock = 0;
  private last = 0;
  private still = false;
  private readonly aim: [number, number] = [0, 0];
  private readonly cur: [number, number] = [0, 0];
  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.aim[0] = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    this.aim[1] = 1 - (e.clientY / Math.max(1, window.innerHeight)) * 2;
  };

  /** Called once when this machine cannot keep the scene moving: the app shows the still picture instead. */
  onSlow: (() => void) | null = null;
  private avg = 16;
  private slowFor = 0;

  constructor(game: Game) {
    this.game = game;
  }

  /** What it draws with besides the level, for compiling ahead. */
  get materials(): THREE.Material[] {
    return [...this.dof.materials, this.dust.points.material as THREE.Material];
  }

  get active(): boolean {
    return this.running;
  }

  /** Begin on the aligned view. `still`: stay there (reduced motion). */
  start(still: boolean): void {
    this.stop();
    this.running = true;
    this.still = still;
    this.clock = 0;
    this.avg = 16;
    this.slowFor = 0;
    this.cur[0] = this.cur[1] = this.aim[0] = this.aim[1] = 0;
    this.game.mode = 'idle';
    this.apply(poseAt(0));
    this.dof.attach(this.game.scene);
    const sun = this.game.runtime?.env.sun;
    if (sun) this.dust.setSun(new THREE.Vector3().subVectors(sun.position, sun.target.position).normalize());
    this.game.scene.add(this.dust.points);
    this.sprinkle(8);
    if (still) {
      // the pose follows the window, nothing else
      const watch = (): void => {
        if (!this.running) return;
        this.raf = requestAnimationFrame(watch);
        if (this.game.camera.aspect !== this.aspect) this.refresh();
      };
      this.raf = requestAnimationFrame(watch);
      return;
    }
    window.addEventListener('pointermove', this.onMove, { passive: true });
    this.last = performance.now();
    const tick = (now: number): void => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(tick);
      const before = this.last;
      const dt = Math.min(0.1, Math.max(0, (now - before) / 1000));
      this.last = now;
      if (this.game.suspended) return;
      this.watch(now - before);
      this.clock = (this.clock + dt) % LOOP;
      const k = 1 - Math.exp(-dt * 2.6);
      this.cur[0] += (this.aim[0] - this.cur[0]) * k;
      this.cur[1] += (this.aim[1] - this.cur[1]) * k;
      this.apply(poseAt(this.clock), this.cur);
      this.sprinkle(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('pointermove', this.onMove);
    this.dof.detach();
    this.dust.points.removeFromParent();
    const cam = this.game.camera;
    cam.clearViewOffset();
  }

  /** Fewer than about 18 frames a second for four seconds: give up gracefully. */
  private watch(ms: number): void {
    if (ms > 1000) return; // tab switch
    this.avg += (ms - this.avg) * 0.06;
    this.slowFor = this.avg > 55 ? this.slowFor + ms : 0;
    if (this.slowFor < 4000 || !this.onSlow) return;
    this.slowFor = 0;
    this.game.suspended = true;
    this.stop();
    this.onSlow();
  }

  /** Somebody else has touched the camera (a changed setting gives it the player's own lens): back to the title's. */
  refresh(): void {
    if (this.running) this.apply(poseAt(this.clock), this.cur);
  }

  /** Shape of the window the pose was made for. */
  private aspect = 0;

  /** Put the camera into a pose (also used for the still picture). */
  apply(p: TitlePose, parallax: readonly [number, number] = [0, 0]): void {
    const { game } = this;
    const cam = game.camera;
    this.aspect = cam.aspect;
    const half = halfFor(p, cam.aspect);
    cam.fov = 2 * Math.atan(half) * RAD;
    // a shifted lens: the window looks at another part of a larger picture
    const W = 1000 * cam.aspect;
    const H = 1000;
    cam.setViewOffset(W, H, (p.shift[0] / (2 * half * cam.aspect)) * W, (-p.shift[1] / (2 * half)) * H, W, H);
    // the parallax moves sideways and up in the picture plane; aim back a little so that the far wall stays put
    const yaw = p.yaw / RAD;
    const dx = parallax[0] * PARALLAX[0];
    const dy = parallax[1] * PARALLAX[1];
    game.debugTeleport([p.pos[0] + Math.cos(yaw) * dx, p.pos[1] + dy - 1.6, p.pos[2] - Math.sin(yaw) * dx], p.yaw + (dx / 26) * RAD, p.pitch - (dy / 26) * RAD);
    this.dof.set(p.focus, p.blur);
  }

  private sprinkle(dt: number): void {
    const cam = this.game.camera;
    this.dust.update(dt, this.game.renderer.domElement.height, Math.tan((cam.fov * Math.PI) / 360));
  }

  dispose(): void {
    this.stop();
    this.dust.dispose();
    this.dof.dispose();
  }
}
