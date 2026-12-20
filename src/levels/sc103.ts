/**
 * SC-103 — "Downsizing" (Shipping & Receiving, 2nd floor).
 *
 * Idea: the reverse of SC-101. A huge prop held close to you becomes small when you let go.
 *
 *   Records closet (spawn)  A 4-tonne filing cabinet ("Legacy Archive") plugs the only doorway.
 *                           It can't be pushed — but anything can be picked up. Look at your feet (or
 *                           a near wall) and let go: it becomes a normal / tiny cabinet. (It can't be
 *                           "thrown" through the doorway at full size — it doesn't fit through — so the
 *                           only way out is to set it down smaller somewhere in the narrow closet.)
 *   Shipping hall           Twist: a "Goldilocks" freight scale wants 110–180 kg — no more, no less.
 *                           The only thing to ship is an MVP that has scope-crept to 5.4 t. Held
 *                           over the scale it stays too heavy (it's still huge on screen), so:
 *                           shrink it against a wall (too light now, ~50 kg), pick it up again and
 *                           step back/forward while watching the HUD kg until it reads 110–180, then
 *                           drop it on the scale. Too heavy → too light → just right. The freight
 *                           door latches open → NEXT SPRINT.
 *
 * Cheese closed: nothing small enough to sum into the window ships with the level (every prop must
 * be resized); the window starts at 110 kg, the player's push limit, so a shrunken MVP can't simply be
 * shoved onto the scale; the scale ignores the player; the door is latched so the MVP can't be "borrowed";
 * nothing tall enough to strand a prop out of reach (all furniture tops ≤ 2.3 m); furniture collides
 * as single blocks so shelves can't be used as ladders.
 */
import type { LevelDef, MaterialName, SolidDef, SolveStep, Vec3 } from '../types';
import { box, doorFor, exitAt, plate, prop, room, wallSign, type RoomSpec } from './builders';

// ───────────────────────────── layout ─────────────────────────────

/** Records closet (spawn). Its north wall is the shipping hall's south wall. */
const A: RoomSpec = {
  x0: -2.2, z0: -4.6, x1: 2.2, z1: 1.6, height: 4.0,
  floor: 'carpetDark', omit: ['n'], wallBySide: { s: 'wallAccent' },
};

/** Shipping & Receiving hall. */
const B: RoomSpec = {
  x0: -8, z0: -16, x1: 8, z1: -4.8, height: 4.8,
  floor: 'tile', wallBySide: { w: 'wallAccent' },
  doors: [
    { side: 's', at: 0, width: 1.2, height: 2.3 },        // from the closet (plugged by the archive)
    { side: 'e', at: -10.4, width: 1.8, height: 2.8 },    // freight door → elevator alcove
  ],
  windows: [
    { side: 'n', at: -4.6, width: 3.2, height: 1.5, sill: 2.7 },
    { side: 'n', at: 0.6, width: 3.2, height: 1.5, sill: 2.7 },
    { side: 'n', at: 5.4, width: 3.2, height: 1.5, sill: 2.7 },
  ],
};

/** Freight elevator alcove behind the latched door. */
const E: RoomSpec = {
  x0: 8.2, z0: -11.6, x1: 10.6, z1: -9.2, height: 3.6,
  floor: 'carpetDark', omit: ['w'], wall: 'wallAccent',
};

const PLATE_POS: Vec3 = [5.4, 0, -13.4];

// ───────────────────────────── set dressing helpers ─────────────────────────────

