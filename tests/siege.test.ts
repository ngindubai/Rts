import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { makeArena } from '../tools/balance/arena';
import { buildCastle, CASTLES, runAssault } from '../tools/balance/castles';
import { BuildingType } from '../src/data/buildingData';
import { Good } from '../src/data/goodsData';
import { UnitType } from '../src/data/unitData';
import { EngineType, ENGINES } from '../src/data/siegeData';
import { TrapKind, WallKind } from '../src/data/castleData';
import { findPath } from '../src/sim/path';
import { TICKS_PER_SECOND } from '../src/data/config';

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

/** A short stretch of wall in an arena, for the breaching tests. */
function wallLine(sim: Simulation, cx: number, cy: number, length: number, kind = WallKind.Stone): number[] {
  const tiles: number[] = [];
  for (let i = 0; i < length; i++) {
    const idx = sim.world.idx(cx, cy + i);
    sim.world.walls[idx] = kind;
    tiles.push(idx);
  }
  return tiles;
}

describe('siege engines', () => {
  it('the workshop builds engines for purse gold and planks', () => {
    const sim = makeSim('siege-build');
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 60 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Planks, qty: 40 }, 1);
    sim.run(5);
    const stockpile = [...sim.buildings.values()][0];
    const spot = placementNear(sim, BuildingType.SiegeWorkshop, stockpile.x, stockpile.y);
    sim.issue({ type: 'placeBuilding', building: BuildingType.SiegeWorkshop, ...spot! });
    sim.run(4000);
    expect([...sim.buildings.values()].some((b) => b.type === BuildingType.SiegeWorkshop && b.built)).toBe(true);

    sim.purse = 400;
    // Engines need engineers to crew them.
    for (let i = 0; i < 2; i++) sim.spawnUnit(UnitType.Engineer, 0, sim.startX, sim.startY, false, null);
    const planksBefore = sim.totalStock(Good.Planks);
    sim.issue({ type: 'buildEngine', engine: EngineType.BatteringRam });
    sim.run(10);
    expect(sim.purse).toBeLessThan(400);
    expect(sim.totalStock(Good.Planks)).toBeLessThan(planksBefore);
    sim.run(ENGINES[EngineType.BatteringRam].buildSeconds * TICKS_PER_SECOND + 40);
    expect(sim.siegeEngines.size).toBe(1);
    const engine = [...sim.siegeEngines.values()][0];
    expect(engine.crewIds.length).toBe(ENGINES[EngineType.BatteringRam].crew);
  });

  it('engines are refused without a workshop, gold, planks or engineers', () => {
    const sim = makeSim('siege-refused');
    sim.purse = 1000;
    sim.issue({ type: 'debugAddGood', good: Good.Planks, qty: 40 }, 1);
    sim.run(5);
    sim.issue({ type: 'buildEngine', engine: EngineType.Trebuchet });
    sim.run(60);
    expect(sim.engineQueue.length).toBe(0);
    expect(sim.siegeEngines.size).toBe(0);
  });

  it('a trebuchet brings a wall down from beyond bowshot', () => {
    const sim = makeArena('siege-treb');
    const tiles = wallLine(sim, 40, 30, 4);
    for (let i = 0; i < 2; i++) sim.spawnUnit(UnitType.Engineer, 0, 20, 32, false, null);
    const treb = sim.spawnEngine(EngineType.Trebuchet, 0, 22, 32);
    expect(treb.crewIds.length).toBe(2);
    treb.order = { kind: 'attackWall', tileIdx: tiles[1] };
    sim.run(90 * TICKS_PER_SECOND);
    expect(sim.world.walls[tiles[1]]).toBe(WallKind.None);
  });

  it('a ram splinters a gatehouse but barely scratches a wall', () => {
    const gateHp = (() => {
      const sim = makeArena('siege-ram-gate');
      const gate = sim.createBuilding(BuildingType.SmallGatehouse, 40, 30, true);
      for (let i = 0; i < 2; i++) sim.spawnUnit(UnitType.Engineer, 0, 36, 31, false, null);
      const ram = sim.spawnEngine(EngineType.BatteringRam, 0, 37, 31);
      ram.order = { kind: 'attackBuilding', buildingId: gate.id };
      sim.run(120 * TICKS_PER_SECOND);
      return sim.buildings.has(gate.id);
    })();
    expect(gateHp).toBe(false); // the gate is down

    const sim = makeArena('siege-ram-wall');
    const tiles = wallLine(sim, 40, 30, 3, WallKind.HighStone);
    for (let i = 0; i < 2; i++) sim.spawnUnit(UnitType.Engineer, 0, 36, 31, false, null);
    const ram = sim.spawnEngine(EngineType.BatteringRam, 0, 37, 31);
    ram.order = { kind: 'attackWall', tileIdx: tiles[1] };
    sim.run(120 * TICKS_PER_SECOND);
    // A ram is the wrong tool for a wall face; it should still stand.
    expect(sim.world.walls[tiles[1]]).toBe(WallKind.HighStone);
  });
});

