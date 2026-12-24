/**
 * Sorts meshes into pieces and makes their levels of detail off the main thread. The pieces of every mesh that is waiting come
 * first (the level needs them to be drawn well), the levels of detail after that. Both are remembered in the browser's
 * database under a fingerprint of the mesh: the next visit has them at once.
 */
import { lodReady, planLods, splitMesh, type Lods, type PlanJob, type Split } from './lod';

const post = (self as unknown as Worker).postMessage.bind(self) as (m: unknown, t?: Transferable[]) => void;

/** All meshes of this worker in one message: with one each, the first mesh's levels of detail would hold up the pieces of the others. */
self.onmessage = async (e: MessageEvent<PlanJob[]>): Promise<void> => {
  const jobs = e.data.map((job) => ({ job, key: fingerprint(job) }));
  const known = await recall(jobs.map((j) => j.key));
  const waiting: Array<{ job: PlanJob; split: Split; key: string }> = [];
  jobs.forEach(({ job, key }, i) => {
    const plan = known[i];
    if (plan) {
      post({ id: job.id, split: { ...plan.split, id: job.id }, lods: { ...plan.lods, id: job.id } });
      return;
    }
    try {
      const split = splitMesh(job);
      post({ id: job.id, split });
      waiting.push({ job, split, key });
    } catch (err) {
      post({ id: job.id, error: String(err) });
    }
  });
  for (const { job, split, key } of waiting) {
    try {
      if (!(await lodReady())) throw new Error('unsupported');
      const lods = planLods(job, split);
      remember(key, split, lods);
      post({ id: job.id, lods });
    } catch (err) {
      post({ id: job.id, error: String(err) });
    }
  }
  jobs.forEach(({ key }, i) => { if (known[i]) refresh(key, known[i]!); });
};

// ───────────────────────────── memory ─────────────────────────────

/** Raise when lod.ts changes what it makes. */
const VERSION = 4;
const STORE = 'plans';
/** Entries kept: about eight levels, a few megabytes each. */
const KEEP = 260;

interface Plan { split: Split; lods: Lods; at: number }

/** Everything the result depends on, as two 32-bit hashes and the sizes. */
function fingerprint(job: PlanJob): string {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (const x of [job.position, job.index, job.normal, job.color, job.light]) {
    if (!x) continue;
    const w = new Uint32Array(x.buffer, x.byteOffset, x.byteLength >> 2);
    for (let i = 0; i < w.length; i++) {
      a = Math.imul(a ^ w[i], 0x01000193);
      b = (Math.imul(b ^ w[i], 0x85ebca6b) + (b >>> 13)) | 0;
    }
    a = Math.imul(a ^ x.byteLength, 0x01000193);
  }
  for (const c of JSON.stringify(job.cuts)) a = Math.imul(a ^ c.charCodeAt(0), 0x01000193);
  return `${VERSION}|${job.loose ? 1 : 0}|${job.position.length}|${job.index.length}|${(a >>> 0).toString(36)}|${(b >>> 0).toString(36)}`;
}

/** Some browsers' databases never answer (older versions of Safari, now and then): go on without after this long (ms). */
const PATIENCE = 2000;

let db: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  return (db ??= new Promise((res) => {
    setTimeout(() => res(null), PATIENCE);
    try {
      const r = indexedDB.open('scope-creep', 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE).createIndex('at', 'at');
      r.onsuccess = () => res(r.result);
      r.onerror = r.onblocked = () => res(null);
    } catch {
      res(null); // private window
    }
  }));
}

/** What is known under these keys. In one transaction that only reads: with one of its own per mesh a level waited seconds for them. */
async function recall(keys: readonly string[]): Promise<Array<Plan | null>> {
  const none = keys.map(() => null);
  const d = await open();
  if (!d) return none;
  return new Promise((res) => {
    setTimeout(() => res(none), PATIENCE + 1000); // a dozen megabytes on a slow disk
    try {
      const out: Array<Plan | null> = none.slice();
      const t = d.transaction(STORE, 'readonly');
      const s = t.objectStore(STORE);
      keys.forEach((k, i) => {
        const q = s.get(k);
        q.onsuccess = () => { out[i] = (q.result as Plan | undefined) ?? null; };
      });
      t.oncomplete = () => res(out);
      t.onerror = t.onabort = () => res(none);
    } catch {
      res(none);
    }
  });
}

/** Still in use: the oldest are thrown away first. Once a day is enough. */
function refresh(key: string, p: Plan): void {
  if (Date.now() - p.at < 864e5) return;
  void open().then((d) => {
    try {
      d?.transaction(STORE, 'readwrite').objectStore(STORE).put({ ...p, at: Date.now() } satisfies Plan, key);
    } catch {
      /* full or not allowed */
    }
  });
}

function remember(key: string, split: Split, lods: Lods): void {
  void open().then((d) => {
    if (!d) return;
    try {
      // the full index buffer starts with the split one: no need to keep it twice
      const slim = { ...split, index: lods.index.slice(0, 0) };
      const s = d.transaction(STORE, 'readwrite').objectStore(STORE);
      s.put({ split: slim, lods, at: Date.now() } satisfies Plan, key);
      const n = s.count();
      n.onsuccess = () => {
        let extra = n.result - KEEP;
        if (extra <= 0) return;
        const c = s.index('at').openCursor(); // oldest first
        c.onsuccess = () => {
          if (!c.result || extra-- <= 0) return;
          c.result.delete();
          c.result.continue();
        };
      };
    } catch {
      /* full or not allowed: made again next time */
    }
  });
}
