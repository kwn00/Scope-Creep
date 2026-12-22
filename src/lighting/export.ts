/**
 * Scene export for the offline light baker (docs/GRAPHICS.md §4). Nothing in the shipped game imports
 * this file: scripts/gfx/bake.mjs adds it to its own build, and it installs `window.__scopeBake` when the
 * page was opened with `?bake=1`.
 *
 * What the baker needs per triangle is a colour, an emission and how much light passes. Materials come
 * from the running game, so whatever a level looks like is what it is baked with: material colour ×
 * the average of the texture under the triangle × vertex colour, quantised into a small palette.
 */
import * as THREE from 'three';
import { assetUrl } from '../assets';
import type { BakedLightDef, LevelDef, Vec3 } from '../types';
import { getBakeReceivers } from './index';
import { bakeInputs } from './inputs';
import { translucencyOf } from './translucency';
import type { BakeOccluder, BakeReceivers, GiUserData } from './types';

/** `offset` and `count` in elements of the array's own type (f32 / u32: ×4 bytes, u16: ×2 bytes). */
export interface Ref {
  offset: number;
  count: number;
}

interface PaletteEntry {
  name: string;
  albedo: Vec3;
  emissive: Vec3;
  transmission: Vec3;
  twoSided: boolean;
  /** Share of light that comes out on the other side of a thin sheet (translucency.ts). */
  translucency?: number;
}

export interface BakeInfo {
  levelId: string;
  jsonBytes: number;
  binBytes: number;
  meshes: number;
  triangles: number;
  materials: number;
  lights: number;
  /** Lamps whose brightness was brought to a plausible flux. */
  lamps: Array<{ kind: string; flux: number; target: number }>;
  warnings: string[];
}

/* ── textures ─────────────────────────────────────────────────────────────────────────────────── */

/** Small linear copy of a texture with a summed-area table: the average over any uv box in O(1). */
export class TextureMean {
  /** Prefix sums of rgb × a and a, (n + 1)² × 4. */
  private readonly sum: Float64Array;
  constructor(readonly n: number, pixels: ArrayLike<number>, private readonly wrap = true) {
    const w = n + 1;
    this.sum = new Float64Array(w * w * 4);
    for (let y = 0; y < n; y++) {
      const row = [0, 0, 0, 0];
      for (let x = 0; x < n; x++) {
        const p = (y * n + x) * 4;
        const a = pixels[p + 3];
        for (let c = 0; c < 4; c++) {
          row[c] += c === 3 ? a : pixels[p + c] * a;
          this.sum[((y + 1) * w + x + 1) * 4 + c] = this.sum[(y * w + x + 1) * 4 + c] + row[c];
        }
      }
    }
  }

  /** Mean colour (alpha-weighted) and mean alpha over the box; boxes of a full period use everything. */
  mean(u0: number, v0: number, u1: number, v1: number, out: number[] = [0, 0, 0, 0]): number[] {
    const n = this.n;
    const axis = (a: number, b: number): [number, number][] => {
      let lo = Math.floor(a * n);
      let hi = Math.max(lo + 1, Math.ceil(b * n));
      if (hi - lo >= n) return [[0, n]];
      if (!this.wrap) {
        lo = Math.min(n - 1, Math.max(0, lo));
        hi = Math.max(lo + 1, Math.min(n, hi));
        return [[lo, hi]];
      }
      const s = ((lo % n) + n) % n;
      const e = s + (hi - lo);
      return e <= n ? [[s, e]] : [[s, n], [0, e - n]];
    };
    const w = n + 1;
    const acc = [0, 0, 0, 0];
    let area = 0;
    for (const [x0, x1] of axis(u0, u1)) for (const [y0, y1] of axis(v0, v1)) {
      area += (x1 - x0) * (y1 - y0);
      for (let c = 0; c < 4; c++) {
        acc[c] += this.sum[(y1 * w + x1) * 4 + c] - this.sum[(y0 * w + x1) * 4 + c] - this.sum[(y1 * w + x0) * 4 + c] + this.sum[(y0 * w + x0) * 4 + c];
      }
    }
    const a = acc[3];
    for (let c = 0; c < 3; c++) out[c] = a > 1e-9 ? acc[c] / a : 0;
    out[3] = area > 0 ? a / area : 1;
    return out;
  }
}

