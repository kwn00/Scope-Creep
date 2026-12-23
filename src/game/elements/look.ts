/**
 * What the gameplay elements share visually: the per-level batch their static parts are merged into, LED
 * strips, pools of light, and the tiling maps of public/gfx/elements (tools/blender/elements/maps.py).
 *
 * State language, the same on every element so that colour is never the only cue:
 *   not satisfied  red,   LED strips broken into dashes (plates: filled as far as the load reaches), ▲ ▼ ✕ or a
 *                  closed padlock
 *   satisfied      green, unbroken strips, ✓ or an open padlock
 */
import * as THREE from 'three';
import { loadKtx2, registerPreloader } from '../../assets';
import { slotTextureSets } from '../../art/decor/materials';
import { available, requestSet } from '../../art/pbr/library';
import { liveLamp } from '../../render/gbuffer';
import { addsLight, multipliesLight } from '../../render/tonemap';
import type { LevelDef } from '../../types';
import { MergeBatch } from './decor';
import type { Mesher } from './kit';

export const OFF = new THREE.Color('#ff2414');
export const ON = new THREE.Color('#1fe070');

// ───────────────────────────── static batch ─────────────────────────────

const batches = new WeakMap<THREE.Object3D, MergeBatch>();

/**
 * Static, opaque parts of all elements of a level, drawn in one call per material. Lit by the bake (vertex
 * light); unlit `glow` parts light the room in it. Anything that moves or changes colour stays with its element.
 */
export function staticBatch(root: THREE.Object3D): MergeBatch {
  let b = batches.get(root);
  if (!b) {
    b = new MergeBatch('element');
    batches.set(root, b);
    root.add(b.group);
  }
  return b;
}

/** A model standing still in the level's batch. */
export class StaticModel {
  private readonly batch: MergeBatch;
  private readonly inst: { tpl: { parts: ReturnType<Mesher['parts']> }; matrix: THREE.Matrix4 };

  constructor(root: THREE.Object3D, mesher: Mesher, matrix: THREE.Matrix4) {
    this.batch = staticBatch(root);
    this.inst = { tpl: { parts: mesher.parts() }, matrix: matrix.clone() };
    this.batch.add(this.inst);
  }

  /**
   * Merge now. Cheap when nothing changed. The light is bound after the last prime(), so somebody has to call it
   * there: doors, fields, the exit and the signs do, which come after everything that adds models.
   */
  ensure(): void {
    this.batch.ensure();
  }

  dispose(): void {
    this.batch.remove(this.inst);
    for (const p of this.inst.tpl.parts) p.geometry.dispose();
    if (this.batch.size === 0) this.batch.dispose();
  }
}

export function placement(pos: readonly [number, number, number], yaw = 0): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(yaw).setPosition(pos[0], pos[1], pos[2]);
}

// ───────────────────────────── maps ─────────────────────────────

type MapName = 'tread.normal' | 'tread.orm' | 'crumple.normal' | 'smudge.orm';
/** Metres per tile. */
export const MAP_METRES = { tread: 0.48, crumple: 0.6, smudge: 0.5 } as const;
const maps = new Map<MapName, THREE.Texture>();

/** A tiling map, or null while / if it is not there (callers then use a procedural stand-in or none). */
export function elementMap(name: MapName): THREE.Texture | null {
  return maps.get(name) ?? null;
}

async function loadMap(name: MapName): Promise<void> {
  if (maps.has(name)) return;
  const t = await loadKtx2(`elements/${name}.ktx2`);
  if (!t || maps.has(name)) return;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 8;
  t.userData.shared = true;
  maps.set(name, t);
}

/** Slots the element models draw with. */
const SLOTS = ['paint', 'plastic', 'rubber', 'metal', 'brass', 'gloss', 'paper'];
const CAR_SLOTS = ['walnut', 'terrazzo'];

registerPreloader('elements', async (def: LevelDef) => {
  const has = (t: string): boolean => def.elements.some((e) => e.type === t);
  const want: MapName[] = [];
  if (has('plate')) want.push('tread.normal', 'tread.orm', 'smudge.orm');
  if (has('exit')) want.push('smudge.orm');
  if (has('sign') || has('exit')) want.push('crumple.normal');
  await Promise.all([...new Set(want)].map(loadMap).concat(slotTextureSets(has('exit') ? [...SLOTS, ...CAR_SLOTS] : SLOTS).filter(available).map((s) => requestSet(s).then(() => undefined))));
});

