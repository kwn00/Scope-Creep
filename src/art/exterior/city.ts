/**
 * Procedural city around the player's building, in "city-local" metres (street level y = 0, our
 * building's block centred on the origin; the whole group is yawed per level for variety).
 *
 *   - a 90 m street grid (16 m roads, 4 m sidewalks), blocks split into 1–4 lots;
 *   - building heights from a downtown + secondary-cluster model with log-normal spread; setback
 *     towers, round towers, five facade styles with palette-matched walls & glass tints;
 *   - landmarks: the Parallax Tower (+ spire), twin fin towers with a sky bridge, a glass drum
 *     tower, a stepped stone tower, a TV tower on the outskirts, and a construction site with a
 *     tower crane ("scope creep" in progress);
 *   - rooftop plant (stair cores, HVAC, water tanks, antennas, helipads), street trees & parks,
 *     cars & buses in their lanes, street lamps and aviation beacons at dusk, hills on the horizon.
 * Everything is instanced: ~12 draw calls for the whole city.
 */
import * as THREE from 'three';
import { run, type Steps } from '../../render/slices';
import { rng } from '../util';
import type { ExteriorLook, TierSettings } from './presets';
import { carMaterial, CITY_U, facadeMaterial, groundMaterial, lightMaterial, propMaterial, skyMaterial } from './materials';

export const BLOCK_PITCH = 90;
export const ROAD_W = 16;
const WALK = 4;
const HALF_BLOCK = (BLOCK_PITCH - ROAD_W) / 2; // 37
const BUILD_HALF = HALF_BLOCK - WALK; // 33

// block types (ground shader)
const T_BUILT = 0;
const T_PARK = 1;
const T_PLAZA = 2;
const T_PARKING = 3;
const T_FIELD = 4;

export interface CityParams {
  seed: number;
  look: ExteriorLook;
  tier: TierSettings;
  /** Radius (m) of our own building's footprint, kept clear. */
  exclR: number;
}

// ───────────────────────────── instance buffers ─────────────────────────────
class Inst {
  /** x, y, z, sx, sy, sz, rotY */
  readonly t: number[] = [];
  readonly c: number[] = [];
  readonly extra: Record<string, { size: number; data: number[] }> = {};
  get count(): number {
    return this.t.length / 7;
  }
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, rotY = 0, color?: THREE.Color): number {
    this.t.push(x, y, z, sx, sy, sz, rotY);
    if (color) this.c.push(color.r, color.g, color.b);
    return this.count - 1;
  }
  attr(name: string, size: number, ...v: number[]): void {
    (this.extra[name] ??= { size, data: [] }).data.push(...v);
  }
  mesh(geo: THREE.BufferGeometry, mat: THREE.Material, opts: { cast?: boolean; receive?: boolean } = {}): THREE.InstancedMesh | null {
    const n = this.count;
    if (n === 0) return null;
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
    g.setIndex(geo.index);
    for (const [k, a] of Object.entries(this.extra)) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(a.data), a.size));
    const m = new THREE.InstancedMesh(g, mat, n);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const M = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const o = i * 7;
      p.set(this.t[o], this.t[o + 1], this.t[o + 2]);
      s.set(this.t[o + 3], this.t[o + 4], this.t[o + 5]);
      q.setFromEuler(e.set(0, this.t[o + 6], 0));
      m.setMatrixAt(i, M.compose(p, q, s));
    }
    if (this.c.length === n * 3) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.c), 3);
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    m.castShadow = opts.cast ?? true;
    m.receiveShadow = opts.receive ?? true;
    return m;
  }
}

// ───────────────────────────── shared base geometry ─────────────────────────────
let baseGeo: Record<'box' | 'cyl' | 'trunk' | 'cone' | 'pyramid' | 'sphere' | 'tree' | 'treeLo' | 'octa' | 'car', THREE.BufferGeometry> | null = null;

/** Two-box car (unit length along x, unit height, unit width): body + set-back cabin. */
function carGeometry(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(1, 0.52, 1).translate(0, 0.26, 0);
  const cabin = new THREE.BoxGeometry(0.52, 0.48, 0.86).translate(-0.04, 0.76, 0);
  const parts = [body, cabin];
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (const g of parts) {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
    }
    const ix = g.index!;
    for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + base);
    base += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}
/** A crown out of lumps: a sphere pushed in and out, with normals that keep the lumps soft. */
function crownGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const lobes = [[0.1, 0.75, 0.1, 0.62], [0.62, 0.25, 0.2, 0.56], [-0.55, 0.3, 0.35, 0.58], [-0.2, 0.2, -0.65, 0.57], [0.4, 0.1, -0.5, 0.52], [0.1, -0.15, 0.62, 0.55], [-0.6, -0.15, -0.25, 0.5], [0.0, -0.1, 0.0, 0.62]];
  const v = new THREE.Vector3();
  const c = new THREE.Vector3();
  const m = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    // farthest intersection of the direction with the union of lobes
    let best = 0.3;
    m.copy(v);
    for (const [x, y, z, r] of lobes) {
      c.set(x, y, z);
      const b = v.dot(c);
      const d = b * b - c.lengthSq() + r * r;
      if (d <= 0) continue;
      const t = b + Math.sqrt(d);
      if (t > best) {
        best = t;
        m.copy(v).multiplyScalar(t).sub(c).normalize();
      }
    }
    const k = best * (1 + 0.07 * Math.sin(v.x * 23 + v.y * 17) * Math.sin(v.z * 19 + v.y * 29));
    p.setXYZ(i, v.x * k, v.y * k, v.z * k);
    m.lerp(v, 0.35).normalize();
    n.setXYZ(i, m.x, m.y, m.z);
  }
  g.deleteAttribute('uv');
  return g;
}

