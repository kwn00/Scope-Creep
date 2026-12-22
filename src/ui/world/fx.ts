/**
 * Small touches in the world while playing: a line around what can be picked up, dust and a slight nudge of the picture
 * when something heavy lands, optional motion blur. Only looks at the game from outside (public state of the running
 * level) and never changes it: aim, physics, timing and what the player is told stay exactly the same.
 */
import * as THREE from 'three';
import type { ColliderSpec } from '../../catalog';
import { CONFIG } from '../../config';
import type { Game } from '../../game/Game';
import { prefersReducedMotion } from '../dom';
import { MotionBlur } from './motionBlur';
import { Outline } from './outline';
import { Puffs } from './puff';

/** Half extents of an object at scale 1. */
function halfSize(c: ColliderSpec): [number, number, number] {
  if (c.shape === 'box') return [c.half[0], c.half[1], c.half[2]];
  if (c.shape === 'cylinder') return [c.radius, c.halfHeight, c.radius];
  return [c.radius, c.radius, c.radius];
}

export class WorldFx {
  private readonly game: Game;
  private readonly outline = new Outline();
  private readonly puffs = new Puffs();
  private readonly blur = new MotionBlur();
  private raf = 0;
  private last = 0;
  private on = false;
  private wantBlur = false;
  /** Landing timers of the level's objects in the last frame. */
  private readonly landed = new Map<string, number>();
  private kick = 0;
  private kickAge = 1;
  private shifted = false;
  private readonly dir = new THREE.Vector3();

  constructor(game: Game) {
    this.game = game;
  }

  setMotionBlur(on: boolean): void {
    this.wantBlur = on;
    this.blur.enable(this.game.scene, this.on && on);
  }

  /** Switch on while a level is being played. */
  play(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    const { scene } = this.game;
    this.blur.enable(scene, on && this.wantBlur);
    if (!on) {
      cancelAnimationFrame(this.raf);
      this.outline.update(null, 1, 1);
      this.outline.object.removeFromParent();
      this.puffs.points.removeFromParent();
      this.puffs.clear();
      this.landed.clear();
      this.unshift();
      return;
    }
    scene.add(this.outline.object, this.puffs.points);
    this.last = performance.now();
    const tick = (now: number): void => {
      if (!this.on) return;
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      try {
        this.frame(dt);
      } catch (err) {
        // decoration must never get in the way of the game
        console.warn('[fx] switched off', err);
        this.play(false);
      }
    };
    this.raf = requestAnimationFrame(tick);
  }

  private frame(dt: number): void {
    const { game } = this;
    const rt = game.runtime;
    if (!rt) return;
    const cam = game.camera;
    // scene radiance that ends up as paper white on the screen
    const white = 1 / Math.max(0.05, rt.env.grade.exposure);

    const { grab } = rt;
    let mark: THREE.Object3D | null = null;
    if (!grab.held) {
      cam.getWorldDirection(this.dir);
      const aim = grab.aim(cam.position, this.dir, CONFIG.REACH);
      if (aim.grabbable && aim.prop) mark = aim.prop.mesh;
    }
    this.outline.update(mark, white * 1.5, dt);

    for (const p of rt.props.list) {
      const before = this.landed.get(p.id) ?? 0;
      this.landed.set(p.id, p.landCooldown);
      if (p.landCooldown <= before + 0.02 || p.held || p.mass < 45) continue;
      const power = Math.min(1, Math.log10(p.mass / 45) / 2);
      const [hx, hy, hz] = halfSize(p.spec.collider);
      this.puffs.burst(p.curPos.x, p.curPos.y - hy * p.scale, p.curPos.z, Math.max(hx, hz) * p.scale, power);
      const near = 1 / (1 + p.curPos.distanceTo(cam.position) / 7);
      this.kick = Math.max(this.kick * Math.exp(-this.kickAge * 9), power * near);
      this.kickAge = 0;
    }
    this.puffs.update(dt, game.renderer.domElement.height, Math.tan((cam.fov * Math.PI) / 360), white * 0.34);

    this.nudge(dt);
    if (this.wantBlur) {
      const h = grab.held;
      this.blur.held = h ? { centre: h.mesh.position, radius: Math.hypot(...halfSize(h.spec.collider)) * grab.scale } : null;
    }
  }

  /** The picture dips and settles (a few pixels at most). The view direction, and so the aim, does not move. */
  private nudge(dt: number): void {
    this.kickAge += dt;
    const a = this.kick * Math.exp(-this.kickAge * 9);
    if (a < 0.02 || prefersReducedMotion()) {
      this.unshift();
      return;
    }
    const cam = this.game.camera;
    const W = 1000 * cam.aspect;
    cam.setViewOffset(W, 1000, Math.sin(this.kickAge * 61) * a * 1.6, -Math.cos(this.kickAge * 47) * a * 6.5, W, 1000);
    this.shifted = true;
  }

  private unshift(): void {
    if (!this.shifted) return;
    this.shifted = false;
    this.game.camera.clearViewOffset();
  }

  dispose(): void {
    this.play(false);
    this.outline.dispose();
    this.blur.dispose();
  }
}
