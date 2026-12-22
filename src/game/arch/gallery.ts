/**
 * Seven sample rooms that show what the architecture kit can do (docs/ARCH_KIT.md). Not part of the game: nothing in it
 * imports this file. `node src/game/arch/build-gallery.mjs` makes a private build with these levels, bakes and renders them;
 * tests/arch.test.ts checks them.
 */
import { againstWall, box, decor, doorFor, onFloor, plate, room, wallDecor, wallSign, type RoomSpec } from '../../levels/builders';
import { arch, archRoom, heightScale, lettering, run, spotLights, wallTrack } from '../../levels/arch';
import type { DecorDef, LevelDef, LightingPreset, SolidDef, VisualDef } from '../../types';

interface Sample {
  id: string;
  title: string;
  lighting: LightingPreset;
  spec: RoomSpec;
  extra?: SolidDef[];
  spawn: LevelDef['spawn'];
  visual: VisualDef;
  elements: LevelDef['elements'];
}

/** The doors lead nowhere: a wall right behind them closes the shell (no sun and no windows without one). */
export const behind = (r: RoomSpec, d: NonNullable<RoomSpec['doors']>[number]): SolidDef => {
  const ns = d.side === 'n' || d.side === 's';
  const c = { n: r.z0 - 0.25, s: r.z1 + 0.25, w: r.x0 - 0.25, e: r.x1 + 0.25 }[d.side];
  return box(ns ? [d.at, 1.6, c] : [c, 1.6, d.at], ns ? [3, 3.6, 0.1] : [0.1, 3.6, 3], 'concrete');
};

const make = (s: Sample): LevelDef => ({
  id: s.id, order: 0, ticket: s.id.toUpperCase(), title: s.title, objective: s.title, spawn: s.spawn, lighting: s.lighting,
  solids: [...room({ trim: false, lights: false, ...s.spec }), ...(s.extra ?? []), ...(s.spec.doors ?? []).map((d) => behind(s.spec, d))],
  props: [],
  elements: [...(s.spec.doors ?? []).map((d, i) => doorFor(s.spec, d, { id: `d${i}`, requires: ['never'] })), ...s.elements],
  visual: { ...s.visual, zones: [{ min: [s.spec.x0, s.spec.y ?? 0, s.spec.z0], max: [s.spec.x1, (s.spec.y ?? 0) + s.spec.height, s.spec.z1] }] },
});

// ───────────────────────────── 1 · mid-century reception ─────────────────────────────

