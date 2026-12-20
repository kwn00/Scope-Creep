/**
 * Procedural micro-detail textures for decor materials (fabric weave, orange-peel paint, plastic
 * grain, perforated sheet, leaf veins, quartz, rug designs, soil, contact-shadow blob).
 * Browser only: in Node (unit tests) every painter returns null and materials go untextured.
 */
import * as THREE from 'three';
import { fbm, rng } from '../util';

export const CAN_PAINT = typeof document !== 'undefined' && typeof document.createElement === 'function';

export interface TexSet {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
}

interface Px {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

function canvasOf(px: Px): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = px.w;
  c.height = px.h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(px.w, px.h);
  img.data.set(px.data);
  ctx.putImageData(img, 0, 0);
  return c;
}

let texBytes = 0;
let texCount = 0;

/** GPU memory of every decor texture created so far (RGBA8 + full mip chain), and their count. */
export function decorTextureStats(): { count: number; mb: number } {
  return { count: texCount, mb: Math.round((texBytes / (1024 * 1024)) * 10) / 10 };
}

export function texFromCanvas(c: HTMLCanvasElement, srgb: boolean, repeat: number | null, aniso = 8): THREE.Texture {
  texBytes += c.width * c.height * 4 * (4 / 3);
  texCount++;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  const wrap = repeat === null ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.wrapS = wrap;
  t.wrapT = wrap;
  if (repeat !== null) t.repeat.set(repeat, repeat);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = aniso;
  t.userData.shared = true;
  t.needsUpdate = true;
  return t;
}

function tex(px: Px, srgb: boolean, repeat: number | null): THREE.Texture {
  return texFromCanvas(canvasOf(px), srgb, repeat);
}

function newPx(w: number, h: number): Px {
  return { w, h, data: new Uint8ClampedArray(w * h * 4) };
}

