/**
 * Prop meshes. The shipped look comes from Blender-built models (src/art/heroProps.ts loads them,
 * src/art/heroPrint.ts prints their labels); the procedural meshes below are the fallback for a prop whose
 * files are missing. Either way every mesh is built so that at scale 1 its bounds match the collider in
 * src/catalog.ts with the origin at the collider centre (the mug handle, the duck's beak / tail tip and
 * a few millimetres of tape / ribbon / bow may poke out a little).
 *
 * Procedural fallback:
 *
 * Detail comes from per-prop canvas atlases (colour + normal + roughness[/metalness]) painted once
 * and cached, bevelled geometry, and physically based materials (clearcoat glaze / resin / varnish,
 * satin sheen, anisotropic brushed steel) on the high tiers.
 *
 * Quality tiers (artQuality(), see geom.ts): low = colour maps only, standard materials, small
 * atlases · medium = + normal/roughness maps · high = + physical materials (clearcoat, sheen,
 * anisotropy) · ultra = high with 1.5–2× atlas resolution.
 * Templates are cached per (kind, label[, lang], tier) and cloned per call (geometry/material shared).
 */
import * as THREE from 'three';
import { getLang, tx } from '../i18n';
import type { PropKind } from '../types';
import { heroAsset, heroMaterial, heroPlanned, type HeroAsset } from './heroProps';
import { heroPrint, printLocalised } from './heroPrint';
import {
  atlasBox,
  brushedMaps,
  type Canvas2DSafe,
  canvas2d,
  canvasTexture,
  ellipsoid,
  flatUV,
  heightOf,
  merge,
  metricBox,
  normalFromHeight,
  orangePeelNormal,
  prng,
  qualityLevel,
  type Rect,
  remapUV,
  shadowMesh,
  shared,
  sixOf,
  tileNoise,
  tint,
} from './geom';
import { drawLines, fitText, FONT_HAND, FONT_SANS, hashString, PALETTE, roundRect, setLetterSpacing } from './util';

const FONT_STENCIL = "'Stardos Stencil','Black Ops One','Impact','Haettenschweiler','Arial Black'," + FONT_SANS;
const TAU = Math.PI * 2;

const templates = new Map<string, THREE.Object3D>();

/** Kinds whose template embeds localised decoration text (cache must be per language). */
const LOCALISED: ReadonlySet<PropKind> = new Set<PropKind>(['cabinet', 'mvp']);

/** Tier of the template being built (0 low … 3 ultra). */
let T = 2;

/**
 * Build a prop mesh. Origin = collider centre; bounds match PROP_CATALOG at scale 1; every mesh casts
 * and receives shadows. Each call returns a NEW Object3D sharing cached geometry/materials.
 * `label` is printed on crate / mvp / binder / mug.
 */
export function buildPropMesh(kind: PropKind, label?: string): THREE.Object3D {
  const lbl = label?.trim() ? label.trim() : undefined;
  const tier = qualityLevel();
  const hero = heroAsset(kind);
  const localised = hero ? printLocalised(kind) : LOCALISED.has(kind);
  const key = `${hero ? 'hero|' : ''}${kind}|${lbl ?? ''}${localised ? `|${getLang()}` : ''}|q${tier}`;
  let tpl = templates.get(key);
  if (!tpl) {
    T = tier;
    tpl = hero ? buildHero(hero, lbl, tier) : buildTemplate(kind, lbl);
    tpl.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        shared(m.geometry);
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          shared(mat);
          const rec = mat as unknown as Record<string, unknown>;
          for (const k of Object.keys(rec)) {
            const v = rec[k] as THREE.Texture | undefined;
            if (v && (v as THREE.Texture).isTexture) shared(v);
          }
        }
      }
    });
    templates.set(key, tpl);
  }
  const obj = tpl.clone(true);
  obj.userData = { kind, label: lbl };
  return obj;
}

/** The Blender model of a prop: one mesh per shading slot, all sharing its maps and print. */
function buildHero(a: HeroAsset, label: string | undefined, tier: number): THREE.Object3D {
  const g = new THREE.Group();
  g.name = `prop:${a.kind}`;
  const print = heroPrint(a, label, tier);
  for (const p of a.parts) {
    const m = shadowMesh(p.geometry, heroMaterial(a, p.slot, tier, p.geometry.getAttribute('inkUv') ? print : null), `${a.kind}-${p.slot}`);
    m.userData.gi = 'volume';
    g.add(m);
  }
  return g;
}

/**
 * Optional warm-up (e.g. behind the boot loading bar): builds the default-label templates of every
 * kind for the current tier so the first level load doesn't pay for texture generation. Kinds that come
 * from a model file are skipped: their preloader runs per level.
 */
export function warmPropTemplates(kinds: PropKind[] = ['crate', 'mvp', 'mug', 'ball', 'duck', 'plank', 'cabinet', 'binder', 'die', 'cone']): void {
  for (const k of kinds) if (!heroPlanned(k)) buildPropMesh(k);
}

function buildTemplate(kind: PropKind, label: string | undefined): THREE.Object3D {
  const g = new THREE.Group();
  g.name = `prop:${kind}`;
  switch (kind) {
    case 'crate': buildCrate(g, label ?? 'SCOPE'); break;
    case 'mvp': buildMvp(g, label); break;
    case 'mug': buildMug(g, label); break;
    case 'ball': buildBall(g); break;
    case 'duck': buildDuck(g); break;
    case 'plank': buildRuler(g); break;
    case 'cabinet': buildCabinet(g); break;
    case 'binder': buildBinder(g, label ?? 'SPECS'); break;
    case 'die': buildDie(g); break;
    case 'cone': buildCone(g); break;
  }
  return g;
}

// ───────────────────────────── shared helpers ─────────────────────────────
function mk(w: number, h: number): Canvas2DSafe {
  const c = canvas2d(w, h);
  if (!c) throw new Error('art/props: 2D canvas not available');
  return c;
}

const PHYSICAL_ONLY = [
  'clearcoat', 'clearcoatRoughness', 'clearcoatMap', 'clearcoatRoughnessMap', 'clearcoatNormalMap', 'clearcoatNormalScale',
  'sheen', 'sheenColor', 'sheenRoughness', 'anisotropy', 'anisotropyRotation', 'anisotropyMap',
  'specularIntensity', 'specularColor', 'ior', 'iridescence', 'transmission', 'thickness',
] as const;

/**
 * Prop material for the current tier: MeshPhysicalMaterial on high/ultra, MeshStandardMaterial
 * below (clearcoat approximated by a lower roughness); detail maps dropped on low.
 */
function mat(p: THREE.MeshPhysicalMaterialParameters, lowRough = 0.6): THREE.MeshStandardMaterial {
  const params: Record<string, unknown> = { ...p };
  if (T < 1) {
    delete params.normalMap;
    delete params.normalScale;
    delete params.roughnessMap;
    delete params.metalnessMap;
  }
  for (const k of Object.keys(params)) if (params[k] === undefined) delete params[k];
  // roughness 1 means "taken from the roughness map": without one, use the prop's typical value
  if (!params.roughnessMap && params.roughness === 1) params.roughness = lowRough;
  if (!params.metalnessMap && params.metalness === 1 && p.metalnessMap !== undefined) params.metalness = 0;
  if (T >= 2) return new THREE.MeshPhysicalMaterial(params as THREE.MeshPhysicalMaterialParameters);
  const cc = (p.clearcoat ?? 0) as number;
  for (const k of PHYSICAL_ONLY) delete params[k];
  if (cc > 0 && typeof params.roughness === 'number') params.roughness = Math.max(0.1, (params.roughness as number) * (1 - 0.35 * cc));
  return new THREE.MeshStandardMaterial(params as THREE.MeshStandardMaterialParameters);
}

/** Colour texture (sRGB). */
const colTex = (c: Canvas2DSafe, repeat = false): THREE.Texture => canvasTexture(c, { repeat });
/** Linear data texture (normal / roughness / metalness). */
const linTex = (c: Canvas2DSafe | null, repeat = false): THREE.Texture | undefined => (c ? canvasTexture(c, { srgb: false, repeat }) : undefined);

/** Detail maps are built at half the colour resolution below ultra (¼ the memory, same look). */
function half(c: Canvas2DSafe): Canvas2DSafe {
  if (T >= 3) return c;
  const d = canvas2d(Math.max(1, c.w >> 1), Math.max(1, c.h >> 1));
  if (!d) return c;
  d.ctx.imageSmoothingQuality = 'high';
  d.ctx.drawImage(c.canvas, 0, 0, d.w, d.h);
  return d;
}

/** Roughness / metalness map (half-res below ultra). */
const dataTex = (c: Canvas2DSafe | null): THREE.Texture | undefined => (c ? linTex(half(c)) : undefined);

/** Normal map texture from a grey height canvas (medium+ only; half-res below ultra). */
function normalTex(h: Canvas2DSafe | null, strength: number, wrap = false): THREE.Texture | undefined {
  if (!h || T < 1) return undefined;
  const src = half(h);
  const k = src.w / h.w; // slopes per pixel grow when downsampled: keep the same bump
  return linTex(normalFromHeight(heightOf(src), src.w, src.h, strength * k, wrap));
}

const isLatin = (s: string): boolean => /^[\x20-\x7e]*$/.test(s);
const grey = (v: number): string => {
  const b = Math.round(Math.max(0, Math.min(1, v)) * 255);
  return `rgb(${b},${b},${b})`;
};

/** Run `draw` on up to three canvases (colour / height / roughness) with per-canvas styles. */
function onAll(cs: Array<Canvas2DSafe | null>, draw: (ctx: CanvasRenderingContext2D, i: number) => void): void {
  cs.forEach((c, i) => {
    if (!c) return;
    c.ctx.save();
    draw(c.ctx, i);
    c.ctx.restore();
  });
}

