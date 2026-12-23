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
 * Structure drawn by the shader, so it is sharp at 40 cm, filtered at 30 m and needs no texture memory
 *   SC_CELLS 6   slabs: a panel raster of any size; every panel shows another window of a seamless material
 *   SC_CELLS 7   herringbone at 45°: every block another one of the set
 *   SC_BOND      square cells in running bond, optionally with a course of headers (SC_HEADER)
 *   SC_JOINT     joints between slabs or tiles: width, bevel, colour, metal strip
 *   SC_TBAR      the joint is the visible flange of a ceiling grid with a dark reveal beside it
 *   SC_CUSHION   upholstered panels: domed, creased towards the seam
 *   SC_RIB       a 1-D profile (slats, flutes, reeds, corrugation, beads) with its own occlusion and parallax
 *   SC_GRID      open cells (egg-crate ceiling, bar grating): the ray is followed into the cell
 *   SC_RELIEF    height in the colour map's alpha: parallax within a few metres (brick, board marks)
 * Colour
 *   SC_MASK      alpha of the colour map = glaze: only it takes the tint, the joints keep their own colour
 *   SC_PALETTE   one of four colours per cell (1 = checkerboard, 2 = random)
 *   SC_BLEACH    keeps only part of the map's contrast (paint over concrete or brick)
 *   SC_PILE      cut or looped pile: brightness depends on which way it leans from the viewer
 *   SC_WEAR      walls: hands around switch height, dirt above the skirting
 *
 * Samplers: at most 8 (concrete: 2 × 3 maps, drift, detail; ribs: 3 maps, drift, detail, profile). Every
 * look-up inside a branch or after a discontinuous offset uses explicit gradients of the continuous UV.
 *
 * Cost: a finish takes 3 map fetches + 2 drift + 1 detail. Parallax only where a pixel is smaller than an eighth
 * of a rib, or nearer than 5 m: SC_STEPS + 6 fetches of a 512-texel profile, or SC_STEPS + 2 of the colour map.
 */
import * as THREE from 'three';
import { addPatch, copyPatches } from './gpu';
import { setInfo, setTextures, trackClone, type SetId, type SetInfo, type SetTextures } from './library';
import { run, type Steps } from '../../render/slices';
import { fbmSteps } from './drift';
import { ribTexture, type RibProfile } from './ribs';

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
export function driftTexture(): THREE.DataTexture {
  return driftTex ?? run(driftSteps());
}
/** The same in slices (boot). */
export function* driftSteps(): Steps<THREE.DataTexture> {
  const t = yield* fbmSteps(256);
  if (driftTex) return driftTex; // someone could not wait
  t.name = 'sc:drift';
  t.userData.shared = true;
  return (driftTex = t);
}

// ───────────────────────────── GLSL ─────────────────────────────

const VERT_PARS = /* glsl */ `
#if defined( SC_FLOOR ) || defined( SC_RUG ) || defined( SC_WEAR )
	varying vec4 vSfWorld;
#endif
`;
const VERT_MAIN = /* glsl */ `
#if defined( SC_FLOOR ) || defined( SC_RUG ) || defined( SC_WEAR )
	vSfWorld = vec4( ( modelMatrix * vec4( position, 1.0 ) ).xyz, normalize( ( modelMatrix * vec4( normal, 0.0 ) ).xyz ).y );
#endif
`;

