/**
 * Texture generation worker: builds one texture set per message, off the main thread, and transfers
 * the pixel buffers back. Spawned by ./pool.ts.
 */
import { generateSet, type SetName } from './sets';

interface Job {
  id: number;
  set: SetName;
  size: number;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Job>) => void) | null;
  postMessage(msg: unknown, transfer: Transferable[]): void;
};

scope.onmessage = (e) => {
  const { id, set, size } = e.data;
  try {
    const t0 = performance.now();
    const images = generateSet(set, size);
    const ms = performance.now() - t0;
    scope.postMessage({ id, images, ms }, Object.values(images).map((im) => im.data.buffer as ArrayBuffer));
  } catch (err) {
    scope.postMessage({ id, error: String(err) }, []);
  }
};
