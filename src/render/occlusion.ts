/**
 * What walls hide is not drawn: a small depth picture of the level's boxes (walls, floors, ceilings, closed doors), drawn
 * on the main thread every frame, against which the bounding box of everything else is tested.
 *
 * Exact enough to be safe: boxes are the visible solids themselves, drawn with the camera of this very frame (nothing
 * lags or pops), depth is rounded away from the eye, and a thing counts as hidden only if the picture covers it with a
 * margin of a cell all round (about 8 pixels of the screen). A cell only counts as covered when one wall covers all of it.
 *
 * Cost: a few hundred quads on 256 × 144, about 0.1 ms, and a test per object; it saves the draw calls, uniforms and vertices of the rooms behind.
 */
import * as THREE from 'three';

export interface OccluderBox {
  /** Centre, half size (m) and turn (row-major 3 × 3, null = none). */
  c: readonly [number, number, number];
  h: readonly [number, number, number];
  r: readonly number[] | null;
}

/** A wall with a hole in it (axis-aligned, both): what is left of the box, as boxes. A turned box that is touched by it is dropped. */
export function minusHole(w: OccluderBox, lo: readonly number[], hi: readonly number[]): OccluderBox[] {
  const a = w.c.map((c, k) => c - w.h[k]), b = w.c.map((c, k) => c + w.h[k]);
  if (w.r) {
    const r = Math.hypot(...w.h);
    return w.c.some((c, k) => c + r <= lo[k] || c - r >= hi[k]) ? [w] : [];
  }
  if (a.some((v, k) => v >= hi[k] || b[k] <= lo[k])) return [w];
  const out: OccluderBox[] = [];
  const part = (p: number[], q: number[]): void => void out.push({ c: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], h: [(q[0] - p[0]) / 2, (q[1] - p[1]) / 2, (q[2] - p[2]) / 2], r: null });
  for (let k = 0; k < 3; k++) {
    if (a[k] < lo[k]) {
      const q = b.slice();
      q[k] = lo[k];
      part(a, q);
      a[k] = lo[k];
    }
    if (b[k] > hi[k]) {
      const p = a.slice();
      p[k] = hi[k];
      part(p, b);
      b[k] = hi[k];
    }
  }
  return out;
}

const W = 256;
const MAX_H = 192;
/** Nearer than this (m along the view axis) polygons are cut off. */
const NEAR = 0.06;
/** Share of a cell that may be missing at its edge (rounding). */
const EDGE = 0.02;

export class DepthPicture {
  private readonly z = new Float32Array(W * MAX_H); // 1 / distance along the view axis, 0 = nothing there
  private h = 90;
  private readonly m = new Float64Array(16);
  private readonly eye = [0, 0, 0];
  // polygon being drawn: clip-space x, y, w, then two rings for clipping
  private readonly a = new Float64Array(3 * 12);
  private readonly b = new Float64Array(3 * 12);
  private readonly lo = new Float64Array(MAX_H + 1);
  private readonly hi = new Float64Array(MAX_H + 1);
  /** Boxes drawn since begin(). */
  drawn = 0;

