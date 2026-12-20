/**
 * Lighting presets: hemisphere + ambient fill, a shadow-casting "sun" whose ortho shadow camera
 * follows the player (texel-snapped, pushed ahead along the view so far drops still cast), fog,
 * background, image-based lighting and the post-pipeline look (exposure, grade, bloom, AO, haze).
 *
 * Two looks per preset:
 *  - 'low'  : the tuned direct-render look (ACES on the canvas, RoomEnvironment IBL).
 *  - others : HDR pipeline look. After a level is built, `captureProbe()` renders the lit level from
 *             the player's eye into a PMREM cube map and uses it as scene.environment, so reflections
 *             and the one-bounce indirect light come from THIS room (warm walls, blue carpet, the
 *             window light on a glossy floor) instead of a generic studio. The hemisphere fill is
 *             lowered accordingly.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { LightProbeGridWebGL } from 'three/examples/jsm/lighting/LightProbeGridWebGL.js';
import type { LightingPreset, Quality } from '../types';
import { setSkyMode } from './exterior';
import { qualityProfile } from '../render/quality';
import { DEFAULT_GRADE, type GradeParams } from '../render/pipeline';

export interface EnvironmentHandle {
  sun: THREE.DirectionalLight;
  /**
   * Re-centre the sun's shadow frustum on `focus` (call every frame with the player position).
   * `viewDir` (optional, camera forward) pushes the frustum ahead so what the player looks at is covered.
   */
  update(focus: THREE.Vector3, viewDir?: THREE.Vector3): void;
  /** Post-pipeline look of this preset (ignored on 'low'). */
  readonly grade: GradeParams;
  /**
   * Bake the level's lighting (pipeline tiers): an irradiance probe grid over `bounds` (high/ultra:
   * diffuse GI) and a PMREM environment probe at `at` (world, eye height) used as scene.environment
   * (reflections; diffuse too where no grid covers). `hide` objects (dynamic props…) are hidden
   * meanwhile. No-op on 'low'.
   */
  captureProbe(at: THREE.Vector3, hide?: readonly THREE.Object3D[], bounds?: THREE.Box3, gridHide?: readonly THREE.Object3D[]): void;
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
  /** RoomEnvironment IBL intensity (low tier, and the fill seen while capturing the probe). */
  envIntensity: number;
  /** Captured-probe IBL intensity (pipeline tiers). */
  probeIntensity: number;
  sky: 'day' | 'dusk';
  grade: GradeParams;
}

// Balance note: the sun must dominate the fill (hemi + ambient + IBL) or contact shadows — the main
// depth cue for forced perspective — wash out. Target: shadowed floor ≈ 0.55–0.7× lit floor.
// Azimuth note: levels mostly run "north" (-Z, the spawn yaw 0 direction). A sun behind the player
// (azimuth ≈ 0–35°) hides every shadow behind the object casting it — including the held prop's, the
// one cue that shows where it will land — so the day presets light from the right-rear (≈60°): shadows
// fall to the left of objects where the player can see them, while front faces stay sunlit.

/** 'low' tier: the direct-render look (office / atrium exposure trimmed so white floors don't clip). */
const LOW: Record<LightingPreset, Omit<Preset, 'grade' | 'probeIntensity'>> = {
  office: {
    background: '#dde5ea',
    fog: { color: '#dde5ea', near: 28, far: 150 },
    hemi: { sky: '#f2f6ff', ground: '#c9b89f', intensity: 0.68 },
    ambient: { color: '#ffffff', intensity: 0.08 },
    sun: { color: '#fff1de', intensity: 3.6, elevation: 70, azimuth: 62, shadow: 0.9 },
    exposure: 1.0,
    envIntensity: 0.22,
    sky: 'day',
  },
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
  atrium: {
    background: '#cfe3f2',
    fog: { color: '#d6e6f1', near: 45, far: 230 },
    hemi: { sky: '#eaf4ff', ground: '#d2c2a4', intensity: 0.72 },
    ambient: { color: '#ffffff', intensity: 0.08 },
    sun: { color: '#fff3e0', intensity: 4.0, elevation: 64, azimuth: 58, shadow: 0.9 },
    exposure: 1.0,
    envIntensity: 0.25,
    sky: 'day',
  },
};

