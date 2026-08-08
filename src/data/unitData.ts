import { Good } from './goodsData';

export enum UnitType {
  Archer = 0,
  Crossbowman = 1,
  Spearman = 2,
  Pikeman = 3,
  Maceman = 4,
  Swordsman = 5,
  Knight = 6,
  RetinueGuard = 7,
  Slave = 8,
  Slinger = 9,
  HorseArcher = 10,
  Assassin = 11,
  DesertSwordsman = 12,
  FireThrower = 13,
  Engineer = 14,
  Ladderman = 15,
  Tunneller = 16,
  Lord = 17,
}

export type DamageType = 'pierce' | 'slash' | 'blunt' | 'fire' | 'siege';
export type ArmourType = 'none' | 'leather' | 'metal';

/** Damage multiplier table (section 12 of the design bible). */
export const DAMAGE_MULTIPLIERS: Record<DamageType, Record<ArmourType, number>> = {
  pierce: { none: 1.0, leather: 0.7, metal: 0.5 },
  slash: { none: 1.0, leather: 0.85, metal: 0.5 },
  blunt: { none: 1.0, leather: 0.95, metal: 0.78 },
  fire: { none: 1.0, leather: 1.0, metal: 1.0 },
  siege: { none: 1.0, leather: 1.0, metal: 1.0 },
};

/** Anti-cavalry multipliers. */
export const SPEAR_VS_MOUNTED = 1.37;
export const PIKE_VS_MOUNTED = 1.22;
/** Siege weapons wreck structures and struggle against people. */
export const SIEGE_VS_STRUCTURE = 10;
export const SIEGE_ACCURACY_VS_UNIT = 0.35;
/** Crenellation cover halves incoming ranged damage. */
export const CRENELLATION_COVER = 0.5;

export type RecruitSource = 'barracks' | 'mercenary' | 'retinue' | 'siegeworks' | 'unique';

export interface UnitDef {
  name: string;
  /** Gold cost: purse for regulars and mercenaries. */
  cost: number;
  /** Equipment drawn from the armoury when recruiting regulars. */
  equipment: Good[];
  /** Tiles per second. */
  speed: number;
  hp: number;
  armour: ArmourType;
  damage: number;
  damageType: DamageType;
  /** 0 for melee; tiles for ranged. */
  range: number;
  /** Seconds between attacks. */
  attackInterval: number;
  mounted: boolean;
  /** Ongoing wage in purse gold per minute (mercenaries). */
  wagePerMinute: number;
  source: RecruitSource;
  /** Base courage; morale drains from here. */
  courage: number;
  /** Special behaviours flagged for the combat and siege systems. */
  canClimbWalls?: boolean;
  ignitesBuildings?: boolean;
  crewsEngines?: boolean;
  placesLadder?: boolean;
  tunnels?: boolean;
  /** Stealthy until this close (assassins). */
  stealthRange?: number;
  /** Charge damage bonus when closing from a distance (knights). */
  chargeBonus?: number;
  /** Fires while moving (horse archers). */
  firesMoving?: boolean;
  colour: number;
}

