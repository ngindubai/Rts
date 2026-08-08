import { Simulation } from './sim/simulation';
import { BuildingType, BUILDING_DATA } from './data/buildingData';
import { RoadKind } from './sim/world';
import { Terrain, Deposit } from './sim/terrain';
import { Good } from './data/goodsData';
import { TrapKind, WallKind } from './data/castleData';
import { UnitType } from './data/unitData';
import { EngineType } from './data/siegeData';

/**
 * Scripted demo scenario for playtesting (?demo=1): draws roads and
 * plots, raises a woodcutter camp and quarry, and staffs them, all via
 * ordinary commands so replays stay valid. Returns a driver to call
 * once per frame, which staffs buildings as they complete.
 */
export function startDemo(sim: Simulation): () => void {
  // The demo lord opens with a full purse so the martial quarter can
  // put soldiers on the field within a minute of play.
  sim.purse = 600;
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

  // Farm district: farmhouse, granary, hitching post, and two fields.
  const farmSpot = findPlacementNear(sim, BuildingType.Farmhouse, { x: baseX - 8, y: baseY - 6 });
  if (farmSpot) sim.issue({ type: 'placeBuilding', building: BuildingType.Farmhouse, ...farmSpot }, 10);
  const granarySpot = findPlacementNear(sim, BuildingType.Granary, { x: baseX + 8, y: baseY });
  if (granarySpot) sim.issue({ type: 'placeBuilding', building: BuildingType.Granary, ...granarySpot }, 12);
  const postSpot = findPlacementNear(sim, BuildingType.HitchingPost, { x: baseX - 4, y: baseY - 4 });
  if (postSpot) sim.issue({ type: 'placeBuilding', building: BuildingType.HitchingPost, ...postSpot }, 14);

  // Martial quarter: the armoury now, the barracks once the village
  // footprint has settled (it is large and needs a real gap).
  const armourySpot = findPlacementNear(sim, BuildingType.Armoury, { x: baseX - 8, y: baseY + 2 });
  if (armourySpot) sim.issue({ type: 'placeBuilding', building: BuildingType.Armoury, ...armourySpot }, 26);

  // Town services: market, well, splitting block for firewood.
  const marketSpot = findPlacementNear(sim, BuildingType.MarketSquare, { x: baseX - 4, y: baseY + 8 });
  if (marketSpot) sim.issue({ type: 'placeBuilding', building: BuildingType.MarketSquare, ...marketSpot }, 18);
  const wellSpot = findPlacementNear(sim, BuildingType.Well, { x: baseX - 4, y: baseY + 6 });
  if (wellSpot) sim.issue({ type: 'placeBuilding', building: BuildingType.Well, ...wellSpot }, 20);
  const splitSpot = findPlacementNear(sim, BuildingType.SplittingBlock, { x: baseX + 8, y: baseY - 4 });
  if (splitSpot) sim.issue({ type: 'placeBuilding', building: BuildingType.SplittingBlock, ...splitSpot }, 22);
  const tradeSpot = findPlacementNear(sim, BuildingType.TradingPost, { x: baseX + 10, y: baseY + 6 });
  if (tradeSpot) sim.issue({ type: 'placeBuilding', building: BuildingType.TradingPost, ...tradeSpot }, 24);
  const smelterSpot = findPlacementNear(sim, BuildingType.Smelter, { x: baseX + 6, y: baseY - 6 });
  if (smelterSpot) sim.issue({ type: 'placeBuilding', building: BuildingType.Smelter, ...smelterSpot }, 30);
  // Staff production buildings as they finish; ids come from observed
  // state so the script survives placement rejections. Fields are
  // placed once the village footprint has settled, so their ground is
  // validated against the real layout.
  const staffed = new Set<number>();
  let fieldsPlaced = false;
  let routeOpened = false;
  let castleBuilt = false;
  let troopsRaised = false;
  let barracksPlaced = false;
  let siegeRaised = false;
  return () => {
    if (!siegeRaised && sim.tick > 150) {
      siegeRaised = true;
      const spot = findPlacementNear(sim, BuildingType.SiegeWorkshop, { x: baseX + 12, y: baseY - 8 });
      if (spot) sim.issue({ type: 'placeBuilding', building: BuildingType.SiegeWorkshop, ...spot });
    }
    if (!barracksPlaced && sim.tick > 90) {
      barracksPlaced = true;
      const spot = findPlacementNear(sim, BuildingType.Barracks, { x: baseX - 2, y: baseY - 6 });
      if (spot) sim.issue({ type: 'placeBuilding', building: BuildingType.Barracks, ...spot });
    }
    if (!troopsRaised && sim.tick > 400) {
      const hasBarracks = [...sim.buildings.values()].some((b) => b.type === BuildingType.Barracks && b.built);
      if (hasBarracks) {
        troopsRaised = true;
        sim.issue({ type: 'debugAddGood', good: Good.Spear, qty: 6 });
        sim.issue({ type: 'debugAddGood', good: Good.Bow, qty: 6 });
        sim.issue({ type: 'debugAddGood', good: Good.Sword, qty: 3 });
        sim.issue({ type: 'debugAddGood', good: Good.MetalArmour, qty: 3 });
        for (let i = 0; i < 4; i++) sim.issue({ type: 'recruit', unit: UnitType.Spearman }, sim.tick + 10 + i * 20);
        for (let i = 0; i < 4; i++) sim.issue({ type: 'recruit', unit: UnitType.Archer }, sim.tick + 100 + i * 20);
        for (let i = 0; i < 2; i++) sim.issue({ type: 'recruit', unit: UnitType.Swordsman }, sim.tick + 200 + i * 20);
        // A siege train to show the engines off, once the workshop stands.
        sim.issue({ type: 'debugAddGood', good: Good.Planks, qty: 40 }, sim.tick + 300);
        for (let i = 0; i < 2; i++) sim.issue({ type: 'recruit', unit: UnitType.Engineer }, sim.tick + 320 + i * 20);
        sim.issue({ type: 'buildEngine', engine: EngineType.Catapult }, sim.tick + 460);
        for (let i = 0; i < 2; i++) sim.issue({ type: 'recruit', unit: UnitType.Engineer }, sim.tick + 500 + i * 20);
        sim.issue({ type: 'buildEngine', engine: EngineType.BatteringRam }, sim.tick + 640);
      }
    }
    if (!castleBuilt && sim.tick > 60) {
      castleBuilt = true;
      buildDemoCastle(sim, baseX, baseY);
    }
    if (!routeOpened) {
      for (const b of sim.buildings.values()) {
        if (b.type === BuildingType.TradingPost && b.built) {
          routeOpened = true;
          sim.issue({ type: 'establishRoute', good: Good.Timber });
          sim.issue({ type: 'setTradeRule', good: Good.Timber, mode: 'export', min: 0, max: 15 });
          break;
        }
      }
    }
    if (!fieldsPlaced && sim.tick > 30) {
      fieldsPlaced = true;
      const spots: Array<{ x: number; y: number }> = [];
      for (let r = 4; r < 30 && spots.length < 2; r++) {
        for (let dy = -r; dy <= r && spots.length < 2; dy++) {
          for (let dx = -r; dx <= r && spots.length < 2; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const x = baseX + dx;
            const y = baseY + dy;
            if (sim.canPlaceField(x, y, 5, 4) && !spots.some((s) => Math.abs(s.x - x) + Math.abs(s.y - y) < 8)) {
              spots.push({ x, y });
            }
          }
        }
      }
      for (const spot of spots) sim.issue({ type: 'placeField', ...spot, w: 5, h: 4 });
    }
    for (const b of sim.buildings.values()) {
      const def = BUILDING_DATA[b.type];
      const staffable = def.kind === 'production' || def.kind === 'processing' || def.kind === 'farm';
      if (staffable && b.built && b.workerHouseholdId === null && !staffed.has(b.id)) {
        staffed.add(b.id);
        sim.issue({ type: 'assignWorker', buildingId: b.id });
      }
    }
  };
}

