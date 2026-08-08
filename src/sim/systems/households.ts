import type { Simulation } from '../simulation';
import { Building, Household, stockAdd, stockGet } from '../entities';
import { BUILDING_DATA, BuildingType } from '../../data/buildingData';
import { FOOD_GOODS, Good } from '../../data/goodsData';
import {
  ALE_PER_HOUSEHOLD_PER_DAY,
  APPROVAL,
  APPROVAL_BASE,
  APPROVAL_SAMPLE_INTERVAL,
  ARRIVAL_SECONDS_FAST,
  ARRIVAL_SECONDS_SLOW,
  CHARCOAL_FUEL_VALUE,
  EMIGRATION_GRACE_TICKS,
  EMIGRATION_MIN_HOUSEHOLDS,
  CLOTHES_PER_PERSON_PER_YEAR,
  COLD_DEATH_DAYS,
  COLD_DEATH_INTERVAL_DAYS,
  EMIGRATION_SECONDS,
  FOOD_VARIETY_WANTED,
  FUEL_PER_HOUSEHOLD_PER_DAY,
  GROWTH_THRESHOLD,
  HOUSEHOLD_FUEL_CAP,
  RATION_MULTS,
  WINTER_FUEL_MULT,
} from '../../data/approvalData';
import { FOOD_PER_PERSON_PER_DAY } from '../../data/economyData';
import { FEAR_CAP, TAX_APPROVAL, TITHE_APPROVAL } from '../../data/tradeData';
import { TICKS_PER_DAY, TICKS_PER_SECOND, TICKS_PER_SEASON } from '../../data/config';
import { Season } from '../calendar';

/**
 * Per-tick needs engine: eating, fuel, cold, clothing wear; plus the
 * slower sampling pass that computes coverage, approval, growth and
 * settlement progression. Consumption draws from market larders when a
 * market covers the home, falling back to bare granary rations
 * (variety 1) when none does.
 */
export function updateHouseholds(sim: Simulation): void {
  const winter = sim.calendar.season === Season.Winter;
  const rationMult = RATION_MULTS[sim.rations];

  for (const household of sim.households.values()) {
    if (household.memberIds.length === 0) continue;
    const size = household.memberIds.length;
    const home = homePosition(sim, household);
    const market = household.plotId !== null ? coveringService(sim, BuildingType.MarketSquare, home.x, home.y) : null;

    // Eating.
    household.foodDebt += (size * FOOD_PER_PERSON_PER_DAY * rationMult) / TICKS_PER_DAY;
    if (household.foodDebt >= 1) {
      const want = Math.floor(household.foodDebt);
      let eaten = 0;
      if (market) {
        // Round-robin across the stall's food types.
        for (let round = 0; round < want && eaten < want; round++) {
          let any = false;
          for (const good of FOOD_GOODS) {
            if (eaten >= want) break;
            if (stockGet(market.inputStock, good) > 0) {
              stockAdd(market.inputStock, good, -1);
              eaten++;
              any = true;
            }
          }
          if (!any) break;
        }
      }
      if (eaten < want) {
        // Bare rations straight from the granary.
        for (const b of sim.buildings.values()) {
          if (eaten >= want) break;
          if (!b.built || b.type !== BuildingType.Granary) continue;
          for (const good of FOOD_GOODS) {
            if (eaten >= want) break;
            const have = stockGet(b.stock, good);
            if (have <= 0) continue;
            const take = Math.min(have, want - eaten);
            stockAdd(b.stock, good, -take);
            eaten += take;
          }
        }
      }
      household.foodDebt -= want;
    }

    // Fuel and cold. Homeless families huddle by fires; only housed
    // families track hearth fuel.
    if (household.plotId !== null) {
      household.fuelDebt += (FUEL_PER_HOUSEHOLD_PER_DAY * (winter ? WINTER_FUEL_MULT : 1)) / TICKS_PER_DAY;
      if (household.fuelDebt >= 1) {
        const burn = Math.floor(household.fuelDebt);
        household.fuelDebt -= burn;
        household.fuel -= burn;
        if (household.fuel < 0) household.fuel = 0;
      }
      if (household.fuel === 0) {
        // Restock from the market stalls.
        if (market) {
          while (household.fuel < HOUSEHOLD_FUEL_CAP) {
            if (stockGet(market.inputStock, Good.Firewood) > 0) {
              stockAdd(market.inputStock, Good.Firewood, -1);
              household.fuel += 1;
            } else if (stockGet(market.inputStock, Good.Charcoal) > 0) {
              stockAdd(market.inputStock, Good.Charcoal, -1);
              household.fuel += CHARCOAL_FUEL_VALUE;
            } else {
              break;
            }
          }
        }
      }
      if (household.fuel === 0) {
        household.coldDays += 1 / TICKS_PER_DAY;
        if (winter && household.coldDays >= COLD_DEATH_DAYS) {
          killMember(sim, household);
        }
      } else if (household.coldDays > 0) {
        household.coldDays = Math.max(0, household.coldDays - 2 / TICKS_PER_DAY);
      }

      // Clothing wears out; replacements come from the stalls.
      const level = plotLevel(sim, household);
      if (level >= 2) {
        household.clothesWear += (size * CLOTHES_PER_PERSON_PER_YEAR) / (TICKS_PER_SEASON * 4);
        if (household.clothesWear >= 1 && market && stockGet(market.inputStock, Good.Clothes) > 0) {
          stockAdd(market.inputStock, Good.Clothes, -1);
          household.clothesWear -= 1;
        }
      }
      if (level >= 3) {
        household.shoesWear += (size * CLOTHES_PER_PERSON_PER_YEAR) / (TICKS_PER_SEASON * 4);
        if (household.shoesWear >= 1 && market && stockGet(market.inputStock, Good.Shoes) > 0) {
          stockAdd(market.inputStock, Good.Shoes, -1);
          household.shoesWear -= 1;
        }
      }
    }
  }

  // Plot upgrade timers.
  for (const plot of sim.plots.values()) {
    if (plot.upgradeTicksLeft > 0) {
      plot.upgradeTicksLeft--;
      if (plot.upgradeTicksLeft === 0) {
        plot.level++;
      }
    }
  }

  if (sim.tick % APPROVAL_SAMPLE_INTERVAL === 0) samplePass(sim);
  updateGrowth(sim);
}

