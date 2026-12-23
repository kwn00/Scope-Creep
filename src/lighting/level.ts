/**
 * The baked-lighting side of one loaded level: tags its meshes, publishes the receiver list for the
 * exporter, binds the bake (if there is a matching one) and keeps the sun shadow, prop occlusion and
 * reflection probes current.
 *
 *   const L = new LevelLighting(def, root, layout, renderer, scene, quality)   // L.baked: is there a bake?
 *   … build everything …
 *   L.bind()                      after the last static mesh exists; again after any was replaced
 *   L.sunlight(sun, props)        the light is set up: shaders can be built
 *   yield* L.shadows()            its shadow map (after L.settled, when no shaders are being built)
 *   L.capture()                   reflection probes
 *   L.update(camera)              before every rendered frame
 */
import * as THREE from 'three';
import type { LevelDef, Quality } from '../types';
import type { LightCone } from '../render/passes/volumetric';
import { MeshChunks } from '../render/chunks';
import { Occlusion, type DoorBox, type OccluderBox } from '../render/occlusion';
import { qualityProfile } from '../render/quality';
import type { ScbHeader } from './codec';
import { setBakeReceivers } from './index';
import type { StaticLayout } from './layout';
import { clearOccluders, updateOccluders, type OccluderProp } from './occluders';
import { resolveLighting, type ResolvedLighting } from './presets';
import { run, type Steps } from '../render/slices';
import { probeCeiling, probeFilter, ProbeSet } from './probes';
import { RefineCache } from './tessellate';
import { describe, isFakeGlow, isLit, sameSignature, signatureOf, tagDynamic, tagLevel, type Refined, type TaggedMesh } from './receivers';
import { baseMaterial, DUMMY, GI, KIND_LIGHTMAP, KIND_VERTEX, KIND_VOLUME, makeVariant, setShadowTaps, type VariantKind, type VariantOptions } from './shader';
import { bakeOf, type Bake } from './store';
import { SunShadow } from './sunShadow';
import type { ReceiverSignature } from './types';
import { probeZones, type ProbeZone } from './zones';

/** Per tier: shadow map size, PCF taps, probe size, prefilter samples. */
const TIERS: Record<Quality, { shadow: number; taps: number; probe: number; samples: number }> = {
  low: { shadow: 2048, taps: 5, probe: 128, samples: 48 },
  medium: { shadow: 2048, taps: 12, probe: 128, samples: 64 },
  high: { shadow: 4096, taps: 16, probe: 256, samples: 64 },
  ultra: { shadow: 4096, taps: 24, probe: 512, samples: 96 },
};

// ───────────────────────────── material variants, kept across levels ─────────────────────────────

const variants = new WeakMap<THREE.Material, Map<string, THREE.Material>>();

function variantOf(m: THREE.Material, kind: VariantKind, opts: VariantOptions = {}): THREE.Material {
  const base = baseMaterial(m);
  let map = variants.get(base);
  if (!map) {
    const own = new Map<string, THREE.Material>();
    variants.set(base, (map = own));
    const gone = (): void => {
      base.removeEventListener('dispose', gone);
      variants.delete(base);
      for (const v of own.values()) v.dispose();
    };
    base.addEventListener('dispose', gone);
  }
  const key = `${kind}|${opts.side ?? ''}|${opts.emissiveIntensity ?? ''}|${opts.emissive ? opts.emissive.toArray().map((v) => v.toFixed(3)).join() : ''}`;
  let v = map.get(key);
  if (!v) map.set(key, (v = makeVariant(base, kind, opts)));
  return v;
}

/** What a mesh had before bind(). */
interface Bound {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  clone: THREE.BufferGeometry | null;
  material: THREE.Material | THREE.Material[];
  variant: THREE.Material | THREE.Material[];
  receiveShadow: boolean;
  /** Second mesh for the front faces of two-sided glass. */
  front: THREE.Mesh | null;
}

