/** Render module: everything that can be checked without a GPU. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { adaptation, DEFAULT_GRADE, whiteBalance } from '../src/render/grade';
import { lodReady, MeshChunks } from '../src/render/chunks';
import { buildLods, seamLock } from '../src/render/lod';
import { MAX_FEATURE_LEVEL, QualityGovernor } from '../src/render/governor';
import { wrapFragmentSource } from '../src/render/gbuffer';
import { NOISE_SIZE, blueNoiseBytes, noisePhase } from '../src/render/noise';
import { jitterAt, jitterPhases } from '../src/render/passes/taa';
import { QUALITY_PROFILES } from '../src/render/quality';
import { filmic } from '../src/render/tonemap';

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

describe('quality governor', () => {
  const run = (g: QualityGovernor, ms: number, seconds: number) => {
    for (let t = 0; t < seconds * 1000; t += ms) g.update(ms);
  };
  it('lowers resolution first, then features, one level at a time', () => {
    const g = new QualityGovernor(0.6);
    let lastLevel = 0;
    for (let t = 0; t < 20000; t += 40) {
      g.update(40);
      if (g.featureLevel > 0) expect(g.scale).toBeCloseTo(0.6, 5);
      expect(g.featureLevel - lastLevel).toBeLessThanOrEqual(1);
      lastLevel = g.featureLevel;
    }
    expect(g.featureLevel).toBe(MAX_FEATURE_LEVEL);
  });
  it('stays at full quality on a machine that holds 60 Hz, and ignores a hitch', () => {
    const g = new QualityGovernor(0.6);
    run(g, 16.7, 20);
    g.update(400);
    g.update(3000);
    run(g, 16.7, 2);
    expect(g.scale).toBe(1);
    expect(g.featureLevel).toBe(0);
  });
  it('recovers when the load goes away, without oscillating', () => {
    const g = new QualityGovernor(0.6);
    run(g, 40, 20);
    expect(g.featureLevel).toBeGreaterThan(0);
    run(g, 8, 900);
    expect(g.scale).toBe(1);
    expect(g.featureLevel).toBe(0);
    // a machine that is only fast enough without the features must settle, not flip-flop
    const h = new QualityGovernor(0.6);
    let flips = 0;
    let last = 0;
    for (let i = 0; i < 60 * 300; i++) {
      h.update(h.featureLevel >= 1 && h.scale < 0.95 ? 16.7 : 30);
      if (h.featureLevel !== last) flips++;
      last = h.featureLevel;
    }
    expect(flips).toBeLessThan(14);
  });
});

describe('governor started from a measurement', () => {
  it('leaves fast machines alone and starts slow ones lower', () => {
    const g = new QualityGovernor(0.6);
    g.prime(6);
    expect(g.state).toMatchObject({ scale: 1, featureLevel: 0 });
    g.prime(16);
    expect(g.scale).toBeLessThan(1);
    expect(g.scale).toBeGreaterThan(0.6);
    expect(g.featureLevel).toBe(0);
    g.prime(45);
    expect(g.scale).toBe(0.6);
    expect(g.featureLevel).toBeGreaterThan(0);
  });
  it('still recovers when the measurement was too pessimistic', () => {
    const g = new QualityGovernor(0.6);
    g.prime(45);
    for (let i = 0; i < 60 * 90; i++) g.update(8);
    expect(g.state).toMatchObject({ scale: 1, featureLevel: 0 });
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

  it('draw every triangle exactly once, get coarser with distance and leave no trace', async () => {
    await lodReady();
    const m = row();
    const parent = new THREE.Group().add(m);
    parent.updateMatrixWorld(true);
    const all = triangles(m.geometry.index!.array, 0, m.geometry.index!.count).sort();
    const chunks = new MeshChunks([m], 'high', true);
    const pieces = m.children as THREE.Mesh[];
    expect(pieces.length).toBeGreaterThan(3);
    expect(pieces.flatMap((p) => triangles(p.geometry.index!.array, p.geometry.drawRange.start, p.geometry.drawRange.count)).sort()).toEqual(all);
    for (const p of pieces) expect(p.geometry.boundingSphere!.radius).toBeLessThan(16);
    expect(m.layers.mask).toBe(0);

    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.03, 400);
    camera.position.set(-1.5, 1, 0);
    camera.updateMatrixWorld();
    chunks.update(camera, 1080);
    const count = (p: THREE.Mesh): number => p.geometry.drawRange.count;
    const sorted = [...pieces].sort((a, b) => a.geometry.boundingBox!.min.x - b.geometry.boundingBox!.min.x);
    expect(count(sorted[sorted.length - 1])).toBeLessThan(count(sorted[0]) * 0.6);
    // the coarse index lists stay inside the shared buffer and its vertices
    for (const p of pieces) {
      const { start, count: n } = p.geometry.drawRange;
      const I = p.geometry.index!;
      expect(start + n).toBeLessThanOrEqual(I.count);
      for (let i = start; i < start + n; i++) expect(I.getX(i)).toBeLessThan(m.geometry.getAttribute('position').count);
    }
    chunks.dispose();
    expect(m.children).toHaveLength(0);
    expect(m.layers.mask).toBe(1);
    expect(m.geometry.getAttribute('position')).toBeDefined();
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
    const c = new MeshChunks([small, glass], 'low', true);
    expect(c.stats.meshes).toBe(0);
    c.dispose();
  });
});