/** Tileable height field → tangent-space normal map (OpenGL, +Y up). */
function normalPx(height: Float32Array, w: number, h: number, strength: number): Px {
  const out = newPx(w, h);
  for (let y = 0; y < h; y++) {
    const ym = ((y - 1 + h) % h) * w, yp = ((y + 1) % h) * w, yr = y * w;
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w, xp = (x + 1) % w;
      const dx = (height[yr + xp] - height[yr + xm]) * strength;
      const dy = (height[yp + x] - height[ym + x]) * strength;
      let nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const o = (yr + x) * 4;
      out.data[o] = (nx * 0.5 + 0.5) * 255;
      out.data[o + 1] = (ny * 0.5 + 0.5) * 255;
      out.data[o + 2] = (nz * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  return out;
}

function greyPx(values: Float32Array, w: number, h: number, lo = 0, hi = 1): Px {
  const out = newPx(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = (lo + (hi - lo) * values[i]) * 255;
    out.data[i * 4] = v;
    out.data[i * 4 + 1] = v;
    out.data[i * 4 + 2] = v;
    out.data[i * 4 + 3] = 255;
  }
  return out;
}

const cache = new Map<string, TexSet>();
function cached(key: string, make: () => TexSet): TexSet {
  if (!CAN_PAINT) return {};
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
}

// ───────────────────────────── fabric ─────────────────────────────
/** Basket-weave upholstery; one repeat = 6 cm. */
export function fabricTex(): TexSet {
  return cached('fabric', () => {
    const S = 256;
    const T = 8; // px per thread
    const fuzz = fbm(S, S, 64, 64, 2, 41, 0.5);
    const slub = fbm(S, S, 2, 24, 3, 42, 0.5);
    const h = new Float32Array(S * S);
    const col = newPx(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const i = y * S + x;
        const cx = Math.floor(x / T), cy = Math.floor(y / T);
        const warp = (cx + cy) % 2 === 0;
        const fx = (x % T) / T, fy = (y % T) / T;
        // thread profile across its width, slight dip at crossings
        const across = Math.sin((warp ? fx : fy) * Math.PI);
        const along = 0.85 + 0.15 * Math.sin((warp ? fy : fx) * Math.PI);
        const v = across * along * 0.8 + fuzz[i] * 0.25 + slub[i] * 0.15;
        h[i] = v;
        const c = 0.8 + v * 0.16 + (slub[i] - 0.5) * 0.08;
        const o = i * 4;
        col.data[o] = c * 255;
        col.data[o + 1] = c * 255;
        col.data[o + 2] = c * 255;
        col.data[o + 3] = 255;
      }
    }
    const R = 1 / 0.06;
    return { map: tex(col, true, R), normalMap: tex(normalPx(h, S, S, 2.2), false, R) };
  });
}

// ───────────────────────────── paint (orange peel) ─────────────────────────────
/** Powder-coat orange peel; one repeat = 25 cm. */
export function peelTex(): TexSet {
  return cached('peel', () => {
    const S = 256;
    const n = fbm(S, S, 24, 24, 3, 51, 0.55);
    const R = 1 / 0.25;
    const rough = new Float32Array(S * S);
    const lo = fbm(S, S, 3, 3, 3, 52, 0.5);
    for (let i = 0; i < S * S; i++) rough[i] = 0.78 + (lo[i] - 0.5) * 0.25 + (n[i] - 0.5) * 0.1;
    return { normalMap: tex(normalPx(n, S, S, 1.6), false, R), roughnessMap: tex(greyPx(rough, S, S), false, R) };
  });
}

// ───────────────────────────── plastic grain ─────────────────────────────
/** Fine sand-blasted plastic texture; one repeat = 8 cm. */
export function grainTex(): TexSet {
  return cached('grain', () => {
    const S = 128;
    const n = fbm(S, S, 32, 32, 2, 61, 0.5);
    const R = 1 / 0.08;
    return { normalMap: tex(normalPx(n, S, S, 1.2), false, R) };
  });
}

// ───────────────────────────── perforated sheet ─────────────────────────────
/** Round perforations on an 8 mm pitch (dark holes, raised rims); one repeat = 4 holes = 32 mm. */
export function perfTex(): TexSet {
  return cached('perf', () => {
    const S = 128;
    const P = 32; // px per hole
    const col = newPx(S, S);
    const h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        // staggered rows
        const row = Math.floor(y / P);
        const ox = row % 2 ? P / 2 : 0;
        const fx = ((x + ox) % P) / P - 0.5, fy = (y % P) / P - 0.5;
        const r = Math.hypot(fx, fy);
        const hole = r < 0.26 ? 1 : r < 0.32 ? (0.32 - r) / 0.06 : 0;
        const i = y * S + x;
        h[i] = 1 - hole;
        const c = 1 - hole * 0.92;
        col.data[i * 4] = c * 255;
        col.data[i * 4 + 1] = c * 255;
        col.data[i * 4 + 2] = c * 255;
        col.data[i * 4 + 3] = 255;
      }
    }
    const R = 1 / 0.032;
    return { map: tex(col, true, R), normalMap: tex(normalPx(h, S, S, 1.5), false, R) };
  });
}

