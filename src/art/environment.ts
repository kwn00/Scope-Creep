/**
 * Look of a level: the sun light, fill light, background and grade of its lighting preset.
 *
 * Baked levels (the normal case, docs/GRAPHICS.md §3): all indirect light, sky, luminaires and lamps come
 * from the bake, so the only light in the scene is the sun. Exposure follows the brightness the baker
 * measured, times the preset's key.
 *
 * Without a bake (or with a stale one): hemisphere + ambient fill, image-based light from a probe captured
 * at the spawn, and the same sun with the same roof-proof shadow map.
 *
 * Shadows and reflection probes belong to src/lighting.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { GradeDef, LightingPreset, Quality } from '../types';
import type { ResolvedLighting } from '../lighting/presets';
import { setSkyMode } from './exterior';
import { WINDOW_U } from './exterior/window';
import { qualityProfile } from '../render/quality';
import { DEFAULT_GRADE, type GradeParams } from '../render/pipeline';

export interface EnvironmentHandle {
  sun: THREE.DirectionalLight;
  /** Look of this preset ('low' uses only its exposure). */
  readonly grade: GradeParams;
  /** Scale the outside (windows, background) to the brightness of the bake. Call after buildExterior(). */
  matchExterior(): void;
  /** No bake: capture the level at `at` (world, eye height) as image-based light. `hide` = moving props. */
  captureProbe(at: THREE.Vector3, hide?: readonly THREE.Object3D[]): void;
  /** Remove every light/background/environment this handle added and free its GPU resources. */
  dispose(): void;
}

export interface LightSetup {
  lighting: ResolvedLighting;
  /** Luminance percentiles of the baked light, null without a bake. */
  bakeStats: { p25: number; p50: number; p75: number; p95: number } | null;
  /** Level multipliers (def.visual). */
  exposure?: number;
  volumetric?: number;
  grade?: GradeDef;
  bounds: THREE.Box3;
}

interface Preset {
  background: string;
  sky: 'day' | 'dusk';
  /** Exposed radiance of a surface of albedo 0.5 in median light (baked levels). */
  key: number;
  /** Brightness of the world outside on the screen (baked levels): a stop or two above the room, never plain white. */
  outside: number;
  /** Fill for levels without a bake. */
  fallback: { hemi: { sky: string; ground: string; intensity: number }; ambient: number; env: number; exposure: number; sun: number };
  grade: GradeParams;
}