const FRAG_PARS = /* glsl */ `
#ifdef SC_SURFACE
	// an undefined name in #if is an error in GLSL ES
	#ifdef SC_CELLS
		#define SC_MODE SC_CELLS
	#else
		#define SC_MODE 0
	#endif
	#ifndef SC_STEPS
		#define SC_STEPS 0
	#endif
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
	#if defined( SC_FLOOR ) || defined( SC_RUG ) || defined( SC_WEAR )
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
	uniform vec4 uSfPanel;      // panel width, height (m), shift per course (panels), joint width (m)
	uniform vec4 uSfJoint;      // bevel width (m), its slope, roughness of the joint, its metalness
	uniform vec4 uSfJointCol;   // colour of the joint or of what lies behind; dirt along it
	uniform vec4 uSfTone;       // depth of glaze per cell, pile, header courses every n-th (slabs: plain rim, m), rows of headers (pile: disturbance)
	uniform vec4 uSfFlat;       // mean colour, share of the map's contrast that is kept
	#ifdef SC_MASK
		uniform vec3 uSfTint;
	#endif
	#ifdef SC_PALETTE
		uniform vec3 uSfPal[ 4 ];
	#endif
	#ifdef SC_RIB
		uniform sampler2D uSfRibMap;  // normal x, occlusion, depth, front material
		uniform vec4 uSfRib;          // period, depth (m), roughness of the unresolved profile, dirt in the recess
	#endif
	#ifdef SC_GRID
		uniform vec4 uSfBox;          // cell (m), blade, depth
	#endif
	#ifdef SC_RELIEF
		uniform float uSfRelief;      // depth of the relief (m)
	#endif
	#ifdef SC_CUSHION
		uniform vec2 uSfCushion;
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
	vec2 sfMx = dFdx( sfM ), sfMy = dFdy( sfM ), sfPx = abs( sfMx ) + abs( sfMy ); // metres per pixel
	vec2 sfId = vec2( 0.0 ), sfEdge = vec2( 1.0 ), sfSide = vec2( 0.0 ), sfIn = vec2( 0.5 );
	float sfMicro = 0.0, sfJointMetal = 0.0;
	mat2 sfRot = mat2( 1.0, 0.0, 0.0, 1.0 ); // pattern → set: directions, in metres

	#ifdef SC_VIEW
		// direction to the eye in the frame of the pattern (metric, so its axes are orthonormal)
		vec3 sfV;
		{
			vec3 n = normalize( vNormal );
			vec3 a = cross( dFdy( - vViewPosition ), n ), b = cross( n, dFdx( - vViewPosition ) );
			vec3 t = a * sfMx.x + b * sfMy.x, u = a * sfMx.y + b * sfMy.y;
			vec3 v = normalize( vViewPosition );
			sfV = vec3( dot( v, t ) * inversesqrt( max( dot( t, t ), 1e-20 ) ), dot( v, u ) * inversesqrt( max( dot( u, u ), 1e-20 ) ), max( dot( v, n ), 0.02 ) );
		}
	#endif

	#ifdef SC_RIB
		vec4 sfR;
		float sfFw = sfPx.x / uSfRib.x;
		{
			float hit = 0.0, side = 0.0;
			#if SC_STEPS > 0
			if ( sfFw < 0.12 ) {
				float k = 1.0 - smoothstep( 0.05, 0.12, sfFw );
				vec2 d = - sfV.xy / max( sfV.z, 0.18 ) * uSfRib.y * k;
				float st = 1.0 / float( SC_STEPS ), z = 0.0, lod = log2( max( sfFw * 512.0, 1.0 ) );
				for ( int i = 0; i < SC_STEPS; i ++ ) {
					if ( textureLod( uSfRibMap, vec2( ( sfM.x + d.x * z ) / uSfRib.x, 0.5 ), lod ).b <= z ) break;
					z += st;
				}
				// the crossing lies within the last step: keep the end that is under the surface
				float lo = max( z - st, 0.0 );
				hit = min( z, 1.0 );
				for ( int i = 0; i < 5; i ++ ) {
					float m = 0.5 * ( lo + hit );
					if ( textureLod( uSfRibMap, vec2( ( sfM.x + d.x * m ) / uSfRib.x, 0.5 ), lod ).b <= m ) hit = m; else lo = m;
				}
				sfM += d * hit;
				// far above the profile that was hit: the ray went into an upright flank
				side = smoothstep( 0.10, 0.22, hit - textureLod( uSfRibMap, vec2( sfM.x / uSfRib.x, 0.5 ), lod ).b ) * k * ( d.x < 0.0 ? 1.0 : - 1.0 );
			}
			#endif
			sfR = textureGrad( uSfRibMap, vec2( sfM.x / uSfRib.x, 0.5 ), vec2( sfMx.x / uSfRib.x, 0.0 ), vec2( sfMy.x / uSfRib.x, 0.0 ) );
			// a rib of a few pixels beats against the pixel raster however it is filtered: ease into its mean
			sfR = mix( sfR, textureLod( uSfRibMap, vec2( 0.5 ), 9.0 ), smoothstep( 0.15, 0.40, sfFw ) );
			sfR.r = mix( sfR.r, side * 0.48 + 0.5, abs( side ) );
			sfR.g = mix( sfR.g, 0.95 - 0.6 * hit, abs( side ) );
			sfId = vec2( floor( sfM.x / uSfRib.x + 0.5 ), 0.0 );
			sfMicro = 0.85;
			#ifdef SC_GRAIN
				sfRot = mat2( 0.0, - 1.0, 1.0, 0.0 );
			#endif
			vec2 b = sfRot * sfM;
			#ifdef SC_SPLIT
				vec3 h = sfHash( sfId + 5.0 );
				b += h.xy * uSfMetres;
				sfCell = sfHash( sfId + 41.0 );
			#endif
			sfUv = b / uSfMetres;
			sfDx = sfRot * sfMx * uSfLod.y / uSfMetres;
			sfDy = sfRot * sfMy * uSfLod.y / uSfMetres;
		}
	#endif

	#if SC_MODE == 6
	{
		// slabs: any raster over a seamless material
		vec2 g = sfM / uSfPanel.xy;
		float row = floor( g.y );
		g.x += uSfPanel.z * row;
		sfId = vec2( floor( g.x ), row );
		sfIn = g - sfId;
		vec3 h;
		vec2 f = sfIn;
		#ifdef SC_BOOK
			// book-matched: two neighbours open around their common joint (four around a corner turn into faces)
			sfSign = vec2( 1.0 - 2.0 * mod( sfId.x, 2.0 ), 1.0 );
			h = sfHash( vec2( floor( sfId.x * 0.5 ), sfId.y ) + 3.0 );
		#else
			h = sfHash( sfId + 3.0 );
			sfSign = vec2( h.z < 0.5 ? 1.0 : - 1.0 );
		#endif
		f = mix( 1.0 - f, f, step( 0.0, sfSign ) ) * uSfPanel.xy;
		sfRot = mat2( sfSign.x, 0.0, 0.0, sfSign.y );
		#ifdef SC_GRAIN
			sfRot = mat2( 0.0, - 1.0, 1.0, 0.0 ) * sfRot;
			f = vec2( f.y, - f.x );
		#endif
		#ifdef SC_QUARTER
			if ( mod( sfId.x + sfId.y, 2.0 ) > 0.5 ) {
				sfRot = mat2( 0.0, - 1.0, 1.0, 0.0 ) * sfRot;
				f = vec2( f.y, - f.x );
			}
		#endif
		sfSign = vec2( 1.0 );
		#ifdef SC_MARGIN
			h.xy = vec2( 0.0 ); // a pattern with a raster of its own stays centred on the panel
		#endif
		sfUv = f / uSfMetres + h.xy;
		sfDx = sfRot * sfMx * uSfLod.y / uSfMetres;
		sfDy = sfRot * sfMy * uSfLod.y / uSfMetres;
		sfCell = sfHash( sfId + 41.0 );
		sfEdge = min( sfIn, 1.0 - sfIn ) * uSfPanel.xy;
		sfSide = step( 0.5, sfIn ) * 2.0 - 1.0;
		#ifdef SC_MARGIN
			if ( min( sfEdge.x, sfEdge.y ) < uSfTone.z ) sfUv = sfDx = sfDy = vec2( 0.0 );
		#endif
	}
	#elif SC_MODE == 7
	{
		// herringbone: blocks of n : 1, laid at 45°
		float n = floor( uSfPanel.x / uSfPanel.y + 0.5 );
		const mat2 T = mat2( 0.70710678, - 0.70710678, 0.70710678, 0.70710678 );
		vec2 q = T * sfM / uSfPanel.y;
		vec2 c = floor( q );
		float s = floor( mod( c.x - c.y + 0.5, 2.0 * n ) );
		bool flat_ = s < n;
		float k = flat_ ? s : 2.0 * n - 1.0 - s;
		vec2 o = flat_ ? vec2( c.x - k, c.y ) : vec2( c.x, c.y - k );
		vec2 l = q - o;
		sfId = o + ( flat_ ? 0.0 : 0.5 );
		vec3 h = sfHash( sfId + 3.0 );
		sfRot = flat_ ? T : mat2( 0.0, - 1.0, 1.0, 0.0 ) * T;
		l = flat_ ? l : vec2( l.y, 1.0 - l.x );
		l.x /= n;
		if ( h.z < 0.5 ) { l = 1.0 - l; sfRot = - sfRot; }
		sfUv = ( floor( h.xy * uSfGrid ) + l ) / uSfGrid;
		sfDx = sfRot * sfMx * uSfLod.y / uSfMetres;
		sfDy = sfRot * sfMy * uSfLod.y / uSfMetres;
		sfCell = sfHash( sfId + 41.0 );
	}
	#elif defined( SC_CELLS )
	{
		vec2 g = sfUv * uSfGrid;
		#ifdef SC_BOND
			g.x += uSfPanel.z * mod( floor( g.y ), 2.0 );
			sfUv.x = g.x / uSfGrid.x;
		#endif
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
			#ifdef SC_HEADER
				// the last rows of the set are headers: one course in every uSfTone.z
				float rows = uSfGrid.y - uSfTone.w;
				vec2 o = vec2( floor( h.x * uSfGrid.x ), mod( cell.y, uSfTone.z ) < 0.5 ? rows + floor( h.y * uSfTone.w ) : floor( h.y * rows ) );
				#if SC_CELLS != 4
					o.y -= cell.y;
				#endif
			#else
				vec2 o = floor( h.xy * uSfGrid );
			#endif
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
			sfId = cell;
			sfIn = g - cell;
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

	#if defined( SC_RELIEF ) && SC_STEPS > 0
	{
		float k = 1.0 - smoothstep( 2.5, 5.0, length( vViewPosition ) );
		if ( k > 0.0 ) {
			// step into the relief along the view ray, then interpolate the crossing (isotropic look-ups: one tap each)
			vec2 d = sfRot * ( - sfV.xy / max( sfV.z, 0.28 ) ) * sfSign * uSfRelief * k / uSfMetres;
			vec2 ts = vec2( textureSize( map, 0 ) ), tx = sfDx * ts, ty = sfDy * ts;
			float lod = 0.25 * log2( max( dot( tx, tx ), 1e-8 ) * max( dot( ty, ty ), 1e-8 ) );
			float st = 1.0 / float( SC_STEPS ), z = 0.0, h = 1.0 - textureLod( map, sfUv, lod ).a, zp = 0.0, hp = h;
			for ( int i = 0; i < SC_STEPS; i ++ ) {
				if ( h <= z ) break;
				zp = z; hp = h;
				z += st;
				h = 1.0 - textureLod( map, sfUv + d * z, lod ).a;
			}
			float a = hp - zp, b = z - h;
			sfUv += d * mix( zp, z, clamp( a / max( a + b, 1e-4 ), 0.0, 1.0 ) );
		}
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
	#elif defined( SC_CELLS ) || defined( SC_FLOOR ) || defined( SC_RIB )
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
	#ifndef SC_ALBEDO
		sfA.rgb = uSfFlat.rgb;
	#endif
	#ifdef SC_BLEACH
		sfA.rgb = mix( uSfFlat.rgb, sfA.rgb, uSfFlat.a );
	#endif
	vec3 sfBase = sfA.rgb * sfTone;
	#ifdef SC_MASK
		// thicker glaze is deeper and more saturated
		diffuseColor.rgb = mix( uSfJointCol.rgb, pow( uSfTint, vec3( 1.0 + ( sfCell.x - 0.5 ) * uSfTone.x ) ) * uSfFlat.a, sfA.a );
	#endif
	#ifdef SC_PALETTE
		#if SC_PALETTE == 1
			diffuseColor.rgb = uSfPal[ int( mod( sfId.x + sfId.y, 2.0 ) + 0.5 ) ];
		#else
			diffuseColor.rgb = uSfPal[ int( fract( sfCell.x * 7.31 + sfCell.y ) * 3.999 ) ];
		#endif
	#endif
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
	#ifdef SC_PILE
		// looking into the tips the pile is dark, along it light: tiles laid across show as a checkerboard
		{
			vec2 l = vec2( 0.0, 1.0 );
			#if SC_MODE == 6 && defined( SC_QUARTER )
				l = l * sfRot;
			#endif
			#ifdef SC_VARIATION
				l += ( sfNa.rg - 0.5 ) * uSfTone.w;
			#endif
			sfBase *= 1.0 - dot( l, sfV.xy ) * uSfTone.y;
		}
	#endif
	#ifdef SC_WEAR
	{
		float y = vSfWorld.y;
		float up = 1.0 - smoothstep( 0.2, 0.5, abs( vSfWorld.w ) );
		#ifdef SC_VARIATION
			float hands = smoothstep( 0.62, 0.9, sfNa.g * 0.6 + sfNa.b * 0.55 ) * smoothstep( 0.7, 0.95, y ) * smoothstep( 1.55, 1.2, y ) * up;
			sfBase *= 1.0 - 0.055 * hands;
			sfRough *= 1.0 - 0.14 * hands;
			sfBase *= 1.0 - up * step( 0.0, y ) * exp( - max( y, 0.0 ) * 7.0 ) * ( 0.05 + 0.16 * sfNa.r );
		#endif
	}
	#endif
	diffuseColor.rgb *= sfBase;

	#ifdef SC_BOND
		sfSlope = ( vec2( sfN.g, sfN.a ) * 2.0 - 1.0 ) * sfNk * sfSign;
	#else
		sfSlope = ( ( vec2( sfN.g, sfN.a ) * 2.0 - 1.0 ) * sfNk * sfSign ) * sfRot;
	#endif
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

	#ifdef SC_CUSHION
	{
		// a padded panel: domed, falling away towards the seam, a few soft creases where the hide is pulled in
		vec2 c = sfIn * 2.0 - 1.0, a = abs( c );
		vec2 k = a * a; k *= k;
		sfSlope = sfSlope * ( 1.0 + 0.8 * max( k.x, k.y ) ) + c * ( 0.12 + 0.88 * k ) * uSfCushion.x;
		float seam = max( k.x * k.x, k.y * k.y );
		sfOcc *= 1.0 - uSfCushion.y * seam;
	}
	#endif

	#ifdef SC_JOINT
	{
		float w = uSfPanel.w * 0.5;
		vec2 px = max( sfPx, vec2( 1e-6 ) );
		// never thinner than a pixel, then fainter instead
		vec2 c = clamp( ( max( vec2( w ), px * 0.5 ) + px * 0.5 - sfEdge ) / px, 0.0, 1.0 ) * min( vec2( 1.0 ), 2.0 * w / px );
		float j = max( c.x, c.y );
		vec2 bv = clamp( 1.0 - ( sfEdge - w ) / uSfJoint.x, 0.0, 1.0 );
		bv *= bv * ( 1.0 - 0.6 * bv ) * min( vec2( 1.0 ), uSfJoint.x / px );
		sfSlope = mix( sfSlope + sfSide * bv * uSfJoint.y, vec2( 0.0 ), j );
		float near = exp( - max( min( sfEdge.x, sfEdge.y ) - w, 0.0 ) * 90.0 );
		#ifdef SC_TBAR
			// ceiling grid: a painted steel flange stands proud, the tile starts behind a dark reveal
			vec2 r = clamp( ( w + uSfJoint.w - sfEdge ) / px + 0.5, 0.0, 1.0 ) * min( vec2( 1.0 ), 2.0 * ( w + uSfJoint.w ) / px );
			float gap = max( max( r.x, r.y ) - j, 0.0 );
			diffuseColor.rgb = mix( diffuseColor.rgb, uSfJointCol.rgb * 0.16, gap );
			sfOcc *= 1.0 - 0.6 * gap;
		#endif
		diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 - uSfJointCol.a * near ), uSfJointCol.rgb, j );
		sfRough = mix( sfRough, uSfJoint.z, j );
		#ifndef SC_TBAR
			sfOcc *= 1.0 - 0.45 * j * ( 1.0 - uSfJoint.w );
			sfJointMetal = j * uSfJoint.w;
		#endif
	}
	#endif

	#ifdef SC_RIB
		sfSlope = vec2( sfSlope.x * ( 0.4 + 0.6 * sfR.g ) + ( sfR.r * 2.0 - 1.0 ) * 1.004, sfSlope.y );
		sfOcc *= sfR.g;
		diffuseColor.rgb = mix( uSfJointCol.rgb, diffuseColor.rgb * ( 1.0 - uSfRib.w * ( 1.0 - sfR.g ) ), sfR.a );
		sfRough = mix( 0.95, sfRough, sfR.a );
		sfRough = min( 1.0, sfRough + uSfRib.z * smoothstep( 0.08, 0.7, sfFw ) );
	#endif

	#ifdef SC_GRID
	{
		vec2 c = uSfBox.xy, a = ( c - uSfBox.z ) * 0.5;
		vec2 q = ( fract( sfM / c ) - 0.5 ) * c;
		vec2 px = max( sfPx, vec2( 1e-6 ) );
		vec2 o2 = clamp( ( a - abs( q ) ) / px + 0.5, 0.0, 1.0 );
		float open_ = o2.x * o2.y;
		// into the cell: which blade is hit, how deep
		vec2 d = - sfV.xy / sfV.z;
		vec2 t2 = ( a * sign( d ) - clamp( q, - a, a ) ) / ( abs( d ) + 1e-5 ) * sign( d );
		float t = min( t2.x, t2.y ), D = uSfBox.w;
		float w = smoothstep( D * 1.02, D * 0.98, t );
		vec2 nw = t2.x < t2.y ? vec2( - sign( d.x ), 0.0 ) : vec2( 0.0, - sign( d.y ) );
		float depth = min( t, D ) / min( a.x, a.y );
		float ao = 1.0 / ( 1.0 + 0.9 * depth + 0.35 * depth * depth );
		// far away: how often a ray would hit a blade
		float far = smoothstep( 0.08, 0.36, max( px.x / c.x, px.y / c.y ) );
		w = mix( w, clamp( D * ( abs( d.x ) / ( 2.0 * a.x ) + abs( d.y ) / ( 2.0 * a.y ) ), 0.0, 1.0 ), far );
		ao = mix( ao, 0.45, far );
		open_ = mix( open_, 4.0 * a.x * a.y / ( c.x * c.y ), far );
		vec3 inside = mix( uSfJointCol.rgb, diffuseColor.rgb, w );
		diffuseColor.rgb = mix( diffuseColor.rgb, inside, open_ );
		sfSlope = mix( sfSlope, nw * 0.98, open_ * w * ( 1.0 - 0.7 * far ) );
		sfOcc *= mix( 1.0, mix( 0.3, ao, w ), open_ );
		sfRough = mix( sfRough, 0.95, open_ * ( 1.0 - w ) );
		sfJointMetal = - open_ * ( 1.0 - w );
		sfMicro = 0.95;
	}
	#endif
	#ifdef SC_RELIEF
		sfMicro = 0.6;
	#endif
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
	#if defined( SC_RIB ) || defined( SC_GRID ) || defined( SC_RELIEF )
		// no light source reaches the bottom of a recess the shadow map knows nothing about
		reflectedLight.directDiffuse *= mix( 1.0, sfOcc * sfOcc, sfMicro );
		reflectedLight.directSpecular *= mix( 1.0, sfOcc * sfOcc, sfMicro );
	#endif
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
  C.metalnessmap_fragment += `\n#if defined( SC_SURFACE ) && ( defined( SC_JOINT ) || defined( SC_GRID ) )\n\tmetalnessFactor = sfJointMetal < 0.0 ? metalnessFactor * ( 1.0 + sfJointMetal ) : mix( metalnessFactor, 1.0, sfJointMetal );\n#endif\n`;
  C.lights_physical_fragment += FRAG_SHEEN;
  C.lights_fragment_begin += FRAG_LEAF;
  C.aomap_fragment += FRAG_AO;
  C.map_pars_fragment += FRAG_PARS;
})();

