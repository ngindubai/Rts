import type { Simulation } from '../simulation';
import { Building, Person } from '../entities';
import { findPath, adjacentTiles, isAdjacentTo } from '../path';
import { RoadKind } from '../world';
import { Terrain } from '../terrain';
import { TERRAIN_DATA } from '../../data/terrainData';
import { BUILDING_DATA, BuildingType } from '../../data/buildingData';
import { Good } from '../../data/goodsData';
import { Deposit } from '../terrain';
import { stockAdd, stockGet, stockTotal } from '../entities';
import {
  CHOP_SECONDS,
  CHOP_YIELD,
  OUTPUT_BUFFER_CAP,
  ROAD_SPEED,
  TRAFFIC_ROAD_THRESHOLD,
  WALK_SPEED,
  WANDER_MAX_SECONDS,
  WANDER_MIN_SECONDS,
} from '../../data/economyData';
import { TICKS_PER_SECOND, WINTER_MOVE_PENALTY } from '../../data/config';
import { Season } from '../calendar';

const REQUIRE_TO_DEPOSIT: Partial<Record<BuildingType, Deposit>> = {
  [BuildingType.Quarry]: Deposit.Stone,
  [BuildingType.IronMine]: Deposit.Iron,
  [BuildingType.GoldMine]: Deposit.Gold,
};

/** Advances every person one tick. Iteration order is id order. */
export function updatePeople(sim: Simulation): void {
  const winter = sim.calendar.season === Season.Winter;
  const seasonMult = winter ? 1 - WINTER_MOVE_PENALTY : 1;
  for (const person of sim.people.values()) {
    person.px = person.x;
    person.py = person.y;
    switch (person.task.kind) {
      case 'idle':
        updateIdle(sim, person);
        break;
      case 'wander':
        if (moveAlong(sim, person, seasonMult * 0.6)) sim.resetToIdle(person);
        break;
      case 'haul':
        updateHaul(sim, person, seasonMult);
        break;
      case 'build':
        updateBuild(sim, person, seasonMult);
        break;
      case 'lumber':
        updateLumber(sim, person, seasonMult);
        break;
      case 'extract':
        updateExtract(sim, person, seasonMult);
        break;
    }
  }
}

function wanderTicks(sim: Simulation): number {
  return sim.rng.range(WANDER_MIN_SECONDS * TICKS_PER_SECOND, WANDER_MAX_SECONDS * TICKS_PER_SECOND);
}

function updateIdle(sim: Simulation, person: Person): void {
  const task = person.task as { kind: 'idle'; wanderTicks: number };
  task.wanderTicks--;
  if (task.wanderTicks > 0) return;
  const anchor = sim.anchorFor(person);
  const tx = anchor.x + sim.rng.range(-3, 3);
  const ty = anchor.y + sim.rng.range(-3, 3);
  if (sim.world.inBounds(tx, ty) && sim.world.isWalkable(tx, ty)) {
    const path = findPath(sim.world, Math.round(person.x), Math.round(person.y), tx, ty);
    if (path && path.length > 0) {
      person.task = { kind: 'wander' };
      person.path = path;
      person.pathIdx = 0;
      return;
    }
  }
  task.wanderTicks = wanderTicks(sim);
}

/**
 * Follows the current path. Returns true when the path is finished (or
 * absent). speedScale lets wandering amble and future carts trundle.
 */
