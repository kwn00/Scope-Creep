/**
 * Lighting presets: hemisphere + ambient fill, a shadow-casting "sun" whose ortho shadow camera
 * follows the player (texel-snapped, so shadows never shimmer), fog/background, and a low-intensity
 * PMREM RoomEnvironment for soft reflections.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { LightingPreset, Quality } from '../types';
import { setSkyMode } from './exterior';

export interface EnvironmentHandle {
  sun: THREE.DirectionalLight;
  /** Re-centre the sun's shadow frustum on `focus` (call every frame with the player position). */
  update(focus: THREE.Vector3): void;
  /** Remove every light/fog/background/environment this handle added and free its GPU resources. */
  dispose(): void;
}

interface Preset {
  background: string;
  fog: { color: string; near: number; far: number };
  hemi: { sky: string; ground: string; intensity: number };
  ambient: { color: string; intensity: number };
  sun: { color: string; intensity: number; elevation: number; azimuth: number; shadow: number };
  exposure: number;
  envIntensity: number;
  sky: 'day' | 'dusk';
}

// Balance note: the sun must dominate the fill (hemi + ambient + IBL) or contact shadows — the main
// depth cue for forced perspective — wash out under ACES. Target: shadowed floor ≈ 0.6–0.7× lit floor.
// Azimuth note: levels mostly run "north" (-Z, the spawn yaw 0 direction). A sun behind the player
// (azimuth ≈ 0–35°) hides every shadow behind the object casting it — including the held prop's, the
// one cue that shows where it will land — so the day presets light from the right-rear (≈60°): shadows
// fall to the left of objects where the player can see them, while front faces stay sunlit.
const PRESETS: Record<LightingPreset, Preset> = {
  // bright, airy daytime office — high sun so shadows sit close under objects
  office: {
    background: '#dde5ea',
    fog: { color: '#dde5ea', near: 28, far: 150 },
    hemi: { sky: '#f2f6ff', ground: '#c9b89f', intensity: 0.68 },
    ambient: { color: '#ffffff', intensity: 0.08 },
    sun: { color: '#fff1de', intensity: 3.6, elevation: 70, azimuth: 62, shadow: 0.9 },
    exposure: 1.05,
    envIntensity: 0.22,
    sky: 'day',
  },
  // late-day golden hour with lavender fill, longer shadows
  evening: {
    background: '#5a4f73',
    fog: { color: '#6f5f80', near: 22, far: 120 },
    hemi: { sky: '#b4a3e8', ground: '#a7745a', intensity: 0.6 },
    ambient: { color: '#ffe2cf', intensity: 0.08 },
    sun: { color: '#ffb877', intensity: 3.5, elevation: 48, azimuth: -55, shadow: 0.88 },
    exposure: 1.05,
    envIntensity: 0.18,
    sky: 'dusk',
  },
  // cool fluorescent basement: dimmer, greener-cyan key, darker fill and denser haze
  basement: {
    background: '#1e2528',
    fog: { color: '#263034', near: 10, far: 62 },
    hemi: { sky: '#cfe9ee', ground: '#4a4a42', intensity: 0.5 },
    ambient: { color: '#bfe0ff', intensity: 0.08 },
    sun: { color: '#e2f6ee', intensity: 2.8, elevation: 80, azimuth: 20, shadow: 0.9 },
    exposure: 0.95,
    envIntensity: 0.14,
    sky: 'day',
  },
  // big sunlit atrium: high-key, long sightlines
  atrium: {
    background: '#cfe3f2',
    fog: { color: '#d6e6f1', near: 45, far: 230 },
    hemi: { sky: '#eaf4ff', ground: '#d2c2a4', intensity: 0.72 },
    ambient: { color: '#ffffff', intensity: 0.08 },
    sun: { color: '#fff3e0', intensity: 4.0, elevation: 64, azimuth: 58, shadow: 0.9 },
    exposure: 1.05,
    envIntensity: 0.25,
    sky: 'day',
  },
};

const SHADOW_HALF = 18; // ortho half-extent (m)
const SUN_DISTANCE = 60;

