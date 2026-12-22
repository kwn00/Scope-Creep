/**
 * The room behind the title (id `sc-title`). Never listed, never played, never on the leaderboard: it exists only
 * to be looked at. app.ts loads it like a level, so it gets the same baked light, materials and renderer.
 *
 * From the camera's first position the ten letters stand side by side on the edge of a desk. In truth they are five
 * pairs, each a scaled copy of the one before, 15 cm to 3.5 m tall and 1 m to 26 m away (layout.json). The letters,
 * desk and architecture are modelled by scripts/title/set.py; here are the shell, the furniture and the light.
 *
 * World: the eye is at (0, 0.92, 0) and looks north (−Z). A gallery (floor y = 0) ends at z = −5.72; beyond it is the
 * hall, 3.24 m lower.
 */
import type { DecorDef, LevelDef, SolidDef, Vec3 } from '../types';
import { boxFromTo, ceiling, floor, onFloor } from '../levels/builders';
import layout from './layout.json';

export const TITLE_ID = 'sc-title';

/** Hall floor, hall ceiling, far wall, west and east wall, edge of the gallery. */
const F = layout.eye[1] + layout.base * layout.dist[4];
const TOP = 7.6;
const Z1 = -31.6;
const W = -16;
const E = 18;
const EDGE = -5.72;

const hidden = { visible: false } as const;

/** East wall: piers with tall windows between them. */
function windows(): SolidDef[] {
  const out: SolidDef[] = [];
  const sill = F + 0.7;
  const head = TOP - 1.0;
  out.push(boxFromTo([E, F, Z1], [E + 0.5, sill, EDGE], 'wall'));
  out.push(boxFromTo([E, head, Z1], [E + 0.5, TOP, EDGE], 'wall'));
  const n = 5;
  const pier = 1.1;
  const span = (EDGE - Z1 - pier * (n + 1)) / n;
  let z = Z1;
  for (let i = 0; i <= n; i++) {
    out.push(boxFromTo([E, sill, z], [E + 0.5, head, z + pier], 'wall'));
    if (i < n) out.push(boxFromTo([E + 0.34, sill, z + pier], [E + 0.42, head, z + pier + span], 'skyWindow'));
    z += pier + span;
  }
  return out;
}

const solids: SolidDef[] = [
  // gallery: floor, west wall, window wall to the east, back wall, ceiling
  floor(-6, EDGE, 4.4, 4, { material: 'wood', thickness: 0.32 }),
  boxFromTo([-6.3, F, EDGE], [-6, 4.2, 4], 'wall'),
  boxFromTo([-6, 0, 4], [4.4, 4.2, 4.3], 'wall'),
  ceiling(-6.3, EDGE, 4.7, 4.3, { y: 4.2, material: 'wall', thickness: 0.3 }),
  boxFromTo([4.4, -0.32, EDGE], [4.7, 0.42, 4], 'wall'),
  boxFromTo([4.4, 3.92, EDGE], [4.7, 4.2, 4], 'wall'),
  boxFromTo([4.4, 0.42, EDGE], [4.7, 3.92, -5.1], 'wall'),
  boxFromTo([4.4, 0.42, 3.1], [4.7, 3.92, 4], 'wall'),
  boxFromTo([4.56, 0.42, -5.1], [4.64, 3.92, 3.1], 'skyWindow'),
  // front of the gallery and what is above it
  boxFromTo([W, F, EDGE], [E, -0.32, EDGE + 0.3], 'wall'),
  boxFromTo([-6.3, 4.5, EDGE], [4.7, TOP, EDGE + 0.3], 'wall'),
  boxFromTo([W, -0.32, EDGE], [-6.3, TOP, EDGE + 0.3], 'wall'),
  boxFromTo([4.7, -0.32, EDGE], [E, TOP, EDGE + 0.3], 'wall'),
  // hall
  floor(W, Z1, E, EDGE, { y: F, material: 'wood', thickness: 0.4 }),
  boxFromTo([W, TOP, Z1], [E + 0.5, TOP + 0.3, EDGE + 0.3], 'trim'),
  boxFromTo([W, F, Z1 - 0.4], [E + 0.5, TOP, Z1], 'wallAccent'),
  boxFromTo([W - 0.4, F, Z1], [W, TOP, EDGE], 'trim'),
  ...windows(),
];

const hall = (kind: DecorDef['kind'], x: number, z: number, o: Parameters<typeof onFloor>[4] = {}): DecorDef => onFloor(kind, x, z, F, o);

const decorItems: DecorDef[] = [
  // gallery
  onFloor('armchair', 2.75, -3.5, 0, { rotY: -128, variant: 1 }),
  onFloor('floorLamp', 3.6, -4.4, 0, {}),
  onFloor('tallPlant', 3.7, -2.1, 0, { size: [0.9, 2.0, 0.9] }),
  onFloor('tallPlant', -4.9, -4.9, 0, { size: [1.0, 2.3, 1.0], variant: 1 }),
  // hall: everyday furniture, to read the size of the letters by
  hall('tallPlant', 9.4, -30.4, { size: [1.2, 2.6, 1.2] }),
  hall('tallPlant', 0.4, -30.4, { size: [1.2, 2.6, 1.2], variant: 1 }),
  hall('officeChair', 8.6, -22.6, { rotY: 40 }),
  hall('officeChair', 1.8, -17.6, { rotY: 200, variant: 1 }),
  hall('trolley', 7.4, -13.4, { rotY: 24 }),
];

const lamp = (pos: Vec3, intensity: number, color = '#ffd9a8') => ({ kind: 'point' as const, pos, intensity, color, radius: 0.2 });

export const level: LevelDef = {
  id: TITLE_ID,
  order: -1,
  ticket: 'SC-000',
  title: { en: 'Title', ko: '타이틀' },
  objective: { en: '', ko: '' },
  // on the gallery floor: the lightmap layout looks for the air the camera moves in from here
  spawn: { pos: [0, 0, 1], yaw: 0 },
  killY: -40,
  lighting: 'office',
  solids,
  props: [],
  elements: decorItems,
  visual: {
    zones: [
      { min: [-6, F, EDGE], max: [4.4, 4.2, 4], probe: [0.4, 1.7, -2.2] },
      { min: [W, F, Z1], max: [E, TOP, EDGE], probe: [3, 1.2, -18] },
    ],
    sun: { azimuth: 60, elevation: 23, intensity: 11, color: '#ffdcae' },
    volumetric: 0.45,
    // most of the hall lies in the shade and pulls the automatic exposure up: this factor holds it at the sunlit letters
    exposure: 0.18,
    lights: [
      lamp([3.6, 1.5, -4.4], 5),
      // a spotlight on the theatre letters
      { kind: 'spot', pos: [1.2, 6.4, -6.6], dir: [0.42, -0.62, -0.66], angle: 22, penumbra: 0.6, intensity: 130, color: '#ffe2bd', radius: 0.12 },
      // wash on the far wall behind the big letters
      { kind: 'rect', pos: [6, TOP - 0.7, Z1 + 1.6], dir: [0, -1, -0.35], size: [20, 0.3], intensity: 14, color: '#ffd7a6' },
    ],
  },
};