function geos(): NonNullable<typeof baseGeo> {
  if (baseGeo) return baseGeo;
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 40, 1).translate(0, 0.5, 0);
  const trunk = new THREE.CylinderGeometry(0.5, 0.5, 1, 6, 1, true).translate(0, 0.5, 0);
  const cone = new THREE.ConeGeometry(0.5, 1, 12, 1, true).translate(0, 0.5, 0);
  const pyramid = new THREE.ConeGeometry(0.7071, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
  const sphere = new THREE.SphereGeometry(0.5, 20, 12);
  const tree = crownGeometry();
  const treeLo = new THREE.IcosahedronGeometry(1, 0);
  const octa = new THREE.OctahedronGeometry(0.5, 0);
  const car = carGeometry();
  baseGeo = { box, cyl, trunk, cone, pyramid, sphere, tree, treeLo, octa, car };
  for (const g of Object.values(baseGeo)) g.userData.shared = true;
  return baseGeo;
}

// ───────────────────────────── palettes ─────────────────────────────
const C = (hex: string): THREE.Color => new THREE.Color(hex);
const WALLS = {
  stone: ['#e6dfd0', '#ddd4c2', '#d3c7b0', '#ece6da', '#cbc1ad', '#e2d8c6'].map(C),
  grey: ['#bfc2c3', '#a7adb1', '#8f969b', '#cfd1d0', '#b4b0a8'].map(C),
  brick: ['#a4604a', '#b5735b', '#94533f', '#c28a6c', '#8f5a4a'].map(C),
  dark: ['#4b5056', '#3f444a', '#575049'].map(C),
  frame: ['#d4d9dc', '#aeb5ba', '#e8eae8', '#7d858c', '#3c4248'].map(C),
  accent: ['#5fa8a0', '#d9826a', '#e5b86a'].map(C),
};
const GLASS = ['#5d8486', '#587190', '#71838f', '#75897f', '#8a7458', '#a5abae', '#454c55', '#64767f', '#7f8488'].map(C);

function pick<T>(r: () => number, a: readonly T[]): T {
  return a[Math.floor(r() * a.length) % a.length];
}

// ───────────────────────────── generator ─────────────────────────────
export interface CityBuild {
  group: THREE.Group;
  blockTex: THREE.DataTexture;
  /** Max building height (m) — for the shadow frustum. */
  maxH: number;
  stats: { buildings: number; trees: number; cars: number; lights: number };
  dispose(): void;
}

export const buildCity = (params: CityParams): CityBuild => run(citySteps(params));

