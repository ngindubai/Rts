import type { Simulation } from '../simulation';
import { Building, Projectile, Unit } from '../entities';
import {
  AGGRO_RADIUS,
  ATTACK_REACH,
  CRENELLATION_COVER,
  DAMAGE_MULTIPLIERS,
  DAMAGE_VARIANCE,
  MILITIA_COURAGE_MULT,
  MILITIA_DAMAGE_MULT,
  MORALE,
  PIKE_VS_MOUNTED,
  PROJECTILE_SPEED,
  SIEGE_ACCURACY_VS_UNIT,
  SIEGE_VS_STRUCTURE,
  SPEAR_VS_MOUNTED,
  UNITS,
  UnitType,
} from '../../data/unitData';
import { WALL_DAMAGE_BONUS, WALL_RANGE_BONUS, WallKind } from '../../data/castleData';
import { TICKS_PER_SECOND, WINTER_MOVE_PENALTY } from '../../data/config';
import { Season } from '../calendar';
import { adjacentTiles, findPath } from '../path';
import { PathNode } from '../entities';

/**
 * Unit movement, target acquisition, damage resolution, projectiles
 * and morale. Deterministic: iteration is id-ordered and every random
 * draw comes from the sim RNG.
 */
export function updateCombat(sim: Simulation): void {
  const winter = sim.calendar.season === Season.Winter;
  const seasonMult = winter ? 1 - WINTER_MOVE_PENALTY : 1;

  for (const unit of sim.units.values()) {
    unit.px = unit.x;
    unit.py = unit.y;
    unit.onWall = isOnWall(sim, unit);
    if (unit.cooldown > 0) unit.cooldown--;
    updateMorale(sim, unit, winter);
    if (unit.order.kind === 'rout') {
      updateRout(sim, unit, seasonMult);
      continue;
    }
    updateUnit(sim, unit, seasonMult);
  }

  updateProjectiles(sim);
  reapDead(sim);
}

/** Distance from a point to the nearest edge of a tile rectangle. */
export function rectDistance(px: number, py: number, x: number, y: number, w: number, h: number): number {
  const dx = Math.max(x - px, 0, px - (x + w - 1));
  const dy = Math.max(y - py, 0, py - (y + h - 1));
  return Math.hypot(dx, dy);
}

function isOnWall(sim: Simulation, unit: Unit): boolean {
  const x = Math.round(unit.x);
  const y = Math.round(unit.y);
  if (!sim.world.inBounds(x, y)) return false;
  const wall = sim.world.walls[sim.world.idx(x, y)] as WallKind;
  return wall === WallKind.Stone || wall === WallKind.HighStone || wall === WallKind.Palisade || wall === WallKind.Stairs;
}

// --------------------------------------------------------------------
// Morale

function updateMorale(sim: Simulation, unit: Unit, _winter: boolean): void {
  const def = UNITS[unit.type];
  if (def.courage >= 999) return; // the lord and his retinue never break
  // Break first, then recover: a man whose nerve is gone runs before
  // he catches his breath.
  if (unit.courage <= 0 && unit.order.kind !== 'rout') {
    unit.order = { kind: 'rout', untilTick: sim.tick + MORALE.rallySeconds * TICKS_PER_SECOND };
    unit.path = null;
    unit.pathIdx = 0;
    return;
  }
  const cap = maxCourage(sim, unit);
  if (unit.courage < cap) {
    unit.courage = Math.min(cap, unit.courage + MORALE.recoverPerSecond / TICKS_PER_SECOND);
  }
}

/** Base courage plus the banner and wall steadying bonuses. */
export function maxCourage(sim: Simulation, unit: Unit): number {
  const def = UNITS[unit.type];
  let cap = def.courage * (unit.militia ? MILITIA_COURAGE_MULT : 1);
  if (unit.onWall) cap += MORALE.wallBonus;
  // The lord's banner, and his guard's, steady nearby friends.
  for (const other of sim.units.values()) {
    if (other.faction !== unit.faction) continue;
    if (other.type !== UnitType.Lord && other.type !== UnitType.RetinueGuard) continue;
    if (Math.hypot(other.x - unit.x, other.y - unit.y) <= MORALE.bannerRadius) {
      cap += MORALE.bannerBonus;
      break;
    }
  }
  return cap;
}

