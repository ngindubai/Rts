import { Good, StockTable } from '../data/goodsData';
import { BuildingType } from '../data/buildingData';
import { RotationSlot } from '../data/cropsData';
import { BackyardExtension } from '../data/economyData';
import { DamageType, UnitType } from '../data/unitData';
import { EngineType } from '../data/siegeData';

export interface PathNode {
  x: number;
  y: number;
}

/** What a person is currently doing. Stages are per-kind. */
export type Task =
  | { kind: 'idle'; wanderTicks: number }
  | { kind: 'wander' }
  | {
      kind: 'haul';
      /** Pickup source: building id, or a field id when fromField is set. */
      fromId: number;
      fromField?: boolean;
      /** Delivery target: storage building or construction site. */
      toId: number;
      good: Good;
      stage: 'toPickup' | 'toDeliver';
    }
  | { kind: 'build'; siteId: number; stage: 'toSite' | 'building' }
  | {
      kind: 'lumber';
      campId: number;
      stage: 'toTree' | 'chopping' | 'returning';
      treeIdx: number;
      workTicks: number;
    }
  | { kind: 'extract'; buildingId: number; stage: 'toBuilding' | 'working'; workTicks: number }
  | {
      kind: 'gather';
      hutId: number;
      stage: 'toSpot' | 'gathering' | 'returning';
      spotIdx: number;
      workTicks: number;
    }
  | { kind: 'process'; buildingId: number; stage: 'toBuilding' | 'working'; workTicks: number; recipeIdx: number }
  | { kind: 'farm'; fieldId: number; stage: 'toField' | 'working' }
  | { kind: 'dig'; tileIdx: number; stage: 'toTile' | 'digging'; workTicks: number };

export interface Person {
  id: number;
  householdId: number;
  x: number;
  y: number;
  /** Previous-tick position, for render interpolation only. */
  px: number;
  py: number;
  task: Task;
  path: PathNode[] | null;
  pathIdx: number;
  carrying: Good | null;
  carryQty: number;
  /** Last tile index the person stood on, for traffic wear. */
  lastTileIdx: number;
}

export interface Household {
  id: number;
  memberIds: number[];
  /** Home plot id, or null while homeless. */
  plotId: number | null;
  /** Building this family staffs, or null for general labour. */
  workplaceId: number | null;
  /** Needs state, advanced by the households system. */
  foodDebt: number;
  fuel: number;
  fuelDebt: number;
  coldDays: number;
  clothesWear: number;
  shoesWear: number;
  /** Sampled status used by approval and the UI. */
  variety: number;
  hasMarket: boolean;
  hasWater: boolean;
  hasAle: boolean;
  /** 0 none, 1 chapel, 2 church. */
  faithLevel: number;
  hasClothes: boolean;
  hasShoes: boolean;
  approval: number;
}

export interface Building {
  id: number;
  type: BuildingType;
  /** Owning lord: 0 is the player, 1+ are AI lords. */
  faction: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Construction: goods delivered so far and work remaining. */
  built: boolean;
  delivered: StockTable;
  /** Reserved by haulers already on their way with materials. */
  inbound: StockTable;
  buildTicksLeft: number;
  /** True once a builder is working the site. */
  builderId: number | null;
  /** Storage stock, or a production building's output buffer. */
  stock: StockTable;
  /** Buffer units already claimed by an outbound hauler. */
  reservedOut: number;
  /** Storage units already promised to construction deliveries. */
  reservedStock: StockTable;
  /** Processing input larder and units already on their way to it. */
  inputStock: StockTable;
  inputInbound: StockTable;
  /** Family staffing a production building. */
  workerHouseholdId: number | null;
  /** Owning plot for houses. */
  plotId: number | null;
  /** Production cycles completed (deep mining spares alternate cycles). */
  cycleCount: number;
  /** Fractional service consumption (tavern ale, and similar). */
  serviceDebt: number;
  /** Gatehouses only: barred against everyone when locked. */
  locked: boolean;
  /** Faction a gatehouse now answers to, if it has been taken. */
  capturedBy?: number;
}

export interface Plot {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  level: number;
  houseId: number;
  householdId: number | null;
  extension: BackyardExtension | null;
  /** Ticks until the backyard next produces. */
  extensionTicks: number;
  /** Ticks of upgrade work remaining; 0 when not upgrading. */
  upgradeTicksLeft: number;
}

export type FieldPhase = 'fallow' | 'ploughing' | 'sowing' | 'growing' | 'ripe' | 'stubble';

export interface Field {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: [RotationSlot, RotationSlot, RotationSlot];
  slotIndex: number;
  phase: FieldPhase;
  /** Worker-ticks of progress in the current phase. */
  workDone: number;
  /** Harvested goods waiting for collection at the field edge. */
  stock: StockTable;
  reservedOut: number;
  /** Ox currently ploughing here, if any. */
  oxId: number | null;
}

export type OxState = 'stabled' | 'toField' | 'working' | 'returning';

export interface Ox {
  id: number;
  postId: number;
  x: number;
  y: number;
  px: number;
  py: number;
  state: OxState;
  fieldId: number | null;
  path: PathNode[] | null;
  pathIdx: number;
}

export type Stance = 'aggressive' | 'defensive' | 'standGround';

