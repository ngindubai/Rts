import { Good, StockTable } from './goodsData';

export enum BuildingType {
  Stockpile = 0,
  Granary = 1,
  WoodcutterCamp = 2,
  Quarry = 3,
  IronMine = 4,
  GoldMine = 5,
  PitchRig = 6,
  House = 7,
  Farmhouse = 8,
  Mill = 9,
  Bakery = 10,
  ForagerHut = 11,
  FishingHut = 12,
  HuntersPost = 13,
  Pigsty = 14,
  GoatDairy = 15,
  SheepPasture = 16,
  HitchingPost = 17,
}

/** What a production building must stand on or beside. */
export type SiteRequirement = 'none' | 'trees' | 'stone' | 'iron' | 'gold' | 'marsh' | 'water' | 'hunting' | 'berries';

export interface Recipe {
  inputs: StockTable;
  outputs: StockTable;
  cycleSeconds: number;
}

export interface BuildingDef {
  name: string;
  description: string;
  w: number;
  h: number;
  cost: StockTable;
  buildSeconds: number;
  kind: 'storage' | 'production' | 'processing' | 'house' | 'farm' | 'stable';
  /** Good produced each cycle, for simple extraction buildings. */
  produces?: Good;
  cycleSeconds?: number;
  /** Recipes for processing buildings; the first with inputs on hand runs. */
  recipes?: Recipe[];
  requires: SiteRequirement;
  /** True when the player can place it from the build menu. */
  placeable: boolean;
  /** Base body colour for the placeholder renderer. */
  colour: number;
  roofColour: number;
}

