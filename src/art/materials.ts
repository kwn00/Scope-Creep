/**
 * World materials: cached, procedurally textured, tiled per metre.
 *
 * UV convention (see applyBoxUVs): 1 UV unit = 1 metre. Each material knows how many metres one
 * texture repeat covers (its natural "tile").
 *
 * SolidDef.uvScale ("texture repeats per metre", absolute) is honoured when the SAME value is passed
 * to both calls, which is what the static world does:
 *   applyBoxUVs(geo, size, uvScale)            → UV = metres × uvScale
 *   getMaterial(name, { uvScale })             → texture repeat = 1 (one repeat per UV unit)
 * Without uvScale: UV = metres and repeat = 1 / tile (the material's natural density).
 */
import * as THREE from 'three';
import type { MaterialName, Vec3 } from '../types';
import {
  type PaintedSet,
  paintBlueprint,
  paintCardboard,
  paintCarpet,
  paintCeiling,
  paintConcrete,
  paintCork,
  paintGrass,
  paintHazard,
  paintLightPanel,
  paintMetal,
  paintSkyPanorama,
  paintTile,
  paintWall,
  paintWhiteboard,
  paintWood,
  SKY_EL_MAX,
  SKY_EL_MIN,
} from './textures';
import { markShared, toTexture } from './util';

// ───────────────────────────── specs ─────────────────────────────
interface TexSet {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  emissiveMap?: THREE.Texture;
}

interface MaterialSpec {
  /** Metres covered by one texture repeat. */
  tile: number;
  /** Builds the base (repeat = 1) textures; called once, lazily. */
  paint?: () => PaintedSet;
  /** Creates a material from repeat-adjusted textures. */
  make: (t: TexSet) => THREE.Material;
  /** Ignores uvScale (screen-space / untextured): a single shared instance. */
  fixed?: boolean;
}

