import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { BuildingType } from '../src/data/buildingData';
import { Good } from '../src/data/goodsData';
import { Crop } from '../src/data/cropsData';
import { TICKS_PER_SEASON } from '../src/data/config';

function makeSim(seed: string): Simulation {
  return new Simulation({ seed, templateId: 'riverValley', mapSize: 160, startSeason: Season.Spring });
}

/** Places a farmhouse, granary and a field near the start, staffed. */
function setUpFarm(sim: Simulation, crop: Crop): { fieldId: number } {
  const stockpile = [...sim.buildings.values()][0];
  // Grant materials so construction is quick.
  sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 40 }, 1);
  sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 20 }, 1);

  const farmSpot = placementNear(sim, BuildingType.Farmhouse, stockpile.x, stockpile.y);
  expect(farmSpot).not.toBeNull();
  sim.issue({ type: 'placeBuilding', building: BuildingType.Farmhouse, ...farmSpot! }, 2);

  const granarySpot = placementNear(sim, BuildingType.Granary, stockpile.x + 4, stockpile.y);
  expect(granarySpot).not.toBeNull();
  sim.issue({ type: 'placeBuilding', building: BuildingType.Granary, ...granarySpot! }, 2);

  sim.run(10);
  let fieldSpot: { x: number; y: number } | null = null;
  for (let r = 2; r < 30 && !fieldSpot; r++) {
    for (let dy = -r; dy <= r && !fieldSpot; dy++) {
      for (let dx = -r; dx <= r && !fieldSpot; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = stockpile.x + dx;
        const y = stockpile.y + dy;
        if (sim.canPlaceField(x, y, 4, 4)) fieldSpot = { x, y };
      }
    }
  }
  expect(fieldSpot).not.toBeNull();
  sim.issue({ type: 'placeField', ...fieldSpot!, w: 4, h: 4 });
  sim.run(5);
  const field = [...sim.fields.values()][0];
  expect(field).toBeDefined();
  sim.issue({ type: 'setFieldRotation', fieldId: field.id, rotation: [crop, crop, crop] });

  // Wait for the farmhouse to finish, then staff it.
  sim.run(2400);
  const farmhouse = [...sim.buildings.values()].find((b) => b.type === BuildingType.Farmhouse)!;
  expect(farmhouse.built).toBe(true);
  sim.issue({ type: 'assignWorker', buildingId: farmhouse.id });
  sim.run(5);
  return { fieldId: field.id };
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