const deco = (pos: Vec3, size: Vec3, m: MaterialName): SolidDef => box(pos, size, m, { collide: false });
/** Invisible collision block (furniture collides as one simple box: no ladders, no snags). */
const block = (x0: number, z0: number, x1: number, z1: number, h: number, y0 = 0): SolidDef =>
  box([(x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2], [x1 - x0, h, z1 - z0], 'metal', { visible: false });

/** Tiny deterministic PRNG for box sizes. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Steel shelving unit with cardboard boxes. Footprint [x0,x1]×[z0,z1], shelves at `levels`.
 * Boxes are laid along the longer side.
 */
function shelving(x0: number, z0: number, x1: number, z1: number, levels: number[], seed: number): SolidDef[] {
  const out: SolidDef[] = [];
  const top = levels[levels.length - 1];
  const p = 0.05;
  for (const [x, z] of [[x0 + p / 2, z0 + p / 2], [x1 - p / 2, z0 + p / 2], [x0 + p / 2, z1 - p / 2], [x1 - p / 2, z1 - p / 2]]) {
    out.push(deco([x, (top + 0.04) / 2, z], [p, top + 0.04, p], 'metal'));
  }
  const alongX = x1 - x0 >= z1 - z0;
  const len = alongX ? x1 - x0 : z1 - z0;
  const dep = alongX ? z1 - z0 : x1 - x0;
  const r = rng(seed);
  for (let li = 0; li < levels.length; li++) {
    const y = levels[li];
    out.push(deco([(x0 + x1) / 2, y - 0.015, (z0 + z1) / 2], [x1 - x0, 0.03, z1 - z0], 'wood'));
    if (li === levels.length - 1) break;
    const gap = levels[li + 1] - y;
    let s = 0.12;
    while (s < len - 0.3) {
      const w = 0.28 + r() * 0.34;
      if (s + w > len - 0.08) break;
      const h = Math.min(gap - 0.08, 0.2 + r() * 0.32);
      const d = Math.min(dep - 0.08, 0.3 + r() * 0.2);
      const c = s + w / 2;
      const pos: Vec3 = alongX ? [x0 + c, y + h / 2, (z0 + z1) / 2] : [(x0 + x1) / 2, y + h / 2, z0 + c];
      const size: Vec3 = alongX ? [w, h, d] : [d, h, w];
      out.push(deco(pos, size, r() < 0.82 ? 'cardboard' : 'wallAccent'));
      s += w + 0.05 + r() * 0.2;
    }
  }
  out.push(block(x0, z0, x1, z1, top + 0.04));
  return out;
}

/** A potted office plant (pot + two foliage blocks; all solid so nothing can hide inside it). */
function plant(x: number, z: number, h = 1.3): SolidDef[] {
  return [
    box([x, 0.22, z], [0.42, 0.44, 0.42], 'trim'),
    box([x, 0.44 + h * 0.3, z], [0.62, h * 0.6, 0.62], 'grass'),
    box([x + 0.05, 0.44 + h * 0.75, z - 0.04], [0.42, h * 0.4, 0.42], 'grass'),
  ];
}

/** Desk with a monitor facing `face` (+1: monitor faces +Z, −1: faces −Z). */
function desk(x0: number, z0: number, x1: number, z1: number, face: 1 | -1): SolidDef[] {
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const back = face === 1 ? z0 + 0.18 : z1 - 0.18;
  return [
    deco([cx, 0.74, cz], [x1 - x0, 0.04, z1 - z0], 'wood'),
    deco([x0 + 0.03, 0.36, cz], [0.04, 0.72, z1 - z0 - 0.06], 'wood'),
    deco([x1 - 0.03, 0.36, cz], [0.04, 0.72, z1 - z0 - 0.06], 'wood'),
    deco([cx, 0.45, back], [x1 - x0 - 0.1, 0.5, 0.03], 'wood'),
    deco([cx, 0.98, back], [0.62, 0.38, 0.04], 'trim'),
    deco([cx, 0.98, back + face * 0.025], [0.56, 0.32, 0.01], 'lightPanel'),
    deco([cx, 0.8, back], [0.06, 0.12, 0.06], 'metal'),
    deco([cx, 0.765, cz + face * 0.12], [0.42, 0.012, 0.14], 'trim'),
    block(x0, z0, x1, z1, 0.76),
  ];
}

/** Wooden mail pigeonholes (free-standing, cells open toward +Z). */
function pigeonholes(x0: number, x1: number, zBack: number, depth: number, h: number): SolidDef[] {
  const out: SolidDef[] = [];
  const zf = zBack + depth;
  const cz = zBack + depth / 2;
  out.push(deco([(x0 + x1) / 2, h / 2, zBack + 0.015], [x1 - x0, h, 0.03], 'wood'));
  out.push(deco([(x0 + x1) / 2, 0.45, cz], [x1 - x0, 0.9, depth], 'wood')); // counter base
  out.push(deco([(x0 + x1) / 2, 0.92, cz + 0.04], [x1 - x0 + 0.06, 0.04, depth + 0.1], 'wood'));
  const cols = 8;
  const rows = 4;
  const y0 = 1.0;
  const cw = (x1 - x0) / cols;
  const ch = (h - y0) / rows;
  for (let i = 0; i <= cols; i++) out.push(deco([x0 + i * cw, y0 + (h - y0) / 2, cz], [0.025, h - y0, depth], 'wood'));
  for (let j = 0; j <= rows; j++) out.push(deco([(x0 + x1) / 2, y0 + j * ch, cz], [x1 - x0, 0.025, depth], 'wood'));
  const r = rng(77);
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      if (r() < 0.55) continue;
      const m: MaterialName = r() < 0.6 ? 'whiteboard' : r() < 0.5 ? 'cardboard' : 'wallAccent';
      const hh = 0.06 + r() * 0.12;
      out.push(deco([x0 + (i + 0.5) * cw, y0 + j * ch + 0.012 + hh / 2, zf - depth * 0.45], [cw * 0.7, hh, depth * 0.7], m));
    }
  }
  out.push(block(x0, zBack, x1, zf, h));
  return out;
}

