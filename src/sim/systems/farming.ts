import type { Simulation } from '../simulation';
import { Field, Ox, stockAdd } from '../entities';
import { Season } from '../calendar';
import {
  CROPS,
  Crop,
  FALLOW_RESTORE,
  HARVEST_TICKS_PER_TILE,
  OFF_LAYER_RESTORE,
  OX_PLOUGH_MULT,
  PLOUGH_TICKS_PER_TILE,
  SOW_TICKS_PER_TILE,
} from '../../data/cropsData';
import { findPath } from '../path';
import { WALK_SPEED } from '../../data/economyData';
import { TICKS_PER_SECOND } from '../../data/config';

/**
 * Season-driven field lifecycle. Fields advance through fallow,
 * ploughing, sowing, growing, ripe and stubble; the actual work ticks
 * come from farm workers (people system) and oxen (below). Fertility
 * drains at harvest and recovers through fallow years.
 */
export function updateFarming(sim: Simulation): void {
  const season = sim.calendar.season;
  for (const field of sim.fields.values()) {
    const slot = field.rotation[field.slotIndex];
    switch (season) {
      case Season.Spring:
        if (field.phase === 'stubble' || (field.phase === 'fallow' && slot !== 'fallow')) {
          // A new year: advance the rotation on the first spring tick.
          if (field.phase === 'stubble') {
            field.slotIndex = (field.slotIndex + 1) % field.rotation.length;
            applyRestoration(sim, field);
          }
          const newSlot = field.rotation[field.slotIndex];
          field.phase = newSlot === 'fallow' ? 'fallow' : 'ploughing';
          field.workDone = 0;
        }
        break;
      case Season.Summer:
        if (field.phase === 'ploughing' || field.phase === 'sowing') {
          // Too late to finish planting; the year is lost to weeds.
          if (field.phase === 'sowing' && field.workDone >= sowTicksNeeded(field)) {
            field.phase = 'growing';
          } else if (field.phase === 'ploughing') {
            field.phase = 'fallow';
            field.workDone = 0;
          } else {
            field.phase = 'growing';
          }
        }
        break;
      case Season.Autumn:
        if (field.phase === 'growing') {
          field.phase = 'ripe';
          field.workDone = 0;
        }
        break;
      case Season.Winter:
        if (field.phase !== 'stubble') {
          if (field.phase === 'ripe') {
            // Unharvested crops are lost to the frost.
          }
          field.phase = 'stubble';
          field.workDone = 0;
        }
        break;
    }
  }
  updateOxen(sim);
}

export function ploughTicksNeeded(field: Field): number {
  return field.w * field.h * PLOUGH_TICKS_PER_TILE;
}

export function sowTicksNeeded(field: Field): number {
  return field.w * field.h * SOW_TICKS_PER_TILE;
}

export function harvestTicksNeeded(field: Field): number {
  return field.w * field.h * HARVEST_TICKS_PER_TILE;
}

/** Applies one unit of worker effort to a field. Returns true if the phase completed. */
export function workField(sim: Simulation, field: Field, effort: number): boolean {
  switch (field.phase) {
    case 'ploughing': {
      field.workDone += effort;
      if (field.workDone >= ploughTicksNeeded(field)) {
        field.phase = 'sowing';
        field.workDone = 0;
      }
      return false;
    }
    case 'sowing': {
      field.workDone += effort;
      if (field.workDone >= sowTicksNeeded(field)) {
        field.phase = 'growing';
        field.workDone = 0;
      }
      return false;
    }
    case 'ripe': {
      field.workDone += effort;
      if (field.workDone >= harvestTicksNeeded(field)) {
        harvest(sim, field);
        return true;
      }
      return false;
    }
    default:
      return true;
  }
}

function harvest(sim: Simulation, field: Field): void {
  const slot = field.rotation[field.slotIndex];
  if (slot === 'fallow') return;
  const crop = CROPS[slot as Crop];
  const layer =
    crop.layer === 'grain'
      ? sim.world.fertilityGrain
      : crop.layer === 'vegetable'
        ? sim.world.fertilityVegetable
        : sim.world.fertilityFlax;
  let yieldUnits = 0;
  for (let ty = field.y; ty < field.y + field.h; ty++) {
    for (let tx = field.x; tx < field.x + field.w; tx++) {
      const i = sim.world.idx(tx, ty);
      const fert = layer[i];
      yieldUnits += crop.baseYield * Math.max(crop.yieldFloor, fert);
      layer[i] = Math.max(0, fert - crop.drain);
    }
  }
  const units = Math.max(1, Math.round(yieldUnits));
  stockAdd(field.stock, crop.harvestGood, units);
  sim.recordProduction(crop.harvestGood, units);
  field.phase = 'stubble';
  field.workDone = 0;
}