/** Reads any texture (canvas, image, compressed) back through the GPU, decoded to linear. */
class TextureReader {
  private readonly cache = new Map<THREE.Texture, TextureMean | null>();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { t: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
    // 4 × 4 samples per output pixel: right averages with or without mipmaps
    fragmentShader: `uniform sampler2D t; varying vec2 vUv;
      void main() {
        vec4 s = vec4( 0.0 );
        vec2 d = fwidth( vUv );
        for ( int y = 0; y < 4; y ++ ) for ( int x = 0; x < 4; x ++ ) {
          vec4 c = textureGrad( t, vUv + ( ( vec2( x, y ) + 0.5 ) / 4.0 - 0.5 ) * d, vec2( d.x * 0.25, 0.0 ), vec2( 0.0, d.y * 0.25 ) );
          s += vec4( c.rgb * c.a, c.a );
        }
        gl_FragColor = vec4( s.a > 0.0 ? s.rgb / s.a : vec3( 0.0 ), s.a / 16.0 );
      }`,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
    toneMapped: false,
  });
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Offline-built texture sets whose colour was read. */
  readonly sets = new Set<string>();

  get(t: THREE.Texture | null | undefined): TextureMean | null {
    if (!t) return null;
    const set = /^tex[:/](.+)\.albedo/.exec(t.name)?.[1];
    if (set) this.sets.add(set);
    let m = this.cache.get(t);
    if (m === undefined) this.cache.set(t, (m = this.read(t)));
    return m;
  }

  private read(t: THREE.Texture): TextureMean | null {
    const img = t.image as { width?: number; height?: number } | null;
    if (!img || !((img.width ?? 0) > 0)) return null;
    const n = Math.max(img.width ?? 0, img.height ?? 0) >= 1024 ? 256 : 128;
    const rt = new THREE.WebGLRenderTarget(n, n, { type: THREE.FloatType, depthBuffer: false });
    const r = this.renderer;
    const prev = r.getRenderTarget();
    const auto = r.autoClear;
    const xr = r.xr.enabled;
    try {
      r.xr.enabled = false;
      r.autoClear = true;
      this.material.uniforms.t.value = t;
      r.setRenderTarget(rt);
      r.render(this.scene, this.camera);
      const px = new Float32Array(n * n * 4);
      r.readRenderTargetPixels(rt, 0, 0, n, n, px);
      return new TextureMean(n, px, t.wrapS === THREE.RepeatWrapping || t.wrapT === THREE.RepeatWrapping);
    } finally {
      r.setRenderTarget(prev);
      r.autoClear = auto;
      r.xr.enabled = xr;
      rt.dispose();
    }
  }

  dispose(): void {
    this.material.dispose();
    this.quad.geometry.dispose();
    this.cache.clear();
  }
}

/* ── palette ──────────────────────────────────────────────────────────────────────────────────── */

const lum = (c: ArrayLike<number>): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

export class Palette {
  readonly entries: PaletteEntry[] = [];
  private readonly index = new Map<string, number>();

  /** Colours that look the same share an entry (~3 % steps, finer in the dark). */
  add(name: string, albedo: ArrayLike<number>, emissive: ArrayLike<number>, transmission: ArrayLike<number>, twoSided: boolean, translucency = 0): number {
    const q = (v: number): number => Math.round(Math.sqrt(Math.min(1, Math.max(0, v || 0))) * 48);
    // emission in 4 % steps
    const e = (v: number): number => (v > 1e-3 ? Math.round(Math.log(v) / 0.04) : -9999);
    const key = `${name}|${q(albedo[0])},${q(albedo[1])},${q(albedo[2])}|${e(emissive[0])},${e(emissive[1])},${e(emissive[2])}|${q(transmission[0])},${q(transmission[1])},${q(transmission[2])}|${twoSided ? 1 : 0}|${translucency}`;
    let i = this.index.get(key);
    if (i === undefined) {
      i = this.entries.length;
      if (i > 65535) return 65535;
      const un = (v: number): number => +((q(v) / 48) ** 2).toFixed(5);
      this.index.set(key, i);
      this.entries.push({
        name,
        albedo: [un(albedo[0]), un(albedo[1]), un(albedo[2])],
        emissive: [+(emissive[0] > 1e-3 ? emissive[0] : 0).toPrecision(5), +(emissive[1] > 1e-3 ? emissive[1] : 0).toPrecision(5), +(emissive[2] > 1e-3 ? emissive[2] : 0).toPrecision(5)],
        transmission: [un(transmission[0]), un(transmission[1]), un(transmission[2])],
        twoSided,
        ...(translucency > 0 ? { translucency } : null),
      });
    }
    return i;
  }
}