/** A wooden pallet with a few parcels on it. */
function pallet(x: number, z: number, seed: number): SolidDef[] {
  const out: SolidDef[] = [];
  for (const dz of [-0.5, 0, 0.5]) out.push(deco([x, 0.05, z + dz], [1.2, 0.1, 0.1], 'wood'));
  for (const dx of [-0.5, -0.17, 0.17, 0.5]) out.push(deco([x + dx, 0.125, z], [0.12, 0.03, 1.2], 'wood'));
  const r = rng(seed);
  let y = 0.14;
  for (let i = 0; i < 2; i++) {
    const h = 0.35 + r() * 0.2;
    out.push(deco([x + (r() - 0.5) * 0.1, y + h / 2, z + (r() - 0.5) * 0.1], [1.0 - i * 0.2, h, 0.95 - i * 0.25], 'cardboard'));
    y += h;
  }
  out.push(block(x - 0.6, z - 0.6, x + 0.6, z + 0.6, y));
  return out;
}

// ───────────────────────────── props ─────────────────────────────

/** 4.2 t of legacy paperwork, wedged against the closet's only doorway. */
const archive = prop('archive', 'cabinet', 0, A.z0 + 0.3 * 3.6 + 0.02, { scale: 3.6 });
/** The MVP, after "a little" scope creep: 3 m cube, 5.4 t. Must ship at 110–180 kg (×2.73–3.22). */
const mvp = prop('mvp', 'mvp', -4.6, -11.9, { scale: 10, rotY: 12 });

// ───────────────────────────── level ─────────────────────────────