const RECEPTION: RoomSpec = {
  x0: -6, z0: -10, x1: 6, z1: 0, height: 3.6, floor: 'tile', ceiling: 'wall',
  doors: [{ side: 'n', at: -4.4, width: 1.6, height: 2.5 }],
  windows: [{ side: 'w', at: -5.4, width: 5.2, height: 2.3, sill: 0.45 }],
};
function reception(): LevelDef {
  const A = archRoom(RECEPTION);
  const track = wallTrack(A, 'e', { from: -8.6, to: -3.6, n: 4, h: 1.55, off: 1.5 });
  return make({
    id: 'sc-901', title: 'Reception', lighting: 'office', spec: RECEPTION, spawn: { pos: [-1.6, 0, -0.9], yaw: -14, pitch: 0 },
    visual: {
      sun: { azimuth: -108, elevation: 27, intensity: 6 }, volumetric: 0.6,
      arch: arch(
        A.skin({ floor: { name: 'terrazzo', tint: '#f1ebe0' }, walls: { name: 'limewash', tint: '#cbae86' }, ceiling: { name: 'smoothCeiling', tint: '#efe7d8' } }),
        // the slat wall behind the desk, with a brass edge, and the light that falls down it
        A.wall('n', { kind: 'slats', mat: 'walnut#d8b99a', pitch: 0.075, width: 0.042, depth: 0.028, s: [-3.2, 6], y: [0, 3.6], back: 'felt#1c1714', edge: 'brass' }),
        A.wall('n', { kind: 'cove', mat: 'paint#efe7d8', up: false, drop: 0.2, out: 0.2, s: [-3.2, 6], glow: { color: '#ffd9a0', flux: 7 } }),
        A.wall('esw', { kind: 'moulding', profile: 'skirtRound', mat: 'walnut#c9a484' }),
        A.wall('n', { kind: 'moulding', profile: 'skirtRound', mat: 'walnut#c9a484', s: [-6, -3.2] }),
        A.wall('n', { kind: 'surround', style: 'timber', mat: 'walnut#c9a484' }),
        A.wall('w', { kind: 'surround', style: 'timber', mat: 'walnut#c9a484', to: 'windows' }),
        A.wall('w', { kind: 'glazing', mat: 'walnut#a98a70', cols: 4, rows: 1, transom: 2.0 }),
        // tapestry of felt
        A.wall('e', { kind: 'tiles', pattern: 'arc', colors: ['#b5532f', '#e0a33a', '#1f6f66', '#e8d9bd', '#7b2f27', '#d9b48a'], size: 0.4, s: [-8.1, -4.1], y: [0.7, 2.7], thick: 0.022, seed: 5 }),
        A.wall('e', { kind: 'moulding', profile: 'line', mat: 'brass', s: [-8.2, -4.0], at: 0.62 }),
        // a painted sunrise on the wall behind the visitor
        A.paint('s', [0.6, 0], ([[2.75, 2.2, '#8f3b26'], [2.1, 1.6, '#d08a34'], [1.5, 1.05, '#f0e2c6'], [0.95, 0, '#1f6f66']] as const)
          .map(([r, hole, color]) => ({ t: 'circle' as const, x: 0, y: 0, r, hole, arc: [0, 180] as [number, number], color })), { wear: 0 }),
        // timber raft over the desk
        A.top({ kind: 'ceilingSlats', mat: 'oak#d9b78e', along: 'x', pitch: 0.11, width: 0.03, depth: 0.09, drop: 0.05, back: 'paint#2b2520' }).map((p) => ({ ...p, box: [-3.2, 0, -9.8, 6, 3.6, -6.4] as [number, number, number, number, number, number] })),
        A.pendants('ring', [[1.6, -7.6]], { size: 1.7, drop: 0.62, mat: 'brass', glow: { flux: 60, color: '#ffdca8' } }),
        A.pendants('globe', [[4.6, -1.9], [5.2, -2.7]], { size: 0.32, drop: 0.95, glow: { flux: 16 } }),
        A.add({ kind: 'inlay', mat: 'brass', pattern: 'lines', w: 0.014, lines: [[-3.2, -10, -3.2, 0], [-6, -5.4, 6, -5.4]] }),
        A.add({ kind: 'floor', finish: { name: 'terrazzo', tint: '#7e9a8c' }, rects: [[-3.2, -5.4, 6, -5.1]] }),
        track,
      ),
      lights: spotLights(track, { intensity: 16, angle: 26 }),
    },
    elements: [
      againstWall({ x0: -6, x1: 6, z0: -7.9, z1: 0 }, 'n', 'reception', 1.6, { size: [3.6, 1.1, 0.9], variant: 1 }),
      onFloor('sofa', 4.7, -1.1, 0, { rotY: 180, variant: 0, color: '#b5532f' }), onFloor('coffeeTable', 4.5, -2.6, 0, {}), onFloor('tallPlant', -5.4, -9.3, 0, { size: [0.9, 2.2, 0.9] }),
      onFloor('plant', 5.5, -3.7, 0, {}), onFloor('plant', -5.5, -1.2, 0, { size: [0.7, 1.2, 0.7] }),
      wallSign(RECEPTION, 'n', 1.6, 2.35, [3.4, 0.5], 'PARALLAX & PARTNERS', 'neon'),
      plate('p', 's', -2.4, -4.0, 5, { size: [1.6, 1.6] }),
    ],
  });
}

// ───────────────────────────── 2 · brick loft ─────────────────────────────

