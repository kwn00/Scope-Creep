# Art bible

The rendering foundation (baked light, PBR textures, Blender models, temporal renderer; see `GRAPHICS.md`) is in
place. What still separates the game from a shipped title is **design**: today every level is the same cream box
with one teal wall, a T-grid ceiling and furniture scattered along the edges. This document fixes that. It is the
brief for everybody who models, textures, lights or dresses.

## 1. The world

Parallax & Partners is a consultancy that has occupied the same tower for seventy years and redecorated a different
floor every time a new CEO arrived. So every department is a different era and material world, all kept in slightly
absurd order by Facilities. Tone: dry corporate satire, played straight. The architecture is beautiful; the memos are
stupid.

One language ties the floors together:
- the brand mark (a square seen in perspective), the display typeface, Facilities' yellow memos;
- interactive things always look the same everywhere: scale plates (steel tread, LED edge, console), automatic
  doors (graphite, LED jambs), lasers, scope barriers, eye markers, the NEXT SPRINT elevator;
- brand teal and coral appear in every level, but as **accents** (5–15 % of the picture), no longer as whole walls
  by default.

## 2. Rules of composition

1. **One idea per room.** Each room has one architectural idea and one focal point, lit brighter than the rest.
2. **Break the box.** No wall longer than 4 m stays a bare plane: give it a base, a body and a top (skirting,
   cladding or colour field, cornice, cove or shadow gap), a rhythm (piers, battens, panel joints) and one accident
   (a niche, a recess, a pipe, a patched area). No ceiling is a bare plane either.
3. **Three scales of detail.** Read well from 15 m (big shapes, colour blocks, light), from 4 m (joints, handles,
   shadow gaps) and from 40 cm (grain, screws, wear, printed small text).
4. **Light has direction and contrast.** One key (sun, a big window, one row of lamps), a much weaker fill, and
   practicals. Key to shadow side 4:1 or more by day, 8:1 in evening and basement. Uniform ceiling-panel light is
   the exception; switch panels off or remove them.
5. **60 / 30 / 10.** A dominant material family, a supporting one, one accent. Warm against cool.
6. **Darker floor, mid walls, controlled brights.** Avoid cream on cream. Whites are kept for what matters.
7. **Clutter tells stories, in clusters** (three things of different height, touching or overlapping), with calm
   surfaces between them. Something in every room should make a player smile when they look closely.
8. **Readability first.** Puzzle objects, plates, consoles, beams, memos and doors have the clearest silhouettes and
   strongest local contrast in their room. Nothing decorative may look grabbable: keep loose props that resemble the
   ten grabbable kinds (moving boxes, mugs, balls, ducks, rulers, small cabinets, binders, dice, cones) small, packed
   on shelves or clearly fixed.
9. **Depth cues matter in this game.** Long floors need regular joints, tiles or inlays leading to the far wall; keep
   the zones where props are thrown free of visual noise so size and contact shadow read at once.

## 3. Hard limits

Gameplay is frozen (`tests/gameplay-freeze.test.ts`). Level files may change: `material` / `finish` of solids,
non-colliding solids, decor, lights, signs' look and position on the same wall, and everything under `visual`.
Cladding on walls: at most 3 cm thick below 2.4 m, up to 12 cm above, more only where no prop or player can get
(behind existing colliders). Ceiling elements hang at most 0.6 m below the ceiling and never in the volume a level's
solution uses to grow a prop. Floor elements are flush (≤ 1 cm). Free-standing furniture without its own collider
needs `blocksPlayer: true`, stays out of every solution path, and leaves 1.2 m of circulation. Props must never be
able to hide behind something: anything deeper than 1 m keeps to the walls.

Budgets at `high`: ≤ 450 draw calls, ≤ 1.6 M triangles in the worst view, ≤ 16 samplers, ≤ 700 MB GPU memory at
1080p, ≤ 25 MB cold download per level (≤ 8 MB beyond what other levels already loaded).

## 4. Levels

Palette names refer to finishes (`docs/GRAPHICS.md` §10) and paint tints. These are briefs, not prisons: improve on
them, but keep every level unmistakably different from its neighbours in thumbnail size.

### SC-101 Onboarding: warm mid-century, first impression
- **Reception.** Walnut slat wall behind the desk with the neon company name, honed terrazzo floor with brass
  strips, lime-plaster walls in warm sand, a large low window with sun crossing the floor onto the sign-in plate, a
  ring pendant over the desk, travertine-look plinths, one big abstract tapestry. Must be the postcard of the game.
- **Open plan.** Loft-like: exposed pale-painted concrete ceiling with ducts, rows of black linear pendants and coral
  and teal acoustic baffles; patchwork carpet in deep blue-greens with an inlaid light path leading to the far
  door; painted number supergraphic on the long wall; phone booths, plants in clusters; strong sun bars from the
  windows. It is the first long throw of the game: the far end must glow.
- **CEO office.** Dark walnut panelling, coffered ceiling with cove light, deep green carpet, a golden pool of light
  on the coaster plate, city view, trophies for nothing in particular.
