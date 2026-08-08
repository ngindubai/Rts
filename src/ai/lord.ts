import type { Simulation } from '../sim/simulation';
import { Building, SiegeEngine, Unit } from '../sim/entities';
import {
  AI_FOOD_FLOOR,
  AI_FOOD_PER_SOLDIER,
  AI_INCOME,
  BEHAVIOURS,
  Behaviour,
  DIFFICULTIES,
  Difficulty,
  PersonalityDef,
  PERSONALITIES,
} from '../data/aiData';
import { BUILDING_DATA, BuildingType } from '../data/buildingData';
import { UNITS, UnitType } from '../data/unitData';
import { WALL_DATA, WallKind, TrapKind, MoatState } from '../data/castleData';
import { ENGINES, EngineType } from '../data/siegeData';
import { TICKS_PER_SECOND } from '../data/config';
import { Season } from '../sim/calendar';
import { findPath } from '../sim/path';

export type LordPhase = 'develop' | 'fortify' | 'raid' | 'siege' | 'defend' | 'rebuild';

/** One rival lord: its purse, its town, its army and its intentions. */
export interface Lord {
  faction: number;
  personalityId: string;
  difficulty: Difficulty;
  behaviour: Behaviour;
  alive: boolean;
  /** Home tile: the centre of its town and castle. */
  hx: number;
  hy: number;
  /** The Lord unit; when it dies, the lord is eliminated. */
  lordUnitId: number | null;
  /** Simplified internal economy. */
  gold: number;
  timber: number;
  stone: number;
  food: number;
  /** Blackboard. */
  phase: LordPhase;
  buildStep: number;
  /** Wall tiles the lord intends to hold, for rebuilding breaches. */
  plannedWalls: number[];
  ticksToAttack: number;
  /** Host size at the moment the current push set out. */
  waveStartStrength: number;
  attacking: boolean;
  targetFaction: number | null;
  /** Set when the lord has said a line, so it says each one once. */
  saidGreeting: boolean;
  lastTaunt: string;
}

export interface AiSetup {
  personalityId: string;
  difficulty: Difficulty;
  behaviour: Behaviour;
}

function personality(lord: Lord): PersonalityDef {
  return PERSONALITIES[lord.personalityId];
}

/**
 * Utility-driven state machine per lord. Each lord runs on its own
 * cadence: it earns from the buildings it actually owns, raises its
 * town and castle for real, recruits toward a personality composition,
 * and picks a phase by scoring its situation.
 */
export function updateAi(sim: Simulation): void {
  for (const lord of sim.lords.values()) {
    if (!lord.alive) continue;
    accrueIncome(sim, lord);
    const cadence = DIFFICULTIES[lord.difficulty].cadence;
    // Stagger lords so eight of them never think on the same tick.
    if ((sim.tick + lord.faction * 7) % cadence !== 0) {
      runContinuous(sim, lord);
      continue;
    }
    choosePhase(sim, lord);
    act(sim, lord);
    runContinuous(sim, lord);
  }
}

// --------------------------------------------------------------------
// Economy

function ownedBuildings(sim: Simulation, lord: Lord): Building[] {
  const result: Building[] = [];
  for (const b of sim.buildings.values()) {
    if (b.faction === lord.faction && b.built) result.push(b);
  }
  return result;
}

/**
 * A simplified model, but keyed to real buildings: burn a lord's
 * granary or its woodcutter camps and its income genuinely falls.
 */
function accrueIncome(sim: Simulation, lord: Lord): void {
  const handicap = DIFFICULTIES[lord.difficulty].income;
  const per = 1 / TICKS_PER_SECOND;
  let gold = AI_INCOME.baseGoldPerSecond;
  let timber = AI_INCOME.baseTimberPerSecond;
  let stone = AI_INCOME.baseStonePerSecond;
  let food = 0;
  for (const b of ownedBuildings(sim, lord)) {
    const def = BUILDING_DATA[b.type];
    gold += AI_INCOME.goldPerBuildingPerSecond;
    if (b.type === BuildingType.WoodcutterCamp || b.type === BuildingType.Sawpit) {
      timber += AI_INCOME.timberPerCampPerSecond;
    }
    if (b.type === BuildingType.Quarry) stone += AI_INCOME.stonePerQuarryPerSecond;
    if (b.type === BuildingType.TradingPost || b.type === BuildingType.MarketSquare) {
      stone += AI_INCOME.stonePerQuarryPerSecond * 0.4;
    }
    if (def.kind === 'farm' || b.type === BuildingType.Granary || b.type === BuildingType.Pigsty) {
      food += AI_INCOME.foodPerFarmPerSecond;
    }
  }
  // Winter starves an unprepared lord as surely as it does the player.
  if (sim.calendar.season === Season.Winter) food *= 0.35;

  let soldiers = 0;
  for (const unit of sim.units.values()) {
    if (unit.faction === lord.faction && unit.type !== UnitType.Lord) soldiers++;
  }
  food -= soldiers * AI_FOOD_PER_SOLDIER;

  lord.gold += gold * handicap * per;
  lord.timber += timber * handicap * per;
  lord.stone += stone * handicap * per;
  lord.food = Math.max(0, lord.food + food * handicap * per);
}

