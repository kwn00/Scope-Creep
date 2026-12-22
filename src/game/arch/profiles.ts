/** Mouldings: outlines (x out of the wall, y up from the lower edge) and where they belong. */
import type { MouldingProfile } from '../../types';
import { arc, profile, type Profile, type V2 } from './mesh';

export interface Moulding {
  pts: V2[];
  /** Lower edge: metres above the floor, or below the ceiling (negative). */
  at: number;
  h: number;
  out: number;
}

/** Quarter hollow from (x0, y0) up and out to (x1, y1). */
const hollow = (x0: number, y0: number, x1: number, y1: number, n = 5): V2[] =>
  arc(x1, y0, 1, 180, 90, n).map(([x, y]) => [x1 + (x - x1) * (x1 - x0), y0 + (y - y0) * (y1 - y0)]);
/** Quarter round, bulging out. */
const ovolo = (x0: number, y0: number, x1: number, y1: number, n = 5): V2[] =>
  arc(x0, y1, 1, -90, 0, n).map(([x, y]) => [x0 + (x - x0) * (x1 - x0), y1 + (y - y1) * (y1 - y0)]);

const RAW: Record<MouldingProfile, { pts: V2[]; at: number }> = {
  // floor
  skirt: { at: 0, pts: [[0.016, 0], [0.016, 0.088], [0.012, 0.096], [0, 0.1]] },
  skirtTall: { at: 0, pts: [[0.022, 0], [0.022, 0.15], [0.026, 0.153], [0.026, 0.163], ...hollow(0.011, 0.163, 0.026, 0.163, 1).slice(1, 1), [0.02, 0.17], [0.0135, 0.186], [0.011, 0.2], [0, 0.206]] },
  skirtRound: { at: 0, pts: [[0.018, 0], [0.018, 0.105], ...arc(0.006, 0.105, 0.012, 0, 90, 5), [0, 0.117]] },
  skirtSteel: { at: 0, pts: [[0.008, 0], [0.008, 0.14], [0, 0.14]] },
  skirtShadow: { at: 0, pts: [[0.004, 0], [0.004, 0.02], [0.015, 0.02], [0.015, 0.11], [0, 0.11]] },
  // wall
  dadoRail: { at: 0.95, pts: [[0, 0], [0.012, 0.004], ...ovolo(0.012, 0.004, 0.024, 0.016, 3), [0.024, 0.03], ...arc(0.016, 0.042, 0.012, -50, 60, 5), [0.014, 0.06], [0.014, 0.066], [0, 0.07]] },
  pictureRail: { at: 2.3, pts: [[0, 0], [0.01, 0.004], [0.012, 0.018], ...arc(0.012, 0.03, 0.012, -70, 80, 5), [0.012, 0.046], [0, 0.05]] },
  bullnose: { at: 1.2, pts: [[0.012, 0], ...arc(0.004, 0.032, 0.014, -20, 90, 6), [0, 0.046]] },
  cap: { at: 1.2, pts: [[0, 0], [0.018, 0.002], [0.022, 0.012], [0.029, 0.014], [0.029, 0.032], [0, 0.036]] },
  bumper: { at: 0.75, pts: [[0, 0], [0.012, 0], [0.028, 0.022], [0.028, 0.158], [0.012, 0.18], [0, 0.18]] },
  line: { at: 1.4, pts: [[0, 0], [0.005, 0], [0.005, 0.012], [0, 0.012]] },
  ledge: { at: 1.5, pts: [[0, 0], [0.024, 0.006], [0.028, 0.012], [0.028, 0.03], [0, 0.03]] },
  // ceiling
  cornice: { at: -0.16, pts: [[0, 0], [0.012, 0.004], [0.012, 0.02], [0.018, 0.024], ...hollow(0.018, 0.024, 0.094, 0.11, 5), [0.1, 0.114], [0.1, 0.13], ...ovolo(0.1, 0.13, 0.116, 0.146, 3), [0.12, 0.16]] },
  corniceSmall: { at: -0.075, pts: [[0, 0], [0.008, 0.003], [0.008, 0.012], ...hollow(0.008, 0.012, 0.05, 0.056, 5), [0.056, 0.058], [0.056, 0.075]] },
  corniceDeco: { at: -0.24, pts: [[0, 0], [0.02, 0], [0.02, 0.05], [0.045, 0.05], [0.045, 0.1], [0.07, 0.1], [0.07, 0.15], [0.095, 0.15], [0.095, 0.2], [0.12, 0.2], [0.12, 0.24]] },
  corniceStep: { at: -0.12, pts: [[0, 0], [0.03, 0], [0.03, 0.06], [0.08, 0.06], [0.08, 0.12]] },
  shadowGap: { at: -0.05, pts: [[0, 0], [0.02, 0], [0.02, 0.03], [0.004, 0.03], [0.004, 0.05]] },
  angle: { at: -0.03, pts: [[0, 0], [0.002, 0], [0.002, 0.026], [0.03, 0.026], [0.03, 0.03]] },
};

export function moulding(name: MouldingProfile, size = 1): Moulding {
  const r = RAW[name];
  const pts = r.pts.map((q): V2 => [q[0] * size, q[1] * size]);
  return { pts, at: r.at < 0 ? r.at * size : r.at, h: Math.max(...pts.map((q) => q[1])), out: Math.max(...pts.map((q) => q[0])) };
}

const cache = new Map<string, Profile>();
export function mouldingProfile(name: MouldingProfile, size = 1): Profile {
  const k = `${name}|${size}`;
  let p = cache.get(k);
  if (!p) cache.set(k, (p = profile(moulding(name, size).pts, { bevel: 0.0015, smooth: 34 })));
  return p;
}
