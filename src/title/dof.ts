/**
 * Depth of field for the title scene only. A full-screen object that the renderer draws last among the transparent
 * ones: before it is drawn it reads the finished HDR picture and its depth from the target that is bound, blurs a
 * half-size copy, and then blends that copy over the picture where things are out of focus. The renderer itself does
 * not know about it, and without the HDR pipeline ('low') it does nothing.
 *
 * Cost at 2.8 MP on an M1, counted from the shaders: 8 fetches + 27 fetches at half size + 1 at full size, about
 * 0.5 ms. Three samplers at most.
 */
import * as THREE from 'three';
import { FullScreen, makeTarget, passMaterial } from '../render/fullscreen';
import { ON_GLSL, screenObject } from '../ui/world/screenObject';

/** Largest blur radius, as a share of the picture height. */
const MAX_RADIUS = 0.011;

const COC = /* glsl */ `
uniform vec4 uLens;     // near, far, 1 / focus distance, strength
float cocAt(float d) {
  float z = uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x));
  return clamp((uLens.z - 1.0 / z) * uLens.w, -1.0, 1.0);   // < 0 in front of the focus
}`;

const PREP = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tColor;
uniform highp sampler2D tDepth;
uniform vec2 uSize;     // full size in pixels
${COC}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy) * 2;
  ivec2 m = ivec2(uSize) - 1;
  vec4 sum = vec4(0.0);
  float w = 0.0, c = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 q = min(p + ivec2(i & 1, i >> 1), m);
    vec3 col = min(texelFetch(tColor, q, 0).rgb, vec3(60.0));
    float k = cocAt(texelFetch(tDepth, q, 0).r);
    float a = 1.0 / (1.0 + max(col.r, max(col.g, col.b)));
    sum.rgb += col * a;
    w += a;
    if (abs(k) > abs(c)) c = k;
  }
  oColor = vec4(sum.rgb / w, c);
}`;

const BLUR = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tHalf;
uniform vec2 uRadius;   // largest radius in uv
void main() {
  vec4 c = textureLod(tHalf, vUv, 0.0);
  float a = 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
  vec3 sum = c.rgb * a;
  float w = a, cover = abs(c.a), n = 1.0;
  for (int i = 1; i <= 26; i++) {
    float r = sqrt(float(i) / 26.0);
    float t = float(i) * 2.39996323;
    vec4 s = textureLod(tHalf, vUv + vec2(cos(t), sin(t)) * r * uRadius, 0.0);
    // something behind the focus never spreads over something sharper in front of it
    float k = s.a > 0.0 ? min(s.a, abs(c.a)) : -s.a;
    float hit = smoothstep(r - 0.12, r + 0.04, k);
    float b = hit / (1.0 + max(s.r, max(s.g, s.b)));
    sum += s.rgb * b;
    w += b;
    cover += hit * max(k, 0.0);
    n += 1.0;
  }
  float near = cover / n;
  oColor = vec4(sum / w, smoothstep(0.06, 0.3, max(abs(c.a), near)));
}`;

const BLEND = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tBlur;
${ON_GLSL}void main() {
  if (uOn < 0.5) discard;
  oColor = textureLod(tBlur, vUv, 0.0);
}`;

export class DepthOfField {
  private readonly fs = new FullScreen();
  private readonly half = makeTarget('title:half');
  private readonly blurred = makeTarget('title:blur');
  private readonly prep = passMaterial('title:prep', PREP, { tColor: { value: null }, tDepth: { value: null }, uSize: { value: new THREE.Vector2(1, 1) }, uLens: { value: new THREE.Vector4() } });
  private readonly blur = passMaterial('title:dof', BLUR, { tHalf: { value: this.half.texture }, uRadius: { value: new THREE.Vector2() } });
  private readonly blend = passMaterial('title:blend', BLEND, { tBlur: { value: this.blurred.texture } }, {}, { transparent: true, blending: THREE.NormalBlending });
  private readonly mesh: THREE.Mesh;
  private focus = 6;
  private strength = 0;

  constructor() {
    this.mesh = screenObject('title:dof', this.blend, 1e6, (r, camera, rt) => this.run(r, camera, rt));
  }

  get materials(): THREE.Material[] { return [this.prep, this.blur, this.blend]; }

  attach(scene: THREE.Scene): void {
    scene.add(this.mesh);
  }

  detach(): void {
    this.mesh.removeFromParent();
  }

  /** Focus distance in metres; strength 0 … 1. */
  set(focus: number, strength: number): void {
    this.focus = Math.max(0.2, focus);
    this.strength = strength;
    this.mesh.visible = strength > 0.01;
  }

  private run(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, rt: THREE.WebGLRenderTarget | null): boolean {
    if (!rt?.depthTexture) return false;
    const w = Math.max(1, rt.width >> 1);
    const h = Math.max(1, rt.height >> 1);
    if (this.half.width !== w || this.half.height !== h) {
      this.half.setSize(w, h);
      this.blurred.setSize(w, h);
    }
    const p = this.prep.uniforms;
    p.tColor.value = rt.texture;
    p.tDepth.value = rt.depthTexture;
    (p.uSize.value as THREE.Vector2).set(rt.width, rt.height);
    // blur of a point at infinity grows with the distance between lens and focus
    (p.uLens.value as THREE.Vector4).set(camera.near, camera.far, 1 / this.focus, this.strength * 1.9);
    this.fs.draw(r, this.prep, this.half);
    (this.blur.uniforms.uRadius.value as THREE.Vector2).set((MAX_RADIUS * rt.height) / rt.width, MAX_RADIUS);
    this.fs.draw(r, this.blur, this.blurred);
    p.tColor.value = p.tDepth.value = null;
    return true;
  }

  dispose(): void {
    this.detach();
    this.half.dispose();
    this.blurred.dispose();
    for (const m of [this.prep, this.blur, this.blend]) m.dispose();
    this.mesh.geometry.dispose();
  }
}
