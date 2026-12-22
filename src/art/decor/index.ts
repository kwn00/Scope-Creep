/**
 * Decor library — furniture & set-dressing models: Blender-built templates from the level's GLB
 * (glb.ts, tools/blender) when present, else the detailed procedural models below (the fallback).
 *
 * Contract (DecorDef in src/types.ts): every model is fitted into `def.size` (centred at the origin,
 * front = +Z) by building it PARAMETRICALLY for that size (a longer desk gets longer, not stretched),
 * `variant` picks colours / shapes deterministically, `color` tints the accent, `label` prints text on
 * screens / exit signs / picture captions.
 *
 * Resources: templates are cached per (kind, variant, size bucket, colour, label, detail) and contain one
 * merged geometry per material slot. Geometries, slot materials and textures are flagged
 * `userData.shared` (never dispose them per instance). `buildDecorParts()` exposes the raw template
 * parts so the level can batch every decor item into a few draw calls (see game/elements/decor.ts).
 */
import * as THREE from 'three';
import { registerPreloader } from '../../assets';
import type { DecorDef, DecorKind, LevelDef, Quality } from '../../types';
import { tx } from '../../i18n';
import { artQuality } from '../geom';
import { available, requestSet, type SetId } from '../pbr/library';
import { glbParts, hasGlb, onGlbEvict, preloadGlb } from './glb';
import { decorBox, decorKey, decorVariant } from './key';
import { Kit, type Proud, type TemplatePart } from './kit';
import { slotMaterial, decorTime, preloadDecorMaterials, setDecorBlobStrength, slotTextureSets } from './materials';
import { proxy, type Model, type ModelOpts } from './models/common';
import * as W from './models/workspace';
import * as L from './models/lounge';
import * as Pl from './models/plants';
import * as U from './models/utility';
import * as Wa from './models/wall';

export { decorTime, preloadDecorMaterials };
export { decorTextureStats } from './textures';
export type { TemplatePart };

const MODELS: Record<DecorKind, Model> = {
  desk: W.desk,
  officeChair: W.officeChair,
  monitor: W.monitor,
  laptop: W.laptop,
  deskLamp: W.deskLamp,
  paperStack: W.paperStack,
  deskClutter: W.deskClutter,
  cubicleWall: W.cubicleWall,
  filingCabinet: W.filingCabinet,
  bookshelf: W.bookshelf,
  shelfUnit: W.shelfUnit,
  locker: W.locker,
  printer: W.printer,
  sofa: L.sofa,
  armchair: L.armchair,
  coffeeTable: L.coffeeTable,
  meetingTable: L.meetingTable,
  counter: L.counter,
  barStool: L.barStool,
  waterCooler: L.waterCooler,
  coffeeMachine: L.coffeeMachine,
  vendingMachine: L.vendingMachine,
  fridge: L.fridge,
  tvScreen: L.tvScreen,
  whiteboardStand: L.whiteboardStand,
  rug: L.rug,
  plant: Pl.plant,
  tallPlant: Pl.tallPlant,
  planter: Pl.planter,
  hangingPlant: Pl.hangingPlant,
  serverRack: U.serverRack,
  workbench: U.workbench,
  toolPegboard: U.toolPegboard,
  pallet: U.pallet,
  boxStack: U.boxStack,
  trolley: U.trolley,
  trashBin: U.trashBin,
  fireExtinguisher: U.fireExtinguisher,
  ductPipe: U.ductPipe,
  column: U.column,
  railing: U.railing,
  bench: U.bench,
  reception: U.reception,
  wallClock: Wa.wallClock,
  pictureFrame: Wa.pictureFrame,
  pendantLamp: Wa.pendantLamp,
  floorLamp: Wa.floorLamp,
  exitSign: Wa.exitSign,
  ventGrille: Wa.ventGrille,
  blinds: Wa.blinds,
  // Blender-only kinds: a plain rounded block until (or unless) the GLB template is there
  coatRack: proxy, projector: proxy, plotter: proxy, easel: proxy, paintCans: proxy, handTruck: proxy,
  conveyor: proxy, parcelCage: proxy, ladder: proxy, cableSpool: proxy, breakerPanel: proxy, boiler: proxy,
  pump: proxy, gasCylinders: proxy, oilDrum: proxy, workLight: proxy, floorFan: proxy, coolingUnit: proxy,
  labBench: proxy, warningBeacon: proxy, cctvCamera: proxy, stanchion: proxy, bodyScanner: proxy, xrayMachine: proxy,
  sideTable: proxy, pouf: proxy, phoneBooth: proxy, magazineRack: proxy, wallSconce: proxy, curtain: proxy,
  banner: proxy, tree: proxy, greenWall: proxy, sculpture: proxy, landmark: proxy, mobile: proxy, cardCatalog: proxy,
  libraryLadder: proxy, globe: proxy, typewriter: proxy, trophyCase: proxy, podium: proxy, infoTotem: proxy,
  fountain: proxy, mannequin: proxy, filmLight: proxy, scaffold: proxy,
};

