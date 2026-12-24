/**
 * Hero props: the Blender-built models of public/gfx/props (tools/blender/props, scripts/gfx/props.mjs).
 *
 * A prop is one GLB (geometry only; glTF material names are shading slots) plus three KTX2 maps shared by
 * all its slots — albedo, tangent normal, ORM (occlusion, roughness, metalness | print wear) — and small
 * tiling detail textures. The material adds to three's physical model:
 *
 *   detail   a tiling fibre / grain layer in WORLD scale: its frequency follows the object's scale in
 *            octaves (cross-faded), so a 10 m crate still shows crisp fibres at arm's length;
 *   print    runtime text and pictograms as up to three spot inks. The print canvas stores coverage, the
 *            shader re-sharpens it like a distance field, so lettering stays crisp at any magnification,
 *            and it sits IN the surface: same normals, creases, wear and lighting as the board under it;
 *   scatter  wrapped diffuse for vinyl, rubber and resin.
 *
 * Five samplers in total (map, normalMap, ORM, detail, print) and no dynamic indexing, no loops.
 * Everything here fails soft: without the files `heroAsset()` stays null and props.ts builds the
 * procedural meshes.
 */
import * as THREE from 'three';
import { hasAsset, loadGltf, loadKtx2, loadManifest, registerPreloader, wasUndelivered } from '../assets';
import type { LevelDef, PropKind, Quality } from '../types';
import { shared } from './geom';

export const HERO_KINDS: readonly PropKind[] = ['crate', 'mvp', 'mug', 'ball', 'duck', 'plank', 'cabinet', 'binder', 'die', 'cone'];

/** Print region in 0‥1 canvas coordinates: x, y, w, h (top-left origin). */
export type InkRegion = [number, number, number, number];
export interface HeroInfo {
  ink?: { aspect: number; regions: Record<string, InkRegion> };
}

export interface HeroPart {
  slot: string;
  geometry: THREE.BufferGeometry;
}

export interface HeroAsset {
  kind: PropKind;
  info: HeroInfo;
  parts: HeroPart[];
  albedo: THREE.Texture;
  normal: THREE.Texture | null;
  orm: THREE.Texture | null;
}

// ───────────────────────────── shading slots ─────────────────────────────
export interface InkDef {
  color: string;
  rough: number;
  metal?: number;
  /** 0‥1: how opaque the ink is on the surface. */
  opacity?: number;
}

interface SlotDef {
  /** Detail texture under public/gfx/props (`detail-<name>.ktx2`). */
  detail: string;
  /** Detail tiles per UV unit at scale 1. */
  repeat: number;
  /** Detail strengths: normal slope, albedo, roughness. */
  k: [number, number, number];
  clearcoat?: number;
  clearcoatRoughness?: number;
  /** How much the clear coat follows the bumps below it (0 = levelled lacquer). */
  coatBump?: number;
  sheen?: number;
  sheenColor?: string;
  sheenRoughness?: number;
  /** Wrapped diffuse: width and tint of the light that bleeds around the terminator. */
  scatter?: { width: number; color: string };
  ior?: number;
  /** The blue channel of the ORM map holds print wear instead of metalness. */
  wear?: boolean;
  /** Geometry-crisp paint: vertex colours multiply the albedo map. */
  vertexColors?: boolean;
  doubleSide?: boolean;
  /** Coloured per label (Print.tint). */
  tint?: boolean;
}

const A2048 = 2048;
/** `repeat` for an island painted at `dens` px/m on a `size` atlas and a detail tile of `tile` metres. */
const rep = (dens: number, tile: number, size = A2048): number => size / dens / tile;

