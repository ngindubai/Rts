import type { Simulation } from '../simulation';
import { Building, Person, stockGet, stockAdd } from '../entities';
import { BUILDING_DATA, BuildingType, FARMHOUSE_RANGE } from '../../data/buildingData';
import { Good, GOOD_LIST } from '../../data/goodsData';
import { PROCESSOR_INPUT_CYCLES } from '../../data/economyData';
import { Season } from '../calendar';
import { Terrain } from '../terrain';
import { findFieldNeedingWork } from './people';
import { MoatState } from '../../data/castleData';

/**
 * Keeps assigned families working their buildings. Production and
 * processing buildings run one visible worker (the first member);
 * farmhouses put the whole family in the fields, or at the threshing
 * floor in winter.
 */
export function ensureProductionWorkers(sim: Simulation): void {
  for (const b of sim.buildings.values()) {
    if (!b.built || b.workerHouseholdId === null) continue;
    const def = BUILDING_DATA[b.type];
    const household = sim.households.get(b.workerHouseholdId);
    if (!household || household.memberIds.length === 0) continue;

    if (def.kind === 'farm') {
      const winter = sim.calendar.season === Season.Winter;
      for (const memberId of household.memberIds) {
        const member = sim.people.get(memberId);
        if (!member) continue;
        if (winter) {
          // Threshing indoors; one member is enough for the floor.
          if (memberId === household.memberIds[0]) {
            if (member.task.kind === 'idle' || member.task.kind === 'wander' || member.task.kind === 'farm') {
              member.task = { kind: 'process', buildingId: b.id, stage: 'toBuilding', workTicks: 0, recipeIdx: -1 };
              member.path = null;
              member.pathIdx = 0;
            }
          } else if (member.task.kind === 'farm') {
            sim.resetToIdle(member);
          }
        } else {
          if (member.task.kind === 'process' && sim.calendar.season !== Season.Winter) {
            sim.resetToIdle(member);
          }
          if (member.task.kind === 'idle' || member.task.kind === 'wander') {
            const fieldId = findFieldNeedingWork(sim, b.x + b.w / 2, b.y + b.h / 2, FARMHOUSE_RANGE);
            if (fieldId !== null) {
              member.task = { kind: 'farm', fieldId, stage: 'toField' };
              member.path = null;
              member.pathIdx = 0;
            }
          }
        }
      }
      continue;
    }

    const worker = sim.people.get(household.memberIds[0]);
    if (!worker) continue;
    if (worker.task.kind !== 'idle' && worker.task.kind !== 'wander') continue;
    if (b.type === BuildingType.WoodcutterCamp) {
      const tree = sim.findTreeNear(b.x + b.w / 2, b.y + b.h / 2);
      if (tree === -1) continue; // nothing in range; stays idle
      worker.task = { kind: 'lumber', campId: b.id, stage: 'toTree', treeIdx: tree, workTicks: 0 };
    } else if (b.type === BuildingType.ForagerHut) {
      const season = sim.calendar.season;
      if (season !== Season.Spring && season !== Season.Summer) continue;
      const spot = sim.nearestTerrainWithin(b.x + b.w / 2, b.y + b.h / 2, Terrain.BerryThicket, 12);
      if (spot === -1) continue;
      worker.task = { kind: 'gather', hutId: b.id, stage: 'toSpot', spotIdx: spot, workTicks: 0 };
    } else if (def.kind === 'processing') {
      worker.task = { kind: 'process', buildingId: b.id, stage: 'toBuilding', workTicks: 0, recipeIdx: -1 };
    } else if (def.kind === 'production') {
      worker.task = { kind: 'extract', buildingId: b.id, stage: 'toBuilding', workTicks: 0 };
    } else {
      continue;
    }
    worker.path = null;
    worker.pathIdx = 0;
  }
}

interface JobOption {
  /** Lower runs first. */
  priority: number;
  distance: number;
  start: (person: Person) => void;
}

/**
 * Gives idle general labourers work, in priority order: construction
 * deliveries, building, harvest help during an autumn crunch, hauling
 * field produce, supplying processors, then clearing output buffers.
 * Reservations are claimed immediately so two labourers never chase
 * the same unit.
 */
export function assignJobs(sim: Simulation): void {
  for (const person of sim.people.values()) {
    if (person.task.kind !== 'idle' && person.task.kind !== 'wander') continue;
    const household = sim.households.get(person.householdId);
    if (!household) continue;
    // Members of an assigned family follow their own building's work.
    if (household.workplaceId !== null) {
      const workplace = sim.buildings.get(household.workplaceId);
      if (workplace) {
        const kind = BUILDING_DATA[workplace.type].kind;
        if (kind === 'farm' || household.memberIds[0] === person.id) continue;
      }
    }

    const best = findBestJob(sim, person);
    if (best) best.start(person);
  }
}