function updateRout(sim: Simulation, unit: Unit, seasonMult: number): void {
  const order = unit.order as Extract<Unit['order'], { kind: 'rout' }>;
  if (sim.tick >= order.untilTick) {
    unit.courage = Math.max(unit.courage, MORALE.rallyCourage);
    unit.order = { kind: 'idle' };
    unit.path = null;
    return;
  }
  if (!unit.path || unit.pathIdx >= unit.path.length) {
    // Flee towards home: the faction's muster point.
    const home = sim.factionHome(unit.faction);
    const path = findPath(sim.world, Math.round(unit.x), Math.round(unit.y), home.x, home.y, {
      hostile: unit.faction !== 0,
    });
    if (path) {
      unit.path = path;
      unit.pathIdx = 0;
    } else {
      return;
    }
  }
  moveUnit(sim, unit, seasonMult * MORALE.routSpeedMult);
}

// --------------------------------------------------------------------
// Orders and targeting

function updateUnit(sim: Simulation, unit: Unit, seasonMult: number): void {
  const def = UNITS[unit.type];

  switch (unit.order.kind) {
    case 'idle': {
      // Even a unit standing its ground strikes what comes close; a
      // stand-ground unit simply will not chase beyond its reach.
      const radius =
        unit.stance === 'aggressive'
          ? AGGRO_RADIUS * 1.5
          : unit.stance === 'standGround'
            ? Math.max(ATTACK_REACH, def.range > 0 ? effectiveRange(unit) : ATTACK_REACH)
            : AGGRO_RADIUS;
      const target = acquireTarget(sim, unit, radius);
      if (target) {
        unit.order = { kind: 'attack', targetId: target.id };
        return;
      }
      // Nothing living in reach: shoot at the engines instead.
      const engine = acquireEngine(sim, unit, radius);
      if (engine) unit.order = { kind: 'attackEngine', engineId: engine.id };
      return;
    }
    case 'move': {
      const order = unit.order;
      if (order.attackMove) {
        const target = acquireTarget(sim, unit, AGGRO_RADIUS);
        if (target) {
          unit.order = { kind: 'attack', targetId: target.id };
          unit.path = null;
          return;
        }
      }
      if (!unit.path) {
        const path = findPath(sim.world, Math.round(unit.x), Math.round(unit.y), order.tx, order.ty, {
          hostile: unit.faction !== 0,
          garrison: true,
        });
        if (!path) {
          unit.order = { kind: 'idle' };
          return;
        }
        unit.path = path;
        unit.pathIdx = 0;
      }
      if (moveUnit(sim, unit, seasonMult)) unit.order = { kind: 'idle' };
      return;
    }
    case 'patrol': {
      const order = unit.order;
      const target = acquireTarget(sim, unit, AGGRO_RADIUS);
      if (target) {
        unit.order = { kind: 'attack', targetId: target.id };
        unit.path = null;
        return;
      }
      const goal = order.towardB ? { x: order.bx, y: order.by } : { x: order.ax, y: order.ay };
      if (!unit.path) {
        const path = findPath(sim.world, Math.round(unit.x), Math.round(unit.y), goal.x, goal.y, {
          hostile: unit.faction !== 0,
        });
        if (!path) {
          order.towardB = !order.towardB;
          return;
        }
        unit.path = path;
        unit.pathIdx = 0;
      }
      if (moveUnit(sim, unit, seasonMult)) {
        order.towardB = !order.towardB;
        unit.path = null;
      }
      return;
    }
    case 'attack': {
      const target = sim.units.get(unit.order.targetId);
      if (!target || target.hp <= 0) {
        unit.order = { kind: 'idle' };
        unit.path = null;
        return;
      }
      const dist = Math.hypot(target.x - unit.x, target.y - unit.y);
      const reach = def.range > 0 ? effectiveRange(unit) : ATTACK_REACH;
      if (dist <= reach) {
        unit.path = null;
        // Horse archers loose while moving; everyone else halts.
        if (unit.cooldown === 0) attack(sim, unit, target);
        unit.chargeDistance = 0;
        return;
      }
      // A unit holding its ground never gives chase.
      if (unit.stance === 'standGround') {
        unit.order = { kind: 'idle' };
        return;
      }
      // Close the distance, re-pathing periodically as the target moves.
      if (!unit.path || unit.pathIdx >= unit.path.length || sim.tick % 20 === 0) {
        const path = findPath(sim.world, Math.round(unit.x), Math.round(unit.y), Math.round(target.x), Math.round(target.y), {
          hostile: unit.faction !== 0,
        });
        if (!path) {
          unit.order = { kind: 'idle' };
          return;
        }
        unit.path = path;
        unit.pathIdx = 0;
      }
      const before = { x: unit.x, y: unit.y };
      moveUnit(sim, unit, seasonMult);
      unit.chargeDistance += Math.hypot(unit.x - before.x, unit.y - before.y);
      return;
    }
    case 'attackEngine': {
      const engine = sim.siegeEngines.get(unit.order.engineId);
      if (!engine || engine.hp <= 0) {
        unit.order = { kind: 'idle' };
        unit.path = null;
        return;
      }
      const dist = Math.hypot(engine.x - unit.x, engine.y - unit.y);
      const reach = def.range > 0 ? effectiveRange(unit) : ATTACK_REACH;
      if (dist <= reach) {
        unit.path = null;
        if (unit.cooldown === 0) {
          unit.cooldown = Math.round(def.attackInterval * TICKS_PER_SECOND);
          // Engines are structures: siege and fire tell, blades do not.
          let damage = outgoingDamage(sim, unit);
          if (def.damageType === 'siege') damage *= SIEGE_VS_STRUCTURE;
          else if (def.damageType === 'fire') damage *= 2;
          else damage *= 0.5;
          engine.hp -= damage;
        }
        return;
      }
      if (unit.stance === 'standGround') {
        unit.order = { kind: 'idle' };
        return;
      }
      if (!unit.path || unit.pathIdx >= unit.path.length || sim.tick % 20 === 0) {
        const path = findPath(sim.world, Math.round(unit.x), Math.round(unit.y), Math.round(engine.x), Math.round(engine.y), {
          hostile: unit.faction !== 0,
        });
        if (!path) {
          unit.order = { kind: 'idle' };
          return;
        }
        unit.path = path;
        unit.pathIdx = 0;
      }
      moveUnit(sim, unit, seasonMult);
      return;
    }
    case 'attackBuilding': {
      const building = sim.buildings.get(unit.order.buildingId);
      if (!building) {
        unit.order = { kind: 'idle' };
        return;
      }
      // Measure to the nearest point of the footprint, not its centre,
      // so a big building is reachable from any face.
      const dist = rectDistance(unit.x, unit.y, building.x, building.y, building.w, building.h);
      const reach = Math.max(def.range, ATTACK_REACH);
      if (dist <= reach) {
        unit.path = null;
        if (unit.cooldown === 0) attackBuilding(sim, unit, building);
        return;
      }
      if (!unit.path || unit.pathIdx >= unit.path.length) {
        const sx = Math.round(unit.x);
        const sy = Math.round(unit.y);
        const spots = adjacentTiles(sim.world, building.x, building.y, building.w, building.h, sx, sy, {
          hostile: unit.faction !== 0,
        });
        let found: PathNode[] | null = null;
        for (let i = 0; i < Math.min(6, spots.length) && !found; i++) {
          found = findPath(sim.world, sx, sy, spots[i].x, spots[i].y, { hostile: unit.faction !== 0 });
        }
        if (!found || found.length === 0) {
          unit.order = { kind: 'idle' };
          return;
        }
        unit.path = found;
        unit.pathIdx = 0;
      }
      moveUnit(sim, unit, seasonMult);
      return;
    }
  }
}