/** The texture with its own tiling (one GPU upload is shared by all). */
export function tiled(t: THREE.Texture | null, perUnit: number, offset = 0): THREE.Texture | null {
  if (!t) return null;
  const c = t.clone();
  c.repeat.set(perUnit, perUnit);
  c.offset.set(offset, offset);
  c.userData = { shared: true };
  return c;
}

// ───────────────────────────── LEDs ─────────────────────────────

export interface Led {
  material: THREE.MeshBasicMaterial;
  /** Share of the strip that is lit (uv.x of the geometry runs 0‥1). */
  fill: { value: number };
  /** 1: broken into dashes, 0: unbroken. */
  dash: { value: number };
  /** Metres the pattern has travelled (uv.y is metres along the strip). */
  run: { value: number };
  /**
   * A change of state that runs along the strip: up to here (uv.x) it shows its new state (`material.color`, `dash`),
   * beyond it the old one (`from`, `fromDash`). 2: all new.
   */
  wipe: { value: number };
  from: { value: THREE.Color };
  fromDash: { value: number };
  /** Brightness of the spark at the front of the change. */
  spark: { value: number };
}

/**
 * Diffused LED strip: single diodes shimmer through at arm's length. `color` is the emitted HDR colour, `period`
 * the length of a dash with its gap (m). The
 * geometry's uv is (0‥1 along the strip for `fill`, metres along it). Opaque and unlit, one program for all.
 */