export const UNITS: Record<UnitType, UnitDef> = {
  [UnitType.Archer]: {
    name: 'Archer',
    cost: 30,
    equipment: [Good.Bow],
    speed: 2.4,
    hp: 45,
    armour: 'none',
    damage: 9,
    damageType: 'pierce',
    range: 14,
    attackInterval: 1.6,
    mounted: false,
    wagePerMinute: 0,
    source: 'barracks',
    courage: 55,
    colour: 0x6f8f4f,
  },
  [UnitType.Crossbowman]: {
    name: 'Crossbowman',
    cost: 50,
    equipment: [Good.Crossbow, Good.LeatherArmour],
    speed: 1.6,
    hp: 60,
    armour: 'leather',
    damage: 41,
    damageType: 'pierce',
    range: 12,
    attackInterval: 3.0,
    mounted: false,
    wagePerMinute: 0,
    source: 'barracks',
    courage: 60,
    colour: 0x4f6f8f,
  },
  [UnitType.Spearman]: {
    name: 'Spearman',
    cost: 22,
    equipment: [Good.Spear],
    speed: 2.0,
    hp: 50,
    armour: 'none',
    damage: 9,
    damageType: 'pierce',
    range: 0,
    attackInterval: 1.4,
    mounted: false,
    wagePerMinute: 0,
    source: 'barracks',
    courage: 50,
    colour: 0x8f7f4f,
  },
  [UnitType.Pikeman]: {
    name: 'Pikeman',
    cost: 45,
    equipment: [Good.Pike, Good.MetalArmour],
    speed: 1.5,
    hp: 110,
    armour: 'metal',
    damage: 14,
    damageType: 'pierce',
    range: 0,
    attackInterval: 1.8,
    mounted: false,
    wagePerMinute: 0,
    source: 'barracks',
    courage: 70,
    colour: 0x8f8f9f,
  },
  [UnitType.Maceman]: {
    name: 'Maceman',
    cost: 55,
    equipment: [Good.Mace, Good.LeatherArmour],
    speed: 2.9,
    hp: 104,
    armour: 'leather',
    damage: 24,
    damageType: 'blunt',
    range: 0,
    attackInterval: 1.5,
    mounted: false,
    wagePerMinute: 0,
    source: 'barracks',
    courage: 65,
    colour: 0x9f5f3f,
  },
  [UnitType.Swordsman]: {
    name: 'Swordsman',
    cost: 65,
    equipment: [Good.Sword, Good.MetalArmour],
    speed: 1.18,
    hp: 140,
    armour: 'metal',
    damage: 27,
    damageType: 'slash',
    range: 0,
    attackInterval: 1.7,
    mounted: false,
    wagePerMinute: 0,
    source: 'barracks',
    courage: 75,
    colour: 0xa8a8b8,
  },
  [UnitType.Knight]: {
    name: 'Knight',
    cost: 85,
    equipment: [Good.Sword, Good.MetalArmour, Good.Horse],
    speed: 3.0,
    hp: 178,
    armour: 'metal',
    damage: 26,
    damageType: 'slash',
    range: 0,
    attackInterval: 1.6,
    mounted: true,
    wagePerMinute: 0,
    source: 'barracks',
    courage: 80,
    chargeBonus: 13,
    colour: 0xc8c0a0,
  },
  [UnitType.RetinueGuard]: {
    name: 'Retinue guard',
    cost: 120,
    equipment: [],
    speed: 2.0,
    hp: 180,
    armour: 'metal',
    damage: 30,
    damageType: 'slash',
    range: 0,
    attackInterval: 1.5,
    mounted: false,
    wagePerMinute: 0,
    source: 'retinue',
    courage: 999,
    colour: 0xd8c070,
  },
  [UnitType.Slave]: {
    name: 'Slave',
    cost: 8,
    equipment: [],
    speed: 2.4,
    hp: 30,
    armour: 'none',
    damage: 4,
    damageType: 'slash',
    range: 0,
    attackInterval: 1.6,
    mounted: false,
    wagePerMinute: 0.5,
    source: 'mercenary',
    courage: 30,
    ignitesBuildings: true,
    colour: 0x7a6a5a,
  },
  [UnitType.Slinger]: {
    name: 'Slinger',
    cost: 15,
    equipment: [],
    speed: 2.4,
    hp: 35,
    armour: 'none',
    damage: 6,
    damageType: 'blunt',
    range: 6,
    attackInterval: 1.5,
    mounted: false,
    wagePerMinute: 0.8,
    source: 'mercenary',
    courage: 35,
    colour: 0x8a7a4a,
  },
  [UnitType.HorseArcher]: {
    name: 'Horse archer',
    cost: 75,
    equipment: [],
    speed: 4.0,
    hp: 70,
    armour: 'none',
    damage: 8,
    damageType: 'pierce',
    range: 10,
    attackInterval: 1.8,
    mounted: true,
    wagePerMinute: 2,
    source: 'mercenary',
    courage: 55,
    firesMoving: true,
    colour: 0xb08040,
  },
  [UnitType.Assassin]: {
    name: 'Assassin',
    cost: 60,
    equipment: [],
    speed: 2.4,
    hp: 70,
    armour: 'leather',
    damage: 18,
    damageType: 'slash',
    range: 0,
    attackInterval: 1.3,
    mounted: false,
    wagePerMinute: 2,
    source: 'mercenary',
    courage: 60,
    canClimbWalls: true,
    stealthRange: 4,
    colour: 0x4a4048,
  },
  [UnitType.DesertSwordsman]: {
    name: 'Desert swordsman',
    cost: 80,
    equipment: [],
    speed: 2.0,
    hp: 110,
    armour: 'metal',
    damage: 24,
    damageType: 'slash',
    range: 0,
    attackInterval: 1.7,
    mounted: false,
    wagePerMinute: 2,
    source: 'mercenary',
    courage: 70,
    colour: 0xc0a870,
  },
  [UnitType.FireThrower]: {
    name: 'Fire thrower',
    cost: 100,
    equipment: [],
    speed: 2.0,
    hp: 55,
    armour: 'none',
    damage: 16,
    damageType: 'fire',
    range: 5,
    attackInterval: 2.2,
    mounted: false,
    wagePerMinute: 2,
    source: 'mercenary',
    courage: 50,
    ignitesBuildings: true,
    colour: 0xd06828,
  },
  [UnitType.Engineer]: {
    name: 'Engineer',
    cost: 30,
    equipment: [],
    speed: 2.0,
    hp: 90,
    armour: 'leather',
    damage: 0,
    damageType: 'blunt',
    range: 0,
    attackInterval: 2,
    mounted: false,
    wagePerMinute: 0,
    source: 'siegeworks',
    courage: 40,
    crewsEngines: true,
    colour: 0x907050,
  },
  [UnitType.Ladderman]: {
    name: 'Ladderman',
    cost: 15,
    equipment: [],
    speed: 2.4,
    hp: 25,
    armour: 'none',
    damage: 0,
    damageType: 'blunt',
    range: 0,
    attackInterval: 2,
    mounted: false,
    wagePerMinute: 0,
    source: 'siegeworks',
    courage: 35,
    placesLadder: true,
    colour: 0x8a7a60,
  },
  [UnitType.Tunneller]: {
    name: 'Tunneller',
    cost: 30,
    equipment: [],
    speed: 2.0,
    hp: 40,
    armour: 'none',
    damage: 0,
    damageType: 'siege',
    range: 0,
    attackInterval: 2,
    mounted: false,
    wagePerMinute: 0,
    source: 'siegeworks',
    courage: 40,
    tunnels: true,
    colour: 0x6a5a48,
  },
  [UnitType.Lord]: {
    name: 'Lord',
    cost: 0,
    equipment: [],
    speed: 2.0,
    hp: 500,
    armour: 'metal',
    damage: 40,
    damageType: 'slash',
    range: 0,
    attackInterval: 1.4,
    mounted: false,
    wagePerMinute: 0,
    source: 'unique',
    courage: 999,
    colour: 0xe8d070,
  },
};

