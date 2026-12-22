/**
 * One shading model for every tiled surface (world materials and decor slots): `SurfaceMaterial`, three's
 * physical material plus the decoding of the packed texture sets and the tricks that hide their period.
 *
 * The GLSL lives in three's own shader chunks (`map_fragment`, `roughnessmap_fragment`,
 * `normal_fragment_maps`, …) behind `#ifdef SC_SURFACE`. The `#include` lines stay where they are, so other
 * modules can keep anchoring their own `onBeforeCompile` patches on them, and materials without the define
 * compile exactly as before. All numbers are uniforms: surfaces with the same features share one program.
 *
 * Feature defines
 *   SC_ALBEDO    colour map; otherwise the material / vertex colour is multiplied by the tone channel
 *   SC_ORM       roughness map (+ SC_AO / SC_TONE: meaning of its second channel)
 *   SC_CUT       coverage in the colour map's alpha (perforated sheet, mesh)
 *   SC_CELLS n   shuffles whole tiles of the pattern so its period disappears:
 *                1 square cells · 2 same with a checker parity (quarter-turned carpet tiles) · 3 planks:
 *                random row pieces · 4 square cells with random flips · 5 formwork panels
 *   SC_VARY      stochastic surfaces: blends two offsets chosen by slow noise (+2 fetches)
 *   SC_VARIATION metre-scale brightness / roughness drift and grime (+2 fetches of one small texture)
 *   SC_BROAD     a second, stretched look-up of the relief: slow undulation of hand-finished plaster
 *   SC_DETAIL    fine relief from another set at arm's length
 *   SC_FLOOR     a second set for faces that look up (concrete: cast walls, polished floor with saw cuts)
 *   SC_RUG       colour from the design atlas at the mesh UV, pile relief in world space
 *   SC_LENS      prismatic ceiling light: the colour map is its glow
 *   SC_LEAF      light shining through from the other side
 *
 * Samplers: at most 8 (concrete: 2 × 3 maps, drift, detail). Every look-up inside a branch or after a
 * discontinuous offset uses explicit gradients of the continuous UV.
 */
import * as THREE from 'three';
import { addPatch, copyPatches } from './gpu';
import { setInfo, setTextures, type SetId } from './library';
import { fbmNoise } from './drift';

// ───────────────────────────── shared uniforms ─────────────────────────────

const LOD = { value: new THREE.Vector2(0, 1) };
/**
 * Mip bias of every surface texture (0 = none). With temporal anti-aliasing a value around −0.5 keeps
 * textures as sharp as the display resolution allows.
 */
export function setTextureLodBias(bias: number): void {
  LOD.value.set(bias, 2 ** bias);
}
export function textureLodBias(): number {
  return LOD.value.x;
}

let driftTex: THREE.DataTexture | null = null;
/** 256² tiling noise: R broad drift · G mottling · B roughness drift · A one smooth octave (offset index). */
function driftTexture(): THREE.DataTexture {
  if (driftTex) return driftTex;
  driftTex = fbmNoise(256);
  driftTex.name = 'sc:drift';
  driftTex.userData.shared = true;
  return driftTex;
}

// ───────────────────────────── GLSL ─────────────────────────────

const VERT_PARS = /* glsl */ `
#if defined( SC_FLOOR ) || defined( SC_RUG )
	varying vec4 vSfWorld;
#endif
`;
const VERT_MAIN = /* glsl */ `
#if defined( SC_FLOOR ) || defined( SC_RUG )
	vSfWorld = vec4( ( modelMatrix * vec4( position, 1.0 ) ).xyz, normalize( ( modelMatrix * vec4( normal, 0.0 ) ).xyz ).y );
#endif
`;

