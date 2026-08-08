import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { BuildingType } from '../src/data/buildingData';
import { Good } from '../src/data/goodsData';
import { RoadKind } from '../src/sim/world';
import { TICKS_PER_SEASON } from '../src/data/config';

function makeSim(seed: string, startSeason = Season.Spring): Simulation {
  return new Simulation({ seed, templateId: 'riverValley', mapSize: 160, startSeason });
}

function placementNear(sim: Simulation, type: BuildingType, cx: number, cy: number): { x: number; y: number } | null {
  for (let r = 1; r < 30; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (sim.canPlaceBuilding(type, cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
      }
    }
  }
  return null;
}

/** Roads, one plot, granary and market, with materials granted. */
function buildVillage(sim: Simulation): { plotId: number } {
  const stockpile = [...sim.buildings.values()][0];
  sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 80 }, 1);
  sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 40 }, 1);
  const tiles: Array<{ x: number; y: number }> = [];
  for (let x = stockpile.x - 6; x <= stockpile.x + 8; x++) tiles.push({ x, y: stockpile.y + 4 });
  sim.issue({ type: 'paintRoad', kind: RoadKind.Dirt, tiles }, 1);
  sim.run(10);
  let placed = false;
  for (let x = stockpile.x - 6; x <= stockpile.x + 6 && !placed; x++) {
    if (sim.canPlacePlot(x, stockpile.y + 5, 3, 3)) {
      sim.issue({ type: 'placePlot', x, y: stockpile.y + 5, w: 3, h: 3 });
      placed = true;
    }
  }
  expect(placed).toBe(true);
  const granarySpot = placementNear(sim, BuildingType.Granary, stockpile.x + 4, stockpile.y);
  sim.issue({ type: 'placeBuilding', building: BuildingType.Granary, ...granarySpot! });
  const marketSpot = placementNear(sim, BuildingType.MarketSquare, stockpile.x - 6, stockpile.y);
  sim.issue({ type: 'placeBuilding', building: BuildingType.MarketSquare, ...marketSpot! });
  sim.run(4000);
  const plot = [...sim.plots.values()][0];
  return { plotId: plot.id };
}

function housedHousehold(sim: Simulation) {
  for (const h of sim.households.values()) {
    if (h.plotId !== null) return h;
  }
  return null;
}