/** Range including the wall height bonus. */
export function effectiveRange(unit: Unit): number {
  const def = UNITS[unit.type];
  return def.range * (unit.onWall ? 1 + WALL_RANGE_BONUS : 1);
}

/** Nearest visible enemy within radius, or null. Assassins hide until close. */
function acquireTarget(sim: Simulation, unit: Unit, radius: number): Unit | null {
  const def = UNITS[unit.type];
  const searchRadius = Math.max(radius, def.range > 0 ? effectiveRange(unit) : 0);
  let best: Unit | null = null;
  let bestDist = Infinity;
  for (const other of sim.units.values()) {
    if (other.faction === unit.faction || other.hp <= 0) continue;
    if (other.order.kind === 'rout' && unit.stance === 'defensive') continue;
    const otherDef = UNITS[other.type];
    const d = Math.hypot(other.x - unit.x, other.y - unit.y);
    // Assassins go unseen until they are almost upon you.
    if (otherDef.stealthRange !== undefined && d > otherDef.stealthRange) continue;
    if (d <= searchRadius && d < bestDist) {
      bestDist = d;
      best = other;
    }
  }
  return best;
}

/** Nearest enemy siege engine within radius, or null. */
function acquireEngine(sim: Simulation, unit: Unit, radius: number) {
  const searchRadius = Math.max(radius, UNITS[unit.type].range > 0 ? effectiveRange(unit) : 0);
  let best = null;
  let bestDist = Infinity;
  for (const engine of sim.siegeEngines.values()) {
    if (engine.faction === unit.faction || engine.hp <= 0) continue;
    const d = Math.hypot(engine.x - unit.x, engine.y - unit.y);
    if (d <= searchRadius && d < bestDist) {
      bestDist = d;
      best = engine;
    }
  }
  return best;
}

