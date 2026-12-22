/**
 * The architectural finishes (`FinishName`): which texture set, which structure, which colours. Everything is at
 * life size in metres. materials.ts turns an entry into a cached material (`finishMaterial`).
 *
 * Tint: finishes marked `paint` are authored near white and the tint IS their colour (its default stands here);
 * for natural materials it multiplies the colour of the material, white = as it comes. Joints, grout, backings and
 * metal strips keep their own colour.
 */
import * as THREE from 'three';
import type { FinishName } from '../../types';
import type { SetId } from './library';
import type { SurfaceSpec } from './surface';

type Params = THREE.MeshPhysicalMaterialParameters;

export interface FinishSpec {
  /** Colour without a tint. */
  color: string;
  /** Near-white maps: the tint is the colour itself. */
  paint?: boolean;
  /** The colour maps multiply `color`; false: glaze / palette carry the tint. */
  surface: (tint: THREE.Color) => SurfaceSpec;
  /** `rich` = sheen and anisotropy allowed (tiers high and ultra). */
  params?: (rich: boolean, tint: THREE.Color) => Params;
}

const C = (css: string): THREE.Color => new THREE.Color(css);
const S = (id: string): SetId => id as SetId;
/** Fine relief at arm's length, borrowed from small sets that are in memory anyway. */
const grit = (k: number): SurfaceSpec['detail'] => ({ set: S('rubber'), metres: 0.18, k });

/** Hue, saturation and value of a tint shifted a little: the other colours of a family. */
function shift(c: THREE.Color, h: number, s: number, l: number): THREE.Color {
  const t = { h: 0, s: 0, l: 0 };
  c.getHSL(t);
  return new THREE.Color().setHSL((t.h + h + 1) % 1, Math.min(1, t.s * s), Math.min(0.96, t.l * l));
}

/** Fibres are dyed: the light they scatter at grazing angles keeps their hue (white sheen turns a carpet grey). */
function dyed(c: THREE.Color): THREE.Color {
  const m = Math.max(c.r, c.g, c.b, 0.02);
  return c.clone().multiplyScalar(Math.min(1, 0.55 / m)).lerp(C('#ffffff'), 0.04);
}

const GROUT = C('#b9b2a5');
const SHADOW = C('#16130f');