const LOFT: RoomSpec = {
  x0: -5.5, z0: -14, x1: 5.5, z1: 0, height: 6.4, floor: 'wood', ceiling: 'wood',
  doors: [{ side: 'n', at: 0, width: 1.6, height: 2.5 }],
  windows: [-11.6, -7, -2.4].map((at) => ({ side: 'e' as const, at, width: 2.9, height: 3.4, sill: 1.1 })),
};
function loft(): LevelDef {
  const A = archRoom(LOFT);
  return make({
    id: 'sc-902', title: 'Loft', lighting: 'office', spec: LOFT, spawn: { pos: [-1.6, 0, -0.8], yaw: -12, pitch: 8 },
    visual: {
      sun: { azimuth: 105, elevation: 34, intensity: 7, color: '#ffe6c0' }, volumetric: 0.4,
      arch: arch(
        A.skin({ floor: 'herringbone', walls: 'brickWhite', n: { name: 'brickWhite', tint: '#f6efe4' }, ceiling: { name: 'oakPlank', tint: '#8d6b4c' } }),
        A.wall('e', { kind: 'surround', style: 'brick', to: 'windows' }),
        A.wall('e', { kind: 'glazing', mat: 'paint#1d2022', cols: 4, rows: 5 }),
        A.wall('n', { kind: 'surround', style: 'steel' }),
        A.wall('all', { kind: 'moulding', profile: 'skirtTall', mat: 'paint#2c3133' }),
        A.wall('e', { kind: 'piers', style: 'steelH', mat: 'paint#2a2e30', at: [-9.3, -4.7], w: 0.2, d: 0.03 }),
        A.top({ kind: 'trusses', type: 'queen', mat: 'oak#a9825a', span: 'x', at: [-11.7, -7.0, -2.3], h: 0.95, drop: 0.16, size: 0.17, steel: 'paint#17181a' }),
        A.top({ kind: 'beams', mat: 'oak#9c7750', along: 'z', every: 1.4, w: 0.1, h: 0.17 }),
        run('festoon', [[-5.4, 4.6, -13.2], [5.4, 4.6, -9.4], [-5.4, 4.6, -5.0], [5.4, 4.6, -0.9]], { bulbs: 0.62, sag: 0.5, glow: { flux: 1.8 } }),
        A.pendants('cluster', [[-1.4, -9.4]], { drop: 2.6, n: 9, size: 0.42, mat: 'brass', glow: { flux: 34 } }),
        // the bar that keeps rising
        A.paint('w', [-9.0, 0], heightScale({ from: 0, to: 5.5, step: 0.5, color: '#1b4f4a', w: 0.7, h: 0.24 }), { mode: 'surface', wear: 0.35 }),
        A.paint('w', [-1.0, 1.9], [lettering('RAISE', 1.05, '#1b4f4a', { y: 1.35, weight: 0.2 }), lettering('THE BAR', 1.05, '#c9502e', { weight: 0.2 })], { mode: 'surface', wear: 0.4 }),
        A.wall('n', { kind: 'slats', shape: 'round', mat: 'oak#c39a6b', pitch: 0.06, width: 0.05, depth: 0.028, y: [3.0, 3.9], back: 'oak#6b4d33', edge: 'paint#1d2022' }),
        run('duct', [[-4.2, 5.0, -13.9], [-4.2, 5.0, -0.1]], { r: 0.24, hang: 6.4, outlets: 3.4 }),
        run('conduit', [[-5.46, 0.3, -12.6], [-5.46, 3.6, -12.6], [-5.46, 3.6, -10.2]], { n: 2 }),
      ),
    },
    elements: [
      onFloor('counter', -3.4, -11.6, 0, { size: [3.4, 1.05, 0.75], variant: 1 }), onFloor('barStool', -4.2, -10.6, 0, {}), onFloor('barStool', -3.3, -10.5, 0, { rotY: 20 }), onFloor('barStool', -2.4, -10.6, 0, {}),
      onFloor('meetingTable', 1.4, -5.2, 0, { size: [3.2, 0.75, 1.2], rotY: 90, variant: 1 }),
      onFloor('tallPlant', 4.6, -9.4, 0, { size: [1.1, 2.6, 1.1] }), onFloor('tallPlant', 4.7, -0.9, 0, {}), onFloor('plant', 4.4, -10.4, 0, {}),
    ],
  });
}

// ───────────────────────────── 3 · 1970s shipping floor ─────────────────────────────