export function* citySteps(params: CityParams): Steps<CityBuild> {
  const { look, tier, seed } = params;
  // One stream per block / roof / street so the layout is identical on every quality tier (tier
  // filters only ever drop items at the end of a stream).
  let r = rng(seed);
  const sub = (a: number, b: number, c = 0): (() => number) => rng((seed ^ Math.imul(a + 7919, 73856093) ^ Math.imul(b + 104729, 19349663) ^ Math.imul(c + 1, 83492791)) >>> 0);
  const gauss = (): number => {
    const u = Math.max(1e-6, r());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  };
  const R = tier.radius;
  const nearR = Math.min(R, 1500);
  const detailR = 1300;
  const treeR = 1000 * Math.min(1.3, Math.sqrt(tier.trees));
  const carR = 850 * Math.min(1.25, Math.sqrt(tier.cars));
  const night = look.city.nightLights;
  const lampR = 950;

  const bearing = (deg: number, dist: number): THREE.Vector2 => {
    const b = THREE.MathUtils.degToRad(deg);
    return new THREE.Vector2(-Math.sin(b) * dist, -Math.cos(b) * dist);
  };
  const snap = (v: THREE.Vector2): THREE.Vector2 => new THREE.Vector2(Math.round(v.x / BLOCK_PITCH) * BLOCK_PITCH, Math.round(v.y / BLOCK_PITCH) * BLOCK_PITCH);
  let dt = snap(bearing(look.city.downtownBearing, look.city.downtownDist));
  if (dt.lengthSq() < 1) dt = new THREE.Vector2(0, -BLOCK_PITCH * 2);
  const sc = bearing(look.city.downtownBearing + 150 + (r() - 0.5) * 40, 1900);

  // river line (city-local): centre point rc, unit normal rn (along the bearing, tilted a little)
  const rv = look.city.river;
  const rc = rv ? bearing(rv.bearing, rv.dist) : new THREE.Vector2();
  const tilt = rv ? (r() - 0.5) * 0.5 : 0;
  const rn = rv ? bearing(rv.bearing + THREE.MathUtils.radToDeg(tilt), 1).normalize() : new THREE.Vector2(0, 1);
  const rhw = rv ? rv.width / 2 : 0;
  /** Distance (m) from the river centreline (Infinity without a river). */
  const riverD = (x: number, z: number): number => (rv ? Math.abs((x - rc.x) * rn.x + (z - rc.y) * rn.y) : Infinity);

  const medianH = (x: number, z: number): number => {
    const d = Math.hypot(x, z);
    const dd = Math.hypot(x - dt.x, z - dt.y);
    const d2 = Math.hypot(x - sc.x, z - sc.y);
    const base = 10 + 22 * Math.exp(-((d / 1500) ** 2)) + 135 * Math.exp(-((dd / 430) ** 2)) + 60 * Math.exp(-((d2 / 380) ** 2)) + 6 * Math.exp(-((d / 4000) ** 2));
    // open views: the blocks around ours stay mostly below our floor
    const near = look.city.lowNeighbours ? 0.42 + 0.58 * THREE.MathUtils.smoothstep(d, 130, 460) : 1;
    return base * near;
  };

  const facades = new Inst();
  const drums = new Inst();
  const props = new Inst();
  const metal = new Inst();
  const cyls = new Inst();
  const cones = new Inst();
  const pyramids = new Inst();
  const spheres = new Inst();
  const trees = new Inst();
  const treesLo = new Inst();
  const cars = new Inst();
  const buses = new Inst();
  const trunks = new Inst();
  const lights = new Inst();
  const trunkC = C('#4a3a2c');
  /** A tree: crown (radius rad, centre height cy) + a trunk when close enough to matter. */
  const tree = (x: number, cy: number, z: number, rad: number, col: THREE.Color, d: number): void => {
    (d < 420 ? trees : treesLo).add(x, cy, z, rad, rad * 1.15, rad, r() * 6, col);
    if (d < 700) trunks.add(x, 0, z, 0.32 + rad * 0.05, cy - rad * 0.6, 0.32 + rad * 0.05, 0, trunkC);
  };
  let maxH = 0;
  let buildings = 0;

  const wallTint = new THREE.Color(1, 1, 1);
  const tmpC = new THREE.Color();
  const jitterC = (c: THREE.Color, amt: number): THREE.Color => {
    const k = 1 + (r() - 0.5) * amt;
    return tmpC.copy(c).multiplyScalar(k);
  };

  interface Look { style: number; wall: THREE.Color; glass: THREE.Color; refl: number; floorH: number; colPitch: number; lit: number; roof: number }
  const chooseLook = (h: number, d: number): Look => {
    const x = r();
    let style: number;
    if (h > 85) style = x < 0.55 ? 0 : x < 0.85 ? 3 : 2;
    else if (h > 28) style = x < 0.38 ? 1 : x < 0.68 ? 2 : x < 0.88 ? 0 : 3;
    else style = x < 0.55 ? 4 : x < 0.85 ? 1 : 2;
    let wall: THREE.Color;
    const y = r();
    if (style === 0) wall = pick(r, WALLS.frame);
    else if (style === 4) wall = y < 0.45 ? pick(r, WALLS.brick) : y < 0.85 ? pick(r, WALLS.stone) : pick(r, WALLS.accent);
    else if (style === 1) wall = y < 0.55 ? pick(r, WALLS.stone) : y < 0.8 ? pick(r, WALLS.grey) : y < 0.93 ? pick(r, WALLS.brick) : pick(r, WALLS.dark);
    else wall = y < 0.45 ? pick(r, WALLS.grey) : y < 0.8 ? pick(r, WALLS.stone) : pick(r, WALLS.dark);
    const glass = pick(r, GLASS);
    const refl = style === 0 ? 0.5 + r() * 0.4 : style === 3 ? 0.35 + r() * 0.35 : style === 2 ? 0.28 + r() * 0.3 : 0.12 + r() * 0.2;
    const floorH = style === 4 ? 3.0 + r() * 0.3 : style === 1 ? 3.4 + r() * 0.5 : 3.7 + r() * 0.5;
    const colPitch = style === 0 ? 1.5 + r() * 0.4 : style === 3 ? 1.3 + r() * 0.5 : style === 2 ? 1.6 + r() * 0.5 : 2.4 + r() * 1.0;
    const lit = (style === 4 ? 0.7 : 0.45) + r() * 0.8 * (d < 2500 ? 1 : 0.7);
    const rr = r();
    const roof = h > 150 && rr < 0.3 ? 3 : h < 60 && rr < 0.22 ? 2 : rr < 0.6 ? 0 : 1;
    return { style, wall: wall.clone(), glass: glass.clone(), refl, floorH, colPitch, lit, roof };
  };

  const addFacade = (inst: Inst, x: number, y: number, z: number, sx: number, sy: number, sz: number, L: Look, roof = L.roof): void => {
    inst.add(x, y, z, sx, sy, sz);
    inst.attr('aFP', 4, L.style, r(), L.floorH, L.colPitch);
    inst.attr('aFWall', 3, L.wall.r, L.wall.g, L.wall.b);
    inst.attr('aFGlass', 4, L.glass.r, L.glass.g, L.glass.b, L.refl);
    inst.attr('aFMisc', 2, L.lit, roof);
    maxH = Math.max(maxH, y + sy);
  };

  const beacon = (x: number, y: number, z: number, size = 1.1): void => {
    if (!night) return;
    lights.add(x, y, z, size, size, size, 0, new THREE.Color(1.0, 0.06, 0.03).multiplyScalar(9));
  };

  const roofKit = (cx: number, cz: number, hx: number, hz: number, top: number, L: Look, d: number): void => {
    if (d > detailR) return;
    const k = tier.roofDetail;
    const outer = r;
    r = sub(Math.round(cx * 3), Math.round(cz * 3), Math.round(top));
    try {
      roofKitInner(cx, cz, hx, hz, top, L, k);
    } finally {
      r = outer;
    }
  };
  const roofKitInner = (cx: number, cz: number, hx: number, hz: number, top: number, L: Look, k: number): void => {
    if (L.roof === 3) {
      beacon(cx + hx - 1, top + 0.6, cz + hz - 1, 0.9);
      beacon(cx - hx + 1, top + 0.6, cz - hz + 1, 0.9);
      return;
    }
    // stair / lift core
    if (top > 18 && r() < 0.65) {
      const w = Math.min(hx * 1.2, 5 + r() * 5);
      const dpt = Math.min(hz * 1.2, 4 + r() * 4);
      props.add(cx + (r() - 0.5) * (hx - w / 2), top, cz + (r() - 0.5) * (hz - dpt / 2), w, 3.2 + r() * 1.5, dpt, 0, jitterC(L.wall, 0.15).clone().multiplyScalar(0.92));
    }
    const area = hx * hz * 4;
    const n = Math.floor(Math.min(7, (area / 260) * k * (0.4 + r())));
    for (let i = 0; i < n; i++) {
      const w = 1.6 + r() * 3.6;
      const dd = 1.4 + r() * 2.6;
      const px = cx + (r() * 2 - 1) * Math.max(0, hx - w / 2 - 1.2);
      const pz = cz + (r() * 2 - 1) * Math.max(0, hz - dd / 2 - 1.2);
      const g = 0.55 + r() * 0.3;
      props.add(px, top, pz, w, 1.0 + r() * 1.6, dd, r() < 0.5 ? 0 : Math.PI / 2, tmpC.setRGB(g, g, g * 1.02).clone());
    }
    if (top > 14 && top < 75 && r() < 0.22 * k) {
      const tx = cx + (r() - 0.5) * hx;
      const tz = cz + (r() - 0.5) * hz;
      const td = 3.2 + r() * 1.6;
      props.add(tx, top, tz, td * 0.9, 1.6, td * 0.9, 0, C('#5a5048'));
      cyls.add(tx, top + 1.6, tz, td, 3.6 + r() * 1.4, td, 0, C('#7b5c44'));
      cones.add(tx, top + 5.2 + 0.4, tz, td * 1.05, 1.4, td * 1.05, 0, C('#5f4a3a'));
    }
    if (top > 95 && r() < 0.55) {
      const ah = 12 + r() * 26;
      const ax = cx + (r() - 0.5) * hx * 0.6;
      const az = cz + (r() - 0.5) * hz * 0.6;
      metal.add(ax, top, az, 0.7, ah, 0.7, 0, C('#b8bec2'));
      beacon(ax, top + ah + 0.4, az);
    }
    if (top > 140) {
      beacon(cx + hx - 0.6, top + 0.5, cz + hz - 0.6, 0.8);
      beacon(cx - hx + 0.6, top + 0.5, cz - hz + 0.6, 0.8);
    }
  };

  /** A building on a lot (centre cx,cz; half extents hx,hz). */
  const building = (cx: number, cz: number, hx: number, hz: number, h: number, d: number): void => {
    buildings++;
    const L = chooseLook(h, d);
    // round tower
    if (h > 55 && d < nearR * 1.5 && Math.abs(hx - hz) < 6 && r() < 0.08) {
      const dia = Math.min(hx, hz) * 2;
      const l = { ...L, style: r() < 0.6 ? 0 : 2 };
      addFacade(drums, cx, 0, cz, dia, h, dia, l);
      if (r() < 0.5) cones.add(cx, h, cz, dia * 0.5, 8 + r() * 10, dia * 0.5, 0, C('#aab2b8'));
      roofKit(cx, cz, dia * 0.3, dia * 0.3, h, { ...l, roof: 0 }, d);
      return;
    }
    // setback tower: podium + tower (+ crown)
    if (h > 70 && Math.min(hx, hz) > 13 && r() < 0.65) {
      const ph = 10 + r() * 14;
      addFacade(facades, cx, 0, cz, hx * 2, ph, hz * 2, { ...L, style: L.style === 0 ? 2 : L.style }, 1);
      const s = 0.6 + r() * 0.2;
      const tx = hx * s;
      const tz = hz * s;
      const ox = (r() - 0.5) * (hx - tx);
      const oz = (r() - 0.5) * (hz - tz);
      if (h > 150 && r() < 0.55) {
        const h1 = ph + (h - ph) * (0.7 + r() * 0.12);
        addFacade(facades, cx + ox, ph, cz + oz, tx * 2, h1 - ph, tz * 2, L, 1);
        const s2 = 0.68 + r() * 0.14;
        addFacade(facades, cx + ox, h1, cz + oz, tx * 2 * s2, h - h1, tz * 2 * s2, L);
        roofKit(cx + ox, cz + oz, tx * s2, tz * s2, h, L, d);
        roofKit(cx + ox, cz + oz, tx, tz, h1, { ...L, roof: 1 }, d + 800);
      } else {
        addFacade(facades, cx + ox, ph, cz + oz, tx * 2, h - ph, tz * 2, L);
        roofKit(cx + ox, cz + oz, tx, tz, h, L, d);
      }
      roofKit(cx, cz, hx, hz, ph, { ...L, roof: 1 }, d + 600);
      return;
    }
    addFacade(facades, cx, 0, cz, hx * 2, h, hz * 2, L);
    roofKit(cx, cz, hx, hz, h, L, d);
  };

  // ── landmarks (reserve their blocks first)
  const reserved = new Set<string>();
  const key = (bx: number, bz: number): string => `${bx},${bz}`;
  const reserve = (x: number, z: number): void => {
    reserved.add(key(Math.round(x / BLOCK_PITCH), Math.round(z / BLOCK_PITCH)));
  };
  const ourBlock = (bx: number, bz: number): boolean => Math.hypot(bx * BLOCK_PITCH, bz * BLOCK_PITCH) < Math.max(1, params.exclR - 6);

  const landmarks = (): void => {
    const P = BLOCK_PITCH;
    const glassTeal = C('#3f8a8c');
    // Parallax Tower: four tiers, spire, crown lights
    {
      const x = dt.x;
      const z = dt.y;
      reserve(x, z);
      const L: Look = { style: 0, wall: C('#cfd7da'), glass: glassTeal, refl: 0.82, floorH: 4.1, colPitch: 1.6, lit: 1.2, roof: 1 };
      addFacade(facades, x, 0, z, 64, 26, 64, { ...L, style: 2, wall: C('#d9d6cf') }, 1);
      addFacade(facades, x, 26, z, 46, 190, 46, L, 1);
      addFacade(facades, x, 216, z, 38, 64, 38, L, 1);
      addFacade(facades, x, 280, z, 28, 36, 28, L, 1);
      metal.add(x, 316, z, 3.2, 4, 3.2, 0, C('#cfd6da'));
      cones.add(x, 320, z, 3.6, 72, 3.6, 0, C('#d6dde0'));
      beacon(x, 392.5, z, 1.6);
      if (night) {
        for (const [ox, oz] of [[-14, -14], [14, -14], [14, 14], [-14, 14]] as const) {
          lights.add(x + ox, 316.4, z + oz, 1.3, 1.3, 1.3, 0, new THREE.Color(0.5, 1.0, 0.95).multiplyScalar(7));
        }
      }
    }
    // twin fin towers + sky bridge
    {
      const x1 = dt.x - 2 * P;
      const x2 = dt.x - 3 * P;
      const z = dt.y + P;
      reserve(x1, z);
      reserve(x2, z);
      const L: Look = { style: 3, wall: C('#dfe2e2'), glass: C('#55789f'), refl: 0.6, floorH: 4.0, colPitch: 1.4, lit: 1.0, roof: 1 };
      for (const x of [x1, x2]) {
        addFacade(facades, x, 0, z, 44, 14, 44, { ...L, style: 2 }, 1);
        addFacade(facades, x, 14, z, 38, 222, 38, L, 1);
        cones.add(x, 236, z, 2.4, 34, 2.4, 0, C('#c9d0d4'));
        beacon(x, 270.5, z);
        roofKit(x, z, 19, 19, 236, { ...L, roof: 1 }, 0);
      }
      props.add((x1 + x2) / 2, 168, z, P - 38, 7, 9, 0, C('#c8cdd0'));
    }
    // glass drum tower
    {
      const x = dt.x + 2 * P;
      const z = dt.y - P;
      reserve(x, z);
      const L: Look = { style: 0, wall: C('#b9c2c8'), glass: C('#5c88b0'), refl: 0.85, floorH: 4.0, colPitch: 1.5, lit: 1.1, roof: 1 };
      addFacade(drums, x, 0, z, 50, 205, 50, L);
      addFacade(drums, x, 205, z, 32, 14, 32, { ...L, style: 2 });
      cones.add(x, 219, z, 16, 18, 16, 0, C('#aeb8bf'));
      beacon(x, 237.6, z);
    }
    // stepped stone tower with a pyramid cap
    {
      const x = dt.x + P;
      const z = dt.y + 2 * P;
      reserve(x, z);
      const L: Look = { style: 1, wall: C('#dccaa6'), glass: C('#4a5966'), refl: 0.25, floorH: 3.8, colPitch: 2.2, lit: 1.3, roof: 1 };
      addFacade(facades, x, 0, z, 60, 44, 60, L);
      addFacade(facades, x, 44, z, 48, 70, 48, L);
      addFacade(facades, x, 114, z, 38, 46, 38, L);
      addFacade(facades, x, 160, z, 28, 30, 28, L);
      pyramids.add(x, 190, z, 28, 26, 28, 0, C('#8f7f62'));
      metal.add(x, 216, z, 1.2, 18, 1.2, 0, C('#c0c5c8'));
      beacon(x, 234.6, z);
    }
    // TV tower on the outskirts
    {
      const tv = bearing(look.city.downtownBearing + 95, 3600);
      const x = tv.x;
      const z = tv.y;
      reserve(x, z);
      cyls.add(x, 0, z, 26, 8, 26, 0, C('#bdb7ab'));
      cyls.add(x, 0, z, 13, 300, 13, 0, C('#d2ccc0'));
      const L: Look = { style: 2, wall: C('#e4e1da'), glass: C('#3d566b'), refl: 0.5, floorH: 4.5, colPitch: 1.4, lit: 1.4, roof: 1 };
      addFacade(drums, x, 228, z, 38, 18, 38, L);
      cyls.add(x, 222, z, 30, 6, 30, 0, C('#cfc9bd'));
      spheres.add(x, 268, z, 15, 15, 15, 0, C('#e8e4dc'));
      metal.add(x, 300, z, 3.2, 96, 3.2, 0, C('#d8d8d4'));
      beacon(x, 396.6, z, 2.2);
      beacon(x, 247, z + 19.5, 1.4);
      beacon(x, 247, z - 19.5, 1.4);
      maxH = Math.max(maxH, 396);
    }
    // construction site with a tower crane, a few blocks from us toward the downtown
    {
      const cs = snap(bearing(look.city.downtownBearing - 38 + (r() - 0.5) * 20, 290));
      const x = cs.x;
      const z = cs.y;
      if (Math.hypot(x, z) > params.exclR + 60 && riverD(x, z) > rhw + HALF_BLOCK + 8) {
        reserve(x, z);
        const ch = 54 + Math.floor(r() * 4) * 4;
        addFacade(facades, x - 6, 0, z, 46, ch, 40, { style: 5, wall: C('#9c9a94'), glass: C('#3a3f44'), refl: 0, floorH: 4.0, colPitch: 3.6, lit: 0, roof: 0 }, 0);
        const yellow = C('#f2b638');
        const mx = x + 22;
        const mz = z + 12;
        const mh = ch + 38;
        props.add(mx, 0, mz, 2.4, mh, 2.4, 0, yellow);
        props.add(mx, mh, mz, 3.2, 3, 3.2, 0, C('#ecebe6'));
        const jib = 64;
        const ang = (r() - 0.5) * 2.4;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        props.add(mx - ca * (jib / 2 - 2), mh + 3, mz + sa * (jib / 2 - 2), jib, 1.8, 1.8, ang, yellow);
        props.add(mx + ca * 10, mh + 3, mz - sa * 10, 20, 1.4, 1.4, ang, yellow);
        props.add(mx + ca * 18, mh + 1.4, mz - sa * 18, 4.5, 3.8, 3.6, ang, C('#8e8d88'));
        metal.add(mx, mh + 3, mz, 1.1, 9, 1.1, 0, yellow);
        const hx = mx - ca * jib * 0.62;
        const hz = mz + sa * jib * 0.62;
        metal.add(hx, mh + 3 - 26, hz, 0.12, 26, 0.12, 0, C('#33363a'));
        props.add(hx, mh + 3 - 28, hz, 1.2, 2, 1.2, 0, yellow);
        beacon(mx - ca * (jib - 3), mh + 5.2, mz + sa * (jib - 3), 0.8);
        beacon(mx, mh + 12.4, mz, 0.9);
        maxH = Math.max(maxH, mh + 12);
      }
    }
  };
  landmarks();

  // ── blocks
  const n = Math.ceil((R + BLOCK_PITCH) / BLOCK_PITCH);
  const gridN = 2 * n + 1;
  const texSize = THREE.MathUtils.ceilPowerOfTwo(gridN);
  const blockData = new Uint8Array(texSize * texSize * 4);
  const setType = (bx: number, bz: number, t: number): void => {
    const ix = bx + n;
    const iz = bz + n;
    const o = (iz * texSize + ix) * 4;
    blockData[o] = t;
    blockData[o + 3] = 255;
  };
  for (let bz = -n; bz <= n; bz++) {
    yield;
    for (let bx = -n; bx <= n; bx++) {
      const cx = bx * BLOCK_PITCH;
      const cz = bz * BLOCK_PITCH;
      const d = Math.hypot(cx, cz);
      r = sub(bx, bz);
      if (d > R) {
        setType(bx, bz, T_FIELD);
        continue;
      }
      if (ourBlock(bx, bz) || (bx === 0 && bz === 0)) {
        setType(bx, bz, T_PLAZA);
        continue;
      }
      if (reserved.has(key(bx, bz))) {
        setType(bx, bz, T_PLAZA);
        continue;
      }
      // riverside: promenade parks along the quays, nothing built in the water
      const rd = riverD(cx, cz);
      if (rd < rhw + HALF_BLOCK + 6) {
        setType(bx, bz, T_PARK);
        if (rd > rhw + 10 && d < treeR * 1.3) {
          for (let i = 0; i < 9; i++) {
            const tx = cx + (r() - 0.5) * 66;
            const tz = cz + (r() - 0.5) * 66;
            if (riverD(tx, tz) < rhw + 12) continue;
            const rad = 2.4 + r() * 1.8;
            tree(tx, rad + 2.4, tz, rad, tmpC.setRGB(0.09, 0.17, 0.055).clone(), d);
          }
        }
        continue;
      }
      const far = d > nearR;
      const u = r();
      // thin the far city (tier) — those blocks read as low fields of roofs anyway
      if (far && tier.farThin > 1 && r() < 1 - 1 / tier.farThin) {
        setType(bx, bz, T_BUILT);
        building(cx, cz, BUILD_HALF * (0.6 + r() * 0.3), BUILD_HALF * (0.6 + r() * 0.3), Math.max(6, medianH(cx, cz) * 0.6 * Math.exp(gauss() * 0.35)), d);
        continue;
      }
      if (u < 0.065 && d > 120) {
        setType(bx, bz, T_PARK);
        if (d < treeR * 1.3) {
          const step = 8.5;
          for (let tz = -BUILD_HALF + 3; tz <= BUILD_HALF - 3; tz += step) {
            for (let tx = -BUILD_HALF + 3; tx <= BUILD_HALF - 3; tx += step) {
              if (r() > 0.62 * Math.min(1, tier.trees)) continue;
              const rad = 2.6 + r() * 2.6;
              const g = 0.55 + r() * 0.45;
              tree(cx + tx + (r() - 0.5) * 5, rad * 1.1 + 1.8, cz + tz + (r() - 0.5) * 5, rad, tmpC.setRGB(0.09 * g, 0.17 * g, 0.05 * g).clone(), d);
            }
          }
        }
        continue;
      }
      if (u < 0.1 && d > 120) {
        setType(bx, bz, T_PLAZA);
        if (d < treeR) {
          for (let i = 0; i < 6; i++) {
            const rad = 2.2 + r() * 1.5;
            tree(cx + (r() - 0.5) * 50, rad + 2.2, cz + (r() - 0.5) * 50, rad, tmpC.setRGB(0.1, 0.18, 0.06).clone(), d);
          }
        }
        continue;
      }
      if (u < 0.125 && d > 500) {
        setType(bx, bz, T_PARKING);
        continue;
      }
      setType(bx, bz, T_BUILT);

      // lots
      const med = medianH(cx, cz);
      const hOf = (): number => THREE.MathUtils.clamp(med * Math.exp(gauss() * 0.42) * (far ? 0.85 : 1), 7, 300);
      const lots: Array<[number, number, number, number]> = [];
      const split = r();
      const B = BUILD_HALF;
      const gap = 1.5 + r() * 2;
      if (far) {
        if (split < 0.6) lots.push([0, 0, B, B]);
        else if (r() < 0.5) lots.push([-B / 2, 0, B / 2 - gap / 2, B], [B / 2, 0, B / 2 - gap / 2, B]);
        else lots.push([0, -B / 2, B, B / 2 - gap / 2], [0, B / 2, B, B / 2 - gap / 2]);
      } else if (split < (med > 80 ? 0.5 : 0.22)) {
        lots.push([0, 0, B, B]);
      } else if (split < 0.55) {
        if (r() < 0.5) lots.push([-B / 2, 0, B / 2 - gap / 2, B], [B / 2, 0, B / 2 - gap / 2, B]);
        else lots.push([0, -B / 2, B, B / 2 - gap / 2], [0, B / 2, B, B / 2 - gap / 2]);
      } else if (split < 0.85) {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) lots.push([(sx * B) / 2, (sz * B) / 2, B / 2 - gap / 2, B / 2 - gap / 2]);
      } else {
        lots.push([-B / 2, 0, B / 2 - gap / 2, B]);
        lots.push([B / 2, -B / 2, B / 2 - gap / 2, B / 2 - gap / 2], [B / 2, B / 2, B / 2 - gap / 2, B / 2 - gap / 2]);
      }
      for (const [lx, lz, lhx, lhz] of lots) {
        // inset from the lot edge (setbacks / courtyards) — less downtown
        const m = (med > 80 ? 0.5 : 1.5) + r() * (med > 80 ? 2 : 4);
        const hx = Math.max(4, lhx - m * r());
        const hz = Math.max(4, lhz - m * r());
        const ox = (lhx - hx) * (r() * 2 - 1);
        const oz = (lhz - hz) * (r() * 2 - 1);
        building(cx + lx + ox, cz + lz + oz, hx, hz, hOf(), d);
      }

      // street trees along the sidewalks
      r = sub(bx, bz, 2);
      if (d < treeR) {
        const s = HALF_BLOCK - 2;
        for (let t = -s + 4; t <= s - 4; t += 11) {
          for (let side = 0; side < 4; side++) {
            if (r() > 0.5 * Math.min(1, tier.trees)) continue;
            const tx = side < 2 ? t : side === 2 ? -s : s;
            const tz = side < 2 ? (side === 0 ? -s : s) : t;
            const rad = 2.2 + r() * 1.4;
            const g = 0.6 + r() * 0.4;
            tree(cx + tx, rad + 2.8, cz + tz, rad, tmpC.setRGB(0.1 * g, 0.18 * g, 0.06 * g).clone(), d);
          }
        }
      }
    }
  }

  // ── traffic: lanes on every road segment near us
  r = sub(-99999, 99999, 3);
  const carCols = ['#f2f2f0', '#f2f2f0', '#e8e8e4', '#1d1f22', '#26292d', '#8a9096', '#b6bcc1', '#5c6268', '#2d4f7c', '#8e2a26', '#c94b35', '#e3c25a', '#3d5c45', '#c7b79a'].map(C);
  const lanes = [-5.6, -2.0, 2.0, 5.6];
  const nr = Math.ceil(carR / BLOCK_PITCH);
  for (let i = -nr; i < nr; i++) {
    yield;
    const roadC = (i + 0.5) * BLOCK_PITCH;
    for (let j = -nr; j <= nr; j++) {
      const segC = j * BLOCK_PITCH;
      for (const axis of [0, 1]) {
        // axis 0: road along z at x = roadC ; axis 1: road along x at z = roadC
        const mx = axis === 0 ? roadC : segC;
        const mz = axis === 0 ? segC : roadC;
        const d = Math.hypot(mx, mz);
        if (d > carR) continue;
        const dens = (0.22 - 0.14 * (d / carR)) * tier.cars * (night ? 1.15 : 1);
        for (const lane of lanes) {
          for (let s = -HALF_BLOCK + 3; s < HALF_BLOCK - 3; s += 7.2) {
            if (r() > dens) continue;
            const bus = r() < 0.05;
            const len = bus ? 11.5 : 4.3 + r() * 0.5;
            const wid = bus ? 2.55 : 1.82;
            const hei = bus ? 3.1 : 1.42 + r() * 0.15;
            const along = s + (r() - 0.5) * 2;
            const dirSign = lane > 0 ? 1 : -1;
            const col = bus ? (r() < 0.5 ? C('#c9302c') : C('#f0efe8')) : pick(r, carCols);
            const x = axis === 0 ? mx + lane : mx + along;
            const z = axis === 0 ? mz + along : mz + lane;
            if (riverD(x, z) < rhw + 9) continue;
            const rot = axis === 0 ? (dirSign > 0 ? -Math.PI / 2 : Math.PI / 2) : dirSign > 0 ? Math.PI : 0;
            (bus ? buses : cars).add(x, 0.12, z, len, hei, wid, rot, jitterC(col, 0.12).clone());
            s += bus ? 7 : 0;
          }
        }
      }
    }
  }

  // ── bridges: every fourth road crossing the river gets a deck (+ lamp posts at dusk)
  if (rv) {
    const nb = Math.ceil(R / BLOCK_PITCH);
    const deckC = C('#bdb7ac');
    for (let i = -nb; i < nb; i++) {
      yield;
      if (((i % 4) + 4) % 4 !== 1) continue;
      const roadC = (i + 0.5) * BLOCK_PITCH;
      for (const axis of [0, 1]) {
        // road along z at x = roadC (axis 0) / along x at z = roadC (axis 1): solve |(p-rc)·rn| = rhw + 8
        const nAlong = axis === 0 ? rn.y : rn.x;
        if (Math.abs(nAlong) < 0.35) continue; // nearly parallel to the river
        const off = axis === 0 ? (roadC - rc.x) * rn.x : (roadC - rc.y) * rn.y;
        const base = axis === 0 ? rc.y : rc.x;
        const t1 = base + (-(rhw + 8) - off) / nAlong;
        const t2 = base + ((rhw + 8) - off) / nAlong;
        const mid = (t1 + t2) / 2;
        const len = Math.abs(t2 - t1);
        const bx = axis === 0 ? roadC : mid;
        const bz = axis === 0 ? mid : roadC;
        if (Math.hypot(bx, bz) > R * 0.85) continue;
        props.add(bx, -1.6, bz, axis === 0 ? ROAD_W + 4 : len, 2.5, axis === 0 ? len : ROAD_W + 4, 0, deckC);
        for (const side of [-1, 1]) {
          const ox = axis === 0 ? side * (ROAD_W / 2 + 1.8) : 0;
          const oz = axis === 0 ? 0 : side * (ROAD_W / 2 + 1.8);
          props.add(bx + ox, 0.9, bz + oz, axis === 0 ? 0.4 : len, 1.1, axis === 0 ? len : 0.4, 0, C('#8e9296'));
        }
        // piers
        for (const f of [-0.25, 0.25]) {
          const px = axis === 0 ? bx : bx + f * len;
          const pz = axis === 0 ? bz + f * len : bz;
          props.add(px, -3, pz, axis === 0 ? ROAD_W : 5, 2.6, axis === 0 ? 5 : ROAD_W, 0, C('#a39d92'));
        }
      }
    }
  }

  // ── street lamps (dusk): same 30 m rhythm as the ground shader's light pools
  if (night) {
    const off = ROAD_W / 2 + 0.9;
    const nl = Math.ceil(lampR / BLOCK_PITCH);
    const lampC = new THREE.Color(1.0, 0.7, 0.4).multiplyScalar(4);
    for (let i = -nl; i < nl; i++) {
      yield;
      const roadC = (i + 0.5) * BLOCK_PITCH;
      for (let s = -lampR; s <= lampR; s += 30) {
        const a = (Math.floor(s / 30) + 0.5) * 30;
        for (const side of [-1, 1]) {
          if (Math.hypot(roadC, a) < lampR && riverD(roadC + side * off, a) > rhw + 2) lights.add(roadC + side * off, 7.5, a, 0.55, 0.55, 0.55, 0, lampC);
          if (Math.hypot(a, roadC) < lampR && riverD(a, roadC + side * off) > rhw + 2) lights.add(a, 7.5, roadC + side * off, 0.55, 0.55, 0.55, 0, lampC);
        }
      }
    }
  }

  // ── assemble
  const G = geos();
  const group = new THREE.Group();
  group.name = 'exterior:city';
  const owned: Array<{ dispose(): void }> = [];
  const push = (m: THREE.InstancedMesh | THREE.Mesh | null): void => {
    if (!m) return;
    group.add(m);
    owned.push(m.geometry);
    if (m instanceof THREE.InstancedMesh) owned.push(m); // its matrices and colours are not part of the geometry
  };
  push(facades.mesh(G.box, facadeMaterial(false)));
  push(drums.mesh(G.cyl, facadeMaterial(true)));
  push(props.mesh(G.box, propMaterial('matte')));
  push(cyls.mesh(G.cyl, propMaterial('matte')));
  push(pyramids.mesh(G.pyramid, propMaterial('matte')));
  push(spheres.mesh(G.sphere, propMaterial('matte')));
  push(metal.mesh(G.box, propMaterial('metal')));
  push(cones.mesh(G.cone, propMaterial('metal')));
  push(trees.mesh(G.tree, propMaterial('tree')));
  push(treesLo.mesh(G.treeLo, propMaterial('tree')));
  push(cars.mesh(G.car, carMaterial(), { cast: false }));
  push(buses.mesh(G.box, carMaterial(), { cast: false }));
  push(trunks.mesh(G.trunk, propMaterial('matte'), { cast: false }));
  push(lights.mesh(G.octa, lightMaterial(), { cast: false, receive: false }));

  // ground
  const groundGeo = new THREE.PlaneGeometry(36000, 36000, 1, 1).rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, groundMaterial());
  ground.receiveShadow = true;
  ground.name = 'exterior:ground';
  push(ground);

  // hills on the horizon (vertex-coloured ring)
  push(buildHills(r));

  const blockTex = new THREE.DataTexture(blockData, texSize, texSize, THREE.RGBAFormat, THREE.UnsignedByteType);
  blockTex.minFilter = THREE.NearestFilter;
  blockTex.magFilter = THREE.NearestFilter;
  blockTex.generateMipmaps = false;
  blockTex.needsUpdate = true;
  CITY_U.uBlockTex.value = blockTex;
  CITY_U.uBlockInfo.value.set(BLOCK_PITCH, ROAD_W, n, texSize);
  CITY_U.uCityRadius.value = R;
  CITY_U.uRiver.value.set(rc.x, rc.y, rn.x, rn.y);
  CITY_U.uRiverHW.value = rhw;
  wallTint.set(look.city.wallTint);
  CITY_U.uWallTint.value.copy(wallTint);

  return {
    group,
    blockTex,
    maxH,
    stats: { buildings, trees: trees.count + treesLo.count, cars: cars.count + buses.count, lights: lights.count },
    dispose(): void {
      for (const o of owned) o.dispose();
      blockTex.dispose();
      group.clear();
    },
  };
}

