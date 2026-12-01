import type { EvoData, FatalData, Formation, LtmData, Player } from '../data/types';
import type { BestTags } from '../engine/bestFile';
import type { RaisedPlantilla } from '../engine/bestPersonalFloor';
import type { SlotSquads } from '../engine/fatalSquads';

/** Messages exchanged between the Best tab and the Web Worker that compares its squads with the user's personal ones. */
export interface FloorRequest {
  type: 'floor';
  players: readonly Player[];
  formations: readonly Formation[];
  evos: EvoData;
  ltm: LtmData;
  fatal: FatalData;
  squads: SlotSquads;
  tags: BestTags;
  personal: SlotSquads;
}

export type FloorMessage =
  | { type: 'result'; raised: RaisedPlantilla[] }
  | { type: 'error'; message: string };