// --------------------------------------------------------------------
// Phase choice

function choosePhase(sim: Simulation, lord: Lord): void {
  const p = personality(lord);
  const behaviour = BEHAVIOURS[lord.behaviour];
  const host = countHost(sim, lord.faction);
  const enemiesAtHome = enemiesNearHome(sim, lord);
  const breaches = countBreaches(sim, lord);

  // Something at the gates always wins.
  if (enemiesAtHome > 0) {
    lord.phase = 'defend';
    return;
  }
  // With no rival left there is nothing to march on: get back to work.
  if (!anyRival(sim, lord)) {
    lord.attacking = false;
    lord.phase = wallCompletion(sim, lord) < 1 && canAffordWallTile(sim, lord) ? 'fortify' : 'develop';
    return;
  }
  if (!lord.attacking && breaches > 0 && canAffordWallTile(sim, lord)) {
    lord.phase = 'rebuild';
    return;
  }
  // A push already under way continues until it is spent.
  if (lord.attacking) {
    const spent = host < lord.waveStartStrength * (1 - p.retreatThreshold);
    if (spent || host === 0) {
      lord.attacking = false;
      lord.phase = 'develop';
      speak(sim, lord, p.taunts.losing);
    } else {
      lord.phase = 'siege';
    }
    return;
  }

  const wallScore = wallCompletion(sim, lord);
  const townScore = lord.buildStep / Math.max(1, p.buildOrder.length);
  const readyToAttack = lord.ticksToAttack <= 0 && host >= Math.round(p.waveSize * DIFFICULTIES[lord.difficulty].waveScale);

  if (readyToAttack) {
    lord.phase = host >= p.waveSize * 1.5 || p.siegeBias > 0.5 ? 'siege' : 'raid';
    return;
  }
  // Otherwise build the thing that is furthest behind, weighted by
  // how much this lord cares about walls versus town.
  // Walls generally come after the means to raise a host, since a
  // perfect circuit with nobody inside it is how a lord loses slowly.
  // A committed turtle is the exception: walling early is the whole of
  // its character, so it does not wait for a barracks.
  const mayFortify = p.fortifyBias >= 0.6 || hasMilitaryBase(sim, lord) || lord.buildStep >= p.buildOrder.length;
  // How far ahead of its town a lord is willing to let its walls run.
  // A turtle wants its circuit well ahead of its buildings; a raider
  // is content to let the wall lag behind.
  const wallAppetite = 0.5 + 1.6 * p.fortifyBias;
  if (mayFortify && wallScore < townScore * wallAppetite && canAffordWallTile(sim, lord)) {
    lord.phase = 'fortify';
    return;
  }
  // A raider with an appetite goes out even without a full wave.
  if (lord.ticksToAttack <= 0 && host >= 3 && behaviour.raidAppetite > 1) {
    lord.phase = 'raid';
    return;
  }
  lord.phase = 'develop';
}

/**
 * Enough materials in hand for another stretch of wall, over and above
 * what the next building in the order needs. A lord that spends its
 * last stone on a parapet can never raise the barracks behind it.
 */
function canAffordWallTile(sim: Simulation, lord: Lord): boolean {
  const p = personality(lord);
  const def = WALL_DATA[p.castle.wall]!;
  let reserveTimber = 0;
  let reserveStone = 0;
  if (lord.buildStep < p.buildOrder.length) {
    const next = p.buildOrder[lord.buildStep];
    reserveTimber = costOf(next.building, 'timber');
    reserveStone = costOf(next.building, 'stone');
  }
  void sim;
  return p.castle.wall === WallKind.Palisade
    ? lord.timber >= def.cost.qty * 4 + reserveTimber
    : lord.stone >= def.cost.qty * 4 + reserveStone;
}

/** True while some other lord, or the player, is still in the war. */
function anyRival(sim: Simulation, lord: Lord): boolean {
  if (sim.playerAlive) return true;
  for (const other of sim.lords.values()) {
    if (other.faction !== lord.faction && other.alive) return true;
  }
  return false;
}

function act(sim: Simulation, lord: Lord): void {
  switch (lord.phase) {
    case 'develop':
      developTown(sim, lord);
      recruit(sim, lord);
      break;
    case 'fortify':
      buildCastle(sim, lord);
      recruit(sim, lord);
      break;
    case 'rebuild':
      repairBreaches(sim, lord);
      recruit(sim, lord);
      break;
    case 'defend':
      defendHome(sim, lord);
      recruit(sim, lord);
      break;
    case 'raid':
      launchRaid(sim, lord);
      break;
    case 'siege':
      launchSiege(sim, lord);
      break;
  }
  if (lord.ticksToAttack > 0) lord.ticksToAttack -= DIFFICULTIES[lord.difficulty].cadence;
}

// --------------------------------------------------------------------
// Town and castle