// ───────────────────────────── material ─────────────────────────────

export type CellMode = 'cells' | 'parity' | 'planks' | 'flips' | 'panels' | 'herringbone';
const CELL: Record<CellMode, number> = { cells: 1, parity: 2, planks: 3, flips: 4, panels: 5, herringbone: 7 };

type Rgb = THREE.Color;

export interface JointSpec {
  /** Width (m). */
  width: number;
  color: Rgb;
  rough?: number;
  /** Eased edge: width (m) and how far it leans (normal.xy). */
  bevel?: number;
  slope?: number;
  /** 1 = a metal strip fills the joint. */
  metal?: number;
  /** Dirt gathered along it. */
  dirt?: number;
  /** Ceiling grid: the joint is a flange standing proud, this wide a dark reveal (m) on both sides of it. */
  reveal?: number;
}

export interface SurfaceSpec {
  set: SetId;
  /** Second set for faces that look up. */
  floor?: SetId;
  cells?: {
    mode: CellMode; grid: [number, number]; tilt?: number; tone?: number;
    /** Running bond: shift of every other course in cells. */
    bond?: number;
    /** One course of headers every n-th; they are the last `rows` rows of the set. */
    header?: { every: number; rows: number };
    /** Herringbone: length and width of a block (m). */
    block?: [number, number];
  };
  /** A raster of panels over a seamless set: size (m), shift per course (panels). */
  slabs?: {
    size: [number, number]; shift?: number; tilt?: number; tone?: number;
    /** Neighbours mirror each other. */
    book?: boolean;
    /** Every other tile turned by 90°. */
    quarter?: boolean;
    joint?: JointSpec;
    /** Unpatterned rim (m): shows the corner (0, 0) of the set; the pattern then starts at the panel's corner. */
    margin?: number;
    /** Upholstery: how far the panel domes (normal.xy at its edge), darkening in the seam. */
    cushion?: [number, number];
  };
  /** A 1-D profile, running along v. */
  ribs?: {
    profile: RibProfile;
    /** Every rib is a separate piece of the material. */
    split?: boolean;
    tone?: number;
    /** Colour behind open gaps. */
    behind?: Rgb;
    /** Roughness added where the profile is too small to resolve; dirt in the recesses. */
    far?: number;
    dirt?: number;
  };
  /** Open cells: size (m), blade thickness, depth, what lies behind. */
  grid?: { cell: [number, number]; blade: number; depth: number; behind: Rgb };
  /** The set's u axis (grain, brushing) runs along v of the pattern. */
  grain?: boolean;
  /** Depth (m) of the height in the colour map's alpha. */
  relief?: number;
  /** Only the glaze (alpha of the colour map) takes `tint`; `depth` = how much its thickness varies per cell. */
  glaze?: { tint: Rgb; joint: Rgb; depth: number };
  /** One of four colours per cell instead of the material colour. */
  palette?: { pick: 'checker' | 'random'; colors: [Rgb, Rgb, Rgb, Rgb] };
  /** Share of the colour map's contrast that is kept around its mean. */
  keep?: number;
  /** Lean of the pile (brightness), and how much footprints and vacuuming disturb it. */
  pile?: [number, number];
  /** Traces of hands and shoes on walls. */
  wear?: boolean;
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
  /** Parallax steps (0 = off): ribs and height maps. */
  relief?: number;
}

