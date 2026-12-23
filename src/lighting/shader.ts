/**
 * Shading with baked light: every lit material of a level is replaced by a variant that adds
 *   - baked diffuse (lightmap / vertex stream / light volume, L0 + L1, bent by the bumped normal),
 *   - analytic occlusion and soft shadow of the nearest props,
 *   - box-projected prefiltered reflection probes, scaled by the local baked light,
 *   - percentage-closer soft shadows for the sun.
 *
 * A variant inherits from its material (`Object.create`): textures, colours, flags and existing
 * onBeforeCompile patches stay live, so tier switches and animated materials keep working. All variants share
 * one set of uniforms (`GI`), swapped per level.
 *
 * Fragment samplers added: lightmap 2 (or volume 2, or none for vertex light) + probes 1 + shadow tiles 1.
 * Cost on an M1 at 2.8 MP: baked diffuse ≈ 0.2 ms, probes ≈ 0.5 ms (4 fetches), sun ≈ 0.4 ms (8 cheap fetches
 * decide "all lit / all dark" for ~90 % of the pixels, only penumbrae take the 16 filtered ones), occluders
 * ≈ 0.15 ms each where they matter (distance early-out).
 */
import * as THREE from 'three';
import { SHOCK, SHOCK_PARS, SHOCK_VERT } from '../render/shock';
import { translucencyOf } from './translucency';

export const MAX_OCCLUDERS = 8;
/** Zones + one for the whole level. */
export const MAX_PROBES = 10;

const v4s = (n: number): Float32Array => new Float32Array(n * 4);

function dummy3D(): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, 1);
  t.needsUpdate = true;
  return t;
}
function dummy2D(v: number[]): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array(v), 1, 1);
  t.needsUpdate = true;
  return t;
}
function dummyArray(): THREE.DataArrayTexture {
  const t = new THREE.DataArrayTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, 1);
  t.needsUpdate = true;
  return t;
}

export const DUMMY = { d2: dummy2D([128, 128, 128, 255]), tiles: dummy2D([255, 255, 255, 255]), d3: dummy3D(), arr: dummyArray() };

/** Uniforms shared by all variants. Values are replaced, never the objects. */
export const GI = {
  scLm0: { value: DUMMY.d2 as THREE.Texture },
  scLm1: { value: DUMMY.d2 as THREE.Texture },
  scVol0: { value: DUMMY.d3 as THREE.Texture },
  scVol1: { value: DUMMY.d3 as THREE.Texture },
  scVolMin: { value: new THREE.Vector3() },
  scVolInv: { value: new THREE.Vector3(1, 1, 1) },
  /** Half a cell in texture space; w = cell size (m). */
  scVolHalf: { value: new THREE.Vector4(0.5, 0.5, 0.5, 0.5) },
  scProbes: { value: DUMMY.arr as THREE.Texture },
  /** x = size of mip 0, y = specular mips − 1, z = number of probes, w = irradiance mip. */
  scProbeInfo: { value: new THREE.Vector4(1, 0, 0, 0) },
  scZoneMin: { value: v4s(MAX_PROBES) },
  scZoneMax: { value: v4s(MAX_PROBES) },
  scZonePos: { value: v4s(MAX_PROBES) },
  /** Per occluder: three rows of world → local (metres), then half extents + shape. */
  scOcc: { value: v4s(MAX_OCCLUDERS * 4) },
  /** x = bounding radius, y = strength. */
  scOccR: { value: v4s(MAX_OCCLUDERS) },
  scOccCount: { value: 0 },
  scSunTiles: { value: DUMMY.tiles as THREE.Texture },
  scSunMatrix: { value: new THREE.Matrix4() },
  scSunDir: { value: new THREE.Vector3(0, 1, 0) },
  scSunRight: { value: new THREE.Vector3(1, 0, 0) },
  scSunUp: { value: new THREE.Vector3(0, 0, 1) },
  /** Extents of the shadow volume (m): width, height, depth; w = tan(angular radius). */
  scSunSize: { value: new THREE.Vector4(1, 1, 1, 0.01) },
  /** x = map size, y = metres per texel, z = PCF taps (0 = off). */
  scSunMap: { value: new THREE.Vector4(1, 1, 0, 0) },
  /** Changes every rendered frame: decorrelates the sampling noise for the temporal filter. */
  scNoise: { value: 0 },
};