/* ── binary ───────────────────────────────────────────────────────────────────────────────────── */

export class BinWriter {
  private readonly parts: Uint8Array[] = [];
  bytes = 0;
  put(a: Float32Array | Uint32Array | Uint16Array): Ref {
    const pad = (4 - (this.bytes % 4)) % 4;
    if (pad) {
      this.parts.push(new Uint8Array(pad));
      this.bytes += pad;
    }
    const ref = { offset: this.bytes / a.BYTES_PER_ELEMENT, count: a.length };
    this.parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength).slice());
    this.bytes += a.byteLength;
    return ref;
  }
  finish(): Uint8Array {
    const out = new Uint8Array(this.bytes);
    let o = 0;
    for (const p of this.parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  }
}

/* ── materials ────────────────────────────────────────────────────────────────────────────────── */

interface AnyMaterial extends THREE.Material {
  color?: THREE.Color;
  map?: THREE.Texture | null;
  alphaMap?: THREE.Texture | null;
  emissive?: THREE.Color;
  emissiveIntensity?: number;
  emissiveMap?: THREE.Texture | null;
}

/** How a class of materials takes part in the light transport. */
type Surface = 'lit' | 'unlit' | 'clear' | 'glass' | 'portal';

const GLASS: Vec3 = [0.85, 0.9, 0.88];

/** Self-illumination that only existed to fake bounced light (real bounce replaces it). */
function fakeEmission(m: AnyMaterial): boolean {
  if (/ceiling|ceilWhite|blueprint/i.test(m.name)) return true;
  // paper and boards that light themselves with their own print
  return !!m.emissiveMap && m.emissiveMap === m.map && (m.emissiveIntensity ?? 1) < 1;
}

interface Tri {
  albedo: number[];
  emissive: number[];
  transmission: number[];
}

/** What art/pbr/surface.ts puts on a material with packed texture sets. */
interface SurfaceLike extends AnyMaterial {
  defines?: Record<string, unknown>;
  scUniforms?: Record<string, { value: unknown }>;
  roughnessMap?: THREE.Texture | null;
  /** Set while the textures of the material are not in memory yet; calling it requests them. */
  onDraw?: (() => void) | null;
}

/** Same as sfHue() in the surface shader: the maps store the difference to the mean hue amplified. */
export function decodeHue(c: number[], k: { x: number; y: number; z: number; w: number }): void {
  const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const hue = [k.x * l, k.y * l, k.z * l];
  for (let i = 0; i < 3; i++) c[i] = Math.max(0, hue[i] + (c[i] - hue[i]) * k.w);
}

class MaterialSampler {
  private readonly c = [0, 0, 0, 0];
  constructor(private readonly tex: TextureReader) {}

  /** Mean of a texture under one triangle, `uv` = its three corners (before the texture transform). */
  private under(t: THREE.Texture, uv: number[]): number[] | null {
    const m = this.tex.get(t);
    if (!m) return null;
    if (t.matrixAutoUpdate) t.updateMatrix();
    const e = t.matrix.elements;
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const u = e[0] * uv[k * 2] + e[3] * uv[k * 2 + 1] + e[6];
      const v = e[1] * uv[k * 2] + e[4] * uv[k * 2 + 1] + e[7];
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    if (!Number.isFinite(u0 + u1 + v0 + v1)) return null;
    return m.mean(u0, v0, u1, v1, this.c);
  }

  /** Colour of a texture-set material under a triangle, relative to `m.color`; null: plain maps. */
  private packed(m: SurfaceLike, uv: number[] | null, up: boolean): number[] | null {
    const D = m.defines;
    const u = m.scUniforms;
    if (!D || !u || !('SC_SURFACE' in D)) return null;
    const out = [1, 1, 1, 1];
    // concrete: another set on faces that look up
    const floor = up && 'SC_FLOOR' in D;
    const map = floor ? (u.uSfAlbedo2.value as THREE.Texture | null) : m.map;
    const t = map && (floor ? this.tex.get(map)?.mean(0, 0, 1, 1) : uv && this.under(map, uv));
    if (t && 'SC_ALBEDO' in D) {
      for (let k = 0; k < 4; k++) out[k] = t[k];
      decodeHue(out, (floor ? u.uSfFloorHue : u.uSfHue).value as THREE.Vector4);
    }
    if ('SC_TONE' in D && m.roughnessMap) {
      const o = this.tex.get(m.roughnessMap)?.mean(0, 0, 1, 1);
      const r = u.uSfOcc.value as THREE.Vector2;
      if (o) for (let k = 0; k < 3; k++) out[k] *= r.x + r.y * o[3];
    }
    return out;
  }