const std = (p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial(p);

const SPECS: Record<MaterialName, MaterialSpec> = {
  carpet: {
    tile: 1,
    paint: () => paintCarpet('#74859a', '#4d6b7a', 101, 0.02),
    make: (t) => std({ ...t, roughness: 0.97, metalness: 0, normalScale: new THREE.Vector2(0.6, 0.6) }),
  },
  carpetDark: {
    tile: 1,
    paint: () => paintCarpet('#414b5a', '#2f6f74', 202, 0.035),
    make: (t) => std({ ...t, roughness: 0.97, metalness: 0, normalScale: new THREE.Vector2(0.6, 0.6) }),
  },
  wall: {
    tile: 2,
    paint: () => paintWall('#ede6da', 303),
    make: (t) => std({ ...t, roughness: 0.92, metalness: 0, normalScale: new THREE.Vector2(0.35, 0.35) }),
  },
  wallAccent: {
    tile: 2,
    paint: () => paintWall('#5fa39d', 404),
    make: (t) => std({ ...t, roughness: 0.88, metalness: 0, normalScale: new THREE.Vector2(0.35, 0.35) }),
  },
  ceiling: {
    tile: 1.2,
    paint: () => paintCeiling(505),
    // Downward faces only get the hemisphere's warm ground fill, which reads muddy taupe; real office
    // ceilings are lit by bounce light. A gentle self-lift (texture-modulated) keeps them bright white.
    make: (t) =>
      std({
        ...t,
        roughness: 0.96,
        metalness: 0,
        normalScale: new THREE.Vector2(0.8, 0.8),
        emissive: new THREE.Color('#fffaf2'),
        emissiveMap: t.map ?? null,
        emissiveIntensity: 0.3,
      }),
  },
  concrete: {
    tile: 2.4,
    paint: () => paintConcrete(606),
    make: (t) => std({ ...t, roughness: 0.9, metalness: 0, normalScale: new THREE.Vector2(0.7, 0.7) }),
  },
  tile: {
    tile: 1.2,
    paint: () => paintTile(707),
    make: (t) => std({ ...t, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.8, 0.8) }),
  },
  wood: {
    tile: 1,
    paint: () => paintWood(808),
    make: (t) => std({ ...t, roughness: 0.55, metalness: 0, normalScale: new THREE.Vector2(0.4, 0.4) }),
  },
  metal: {
    tile: 1,
    paint: () => paintMetal(909),
    make: (t) => std({ ...t, roughness: 1, metalness: 0.65, normalScale: new THREE.Vector2(0.3, 0.3) }),
  },
  trim: {
    tile: 1,
    fixed: true,
    make: () => std({ color: '#39404a', roughness: 0.42, metalness: 0.05 }),
  },
  glass: {
    tile: 1,
    fixed: true,
    make: () => makeGlass(),
  },
  hazard: {
    tile: 0.5,
    paint: () => paintHazard(1111),
    make: (t) => std({ ...t, roughness: 0.6, metalness: 0 }),
  },
  whiteboard: {
    tile: 2,
    paint: () => paintWhiteboard(1212),
    make: (t) => std({ ...t, roughness: 1, metalness: 0 }),
  },
  cork: {
    tile: 0.5,
    paint: () => paintCork(1313),
    make: (t) => std({ ...t, roughness: 0.95, metalness: 0, normalScale: new THREE.Vector2(0.5, 0.5) }),
  },
  cardboard: {
    tile: 1,
    paint: () => paintCardboard(1414),
    make: (t) => std({ ...t, roughness: 0.9, metalness: 0, normalScale: new THREE.Vector2(0.4, 0.4) }),
  },
  skyWindow: {
    tile: 1,
    fixed: true,
    make: () => makeSkyWindow(),
  },
  void: {
    tile: 1,
    fixed: true,
    make: () => new THREE.MeshBasicMaterial({ color: '#050608', fog: false }),
  },
  lightPanel: {
    tile: 0.6,
    paint: () => paintLightPanel(),
    make: (t) =>
      std({
        ...t,
        color: '#ffffff',
        emissive: new THREE.Color('#fff3df'),
        emissiveIntensity: 2.4,
        roughness: 0.6,
        metalness: 0,
      }),
  },
  blueprint: {
    tile: 1,
    paint: () => paintBlueprint(1616),
    make: (t) =>
      std({
        ...t,
        emissiveMap: t.map,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.35,
        roughness: 0.85,
        metalness: 0,
      }),
  },
  grass: {
    tile: 1,
    paint: () => paintGrass(1717),
    make: (t) => std({ ...t, roughness: 0.97, metalness: 0, normalScale: new THREE.Vector2(0.7, 0.7) }),
  },
};

/** Natural texture density of each material in repeats per metre (what uvScale overrides). */
export function defaultUvScale(name: MaterialName): number {
  return 1 / SPECS[name].tile;
}

/**
 * Whether solids made of this material should cast sun shadows. Ceilings, light panels, windows,
 * glass and void must NOT (the sun would otherwise shadow entire rooms / glass would look opaque).
 */
export function materialCastsShadow(name: MaterialName): boolean {
  return !(name === 'ceiling' || name === 'lightPanel' || name === 'skyWindow' || name === 'glass' || name === 'void');
}

// ───────────────────────────── caches ─────────────────────────────
const baseTextures = new Map<MaterialName, TexSet>();
const materialCache = new Map<string, THREE.Material>();

function baseTexSet(name: MaterialName): TexSet {
  let set = baseTextures.get(name);
  if (set) return set;
  const spec = SPECS[name];
  set = {};
  if (spec.paint) {
    const p = spec.paint();
    set.map = markShared(toTexture(p.map));
    if (p.normal) set.normalMap = markShared(toTexture(p.normal, { srgb: false }));
    if (p.rough) set.roughnessMap = markShared(toTexture(p.rough, { srgb: false }));
    if (p.emissive) set.emissiveMap = markShared(toTexture(p.emissive));
  }
  baseTextures.set(name, set);
  return set;
}

function withRepeat(set: TexSet, repeat: number): TexSet {
  const out: TexSet = {};
  for (const key of ['map', 'normalMap', 'roughnessMap', 'emissiveMap'] as const) {
    const t = set[key];
    if (!t) continue;
    // clones share the image Source ⇒ a single GPU upload; only the UV transform differs
    const c = t.clone();
    c.repeat.set(repeat, repeat);
    markShared(c);
    out[key] = c;
  }
  return out;
}