export const UNIT_LIST: UnitType[] = Object.keys(UNITS).map((k) => Number(k) as UnitType);

/** Units the barracks can train, given equipment. */
export const BARRACKS_UNITS: UnitType[] = UNIT_LIST.filter((u) => UNITS[u].source === 'barracks');
export const MERCENARY_UNITS: UnitType[] = UNIT_LIST.filter((u) => UNITS[u].source === 'mercenary');
export const SIEGEWORKS_UNITS: UnitType[] = UNIT_LIST.filter((u) => UNITS[u].source === 'siegeworks');

/** Militia fight at reduced damage and break early. */
export const MILITIA_DAMAGE_MULT = 0.9;
export const MILITIA_COURAGE_MULT = 0.6;

/** Retinue size cap. */
export const RETINUE_MAX = 12;

/** Morale (provisional). */
export const MORALE = {
  /** Courage lost per point of damage taken. */
  perDamage: 0.12,
  /** Courage lost when a squadmate within this radius falls. */
  allyDeathRadius: 8,
  allyDeathLoss: 6,
  /** Courage regained per second when not under attack. */
  recoverPerSecond: 2,
  /** The lord's banner steadies friends within this radius. */
  bannerRadius: 12,
  bannerBonus: 25,
  /** Standing on your own walls steadies defenders. */
  wallBonus: 15,
  /** Routing units flee at this speed multiplier. */
  routSpeedMult: 1.3,
  /** Seconds before a routed unit may rally. */
  rallySeconds: 12,
  /** Courage restored on rallying. */
  rallyCourage: 30,
} as const;

/** Recruitment. */
export const RECRUIT_SECONDS = 8;
export const DRILL_YARDS_MULT = 0.6;
export const MUSTER_RADIUS = 40;

/** Combat resolution. */
export const PROJECTILE_SPEED = 14;
export const AGGRO_RADIUS = 9;
export const ATTACK_REACH = 1.5;
/**
 * Every blow varies by this fraction either way. Keeps identical
 * armies from resolving in lockstep and gives the balance harness
 * genuine run-to-run variance to measure.
 */
export const DAMAGE_VARIANCE = 0.2;