// ───────────────────────────── crate ─────────────────────────────
/** Kraft board pixels: mottling, fibres and corrugation flutes in colour + height. */
function paintKraft(col: Canvas2DSafe, hgt: Canvas2DSafe | null, rough: Canvas2DSafe | null, seed: number, base: [number, number, number]): void {
  const { w, h } = col;
  const mott = tileNoise(w, h, Math.max(1, Math.round(w / 64)), Math.max(1, Math.round(h / 64)), 3, seed, 0.55);
  const fib = tileNoise(w, h, Math.round(w / 3), Math.round(h / 3), 1, seed + 1);
  const pitch = h / 70; // flutes ≈ 7 mm on a 0.5 m face
  const ci = col.ctx.createImageData(w, h);
  const hi = hgt ? hgt.ctx.createImageData(w, h) : null;
  const ri = rough ? rough.ctx.createImageData(w, h) : null;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const flute = Math.sin((x / pitch) * TAU);
      const m = mott[i] - 0.5;
      const f = fib[i] - 0.5;
      const v = 1 + m * 0.2 + f * 0.1 + flute * 0.012;
      const o = i * 4;
      ci.data[o] = base[0] * v;
      ci.data[o + 1] = base[1] * v * (1 - m * 0.03);
      ci.data[o + 2] = base[2] * v * (1 - m * 0.08);
      ci.data[o + 3] = 255;
      if (hi) {
        const hv = (0.5 + flute * 0.04 + m * 0.35 + f * 0.08) * 255;
        hi.data[o] = hi.data[o + 1] = hi.data[o + 2] = hv;
        hi.data[o + 3] = 255;
      }
      if (ri) {
        const rv = (0.9 + f * 0.08) * 255;
        ri.data[o] = ri.data[o + 1] = ri.data[o + 2] = rv;
        ri.data[o + 3] = 255;
      }
    }
  }
  col.ctx.putImageData(ci, 0, 0);
  if (hgt && hi) hgt.ctx.putImageData(hi, 0, 0);
  if (rough && ri) rough.ctx.putImageData(ri, 0, 0);
}

