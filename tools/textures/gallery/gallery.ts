/**
 * In-engine material gallery (development only, served by scripts/gfx/textures.mjs --gallery): the KTX2 sets
 * through the game's own materials. `window.gallery.shot({ mat, view, q })` renders one frame.
 *
 * Materials: a MaterialName, or `slot:<name>` for a decor slot (tinted like typical furniture).
 *
 * `window.gallery.finish({ finish, q })` renders one architectural finish three times side by side (0.4 m, 3 m,
 * 12 m): a wall and a floor in a room with sun raking in through a window from the left and a warm lamp.
 * Finish: `brick`, `zellige@#2f7d6b`, `oakPlank^90`, `terrazzo*1.5`.
 *
 * Views: sphere (ball + plank under a key light) · near (0.5 m) · room (4 × 4 m, standing) · graze (low light
 * along the surface) · far (24 × 24 m from eye height: is there a visible period?)
 */
import * as THREE from 'three';
import { initLoaders, loadManifest } from '../../../src/assets';
import { slotMaterial, slotTextureSets, type DecorSlot } from '../../../src/art/decor/materials';
import { applyBoxUVs, finishMaterial, finishTextureSets, getMaterial, levelTextureSets, setMaterialQuality } from '../../../src/art/materials';
import { requestSet } from '../../../src/art/pbr/library';
import type { Finish, FinishName, MaterialName, Quality } from '../../../src/types';

const W = 960, H = 720;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1.5);
renderer.setSize(W, H);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);
initLoaders(renderer);

/** Neutral studio: a bright ceiling softbox, a window on one side, dim grey walls. */
function studio(): THREE.Texture {
  const s = new THREE.Scene();
  const add = (w: number, h: number, d: number, p: [number, number, number], c: number, k: number): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...p);
    s.add(m);
  };
  add(12, 6, 12, [0, 1, 0], 0xb8b4ac, 0.5);
  add(2.4, 0.05, 1.2, [-2, 3.9, -1], 0xfff4e4, 9);
  add(2.4, 0.05, 1.2, [2, 3.9, 2], 0xfff4e4, 9);
  add(0.05, 2.6, 4, [-5.9, 1.2, 0], 0xcfe2ff, 5);
  add(12, 0.05, 12, [0, -1.95, 0], 0x8a8178, 0.4);
  const g = new THREE.PMREMGenerator(renderer);
  return g.fromScene(s, 0.02).texture;
}
const env = studio();

const TINT: Record<string, string> = {
  paint: '#d8d4cb', plastic: '#3a3f45', rubber: '#26282b', gloss: '#e9e5dc', fabric: '#5f8f8a', boucle: '#e4dccd', velvet: '#2f5a62', felt: '#8d958f',
  leather: '#7a4a2c', metal: '#c8cacd', steel: '#b4b8bc', brass: '#d8a95c', perf: '#c9ccd0', louver: '#dcd8cf', mesh: '#3a3d42', leaf: '#4f8a3a', paper: '#eeeae0', chrome: '#e8eaec',
  clear: '#dfeeee', frost: '#e8f0f0',
};

/** Surfaces as they look with baked light: ceilings and blueprints do not glow by themselves. */
function material(name: string): THREE.Material {
  if (name.startsWith('slot:')) return slotMaterial(name.slice(5) as DecorSlot);
  const m = getMaterial(name as MaterialName);
  if (name !== 'ceiling' && name !== 'blueprint') return m;
  const c = m.clone() as THREE.MeshPhysicalMaterial;
  c.emissiveIntensity = 0;
  return c;
}

function box(w: number, h: number, d: number, name: string): THREE.Mesh {
  const g = new THREE.BoxGeometry(w, h, d);
  applyBoxUVs(g, [w, h, d], 1, [0, 0, 0]);
  return finish(g, name);
}
function finish(g: THREE.BufferGeometry, name: string): THREE.Mesh {
  const c = new THREE.Color(name.startsWith('slot:') ? TINT[name.slice(5)] ?? '#ffffff' : '#ffffff');
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  const m = new THREE.Mesh(g, material(name));
  m.castShadow = m.receiveShadow = true;
  return m;
}
function ball(r: number, name: string): THREE.Mesh {
  const g = new THREE.SphereGeometry(r, 96, 64);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * r, uv.getY(i) * Math.PI * r);
  return finish(g, name);
}