export const SLOTS: Partial<Record<PropKind, Record<string, SlotDef>>> = {
  crate: {
    board: { detail: 'kraft', repeat: rep(2000, 0.064), k: [0.55, 0.2, 0.25], wear: true },
    paper: { detail: 'paper', repeat: rep(3200, 0.064), k: [0.3, 0.06, 0.2], wear: true },
    tape: { detail: 'film', repeat: rep(2000, 0.064), k: [0.25, 0.05, 0.5], clearcoat: 0.6, clearcoatRoughness: 0.12, coatBump: 0.8, wear: true },
  },
  mvp: {
    board: { detail: 'paper', repeat: rep(3000, 0.064), k: [0.22, 0.05, 0.2], clearcoat: 0.25, clearcoatRoughness: 0.35, coatBump: 0.6, wear: true },
    satin: { detail: 'satin', repeat: rep(4000, 0.064), k: [0.75, 0.22, 0.3], sheen: 0.8, sheenColor: '#8fe6da', sheenRoughness: 0.35, wear: true },
  },
  plank: {
    wood: { detail: 'wood', repeat: rep(3400, 0.064), k: [0.45, 0.14, 0.25], clearcoat: 0.45, clearcoatRoughness: 0.22, coatBump: 0.45, wear: true },
    brass: { detail: 'brushed', repeat: rep(3400, 0.064), k: [0.3, 0.08, 0.4] },
  },
  cabinet: {
    paint: { detail: 'powder', repeat: rep(1280, 0.064), k: [0.4, 0.05, 0.25] },
    steel: { detail: 'brushed', repeat: rep(1280, 0.064), k: [0.25, 0.06, 0.35] },
    card: { detail: 'paper', repeat: rep(1280, 0.064), k: [0.2, 0.05, 0.1], clearcoat: 1, clearcoatRoughness: 0.05 },
  },
  mug: {
    glaze: { detail: 'film', repeat: rep(6000, 0.064), k: [0.12, 0.03, 0.4], clearcoat: 0.7, clearcoatRoughness: 0.06, coatBump: 0.5, ior: 1.52 },
    clay: { detail: 'powder', repeat: rep(6000, 0.03), k: [0.8, 0.12, 0.15] },
    coffee: { detail: 'film', repeat: rep(6000, 0.064), k: [0.05, 0.02, 0.2] },
  },
  duck: {
    vinyl: { detail: 'powder', repeat: 9, k: [0.16, 0.02, 0.2], clearcoat: 0.55, clearcoatRoughness: 0.16, coatBump: 0.5, scatter: { width: 0.45, color: '#ffb23a' }, sheen: 0.35, sheenColor: '#ffd98a', sheenRoughness: 0.55 },
    paint: { detail: 'film', repeat: 9, k: [0.02, 0.01, 0.1], clearcoat: 0.6, clearcoatRoughness: 0.08 },
  },
  ball: {
    foam: { detail: 'powder', repeat: 9, k: [0.5, 0.05, 0.2], wear: true, scatter: { width: 0.35, color: '#ff9a4a' }, sheen: 0.3, sheenColor: '#ffd7a0', sheenRoughness: 0.6 },
  },
  binder: {
    vinyl: { detail: 'powder', repeat: 8, k: [0.6, 0.06, 0.25], clearcoat: 0.25, clearcoatRoughness: 0.3, coatBump: 0.9, tint: true },
    paper: { detail: 'paper', repeat: 9, k: [0.2, 0.05, 0.15] },
    card: { detail: 'paper', repeat: rep(4400, 0.064), k: [0.12, 0.04, 0.1], clearcoat: 1, clearcoatRoughness: 0.05 },
    metal: { detail: 'brushed', repeat: 8, k: [0.15, 0.05, 0.3] },
  },
  die: {
    body: { detail: 'film', repeat: rep(4125, 0.064), k: [0.14, 0.03, 0.55], clearcoat: 0.9, clearcoatRoughness: 0.05, coatBump: 0.25, scatter: { width: 0.4, color: '#ffd9a6' }, ior: 1.5, vertexColors: true },
  },
  cone: {
    pvc: { detail: 'powder', repeat: 8, k: [0.3, 0.05, 0.25], scatter: { width: 0.35, color: '#ff5a10' }, sheen: 0.25, sheenColor: '#ffb070', sheenRoughness: 0.5 },
    rubber: { detail: 'powder', repeat: 8, k: [0.8, 0.12, 0.2] },
    band: { detail: 'film', repeat: 8, k: [0.2, 0.05, 0.4], clearcoat: 0.6, clearcoatRoughness: 0.12 },
  },
};

