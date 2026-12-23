/**
 * What an object in the player's hands would really be, in the drafting language of the brand: its footprint and soft
 * shadow on the place where it would come down, projection lines from its corners to there, a dimension line with its
 * true size, and next to it a line-drawn person of 1.75 m. The picture of the object never changes while it is held;
 * these are what grow and shrink. Bright while the size changes, faint when it rests. One instanced draw call.
 *
 * Only reads the level: the place comes from a shape cast with the object's true size, straight down.
 */
import * as THREE from 'three';
import type { ColliderSpec } from '../../catalog';
import { CONFIG } from '../../config';
import { FLAGS, QUERY, RAPIER, ScaledShape, halfExtentY } from '../../game/physics';
import type { Prop } from '../../game/props';
import { clamp, damp, smoothstep, yawFromQuat } from '../../game/util';

const N = 96;
const LINE = 0, GLYPH = 1, SHADE = 2, FIGURE = 3;
/** Cells per side of the grid that says where under the object there is ground. */
const G = 5;
/** How far down a landing place is looked for (m). */
const REACH = 40;
/** The picture of the figure (1.75 m with its hat) covers this much (m), feet at the bottom. */
const FIG_W = 0.96, FIG_TALL = 1.92;

const VERT = /* glsl */ `
attribute vec4 iA;    // point, kind
attribute vec4 iB;    // LINE: other end · GLYPH: offset (px), size (px) · SHADE: half size, turn · FIGURE: size (m)
attribute vec4 iC;    // display colour, strength
attribute vec4 iD;    // LINE: dash (m), width (px), length · GLYPH: uv rect · SHADE: softness, 1 = round
uniform vec2 uRes;
varying vec2 vP;
varying vec4 vC;
varying vec4 vD;
varying vec3 vK;      // kind, size of a pixel in units of vP, half size
void main() {
  float kind = iA.w;
  vC = iC;
  vD = iD;
  vK = vec3( kind, 1.0, 0.0 );
  if ( iC.a < 0.004 ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
  float scale = uRes.y / 720.0;
  vec2 q = position.xy;
  if ( kind < 0.5 ) {
    vec3 a = ( viewMatrix * vec4( iA.xyz, 1.0 ) ).xyz, b = ( viewMatrix * vec4( iB.xyz, 1.0 ) ).xyz;
    const float near = -0.06;
    if ( a.z > near && b.z > near ) { gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); return; }
    if ( a.z > near ) a = mix( b, a, ( near - b.z ) / ( a.z - b.z ) );
    if ( b.z > near ) b = mix( a, b, ( near - a.z ) / ( b.z - a.z ) );
    vec4 ca = projectionMatrix * vec4( a, 1.0 ), cb = projectionMatrix * vec4( b, 1.0 );
    vec2 d = ( cb.xy / cb.w - ca.xy / ca.w ) * uRes;
    d = length( d ) > 1e-3 ? normalize( d ) : vec2( 1.0, 0.0 );
    float w = iD.y * scale;
    float grow = w * 0.5 + 2.5 * scale;
    vec4 c = q.y < 0.0 ? ca : cb;
    c.xy += ( vec2( - d.y, d.x ) * q.x * grow + d * q.y * w * 0.5 ) * 2.0 / uRes * c.w;
    vP = vec2( q.x * grow, ( q.y * 0.5 + 0.5 ) * iD.z );
    vK = vec3( kind, scale, w * 0.5 );
    // lines lie on edges: lift them a little towards the eye
    c.z -= 0.0006 * c.w * smoothstep( 0.2, 3.0, c.w ) + 0.00012 * c.w;
    gl_Position = c;
  } else if ( kind < 1.5 ) {
    vec4 c = projectionMatrix * viewMatrix * vec4( iA.xyz, 1.0 );
    c.xy += ( iB.xy + ( q * 0.5 + 0.5 ) * iB.zw ) * scale * 2.0 / uRes * c.w;
    c.z -= 0.001 * c.w;
    vP = mix( iD.xy, iD.zw, q * 0.5 + 0.5 );
    gl_Position = c;
  } else if ( kind < 2.5 ) {
    float cs = cos( iB.z ), sn = sin( iB.z );
    vec2 h = iB.xy + iD.x;
    vP = q * h;
    vK = vec3( kind, iB.x, iB.y );
    vec3 p = iA.xyz + vec3( cs * vP.x + sn * vP.y, 0.0, - sn * vP.x + cs * vP.y );
    vec4 c = projectionMatrix * viewMatrix * vec4( p, 1.0 );
    // rugs and inlays lie a centimetre or two above the collider: look at the depth of a point that much nearer
    vec3 v = ( viewMatrix * vec4( p, 1.0 ) ).xyz;
    float l = length( v );
    float slope = max( 0.05, abs( cameraPosition.y - p.y ) / l );
    vec4 n = projectionMatrix * vec4( v * ( 1.0 - min( 0.5, 0.03 / slope / l ) ), 1.0 );
    c.z = n.z / n.w * c.w;
    gl_Position = c;
  } else {
    vec3 to = cameraPosition - iA.xyz;
    vec2 side = normalize( vec2( to.z, - to.x ) + 1e-5 );
    vec3 p = iA.xyz + vec3( side.x, 0.0, side.y ) * q.x * 0.5 * iB.x + vec3( 0.0, ( q.y * 0.5 + 0.5 ) * iB.y, 0.0 );
    vec4 c = projectionMatrix * viewMatrix * vec4( p, 1.0 );
    vP = mix( iD.xy, iD.zw, q * 0.5 + 0.5 );
    // metres per pixel
    vK = vec3( kind, 2.0 * c.w / ( projectionMatrix[ 1 ][ 1 ] * uRes.y ), scale );
    gl_Position = c;
  }
}`;