export function ledStrip(color: THREE.Color, period = 0.14): Led {
  const u = { fill: { value: 1 }, dash: { value: 0 }, run: { value: 0 }, wipe: { value: 2 }, from: { value: color.clone() }, fromDash: { value: 0 }, spark: { value: 0 } };
  const uPeriod = { value: period };
  const m = new THREE.MeshBasicMaterial({ color: color.clone() });
  m.onBeforeCompile = (s) => {
    s.uniforms.uFill = u.fill;
    s.uniforms.uDash = u.dash;
    s.uniforms.uRun = u.run;
    s.uniforms.uPeriod = uPeriod;
    s.uniforms.uWipe = u.wipe;
    s.uniforms.uFrom = u.from;
    s.uniforms.uFromDash = u.fromDash;
    s.uniforms.uSpark = u.spark;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLed;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLed = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vLed;\nuniform float uFill;\nuniform float uDash;\nuniform float uRun;\nuniform float uPeriod;\nuniform float uWipe;\nuniform vec3 uFrom;\nuniform float uFromDash;\nuniform float uSpark;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      {
        float px = max( fwidth( vLed.y ), 1e-5 );
        float full = 1.0 - smoothstep( uFill - 0.004, uFill + 0.004, vLed.x - 0.005 );
        float cell = fract( ( vLed.y - uRun ) / uPeriod );
        float e = clamp( px / uPeriod, 0.01, 0.3 );
        float seg = smoothstep( 0.0, e, cell ) * ( 1.0 - smoothstep( 0.72 - e, 0.72, cell ) );
        float front = vLed.x - uWipe;
        float old = smoothstep( -0.004, 0.004, front );
        diffuseColor.rgb = mix( diffuseColor.rgb, uFrom, old );
        float lit = mix( 1.0, mix( seg, 0.7, smoothstep( 0.12, 0.3, px / uPeriod ) ), mix( uDash, uFromDash, old ) );
        float dots = mix( 0.5 + 0.5 * cos( vLed.y * 6.2831853 / 0.0125 ), 0.5, smoothstep( 0.2, 0.6, px / 0.0125 ) );
        // what is still missing glows at a third: the colour of the state is always all the way round
        diffuseColor.rgb *= mix( 0.045, 0.8 + 0.4 * dots, lit ) * mix( 0.34, 1.0, full );
        // white heat at the front, cooling down behind it
        diffuseColor.rgb += uSpark * ( vec3( 0.75 ) + diffuseColor.rgb * 1.5 ) * ( front > 0.0 ? exp( - front * 90.0 ) : exp( front * 11.0 ) );
      }`);
  };
  m.customProgramCacheKey = () => 'element-led';
  const { run: _run, ...state } = u; // dashes that creep along are no change of state
  return { material: liveLamp(m, Object.values(state)), ...u };
}

// ───────────────────────────── pools of light ─────────────────────────────

const POOL_VERT = /* glsl */ `
attribute vec4 aShape;
attribute float aInside;
varying vec2 vP;
varying vec4 vShape;
varying float vInside;
void main() {
  vP = uv;
  vShape = aShape;
  vInside = aInside;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const POOL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uVeil;            // how much of what is there the light drowns (0‥1)
varying vec2 vP;
varying vec4 vShape;    // half size of the emitting rectangle, softness, reach (m)
varying float vInside;  // brightness on the rectangle itself
void main() {
  vec2 q = abs( vP ) - vShape.xy;
  float d = length( max( q, 0.0 ) );
  float f = 1.0 / ( 1.0 + d * d / ( vShape.z * vShape.z ) );
  f *= 1.0 - smoothstep( vShape.w * 0.25, vShape.w, d );
  if ( max( q.x, q.y ) < 0.0 ) f *= vInside;
  gl_FragColor = vec4( uColor * f, uVeil * f );
}
`;

export interface PoolShape {
  /** Emitting rectangle (m), how fast its light fades, where it ends. */
  w: number;
  h: number;
  soft: number;
  reach: number;
  inside?: number;
  /** Place of the rectangle; the pool lies in its XY plane and faces +Z. */
  pos?: readonly [number, number, number];
  rot?: readonly [number, number, number];
}

export interface Pool {
  group: THREE.Group;
  /**
   * `gain`: light added per unit that is already there; `add`: radiance on top; `veil`: share of the surface's own
   * light that gives way to it. A pale floor cannot turn red by adding alone, so signal lights need a veil.
   */
  set(color: THREE.Color, gain: number, add: number, veil?: number): void;
}

/**
 * Light that an element throws on the surfaces around it, one draw for all its rectangles (two with the additive
 * part). The main part multiplies what is there (`dst × (1 + light)`), so a floor keeps its texture and its own
 * colour; the second part carries the colour of the signal, so that its state reads on white tiles and in the dark.
 */
export function lightPools(shapes: readonly PoolShape[], bin: { add<T extends { dispose(): void }>(x: T): T }): Pool {
  const g = new THREE.BufferGeometry();
  const pos: number[] = [], uv: number[] = [], sh: number[] = [], inside: number[] = [], idx: number[] = [];
  const m = new THREE.Matrix4(), v = new THREE.Vector3();
  for (const s of shapes) {
    const r = s.rot ?? [0, 0, 0], p = s.pos ?? [0, 0, 0];
    m.makeRotationFromEuler(new THREE.Euler(r[0], r[1], r[2])).setPosition(p[0], p[1], p[2]);
    const b = pos.length / 3;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const X = x * (s.w / 2 + s.reach), Y = y * (s.h / 2 + s.reach);
      v.set(X, Y, 0).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      uv.push(X, Y);
      sh.push(s.w / 2, s.h / 2, s.soft, s.reach);
      inside.push(s.inside ?? 1);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aShape', new THREE.Float32BufferAttribute(sh, 4));
  g.setAttribute('aInside', new THREE.Float32BufferAttribute(inside, 1));
  g.setIndex(idx);
  bin.add(g);
  const group = new THREE.Group();
  group.name = 'light-pools';
  const veil = { value: 0 };
  const colors = [false, true].map((add) => {
    const c = new THREE.Color(0, 0, 0);
    const mat = new THREE.ShaderMaterial({
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      uniforms: { uColor: { value: c }, uVeil: veil },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    bin.add(add ? addsLight(mat, true) : multipliesLight(mat));
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'light-pool';
    mesh.renderOrder = add ? 4 : 3;
    group.add(mesh);
    return c;
  });
  return {
    group,
    set(color, gain, add, drown = 0): void {
      veil.value = drown;
      colors[0].copy(color).multiplyScalar(gain);
      colors[1].copy(color).multiplyScalar(add);
    },
  };
}
