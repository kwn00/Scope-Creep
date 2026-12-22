/**
 * Dressing of bottomless pits (solids of material `void` with painted hazard strips along their edges): a steel
 * nosing with anchor bolts on every edge somebody can stand on, a line of amber light under it that draws the far
 * edge from across the gap, and mist that swallows the depth. Derived from the level's solids; visual only.
 */
import * as THREE from 'three';
import type { LevelDef, LightingPreset, SolidDef } from '../../types';
import { hdr, Mesher, type V3 } from './kit';
import { StaticModel } from './look';
import type { ElementCtx } from './types';

export interface PitEdge {
  /** Centre of the edge line, at the height of the floor. */
  pos: V3;
  length: number;
  /** Yaw that turns local +Z into the pit. */
  yaw: number;
}

const box = (s: SolidDef): [number, number, number, number, number, number] => [
  s.pos[0] - s.size[0] / 2, s.pos[1] - s.size[1] / 2, s.pos[2] - s.size[2] / 2,
  s.pos[0] + s.size[0] / 2, s.pos[1] + s.size[1] / 2, s.pos[2] + s.size[2] / 2,
];

/** Edges of every pit along which a hazard strip lies in the open. */
export function pitEdges(solids: LevelDef['solids']): PitEdge[] {
  const out: PitEdge[] = [];
  const voids = solids.filter((s) => s.material === 'void');
  const strips = solids.filter((s) => s.material === 'hazard' && s.size[1] < 0.02 && s.visible !== false);
  const open = (x: number, y: number, z: number): boolean => !solids.some((s) => {
    if (s.visible === false || s.material === 'void' || s.rot?.some((r) => r)) return false;
    const [x0, y0, z0, x1, y1, z1] = box(s);
    return x > x0 && x < x1 && y > y0 && y < y1 && z > z0 && z < z1;
  });
  for (const v of voids) {
    const [vx0, , vz0, vx1, vy1, vz1] = box(v);
    for (const s of strips) {
      const [x0, , z0, x1, y1, z1] = box(s);
      if (y1 < vy1 + 1) continue;
      const alongX = x1 - x0 >= z1 - z0;
      const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.012;
      if (alongX) {
        const side = near(z0, vz1) ? 1 : near(z1, vz0) ? -1 : 0;
        const a = Math.max(x0, vx0), b = Math.min(x1, vx1);
        if (!side || b - a < 0.3 || !open((a + b) / 2, y1 + 0.3, s.pos[2])) continue;
        out.push({ pos: [(a + b) / 2, y1 - s.size[1], side > 0 ? vz1 : vz0], length: b - a, yaw: side > 0 ? Math.PI : 0 });
      } else {
        const side = near(x0, vx1) ? 1 : near(x1, vx0) ? -1 : 0;
        const a = Math.max(z0, vz0), b = Math.min(z1, vz1);
        if (!side || b - a < 0.3 || !open(s.pos[0], y1 + 0.3, (a + b) / 2)) continue;
        out.push({ pos: [side > 0 ? vx1 : vx0, y1 - s.size[1], (a + b) / 2], length: b - a, yaw: side > 0 ? -Math.PI / 2 : Math.PI / 2 });
      }
    }
  }
  return out;
}

const MIST: Record<LightingPreset, string> = { basement: '#101a1f', evening: '#2a1c26', atrium: '#5b6a74', office: '#3e474d' };

