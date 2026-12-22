/**
 * Where the sun stands. A preset gives the elevation; the azimuth is `def.visual.sun.azimuth` or, by
 * default, the one that sends the most light through THIS level's windows onto surfaces the player sees.
 * Azimuth 0° = +Z, 90° = +X (as in environment.ts).
 */
import type { LevelDef, Vec3 } from '../types';
import { layoutStatic, type Portal } from './layout';

export function sunVector(azimuthDeg: number, elevationDeg: number): Vec3 {
  const a = (azimuthDeg * Math.PI) / 180;
  const e = (elevationDeg * Math.PI) / 180;
  return [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
}

interface Box {
  min: Vec3;
  max: Vec3;
}

/** Distance along the ray to the box (Infinity: missed) and the axis of the face that was hit. */
function hit(b: Box, o: Vec3, d: Vec3, out: { axis: number }): number {
  let t0 = 1e-3;
  let t1 = Infinity;
  let axis = -1;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) {
      if (o[k] <= b.min[k] || o[k] >= b.max[k]) return Infinity;
      continue;
    }
    const inv = 1 / d[k];
    let a = (b.min[k] - o[k]) * inv;
    let c = (b.max[k] - o[k]) * inv;
    if (a > c) [a, c] = [c, a];
    if (a > t0) {
      t0 = a;
      axis = k;
    }
    if (c < t1) t1 = c;
    if (t0 >= t1) return Infinity;
  }
  if (axis < 0) return Infinity;
  out.axis = axis;
  return t0;
}

interface Opening {
  o: Vec3[];
  inward: Vec3;
  /** Area per sample point. */
  area: number;
}

function openings(def: LevelDef, portals: Portal[], boxes: Box[]): Opening[] {
  const out: Opening[] = [];
  const add = (min: Vec3, max: Vec3, inward: Vec3): void => {
    const axis = inward.findIndex((v) => v !== 0);
    const [u, v] = axis === 0 ? [2, 1] : axis === 1 ? [0, 2] : [0, 1];
    const nu = Math.min(6, Math.max(2, Math.round((max[u] - min[u]) / 0.8)));
    const nv = Math.min(6, Math.max(2, Math.round((max[v] - min[v]) / 0.8)));
    const o: Vec3[] = [];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const p: Vec3 = [0, 0, 0];
      p[axis] = inward[axis] > 0 ? max[axis] + 0.002 : min[axis] - 0.002;
      p[u] = min[u] + ((i + 0.5) / nu) * (max[u] - min[u]);
      p[v] = min[v] + ((j + 0.5) / nv) * (max[v] - min[v]);
      o.push(p);
    }
    out.push({ o, inward, area: ((max[u] - min[u]) * (max[v] - min[v])) / (nu * nv) });
  };
  for (const p of portals) add(p.min, p.max, p.inward);
  // glass roofs: horizontal panes with nothing opaque above
  for (const s of def.solids) {
    if (s.visible === false || s.material !== 'glass' || s.size[1] > 0.4 || s.size[0] * s.size[2] < 2) continue;
    const min: Vec3 = [s.pos[0] - s.size[0] / 2, s.pos[1] - s.size[1] / 2, s.pos[2] - s.size[2] / 2];
    const max: Vec3 = [s.pos[0] + s.size[0] / 2, s.pos[1] + s.size[1] / 2, s.pos[2] + s.size[2] / 2];
    const covered = boxes.some((b) => b.min[1] >= max[1] - 0.05 && b.max[1] > max[1] + 0.02 && b.min[0] < s.pos[0] && b.max[0] > s.pos[0] && b.min[2] < s.pos[2] && b.max[2] > s.pos[2]);
    if (!covered) add(min, max, [0, -1, 0]);
  }
  return out;
}

/** Lit area (m², weighted: floor patches count most) for a sun direction. */
function litArea(ops: Opening[], boxes: Box[], toSun: Vec3): number {
  const d: Vec3 = [-toSun[0], -toSun[1], -toSun[2]];
  const h = { axis: 0 };
  let sum = 0;
  for (const op of ops) {
    const cos = d[0] * op.inward[0] + d[1] * op.inward[1] + d[2] * op.inward[2];
    if (cos < 0.05) continue;
    for (const o of op.o) {
      let t = Infinity;
      let axis = -1;
      for (const b of boxes) {
        const th = hit(b, o, d, h);
        if (th < t) {
          t = th;
          axis = h.axis;
        }
      }
      if (t === Infinity || t < 0.4) continue; // left the level, or only grazes the window reveal
      sum += op.area * cos * (axis === 1 ? 1 : 0.55) * Math.min(1, t / 2);
    }
  }
  return sum;
}

const cache = new WeakMap<object, Map<string, { azimuth: number; lit: number }>>();

/**
 * Best azimuth for a level at `elevation`; `prefer` breaks near-ties. `lit` = weighted sunlit area in m²
 * (0: no direct sun gets in at all, e.g. windowless basements).
 */
export function bestSunAzimuth(def: LevelDef, elevation: number, prefer: number): { azimuth: number; lit: number } {
  const key = `${elevation}|${prefer}`;
  let per = cache.get(def);
  if (!per) cache.set(def, (per = new Map()));
  const known = per.get(key);
  if (known) return known;
  const boxes: Box[] = [];
  for (const s of def.solids) {
    if (s.visible === false || s.material === 'glass' || s.material === 'skyWindow') continue;
    if (s.rot && (s.rot[0] || s.rot[1] || s.rot[2])) continue;
    if (Math.max(...s.size) < 0.6) continue;
    boxes.push({
      min: [s.pos[0] - s.size[0] / 2, s.pos[1] - s.size[1] / 2, s.pos[2] - s.size[2] / 2],
      max: [s.pos[0] + s.size[0] / 2, s.pos[1] + s.size[1] / 2, s.pos[2] + s.size[2] / 2],
    });
  }
  const ops = openings(def, layoutStatic(def).portals, boxes);
  let best = { azimuth: prefer, lit: 0 };
  let bestScore = 0;
  // 15° steps, never parallel to a wall: patches read best when they cross the room diagonally
  for (let i = 0; i < 24; i++) {
    const az = i * 15 + 7.5;
    const lit = litArea(ops, boxes, sunVector(az, elevation));
    const off = Math.abs(((az - prefer + 540) % 360) - 180) / 180;
    const axis = Math.abs(((az % 90) + 90) % 90 - 45) / 45; // 0 diagonal … 1 along a wall
    const score = lit * (1 - 0.12 * off) * (1 - 0.35 * axis * axis);
    if (score > bestScore * 1.0001) {
      bestScore = score;
      best = { azimuth: az, lit };
    }
  }
  per.set(key, best);
  return best;
}
