import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { BuildingType } from '../src/data/buildingData';
import { Good } from '../src/data/goodsData';
import { RoadKind } from '../src/sim/world';
import { Terrain, Deposit } from '../src/sim/terrain';
import { TICKS_PER_SECOND } from '../src/data/config';

function makeSim(seed: string): Simulation {
  return new Simulation({ seed, templateId: 'riverValley', mapSize: 160, startSeason: Season.Spring });
}

function nearestForest(sim: Simulation): { x: number; y: number } {
  let best = { x: -1, y: -1 };
  let bestDist = Infinity;
  for (let y = 0; y < sim.world.height; y++) {
    for (let x = 0; x < sim.world.width; x++) {
      const i = sim.world.idx(x, y);
      if (sim.world.terrain[i] !== Terrain.Forest || sim.world.trees[i] === 0) continue;
      const d = (x - sim.startX) ** 2 + (y - sim.startY) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = { x, y };
      }
    }
  }
  return best;
}

function nearestDeposit(sim: Simulation, kind: Deposit): { x: number; y: number } {
  let best = { x: -1, y: -1 };
  let bestDist = Infinity;
  for (let y = 0; y < sim.world.height; y++) {
    for (let x = 0; x < sim.world.width; x++) {
      if (sim.world.depositAt(x, y) !== kind) continue;
      const d = (x - sim.startX) ** 2 + (y - sim.startY) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = { x, y };
      }
    }
  }
  return best;
}

function placementNear(sim: Simulation, type: BuildingType, near: { x: number; y: number }): { x: number; y: number } | null {
  for (let r = 0; r < 24; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = near.x + dx;
        const y = near.y + dy;
        if (sim.canPlaceBuilding(type, x, y)) return { x, y };
      }
    }
  }
  return null;
}

function findProduction(sim: Simulation, type: BuildingType) {
  for (const b of sim.buildings.values()) {
    if (b.type === type) return b;
  }
  return null;
}

const MINUTE = 60 * TICKS_PER_SECOND;

describe('economy chains', () => {
  it('a staffed woodcutter camp banks timber in storage', () => {
    const sim = makeSim('economy-wood');
    const forest = nearestForest(sim);
    expect(forest.x).toBeGreaterThanOrEqual(0);
    const spot = placementNear(sim, BuildingType.WoodcutterCamp, forest);
    expect(spot).not.toBeNull();
    sim.issue({ type: 'placeBuilding', building: BuildingType.WoodcutterCamp, ...spot! }, 1);
    sim.run(MINUTE * 2); // build it (2 timber hauled, 15s work)
    const camp = findProduction(sim, BuildingType.WoodcutterCamp);
    expect(camp).not.toBeNull();
    expect(camp!.built).toBe(true);
    sim.issue({ type: 'assignWorker', buildingId: camp!.id });
    const before = sim.totalStock(Good.Timber);
    sim.run(MINUTE * 4);
    expect(sim.totalStock(Good.Timber)).toBeGreaterThan(before + 2);
  });

  it('a staffed quarry banks stone in storage', () => {
    const sim = makeSim('economy-stone');
    const deposit = nearestDeposit(sim, Deposit.Stone);
    expect(deposit.x).toBeGreaterThanOrEqual(0);
    const spot = placementNear(sim, BuildingType.Quarry, deposit);
    expect(spot).not.toBeNull();
    sim.issue({ type: 'placeBuilding', building: BuildingType.Quarry, ...spot! }, 1);
    sim.run(MINUTE * 2);
    const quarry = findProduction(sim, BuildingType.Quarry);
    expect(quarry).not.toBeNull();
    expect(quarry!.built).toBe(true);
    sim.issue({ type: 'assignWorker', buildingId: quarry!.id });
    const before = sim.totalStock(Good.Stone);
    sim.run(MINUTE * 4);
    expect(sim.totalStock(Good.Stone)).toBeGreaterThan(before);
  });

  it('a plot beside a road becomes a house and houses a family', () => {
    const sim = makeSim('economy-plot');
    // A road south of the stockpile, then a plot against it.
    const stockpile = [...sim.buildings.values()][0];
    const tiles: Array<{ x: number; y: number }> = [];
    for (let x = stockpile.x - 6; x <= stockpile.x + 8; x++) tiles.push({ x, y: stockpile.y + 4 });
    sim.issue({ type: 'paintRoad', kind: RoadKind.Dirt, tiles }, 1);
    let placed = false;
    sim.run(5);
    for (let x = stockpile.x - 6; x <= stockpile.x + 6 && !placed; x++) {
      if (sim.canPlacePlot(x, stockpile.y + 5, 3, 3)) {
        sim.issue({ type: 'placePlot', x, y: stockpile.y + 5, w: 3, h: 3 });
        placed = true;
      }
    }
    expect(placed).toBe(true);
    sim.run(MINUTE * 3);
    expect(sim.plots.size).toBe(1);
    const plot = [...sim.plots.values()][0];
    const house = sim.buildings.get(plot.houseId)!;
    expect(house.built).toBe(true);
    expect(plot.householdId).not.toBeNull();
    const household = sim.households.get(plot.householdId!)!;
    expect(household.plotId).toBe(plot.id);
  });

  it('cobbled roads consume stone from storage', () => {
    const sim = makeSim('economy-cobble');
    const stockpile = [...sim.buildings.values()][0];
    const before = sim.totalStock(Good.Stone);
    const tiles: Array<{ x: number; y: number }> = [];
    for (let x = stockpile.x - 3; x <= stockpile.x + 2; x++) tiles.push({ x, y: stockpile.y + 4 });
    sim.issue({ type: 'paintRoad', kind: RoadKind.Cobbled, tiles }, 1);
    sim.run(5);
    let cobbled = 0;
    for (const t of tiles) {
      if (sim.world.roadAt(t.x, t.y) === RoadKind.Cobbled) cobbled++;
    }
    expect(cobbled).toBeGreaterThan(0);
    expect(sim.totalStock(Good.Stone)).toBe(before - cobbled);
  });

  it('invalid placements are rejected deterministically', () => {
    const sim = makeSim('economy-invalid');
    // On top of the stockpile: occupied ground.
    const stockpile = [...sim.buildings.values()][0];
    const count = sim.buildings.size;
    sim.issue({ type: 'placeBuilding', building: BuildingType.Granary, x: stockpile.x, y: stockpile.y }, 1);
    // Plot with no road anywhere nearby.
    sim.issue({ type: 'placePlot', x: stockpile.x + 10, y: stockpile.y + 10, w: 3, h: 3 }, 1);
    sim.run(5);
    expect(sim.buildings.size).toBe(count);
    expect(sim.plots.size).toBe(0);
  });
});
