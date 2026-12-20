/**
 * SC-109 — "Stakeholder Alignment". Precision & resource planning.
 *
 * The quarterly alignment summit in the 9th-floor boardroom. Three stakeholders, three plates with
 * different mass windows, three deliverables of different densities — and every stakeholder has a
 * space that caps how big a deliverable can get there:
 *
 *   FINANCE  a wall safe with 1.3 m of clearance, wants 450–1100 kg. Filling the safe, a cube weighs
 *            box 150·h³ ≤ 315 kg ✗, cabinet 90·h³ ≤ 189 kg ✗, story-point die 500·h³ ≤ 1050 kg ✓
 *            ⇒ only the dense die can make Finance happy.
 *   SALES    a stage-floored bay under a literal glass ceiling (3.0 m of clearance), wants
 *            2700–4500 kg ("THINK BIG"). Filling the bay: box ≤ 3870 kg ✓, cabinet ≤ 2320 kg ✗,
 *            die ≈ 12 900 kg (far too much — it would have to be shrunk, and then Finance has nothing).
 *   LEGAL    an in-tray on a counter, wants 4–12 kg ("keep it small") — the leftover, shrunk.
 *
 * With exactly three deliverables the assignment is forced: die → Finance, box → Sales, and the big
 * filing cabinet must be shrunk to pocket size for Legal (grab it from a couple of metres away, or
 * shrink it against a wall first). The HUD mass readout + plate readouts make every step legible;
 * the spec-sheet memo gives the densities per metre of height. The exit door needs all three plates
 * green at the same time (latching).
 *
 * Cheese closed by geometry: the safe mouth is 1.3 m tall (the player can't get in, nothing can be
 * bigger in there); nothing can get above the glass ceiling (sealed); the table and the counter are
 * solid blocks (nothing gets lost underneath); plates are far apart, so one prop never counts twice;
 * the player never counts on a plate. The room is closed, so no prop can be lost. The Sales plate
 * sits on a 0.35 m stage (it used to keep players off the pad while pads could pin them — fixed in
 * the engine; walking on it is fine now). Plates count only props at rest with their centre over the
 * pad: a deliverable sitting half in the safe mouth / on the counter's rim reads 0 kg on the readout.
 */
import type { DecorDef, DecorKind, LevelDef, SolidDef, SolveStep, Txt, Vec3 } from '../types';
import { againstWall, box, boxFromTo, decor, doorFor, exitAt, onTop, plate, prop, room, wallDecor, wallSign, type RoomSpec } from './builders';

// ───────────────────────────── spaces ─────────────────────────────
const H = 4.0;

/** The boardroom. */
const R: RoomSpec = {
  x0: -7, z0: -12, x1: 7, z1: 0, height: H,
  floor: 'carpet',
  wallBySide: { w: 'wallAccent' },
  lights: 3.6,
  doors: [
    { side: 'n', at: 0, width: 5.2, height: 3.35 }, // Sales bay mouth
    { side: 'e', at: -2.5, width: 1.4, height: 2.4 }, // exit
  ],
  windows: [
    { side: 'w', at: -6, width: 2.4, height: 1.3, sill: 0.7, glass: false }, // the Finance safe
    { side: 's', at: -4.2, width: 3.0, height: 2.0, sill: 0.9 },
    { side: 's', at: 4.2, width: 3.0, height: 2.0, sill: 0.9 },
  ],
};
const EXIT_DOOR = R.doors![1];

/** Sales bay behind the north wall, under a glass ceiling, with a skylight above it. */
const BAY: RoomSpec = {
  x0: -2.6, z0: -17.2, x1: 2.6, z1: -12.2, height: H, omit: ['s'],
  floor: 'carpetDark', ceiling: 'skyWindow', lights: false,
  wallBySide: { n: 'wallAccent' },
  windows: [{ side: 'n', at: 0, width: 4.0, height: 2.3, sill: 0.4 }],
};
/** The bay floor is a 0.35 m stage (above step height; the glass ceiling is measured from it). */
const STAGE = 0.35;
/** 3.0 m of clearance above the stage. */
const GLASS_CEIL = STAGE + 3.0;

