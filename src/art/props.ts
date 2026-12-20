/**
 * Stylised low-poly prop meshes. Every mesh is built so that at scale 1 its bounds match the
 * collider in src/catalog.ts with the origin at the collider centre (the mug handle and the duck's
 * beak / tail tip may poke out a little).
 * Templates are cached per (kind, label[, lang]) and cloned per call (geometry/material shared).
 */
import * as THREE from 'three';
import { getLang, tx } from '../i18n';
import type { PropKind } from '../types';
import { atlasBox, ellipsoid, flatUV, merge, remapUV, type Rect, shadowMesh, sixOf, tint } from './geom';
import { paintCardboard } from './textures';
import {
  type Canvas2D,
  drawLines,
  fbm,
  fitText,
  FONT_SANS,
  hashString,
  heightToNormal,
  makeCanvas,
  markShared,
  PALETTE,
  rng,
  roundRect,
  setLetterSpacing,
  toTexture,
} from './util';

const FONT_STENCIL = "'Stardos Stencil','Black Ops One','Impact','Haettenschweiler','Arial Black'," + FONT_SANS;
const TAU = Math.PI * 2;

const templates = new Map<string, THREE.Object3D>();

/** Kinds whose template embeds localised decoration text (cache must be per language). */
const LOCALISED: ReadonlySet<PropKind> = new Set<PropKind>(['cabinet', 'mvp']);

/**
 * Build a prop mesh. Origin = collider centre; bounds match PROP_CATALOG at scale 1; every mesh casts
 * and receives shadows. Each call returns a NEW Object3D sharing cached geometry/materials.
 * `label` is printed on crate / mvp / binder / mug.
 */
export function buildPropMesh(kind: PropKind, label?: string): THREE.Object3D {
  const lbl = label?.trim() ? label.trim() : undefined;
  const key = `${kind}|${lbl ?? ''}${LOCALISED.has(kind) ? `|${getLang()}` : ''}`;
  let tpl = templates.get(key);
  if (!tpl) {
    tpl = buildTemplate(kind, lbl);
    tpl.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        markShared(m.geometry);
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) markShared(mat);
      }
    });
    templates.set(key, tpl);
  }
  const obj = tpl.clone(true);
  obj.userData = { kind, label: lbl };
  return obj;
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

function texMat(map: THREE.Texture, p: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map, roughness: 0.6, metalness: 0, ...p });
}

function propTexture(c: Canvas2D): THREE.Texture {
  return toTexture(c, { repeat: false });
}

const isLatin = (s: string): boolean => /^[\x20-\x7e]*$/.test(s);

// ───────────────────────────── crate ─────────────────────────────
let kraftCache: Canvas2D | null = null;
function kraft(): Canvas2D {
  if (!kraftCache) kraftCache = paintCardboard(1515, '#c99d69', 256).map;
  return kraftCache;
}