function developTown(sim: Simulation, lord: Lord): void {
  const p = personality(lord);
  if (lord.buildStep >= p.buildOrder.length) return;
  // Raise the first thing in the order the lord can actually pay for,
  // looking a little way ahead. Blocking on an unaffordable next step
  // leaves a lord sitting on a purse it can never spend.
  const lookahead = 4;
  for (let i = lord.buildStep; i < Math.min(p.buildOrder.length, lord.buildStep + lookahead); i++) {
    const step = p.buildOrder[i];
    // A lord may want two quarries; count them rather than asking
    // whether it has one at all.
    const wanted = p.buildOrder.slice(0, i + 1).filter((s2) => s2.building === step.building).length;
    if (countBuildings(sim, lord, step.building) >= wanted) {
      if (i === lord.buildStep) lord.buildStep++;
      continue;
    }
    const wantTimber = costOf(step.building, 'timber');
    const wantStone = costOf(step.building, 'stone');
    if (lord.timber < wantTimber || lord.stone < wantStone) continue;
    const spot = findSpot(sim, lord, step.building, lord.hx + step.dx, lord.hy + step.dy);
    if (!spot) {
      // Nowhere on the map for it. Move on so the order never jams.
      if (i === lord.buildStep) lord.buildStep++;
      continue;
    }
    lord.timber -= wantTimber;
    lord.stone -= wantStone;
    const b = sim.createBuilding(step.building, spot.x, spot.y, true);
    b.faction = lord.faction;
    if (BUILDING_DATA[step.building].isGate) sim.openGate(b);
    if (i === lord.buildStep) lord.buildStep++;
    return;
  }
}

/**
 * The buildings a lord must have before it is worth spending stone on
 * walls: without these it can never field an army at all.
 */
function hasMilitaryBase(sim: Simulation, lord: Lord): boolean {
  return hasBuilding(sim, lord, BuildingType.Barracks) || hasBuilding(sim, lord, BuildingType.MercenaryPost);
}

function costOf(type: BuildingType, kind: 'timber' | 'stone'): number {
  const cost = BUILDING_DATA[type].cost;
  // Goods 0 and 26 are timber and planks; 1 is stone.
  const timber = (cost[0 as never] as number) ?? 0;
  const planks = (cost[26 as never] as number) ?? 0;
  const stone = (cost[1 as never] as number) ?? 0;
  return kind === 'timber' ? timber + planks * 2 : stone;
}

function findSpot(
  sim: Simulation,
  lord: Lord,
  type: BuildingType,
  wantX: number,
  wantY: number,
): { x: number; y: number } | null {
  // A hall or a granary goes where the lord planned it. A quarry, mine
  // or fishing hut goes where the ground allows, which may be well
  // outside the town: searching only around the plan leaves a lord
  // that happens to sit on poor ground with no industry at all.
  const needsSite = BUILDING_DATA[type].requires !== 'none';
  const maxRadius = needsSite ? 34 : 14;
  const cx = needsSite ? lord.hx : wantX;
  const cy = needsSite ? lord.hy : wantY;
  for (let r = 0; r < maxRadius; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (sim.canPlaceBuilding(type, x, y)) return { x, y };
      }
    }
  }
  return null;
}

/** The ring of tiles this lord means to wall, computed once. */
function plannedCircuit(sim: Simulation, lord: Lord): number[] {
  if (lord.plannedWalls.length > 0) return lord.plannedWalls;
  const p = personality(lord);
  const tiles: number[] = [];
  const push = (radius: number, gateSide: boolean) => {
    for (let x = lord.hx - radius; x <= lord.hx + radius; x++) {
      for (const y of [lord.hy - radius, lord.hy + radius]) {
        if (sim.world.inBounds(x, y)) tiles.push(sim.world.idx(x, y));
      }
    }
    for (let y = lord.hy - radius + 1; y < lord.hy + radius; y++) {
      for (const x of [lord.hx - radius, lord.hx + radius]) {
        // Leave a gap on the east face for the gate.
        if (gateSide && x === lord.hx + radius && Math.abs(y - lord.hy) <= 1) continue;
        if (sim.world.inBounds(x, y)) tiles.push(sim.world.idx(x, y));
      }
    }
  };
  push(p.castle.radius, true);
  if (p.castle.innerRadius > 0) push(p.castle.innerRadius, true);
  lord.plannedWalls = tiles;
  return tiles;
}

/**
 * Tiles of the circuit that either carry a wall already or could take
 * one. A stretch crossing water, rock or the lord's own hall is not a
 * gap in the defences; treating it as one leaves a lord repairing
 * something that can never be built, for ever.
 */
function workableCircuit(sim: Simulation, lord: Lord): number[] {
  const kind = personality(lord).castle.wall;
  const result: number[] = [];
  for (const idx of plannedCircuit(sim, lord)) {
    if (sim.world.walls[idx] !== WallKind.None) {
      result.push(idx);
      continue;
    }
    const x = idx % sim.world.width;
    const y = (idx / sim.world.width) | 0;
    if (sim.canBuildWallAt(x, y, kind)) result.push(idx);
  }
  return result;
}

function wallCompletion(sim: Simulation, lord: Lord): number {
  const tiles = workableCircuit(sim, lord);
  if (tiles.length === 0) return 1;
  let up = 0;
  for (const idx of tiles) {
    if (sim.world.walls[idx] !== WallKind.None) up++;
  }
  return up / tiles.length;
}

