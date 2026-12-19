/**
 * SC-000 — DEV sandbox (not in the campaign). Exercises every element once, in a straight line:
 *
 *   Room A  crate (19 kg) → enlarge by looking far → ≥400 kg on the plate → door d1
 *   Room B  walk through a scope field → stand on the eye marker → the illusion assembles into a
 *           big MVP box that lands in a laser → door d2
 *   Room C  pick a ruler off a desk, turn it lengthwise, look at the far partition → a 5 m plank
 *           bridges the pit → NEXT SPRINT
 *
 * The solution is scripted with no teleports and genuinely depends on forced perspective: the crate
 * only reaches the plate's 400 kg if it is enlarged ~3×, and the ruler only bridges the pit at ~4×.
 */
import type { LevelDef, SolveStep } from '../types';
import { box, doorFor, exitAt, pit, plate, platform, prop, room, wall, wallSign, type RoomSpec } from './builders';

const H = 5;

const A: RoomSpec = {
  x0: -6, z0: -12, x1: 6, z1: 0, height: H,
  doors: [{ side: 'n', at: 0, width: 1.6, height: 2.6 }],
};
const B: RoomSpec = {
  x0: -6, z0: -24, x1: 6, z1: -12.2, height: H, omit: ['s'], floor: 'carpetDark', wallBySide: { w: 'wallAccent' },
  doors: [{ side: 'n', at: 0, width: 1.6, height: 2.6 }],
};
const C: RoomSpec = { x0: -6, z0: -42, x1: 6, z1: -24.2, height: H, omit: ['s'], floor: false };

/** Pit across room C (2.4 m: the ruler must be enlarged ~4× to bridge it). */
const HOLE = { x0: -6, z0: -32.4, x1: 6, z1: -30 };
/** Partition beyond the pit: the "backstop" the held ruler is aimed at. */
const PARTITION_Z = -34.34;

const crate = prop('crate', 'crate', 2, -4, { label: { en: 'Q3 SCOPE', ko: '3분기 범위' } });
const plank = prop('plank', 'plank', 1.5, -26.5, { y: 0.75, rotY: 90 });
const mvpReward = prop('mvp', 'mvp', 1.5, -21, { scale: 2.5, rotY: 20, label: 'MVP' });

export const level: LevelDef = {
  id: 'sc-000',
  order: 0,
  ticket: 'SC-000',
  title: { en: 'Sandbox (dev)', ko: '샌드박스 (개발용)' },
  objective: { en: 'Exercise every mechanic, then take the NEXT SPRINT elevator.', ko: '모든 기능을 한 번씩 써 보고 NEXT SPRINT 엘리베이터를 타세요.' },
  spawn: { pos: [0, 0, -1.5], yaw: 0 },
  lighting: 'office',
  parSeconds: 90,
  solids: [
    ...room(A),
    ...room(B),
    ...room(C),
    ...pit({ x0: -6.2, z0: -42.2, x1: 6.2, z1: -24.2, hole: HOLE }),
    ...wall([-6, PARTITION_Z], [6, PARTITION_Z], { height: H, material: 'wallAccent', openings: [{ at: 4, width: 1.4, height: 2.4 }] }),
    // Desk holding the ruler.
    platform(1.0, -27.4, 2.0, -25.6, 0.75, { material: 'wood' }),
    // A big box to climb on in room A (1.2 m: jumpable from the floor).
    box([-4.5, 0.45, -4], [1.4, 0.9, 1.4], 'cardboard'),
  ],
  props: [
    crate,
    plank,
    prop('die', 'die', -1.5, -3, { rotY: 30 }),
    prop('mug', 'mug', -4.5, -4, { y: 0.9 }),
    prop('duck', 'duck', -2, -18),
  ],
  elements: [
    plate('p1', 'heavy', 0, -8, 400, { size: [2.4, 2.4] }),
    doorFor(A, A.doors![0], { id: 'd1', requires: ['heavy'] }),
    { type: 'field', id: 'f1', pos: [0, H / 2, -13.6], size: [12, H, 0.12] },
    { type: 'beam', id: 'b1', from: [-6, 0.3, -21], to: [6, 0.3, -21], signal: 'laser', activeWhen: 'blocked' },
    {
      type: 'illusion', id: 'i1', viewpoint: [-3.5, 1.6, -16], reward: mvpReward, pieces: 24, scatter: [0.4, 0.95],
    },
    doorFor(B, B.doors![0], { id: 'd2', requires: ['laser'] }),
    exitAt(0, -40.5, 's'),
    wallSign(A, 'n', -3.2, 2.2, [2.2, 1.2], {
      en: 'SANDBOX\nPlate needs 400 kg.\nThe box weighs 19.\nPerspective is free.',
      ko: '샌드박스\n발판에는 400kg이 필요해요.\n상자는 19kg.\n원근은 공짜예요.',
    }, 'memo'),
    wallSign(B, 'w', -19, 2.0, [2.4, 1.0], { en: 'Stand on the eye. Look at the mess.', ko: '눈 표시 위에 서서 저 난장판을 보세요.' }, 'poster'),
    wallSign(C, 'e', -28, 2.0, [2.4, 1.0], { en: 'Rulers measure. Big rulers bridge.', ko: '자는 재는 물건. 큰 자는 다리가 되죠.' }, 'poster'),
    { type: 'hint', pos: [0, 1, -2.5], size: [4, 2, 3], text: { en: 'Click to pick up. Look far away, then let go.', ko: '클릭해서 집으세요. 먼 곳을 본 다음 놓아 보세요.' } },
    { type: 'light', pos: [0, 4.2, -18], color: '#cfe6ff', intensity: 10, distance: 14 },
    { type: 'light', pos: [0, 4.2, -37], color: '#ffe4c4', intensity: 10, distance: 14 },
  ],
};