  sample(m: AnyMaterial, surface: Surface, solid: boolean, up: boolean, uvs: Array<number[] | null>, vc: number[], gi: Vec3 | undefined, out: Tri): void {
    const uvOf = (t: THREE.Texture): number[] | null => uvs[t.channel ?? 0] ?? uvs[0];
    const col = m.color ? [m.color.r, m.color.g, m.color.b] : [1, 1, 1];
    // constant part of the opacity, then the share of a cut-out / blended layer that is drawn at all
    let flat = m.opacity ?? 1;
    let drawn = 1;
    if (m.vertexColors) for (let k = 0; k < 3; k++) col[k] *= vc[k];
    const packed = this.packed(m, m.map ? uvOf(m.map) : null, up);
    if (packed || m.map) {
      const uv = m.map && uvOf(m.map);
      const t = packed ?? (uv && this.under(m.map!, uv));
      if (t) {
        for (let k = 0; k < 3; k++) col[k] *= t[k];
        drawn *= t[3];
      }
    }
    if (m.alphaMap) {
      const uv = uvOf(m.alphaMap);
      const t = uv && this.under(m.alphaMap, uv);
      if (t) flat *= t[1];
    }
    // alpha-tested without a cut-out texture: all or nothing (ceilings use this to skip shadow maps)
    const alpha = solid ? 1 : m.alphaTest > 0 ? (flat >= m.alphaTest ? drawn : 0) : m.transparent ? flat * drawn : 1;
    const em = [0, 0, 0];
    if (gi) for (let k = 0; k < 3; k++) em[k] = gi[k];
    else if (surface === 'unlit') for (let k = 0; k < 3; k++) em[k] = col[k] * (m.transparent ? alpha : 1);
    else if (m.emissive && !fakeEmission(m)) {
      const I = m.emissiveIntensity ?? 1;
      em[0] = m.emissive.r * I;
      em[1] = m.emissive.g * I;
      em[2] = m.emissive.b * I;
      if (m.emissiveMap && lum(em) > 0) {
        const uv = uvOf(m.emissiveMap);
        const t = uv && this.under(m.emissiveMap, uv);
        if (t) for (let k = 0; k < 3; k++) em[k] *= t[k];
      }
    }
    let through = [0, 0, 0];
    if (surface === 'glass') {
      through = [...GLASS];
      col.fill(0.02);
    } else if (surface === 'clear') {
      // see decor/materials.ts: opacity follows the tint
      const a = Math.min(0.92, 0.09 + lum(col) * 0.5);
      through = [1 - a, 1 - a, 1 - a];
      for (let k = 0; k < 3; k++) col[k] *= a;
    } else if (alpha < 0.98) {
      // cut-outs and blended layers: light passes where nothing is drawn
      const a = Math.min(1, Math.max(0, alpha));
      through = [1 - a, 1 - a, 1 - a];
      if (surface !== 'unlit') for (let k = 0; k < 3; k++) col[k] *= a;
    }
    for (let k = 0; k < 3; k++) {
      out.albedo[k] = surface === 'unlit' || surface === 'portal' ? 0 : Math.min(0.92, col[k]);
      out.emissive[k] = surface === 'portal' ? 0 : Math.min(400, Math.max(0, em[k]));
      out.transmission[k] = Math.min(0.98, through[k]);
    }
  }
}