export type VariantKind = 1 | 2 | 3;
export const KIND_LIGHTMAP: VariantKind = 1;
export const KIND_VERTEX: VariantKind = 2;
export const KIND_VOLUME: VariantKind = 3;

/** Clearcoat, 16 PCF taps…: set per tier. Part of the program key. */
let shadowTaps = 16;
export function setShadowTaps(n: number): void {
  shadowTaps = n;
}

// ───────────────────────────── GLSL ─────────────────────────────

const PARS = /* glsl */ `
#ifdef SC_GI
#if SC_GI == 1
  uniform highp sampler2D scLm0;
  uniform sampler2D scLm1;
  varying highp vec2 vScUv;
#elif SC_GI == 2
  varying vec3 vScL0;
  varying vec3 vScL1;
#else
  uniform highp sampler3D scVol0;
  uniform highp sampler3D scVol1;
  uniform vec3 scVolMin;
  uniform vec3 scVolInv;
  uniform vec4 scVolHalf;
#endif
uniform highp sampler2DArray scProbes;
uniform vec4 scProbeInfo;
uniform vec4 scZoneMin[ ${MAX_PROBES} ];
uniform vec4 scZoneMax[ ${MAX_PROBES} ];
uniform vec4 scZonePos[ ${MAX_PROBES} ];
uniform vec4 scOcc[ ${MAX_OCCLUDERS * 4} ];
uniform vec4 scOccR[ ${MAX_OCCLUDERS} ];
uniform int scOccCount;
uniform float scNoise;

vec3 giWorldPos() {
  return ( ( vec4( - vViewPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
}
vec3 giToWorld( vec3 v ) {
  return normalize( ( vec4( v, 0.0 ) * viewMatrix ).xyz );
}
float giLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }

/* ── occlusion by props ─────────────────────────────────────────────────────────────────────── */

// signed contribution of one polygon edge to the vector form factor (Hill & Heitz fit)
vec3 giEdge( vec3 a, vec3 b ) {
  float x = dot( a, b );
  float y = abs( x );
  float p = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;
  float q = 3.4175940 + ( 4.1616724 + y ) * y;
  float v = p / q;
  float t = x > 0.0 ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;
  return cross( a, b ) * t;
}

/**
 * Share of the light arriving at p that prop i blocks. The light is modelled as a cosine lobe around
 * 'axis' (the surface normal for diffuse surroundings, the mean light direction when light is
 * directional), squeezed by s: 1 = whole hemisphere, small = a lamp. The box silhouette (6 corners)
 * is integrated exactly; the horizon is handled like a sphere of the same form factor.
 */
float giBlock( int i, vec3 p, vec3 axis, float s ) {
  vec4 r0 = scOcc[ i * 4 ], r1 = scOcc[ i * 4 + 1 ], r2 = scOcc[ i * 4 + 2 ], h = scOcc[ i * 4 + 3 ];
  vec3 q = vec3( dot( r0.xyz, p ) + r0.w, dot( r1.xyz, p ) + r1.w, dot( r2.xyz, p ) + r2.w );
  vec3 z = vec3( dot( r0.xyz, axis ), dot( r1.xyz, axis ), dot( r2.xyz, axis ) );
  vec3 x = normalize( abs( z.y ) < 0.9 ? cross( vec3( 0.0, 1.0, 0.0 ), z ) : cross( vec3( 1.0, 0.0, 0.0 ), z ) );
  vec3 y = cross( z, x );
  vec3 F;
  if ( h.w > 1.5 ) {
    // sphere
    float d2 = dot( q, q );
    float r = h.x;
    if ( d2 < r * r * 1.03 ) return 0.0;
    vec3 w = - q * inversesqrt( d2 );
    vec3 l = vec3( dot( w, x ) / s, dot( w, y ) / s, dot( w, z ) );
    float il = inversesqrt( dot( l, l ) );
    float f = r * r / d2 * il * il * il / ( s * s );
    F = l * il * min( f, 1.0 );
  } else {
    vec3 e = h.xyz;
    if ( h.w > 0.5 ) {
      // upright cylinder: a box that always faces the receiver
      float d = length( q.xz );
      vec2 c = d > 1e-4 ? q.xz / d : vec2( 1.0, 0.0 );
      q = vec3( d, q.y, 0.0 );
      x.xz = vec2( dot( x.xz, c ), dot( x.xz, vec2( - c.y, c.x ) ) );
      y.xz = vec2( dot( y.xz, c ), dot( y.xz, vec2( - c.y, c.x ) ) );
      z.xz = vec2( dot( z.xz, c ), dot( z.xz, vec2( - c.y, c.x ) ) );
      e.z *= 0.82;
    }
    vec3 sg = vec3( q.x < 0.0 ? - 1.0 : 1.0, q.y < 0.0 ? - 1.0 : 1.0, q.z < 0.0 ? - 1.0 : 1.0 );
    bvec3 vis = greaterThan( abs( q ), e );
    #if SC_GI == 3
      // the prop's own surface (and whatever it stands in) does not shade itself
      if ( all( lessThan( abs( q ), e * 1.03 + 0.004 ) ) ) return 0.0;
    #else
      if ( ! any( vis ) ) return 1.0;
    #endif
    e *= sg;
    // corners of the silhouette, going round; faces that are not visible collapse onto the near corner
    vec3 n0 = e - q;
    vec3 c0 = vec3( e.x, e.y, - e.z ) - q;
    vec3 c1 = vis.x ? vec3( e.x, - e.y, - e.z ) - q : n0;
    vec3 c2 = vec3( e.x, - e.y, e.z ) - q;
    vec3 c3 = vis.z ? vec3( - e.x, - e.y, e.z ) - q : n0;
    vec3 c4 = vec3( - e.x, e.y, e.z ) - q;
    vec3 c5 = vis.y ? vec3( - e.x, e.y, - e.z ) - q : n0;
    float k = 1.0 / s;
    c0 = normalize( vec3( dot( c0, x ) * k, dot( c0, y ) * k, dot( c0, z ) ) );
    c1 = normalize( vec3( dot( c1, x ) * k, dot( c1, y ) * k, dot( c1, z ) ) );
    c2 = normalize( vec3( dot( c2, x ) * k, dot( c2, y ) * k, dot( c2, z ) ) );
    c3 = normalize( vec3( dot( c3, x ) * k, dot( c3, y ) * k, dot( c3, z ) ) );
    c4 = normalize( vec3( dot( c4, x ) * k, dot( c4, y ) * k, dot( c4, z ) ) );
    c5 = normalize( vec3( dot( c5, x ) * k, dot( c5, y ) * k, dot( c5, z ) ) );
    F = giEdge( c0, c1 ) + giEdge( c1, c2 ) + giEdge( c2, c3 ) + giEdge( c3, c4 ) + giEdge( c4, c5 ) + giEdge( c5, c0 );
    F *= sg.x * sg.y * sg.z;
  }
  float len = length( F );
  return clamp( ( len * len + F.z ) / ( len + 1.0 ), 0.0, 1.0 );
}

float giOcclusion( vec3 p, vec3 n, vec3 L1 ) {
  float a = length( L1 );
  // directionality 2/3 = an evenly lit hemisphere; more = a lamp or window dominates
  float t = smoothstep( 0.35, 0.68, a );
  vec3 axis = normalize( mix( n, L1 / max( a, 1e-3 ), t ) + n * 1e-3 );
  float s = clamp( 3.0 * ( 1.0 - a ), 0.16, 1.0 );
  float vis = 1.0;
  for ( int i = 0; i < ${MAX_OCCLUDERS}; i ++ ) {
    if ( i >= scOccCount ) break;
    vec4 R = scOccR[ i ];
    vec3 d = vec3( dot( scOcc[ i * 4 ].xyz, p ) + scOcc[ i * 4 ].w, dot( scOcc[ i * 4 + 1 ].xyz, p ) + scOcc[ i * 4 + 1 ].w, dot( scOcc[ i * 4 + 2 ].xyz, p ) + scOcc[ i * 4 + 2 ].w );
    float x = dot( d, d ) / ( R.x * R.x );
    if ( x > 90.0 ) continue;
    vis *= 1.0 - giBlock( i, p, axis, s ) * R.y * smoothstep( 90.0, 40.0, x );
  }
  // a little more than physical: where a prop stands or hovers is the main depth cue of the game
  return pow( vis, 1.5 );
}

/* ── reflection probes ──────────────────────────────────────────────────────────────────────── */

vec2 giOct( vec3 v ) {
  v /= abs( v.x ) + abs( v.y ) + abs( v.z );
  vec2 e = v.y >= 0.0 ? v.xz : ( 1.0 - abs( v.zx ) ) * vec2( v.x >= 0.0 ? 1.0 : - 1.0, v.z >= 0.0 ? 1.0 : - 1.0 );
  return e * 0.5 + 0.5;
}
// every mip has a one-texel border with the wrapped content, so bilinear filtering has no seam
vec3 giProbeMip( vec2 o, float mip, float layer ) {
  float size = scProbeInfo.x * exp2( - mip );
  return textureLod( scProbes, vec3( ( o * ( size - 2.0 ) + 1.0 ) / size, layer ), mip ).rgb;
}
vec3 giProbeLod( vec3 dir, float lod, float layer ) {
  vec2 o = giOct( dir );
  float m = floor( lod );
  float f = lod - m;
  vec3 c = giProbeMip( o, m, layer );
  return f > 0.02 ? mix( c, giProbeMip( o, m + 1.0, layer ), f ) : c;
}
float giRoughToLod( float r ) { return scProbeInfo.y * r * ( 2.0 - r ); }

struct ScZones { int a; int b; float w; };

// the two innermost zones at p and the share of the first
ScZones giFindZones( vec3 p ) {
  ScZones z = ScZones( int( scProbeInfo.z ) - 1, - 1, 1.0 );
  float rem = 1.0, wa = 0.0, wb = 0.0;
  for ( int i = 0; i < ${MAX_PROBES}; i ++ ) {
    if ( float( i ) >= scProbeInfo.z || rem < 0.02 ) break;
    vec3 d = min( p - scZoneMin[ i ].xyz, scZoneMax[ i ].xyz - p );
    float w = float( i ) >= scProbeInfo.z - 1.0 ? rem : rem * clamp( min( d.x, min( d.y, d.z ) ) * 2.5 + 0.6, 0.0, 1.0 );
    if ( w > 0.02 ) {
      if ( wa == 0.0 ) { z.a = i; wa = w; }
      else if ( wb == 0.0 ) { z.b = i; wb = w; }
    }
    rem -= w;
  }
  z.w = wb > 0.0 ? wa / ( wa + wb ) : 1.0;
  return z;
}

vec3 giParallax( vec3 p, vec3 r, int i, float rough ) {
  vec3 a = ( scZoneMin[ i ].xyz - p ) / r;
  vec3 b = ( scZoneMax[ i ].xyz - p ) / r;
  vec3 m = max( a, b );
  float t = max( min( m.x, min( m.y, m.z ) ), 0.0 );
  vec3 hit = p + r * t - scZonePos[ i ].xyz;
  // blurry reflections come from everywhere: the exact hit point matters less
  return normalize( mix( hit, r * length( hit ), rough * rough * 0.6 ) );
}

vec3 giReflection( ScZones z, vec3 p, vec3 r, float rough ) {
  float lod = giRoughToLod( rough );
  vec3 c = giProbeLod( giParallax( p, r, z.a, rough ), lod, float( z.a ) );
  if ( z.b >= 0 ) c = mix( giProbeLod( giParallax( p, r, z.b, rough ), lod, float( z.b ) ), c, z.w );
  return c;
}
vec3 giProbeIrradiance( ScZones z, vec3 n ) {
  vec2 o = giOct( n );
  vec3 c = giProbeMip( o, scProbeInfo.w, float( z.a ) );
  if ( z.b >= 0 ) c = mix( giProbeMip( o, scProbeInfo.w, float( z.b ) ), c, z.w );
  return c;
}
#endif
`;