  begin(camera: THREE.PerspectiveCamera): void {
    const P = camera.projectionMatrix.elements;
    const V = camera.matrixWorldInverse.elements;
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += P[r + 4 * k] * V[k + 4 * c];
      this.m[r + 4 * c] = s;
    }
    const e = camera.matrixWorld.elements;
    this.eye[0] = e[12];
    this.eye[1] = e[13];
    this.eye[2] = e[14];
    this.h = Math.max(16, Math.min(MAX_H, Math.round((W * P[0]) / P[5])));
    this.z.fill(0, 0, W * this.h);
    this.drawn = 0;
  }

  /** The faces of a box that look at the eye. */
  box(b: OccluderBox): void {
    const { c, h, r } = b;
    const { eye } = this;
    const dx = eye[0] - c[0], dy = eye[1] - c[1], dz = eye[2] - c[2];
    this.drawn++;
    for (let k = 0; k < 3; k++) {
      const nx = r ? r[k] : k === 0 ? 1 : 0, ny = r ? r[3 + k] : k === 1 ? 1 : 0, nz = r ? r[6 + k] : k === 2 ? 1 : 0;
      const d = dx * nx + dy * ny + dz * nz;
      const sg = d > h[k] + 1e-4 ? 1 : d < -h[k] - 1e-4 ? -1 : 0;
      if (sg === 0) continue; // edge-on, or the eye is between the two planes
      const i = (k + 1) % 3, j = (k + 2) % 3;
      const ux = (r ? r[i] : i === 0 ? 1 : 0) * h[i], uy = (r ? r[3 + i] : i === 1 ? 1 : 0) * h[i], uz = (r ? r[6 + i] : i === 2 ? 1 : 0) * h[i];
      const vx = (r ? r[j] : j === 0 ? 1 : 0) * h[j], vy = (r ? r[3 + j] : j === 1 ? 1 : 0) * h[j], vz = (r ? r[6 + j] : j === 2 ? 1 : 0) * h[j];
      const px = c[0] + nx * h[k] * sg, py = c[1] + ny * h[k] * sg, pz = c[2] + nz * h[k] * sg;
      this.corner(0, px - ux - vx, py - uy - vy, pz - uz - vz);
      this.corner(1, px + ux - vx, py + uy - vy, pz + uz - vz);
      this.corner(2, px + ux + vx, py + uy + vy, pz + uz + vz);
      this.corner(3, px - ux + vx, py - uy + vy, pz - uz + vz);
      this.fill();
    }
  }

  private corner(i: number, x: number, y: number, z: number): void {
    const { m, a } = this;
    a[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
    a[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    a[i * 3 + 2] = m[3] * x + m[7] * y + m[11] * z + m[15];
  }

  /** Clip the quad in `a` at the near plane, project it, and keep the nearest depth per pixel. */
  private fill(): void {
    const { a, b, lo, hi, h, z } = this;
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const p = i * 3, q = ((i + 1) % 4) * 3;
      const wp = a[p + 2], wq = a[q + 2];
      if (wp >= NEAR) {
        b[n * 3] = a[p];
        b[n * 3 + 1] = a[p + 1];
        b[n++ * 3 + 2] = wp;
      }
      if (wp >= NEAR !== wq >= NEAR) {
        const t = (NEAR - wp) / (wq - wp);
        b[n * 3] = a[p] + (a[q] - a[p]) * t;
        b[n * 3 + 1] = a[p + 1] + (a[q + 1] - a[p + 1]) * t;
        b[n++ * 3 + 2] = NEAR;
      }
    }
    if (n < 3) return;
    let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const w = 1 / b[i * 3 + 2];
      const x = (b[i * 3] = (b[i * 3] * w * 0.5 + 0.5) * W);
      const y = (b[i * 3 + 1] = (b[i * 3 + 1] * w * 0.5 + 0.5) * h);
      b[i * 3 + 2] = w;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
    }
    if (y1 < 0.5 || y0 > h - 0.5 || x1 < 0.5 || x0 > W - 0.5) return;
    // 1 / w is a plane over the picture: from the three corners that span the largest triangle
    let A = 0, B = 0, C = 0, best = 1e-6;
    for (let i = 1; i + 1 < n; i++) {
      const ux = b[i * 3] - b[0], uy = b[i * 3 + 1] - b[1], uw = b[i * 3 + 2] - b[2];
      const vx = b[i * 3 + 3] - b[0], vy = b[i * 3 + 4] - b[1], vw = b[i * 3 + 5] - b[2];
      const det = ux * vy - uy * vx;
      if (Math.abs(det) <= best) continue;
      best = Math.abs(det);
      A = (uw * vy - vw * uy) / det;
      B = (vw * ux - uw * vx) / det;
      C = b[2] - A * b[0] - B * b[1];
    }
    if (best <= 1e-6) return;
    C -= 0.5 * (Math.abs(A) + Math.abs(B)); // the farthest point of each pixel counts
    // Only cells that are covered completely count: a wall that ends inside a cell does not hide what one can see beside it. So
    // the outline is measured on the lines between the rows, and a row is covered as far as it is on both of its lines.
    const r0 = Math.max(0, Math.ceil(y0 - EDGE)), r1 = Math.min(h, Math.floor(y1 + EDGE));
    for (let y = r0; y <= r1; y++) {
      lo[y] = Infinity;
      hi[y] = -Infinity;
    }
    for (let i = 0; i < n; i++) {
      const p = i * 3, q = ((i + 1) % n) * 3;
      let ax = b[p], ay = b[p + 1], bx = b[q], by = b[q + 1];
      if (ay > by) {
        let t = ax; ax = bx; bx = t;
        t = ay; ay = by; by = t;
      }
      const e0 = Math.max(r0, Math.ceil(ay - EDGE)), e1 = Math.min(r1, Math.floor(by + EDGE));
      const dy = by - ay;
      const k = dy > 1e-9 ? (bx - ax) / dy : 0;
      for (let y = e0; y <= e1; y++) {
        const x = ax + k * Math.min(Math.max(y - ay, 0), dy);
        if (x < lo[y]) lo[y] = x;
        if (x > hi[y]) hi[y] = x;
        if (dy <= 1e-3) { // a flat edge covers its whole length
          if (bx < lo[y]) lo[y] = bx;
          if (bx > hi[y]) hi[y] = bx;
        }
      }
    }
    for (let y = r0; y < r1; y++) {
      const c0 = Math.max(0, Math.ceil(Math.max(lo[y], lo[y + 1]) - EDGE)), c1 = Math.min(W, Math.floor(Math.min(hi[y], hi[y + 1]) + EDGE)) - 1;
      const base = y * W;
      let v = A * (c0 + 0.5) + B * (y + 0.5) + C;
      for (let x = c0; x <= c1; x++) {
        if (v > z[base + x]) z[base + x] = v;
        v += A;
      }
    }
  }

  /**
   * 0: some of a world-space box may show, 1: it is behind what has been drawn, 2: outside of the picture. The box is
   * min x, y, z, max x, y, z in `box` from `o` on (an array: six numbers as arguments would be boxed on every call).
   */
  look(box: Float32Array, o: number): 0 | 1 | 2 {
    const { m, z, h } = this;
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity, near = 0;
    let behind = 0; // corners behind the eye
    let out = 63; // sides of the view all corners so far are beyond
    for (let i = 0; i < 8; i++) {
      const x = box[o + (i & 1 ? 3 : 0)], y = box[o + (i & 2 ? 4 : 1)], q = box[o + (i & 4 ? 5 : 2)];
      const cx = m[0] * x + m[4] * y + m[8] * q + m[12];
      const cy = m[1] * x + m[5] * y + m[9] * q + m[13];
      const w = m[3] * x + m[7] * y + m[11] * q + m[15];
      out &= (cx < -w ? 1 : 0) | (cx > w ? 2 : 0) | (cy < -w ? 4 : 0) | (cy > w ? 8 : 0) | (w < 0 ? 16 : 0);
      if (w < NEAR) {
        behind++;
        continue;
      }
      const iw = 1 / w;
      if (iw > near) near = iw;
      const px = (cx * iw * 0.5 + 0.5) * W;
      const py = (cy * iw * 0.5 + 0.5) * h;
      if (px < l) l = px;
      if (px > r) r = px;
      if (py < b) b = py;
      if (py > t) t = py;
    }
    if (out) return 2;
    if (behind) return 0; // reaches the eye
    if (r < 0 || t < 0 || l > W || b > h) return 2;
    const c0 = Math.max(0, Math.floor(l) - 1), c1 = Math.min(W - 1, Math.floor(r) + 1);
    const r0 = Math.max(0, Math.floor(b) - 1), r1 = Math.min(h - 1, Math.floor(t) + 1);
    near *= 1.002;
    // from the middle outwards: what is visible mostly shows there first
    const mid = (r0 + r1) >> 1;
    for (let k = 0; k <= r1 - r0; k++) {
      const y = mid + (k & 1 ? (k + 1) >> 1 : -(k >> 1));
      const base = y * W;
      for (let x = c0; x <= c1; x++) if (z[base + x] < near) return 0;
    }
    return 1;
  }

  /** Nothing of it can be seen. */
  hides(box: Float32Array, o = 0): boolean {
    return this.look(box, o) !== 0;
  }
}