function moveAlong(sim: Simulation, person: Person, speedScale: number): boolean {
  if (!person.path || person.pathIdx >= person.path.length) return true;
  const world = sim.world;
  const tileX = Math.round(person.x);
  const tileY = Math.round(person.y);
  const idx = world.idx(
    Math.max(0, Math.min(world.width - 1, tileX)),
    Math.max(0, Math.min(world.height - 1, tileY)),
  );
  const terr = world.terrain[idx] as Terrain;
  let mult = TERRAIN_DATA[terr].moveMult;
  if (mult <= 0) mult = 1; // standing somewhere odd; keep moving
  const road = world.roads[idx] as RoadKind;
  if (road === RoadKind.Dirt) mult *= ROAD_SPEED.dirt;
  else if (road === RoadKind.Cobbled) mult *= ROAD_SPEED.cobbled;

  let budget = (WALK_SPEED * mult * speedScale) / TICKS_PER_SECOND;
  while (budget > 0 && person.pathIdx < person.path.length) {
    const node = person.path[person.pathIdx];
    const dx = node.x - person.x;
    const dy = node.y - person.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= budget) {
      person.x = node.x;
      person.y = node.y;
      budget -= dist;
      person.pathIdx++;
      trackTraffic(sim, person);
    } else {
      person.x += (dx / dist) * budget;
      person.y += (dy / dist) * budget;
      budget = 0;
    }
  }
  return person.pathIdx >= person.path.length;
}

/** Purposeful walking wears paths into the ground. */
function trackTraffic(sim: Simulation, person: Person): void {
  if (person.task.kind === 'idle' || person.task.kind === 'wander') return;
  const world = sim.world;
  const idx = world.idx(Math.round(person.x), Math.round(person.y));
  if (idx === person.lastTileIdx) return;
  person.lastTileIdx = idx;
  if (world.roads[idx] !== RoadKind.None) return;
  world.traffic[idx]++;
  if (world.traffic[idx] >= TRAFFIC_ROAD_THRESHOLD) {
    const terr = world.terrain[idx] as Terrain;
    if (terr === Terrain.Grass || terr === Terrain.Meadow || terr === Terrain.DryEarth) {
      world.roads[idx] = RoadKind.Dirt;
      world.markChanged(idx);
    }
  }
}

/** Paths the person to a tile ringing the building. False when unreachable. */
function pathToBuilding(sim: Simulation, person: Person, b: Building): boolean {
  const sx = Math.round(person.x);
  const sy = Math.round(person.y);
  if (isAdjacentTo(sx, sy, b.x, b.y, b.w, b.h)) {
    person.path = [];
    person.pathIdx = 0;
    return true;
  }
  const candidates = adjacentTiles(sim.world, b.x, b.y, b.w, b.h, sx, sy);
  for (let i = 0; i < Math.min(6, candidates.length); i++) {
    const c = candidates[i];
    const path = findPath(sim.world, sx, sy, c.x, c.y);
    if (path) {
      person.path = path;
      person.pathIdx = 0;
      return true;
    }
  }
  return false;
}

function atBuilding(person: Person, b: Building): boolean {
  return isAdjacentTo(Math.round(person.x), Math.round(person.y), b.x, b.y, b.w, b.h);
}

// --------------------------------------------------------------------
// Hauling

