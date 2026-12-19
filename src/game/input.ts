/**
 * Keyboard + mouse input with pointer lock.
 *
 * Mouse-look deltas are accumulated between render frames and applied by the Game every frame (so
 * looking is never quantised to the physics rate). Movement keys are sampled once per fixed step;
 * one-shot actions (grab/drop, jump, rotate) are queued and consumed by the next fixed step.
 *
 * Controls: WASD / arrows move, Space jump, LMB or E grab/drop, mouse wheel or Q / F rotate the held
 * object (Q = counter-clockwise, F = clockwise), R restart.
 */
import { clamp } from './util';

export interface MoveInput { forward: number; right: number; jump: boolean }

export interface Actions {
  grab: boolean;      // toggle grab/drop
  jump: boolean;      // jump pressed (edge)
  rotate: number;     // held-object rotation steps (+ = CCW)
}

/** Radians of yaw/pitch per pixel of mouse movement at sensitivity 1. */
const BASE_SENS = 0.0022;

export class Input {
  /** Gameplay input is only accepted while enabled (playing, pointer locked). */
  enabled = false;
  sensitivity = 1;
  invertY = false;

  onLockChange: ((locked: boolean) => void) | null = null;
  onRestart: (() => void) | null = null;
  /**
   * Pause request that does not come from losing pointer lock: Esc while playing WITHOUT lock
   * (lock refused / not yet re-acquired) or the window losing focus.
   */
  onPauseRequest: (() => void) | null = null;
  /** Fired once on the first gameplay input after `armFirstInput()` (used to start the timer). */
  onFirstInput: (() => void) | null = null;

  private readonly el: HTMLElement;
  private readonly keys = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private actions: Actions = { grab: false, jump: false, rotate: 0 };
  private wheelAcc = 0;
  private firstInputArmed = false;
  private readonly abort = new AbortController();

  constructor(el: HTMLElement) {
    this.el = el;
    const sig = { signal: this.abort.signal };
    const opts = { signal: this.abort.signal, passive: false } as AddEventListenerOptions;
    window.addEventListener('keydown', (e) => this.onKey(e, true), opts);
    window.addEventListener('keyup', (e) => this.onKey(e, false), opts);
    window.addEventListener('blur', () => {
      this.keys.clear();
      if (this.enabled && !this.locked) this.onPauseRequest?.();
    }, sig);
    document.addEventListener('mousemove', (e) => this.onMouseMove(e), sig);
    document.addEventListener('mousedown', (e) => this.onMouseDown(e), sig);
    document.addEventListener('wheel', (e) => this.onWheel(e), opts);
    document.addEventListener('pointerlockchange', () => {
      const locked = this.locked;
      if (!locked) this.keys.clear();
      this.onLockChange?.(locked);
    }, sig);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.el;
  }

  /** Request pointer lock (must be called from a user gesture). Resolves true when locked. */
  async requestLock(): Promise<boolean> {
    if (this.locked) return true;
    const el = this.el as HTMLElement & { requestPointerLock(opts?: { unadjustedMovement?: boolean }): Promise<void> | void };
    try {
      await el.requestPointerLock({ unadjustedMovement: true });
    } catch {
      try {
        await el.requestPointerLock();
      } catch {
        return false;
      }
    }
    return this.locked;
  }

  exitLock(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** The next gameplay input fires onFirstInput once. */
  armFirstInput(): void {
    this.firstInputArmed = true;
  }

  /** Count a synthetic input (debug API) as the player's first input: starts an armed timer. */
  poke(): void {
    this.gotInput();
  }

  private gotInput(): void {
    if (this.firstInputArmed) {
      this.firstInputArmed = false;
      this.onFirstInput?.();
    }
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (!this.enabled) {
      if (!down) this.keys.delete(e.code);
      return;
    }
    const code = e.code;
    if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
    if (down) {
      if (e.repeat) return;
      if (code === 'Escape') {
        // With pointer lock the browser consumes Esc (and we pause on the lock change instead).
        if (!this.locked) this.onPauseRequest?.();
        return;
      }
      this.keys.add(code);
      switch (code) {
        case 'Space': this.actions.jump = true; break;
        case 'KeyE': this.actions.grab = true; break;
        case 'KeyQ': this.actions.rotate += 1; break;
        case 'KeyF': this.actions.rotate -= 1; break;
        case 'KeyR': this.onRestart?.(); return;
      }
      if (MOVE_KEYS.has(code) || code === 'KeyE') this.gotInput();
    } else {
      this.keys.delete(code);
    }
  }

  private onMouseMove(e: MouseEvent): void {
    if (!this.enabled || !this.locked) return;
    const dx = e.movementX;
    const dy = e.movementY;
    // Some browsers report a huge spurious delta right after the lock is acquired.
    if (Math.abs(dx) > 500 || Math.abs(dy) > 500) return;
    this.lookX += dx;
    this.lookY += dy;
    if (dx !== 0 || dy !== 0) this.gotInput();
  }

  private onMouseDown(e: MouseEvent): void {
    if (!this.enabled) return;
    if (!this.locked) {
      // Playing without pointer lock (refused, or Chrome's ~1 s re-lock cooldown after Esc):
      // a click on the game captures the mouse instead of grabbing.
      if (e.button === 0) void this.requestLock();
      return;
    }
    if (e.button === 0) {
      this.actions.grab = true;
      this.gotInput();
    }
  }

  private onWheel(e: WheelEvent): void {
    if (!this.enabled || !this.locked) return;
    e.preventDefault();
    if (e.deltaMode !== 0) {
      this.actions.rotate += e.deltaY < 0 ? 1 : -1;
      return;
    }
    // Pixel deltas (trackpads, smooth wheels): one step per ~60px.
    this.wheelAcc += e.deltaY;
    while (this.wheelAcc <= -60) { this.actions.rotate += 1; this.wheelAcc += 60; }
    while (this.wheelAcc >= 60) { this.actions.rotate -= 1; this.wheelAcc -= 60; }
  }

  /** Consume accumulated look deltas as radians: [dYaw, dPitch]. */
  consumeLook(out: { yaw: number; pitch: number }): void {
    const s = BASE_SENS * this.sensitivity;
    out.yaw = -this.lookX * s;
    out.pitch = -this.lookY * s * (this.invertY ? -1 : 1);
    this.lookX = 0;
    this.lookY = 0;
  }

  sampleMove(out: MoveInput): MoveInput {
    const k = this.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const r = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    out.forward = clamp(f, -1, 1);
    out.right = clamp(r, -1, 1);
    out.jump = k.has('Space');
    return out;
  }

  /** Take (and clear) the queued one-shot actions. */
  consumeActions(out: Actions): Actions {
    out.grab = this.actions.grab;
    out.jump = this.actions.jump;
    out.rotate = this.actions.rotate;
    this.actions.grab = false;
    this.actions.jump = false;
    this.actions.rotate = 0;
    return out;
  }

  /** Drop all held keys / queued actions (on pause, level change). */
  reset(): void {
    this.keys.clear();
    this.lookX = this.lookY = 0;
    this.actions.grab = this.actions.jump = false;
    this.actions.rotate = 0;
    this.wheelAcc = 0;
  }

  dispose(): void {
    this.abort.abort();
  }
}

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