/** Same attributes (shared GPU buffers) in a new geometry, so a mesh can get its own light stream. */
function shareGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) c.setAttribute(k, a);
  c.setIndex(g.index);
  for (const q of g.groups) c.addGroup(q.start, q.count, q.materialIndex);
  c.setDrawRange(g.drawRange.start, g.drawRange.count);
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (!g.boundingBox) g.computeBoundingBox();
  c.boundingBox = g.boundingBox;
  c.boundingSphere = g.boundingSphere;
  c.name = g.name;
  return c;
}

/**
 * Dispose a shared geometry. The buffers it borrowed stay (`all`: go too, when their owner is about to be
 * disposed: the owner itself was never drawn, so three would not free them).
 */
function dropShared(c: THREE.BufferGeometry, all: boolean): void {
  if (!all) {
    for (const k of Object.keys(c.attributes)) if (k !== 'scL0' && k !== 'scL1') c.deleteAttribute(k);
    c.setIndex(null);
  }
  c.dispose();
}

// ───────────────────────────── what survives a restart ─────────────────────────────

let kept: { key: string; probes: ProbeSet } | null = null;
const refined = new RefineCache();

export interface LightingStats {
  baked: boolean;
  /** Baked meshes, and static ones that did not match the file (lit from the volume instead). */
  matched: number;
  mismatched: string[];
  probes: number;
  probeMs: number;
  shadow: SunShadow['stats'] | null;
  chunks: MeshChunks['stats'] | null;
  /** Things under test, how many of them the walls hide right now, time of the test (ms). */
  occlusion: Occlusion['stats'] | null;
}

const warned = new Set<string>();

/** Visible beams: one per spot of `visual.lights`, as long as the air in front of it. */
export function beamsOf(def: LevelDef): LightCone[] {
  const out: LightCone[] = [];
  for (const l of def.visual?.lights ?? []) {
    const k = l.beam ?? 1;
    if (l.kind !== 'spot' || k <= 0 || !(l.intensity > 0)) continue;
    const dir = new THREE.Vector3(...(l.dir ?? [0, -1, 0])).normalize();
    // first solid on the axis (axis-aligned boxes only: good enough for the length of a glow)
    let length = 9;
    for (const s of def.solids) {
      if (s.visible === false || s.material === 'glass' || (s.rot && (s.rot[0] || s.rot[1] || s.rot[2]))) continue;
      let near = 0.15;
      let far = length;
      for (let a = 0; a < 3 && near < far; a++) {
        const d = dir.getComponent(a);
        const lo = s.pos[a] - s.size[a] / 2 - l.pos[a];
        const hi = s.pos[a] + s.size[a] / 2 - l.pos[a];
        if (Math.abs(d) < 1e-5) {
          if (lo > 0 || hi < 0) far = -1;
        } else {
          near = Math.max(near, Math.min(lo / d, hi / d));
          far = Math.min(far, Math.max(lo / d, hi / d));
        }
      }
      if (near < far && near > 0.15) length = near;
    }
    out.push({
      pos: new THREE.Vector3(...l.pos), dir, length: length * 1.1, angle: THREE.MathUtils.degToRad(l.angle ?? 40),
      color: new THREE.Color(l.color ?? '#fff3e0').multiplyScalar(l.intensity * k),
    });
  }
  return out;
}

export class LevelLighting {
  readonly def: LevelDef;
  readonly lighting: ResolvedLighting;
  readonly stats: LightingStats = { baked: false, matched: 0, mismatched: [], probes: 0, probeMs: 0, shadow: null, chunks: null, occlusion: null };
  private readonly root: THREE.Group;
  private readonly scene: THREE.Scene;
  private readonly layout: StaticLayout;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly bake: Bake | null;
  private readonly owned: Refined[] = [];
  private quality: Quality;
  private tagged: TaggedMesh[] = [];
  private bound: Bound[] = [];
  private hidden: THREE.Object3D[] = [];
  private shadow: SunShadow | null = null;
  private probes: ProbeSet | null = null;
  private props: readonly OccluderProp[] = [];
  /** What bind() has seen below the root, and every prop adopted since. */
  private known = new WeakSet<THREE.Object3D>();
  private readonly forward = new THREE.Vector3();
  private readonly buffer = new THREE.Vector2();

