import type { Simulation } from '../simulation';
import { Ladder, SiegeEngine, Unit } from '../entities';
import {
  ENGINES,
  EngineType,
  GATE_CAPTURE_RADIUS,
  GATE_CAPTURE_SECONDS,
  LADDER_HP,
  OIL_DAMAGE,
  OIL_RADIUS,
  OIL_REACH,
  OIL_RELOAD_SECONDS,
  TUNNEL_COLLAPSE_RADIUS,
  CARCASS_APPROVAL_HIT,
} from '../../data/siegeData';
import { UNITS, UnitType } from '../../data/unitData';
import { WallKind } from '../../data/castleData';
import { BUILDING_DATA } from '../../data/buildingData';
import { Good } from '../../data/goodsData';
import { stockGet, stockAdd } from '../entities';
import { TICKS_PER_SECOND } from '../../data/config';
import { findPath } from '../path';
import { applyDamage, rectDistance } from './combat';

/**
 * The five ways through a wall: rams at gates, engines at the wall
 * face, tunnellers underneath, ladders and towers over the top, and
 * assassins prising a gatehouse open. Plus the defender's answer,
 * boiling oil.
 */
export function updateSiege(sim: Simulation): void {
  updateEngines(sim);
  updateSpecialists(sim);
  updateTunnels(sim);
  updateOil(sim);
}

// --------------------------------------------------------------------
// Engines

function crewed(sim: Simulation, engine: SiegeEngine): boolean {
  const def = ENGINES[engine.type];
  let alive = 0;
  for (const id of engine.crewIds) {
    if (sim.units.has(id)) alive++;
  }
  return alive >= def.crew;
}

function updateEngines(sim: Simulation): void {
  for (const engine of [...sim.siegeEngines.values()]) {
    engine.px = engine.x;
    engine.py = engine.y;
    if (engine.hp <= 0) {
      sim.destroyEngine(engine);
      continue;
    }
    // Crew that has wandered off leaves the engine inert.
    engine.crewIds = engine.crewIds.filter((id) => sim.units.has(id));
    // The crew push the engine: they travel with it and shelter behind
    // it, rather than standing where they were first raised.
    for (let i = 0; i < engine.crewIds.length; i++) {
      const crew = sim.units.get(engine.crewIds[i]);
      if (!crew) continue;
      crew.x = engine.x - 1 + (i % 2);
      crew.y = engine.y + 1;
      crew.px = crew.x;
      crew.py = crew.y;
      crew.path = null;
      crew.order = { kind: 'idle' };
    }
    if (!crewed(sim, engine)) {
      // Short-handed: look for another engineer standing free.
      sim.crewEngine(engine);
      continue;
    }
    if (engine.cooldown > 0) engine.cooldown--;
    const def = ENGINES[engine.type];

    switch (engine.order.kind) {
      case 'idle':
        break;
      case 'move': {
        if (def.immobile && engine.planted) break;
        moveEngineTowards(sim, engine, engine.order.tx, engine.order.ty);
        if (atTile(engine, engine.order.tx, engine.order.ty)) {
          engine.order = { kind: 'idle' };
          if (def.immobile) engine.planted = true;
        }
        break;
      }
      case 'attackBuilding': {
        const target = sim.buildings.get(engine.order.buildingId);
        if (!target) {
          engine.order = { kind: 'idle' };
          break;
        }
        const cx = target.x + target.w / 2;
        const cy = target.y + target.h / 2;
        const dist = rectDistance(engine.x, engine.y, target.x, target.y, target.w, target.h);
        const reach = def.range > 0 ? def.range : 1.8;
        if (dist > reach) {
          if (def.immobile && engine.planted) break;
          moveEngineTowards(sim, engine, Math.round(cx), Math.round(cy));
          break;
        }
        if (def.immobile) engine.planted = true;
        if (engine.cooldown === 0 && def.damage > 0) {
          sim.damageBuilding(target, def.damage);
          engine.cooldown = Math.round(def.attackInterval * TICKS_PER_SECOND);
          if (engine.carcassLoaded) {
            // A carcass over the wall sickens the town it lands in.
            sim.fear = Math.min(20, sim.fear + CARCASS_APPROVAL_HIT);
            engine.carcassLoaded = false;
          }
        }
        break;
      }
      case 'attackWall': {
        const idx = engine.order.tileIdx;
        if (sim.world.walls[idx] === WallKind.None) {
          engine.order = { kind: 'idle' };
          break;
        }
        const tx = idx % sim.world.width;
        const ty = (idx / sim.world.width) | 0;
        const dist = Math.hypot(tx - engine.x, ty - engine.y);
        const reach = def.range > 0 ? def.range : 1.5;
        if (dist > reach) {
          if (def.immobile && engine.planted) break;
          moveEngineTowards(sim, engine, tx, ty);
          break;
        }
        if (def.immobile) engine.planted = true;
        if (engine.cooldown === 0 && def.damage > 0) {
          sim.damageWall(idx, def.damage);
          engine.cooldown = Math.round(def.attackInterval * TICKS_PER_SECOND);
        }
        break;
      }
      case 'assault': {
        // A siege tower rolls to the wall and opens a way up.
        const idx = engine.order.tileIdx;
        const tx = idx % sim.world.width;
        const ty = (idx / sim.world.width) | 0;
        if (Math.hypot(tx - engine.x, ty - engine.y) > 2) {
          moveEngineTowards(sim, engine, tx, ty);
          break;
        }
        if (def.deliversTroops) sim.openWallAccessAt(Math.round(engine.x), Math.round(engine.y), idx);
        engine.order = { kind: 'idle' };
        break;
      }
    }
  }
}

