/**
 * Picture catalogue of the architecture kit (docs/ARCH_KIT.md): every piece in a labelled bay. Not part of the game;
 * `node src/game/arch/build-gallery.mjs --extra src/game/arch/catalog.ts --levels sc-911,sc-912,sc-913 …` renders it.
 */
import { box, room, wallSign, type RoomSpec } from '../../levels/builders';
import { arch, archRoom, heightScale, lettering, run, spotLights, type RoomPiece, type WallPiece } from '../../levels/arch';
import { behind } from './gallery';
import type { ArchBox, ArchDef, LevelDef, SignDef, Vec2, VisualDef } from '../../types';

const hall = (id: string, title: string, spec: RoomSpec, visual: VisualDef, elements: LevelDef['elements'], extra: LevelDef['solids'] = []): LevelDef => ({
  id, order: 0, ticket: id.toUpperCase(), title, objective: title, spawn: { pos: [spec.x0 + 2, 0, spec.z1 - 1], yaw: -30 }, lighting: 'office',
  solids: [...room({ trim: false, ...spec }), ...(spec.doors ?? []).map((d) => behind(spec, d)), ...extra], props: [], elements, visual,
});

// ───────────────────────────── walls ─────────────────────────────

const BAY = 3;
type Bay = [string, WallPiece[]];
const NORTH: Bay[] = [
  ['slats square', [{ kind: 'slats', mat: 'oak' }]],
  ['slats round', [{ kind: 'slats', mat: 'walnut', shape: 'round', pitch: 0.05, width: 0.045 }]],
  ['slats vee', [{ kind: 'slats', mat: 'paint#2f5d55', shape: 'vee', pitch: 0.05, width: 0.05 }]],
  ['slats flute', [{ kind: 'slats', mat: 'paint#e3d8c4', shape: 'flute', pitch: 0.09, back: false }]],
  ['slats h, glow', [{ kind: 'slats', mat: 'walnut', dir: 'h', pitch: 0.1, width: 0.07, glow: { every: 6, color: '#ffc98a' } }]],
  ['slats wave', [{ kind: 'slats', mat: 'birch', wave: 1, pitch: 0.045, edge: 'brass' }]],
  ['field book', [{ kind: 'field', finish: 'marbleGreen', size: [0.95, 1.6], book: true, joint: 'brass' }]],
  ['field running', [{ kind: 'field', finish: 'travertine', size: [1, 0.55], bond: 'running' }]],
  ['field tints', [{ kind: 'field', finish: 'feltPanel', size: [0.6, 0.8], thick: 0.02, tints: ['#b5532f', '#e0a33a', '#1f6f66', '#d9c8a8'] }]],
  ['panelling raised', [{ kind: 'panelling', mat: 'oak#b98a5a', style: 'raised', y: [0, 3.2], rows: [1, 2] }]],
  ['panelling moulded', [{ kind: 'panelling', mat: 'paint#35524a', style: 'moulded', y: [0, 1.3], cap: 'paint#35524a' }, { kind: 'field', finish: { name: 'wallpaper', tint: '#7f9a86' }, y: [1.3, 3.2] }]],
];
const SOUTH: Bay[] = [
  ['panelling bead', [{ kind: 'panelling', mat: 'paint#d8dcc8', style: 'bead', y: [0, 1.4] }, { kind: 'moulding', profile: 'pictureRail', mat: 'paint#d8dcc8', at: 2.3 }]],
  ['panelling padded', [{ kind: 'panelling', mat: 'walnut', infill: 'leather#6e2c25', style: 'padded', y: [0, 3.2], rows: [1, 1, 1], pitch: 0.7, stile: 0.05 }]],
  ['tiles hex', [{ kind: 'tiles', pattern: 'hex', colors: ['#2f6f73', '#7fb0a4', '#e3d9c2'], mix: 'fade', fill: 0.6, size: 0.34 }]],
  ['tiles triangle', [{ kind: 'tiles', pattern: 'triangle', colors: ['#c9502e', '#e0a33a', '#5b2e1c', '#ead9b6'], size: 0.42 }]],
  ['tiles diamond', [{ kind: 'tiles', pattern: 'diamond', colors: ['#24364f', '#4f6a8f', '#c9d2dc'], mix: 'bands', size: 0.36 }]],
  ['tiles plank', [{ kind: 'tiles', pattern: 'plank', colors: ['#6b7c5e', '#a9b28c', '#48553f'], size: 0.42 }]],
  ['tiles scale', [{ kind: 'tiles', pattern: 'scale', colors: ['#1f6f66', '#2f8a7c', '#13504a'], size: 0.34, mat: 'gloss' }]],
  ['pegboard', [{ kind: 'pegboard', shelves: 3 }]],
  ['niche', [{ kind: 'niche', at: 25.5, w: 1.7, y: [0.6, 2.6], shelves: 2, frame: 'brass', back: { name: 'zellige' } }]],
  ['piers flat / deco', [{ kind: 'piers', mat: 'paint#d9cfba', style: 'flat', at: [27.6], y: [0, 3.2] }, { kind: 'piers', mat: 'paint#22393a', capital: 'brass', style: 'deco', at: [28.9], y: [0, 3.2] }]],
  ['fluted / H / panel', [{ kind: 'piers', mat: 'oak', style: 'fluted', at: [30.5] }, { kind: 'piers', mat: 'paint#a0392c', style: 'steelH', at: [31.5], w: 0.2 }, { kind: 'piers', mat: 'walnut', style: 'panel', at: [32.5] }]],
];
const WALLS: RoomSpec = { x0: 0, z0: -7, x1: NORTH.length * BAY, z1: 0, height: 3.2, lights: 3 };
function walls(): LevelDef {
  const A = archRoom(WALLS);
  const parts: ArchDef[] = [];
  const signs: SignDef[] = [];
  for (const [wall, list] of [['n', NORTH], ['s', SOUTH]] as const) list.forEach(([name, pieces], i) => {
    const s: Vec2 = [i * BAY + 0.12, (i + 1) * BAY - 0.12];
    for (const p of pieces) parts.push(...A.wall(wall, p.kind === 'niche' || p.kind === 'piers' ? p : { ...p, s }));
    signs.push(wallSign(WALLS, wall, (i + 0.5) * BAY, 2.98, [1.5, 0.22], name, 'label'));
  });
  return hall('sc-911', 'Walls', WALLS, { arch: arch(A.skin({ floor: 'polishedConcrete', walls: 'plaster' }), parts) }, signs);
}