const FRAG_PARS = /* glsl */ `
#ifdef SC_SURFACE
	uniform sampler2D roughnessMap;
	uniform vec2 uSfLod;        // mip bias, 2^bias
	uniform vec2 uSfRough;      // lo, span
	uniform vec2 uSfOcc;        // lo, span
	uniform vec2 uSfMetres;     // metres per tile
	uniform float uSfNorm;      // 1 / gain
	uniform vec2 uSfGrid;       // cells per tile
	uniform vec2 uSfCell;       // per cell: tilt (slope), tone
	uniform vec4 uSfDrift;      // albedo, roughness, grime, undulation
	uniform vec4 uSfHue;        // mean hue (luminance 1), 1 / chroma gain
	#if defined( SC_VARIATION ) || defined( SC_VARY )
		uniform sampler2D uSfNoise;
	#endif
	#ifdef SC_DETAIL
		uniform sampler2D uSfDetailMap;
		uniform vec4 uSfDetail;   // tiles per metre, slope, fade start (m per pixel), –
	#endif
	#if defined( SC_FLOOR ) || defined( SC_RUG )
		varying vec4 vSfWorld;
	#endif
	#ifdef SC_FLOOR
		uniform sampler2D uSfAlbedo2;
		uniform sampler2D uSfNormal2;
		uniform sampler2D uSfOrm2;
		uniform vec4 uSfFloor;    // tile ratio (u, v), 1 / gain, metres per tile
		uniform vec4 uSfFloorR;   // roughness lo, span, occlusion lo, span
		uniform vec4 uSfFloorHue;
	#endif
	// the maps store the difference to the mean hue amplified (see tools/textures/build.py)
	vec3 sfHue( vec3 c, vec4 k ) {
		vec3 r = k.rgb * dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
		return max( r + ( c - r ) * k.w, 0.0 );
	}
	vec3 sfHash( vec2 p ) {
		vec3 q = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
		q += dot( q, q.yxz + 33.33 );
		return fract( ( q.xxy + q.yzz ) * q.zyx );
	}
#endif
`;

