/**
 * Dust in the sunbeams of the gallery: a few hundred points that drift slowly and light up only where the sun falls
 * through the gallery window (worked out from the window itself, no shadow map lookups). One draw call, no textures.
 */
import * as THREE from 'three';

const COUNT = 320;
/** Volume the dust floats in, and the window (plane x = WX) that lights it. */
const MIN = [-1.6, 0.55, -5.0];
const MAX = [3.9, 3.0, 0.3];
const WX = 4.5;
const WZ = [-5.1, 3.1];
const WY = [0.42, 3.92];

const VERT = /* glsl */ `
attribute float aSize;
attribute float aGlow;
varying float vGlow;
uniform float uScale;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(0.25, -mv.z);
  gl_PointSize = max(2.6, aSize * uScale / d);
  // too close to the lens: a big soft disc, almost invisible
  vGlow = aGlow * smoothstep(0.3, 1.1, d);
}`;
const FRAG = /* glsl */ `
varying float vGlow;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float a = max(0.0, 1.0 - dot(p, p));
  gl_FragColor = vec4(vec3(1.0, 0.85, 0.62) * 2.2, a * a * vGlow);
}`;

export class Dust {
  readonly points: THREE.Points;
  private readonly pos = new Float32Array(COUNT * 3);
  private readonly glow = new Float32Array(COUNT);
  private readonly phase = new Float32Array(COUNT);
  private readonly mat: THREE.ShaderMaterial;
  private readonly sun = new THREE.Vector3(1, 0.5, 0.5);
  private time = 0;

  constructor() {
    const size = new Float32Array(COUNT);
    let seed = 20;
    const rnd = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < COUNT; i++) {
      for (let c = 0; c < 3; c++) this.pos[i * 3 + c] = MIN[c] + (MAX[c] - MIN[c]) * rnd();
      this.phase[i] = rnd() * 100;
      size[i] = 0.0034 + 0.0046 * rnd() * rnd();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    g.setAttribute('aGlow', new THREE.BufferAttribute(this.glow, 1));
    this.mat = new THREE.ShaderMaterial({
      name: 'title:dust', vertexShader: VERT, fragmentShader: FRAG, uniforms: { uScale: { value: 900 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.name = 'title:dust';
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Direction to the sun (from the level). */
  setSun(v: THREE.Vector3): void {
    this.sun.copy(v);
  }

  /** `height`: picture height in pixels, `half`: tangent of half the field of view. */
  update(dt: number, height: number, half: number): void {
    this.time += dt;
    this.mat.uniforms.uScale.value = height / (2 * half);
    const { pos, glow, phase, sun, time } = this;
    for (let i = 0; i < COUNT; i++) {
      const f = phase[i];
      const j = i * 3;
      pos[j] += Math.sin(time * 0.21 + f) * 0.012 * dt;
      pos[j + 1] += (Math.sin(time * 0.17 + f * 1.7) * 0.012 - 0.006) * dt;
      pos[j + 2] += Math.cos(time * 0.19 + f * 2.3) * 0.012 * dt;
      if (pos[j + 1] < MIN[1]) pos[j + 1] = MAX[1];
      // walk towards the sun until the window: does the ray leave through the glass or hit the wall?
      const t = (WX - pos[j]) / Math.max(0.05, sun.x);
      const y = pos[j + 1] + sun.y * t;
      const z = pos[j + 2] + sun.z * t;
      const e = Math.min(y - WY[0], WY[1] - y, z - WZ[0], WZ[1] - z);
      const bars = Math.abs(((((z - WZ[0]) / (WZ[1] - WZ[0])) * 7) % 1) - 0.5) < 0.47 ? 1 : 0;
      const lit = Math.min(1, Math.max(0, e / 0.12)) * bars;
      const twinkle = 0.55 + 0.45 * Math.sin(time * 0.9 + f * 5);
      glow[i] += (lit * twinkle * 0.2 - glow[i]) * Math.min(1, dt * 5 + 0.02);
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.getAttribute('aGlow') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