/** Every decor kind (registry order). */
export const DECOR_KINDS = Object.keys(MODELS) as DecorKind[];

/**
 * Ceiling-hung kinds never cast SUN shadows (the key light is a fake skylight that passes through
 * ceilings — a duct would otherwise paint a long dark band across the floor and fight the held
 * prop's shadow, the key depth cue).
 */
const NO_SUN_SHADOW: ReadonlySet<DecorKind> = new Set<DecorKind>(['ductPipe', 'pendantLamp', 'ventGrille', 'hangingPlant', 'blinds']);

/**
 * Procedural pieces whose box is the furniture itself (the collider's top is the table top): what lies on them
 * or hangs over the front edge may stick out of it.
 */
export const DECOR_PROUD: Partial<Record<DecorKind, Proud>> = {
  coffeeTable: { top: 0.07 },
  meetingTable: { top: 0.06 },
  coffeeMachine: { top: 0.06, front: 0.06 },
  counter: { top: 0.33 },
  reception: { top: 0.16 },
  workbench: { top: 0.2, front: 0.15 },
  trolley: { top: 0.03 },
  boxStack: { fill: true },
};

/** Kinds that use a label (others ignore it so templates stay shared). */
const LABELLED: ReadonlySet<DecorKind> = new Set<DecorKind>([
  'monitor', 'laptop', 'tvScreen', 'exitSign', 'pictureFrame', 'sculpture', 'landmark', 'infoTotem', 'podium', 'globe', 'counter', 'reception', 'fridge',
]);

// ───────────────────────────── quality ─────────────────────────────
let qualityOverride: Quality | null = null;

/**
 * Detail tier used for templates built from now on (call before building a level). Without a call
 * the shared art tier is used (setArtQuality() / saved settings, else 'high').
 */
export function setDecorQuality(q: Quality | null): void {
  qualityOverride = q;
}

/** Tune tier-dependent shared material settings (contact-shadow strength) for a level built at `q`. */
export function applyDecorTier(q: Quality): void {
  setDecorBlobStrength(detailOf(q));
}

export function getDecorQuality(): Quality {
  return qualityOverride ?? artQuality();
}

function detailOf(q: Quality): number {
  return q === 'low' ? 0 : q === 'medium' ? 1 : q === 'high' ? 2 : 3;
}

// ───────────────────────────── templates ─────────────────────────────
export interface DecorTemplate {
  kind: DecorKind;
  parts: TemplatePart[];
  /** Clock: needs per-instance animated hands. */
  clock?: { w: number; h: number; d: number; v: number; q: number };
  triangles: number;
  /** Template identity (key.ts) and whether the parts come from the level's Blender-built file. */
  key: string;
  glb: boolean;
}

