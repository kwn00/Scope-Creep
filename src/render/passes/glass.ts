/**
 * Reflections on clear glass (high / ultra). Transparent surfaces are not in the G-buffer, so panes get
 * their own small pass after the transparent objects: every glass mesh is drawn once more, each covered
 * pixel marches its mirror ray through the half-res depth and blends what it finds over the pane by the
 * Fresnel term (glass, F0 = 0.04): dst · (1 − F·conf) + hit · F·conf. Where the ray misses, the
 * material's own probe reflection simply stays.
 *
 * Cost: pane pixels only, ≤ 24 depth fetches + 5 colour fetches; no targets of its own.
 */
import * as THREE from 'three';
import { COMMON_GLSL } from '../fullscreen';

const GLASS_FRAG = /* glsl */ `
precision highp float;
precision highp int;
layout(location = 0) out highp vec4 oColor;
in vec3 vPos;
in vec3 vNrm;
uniform highp sampler2D tZ;
uniform sampler2D tColor;
uniform vec2 uP;
uniform vec2 uPj;
uniform vec2 uUvToHalf;
uniform ivec2 uHalfMax;
uniform float uNear;
uniform float uMaxDist;
uniform float uExposure;
uniform float uStrength;
${COMMON_GLSL}
vec2 project(vec3 p) { return (p.xy * uP / -p.z - uPj) * 0.5 + 0.5; }
float zAt(vec2 uv) { return texelFetch(tZ, clamp(ivec2(uv * uUvToHalf), ivec2(0), uHalfMax), 0).r; }

void main() {
  vec3 V = normalize(vPos);
  vec3 N = normalize(vNrm);
  if (dot(N, V) > 0.0) N = -N;
  float c = clamp(dot(N, -V), 0.0, 1.0);
  float F = 0.04 + 0.96 * pow(1.0 - c, 5.0);
  vec3 R = reflect(V, N);
  vec3 O = vPos + N * 0.01;
  float L = uMaxDist;
  if (O.z + R.z * L > -uNear * 2.0) L = (-uNear * 2.0 - O.z) / R.z;
  vec3 E = O + R * L;
  vec2 s0 = project(O), s1 = project(E), d = s1 - s0;
  vec2 lim = vec2(abs(d.x) > 1e-6 ? ((d.x > 0.0 ? 1.0 : 0.0) - s0.x) / d.x : 1e6, abs(d.y) > 1e-6 ? ((d.y > 0.0 ? 1.0 : 0.0) - s0.y) / d.y : 1e6);
  float tMax = min(1.0, min(lim.x, lim.y));
  if (tMax <= 0.0 || L <= 0.0) discard;
  float k0 = 1.0 / -O.z, k1 = 1.0 / -E.z;
  float t = 0.0, tPrev = 0.0, zPrev = -O.z;
  bool hit = false;
  for (int i = 0; i < STEPS; i++) {
    float u = (float(i) + 1.0) / float(STEPS);           // no noise: a mirror shows every speckle of it
    t = tMax * min(1.0, mix(u, u * u, 0.5));
    float zr = 1.0 / mix(k0, k1, t);
    float dz = zr - zAt(s0 + d * t);
    if (dz > 0.0 && dz < 0.15 + 0.012 * zr + abs(zr - zPrev)) { hit = true; break; }
    tPrev = t;
    zPrev = zr;
  }
  if (!hit) discard;
  for (int i = 0; i < 4; i++) {
    float m = 0.5 * (tPrev + t);
    if (1.0 / mix(k0, k1, m) > zAt(s0 + d * m)) t = m; else tPrev = m;
  }
  vec2 uv = s0 + d * t;
  float zr = 1.0 / mix(k0, k1, t);
  float gap = abs(zr - zAt(uv)) / (0.15 + 0.02 * zr);     // passed behind something thin: unsure
  if (gap > 1.0) discard;
  vec2 e = smoothstep(vec2(0.0), vec2(0.1, 0.14), min(uv, 1.0 - uv));
  float conf = e.x * e.y * (1.0 - smoothstep(0.55, 0.95, dot(R, -V))) * (1.0 - gap * gap) * uStrength;
  // The march knows the far end of a long ray only roughly: a thin bright line would come back as a flight of stairs. So the
  // further the ray has gone, the wider it looks along its way (float glass does the same).
  vec2 way = d * t * 0.022;
  vec3 col = textureLod(tColor, uv, 1.3).rgb * 0.3;
  col += (textureLod(tColor, uv - way * 0.5, 1.3).rgb + textureLod(tColor, uv + way * 0.5, 1.3).rgb) * 0.22;
  col += (textureLod(tColor, uv - way, 1.6).rgb + textureLod(tColor, uv + way, 1.6).rgb) * 0.13;
  col *= min(1.0, 14.0 / max(scLum(col) * uExposure, 1e-4));
  if (!(dot(col, vec3(1.0)) < 1.0e5)) discard;
  oColor = vec4(col, 1.0) * (F * conf);
}`;