const SHIPPING: RoomSpec = {
  x0: -7, z0: -14, x1: 7, z1: 0, height: 4.8, floor: 'concrete', ceiling: 'metal',
  doors: [{ side: 'n', at: 3.6, width: 2.0, height: 2.7 }, { side: 'w', at: -9.6, width: 1.6, height: 2.5 }],
};
const ORANGE = '#d4622a', MUSTARD = '#dca032', BROWN = '#5b2e1c', CREAM = '#ead9b6';
function shipping(): LevelDef {
  const A = archRoom(SHIPPING);
  return make({
    id: 'sc-903', title: 'Shipping', lighting: 'office', spec: SHIPPING, spawn: { pos: [-2.2, 0, -0.9], yaw: -8, pitch: 0 },
    extra: [box([-3.2, 2.4, -7], [0.5, 4.8, 0.5], 'concrete'), box([3.2, 2.4, -7], [0.5, 4.8, 0.5], 'concrete')],
    visual: {
      arch: arch(
        A.skin({ floor: { name: 'quarry', tint: '#e8d2c4' }, ceiling: { name: 'paintedConcrete', tint: '#cfc6b2' } }),
        A.dado('all', { h: 1.55, finish: { name: 'glazedBrick', tint: '#efe8d6' }, above: { name: 'plaster', tint: '#e9d9b8' }, rail: 'bullnose', railMat: 'gloss#6b3a22' }),
        A.stripes('nw', { colors: [BROWN, ORANGE, MUSTARD, CREAM], y: 1.78, w: 0.24, gap: 0.05, r: 0.16 }),
        A.stripes('e', { colors: [BROWN, ORANGE, MUSTARD, CREAM], y: 1.78, w: [0.24, 0.5], gap: 0.05 }),
        A.stripes('s', { colors: [BROWN, ORANGE, MUSTARD, CREAM], y: 1.78, w: 0.24, gap: 0.05 }),
        A.wall('nw', { kind: 'surround', style: 'steel', mat: 'paint#5b2e1c', w: 0.09 }),
        A.wall('all', { kind: 'moulding', profile: 'skirtSteel', mat: 'steel' }),
        A.top({ kind: 'deck', mat: 'paint#d8cdb4', along: 'x', pitch: 0.26, depth: 0.05 }),
        A.top({ kind: 'beams', type: 'steelI', mat: 'paint#5b2e1c', along: 'x', at: [-11.6, -7, -2.4], w: 0.16, h: 0.34, drop: 0.05 }),
        A.top({ kind: 'crane', mat: 'paint#e2a51d', along: 'z', at: 0.4, drop: 0.38, trolley: -9.2, hook: 0.5 }),
        // light slots between the beams
        A.add({ kind: 'strip', on: 'ceiling', w: 0.5, h: 0.07, mat: 'paint#d8cdb4', glow: { color: '#eaf1f2', flux: 13, look: 4 }, lines: [[-6.4, -9.3, 6.4, -9.3], [-6.4, -4.7, 6.4, -4.7]] }),
        A.pendantGrid('dome', 3, 1, { size: 0.62, drop: 0.95, mat: 'paint#d4622a', glow: { flux: 15 }, area: [-7, -2.8, 7, -2.0] }),
        A.add({ kind: 'columns', style: 'bands', mat: 'paint#e2a51d', bands: [{ y: [0, 1.3], mat: 'paint#e2a51d' }, { y: [1.3, 1.36], mat: 'paint#23201d' }, { y: [1.36, 4.8], mat: 'paint#e9d9b8' }] }),
        // lanes, numbers, arrows
        A.paint('floor', [-1.5, -0.4], [
          { t: 'rect', x: -0.05, y: 0, w: 0.1, h: 13.2, color: '#e8c33a' }, { t: 'rect', x: 2.95, y: 0, w: 0.1, h: 13.2, color: '#e8c33a' },
          { t: 'arrow', x: 1.5, y: 4.2, len: 1.9, w: 0.26, turn: 90, color: '#efe6d2' }, { t: 'arrow', x: 1.5, y: 8.4, len: 1.9, w: 0.26, turn: 90, color: '#efe6d2' },
          lettering('SMALL', 0.55, '#efe6d2', { x: 1.5, y: 2.6, align: 'c' }), lettering('SMALLER', 0.42, '#efe6d2', { x: 1.5, y: 7.2, align: 'c' }), lettering('SMALLEST', 0.32, '#efe6d2', { x: 1.5, y: 11.4, align: 'c' }),
        ], { wear: 0.45 }),
        A.paint('floor', [3.4, -10.2], [{ t: 'hazard', x: 0, y: 0, w: 3.2, h: 0.18, color: '#23201d' }, { t: 'line', pts: [[0, 0], [3.2, 0], [3.2, 2.4], [0, 2.4]], closed: true, w: 0.09, color: '#e8c33a' }], { wear: 0.4 }),
        A.paint('s', [1.6, 3.0], [lettering('SIZE IS RELATIVE', 0.86, '#5b2e1c', { x: 0, y: 0, align: 'c', style: 'triple', weight: 0.26 })], { wear: 0.1 }),
        run('pipe', [[-6.8, 4.2, -13.9], [-6.8, 4.2, -0.1]], { n: 2, r: 0.045, mats: ['paint#5b2e1c', 'paint#d4622a'], hang: 4.8, valves: [4.2] }),
        A.add({ kind: 'floorItem', type: 'channel', at: [[5.6, -5.4, 0.16, 6]] }),
      ),
    },
    elements: [
      onFloor('pallet', 5, -11.4, 0, {}), onFloor('boxStack', 5, -11.4, 0.144, {}), onFloor('trolley', -5.6, -4.2, 0, {}), onFloor('shelfUnit', -4.4, -13.6, 0, { size: [2.4, 2.2, 0.5] }),
      onFloor('workbench', 6.4, -3, 0, { rotY: -90 }), onFloor('conveyor', -5.4, -7.4, 0, { rotY: 90 }), onFloor('parcelCage', -6.2, -12.4, 0, {}),
    ],
  });
}

// ───────────────────────────── 4 · civic library ─────────────────────────────