// ───────────────────────────── material ─────────────────────────────
interface HeroFx {
  key: string;
  uniforms: Record<string, THREE.IUniform>;
  defines: string;
}

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
type CompileHook = THREE.Material['onBeforeCompile'];

const VERT_PARS = /* glsl */ `#include <common>
#ifdef HP_INK
attribute vec2 inkUv;
varying vec2 vHpInk;
#endif
varying float vHpOct;`;

const VERT_MAIN = /* glsl */ `#include <uv_vertex>
#ifdef HP_INK
	vHpInk = inkUv;
#endif
	vHpOct = log2( max( 1e-3, length( modelMatrix[ 0 ].xyz ) ) );`;

const FRAG_PARS = /* glsl */ `#include <common>
uniform sampler2D uHpOrm;
uniform sampler2D uHpDetail;
uniform vec4 uHpK; // detail tiles per UV unit, normal, albedo, roughness strength
varying float vHpOct;
#ifdef HP_INK
uniform sampler2D uHpInk;
uniform vec2 uHpInkSize;
uniform vec4 uHpInkA; // rgb + opacity
uniform vec4 uHpInkB;
uniform vec4 uHpInkC;
uniform vec3 uHpInkRough;
uniform vec3 uHpInkMetal;
varying vec2 vHpInk;
#endif
#ifdef HP_SCATTER
uniform vec4 uHpScatter;
#endif
#ifdef USE_CLEARCOAT
uniform float uHpCoatBump;
#endif`;

/** Sampled once, right after the albedo map: detail (two octaves + a broad one), ORM and print. */
const FRAG_MAP = /* glsl */ `#include <map_fragment>
	vec2 hpUv = vMapUv * uHpK.x;
	float hpE = exp2( floor( vHpOct ) );
	vec4 hpD = mix( texture2D( uHpDetail, hpUv * hpE ), texture2D( uHpDetail, hpUv * hpE * 2.0 ), fract( vHpOct ) );
	// a broad, rotated octave breaks the tiling and fills the gap between the maps and the fine layer
	vec4 hpB = texture2D( uHpDetail, mat2( 0.8, 0.6, -0.6, 0.8 ) * hpUv * hpE * 0.173 );
	float hpBk = 0.35 + 0.4 * smoothstep( 0.5, 3.0, vHpOct );
	vec4 hpDet = ( hpD * 2.0 - 1.0 ) + ( hpB * 2.0 - 1.0 ) * hpBk;
	vec3 hpOrm = texture2D( uHpOrm, vMapUv ).rgb;
	float hpRough = hpOrm.g;
	#ifdef HP_WEAR
	float hpMetal = 0.0;
	#else
	float hpMetal = hpOrm.b;
	#endif
	diffuseColor.rgb *= max( 0.0, 1.0 + hpDet.b * uHpK.z );
	#ifdef HP_INK
	{
		vec3 ic = texture2D( uHpInk, vHpInk ).rgb;
		vec2 ip = vHpInk * uHpInkSize;
		float foot = max( length( dFdx( ip ) ), length( dFdy( ip ) ) );
		vec3 iw = max( fwidth( ic ) * 0.8, vec3( 0.02 ) );
		vec3 sharp = clamp( ( ic - 0.5 + hpDet.a * 0.07 ) / iw + 0.5, 0.0, 1.0 );
		vec3 cov = mix( sharp, ic, smoothstep( 0.9, 1.8, foot ) );
		#ifdef HP_WEAR
		cov *= 1.0 - smoothstep( 0.25, 0.75, hpOrm.b + hpDet.a * 0.12 );
		#endif
		float tone = clamp( 1.0 + hpDet.b * uHpK.z * 1.3, 0.5, 1.5 );
		vec3 op = cov * vec3( uHpInkA.a, uHpInkB.a, uHpInkC.a );
		diffuseColor.rgb = mix( diffuseColor.rgb, uHpInkA.rgb * tone, op.r );
		diffuseColor.rgb = mix( diffuseColor.rgb, uHpInkB.rgb * tone, op.g );
		diffuseColor.rgb = mix( diffuseColor.rgb, uHpInkC.rgb * tone, op.b );
		hpRough = mix( mix( mix( hpRough, uHpInkRough.x, op.r ), uHpInkRough.y, op.g ), uHpInkRough.z, op.b );
		hpMetal = mix( mix( mix( hpMetal, uHpInkMetal.x, op.r ), uHpInkMetal.y, op.g ), uHpInkMetal.z, op.b );
	}
	#endif`;