/** Runs in place of the colour map look-up: fetches every map of the surface once. */
const FRAG_SAMPLE = /* glsl */ `
#ifdef SC_SURFACE
	#ifdef SC_RUG
		vec2 sfUv = vSfWorld.xz / uSfMetres;
	#else
		vec2 sfUv = vNormalMapUv;
	#endif
	vec2 sfM = sfUv * uSfMetres;
	vec2 sfSign = vec2( 1.0 );
	vec3 sfCell = vec3( 0.5 );
	vec2 sfSlope = vec2( 0.0 );
	float sfDrift = 0.0, sfGrime = 0.0, sfRoughDrift = 0.0;
	vec2 sfDx = dFdx( sfUv ) * uSfLod.y, sfDy = dFdy( sfUv ) * uSfLod.y;

	#ifdef SC_CELLS
	{
		vec2 g = sfUv * uSfGrid;
		#if SC_CELLS == 3
			// planks: every row starts at a random place, and each authored length (they all begin with a butt
			// joint) is followed by a random other one
			float row = floor( g.y );
			float x = sfUv.x + sfHash( vec2( row, 7.0 ) ).x;
			vec2 piece = vec2( floor( x ), row );
			sfUv = vec2( x, sfUv.y + floor( sfHash( piece ).y * uSfGrid.y ) / uSfGrid.y );
			sfCell = sfHash( piece + 41.0 );
		#elif SC_CELLS == 5
			// two staggered courses of formwork panels: random course, random mirror image
			float row = floor( sfUv.y * 2.0 );
			float shift = mod( row, 2.0 ) * 0.5;
			float col = floor( sfUv.x - shift );
			vec3 h = sfHash( vec2( col, row ) );
			float pick = step( 0.5, h.x );
			sfSign.x = h.y < 0.5 ? 1.0 : - 1.0;
			float a = sfUv.x - shift - col;
			a = sfSign.x > 0.0 ? a : 1.0 - a;
			sfUv = vec2( a + pick * 0.5, ( pick + fract( sfUv.y * 2.0 ) ) * 0.5 );
			sfCell = sfHash( vec2( col, row ) + 41.0 );
		#else
			vec2 cell = floor( g );
			vec3 h = sfHash( cell );
			vec2 o = floor( h.xy * uSfGrid );
			#if SC_CELLS == 2
				o.y += mod( o.x + o.y, 2.0 );
			#endif
			#if SC_CELLS == 4
				vec3 h2 = sfHash( cell + 19.0 );
				sfSign = vec2( h2.x < 0.5 ? 1.0 : - 1.0, h2.y < 0.5 ? 1.0 : - 1.0 );
				vec2 f = g - cell;
				f = mix( 1.0 - f, f, step( 0.0, sfSign ) );
				sfUv = ( o + f ) / uSfGrid;
			#else
				sfUv += o / uSfGrid;
			#endif
			sfCell = sfHash( cell + 41.0 );
		#endif
		sfDx *= sfSign; sfDy *= sfSign;
	}
	#endif

	#if defined( SC_VARIATION ) || defined( SC_VARY )
		vec4 sfNa = texture2D( uSfNoise, sfM * ( 1.0 / 11.3 ) );
	#endif
	#ifdef SC_VARIATION
	{
		vec4 b = texture2D( uSfNoise, sfM * ( 1.0 / 2.9 ) + vec2( 0.37, 0.71 ) );
		sfDrift = ( sfNa.r - 0.5 ) * 1.3 + ( b.g - 0.5 ) * 0.7;
		sfGrime = smoothstep( 0.54, 0.80, sfNa.g * 0.55 + b.r * 0.45 ) * uSfDrift.z;
		sfRoughDrift = ( sfNa.b - 0.5 ) * 1.3 + ( b.b - 0.5 ) * 0.7;
	}
	#endif

	vec4 sfA = vec4( 1.0 ), sfO = vec4( 1.0 ), sfN;
	vec2 sfRoughK = uSfRough, sfOccK = uSfOcc;
	float sfNk = uSfNorm, sfCut = 0.0, sfEdgeDirt = 0.0;
	vec4 sfHk = uSfHue;

	#ifdef SC_FLOOR
	bool sfUp = vSfWorld.w > 0.6;
	vec2 sfFx = dFdx( vNormalMapUv ) * uSfLod.y * uSfFloor.xy, sfFy = dFdy( vNormalMapUv ) * uSfLod.y * uSfFloor.xy;
	if ( sfUp ) {
		vec2 uv = vNormalMapUv * uSfFloor.xy, dx = sfFx, dy = sfFy;
		sfSign = vec2( 1.0 );
		sfCell = vec3( 0.5 );
		#ifdef SC_VARY
			float k = sfNa.a * 7.0, i = floor( k ), f = k - i;
			vec2 oa = sfHash( vec2( i, 3.0 ) ).xy, ob = sfHash( vec2( i + 1.0, 3.0 ) ).xy;
			vec4 c1 = textureGrad( uSfAlbedo2, uv + oa, dx, dy ), c2 = textureGrad( uSfAlbedo2, uv + ob, dx, dy );
			float w = smoothstep( 0.25, 0.75, f - 0.6 * dot( c1.rgb - c2.rgb, vec3( 1.0 ) ) );
			sfA = mix( c1, c2, w );
			sfO = mix( textureGrad( uSfOrm2, uv + oa, dx, dy ), textureGrad( uSfOrm2, uv + ob, dx, dy ), w );
			sfN = textureGrad( uSfNormal2, uv + ( w < 0.5 ? oa : ob ), dx, dy );
		#else
			sfA = textureGrad( uSfAlbedo2, uv, dx, dy );
			sfO = textureGrad( uSfOrm2, uv, dx, dy );
			sfN = textureGrad( uSfNormal2, uv, dx, dy );
		#endif
		// saw cuts between the 2.4 m bays: 4 mm wide, never thinner than a pixel (then fainter instead)
		vec2 j = abs( fract( uv + 0.5 ) - 0.5 ) * uSfFloor.w;
		vec2 px = ( abs( dx ) + abs( dy ) ) * uSfFloor.w;
		vec2 c = clamp( ( max( vec2( 0.002 ), px * 0.5 ) + px * 0.5 - j ) / max( px, vec2( 1e-5 ) ), 0.0, 1.0 ) * min( vec2( 1.0 ), 0.004 / max( px, vec2( 1e-5 ) ) );
		sfCut = max( c.x, c.y );
		sfEdgeDirt = exp( - min( j.x, j.y ) * 70.0 );
		sfRoughK = uSfFloorR.xy; sfOccK = uSfFloorR.zw; sfNk = uSfFloor.z; sfHk = uSfFloorHue;
	} else
	#endif
	{
	#if defined( SC_VARY ) && ! defined( SC_FLOOR )
		float k = sfNa.a * 7.0, i = floor( k ), f = k - i;
		vec2 oa = sfHash( vec2( i, 3.0 ) ).xy, ob = sfHash( vec2( i + 1.0, 3.0 ) ).xy;
		float w = smoothstep( 0.25, 0.75, f );
		#ifdef SC_ALBEDO
			vec4 c1 = textureGrad( map, sfUv + oa, sfDx, sfDy ), c2 = textureGrad( map, sfUv + ob, sfDx, sfDy );
			w = smoothstep( 0.25, 0.75, f - 0.6 * dot( c1.rgb - c2.rgb, vec3( 1.0 ) ) );
			sfA = mix( c1, c2, w );
		#endif
		#ifdef SC_ORM
			sfO = mix( textureGrad( roughnessMap, sfUv + oa, sfDx, sfDy ), textureGrad( roughnessMap, sfUv + ob, sfDx, sfDy ), w );
		#endif
		sfN = textureGrad( normalMap, sfUv + ( w < 0.5 ? oa : ob ), sfDx, sfDy );
	#elif defined( SC_CELLS ) || defined( SC_FLOOR )
		#ifdef SC_ALBEDO
			sfA = textureGrad( map, sfUv, sfDx, sfDy );
		#endif
		#ifdef SC_ORM
			sfO = textureGrad( roughnessMap, sfUv, sfDx, sfDy );
		#endif
		sfN = textureGrad( normalMap, sfUv, sfDx, sfDy );
	#else
		#ifdef SC_ALBEDO
			#ifdef SC_RUG
				sfA = texture( map, vMapUv, uSfLod.x );
			#else
				sfA = texture( map, sfUv, uSfLod.x );
			#endif
		#endif
		#ifdef SC_ORM
			sfO = texture( roughnessMap, sfUv, uSfLod.x );
		#endif
		sfN = texture( normalMap, sfUv, uSfLod.x );
	#endif
	}

	float sfOcc = 1.0, sfTone = 1.0;
	#ifdef SC_TONE
		sfTone = sfOccK.x + sfOccK.y * sfO.a;
		sfOcc = mix( 1.0, min( sfTone, 1.0 ), 0.6 );
	#elif defined( SC_AO )
		sfOcc = sfOccK.x + sfOccK.y * sfO.a;
	#endif
	float sfRough = sfRoughK.x + sfRoughK.y * sfO.g;
	#ifdef SC_FLOOR
		sfRough = mix( sfRough, 0.9, sfCut );
		sfOcc *= 1.0 - 0.5 * sfCut;
	#endif
	sfRough = clamp( sfRough * ( 1.0 + sfRoughDrift * uSfDrift.y ) + sfGrime * 0.22, 0.02, 1.0 );
	#ifdef SC_ALBEDO
		sfA.rgb = sfHue( sfA.rgb, sfHk );
	#endif
	vec3 sfBase = sfA.rgb * sfTone;
	#ifdef SC_LENS
		vec2 sfE = min( fract( sfUv ), 1.0 - fract( sfUv ) );
		float sfLens = smoothstep( 0.0285, 0.0298, min( sfE.x, sfE.y ) );
		vec3 sfGlow = sfBase;
		sfBase = vec3( mix( 0.86, 0.45, sfLens ) );
	#else
		vec3 sfGlow = sfBase;
	#endif
	sfBase *= ( 1.0 + sfDrift * uSfDrift.x ) * ( 1.0 - sfGrime * 0.3 ) * ( 1.0 + ( sfCell.z - 0.5 ) * uSfCell.y );
	#ifdef SC_CUT
		diffuseColor.a = sfA.a;
		sfBase *= mix( 1.0, sfA.a, 0.8 ); // far away the holes fill in as a darker sheet
	#endif
	#ifdef SC_FLOOR
		sfBase *= ( 1.0 - 0.62 * sfCut ) * ( 1.0 - 0.12 * sfEdgeDirt );
	#endif
	diffuseColor.rgb *= sfBase;

	sfSlope = ( vec2( sfN.g, sfN.a ) * 2.0 - 1.0 ) * sfNk * sfSign;
	#ifdef SC_BROAD
	{
		// the same relief, 7 × larger and turned: slow waves of the skim coat
		vec2 q = mat2( 0.112, 0.089, - 0.089, 0.112 ) * vNormalMapUv;
		vec4 b = texture2D( normalMap, q );
		sfSlope += ( vec2( b.g, b.a ) * 2.0 - 1.0 ) * uSfNorm * uSfDrift.w;
	}
	#endif
	#ifdef SC_DETAIL
	{
		vec2 q = sfM * uSfDetail.x;
		vec4 d = texture( uSfDetailMap, q, uSfLod.x );
		sfSlope += ( vec2( d.g, d.a ) * 2.0 - 1.0 ) * uSfDetail.y;
	}
	#endif
	sfSlope += ( sfCell.xy - 0.5 ) * uSfCell.x;
#endif
`;