const LIBRARY: RoomSpec = {
  x0: -5.5, z0: -15, x1: 5.5, z1: 0, height: 5.4, floor: 'wood', ceiling: 'wall',
  doors: [{ side: 's', at: 0, width: 1.6, height: 2.5 }],
  windows: [-11.8, -7.5, -3.2].map((at) => ({ side: 'w' as const, at, width: 1.5, height: 1.9, sill: 3.0 })),
};
function library(): LevelDef {
  const A = archRoom(LIBRARY);
  const GREEN = 'paint#23423a', OAK = 'oak#c08f5c';
  return make({
    id: 'sc-904', title: 'Records', lighting: 'evening', spec: LIBRARY, spawn: { pos: [-1.5, 0, -1.0], yaw: -8, pitch: 3 },
    visual: {
      sun: { azimuth: -100, elevation: 36, intensity: 6, color: '#ffd9a0' }, volumetric: 0.55,
      arch: arch(
        A.skin({ floor: 'herringbone', walls: { name: 'plaster', tint: '#2d5549' }, ceiling: { name: 'plaster', tint: '#1b2321' } }),
        A.add({ kind: 'floor', finish: { name: 'marbleDark' }, border: [0, 0.55], edge: 'brass', edgeW: 0.02 }),
        A.wall('all', { kind: 'panelling', style: 'raised', mat: OAK, y: [0, 2.55], rows: [1, 2.2], pitch: 1.4, stile: 0.11 }),
        A.wall('all', { kind: 'moulding', profile: 'cornice', mat: OAK, size: 1.5 }),
        A.wall('all', { kind: 'moulding', profile: 'pictureRail', mat: 'brass', at: 2.62 }),
        A.wall('ew', { kind: 'piers', style: 'fluted', mat: OAK, at: [-14.4, -9.65, -5.35, -0.6], w: 0.42, d: 0.03 }),
        A.wall('n', { kind: 'piers', style: 'fluted', mat: OAK, at: [-2.4, 2.4], w: 0.5, d: 0.03 }),
        A.wall('w', { kind: 'surround', style: 'civic', mat: OAK, to: 'windows' }),
        A.wall('w', { kind: 'glazing', mat: 'paint#2a241d', cols: 3, rows: 4 }),
        A.wall('s', { kind: 'surround', style: 'civic', mat: OAK }),
        A.top({ kind: 'ceilingSlats', mat: 'oak#b98757', along: 'z', pitch: 0.21, width: 0.09, depth: 0.09, drop: 0.05, vault: 0.55, back: 'paint#15110e' }),
        A.wall('n', { kind: 'niche', at: 0, w: 2.6, y: [2.9, 4.6], depth: 0.12, back: { name: 'travertine' }, mat: 'brass', frame: 'brass', glow: { flux: 0.8, color: '#ffd59a' } }),
        A.wall('e', { kind: 'wallLight', type: 'picture', at: [-12, -7.5, -3], h: 2.95, w: 1.1, glow: { flux: 6 } }),
        A.wall('n', { kind: 'wallLight', type: 'globe', at: [-3.7, 3.7], h: 3.2, w: 0.26, glow: { flux: 8 } }),
        A.pendants('globe', [[0, -12], [0, -7.5], [0, -3]], { size: 0.5, drop: 1.7, mat: 'brass', glow: { flux: 20 } }),
        A.add({ kind: 'inlay', pattern: 'medallion', mat: 'brass', mat2: 'marble#3c5a4c', mat3: 'marble#d9cdb4', at: [0, -7.5], size: 1.5, w: 0.014 }),
      ),
    },
    elements: [
      ...[-13.2, -11.1, -8.6, -6.6, -4.2, -2.1].map((z): DecorDef => againstWall(LIBRARY, 'e', 'bookshelf', z, { size: [1.9, 2.4, 0.36], variant: 1 })),
      againstWall(LIBRARY, 'w', 'bookshelf', -12.6, { size: [1.9, 2.4, 0.36], variant: 0 }),
      onFloor('meetingTable', 0, -11.4, 0, { size: [1.3, 0.76, 2.8], variant: 1 }), decor('deskLamp', [0, 0.76, -12], { onFloor: true, color: '#1f5c49' }), decor('deskLamp', [0, 0.76, -10.8], { onFloor: true, color: '#1f5c49' }),
      onFloor('armchair', -4.3, -4.2, 0, { rotY: 60, color: '#6e2c25' }), onFloor('floorLamp', -4.8, -5.3, 0, {}),
    ],
  });
}

// ───────────────────────────── 5 · marble boardroom ─────────────────────────────

