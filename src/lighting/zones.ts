/**
 * Reflection-probe zones: `def.visual.zones` when a level has them, else the rooms found in the solids —
 * the largest empty boxes between the big surfaces (walls, floors, ceilings, glazing), biggest first.
 * Pure function of the level definition.
 */
import type { LevelDef, SolidDef, Vec3 } from '../types';
import { layoutStatic, type LayoutInput } from './layout';

export interface ProbeZone {
  min: Vec3;
  max: Vec3;
  /** Capture position. */
  probe: Vec3;
}

/** Most zones a level can have (one probe each; the whole-level fallback comes on top). */
export const MAX_ZONES = 9;
const MIN_VOLUME = 9;
const MIN_SIDE = 1.5;

type Box = { min: Vec3; max: Vec3 };

const boxOf = (s: SolidDef): Box => ({
  min: [s.pos[0] - s.size[0] / 2, s.pos[1] - s.size[1] / 2, s.pos[2] - s.size[2] / 2],
  max: [s.pos[0] + s.size[0] / 2, s.pos[1] + s.size[1] / 2, s.pos[2] + s.size[2] / 2],
});

const visible = (s: SolidDef): boolean => s.visible !== false && s.size[0] > 0 && s.size[1] > 0 && s.size[2] > 0;

/** Walls, slabs and glazing: big in two directions. */
function structural(s: SolidDef): boolean {
  const d = [...s.size].sort((a, b) => b - a);
  return d[0] >= 1.9 && d[1] >= 1.5 && !(s.rot && (s.rot[0] || s.rot[1] || s.rot[2]));
}

function planes(v: number[], step: number): number[] {
  v.sort((a, b) => a - b);
  const out: number[] = [];
  for (const x of v) if (!out.length || x - out[out.length - 1] > step) out.push(x);
  return out;
}

/** A point inside the zone that is not inside (or right next to) a solid. */
function probePoint(z: Box, boxes: Box[]): Vec3 {
  const cx = (z.min[0] + z.max[0]) / 2;
  const cz = (z.min[2] + z.max[2]) / 2;
  const h = z.max[1] - z.min[1];
  const y = z.min[1] + Math.min(Math.max(h * 0.5, Math.min(1.5, h * 0.6)), 3.2);
  let best: Vec3 = [cx, y, cz];
  let bestScore = -Infinity;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const p: Vec3 = [cx + (i / 6) * (z.max[0] - z.min[0]), y, cz + (j / 6) * (z.max[2] - z.min[2])];
    let d = 0.9; // more clearance than this is not worth leaving the centre for
    for (const b of boxes) {
      const dx = Math.max(b.min[0] - p[0], 0, p[0] - b.max[0]);
      const dy = Math.max(b.min[1] - p[1], 0, p[1] - b.max[1]);
      const dz = Math.max(b.min[2] - p[2], 0, p[2] - b.max[2]);
      d = Math.min(d, Math.max(dx, dy, dz));
    }
    const score = d * 4 - (Math.abs(i) + Math.abs(j)) * 0.12;
    if (score > bestScore) {
      bestScore = score;
      best = p;
    }
  }
  return best;
}