function updateHaul(sim: Simulation, person: Person, seasonMult: number): void {
  const task = person.task as Extract<Person['task'], { kind: 'haul' }>;
  if (task.stage === 'toPickup') {
    const from = sim.buildings.get(task.fromId);
    const to = sim.buildings.get(task.toId);
    if (!from || !to) {
      releaseHaulReservations(sim, person);
      sim.resetToIdle(person);
      return;
    }
    if (!person.path) {
      if (!pathToBuilding(sim, person, from)) {
        releaseHaulReservations(sim, person);
        sim.resetToIdle(person);
        return;
      }
    }
    if (moveAlong(sim, person, seasonMult)) {
      if (!atBuilding(person, from)) {
        person.path = null; // re-path once more from the new position
        if (!pathToBuilding(sim, person, from)) {
          releaseHaulReservations(sim, person);
          sim.resetToIdle(person);
        }
        return;
      }
      // Pick up one unit.
      if (stockGet(from.stock, task.good) <= 0) {
        releaseHaulReservations(sim, person);
        sim.resetToIdle(person);
        return;
      }
      stockAdd(from.stock, task.good, -1);
      if (BUILDING_DATA[from.type].kind === 'production') {
        from.reservedOut = Math.max(0, from.reservedOut - 1);
      } else {
        stockAdd(from.reservedStock, task.good, -1);
      }
      person.carrying = task.good;
      person.carryQty = 1;
      task.stage = 'toDeliver';
      person.path = null;
    }
    return;
  }

  // toDeliver
  const to = sim.buildings.get(task.toId);
  if (!to) {
    // Delivery target vanished mid-trip: return the good to storage.
    dumpCarried(sim, person);
    sim.resetToIdle(person);
    return;
  }
  if (!person.path) {
    if (!pathToBuilding(sim, person, to)) {
      dumpCarried(sim, person);
      if (!to.built) stockAdd(to.inbound, task.good, -1);
      sim.resetToIdle(person);
      return;
    }
  }
  if (moveAlong(sim, person, seasonMult)) {
    if (!atBuilding(person, to)) {
      person.path = null;
      if (!pathToBuilding(sim, person, to)) {
        dumpCarried(sim, person);
        if (!to.built) stockAdd(to.inbound, task.good, -1);
        sim.resetToIdle(person);
      }
      return;
    }
    if (!to.built) {
      stockAdd(to.delivered, task.good, 1);
      stockAdd(to.inbound, task.good, -1);
    } else {
      stockAdd(to.stock, task.good, 1);
    }
    person.carrying = null;
    person.carryQty = 0;
    sim.resetToIdle(person);
  }
}

function releaseHaulReservations(sim: Simulation, person: Person): void {
  const task = person.task as Extract<Person['task'], { kind: 'haul' }>;
  const from = sim.buildings.get(task.fromId);
  if (from) {
    if (BUILDING_DATA[from.type].kind === 'production') {
      from.reservedOut = Math.max(0, from.reservedOut - 1);
    } else {
      stockAdd(from.reservedStock, task.good, -1);
    }
  }
  const to = sim.buildings.get(task.toId);
  if (to && !to.built) stockAdd(to.inbound, task.good, -1);
}

/** Puts a carried good into the first accepting storage (abstracted). */
function dumpCarried(sim: Simulation, person: Person): void {
  if (person.carrying === null) return;
  const storages = sim.storagesAccepting(person.carrying);
  if (storages.length > 0) stockAdd(storages[0].stock, person.carrying, person.carryQty);
  person.carrying = null;
  person.carryQty = 0;
}

// --------------------------------------------------------------------
// Building

function updateBuild(sim: Simulation, person: Person, seasonMult: number): void {
  const task = person.task as Extract<Person['task'], { kind: 'build' }>;
  const site = sim.buildings.get(task.siteId);
  if (!site || site.built) {
    sim.resetToIdle(person);
    return;
  }
  if (task.stage === 'toSite') {
    if (!person.path) {
      if (!pathToBuilding(sim, person, site)) {
        site.builderId = null;
        sim.resetToIdle(person);
        return;
      }
    }
    if (moveAlong(sim, person, seasonMult)) {
      if (!atBuilding(person, site)) {
        person.path = null;
        return;
      }
      task.stage = 'building';
    }
    return;
  }
  site.buildTicksLeft--;
  if (site.buildTicksLeft <= 0) {
    sim.finishConstruction(site);
    sim.resetToIdle(person);
  }
}

// --------------------------------------------------------------------
// Woodcutting