function surfaceOf(m: AnyMaterial, role: BakeOccluder['role'] | null): Surface {
  if (role === 'portal') return 'portal';
  if (role === 'glass') return m.name === 'decor:clear' ? 'clear' : 'glass';
  if (m.name === 'decor:clear') return 'clear';
  if (/(^|:)(glass|glazing)/i.test(m.name)) return 'glass';
  if (role === 'emitter' || (m as unknown as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial) return 'unlit';
  return 'lit';
}

/* ── lamps ────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Practical lamps: the flux (∫ radiance × π dA, in the units of three.js) that reads right next to
 * ceiling panels (one 0.6 × 1.2 m panel gives ≈ 15). Glow colours in the models are tuned for how the
 * bulb LOOKS; a bulb of a few cm² would light nothing.
 */
const LAMP_FLUX: Record<string, number> = {
  deskLamp: 4.5,
  floorLamp: 14,
  pendantLamp: 15,
  wallLamp: 7,
  tableLamp: 6,
  wallSconce: 6,
};

interface Cluster {
  tris: number[]; // positions in the emissive-triangle list
  flux: number;
  lo: Vec3;
  hi: Vec3;
}

/** Connected (welded within 1 cm) groups of emitting triangles. */
export function emissiveClusters(P: Float32Array, idx: Uint32Array, L: (t: number) => number, twoSided: boolean): Cluster[] {
  const parent = new Map<string, string>();
  const root = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = k;
    while (c !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  const key = (v: number): string => `${Math.round(P[v * 3] * 100)},${Math.round(P[v * 3 + 1] * 100)},${Math.round(P[v * 3 + 2] * 100)}`;
  const n = idx.length / 3;
  const lit: number[] = [];
  for (let t = 0; t < n; t++) if (L(t) > 1e-3) lit.push(t);
  for (const t of lit) {
    const k = [0, 1, 2].map((c) => key(idx[t * 3 + c]));
    for (const x of k) if (!parent.has(x)) parent.set(x, x);
    const r = root(k[0]);
    parent.set(root(k[1]), r);
    parent.set(root(k[2]), r);
  }
  const out = new Map<string, Cluster>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const t of lit) {
    const r = root(key(idx[t * 3]));
    let g = out.get(r);
    if (!g) out.set(r, (g = { tris: [], flux: 0, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }));
    a.fromArray(P, idx[t * 3] * 3);
    b.fromArray(P, idx[t * 3 + 1] * 3);
    c.fromArray(P, idx[t * 3 + 2] * 3);
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) {
      g.lo[k] = Math.min(g.lo[k], p.getComponent(k));
      g.hi[k] = Math.max(g.hi[k], p.getComponent(k));
    }
    g.tris.push(t);
    g.flux += Math.PI * L(t) * b.sub(a).cross(c.sub(a)).length() * 0.5 * (twoSided ? 2 : 1);
  }
  return [...out.values()];
}

interface LampSpot {
  kind: string;
  pos: Vec3;
  /** Reach around the element's position (m). */
  reach: number;
}

function lampsOf(def: LevelDef): LampSpot[] {
  const out: LampSpot[] = [];
  for (const e of def.elements) {
    if (e.type !== 'decor') continue;
    const d = e as unknown as { kind: string; pos: Vec3; size?: Vec3; scale?: number };
    if (!(d.kind in LAMP_FLUX)) continue;
    const s = d.size ?? [0.5, 1.8, 0.5];
    out.push({ kind: d.kind, pos: d.pos, reach: Math.max(0.6, Math.hypot(s[0], s[1], s[2]) * (d.scale ?? 1)) });
  }
  return out;
}

/* ── lights ───────────────────────────────────────────────────────────────────────────────────── */

/**
 * Point lights that float right below a ceiling have no visible source: as points they would burn a hot
 * spot into the ceiling. They become a soft 60 cm square that shines down with the same candela.
 */
export function bakeLights(lights: readonly BakedLightDef[], ceilingAt: (p: Vec3) => number): Array<Omit<BakedLightDef, 'color'> & { color: Vec3 }> {
  return lights.map((l) => {
    const c = new THREE.Color(l.color ?? '#fff3e0');
    const color: Vec3 = [c.r, c.g, c.b];
    if (l.kind !== 'point') return { ...l, color };
    const gap = ceilingAt(l.pos);
    if (gap < 1.4) {
      const s = 0.6;
      const pos: Vec3 = [l.pos[0], l.pos[1] + Math.max(0, Math.min(gap - 0.06, 0.5)), l.pos[2]];
      return { kind: 'rect', pos, dir: [0, -1, 0], right: [1, 0, 0], size: [s, s], color, intensity: l.intensity / (s * s) };
    }
    return { ...l, color, radius: l.radius ?? 0.12 };
  });
}

/* ── export ───────────────────────────────────────────────────────────────────────────────────── */

interface GameLike {
  renderer: THREE.WebGLRenderer;
  level: LevelDef | null;
}

/** Material of one triangle: albedo, emission, transmission. */
interface TriMaterial {
  name: string;
  a: number[];
  e: number[];
  x: number[];
  two: boolean;
  /** Translucency. */
  t: number;
}

export interface BakeScene {
  json: string;
  bin: Uint8Array;
  info: BakeInfo;
}

