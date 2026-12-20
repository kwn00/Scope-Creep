/**
 * Turning float fields into texture data: tangent-space normal maps from height fields, cavity
 * ambient occlusion, ORM packing (R = occlusion, G = roughness, B = metalness — the channels three.js
 * reads from aoMap / roughnessMap / metalnessMap) and RGBA byte buffers. DOM- and three-free.
 */
import { blur, cloneField, type Field, resize } from './noise';

/** RGBA8 image (row 0 = bottom = v 0, matching an un-flipped DataTexture). Writes clamp + round. */
export interface Img {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

export function img(w: number, h = w): Img {
  const data = new Uint8ClampedArray(w * h * 4);
  new Uint32Array(data.buffer).fill(0xff000000); // opaque black (little-endian RGBA)
  return { w, h, data };
}

/** The generated texture set of one material (images are tiling, one repeat each). */
export interface PbrImages {
  albedo: Img;
  normal?: Img;
  /** R = ambient occlusion, G = roughness, B = metalness. */
  orm?: Img;
  emissive?: Img;
}

/**
 * Tangent-space normal map (OpenGL / three.js convention: +X = +u, +Y = +v) from a height field.
 * `heightMm` converts field units to millimetres and `texelMm` is the size of one texel, so slopes
 * are physical; `strength` exaggerates them (artistic). Central differences, wrapped.
 */
export function normalMap(hf: Field, texelMm: number, heightMm: number, strength = 1): Img {
  const { w, h, d } = hf;
  const out = img(w, h);
  const o = out.data;
  const k = (heightMm * strength) / (2 * texelMm);
  for (let y = 0; y < h; y++) {
    const ru = ((y + 1) % h) * w;
    const rd = ((y - 1 + h) % h) * w;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const xl = x === 0 ? w - 1 : x - 1;
      const xr = x === w - 1 ? 0 : x + 1;
      const nx = -(d[row + xr] - d[row + xl]) * k;
      const ny = -(d[ru + x] - d[rd + x]) * k;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const p = (row + x) * 4;
      o[p] = (nx * inv * 0.5 + 0.5) * 255;
      o[p + 1] = (ny * inv * 0.5 + 0.5) * 255;
      o[p + 2] = (inv * 0.5 + 0.5) * 255;
    }
  }
  return out;
}

/**
 * Cavity occlusion from a height field: texels lower than their blurred neighbourhood are occluded.
 * `radiusPx` ≈ size of the cavities, `k` = occlusion per field unit of depth, floor = min AO.
 */
export function cavityAO(hf: Field, radiusPx: number, k: number, floor = 0.35): Field {
  const b = blur(cloneField(hf), radiusPx, radiusPx, 2);
  const out = b; // reuse
  for (let i = 0; i < hf.d.length; i++) {
    const v = 1 - Math.max(0, b.d[i] - hf.d[i]) * k;
    out.d[i] = v < floor ? floor : v > 1 ? 1 : v;
  }
  return out;
}

/** Pack occlusion / roughness / metalness fields (any may be a constant) into an ORM image. */
export function ormImage(w: number, ao: Field | number, rough: Field | number, metal: Field | number = 0): Img {
  const out = img(w, w);
  const o = out.data;
  const sz = w * w;
  const plane = (src: Field | number, c: number): void => {
    if (typeof src === 'number') {
      const v = src * 255;
      for (let i = 0; i < sz; i++) o[i * 4 + c] = v;
      return;
    }
    const d = resize(src, w, w).d;
    for (let i = 0; i < sz; i++) o[i * 4 + c] = d[i] * 255;
  };
  plane(ao, 0);
  plane(rough, 1);
  plane(metal, 2);
  return out;
}

export function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v + 0.5;
}

/** Box-downsample an RGBA image by an integer factor (used for half-resolution ORM maps). */
export function downsample(src: Img, factor: number): Img {
  if (factor <= 1) return src;
  const w = Math.max(1, Math.floor(src.w / factor));
  const h = Math.max(1, Math.floor(src.h / factor));
  const out = img(w, h);
  const inv = 1 / (factor * factor);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 4; c++) {
        let s = 0;
        for (let j = 0; j < factor; j++) {
          const row = (y * factor + j) * src.w;
          for (let i = 0; i < factor; i++) s += src.data[(row + x * factor + i) * 4 + c];
        }
        out.data[(y * w + x) * 4 + c] = s * inv;
      }
    }
  }
  return out;
}

/** sRGB hex → [r,g,b] in 0‥1 (sRGB-encoded, i.e. what goes into an sRGB albedo texture). */
export function hex(c: string): [number, number, number] {
  const s = c.replace('#', '');
  const n = parseInt(s.length === 3 ? s.split('').map((ch) => ch + ch).join('') : s, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function mix3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