describe('breaching a wall', () => {
  it('a tunneller collapses a stretch of wall from beneath', () => {
    const sim = makeArena('siege-tunnel');
    const tiles = wallLine(sim, 40, 30, 5);
    const digger = sim.spawnUnit(UnitType.Tunneller, 0, 38, 32, false, null);
    sim.issue({ type: 'digTunnel', unitIds: [digger.id], x: 40, y: 32 });
    sim.run(40 * TICKS_PER_SECOND);
    // The target and its neighbours have come down.
    expect(sim.world.walls[tiles[2]]).toBe(WallKind.None);
    expect(sim.world.walls[tiles[1]]).toBe(WallKind.None);
  });

  it('a ladderman opens a way onto the wall top', () => {
    const sim = makeArena('siege-ladder');
    const tiles = wallLine(sim, 40, 30, 5);
    const climbTile = tiles[2];
    // No way up before the ladder.
    expect(sim.world.isWallAccess(40, 32)).toBe(false);
    const ladderman = sim.spawnUnit(UnitType.Ladderman, 0, 39, 32, false, null);
    ladderman.x = 39;
    ladderman.y = 32;
    sim.issue({ type: 'placeLadder', unitIds: [ladderman.id] });
    sim.run(10 * TICKS_PER_SECOND);
    expect(sim.ladders.size).toBe(1);
    expect(sim.world.isWallAccess(40, 32)).toBe(true);
    // And a soldier can now walk from the ground onto the wall.
    const path = findPath(sim.world, 36, 32, climbTile % sim.world.width, (climbTile / sim.world.width) | 0, {
      garrison: true,
    });
    expect(path).not.toBeNull();
  });

  it('the wall top is unreachable without stairs, a ladder or a tower', () => {
    const sim = makeArena('siege-nostairs');
    const tiles = wallLine(sim, 40, 30, 5);
    const target = tiles[2];
    const path = findPath(sim.world, 36, 32, target % sim.world.width, (target / sim.world.width) | 0, {
      garrison: true,
    });
    expect(path).toBeNull();
  });

  it('stairs let the defender climb their own wall', () => {
    const sim = makeArena('siege-stairs');
    const tiles = wallLine(sim, 40, 30, 5);
    sim.world.walls[sim.world.idx(40, 30)] = WallKind.Stairs;
    const target = tiles[3];
    const path = findPath(sim.world, 38, 30, target % sim.world.width, (target / sim.world.width) | 0, {
      garrison: true,
    });
    expect(path).not.toBeNull();
  });

  it('a siege tower opens a way up when it reaches the wall', () => {
    const sim = makeArena('siege-tower');
    const tiles = wallLine(sim, 40, 30, 5);
    for (let i = 0; i < 2; i++) sim.spawnUnit(UnitType.Engineer, 0, 34, 32, false, null);
    const tower = sim.spawnEngine(EngineType.SiegeTower, 0, 34, 32);
    tower.order = { kind: 'assault', tileIdx: tiles[2] };
    sim.run(60 * TICKS_PER_SECOND);
    expect(sim.world.wallAccess[tiles[2]]).toBe(1);
  });

  it('an assassin prises a gatehouse open for his own side', () => {
    const sim = makeArena('siege-assassin');
    const gate = sim.createBuilding(BuildingType.SmallGatehouse, 40, 30, true);
    for (let ty = gate.y; ty < gate.y + gate.h; ty++) {
      for (let tx = gate.x; tx < gate.x + gate.w; tx++) sim.world.gateState[sim.world.idx(tx, ty)] = 1;
    }
    gate.capturedBy = 1; // the defender's gate
    const assassin = sim.spawnUnit(UnitType.Assassin, 0, 38, 31, false, null);
    sim.issue({ type: 'captureGate', unitIds: [assassin.id], buildingId: gate.id });
    sim.run(30 * TICKS_PER_SECOND);
    expect(gate.capturedBy).toBe(0);
    expect(gate.locked).toBe(false);
  });
});

