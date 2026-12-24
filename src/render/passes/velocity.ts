/**
 * Motion vectors of things that move on their own (props, the held prop, doors): their meshes are drawn
 * once more, depth-tested against the scene, writing how far each pixel travelled in uv since the last
 * frame. Everything else is reprojected from depth and the camera matrices, so the buffer is cleared
 * to NO_MOTION and the whole pass is skipped while nothing moves.
 *
 * Sheets of light one looks through (scope barriers) stand still, but the depth buffer knows only what is behind them: their
 * lines would travel with the wall in the background and smear. A mesh with `userData.motion = sheetMotion(…)` draws the
 * motion of the sheet itself where the mask says that the picture belongs to it.
 */
import * as THREE from 'three';

/** Clear value: "static, use camera reprojection". */
export const NO_MOTION = 8;
/** The same, but seen through a sheet of light: whatever the history has here of its lines is out of place. */
export const THROUGH = 6;

const HEAD = /* glsl */ `
        layout(location = 0) out highp vec4 oVel;
        in vec4 vCur;
        in vec4 vPrev;
        void moved() {
          vec2 v = vPrev.w > 0.0 ? (vCur.xy / vCur.w - vPrev.xy / vPrev.w) * 0.5 : vec2(0.0);
          oVel = vec4(clamp(v, vec2(-2.0), vec2(2.0)), 0.0, 1.0);
        }`;

/**
 * Material for the motion of a transparent sheet that does not move itself. `mask`: GLSL that sets `float own`: 1 where the picture
 * belongs to the sheet, 0 where one looks through it, and leaves with `discard` where there is no sheet. It knows vLocal (metres,
 * from the middle of the mesh), vWorld and what `pars` declares.
 */