export const solution: SolveStep[] = [
  { op: 'expect', signal: 'heavy', value: false },
  // ── Room A: enlarge the crate onto the 400 kg plate.
  { op: 'walkTo', to: [2, -3.0], tol: 0.1 },
  { op: 'lookAt', target: crate.pos },
  { op: 'grab', expect: 'crate' },
  { op: 'shot', name: '01-crate-held-near' },
  { op: 'lookAt', target: [0, 0.87, -8] },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 2.9 },
  { op: 'shot', name: '02-crate-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 50 },
  { op: 'expect', signal: 'heavy', value: true },
  { op: 'shot', name: '03-crate-on-plate' },
  { op: 'walkTo', to: [3.2, -10.6] },
  { op: 'walkTo', to: [0, -11.3] },
  { op: 'walkTo', to: [0, -13.0] },
  // ── Room B: through the field, solve the illusion; the MVP lands in the laser.
  { op: 'walkTo', to: [-3.5, -16], tol: 0.12 },
  { op: 'expect', signal: 'laser', value: false },
  { op: 'lookAt', target: mvpReward.pos },
  { op: 'shot', name: '04-illusion-aligned' },
  { op: 'wait', steps: 50 },
  { op: 'expect', signal: 'laser', value: true },
  { op: 'walkTo', to: [-1.0, -22.8] },
  { op: 'walkTo', to: [0, -23.4] },
  { op: 'walkTo', to: [0, -25.0] },
  // ── Room C: ruler → bridge.
  { op: 'walkTo', to: [0.6, -26.5], tol: 0.08 },
  { op: 'lookAt', target: plank.pos },
  { op: 'grab', expect: 'plank' },
  { op: 'rotate', steps: 6 },
  { op: 'walkTo', to: [0, -26.6], tol: 0.08 },
  { op: 'look', yaw: 0, pitch: 0 },
  { op: 'wait', steps: 2 },
  { op: 'expect', heldScaleMin: 3.6 },
  { op: 'shot', name: '05-ruler-held-far' },
  { op: 'drop' },
  { op: 'wait', steps: 90 },
  { op: 'shot', name: '06-bridge' },
  { op: 'walkTo', to: [0, -33.3], jump: true },
  { op: 'walkTo', to: [4, -33.4] },
  { op: 'walkTo', to: [4, -36.0] },
  { op: 'walkTo', to: [0, -40.6] },
];