function findBestJob(sim: Simulation, person: Person): JobOption | null {
  let best: JobOption | null = null;
  const px = Math.round(person.x);
  const py = Math.round(person.y);

  const consider = (option: JobOption) => {
    if (!best || option.priority < best.priority || (option.priority === best.priority && option.distance < best.distance)) {
      best = option;
    }
  };

  for (const b of sim.buildings.values()) {
    const def = BUILDING_DATA[b.type];
    if (!b.built) {
      // Deliveries of missing materials.
      for (const good of GOOD_LIST) {
        const needed = stockGet(def.cost, good) - stockGet(b.delivered, good) - stockGet(b.inbound, good);
        if (needed <= 0) continue;
        const source = nearestSource(sim, good, b.x, b.y);
        if (!source) continue;
        const distance =
          Math.abs(px - source.x) + Math.abs(py - source.y) + Math.abs(source.x - b.x) + Math.abs(source.y - b.y);
        consider({
          priority: 0,
          distance,
          start: (p) => {
            stockAdd(b.inbound, good, 1);
            stockAdd(source.reservedStock, good, 1);
            p.task = { kind: 'haul', fromId: source.id, toId: b.id, good, stage: 'toPickup' };
            p.path = null;
            p.pathIdx = 0;
          },
        });
      }
      // Building work once materials are on site.
      if (b.builderId === null && materialsComplete(b)) {
        consider({
          priority: 1,
          distance: Math.abs(px - b.x) + Math.abs(py - b.y),
          start: (p) => {
            b.builderId = p.id;
            p.task = { kind: 'build', siteId: b.id, stage: 'toSite' };
            p.path = null;
            p.pathIdx = 0;
          },
        });
      }
      continue;
    }
    // Supplying processing larders (mill grain, bakery flour, pig feed)
    // and service larders (market stalls, tavern ale).
    const wants: Array<[Good, number]> = [];
    const recipes = def.recipes ?? [];
    if (recipes.length > 0 && b.workerHouseholdId !== null) {
      for (const recipe of recipes) {
        for (const key in recipe.inputs) {
          const good = Number(key) as Good;
          wants.push([good, stockGet(recipe.inputs, good) * PROCESSOR_INPUT_CYCLES]);
        }
      }
    }
    if (def.larder) {
      for (const key in def.larder) {
        const good = Number(key) as Good;
        wants.push([good, stockGet(def.larder, good)]);
      }
    }
    for (const [good, want] of wants) {
      const have = stockGet(b.inputStock, good) + stockGet(b.inputInbound, good);
      if (have >= want) continue;
      const source = nearestSource(sim, good, b.x, b.y);
      if (!source) continue;
      consider({
        priority: 4,
        distance: Math.abs(px - source.x) + Math.abs(py - source.y) + Math.abs(source.x - b.x) + Math.abs(source.y - b.y),
        start: (p) => {
          stockAdd(b.inputInbound, good, 1);
          stockAdd(source.reservedStock, good, 1);
          p.task = { kind: 'haul', fromId: source.id, toId: b.id, good, stage: 'toPickup' };
          p.path = null;
          p.pathIdx = 0;
        },
      });
    }
    // Clearing production buffers.
    if (def.kind === 'production' || def.kind === 'processing' || def.kind === 'farm') {
      for (const good of GOOD_LIST) {
        const available = stockGet(b.stock, good) - b.reservedOut;
        if (available <= 0) continue;
        const target = nearestStorage(sim, good, b.x, b.y);
        if (!target) continue;
        consider({
          priority: 5,
          distance: Math.abs(px - b.x) + Math.abs(py - b.y),
          start: (p) => {
            b.reservedOut++;
            p.task = { kind: 'haul', fromId: b.id, toId: target.id, good, stage: 'toPickup' };
            p.path = null;
            p.pathIdx = 0;
          },
        });
      }
    }
  }

  // Carting harvested produce in from the fields.
  for (const field of sim.fields.values()) {
    for (const good of GOOD_LIST) {
      const available = stockGet(field.stock, good) - field.reservedOut;
      if (available <= 0) continue;
      const target = nearestStorage(sim, good, field.x, field.y);
      if (!target) continue;
      consider({
        priority: 3,
        distance: Math.abs(px - field.x) + Math.abs(py - field.y),
        start: (p) => {
          field.reservedOut++;
          p.task = { kind: 'haul', fromId: field.id, fromField: true, toId: target.id, good, stage: 'toPickup' };
          p.path = null;
          p.pathIdx = 0;
        },
      });
    }
  }

  // Digging the moat, a designated tile at a time.
  for (const idx of sim.designatedMoatTiles()) {
    const tx = idx % sim.world.width;
    const ty = (idx / sim.world.width) | 0;
    consider({
      priority: 2,
      distance: Math.abs(px - tx) + Math.abs(py - ty),
      start: (p) => {
        sim.world.moat[idx] = MoatState.BeingDug;
        p.task = { kind: 'dig', tileIdx: idx, stage: 'toTile', workTicks: 0 };
        p.path = null;
        p.pathIdx = 0;
      },
    });
  }

  // All hands to the harvest: general labour joins ripe fields.
  if (sim.harvestCrunch && sim.calendar.season === Season.Autumn) {
    for (const field of sim.fields.values()) {
      if (field.phase !== 'ripe') continue;
      consider({
        priority: 2,
        distance: Math.abs(px - field.x) + Math.abs(py - field.y),
        start: (p) => {
          p.task = { kind: 'farm', fieldId: field.id, stage: 'toField' };
          p.path = null;
          p.pathIdx = 0;
        },
      });
    }
  }
  return best;
}

export function materialsComplete(b: Building): boolean {
  const def = BUILDING_DATA[b.type];
  for (const good of GOOD_LIST) {
    if (stockGet(b.delivered, good) < stockGet(def.cost, good)) return false;
  }
  return true;
}

/** Nearest built storage holding an unreserved unit of the good. */
function nearestSource(sim: Simulation, good: Good, nearX: number, nearY: number): Building | null {
  let best: Building | null = null;
  let bestDist = Infinity;
  for (const s of sim.storagesAccepting(good)) {
    const available = stockGet(s.stock, good) - stockGet(s.reservedStock, good);
    if (available <= 0) continue;
    const d = Math.abs(s.x - nearX) + Math.abs(s.y - nearY);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}

/** Nearest built storage that accepts the good. */
function nearestStorage(sim: Simulation, good: Good, nearX: number, nearY: number): Building | null {
  let best: Building | null = null;
  let bestDist = Infinity;
  for (const s of sim.storagesAccepting(good)) {
    const d = Math.abs(s.x - nearX) + Math.abs(s.y - nearY);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}
