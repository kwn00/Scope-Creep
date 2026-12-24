/**
 * A clean line around one object: what the crosshair can pick up, what is growing or shrinking in the player's hands,
 * what was just let go (the line runs outwards and fades). The object is drawn as a flat mask, then the pixels just outside
 * the mask are painted. What furniture hides of the object at the crosshair counts weakly: it shows as a faint silhouette, or
 * nobody would know that a thing inside a cabinet can still be picked up. Works on the part of the screen the object covers.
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
uniform float uHidden; // what counts for a pixel with something in front of it
void main() {
  oColor = vec4(1.0);
  if (uCam.z > 0.5) {
    float d = texelFetch(tDepth, ivec2(gl_FragCoord.xy), 0).r;
    float a = uCam.x * uCam.y / (uCam.y - d * (uCam.y - uCam.x));
    float b = uCam.x * uCam.y / (uCam.y - gl_FragCoord.z * (uCam.y - uCam.x));
    if (b > a * 1.01 + 0.004) oColor = vec4(uHidden); // blended with max(): the back of an object never hides its front
  }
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
uniform vec4 uWave;    // colour, strength of the line that runs outwards
uniform vec2 uFront;   // where it is, how wide (in line widths)
${ON_GLSL}
void main() {
  if (uOn < 0.5) discard;
  vec2 uv = gl_FragCoord.xy / vec2(textureSize(tMask, 0));
  vec2 c = abs(uv * 2.0 - 1.0 - uRect.xy);
  float inside = texture(tMask, uv).r;
  if (c.x > uRect.z || c.y > uRect.w || inside > 0.7) discard;
  float a = 0.0;
  for (int i = 0; i < 12; i++) {
    float t = float(i) * 0.52359878;
    a = max(a, texture(tMask, uv + vec2(cos(t), sin(t)) * uStep).r);
  }
  // hidden part: a thin veil, and the line where the visible part begins
  if (inside > 0.2) a = max(0.13, smoothstep(0.55, 1.0, a));
  vec4 o = vec4(uTint.rgb * uTint.a, uTint.a) * a;
  if (uWave.a > 0.004) {
    // how far away the object is, in rings: the front is where the outer ring touches it and the inner one does not
    float far = 0.0, near = 0.0;
    for (int i = 0; i < 20; i++) {
      float t = float(i) * 0.31415927;
      vec2 d = vec2(cos(t), sin(t)) * uStep;
      far += texture(tMask, uv + d * uFront.x).r;
      near = max(near, texture(tMask, uv + d * max(uFront.x - uFront.y, 0.5)).r);
    }
    float w = min(1.0, far * 0.34) * (1.0 - 0.82 * near) * uWave.a;
    o = vec4(uWave.rgb * w, w) + o * (1.0 - w);
  }
  if (o.a < 0.01) discard;
  oColor = o;
}`;

const IVORY = [1, 0.9, 0.74] as const;
/** Weight of what is behind something else. */
const HIDDEN = 0.42;