const VERTICAL = new Set(['wall', 'wallAccent', 'whiteboard', 'cork', 'slot:cork', 'blueprint', 'slot:louver', 'slot:felt']);

async function shot(o: { mat: string; view: string; q?: Quality }): Promise<number> {
  await loadManifest();
  setMaterialQuality(o.q ?? 'high');
  const sets = o.mat.startsWith('slot:') ? slotTextureSets([o.mat.slice(5)]) : levelTextureSets({ solids: [{ pos: [0, 0, 0], size: [1, 1, 1], material: o.mat as MaterialName }] });
  await Promise.all([...sets, 'plastic' as const].map(requestSet));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#8f8d89');
  scene.environment = env;
  scene.environmentIntensity = 0.75;
  const key = new THREE.DirectionalLight('#fff1de', 2.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.1, far: 30 });
  key.shadow.radius = 3;
  scene.add(key, key.target);
  const cam = new THREE.PerspectiveCamera(50, W / H, 0.02, 200);
  const up = VERTICAL.has(o.mat);
  const down = o.mat === 'ceiling' || o.mat === 'lightPanel';
  const surface = (w: number, d: number): void => {
    if (down) {
      const m = box(w, 0.1, d, o.mat);
      m.position.y = 0.05;
      scene.add(m);
    } else if (up) {
      const m = box(w, d, 0.1, o.mat);
      m.position.set(0, d / 2, -0.05);
      scene.add(m);
    } else {
      const m = box(w, 0.1, d, o.mat);
      m.position.y = -0.05;
      scene.add(m);
    }
  };
  switch (o.view) {
    case 'sphere': {
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.MeshStandardMaterial({ color: '#77746e', roughness: 0.9 }));
      ground.rotation.x = -Math.PI / 2;
      ground.receiveShadow = true;
      const b = ball(0.25, o.mat);
      b.position.set(-0.3, 0.25, 0);
      const p = box(0.6, 0.36, 0.04, o.mat);
      p.position.set(0.35, 0.19, -0.05);
      p.rotation.set(-0.25, -0.3, 0);
      scene.add(ground, b, p);
      key.position.set(-1.5, 2.2, 1.6);
      cam.position.set(0, 0.45, 1.25);
      cam.lookAt(0.02, 0.2, 0);
      cam.fov = 45;
      break;
    }
    case 'near':
      surface(4, 4);
      key.position.set(-2.2, down ? -1.6 : 1.8, up ? 2.0 : 1.2);
      if (up) { cam.position.set(0.12, 1.5, 0.5); cam.lookAt(0, 1.42, 0); }
      else if (down) { cam.position.set(0.1, -0.5, 0.3); cam.lookAt(0.05, 0, 0); }
      else { cam.position.set(0.1, 0.5, 0.32); cam.lookAt(0, 0, 0); }
      break;
    case 'graze':
      surface(4, 4);
      if (up) { key.position.set(-3, 1.6, 0.35); cam.position.set(0.7, 1.5, 1.3); cam.lookAt(-0.2, 1.4, 0); }
      else if (down) { key.position.set(-3, -0.35, 0.3); cam.position.set(0.7, -1.1, 1.2); cam.lookAt(-0.1, 0, 0); }
      else { key.position.set(-3, 0.38, 0.3); cam.position.set(0.7, 0.9, 1.3); cam.lookAt(-0.1, 0, 0); }
      break;
    case 'room':
      surface(8, 8);
      key.position.set(-2.4, down ? -3 : 3, 2);
      if (up) { cam.position.set(1.2, 1.65, 3); cam.lookAt(-0.6, 1.5, 0); }
      else if (down) { cam.position.set(1.0, -1.2, 3); cam.lookAt(-0.3, 0, -0.6); }
      else { cam.position.set(1.0, 1.65, 2.6); cam.lookAt(-0.2, 0, -0.6); }
      break;
    default:
      surface(30, 30);
      key.position.set(-2.4, down ? -3 : 3, 2);
      key.castShadow = false;
      if (up) { cam.position.set(4, 6, 12); cam.lookAt(-1, 5, 0); }
      else if (down) { cam.position.set(1.0, -1.4, 12); cam.lookAt(-0.3, -0.4, 0); }
      else { cam.position.set(1.0, 1.65, 14); cam.lookAt(-0.3, 0, 4); }
  }
  cam.updateProjectionMatrix();
  scene.updateMatrixWorld(true);
  renderer.render(scene, cam);
  await new Promise((r) => setTimeout(r, 0));
  renderer.render(scene, cam);
  const samplers = maxSamplers();
  scene.traverse((x) => (x as THREE.Mesh).geometry?.dispose());
  key.dispose();
  return samplers;
}