// ───────────────────────────── leaf ─────────────────────────────
/** One leaf blade: u across (0‥1), v along the blade (0 = stem). Luminance + slight hue; tinted per plant. */
export function leafTex(): TexSet {
  return cached('leaf', () => {
    const W = 256, H = 512;
    const col = newPx(W, H);
    const h = new Float32Array(W * H);
    const n = fbm(W, H, 8, 16, 3, 71, 0.5);
    for (let y = 0; y < H; y++) {
      const v = y / (H - 1);
      for (let x = 0; x < W; x++) {
        const u = x / (W - 1);
        const du = Math.abs(u - 0.5);
        const i = y * W + x;
        const mid = Math.max(0, 1 - du / 0.012);
        // lateral veins: curving from the midrib toward the tip
        const vv = v * 11 - du * 9;
        const fv = vv - Math.floor(vv);
        const vein = Math.max(0, 1 - Math.abs(fv - 0.5) / 0.05) * Math.min(1, du * 8) * (1 - du * 1.6);
        const edge = Math.min(1, (0.5 - du) * 7);
        let lum = 0.62 + (n[i] - 0.5) * 0.12 + mid * 0.35 + vein * 0.14;
        lum *= 0.82 + 0.18 * edge;
        // lighter toward the base, a touch yellower at the midrib
        lum *= 0.94 + 0.1 * (1 - v);
        const o = i * 4;
        col.data[o] = Math.min(255, lum * 236 + mid * 30);
        col.data[o + 1] = Math.min(255, lum * 255);
        col.data[o + 2] = Math.min(255, lum * 214);
        col.data[o + 3] = 255;
        h[i] = 0.5 - mid * 0.5 - vein * 0.25 + n[i] * 0.1;
      }
    }
    return { map: tex(col, true, null), normalMap: tex(normalPx(h, W, H, 3), false, null) };
  });
}

// ───────────────────────────── quartz ─────────────────────────────
/** Engineered stone worktop: soft cloudy base with fine dark/bright specks; one repeat = 60 cm. */
export function stoneTex(): TexSet {
  return cached('stone', () => {
    const S = 512;
    const cloud = fbm(S, S, 4, 4, 4, 81, 0.55);
    const fine = fbm(S, S, 128, 128, 1, 82, 0.5);
    const rand = rng(83);
    const col = newPx(S, S);
    for (let i = 0; i < S * S; i++) {
      const c = 0.9 + (cloud[i] - 0.5) * 0.08 + (fine[i] - 0.5) * 0.05;
      col.data[i * 4] = c * 246;
      col.data[i * 4 + 1] = c * 243;
      col.data[i * 4 + 2] = c * 238;
      col.data[i * 4 + 3] = 255;
    }
    // specks
    for (let k = 0; k < 9000; k++) {
      const x = Math.floor(rand() * S), y = Math.floor(rand() * S);
      const t = rand();
      const v = t < 0.6 ? 90 + rand() * 60 : t < 0.85 ? 160 + rand() * 40 : 255;
      const r = rand() < 0.15 ? 1 : 0;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const o = ((((y + dy) + S) % S) * S + (((x + dx) + S) % S)) * 4;
          col.data[o] = v;
          col.data[o + 1] = v * 0.98;
          col.data[o + 2] = v * 0.95;
        }
      }
    }
    const R = 1 / 0.6;
    return { map: tex(col, true, R) };
  });
}

// ───────────────────────────── soil ─────────────────────────────
export function soilTex(): TexSet {
  return cached('soil', () => {
    const S = 256;
    const n = fbm(S, S, 32, 32, 3, 91, 0.6);
    const g = fbm(S, S, 96, 96, 1, 92, 0.5);
    const col = newPx(S, S);
    const h = new Float32Array(S * S);
    for (let i = 0; i < S * S; i++) {
      const v = 0.55 + (n[i] - 0.5) * 0.7 + (g[i] - 0.5) * 0.5;
      col.data[i * 4] = 92 * v;
      col.data[i * 4 + 1] = 66 * v;
      col.data[i * 4 + 2] = 48 * v;
      col.data[i * 4 + 3] = 255;
      h[i] = n[i] * 0.6 + g[i] * 0.4;
    }
    const R = 1 / 0.2;
    return { map: tex(col, true, R), normalMap: tex(normalPx(h, S, S, 4), false, R) };
  });
}