const MIST_VERT = /* glsl */ `
varying vec2 vP;
varying vec2 vE;
void main() {
  vP = ( modelMatrix * vec4( position, 1.0 ) ).xz;
  vE = position.xz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;
const MIST_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uShape;   // half extents, density
uniform float uTime;
uniform float uSeed;
varying vec2 vP;
varying vec2 vE;
float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float noise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
}
void main() {
  vec2 q = vP * 0.55 + uSeed + vec2( uTime * 0.035, uTime * 0.02 );
  float n = noise( q ) * 0.6 + noise( q * 2.3 - uTime * 0.03 ) * 0.4;
  // thin where it meets the walls, so that no layer draws a line on them
  vec2 e = uShape.xy - abs( vE );
  float edge = smoothstep( 0.0, 1.1, min( e.x, e.y ) + 0.35 * ( n - 0.5 ) );
  gl_FragColor = vec4( uColor * ( 0.75 + 0.6 * n ), uShape.z * edge * smoothstep( 0.12, 0.75, n + 0.2 ) );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class PitDressing {
  private readonly model: StaticModel | null = null;
  private readonly time = { value: 0 };

  constructor(ctx: ElementCtx, level: Pick<LevelDef, 'solids' | 'lighting'>) {
    const edges = pitEdges(level.solids);
    if (!edges.length) return;
    const k = new Mesher();
    for (const e of edges) k.at(e.pos, [0, e.yaw, 0], () => nosing(k, e.length));
    this.model = new StaticModel(ctx.root, k, new THREE.Matrix4());

    const used = new Set<SolidDef>();
    for (const v of level.solids) {
      if (v.material !== 'void' || used.has(v)) continue;
      used.add(v);
      const [x0, , z0, x1, y1, z1] = box(v);
      const rim = Math.max(...edges.filter((e) => e.pos[0] > x0 - 0.1 && e.pos[0] < x1 + 0.1 && e.pos[2] > z0 - 0.1 && e.pos[2] < z1 + 0.1).map((e) => e.pos[1]), -Infinity);
      if (!Number.isFinite(rim)) continue;
      // three sheets below the reach of a bridge or a ledge
      const depth = rim - y1;
      [0.5, 0.7, 0.88].forEach((f, i) => {
        const mat = ctx.bin.add(new THREE.ShaderMaterial({
          vertexShader: MIST_VERT, fragmentShader: MIST_FRAG, transparent: true, depthWrite: false,
          uniforms: {
            uColor: { value: new THREE.Color(MIST[level.lighting ?? 'office']) }, uTime: this.time, uSeed: { value: i * 17.3 },
            uShape: { value: new THREE.Vector3((x1 - x0) / 2, (z1 - z0) / 2, 0.42 + 0.2 * i) },
          },
        }));
        const m = new THREE.Mesh(ctx.bin.add(new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2)), mat);
        m.name = 'pit-mist';
        m.position.set((x0 + x1) / 2, rim - depth * f, (z0 + z1) / 2);
        m.renderOrder = -3 - i; // the deepest first
        ctx.root.add(m);
      });
    }
  }

  prime(): void {
    this.model?.ensure();
  }

  render(time: number): void {
    this.time.value = time;
  }

  dispose(): void {
    this.model?.dispose();
  }
}

/** Edge profile in local coordinates: the floor ends at z = 0, the pit is at +Z, `len` along X. */
function nosing(k: Mesher, len: number): void {
  const L = len / 2;
  // checker-free steel angle over the lip, its corner rounded and worn bright
  k.side('metal', [[-0.05, 0.0085], [0.004, 0.0085], [0.0075, 0.005], [0.0075, -0.085], [0.0005, -0.085], [0.0005, 0.0005], [-0.05, 0.0005]], -L, L, { edge: 0.0006, r: [0.001, 0.003, 0.003, 0.001, 0, 0, 0], color: '#a9b0b6', turn: true });
  const n = Math.max(2, Math.round(len / 0.55));
  for (let i = 0; i < n; i++) {
    const x = -L + (len * (i + 0.5)) / n;
    k.at([x, 0.0084, -0.026], [-Math.PI / 2, 0, 0], () => k.lathe('metal', [[0.0085, 0], [0.0078, 0.0016], [0.0045, 0.0028], [0, 0.003]], { seg: 10, color: '#d9dee2', smooth: true }));
    k.at([x, -0.05, 0.0074], null, () => k.lathe('metal', [[0.0105, 0], [0.0105, 0.006], [0.008, 0.0078], [0, 0.0078]], { seg: 6, color: '#8d959c', bevel: 0.003 }));
  }
  // guard light in an aluminium channel under the lip, in lengths with gaps
  const m = Math.max(1, Math.round(len / 1.1));
  for (let i = 0; i < m; i++) {
    const w = len / m - 0.09, x = -L + (len * (i + 0.5)) / m;
    k.box('metal', [w + 0.03, 0.026, 0.02], [x, -0.108, 0.01], { r: 0.003, color: '#6f7880' });
    k.quad('glow', w, 0.012, [x, -0.108, 0.0204], { color: hdr('#ffab3d', 2.4) });
  }
}