const FRAG = /* glsl */ `
uniform sampler2D tMap;        // r: glyphs, g: distance to the figure's outline
uniform float uWhite;
uniform float uGround[ ${G * G} ];
varying vec2 vP;
varying vec4 vC;
varying vec4 vD;
varying vec3 vK;
float ground( vec2 uv ) {
  vec2 p = clamp( uv, 0.0, 1.0 ) * ${(G - 1).toFixed(1)};
  vec2 i = min( floor( p ), ${(G - 2).toFixed(1)} ), f = p - i;
  int k = int( i.y ) * ${G} + int( i.x );
  return mix( mix( uGround[ k ], uGround[ k + 1 ], f.x ), mix( uGround[ k + ${G} ], uGround[ k + ${G + 1} ], f.x ), f.y );
}
void main() {
  float ink = 0.0, dark = 0.0;
  if ( vK.x < 0.5 ) {
    float d = abs( vP.x );
    ink = 1.0 - smoothstep( vK.z - 0.55 * vK.y, vK.z + 0.55 * vK.y, d );
    dark = 0.34 * ( 1.0 - smoothstep( vK.z, vK.z + 2.4 * vK.y, d ) );
    if ( vD.x > 0.0 ) {
      float c = abs( fract( vP.y / vD.x ) - 0.5 );
      float on = 1.0 - smoothstep( 0.24, 0.3, c );
      ink *= on;
      dark *= on;
    }
  } else if ( vK.x < 1.5 ) {
    ink = smoothstep( 0.3, 0.62, texture2D( tMap, vP ).r );
    dark = 0.8 * smoothstep( 0.02, 0.5, texture2D( tMap, vP, 2.3 ).r );
  } else if ( vK.x < 2.5 ) {
    vec2 h = vK.yz;
    float s = vD.x;
    float f;
    if ( vD.y > 0.5 ) f = 1.0 - smoothstep( h.x - s, h.x + s, length( vP ) );
    else {
      vec2 e = 1.0 - smoothstep( h - s, h + s, abs( vP ) );
      f = e.x * e.y;
    }
    f *= ground( vP / ( 2.0 * ( h + s ) ) + 0.5 );
    f *= vC.a;
    #ifdef TONE_MAPPING
      f = 1.0 - pow( 1.0 - f, 0.4545 ); // straight to the screen (tier low): mixed in display values, not in light
    #endif
    gl_FragColor = vec4( vec3( 0.0 ), f );
    return;
  } else {
    // metres from the outline, positive inside
    float d = ( texture2D( tMap, vP ).g - 0.5 ) * 0.5;
    float w = 0.8 * vK.z * vK.y, e = 0.6 * vK.y;
    ink = 1.0 - smoothstep( w - e, w + e, abs( d ) );
    dark = max( 0.3 * ( 1.0 - smoothstep( w, w + 2.6 * vK.y, abs( d ) ) ), 0.16 * smoothstep( - e, e, d ) );
  }
  gl_FragColor = vec4( vC.rgb * uWhite, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  float on = vC.a;
  #ifdef TONE_MAPPING
    ink = pow( ink, 0.6 );
    on = pow( on, 0.6 );
    dark *= 0.5;
  #endif
  gl_FragColor = vec4( gl_FragColor.rgb * ink * on, ( ink + ( 1.0 - ink ) * dark ) * on );
}`;

