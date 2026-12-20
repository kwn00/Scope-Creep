/**
 * Decor element: visual-only furniture from src/art/decor (optionally with a fixed collider).
 * Owned by the DECOR module.
 */
import * as THREE from 'three';
import { buildDecor } from '../../art/decor';
import type { DecorDef } from '../../types';
import { Phase, type ElementCtx, type GameElement } from './types';

export class DecorElement implements GameElement {
  readonly phase = Phase.Static;
  private readonly obj: THREE.Object3D;
  private readonly ctx: ElementCtx;

  constructor(ctx: ElementCtx, def: DecorDef) {
    this.ctx = ctx;
    this.obj = buildDecor(def);
    this.obj.position.set(def.pos[0], def.pos[1], def.pos[2]);
    this.obj.rotation.y = ((def.rotY ?? 0) * Math.PI) / 180;
    ctx.root.add(this.obj);
  }

  dispose(): void {
    this.ctx.root.remove(this.obj);
  }
}