const FRAG_NORMAL = /* glsl */ `
#ifdef SC_SURFACE
	vec3 mapN = vec3( sfSlope * normalScale, 0.0 );
	mapN.z = sqrt( max( 1.0 - dot( mapN.xy, mapN.xy ), 0.05 ) );
	// a constant UV direction (caps, slivers) has no tangent: never normalise a zero vector
	normal = normalize( tbn[ 0 ] * inversesqrt( max( dot( tbn[ 0 ], tbn[ 0 ] ), 1e-12 ) ) * mapN.x + tbn[ 1 ] * inversesqrt( max( dot( tbn[ 1 ], tbn[ 1 ] ), 1e-12 ) ) * mapN.y + tbn[ 2 ] * mapN.z );
#endif
`;

const FRAG_AO = /* glsl */ `
#ifdef SC_SURFACE
	reflectedLight.indirectDiffuse *= sfOcc;
	#ifdef USE_SHEEN
		sheenSpecularIndirect *= sfOcc;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), sfOcc, material.roughness );
	#endif
#endif
`;

const FRAG_SHEEN = /* glsl */ `
#if defined( SC_SURFACE ) && defined( USE_SHEEN ) && defined( USE_COLOR )
	// fibres are dyed: the sheen takes most of the cloth's own colour
	material.sheenColor *= mix( vec3( 1.0 ), vColor.rgb / max( max( vColor.r, max( vColor.g, vColor.b ) ), 0.05 ), 0.7 );
#endif
`;