/**
 * Cached world material. Pass a SolidDef's `uvScale` here AND to applyBoxUVs (see header).
 * Returned instances are SHARED (userData.shared) — clone before mutating.
 */
export function getMaterial(name: MaterialName, opts?: { uvScale?: number }): THREE.Material {
  const spec = SPECS[name] ?? SPECS.wall;
  const uv = opts?.uvScale;
  const key = spec.fixed ? name : `${name}|${uv === undefined ? 'd' : uv.toFixed(4)}`;
  const hit = materialCache.get(key);
  if (hit) return hit;
  // with uvScale the geometry's UVs are already pre-scaled to repeats (applyBoxUVs(…, uvScale))
  const repeat = uv !== undefined ? 1 : 1 / spec.tile;
  const mat = spec.make(spec.fixed ? {} : withRepeat(baseTexSet(name), repeat));
  mat.name = `sc:${name}`;
  if (name === 'ceiling' || name === 'lightPanel') makeShadowProof(mat as THREE.MeshStandardMaterial);
  markShared(mat);
  materialCache.set(key, mat);
  return mat;
}

// ───────────────────────────── shadow-proof materials ─────────────────────────────
let grey40: THREE.DataTexture | null = null;

/**
 * Make a material invisible to shadow maps while rendering normally: three's shadow depth material
 * copies alphaMap + alphaTest but NOT opacity, and opaque materials output alpha = 1. So with
 * alphaMap = 0.4, opacity = 2, alphaTest = 0.5 the main pass keeps every fragment (0.8 ≥ 0.5) while
 * the depth pass discards them all (0.4 < 0.5). Used for ceilings so the key light never blacks out
 * a whole room even if a caller sets castShadow on a merged ceiling mesh. (Verified on three r187.)
 */
function makeShadowProof(m: THREE.MeshStandardMaterial): void {
  if (!grey40) {
    grey40 = new THREE.DataTexture(new Uint8Array([102, 102, 102, 255]), 1, 1);
    grey40.needsUpdate = true;
    markShared(grey40);
  }
  m.alphaMap = grey40;
  m.opacity = 2;
  m.alphaTest = 0.5;
  m.transparent = false;
}

/** Build (and upload lazily) the given materials ahead of time, e.g. during a loading screen. */
export function preloadMaterials(names?: MaterialName[]): void {
  for (const n of names ?? (Object.keys(SPECS) as MaterialName[])) getMaterial(n);
}

// ───────────────────────────── box UVs ─────────────────────────────
const _bbSize = new THREE.Vector3();

/**
 * Rewrite a box's UVs so 1 UV unit = 1 metre × uvScale on every face, oriented so textures read
 * upright from outside. Works for any geometry by box-projecting along each vertex normal.
 * Geometry may be built at full size (BoxGeometry(...size)) or unit-sized and scaled by the mesh;
 * positions are rescaled to `size` either way.
 *
 * `worldCentre` (optional, extension): pass the box's world-space centre (unrotated boxes) to make
 * UVs world-aligned, so adjacent floor/wall boxes continue each other's tile pattern seamlessly.
 * Without it, the pattern starts at the box's min corner.
 */
