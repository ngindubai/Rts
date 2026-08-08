import type { Simulation } from '../simulation';
import { Fire, PitchFire } from '../entities';
import {
  FIREFIGHT_SECONDS,
  FIRE_BURN_SECONDS,
  FIRE_DAMAGE_PER_SECOND,
  FIRE_PANIC_PER_SECOND,
  FIRE_PANIC_RADIUS,
  FIRE_SPREAD_CHANCE,
  FIRE_SPREAD_RADIUS,
  PITCH_BURN_SECONDS,
  PITCH_DAMAGE_PER_SECOND,
  PITCH_IGNITE_RADIUS,
} from '../../data/siegeData';
import { TrapKind, WALL_DATA, WallKind } from '../../data/castleData';
import { BuildingType } from '../../data/buildingData';
import { TICKS_PER_SECOND } from '../../data/config';
import { coveringService } from './households';
import { applyDamage } from './combat';

/**
 * Fire on buildings and burning pitch on the ground. Fires eat their
 * buildings, spread to neighbours, panic nearby soldiers, and are
 * fought by families with a well within reach.
 */
export function updateFire(sim: Simulation): void {
  updateBuildingFires(sim);
  updatePitchFires(sim);
}

function updateBuildingFires(sim: Simulation): void {
  for (const fire of [...sim.fires.values()]) {
    const building = sim.buildings.get(fire.buildingId);
    if (!building) {
      sim.fires.delete(fire.buildingId);
      continue;
    }
    // Neighbours with a well run buckets and can beat it out.
    const cx = building.x + building.w / 2;
    const cy = building.y + building.h / 2;
    if (coveringService(sim, BuildingType.Well, cx, cy) !== null) {
      fire.fightTicks--;
      if (fire.fightTicks <= 0) {
        sim.fires.delete(fire.buildingId);
        continue;
      }
    }

    sim.damageBuilding(building, FIRE_DAMAGE_PER_SECOND / TICKS_PER_SECOND);
    if (!sim.buildings.has(fire.buildingId)) {
      sim.fires.delete(fire.buildingId);
      continue;
    }

    fire.ticksLeft--;
    if (fire.ticksLeft <= 0) {
      sim.fires.delete(fire.buildingId);
      continue;
    }

    // Spread to a neighbour, and panic anyone standing close.
    if (sim.tick % TICKS_PER_SECOND === 0) {
      for (const other of sim.buildings.values()) {
        if (other.id === building.id || sim.fires.has(other.id)) continue;
        const d = Math.hypot(other.x + other.w / 2 - cx, other.y + other.h / 2 - cy);
        if (d <= FIRE_SPREAD_RADIUS && sim.rng.chance(FIRE_SPREAD_CHANCE)) {
          igniteBuilding(sim, other.id);
        }
      }
    }
    for (const unit of sim.units.values()) {
      if (Math.hypot(unit.x - cx, unit.y - cy) <= FIRE_PANIC_RADIUS) {
        unit.courage -= FIRE_PANIC_PER_SECOND / TICKS_PER_SECOND;
      }
    }
  }
}

/** Sets a building alight. Stone castle works do not catch. */
export function igniteBuilding(sim: Simulation, buildingId: number): boolean {
  const building = sim.buildings.get(buildingId);
  if (!building || sim.fires.has(buildingId)) return false;
  const fire: Fire = {
    buildingId,
    ticksLeft: FIRE_BURN_SECONDS * TICKS_PER_SECOND,
    fightTicks: FIREFIGHT_SECONDS * TICKS_PER_SECOND,
  };
  sim.fires.set(buildingId, fire);
  return true;
}

function updatePitchFires(sim: Simulation): void {
  for (const fire of [...sim.pitchFires.values()]) {
    fire.ticksLeft--;
    const tx = fire.tileIdx % sim.world.width;
    const ty = (fire.tileIdx / sim.world.width) | 0;
    // Anything standing in burning pitch cooks.
    for (const unit of [...sim.units.values()]) {
      if (unit.hp <= 0) continue;
      if (Math.hypot(unit.x - tx, unit.y - ty) > 0.9) continue;
      applyDamage(sim, null, unit, PITCH_DAMAGE_PER_SECOND / TICKS_PER_SECOND, 'fire', false);
    }
    // A palisade standing in the flames burns with it.
    const wall = sim.world.walls[fire.tileIdx] as WallKind;
    if (wall !== WallKind.None && WALL_DATA[wall]?.flammable) {
      sim.damageWall(fire.tileIdx, PITCH_DAMAGE_PER_SECOND / TICKS_PER_SECOND);
    }
    if (fire.ticksLeft <= 0) {
      sim.pitchFires.delete(fire.tileIdx);
      sim.world.markChanged(fire.tileIdx);
    }
  }
}

/**
 * Lights every pitch ditch within reach of a brazier. Returns how many
 * caught, so the command can be a no-op when nothing is laid.
 */
export function ignitePitchFrom(sim: Simulation, brazierX: number, brazierY: number): number {
  let lit = 0;
  const r = PITCH_IGNITE_RADIUS;
  for (let ty = Math.max(0, Math.floor(brazierY - r)); ty <= Math.min(sim.world.height - 1, Math.ceil(brazierY + r)); ty++) {
    for (let tx = Math.max(0, Math.floor(brazierX - r)); tx <= Math.min(sim.world.width - 1, Math.ceil(brazierX + r)); tx++) {
      const idx = sim.world.idx(tx, ty);
      if (sim.world.traps[idx] !== TrapKind.PitchDitch) continue;
      if (Math.hypot(tx - brazierX, ty - brazierY) > r) continue;
      sim.world.traps[idx] = TrapKind.None;
      sim.world.markChanged(idx);
      const fire: PitchFire = { tileIdx: idx, ticksLeft: PITCH_BURN_SECONDS * TICKS_PER_SECOND };
      sim.pitchFires.set(idx, fire);
      lit++;
    }
  }
  return lit;
}
