import { Rng } from './rng';
import { RoadKind, World } from './world';
import { generateMap } from './mapgen/generate';
import { calendarAt, CalendarState, Season } from './calendar';
import { Command, StampedCommand } from './commands';
import { StateHasher } from './hash';
import { findPath } from './path';
import { Deposit, Terrain } from './terrain';
import { Building, Field, Household, Ox, Person, Plot, stockAdd, stockGet } from './entities';
import { BUILDING_DATA, BuildingType, SiteRequirement } from '../data/buildingData';
import { FOOD_GOODS, Good, GOOD_LIST, GOODS, StockTable } from '../data/goodsData';
import { Crop, FIELD_MAX_AREA, FIELD_MIN_SIZE } from '../data/cropsData';
import {
  BACKYARD_DATA,
  COBBLE_STONE_COST,
  FOOD_PER_PERSON_PER_DAY,
  HOUSEHOLD_MAX_SIZE,
  HOUSEHOLD_MIN_SIZE,
  IMMIGRATION_INTERVAL_SECONDS,
  JOB_SCAN_INTERVAL,
  PLOT_MAX_AREA,
  PLOT_MIN_H,
  PLOT_MIN_W,
  START_GOODS,
  START_HOUSEHOLDS,
  WOODCUTTER_RANGE,
} from '../data/economyData';
import { TICKS_PER_SECOND } from '../data/config';
import { updatePeople } from './systems/people';
import { assignJobs, ensureProductionWorkers } from './systems/jobs';
import { updateFarming } from './systems/farming';
import { updateBackyards } from './systems/backyards';
import { updateHouseholds } from './systems/households';
import { updateTrade } from './systems/trade';
import { updateBandits } from './systems/bandits';
import { DEV_NODES, PLOT_UPGRADES, SETTLEMENT_LEVELS } from '../data/developmentData';
import { ROUTE_COST, START_PURSE, START_TREASURY } from '../data/tradeData';
import {
  CRENELLATION_COST,
  GateState,
  MoatState,
  PIT_COST_TIMBER,
  PITCH_DITCH_COST_PITCH,
  TrapKind,
  WALL_DATA,
  WallKind,
} from '../data/castleData';
import { TERRAIN_DATA } from '../data/terrainData';
import { BANDIT_CAMPS_MAX, BANDIT_CAMPS_MIN, FIRST_RAID_SECONDS } from '../data/banditData';
import { Bandit, BanditCamp, Caravan, Projectile, TradeRule, Unit } from './entities';
import { ARMS_GOODS } from '../data/goodsData';
import { MILITIA_COURAGE_MULT, UNITS, UnitType } from '../data/unitData';
import { updateCombat } from './systems/combat';
import {
  disbandMilitia,
  musterMilitia,
  RecruitTicket,
  startRecruit,
  updateRecruitment,
} from './systems/recruitment';
import { APPROVAL } from '../data/approvalData';
import { Fire, Ladder, PitchFire, SiegeEngine, Tunnel } from './entities';
import { ENGINES, EngineType, GATE_CAPTURE_SECONDS, LADDER_PLACE_SECONDS, TUNNEL_DIG_SECONDS } from '../data/siegeData';
import { canBuildEngine, engineCost, updateSiege } from './systems/siege';
import { igniteBuilding, ignitePitchFrom, updateFire } from './systems/fire';
import { greetIfDue, updateAi, AiSetup, Lord } from '../ai/lord';
import { AI_START, BEHAVIOURS, DIFFICULTIES, PERSONALITIES, PERSONALITY_LIST } from '../data/aiData';

export interface SimConfig {
  seed: number | string;
  templateId: string;
  mapSize: number;
  startSeason?: Season;
}

/**
 * The deterministic fixed-timestep simulation. Pure logic: no Pixi, no
 * DOM, no wall-clock time. Everything observable derives from the seed,
 * the config and the ordered command log. Step order is fixed and part
 * of the determinism contract: commands, immigration, worker upkeep,
 * job assignment, people.
 */
export class Simulation {
  readonly config: SimConfig;
  readonly world: World;
  readonly startX: number;
  readonly startY: number;
  readonly rng: Rng;

  tick = 0;

  people = new Map<number, Person>();
  households = new Map<number, Household>();
  buildings = new Map<number, Building>();
  plots = new Map<number, Plot>();
  fields = new Map<number, Field>();
  oxen = new Map<number, Ox>();

  /** All-hands harvest: general labour joins the fields in autumn. */
  harvestCrunch = false;

  /** Cumulative production per good, for stats screens and tests. */
  producedTotals: StockTable = {};

  /** Rations slider index: none, half, normal, double. */
  rations = 2;
  /** Decaying settlement grief from deaths. */
  grief = 0;
  /** Mean household approval, updated by the sampling pass. */
  settlementApproval = 50;
  /** Development tree state. */
  devPoints = 0;
  devUnlocked: string[] = [];
  settlementLevelIdx = 0;
  /** Growth countdowns driven by approval. */
  arrivalTicksLeft = IMMIGRATION_INTERVAL_SECONDS * TICKS_PER_SECOND;
  emigrationTicksLeft = IMMIGRATION_INTERVAL_SECONDS * TICKS_PER_SECOND;

  /** The two ledgers: regional wealth and the lord's own gold. */
  treasury = START_TREASURY;
  purse = START_PURSE;
  treasuryDebt = 0;
  purseDebt = 0;
  taxLevel = 0;
  titheLevel = 0;
  /** Decaying dread from bandit raids. */
  fear = 0;
  tradeRules: Partial<Record<Good, TradeRule>> = {};
  tradeVolume: Partial<Record<Good, number>> = {};
  caravans = new Map<number, Caravan>();
  bandits = new Map<number, Bandit>();
  banditCamps = new Map<number, BanditCamp>();

  /** Soldiers of every faction, plus projectiles in flight. */
  units = new Map<number, Unit>();
  projectiles = new Map<number, Projectile>();
  recruitQueue: RecruitTicket[] = [];
  /** Structure damage per building id; missing means undamaged. */
  buildingDamage = new Map<number, number>();
  wageDebt = 0;
  /** Losses this game, for the defeat and victory screens. */
  unitsLost = 0;
  /** Every soldier of every faction who has fallen, for the harness. */
  totalUnitDeaths = 0;

  /** The rival lords, keyed by faction. */
  lords = new Map<number, Lord>();
  /** False once the player's Lord has fallen. */
  playerAlive = true;
  /** Recent taunts, newest last, for the advisor bar. */
  taunts: Array<{ who: string; line: string; tick: number }> = [];
  /** Faction that has won, or null while the war goes on. */
  winner: number | null = null;
  /** How many lords, player included, started the war. */
  contenders = 0;

  /** Siege works: engines, ladders, tunnels and everything alight. */
  siegeEngines = new Map<number, SiegeEngine>();
  ladders = new Map<number, Ladder>();
  tunnels = new Map<number, Tunnel>();
  /** Building fires, keyed by building id; pitch fires by tile index. */
  fires = new Map<number, Fire>();
  pitchFires = new Map<number, PitchFire>();
  /** Accumulated damage per wall tile index. */
  wallDamage = new Map<number, number>();
  engineQueue: Array<{ type: EngineType; ticksLeft: number; buildingId: number }> = [];

  private nextPersonId = 1;
  private nextHouseholdId = 1;
  private nextBuildingId = 1;
  private nextPlotId = 1;
  private nextFieldId = 1;
  private nextOxId = 1;
  private nextCaravanId = 1;
  private nextBanditId = 1;
  private nextCampId = 1;
  private nextUnitId = 1;
  private nextProjectileId = 1;
  playerLordId: number | null = null;
  private nextEngineId = 1;
  private nextLadderId = 1;
  private nextTunnelId = 1;

  nextLadderIdValue(): number {
    return this.nextLadderId++;
  }

  nextProjectileIdValue(): number {
    return this.nextProjectileId++;
  }
  private moatCache: number[] = [];
  private moatCacheTick = -1;

  nextCaravanIdValue(): number {
    return this.nextCaravanId++;
  }

  nextBanditIdValue(): number {
    return this.nextBanditId++;
  }

  private pending: StampedCommand[] = [];
  private log: StampedCommand[] = [];

  constructor(config: SimConfig) {
    this.config = config;
    const gen = generateMap(config.seed, config.templateId, config.mapSize);
    this.world = gen.world;
    this.startX = gen.startX;
    this.startY = gen.startY;
    this.rng = new Rng(config.seed).child('sim-tick');
    this.spawnInitialSettlement();
    this.spawnBanditCamps();
  }

  /** Neutral camps on the map fringe, far from the start. */
  private spawnBanditCamps(): void {
    const rng = this.rng.child('bandits');
    const count = rng.range(BANDIT_CAMPS_MIN, BANDIT_CAMPS_MAX);
    const w = this.world.width;
    const h = this.world.height;
    for (let c = 0; c < count; c++) {
      for (let tries = 0; tries < 60; tries++) {
        // A point near the border.
        const side = rng.int(4);
        const x = side === 0 ? rng.range(4, 20) : side === 1 ? w - 1 - rng.range(4, 20) : rng.range(4, w - 5);
        const y = side < 2 ? rng.range(4, h - 5) : side === 2 ? rng.range(4, 20) : h - 1 - rng.range(4, 20);
        if (Math.hypot(x - this.startX, y - this.startY) < w * 0.3) continue;
        if (!this.world.isWalkable(x, y)) continue;
        this.banditCamps.set(this.nextCampId, {
          id: this.nextCampId,
          x,
          y,
          raidTicks: FIRST_RAID_SECONDS * TICKS_PER_SECOND + rng.int(600),
          alive: true,
        });
        this.nextCampId++;
        break;
      }
    }
  }

  get calendar(): CalendarState {
    return calendarAt(this.tick, this.config.startSeason ?? Season.Spring);
  }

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

  step(): void {
    this.tick++;
    while (this.pending.length > 0 && this.pending[0].tick <= this.tick) {
      this.execute(this.pending.shift()!.command);
    }
    updateFarming(this);
    updateBackyards(this);
    ensureProductionWorkers(this);
    if (this.tick % JOB_SCAN_INTERVAL === 0) assignJobs(this);
    updatePeople(this);
    updateHouseholds(this);
    updateTrade(this);
    updateBandits(this);
    updateRecruitment(this);
    this.updateEngineQueue();
    updateCombat(this);
    updateSiege(this);
    updateFire(this);
    updateAi(this);
    this.checkVictory();
  }

