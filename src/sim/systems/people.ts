import type { Simulation } from '../simulation';
import { Building, Person } from '../entities';
import { findPath, adjacentTiles, isAdjacentTo } from '../path';
import { RoadKind } from '../world';
import { Terrain } from '../terrain';
import { TERRAIN_DATA } from '../../data/terrainData';
import { BUILDING_DATA, BuildingType, GATHER_RANGE } from '../../data/buildingData';
import { workField } from './farming';
import { MoatState, MOAT_DIG_SECONDS } from '../../data/castleData';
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
      case 'gather':
        updateGather(sim, person, seasonMult);
        break;
      case 'process':
        updateProcess(sim, person, seasonMult);
        break;
      case 'farm':
        updateFarm(sim, person, seasonMult);
        break;
      case 'dig':
        updateDig(sim, person, seasonMult);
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

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Paths the person to a tile ringing the rectangle. False when unreachable. */
function pathToRect(sim: Simulation, person: Person, r: Rect): boolean {
  const sx = Math.round(person.x);
  const sy = Math.round(person.y);
  if (isAdjacentTo(sx, sy, r.x, r.y, r.w, r.h)) {
    person.path = [];
    person.pathIdx = 0;
    return true;
  }
  const candidates = adjacentTiles(sim.world, r.x, r.y, r.w, r.h, sx, sy);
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

function pathToBuilding(sim: Simulation, person: Person, b: Building): boolean {
  return pathToRect(sim, person, b);
}

function atRect(person: Person, r: Rect): boolean {
  const px = Math.round(person.x);
  const py = Math.round(person.y);
  const inside = px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
  return inside || isAdjacentTo(px, py, r.x, r.y, r.w, r.h);
}

function atBuilding(person: Person, b: Building): boolean {
  return atRect(person, b);
}

// --------------------------------------------------------------------
// Hauling

function updateHaul(sim: Simulation, person: Person, seasonMult: number): void {
  const task = person.task as Extract<Person['task'], { kind: 'haul' }>;
  if (task.stage === 'toPickup') {
    const fromField = task.fromField ? sim.fields.get(task.fromId) : undefined;
    const from = task.fromField ? undefined : sim.buildings.get(task.fromId);
    const to = sim.buildings.get(task.toId);
    if ((!from && !fromField) || !to) {
      releaseHaulReservations(sim, person);
      sim.resetToIdle(person);
      return;
    }
    const rect = fromField
      ? { x: fromField.x, y: fromField.y, w: fromField.w, h: fromField.h }
      : { x: from!.x, y: from!.y, w: from!.w, h: from!.h };
    if (!person.path) {
      if (!pathToRect(sim, person, rect)) {
        releaseHaulReservations(sim, person);
        sim.resetToIdle(person);
        return;
      }
    }
    if (moveAlong(sim, person, seasonMult)) {
      if (!atRect(person, rect)) {
        person.path = null; // re-path once more from the new position
        if (!pathToRect(sim, person, rect)) {
          releaseHaulReservations(sim, person);
          sim.resetToIdle(person);
        }
        return;
      }
      // Pick up one unit.
      const source = fromField ? fromField.stock : from!.stock;
      if (stockGet(source, task.good) <= 0) {
        releaseHaulReservations(sim, person);
        sim.resetToIdle(person);
        return;
      }
      stockAdd(source, task.good, -1);
      let taken = 1;
      if (fromField) {
        fromField.reservedOut = Math.max(0, fromField.reservedOut - 1);
      } else if (BUILDING_DATA[from!.type].kind === 'storage') {
        stockAdd(from!.reservedStock, task.good, -1);
        // Market porters grab an opportunistic second unit for stalls.
        const to = sim.buildings.get(task.toId);
        if (
          to &&
          BUILDING_DATA[to.type].kind === 'service' &&
          sim.hasDev('marketPorters') &&
          stockGet(from!.stock, task.good) - stockGet(from!.reservedStock, task.good) > 0
        ) {
          stockAdd(from!.stock, task.good, -1);
          taken = 2;
        }
      } else {
        from!.reservedOut = Math.max(0, from!.reservedOut - 1);
      }
      person.carrying = task.good;
      person.carryQty = taken;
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
  const abortDelivery = () => {
    dumpCarried(sim, person);
    if (!to.built) stockAdd(to.inbound, task.good, -1);
    else if (BUILDING_DATA[to.type].kind !== 'storage') stockAdd(to.inputInbound, task.good, -1);
    sim.resetToIdle(person);
  };
  if (!person.path) {
    if (!pathToBuilding(sim, person, to)) {
      abortDelivery();
      return;
    }
  }
  if (moveAlong(sim, person, seasonMult)) {
    if (!atBuilding(person, to)) {
      person.path = null;
      if (!pathToBuilding(sim, person, to)) abortDelivery();
      return;
    }
    if (!to.built) {
      stockAdd(to.delivered, task.good, person.carryQty);
      stockAdd(to.inbound, task.good, -1);
    } else if (BUILDING_DATA[to.type].kind === 'storage') {
      stockAdd(to.stock, task.good, person.carryQty);
    } else {
      // Supplying a processing or service building's larder.
      stockAdd(to.inputStock, task.good, person.carryQty);
      stockAdd(to.inputInbound, task.good, -1);
    }
    person.carrying = null;
    person.carryQty = 0;
    sim.resetToIdle(person);
  }
}

function releaseHaulReservations(sim: Simulation, person: Person): void {
  const task = person.task as Extract<Person['task'], { kind: 'haul' }>;
  if (task.fromField) {
    const field = sim.fields.get(task.fromId);
    if (field) field.reservedOut = Math.max(0, field.reservedOut - 1);
  } else {
    const from = sim.buildings.get(task.fromId);
    if (from) {
      if (BUILDING_DATA[from.type].kind === 'storage') {
        stockAdd(from.reservedStock, task.good, -1);
      } else {
        from.reservedOut = Math.max(0, from.reservedOut - 1);
      }
    }
  }
  const to = sim.buildings.get(task.toId);
  if (to) {
    if (!to.built) stockAdd(to.inbound, task.good, -1);
    else if (BUILDING_DATA[to.type].kind !== 'storage') stockAdd(to.inputInbound, task.good, -1);
  }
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
        sim.recordProduction(Good.Timber, 1);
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
// Foraging: roam to a berry thicket, gather, carry back. Spring and
// summer only; the worker downs tools out of season.

function updateGather(sim: Simulation, person: Person, seasonMult: number): void {
  const task = person.task as Extract<Person['task'], { kind: 'gather' }>;
  const hut = sim.buildings.get(task.hutId);
  if (!hut || !hut.built || hut.workerHouseholdId === null) {
    sim.resetToIdle(person);
    return;
  }
  const season = sim.calendar.season;
  if (season !== Season.Spring && season !== Season.Summer) {
    sim.resetToIdle(person);
    return;
  }
  const world = sim.world;
  switch (task.stage) {
    case 'toSpot': {
      if (world.terrain[task.spotIdx] !== Terrain.BerryThicket) {
        const next = sim.nearestTerrainWithin(hut.x + hut.w / 2, hut.y + hut.h / 2, Terrain.BerryThicket, GATHER_RANGE);
        if (next === -1) {
          sim.resetToIdle(person);
          return;
        }
        task.spotIdx = next;
        person.path = null;
      }
      if (!person.path) {
        const tx = task.spotIdx % world.width;
        const ty = (task.spotIdx / world.width) | 0;
        const path = findPath(world, Math.round(person.x), Math.round(person.y), tx, ty);
        if (!path) {
          sim.resetToIdle(person);
          return;
        }
        person.path = path;
        person.pathIdx = 0;
      }
      if (moveAlong(sim, person, seasonMult)) {
        task.stage = 'gathering';
        task.workTicks = 4 * TICKS_PER_SECOND;
      }
      return;
    }
    case 'gathering': {
      task.workTicks--;
      if (task.workTicks > 0) return;
      person.carrying = Good.Berries;
      person.carryQty = 1;
      task.stage = 'returning';
      person.path = null;
      return;
    }
    case 'returning': {
      if (!person.path) {
        if (!pathToBuilding(sim, person, hut)) {
          sim.resetToIdle(person);
          return;
        }
      }
      if (moveAlong(sim, person, seasonMult)) {
        if (!atBuilding(person, hut)) {
          person.path = null;
          return;
        }
        if (stockTotal(hut.stock) >= OUTPUT_BUFFER_CAP) return;
        stockAdd(hut.stock, Good.Berries, 1);
        sim.recordProduction(Good.Berries, 1);
        person.carrying = null;
        person.carryQty = 0;
        task.stage = 'toSpot';
        person.path = null;
      }
      return;
    }
  }
}

// --------------------------------------------------------------------
// Processing: consume recipe inputs from the larder, produce outputs.

function updateProcess(sim: Simulation, person: Person, seasonMult: number): void {
  const task = person.task as Extract<Person['task'], { kind: 'process' }>;
  const building = sim.buildings.get(task.buildingId);
  if (!building || !building.built || building.workerHouseholdId === null) {
    sim.resetToIdle(person);
    return;
  }
  const def = BUILDING_DATA[building.type];
  const recipes = def.recipes ?? [];
  if (recipes.length === 0) {
    sim.resetToIdle(person);
    return;
  }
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
      task.workTicks = 0;
      task.recipeIdx = -1;
    }
    return;
  }
  // working
  if (task.recipeIdx === -1) {
    // Choose the first recipe with inputs on hand and buffer space.
    if (stockTotal(building.stock) >= OUTPUT_BUFFER_CAP) return;
    for (let i = 0; i < recipes.length; i++) {
      const recipe = recipes[i];
      let ok = true;
      for (const key in recipe.inputs) {
        const good = Number(key) as Good;
        if (stockGet(building.inputStock, good) < stockGet(recipe.inputs, good)) {
          ok = false;
          break;
        }
      }
      if (ok) {
        // Inputs are consumed up front; the cycle then runs to completion.
        for (const key in recipe.inputs) {
          const good = Number(key) as Good;
          stockAdd(building.inputStock, good, -stockGet(recipe.inputs, good));
        }
        task.recipeIdx = i;
        task.workTicks = recipe.cycleSeconds * TICKS_PER_SECOND;
        break;
      }
    }
    return;
  }
  task.workTicks--;
  if (task.workTicks > 0) return;
  const recipe = recipes[task.recipeIdx];
  building.cycleCount++;
  for (const key in recipe.outputs) {
    const good = Number(key) as Good;
    let qty = stockGet(recipe.outputs, good);
    // Industry developments squeeze more from each cycle.
    if (good === Good.Charcoal && sim.hasDev('efficientKilns')) qty += 1;
    if (good === Good.Planks && sim.hasDev('sawmilling')) qty += 1;
    if (good === Good.Leather && sim.hasDev('masterTanners')) qty += 1;
    stockAdd(building.stock, good, qty);
    sim.recordProduction(good, qty);
  }
  task.recipeIdx = -1;
}

// --------------------------------------------------------------------
// Field work: plough, sow and harvest whatever needs hands.

export function fieldNeedsWork(field: { phase: string }): boolean {
  return field.phase === 'ploughing' || field.phase === 'sowing' || field.phase === 'ripe';
}

export function findFieldNeedingWork(sim: Simulation, cx: number, cy: number, range: number): number | null {
  let best: number | null = null;
  let bestDist = Infinity;
  for (const field of sim.fields.values()) {
    if (!fieldNeedsWork(field)) continue;
    const fx = field.x + field.w / 2;
    const fy = field.y + field.h / 2;
    const d = Math.abs(fx - cx) + Math.abs(fy - cy);
    if (d <= range && d < bestDist) {
      bestDist = d;
      best = field.id;
    }
  }
  return best;
}

function updateFarm(sim: Simulation, person: Person, seasonMult: number): void {
  const task = person.task as Extract<Person['task'], { kind: 'farm' }>;
  const field = sim.fields.get(task.fieldId);
  if (!field || !fieldNeedsWork(field)) {
    sim.resetToIdle(person);
    return;
  }
  const rect = { x: field.x, y: field.y, w: field.w, h: field.h };
  if (task.stage === 'toField') {
    if (!person.path) {
      const spot = sim.findWalkableNear(field.x + (field.w >> 1), field.y + (field.h >> 1));
      const path = findPath(sim.world, Math.round(person.x), Math.round(person.y), spot.x, spot.y);
      if (!path) {
        sim.resetToIdle(person);
        return;
      }
      person.path = path;
      person.pathIdx = 0;
    }
    if (moveAlong(sim, person, seasonMult)) {
      if (!atRect(person, rect)) {
        person.path = null;
        return;
      }
      task.stage = 'working';
    }
    return;
  }
  workField(sim, field, 1);
}

// --------------------------------------------------------------------
// Moat digging: walk to a designated tile and dig it out.

function updateDig(sim: Simulation, person: Person, seasonMult: number): void {
  const task = person.task as Extract<Person['task'], { kind: 'dig' }>;
  const world = sim.world;
  const state = world.moat[task.tileIdx] as MoatState;
  if (state !== MoatState.BeingDug) {
    sim.resetToIdle(person);
    return;
  }
  const tx = task.tileIdx % world.width;
  const ty = (task.tileIdx / world.width) | 0;
  if (task.stage === 'toTile') {
    if (!person.path) {
      const path = findPath(world, Math.round(person.x), Math.round(person.y), tx, ty);
      if (!path) {
        world.moat[task.tileIdx] = MoatState.Designated;
        sim.resetToIdle(person);
        return;
      }
      person.path = path;
      person.pathIdx = 0;
    }
    if (moveAlong(sim, person, seasonMult)) {
      task.stage = 'digging';
      task.workTicks = MOAT_DIG_SECONDS * TICKS_PER_SECOND;
    }
    return;
  }
  task.workTicks--;
  if (task.workTicks > 0) return;
  world.moat[task.tileIdx] = MoatState.Dug;
  world.markChanged(task.tileIdx);
  // Step clear so the digger does not stand in its own ditch.
  const clear = sim.findWalkableNear(tx, ty);
  person.x = clear.x;
  person.y = clear.y;
  sim.resetToIdle(person);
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
    // Deep mining spares the seam on alternate cycles.
    if (!(sim.hasDev('deepMining') && building.cycleCount % 2 === 1)) {
      sim.world.depositAmount[tile]--;
      if (sim.world.depositAmount[tile] === 0) {
        sim.world.deposit[tile] = Deposit.None;
        sim.world.markChanged(tile);
      }
    }
  } else if (building.type === BuildingType.PitchRig) {
    if (sim.adjacentMarsh(building.x, building.y, building.w, building.h) === -1) {
      sim.resetToIdle(person);
      return;
    }
  }
  building.cycleCount++;
  if (def.produces === Good.Gold) {
    // Gold goes straight to the lord's purse rather than the stockpile.
    sim.purse += 1;
  } else {
    stockAdd(building.stock, def.produces!, 1);
  }
  sim.recordProduction(def.produces!, 1);
  if (def.secondaryProduce && building.cycleCount % def.secondaryProduce.everyCycles === 0) {
    stockAdd(building.stock, def.secondaryProduce.good, 1);
    sim.recordProduction(def.secondaryProduce.good, 1);
  }
  task.workTicks = (def.cycleSeconds ?? 15) * TICKS_PER_SECOND;
}
