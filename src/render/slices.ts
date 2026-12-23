/**
 * Long work in small pieces. A generator does the work and yields wherever it could stop; run() does it all at once,
 * runInSlices() lets go of the main thread every few milliseconds, so the loading bar moves and the page stays alive.
 * What a generator yields may be a promise: slices wait for it (shaders that compile elsewhere), run() does not.
 */
export type Steps<T = void> = Generator<unknown, T>;

/** A slice (ms): short enough for a frame to be drawn in between. */
const SLICE = 10;

export function run<T>(g: Steps<T>): T {
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
  }
}

let channel: MessageChannel | null = null;
const waiting: Array<() => void> = [];

/** The end of this task: whatever waits (input, a frame, a finished download) gets its turn. */
export function breathe(): Promise<void> {
  const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (s?.yield) return s.yield();
  if (typeof MessageChannel === 'undefined') return new Promise((r) => setTimeout(r, 0));
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => waiting.shift()?.();
  }
  return new Promise((r) => {
    waiting.push(r);
    channel!.port2.postMessage(0);
  });
}

/**
 * A whole turn of the event loop. Unlike breathe() it stands in line behind everything else, so whatever the browser finds
 * out between tasks (a fence, a timer query) has been found out afterwards.
 */
export function turn(ms = 0): Promise<void> {
  if (ms || typeof MessageChannel === 'undefined') return new Promise((r) => setTimeout(r, ms));
  return new Promise((r) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      r();
    };
    c.port2.postMessage(0);
  });
}

export interface SliceOptions {
  /** Still wanted? Asked after every pause. */
  alive?: () => boolean;
  slice?: number;
  /**
   * Work that has to be done some time anyway: gets the time in which `g` waits for something else. A promise it yields stops it until
   * that is settled. It may be left unfinished: run it once more afterwards (with no result if it was done already).
   */
  meanwhile?: Steps<unknown>;
}

/** undefined: `alive` said no, the generator was closed (its finally blocks have run). */
export async function runInSlices<T>(g: Steps<T>, { alive = () => true, slice = SLICE, meanwhile }: SliceOptions = {}): Promise<T | undefined> {
  let t = performance.now();
  /** The other work; null when there is none left. */
  let other = meanwhile ?? null;
  let held: Promise<unknown> | null = null;
  for (;;) {
    const r = g.next();
    if (r.done) return r.value;
    const wait = r.value instanceof Promise ? r.value : null;
    if (wait || performance.now() - t > slice) {
      try {
        if (wait && other) {
          let over = false;
          const end = (): void => { over = true; };
          wait.then(end, end);
          await turn(); // some waits are none
          while (!over && other && alive()) {
            if (held) {
              const h: Promise<unknown> = held;
              await Promise.race([wait, h.then(() => { if (held === h) held = null; })]);
              continue;
            }
            t = performance.now();
            do {
              const q = other.next();
              if (q.done) other = null;
              else if (q.value instanceof Promise) held = q.value;
            } while (other && !held && performance.now() - t < slice);
            await turn(); // not breathe(): that would push itself in front of what is waited for
          }
        }
        await (wait ?? breathe());
      } catch (err) {
        g.return(undefined as never);
        throw err;
      }
      t = performance.now();
      if (!alive()) {
        g.return(undefined as never);
        return undefined;
      }
    }
  }
}