/** Where the object would come down. */
interface Landing {
  ok: boolean;
  /** Ground under it, and the gap between that and its underside (m). */
  y: number;
  gap: number;
}

const IVORY = [1, 0.95, 0.84] as const;
const CORAL = [1, 0.36, 0.22] as const;
type Ink = readonly [number, number, number];

const STAMP = 0.42;

export class Guide {
  readonly object: THREE.Mesh;
  private readonly a: THREE.InstancedBufferAttribute;
  private readonly b: THREE.InstancedBufferAttribute;
  private readonly c: THREE.InstancedBufferAttribute;
  private readonly d: THREE.InstancedBufferAttribute;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private n = 0;
  private atlas: Atlas | null = null;
  private shape: { spec: ColliderSpec; s: ScaledShape } | null = null;
  private readonly ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  private readonly ground = new Float32Array(G * G).fill(1);
  private readonly probed = new THREE.Vector4(1e9, 0, 0, 0);
  private probeAge = 0;

  private shown = 0;
  private active = 0;
  private figure = 0;
  private lastScale = 0;
  private heldFor = 0;
  /** After letting go: the footprint snaps shut where the object comes down. */
  private stampT = 1;
  private readonly last = { hx: 0, hz: 0, yaw: 0, x: 0, y: 0, z: 0, round: false };

  private readonly right = new THREE.Vector3();
  private readonly edges = [new THREE.Vector4(0, 0, 1, -1), new THREE.Vector4(0, 0, 1, 1)] as const;
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly size = new THREE.Vector2();

