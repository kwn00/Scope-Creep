/** Render module: everything that can be checked without a GPU. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_GRADE, whiteBalance } from '../src/render/grade';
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