/** Exit lobby east of the boardroom. */
const LOBBY: RoomSpec = {
  x0: 7.2, z0: -4.8, x1: 11.6, z1: -0.2, height: 3.4, omit: ['w'],
  floor: 'tile', wallBySide: { e: 'wallAccent' }, lights: 2.4,
};

/** Finance safe interior; the wall opening is exactly its 2.4 × 1.3 m mouth. */
const SAFE = { x0: -9.2, x1: -7.2, y0: 0.7, y1: 2.0, z0: -7.2, z1: -4.8 };

// ───────────────────────────── props ─────────────────────────────
const TABLE_TOP = 0.75;
const die = prop('die', 'die', -0.9, -6.0, { y: TABLE_TOP, rotY: 20 });
const crate = prop('crate', 'crate', 0.9, -6.0, { y: TABLE_TOP, rotY: -8, label: { en: 'Q4 ROADMAP', ko: '4분기 로드맵' } });
const cabinet = prop('cabinet', 'cabinet', -5.7, -10.9, { rotY: 0 });

// ───────────────────────────── set dressing ─────────────────────────────
// Furniture keeps its original box colliders (hidden) and is drawn by detailed decor models fitted to
// the same boxes. Everything else in DECOR is visual only (nothing collides): floor-standing extras
// stand against walls, off every route the solution takes; the safe, the Sales bay (the box fills
// it), the three plates and their readouts and the props on the table stay clear.
const DECOR: DecorDef[] = [];

/**
 * Keep a furniture cluster's boxes as (hidden) colliders and draw ONE decor model fitted to their
 * bounding box instead. Decor sizes are given before rotY, so ±90° swaps the x/z extents. `pad`
 * widens the drawn footprint (x and z) for models that read better a little bigger than the collider.
 */
function furnish(boxes: SolidDef[], kind: DecorKind, rotY = 0, opts: { variant?: number; color?: string; label?: Txt; pad?: number } = {}): SolidDef[] {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], b.pos[i] - b.size[i] / 2);
      max[i] = Math.max(max[i], b.pos[i] + b.size[i] / 2);
    }
  }
  const pad = opts.pad ?? 0;
  const sx = max[0] - min[0] + pad, sy = max[1] - min[1], sz = max[2] - min[2] + pad;
  const turned = Math.abs((Math.abs(rotY) % 180) - 90) < 1e-6;
  DECOR.push(decor(kind, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], {
    size: turned ? [sz, sy, sx] : [sx, sy, sz], rotY, variant: opts.variant, color: opts.color, label: opts.label, onFloor: false,
  }));
  return boxes.map((b) => ({ ...b, visible: false }));
}

/** Boardroom chair (seat + back boxes, still colliding) drawn as an executive chair facing the table. */
function chair(x: number, z: number, facing: 'n' | 's', twist = 0): SolidDef[] {
  const back = facing === 'n' ? 0.26 : -0.26;
  return furnish([
    box([x, 0.23, z], [0.5, 0.46, 0.5], 'wallAccent'),
    box([x, 0.76, z + back], [0.5, 0.6, 0.06], 'trim'),
  ], 'officeChair', (facing === 'n' ? 180 : 0) + twist, { variant: 0, pad: 0.12 });
}

/** Potted plant (pot + foliage boxes, still colliding). */
function plant(x: number, z: number, h: number, kind: DecorKind, variant: number): SolidDef[] {
  return furnish([
    box([x, 0.22, z], [0.5, 0.44, 0.5], 'concrete'),
    box([x, 0.44 + h / 2, z], [0.62, h, 0.62], 'grass'),
  ], kind, 0, { variant, pad: 0.18 });
}