const VERT_PARS = /* glsl */ `
#if SC_GI == 1
  #ifndef USE_UV1
    attribute vec2 uv1;
  #endif
  varying highp vec2 vScUv;
#elif SC_GI == 2
  attribute vec4 scL0;
  attribute vec4 scL1;
  varying vec3 vScL0;
  varying vec3 vScL1;
#endif
`;

const VERT_MAIN = /* glsl */ `
#if SC_GI == 1
  vScUv = uv1;
#elif SC_GI == 2
  vScL0 = scL0.rgb;
  vScL1 = scL1.xyz;
#endif
`;

/** Replaces `lights_fragment_maps`: all indirect light. */
const MAPS = /* glsl */ `
#if defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
  vec3 giP = giWorldPos();
  vec3 giN = giToWorld( geometryNormal );
  vec3 giNf = giToWorld( nonPerturbedNormal );
  #ifdef FLAT_SHADED
    vec3 giNg = giNf;
  #else
    vec3 giNg = giToWorld( normalize( vNormal ) ); // the side the light was baked for
  #endif
  #if SC_GI == 1
    vec3 giL = texture2D( scLm0, vScUv ).rgb;
    vec3 giD = texture2D( scLm1, vScUv ).rgb * 2.0 - 1.0039;
  #elif SC_GI == 2
    vec3 giL = max( vScL0, vec3( 0.0 ) );
    vec3 giD = vScL1;
  #else
    vec3 giQ = clamp( ( giP + giNf * scVolHalf.w - scVolMin ) * scVolInv, scVolHalf.xyz, 1.0 - scVolHalf.xyz );
    vec3 giL = texture( scVol0, giQ ).rgb;
    vec3 giD = texture( scVol1, giQ ).rgb * 2.0 - 1.0039;
  #endif
  #if SC_GI == 3
  {
    // L1 → irradiance without negative lobes (Geomerics)
    float r = min( length( giD ), 0.98 );
    float c = dot( giD / max( r, 1e-3 ), giN );
    float a = ( 1.0 - r ) / ( 1.0 + r );
    float e = 1.0 + 2.0 * r;
    float front = a + ( 1.0 - a ) * ( e + 1.0 ) * pow( max( 0.5 + 0.5 * c, 1e-4 ), e );
    #ifdef SC_TRANS
      front = mix( front, a + ( 1.0 - a ) * ( e + 1.0 ) * pow( max( 0.5 - 0.5 * c, 1e-4 ), e ), SC_TRANS );
    #endif
    giL *= front;
  }
  #else
  {
    // sheets show the same light on both sides (that is what is baked): bumps bend it on the side it was baked for
    vec3 giNb = dot( giN, giNg ) < 0.0 ? - giN : giN;
    float k = 1.25;
    giL *= clamp( ( 1.0 + k * dot( giD, giNb ) ) / max( 1.0 + k * dot( giD, giNg ), 0.25 ), 0.0, 2.5 );
    #if defined( SC_LEAF ) && defined( SC_TRANS )
      // a leaf passes about as much light as it reflects, and what comes through is yellower: the baked mean of both
      // sides counts once for each way
      giL *= vec3( 1.5, 1.55, 1.0 );
    #endif
  }
  #endif
  float giOccl = giOcclusion( giP, giNf, giD );
  giL *= giOccl;
  iblIrradiance += PI * giL;
  if ( scProbeInfo.z > 0.5 ) {
    ScZones giZ = giFindZones( giP );
    vec3 giV = giToWorld( geometryViewDir );
    float giRough = material.roughness;
    vec3 giR = reflect( - giV, giN );
    giR = normalize( mix( giR, giN, pow4( giRough ) ) );
    // a dark corner must not mirror the bright middle of the room; clear reflections show it as it is
    float giFit = mix( 1.0, clamp( ( giLum( giL ) + 0.004 ) / ( giLum( giProbeIrradiance( giZ, giN ) ) + 0.004 ), 0.0, 2.0 ), smoothstep( 0.06, 0.45, giRough ) );
    float giSo = computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), giOccl, giRough );
    radiance += giReflection( giZ, giP, giR, giRough ) * giFit * giSo;
    #ifdef USE_CLEARCOAT
      vec3 giNc = giToWorld( geometryClearcoatNormal );
      clearcoatRadiance += giReflection( giZ, giP, reflect( - giV, giNc ), material.clearcoatRoughness ) * giSo;
    #endif
  } else {
    // while the probes themselves are captured: the surroundings are as bright as here
    radiance += giL;
    #ifdef USE_CLEARCOAT
      clearcoatRadiance += giL;
    #endif
  }
#endif
`;