// ───────────────────────────── the level's objects ─────────────────────────────

/** Only while the player's own view is drawn: reflection probes and other cameras see everything. */
let active = false;
/** Is the player's own view being drawn (Occlusion.begin() … end())? */
export const inPlayerView = (): boolean => active;

const seen = THREE.Mesh.prototype.intersectsFrustum;
/** Replaces a mesh's own frustum test. */
function test(this: THREE.Mesh & { scHidden?: boolean }, frustum: THREE.Frustum | THREE.FrustumArray): boolean {
  return !(active && this.scHidden) && seen.call(this, frustum);
}

interface Item {
  mesh: THREE.Mesh & { scHidden?: boolean };
  /** World-space box (min, max); for things that move it is made from the bounding sphere every frame. */
  box: Float32Array;
  moves: boolean;
}

/** A door: a box while it is shut. */
export interface DoorBox { box: OccluderBox; shut(): boolean }

/** Boxes with less face than this hide nothing that matters (m²). */
const MIN_AREA = 0.9;

export class Occlusion {
  readonly picture = new DepthPicture();
  private readonly walls: OccluderBox[];
  private readonly doors: readonly DoorBox[];
  private items: Item[] = [];
  private readonly s = new THREE.Sphere();
  readonly stats = { walls: 0, items: 0, hidden: 0, ms: 0 };
  enabled = true;

