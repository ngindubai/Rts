import type { Simulation } from '../simulation';
import { Building, Person, stockGet, stockAdd } from '../entities';
import { BUILDING_DATA, BuildingType } from '../../data/buildingData';
import { Good, GOOD_LIST } from '../../data/goodsData';

/**
 * Keeps assigned production families working. The first member of a
 * household staffing a workplace runs the production loop; everyone
 * else stays in the general labour pool.
 */
export function ensureProductionWorkers(sim: Simulation): void {
  for (const b of sim.buildings.values()) {
    if (!b.built || BUILDING_DATA[b.type].kind !== 'production' || b.workerHouseholdId === null) continue;
    const household = sim.households.get(b.workerHouseholdId);
    if (!household || household.memberIds.length === 0) continue;
    const worker = sim.people.get(household.memberIds[0]);
    if (!worker) continue;
    if (worker.task.kind !== 'idle' && worker.task.kind !== 'wander') continue;
    if (b.type === BuildingType.WoodcutterCamp) {
      const tree = sim.findTreeNear(b.x + b.w / 2, b.y + b.h / 2);
      if (tree === -1) continue; // nothing in range; stays idle
      worker.task = { kind: 'lumber', campId: b.id, stage: 'toTree', treeIdx: tree, workTicks: 0 };
    } else {
      worker.task = { kind: 'extract', buildingId: b.id, stage: 'toBuilding', workTicks: 0 };
    }
    worker.path = null;
    worker.pathIdx = 0;
  }
}

interface JobOption {
  /** Lower runs first: site deliveries, then building, then buffer hauls. */
  priority: number;
  distance: number;
  start: (person: Person) => void;
}

/**
 * Gives idle general labourers work. Deliveries to construction sites
 * come first, then building, then clearing production buffers into
 * storage. Reservations are claimed immediately so two labourers never
 * chase the same unit.
 */
export function assignJobs(sim: Simulation): void {
  for (const person of sim.people.values()) {
    if (person.task.kind !== 'idle' && person.task.kind !== 'wander') continue;
    const household = sim.households.get(person.householdId);
    if (!household) continue;
    // The first member of an assigned family works their building.
    if (household.workplaceId !== null && household.memberIds[0] === person.id) continue;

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
        const source = nearestSource(sim, good, b);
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
    // Clearing production buffers.
    if (def.kind === 'production') {
      for (const good of GOOD_LIST) {
        const available = stockGet(b.stock, good) - b.reservedOut;
        if (available <= 0) continue;
        const target = nearestStorage(sim, good, b);
        if (!target) continue;
        consider({
          priority: 2,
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
function nearestSource(sim: Simulation, good: Good, near: Building): Building | null {
  let best: Building | null = null;
  let bestDist = Infinity;
  for (const s of sim.storagesAccepting(good)) {
    const available = stockGet(s.stock, good) - stockGet(s.reservedStock, good);
    if (available <= 0) continue;
    const d = Math.abs(s.x - near.x) + Math.abs(s.y - near.y);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}

/** Nearest built storage that accepts the good. */
function nearestStorage(sim: Simulation, good: Good, near: Building): Building | null {
  let best: Building | null = null;
  let bestDist = Infinity;
  for (const s of sim.storagesAccepting(good)) {
    const d = Math.abs(s.x - near.x) + Math.abs(s.y - near.y);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  return best;
}
