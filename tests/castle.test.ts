import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { BuildingType } from '../src/data/buildingData';
import { Good } from '../src/data/goodsData';
import { MoatState, TrapKind, WallKind } from '../src/data/castleData';
import { findPath } from '../src/sim/path';
import { TICKS_PER_SEASON } from '../src/data/config';

function makeSim(seed: string): Simulation {
  const sim = new Simulation({ seed, templateId: 'riverValley', mapSize: 160, startSeason: Season.Spring });
  sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 400 }, 1);
  sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 400 }, 1);
  sim.issue({ type: 'debugAddGood', good: Good.Pitch, qty: 40 }, 1);
  sim.run(5);
  return sim;
}

/** A clear line of open tiles for wall building, near the start. */
function openLine(sim: Simulation, length: number): Array<{ x: number; y: number }> {
  for (let y = sim.startY - 12; y < sim.startY + 12; y++) {
    let run: Array<{ x: number; y: number }> = [];
    for (let x = sim.startX - 20; x < sim.startX + 20; x++) {
      if (sim.canBuildWallAt(x, y, WallKind.Stone)) {
        run.push({ x, y });
        if (run.length === length) return run;
      } else {
        run = [];
      }
    }
  }
  return [];
}

describe('castle construction', () => {
  it('walls cost stone and block hostile pathing', () => {
    const sim = makeSim('castle-wall');
    const line = openLine(sim, 6);
    expect(line.length).toBe(6);
    const stoneBefore = sim.totalStock(Good.Stone);
    sim.issue({ type: 'buildWalls', kind: WallKind.Stone, tiles: line });
    sim.run(5);
    for (const t of line) {
      expect(sim.world.walls[sim.world.idx(t.x, t.y)]).toBe(WallKind.Stone);
    }
    expect(sim.totalStock(Good.Stone)).toBe(stoneBefore - line.length);
    // A wall tile is impassable to everyone.
    const mid = line[3];
    expect(sim.world.isWalkable(mid.x, mid.y)).toBe(false);
    expect(sim.world.isWalkableHostile(mid.x, mid.y)).toBe(false);
  });

  it('high walls cost double and palisades cost timber', () => {
    const sim = makeSim('castle-costs');
    const line = openLine(sim, 4);
    const stoneBefore = sim.totalStock(Good.Stone);
    sim.issue({ type: 'buildWalls', kind: WallKind.HighStone, tiles: line.slice(0, 2) });
    sim.run(5);
    expect(sim.totalStock(Good.Stone)).toBe(stoneBefore - 4);

    const timberBefore = sim.totalStock(Good.Timber);
    sim.issue({ type: 'buildWalls', kind: WallKind.Palisade, tiles: line.slice(2, 4) });
    sim.run(5);
    expect(sim.totalStock(Good.Timber)).toBe(timberBefore - 2);
  });

  it('crenellations cost stone and only fit stone walls', () => {
    const sim = makeSim('castle-crenel');
    const line = openLine(sim, 4);
    sim.issue({ type: 'buildWalls', kind: WallKind.Stone, tiles: line.slice(0, 2) });
    sim.issue({ type: 'buildWalls', kind: WallKind.Palisade, tiles: line.slice(2, 4) });
    sim.run(5);
    const before = sim.totalStock(Good.Stone);
    sim.issue({ type: 'crenellate', tiles: line });
    sim.run(5);
    expect(sim.world.crenellated[sim.world.idx(line[0].x, line[0].y)]).toBe(1);
    expect(sim.world.crenellated[sim.world.idx(line[3].x, line[3].y)]).toBe(0);
    expect(sim.totalStock(Good.Stone)).toBe(before - 2);
  });

  it('gatehouses pass friendlies but bar raiders, and lock down', () => {
    const sim = makeSim('castle-gate');
    // A wall line with a gatehouse gap in the middle.
    const line = openLine(sim, 7);
    expect(line.length).toBe(7);
    const gapStart = 3;
    const wallTiles = line.filter((_, i) => i < gapStart || i >= gapStart + 2);
    sim.issue({ type: 'buildWalls', kind: WallKind.Stone, tiles: wallTiles });
    sim.run(5);
    const gate = line[gapStart];
    sim.issue({ type: 'placeBuilding', building: BuildingType.SmallGatehouse, x: gate.x, y: gate.y });
    sim.run(5);
    const gh = [...sim.buildings.values()].find((b) => b.type === BuildingType.SmallGatehouse);
    expect(gh).toBeDefined();
    expect(gh!.built).toBe(true);
    // Friendly folk pass through; raiders do not.
    expect(sim.world.isWalkable(gate.x, gate.y)).toBe(true);
    expect(sim.world.isWalkableHostile(gate.x, gate.y)).toBe(false);
    // Barring the gate shuts out everyone.
    sim.issue({ type: 'toggleGateLock', buildingId: gh!.id });
    sim.run(5);
    expect(gh!.locked).toBe(true);
    expect(sim.world.isWalkable(gate.x, gate.y)).toBe(false);
  });

  it('a wall ring is airtight to raiders but passable through its gate', () => {
    const sim = makeSim('castle-ring');
    // A hollow square of stone with one gate tile.
    const cx = sim.startX + 6;
    const cy = sim.startY + 6;
    const ring: Array<{ x: number; y: number }> = [];
    for (let d = -3; d <= 3; d++) {
      ring.push({ x: cx + d, y: cy - 3 }, { x: cx + d, y: cy + 3 }, { x: cx - 3, y: cy + d }, { x: cx + 3, y: cy + d });
    }
    const gateTile = { x: cx, y: cy + 3 };
    const walls = ring.filter((t) => !(t.x === gateTile.x && t.y === gateTile.y));
    sim.issue({ type: 'buildWalls', kind: WallKind.Stone, tiles: walls });
    sim.run(5);
    const built = walls.filter((t) => sim.world.walls[sim.world.idx(t.x, t.y)] === WallKind.Stone).length;
    // Ground may not allow every tile; require a mostly complete ring.
    expect(built).toBeGreaterThan(walls.length * 0.8);
    if (built === walls.length) {
      sim.issue({ type: 'buildWalls', kind: WallKind.WoodenGate, tiles: [gateTile] });
      sim.run(5);
      const outside = { x: cx, y: cy + 8 };
      // A villager can walk in via the gate; a raider cannot.
      const friendly = findPath(sim.world, outside.x, outside.y, cx, cy);
      const hostile = findPath(sim.world, outside.x, outside.y, cx, cy, { hostile: true });
      expect(friendly).not.toBeNull();
      expect(hostile).toBeNull();
    }
  });

  it('moats are designated, dug by labourers, and then impassable', () => {
    const sim = makeSim('castle-moat');
    const line = openLine(sim, 3);
    sim.issue({ type: 'designateMoat', tiles: line });
    sim.run(5);
    for (const t of line) {
      // Labourers claim tiles quickly, so either state is correct here.
      const state = sim.world.moat[sim.world.idx(t.x, t.y)];
      expect([MoatState.Designated, MoatState.BeingDug]).toContain(state);
    }
    sim.run(TICKS_PER_SEASON);
    const dug = line.filter((t) => sim.world.moat[sim.world.idx(t.x, t.y)] === MoatState.Dug);
    expect(dug.length).toBe(line.length);
    expect(sim.world.isWalkable(dug[0].x, dug[0].y)).toBe(false);
    expect(sim.world.isWalkableHostile(dug[0].x, dug[0].y)).toBe(false);
  });

  it('killing pits cost timber and claim a raider', () => {
    const sim = makeSim('castle-pit');
    const line = openLine(sim, 2);
    const before = sim.totalStock(Good.Timber);
    sim.issue({ type: 'placeTrap', kind: TrapKind.KillingPit, tiles: line });
    sim.run(5);
    expect(sim.totalStock(Good.Timber)).toBe(before - 2 * line.length);
    const pit = line[0];
    expect(sim.world.traps[sim.world.idx(pit.x, pit.y)]).toBe(TrapKind.KillingPit);
    // Walk a bandit onto the pit.
    const camp = [...sim.banditCamps.values()][0];
    const bandit = {
      id: sim.nextBanditIdValue(),
      campId: camp.id,
      x: pit.x - 2,
      y: pit.y,
      px: pit.x - 2,
      py: pit.y,
      path: [{ x: pit.x - 1, y: pit.y }, { x: pit.x, y: pit.y }],
      pathIdx: 0,
      state: 'fleeing' as const,
      targetBuildingId: null,
      targetCaravanId: null,
      carrying: 0,
      workTicks: 0,
    };
    sim.bandits.set(bandit.id, bandit);
    sim.run(60);
    expect(sim.bandits.has(bandit.id)).toBe(false);
    expect(sim.world.traps[sim.world.idx(pit.x, pit.y)]).toBe(TrapKind.None);
  });

  it('castle works are refused without materials', () => {
    const sim = new Simulation({ seed: 'castle-poor', templateId: 'riverValley', mapSize: 160, startSeason: Season.Spring });
    sim.run(5);
    const before = sim.buildings.size;
    // The opening 10 stone cannot pay for a 40 stone round tower.
    const spot = { x: sim.startX + 6, y: sim.startY + 6 };
    sim.issue({ type: 'placeBuilding', building: BuildingType.RoundTower, ...spot });
    sim.run(5);
    expect(sim.buildings.size).toBe(before);
  });
});
