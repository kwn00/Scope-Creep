/**
 * A clean line around the object the crosshair can pick up. The object is drawn as a flat mask (only where it is
 * really visible), then the pixels just outside the mask are painted. Works on the part of the screen it covers.
 * It says nothing the crosshair does not say already.
 */
import * as THREE from 'three';
import { makeTarget, passMaterial } from '../../render/fullscreen';
import { ON_GLSL, screenObject } from './screenObject';

const MASK_VERT = /* glsl */ `
void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const MASK_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform highp sampler2D tDepth;
uniform vec3 uCam;     // near, far, 1 = there is a depth buffer to compare with
void main() {
  if (uCam.z > 0.5) {
    float d = texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r;
    float a = uCam.x * uCam.y / (uCam.y - d * (uCam.y - uCam.x));
    float b = uCam.x * uCam.y / (uCam.y - gl_FragCoord.z * (uCam.y - uCam.x));
    if (b > a * 1.01 + 0.004) discard;
  }
  oColor = vec4(1.0);
}`;
const LINE_VERT = /* glsl */ `
uniform vec4 uRect;    // centre and half size in clip space
void main() {
  vec2 q = position.x > 2.0 ? vec2(3.0, -1.0) : position.xy;
  gl_Position = vec4(uRect.xy + q * uRect.zw, 0.0, 1.0);
}`;
const LINE_FRAG = /* glsl */ `
layout(location = 0) out highp vec4 oColor;
uniform sampler2D tMask;
uniform vec4 uRect;
uniform vec2 uStep;    // line width in uv
uniform vec4 uTint;    // colour, strength
${ON_GLSL}
void main() {
  if (uOn < 0.5) discard;
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(tMask, 0));
  vec2 c = abs(uv * 2.0 - 1.0 - uRect.xy);
  if (c.x > uRect.z || c.y > uRect.w || texture(tMask, uv).r > 0.5) discard;
  float a = 0.0;
  for (int i = 0; i < 12; i++) {
    float t = float(i) * 0.52359878;
    a = max(a, texture(tMask, uv + vec2(cos(t), sin(t)) * uStep).r);
  }
  if (a < 0.02) discard;
  oColor = vec4(uTint.rgb, a * uTint.a);
}`;

export class Outline {
  readonly object: THREE.Mesh;
  private readonly mask = makeTarget('outline:mask', { type: THREE.UnsignedByteType });
  private readonly maskMat = new THREE.ShaderMaterial({
    name: 'outline:mask', glslVersion: THREE.GLSL3, vertexShader: MASK_VERT, fragmentShader: MASK_FRAG, side: THREE.DoubleSide,
    uniforms: { tDepth: { value: null }, uCam: { value: new THREE.Vector3() } }, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
  });
  private readonly line = passMaterial('outline:line', LINE_FRAG.replace('in vec2 vUv;', ''), {
    tMask: { value: this.mask.texture }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uStep: { value: new THREE.Vector2() }, uTint: { value: new THREE.Vector4(1, 0.93, 0.8, 0) },
  }, {}, { transparent: true, blending: THREE.NormalBlending });
  private readonly scene = new THREE.Scene();
  private readonly box = new THREE.Box3();
  private readonly v = new THREE.Vector3();
  private readonly clear = new THREE.Color();
  private target: THREE.Object3D | null = null;
  private strength = 0;
  private radiance = 1.4;

  constructor() {
    this.line.vertexShader = `out vec2 vUv;\n${LINE_VERT.replace('void main() {', 'void main() {\n  vUv = uv;')}`;
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.overrideMaterial = this.maskMat;
    this.object = screenObject('outline:object', this.line, 8e5, (r, camera, rt) => this.run(r, camera, rt));
  }

  /** The object to mark (null: fade out). `white`: scene radiance that shows as paper white. */
  update(target: THREE.Object3D | null, white: number, dt: number): void {
    if (target) this.target = target;
    this.radiance = white;
    this.strength += ((target ? 1 : 0) - this.strength) * Math.min(1, dt * 18);
    if (this.strength < 0.02 && !target) {
      this.strength = 0;
      this.target = null;
    }
    this.object.visible = this.strength > 0;
  }

  private run(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, rt: THREE.WebGLRenderTarget | null): boolean {
    const t = this.target;
    if (!t || !t.parent) return false;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    const w = rt ? rt.width : size.x;
    const h = rt ? rt.height : size.y;
    // rectangle of the object on the screen
    this.box.setFromObject(t);
    if (this.box.isEmpty()) return false;
    let x0 = 1, y0 = 1, x1 = -1, y1 = -1;
    for (let i = 0; i < 8; i++) {
      this.v.set(i & 1 ? this.box.max.x : this.box.min.x, i & 2 ? this.box.max.y : this.box.min.y, i & 4 ? this.box.max.z : this.box.min.z).applyMatrix4(camera.matrixWorldInverse);
      if (this.v.z > -camera.near) return false; // reaches behind the lens: too close for a line anyway
      this.v.applyMatrix4(camera.projectionMatrix);
      x0 = Math.min(x0, this.v.x); x1 = Math.max(x1, this.v.x); y0 = Math.min(y0, this.v.y); y1 = Math.max(y1, this.v.y);
    }
    const px = Math.max(1.5, h / 480);
    const u = this.line.uniforms;
    const mx = (px + 2) * 2 / w, my = (px + 2) * 2 / h;
    (u.uRect.value as THREE.Vector4).set((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 + mx, (y1 - y0) / 2 + my);
    (u.uStep.value as THREE.Vector2).set(px / w, px / h);
    const k = rt ? this.radiance : 1; // tier low draws straight to the screen: a display colour then
    (u.uTint.value as THREE.Vector4).set(k, 0.9 * k, 0.74 * k, 0.92 * this.strength);
    if (this.mask.width !== w || this.mask.height !== h) this.mask.setSize(w, h);
    const m = this.maskMat.uniforms;
    m.tDepth.value = rt?.depthTexture ?? null;
    (m.uCam.value as THREE.Vector3).set(camera.near, camera.far, rt?.depthTexture ? 1 : 0);
    // draw the object alone; it stays where it is in the scene graph
    this.scene.children = [t];
    const auto = r.autoClear;
    const alpha = r.getClearAlpha();
    r.getClearColor(this.clear);
    r.autoClear = false;
    r.setRenderTarget(this.mask);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.render(this.scene, camera);
    r.setClearColor(this.clear, alpha);
    r.autoClear = auto;
    this.scene.children = [];
    m.tDepth.value = null;
    return true;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    this.mask.dispose();
    this.maskMat.dispose();
    this.line.dispose();
  }
}
