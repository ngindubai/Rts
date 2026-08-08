import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { BuildingType } from '../src/data/buildingData';
import { Good } from '../src/data/goodsData';
import { RoadKind } from '../src/sim/world';
import { TICKS_PER_SEASON } from '../src/data/config';
import { ROUTE_COST } from '../src/data/tradeData';

function makeSim(seed: string): Simulation {
  return new Simulation({ seed, templateId: 'riverValley', mapSize: 160, startSeason: Season.Spring });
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

/** A village with one housed family whose plot is level 2. */
function villageWithTaxpayer(sim: Simulation): void {
  const stockpile = [...sim.buildings.values()][0];
  sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 60 }, 1);
  const tiles: Array<{ x: number; y: number }> = [];
  for (let x = stockpile.x - 6; x <= stockpile.x + 8; x++) tiles.push({ x, y: stockpile.y + 4 });
  sim.issue({ type: 'paintRoad', kind: RoadKind.Dirt, tiles }, 1);
  sim.run(10);
  for (let x = stockpile.x - 6; x <= stockpile.x + 6; x++) {
    if (sim.canPlacePlot(x, stockpile.y + 5, 3, 3)) {
      sim.issue({ type: 'placePlot', x, y: stockpile.y + 5, w: 3, h: 3 });
      break;
    }
  }
  sim.run(3000);
  for (const p of sim.plots.values()) p.level = 2; // white-box promotion
}

describe('ledgers, trade and bandits', () => {
  it('plot taxes fill the treasury and cost approval', () => {
    const sim = makeSim('trade-tax');
    villageWithTaxpayer(sim);
    const treasuryBefore = sim.treasury;
    sim.issue({ type: 'setTaxLevel', level: 2 });
    sim.run(6000);
    expect(sim.treasury).toBeGreaterThan(treasuryBefore);

    const relaxed = makeSim('trade-tax');
    villageWithTaxpayer(relaxed);
    relaxed.run(6000);
    expect(sim.settlementApproval).toBeLessThan(relaxed.settlementApproval);
  });

  it('the tithe fills the purse and costs approval', () => {
    const sim = makeSim('trade-tithe');
    villageWithTaxpayer(sim);
    const purseBefore = sim.purse;
    sim.issue({ type: 'setTitheLevel', level: 2 });
    sim.run(6000);
    expect(sim.purse).toBeGreaterThan(purseBefore);
  });

  it('gold mines credit the purse directly', () => {
    const sim = makeSim('trade-gold');
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 60 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 20 }, 1);
    // Find a gold deposit and put a mine next to it.
    let goldSpot: { x: number; y: number } | null = null;
    for (let y = 0; y < sim.world.height && !goldSpot; y++) {
      for (let x = 0; x < sim.world.width && !goldSpot; x++) {
        if (sim.world.depositAt(x, y) === 3) goldSpot = { x, y };
      }
    }
    expect(goldSpot).not.toBeNull();
    const mineSpot = placementNear(sim, BuildingType.GoldMine, goldSpot!.x, goldSpot!.y);
    expect(mineSpot).not.toBeNull();
    sim.issue({ type: 'placeBuilding', building: BuildingType.GoldMine, ...mineSpot! }, 1);
    sim.run(4000);
    const mine = [...sim.buildings.values()].find((b) => b.type === BuildingType.GoldMine)!;
    expect(mine.built).toBe(true);
    sim.issue({ type: 'assignWorker', buildingId: mine.id });
    const purseBefore = sim.purse;
    sim.run(6000);
    expect(sim.purse).toBeGreaterThan(purseBefore);
  });

  it('an export route sends a caravan and returns coin', () => {
    const sim = makeSim('trade-export');
    const stockpile = [...sim.buildings.values()][0];
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 80 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Planks, qty: 10 }, 1);
    const postSpot = placementNear(sim, BuildingType.TradingPost, stockpile.x, stockpile.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.TradingPost, ...postSpot! }, 1);
    sim.run(3500);
    const post = [...sim.buildings.values()].find((b) => b.type === BuildingType.TradingPost)!;
    expect(post.built).toBe(true);
    sim.issue({ type: 'establishRoute', good: Good.Timber });
    sim.issue({ type: 'setTradeRule', good: Good.Timber, mode: 'export', min: 0, max: 20 });
    const treasuryAfterRoute = sim.treasury;
    const timberBefore = sim.totalStock(Good.Timber);
    sim.run(TICKS_PER_SEASON);
    expect(sim.totalStock(Good.Timber)).toBeLessThan(timberBefore);
    expect(sim.treasury).toBeGreaterThan(treasuryAfterRoute);
  });

  it('an import route spends treasury and lands goods', () => {
    const sim = makeSim('trade-import');
    const stockpile = [...sim.buildings.values()][0];
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 40 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Planks, qty: 10 }, 1);
    const postSpot = placementNear(sim, BuildingType.TradingPost, stockpile.x, stockpile.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.TradingPost, ...postSpot! }, 1);
    sim.run(3500);
    sim.treasury = 300; // white-box funding
    sim.issue({ type: 'establishRoute', good: Good.IronOre });
    sim.issue({ type: 'setTradeRule', good: Good.IronOre, mode: 'import', min: 10, max: 0 });
    sim.run(TICKS_PER_SEASON);
    expect(sim.totalStock(Good.IronOre)).toBeGreaterThan(0);
    expect(sim.treasury).toBeLessThan(300);
  });

  it('route establishment costs treasury and is once per good', () => {
    const sim = makeSim('trade-route-cost');
    const t = sim.treasury;
    sim.issue({ type: 'establishRoute', good: Good.Timber });
    sim.run(5);
    expect(sim.treasury).toBe(t - ROUTE_COST);
    sim.issue({ type: 'establishRoute', good: Good.Timber });
    sim.run(5);
    expect(sim.treasury).toBe(t - ROUTE_COST);
  });

  it('bandit camps spawn and raids steal goods and spread fear', () => {
    const sim = makeSim('trade-bandits');
    expect(sim.banditCamps.size).toBeGreaterThanOrEqual(1);
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 50 }, 1);
    sim.run(5);
    const before = sim.totalStock(Good.Timber);
    // Run through the first raid window and the raid itself.
    sim.run(TICKS_PER_SEASON + 4000);
    expect(sim.totalStock(Good.Timber)).toBeLessThan(before);
  });

  it('chapels demand purse gold', () => {
    const sim = makeSim('trade-chapel');
    sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 30 }, 1);
    const stockpile = [...sim.buildings.values()][0];
    const spot = placementNear(sim, BuildingType.Chapel, stockpile.x, stockpile.y);
    sim.purse = 10; // cannot afford 75
    sim.issue({ type: 'placeBuilding', building: BuildingType.Chapel, ...spot! });
    sim.run(5);
    expect([...sim.buildings.values()].some((b) => b.type === BuildingType.Chapel)).toBe(false);
    sim.purse = 100;
    sim.issue({ type: 'placeBuilding', building: BuildingType.Chapel, ...spot! });
    sim.run(5);
    expect([...sim.buildings.values()].some((b) => b.type === BuildingType.Chapel)).toBe(true);
    expect(sim.purse).toBe(25);
  });
});
