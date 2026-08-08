import { Good, StockTable } from '../data/goodsData';
import { BuildingType } from '../data/buildingData';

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
      /** Pickup source: production building buffer or storage. */
      fromId: number;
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
  | { kind: 'extract'; buildingId: number; stage: 'toBuilding' | 'working'; workTicks: number };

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
  /** Production or storage building this family staffs, or null for general labour. */
  workplaceId: number | null;
}

export interface Building {
  id: number;
  type: BuildingType;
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
  /** Family staffing a production building. */
  workerHouseholdId: number | null;
  /** Production progress in ticks toward the next cycle. */
  cycleTicks: number;
  /** Owning plot for houses. */
  plotId: number | null;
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
