/**
 * Automatic architectural detail (DETAIL module): door/window frames, glazing, ceiling fixtures,
 * wall fittings, corner guards, exposed services… derived deterministically (seeded by the level
 * id) from the LevelDef's solids and elements. Visual only: no colliders, no gameplay effect.
 *
 * Everything is batched into one merged mesh per material (typically 8–14 draw calls per level).
 * Shared resources (materials, template geometry) are cached across levels and flagged
 * `userData.shared`; per-level merged geometry is disposed on unload.
 *
 * The designed architecture of a level (`visual.arch`, src/game/arch) is built here too and comes first: the automatic
 * detail leaves out whatever a piece covers (skirtings, casings, sockets, ceiling fixtures).
 *
 * Quality tiers:
 *  - low:    frames only (doors, openings, glazing, fake windows, light trims) — a handful of boxes.
 *  - medium: + ceiling fixtures (diffusers, returns, detectors, sprinklers), outlets & switches,
 *            corner guards, basement pipe runs.
 *  - high:   + micro detail, thermostats, emergency lights, speakers, access panels, shadow gaps,
 *            skirting caps, cable trays; pipes cast shadows.
 *  - ultra:  + rounder geometry (16 segments), extra diffuser cones, pipe flanges.
 */
import * as THREE from 'three';
import { addSetProvider, materialTextureSets } from '../../art/materials';
import type { LevelDef, MaterialName, Quality } from '../../types';
import { buildArch, solveArch, solveArchAhead } from '../arch';
import { analyzeLevel } from './analyze';
import { buildCeilings } from './ceiling';
import { type Ctx, makeCtx, qualityCfg } from './ctx';
import { buildFrames } from './frames';
import { makeRng } from './rng';
import { buildWalls } from './walls';

export interface DetailStats {
  ms: number;
  drawCalls: number;
  triangles: number;
  items: number;
  counts: Record<string, number>;
}

export interface DetailHandle {
  group: THREE.Group;
  /** Build statistics (for probes / debugging). */
  stats?: DetailStats;
  dispose(): void;
}

/**
 * Pure generation step (no materials, no scene objects): analysis + every generator into a batcher.
 * Exposed for tests / tooling; buildDetail() turns the result into meshes.
 */
export function generateDetail(def: LevelDef, quality: Quality): Ctx {
  const arch = solveArch(def);
  const a = arch?.ctx.a ?? analyzeLevel(def);
  const ctx = makeCtx(a, qualityCfg(quality), makeRng(`detail:${def.id}`), arch?.claims ?? null, arch?.skins.hidden ?? null);
  // order matters: frames claim their space first, then ceilings, then the small wall fittings
  buildFrames(ctx);
  buildCeilings(ctx);
  buildWalls(ctx);
  return ctx;
}

/** Level materials the detail is made of (materials.ts). */
const LEVEL_MATERIAL: Record<string, MaterialName | undefined> = { frame: 'trim', steel: 'metal', wood: 'wood', concrete: 'concrete' };

/** Worked out while the level's files are on their way, used when it is built. */
let ahead: { def: LevelDef; ctx: Ctx } | null = null;

/** Texture sets the detail of a level needs. Only making it tells: designed windows have no wooden board, a basement has concrete ones. */
export function detailTextureSets(def: LevelDef): ReturnType<typeof materialTextureSets> {
  const ctx = generateDetail(def, 'high');
  ahead = { def, ctx };
  const names = new Set<MaterialName>();
  for (const key of Object.keys(ctx.B.summary())) {
    const n = LEVEL_MATERIAL[key.split('+')[0]];
    if (n) names.add(n);
  }
  return materialTextureSets(names);
}
addSetProvider(async (def) => {
  await solveArchAhead(def);
  try {
    return detailTextureSets(def);
  } catch {
    return materialTextureSets(['wood']); // buildDetail() will say what is wrong
  }
});

export function buildDetail(def: LevelDef, quality: Quality): DetailHandle {
  const t0 = performance.now();
  const group = new THREE.Group();
  group.name = 'detail';
  const owned: THREE.BufferGeometry[] = [];
  let stats: DetailStats | undefined;
  const arch = buildArch(def);
  try {
    const ctx = ahead?.def === def && quality === 'high' ? ahead.ctx : generateDetail(def, quality);
    if (ahead?.def === def) ahead = null; // building it uses it up
    ctx.B.build(group, owned);
    stats = {
      ms: Math.round((performance.now() - t0) * 10) / 10,
      drawCalls: group.children.length,
      triangles: ctx.B.triangles,
      items: ctx.B.items,
      counts: ctx.stats,
    };
  } catch (err) {
    // Detail is cosmetic: never let it break a level load.
    console.error('[detail] generation failed', err);
    for (const g of owned) g.dispose();
    owned.length = 0;
    group.clear();
  }
  if (arch.group.children.length) group.add(arch.group);
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  return {
    group,
    stats,
    dispose() {
      for (const g of owned) g.dispose();
      owned.length = 0;
      arch.dispose();
      group.clear();
    },
  };
}