type Uniforms = Record<string, THREE.IUniform>;

const DEFINES = ['SC_SURFACE', 'SC_ALBEDO', 'SC_ORM', 'SC_AO', 'SC_TONE', 'SC_CUT', 'SC_CELLS', 'SC_VARY', 'SC_VARIATION', 'SC_BROAD', 'SC_DETAIL', 'SC_FLOOR', 'SC_RUG', 'SC_LENS', 'SC_LEAF', 'SC_EMIT',
  'SC_STEPS', 'SC_VIEW', 'SC_BOND', 'SC_HEADER', 'SC_BOOK', 'SC_QUARTER', 'SC_MARGIN', 'SC_GRAIN', 'SC_JOINT', 'SC_TBAR', 'SC_CUSHION', 'SC_RIB', 'SC_SPLIT', 'SC_GRID', 'SC_RELIEF', 'SC_MASK', 'SC_PALETTE', 'SC_BLEACH', 'SC_PILE', 'SC_WEAR'] as const;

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
    uSfPanel: { value: new THREE.Vector4(1, 1, 0, 0) }, uSfJoint: { value: new THREE.Vector4(0.001, 0, 0.9, 0) }, uSfJointCol: { value: new THREE.Vector4() },
    uSfTone: { value: new THREE.Vector4() }, uSfFlat: { value: new THREE.Vector4(1, 1, 1, 1) }, uSfTint: { value: new THREE.Color(1, 1, 1) },
    uSfPal: { value: [0, 1, 2, 3].map(() => new THREE.Color(1, 1, 1)) }, uSfRibMap: { value: null }, uSfRib: { value: new THREE.Vector4(1, 0, 0, 0) },
    uSfBox: { value: new THREE.Vector4(1, 1, 0, 1) }, uSfRelief: { value: 0 }, uSfCushion: { value: new THREE.Vector2() },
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