function derive(def: LayoutInput): Box[] {
  const S = def.solids.filter((s) => visible(s) && structural(s)).map(boxOf);
  if (!S.length) return [];
  const G = [0, 1, 2].map((k) => planes(S.flatMap((b) => [b.min[k], b.max[k]]), 0.12));
  const n = G.map((g) => g.length - 1);
  if (n.some((v) => v < 1)) return [];
  const solid = new Uint8Array(n[0] * n[1] * n[2]);
  const at = (x: number, y: number, z: number): number => x + n[0] * (y + n[1] * z);
  const mid = (k: number, i: number): number => (G[k][i] + G[k][i + 1]) / 2;
  for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
    const p = [mid(0, x), mid(1, y), mid(2, z)];
    if (S.some((b) => p[0] > b.min[0] && p[0] < b.max[0] && p[1] > b.min[1] && p[1] < b.max[1] && p[2] > b.min[2] && p[2] < b.max[2])) solid[at(x, y, z)] = 1;
  }
  // only air the player can get to see is a room
  const air = layoutStatic(def).indoorAir;
  for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
    const i = at(x, y, z);
    if (solid[i]) continue;
    let seen = false;
    for (let a = 1; a < 6 && !seen; a++) for (let b = 1; b < 6 && !seen; b++) for (let c = 1; c < 6 && !seen; c++) {
      seen = air(
        G[0][x] + ((G[0][x + 1] - G[0][x]) * a) / 6,
        G[1][y] + ((G[1][y + 1] - G[1][y]) * b) / 6,
        G[2][z] + ((G[2][z + 1] - G[2][z]) * c) / 6,
      );
    }
    if (!seen) solid[i] = 1;
  }

  const out: Box[] = [];
  const heights = new Int32Array(n[0]);
  const stack: number[] = [];
  while (out.length < MAX_ZONES) {
    let best = MIN_VOLUME;
    let box: number[] | null = null;
    for (let y0 = 0; y0 < n[1]; y0++) {
      // zones start on a floor (something solid or already taken below)
      const mask = new Uint8Array(n[0] * n[2]).fill(1);
      for (let y1 = y0; y1 < n[1]; y1++) {
        let any = false;
        for (let z = 0; z < n[2]; z++) for (let x = 0; x < n[0]; x++) {
          if (solid[at(x, y1, z)]) mask[z * n[0] + x] = 0;
          else if (mask[z * n[0] + x]) any = true;
        }
        if (!any) break;
        const hy = G[1][y1 + 1] - G[1][y0];
        heights.fill(0);
        for (let z = 0; z < n[2]; z++) {
          stack.length = 0;
          for (let x = 0; x <= n[0]; x++) {
            const h = x < n[0] ? (heights[x] = mask[z * n[0] + x] ? heights[x] + 1 : 0) : 0;
            while (stack.length && heights[stack[stack.length - 1]] >= h) {
              const hh = heights[stack.pop()!];
              if (!hh) continue;
              const left = stack.length ? stack[stack.length - 1] + 1 : 0;
              const wx = G[0][x] - G[0][left];
              const wz = G[2][z + 1] - G[2][z + 1 - hh];
              const vol = wx * wz * hy;
              if (vol > best * 1.0001 && wx >= MIN_SIDE && wz >= MIN_SIDE && hy >= MIN_SIDE) {
                best = vol;
                box = [left, x, y0, y1 + 1, z + 1 - hh, z + 1];
              }
            }
            stack.push(x);
          }
        }
      }
    }
    if (!box) break;
    const [x0, x1, y0, y1, z0, z1] = box;
    for (let z = z0; z < z1; z++) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) solid[at(x, y, z)] = 1;
    out.push({ min: [G[0][x0], G[1][y0], G[2][z0]], max: [G[0][x1], G[1][y1], G[2][z1]] });
  }
  return out;
}

const cache = new WeakMap<object, ProbeZone[]>();

/** Zones of a level, smallest first (a fragment uses the first zone that contains it). */
export function probeZones(def: LayoutInput & Pick<LevelDef, 'visual'>): ProbeZone[] {
  const hit = cache.get(def);
  if (hit) return hit;
  const boxes = def.solids.filter((s) => visible(s) && s.material !== 'glass').map(boxOf);
  const given = def.visual?.zones;
  const zones = given?.length ? given.map((z) => ({ min: z.min, max: z.max, probe: z.probe })) : derive(def).map((z) => ({ ...z, probe: undefined }));
  const vol = (z: Box): number => (z.max[0] - z.min[0]) * (z.max[1] - z.min[1]) * (z.max[2] - z.min[2]);
  const out = zones
    .slice(0, MAX_ZONES)
    .map((z) => ({ min: z.min, max: z.max, probe: z.probe ?? probePoint(z, boxes) }))
    .sort((a, b) => vol(a) - vol(b));
  cache.set(def, out);
  return out;
}
