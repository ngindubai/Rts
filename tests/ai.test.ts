import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { AiSetup } from '../src/ai/lord';
import { BEHAVIOURS, DIFFICULTIES, PERSONALITIES, PERSONALITY_LIST } from '../src/data/aiData';
import { UnitType, UNITS } from '../src/data/unitData';
import { BUILDING_DATA, BuildingType } from '../src/data/buildingData';
import { WallKind } from '../src/data/castleData';
import { TICKS_PER_SECOND } from '../src/data/config';
import { runStress } from '../tools/balance/aiStress';

const MINUTE = 60 * TICKS_PER_SECOND;

/**
 * Runs the simulation in chunks, yielding to the event loop between
 * them. A single multi-minute synchronous run starves the test
 * runner's own messaging and it reports a spurious worker timeout.
 */
async function runYielding(sim: Simulation, ticks: number): Promise<void> {
  const chunk = 6000;
  for (let done = 0; done < ticks; done += chunk) {
    sim.run(Math.min(chunk, ticks - done));
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function makeWar(seed: string, setups: AiSetup[], template = 'riverValley'): Simulation {
  const sim = new Simulation({ seed, templateId: template, mapSize: 200, startSeason: Season.Spring });
  sim.playerAlive = false;
  sim.setupLords(setups);
  return sim;
}

function only(personalityId: string, difficulty: AiSetup['difficulty'] = 'normal', behaviour: AiSetup['behaviour'] = 'balanced'): AiSetup[] {
  return [{ personalityId, difficulty, behaviour }];
}

function hostOf(sim: Simulation, faction: number): number {
  let n = 0;
  for (const unit of sim.units.values()) {
    if (unit.faction === faction && unit.type !== UnitType.Lord) n++;
  }
  return n;
}

function buildingsOf(sim: Simulation, faction: number): number {
  let n = 0;
  for (const b of sim.buildings.values()) {
    if (b.faction === faction) n++;
  }
  return n;
}

function wallTilesOf(sim: Simulation, cx: number, cy: number, radius: number): number {
  let n = 0;
  for (let y = cy - radius - 1; y <= cy + radius + 1; y++) {
    for (let x = cx - radius - 1; x <= cx + radius + 1; x++) {
      if (!sim.world.inBounds(x, y)) continue;
      if (sim.world.walls[sim.world.idx(x, y)] !== WallKind.None) n++;
    }
  }
  return n;
}

describe('AI lords build real towns and castles', () => {
  for (const id of PERSONALITY_LIST) {
    it(`${PERSONALITIES[id].name} raises a town, a wall and a host`, async () => {
      const sim = makeWar(`ai-${id}`, only(id));
      await runYielding(sim, MINUTE * 8);
      const lord = sim.lords.get(1)!;
      expect(lord.alive).toBe(true);
      // A real town, not a hidden economy.
      expect(buildingsOf(sim, 1), 'buildings raised').toBeGreaterThanOrEqual(4);
      // A real castle.
      const p = PERSONALITIES[id];
      expect(wallTilesOf(sim, lord.hx, lord.hy, p.castle.radius), 'wall tiles').toBeGreaterThan(10);
      // A real army.
      expect(hostOf(sim, 1), 'soldiers').toBeGreaterThan(0);
    });
  }

  it('each lord fields its own signature troops', async () => {
    const seen = new Map<string, Set<UnitType>>();
    for (const id of PERSONALITY_LIST) {
      const sim = makeWar(`ai-comp-${id}`, only(id));
      // Long enough that even a turtle has finished its first circuit
      // and turned its purse to troops.
      await runYielding(sim, MINUTE * 14);
      const types = new Set<UnitType>();
      for (const unit of sim.units.values()) {
        if (unit.faction === 1 && unit.type !== UnitType.Lord) types.add(unit.type);
      }
      seen.set(id, types);
    }
    // The Falconer rides; the Butcher does not.
    expect(seen.get('falconer')!.has(UnitType.HorseArcher) || seen.get('falconer')!.has(UnitType.Knight)).toBe(true);
    expect(seen.get('butcher')!.has(UnitType.HorseArcher)).toBe(false);
    // The Hermit shoots; the Jackal swarms.
    expect(seen.get('hermit')!.has(UnitType.Crossbowman) || seen.get('hermit')!.has(UnitType.Archer)).toBe(true);
    expect(seen.get('jackal')!.has(UnitType.Slave) || seen.get('jackal')!.has(UnitType.Slinger)).toBe(true);
  });

  it('the Hermit turtles harder than the Jackal', async () => {
    const hermitSim = makeWar('ai-turtle-h', only('hermit'));
    await runYielding(hermitSim, MINUTE * 16);
    const hermit = hermitSim.lords.get(1)!;
    const hermitWalls = wallTilesOf(hermitSim, hermit.hx, hermit.hy, PERSONALITIES.hermit.castle.radius);

    const jackalSim = makeWar('ai-turtle-j', only('jackal'));
    await runYielding(jackalSim, MINUTE * 16);
    const jackal = jackalSim.lords.get(1)!;
    const jackalWalls = wallTilesOf(jackalSim, jackal.hx, jackal.hy, PERSONALITIES.jackal.castle.radius);

    expect(hermitWalls).toBeGreaterThan(jackalWalls);
  });

  it('a lord starved of buildings loses its income', async () => {
    const sim = makeWar('ai-burn', only('marshal'));
    await runYielding(sim, MINUTE * 6);
    const lord = sim.lords.get(1)!;
    const before = { ...lord };
    // Raze its town and see the purse stop filling.
    for (const b of [...sim.buildings.values()]) {
      if (b.faction === 1) sim.removeBuilding(b);
    }
    lord.gold = 0;
    lord.timber = 0;
    await runYielding(sim, MINUTE * 2);
    const earned = lord.gold;
    expect(earned, 'a lord with no town earns almost nothing').toBeLessThan(20);
    expect(before.alive).toBe(true);
  });
});

describe('difficulty and behaviour', () => {
  it('a harder lord out-earns and out-fields an easier one', async () => {
    const easy = makeWar('ai-diff', only('marshal', 'easy'));
    const hard = makeWar('ai-diff', only('marshal', 'veryHard'));
    await runYielding(easy, MINUTE * 8);
    await runYielding(hard, MINUTE * 8);
    const easyStrength = hostOf(easy, 1) + buildingsOf(easy, 1);
    const hardStrength = hostOf(hard, 1) + buildingsOf(hard, 1);
    expect(hardStrength).toBeGreaterThan(easyStrength);
    expect(DIFFICULTIES.veryHard.income).toBeGreaterThan(DIFFICULTIES.easy.income);
    expect(DIFFICULTIES.veryHard.cadence).toBeLessThan(DIFFICULTIES.easy.cadence);
  });

  it('an aggressive lord attacks sooner than a defensive one', async () => {
    const setups: Array<AiSetup['behaviour']> = ['aggressive', 'defensive'];
    const firstAttack: number[] = [];
    for (const behaviour of setups) {
      const sim = makeWar('ai-behave', [
        { personalityId: 'marshal', difficulty: 'normal', behaviour },
        { personalityId: 'marshal', difficulty: 'normal', behaviour: 'defensive' },
      ]);
      let tick = -1;
      for (let t = 0; t < MINUTE * 20 && tick < 0; t++) {
        sim.step();
        if (sim.lords.get(1)!.attacking) tick = t;
        if (t % 6000 === 0) await new Promise((resolve) => setImmediate(resolve));
      }
      firstAttack.push(tick < 0 ? Number.MAX_SAFE_INTEGER : tick);
    }
    expect(firstAttack[0], 'aggressive attacks first').toBeLessThan(firstAttack[1]);
    expect(BEHAVIOURS.aggressive.keepHome).toBeLessThan(BEHAVIOURS.defensive.keepHome);
  });

  it('an aggressive lord keeps fewer men at home', () => {
    expect(BEHAVIOURS.aggressive.attackInterval).toBeLessThan(BEHAVIOURS.balanced.attackInterval);
    expect(BEHAVIOURS.balanced.attackInterval).toBeLessThan(BEHAVIOURS.defensive.attackInterval);
    expect(BEHAVIOURS.aggressive.raidAppetite).toBeGreaterThan(BEHAVIOURS.defensive.raidAppetite);
  });
});

describe('AI competence', () => {
  it('lords counter what they are shown: horse draws out spears and pikes', async () => {
    const sim = makeWar('ai-counter', only('marshal'));
    await runYielding(sim, MINUTE * 5);
    const lord = sim.lords.get(1)!;
    // Park a wall of enemy horse in view.
    for (let i = 0; i < 12; i++) {
      const u = sim.spawnUnit(UnitType.Knight, 2, lord.hx + 14, lord.hy + i - 6, false, null);
      u.stance = 'standGround';
    }
    await runYielding(sim, MINUTE * 6);
    let antiHorse = 0;
    for (const unit of sim.units.values()) {
      if (unit.faction !== 1) continue;
      if (unit.type === UnitType.Pikeman || unit.type === UnitType.Spearman) antiHorse++;
    }
    expect(antiHorse, 'the Marshal answers horse with polearms').toBeGreaterThan(0);
  });

  it('cavalry is sent after enemy siege engines', async () => {
    const sim = makeWar('ai-engine-hunt', only('falconer', 'hard'));
    await runYielding(sim, MINUTE * 6);
    const lord = sim.lords.get(1)!;
    // An enemy engine rolls up outside the walls.
    const engine = sim.spawnEngine(0, 2, lord.hx + 12, lord.hy);
    let hunted = false;
    for (let t = 0; t < MINUTE * 3 && !hunted; t++) {
      sim.step();
      for (const unit of sim.units.values()) {
        if (unit.faction !== 1) continue;
        if (unit.order.kind === 'attackEngine' && unit.order.engineId === engine.id) hunted = true;
      }
    }
    expect(hunted, 'horse should go for the engine').toBe(true);
  });

  it('a lord rebuilds a wall knocked down', async () => {
    const sim = makeWar('ai-repair', only('hermit'));
    await runYielding(sim, MINUTE * 10);
    const lord = sim.lords.get(1)!;
    const radius = PERSONALITIES.hermit.castle.radius;
    const before = wallTilesOf(sim, lord.hx, lord.hy, radius);
    expect(before).toBeGreaterThan(10);
    // Knock a hole in the circuit.
    let knocked = 0;
    for (let y = lord.hy - radius; y <= lord.hy + radius && knocked < 6; y++) {
      const idx = sim.world.idx(lord.hx - radius, y);
      if (sim.world.walls[idx] !== WallKind.None) {
        sim.breachWall(idx);
        knocked++;
      }
    }
    expect(knocked).toBeGreaterThan(0);
    const holed = wallTilesOf(sim, lord.hx, lord.hy, radius);
    lord.stone = 200;
    await runYielding(sim, MINUTE * 4);
    expect(wallTilesOf(sim, lord.hx, lord.hy, radius), 'the breach is patched').toBeGreaterThan(holed);
  });

  it('lords never sit idle: a short war produces fighting and losses', () => {
    const result = runStress('riverValley', 'ai-short', 12);
    expect(result.peakHost, 'lords raise armies').toBeGreaterThan(20);
    expect(result.deaths, 'lords actually fight').toBeGreaterThan(10);
  });

  it('a lord is eliminated when its Lord falls, and its host disperses', async () => {
    const sim = makeWar('ai-elim', only('marshal'));
    await runYielding(sim, MINUTE * 6);
    const lord = sim.lords.get(1)!;
    expect(hostOf(sim, 1)).toBeGreaterThan(0);
    sim.units.delete(lord.lordUnitId!);
    sim.run(5);
    expect(lord.alive).toBe(false);
    expect(hostOf(sim, 1), 'the host disperses').toBe(0);
  });

  it('the last lord standing wins', () => {
    const sim = makeWar('ai-win', [
      { personalityId: 'marshal', difficulty: 'normal', behaviour: 'balanced' },
      { personalityId: 'jackal', difficulty: 'normal', behaviour: 'balanced' },
    ]);
    sim.run(MINUTE * 2);
    expect(sim.winner).toBeNull();
    sim.units.delete(sim.lords.get(2)!.lordUnitId!);
    sim.run(5);
    expect(sim.winner).toBe(1);
  });

  it('lords taunt in character', () => {
    const sim = makeWar('ai-taunt', only('butcher'));
    sim.run(MINUTE * 2);
    expect(sim.taunts.length).toBeGreaterThan(0);
    const lines = Object.values(PERSONALITIES).flatMap((p) => Object.values(p.taunts));
    for (const taunt of sim.taunts) {
      expect(lines.includes(taunt.line) || taunt.line.startsWith('It is finished')).toBe(true);
    }
  });
});

describe('lord data integrity', () => {
  it('every personality is complete and buildable', () => {
    expect(PERSONALITY_LIST.length).toBe(6);
    for (const id of PERSONALITY_LIST) {
      const p = PERSONALITIES[id];
      expect(p.buildOrder.length, `${id} build order`).toBeGreaterThan(4);
      expect(p.composition.length, `${id} composition`).toBeGreaterThan(2);
      expect(p.castle.radius).toBeGreaterThan(5);
      expect(p.taunts.greeting.length).toBeGreaterThan(10);
      // Every unit it wants must be recruitable from a post it builds.
      for (const entry of p.composition) {
        const def = UNITS[entry.unit];
        const needs =
          def.source === 'barracks'
            ? BuildingType.Barracks
            : def.source === 'mercenary'
              ? BuildingType.MercenaryPost
              : null;
        if (needs === null) continue;
        const builds = p.buildOrder.some((s) => s.building === needs);
        expect(builds, `${id} wants ${def.name} but never builds ${BUILDING_DATA[needs].name}`).toBe(true);
      }
    }
  });
});
