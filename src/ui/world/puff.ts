/** Dust kicked up when something heavy lands: a few soft discs that spread along the floor and fade. One draw call. */
import * as THREE from 'three';

const PER = 22;
const BURSTS = 4;
const N = PER * BURSTS;
const LIFE = 1.15;

const VERT = /* glsl */ `
attribute vec4 aState;     // size (m), alpha, turn, seed
varying vec2 vState;
varying float vSeed;
uniform float uScale;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(0.2, -mv.z);
  gl_PointSize = min(512.0, aState.x * uScale / d);
  vState = vec2(aState.y * smoothstep(0.35, 1.4, d), aState.z);
  vSeed = aState.w;
}`;
const FRAG = /* glsl */ `
varying vec2 vState;
varying float vSeed;
uniform vec3 uColor;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + vSeed * 17.0) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float c = cos(vState.y), s = sin(vState.y);
  p = mat2(c, -s, s, c) * p;
  float cloud = n(p * 2.2 + 5.0) * 0.65 + n(p * 5.1 + 9.0) * 0.35;
  gl_FragColor = vec4(uColor, smoothstep(1.0, 0.0, r) * smoothstep(0.18, 0.75, cloud) * vState.x);
}`;

export class Puffs {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(N * 3);
  private readonly vel = new Float32Array(N * 3);
  private readonly state = new Float32Array(N * 4);
  private readonly age = new Float32Array(N).fill(LIFE);
  private readonly size = new Float32Array(N);
  private readonly power = new Float32Array(N);
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;
  private grey = 0.5;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aState', new THREE.BufferAttribute(this.state, 4));
    this.mat = new THREE.ShaderMaterial({ name: 'fx:puff', vertexShader: VERT, fragmentShader: FRAG, uniforms: { uScale: { value: 800 }, uColor: { value: new THREE.Color(0.5, 0.47, 0.42) } }, transparent: true, depthWrite: false, toneMapped: false });
    this.points = new THREE.Points(g, this.mat);
    this.points.name = 'fx:puff';
    this.points.frustumCulled = false;
    this.points.renderOrder = 7e5;
    this.points.visible = false;
    // without the HDR pipeline (tier low) the picture goes straight to the screen: a plain display colour then
    this.points.onBeforeRender = (r) => {
      const k = (r as THREE.WebGLRenderer).getRenderTarget() ? this.grey : 0.66;
      (this.mat.uniforms.uColor.value as THREE.Color).setRGB(k * 1.06, k, k * 0.9);
      this.mat.uniformsNeedUpdate = true;
    };
  }

  /** `half`: half the width of what landed (m), `power` 0 … 1. */
  burst(x: number, y: number, z: number, half: number, power: number): void {
    const o = (this.next++ % BURSTS) * PER;
    for (let i = 0; i < PER; i++) {
      const k = o + i;
      const a = ((i + Math.random() * 0.8) / PER) * Math.PI * 2;
      const r = half * (0.8 + Math.random() * 0.35);
      this.pos[k * 3] = x + Math.cos(a) * r;
      this.pos[k * 3 + 1] = y + 0.03 + Math.random() * 0.05;
      this.pos[k * 3 + 2] = z + Math.sin(a) * r;
      const v = (0.5 + Math.random()) * (0.5 + half) * (0.5 + power * 0.9);
      this.vel[k * 3] = Math.cos(a) * v;
      this.vel[k * 3 + 1] = 0.12 + Math.random() * 0.3 * power;
      this.vel[k * 3 + 2] = Math.sin(a) * v;
      this.age[k] = -Math.random() * 0.06;
      this.size[k] = (0.28 + 0.5 * half) * (0.7 + Math.random() * 0.6);
      this.power[k] = power;
      this.state[k * 4 + 2] = Math.random() * 6.28;
      this.state[k * 4 + 3] = Math.random();
    }
    this.points.visible = true;
  }

  /** `grey`: scene radiance of a mid-grey surface right now. */
  update(dt: number, height: number, tanHalf: number, grey: number): void {
    if (!this.points.visible) return;
    this.mat.uniforms.uScale.value = height / (2 * tanHalf);
    this.grey = grey;
    let alive = false;
    const drag = Math.exp(-dt * 4.2);
    for (let k = 0; k < N; k++) {
      const s = k * 4;
      if (this.age[k] >= LIFE) {
        this.state[s + 1] = 0;
        continue;
      }
      alive = true;
      this.age[k] += dt;
      const t = Math.max(0, this.age[k] / LIFE);
      for (let c = 0; c < 3; c++) {
        this.vel[k * 3 + c] *= drag;
        this.pos[k * 3 + c] += this.vel[k * 3 + c] * dt;
      }
      this.state[s] = this.size[k] * (0.6 + 1.6 * Math.sqrt(t));
      this.state[s + 1] = Math.min(1, t * 9) * (1 - t) * (1 - t) * (0.1 + 0.26 * this.power[k]);
      this.state[s + 2] += dt * 0.3;
    }
    this.points.visible = alive;
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.getAttribute('aState') as THREE.BufferAttribute).needsUpdate = true;
  }

  clear(): void {
    this.age.fill(LIFE);
    this.points.visible = false;
  }
}