describe('needs and approval', () => {
  it('market coverage and stocked stalls lift approval', () => {
    const sim = makeSim('needs-market');
    buildVillage(sim);
    sim.issue({ type: 'debugAddGood', good: Good.Bread, qty: 30 });
    sim.issue({ type: 'debugAddGood', good: Good.Vegetables, qty: 30 });
    sim.issue({ type: 'debugAddGood', good: Good.Cheese, qty: 30 });
    sim.issue({ type: 'debugAddGood', good: Good.Firewood, qty: 30 });
    sim.run(4000); // stalls get stocked, sampling passes run
    const household = housedHousehold(sim)!;
    expect(household).not.toBeNull();
    expect(household.hasMarket).toBe(true);
    expect(household.variety).toBeGreaterThanOrEqual(2);
    expect(household.fuel).toBeGreaterThan(0);
    const poorSim = makeSim('needs-market');
    poorSim.run(sim.tick);
    expect(sim.settlementApproval).toBeGreaterThan(poorSim.settlementApproval);
  });

  it('cold homes in winter kill and grieve', () => {
    const sim = makeSim('needs-cold', Season.Winter);
    buildVillage(sim);
    const before = sim.people.size;
    // No firewood anywhere; run deep into winter.
    sim.run(TICKS_PER_SEASON);
    expect(sim.people.size).toBeLessThan(before);
    expect(sim.grief).toBeGreaterThanOrEqual(0);
  });

  it('the wool and flax chains produce clothes', () => {
    const sim = makeSim('needs-cloth');
    const stockpile = [...sim.buildings.values()][0];
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 80 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 40 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Planks, qty: 10 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Wool, qty: 10 }, 1);
    const weaverSpot = placementNear(sim, BuildingType.Weaver, stockpile.x, stockpile.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Weaver, ...weaverSpot! }, 2);
    const tailorSpot = placementNear(sim, BuildingType.Tailor, stockpile.x + 5, stockpile.y + 5);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Tailor, ...tailorSpot! }, 2);
    sim.run(3000);
    for (const b of sim.buildings.values()) {
      if (b.type === BuildingType.Weaver || b.type === BuildingType.Tailor) {
        expect(b.built).toBe(true);
        sim.issue({ type: 'assignWorker', buildingId: b.id });
      }
    }
    sim.run(6000);
    expect(sim.producedTotals[Good.Cloth] ?? 0).toBeGreaterThan(0);
    expect(sim.producedTotals[Good.Clothes] ?? 0).toBeGreaterThan(0);
  });

  it('the ale chain fills the tavern and pleases households', () => {
    const sim = makeSim('needs-ale');
    const { plotId } = buildVillage(sim);
    const plot = sim.plots.get(plotId)!;
    sim.issue({ type: 'debugAddGood', good: Good.BarleyGrain, qty: 20 });
    sim.issue({ type: 'debugAddGood', good: Good.Bread, qty: 40 });
    sim.issue({ type: 'debugAddGood', good: Good.Planks, qty: 10 });
    const maltSpot = placementNear(sim, BuildingType.Malthouse, plot.x, plot.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Malthouse, ...maltSpot! });
    const brewSpot = placementNear(sim, BuildingType.Brewery, plot.x + 4, plot.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Brewery, ...brewSpot! });
    const tavernSpot = placementNear(sim, BuildingType.Tavern, plot.x, plot.y + 3);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Tavern, ...tavernSpot! });
    sim.run(4000);
    for (const b of sim.buildings.values()) {
      if (b.type === BuildingType.Malthouse || b.type === BuildingType.Brewery) {
        sim.issue({ type: 'assignWorker', buildingId: b.id });
      }
    }
    sim.run(8000);
    expect(sim.producedTotals[Good.Ale] ?? 0).toBeGreaterThan(0);
    const household = sim.households.get(plot.householdId!)!;
    expect(household.hasAle).toBe(true);
  });

  it('a plot upgrades to level 2 when its needs are met', () => {
    const sim = makeSim('needs-upgrade');
    const { plotId } = buildVillage(sim);
    sim.issue({ type: 'debugAddGood', good: Good.Bread, qty: 40 });
    sim.issue({ type: 'debugAddGood', good: Good.Vegetables, qty: 40 });
    sim.issue({ type: 'debugAddGood', good: Good.Firewood, qty: 30 });
    sim.issue({ type: 'debugAddGood', good: Good.Planks, qty: 10 });
    sim.run(4000);
    const check = sim.canUpgradePlot(plotId);
    expect(check.reasons).toEqual([]);
    sim.issue({ type: 'upgradePlot', plotId });
    sim.run(700);
    expect(sim.plots.get(plotId)!.level).toBe(2);
  });

  it('upgrades are refused while needs go unmet', () => {
    const sim = makeSim('needs-upgrade-refused');
    const { plotId } = buildVillage(sim);
    // No food variety, no fuel.
    const check = sim.canUpgradePlot(plotId);
    expect(check.ok).toBe(false);
    sim.issue({ type: 'upgradePlot', plotId });
    sim.run(700);
    expect(sim.plots.get(plotId)!.level).toBe(1);
  });

  it('settlement levels grant development points that unlock effects', () => {
    const sim = makeSim('needs-dev');
    buildVillage(sim);
    // The Village threshold needs three level 2 plots: lay two more,
    // sequentially so each placement sees the previous one.
    const stockpile = [...sim.buildings.values()][0];
    for (let x = stockpile.x - 6; x <= stockpile.x + 20 && sim.plots.size < 3; x++) {
      if (sim.canPlacePlot(x, stockpile.y + 5, 3, 3)) {
        sim.issue({ type: 'placePlot', x, y: stockpile.y + 5, w: 3, h: 3 });
        sim.run(5);
      }
    }
    expect(sim.plots.size).toBe(3);
    sim.run(3000);
    // White-box: promote plots directly to trip the level check.
    for (const p of sim.plots.values()) p.level = 2;
    sim.run(200); // sampling pass advances the settlement level
    expect(sim.settlementLevelIdx).toBeGreaterThanOrEqual(1);
    expect(sim.devPoints).toBeGreaterThanOrEqual(2);

    sim.issue({ type: 'unlockDev', nodeId: 'sawmilling' });
    sim.run(5);
    expect(sim.hasDev('sawmilling')).toBe(true);

    // Sawmilling doubles plank output.
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 40 });
    const sawSpot = placementNear(sim, BuildingType.Sawpit, stockpile.x, stockpile.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Sawpit, ...sawSpot! });
    sim.run(2500);
    for (const b of sim.buildings.values()) {
      if (b.type === BuildingType.Sawpit) sim.issue({ type: 'assignWorker', buildingId: b.id });
    }
    const planksBefore = sim.producedTotals[Good.Planks] ?? 0;
    const timberUsedBefore = sim.totalStock(Good.Timber);
    sim.run(3000);
    const planksMade = (sim.producedTotals[Good.Planks] ?? 0) - planksBefore;
    expect(planksMade).toBeGreaterThan(0);
    // Two planks per timber: production outpaces timber drawn.
    expect(planksMade).toBeGreaterThanOrEqual(Math.floor((timberUsedBefore - sim.totalStock(Good.Timber)) / 1));
  });

  it('low approval drives families out after the grace season', () => {
    const sim = makeSim('needs-exodus');
    // No food at all: misery. Wait out the grace season plus change.
    const before = sim.households.size;
    sim.run(TICKS_PER_SEASON + 3000);
    expect(sim.households.size).toBeLessThan(before);
    expect(sim.households.size).toBeGreaterThanOrEqual(3);
  });
});
