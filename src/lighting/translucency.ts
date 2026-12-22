/**
 * Thin things that let light through: leaves, paper, lamp shades, curtains, banners, blinds.
 *
 * `t` = share of the light that comes out on the other side (diffusely): a leaf ≈ 0.45, paper ≈ 0.35. The baker mixes
 * the light of both sides into what such a surface shows and what it passes on (lampshades glow, curtains tint the
 * room), and the runtime adds sunlight that arrives from behind.
 *
 * Any material can say so itself with `userData.translucency = 0 … 0.6`; the names below cover the decor slots. It is
 * safe for materials that are also used on solid things: the baker only counts light from behind where the
 * thing is thinner than 3 cm.
 */
import type * as THREE from 'three';

const BY_NAME: Array<[RegExp, number]> = [
  [/(^|:)leaf$/, 0.45],
  [/(^|:)(sheer|shade|lampshade|curtain|banner|canvas)$/, 0.4],
  [/(^|:)paper$/, 0.35],
  [/(^|:)frost$/, 0.5],
  [/(^|:)(fabric|louver)$/, 0.18],
  [/(^|:)velvet$/, 0.08],
];

export function translucencyOf(m: THREE.Material): number {
  const own = (m.userData as { translucency?: number } | undefined)?.translucency;
  if (typeof own === 'number') return Math.max(0, Math.min(0.6, own));
  for (const [re, t] of BY_NAME) if (re.test(m.name)) return t;
  return 0;
}