/** Worn, grimy edges + scuffs around a square cell. */
function cellWear(col: Canvas2DSafe, hgt: Canvas2DSafe | null, x0: number, s: number, seed: number): void {
  const ctx = col.ctx;
  const r = prng(seed);
  ctx.save();
  for (const [ax, ay, bx, by] of [[x0, 0, x0 + s * 0.07, 0], [x0 + s, 0, x0 + s * 0.93, 0], [x0, 0, x0, s * 0.07], [x0, s, x0, s * 0.93]] as const) {
    const g = ctx.createLinearGradient(ax, ay, bx, by);
    g.addColorStop(0, 'rgba(60,34,12,0.34)');
    g.addColorStop(1, 'rgba(60,34,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, s, s);
  }
  // scuffs: short pale strokes near the edges (crushed fibres)
  ctx.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const side = Math.floor(r() * 4);
    const t = r() * s;
    const d = r() ** 2 * s * 0.08;
    const x = x0 + (side === 0 ? d : side === 1 ? s - d : t);
    const y = side === 2 ? d : side === 3 ? s - d : t;
    const a = r() * TAU;
    const len = s * (0.004 + r() * 0.02);
    ctx.strokeStyle = r() < 0.6 ? `rgba(240,215,175,${0.25 + r() * 0.3})` : `rgba(70,40,15,${0.2 + r() * 0.25})`;
    ctx.lineWidth = Math.max(1, s * 0.003 * (0.5 + r()));
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  ctx.restore();
  if (hgt) {
    // rounded crease along the folds: height drops toward the cell border
    const h = hgt.ctx;
    h.save();
    for (const [ax, ay, bx, by] of [[x0, 0, x0 + s * 0.035, 0], [x0 + s, 0, x0 + s * 0.965, 0], [x0, 0, x0, s * 0.035], [x0, s, x0, s * 0.965]] as const) {
      const g = h.createLinearGradient(ax, ay, bx, by);
      g.addColorStop(0, 'rgba(0,0,0,0.45)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      h.fillStyle = g;
      h.fillRect(x0, 0, s, s);
    }
    // a couple of dents
    for (let i = 0; i < 3; i++) {
      const cx = x0 + s * (0.15 + r() * 0.7), cy = s * (0.15 + r() * 0.7), rad = s * (0.04 + r() * 0.08);
      const g = h.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, 'rgba(0,0,0,0.28)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      h.fillStyle = g;
      h.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
    }
    h.restore();
  }
}

/** "This way up" arrows pictogram. */
function upArrows(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  for (const dx of [-0.28, 0.28]) {
    const x = cx + dx * size;
    ctx.beginPath();
    ctx.moveTo(x, cy - size * 0.5);
    ctx.lineTo(x + size * 0.2, cy - size * 0.18);
    ctx.lineTo(x + size * 0.07, cy - size * 0.18);
    ctx.lineTo(x + size * 0.07, cy + size * 0.3);
    ctx.lineTo(x - size * 0.07, cy + size * 0.3);
    ctx.lineTo(x - size * 0.07, cy - size * 0.18);
    ctx.lineTo(x - size * 0.2, cy - size * 0.18);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillRect(cx - size * 0.5, cy + size * 0.38, size, size * 0.09);
  ctx.restore();
}

/** Wine-glass "fragile" pictogram. */
function glassIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = s * 0.07;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.28, cy - s * 0.5);
  ctx.lineTo(cx + s * 0.28, cy - s * 0.5);
  ctx.quadraticCurveTo(cx + s * 0.3, cy - s * 0.02, cx, cy + s * 0.02);
  ctx.quadraticCurveTo(cx - s * 0.3, cy - s * 0.02, cx - s * 0.28, cy - s * 0.5);
  ctx.fill();
  ctx.fillRect(cx - s * 0.035, cy, s * 0.07, s * 0.38);
  ctx.fillRect(cx - s * 0.22, cy + s * 0.38, s * 0.44, s * 0.08);
  // crack
  ctx.strokeStyle = 'rgba(201,157,105,1)';
  ctx.lineWidth = s * 0.045;
  ctx.beginPath();
  ctx.moveTo(cx + s * 0.05, cy - s * 0.5);
  ctx.lineTo(cx - s * 0.06, cy - s * 0.32);
  ctx.lineTo(cx + s * 0.06, cy - s * 0.22);
  ctx.lineTo(cx - s * 0.02, cy - s * 0.08);
  ctx.stroke();
  ctx.restore();
}

/** Barcode bars. */
function barcode(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number): void {
  const r = prng(seed);
  let cx = x;
  const unit = w / 95;
  ctx.fillStyle = '#16120e';
  while (cx < x + w - unit) {
    const bw = unit * (1 + Math.floor(r() * 3));
    if (r() < 0.55) ctx.fillRect(cx, y, bw, h);
    cx += bw + unit * (r() < 0.5 ? 1 : 2);
  }
}

function buildCrate(g: THREE.Group, label: string): void {
  const C = [256, 384, 512, 768][T];
  const W = C * 3;
  const SW = Math.round(C / 8); // swatch strip under the faces: packing tape
  const HT = C + SW;
  const col = mk(W, HT);
  const hgt = T >= 1 ? mk(W, HT) : null;
  const rough = T >= 1 ? mk(W, HT) : null;
  const seed = hashString(label);
  paintKraft(col, hgt, rough, 1515, [203, 158, 106]);
  for (let i = 0; i < 3; i++) cellWear(col, hgt, i * C, C, seed + i * 7);
  const ink = '#3a2615';
  const { ctx } = col;

  // ── cell 0: label side
  onAll([col, hgt, rough], (c, k) => {
    c.globalAlpha = k === 0 ? 0.84 : 1;
    const inkC = k === 0 ? ink : k === 1 ? 'rgba(0,0,0,0.12)' : grey(0.74);
    c.fillStyle = inkC;
    c.strokeStyle = inkC;
    const arrowX = C * 0.85;
    const sender = fitText(c, 'PARALLAX & PARTNERS', arrowX - C * 0.18, C * 0.06, (px) => `700 ${px}px ${FONT_SANS}`, {
      maxPx: C * 0.045,
      lineHeight: 1,
      maxLines: 1,
      tracking: 0.27,
    });
    drawLines(c, sender, C * 0.09, C * 0.1025, 'left');
    setLetterSpacing(c, 0);
    upArrows(c, arrowX, C * 0.12, C * 0.11, inkC);
    c.lineWidth = C * 0.014;
    roundRect(c, C * 0.09, C * 0.3, C * 0.82, C * 0.4, C * 0.02);
    c.stroke();
    const text = isLatin(label) ? label.toUpperCase() : label;
    const fit = fitText(c, text, C * 0.74, C * 0.34, (px) => `900 ${px}px ${FONT_STENCIL}`, { maxPx: C * 0.24, lineHeight: 1.05, maxLines: 2 });
    drawLines(c, fit, C * 0.5, C * 0.505);
    c.font = `600 ${C * 0.04}px ${FONT_SANS}`;
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.fillText(`Nº ${(seed % 900) + 100}  ·  0.125 m³`, C * 0.09, C * 0.885);
    glassIcon(c, C * 0.82, C * 0.84, C * 0.13, inkC);
  });
  // break up the ink: print wears where the board was rubbed
  {
    const r = prng(seed + 3);
    ctx.save();
    ctx.fillStyle = 'rgba(203,158,106,0.35)';
    for (let i = 0; i < 260; i++) ctx.fillRect(r() * C, r() * C, 1 + r() * C * 0.01, 1 + r() * 2);
    ctx.restore();
  }

  // ── cell 1: handle side with a shipping label
  const hx = C * 1.5;
  const hy = C * 0.24;
  ctx.save();
  roundRect(ctx, hx - C * 0.19, hy - C * 0.06, C * 0.38, C * 0.12, C * 0.06);
  const hole = ctx.createLinearGradient(0, hy - C * 0.06, 0, hy + C * 0.06);
  hole.addColorStop(0, '#0d0703');
  hole.addColorStop(0.7, '#2a1a0e');
  hole.addColorStop(1, '#5a3c22');
  ctx.fillStyle = hole;
  ctx.fill();
  ctx.lineWidth = C * 0.008;
  ctx.strokeStyle = 'rgba(245,220,180,0.6)';
  ctx.stroke();
  ctx.restore();
  if (hgt) {
    const h = hgt.ctx;
    h.save();
    h.filter = `blur(${Math.max(1, C / 200)}px)`;
    h.fillStyle = 'rgba(0,0,0,0.95)';
    roundRect(h, hx - C * 0.19, hy - C * 0.06, C * 0.38, C * 0.12, C * 0.06);
    h.fill();
    h.restore();
  }
  // shipping label (slightly rotated, glossier paper, raised edge)
  const lx = C * 1.17, ly = C * 0.47, lw = C * 0.66, lh = C * 0.42;
  onAll([col, hgt, rough], (c, k) => {
    c.translate(lx + lw / 2, ly + lh / 2);
    c.rotate(-0.025);
    c.translate(-lw / 2, -lh / 2);
    if (k === 0) {
      c.shadowColor = 'rgba(40,20,5,0.35)';
      c.shadowBlur = C * 0.01;
      c.shadowOffsetY = C * 0.004;
    }
    c.fillStyle = k === 0 ? '#f7f3ea' : k === 1 ? 'rgba(255,255,255,0.35)' : grey(0.5);
    c.fillRect(0, 0, lw, lh);
    if (k !== 0) return;
    c.shadowColor = 'transparent';
    c.fillStyle = '#d8453a';
    c.fillRect(0, 0, lw, lh * 0.16);
    c.fillStyle = '#ffffff';
    c.font = `900 ${lh * 0.11}px ${FONT_SANS}`;
    c.textBaseline = 'middle';
    c.textAlign = 'left';
    setLetterSpacing(c, lh * 0.02);
    c.fillText('PRIORITY · HANDLE WITH CARE', lw * 0.05, lh * 0.085);
    setLetterSpacing(c, 0);
    c.fillStyle = '#2a2320';
    c.font = `700 ${lh * 0.085}px ${FONT_SANS}`;
    c.fillText('FROM: PRODUCT', lw * 0.05, lh * 0.27);
    c.fillText('TO:   BACKLOG, 4F', lw * 0.05, lh * 0.39);
    c.font = `500 ${lh * 0.07}px ${FONT_SANS}`;
    c.fillStyle = '#6a625a';
    c.fillText(`REF ${label.slice(0, 14).toUpperCase()}`, lw * 0.05, lh * 0.5);
    barcode(c, lw * 0.05, lh * 0.6, lw * 0.62, lh * 0.3, seed);
    c.strokeStyle = '#2a2320';
    c.lineWidth = lh * 0.02;
    c.strokeRect(lw * 0.74, lh * 0.6, lw * 0.21, lh * 0.3);
    c.font = `900 ${lh * 0.16}px ${FONT_SANS}`;
    c.textAlign = 'center';
    c.fillText(String((seed % 7) + 1), lw * 0.845, lh * 0.755);
  });
  ctx.save();
  ctx.globalAlpha = 0.8;
  upArrows(ctx, C * 1.83, C * 0.11, C * 0.1, ink);
  ctx.restore();

  // ── cell 2: top / bottom with flap seam, stamp and a coffee ring
  const tx0 = C * 2;
  onAll([col, hgt], (c, k) => {
    c.fillStyle = k === 0 ? 'rgba(40,22,8,0.75)' : 'rgba(0,0,0,0.9)';
    c.fillRect(tx0, C * 0.5 - Math.max(1.5, C * 0.004), C, Math.max(3, C * 0.008));
    if (k === 0) {
      c.fillStyle = 'rgba(255,235,200,0.35)';
      c.fillRect(tx0, C * 0.5 + Math.max(1.5, C * 0.004), C, Math.max(2, C * 0.004));
    }
  });
  ctx.save();
  // red inspection stamp
  ctx.translate(tx0 + C * 0.28, C * 0.76);
  ctx.rotate(-0.32);
  ctx.strokeStyle = 'rgba(190,40,35,0.7)';
  ctx.fillStyle = 'rgba(190,40,35,0.7)';
  ctx.lineWidth = C * 0.012;
  ctx.beginPath();
  ctx.arc(0, 0, C * 0.13, 0, TAU);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, C * 0.105, 0, TAU);
  ctx.stroke();
  ctx.font = `900 ${C * 0.042}px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('IN SCOPE', 0, -C * 0.02);
  ctx.font = `700 ${C * 0.028}px ${FONT_SANS}`;
  ctx.fillText('Q.A. ✓', 0, C * 0.035);
  ctx.restore();
  // coffee ring
  ctx.save();
  ctx.strokeStyle = 'rgba(90,50,20,0.28)';
  ctx.lineWidth = C * 0.012;
  ctx.beginPath();
  ctx.arc(tx0 + C * 0.74, C * 0.24, C * 0.085, 0.4, TAU - 0.6);
  ctx.stroke();
  ctx.lineWidth = C * 0.005;
  ctx.beginPath();
  ctx.arc(tx0 + C * 0.745, C * 0.235, C * 0.078, 2.0, TAU + 0.8);
  ctx.stroke();
  // marker scrawl
  ctx.fillStyle = 'rgba(30,50,120,0.8)';
  ctx.font = `700 ${C * 0.075}px ${FONT_HAND}`;
  ctx.textAlign = 'left';
  ctx.translate(tx0 + C * 0.58, C * 0.84);
  ctx.rotate(-0.08);
  ctx.fillText('TBD?!', 0, 0);
  ctx.restore();

  // tape swatch: glossy tan with faint lengthwise sheen streaks
  onAll([col, hgt, rough], (c, k) => {
    c.fillStyle = k === 0 ? '#d3a96c' : k === 1 ? grey(0.5) : grey(0.3);
    c.fillRect(0, C, W, SW);
    if (k !== 0) return;
    const r = prng(seed + 11);
    for (let i = 0; i < 40; i++) {
      c.fillStyle = `rgba(255,240,210,${0.05 + r() * 0.12})`;
      c.fillRect(0, C + r() * SW, W, 1 + r() * 2);
    }
  });
  const tex = colTex(col);
  const third = 1 / 3;
  const fh = C / HT;
  const rLabel: Rect = [0, 0, third, fh];
  const rHandle: Rect = [third, 0, third, fh];
  const rTop: Rect = [2 * third, 0, third, fh];
  const tapeR: Rect = [0.02, (C + SW * 0.15) / HT, 0.96, (SW * 0.7) / HT];
  // body + packing tape over the seam and down both handle sides: one mesh, one material
  const tw = 0.075;
  const body = merge([
    atlasBox(0.5, 0.5, 0.5, 0.014, [rHandle, rHandle, rTop, rTop, rLabel, rLabel], 3),
    remapUV(new THREE.BoxGeometry(0.505, 0.0024, tw).translate(0, 0.2512, 0), tapeR),
    remapUV(new THREE.BoxGeometry(0.0024, 0.14, tw).translate(0.2512, 0.25 - 0.07, 0), tapeR),
    remapUV(new THREE.BoxGeometry(0.0024, 0.14, tw).translate(-0.2512, 0.25 - 0.07, 0), tapeR),
  ]);
  g.add(shadowMesh(body, mat({
    map: tex,
    normalMap: normalTex(hgt, C / 90),
    normalScale: new THREE.Vector2(1, 1),
    roughnessMap: dataTex(rough),
    roughness: 1,
  }, 0.9), 'crate-body'));
}

// ───────────────────────────── MVP gift box ─────────────────────────────
function buildMvp(g: THREE.Group, label: string | undefined): void {
  const C = [256, 384, 512, 768][T];
  const SW = Math.round(C / 8); // swatch strip under the faces: satin ribbon
  const HT = C + SW;
  const col = mk(C * 2, HT);
  const hgt = T >= 1 ? mk(C * 2, HT) : null;
  const rough = T >= 1 ? mk(C * 2, HT) : null;
  const metal = T >= 1 ? mk(C * 2, HT) : null;
  // coated board: coral with fine paper tooth
  const n = tileNoise(C * 2, C, C / 4, C / 8, 2, 77, 0.5);
  const img = col.ctx.createImageData(C * 2, C);
  const base = [255, 122, 92];
  for (let i = 0; i < n.length; i++) {
    const v = 1 + (n[i] - 0.5) * 0.07;
    img.data[i * 4] = base[0] * v;
    img.data[i * 4 + 1] = base[1] * v;
    img.data[i * 4 + 2] = base[2] * v;
    img.data[i * 4 + 3] = 255;
  }
  col.ctx.putImageData(img, 0, 0);
  onAll([hgt, rough, metal], (c, k) => {
    c.fillStyle = k === 0 ? grey(0.5) : k === 1 ? grey(0.42) : '#000';
    c.fillRect(0, 0, C * 2, HT);
  });
  // ribbon swatch: teal satin with woven sheen lines
  {
    const c = col.ctx;
    const rg = c.createLinearGradient(0, C, 0, HT);
    rg.addColorStop(0, '#2a948c');
    rg.addColorStop(0.5, '#3fb8ae');
    rg.addColorStop(1, '#2a948c');
    c.fillStyle = rg;
    c.fillRect(0, C, C * 2, SW);
    for (let i = 0; i < SW; i += 2) {
      c.fillStyle = `rgba(255,255,255,${0.04 + 0.05 * Math.sin(i * 1.7) ** 2})`;
      c.fillRect(0, C + i, C * 2, 1);
    }
    if (rough) { rough.ctx.fillStyle = grey(0.3); rough.ctx.fillRect(0, C, C * 2, SW); }
  }
  // ── side: border, embossed title, subtitle, gold-foil star
  onAll([col, hgt], (c, k) => {
    c.strokeStyle = k === 0 ? 'rgba(255,255,255,0.92)' : grey(0.62);
    c.lineWidth = C * 0.018;
    roundRect(c, C * 0.07, C * 0.07, C * 0.86, C * 0.86, C * 0.05);
    c.stroke();
    c.fillStyle = k === 0 ? '#ffffff' : grey(0.72);
    const main = label ? (isLatin(label) ? label.toUpperCase() : label) : 'MVP';
    const fit = fitText(c, main, C * 0.56, C * 0.42, (px) => `900 ${px}px ${FONT_SANS}`, { maxPx: C * 0.3, lineHeight: 1.0, maxLines: 2 });
    if (k === 0) {
      c.shadowColor = 'rgba(120,30,10,0.4)';
      c.shadowOffsetY = C * 0.012;
      c.shadowBlur = C * 0.01;
    } else c.filter = `blur(${Math.max(1, C / 260)}px)`;
    drawLines(c, fit, C * 0.5, C * 0.48);
    c.shadowColor = 'transparent';
    c.filter = 'none';
    const sub = tx({ en: 'MINIMUM VIABLE PRODUCT', ko: '최소 기능 제품' });
    c.globalAlpha = 0.92;
    const subFit = fitText(c, sub, C * 0.54, C * 0.09, (px) => `800 ${px}px ${FONT_SANS}`, { maxPx: C * 0.044, lineHeight: 1, maxLines: 1, tracking: 0.16 });
    drawLines(c, subFit, C * 0.5, C * 0.77);
    setLetterSpacing(c, 0);
  });
  // gold foil star seal (metallic)
  onAll([col, hgt, rough, metal], (c, k) => {
    const cx = C * 0.5, cy = C * 0.19, r = C * 0.075;
    if (k === 0) {
      const gg = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      gg.addColorStop(0, '#fff0b8');
      gg.addColorStop(0.45, '#e8b54a');
      gg.addColorStop(1, '#a8741c');
      star(c, cx, cy, r, gg);
    } else star(c, cx, cy, r, k === 1 ? grey(0.66) : k === 2 ? grey(0.22) : '#fff');
  });
  // ── top: corner sticker (the ribbon is real geometry)
  onAll([col, hgt, rough], (c, k) => {
    const cx = C * 1.36, cy = C * 0.64, r = C * 0.11;
    c.beginPath();
    c.arc(cx, cy, r, 0, TAU);
    c.fillStyle = k === 0 ? '#ffffff' : k === 1 ? grey(0.58) : grey(0.62);
    c.fill();
    if (k !== 0) return;
    c.fillStyle = PALETTE.coralDeep;
    c.font = `900 ${C * 0.065}px ${FONT_SANS}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('v0.1', cx, cy - C * 0.012);
    c.font = `700 ${C * 0.026}px ${FONT_SANS}`;
    c.fillText('SHIP IT', cx, cy + C * 0.045);
  });
  const tex = colTex(col);
  const side: Rect = [0, 0, 0.5, C / HT];
  const top: Rect = [0.5, 0, 0.5, C / HT];
  const ribbonR: Rect = [0.02, (C + SW * 0.15) / HT, 0.96, (SW * 0.7) / HT];
  const geo = merge([atlasBox(0.3, 0.3, 0.3, 0.01, [side, side, top, top, side, side], T >= 3 ? 3 : 2), ...ribbonParts(T).map((p) => remapUV(p, ribbonR))]);
  g.add(shadowMesh(geo, mat({
    map: tex,
    normalMap: normalTex(hgt, C / 70),
    roughnessMap: dataTex(rough),
    metalnessMap: dataTex(metal),
    roughness: 1,
    metalness: metal ? 1 : 0,
    clearcoat: 0.55,
    clearcoatRoughness: 0.22,
  }, 0.45), 'mvp-body'));

}