function atTile(engine: SiegeEngine, tx: number, ty: number): boolean {
  return Math.hypot(tx - engine.x, ty - engine.y) < 1;
}

function moveEngineTowards(sim: Simulation, engine: SiegeEngine, tx: number, ty: number): void {
  const def = ENGINES[engine.type];
  if (def.speed <= 0) return;
  if (!engine.path || engine.pathIdx >= engine.path.length || sim.tick % 40 === 0) {
    const spot = sim.findWalkableNear(tx, ty);
    const path = findPath(sim.world, Math.round(engine.x), Math.round(engine.y), spot.x, spot.y, {
      hostile: engine.faction !== 0,
    });
    if (!path) return;
    engine.path = path;
    engine.pathIdx = 0;
  }
  let budget = def.speed / TICKS_PER_SECOND;
  while (budget > 0 && engine.pathIdx < engine.path.length) {
    const node = engine.path[engine.pathIdx];
    const dx = node.x - engine.x;
    const dy = node.y - engine.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= budget) {
      engine.x = node.x;
      engine.y = node.y;
      budget -= dist;
      engine.pathIdx++;
    } else {
      engine.x += (dx / dist) * budget;
      engine.y += (dy / dist) * budget;
      budget = 0;
    }
  }
}

// --------------------------------------------------------------------
// Laddermen, tunnellers and assassins

function updateSpecialists(sim: Simulation): void {
  for (const unit of sim.units.values()) {
    const def = UNITS[unit.type];
    if (unit.oilCooldown > 0) unit.oilCooldown--;

    if (def.placesLadder && unit.siegeWorkTicks > 0) {
      unit.siegeWorkTicks--;
      if (unit.siegeWorkTicks === 0) placeLadderFrom(sim, unit);
      continue;
    }
    if (def.tunnels && unit.siegeWorkTicks > 0) {
      // Progress is tracked on the tunnel itself.
      continue;
    }
    if (def.canClimbWalls && unit.capturingBuildingId !== null) {
      const gate = sim.buildings.get(unit.capturingBuildingId);
      if (!gate) {
        unit.capturingBuildingId = null;
        unit.siegeWorkTicks = 0;
        continue;
      }
      const cx = gate.x + gate.w / 2;
      const cy = gate.y + gate.h / 2;
      if (Math.hypot(cx - unit.x, cy - unit.y) > GATE_CAPTURE_RADIUS) {
        unit.siegeWorkTicks = GATE_CAPTURE_SECONDS * TICKS_PER_SECOND;
        continue;
      }
      unit.siegeWorkTicks--;
      if (unit.siegeWorkTicks <= 0) {
        sim.captureGate(gate, unit.faction);
        unit.capturingBuildingId = null;
      }
    }
  }
}

/** Props a ladder against the nearest wall tile the man is standing by. */
function placeLadderFrom(sim: Simulation, unit: Unit): void {
  const ux = Math.round(unit.x);
  const uy = Math.round(unit.y);
  let best = -1;
  let bestDist = Infinity;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = ux + dx;
      const y = uy + dy;
      if (!sim.world.inBounds(x, y) || !sim.world.isWallWalk(x, y)) continue;
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        best = sim.world.idx(x, y);
      }
    }
  }
  if (best === -1) return;
  const ladder: Ladder = {
    id: sim.nextLadderIdValue(),
    faction: unit.faction,
    footIdx: sim.world.idx(ux, uy),
    topIdx: best,
    hp: LADDER_HP,
  };
  sim.ladders.set(ladder.id, ladder);
  // The ladder joins ground to wall top at both ends.
  sim.world.wallAccess[ladder.footIdx] = 1;
  sim.world.wallAccess[ladder.topIdx] = 1;
  sim.world.markChanged(ladder.footIdx);
  sim.world.markChanged(ladder.topIdx);
  // A ladderman carries one ladder and no more.
  sim.units.delete(unit.id);
}