const solids: SolidDef[] = [
  ...room(R),
  ...room(BAY),
  ...room(LOBBY),

  // ── Finance safe, built into the west wall (metal interior)
  boxFromTo([SAFE.x0 - 0.2, 0, SAFE.z0 - 0.2], [SAFE.x1, SAFE.y0, SAFE.z1 + 0.2], 'metal'),             // floor block
  boxFromTo([SAFE.x0 - 0.2, SAFE.y1, SAFE.z0 - 0.2], [SAFE.x1, SAFE.y1 + 0.25, SAFE.z1 + 0.2], 'metal'), // ceiling
  boxFromTo([SAFE.x0 - 0.2, SAFE.y0, SAFE.z0 - 0.2], [SAFE.x0, SAFE.y1, SAFE.z1 + 0.2], 'metal'),      // back
  boxFromTo([SAFE.x0, SAFE.y0, SAFE.z0 - 0.2], [SAFE.x1, SAFE.y1, SAFE.z0], 'metal'),                  // side
  boxFromTo([SAFE.x0, SAFE.y0, SAFE.z1], [SAFE.x1, SAFE.y1, SAFE.z1 + 0.2], 'metal'),                  // side
  // heavy frame around the mouth + the vault door swung open against the wall (decor)
  box([-6.97, SAFE.y1 + 0.09, -6.0], [0.06, 0.18, 2.76], 'metal', { collide: false }),
  box([-6.97, SAFE.y0 - 0.09, -6.0], [0.06, 0.18, 2.76], 'metal', { collide: false }),
  box([-6.97, 1.35, -7.29], [0.06, 1.48, 0.18], 'metal', { collide: false }),
  box([-6.97, 1.35, -4.71], [0.06, 1.48, 0.18], 'metal', { collide: false }),
  box([-6.9, 1.35, -7.95], [0.08, 1.4, 1.1], 'metal', { collide: false }),
  box([-6.85, 1.35, -7.95], [0.02, 0.44, 0.44], 'trim', { collide: false }),

  // ── Sales bay: the stage (with an apron for the plate's readout), the glass ceiling, its
  //    mullions, and the city behind the back window
  boxFromTo([-2.6, 0, -17.2], [2.6, STAGE, -11.6], 'wood'),
  boxFromTo([-2.6, GLASS_CEIL, -17.2], [2.6, GLASS_CEIL + 0.04, -12.2], 'glass'),
  box([0, GLASS_CEIL + 0.07, -14.7], [5.2, 0.06, 0.08], 'metal', { collide: false }),
  box([0, GLASS_CEIL + 0.07, -14.7], [0.08, 0.06, 5.0], 'metal', { collide: false }),
  boxFromTo([-2.6, 0.3, -17.9], [2.6, 2.9, -17.75], 'skyWindow', { collide: false }),

  // ── Boardroom: city view outside the south windows
  boxFromTo([-6, 0.8, 0.6], [-2.4, 3.0, 0.75], 'skyWindow', { collide: false }),
  boxFromTo([2.4, 0.8, 0.6], [6, 3.0, 0.75], 'skyWindow', { collide: false }),

  // ── Conference table: solid plinth (nothing can get lost underneath) + top, drawn as a walnut
  //    boardroom table; four executive chairs
  ...furnish([
    boxFromTo([-2.7, 0, -6.6], [2.7, 0.69, -5.4], 'metal'),
    boxFromTo([-3.0, 0.69, -6.9], [3.0, TABLE_TOP, -5.1], 'wood'),
  ], 'meetingTable', 0, { variant: 1 }),
  ...chair(-2.3, -4.5, 'n', 8),
  ...chair(2.3, -4.5, 'n', -12),
  ...chair(-2.3, -7.5, 's', -6),
  ...chair(2.3, -7.5, 's', 14),

  // ── Legal: counter (navy cabinets, stone top) with the in-tray plate on top
  ...furnish([
    boxFromTo([4.5, 0, -8.3], [6.5, 0.94, -6.1], 'trim'),
    boxFromTo([4.4, 0.94, -8.4], [6.6, 1.0, -6.0], 'wood'),
  ], 'counter', -90, { variant: 2 }),

  // ── Credenza (refreshments) + wall screen along the east wall (north part)
  ...furnish([boxFromTo([6.45, 0, -11.6], [7.0, 0.8, -9.0], 'wood')], 'counter', -90, { variant: 0, color: '#4a3b31' }),
  ...furnish([box([6.96, 2.0, -10.3], [0.06, 1.1, 1.9], 'trim')], 'tvScreen', -90, { variant: 0 }),

  // ── Whiteboard on the south wall between the windows (decor)
  box([0, 1.6, -0.04], [2.2, 1.1, 0.06], 'whiteboard', { collide: false }),

  // ── Water cooler by the exit, plants
  ...furnish([
    box([6.6, 0.5, -0.5], [0.4, 1.0, 0.4], 'metal'),
    box([6.6, 1.2, -0.5], [0.3, 0.4, 0.3], 'glass'),
  ], 'waterCooler', -90),
  ...plant(-6.5, -0.6, 1.3, 'tallPlant', 0),
  ...plant(6.55, -5.0, 1.0, 'plant', 0),
  ...plant(-6.5, -11.5, 1.6, 'tallPlant', 2),

  // ── Exit lobby: a bench
  ...furnish([boxFromTo([8.0, 0, -4.7], [9.4, 0.45, -4.25], 'wood')], 'bench', 0, { variant: 1 }),
];

