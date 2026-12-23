/**
 * Shadow map of the sun: ONE orthographic map over the whole level. Everything opaque casts, roofs and
 * ceilings included, so sunlight only comes in through real openings, glass and skyWindow panels.
 *
 * The static casters are drawn once per level. Moving ones (props, doors) are drawn on top, only in frames
 * where one of them moved, and only inside the rectangle they touched. Casters are double-sided, so a wall
 * is watertight whichever way its faces point.
 *
 * skyWindow panels are painted backdrops, often mounted on a solid wall: any caster between the sun and such
 * a panel is skipped (a depth pass of the panels comes first), exactly like in the light baker.
 *
 * Next to the depth map there is a quarter-resolution map with the nearest and farthest depth of every 4×4
 * texels: the shader uses it to find blockers and to skip the filter where everything is lit or dark.
 *
 * Works as `light.shadow` for three's own shading and the light shafts too.
 */
import * as THREE from 'three';
import type { Steps } from '../render/slices';
import type { Portal } from './layout';
import { DUMMY, GI, setShadowTaps } from './shader';

interface Caster {
  src: THREE.Mesh;
  proxy: THREE.Mesh;
  /** State in the current map. */
  last: THREE.Matrix4;
  shown: boolean;
  radius: number;
}

export interface SunShadowOptions {
  light: THREE.DirectionalLight;
  toSun: THREE.Vector3;
  /** Tangent of the sun's apparent radius. */
  tanRadius: number;
  bounds: THREE.Box3;
  portals: readonly Portal[];
  /** Largest map edge; small levels use less (15 mm per texel is enough). */
  maxSize: number;
  taps: number;
}

const FINEST_TEXEL = 0.0125;

const depthMaterial = (side: THREE.Side): THREE.MeshBasicMaterial => {
  const m = new THREE.MeshBasicMaterial({ side, fog: false, toneMapped: false });
  m.colorWrite = false;
  m.name = 'sc:sunCaster';
  return m;
};

/**
 * Take the colour attachment off a render target: 16 MB for each 4096² map, and nobody ever reads it. The framebuffer
 * stays complete with its depth texture alone.
 */
function depthOnly(r: THREE.WebGLRenderer, rt: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
  const gl = r.getContext() as WebGL2RenderingContext;
  const prev = r.getRenderTarget();
  r.setRenderTarget(rt); // three allocates everything and selects its draw buffer once
  const held = (r.properties.get(rt.texture) as { __webglTexture?: WebGLTexture }).__webglTexture ?? null;
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
  gl.drawBuffers([gl.NONE]);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE || gl.isContextLost()) gl.deleteTexture(held);
  else {
    // a driver that insists on it
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, held, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  }
  r.setRenderTarget(prev);
  return rt;
}

export class SunShadow {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly light: THREE.DirectionalLight;
  private readonly cam = new THREE.OrthographicCamera();
  private readonly staticScene = new THREE.Scene();
  private readonly dynamicScene = new THREE.Scene();
  private readonly fixed: THREE.RenderTarget;
  private readonly live: THREE.RenderTarget;
  private readonly tiles: THREE.WebGLRenderTarget;
  private readonly tilePass: { scene: THREE.Scene; cam: THREE.OrthographicCamera; mat: THREE.ShaderMaterial; geo: THREE.BufferGeometry };
  private readonly solid: THREE.Material;
  /** Leaves out what stands between the sun and a backdrop panel. */
  private readonly peel: THREE.ShaderMaterial;
  private casters: Caster[] = [];
  private readonly size: number;
  private readonly opts: SunShadowOptions;
  private staticDirty = true;
  readonly stats = { size: 0, texel: 0, staticMs: 0, updates: 0 };

