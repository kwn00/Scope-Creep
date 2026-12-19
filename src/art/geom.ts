/** Geometry helpers for props: atlas-mapped (rounded) boxes, vertex colours, merging. */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Rect in normalised canvas coordinates, top-left origin: [x, y, w, h]. */
export type Rect = readonly [number, number, number, number];
/** Face order everywhere: +X, -X, +Y, -Y, +Z, -Z. */
export type SixRects = readonly [Rect, Rect, Rect, Rect, Rect, Rect];

/** Planar face coordinates (0‥1, u right / v up when looking at the face from outside). */
function faceUV(side: number, x: number, y: number, z: number, w: number, h: number, d: number): [number, number] {
  const fx = x / w + 0.5;
  const fy = y / h + 0.5;
  const fz = z / d + 0.5;
  switch (side) {
    case 0: return [1 - fz, fy];
    case 1: return [fz, fy];
    case 2: return [fx, 1 - fz];
    case 3: return [fx, fz];
    case 4: return [fx, fy];
    default: return [1 - fx, fy];
  }
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * Box (optionally with rounded edges) whose six faces map into sub-rectangles of one texture atlas.
 * Rounded bevels are planar-projected so they pick up the face border colour.
 */
export function atlasBox(w: number, h: number, d: number, radius: number, rects: SixRects, segments = 2): THREE.BufferGeometry {
  const g: THREE.BufferGeometry =
    radius > 0 ? new RoundedBoxGeometry(w, h, d, segments, radius) : new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.clearGroups();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const perSide = pos.count / 6;
  for (let i = 0; i < pos.count; i++) {
    const side = Math.min(5, Math.floor(i / perSide));
    const [fu, fv] = faceUV(side, pos.getX(i), pos.getY(i), pos.getZ(i), w, h, d);
    const r = rects[side];
    uv.setXY(i, r[0] + clamp01(fu) * r[2], 1 - (r[1] + (1 - clamp01(fv)) * r[3]));
  }
  uv.needsUpdate = true;
  return g;
}

/** Same rect for all six faces. */
export function sixOf(r: Rect): SixRects {
  return [r, r, r, r, r, r];
}

/** Map every UV of a geometry into one atlas rect (or a single texel point when w=h=0). */
export function remapUV(g: THREE.BufferGeometry, r: Rect): THREE.BufferGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, r[0] + uv.getX(i) * r[2], 1 - (r[1] + (1 - uv.getY(i)) * r[3]));
  }
  uv.needsUpdate = true;
  return g;
}

/** Point all UVs at one atlas location (for solid-colour parts sharing a textured material). */
export function flatUV(g: THREE.BufferGeometry, u: number, v: number): THREE.BufferGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  uv.needsUpdate = true;
  return g;
}

const _c = new THREE.Color();
/** Add a uniform vertex colour (sRGB hex, converted to linear working space). */
export function tint(g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  _c.set(hex);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = _c.r;
    arr[i * 3 + 1] = _c.g;
    arr[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/**
 * Merge geometries (converting to non-indexed, dropping groups). All inputs must share the same
 * attribute set (position/normal/uv[/color]).
 */
export function merge(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const list = geos.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.clearGroups();
    for (const name of Object.keys(ng.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') ng.deleteAttribute(name);
    }
    return ng;
  });
  const out = mergeGeometries(list, false);
  if (!out) throw new Error('art/geom: merge failed (attribute mismatch)');
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/** Ellipsoid (sphere scaled per axis) centred at c. */
export function ellipsoid(
  r: [number, number, number],
  c: [number, number, number],
  wSeg = 20,
  hSeg = 14,
): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, wSeg, hSeg);
  g.scale(r[0], r[1], r[2]);
  g.translate(c[0], c[1], c[2]);
  return g;
}

/** Mesh with shadows on, named for debugging. */
export function shadowMesh(geo: THREE.BufferGeometry, mat: THREE.Material, name: string): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.name = name;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