/** Appended to `shadowmap_pars_fragment`. */
const SUN_PARS = /* glsl */ `
#if defined( SC_GI ) && defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
uniform highp sampler2D scSunTiles;   // nearest and farthest depth of every 4×4 texels, 16 bit each
uniform mat4 scSunMatrix;
uniform vec3 scSunDir;
uniform vec3 scSunRight;
uniform vec3 scSunUp;
uniform vec4 scSunSize;
uniform vec4 scSunMap;

float giSunShadow( sampler2DShadow map, vec3 viewNormal ) {
  vec3 n = giToWorld( viewNormal );
  float nt = dot( n, scSunDir );
  if ( nt <= 0.0 ) return 0.0;
  float texel = scSunMap.y;
  vec3 p = giWorldPos() + n * ( 0.004 + texel * ( 0.7 + 0.8 * ( 1.0 - nt ) ) );
  vec3 c = ( scSunMatrix * vec4( p, 1.0 ) ).xyz;
  if ( any( greaterThan( abs( c.xy - 0.5 ), vec2( 0.4995 ) ) ) || c.z >= 1.0 ) return 1.0;
  // how depth changes across the map on this surface: every tap is compared with its own plane depth
  vec2 g = vec2( dot( n, scSunRight ) * scSunSize.x, dot( n, scSunUp ) * scSunSize.y ) / ( max( nt, 0.12 ) * scSunSize.z );
  float phi = fract( 52.9829189 * fract( dot( gl_FragCoord.xy + 5.588238 * scNoise, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853;
  vec2 toUv = 1.0 / scSunSize.xy;
  float bias = 0.0025 / scSunSize.z;
  #if SC_TAPS > 5
    // 1. who is in the way? looks at whole 4×4 tiles, so 8 taps cover the widest penumbra
    float reach = clamp( 11.0 * scSunSize.w, 3.0 * texel, 0.4 );
    float tileSlack = ( abs( g.x ) * toUv.x + abs( g.y ) * toUv.y ) * texel * 3.0 + bias;
    float sum = 0.0, cnt = 0.0, dark = 0.0;
    float cs = cos( phi ), sn = sin( phi );
    mat2 rot = mat2( cs, sn, - sn, cs );
    for ( int i = 0; i < 8; i ++ ) {
      float fi = float( i );
      float th = fi * 2.3999632;
      vec2 o = rot * vec2( cos( th ), sin( th ) ) * sqrt( ( fi + 0.5 ) / 8.0 ) * reach * toUv;
      vec4 t = textureLod( scSunTiles, c.xy + o, 0.0 ) * 255.0;
      vec2 d = ( t.xz * 256.0 + t.yw ) / 65535.0;
      float zr = c.z + dot( g, o );
      if ( d.x < zr - tileSlack ) { sum += zr - d.x; cnt += 1.0; }
      if ( d.y < zr - tileSlack ) dark += 1.0;
    }
    if ( cnt < 0.5 ) return 1.0;
    if ( dark > 7.5 ) return 0.0;
    float dist = sum / cnt * scSunSize.z;
    float r = clamp( dist * scSunSize.w, 1.1 * texel, reach );
    float lit = 0.0;
    // far away a penumbra is a few pixels wide: half of the taps do
    int taps = vViewPosition.z > 16.0 ? ( SC_TAPS + 1 ) / 2 : SC_TAPS;
    for ( int i = 0; i < SC_TAPS; i ++ ) {
      if ( i >= taps ) break;
      float fi = float( i );
      float th = fi * 2.3999632;
      vec2 o = rot * vec2( cos( th ), sin( th ) ) * sqrt( ( fi + 0.5 ) / float( taps ) ) * r * toUv;
      lit += textureLod( map, vec3( c.xy + o, c.z + dot( g, o ) - bias ), 0.0 );
    }
    return lit / float( taps );
  #else
    float lit = 0.0;
    for ( int i = 0; i < 5; i ++ ) {
      float fi = float( i );
      float th = fi * 2.3999632 + phi;
      vec2 o = vec2( cos( th ), sin( th ) ) * sqrt( ( fi + 0.5 ) / 5.0 ) * texel * 1.8 * toUv;
      lit += textureLod( map, vec3( c.xy + o, c.z + dot( g, o ) - bias ), 0.0 );
    }
    return lit * 0.2;
  #endif
}
#endif
`;

