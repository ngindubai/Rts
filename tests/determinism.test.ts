import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { Terrain } from '../src/sim/terrain';
import { StampedCommand } from '../src/sim/commands';
import { RoadKind } from '../src/sim/world';
import { BuildingType } from '../src/data/buildingData';

function makeSim(seed: string): Simulation {
  return new Simulation({ seed, templateId: 'riverValley', mapSize: 160, startSeason: Season.Spring });
}

/**
 * A scripted input log exercising every command type. Placements are
 * derived from a probe sim of the same seed so they land on valid
 * ground; both replay sims then receive identical commands.
 */
function scriptedCommands(seed: string): StampedCommand[] {
  const probe = makeSim(seed);
  const stockpile = [...probe.buildings.values()][0];
  const roadTiles: Array<{ x: number; y: number }> = [];
  for (let x = stockpile.x - 6; x <= stockpile.x + 8; x++) roadTiles.push({ x, y: stockpile.y + 4 });
  let plotSpot: { x: number; y: number } | null = null;
  probe.issue({ type: 'paintRoad', kind: RoadKind.Dirt, tiles: roadTiles }, 1);
  probe.run(3);
  for (let x = stockpile.x - 6; x <= stockpile.x + 6 && !plotSpot; x++) {
    if (probe.canPlacePlot(x, stockpile.y + 5, 3, 3)) plotSpot = { x, y: stockpile.y + 5 };
  }
  let granarySpot: { x: number; y: number } | null = null;
  for (let r = 1; r < 20 && !granarySpot; r++) {
    for (let dy = -r; dy <= r && !granarySpot; dy++) {
      for (let dx = -r; dx <= r && !granarySpot; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (probe.canPlaceBuilding(BuildingType.Granary, stockpile.x + dx, stockpile.y + dy)) {
          granarySpot = { x: stockpile.x + dx, y: stockpile.y + dy };
        }
      }
    }
  }
  const commands: StampedCommand[] = [
    { tick: 1, command: { type: 'paintRoad', kind: RoadKind.Dirt, tiles: roadTiles } },
    { tick: 10, command: { type: 'debugPaintTerrain', x: 20, y: 20, terrain: Terrain.Rock } },
    { tick: 51, command: { type: 'debugAdjustFertility', x: 30, y: 30, crop: 'grain', delta: 0.3 } },
    { tick: 1200, command: { type: 'debugPaintTerrain', x: 40, y: 44, terrain: Terrain.Marsh } },
  ];
  if (plotSpot) commands.push({ tick: 20, command: { type: 'placePlot', ...plotSpot, w: 3, h: 3 } });
  if (granarySpot) {
    commands.push({ tick: 30, command: { type: 'placeBuilding', building: BuildingType.Granary, ...granarySpot } });
  }
  return commands;
}

function runWithCommands(sim: Simulation, ticks: number, commands: StampedCommand[]): number {
  for (const { tick, command } of commands) sim.issue(command, tick);
  sim.run(ticks);
  return sim.stateHash();
}

describe('determinism', () => {
  it('same seed and input log produce an identical end-state hash', () => {
    const commands = scriptedCommands('replay-test');
    const hashA = runWithCommands(makeSim('replay-test'), 2000, commands);
    const hashB = runWithCommands(makeSim('replay-test'), 2000, commands);
    expect(hashA).toBe(hashB);
  });

  it('stepping in uneven chunks matches stepping straight through', () => {
    const straight = makeSim('chunk-test');
    const chunked = makeSim('chunk-test');
    const commands = scriptedCommands('chunk-test');
    for (const { tick, command } of commands) {
      straight.issue(command, tick);
      chunked.issue(command, tick);
    }
    straight.run(1500);
    for (const step of [1, 7, 300, 999, 193]) chunked.run(step);
    expect(chunked.tick).toBe(1500);
    expect(chunked.stateHash()).toBe(straight.stateHash());
  });

  it('different seeds diverge', () => {
    const a = makeSim('seed-a');
    const b = makeSim('seed-b');
    a.run(100);
    b.run(100);
    expect(a.stateHash()).not.toBe(b.stateHash());
  });

  it('a command changes the end state', () => {
    const quiet = makeSim('cmd-test');
    const noisy = makeSim('cmd-test');
    noisy.issue({ type: 'debugPaintTerrain', x: 15, y: 15, terrain: Terrain.Rock }, 5);
    quiet.run(100);
    noisy.run(100);
    expect(quiet.stateHash()).not.toBe(noisy.stateHash());
  });

  it('map generation is deterministic for a given seed', () => {
    const a = makeSim('gen-test');
    const b = makeSim('gen-test');
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.startX).toBe(b.startX);
    expect(a.startY).toBe(b.startY);
  });
});
