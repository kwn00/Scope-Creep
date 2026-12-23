/**
 * The signs of a level. Every SignElement registers with the level's SignBoard, which paints all printed faces into
 * one atlas and hands the merged geometry to the element batch: a floor full of memos, posters, plates and neon
 * costs about eight draw calls and one texture, instead of three or four calls and a texture each.
 */
import * as THREE from 'three';
import { SIGN_SLOTS, SignAtlas, signMaterials, signModel, type SignMaterials, type SignModel } from '../../art/signs';
import { slotTextureSets } from '../../art/decor/materials';
import { available, requestSet } from '../../art/pbr/library';
import { registerPreloader } from '../../assets';
import { tx } from '../../i18n';
import type { LevelDef, SignDef, SignMount } from '../../types';
import { run, type Steps } from '../../render/slices';
import { DEG } from '../util';
import { Mesher, type V3 } from './kit';
import { elementMap, StaticModel } from './look';
import { Phase, type ElementCtx, type GameElement } from './types';

registerPreloader('signs', async (def) => {
  if (def.elements.some((e) => e.type === 'sign' || e.type === 'exit')) await Promise.all(slotTextureSets(SIGN_SLOTS).filter(available).map(requestSet));
});

/** Signs hover up to this far off their wall in the level data (m); they are moved onto it. */
const SEAT = 0.026;

/** Where the back of a sign goes: on the face of the solid right behind it, else where the level says. */
export function seatSign(def: SignDef, solids: LevelDef['solids']): V3 {
  const yaw = (def.rotY ?? 0) * DEG;
  const n = [Math.round(Math.sin(yaw) * 1e6) / 1e6, 0, Math.round(Math.cos(yaw) * 1e6) / 1e6];
  if (Math.abs(n[0]) !== 1 && Math.abs(n[2]) !== 1) return [...def.pos];
  const axis = Math.abs(n[0]) === 1 ? 0 : 2;
  const side = axis === 0 ? 2 : 0;
  let best = Infinity;
  for (const s of solids) {
    if (s.visible === false || s.material === 'void' || (s.rot && s.rot.some((r) => r !== 0))) continue;
    const gap = (def.pos[axis] - s.pos[axis]) * n[axis] - s.size[axis] / 2;
    if (gap < -1e-4 || gap > SEAT || gap >= best) continue;
    if (Math.abs(def.pos[side] - s.pos[side]) > s.size[side] / 2 || Math.abs(def.pos[1] - s.pos[1]) > s.size[1] / 2) continue;
    best = gap;
  }
  if (best === Infinity) return [...def.pos];
  const out: V3 = [def.pos[0] - n[0] * best, def.pos[1], def.pos[2] - n[2] * best];
  return out;
}

/** What holds a sheet follows from what it hangs on: magnets on whiteboards, tape on glass, pins in cork. */
export function mountFor(def: SignDef, level: Pick<LevelDef, 'solids'> & Partial<Pick<LevelDef, 'elements'>>): SignMount | undefined {
  if (def.mount) return def.mount;
  const near = (pos: V3, size: V3, slack: number): boolean => [0, 1, 2].every((k) => Math.abs(def.pos[k] - pos[k]) <= size[k] / 2 + slack);
  for (const e of level.elements ?? []) {
    if (e.type !== 'decor' || e.kind !== 'whiteboardStand') continue;
    const turned = Math.abs(Math.sin((e.rotY ?? 0) * DEG)) > 0.7;
    if (near(e.pos, turned ? [e.size[2], e.size[1], e.size[0]] : e.size, 0.06)) return 'magnet';
  }
  for (const s of level.solids) {
    if (s.visible === false || !near(s.pos, s.size, 0.06)) continue;
    if (s.material === 'whiteboard') return 'magnet';
    if (s.material === 'glass') return 'tape';
    if (s.material === 'cork') return 'pin';
  }
  return undefined;
}

/** The last atlas: painting one takes up to a second, and a restart shows the same signs. */
let painted: { key: string; atlas: SignAtlas } | null = null;

class SignBoard {
  private readonly root: THREE.Object3D;
  private readonly items = new Set<SignElement>();
  private dirty = false;
  private made: { model: StaticModel; mats: SignMaterials } | null = null;

  constructor(root: THREE.Object3D) {
    this.root = root;
  }

  add(e: SignElement): void {
    this.items.add(e);
    this.dirty = true;
  }

  touch(): void {
    this.dirty = true;
  }

  remove(e: SignElement): void {
    this.items.delete(e);
    if (this.items.size === 0) this.clear();
  }

  private clear(): void {
    this.made?.model.dispose();
    this.made?.mats.dispose();
    this.made = null;
  }

  ensure(): void {
    run(this.steps());
  }

  *steps(): Steps {
    if (this.dirty) yield* this.build();
    this.made?.model.ensure();
  }

  private *build(): Steps {
    this.dirty = false;
    this.clear();
    const all: Array<{ e: SignElement; m: SignModel; first: number }> = [];
    const sheets: SignModel['sheets'] = [];
    let key = '';
    for (const e of this.items) {
      const d = e.def;
      const both = typeof d.text === 'string' ? [d.text] : [d.text.en, d.text.ko];
      const input = { text: tx(d.text), all: both, style: d.style ?? 'memo', size: d.size, finish: d.finish, mount: e.mount, tint: d.tint } as const;
      const m = signModel(input);
      if (!m) continue;
      key += JSON.stringify(input);
      all.push({ e, m, first: sheets.length });
      sheets.push(...m.sheets);
      yield;
    }
    if (painted?.key !== key) {
      const atlas = yield* SignAtlas.steps(sheets);
      painted?.atlas.dispose();
      painted = { key, atlas };
    }
    const { atlas } = painted;
    if (!atlas.texture) return;
    const mats = signMaterials(atlas.texture, elementMap('crumple.normal'));
    const k = new Mesher();
    mats.use(k);
    for (const { e, m, first } of all) {
      k.at(e.seat, [0, (e.def.rotY ?? 0) * DEG, 0], () => m.build(k, atlas.uv.slice(first, first + m.sheets.length)));
      yield;
    }
    this.made = { model: new StaticModel(this.root, k, new THREE.Matrix4()), mats };
  }
}

const boards = new WeakMap<THREE.Object3D, SignBoard>();

export class SignElement implements GameElement {
  readonly phase = Phase.Static;
  readonly def: SignDef;
  /** World position of the sign's back. */
  readonly seat: V3;
  readonly mount: SignMount | undefined;
  private readonly board: SignBoard;

  constructor(ctx: ElementCtx, def: SignDef, level?: Pick<LevelDef, 'solids' | 'elements'>) {
    this.def = def;
    this.seat = seatSign(def, level?.solids ?? []);
    this.mount = level ? mountFor(def, level) : def.mount;
    let b = boards.get(ctx.root);
    if (!b) boards.set(ctx.root, (b = new SignBoard(ctx.root)));
    this.board = b;
    b.add(this);
  }

  refreshText(): void {
    this.board.touch();
  }

  prime(): void {
    this.board.ensure();
  }

  primeSteps(): Steps {
    return this.board.steps();
  }

  dispose(): void {
    this.board.remove(this);
  }
}
