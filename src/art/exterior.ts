/**
 * Exterior: what the player sees outside the building — through skyWindow panels (a view-direction
 * shader, parallax-correct at infinity) and through real glass (scene.background).
 *
 * Owned by the EXTERIOR module. `buildExterior` is called by Game.load() after setupEnvironment()
 * and disposed on unload. Current implementation: painted cylindrical panorama (day / dusk).
 */
import * as THREE from 'three';
import type { LightingPreset, Quality } from '../types';
import { paintSkyPanorama, SKY_EL_MAX, SKY_EL_MIN } from './textures';
import { markShared, toTexture } from './util';

export interface ExteriorHandle {
  /** Called every rendered frame with the camera (optional animation: clouds, blinking lights…). */
  update(camera: THREE.Camera, dt: number): void;
  dispose(): void;
}

/**
 * Build the outside world for a level. `bounds` = world AABB of the level's solids (the building).
 * May set scene.background / render cube maps with `renderer`. Must undo everything in dispose().
 */
export function buildExterior(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  preset: LightingPreset,
  bounds: THREE.Box3,
  quality: Quality,
): ExteriorHandle {
  void scene; void renderer; void bounds; void quality;
  setSkyMode(preset === 'evening' ? 'dusk' : 'day');
  return { update() {}, dispose() {} };
}

// ───────────────────────────── sky window ─────────────────────────────
/**
 * The "outside" is a cylindrical panorama sampled by view direction, so windows behave like real
 * openings onto an infinitely distant city (parallax-correct), whatever the box's size/UVs.
 */
const skyTextures: Partial<Record<'day' | 'dusk', THREE.Texture>> = {};
let skyMode: 'day' | 'dusk' = 'day';
let skyMaterial: THREE.ShaderMaterial | null = null;

function skyTexture(mode: 'day' | 'dusk'): THREE.Texture {
  let t = skyTextures[mode];
  if (!t) {
    t = markShared(toTexture(paintSkyPanorama(mode, mode === 'day' ? 4242 : 4343), { mipmaps: false }));
    t.wrapT = THREE.ClampToEdgeWrapping;
    skyTextures[mode] = t;
  }
  return t;
}

export function makeSkyWindow(): THREE.Material {
  const m = new THREE.ShaderMaterial({
    name: 'sc:skyWindow',
    uniforms: {
      uPano: { value: skyTexture(skyMode) },
      uBrightness: { value: skyMode === 'dusk' ? 1.05 : 1.12 },
      uElRange: { value: new THREE.Vector2((SKY_EL_MIN * Math.PI) / 180, (SKY_EL_MAX * Math.PI) / 180) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPano;
      uniform float uBrightness;
      uniform vec2 uElRange;
      varying vec3 vWorldPos;
      void main() {
        vec3 d = normalize(vWorldPos - cameraPosition);
        float az = atan(d.x, -d.z);
        float el = asin(clamp(d.y, -1.0, 1.0));
        vec2 uv = vec2(az / 3.14159265, clamp((el - uElRange.x) / (uElRange.y - uElRange.x), 0.002, 0.998));
        vec3 col = texture2D(uPano, uv).rgb * uBrightness;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    fog: false,
    lights: false,
  });
  skyMaterial = m;
  return m;
}

/** Switch every skyWindow to a day or dusk panorama (called by setupEnvironment). */
export function setSkyMode(mode: 'day' | 'dusk'): void {
  skyMode = mode;
  if (skyMaterial) {
    skyMaterial.uniforms.uPano.value = skyTexture(mode);
    skyMaterial.uniforms.uBrightness.value = mode === 'dusk' ? 1.05 : 1.12;
  }
}
