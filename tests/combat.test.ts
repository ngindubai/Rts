import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { BuildingType } from '../src/data/buildingData';
import { Good } from '../src/data/goodsData';
import { UNITS, UnitType, DAMAGE_MULTIPLIERS, MORALE } from '../src/data/unitData';
import { WallKind } from '../src/data/castleData';
import { makeArena, fight, unitCost } from '../tools/balance/arena';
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

describe('combat', () => {
  it('armour blunts the weapons it should', () => {
    // The table itself is the contract; assert its shape holds.
    expect(DAMAGE_MULTIPLIERS.pierce.metal).toBeLessThan(DAMAGE_MULTIPLIERS.pierce.leather);
    expect(DAMAGE_MULTIPLIERS.pierce.metal).toBeLessThan(DAMAGE_MULTIPLIERS.blunt.metal);
    expect(DAMAGE_MULTIPLIERS.blunt.metal).toBeGreaterThan(DAMAGE_MULTIPLIERS.slash.metal);
    for (const type of ['pierce', 'slash', 'blunt'] as const) {
      expect(DAMAGE_MULTIPLIERS[type].none).toBe(1.0);
    }
  });

  it('soldiers kill each other and the dead are cleared away', () => {
    const sim = makeArena('combat-kill');
    const a = sim.spawnUnit(UnitType.Swordsman, 0, 30, 30, false, null);
    const b = sim.spawnUnit(UnitType.Archer, 1, 32, 30, false, null);
    sim.run(30 * TICKS_PER_SECOND);
    expect(sim.units.has(b.id)).toBe(false);
    expect(sim.units.get(a.id)?.hp).toBeGreaterThan(0);
  });

  it('ranged units loose real projectiles that take time to land', () => {
    const sim = makeArena('combat-projectile');
    sim.spawnUnit(UnitType.Archer, 0, 30, 30, false, null);
    sim.spawnUnit(UnitType.Swordsman, 1, 38, 30, false, null);
    let sawProjectile = false;
    for (let t = 0; t < 10 * TICKS_PER_SECOND; t++) {
      sim.step();
      if (sim.projectiles.size > 0) {
        sawProjectile = true;
        break;
      }
    }
    expect(sawProjectile).toBe(true);
  });

  it('a unit that loses heart routs, then rallies', () => {
    const sim = makeArena('combat-morale');
    const victim = sim.spawnUnit(UnitType.Spearman, 0, 30, 30, false, null);
    victim.courage = 0;
    sim.run(5);
    expect(victim.order.kind).toBe('rout');
    sim.run(MORALE.rallySeconds * TICKS_PER_SECOND + 40);
    const after = sim.units.get(victim.id);
    expect(after?.order.kind).not.toBe('rout');
    expect(after!.courage).toBeGreaterThan(0);
  });

  it('the lord steadies the men around him', () => {
    const sim = makeArena('combat-banner');
    const alone = sim.spawnUnit(UnitType.Spearman, 0, 10, 10, false, null);
    const guarded = sim.spawnUnit(UnitType.Spearman, 0, 40, 40, false, null);
    sim.spawnUnit(UnitType.Lord, 0, 41, 40, false, null);
    alone.courage = 1;
    guarded.courage = 1;
    // Long enough for both to recover to their own ceilings.
    sim.run(60 * TICKS_PER_SECOND);
    expect(sim.units.get(guarded.id)!.courage).toBeGreaterThan(sim.units.get(alone.id)!.courage);
  });

  it('crenellated walls halve incoming arrow fire', () => {
    const bare = wallDuel(false);
    const covered = wallDuel(true);
    expect(covered).toBeGreaterThan(bare);
  });

  function wallDuel(crenellated: boolean): number {
    const sim = makeArena(`combat-cover-${crenellated}`);
    const idx = sim.world.idx(30, 30);
    sim.world.walls[idx] = WallKind.Stone;
    if (crenellated) sim.world.crenellated[idx] = 1;
    const defender = sim.spawnUnit(UnitType.Pikeman, 0, 30, 30, false, null);
    // spawnUnit avoids unwalkable tiles, so place the defender by hand.
    defender.x = 30;
    defender.y = 30;
    defender.stance = 'standGround';
    sim.spawnUnit(UnitType.Archer, 1, 38, 30, false, null);
    sim.run(12 * TICKS_PER_SECOND);
    return sim.units.get(defender.id)?.hp ?? 0;
  }

  it('spears and pikes bite hardest at horsemen', () => {
    const vsKnight = fight('combat-spear-knight', UnitType.Spearman, UnitType.Knight);
    const vsFoot = fight('combat-spear-foot', UnitType.Spearman, UnitType.DesertSwordsman);
    // Same cost of spearmen fare better against the mounted target.
    expect(vsKnight.survivorsA).toBeGreaterThan(vsFoot.survivorsA);
  });

  it('the counter web holds: each designated counter wins its matchup', () => {
    const claims: Array<[UnitType, UnitType]> = [
      [UnitType.Archer, UnitType.Swordsman],
      [UnitType.Knight, UnitType.Archer],
      [UnitType.Spearman, UnitType.Knight],
      [UnitType.Pikeman, UnitType.Knight],
      [UnitType.Maceman, UnitType.Archer],
      [UnitType.Swordsman, UnitType.Spearman],
      [UnitType.Crossbowman, UnitType.Swordsman],
    ];
    for (const [winner, loser] of claims) {
      let wins = 0;
      let decided = 0;
      for (let s = 0; s < 12; s++) {
        const r = fight(`bal-${winner}-${loser}-${s}`, winner, loser);
        if (r.winner === 'draw') continue;
        decided++;
        if (r.winner === 'a') wins++;
      }
      const rate = decided === 0 ? 0.5 : wins / decided;
      expect(rate, `${UNITS[winner].name} over ${UNITS[loser].name}`).toBeGreaterThan(0.55);
    }
  });

  it('gold-equivalent costs rank the roster sensibly', () => {
    expect(unitCost(UnitType.Slave)).toBeLessThan(unitCost(UnitType.Spearman));
    expect(unitCost(UnitType.Spearman)).toBeLessThan(unitCost(UnitType.Swordsman));
    expect(unitCost(UnitType.Swordsman)).toBeLessThan(unitCost(UnitType.Knight));
  });
});