const PRESETS: Record<LightingPreset, Preset> = {
  // late morning: bright, clean whites, rich accents, sun patches well above the room
  office: {
    background: '#dbe6ee', sky: 'day', key: 0.262, outside: 1.5,
    fallback: { hemi: { sky: '#eef4ff', ground: '#bfae96', intensity: 1.5 }, ambient: 0.35, env: 0.5, exposure: 0.95, sun: 0.4 },
    grade: {
      ...DEFAULT_GRADE,
      autoKey: 0.31, autoStrength: 0.5, autoMaxEv: 0.9, adapt: 0.52, contrast: 1.36, pivot: 0.28, clarity: 0.22, saturation: 1.25,
      shadowTint: '#ecf1ff', highlightTint: '#fffaf3', vignette: 0.2, grain: 0.018,
      bloom: 1, bloomThreshold: 1.8,
      haze: { color: '#dfe8f0', intensity: 0.9, density: 0.004, baseHeight: 0, falloff: 0.16, maxDist: 90 },
      shafts: 0.9,
    },
  },
  // golden hour: low key, warm light against lavender shadows
  evening: {
    background: '#4b4066', sky: 'dusk', key: 0.135, outside: 1.6,
    fallback: { hemi: { sky: '#a596e0', ground: '#9c6448', intensity: 1.1 }, ambient: 0.25, env: 0.4, exposure: 1.05, sun: 0.4 },
    grade: {
      ...DEFAULT_GRADE,
      autoKey: 0.17, autoStrength: 0.45, autoMaxEv: 0.9, adapt: 0.3, contrast: 1.3, pivot: 0.2, clarity: 0.2, saturation: 1.2,
      lift: [0.02, 0.019, 0.03], shadowTint: '#dfe2ff', highlightTint: '#fff4e4', vignette: 0.26, grain: 0.017,
      bloom: 1.25, bloomThreshold: 1.5, bloomScatter: 0.72,
      haze: { color: '#8a6f86', intensity: 0.8, density: 0.004, baseHeight: 0, falloff: 0.2, maxDist: 80 },
      shafts: 0.9,
    },
  },
  // pools of light with darkness in between
  basement: {
    background: '#1a2124', sky: 'day', key: 0.15, outside: 1.6,
    fallback: { hemi: { sky: '#cfe9ee', ground: '#3b3d37', intensity: 0.95 }, ambient: 0.22, env: 0.35, exposure: 1, sun: 0.4 },
    grade: {
      ...DEFAULT_GRADE,
      autoKey: 0.135, adapt: 0.4, contrast: 1.33, pivot: 0.17, clarity: 0.25, saturation: 1.25,
      lift: [0.014, 0.018, 0.02], shadowTint: '#e0eef4', highlightTint: '#fdfff8', vignette: 0.3, grain: 0.018,
      bloom: 1.3, bloomThreshold: 1.5, bloomScatter: 0.72,
      haze: { color: '#5a6f77', intensity: 0.8, density: 0.01, baseHeight: 0, falloff: 0.3, maxDist: 60 },
      shafts: 0.9, volumeGlow: 1.25,
    },
  },
  // big soft daylight, crisp patches, long sightlines
  atrium: {
    background: '#cde2f2', sky: 'day', key: 0.25, outside: 1.5,
    fallback: { hemi: { sky: '#e8f3ff', ground: '#cbb898', intensity: 1.5 }, ambient: 0.35, env: 0.5, exposure: 0.95, sun: 0.4 },
    grade: {
      ...DEFAULT_GRADE,
      autoKey: 0.28, autoStrength: 0.5, autoMaxEv: 1.1, temperature: 0.04, adapt: 0.52, contrast: 1.34, pivot: 0.28, clarity: 0.22, saturation: 1.22,
      shadowTint: '#e9f1ff', highlightTint: '#fffaf0', vignette: 0.18, grain: 0.018,
      bloom: 0.95, bloomThreshold: 1.9,
      haze: { color: '#dbe8f4', intensity: 0.95, density: 0.002, baseHeight: 0, falloff: 0.08, maxDist: 160 },
      shafts: 0.9,
    },
  },
};

/** A level's own grade on top of its preset (types.ts GradeDef): multipliers and overrides. */
export function applyGrade(base: GradeParams, d: GradeDef | undefined): GradeParams {
  if (!d) return base;
  const h = d.haze;
  const g: GradeParams = {
    ...base,
    contrast: 1 + (base.contrast - 1) * (d.contrast ?? 1),
    clarity: base.clarity * (d.contrast ?? 1),
    saturation: base.saturation * (d.saturation ?? 1),
    bloom: base.bloom * (d.bloom ?? 1),
    vignette: Math.min(1, base.vignette * (d.vignette ?? 1)),
    temperature: base.temperature + (d.warmth ?? 0),
    tint: base.tint + (d.tint ?? 0),
    adapt: d.adapt ?? base.adapt,
    shadowTint: d.shadows ?? base.shadowTint,
    highlightTint: d.highlights ?? base.highlightTint,
    dust: base.dust * (d.dust ?? 1),
  };
  if (base.haze && h) {
    g.haze = { ...base.haze, density: base.haze.density * (h.density ?? 1), color: h.color ?? base.haze.color, baseHeight: h.base ?? base.haze.baseHeight, falloff: h.falloff ?? base.haze.falloff };
  }
  const m = d.mist;
  if (m) g.mist = { floor: m.floor ?? 0, height: m.height ?? 0.45, density: m.density ?? 1, color: m.color ?? '#dfeaf2' };
  return g;
}

const SUN_DISTANCE = 60;

/** PMREM'd RoomEnvironment cached per renderer (generation costs a few ms; reused across levels). */
const envCache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

/** Drop the cached picture (its GPU context is gone). */
export function forgetEnvironment(renderer: THREE.WebGLRenderer): void {
  envCache.get(renderer)?.dispose();
  envCache.delete(renderer);
}

function roomEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  let tex = envCache.get(renderer);
  if (!tex) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    tex = pmrem.fromScene(room, 0.04).texture;
    tex.userData.shared = true;
    room.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
    });
    pmrem.dispose();
    envCache.set(renderer, tex);
  }
  return tex;
}