function updateLumber(sim: Simulation, person: Person, seasonMult: number): void {
  const task = person.task as Extract<Person['task'], { kind: 'lumber' }>;
  const camp = sim.buildings.get(task.campId);
  if (!camp || !camp.built || camp.workerHouseholdId === null) {
    sim.resetToIdle(person);
    return;
  }
  const world = sim.world;
  switch (task.stage) {
    case 'toTree': {
      if (world.trees[task.treeIdx] === 0) {
        const next = sim.findTreeNear(camp.x + camp.w / 2, camp.y + camp.h / 2);
        if (next === -1) {
          sim.resetToIdle(person);
          return;
        }
        task.treeIdx = next;
        person.path = null;
      }
      if (!person.path) {
        const tx = task.treeIdx % world.width;
        const ty = (task.treeIdx / world.width) | 0;
        const path = findPath(world, Math.round(person.x), Math.round(person.y), tx, ty);
        if (!path) {
          sim.resetToIdle(person);
          return;
        }
        person.path = path;
        person.pathIdx = 0;
      }
      if (moveAlong(sim, person, seasonMult)) {
        task.stage = 'chopping';
        task.workTicks = CHOP_SECONDS * TICKS_PER_SECOND;
      }
      return;
    }
    case 'chopping': {
      task.workTicks--;
      if (task.workTicks > 0) return;
      const remaining = Math.max(0, world.trees[task.treeIdx] - CHOP_YIELD);
      world.trees[task.treeIdx] = remaining;
      if (remaining === 0 && world.terrain[task.treeIdx] === Terrain.Forest) {
        // A cleared stand opens into rough grass; regrowth comes later.
        world.terrain[task.treeIdx] = Terrain.Grass;
      }
      world.markChanged(task.treeIdx);
      person.carrying = Good.Timber;
      person.carryQty = 1;
      task.stage = 'returning';
      person.path = null;
      return;
    }
    case 'returning': {
      if (!person.path) {
        if (!pathToBuilding(sim, person, camp)) {
          sim.resetToIdle(person);
          return;
        }
      }
      if (moveAlong(sim, person, seasonMult)) {
        if (!atBuilding(person, camp)) {
          person.path = null;
          return;
        }
        if (stockTotal(camp.stock) >= OUTPUT_BUFFER_CAP) return; // wait for haulers
        stockAdd(camp.stock, Good.Timber, 1);
        person.carrying = null;
        person.carryQty = 0;
        const next = sim.findTreeNear(camp.x + camp.w / 2, camp.y + camp.h / 2);
        if (next === -1) {
          sim.resetToIdle(person);
          return;
        }
        task.stage = 'toTree';
        task.treeIdx = next;
        person.path = null;
      }
      return;
    }
  }
}

// --------------------------------------------------------------------
// Quarrying, mining, pitch

function updateExtract(sim: Simulation, person: Person, seasonMult: number): void {
  const task = person.task as Extract<Person['task'], { kind: 'extract' }>;
  const building = sim.buildings.get(task.buildingId);
  if (!building || !building.built || building.workerHouseholdId === null) {
    sim.resetToIdle(person);
    return;
  }
  const def = BUILDING_DATA[building.type];
  if (task.stage === 'toBuilding') {
    if (!person.path) {
      if (!pathToBuilding(sim, person, building)) {
        sim.resetToIdle(person);
        return;
      }
    }
    if (moveAlong(sim, person, seasonMult)) {
      if (!atBuilding(person, building)) {
        person.path = null;
        return;
      }
      task.stage = 'working';
      task.workTicks = (def.cycleSeconds ?? 15) * TICKS_PER_SECOND;
    }
    return;
  }
  // working
  if (stockTotal(building.stock) >= OUTPUT_BUFFER_CAP) return; // buffer full
  task.workTicks--;
  if (task.workTicks > 0) return;
  const depositKind = REQUIRE_TO_DEPOSIT[building.type];
  if (depositKind !== undefined) {
    const tile = sim.adjacentDeposit(building.x, building.y, building.w, building.h, depositKind);
    if (tile === -1) {
      // Deposit exhausted; down tools.
      sim.resetToIdle(person);
      return;
    }
    sim.world.depositAmount[tile]--;
    if (sim.world.depositAmount[tile] === 0) {
      sim.world.deposit[tile] = Deposit.None;
      sim.world.markChanged(tile);
    }
  } else if (building.type === BuildingType.PitchRig) {
    if (sim.adjacentMarsh(building.x, building.y, building.w, building.h) === -1) {
      sim.resetToIdle(person);
      return;
    }
  }
  stockAdd(building.stock, def.produces!, 1);
  task.workTicks = (def.cycleSeconds ?? 15) * TICKS_PER_SECOND;
}