export interface GlassFrame {
  z: THREE.Texture;
  color: THREE.Texture;
  halfW: number;
  halfH: number;
  fullW: number;
  fullH: number;
  near: number;
  exposure: number;
  strength: number;
  maxDist: number;
}

export class GlassPass {
  private readonly scene = new THREE.Scene();
  private readonly mat: THREE.RawShaderMaterial;
  private readonly proxies: THREE.Mesh[] = [];
  private panes: THREE.Mesh[] = [];

  constructor(steps: number) {
    this.scene.matrixWorldAutoUpdate = false;
    this.mat = new THREE.RawShaderMaterial({
      name: 'sc:glass',
      glslVersion: THREE.GLSL3,
      defines: { STEPS: steps },
      vertexShader: /* glsl */ `
        precision highp float;
        in vec3 position;
        in vec3 normal;
        uniform mat4 modelViewMatrix;
        uniform mat4 projectionMatrix;
        uniform mat3 normalMatrix;
        out vec3 vPos;
        out vec3 vNrm;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vPos = mv.xyz;
          vNrm = normalMatrix * normal;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: GLASS_FRAG,
      uniforms: {
        tZ: { value: null }, tColor: { value: null }, uP: { value: new THREE.Vector2() }, uPj: { value: new THREE.Vector2() },
        uUvToHalf: { value: new THREE.Vector2() }, uHalfMax: { value: new THREE.Vector2() }, uNear: { value: 0.05 }, uMaxDist: { value: 16 },
        uExposure: { value: 1 }, uStrength: { value: 1 },
      },
      transparent: true, depthTest: true, depthWrite: false, side: THREE.FrontSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
  }

  /** Find the panes of the current level (after a load; cheap). Etched glass, like that of pictures, stays with its probe. */
  collect(scene: THREE.Object3D): void {
    this.panes.length = 0;
    scene.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || !m.geometry?.attributes.normal) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (Array.isArray(m.material) || !mat.isMeshStandardMaterial || !mat.transparent || mat.roughness > 0.12 || mat.metalness > 0.5) return;
      if (mat.side === THREE.BackSide) return; // the front of the same thing is there too
      if (mat.blending !== THREE.NormalBlending || mat.alphaMap || mat.name.includes('decal')) return;
      this.panes.push(m);
    });
  }

  get material(): THREE.RawShaderMaterial { return this.mat; }

  get count(): number { return this.panes.length; }

  render(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, target: THREE.WebGLRenderTarget, f: GlassFrame): void {
    const kids = this.scene.children;
    kids.length = 0;
    for (const p of this.panes) {
      if (!p.visible || !p.parent) continue;
      let proxy = this.proxies[kids.length];
      if (!proxy) {
        proxy = new THREE.Mesh(p.geometry, this.mat);
        proxy.matrixAutoUpdate = false;
        proxy.matrixWorldAutoUpdate = false;
        this.proxies.push(proxy);
      }
      proxy.geometry = p.geometry;
      proxy.matrixWorld.copy(p.matrixWorld);
      kids.push(proxy);
    }
    for (let i = kids.length; i < this.proxies.length; i++) this.proxies[i].geometry = EMPTY;
    if (!kids.length) return;
    const u = this.mat.uniforms;
    const e = camera.projectionMatrix.elements;
    u.tZ.value = f.z;
    u.tColor.value = f.color;
    (u.uP.value as THREE.Vector2).set(e[0], e[5]);
    (u.uPj.value as THREE.Vector2).set(e[8], e[9]);
    (u.uUvToHalf.value as THREE.Vector2).set(f.fullW / 2, f.fullH / 2);
    (u.uHalfMax.value as THREE.Vector2).set(f.halfW - 1, f.halfH - 1);
    u.uNear.value = f.near;
    u.uMaxDist.value = f.maxDist;
    u.uExposure.value = f.exposure;
    u.uStrength.value = f.strength;
    const auto = r.autoClear;
    const shadows = r.shadowMap.autoUpdate;
    r.autoClear = false;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(target);
    r.render(this.scene, camera);
    r.autoClear = auto;
    r.shadowMap.autoUpdate = shadows;
    kids.length = 0;
  }

  dispose(): void {
    this.mat.dispose();
    this.panes.length = 0;
    this.proxies.length = 0;
  }
}

const EMPTY = new THREE.BufferGeometry();
