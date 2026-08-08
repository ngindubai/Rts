import { Rng } from './rng';
import { RoadKind, World } from './world';
import { generateMap } from './mapgen/generate';
import { calendarAt, CalendarState, Season } from './calendar';
import { Command, StampedCommand } from './commands';
import { StateHasher } from './hash';
import { Deposit, Terrain } from './terrain';
import { Building, Household, Person, Plot, stockAdd, stockGet } from './entities';
import { BUILDING_DATA, BuildingType, SiteRequirement } from '../data/buildingData';
import { Good, GOOD_LIST, StockTable } from '../data/goodsData';
import {
  COBBLE_STONE_COST,
  HOUSEHOLD_MAX_SIZE,
  HOUSEHOLD_MIN_SIZE,
  IMMIGRATION_INTERVAL_SECONDS,
  JOB_SCAN_INTERVAL,
  PLOT_MAX_AREA,
  PLOT_MIN_H,
  PLOT_MIN_W,
  START_GOODS,
  START_HOUSEHOLDS,
  WOODCUTTER_RANGE,
} from '../data/economyData';
import { TICKS_PER_SECOND } from '../data/config';
import { updatePeople } from './systems/people';
import { assignJobs, ensureProductionWorkers } from './systems/jobs';

export interface SimConfig {
  seed: number | string;
  templateId: string;
  mapSize: number;
  startSeason?: Season;
}

/**
 * The deterministic fixed-timestep simulation. Pure logic: no Pixi, no
 * DOM, no wall-clock time. Everything observable derives from the seed,
 * the config and the ordered command log. Step order is fixed and part
 * of the determinism contract: commands, immigration, worker upkeep,
 * job assignment, people.
 */
export class Simulation {
  readonly config: SimConfig;
  readonly world: World;
  readonly startX: number;
  readonly startY: number;
  readonly rng: Rng;

  tick = 0;

  people = new Map<number, Person>();
  households = new Map<number, Household>();
  buildings = new Map<number, Building>();
  plots = new Map<number, Plot>();

  private nextPersonId = 1;
  private nextHouseholdId = 1;
  private nextBuildingId = 1;
  private nextPlotId = 1;
  private immigrationTicks = IMMIGRATION_INTERVAL_SECONDS * TICKS_PER_SECOND;

  private pending: StampedCommand[] = [];
  private log: StampedCommand[] = [];

  constructor(config: SimConfig) {
    this.config = config;
    const gen = generateMap(config.seed, config.templateId, config.mapSize);
    this.world = gen.world;
    this.startX = gen.startX;
    this.startY = gen.startY;
    this.rng = new Rng(config.seed).child('sim-tick');
    this.spawnInitialSettlement();
  }

  get calendar(): CalendarState {
    return calendarAt(this.tick, this.config.startSeason ?? Season.Spring);
  }

  get commandLog(): readonly StampedCommand[] {
    return this.log;
  }

  /** Queue a command for the next tick (or a specific future tick). */
  issue(command: Command, atTick?: number): void {
    const tick = Math.max(this.tick + 1, atTick ?? this.tick + 1);
    const stamped = { tick, command };
    this.pending.push(stamped);
    this.pending.sort((a, b) => a.tick - b.tick);
    this.log.push(stamped);
  }

  step(): void {
    this.tick++;
    while (this.pending.length > 0 && this.pending[0].tick <= this.tick) {
      this.execute(this.pending.shift()!.command);
    }
    this.updateImmigration();
    ensureProductionWorkers(this);
    if (this.tick % JOB_SCAN_INTERVAL === 0) assignJobs(this);
    updatePeople(this);
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }

  // ------------------------------------------------------------------
  // Initial settlement