describe('fire and oil', () => {
  it('a torch-bearer sets a building alight and it burns down', () => {
    const sim = makeArena('siege-arson');
    const barn = sim.createBuilding(BuildingType.Granary, 40, 30, true);
    const slave = sim.spawnUnit(UnitType.Slave, 0, 38, 31, false, null);
    slave.order = { kind: 'attackBuilding', buildingId: barn.id };
    sim.run(20 * TICKS_PER_SECOND);
    expect(sim.fires.size + (sim.buildings.has(barn.id) ? 0 : 1)).toBeGreaterThan(0);
    sim.run(60 * TICKS_PER_SECOND);
    expect(sim.buildings.has(barn.id)).toBe(false);
  });

  it('a well nearby lets the neighbours beat a fire out', () => {
    const sim = makeArena('siege-firefight');
    const barn = sim.createBuilding(BuildingType.Granary, 40, 30, true);
    sim.createBuilding(BuildingType.Well, 43, 31, true);
    sim.igniteAt(barn.id);
    sim.run(30 * TICKS_PER_SECOND);
    expect(sim.fires.has(barn.id)).toBe(false);
    expect(sim.buildings.has(barn.id)).toBe(true);
  });

  it('fire spreads to close neighbours', () => {
    // Spreading is a dice roll each second, so measure the tendency
    // over several seeds rather than betting the test on one of them.
    let spreads = 0;
    for (let seed = 0; seed < 5; seed++) {
      const sim = makeArena(`siege-spread-${seed}`);
      const first = sim.createBuilding(BuildingType.Granary, 40, 30, true);
      sim.createBuilding(BuildingType.Granary, 43, 30, true);
      sim.igniteAt(first.id);
      for (let t = 0; t < 45 * TICKS_PER_SECOND; t++) {
        sim.step();
        if (sim.fires.size > 1) {
          spreads++;
          break;
        }
      }
    }
    expect(spreads).toBeGreaterThanOrEqual(3);
  });

  it('a brazier lights the pitch and the ditch burns whoever stands in it', () => {
    const sim = makeArena('siege-pitch');
    const idx = sim.world.idx(40, 30);
    sim.world.traps[idx] = TrapKind.PitchDitch;
    sim.createBuilding(BuildingType.Brazier, 40, 34, true);
    const victim = sim.spawnUnit(UnitType.Spearman, 1, 40, 30, false, null);
    victim.x = 40;
    victim.y = 30;
    victim.stance = 'standGround';
    const hpBefore = victim.hp;
    sim.issue({ type: 'lightBraziers' });
    sim.run(6 * TICKS_PER_SECOND);
    expect(sim.pitchFires.size).toBeGreaterThan(0);
    expect(sim.units.get(victim.id)?.hp ?? 0).toBeLessThan(hpBefore);
  });

  it('boiling oil scalds attackers below the gatehouse', () => {
    const sim = makeArena('siege-oil');
    const gate = sim.createBuilding(BuildingType.SmallGatehouse, 40, 30, true);
    gate.capturedBy = 0;
    for (let ty = gate.y; ty < gate.y + gate.h; ty++) {
      for (let tx = gate.x; tx < gate.x + gate.w; tx++) sim.world.gateState[sim.world.idx(tx, ty)] = 1;
    }
    const armoury = sim.createBuilding(BuildingType.Armoury, 34, 30, true);
    armoury.stock[Good.OilPot] = 3;
    const crew = sim.spawnUnit(UnitType.Engineer, 0, 40, 30, false, null);
    crew.x = 40;
    crew.y = 30;
    const attacker = sim.spawnUnit(UnitType.Swordsman, 1, 41, 31, false, null);
    attacker.x = 41;
    attacker.y = 31;
    attacker.stance = 'standGround';
    const hpBefore = attacker.hp;
    sim.run(3 * TICKS_PER_SECOND);
    expect(sim.units.get(attacker.id)?.hp ?? 0).toBeLessThan(hpBefore);
    expect(armoury.stock[Good.OilPot]).toBeLessThan(3);
  });
});