// ───────────────────────────── ceilings and lamps ─────────────────────────────

const C = 5;
type Cell = [string, (b: ArchBox, x: number, z: number) => Array<RoomPiece | null>];
const CEIL: Cell[] = [
  ['coffers rect, cove', () => [{ kind: 'coffers', mat: 'paint#e9e2d4', grid: [2, 2], steps: 2, glow: {} }]],
  ['coffers octagon', () => [{ kind: 'coffers', mat: 'oak#c39a6b', shape: 'octagon', grid: [3, 3], rib: 0.2, field: { name: 'smoothCeiling', tint: '#2c4a44' }, bead: 'brass' }]],
  ['coffers round, ring', () => [{ kind: 'coffers', mat: 'paint#e9e2d4', shape: 'round', grid: [1, 1], rib: 0.8, glow: { type: 'ring' } }]],
  ['rafts round', (_, x, z) => [{ kind: 'rafts', mat: 'felt#d98a3a', round: true, rafts: [[x - 1, z - 0.9, 2.2, 0], [x + 1.1, z + 0.4, 1.8, 0], [x - 0.8, z + 1.4, 1.2, 0]], glow: {} }]],
  ['ceilingSlats, light', () => [{ kind: 'ceilingSlats', mat: 'oak', along: 'x', glow: { every: 9 } }]],
  ['ceilingSlats vault', () => [{ kind: 'ceilingSlats', mat: 'walnut', along: 'x', vault: 0.5, pitch: 0.15, width: 0.06 }]],
  ['baffles wave', () => [{ kind: 'baffles', along: 'x', shape: 'wave', colors: ['#e2725b', '#2a9d8f', '#e9c46a'], pitch: 0.5, h: 0.4 }]],
  ['baffles peak', () => [{ kind: 'baffles', along: 'z', shape: 'peak', colors: ['#24364f', '#8fa3bd'], len: 2.1, pitch: 0.42 }]],
  ['cells', () => [{ kind: 'cells', mat: 'paint#e8e6e0', cell: 0.3 }]],
  ['beams, joists', () => [{ kind: 'beams', mat: 'oak#a9825a', along: 'z', every: 0.6, w: 0.07, h: 0.18 }, { kind: 'beams', mat: 'oak#8d6b4c', along: 'x', every: 2.5, w: 0.18, h: 0.34, brackets: 'paint#17181a' }]],
  ['truss king', () => [{ kind: 'trusses', mat: 'oak#a9825a', span: 'z', type: 'king', at: undefined, every: 2.5, h: 1.1, purlins: 4 }]],
  ['truss queen', () => [{ kind: 'trusses', mat: 'oak#a9825a', span: 'z', type: 'queen', every: 2.5, h: 0.8 }]],
  ['truss warren', () => [{ kind: 'trusses', mat: 'paint#f1f0ea', span: 'z', type: 'warren', every: 1.6, h: 0.6, size: 0.07 }]],
  ['truss tube', () => [{ kind: 'trusses', mat: 'paint#f1f0ea', span: 'z', type: 'tube', every: 2.4, h: 0.7, size: 0.09 }]],
  ['deck, steel I, crane', (_, x) => [{ kind: 'deck', mat: 'paint#d8d4c8', along: 'z' }, { kind: 'beams', type: 'steelI', mat: 'paint#a0392c', along: 'x', every: 2.5, w: 0.16, h: 0.3, drop: 0.05 }, { kind: 'crane', mat: 'paint#e2a51d', along: 'z', at: x, drop: 0.34 }]],
  ['pendants linear, disc', (_, x, z) => [{ kind: 'pendants', type: 'linear', at: [[x - 1, z]], along: 'z', size: 2 }, { kind: 'pendants', type: 'disc', at: [[x + 1.1, z]], size: 0.9 }]],
  ['ring, sputnik', (_, x, z) => [{ kind: 'pendants', type: 'ring', at: [[x - 1, z]], size: 1.4 }, { kind: 'pendants', type: 'sputnik', at: [[x + 1.2, z]] }]],
  ['globe, cluster, dome', (_, x, z) => [{ kind: 'pendants', type: 'globe', at: [[x - 1.7, z]] }, { kind: 'pendants', type: 'cluster', at: [[x, z]], drop: 1 }, { kind: 'pendants', type: 'dome', at: [[x + 1.7, z]], mat: 'paint#c9502e' }]],
  ['cone, cylinder', (_, x, z) => [{ kind: 'pendants', type: 'cone', at: [[x - 1.2, z], [x - 0.5, z]] }, { kind: 'pendants', type: 'cylinder', at: [[x + 0.7, z], [x + 1.1, z], [x + 1.5, z]] }]],
  ['strips', (_, x, z) => [{ kind: 'strip', on: 'ceiling', w: 0.12, lines: [[x - 2, z - 1, x + 2, z - 1], [x - 2, z + 1, x + 2, z + 1]] }, { kind: 'strip', on: 'floor', w: 0.04, glow: { color: '#7fd0ff' }, lines: [[x - 2, z, x + 2, z]] }]],
];
const COLS = 10;
const CEILING: RoomSpec = { x0: 0, z0: -C * 2, x1: COLS * C, z1: 0, height: 4, ceiling: 'wall', lights: false };
function ceilings(): LevelDef {
  const A = archRoom(CEILING);
  const parts: ArchDef[] = [];
  const signs: SignDef[] = [];
  CEIL.forEach(([name, make], i) => {
    const col = i % COLS, row = Math.floor(i / COLS);
    const b: ArchBox = [col * C + 0.1, 0, -C * (2 - row) + 0.05, (col + 1) * C - 0.1, 4, -C * (1 - row) - 0.05];
    for (const p of make(b, (b[0] + b[3]) / 2, (b[2] + b[5]) / 2)) if (p) parts.push({ ...p, box: b } as ArchDef);
    signs.push(wallSign(CEILING, row ? 's' : 'n', (col + 0.5) * C, 2.6, [2.2, 0.3], name, 'label'));
  });
  const fill: Vec2[] = [];
  for (let i = 0; i < COLS; i++) fill.push([(i + 0.5) * C, -C]);
  const h = hall('sc-912', 'Ceilings and lamps', CEILING, { arch: arch(A.skin({ floor: 'oakPlank', walls: 'plaster' }), parts), lights: fill.map(([x, z]) => ({ kind: 'rect' as const, pos: [x, 3.0, z] as [number, number, number], size: [2, 2] as Vec2, dir: [0, 1, 0] as [number, number, number], intensity: 3 })) }, signs);
  return h;
}