  private spawnInitialSettlement(): void {
    const rng = this.rng.child('settlement');
    const site = this.findFootprint(this.startX, this.startY, 3, 3);
    const stockpile = this.createBuilding(BuildingType.Stockpile, site.x, site.y, true);
    for (const g of GOOD_LIST) {
      const qty = stockGet(START_GOODS, g);
      if (qty > 0) stockAdd(stockpile.stock, g, qty);
    }
    for (let i = 0; i < START_HOUSEHOLDS; i++) {
      const size = rng.range(HOUSEHOLD_MIN_SIZE + 1, HOUSEHOLD_MAX_SIZE - 1);
      this.spawnHousehold(size, site.x + 1, site.y + 3 + i);
    }
  }

  /** Nearest x by y footprint of fully buildable tiles, spiralling out. */
  private findFootprint(cx: number, cy: number, w: number, h: number): { x: number; y: number } {
    for (let r = 0; r < Math.max(this.world.width, this.world.height); r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (this.footprintBuildable(x, y, w, h)) return { x, y };
        }
      }
    }
    return { x: cx, y: cy };
  }

  private footprintBuildable(x: number, y: number, w: number, h: number): boolean {
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        if (!this.world.inBounds(tx, ty) || !this.world.isBuildable(tx, ty)) return false;
      }
    }
    return true;
  }

  private spawnHousehold(size: number, nearX: number, nearY: number): Household {
    const household: Household = { id: this.nextHouseholdId++, memberIds: [], plotId: null, workplaceId: null };
    this.households.set(household.id, household);
    for (let m = 0; m < size; m++) {
      const spot = this.findWalkableNear(nearX + m, nearY);
      const person: Person = {
        id: this.nextPersonId++,
        householdId: household.id,
        x: spot.x,
        y: spot.y,
        px: spot.x,
        py: spot.y,
        task: { kind: 'idle', wanderTicks: 20 + this.rng.int(100) },
        path: null,
        pathIdx: 0,
        carrying: null,
        carryQty: 0,
        lastTileIdx: this.world.idx(spot.x, spot.y),
      };
      this.people.set(person.id, person);
      household.memberIds.push(person.id);
    }
    return household;
  }

  findWalkableNear(cx: number, cy: number): { x: number; y: number } {
    for (let r = 0; r < Math.max(this.world.width, this.world.height); r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (this.world.inBounds(x, y) && this.world.isWalkable(x, y)) return { x, y };
        }
      }
    }
    return { x: cx, y: cy };
  }

  // ------------------------------------------------------------------
  // Queries shared by command execution and the UI

  canPlaceBuilding(type: BuildingType, x: number, y: number): boolean {
    const def = BUILDING_DATA[type];
    if (def.requires === 'marsh') {
      for (let ty = y; ty < y + def.h; ty++) {
        for (let tx = x; tx < x + def.w; tx++) {
          if (!this.world.inBounds(tx, ty)) return false;
          const i = this.world.idx(tx, ty);
          if (
            this.world.terrain[i] !== Terrain.Marsh ||
            this.world.occupancy[i] !== 0 ||
            this.world.roads[i] !== RoadKind.None
          ) {
            return false;
          }
        }
      }
      return true;
    }
    if (!this.footprintBuildable(x, y, def.w, def.h)) return false;
    switch (def.requires) {
      case 'trees':
        return this.findTreeNear(x + def.w / 2, y + def.h / 2) !== -1;
      case 'stone':
        return this.adjacentDeposit(x, y, def.w, def.h, Deposit.Stone) !== -1;
      case 'iron':
        return this.adjacentDeposit(x, y, def.w, def.h, Deposit.Iron) !== -1;
      case 'gold':
        return this.adjacentDeposit(x, y, def.w, def.h, Deposit.Gold) !== -1;
      default:
        return true;
    }
  }

  canPlacePlot(x: number, y: number, w: number, h: number): boolean {
    if (w < PLOT_MIN_W || h < PLOT_MIN_H) {
      // Allow the rectangle in either orientation.
      if (h < PLOT_MIN_W || w < PLOT_MIN_H) return false;
    }
    if (w * h > PLOT_MAX_AREA) return false;
    if (!this.footprintBuildable(x, y, w, h)) return false;
    // At least one edge tile must touch a road.
    for (let ty = y - 1; ty <= y + h; ty++) {
      for (let tx = x - 1; tx <= x + w; tx++) {
        const onEdge = tx === x - 1 || tx === x + w || ty === y - 1 || ty === y + h;
        if (!onEdge || !this.world.inBounds(tx, ty)) continue;
        if (this.world.roads[this.world.idx(tx, ty)] !== RoadKind.None) return true;
      }
    }
    return false;
  }

  canPaintRoad(x: number, y: number): boolean {
    if (!this.world.inBounds(x, y)) return false;
    const i = this.world.idx(x, y);
    const terr = this.world.terrain[i] as Terrain;
    const groundOk = terr === Terrain.Grass || terr === Terrain.Meadow || terr === Terrain.DryEarth;
    return groundOk && this.world.occupancy[i] === 0 && this.world.deposit[i] === Deposit.None;
  }

  /** Nearest tree-bearing forest tile within woodcutter range, else -1. */
  findTreeNear(cx: number, cy: number): number {
    const { width: w } = this.world;
    let best = -1;
    let bestDist = Infinity;
    const r = WOODCUTTER_RANGE;
    for (let ty = Math.max(0, Math.floor(cy - r)); ty <= Math.min(this.world.height - 1, Math.ceil(cy + r)); ty++) {
      for (let tx = Math.max(0, Math.floor(cx - r)); tx <= Math.min(this.world.width - 1, Math.ceil(cx + r)); tx++) {
        const i = ty * w + tx;
        if (this.world.terrain[i] !== Terrain.Forest || this.world.trees[i] === 0) continue;
        const d = (tx - cx) * (tx - cx) + (ty - cy) * (ty - cy);
        if (d < bestDist && d <= r * r) {
          bestDist = d;
          best = i;
        }
      }
    }
    return best;
  }

  /** A deposit tile of the given kind with stock left, ringing the footprint. */
  adjacentDeposit(x: number, y: number, w: number, h: number, kind: Deposit): number {
    for (let ty = y - 1; ty <= y + h; ty++) {
      for (let tx = x - 1; tx <= x + w; tx++) {
        const onEdge = tx === x - 1 || tx === x + w || ty === y - 1 || ty === y + h;
        if (!onEdge || !this.world.inBounds(tx, ty)) continue;
        const i = this.world.idx(tx, ty);
        if ((this.world.deposit[i] as Deposit) === kind && this.world.depositAmount[i] > 0) return i;
      }
    }
    return -1;
  }

  /** A marsh tile ringing the footprint (pitch rigs sit on marsh already). */
  adjacentMarsh(x: number, y: number, w: number, h: number): number {
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        if (this.world.terrainAt(tx, ty) === Terrain.Marsh) return this.world.idx(tx, ty);
      }
    }
    return -1;
  }

  /** Built storage buildings that accept a good, insertion order. */
  storagesAccepting(good: Good): Building[] {
    const result: Building[] = [];
    for (const b of this.buildings.values()) {
      if (b.built && this.storageAccepts(b.type, good)) result.push(b);
    }
    return result;
  }

  storageAccepts(type: BuildingType, _good: Good): boolean {
    // Granaries hold food, which arrives in M2; stockpiles hold all raw goods.
    return type === BuildingType.Stockpile;
  }

  /** Total of a good across built storage buildings, for the top bar. */
  totalStock(good: Good): number {
    let sum = 0;
    for (const b of this.buildings.values()) {
      if (b.built && BUILDING_DATA[b.type].kind === 'storage') sum += stockGet(b.stock, good);
    }
    return sum;
  }

  buildingAt(x: number, y: number): Building | null {
    if (!this.world.inBounds(x, y)) return null;
    const occ = this.world.occupancy[this.world.idx(x, y)];
    return occ === 0 ? null : (this.buildings.get(occ - 1) ?? null);
  }

  // ------------------------------------------------------------------
  // Command execution

  private execute(command: Command): void {
    switch (command.type) {
      case 'placeBuilding': {
        if (!this.canPlaceBuilding(command.building, command.x, command.y)) return;
        this.createBuilding(command.building, command.x, command.y, false);
        break;
      }
      case 'placePlot': {
        if (!this.canPlacePlot(command.x, command.y, command.w, command.h)) return;
        this.createPlot(command.x, command.y, command.w, command.h);
        break;
      }
      case 'paintRoad': {
        for (const t of command.tiles) {
          if (!this.canPaintRoad(t.x, t.y)) continue;
          const i = this.world.idx(t.x, t.y);
          const current = this.world.roads[i] as RoadKind;
          if (command.kind === RoadKind.Dirt) {
            if (current === RoadKind.None) {
              this.world.roads[i] = RoadKind.Dirt;
              this.world.markChanged(i);
            }
          } else if (command.kind === RoadKind.Cobbled && current !== RoadKind.Cobbled) {
            // Cobbling pays stone from storage directly; the haul trip
            // is abstracted until the construction UX pass in M5.
            if (this.takeFromStorage(Good.Stone, COBBLE_STONE_COST)) {
              this.world.roads[i] = RoadKind.Cobbled;
              this.world.markChanged(i);
            }
          }
        }
        break;
      }
      case 'demolish': {
        const b = this.buildings.get(command.buildingId);
        if (b) this.removeBuilding(b);
        break;
      }
      case 'assignWorker': {
        const b = this.buildings.get(command.buildingId);
        if (!b || !b.built || BUILDING_DATA[b.type].kind !== 'production' || b.workerHouseholdId !== null) return;
        for (const h of this.households.values()) {
          if (h.workplaceId === null) {
            h.workplaceId = b.id;
            b.workerHouseholdId = h.id;
            return;
          }
        }
        break;
      }
      case 'unassignWorker': {
        const b = this.buildings.get(command.buildingId);
        if (!b || b.workerHouseholdId === null) return;
        const h = this.households.get(b.workerHouseholdId);
        if (h) {
          h.workplaceId = null;
          const worker = this.people.get(h.memberIds[0]);
          if (worker && (worker.task.kind === 'lumber' || worker.task.kind === 'extract')) {
            this.resetToIdle(worker);
          }
        }
        b.workerHouseholdId = null;
        break;
      }
      case 'debugPaintTerrain': {
        if (!this.world.inBounds(command.x, command.y)) return;
        const i = this.world.idx(command.x, command.y);
        this.world.terrain[i] = command.terrain;
        if (command.terrain !== Terrain.Forest) this.world.trees[i] = 0;
        this.world.markChanged(i);
        break;
      }
      case 'debugAdjustFertility': {
        if (!this.world.inBounds(command.x, command.y)) return;
        const i = this.world.idx(command.x, command.y);
        const layer =
          command.crop === 'grain'
            ? this.world.fertilityGrain
            : command.crop === 'vegetable'
              ? this.world.fertilityVegetable
              : this.world.fertilityFlax;
        layer[i] = Math.max(0, Math.min(1, layer[i] + command.delta));
        break;
      }
    }
  }

  private takeFromStorage(good: Good, qty: number): boolean {
    let available = 0;
    for (const b of this.storagesAccepting(good)) {
      available += stockGet(b.stock, good) - stockGet(b.reservedStock, good);
    }
    if (available < qty) return false;
    let remaining = qty;
    for (const b of this.storagesAccepting(good)) {
      const take = Math.min(remaining, stockGet(b.stock, good) - stockGet(b.reservedStock, good));
      if (take > 0) {
        stockAdd(b.stock, good, -take);
        remaining -= take;
      }
      if (remaining === 0) break;
    }
    return true;
  }

  createBuilding(type: BuildingType, x: number, y: number, prebuilt: boolean): Building {
    const def = BUILDING_DATA[type];
    const b: Building = {
      id: this.nextBuildingId++,
      type,
      x,
      y,
      w: def.w,
      h: def.h,
      built: prebuilt,
      delivered: {},
      inbound: {},
      buildTicksLeft: prebuilt ? 0 : def.buildSeconds * TICKS_PER_SECOND,
      builderId: null,
      stock: {},
      reservedOut: 0,
      reservedStock: {},
      workerHouseholdId: null,
      cycleTicks: 0,
      plotId: null,
    };
    this.buildings.set(b.id, b);
    for (let ty = y; ty < y + def.h; ty++) {
      for (let tx = x; tx < x + def.w; tx++) {
        const i = this.world.idx(tx, ty);
        this.world.occupancy[i] = b.id + 1;
        this.world.markChanged(i);
      }
    }
    return b;
  }

  private createPlot(x: number, y: number, w: number, h: number): void {
    // The house sits in the road-nearest corner of the plot; the rest
    // is yard (backyard extensions arrive in M2/M3).
    const house = this.createBuilding(BuildingType.House, x, y, false);
    const plot: Plot = {
      id: this.nextPlotId++,
      x,
      y,
      w,
      h,
      level: 1,
      houseId: house.id,
      householdId: null,
    };
    house.plotId = plot.id;
    this.plots.set(plot.id, plot);
    // Yard tiles are reserved (not buildable) but stay walkable: only
    // the house footprint occupies.
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        this.world.plotReserved[this.world.idx(tx, ty)] = plot.id + 1;
        this.world.markChanged(this.world.idx(tx, ty));
      }
    }
    for (const hh of this.households.values()) {
      if (hh.plotId === null && !this.householdClaimsPlot(hh.id)) {
        plot.householdId = hh.id;
        break;
      }
    }
  }

  householdClaimsPlot(householdId: number): boolean {
    for (const p of this.plots.values()) {
      if (p.householdId === householdId) return true;
    }
    return false;
  }

  finishConstruction(b: Building): void {
    b.built = true;
    b.builderId = null;
    if (b.type === BuildingType.House && b.plotId !== null) {
      const plot = this.plots.get(b.plotId);
      if (plot) {
        if (plot.householdId === null) {
          for (const hh of this.households.values()) {
            if (hh.plotId === null && !this.householdClaimsPlot(hh.id)) {
              plot.householdId = hh.id;
              break;
            }
          }
        }
        if (plot.householdId !== null) {
          const hh = this.households.get(plot.householdId);
          if (hh) hh.plotId = plot.id;
        }
      }
    }
  }

  removeBuilding(b: Building): void {
    for (let ty = b.y; ty < b.y + b.h; ty++) {
      for (let tx = b.x; tx < b.x + b.w; tx++) {
        const i = this.world.idx(tx, ty);
        if (this.world.occupancy[i] === b.id + 1) {
          this.world.occupancy[i] = 0;
          this.world.markChanged(i);
        }
      }
    }
    if (b.workerHouseholdId !== null) {
      const h = this.households.get(b.workerHouseholdId);
      if (h) h.workplaceId = null;
    }
    if (b.plotId !== null) {
      const plot = this.plots.get(b.plotId);
      if (plot) {
        if (plot.householdId !== null) {
          const hh = this.households.get(plot.householdId);
          if (hh && hh.plotId === plot.id) hh.plotId = null;
        }
        for (let ty = plot.y; ty < plot.y + plot.h; ty++) {
          for (let tx = plot.x; tx < plot.x + plot.w; tx++) {
            const i = this.world.idx(tx, ty);
            if (this.world.plotReserved[i] === plot.id + 1) {
              this.world.plotReserved[i] = 0;
              this.world.markChanged(i);
            }
          }
        }
        this.plots.delete(plot.id);
      }
    }
    // Anyone working this building resets next people update.
    this.buildings.delete(b.id);
  }

  resetToIdle(person: Person): void {
    person.task = { kind: 'idle', wanderTicks: 20 + this.rng.int(100) };
    person.path = null;
    person.pathIdx = 0;
  }

  /** Idle anchor: home plot, else the first storage building, else start. */
  anchorFor(person: Person): { x: number; y: number } {
    const household = this.households.get(person.householdId);
    if (household && household.plotId !== null) {
      const plot = this.plots.get(household.plotId);
      if (plot) return { x: plot.x + (plot.w >> 1), y: plot.y + plot.h };
    }
    for (const b of this.buildings.values()) {
      if (b.built && BUILDING_DATA[b.type].kind === 'storage') return { x: b.x + b.w, y: b.y + b.h };
    }
    return { x: this.startX, y: this.startY };
  }

  private updateImmigration(): void {
    this.immigrationTicks--;
    if (this.immigrationTicks > 0) return;
    this.immigrationTicks = IMMIGRATION_INTERVAL_SECONDS * TICKS_PER_SECOND;
    let openPlot: Plot | null = null;
    for (const p of this.plots.values()) {
      if (p.householdId === null) {
        openPlot = p;
        break;
      }
    }
    if (!openPlot) return;
    // Newcomers appear at the map edge nearest the start and settle in.
    const edgeX = this.startX < this.world.width / 2 ? 1 : this.world.width - 2;
    const spawn = this.findWalkableNear(edgeX, 1);
    const size = this.rng.range(HOUSEHOLD_MIN_SIZE, HOUSEHOLD_MAX_SIZE);
    const household = this.spawnHousehold(size, spawn.x, spawn.y);
    openPlot.householdId = household.id;
    const house = this.buildings.get(openPlot.houseId);
    if (house && house.built) household.plotId = openPlot.id;
  }

  // ------------------------------------------------------------------
  // Hashing

  stateHash(): number {
    const h = new StateHasher();
    h.u32(this.tick);
    h.u32(this.rng.state);
    h.u32(this.nextPersonId).u32(this.nextHouseholdId).u32(this.nextBuildingId).u32(this.nextPlotId);
    h.u32(this.immigrationTicks);
    this.world.hashInto(h);
    for (const p of this.people.values()) {
      h.u32(p.id).u32(p.householdId).f32(p.x).f32(p.y);
      h.u8(taskKindId(p.task)).u8(taskStageId(p.task));
      h.u8(p.carrying === null ? 255 : p.carrying).u8(p.carryQty);
    }
    for (const hh of this.households.values()) {
      h.u32(hh.id).u32(hh.plotId ?? 0).u32(hh.workplaceId ?? 0).u8(hh.memberIds.length);
    }
    for (const b of this.buildings.values()) {
      h.u32(b.id).u8(b.type).u32(b.x).u32(b.y).u8(b.built ? 1 : 0);
      h.u32(b.buildTicksLeft).u32(b.builderId ?? 0).u32(b.workerHouseholdId ?? 0).u8(b.reservedOut);
      hashStock(h, b.stock);
      hashStock(h, b.delivered);
      hashStock(h, b.inbound);
      hashStock(h, b.reservedStock);
    }
    for (const p of this.plots.values()) {
      h.u32(p.id).u32(p.x).u32(p.y).u8(p.w).u8(p.h).u8(p.level).u32(p.houseId).u32(p.householdId ?? 0);
    }
    return h.value;
  }
}

function hashStock(h: StateHasher, t: StockTable): void {
  for (const g of GOOD_LIST) h.u32(stockGet(t, g));
}

function taskKindId(task: Person['task']): number {
  switch (task.kind) {
    case 'idle':
      return 0;
    case 'wander':
      return 1;
    case 'haul':
      return 2;
    case 'build':
      return 3;
    case 'lumber':
      return 4;
    case 'extract':
      return 5;
  }
}

function taskStageId(task: Person['task']): number {
  switch (task.kind) {
    case 'haul':
      return task.stage === 'toPickup' ? 0 : 1;
    case 'build':
      return task.stage === 'toSite' ? 0 : 1;
    case 'lumber':
      return task.stage === 'toTree' ? 0 : task.stage === 'chopping' ? 1 : 2;
    case 'extract':
      return task.stage === 'toBuilding' ? 0 : 1;
    default:
      return 0;
  }
}

export type { SiteRequirement };