const FRAG_NORMAL = /* glsl */ `#include <normal_fragment_maps>
	#ifdef USE_NORMALMAP_TANGENTSPACE
	normal = normalize( normal + ( tbn[ 0 ] * hpDet.x + tbn[ 1 ] * hpDet.y ) * uHpK.y );
	#endif`;

const FRAG_AO = /* glsl */ `#include <aomap_fragment>
	{
		float hpAo = hpOrm.r;
		// coloured inter-reflection keeps recesses warm instead of grey (Jimenez et al. 2016)
		vec3 a = 2.0404 * diffuseColor.rgb - 0.3324;
		vec3 b = -4.7951 * diffuseColor.rgb + 0.6417;
		vec3 c = 2.7552 * diffuseColor.rgb + 0.6903;
		vec3 mb = max( vec3( hpAo ), ( ( hpAo * a + b ) * hpAo + c ) * hpAo );
		reflectedLight.indirectDiffuse *= mb;
		reflectedLight.directDiffuse *= mix( vec3( 1.0 ), mb, 0.45 );
		#ifdef HP_SCATTER
		{
			// light that wandered through the body comes out in its own colour whatever tint the room has:
			// without it yellow vinyl turns olive in the shade of a teal wall
			const vec3 lw = vec3( 0.2126, 0.7152, 0.0722 );
			float into = dot( reflectedLight.indirectDiffuse, lw ) / max( dot( material.diffuseColor, lw ), 0.02 );
			vec3 body = material.diffuseColor * mix( uHpScatter.rgb / max( dot( uHpScatter.rgb, lw ), 0.02 ), vec3( 1.0 ), 0.55 );
			reflectedLight.indirectDiffuse = mix( reflectedLight.indirectDiffuse, 1.35 * into * body, 0.65 );
		}
		#endif
		float hpSo = computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), hpAo, material.roughness );
		reflectedLight.indirectSpecular *= hpSo;
		reflectedLight.directSpecular *= mix( 1.0, hpAo, 0.6 );
		#ifdef USE_CLEARCOAT
		clearcoatSpecularIndirect *= hpAo;
		#endif
		#ifdef USE_SHEEN
		sheenSpecularIndirect *= hpAo;
		#endif
	}`;

const FRAG_SCATTER = /* glsl */ `#include <lights_physical_pars_fragment>
#ifdef HP_SCATTER
void RE_Direct_Hero( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	RE_Direct_Physical( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	float nl = dot( geometryNormal, directLight.direction );
	float w = uHpScatter.w;
	float wrapped = saturate( ( nl + w ) / ( ( 1.0 + w ) * ( 1.0 + w ) ) );
	reflectedLight.directDiffuse += directLight.color * uHpScatter.rgb * material.diffuseColor * RECIPROCAL_PI * max( 0.0, wrapped - saturate( nl ) );
}
#undef RE_Direct
#define RE_Direct RE_Direct_Hero
#endif`;