  constructor(walls: readonly OccluderBox[], doors: readonly DoorBox[]) {
    this.walls = walls.filter(({ h }) => {
      const [a, b, c] = h.map((v) => v * 2).sort((x, y) => y - x);
      return a * b >= MIN_AREA && b >= 0.35 && c > 0;
    });
    this.doors = doors;
    this.stats.walls = this.walls.length;
  }

  /** What may be left out. Boxes of `still` things are taken once. */
  watch(still: readonly THREE.Mesh[], moving: readonly THREE.Mesh[]): void {
    this.release();
    const add = (mesh: THREE.Mesh, moves: boolean): void => {
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (!g.boundingSphere) g.computeBoundingSphere();
      mesh.intersectsFrustum = test;
      const b = g.boundingBox!.clone().applyMatrix4(mesh.matrixWorld);
      this.items.push({ mesh, moves, box: new Float32Array([...b.min.toArray(), ...b.max.toArray()]) });
    };
    for (const m of still) add(m, false);
    for (const m of moving) add(m, true);
    this.stats.items = this.items.length;
  }

  /** Before drawing the player's view, with the camera's matrices up to date. */
  update(camera: THREE.PerspectiveCamera): void {
    const t0 = performance.now();
    const { picture, s } = this;
    let hidden = 0;
    picture.begin(camera);
    if (this.enabled) {
      for (const w of this.walls) picture.box(w);
      for (const d of this.doors) if (d.shut()) picture.box(d.box);
    }
    for (const i of this.items) {
      const { mesh, box } = i;
      if (i.moves) {
        const c = s.copy(mesh.geometry.boundingSphere!).applyMatrix4(mesh.matrixWorld).center;
        const r = s.radius;
        box[0] = c.x - r;
        box[1] = c.y - r;
        box[2] = c.z - r;
        box[3] = c.x + r;
        box[4] = c.y + r;
        box[5] = c.z + r;
      }
      mesh.scHidden = picture.hides(box);
      if (mesh.scHidden) hidden++;
    }
    this.stats.hidden = hidden;
    this.stats.ms = performance.now() - t0;
  }

  /** Between these two the hidden things are left out. */
  static begin(): void { active = true; }
  static end(): void { active = false; }

  /** Everything under test (for the check that nothing visible is left out). */
  get meshes(): readonly THREE.Mesh[] { return this.items.map((i) => i.mesh); }

  release(): void {
    for (const { mesh } of this.items) {
      delete (mesh as { intersectsFrustum?: unknown }).intersectsFrustum;
      mesh.scHidden = false;
    }
    this.items = [];
  }
}
