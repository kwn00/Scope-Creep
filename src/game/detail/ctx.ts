/**
 * Shared generator context: the analysis, quality settings, seeded RNG, the batcher with lazily
 * created material buckets, and the registry of already placed detail (so fixtures never overlap
 * each other or the frames).
 */
import * as THREE from 'three';
import type { Quality } from '../../types';
import type { Claims } from '../arch/ctx';
import { type AABB, type Analysis, type Solid, overlaps } from './analyze';
import { Batcher, type Frame } from './batch';
import { type DetailMat, detailMaterial } from './materials';
import type { Rng } from './rng';

export interface QualityCfg {
  tier: 0 | 1 | 2 | 3;
  /** Radial segments for round parts (sprinklers, pipes…). */
  seg: number;
  /** Ceiling fixtures (diffusers, sprinklers, detectors), wall outlets/switches, corner guards. */
  fixtures: boolean;
  /** Micro detail inside fixtures (outlet slots, diffuser rings, tray rungs…). */
  micro: boolean;
  /** Exposed services (pipes / cable trays) in basement presets. */
  services: boolean;
  /** Secondary dressing: thermostats, emergency lights, speakers, access panels, shadow gaps, skirting caps. */
  extras: boolean;
  /** Larger detail (pipes, trays) casts sun shadows. */
  castShadows: boolean;
}

export function qualityCfg(q: Quality): QualityCfg {
  switch (q) {
    case 'low':
      return { tier: 0, seg: 6, fixtures: false, micro: false, services: false, extras: false, castShadows: false };
    case 'medium':
      return { tier: 1, seg: 8, fixtures: true, micro: false, services: true, extras: false, castShadows: false };
    case 'ultra':
      return { tier: 3, seg: 16, fixtures: true, micro: true, services: true, extras: true, castShadows: true };
    case 'high':
    default:
      return { tier: 2, seg: 12, fixtures: true, micro: true, services: true, extras: true, castShadows: true };
  }
}

export interface Ctx {
  a: Analysis;
  q: QualityCfg;
  rng: Rng;
  B: Batcher;
  /** What the architecture kit already covers (src/game/arch), if the level uses it. */
  arch: Claims | null;
  /** Solids it does not draw any more (skirtings). */
  hidden: ReadonlySet<number> | null;
  /** Bucket key for a detail material (created on first use). `shadow` = casts sun shadows. */
  k(m: DetailMat, shadow?: boolean): string;
  /** Detail placed so far (world AABBs), with a tag. */
  placed: Array<AABB & { tag: string }>;
  /** Register a placed AABB. */
  mark(b: AABB, tag: string): void;
  /** True if `b` overlaps placed detail (optionally ignoring some tags). */
  hitsPlaced(b: AABB, ignore?: ReadonlySet<string>): boolean;
  /**
   * Generic "can a fixture go here" test: no visible solid (except `allow`), no decor obstacle,
   * no gameplay keep-out zone, no placed detail.
   */
  free(b: AABB, allow?: (s: Solid) => boolean): boolean;
  stats: Record<string, number>;
  count(tag: string, n?: number): void;
}

/** Does something of the architecture kit occupy this box? */
export const taken = (list: readonly AABB[], b: AABB): boolean => list.some((o) => overlaps(o, b, 0));

export function makeCtx(a: Analysis, q: QualityCfg, rng: Rng, arch: Claims | null = null, hidden: ReadonlySet<number> | null = null): Ctx {
  const B = new Batcher();
  const placed: Array<AABB & { tag: string }> = [];
  const stats: Record<string, number> = {};
  const ctx: Ctx = {
    a, q, rng, B, arch, hidden, placed, stats,
    k(m, shadow = false) {
      const key = shadow ? `${m}+s` : m;
      if (!B.hasBucket(key)) B.bucket(key, () => detailMaterial(m), shadow);
      return key;
    },
    mark(b, tag) {
      placed.push({ ...b, tag });
    },
    hitsPlaced(b, ignore) {
      for (const p of placed) if ((!ignore || !ignore.has(p.tag)) && overlaps(p, b, 0)) return true;
      return false;
    },
    free(b, allow) {
      if (a.boxHit(b, (s) => s.visible && !(allow && allow(s)))) return false;
      for (const o of a.extraObstacles) if (overlaps(o, b, 0)) return false;
      if (arch && (taken(arch.walls, b) || taken(arch.ceilings, b) || taken(arch.columns, b))) return false;
      if (a.inZone(b)) return false;
      return !ctx.hitsPlaced(b);
    },
    count(tag, n = 1) {
      stats[tag] = (stats[tag] ?? 0) + n;
    },
  };
  return ctx;
}

// ───────────────────────────── templates ─────────────────────────────

const cylCache = new Map<string, THREE.BufferGeometry>();

/** Unit cylinder (radius 1, height 1, centred, along +Y), cached per segment count. Shared. */
export function unitCylinder(seg: number, capped = true): THREE.BufferGeometry {
  const key = `${seg}|${capped}`;
  let g = cylCache.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(1, 1, 1, seg, 1, !capped);
    g.deleteAttribute('uv');
    g.userData.shared = true;
    cylCache.set(key, g);
  }
  return g;
}

const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();

/**
 * Cylinder in frame-local coordinates: centre (x,y,z), radius r, length h along local `axis`
 * ('x' | 'y' | 'z' or an explicit unit vector).
 */
export function cylinder(
  ctx: Ctx, key: string, fr: Frame, x: number, y: number, z: number, r: number, h: number,
  axis: 'x' | 'y' | 'z' | [number, number, number] = 'y', seg = ctx.q.seg, capped = true,
): void {
  if (axis === 'y') _quat.identity();
  else {
    if (axis === 'x') _dir.set(1, 0, 0);
    else if (axis === 'z') _dir.set(0, 0, 1);
    else _dir.set(axis[0], axis[1], axis[2]).normalize();
    _quat.setFromUnitVectors(_up, _dir);
  }
  _mat.compose(_pos.set(x, y, z), _quat, _scl.set(r, h, r));
  ctx.B.geometry(key, unitCylinder(Math.max(4, seg), capped), fr, _mat);
}