/** Satin ribbon (≈1.2 mm proud), off-centre so it never covers the print, + a low flat bow. */
function ribbonParts(T: number): THREE.BufferGeometry[] {
  const rw = 0.034;
  const t = 0.0012;
  const H = 0.15 + t / 2;
  const o = 0.1095; // band centre offset ⇒ face u ≈ 0.135 / 0.865
  const parts: THREE.BufferGeometry[] = [
    new THREE.BoxGeometry(0.3 + 2 * t, t, rw).translate(0, H, o),
    new THREE.BoxGeometry(0.3 + 2 * t, t, rw).translate(0, -H, o),
    new THREE.BoxGeometry(t, 0.3, rw).translate(H, 0, o),
    new THREE.BoxGeometry(t, 0.3, rw).translate(-H, 0, o),
    new THREE.BoxGeometry(rw, t, 0.3 + 2 * t).translate(o, H + 0.0004, 0),
    new THREE.BoxGeometry(rw, t, 0.3 + 2 * t).translate(o, -H - 0.0004, 0),
    new THREE.BoxGeometry(rw, 0.3, t).translate(o, 0, H),
    new THREE.BoxGeometry(rw, 0.3, t).translate(o, 0, -H),
  ];
  const topY = 0.15 + t;
  for (const s of [-1, 1]) {
    const loop = ellipsoid([0.04, 0.0034, 0.017], [0, 0, 0], T >= 2 ? 16 : 10, T >= 2 ? 6 : 4);
    loop.translate(0.036, 0, 0);
    loop.rotateY(s > 0 ? 0.5 : Math.PI + 0.5);
    loop.translate(o, topY + 0.0034, o);
    parts.push(loop);
    const tail = new THREE.BoxGeometry(0.045, 0.0012, 0.013);
    tail.translate(0.0225, 0, 0);
    tail.rotateY(s > 0 ? -0.9 : Math.PI - 0.9);
    tail.translate(o, topY + 0.0012, o);
    parts.push(tail);
  }
  parts.push(ellipsoid([0.013, 0.0055, 0.013], [o, topY + 0.0055, o], T >= 2 ? 12 : 8, T >= 2 ? 6 : 4));
  return parts;
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, fill: string | CanvasGradient): void {
  ctx.save();
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    if (i === 0) ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    else ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// ───────────────────────────── mug ─────────────────────────────
// texture rows (v): [0, .07] unglazed foot · [.08, .86] outer glaze + print · [.87, .93] lip · [.94, 1] inner glaze
function buildMug(g: THREE.Group, label: string | undefined): void {
  const W = [256, 512, 1024, 1024][T];
  const H = W / 2;
  const HC = H / 4; // bottom strip: the coffee (crema disc) — one material for the whole mug
  const HT = H + HC;
  const col = mk(W, HT);
  const rough = T >= 1 ? mk(W, HT) : null;
  const { ctx } = col;
  const vToY = (v: number): number => (1 - v) * H;
  // glaze: warm cream with stoneware specks
  ctx.fillStyle = '#f6f2e9';
  ctx.fillRect(0, 0, W, H);
  const r = prng(4040);
  for (let i = 0; i < W * 0.8; i++) {
    ctx.fillStyle = `rgba(${90 + r() * 40},${70 + r() * 30},${50 + r() * 20},${0.15 + r() * 0.35})`;
    const s = 0.6 + r() * 1.4;
    ctx.fillRect(r() * W, vToY(0.08 + r() * 0.86), s, s);
  }
  // unglazed foot ring with a wavy glaze edge
  ctx.fillStyle = '#d8c7aa';
  ctx.fillRect(0, vToY(0.075), W, H - vToY(0.075));
  ctx.fillStyle = 'rgba(150,120,90,0.35)';
  for (let x = 0; x < W; x += 2) ctx.fillRect(x, vToY(0.075) - (Math.sin(x * 0.05) * 0.5 + 0.5) * H * 0.012, 2, H * 0.012);
  // teal band near the rim + thin coral pinstripe
  ctx.fillStyle = PALETTE.teal;
  ctx.fillRect(0, vToY(0.84), W, vToY(0.78) - vToY(0.84));
  ctx.fillStyle = PALETTE.coral;
  ctx.fillRect(0, vToY(0.765), W, H * 0.008);
  const printAt = (cx: number): void => {
    ctx.save();
    const top = vToY(0.72);
    const bottom = vToY(0.14);
    if (label) {
      ctx.fillStyle = PALETTE.tealDeep;
      const fit = fitText(ctx, isLatin(label) ? label.toUpperCase() : label, W * 0.3, bottom - top, (px) => `900 ${px}px ${FONT_SANS}`, {
        maxPx: H * 0.27,
        lineHeight: 1.0,
        maxLines: 3,
      });
      drawLines(ctx, fit, cx, (top + bottom) / 2);
    } else {
      const k = H / 256;
      const s = 34 * k;
      const ly = top + 18 * k;
      ctx.globalAlpha = 0.88;
      ctx.fillStyle = PALETTE.coral;
      ctx.fillRect(cx - s * 0.75, ly, s, s);
      ctx.fillStyle = PALETTE.teal;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(cx - s * 0.25, ly + s * 0.35, s, s);
      ctx.globalAlpha = 1;
      ctx.fillStyle = PALETTE.ink;
      ctx.font = `900 ${46 * k}px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P&P', cx, ly + s * 2.05);
      ctx.font = `700 ${11 * k}px ${FONT_SANS}`;
      setLetterSpacing(ctx, 2 * k);
      ctx.fillText('PARALLAX & PARTNERS', cx, ly + s * 2.9);
      setLetterSpacing(ctx, 0);
      ctx.font = `italic 600 ${10 * k}px ${FONT_SANS}`;
      ctx.fillStyle = 'rgba(31,42,58,0.7)';
      ctx.fillText('"it\'s just a small change"', cx, ly + s * 3.55);
    }
    ctx.restore();
  };
  // u = 0 faces +Z (handle at +X, u = 0.25); print front and back, wrap the u = 0 copy
  printAt(0);
  printAt(W);
  printAt(W / 2);
  // inner glaze slightly darker toward the coffee (ambient occlusion)
  const ig = ctx.createLinearGradient(0, vToY(1), 0, vToY(0.94));
  ig.addColorStop(0, '#f3eee4');
  ig.addColorStop(1, '#bdb3a2');
  ctx.fillStyle = ig;
  ctx.fillRect(0, vToY(1), W, vToY(0.94) - vToY(1));
  if (rough) {
    rough.ctx.fillStyle = grey(0.32);
    rough.ctx.fillRect(0, 0, W, H);
    rough.ctx.fillStyle = grey(0.95);
    rough.ctx.fillRect(0, vToY(0.075), W, H - vToY(0.075));
    rough.ctx.fillStyle = grey(0.1);
    rough.ctx.fillRect(0, H, W, HC);
  }
  // coffee with crema (square HC × HC at the bottom-left of the strip)
  ctx.save();
  ctx.fillStyle = '#3e2413';
  ctx.fillRect(0, H, W, HC);
  const cx0 = HC / 2, cy0 = H + HC / 2, R = HC / 2;
  const cg = ctx.createRadialGradient(cx0, cy0, 0, cx0, cy0, R);
  cg.addColorStop(0, '#2b170b');
  cg.addColorStop(0.62, '#3e2413');
  cg.addColorStop(0.86, '#7a4d2a');
  cg.addColorStop(0.97, '#a87648');
  cg.addColorStop(1, '#5a3418');
  ctx.fillStyle = cg;
  ctx.fillRect(0, H, HC, HC);
  const br = prng(17);
  for (let i = 0; i < 90; i++) {
    const a = br() * TAU, d = R * (0.69 + br() * 0.28);
    ctx.fillStyle = `rgba(210,170,120,${0.2 + br() * 0.4})`;
    ctx.beginPath();
    ctx.arc(cx0 + Math.cos(a) * d, cy0 + Math.sin(a) * d, (0.6 + br() * 1.6) * (HC / 128), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
  const tex = colTex(col);
  tex.wrapS = THREE.RepeatWrapping;
  const vTop = (v: number): number => HC / HT + v * (H / HT); // lathe rows live in the top part

  const pts: Array<[number, number, number]> = [
    // r, y, v
    [0.0, -0.06, 0.01],
    [0.036, -0.06, 0.02],
    [0.0405, -0.0596, 0.035],
    [0.0438, -0.0578, 0.05],
    [0.0462, -0.0548, 0.07],
    [0.0482, -0.0505, 0.09],
    [0.0494, -0.045, 0.12],
    [0.05, -0.036, 0.16],
    [0.05, 0.05, 0.84],
    [0.0499, 0.0555, 0.87],
    [0.049, 0.0588, 0.895],
    [0.0472, 0.0602, 0.915],
    [0.0452, 0.0596, 0.935],
    [0.0442, 0.0572, 0.95],
    [0.0438, 0.05, 0.97],
    [0.0434, 0.04, 0.99],
    [0.0, 0.04, 0.999],
  ];
  const lathe = new THREE.LatheGeometry(pts.map(([rr, y]) => new THREE.Vector2(rr, y)), T >= 2 ? 56 : 40);
  const uv = lathe.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, vTop(pts[i % pts.length][2]));
  // D-shaped handle, ends sunk into the wall
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.044, 0.036, 0),
    new THREE.Vector3(0.062, 0.037, 0),
    new THREE.Vector3(0.0765, 0.026, 0),
    new THREE.Vector3(0.0805, 0.0, 0),
    new THREE.Vector3(0.0755, -0.024, 0),
    new THREE.Vector3(0.061, -0.033, 0),
    new THREE.Vector3(0.044, -0.034, 0),
  ]);
  const handle = flatUV(new THREE.TubeGeometry(curve, 36, 0.0074, 12, false), 0.25, vTop(0.5));
  handle.scale(1, 1, 1.15);
  const disc = new THREE.CircleGeometry(0.0436, T >= 2 ? 40 : 28).rotateX(-Math.PI / 2).translate(0, 0.0412, 0);
  const duv = disc.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < duv.count; i++) duv.setXY(i, duv.getX(i) * (HC / W), duv.getY(i) * (HC / HT));
  const geo = merge([lathe, handle, disc]);
  g.add(shadowMesh(geo, mat({
    map: tex,
    roughnessMap: dataTex(rough),
    roughness: 1,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
  }, 0.22), 'mug'));
}

// ───────────────────────────── stress ball ─────────────────────────────
function buildBall(g: THREE.Group): void {
  const W = [256, 512, 512, 1024][T];
  const H = W / 2;
  const c = mk(W, H);
  const { ctx } = c;
  const n = tileNoise(W, H, 16, 8, 3, 31, 0.5);
  const img = ctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const s = 0.94 + n[i] * 0.1;
    img.data[i * 4] = Math.min(255, 255 * s);
    img.data[i * 4 + 1] = Math.min(255, 204 * s);
    img.data[i * 4 + 2] = Math.min(255, 56 * s);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // smiley centred at u = 0.25 (+Z), equator
  const cx = W * 0.25;
  const cy = H * 0.5;
  const ppd = W / 360;
  ctx.fillStyle = '#2a2118';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + s * 13 * ppd, cy - 13 * ppd, 3.4 * ppd, 6.8 * ppd, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(cx + s * 13 * ppd - ppd, cy - 16 * ppd, 1.1 * ppd, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#2a2118';
  }
  ctx.strokeStyle = '#2a2118';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.6 * ppd;
  ctx.beginPath();
  ctx.arc(cx, cy - 6 * ppd, 24 * ppd, Math.PI * 0.18, Math.PI * 0.82);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,110,70,0.35)';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + s * 25 * ppd, cy + 4 * ppd, 6 * ppd, 3.5 * ppd, 0, 0, TAU);
    ctx.fill();
  }
  // small logo pad print on the back
  ctx.fillStyle = 'rgba(42,124,120,0.85)';
  ctx.font = `900 ${14 * ppd}px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('P&P', W * 0.75, H * 0.5);
  const tex = colTex(c);
  tex.wrapS = THREE.RepeatWrapping;
  let normal: THREE.Texture | undefined;
  if (T >= 1) {
    const pw = 512, ph = 256;
    const pores = tileNoise(pw, ph, 220, 110, 1, 32, 0.45);
    for (let i = 0; i < pores.length; i++) pores[i] = Math.pow(pores[i], 1.6);
    normal = linTex(normalFromHeight(pores, pw, ph, 1.2), true);
  }
  const geo = new THREE.SphereGeometry(0.12, T >= 2 ? 56 : 40, T >= 2 ? 40 : 28);
  g.add(shadowMesh(geo, mat({
    map: tex,
    roughness: 0.66,
    normalMap: normal,
    normalScale: new THREE.Vector2(0.22, 0.22),
    sheen: 0.8,
    sheenColor: new THREE.Color('#fff2b0'),
    sheenRoughness: 0.55,
  }), 'ball'));
}

// ───────────────────────────── rubber duck ─────────────────────────────
/**
 * Pull every vertex of `geo` that lies beyond an ellipsoidal shell (centre `c`, radii `r` scaled by
 * `k`) back onto it, so an add-on part hugs a rounded body instead of sticking out of it; then keep
 * it within `maxR` of the origin (the collider ball).
 */
function hugShell(geo: THREE.BufferGeometry, c: THREE.Vector3, r: THREE.Vector3, k: number, maxR: number): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).sub(c);
    const e = Math.hypot(v.x / r.x, v.y / r.y, v.z / r.z);
    if (e > k) v.multiplyScalar(k / e);
    v.add(c);
    if (v.length() > maxR) v.setLength(maxR);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * A chubby, big-headed bath duck that fills its r = 0.1 ball collider: the round body sits on the
 * ball's bottom (−0.1, so it touches the floor), the head crowns it and only the beak and tail tip
 * poke a little past the ball. Glossy vinyl with a warm, subsurface-like sheen.
 */
function buildDuck(g: THREE.Group): void {
  const parts: THREE.BufferGeometry[] = [];
  const yellow = '#ffd22e';
  const deep = '#f6b21c';
  const hi = T >= 3 ? 1.5 : T >= 2 ? 1.2 : T >= 1 ? 1 : 0.75;
  const seg = (n: number): number => Math.round(n * hi);
  const bodyC = new THREE.Vector3(0, -0.02, 0);
  const bodyR = new THREE.Vector3(0.093, 0.08, 0.095);
  parts.push(tint(ellipsoid([bodyR.x, bodyR.y, bodyR.z], [bodyC.x, bodyC.y, bodyC.z], seg(40), seg(28)), yellow));
  const HR = 0.071;
  const hc = new THREE.Vector3(0, 0.03, 0.004);
  parts.push(tint(ellipsoid([HR, HR, HR], [hc.x, hc.y, hc.z], seg(36), seg(28)), yellow));
  const onHead = (x: number, y: number, z: number, inset = 0): THREE.Vector3 =>
    new THREE.Vector3(x, y, z).normalize().multiplyScalar(HR - inset).add(hc);
  for (const s of [-1, 1]) {
    const wing = ellipsoid([0.03, 0.03, 0.052], [0, 0, 0], seg(20), seg(14));
    wing.rotateX(0.38);
    wing.rotateY(s * 0.1);
    wing.translate(s * 0.07, -0.006, -0.018);
    parts.push(tint(hugShell(wing, bodyC, bodyR, 1.1, 0.1005), deep));
    const eye = onHead(s * 0.38, 0.3, 0.88, 0.004);
    parts.push(tint(ellipsoid([0.0098, 0.011, 0.0098], [eye.x, eye.y, eye.z], 14, 12), '#17151a'));
    const glint = onHead(s * 0.35, 0.38, 0.86, -0.0048);
    parts.push(tint(ellipsoid([0.0031, 0.0031, 0.0031], [glint.x + s * 0.0015, glint.y, glint.z], 8, 6), '#ffffff'));
    const cheek = onHead(s * 0.66, 0.02, 0.75, 0.0028);
    const blush = ellipsoid([0.012, 0.008, 0.004], [0, 0, 0], 12, 8);
    blush.lookAt(new THREE.Vector3(cheek.x - hc.x, cheek.y - hc.y, cheek.z - hc.z));
    blush.translate(cheek.x, cheek.y, cheek.z);
    parts.push(tint(blush, '#ff9b84'));
  }
  // beak: upper + lower mandible, with a nostril crease
  parts.push(tint(ellipsoid([0.029, 0.0105, 0.024], [0, 0.021, 0.077], seg(20), seg(12)), '#ff8418'));
  parts.push(tint(ellipsoid([0.022, 0.007, 0.018], [0, 0.0105, 0.073], seg(14), seg(10)), '#ea6c0c'));
  const tail = new THREE.ConeGeometry(0.036, 0.068, seg(18));
  tail.scale(0.85, 1, 1);
  tail.rotateX(-0.62);
  tail.translate(0, 0.034, -0.068);
  parts.push(tint(tail, yellow));
  const geo = merge(parts);
  g.add(shadowMesh(geo, mat({
    vertexColors: true,
    roughness: 0.36,
    metalness: 0,
    clearcoat: 0.45,
    clearcoatRoughness: 0.18,
    sheen: 0.7,
    sheenColor: new THREE.Color('#ffcf6a'),
    sheenRoughness: 0.5,
    emissive: new THREE.Color('#ff8a00'),
    emissiveIntensity: 0.045,
  }), 'duck'));
}

// ───────────────────────────── ruler (plank) ─────────────────────────────
function buildRuler(g: THREE.Group): void {
  const W = [1024, 1024, 1024, 2048][T];
  const H = W / 2;
  const k = W / 1024;
  const col = mk(W, H);
  const hgt = T >= 1 ? mk(W, H) : null;
  const rough = T >= 1 ? mk(W, H) : null;
  const metal = T >= 1 ? mk(W, H) : null;
  const { ctx } = col;
  const TOP = Math.round(171 * k);
  const SIDE = Math.round(51 * k);
  // maple with grain + ray flecks
  const grain = tileNoise(W, H, 3, 40, 4, 55, 0.55);
  const fleck = tileNoise(W, H, 90, 300, 1, 56);
  const img = ctx.createImageData(W, H);
  const himg = hgt ? hgt.ctx.createImageData(W, H) : null;
  for (let i = 0; i < W * H; i++) {
    const v = grain[i];
    const line = Math.pow(Math.abs(Math.sin(v * 24)), 8) * 0.13;
    const fl = fleck[i] > 0.82 ? (fleck[i] - 0.82) * 0.6 : 0;
    const s = 0.93 + v * 0.12 - line + fl;
    img.data[i * 4] = Math.min(255, 236 * s);
    img.data[i * 4 + 1] = Math.min(255, 204 * s);
    img.data[i * 4 + 2] = Math.min(255, 148 * s);
    img.data[i * 4 + 3] = 255;
    if (himg) {
      const hv = (0.62 - line * 0.6 + (v - 0.5) * 0.05) * 255;
      himg.data[i * 4] = himg.data[i * 4 + 1] = himg.data[i * 4 + 2] = hv;
      himg.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (hgt && himg) hgt.ctx.putImageData(himg, 0, 0);
  if (rough) {
    rough.ctx.fillStyle = grey(0.5);
    rough.ctx.fillRect(0, 0, W, H);
  }
  // engraved scale (ink in grooves) — leave room for the steel edge along the near (+Z) edge
  const x0 = 14 * k;
  const span = W - 28 * k;
  const edge = Math.round(TOP * 0.075); // steel inlay strip (≈15 mm incl. margin)
  const base = TOP - edge;
  onAll([col, hgt, rough], (c, kk) => {
    c.fillStyle = kk === 0 ? '#2b2118' : kk === 1 ? grey(0.08) : grey(0.62);
    c.font = `700 ${15 * k}px ${FONT_SANS}`;
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    for (let cm = 0; cm <= 120; cm++) {
      const x = x0 + (cm / 120) * span;
      const len = (cm % 10 === 0 ? 30 : cm % 5 === 0 ? 20 : 11) * k;
      const w = (cm % 10 === 0 ? 2.4 : 1.5) * k;
      c.fillRect(x - w / 2, base - len, w, len);
      c.fillRect(x - w / 2, 0, w, len * 0.7);
      // half-centimetre ticks
      if (cm < 120) c.fillRect(x + span / 240 - w / 3, base - 6 * k, (w * 2) / 3, 6 * k);
      if (cm % 10 === 0 && cm > 0 && cm < 120) c.fillText(String(cm), x, base - 32 * k);
    }
    c.font = `800 ${13 * k}px ${FONT_SANS}`;
    c.fillText('cm', x0 + 18 * k, base - 32 * k);
    c.font = `800 ${17 * k}px ${FONT_SANS}`;
    setLetterSpacing(c, 5 * k);
    c.globalAlpha = kk === 0 ? 0.72 : 1;
    c.fillText('PARALLAX & PARTNERS  ·  1200 mm  ·  CLASS II', W / 2, TOP * 0.55);
    setLetterSpacing(c, 0);
  });
  ctx.fillStyle = PALETTE.coral;
  ctx.fillRect(x0, TOP * 0.38, 34 * k, 9 * k);
  // hanging hole
  onAll([col, hgt], (c, kk) => {
    const hx = W - 46 * k, hy = TOP * 0.42, hr = 10 * k;
    if (kk === 0) {
      const hole = c.createRadialGradient(hx, hy, 1, hx, hy, hr);
      hole.addColorStop(0, '#1a120c');
      hole.addColorStop(0.75, '#3a2a1c');
      hole.addColorStop(1, 'rgba(60,40,25,0)');
      c.fillStyle = hole;
    } else c.fillStyle = grey(0);
    c.beginPath();
    c.arc(hx, hy, hr, 0, TAU);
    c.fill();
  });
  // sealed edges + end grain rings
  ctx.fillStyle = 'rgba(120,80,40,0.16)';
  ctx.fillRect(0, TOP * 2, W, SIDE * 2);
  const ey = TOP * 2 + SIDE * 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, ey, 170 * k, SIDE);
  ctx.clip();
  ctx.fillStyle = '#cfa772';
  ctx.fillRect(0, ey, 170 * k, SIDE);
  ctx.strokeStyle = 'rgba(110,70,30,0.35)';
  for (let i = 1; i < 14; i++) {
    ctx.lineWidth = 1 + (i % 3) * k;
    ctx.beginPath();
    ctx.arc(85 * k, ey + SIDE * 4, i * 12 * k, 0, TAU);
    ctx.stroke();
  }
  ctx.restore();
  // brushed steel swatch in the spare rows under the end-grain strip (for the edge inlay)
  const sy0 = TOP * 2 + SIDE * 3 + 2 * k, sh = H - sy0;
  const sg = ctx.createLinearGradient(0, sy0, 0, H);
  sg.addColorStop(0, '#e4e8eb');
  sg.addColorStop(0.5, '#b9c0c6');
  sg.addColorStop(1, '#d5dade');
  ctx.fillStyle = sg;
  ctx.fillRect(0, sy0, W, sh);
  if (rough) { rough.ctx.fillStyle = grey(0.24); rough.ctx.fillRect(0, sy0, W, sh); }
  if (hgt) { hgt.ctx.fillStyle = grey(0.6); hgt.ctx.fillRect(0, sy0, W, sh); }
  if (metal) {
    metal.ctx.fillStyle = '#000';
    metal.ctx.fillRect(0, 0, W, H);
    metal.ctx.fillStyle = '#fff';
    metal.ctx.fillRect(0, sy0, W, sh);
  }
  const steelR: Rect = [0.01, (sy0 + sh * 0.2) / H, 0.98, (sh * 0.6) / H];
  const tex = colTex(col);
  const top: Rect = [0, 0, 1, TOP / H];
  const bottom: Rect = [0, TOP / H, 1, TOP / H];
  const sideA: Rect = [0, (TOP * 2) / H, 1, SIDE / H];
  const sideB: Rect = [0, (TOP * 2 + SIDE) / H, 1, SIDE / H];
  const end: Rect = [0, (TOP * 2 + SIDE * 2) / H, (170 * k) / W, SIDE / H];
  // body + brushed steel edge inlay along the near (+Z) top edge (≈1 mm proud): one mesh
  const geo = merge([
    atlasBox(1.2, 0.06, 0.2, 0.007, [end, end, top, bottom, sideA, sideB], 3),
    remapUV(new THREE.BoxGeometry(1.17, 0.0018, 0.009).translate(0, 0.0302, 0.0915), steelR),
  ]);
  g.add(shadowMesh(geo, mat({
    map: tex,
    normalMap: normalTex(hgt, 5 * k),
    roughnessMap: dataTex(rough),
    metalnessMap: dataTex(metal),
    roughness: 1,
    metalness: metal ? 1 : 0,
    clearcoat: 0.5,
    clearcoatRoughness: 0.28,
  }, 0.5), 'ruler'));
}

/** Brushed stainless (anisotropic on high tiers), metric-UV parts (1 UV = 0.5 m). */
function steelMaterial(color: string, rough = 1): THREE.MeshStandardMaterial {
  const b = T >= 1 ? brushedMaps() : { roughness: null, normal: null };
  return mat({
    color,
    metalness: 1,
    roughness: b.roughness ? rough : 0.32,
    roughnessMap: b.roughness ?? undefined,
    normalMap: b.normal ?? undefined,
    normalScale: new THREE.Vector2(0.25, 0.25),
    anisotropy: 0.75,
  });
}

// ───────────────────────────── filing cabinet ─────────────────────────────
function buildCabinet(g: THREE.Group): void {
  const paint: THREE.BufferGeometry[] = [];
  const steel: THREE.BufferGeometry[] = [];
  const body = '#90a8a3';
  const front = '#a2b8b3';
  const P = 4; // UV repeats per metre for the orange-peel
  // carcass (front face at z = 0.27), back at −0.3
  paint.push(tint(metricBox(0.5, 1.0, 0.57, 0.012, P, 2).translate(0, 0, -0.015), body));
  // dark recess behind the drawer fronts ⇒ crisp shadow gaps
  paint.push(tint(metricBox(0.47, 0.975, 0.004, 0, P).translate(0, 0, 0.2715), '#263033'));
  const ys = [0.325, 0, -0.325];
  for (const y of ys) {
    // drawer front: rounded slab with a folded lip
    paint.push(tint(metricBox(0.458, 0.302, 0.02, 0.007, P, 2).translate(0, y, 0.279), front));
    // recessed handle pocket (dark) behind the bar pull
    paint.push(tint(metricBox(0.19, 0.04, 0.004, 0.0015, P).translate(0, y - 0.045, 0.2895), '#2a3335'));
    // bar pull + posts (brushed steel)
    steel.push(metricBox(0.17, 0.016, 0.011, 0.005, 2, 2).translate(0, y - 0.045, 0.3005));
    for (const s of [-1, 1]) steel.push(metricBox(0.012, 0.014, 0.014, 0.003, 2).translate(s * 0.07, y - 0.045, 0.293));
    // label holder: chrome U-frame (left, right, bottom rails) proud of the front
    steel.push(metricBox(0.006, 0.054, 0.004, 0.0015, 2).translate(-0.066, y + 0.08, 0.2912));
    steel.push(metricBox(0.006, 0.054, 0.004, 0.0015, 2).translate(0.066, y + 0.08, 0.2912));
    steel.push(metricBox(0.138, 0.006, 0.004, 0.0015, 2).translate(0, y + 0.0533, 0.2912));
  }
  // lock cylinder (top drawer, upper right)
  steel.push(new THREE.CylinderGeometry(0.011, 0.011, 0.008, 24).rotateX(Math.PI / 2).translate(0.17, 0.455, 0.2905));
  paint.push(tint(metricBox(0.0025, 0.009, 0.002, 0, P).translate(0.17, 0.455, 0.2948), '#1a1d1f'));
  // top lip, plinth kick recess, side stiffener seams
  paint.push(tint(metricBox(0.5, 0.02, 0.008, 0.002, P).translate(0, 0.49, 0.2735), '#829893'));
  paint.push(tint(metricBox(0.48, 0.03, 0.006, 0, P).translate(0, -0.485, 0.2725), '#2c3436'));
  // steel parts need the same attribute set as tinted paint to merge separately: no colour
  g.add(shadowMesh(merge(paint), mat({
    vertexColors: true,
    roughness: 0.46,
    metalness: 0.05,
    normalMap: T >= 1 ? orangePeelNormal() ?? undefined : undefined,
    normalScale: new THREE.Vector2(0.3, 0.3),
    clearcoat: 0.3,
    clearcoatRoughness: 0.35,
  }), 'cabinet-body'));
  g.add(shadowMesh(merge(steel), steelMaterial('#e2e6e9'), 'cabinet-steel'));
  // drawer labels (localised) on cream card behind the clear window
  const names = [
    tx({ en: 'BACKLOG', ko: '백로그' }),
    tx({ en: 'ICEBOX', ko: '보류함' }),
    tx({ en: "WON'T FIX", ko: '수정 안 함' }),
  ];
  const LW = 256 * (T >= 2 ? 2 : 1);
  const LH = 96 * (T >= 2 ? 2 : 1);
  const c = mk(LW, LH * 3);
  const { ctx } = c;
  names.forEach((name, i) => {
    const y0 = i * LH;
    ctx.fillStyle = '#f6f1e2';
    ctx.fillRect(0, y0, LW, LH);
    ctx.fillStyle = 'rgba(200,80,60,0.75)';
    ctx.fillRect(0, y0 + LH * 0.12, LW, LH * 0.05);
    ctx.fillStyle = '#26303b';
    const fit = fitText(ctx, name, LW * 0.84, LH * 0.56, (px) => `800 ${px}px ${FONT_SANS}`, { maxPx: 46 * (LW / 256), maxLines: 1 });
    drawLines(ctx, fit, LW / 2, y0 + LH * 0.58);
    ctx.fillStyle = 'rgba(38,48,59,0.4)';
    ctx.font = `600 ${LH * 0.1}px ${FONT_SANS}`;
    ctx.textAlign = 'right';
    ctx.fillText(`A–${['F', 'M', 'Z'][i]}`, LW * 0.95, y0 + LH * 0.88);
  });
  const tex = colTex(c);
  const labels: THREE.BufferGeometry[] = ys.map((y, i) =>
    remapUV(new THREE.PlaneGeometry(0.124, 0.048), [0, i / 3, 1, 1 / 3]).translate(0, y + 0.082, 0.2896),
  );
  g.add(shadowMesh(merge(labels), mat({ map: tex, roughness: 0.75 }), 'cabinet-labels'));
  if (T >= 2) {
    // clear acetate windows over the labels: catch reflections
    const win = merge(ys.map((y) => new THREE.PlaneGeometry(0.126, 0.05).translate(0, y + 0.082, 0.2916)));
    const m = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.18, clearcoat: 1, depthWrite: false });
    const wm = new THREE.Mesh(win, m);
    wm.name = 'cabinet-label-windows';
    wm.castShadow = false;
    wm.receiveShadow = false;
    g.add(wm);
  }
}

// ───────────────────────────── ring binder ─────────────────────────────
const BINDER_COLOURS = ['#2f6f9f', '#d9574a', '#2f9c8f', '#e2a62b', '#6a5a9c', '#3a4a5c'];

function buildBinder(g: THREE.Group, label: string): void {
  const S = [512, 512, 512, 1024][T];
  const k = S / 512;
  const AW = Math.round(136 * k); // spine art column (0.08 × 0.3 m aspect)
  const col = mk(S, S);
  const hgt = T >= 1 ? mk(S, S) : null;
  const { ctx } = col;
  const colour = BINDER_COLOURS[hashString(label) % BINDER_COLOURS.length];
  // vinyl with a fine pebble grain
  const grain = tileNoise(S, S, 96, 96, 2, 91, 0.5);
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, S, S);
  const img = ctx.getImageData(0, 0, S, S);
  const himg = hgt ? hgt.ctx.createImageData(S, S) : null;
  for (let i = 0; i < S * S; i++) {
    const n = (grain[i] - 0.5) * 18;
    img.data[i * 4] += n;
    img.data[i * 4 + 1] += n;
    img.data[i * 4 + 2] += n;
    if (himg) {
      himg.data[i * 4] = himg.data[i * 4 + 1] = himg.data[i * 4 + 2] = grain[i] * 255;
      himg.data[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (hgt && himg) hgt.ctx.putImageData(himg, 0, 0);
  // cover (bottom-right quadrant): title sheet in the clear pocket
  const cx0 = AW, cy0 = S / 2, cw = S - AW, ch = S / 2;
  ctx.save();
  ctx.fillStyle = '#f7f5ef';
  ctx.fillRect(cx0 + cw * 0.08, cy0 + ch * 0.08, cw * 0.84, ch * 0.84);
  ctx.fillStyle = colour;
  ctx.fillRect(cx0 + cw * 0.08, cy0 + ch * 0.08, cw * 0.84, ch * 0.1);
  ctx.fillStyle = '#1f2833';
  const title = isLatin(label) ? label.toUpperCase() : label;
  const tf = fitText(ctx, title, cw * 0.7, ch * 0.3, (px) => `900 ${px}px ${FONT_SANS}`, { maxPx: ch * 0.2, maxLines: 2, lineHeight: 1.05 });
  drawLines(ctx, tf, cx0 + cw / 2, cy0 + ch * 0.42);
  ctx.fillStyle = 'rgba(31,40,51,0.55)';
  ctx.font = `600 ${ch * 0.06}px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText('v2.3 — FINAL (final) (2)', cx0 + cw / 2, cy0 + ch * 0.66);
  ctx.fillStyle = 'rgba(31,40,51,0.18)';
  for (let i = 0; i < 3; i++) ctx.fillRect(cx0 + cw * 0.2, cy0 + ch * (0.74 + i * 0.05), cw * (0.6 - i * 0.12), ch * 0.018);
  // clear-pocket glare
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 3 * k;
  ctx.strokeRect(cx0 + cw * 0.05, cy0 + ch * 0.05, cw * 0.9, ch * 0.9);
  const glare = ctx.createLinearGradient(cx0, cy0, cx0 + cw, cy0 + ch);
  glare.addColorStop(0.3, 'rgba(255,255,255,0)');
  glare.addColorStop(0.42, 'rgba(255,255,255,0.12)');
  glare.addColorStop(0.5, 'rgba(255,255,255,0)');
  ctx.fillStyle = glare;
  ctx.fillRect(cx0, cy0, cw, ch);
  ctx.restore();
  // pages block (top half of right column): page edges as fine vertical lines
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(AW, 0, S - AW, S / 2);
  const r = prng(hashString(label) + 5);
  for (let x = AW; x < S; x += 2) {
    ctx.fillStyle = `rgba(120,110,95,${0.08 + r() * 0.18})`;
    ctx.fillRect(x, 0, 1, S / 2);
  }
  for (const [tx0, c] of [[0.3, PALETTE.coral], [0.55, PALETTE.teal], [0.78, PALETTE.mustard]] as const) {
    ctx.fillStyle = c;
    ctx.fillRect(AW + (S - AW) * tx0, 0, 6 * k, S / 2);
  }
  if (hgt) {
    hgt.ctx.fillStyle = grey(0.5);
    hgt.ctx.fillRect(AW, 0, S - AW, S / 2);
    for (let x = AW; x < S; x += 2) {
      hgt.ctx.fillStyle = grey(0.3 + r() * 0.4);
      hgt.ctx.fillRect(x, 0, 1, S / 2);
    }
  }
  // spine: label card in a window + finger hole
  onAll([col, hgt], (c, kk) => {
    c.fillStyle = kk === 0 ? '#f7f4ec' : grey(0.35);
    roundRect(c, AW * 0.15, S * 0.07, AW * 0.7, S * 0.58, 6 * k);
    c.fill();
    if (kk !== 0) return;
    c.strokeStyle = 'rgba(255,255,255,0.5)';
    c.lineWidth = 3 * k;
    c.stroke();
    c.save();
    c.translate(AW * 0.5, S * 0.36);
    c.rotate(-Math.PI / 2);
    c.fillStyle = '#1f2833';
    const fit = fitText(c, isLatin(label) ? label.toUpperCase() : label, S * 0.52, AW * 0.56, (px) => `800 ${px}px ${FONT_SANS}`, { maxPx: 56 * k, maxLines: 2, lineHeight: 1.05 });
    drawLines(c, fit, 0, 0);
    c.restore();
  });
  const ry = S * 0.82;
  const rr = AW * 0.24;
  onAll([col, hgt], (c, kk) => {
    if (kk === 0) {
      const hole = c.createRadialGradient(AW / 2, ry - rr * 0.3, rr * 0.2, AW / 2, ry, rr);
      hole.addColorStop(0, '#0d0f12');
      hole.addColorStop(1, '#2a2f36');
      c.fillStyle = hole;
    } else c.fillStyle = grey(0);
    c.beginPath();
    c.arc(AW / 2, ry, rr, 0, TAU);
    c.fill();
  });

  const tex = colTex(col);
  const A: Rect = [0, 0, AW / S, 1];
  const B: Rect = [AW / S, 0, (S - AW) / S, 0.5];
  const Cv: Rect = [AW / S, 0.5, (S - AW) / S, 0.5];
  const parts = [
    atlasBox(0.006, 0.3, 0.24, 0.0025, sixOf(Cv), 2).translate(0.037, 0, 0),
    atlasBox(0.006, 0.3, 0.24, 0.0025, sixOf(Cv), 2).translate(-0.037, 0, 0),
    atlasBox(0.08, 0.3, 0.006, 0.0025, [Cv, Cv, Cv, Cv, A, Cv], 2).translate(0, 0, 0.117),
    atlasBox(0.066, 0.288, 0.228, 0, sixOf(B)).translate(0, 0, -0.004),
  ];
  g.add(shadowMesh(merge(parts), mat({
    map: tex,
    normalMap: normalTex(hgt, 1.2 * k),
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughness: 0.48,
    clearcoat: 0.5,
    clearcoatRoughness: 0.2,
  }), 'binder'));
  // chrome grommet around the finger hole (spine at z = 0.12)
  const gy = 0.15 - (ry / S) * 0.3;
  const grom = new THREE.TorusGeometry(rr / AW * 0.08, 0.0016, 8, 28).translate(0, gy, 0.1204);
  g.add(shadowMesh(grom, steelMaterial('#dfe3e7', 0.6), 'binder-grommet'));
}

// ───────────────────────────── story-point die ─────────────────────────────
function buildDie(g: THREE.Group): void {
  const C = [256, 256, 256, 512][T];
  const col = mk(C * 3, C * 2);
  const hgt = T >= 1 ? mk(C * 3, C * 2) : null;
  const rough = T >= 1 ? mk(C * 3, C * 2) : null;
  // cells: [+X, -X, +Y] / [-Y, +Z, -Z]
  const faces: Array<{ n: string; col: string }> = [
    { n: '2', col: PALETTE.coral },
    { n: '5', col: PALETTE.navy },
    { n: '3', col: PALETTE.teal },
    { n: '13', col: PALETTE.coralDeep },
    { n: '1', col: PALETTE.teal },
    { n: '8', col: '#d49a1e' },
  ];
  onAll([col, hgt, rough], (c, kk) => {
    c.fillStyle = kk === 0 ? '#f7f3ea' : kk === 1 ? grey(0.62) : grey(0.36);
    c.fillRect(0, 0, C * 3, C * 2);
  });
  // subtle resin cloudiness
  {
    const n = tileNoise(C * 3, C * 2, 9, 6, 3, 808, 0.5);
    const img = col.ctx.getImageData(0, 0, C * 3, C * 2);
    for (let i = 0; i < n.length; i++) {
      const d = (n[i] - 0.5) * 10;
      img.data[i * 4] += d;
      img.data[i * 4 + 1] += d;
      img.data[i * 4 + 2] += d * 0.6;
    }
    col.ctx.putImageData(img, 0, 0);
  }
  faces.forEach((f, i) => {
    const x = (i % 3) * C;
    const y = Math.floor(i / 3) * C;
    onAll([col, hgt, rough], (c, kk) => {
      // engraved numeral: ink-filled groove (height low, a touch glossier)
      c.fillStyle = kk === 0 ? f.col : kk === 1 ? grey(0.18) : grey(0.24);
      c.font = `900 ${f.n.length > 1 ? C * 0.46 : C * 0.56}px ${FONT_SANS}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (kk === 1) c.filter = `blur(${Math.max(1, C / 160)}px)`;
      c.fillText(f.n, x + C / 2, y + C * 0.47);
      c.font = `800 ${C * 0.08}px ${FONT_SANS}`;
      setLetterSpacing(c, C * 0.02);
      if (kk === 0) c.fillStyle = 'rgba(40,50,60,0.5)';
      c.fillText('SP', x + C / 2 + C * 0.01, y + C * 0.8);
      setLetterSpacing(c, 0);
      c.filter = 'none';
      if (kk === 0) {
        c.strokeStyle = 'rgba(0,0,0,0.05)';
        c.lineWidth = C * 0.02;
        roundRect(c, x + C * 0.1, y + C * 0.1, C * 0.8, C * 0.8, C * 0.12);
        c.stroke();
      }
    });
  });
  const tex = colTex(col);
  const cell = (i: number): Rect => [(i % 3) / 3, Math.floor(i / 3) / 2, 1 / 3, 1 / 2];
  const geo = atlasBox(0.16, 0.16, 0.16, 0.022, [cell(0), cell(1), cell(2), cell(3), cell(4), cell(5)], T >= 2 ? 5 : 3);
  g.add(shadowMesh(geo, mat({
    map: tex,
    normalMap: normalTex(hgt, C / 40),
    roughnessMap: dataTex(rough),
    roughness: 1,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
  }, 0.3), 'die'));
}

