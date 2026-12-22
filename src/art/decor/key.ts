/**
 * Template identity shared by the runtime (glb.ts) and the offline builder (scripts/gfx/decor.mjs).
 * Pure: no three.js, no DOM.
 */
import type { DecorDef, DecorKind } from '../../types';

/**
 * Kinds modelled along X that turn to follow the longest horizontal axis of their box (so a
 * [0.1, 1, 6] railing still runs along Z). Their front/back are symmetric.
 */
const ALONG_LONGEST: ReadonlySet<DecorKind> = new Set<DecorKind>(['ductPipe', 'railing', 'cubicleWall', 'planter', 'bench', 'pallet']);

export interface DecorBox {
  /** Fitted size in metres, rounded to 1 cm, after the turn. */
  w: number;
  h: number;
  d: number;
  /** The model is built along X and must be rotated +90° about Y. */
  turn: boolean;
}

const cm = (n: number): number => Math.max(1, Math.round(n * 100));

/** Rounded model size of a decor definition, in the orientation the generators build it. */
export function decorBox(def: Pick<DecorDef, 'kind' | 'size'>): DecorBox {
  const w = cm(def.size[0]) / 100;
  const h = cm(def.size[1]) / 100;
  const d = cm(def.size[2]) / 100;
  const turn = (ALONG_LONGEST.has(def.kind) && d > w) || (def.kind === 'ventGrille' && w < d && w < h);
  return turn ? { w: d, h, d: w, turn } : { w, h, d, turn };
}

export function decorVariant(def: Pick<DecorDef, 'variant'>): number {
  return Math.max(0, Math.floor(def.variant ?? 0));
}

/** GLB template key: kind | variant | size in cm (after the turn). Colour and label are applied at runtime. */
export function decorKey(def: Pick<DecorDef, 'kind' | 'size' | 'variant'>): string {
  const b = decorBox(def);
  return `${def.kind}|${decorVariant(def)}|${Math.round(b.w * 100)}x${Math.round(b.h * 100)}x${Math.round(b.d * 100)}`;
}
