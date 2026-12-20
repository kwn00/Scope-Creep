/**
 * Geometry + shared visual helpers for props and gameplay elements: atlas-mapped (rounded) boxes,
 * vertex colours, merging, the element quality tier, node-safe canvases and a few cached procedural
 * textures (soft glow, brushed metal, diamond plate, orange-peel paint) used by props, plates,
 * doors, lasers, the exit elevator and signs.
 *
 * Everything here is safe to import in Node (vitest): nothing touches the DOM at import time and
 * every canvas helper returns null when no 2D canvas is available.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Quality } from '../types';

// ───────────────────────────── quality tier ─────────────────────────────
let qualityOverride: Quality | null = null;
const QUALITIES: readonly Quality[] = ['low', 'medium', 'high', 'ultra'];

/**
 * Set the graphics tier used by prop / element / sign visuals built from now on (call before a
 * level is built). Without a call, the tier is read from the saved settings (localStorage), else
 * 'high'.
 */
export function setArtQuality(q: Quality): void {
  qualityOverride = QUALITIES.includes(q) ? q : null;
}

export function artQuality(): Quality {
  if (qualityOverride) return qualityOverride;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem('scope-creep:v1');
      if (raw) {
        const q = (JSON.parse(raw) as { settings?: { quality?: unknown } })?.settings?.quality;
        if (typeof q === 'string' && (QUALITIES as readonly string[]).includes(q)) return q as Quality;
      }
    }
  } catch {
    /* storage blocked / corrupt: default */
  }
  return 'high';
}

/** 0 low · 1 medium · 2 high · 3 ultra */
export function qualityLevel(q: Quality = artQuality()): number {
  return Math.max(0, QUALITIES.indexOf(q));
}

// ───────────────────────────── atlas boxes ─────────────────────────────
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

/** Rounded box with metric UVs (1 UV unit = `perMetre`⁻¹ m) on every face: for tiling textures. */
export function metricBox(w: number, h: number, d: number, radius: number, perMetre = 1, segments = 2): THREE.BufferGeometry {
  const g: THREE.BufferGeometry =
    radius > 0 ? new RoundedBoxGeometry(w, h, d, segments, radius) : new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.clearGroups();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i)), az = Math.abs(nrm.getZ(i));
    let u: number, v: number;
    if (ax >= ay && ax >= az) { u = z; v = y; } else if (ay >= az) { u = x; v = z; } else { u = x; v = y; }
    uv.setXY(i, u * perMetre, v * perMetre);
  }
  uv.needsUpdate = true;
  return g;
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

/** Thin rounded slab whose front (+Z) face carries the full [0,1]² UV range and sides a single texel. */
export function frontMappedSlab(w: number, h: number, d: number, radius: number, sideUV: [number, number] = [0.002, 0.002]): THREE.BufferGeometry {
  const g = radius > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, d / 2 - 1e-4)) : new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.clearGroups();
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    if (nrm.getZ(i) > 0.7) uv.setXY(i, clamp01(pos.getX(i) / w + 0.5), clamp01(pos.getY(i) / h + 0.5));
    else uv.setXY(i, sideUV[0], sideUV[1]);
  }
  uv.needsUpdate = true;
  return g;
}

// ───────────────────────────── node-safe canvases ─────────────────────────────
export interface Canvas2DSafe {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
}

/** A 2D canvas, or null where none exists (Node tests, blocked canvas). */
export function canvas2d(w: number, h: number): Canvas2DSafe | null {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return null;
    return { canvas, ctx, w: canvas.width, h: canvas.height };
  } catch {
    return null;
  }
}

/** Canvas → texture (sRGB colour by default), mipmapped, anisotropic. */
export function canvasTexture(c: Canvas2DSafe, opts: { srgb?: boolean; repeat?: boolean; mipmaps?: boolean } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c.canvas);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  const wrap = opts.repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapS = wrap;
  t.wrapT = wrap;
  const mips = opts.mipmaps !== false;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Flag a cached resource so level-unload disposal (disposeObject / disposeArtObject) leaves it alone. */
export function shared<T extends { userData: Record<string, unknown> }>(o: T): T {
  o.userData.shared = true;
  return o;
}

