import type { PropKind } from './types';

/**
 * Physical definition of every prop kind AT SCALE 1. Meshes built in src/art/props.ts MUST match
 * these collider dimensions (mesh origin = collider centre). Mass = density × volume × scale³.
 */
export type ColliderSpec =
  | { shape: 'box'; half: [number, number, number] }
  | { shape: 'ball'; radius: number }
  | { shape: 'cylinder'; halfHeight: number; radius: number };

export interface PropSpec {
  collider: ColliderSpec;
  density: number;      // kg / m³
  friction: number;
  restitution: number;
  name: { en: string; ko: string };
}

export const PROP_CATALOG: Record<PropKind, PropSpec> = {
  crate:   { collider: { shape: 'box', half: [0.25, 0.25, 0.25] }, density: 150, friction: 0.8, restitution: 0.05, name: { en: 'Moving box', ko: '이삿짐 박스' } },
  mvp:     { collider: { shape: 'box', half: [0.15, 0.15, 0.15] }, density: 200, friction: 0.8, restitution: 0.05, name: { en: 'MVP', ko: 'MVP' } },
  mug:     { collider: { shape: 'cylinder', halfHeight: 0.06, radius: 0.05 }, density: 600, friction: 0.6, restitution: 0.1, name: { en: 'Coffee mug', ko: '머그컵' } },
  ball:    { collider: { shape: 'ball', radius: 0.12 }, density: 300, friction: 0.9, restitution: 0.35, name: { en: 'Stress ball', ko: '스트레스볼' } },
  duck:    { collider: { shape: 'ball', radius: 0.1 }, density: 200, friction: 0.7, restitution: 0.2, name: { en: 'Rubber duck', ko: '러버덕' } },
  plank:   { collider: { shape: 'box', half: [0.6, 0.03, 0.1] }, density: 500, friction: 0.9, restitution: 0.02, name: { en: 'Ruler', ko: '자' } },
  cabinet: { collider: { shape: 'box', half: [0.25, 0.5, 0.3] }, density: 300, friction: 0.9, restitution: 0.02, name: { en: 'Filing cabinet', ko: '서류 캐비닛' } },
  binder:  { collider: { shape: 'box', half: [0.04, 0.15, 0.12] }, density: 400, friction: 0.8, restitution: 0.05, name: { en: 'Binder', ko: '바인더' } },
  die:     { collider: { shape: 'box', half: [0.08, 0.08, 0.08] }, density: 500, friction: 0.7, restitution: 0.2, name: { en: 'Story-point die', ko: '스토리 포인트 주사위' } },
  cone:    { collider: { shape: 'cylinder', halfHeight: 0.2, radius: 0.13 }, density: 250, friction: 0.8, restitution: 0.05, name: { en: 'Traffic cone', ko: '라바콘' } },
};

export function colliderVolume(c: ColliderSpec): number {
  switch (c.shape) {
    case 'box': return 8 * c.half[0] * c.half[1] * c.half[2];
    case 'ball': return (4 / 3) * Math.PI * c.radius ** 3;
    case 'cylinder': return Math.PI * c.radius ** 2 * 2 * c.halfHeight;
  }
}

/** Mass in kg of a prop of `kind` at uniform `scale`. */
export function propMass(kind: PropKind, scale: number): number {
  const s = PROP_CATALOG[kind];
  return s.density * colliderVolume(s.collider) * scale ** 3;
}

/** Half-height (Y) of the collider at scale 1 — handy for placing props on floors. */
export function propHalfHeight(kind: PropKind): number {
  const c = PROP_CATALOG[kind].collider;
  return c.shape === 'box' ? c.half[1] : c.shape === 'ball' ? c.radius : c.halfHeight;
}
