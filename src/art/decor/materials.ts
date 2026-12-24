/**
 * Decor material slots (docs/GRAPHICS.md §7): ONE shared material per slot, colour-varied through vertex
 * colours, so a whole level's decor merges into a handful of draw calls. Surfaces draw from the offline texture
 * sets (pbr/library.ts, pbr/surface.ts); a set that is missing falls back to the procedural maps of
 * ./textures. Slots with the same features share one shader program. Animated slots (LED blinking) read the
 * shared `decorTime` uniform.
 */
import * as THREE from 'three';
import { loadBinary } from '../../assets';
import type { LevelDef, MaterialName } from '../../types';
import { addSetProvider, getMaterial, materialTier, onMaterialQuality } from '../materials';
import { onSetChange, requestSet, setInfo, setState, type SetId } from '../pbr/library';
import { bindSurface, specSets, SurfaceMaterial, unbindSurface, type SurfaceSpec } from '../pbr/surface';
import { markShared } from '../util';
import type { Steps } from '../../render/slices';
import { labelTexture, printSteps, printTexture, screenTexture } from './atlas';
import type { Slot as KitSlot } from './kit';
import { blobTex, fabricTex, grainTex, leafTex, louverTex, peelTex, perfTex, rugTex, soilTex, stoneTex, type TexSet } from './textures';

/** Every slot of the vocabulary: the ones of the procedural kit and the ones only Blender models use. */
export type DecorSlot =
  | KitSlot
  | 'rubber' | 'boucle' | 'velvet' | 'felt' | 'leather' | 'oak' | 'walnut' | 'birch' | 'ply' | 'steel' | 'brass'
  | 'marble' | 'terrazzo' | 'concrete' | 'corrugated' | 'paper' | 'cork' | 'mesh' | 'frost';

/** Shared animation clock for decor shaders (seconds). Update once per frame. */
export const decorTime = { value: 0 };

// ───────────────────────────── surfaces ─────────────────────────────

type Params = THREE.MeshPhysicalMaterialParameters;

interface SlotSpec {
  surface: SurfaceSpec;
  /** `rich` = clear-coat, sheen and anisotropy allowed (tiers high and ultra). */
  params?: (rich: boolean) => Params;
  /** Maps and parameters without the set. */
  fallback: () => Params;
}

const V2 = (x: number): THREE.Vector2 => new THREE.Vector2(x, x);

/** The maps carry colour and roughness; every other lobe is off unless a slot asks for it. */
const PLAIN: Params = {
  color: '#ffffff', roughness: 1, metalness: 0, normalScale: V2(1), ior: 1.5, sheen: 0, clearcoat: 0, anisotropy: 0,
  emissive: new THREE.Color(0, 0, 0), emissiveIntensity: 1,
};

function worldTex(name: MaterialName): TexSet {
  try {
    const m = getMaterial(name) as THREE.MeshStandardMaterial;
    if ((m.defines as Record<string, unknown> | undefined)?.SC_SURFACE !== undefined) return {}; // packed maps need their own decoding
    return { map: m.map ?? undefined, normalMap: m.normalMap ?? undefined, roughnessMap: m.roughnessMap ?? undefined };
  } catch {
    return {}; // Node (no canvas): untextured
  }
}

const cloth = (sheen: number, sheenRoughness: number, color = '#ffffff') => (rich: boolean): Params =>
  ({ sheen: rich ? sheen : 0, sheenRoughness, sheenColor: new THREE.Color(color) });

/** Brightness of monitors and TVs (linear). */
const SCREEN = new THREE.Color(0.6, 0.6, 0.6);