/** Pipeline tiers (medium/high/ultra): retuned for captured IBL + GTAO + filmic grade. */
const HQ: Record<LightingPreset, Preset> = {
  // bright daylight office: crisp high sun, cool sky fill, warm highlights
  office: {
    background: '#dbe6ee',
    fog: { color: '#dfe7ec', near: 30, far: 170 },
    hemi: { sky: '#eef4ff', ground: '#bfae96', intensity: 0.34 },
    ambient: { color: '#ffffff', intensity: 0.02 },
    sun: { color: '#fff0dc', intensity: 3.5, elevation: 66, azimuth: 60, shadow: 0.92 },
    exposure: 1.0,
    envIntensity: 0.3,
    probeIntensity: 0.95,
    sky: 'day',
    grade: {
      ...DEFAULT_GRADE,
      // a touch under the old 1.06: the near-white tile floors and walls kept sitting at the top of
      // the curve (flat, washed-out); a little more S-curve and warm highlights restore some depth
      exposure: 0.98,
      toneMap: 'aces',
      contrast: 0.24,
      saturation: 1.08,
      shadowTint: '#eef3ff',
      highlightTint: '#fff6ec',
      vignette: 0.22,
      grain: 0.022,
      bloom: 1.6,
      bloomThreshold: 2.0,
      bloomKnee: 0.5,
      ao: 0.95,
      haze: { color: '#e9eff3', intensity: 1.0, density: 0.0035, baseHeight: 0, falloff: 0.18, maxDist: 90 },
    },
  },
  // golden hour: low warm sun, lavender sky fill, city glow; richer saturation and bloom
  evening: {
    background: '#4b4066',
    fog: { color: '#685879', near: 22, far: 125 },
    hemi: { sky: '#a596e0', ground: '#9c6448', intensity: 0.3 },
    ambient: { color: '#ffe2cf', intensity: 0.02 },
    sun: { color: '#ffaa5e', intensity: 3.7, elevation: 36, azimuth: -55, shadow: 0.9 },
    exposure: 1.0,
    envIntensity: 0.24,
    probeIntensity: 1.0,
    sky: 'dusk',
    grade: {
      ...DEFAULT_GRADE,
      exposure: 1.08,
      toneMap: 'aces',
      contrast: 0.2,
      saturation: 1.06,
      shadowTint: '#e9e6ff',
      highlightTint: '#fff3e3',
      vignette: 0.26,
      grain: 0.026,
      bloom: 1.7,
      bloomThreshold: 1.8,
      bloomKnee: 0.5,
      ao: 0.95,
      haze: { color: '#7a6480', intensity: 0.9, density: 0.006, baseHeight: 0, falloff: 0.22, maxDist: 80 },
    },
  },
  // cool fluorescent basement: moody, dim fill, low-lying haze, stronger vignette and AO
  basement: {
    background: '#1a2124',
    fog: { color: '#222c30', near: 10, far: 64 },
    hemi: { sky: '#cfe9ee', ground: '#3b3d37', intensity: 0.26 },
    ambient: { color: '#bfe0ff', intensity: 0.02 },
    sun: { color: '#e4f7ef', intensity: 2.7, elevation: 80, azimuth: 20, shadow: 0.92 },
    exposure: 0.95,
    envIntensity: 0.2,
    probeIntensity: 1.0,
    sky: 'day',
    grade: {
      ...DEFAULT_GRADE,
      exposure: 1.02,
      toneMap: 'aces',
      contrast: 0.22,
      saturation: 0.98,
      shadowTint: '#e3f0f2',
      highlightTint: '#f6fff9',
      vignette: 0.32,
      grain: 0.03,
      bloom: 1.8,
      bloomThreshold: 1.7,
      bloomKnee: 0.5,
      ao: 1.0,
      haze: { color: '#34454b', intensity: 1.0, density: 0.016, baseHeight: 0, falloff: 0.45, maxDist: 60 },
    },
  },
  // sunlit atrium under a glass roof: high-key, airy, long sightlines with aerial perspective
  atrium: {
    background: '#cde2f2',
    fog: { color: '#d6e6f1', near: 50, far: 250 },
    hemi: { sky: '#e8f3ff', ground: '#cbb898', intensity: 0.36 },
    ambient: { color: '#ffffff', intensity: 0.02 },
    sun: { color: '#fff2dd', intensity: 3.9, elevation: 62, azimuth: 58, shadow: 0.92 },
    exposure: 1.0,
    envIntensity: 0.3,
    probeIntensity: 0.95,
    sky: 'day',
    grade: {
      ...DEFAULT_GRADE,
      exposure: 0.99,
      toneMap: 'aces',
      contrast: 0.21,
      saturation: 1.08,
      shadowTint: '#eef4ff',
      highlightTint: '#fff7ec',
      vignette: 0.2,
      grain: 0.02,
      bloom: 1.4,
      bloomThreshold: 2.2,
      bloomKnee: 0.5,
      ao: 0.9,
      haze: { color: '#e3edf5', intensity: 1.05, density: 0.003, baseHeight: 0, falloff: 0.08, maxDist: 160 },
    },
  },
};