function patchShader(shader: Shader, fx: HeroFx): void {
  if (shader.fragmentShader.includes('uHpOrm')) return; // already applied (hooks may be chained)
  Object.assign(shader.uniforms, fx.uniforms);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', fx.defines + VERT_PARS).replace('#include <uv_vertex>', VERT_MAIN);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', fx.defines + FRAG_PARS)
    .replace('#include <map_fragment>', FRAG_MAP)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = clamp( roughnessFactor * hpRough * ( 1.0 + hpDet.a * uHpK.w ), 0.03, 1.0 );')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n\tmetalnessFactor = hpMetal;')
    .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
    .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>\n\t#ifdef USE_CLEARCOAT\n\tclearcoatNormal = normalize( mix( nonPerturbedNormal, normal, uHpCoatBump ) );\n\t#endif')
    .replace('#include <lights_physical_pars_fragment>', FRAG_SCATTER)
    .replace('#include <aomap_fragment>', FRAG_AO);
}

/**
 * Attach the hero shading to a material so that it survives everything else in the engine:
 * `onBeforeCompile` / `customProgramCacheKey` stay assignable (the lighting module, the illusion glint…)
 * and compose with ours whether they replace or wrap the previous hook.
 */
function attachFx(m: THREE.Material, fx: HeroFx): void {
  let userCompile: CompileHook | null = null;
  let userKey: (() => string) | null = null;
  Object.defineProperty(m, 'onBeforeCompile', {
    configurable: true,
    enumerable: false,
    get(): CompileHook {
      const prev = userCompile;
      return (shader, renderer) => {
        patchShader(shader, fx);
        prev?.call(m, shader, renderer);
      };
    },
    set(fn: CompileHook) {
      userCompile = fn;
    },
  });
  Object.defineProperty(m, 'customProgramCacheKey', {
    configurable: true,
    enumerable: false,
    get(): () => string {
      const prev = userKey;
      return () => `hero:${fx.key}|${prev ? prev.call(m) : ''}`;
    },
    set(fn: () => string) {
      userKey = fn;
    },
  });
}

class HeroPhysicalMaterial extends THREE.MeshPhysicalMaterial {
  hero: HeroFx | null = null;
  override copy(source: THREE.MeshPhysicalMaterial): this {
    super.copy(source);
    const fx = (source as HeroPhysicalMaterial).hero;
    if (fx) this.setHero(fx);
    return this;
  }
  setHero(fx: HeroFx): this {
    this.hero = fx;
    attachFx(this, fx);
    return this;
  }
}

class HeroStandardMaterial extends THREE.MeshStandardMaterial {
  hero: HeroFx | null = null;
  override copy(source: THREE.MeshStandardMaterial): this {
    super.copy(source);
    const fx = (source as HeroStandardMaterial).hero;
    if (fx) this.setHero(fx);
    return this;
  }
  setHero(fx: HeroFx): this {
    this.hero = fx;
    attachFx(this, fx);
    return this;
  }
}

let flatDetail: THREE.DataTexture | null = null;
/** Neutral 1×1 stand-in for a missing detail / ORM texture. */
function neutral(): THREE.Texture {
  if (!flatDetail) {
    flatDetail = new THREE.DataTexture(new Uint8Array([128, 128, 128, 128]), 1, 1);
    flatDetail.needsUpdate = true;
    shared(flatDetail);
  }
  return flatDetail;
}
let plainOrm: THREE.DataTexture | null = null;
function defaultOrm(): THREE.Texture {
  if (!plainOrm) {
    plainOrm = new THREE.DataTexture(new Uint8Array([255, 170, 0, 255]), 1, 1);
    plainOrm.needsUpdate = true;
    shared(plainOrm);
  }
  return plainOrm;
}

export interface Print {
  texture: THREE.Texture;
  size: [number, number];
  inks: [InkDef, InkDef?, InkDef?];
  /** Colour of the slots marked `tint`. */
  tint?: string;
}

const vec4Of = (d: InkDef | undefined): THREE.Vector4 => {
  const c = new THREE.Color(d?.color ?? '#000000');
  return new THREE.Vector4(c.r, c.g, c.b, d?.opacity ?? 1);
};