- **Lift lobby.** Cream and green zellige, brass, terrazzo.

### SC-102 Raising the Bar: brick loft
Converted warehouse, triple height: whitewashed old brick on the long walls, steel-framed windows, timber trusses with
festoon lights, oak herringbone, the mezzanine face in ribbed oak with a big painted height scale (the bar that keeps
rising), balcony in blackened steel. Hanging banners with every past year's "bar". Huge globe pendants cluster at
different heights. Coffee-bar corner with zellige front. Warm, sunny, generous.

### SC-103 Downsizing: 1970s shipping floor
Closet: cramped, one swinging warm bulb, wood panelling, towers of archive boxes, dust in the light. Hall: mustard,
orange and brown supergraphic stripes that run around walls and over doors and grow or shrink with perspective, glazed
white brick to shoulder height, sealed red-brown quarry floor with painted lanes, roller conveyors, parcel cages,
sawtooth-style strip skylight light, corrugated ceiling with yellow crane rail. Everything is labelled with a size.

### SC-104 Bridge the Gap: sub-basement
Board-formed concrete, wet patches, a green line on the wall at the level the flood reached. Real darkness between
pools of light: warm tungsten work lamps at the bench, caged bulkheads along the walls, sodium light from the
bottom of the first chasm, cold flicker-free tubes at the far landing, red beacon glow over the cable trench,
exit elevator shining at the end. Pipes in coded colours with valves and stencilled arrows, boilers humming behind a
grille, chain, tarpaulin, painted "B2" two metres tall. Atmospheric haze, visible cones.

### SC-105 Line of Sight: the records library
Waiting room: 1950s civic office, green-and-cream wainscot, frosted glass, take-a-number machine, benches, brass grille
details around the service window, checker floor. Archive: tall library with dark green walls, brass picture lights,
oak card catalogues, rolling ladders, green banker lamps, herringbone parquet, vaulted wood-slat ceiling, light from
the high windows in long dusty beams; vault lined in brushed steel and cold light, so that the target reads from
anywhere.

### SC-106 Security Theater: sunset marble and cold machines
Lobby: a security checkpoint staged like an actual theatre: travertine and dark walnut, deep-red velvet curtains and
brass stanchions, a proscenium light strip around the scanner, sunset flooding in low through the windows, long
shadows. Server hall: near-black blue cathedral, raised floor with light seams, rows of racks with coloured status light,
cold aisle containment glass, cable trays with neat blue looms, visible cold air, and the warm sunset slit window
as counterpoint; the red firewall beam is the brightest line in the picture. Vault: bank-vault steel, rivets.

### SC-107 Compliance: quarantine laboratory
Clean room inside a bunker. Bay: raw concrete shell, but the cage stands on a white epoxy disc with radial hazard
marks and is lit from above by a ring; plastic strip curtains, decontamination shower, observation window, instrument
benches, hazmat lockers, blue barrier light painting everything around it. Records: bureaucratic beige 1980s with fluted
glass, rust carpet, endless identical cabinets, one sad desk under a cone of warm light; the vault behind the barrier
in cold white.

### SC-108 Perspective Alignment: the design studio at golden hour
The colourful one. Anamorphic supergraphics painted across walls, floor and ceiling (circles that only close from the
right spot) in pink, cobalt, orange and mint on warm white plaster; birch plywood joinery, peg-wall, paint and film
lights, mannequins, paper rolls, plotter; low orange sun through big windows with long shadows; pink neon. Boardroom and
lounge: burgundy and blush, burl walnut, curved fluted walls, smoked glass, chandelier-like cluster lamp; the gap in
near-black with a strip of light at the rim.

### SC-109 Stakeholder Alignment: the boardroom, ninth floor
Power room: circular coffer with a ring light over the great table, book-matched marble at the head wall, bronze trims,
deep navy carpet with a woven compass pattern, each stakeholder's side in its own material world: Finance in green
marble and brass bars like an old bank counter; Sales as a brilliant sun-lit glass stage with spotlights and a
starburst; Legal in oxblood leather panels, oak and law books. Overcast-bright daylight, controlled and expensive.

### SC-110 Scope Creep: the atrium
The finale is monumental: white steel lattice under the glass roof throwing a moving net of shadow, terraces with
hanging gardens and full-size trees, a giant suspended mobile of the brand mark made of all ten props, polished
limestone and terrazzo floors with a brass perspective grid that converges on the elevator shaft, board-marked concrete
under the decks, warm timber soffits, banners four storeys tall. Reception like a grand hotel. War room: dark, screens,
barrier glow. Rooftop deck: timber, planting, open sky, the best light of the game.

## 5. Definition of "shipped quality"

Put a frame next to the best first-person puzzle and narrative games of the last years and ask:
- Could it be a store-page screenshot without cropping? Every fixed view should pass; two per level must be stunning.
- Squint: is there one clear light idea and one focal point?
- At 40 cm: is there still something to see, and is it sharp?
- Is anything floating, intersecting, repeating, stretched, glowing without reason or black without reason?
- Would a stranger know where to go and what is interactive within three seconds?