/**
 * Where an irradiance probe grid covers a fragment it IS the diffuse indirect light, so the
 * environment map must not add its own diffuse term on top (it would count the bounce twice).
 * Only programs compiled with a grid in the scene (NUM_LIGHT_PROBE_GRIDS > 0) change; a no-op on
 * 'low' / medium. Fragments outside every grid keep the env-map diffuse.
 */
function patchEnvDiffuseForProbeGrids(): void {
  const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
  const src = chunks.lights_fragment_maps;
  const needle = 'iblIrradiance += getIBLIrradiance( geometryNormal );';
  if (!src || src.includes('SC_GRID_DIFFUSE') || !src.includes(needle)) return;
  chunks.lights_fragment_maps = src.replace(
    needle,
    `// SC_GRID_DIFFUSE
			#if NUM_LIGHT_PROBE_GRIDS > 0
				if ( probeGrid < 0 ) ${needle}
			#else
				${needle}
			#endif`,
  );
}
patchEnvDiffuseForProbeGrids();

const SUN_DISTANCE = 60;
/** Shadow depth range behind the focus (m) — tight range ⇒ small depth bias in metres. */
const SHADOW_DEPTH_BEYOND = 55;

/** PMREM'd RoomEnvironment cached per renderer (generation costs a few ms; reused across levels). */
const envCache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();
const pmremCache = new WeakMap<THREE.WebGLRenderer, THREE.PMREMGenerator>();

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

function pmremFor(renderer: THREE.WebGLRenderer): THREE.PMREMGenerator {
  let g = pmremCache.get(renderer);
  if (!g) {
    g = new THREE.PMREMGenerator(renderer);
    pmremCache.set(renderer, g);
  }
  return g;
}

/**
 * Configure lights, fog, background, tone mapping and environment for a level.
 * Also sets renderer.toneMapping (ACES; used by the direct 'low' path), exposure, sRGB output and
 * soft PCF shadows sized for the quality tier.
 */