/** Tier: 0 low … 3 ultra. Low and medium shade with the standard model (no coat / sheen lobes). */
export function heroMaterial(asset: HeroAsset, slot: string, tier: number, print: Print | null): THREE.MeshStandardMaterial {
  const s: SlotDef = SLOTS[asset.kind]?.[slot] ?? { detail: '', repeat: 8, k: [0, 0, 0] };
  const physical = tier >= 2;
  const detail = tier >= 1 ? details.get(s.detail) ?? null : null;
  const fx: HeroFx = {
    key: [print ? 'i' : '', s.wear ? 'w' : '', s.scatter && tier >= 1 ? 's' : ''].join(''),
    defines: `${print ? '#define HP_INK\n' : ''}${s.wear ? '#define HP_WEAR\n' : ''}${s.scatter && tier >= 1 ? '#define HP_SCATTER\n' : ''}`,
    uniforms: {
      uHpOrm: { value: asset.orm ?? defaultOrm() },
      uHpDetail: { value: detail ?? neutral() },
      uHpK: { value: detail ? new THREE.Vector4(s.repeat, s.k[0], s.k[1], s.k[2]) : new THREE.Vector4(1, 0, 0, 0) },
    },
  };
  if (print) {
    const [a, b, c] = print.inks;
    Object.assign(fx.uniforms, {
      uHpInk: { value: print.texture },
      uHpInkSize: { value: new THREE.Vector2(print.size[0], print.size[1]) },
      uHpInkA: { value: vec4Of(a) },
      uHpInkB: { value: vec4Of(b) },
      uHpInkC: { value: vec4Of(c) },
      uHpInkRough: { value: new THREE.Vector3(a.rough, b?.rough ?? 0.5, c?.rough ?? 0.5) },
      uHpInkMetal: { value: new THREE.Vector3(a.metal ?? 0, b?.metal ?? 0, c?.metal ?? 0) },
    });
  }
  if (s.scatter) {
    const c = new THREE.Color(s.scatter.color);
    fx.uniforms.uHpScatter = { value: new THREE.Vector4(c.r, c.g, c.b, s.scatter.width) };
  }
  fx.uniforms.uHpCoatBump = { value: s.coatBump ?? 0 };
  const params: THREE.MeshPhysicalMaterialParameters = {
    map: asset.albedo,
    roughness: 1,
    metalness: 1,
    vertexColors: !!s.vertexColors,
    side: s.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
  };
  if (tier >= 1 && asset.normal) params.normalMap = asset.normal;
  let m: HeroPhysicalMaterial | HeroStandardMaterial;
  if (physical) {
    if (s.clearcoat) {
      params.clearcoat = s.clearcoat;
      params.clearcoatRoughness = s.clearcoatRoughness ?? 0.1;
    }
    if (s.sheen) {
      params.sheen = s.sheen;
      params.sheenColor = new THREE.Color(s.sheenColor ?? '#ffffff');
      params.sheenRoughness = s.sheenRoughness ?? 0.5;
    }
    if (s.ior) params.ior = s.ior;
    m = new HeroPhysicalMaterial(params).setHero(fx);
  } else {
    m = new HeroStandardMaterial(params as THREE.MeshStandardMaterialParameters).setHero(fx);
    // no coat lobe: let the glossy finishes show in the base layer
    if (s.clearcoat) m.roughness = Math.max(0.3, 1 - 0.6 * s.clearcoat);
  }
  if (s.tint && print?.tint) m.color.set(print.tint);
  m.name = `prop:${asset.kind}:${slot}`;
  return m;
}

// ───────────────────────────── loading ─────────────────────────────
const assets = new Map<PropKind, HeroAsset>();
const pending = new Map<PropKind, Promise<void>>();
const details = new Map<string, THREE.Texture | null>();

export function heroAsset(kind: PropKind): HeroAsset | null {
  return assets.get(kind) ?? null;
}

