import { Simulation } from './sim/simulation';
import { BuildingType, BUILDING_DATA } from './data/buildingData';
import { RoadKind } from './sim/world';
import { Terrain, Deposit } from './sim/terrain';

/**
 * Scripted demo scenario for playtesting (?demo=1): draws roads and
 * plots, raises a woodcutter camp and quarry, and staffs them, all via
 * ordinary commands so replays stay valid. Returns a driver to call
 * once per frame, which staffs buildings as they complete.
 */
export function startDemo(sim: Simulation): () => void {
  const stockpile = [...sim.buildings.values()][0];
  const baseX = stockpile ? stockpile.x : sim.startX;
  const baseY = stockpile ? stockpile.y : sim.startY;

  // A main street south of the stockpile, and a side lane.
  const roadTiles: Array<{ x: number; y: number }> = [];
  for (let x = baseX - 10; x <= baseX + 14; x++) roadTiles.push({ x, y: baseY + 4 });
  for (let y = baseY - 4; y <= baseY + 4; y++) roadTiles.push({ x: baseX + 4, y });
  sim.issue({ type: 'paintRoad', kind: RoadKind.Dirt, tiles: roadTiles }, 2);

  // Three plots along the north side of the street.
  for (let i = 0; i < 3; i++) {
    sim.issue({ type: 'placePlot', x: baseX - 8 + i * 4, y: baseY + 5, w: 3, h: 3 }, 4);
  }

  // A woodcutter camp beside the nearest forest.
  const campSpot = findPlacementNear(sim, BuildingType.WoodcutterCamp, nearestTerrain(sim, Terrain.Forest));
  if (campSpot) sim.issue({ type: 'placeBuilding', building: BuildingType.WoodcutterCamp, ...campSpot }, 6);

  // A quarry beside the nearest stone deposit.
  const quarrySpot = findPlacementNear(sim, BuildingType.Quarry, nearestDeposit(sim, Deposit.Stone));
  if (quarrySpot) sim.issue({ type: 'placeBuilding', building: BuildingType.Quarry, ...quarrySpot }, 8);

  // Staff production buildings as they finish; ids come from observed
  // state so the script survives placement rejections.
  const staffed = new Set<number>();
  return () => {
    for (const b of sim.buildings.values()) {
      const def = BUILDING_DATA[b.type];
      if (def.kind === 'production' && b.built && b.workerHouseholdId === null && !staffed.has(b.id)) {
        staffed.add(b.id);
        sim.issue({ type: 'assignWorker', buildingId: b.id });
      }
    }
  };
}

function nearestTerrain(sim: Simulation, terrain: Terrain): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestDist = Infinity;
  for (let y = 0; y < sim.world.height; y++) {
    for (let x = 0; x < sim.world.width; x++) {
      if (sim.world.terrainAt(x, y) !== terrain) continue;
      if (terrain === Terrain.Forest && sim.world.trees[sim.world.idx(x, y)] === 0) continue;
      const d = (x - sim.startX) ** 2 + (y - sim.startY) ** 2;
      if (d < bestDist) {
        bestDist = d;
        best = { x, y };
      }
    }
  }
  return best;
}

function nearestDeposit(sim: Simulation, kind: Deposit): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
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

export function findPlacementNear(
  sim: Simulation,
  type: BuildingType,
  near: { x: number; y: number } | null,
): { x: number; y: number } | null {
  if (!near) return null;
  const def = BUILDING_DATA[type];
  for (let r = 0; r < 20; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = near.x + dx - (def.w >> 1);
        const y = near.y + dy - (def.h >> 1);
        if (sim.canPlaceBuilding(type, x, y)) return { x, y };
      }
    }
  }
  return null;
}