  /**
   * Sets up the rival lords for a skirmish. Called once after
   * construction; each lord is given a home well away from the player
   * and from its neighbours.
   */
  setupLords(setups: AiSetup[]): void {
    const rng = this.rng.child('lord-homes');
    const anchor = this.findWalkableNear(this.startX, this.startY);
    const taken: Array<{ x: number; y: number }> = [{ x: this.startX, y: this.startY }];
    const minGap = Math.max(30, Math.floor(this.world.width * 0.22));
    for (let i = 0; i < setups.length; i++) {
      const setup = setups[i];
      const faction = i + 1;
      let home: { x: number; y: number } | null = null;
      for (let tries = 0; tries < 400 && !home; tries++) {
        const angle = (i / setups.length) * Math.PI * 2 + rng.float(-0.4, 0.4);
        const spread = 0.24 + rng.float(0, 0.14);
        const radius = Math.min(this.world.width, this.world.height) * spread + tries * 0.4;
        const x = Math.round(this.world.width / 2 + Math.cos(angle) * radius);
        const y = Math.round(this.world.height / 2 + Math.sin(angle) * radius);
        if (!this.hasBuildableRoom(x, y, 14)) continue;
        if (taken.some((t) => Math.hypot(t.x - x, t.y - y) < minGap - tries * 0.15)) continue;
        // A lord marooned across a mountain or a river can neither be
        // beaten nor beat anyone: the war would never end.
        if (this.world.separated(x, y, anchor.x, anchor.y)) continue;
        home = { x, y };
      }
      if (!home) {
        // Last resort: anywhere on the main landmass with room enough.
        for (let tries = 0; tries < 4000 && !home; tries++) {
          const x = rng.range(12, this.world.width - 13);
          const y = rng.range(12, this.world.height - 13);
          if (this.world.separated(x, y, anchor.x, anchor.y)) continue;
          if (!this.hasBuildableRoom(x, y, 8)) continue;
          home = { x, y };
        }
      }
      if (!home) home = this.findWalkableNear(anchor.x, anchor.y);
      taken.push(home);

      const p = PERSONALITIES[setup.personalityId] ?? PERSONALITIES[PERSONALITY_LIST[i % PERSONALITY_LIST.length]];
      const handicap = DIFFICULTIES[setup.difficulty].income;
      const lord: Lord = {
        faction,
        personalityId: p.id,
        difficulty: setup.difficulty,
        behaviour: setup.behaviour,
        alive: true,
        hx: home.x,
        hy: home.y,
        lordUnitId: null,
        gold: AI_START.gold * handicap,
        timber: AI_START.timber * handicap,
        stone: AI_START.stone * handicap,
        food: AI_START.food * handicap,
        phase: 'develop',
        buildStep: 0,
        plannedWalls: [],
        ticksToAttack: Math.round(p.firstAttackSeconds * BEHAVIOURS[setup.behaviour].attackInterval * TICKS_PER_SECOND),
        waveStartStrength: 0,
        attacking: false,
        targetFaction: null,
        saidGreeting: false,
        lastTaunt: '',
      };
      const spot = this.findWalkableNear(home.x, home.y);
      const lordUnit = this.spawnUnit(UnitType.Lord, faction, spot.x, spot.y, false, null);
      lordUnit.stance = 'standGround';
      lord.lordUnitId = lordUnit.id;
      this.lords.set(faction, lord);
    }
    this.contenders = this.lords.size + (this.playerAlive ? 1 : 0);
  }

  /** True when a square of open, buildable ground sits around a point. */
  private hasBuildableRoom(cx: number, cy: number, half: number): boolean {
    let free = 0;
    let total = 0;
    for (let y = cy - half; y <= cy + half; y += 2) {
      for (let x = cx - half; x <= cx + half; x += 2) {
        if (!this.world.inBounds(x, y)) return false;
        total++;
        if (this.world.isBuildable(x, y)) free++;
      }
    }
    return total > 0 && free / total > 0.72;
  }

  /** Spawns the player's own Lord, so the player can be eliminated too. */
  spawnPlayerLord(): Unit {
    const spot = this.findWalkableNear(this.startX, this.startY);
    const lord = this.spawnUnit(UnitType.Lord, 0, spot.x, spot.y, false, null);
    lord.stance = 'standGround';
    this.playerLordId = lord.id;
    return lord;
  }

  pushTaunt(who: string, line: string): void {
    this.taunts.push({ who, line, tick: this.tick });
    if (this.taunts.length > 6) this.taunts.shift();
  }

  openGate(gate: Building): void {
    for (let ty = gate.y; ty < gate.y + gate.h; ty++) {
      for (let tx = gate.x; tx < gate.x + gate.w; tx++) {
        const i = this.world.idx(tx, ty);
        this.world.gateState[i] = GateState.Open;
        this.world.markChanged(i);
      }
    }
    gate.capturedBy = gate.faction;
  }

  /** A lord whose Lord unit has fallen is out of the war. */
  private checkVictory(): void {
    for (const lord of this.lords.values()) {
      if (!lord.alive) continue;
      if (lord.lordUnitId === null || !this.units.has(lord.lordUnitId)) {
        lord.alive = false;
        this.pushTaunt(PERSONALITIES[lord.personalityId].name, 'It is finished. The hall is taken.');
        this.eliminateFaction(lord.faction);
      } else {
        greetIfDue(this, lord);
      }
    }
    if (this.playerLordId !== null && !this.units.has(this.playerLordId)) {
      this.playerAlive = false;
      this.playerLordId = null;
    }
    const standing: number[] = [];
    if (this.playerAlive) standing.push(0);
    for (const lord of this.lords.values()) {
      if (lord.alive) standing.push(lord.faction);
    }
    // A war needs more than one contender: a lone lord on an empty map
    // has not won anything, it is simply the only one there.
    if (this.winner !== null) return;
    if (this.contenders > 1 && standing.length === 1) this.winner = standing[0];
    else if (this.contenders > 1 && standing.length === 0) this.winner = -1;
  }

  /** A fallen lord's host disperses and its works fall silent. */
  private eliminateFaction(faction: number): void {
    for (const unit of [...this.units.values()]) {
      if (unit.faction === faction) this.units.delete(unit.id);
    }
    for (const engine of [...this.siegeEngines.values()]) {
      if (engine.faction === faction) this.siegeEngines.delete(engine.id);
    }
  }

  // ------------------------------------------------------------------
  // Military support used by the combat and recruitment systems

  spawnUnit(type: UnitType, faction: number, x: number, y: number, militia: boolean, householdId: number | null): Unit {
    const def = UNITS[type];
    const spot = this.findWalkableNear(x, y);
    const unit: Unit = {
      id: this.nextUnitId++,
      type,
      faction,
      x: spot.x,
      y: spot.y,
      px: spot.x,
      py: spot.y,
      hp: def.hp,
      courage: def.courage * (militia ? MILITIA_COURAGE_MULT : 1),
      stance: 'aggressive',
      order: { kind: 'idle' },
      path: null,
      pathIdx: 0,
      cooldown: 0,
      militia,
      militiaHouseholdId: householdId,
      group: 0,
      onWall: false,
      chargeDistance: 0,
      crewingEngineId: null,
      siegeWorkTicks: 0,
      capturingBuildingId: null,
      oilCooldown: 0,
    };
    this.units.set(unit.id, unit);
    return unit;
  }

  retinueCount(): number {
    let n = 0;
    for (const u of this.units.values()) {
      if (u.faction === 0 && u.type === UnitType.RetinueGuard) n++;
    }
    return n;
  }

  /** Where a faction's routed troops flee to. */
  factionHome(faction: number): { x: number; y: number } {
    if (faction === 0) {
      for (const b of this.buildings.values()) {
        if (b.built && (b.type === BuildingType.Barracks || b.type === BuildingType.Stockpile)) {
          return this.findWalkableNear(b.x + b.w, b.y + b.h);
        }
      }
      return this.findWalkableNear(this.startX, this.startY);
    }
    return this.findWalkableNear(this.startX, this.startY);
  }

  onUnitDeath(unit: Unit): void {
    this.totalUnitDeaths++;
    if (unit.faction === 0) {
      this.unitsLost++;
      // Losing neighbours to war grieves the whole settlement, and
      // militia deaths cut deepest: those were working families.
      this.grief += unit.militia ? APPROVAL.griefPerDeath : APPROVAL.griefPerDeath * 0.4;
      if (unit.militia && unit.militiaHouseholdId !== null) {
        const household = this.households.get(unit.militiaHouseholdId);
        if (household && household.memberIds.length === 0) this.households.delete(household.id);
      }
    }
  }

  /** A surviving militiaman puts down his spear and goes back to work. */
  returnMilitiaToHousehold(unit: Unit): void {
    const householdId = unit.militiaHouseholdId;
    if (householdId === null) return;
    const household = this.households.get(householdId);
    if (!household) return;
    const spot = this.findWalkableNear(Math.round(unit.x), Math.round(unit.y));
    const person: Person = {
      id: this.nextPersonId++,
      householdId: household.id,
      x: spot.x,
      y: spot.y,
      px: spot.x,
      py: spot.y,
      task: { kind: 'idle', wanderTicks: 20 + this.rng.int(100) },
      path: null,
      pathIdx: 0,
      carrying: null,
      carryQty: 0,
      lastTileIdx: this.world.idx(spot.x, spot.y),
    };
    this.people.set(person.id, person);
    household.memberIds.push(person.id);
  }

  /** Structural damage; buildings collapse when their hit points run out. */
  damageBuilding(building: Building, amount: number): void {
    const def = BUILDING_DATA[building.type];
    const maxHp = def.hp ?? 400;
    const damage = (this.buildingDamage.get(building.id) ?? 0) + amount;
    if (damage >= maxHp) {
      this.buildingDamage.delete(building.id);
      this.removeBuilding(building);
      return;
    }
    this.buildingDamage.set(building.id, damage);
  }

  /** Torch-bearers and fire throwers set light to what they attack. */
  tryIgnite(building: Building): void {
    igniteBuilding(this, building.id);
  }

  /** Sets a building alight by id, for scenarios and tests. */
  igniteAt(buildingId: number): boolean {
    return igniteBuilding(this, buildingId);
  }

  /** A unit stepping on a killing pit springs it. */
  checkTrap(unit: Unit): void {
    if (unit.faction === 0) return; // your own folk know where the pits are
    const idx = this.world.idx(Math.round(unit.x), Math.round(unit.y));
    if (this.world.traps[idx] === TrapKind.KillingPit) {
      this.world.traps[idx] = TrapKind.None;
      this.world.markChanged(idx);
      unit.hp = 0;
      this.onUnitDeath(unit);
    }
  }