function countBreaches(sim: Simulation, lord: Lord): number {
  const tiles = workableCircuit(sim, lord);
  let gaps = 0;
  for (const idx of tiles) {
    if (sim.world.walls[idx] === WallKind.None) gaps++;
  }
  // Only count it as breached once the circuit was mostly up.
  return wallCompletion(sim, lord) > 0.6 ? gaps : 0;
}

function buildCastle(sim: Simulation, lord: Lord): void {
  const p = personality(lord);
  const def = WALL_DATA[p.castle.wall]!;
  const perTile = p.castle.wall === WallKind.Palisade ? { timber: def.cost.qty, stone: 0 } : { timber: 0, stone: def.cost.qty };
  const tiles = workableCircuit(sim, lord);

  // Raise a stretch of wall each visit rather than all at once, so a
  // castle visibly grows instead of appearing.
  let raised = 0;
  for (const idx of tiles) {
    if (raised >= 6) break;
    if (sim.world.walls[idx] !== WallKind.None) continue;
    if (!canAffordWallTile(sim, lord)) break;
    if (lord.timber < perTile.timber || lord.stone < perTile.stone) break;
    const x = idx % sim.world.width;
    const y = (idx / sim.world.width) | 0;
    if (!sim.canBuildWallAt(x, y, p.castle.wall)) continue;
    lord.timber -= perTile.timber;
    lord.stone -= perTile.stone;
    sim.world.walls[idx] = p.castle.wall;
    if (p.castle.wall !== WallKind.Palisade && lord.stone > 30) sim.world.crenellated[idx] = 1;
    sim.world.markChanged(idx);
    raised++;
  }

  if (raised > 0) return;

  // Circuit up: add stairs, a gatehouse, towers, a moat and pits.
  const stairsIdx = sim.world.idx(lord.hx - p.castle.radius, lord.hy);
  if (sim.world.walls[stairsIdx] !== WallKind.Stairs && sim.world.walls[stairsIdx] !== WallKind.None) {
    sim.world.walls[stairsIdx] = WallKind.Stairs;
    sim.world.markChanged(stairsIdx);
  }

  const gateType = p.castle.radius >= 10 ? BuildingType.LargeGatehouse : BuildingType.SmallGatehouse;
  if (!hasBuilding(sim, lord, gateType) && lord.stone >= costOf(gateType, 'stone')) {
    const gateDef = BUILDING_DATA[gateType];
    const gx = lord.hx + p.castle.radius;
    const gy = lord.hy - (gateDef.h >> 1);
    if (sim.canPlaceBuilding(gateType, gx, gy)) {
      lord.stone -= costOf(gateType, 'stone');
      const gate = sim.createBuilding(gateType, gx, gy, true);
      gate.faction = lord.faction;
      sim.openGate(gate);
      return;
    }
  }

  if (p.castle.towers !== null && lord.stone >= costOf(p.castle.towers, 'stone')) {
    const r = p.castle.radius - 2;
    const corners = [
      { x: lord.hx - r, y: lord.hy - r },
      { x: lord.hx + r - 2, y: lord.hy - r },
      { x: lord.hx - r, y: lord.hy + r - 2 },
      { x: lord.hx + r - 2, y: lord.hy + r - 2 },
    ];
    for (const c of corners) {
      if (!sim.canPlaceBuilding(p.castle.towers, c.x, c.y)) continue;
      lord.stone -= costOf(p.castle.towers, 'stone');
      const tower = sim.createBuilding(p.castle.towers, c.x, c.y, true);
      tower.faction = lord.faction;
      return;
    }
  }

  if (p.castle.moat) {
    const r = p.castle.radius + 2;
    for (let y = lord.hy - r; y <= lord.hy + r; y++) {
      for (const x of [lord.hx - r, lord.hx + r]) {
        if (!sim.world.inBounds(x, y)) continue;
        const idx = sim.world.idx(x, y);
        if (sim.world.moat[idx] !== MoatState.None || !sim.world.isBuildable(x, y)) continue;
        sim.world.moat[idx] = MoatState.Dug;
        sim.world.markChanged(idx);
        return;
      }
    }
  }

  if (p.castle.pits > 0 && lord.timber >= 2) {
    let placed = 0;
    for (const t of sim.world.traps) {
      void t;
      break;
    }
    const r = p.castle.radius + 1;
    for (let dy = -2; dy <= 2 && placed < 1; dy++) {
      const x = lord.hx + r + 1;
      const y = lord.hy + dy;
      if (!sim.world.inBounds(x, y)) continue;
      const idx = sim.world.idx(x, y);
      if (sim.world.traps[idx] !== TrapKind.None || !sim.world.isBuildable(x, y)) continue;
      lord.timber -= 2;
      sim.world.traps[idx] = TrapKind.KillingPit;
      sim.world.markChanged(idx);
      placed++;
    }
  }
}

function countBuildings(sim: Simulation, lord: Lord, type: BuildingType): number {
  let n = 0;
  for (const b of sim.buildings.values()) {
    if (b.faction === lord.faction && b.type === type) n++;
  }
  return n;
}

function hasBuilding(sim: Simulation, lord: Lord, type: BuildingType): boolean {
  for (const b of sim.buildings.values()) {
    if (b.faction === lord.faction && b.type === type) return true;
  }
  return false;
}

