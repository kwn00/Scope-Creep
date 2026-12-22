/** Builds levels of detail off the main thread. */
import { buildLods, lodReady, type LodJob } from './lod';

self.onmessage = async (e: MessageEvent<LodJob>): Promise<void> => {
  const post = (self as unknown as Worker).postMessage.bind(self);
  try {
    if (!(await lodReady())) throw new Error('unsupported');
    const r = buildLods(e.data);
    post(r, r.levels.flat().map((l) => l.index.buffer as ArrayBuffer));
  } catch (err) {
    post({ id: e.data.id, error: String(err) });
  }
};
