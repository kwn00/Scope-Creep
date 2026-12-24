/** Render module: everything that can be checked without a GPU. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { exposureFor, inverseLook, meter, viewBlock } from '../src/render/direct';
import { adaptation, DEFAULT_GRADE, whiteBalance } from '../src/render/grade';
import { lodReady, MeshChunks } from '../src/render/chunks';
import { GpuTimer } from '../src/render/gpuTimer';
import { DepthPicture, type OccluderBox } from '../src/render/occlusion';
import { ATTRS, buildLods, patched, seamLock } from '../src/render/lod';
import { ChangeWatch, liveLamp, wrapFragmentSource } from '../src/render/gbuffer';
import { NOISE_SIZE, blueNoiseBytes, noisePhase } from '../src/render/noise';
import { jitterAt, jitterPhases } from '../src/render/passes/taa';
import { QUALITY_PROFILES } from '../src/render/quality';
import { addsLight, filmic, greyLook, LOOK, multipliesLight, VIEW_BLOCK, VIEW_FLOATS } from '../src/render/tonemap';

const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

describe('filmic tone curve', () => {
  it('is monotonic, neutral on greys, black at 0 and white far up', () => {
    let last = -1;
    for (let e = -10; e <= 6; e += 0.05) {
      const v = 2 ** e;
      const [r, g, b] = filmic([v, v, v]);
      expect(Math.abs(r - g) + Math.abs(g - b)).toBeLessThan(1e-6);
      expect(g).toBeGreaterThanOrEqual(last - 1e-9);
      last = g;
    }
    expect(filmic([0, 0, 0])[1]).toBeLessThan(1e-4);
    expect(last).toBeGreaterThan(0.99);
    const mid = filmic([0.18, 0.18, 0.18])[1];
    expect(mid).toBeGreaterThan(0.15);
    expect(mid).toBeLessThan(0.2);
  });

  it('has no visible step where its sections meet', () => {
    let prev = filmic([0.001, 0.001, 0.001])[1];
    for (let v = 0.002; v < 1.2; v += 0.001) {
      const y = filmic([v, v, v])[1];
      expect(y - prev).toBeLessThan(0.0022);
      prev = y;
    }
  });

  it('keeps the hue of saturated accents and stays in gamut', () => {
    const hue = (c: readonly number[]) => {
      const o: { h: number; s: number; l: number } = { h: 0, s: 0, l: 0 };
      new THREE.Color(c[0], c[1], c[2]).getHSL(o, THREE.LinearSRGBColorSpace);
      return o.h * 360;
    };
    for (const base of [[0.75, 0.12, 0.06], [0.05, 0.4, 0.33], [0.05, 0.08, 0.8], [0.9, 0.4, 0.02]]) {
      for (const e of [0.25, 0.5, 1, 2]) {
        const c = base.map((v) => v * e) as [number, number, number];
        const out = filmic(c);
        for (const v of out) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        const d = Math.abs(((hue(out) - hue(c) + 540) % 360) - 180);
        expect(d).toBeLessThan(12);
      }
    }
  });
});

describe('white balance', () => {
  it('is the identity at 0/0, keeps grey luminance, warms and cools', () => {
    const at = (t: number, g: number) => {
      const m = whiteBalance(t, g);
      return [m[0] + m[1] + m[2], m[3] + m[4] + m[5], m[6] + m[7] + m[8]];
    };
    for (const v of at(0, 0)) expect(v).toBeCloseTo(1, 2);
    expect(lum(at(0.5, 0.2))).toBeCloseTo(1, 5);
    expect(at(0.4, 0)[0]).toBeGreaterThan(at(0.4, 0)[2]);
    expect(at(-0.4, 0)[0]).toBeLessThan(at(-0.4, 0)[2]);
  });
});

describe('temporal jitter', () => {
  it('is zero-mean and inside one pixel for every scale the governor can pick', () => {
    const v = new THREE.Vector2();
    for (const s of [0.5, 0.6, 0.75, 1]) {
      const n = jitterPhases(s);
      expect(n).toBeGreaterThanOrEqual(8);
      let x = 0;
      let y = 0;
      for (let i = 0; i < n; i++) {
        jitterAt(i, n, v);
        expect(Math.max(Math.abs(v.x), Math.abs(v.y))).toBeLessThan(0.62);
        x += v.x;
        y += v.y;
      }
      expect(Math.abs(x) + Math.abs(y)).toBeLessThan(1e-9);
    }
  });
});

describe('blue noise', () => {
  it('is a uniform 64 × 64 mask whose neighbours differ', () => {
    const b = blueNoiseBytes();
    expect(b.length).toBeGreaterThanOrEqual(NOISE_SIZE * NOISE_SIZE);
    const px = b.length / (NOISE_SIZE * NOISE_SIZE);
    let sum = 0;
    let diff = 0;
    const at = (x: number, y: number) => b[((y & 63) * NOISE_SIZE + (x & 63)) * px];
    for (let y = 0; y < NOISE_SIZE; y++) for (let x = 0; x < NOISE_SIZE; x++) {
      sum += at(x, y);
      diff += Math.abs(at(x, y) - at(x + 1, y));
    }
    const n = NOISE_SIZE * NOISE_SIZE;
    expect(sum / n).toBeGreaterThan(125);
    expect(sum / n).toBeLessThan(130);
    // white noise averages 85; a blue-noise mask pushes neighbours further apart
    expect(diff / n).toBeGreaterThan(95);
    const p = noisePhase(12345, new THREE.Vector2());
    expect(p.x).toBeGreaterThanOrEqual(0);
    expect(p.x).toBeLessThan(1);
  });
});

describe('G-buffer shader wrapper', () => {
  const src = (type: string) => `#version 300 es\n#define varying in\nlayout(location = 0) out highp vec4 pc_fragColor;\n#define gl_FragColor pc_fragColor\nprecision highp float;\nprecision highp int;\n#define SHADER_TYPE ${type}\nvoid main() { gl_FragColor = vec4(1.0); }\n`;
  it('gives every material all four outputs exactly once', () => {
    const w = wrapFragmentSource(src('MeshStandardMaterial'));
    for (const n of ['sc_gNormal', 'sc_gSpec', 'sc_gRadiance']) expect(w).toContain(`out highp vec4 ${n};`);
    expect(w.match(/#undef main/g)).toHaveLength(1);
    expect(w).toContain('sc_surfaceMain();');
    expect(wrapFragmentSource(w)).toBe(w);
  });
  it('lets no NaN or infinity out of any output', () => {
    const w = wrapFragmentSource(src('MeshStandardMaterial'));
    const tail = w.slice(w.lastIndexOf('sc_surfaceMain();'));
    for (const n of ['pc_fragColor.rgb', 'sc_gNormal.xyz', 'sc_gRadiance.rgb']) {
      expect(tail).toMatch(new RegExp(`if \\(!\\(dot\\(abs\\(${n.replace('.', '\\.')}\\), vec3\\(1\\.0\\)\\) <`));
    }
  });
  it('leaves shadow materials and passes without pc_fragColor alone', () => {
    const d = src('MeshDepthMaterial');
    expect(wrapFragmentSource(d)).toBe(d);
    const p = '#version 300 es\nlayout(location = 0) out vec4 oColor;\nvoid main() { oColor = vec4(0.0); }';
    expect(wrapFragmentSource(p)).toBe(p);
  });
  it('is hooked into three: standard shaders end in the G-buffer write', () => {
    expect(THREE.ShaderChunk.dithering_fragment).toContain('SC_GBUFFER');
    expect(THREE.ShaderLib.physical.fragmentShader).toContain('#include <dithering_fragment>');
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain('scFilmic');
  });
});


describe('chromatic adaptation', () => {
  const apply = (m: number[], c: readonly number[]) => [0, 1, 2].map((r) => m[r * 3] * c[0] + m[r * 3 + 1] * c[1] + m[r * 3 + 2] * c[2]);
  it('leaves everything alone under white light and at amount 0', () => {
    for (const m of [adaptation([1, 1, 1], 1), adaptation([0.4, 0.4, 0.4], 0.6), adaptation([1.4, 0.9, 0.5], 0)]) {
      const g = apply(m, [0.5, 0.2, 0.8]);
      expect(g[0]).toBeCloseTo(0.5, 2);
      expect(g[1]).toBeCloseTo(0.2, 2);
      expect(g[2]).toBeCloseTo(0.8, 2);
    }
  });
  it('turns a wall under warm bounce light towards white without a colour cast', () => {
    const warm: [number, number, number] = [1.1, 0.99, 0.8];
    const spread = (c: number[]) => (Math.max(...c) - Math.min(...c)) / lum(c);
    const full = apply(adaptation(warm, 1), warm);
    const part = apply(adaptation(warm, 0.6), warm);
    expect(spread(full)).toBeLessThan(0.03);
    expect(spread(part)).toBeLessThan(spread([...warm]) * 0.5);
    expect(part[0]).toBeGreaterThan(part[1]); // still warm, still in the same order
    expect(part[1]).toBeGreaterThan(part[2]);
  });
});

describe('look of the direct path', () => {
  it('fills the uniform block in std140 order: colour matrix by columns, then five vectors', () => {
    const out = new Float32Array(VIEW_FLOATS);
    viewBlock(out, { ...DEFAULT_GRADE, contrast: 1.4, pivot: 0.3, saturation: 1.1, vignette: 0.2, lift: [0.01, 0.02, 0.03] }, [1, 2, 3, 4, 5, 6, 7, 8, 9], 1, 200, 100);
    expect([...out.slice(0, 12)]).toEqual([2, 8, 14, 0, 4, 10, 16, 0, 6, 12, 18, 0]);
    const f = (i: number, n: number) => [...out.slice(i, i + n)].map((v) => Math.round(v * 1000) / 1000);
    expect(f(12, 4)).toEqual([1.4, 0.3, 1.1, 0.2]);
    expect(f(16, 8)).toEqual([1, 1, 1, 0, 1, 1, 1, 0]);
    expect(f(24, 8)).toEqual([0.01, 0.02, 0.03, 0, 0.005, 0.01, 2, 0]);
    // 3 columns + 5 vectors of 4 floats, in the order of the GLSL block
    expect(VIEW_BLOCK.match(/\b(mat3|vec4) scv\w+/g)).toEqual(['mat3 scvWhite', 'vec4 scvLook', 'vec4 scvShadow', 'vec4 scvHigh', 'vec4 scvLift', 'vec4 scvScreen']);
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toContain(VIEW_BLOCK);
  });
  it('meters a finished picture: reads back the light that was drawn, whatever the exposure was', () => {
    const g = { ...DEFAULT_GRADE, contrast: 1.36, pivot: 0.28, lift: [0.01, 0.01, 0.02] as const };
    const inverse = inverseLook(g);
    const srgb = (v: number) => Math.round(255 * (v < 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
    for (const scene of [0.03, 0.2, 0.9]) for (const ev of [-0.5, 0, 0.8]) {
      const px = new Uint8Array(32 * 18 * 4).fill(srgb(greyLook(scene * 2 ** ev, g)));
      expect(Math.abs(meter(px, 32, 18, inverse, ev) - Math.log2(scene))).toBeLessThan(0.12);
    }
  });
  it('opens up in the dark, closes in bright light, within the limits of the preset', () => {
    const g = { ...DEFAULT_GRADE, autoKey: 0.3, autoStrength: 0.5, autoMaxEv: 0.9 };
    expect(exposureFor(g, Math.log2(0.3))).toBeCloseTo(0, 6);
    expect(exposureFor(g, Math.log2(0.15))).toBeCloseTo(0.5, 6);
    expect(exposureFor(g, -9)).toBe(0.9);
    expect(exposureFor(g, 3)).toBe(-0.9);
  });
});

describe('profiles and grade', () => {
  it('adds features tier by tier', () => {
    const { low, medium, high, ultra } = QUALITY_PROFILES;
    expect(low.post).toBe(false);
    expect(medium.ssrSteps).toBe(0);
    expect(high.ssrSteps).toBeGreaterThan(0);
    expect(ultra.ssrSteps).toBeGreaterThan(high.ssrSteps);
    expect(ultra.volumetricSteps).toBeGreaterThan(high.volumetricSteps);
  });
  it('has complete, finite defaults', () => {
    for (const [k, v] of Object.entries(DEFAULT_GRADE)) if (typeof v === 'number') expect(Number.isFinite(v), k).toBe(true);
  });
});

describe('static meshes in pieces', () => {
  /** 30 spheres in a 60 m row. */
  const row = (): THREE.Mesh => {
    const pos: number[] = [];
    const nor: number[] = [];
    const idx: number[] = [];
    for (let k = 0; k < 30; k++) {
      const g = new THREE.SphereGeometry(0.5, 32, 24).translate(k * 2, 1, 0);
      const base = pos.length / 3;
      pos.push(...(g.getAttribute('position').array as Float32Array));
      nor.push(...(g.getAttribute('normal').array as Float32Array));
      for (const i of g.index!.array) idx.push(i + base);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial());
  };
  const triangles = (index: ArrayLike<number>, start: number, count: number): string[] => {
    const out: string[] = [];
    for (let i = start; i < start + count; i += 3) out.push([index[i], index[i + 1], index[i + 2]].join());
    return out;
  };

  /** Looks along the row, with nothing in the way. */
  const looking = (x: number, yaw: number): { camera: THREE.PerspectiveCamera; picture: DepthPicture } => {
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.03, 400);
    camera.position.set(x, 1, 0);
    camera.rotation.y = yaw;
    camera.updateMatrixWorld();
    const picture = new DepthPicture();
    picture.begin(camera);
    return { camera, picture };
  };

  it('draw every triangle in view exactly once, nearest first, get coarser with distance and leave no trace', async () => {
    await lodReady();
    const m = row();
    const parent = new THREE.Group().add(m);
    parent.updateMatrixWorld(true);
    const all = triangles(m.geometry.index!.array, 0, m.geometry.index!.count).sort();
    const chunks = new MeshChunks('t1', [m], 'high', true);
    expect(m.layers.mask).toBe(0);
    expect(m.children).toHaveLength(1); // one object, however many pieces
    expect(chunks.stats.pieces).toBeGreaterThan(6);
    const drawn = (): Array<[number, number]> => chunks.picked()[0].ranges;
    const index = (): ArrayLike<number> => chunks.picked()[0].index.array;
    const P = m.geometry.getAttribute('position');
    const x = ([start, count]: [number, number]): number => {
      let s = Infinity;
      for (let i = start; i < start + count; i++) s = Math.min(s, P.getX(index()[i]));
      return s;
    };

    const far = looking(-1.5, -Math.PI / 2);
    chunks.update(far.camera, 1080, far.picture);
    expect(drawn()).toHaveLength(chunks.stats.pieces);
    const near = drawn().map(x);
    for (let i = 1; i < near.length; i++) expect(near[i]).toBeGreaterThan(near[i - 1]);
    // the coarse index lists stay inside the shared buffer and its vertices
    for (const [start, count] of drawn()) for (let i = start; i < start + count; i++) expect(index()[i]).toBeLessThan(P.count);
    const total = (): number => drawn().reduce((n, [, c]) => n + c / 3, 0);
    const coarse = total();

    // a picture so large that every pixel counts wants the original: every triangle once
    chunks.update(far.camera, 1e7, far.picture);
    expect(drawn().flatMap(([s, c]) => triangles(index(), s, c)).sort()).toEqual(all);
    expect(coarse).toBeLessThan(total() * 0.8);
    // looking away: nothing
    const away = looking(-1.5, Math.PI / 2);
    chunks.update(away.camera, 1080, away.picture);
    expect(drawn()).toHaveLength(0);

    chunks.dispose();
    expect(m.children).toHaveLength(0);
    expect(m.layers.mask).toBe(1);
    expect(m.geometry.getAttribute('position')).toBeDefined();
  });

  it('are left out behind a wall, end at walls, and come back at once after a restart', async () => {
    await lodReady();
    const m = row();
    m.updateMatrixWorld(true);
    // a wall across the row at x = 21, and one beside it
    const walls: OccluderBox[] = [
      { c: [21, 1.5, 0], h: [0.1, 1.5, 3], r: null },
      { c: [33, 1.5, 9], h: [0.1, 1.5, 3], r: null },
    ];
    const first = new MeshChunks('t2', [m], 'high', true, walls);
    const v = looking(12, -Math.PI / 2);
    for (const w of walls) v.picture.box(w);
    first.update(v.camera, 1080, v.picture);
    const ranges = first.picked()[0].ranges;
    expect(ranges.length).toBeGreaterThan(0);
    expect(first.stats.hidden).toBeGreaterThan(0);
    const I = first.picked()[0].index.array;
    const P = m.geometry.getAttribute('position');
    for (const [s, c] of ranges) for (let i = s; i < s + c; i++) expect(P.getX(I[i])).toBeLessThan(21.6);
    // the shadow map draws all triangles from the shared buffer
    const caster = m.userData.scCaster as THREE.BufferGeometry;
    expect(caster.drawRange.count).toBe(m.geometry.index!.count);
    first.dispose();
    expect(m.userData.scCaster).toBeUndefined();
    const again = new MeshChunks('t2', [m], 'high', false, walls); // no worker here: nothing left to do for one
    expect(again.stats).toMatchObject({ recalled: 1, ready: true });
    again.update(v.camera, 1080, v.picture);
    expect(again.picked()[0].ranges).toEqual(ranges);
    await again.settled;
    again.dispose();
  });

  it('never lose a face: what the simplifier drops comes back', async () => {
    // a rail whose front the coarse version has lost; its top is there, and so is the back, which faces the other way
    const box = new THREE.BoxGeometry(2, 0.06, 0.02);
    const P = box.getAttribute('position').array as Float32Array;
    const whole = Uint32Array.from(box.index!.array);
    const without = Uint32Array.from([...whole.slice(0, 24), ...whole.slice(30)]); // 24 … 29: + z
    expect(triangles(patched(P, whole, without, 0.004), 0, 36).sort()).toEqual(triangles(whole, 0, 36).sort());
    expect(patched(P, whole, whole, 0.004)).toHaveLength(36); // nothing comes back where nothing is missing

    // and for real: many thin things in one mesh, through the whole machinery
    await lodReady();
    let seed = 11;
    const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const pos: number[] = [], att: number[] = [], idx: number[] = [];
    for (let k = 0; k < 220; k++) {
      const g = k % 3 ? new THREE.BoxGeometry(0.3 + rnd(), 0.01 + rnd() * 0.07, 0.004 + rnd() * 0.03, 6, 1, 1) : new THREE.SphereGeometry(0.03 + rnd() * 0.1, 20, 12);
      g.rotateY(rnd() * 6).translate(rnd() * 3, rnd() * 2, rnd() * 3);
      const base = pos.length / 3;
      const n = g.getAttribute('normal');
      pos.push(...(g.getAttribute('position').array as unknown as number[]));
      for (let i = 0; i < n.count; i++) att.push(n.getX(i), n.getY(i), n.getZ(i), 0.8, 0.8, 0.8, 0);
      for (const i of g.index!.array) idx.push(i + base);
    }
    const position = new Float32Array(pos);
    const index = new Uint32Array(idx);
    const { levels: [levels] } = buildLods({ id: 0, position, attributes: new Float32Array(att), index, pieces: [{ start: 0, count: index.length }] });
    expect(att.length / ATTRS).toBe(pos.length / 3);
    expect(levels.length).toBeGreaterThan(0);
    const at = new THREE.BufferAttribute(position, 3);
    const read = (ix: Uint32Array, i: number): { t: THREE.Triangle; n: THREE.Vector3 } => {
      const t = new THREE.Triangle().setFromAttributeAndIndices(at, ix[i], ix[i + 1], ix[i + 2]);
      return { t, n: t.getNormal(new THREE.Vector3()) };
    };
    const m = new THREE.Vector3(), q = new THREE.Vector3();
    for (const l of levels) {
      expect(l.index.length).toBeLessThan(index.length * 0.76);
      const drawn = Array.from({ length: l.index.length / 3 }, (_, i) => read(l.index, i * 3));
      const tol = l.error * 1.5 + 0.0006;
      for (let i = 0; i < index.length; i += 3 * 31) {
        const o = read(index, i);
        if (o.t.getArea() < 1e-8) continue;
        o.t.getMidpoint(m);
        const there = drawn.some((u) => u.n.dot(o.n) > 0.29 && u.t.closestPointToPoint(m, q).distanceTo(m) <= tol);
        expect(there, `triangle ${i / 3} at error ${l.error}`).toBe(true);
      }
    }
  });

  it('keep the seam between two colours in place on every level', async () => {
    await lodReady();
    // a flat sheet of 80 × 80 cells, red left of a zigzag, white right of it, vertices doubled along the seam
    const N = 80, pos: number[] = [], att: number[] = [], idx: number[] = [];
    const at = new Map<string, number>();
    const red = (x: number, y: number): boolean => x < 40 + (Math.floor(y / 4) % 2 ? 3 : -3);
    const v = (x: number, y: number, c: boolean): number => {
      const k = `${x},${y},${c}`;
      if (!at.has(k)) { at.set(k, pos.length / 3); pos.push(x * 0.01, y * 0.01, 0); att.push(0, 0, 1, 1, c ? 0 : 1, c ? 0 : 1, 0); }
      return at.get(k)!;
    };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const c = red(x, y);
      idx.push(v(x, y, c), v(x + 1, y, c), v(x + 1, y + 1, c), v(x, y, c), v(x + 1, y + 1, c), v(x, y + 1, c));
    }
    const job = { id: 0, position: new Float32Array(pos), attributes: new Float32Array(att), index: new Uint32Array(idx), pieces: [{ start: 0, count: idx.length }] };
    const lock = seamLock(job.position, job.attributes, new Uint8Array(pos.length / 3));
    expect(lock.reduce((s, x) => s + x, 0)).toBeGreaterThan(80);
    const { levels: [levels] } = buildLods(job);
    expect(levels.length).toBeGreaterThan(0);
    for (const l of levels) {
      const area = [0, 0];
      for (let i = 0; i < l.index.length; i += 3) {
        const [a, b, c] = [l.index[i] * 3, l.index[i + 1] * 3, l.index[i + 2] * 3];
        area[att[(a / 3) * 7 + 4] ? 1 : 0] += Math.abs((pos[b] - pos[a]) * (pos[c + 1] - pos[a + 1]) - (pos[c] - pos[a]) * (pos[b + 1] - pos[a + 1])) / 2;
      }
      expect(area[0]).toBeCloseTo(0.32, 2);
      expect(area[1]).toBeCloseTo(0.32, 2);
    }
  });

  it('leave small, blended and grouped meshes alone', () => {
    const small = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const glass = row();
    (glass.material as THREE.Material).transparent = true;
    const c = new MeshChunks('t3', [small, glass], 'low', true);
    expect(c.stats.meshes).toBe(0);
    c.dispose();
  });
});