// ───────────────────────────── contact blob ─────────────────────────────
/** Soft rounded-rectangle falloff (white, alpha = occlusion); stretched over an object's footprint. */
export function blobTex(): TexSet {
  return cached('blob', () => {
    const S = 128;
    const px = newPx(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = Math.abs((x + 0.5) / S - 0.5) * 2;
        const v = Math.abs((y + 0.5) / S - 0.5) * 2;
        // superellipse distance (rounded rect), soft falloff in the outer 45 %
        const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 4), 0.25);
        const a = d < 0.5 ? 1 : d > 1 ? 0 : Math.pow(1 - (d - 0.5) / 0.5, 1.6);
        const o = (y * S + x) * 4;
        px.data[o] = 255;
        px.data[o + 1] = a * 255;
        px.data[o + 2] = 255;
        px.data[o + 3] = 255;
      }
    }
    return { map: tex(px, false, null) };
  });
}

// ───────────────────────────── louvers ─────────────────────────────
/**
 * One venetian-blind slat per tile (v), constant along u: a softly convex slat with a top highlight
 * and a thin shadowed gap. Drawn as ONE textured band instead of dozens of 2 mm slats, so mipmapping
 * averages the stripes a few metres away instead of the geometry aliasing into moiré.
 */
export function louverTex(): TexSet {
  return cached('louver', () => {
    const W = 8, H = 64;
    const col = newPx(W, H);
    const hgt = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      // canvas row 0 = top of the tile = top of the slat (CanvasTexture flips Y: v 1 at the top)
      const t = (y + 0.5) / H;
      const gap = t > 0.9;
      const s = gap ? 0 : t / 0.9;                      // 0 top edge … 1 bottom edge of the slat face
      const shade = gap ? 0.34 : 0.8 + 0.2 * Math.cos((s - 0.22) * Math.PI * 0.9) - (s > 0.86 ? (s - 0.86) * 1.6 : 0);
      const hv = gap ? 0 : Math.sin(Math.PI * Math.min(1, s * 1.05));
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const v = Math.max(0, Math.min(255, shade * 255));
        col.data[i * 4] = v;
        col.data[i * 4 + 1] = v;
        col.data[i * 4 + 2] = v;
        col.data[i * 4 + 3] = 255;
        hgt[i] = hv;
      }
    }
    return { map: tex(col, true, null), normalMap: tex(normalPx(hgt, W, H, 2.2), false, null) };
  });
}

// ───────────────────────────── rugs ─────────────────────────────
/**
 * Four rug designs in a 2×2 atlas (512 px each): modern blocks, kilim diamonds, bordered plain,
 * soft circles. Pile fibre noise is painted in; the normal map adds tufting.
 */