/** Sunlight from behind through leaves, curtains, paper: colour deepens on the way through. */
const SUN_THROUGH = /* glsl */ `
#if defined( SC_TRANS ) && defined( SC_GI ) && defined( USE_SHADOWMAP ) && defined( RE_Direct ) && NUM_DIR_LIGHT_SHADOWS > 0
{
  DirectionalLight scSun = directionalLights[ 0 ];
  float scNl = - dot( nonPerturbedNormal, scSun.direction );
  if ( scNl > 0.0 ) {
    float scLit = receiveShadow ? giSunShadow( directionalShadowMap[ 0 ], - nonPerturbedNormal ) : 1.0;
    float scMax = max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) );
    vec3 scThrough = diffuseColor.rgb * ( 0.5 + 0.5 * diffuseColor.rgb / max( scMax, 1e-4 ) );
    // sheets are never quite flat: the light spreads over more angles than Lambert's cosine
    reflectedLight.directDiffuse += scThrough * scSun.color * ( RECIPROCAL_PI * SC_TRANS * scLit * ( 0.25 + 0.75 * scNl ) );
  }
}
#endif
`;

let lightsBegin: string | null = null;
/** three's light loop with its shadow lookup for directional lights exchanged. */
function patchedLights(): string {
  if (lightsBegin !== null) return lightsBegin;
  const src = THREE.ShaderChunk.lights_fragment_begin;
  const re = /getShadow\( directionalShadowMap\[ i \],[^;?]*vDirectionalShadowCoord\[ i \] \)/;
  if (!re.test(src)) console.warn('[lighting] three.js changed its shadow lookup: using the built-in filter');
  lightsBegin = `${src.replace(re, 'giSunShadow( directionalShadowMap[ i ], nonPerturbedNormal )')}\n${SUN_THROUGH}`;
  return lightsBegin;
}