/** Everything the baker needs about the level that is loaded now. */
export function exportScene(r: BakeReceivers, renderer: THREE.WebGLRenderer, def: LevelDef): BakeScene {
  const reader = new TextureReader(renderer);
  const sampler = new MaterialSampler(reader);
  const palette = new Palette();
  const bin = new BinWriter();
  const warnings: string[] = [];
  const lamps = lampsOf(def);
  const scaled: BakeInfo['lamps'] = [];
  let triangles = 0;
  const meshes: Array<Record<string, unknown>> = [];

  const work: Array<{ mesh: THREE.Mesh; role: 'lightmap' | 'vertex' | 'occluder'; as: BakeOccluder['role'] | null; occludes: boolean; vertexOffset: number; name: string }> = [
    ...r.receivers.map((x) => ({ mesh: x.mesh, role: x.kind, as: null, occludes: x.occludes !== false, vertexOffset: x.vertexOffset, name: x.key })),
    ...r.occluders.map((x) => ({ mesh: x.mesh, role: 'occluder' as const, as: x.role, occludes: true, vertexOffset: -1, name: x.mesh.name || 'occluder' })),
  ];
  const nm = new THREE.Matrix3();
  const p = new THREE.Vector3();
  const pending: Array<{ w: (typeof work)[number]; P: Float32Array; N: Float32Array; idx: Uint32Array; T: TriMaterial[]; uv1: THREE.BufferAttribute | undefined }> = [];
  const byLamp = new Map<LampSpot, Array<{ T: TriMaterial[]; c: Cluster }>>();
  const tri: Tri = { albedo: [0, 0, 0], emissive: [0, 0, 0], transmission: [0, 0, 0] };

  for (const w of work) {
    const geo = w.mesh.geometry;
    const ud = w.mesh.userData as GiUserData;
    const pos = geo.getAttribute('position');
    if (!pos || pos.count === 0) continue;
    if (ud.giSkip && w.role === 'occluder') continue;
    w.mesh.updateWorldMatrix(true, false);
    const M = w.mesh.matrixWorld;
    nm.getNormalMatrix(M);
    const flip = M.determinant() < 0;
    const P = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) p.fromBufferAttribute(pos, i).applyMatrix4(M).toArray(P, i * 3);

    const src = geo.index;
    const total = src ? src.count : pos.count;
    const start = Math.max(0, geo.drawRange.start);
    const end = Math.min(total, geo.drawRange.count === Infinity ? total : start + geo.drawRange.count);
    const idx = new Uint32Array(Math.floor((end - start) / 3) * 3);
    for (let i = 0; i < idx.length; i++) idx[i] = src ? src.getX(start + i) : start + i;
    if (flip) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    const nt = idx.length / 3;
    if (!nt) continue;

    const nor = geo.getAttribute('normal');
    const N = new Float32Array(pos.count * 3);
    if (nor) for (let i = 0; i < pos.count; i++) p.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize().toArray(N, i * 3);
    else warnings.push(`${w.name}: no normals`);

    const mats = (Array.isArray(w.mesh.material) ? w.mesh.material : [w.mesh.material]) as AnyMaterial[];
    const groupOf = (t: number): AnyMaterial => {
      if (mats.length === 1) return mats[0];
      const at = start + t * 3;
      const g = geo.groups.find((q) => at >= q.start && at < q.start + q.count);
      return mats[g?.materialIndex ?? 0] ?? mats[0];
    };
    const uvAttrs = ['uv', 'uv1', 'uv2'].map((n) => geo.getAttribute(n) as THREE.BufferAttribute | undefined);
    const col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;

    // the runtime says it blocks light: architecture, doors, lamps, signs
    const solid = w.occludes && w.as !== 'glass';
    const T: TriMaterial[] = new Array(nt);
    const vc = [1, 1, 1];
    let emits = false;
    for (let t = 0; t < nt; t++) {
      const m = groupOf(t);
      const s = surfaceOf(m, w.as);
      const v = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
      // twice the area of the triangle seen from above against its true area
      const [ax, ay, az, bx, by, bz] = [0, 1, 2, 0, 1, 2].map((k, j) => P[v[j < 3 ? 1 : 2] * 3 + k] - P[v[0] * 3 + k]);
      const ny = az * bx - ax * bz;
      const up = ny > 0.6 * Math.hypot(ay * bz - az * by, ny, ax * by - ay * bx);
      const uvs = uvAttrs.map((a) => (a ? v.flatMap((i) => [a.getX(i), a.getY(i)]) : null));
      if (col) for (let k = 0; k < 3; k++) vc[k] = (col.getComponent(v[0], k) + col.getComponent(v[1], k) + col.getComponent(v[2], k)) / 3;
      sampler.sample(m, s, solid, up, uvs, vc, ud.giEmissive, tri);
      const two = m.side === THREE.DoubleSide;
      const e = [...tri.emissive];
      if (ud.giEmissive && lum(e) > 0 && /lightPanel/i.test(w.name + m.name) && !panelFaceShines(P, v)) e.fill(0);
      if (!w.occludes && (m.transparent || !(m.alphaTest > 0))) {
        // decals and painted text take light but never block it
        tri.transmission.fill(0.98);
        tri.albedo.fill(0);
        e.fill(0);
      }
      if (lum(e) > 1e-3) emits = true;
      T[t] = { name: s === 'portal' ? 'skyWindow' : m.name || m.type, a: [...tri.albedo], e, x: [...tri.transmission], two: s === 'glass' ? two && !closed(geo) : two || (w.occludes === false && lum(tri.transmission) > 0), t: s === 'lit' && w.occludes && lum(tri.transmission) <= 0 ? translucencyOf(m) : 0 };
    }

    // lamps: bring the bulb to a plausible flux
    if (emits && lamps.length) {
      for (const c of emissiveClusters(P, idx, (t) => lum(T[t].e), mats[0].side === THREE.DoubleSide)) {
        const mid = c.lo.map((x, k) => (x + c.hi[k]) / 2);
        let best: LampSpot | null = null;
        let bd = Infinity;
        for (const l of lamps) {
          const d = Math.hypot(mid[0] - l.pos[0], (mid[1] - l.pos[1]) * 0.6, mid[2] - l.pos[2]);
          if (d < l.reach && d < bd) {
            bd = d;
            best = l;
          }
        }
        if (best && c.flux > 0.02) (byLamp.get(best) ?? byLamp.set(best, []).get(best)!).push({ T, c });
      }
    }

    pending.push({ w, P, N, idx, T, uv1: w.role === 'lightmap' ? uvAttrs[1] : undefined });
    triangles += nt;
  }

  function panelFaceShines(P: Float32Array, v: number[]): boolean {
    const a = new THREE.Vector3().fromArray(P, v[0] * 3);
    const b = new THREE.Vector3().fromArray(P, v[1] * 3).sub(a);
    const c = new THREE.Vector3().fromArray(P, v[2] * 3).sub(a);
    const n = b.clone().cross(c).normalize();
    if (n.y > 0.5) return false; // the back of a ceiling luminaire
    if (n.y < -0.5) return true;
    // rims of a flat panel do not count, wall-mounted panels do
    const box = new THREE.Box3().setFromPoints([new THREE.Vector3(), b, c]).getSize(new THREE.Vector3());
    return [box.x, box.y, box.z].sort((x, y) => y - x)[1] > 0.2;
  }

  for (const [lamp, parts] of byLamp) {
    const flux = parts.reduce((s, q) => s + q.c.flux, 0);
    // small bulbs are raised to the table's value; big shades may give up to twice as much
    const target = Math.min(Math.max(flux, LAMP_FLUX[lamp.kind]), 2 * LAMP_FLUX[lamp.kind]);
    const k = target / flux;
    if (k > 1.1 || k < 0.9) {
      for (const { T, c } of parts) for (const t of c.tris) for (let j = 0; j < 3; j++) T[t].e[j] *= k;
      scaled.push({ kind: lamp.kind, flux: +flux.toFixed(2), target: +target.toFixed(2) });
    }
  }

  for (const { w, P, N, idx, T, uv1 } of pending) {
    const mat = new Uint16Array(T.length);
    for (let t = 0; t < T.length; t++) mat[t] = palette.add(T[t].name, T[t].a, T[t].e, T[t].x, T[t].two, T[t].t);
    const m: Record<string, unknown> = { name: w.name, role: w.role, position: bin.put(P), normal: bin.put(N), index: bin.put(idx), material: bin.put(mat) };
    if (w.role === 'lightmap') {
      if (!uv1) {
        warnings.push(`${w.name}: no uv1`);
        m.role = 'occluder';
      } else {
        const U = new Float32Array(uv1.count * 2);
        for (let i = 0; i < uv1.count; i++) {
          U[i * 2] = uv1.getX(i);
          U[i * 2 + 1] = uv1.getY(i);
        }
        m.uv1 = bin.put(U);
      }
    } else if (w.role === 'vertex') m.vertexOffset = w.vertexOffset;
    meshes.push(m);
  }
  if (palette.entries.length > 65535) warnings.push('more than 65535 palette entries');

  const lights = bakeLights(r.lighting.lights, (q) => ceilingGap(def, q));
  const scene = {
    version: 1,
    levelId: r.levelId,
    geomHash: r.geomHash,
    bounds: r.bounds,
    lightmap: { width: r.lightmap.width, height: r.lightmap.height },
    materials: palette.entries,
    meshes,
    sun: r.lighting.sun,
    sky: r.lighting.sky,
    lights,
    volume: r.volume,
    vertexCount: r.vertexCount,
    receivers: { layoutHash: r.layoutHash, defHash: r.defHash, inputs: bakeInputs(def, reader.sets, assetUrl(`decor/${def.id}.glb.gz`).split('?v=')[1] ?? null), table: r.table },
  };
  reader.dispose();
  const json = JSON.stringify(scene);
  const bytes = bin.finish();
  return {
    json,
    bin: bytes,
    info: {
      levelId: r.levelId, jsonBytes: json.length, binBytes: bytes.length, meshes: meshes.length, triangles,
      materials: palette.entries.length, lights: lights.length, lamps: scaled, warnings,
    },
  };
}