/** Puts the wall back up where it has been knocked down. */
function repairBreaches(sim: Simulation, lord: Lord): void {
  const p = personality(lord);
  const def = WALL_DATA[p.castle.wall]!;
  const stoneCost = p.castle.wall === WallKind.Palisade ? 0 : def.cost.qty;
  const timberCost = p.castle.wall === WallKind.Palisade ? def.cost.qty : 0;
  let repaired = 0;
  for (const idx of workableCircuit(sim, lord)) {
    if (repaired >= 3) break;
    if (sim.world.walls[idx] !== WallKind.None) continue;
    if (lord.stone < stoneCost || lord.timber < timberCost) break;
    const x = idx % sim.world.width;
    const y = (idx / sim.world.width) | 0;
    if (!sim.canBuildWallAt(x, y, p.castle.wall)) continue;
    lord.stone -= stoneCost;
    lord.timber -= timberCost;
    sim.world.walls[idx] = p.castle.wall;
    sim.world.markChanged(idx);
    repaired++;
  }
}

// --------------------------------------------------------------------
// Army

function countHost(sim: Simulation, faction: number): number {
  let n = 0;
  for (const unit of sim.units.values()) {
    if (unit.faction === faction && unit.type !== UnitType.Lord) n++;
  }
  return n;
}

function enemiesNearHome(sim: Simulation, lord: Lord): number {
  let n = 0;
  for (const unit of sim.units.values()) {
    if (unit.faction === lord.faction || unit.hp <= 0) continue;
    if (Math.hypot(unit.x - lord.hx, unit.y - lord.hy) < personality(lord).castle.radius + 8) n++;
  }
  for (const engine of sim.siegeEngines.values()) {
    if (engine.faction === lord.faction) continue;
    if (Math.hypot(engine.x - lord.hx, engine.y - lord.hy) < personality(lord).castle.radius + 10) n++;
  }
  return n;
}

/**
 * Buys toward the personality composition, but counters what the enemy
 * actually fields: pikes against horse, crossbows against armour,
 * macemen against massed bows.
 */
function recruit(sim: Simulation, lord: Lord): void {
  if (lord.food < AI_FOOD_FLOOR) return;
  const p = personality(lord);
  const counters = readEnemyComposition(sim, lord);

  let best: UnitType | null = null;
  let bestScore = -Infinity;
  for (const entry of p.composition) {
    const def = UNITS[entry.unit];
    if (lord.gold < def.cost) continue;
    // Only field what this lord has the buildings for.
    if (def.source === 'barracks' && !hasBuilding(sim, lord, BuildingType.Barracks)) continue;
    if (def.source === 'mercenary' && !hasBuilding(sim, lord, BuildingType.MercenaryPost)) continue;
    let score = entry.weight;
    score += counters.get(entry.unit) ?? 0;
    // Prefer what we have least of, so the host stays mixed.
    score -= countOfType(sim, lord.faction, entry.unit) * 0.35;
    if (score > bestScore) {
      bestScore = score;
      best = entry.unit;
    }
  }
  if (best === null) return;
  const def = UNITS[best];
  lord.gold -= def.cost;
  const spot = sim.findWalkableNear(lord.hx + 1, lord.hy + 2);
  const unit = sim.spawnUnit(best, lord.faction, spot.x, spot.y, false, null);
  unit.stance = 'defensive';

  // The siege-minded keep a train in hand once they have a workshop.
  if (p.siegeBias > 0.4 && hasBuilding(sim, lord, BuildingType.SiegeWorkshop)) maybeBuildEngine(sim, lord);
}

function countOfType(sim: Simulation, faction: number, type: UnitType): number {
  let n = 0;
  for (const unit of sim.units.values()) {
    if (unit.faction === faction && unit.type === type) n++;
  }
  return n;
}

/** Scores each of our unit types against what the enemy is fielding. */
function readEnemyComposition(sim: Simulation, lord: Lord): Map<UnitType, number> {
  let mounted = 0;
  let armoured = 0;
  let ranged = 0;
  let total = 0;
  for (const unit of sim.units.values()) {
    if (unit.faction === lord.faction || unit.hp <= 0) continue;
    const def = UNITS[unit.type];
    total++;
    if (def.mounted) mounted++;
    if (def.armour === 'metal') armoured++;
    if (def.range > 0) ranged++;
  }
  const counters = new Map<UnitType, number>();
  if (total === 0) return counters;
  const mountedShare = mounted / total;
  const armourShare = armoured / total;
  const rangedShare = ranged / total;
  const bump = (type: UnitType, amount: number) => counters.set(type, (counters.get(type) ?? 0) + amount);
  if (mountedShare > 0.25) {
    bump(UnitType.Pikeman, 4 * mountedShare);
    bump(UnitType.Spearman, 3 * mountedShare);
  }
  if (armourShare > 0.3) {
    bump(UnitType.Crossbowman, 4 * armourShare);
    bump(UnitType.Maceman, 2 * armourShare);
  }
  if (rangedShare > 0.4) {
    bump(UnitType.Maceman, 3 * rangedShare);
    bump(UnitType.Knight, 2 * rangedShare);
    bump(UnitType.Assassin, 2 * rangedShare);
  }
  return counters;
}

