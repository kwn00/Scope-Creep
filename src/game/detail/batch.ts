/**
 * Geometry batcher: everything the detail generator makes is appended into one growing vertex
 * buffer per material ("bucket") and turned into a single Mesh per bucket at the end — so a whole
 * level's detail costs one draw call per material, however many fixtures there are.
 *
 * UVs are world-metric box projections (the same convention as art/applyBoxUVs: 1 UV unit = 1 m),
 * so the shared getMaterial() textures tile at their natural density on detail geometry too.
 */
import * as THREE from 'three';

export type V3 = [number, number, number];

/** Orthonormal frame: origin + local axes in world space (u = local X, v = local Y, w = local Z). */
export interface Frame {
  o: V3;
  u: V3;
  v: V3;
  w: V3;
}

export const WORLD: Frame = { o: [0, 0, 0], u: [1, 0, 0], v: [0, 1, 0], w: [0, 0, 1] };

/** Frame at `o` rotated by `yaw` radians about +Y (three.js convention). */
export function yawFrame(o: V3, yaw: number): Frame {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { o, u: [c, 0, -s], v: [0, 1, 0], w: [s, 0, c] };
}

/**
 * Frame for a wall face: origin on the face plane, u along the wall, v up, w = outward face normal.
 * `axis` = direction the wall runs ('x' or 'z'); `n` = ±1 normal sign along the other axis.
 */
export function faceFrame(axis: 'x' | 'z', n: number, o: V3): Frame {
  if (axis === 'x') return { o, u: [n, 0, 0], v: [0, 1, 0], w: [0, 0, n] };
  // wall along z, normal along ±x: u must be v × w handed: u = v × w … keep right-handed (u × v = w)
  return { o, u: [0, 0, -n], v: [0, 1, 0], w: [n, 0, 0] };
}

/** Frame for a ceiling: origin on the ceiling plane, u = +X, v = −Z… w = down (outward from the ceiling). */
export function ceilingFrame(o: V3): Frame {
  return { o, u: [1, 0, 0], v: [0, 0, 1], w: [0, -1, 0] };
}