// ───────────────────────────── openings, floors, services, paint ─────────────────────────────

const MIXED: RoomSpec = {
  x0: 0, z0: -9, x1: 36, z1: 0, height: 4,
  doors: [1.5, 5, 8.5, 12, 15.5, 19, 22.5].map((at) => ({ side: 'n' as const, at, width: 1.4, height: 2.4 })),
  windows: [2.5, 7, 11.5, 16, 20.5].map((at) => ({ side: 's' as const, at, width: 2.6, height: 2, sill: 0.9 })),
};
function mixed(): LevelDef {
  const A = archRoom(MIXED);
  const styles = ['steel', 'timber', 'bronze', 'civic', 'stone', 'brick', 'deco'] as const;
  const track = { kind: 'track' as const, box: A.box, from: [26, -6.6] as Vec2, to: [34, -6.6] as Vec2, aim: [27, 29, 31, 33].map((x): [number, number, number] => [x, 1.6, -9]) };
  return hall('sc-913', 'Openings, floors, services, paint', MIXED, {
    arch: arch(
      A.skin({ floor: 'epoxy', walls: { name: 'plaster', tint: '#d9d2c4' }, ceiling: { name: 'paintedConcrete', tint: '#c9c6be' } }),
      styles.map((style, i) => A.wall('n', { kind: 'surround', style, at: [1.5, 5, 8.5, 12, 15.5, 19, 22.5][i], s: [i * 3.5, i * 3.5 + 3.4] })),
      A.wall('s', { kind: 'surround', style: 'steel', to: 'windows', at: 2.5 }, { kind: 'glazing', mat: 'paint#1c1f22', at: 2.5, cols: 4, rows: 4 }),
      A.wall('s', { kind: 'surround', style: 'timber', to: 'windows', at: 7 }, { kind: 'glazing', mat: 'oak', at: 7, cols: 3, rows: 1, transom: 2.2, frost: [0.9, 1.5] }),
      A.wall('s', { kind: 'surround', style: 'bronze', to: 'windows', at: 11.5 }, { kind: 'glazing', mat: 'brass#8a6a42', at: 11.5, cols: 5, rows: 3, tints: ['#d98a3a', '', '#2a9d8f', '', '#e9c46a'] }),
      A.wall('s', { kind: 'surround', style: 'civic', to: 'windows', at: 16 }, { kind: 'glazing', mat: 'paint#dfe3d2', at: 16, cols: 2, rows: 2, reeded: [0.9, 1.9] }),
      A.wall('s', { kind: 'surround', style: 'stone', to: 'windows', at: 20.5 }, { kind: 'glazing', mat: 'paint#1c1f22', at: 20.5, cols: 3, rows: 2 }),
      A.wall('n', { kind: 'grille', mat: 'brass', style: 'deco', s: [6.1, 7.2], y: [0.9, 2.1] }, { kind: 'grille', mat: 'brass', style: 'lattice', s: [2.7, 3.8], y: [0.9, 2.1] }, { kind: 'grille', mat: 'paint#202225', s: [9.7, 10.8], y: [0.9, 2.1] }),
      A.add({ kind: 'corners', mat: 'brass', at: [[34.25, -4.25]] }),
      // lamps on walls
      (['bulkhead', 'batten', 'washer', 'picture', 'globe', 'updown', 'strip'] as const).map((type, i) => A.wall('s', { kind: 'wallLight', type, at: [24 + i * 1.7], h: 2.3, ...(type === 'batten' || type === 'strip' ? { w: 1 } : {}) })),
      // services
      run('duct', [[0.1, 3.3, -7.6], [9, 3.3, -7.6], [9, 3.3, -5.5], [15, 3.3, -5.5]], { r: 0.22, hang: 4, outlets: 3 }),
      run('ductRect', [[16, 3.5, -7.4], [24, 3.5, -7.4], [24, 3.5, -4]], { size: [0.6, 0.34], hang: 4, outlets: 3 }),
      run('pipe', [[0.1, 3.3, -2], [12, 3.3, -2], [12, 3.3, -0.4], [12, 0.6, -0.4]], { n: 3, r: 0.05, mats: ['paint#3f6b7a', 'paint#a63a2a', 'paint#c8a02c'], hang: 4, valves: [6], band: '#ffffff' }),
      run('tray', [[14, 3.4, -2], [24, 3.4, -2], [24, 3.4, -3.6], [30, 3.4, -3.6]], { hang: 4 }),
      run('conduit', [[25.2, 0.4, -8.97], [25.2, 3.4, -8.97], [28, 3.4, -8.97]], { n: 3 }),
      run('festoon', [[26, 3.6, -1], [31, 3.6, -5], [35.8, 3.6, -1]], { bulbs: 0.5 }),
      track,
      // floors
      A.add({ kind: 'floor', finish: 'herringbone', rects: [[1, -6, 5, -2]], edge: 'brass', edgeW: 0.03 }, { kind: 'floor', finish: 'checker', rects: [[6, -6, 10, -2]] }),
      A.add({ kind: 'inlay', pattern: 'medallion', mat: 'brass', mat2: 'marble#3c5a4c', mat3: 'marble#d9cdb4', at: [13, -4], size: 1.8 }, { kind: 'inlay', pattern: 'compass', mat: 'brass', mat2: 'stone#c9b48a', mat3: 'stone#3a4a5c', at: [17.5, -4], size: 1.8, w: 0.016 }),
      A.add({ kind: 'inlay', pattern: 'rings', mat: 'brass', at: [22, -4], size: 1.8, n: 6 }, { kind: 'floorItem', type: 'channel', at: [[26, -4, 0.2, 5]] }, { kind: 'floorItem', type: 'drain', at: [[27.2, -4, 0.3, 0.3]] }, { kind: 'floorItem', type: 'box', at: [[28.2, -4, 0.3, 0.3]] }, { kind: 'floorItem', type: 'mat', at: [[29.8, -4, 1.8, 1.1]] }, { kind: 'floorItem', type: 'threshold', at: [[1.5, -8.9, 1.4, 0.16]] }),
      A.add({ kind: 'columns', style: 'slats', mat: 'oak', at: [[31.5, -4.5]], base: 'brass', capital: 'brass' }, { kind: 'columns', style: 'jacket', mat: 'metal', at: [[34, -4.5]] }),
      // paint
      A.paint('n', [27, 0.3], heightScale({ from: 0, to: 3, color: '#1b4f4a' })),
      A.paint('n', [29.6, 1.1], [lettering('B2', 1.5, '#c9502e', { style: 'stencil', weight: 0.24 })], { wear: 0.4 }),
      A.paint('n', [32.4, 1.1], [lettering('74', 1.5, '#5b2e1c', { style: 'triple', weight: 0.3 })]),
      A.paint('floor', [33, -1.2], [{ t: 'arrow', x: 0, y: 0, len: 1.6, w: 0.2, color: '#e8c33a' }, { t: 'hazard', x: 0, y: -0.7, w: 2.4, h: 0.2, color: '#20201f' }], { wear: 0.4 }),
    ),
    lights: spotLights(track, { profile: 'scallop' }),
  }, [], [box([31.5, 2, -4.5], [0.5, 4, 0.5], 'wall'), box([34, 2, -4.5], [0.5, 4, 0.5], 'wall')]);
}

export const GALLERY: LevelDef[] = [walls(), ceilings(), mixed()];