function maybeBuildEngine(sim: Simulation, lord: Lord): void {
  const p = personality(lord);
  let engines = 0;
  for (const e of sim.siegeEngines.values()) {
    if (e.faction === lord.faction) engines++;
  }
  if (engines >= 3) return;
  const wanted: EngineType[] = p.siegeBias > 0.7
    ? [EngineType.Trebuchet, EngineType.BatteringRam, EngineType.Catapult]
    : [EngineType.Catapult, EngineType.BatteringRam];
  for (const type of wanted) {
    const def = ENGINES[type];
    if (lord.gold < def.goldCost || lord.timber < def.plankCost * 2) continue;
    // Engines need crews; buy the engineers with them.
    let freeEngineers = 0;
    for (const unit of sim.units.values()) {
      if (unit.faction === lord.faction && unit.type === UnitType.Engineer && unit.crewingEngineId === null) freeEngineers++;
    }
    while (freeEngineers < def.crew && lord.gold >= UNITS[UnitType.Engineer].cost + def.goldCost) {
      lord.gold -= UNITS[UnitType.Engineer].cost;
      const spot = sim.findWalkableNear(lord.hx, lord.hy + 3);
      sim.spawnUnit(UnitType.Engineer, lord.faction, spot.x, spot.y, false, null);
      freeEngineers++;
    }
    if (freeEngineers < def.crew) return;
    lord.gold -= def.goldCost;
    lord.timber -= def.plankCost * 2;
    sim.spawnEngine(type, lord.faction, lord.hx + 2, lord.hy + 4);
    return;
  }
}

// --------------------------------------------------------------------
// Fighting

function defendHome(sim: Simulation, lord: Lord): void {
  const p = personality(lord);
  for (const unit of sim.units.values()) {
    if (unit.faction !== lord.faction || unit.type === UnitType.Lord) continue;
    if (unit.order.kind === 'rout') continue;
    const def = UNITS[unit.type];
    // Bows to the walls, foot to the breach or the gate.
    if (def.range > 0 && wallStationFor(sim, lord, unit)) continue;
    if (unit.order.kind === 'idle') {
      unit.stance = 'aggressive';
      const spot = sim.findWalkableNear(lord.hx, lord.hy);
      unit.order = { kind: 'move', tx: spot.x, ty: spot.y, attackMove: true };
      unit.path = null;
    }
  }
  void p;
}

/** Sends an archer to the nearest manned-able wall tile. */
function wallStationFor(sim: Simulation, lord: Lord, unit: Unit): boolean {
  if (unit.onWall) return true;
  if (unit.order.kind !== 'idle') return false;
  const tiles = plannedCircuit(sim, lord);
  let best = -1;
  let bestDist = Infinity;
  for (const idx of tiles) {
    if (!sim.world.isWallWalk(idx % sim.world.width, (idx / sim.world.width) | 0)) continue;
    const x = idx % sim.world.width;
    const y = (idx / sim.world.width) | 0;
    const d = Math.hypot(x - unit.x, y - unit.y);
    if (d < bestDist) {
      bestDist = d;
      best = idx;
    }
  }
  if (best === -1) return false;
  unit.order = { kind: 'move', tx: best % sim.world.width, ty: (best / sim.world.width) | 0, attackMove: false };
  unit.path = null;
  unit.stance = 'defensive';
  return true;
}

function pickTarget(sim: Simulation, lord: Lord): { x: number; y: number; faction: number } | null {
  let best: { x: number; y: number; faction: number } | null = null;
  let bestScore = -Infinity;
  for (const other of sim.lords.values()) {
    if (other.faction === lord.faction || !other.alive) continue;
    const d = Math.hypot(other.hx - lord.hx, other.hy - lord.hy);
    const weakness = 1 / (1 + countHost(sim, other.faction));
    const score = weakness * 100 - d * 0.2;
    if (score > bestScore) {
      bestScore = score;
      best = { x: other.hx, y: other.hy, faction: other.faction };
    }
  }
  // The player is a lord too.
  if (sim.playerAlive) {
    const d = Math.hypot(sim.startX - lord.hx, sim.startY - lord.hy);
    const weakness = 1 / (1 + countHost(sim, 0));
    const score = weakness * 100 - d * 0.2;
    if (score > bestScore) best = { x: sim.startX, y: sim.startY, faction: 0 };
  }
  return best;
}

/** A raid goes for the soft things: fields, stores and caravans. */
function launchRaid(sim: Simulation, lord: Lord): void {
  const p = personality(lord);
  const behaviour = BEHAVIOURS[lord.behaviour];
  const target = pickTarget(sim, lord);
  if (!target) return;

  const raiders: Unit[] = [];
  for (const unit of sim.units.values()) {
    if (unit.faction !== lord.faction || unit.type === UnitType.Lord) continue;
    if (unit.order.kind === 'rout') continue;
    raiders.push(unit);
  }
  const keep = Math.floor(raiders.length * behaviour.keepHome);
  const going = raiders.slice(keep);
  if (going.length === 0) return;

  // Aim at an economic building rather than the walls.
  const prize = softTargetNear(sim, target.faction, target.x, target.y);
  for (const unit of going) {
    unit.stance = 'aggressive';
    if (prize) {
      unit.order = { kind: 'attackBuilding', buildingId: prize.id };
    } else {
      unit.order = { kind: 'move', tx: target.x, ty: target.y, attackMove: true };
    }
    unit.path = null;
  }
  lord.attacking = true;
  lord.waveStartStrength = going.length;
  lord.targetFaction = target.faction;
  lord.ticksToAttack = Math.round(p.attackIntervalSeconds * behaviour.attackInterval * TICKS_PER_SECOND);
  speak(sim, lord, p.taunts.attacking);
}