/** Table / counter tops (world-aligned boxes) for `onTop`. */
const TABLE = { pos: [0, TABLE_TOP / 2, -6.0] as Vec3, size: [6.0, TABLE_TOP, 1.8] as Vec3 };
const LEGAL_TOP = { pos: [5.5, 0.5, -7.2] as Vec3, size: [2.2, 1.0, 2.4] as Vec3 };
const CREDENZA = { pos: [6.725, 0.4, -10.3] as Vec3, size: [0.55, 0.8, 2.6] as Vec3 };

DECOR.push(
  // ── Boardroom: rug under the table, pendants over it (between the ceiling panels), a laptop at
  //    every seat and some paperwork — all well clear of the die and the box in the middle.
  decor('rug', [0, 0, -6.0], { size: [7.6, 0.012, 4.2], variant: 2 }),
  ...[-2.75, 0, 2.75].map((x) => decor('pendantLamp', [x, H - 0.45, -6.0], { size: [0.5, 0.9, 0.5], variant: 0 })),
  onTop('laptop', TABLE, -2.3, 0.48, { rotY: 6, variant: 0 }),
  onTop('laptop', TABLE, 2.3, 0.48, { rotY: -9, variant: 1, label: { en: 'Per my last email', ko: '지난 메일 참고' } }),
  onTop('laptop', TABLE, -2.3, -0.48, { rotY: 174, variant: 1 }),
  onTop('laptop', TABLE, 2.3, -0.48, { rotY: 188, variant: 0, label: { en: 'Q4 FORECAST (v37)', ko: '4분기 전망 (v37)' } }),
  onTop('paperStack', TABLE, -1.72, -0.48, { rotY: 14, variant: 0 }),
  onTop('paperStack', TABLE, 1.76, 0.46, { rotY: -9, variant: 1 }),

  // ── Legal's counter: paperwork and a lamp, off the in-tray plate (x 4.8…6.2, z −8.3…−6.9) and its
  //    readout (south edge of the plate).
  onTop('deskLamp', LEGAL_TOP, 0.92, -1.02, { rotY: -90, variant: 2 }),
  onTop('paperStack', LEGAL_TOP, 0.95, -0.5, { rotY: 97, variant: 1 }),
  onTop('paperStack', LEGAL_TOP, -0.75, 0.88, { rotY: 6, variant: 0 }),

  // ── Credenza: the coffee that keeps the summit going.
  onTop('coffeeMachine', CREDENZA, 0.02, -0.75, { rotY: -90, variant: 0 }),
  onTop('deskClutter', CREDENZA, 0.02, -0.2, { rotY: -90, variant: 1 }),

  // ── Walls: exit sign + extinguisher by the exit, a clock, art, blinds on the south windows.
  wallDecor(R, 'e', 'exitSign', -2.5, 2.78, { variant: 0 }),
  wallDecor(R, 'e', 'fireExtinguisher', -3.62, 0.31, { size: [0.24, 0.62, 0.24] }),
  wallDecor(R, 'e', 'wallClock', -4.95, 2.75, { size: [0.42, 0.42, 0.06], variant: 0 }),
  wallDecor(R, 'w', 'pictureFrame', -2.8, 1.75, {
    size: [1.15, 0.8, 0.04], variant: 1, label: { en: 'Our values: pending sign-off', ko: '우리의 가치: 승인 대기 중' },
  }),
  ...[-4.2, 4.2].map((x) => wallDecor(R, 's', 'blinds', x, 2.66, { size: [3.0, 0.5, 0.07], variant: 1 })),
  // low walnut bookcases under the south windows (below the 0.9 m sills), a plant and files on top
  ...[-4.2, 4.2].map((x) => againstWall(R, 's', 'bookshelf', x, { size: [2.4, 0.85, 0.36], variant: 1 })),
  decor('plant', [-5.05, 0.85, -0.2], { size: [0.36, 0.5, 0.36], variant: 2 }),
  decor('plant', [3.35, 0.85, -0.2], { size: [0.36, 0.55, 0.36], variant: 3 }),
  decor('paperStack', [-3.5, 0.85, -0.2], { rotY: 168, variant: 1 }),
  decor('paperStack', [4.95, 0.85, -0.2], { rotY: 192, variant: 0 }),

  // ── Exit lobby.
  decor('tallPlant', [11.15, 0, -4.35], { size: [0.8, 1.8, 0.8], variant: 1 }),
  decor('plant', [11.2, 0, -0.62], { size: [0.6, 1.0, 0.6], variant: 1 }),
  wallDecor(LOBBY, 's', 'wallClock', 9.4, 2.86, { size: [0.36, 0.36, 0.06], variant: 1 }),
  wallDecor(LOBBY, 'n', 'pictureFrame', 8.7, 1.5, {
    size: [1.0, 0.7, 0.04], variant: 0, label: { en: 'Offsite 2019 (rescheduled)', ko: '2019 워크숍 (일정 변경)' },
  }),
);

