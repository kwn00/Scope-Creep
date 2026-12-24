/** Simple elements: hint trigger, point light. */
import * as THREE from 'three';
import { tx } from '../../i18n';
import type { HintDef, LightDef, Txt } from '../../types';
import { PLAYER_CENTER } from '../player';
import { Phase, type ElementCtx, type GameElement } from './types';

/** Time to notice a hint and to read it at an easy pace (ms). Hangul says more per letter. */
function readingMs(text: Txt): number {
  const s = tx(text);
  return 2600 + s.length * (/[\uac00-\ud7a3]/.test(s) ? 110 : 62);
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
      this.ctx.ui.toast(d.text, { kind: 'hint', ms: Math.max(5200, readingMs(d.text)) });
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