const FALL = {
  wood: (tint = '#ffffff') => (): Params => {
    const t = worldTex('wood');
    return { map: t.map, normalMap: t.normalMap, roughness: 0.48, color: tint, normalScale: V2(0.35) };
  },
  metal: (tint = '#ffffff') => (): Params => ({ ...worldTex('metal'), roughness: 0.9, metalness: 0.75, color: tint, normalScale: V2(0.25) }),
  paint: (): Params => ({ ...peelTex(), roughness: 0.5, metalness: 0.05, normalScale: V2(0.12) }),
  plastic: (): Params => ({ ...grainTex(), roughness: 0.62, normalScale: V2(0.25) }),
  fabric: (): Params => ({ ...fabricTex(), roughness: 0.92, normalScale: V2(0.9) }),
  stone: (tint = '#ffffff') => (): Params => ({ ...stoneTex(), roughness: 0.22, color: tint }),
  card: (tint = '#ffffff') => (): Params => {
    const t = worldTex('cardboard');
    return { map: t.map, normalMap: t.normalMap, roughness: 0.9, color: tint, normalScale: V2(0.4) };
  },
};

const OAK: SlotSpec = { surface: { set: 'oak' }, fallback: FALL.wood() };

const SURFACES: Partial<Record<DecorSlot, SlotSpec>> = {
  // coatings and moulded parts
  paint: { surface: { set: 'paint' }, fallback: FALL.paint },
  plastic: { surface: { set: 'plastic' }, fallback: FALL.plastic },
  rubber: { surface: { set: 'rubber' }, fallback: () => ({ ...FALL.plastic(), roughness: 0.85 }) },
  gloss: { surface: { set: 'gloss' }, fallback: () => ({ roughness: 0.2 }) },
  // textiles
  fabric: { surface: { set: 'fabric' }, params: cloth(0.35, 0.55), fallback: FALL.fabric },
  boucle: { surface: { set: 'boucle' }, params: cloth(0.45, 0.6), fallback: FALL.fabric },
  velvet: { surface: { set: 'velvet' }, params: cloth(0.7, 0.45), fallback: FALL.fabric },
  felt: { surface: { set: 'felt' }, params: cloth(0.4, 0.7), fallback: FALL.fabric },
  leather: { surface: { set: 'leather' }, fallback: FALL.paint },
  // wood
  oak: OAK,
  wood: OAK,
  walnut: { surface: { set: 'walnut' }, fallback: FALL.wood('#a28a77') },
  birch: { surface: { set: 'birch' }, fallback: FALL.wood('#fffaf0') },
  ply: { surface: { set: 'ply' }, fallback: FALL.wood('#f9eed8') },
  // metal
  metal: { surface: { set: 'metal' }, params: (rich) => ({ metalness: 1, anisotropy: rich ? 0.55 : 0 }), fallback: FALL.metal() },
  steel: { surface: { set: 'steel' }, params: () => ({ metalness: 1 }), fallback: FALL.metal('#eceff3') },
  brass: { surface: { set: 'metal' }, params: (rich) => ({ metalness: 1, roughness: 0.85, anisotropy: rich ? 0.45 : 0 }), fallback: FALL.metal() },
  perf: {
    surface: { set: 'perf' },
    params: () => ({ metalness: 0.6, alphaTest: 0.45 }),
    fallback: () => ({ ...perfTex(), roughness: 0.45, metalness: 0.35, normalScale: V2(0.5) }),
  },
  louver: {
    surface: { set: 'louver', unit: [1, 0.025] },
    fallback: () => {
      const t = louverTex();
      for (const tx of [t.map, t.normalMap]) {
        if (!tx) continue;
        tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
        tx.needsUpdate = true;
      }
      return { ...t, roughness: 0.42, metalness: 0.08, normalScale: V2(0.9) };
    },
  },
  mesh: { surface: { set: 'mesh' }, params: (rich) => ({ alphaTest: 0.4, side: THREE.DoubleSide, sheen: rich ? 0.2 : 0, sheenRoughness: 0.5 }), fallback: FALL.fabric },
  // mineral
  stone: { surface: { set: 'stone' }, fallback: FALL.stone() },
  marble: { surface: { set: 'marble' }, fallback: FALL.stone() },
  terrazzo: { surface: { set: 'terrazzo' }, fallback: FALL.stone('#f9f7f3') },
  concrete: { surface: { set: 'concreteFloor' }, fallback: FALL.stone('#c4c2bf') },
  // paper
  cardboard: { surface: { set: 'cardboard' }, fallback: FALL.card() },
  corrugated: { surface: { set: 'corrugated' }, fallback: FALL.card('#ede6e0') },
  paper: { surface: { set: 'paper' }, fallback: FALL.plastic },
  cork: { surface: { set: 'cork' }, fallback: FALL.card('#e6d1bc') },
  // ground covers
  rug: {
    surface: { set: 'boucle', rug: 'rug' },
    params: cloth(0.4, 0.6),
    fallback: () => ({ ...rugTex(), roughness: 0.96, normalScale: V2(0.45) }),
  },
  soil: { surface: { set: 'soil' }, fallback: () => ({ ...soilTex(), roughness: 0.98 }) },
  leaf: {
    surface: { set: 'leaf', leaf: true, unit: [0.08, 0.16] },
    // light also comes through the blade: a leaf in the shade reads brighter than its reflectance
    params: () => ({ side: THREE.DoubleSide, color: new THREE.Color(1.45, 1.45, 1.3) }),
    fallback: () => ({ ...leafTex(), roughness: 0.55, side: THREE.DoubleSide, normalScale: V2(0.6) }),
  },
};

