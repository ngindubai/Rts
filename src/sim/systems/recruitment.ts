import type { Simulation } from '../simulation';
import { Unit, stockAdd, stockGet } from '../entities';
import { BuildingType } from '../../data/buildingData';
import { Good } from '../../data/goodsData';
import {
  DRILL_YARDS_MULT,
  MORALE,
  RECRUIT_SECONDS,
  RETINUE_MAX,
  UNITS,
  UnitType,
} from '../../data/unitData';
import { TICKS_PER_SECOND } from '../../data/config';

export interface RecruitTicket {
  unitType: UnitType;
  ticksLeft: number;
  buildingId: number;
}

/** Advances recruitment queues and pays mercenary wages. */
export function updateRecruitment(sim: Simulation): void {
  for (let i = sim.recruitQueue.length - 1; i >= 0; i--) {
    const ticket = sim.recruitQueue[i];
    ticket.ticksLeft--;
    if (ticket.ticksLeft > 0) continue;
    sim.recruitQueue.splice(i, 1);
    const building = sim.buildings.get(ticket.buildingId);
    const spot = building
      ? sim.findWalkableNear(building.x + building.w, building.y + building.h)
      : sim.findWalkableNear(sim.startX, sim.startY);
    sim.spawnUnit(ticket.unitType, 0, spot.x, spot.y, false, null);
  }

  // Mercenary wages, drawn from the purse each tick.
  let wagePerMinute = 0;
  for (const unit of sim.units.values()) {
    if (unit.faction !== 0) continue;
    wagePerMinute += UNITS[unit.type].wagePerMinute;
  }
  if (wagePerMinute > 0) {
    sim.wageDebt += wagePerMinute / (60 * TICKS_PER_SECOND);
    if (sim.wageDebt >= 1) {
      const owed = Math.floor(sim.wageDebt);
      sim.wageDebt -= owed;
      sim.purse -= owed;
      if (sim.purse < 0) {
        // Unpaid sellswords lose heart and start slipping away.
        sim.purse = 0;
        for (const unit of sim.units.values()) {
          if (unit.faction === 0 && UNITS[unit.type].wagePerMinute > 0) {
            unit.courage -= MORALE.allyDeathLoss;
          }
        }
      }
    }
  }
}

export function recruitSeconds(sim: Simulation): number {
  return RECRUIT_SECONDS * (sim.hasDev('drillYards') ? DRILL_YARDS_MULT : 1);
}

/** Whether the armoury holds a recruit's kit and the purse the gold. */
export function canRecruit(sim: Simulation, type: UnitType): { ok: boolean; reason: string } {
  const def = UNITS[type];
  if (def.source === 'barracks') {
    if (!hasBuilding(sim, BuildingType.Barracks)) return { ok: false, reason: 'No barracks' };
    for (const good of def.equipment) {
      if (armouryStock(sim, good) <= 0) return { ok: false, reason: `No ${good === Good.Horse ? 'horses' : 'equipment'}` };
    }
  } else if (def.source === 'mercenary') {
    if (!hasBuilding(sim, BuildingType.MercenaryPost)) return { ok: false, reason: 'No mercenary post' };
  } else if (def.source === 'retinue') {
    if (sim.retinueCount() >= RETINUE_MAX) return { ok: false, reason: 'Retinue is full' };
  } else {
    return { ok: false, reason: 'Not recruitable here' };
  }
  if (sim.purse < def.cost) return { ok: false, reason: 'Not enough purse gold' };
  return { ok: true, reason: '' };
}

/** Places a recruit in the queue, taking gold and equipment now. */
export function startRecruit(sim: Simulation, type: UnitType): boolean {
  if (!canRecruit(sim, type).ok) return false;
  const def = UNITS[type];
  sim.purse -= def.cost;
  for (const good of def.equipment) takeFromArmoury(sim, good, 1);
  const building = findRecruitBuilding(sim, type);
  sim.recruitQueue.push({
    unitType: type,
    ticksLeft: Math.round(recruitSeconds(sim) * TICKS_PER_SECOND),
    buildingId: building?.id ?? 0,
  });
  return true;
}

function findRecruitBuilding(sim: Simulation, type: UnitType) {
  const def = UNITS[type];
  const wanted =
    def.source === 'barracks'
      ? BuildingType.Barracks
      : def.source === 'mercenary'
        ? BuildingType.MercenaryPost
        : BuildingType.Barracks;
  for (const b of sim.buildings.values()) {
    if (b.built && b.type === wanted) return b;
  }
  return null;
}

function hasBuilding(sim: Simulation, type: BuildingType): boolean {
  for (const b of sim.buildings.values()) {
    if (b.built && b.type === type) return true;
  }
  return false;
}

export function armouryStock(sim: Simulation, good: Good): number {
  let total = 0;
  for (const b of sim.buildings.values()) {
    if (b.built && b.type === BuildingType.Armoury) total += stockGet(b.stock, good);
  }
  return total;
}

function takeFromArmoury(sim: Simulation, good: Good, qty: number): void {
  let remaining = qty;
  for (const b of sim.buildings.values()) {
    if (remaining <= 0) break;
    if (!b.built || b.type !== BuildingType.Armoury) continue;
    const take = Math.min(remaining, stockGet(b.stock, good));
    if (take > 0) {
      stockAdd(b.stock, good, -take);
      remaining -= take;
    }
  }
}

/**
 * The levy: able-bodied villagers take whatever the armoury holds and
 * become militia. Their households stop working while mustered.
 */
export function musterMilitia(sim: Simulation, count: number): number {
  let mustered = 0;
  // Take one able body per family per pass, sweeping again for a
  // fuller levy, but never the last soul in a house.
  let took = true;
  while (mustered < count && took) {
    took = false;
    for (const household of sim.households.values()) {
      if (mustered >= count) break;
      if (household.memberIds.length < 2) continue;
      const personId = household.memberIds[household.memberIds.length - 1];
      const person = sim.people.get(personId);
      if (!person) continue;
      const type = pickMilitiaType(sim);
      for (const good of UNITS[type].equipment) takeFromArmoury(sim, good, 1);
      sim.spawnUnit(type, 0, Math.round(person.x), Math.round(person.y), true, household.id);
      sim.people.delete(personId);
      household.memberIds.pop();
      mustered++;
      took = true;
    }
  }
  return mustered;
}

/** Militia take the best kit the armoury can equip them with. */
function pickMilitiaType(sim: Simulation): UnitType {
  const options: Array<[UnitType, Good[]]> = [
    [UnitType.Swordsman, [Good.Sword, Good.MetalArmour]],
    [UnitType.Pikeman, [Good.Pike, Good.MetalArmour]],
    [UnitType.Maceman, [Good.Mace, Good.LeatherArmour]],
    [UnitType.Crossbowman, [Good.Crossbow, Good.LeatherArmour]],
    [UnitType.Archer, [Good.Bow]],
    [UnitType.Spearman, [Good.Spear]],
  ];
  for (const [type, kit] of options) {
    if (kit.every((g) => armouryStock(sim, g) > 0)) return type;
  }
  // Nothing in the armoury: they come with staves and courage.
  return UnitType.Spearman;
}

/** Sends the levy home; each militiaman rejoins their household. */
export function disbandMilitia(sim: Simulation): number {
  let sent = 0;
  for (const unit of [...sim.units.values()]) {
    if (!unit.militia || unit.faction !== 0) continue;
    sim.returnMilitiaToHousehold(unit as Unit);
    sim.units.delete(unit.id);
    sent++;
  }
  return sent;
}
