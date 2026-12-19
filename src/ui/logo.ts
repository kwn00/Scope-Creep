/**
 * "SCOPE CREEP" wordmark with a real CSS forced-perspective trick.
 *
 * Every letter of CREEP sits progressively deeper in 3D space and is scaled up by exactly
 * (p + z) / p, with its position pushed outward by the same factor, so from the perspective origin
 * it projects to the same spot and size as a flat letter. The rig then sways (idle drift + mouse
 * parallax): the illusion breaks just enough to reveal that the far letters are actually enormous
 * extruded blocks receding into the distance — the game's mechanic, in a logo.
 */
import { h, prefersReducedMotion } from './dom';

const PERSPECTIVE_EM = 9; // must match .sc-logo__stage { perspective: 9em }
const LAYERS = 9;
const LAYER_STEP_EM = 0.02;
const BASE_RY = -11;
const BASE_RX = 1.5;

interface LineSpec {
  text: string;
  cls: string;
  depths: number[]; // per-letter depth in em
  extNear: string;
  extFar: string;
}

const LINES: LineSpec[] = [
  { text: 'SCOPE', cls: 'a', depths: [0, 0, 0, 0, 0], extNear: '#8f98ad', extFar: '#5b6378' },
  { text: 'CREEP', cls: 'b', depths: [0, 0.9, 1.9, 3.1, 4.5], extNear: '#d8452a', extFar: '#9e2c17' },
];

interface Letter {
  el: HTMLElement;
  zEm: number;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a: string, b: string, t: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const r = Math.round(ca[0] + (cb[0] - ca[0]) * t);
  const g = Math.round(ca[1] + (cb[1] - ca[1]) * t);
  const bl = Math.round(ca[2] + (cb[2] - ca[2]) * t);
  return `rgb(${r},${g},${bl})`;
}

export class Logo {
  readonly el: HTMLElement;
  private readonly rig: HTMLElement;
  private readonly letters: Letter[] = [];
  private raf = 0;
  private running = false;
  private last = 0;
  private time = 0;
  private targetX = 0;
  private targetY = 0;
  private curX = 0;
  private curY = 0;
  private readonly onMove = (e: PointerEvent) => {
    this.targetX = e.clientX / window.innerWidth - 0.5;
    this.targetY = e.clientY / window.innerHeight - 0.5;
  };
  private readonly onResize = () => this.layout();

  constructor(opts: { static?: boolean; angle?: [number, number] } = {}) {
    const lines = LINES.map((spec) => {
      const line = h('div', { class: `sc-logo__line sc-logo__line--${spec.cls}` });
      [...spec.text].forEach((ch, i) => {
        const letter = h('span', { class: 'sc-logo__ch' });
        for (let d = LAYERS; d >= 1; d--) {
          const layer = h('span', { class: 'sc-logo__layer', 'aria-hidden': 'true' }, ch);
          layer.style.transform = `translateZ(${(-d * LAYER_STEP_EM).toFixed(3)}em)`;
          layer.style.color = mix(spec.extNear, spec.extFar, (d - 1) / (LAYERS - 1));
          letter.appendChild(layer);
        }
        letter.appendChild(h('span', { class: 'sc-logo__face' }, ch));
        line.appendChild(letter);
        this.letters.push({ el: letter, zEm: spec.depths[i] ?? 0 });
      });
      return line;
    });
    this.rig = h('div', { class: 'sc-logo__rig' }, lines);
    this.el = h('div', { class: 'sc-logo', role: 'img', 'aria-label': 'Scope Creep' }, h('div', { class: 'sc-logo__stage' }, this.rig));
    if (opts.angle) this.applyRig(opts.angle[0], opts.angle[1]);
  }

  /** Begin the sway/parallax loop. Call after the element is in the document. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.layout();
    void document.fonts?.ready.then(() => this.running && this.layout());
    window.addEventListener('resize', this.onResize);
    if (prefersReducedMotion()) {
      this.applyRig(BASE_RX, BASE_RY);
      return;
    }
    window.addEventListener('pointermove', this.onMove, { passive: true });
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      this.time += dt;
      const ease = 1 - Math.exp(-dt * 3.2);
      this.curX += (this.targetX - this.curX) * ease;
      this.curY += (this.targetY - this.curY) * ease;
      // Idle drift keeps the depth reveal alive even when the mouse is still.
      // Negative yaw fans the deeper letters out to the right instead of stacking them.
      const ry = BASE_RY + 2.5 * Math.sin(this.time * 0.42) - this.curX * 8;
      const rx = BASE_RX + 1.5 * Math.sin(this.time * 0.31 + 1.3) + this.curY * 4;
      this.applyRig(rx, ry);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('resize', this.onResize);
  }

  /** Compute the per-letter forced-perspective transforms from the flat layout. */
  layout(): void {
    const rig = this.rig;
    const fs = parseFloat(getComputedStyle(rig).fontSize) || 100;
    const p = PERSPECTIVE_EM * fs;
    const cx = rig.offsetWidth / 2;
    const cy = rig.offsetHeight / 2;
    for (const l of this.letters) {
      if (l.zEm === 0) {
        l.el.style.transform = '';
        continue;
      }
      const z = l.zEm * fs;
      const k = (p + z) / p;
      // Accumulate layout offsets up to the rig (preserve-3d lines are offsetParents too).
      let ox = l.el.offsetWidth / 2;
      let oy = l.el.offsetHeight / 2;
      for (let n: HTMLElement | null = l.el; n && n !== rig; n = n.offsetParent as HTMLElement | null) {
        ox += n.offsetLeft;
        oy += n.offsetTop;
      }
      const dx = ox - cx;
      const dy = oy - cy;
      l.el.style.transform = `translate3d(${(dx * (k - 1)).toFixed(2)}px, ${(dy * (k - 1)).toFixed(2)}px, ${(-z).toFixed(2)}px) scale3d(${k.toFixed(4)}, ${k.toFixed(4)}, ${k.toFixed(4)})`;
    }
  }

  private applyRig(rx: number, ry: number): void {
    this.rig.style.transform = `rotateX(${rx.toFixed(3)}deg) rotateY(${ry.toFixed(3)}deg)`;
  }
}
