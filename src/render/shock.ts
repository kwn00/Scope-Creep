/**
 * Blow through the room: thin things (leaves, paper, curtains, everything that lets light through) tremble for a moment
 * when something heavy comes down near them. A few uniforms shared by all baked-light materials (lighting/shader.ts);
 * at rest it costs one comparison per vertex. Nothing but the picture moves.
 */
import * as THREE from 'three';

export const SHOCK = {
  /** Where it started (m) and how far it reaches. */
  scShock: { value: new THREE.Vector4(0, 0, 0, 1) },
  /** x: seconds since, y: strength (m) right at the start, 0 = still. */
  scShockT: { value: new THREE.Vector2(0, 0) },
};

/** Seconds until everything is still again. */
export const SHOCK_TIME = 1.6;

export function startShock(x: number, y: number, z: number, reach: number, strength: number): void {
  const left = SHOCK.scShockT.value.y * Math.exp(-2.6 * SHOCK.scShockT.value.x);
  if (left > strength) return; // a stronger one is still going on
  SHOCK.scShock.value.set(x, y, z, reach);
  SHOCK.scShockT.value.set(0, strength);
}

export function advanceShock(dt: number): void {
  const t = SHOCK.scShockT.value;
  if (t.y <= 0) return;
  t.x += dt;
  if (t.x > SHOCK_TIME) t.y = 0;
}

export function stopShock(): void {
  SHOCK.scShockT.value.set(0, 0);
}

export const SHOCK_PARS = /* glsl */ `
uniform vec4 scShock;
uniform vec2 scShockT;
`;

/** Goes right after `begin_vertex`. Neighbouring points move together, so nothing tears. */
export const SHOCK_VERT = /* glsl */ `
if ( scShockT.y > 0.0 ) {
  vec3 scQ = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
  float scD = distance( scQ, scShock.xyz );
  float scT = scShockT.x - scD * 0.035;    // the blow needs its time to get there
  float scA = scShockT.y * exp( - 2.6 * max( scT, 0.0 ) ) * smoothstep( 0.0, 0.06, scT ) * ( 1.0 - smoothstep( 0.35, 1.0, scD / scShock.w ) );
  vec3 scJ = sin( scQ.yzx * vec3( 9.0, 13.0, 11.0 ) + scT * vec3( 38.0, 47.0, 43.0 ) ) + 0.6 * sin( scQ.zxy * vec3( 27.0, 23.0, 31.0 ) - scT * vec3( 71.0, 59.0, 66.0 ) );
  transformed += ( vec4( scJ * vec3( 1.0, 0.6, 1.0 ) * scA, 0.0 ) * modelMatrix ).xyz / dot( modelMatrix[ 0 ].xyz, modelMatrix[ 0 ].xyz );
}
`;
