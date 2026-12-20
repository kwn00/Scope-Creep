/**
 * Static cube capture of the exterior scene.
 *
 * Each face is rendered in tiles through a 4× multisampled half-float target (anti-aliased building
 * edges, HDR sun / lit windows), then copied — with a little dither against quantisation banding —
 * into a compact R11F_G11F_B10F cube map (4 bytes/texel, HDR, filterable). No mipmaps: the cube is
 * only ever sampled by view direction at ~1 texel per screen pixel, so magnification/minification
 * stay near 1:1 whatever the window's distance. No depth buffer on the cube.
 *
 * Fallback (no EXT_color_buffer_float): sRGB8 storage at half scale (`scale` = 2), and the caller
 * keeps the flat background colour (three skips tone mapping for sRGB backgrounds).
 */
import * as THREE from 'three';

export interface CubeSlot {
  rt: THREE.WebGLCubeRenderTarget;
  size: number;
  /** HDR storage (R11G11B10F). */
  hdr: boolean;
  /** Multiplier to apply when sampling (2 for the LDR fallback). */
  scale: number;
  /** What is currently in the cube. */
  key: string;
}

const slots = new WeakMap<THREE.WebGLRenderer, CubeSlot>();

function floatRT(renderer: THREE.WebGLRenderer): boolean {
  try {
    return renderer.extensions.has('EXT_color_buffer_float');
  } catch {
    return false;
  }
}

/** The renderer's exterior cube (reused across levels; re-allocated only when the size changes). */
export function cubeSlot(renderer: THREE.WebGLRenderer, size: number): CubeSlot {
  const cur = slots.get(renderer);
  if (cur && cur.size === size) return cur;
  cur?.rt.dispose();
  const hdr = floatRT(renderer);
  const rt = new THREE.WebGLCubeRenderTarget(size, {
    format: hdr ? THREE.RGBFormat : THREE.RGBAFormat,
    type: hdr ? THREE.UnsignedInt101111Type : THREE.UnsignedByteType,
    colorSpace: hdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  rt.texture.name = 'sc:exteriorCube';
  rt.texture.userData.shared = true;
  const slot: CubeSlot = { rt, size, hdr, scale: hdr ? 1 : 2, key: '' };
  slots.set(renderer, slot);
  return slot;
}

/** Free the renderer's cube (optional: it is otherwise kept for the next level). */
export function releaseCube(renderer: THREE.WebGLRenderer): void {
  const s = slots.get(renderer);
  if (!s) return;
  s.rt.dispose();
  slots.delete(renderer);
}

// ───────────────────────────── copy pass ─────────────────────────────
let copy: { scene: THREE.Scene; cam: THREE.OrthographicCamera; mat: THREE.ShaderMaterial } | null = null;
function copyPass(): NonNullable<typeof copy> {
  if (copy) return copy;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const mat = new THREE.ShaderMaterial({
    name: 'ext:cubeCopy',
    uniforms: { tSrc: { value: null }, uScale: { value: 1 }, uDither: { value: new THREE.Vector3(1 / 64, 1 / 64, 1 / 32) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tSrc;
      uniform float uScale;
      uniform vec3 uDither;
      varying vec2 vUv;
      float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main() {
        vec3 c = max(texture2D(tSrc, vUv).rgb, 0.0) * uScale;
        c *= 1.0 + (h(gl_FragCoord.xy) - 0.5) * uDither;
        gl_FragColor = vec4(c, 1.0);
      }`,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  copy = { scene, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mat };
  return copy;
}

export interface CaptureOptions {
  eye: THREE.Vector3;
  near: number;
  far: number;
  tile: number;
  samples: number;
}

/** Render `scene` around `eye` into the slot's cube (synchronous; restores renderer state). Returns the work done. */
export function captureCube(renderer: THREE.WebGLRenderer, scene: THREE.Scene, slot: CubeSlot, opts: CaptureOptions): { calls: number; triangles: number } {
  const work = { calls: 0, triangles: 0 };
  const size = slot.size;
  const tiles = Math.max(1, Math.round(size / Math.min(opts.tile, size)));
  const tile = Math.floor(size / tiles);
  const samples = Math.min(opts.samples, renderer.capabilities.maxSamples ?? 0);
  const tmp = new THREE.WebGLRenderTarget(tile, tile, {
    type: slot.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
    samples,
    depthBuffer: true,
    generateMipmaps: false,
  });
  const cubeCam = new THREE.CubeCamera(opts.near, opts.far, slot.rt);
  cubeCam.position.copy(opts.eye);
  cubeCam.coordinateSystem = renderer.coordinateSystem;
  cubeCam.updateCoordinateSystem();
  cubeCam.updateMatrixWorld(true);
  const cams = cubeCam.children as THREE.PerspectiveCamera[];
  const cp = copyPass();
  cp.mat.uniforms.tSrc.value = tmp.texture;
  cp.mat.uniforms.uScale.value = 1 / slot.scale;
  cp.mat.uniforms.uDither.value.set(slot.hdr ? 1 / 64 : 1 / 255, slot.hdr ? 1 / 64 : 1 / 255, slot.hdr ? 1 / 32 : 1 / 255);

  const prev = {
    rt: renderer.getRenderTarget(),
    face: renderer.getActiveCubeFace(),
    mip: renderer.getActiveMipmapLevel(),
    autoClear: renderer.autoClear,
    xr: renderer.xr.enabled,
    shadowAuto: renderer.shadowMap.autoUpdate,
    shadowNeeds: renderer.shadowMap.needsUpdate,
    clear: renderer.getClearColor(new THREE.Color()),
    clearAlpha: renderer.getClearAlpha(),
  };
  try {
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = true;
    renderer.setClearColor(0x000000, 1);
    scene.updateMatrixWorld(true);
    for (let face = 0; face < 6; face++) {
      const cam = cams[face];
      for (let ty = 0; ty < tiles; ty++) {
        for (let tx = 0; tx < tiles; tx++) {
          const ox = tx * tile;
          const oy = ty * tile;
          if (tiles > 1) cam.setViewOffset(size, size, ox, oy, tile, tile);
          else cam.clearViewOffset();
          renderer.setRenderTarget(tmp);
          renderer.autoClear = true;
          renderer.render(scene, cam);
          work.calls += renderer.info.render.calls;
          work.triangles += renderer.info.render.triangles;
          // tile (ox, oy) of the y-down image = framebuffer rows [size-oy-tile, size-oy)
          slot.rt.viewport.set(ox, size - oy - tile, tile, tile);
          slot.rt.scissor.set(ox, size - oy - tile, tile, tile);
          slot.rt.scissorTest = true;
          renderer.setRenderTarget(slot.rt, face);
          renderer.autoClear = false;
          renderer.render(cp.scene, cp.cam);
        }
      }
      cam.clearViewOffset();
    }
  } finally {
    slot.rt.viewport.set(0, 0, size, size);
    slot.rt.scissor.set(0, 0, size, size);
    slot.rt.scissorTest = false;
    renderer.setRenderTarget(prev.rt, prev.face, prev.mip);
    renderer.autoClear = prev.autoClear;
    renderer.xr.enabled = prev.xr;
    renderer.shadowMap.autoUpdate = prev.shadowAuto;
    renderer.shadowMap.needsUpdate = prev.shadowNeeds;
    renderer.setClearColor(prev.clear, prev.clearAlpha);
    cp.mat.uniforms.tSrc.value = null;
    tmp.dispose();
  }
  return work;
}
