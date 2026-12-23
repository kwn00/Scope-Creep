/**
 * Shader programs before they are needed, without holding up the page. Left alone, three builds a program when something
 * is drawn with it for the first time and waits for the driver: two seconds for a level, in one piece.
 *
 *   for (const s of …) yield* compileSteps(…)   the source of every program, one object at a time; the driver starts on them
 *   yield linked(renderer)                       until it is done. Asks where the browser can tell (KHR_parallel_shader_compile), else
 *                                                waits for a fence, which falls after everything that was sent before it
 *   yield* firstUseSteps(renderer)               what three asks about a program when it uses it first: cheap by now, one at a time
 *
 * bufferSteps() does the same for vertex buffers: a hundred megabytes that would all go up with the first shadow map.
 */
import * as THREE from 'three';
import { turn, type Steps } from './slices';

/** What three keeps per program (WebGLProgram.js). */
interface Program {
  isReady(): boolean;
  getUniforms(): unknown;
  getAttributes(): unknown;
}
const programs = (r: THREE.WebGLRenderer): Program[] => [...((r.info.programs ?? []) as unknown as Program[])];

/** A driver that takes longer than this (ms) is not waited for: the first frame does that anyway. */
const PATIENCE = 30000;

export interface Compile {
  /** What will be drawn. */
  root: THREE.Object3D;
  /** The scene it is drawn in: its lights are part of the programs. */
  scene?: THREE.Object3D;
  camera: THREE.Camera;
  /** Programs for a (linear) render target differ from those for the canvas. */
  target: THREE.WebGLRenderTarget | null;
  toneMapping?: THREE.ToneMapping;
}

/** Everything about an object that decides which program its material gets. */
function kindOf(o: THREE.Mesh, m: THREE.Material): string {
  const i = o as unknown as { isInstancedMesh?: boolean; instanceColor?: unknown };
  const attributes = Object.entries(o.geometry?.attributes ?? {}).map(([n, a]) => n + (n === 'color' ? (a as THREE.BufferAttribute).itemSize : '')).sort().join();
  return `${m.uuid}|${i.isInstancedMesh ? 1 : 0}${i.instanceColor ? 1 : 0}${o.receiveShadow ? 1 : 0}|${attributes}`;
}

export function* compileSteps(r: THREE.WebGLRenderer, { root, scene = root, camera, target, toneMapping }: Compile): Steps {
  const list: THREE.Object3D[] = [];
  const seen = new Set<string>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.material) return;
    let fresh = false;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const k = kindOf(mesh, m);
      if (!seen.has(k)) fresh = true;
      seen.add(k);
    }
    if (fresh) list.push(o);
  });
  for (const o of list) {
    // others work between the slices: leave the renderer as it was
    const was = { target: r.getRenderTarget(), face: r.getActiveCubeFace(), mip: r.getActiveMipmapLevel(), tone: r.toneMapping };
    r.setRenderTarget(target);
    if (toneMapping !== undefined) r.toneMapping = toneMapping;
    try {
      r.compile(o, camera, scene as THREE.Scene);
    } finally {
      r.toneMapping = was.tone;
      r.setRenderTarget(was.target, was.face, was.mip);
    }
    yield;
  }
}

/** Resolves when the driver has linked every program there is, and has worked off what was sent before. */
export async function linked(r: THREE.WebGLRenderer): Promise<void> {
  const t0 = performance.now();
  if (r.extensions.has('KHR_parallel_shader_compile')) {
    for (const p of programs(r)) {
      while (!p.isReady()) {
        if (performance.now() - t0 > PATIENCE) return;
        await turn(8);
      }
    }
  }
  // the first question about a program waits for everything in the queue, textures included: let it run dry first
  await gpuDone(r.getContext() as WebGL2RenderingContext, PATIENCE);
}

export function* firstUseSteps(r: THREE.WebGLRenderer): Steps {
  for (const p of programs(r)) {
    p.getUniforms();
    p.getAttributes();
    yield;
  }
}

/**
 * Send the vertex buffers of everything below `root` to the GPU, one mesh at a time. Right after they were made: a driver that still works
 * on textures lets the page wait with every buffer. (three uploads what a geometry holds when it is drawn: three vertices outside of
 * the picture will do. Indices are left out, big meshes get others: chunks.ts.)
 */
export function* bufferSteps(r: THREE.WebGLRenderer, root: THREE.Object3D): Steps {
  const material = new THREE.RawShaderMaterial({
    name: 'sc:buffers', glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false,
    vertexShader: 'void main() { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); }',
    fragmentShader: 'precision mediump float; layout(location = 0) out vec4 c; void main() { c = vec4( 0.0 ); }',
  });
  const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const done = new Set<THREE.BufferAttribute | THREE.InterleavedBufferAttribute>();
  const list: THREE.BufferGeometry[] = [];
  root.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) list.push((o as THREE.Mesh).geometry); });
  try {
    for (const g of list) {
      const attributes = Object.values(g.attributes);
      if (!g.getAttribute('position') || attributes.every((a) => done.has(a))) continue;
      for (const a of attributes) done.add(a);
      const mesh = new THREE.Mesh(g, material);
      mesh.frustumCulled = false;
      scene.children[0] = mesh;
      const was = { target: r.getRenderTarget(), face: r.getActiveCubeFace(), mip: r.getActiveMipmapLevel(), shadow: r.shadowMap.enabled };
      const { index } = g;
      const { start, count } = g.drawRange;
      r.shadowMap.enabled = false;
      // the geometry itself, not a copy: that way three frees the buffers together with it, even when it is never drawn again (chunks.ts)
      g.index = null;
      g.setDrawRange(0, 3);
      try {
        r.setRenderTarget(target);
        r.render(scene, camera);
      } finally {
        g.index = index;
        g.setDrawRange(start, count);
        r.shadowMap.enabled = was.shadow;
        r.setRenderTarget(was.target, was.face, was.mip);
      }
      yield;
    }
  } finally {
    material.dispose();
    target.dispose();
  }
}

/** Resolves when the GPU has done everything asked for so far (after `patience` ms at the latest). The page stays alive meanwhile. */
export async function gpuDone(gl: WebGL2RenderingContext, patience = 5000): Promise<void> {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  const t0 = performance.now();
  for (;;) {
    const waited = performance.now() - t0;
    await turn(waited > 40 ? 4 : 0);
    if (waited > patience || gl.isContextLost() || gl.clientWaitSync(fence, 0, 0) !== gl.TIMEOUT_EXPIRED) break;
  }
  gl.deleteSync(fence);
}