  constructor(def: LevelDef, root: THREE.Group, layout: StaticLayout, renderer: THREE.WebGLRenderer, scene: THREE.Scene, quality: Quality) {
    this.def = def;
    this.root = root;
    this.scene = scene;
    this.layout = layout;
    this.renderer = renderer;
    this.quality = quality;
    this.lighting = resolveLighting(def);
    this.cones = beamsOf(def);
    let bake = bakeOf(def.id);
    if (bake && bake.data.header.layoutHash !== layout.hash) {
      if (!warned.has(def.id)) console.warn(`[lighting] the bake of ${def.id} is stale (level changed): using dynamic lights. Run scripts/gfx/bake.mjs ${def.id}`);
      warned.add(def.id);
      bake = null;
    }
    this.bake = bake;
    this.stats.baked = bake !== null;
    setShadowTaps(TIERS[quality].taps);
    if (bake) {
      const t = bake.textures;
      const v = bake.data.header.volume;
      GI.scLm0.value = t.lm0;
      GI.scLm1.value = t.lm1;
      GI.scVol0.value = t.vol0;
      GI.scVol1.value = t.vol1;
      const size = [0, 1, 2].map((k) => v.max[k] - v.min[k]);
      GI.scVolMin.value.set(v.min[0], v.min[1], v.min[2]);
      GI.scVolInv.value.set(1 / size[0], 1 / size[1], 1 / size[2]);
      GI.scVolHalf.value.set(0.5 / v.dims[0], 0.5 / v.dims[1], 0.5 / v.dims[2], 0.5 * Math.min(...size.map((s, k) => s / v.dims[k])));
      this.haze = { texture: t.vol0, min: new THREE.Vector3(...v.min), max: new THREE.Vector3(...v.max) };
    }
  }

  /** Is this level lit by its bake? (false: dynamic lights) */
  get baked(): boolean {
    return this.bake !== null;
  }

  /** Statistics of the baked light (luminance percentiles), for the exposure. */
  get header(): ScbHeader | null {
    return this.bake?.data.header ?? null;
  }

  /** Beams of the level's spots, drawn in the haze. */
  readonly cones: LightCone[];

  private readonly lightHere: [number, number, number] = [1, 1, 1];
  /** Where it was looked up last (cells). */
  private readonly lightAt = [1e9, 1e9, 1e9];
  private lightFound = false;