describe('coats of paint', () => {
  it('are drawn whole: they write no depth, so the order of their triangles is all that tells which is on top', () => {
    const g = new THREE.PlaneGeometry(10, 10, 60, 60); // more than enough triangles to be cut
    const make = (name: string, material: THREE.Material): THREE.Mesh => Object.assign(new THREE.Mesh(g, material), { name });
    const wall = make('static:wall', new THREE.MeshStandardMaterial());
    const coat = make('static:coat:paint|0|0', new THREE.MeshStandardMaterial({ depthWrite: false }));
    const order = Array.from(g.index!.array);
    const c = new MeshChunks('t4', [wall, coat], 'low', true);
    expect(c.sources.map((m) => m.name)).toEqual(['static:wall']);
    expect(coat.layers.mask).toBe(1);
    expect(Array.from(coat.geometry.index!.array)).toEqual(order);
    c.dispose();
  });
});

describe('GPU timer', () => {
  it('asks for its extension again when the context comes back', () => {
    let asked = 0;
    const begun: number[] = [];
    const gl = {
      getExtension: () => ({ TIME_ELAPSED_EXT: ++asked, GPU_DISJOINT_EXT: 0 }), createQuery: () => ({}), endQuery: () => {},
      beginQuery: (target: number) => { begun.push(target); },
    } as unknown as WebGL2RenderingContext;
    const t = new GpuTimer(gl);
    t.begin();
    t.end();
    t.forget();
    t.renew();
    t.begin();
    expect(begun).toEqual([1, 2]);
  });
});