/** Fallow years and off-years restore the soil. Runs at rotation turnover. */
function applyRestoration(sim: Simulation, field: Field): void {
  const previous = field.rotation[(field.slotIndex + field.rotation.length - 1) % field.rotation.length];
  const layers = [sim.world.fertilityGrain, sim.world.fertilityVegetable, sim.world.fertilityFlax] as const;
  const usedLayer =
    previous === 'fallow'
      ? null
      : CROPS[previous as Crop].layer === 'grain'
        ? 0
        : CROPS[previous as Crop].layer === 'vegetable'
          ? 1
          : 2;
  for (let ty = field.y; ty < field.y + field.h; ty++) {
    for (let tx = field.x; tx < field.x + field.w; tx++) {
      const i = sim.world.idx(tx, ty);
      for (let l = 0; l < 3; l++) {
        const restore = previous === 'fallow' ? FALLOW_RESTORE : l === usedLayer ? 0 : OFF_LAYER_RESTORE;
        layers[l][i] = Math.min(1, layers[l][i] + restore);
      }
    }
  }
}

// --------------------------------------------------------------------
// Oxen: dispatched from hitching posts to fields being ploughed.

const OX_SPEED = WALK_SPEED * 0.7;

function updateOxen(sim: Simulation): void {
  for (const ox of sim.oxen.values()) {
    ox.px = ox.x;
    ox.py = ox.y;
    switch (ox.state) {
      case 'stabled': {
        // Find the nearest ploughing field without an ox.
        let best: Field | null = null;
        let bestDist = Infinity;
        for (const field of sim.fields.values()) {
          if (field.phase !== 'ploughing' || field.oxId !== null) continue;
          const d = Math.abs(field.x - ox.x) + Math.abs(field.y - ox.y);
          if (d < bestDist) {
            bestDist = d;
            best = field;
          }
        }
        if (best) {
          const spot = sim.findWalkableNear(best.x + (best.w >> 1), best.y + (best.h >> 1));
          const path = findPath(sim.world, Math.round(ox.x), Math.round(ox.y), spot.x, spot.y);
          if (path) {
            best.oxId = ox.id;
            ox.fieldId = best.id;
            ox.state = 'toField';
            ox.path = path;
            ox.pathIdx = 0;
          }
        }
        break;
      }
      case 'toField': {
        const field = ox.fieldId !== null ? sim.fields.get(ox.fieldId) : null;
        if (!field || field.phase !== 'ploughing') {
          releaseOx(sim, ox);
          break;
        }
        if (moveOx(sim, ox)) ox.state = 'working';
        break;
      }
      case 'working': {
        const field = ox.fieldId !== null ? sim.fields.get(ox.fieldId) : null;
        if (!field || field.phase !== 'ploughing') {
          releaseOx(sim, ox);
          break;
        }
        // An ox ploughs several times faster than a hand worker, and a
        // worker on the same field stacks on top.
        workField(sim, field, OX_PLOUGH_MULT * (sim.hasDev('heavyPlough') ? 1.5 : 1));
        break;
      }
      case 'returning': {
        if (moveOx(sim, ox)) ox.state = 'stabled';
        break;
      }
    }
  }
}

function releaseOx(sim: Simulation, ox: Ox): void {
  if (ox.fieldId !== null) {
    const field = sim.fields.get(ox.fieldId);
    if (field && field.oxId === ox.id) field.oxId = null;
    ox.fieldId = null;
  }
  const post = sim.buildings.get(ox.postId);
  if (post) {
    const spot = sim.findWalkableNear(post.x + 1, post.y + post.h);
    const path = findPath(sim.world, Math.round(ox.x), Math.round(ox.y), spot.x, spot.y);
    if (path) {
      ox.state = 'returning';
      ox.path = path;
      ox.pathIdx = 0;
      return;
    }
  }
  ox.state = 'stabled';
  ox.path = null;
}

function moveOx(_sim: Simulation, ox: Ox): boolean {
  if (!ox.path || ox.pathIdx >= ox.path.length) return true;
  let budget = OX_SPEED / TICKS_PER_SECOND;
  while (budget > 0 && ox.pathIdx < ox.path.length) {
    const node = ox.path[ox.pathIdx];
    const dx = node.x - ox.x;
    const dy = node.y - ox.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= budget) {
      ox.x = node.x;
      ox.y = node.y;
      budget -= dist;
      ox.pathIdx++;
    } else {
      ox.x += (dx / dist) * budget;
      ox.y += (dy / dist) * budget;
      budget = 0;
    }
  }
  return ox.pathIdx >= ox.path.length;
}