/** Will this kind come from a GLB (known from the manifest, even before it is loaded)? */
export function heroPlanned(kind: PropKind): boolean {
  return assets.has(kind) || (!!SLOTS[kind] && hasAsset(`props/${kind}.glb`));
}

/** Put a loaded asset in place (loader, look gallery). props.ts caches hero and procedural templates apart. */
export function installHero(a: HeroAsset, detailMaps: Record<string, THREE.Texture> = {}): void {
  for (const [k, t] of Object.entries(detailMaps)) details.set(k, setup(t, true));
  setup(a.albedo, false);
  if (a.normal) setup(a.normal, false);
  if (a.orm) setup(a.orm, false);
  for (const p of a.parts) shared(p.geometry);
  assets.set(a.kind, a);
}

function setup(t: THREE.Texture, tile: boolean): THREE.Texture {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = tile ? 4 : 8;
  return shared(t);
}

async function loadDetail(name: string): Promise<void> {
  if (!name || details.has(name)) return;
  details.set(name, null);
  const t = await loadKtx2(`props/detail-${name}.ktx2`);
  if (t) details.set(name, setup(t, true));
  else if (wasUndelivered(`props/detail-${name}.ktx2`)) details.delete(name);
}

async function loadHero(kind: PropKind): Promise<void> {
  const slots = SLOTS[kind];
  if (!slots || !hasAsset(`props/${kind}.glb`)) return;
  const [gltf, albedo, normal, orm] = await Promise.all([
    loadGltf(`props/${kind}.glb`),
    loadKtx2(`props/${kind}.albedo.ktx2`),
    loadKtx2(`props/${kind}.normal.ktx2`),
    loadKtx2(`props/${kind}.orm.ktx2`),
    ...Object.values(slots).map((s) => loadDetail(s.detail)),
  ]);
  if (!gltf || !albedo) return;
  const parts: HeroPart[] = [];
  let info: HeroInfo = {};
  gltf.scene.traverse((o) => {
    if (o.userData.hero) info = o.userData.hero as HeroInfo;
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const slot = (mesh.material as THREE.Material).name || 'body';
    const geometry = finishGeometry(mesh.geometry);
    if (slots[slot]?.vertexColors && !geometry.getAttribute('color')) {
      const n = geometry.getAttribute('position').count;
      geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 3).fill(255), 3, true));
    }
    parts.push({ slot, geometry });
  });
  if (parts.length) installHero({ kind, info, parts, albedo, normal, orm });
}

/** Second UV set = print coordinates (renamed: `uv1` means lightmap elsewhere). */
export function finishGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ink = g.getAttribute('uv1');
  if (ink) {
    g.setAttribute('inkUv', ink);
    g.deleteAttribute('uv1');
  }
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Load (once) the models of these kinds. Never rejects. */
export async function loadHeroes(kinds: Iterable<PropKind>): Promise<void> {
  await loadManifest();
  await Promise.all(
    [...new Set(kinds)].map((k) => {
      let p = pending.get(k);
      if (!p) {
        p = loadHero(k).catch((err) => console.warn(`[props] ${k}: using the procedural model`, err)).then(() => {
          // the network's fault: ask again with the next level
          if (!assets.has(k) && ['glb', 'albedo.ktx2'].some((f) => wasUndelivered(`props/${k}.${f}`))) pending.delete(k);
        });
        pending.set(k, p);
      }
      return p;
    }),
  );
}

/** Every prop kind a level can show: its props and the rewards of its illusions. */
export function levelPropKinds(def: LevelDef): PropKind[] {
  const out = new Set<PropKind>(def.props.map((p) => p.kind));
  for (const e of def.elements) if (e.type === 'illusion') out.add(e.reward.kind);
  return [...out];
}

registerPreloader('props', async (def: LevelDef, _quality: Quality) => loadHeroes(levelPropKinds(def)));
if (typeof document !== 'undefined') void loadManifest();