const BOARD: RoomSpec = {
  x0: -6.5, z0: -11, x1: 6.5, z1: 0, height: 4.0, floor: 'carpetDark', ceiling: 'wall',
  doors: [{ side: 's', at: 4.2, width: 1.6, height: 2.6 }],
  windows: [{ side: 'w', at: -8, width: 3.4, height: 3.2, sill: 0.35 }, { side: 'w', at: -3, width: 3.4, height: 3.2, sill: 0.35 }],
};
function boardroom(): LevelDef {
  const A = archRoom(BOARD);
  const trackE = wallTrack(A, 'e', { from: -10, to: -1, n: 5, h: 1.7, off: 1.0, drop: 0.45 });
  const trackN = wallTrack(A, 'n', { from: -3.4, to: 3.4, n: 4, h: 1.9, off: 1.0, drop: 0.45 });
  return make({
    id: 'sc-905', title: 'Boardroom', lighting: 'office', spec: BOARD, spawn: { pos: [-1.4, 0, -0.9], yaw: -10, pitch: 2 },
    visual: {
      sun: { azimuth: -120, elevation: 30, intensity: 5 }, volumetric: 0.5, exposure: 1.35,
      arch: arch(
        A.skin({ floor: { name: 'carpetPlush', tint: '#1d2a44' }, walls: { name: 'plaster', tint: '#d8cbb6' } }),
        A.wall('n', { kind: 'field', finish: 'marbleGreen', size: [1.2, 2.35], s: [-3.6, 3.6], y: [0, 4], book: true, joint: 'brass', gap: 0.006, thick: 0.014 }),
        A.wall('n', { kind: 'slats', shape: 'flute', mat: 'paint#cdbfa8', pitch: 0.09, depth: 0.026, s: [-6.5, -3.6], y: [0.14, 4], back: false }),
        A.wall('n', { kind: 'slats', shape: 'flute', mat: 'paint#cdbfa8', pitch: 0.09, depth: 0.026, s: [3.6, 6.5], y: [0.14, 4], back: false }),
        A.wall('n', { kind: 'piers', style: 'deco', mat: 'brass', at: [-3.6, 3.6], w: 0.16, d: 0.03, base: false, capital: false }),
        A.wall('e', { kind: 'panelling', style: 'padded', mat: 'walnut#9c7a62', infill: 'leather#5c241f', y: [0, 3.2], rows: [1, 1, 1], pitch: 1.0, stile: 0.05, cap: 'brass' }),
        A.wall('esw', { kind: 'moulding', profile: 'skirtTall', mat: 'walnut#8a6a54' }),
        A.wall('n', { kind: 'moulding', profile: 'skirtShadow', mat: 'brass' }),
        A.wall('w', { kind: 'surround', style: 'bronze', to: 'windows' }), A.wall('w', { kind: 'glazing', mat: 'brass#8a6a42', cols: 3, rows: 1, transom: 2.7 }),
        A.wall('s', { kind: 'surround', style: 'bronze' }),
        A.top({ kind: 'coffers', mat: 'paint#e6dcc9', shape: 'round', grid: [1, 1], rib: 1.4, depth: 0.42, steps: 2, field: { name: 'smoothCeiling', tint: '#f1e6d2' }, glow: { type: 'cove', color: '#ffdba6', flux: 4 }, bead: 'brass' }),
        A.pendants('ring', [[0, -5.5]], { size: 2.6, drop: 0.86, mat: 'brass', glow: { flux: 80, color: '#ffe2b6' } }),
        A.add({ kind: 'inlay', pattern: 'compass', mat: 'brass#d8b06a', mat2: 'felt#c9b48a', mat3: 'felt#6b7ea0', at: [0, -5.5], size: 3.3, w: 0.03 }),
        trackN, trackE,
      ),
      lights: [...spotLights(trackN, { intensity: 52, angle: 26, profile: 'scallop' }), ...spotLights(trackE, { intensity: 20, angle: 44, penumbra: 1 })],
    },
    elements: [
      onFloor('meetingTable', 0, -5.5, 0, { size: [4.2, 0.75, 1.6], variant: 1 }),
      ...[-1.4, 0, 1.4].flatMap((x): DecorDef[] => [onFloor('officeChair', x, -4.2, 0, { rotY: 180, variant: 2 }), onFloor('officeChair', x, -6.8, 0, { variant: 2 })]),
      onFloor('tallPlant', 5.7, -10.2, 0, {}),
      wallDecor(BOARD, 'n', 'wallClock', 0, 2.7, { size: [0.7, 0.7, 0.07] }),
    ],
  });
}

// ───────────────────────────── 6 · bunker ─────────────────────────────