  /**
   * Colour of the light around a point (linear RGB, unnormalised), for the eye's adaptation; null without a bake.
   * Averages the volume cells within about a metre, dark ones counting nearly as much as bright ones.
   */
  illuminantAt(p: { x: number; y: number; z: number }): readonly [number, number, number] | null {
    if (!this.bake) return null;
    const { min, max, dims } = this.bake.data.header.volume;
    const vol = this.bake.data.vol0;
    const ax = ((p.x - min[0]) / (max[0] - min[0])) * dims[0] - 0.5;
    const ay = ((p.y - min[1]) / (max[1] - min[1])) * dims[1] - 0.5;
    const az = ((p.z - min[2]) / (max[2] - min[2])) * dims[2] - 0.5;
    const out = this.lightHere;
    // the eye takes a second or two to adapt: a few centimetres change nothing
    const L = this.lightAt;
    if (Math.abs(L[0] - ax) + Math.abs(L[1] - ay) + Math.abs(L[2] - az) < 0.05) return this.lightFound ? out : null;
    L[0] = ax;
    L[1] = ay;
    L[2] = az;
    out[0] = out[1] = out[2] = 0;
    let sum = 0;
    for (let z = Math.max(0, Math.ceil(az - 2.5)); z <= Math.min(dims[2] - 1, az + 2.5); z++) {
      for (let y = Math.max(0, Math.ceil(ay - 1.5)); y <= Math.min(dims[1] - 1, ay + 1.5); y++) {
        for (let x = Math.max(0, Math.ceil(ax - 2.5)); x <= Math.min(dims[0] - 1, ax + 2.5); x++) {
          const v = vol[x + dims[0] * (y + dims[1] * z)];
          const e = 2 ** ((v >>> 27) - 24);
          const r = (v & 511) * e;
          const g = ((v >>> 9) & 511) * e;
          const b = ((v >>> 18) & 511) * e;
          const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          if (l < 1e-4) continue;
          // continuous weights: the result must not step while walking through the grid
          const w = Math.max(0, 1 - Math.abs(x - ax) / 2.5) * Math.max(0, 1 - Math.abs(y - ay) / 1.5) * Math.max(0, 1 - Math.abs(z - az) / 2.5) / Math.sqrt(l);
          out[0] += r * w;
          out[1] += g * w;
          out[2] += b * w;
          sum += w;
        }
      }
    }
    this.lightFound = sum > 1e-6;
    return this.lightFound ? out : null;
  }

  /**
   * Light that arrives at a point from all around (irradiance / π, linear RGB), for dust and other things without a
   * material of their own: radiance = albedo × this. False without a bake.
   */
  ambientAt(x: number, y: number, z: number, out: { r: number; g: number; b: number }): boolean {
    if (!this.bake) return false;
    const { min, max, dims } = this.bake.data.header.volume;
    const { vol0 } = this.bake.data;
    const cell = (v: number, k: number): number => Math.min(dims[k] - 1, Math.max(0, Math.floor(((v - min[k]) / (max[k] - min[k])) * dims[k])));
    const i = cell(x, 0), j = cell(y, 1), k = cell(z, 2);
    let r = 0, g = 0, b = 0, n = 0;
    // the cell and its neighbours
    for (let c = -1; c <= 1; c++) for (let a = -1; a <= 1; a++) for (let e = -1; e <= 1; e++) {
      const X = i + e, Y = j + a, Z = k + c;
      if (X < 0 || Y < 0 || Z < 0 || X >= dims[0] || Y >= dims[1] || Z >= dims[2]) continue;
      const at = X + dims[0] * (Y + dims[1] * Z);
      const v = vol0[at];
      const s = 2 ** ((v >>> 27) - 24);
      const w = 1 / (1 + e * e + a * a + c * c);
      r += (v & 511) * s * w;
      g += ((v >>> 9) & 511) * s * w;
      b += ((v >>> 18) & 511) * s * w;
      n += w;
    }
    if (!n) return false;
    out.r = r / n;
    out.g = g / n;
    out.b = b / n;
    return true;
  }

  /** Light volume for the haze. */
  readonly haze: { texture: THREE.Data3DTexture; min: THREE.Vector3; max: THREE.Vector3 } | null = null;

  /**
   * Tag every mesh, publish the receivers and give them their baked light. Call it again whenever static
   * meshes were replaced (language, decor).
   */
  bind(): void {
    run(this.binding());
  }

  /** bind() in steps. */
  *binding(): Steps {
    this.chunks?.dispose(); // its pieces hang below the meshes that are tagged now
    this.chunks = null;
    this.unbind();
    refined.begin(this.def.id);
    this.tagged = yield* tagLevel(this.root, this.lighting, { owned: this.owned, refine: refined });
    this.known = new WeakSet(this.root.children);
    setBakeReceivers(() => describe(this.def, this.tagged, this.layout, this.lighting));
    if (this.bake) yield* this.applyBake(this.bake);
    this.castersDirty = true;
    if (LevelLighting.pieces !== 'off') {
      const still = this.tagged.filter((t) => !t.dynamic && (t.kind === 'vertex' || t.kind === 'lightmap')).map((t) => t.mesh);
      this.chunks = new MeshChunks(this.def.id, still, this.quality, LevelLighting.pieces === 'sync', this.blockers?.walls ?? []);
      this.stats.chunks = this.chunks.stats;
      this.chunks.onChange = () => { this.piecesNew = true; };
      if (!this.chunks.size) this.chunks = null;
    }
    this.watchHidden();
  }

