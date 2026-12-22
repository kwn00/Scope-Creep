/**
 * Time-of-day looks for the world outside (one per LightingPreset) and per-tier capture settings.
 * Colours are sRGB hex (converted to linear by THREE.Color); radiance values are linear HDR as they
 * leave the cube map (the game's pipeline tone-maps them with the rest of the frame).
 */
import * as THREE from 'three';
import type { LightingPreset, Quality } from '../../types';

export interface ExteriorLook {
  /** Sun elevation used for the SKY (deg). null = take it from the level's sun light. */
  sunElevation: number | null;
  /** Max elevation (deg) of the light that shades the city (same azimuth as the sky's sun): a lower
   *  key than a near-zenith noon sun gives facades light/shade modelling. */
  cityLightMaxElevation: number;
  /** Fallback sun azimuth/elevation when no 'env:sun' light is found (deg, environment.ts convention). */
  fallbackSun: { elevation: number; azimuth: number };
  sky: {
    zenith: string;
    mid: string;
    horizon: string;
    sunHorizon: string;
    ground: string;
    /** Brightness multiplier of the whole dome. */
    intensity: number;
    /** Exponent of the horizon band (higher = thinner band). */
    band: number;
    /** Mie glow colour & strength, HG asymmetry. */
    glow: string;
    glowStrength: number;
    glowG: number;
  };
  sun: {
    /** Disc radiance colour × intensity (sky). */
    disc: string;
    discIntensity: number;
    /** Angular radius (deg) of the visible disc. */
    radius: number;
    /** Direct light on the city. */
    light: string;
    lightIntensity: number;
  };
  /** Ambient (PMREM sky IBL) multiplier for the city. */
  ambient: number;
  clouds: {
    coverage: number;
    opacity: number;
    altitude: number;
    /** Noise frequency (1/m). */
    scale: number;
    lit: string;
    shade: string;
    /** High cirrus veil opacity. */
    cirrus: number;
  };
  haze: {
    /** Extinction at street level (1/m). */
    density: number;
    /** Scale height (m). */
    height: number;
  };
  city: {
    /** Probability a window is lit (0 = daytime: only a few interior lights). */
    litChance: number;
    litIntensity: number;
    /** Street lamps / car lights on. */
    nightLights: boolean;
    /** Camera height above the street (m). */
    eyeAboveStreet: number;
    /** Distance (m) and bearing offset (deg, 0 = world -Z) of the downtown cluster. */
    downtownDist: number;
    downtownBearing: number;
    /** Building tint toward warm/cool. */
    wallTint: string;
    /** Keep the immediate neighbours lower than our floor (open views over the rooftops). */
    lowNeighbours: boolean;
    /** A river crossing the view: centre at `dist` m along `bearing` (deg), `width` m wide. */
    river: { dist: number; bearing: number; width: number } | null;
  };
  /** skyWindow look: brightness multiplier, glass tint, interior reflection colour & strength. */
  window: { exposure: number; tint: string; reflect: string; reflectStrength: number; sunBoost: number };
}

