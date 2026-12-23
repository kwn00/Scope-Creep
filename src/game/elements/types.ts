import type { Steps } from '../../render/slices';
import type * as THREE from 'three';
import type { AudioEngine, UIController } from '../../types';
import type { RAPIER } from '../physics';
import type { Player } from '../player';
import type { PropSystem } from '../props';
import type { GrabSystem } from '../grab';
import type { DisposeBin } from '../util';

/** Boolean signal bus shared by all level elements (evaluated once per fixed step). */
export class SignalBus {
  private readonly map = new Map<string, boolean>();
  /** Register a signal id (so it shows up in debug state even before it's ever set). */
  declare(id: string): void {
    if (!this.map.has(id)) this.map.set(id, false);
  }
  get(id: string): boolean {
    return this.map.get(id) === true;
  }
  set(id: string, value: boolean): void {
    this.map.set(id, value);
  }
  snapshot(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const [k, v] of this.map) out[k] = v;
    return out;
  }
  clear(): void {
    this.map.clear();
  }
}

/** Everything an element may touch. */
export interface ElementCtx {
  readonly world: RAPIER.World;
  readonly root: THREE.Group;
  readonly signals: SignalBus;
  readonly player: Player;
  readonly props: PropSystem;
  readonly grab: GrabSystem;
  readonly ui: Pick<UIController, 'toast'>;
  readonly audio: Pick<AudioEngine, 'play'>;
  readonly bin: DisposeBin;
  /** Called by the exit when the player steps in. */
  complete(): void;
  /** Whether the level is already complete. */
  isComplete(): boolean;
}

/**
 * Update phases: producers (plates, beams, illusions) write signals, consumers (doors) read them,
 * then triggers (exit, field, hints).
 */
export const Phase = { Produce: 0, Consume: 1, Trigger: 2, Static: 3 } as const;
export type Phase = (typeof Phase)[keyof typeof Phase];

export interface GameElement {
  readonly phase: Phase;
  /** Called once after the level is built: set the initial state silently (no sfx / toasts). */
  prime?(): void;
  /** prime() in steps, for elements whose first one takes long. */
  primeSteps?(): Steps;
  /** Fixed-step update (after world.step()). */
  update?(dt: number): void;
  /** Per render frame (animations, visuals). `time` = seconds since level load (render clock). */
  render?(dt: number, time: number): void;
  /** Language changed: rebuild any text. */
  refreshText?(): void;
  dispose?(): void;
}

export interface DoorState {
  readonly id: string;
  /** 0 closed … 1 open */
  readonly openness: number;
}