/** Deterministic PRNG (mulberry32). */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tangent-space normal map from a height field (wrapping or clamped borders). */
export function normalFromHeight(height: Float32Array, w: number, h: number, strength: number, wrap = true): Canvas2DSafe | null {
  const c = canvas2d(w, h);
  if (!c) return null;
  const img = c.ctx.createImageData(w, h);
  const px = img.data;
  for (let y = 0; y < h; y++) {
    const yu = y === 0 ? (wrap ? h - 1 : 0) : y - 1;
    const yd = y === h - 1 ? (wrap ? 0 : h - 1) : y + 1;
    for (let x = 0; x < w; x++) {
      const xl = x === 0 ? (wrap ? w - 1 : 0) : x - 1;
      const xr = x === w - 1 ? (wrap ? 0 : w - 1) : x + 1;
      const dx = (height[y * w + xr] - height[y * w + xl]) * 0.5;
      const dy = (height[yd * w + x] - height[yu * w + x]) * 0.5;
      let nx = -dx * strength;
      let ny = dy * strength;
      const inv = 1 / Math.hypot(nx, ny, 1);
      nx *= inv;
      ny *= inv;
      const o = (y * w + x) * 4;
      px[o] = (nx * 0.5 + 0.5) * 255;
      px[o + 1] = (ny * 0.5 + 0.5) * 255;
      px[o + 2] = (inv * 0.5 + 0.5) * 255;
      px[o + 3] = 255;
    }
  }
  c.ctx.putImageData(img, 0, 0);
  return c;
}

/** Luminance (0‥1) of a canvas as a height field. */
export function heightOf(c: Canvas2DSafe): Float32Array {
  const d = c.ctx.getImageData(0, 0, c.w, c.h).data;
  const out = new Float32Array(c.w * c.h);
  for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
  return out;
}

/** Tileable value noise (bilinear-smoothstep lattice), `cells` lattice cells across, `oct` octaves. */
export function tileNoise(w: number, h: number, cellsX: number, cellsY: number, oct: number, seed: number, gain = 0.5): Float32Array {
  const out = new Float32Array(w * h);
  const rand = prng(seed);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < oct; o++) {
    const cx = Math.max(1, Math.round(cellsX * 2 ** o));
    const cy = Math.max(1, Math.round(cellsY * 2 ** o));
    const lat = new Float32Array(cx * cy);
    for (let i = 0; i < lat.length; i++) lat[i] = rand();
    for (let y = 0; y < h; y++) {
      const fy = (y * cy) / h;
      const iy = Math.floor(fy);
      let ty = fy - iy;
      ty = ty * ty * (3 - 2 * ty);
      const r0 = (iy % cy) * cx;
      const r1 = ((iy + 1) % cy) * cx;
      for (let x = 0; x < w; x++) {
        const fx = (x * cx) / w;
        const ix = Math.floor(fx);
        let tx = fx - ix;
        tx = tx * tx * (3 - 2 * tx);
        const x0 = ix % cx;
        const x1 = (ix + 1) % cx;
        const a = lat[r0 + x0] + (lat[r0 + x1] - lat[r0 + x0]) * tx;
        const b = lat[r1 + x0] + (lat[r1 + x1] - lat[r1 + x0]) * tx;
        out[y * w + x] += (a + (b - a) * ty) * amp;
      }
    }
    total += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Grey-scale field → canvas (for roughness / metalness maps). */
export function fieldCanvas(f: Float32Array, w: number, h: number, map: (v: number) => number): Canvas2DSafe | null {
  const c = canvas2d(w, h);
  if (!c) return null;
  const img = c.ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = Math.max(0, Math.min(255, map(f[i]) * 255));
    img.data[i * 4] = v;
    img.data[i * 4 + 1] = v;
    img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  c.ctx.putImageData(img, 0, 0);
  return c;
}

// ───────────────────────────── cached textures ─────────────────────────────
const texCache = new Map<string, THREE.Texture | null>();
function cached(key: string, make: () => THREE.Texture | null): THREE.Texture | null {
  if (!texCache.has(key)) {
    const t = make();
    if (t) shared(t);
    texCache.set(key, t);
  }
  return texCache.get(key) ?? null;
}

/** Soft radial glow (white centre → transparent), for additive halos / light spill. Shared. */
export function glowTexture(): THREE.Texture | null {
  return cached('glow', () => {
    const c = canvas2d(128, 128);
    if (!c) return null;
    const g = c.ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    // roughly gaussian falloff
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      g.addColorStop(t, `rgba(255,255,255,${Math.exp(-t * t * 5.2) * (1 - t)})`);
    }
    c.ctx.fillStyle = g;
    c.ctx.fillRect(0, 0, 128, 128);
    return canvasTexture(c, { srgb: false });
  });
}