export function setupEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  preset: LightingPreset,
  quality: Quality,
): EnvironmentHandle {
  const profile = qualityProfile(quality);
  const hq = profile.post;
  const P: Preset = hq
    ? HQ[preset] ?? HQ.office
    : { ...(LOW[preset] ?? LOW.office), probeIntensity: 0, grade: (HQ[preset] ?? HQ.office).grade };

  // renderer (the pipeline renders into HDR targets, where three skips tone mapping; 'low' uses this)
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
  const roomEnv = roomEnvironment(renderer);
  scene.environment = roomEnv;
  scene.environmentIntensity = P.envIntensity;
  setSkyMode(P.sky);

  const hemi = new THREE.HemisphereLight(P.hemi.sky, P.hemi.ground, P.hemi.intensity);
  hemi.name = 'env:hemi';
  const ambient = new THREE.AmbientLight(P.ambient.color, P.ambient.intensity);
  ambient.name = 'env:ambient';

  const sun = new THREE.DirectionalLight(P.sun.color, P.sun.intensity);
  sun.name = 'env:sun';
  sun.castShadow = true;
  const mapSize = profile.shadowMapSize;
  const half = profile.shadowHalf;
  sun.shadow.mapSize.set(mapSize, mapSize);
  const cam = sun.shadow.camera;
  cam.left = -half;
  cam.right = half;
  cam.top = half;
  cam.bottom = -half;
  cam.near = 1;
  cam.far = SUN_DISTANCE + SHADOW_DEPTH_BEYOND;
  cam.updateProjectionMatrix();
  const texelM = (half * 2) / mapSize;
  if (hq) {
    // depth range is ~114 m: -0.00012 ≈ 1.4 cm constant bias; normal offset ~1.2 texels.
    sun.shadow.bias = -0.00012;
    sun.shadow.normalBias = Math.max(0.008, texelM * 1.2);
  } else {
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.018;
  }
  sun.shadow.radius = profile.shadowRadius;
  sun.shadow.intensity = P.sun.shadow;

  // sun direction (unit vector from the scene toward the sun) and the shadow camera's basis
  const el = THREE.MathUtils.degToRad(P.sun.elevation);
  const az = THREE.MathUtils.degToRad(P.sun.azimuth);
  const toSun = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)).normalize();
  // matches Object3D.lookAt for a camera at (target + toSun) looking at target with up = +Y
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), toSun).normalize();
  const upv = new THREE.Vector3().crossVectors(toSun, right).normalize();

  scene.add(hemi, ambient, sun, sun.target);

  // Push the frustum ahead of the player (pipeline tiers): props dropped or enlarged far away keep
  // their shadow. 40 % of the half extent leaves ≥ 60 % coverage behind/around the player.
  const lead = hq ? half * 0.4 : 0;
  const snapped = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const lastCentre = new THREE.Vector3(Number.NaN, 0, 0);
  const update = (focus: THREE.Vector3, viewDir?: THREE.Vector3): void => {
    centre.copy(focus);
    if (lead > 0 && viewDir) {
      const hx = viewDir.x;
      const hz = viewDir.z;
      const len = Math.hypot(hx, hz);
      if (len > 1e-3) {
        // quantise the lead direction (16 headings) so small mouse moves don't slide the frustum
        const a = Math.round(Math.atan2(hz, hx) / (Math.PI / 8)) * (Math.PI / 8);
        centre.x += Math.cos(a) * lead;
        centre.z += Math.sin(a) * lead;
      }
    }
    if (centre.equals(lastCentre)) return;
    lastCentre.copy(centre);
    // project onto the light basis, snap the in-plane components to whole shadow texels
    const x = Math.round(centre.dot(right) / texelM) * texelM;
    const y = Math.round(centre.dot(upv) / texelM) * texelM;
    const z = centre.dot(toSun);
    snapped.set(0, 0, 0).addScaledVector(right, x).addScaledVector(upv, y).addScaledVector(toSun, z);
    sun.target.position.copy(snapped);
    sun.position.copy(snapped).addScaledVector(toSun, SUN_DISTANCE);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
  };
  update(new THREE.Vector3());

  /** Temporarily stretch the sun's shadow frustum over the whole level (for bakes). */
  const fitShadowTo = (box: THREE.Box3): void => {
    const c = new THREE.Vector3();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < 8; i++) {
      c.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      const x = c.dot(right), y = c.dot(upv), z = c.dot(toSun);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const hx = (maxX - minX) / 2 + 1, hy = (maxY - minY) / 2 + 1;
    const centre = new THREE.Vector3().addScaledVector(right, cx).addScaledVector(upv, cy).addScaledVector(toSun, maxZ - SUN_DISTANCE + 5);
    cam.left = -hx; cam.right = hx; cam.top = hy; cam.bottom = -hy;
    // camera sits 5 m beyond the box's sun-most corner: depth range = box extent along the light + margin
    cam.far = maxZ - minZ + 20;
    cam.updateProjectionMatrix();
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(toSun, SUN_DISTANCE);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
  };
  const restoreShadowFrustum = (): void => {
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
    cam.far = SUN_DISTANCE + SHADOW_DEPTH_BEYOND;
    cam.updateProjectionMatrix();
    lastCentre.set(Number.NaN, 0, 0);
  };

  let grid: LightProbeGridWebGL | null = null;
  const bakeGrid = (box: THREE.Box3): void => {
    const size = box.getSize(new THREE.Vector3());
    if (!(size.x > 0.5 && size.y > 0.5 && size.z > 0.5)) return;
    let spacing = profile.giSpacing;
    const count = (sp: number) => [Math.max(2, Math.round(size.x / sp)), Math.max(2, Math.round(size.y / Math.max(sp, 2.2))), Math.max(2, Math.round(size.z / sp))];
    let n = count(spacing);
    while (n[0] * n[1] * n[2] > profile.giMaxProbes && spacing < 12) {
      spacing *= 1.15;
      n = count(spacing);
    }
    const g = new LightProbeGridWebGL(size.x, size.y, size.z, n[0], n[1], n[2]);
    g.name = 'env:giGrid';
    box.getCenter(g.position);
    g.updateBoundingBox();
    scene.add(g);
    g.updateMatrixWorld(true);
    fitShadowTo(box);
    g.bake(renderer, scene, { cubemapSize: 8, near: 0.05, far: 150, bounces: profile.giBounces });
    restoreShadowFrustum();
    grid = g;
  };

  let probe: THREE.WebGLCubeRenderTarget | null = null;
  const captureProbe = (at: THREE.Vector3, hide: readonly THREE.Object3D[] = [], bounds?: THREE.Box3, gridHide: readonly THREE.Object3D[] = []): void => {
    if (!profile.envProbe || disposed) return;
    const hidden: THREE.Object3D[] = [];
    for (const o of hide) {
      if (o.visible) {
        o.visible = false;
        hidden.push(o);
      }
    }
    const autoUpdate = renderer.shadowMap.autoUpdate;
    try {
      scene.environment = roomEnv;
      scene.environmentIntensity = P.envIntensity;
      scene.updateMatrixWorld(true);
      if (grid) {
        scene.remove(grid);
        grid.dispose();
        grid = null;
      }
      if (profile.giSpacing > 0 && bounds && !bounds.isEmpty()) {
        // The grid only needs the big light-bouncing surfaces: bake with the architecture alone
        // (≈ 20 draw calls per cube face instead of hundreds).
        const gridHidden: THREE.Object3D[] = [];
        for (const o of gridHide) {
          if (o.visible) {
            o.visible = false;
            gridHidden.push(o);
          }
        }
        try {
          bakeGrid(bounds.clone().expandByScalar(0.05));
        } catch (err) {
          console.warn('[env] GI grid bake failed', err);
          restoreShadowFrustum();
        } finally {
          for (const o of gridHidden) o.visible = true;
        }
      }
      update(at);
      // shadows once for all six faces
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = true;
      const next = pmremFor(renderer).fromScene(scene, 0, 0.05, 220, { size: 256, position: at });
      next.texture.name = 'sc:envProbe';
      probe?.dispose();
      probe = next;
      scene.environment = next.texture;
      scene.environmentIntensity = P.probeIntensity;
    } catch (err) {
      console.warn('[env] probe capture failed', err);
      scene.environment = roomEnv;
      scene.environmentIntensity = P.envIntensity;
    } finally {
      renderer.shadowMap.autoUpdate = autoUpdate;
      renderer.shadowMap.needsUpdate = true;
      for (const o of hidden) o.visible = true;
      lastCentre.set(Number.NaN, 0, 0);
    }
  };

  let disposed = false;
  return {
    sun,
    update,
    grade: P.grade,
    captureProbe,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      scene.remove(hemi, ambient, sun, sun.target);
      sun.dispose(); // frees the shadow map render target
      hemi.dispose();
      ambient.dispose();
      if (scene.fog === fog) scene.fog = prev.fog;
      if (scene.background === background) scene.background = prev.background;
      if (scene.environment === roomEnv || (probe && scene.environment === probe.texture)) {
        scene.environment = prev.environment;
        scene.environmentIntensity = prev.environmentIntensity;
      }
      probe?.dispose();
      probe = null;
      if (grid) {
        scene.remove(grid);
        grid.dispose();
        grid = null;
      }
    },
  };
}
