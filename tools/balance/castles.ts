import { Simulation } from '../../src/sim/simulation';
import { makeArena } from './arena';
import { WallKind } from '../../src/data/castleData';
import { BuildingType } from '../../src/data/buildingData';
import { UnitType } from '../../src/data/unitData';
import { EngineType, ENGINES } from '../../src/data/siegeData';

/**
 * Three reference castles for the siege scenarios. Each is built on a
 * blank arena so the only variable is the fortification and the force
 * sent against it.
 */

export type CastleName = 'palisade' | 'stoneCircuit' | 'highCitadel';

export interface CastleSpec {
  name: string;
  description: string;
  /** Purse gold an attacker should reasonably need to crack it. */
  expectedAssaultGold: number;
  /** The siege should finish inside this many seconds. */
  timeBandSeconds: [number, number];
}

export const CASTLES: Record<CastleName, CastleSpec> = {
  palisade: {
    name: 'Palisade ring',
    description: 'A timber ring with a wooden gate and two spearmen. A ram or a torch will do.',
    expectedAssaultGold: 220,
    timeBandSeconds: [5, 90],
  },
  stoneCircuit: {
    name: 'Stone circuit',
    description: 'Crenellated stone with a gatehouse and archers on the wall. Needs engines.',
    expectedAssaultGold: 700,
    timeBandSeconds: [10, 200],
  },
  highCitadel: {
    name: 'High citadel',
    description: 'High crenellated stone, a moat, towers and a full garrison. Needs a real siege train.',
    expectedAssaultGold: 1200,
    timeBandSeconds: [15, 260],
  },
};

export interface BuiltCastle {
  sim: Simulation;
  /** Centre of the enclosure. */
  cx: number;
  cy: number;
  /** Half-width of the ring. */
  half: number;
  /** Wall tiles the ring is made of. */
  wallTiles: number[];
  /** The keep the attacker must destroy to take the castle. */
  keepId: number;
}

/** Raises one of the reference castles on a fresh arena. */
export function buildCastle(seed: string, which: CastleName): BuiltCastle {
  const sim = makeArena(`castle-${which}-${seed}`);
  const cx = 50;
  const cy = 50;
  const half = which === 'highCitadel' ? 9 : 7;
  const kind =
    which === 'palisade' ? WallKind.Palisade : which === 'stoneCircuit' ? WallKind.Stone : WallKind.HighStone;

  const wallTiles: number[] = [];
  const ring: Array<{ x: number; y: number }> = [];
  for (let x = cx - half; x <= cx + half; x++) ring.push({ x, y: cy - half }, { x, y: cy + half });
  for (let y = cy - half + 1; y < cy + half; y++) ring.push({ x: cx - half, y }, { x: cx + half, y });

  // A gap on the east face for the gate.
  const gateY = cy;
  for (const t of ring) {
    if (t.x === cx + half && Math.abs(t.y - gateY) <= 1) continue;
    const idx = sim.world.idx(t.x, t.y);
    sim.world.walls[idx] = kind;
    if (which !== 'palisade') sim.world.crenellated[idx] = 1;
    wallTiles.push(idx);
  }

  // Stairs on the west face so the garrison can climb.
  sim.world.walls[sim.world.idx(cx - half, cy)] = WallKind.Stairs;

  // The gate itself.
  if (which === 'palisade') {
    sim.world.walls[sim.world.idx(cx + half, gateY)] = WallKind.WoodenGate;
  } else {
    const gate = sim.createBuilding(BuildingType.SmallGatehouse, cx + half, gateY - 1, true);
    for (let ty = gate.y; ty < gate.y + gate.h; ty++) {
      for (let tx = gate.x; tx < gate.x + gate.w; tx++) sim.world.gateState[sim.world.idx(tx, ty)] = 1;
    }
  }

  // A moat outside the citadel's western face.
  if (which === 'highCitadel') {
    for (let y = cy - half + 1; y < cy + half; y++) {
      sim.world.moat[sim.world.idx(cx - half - 2, y)] = 2;
    }
    sim.createBuilding(BuildingType.RoundTower, cx - half + 1, cy - half + 1, true);
    sim.createBuilding(BuildingType.RoundTower, cx + half - 3, cy + half - 3, true);
  }

  // The keep: a stockpile standing in for the lord's hall.
  const keep = sim.createBuilding(BuildingType.Stockpile, cx - 1, cy - 1, true);

  // The garrison, standing on the wall where it can.
  const garrison: Array<[UnitType, number]> =
    which === 'palisade'
      ? [[UnitType.Spearman, 2]]
      : which === 'stoneCircuit'
        ? [
            [UnitType.Archer, 4],
            [UnitType.Spearman, 2],
          ]
        : [
            [UnitType.Archer, 6],
            [UnitType.Crossbowman, 3],
            [UnitType.Pikeman, 3],
          ];
  let placed = 0;
  for (const [type, count] of garrison) {
    for (let i = 0; i < count; i++) {
      const tile = wallTiles[(placed * 3 + 5) % wallTiles.length];
      const unit = sim.spawnUnit(type, 1, cx, cy, false, null);
      // Put ranged troops on the wall itself; foot inside the yard.
      if (type === UnitType.Archer || type === UnitType.Crossbowman) {
        unit.x = tile % sim.world.width;
        unit.y = (tile / sim.world.width) | 0;
      } else {
        unit.x = cx + (i % 3) - 1;
        unit.y = cy + 2;
      }
      unit.px = unit.x;
      unit.py = unit.y;
      unit.stance = 'standGround';
      placed++;
    }
  }

  return { sim, cx, cy, half, wallTiles, keepId: keep.id };
}