function killMember(sim: Simulation, household: Household): void {
  const personId = household.memberIds[household.memberIds.length - 1];
  const person = sim.people.get(personId);
  if (person) sim.people.delete(personId);
  household.memberIds.pop();
  // The streak rolls back so the next death takes the full interval.
  household.coldDays = COLD_DEATH_DAYS - COLD_DEATH_INTERVAL_DAYS;
  sim.grief += APPROVAL.griefPerDeath;
  if (household.memberIds.length === 0) {
    // The hearth goes out for good.
    if (household.plotId !== null) {
      const plot = sim.plots.get(household.plotId);
      if (plot && plot.householdId === household.id) plot.householdId = null;
    }
    if (household.workplaceId !== null) {
      const b = sim.buildings.get(household.workplaceId);
      if (b && b.workerHouseholdId === household.id) b.workerHouseholdId = null;
    }
    sim.households.delete(household.id);
  }
}

function plotLevel(sim: Simulation, household: Household): number {
  if (household.plotId === null) return 1;
  return sim.plots.get(household.plotId)?.level ?? 1;
}

function homePosition(sim: Simulation, household: Household): { x: number; y: number } {
  if (household.plotId !== null) {
    const plot = sim.plots.get(household.plotId);
    if (plot) return { x: plot.x + plot.w / 2, y: plot.y + plot.h / 2 };
  }
  return { x: sim.startX, y: sim.startY };
}

