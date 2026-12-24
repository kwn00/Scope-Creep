/** Applies the graphics options of the player (src/ui/graphics.ts) to the running game. */
import type { Game } from '../../game/Game';
import type { GraphicsPrefs } from '../graphics';

/** Grain, haze and light shafts live in the look of the level: repeat after every load and every change of tier. */
export function applyLook(game: Game, p: GraphicsPrefs): void {
  const g = game.runtime?.env?.grade; // no look yet while a level is being built: applied after the load
  if (!g) return;
  if (p.grain && p.volumetrics) return; // the level's own look, nothing to undo after a load
  game.debugGrade({ grain: p.grain ? g.grain : 0, haze: p.volumetrics ? g.haze : null });
}

/** Undo or redo the look at once when an option is switched. */
export function switchLook(game: Game, p: GraphicsPrefs): void {
  const g = game.runtime?.env?.grade;
  if (g) game.debugGrade({ grain: p.grain ? g.grain : 0, haze: p.volumetrics ? g.haze : null });
}

/**
 * Internal resolution as a share of what the tier would use. The game sets the pixel ratio itself when the tier or the
 * size of the window changes, so this runs after both.
 */
export class RenderScale {
  private readonly game: Game;
  private share = 1;
  /** Pixel ratio the game chose, and the one that came out of it here. */
  private base = 0;
  private mine = 0;

  constructor(game: Game) {
    this.game = game;
  }

  set(share: number): void {
    this.share = share;
    this.apply();
  }

  apply(): void {
    const r = this.game.renderer;
    const now = r.getPixelRatio();
    if (Math.abs(now - this.mine) > 1e-3) this.base = now; // the game has set a new one since
    const want = this.base * this.share;
    this.mine = want;
    if (Math.abs(now - want) < 1e-3) return;
    r.setPixelRatio(want);
    // the renderer's own resize path adapts canvas and pipeline to the new ratio
    this.game.resize();
  }
}