/**
 * A small stone circuit around the village core with a gatehouse on the
 * main street, corner towers, a moat stretch and a killing pit, so the
 * castle kit is visible at a glance in playtests.
 */
function buildDemoCastle(sim: Simulation, baseX: number, baseY: number): void {
  sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 300 });
  sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 200 });
  sim.issue({ type: 'debugAddGood', good: Good.Pitch, qty: 20 });

  const half = 9;
  const left = baseX - half;
  const right = baseX + half;
  const top = baseY - half;
  const bottom = baseY + half;
  const ring: Array<{ x: number; y: number }> = [];
  for (let x = left; x <= right; x++) ring.push({ x, y: top }, { x, y: bottom });
  for (let y = top + 1; y < bottom; y++) ring.push({ x: left, y }, { x: right, y });

  // The main street runs east along y = baseY + 4; leave a gate there.
  const gateY = baseY + 4;
  const gateTiles = ring.filter((t) => t.x === right && Math.abs(t.y - gateY) <= 1);
  const wallTiles = ring.filter((t) => !gateTiles.some((g) => g.x === t.x && g.y === t.y));

  sim.issue({ type: 'buildWalls', kind: WallKind.Stone, tiles: wallTiles });
  sim.issue({ type: 'crenellate', tiles: wallTiles });
  sim.issue({ type: 'placeBuilding', building: BuildingType.SmallGatehouse, x: right, y: gateY - 1 });

  // Corner towers just inside the circuit.
  sim.issue({ type: 'placeBuilding', building: BuildingType.RoundTower, x: left + 1, y: top + 1 });
  sim.issue({ type: 'placeBuilding', building: BuildingType.SquareTower, x: right - 3, y: top + 1 });
  sim.issue({ type: 'placeBuilding', building: BuildingType.DefenceTurret, x: left + 1, y: bottom - 2 });

  // Stairs up to the wall walk, a moat stretch and a hidden pit.
  sim.issue({ type: 'buildWalls', kind: WallKind.Stairs, tiles: [{ x: left + 1, y: baseY }] });
  const moat: Array<{ x: number; y: number }> = [];
  for (let y = top + 2; y <= top + 8; y++) moat.push({ x: left - 2, y });
  sim.issue({ type: 'designateMoat', tiles: moat });
  sim.issue({ type: 'placeTrap', kind: TrapKind.KillingPit, tiles: [{ x: right + 2, y: gateY }] });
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