const solids: SolidDef[] = [
  ...room(A),
  ...room(B),
  ...room(E),

  // Sky behind the north windows.
  ...[-4.6, 0.6, 5.4].map((x) => deco([x, 3.45, B.z0 - 0.75], [3.8, 2.2, 0.1], 'skyWindow')),
  // Pilasters between the windows.
  box([-2.0, 2.4, B.z0 + 0.15], [0.5, 4.8, 0.3], 'wall'),
  box([3.0, 2.4, B.z0 + 0.15], [0.5, 4.8, 0.3], 'wall'),

  // ── Closet dressing: shelving along the west wall, boxes and a mop bucket along the east wall.
  ...shelving(-2.2, -3.1, -1.75, -0.6, [0.12, 0.75, 1.4, 2.05], 11),
  box([1.75, 0.3, -1.2], [0.7, 0.6, 0.6], 'cardboard'),
  box([1.8, 0.85, -1.25], [0.55, 0.5, 0.5], 'cardboard'),
  box([1.7, 0.25, -0.45], [0.6, 0.5, 0.5], 'cardboard'),
  box([1.85, 0.18, -2.3], [0.4, 0.36, 0.4], 'hazard'),
  deco([1.85, 0.75, -2.3], [0.03, 0.9, 0.03], 'wood'),

  // ── Shipping hall dressing.
  // Mail pigeonholes facing the closet doorway (screens the hall: the reveal is around the corner).
  ...pigeonholes(-2.4, 2.4, -8.6, 0.45, 2.3),
  // Shelving along the north wall (west half).
  ...shelving(-7.6, -16, -5.3, -15.4, [0.12, 0.8, 1.5, 2.2], 3),
  ...shelving(-4.2, -16, -2.5, -15.4, [0.12, 0.8, 1.5, 2.2], 5),
  // Pallets of parcels (south-west).
  ...pallet(-6.6, -6.2, 21),
  ...pallet(-4.9, -6.0, 22),
  // Shipping desk (south-east) + vending machine.
  ...desk(5.4, -6.4, 7.6, -5.6, -1),
  box([7.575, 0.95, -7.55], [0.85, 1.9, 0.9], 'wallAccent'),
  deco([7.14, 1.15, -7.55], [0.02, 1.2, 0.7], 'lightPanel'),
  deco([7.13, 0.3, -7.55], [0.04, 0.18, 0.6], 'trim'),
  // Whiteboard (south wall) behind the KPI memo. Its face must stay BEHIND the memo (wallSign hangs
  // signs 2 cm off the wall); a 5 cm board used to swallow the memo completely.
  deco([2.9, 1.75, B.z1 - 0.006], [2.0, 1.25, 0.012], 'whiteboard'),
  // Pallet jack parked by the scale.
  deco([2.6, 0.08, -15.0], [0.55, 0.06, 1.1], 'metal'),
  deco([2.6, 0.35, -14.35], [0.5, 0.5, 0.25], 'hazard'),
  deco([2.6, 0.9, -14.2], [0.05, 0.9, 0.05], 'metal'),
  deco([2.6, 1.32, -14.15], [0.4, 0.05, 0.05], 'trim'),
  block(2.3, -15.55, 2.9, -14.2, 0.6),
  // Roller conveyor feeding the freight scale (east wall, north of the door).
  deco([7.55, 0.8, -14.0], [0.8, 0.06, 3.6], 'metal'),
  ...[-15.6, -14.6, -13.6, -12.6].map((z) => deco([7.55, 0.4, z], [0.7, 0.8, 0.06], 'metal')),
  ...Array.from({ length: 12 }, (_, i) => deco([7.55, 0.85, -15.6 + i * 0.3], [0.72, 0.05, 0.08], 'trim')),
  block(7.15, -16, 8.0, -12.2, 0.88),
  box([7.4, 1.05, -14.9], [0.55, 0.45, 0.5], 'cardboard'),
  // The scale's readout console (drawn by the plate element on its spawn-facing side, i.e. south,
  // 1.52 m from the centre) has no collider of its own: block it so the player can't stand inside it
  // and a prop can't be put down through it.
  block(PLATE_POS[0] - 0.33, PLATE_POS[2] + 1.52 - 0.13, PLATE_POS[0] + 0.33, PLATE_POS[2] + 1.52 + 0.13, 0.46),
  // Freight-scale floor markings (hazard frame around the plate).
  deco([PLATE_POS[0], 0.004, PLATE_POS[2] - 1.45], [3.0, 0.008, 0.12], 'hazard'),
  deco([PLATE_POS[0] - 1.45, 0.004, PLATE_POS[2]], [0.12, 0.008, 3.0], 'hazard'),
  deco([PLATE_POS[0] + 1.45, 0.004, PLATE_POS[2]], [0.12, 0.008, 3.0], 'hazard'),
  // Plants.
  ...plant(-7.5, -5.3),
  ...plant(7.5, -8.6, 1.1),
  ...plant(-0.9, -15.5, 1.0),
  // Elevator alcove: hazard sill at the freight door.
  deco([8.1, 0.004, -10.4], [0.5, 0.008, 1.8], 'hazard'),
];