describe('lamps that show a state', () => {
  const run = (f: (t: number) => number, from: number, to: number, fps: number): number => {
    const w = new ChangeWatch();
    let n = 0;
    for (let i = Math.round((from - 1) * fps); i < to * fps; i++) { const on = w.update([f(i / fps), 0.2]); if (on && i >= from * fps) n++; }
    return n / ((to - from) * fps);
  };

  it('count as changing from the start of a change to a few frames after it, at any frame rate', () => {
    const fade = (t: number) => 2.6 * Math.min(1, Math.max(0, t / 0.6));
    for (const fps of [30, 60, 144]) {
      expect(run(fade, 0.06, 0.6, fps)).toBeGreaterThan(0.95);
      expect(run(fade, -1, -0.02, fps)).toBe(0);
      expect(run(fade, 1.4, 3, fps)).toBe(0);
    }
  });

  it('do not count as changing while they only breathe', () => {
    expect(run((t) => 0.94 + 0.06 * Math.sin(t * 3.3), 0, 6, 60)).toBe(0);
  });

  it('keep the shader changes and the program of the material they are made from apart from others', () => {
    const plain = new THREE.MeshBasicMaterial(), a = liveLamp(new THREE.MeshBasicMaterial()), b = new THREE.MeshBasicMaterial();
    b.onBeforeCompile = (s) => { s.fragmentShader += '// b'; };
    liveLamp(b);
    const s = { uniforms: {} as Record<string, unknown>, vertexShader: '', fragmentShader: '#include <common>\n' };
    b.onBeforeCompile(s as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
    expect(s.fragmentShader).toContain('// b');
    expect(s.fragmentShader).toContain('uniform float scLive;');
    expect(s.uniforms.scLive).toEqual({ value: 0 });
    expect(new Set([plain, a, b].map((m) => m.customProgramCacheKey())).size).toBe(3);
  });
});

describe('light laid over the picture on tier low', () => {
  const srgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  const show = (c: readonly number[]) => {
    const y = Math.max(lum(c), 1e-5), x = Math.log2(y / LOOK.pivot), reach = x < 0 ? LOOK.reach : LOOK.reachUp;
    const g = 2 ** ((LOOK.contrast - 1) * reach * Math.tanh(x / reach));
    return filmic(c.map((v) => Math.max(0, y * g + (v * g - y * g) * LOOK.saturation)) as [number, number, number]).map(srgb);
  };

  it('looks like light added before the exposure, where adding display values would give white', () => {
    let white = 0, off = 0, plain = 0, n = 0;
    for (const wall of [0.03, 0.15, 0.45]) {
      for (const beam of [[10, 2.9, 1.9], [2.4, 0.75, 0.5], [0.9, 0.14, 0.09], [0.2, 0.01, 0.005]]) {
        const want = show(beam.map((v) => v + wall)), behind = show([wall, wall, wall]), s = show(beam);
        const got = s.map((v, i) => Math.min(1, v + behind[i] * (1 - 0.5 * (lum(s) + Math.min(...s)))));
        got.forEach((v, i) => {
          off += Math.abs(v - want[i]);
          plain += Math.abs(Math.min(1, s[i] + behind[i]) - want[i]);
          n++;
          expect(Math.abs(v - want[i])).toBeLessThan(0.25);
        });
        white += s.every((v, i) => v + behind[i] >= 1) ? 1 : 0;
      }
    }
    expect(off / n).toBeLessThan(0.05);
    expect(off).toBeLessThan(plain * 0.6);
    expect(white).toBeGreaterThan(3); // what plain adding would do
  });

  it('is appended inside main(), once with a tone curve', () => {
    const body = (extra: string) => `void main() {\n  if ( true ) { gl_FragColor = vec4( 1.0 ); }${extra}\n}\n`;
    const a = addsLight(new THREE.ShaderMaterial({ fragmentShader: body('\n  #include <tonemapping_fragment>') }));
    const b = addsLight(new THREE.ShaderMaterial({ fragmentShader: body('') }), true);
    const c = multipliesLight(new THREE.ShaderMaterial({ fragmentShader: body('') }));
    for (const m of [a, b, c]) {
      expect(m.fragmentShader.split('{').length).toBe(m.fragmentShader.split('}').length);
      expect(m.fragmentShader.trimEnd().endsWith('#endif\n}')).toBe(true);
    }
    expect(a.fragmentShader.split('<tonemapping_fragment>')).toHaveLength(2);
    expect(b.fragmentShader.split('<tonemapping_fragment>')).toHaveLength(2);
    expect(c.fragmentShader).not.toContain('<tonemapping_fragment>');
    expect([a.blendSrc, c.blendSrc]).toEqual([THREE.OneFactor, THREE.DstColorFactor]);
  });
});