  constructor() {
    const g = this.geo;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name: string): THREE.InstancedBufferAttribute => {
      const x = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
      x.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, x);
      return x;
    };
    this.a = attr('iA');
    this.b = attr('iB');
    this.c = attr('iC');
    this.d = attr('iD');
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      name: 'fx:guide', vertexShader: VERT, fragmentShader: FRAG,
      uniforms: { tMap: { value: null }, uWhite: { value: 1 }, uRes: { value: new THREE.Vector2(1280, 720) }, uGround: { value: this.ground } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.object = new THREE.Mesh(g, this.mat);
    this.object.name = 'fx:guide';
    this.object.frustumCulled = false;
    this.object.renderOrder = 6e5;
    this.object.visible = false;
    this.object.onBeforeRender = (r) => {
      const gl = r as THREE.WebGLRenderer;
      const rt = gl.getRenderTarget();
      const u = this.mat.uniforms.uRes.value as THREE.Vector2;
      if (rt) u.set(rt.width, rt.height);
      else u.copy(gl.getDrawingBufferSize(this.size));
      this.mat.uniformsNeedUpdate = true;
    };
  }

  /**
   * `held`: what is in the player's hands (null: nothing), `free`: could it be let go here.
   * `white`: scene radiance that shows as paper white.
   */
  update(world: RAPIER.World, held: Prop | null, scale: number, free: boolean, camera: THREE.PerspectiveCamera, white: number, dt: number): void {
    this.n = 0;
    const u = this.mat.uniforms;
    u.uWhite.value = white;
    if (held) {
      this.heldFor += dt;
      const rate = this.lastScale > 0 && dt > 0 ? Math.abs(Math.log(scale / this.lastScale)) / dt : 0;
      this.lastScale = scale;
      // wakes up at once, dozes off slowly
      const want = Math.min(1, rate / 1.6);
      this.active = want > this.active ? damp(this.active, want, 16, dt) : damp(this.active, want, 1.7, dt);
      this.shown = damp(this.shown, free && this.heldFor > 0.1 ? 1 : 0, free ? 13 : 22, dt);
      if (this.shown > 0.01) this.draw(world, held, scale, camera, dt);
    } else {
      this.heldFor = 0;
      this.lastScale = 0;
      this.active = 0;
      this.shown = 0;
      this.figure = 0;
    }
    if (this.stampT < 1) {
      this.stampT = Math.min(1, this.stampT + dt / STAMP);
      this.drawStamp();
    }
    this.geo.instanceCount = this.n;
    this.object.visible = this.n > 0;
    if (!this.n) return;
    this.atlas ??= buildAtlas();
    u.tMap.value = this.atlas.texture;
    for (const x of [this.a, this.b, this.c, this.d]) x.needsUpdate = true;
  }

  get materials(): THREE.Material[] { return [this.mat]; }

  /** Lettering and figure take a few hundredths of a second to draw: before they are needed. */
  warm(): void {
    this.atlas ??= buildAtlas();
  }

  /** The object was let go: its footprint snaps shut around the place where it comes down. */
  stamp(): void {
    if (this.last.hx > 0) this.stampT = 0;
  }

  clear(): void {
    this.stampT = 1;
    this.shown = this.active = this.figure = this.heldFor = this.lastScale = 0;
    this.last.hx = 0;
    this.n = 0;
    this.geo.instanceCount = 0;
    this.object.visible = false;
  }

  // ───────────────────────────── drawing ─────────────────────────────

  private readonly landing: Landing = { ok: false, y: 0, gap: 0 };

  private land(world: RAPIER.World, p: Prop, scale: number, bottom: number): Landing {
    const spec = p.spec.collider;
    if (this.shape?.spec !== spec) this.shape = { spec, s: new ScaledShape(spec) };
    const out = this.landing;
    // a hair smaller, so that a wall it leans on does not count as ground
    const hit = world.castShape(p.curPos, p.curQuat, DOWN, this.shape.s.set(scale * 0.985), 0, REACH, false, FLAGS.EXCLUDE_SENSORS, QUERY.hold, undefined, p.body);
    out.ok = !!hit;
    out.gap = hit ? Math.max(0, hit.time_of_impact - scale * 0.015 * 0.5) : REACH;
    out.y = bottom - out.gap;
    return out;
  }

  private draw(world: RAPIER.World, p: Prop, scale: number, camera: THREE.PerspectiveCamera, dt: number): void {
    const spec = p.spec.collider;
    const c = p.mesh.position;
    const hy = halfExtentY(spec, scale, p.curQuat);
    const bottom = c.y - hy;
    const L = this.land(world, p, scale, p.curPos.y - hy);
    const round = spec.shape !== 'box';
    const hx = scale * (spec.shape === 'box' ? spec.half[0] : spec.radius);
    const hz = scale * (spec.shape === 'box' ? spec.half[2] : spec.radius);
    const yaw = yawFromQuat(p.curQuat);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    const dist = c.distanceTo(camera.position);
    /** Metres of a pixel (at 720 lines) where the object is. */
    const px = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / 720;
    const S = this.shown;
    const hot = this.active;
    const at = (x: number, z: number, y: number, out: THREE.Vector3): THREE.Vector3 => out.set(c.x + cos * x + sin * z, y, c.z - sin * x + cos * z);
    Object.assign(this.last, { hx: L.ok ? hx : 0, hz, yaw, x: c.x, y: L.y, z: c.z, round });

    if (L.ok) {
      // what it covers and shades
      this.sound(world, p, c.x, c.z, L.y, cos, sin, hx, hz);
      const size = Math.max(hx, hz);
      const soft = clamp(0.1 * size + 0.32 * L.gap, 0.01, size * 0.9);
      this.shade(c.x, L.y + 0.006, c.z, hx, hz, yaw, soft, S * 0.42 * (1 / (1 + (L.gap / (size * 2.2 + 0.2)) ** 2)), round);
      this.footprint(c.x, L.y + 0.008, c.z, hx, hz, cos, sin, round, S * (0.5 + 0.5 * hot), 1, IVORY);
      // projection lines
      if (L.gap > Math.max(0.05, 4 * px)) {
        const k = S * (0.24 + 0.4 * hot);
        const dash = Math.max(0.03, 11 * px);
        const pts: Array<[number, number]> = round ? [[hx, 0], [-hx, 0], [0, hz], [0, -hz]] : [[hx, hz], [-hx, hz], [-hx, -hz], [hx, -hz]];
        for (const [x, z] of pts) {
          const top = spec.shape === 'ball' ? c.y : bottom;
          at(x, z, top, this.v);
          at(x, z, L.y, this.w);
          this.line(this.v, this.w, IVORY, k, 1.2, dash);
        }
      }
    }

    // true size
    this.right.setFromMatrixColumn(camera.matrixWorld, 0);
    this.right.y = 0;
    this.right.normalize();
    const R = this.right;
    // how far its outline goes to the side, measured where its middle is: the near edges look wider than they are
    let reach = hx * (dist / Math.max(0.2, Math.sqrt(Math.max(0, dist * dist - hx * hx))));
    /** The upright edges that make the outline on the left and on the right, and how near they are (1 = like the middle). */
    const E = this.edges;
    if (round) {
      for (const e of E) e.set(R.x * hx * e.w, R.z * hx * e.w, 1, e.w);
    } else {
      reach = 0;
      const fx = (c.x - camera.position.x) / dist, fz = (c.z - camera.position.z) / dist;
      const far = [0, 0];
      for (const sx of [-hx, hx]) for (const sz of [-hz, hz]) {
        const x = cos * sx + sin * sz, z = -sin * sx + cos * sz;
        const near = Math.max(0.3, 1 + (x * fx + z * fz) / dist);
        const at = (x * R.x + z * R.z) / near;
        const i = at < 0 ? 0 : 1;
        if (Math.abs(at) > far[i]) {
          far[i] = Math.abs(at);
          E[i].set(x, z, near, E[i].w);
        }
      }
      reach = Math.max(far[0], far[1]);
    }
    const half = 360 * px * camera.aspect;
    const k = S * (0.4 + 0.6 * hot);
    const gap = 15 * px;
    const long = Math.max(hx, hz);
    if (long > hy * 2.4 && !round) this.acrossDim(c, bottom, hx, hz, cos, sin, camera, px, k);
    else if (reach + 90 * px < half) {
      // on the side where nothing stands in front of it
      const open = (s: number): boolean => this.inSight(world, p, camera.position, this.v.copy(c).addScaledVector(R, s * (reach + gap + 24 * px)));
      if (this.sideFor <= 0) {
        const want = open(1) || !open(-1) ? 1 : -1;
        if (want !== this.side) this.sideFor = 0.35; // no flicker while it passes a pillar
        this.side = want;
      } else this.sideFor -= dt;
      const side = this.side;
      // beside that edge and as far away as it is, so that it is exactly as long in the picture
      const e = E[side < 0 ? 0 : 1];
      const q = px * e.z;
      const y0 = c.y - hy, y1 = c.y + hy;
      const P = (pixels: number, y: number, out: THREE.Vector3): THREE.Vector3 => out.set(c.x + e.x + R.x * side * pixels * q, y, c.z + e.y + R.z * side * pixels * q);
      this.line(P(15, y0, this.v), P(15, y1, this.w), IVORY, k, 1.5);
      for (const y of [y0, y1]) {
        this.line(P(4, y, this.v), P(21, y, this.w), IVORY, k * 0.7, 1.2);
        this.line(P(10.5, y - 4.5 * q, this.v), P(19.5, y + 4.5 * q, this.w), IVORY, k, 2.2);
      }
      this.text(sizeText(2 * hy), P(15, c.y, this.v), 10 * side, k, 19);
    }

    // somebody to compare with
    const wantFig = L.ok ? this.standFigure(world, p, c, L.y, R, reach, px, dist, half, camera) : 0;
    this.figure = damp(this.figure, wantFig, wantFig > this.figure ? 9 : 14, dt);
    if (this.figure > 0.01) {
      const f = this.figAt;
      const uv = (this.atlas ??= buildAtlas()).figure;
      this.put(FIGURE, f.x, f.y + 0.004, f.z, FIG_W, FIG_TALL, 0, 0, IVORY, S * this.figure * (0.42 + 0.58 * hot), uv[0], uv[1], uv[2], uv[3]);
    }
  }
  private readonly figAt = new THREE.Vector3();

  /** Dimension along the longest side of something flat, on the ground in front of it. */
  private acrossDim(c: THREE.Vector3, y: number, hx: number, hz: number, cos: number, sin: number, camera: THREE.PerspectiveCamera, px: number, k: number): void {
    const alongX = hx >= hz;
    const half = alongX ? hx : hz, deep = alongX ? hz : hx;
    // the long axis and the way out of the long side that faces the eye
    const ax = alongX ? cos : sin, az = alongX ? -sin : cos;
    let nx = alongX ? sin : cos, nz = alongX ? cos : -sin;
    if ((camera.position.x - c.x) * nx + (camera.position.z - c.z) * nz < 0) { nx = -nx; nz = -nz; }
    const off = deep + 18 * px;
    const P = (s: number, o: number, out: THREE.Vector3): THREE.Vector3 => out.set(c.x + ax * s + nx * o, y, c.z + az * s + nz * o);
    this.line(P(-half, off, this.v), P(half, off, this.w), IVORY, k, 1.5);
    for (const s of [-half, half]) {
      this.line(P(s, deep + 4 * px, this.v), P(s, off + 6 * px, this.w), IVORY, k * 0.7, 1.2);
      this.line(P(s - 5 * px, off - 5 * px, this.v), P(s + 5 * px, off + 5 * px, this.w), IVORY, k, 2.2);
    }
    this.text(sizeText(2 * half), P(0, off, this.v), 0, k, 19, true);
  }

  /** How visible the figure may be, and where it stands: beside the object, on the same ground. */
  private standFigure(world: RAPIER.World, p: Prop, c: THREE.Vector3, y: number, R: THREE.Vector3, reach: number, px: number, dist: number, half: number, camera: THREE.PerspectiveCamera): number {
    const near = smoothstep(3.4, 5.2, dist);
    if (near <= 0) return 0;
    // across from the numbers; behind them if there is no room
    for (const [s, more] of [[-this.side, 0], [this.side, 84 * px]]) {
      const x = reach + Math.max(0.5, 30 * px) + more;
      if (x + 0.4 > half) continue;
      const f = this.v.copy(c).addScaledVector(R, s * x);
      const r = this.ray;
      r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
      r.origin.x = f.x; r.origin.y = y + 0.6; r.origin.z = f.z;
      const g = world.castRay(r, 1.2, true, FLAGS.EXCLUDE_SENSORS, QUERY.hold, undefined, p.body);
      if (!g) continue;
      f.y = y + 0.6 - g.timeOfImpact + 1; // chest height: nobody stands inside a wall or behind one
      if (!this.inSight(world, p, camera.position, f)) continue;
      this.figAt.set(f.x, f.y - 1, f.z);
      return near;
    }
    return 0;
  }

  /** Nothing solid between the eye and a point. */
  private inSight(world: RAPIER.World, p: Prop, eye: THREE.Vector3, to: THREE.Vector3): boolean {
    const r = this.ray;
    const x = to.x - eye.x, y = to.y - eye.y, z = to.z - eye.z;
    const d = Math.hypot(x, y, z);
    r.origin.x = eye.x; r.origin.y = eye.y; r.origin.z = eye.z;
    r.dir.x = x / d; r.dir.y = y / d; r.dir.z = z / d;
    return world.castRay(r, d - 0.05, true, FLAGS.EXCLUDE_SENSORS, QUERY.hold, undefined, p.body) === null;
  }
  /** Side of the numbers (1 = right) and how long it stays. */
  private side = 1;
  private sideFor = 0;

  /** Is there ground under every part of the footprint? */
  private sound(world: RAPIER.World, p: Prop, x: number, z: number, y: number, cos: number, sin: number, hx: number, hz: number): void {
    // the same place as a moment ago: nothing to ask
    const w = this.probed;
    if (Math.abs(x - w.x) + Math.abs(z - w.z) < 0.02 * hx && Math.abs(y - w.y) < 0.004 && Math.abs(hx - w.w) < 0.02 * hx && ++this.probeAge < 12) return;
    this.probeAge = 0;
    w.set(x, y, z, hx);
    const r = this.ray;
    r.dir.x = 0; r.dir.y = -1; r.dir.z = 0;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const u = (i / (G - 1) - 0.5) * 2.3 * hx, v = (j / (G - 1) - 0.5) * 2.3 * hz;
      r.origin.x = x + cos * u + sin * v;
      r.origin.y = y + 0.04;
      r.origin.z = z - sin * u + cos * v;
      const hit = world.castRay(r, 0.12, true, FLAGS.EXCLUDE_SENSORS, QUERY.hold, undefined, p.body);
      this.ground[j * G + i] = hit ? 1 : 0;
    }
  }

  private footprint(x: number, y: number, z: number, hx: number, hz: number, cos: number, sin: number, round: boolean, k: number, grow: number, ink: Ink): void {
    const at = (u: number, v: number, out: THREE.Vector3): THREE.Vector3 => out.set(x + cos * u + sin * v, y, z - sin * u + cos * v);
    if (round) {
      const n = 20, R = hx * grow;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2;
        const strong = i % 5 === 0;
        this.line(at(Math.cos(a) * R, Math.sin(a) * R, this.v), at(Math.cos(b) * R, Math.sin(b) * R, this.w), ink, k * (strong ? 1 : 0.45), strong ? 2.2 : 1.4);
      }
      return;
    }
    const X = hx * grow, Z = hz * grow;
    const l = Math.min(X, Z) * 0.36;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      this.line(at(sx * X, sz * Z, this.v), at(sx * (X - l), sz * Z, this.w), ink, k, 2.2);
      this.line(at(sx * X, sz * Z, this.v), at(sx * X, sz * (Z - l), this.w), ink, k, 2.2);
    }
    for (const s of [-1, 1]) {
      this.line(at(-X + l, s * Z, this.v), at(X - l, s * Z, this.w), ink, k * 0.4, 1.2);
      this.line(at(s * X, -Z + l, this.v), at(s * X, Z - l, this.w), ink, k * 0.4, 1.2);
    }
  }

  private drawStamp(): void {
    const { x, y, z, hx, hz, yaw, round } = this.last;
    const t = this.stampT;
    // in from outside, a short rest, gone
    const e = 1 - (1 - Math.min(1, t / 0.45)) ** 3;
    const k = (1 - smoothstep(0.5, 1, t)) * Math.min(1, t * 8);
    this.footprint(x, y + 0.01, z, hx, hz, Math.cos(yaw), Math.sin(yaw), round, k, 1.28 - 0.28 * e, IVORY);
  }

  // ───────────────────────────── instances ─────────────────────────────

  private put(kind: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, bw: number, ink: Ink, k: number, dx: number, dy: number, dz: number, dw: number): void {
    if (this.n >= N || k < 0.004) return;
    const i = this.n++;
    this.a.setXYZW(i, ax, ay, az, kind);
    this.b.setXYZW(i, bx, by, bz, bw);
    this.c.setXYZW(i, ink[0], ink[1], ink[2], k);
    this.d.setXYZW(i, dx, dy, dz, dw);
  }

  private line(a: THREE.Vector3, b: THREE.Vector3, ink: Ink, k: number, width: number, dash = 0): void {
    this.put(LINE, a.x, a.y, a.z, b.x, b.y, b.z, 0, ink, k, dash, width, dash > 0 ? a.distanceTo(b) : 1, 0);
  }

  private shade(x: number, y: number, z: number, hx: number, hz: number, yaw: number, soft: number, k: number, round: boolean): void {
    this.put(SHADE, x, y, z, hx, hz, yaw, 0, IVORY, k, soft, round ? 1 : 0, 0, 0);
  }

  /** `dx`: pixels to the right of the point where it begins (negative: to the left, where it ends); `below`: centred under it. */
  private text(s: string, at: THREE.Vector3, dx: number, k: number, size: number, below = false): void {
    const A = (this.atlas ??= buildAtlas());
    const f = size / A.line;
    let w = 0;
    for (const ch of s) w += (A.glyphs.get(ch)?.w ?? 8) * f;
    let x = below ? -w / 2 : dx < 0 ? dx - w : dx;
    const y = below ? -size - 9 : -size / 2;
    for (const ch of s) {
      const g = A.glyphs.get(ch);
      if (!g) continue;
      const cw = g.w * f;
      if (ch !== ' ') this.put(GLYPH, at.x, at.y, at.z, x - A.pad * f, y, (g.w + 2 * A.pad) * f, size, IVORY, k, g.u0, g.v0, g.u1, g.v1);
      x += cw;
    }
  }

  /** A mark in another colour where something was refused. */
  static readonly REFUSED = CORAL;

  dispose(): void {
    this.object.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
    this.atlas?.texture.dispose();
    this.atlas = null;
  }
}