function updateTunnels(sim: Simulation): void {
  for (const tunnel of [...sim.tunnels.values()]) {
    const digger = sim.units.get(tunnel.diggerId);
    if (!digger) {
      sim.tunnels.delete(tunnel.id);
      continue;
    }
    const tx = tunnel.targetIdx % sim.world.width;
    const ty = (tunnel.targetIdx / sim.world.width) | 0;
    // The digger must stay by the mouth of his tunnel.
    if (Math.hypot(tx - digger.x, ty - digger.y) > 3.5) continue;
    tunnel.ticksLeft--;
    if (tunnel.ticksLeft > 0) continue;
    // The props are fired and the wall comes down.
    sim.collapseWall(tunnel.targetIdx, TUNNEL_COLLAPSE_RADIUS);
    sim.tunnels.delete(tunnel.id);
    digger.siegeWorkTicks = 0;
  }
}

// --------------------------------------------------------------------
// Boiling oil

function updateOil(sim: Simulation): void {
  for (const unit of sim.units.values()) {
    if (unit.type !== UnitType.Engineer || unit.oilCooldown > 0) continue;
    // An engineer on a wall or in a gatehouse pours on whoever is below.
    const holding = sim.oilPotAt(unit);
    if (!holding) continue;
    const onWorks = unit.onWall || sim.inOwnGatehouse(unit);
    if (!onWorks) continue;
    let poured = false;
    for (const enemy of [...sim.units.values()]) {
      if (enemy.faction === unit.faction || enemy.hp <= 0) continue;
      if (Math.hypot(enemy.x - unit.x, enemy.y - unit.y) > OIL_REACH) continue;
      // Scald everyone in the splash, not just the man who tripped it.
      for (const victim of [...sim.units.values()]) {
        if (victim.faction === unit.faction || victim.hp <= 0) continue;
        if (Math.hypot(victim.x - enemy.x, victim.y - enemy.y) > OIL_RADIUS) continue;
        applyDamage(sim, null, victim, OIL_DAMAGE, 'fire', false);
      }
      poured = true;
      break;
    }
    if (poured) {
      sim.consumeOilPot();
      unit.oilCooldown = OIL_RELOAD_SECONDS * TICKS_PER_SECOND;
    }
  }
}

// --------------------------------------------------------------------
// Construction helpers used by the simulation's command handlers

export function engineCost(sim: Simulation, type: EngineType): { gold: number; planks: number } {
  const def = ENGINES[type];
  const discount = sim.hasDev('siegeEngineering') ? SIEGE_DISCOUNT : 1;
  return { gold: Math.round(def.goldCost * discount), planks: Math.max(1, Math.round(def.plankCost * discount)) };
}

const SIEGE_DISCOUNT = 0.7;

/** Whether the lord can pay for an engine and has a workshop for it. */
export function canBuildEngine(sim: Simulation, type: EngineType): { ok: boolean; reason: string } {
  let workshop = false;
  for (const b of sim.buildings.values()) {
    if (b.built && BUILDING_DATA[b.type].name === 'Siege workshop') workshop = true;
  }
  if (!workshop) return { ok: false, reason: 'No siege workshop' };
  const cost = engineCost(sim, type);
  if (sim.purse < cost.gold) return { ok: false, reason: 'Not enough purse gold' };
  let planks = 0;
  for (const b of sim.storagesAccepting(Good.Planks)) {
    planks += stockGet(b.stock, Good.Planks) - stockGet(b.reservedStock, Good.Planks);
  }
  if (planks < cost.planks) return { ok: false, reason: 'Not enough planks' };
  // Engines need engineers standing free to crew them.
  let free = 0;
  for (const unit of sim.units.values()) {
    if (unit.faction === 0 && unit.type === UnitType.Engineer && unit.crewingEngineId === null) free++;
  }
  if (free < ENGINES[type].crew) return { ok: false, reason: 'Not enough free engineers' };
  return { ok: true, reason: '' };
}

export { stockAdd };
