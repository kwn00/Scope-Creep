/** Simple elements: sign, hint trigger, point light. */
import * as THREE from 'three';
import { makeSign } from '../../art';
import { tx } from '../../i18n';
import type { HintDef, LightDef, SignDef } from '../../types';
import { PLAYER_CENTER } from '../player';
import { DEG, disposeObject } from '../util';
import { Phase, type ElementCtx, type GameElement } from './types';

export class SignElement implements GameElement {
  readonly phase = Phase.Static;
  private readonly ctx: ElementCtx;
  private readonly def: SignDef;
  private obj: THREE.Object3D | null = null;

  constructor(ctx: ElementCtx, def: SignDef) {
    this.ctx = ctx;
    this.def = def;
    this.build();
  }

  private build(): void {
    if (this.obj) {
      this.ctx.root.remove(this.obj);
      disposeObject(this.obj, true); // sign textures are unique to the sign
    }
    const d = this.def;
    const o = makeSign({ text: tx(d.text), style: d.style ?? 'memo', size: d.size });
    o.position.set(d.pos[0], d.pos[1], d.pos[2]);
    o.rotation.y = (d.rotY ?? 0) * DEG;
    this.ctx.root.add(o);
    this.obj = o;
  }

  refreshText(): void {
    this.build();
  }

  dispose(): void {
    if (this.obj) disposeObject(this.obj, true);
  }
}

export class HintElement implements GameElement {
  readonly phase = Phase.Trigger;
  private readonly ctx: ElementCtx;
  private readonly def: HintDef;
  private inside = false;
  private shown = false;

  constructor(ctx: ElementCtx, def: HintDef) {
    this.ctx = ctx;
    this.def = def;
  }

  update(): void {
    const d = this.def;
    const f = this.ctx.player.feet;
    const cy = f.y + PLAYER_CENTER;
    const inside =
      Math.abs(f.x - d.pos[0]) <= d.size[0] / 2 &&
      Math.abs(f.z - d.pos[2]) <= d.size[2] / 2 &&
      Math.abs(cy - d.pos[1]) <= d.size[1] / 2 + PLAYER_CENTER;
    if (inside && !this.inside && (!this.shown || d.once === false)) {
      this.shown = true;
      this.ctx.ui.toast(d.text, { kind: 'hint', ms: 5200 });
    }
    this.inside = inside;
  }
}

export class LightElement implements GameElement {
  readonly phase = Phase.Static;
  constructor(ctx: ElementCtx, def: LightDef) {
    const l = new THREE.PointLight(new THREE.Color(def.color ?? '#fff3e0'), def.intensity ?? 8, def.distance ?? 12, 2);
    l.position.set(def.pos[0], def.pos[1], def.pos[2]);
    l.castShadow = false;
    ctx.root.add(l);
  }
}
