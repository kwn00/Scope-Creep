/**
 * Optional motion blur of the camera (settings, off by default). Each point of the picture is followed back to where
 * the last frame showed it, from its depth alone, and smeared along half of that way (a 180° shutter). The object in
 * the player's hands moves with the camera and stays sharp.
 */
import * as THREE from 'three';
import { FullScreen, makeTarget, passMaterial } from '../../render/fullscreen';
import { ON_GLSL, screenObject } from './screenObject';

const FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tColor;
uniform highp sampler2D tDepth;
uniform mat4 uToPrev;     // clip space now → clip space of the last frame
uniform vec4 uHeld;       // uv of the held object, its linear depth, radius (m); radius 0 = none
uniform vec4 uShot;       // near, far, shutter, longest smear (share of the height)
uniform vec3 uAspect;     // width / height, projection scale, height in pixels
uniform float uPhase;     // changes every frame: the temporal filter averages the gaps between the samples away
float depthAt(vec2 uv) { return textureLod(tDepth, uv, 0.0).r; }
float linear(float d) { return uShot.x * uShot.y / (uShot.y - d * (uShot.y - uShot.x)); }
float held(vec2 uv, float z) {
  if (uHeld.w <= 0.0) return 0.0;
  vec2 q = (uv - uHeld.xy) * vec2(uAspect.x, 1.0);
  float r = uHeld.w * uAspect.y * 0.5 / max(uHeld.z, 0.05);
  return step(length(q), r * 1.05) * step(abs(z - uHeld.z), uHeld.w * 1.1);
}
void main() {
  float d = depthAt(vUv);
  vec4 p = uToPrev * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec2 v = (vUv - (p.xy / p.w * 0.5 + 0.5)) * uShot.z;
  float len = length(v * vec2(uAspect.x, 1.0));
  v *= min(1.0, uShot.w / max(len, 1e-6));
  vec3 c = textureLod(tColor, vUv, 0.0).rgb;
  if (min(len, uShot.w) < 0.0011 || held(vUv, linear(d)) > 0.5) { oColor = vec4(c, 1.0); return; }
  float j = fract(fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) + uPhase) - 0.5;
  // about one sample for every two pixels: a thin bright bar must not come out as a comb
  float n = clamp(ceil(min(len, uShot.w) * uAspect.z * 0.5), 5.0, 16.0);
  vec3 sum = vec3(0.0);
  float w = 0.0;
  for (int i = 0; i < 16; i++) {
    if (float(i) >= n) break;
    vec2 q = vUv + v * ((float(i) + 0.5 + j) / n - 0.5);
    float ok = 1.0 - held(q, linear(depthAt(q)));
    vec3 s = min(textureLod(tColor, q, 0.0).rgb, vec3(40.0));
    sum += s * ok;
    w += ok;
  }
  oColor = vec4(w > 0.0 ? sum / w : c, 1.0);
}`;

const COPY = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tBlur;
${ON_GLSL}
void main() {
  if (uOn < 0.5) discard;
  oColor = vec4(texelFetch(tBlur, ivec2(gl_FragCoord.xy), 0).rgb, 1.0);
}`;

export interface HeldSphere { centre: THREE.Vector3; radius: number }

export class MotionBlur {
  readonly object: THREE.Mesh;
  private readonly fs = new FullScreen();
  private readonly out = makeTarget('mb:out');
  private readonly mat = passMaterial('mb:blur', FRAG, {
    tColor: { value: null }, tDepth: { value: null }, uToPrev: { value: new THREE.Matrix4() }, uHeld: { value: new THREE.Vector4() },
    uShot: { value: new THREE.Vector4() }, uAspect: { value: new THREE.Vector3() }, uPhase: { value: 0 },
  });
  private readonly copy = passMaterial('mb:copy', COPY, { tBlur: { value: this.out.texture } }, {}, { transparent: true });
  private readonly cam = new THREE.PerspectiveCamera();
  private readonly vp = new THREE.Matrix4();
  private readonly prev = new THREE.Matrix4();
  private readonly v = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  private fresh = true;
  private frame = 0;
  private time = 0;
  /** What the player holds, set every frame. */
  held: HeldSphere | null = null;

  constructor() {
    this.object = screenObject('mb:object', this.copy, 9e5, (r, camera, rt) => this.run(r, camera, rt));
  }

  get materials(): THREE.Material[] { return [this.mat, this.copy]; }

  private run(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, rt: THREE.WebGLRenderTarget | null): boolean {
    if (!rt?.depthTexture) return false;
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.004, (now - this.time) / 1000));
    this.time = now;
    // the camera's own matrix carries the sub-pixel jitter of the temporal filter: work without it
    const c = this.cam;
    c.fov = camera.fov;
    c.aspect = camera.aspect;
    c.near = camera.near;
    c.far = camera.far;
    c.updateProjectionMatrix();
    this.vp.multiplyMatrices(c.projectionMatrix, camera.matrixWorldInverse);
    this.v.setFromMatrixPosition(camera.matrixWorld);
    const cut = this.fresh || this.v.distanceTo(this.last) > 1.2;
    this.last.copy(this.v);
    this.fresh = false;
    const u = this.mat.uniforms;
    const m = u.uToPrev.value as THREE.Matrix4;
    m.copy(this.vp).invert().premultiply(this.prev);
    this.prev.copy(this.vp);
    if (cut) return false;
    if (this.out.width !== rt.width || this.out.height !== rt.height) this.out.setSize(rt.width, rt.height);
    const h = u.uHeld.value as THREE.Vector4;
    if (this.held) {
      this.v.copy(this.held.centre).applyMatrix4(camera.matrixWorldInverse);
      const z = -this.v.z;
      this.v.applyMatrix4(c.projectionMatrix);
      h.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5, z, this.held.radius);
    } else h.set(0, 0, 0, 0);
    // half the way of one 60 Hz frame, whatever the real frame rate is
    (u.uShot.value as THREE.Vector4).set(camera.near, camera.far, 0.5 * Math.min(1, 1 / 60 / dt), 0.035);
    (u.uAspect.value as THREE.Vector3).set(camera.aspect, c.projectionMatrix.elements[5], rt.height);
    this.frame = (this.frame + 1) % 1024;
    u.uPhase.value = (this.frame * 0.6180339887) % 1;
    u.tColor.value = rt.texture;
    u.tDepth.value = rt.depthTexture;
    this.fs.draw(r, this.mat, this.out);
    u.tColor.value = u.tDepth.value = null;
    return true;
  }

  enable(scene: THREE.Scene, on: boolean): void {
    if (on === (this.object.parent !== null)) return;
    if (on) {
      this.fresh = true;
      scene.add(this.object);
    } else this.object.removeFromParent();
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.out.dispose();
    this.mat.dispose();
    this.copy.dispose();
  }
}