  /** Walls and doors that hide things from the player. */
  private occlusion: Occlusion | null = null;
  private blockers: { walls: readonly OccluderBox[]; doors: readonly DoorBox[] } | null = null;

  /** Before bind(). */
  setOccluders(walls: readonly OccluderBox[], doors: readonly DoorBox[]): void {
    this.blockers = { walls, doors };
  }

  private watchHidden(): void {
    this.occlusion?.release();
    this.occlusion = null;
    if (LevelLighting.pieces === 'off') return;
    const split = new Set(this.chunks?.sources ?? []);
    // what spans most of the level is never hidden as a whole
    const { min, max } = this.layout;
    const whole = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    const still: THREE.Mesh[] = [];
    const moving: THREE.Mesh[] = [];
    for (const { mesh, dynamic } of this.tagged) {
      if (split.has(mesh) || (mesh as unknown as THREE.InstancedMesh).isInstancedMesh || !mesh.frustumCulled || !mesh.geometry.getAttribute('position')) continue;
      if (dynamic) {
        for (let o: THREE.Object3D | null = mesh; o; o = o.parent) if (o.name.startsWith('prop:')) { moving.push(mesh); break; }
        continue;
      }
      const g = mesh.geometry;
      if (!g.boundingSphere) g.computeBoundingSphere();
      if (g.boundingSphere!.radius * 2 < whole * 0.6) still.push(mesh);
    }
    this.occlusion = new Occlusion(this.blockers?.walls ?? [], this.blockers?.doors ?? []);
    this.occlusion.watch(still, moving);
    this.stats.occlusion = this.occlusion.stats;
  }

  /** Draw static meshes in pieces with levels of detail (render/chunks.ts): in a worker, at once (tests), not at all. */
  static pieces: 'worker' | 'sync' | 'off' = 'worker';
  private chunks: MeshChunks | null = null;
  /** Meshes were replaced by pieces since the last frame. */
  private piecesNew = false;

  /** Resolves when the workers have sorted all big meshes into pieces. */
  get settled(): Promise<void> {
    return this.chunks?.settled ?? Promise.resolve();
  }

  private castersDirty = true;

  private *applyBake(bake: Bake): Steps {
    const table = new Map(((bake.data.header.meta.table ?? []) as ReceiverSignature[]).map((s) => [s.key, s]));
    const { vtx0, vtx1 } = bake.data;
    const refinedNow = new Set(this.owned.map((o) => o.refined));
    this.stats.matched = 0;
    this.stats.mismatched = [];
    for (const t of this.tagged) {
      yield;
      const { mesh } = t;
      const first = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (/^decor:merged:blob/.test(mesh.name)) {
        // painted contact shadows: the bake has real ones
        if (mesh.visible) this.hidden.push(mesh);
        mesh.visible = false;
        continue;
      }
      if (!first || !isLit(first)) continue;
      let kind: VariantKind = KIND_VOLUME;
      let clone: THREE.BufferGeometry | null = null;
      if (t.kind === 'lightmap') kind = KIND_LIGHTMAP; // the layout hash covers it
      else if (t.kind === 'vertex') {
        const s = table.get(t.key);
        if (s && sameSignature(s, signatureOf(t)) && (s.offset + s.count) * 4 <= vtx0.length) {
          kind = KIND_VERTEX;
          // refined copies are ours and carry the light themselves (from the last run already, on a restart)
          const own = refinedNow.has(mesh.geometry) && (mesh.geometry.userData.scLight ?? t.key) === t.key;
          const g = own ? mesh.geometry : (clone = shareGeometry(mesh.geometry));
          if (!own || g.userData.scLight !== t.key) {
            g.setAttribute('scL0', new THREE.Float16BufferAttribute(vtx0.subarray(s.offset * 4, (s.offset + s.count) * 4), 4));
            g.setAttribute('scL1', new THREE.BufferAttribute(vtx1.slice(s.offset * 4, (s.offset + s.count) * 4), 4, true));
          }
          if (own) g.userData.scLight = t.key;
          this.stats.matched++;
        } else this.stats.mismatched.push(t.key);
      }
      this.light(mesh, kind, clone);
    }
    // point lights of the level are in the bake; glows that belong to an element stay
    for (const o of this.root.children) {
      if ((o as THREE.Light).isLight && o.visible) {
        o.visible = false;
        this.hidden.push(o);
      }
    }
    if (this.stats.mismatched.length && !warned.has(`${this.def.id}:v`)) {
      warned.add(`${this.def.id}:v`);
      console.warn(`[lighting] ${this.stats.mismatched.length} meshes of ${this.def.id} changed since the bake (lit from the light volume): ${this.stats.mismatched.slice(0, 6).join(', ')}`);
    }
  }

