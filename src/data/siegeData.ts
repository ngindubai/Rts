/** Siege engines built at the siege workshop and crewed by engineers. */
export enum EngineType {
  BatteringRam = 0,
  Catapult = 1,
  Trebuchet = 2,
  SiegeTower = 3,
  Mantlet = 4,
}

export interface EngineDef {
  name: string;
  description: string;
  /** Purse gold plus planks, paid at the order. */
  goldCost: number;
  plankCost: number;
  /** Engineers needed to crew it. */
  crew: number;
  buildSeconds: number;
  /** Tiles per second while crewed; 0 means it cannot be moved once set. */
  speed: number;
  hp: number;
  /** Structure damage per shot; 0 for engines that carry no attack. */
  damage: number;
  /** Range in tiles; 0 means it must touch its target. */
  range: number;
  attackInterval: number;
  /** Ranged engines lob over walls; rams must reach the gate itself. */
  arcs: boolean;
  /** Only fires from a standstill, and cannot move once placed. */
  immobile: boolean;
  /** Arrow protection given to troops sheltering behind it. */
  cover: number;
  /** Carries troops up onto a wall when it reaches one. */
  deliversTroops: boolean;
  /** Can fling a rotting carcass to sicken a besieged town. */
  canFlingCarcass: boolean;
  colour: number;
}

export const ENGINES: Record<EngineType, EngineDef> = {
  [EngineType.BatteringRam]: {
    name: 'Battering ram',
    description: 'Splinters gates and buildings. Tough against arrows, useless against a wall face.',
    goldCost: 40,
    plankCost: 6,
    crew: 2,
    buildSeconds: 20,
    speed: 1.0,
    hp: 900,
    damage: 40,
    range: 0,
    attackInterval: 3.0,
    arcs: false,
    immobile: false,
    cover: 0.6,
    deliversTroops: false,
    canFlingCarcass: false,
    colour: 0x7a5f3f,
  },
  [EngineType.Catapult]: {
    name: 'Catapult',
    description: 'Mobile stone-thrower. Cracks walls, and can fling a carcass to sicken a town.',
    goldCost: 70,
    plankCost: 10,
    crew: 2,
    buildSeconds: 30,
    speed: 0.8,
    hp: 500,
    damage: 55,
    range: 14,
    attackInterval: 6.0,
    arcs: true,
    immobile: false,
    cover: 0.4,
    deliversTroops: false,
    canFlingCarcass: true,
    colour: 0x8a6f48,
  },
  [EngineType.Trebuchet]: {
    name: 'Trebuchet',
    description: 'The wall deleter. Longest reach of anything, but immobile once set.',
    goldCost: 120,
    plankCost: 16,
    crew: 2,
    buildSeconds: 45,
    speed: 0,
    hp: 600,
    damage: 130,
    range: 22,
    attackInterval: 9.0,
    arcs: true,
    immobile: true,
    cover: 0.4,
    deliversTroops: false,
    canFlingCarcass: true,
    colour: 0x6f5a3a,
  },
  [EngineType.SiegeTower]: {
    name: 'Siege tower',
    description: 'Rolls to a wall and puts your men on top of it.',
    goldCost: 90,
    plankCost: 14,
    crew: 2,
    buildSeconds: 40,
    speed: 0.7,
    hp: 1100,
    damage: 0,
    range: 0,
    attackInterval: 1,
    arcs: false,
    immobile: false,
    cover: 0.7,
    deliversTroops: true,
    canFlingCarcass: false,
    colour: 0x8a7452,
  },
  [EngineType.Mantlet]: {
    name: 'Portable mantlet',
    description: 'A wheeled shield. Advancing crossbows shelter behind it.',
    goldCost: 15,
    plankCost: 3,
    crew: 1,
    buildSeconds: 10,
    speed: 1.2,
    hp: 350,
    damage: 0,
    range: 0,
    attackInterval: 1,
    arcs: false,
    immobile: false,
    cover: 0.75,
    deliversTroops: false,
    canFlingCarcass: false,
    colour: 0x6a5a48,
  },
};

export const ENGINE_LIST: EngineType[] = Object.keys(ENGINES).map((k) => Number(k) as EngineType);

/** Siege engineering development discounts engine costs. */
export const SIEGE_ENGINEERING_DISCOUNT = 0.7;

/** Ladders: cheap, single-use, and they put men straight on the wall. */
export const LADDER_HP = 120;
export const LADDER_PLACE_SECONDS = 5;

/** Tunnelling: dig beneath a wall, then it comes down. */
export const TUNNEL_DIG_SECONDS = 25;
/** Wall tiles brought down by one collapsed tunnel, measured as a radius. */
export const TUNNEL_COLLAPSE_RADIUS = 1;

/** Boiling oil: pots rendered from pitch at the smelter. */
export const OIL_POT_PITCH_COST = 2;
export const OIL_POT_SECONDS = 25;
export const OIL_DAMAGE = 90;
export const OIL_RADIUS = 2.5;
export const OIL_RELOAD_SECONDS = 12;
/** How far below the wall or gate the pot can be poured. */
export const OIL_REACH = 2.5;

/** Pitch ditches, lit from a brazier. */
export const PITCH_IGNITE_RADIUS = 9;
export const PITCH_BURN_SECONDS = 14;
export const PITCH_DAMAGE_PER_SECOND = 22;

/** Fire on buildings. */
export const FIRE_DAMAGE_PER_SECOND = 18;
export const FIRE_SPREAD_RADIUS = 3.5;
/** Chance per second that a burning building lights a neighbour. */
export const FIRE_SPREAD_CHANCE = 0.18;
export const FIRE_BURN_SECONDS = 45;
/** Families within a well's radius run buckets; this many seconds per fire. */
export const FIREFIGHT_SECONDS = 12;
/** Fire nearby drains courage this fast. */
export const FIRE_PANIC_PER_SECOND = 9;
export const FIRE_PANIC_RADIUS = 5;

/** Carcass flinging: a decaying approval hit inside enemy walls. */
export const CARCASS_APPROVAL_HIT = 8;

/** Assassins and captured gates. */
export const GATE_CAPTURE_SECONDS = 6;
export const GATE_CAPTURE_RADIUS = 2.5;
