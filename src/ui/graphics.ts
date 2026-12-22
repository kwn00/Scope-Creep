/**
 * Graphics options beyond the quality tier: stored apart from the save game (`scope-creep:gfx`), because they belong
 * to the machine and not to the player's progress.
 */
export interface GraphicsPrefs {
  /** Internal resolution, 0.5 … 1. The game still lowers it by itself when a machine cannot keep up. */
  renderScale: number;
  /** Camera motion blur (off by default: it makes some people sick). */
  motionBlur: boolean;
  /** Film grain. */
  grain: boolean;
  /** Haze and light shafts. */
  volumetrics: boolean;
}

export const GFX_KEY = 'scope-creep:gfx';

export function defaultGraphics(): GraphicsPrefs {
  return { renderScale: 1, motionBlur: false, grain: true, volumetrics: true };
}

export function sanitizeGraphics(raw: unknown): GraphicsPrefs {
  const d = defaultGraphics();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Record<string, unknown>;
  const on = (v: unknown, f: boolean): boolean => (typeof v === 'boolean' ? v : f);
  const s = r.renderScale;
  return {
    renderScale: typeof s === 'number' && Number.isFinite(s) ? Math.round(Math.min(1, Math.max(0.5, s)) * 20) / 20 : d.renderScale,
    motionBlur: on(r.motionBlur, d.motionBlur),
    grain: on(r.grain, d.grain),
    volumetrics: on(r.volumetrics, d.volumetrics),
  };
}

export function loadGraphics(): GraphicsPrefs {
  try {
    return sanitizeGraphics(JSON.parse(localStorage.getItem(GFX_KEY) ?? 'null'));
  } catch {
    return defaultGraphics();
  }
}

export function saveGraphics(p: GraphicsPrefs): void {
  try {
    localStorage.setItem(GFX_KEY, JSON.stringify(p));
  } catch {
    /* private mode: lasts for this visit */
  }
}