export function rugTex(): TexSet {
  return cached('rug', () => {
    const S = 1024, C = 512;
    const col = newPx(S, S);
    const h = new Float32Array(S * S);
    // fibre noise from a small tile (cheap), low-frequency blotches from a coarse field
    const T = 128;
    const fibT = fbm(T, T, 64, 64, 1, 101, 0.5);
    const blotT = fbm(T, T, 4, 4, 2, 102, 0.5);
    const pal: Array<Array<[number, number, number]>> = [
      [[236, 228, 214], [58, 140, 134], [236, 122, 92], [42, 56, 76], [214, 196, 160]],
      [[224, 205, 176], [176, 74, 58], [40, 52, 74], [232, 222, 200], [196, 140, 72]],
      [[92, 108, 124], [70, 84, 100], [226, 220, 206], [64, 150, 146], [120, 134, 148]],
      [[232, 226, 214], [214, 168, 120], [96, 150, 154], [204, 112, 96], [180, 180, 172]],
    ];
    const cxs = [0.3, 0.68, 0.5, 0.2, 0.8], cys = [0.35, 0.3, 0.7, 0.75, 0.72], rs = [0.18, 0.12, 0.16, 0.08, 0.1];
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const d = (y >= C ? 2 : 0) + (x >= C ? 1 : 0);
        const u = (x % C) / C, v = (y % C) / C;
        const P = pal[d];
        const b = Math.min(u, 1 - u, v, 1 - v);
        const fib = fibT[(y % T) * T + (x % T)];
        // bilinear (not nearest) lookup of the coarse field: nearest gave 8 px stair-steps
        const bx = x / 8, by = y / 8;
        const bx0 = Math.floor(bx), by0 = Math.floor(by);
        const tx = bx - bx0, ty = by - by0;
        const r0 = (by0 % T) * T, r1 = ((by0 + 1) % T) * T, c0 = bx0 % T, c1 = (bx0 + 1) % T;
        const blot = (blotT[r0 + c0] * (1 - tx) + blotT[r0 + c1] * tx) * (1 - ty) + (blotT[r1 + c0] * (1 - tx) + blotT[r1 + c1] * tx) * ty;
        let k = 0;
        /** Soft tone-on-tone blend towards palette entry 4 (design 2's heathered field), 0‥1. */
        let heather = 0;
        if (d === 0) {
          if (b < 0.035) k = 3;
          else if (b < 0.05) k = 0;
          else if (b < 0.058) k = 4;
          else {
            const gx = Math.floor(u * 5), gy = Math.floor(v * 4);
            const hsh = (gx * 7 + gy * 13 + gx * gy * 3) % 9;
            k = hsh < 4 ? 0 : hsh < 6 ? 1 : hsh < 8 ? 4 : 2;
            const lx = (u * 5) % 1, ly = (v * 4) % 1;
            if (Math.abs(lx - 0.5) > 0.47 || Math.abs(ly - 0.5) > 0.47) k = 0;
          }
        } else if (d === 1) {
          if (b < 0.04) k = 2;
          else if (b < 0.06) k = 3;
          else if (b < 0.07) k = 1;
          else {
            const band = Math.floor(v * 6);
            const lx = (u * 8) % 1, ly = (v * 6) % 1;
            const dd = Math.abs(lx - 0.5) + Math.abs(ly - 0.5);
            k = dd < 0.18 ? (band % 2 ? 2 : 1) : dd < 0.26 ? 3 : dd < 0.32 ? 4 : 0;
            if (Math.abs(ly - 0.5) > 0.46) k = 2;
          }
        } else if (d === 2) {
          if (b < 0.03) k = 1;
          else if (b < 0.045) k = 2;
          else if (b < 0.075) k = 0;
          else if (b < 0.083) k = 3;
          else if (b > 0.1 && b < 0.106) k = 4;
          else {
            // heathered field: a soft low-frequency tonal drift, never a hard-edged stain
            const t = Math.min(1, Math.max(0, (blot - 0.38) / 0.3));
            heather = t * t * (3 - 2 * t) * 0.45;
          }
        } else {
          if (b < 0.03) k = 1;
          else {
            k = 0;
            for (let c = 0; c < 5; c++) {
              const r = Math.hypot(u - cxs[c], v - cys[c]);
              if (r < rs[c]) k = (c % 3) + 1;
              else if (r < rs[c] + 0.012) k = 4;
            }
          }
        }
        const i = y * S + x;
        const f = 0.9 + fib * 0.12 + (blot - 0.5) * 0.06;
        const c = P[k];
        const c4 = P[4];
        col.data[i * 4] = (c[0] + (c4[0] - c[0]) * heather) * f;
        col.data[i * 4 + 1] = (c[1] + (c4[1] - c[1]) * heather) * f;
        col.data[i * 4 + 2] = (c[2] + (c4[2] - c[2]) * heather) * f;
        col.data[i * 4 + 3] = 255;
        h[i] = fib * 0.8 + (k === 0 ? 0.1 : 0.2);
      }
    }
    return { map: tex(col, true, null), normalMap: tex(normalPx(h, S, S, 1.2), false, null) };
  });
}

/** Atlas rect of rug design `i` (0‥3). */
export function rugRect(i: number): readonly [number, number, number, number] {
  const d = ((i % 4) + 4) % 4;
  return [(d % 2) * 0.5, Math.floor(d / 2) * 0.5, 0.5, 0.5];
}