// ───────────────────────────── finishes ─────────────────────────────

const FLOORS = new Set<string>(['oakPlank', 'herringbone', 'terrazzo', 'limestone', 'checker', 'quarry', 'epoxy', 'polishedConcrete', 'carpetPatch', 'carpetPlush', 'raisedFloor', 'grating']);
const CEILINGS = new Set<string>(['acousticTile', 'smoothCeiling', 'openCell', 'paintedConcrete']);

/** What the room mirrors: window on the left, warm lamp, dark far end. */
function roomEnv(): THREE.Texture {
  const s = new THREE.Scene();
  const add = (w: number, h: number, d: number, p: [number, number, number], c: string, k: number): void => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...p);
    s.add(m);
  };
  add(9, 4, 9, [1.5, 0.4, 1.5], '#8d8578', 0.30);
  add(9, 0.05, 9, [1.5, -1.58, 1.5], '#6e5c48', 0.25);
  add(9, 0.05, 9, [1.5, 2.38, 1.5], '#cfc8bb', 0.42);
  for (const z of [0.2, 1.7, 3.2]) for (const y of [-0.2, 1.05]) add(0.05, 1.15, 1.3, [-2.95, y, z], '#dcebff', 7);
  add(0.3, 0.3, 0.3, [1.9, 0.9, -1.2], '#ffb469', 26);
  add(2.6, 1.6, 0.05, [2.6, 0.2, 5.9], '#3a3631', 0.3);
  const g = new THREE.PMREMGenerator(renderer);
  return g.fromScene(s, 0.012).texture;
}
let room: THREE.Texture | null = null;

