import { Simulation } from '../../src/sim/simulation';
import { Season } from '../../src/sim/calendar';
import { Unit } from '../../src/sim/entities';
import { UNITS, UnitType } from '../../src/data/unitData';
import { Good } from '../../src/data/goodsData';
import { BASE_PRICES } from '../../src/data/tradeData';
import { TICKS_PER_SECOND } from '../../src/data/config';
import { Terrain } from '../../src/sim/terrain';

/**
 * Headless autobattler used by the balance harness. Fights happen on a
 * blank flat arena so terrain never confounds the result.
 */

export interface MatchResult {
  winner: 'a' | 'b' | 'draw';
  survivorsA: number;
  survivorsB: number;
  ticks: number;
}

const ARENA_SIZE = 100;
/** Armies start this far apart, giving bows a realistic window. */
const ENGAGE_GAP = 15;
const MAX_TICKS = 90 * TICKS_PER_SECOND;

/**
 * Gold-equivalent cost of a unit: purse gold plus its equipment valued
 * at trade prices, so "equal cost" armies really are equal investment.
 */
export function unitCost(type: UnitType): number {
  const def = UNITS[type];
  let cost = def.cost;
  for (const good of def.equipment) cost += equipmentValue(good);
  // Mercenary wages over a nominal three-minute engagement.
  cost += def.wagePerMinute * 3;
  return cost;
}

function equipmentValue(good: Good): number {
  // Arms are not in the trade table; price them from their inputs.
  const arms: Partial<Record<Good, number>> = {
    [Good.Bow]: 4,
    [Good.Crossbow]: 8,
    [Good.Spear]: 3,
    [Good.Pike]: 6,
    [Good.Sword]: 10,
    [Good.Mace]: 9,
    [Good.MetalArmour]: 13,
    [Good.LeatherArmour]: 6,
    [Good.Horse]: 15,
  };
  return arms[good] ?? BASE_PRICES[good] ?? 0;
}

/** A flat, empty arena sim: no villagers, no bandits, no buildings. */
export function makeArena(seed: string): Simulation {
  const sim = new Simulation({ seed, templateId: 'riverValley', mapSize: ARENA_SIZE, startSeason: Season.Spring });
  // Strip everything but the ground, and flatten that too.
  sim.people.clear();
  sim.households.clear();
  sim.buildings.clear();
  sim.plots.clear();
  sim.fields.clear();
  sim.oxen.clear();
  sim.bandits.clear();
  sim.banditCamps.clear();
  sim.caravans.clear();
  for (let i = 0; i < sim.world.terrain.length; i++) {
    sim.world.terrain[i] = Terrain.Grass;
    sim.world.occupancy[i] = 0;
    sim.world.walls[i] = 0;
    sim.world.moat[i] = 0;
    sim.world.traps[i] = 0;
    sim.world.deposit[i] = 0;
    sim.world.trees[i] = 0;
  }
  sim.world.computeTerrainComponents();
  return sim;
}

/**
 * Fights an equal-cost army of `a` against one of `b` and returns the
 * outcome. Armies line up facing each other with a gap between.
 */
export function fight(seed: string, a: UnitType, b: UnitType, budget = 600): MatchResult {
  const sim = makeArena(seed);
  // Each run varies the purse each commander brought and how far apart
  // they met. Without this a modest edge always compounds into total
  // victory and every cell reads 0 or 100 per cent, which measures
  // nothing. The spread stands in for the terrain, timing and micro a
  // real engagement would bring.
  const jitter = sim.rng.child('arena');
  const budgetA = budget * jitter.float(0.85, 1.15);
  const budgetB = budget * jitter.float(0.85, 1.15);
  const gap = ENGAGE_GAP * jitter.float(0.7, 1.3);
  const countA = Math.max(1, Math.round(budgetA / unitCost(a)));
  const countB = Math.max(1, Math.round(budgetB / unitCost(b)));
  const mid = ARENA_SIZE / 2;

  deploy(sim, a, 0, countA, mid - gap, mid + jitter.float(-3, 3));
  deploy(sim, b, 1, countB, mid + gap, mid + jitter.float(-3, 3));

  // Ranged troops hold and shoot while melee closes, which is what a
  // player would do; when both sides shoot, both must advance or
  // nothing happens.
  const aRanged = UNITS[a].range > 0;
  const bRanged = UNITS[b].range > 0;
  for (const unit of sim.units.values()) {
    const mine = unit.faction === 0 ? aRanged : bRanged;
    const theirs = unit.faction === 0 ? bRanged : aRanged;
    if (mine && !theirs) {
      unit.stance = 'standGround';
      unit.order = { kind: 'idle' };
      continue;
    }
    unit.stance = 'aggressive';
    const towards = unit.faction === 0 ? mid + gap : mid - gap;
    unit.order = { kind: 'move', tx: Math.round(towards), ty: Math.round(unit.y), attackMove: true };
  }

  let ticks = 0;
  while (ticks < MAX_TICKS) {
    sim.step();
    ticks++;
    if (ticks % 20 !== 0) continue;
    const { a: liveA, b: liveB } = census(sim);
    if (liveA === 0 || liveB === 0) break;
  }

  const { a: survivorsA, b: survivorsB } = census(sim);
  const winner = survivorsA > 0 && survivorsB === 0 ? 'a' : survivorsB > 0 && survivorsA === 0 ? 'b' : 'draw';
  return { winner, survivorsA, survivorsB, ticks };
}

/**
 * Units still alive per side. Routing is a temporary state, not a
 * defeat: a broken unit may rally, so only death removes it from the
 * count. The winner is whoever still has soldiers standing.
 */
function census(sim: Simulation): { a: number; b: number } {
  let a = 0;
  let b = 0;
  for (const unit of sim.units.values()) {
    if (unit.hp <= 0) continue;
    if (unit.faction === 0) a++;
    else b++;
  }
  return { a, b };
}

function deploy(sim: Simulation, type: UnitType, faction: number, count: number, cx: number, cy: number): Unit[] {
  const units: Unit[] = [];
  const perRow = Math.max(1, Math.ceil(Math.sqrt(count)));
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const x = cx + (faction === 0 ? -row : row);
    const y = cy - Math.floor(perRow / 2) + col;
    units.push(sim.spawnUnit(type, faction, Math.round(x), Math.round(y), false, null));
  }
  return units;
}
