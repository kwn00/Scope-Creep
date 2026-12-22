/**
 * Decor modelling kit: primitive builders + a per-template accumulator that bakes UVs (metric box /
 * cylindrical / atlas), vertex colours (tints, HDR for glow) and transforms, then merges everything
 * into ONE indexed geometry per (material slot, shadow flags).
 *
 * Conventions: metres, model centred at the origin of its fitted box, front = +Z, floor = -h/2.
 * Every geometry carries exactly position / normal / uv / color so templates (and whole levels) can
 * be merged per material.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Slot =
  | 'paint'     // lacquered / powder-coated surfaces (orange-peel), tinted
  | 'plastic'   // matte plastic & rubber, tinted
  | 'gloss'     // glossy ceramic / plastic, tinted
  | 'fabric'    // woven upholstery, tinted
  | 'wood'      // world wood veneer, tinted (walnut, oak, birch…)
  | 'metal'     // world brushed metal, tinted
  | 'chrome'    // polished metal
  | 'clear'     // tinted transparent (bottles, glass panels)
  | 'glow'      // unlit HDR vertex colour (blooms); uv = [blinkRate, phase]
  | 'screen'    // unlit screen atlas
  | 'print'     // printed atlas (books, art, labels, dials)
  | 'leaf'      // foliage (double sided)
  | 'stone'     // quartz worktop
  | 'perf'      // perforated metal sheet
  | 'cardboard' // world cardboard
  | 'rug'       // rug atlas
  | 'louver'    // venetian-blind slat band (uv: u = metres across, v = slat count; tinted)
  | 'soil'      // potting soil / bark
  | 'blob';     // soft contact-shadow decal

/** Atlas rect in normalised canvas coordinates (top-left origin): [x, y, w, h]. */
export type Rect = readonly [number, number, number, number];
export type V3 = readonly [number, number, number];
/** sRGB colour (hex / css) or a LINEAR rgb triple (may exceed 1 for glow). */
export type Col = THREE.ColorRepresentation | V3;
export type FaceName = 'px' | 'nx' | 'py' | 'ny' | 'pz' | 'nz';

export interface PartOpts {
  at?: V3;
  /** Euler radians (XYZ). */
  rot?: V3;
  color?: Col;
  /** UV mode (default 'box' = metric box projection in the part's local frame). */
  uv?: 'box' | 'cyl' | 'keep';
  /** Axis the texture u (wood grain / brushing) follows for box UVs; default = longest local axis. */
  grain?: 'x' | 'y' | 'z';
  /** Map the (0‥1) uv into this atlas rect ('keep' mode), or every face of a box ('box' mode → per-face fit). */
  rect?: Rect;
  /** Per-face atlas rects for box-like parts (others fall back to `rect`, or a flat texel at `flat`). */
  faces?: Partial<Record<FaceName, Rect>>;
  /** Flat texel (u,v in UV space) used for faces without a rect when `faces` is given. */
  flat?: readonly [number, number];
  cast?: boolean;
  receive?: boolean;
  /** Glow only: [rate (Hz), phase 0‥1] → random on/off blinking driven by the shared time uniform. */
  blink?: readonly [number, number];
  /** Use this (shared, cached) material instead of the slot's (custom label textures). */
  material?: THREE.Material;
}

export interface TemplatePart {
  slot: Slot;
  /** Shadow flags must be respected when batching (e.g. ceiling-hung decor never casts sun shadows). */
  strict?: boolean;
  /** Overrides the slot material (custom labels). */
  material?: THREE.Material;
  geometry: THREE.BufferGeometry;
  cast: boolean;
  receive: boolean;
}

const NO_CAST: ReadonlySet<Slot> = new Set<Slot>(['glow', 'screen', 'clear', 'blob', 'rug']);
const NO_RECEIVE: ReadonlySet<Slot> = new Set<Slot>(['glow', 'screen', 'blob']);

