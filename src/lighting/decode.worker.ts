/** Decodes one .scb off the main thread. */
import { decodeScb } from './codec';

self.onmessage = (e: MessageEvent<{ id: number; file: ArrayBuffer }>): void => {
  const { id, file } = e.data;
  try {
    const d = decodeScb(new Uint8Array(file));
    const buffers = [d.lm0, d.lm1, d.vtx0, d.vtx1, d.vol0, d.vol1].map((a) => a.buffer as ArrayBuffer);
    (self as unknown as Worker).postMessage({ id, data: d }, buffers);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