/** A box or another solid of glass (both faces of the pane are in the mesh)? */
function closed(geo: THREE.BufferGeometry): boolean {
  geo.computeBoundingBox();
  const s = geo.boundingBox!.getSize(new THREE.Vector3());
  return Math.min(s.x, s.y, s.z) > 1e-3;
}

/** Metres from a point up to the next solid (Infinity: open air). */
function ceilingGap(def: LevelDef, p: Vec3): number {
  let gap = Infinity;
  for (const s of def.solids) {
    if (s.visible === false || s.material === 'glass' || s.material === 'skyWindow') continue;
    const y0 = s.pos[1] - s.size[1] / 2;
    if (y0 < p[1] - 0.02 || Math.abs(p[0] - s.pos[0]) > s.size[0] / 2 || Math.abs(p[2] - s.pos[2]) > s.size[2] / 2) continue;
    gap = Math.min(gap, y0 - p[1]);
  }
  return gap;
}

/** Texture sets load when a material is first drawn; ask for all of them now and wait. */
async function texturesReady(meshes: THREE.Mesh[], timeout = 120_000): Promise<void> {
  const mats = new Set(meshes.flatMap((m) => m.material as THREE.Material | THREE.Material[]) as SurfaceLike[]);
  const open = (): SurfaceLike[] => [...mats].filter((m) => m.onDraw);
  for (const m of open()) m.onDraw?.();
  for (const t0 = performance.now(); open().length; ) {
    if (performance.now() - t0 > timeout) throw new Error(`textures did not load: ${open().map((m) => m.name).join(', ')}`);
    await new Promise((res) => setTimeout(res, 50));
  }
}