// ───────────────────────────── level ─────────────────────────────
const FIN_PLATE: Vec3 = [-8.2, SAFE.y0, -6.0];
const SALES_PLATE: Vec3 = [0, STAGE, -14.7];
const LEGAL_PLATE: Vec3 = [5.5, 1.0, -7.6];

export const level: LevelDef = {
  id: 'sc-109',
  order: 9,
  ticket: 'SC-109',
  title: { en: 'Stakeholder Alignment', ko: '이해관계자 정렬' },
  objective: {
    en: 'Make Finance, Sales and Legal happy at the same time. Three deliverables, three plates.',
    ko: '재무·영업·법무팀을 동시에 만족시키세요. 산출물 셋, 발판 셋.',
  },
  spawn: { pos: [0, 0, -1.3], yaw: 0 },
  killY: -10,
  lighting: 'office',
  parSeconds: 150,
  solids,
  props: [die, crate, cabinet],
  elements: [
    // plates + the door they open together
    plate('p-fin', 'fin', FIN_PLATE[0], FIN_PLATE[2], 450, { y: FIN_PLATE[1], size: [1.6, 1.6], maxMass: 1100 }),
    plate('p-sales', 'sales', SALES_PLATE[0], SALES_PLATE[2], 2700, { y: SALES_PLATE[1], size: [4.8, 4.6], maxMass: 4500 }),
    plate('p-legal', 'legal', LEGAL_PLATE[0], LEGAL_PLATE[2], 4, { y: LEGAL_PLATE[1], size: [1.4, 1.4], maxMass: 12 }),
    doorFor(R, EXIT_DOOR, { id: 'd-exit', requires: ['fin', 'sales', 'legal'], mode: 'all', latch: true }),
    exitAt(10.5, -2.5, 'w'),

    // stakeholder labels & demands
    wallSign(R, 'w', -6.0, 2.62, [1.8, 0.42], { en: 'FINANCE', ko: '재무팀' }, 'label'),
    wallSign(R, 'w', -9.4, 1.9, [1.7, 1.3], {
      en: '[teal]FINANCE\n"We want SOLID numbers.\n450–1100 kg.\nAnd it goes in the safe."',
      ko: '[teal]재무팀\n"숫자는 묵직해야죠.\n450~1100kg.\n그리고 금고에 넣어 주세요."',
    }, 'memo'),
    wallSign(R, 'n', 0, 3.68, [2.2, 0.4], { en: 'SALES', ko: '영업팀' }, 'label'),
    wallSign(R, 'n', -4.3, 1.95, [1.5, 2.0], {
      en: '[coral]THINK BIG!\nSales wants 2700–4500 kg in the bay.\n(Mind the glass ceiling.)',
      ko: '[coral]크게 생각하라!\n영업팀은 2700~4500kg을 원합니다.\n(유리천장 주의)',
    }, 'poster'),
    { type: 'sign', pos: [-2.58, 1.9, -15.2], rotY: 90, size: [1.6, 1.0], text: {
      en: '[coral]Q4 PIPELINE\n↑ up and to the right ↑', ko: '[coral]4분기 파이프라인\n↑ 우상향 ↑',
    }, style: 'poster' },
    { type: 'sign', pos: [2.58, 2.1, -15.2], rotY: -90, size: [1.5, 0.4], text: { en: 'Corner office (pending)', ko: '코너 오피스 (검토 중)' }, style: 'label' },
    wallSign(R, 'e', -7.2, 2.5, [1.6, 0.42], { en: 'LEGAL', ko: '법무팀' }, 'label'),
    // Right under the LEGAL plaque, above the in-tray counter (it used to hang half behind the wall screen).
    wallSign(R, 'e', -7.2, 1.7, [1.5, 1.05], {
      en: 'LEGAL\n"Keep it small.\n4–12 kg. Smaller.\nInitial here, here,\nand here."',
      ko: '법무팀\n"작게 해 주세요.\n4~12kg. 더 작게요.\n여기, 여기, 그리고\n여기에 서명하세요."',
    }, 'memo'),

    // the brief + the spec sheet
    wallSign(R, 'n', 4.4, 2.0, [2.2, 1.6], {
      en: 'DELIVERABLE SPEC SHEET\nMass when 1 m tall:\nmoving box ........ 150 kg\nfiling cabinet ...... 90 kg\nstory-point die .. 500 kg\nTwice as tall = 8× the mass.',
      ko: '산출물 사양서\n높이 1m일 때 무게:\n이삿짐 박스 ......... 150kg\n서류 캐비닛 ........... 90kg\n스토리 포인트 주사위 .. 500kg\n키가 2배면 무게는 8배.',
    }, 'memo'),
    wallSign(R, 's', 0, 2.75, [2.6, 0.62], {
      en: 'SC-109\nThree stakeholders. Three deliverables. Everyone happy AT THE SAME TIME.',
      ko: 'SC-109\n이해관계자 셋, 산출물 셋. 모두가 동시에 만족해야 합니다.',
    }, 'ticket'),
    wallSign(R, 's', -4.2, 3.4, [2.6, 0.5], {
      en: 'Alignment: when everyone is equally unhappy.',
      ko: '정렬: 모두가 똑같이 불만족한 상태.',
    }, 'label'),
    wallSign(R, 's', 4.2, 3.4, [2.6, 0.5], {
      en: 'Per my last email…',
      ko: '지난번 메일에서 말씀드렸듯이…',
    }, 'label'),
    wallSign(R, 'e', -0.95, 2.0, [1.0, 0.55], { en: '[green]→ NEXT SPRINT', ko: '[green]→ 다음 스프린트' }, 'arrow'),
    { type: 'sign', pos: [9.4, 2.0, -0.22], rotY: 180, size: [2.0, 0.95], text: {
      en: 'Alignment achieved.\nNobody got what they asked for,\nso everyone got what they needed.',
      ko: '정렬 완료.\n아무도 원한 걸 받진 못했지만,\n모두 필요한 걸 받았습니다.',
    }, style: 'memo' },

    // first-time hint
    {
      type: 'hint', pos: [0, 1, -2.4], size: [6, 2, 3],
      text: {
        en: 'Each space caps how big a deliverable can get. Density decides how heavy that is.',
        ko: '공간마다 키울 수 있는 크기가 정해져 있어요. 그 크기에서 얼마나 무거운지는 밀도가 정합니다.',
      },
    },

    // mood lights (≤ 6): warm pool on the boardroom table under the pendants
    { type: 'light', pos: [0, 3.0, -6.0], color: '#ffd6a0', intensity: 5, distance: 6 },
    { type: 'light', pos: [-6.2, 2.7, -6.0], color: '#ffd9a8', intensity: 7, distance: 7 },
    { type: 'light', pos: [0, 2.9, -14.6], color: '#d8ecff', intensity: 8, distance: 8 },
    { type: 'light', pos: [5.4, 2.8, -7.2], color: '#ffe6c4', intensity: 6, distance: 7 },
    { type: 'light', pos: [9.4, 2.9, -2.5], color: '#fff0d8', intensity: 6, distance: 7 },

    // furniture & set dressing (visual only)
    ...DECOR,
  ],
};