const DOWN = Object.freeze({ x: 0, y: -1, z: 0 });

/** 6 cm · 85 cm · 1.72 m · 12.4 m */
export function sizeText(m: number): string {
  if (m < 0.995) return `${Math.max(1, Math.round(m * 100))} cm`;
  return `${m.toFixed(m < 9.95 ? 2 : 1)} m`;
}

// ───────────────────────────── lettering and figure ─────────────────────────────

interface Atlas {
  texture: THREE.DataTexture;
  glyphs: Map<string, { u0: number; v0: number; u1: number; v1: number; w: number }>;
  line: number;
  pad: number;
  figure: [number, number, number, number];
}

const AW = 512, AH = 256;
const FW = 96, FH = 192; // picture of the figure: 1 cm per pixel

function buildAtlas(): Atlas {
  const line = 60, pad = 4;
  const glyphs: Atlas['glyphs'] = new Map();
  const data = new Uint8Array(AW * AH * 4);
  const canvas = document.createElement('canvas');
  canvas.width = AW;
  canvas.height = AH;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (g) {
    g.fillStyle = '#fff';
    g.font = "700 46px 'Scope Display','Pretendard',system-ui,sans-serif";
    g.textBaseline = 'middle';
    let x = 0, row = 0;
    for (const ch of '0123456789.cm ') {
      const w = Math.ceil(g.measureText(ch).width);
      if (x + w + 2 * pad > AW - FW - 8) { x = 0; row++; }
      g.fillText(ch, x + pad, row * line + line / 2 + 2);
      // data textures start at the bottom row
      glyphs.set(ch, { u0: x / AW, u1: (x + w + 2 * pad) / AW, v0: 1 - ((row + 1) * line) / AH, v1: 1 - (row * line) / AH, w });
      x += w + 2 * pad;
    }
    const px = g.getImageData(0, 0, AW, AH).data;
    for (let y = 0; y < AH; y++) for (let i = 0; i < AW; i++) data[((AH - 1 - y) * AW + i) * 4] = px[(y * AW + i) * 4 + 3];
    // the figure: a contractor with a hard hat, one hand on the hip
    g.clearRect(0, 0, AW, AH);
    g.save();
    g.translate(FW / 2, FH - 2);
    g.scale(100, -100);
    drawFigure(g);
    g.restore();
    const f = g.getImageData(0, 0, FW, FH).data;
    const inside = new Uint8Array(FW * FH);
    for (let i = 0; i < inside.length; i++) inside[i] = f[i * 4 + 3] > 127 ? 1 : 0;
    const out = distance(inside, FW, FH, 0), inn = distance(inside, FW, FH, 1);
    const x0 = AW - FW;
    for (let y = 0; y < FH; y++) for (let i = 0; i < FW; i++) {
      const k = y * FW + i;
      const d = (inside[k] ? inn[k] - 0.5 : -(out[k] - 0.5)) / 100; // metres
      data[((AH - 1 - y) * AW + x0 + i) * 4 + 1] = Math.round(clamp(0.5 + d / 0.5, 0, 1) * 255);
    }
  }
  const t = new THREE.DataTexture(data, AW, AH);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return { texture: t, glyphs, line, pad, figure: [(AW - FW + 0.5) / AW, (AH - FH + 0.5) / AH, (AW - 0.5) / AW, (AH - 0.5) / AH] };
}

