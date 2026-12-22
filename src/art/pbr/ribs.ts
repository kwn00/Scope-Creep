/**
 * One-dimensional wall profiles (slats, flutes, reeds, corrugation, beads) as 512-texel lookup textures made at
 * run time: R = normal x, G = occlusion, B = depth (0 = front), A = 1 on the front material, 0 on what lies
 * behind. x = 0 is the middle of a rib, x = 0.5 the middle of a recess.
 */
import * as THREE from 'three';

export type RibProfile = 'slat' | 'scallop' | 'reed' | 'bead' | 'wave';

interface Profile {
  /** Metres. */
  period: number;
  depth: number;
  /** Depth in mm at x mm from the middle of the rib (0 ‥ period / 2). */
  at: (x: number) => number;
  /** Open gaps: deeper than this share of the depth shows the backing. */
  gap?: number;
}

const round = (d: number, r: number): number => (d >= r ? 0 : r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d))));

const PROFILES: Record<RibProfile, Profile> = {
  // 34 mm slats, 14 mm apart, on black felt; 2 mm radius
  slat: { period: 0.048, depth: 0.02, gap: 0.94, at: (x) => (x > 17 ? 20 : round(17 - x, 2)) },
  // concave flutes between 6 mm fillets
  scallop: { period: 0.07, depth: 0.011, at: (x) => { const c = 35 - x; const R = 52; return c >= 32 ? 0 : Math.sqrt(R * R - c * c) - (R - 11); } },
  // half-round reeds touching each other
  reed: { period: 0.036, depth: 0.014, at: (x) => Math.min(14, 18 - Math.sqrt(Math.max(0, 18 * 18 - x * x))) },
  // tongue-and-groove boards with a bead at the joint
  bead: { period: 0.09, depth: 0.0055, at: (x) => { const c = 45 - x; if (c > 9) return round(c - 9, 1.6); if (c > 7.2) return 5.5; const r = 7.2; return Math.min(5.5, 0.4 + (r - Math.sqrt(Math.max(0, r * r - c * c))) * 0.95); } },
  // round corrugation
  wave: { period: 0.076, depth: 0.018, at: (x) => 9 * (1 - Math.cos((x / 38) * Math.PI)) },
};

const N = 512;
const cache = new Map<RibProfile, { texture: THREE.DataTexture; period: number; depth: number }>();

export function ribTexture(name: RibProfile): { texture: THREE.DataTexture; period: number; depth: number } {
  let e = cache.get(name);
  if (e) return e;
  const p = PROFILES[name];
  const mm = p.period * 1000;
  const h = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const x = ((i + 0.5) / N) * mm;
    h[i] = p.at(Math.min(x, mm - x));
  }
  const at = (i: number): number => h[((i % N) + N) % N];
  const dx = mm / N;
  const data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    // the surface falls away towards +x: the normal leans that way
    const s = (at(i + 1) - at(i - 1)) / (2 * dx);
    const nx = s / Math.sqrt(1 + s * s);
    // sky seen from here in the plane across the ribs, then a little for the third dimension
    let l = 0;
    let r = 0;
    for (let k = 1; k < N; k++) {
      l = Math.max(l, (h[i] - at(i - k)) / (k * dx));
      r = Math.max(r, (h[i] - at(i + k)) / (k * dx));
    }
    const ao = (1 / Math.sqrt(1 + l * l) + 1 / Math.sqrt(1 + r * r)) / 2;
    data[i * 4] = Math.round(255 * (0.5 + 0.5 * nx));
    data[i * 4 + 1] = Math.round(255 * Math.pow(ao, 0.9));
    data[i * 4 + 2] = Math.round(255 * Math.min(1, h[i] / (p.depth * 1000)));
    data[i * 4 + 3] = p.gap !== undefined && h[i] > p.gap * p.depth * 1000 ? 0 : 255;
  }
  const t = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 1; // one-dimensional: there is no second axis to keep sharp, and moiré is worse than blur
  t.name = `sc:rib.${name}`;
  t.userData.shared = true;
  t.needsUpdate = true;
  e = { texture: t, period: p.period, depth: p.depth };
  cache.set(name, e);
  return e;
}