const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _bb = new THREE.Box3();

export function linear(col: Col): [number, number, number] {
  if (Array.isArray(col)) return [col[0], col[1], col[2]];
  _c.set(col as THREE.ColorRepresentation);
  return [_c.r, _c.g, _c.b];
}

/** Multiply an sRGB colour's linear value (shade < 1 darkens). */
export function shade(col: Col, k: number): V3 {
  const [r, g, b] = linear(col);
  return [r * k, g * k, b * k];
}

/** Lerp two colours in linear space. */
export function mixc(a: Col, b: Col, t: number): V3 {
  const A = linear(a);
  const B = linear(b);
  return [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
}

// ───────────────────────────── primitives ─────────────────────────────

/** Max bevel segments for the template being built (set by Kit from the detail tier). */
let bevelCap = 3;

/**
 * Box with optional rounded edges (radius clamped to fit). Tiny radii get a single chamfer segment
 * (smooth normals still read as rounded), sub-2.5 mm radii a plain box; the detail tier caps segments.
 */
export function rbox(w: number, h: number, d: number, r = 0, seg = 2): THREE.BufferGeometry {
  w = Math.max(1e-3, w);
  h = Math.max(1e-3, h);
  d = Math.max(1e-3, d);
  const rr = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  if (rr <= 0.0025) return new THREE.BoxGeometry(w, h, d);
  const s = rr <= 0.006 ? 1 : Math.min(Math.max(1, seg), bevelCap);
  return new RoundedBoxGeometry(w, h, d, s, rr);
}

export function cyl(rTop: number, rBot: number, h: number, seg = 16, open = false, hSeg = 1): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(rTop, rBot, h, seg, hSeg, open);
}

/** Lathe around Y from [radius, y] points (bottom → top). */
export function lathe(pts: ReadonlyArray<readonly [number, number]>, seg = 24, phiStart = 0, phiLen = Math.PI * 2): THREE.BufferGeometry {
  return new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), seg, phiStart, phiLen);
}

export function sphere(r: number, ws = 16, hs = 12, phiStart = 0, phiLen = Math.PI * 2, thStart = 0, thLen = Math.PI): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, ws, hs, phiStart, phiLen, thStart, thLen);
}

export function torus(R: number, r: number, radialSeg = 8, tubularSeg = 24, arc = Math.PI * 2): THREE.BufferGeometry {
  return new THREE.TorusGeometry(R, r, radialSeg, tubularSeg, arc);
}

export function plane(w: number, h: number, ws = 1, hs = 1): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(w, h, ws, hs);
}

/** Tube through points (smooth Catmull-Rom unless `sharp`, which uses straight segments with rounded joints). */
export function tube(pts: ReadonlyArray<V3>, r: number, radialSeg = 8, perSeg = 8, closed = false, tension = 0.5): THREE.BufferGeometry {
  const v = pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(v, closed, 'catmullrom', tension);
  return new THREE.TubeGeometry(curve, Math.max(2, perSeg * (pts.length - 1)), r, radialSeg, closed);
}

/** Polyline tube with crisp bends: one straight cylinder per segment + a sphere at each inner joint. */
export function pipe(pts: ReadonlyArray<V3>, r: number, seg = 10): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = new THREE.Vector3(...pts[i]);
    const b = new THREE.Vector3(...pts[i + 1]);
    const len = a.distanceTo(b);
    if (len < 1e-5) continue;
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
    const dir = b.clone().sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
    g.applyQuaternion(q);
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    out.push(g);
    if (i > 0) out.push(new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1)).translate(a.x, a.y, a.z));
  }
  // end caps
  const s = new THREE.Vector3(...pts[0]);
  const e = new THREE.Vector3(...pts[pts.length - 1]);
  out.push(new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1)).translate(s.x, s.y, s.z));
  out.push(new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1)).translate(e.x, e.y, e.z));
  return out;
}