const FRAG_LEAF = /* glsl */ `
#if defined( SC_LEAF ) && NUM_DIR_LIGHTS > 0
	// a thin blade: sunlight on the far side comes through, yellower and softer (directLight is the last
	// directional light here, already shadowed)
	reflectedLight.directDiffuse += directLight.color * saturate( dot( - geometryNormal, directLight.direction ) ) * BRDF_Lambert( material.diffuseColor * vec3( 0.95, 1.05, 0.40 ) + vec3( 0.015, 0.03, 0.0 ) );
#endif
`;

(function patchChunks(): void {
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  if (C.map_fragment.includes('SC_SURFACE')) return;
  const swap = (name: string, own: string): void => {
    C[name] = `${own}\n#ifndef SC_SURFACE\n${C[name]}\n#endif\n`;
  };
  C.uv_pars_vertex += VERT_PARS;
  C.uv_vertex += VERT_MAIN;
  C.map_fragment = `${FRAG_SAMPLE}\n#ifndef SC_SURFACE\n${C.map_fragment}\n#endif\n`;
  C.roughnessmap_pars_fragment = `#ifndef SC_SURFACE\n${C.roughnessmap_pars_fragment}\n#endif\n`;
  C.roughnessmap_fragment = `#ifdef SC_SURFACE\n\tfloat roughnessFactor = roughness * sfRough;\n#else\n${C.roughnessmap_fragment}\n#endif\n`;
  swap('normal_fragment_maps', FRAG_NORMAL);
  C.emissivemap_fragment += `\n#if defined( SC_SURFACE ) && defined( SC_EMIT )\n\ttotalEmissiveRadiance *= sfGlow;\n#endif\n`;
  C.lights_physical_fragment += FRAG_SHEEN;
  C.lights_fragment_begin += FRAG_LEAF;
  C.aomap_fragment += FRAG_AO;
  C.map_pars_fragment += FRAG_PARS;
})();

// ───────────────────────────── material ─────────────────────────────

export type CellMode = 'cells' | 'parity' | 'planks' | 'flips' | 'panels';
const CELL: Record<CellMode, number> = { cells: 1, parity: 2, planks: 3, flips: 4, panels: 5 };

export interface SurfaceSpec {
  set: SetId;
  /** Second set for faces that look up. */
  floor?: SetId;
  cells?: { mode: CellMode; grid: [number, number]; tilt?: number; tone?: number };
  /** Blend two offsets of the pattern (surfaces without joints). */
  vary?: boolean;
  drift?: { albedo: number; rough: number; grime?: number };
  /** Strength of the slow undulation. */
  broad?: number;
  /** Fine relief borrowed from another set: metres per tile there, slope multiplier. */
  detail?: { set: SetId; metres: number; k: number };
  /** The colour (or tone) modulates `emissive`. */
  emit?: boolean;
  lens?: boolean;
  leaf?: boolean;
  /** Colour from this atlas at the mesh UV, relief of `set` in world space. */
  rug?: SetId;
  /** Metres per UV unit of the mesh where that is not 1 (one leaf, one slat per unit). */
  unit?: [number, number];
}