  // ------------------------------------------------------------------
  // Siege support used by the siege and fire systems

  nextEngineIdValue(): number {
    return this.nextEngineId++;
  }

  /** Advances engines under construction at the siege workshop. */
  private updateEngineQueue(): void {
    for (let i = this.engineQueue.length - 1; i >= 0; i--) {
      const ticket = this.engineQueue[i];
      ticket.ticksLeft--;
      if (ticket.ticksLeft > 0) continue;
      this.engineQueue.splice(i, 1);
      const workshop = this.buildings.get(ticket.buildingId);
      const spot = workshop
        ? this.findWalkableNear(workshop.x + workshop.w, workshop.y + workshop.h)
        : this.findWalkableNear(this.startX, this.startY);
      this.spawnEngine(ticket.type, 0, spot.x, spot.y);
    }
  }

  /** Damage to a wall tile; the piece comes down when it is spent. */
  damageWall(idx: number, amount: number): void {
    const kind = this.world.walls[idx] as WallKind;
    const def = WALL_DATA[kind];
    if (!def) return;
    const damage = (this.wallDamage.get(idx) ?? 0) + amount;
    if (damage >= def.hp) {
      this.breachWall(idx);
      return;
    }
    this.wallDamage.set(idx, damage);
  }

  /** Removes a wall piece and everything that hung on it. */
  breachWall(idx: number): void {
    this.wallDamage.delete(idx);
    this.world.walls[idx] = WallKind.None;
    this.world.crenellated[idx] = 0;
    this.world.markChanged(idx);
    for (const ladder of [...this.ladders.values()]) {
      if (ladder.topIdx === idx) this.removeLadder(ladder);
    }
    // Anyone standing on the vanished wall falls to the ground beside it.
    for (const unit of this.units.values()) {
      if (this.world.idx(Math.round(unit.x), Math.round(unit.y)) !== idx) continue;
      const spot = this.findWalkableNear(idx % this.world.width, (idx / this.world.width) | 0);
      unit.x = spot.x;
      unit.y = spot.y;
      unit.path = null;
      unit.onWall = false;
    }
  }