export const FINISHES: Record<FinishName, FinishSpec> = {
  // ── walls ──
  plaster: {
    color: '#ebe6dc', paint: true,
    surface: () => ({ set: S('plaster'), vary: true, drift: { albedo: 0.05, rough: 0.16, grime: 0.04 }, broad: 0.32, detail: grit(0.1), wear: true }),
  },
  limewash: {
    color: '#d8c6a8', paint: true,
    surface: () => ({ set: S('limewash'), vary: true, drift: { albedo: 0.045, rough: 0.05 }, broad: 0.15, detail: grit(0.2), wear: true }),
  },
  brick: {
    color: '#ffffff',
    surface: () => ({
      set: S('brick'), cells: { mode: 'flips', grid: [8, 14], bond: 0.5, header: { every: 6, rows: 2 }, tilt: 0.05, tone: 0.26 }, relief: 0.009,
      drift: { albedo: 0.14, rough: 0.05, grime: 0.35 }, detail: grit(0.5),
    }),
  },
  brickWhite: {
    color: '#ffffff',
    surface: () => ({
      set: S('brickWhite'), cells: { mode: 'flips', grid: [8, 14], bond: 0.5, header: { every: 6, rows: 2 }, tilt: 0.045, tone: 0.07 }, relief: 0.008,
      drift: { albedo: 0.07, rough: 0.06, grime: 0.18 }, detail: grit(0.4),
    }),
  },
  glazedBrick: {
    color: '#ece7d8', paint: true,
    surface: (t) => ({
      set: S('glazedBrick'), cells: { mode: 'flips', grid: [4, 8], bond: 0.5, tilt: 0.022, tone: 0.05 }, glaze: { tint: t, joint: C('#a39c8e'), depth: 0.5 },
      drift: { albedo: 0.03, rough: 0.2, grime: 0.12 },
    }),
  },
  zellige: {
    color: '#4f8772', paint: true,
    surface: (t) => ({
      set: S('zellige'), cells: { mode: 'flips', grid: [8, 8], tilt: 0.075, tone: 0.11 }, glaze: { tint: t, joint: C('#bdb6a8'), depth: 0.42 },
      drift: { albedo: 0.05, rough: 0.2 },
    }),
  },
  subway: {
    color: '#f0eee6', paint: true,
    surface: (t) => ({
      set: S('subway'), cells: { mode: 'flips', grid: [6, 6], bond: 0.5, tilt: 0.014, tone: 0.03 }, glaze: { tint: t, joint: GROUT, depth: 0.3 },
      drift: { albedo: 0.02, rough: 0.2 },
    }),
  },
  boardConcrete: {
    color: '#ffffff',
    surface: () => ({
      set: S('boardConcrete'), cells: { mode: 'planks', grid: [1, 8], tilt: 0.012, tone: 0.12 }, relief: 0.006,
      drift: { albedo: 0.2, rough: 0.12, grime: 0.5 }, detail: grit(0.35),
    }),
  },
  woodPanel: {
    color: '#ffffff',
    surface: () => ({
      set: S('walnut'), grain: true, drift: { albedo: 0.05, rough: 0.12 },
      slabs: { size: [1.2, 2.4], book: true, tilt: 0.004, tone: 0.1, joint: { width: 0.006, color: SHADOW, bevel: 0.002, slope: 0.4, dirt: 0.12 } },
    }),
  },
  woodSlat: {
    color: '#ffffff',
    surface: () => ({
      set: S('oak'), grain: true, drift: { albedo: 0.05, rough: 0.1 },
      ribs: { profile: 'slat', split: true, tone: 0.2, behind: C('#0d0c0b'), far: 0.12, dirt: 0.25 },
    }),
  },
  flutedPlaster: {
    color: '#ebe4d6', paint: true,
    surface: () => ({ set: S('plaster'), vary: true, drift: { albedo: 0.05, rough: 0.12 }, detail: grit(0.12), ribs: { profile: 'scallop', far: 0.12 } }),
  },
  flutedWood: {
    color: '#ffffff',
    surface: () => ({ set: S('oak'), grain: true, drift: { albedo: 0.05, rough: 0.1 }, ribs: { profile: 'reed', split: true, tone: 0.16, far: 0.12, dirt: 0.3 } }),
  },
  beadboard: {
    color: '#dfe0d0', paint: true,
    surface: () => ({ set: S('paint'), drift: { albedo: 0.03, rough: 0.12, grime: 0.08 }, ribs: { profile: 'bead', split: true, tone: 0.03, far: 0.06, dirt: 0.3 }, wear: true }),
  },
  travertine: {
    color: '#ffffff',
    surface: () => ({
      set: S('travertine'), drift: { albedo: 0.05, rough: 0.12 },
      slabs: { size: [1.2, 0.6], tilt: 0.004, tone: 0.11, joint: { width: 0.002, color: C('#8d7a60'), bevel: 0.0015, slope: 0.3, dirt: 0.12 } },
    }),
  },
  marbleWhite: {
    color: '#ffffff',
    surface: () => ({
      set: S('marble'), drift: { albedo: 0.025, rough: 0.2 },
      slabs: { size: [1.2, 2.4], book: true, tilt: 0.0025, tone: 0.03, joint: { width: 0.0015, color: C('#8f8d88'), bevel: 0.0012, slope: 0.3 } },
    }),
  },
  marbleGreen: {
    color: '#ffffff',
    surface: () => ({
      set: S('marbleGreen'), drift: { albedo: 0.05, rough: 0.2 },
      slabs: { size: [1.2, 2.4], tilt: 0.0025, tone: 0.06, joint: { width: 0.0015, color: C('#0c120f'), bevel: 0.0012, slope: 0.3 } },
    }),
  },
  marbleDark: {
    color: '#ffffff',
    surface: () => ({
      set: S('marbleDark'), drift: { albedo: 0.05, rough: 0.2 },
      slabs: { size: [1.2, 2.4], tilt: 0.0025, tone: 0.06, joint: { width: 0.0015, color: C('#0a0909'), bevel: 0.0012, slope: 0.3 } },
    }),
  },
  feltPanel: {
    color: '#7d8a83', paint: true,
    surface: () => ({
      set: S('felt'), vary: true, drift: { albedo: 0.05, rough: 0 },
      slabs: { size: [0.6, 1.2], tilt: 0.01, tone: 0.06, joint: { width: 0.004, color: C('#141414'), bevel: 0.006, slope: 0.75, rough: 1, dirt: 0.25 } },
    }),
    params: (rich, t) => ({ sheen: rich ? 0.25 : 0, sheenRoughness: 0.7, sheenColor: dyed(t) }),
  },
  leatherPanel: {
    color: '#6e2c25', paint: true,
    surface: () => ({
      set: S('leather'), drift: { albedo: 0.07, rough: 0.16 },
      slabs: { size: [0.6, 0.6], tilt: 0.01, tone: 0.07, cushion: [0.42, 0.5], joint: { width: 0.003, color: C('#0d0705'), bevel: 0.004, slope: 0.3, dirt: 0.3 } },
    }),
  },
  wallpaper: {
    color: '#4c7a72', paint: true,
    surface: () => ({ set: S('wallpaper'), drift: { albedo: 0.04, rough: 0.08 }, wear: true }),
  },
  corrugated: {
    color: '#c9cdcb', paint: true,
    surface: () => ({ set: S('paint'), drift: { albedo: 0.05, rough: 0.2, grime: 0.3 }, ribs: { profile: 'wave', far: 0.2, dirt: 0.2 } }),
  },
  perforated: {
    color: '#dcdad3', paint: true,
    surface: () => ({
      set: S('perfPanel'), drift: { albedo: 0.02, rough: 0.12 },
      slabs: { size: [0.6, 1.2], margin: 0.03, tilt: 0.006, tone: 0.03, joint: { width: 0.004, color: C('#0e0e0e'), bevel: 0.0025, slope: 0.6 } },
    }),
  },
  blackSteel: {
    color: '#ffffff',
    surface: () => ({
      set: S('blackSteel'), drift: { albedo: 0.12, rough: 0.2 },
      slabs: { size: [1.2, 2.4], tilt: 0.006, tone: 0.14, joint: { width: 0.003, color: C('#050505'), bevel: 0.0015, slope: 0.4 } },
    }),
    params: () => ({ metalness: 1 }),
  },
  rivetSteel: {
    color: '#ffffff',
    surface: () => ({ set: S('rivetSteel'), cells: { mode: 'cells', grid: [2, 1], tilt: 0.01, tone: 0.1 }, drift: { albedo: 0.1, rough: 0.2, grime: 0.2 } }),
    params: () => ({ metalness: 1 }),
  },
  plywood: {
    color: '#ffffff',
    surface: () => ({
      set: S('birch'), grain: true, drift: { albedo: 0.05, rough: 0.1 },
      slabs: { size: [1.22, 2.44], tilt: 0.004, tone: 0.09, joint: { width: 0.004, color: C('#3a2a1a'), bevel: 0.0015, slope: 0.35, dirt: 0.1 } },
    }),
  },

  // ── floors ──
  oakPlank: {
    color: '#ffffff',
    surface: () => ({ set: S('wood'), cells: { mode: 'planks', grid: [1, 8], tilt: 0.004, tone: 0.12 }, drift: { albedo: 0.08, rough: 0.16, grime: 0.1 } }),
  },
  herringbone: {
    color: '#ffffff',
    surface: () => ({
      set: S('parquet'), cells: { mode: 'herringbone', grid: [4, 12], block: [0.54, 0.09], tilt: 0.007, tone: 0.24 }, drift: { albedo: 0.07, rough: 0.16, grime: 0.12 },
    }),
  },
  terrazzo: {
    color: '#ffffff',
    surface: () => ({
      set: S('terrazzo'), drift: { albedo: 0.04, rough: 0.2, grime: 0.06 },
      slabs: { size: [1.2, 1.2], tilt: 0.002, tone: 0.04, joint: { width: 0.003, color: C('#a8947a'), rough: 0.3, bevel: 0.001, slope: 0.1, metal: 0.8 } },
    }),
  },
  limestone: {
    color: '#ffffff',
    surface: () => ({
      set: S('limestone'), drift: { albedo: 0.05, rough: 0.2, grime: 0.1 },
      slabs: { size: [0.9, 0.6], shift: 0.5, tilt: 0.005, tone: 0.09, joint: { width: 0.003, color: C('#a0967f'), bevel: 0.0018, slope: 0.35, dirt: 0.06 } },
    }),
  },
  checker: {
    color: '#2c3b37', paint: true,
    surface: (t) => ({
      set: S('vct'), drift: { albedo: 0.04, rough: 0.22, grime: 0.2 },
      slabs: { size: [0.4, 0.4], quarter: true, tilt: 0.004, tone: 0.07, joint: { width: 0.0012, color: C('#3a352c'), bevel: 0.0012, slope: 0.2, dirt: 0.1 } },
      palette: { pick: 'checker', colors: [C('#e3dcc8'), t, t, t] },
    }),
  },
  quarry: {
    color: '#ffffff',
    surface: () => ({ set: S('quarry'), cells: { mode: 'flips', grid: [8, 8], tilt: 0.02, tone: 0.1 }, drift: { albedo: 0.08, rough: 0.25, grime: 0.3 } }),
  },
  epoxy: {
    color: '#dfe1dd', paint: true,
    surface: () => ({ set: S('epoxy'), vary: true, drift: { albedo: 0.03, rough: 0.3, grime: 0.12 } }),
  },
  polishedConcrete: {
    color: '#ffffff',
    surface: () => ({
      set: S('concreteFloor'), drift: { albedo: 0.1, rough: 0.22, grime: 0.2 },
      slabs: { size: [2.4, 2.4], tone: 0.06, joint: { width: 0.004, color: C('#3b3833'), bevel: 0.0015, slope: 0.3, dirt: 0.1 } },
    }),
    params: () => ({ roughness: 0.72 }),
  },
  carpetPatch: {
    color: '#38626b', paint: true,
    surface: (t) => ({
      set: S('carpet'), drift: { albedo: 0.05, rough: 0.03, grime: 0.12 }, pile: [0.16, 0.5],
      slabs: { size: [0.5, 0.5], quarter: true, tone: 0.12, joint: { width: 0.0012, color: C('#0c0c0c'), bevel: 0.003, slope: 0.25, rough: 1, dirt: 0.15 } },
      palette: { pick: 'random', colors: [t, shift(t, 0.010, 0.9, 1.24), shift(t, -0.016, 1.08, 0.72), shift(t, -0.035, 0.82, 1.0)] },
    }),
    params: (rich, t) => ({ sheen: rich ? 0.14 : 0, sheenRoughness: 0.5, sheenColor: dyed(t) }),
  },
  carpetPlush: {
    color: '#2f4d42', paint: true,
    surface: () => ({ set: S('plush'), vary: true, drift: { albedo: 0.05, rough: 0 }, pile: [0.34, 3.2] }),
    params: (rich, t) => ({ sheen: rich ? 0.3 : 0, sheenRoughness: 0.42, sheenColor: dyed(t), normalScale: new THREE.Vector2(0.5, 0.5) }),
  },
  raisedFloor: {
    color: '#c3c7ca', paint: true,
    surface: (t) => ({
      set: S('raisedFloor'), cells: { mode: 'flips', grid: [4, 2], tilt: 0.005, tone: 0.05 }, glaze: { tint: t, joint: C('#17181a'), depth: 0 }, drift: { albedo: 0.03, rough: 0.25, grime: 0.15 },
    }),
  },
  grating: {
    color: '#8f9499', paint: true,
    surface: () => ({ set: S('steel'), drift: { albedo: 0.1, rough: 0.2 }, grid: { cell: [0.034, 0.1], blade: 0.006, depth: 0.035, behind: C('#050607') } }),
    params: () => ({ metalness: 1 }),
  },

  // ── ceilings ──
  acousticTile: {
    color: '#f4f2ec', paint: true,
    surface: () => ({
      set: S('ceiling'), drift: { albedo: 0.04, rough: 0 },
      slabs: { size: [0.6, 0.6], quarter: true, tilt: 0.009, tone: 0.05, joint: { width: 0.015, color: C('#fbfaf7'), rough: 0.42, bevel: 0.007, slope: 0.4, reveal: 0.004, dirt: 0.10 } },
    }),
  },
  smoothCeiling: {
    color: '#f2efe8', paint: true,
    surface: () => ({ set: S('plaster'), vary: true, drift: { albedo: 0.035, rough: 0.08 }, broad: 0.35 }),
    params: () => ({ normalScale: new THREE.Vector2(0.45, 0.45) }),
  },
  openCell: {
    color: '#e4e3de', paint: true,
    surface: () => ({ set: S('paint'), grid: { cell: [0.1, 0.1], blade: 0.01, depth: 0.05, behind: C('#0a0b0d') } }),
  },
  paintedConcrete: {
    color: '#dfdcd4', paint: true,
    surface: () => ({ set: S('concrete'), keep: 0.24, cells: { mode: 'panels', grid: [1, 2], tone: 0.035 }, drift: { albedo: 0.06, rough: 0.1, grime: 0.1 }, detail: grit(0.2) }),
  },
};