export interface SurfaceTier {
  variation: boolean;
  vary: boolean;
  detail: boolean;
}

type Uniforms = Record<string, THREE.IUniform>;

const DEFINES = ['SC_SURFACE', 'SC_ALBEDO', 'SC_ORM', 'SC_AO', 'SC_TONE', 'SC_CUT', 'SC_CELLS', 'SC_VARY', 'SC_VARIATION', 'SC_BROAD', 'SC_DETAIL', 'SC_FLOOR', 'SC_RUG', 'SC_LENS', 'SC_LEAF', 'SC_EMIT'] as const;

const FLAT_NORMAL = ((): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 128]), 1, 1);
  t.name = 'sc:flat';
  t.userData.shared = true;
  t.needsUpdate = true;
  return t;
})();

/**
 * MeshPhysicalMaterial whose clones keep shader patches, defines and uniforms (three's `copy` drops them).
 * Without a bound set it behaves like the plain material and uses whatever maps it is given.
 */
export class SurfaceMaterial extends THREE.MeshPhysicalMaterial {
  /** Uniforms of the packed path; shared between a material and its clones on purpose. */
  scUniforms: Uniforms = {
    uSfLod: LOD, uSfRough: { value: new THREE.Vector2(1, 0) }, uSfOcc: { value: new THREE.Vector2(1, 0) }, uSfMetres: { value: new THREE.Vector2(1, 1) },
    uSfNorm: { value: 1 }, uSfGrid: { value: new THREE.Vector2(1, 1) }, uSfCell: { value: new THREE.Vector2(0, 0) }, uSfDrift: { value: new THREE.Vector4() },
    uSfHue: { value: new THREE.Vector4(1, 1, 1, 1) }, uSfFloorHue: { value: new THREE.Vector4(1, 1, 1, 1) },
    uSfNoise: { value: null }, uSfDetailMap: { value: null }, uSfDetail: { value: new THREE.Vector4() },
    uSfAlbedo2: { value: null }, uSfNormal2: { value: null }, uSfOrm2: { value: null }, uSfFloor: { value: new THREE.Vector4(1, 1, 1, 0) }, uSfFloorR: { value: new THREE.Vector4(1, 0, 1, 0) },
  };

  /** Runs when the material is about to be drawn for the first time (or again after a change). */
  onDraw: (() => void) | null = null;

  constructor(p?: THREE.MeshPhysicalMaterialParameters) {
    super(p);
    addPatch(this, 'sf', (shader) => {
      Object.assign(shader.uniforms, this.scUniforms);
      this.onDraw?.();
    });
  }

  override copy(source: this): this {
    super.copy(source);
    this.defines = { ...source.defines };
    this.scUniforms = source.scUniforms;
    copyPatches(source, this);
    return this;
  }
}

/** Mean hue at luminance 1, and what undoes the chroma gain of a set's colour map. */
function hue(id: SetId, to: THREE.Vector4): void {
  const { mean: [r, g, b], chroma } = setInfo(id);
  const l = Math.max(1e-4, 0.2126 * r + 0.7152 * g + 0.0722 * b);
  to.set(r / l, g / l, b / l, 1 / chroma);
}

/** Per-material repeat clones (they share the base texture's GPU upload). */
export type CloneTexture = (t: THREE.Texture | null, repeatU: number, repeatV: number) => THREE.Texture | null;

/**
 * Bind a loaded set (and its companions). Returns false when `set` is not in memory: the caller then uses
 * its fallback maps. `perUnit` = metres per UV unit of the geometry; `scale` = metres one repeat should
 * cover instead of the authored size (uvScale overrides), 0 = authored.
 */