export function sheetMotion(pars: string, mask: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'sc:sheetMotion',
    glslVersion: THREE.GLSL3,
    uniforms: { ...uniforms, uCurVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() } },
    vertexShader: /* glsl */ `
        uniform mat4 uCurVP;
        uniform mat4 uPrevVP;
        out vec4 vCur;
        out vec4 vPrev;
        out vec3 vLocal;
        out vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vLocal = position;
          vWorld = wp.xyz;
          vCur = uCurVP * wp;
          vPrev = uPrevVP * wp;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
    fragmentShader: /* glsl */ `
        ${HEAD}
        in vec3 vLocal;
        in vec3 vWorld;
        ${pars}
        void main() {
          float own = 0.0;
          ${mask}
          moved();
          // Standing still (a fifth of a pixel at most): nothing is out of place, and the filter needs its patience to keep thin things calm
          if (max(abs(oVel.x), abs(oVel.y)) < 1.0e-4) discard;
          if (own < 0.5) oVel = vec4(${THROUGH.toFixed(1)}, ${THROUGH.toFixed(1)}, 0.0, 1.0);
        }`,
    // the smaller value stays: what is seen through one sheet may belong to another one
    blending: THREE.CustomBlending, blendEquation: THREE.MinEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    depthTest: true, depthWrite: false, side: THREE.FrontSide,
  });
}

export class VelocityPass {
  readonly target: THREE.WebGLRenderTarget;
  /** Did this frame's pass draw anything? */
  active = false;
  private readonly scene = new THREE.Scene();
  private readonly mat: THREE.ShaderMaterial;
  private readonly prev = new WeakMap<THREE.Object3D, THREE.Matrix4>();
  private readonly proxies: THREE.Mesh[] = [];
  private readonly sheets = new WeakMap<THREE.Mesh, THREE.Mesh>();
  private readonly clear = new Float32Array([NO_MOTION, NO_MOTION, 0, 1]);
  private tracked: THREE.Mesh[] = [];

  constructor(depth: THREE.DepthTexture) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType, format: THREE.RGFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      generateMipmaps: false, depthBuffer: true, stencilBuffer: false, depthTexture: depth,
    });
    this.target.texture.name = 'sc:velocity';
    this.scene.matrixWorldAutoUpdate = false;
    this.mat = new THREE.ShaderMaterial({
      name: 'sc:velocity',
      glslVersion: THREE.GLSL3,
      uniforms: { uCurVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uPrevModel: { value: new THREE.Matrix4() } },
      vertexShader: /* glsl */ `
        uniform mat4 uCurVP;
        uniform mat4 uPrevVP;
        uniform mat4 uPrevModel;
        out vec4 vCur;
        out vec4 vPrev;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vCur = uCurVP * wp;
          vPrev = uPrevVP * uPrevModel * vec4(position, 1.0);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `${HEAD}
        void main() { moved(); }`,
      blending: THREE.NoBlending,
      depthTest: true,
      depthWrite: false,
      // the main pass used another vertex shader: pull this one a hair closer
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
      side: THREE.DoubleSide,
    });
  }

  get material(): THREE.ShaderMaterial { return this.mat; }

  setSize(w: number, h: number): void { this.target.setSize(w, h); }

  private collect(o: THREE.Object3D, out: THREE.Mesh[]): void {
    if (!o.visible) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry?.attributes.position) {
      const mat = Array.isArray(m.material) ? m.material[0] : m.material;
      if (mat && mat.visible && !mat.transparent && mat.depthWrite) out.push(m);
    }
    for (const c of o.children) this.collect(c, out);
  }

  /** Call after the scene was drawn (world matrices are current). */
  render(r: THREE.WebGLRenderer, camera: THREE.Camera, dynamic: readonly THREE.Object3D[], sheets: readonly THREE.Mesh[], curVP: THREE.Matrix4, prevVP: THREE.Matrix4, reset: boolean): void {
    this.active = false;
    const list = this.tracked;
    list.length = 0;
    for (const o of dynamic) this.collect(o, list);
    const kids = this.scene.children;
    kids.length = 0;
    let n = 0;
    for (const m of list) {
      const p = this.prev.get(m);
      if (!p) {
        this.prev.set(m, m.matrixWorld.clone());
        continue; // first sight: treat as static
      }
      if (reset || p.equals(m.matrixWorld)) continue;
      let proxy = this.proxies[n];
      if (!proxy) {
        proxy = new THREE.Mesh(m.geometry, this.mat);
        proxy.matrixAutoUpdate = false;
        proxy.matrixWorldAutoUpdate = false;
        const mine = proxy;
        proxy.onBeforeRender = () => {
          (this.mat.uniforms.uPrevModel.value as THREE.Matrix4).copy(mine.userData.prev as THREE.Matrix4);
          this.mat.uniformsNeedUpdate = true;
        };
        proxy.userData.prev = new THREE.Matrix4();
        this.proxies.push(proxy);
      }
      proxy.geometry = m.geometry;
      proxy.matrixWorld.copy(m.matrixWorld);
      (proxy.userData.prev as THREE.Matrix4).copy(p);
      kids.push(proxy);
      n++;
    }
    const moving = n;
    if (!reset && !curVP.equals(prevVP)) {
      for (const m of sheets) {
        const mat = m.userData.motion as THREE.ShaderMaterial;
        let proxy = this.sheets.get(m);
        if (!proxy) {
          proxy = new THREE.Mesh(m.geometry, mat);
          proxy.matrixAutoUpdate = false;
          proxy.matrixWorldAutoUpdate = false;
          this.sheets.set(m, proxy);
        }
        proxy.matrixWorld.copy(m.matrixWorld);
        (mat.uniforms.uCurVP.value as THREE.Matrix4).copy(curVP);
        (mat.uniforms.uPrevVP.value as THREE.Matrix4).copy(prevVP);
        proxy.renderOrder = -1; // whatever moves in front of it comes after
        kids.push(proxy);
        n++;
      }
    }
    if (n > 0) {
      (this.mat.uniforms.uCurVP.value as THREE.Matrix4).copy(curVP);
      (this.mat.uniforms.uPrevVP.value as THREE.Matrix4).copy(prevVP);
      const auto = r.autoClear;
      const shadows = r.shadowMap.autoUpdate;
      r.autoClear = false;
      r.shadowMap.autoUpdate = false;
      r.setRenderTarget(this.target);
      const gl = r.getContext() as WebGL2RenderingContext;
      r.state.buffers.color.setMask(true);
      gl.clearBufferfv(gl.COLOR, 0, this.clear);
      r.render(this.scene, camera);
      r.autoClear = auto;
      r.shadowMap.autoUpdate = shadows;
      this.active = true;
    }
    kids.length = 0;
    // proxies must not keep a disposed level's geometry alive
    for (let i = moving; i < this.proxies.length; i++) this.proxies[i].geometry = EMPTY;
    for (const m of list) this.prev.get(m)?.copy(m.matrixWorld);
    list.length = 0;
  }

  dispose(): void {
    this.target.dispose();
    this.mat.dispose();
  }
}

const EMPTY = new THREE.BufferGeometry();