function buildHills(r: () => number): THREE.Mesh {
  const SEG = 320;
  const rings = [8200, 9400, 10800, 12400, 14200, 16500];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const phase = [r() * 10, r() * 10, r() * 10, r() * 10];
  const low = new THREE.Color('#5d6f58');
  const high = new THREE.Color('#7d8893');
  const tmp = new THREE.Color();
  for (let k = 0; k < rings.length; k++) {
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const rr = rings[k] + Math.sin(a * 7 + phase[0]) * 300;
      const ridge =
        0.5 + 0.5 * Math.sin(a * 3 + phase[1]) * Math.sin(a * 5.3 + phase[2]) +
        0.25 * Math.sin(a * 17 + phase[3]) + 0.12 * Math.sin(a * 41 + phase[0] * 2);
      const prof = k === 0 || k === rings.length - 1 ? 0 : Math.sin((k / (rings.length - 1)) * Math.PI) ** 0.8;
      const h = Math.max(0, (120 + 620 * Math.max(0, ridge)) * prof * (0.7 + 0.3 * Math.sin(a * 2 + k)));
      pos.push(Math.cos(a) * rr, h - 4, Math.sin(a) * rr);
      tmp.copy(low).lerp(high, Math.min(1, h / 700));
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const W = SEG + 1;
  for (let k = 0; k < rings.length - 1; k++) {
    for (let i = 0; i < SEG; i++) {
      const a = k * W + i;
      const b = (k + 1) * W + i;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, propMaterial('hill'));
  m.name = 'exterior:hills';
  m.receiveShadow = false;
  m.castShadow = false;
  m.frustumCulled = false;
  return m;
}

/** Sky dome (rendered first, behind everything). */
let domeGeo: THREE.SphereGeometry | null = null;
export function makeSkyDome(): THREE.Mesh {
  domeGeo ??= new THREE.SphereGeometry(30000, 64, 32);
  domeGeo.userData.shared = true;
  const m = new THREE.Mesh(domeGeo, skyMaterial());
  m.name = 'exterior:sky';
  m.renderOrder = -1000;
  m.frustumCulled = false;
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}