// --------------------------------------------------------------------
// Damage

function attack(sim: Simulation, unit: Unit, target: Unit): void {
  const def = UNITS[unit.type];
  unit.cooldown = Math.round(def.attackInterval * TICKS_PER_SECOND);
  if (def.damage <= 0) return;
  if (def.range > 0) {
    // Real projectiles with travel time.
    const p: Projectile = {
      id: sim.nextProjectileIdValue(),
      faction: unit.faction,
      x: unit.x,
      y: unit.y,
      px: unit.x,
      py: unit.y,
      tx: target.x,
      ty: target.y,
      t: 0,
      speed: PROJECTILE_SPEED,
      damage: outgoingDamage(sim, unit),
      damageType: def.damageType,
      targetId: target.id,
      fromWall: unit.onWall,
    };
    sim.projectiles.set(p.id, p);
    return;
  }
  applyDamage(sim, unit, target, outgoingDamage(sim, unit), def.damageType, false);
}

/** Damage before the target's armour and cover are applied. */
export function outgoingDamage(sim: Simulation, unit: Unit): number {
  const def = UNITS[unit.type];
  let damage = def.damage;
  if (unit.militia) damage *= MILITIA_DAMAGE_MULT;
  // Knights hit hardest at the end of a charge.
  if (def.chargeBonus && unit.chargeDistance > 4) damage += def.chargeBonus;
  if (unit.type === UnitType.Archer && sim.hasDev('fletchingMastery')) damage *= 1.1;
  if (unit.onWall) damage *= 1 + WALL_DAMAGE_BONUS;
  // Blows land unevenly; without this identical armies fight in lockstep.
  damage *= 1 + sim.rng.float(-DAMAGE_VARIANCE, DAMAGE_VARIANCE);
  return damage;
}

