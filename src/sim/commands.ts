import { Terrain } from './terrain';
import { BuildingType } from '../data/buildingData';
import { RoadKind } from './world';
import { RotationSlot } from '../data/cropsData';
import { BackyardExtension } from '../data/economyData';
import { Good } from '../data/goodsData';
import { TrapKind, WallKind } from '../data/castleData';
import { UnitType } from '../data/unitData';
import { EngineType } from '../data/siegeData';
import { Stance } from './entities';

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
  | { type: 'placeField'; x: number; y: number; w: number; h: number }
  | { type: 'removeField'; fieldId: number }
  | { type: 'setFieldRotation'; fieldId: number; rotation: [RotationSlot, RotationSlot, RotationSlot] }
  | { type: 'setPlotExtension'; plotId: number; extension: BackyardExtension }
  | { type: 'setHarvestCrunch'; on: boolean }
  | { type: 'setRations'; level: number }
  | { type: 'setTaxLevel'; level: number }
  | { type: 'setTitheLevel'; level: number }
  | { type: 'establishRoute'; good: Good }
  | { type: 'setTradeRule'; good: Good; mode: 'off' | 'import' | 'export'; min: number; max: number }
  | { type: 'upgradePlot'; plotId: number }
  | { type: 'unlockDev'; nodeId: string }
  | { type: 'buildWalls'; kind: WallKind; tiles: Array<{ x: number; y: number }> }
  | { type: 'demolishWalls'; tiles: Array<{ x: number; y: number }> }
  | { type: 'crenellate'; tiles: Array<{ x: number; y: number }> }
  | { type: 'designateMoat'; tiles: Array<{ x: number; y: number }> }
  | { type: 'placeTrap'; kind: TrapKind; tiles: Array<{ x: number; y: number }> }
  | { type: 'toggleGateLock'; buildingId: number }
  | { type: 'recruit'; unit: UnitType }
  | { type: 'musterMilitia'; count: number }
  | { type: 'disbandMilitia' }
  | { type: 'orderMove'; unitIds: number[]; x: number; y: number; attackMove: boolean }
  | { type: 'orderAttack'; unitIds: number[]; targetId: number }
  | { type: 'orderAttackBuilding'; unitIds: number[]; buildingId: number }
  | { type: 'orderPatrol'; unitIds: number[]; x: number; y: number }
  | { type: 'orderStop'; unitIds: number[] }
  | { type: 'setStance'; unitIds: number[]; stance: Stance }
  | { type: 'setControlGroup'; unitIds: number[]; group: number }
  | { type: 'buildEngine'; engine: EngineType }
  | { type: 'orderEngineMove'; engineIds: number[]; x: number; y: number }
  | { type: 'orderEngineAttackWall'; engineIds: number[]; x: number; y: number }
  | { type: 'orderEngineAttackBuilding'; engineIds: number[]; buildingId: number }
  | { type: 'orderEngineAssault'; engineIds: number[]; x: number; y: number }
  | { type: 'loadCarcass'; engineIds: number[] }
  | { type: 'placeLadder'; unitIds: number[] }
  | { type: 'digTunnel'; unitIds: number[]; x: number; y: number }
  | { type: 'captureGate'; unitIds: number[]; buildingId: number }
  | { type: 'lightBraziers' }
  | { type: 'garrisonWall'; unitIds: number[]; x: number; y: number }
  | { type: 'debugAddGood'; good: Good; qty: number }
  | { type: 'debugPaintTerrain'; x: number; y: number; terrain: Terrain }
  | { type: 'debugAdjustFertility'; x: number; y: number; crop: 'grain' | 'vegetable' | 'flax'; delta: number };

export interface StampedCommand {
  tick: number;
  command: Command;
}