/** Cardboard cell: kraft base + worn darker edges. */
function cardboardCell(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, tone = 0): void {
  ctx.drawImage(kraft().canvas, x, y, s, s);
  if (tone !== 0) {
    ctx.fillStyle = tone > 0 ? `rgba(255,240,215,${tone})` : `rgba(60,35,15,${-tone})`;
    ctx.fillRect(x, y, s, s);
  }
  const g = ctx.createLinearGradient(x, y, x + s, y);
  g.addColorStop(0, 'rgba(70,40,15,0.22)');
  g.addColorStop(0.06, 'rgba(70,40,15,0)');
  g.addColorStop(0.94, 'rgba(70,40,15,0)');
  g.addColorStop(1, 'rgba(70,40,15,0.22)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, s, s);
  const g2 = ctx.createLinearGradient(x, y, x, y + s);
  g2.addColorStop(0, 'rgba(70,40,15,0.2)');
  g2.addColorStop(0.06, 'rgba(70,40,15,0)');
  g2.addColorStop(0.94, 'rgba(70,40,15,0)');
  g2.addColorStop(1, 'rgba(70,40,15,0.25)');
  ctx.fillStyle = g2;
  ctx.fillRect(x, y, s, s);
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

function buildCrate(g: THREE.Group, label: string): void {
  const C = 336;
  const c = makeCanvas(C * 3, C);
  const { ctx } = c;
  const ink = '#3b2817';
  // cell 0: label side
  cardboardCell(ctx, 0, 0, C);
  ctx.save();
  ctx.globalAlpha = 0.82;
  ctx.fillStyle = ink;
  ctx.strokeStyle = ink;
  // spaced-out sender line, fitted so it stops short of the "this way up" arrows
  const arrowX = C * 0.85;
  const sender = fitText(ctx, 'PARALLAX & PARTNERS', arrowX - C * 0.055 - C * 0.035 - C * 0.09, C * 0.06, (px) => `700 ${px}px ${FONT_SANS}`, {
    maxPx: C * 0.045,
    lineHeight: 1,
    maxLines: 1,
    tracking: 0.27,
  });
  drawLines(ctx, sender, C * 0.09, C * 0.1025, 'left');
  setLetterSpacing(ctx, 0);
  upArrows(ctx, arrowX, C * 0.12, C * 0.11, ink);
  ctx.lineWidth = C * 0.014;
  roundRect(ctx, C * 0.09, C * 0.3, C * 0.82, C * 0.4, C * 0.02);
  ctx.stroke();
  const text = isLatin(label) ? label.toUpperCase() : label;
  const fit = fitText(ctx, text, C * 0.74, C * 0.34, (px) => `900 ${px}px ${FONT_STENCIL}`, {
    maxPx: C * 0.24,
    lineHeight: 1.05,
    maxLines: 2,
  });
  drawLines(ctx, fit, C * 0.5, C * 0.505);
  ctx.font = `600 ${C * 0.04}px ${FONT_SANS}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`Nº ${(hashString(label) % 900) + 100}  ·  0.125 m³`, C * 0.09, C * 0.88);
  ctx.restore();
  // cell 1: handle side
  cardboardCell(ctx, C, 0, C, -0.03);
  ctx.save();
  const hx = C * 1.5;
  const hy = C * 0.27;
  roundRect(ctx, hx - C * 0.19, hy - C * 0.06, C * 0.38, C * 0.12, C * 0.06);
  const hole = ctx.createLinearGradient(0, hy - C * 0.06, 0, hy + C * 0.06);
  hole.addColorStop(0, '#120a05');
  hole.addColorStop(1, '#3a2617');
  ctx.fillStyle = hole;
  ctx.fill();
  ctx.lineWidth = C * 0.01;
  ctx.strokeStyle = 'rgba(240,215,175,0.55)';
  ctx.stroke();
  ctx.globalAlpha = 0.8;
  upArrows(ctx, hx, C * 0.66, C * 0.26, ink);
  ctx.restore();
  // cell 2: top / bottom with flap seam
  cardboardCell(ctx, C * 2, 0, C, 0.03);
  ctx.save();
  ctx.fillStyle = 'rgba(40,22,8,0.75)';
  ctx.fillRect(C * 2, C * 0.5 - 1.5, C, 3);
  ctx.fillStyle = 'rgba(255,235,200,0.35)';
  ctx.fillRect(C * 2, C * 0.5 + 1.5, C, 2);
  ctx.restore();

  const tex = propTexture(c);
  const third = 1 / 3;
  const rLabel: Rect = [0, 0, third, 1];
  const rHandle: Rect = [third, 0, third, 1];
  const rTop: Rect = [2 * third, 0, third, 1];
  const body = atlasBox(0.5, 0.5, 0.5, 0.012, [rHandle, rHandle, rTop, rTop, rLabel, rLabel], 2);
  g.add(shadowMesh(body, texMat(tex, { roughness: 0.88 }), 'crate-body'));
  // packing tape over the seam and down both handle sides
  const tw = 0.075;
  const t1 = new THREE.BoxGeometry(0.504, 0.0024, tw).translate(0, 0.2512, 0);
  const t2 = new THREE.BoxGeometry(0.0024, 0.13, tw).translate(0.2512, 0.25 - 0.065, 0);
  const t3 = new THREE.BoxGeometry(0.0024, 0.13, tw).translate(-0.2512, 0.25 - 0.065, 0);
  const tape = merge([t1, t2, t3]);
  const tapeMat = new THREE.MeshStandardMaterial({ color: '#d7b27a', roughness: 0.32, metalness: 0 });
  g.add(shadowMesh(tape, tapeMat, 'crate-tape'));
}

// ───────────────────────────── MVP box ─────────────────────────────
function buildMvp(g: THREE.Group, label: string | undefined): void {
  const C = 512;
  const c = makeCanvas(C * 2, C);
  const { ctx } = c;
  const base = PALETTE.coral;
  const noise = fbm(128, 128, 8, 8, 3, 77, 0.5);
  const paintBase = (x0: number): void => {
    ctx.fillStyle = base;
    ctx.fillRect(x0, 0, C, C);
    const img = ctx.getImageData(x0, 0, C, C);
    for (let y = 0; y < C; y++) {
      for (let x = 0; x < C; x++) {
        const n = (noise[((y >> 2) & 127) * 128 + ((x >> 2) & 127)] - 0.5) * 14;
        const o = (y * C + x) * 4;
        img.data[o] += n;
        img.data[o + 1] += n;
        img.data[o + 2] += n;
      }
    }
    ctx.putImageData(img, x0, 0);
  };
  paintBase(0);
  paintBase(C);
  // side: border + big MVP + subtitle + star
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = C * 0.018;
  roundRect(ctx, C * 0.07, C * 0.07, C * 0.86, C * 0.86, C * 0.05);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  const main = label ? (isLatin(label) ? label.toUpperCase() : label) : 'MVP';
  const fit = fitText(ctx, main, C * 0.74, C * 0.42, (px) => `900 ${px}px ${FONT_SANS}`, {
    maxPx: C * 0.36,
    lineHeight: 1.0,
    maxLines: 2,
  });
  ctx.shadowColor = 'rgba(120,30,10,0.35)';
  ctx.shadowOffsetY = C * 0.012;
  drawLines(ctx, fit, C * 0.5, C * 0.48);
  ctx.shadowColor = 'transparent';
  const sub = tx({ en: 'MINIMUM VIABLE PRODUCT', ko: '최소 기능 제품' });
  ctx.globalAlpha = 0.9;
  // letter-spaced subtitle, fitted inside the white border
  const subFit = fitText(ctx, sub, C * 0.74, C * 0.09, (px) => `800 ${px}px ${FONT_SANS}`, {
    maxPx: C * 0.052,
    lineHeight: 1,
    maxLines: 1,
    tracking: 0.19,
  });
  drawLines(ctx, subFit, C * 0.5, C * 0.77);
  setLetterSpacing(ctx, 0);
  star(ctx, C * 0.5, C * 0.19, C * 0.06, '#ffffff');
  ctx.restore();
  // top: teal ribbon cross + sticker
  ctx.save();
  ctx.fillStyle = PALETTE.teal;
  ctx.fillRect(C + C * 0.42, 0, C * 0.16, C);
  ctx.fillRect(C, C * 0.42, C, C * 0.16);
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(C + C * 0.44, 0, C * 0.02, C);
  ctx.fillRect(C, C * 0.44, C, C * 0.02);
  ctx.beginPath();
  ctx.arc(C * 1.5, C * 0.5, C * 0.14, 0, TAU);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.fillStyle = PALETTE.coralDeep;
  ctx.font = `900 ${C * 0.08}px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('v0.1', C * 1.5, C * 0.505);
  ctx.restore();

  const tex = propTexture(c);
  const side: Rect = [0, 0, 0.5, 1];
  const top: Rect = [0.5, 0, 0.5, 1];
  const geo = atlasBox(0.3, 0.3, 0.3, 0.012, [side, side, top, top, side, side], 2);
  g.add(shadowMesh(geo, texMat(tex, { roughness: 0.55 }), 'mvp-body'));
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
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
// texture rows (v): [0, .08) plain ceramic · [.08, .86] outer-wall print band · [.9, 1] coffee
function buildMug(g: THREE.Group, label: string | undefined): void {
  const W = 512;
  const H = 256;
  const c = makeCanvas(W, H);
  const { ctx } = c;
  ctx.fillStyle = '#f7f5f0';
  ctx.fillRect(0, 0, W, H);
  const coffee = ctx.createLinearGradient(0, 0, W, 0);
  coffee.addColorStop(0, '#3a2213');
  coffee.addColorStop(0.5, '#4a2c18');
  coffee.addColorStop(1, '#3a2213');
  ctx.fillStyle = coffee;
  ctx.fillRect(0, 0, W, H * 0.1);
  // teal band near the rim
  const vToY = (v: number): number => (1 - v) * H;
  ctx.fillStyle = PALETTE.teal;
  ctx.fillRect(0, vToY(0.84), W, vToY(0.78) - vToY(0.84));
  const printAt = (cx: number): void => {
    ctx.save();
    const top = vToY(0.74);
    const bottom = vToY(0.14);
    if (label) {
      ctx.fillStyle = PALETTE.tealDeep;
      const fit = fitText(ctx, isLatin(label) ? label.toUpperCase() : label, W * 0.3, bottom - top, (px) => `900 ${px}px ${FONT_SANS}`, {
        maxPx: 70,
        lineHeight: 1.0,
        maxLines: 3,
      });
      drawLines(ctx, fit, cx, (top + bottom) / 2);
    } else {
      // Parallax & Partners logo: two offset squares + wordmark
      const s = 34;
      const ly = top + 22;
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = PALETTE.coral;
      ctx.fillRect(cx - s * 0.75, ly, s, s);
      ctx.fillStyle = PALETTE.teal;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(cx - s * 0.25, ly + s * 0.35, s, s);
      ctx.globalAlpha = 1;
      ctx.fillStyle = PALETTE.ink;
      ctx.font = `900 46px ${FONT_SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P&P', cx, ly + s * 2.05);
      ctx.font = `700 11px ${FONT_SANS}`;
      setLetterSpacing(ctx, 2);
      ctx.fillText('PARALLAX & PARTNERS', cx, ly + s * 2.9);
      setLetterSpacing(ctx, 0);
    }
    ctx.restore();
  };
  // u = 0 faces +Z (handle is at +X, u = 0.25); print front and back, wrap the u = 0 copy
  printAt(0);
  printAt(W);
  printAt(W / 2);
  const tex = propTexture(c);
  tex.wrapS = THREE.RepeatWrapping;

  const pts: Array<[number, number, number | null]> = [
    // r, y, v (null ⇒ plain ceramic row)
    [0.0, -0.06, null],
    [0.04, -0.06, null],
    [0.046, -0.0585, null],
    [0.049, -0.055, null],
    [0.05, -0.05, 0.08],
    [0.05, 0.055, 0.86],
    [0.0495, 0.0594, null],
    [0.0466, 0.06, null],
    [0.0446, 0.0585, null],
    [0.044, 0.052, null],
    [0.0435, -0.04, null],
    [0.04, -0.046, null],
    [0.0, -0.047, null],
  ];
  const lathe = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 40);
  const uv = lathe.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const v = pts[i % pts.length][2];
    uv.setY(i, v ?? 0.04);
  }
  const coffeeDisc = flatUV(new THREE.CircleGeometry(0.0432, 28).rotateX(-Math.PI / 2).translate(0, 0.041, 0), 0.5, 0.95);
  const handle = flatUV(
    new THREE.TorusGeometry(0.025, 0.0075, 10, 24, Math.PI).rotateZ(-Math.PI / 2).translate(0.049, -0.003, 0),
    0.25,
    0.03,
  );
  const geo = merge([lathe, coffeeDisc, handle]);
  g.add(shadowMesh(geo, texMat(tex, { roughness: 0.2 }), 'mug'));
}

// ───────────────────────────── stress ball ─────────────────────────────
function buildBall(g: THREE.Group): void {
  const W = 512;
  const H = 256;
  const c = makeCanvas(W, H);
  const { ctx } = c;
  const n = fbm(W, H, 16, 8, 3, 31, 0.5);
  const img = ctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const s = 0.94 + n[i] * 0.1;
    img.data[i * 4] = Math.min(255, 255 * s);
    img.data[i * 4 + 1] = Math.min(255, 206 * s);
    img.data[i * 4 + 2] = Math.min(255, 58 * s);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // smiley centred at u = 0.25 (+Z), equator
  const cx = W * 0.25;
  const cy = H * 0.5;
  const ppd = W / 360; // px per degree
  ctx.fillStyle = '#2a2118';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + s * 13 * ppd, cy - 13 * ppd, 3.4 * ppd, 6.8 * ppd, 0, 0, TAU);
    ctx.fill();
  }
  ctx.strokeStyle = '#2a2118';
  ctx.lineCap = 'round';
  ctx.lineWidth = 3.6 * ppd;
  ctx.beginPath();
  ctx.arc(cx, cy - 6 * ppd, 24 * ppd, Math.PI * 0.18, Math.PI * 0.82);
  ctx.stroke();
  // cheeks
  ctx.fillStyle = 'rgba(255,120,80,0.35)';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + s * 25 * ppd, cy + 4 * ppd, 6 * ppd, 3.5 * ppd, 0, 0, TAU);
    ctx.fill();
  }
  const tex = propTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  const normal = toTexture(heightToNormal(fbm(256, 128, 64, 32, 2, 32, 0.5), 256, 128, 1.2), { srgb: false });
  normal.repeat.set(2, 2);
  const geo = new THREE.SphereGeometry(0.12, 40, 28);
  g.add(shadowMesh(geo, texMat(tex, { roughness: 0.72, normalMap: normal, normalScale: new THREE.Vector2(0.35, 0.35) }), 'ball'));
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
 * ball's bottom (−0.1, so it touches the floor), the head crowns it (|centre| + radius ≈ 0.1, top
 * at ≈ +0.1) and only the beak and tail tip poke a little past the ball — so at building scale a
 * player standing on top of the ball stands ON the duck instead of hovering over it.
 */
function buildDuck(g: THREE.Group): void {
  const parts: THREE.BufferGeometry[] = [];
  const yellow = '#ffd23a';
  const deep = '#f5b623';
  // body: round, resting on the ball's bottom, lower diagonals just inside the ball
  const bodyC = new THREE.Vector3(0, -0.02, 0);
  const bodyR = new THREE.Vector3(0.093, 0.08, 0.095);
  parts.push(tint(ellipsoid([bodyR.x, bodyR.y, bodyR.z], [bodyC.x, bodyC.y, bodyC.z], 40, 28), yellow));
  // head: big and round, crowning the ball, a touch forward
  const HR = 0.071;
  const hc = new THREE.Vector3(0, 0.03, 0.004);
  parts.push(tint(ellipsoid([HR, HR, HR], [hc.x, hc.y, hc.z], 36, 28), yellow));
  /** Point on the head surface in direction (x, y, z), pushed in by `inset`. */
  const onHead = (x: number, y: number, z: number, inset = 0): THREE.Vector3 =>
    new THREE.Vector3(x, y, z).normalize().multiplyScalar(HR - inset).add(hc);
  for (const s of [-1, 1]) {
    // wings: teardrops pressed onto the flanks, tips swept up toward the tail
    const wing = ellipsoid([0.03, 0.03, 0.052], [0, 0, 0], 20, 14);
    wing.rotateX(0.38);
    wing.rotateY(s * 0.1);
    wing.translate(s * 0.07, -0.006, -0.018);
    parts.push(tint(hugShell(wing, bodyC, bodyR, 1.1, 0.1005), deep));
    // eyes with a catch-light, and rosy cheeks
    const eye = onHead(s * 0.38, 0.3, 0.88, 0.004);
    parts.push(tint(ellipsoid([0.0098, 0.011, 0.0098], [eye.x, eye.y, eye.z], 12, 10), '#1d1b20'));
    const glint = onHead(s * 0.35, 0.38, 0.86, -0.0048);
    parts.push(tint(ellipsoid([0.0031, 0.0031, 0.0031], [glint.x + s * 0.0015, glint.y, glint.z], 6, 5), '#ffffff'));
    const cheek = onHead(s * 0.66, 0.02, 0.75, 0.0028);
    const blush = ellipsoid([0.012, 0.008, 0.004], [0, 0, 0], 12, 8);
    blush.lookAt(new THREE.Vector3(cheek.x - hc.x, cheek.y - hc.y, cheek.z - hc.z));
    blush.translate(cheek.x, cheek.y, cheek.z);
    parts.push(tint(blush, '#ff9f8a'));
  }
  // beak: upper + lower mandible (tip ≈ 0.105 from the centre — the one real protrusion)
  parts.push(tint(ellipsoid([0.029, 0.0105, 0.024], [0, 0.021, 0.077], 18, 12), '#ff8a1f'));
  parts.push(tint(ellipsoid([0.022, 0.007, 0.018], [0, 0.0105, 0.073], 14, 10), '#f07510'));
  // perky upturned tail filling the back between head and rump
  const tail = new THREE.ConeGeometry(0.036, 0.068, 18);
  tail.scale(0.85, 1, 1);
  tail.rotateX(-0.62);
  tail.translate(0, 0.034, -0.068);
  parts.push(tint(tail, yellow));
  const geo = merge(parts);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0 });
  g.add(shadowMesh(geo, mat, 'duck'));
}

// ───────────────────────────── ruler (plank) ─────────────────────────────
function buildRuler(g: THREE.Group): void {
  const W = 1024;
  const H = 512;
  const c = makeCanvas(W, H);
  const { ctx } = c;
  const TOP = 171;
  const SIDE = 51;
  // maple base with grain everywhere
  const grain = fbm(W, H, 3, 40, 4, 55, 0.55);
  const img = ctx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const v = grain[i];
    const line = Math.pow(Math.abs(Math.sin(v * 22)), 8) * 0.12;
    const s = 0.92 + v * 0.14 - line;
    img.data[i * 4] = Math.min(255, 236 * s);
    img.data[i * 4 + 1] = Math.min(255, 205 * s);
    img.data[i * 4 + 2] = Math.min(255, 150 * s);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // top face print
  const ink = '#2b2118';
  const x0 = 14;
  const span = W - 28;
  ctx.fillStyle = ink;
  ctx.font = `700 15px ${FONT_SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (let cm = 0; cm <= 120; cm++) {
    const x = x0 + (cm / 120) * span;
    const len = cm % 10 === 0 ? 30 : cm % 5 === 0 ? 20 : 11;
    const w = cm % 10 === 0 ? 2.2 : 1.4;
    ctx.fillRect(x - w / 2, TOP - len, w, len); // near (+Z) edge
    ctx.fillRect(x - w / 2, 0, w, len * 0.7); // far edge
    if (cm % 10 === 0 && cm > 0 && cm < 120) ctx.fillText(String(cm), x, TOP - 32);
  }
  ctx.font = `800 13px ${FONT_SANS}`;
  ctx.fillText('cm', x0 + 18, TOP - 32);
  ctx.save();
  ctx.font = `800 17px ${FONT_SANS}`;
  setLetterSpacing(ctx, 5);
  ctx.globalAlpha = 0.7;
  ctx.fillText('PARALLAX & PARTNERS  ·  1200 mm', W / 2, TOP * 0.52);
  ctx.restore();
  ctx.fillStyle = PALETTE.coral;
  ctx.fillRect(x0, TOP * 0.38, 34, 9);
  // hanging hole
  const hole = ctx.createRadialGradient(W - 46, TOP * 0.45, 1, W - 46, TOP * 0.45, 10);
  hole.addColorStop(0, '#1a120c');
  hole.addColorStop(0.75, '#3a2a1c');
  hole.addColorStop(1, 'rgba(60,40,25,0)');
  ctx.fillStyle = hole;
  ctx.beginPath();
  ctx.arc(W - 46, TOP * 0.45, 10, 0, TAU);
  ctx.fill();
  // darker sealed edges on the sides
  ctx.fillStyle = 'rgba(120,80,40,0.18)';
  ctx.fillRect(0, TOP * 2, W, SIDE * 2);
  const tex = propTexture(c);
  const top: Rect = [0, 0, 1, TOP / H];
  const bottom: Rect = [0, TOP / H, 1, TOP / H];
  const sideA: Rect = [0, (TOP * 2) / H, 1, SIDE / H];
  const sideB: Rect = [0, (TOP * 2 + SIDE) / H, 1, SIDE / H];
  const end: Rect = [0, (TOP * 2 + SIDE * 2) / H, 170 / W, SIDE / H];
  const geo = atlasBox(1.2, 0.06, 0.2, 0.006, [end, end, top, bottom, sideA, sideB], 2);
  g.add(shadowMesh(geo, texMat(tex, { roughness: 0.5 }), 'ruler'));
}

// ───────────────────────────── filing cabinet ─────────────────────────────
function buildCabinet(g: THREE.Group): void {
  const parts: THREE.BufferGeometry[] = [];
  const paint = '#9fb3ae';
  const front = '#afc2bd';
  // body (front face at z = 0.27)
  parts.push(tint(atlasBox(0.5, 1.0, 0.57, 0.014, sixOf([0, 0, 1, 1]), 2).translate(0, 0, -0.015), paint));
  // dark recess behind the drawer fronts ⇒ crisp shadow gaps
  parts.push(tint(new THREE.BoxGeometry(0.47, 0.975, 0.004).translate(0, 0, 0.2715), '#323a3c'));
  const ys = [0.325, 0, -0.325];
  for (const y of ys) {
    parts.push(tint(atlasBox(0.456, 0.3, 0.02, 0.006, sixOf([0, 0, 1, 1]), 1).translate(0, y, 0.279), front));
    // pull handle with two posts
    parts.push(tint(atlasBox(0.16, 0.022, 0.01, 0.004, sixOf([0, 0, 1, 1]), 1).translate(0, y - 0.045, 0.2945), '#e4e8eb'));
    for (const s of [-1, 1]) parts.push(tint(new THREE.BoxGeometry(0.012, 0.014, 0.008).translate(s * 0.068, y - 0.045, 0.2895), '#c8ced3'));
    // label holder frame
    parts.push(tint(new THREE.BoxGeometry(0.126, 0.052, 0.004).translate(0, y + 0.08, 0.291), '#d9dee1'));
  }
  // top lip and plinth for silhouette
  parts.push(tint(new THREE.BoxGeometry(0.5, 0.02, 0.008).translate(0, 0.49, 0.2735), '#8ea29d'));
  parts.push(tint(new THREE.BoxGeometry(0.5, 0.03, 0.006).translate(0, -0.485, 0.272), '#3a4244'));
  const body = merge(parts);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 });
  g.add(shadowMesh(body, mat, 'cabinet-body'));
  // drawer labels (localised)
  const names = [
    tx({ en: 'BACKLOG', ko: '백로그' }),
    tx({ en: 'ICEBOX', ko: '보류함' }),
    tx({ en: "WON'T FIX", ko: '수정 안 함' }),
  ];
  const LW = 256;
  const LH = 96;
  const c = makeCanvas(LW, LH * 3);
  const { ctx } = c;
  names.forEach((name, i) => {
    const y0 = i * LH;
    ctx.fillStyle = '#f6f2e6';
    ctx.fillRect(0, y0, LW, LH);
    ctx.strokeStyle = 'rgba(60,70,80,0.25)';
    ctx.lineWidth = 3;
    ctx.strokeRect(6, y0 + 6, LW - 12, LH - 12);
    ctx.fillStyle = '#26303b';
    const fit = fitText(ctx, name, LW * 0.84, LH * 0.62, (px) => `800 ${px}px ${FONT_SANS}`, { maxPx: 46, maxLines: 1 });
    drawLines(ctx, fit, LW / 2, y0 + LH / 2 + 2);
  });
  const tex = propTexture(c);
  const labels: THREE.BufferGeometry[] = ys.map((y, i) =>
    remapUV(new THREE.PlaneGeometry(0.112, 0.042), [0, i / 3, 1, 1 / 3]).translate(0, y + 0.08, 0.2933),
  );
  g.add(shadowMesh(merge(labels), texMat(tex, { roughness: 0.75 }), 'cabinet-labels'));
}

// ───────────────────────────── ring binder ─────────────────────────────
const BINDER_COLOURS = ['#2f6f9f', '#d9574a', '#2f9c8f', '#e2a62b', '#6a5a9c', '#3a4a5c'];

function buildBinder(g: THREE.Group, label: string): void {
  const S = 512;
  const AW = 136; // spine art column (0.08 × 0.3 m aspect)
  const c = makeCanvas(S, S);
  const { ctx } = c;
  const colour = BINDER_COLOURS[hashString(label) % BINDER_COLOURS.length];
  // cover + spine colour with subtle vinyl grain
  const grain = fbm(S, S, 64, 64, 2, 91, 0.5);
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, S, S);
  const img = ctx.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i++) {
    const n = (grain[i] - 0.5) * 16;
    img.data[i * 4] += n;
    img.data[i * 4 + 1] += n;
    img.data[i * 4 + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  // cover: clear-pocket edge highlight
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(AW + 20, S / 2 + 18, S - AW - 40, S / 2 - 36);
  // pages block (top half of right column): page edges as fine vertical lines
  const px0 = AW;
  ctx.fillStyle = '#f4f1ea';
  ctx.fillRect(px0, 0, S - AW, S / 2);
  const r = rng(hashString(label) + 5);
  for (let x = px0; x < S; x += 2) {
    ctx.fillStyle = `rgba(120,110,95,${0.08 + r() * 0.16})`;
    ctx.fillRect(x, 0, 1, S / 2);
  }
  // index tabs peeking out
  for (const [tx0, col] of [
    [0.3, PALETTE.coral],
    [0.55, PALETTE.teal],
    [0.78, PALETTE.mustard],
  ] as const) {
    ctx.fillStyle = col;
    ctx.fillRect(px0 + (S - AW) * tx0, 0, 6, S / 2);
  }
  // spine: label card + finger ring
  ctx.fillStyle = '#f7f4ec';
  roundRect(ctx, AW * 0.15, S * 0.07, AW * 0.7, S * 0.58, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.15)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.save();
  ctx.translate(AW * 0.5, S * 0.36);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#1f2833';
  const text = isLatin(label) ? label.toUpperCase() : label;
  const fit = fitText(ctx, text, S * 0.52, AW * 0.56, (px) => `800 ${px}px ${FONT_SANS}`, { maxPx: 56, maxLines: 2, lineHeight: 1.05 });
  drawLines(ctx, fit, 0, 0);
  ctx.restore();
  const ry = S * 0.82;
  const rr = AW * 0.24;
  const hole = ctx.createRadialGradient(AW / 2, ry - rr * 0.3, rr * 0.2, AW / 2, ry, rr);
  hole.addColorStop(0, '#0d0f12');
  hole.addColorStop(1, '#2a2f36');
  ctx.fillStyle = hole;
  ctx.beginPath();
  ctx.arc(AW / 2, ry, rr, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#d1d6db';
  ctx.lineWidth = 5;
  ctx.stroke();

  const tex = propTexture(c);
  const A: Rect = [0, 0, AW / S, 1];
  const B: Rect = [AW / S, 0, (S - AW) / S, 0.5];
  const Cv: Rect = [AW / S, 0.5, (S - AW) / S, 0.5];
  const parts = [
    atlasBox(0.006, 0.3, 0.24, 0, sixOf(Cv)).translate(0.037, 0, 0),
    atlasBox(0.006, 0.3, 0.24, 0, sixOf(Cv)).translate(-0.037, 0, 0),
    atlasBox(0.08, 0.3, 0.006, 0, [Cv, Cv, Cv, Cv, A, Cv]).translate(0, 0, 0.117),
    atlasBox(0.066, 0.288, 0.228, 0, sixOf(B)).translate(0, 0, -0.004),
  ];
  g.add(shadowMesh(merge(parts), texMat(tex, { roughness: 0.5 }), 'binder'));
}

// ───────────────────────────── story-point die ─────────────────────────────
function buildDie(g: THREE.Group): void {
  const C = 256;
  const c = makeCanvas(C * 3, C * 2);
  const { ctx } = c;
  // cells: [+X, -X, +Y] / [-Y, +Z, -Z]
  const faces: Array<{ n: string; col: string }> = [
    { n: '2', col: PALETTE.coral },
    { n: '5', col: PALETTE.navy },
    { n: '3', col: PALETTE.teal },
    { n: '13', col: PALETTE.coralDeep },
    { n: '1', col: PALETTE.teal },
    { n: '8', col: '#d49a1e' },
  ];
  faces.forEach((f, i) => {
    const x = (i % 3) * C;
    const y = Math.floor(i / 3) * C;
    ctx.fillStyle = '#f6f2e8';
    ctx.fillRect(x, y, C, C);
    ctx.strokeStyle = 'rgba(0,0,0,0.06)';
    ctx.lineWidth = 6;
    roundRect(ctx, x + C * 0.1, y + C * 0.1, C * 0.8, C * 0.8, C * 0.12);
    ctx.stroke();
    ctx.fillStyle = f.col;
    ctx.font = `900 ${f.n.length > 1 ? C * 0.46 : C * 0.56}px ${FONT_SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(f.n, x + C / 2, y + C * 0.47);
    ctx.font = `800 ${C * 0.08}px ${FONT_SANS}`;
    setLetterSpacing(ctx, C * 0.02);
    ctx.fillStyle = 'rgba(40,50,60,0.45)';
    ctx.fillText('SP', x + C / 2 + C * 0.01, y + C * 0.8);
    setLetterSpacing(ctx, 0);
  });
  const tex = propTexture(c);
  const cell = (i: number): Rect => [(i % 3) / 3, Math.floor(i / 3) / 2, 1 / 3, 1 / 2];
  const geo = atlasBox(0.16, 0.16, 0.16, 0.022, [cell(0), cell(1), cell(2), cell(3), cell(4), cell(5)], 3);
  g.add(shadowMesh(geo, texMat(tex, { roughness: 0.3 }), 'die'));
}

// ───────────────────────────── traffic cone ─────────────────────────────
function buildCone(g: THREE.Group): void {
  const yb = -0.172; // body bottom
  const yt = 0.198; // body top
  const rb = 0.1;
  const rt = 0.018;
  const rAt = (y: number): number => rb + ((y - yb) / (yt - yb)) * (rt - rb);
  const band = (y0: number, y1: number): THREE.BufferGeometry =>
    tint(new THREE.CylinderGeometry(rAt(y1) + 0.0014, rAt(y0) + 0.0014, y1 - y0, 32, 1, true).translate(0, (y0 + y1) / 2, 0), '#f6f6f2');
  const parts = [
    // 16-sided rubber base: flats at r ≈ 0.129, corners at 0.1315 — hugging the r = 0.13 collider
    tint(new THREE.CylinderGeometry(0.1255, 0.1315, 0.028, 16).rotateY(Math.PI / 16).translate(0, -0.186, 0), '#2a2d32'),
    tint(new THREE.CylinderGeometry(rt, rb, yt - yb, 32).translate(0, (yb + yt) / 2, 0), '#ff6a1c'),
    band(0.02, 0.095),
    band(-0.075, -0.035),
  ];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0 });
  g.add(shadowMesh(merge(parts), mat, 'cone'));
}
