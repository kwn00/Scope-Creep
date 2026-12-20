/**
 * skyWindow material: a pane of glass onto the captured exterior.
 *
 * The exterior cube is sampled by VIEW DIRECTION (parallax-correct at infinity: the city stays put
 * as you walk past, whatever the panel's size or UVs). On top: a little HDR sun glare (bloom), a
 * faint tint, Fresnel reflection of a soft interior (bright ceiling band, darker floor) plus a
 * constant faint reflection and gentle dirt/smudges, so fake windows read as glass. All instances
 * share one uniform set, swapped per level by buildExterior().
 */
import * as THREE from 'three';
import { ATMO, NOISE } from './glsl';

function placeholderCube(): THREE.CubeTexture {
  const faces: THREE.DataTexture[] = [];
  for (let i = 0; i < 6; i++) {
    const v = i === 2 ? [150, 190, 230] : i === 3 ? [120, 128, 136] : [200, 218, 232];
    const t = new THREE.DataTexture(new Uint8Array([v[0], v[1], v[2], 255]), 1, 1);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    faces.push(t);
  }
  const c = new THREE.CubeTexture(faces as unknown as HTMLImageElement[]);
  c.colorSpace = THREE.SRGBColorSpace;
  c.needsUpdate = true;
  c.userData.shared = true;
  return c;
}

export const WINDOW_U = {
  uCube: { value: null as THREE.Texture | null },
  /** Brightness multiplier (× the capture's storage scale). */
  uWinExposure: { value: 1 },
  uWinTint: { value: new THREE.Color(0.95, 0.97, 0.97) },
  uReflect: { value: new THREE.Color(0.9, 0.88, 0.84) },
  uReflectStrength: { value: 0.08 },
  uSunBoost: { value: 1 },
  /** 1 = reflections + dirt (medium+), 0 = plain glass (low). */
  uFx: { value: 1 },
  /** RT cubes are sampled with the world direction as-is; image cubes need x flipped. */
  uFlipX: { value: 1 },
};

let placeholder: THREE.CubeTexture | null = null;
export function windowPlaceholder(): THREE.CubeTexture {
  return (placeholder ??= placeholderCube());
}

export function makeWindowMaterial(): THREE.ShaderMaterial {
  if (!WINDOW_U.uCube.value) {
    WINDOW_U.uCube.value = windowPlaceholder();
    WINDOW_U.uFlipX.value = -1;
  }
  const m = new THREE.ShaderMaterial({
    name: 'sc:skyWindow',
    uniforms: { ...WINDOW_U, uSunDir: ATMO.uSunDir, uSunDisc: ATMO.uSunDisc },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vWN;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform samplerCube uCube;
      uniform float uWinExposure;
      uniform vec3 uWinTint;
      uniform vec3 uReflect;
      uniform float uReflectStrength;
      uniform float uSunBoost;
      uniform float uFx;
      uniform float uFlipX;
      uniform vec3 uSunDir;
      uniform vec3 uSunDisc;
      varying vec3 vWorldPos;
      varying vec3 vWN;
      ${NOISE}
      void main() {
        vec3 V = normalize(vWorldPos - cameraPosition);
        vec3 col = textureCube(uCube, vec3(uFlipX * V.x, V.yz)).rgb * uWinExposure;
        // HDR glare around the sun so it blooms through the glass (the disc itself is in the cube)
        float mu = max(dot(V, uSunDir), 0.0);
        col += uSunDisc * uSunBoost * (0.0035 * pow(mu, 900.0) + 0.0006 * pow(mu, 60.0));
        col *= uWinTint;
        vec3 N = normalize(vWN);
        N = dot(N, V) > 0.0 ? -N : N;
        float cosI = clamp(-dot(N, V), 0.0, 1.0);
        float F = 0.04 + 0.96 * pow(1.0 - cosI, 5.0);
        if (uFx > 0.5) {
          vec3 R = reflect(V, N);
          // soft interior: lit ceiling band above, floor below, a brighter row of panels
          float up = R.y;
          vec3 refl = uReflect * (0.22 + 0.55 * smoothstep(-0.35, 0.5, up) + 0.35 * smoothstep(0.55, 0.85, up) * (1.0 - smoothstep(0.85, 0.98, up)));
          // plane-space coordinates for dirt
          vec3 aN = abs(N);
          vec2 pc = aN.x > 0.5 ? vWorldPos.zy : (aN.z > 0.5 ? vWorldPos.xy : vWorldPos.xz);
          float smudge = cNoise(pc * 1.3) * 0.65 + cNoise(pc * 5.1 + 7.0) * 0.35;
          float streak = cNoise(vec2(pc.x * 9.0, pc.y * 0.6)) * smoothstep(0.9, 0.0, fract(pc.y * 0.5));
          float dirt = smoothstep(0.48, 0.95, smudge) * 0.8 + streak * 0.25;
          float k = uReflectStrength * (0.55 + 0.9 * dirt);
          col = col * (1.0 - F) * (1.0 - 0.06 * dirt) + refl * (F + k);
        } else {
          col = col * (1.0 - F) + uReflect * F * 0.5;
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    fog: false,
    lights: false,
  });
  return m;
}