/** Geometry + a back-facing copy (flipped winding and normals): a thin sheet visible from both sides. */
export function twoSided(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const a = g.index ? g : g.toNonIndexed();
  if (!a.index) {
    const n = a.getAttribute('position').count;
    const idx: number[] = [];
    for (let i = 0; i < n; i++) idx.push(i);
    a.setIndex(idx);
  }
  const b = a.clone();
  const nrm = b.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i));
  const ix = b.index!;
  for (let i = 0; i < ix.count; i += 3) {
    const t = ix.getX(i + 1);
    ix.setX(i + 1, ix.getX(i + 2));
    ix.setX(i + 2, t);
  }
  for (const name of Object.keys(a.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') { a.deleteAttribute(name); b.deleteAttribute(name); }
  const out = mergeGeometries([a, b], false);
  return out ?? a;
}

export function roundedRectShape(w: number, h: number, r: number, cx = 0, cy = 0): THREE.Shape {
  const s = new THREE.Shape();
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const x = cx - w / 2;
  const y = cy - h / 2;
  s.moveTo(x + rr, y);
  s.lineTo(x + w - rr, y);
  if (rr > 0) s.quadraticCurveTo(x + w, y, x + w, y + rr);
  s.lineTo(x + w, y + h - rr);
  if (rr > 0) s.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  s.lineTo(x + rr, y + h);
  if (rr > 0) s.quadraticCurveTo(x, y + h, x, y + h - rr);
  s.lineTo(x, y + rr);
  if (rr > 0) s.quadraticCurveTo(x, y, x + rr, y);
  return s;
}

/**
 * Extrude a 2D shape (XY plane) along +Z by `depth` (then centred on Z), with an optional rounded bevel.
 * Result lies in [-depth/2, depth/2] (+ bevel) along Z.
 */
export function extrude(shape: THREE.Shape | THREE.Shape[], depth: number, bevel = 0, curveSeg = 8, bevelSeg = 2): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-4, depth - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: bevelSeg,
    curveSegments: curveSeg,
  });
  g.translate(0, 0, -(depth - 2 * bevel) / 2);
  return g;
}

// ───────────────────────────── UV helpers ─────────────────────────────

function axisOf(n: number): 'x' | 'y' | 'z' {
  return n === 0 ? 'x' : n === 1 ? 'y' : 'z';
}

/**
 * Face axis per vertex: (rounded) boxes keep three's per-face vertex blocks (+X, −X, +Y, −Y, +Z, −Z),
 * so every vertex of a face patch — bevel included — uses that face's projection (no UV seams running
 * through bevel triangles, which showed up as saw-tooth edges); other geometry uses the vertex normal.
 */
function faceAxes(g: THREE.BufferGeometry): Uint8Array | null {
  if (g.type !== 'BoxGeometry' && g.type !== 'RoundedBoxGeometry') return null;
  const n = g.getAttribute('position').count;
  if (n % 6 !== 0) return null;
  const per = n / 6;
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const out = new Uint8Array(n);
  for (let f = 0; f < 6; f++) {
    // the block's mean normal decides its axis (works after a rotation was baked in, too)
    let sx = 0, sy = 0, sz = 0;
    for (let i = f * per; i < (f + 1) * per; i++) {
      sx += nrm.getX(i);
      sy += nrm.getY(i);
      sz += nrm.getZ(i);
    }
    const ax = Math.abs(sx), ay = Math.abs(sy), az = Math.abs(sz);
    const code = ax >= ay && ax >= az ? (sx > 0 ? 0 : 1) : ay >= az ? (sy > 0 ? 2 : 3) : sz > 0 ? 4 : 5;
    for (let i = f * per; i < (f + 1) * per; i++) out[i] = code;
  }
  return out;
}

