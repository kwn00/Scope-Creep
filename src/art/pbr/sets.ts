/**
 * Texture sets: one generator call → several named images (albedo / normal / orm / emissive…).
 * Several materials may share a set (carpet + carpetDark, wall + wallAccent + trim). Shared by the
 * main thread (materials.ts) and the generation worker, so both produce identical pixels.
 */
import type { Quality } from '../../types';
import * as G from './generators';
import type { Img } from './maps';

export type SetName =
  | 'carpet' | 'paint' | 'ceiling' | 'concrete' | 'tile' | 'wood' | 'metal' | 'hazard'
  | 'whiteboard' | 'cork' | 'cardboard' | 'grass' | 'blueprint' | 'lightPanel';

export const CARPET: G.CarpetColors = { base: '#76879c', dark: '#5f7088', fleck: '#41606f', light: '#a9b7c6' };
export const CARPET_DARK: G.CarpetColors = { base: '#444f5f', dark: '#363f4d', fleck: '#2b6a6f', light: '#6c7888' };

/** Returns an object whose values are images (PbrImages or a set-specific shape). */
type Gen = (n: number) => object;

export interface SetSpec {
  /** Texture size per quality tier (texels per repeat): spend resolution where it shows. */
  size: Record<Quality, number>;
  /** Images stored at half resolution (low-frequency content), when the set is ≥ 1024². */
  half?: readonly string[];
  gen: Gen;
}

const sz = (low: number, medium: number, high: number, ultra: number): Record<Quality, number> => ({ low, medium, high, ultra });

export const SETS: Record<SetName, SetSpec> = {
  // floors seen up close: full resolution, 2048² on ultra
  carpet: { size: sz(512, 1024, 1024, 2048), gen: (n) => G.genCarpets(n, CARPET, CARPET_DARK) },
  tile: { size: sz(512, 1024, 1024, 2048), gen: G.genTile },
  wood: { size: sz(512, 1024, 1024, 2048), gen: G.genWood },
  concrete: { size: sz(512, 1024, 1024, 2048), gen: G.genConcrete },
  // walls / ceilings: smooth at a distance — albedo of the neutral paint and the ceiling's bounce map at ½
  paint: { size: sz(512, 1024, 1024, 1024), half: ['albedo'], gen: G.genPaint },
  ceiling: { size: sz(512, 1024, 1024, 1024), half: ['albedo', 'emissive'], gen: G.genCeiling },
  // gameplay-critical metal (doors, plates, housings): sharp brushing up close
  metal: { size: sz(512, 512, 1024, 1024), gen: G.genMetal },
  // small repeats / small surfaces
  cardboard: { size: sz(512, 512, 512, 1024), gen: G.genCardboard },
  hazard: { size: sz(256, 512, 512, 1024), gen: G.genHazard },
  cork: { size: sz(256, 512, 512, 512), gen: G.genCork },
  lightPanel: { size: sz(256, 512, 512, 512), gen: G.genLightPanel },
  whiteboard: { size: sz(256, 512, 512, 1024), gen: G.genWhiteboard },
  blueprint: { size: sz(256, 512, 512, 1024), gen: G.genBlueprint },
  grass: { size: sz(512, 512, 512, 1024), gen: G.genGrass },
};

/** Generate a set at `size`² texels (images keyed by name; undefined entries dropped). */
export function generateSet(set: SetName, size: number): Record<string, Img> {
  const out: Record<string, Img> = {};
  for (const [k, v] of Object.entries(SETS[set].gen(size) as Record<string, Img | undefined>)) if (v) out[k] = v;
  return out;
}
