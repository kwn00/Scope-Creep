import type { ElementDef, LevelDef } from '../../types';
import { PlateElement } from './plate';
import { DoorElement } from './door';
import { BeamElement } from './beam';
import { ExitElement } from './exit';
import { FieldElement } from './field';
import { IllusionElement } from './illusion';
import { HintElement, LightElement } from './misc';
import { SignElement } from './sign';
import { DecorElement } from './decor';
import type { ElementCtx, GameElement } from './types';

export { SignalBus, Phase } from './types';
export type { ElementCtx, GameElement, DoorState } from './types';
export { PlateElement, DoorElement, BeamElement, ExitElement, FieldElement, IllusionElement };

export function createElement(ctx: ElementCtx, def: ElementDef, level: LevelDef): GameElement {
  switch (def.type) {
    case 'plate': return new PlateElement(ctx, def, { x: level.spawn.pos[0], z: level.spawn.pos[2] }, level.solids);
    case 'door': return new DoorElement(ctx, def);
    case 'beam': return new BeamElement(ctx, def);
    case 'exit': return new ExitElement(ctx, def, level);
    case 'field': return new FieldElement(ctx, def);
    case 'sign': return new SignElement(ctx, def, level);
    case 'hint': return new HintElement(ctx, def);
    case 'light': return new LightElement(ctx, def);
    case 'illusion': return new IllusionElement(ctx, def);
    case 'decor': return new DecorElement(ctx, def);
  }
}
