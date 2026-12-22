/**
 * Light sources of the bake and of the realtime sun, per lighting preset (docs/GRAPHICS.md §1, §3), and
 * how a level's `visual` block changes them. Everything is linear RGB; radiance and irradiance use the
 * same units as three.js materials (an emissive of 1 = radiance 1 = display white at exposure 1).
 */
import * as THREE from 'three';
import type { LevelDef, LightingPreset, Vec3 } from '../types';
import { layoutStatic } from './layout';
import { bestSunAzimuth, sunVector } from './sun';

export interface LightPreset {
  sun: {
    color: string;
    /** Irradiance on a surface that faces the sun. */
    intensity: number;
    /** Degrees above the horizon. */
    elevation: number;
    /** Azimuth used when several directions light the level equally well (see sun.ts). */
    azimuth: number;
    /** Apparent radius in degrees: how fast shadows soften with distance (the real sun: 0.27). */
    radius: number;
  };
  sky: { zenith: string; horizon: string; ground: string; intensity: number };
  panel: {
    /** Ceiling luminaires: colour and radiance of a lit one. */
    color: string;
    radiance: number;
    /** Share of the panels that is switched on; the others keep `standby` × radiance. */
    on: number;
    standby: number;
  };
}

export const LIGHT_PRESETS: Record<LightingPreset, LightPreset> = {
  // late morning: shafts through the windows, neutral-warm panels, cool fill from the sky
  office: {
    sun: { color: '#fff1dc', intensity: 7, elevation: 38, azimuth: 120, radius: 0.55 },
    sky: { zenith: '#7ba6da', horizon: '#e0e9f1', ground: '#9a958a', intensity: 3.2 },
    panel: { color: '#fff9f1', radiance: 7.5, on: 1, standby: 0.03 },
  },
  // after hours: the sun is almost down, a few luminaires are still on, lamps and neon do the rest
  evening: {
    sun: { color: '#ffb274', intensity: 4.8, elevation: 15, azimuth: -60, radius: 0.7 },
    sky: { zenith: '#4a5fae', horizon: '#e3a78f', ground: '#4a4350', intensity: 1.7 },
    panel: { color: '#fff1de', radiance: 6.5, on: 0.36, standby: 0.012 },
  },
  // no daylight worth mentioning: cool tubes, pools of light with darkness between them
  basement: {
    sun: { color: '#fff1dc', intensity: 7, elevation: 44, azimuth: 40, radius: 0.55 },
    sky: { zenith: '#7f9cb8', horizon: '#c3d0da', ground: '#6f706c', intensity: 1.6 },
    panel: { color: '#dcf3ff', radiance: 9, on: 0.72, standby: 0.01 },
  },
  // noon under a glass roof
  atrium: {
    sun: { color: '#ffeed6', intensity: 9, elevation: 54, azimuth: 60, radius: 0.55 },
    sky: { zenith: '#7ea6da', horizon: '#e6edf2', ground: '#a8a296', intensity: 2.8 },
    panel: { color: '#fff9f2', radiance: 7, on: 1, standby: 0.03 },
  },
};

export interface ResolvedLighting {
  preset: LightingPreset;
  /** False: no direct sunlight can get into this level. */
  sunlit: boolean;
  /** Unit vector towards the sun, degrees. */
  toSun: Vec3;
  azimuth: number;
  elevation: number;
  /** Irradiance (linear RGB). */
  sun: Vec3;
  /** Radians. */
  sunRadius: number;
  sky: { zenith: Vec3; horizon: Vec3; ground: Vec3 };
  /** Radiance of a panel that is on / on standby. */
  panelOn: Vec3;
  panelOff: Vec3;
  panelShare: number;
}

const rgb = (hex: string, k: number): Vec3 => {
  const c = new THREE.Color(hex);
  return [c.r * k, c.g * k, c.b * k];
};

export function resolveLighting(def: LevelDef): ResolvedLighting {
  const preset = def.lighting ?? 'office';
  const P = LIGHT_PRESETS[preset] ?? LIGHT_PRESETS.office;
  const V = def.visual ?? {};
  const elevation = V.sun?.elevation ?? P.sun.elevation;
  const layout = layoutStatic(def);
  const best = bestSunAzimuth(def, elevation, P.sun.azimuth);
  const azimuth = V.sun?.azimuth ?? best.azimuth;
  const skyK = P.sky.intensity * (V.sky ?? 1);
  const panelK = P.panel.radiance * (V.panels ?? 1);
  return {
    preset,
    sunlit: (layout.portals.length > 0 || layout.open) && (V.sun?.azimuth !== undefined || best.lit > 0) && (V.sun?.intensity ?? 1) > 0,
    toSun: sunVector(azimuth, elevation),
    azimuth,
    elevation,
    sun: rgb(V.sun?.color ?? P.sun.color, V.sun?.intensity ?? P.sun.intensity),
    sunRadius: THREE.MathUtils.degToRad(P.sun.radius),
    sky: { zenith: rgb(P.sky.zenith, skyK), horizon: rgb(P.sky.horizon, skyK), ground: rgb(P.sky.ground, skyK * 0.5) },
    panelOn: rgb(P.panel.color, panelK),
    panelOff: rgb(P.panel.color, panelK * P.panel.standby),
    panelShare: P.panel.on,
  };
}

/** Is luminaire number `i` (index in `def.solids`) switched on? Deterministic, spreads evenly. */
export function panelIsOn(i: number, share: number): boolean {
  if (share >= 1) return true;
  // golden-ratio sequence: any run of neighbours has the right share of lit ones
  const f = i * 0.6180339887 + 0.37;
  return f - Math.floor(f) < share;
}
