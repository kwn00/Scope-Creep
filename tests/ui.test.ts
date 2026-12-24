/** Interface logic that needs no browser: options, focus order, camera path, fonts and pictures. */
// @ts-expect-error no node types in this project
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEVELS, DEV_LEVELS } from '../src/levels';
import { defaultGraphics, sanitizeGraphics } from '../src/ui/graphics';
import { Gamepads, ownsKey, pickNext, type PadHandler } from '../src/ui/nav';
import { formatPar } from '../src/ui/format';
import { S, LOADING_QUIPS, MEMO_QUIPS, DONE_COMMENTS, txt } from '../src/ui/strings';
import { curly } from '../src/i18n';
import beauty from '../src/ui/world/beauty.json';

describe('graphics options', () => {
  it('motion blur is off by default, everything else on', () => {
    expect(defaultGraphics()).toEqual({ renderScale: 1, motionBlur: false, grain: true, volumetrics: true });
  });
  it('survives a broken save', () => {
    for (const bad of [null, 3, 'x', [], { renderScale: 'big', grain: 1 }, { renderScale: NaN }]) expect(sanitizeGraphics(bad)).toEqual(defaultGraphics());
    expect(sanitizeGraphics({ renderScale: 0.1, motionBlur: true }).renderScale).toBe(0.5);
    expect(sanitizeGraphics({ renderScale: 0.77 }).renderScale).toBe(0.75);
  });
});

describe('moving the focus', () => {
  const rect = (x: number, y: number, w = 100, h = 30): DOMRect => ({ left: x, top: y, right: x + w, bottom: y + h, width: w, height: h, x, y, toJSON: () => '' });
  const el = (n: string) => ({ n }) as unknown as HTMLElement;
  const a = { el: el('a'), r: rect(0, 0) };
  const b = { el: el('b'), r: rect(0, 40, 60) };
  const c = { el: el('c'), r: rect(0, 80) };
  const side = { el: el('side'), r: rect(400, 42) };
  it('takes the nearest control straight ahead', () => {
    expect(pickNext(a.r, [b, c, side], 'down')).toBe(b.el);
    expect(pickNext(c.r, [a, b, side], 'up')).toBe(b.el);
    expect(pickNext(b.r, [a, c, side], 'right')).toBe(side.el);
    expect(pickNext(a.r, [b, c], 'up')).toBeNull();
  });
  it('knows nothing about elements outside a browser', () => {
    if (typeof HTMLElement === 'undefined') (globalThis as { HTMLElement?: unknown }).HTMLElement = class {};
    expect(ownsKey(null, 'left')).toBe(false);
  });
  it('gamepad: moves once, repeats when held, presses once', () => {
    const calls: string[] = [];
    const on: PadHandler = { active: () => true, move: (d) => calls.push(d), accept: () => calls.push('A'), back: () => calls.push('B'), start: () => calls.push('S'), seen: () => {} };
    const pads = new Gamepads(on);
    const pad = (down: number[], y = 0) => ({ axes: [0, y], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i), touched: false, value: 0 })) }) as unknown as Gamepad;
    pads.step(pad([13]), 0.016);
    pads.step(pad([13]), 0.016);
    expect(calls).toEqual(['down']);
    for (let i = 0; i < 5; i++) pads.step(pad([13]), 0.1);
    expect(calls.length).toBeGreaterThan(1);
    calls.length = 0;
    pads.step(pad([0]), 0.016);
    pads.step(pad([0]), 0.016);
    pads.step(pad([]), 0.016);
    pads.step(pad([1], -1), 0.016);
    expect(calls).toEqual(['A', 'up', 'B']);
  });
});

describe('texts', () => {
  it('every string has both languages', () => {
    for (const [k, v] of Object.entries(S)) {
      expect(v.en && v.ko, k).toBeTruthy();
    }
    for (const list of [LOADING_QUIPS, MEMO_QUIPS, DONE_COMMENTS]) for (const v of list) expect(v.en && v.ko).toBeTruthy();
  });
  it('Management says something new after every level', () => {
    expect(DONE_COMMENTS.length).toBeGreaterThanOrEqual(LEVELS.length);
  });
  it('sets type: printed quotes, the name of the lift on one line, no lost particle', () => {
    expect(curly(`"It's fine," he said. ['ok'] "대담하게."`)).toBe('“It’s fine,” he said. [‘ok’] “대담하게.”');
    expect(txt('Take the NEXT SPRINT elevator')).toBe('Take the NEXT\u00a0SPRINT elevator');
    expect(txt('(110–180kg)로 출고하세요 (끝)')).toBe('(110\u2060–\u2060180kg)\u2060로 출고하세요 (끝)');
  });
  it('par times', () => {
    expect(formatPar(240)).toBe('4:00');
    expect(formatPar(75.4)).toBe('1:15');
  });
  it('the bundled font has every Korean syllable in use', () => {
    const css = fs.readFileSync('src/ui/fonts/fonts.css', 'utf8') as string;
    const range = /font-family: 'Scope Sans';\s*src: url\('\.\/scope-sans\.woff2'\)[^}]*unicode-range: ([^;]+);/.exec(css)![1];
    const have = new Set<number>();
    for (const r of range.split(',')) {
      const [a, b] = r.trim().slice(2).split('-').map((x) => parseInt(x, 16));
      for (let c = a; c <= (b ?? a); c++) have.add(c);
    }
    const missing = new Set<string>();
    const walk = (dir: string): void => {
      for (const f of fs.readdirSync(dir, { withFileTypes: true }) as Array<{ name: string; isDirectory(): boolean }>) {
        const p = `${dir}/${f.name}`;
        if (f.isDirectory()) walk(p);
        else if (f.name.endsWith('.ts')) for (const ch of (fs.readFileSync(p, 'utf8') as string).match(/[\uac00-\ud7a3]/g) ?? []) if (!have.has(ch.codePointAt(0)!)) missing.add(ch);
      }
    };
    walk('src/ui');
    // texts elsewhere fall back to the second font file, so they only cost a download
    expect([...missing].join(''), 'run scripts/ui/fonts.py').toBe('');
  });
});

describe('pictures of the levels', () => {
  it('there is a view inside every level', () => {
    for (const { level } of LEVELS) {
      const views = (beauty as unknown as Record<string, Array<{ eye: number[]; fov: number }>>)[level.id];
      expect(views?.length, level.id).toBeGreaterThan(0);
      const box = [[Infinity, -Infinity], [Infinity, -Infinity], [Infinity, -Infinity]];
      for (const s of level.solids) for (let k = 0; k < 3; k++) {
        box[k][0] = Math.min(box[k][0], s.pos[k] - s.size[k] / 2);
        box[k][1] = Math.max(box[k][1], s.pos[k] + s.size[k] / 2);
      }
      for (const v of views) for (let k = 0; k < 3; k++) {
        expect(v.eye[k], level.id).toBeGreaterThan(box[k][0]);
        expect(v.eye[k], level.id).toBeLessThan(box[k][1]);
      }
    }
  });
  it('thumbnails stay below 40 KB', () => {
    const dir = 'src/ui/stills';
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir) as string[]) if (f.endsWith('.s.webp')) expect(fs.statSync(`${dir}/${f}`).size, f).toBeLessThan(40 * 1024);
  });
});

it('dev levels stay out of the menu', () => {
  for (const d of DEV_LEVELS) expect(LEVELS).not.toContain(d);
});