function parseFinish(t: string): Exclude<Finish, FinishName> {
  const m = /^(\w+)(?:@(#[0-9a-f]{3,8}))?(?:\*([\d.]+))?(\^90)?$/i.exec(t);
  if (!m) throw new Error(`finish ${t}`);
  return { name: m[1] as FinishName, ...(m[2] ? { tint: m[2] } : {}), ...(m[3] ? { scale: Number(m[3]) } : {}), ...(m[4] ? { turn: 90 as const } : {}) };
}

async function finishShot(o: { finish: string; q?: Quality; views?: Array<'near' | 'mid' | 'far'> }): Promise<number> {
  await loadManifest();
  setMaterialQuality(o.q ?? 'high');
  const f = parseFinish(o.finish);
  const kind = FLOORS.has(f.name) ? 'floor' : CEILINGS.has(f.name) ? 'ceiling' : 'wall';
  const other = kind === 'floor' ? 'plaster' : 'polishedConcrete';
  await Promise.all([...finishTextureSets(f), ...finishTextureSets(other), 'rubber' as const].map(requestSet));
  room ??= roomEnv();
  const plane = (w: number, h: number, d: number, p: [number, number, number], m: THREE.Material): THREE.Mesh => {
    const g = new THREE.BoxGeometry(w, h, d);
    applyBoxUVs(g, [w, h, d], 1, p);
    const x = new THREE.Mesh(g, m);
    x.position.set(...p);
    x.castShadow = x.receiveShadow = true;
    return x;
  };
  const views = o.views ?? ['near', 'mid', 'far'];
  renderer.setSize(720 * views.length, 620);
  renderer.setScissorTest(true);
  const subject = finishMaterial(f);
  const rest = finishMaterial(kind === 'floor' ? { name: 'plaster', tint: '#d9d2c4' } : 'polishedConcrete');
  for (const [i, view] of views.entries()) {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#2b2926');
    scene.environment = room;
    scene.environmentIntensity = 0.9;
    const far = view === 'far';
    const [W2, H2, D2] = far ? [30, 6, 30] : [8, 4, 8];
    scene.add(plane(W2, H2, 0.2, [0, H2 / 2, -0.1], kind === 'wall' ? subject : rest));
    scene.add(plane(W2, 0.2, D2, [0, -0.1, D2 / 2], kind === 'floor' ? subject : rest));
    if (kind === 'ceiling') scene.add(plane(W2, 0.2, D2, [0, 3.1, D2 / 2], subject));
    // the window: sun in tall bars from the left
    const sun = new THREE.DirectionalLight('#ffe6c4', 5.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const R = far ? 17 : 5;
    Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.1, far: 60 });
    sun.shadow.radius = 2;
    sun.shadow.bias = -0.0004;
    sun.position.set(-7.2, 3.1, 2.3);
    if (kind === 'ceiling') sun.position.set(-7.2, -1.2, 2.3).add(new THREE.Vector3(0, 0, 0));
    scene.add(sun, sun.target);
    const block = new THREE.MeshBasicMaterial({ color: '#000000', side: THREE.DoubleSide });
    if (kind !== 'ceiling') {
      for (let k = -8; k < 16; k++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 12, far ? 1.2 : 0.5), block);
        b.position.set(-W2 / 2 - 0.3, 3, k * (far ? 2.8 : 1.35) + 1.0);
        b.castShadow = true;
        scene.add(b);
      }
    }
    const lamp = new THREE.PointLight('#ffb066', kind === 'ceiling' ? 9 : 5, 0, 2);
    lamp.position.set(1.5, kind === 'ceiling' ? 2.1 : 1.9, kind === 'floor' ? 1.2 : 0.4);
    scene.add(lamp);
    if (far) for (const x of [-9, -3.5, 7]) {
      const l = lamp.clone();
      l.position.x = x;
      scene.add(l);
    }
    const cam = new THREE.PerspectiveCamera(view === 'near' ? 52 : 58, 720 / 620, 0.02, 200);
    if (kind === 'wall') {
      if (view === 'near') { cam.position.set(0.62, 1.52, 0.33); cam.lookAt(0.42, 1.47, 0); }
      else if (view === 'mid') { cam.position.set(1.9, 1.65, 3.0); cam.lookAt(-0.1, 1.55, 0); }
      else { cam.position.set(9, 1.7, 8.5); cam.lookAt(-1.5, 2.2, 0); }
    } else if (kind === 'floor') {
      if (view === 'near') { cam.position.set(0.5, 0.42, 1.85); cam.lookAt(0.3, 0, 1.52); }
      else if (view === 'mid') { cam.position.set(1.6, 1.65, 4.6); cam.lookAt(-0.3, 0.1, 1.2); }
      else { cam.position.set(4, 1.7, 15); cam.lookAt(-0.6, 0.4, 1); }
    } else if (view === 'near') { cam.position.set(0.8, 2.55, 1.7); cam.lookAt(0.55, 3, 1.3); }
    else if (view === 'mid') { cam.position.set(1.6, 1.4, 4.8); cam.lookAt(0, 2.95, 1.4); }
    else { cam.position.set(4, 1.5, 15); cam.lookAt(-0.6, 2.75, 1); }
    renderer.setViewport(i * 720, 0, 720, 620);
    renderer.setScissor(i * 720, 0, 720, 620);
    scene.updateMatrixWorld(true);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, cam);
    await new Promise((r) => setTimeout(r, 0));
    renderer.render(scene, cam);
    scene.traverse((x) => (x as THREE.Mesh).geometry?.dispose());
    sun.dispose();
  }
  renderer.setScissorTest(false);
  return maxSamplers();
}

function maxSamplers(): number {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  let max = 0;
  for (const p of renderer.info.programs ?? []) {
    let n = 0;
    const count = (gl.getProgramParameter(p.program as WebGLProgram, gl.ACTIVE_UNIFORMS) as number) || 0;
    for (let i = 0; i < count; i++) {
      const u = gl.getActiveUniform(p.program as WebGLProgram, i);
      if (u && [gl.SAMPLER_2D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_3D].includes(u.type as never)) n += u.size;
    }
    max = Math.max(max, n);
  }
  return max;
}

(window as unknown as { gallery: unknown }).gallery = { shot, finish: finishShot, info: () => ({ programs: renderer.info.programs?.length ?? 0, textures: renderer.info.memory.textures }) };
