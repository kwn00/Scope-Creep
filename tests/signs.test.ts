/**
 * Sheets of signs that lie on a wall without a board of their own are transparent where nothing is printed. Wear and soft edges have
 * to be cut out of them: every other way to darken paints the empty part too, and the sign comes with a box of noise around it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SignInput, SignModel } from '../src/art/signs';

/** A canvas that remembers how things were drawn, not what. */
function recorder(): { ctx: CanvasRenderingContext2D; ops: string[] } {
  const ops: string[] = [];
  const saved: string[] = [];
  let op = 'source-over';
  const own: Record<string, unknown> = {
    save: () => saved.push(op),
    restore: () => { op = saved.pop() ?? 'source-over'; },
    measureText: (t: string) => ({ width: t.length * 10, actualBoundingBoxAscent: 14, actualBoundingBoxDescent: 4, actualBoundingBoxLeft: 0, actualBoundingBoxRight: t.length * 10 }),
    getTransform: () => ({ a: 700, b: 0, c: 0, d: 700, e: 0, f: 0 }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    createPattern: () => ({ setTransform: () => {} }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  };
  for (const k of ['fill', 'fillRect', 'stroke', 'strokeRect', 'fillText', 'strokeText', 'drawImage']) own[k] = () => { ops.push(op); };
  const ctx = new Proxy(own, {
    get: (o, k: string) => (k === 'globalCompositeOperation' ? op : k in o ? o[k] : () => {}),
    set: (o, k: string, v) => { if (k === 'globalCompositeOperation') op = v as string; else o[k] = v; return true; },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

describe('sheets without a board', () => {
  let signModel: (o: SignInput) => SignModel | null;
  beforeAll(async () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, getContext: () => recorder().ctx }) });
    vi.resetModules();
    ({ signModel } = await import('../src/art/signs'));
  });
  afterAll(() => { vi.unstubAllGlobals(); vi.resetModules(); });

  const cases: Array<[string, SignInput]> = [
    ['painted label', { style: 'label', finish: 'painted', text: 'NOW SHOWING', size: [2.5, 0.1] }],
    ['open neon', { style: 'neon', finish: 'open', text: '[cyan]SECURITY', size: [2, 0.6] }],
  ];
  it.each(cases)('%s: print is only ever added or cut out', (_name, o) => {
    const model = signModel(o)!;
    expect(model.sheets.length).toBeGreaterThan(0);
    for (const s of model.sheets) {
      const { ctx, ops } = recorder();
      s.paint(ctx);
      expect(ops).toContain('destination-out');
      expect(ops.filter((k) => !['source-over', 'lighter', 'destination-out'].includes(k))).toEqual([]);
      // and nothing is painted over the cuts
      expect(ops.slice(ops.indexOf('destination-out')).every((k) => k === 'destination-out')).toBe(true);
    }
  });
});