describe('farming', () => {
  it('a wheat field is ploughed, sown, harvested, and threshed to grain', () => {
    const sim = makeSim('farm-wheat');
    setUpFarm(sim, Crop.Wheat);
    // Run to the end of autumn: plough and sow in spring, grow in
    // summer, harvest in autumn.
    const ticksToWinter = TICKS_PER_SEASON * 3 - sim.tick;
    sim.run(ticksToWinter + 100);
    // Sheaves should have been harvested and hauled off the field.
    const sheavesInStore = sim.totalStock(Good.WheatSheaves);
    expect(sheavesInStore).toBeGreaterThan(0);
    // Winter threshing turns sheaves into grain.
    sim.run(TICKS_PER_SEASON);
    expect(sim.totalStock(Good.WheatGrain)).toBeGreaterThan(0);
  });

  it('harvest drains fertility and fallow restores it', () => {
    const sim = makeSim('farm-fertility');
    const { fieldId } = setUpFarm(sim, Crop.Wheat);
    const field = sim.fields.get(fieldId)!;
    const i = sim.world.idx(field.x, field.y);
    const before = sim.world.fertilityGrain[i];
    // Through harvest.
    sim.run(TICKS_PER_SEASON * 3 - sim.tick + 100);
    const afterHarvest = sim.world.fertilityGrain[i];
    expect(afterHarvest).toBeLessThan(before);
    // Set the whole rotation fallow and pass a full year.
    sim.issue({ type: 'setFieldRotation', fieldId, rotation: ['fallow', 'fallow', 'fallow'] });
    sim.run(TICKS_PER_SEASON * 4);
    expect(sim.world.fertilityGrain[i]).toBeGreaterThan(afterHarvest);
  });

  it('vegetables are harvested and eaten as food', () => {
    const sim = makeSim('farm-veg');
    setUpFarm(sim, Crop.Vegetables);
    sim.run(TICKS_PER_SEASON * 3 - sim.tick + 2000);
    // Production happened; the village may well have eaten it already.
    expect(sim.producedTotals[Good.Vegetables] ?? 0).toBeGreaterThan(0);
  });

  it('the mill and bakery turn grain into bread', () => {
    const sim = makeSim('farm-bread');
    const stockpile = [...sim.buildings.values()][0];
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 60 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 30 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.WheatGrain, qty: 20 }, 1);
    const millSpot = placementNear(sim, BuildingType.Mill, stockpile.x, stockpile.y);
    const bakerySpot = placementNear(sim, BuildingType.Mill, stockpile.x + 5, stockpile.y + 5);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Mill, ...millSpot! }, 2);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Bakery, ...bakerySpot! }, 2);
    const granarySpot = placementNear(sim, BuildingType.Granary, stockpile.x - 5, stockpile.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Granary, ...granarySpot! }, 2);
    sim.run(3000);
    for (const b of sim.buildings.values()) {
      if (b.type === BuildingType.Mill || b.type === BuildingType.Bakery) {
        expect(b.built).toBe(true);
        sim.issue({ type: 'assignWorker', buildingId: b.id });
      }
    }
    sim.run(6000);
    expect(sim.producedTotals[Good.Flour] ?? 0).toBeGreaterThan(0);
    expect(sim.producedTotals[Good.Bread] ?? 0).toBeGreaterThan(0);
  });

  it('an ox speeds up ploughing', () => {
    const bySpeed: number[] = [];
    for (const withOx of [false, true]) {
      const sim = makeSim('farm-ox');
      setUpFarm(sim, Crop.Wheat);
      if (withOx) {
        const stockpile = [...sim.buildings.values()][0];
        const postSpot = placementNear(sim, BuildingType.HitchingPost, stockpile.x - 4, stockpile.y - 4);
        sim.issue({ type: 'placeBuilding', building: BuildingType.HitchingPost, ...postSpot! });
        sim.run(1500);
      }
      const field = [...sim.fields.values()][0];
      let ticks = 0;
      while (field.phase !== 'growing' && ticks < TICKS_PER_SEASON * 2) {
        sim.run(50);
        ticks += 50;
      }
      bySpeed.push(ticks);
    }
    expect(bySpeed[1]).toBeLessThan(bySpeed[0]);
  });

  it('backyard extensions trickle food into the granary', () => {
    const sim = makeSim('farm-backyard');
    const stockpile = [...sim.buildings.values()][0];
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 40 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 20 }, 1);
    const granarySpot = placementNear(sim, BuildingType.Granary, stockpile.x + 4, stockpile.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Granary, ...granarySpot! }, 1);
    const tiles: Array<{ x: number; y: number }> = [];
    for (let x = stockpile.x - 6; x <= stockpile.x + 8; x++) tiles.push({ x, y: stockpile.y + 4 });
    sim.issue({ type: 'paintRoad', kind: 1, tiles }, 1);
    sim.run(10);
    let placed = false;
    for (let x = stockpile.x - 6; x <= stockpile.x + 6 && !placed; x++) {
      if (sim.canPlacePlot(x, stockpile.y + 5, 3, 3)) {
        sim.issue({ type: 'placePlot', x, y: stockpile.y + 5, w: 3, h: 3 });
        placed = true;
      }
    }
    expect(placed).toBe(true);
    sim.run(4000); // house built, family moved in, granary built
    const plot = [...sim.plots.values()][0];
    sim.issue({ type: 'setPlotExtension', plotId: plot.id, extension: 'garden' });
    const before = sim.producedTotals[Good.Vegetables] ?? 0;
    sim.run(3000);
    expect(sim.producedTotals[Good.Vegetables] ?? 0).toBeGreaterThan(before);
  });

  it('the population eats from the granary', () => {
    const sim = makeSim('farm-eat');
    const stockpile = [...sim.buildings.values()][0];
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 20 }, 1);
    const granarySpot = placementNear(sim, BuildingType.Granary, stockpile.x + 4, stockpile.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Granary, ...granarySpot! }, 1);
    sim.run(3000);
    sim.issue({ type: 'debugAddGood', good: Good.Bread, qty: 50 });
    sim.run(10);
    const before = sim.granaryStats().totalFood;
    expect(before).toBe(50);
    sim.run(6000); // 5 sim minutes = 15 calendar days
    expect(sim.granaryStats().totalFood).toBeLessThan(before);
  });
});
