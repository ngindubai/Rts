import { Terrain } from './terrain';

/**
 * All player input reaches the sim as commands stamped with the tick
 * they execute on. Replays are just the seed plus this command log.
 */
export type Command =
  | { type: 'debugPaintTerrain'; x: number; y: number; terrain: Terrain }
  | { type: 'debugAdjustFertility'; x: number; y: number; crop: 'grain' | 'vegetable' | 'flax'; delta: number };

export interface StampedCommand {
  tick: number;
  command: Command;
}
