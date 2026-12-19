/**
 * Stable anonymous client identity for the leaderboard.
 *
 * A random v4 UUID persisted in localStorage. It is not a secret and not an account: it only lets
 * the server keep "best time per player" and mark the player's own row (`is_you`). If storage is
 * blocked (privacy mode, sandboxed iframe, disabled cookies) we fall back to an in-memory id that is
 * stable for the lifetime of the page.
 */

export const CLIENT_ID_STORAGE_KEY = 'scope-creep:client-id';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Session fallback when storage is unavailable (or not yet written). */
let memoryId: string | null = null;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/**
 * Returns the persisted client id, creating and persisting one on first use. Never throws.
 * Reads storage each call (cheap) so that all tabs converge on whatever id was persisted.
 */
export function getClientId(): string {
  const stored = readStored();
  if (stored) {
    memoryId = stored;
    return stored;
  }
  if (!memoryId) memoryId = randomUuid();
  writeStored(memoryId);
  return memoryId;
}

/** RFC 4122 v4 UUID. Prefers crypto.randomUUID (secure contexts only), then getRandomValues. */
export function randomUuid(): string {
  const c: Crypto | undefined = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto : undefined;
  if (c && typeof c.randomUUID === 'function') {
    try {
      return c.randomUUID();
    } catch {
      /* not a secure context — fall through */
    }
  }
  const b = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(b);
  } else {
    for (let i = 0; i < 16; i++) b[i] = (Math.random() * 256) | 0;
  }
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant 10xx
  let h = '';
  for (let i = 0; i < 16; i++) h += b[i].toString(16).padStart(2, '0');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function storage(): Storage | null {
  try {
    // Accessing localStorage itself can throw (SecurityError) when storage is blocked.
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

function readStored(): string | null {
  try {
    const v = storage()?.getItem(CLIENT_ID_STORAGE_KEY);
    return isUuid(v) ? v.toLowerCase() : null;
  } catch {
    return null;
  }
}

function writeStored(id: string): void {
  try {
    storage()?.setItem(CLIENT_ID_STORAGE_KEY, id);
  } catch {
    /* quota exceeded / blocked — the in-memory id still works for this session */
  }
}