  /** A tunnel fired beneath a wall takes a stretch of it down. */
  collapseWall(idx: number, radius: number): void {
    const cx = idx % this.world.width;
    const cy = (idx / this.world.width) | 0;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (!this.world.inBounds(x, y)) continue;
        const i = this.world.idx(x, y);
        if (this.world.walls[i] !== WallKind.None) this.breachWall(i);
      }
    }
  }

  removeLadder(ladder: Ladder): void {
    this.ladders.delete(ladder.id);
    // Only clear the access flag if no other ladder still stands here.
    let footStillUsed = false;
    let topStillUsed = false;
    for (const other of this.ladders.values()) {
      if (other.footIdx === ladder.footIdx || other.topIdx === ladder.footIdx) footStillUsed = true;
      if (other.footIdx === ladder.topIdx || other.topIdx === ladder.topIdx) topStillUsed = true;
    }
    if (!footStillUsed) this.world.wallAccess[ladder.footIdx] = 0;
    if (!topStillUsed) this.world.wallAccess[ladder.topIdx] = 0;
    this.world.markChanged(ladder.footIdx);
    this.world.markChanged(ladder.topIdx);
  }

  /** A siege tower against a wall opens a way up at both ends. */
  openWallAccessAt(fromX: number, fromY: number, wallIdx: number): void {
    if (this.world.inBounds(fromX, fromY)) {
      const footIdx = this.world.idx(fromX, fromY);
      this.world.wallAccess[footIdx] = 1;
      this.world.markChanged(footIdx);
    }
    this.world.wallAccess[wallIdx] = 1;
    this.world.markChanged(wallIdx);
  }

  destroyEngine(engine: SiegeEngine): void {
    for (const id of engine.crewIds) {
      const crew = this.units.get(id);
      if (crew) crew.crewingEngineId = null;
    }
    this.siegeEngines.delete(engine.id);
  }

  /** A captured gatehouse opens for its captor's army. */
  captureGate(gate: Building, faction: number): void {
    gate.locked = false;
    gate.capturedBy = faction;
    for (let ty = gate.y; ty < gate.y + gate.h; ty++) {
      for (let tx = gate.x; tx < gate.x + gate.w; tx++) {
        const i = this.world.idx(tx, ty);
        this.world.gateState[i] = GateState.Open;
        this.world.markChanged(i);
      }
    }
  }

  /** True when this engineer stands in a gatehouse of his own side. */
  inOwnGatehouse(unit: Unit): boolean {
    const x = Math.round(unit.x);
    const y = Math.round(unit.y);
    if (!this.world.inBounds(x, y)) return false;
    const occ = this.world.occupancy[this.world.idx(x, y)];
    if (occ === 0) return false;
    const b = this.buildings.get(occ - 1);
    if (!b || !BUILDING_DATA[b.type].isGate) return false;
    return (b.capturedBy ?? 0) === unit.faction;
  }

  /** An oil pot in the armoury, ready for a crew to pour. */
  oilPotAt(_unit: Unit): boolean {
    for (const b of this.buildings.values()) {
      if (b.built && b.type === BuildingType.Armoury && stockGet(b.stock, Good.OilPot) > 0) return true;
    }
    return false;
  }

  consumeOilPot(): void {
    for (const b of this.buildings.values()) {
      if (b.built && b.type === BuildingType.Armoury && stockGet(b.stock, Good.OilPot) > 0) {
        stockAdd(b.stock, Good.OilPot, -1);
        return;
      }
    }
  }

  /**
   * Arrow protection for a soldier: the engine he crews, or the best
   * mantlet or engine he is sheltering behind.
   */
  coverAt(unit: Unit): number {
    let best = 0;
    if (unit.crewingEngineId !== null) {
      const own = this.siegeEngines.get(unit.crewingEngineId);
      if (own) best = ENGINES[own.type].cover;
    }
    for (const engine of this.siegeEngines.values()) {
      if (engine.faction !== unit.faction) continue;
      const cover = ENGINES[engine.type].cover;
      if (cover <= best) continue;
      if (Math.hypot(engine.x - unit.x, engine.y - unit.y) <= 2.5) best = cover;
    }
    return best;
  }

  /** Sets a tunneller digging under a wall tile. */
  startTunnel(unit: Unit, wallIdx: number): void {
    if (this.world.walls[wallIdx] === WallKind.None) return;
    const tunnel: Tunnel = {
      id: this.nextTunnelId++,
      faction: unit.faction,
      targetIdx: wallIdx,
      ticksLeft: TUNNEL_DIG_SECONDS * TICKS_PER_SECOND,
      diggerId: unit.id,
    };
    this.tunnels.set(tunnel.id, tunnel);
    unit.siegeWorkTicks = tunnel.ticksLeft;
    const spot = this.findWalkableNear(wallIdx % this.world.width, (wallIdx / this.world.width) | 0);
    unit.order = { kind: 'move', tx: spot.x, ty: spot.y, attackMove: false };
    unit.path = null;
  }

  /** Sends a ladderman to the foot of a wall to set his ladder. */
  sendLadderman(unit: Unit, wallIdx: number): void {
    const spot = this.findWalkableNear(wallIdx % this.world.width, (wallIdx / this.world.width) | 0);
    unit.order = { kind: 'move', tx: spot.x, ty: spot.y, attackMove: false };
    unit.path = null;
    unit.siegeWorkTicks = LADDER_PLACE_SECONDS * TICKS_PER_SECOND;
  }

  /**
   * True when this soldier could actually walk into the enemy's town:
   * a breach, an open gate, or a ladder he can climb.
   */
  wayInIsOpen(tx: number, ty: number, unit: Unit): boolean {
    const target = this.findWalkableNear(tx, ty);
    return (
      findPath(this.world, Math.round(unit.x), Math.round(unit.y), target.x, target.y, {
        hostile: unit.faction !== 0,
        garrison: true,
      }) !== null
    );
  }

  enginesByIds(ids: readonly number[]): SiegeEngine[] {
    const result: SiegeEngine[] = [];
    for (const id of ids) {
      const engine = this.siegeEngines.get(id);
      if (engine && engine.faction === 0) result.push(engine);
    }
    return result;
  }

  /** Attaches free engineers to a finished engine. */
  crewEngine(engine: SiegeEngine): void {
    const def = ENGINES[engine.type];
    for (const unit of this.units.values()) {
      if (engine.crewIds.length >= def.crew) break;
      if (unit.faction !== engine.faction || unit.type !== UnitType.Engineer) continue;
      if (unit.crewingEngineId !== null) continue;
      unit.crewingEngineId = engine.id;
      engine.crewIds.push(unit.id);
    }
  }

  spawnEngine(type: EngineType, faction: number, x: number, y: number): SiegeEngine {
    const def = ENGINES[type];
    const spot = this.findWalkableNear(x, y);
    const engine: SiegeEngine = {
      id: this.nextEngineIdValue(),
      type,
      faction,
      x: spot.x,
      y: spot.y,
      px: spot.x,
      py: spot.y,
      hp: def.hp,
      crewIds: [],
      order: { kind: 'idle' },
      path: null,
      pathIdx: 0,
      cooldown: 0,
      planted: false,
      carcassLoaded: false,
    };
    this.siegeEngines.set(engine.id, engine);
    this.crewEngine(engine);
    return engine;
  }

  unitsByIds(ids: readonly number[]): Unit[] {
    const result: Unit[] = [];
    for (const id of ids) {
      const unit = this.units.get(id);
      if (unit && unit.faction === 0) result.push(unit);
    }
    return result;
  }

  hasDev(nodeId: string): boolean {
    return this.devUnlocked.includes(nodeId);
  }

  run(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.step();
  }

  // ------------------------------------------------------------------
  // Initial settlement

  private spawnInitialSettlement(): void {
    const rng = this.rng.child('settlement');
    const site = this.findFootprint(this.startX, this.startY, 3, 3);
    const stockpile = this.createBuilding(BuildingType.Stockpile, site.x, site.y, true);
    for (const g of GOOD_LIST) {
      const qty = stockGet(START_GOODS, g);
      if (qty > 0) stockAdd(stockpile.stock, g, qty);
    }
    for (let i = 0; i < START_HOUSEHOLDS; i++) {
      const size = rng.range(HOUSEHOLD_MIN_SIZE + 1, HOUSEHOLD_MAX_SIZE - 1);
      this.spawnHousehold(size, site.x + 1, site.y + 3 + i);
    }
  }

  /** Nearest x by y footprint of fully buildable tiles, spiralling out. */
  private findFootprint(cx: number, cy: number, w: number, h: number): { x: number; y: number } {
    for (let r = 0; r < Math.max(this.world.width, this.world.height); r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (this.footprintBuildable(x, y, w, h)) return { x, y };
        }
      }
    }
    return { x: cx, y: cy };
  }

  private footprintBuildable(x: number, y: number, w: number, h: number): boolean {
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        if (!this.world.inBounds(tx, ty) || !this.world.isBuildable(tx, ty)) return false;
      }
    }
    return true;
  }

  private spawnHousehold(size: number, nearX: number, nearY: number): Household {
    const household: Household = {
      id: this.nextHouseholdId++,
      memberIds: [],
      plotId: null,
      workplaceId: null,
      foodDebt: 0,
      fuel: 2,
      fuelDebt: 0,
      coldDays: 0,
      clothesWear: 0,
      shoesWear: 0,
      variety: 0,
      hasMarket: false,
      hasWater: false,
      hasAle: false,
      faithLevel: 0,
      hasClothes: true,
      hasShoes: true,
      approval: 50,
    };
    this.households.set(household.id, household);
    for (let m = 0; m < size; m++) {
      const spot = this.findWalkableNear(nearX + m, nearY);
      const person: Person = {
        id: this.nextPersonId++,
        householdId: household.id,
        x: spot.x,
        y: spot.y,
        px: spot.x,
        py: spot.y,
        task: { kind: 'idle', wanderTicks: 20 + this.rng.int(100) },
        path: null,
        pathIdx: 0,
        carrying: null,
        carryQty: 0,
        lastTileIdx: this.world.idx(spot.x, spot.y),
      };
      this.people.set(person.id, person);
      household.memberIds.push(person.id);
    }
    return household;
  }

  findWalkableNear(cx: number, cy: number): { x: number; y: number } {
    for (let r = 0; r < Math.max(this.world.width, this.world.height); r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = cx + dx;
          const y = cy + dy;
          if (this.world.inBounds(x, y) && this.world.isWalkable(x, y)) return { x, y };
        }
      }
    }
    return { x: cx, y: cy };
  }

  // ------------------------------------------------------------------
  // Queries shared by command execution and the UI

  canPlaceBuilding(type: BuildingType, x: number, y: number): boolean {
    const def = BUILDING_DATA[type];
    if (def.requires === 'marsh') {
      for (let ty = y; ty < y + def.h; ty++) {
        for (let tx = x; tx < x + def.w; tx++) {
          if (!this.world.inBounds(tx, ty)) return false;
          const i = this.world.idx(tx, ty);
          if (
            this.world.terrain[i] !== Terrain.Marsh ||
            this.world.occupancy[i] !== 0 ||
            this.world.roads[i] !== RoadKind.None
          ) {
            return false;
          }
        }
      }
      return true;
    }
    if (def.isGate) {
      // Gatehouses straddle roads by design.
      for (let ty = y; ty < y + def.h; ty++) {
        for (let tx = x; tx < x + def.w; tx++) {
          if (!this.world.inBounds(tx, ty)) return false;
          const i = this.world.idx(tx, ty);
          const terr = this.world.terrainAt(tx, ty);
          if (!TERRAIN_DATA[terr].buildable) return false;
          if (
            this.world.deposit[i] !== Deposit.None ||
            this.world.occupancy[i] !== 0 ||
            this.world.plotReserved[i] !== 0 ||
            this.world.fieldReserved[i] !== 0 ||
            this.world.walls[i] !== WallKind.None ||
            this.world.moat[i] !== MoatState.None
          ) {
            return false;
          }
        }
      }
      return true;
    }
    if (!this.footprintBuildable(x, y, def.w, def.h)) return false;
    switch (def.requires) {
      case 'trees':
        return this.findTreeNear(x + def.w / 2, y + def.h / 2) !== -1;
      case 'stone':
        return this.adjacentDeposit(x, y, def.w, def.h, Deposit.Stone) !== -1;
      case 'iron':
        return this.adjacentDeposit(x, y, def.w, def.h, Deposit.Iron) !== -1;
      case 'gold':
        return this.adjacentDeposit(x, y, def.w, def.h, Deposit.Gold) !== -1;
      case 'water':
        return this.adjacentTerrainTile(x, y, def.w, def.h, [Terrain.Water, Terrain.Ford]) !== -1;
      case 'hunting':
        return this.nearestTerrainWithin(x + def.w / 2, y + def.h / 2, Terrain.HuntingGround, 12) !== -1;
      case 'berries':
        return this.nearestTerrainWithin(x + def.w / 2, y + def.h / 2, Terrain.BerryThicket, 12) !== -1;
      default:
        return true;
    }
  }

  /** A tile of any given terrain ringing the footprint, else -1. */
  adjacentTerrainTile(x: number, y: number, w: number, h: number, kinds: Terrain[]): number {
    for (let ty = y - 1; ty <= y + h; ty++) {
      for (let tx = x - 1; tx <= x + w; tx++) {
        const onEdge = tx === x - 1 || tx === x + w || ty === y - 1 || ty === y + h;
        if (!onEdge || !this.world.inBounds(tx, ty)) continue;
        if (kinds.includes(this.world.terrainAt(tx, ty))) return this.world.idx(tx, ty);
      }
    }
    return -1;
  }

  /** Nearest tile of a terrain within range of a point, else -1. */
  nearestTerrainWithin(cx: number, cy: number, terrain: Terrain, range: number): number {
    let best = -1;
    let bestDist = Infinity;
    for (let ty = Math.max(0, Math.floor(cy - range)); ty <= Math.min(this.world.height - 1, Math.ceil(cy + range)); ty++) {
      for (let tx = Math.max(0, Math.floor(cx - range)); tx <= Math.min(this.world.width - 1, Math.ceil(cx + range)); tx++) {
        if (this.world.terrainAt(tx, ty) !== terrain) continue;
        const d = (tx - cx) * (tx - cx) + (ty - cy) * (ty - cy);
        if (d < bestDist && d <= range * range) {
          bestDist = d;
          best = this.world.idx(tx, ty);
        }
      }
    }
    return best;
  }

  /** Walls rise on open buildable ground; gates may sit on roads. */
  canBuildWallAt(x: number, y: number, kind: WallKind): boolean {
    if (!this.world.inBounds(x, y)) return false;
    const i = this.world.idx(x, y);
    if (this.world.walls[i] !== WallKind.None) return false;
    if (this.world.occupancy[i] !== 0 || this.world.plotReserved[i] !== 0 || this.world.fieldReserved[i] !== 0) return false;
    if (this.world.moat[i] !== MoatState.None || this.world.traps[i] !== TrapKind.None) return false;
    const terr = this.world.terrainAt(x, y);
    if (!TERRAIN_DATA[terr].buildable) return false;
    if (this.world.deposit[i] !== Deposit.None) return false;
    // Wooden gates and stairs may straddle a road; solid walls may not.
    if (this.world.roads[i] !== RoadKind.None && kind !== WallKind.WoodenGate && kind !== WallKind.Stairs) return false;
    return true;
  }

  canPlaceField(x: number, y: number, w: number, h: number): boolean {
    if (w < FIELD_MIN_SIZE || h < FIELD_MIN_SIZE || w * h > FIELD_MAX_AREA) return false;
    const drained = this.hasDev('fieldDrainage');
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        if (!this.world.inBounds(tx, ty)) return false;
        const terr = this.world.terrainAt(tx, ty);
        const marshOk = drained && terr === Terrain.Marsh;
        if (!marshOk && !this.world.isBuildable(tx, ty)) return false;
        if (marshOk) {
          const i = this.world.idx(tx, ty);
          if (this.world.occupancy[i] !== 0 || this.world.plotReserved[i] !== 0 || this.world.fieldReserved[i] !== 0) return false;
        } else if (terr !== Terrain.Grass && terr !== Terrain.Meadow && terr !== Terrain.DryEarth) {
          return false;
        }
      }
    }
    return true;
  }

  canPlacePlot(x: number, y: number, w: number, h: number): boolean {
    if (w < PLOT_MIN_W || h < PLOT_MIN_H) {
      // Allow the rectangle in either orientation.
      if (h < PLOT_MIN_W || w < PLOT_MIN_H) return false;
    }
    if (w * h > PLOT_MAX_AREA) return false;
    if (!this.footprintBuildable(x, y, w, h)) return false;
    // At least one edge tile must touch a road.
    for (let ty = y - 1; ty <= y + h; ty++) {
      for (let tx = x - 1; tx <= x + w; tx++) {
        const onEdge = tx === x - 1 || tx === x + w || ty === y - 1 || ty === y + h;
        if (!onEdge || !this.world.inBounds(tx, ty)) continue;
        if (this.world.roads[this.world.idx(tx, ty)] !== RoadKind.None) return true;
      }
    }
    return false;
  }

  canPaintRoad(x: number, y: number): boolean {
    if (!this.world.inBounds(x, y)) return false;
    const i = this.world.idx(x, y);
    const terr = this.world.terrain[i] as Terrain;
    const groundOk = terr === Terrain.Grass || terr === Terrain.Meadow || terr === Terrain.DryEarth;
    return groundOk && this.world.occupancy[i] === 0 && this.world.deposit[i] === Deposit.None;
  }

  /** Nearest tree-bearing forest tile within woodcutter range, else -1. */
  findTreeNear(cx: number, cy: number): number {
    const { width: w } = this.world;
    let best = -1;
    let bestDist = Infinity;
    const r = WOODCUTTER_RANGE;
    for (let ty = Math.max(0, Math.floor(cy - r)); ty <= Math.min(this.world.height - 1, Math.ceil(cy + r)); ty++) {
      for (let tx = Math.max(0, Math.floor(cx - r)); tx <= Math.min(this.world.width - 1, Math.ceil(cx + r)); tx++) {
        const i = ty * w + tx;
        if (this.world.terrain[i] !== Terrain.Forest || this.world.trees[i] === 0) continue;
        const d = (tx - cx) * (tx - cx) + (ty - cy) * (ty - cy);
        if (d < bestDist && d <= r * r) {
          bestDist = d;
          best = i;
        }
      }
    }
    return best;
  }

  /** A deposit tile of the given kind with stock left, ringing the footprint. */
  adjacentDeposit(x: number, y: number, w: number, h: number, kind: Deposit): number {
    for (let ty = y - 1; ty <= y + h; ty++) {
      for (let tx = x - 1; tx <= x + w; tx++) {
        const onEdge = tx === x - 1 || tx === x + w || ty === y - 1 || ty === y + h;
        if (!onEdge || !this.world.inBounds(tx, ty)) continue;
        const i = this.world.idx(tx, ty);
        if ((this.world.deposit[i] as Deposit) === kind && this.world.depositAmount[i] > 0) return i;
      }
    }
    return -1;
  }

  /** A marsh tile ringing the footprint (pitch rigs sit on marsh already). */
  adjacentMarsh(x: number, y: number, w: number, h: number): number {
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        if (this.world.terrainAt(tx, ty) === Terrain.Marsh) return this.world.idx(tx, ty);
      }
    }
    return -1;
  }

  /** Built storage buildings that accept a good, insertion order. */
  storagesAccepting(good: Good): Building[] {
    const result: Building[] = [];
    for (const b of this.buildings.values()) {
      if (b.built && this.storageAccepts(b.type, good)) result.push(b);
    }
    return result;
  }

  storageAccepts(type: BuildingType, good: Good): boolean {
    if (type === BuildingType.Armoury) return ARMS_GOODS.includes(good);
    if (type === BuildingType.Granary) return GOODS[good].isFood;
    if (type === BuildingType.Stockpile) return !GOODS[good].isFood && !ARMS_GOODS.includes(good);
    return false;
  }

  /** Total of a good across built storage buildings, for the top bar. */
  totalStock(good: Good): number {
    let sum = 0;
    for (const b of this.buildings.values()) {
      if (b.built && BUILDING_DATA[b.type].kind === 'storage') sum += stockGet(b.stock, good);
    }
    return sum;
  }

  buildingAt(x: number, y: number): Building | null {
    if (!this.world.inBounds(x, y)) return null;
    const occ = this.world.occupancy[this.world.idx(x, y)];
    return occ === 0 ? null : (this.buildings.get(occ - 1) ?? null);
  }

  // ------------------------------------------------------------------
  // Command execution

  private execute(command: Command): void {
    switch (command.type) {
      case 'placeBuilding': {
        if (!this.canPlaceBuilding(command.building, command.x, command.y)) return;
        const def = BUILDING_DATA[command.building];
        const purseCost = def.purseCost ?? 0;
        if (purseCost > 0) {
          if (this.purse < purseCost) return;
        }
        if (def.kind === 'castle') {
          // Castle works pay from storage instantly and rise at once.
          for (const good of GOOD_LIST) {
            const need = stockGet(def.cost, good);
            if (need === 0) continue;
            let available = 0;
            for (const b of this.storagesAccepting(good)) {
              available += stockGet(b.stock, good) - stockGet(b.reservedStock, good);
            }
            if (available < need) return;
          }
          if (purseCost > 0) this.purse -= purseCost;
          for (const good of GOOD_LIST) {
            const need = stockGet(def.cost, good);
            if (need > 0) this.takeFromStorage(good, need);
          }
          const b = this.createBuilding(command.building, command.x, command.y, true);
          if (def.isGate) {
            for (let ty = b.y; ty < b.y + b.h; ty++) {
              for (let tx = b.x; tx < b.x + b.w; tx++) {
                this.world.gateState[this.world.idx(tx, ty)] = GateState.Open;
              }
            }
          }
          break;
        }
        if (purseCost > 0) this.purse -= purseCost;
        this.createBuilding(command.building, command.x, command.y, false);
        break;
      }
      case 'setTaxLevel': {
        if (command.level >= 0 && command.level <= 3) this.taxLevel = command.level;
        break;
      }
      case 'setTitheLevel': {
        if (command.level >= 0 && command.level <= 3) this.titheLevel = command.level;
        break;
      }
      case 'establishRoute': {
        const rule = this.tradeRules[command.good];
        if (rule?.established) return;
        if (this.treasury < ROUTE_COST) return;
        this.treasury -= ROUTE_COST;
        this.tradeRules[command.good] = { established: true, mode: 'off', min: 0, max: 0 };
        break;
      }
      case 'setTradeRule': {
        const rule = this.tradeRules[command.good];
        if (!rule || !rule.established) return;
        rule.mode = command.mode;
        rule.min = Math.max(0, command.min);
        rule.max = Math.max(0, command.max);
        break;
      }
      case 'placePlot': {
        if (!this.canPlacePlot(command.x, command.y, command.w, command.h)) return;
        this.createPlot(command.x, command.y, command.w, command.h);
        break;
      }
      case 'paintRoad': {
        for (const t of command.tiles) {
          if (!this.canPaintRoad(t.x, t.y)) continue;
          const i = this.world.idx(t.x, t.y);
          const current = this.world.roads[i] as RoadKind;
          if (command.kind === RoadKind.Dirt) {
            if (current === RoadKind.None) {
              this.world.roads[i] = RoadKind.Dirt;
              this.world.markChanged(i);
            }
          } else if (command.kind === RoadKind.Cobbled && current !== RoadKind.Cobbled) {
            // Cobbling pays stone from storage directly; the haul trip
            // is abstracted until the construction UX pass in M5.
            if (this.takeFromStorage(Good.Stone, COBBLE_STONE_COST)) {
              this.world.roads[i] = RoadKind.Cobbled;
              this.world.markChanged(i);
            }
          }
        }
        break;
      }
      case 'demolish': {
        const b = this.buildings.get(command.buildingId);
        if (b) this.removeBuilding(b);
        break;
      }
      case 'placeField': {
        if (!this.canPlaceField(command.x, command.y, command.w, command.h)) return;
        const field: Field = {
          id: this.nextFieldId++,
          x: command.x,
          y: command.y,
          w: command.w,
          h: command.h,
          rotation: [Crop.Wheat, 'fallow', 'fallow'],
          slotIndex: 0,
          phase: 'fallow',
          workDone: 0,
          stock: {},
          reservedOut: 0,
          oxId: null,
        };
        this.fields.set(field.id, field);
        for (let ty = field.y; ty < field.y + field.h; ty++) {
          for (let tx = field.x; tx < field.x + field.w; tx++) {
            const i = this.world.idx(tx, ty);
            this.world.fieldReserved[i] = field.id + 1;
            this.world.markChanged(i);
          }
        }
        break;
      }
      case 'removeField': {
        const field = this.fields.get(command.fieldId);
        if (!field) return;
        if (field.oxId !== null) {
          const ox = this.oxen.get(field.oxId);
          if (ox) {
            ox.fieldId = null;
            ox.state = 'stabled';
            ox.path = null;
          }
        }
        for (let ty = field.y; ty < field.y + field.h; ty++) {
          for (let tx = field.x; tx < field.x + field.w; tx++) {
            const i = this.world.idx(tx, ty);
            if (this.world.fieldReserved[i] === field.id + 1) {
              this.world.fieldReserved[i] = 0;
              this.world.markChanged(i);
            }
          }
        }
        this.fields.delete(field.id);
        break;
      }
      case 'setFieldRotation': {
        const field = this.fields.get(command.fieldId);
        if (!field) return;
        field.rotation = command.rotation;
        break;
      }
      case 'setPlotExtension': {
        const plot = this.plots.get(command.plotId);
        if (!plot || plot.extension !== null) return;
        const cost = BACKYARD_DATA[command.extension].costTimber;
        if (!this.takeFromStorage(Good.Timber, cost)) return;
        plot.extension = command.extension;
        plot.extensionTicks = BACKYARD_DATA[command.extension].periodSeconds * TICKS_PER_SECOND;
        break;
      }
      case 'setHarvestCrunch': {
        this.harvestCrunch = command.on;
        break;
      }
      case 'setRations': {
        if (command.level >= 0 && command.level <= 3) this.rations = command.level;
        break;
      }
      case 'upgradePlot': {
        if (!this.canUpgradePlot(command.plotId).ok) return;
        const plot = this.plots.get(command.plotId)!;
        const def = PLOT_UPGRADES[plot.level + 1];
        for (const good of GOOD_LIST) {
          const need = stockGet(def.cost, good);
          if (need > 0) this.takeFromStorage(good, need);
        }
        plot.upgradeTicksLeft = def.upgradeSeconds * TICKS_PER_SECOND;
        break;
      }
      case 'unlockDev': {
        const node = DEV_NODES.find((n) => n.id === command.nodeId);
        if (!node || this.devUnlocked.includes(node.id) || this.devPoints < node.cost) return;
        this.devPoints -= node.cost;
        this.devUnlocked.push(node.id);
        break;
      }
      case 'buildWalls': {
        const def = WALL_DATA[command.kind];
        if (!def) return;
        for (const t of command.tiles) {
          if (!this.canBuildWallAt(t.x, t.y, command.kind)) continue;
          if (!this.takeFromStorage(def.cost.good, def.cost.qty)) break;
          const i = this.world.idx(t.x, t.y);
          this.world.walls[i] = command.kind;
          this.world.markChanged(i);
        }
        break;
      }
      case 'demolishWalls': {
        for (const t of command.tiles) {
          if (!this.world.inBounds(t.x, t.y)) continue;
          const i = this.world.idx(t.x, t.y);
          if (this.world.walls[i] !== WallKind.None) {
            this.world.walls[i] = WallKind.None;
            this.world.crenellated[i] = 0;
            this.world.markChanged(i);
          }
        }
        break;
      }
      case 'crenellate': {
        for (const t of command.tiles) {
          if (!this.world.inBounds(t.x, t.y)) continue;
          const i = this.world.idx(t.x, t.y);
          const kind = this.world.walls[i] as WallKind;
          if ((kind === WallKind.Stone || kind === WallKind.HighStone) && this.world.crenellated[i] === 0) {
            if (!this.takeFromStorage(Good.Stone, CRENELLATION_COST)) break;
            this.world.crenellated[i] = 1;
            this.world.markChanged(i);
          }
        }
        break;
      }
      case 'designateMoat': {
        for (const t of command.tiles) {
          if (!this.world.inBounds(t.x, t.y)) continue;
          const i = this.world.idx(t.x, t.y);
          if (this.world.moat[i] !== MoatState.None) continue;
          if (!this.world.isBuildable(t.x, t.y)) continue;
          this.world.moat[i] = MoatState.Designated;
          this.world.markChanged(i);
        }
        break;
      }
      case 'placeTrap': {
        const cost =
          command.kind === TrapKind.KillingPit
            ? { good: Good.Timber, qty: PIT_COST_TIMBER }
            : { good: Good.Pitch, qty: PITCH_DITCH_COST_PITCH };
        for (const t of command.tiles) {
          if (!this.world.inBounds(t.x, t.y)) continue;
          const i = this.world.idx(t.x, t.y);
          if (this.world.traps[i] !== TrapKind.None) continue;
          const terr = this.world.terrainAt(t.x, t.y);
          if (!TERRAIN_DATA[terr].walkable || this.world.walls[i] !== 0 || this.world.occupancy[i] !== 0) continue;
          if (!this.takeFromStorage(cost.good, cost.qty)) break;
          this.world.traps[i] = command.kind;
          this.world.markChanged(i);
        }
        break;
      }
      case 'toggleGateLock': {
        const b = this.buildings.get(command.buildingId);
        if (!b || !BUILDING_DATA[b.type].isGate) return;
        b.locked = !b.locked;
        const state = b.locked ? GateState.Locked : GateState.Open;
        for (let ty = b.y; ty < b.y + b.h; ty++) {
          for (let tx = b.x; tx < b.x + b.w; tx++) {
            this.world.gateState[this.world.idx(tx, ty)] = state;
          }
        }
        break;
      }
      case 'recruit': {
        startRecruit(this, command.unit);
        break;
      }
      case 'musterMilitia': {
        musterMilitia(this, command.count);
        break;
      }
      case 'disbandMilitia': {
        disbandMilitia(this);
        break;
      }
      case 'orderMove': {
        for (const unit of this.unitsByIds(command.unitIds)) {
          unit.order = { kind: 'move', tx: command.x, ty: command.y, attackMove: command.attackMove };
          unit.path = null;
          unit.pathIdx = 0;
        }
        break;
      }
      case 'orderAttack': {
        for (const unit of this.unitsByIds(command.unitIds)) {
          unit.order = { kind: 'attack', targetId: command.targetId };
          unit.path = null;
          unit.pathIdx = 0;
        }
        break;
      }
      case 'orderAttackBuilding': {
        for (const unit of this.unitsByIds(command.unitIds)) {
          unit.order = { kind: 'attackBuilding', buildingId: command.buildingId };
          unit.path = null;
          unit.pathIdx = 0;
        }
        break;
      }
      case 'orderPatrol': {
        for (const unit of this.unitsByIds(command.unitIds)) {
          unit.order = {
            kind: 'patrol',
            ax: Math.round(unit.x),
            ay: Math.round(unit.y),
            bx: command.x,
            by: command.y,
            towardB: true,
          };
          unit.path = null;
          unit.pathIdx = 0;
        }
        break;
      }
      case 'orderStop': {
        for (const unit of this.unitsByIds(command.unitIds)) {
          unit.order = { kind: 'idle' };
          unit.path = null;
          unit.pathIdx = 0;
        }
        break;
      }
      case 'setStance': {
        for (const unit of this.unitsByIds(command.unitIds)) unit.stance = command.stance;
        break;
      }
      case 'setControlGroup': {
        // Assigning a group clears it from everyone else.
        for (const unit of this.units.values()) {
          if (unit.faction === 0 && unit.group === command.group) unit.group = 0;
        }
        for (const unit of this.unitsByIds(command.unitIds)) unit.group = command.group;
        break;
      }
      case 'buildEngine': {
        if (!canBuildEngine(this, command.engine).ok) return;
        const cost = engineCost(this, command.engine);
        if (!this.takeFromStorage(Good.Planks, cost.planks)) return;
        this.purse -= cost.gold;
        let workshopId = 0;
        for (const b of this.buildings.values()) {
          if (b.built && b.type === BuildingType.SiegeWorkshop) {
            workshopId = b.id;
            break;
          }
        }
        this.engineQueue.push({
          type: command.engine,
          ticksLeft: Math.round(ENGINES[command.engine].buildSeconds * TICKS_PER_SECOND),
          buildingId: workshopId,
        });
        break;
      }
      case 'orderEngineMove': {
        for (const engine of this.enginesByIds(command.engineIds)) {
          engine.order = { kind: 'move', tx: command.x, ty: command.y };
          engine.path = null;
        }
        break;
      }
      case 'orderEngineAttackWall': {
        if (!this.world.inBounds(command.x, command.y)) return;
        const idx = this.world.idx(command.x, command.y);
        for (const engine of this.enginesByIds(command.engineIds)) {
          engine.order = { kind: 'attackWall', tileIdx: idx };
          engine.path = null;
        }
        break;
      }
      case 'orderEngineAttackBuilding': {
        for (const engine of this.enginesByIds(command.engineIds)) {
          engine.order = { kind: 'attackBuilding', buildingId: command.buildingId };
          engine.path = null;
        }
        break;
      }
      case 'orderEngineAssault': {
        if (!this.world.inBounds(command.x, command.y)) return;
        const idx = this.world.idx(command.x, command.y);
        for (const engine of this.enginesByIds(command.engineIds)) {
          engine.order = { kind: 'assault', tileIdx: idx };
          engine.path = null;
        }
        break;
      }
      case 'loadCarcass': {
        for (const engine of this.enginesByIds(command.engineIds)) {
          if (ENGINES[engine.type].canFlingCarcass) engine.carcassLoaded = true;
        }
        break;
      }
      case 'placeLadder': {
        for (const unit of this.unitsByIds(command.unitIds)) {
          if (!UNITS[unit.type].placesLadder || unit.siegeWorkTicks > 0) continue;
          unit.siegeWorkTicks = LADDER_PLACE_SECONDS * TICKS_PER_SECOND;
        }
        break;
      }
      case 'digTunnel': {
        if (!this.world.inBounds(command.x, command.y)) return;
        const idx = this.world.idx(command.x, command.y);
        if (this.world.walls[idx] === WallKind.None) return;
        for (const unit of this.unitsByIds(command.unitIds)) {
          if (!UNITS[unit.type].tunnels || unit.siegeWorkTicks > 0) continue;
          const tunnel: Tunnel = {
            id: this.nextTunnelId++,
            faction: unit.faction,
            targetIdx: idx,
            ticksLeft: TUNNEL_DIG_SECONDS * TICKS_PER_SECOND,
            diggerId: unit.id,
          };
          this.tunnels.set(tunnel.id, tunnel);
          unit.siegeWorkTicks = tunnel.ticksLeft;
          unit.order = { kind: 'move', tx: command.x, ty: command.y, attackMove: false };
          unit.path = null;
        }
        break;
      }
      case 'captureGate': {
        const gate = this.buildings.get(command.buildingId);
        if (!gate || !BUILDING_DATA[gate.type].isGate) return;
        for (const unit of this.unitsByIds(command.unitIds)) {
          if (!UNITS[unit.type].canClimbWalls) continue;
          unit.capturingBuildingId = gate.id;
          unit.siegeWorkTicks = GATE_CAPTURE_SECONDS * TICKS_PER_SECOND;
          unit.order = { kind: 'move', tx: gate.x, ty: gate.y, attackMove: false };
          unit.path = null;
        }
        break;
      }
      case 'lightBraziers': {
        for (const b of this.buildings.values()) {
          if (b.built && b.type === BuildingType.Brazier) {
            ignitePitchFrom(this, b.x + b.w / 2, b.y + b.h / 2);
          }
        }
        break;
      }
      case 'garrisonWall': {
        if (!this.world.inBounds(command.x, command.y)) return;
        for (const unit of this.unitsByIds(command.unitIds)) {
          unit.order = { kind: 'move', tx: command.x, ty: command.y, attackMove: false };
          unit.path = null;
          unit.pathIdx = 0;
        }
        break;
      }
      case 'debugAddGood': {
        const storages = this.storagesAccepting(command.good);
        if (storages.length > 0) stockAdd(storages[0].stock, command.good, command.qty);
        break;
      }
      case 'assignWorker': {
        const b = this.buildings.get(command.buildingId);
        const kind = b ? BUILDING_DATA[b.type].kind : 'storage';
        const staffable = kind === 'production' || kind === 'processing' || kind === 'farm';
        if (!b || !b.built || !staffable || b.workerHouseholdId !== null) return;
        for (const h of this.households.values()) {
          if (h.workplaceId === null) {
            h.workplaceId = b.id;
            b.workerHouseholdId = h.id;
            return;
          }
        }
        break;
      }
      case 'unassignWorker': {
        const b = this.buildings.get(command.buildingId);
        if (!b || b.workerHouseholdId === null) return;
        const h = this.households.get(b.workerHouseholdId);
        if (h) {
          h.workplaceId = null;
          const workTasks = ['lumber', 'extract', 'gather', 'process', 'farm'];
          for (const memberId of h.memberIds) {
            const member = this.people.get(memberId);
            if (member && workTasks.includes(member.task.kind)) this.resetToIdle(member);
          }
        }
        b.workerHouseholdId = null;
        break;
      }
      case 'debugPaintTerrain': {
        if (!this.world.inBounds(command.x, command.y)) return;
        const i = this.world.idx(command.x, command.y);
        this.world.terrain[i] = command.terrain;
        if (command.terrain !== Terrain.Forest) this.world.trees[i] = 0;
        this.world.markChanged(i);
        // Terrain edits can join or split regions, so relabel.
        this.world.computeTerrainComponents();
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

  takeFromStorage(good: Good, qty: number): boolean {
    let available = 0;
    for (const b of this.storagesAccepting(good)) {
      available += stockGet(b.stock, good) - stockGet(b.reservedStock, good);
    }
    if (available < qty) return false;
    let remaining = qty;
    for (const b of this.storagesAccepting(good)) {
      const take = Math.min(remaining, stockGet(b.stock, good) - stockGet(b.reservedStock, good));
      if (take > 0) {
        stockAdd(b.stock, good, -take);
        remaining -= take;
      }
      if (remaining === 0) break;
    }
    return true;
  }

  createBuilding(type: BuildingType, x: number, y: number, prebuilt: boolean): Building {
    const def = BUILDING_DATA[type];
    const b: Building = {
      id: this.nextBuildingId++,
      type,
      faction: 0,
      x,
      y,
      w: def.w,
      h: def.h,
      built: prebuilt,
      delivered: {},
      inbound: {},
      buildTicksLeft: prebuilt ? 0 : def.buildSeconds * TICKS_PER_SECOND,
      builderId: null,
      stock: {},
      reservedOut: 0,
      reservedStock: {},
      inputStock: {},
      inputInbound: {},
      workerHouseholdId: null,
      plotId: null,
      cycleCount: 0,
      serviceDebt: 0,
      locked: false,
    };
    this.buildings.set(b.id, b);
    for (let ty = y; ty < y + def.h; ty++) {
      for (let tx = x; tx < x + def.w; tx++) {
        const i = this.world.idx(tx, ty);
        this.world.occupancy[i] = b.id + 1;
        this.world.markChanged(i);
      }
    }
    return b;
  }

  private createPlot(x: number, y: number, w: number, h: number): void {
    // The house sits in the road-nearest corner of the plot; the rest
    // is yard (backyard extensions arrive in M2/M3).
    const house = this.createBuilding(BuildingType.House, x, y, false);
    const plot: Plot = {
      id: this.nextPlotId++,
      x,
      y,
      w,
      h,
      level: 1,
      houseId: house.id,
      householdId: null,
      extension: null,
      extensionTicks: 0,
      upgradeTicksLeft: 0,
    };
    house.plotId = plot.id;
    this.plots.set(plot.id, plot);
    // Yard tiles are reserved (not buildable) but stay walkable: only
    // the house footprint occupies.
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        this.world.plotReserved[this.world.idx(tx, ty)] = plot.id + 1;
        this.world.markChanged(this.world.idx(tx, ty));
      }
    }
    for (const hh of this.households.values()) {
      if (hh.plotId === null && !this.householdClaimsPlot(hh.id)) {
        plot.householdId = hh.id;
        break;
      }
    }
  }

  householdClaimsPlot(householdId: number): boolean {
    for (const p of this.plots.values()) {
      if (p.householdId === householdId) return true;
    }
    return false;
  }

  finishConstruction(b: Building): void {
    b.built = true;
    b.builderId = null;
    if (b.type === BuildingType.HitchingPost) {
      const spot = this.findWalkableNear(b.x + 1, b.y + b.h);
      const ox: Ox = {
        id: this.nextOxId++,
        postId: b.id,
        x: spot.x,
        y: spot.y,
        px: spot.x,
        py: spot.y,
        state: 'stabled',
        fieldId: null,
        path: null,
        pathIdx: 0,
      };
      this.oxen.set(ox.id, ox);
    }
    if (b.type === BuildingType.House && b.plotId !== null) {
      const plot = this.plots.get(b.plotId);
      if (plot) {
        if (plot.householdId === null) {
          for (const hh of this.households.values()) {
            if (hh.plotId === null && !this.householdClaimsPlot(hh.id)) {
              plot.householdId = hh.id;
              break;
            }
          }
        }
        if (plot.householdId !== null) {
          const hh = this.households.get(plot.householdId);
          if (hh) hh.plotId = plot.id;
        }
      }
    }
  }

  removeBuilding(b: Building): void {
    if (BUILDING_DATA[b.type].isGate) {
      for (let ty = b.y; ty < b.y + b.h; ty++) {
        for (let tx = b.x; tx < b.x + b.w; tx++) {
          this.world.gateState[this.world.idx(tx, ty)] = GateState.NotGate;
        }
      }
    }
    if (b.type === BuildingType.HitchingPost) {
      for (const ox of [...this.oxen.values()]) {
        if (ox.postId === b.id) {
          if (ox.fieldId !== null) {
            const field = this.fields.get(ox.fieldId);
            if (field && field.oxId === ox.id) field.oxId = null;
          }
          this.oxen.delete(ox.id);
        }
      }
    }
    for (let ty = b.y; ty < b.y + b.h; ty++) {
      for (let tx = b.x; tx < b.x + b.w; tx++) {
        const i = this.world.idx(tx, ty);
        if (this.world.occupancy[i] === b.id + 1) {
          this.world.occupancy[i] = 0;
          this.world.markChanged(i);
        }
      }
    }
    if (b.workerHouseholdId !== null) {
      const h = this.households.get(b.workerHouseholdId);
      if (h) h.workplaceId = null;
    }
    if (b.plotId !== null) {
      const plot = this.plots.get(b.plotId);
      if (plot) {
        if (plot.householdId !== null) {
          const hh = this.households.get(plot.householdId);
          if (hh && hh.plotId === plot.id) hh.plotId = null;
        }
        for (let ty = plot.y; ty < plot.y + plot.h; ty++) {
          for (let tx = plot.x; tx < plot.x + plot.w; tx++) {
            const i = this.world.idx(tx, ty);
            if (this.world.plotReserved[i] === plot.id + 1) {
              this.world.plotReserved[i] = 0;
              this.world.markChanged(i);
            }
          }
        }
        this.plots.delete(plot.id);
      }
    }
    // Anyone working this building resets next people update.
    this.buildings.delete(b.id);
  }

  /**
   * Moat tiles awaiting a digger. Scanned lazily and cached, since the
   * job system asks every scan but designations change rarely.
   */
  designatedMoatTiles(): number[] {
    if (this.moatCacheTick === this.tick) return this.moatCache;
    this.moatCacheTick = this.tick;
    this.moatCache = [];
    for (let i = 0; i < this.world.moat.length; i++) {
      if (this.world.moat[i] === MoatState.Designated) this.moatCache.push(i);
    }
    return this.moatCache;
  }

  recordProduction(good: Good, qty: number): void {
    stockAdd(this.producedTotals, good, qty);
  }

  resetToIdle(person: Person): void {
    person.task = { kind: 'idle', wanderTicks: 20 + this.rng.int(100) };
    person.path = null;
    person.pathIdx = 0;
  }

  /** Idle anchor: home plot, else the first storage building, else start. */
  anchorFor(person: Person): { x: number; y: number } {
    const household = this.households.get(person.householdId);
    if (household && household.plotId !== null) {
      const plot = this.plots.get(household.plotId);
      if (plot) return { x: plot.x + (plot.w >> 1), y: plot.y + plot.h };
    }
    for (const b of this.buildings.values()) {
      if (b.built && BUILDING_DATA[b.type].kind === 'storage') return { x: b.x + b.w, y: b.y + b.h };
    }
    return { x: this.startX, y: this.startY };
  }

  /** Called by the growth system when approval attracts a new family. */
  tryWelcomeArrival(): void {
    let openPlot: Plot | null = null;
    for (const p of this.plots.values()) {
      if (p.householdId === null) {
        openPlot = p;
        break;
      }
    }
    if (!openPlot) return;
    // Newcomers appear at the map edge nearest the start and settle in.
    const edgeX = this.startX < this.world.width / 2 ? 1 : this.world.width - 2;
    const spawn = this.findWalkableNear(edgeX, 1);
    const size = this.rng.range(HOUSEHOLD_MIN_SIZE, HOUSEHOLD_MAX_SIZE);
    const household = this.spawnHousehold(size, spawn.x, spawn.y);
    openPlot.householdId = household.id;
    const house = this.buildings.get(openPlot.houseId);
    if (house && house.built) household.plotId = openPlot.id;
  }

  /** Called by the growth system when low approval drives a family out. */
  emigrateHousehold(): void {
    let leaver: Household | null = null;
    let bestScore = -1;
    for (const h of this.households.values()) {
      // Homeless and workless families give up first.
      const score = (h.plotId === null ? 2 : 0) + (h.workplaceId === null ? 1 : 0);
      if (score > bestScore) {
        bestScore = score;
        leaver = h;
      }
    }
    if (!leaver) return;
    for (const memberId of leaver.memberIds) this.people.delete(memberId);
    if (leaver.workplaceId !== null) {
      const b = this.buildings.get(leaver.workplaceId);
      if (b && b.workerHouseholdId === leaver.id) b.workerHouseholdId = null;
    }
    if (leaver.plotId !== null) {
      const plot = this.plots.get(leaver.plotId);
      if (plot && plot.householdId === leaver.id) plot.householdId = null;
    }
    for (const plot of this.plots.values()) {
      if (plot.householdId === leaver.id) plot.householdId = null;
    }
    this.households.delete(leaver.id);
  }

  advanceSettlementLevel(l2: number, l3: number): void {
    while (this.settlementLevelIdx + 1 < SETTLEMENT_LEVELS.length) {
      const next = SETTLEMENT_LEVELS[this.settlementLevelIdx + 1];
      if (l2 >= next.level2Plots && l3 >= next.level3Plots) {
        this.settlementLevelIdx++;
        this.devPoints += next.points;
      } else {
        break;
      }
    }
  }

  /** Upgrade eligibility for the plot panel; reasons are UI strings. */
  canUpgradePlot(plotId: number): { ok: boolean; reasons: string[] } {
    const reasons: string[] = [];
    const plot = this.plots.get(plotId);
    if (!plot) return { ok: false, reasons: ['No such plot'] };
    if (plot.level >= 3) return { ok: false, reasons: ['Already a fine townhouse'] };
    if (plot.upgradeTicksLeft > 0) return { ok: false, reasons: ['Upgrade under way'] };
    const house = this.buildings.get(plot.houseId);
    if (!house || !house.built) return { ok: false, reasons: ['Home not yet built'] };
    if (plot.householdId === null) return { ok: false, reasons: ['No family in residence'] };
    const household = this.households.get(plot.householdId);
    if (!household || household.plotId !== plot.id) return { ok: false, reasons: ['No family in residence'] };
    const def = PLOT_UPGRADES[plot.level + 1];
    if (!def) return { ok: false, reasons: ['No further level'] };
    if (household.variety < def.varietyNeeded) reasons.push(`Wants ${def.varietyNeeded} food types (has ${household.variety})`);
    if (def.needsMarket && !household.hasMarket) reasons.push('Wants market coverage');
    if (def.needsFuel && household.fuel === 0) reasons.push('Wants fuel at home');
    if (def.needsClothes && !household.hasClothes) reasons.push('Wants clothes at market');
    if (def.needsAle && !household.hasAle) reasons.push('Wants a stocked tavern');
    if (def.needsFaith && household.faithLevel === 0) reasons.push('Wants a chapel or church');
    if (def.needsCobbledRoad && !this.plotTouchesCobbles(plot)) reasons.push('Wants a cobbled street');
    for (const good of GOOD_LIST) {
      const need = stockGet(def.cost, good);
      if (need === 0) continue;
      let available = 0;
      for (const b of this.storagesAccepting(good)) {
        available += stockGet(b.stock, good) - stockGet(b.reservedStock, good);
      }
      if (available < need) reasons.push(`Needs ${need} ${GOODS[good].name.toLowerCase()}`);
    }
    return { ok: reasons.length === 0, reasons };
  }

  private plotTouchesCobbles(plot: Plot): boolean {
    for (let ty = plot.y - 1; ty <= plot.y + plot.h; ty++) {
      for (let tx = plot.x - 1; tx <= plot.x + plot.w; tx++) {
        const onEdge = tx === plot.x - 1 || tx === plot.x + plot.w || ty === plot.y - 1 || ty === plot.y + plot.h;
        if (!onEdge || !this.world.inBounds(tx, ty)) continue;
        if (this.world.roads[this.world.idx(tx, ty)] === RoadKind.Cobbled) return true;
      }
    }
    return false;
  }

  /** Total edible stock and how many days it lasts at current mouths. */
  granaryStats(): { totalFood: number; daysRemaining: number } {
    let totalFood = 0;
    for (const b of this.buildings.values()) {
      if (!b.built || b.type !== BuildingType.Granary) continue;
      for (const good of FOOD_GOODS) totalFood += stockGet(b.stock, good);
    }
    const perDay = this.people.size * FOOD_PER_PERSON_PER_DAY;
    return { totalFood, daysRemaining: perDay > 0 ? totalFood / perDay : Infinity };
  }

  // ------------------------------------------------------------------
  // Hashing

  stateHash(): number {
    const h = new StateHasher();
    h.u32(this.tick);
    h.u32(this.rng.state);
    h.u32(this.nextPersonId).u32(this.nextHouseholdId).u32(this.nextBuildingId).u32(this.nextPlotId);
    h.u32(this.nextFieldId).u32(this.nextOxId);
    h.u32(Math.max(0, this.arrivalTicksLeft)).u32(Math.max(0, this.emigrationTicksLeft));
    h.u8(this.harvestCrunch ? 1 : 0);
    h.u8(this.rations);
    h.f32(this.grief).f32(this.settlementApproval);
    h.u8(this.devPoints).u8(this.settlementLevelIdx);
    for (const id of this.devUnlocked) for (let i = 0; i < id.length; i++) h.u8(id.charCodeAt(i));
    hashStock(h, this.producedTotals);
    h.u32(this.treasury).u32(this.purse).f32(this.treasuryDebt).f32(this.purseDebt);
    h.u8(this.taxLevel).u8(this.titheLevel).f32(this.fear);
    for (const good of GOOD_LIST) {
      const rule = this.tradeRules[good];
      if (!rule) {
        h.u8(0);
        continue;
      }
      h.u8(rule.established ? 1 : 0).u8(rule.mode === 'off' ? 0 : rule.mode === 'import' ? 1 : 2);
      h.u32(rule.min).u32(rule.max);
      h.f32(this.tradeVolume[good] ?? 0);
    }
    for (const c of this.caravans.values()) {
      h.u32(c.id).f32(c.x).f32(c.y).u8(c.good).u32(c.qty).f32(c.value);
      h.u8(['loading', 'outbound', 'away', 'returning', 'unloading'].indexOf(c.state));
      h.u8(c.mode === 'export' ? 1 : 0).u8(c.robbed ? 1 : 0).u32(Math.max(0, c.awayTicks));
    }
    for (const b of this.bandits.values()) {
      h.u32(b.id).f32(b.x).f32(b.y).u8(['toTarget', 'stealing', 'fleeing', 'roaming'].indexOf(b.state));
      h.u8(b.carrying).u32(b.targetBuildingId ?? 0).u32(b.targetCaravanId ?? 0);
    }
    for (const camp of this.banditCamps.values()) {
      h.u32(camp.id).u32(camp.x).u32(camp.y).u32(Math.max(0, camp.raidTicks)).u8(camp.alive ? 1 : 0);
    }
    h.u32(this.nextUnitId).u32(this.nextProjectileId).f32(this.wageDebt).u32(this.unitsLost);
    for (const u of this.units.values()) {
      h.u32(u.id).u8(u.type).u8(u.faction).f32(u.x).f32(u.y).f32(u.hp).f32(u.courage);
      h.u8(['aggressive', 'defensive', 'standGround'].indexOf(u.stance));
      h.u8(orderKindId(u.order)).u32(u.cooldown).u8(u.militia ? 1 : 0).u8(u.group).u8(u.onWall ? 1 : 0);
    }
    for (const p of this.projectiles.values()) {
      h.u32(p.id).f32(p.x).f32(p.y).f32(p.tx).f32(p.ty).f32(p.damage).u32(p.targetId);
    }
    for (const t of this.recruitQueue) h.u8(t.unitType).u32(t.ticksLeft).u32(t.buildingId);
    for (const [id, damage] of this.buildingDamage) h.u32(id).f32(damage);
    h.u32(this.nextEngineId).u32(this.nextLadderId).u32(this.nextTunnelId);
    for (const e of this.siegeEngines.values()) {
      h.u32(e.id).u8(e.type).u8(e.faction).f32(e.x).f32(e.y).f32(e.hp).u8(e.crewIds.length);
      h.u8(e.order.kind === 'idle' ? 0 : e.order.kind === 'move' ? 1 : e.order.kind === 'attackBuilding' ? 2 : e.order.kind === 'attackWall' ? 3 : 4);
      h.u32(e.cooldown).u8(e.planted ? 1 : 0).u8(e.carcassLoaded ? 1 : 0);
    }
    for (const l of this.ladders.values()) h.u32(l.id).u32(l.footIdx).u32(l.topIdx).f32(l.hp);
    for (const t of this.tunnels.values()) h.u32(t.id).u32(t.targetIdx).u32(Math.max(0, t.ticksLeft)).u32(t.diggerId);
    for (const f of this.fires.values()) h.u32(f.buildingId).u32(Math.max(0, f.ticksLeft)).u32(Math.max(0, f.fightTicks));
    for (const f of this.pitchFires.values()) h.u32(f.tileIdx).u32(Math.max(0, f.ticksLeft));
    for (const [idx, damage] of this.wallDamage) h.u32(idx).f32(damage);
    for (const t of this.engineQueue) h.u8(t.type).u32(t.ticksLeft).u32(t.buildingId);
    h.u8(this.playerAlive ? 1 : 0).u32((this.winner ?? 0) + 1);
    for (const lord of this.lords.values()) {
      h.u8(lord.faction).u8(lord.alive ? 1 : 0).u32(lord.hx).u32(lord.hy);
      h.f32(lord.gold).f32(lord.timber).f32(lord.stone).f32(lord.food);
      h.u8(['develop', 'fortify', 'raid', 'siege', 'defend', 'rebuild'].indexOf(lord.phase));
      h.u8(lord.buildStep).u32(Math.max(0, lord.ticksToAttack)).u8(lord.attacking ? 1 : 0);
    }
    this.world.hashInto(h);
    for (const p of this.people.values()) {
      h.u32(p.id).u32(p.householdId).f32(p.x).f32(p.y);
      h.u8(taskKindId(p.task)).u8(taskStageId(p.task));
      h.u8(p.carrying === null ? 255 : p.carrying).u8(p.carryQty);
    }
    for (const hh of this.households.values()) {
      h.u32(hh.id).u32(hh.plotId ?? 0).u32(hh.workplaceId ?? 0).u8(hh.memberIds.length);
      h.f32(hh.foodDebt).f32(hh.fuel).f32(hh.fuelDebt).f32(hh.coldDays).f32(hh.clothesWear).f32(hh.shoesWear);
      h.u8(hh.variety).u8(hh.faithLevel).f32(hh.approval);
      h.u8((hh.hasMarket ? 1 : 0) | (hh.hasWater ? 2 : 0) | (hh.hasAle ? 4 : 0) | (hh.hasClothes ? 8 : 0) | (hh.hasShoes ? 16 : 0));
    }
    for (const b of this.buildings.values()) {
      h.u32(b.id).u8(b.type).u32(b.x).u32(b.y).u8(b.built ? 1 : 0);
      h.u32(b.buildTicksLeft).u32(b.builderId ?? 0).u32(b.workerHouseholdId ?? 0).u8(b.reservedOut);
      hashStock(h, b.stock);
      hashStock(h, b.delivered);
      hashStock(h, b.inbound);
      hashStock(h, b.reservedStock);
      hashStock(h, b.inputStock);
      hashStock(h, b.inputInbound);
      h.u32(b.cycleCount).f32(b.serviceDebt).u8(b.locked ? 1 : 0);
    }
    for (const p of this.plots.values()) {
      h.u32(p.id).u32(p.x).u32(p.y).u8(p.w).u8(p.h).u8(p.level).u32(p.houseId).u32(p.householdId ?? 0);
      h.u8(p.extension === null ? 0 : ['garden', 'coop', 'goatShed', 'orchard'].indexOf(p.extension) + 1);
      h.u32(p.extensionTicks).u32(p.upgradeTicksLeft);
    }
    for (const f of this.fields.values()) {
      h.u32(f.id).u32(f.x).u32(f.y).u8(f.w).u8(f.h).u8(f.slotIndex);
      h.u8(['fallow', 'ploughing', 'sowing', 'growing', 'ripe', 'stubble'].indexOf(f.phase));
      for (const slot of f.rotation) h.u8(slot === 'fallow' ? 255 : slot);
      h.f32(f.workDone).u8(f.reservedOut).u32(f.oxId ?? 0);
      hashStock(h, f.stock);
    }
    for (const ox of this.oxen.values()) {
      h.u32(ox.id).u32(ox.postId).f32(ox.x).f32(ox.y);
      h.u8(['stabled', 'toField', 'working', 'returning'].indexOf(ox.state));
      h.u32(ox.fieldId ?? 0);
    }
    return h.value;
  }
}