/** Resolves damage through the multiplier table, cover and anti-cavalry. */
export function applyDamage(
  sim: Simulation,
  attacker: Unit | null,
  target: Unit,
  raw: number,
  type: import('../../data/unitData').DamageType,
  ranged: boolean,
): void {
  const targetDef = UNITS[target.type];
  let damage = raw * DAMAGE_MULTIPLIERS[type][targetDef.armour];

  if (attacker) {
    const attackerDef = UNITS[attacker.type];
    if (targetDef.mounted) {
      if (attackerDef.name === 'Spearman') damage *= SPEAR_VS_MOUNTED;
      else if (attackerDef.name === 'Pikeman') damage *= PIKE_VS_MOUNTED;
    }
    if (type === 'siege') damage *= SIEGE_ACCURACY_VS_UNIT;
  }

  // Crenellated walls halve incoming arrow fire.
  if (ranged && target.onWall) {
    const idx = sim.world.idx(Math.round(target.x), Math.round(target.y));
    if (sim.world.crenellated[idx] === 1) damage *= CRENELLATION_COVER;
  }

  // A crew sheltering behind their engine, or troops behind a mantlet,
  // take far less from arrows.
  if (ranged) damage *= 1 - sim.coverAt(target);

  target.hp -= damage;
  target.courage -= damage * MORALE.perDamage;
  if (target.hp <= 0) onUnitKilled(sim, target);
}

function attackBuilding(sim: Simulation, unit: Unit, building: Building): void {
  const def = UNITS[unit.type];
  unit.cooldown = Math.round(def.attackInterval * TICKS_PER_SECOND);
  // Torch-bearers do their real work by setting the place alight.
  if (def.ignitesBuildings) sim.tryIgnite(building);
  if (def.damage <= 0) return;
  let damage = def.damage;
  // Only siege damage truly bites stone; hacking at it is near futile.
  if (def.damageType === 'siege') damage *= SIEGE_VS_STRUCTURE;
  else if (def.damageType === 'fire') damage *= 2;
  else damage *= 0.15;
  sim.damageBuilding(building, damage);
}

function onUnitKilled(sim: Simulation, unit: Unit): void {
  // Nearby friends lose heart.
  for (const other of sim.units.values()) {
    if (other.faction !== unit.faction || other.id === unit.id) continue;
    if (Math.hypot(other.x - unit.x, other.y - unit.y) <= MORALE.allyDeathRadius) {
      other.courage -= MORALE.allyDeathLoss;
    }
  }
  sim.onUnitDeath(unit);
}

function reapDead(sim: Simulation): void {
  for (const unit of [...sim.units.values()]) {
    if (unit.hp <= 0) sim.units.delete(unit.id);
  }
}

// --------------------------------------------------------------------
// Movement

function moveUnit(sim: Simulation, unit: Unit, speedScale: number): boolean {
  if (!unit.path || unit.pathIdx >= unit.path.length) return true;
  const def = UNITS[unit.type];
  let budget = (def.speed * speedScale) / TICKS_PER_SECOND;
  while (budget > 0 && unit.pathIdx < unit.path.length) {
    const node = unit.path[unit.pathIdx];
    const dx = node.x - unit.x;
    const dy = node.y - unit.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= budget) {
      unit.x = node.x;
      unit.y = node.y;
      budget -= dist;
      unit.pathIdx++;
      sim.checkTrap(unit);
    } else {
      unit.x += (dx / dist) * budget;
      unit.y += (dy / dist) * budget;
      budget = 0;
    }
  }
  return unit.pathIdx >= unit.path.length;
}

// --------------------------------------------------------------------
// Projectiles

function updateProjectiles(sim: Simulation): void {
  for (const p of [...sim.projectiles.values()]) {
    p.px = p.x;
    p.py = p.y;
    const target = sim.units.get(p.targetId);
    // Arrows lead their mark but do not home; they fly to where it was.
    if (target && target.hp > 0) {
      p.tx = target.x;
      p.ty = target.y;
    }
    const dx = p.tx - p.x;
    const dy = p.ty - p.y;
    const dist = Math.hypot(dx, dy);
    const step = p.speed / TICKS_PER_SECOND;
    if (dist <= step) {
      p.x = p.tx;
      p.y = p.ty;
      if (target && target.hp > 0 && target.faction !== p.faction) {
        applyDamage(sim, null, target, p.damage, p.damageType, true);
      }
      sim.projectiles.delete(p.id);
      continue;
    }
    p.x += (dx / dist) * step;
    p.y += (dy / dist) * step;
    p.t = Math.min(1, p.t + step / Math.max(1, dist + step));
  }
}