export const LOOKS: Record<LightingPreset, ExteriorLook> = {
  // bright daylight: deep-blue zenith, pale luminous horizon, fair-weather cumulus
  office: {
    sunElevation: null,
    cityLightMaxElevation: 44,
    fallbackSun: { elevation: 66, azimuth: 60 },
    sky: {
      zenith: '#4a76ad',
      mid: '#7ea6d0',
      horizon: '#a9c7e2',
      sunHorizon: '#d9e2e6',
      ground: '#9fb0bd',
      intensity: 1.2,
      band: 4.5,
      glow: '#fff4dc',
      glowStrength: 0.13,
      glowG: 0.76,
    },
    sun: { disc: '#fff6e2', discIntensity: 60, radius: 0.55, light: '#fff0dc', lightIntensity: 8.2 },
    ambient: 0.95,
    clouds: { coverage: 0.5, opacity: 0.95, altitude: 1600, scale: 1 / 2600, lit: '#fffdf8', shade: '#8fa3bf', cirrus: 0.3 },
    haze: { density: 1 / 9500, height: 850 },
    city: {
      litChance: 0,
      litIntensity: 0.25,
      nightLights: false,
      eyeAboveStreet: 46,
      downtownDist: 700,
      downtownBearing: 0,
      wallTint: '#efe7da',
      lowNeighbours: true,
      river: { dist: 400, bearing: 0, width: 170 },
    },
    window: { exposure: 1.0, tint: '#f4f6f3', reflect: '#f4efe6', reflectStrength: 0.08, sunBoost: 1 },
  },
  // golden hour: low warm sun, peach horizon, violet zenith, pink belt opposite; city lights coming on
  evening: {
    sunElevation: 5.5,
    cityLightMaxElevation: 8,
    fallbackSun: { elevation: 36, azimuth: -55 },
    sky: {
      zenith: '#2c4a8c',
      mid: '#8494c4',
      horizon: '#dcbcb6',
      sunHorizon: '#ffb25a',
      ground: '#4d4560',
      intensity: 1.0,
      band: 3.4,
      glow: '#ffb466',
      glowStrength: 0.24,
      glowG: 0.78,
    },
    sun: { disc: '#ffcf8a', discIntensity: 28, radius: 0.7, light: '#ffa555', lightIntensity: 9 },
    ambient: 0.7,
    clouds: { coverage: 0.4, opacity: 0.95, altitude: 1800, scale: 1 / 2800, lit: '#ffc493', shade: '#6a5f8c', cirrus: 0.45 },
    haze: { density: 1 / 5200, height: 700 },
    city: {
      litChance: 0.36,
      litIntensity: 0.85,
      nightLights: true,
      eyeAboveStreet: 62,
      downtownDist: 800,
      downtownBearing: -10,
      wallTint: '#fff3ea',
      lowNeighbours: true,
      river: { dist: 430, bearing: 150, width: 190 },
    },
    window: { exposure: 1.0, tint: '#f3eef6', reflect: '#ffe2c4', reflectStrength: 0.12, sunBoost: 1 },
  },
  // basement light wells: an overcast street-level view, soft and grey (mostly hidden)
  basement: {
    sunElevation: 38,
    cityLightMaxElevation: 38,
    fallbackSun: { elevation: 80, azimuth: 20 },
    sky: {
      zenith: '#8195ab',
      mid: '#a6b5c3',
      horizon: '#d6dde2',
      sunHorizon: '#dfe3e4',
      ground: '#8b949b',
      intensity: 1.1,
      band: 3.0,
      glow: '#f4f2ea',
      glowStrength: 0.03,
      glowG: 0.6,
    },
    sun: { disc: '#fdfbf2', discIntensity: 6, radius: 0.6, light: '#eef2f2', lightIntensity: 2.5 },
    ambient: 1.15,
    clouds: { coverage: 0.78, opacity: 0.9, altitude: 1200, scale: 1 / 2200, lit: '#eef1f4', shade: '#8a96a6', cirrus: 0 },
    haze: { density: 1 / 3200, height: 600 },
    city: {
      litChance: 0.08,
      litIntensity: 0.6,
      nightLights: false,
      eyeAboveStreet: 2.2,
      downtownDist: 520,
      downtownBearing: 20,
      wallTint: '#f2f4f6',
      lowNeighbours: true,
      river: null,
    },
    window: { exposure: 0.95, tint: '#eef3f3', reflect: '#dfeeee', reflectStrength: 0.1, sunBoost: 0.5 },
  },
  // sunlit glass-roof atrium in the middle of downtown: towers loom overhead, airy blue sky
  atrium: {
    sunElevation: null,
    cityLightMaxElevation: 50,
    fallbackSun: { elevation: 62, azimuth: 58 },
    sky: {
      zenith: '#4b79b1',
      mid: '#7fa8d3',
      horizon: '#abc9e4',
      sunHorizon: '#dbe4e8',
      ground: '#a4b6c2',
      intensity: 1.2,
      band: 4.8,
      glow: '#fff3da',
      glowStrength: 0.13,
      glowG: 0.76,
    },
    sun: { disc: '#fff6e2', discIntensity: 60, radius: 0.55, light: '#fff1dd', lightIntensity: 8.4 },
    ambient: 0.95,
    clouds: { coverage: 0.46, opacity: 0.95, altitude: 1700, scale: 1 / 2500, lit: '#fffdf8', shade: '#8ea4c0', cirrus: 0.35 },
    haze: { density: 1 / 10000, height: 900 },
    city: {
      litChance: 0,
      litIntensity: 0.25,
      nightLights: false,
      eyeAboveStreet: 18,
      downtownDist: 160,
      downtownBearing: 0,
      wallTint: '#efe7da',
      lowNeighbours: false,
      river: null,
    },
    window: { exposure: 1.0, tint: '#f4f6f3', reflect: '#f4efe6', reflectStrength: 0.07, sunBoost: 1 },
  },
};

export interface TierSettings {
  /** Cube face size (px). */
  size: number;
  /** Capture tile size (px): faces are rendered in tiles through a multisampled HDR target. */
  tile: number;
  samples: number;
  /** Exterior shadow map size (0 = no shadows in the capture). */
  shadow: number;
  /** City radius (m) and density multipliers. */
  radius: number;
  trees: number;
  cars: number;
  roofDetail: number;
  /** Skip every n-th far building (1 = keep all). */
  farThin: number;
  /** skyWindow shader extras (reflections, dirt). */
  windowFx: boolean;
  /** Parallax (distance cube) and moving clouds. */
  live: boolean;
}

export const TIERS: Record<Quality, TierSettings> = {
  low: { size: 512, tile: 512, samples: 4, shadow: 0, radius: 2600, trees: 0.35, cars: 0.3, roofDetail: 0.4, farThin: 2, windowFx: false, live: false },
  medium: { size: 1024, tile: 1024, samples: 4, shadow: 2048, radius: 3600, trees: 0.7, cars: 0.6, roofDetail: 0.7, farThin: 1, windowFx: true, live: true },
  high: { size: 1280, tile: 640, samples: 4, shadow: 4096, radius: 4600, trees: 1, cars: 1, roofDetail: 1, farThin: 1, windowFx: true, live: true },
  ultra: { size: 2048, tile: 1024, samples: 4, shadow: 4096, radius: 6000, trees: 1.4, cars: 1.5, roofDetail: 1.3, farThin: 1, windowFx: true, live: true },
};

export function tierOf(q: Quality): TierSettings {
  return TIERS[q] ?? TIERS.high;
}

/** sRGB hex → linear THREE.Color. */
export function lin(hex: string): THREE.Color {
  return new THREE.Color(hex);
}