export const level: LevelDef = {
  id: 'sc-103',
  order: 3,
  ticket: 'SC-103',
  title: { en: 'Downsizing', ko: '다운사이징' },
  objective: {
    en: 'Unblock the door, then ship the MVP at exactly the right weight: 110–180 kg.',
    ko: '문을 막은 캐비닛을 치우고, MVP를 딱 맞는 무게(110–180kg)로 출고하세요.',
  },
  spawn: { pos: [0, 0, 0.9], yaw: 0, pitch: 8 },
  killY: -10,
  lighting: 'office',
  parSeconds: 60,
  solids,
  props: [archive, mvp],
  elements: [
    // 110–180 kg as READ: the readout and the HUD round to whole kg, so the bounds sit on the rounding
    // edges (109.5 shows "110", 180.49 shows "180") — the light is green exactly when the number is.
    plate('scale', 'freight', PLATE_POS[0], PLATE_POS[2], 109.5, { maxMass: 180.49, size: [2.4, 2.4] }),
    doorFor(B, B.doors![1], { id: 'freightDoor', requires: ['freight'], latch: true }),
    exitAt(9.4, -10.4, 'w'),

    // ── Closet signage.
    wallSign(A, 'w', -3.8, 2.75, [1.4, 0.42], { en: '→ SHIPPING & RECEIVING', ko: '→ 물류 · 발송실' }, 'arrow'),
    wallSign(A, 'e', -3.8, 2.75, [1.4, 0.42], { en: '← SHIPPING & RECEIVING', ko: '← 물류 · 발송실' }, 'arrow'),
    wallSign(A, 'e', -2.6, 1.75, [1.5, 1.05], {
      en: 'FROM: Facilities\nThe Legacy Archive (4.2 t)\nis blocking the door. Again.\nToo heavy to push.\nNot too heavy to pick up.',
      ko: '발신: 시설관리팀\n레거시 아카이브(4.2톤)가\n또 문을 막았습니다.\n밀기엔 너무 무겁습니다.\n들기엔 전혀 안 무겁습니다.',
    }, 'memo'),
    wallSign(A, 's', 0, 1.85, [1.5, 1.0], {
      en: 'Up close, everything is small.\nThat is not a metaphor.',
      ko: '가까이 두면 뭐든 작아집니다.\n비유가 아닙니다.',
    }, 'poster'),
    { type: 'hint', pos: [0, 1, -1.6], size: [4.4, 2, 2.2],
      text: { en: 'Grab the cabinet, look down at your feet (or a nearby wall), then let go.', ko: '캐비닛을 집고 발밑(또는 가까운 벽)을 본 다음 놓아 보세요.' } },

    // ── Shipping hall signage.
    { type: 'sign', pos: [0, 2.0, -8.6 + 0.47], rotY: 0, size: [1.5, 0.8], style: 'memo',
      text: { en: 'RE: The MVP\nIt experienced some scope creep.\nShip it at a Minimum Viable weight.', ko: 'RE: MVP 건\n범위가 조금 늘어났습니다.\n최소 기능 무게로 출고 바랍니다.' } },
    wallSign(B, 'n', PLATE_POS[0], 1.75, [1.8, 1.2], {
      en: 'FREIGHT LIFT\nLoad: 110–180 kg\nUnder 110: not worth the trip\nOver 180: not minimal',
      ko: '화물 승강기\n적재 허용: 110–180kg\n110 미만: 운행 가치 없음\n180 초과: 최소가 아님',
    }, 'memo'),
    wallSign(B, 'w', -9.6, 1.8, [1.6, 1.2], {
      en: 'RIGHTSIZING GUIDE\nToo heavy? Hold it closer.\nToo light? Step back.\nThe kg readout never lies.\n(It rounds.)',
      ko: '적정 규모화 지침\n너무 무거우면? 더 가까이.\n너무 가벼우면? 한 걸음 뒤로.\nkg 표시는 거짓말 안 합니다.\n(반올림은 합니다.)',
    }, 'memo'),
    wallSign(B, 'w', -13.6, 2.0, [1.3, 0.9], {
      // Posters print line 1 as the big title and the rest small: keep the whole claim in line 1.
      en: 'Rightsizing is not downsizing.\n(It is.)',
      ko: '적정화는 감축이 아닙니다.\n(감축 맞습니다.)',
    }, 'poster'),
    wallSign(B, 's', 5.6, 2.2, [1.6, 0.55], { en: 'SC-103\nDownsizing', ko: 'SC-103\n다운사이징' }, 'ticket'),
    wallSign(B, 'e', -12.5, 2.2, [1.3, 0.4], { en: '→ FREIGHT ELEVATOR', ko: '→ 화물 엘리베이터' }, 'arrow'),
    wallSign(B, 's', 2.9, 1.75, [1.5, 1.0], {
      en: 'Q3 SHIPPING KPIs\nParcels shipped: 3\nParcels enlarged: 41\nMugs, CEO\'s: 1 (sorry)',
      ko: '3분기 발송 KPI\n발송한 소포: 3\n확대된 소포: 41\nCEO 머그컵: 1 (죄송)',
    }, 'memo'),
    { type: 'hint', pos: [4.6, 1, -11.2], size: [6.4, 2, 3.6],
      text: { en: 'Hold the item and watch its kg: closer makes it lighter, farther makes it heavier.', ko: '물건을 든 채 kg을 보세요. 가까울수록 가벼워지고, 멀수록 무거워져요.' } },

    // ── Lights (≤ 6).
    { type: 'light', pos: [0, 3.6, -2.2], color: '#ffe2b8', intensity: 7, distance: 8 },
    { type: 'light', pos: [-4.5, 4.2, -11.2], color: '#e6f0ff', intensity: 9, distance: 12 },
    { type: 'light', pos: [5.4, 4.2, -12.6], color: '#ffe6c4', intensity: 10, distance: 11 },
    { type: 'light', pos: [0.5, 4.2, -6.6], color: '#fff3e0', intensity: 6, distance: 10 },
  ],
};