  /** Give a mesh the baked-light version of its materials (undone by unbind()). */
  private light(mesh: THREE.Mesh, kind: VariantKind, clone: THREE.BufferGeometry | null = null): void {
    const glow = mesh.userData.giEmissive as [number, number, number] | undefined;
    const vary = (m: THREE.Material, side?: THREE.Side): THREE.Material => {
      if (!isLit(m)) return m;
      const o: VariantOptions = side === undefined ? {} : { side };
      if (mesh.name === 'static:lightPanel' && glow) {
        o.emissive = new THREE.Color(glow[0], glow[1], glow[2]);
        o.emissiveIntensity = 1;
      } else if (isFakeGlow(mesh, baseMaterial(m))) o.emissiveIntensity = 0;
      return variantOf(m, kind, o);
    };
    const material = mesh.material;
    // Two-sided glass is drawn back faces first. three does that by switching the material and looking its program up again
    // twice per draw and frame; two meshes, one per side, look the same and cost nothing extra.
    const glass = !Array.isArray(material) && isLit(material) && material.transparent && material.side === THREE.DoubleSide && !material.forceSinglePass;
    const variant = Array.isArray(material) ? material.map((m) => vary(m)) : vary(material, glass ? THREE.BackSide : undefined);
    const b: Bound = { mesh, geometry: mesh.geometry, clone, material, variant, receiveShadow: mesh.receiveShadow, front: null };
    this.bound.push(b);
    if (clone) mesh.geometry = clone;
    mesh.material = variant;
    mesh.receiveShadow = true;
    if (glass) {
      const front = (b.front = new THREE.Mesh(mesh.geometry, vary(material, THREE.FrontSide)));
      front.name = `${mesh.name}:front`;
      front.renderOrder = mesh.renderOrder;
      front.receiveShadow = true;
      front.frustumCulled = mesh.frustumCulled;
      front.matrixAutoUpdate = false;
      front.userData.scPiece = true;
      front.raycast = () => {};
      mesh.add(front);
    }
  }

  /** Props that join a running level (a solved illusion) after bind(): light them and let them cast. */
  private adoptProps(): void {
    let joined = false;
    for (const p of this.props) {
      if (this.known.has(p.mesh)) continue;
      this.known.add(p.mesh);
      for (const t of tagDynamic(p.mesh, this.lighting)) {
        this.tagged.push(t);
        if (this.bake && t.kind === 'volume') this.light(t.mesh, KIND_VOLUME);
      }
      this.castersDirty = true;
      joined = true;
    }
    if (joined) this.watchHidden();
  }