// ───────────────────────────── material variants ─────────────────────────────

type Shader = THREE.WebGLProgramParametersWithUniforms;
const BASE = Symbol('scBase');
type Variant = THREE.MeshStandardMaterial & { [BASE]?: THREE.Material; userData: Record<string, unknown> };

let nextId = 0x40000000; // far away from three's own counter (ids only order and compare materials)

/** The material a variant was made from (or `m` itself). */
export function baseMaterial<T extends THREE.Material>(m: T): T {
  return ((m as unknown as Variant)[BASE] as unknown as T) ?? m;
}

export interface VariantOptions {
  /** Overrides emissiveIntensity (0 switches fake self-illumination off). */
  emissiveIntensity?: number;
  emissive?: THREE.Color;
  /** Another side than the material's own (one half of a two-sided transparent thing). */
  side?: THREE.Side;
  name?: string;
}

/** Baked-light version of a standard / physical material. The caller owns it: dispose() when done. */
export function makeVariant(source: THREE.Material, kind: VariantKind, opts: VariantOptions = {}): THREE.Material {
  const base = baseMaterial(source) as THREE.MeshStandardMaterial;
  const v = Object.create(base) as Variant;
  let local = 0;
  const own = (k: string, value: unknown): void => void Object.defineProperty(v, k, { value, writable: true, enumerable: true, configurable: true });
  own('id', nextId++);
  own('uuid', THREE.MathUtils.generateUUID());
  own('_listeners', undefined);
  (v as unknown as Record<symbol, unknown>)[BASE] = base;
  Object.defineProperty(v, 'version', { get: () => base.version + local, set: (n: number) => { local = n - base.version; }, enumerable: true });
  if (opts.emissiveIntensity !== undefined) own('emissiveIntensity', opts.emissiveIntensity);
  if (opts.emissive) own('emissive', opts.emissive);
  if (opts.side !== undefined) own('side', opts.side);
  const taps = (): number => shadowTaps;
  const trans = translucencyOf(base);
  own('onBeforeCompile', (shader: Shader, renderer: THREE.WebGLRenderer) => {
    base.onBeforeCompile(shader, renderer);
    patchShader(shader, kind, taps(), trans);
  });
  own('customProgramCacheKey', () => `${base.customProgramCacheKey()}|scgi${kind}|${taps()}|${trans}`);
  return v;
}

function patchShader(s: Shader, kind: VariantKind, taps: number, trans: number): void {
  for (const [k, u] of Object.entries(GI)) s.uniforms[k] = u as THREE.IUniform;
  const def = `#define SC_GI ${kind}\n#define SC_TAPS ${taps}\n${trans > 0 ? `#define SC_TRANS ${trans.toFixed(3)}\n` : ''}`;
  s.vertexShader = def + s.vertexShader
    .replace('#include <uv_pars_vertex>', `#include <uv_pars_vertex>\n${VERT_PARS}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_MAIN}`);
  if (trans > 0 && kind === KIND_VERTEX) { // thin things that stand still tremble when something heavy lands near them
    Object.assign(s.uniforms, SHOCK);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${SHOCK_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${SHOCK_VERT}`);
  }
  s.fragmentShader = def + s.fragmentShader
    .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${PARS}`)
    .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SUN_PARS}`)
    .replace('#include <lights_fragment_begin>', patchedLights())
    .replace('#include <lights_fragment_maps>', MAPS);
}