function hashStock(h: StateHasher, t: StockTable): void {
  for (const g of GOOD_LIST) h.u32(stockGet(t, g));
}

function orderKindId(order: Unit['order']): number {
  switch (order.kind) {
    case 'idle':
      return 0;
    case 'move':
      return 1;
    case 'attack':
      return 2;
    case 'attackBuilding':
      return 3;
    case 'attackEngine':
      return 6;
    case 'patrol':
      return 4;
    case 'rout':
      return 5;
  }
}

function taskKindId(task: Person['task']): number {
  switch (task.kind) {
    case 'idle':
      return 0;
    case 'wander':
      return 1;
    case 'haul':
      return 2;
    case 'build':
      return 3;
    case 'lumber':
      return 4;
    case 'extract':
      return 5;
    case 'gather':
      return 6;
    case 'process':
      return 7;
    case 'farm':
      return 8;
    case 'dig':
      return 9;
  }
}

function taskStageId(task: Person['task']): number {
  switch (task.kind) {
    case 'haul':
      return task.stage === 'toPickup' ? 0 : 1;
    case 'build':
      return task.stage === 'toSite' ? 0 : 1;
    case 'lumber':
      return task.stage === 'toTree' ? 0 : task.stage === 'chopping' ? 1 : 2;
    case 'extract':
    case 'process':
      return task.stage === 'toBuilding' ? 0 : 1;
    case 'gather':
      return task.stage === 'toSpot' ? 0 : task.stage === 'gathering' ? 1 : 2;
    case 'farm':
      return task.stage === 'toField' ? 0 : 1;
    case 'dig':
      return task.stage === 'toTile' ? 0 : 1;
    default:
      return 0;
  }
}

export type { SiteRequirement };