  private unbind(final = false): void {
    for (const b of this.bound) {
      b.front?.removeFromParent();
      if (b.clone) {
        if (b.mesh.geometry === b.clone) b.mesh.geometry = b.geometry;
        dropShared(b.clone, final && !b.geometry.userData.shared && !b.geometry.userData.scLight);
      }
      if (b.mesh.material === b.variant) b.mesh.material = b.material;
      b.mesh.receiveShadow = b.receiveShadow;
    }
    this.bound = [];
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
  }

  /** Reflection probes live on the GPU only: capture them again next time (lost context). */
  static forgetProbes(): void {
    kept?.probes.dispose();
    kept = null;
  }

  /** The sun and its (still empty) shadow map. `sun` belongs to the environment; call again when it was replaced. */
  sunlight(sun: THREE.DirectionalLight, props: readonly OccluderProp[]): void {
    this.props = props;
    const T = TIERS[this.quality];
    this.shadow?.dispose();
    this.shadow = null;
    sun.visible = this.lighting.sunlit;
    sun.castShadow = false;
    if (this.lighting.sunlit) {
      this.shadow = new SunShadow(this.renderer, {
        light: sun,
        toSun: new THREE.Vector3(...this.lighting.toSun),
        tanRadius: Math.tan(this.lighting.sunRadius),
        bounds: new THREE.Box3(new THREE.Vector3(...this.layout.min), new THREE.Vector3(...this.layout.max)),
        portals: this.layout.portals,
        maxSize: Math.min(T.shadow, this.renderer.capabilities.maxTextureSize),
        taps: T.taps,
      });
      this.castersDirty = true;
    }
    this.stats.shadow = this.shadow?.stats ?? null;
    // decorrelate shadow noise from frame to frame where the temporal filter averages it
    const temporal = qualityProfile(this.quality).post;
    GI.scNoise.value = 0;
    this.scene.onBeforeRender = temporal ? () => { GI.scNoise.value = (GI.scNoise.value + 1) % 61; } : () => {};
  }

  /** Something to draw with each program of the shadow map and the probes, for building them ahead (render/warm.ts). */
  warmScene(): THREE.Scene {
    const scene = this.shadow?.warmScene() ?? new THREE.Scene();
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    scene.add(new THREE.Mesh(g, probeFilter(TIERS[this.quality].samples)), new THREE.Mesh(g, probeCeiling()));
    return scene;
  }

  /** Draw the shadow map for the first time. */
  *shadows(): Steps {
    const { shadow } = this;
    if (!shadow) return;
    this.castShadows(shadow);
    yield* shadow.uploads();
    this.syncShadow();
  }

  /** Reflection probes: the level must be complete and lit. Instant when they survive from the last load. */
  *capture(): Steps {
    if (this.bake) yield* this.captureProbes();
  }

  private syncShadow(): void {
    if (!this.shadow) return;
    this.castShadows(this.shadow);
    this.shadow.update();
  }

  /** Tell the shadow map what casts, if that has changed. */
  private castShadows(shadow: SunShadow): void {
    if (this.castersDirty) {
      this.castersDirty = false;
      this.root.updateMatrixWorld(true);
      const statics: THREE.Mesh[] = [];
      const moving: THREE.Mesh[] = [];
      for (const t of this.tagged) {
        const m = Array.isArray(t.mesh.material) ? t.mesh.material[0] : t.mesh.material;
        const architecture = t.mesh.name.startsWith('static:');
        if (!m || t.occluder === 'glass' || t.occluder === 'portal' || (m.transparent && !architecture)) continue;
        if (!architecture && !t.mesh.castShadow && t.occluder !== 'emitter') continue;
        if (t.dynamic) {
          if (isLit(m) && t.mesh.parent?.name !== 'decor:clockHands') moving.push(t.mesh);
        } else if (t.occluder || m.alphaTest > 0) statics.push(t.mesh);
      }
      shadow.setCasters(statics, moving);
    }
  }

