/**
 * Exterior: the world outside the building — a real 3-D city under a physically-inspired sky,
 * captured once per level into an HDR cube map and shown
 *   (a) through every skyWindow panel (with parallax from a distance cube, glass tint, Fresnel interior
 *       reflection, faint dirt and a blooming sun), and
 *   (b) on a backdrop behind everything, so real glass (atrium roof, interior glazing) shows the same outside.
 *
 * Owned by the EXTERIOR module (this file + src/art/exterior/**). `buildExterior` is called by
 * Game.load() after setupEnvironment() and disposed on unload; `update` runs every rendered frame and only
 * moves the clouds. A window pixel costs 6 cube and at most 4 cloud-map reads (one cube read on 'low').
 *
 * Time of day follows the lighting preset; the sky's sun takes its azimuth (and, by day, its
 * elevation) from the level's 'env:sun' light so shadows indoors and the sun outside agree.
 */
import * as THREE from 'three';
import type { LightingPreset, Quality } from '../types';
import { hashString } from './util';
import { ATMO, cloudTexture } from './exterior/glsl';
import { CITY_U } from './exterior/materials';
import { citySteps, makeSkyDome } from './exterior/city';
import { captureCube, cubeSlot, releaseCube } from './exterior/capture';
import { run, type Steps } from '../render/slices';
import { LOOKS, tierOf, type ExteriorLook } from './exterior/presets';
import { chooseCloudOffset } from './exterior/clouds';
import { backdropMesh, makeWindowMaterial, setLiveOutside, WINDOW_U, windowPlaceholder } from './exterior/window';

export { sealBackdrop } from './exterior/window';

export interface ExteriorHandle {
  /** Called every rendered frame: clouds drift. `dt` = 0 in test mode. */
  update(camera: THREE.Camera, dt: number): void;
  dispose(): void;
  /** The captured exterior cube (HDR, linear). Null if capture failed. */
  readonly cube: THREE.Texture | null;
  /** Unit vector toward the sky's sun (world space). */
  readonly sunDirection: THREE.Vector3;
}

const SUN_LIGHT_NAME = 'env:sun';

/** Unit vector toward the sun from the level's sun light (falls back to the preset table). */
function levelSun(scene: THREE.Scene, look: ExteriorLook): { az: number; el: number } {
  const l = scene.getObjectByName(SUN_LIGHT_NAME) as THREE.DirectionalLight | undefined;
  if (l && l.isDirectionalLight) {
    l.updateMatrixWorld();
    l.target.updateMatrixWorld();
    const d = new THREE.Vector3().setFromMatrixPosition(l.matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(l.target.matrixWorld));
    if (d.lengthSq() > 1e-6) {
      d.normalize();
      return { az: Math.atan2(d.x, d.z), el: Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)) };
    }
  }
  return { az: THREE.MathUtils.degToRad(look.fallbackSun.azimuth), el: THREE.MathUtils.degToRad(look.fallbackSun.elevation) };
}

function applyLook(look: ExteriorLook, sun: THREE.Vector3, cloudOffset: [number, number]): void {
  const s = look.sky;
  ATMO.uSunDir.value.copy(sun);
  ATMO.uSkyZenith.value.set(s.zenith);
  ATMO.uSkyMid.value.set(s.mid);
  ATMO.uSkyHorizon.value.set(s.horizon);
  ATMO.uSkySunHorizon.value.set(s.sunHorizon);
  ATMO.uSkyGround.value.set(s.ground);
  ATMO.uSkyIntensity.value = s.intensity;
  ATMO.uSkyBand.value = s.band;
  ATMO.uGlow.value.set(s.glow);
  ATMO.uGlowParams.value.set(s.glowStrength, s.glowG);
  ATMO.uSunDisc.value.set(look.sun.disc).multiplyScalar(look.sun.discIntensity);
  const rad = THREE.MathUtils.degToRad(look.sun.radius);
  ATMO.uSunCos.value.set(Math.cos(rad * 0.8), Math.cos(rad * 1.15));
  ATMO.uSunOn.value = 1;
  const c = look.clouds;
  ATMO.uCloud.value.set(c.coverage, c.opacity, c.altitude, c.scale);
  ATMO.uCloudLit.value.set(c.lit);
  ATMO.uCloudShade.value.set(c.shade);
  ATMO.uCloudOffset.value.set(cloudOffset[0], cloudOffset[1]);
  ATMO.uCirrus.value = c.cirrus;
  ATMO.uHaze.value.set(look.haze.density, look.haze.height);
  CITY_U.uLitChance.value = look.city.litChance;
  CITY_U.uLitIntensity.value = look.city.litIntensity;
  CITY_U.uNight.value = look.city.nightLights ? 1 : 0;
  const w = look.window;
  WINDOW_U.uWinTint.value.set(w.tint);
  WINDOW_U.uReflect.value.set(w.reflect);
  WINDOW_U.uReflectStrength.value = w.reflectStrength;
  WINDOW_U.uSunBoost.value = w.sunBoost;
}