export function setupEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  preset: LightingPreset,
  quality: Quality,
  setup: LightSetup,
): EnvironmentHandle {
  const P = PRESETS[preset] ?? PRESETS.office;
  const F = P.fallback;
  const L = setup.lighting;
  const baked = setup.bakeStats !== null;
  const profile = qualityProfile(quality);

  // brightness: how bright is a median surface, and how dark are the darker parts of the level?
  let exposure = F.exposure;
  if (setup.bakeStats) {
    const s = setup.bakeStats;
    const mid = Math.exp(0.3 * Math.log(Math.max(s.p25, 1e-3)) + 0.5 * Math.log(Math.max(s.p50, 1e-3)) + 0.2 * Math.log(Math.max(s.p75, 1e-3)));
    // … but a level with a dark wing must not wash out its sunlit rooms: automatic exposure helps the dark one
    exposure = THREE.MathUtils.clamp(Math.min((P.key * 2) / Math.pow(mid, 0.85), 0.95 / Math.max(s.p95, 0.05)), 0.08, 6);
  }
  exposure *= setup.exposure ?? 1;
  const v = setup.volumetric ?? 1;
  const look = applyGrade(P.grade, setup.grade);
  const grade: GradeParams = {
    ...look,
    exposure,
    shafts: look.shafts * v,
    haze: look.haze ? { ...look.haze, density: look.haze.density * v, intensity: look.haze.intensity / Math.max(exposure, 0.05) } : null,
  };

  renderer.toneMappingExposure = exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  // remember what we replace so dispose() can restore it
  const prev = { fog: scene.fog, background: scene.background, environment: scene.environment, environmentIntensity: scene.environmentIntensity, backgroundIntensity: scene.backgroundIntensity };
  const background = new THREE.Color(P.background);
  scene.fog = null; // distance haze is a pass of the pipeline
  scene.background = background;
  setSkyMode(P.sky);

  const lights: THREE.Light[] = [];
  const k = Math.max(L.sun[0], L.sun[1], L.sun[2], 1e-6);
  const sun = new THREE.DirectionalLight(new THREE.Color(L.sun[0] / k, L.sun[1] / k, L.sun[2] / k), k * (baked ? 1 : F.sun));
  sun.name = 'env:sun';
  const centre = setup.bounds.isEmpty() ? new THREE.Vector3() : setup.bounds.getCenter(new THREE.Vector3());
  sun.target.position.copy(centre);
  sun.position.copy(centre).addScaledVector(new THREE.Vector3(...L.toSun), SUN_DISTANCE);
  scene.add(sun, sun.target);
  sun.updateMatrixWorld();
  sun.target.updateMatrixWorld();

  let room: THREE.Texture | null = null;
  if (!baked) {
    const hemi = new THREE.HemisphereLight(F.hemi.sky, F.hemi.ground, F.hemi.intensity);
    hemi.name = 'env:hemi';
    const ambient = new THREE.AmbientLight('#ffffff', F.ambient);
    ambient.name = 'env:ambient';
    lights.push(hemi, ambient);
    scene.add(hemi, ambient);
    room = roomEnvironment(renderer);
  }
  scene.environment = room;
  scene.environmentIntensity = F.env;

  let probe: THREE.WebGLRenderTarget | null = null;
  let disposed = false;
  return {
    sun,
    grade,
    matchExterior(): void {
      if (!baked) return;
      // a dim level is exposed longer; its windows must not burn out because of that
      WINDOW_U.uWinExposure.value *= THREE.MathUtils.clamp(P.outside / exposure, 0.35, 2.8);
    },
    captureProbe(at, hide = []): void {
      if (baked || disposed || !profile.envProbe) return;
      const hidden = hide.filter((o) => o.visible);
      for (const o of hidden) o.visible = false;
      const pmrem = new THREE.PMREMGenerator(renderer);
      try {
        scene.updateMatrixWorld(true);
        const next = pmrem.fromScene(scene, 0, 0.05, 220, { size: 256, position: at });
        next.texture.name = 'sc:envProbe';
        probe?.dispose();
        probe = next;
        scene.environment = next.texture;
        scene.environmentIntensity = 0.9;
      } catch (err) {
        console.warn('[env] probe capture failed', err);
      } finally {
        pmrem.dispose();
        for (const o of hidden) o.visible = true;
      }
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      scene.remove(sun, sun.target, ...lights);
      sun.dispose();
      for (const l of lights) l.dispose();
      scene.fog = prev.fog;
      if (scene.background === background) scene.background = prev.background;
      scene.backgroundIntensity = prev.backgroundIntensity;
      scene.environment = prev.environment;
      scene.environmentIntensity = prev.environmentIntensity;
      probe?.dispose();
      probe = null;
    },
  };
}