/** Soft rounded-rect shadow blob (for contact shadows behind signs / under consoles). Shared. */
export function softRectTexture(): THREE.Texture | null {
  return cached('softRect', () => {
    const S = 128;
    const c = canvas2d(S, S);
    if (!c) return null;
    const img = c.ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = Math.max(0, Math.abs((x + 0.5) / S - 0.5) * 2 - 0.55) / 0.45;
        const dy = Math.max(0, Math.abs((y + 0.5) / S - 0.5) * 2 - 0.55) / 0.45;
        const d = Math.min(1, Math.hypot(dx, dy));
        const a = (1 - d) * (1 - d) * (1 + 2 * d) * 0.999; // smooth falloff
        const o = (y * S + x) * 4;
        img.data[o] = 0;
        img.data[o + 1] = 0;
        img.data[o + 2] = 0;
        img.data[o + 3] = a * 255;
      }
    }
    c.ctx.putImageData(img, 0, 0);
    return canvasTexture(c, { srgb: false });
  });
}

/**
 * Brushed-metal detail: a tileable streak field (streaks along U). Returns roughness and normal
 * maps (linear). Repeat ≈ 1 per 0.5 m looks right.
 */
export function brushedMaps(): { roughness: THREE.Texture | null; normal: THREE.Texture | null } {
  const make = (kind: 'r' | 'n'): THREE.Texture | null => {
    const W = 256, H = 256;
    const streak = tileNoise(W, H, 2, 96, 3, 4242, 0.55);
    const fine = tileNoise(W, H, 1, 256, 1, 4243, 0.5);
    const f = new Float32Array(W * H);
    for (let i = 0; i < f.length; i++) f[i] = streak[i] * 0.7 + fine[i] * 0.3;
    if (kind === 'r') {
      const c = fieldCanvas(f, W, H, (v) => 0.26 + (v - 0.5) * 0.22);
      return c ? canvasTexture(c, { srgb: false, repeat: true }) : null;
    }
    const c = normalFromHeight(f, W, H, 2.2);
    return c ? canvasTexture(c, { srgb: false, repeat: true }) : null;
  };
  return { roughness: cached('brushedR', () => make('r')), normal: cached('brushedN', () => make('n')) };
}

let diamondHeight: Float32Array | null = null;
/** Height field of a tileable diamond tread: two lugs per cell in a staggered herringbone. */
function diamondField(S: number): Float32Array {
  if (diamondHeight) return diamondHeight;
  const h = new Float32Array(S * S);
  const wear = tileNoise(S, S, 4, 4, 3, 9191, 0.5);
  const cells = 4;
  const cs = S / cells;
  const c45 = Math.SQRT1_2;
  const ru = 1 / (cs * 0.36), rv = 1 / (cs * 0.085);
  for (let y = 0; y < S; y++) {
    const cy0 = Math.floor(y / cs);
    for (let x = 0; x < S; x++) {
      const cx0 = Math.floor(x / cs);
      let best = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const cx = cx0 + i, cy = cy0 + j;
          const s = ((cx + cy) % 2 + 2) % 2 === 0 ? 1 : -1; // ±45° alternating (cells even ⇒ wraps cleanly)
          const dx = x - (cx + 0.5) * cs, dy = y - (cy + 0.5) * cs;
          const u = (dx + s * dy) * c45, v = (-s * dx + dy) * c45;
          const d = (u * ru) * (u * ru) + (v * rv) * (v * rv);
          if (d < 1) { const hv = Math.sqrt(1 - d); if (hv > best) best = hv; }
        }
      }
      h[y * S + x] = best * 0.9 + wear[y * S + x] * 0.1;
    }
  }
  diamondHeight = h;
  return h;
}