/** Metres, y up, feet at 0. */
function drawFigure(g: CanvasRenderingContext2D): void {
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineCap = g.lineJoin = 'round';
  const limb = (w: number, ...p: number[]): void => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
    g.stroke();
  };
  const blob = (x: number, y: number, rx: number, ry: number): void => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  };
  // legs, one a little in front, shoes
  limb(0.135, -0.082, 0.9, -0.105, 0.5, -0.12, 0.09);
  limb(0.135, 0.082, 0.9, 0.12, 0.5, 0.15, 0.09);
  limb(0.075, -0.115, 0.042, -0.185, 0.04);
  limb(0.075, 0.145, 0.042, 0.225, 0.04);
  // jacket
  g.beginPath();
  g.moveTo(-0.07, 1.47);
  g.bezierCurveTo(-0.17, 1.46, -0.225, 1.42, -0.225, 1.33);
  g.bezierCurveTo(-0.2, 1.15, -0.165, 1.05, -0.18, 0.82);
  g.lineTo(0.18, 0.82);
  g.bezierCurveTo(0.165, 1.05, 0.2, 1.15, 0.225, 1.33);
  g.bezierCurveTo(0.225, 1.42, 0.17, 1.46, 0.07, 1.47);
  g.closePath();
  g.fill();
  // arms: one hangs with a roll of drawings, one rests on the hip
  limb(0.092, -0.205, 1.36, -0.265, 1.1, -0.262, 0.87);
  limb(0.092, 0.2, 1.36, 0.335, 1.13, 0.2, 0.96);
  limb(0.06, -0.335, 0.98, -0.2, 0.7);
  // head and hat
  limb(0.095, 0, 1.44, 0, 1.52);
  blob(0, 1.585, 0.088, 0.112);
  g.beginPath();
  g.ellipse(0, 1.635, 0.118, 0.115, 0, 0, Math.PI);
  g.fill();
  limb(0.026, -0.135, 1.64, 0.155, 1.632);
}

/** Distance (pixels) to the nearest cell with the value `v` turned over: brute force along rows, then columns. */
function distance(cells: Uint8Array, w: number, h: number, v: number): Float32Array {
  const row = new Float32Array(w * h).fill(1e4);
  for (let y = 0; y < h; y++) {
    let last = -1e4;
    for (let x = 0; x < w; x++) {
      if (cells[y * w + x] !== v) last = x;
      row[y * w + x] = x - last;
    }
    last = 1e4;
    for (let x = w - 1; x >= 0; x--) {
      if (cells[y * w + x] !== v) last = x;
      row[y * w + x] = Math.min(row[y * w + x], last - x);
    }
  }
  const out = new Float32Array(w * h);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
    let best = 1e9;
    for (let k = Math.max(0, y - 40); k < Math.min(h, y + 41); k++) {
      const d = row[k * w + x];
      best = Math.min(best, d * d + (k - y) * (k - y));
    }
    out[y * w + x] = Math.sqrt(best);
  }
  return out;
}