export class Outline {
  readonly object: THREE.Mesh;
  private readonly mask = makeTarget('outline:mask', { type: THREE.UnsignedByteType });
  private readonly maskMat = new THREE.ShaderMaterial({
    name: 'outline:mask', glslVersion: THREE.GLSL3, vertexShader: MASK_VERT, fragmentShader: MASK_FRAG, side: THREE.DoubleSide,
    uniforms: { tDepth: { value: null }, uCam: { value: new THREE.Vector3() }, uHidden: { value: 0 } }, depthTest: false, depthWrite: false, toneMapped: false, fog: false,
    blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  });
  private readonly line = passMaterial('outline:line', LINE_FRAG.replace('in vec2 vUv;', ''), {
    tMask: { value: this.mask.texture }, uRect: { value: new THREE.Vector4(0, 0, 1, 1) }, uStep: { value: new THREE.Vector2() }, uTint: { value: new THREE.Vector4(1, 0.93, 0.8, 0) },
    uWave: { value: new THREE.Vector4() }, uFront: { value: new THREE.Vector2(1, 1) },
  }, {}, {
    transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  private readonly scene = new THREE.Scene();
  private readonly box = new THREE.Box3();
  private readonly v = new THREE.Vector3();
  private readonly clearWas = new THREE.Color();
  private target: THREE.Object3D | null = null;
  private strength = 0;
  private radiance = 1.4;
  private readonly tint = new THREE.Vector3(1, 0.9, 0.74);
  private readonly wantTint = new THREE.Vector3(1, 0.9, 0.74);
  private readonly waveTint = new THREE.Vector3(1, 0.9, 0.74);
  private waveT = 1;
  private waveLen = 0.34;
  private waveObj: THREE.Object3D | null = null;

  constructor() {
    this.line.vertexShader = `out vec2 vUv;\n${LINE_VERT.replace('void main() {', 'void main() {\n  vUv = uv;')}`;
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.overrideMaterial = this.maskMat;
    this.object = screenObject('outline:object', this.line, 8e5, (r, camera, rt) => this.run(r, camera, rt));
  }

  /**
   * The object to mark (null: fade out) and how strongly. `white`: scene radiance that shows as paper white.
   */
  update(target: THREE.Object3D | null, white: number, dt: number, strength = 1, tint: readonly [number, number, number] = IVORY): void {
    const wave = this.waveObj;
    if (wave && (this.waveT += dt / this.waveLen) >= 1) this.waveObj = null;
    // one object at a time: the one that was just let go comes first
    const t = this.waveObj ?? target;
    if (t && t !== this.target) {
      if (this.target) this.strength *= 0.3;
      this.target = t;
      this.tint.set(...tint);
    }
    const want = t && t === target ? strength : 0;
    this.radiance = white;
    this.wantTint.set(...tint);
    this.tint.lerp(this.wantTint, Math.min(1, dt * 14));
    this.strength += (want - this.strength) * Math.min(1, dt * 18);
    if (this.strength < 0.02 && want <= 0) {
      this.strength = 0;
      if (!this.waveObj) this.target = null;
    }
    this.object.visible = this.target !== null && (this.strength > 0 || this.waveObj !== null);
  }

  /** A line that leaves the object's outline and runs outwards. */
  pulse(o: THREE.Object3D, tint: readonly [number, number, number] = IVORY, seconds = 0.34): void {
    this.waveObj = o;
    this.waveT = 0;
    this.waveLen = seconds;
    this.waveTint.set(...tint);
  }

  clear(): void {
    this.target = this.waveObj = null;
    this.strength = 0;
    this.waveT = 1;
    this.object.visible = false;
  }

  get materials(): THREE.Material[] { return [this.maskMat, this.line]; }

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
    const px = Math.max(1.3, h / 560);
    const u = this.line.uniforms;
    // the running line: fast at first, thin at the end
    const T = this.waveObj === t ? Math.min(1, this.waveT) : 1;
    const front = 1.2 + 6.3 * (1 - (1 - T) ** 2.2);
    (u.uFront.value as THREE.Vector2).set(front, 1.35 + 0.5 * T);
    const edge = px * (T < 1 ? front : 1) + 2;
    const mx = edge * 2 / w, my = edge * 2 / h;
    (u.uRect.value as THREE.Vector4).set((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 + mx, (y1 - y0) / 2 + my);
    (u.uStep.value as THREE.Vector2).set(px / w, px / h);
    // tier low draws straight to the screen: display colours then, and coverage that looks like the same amount of light
    const k = rt ? this.radiance : 1, p = rt ? 1 : 0.4545, q = rt ? 1 : 0.6;
    const c = this.tint, v = this.waveTint;
    (u.uTint.value as THREE.Vector4).set(c.x ** p * k, c.y ** p * k, c.z ** p * k, 0.92 * this.strength ** q);
    (u.uWave.value as THREE.Vector4).set(v.x ** p * k, v.y ** p * k, v.z ** p * k, T < 1 ? (0.8 * (1 - T) ** 1.5) ** q : 0);
    if (this.mask.width !== w || this.mask.height !== h) this.mask.setSize(w, h);
    const m = this.maskMat.uniforms;
    m.tDepth.value = rt?.depthTexture ?? null;
    (m.uCam.value as THREE.Vector3).set(camera.near, camera.far, rt?.depthTexture ? 1 : 0);
    m.uHidden.value = this.waveObj === t ? 0 : HIDDEN; // a running line only starts where the object is seen
    // draw the object alone; it stays where it is in the scene graph
    this.scene.children = [t];
    const auto = r.autoClear;
    const alpha = r.getClearAlpha();
    r.getClearColor(this.clearWas);
    r.autoClear = false;
    r.setRenderTarget(this.mask);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.render(this.scene, camera);
    r.setClearColor(this.clearWas, alpha);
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
