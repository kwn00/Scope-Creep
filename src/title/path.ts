/**
 * Camera of the title scene: pure functions of time, so that the still picture, the tests and the live scene agree.
 *
 * The move starts and ends on the one spot from which the ten letters form a flat word on the edge of the desk. A pose
 * holds the usual position and angles plus a lens shift (like an architect's view camera: verticals stay vertical
 * while the horizon sits above the middle of the picture) and what the lens focuses on.
 */
import layout from './layout.json';

export interface TitlePose {
  pos: [number, number, number];
  /** Degrees; yaw positive = left, pitch positive = up. */
  yaw: number;
  pitch: number;
  /** Tangent of half the vertical field of view at 16:9 and wider. */
  half: number;
  /** Shift of the picture centre, in tangents: [right, up]. */
  shift: [number, number];
  /** Focus distance (m) and blur strength (0 = everything sharp). */
  focus: number;
  blur: number;
}

const HALF = Math.tan((layout.fov * Math.PI) / 360);
/** Narrowest picture that still shows the whole wordmark: half width in tangents. */
const HALF_WIDTH = HALF * (16 / 9);

const START: TitlePose = {
  pos: [layout.eye[0], layout.eye[1], layout.eye[2]], yaw: 0, pitch: 0, half: HALF, shift: [layout.shift[0], -layout.shift[1]], focus: 6, blur: 0,
};

interface Key { t: number; pose: TitlePose }

const pose = (p: Partial<TitlePose>): TitlePose => ({ ...START, ...p });

/** One round trip. The first and the last key are the aligned view; it is held for a moment at both ends. */
export const KEYS: readonly Key[] = [
  { t: 0, pose: START },
  { t: 5, pose: START },
  // back and up: the word falls apart into five pairs
  { t: 14, pose: pose({ pos: [0.85, 1.7, 0.95], yaw: -4, pitch: -9, shift: [0, -0.03], focus: 4.2, blur: 0.42 }) },
  // over the rail: a chair next to the last two
  { t: 27, pose: pose({ pos: [2.1, 3.1, -3.1], yaw: -8, pitch: -14, shift: [0, 0], focus: 15, blur: 0.34 }) },
  // and home, where the letters find each other again
  { t: 41, pose: START },
  { t: 45, pose: START },
];
export const LOOP = KEYS[KEYS.length - 1].t;

/** Zero speed and acceleration at both ends of a leg: no visible start or stop. */
const ease = (x: number): number => x * x * x * (x * (x * 6 - 15) + 10);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

export function poseAt(time: number): TitlePose {
  const t = ((time % LOOP) + LOOP) % LOOP;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].t <= t) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const k = ease((t - a.t) / (b.t - a.t));
  const A = a.pose;
  const B = b.pose;
  return {
    pos: [mix(A.pos[0], B.pos[0], k), mix(A.pos[1], B.pos[1], k), mix(A.pos[2], B.pos[2], k)],
    yaw: mix(A.yaw, B.yaw, k),
    pitch: mix(A.pitch, B.pitch, k),
    half: mix(A.half, B.half, k),
    shift: [mix(A.shift[0], B.shift[0], k), mix(A.shift[1], B.shift[1], k)],
    // focus travels in dioptres, like a lens
    focus: 1 / mix(1 / A.focus, 1 / B.focus, k),
    blur: mix(A.blur, B.blur, k),
  };
}

/** Tangent of half the vertical field of view for a picture of this shape. */
export function halfFor(p: TitlePose, aspect: number): number {
  return Math.max(p.half, (HALF_WIDTH * (p.half / HALF)) / Math.max(aspect, 0.4));
}

/** 0 on the aligned spot, 1 a hand's breadth away from it. */
export function misalignment(pos: readonly [number, number, number]): number {
  return Math.min(1, Math.hypot(pos[0] - layout.eye[0], pos[1] - layout.eye[1], pos[2] - layout.eye[2]) / 0.1);
}