describe('siege scenarios against the reference castles', () => {
  it('a cost-appropriate force cracks the palisade ring in its time band', () => {
    const castle = buildCastle('a', 'palisade');
    const spec = CASTLES.palisade;
    const tick = runAssault(
      castle,
      {
        gold: spec.expectedAssaultGold,
        engines: [[EngineType.BatteringRam, 1]],
        troops: [
          [UnitType.Swordsman, 2],
          [UnitType.Spearman, 3],
        ],
      },
      spec.timeBandSeconds[1],
    );
    expect(tick, 'the palisade should fall').not.toBeNull();
    const seconds = tick! / TICKS_PER_SECOND;
    expect(seconds).toBeGreaterThanOrEqual(spec.timeBandSeconds[0]);
    expect(seconds).toBeLessThanOrEqual(spec.timeBandSeconds[1]);
  });

  it('a cost-appropriate siege train cracks the stone circuit', () => {
    const castle = buildCastle('a', 'stoneCircuit');
    const spec = CASTLES.stoneCircuit;
    const tick = runAssault(
      castle,
      {
        gold: spec.expectedAssaultGold,
        engines: [
          [EngineType.Trebuchet, 1],
          [EngineType.Catapult, 1],
          [EngineType.BatteringRam, 1],
        ],
        troops: [
          [UnitType.Swordsman, 6],
          [UnitType.Maceman, 4],
          [UnitType.Crossbowman, 4],
        ],
      },
      spec.timeBandSeconds[1],
    );
    expect(tick, 'the stone circuit should fall').not.toBeNull();
    expect(tick! / TICKS_PER_SECOND).toBeLessThanOrEqual(spec.timeBandSeconds[1]);
  });

  it('a real siege train cracks the high citadel', () => {
    const castle = buildCastle('a', 'highCitadel');
    const spec = CASTLES.highCitadel;
    const tick = runAssault(
      castle,
      {
        gold: spec.expectedAssaultGold,
        engines: [
          [EngineType.Trebuchet, 2],
          [EngineType.Catapult, 1],
        ],
        troops: [
          [UnitType.Swordsman, 8],
          [UnitType.Maceman, 6],
          [UnitType.Crossbowman, 6],
        ],
      },
      spec.timeBandSeconds[1],
    );
    expect(tick, 'the citadel should fall to a full siege train').not.toBeNull();
  });

  it('an under-resourced force fails against the stone circuit', () => {
    const castle = buildCastle('b', 'stoneCircuit');
    const tick = runAssault(
      castle,
      { gold: 60, engines: [], troops: [[UnitType.Spearman, 4]] },
      CASTLES.stoneCircuit.timeBandSeconds[1],
    );
    expect(tick, 'spearmen alone should not take a stone castle').toBeNull();
  });

  it('an under-resourced force fails against the high citadel', () => {
    const castle = buildCastle('b', 'highCitadel');
    const tick = runAssault(
      castle,
      { gold: 200, engines: [[EngineType.BatteringRam, 1]], troops: [[UnitType.Swordsman, 2]] },
      CASTLES.highCitadel.timeBandSeconds[1],
    );
    expect(tick, 'a lone ram should not take a citadel').toBeNull();
  });
});
