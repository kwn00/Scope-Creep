/**
 * Moving the focus with arrow keys or a gamepad. Works on whatever is on screen: the next control in the pressed
 * direction gets the focus. Sliders, text fields and radio groups keep their own left / right keys.
 *
 * Gamepad (menus only, the game itself is played with mouse and keyboard): D-pad or left stick move, A presses, B is
 * Escape, Start resumes.
 */
export type Dir = 'up' | 'down' | 'left' | 'right';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

function visible(el: HTMLElement): boolean {
  if (el.closest('[inert], [hidden], .is-leaving')) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/** Next control in a direction: least distance along it, sideways offset counted double. */
export function pickNext(from: DOMRect, all: ReadonlyArray<{ el: HTMLElement; r: DOMRect }>, dir: Dir): HTMLElement | null {
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  let best: HTMLElement | null = null;
  let score = Infinity;
  for (const { el, r } of all) {
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const vertical = dir === 'up' || dir === 'down';
    const sign = dir === 'down' || dir === 'right' ? 1 : -1;
    const along = vertical ? (y - cy) * sign : (x - cx) * sign;
    // it must begin beyond the middle of the current one, not merely have its centre there
    const edge = dir === 'down' ? r.top - cy : dir === 'up' ? cy - r.bottom : dir === 'right' ? r.left - cx : cx - r.right;
    if (along < 2 || edge < -1) continue;
    // neighbours that overlap sideways count as straight ahead
    const gap = vertical
      ? Math.max(0, Math.max(r.left, from.left) - Math.min(r.right, from.right))
      : Math.max(0, Math.max(r.top, from.top) - Math.min(r.bottom, from.bottom));
    const across = vertical ? Math.abs(x - cx) : Math.abs(y - cy);
    const s = along + gap * 3 + across * 0.15;
    if (s < score) {
      score = s;
      best = el;
    }
  }
  return best;
}

export function moveFocus(root: HTMLElement, dir: Dir, fallback: HTMLElement | null = null): boolean {
  const all = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible).map((el) => ({ el, r: el.getBoundingClientRect() }));
  if (!all.length) return false;
  const active = document.activeElement as HTMLElement | null;
  if (!active || !root.contains(active) || !visible(active)) {
    (fallback && visible(fallback) ? fallback : all[0].el).focus({ preventScroll: false });
    return true;
  }
  const next = pickNext(active.getBoundingClientRect(), all.filter((a) => a.el !== active), dir);
  if (!next) return false;
  next.focus({ preventScroll: false });
  next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  return true;
}

/** Does this element use the key itself? */
export function ownsKey(el: Element | null, dir: Dir): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const side = dir === 'left' || dir === 'right';
  if (el instanceof HTMLInputElement) return el.type === 'range' ? side : true;
  return side && el.getAttribute('role') === 'radio';
}

export interface PadHandler {
  /** Is a menu on screen? */
  active(): boolean;
  move(dir: Dir): void;
  accept(): void;
  back(): void;
  start(): void;
  /** First input from a pad: show button hints. */
  seen(): void;
}

const REPEAT_FIRST = 0.36;
const REPEAT = 0.13;

/** Polls the first connected pad while there is one; costs nothing otherwise. */
export class Gamepads {
  private readonly on: PadHandler;
  private raf = 0;
  private last = 0;
  private held: Dir | null = null;
  private wait = 0;
  private readonly was = new Map<number, boolean>();

  constructor(on: PadHandler) {
    this.on = on;
    if (typeof window === 'undefined' || !('getGamepads' in navigator)) return;
    window.addEventListener('gamepadconnected', () => this.run());
    if (this.pad()) this.run();
  }

  private pad(): Gamepad | null {
    try {
      return Array.from(navigator.getGamepads()).find((p): p is Gamepad => !!p && p.connected) ?? null;
    } catch {
      return null;
    }
  }

  private run(): void {
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now: number): void => {
      const p = this.pad();
      if (!p) {
        this.raf = 0;
        return;
      }
      this.raf = requestAnimationFrame(tick);
      this.step(p, Math.min(0.1, (now - this.last) / 1000));
      this.last = now;
    };
    this.raf = requestAnimationFrame(tick);
  }

  /** @internal one poll (tests). */
  step(p: Pick<Gamepad, 'buttons' | 'axes'>, dt: number): void {
    const down = (i: number): boolean => !!p.buttons[i]?.pressed;
    const pressed = (i: number): boolean => {
      const d = down(i);
      const w = this.was.get(i) ?? false;
      this.was.set(i, d);
      return d && !w;
    };
    const a = pressed(0);
    const b = pressed(1);
    const s = pressed(9);
    if (s) this.on.start();
    if (!this.on.active()) {
      this.held = null;
      return;
    }
    const x = p.axes[0] ?? 0;
    const y = p.axes[1] ?? 0;
    const dir: Dir | null = down(12) || y < -0.6 ? 'up' : down(13) || y > 0.6 ? 'down' : down(14) || x < -0.6 ? 'left' : down(15) || x > 0.6 ? 'right' : null;
    if (a || b || dir) this.on.seen();
    if (dir !== this.held) {
      this.held = dir;
      this.wait = REPEAT_FIRST;
      if (dir) this.on.move(dir);
    } else if (dir && (this.wait -= dt) <= 0) {
      this.wait = REPEAT;
      this.on.move(dir);
    }
    if (a) this.on.accept();
    if (b) this.on.back();
  }
}