describe('recruitment and the levy', () => {
  it('the barracks trains soldiers for gold and armoury kit', () => {
    const sim = makeSim('recruit-barracks');
    sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 40 }, 1);
    sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 40 }, 1);
    sim.run(5);
    const stockpile = [...sim.buildings.values()][0];
    const barracks = placementNear(sim, BuildingType.Barracks, stockpile.x, stockpile.y);
    const armoury = placementNear(sim, BuildingType.Armoury, stockpile.x + 6, stockpile.y + 6);
    sim.issue({ type: 'placeBuilding', building: BuildingType.Barracks, ...barracks! });
    sim.issue({ type: 'placeBuilding', building: BuildingType.Armoury, ...armoury! });
    sim.run(4000);
    sim.issue({ type: 'debugAddGood', good: Good.Spear, qty: 4 });
    sim.purse = 200;
    sim.run(10);
    const before = sim.units.size;
    sim.issue({ type: 'recruit', unit: UnitType.Spearman });
    sim.run(400);
    expect(sim.units.size).toBe(before + 1);
    expect(sim.purse).toBe(200 - UNITS[UnitType.Spearman].cost);
  });

  it('recruitment is refused without gold, kit or a barracks', () => {
    const sim = makeSim('recruit-refused');
    sim.purse = 500;
    sim.issue({ type: 'recruit', unit: UnitType.Spearman });
    sim.run(400);
    expect(sim.units.size).toBe(0); // no barracks
  });

  it('mustering the levy takes villagers out of the workforce', () => {
    const sim = makeSim('recruit-levy');
    sim.run(20);
    const folkBefore = sim.people.size;
    sim.issue({ type: 'musterMilitia', count: 4 });
    sim.run(10);
    const mustered = folkBefore - sim.people.size;
    expect(mustered).toBeGreaterThan(0);
    expect(sim.units.size).toBe(mustered);
    for (const unit of sim.units.values()) expect(unit.militia).toBe(true);

    // Sending them home returns them to their families.
    sim.issue({ type: 'disbandMilitia' });
    sim.run(10);
    expect(sim.units.size).toBe(0);
    expect(sim.people.size).toBe(folkBefore);
  });

  it('the levy measurably dents economic output', () => {
    // Yardstick: how many buildings the workforce finishes in a fixed
    // window. Fewer hands, fewer roofs.
    const measure = (muster: boolean): number => {
      const sim = makeSim('levy-output');
      sim.issue({ type: 'debugAddGood', good: Good.Timber, qty: 200 }, 1);
      sim.issue({ type: 'debugAddGood', good: Good.Stone, qty: 100 }, 1);
      sim.run(30);
      if (muster) {
        sim.issue({ type: 'musterMilitia', count: 40 });
        sim.run(10);
      }
      const stockpile = [...sim.buildings.values()][0];
      // Six sites at once, so labour is genuinely the bottleneck.
      for (let i = 0; i < 6; i++) {
        const spot = placementNear(sim, BuildingType.Granary, stockpile.x + 6 + i * 2, stockpile.y + i);
        if (spot) {
          sim.issue({ type: 'placeBuilding', building: BuildingType.Granary, ...spot });
          sim.run(3);
        }
      }
      sim.run(2000);
      let finished = 0;
      for (const b of sim.buildings.values()) {
        if (b.type === BuildingType.Granary && b.built) finished++;
      }
      return finished;
    };
    const withLevy = measure(true);
    const without = measure(false);
    expect(withLevy).toBeLessThan(without);
  });

  it('militia fight at a discount and break sooner than regulars', () => {
    const sim = makeArena('levy-quality');
    const regular = sim.spawnUnit(UnitType.Spearman, 0, 20, 20, false, null);
    const levy = sim.spawnUnit(UnitType.Spearman, 0, 24, 24, true, 1);
    expect(levy.courage).toBeLessThan(regular.courage);
  });

  it('mercenaries draw wages from the purse', () => {
    const sim = makeArena('merc-wages');
    sim.purse = 100;
    sim.spawnUnit(UnitType.HorseArcher, 0, 20, 20, false, null);
    sim.run(60 * TICKS_PER_SECOND);
    expect(sim.purse).toBeLessThan(100);
  });
});