export const BUILDING_DATA: Record<BuildingType, BuildingDef> = {
  [BuildingType.Stockpile]: {
    name: 'Stockpile',
    description: 'Open storage for raw goods: timber, stone, ore, grain and more.',
    w: 3,
    h: 3,
    cost: { [Good.Timber]: 2 },
    buildSeconds: 20,
    kind: 'storage',
    requires: 'none',
    placeable: true,
    colour: 0x8a7455,
    roofColour: 0x6e5a40,
  },
  [BuildingType.Granary]: {
    name: 'Granary',
    description: 'Dry storage for food. The village eats from here.',
    w: 3,
    h: 3,
    cost: { [Good.Timber]: 4, [Good.Stone]: 2 },
    buildSeconds: 35,
    kind: 'storage',
    requires: 'none',
    placeable: true,
    colour: 0xa08a5e,
    roofColour: 0x8f6f45,
  },
  [BuildingType.WoodcutterCamp]: {
    name: 'Woodcutter camp',
    description: 'The assigned family fells nearby trees for timber.',
    w: 2,
    h: 2,
    cost: { [Good.Timber]: 2 },
    buildSeconds: 15,
    kind: 'production',
    produces: Good.Timber,
    cycleSeconds: 14,
    requires: 'trees',
    placeable: true,
    colour: 0x7a6248,
    roofColour: 0x5d4a35,
  },
  [BuildingType.Quarry]: {
    name: 'Quarry',
    description: 'Cuts stone from an outcrop. Must stand beside exposed stone.',
    w: 3,
    h: 2,
    cost: { [Good.Timber]: 4 },
    buildSeconds: 25,
    kind: 'production',
    produces: Good.Stone,
    cycleSeconds: 16,
    requires: 'stone',
    placeable: true,
    colour: 0x8f8f96,
    roofColour: 0x74747c,
  },
  [BuildingType.IronMine]: {
    name: 'Iron mine',
    description: 'Digs iron ore from a deposit. Must stand beside iron.',
    w: 3,
    h: 2,
    cost: { [Good.Timber]: 6 },
    buildSeconds: 30,
    kind: 'production',
    produces: Good.IronOre,
    cycleSeconds: 18,
    requires: 'iron',
    placeable: true,
    colour: 0x86675a,
    roofColour: 0x6a5148,
  },
  [BuildingType.GoldMine]: {
    name: 'Gold mine',
    description: 'Works a gold seam. The lord’s purse will thank you.',
    w: 3,
    h: 2,
    cost: { [Good.Timber]: 6, [Good.Stone]: 2 },
    buildSeconds: 35,
    kind: 'production',
    produces: Good.Gold,
    cycleSeconds: 22,
    requires: 'gold',
    placeable: true,
    colour: 0x9c8a58,
    roofColour: 0x7d6c40,
  },
  [BuildingType.PitchRig]: {
    name: 'Pitch rig',
    description: 'Draws pitch from the marsh. Fuel for fire and war.',
    w: 2,
    h: 2,
    cost: { [Good.Timber]: 4 },
    buildSeconds: 20,
    kind: 'production',
    produces: Good.Pitch,
    cycleSeconds: 15,
    requires: 'marsh',
    placeable: true,
    colour: 0x4a4640,
    roofColour: 0x38352f,
  },
  [BuildingType.House]: {
    name: 'House',
    description: 'A family home on a burgage plot.',
    w: 2,
    h: 2,
    cost: { [Good.Timber]: 2 },
    buildSeconds: 40,
    kind: 'house',
    requires: 'none',
    placeable: false,
    colour: 0xa38b62,
    roofColour: 0x8a5a3c,
  },
  [BuildingType.Farmhouse]: {
    name: 'Farmhouse',
    description: 'The assigned family works nearby fields and threshes grain over winter.',
    w: 3,
    h: 2,
    cost: { [Good.Timber]: 4 },
    buildSeconds: 25,
    kind: 'farm',
    recipes: [
      { inputs: { [Good.WheatSheaves]: 1 }, outputs: { [Good.WheatGrain]: 1 }, cycleSeconds: 4 },
      { inputs: { [Good.RyeSheaves]: 1 }, outputs: { [Good.RyeGrain]: 1 }, cycleSeconds: 4 },
      { inputs: { [Good.BarleySheaves]: 1 }, outputs: { [Good.BarleyGrain]: 1 }, cycleSeconds: 4 },
    ],
    requires: 'none',
    placeable: true,
    colour: 0x9a8258,
    roofColour: 0x7d6845,
  },
  [BuildingType.Mill]: {
    name: 'Mill',
    description: 'Grinds wheat into flour, or rye into dark flour.',
    w: 2,
    h: 2,
    cost: { [Good.Timber]: 6, [Good.Stone]: 4 },
    buildSeconds: 35,
    kind: 'processing',
    recipes: [
      { inputs: { [Good.WheatGrain]: 1 }, outputs: { [Good.Flour]: 1 }, cycleSeconds: 10 },
      { inputs: { [Good.RyeGrain]: 1 }, outputs: { [Good.DarkFlour]: 1 }, cycleSeconds: 10 },
    ],
    requires: 'none',
    placeable: true,
    colour: 0xb0a080,
    roofColour: 0x8a7a5a,
  },
  [BuildingType.Bakery]: {
    name: 'Bakery',
    description: 'Bakes bread from flour. The heart of the table.',
    w: 2,
    h: 2,
    cost: { [Good.Timber]: 4, [Good.Stone]: 4 },
    buildSeconds: 30,
    kind: 'processing',
    recipes: [
      { inputs: { [Good.Flour]: 1 }, outputs: { [Good.Bread]: 2 }, cycleSeconds: 12 },
      { inputs: { [Good.DarkFlour]: 1 }, outputs: { [Good.DarkBread]: 2 }, cycleSeconds: 12 },
    ],
    requires: 'none',
    placeable: true,
    colour: 0xb08868,
    roofColour: 0x8a6448,
  },
  [BuildingType.ForagerHut]: {
    name: 'Forager hut',
    description: 'Gathers berries from nearby thickets in spring and summer.',
    w: 2,
    h: 2,
    cost: { [Good.Timber]: 2 },
    buildSeconds: 15,
    kind: 'production',
    produces: Good.Berries,
    cycleSeconds: 12,
    requires: 'berries',
    placeable: true,
    colour: 0x7a8a58,
    roofColour: 0x5d6a42,
  },
  [BuildingType.FishingHut]: {
    name: 'Fishing hut',
    description: 'Casts nets from the bank. Must stand beside water.',
    w: 2,
    h: 2,
    cost: { [Good.Timber]: 3 },
    buildSeconds: 20,
    kind: 'production',
    produces: Good.Fish,
    cycleSeconds: 16,
    requires: 'water',
    placeable: true,
    colour: 0x6a8098,
    roofColour: 0x4e6278,
  },
  [BuildingType.HuntersPost]: {
    name: "Hunter's post",
    description: 'Takes deer from rich hunting grounds nearby.',
    w: 2,
    h: 2,
    cost: { [Good.Timber]: 3 },
    buildSeconds: 20,
    kind: 'production',
    produces: Good.Meat,
    cycleSeconds: 20,
    requires: 'hunting',
    placeable: true,
    colour: 0x6a5a44,
    roofColour: 0x504434,
  },
  [BuildingType.Pigsty]: {
    name: 'Pigsty',
    description: 'Fattens pigs on vegetables for meat.',
    w: 3,
    h: 2,
    cost: { [Good.Timber]: 4 },
    buildSeconds: 25,
    kind: 'processing',
    recipes: [{ inputs: { [Good.Vegetables]: 2 }, outputs: { [Good.Meat]: 1 }, cycleSeconds: 24 }],
    requires: 'none',
    placeable: true,
    colour: 0x9a7a62,
    roofColour: 0x7a5f4a,
  },
  [BuildingType.GoatDairy]: {
    name: 'Goat dairy',
    description: 'Keeps goats and turns their milk to cheese.',
    w: 3,
    h: 2,
    cost: { [Good.Timber]: 4 },
    buildSeconds: 25,
    kind: 'production',
    produces: Good.Cheese,
    cycleSeconds: 26,
    requires: 'none',
    placeable: true,
    colour: 0xa89878,
    roofColour: 0x86785c,
  },
  [BuildingType.SheepPasture]: {
    name: 'Sheep pasture',
    description: 'Grazing sheep yield wool for the cloth trade.',
    w: 4,
    h: 3,
    cost: { [Good.Timber]: 4 },
    buildSeconds: 25,
    kind: 'production',
    produces: Good.Wool,
    cycleSeconds: 30,
    requires: 'none',
    placeable: true,
    colour: 0x92a072,
    roofColour: 0x748056,
  },
  [BuildingType.HitchingPost]: {
    name: 'Hitching post',
    description: 'Stables an ox that speeds ploughing on nearby fields.',
    w: 2,
    h: 2,
    cost: { [Good.Timber]: 3 },
    buildSeconds: 15,
    kind: 'stable',
    requires: 'none',
    placeable: true,
    colour: 0x8a6f52,
    roofColour: 0x6c563e,
  },
};

export const PLACEABLE_BUILDINGS: BuildingType[] = (Object.keys(BUILDING_DATA) as unknown as BuildingType[])
  .map((k) => Number(k) as BuildingType)
  .filter((t) => BUILDING_DATA[t].placeable);

/** Fields within this range of a farmhouse are worked by its family. */
export const FARMHOUSE_RANGE = 22;
/** Foraging, hunting and fishing search range around the hut. */
export const GATHER_RANGE = 12;
