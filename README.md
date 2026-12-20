# Scope Creep

A first-person **forced-perspective** puzzle game that runs in the browser.
Pick something up, look far away, let go — it keeps the size it *looked*, so now it's huge.
Ten hand-built levels in a satirical office ("every task looks small from far away"), English & 한국어.

**Play:** https://scope-creep-alpha.vercel.app

Controls: WASD move · mouse look · Click/E grab & drop · Wheel or Q/F rotate held object · Space jump · R restart · Esc pause.

## Stack
- Vite + TypeScript, three.js (rendering), Rapier (physics, character controller) — all art and audio are procedural.
- Leaderboard: Supabase Postgres via three `sc_*` RPC functions (`supabase/migrations/`); data lives in a private
  `scope_creep` schema with no direct table access. The game is fully playable without it.
- Hosting: Vercel (static build, auto-deploys on push).

## Develop
```bash
npm ci
npm run dev                # http://localhost:5173  (?level=sc-104 jumps to a level)
npm run build              # typecheck + production build
npm test                   # vitest: level data validation, builders, engine, net client
npm run build && npm run e2e            # scripted playthrough of every level in headless Chromium
node scripts/e2e.mjs sc-105 --shots     # one level, with screenshots in e2e-artifacts/
```
Leaderboard env (optional, see `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY` (publishable key).

## Layout
- `docs/SPEC.md` — game & architecture spec (mechanic algorithm, elements, test mode).
- `src/game/` engine · `src/art/` procedural materials/props/signs/lighting · `src/ui/` DOM overlays ·
  `src/audio/` Web Audio · `src/net/` leaderboard client.
- `src/levels/scNNN.ts` — each level is data (`LevelDef`) built with `src/levels/builders.ts`, plus a scripted
  `solution` the e2e runner replays through `window.__scope` to prove it is solvable. New files are picked up
  automatically.