const BUNKER: RoomSpec = {
  x0: -6, z0: -13, x1: 6, z1: 0, height: 4.2, floor: 'concrete', wall: 'concrete', ceiling: 'concrete',
  doors: [{ side: 'n', at: 0, width: 1.8, height: 2.6 }],
};
function bunker(): LevelDef {
  const A = archRoom(BUNKER);
  return make({
    id: 'sc-906', title: 'Sub-basement', lighting: 'basement', spec: BUNKER, spawn: { pos: [-1.7, 0, -0.9], yaw: -8, pitch: 0 },
    extra: [box([-3.4, 2.1, -6.5], [0.6, 4.2, 0.6], 'concrete'), box([3.4, 2.1, -6.5], [0.6, 4.2, 0.6], 'concrete')],
    visual: {
      volumetric: 1.2, lights: [{ kind: 'spot', pos: [-5.2, 3.2, -9.6], angle: 38, intensity: 26, color: '#ffb469', profile: 'par' }, { kind: 'spot', pos: [4.6, 3.1, -11.2], angle: 42, intensity: 18, color: '#ffb469' }],
      arch: arch(
        A.skin({ floor: { name: 'polishedConcrete', tint: '#9aa09c' }, walls: 'boardConcrete', ceiling: { name: 'boardConcrete', tint: '#b9bdb8' } }),
        // the flood line, and everything below it damp
        A.paint('w', [-6.5, 0], [{ t: 'rect', x: -6.5, y: 1.32, w: 13, h: 0.05, color: '#2f7d4a' }], { wear: 0.5 }),
        A.paint('w', [-0.6, 1.46], [lettering('FLOOD 1987', 0.24, '#4aa36b')], { wear: 0.2 }),
        A.paint('e', [-6.5, 0], [{ t: 'rect', x: -6.5, y: 1.32, w: 13, h: 0.05, color: '#2f7d4a' }], { wear: 0.5 }),
        A.paint('e', [-6.5, 1.0], [lettering('B2', 2.3, '#e9ebe4', { align: 'c', style: 'stencil', weight: 0.24 })], { wear: 0.5, mode: 'surface' }),
        A.paint('w', [-2.6, 1.8], [lettering('PUMPS', 0.42, '#d6a52c', { align: 'c', style: 'stencil', weight: 0.2 }), { t: 'arrow', x: 0.95, y: 0.21, len: 0.9, w: 0.12, color: '#d6a52c' }], { wear: 0.45 }),
        A.top({ kind: 'beams', type: 'concrete', mat: 'concrete#b9bab5', along: 'x', at: [-10.8, -6.5, -2.2], w: 0.5, h: 0.42 }),
        run('pipe', [[-5.7, 3.35, -12.9], [-5.7, 3.35, -0.1]], { n: 1, r: 0.11, mat: 'paint#3f6b7a', hang: 4.2, valves: [5.2], band: '#e9e4d2' }),
        run('pipe', [[-5.2, 3.5, -12.9], [-5.2, 3.5, -4.2], [-5.86, 3.5, -4.2], [-5.86, 0.2, -4.2]], { n: 1, r: 0.05, mat: 'paint#a63a2a', hang: 4.2, valves: [11.2] }),
        run('pipe', [[-4.8, 3.55, -12.9], [-4.8, 3.55, -0.1]], { n: 2, r: 0.034, mats: ['paint#c8a02c', 'steel'], hang: 4.2 }),
        run('ductRect', [[4.6, 3.5, -12.9], [4.6, 3.5, -0.1]], { size: [0.6, 0.36], hang: 4.2, outlets: 3.4 }),
        run('tray', [[1.9, 3.6, -12.9], [1.9, 3.6, -0.1]], { hang: 4.2, size: [0.34, 0.06] }),
        run('conduit', [[5.96, 1.2, -1.6], [5.96, 3.0, -1.6], [5.96, 3.0, -4.2]], { n: 3 }),
        A.wall('e', { kind: 'wallLight', type: 'bulkhead', at: [-11.8, -8.9, -2.6], h: 2.75, glow: { color: '#ffc27a', flux: 26 } }),
        A.wall('w', { kind: 'wallLight', type: 'bulkhead', at: [-9.4, -1.6], h: 2.75, glow: { color: '#ffc27a', flux: 26 } }),
        A.wall('n', { kind: 'surround', style: 'steel', mat: 'paint#d6a52c', w: 0.09 }),
        A.wall('n', { kind: 'wallLight', type: 'batten', at: [0], h: 3.3, w: 1.5, glow: { color: '#d9efff', flux: 22, look: 9 } }),
        A.add({ kind: 'columns', style: 'bands', mat: 'paint#d6a52c', bands: [{ y: [0, 1.1], mat: 'paint#d6a52c' }, { y: [0.94, 1.0], mat: 'paint#1a1a19' }] }),
        A.add({ kind: 'floorItem', type: 'channel', at: [[0, -6.5, 0.2, 11.5]] }),
        A.paint('floor', [-1.4, -12.3], [{ t: 'hazard', x: 0, y: 0, w: 2.8, h: 0.24, color: '#d6a52c' }], { wear: 0.5 }),
      ),
    },
    elements: [
      onFloor('workbench', -5.4, -9.4, 0, { rotY: 90 }), decor('deskLamp', [-5.5, 0.9, -9.8], { onFloor: true }), onFloor('locker', 5.7, -9.0, 0, { rotY: -90 }),
      onFloor('boxStack', -5.2, -11.8, 0, {}), onFloor('pallet', 4.8, -11.6, 0, {}), onFloor('boxStack', 4.8, -11.6, 0.144, {}), onFloor('fireExtinguisher', 1.4, -12.8, 0, {}),
    ],
  });
}