/** Frame whose local +Y runs along `dir` (unit), for cylinders / pipes. */
export function alongFrame(o: V3, dir: V3): Frame {
  const v = dir;
  // any vector not parallel to dir
  const a: V3 = Math.abs(v[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let u = cross(a, v);
  u = norm(u);
  const w = cross(u, v);
  return { o, u, v, w: norm(w) };
}

function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(a: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

interface Bucket {
  key: string;
  /** Resolved lazily in build(), so generation itself never touches materials / textures. */
  material: THREE.Material | (() => THREE.Material);
  castShadow: boolean;
  pos: number[];
  nrm: number[];
  uv: number[];
  idx: number[];
  boxes: number;
}

// unit-cube face table: normal, then 4 corners (as ±1 per axis) wound CCW seen from outside
const FACES: Array<{ n: V3; c: V3[] }> = [
  { n: [1, 0, 0], c: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
  { n: [-1, 0, 0], c: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  { n: [0, 1, 0], c: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
  { n: [0, -1, 0], c: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  { n: [0, 0, 1], c: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { n: [0, 0, -1], c: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
];

/** Bit mask of box faces to emit (skip faces that are always hidden against a wall / ceiling). */
export const F = { px: 1, nx: 2, py: 4, ny: 8, pz: 16, nz: 32, all: 63 } as const;

function worldUV(px: number, py: number, pz: number, nx: number, ny: number, nz: number): [number, number] {
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const az = Math.abs(nz);
  if (ax >= ay && ax >= az) return [nx > 0 ? -pz : pz, py];
  if (ay >= az) return [px, ny > 0 ? -pz : pz];
  return [nz > 0 ? px : -px, py];
}

const _m3 = new THREE.Matrix3();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

export class Batcher {
  private readonly buckets = new Map<string, Bucket>();
  triangles = 0;
  items = 0;

  bucket(key: string, material: THREE.Material | (() => THREE.Material), castShadow = false): string {
    if (!this.buckets.has(key)) {
      this.buckets.set(key, { key, material, castShadow, pos: [], nrm: [], uv: [], idx: [], boxes: 0 });
    }
    return key;
  }

  hasBucket(key: string): boolean {
    return this.buckets.has(key);
  }

  /**
   * Box with full extents (sx, sy, sz) centred at local (cx, cy, cz) in frame `fr`.
   * `faces` masks local faces (F.*). Returns nothing; cheap (≤ 24 verts).
   */
  box(key: string, fr: Frame, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, faces: number = F.all): void {
    const b = this.buckets.get(key);
    if (!b || !(sx > 0 && sy > 0 && sz > 0)) return;
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const { o, u, v, w } = fr;
    for (let f = 0; f < 6; f++) {
      if (!(faces & (1 << f))) continue;
      const face = FACES[f];
      const n = face.n;
      const nx = u[0] * n[0] + v[0] * n[1] + w[0] * n[2];
      const ny = u[1] * n[0] + v[1] * n[1] + w[1] * n[2];
      const nz = u[2] * n[0] + v[2] * n[1] + w[2] * n[2];
      const base = b.pos.length / 3;
      for (const c of face.c) {
        const lx = cx + c[0] * hx, ly = cy + c[1] * hy, lz = cz + c[2] * hz;
        const px = o[0] + u[0] * lx + v[0] * ly + w[0] * lz;
        const py = o[1] + u[1] * lx + v[1] * ly + w[1] * lz;
        const pz = o[2] + u[2] * lx + v[2] * ly + w[2] * lz;
        b.pos.push(px, py, pz);
        b.nrm.push(nx, ny, nz);
        const t = worldUV(px, py, pz, nx, ny, nz);
        b.uv.push(t[0], t[1]);
      }
      b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      this.triangles += 2;
    }
    b.boxes++;
    this.items++;
  }

  /** Axis-aligned world box from min/max corners. */
  aabb(key: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, faces: number = F.all): void {
    this.box(key, WORLD, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, faces);
  }

  /**
   * Append a template geometry (indexed or not) transformed by `local` (in frame space) then the frame.
   * UVs are re-projected world-metric unless `keepUV`.
   */
  geometry(key: string, geo: THREE.BufferGeometry, fr: Frame, local: THREE.Matrix4, keepUV = false): void {
    const b = this.buckets.get(key);
    if (!b) return;
    const m = _frameMat.set(
      fr.u[0], fr.v[0], fr.w[0], fr.o[0],
      fr.u[1], fr.v[1], fr.w[1], fr.o[1],
      fr.u[2], fr.v[2], fr.w[2], fr.o[2],
      0, 0, 0, 1,
    ).multiply(local);
    _m3.getNormalMatrix(m);
    const P = geo.getAttribute('position') as THREE.BufferAttribute;
    const N = geo.getAttribute('normal') as THREE.BufferAttribute;
    const U = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const base = b.pos.length / 3;
    for (let i = 0; i < P.count; i++) {
      _v.fromBufferAttribute(P, i).applyMatrix4(m);
      _n.fromBufferAttribute(N, i).applyMatrix3(_m3).normalize();
      b.pos.push(_v.x, _v.y, _v.z);
      b.nrm.push(_n.x, _n.y, _n.z);
      if (keepUV && U) b.uv.push(U.getX(i), U.getY(i));
      else {
        const t = worldUV(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z);
        b.uv.push(t[0], t[1]);
      }
    }
    const index = geo.getIndex();
    if (index) {
      for (let i = 0; i < index.count; i++) b.idx.push(base + index.getX(i));
      this.triangles += index.count / 3;
    } else {
      for (let i = 0; i < P.count; i++) b.idx.push(base + i);
      this.triangles += P.count / 3;
    }
    this.items++;
  }

  /** Per-bucket triangle counts (for stats / tests). */
  summary(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const b of this.buckets.values()) if (b.idx.length) out[b.key] = b.idx.length / 3;
    return out;
  }

  /** Build one mesh per non-empty bucket. Geometries are owned by the caller (dispose on unload). */
  build(group: THREE.Group, owned: THREE.BufferGeometry[]): void {
    for (const b of this.buckets.values()) {
      if (b.idx.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      const vcount = b.pos.length / 3;
      geo.setIndex(vcount > 65535 ? new THREE.Uint32BufferAttribute(b.idx, 1) : new THREE.Uint16BufferAttribute(b.idx, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      owned.push(geo);
      const mesh = new THREE.Mesh(geo, typeof b.material === 'function' ? b.material() : b.material);
      mesh.name = `detail:${b.key}`;
      mesh.castShadow = b.castShadow;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      group.add(mesh);
    }
  }
}

const _frameMat = new THREE.Matrix4();