const ALWAYS_PARAMS: Params = { side: THREE.FrontSide, alphaTest: 0 };
const bound = new Map<DecorSlot, { mat: SurfaceMaterial; clones: THREE.Texture[] }>();

function configure(slot: DecorSlot): void {
  const b = bound.get(slot)!;
  const spec = SURFACES[slot]!;
  const m = b.mat;
  for (const c of b.clones) c.dispose();
  b.clones = [];
  const clone = (t: THREE.Texture | null, ru: number, rv: number): THREE.Texture | null => {
    if (!t) return null;
    const c = t.clone();
    c.repeat.set(ru, rv);
    if (spec.surface.unit) c.offset.set(0, 0);
    markShared(c);
    b.clones.push(c);
    return c;
  };
  const T = materialTier();
  const extra = spec.params?.(T.physical) ?? {};
  m.onDraw = null;
  const state = [spec.surface.set, spec.surface.rug].map((id) => (id ? setState(id) : 'ready'));
  if (state.includes('missing')) {
    unbindSurface(m);
    const f = spec.fallback();
    m.setValues({ ...PLAIN, ...ALWAYS_PARAMS, map: null, normalMap: null, roughnessMap: null, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) });
  } else {
    m.setValues({ ...PLAIN, ...ALWAYS_PARAMS, ...extra });
    if (!bindSurface(m, spec.surface, { variation: false, vary: false, detail: false }, clone)) {
      // in this build but not in memory: mean colour until the files arrive, the first draw asks for them
      const info = setInfo(spec.surface.set);
      unbindSurface(m);
      m.map = m.normalMap = m.roughnessMap = null;
      m.alphaTest = 0;
      if (info.maps.includes('albedo')) m.color.setRGB(...info.mean);
      m.roughness *= info.rough[0] + info.rough[1] / 2;
      m.onDraw = () => {
        for (const id of specSets(spec.surface)) void requestSet(id);
      };
    }
  }
  m.needsUpdate = true;
}

onSetChange((id) => {
  for (const slot of bound.keys()) if (specSets(SURFACES[slot]!.surface).includes(id)) configure(slot);
});
onMaterialQuality(() => {
  for (const slot of bound.keys()) configure(slot);
});

// ───────────────────────────── special slots ─────────────────────────────

function std(p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, ...p });
}

const mats = new Map<DecorSlot, THREE.Material>();