// ───────────────────────────── 7 · design studio, anamorphic ─────────────────────────────

const STUDIO: RoomSpec = {
  x0: -6, z0: -12, x1: 6, z1: 0, height: 4.4, floor: 'concrete', ceiling: 'wall',
  doors: [{ side: 's', at: 3.6, width: 1.6, height: 2.5 }],
  windows: [{ side: 'w', at: -8.6, width: 3.6, height: 3.0, sill: 0.5 }, { side: 'w', at: -3.6, width: 3.6, height: 3.0, sill: 0.5 }],
};
function studio(): LevelDef {
  const A = archRoom(STUDIO);
  const PINK = '#e8467c', COBALT = '#2446c8', ORANGE2 = '#f28a2e', MINT = '#8fd3b6';
  const eye: [number, number, number] = [-1.2, 1.62, -1.4], look: [number, number, number] = [1.3, 1.75, -8.4];
  return make({
    id: 'sc-907', title: 'Studio', lighting: 'evening', spec: STUDIO, spawn: { pos: [-1.2, 0, -1.4], yaw: -19.65, pitch: 1 },
    extra: [box([2.6, 2.2, -6.2], [0.45, 4.4, 0.45], 'wall')],
    visual: {
      sun: { azimuth: -84, elevation: 19, intensity: 5.5 }, volumetric: 0.45,
      arch: arch(
        A.skin({ floor: { name: 'polishedConcrete', tint: '#e6e2da' }, walls: { name: 'plaster', tint: '#f3eee4' }, ceiling: { name: 'paintedConcrete', tint: '#ece7dc' } }),
        // stands in the air 7 m in front of the player: circles that close only from there
        A.anamorph(eye, look, [
          { t: 'circle', x: -0.2, y: 0.55, r: 2.35, color: PINK }, { t: 'circle', x: -0.2, y: 0.55, r: 1.78, hole: 1.4, color: '#f7f2e8' },
          { t: 'circle', x: 2.5, y: 0.1, r: 1.7, hole: 1.15, color: COBALT }, { t: 'circle', x: -2.6, y: -0.35, r: 1.35, color: ORANGE2 }, { t: 'circle', x: -2.6, y: -0.35, r: 0.72, color: MINT },
          { t: 'rect', x: -4.9, y: -0.62, w: 9.8, h: 0.26, color: COBALT }, { t: 'circle', x: 0.9, y: 1.95, r: 0.62, color: ORANGE2 },
        ], { wear: 0 }),
        A.wall('e', { kind: 'pegboard', s: [-6.4, -2.2], y: [0.9, 3.3], shelves: 4, seed: 4 }),
        A.wall('all', { kind: 'moulding', profile: 'skirtShadow', mat: 'birch' }),
        A.wall('w', { kind: 'surround', style: 'timber', mat: 'birch', to: 'windows' }, { kind: 'glazing', mat: 'birch', cols: 3, rows: 2 }),
        A.wall('s', { kind: 'surround', style: 'timber', mat: 'birch' }),
        A.top({ kind: 'baffles', along: 'x', shape: 'round', colors: ['#e8467c', '#f0e8da', '#2446c8', '#f28a2e', '#8fd3b6'], pitch: 0.72, h: 0.28, len: 2.4, gapLen: 0.5, drop: 0.16 }),
        A.pendants('linear', [[-2.4, -4], [-2.4, -8]], { along: 'z', size: 2.4, drop: 0.95, mat: 'paint#f4f0e8', glow: { flux: 12 } }),
        run('duct', [[4.9, 3.75, -11.9], [4.9, 3.75, -0.1]], { r: 0.2, hang: 4.4, mat: 'paint#e8467c', outlets: 3 }),
      ),
    },
    elements: [
      onFloor('workbench', 5.4, -4.3, 0, { rotY: -90, size: [3.2, 0.9, 0.8] }), onFloor('tallPlant', -4.7, -11, 0, {}), onFloor('plant', -4.9, -10.1, 0, {}), onFloor('easel', -4.6, -6.1, 0, { rotY: 70 }),
      onFloor('paintCans', 3.4, -5.6, 0, {}), onFloor('plotter', -2.6, -11.4, 0, {}),
    ],
  });
}

export const GALLERY: LevelDef[] = [reception(), loft(), shipping(), library(), boardroom(), bunker(), studio()];