/** PMREM'd RoomEnvironment cached per renderer (generation costs a few ms; reused across levels). */
const envCache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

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

/**
 * Configure lights, fog, background, tone mapping and environment for a level.
 * Also sets renderer.toneMapping (ACES), exposure, sRGB output and soft PCF shadows.
 */
export function setupEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  preset: LightingPreset,
  quality: Quality,
): EnvironmentHandle {
  const P = PRESETS[preset] ?? PRESETS.office;
  const high = quality !== 'low';

  // renderer
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = P.exposure;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  // three r187 removed PCFSoftShadowMap; PCFShadowMap is now soft (Vogel-disk PCF) and uses shadow.radius
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.needsUpdate = true;

  // remember what we replace so dispose() can restore it
  const prev = {
    fog: scene.fog,
    background: scene.background,
    environment: scene.environment,
    environmentIntensity: scene.environmentIntensity,
  };

  const fog = new THREE.Fog(P.fog.color, P.fog.near, P.fog.far);
  const background = new THREE.Color(P.background);
  scene.fog = fog;
  scene.background = background;
  const env = roomEnvironment(renderer);
  scene.environment = env;
  scene.environmentIntensity = P.envIntensity;
  setSkyMode(P.sky);

  const hemi = new THREE.HemisphereLight(P.hemi.sky, P.hemi.ground, P.hemi.intensity);
  hemi.name = 'env:hemi';
  const ambient = new THREE.AmbientLight(P.ambient.color, P.ambient.intensity);
  ambient.name = 'env:ambient';

  const sun = new THREE.DirectionalLight(P.sun.color, P.sun.intensity);
  sun.name = 'env:sun';
  sun.castShadow = true;
  const mapSize = high ? 2048 : 1024;
  sun.shadow.mapSize.set(mapSize, mapSize);
  const cam = sun.shadow.camera;
  cam.left = -SHADOW_HALF;
  cam.right = SHADOW_HALF;
  cam.top = SHADOW_HALF;
  cam.bottom = -SHADOW_HALF;
  cam.near = 1;
  cam.far = SUN_DISTANCE * 2 + 40;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -0.00035;
  sun.shadow.normalBias = 0.018;
  sun.shadow.radius = high ? 2.6 : 1.6;
  sun.shadow.intensity = P.sun.shadow;

  // sun direction (unit vector from the scene toward the sun) and the shadow camera's basis
  const el = THREE.MathUtils.degToRad(P.sun.elevation);
  const az = THREE.MathUtils.degToRad(P.sun.azimuth);
  const toSun = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  // matches Object3D.lookAt for a camera at (target + toSun) looking at target with up = +Y
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), toSun).normalize();
  const upv = new THREE.Vector3().crossVectors(toSun, right).normalize();
  const texel = (SHADOW_HALF * 2) / mapSize;

  scene.add(hemi, ambient, sun, sun.target);

  const snapped = new THREE.Vector3();
  const lastFocus = new THREE.Vector3(Number.NaN, 0, 0);
  const update = (focus: THREE.Vector3): void => {
    if (focus.equals(lastFocus)) return;
    lastFocus.copy(focus);
    // project focus onto the light basis, snap the in-plane components to whole shadow texels
    const x = Math.round(focus.dot(right) / texel) * texel;
    const y = Math.round(focus.dot(upv) / texel) * texel;
    const z = focus.dot(toSun);
    snapped.set(0, 0, 0).addScaledVector(right, x).addScaledVector(upv, y).addScaledVector(toSun, z);
    sun.target.position.copy(snapped);
    sun.position.copy(snapped).addScaledVector(toSun, SUN_DISTANCE);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
  };
  update(new THREE.Vector3());

  let disposed = false;
  return {
    sun,
    update,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      scene.remove(hemi, ambient, sun, sun.target);
      sun.dispose(); // frees the shadow map render target
      hemi.dispose();
      ambient.dispose();
      if (scene.fog === fog) scene.fog = prev.fog;
      if (scene.background === background) scene.background = prev.background;
      if (scene.environment === env) {
        scene.environment = prev.environment;
        scene.environmentIntensity = prev.environmentIntensity;
      }
    },
  };
}
