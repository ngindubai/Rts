import { Rng } from './rng';
import { World } from './world';
import { generateMap } from './mapgen/generate';
import { calendarAt, CalendarState, Season } from './calendar';
import { Command, StampedCommand } from './commands';
import { StateHasher } from './hash';
import { Terrain } from './terrain';

export interface SimConfig {
  seed: number | string;
  templateId: string;
  mapSize: number;
  startSeason?: Season;
}

/**
 * The deterministic fixed-timestep simulation. Pure logic: no Pixi, no
 * DOM, no wall-clock time. Everything observable derives from the seed,
 * the config and the ordered command log.
 */
export class Simulation {
  readonly config: SimConfig;
  readonly world: World;
  readonly startX: number;
  readonly startY: number;
  readonly rng: Rng;

  tick = 0;

  private pending: StampedCommand[] = [];
  private log: StampedCommand[] = [];

  constructor(config: SimConfig) {
    this.config = config;
    const gen = generateMap(config.seed, config.templateId, config.mapSize);
    this.world = gen.world;
    this.startX = gen.startX;
    this.startY = gen.startY;
    this.rng = new Rng(config.seed).child('sim-tick');
  }

  get calendar(): CalendarState {
    return calendarAt(this.tick, this.config.startSeason ?? Season.Spring);
  }

  /** Full command history, for replays and save games. */
  get commandLog(): readonly StampedCommand[] {
    return this.log;
  }

  /** Queue a command for the next tick (or a specific future tick). */
  issue(command: Command, atTick?: number): void {
    const tick = Math.max(this.tick + 1, atTick ?? this.tick + 1);
    const stamped = { tick, command };
    this.pending.push(stamped);
    this.pending.sort((a, b) => a.tick - b.tick);
    this.log.push(stamped);
  }

  /** Advance exactly one tick. */
  step(): void {
    this.tick++;
    while (this.pending.length > 0 && this.pending[0].tick <= this.tick) {
      this.execute(this.pending.shift()!.command);
    }
    // Later milestones hook their systems in here, in a fixed order:
    // hauling, farming, needs, combat, AI. Order is part of determinism.
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }

  private execute(command: Command): void {
    switch (command.type) {
      case 'debugPaintTerrain': {
        if (!this.world.inBounds(command.x, command.y)) return;
        const i = this.world.idx(command.x, command.y);
        this.world.terrain[i] = command.terrain;
        if (command.terrain !== Terrain.Forest) this.world.trees[i] = 0;
        break;
      }
      case 'debugAdjustFertility': {
        if (!this.world.inBounds(command.x, command.y)) return;
        const i = this.world.idx(command.x, command.y);
        const layer =
          command.crop === 'grain'
            ? this.world.fertilityGrain
            : command.crop === 'vegetable'
              ? this.world.fertilityVegetable
              : this.world.fertilityFlax;
        layer[i] = Math.max(0, Math.min(1, layer[i] + command.delta));
        break;
      }
    }
  }

  /** Hash of the complete sim state, used by the determinism tests. */
  stateHash(): number {
    const h = new StateHasher();
    h.u32(this.tick);
    h.u32(this.rng.state);
    this.world.hashInto(h);
    return h.value;
  }
}