// ───────────────────────────── solution ─────────────────────────────
const SAFE_AIM: Vec3 = [-8.15, 1.4, -6.0];
const BAY_AIM: Vec3 = [0, STAGE + 1.5, -15.1];
const LEGAL_AIM: Vec3 = [5.5, 1.15, -7.6];

export const solution: SolveStep[] = [
  { op: 'shot', name: '01-arrival' },
  { op: 'expect', signal: 'fin', value: false },
  { op: 'expect', signal: 'sales', value: false },
  { op: 'expect', signal: 'legal', value: false },

  // ── The box goes to Sales: it fills the bay under the glass ceiling (~2.8 m, ~3400 kg).
  { op: 'walkTo', to: [0.9, -4.75], tol: 0.1 },
  { op: 'lookAt', target: crate.pos },
  { op: 'grab', expect: 'crate' },
  { op: 'look', yaw: -90, pitch: 0 },
  { op: 'walkTo', to: [0.9, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [3.8, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [3.8, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [0.2, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [0.2, -7.2], tol: 0.1 },
  { op: 'lookAt', target: BAY_AIM },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 5.2 },
  { op: 'shot', name: '02-box-fills-sales-bay' },
  { op: 'drop' },
  { op: 'wait', steps: 80 },
  { op: 'expect', signal: 'sales', value: true },

  // ── The die goes to Finance: only the dense die gets past 450 kg in 1.3 m of clearance.
  { op: 'walkTo', to: [0.2, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [3.8, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [3.8, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [-0.9, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [-0.9, -4.75], tol: 0.1 },
  { op: 'lookAt', target: die.pos },
  { op: 'grab', expect: 'die' },
  { op: 'shot', name: '03-die-held-near' },
  { op: 'walkTo', to: [1.3, -4.4], tol: 0.1 },
  { op: 'lookAt', target: SAFE_AIM },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 6.2 },
  { op: 'shot', name: '04-die-fills-the-safe' },
  { op: 'drop' },
  { op: 'wait', steps: 60 },
  { op: 'expect', signal: 'fin', value: true },
  { op: 'expect', signal: 'sales', value: true },

  // ── The filing cabinet goes to Legal: grabbed from ~2 m away it comes out pocket-sized.
  { op: 'walkTo', to: [1.3, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [-4.0, -3.7], tol: 0.25 },
  { op: 'walkTo', to: [-4.0, -9.6], tol: 0.08 },
  { op: 'lookAt', target: [-5.7, 0.6, -10.9] },
  { op: 'grab', expect: 'cabinet' },
  { op: 'look', yaw: -60, pitch: 0 },
  { op: 'walkTo', to: [-3.4, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [3.4, -8.5], tol: 0.25 },
  { op: 'walkTo', to: [4.1, -7.6], tol: 0.08 },
  { op: 'lookAt', target: LEGAL_AIM },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 0.36 },
  { op: 'expect', heldScaleMax: 0.5 },
  { op: 'shot', name: '05-cabinet-pocket-sized' },
  { op: 'drop' },
  { op: 'wait', steps: 50 },
  { op: 'expect', signal: 'legal', value: true },
  { op: 'expect', signal: 'fin', value: true },
  { op: 'expect', signal: 'sales', value: true },

  // ── Out through the (latched) door to the NEXT SPRINT elevator.
  { op: 'walkTo', to: [3.6, -3.2], tol: 0.25 },
  { op: 'lookAt', target: [7.0, 1.5, -2.5] },
  { op: 'wait', steps: 30 },
  { op: 'shot', name: '06-aligned-door-open' },
  { op: 'walkTo', to: [6.3, -2.5], tol: 0.2 },
  { op: 'walkTo', to: [8.2, -2.5], tol: 0.25 },
  { op: 'walkTo', to: [10.5, -2.5], tol: 0.3 },
];