/** Diamond (tread) plate normal + roughness maps, tileable; 1 repeat ≈ 0.24 m. */
export function diamondPlateMaps(): { normal: THREE.Texture | null; roughness: THREE.Texture | null } {
  const S = 256;
  const normal = cached('diamondN', () => {
    const c = normalFromHeight(diamondField(S), S, S, 6);
    return c ? canvasTexture(c, { srgb: false, repeat: true }) : null;
  });
  // lugs are polished by foot traffic (smoother), valleys rougher
  const roughness = cached('diamondR', () => {
    const c = fieldCanvas(diamondField(S), S, S, (v) => 0.55 - v * 0.3);
    return c ? canvasTexture(c, { srgb: false, repeat: true }) : null;
  });
  return { normal, roughness };
}

/**
 * Build the shared procedural textures now (≈ a few hundred ms of canvas work): call once behind
 * the boot loading bar so the first level load doesn't pay for it.
 */
export function warmArtCaches(): void {
  glowTexture();
  softRectTexture();
  brushedMaps();
  diamondPlateMaps();
  orangePeelNormal();
  paperNormal();
}

/** Fine orange-peel (powder coat / gloss paint) normal map, tileable. 1 repeat ≈ 0.25 m. */
export function orangePeelNormal(): THREE.Texture | null {
  return cached('peel', () => {
    const S = 256;
    const f = tileNoise(S, S, 24, 24, 2, 777, 0.45);
    const c = normalFromHeight(f, S, S, 1.6);
    return c ? canvasTexture(c, { srgb: false, repeat: true }) : null;
  });
}

/** Fine paper/fibre normal map, tileable (memo paper, posters, cardboard tape). */
export function paperNormal(): THREE.Texture | null {
  return cached('paper', () => {
    const S = 256;
    const f = tileNoise(S, S, 32, 32, 3, 5150, 0.55);
    const rand = prng(99);
    // a few fibres
    for (let i = 0; i < 700; i++) {
      const x0 = rand() * S, y0 = rand() * S, a = rand() * Math.PI, len = 3 + rand() * 9;
      for (let t = 0; t < len; t++) {
        const x = Math.floor(x0 + Math.cos(a) * t + S) % S;
        const y = Math.floor(y0 + Math.sin(a) * t + S) % S;
        f[y * S + x] += 0.18;
      }
    }
    const c = normalFromHeight(f, S, S, 1.1);
    return c ? canvasTexture(c, { srgb: false, repeat: true }) : null;
  });
}

// ───────────────────────────── glow helpers ─────────────────────────────
/**
 * Camera-facing additive glow (soft halo) — reads as bloom even without post-processing and adds
 * to it with. `color` sRGB; `intensity` multiplies the colour (HDR > 1 lets bloom pick it up).
 * Returns null when no canvas is available (Node).
 */
export function makeGlowSprite(color: THREE.ColorRepresentation, size: number, intensity = 1, opacity = 1): THREE.Sprite | null {
  const tex = glowTexture();
  if (!tex) return null;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    color: new THREE.Color(color).multiplyScalar(intensity),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  });
  const s = new THREE.Sprite(mat);
  s.scale.setScalar(size);
  s.renderOrder = 6;
  s.castShadow = false;
  s.receiveShadow = false;
  s.name = 'glow';
  return s;
}

/** Flat additive glow quad (light spill on a floor / wall). Plane in XY facing +Z. */
export function makeGlowQuad(color: THREE.ColorRepresentation, w: number, h: number, intensity = 1, opacity = 1): THREE.Mesh | null {
  const tex = glowTexture();
  if (!tex) return null;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: new THREE.Color(color).multiplyScalar(intensity),
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    fog: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.renderOrder = 4;
  m.castShadow = false;
  m.receiveShadow = false;
  m.name = 'glow-quad';
  return m;
}

/** Soft dark contact shadow quad (multiply-ish via normal blending, black with alpha). XY plane facing +Z. */
export function makeContactShadow(w: number, h: number, opacity = 0.35): THREE.Mesh | null {
  const tex = softRectTexture();
  if (!tex) return null;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: 0x000000,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.renderOrder = 1;
  m.castShadow = false;
  m.receiveShadow = false;
  m.name = 'contact-shadow';
  return m;
}