export function applyBoxUVs(geo: THREE.BufferGeometry, size: Vec3, uvScale = 1, worldCentre?: Vec3): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos) return;
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  bb.getSize(_bbSize);
  const kx = _bbSize.x > 1e-9 ? size[0] / _bbSize.x : 1;
  const ky = _bbSize.y > 1e-9 ? size[1] / _bbSize.y : 1;
  const kz = _bbSize.z > 1e-9 ? size[2] / _bbSize.z : 1;
  // origin of the metric frame: min corner (local) or world-aligned
  const ox = worldCentre ? worldCentre[0] - size[0] / 2 : 0;
  const oy = worldCentre ? worldCentre[1] - size[1] / 2 : 0;
  const oz = worldCentre ? worldCentre[2] - size[2] / 2 : 0;
  let uv = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv || uv.count !== pos.count || uv.itemSize !== 2) {
    uv = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2);
    geo.setAttribute('uv', uv);
  }
  const s = uvScale;
  for (let i = 0; i < pos.count; i++) {
    const X = (pos.getX(i) - bb.min.x) * kx + ox;
    const Y = (pos.getY(i) - bb.min.y) * ky + oy;
    const Z = (pos.getZ(i) - bb.min.z) * kz + oz;
    const nx = nrm.getX(i);
    const ny = nrm.getY(i);
    const nz = nrm.getZ(i);
    const ax = Math.abs(nx);
    const ay = Math.abs(ny);
    const az = Math.abs(nz);
    let u: number;
    let v: number;
    if (ax >= ay && ax >= az) {
      u = nx > 0 ? -Z : Z;
      v = Y;
    } else if (ay >= az) {
      u = X;
      v = ny > 0 ? -Z : Z;
    } else {
      u = nz > 0 ? X : -X;
      v = Y;
    }
    uv.setXY(i, u * s, v * s);
  }
  uv.needsUpdate = true;
}

// ───────────────────────────── glass ─────────────────────────────
function makeGlass(): THREE.Material {
  const m = new THREE.MeshStandardMaterial({
    color: '#cfe9ee',
    roughness: 0.04,
    metalness: 0,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  // Fresnel: glass reads more opaque & bright at grazing angles, so players see it's solid.
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float scFres = pow(1.0 - saturate(abs(dot(normalize(vViewPosition), normal))), 3.0);
       diffuseColor.a = clamp(diffuseColor.a + scFres * 0.5, 0.0, 0.85);
       outgoingLight += vec3(0.55, 0.72, 0.78) * scFres * 0.35;
       #include <opaque_fragment>`,
    );
  };
  m.customProgramCacheKey = () => 'sc-glass';
  return m;
}

// ───────────────────────────── sky window ─────────────────────────────
/**
 * The "outside" is a cylindrical panorama sampled by view direction, so windows behave like real
 * openings onto an infinitely distant city (parallax-correct), whatever the box's size/UVs.
 */
const skyTextures: Partial<Record<'day' | 'dusk', THREE.Texture>> = {};
let skyMode: 'day' | 'dusk' = 'day';
let skyMaterial: THREE.ShaderMaterial | null = null;

function skyTexture(mode: 'day' | 'dusk'): THREE.Texture {
  let t = skyTextures[mode];
  if (!t) {
    t = markShared(toTexture(paintSkyPanorama(mode, mode === 'day' ? 4242 : 4343), { mipmaps: false }));
    t.wrapT = THREE.ClampToEdgeWrapping;
    skyTextures[mode] = t;
  }
  return t;
}

function makeSkyWindow(): THREE.Material {
  const m = new THREE.ShaderMaterial({
    name: 'sc:skyWindow',
    uniforms: {
      uPano: { value: skyTexture(skyMode) },
      uBrightness: { value: skyMode === 'dusk' ? 1.05 : 1.12 },
      uElRange: { value: new THREE.Vector2((SKY_EL_MIN * Math.PI) / 180, (SKY_EL_MAX * Math.PI) / 180) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPano;
      uniform float uBrightness;
      uniform vec2 uElRange;
      varying vec3 vWorldPos;
      void main() {
        vec3 d = normalize(vWorldPos - cameraPosition);
        float az = atan(d.x, -d.z);
        float el = asin(clamp(d.y, -1.0, 1.0));
        vec2 uv = vec2(az / 3.14159265, clamp((el - uElRange.x) / (uElRange.y - uElRange.x), 0.002, 0.998));
        vec3 col = texture2D(uPano, uv).rgb * uBrightness;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    fog: false,
    lights: false,
  });
  skyMaterial = m;
  return m;
}

/** Switch every skyWindow to a day or dusk panorama (called by setupEnvironment). */
export function setSkyMode(mode: 'day' | 'dusk'): void {
  skyMode = mode;
  if (skyMaterial) {
    skyMaterial.uniforms.uPano.value = skyTexture(mode);
    skyMaterial.uniforms.uBrightness.value = mode === 'dusk' ? 1.05 : 1.12;
  }
}