const NO_MAPS: SetTextures = { albedo: null, normal: null, orm: null };

/**
 * Bind a loaded set (and its companions). Returns false when `set` is not in memory: the caller then uses
 * its fallback maps, or (`bare`) the surface keeps its structure (joints, ribs, cells) over the mean colour.
 * `perUnit` = metres per UV unit of the geometry; `scale` = metres one repeat should cover instead of the
 * authored size (uvScale overrides), 0 = authored. All sizes of the spec are metres at life size: to stretch the
 * whole pattern, pass 1 / stretch as `perUnit`.
 */
export function bindSurface(m: SurfaceMaterial, spec: SurfaceSpec, tier: SurfaceTier, clone: CloneTexture, perUnit = 1, scale = 0, bare = false): boolean {
  let t = setTextures(spec.set);
  const rug = spec.rug ? setTextures(spec.rug) : null;
  if (spec.rug && !rug) return false;
  if (!t && !bare) return false;
  const loaded = t !== null;
  t ??= NO_MAPS;
  const info = setInfo(spec.set);
  const [mu, mv] = scale > 0 ? [scale, (scale * info.metres[1]) / info.metres[0]] : info.metres;
  const ru = (perUnit * (spec.unit?.[0] ?? 1)) / mu;
  const rv = (perUnit * (spec.unit?.[1] ?? 1)) / mv;
  const D = (m.defines ??= {}) as Record<string, string | number>;
  for (const k of DEFINES) delete D[k];
  D.SC_SURFACE = '';
  const u = m.scUniforms;
  const color = rug ? rug.albedo : t.albedo;
  const share = info.share ?? spec.set;
  const own = (x: THREE.Texture | null, id: SetId, u1 = ru, v1 = rv): THREE.Texture | null => {
    const c = clone(x, u1, v1);
    if (c && x !== FLAT_NORMAL) trackClone(id, c);
    return c;
  };
  m.map = rug ? own(rug.albedo, spec.rug!, 1, 1) : own(t.albedo, spec.set);
  m.normalMap = own(t.normal ?? FLAT_NORMAL, info.maps.includes('normal') ? spec.set : share);
  m.roughnessMap = own(t.orm, info.maps.includes('orm') ? spec.set : share);
  m.aoMap = null;
  m.metalnessMap = null;
  m.emissiveMap = null;
  if (color) D.SC_ALBEDO = '';
  if (t.orm) D.SC_ORM = '';
  if (t.orm && info.ao) D[info.occ === 'tone' ? 'SC_TONE' : 'SC_AO'] = '';
  if (loaded) (u.uSfRough.value as THREE.Vector2).fromArray(info.rough);
  else (u.uSfRough.value as THREE.Vector2).set(info.rough[0] + info.rough[1] / 2, 0);
  (u.uSfOcc.value as THREE.Vector2).fromArray(info.ao ?? [1, 0]);
  (u.uSfMetres.value as THREE.Vector2).set(mu, mv);
  u.uSfNorm.value = 1 / info.gain;
  hue(spec.rug ?? spec.set, u.uSfHue.value as THREE.Vector4);
  if (spec.cells) {
    D.SC_CELLS = CELL[spec.cells.mode];
    (u.uSfGrid.value as THREE.Vector2).fromArray(spec.cells.grid);
    (u.uSfCell.value as THREE.Vector2).set(spec.cells.tilt ?? 0, spec.cells.tone ?? 0);
  } else (u.uSfCell.value as THREE.Vector2).set(spec.slabs?.tilt ?? 0, spec.slabs?.tone ?? spec.ribs?.tone ?? 0);
  bindStructure(D, u, spec, tier, info);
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

/** Patterns and colour rules the shader draws itself. */
function bindStructure(D: Record<string, string | number>, u: Uniforms, spec: SurfaceSpec, tier: SurfaceTier, info: SetInfo): void {
  const v4 = (n: string): THREE.Vector4 => u[n].value as THREE.Vector4;
  const steps = tier.relief ?? 0;
  const c = spec.cells;
  const l = spec.slabs;
  const panel = v4('uSfPanel').set(1, 1, 0, 0);
  const joint = v4('uSfJointCol').set(0, 0, 0, 0);
  const tone = v4('uSfTone').set(spec.glaze?.depth ?? 0, spec.pile?.[0] ?? 0, 0, spec.pile?.[1] ?? 0);
  const [r0, g0, b0] = info.maps.includes('albedo') ? info.mean : [1, 1, 1];
  v4('uSfFlat').set(r0, g0, b0, spec.keep ?? 1);
  if (c?.bond) {
    D.SC_BOND = '';
    panel.z = c.bond;
    if (c.header) {
      D.SC_HEADER = '';
      tone.z = c.header.every;
      tone.w = c.header.rows;
    }
  }
  if (c?.block) panel.set(c.block[0], c.block[1], 0, 0);
  if (l) {
    D.SC_CELLS = 6;
    panel.set(l.size[0], l.size[1], l.shift ?? 0, l.joint?.width ?? 0);
    if (l.book) D.SC_BOOK = '';
    if (l.quarter) D.SC_QUARTER = '';
    if (l.margin) {
      D.SC_MARGIN = '';
      tone.z = l.margin;
    }
    if (l.joint) {
      const j = l.joint;
      D.SC_JOINT = '';
      joint.set(j.color.r, j.color.g, j.color.b, j.dirt ?? 0);
      if (j.reveal) D.SC_TBAR = '';
      v4('uSfJoint').set(j.bevel ?? 0.001, j.slope ?? 0.35, j.rough ?? 0.9, j.reveal ?? j.metal ?? 0);
    }
    if (l.cushion) {
      D.SC_CUSHION = '';
      (u.uSfCushion.value as THREE.Vector2).fromArray(l.cushion);
    }
  }
  if (spec.grain) D.SC_GRAIN = '';
  if (spec.ribs) {
    const r = ribTexture(spec.ribs.profile);
    D.SC_RIB = '';
    if (spec.ribs.split) D.SC_SPLIT = '';
    u.uSfRibMap.value = r.texture;
    v4('uSfRib').set(r.period, r.depth, spec.ribs.far ?? 0.1, spec.ribs.dirt ?? 0);
    const b = spec.ribs.behind;
    if (b) joint.set(b.r, b.g, b.b, 0);
    if (steps) D.SC_VIEW = '';
  }
  if (spec.grid) {
    const g = spec.grid;
    D.SC_GRID = '';
    D.SC_VIEW = '';
    v4('uSfBox').set(g.cell[0], g.cell[1], g.blade, g.depth);
    joint.set(g.behind.r, g.behind.g, g.behind.b, 0);
  }
  if (spec.relief && steps && D.SC_ALBEDO !== undefined) {
    D.SC_RELIEF = '';
    D.SC_VIEW = '';
    u.uSfRelief.value = spec.relief;
  }
  if (spec.ribs || D.SC_RELIEF !== undefined) D.SC_STEPS = steps;
  if (spec.glaze) {
    D.SC_MASK = '';
    (u.uSfTint.value as THREE.Color).copy(spec.glaze.tint);
    joint.set(spec.glaze.joint.r, spec.glaze.joint.g, spec.glaze.joint.b, joint.w);
    // the glaze is authored a little below white: its mean becomes the tint
    v4('uSfFlat').w = D.SC_ALBEDO !== undefined ? 1 / Math.max(0.3, g0) : 1;
  }
  if (spec.palette) {
    D.SC_PALETTE = spec.palette.pick === 'checker' ? 1 : 2;
    spec.palette.colors.forEach((x, i) => (u.uSfPal.value as THREE.Color[])[i].copy(x));
  }
  if (spec.keep !== undefined) D.SC_BLEACH = '';
  if (spec.pile) {
    D.SC_PILE = '';
    D.SC_VIEW = '';
  }
  if (spec.wear) D.SC_WEAR = '';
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