function softTargetNear(sim: Simulation, faction: number, x: number, y: number): Building | null {
  let best: Building | null = null;
  let bestDist = Infinity;
  for (const b of sim.buildings.values()) {
    if (b.faction !== faction || !b.built) continue;
    const def = BUILDING_DATA[b.type];
    if (def.kind === 'castle') continue;
    const soft = def.kind === 'storage' || def.kind === 'farm' || def.kind === 'production';
    if (!soft) continue;
    const d = Math.hypot(b.x - x, b.y - y);
    if (d < bestDist) {
      bestDist = d;
      best = b;
    }
  }
  return best;
}

/** A siege brings everything, engines first. */
function launchSiege(sim: Simulation, lord: Lord): void {
  const p = personality(lord);
  const behaviour = BEHAVIOURS[lord.behaviour];
  const target = lord.attacking && lord.targetFaction !== null ? homeOf(sim, lord.targetFaction) : pickTarget(sim, lord);
  if (!target) {
    lord.attacking = false;
    return;
  }

  const host: Unit[] = [];
  for (const unit of sim.units.values()) {
    if (unit.faction !== lord.faction || unit.type === UnitType.Lord) continue;
    if (unit.order.kind === 'rout') continue;
    host.push(unit);
  }
  const keep = lord.attacking ? 0 : Math.floor(host.length * behaviour.keepHome);
  const going = host.slice(keep);

  // Engines make the hole; the foot go through it.
  const wallIdx = nearestEnemyWall(sim, target.x, target.y, lord.hx, lord.hy);
  for (const engine of sim.siegeEngines.values()) {
    if (engine.faction !== lord.faction) continue;
    if (engine.order.kind !== 'idle' && engine.order.kind !== 'move') continue;
    if (wallIdx !== -1 && ENGINES[engine.type].damage > 0) {
      engine.order = { kind: 'attackWall', tileIdx: wallIdx };
    } else {
      engine.order = { kind: 'move', tx: target.x, ty: target.y };
    }
  }

  // Somebody has to make the hole. Engines are the proper answer, but
  // a lord without a siege train sends tunnellers and laddermen, which
  // any lord can afford. Without this a walled rival is simply immune
  // and the war never ends.
  ensureBreachingMeans(sim, lord, wallIdx);

  // Where the host can actually stand. Ordering men to a tile inside
  // the enemy's walls fails to path, the order is dropped the same
  // tick, and the army stands still for the whole war. So the lord
  // picks the closest point to the enemy it can genuinely reach and
  // marches on that; when the wall comes down, the next order walks
  // them in.
  const staging = reachableApproach(sim, lord, target.x, target.y);
  if (!staging) {
    lord.attacking = false;
    return;
  }

  for (const unit of going) {
    if (unit.order.kind === 'attack' || unit.order.kind === 'attackBuilding') continue;
    unit.stance = 'aggressive';
    const def = UNITS[unit.type];
    if (def.tunnels && wallIdx !== -1 && unit.siegeWorkTicks === 0) {
      sim.startTunnel(unit, wallIdx);
      continue;
    }
    if (def.placesLadder && wallIdx !== -1 && unit.siegeWorkTicks === 0) {
      sim.sendLadderman(unit, wallIdx);
      continue;
    }
    if (unit.order.kind === 'move' && unit.path !== null) continue;
    unit.order = { kind: 'move', tx: staging.x, ty: staging.y, attackMove: true };
    unit.path = null;
    unit.pathIdx = 0;
  }

  if (!lord.attacking) {
    lord.attacking = true;
    lord.waveStartStrength = Math.max(1, going.length);
    lord.targetFaction = target.faction;
    lord.ticksToAttack = Math.round(p.attackIntervalSeconds * behaviour.attackInterval * TICKS_PER_SECOND);
    speak(sim, lord, p.taunts.attacking);
  }
}

/**
 * The closest tile to an enemy's hall that this lord's men can really
 * walk to. Costs one path search per decision, not one per soldier.
 */
function reachableApproach(sim: Simulation, lord: Lord, tx: number, ty: number): { x: number; y: number } | null {
  const from = sim.findWalkableNear(lord.hx, lord.hy);
  const dx = lord.hx - tx;
  const dy = lord.hy - ty;
  const len = Math.hypot(dx, dy) || 1;
  // Try the hall itself, then step back towards home until a route
  // exists: outside the gate is a perfectly good place to form up.
  for (let back = 0; back <= 22; back += 2) {
    const px = Math.round(tx + (dx / len) * back);
    const py = Math.round(ty + (dy / len) * back);
    if (!sim.world.inBounds(px, py)) continue;
    const spot = sim.findWalkableNear(px, py);
    if (findPath(sim.world, from.x, from.y, spot.x, spot.y, { hostile: lord.faction !== 0 })) return spot;
  }
  return null;
}

