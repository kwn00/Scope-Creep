/**
 * Materials of the architecture kit: decor slots and finishes, all coloured by vertex, so colour never costs a draw
 * call. Nothing here is created before a level is built (tests run without WebGL).
 */
import * as THREE from 'three';
import { slotMaterial, slotTextureSets, type DecorSlot } from '../../art/decor/materials';
import { finishMaterial, finishTextureSets } from '../../art/materials';
import type { FinishName } from '../../types';

let emitter: THREE.MeshBasicMaterial | null = null;
let stain: THREE.MeshBasicMaterial | null = null;
let enamel: THREE.MeshBasicMaterial | null = null;

/** Material of a bucket key ('oak', 'f:brick|0|1|1|#ffffff', 'glow', 'emit', 'enamel', 'stain'). Shared: never dispose. */
export function bucketMaterial(key: string): THREE.Material {
  if (key === 'emit') {
    if (!emitter) {
      emitter = new THREE.MeshBasicMaterial({ vertexColors: true });
      emitter.name = 'arch:emit';
      emitter.userData.shared = true;
    }
    return emitter;
  }
  if (key === 'enamel') {
    // luminous lining of a shade: like 'glow', but only seen from inside and exactly where it is. 'glow' is drawn from both sides and a
    // little in front of what it lies on, so from ten metres away it came through the shade
    if (!enamel) {
      enamel = new THREE.MeshBasicMaterial({ vertexColors: true });
      enamel.name = 'arch:enamel';
      enamel.userData.shared = true;
    }
    return enamel;
  }
  if (key === 'stain') {
    // coloured glass filters what is behind it
    if (!stain) {
      stain = new THREE.MeshBasicMaterial({
        vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, toneMapped: false, fog: false,
        blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      });
      stain.name = 'arch:stain';
      stain.userData.shared = true;
    }
    return stain;
  }
  if (key.startsWith('f:')) {
    const [name, turn, scale, matte, tint] = key.slice(2).split('|');
    return finishMaterial({ name: name as FinishName, turn: Number(turn) as 0 | 90, scale: Number(scale), matte: Number(matte), tint }, { vertexColors: true });
  }
  return slotMaterial(key as DecorSlot);
}

const WEAR_PARS = /* glsl */ `
varying vec3 vArchP;
float archHash( vec3 p ) { p = fract( p * 0.3183099 + vec3( 0.11, 0.17, 0.13 ) ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float archNoise( vec3 x ) {
  vec3 i = floor( x ), f = fract( x );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( archHash( i ), archHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( archHash( i + vec3( 0, 1, 0 ) ), archHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( archHash( i + vec3( 0, 0, 1 ) ), archHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( archHash( i + vec3( 0, 1, 1 ) ), archHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
`;

const painted = new Map<string, THREE.Material>();
let nextId = 0x50000000;

/**
 * Coat of paint over a face: the material of `key`, drawn in front of what it covers, with specks and scuffs missing
 * (`wear` 0‥1). Inherits from the shared material like the baked-light variants do, so tier changes reach it.
 */
export function paintMaterial(key: string, wear: number): THREE.Material {
  const w = Math.round(Math.min(1, Math.max(0, wear)) * 10) / 10;
  const id = `${key}|${w}`;
  let v = painted.get(id);
  if (v) return v;
  const base = bucketMaterial(key);
  const m = Object.create(base) as THREE.Material & Record<string, unknown>;
  v = m;
  let local = 0;
  const own = (k: string, value: unknown): void => void Object.defineProperty(m, k, { value, writable: true, enumerable: true, configurable: true });
  own('id', nextId++);
  own('uuid', THREE.MathUtils.generateUUID());
  own('_listeners', undefined);
  own('polygonOffset', true);
  // Only against the wall behind it. A tenth of a pixel along the slope hides the rounding of two different triangulations; half a pixel
  // already comes through the edge of a notice when one looks along the wall.
  own('polygonOffsetFactor', -0.1);
  own('polygonOffsetUnits', -6);
  own('depthWrite', false); // coats lie on each other in drawing order, see staticWorld.ts
  own('userData', { ...base.userData, shared: true });
  Object.defineProperty(m, 'version', { get: () => base.version + local, set: (n: number) => { local = n - base.version; }, enumerable: true });
  if (w > 0) {
    // thresholds of the noise below (it rarely leaves 0.2 … 0.8)
    const edge = (0.2 + 0.36 * w).toFixed(3);
    own('onBeforeCompile', (s: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => {
      base.onBeforeCompile(s, r);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vArchP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvArchP = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${WEAR_PARS}`)
        .replace('#include <map_fragment>', `#include <map_fragment>
{
  float big = archNoise( vArchP * 1.7 ), mid = archNoise( vArchP * 9.0 + 3.1 ), fine = archNoise( vArchP * 74.0 );
  float hold = big * 0.38 + mid * 0.34 + fine * 0.28;
  if ( hold < ${edge} ) discard;
  // thin paint around the gaps
  diffuseColor.rgb *= mix( 0.86, 1.0, smoothstep( ${edge}, ${edge} + 0.10, hold ) );
}`);
    });
    own('customProgramCacheKey', () => `${base.customProgramCacheKey()}|wear${w}`);
  }
  painted.set(id, v);
  return v;
}

/** Texture sets behind a list of bucket keys. */
export function setsOf(keys: Iterable<string>): ReturnType<typeof slotTextureSets> {
  const list = [...keys];
  return [...slotTextureSets(list.filter((k) => !k.startsWith('f:'))), ...list.filter((k) => k.startsWith('f:')).flatMap((k) => finishTextureSets(k.slice(2).split('|')[0] as FinishName))];
}
