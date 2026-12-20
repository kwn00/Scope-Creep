import { describe, expect, it } from 'vitest';
import { recordCompletion, sanitizeName, sanitizeProgress, sanitizeSettings, defaultProgress } from '../src/storage';

describe('storage', () => {
  it('sanitises settings', () => {
    const s = sanitizeSettings({ lang: 'ko', sensitivity: 99, fov: 10, quality: 'potato', masterVolume: -1, invertY: 'yes' });
    expect(s.lang).toBe('ko');
    expect(s.sensitivity).toBe(3);
    expect(s.fov).toBe(60);
    expect(s.quality).toBe('high');
    expect(s.masterVolume).toBe(0);
    expect(s.invertY).toBe(false);
    expect(sanitizeSettings(null).fov).toBe(75);
  });

  it('sanitises progress and names', () => {
    const p = sanitizeProgress({ unlocked: 3.7, best: { a: 1234.4, b: -1, c: 'x' }, completed: { a: true, b: 1 } });
    expect(p).toEqual({ unlocked: 3, best: { a: 1234 }, completed: { a: true } });
    expect(sanitizeName('   ')).toBeNull();
    expect(sanitizeName('  a   very   long name indeed!! ')).toBe('a very long name');
  });

  it('records completion, best times and unlocks', () => {
    const p = defaultProgress();
    expect(recordCompletion(p, { id: 'sc-101', order: 1 }, 5000)).toEqual({ prevBestMs: null, isNewBest: true });
    expect(p.unlocked).toBe(2);
    expect(recordCompletion(p, { id: 'sc-101', order: 1 }, 6000)).toEqual({ prevBestMs: 5000, isNewBest: false });
    expect(recordCompletion(p, { id: 'sc-101', order: 1 }, 4000)).toEqual({ prevBestMs: 5000, isNewBest: true });
    expect(p.best['sc-101']).toBe(4000);
  });
});