export interface AssaultPlan {
  gold: number;
  engines: Array<[EngineType, number]>;
  troops: Array<[UnitType, number]>;
}

/** The nearest wall tile still standing, within an engine's reach. */
function nearestStandingWall(castle: BuiltCastle, x: number, y: number): number {
  const { sim } = castle;
  let best = -1;
  let bestDist = Infinity;
  for (const idx of castle.wallTiles) {
    if (sim.world.walls[idx] === WallKind.None) continue;
    const tx = idx % sim.world.width;
    const ty = (idx / sim.world.width) | 0;
    const d = Math.hypot(tx - x, ty - y);
    if (d < bestDist) {
      bestDist = d;
      best = idx;
    }
  }
  // Only worth shooting at if the engine can actually reach it.
  return bestDist <= 24 ? best : -1;
}

/**
 * Deploys an attacking force west of the castle and drives it at the
 * wall. Returns the tick at which the keep fell, or null if it held.
 */
export function runAssault(castle: BuiltCastle, plan: AssaultPlan, maxSeconds: number): number | null {
  const { sim, cx, cy, half } = castle;
  const stagingX = cx - half - 6;

  // Engineers first, so engines have crews to claim.
  let engineersNeeded = 0;
  for (const [, count] of plan.engines) engineersNeeded += count * 2;
  for (let i = 0; i < engineersNeeded; i++) {
    sim.spawnUnit(UnitType.Engineer, 0, stagingX - 2, cy - 3 + (i % 6), false, null);
  }

  // Each engine sets up at its own standoff: a trebuchet works from
  // beyond bowshot, a ram must brave the approach. Placing them all in
  // one line would simply feed the crews to the wall's archers.
  const engines = [];
  for (const [type, count] of plan.engines) {
    const def = ENGINES[type];
    const standoff = def.range > 0 ? Math.max(3, def.range - 2) : 2;
    for (let i = 0; i < count; i++) {
      engines.push(sim.spawnEngine(type, 0, cx - half - standoff, cy - 2 + i * 2));
    }
  }

  const troops = [];
  let slot = 0;
  for (const [type, count] of plan.troops) {
    for (let i = 0; i < count; i++) {
      troops.push(sim.spawnUnit(type, 0, stagingX - 4 - Math.floor(slot / 6), cy - 3 + (slot % 6), false, null));
      slot++;
    }
  }

  // Engines batter the west wall; troops advance behind them.
  const targetWall = sim.world.idx(cx - half, cy - 2);
  for (const engine of engines) {
    engine.order = { kind: 'attackWall', tileIdx: targetWall };
  }
  // Rally on open ground inside the walls, not on the keep itself: a
  // path onto an occupied tile fails, and the men would stand in the
  // open being shot while they wait for an order they can obey.
  const rally = sim.findWalkableNear(cx + 2, cy + 2);
  for (const unit of troops) {
    unit.stance = 'aggressive';
    unit.order = { kind: 'move', tx: rally.x, ty: rally.y, attackMove: true };
  }

  const maxTicks = maxSeconds * 20;
  for (let t = 0; t < maxTicks; t++) {
    sim.step();
    if (!sim.buildings.has(castle.keepId)) return t;
    // Once the wall is down, order the troops through the breach. They
    // fight their way in rather than walking past the garrison to hack
    // at the keep, and only turn on the keep once the walls are clear.
    if (t % 100 === 0) {
      const breached = sim.world.walls[targetWall] === WallKind.None;
      let defendersLeft = 0;
      for (const unit of sim.units.values()) {
        if (unit.faction === 1 && unit.hp > 0 && unit.order.kind !== 'rout') defendersLeft++;
      }
      for (const unit of sim.units.values()) {
        if (unit.faction !== 0 || unit.order.kind === 'rout') continue;
        if (!breached || unit.order.kind !== 'idle') continue;
        if (defendersLeft > 0) {
          unit.order = { kind: 'move', tx: rally.x, ty: rally.y, attackMove: true };
        } else {
          unit.order = { kind: 'attackBuilding', buildingId: castle.keepId };
        }
        unit.path = null;
      }
      // Engines that have finished their wall widen the breach, then
      // turn on the keep once there is nothing left to knock down in
      // reach. A besieger does not stop at a single gap.
      let gap = 0;
      for (const idx of castle.wallTiles) {
        if (sim.world.walls[idx] === WallKind.None) gap++;
      }
      for (const engine of sim.siegeEngines.values()) {
        const done = engine.order.kind === 'idle' || (engine.order.kind === 'attackWall' && breached);
        if (!done) continue;
        // Only the stone-throwers widen a breach; a ram's business is
        // the gate and then whatever stands behind it.
        const widens = ENGINES[engine.type].arcs && gap < 3;
        const next = widens ? nearestStandingWall(castle, engine.x, engine.y) : -1;
        if (next !== -1) engine.order = { kind: 'attackWall', tileIdx: next };
        else engine.order = { kind: 'attackBuilding', buildingId: castle.keepId };
      }
    }
  }
  return null;
}