/** Puts `window.__scopeBake` in place (see scripts/gfx/bake.mjs). The game must run with `?test=1`. */
export function installBakeExport(): void {
  let last: BakeScene | null = null;
  const game = (): GameLike | undefined => (window as unknown as { __scopeDev?: { game?: GameLike } }).__scopeDev?.game;
  const api = {
    /** Level whose receivers are published now (null: none). */
    level: (): string | null => getBakeReceivers()?.levelId ?? null,
    async export(): Promise<{ json: string; info: BakeInfo }> {
      const r = getBakeReceivers();
      const g = game();
      if (!r || !g?.level) throw new Error('no level with bake receivers is loaded');
      await texturesReady([...r.receivers, ...r.occluders].map((x) => x.mesh));
      last = exportScene(r, g.renderer, g.level);
      return { json: last.json, info: last.info };
    },
    /** Base64 of a slice of scene.bin. */
    read(offset: number, length: number): string {
      if (!last) throw new Error('export() first');
      const b = last.bin.subarray(offset, offset + length);
      let s = '';
      for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
      return btoa(s);
    },
  };
  (window as unknown as { __scopeBake?: typeof api }).__scopeBake = api;
}

if (typeof window !== 'undefined' && typeof location !== 'undefined' && new URLSearchParams(location.search).has('bake')) installBakeExport();