/** Last capture timings (ms) — for probes. */
export const exteriorStats = {
  genMs: 0,
  captureMs: 0,
  size: 0,
  buildings: 0,
  trees: 0,
  cars: 0,
  lights: 0,
  reused: false,
  /** Draw calls / triangles of the whole one-off capture (all faces & tiles). */
  captureCalls: 0,
  captureTris: 0,
};
// probes read it as window.__scopeExterior (harmless, like window.__scope)
if (typeof window !== 'undefined') (window as unknown as { __scopeExterior?: typeof exteriorStats }).__scopeExterior = exteriorStats;

/**
 * Build the outside world for a level. `bounds` = world AABB of the level's solids (the building).
 * Adds the backdrop to the scene; dispose() removes it.
 */
export function buildExterior(scene: THREE.Scene, renderer: THREE.WebGLRenderer, preset: LightingPreset, bounds: THREE.Box3, quality: Quality): ExteriorHandle {
  return run(exteriorSteps(scene, renderer, preset, bounds, quality));
}

/** buildExterior() in steps: the city is made and captured only when the last level had another one. */
export function* exteriorSteps(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  preset: LightingPreset,
  bounds: THREE.Box3,
  quality: Quality,
): Steps<ExteriorHandle> {
  const look = LOOKS[preset] ?? LOOKS.office;
  const tier = tierOf(quality);
  setSkyMode(preset === 'evening' ? 'dusk' : 'day');

  const { az, el } = levelSun(scene, look);
  const skyEl = look.sunElevation !== null ? THREE.MathUtils.degToRad(look.sunElevation) : el;
  const sunDir = new THREE.Vector3(Math.cos(skyEl) * Math.sin(az), Math.sin(skyEl), Math.cos(skyEl) * Math.cos(az)).normalize();

  const size = new THREE.Vector3();
  const centre = new THREE.Vector3();
  if (!bounds.isEmpty()) {
    bounds.getSize(size);
    bounds.getCenter(centre);
  }
  const seed = hashString(`${preset}|${size.x.toFixed(1)}|${size.y.toFixed(1)}|${size.z.toFixed(1)}|${centre.x.toFixed(1)}|${centre.z.toFixed(1)}`);
  const exclR = Math.max(18, 0.5 * Math.hypot(Math.min(size.x, 70), Math.min(size.z, 70)));
  applyLook(look, sunDir, chooseCloudOffset(look, seed, preset === 'atrium', !tier.live));
  WINDOW_U.uFx.value = tier.windowFx ? 1 : 0;

  let cube: THREE.Texture | null = null;
  let hdr = false;
  try {
    const slot = cubeSlot(renderer, tier.size, tier.live);
    const key = `${preset}|${quality}|${seed}|${sunDir.toArray().map((v) => v.toFixed(3)).join(',')}`;
    hdr = slot.hdr;
    exteriorStats.reused = slot.key === key;
    if (slot.key !== key) {
      const t0 = performance.now();
      const owned: Array<{ dispose(): void }> = [];
      const ext = new THREE.Scene();
      ext.name = 'exterior';
      try {
        const yaw = (((seed >>> 7) % 1000) / 1000 - 0.5) * THREE.MathUtils.degToRad(64);
        const city = yield* citySteps({ seed, look, tier, exclR });
        owned.push(city);
        yield;
        city.group.rotation.y = yaw;
        CITY_U.uCityYaw.value.set(Math.cos(yaw), Math.sin(yaw));
        ext.add(makeSkyDome(), city.group);

        // windows draw the cumulus themselves (they drift); the city's own reflections still need some
        // sky-only PMREM: ambient light + reflections for the city (no disc: the sun light carries it)
        const skyOnly = new THREE.Scene();
        skyOnly.add(makeSkyDome());
        const pmrem = new THREE.PMREMGenerator(renderer);
        ATMO.uSunOn.value = 0;
        ATMO.uPmremGround.value = 1;
        try {
          const env = pmrem.fromScene(skyOnly, 0, 1, 70000, { size: tier.size >= 1024 ? 256 : 128, position: new THREE.Vector3(0, look.city.eyeAboveStreet, 0) });
          owned.push(env);
          ext.environment = env.texture;
          ext.environmentIntensity = look.ambient;
        } finally {
          ATMO.uSunOn.value = 1;
          ATMO.uPmremGround.value = 0;
          ATMO.uCumulus.value = slot.dist ? 0 : 1;
          pmrem.dispose();
          skyOnly.clear();
        }

        const eye = new THREE.Vector3(0, look.city.eyeAboveStreet, 0);
        const light = new THREE.DirectionalLight(look.sun.light, look.sun.lightIntensity);
        owned.push(light);
        const keyEl = Math.min(skyEl, THREE.MathUtils.degToRad(look.cityLightMaxElevation));
        const keyDir = new THREE.Vector3(Math.cos(keyEl) * Math.sin(az), Math.sin(keyEl), Math.cos(keyEl) * Math.cos(az)).normalize();
        light.position.copy(keyDir).multiplyScalar(6000).add(eye);
        light.target.position.copy(eye);
        ext.add(light, light.target);
        if (tier.shadow > 0) {
          light.castShadow = true;
          light.shadow.mapSize.set(tier.shadow, tier.shadow);
          // low viewpoints see the street up close: a tighter (sharper) shadow region
          const shadowR = look.city.eyeAboveStreet < 25 ? 650 : 1300;
          fitShadow(light, keyDir, shadowR, city.maxH);
          light.shadow.radius = 3;
          light.shadow.autoUpdate = false;
          light.shadow.needsUpdate = true;
        }
        exteriorStats.genMs = performance.now() - t0;
        exteriorStats.buildings = city.stats.buildings;
        exteriorStats.trees = city.stats.trees;
        exteriorStats.cars = city.stats.cars;
        exteriorStats.lights = city.stats.lights;

        const t1 = performance.now();
        slot.key = '';
        yield;
        const work = yield* captureCube(renderer, ext, slot, { eye, near: 1.5, far: 60000, tile: tier.tile, samples: tier.samples });
        exteriorStats.captureMs = performance.now() - t1;
        exteriorStats.captureCalls = work.calls;
        exteriorStats.captureTris = work.triangles;
        exteriorStats.size = tier.size;
        slot.key = key;
      } finally {
        // the cube is static: everything that built it goes away right after the capture
        ATMO.uCumulus.value = 1;
        for (const o of owned) o.dispose();
        ext.clear();
      }
    }
    cube = slot.rt.texture;
    WINDOW_U.uCube.value = cube;
    WINDOW_U.uFlipX.value = 1;
    WINDOW_U.uWinExposure.value = look.window.exposure * slot.scale;
    setLiveOutside(slot.dist !== null);
    if (slot.dist) {
      WINDOW_U.uDist.value = slot.dist.texture;
      WINDOW_U.uCloudMap.value = cloudTexture(renderer);
      WINDOW_U.uEye.value.set(centre.x, 1.6, centre.z);
    }
  } catch (err) {
    console.warn('[exterior] capture failed; windows fall back to a flat sky', err);
    cube = null;
    setLiveOutside(false);
    WINDOW_U.uCube.value = windowPlaceholder();
    WINDOW_U.uFlipX.value = -1;
    WINDOW_U.uWinExposure.value = 1.2;
  }

  // real glass and open roofs show the same outside
  const ownBackground = cube !== null && hdr;
  const back = ownBackground ? backdropMesh() : null;
  if (back) scene.add(back);
  // clouds drift with a fresh breeze, a little faster than real ones so that a glance is enough to see it
  let blown = 0;
  const wind: [number, number] = [Math.cos(seed % 7) * 15 * look.clouds.scale, Math.sin(seed % 7) * 15 * look.clouds.scale];
  const drift = (): void => {
    WINDOW_U.uCloudMove.value.set(ATMO.uCloudOffset.value.x + wind[0] * blown, ATMO.uCloudOffset.value.y + wind[1] * blown, 1);
  };
  drift();

  let disposed = false;
  return {
    cube,
    sunDirection: sunDir.clone(),
    update(_camera, dt): void {
      blown = (blown + Math.min(dt, 0.1)) % 100000;
      drift();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (back && back.parent === scene) scene.remove(back);
      // the cube itself is cached per renderer and reused by the next level
    },
  };
}

