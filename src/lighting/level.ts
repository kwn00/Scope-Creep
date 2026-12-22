/**
 * The baked-lighting side of one loaded level: tags its meshes, publishes the receiver list for the
 * exporter, binds the bake (if there is a matching one) and keeps the sun shadow, prop occlusion and
 * reflection probes current.
 *
 *   const L = new LevelLighting(def, root, layout, renderer, scene, quality)   // L.baked: is there a bake?
 *   … build everything …
 *   L.bind()                      after the last static mesh exists; again after any was replaced
 *   L.start(sun, props)           shadow map
 *   L.capture()                   reflection probes
 *   L.update(camera)              before every rendered frame
 */
import * as THREE from 'three';
import type { LevelDef, Quality } from '../types';
import { qualityProfile } from '../render/quality';
import type { ScbHeader } from './codec';
import { setBakeReceivers } from './index';
import type { StaticLayout } from './layout';
import { clearOccluders, updateOccluders, type OccluderProp } from './occluders';
import { resolveLighting, type ResolvedLighting } from './presets';
import { ProbeSet } from './probes';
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
  ultra: { shadow: 4096, taps: 24, probe: 256, samples: 96 },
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
  const key = `${kind}|${opts.emissiveIntensity ?? ''}|${opts.emissive ? opts.emissive.toArray().map((v) => v.toFixed(3)).join() : ''}`;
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
}

const warned = new Set<string>();

export class LevelLighting {
  readonly def: LevelDef;
  readonly lighting: ResolvedLighting;
  readonly stats: LightingStats = { baked: false, matched: 0, mismatched: [], probes: 0, probeMs: 0, shadow: null };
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

  constructor(def: LevelDef, root: THREE.Group, layout: StaticLayout, renderer: THREE.WebGLRenderer, scene: THREE.Scene, quality: Quality) {
    this.def = def;
    this.root = root;
    this.scene = scene;
    this.layout = layout;
    this.renderer = renderer;
    this.quality = quality;
    this.lighting = resolveLighting(def);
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

  /** Light volume for the haze. */
  readonly haze: { texture: THREE.Data3DTexture; min: THREE.Vector3; max: THREE.Vector3 } | null = null;

  /**
   * Tag every mesh, publish the receivers and give them their baked light. Call it again whenever static
   * meshes were replaced (language, decor).
   */
  bind(): void {
    this.unbind();
    refined.begin(this.def.id);
    this.tagged = tagLevel(this.root, this.lighting, { owned: this.owned, refine: refined });
    this.known = new WeakSet(this.root.children);
    setBakeReceivers(() => describe(this.def, this.tagged, this.layout, this.lighting));
    if (this.bake) this.applyBake(this.bake);
    this.castersDirty = true;
  }

  private castersDirty = true;

  private applyBake(bake: Bake): void {
    const table = new Map(((bake.data.header.meta.table ?? []) as ReceiverSignature[]).map((s) => [s.key, s]));
    const { vtx0, vtx1 } = bake.data;
    const refinedNow = new Set(this.owned.map((o) => o.refined));
    this.stats.matched = 0;
    this.stats.mismatched = [];
    for (const t of this.tagged) {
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
    const vary = (m: THREE.Material): THREE.Material => {
      if (!isLit(m)) return m;
      const o: VariantOptions = {};
      if (mesh.name === 'static:lightPanel' && glow) {
        o.emissive = new THREE.Color(glow[0], glow[1], glow[2]);
        o.emissiveIntensity = 1;
      } else if (isFakeGlow(mesh, baseMaterial(m))) o.emissiveIntensity = 0;
      return variantOf(m, kind, o);
    };
    const material = mesh.material;
    const variant = Array.isArray(material) ? material.map(vary) : vary(material);
    this.bound.push({ mesh, geometry: mesh.geometry, clone, material, variant, receiveShadow: mesh.receiveShadow });
    if (clone) mesh.geometry = clone;
    mesh.material = variant;
    mesh.receiveShadow = true;
  }

  /** Props that join a running level (a solved illusion) after bind(): light them and let them cast. */
  private adoptProps(): void {
    for (const p of this.props) {
      if (this.known.has(p.mesh)) continue;
      this.known.add(p.mesh);
      for (const t of tagDynamic(p.mesh, this.lighting)) {
        this.tagged.push(t);
        if (this.bake && t.kind === 'volume') this.light(t.mesh, KIND_VOLUME);
      }
      this.castersDirty = true;
    }
  }

  private unbind(final = false): void {
    for (const b of this.bound) {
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

  /** Shadow map and reflections. `sun` belongs to the environment; call again when it was replaced. */
  start(sun: THREE.DirectionalLight, props: readonly OccluderProp[]): void {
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
    this.syncShadow();
  }

  /** Reflection probes: the level must be complete and lit. Instant when they survive from the last load. */
  capture(): void {
    if (this.bake) this.captureProbes();
  }

  private syncShadow(): void {
    if (!this.shadow) return;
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
      this.shadow.setCasters(statics, moving);
    }
    this.shadow.update();
  }

  private captureProbes(): void {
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
    try {
      this.scene.updateMatrixWorld(true);
      for (let i = 0; i < set.count; i++) set.capture(i, this.scene, 60);
      set.finish();
      set.activate();
      this.probes = set;
      kept = { key, probes: set };
      this.stats.probes = set.count;
    } catch (err) {
      console.warn('[lighting] reflection probes failed', err);
      set.dispose();
    } finally {
      for (const o of hide) o.visible = true;
    }
    this.stats.probeMs = Math.round(performance.now() - t0);
  }

  /** Switch the tier: call before start(). */
  setQuality(q: Quality): void {
    this.quality = q;
    setShadowTaps(TIERS[q].taps);
  }

  /** Before drawing a frame: moving shadows and the props around the camera. */
  update(camera: THREE.Camera): void {
    this.adoptProps();
    for (const p of this.props) p.mesh.updateMatrixWorld();
    if (this.shadow) {
      this.root.updateMatrixWorld();
      this.syncShadow();
    }
    if (this.bake) updateOccluders(this.props, camera.position, camera.getWorldDirection(this.forward));
  }

  dispose(): void {
    setBakeReceivers(null);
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
