/**
 * A small pool of texture-generation workers (one per spare core, ≤ 4). Used by
 * preloadMaterialsAsync to build texture sets in parallel behind a loading screen. Falls back to
 * `null` (caller generates on the main thread) where module workers are unavailable.
 */
import type { Img } from './maps';
import type { SetName } from './sets';

export interface SetResult {
  images: Record<string, Img>;
  ms: number;
}

interface Pending {
  resolve(r: SetResult): void;
  reject(e: unknown): void;
}

let workers: Worker[] | null = null;
let broken = false;
let nextId = 1;
let rr = 0;
const pending = new Map<number, Pending>();
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function spawn(): Worker[] | null {
  if (broken) return null;
  if (workers) return workers;
  if (typeof Worker === 'undefined') return (broken = true), null;
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
  const n = Math.max(1, Math.min(4, cores - 1));
  try {
    const list: Worker[] = [];
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: `sc-texgen-${i}` });
      w.onmessage = (e: MessageEvent<{ id: number; images?: Record<string, Img>; ms?: number; error?: string }>) => {
        const p = pending.get(e.data.id);
        if (!p) return;
        pending.delete(e.data.id);
        if (e.data.error || !e.data.images) p.reject(new Error(e.data.error ?? 'texture worker failed'));
        else p.resolve({ images: e.data.images, ms: e.data.ms ?? 0 });
      };
      w.onerror = (ev) => {
        ev.preventDefault();
        broken = true;
        for (const p of pending.values()) p.reject(new Error('texture worker error'));
        pending.clear();
        terminate();
      };
      list.push(w);
    }
    workers = list;
    return list;
  } catch {
    broken = true;
    return null;
  }
}

function terminate(): void {
  if (!workers) return;
  for (const w of workers) w.terminate();
  workers = null;
}

/** Generate one set on a worker. Rejects if workers are unavailable (caller falls back). */
export function generateOnWorker(set: SetName, size: number): Promise<SetResult> {
  const list = spawn();
  if (!list) return Promise.reject(new Error('no workers'));
  if (idleTimer) clearTimeout(idleTimer);
  const id = nextId++;
  const w = list[rr++ % list.length];
  return new Promise<SetResult>((resolve, reject) => {
    pending.set(id, {
      resolve: (r) => {
        resolve(r);
        scheduleIdle();
      },
      reject: (e) => {
        reject(e);
        scheduleIdle();
      },
    });
    w.postMessage({ id, set, size });
  });
}

/** Workers are released a few seconds after the last job (they hold no state worth keeping). */
function scheduleIdle(): void {
  if (idleTimer) clearTimeout(idleTimer);
  if (pending.size > 0) return;
  idleTimer = setTimeout(terminate, 4000);
}

export function workersAvailable(): boolean {
  return !broken && typeof Worker !== 'undefined';
}
