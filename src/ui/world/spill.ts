/**
 * Light that falls through a doorway when its door opens. The bake knows every door as shut, so each room only has its
 * own light: this adds what comes from the brighter one, as the light of a luminous rectangle (the open part of the
 * doorway) on the floor of the darker one. It multiplies what is there, so the floor keeps its texture and colour.
 * One quad per door, drawn only while there is something to see.
 */
import * as THREE from 'three';
import type { DoorElement } from '../../game/elements/door';
import type { LevelLighting } from '../../lighting/level';

const DEEP = 4.2;
const SIDE = 1.9;

const VERT = /* glsl */ `
varying vec2 vP;    // metres: across the doorway, out of it
void main() {
  vP = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const FRAG = /* glsl */ `
uniform vec3 uGain;     // light of the other room in units of the light here
uniform vec2 uGap;      // half width, height of the opening
varying vec2 vP;
// one edge of the polygon form factor (Lambert): a, b unit vectors to its ends, y up
float edge( vec3 a, vec3 b ) {
  float c = clamp( dot( a, b ), -0.9999, 0.9999 );
  return acos( c ) * cross( a, b ).y / max( length( cross( a, b ) ), 1e-4 );
}
void main() {
  vec3 q = vec3( 0.0, 0.0, max( vP.y, 0.02 ) );
  float x0 = - uGap.x - vP.x, x1 = uGap.x - vP.x, h = max( uGap.y, 1e-3 );
  vec3 a = normalize( vec3( x0, 0.0, - q.z ) ), b = normalize( vec3( x1, 0.0, - q.z ) ), c = normalize( vec3( x1, h, - q.z ) ), d = normalize( vec3( x0, h, - q.z ) );
  float f = abs( edge( a, b ) + edge( b, c ) + edge( c, d ) + edge( d, a ) ) / 6.2831853;
  // ends before its quad does
  f *= ( 1.0 - smoothstep( ${(DEEP * 0.55).toFixed(2)}, ${DEEP.toFixed(2)}, vP.y ) ) * ( 1.0 - smoothstep( uGap.x + ${(SIDE * 0.45).toFixed(2)}, uGap.x + ${SIDE.toFixed(2)}, abs( vP.x ) ) );
  gl_FragColor = vec4( uGain * f, 1.0 );
}`;

/** All of them share one program. */
export function spillMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: 'fx:spill', vertexShader: VERT, fragmentShader: FRAG,
    uniforms: { uGain: { value: new THREE.Vector3() }, uGap: { value: new THREE.Vector2() } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}

interface One {
  door: DoorElement;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  worth: boolean;
}

export class Spill {
  readonly group = new THREE.Group();
  private readonly list: One[] = [];

  constructor(doors: readonly DoorElement[], light: LevelLighting) {
    this.group.name = 'fx:spill';
    const a = { r: 0, g: 0, b: 0 }, b = { r: 0, g: 0, b: 0 };
    for (const door of doors) {
      const { pos, width, cos, sin } = door.frame;
      // both rooms, a step away from the door at the height of the knee, where light on the floor comes from
      const at = (s: number, out: typeof a): boolean => light.ambientAt(pos[0] + sin * 1.3 * s, pos[1] + 0.9, pos[2] + cos * 1.3 * s, out);
      if (!at(1, a) || !at(-1, b)) continue;
      const lum = (c: typeof a): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      const out = lum(a) < lum(b) ? 1 : -1; // towards the darker room
      const dark = out > 0 ? a : b, lit = out > 0 ? b : a;
      const worth = lum(lit) > 1.3 * lum(dark);
      const g = new THREE.BufferGeometry();
      const w = width / 2 + SIDE;
      const p: number[] = [], uv: number[] = [];
      for (const [x, z] of [[-w, 0], [w, 0], [w, DEEP], [-w, DEEP]]) {
        p.push(x, 0.009, (z + 0.1) * out);
        uv.push(x, z + 0.1);
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      // more than the arithmetic says: the eye has got used to the dark room, and the sun in the bright one is not in `lit`
      const k = (l: number, d: number): number => Math.min(11, (4.2 * l) / Math.max(1e-3, d));
      const mat = spillMaterial();
      (mat.uniforms.uGain.value as THREE.Vector3).set(k(lit.r, dark.r), k(lit.g, dark.g), k(lit.b, dark.b));
      (mat.uniforms.uGap.value as THREE.Vector2).x = width / 2;
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = 'fx:spill';
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.rotation.y = Math.atan2(sin, cos);
      mesh.renderOrder = 2;
      mesh.visible = false;
      this.group.add(mesh);
      this.list.push({ door, mesh, mat, worth });
    }
  }

  update(): void {
    for (const s of this.list) {
      const f = s.door.openness;
      s.mesh.visible = s.worth && f > 0.01;
      if (s.mesh.visible) (s.mat.uniforms.uGap.value as THREE.Vector2).y = s.door.frame.height * f;
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const s of this.list) {
      s.mesh.geometry.dispose();
      s.mat.dispose();
    }
    this.list.length = 0;
  }
}