/**
 * Letters, lights, screens and prints lie half a millimetre above what carries them: too little to tell apart from afar.
 * A constant offset (0.7 mm at 9 m, 4 mm at 20 m), none that grows with the slope: that would pull lamps through the lip
 * that hides them.
 */
const ON_TOP = { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8 } as const;

function make(slot: DecorSlot): THREE.Material {
  if (SURFACES[slot]) {
    const mat = new SurfaceMaterial({ vertexColors: true });
    bound.set(slot, { mat, clones: [] });
    configure(slot);
    return mat;
  }
  switch (slot) {
    case 'chrome':
      return std({ roughness: 0.07, metalness: 1 });
    case 'clear': {
      // Opacity follows the tint's luminance: dark tints = clear glass (mostly reflection, fresnel at
      // grazing angles), bright tints = milky / coloured plastic (water bottle).
      const m = std({ roughness: 0.05, metalness: 0, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide });
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace(
          '#include <opaque_fragment>',
          `float scF = pow(1.0 - saturate(abs(dot(normalize(vViewPosition), normal))), 4.0);
           float scL = dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722));
           diffuseColor.a = clamp(0.05 + scL * 0.5 + scF * 0.45, 0.0, 0.92);
           #include <opaque_fragment>`,
        );
      };
      m.customProgramCacheKey = () => 'decor-clear';
      return m;
    }
    case 'frost': {
      // acid-etched glass: a bright, blurred veil; clearest straight on
      const m = std({ roughness: 0.55, metalness: 0, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide });
      m.onBeforeCompile = (s) => {
        s.fragmentShader = s.fragmentShader.replace(
          '#include <opaque_fragment>',
          `float scF = pow(1.0 - saturate(abs(dot(normalize(vViewPosition), normal))), 3.0);
           diffuseColor.a = mix(0.62, 0.94, scF);
           #include <opaque_fragment>`,
        );
      };
      m.customProgramCacheKey = () => 'decor-frost';
      return m;
    }
    case 'glow': {
      const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, ...ON_TOP });
      m.onBeforeCompile = (s) => {
        s.uniforms.uDecorTime = decorTime;
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uDecorTime;\nvarying float vDecorBlink;')
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
             vDecorBlink = 1.0;
             if (uv.x > 0.0) {
               float t = uDecorTime * uv.x + uv.y * 17.0;
               float cell = floor(t);
               float h = fract(sin(cell * 12.9898 + uv.y * 78.233) * 43758.5453);
               vDecorBlink = h > 0.35 ? 1.0 : 0.12;
             }`,
          );
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying float vDecorBlink;')
          .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vDecorBlink;');
      };
      m.customProgramCacheKey = () => 'decor-glow';
      return m;
    }
    case 'screen':
      // white on a screen is as bright as paper in the same room, not a lamp: the text stays readable in the sun
      return new THREE.MeshBasicMaterial({ color: SCREEN, vertexColors: true, map: screenTexture(), ...ON_TOP });
    case 'print':
      return std({ map: printTexture(), roughness: 0.72, metalness: 0, ...ON_TOP });
    case 'blob': {
      const t = blobTex();
      return new THREE.MeshBasicMaterial({
        color: 0x000000,
        alphaMap: t.map ?? null,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        fog: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
    }
    default:
      throw new Error(`unknown decor slot "${slot}"`);
  }
}

/** The shared material of a slot (created lazily, flagged userData.shared). Throws for an unknown slot. */
export function slotMaterial(slot: DecorSlot): THREE.Material {
  let m = mats.get(slot);
  if (!m) {
    m = make(slot);
    m.name = `decor:${slot}`;
    m.userData.shared = true;
    mats.set(slot, m);
  }
  return m;
}

const labelMats = new Map<string, THREE.Material>();

/** Unlit label material (custom screen / exit text) or lit caption material. Cached per text. */
export function labelMaterial(style: 'screen' | 'exit' | 'caption', text: string, variant = 0): THREE.Material {
  const key = `${style}|${variant}|${text}`;
  let m = labelMats.get(key);
  if (!m) {
    const map = labelTexture(style, text, variant);
    m = style === 'caption'
      ? new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.75 })
      // a screen with a text of its own lies 3 mm in front of the drawn picture of the same model, whose glowing strokes are ON_TOP
      : new THREE.MeshBasicMaterial({ color: style === 'screen' ? SCREEN : 0xffffff, map, vertexColors: true, ...(style === 'screen' ? { ...ON_TOP, polygonOffsetUnits: 3 * ON_TOP.polygonOffsetUnits } : null) });
    m.name = `decor:label:${style}`;
    m.userData.shared = true;
    labelMats.set(key, m);
  }
  return m;
}

/**
 * Contact-shadow decal strength per detail tier, for levels without baked light (with a bake src/lighting
 * hides the decals): on 'low' (no screen-space AO) they are the only occlusion under furniture.
 */
export function setDecorBlobStrength(detail: number): void {
  (slotMaterial('blob') as THREE.MeshBasicMaterial).opacity = detail <= 0 ? 0.5 : 0.32;
}

// ───────────────────────────── preloading ─────────────────────────────

/** Slots of the procedural kit; what a level without Blender-built decor may use. */
const KIT_SLOTS: readonly DecorSlot[] = ['paint', 'plastic', 'gloss', 'fabric', 'wood', 'metal', 'chrome', 'clear', 'glow', 'screen', 'print', 'leaf', 'stone', 'perf', 'cardboard', 'rug', 'louver', 'soil', 'blob'];

/** Build every slot material + atlas now (e.g. behind a loading bar). */
export function* preloadDecorMaterials(): Steps {
  yield* printSteps();
  for (const s of KIT_SLOTS) {
    slotMaterial(s);
    yield;
  }
}

/** Texture sets of a list of slots. */
export function slotTextureSets(slots: Iterable<string>): SetId[] {
  const out = new Set<SetId>();
  for (const s of slots) {
    const spec = SURFACES[s as DecorSlot];
    if (spec) for (const id of specSets(spec.surface)) out.add(id);
  }
  return [...out];
}

/** Material names in the header of a (gzipped) decor GLB; unpacks only as much of the file as needed. */
async function glbSlots(path: string): Promise<string[] | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  const file = await loadBinary(path);
  if (!file) return null;
  const raw = new Uint8Array(file);
  const gz = raw[0] === 0x1f && raw[1] === 0x8b;
  const src = new Blob([raw]).stream();
  const reader = (gz ? src.pipeThrough(new DecompressionStream('gzip')) : src).getReader() as ReadableStreamDefaultReader<Uint8Array>;
  let buf = new Uint8Array(0);
  for (let need = 20; ; ) {
    while (buf.length < need) {
      const { value, done } = await reader.read();
      if (done || !value) return null;
      const n = new Uint8Array(buf.length + value.length);
      n.set(buf);
      n.set(value, buf.length);
      buf = n;
    }
    const len = new DataView(buf.buffer).getUint32(12, true);
    if (need === 20) {
      need = 20 + len;
      continue;
    }
    void reader.cancel();
    const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + len))) as { materials?: Array<{ name?: string }> };
    return (json.materials ?? []).map((m) => m.name ?? '');
  }
}

addSetProvider(async (def: LevelDef) => {
  if (!def.elements.some((e) => e.type === 'decor')) return [];
  let slots: Iterable<string> = KIT_SLOTS;
  try {
    // models of kinds without a Blender version still come from the procedural kit: load the basics too
    const s = await glbSlots(`decor/${def.id}.glb.gz`);
    if (s) slots = new Set([...s, 'paint', 'plastic', 'metal', 'oak', 'fabric']);
  } catch {
    /* unreadable: the procedural list */
  }
  return slotTextureSets(slots);
});