/** Nearest built service building of a type whose radius covers a point. */
export function coveringService(sim: Simulation, type: BuildingType, x: number, y: number): Building | null {
  const def = BUILDING_DATA[type];
  const radius = def.radius ?? 0;
  let best: Building | null = null;
  let bestDist = Infinity;
  for (const b of sim.buildings.values()) {
    if (!b.built || b.type !== type) continue;
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const d = Math.hypot(cx - x, cy - y);
    if (d <= radius && d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

/** The slower pass: coverage, variety, approval, tavern pours, levels. */
function samplePass(sim: Simulation): void {
  let taverns: Array<{ b: Building; pours: number }> = [];
  for (const b of sim.buildings.values()) {
    if (b.built && b.type === BuildingType.Tavern) taverns.push({ b, pours: 0 });
  }

  for (const household of sim.households.values()) {
    const home = homePosition(sim, household);
    const homeless = household.plotId === null;
    const level = plotLevel(sim, household);

    const market = homeless ? null : coveringService(sim, BuildingType.MarketSquare, home.x, home.y);
    household.hasMarket = market !== null;
    household.hasWater = !homeless && coveringService(sim, BuildingType.Well, home.x, home.y) !== null;
    const chapel = homeless ? null : coveringService(sim, BuildingType.Chapel, home.x, home.y);
    const church = homeless ? null : coveringService(sim, BuildingType.Church, home.x, home.y);
    household.faithLevel = church ? 2 : chapel ? 1 : 0;

    const tavernEntry = homeless
      ? null
      : taverns.find(({ b }) => {
          const def = BUILDING_DATA[b.type];
          return Math.hypot(b.x + b.w / 2 - home.x, b.y + b.h / 2 - home.y) <= (def.radius ?? 0);
        });
    household.hasAle = tavernEntry !== undefined && tavernEntry !== null && stockGet(tavernEntry.b.inputStock, Good.Ale) > 0;
    if (household.hasAle && tavernEntry) tavernEntry.pours++;

    // Variety on offer where this household shops.
    let variety = 0;
    if (market) {
      for (const good of FOOD_GOODS) if (stockGet(market.inputStock, good) > 0) variety++;
    } else {
      // Bare granary rations offer no choice.
      let granaryHasFood = false;
      for (const b of sim.buildings.values()) {
        if (!b.built || b.type !== BuildingType.Granary) continue;
        for (const good of FOOD_GOODS) {
          if (stockGet(b.stock, good) > 0) {
            granaryHasFood = true;
            break;
          }
        }
        if (granaryHasFood) break;
      }
      variety = granaryHasFood ? 1 : 0;
    }
    household.variety = variety;
    household.hasClothes = level < 2 || (market !== null && stockGet(market.inputStock, Good.Clothes) > 0);
    household.hasShoes = level < 3 || (market !== null && stockGet(market.inputStock, Good.Shoes) > 0);

    household.approval = scoreHousehold(sim, household, level, homeless);
  }

  // Taverns pour for the households they served.
  for (const { b, pours } of taverns) {
    if (pours === 0) continue;
    b.serviceDebt += pours * ALE_PER_HOUSEHOLD_PER_DAY * (APPROVAL_SAMPLE_INTERVAL / TICKS_PER_DAY);
    if (b.serviceDebt >= 1) {
      const drunk = Math.floor(b.serviceDebt);
      b.serviceDebt -= drunk;
      stockAdd(b.inputStock, Good.Ale, -Math.min(drunk, stockGet(b.inputStock, Good.Ale)));
    }
  }

  sim.grief = Math.max(0, sim.grief - APPROVAL.griefPerDeath * (APPROVAL_SAMPLE_INTERVAL / TICKS_PER_SEASON));
  sim.settlementApproval = computeSettlementApproval(sim);
  updateSettlementLevel(sim);
}

function scoreHousehold(sim: Simulation, household: Household, level: number, homeless: boolean): number {
  let score = APPROVAL_BASE;
  const wanted = FOOD_VARIETY_WANTED[Math.min(3, level)];
  if (household.variety === 0) score += APPROVAL.starving;
  else if (household.variety >= wanted) score += APPROVAL.varietyMet;
  else if (household.variety === wanted - 1) score += APPROVAL.varietyOneShort;
  else score += APPROVAL.varietyTwoShort;
  score += APPROVAL.rations[sim.rations];
  if (homeless) {
    score += APPROVAL.homeless;
  } else {
    score += household.fuel > 0 ? APPROVAL.fuelOk : household.coldDays > 1 ? APPROVAL.cold : 0;
    score += household.hasWater ? APPROVAL.waterOk : APPROVAL.noWater;
    score += household.hasMarket ? APPROVAL.marketOk : APPROVAL.noMarket;
    if (level >= 2) score += household.hasClothes ? APPROVAL.clothesOk : APPROVAL.noClothes;
    if (level >= 3) score += household.hasShoes ? APPROVAL.shoesOk : APPROVAL.noShoes;
    if (household.hasAle) score += APPROVAL.ale;
    if (household.faithLevel === 2) score += APPROVAL.church;
    else if (household.faithLevel === 1) score += APPROVAL.chapel;
  }
  score += TAX_APPROVAL[sim.taxLevel];
  score += TITHE_APPROVAL[sim.titheLevel];
  score -= Math.min(20, sim.grief);
  score -= Math.min(FEAR_CAP, sim.fear);
  return Math.max(0, Math.min(100, score));
}

export function computeSettlementApproval(sim: Simulation): number {
  if (sim.households.size === 0) return APPROVAL_BASE;
  let sum = 0;
  for (const h of sim.households.values()) sum += h.approval;
  return sum / sim.households.size;
}

function updateSettlementLevel(sim: Simulation): void {
  let l2 = 0;
  let l3 = 0;
  for (const p of sim.plots.values()) {
    if (p.level >= 2) l2++;
    if (p.level >= 3) l3++;
  }
  sim.advanceSettlementLevel(l2, l3);
}

/** Approval-driven arrivals and departures. */
function updateGrowth(sim: Simulation): void {
  const approval = sim.settlementApproval;
  if (approval > GROWTH_THRESHOLD) {
    sim.emigrationTicksLeft = EMIGRATION_SECONDS * TICKS_PER_SECOND;
    const t = (approval - GROWTH_THRESHOLD) / (100 - GROWTH_THRESHOLD);
    const intervalSeconds = ARRIVAL_SECONDS_SLOW + (ARRIVAL_SECONDS_FAST - ARRIVAL_SECONDS_SLOW) * t;
    sim.arrivalTicksLeft--;
    if (sim.arrivalTicksLeft <= 0) {
      sim.arrivalTicksLeft = Math.round(intervalSeconds * TICKS_PER_SECOND);
      sim.tryWelcomeArrival();
    }
  } else if (approval < GROWTH_THRESHOLD) {
    sim.arrivalTicksLeft = ARRIVAL_SECONDS_SLOW * TICKS_PER_SECOND;
    // Hard times stall the settlement rather than emptying it: no one
    // leaves during the first season, and a rump of families endures.
    if (sim.tick < EMIGRATION_GRACE_TICKS || sim.households.size <= EMIGRATION_MIN_HOUSEHOLDS) return;
    sim.emigrationTicksLeft--;
    if (sim.emigrationTicksLeft <= 0) {
      sim.emigrationTicksLeft = EMIGRATION_SECONDS * TICKS_PER_SECOND;
      sim.emigrateHousehold();
    }
  }
}