export const solution: SolveStep[] = [
  { op: 'shot', name: '01-closet-arrival' },
  { op: 'expect', signal: 'freight', value: false },
  // ── Beat 1: the 4.2 t archive plugs the doorway. Grab it, look at your feet, let go.
  { op: 'walkTo', to: [0, -1.2], tol: 0.1 },
  { op: 'lookAt', target: [0, 1.6, -3.4] },
  { op: 'grab', expect: 'archive' },
  { op: 'expect', heldScaleMin: 2.5 },
  { op: 'shot', name: '02-archive-held' },
  { op: 'look', yaw: -60, pitch: -62 },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMax: 1.7 },
  { op: 'shot', name: '03-archive-at-feet' },
  { op: 'drop' },
  { op: 'wait', steps: 40 },
  { op: 'look', yaw: 0, pitch: 0 },
  { op: 'shot', name: '04-doorway-clear' },
  { op: 'walkTo', to: [0, -3.6] },
  { op: 'walkTo', to: [0, -5.4] },
  { op: 'walkTo', to: [-3.0, -7.0] },
  { op: 'look', yaw: 30, pitch: -5 },
  { op: 'shot', name: '05-shipping-hall' },
  // ── Beat 2: the 5.4 t MVP. Too heavy: grab it and shrink it against the west wall…
  { op: 'walkTo', to: [-4.6, -9.2], tol: 0.1 },
  { op: 'lookAt', target: [-4.6, 1.5, -11.9] },
  { op: 'grab', expect: 'mvp' },
  { op: 'expect', heldScaleMin: 8 },
  { op: 'shot', name: '06-mvp-held-near' },
  { op: 'walkTo', to: [-7.2, -9.2], tol: 0.1 },
  { op: 'look', yaw: 90, pitch: -25 },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMax: 2.5 },
  { op: 'shot', name: '07-mvp-shrunk-at-wall' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  // …pick it up again and put it on the scale from close up: too light (~40 kg) — the scale refuses.
  { op: 'walkTo', to: [-6.2, -9.2], tol: 0.08 },
  { op: 'lookAt', target: [-7.62, 0.31, -9.2] },
  { op: 'grab', expect: 'mvp' },
  // (Stand just south of the scale's readout console — it's solid now.)
  { op: 'walkTo', to: [5.4, -11.3], tol: 0.08 },
  { op: 'lookAt', target: [5.4, 0.06, -13.4] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMax: 2.6 },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'freight', value: false },
  { op: 'walkTo', to: [3.9, -11.2], tol: 0.1 },
  { op: 'lookAt', target: [5.4, 0.3, -12.5] },
  { op: 'shot', name: '08-too-light' },
  // Just right: pick it up again, step back while watching the HUD kg until it reads 110–180, drop.
  { op: 'walkTo', to: [5.4, -11.3], tol: 0.08 },
  { op: 'lookAt', target: [5.384, 0.393, -12.912] },
  { op: 'grab', expect: 'mvp' },
  { op: 'walkTo', to: [5.4, -10.8], tol: 0.08 },
  { op: 'lookAt', target: [5.4, 0.1, -14.4] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 2.85, heldScaleMax: 3.15 },
  { op: 'shot', name: '09-mvp-lined-up-far' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'freight', value: true },
  { op: 'look', yaw: 15, pitch: -14 },
  { op: 'shot', name: '10-shipped' },
  { op: 'walkTo', to: [7.0, -10.4] },
  { op: 'look', yaw: -90, pitch: 0 },
  { op: 'shot', name: '11-next-sprint' },
  { op: 'walkTo', to: [9.4, -10.4] },
];