export type UnitOrder =
  | { kind: 'idle' }
  | { kind: 'move'; tx: number; ty: number; attackMove: boolean }
  | { kind: 'attack'; targetId: number }
  | { kind: 'attackBuilding'; buildingId: number }
  | { kind: 'attackEngine'; engineId: number }
  | { kind: 'patrol'; ax: number; ay: number; bx: number; by: number; towardB: boolean }
  | { kind: 'rout'; untilTick: number };

export interface Unit {
  id: number;
  type: UnitType;
  /** 0 is the player; 1+ are AI lords, 255 is neutral bandits. */
  faction: number;
  x: number;
  y: number;
  px: number;
  py: number;
  hp: number;
  courage: number;
  stance: Stance;
  order: UnitOrder;
  path: PathNode[] | null;
  pathIdx: number;
  /** Ticks until this unit may attack again. */
  cooldown: number;
  /** True for mustered villagers: weaker, and they go home after. */
  militia: boolean;
  /** Household to return to when the levy disbands. */
  militiaHouseholdId: number | null;
  /** Control group membership, 0 for none. */
  group: number;
  /** True while standing on a wall tile. */
  onWall: boolean;
  /** Distance covered while closing, for the knight's charge. */
  chargeDistance: number;
  /** Siege engine this engineer crews, or null. */
  crewingEngineId: number | null;
  /** Ticks of work in progress: laddering, tunnelling, capturing a gate. */
  siegeWorkTicks: number;
  /** Gatehouse this assassin is prising open, or null. */
  capturingBuildingId: number | null;
  /** Ticks before this unit may pour oil again. */
  oilCooldown: number;
}

export interface Projectile {
  id: number;
  faction: number;
  x: number;
  y: number;
  px: number;
  py: number;
  tx: number;
  ty: number;
  /** Progress 0 to 1 along the arc, for the render height. */
  t: number;
  speed: number;
  damage: number;
  damageType: DamageType;
  targetId: number;
  /** Ranged shots from a wall carry the height bonus. */
  fromWall: boolean;
}

export type EngineOrder =
  | { kind: 'idle' }
  | { kind: 'move'; tx: number; ty: number }
  | { kind: 'attackBuilding'; buildingId: number }
  | { kind: 'attackWall'; tileIdx: number }
  | { kind: 'assault'; tileIdx: number };

export interface SiegeEngine {
  id: number;
  type: EngineType;
  faction: number;
  x: number;
  y: number;
  px: number;
  py: number;
  hp: number;
  /** Engineer unit ids crewing it; it is inert while short-handed. */
  crewIds: number[];
  order: EngineOrder;
  path: PathNode[] | null;
  pathIdx: number;
  cooldown: number;
  /** A trebuchet planted where it stands can no longer be moved. */
  planted: boolean;
  /** Loaded with a carcass rather than a stone. */
  carcassLoaded: boolean;
}

/** A scaling ladder propped against a wall tile. */
export interface Ladder {
  id: number;
  faction: number;
  /** Ground tile the ladder foot stands on. */
  footIdx: number;
  /** Wall tile it reaches. */
  topIdx: number;
  hp: number;
}

/** A tunnel being dug beneath a wall tile. */
export interface Tunnel {
  id: number;
  faction: number;
  targetIdx: number;
  /** Ticks of digging still needed. */
  ticksLeft: number;
  diggerId: number;
}

/** A building alight, and how long it has left to burn. */
export interface Fire {
  buildingId: number;
  ticksLeft: number;
  /** Ticks of bucket work still needed to put it out. */
  fightTicks: number;
}

/** Burning pitch on a ground tile. */
export interface PitchFire {
  tileIdx: number;
  ticksLeft: number;
}

export type CaravanState = 'loading' | 'outbound' | 'away' | 'returning' | 'unloading';

export interface Caravan {
  id: number;
  x: number;
  y: number;
  px: number;
  py: number;
  path: PathNode[] | null;
  pathIdx: number;
  state: CaravanState;
  mode: 'import' | 'export';
  good: Good;
  qty: number;
  /** Coin committed (imports) or expected (exports). */
  value: number;
  awayTicks: number;
  postId: number;
  robbed: boolean;
}

export interface TradeRule {
  established: boolean;
  mode: 'off' | 'import' | 'export';
  /** Import up to this stock level. */
  min: number;
  /** Export stock above this level. */
  max: number;
}

export interface BanditCamp {
  id: number;
  x: number;
  y: number;
  raidTicks: number;
  alive: boolean;
}

export type BanditState = 'toTarget' | 'stealing' | 'fleeing' | 'roaming';

export interface Bandit {
  id: number;
  campId: number;
  x: number;
  y: number;
  px: number;
  py: number;
  path: PathNode[] | null;
  pathIdx: number;
  state: BanditState;
  targetBuildingId: number | null;
  targetCaravanId: number | null;
  carrying: number;
  workTicks: number;
}

export function stockGet(t: StockTable, g: Good): number {
  return t[g] ?? 0;
}

export function stockAdd(t: StockTable, g: Good, qty: number): void {
  t[g] = (t[g] ?? 0) + qty;
  if (t[g]! <= 0) delete t[g];
}

export function stockTotal(t: StockTable): number {
  let sum = 0;
  for (const k in t) sum += t[k as unknown as Good] ?? 0;
  return sum;
}