  private *captureProbes(): Steps {
    const T = TIERS[this.quality];
    const key = `${this.def.id}|${this.layout.hash}|${T.probe}`;
    if (kept && kept.key === key) {
      this.probes = kept.probes;
      this.probes.activate();
      this.stats.probes = this.probes.count;
      this.stats.probeMs = 0;
      return;
    }
    kept?.probes.dispose();
    kept = null;
    const t0 = performance.now();
    const zones = probeZones(this.def);
    const { min, max } = this.layout;
    const s = this.def.spawn.pos;
    const largest = zones[zones.length - 1];
    const whole: ProbeZone = { min: [min[0], min[1], min[2]], max: [max[0], max[1], max[2]], probe: largest?.probe ?? [s[0], s[1] + 1.6, s[2]] };
    const set = new ProbeSet(this.renderer, zones, whole, { size: T.probe, samples: T.samples });
    const hide = this.props.map((p) => p.mesh).filter((o) => o.visible);
    for (const o of hide) o.visible = false;
    set.deactivate();
    GI.scOccCount.value = 0;
    // each face of a probe leaves out what walls hide from it, like the player's view does
    const before = this.scene.onBeforeRender;
    const hidden = this.occlusion;
    if (hidden) {
      this.scene.onBeforeRender = (...a) => {
        before.apply(this.scene, a);
        const camera = a[2] as THREE.PerspectiveCamera;
        if (camera.isPerspectiveCamera) this.look(camera, T.probe * 2);
      };
      Occlusion.begin();
    }
    let done = false;
    try {
      this.scene.updateMatrixWorld(true);
      yield;
      for (let i = 0; i < set.count; i++) yield* set.capture(i, this.scene, 60);
      set.finish();
      set.activate();
      this.probes = set;
      kept = { key, probes: set };
      this.stats.probes = set.count;
      done = true;
    } catch (err) {
      console.warn('[lighting] reflection probes failed', err);
    } finally {
      if (!done) set.dispose(); // failed, or another level took over
      Occlusion.end();
      this.scene.onBeforeRender = before;
      for (const o of hide) o.visible = true;
    }
    this.stats.probeMs = Math.round(performance.now() - t0);
  }

  /** Switch the tier: call before sunlight(). */
  setQuality(q: Quality): void {
    this.quality = q;
    this.chunks?.setQuality(q);
    setShadowTaps(TIERS[q].taps);
  }

  /** What can this camera see? Draw between Occlusion.begin() and end() with it. */
  private look(camera: THREE.PerspectiveCamera, height: number): void {
    const o = this.occlusion;
    if (!o) return;
    o.update(camera);
    this.chunks?.update(camera, height, o.picture);
  }

  /** Before drawing a frame: moving shadows and the props around the camera. */
  update(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    if (this.piecesNew) {
      this.piecesNew = false;
      this.watchHidden();
    }
    this.adoptProps();
    for (const p of this.props) p.mesh.updateMatrixWorld();
    this.look(camera, this.chunks ? this.renderer.getDrawingBufferSize(this.buffer).y : 0);
    if (this.shadow) {
      this.root.updateMatrixWorld();
      this.syncShadow();
    }
    if (this.bake) updateOccluders(this.props, camera.position, camera.getWorldDirection(this.forward));
  }

  dispose(): void {
    setBakeReceivers(null);
    this.occlusion?.release();
    this.occlusion = null;
    this.chunks?.dispose();
    this.chunks = null;
    this.unbind(true);
    this.shadow?.dispose();
    this.shadow = null;
    this.probes?.deactivate();
    this.probes = null; // kept for a restart
    this.scene.onBeforeRender = () => {};
    clearOccluders();
    GI.scLm0.value = GI.scLm1.value = DUMMY.d2;
    GI.scVol0.value = GI.scVol1.value = DUMMY.d3;
    for (const o of this.owned) if (o.mesh.geometry === o.refined) o.mesh.geometry = o.original;
    this.owned.length = 0;
    this.tagged = [];
    this.props = [];
  }
}