/** A level without a window or an opening: no city is built, and the last one's picture (56 MB) is given back. */
export function sealedExterior(renderer: THREE.WebGLRenderer): ExteriorHandle {
  releaseCube(renderer);
  WINDOW_U.uCube.value = windowPlaceholder();
  WINDOW_U.uFlipX.value = -1;
  WINDOW_U.uWinExposure.value = 1;
  setLiveOutside(false);
  return { cube: null, sunDirection: new THREE.Vector3(0, 1, 0), update() {}, dispose() {} };
}

/** Fit the exterior sun's ortho shadow box around the near city (radius R, heights 0…maxH). */
function fitShadow(light: THREE.DirectionalLight, sunDir: THREE.Vector3, R: number, maxH: number): void {
  const fwd = sunDir.clone().negate();
  const up0 = Math.abs(fwd.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(fwd, up0).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const H = Math.min(maxH, 420);
  const p = new THREE.Vector3();
  for (const x of [-R, R]) {
    for (const y of [0, H]) {
      for (const z of [-R, R]) {
        p.set(x, y, z).sub(light.position);
        const px = p.dot(right);
        const py = p.dot(up);
        const pz = p.dot(fwd);
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minY = Math.min(minY, py);
        maxY = Math.max(maxY, py);
        minZ = Math.min(minZ, pz);
        maxZ = Math.max(maxZ, pz);
      }
    }
  }
  const cam = light.shadow.camera;
  // the light looks along fwd with up ≈ +Y; three's shadow camera uses lookAt(target) ⇒ same basis
  cam.left = minX;
  cam.right = maxX;
  cam.top = maxY;
  cam.bottom = minY;
  cam.near = Math.max(1, minZ - 50);
  cam.far = maxZ + 50;
  cam.updateProjectionMatrix();
  const texel = (maxX - minX) / light.shadow.mapSize.x;
  light.shadow.bias = -0.0004 * (200 / Math.max(200, cam.far - cam.near));
  light.shadow.normalBias = Math.max(0.4, texel * 0.8);
}

// ───────────────────────────── sky window ─────────────────────────────
let skyMode: 'day' | 'dusk' = 'day';

/** The skyWindow material (shared uniforms: every instance shows the current level's exterior). */
export function makeSkyWindow(): THREE.Material {
  return makeWindowMaterial();
}

/** Day / dusk hint from setupEnvironment (kept for compatibility; buildExterior sets the real look). */
export function setSkyMode(mode: 'day' | 'dusk'): void {
  skyMode = mode;
  if (WINDOW_U.uCube.value === null || WINDOW_U.uCube.value === windowPlaceholder()) {
    WINDOW_U.uWinTint.value.set(skyMode === 'dusk' ? '#c9b4c8' : '#eef4f6');
  }
}

/** The cube currently shown by windows (null before the first capture). */
export function getExteriorCube(): THREE.Texture | null {
  const v = WINDOW_U.uCube.value;
  return v && v !== windowPlaceholder() ? v : null;
}
