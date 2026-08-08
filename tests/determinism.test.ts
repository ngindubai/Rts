import { describe, expect, it } from 'vitest';
import { Simulation } from '../src/sim/simulation';
import { Season } from '../src/sim/calendar';
import { Terrain } from '../src/sim/terrain';
import { StampedCommand } from '../src/sim/commands';

function makeSim(seed: string): Simulation {
  return new Simulation({ seed, templateId: 'riverValley', mapSize: 160, startSeason: Season.Spring });
}

/** A scripted input log exercising every command type. */
function scriptedCommands(): StampedCommand[] {
  return [
    { tick: 10, command: { type: 'debugPaintTerrain', x: 20, y: 20, terrain: Terrain.Rock } },
    { tick: 50, command: { type: 'debugPaintTerrain', x: 21, y: 20, terrain: Terrain.Water } },
    { tick: 51, command: { type: 'debugAdjustFertility', x: 30, y: 30, crop: 'grain', delta: 0.3 } },
    { tick: 400, command: { type: 'debugAdjustFertility', x: 31, y: 30, crop: 'flax', delta: -0.2 } },
    { tick: 1200, command: { type: 'debugPaintTerrain', x: 40, y: 44, terrain: Terrain.Marsh } },
  ];
}

function runWithCommands(sim: Simulation, ticks: number, commands: StampedCommand[]): number {
  for (const { tick, command } of commands) sim.issue(command, tick);
  sim.run(ticks);
  return sim.stateHash();
}

describe('determinism', () => {
  it('same seed and input log produce an identical end-state hash', () => {
    const hashA = runWithCommands(makeSim('replay-test'), 2000, scriptedCommands());
    const hashB = runWithCommands(makeSim('replay-test'), 2000, scriptedCommands());
    expect(hashA).toBe(hashB);
  });

  it('stepping in uneven chunks matches stepping straight through', () => {
    const straight = makeSim('chunk-test');
    const chunked = makeSim('chunk-test');
    const commands = scriptedCommands();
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