const templates = new Map<string, DecorTemplate>();
const buildStats = { templates: 0, ms: 0 };
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Cumulative template build count / CPU ms since start (diagnostics, probes). */
export function decorBuildStats(): { templates: number; ms: number; cached: number } {
  return { templates: buildStats.templates, ms: Math.round(buildStats.ms * 10) / 10, cached: templates.size };
}

// a new level is about to load: forget Blender-built templates that no level in memory uses any more, and
// procedural stand-ins whose Blender-built version has arrived
onGlbEvict((has) => {
  for (const [k, t] of templates) {
    if (t.glb === has(t.key)) continue;
    for (const p of t.parts) p.geometry.dispose();
    templates.delete(k);
  }
});

function hashKey(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Resolve (and cache) the template for a decor definition. */
export function decorTemplate(def: DecorDef, q: Quality = getDecorQuality()): DecorTemplate {
  const kind = MODELS[def.kind] ? def.kind : 'boxStack';
  const d0: DecorDef = kind === def.kind ? def : { ...def, kind };
  const label = LABELLED.has(kind) && def.label !== undefined ? tx(def.label).trim() : '';
  const v = decorVariant(def);
  const { w, h, d, turn } = decorBox(d0);
  const detail = detailOf(q);
  const base = `${kind}|${v}|${w.toFixed(2)},${h.toFixed(2)},${d.toFixed(2)}|${turn ? 'T' : ''}|${def.color ?? ''}|${label}`;
  const hit = templates.get(base) ?? templates.get(`${base}|${detail}`);
  if (hit) return hit;

  const t0 = now();
  let parts = glbParts(d0, label);
  const glb = parts !== null;
  // one mesh serves every tier when it comes from Blender; procedural models depend on the detail tier
  const key = glb ? base : `${base}|${detail}`;
  if (!parts) {
    // orientation: long-axis kinds and side-facing vent grilles are built along X, then rotated
    const k = new Kit(w, h, d, detail, hashKey(key));
    k.proud = DECOR_PROUD[kind] ?? {};
    const o: ModelOpts = { v, color: def.color, label: label || undefined };
    MODELS[kind](k, o);
    parts = k.finish();
  }
  if (turn) {
    // model built along X → rotate so it runs along Z (front +Z → +X)
    for (const p of parts) {
      p.geometry.rotateY(Math.PI / 2);
      p.geometry.computeBoundingBox();
      p.geometry.computeBoundingSphere();
    }
  }
  let tris = 0;
  for (const p of parts) {
    if (NO_SUN_SHADOW.has(kind)) {
      p.cast = false;
      p.strict = true;
    }
    p.geometry.userData.shared = true;
    tris += (p.geometry.index ? p.geometry.index.count : p.geometry.getAttribute('position').count) / 3;
  }
  const tpl: DecorTemplate = { kind, parts, triangles: Math.round(tris), key: decorKey(d0), glb };
  if (kind === 'wallClock') tpl.clock = { w, h, d, v, q: detail };
  templates.set(key, tpl);
  buildStats.templates++;
  buildStats.ms += now() - t0;
  return tpl;
}

/**
 * Texture sets of the decor a level still draws with procedural models. materials.ts preloads what the level's
 * GLB names; without these a rug or a leaf would start out plain and pop in after its first frame. Builds (and
 * caches) templates the level is about to need anyway. Shrinks to nothing as kinds get a Blender version.
 */
export function proceduralTextureSets(def: LevelDef, q: Quality = getDecorQuality()): SetId[] {
  const slots = new Set<string>();
  for (const e of def.elements) {
    if (e.type !== 'decor' || hasGlb(e)) continue;
    for (const p of decorTemplate(e, q).parts) if (!p.material) slots.add(p.slot);
  }
  return slotTextureSets(slots);
}

registerPreloader('decor', async (def) => {
  await preloadGlb(def);
  // not the settings tier: the game builds decor geometry at one detail (setDecorQuality) for every tier
  await Promise.all(proceduralTextureSets(def).filter(available).map(requestSet));
});

/** Material used to draw a template part. */
export function partMaterial(p: TemplatePart): THREE.Material {
  return p.material ?? slotMaterial(p.slot);
}

// ───────────────────────────── animated parts ─────────────────────────────
export interface DecorDynamic {
  object: THREE.Object3D;
  update(time: number): void;
}

const handCache = new Map<string, { hour: TemplatePart[]; minute: TemplatePart[]; second: TemplatePart[] }>();

/** Per-instance clock hands (shared geometry) that follow the real time. */
export function makeClockHands(tpl: DecorTemplate): DecorDynamic | null {
  const c = tpl.clock;
  if (!c) return null;
  const key = `${c.w}|${c.h}|${c.d}|${c.v}|${c.q}`;
  let hands = handCache.get(key);
  if (!hands) {
    const h = Wa.clockHands(c.w, c.h, c.d, c.q, c.v);
    hands = { hour: h.hour.finish(), minute: h.minute.finish(), second: h.second.finish() };
    for (const list of Object.values(hands)) for (const p of list) p.geometry.userData.shared = true;
    handCache.set(key, hands);
  }
  const group = new THREE.Group();
  group.name = 'decor:clockHands';
  const mk = (parts: TemplatePart[]): THREE.Group => {
    const g = new THREE.Group();
    for (const p of parts) {
      const m = new THREE.Mesh(p.geometry, partMaterial(p));
      m.castShadow = false;
      m.receiveShadow = true;
      g.add(m);
    }
    group.add(g);
    return g;
  };
  const hourG = mk(hands.hour);
  const minG = mk(hands.minute);
  const secG = mk(hands.second);
  let lastSec = -1;
  return {
    object: group,
    update(): void {
      const now = new Date();
      const s = now.getSeconds();
      if (s === lastSec) return;
      lastSec = s;
      const m = now.getMinutes() + s / 60;
      const hr = (now.getHours() % 12) + m / 60;
      secG.rotation.z = -(s / 60) * Math.PI * 2;
      minG.rotation.z = -(m / 60) * Math.PI * 2;
      hourG.rotation.z = -(hr / 12) * Math.PI * 2;
    },
  };
}

// ───────────────────────────── public builders ─────────────────────────────

/** Template parts of a decor def (shared geometry in model space) — for batching. */
export function buildDecorParts(def: DecorDef, q?: Quality): DecorTemplate {
  return decorTemplate(def, q ?? getDecorQuality());
}

/**
 * A standalone decor object (one mesh per material slot, shared geometry/materials), centred at the
 * origin of its fitted box, front +Z. Animated parts (clock hands) update through
 * `userData.update(timeSeconds)`.
 */
export function buildDecor(def: DecorDef, q?: Quality): THREE.Object3D {
  const tpl = decorTemplate(def, q ?? getDecorQuality());
  const g = new THREE.Group();
  g.name = `decor:${tpl.kind}`;
  for (const p of tpl.parts) {
    const m = new THREE.Mesh(p.geometry, partMaterial(p));
    m.name = `decor:${tpl.kind}:${p.slot}`;
    m.castShadow = p.cast;
    m.receiveShadow = p.receive;
    if (p.slot === 'blob' || p.slot === 'clear') m.renderOrder = p.slot === 'blob' ? -1 : 1;
    g.add(m);
  }
  const dyn = makeClockHands(tpl);
  if (dyn) {
    g.add(dyn.object);
    dyn.update(0);
    g.userData.update = (t: number) => dyn.update(t);
  }
  g.userData.kind = tpl.kind;
  g.userData.triangles = tpl.triangles;
  return g;
}

/** Drop every cached template (geometries are disposed). Materials/atlases stay cached. */
export function clearDecorCache(): void {
  for (const t of templates.values()) for (const p of t.parts) p.geometry.dispose();
  templates.clear();
  for (const h of handCache.values()) for (const list of Object.values(h)) for (const p of list) p.geometry.dispose();
  handCache.clear();
}

/** Number of cached templates (diagnostics). */
export function decorCacheSize(): number {
  return templates.size;
}