/**
 * Buys whatever this lord needs to get through a wall. Engines if it
 * has a workshop and the coin, otherwise the cheap answers: a
 * tunneller to bring a stretch down, laddermen to go over the top.
 */
function ensureBreachingMeans(sim: Simulation, lord: Lord, wallIdx: number): void {
  if (wallIdx === -1) return;
  const p = personality(lord);
  if (p.siegeBias > 0.4 && hasBuilding(sim, lord, BuildingType.SiegeWorkshop)) {
    maybeBuildEngine(sim, lord);
  }
  let engines = 0;
  for (const e of sim.siegeEngines.values()) {
    if (e.faction === lord.faction && ENGINES[e.type].damage > 0) engines++;
  }
  let breachers = 0;
  for (const unit of sim.units.values()) {
    if (unit.faction !== lord.faction) continue;
    if (UNITS[unit.type].tunnels || UNITS[unit.type].placesLadder) breachers++;
  }
  const wanted = engines > 0 ? 1 : 3;
  while (breachers < wanted) {
    const type = breachers % 2 === 0 ? UnitType.Tunneller : UnitType.Ladderman;
    const def = UNITS[type];
    if (lord.gold < def.cost) return;
    lord.gold -= def.cost;
    const spot = sim.findWalkableNear(lord.hx + 2, lord.hy + 3);
    const unit = sim.spawnUnit(type, lord.faction, spot.x, spot.y, false, null);
    unit.stance = 'defensive';
    breachers++;
  }
}

function homeOf(sim: Simulation, faction: number): { x: number; y: number; faction: number } | null {
  if (faction === 0) return sim.playerAlive ? { x: sim.startX, y: sim.startY, faction: 0 } : null;
  const other = sim.lords.get(faction);
  return other && other.alive ? { x: other.hx, y: other.hy, faction } : null;
}

function nearestEnemyWall(sim: Simulation, tx: number, ty: number, fromX: number, fromY: number): number {
  // The wall tile of the target's circuit closest to the attacker.
  let best = -1;
  let bestScore = Infinity;
  const r = 14;
  for (let y = Math.max(0, ty - r); y <= Math.min(sim.world.height - 1, ty + r); y++) {
    for (let x = Math.max(0, tx - r); x <= Math.min(sim.world.width - 1, tx + r); x++) {
      const idx = sim.world.idx(x, y);
      if (sim.world.walls[idx] === WallKind.None) continue;
      const score = Math.hypot(x - fromX, y - fromY);
      if (score < bestScore) {
        bestScore = score;
        best = idx;
      }
    }
  }
  return best;
}

// --------------------------------------------------------------------
// Continuous behaviour: runs every tick, cheap.

function runContinuous(sim: Simulation, lord: Lord): void {
  const micro = DIFFICULTIES[lord.difficulty].micro;
  if (micro <= 0) return;
  // Horse hunts engines: the design's counter, made real.
  if (sim.tick % 40 !== lord.faction % 40) return;
  for (const unit of sim.units.values()) {
    if (unit.faction !== lord.faction || unit.hp <= 0) continue;
    const def = UNITS[unit.type];
    if (!def.mounted) continue;
    if (unit.order.kind === 'attackEngine' || unit.order.kind === 'rout') continue;
    const engine = nearestEnemyEngine(sim, lord.faction, unit);
    if (engine && Math.hypot(engine.x - unit.x, engine.y - unit.y) < 30 * micro + 10) {
      unit.order = { kind: 'attackEngine', engineId: engine.id };
      unit.path = null;
    }
  }
  // Pull badly wounded men back, at higher skill levels.
  if (micro >= 0.8) {
    for (const unit of sim.units.values()) {
      if (unit.faction !== lord.faction || unit.type === UnitType.Lord) continue;
      const def = UNITS[unit.type];
      if (unit.hp > def.hp * 0.25 || unit.order.kind === 'rout') continue;
      if (unit.order.kind === 'move') continue;
      const home = sim.findWalkableNear(lord.hx, lord.hy);
      unit.order = { kind: 'move', tx: home.x, ty: home.y, attackMove: false };
      unit.path = null;
    }
  }
}

function nearestEnemyEngine(sim: Simulation, faction: number, unit: Unit): SiegeEngine | null {
  let best: SiegeEngine | null = null;
  let bestDist = Infinity;
  for (const engine of sim.siegeEngines.values()) {
    if (engine.faction === faction || engine.hp <= 0) continue;
    const d = Math.hypot(engine.x - unit.x, engine.y - unit.y);
    if (d < bestDist) {
      bestDist = d;
      best = engine;
    }
  }
  return best;
}

function speak(sim: Simulation, lord: Lord, line: string): void {
  lord.lastTaunt = line;
  sim.pushTaunt(personality(lord).name, line);
}

/** Greets the player once the game is properly under way. */
export function greetIfDue(sim: Simulation, lord: Lord): void {
  if (lord.saidGreeting || sim.tick < 40) return;
  lord.saidGreeting = true;
  speak(sim, lord, personality(lord).taunts.greeting);
}