export function bindSurface(m: SurfaceMaterial, spec: SurfaceSpec, tier: SurfaceTier, clone: CloneTexture, perUnit = 1, scale = 0): boolean {
  const t = setTextures(spec.set);
  const rug = spec.rug ? setTextures(spec.rug) : null;
  if (!t || (spec.rug && !rug)) return false;
  const info = setInfo(spec.set);
  const [mu, mv] = scale > 0 ? [scale, (scale * info.metres[1]) / info.metres[0]] : info.metres;
  const ru = (perUnit * (spec.unit?.[0] ?? 1)) / mu;
  const rv = (perUnit * (spec.unit?.[1] ?? 1)) / mv;
  const D = (m.defines ??= {}) as Record<string, string | number>;
  for (const k of DEFINES) delete D[k];
  D.SC_SURFACE = '';
  const u = m.scUniforms;
  const color = rug ? rug.albedo : t.albedo;
  m.map = rug ? clone(rug.albedo, 1, 1) : clone(t.albedo, ru, rv);
  m.normalMap = clone(t.normal ?? FLAT_NORMAL, ru, rv);
  m.roughnessMap = clone(t.orm, ru, rv);
  m.aoMap = null;
  m.metalnessMap = null;
  m.emissiveMap = null;
  if (color) D.SC_ALBEDO = '';
  if (t.orm) D.SC_ORM = '';
  if (t.orm && info.ao) D[info.occ === 'tone' ? 'SC_TONE' : 'SC_AO'] = '';
  (u.uSfRough.value as THREE.Vector2).fromArray(info.rough);
  (u.uSfOcc.value as THREE.Vector2).fromArray(info.ao ?? [1, 0]);
  (u.uSfMetres.value as THREE.Vector2).set(mu, mv);
  u.uSfNorm.value = 1 / info.gain;
  hue(spec.rug ?? spec.set, u.uSfHue.value as THREE.Vector4);
  if (spec.cells) {
    D.SC_CELLS = CELL[spec.cells.mode];
    (u.uSfGrid.value as THREE.Vector2).fromArray(spec.cells.grid);
    (u.uSfCell.value as THREE.Vector2).set(spec.cells.tilt ?? 0, spec.cells.tone ?? 0);
  } else (u.uSfCell.value as THREE.Vector2).set(0, 0);
  const d = spec.drift;
  if (d && tier.variation) D.SC_VARIATION = '';
  if (spec.vary && tier.vary) D.SC_VARY = '';
  if (spec.broad && tier.variation) D.SC_BROAD = '';
  (u.uSfDrift.value as THREE.Vector4).set(d?.albedo ?? 0, d?.rough ?? 0, d?.grime ?? 0, spec.broad ?? 0);
  if (D.SC_VARIATION !== undefined || D.SC_VARY !== undefined) u.uSfNoise.value = driftTexture();
  const det = spec.detail && tier.detail ? setTextures(spec.detail.set) : null;
  if (spec.detail && det?.normal) {
    D.SC_DETAIL = '';
    u.uSfDetailMap.value = det.normal;
    (u.uSfDetail.value as THREE.Vector4).set(1 / spec.detail.metres, spec.detail.k / setInfo(spec.detail.set).gain, 0, 0);
  }
  const fl = spec.floor ? setTextures(spec.floor) : null;
  if (spec.floor && fl) {
    const f = setInfo(spec.floor);
    D.SC_FLOOR = '';
    hue(spec.floor, u.uSfFloorHue.value as THREE.Vector4);
    u.uSfAlbedo2.value = fl.albedo;
    u.uSfNormal2.value = fl.normal;
    u.uSfOrm2.value = fl.orm;
    (u.uSfFloor.value as THREE.Vector4).set(info.metres[0] / f.metres[0], info.metres[1] / f.metres[1], 1 / f.gain, f.metres[0]);
    (u.uSfFloorR.value as THREE.Vector4).set(f.rough[0], f.rough[1], f.ao?.[0] ?? 1, f.ao?.[1] ?? 0);
  }
  if (spec.emit) D.SC_EMIT = '';
  if (spec.lens) D.SC_LENS = '';
  if (spec.leaf) D.SC_LEAF = '';
  if (rug) D.SC_RUG = '';
  m.needsUpdate = true;
  return true;
}

/** Back to plain maps (fallback path). */
export function unbindSurface(m: SurfaceMaterial): void {
  if (!m.defines) return;
  for (const k of DEFINES) delete (m.defines as Record<string, unknown>)[k];
  m.needsUpdate = true;
}

/** Sets a spec needs in memory. */
export function specSets(s: SurfaceSpec): SetId[] {
  return [s.set, s.floor, s.rug, s.detail?.set].filter((x): x is SetId => !!x);
}
