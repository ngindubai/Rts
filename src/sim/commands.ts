import { Terrain } from './terrain';
import { BuildingType } from '../data/buildingData';
import { RoadKind } from './world';

/**
 * All player input reaches the sim as commands stamped with the tick
 * they execute on. Replays are just the seed plus this command log.
 * Invalid commands (blocked ground, missing entities) are ignored
 * deterministically at execution time.
 */
export type Command =
  | { type: 'placeBuilding'; building: BuildingType; x: number; y: number }
  | { type: 'placePlot'; x: number; y: number; w: number; h: number }
  | { type: 'paintRoad'; kind: RoadKind; tiles: Array<{ x: number; y: number }> }
  | { type: 'demolish'; buildingId: number }
  | { type: 'assignWorker'; buildingId: number }
  | { type: 'unassignWorker'; buildingId: number }
  | { type: 'debugPaintTerrain'; x: number; y: number; terrain: Terrain }
  | { type: 'debugAdjustFertility'; x: number; y: number; crop: 'grain' | 'vegetable' | 'flax'; delta: number };

export interface StampedCommand {
  tick: number;
  command: Command;
}
