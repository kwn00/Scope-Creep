/**
 * Half-resolution inputs of the screen-space effects, picked from ONE texel of every 2×2 block (no
 * averaging, so positions stay exact). The texel rotates every frame; the temporal resolve therefore
 * sees the effects at full resolution over four frames.
 *
 *   z         R32F     linear view depth (m); far plane = sky
 *   n         RGBA16F  xy = octahedral view normal · z = roughness (< 0 unlit) · w = specular reflectance
 *   color    RGBA16F  half-size scene colour with mipmaps (blurry reflections) — SSR tiers only
 */
import * as THREE from 'three';
import { makeTarget, passMaterial, targetBytes, type FullScreen } from '../fullscreen';

const HALF_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oZ;
layout(location = 1) out highp vec4 oN;
uniform highp sampler2D tDepth;
uniform sampler2D tNormal;
uniform sampler2D tSpec;
uniform ivec2 uOffset;
uniform ivec2 uSizeMax;
uniform vec2 uNearFar;
void main() {
  ivec2 p = min(ivec2(gl_FragCoord.xy) * 2 + uOffset, uSizeMax);
  float d = texelFetch(tDepth, p, 0).r;
  float z = uNearFar.x * uNearFar.y / (uNearFar.y - d * (uNearFar.y - uNearFar.x));
  vec4 n = texelFetch(tNormal, p, 0);
  vec3 s = texelFetch(tSpec, p, 0).rgb;
  oZ = vec4(z, 0.0, 0.0, 1.0);
  oN = vec4(n.xyz, scLum(s * s));
}`;

const COLOR_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tColor;
uniform vec2 uTexel;
void main() {
  // 2×2 box in luminance-weighted space: one hot texel must not dominate a blurry reflection
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1) - 0.5, float(i >> 1) - 0.5);
    vec3 c = min(textureLod(tColor, vUv + o * uTexel, 0.0).rgb, vec3(48.0));
    float w = 1.0 / (1.0 + scLum(c));
    acc += vec4(c * w, w);
  }
  oColor = vec4(acc.rgb / acc.a, 1.0);
}`;

export class HalfPass {
  /** Double-buffered: last frame's depth and material validate reprojected history. */
  private readonly gbufs: THREE.WebGLRenderTarget[];
  private index = 0;
  readonly color: THREE.WebGLRenderTarget | null;
  /** Texel of each 2×2 block used this frame. */
  readonly offset = new THREE.Vector2();
  width = 1;
  height = 1;
  private readonly mat: THREE.ShaderMaterial;
  private readonly colorMat: THREE.ShaderMaterial | null;

  constructor(float32: boolean, withColor: boolean) {
    this.gbufs = [0, 1].map((i) => {
      const rt = makeTarget(`sc:halfZ${i}`, { count: 2, linear: false });
      rt.textures[0].format = THREE.RedFormat;
      rt.textures[0].type = float32 ? THREE.FloatType : THREE.HalfFloatType;
      rt.textures[1].name = `sc:halfN${i}`;
      return rt;
    });
    this.color = withColor ? makeTarget('sc:halfColor', { mipmaps: true }) : null;
    this.mat = passMaterial('sc:half', HALF_FRAG, {
      tDepth: { value: null }, tNormal: { value: null }, tSpec: { value: null },
      uOffset: { value: new THREE.Vector2() }, uSizeMax: { value: new THREE.Vector2() }, uNearFar: { value: new THREE.Vector2() },
    });
    this.colorMat = withColor ? passMaterial('sc:halfColor', COLOR_FRAG, { tColor: { value: null }, uTexel: { value: new THREE.Vector2() } }) : null;
  }

  get materials(): THREE.ShaderMaterial[] { return this.colorMat ? [this.mat, this.colorMat] : [this.mat]; }
  get z(): THREE.Texture { return this.gbufs[this.index].textures[0]; }
  get n(): THREE.Texture { return this.gbufs[this.index].textures[1]; }
  get prevZ(): THREE.Texture { return this.gbufs[this.index ^ 1].textures[0]; }
  get prevN(): THREE.Texture { return this.gbufs[this.index ^ 1].textures[1]; }

  /** Full (internal) size; the half size rounds up so the last odd row / column is covered. */
  setSize(w: number, h: number): void {
    this.width = Math.max(1, (w + 1) >> 1);
    this.height = Math.max(1, (h + 1) >> 1);
    for (const rt of this.gbufs) rt.setSize(this.width, this.height);
    this.color?.setSize(this.width, this.height);
    (this.mat.uniforms.uSizeMax.value as THREE.Vector2).set(w - 1, h - 1);
    (this.colorMat?.uniforms.uTexel.value as THREE.Vector2 | undefined)?.set(1 / w, 1 / h);
  }

  render(r: THREE.WebGLRenderer, fs: FullScreen, main: THREE.WebGLRenderTarget, near: number, far: number, frame: number, withColor: boolean): void {
    // 0,0 → 1,1 → 1,0 → 0,1
    const k = frame & 3;
    this.offset.set(k === 1 || k === 2 ? 1 : 0, k === 1 || k === 3 ? 1 : 0);
    const u = this.mat.uniforms;
    u.tDepth.value = main.depthTexture;
    u.tNormal.value = main.textures[1];
    u.tSpec.value = main.textures[2];
    (u.uOffset.value as THREE.Vector2).copy(this.offset);
    (u.uNearFar.value as THREE.Vector2).set(near, far);
    this.index ^= 1;
    fs.draw(r, this.mat, this.gbufs[this.index]);
    if (withColor && this.color && this.colorMat) {
      this.colorMat.uniforms.tColor.value = main.textures[0];
      fs.draw(r, this.colorMat, this.color);
    }
  }

  /** half texel p → full-res uv: p·xy + zw. */
  uvMap(fullW: number, fullH: number, out: THREE.Vector4): THREE.Vector4 {
    return out.set(2 / fullW, 2 / fullH, (this.offset.x + 0.5) / fullW, (this.offset.y + 0.5) / fullH);
  }

  bytes(): number {
    return targetBytes(this.gbufs[0]) * 2 + targetBytes(this.color);
  }

  dispose(): void {
    for (const rt of this.gbufs) rt.dispose();
    this.color?.dispose();
    this.mat.dispose();
    this.colorMat?.dispose();
  }
}