  constructor(renderer: THREE.WebGLRenderer, o: SunShadowOptions) {
    this.renderer = renderer;
    this.light = o.light;
    this.opts = o;
    this.staticScene.matrixWorldAutoUpdate = false;
    this.dynamicScene.matrixWorldAutoUpdate = false;

    // light space: right × up spans the map, toSun points at the light
    const z = o.toSun.clone().normalize();
    const right = new THREE.Vector3().crossVectors(Math.abs(z.y) < 0.99 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0), z).normalize();
    const up = new THREE.Vector3().crossVectors(z, right).normalize();
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity);
    const hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    const c = new THREE.Vector3();
    const box = o.bounds;
    for (let i = 0; i < 8; i++) {
      c.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      c.set(c.dot(right), c.dot(up), c.dot(z));
      lo.min(c);
      hi.max(c);
    }
    lo.addScalar(-0.3);
    hi.addScalar(0.3);
    const W = hi.x - lo.x;
    const H = hi.y - lo.y;
    const D = hi.z - lo.z;
    this.size = Math.min(o.maxSize, THREE.MathUtils.clamp(Math.ceil(Math.max(W, H) / FINEST_TEXEL / 512) * 512, 1024, 4096));
    const cam = this.cam;
    cam.left = -W / 2;
    cam.right = W / 2;
    cam.top = H / 2;
    cam.bottom = -H / 2;
    cam.near = 0;
    cam.far = D;
    cam.position.copy(right).multiplyScalar((lo.x + hi.x) / 2).addScaledVector(up, (lo.y + hi.y) / 2).addScaledVector(z, hi.z);
    cam.up.copy(up);
    cam.matrixAutoUpdate = false;
    cam.matrix.makeBasis(right, up, z).setPosition(cam.position);
    cam.matrixWorld.copy(cam.matrix);
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    cam.updateProjectionMatrix();

    const target = (name: string, compare: boolean): THREE.RenderTarget => {
      const depth = new THREE.DepthTexture(this.size, this.size, THREE.UnsignedShortType);
      depth.name = name;
      if (compare) {
        depth.compareFunction = THREE.LessEqualCompare;
        depth.minFilter = depth.magFilter = THREE.LinearFilter;
      }
      const rt = new THREE.WebGLRenderTarget(this.size, this.size, {
        // three always wants a colour attachment: one byte is the smallest, and it is taken off again (depthOnly)
        format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false,
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depth, stencilBuffer: false,
      });
      rt.texture.name = `${name}:unused`;
      return rt;
    };
    this.fixed = depthOnly(renderer, target('sc:sunStatic', true) as THREE.WebGLRenderTarget);
    this.live = depthOnly(renderer, target('sc:sunDepth', true) as THREE.WebGLRenderTarget);
    const t = this.size / 4;
    this.tiles = new THREE.WebGLRenderTarget(t, t, {
      depthBuffer: false, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    this.tiles.texture.name = 'sc:sunTiles';

    this.solid = depthMaterial(THREE.DoubleSide);
    this.peel = new THREE.ShaderMaterial({
      name: 'sc:sunCasterPeel',
      glslVersion: THREE.GLSL3,
      uniforms: { tPortal: { value: null }, uSlack: { value: 0 } },
      vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
      fragmentShader: `precision highp sampler2D; uniform sampler2D tPortal; uniform float uSlack;
        layout(location = 0) out highp vec4 pc_fragColor;
        void main() { if ( gl_FragCoord.z < texelFetch( tPortal, ivec2( gl_FragCoord.xy ), 0 ).r + uSlack ) discard; pc_fragColor = vec4( 1.0 ); }`,
      side: THREE.DoubleSide,
    });
    this.peel.colorWrite = false;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mat = new THREE.ShaderMaterial({
      name: 'sc:sunTiles',
      glslVersion: THREE.GLSL3,
      uniforms: { tDepth: { value: null } },
      vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: /* glsl */ `
        precision highp sampler2D;
        uniform sampler2D tDepth;
        layout(location = 0) out highp vec4 pc_fragColor;
        vec2 pack( float v ) { float h = floor( v / 256.0 ); return vec2( h, v - h * 256.0 ) / 255.0; }
        void main() {
          ivec2 b = ivec2( gl_FragCoord.xy ) * 4;
          float lo = 1.0, hi = 0.0;
          for ( int y = 0; y < 4; y ++ ) for ( int x = 0; x < 4; x ++ ) {
            float d = texelFetch( tDepth, b + ivec2( x, y ), 0 ).r;
            lo = min( lo, d );
            hi = max( hi, d );
          }
          pc_fragColor = vec4( pack( floor( lo * 65535.0 ) ), pack( ceil( hi * 65535.0 ) ) );
        }`,
      depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    const ts = new THREE.Scene();
    ts.matrixWorldAutoUpdate = false;
    ts.add(mesh);
    this.tilePass = { scene: ts, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mat, geo };

    // publish
    const M = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    const sh = this.light.shadow;
    sh.autoUpdate = false;
    sh.needsUpdate = false;
    sh.map = this.live as THREE.WebGLRenderTarget;
    sh.mapSize.set(this.size, this.size);
    sh.matrix.copy(M);
    const texel = Math.max(W, H) / this.size;
    sh.bias = -0.012 / D;
    sh.normalBias = texel * 1.6;
    sh.radius = 2;
    sh.intensity = 1;
    this.light.castShadow = true;
    GI.scSunTiles.value = this.tiles.texture;
    GI.scSunMatrix.value.copy(M);
    GI.scSunDir.value.copy(z);
    GI.scSunRight.value.copy(right);
    GI.scSunUp.value.copy(up);
    GI.scSunSize.value.set(W, H, D, o.tanRadius);
    GI.scSunMap.value.set(this.size, texel, o.taps, 0);
    setShadowTaps(o.taps);
    this.stats.size = this.size;
    this.stats.texel = texel;
  }

  /** `statics` never move; `dynamics` are checked every frame. */
  setCasters(statics: readonly THREE.Mesh[], dynamics: readonly THREE.Mesh[]): void {
    this.staticScene.clear();
    this.dynamicScene.clear();
    for (const m of statics) this.staticScene.add(this.proxyOf(m));
    this.casters = dynamics.map((src) => {
      const proxy = this.proxyOf(src);
      this.dynamicScene.add(proxy);
      if (!src.geometry.boundingSphere) src.geometry.computeBoundingSphere();
      return { src, proxy, last: new THREE.Matrix4().makeScale(0, 0, 0), shown: false, radius: 0 };
    });
    this.staticDirty = true;
  }

  private proxyOf(src: THREE.Mesh): THREE.Mesh {
    // perforated sheet and chair mesh cast as solid: their holes are smaller than a texel of the map
    const proxy = new THREE.Mesh((src.userData.scCaster as THREE.BufferGeometry | undefined) ?? src.geometry, this.solid);
    proxy.matrixAutoUpdate = false;
    proxy.matrixWorldAutoUpdate = false;
    proxy.matrixWorld.copy(src.matrixWorld);
    return proxy;
  }

  /** Something to draw with each of the map's programs, for building them ahead (render/warm.ts). */
  warmScene(): THREE.Scene {
    const scene = new THREE.Scene();
    const { geo, mat } = this.tilePass;
    const solid = geo.clone().setAttribute('normal', geo.getAttribute('position')); // another program for three
    scene.add(new THREE.Mesh(geo, mat), new THREE.Mesh(geo, this.solid), new THREE.Mesh(solid, this.solid));
    if (this.opts.portals.length) scene.add(new THREE.Mesh(geo, this.peel), new THREE.Mesh(solid, this.peel));
    return scene;
  }

  /**
   * Send the still casters' buffers to the GPU one by one, by drawing a triangle of each into a single texel (nothing is written). Else the first
   * update() sends all of them in one go: a hundred megabytes in a big level.
   */
  *uploads(): Steps {
    const r = this.renderer;
    const one = new THREE.Scene();
    one.matrixWorldAutoUpdate = false;
    for (const proxy of this.staticScene.children) {
      const prev = { target: r.getRenderTarget(), face: r.getActiveCubeFace(), mip: r.getActiveMipmapLevel(), autoClear: r.autoClear, shadow: r.shadowMap.enabled };
      r.shadowMap.enabled = false;
      r.autoClear = false;
      this.tiles.scissor.set(0, 0, 1, 1);
      this.tiles.scissorTest = true;
      one.children[0] = proxy; // borrowed
      const g = (proxy as THREE.Mesh).geometry;
      const { start, count } = g.drawRange;
      g.setDrawRange(start, 3);
      try {
        r.setRenderTarget(this.tiles);
        r.render(one, this.cam);
      } finally {
        g.setDrawRange(start, count);
        r.autoClear = prev.autoClear;
        r.shadowMap.enabled = prev.shadow;
        r.setRenderTarget(prev.target, prev.face, prev.mip);
      }
      yield;
    }
  }

  private readonly rect = new THREE.Box2();
  private readonly v = new THREE.Vector3();

  private touch(matrix: THREE.Matrix4, sphere: THREE.Sphere): void {
    const p = this.v.copy(sphere.center).applyMatrix4(matrix);
    const r = sphere.radius * matrix.getMaxScaleOnAxis();
    p.applyMatrix4(GI.scSunMatrix.value);
    const { x: W, y: H } = GI.scSunSize.value;
    this.rect.min.x = Math.min(this.rect.min.x, p.x - r / W);
    this.rect.min.y = Math.min(this.rect.min.y, p.y - r / H);
    this.rect.max.x = Math.max(this.rect.max.x, p.x + r / W);
    this.rect.max.y = Math.max(this.rect.max.y, p.y + r / H);
  }

  /** Call before rendering a frame, with world matrices up to date. True when the map changed. */
  update(): boolean {
    if (!this.light.visible) return false;
    const r = this.renderer;
    const all = this.staticDirty;
    this.rect.makeEmpty();
    let moved = 0;
    for (const c of this.casters) {
      let shown = true;
      for (let o: THREE.Object3D | null = c.src; o; o = o.parent) if (!o.visible) { shown = false; break; }
      const a = c.last.elements;
      const b = c.src.matrixWorld.elements;
      let same = shown === c.shown;
      if (same && shown) for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 2e-5) { same = false; break; }
      if (same) continue;
      moved++;
      const s = c.src.geometry.boundingSphere!;
      if (c.shown) this.touch(c.last, s);
      if (shown) this.touch(c.src.matrixWorld, s);
      c.last.copy(c.src.matrixWorld);
      c.proxy.matrixWorld.copy(c.src.matrixWorld);
      c.proxy.visible = shown;
      c.shown = shown;
    }
    if (!all && !moved) return false;

    const prev = {
      target: r.getRenderTarget(), face: r.getActiveCubeFace(), mip: r.getActiveMipmapLevel(),
      autoClear: r.autoClear, shadow: r.shadowMap.enabled, color: r.getClearColor(new THREE.Color()), alpha: r.getClearAlpha(),
    };
    r.shadowMap.enabled = false;
    r.autoClear = false;
    try {
      if (all) this.drawStatic();
      const n = this.size;
      const region = new THREE.Box2(new THREE.Vector2(0, 0), new THREE.Vector2(n, n));
      if (!all) {
        // whole 4×4 tiles
        region.min.set(Math.max(0, Math.floor(this.rect.min.x * n / 4 - 1) * 4), Math.max(0, Math.floor(this.rect.min.y * n / 4 - 1) * 4));
        region.max.set(Math.min(n, Math.ceil(this.rect.max.x * n / 4 + 1) * 4), Math.min(n, Math.ceil(this.rect.max.y * n / 4 + 1) * 4));
      }
      const w = region.max.x - region.min.x;
      const h = region.max.y - region.min.y;
      if (w > 0 && h > 0) {
        r.copyTextureToTexture(this.fixed.depthTexture!, this.live.depthTexture!, region, region.min);
        const live = this.live as THREE.WebGLRenderTarget;
        live.scissor.set(region.min.x, region.min.y, w, h);
        live.scissorTest = true;
        r.setRenderTarget(live);
        r.render(this.dynamicScene, this.cam);
        this.tiles.scissor.set(region.min.x / 4, region.min.y / 4, w / 4, h / 4);
        this.tiles.scissorTest = true;
        this.drawTiles();
      }
    } finally {
      r.autoClear = prev.autoClear;
      r.shadowMap.enabled = prev.shadow;
      r.setClearColor(prev.color, prev.alpha);
      r.setRenderTarget(prev.target, prev.face, prev.mip);
    }
    this.staticDirty = false;
    this.stats.updates++;
    return true;
  }

  private drawStatic(): void {
    const r = this.renderer;
    const t0 = performance.now();
    const fixed = this.fixed as THREE.WebGLRenderTarget;
    // 1. how deep into the picture the backdrop panels reach
    const open = this.opts.portals.filter((p) => -(p.inward[0] * GI.scSunDir.value.x + p.inward[1] * GI.scSunDir.value.y + p.inward[2] * GI.scSunDir.value.z) > 1e-3);
    let portalRt: THREE.WebGLRenderTarget | null = null;
    let peel: THREE.ShaderMaterial | null = null;
    const gl = r.getContext() as WebGL2RenderingContext;
    if (open.length) {
      const depth = new THREE.DepthTexture(this.size, this.size, THREE.UnsignedShortType);
      portalRt = new THREE.WebGLRenderTarget(this.size, this.size, { format: THREE.RedFormat, generateMipmaps: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture: depth });
      const s = new THREE.Scene();
      const m = depthMaterial(THREE.DoubleSide);
      m.depthFunc = THREE.GreaterDepth;
      const geos: THREE.BufferGeometry[] = [];
      for (const p of open) {
        const g = new THREE.BoxGeometry(p.max[0] - p.min[0], p.max[1] - p.min[1], p.max[2] - p.min[2]);
        geos.push(g);
        const b = new THREE.Mesh(g, m);
        b.position.set((p.max[0] + p.min[0]) / 2, (p.max[1] + p.min[1]) / 2, (p.max[2] + p.min[2]) / 2);
        s.add(b);
      }
      r.setRenderTarget(portalRt);
      gl.clearDepth(0);
      r.state.buffers.depth.setMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.clearDepth(1);
      r.render(s, this.cam);
      for (const g of geos) g.dispose();
      m.dispose();
      peel = this.peel;
      peel.uniforms.tPortal.value = depth;
      peel.uniforms.uSlack.value = 0.006 / GI.scSunSize.value.z;
    }
    // 2. everything that does not move
    fixed.scissorTest = false;
    r.setRenderTarget(fixed);
    r.setClearColor(0xffffff, 1);
    r.clear(true, true, false);
    if (peel) this.staticScene.overrideMaterial = peel;
    r.render(this.staticScene, this.cam);
    this.staticScene.overrideMaterial = null;
    if (peel) peel.uniforms.tPortal.value = null;
    portalRt?.depthTexture?.dispose();
    portalRt?.dispose();
    this.stats.staticMs = Math.round(performance.now() - t0);
  }

  private drawTiles(): void {
    const r = this.renderer;
    const gl = r.getContext() as WebGL2RenderingContext;
    const depth = this.live.depthTexture!;
    // the map is a comparison texture: switch that off while its values are read
    const tex = (r.properties.get(depth) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!tex) return;
    const mode = (compare: number, filter: number): void => {
      r.state.activeTexture(gl.TEXTURE0);
      r.state.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, compare);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    };
    mode(gl.NONE, gl.NEAREST);
    this.tilePass.mat.uniforms.tDepth.value = depth;
    r.setRenderTarget(this.tiles);
    r.render(this.tilePass.scene, this.tilePass.cam);
    mode(gl.COMPARE_REF_TO_TEXTURE, gl.LINEAR);
  }

  dispose(): void {
    const sh = this.light.shadow;
    if (sh.map === (this.live as unknown)) sh.map = null;
    for (const rt of [this.fixed, this.live] as THREE.WebGLRenderTarget[]) {
      rt.depthTexture?.dispose();
      rt.dispose();
    }
    this.tiles.dispose();
    this.solid.dispose();
    this.peel.dispose();
    this.tilePass.mat.dispose();
    this.tilePass.geo.dispose();
    this.staticScene.clear();
    this.dynamicScene.clear();
    this.casters = [];
    if (GI.scSunTiles.value === this.tiles.texture) GI.scSunTiles.value = DUMMY.tiles;
  }
}
