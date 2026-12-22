/**
 * Pictures of the levels, rendered from the game by scripts/ui/stills.mjs. Bundled with content hashes; a level
 * without a picture simply has none (screens then show the colour field of the brand).
 *
 *   stills/<id>.webp      1600 × 900   level select, loading, briefing
 *   stills/<id>.s.webp     480 × 270   thumbnails (≤ 40 KB)
 */
const files = import.meta.glob<string>('./stills/*.webp', { eager: true, query: '?url', import: 'default' });

export function still(levelId: string): string | null {
  return files[`./stills/${levelId}.webp`] ?? null;
}

export function thumb(levelId: string): string | null {
  return files[`./stills/${levelId}.s.webp`] ?? null;
}

const seen = new Set<string>();
/** Fetch and decode a picture ahead of time. Resolves in any case. */
export function preload(url: string | null): Promise<void> {
  if (!url || typeof Image === 'undefined') return Promise.resolve();
  const img = new Image();
  img.src = url;
  if (seen.has(url)) return Promise.resolve();
  seen.add(url);
  return img.decode().catch(() => {});
}