// ───────────────────────────── traffic cone ─────────────────────────────
// atlas rows (v): [0, .1] rubber base · [.12, .9] PVC body (bands) · [.9, .95] lip · [.95, 1] hollow
function buildCone(g: THREE.Group): void {
  const W = [256, 512, 512, 1024][T];
  const H = W;
  const col = mk(W, H);
  const hgt = T >= 1 ? mk(W, H) : null;
  const rough = T >= 1 ? mk(W, H) : null;
  const metal = T >= 1 ? mk(W, H) : null;
  const { ctx } = col;
  const yb = -0.172;
  const yt = 0.198;
  const vOf = (y: number): number => 0.12 + ((y - yb) / (yt - yb)) * 0.78;
  const Y = (v: number): number => (1 - v) * H;
  // PVC: saturated orange, slightly lighter toward the top (thinner wall), scuffs low down
  const body = ctx.createLinearGradient(0, Y(0.9), 0, Y(0.12));
  body.addColorStop(0, '#ff8a3a');
  body.addColorStop(1, '#f2600f');
  ctx.fillStyle = body;
  ctx.fillRect(0, Y(0.95), W, Y(0.1) - Y(0.95));
  const r = prng(616);
  for (let i = 0; i < 140; i++) {
    const v = 0.12 + r() ** 2 * 0.3;
    ctx.fillStyle = `rgba(${r() < 0.5 ? '40,30,25' : '255,230,200'},${0.08 + r() * 0.18})`;
    ctx.fillRect(r() * W, Y(v), 2 + r() * W * 0.03, 1 + r() * 2);
  }
  onAll([hgt, rough, metal], (c, kk) => {
    c.fillStyle = kk === 0 ? grey(0.5) : kk === 1 ? grey(0.42) : '#000';
    c.fillRect(0, 0, W, H);
  });
  // retro-reflective bands: white, glossy, faint metallic + micro-prism texture
  for (const [y0, y1] of [[0.02, 0.095], [-0.075, -0.035]] as const) {
    const top = Y(vOf(y1)), bot = Y(vOf(y0));
    ctx.fillStyle = '#f4f6f6';
    ctx.fillRect(0, top, W, bot - top);
    ctx.fillStyle = 'rgba(160,170,175,0.25)';
    const cell = Math.max(3, W / 128);
    for (let yy = top; yy < bot; yy += cell) for (let xx = ((yy / cell) % 2) * cell * 0.5; xx < W; xx += cell) ctx.fillRect(xx, yy, cell * 0.5, cell * 0.5);
    if (rough) { rough.ctx.fillStyle = grey(0.16); rough.ctx.fillRect(0, top, W, bot - top); }
    if (metal) { metal.ctx.fillStyle = grey(0.45); metal.ctx.fillRect(0, top, W, bot - top); }
    if (hgt) {
      const h = hgt.ctx;
      for (let yy = top; yy < bot; yy += cell) {
        for (let xx = 0; xx < W; xx += cell) {
          const g2 = h.createLinearGradient(xx, yy, xx + cell, yy + cell);
          g2.addColorStop(0, grey(0.75));
          g2.addColorStop(1, grey(0.35));
          h.fillStyle = g2;
          h.fillRect(xx, yy, cell, cell);
        }
      }
    }
  }
  // lip + hollow interior
  ctx.fillStyle = '#e25a12';
  ctx.fillRect(0, Y(0.95), W, Y(0.9) - Y(0.95));
  ctx.fillStyle = '#2a1206';
  ctx.fillRect(0, 0, W, Y(0.95));
  // rubber base: knurled tread
  ctx.fillStyle = '#26292d';
  ctx.fillRect(0, Y(0.1), W, H - Y(0.1));
  if (hgt) {
    const h = hgt.ctx;
    const cell = W / 48;
    for (let yy = Y(0.1); yy < H; yy += cell) {
      for (let xx = 0; xx < W; xx += cell) {
        h.fillStyle = grey(0.3);
        h.fillRect(xx, yy, cell, cell);
        h.fillStyle = grey(0.7);
        h.beginPath();
        h.moveTo(xx + cell / 2, yy + cell * 0.1);
        h.lineTo(xx + cell * 0.9, yy + cell / 2);
        h.lineTo(xx + cell / 2, yy + cell * 0.9);
        h.lineTo(xx + cell * 0.1, yy + cell / 2);
        h.fill();
      }
    }
  }
  if (rough) { rough.ctx.fillStyle = grey(0.86); rough.ctx.fillRect(0, Y(0.1), W, H - Y(0.1)); rough.ctx.fillRect(0, 0, W, Y(0.95)); }
  // stencilled maker mark on the body
  ctx.save();
  ctx.fillStyle = 'rgba(120,40,0,0.45)';
  ctx.font = `800 ${W * 0.022}px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.fillText('P&P FACILITIES · 45 cm', W * 0.25, Y(vOf(-0.11)));
  ctx.restore();

  const tex = colTex(col);
  tex.wrapS = THREE.RepeatWrapping;
  // body + rolled lip + a little of the hollow inside, one lathe
  const rb = 0.1;
  const rt = 0.018;
  const prof: Array<[number, number, number]> = [
    [rb + 0.0035, yb, 0.11],
    [rb, yb + 0.004, vOf(yb + 0.004)],
    [rt + 0.0012, yt - 0.006, vOf(yt - 0.006)],
    [rt + 0.0028, yt - 0.003, 0.91],
    [rt + 0.0022, yt, 0.93],
    [rt - 0.002, yt - 0.0005, 0.95],
    [rt - 0.004, yt - 0.012, 0.97],
    [0.03, yt - 0.09, 0.995],
  ];
  const lathe = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), T >= 2 ? 48 : 32);
  const uv = lathe.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, prof[i % prof.length][2]);
  // 16-sided rubber base: flats at r ≈ 0.129, corners at 0.1315 — hugging the r = 0.13 collider
  const baseG = new THREE.CylinderGeometry(0.1255, 0.1315, 0.028, 16).rotateY(Math.PI / 16).translate(0, -0.186, 0);
  const bp = baseG.getAttribute('position') as THREE.BufferAttribute;
  const buv = baseG.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < bp.count; i++) buv.setXY(i, bp.getX(i) / 0.27 + 0.5, 0.005 + (bp.getZ(i) / 0.27 + 0.5) * 0.09);
  g.add(shadowMesh(merge([lathe, baseG]), mat({
    map: tex,
    normalMap: normalTex(hgt, W / 110),
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: dataTex(rough),
    metalnessMap: dataTex(metal),
    roughness: 1,
    metalness: metal ? 1 : 0,
    clearcoat: 0.25,
    clearcoatRoughness: 0.35,
  }, 0.45), 'cone'));
}
