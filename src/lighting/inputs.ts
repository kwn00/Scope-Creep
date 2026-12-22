/**
 * What a bake depends on besides the layout and the level definition: the resolved lighting preset, the finishes
 * a level uses, the mean colours of its texture sets, its decor models. The exporter stores these next to the
 * baked light and `npm test` compares them with the current sources, so a stale bake cannot ship unnoticed.
 */
import { Color } from 'three';
import { FINISHES } from '../art/pbr/finishes';
import { setInfo, type SetId } from '../art/pbr/library';
import type { FinishName, LevelDef } from '../types';
import { hashText } from './layout';
import { resolveLighting } from './presets';

/** Raise when the exporter or the baker changes what light looks like (lamp fluxes, material classes…). */
export const BAKE_REVISION = 3;

export interface BakeInputs {
  revision: number;
  /** Sun, sky and panels after the preset and the level's overrides. */
  lighting: string;
  finishes: string;
  /** Mean linear colour of every texture set that was read. */
  sets: Record<string, [number, number, number]>;
  /** Content hash of the level's decor models (manifest). */
  decor: string | null;
}

const round = (v: number): number => Math.round(v * 1e3) / 1e3;

/** Every finish named anywhere in the solids or the architecture of a level. */
export function finishesOf(def: LevelDef): FinishName[] {
  const out = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      const name = v.split('#')[0];
      if (Object.prototype.hasOwnProperty.call(FINISHES, name)) out.add(name);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  for (const s of def.solids) walk(s.finish);
  walk(def.visual?.arch);
  return [...out].sort() as FinishName[];
}

export function bakeInputs(def: LevelDef, sets: Iterable<string>, decor: string | null): BakeInputs {
  const L = resolveLighting(def);
  const lighting = [L.sunlit, L.sun, L.toSun, L.sunRadius, L.sky, L.panelOn, L.panelOff, L.panelShare];
  const finishes = finishesOf(def).map((n) => {
    const f = FINISHES[n];
    const s = f.surface(new Color(f.color));
    // colours and proportions of joints decide the mean colour; relief and roughness do not matter
    return [n, f.color, s.set, 'glaze' in s ? s.glaze : null, 'slabs' in s ? s.slabs : null];
  });
  const means: BakeInputs['sets'] = {};
  for (const id of [...sets].sort()) means[id] = setInfo(id as SetId).mean.map(round) as [number, number, number];
  return { revision: BAKE_REVISION, lighting: hashText(JSON.stringify(lighting, (_k, v: unknown) => (typeof v === 'number' ? round(v) : v))), finishes: hashText(JSON.stringify(finishes)), sets: means, decor };
}

/** Why a bake made from `was` no longer fits (empty: it does). */
export function staleInputs(def: LevelDef, was: BakeInputs, decor: string | null): string[] {
  const now = bakeInputs(def, Object.keys(was.sets), decor);
  const out: string[] = [];
  if (was.revision !== now.revision) out.push('the exporter or the baker changed');
  if (was.lighting !== now.lighting) out.push('lighting preset');
  if (was.finishes !== now.finishes) out.push('finishes');
  if (was.decor !== now.decor) out.push('decor models');
  for (const [id, m] of Object.entries(was.sets)) {
    // a step of ~5 % is the smallest anybody can see in bounced light
    if (now.sets[id].some((v, k) => Math.abs(v - m[k]) > 0.006 + 0.05 * m[k])) out.push(`colour of texture set ${id}`);
  }
  return out;
}
