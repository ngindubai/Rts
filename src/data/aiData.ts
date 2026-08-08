import { BuildingType } from './buildingData';
import { UnitType } from './unitData';
import { WallKind } from './castleData';

/**
 * The six rival lords. Each is a data profile: how they build their
 * town, how they wall it, what army they favour, when they come for
 * you, and what they say while doing it. All original characters.
 */

export type Difficulty = 'easy' | 'normal' | 'hard' | 'veryHard';
export type Behaviour = 'defensive' | 'balanced' | 'aggressive';

export interface DifficultyDef {
  name: string;
  /** Ticks between AI decisions; a sharper lord thinks more often. */
  cadence: number;
  /** Income multiplier, shown to the player in the setup tooltip. */
  income: number;
  /** Multiplier on the size of each attack wave. */
  waveScale: number;
  /**
   * Micro quality 0 to 1: focus fire, pulling wounded back, sending
   * horse after engines. Better play before bigger cheats.
   */
  micro: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyDef> = {
  easy: { name: 'Easy', cadence: 120, income: 0.7, waveScale: 0.7, micro: 0.2 },
  normal: { name: 'Normal', cadence: 80, income: 1.0, waveScale: 1.0, micro: 0.5 },
  hard: { name: 'Hard', cadence: 50, income: 1.15, waveScale: 1.25, micro: 0.8 },
  veryHard: { name: 'Very Hard', cadence: 30, income: 1.3, waveScale: 1.5, micro: 1.0 },
};

export interface BehaviourDef {
  name: string;
  /** Multiplier on how often the lord attacks. */
  attackInterval: number;
  /** Fraction of the host kept at home on the walls. */
  keepHome: number;
  /** Appetite for raiding farms and caravans rather than sieging. */
  raidAppetite: number;
}

export const BEHAVIOURS: Record<Behaviour, BehaviourDef> = {
  defensive: { name: 'Defensive', attackInterval: 1.6, keepHome: 0.6, raidAppetite: 0.4 },
  balanced: { name: 'Balanced', attackInterval: 1.0, keepHome: 0.35, raidAppetite: 0.8 },
  aggressive: { name: 'Aggressive', attackInterval: 0.65, keepHome: 0.15, raidAppetite: 1.3 },
};

/** A building the lord means to raise, in order, at an offset from home. */
export interface BuildStep {
  building: BuildingType;
  dx: number;
  dy: number;
}

export interface CastleTemplate {
  /** Wall kind the lord favours once it can afford it. */
  wall: WallKind;
  /** Half-width of the circuit; a turtle draws a wider, deeper one. */
  radius: number;
  /** Second ring for the layered turtle. */
  innerRadius: number;
  /** Towers placed at the corners of the circuit. */
  towers: BuildingType | null;
  /** Dig a moat outside the circuit. */
  moat: boolean;
  /** Killing pits scattered outside the gate. */
  pits: number;
}

export interface PersonalityDef {
  id: string;
  name: string;
  title: string;
  /** One-line character sketch for the setup screen. */
  blurb: string;
  colour: number;
  /** Town build order, raised as resources allow. */
  buildOrder: BuildStep[];
  castle: CastleTemplate;
  /** Preferred army, weighted; the lord buys down this list. */
  composition: Array<{ unit: UnitType; weight: number }>;
  /** Seconds before the first attack, and between waves after. */
  firstAttackSeconds: number;
  attackIntervalSeconds: number;
  /** Host size that triggers a push. */
  waveSize: number;
  /** Fraction of its host lost before the lord breaks off an attack. */
  retreatThreshold: number;
  /** Tax and tithe stance, 0 to 3. */
  taxLevel: number;
  titheLevel: number;
  /** How readily it spends on walls versus troops, 0 to 1. */
  fortifyBias: number;
  /** How readily it buys siege engines. */
  siegeBias: number;
  taunts: {
    greeting: string;
    attacking: string;
    raided: string;
    losing: string;
    victory: string;
  };
}

const T = BuildingType;
const U = UnitType;

export const PERSONALITIES: Record<string, PersonalityDef> = {
  jackal: {
    id: 'jackal',
    name: 'The Jackal',
    title: 'Rike of the Ashen Fen',
    blurb: 'Comes early, comes cheap, and comes with torches. His shanty town is barely walled.',
    colour: 0xa53a3a,
    buildOrder: [
      { building: T.Stockpile, dx: 0, dy: 0 },
      { building: T.WoodcutterCamp, dx: -6, dy: -4 },
      { building: T.Granary, dx: 4, dy: 0 },
      { building: T.Farmhouse, dx: -4, dy: 5 },
      { building: T.MercenaryPost, dx: 3, dy: -5 },
      { building: T.Quarry, dx: 7, dy: 3 },
      { building: T.Barracks, dx: -2, dy: -7 },
      { building: T.Armoury, dx: 1, dy: -4 },
      { building: T.MarketSquare, dx: -8, dy: 2 },
    ],
    castle: { wall: WallKind.Palisade, radius: 8, innerRadius: 0, towers: null, moat: false, pits: 2 },
    composition: [
      { unit: U.Slave, weight: 4 },
      { unit: U.Slinger, weight: 3 },
      { unit: U.Spearman, weight: 2 },
      { unit: U.Maceman, weight: 1 },
    ],
    firstAttackSeconds: 240,
    attackIntervalSeconds: 150,
    waveSize: 6,
    retreatThreshold: 0.75,
    taxLevel: 3,
    titheLevel: 3,
    fortifyBias: 0.15,
    siegeBias: 0.1,
    taunts: {
      greeting: 'Fresh timber, fresh thatch. It burns just the same, neighbour.',
      attacking: 'Bring the torches. Leave nothing standing.',
      raided: 'You touched my sheds? I will have your granary for it.',
      losing: 'Scatter! We will be back when you are sleeping.',
      victory: 'Warm yourself by your own roof, my lord.',
    },
  },
  hermit: {
    id: 'hermit',
    name: 'The Hermit',
    title: 'Warden of the Grey Steps',
    blurb: 'Layer upon layer of wall, a moat, and a hedgehog of crossbows. Tiny town, immense patience.',
    colour: 0x3aa5a0,
    buildOrder: [
      { building: T.Stockpile, dx: 0, dy: 0 },
      { building: T.Quarry, dx: 6, dy: 3 },
      { building: T.Quarry, dx: 8, dy: -2 },
      { building: T.WoodcutterCamp, dx: -6, dy: -3 },
      { building: T.Granary, dx: 3, dy: 3 },
      { building: T.Farmhouse, dx: -4, dy: 4 },
      { building: T.Well, dx: 1, dy: 3 },
      { building: T.Bloomery, dx: 5, dy: -4 },
      { building: T.Fletcher, dx: -3, dy: -5 },
      { building: T.Armoury, dx: 2, dy: -3 },
      { building: T.Barracks, dx: -2, dy: -6 },
      { building: T.Smelter, dx: 4, dy: 5 },
    ],
    castle: { wall: WallKind.HighStone, radius: 10, innerRadius: 6, towers: T.RoundTower, moat: true, pits: 4 },
    composition: [
      { unit: U.Crossbowman, weight: 4 },
      { unit: U.Pikeman, weight: 3 },
      { unit: U.Archer, weight: 2 },
      { unit: U.Engineer, weight: 1 },
    ],
    firstAttackSeconds: 900,
    attackIntervalSeconds: 420,
    waveSize: 12,
    retreatThreshold: 0.4,
    taxLevel: 1,
    titheLevel: 2,
    fortifyBias: 0.85,
    siegeBias: 0.2,
    taunts: {
      greeting: 'I have stone enough and time enough. Do not trouble me.',
      attacking: 'You have made this necessary. I would rather have been left alone.',
      raided: 'The walls will remember your name.',
      losing: 'Back behind the second wall. Let them come to us.',
      victory: 'Now, at last, quiet.',
    },
  },
  marshal: {
    id: 'marshal',
    name: 'The Marshal',
    title: 'Castellan of Ordway',
    blurb: 'Textbook combined arms and a balanced town. The fair fight, and none the easier for it.',
    colour: 0x3a6ea5,
    buildOrder: [
      { building: T.Stockpile, dx: 0, dy: 0 },
      { building: T.WoodcutterCamp, dx: -6, dy: -4 },
      { building: T.Granary, dx: 4, dy: 1 },
      { building: T.Farmhouse, dx: -5, dy: 4 },
      { building: T.Quarry, dx: 7, dy: 2 },
      { building: T.MarketSquare, dx: -8, dy: 1 },
      { building: T.Well, dx: -2, dy: 3 },
      { building: T.Bloomery, dx: 5, dy: -4 },
      { building: T.Blacksmith, dx: 3, dy: -6 },
      { building: T.Poleturner, dx: -3, dy: -6 },
      { building: T.Armoury, dx: 1, dy: -3 },
      { building: T.Barracks, dx: -1, dy: -7 },
      { building: T.SiegeWorkshop, dx: 6, dy: -7 },
    ],
    castle: { wall: WallKind.Stone, radius: 9, innerRadius: 0, towers: T.SquareTower, moat: false, pits: 2 },
    composition: [
      { unit: U.Spearman, weight: 2 },
      { unit: U.Archer, weight: 3 },
      { unit: U.Swordsman, weight: 3 },
      { unit: U.Crossbowman, weight: 2 },
      { unit: U.Knight, weight: 1 },
    ],
    firstAttackSeconds: 480,
    attackIntervalSeconds: 260,
    waveSize: 10,
    retreatThreshold: 0.55,
    taxLevel: 2,
    titheLevel: 2,
    fortifyBias: 0.5,
    siegeBias: 0.6,
    taunts: {
      greeting: 'A neighbour, then. Let us see how you keep your ground.',
      attacking: 'Line advances. Bows behind. Horse on the flank.',
      raided: 'Untidy of you. It will be answered in order.',
      losing: 'Withdraw in good order. We reform and return.',
      victory: 'Correctly done. Nothing more to say.',
    },
  },
  merchant: {
    id: 'merchant',
    name: 'The Merchant',
    title: 'Factor of the Gilded Ford',
    blurb: 'A beautiful, wealthy town and almost no army, until the coin buys a terrifying one.',
    colour: 0xa5983a,
    buildOrder: [
      { building: T.Stockpile, dx: 0, dy: 0 },
      { building: T.WoodcutterCamp, dx: -6, dy: -4 },
      { building: T.Granary, dx: 4, dy: 1 },
      { building: T.Farmhouse, dx: -5, dy: 4 },
      { building: T.MarketSquare, dx: -8, dy: 1 },
      { building: T.TradingPost, dx: 6, dy: 4 },
      { building: T.Quarry, dx: 8, dy: 2 },
      { building: T.Well, dx: -2, dy: 3 },
      { building: T.Tavern, dx: -7, dy: -2 },
      { building: T.Chapel, dx: 2, dy: 5 },
      { building: T.MercenaryPost, dx: 3, dy: -6 },
    ],
    castle: { wall: WallKind.Stone, radius: 10, innerRadius: 0, towers: T.DefenceTurret, moat: false, pits: 1 },
    composition: [
      { unit: U.DesertSwordsman, weight: 3 },
      { unit: U.HorseArcher, weight: 2 },
      { unit: U.Assassin, weight: 1 },
      { unit: U.FireThrower, weight: 1 },
      { unit: U.Slinger, weight: 2 },
    ],
    firstAttackSeconds: 720,
    attackIntervalSeconds: 200,
    waveSize: 14,
    retreatThreshold: 0.6,
    taxLevel: 1,
    titheLevel: 1,
    fortifyBias: 0.35,
    siegeBias: 0.4,
    taunts: {
      greeting: 'Trade with me and prosper. Or do not, and see what my coin buys.',
      attacking: 'I have bought better men than you can raise. Watch.',
      raided: 'Do you know what that cost? You will.',
      losing: 'A poor return. I shall buy again.',
      victory: 'Bought and paid for, my lord. As all things are.',
    },
  },
  falconer: {
    id: 'falconer',
    name: 'The Falconer',
    title: 'Rider of the Long Grass',
    blurb: 'Horse archers and knights. Burns your fields, robs your caravans, never stands still.',
    colour: 0x8a3aa5,
    buildOrder: [
      { building: T.Stockpile, dx: 0, dy: 0 },
      { building: T.WoodcutterCamp, dx: -6, dy: -4 },
      { building: T.Granary, dx: 4, dy: 1 },
      { building: T.Farmhouse, dx: -5, dy: 4 },
      { building: T.MercenaryPost, dx: 3, dy: -5 },
      { building: T.Quarry, dx: 7, dy: 3 },
      { building: T.Stables, dx: -3, dy: -6 },
      { building: T.Armoury, dx: 1, dy: -3 },
      { building: T.Barracks, dx: -1, dy: -8 },
    ],
    castle: { wall: WallKind.Palisade, radius: 9, innerRadius: 0, towers: T.LookoutTower, moat: false, pits: 2 },
    composition: [
      { unit: U.HorseArcher, weight: 4 },
      { unit: U.Knight, weight: 2 },
      { unit: U.Archer, weight: 2 },
      { unit: U.Spearman, weight: 1 },
    ],
    firstAttackSeconds: 300,
    attackIntervalSeconds: 130,
    waveSize: 7,
    retreatThreshold: 0.8,
    taxLevel: 2,
    titheLevel: 2,
    fortifyBias: 0.2,
    siegeBias: 0.15,
    taunts: {
      greeting: 'You have built where the grass is good. That was careless.',
      attacking: 'Ride. Do not stop for anything that stands still.',
      raided: 'You will not catch what you cannot follow.',
      losing: 'Away. The grass is wide and they are slow.',
      victory: 'You should have kept a horse, my lord.',
    },
  },
  butcher: {
    id: 'butcher',
    name: 'The Butcher',
    title: 'Hammer of Redmoor',
    blurb: 'Heavy industry into swordsmen, rams and trebuchets. One enormous push at a time.',
    colour: 0xa5653a,
    buildOrder: [
      { building: T.Stockpile, dx: 0, dy: 0 },
      { building: T.WoodcutterCamp, dx: -6, dy: -4 },
      { building: T.Quarry, dx: 7, dy: 2 },
      { building: T.Granary, dx: 4, dy: 1 },
      { building: T.Farmhouse, dx: -5, dy: 4 },
      { building: T.Quarry, dx: 9, dy: 5 },
      { building: T.IronMine, dx: 8, dy: -3 },
      { building: T.CharcoalKiln, dx: 5, dy: -5 },
      { building: T.Bloomery, dx: 3, dy: -6 },
      { building: T.Blacksmith, dx: 1, dy: -8 },
      { building: T.Armourer, dx: -2, dy: -8 },
      { building: T.Armoury, dx: 0, dy: -3 },
      { building: T.Barracks, dx: -3, dy: -9 },
      { building: T.Sawpit, dx: -7, dy: -6 },
      { building: T.SiegeWorkshop, dx: 7, dy: -8 },
    ],
    castle: { wall: WallKind.Stone, radius: 9, innerRadius: 0, towers: T.SquareTower, moat: true, pits: 3 },
    composition: [
      { unit: U.Swordsman, weight: 5 },
      { unit: U.Maceman, weight: 2 },
      { unit: U.Pikeman, weight: 1 },
      { unit: U.Engineer, weight: 2 },
    ],
    firstAttackSeconds: 660,
    attackIntervalSeconds: 360,
    waveSize: 16,
    retreatThreshold: 0.35,
    taxLevel: 3,
    titheLevel: 2,
    fortifyBias: 0.45,
    siegeBias: 0.9,
    taunts: {
      greeting: 'I am told you have walls. I have brought something for them.',
      attacking: 'All of it. Now. Do not stop until the hall is down.',
      raided: 'Pinpricks. I am building something that will not care.',
      losing: 'Fall back to the works. We will make more.',
      victory: 'Down it comes. They all come down.',
    },
  },
};

export const PERSONALITY_LIST = Object.keys(PERSONALITIES);

/** Simplified AI economy: income per second per working building. */
export const AI_INCOME = {
  goldPerBuildingPerSecond: 0.09,
  timberPerCampPerSecond: 0.55,
  stonePerQuarryPerSecond: 0.45,
  foodPerFarmPerSecond: 0.3,
  /** Baseline trickle so a lord stripped of buildings still limps on. */
  baseGoldPerSecond: 0.05,
  /**
   * Every lord is assumed to buy a little timber and stone from
   * passing traders. Without it, a lord whose region holds no rock is
   * crippled by the map rather than by the game.
   */
  baseTimberPerSecond: 0.06,
  baseStonePerSecond: 0.09,
} as const;

/** Starting stock for an AI lord, before the difficulty handicap. */
export const AI_START = { gold: 160, timber: 90, stone: 70, food: 120 } as const;

/** Food eaten per second per soldier the lord keeps in the field. */
export const AI_FOOD_PER_SOLDIER = 0.012;
/** Below this food the lord stops recruiting and lives off its walls. */
export const AI_FOOD_FLOOR = 15;