/** Metric box projection in the geometry's current frame; u follows `grain` where it lies in the face. */
function boxUV(g: THREE.BufferGeometry, grain: 'x' | 'y' | 'z'): void {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const faces = faceAxes(g);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
    if (faces) {
      const f = faces[i] >> 1;
      ax = f === 0 ? 1 : 0;
      ay = f === 1 ? 1 : 0;
      az = f === 2 ? 1 : 0;
    }
    let u: number, v: number;
    if (ax >= ay && ax >= az) {
      // face ⟂ X: in-plane z (horizontal), y
      if (grain === 'y') { u = y; v = z; } else { u = z; v = y; }
    } else if (ay >= az) {
      if (grain === 'z') { u = z; v = x; } else { u = x; v = z; }
    } else {
      if (grain === 'y') { u = y; v = x; } else { u = x; v = y; }
    }
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Cylindrical metric UVs around Y (u = arc length at the vertex radius, v = y); caps planar. */
function cylUV(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (Math.abs(nrm.getY(i)) > 0.9) {
      uv[i * 2] = x;
      uv[i * 2 + 1] = z;
    } else {
      const r = Math.hypot(x, z);
      uv[i * 2] = Math.atan2(x, z) * Math.max(r, 0.01);
      uv[i * 2 + 1] = y;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function faceOf(nx: number, ny: number, nz: number): FaceName {
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  if (ax >= ay && ax >= az) return nx > 0 ? 'px' : 'nx';
  if (ay >= az) return ny > 0 ? 'py' : 'ny';
  return nz > 0 ? 'pz' : 'nz';
}

/** Per-face atlas mapping (faces read upright from outside) using the geometry's bounding box. */
function atlasFacesUV(g: THREE.BufferGeometry, faces: Partial<Record<FaceName, Rect>>, fallback: Rect | undefined, flat: readonly [number, number]): void {
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  const sx = Math.max(1e-6, bb.max.x - bb.min.x), sy = Math.max(1e-6, bb.max.y - bb.min.y), sz = Math.max(1e-6, bb.max.z - bb.min.z);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const blocks = faceAxes(g);
  const NAMES: FaceName[] = ['px', 'nx', 'py', 'ny', 'pz', 'nz'];
  for (let i = 0; i < pos.count; i++) {
    const fx = (pos.getX(i) - bb.min.x) / sx;
    const fy = (pos.getY(i) - bb.min.y) / sy;
    const fz = (pos.getZ(i) - bb.min.z) / sz;
    const f = blocks ? NAMES[blocks[i]] : faceOf(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    const r = faces[f] ?? fallback;
    if (!r) {
      uv[i * 2] = flat[0];
      uv[i * 2 + 1] = flat[1];
      continue;
    }
    let u: number, v: number;
    switch (f) {
      case 'px': u = 1 - fz; v = fy; break;
      case 'nx': u = fz; v = fy; break;
      case 'py': u = fx; v = 1 - fz; break;
      case 'ny': u = fx; v = fz; break;
      case 'pz': u = fx; v = fy; break;
      default: u = 1 - fx; v = fy; break;
    }
    u = Math.min(1, Math.max(0, u));
    v = Math.min(1, Math.max(0, v));
    uv[i * 2] = r[0] + u * r[2];
    uv[i * 2 + 1] = 1 - (r[1] + (1 - v) * r[3]);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function remapUV(g: THREE.BufferGeometry, r: Rect): void {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, r[0] + uv.getX(i) * r[2], 1 - (r[1] + (1 - uv.getY(i)) * r[3]));
  }
  uv.needsUpdate = true;
}

/** Centre of an atlas rect in UV space (for flat-colour faces). */
export function rectCentre(r: Rect): [number, number] {
  return [r[0] + r[2] / 2, 1 - (r[1] + r[3] / 2)];
}

// ───────────────────────────── kit ─────────────────────────────

interface Bucket {
  slot: Slot;
  material?: THREE.Material;
  cast: boolean;
  receive: boolean;
  geos: THREE.BufferGeometry[];
}

/** Accumulates parts for one template. */
export class Kit {
  readonly w: number;
  readonly h: number;
  readonly d: number;
  /** Detail level 0 (low) … 3 (ultra). */
  readonly q: number;
  readonly rand: () => number;
  /** Floor of the fitted box. */
  readonly y0: number;
  private readonly buckets = new Map<string, Bucket>();
  /** Small parts (cast: 'auto') skip the shadow map on low detail. */
  smallNoCast: boolean;

  /** Allowed to stand out of the box (see DECOR_PROUD). */
  proud: Proud = {};

  constructor(w: number, h: number, d: number, q: number, seed: number) {
    this.w = w;
    this.h = h;
    this.d = d;
    this.q = q;
    this.y0 = -h / 2;
    this.rand = mulberry(seed);
    this.smallNoCast = q === 0;
    bevelCap = q <= 0 ? 1 : q === 1 ? 2 : 3;
  }

  /** Detail-dependent pick: [low, medium, high, ultra]. */
  lod<T>(lo: T, med: T, hi: T, ultra: T = hi): T {
    return this.q <= 0 ? lo : this.q === 1 ? med : this.q === 2 ? hi : ultra;
  }

  /** Random in [a, b). */
  r(a = 0, b = 1): number {
    return a + (b - a) * this.rand();
  }

  /** Add a geometry (built at its local origin) to a material slot. Returns this for chaining. */
  add(slot: Slot, geo: THREE.BufferGeometry, o: PartOpts = {}): this {
    let g = geo;
    // degenerate inputs (extreme box sizes) must never poison a merged level mesh with NaNs
    const P = g.getAttribute('position');
    if (!P || P.count === 0) return this;
    const arr = P.array as ArrayLike<number>;
    for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return this;
    if (o.at && !o.at.every(Number.isFinite)) return this;
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') g.deleteAttribute(name);
    }
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    // UVs in the local frame
    if (slot === 'glow') {
      const n = g.getAttribute('position').count;
      const uv = new Float32Array(n * 2);
      const b = o.blink;
      for (let i = 0; i < n; i++) {
        uv[i * 2] = b ? b[0] : 0;
        uv[i * 2 + 1] = b ? b[1] : 0;
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    } else if (o.faces) {
      atlasFacesUV(g, o.faces, o.rect, o.flat ?? [0.01, 0.99]);
    } else if (o.uv === 'keep' || (o.rect && o.uv !== 'box' && o.uv !== 'cyl')) {
      if (!g.getAttribute('uv')) boxUV(g, 'x');
      if (o.rect) remapUV(g, o.rect);
    } else if (o.uv === 'cyl') {
      cylUV(g);
    } else {
      let grain = o.grain;
      if (!grain) {
        g.computeBoundingBox();
        const s = g.boundingBox!.getSize(_p);
        grain = axisOf(s.x >= s.y && s.x >= s.z ? 0 : s.y >= s.z ? 1 : 2);
      }
      boxUV(g, grain);
    }
    // vertex colour
    const [cr, cg, cb] = linear(o.color ?? '#ffffff');
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col[i * 3] = cr;
      col[i * 3 + 1] = cg;
      col[i * 3 + 2] = cb;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // transform
    if (o.at || o.rot) {
      const r = o.rot ?? [0, 0, 0];
      _e.set(r[0], r[1], r[2], 'XYZ');
      _q.setFromEuler(_e);
      const a = o.at ?? [0, 0, 0];
      _p.set(a[0], a[1], a[2]);
      _m.compose(_p, _q, _s);
      g.applyMatrix4(_m);
    }
    if (!g.index) {
      // non-indexed sources (extrusions): weld duplicate vertices once, here
      g = mergeVertices(g, 1e-5);
      if (!g.index) {
        const idx = new Uint32Array(n);
        for (let i = 0; i < n; i++) idx[i] = i;
        g.setIndex(new THREE.BufferAttribute(idx, 1));
      }
    }
    g.clearGroups();
    const cast = o.cast ?? !NO_CAST.has(slot);
    const receive = o.receive ?? !NO_RECEIVE.has(slot);
    const key = `${slot}|${cast ? 1 : 0}${receive ? 1 : 0}|${o.material?.uuid ?? ''}`;
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = { slot, material: o.material, cast, receive, geos: [] }));
    b.geos.push(g);
    return this;
  }

  /** Add several geometries with the same options. */
  addAll(slot: Slot, geos: THREE.BufferGeometry[], o: PartOpts = {}): this {
    for (const g of geos) this.add(slot, g, o);
    return this;
  }

  /** Shadow flag for small detail parts: they cast except on low detail. */
  get smallCast(): boolean {
    return !this.smallNoCast;
  }

  /** Merge buckets into template parts. Geometry is fitted into the box (safety net) and indexed. */
  finish(): TemplatePart[] {
    const parts: TemplatePart[] = [];
    for (const b of this.buckets.values()) {
      if (!b.geos.length) continue;
      const indexed = b.geos.map((g) => {
        if (g.index && g.index.array instanceof Uint32Array) return g;
        const idx = g.index!;
        const arr = new Uint32Array(idx.count);
        for (let i = 0; i < idx.count; i++) arr[i] = idx.getX(i);
        g.setIndex(new THREE.BufferAttribute(arr, 1));
        return g;
      });
      const merged = indexed.length === 1 ? indexed[0] : mergeGeometries(indexed, false);
      if (!merged) throw new Error(`decor: merge failed for slot ${b.slot}`);
      if (indexed.length > 1) for (const g of indexed) g.dispose();
      parts.push({ slot: b.slot, material: b.material, geometry: merged, cast: b.cast, receive: b.receive });
    }
    fitParts(parts, this.w, this.h, this.d, this.proud);
    for (const p of parts) {
      p.geometry.computeBoundingBox();
      p.geometry.computeBoundingSphere();
    }
    return parts;
  }
}

/** How far a kind may stand out of its box above and in front (m): things that lie on it, not the piece itself. */
export interface Proud {
  top?: number;
  front?: number;
  /** Stretch upwards to the top of the box: other things stand on it. */
  fill?: boolean;
}

/**
 * Squeeze parts into the box on any side where they exceed it by more than 0.5 %. A side that fits stays where it
 * is: a table with something standing on it keeps its feet on the floor and a cabinet its back at the wall.
 * Painted contact shadows do not count.
 */
export function fitParts(parts: TemplatePart[], w: number, h: number, d: number, proud: Proud = {}): void {
  _bb.makeEmpty();
  for (const p of parts) {
    if (p.slot === 'blob') continue;
    p.geometry.computeBoundingBox();
    _bb.union(p.geometry.boundingBox!);
  }
  if (_bb.isEmpty()) return;
  const lo = [-w / 2, -h / 2, -d / 2];
  const hi = [w / 2, h / 2 + (proud.top ?? 0), d / 2 + (proud.front ?? 0)];
  const slack = [w * 0.0025, h * 0.0025, d * 0.0025];
  const min = _bb.min.toArray().map((v, i) => (v < lo[i] - slack[i] ? v : lo[i]));
  const max = _bb.max.toArray().map((v, i) => (v > hi[i] + slack[i] ? v : hi[i]));
  if (proud.fill && _bb.max.y > lo[1] + h * 0.5) max[1] = _bb.max.y;
  const k = [0, 1, 2].map((i) => (hi[i] - lo[i]) / (max[i] - min[i]));
  if (k[0] === 1 && k[1] === 1 && k[2] === 1) return;
  for (const p of parts) {
    p.geometry.translate(-min[0], -min[1], -min[2]);
    p.geometry.scale(k[0], k[1], k[2]);
    p.geometry.translate(lo[0], lo[1], lo[2]);
  }
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const TAU = Math.PI * 2;
