/** All goods in the economy. Indices are stable once shipped. */
export enum Good {
  Timber = 0,
  Stone = 1,
  IronOre = 2,
  Gold = 3,
  Pitch = 4,
  WheatSheaves = 5,
  RyeSheaves = 6,
  BarleySheaves = 7,
  WheatGrain = 8,
  RyeGrain = 9,
  BarleyGrain = 10,
  FlaxBundles = 11,
  Vegetables = 12,
  Flour = 13,
  DarkFlour = 14,
  Bread = 15,
  DarkBread = 16,
  Apples = 17,
  Eggs = 18,
  Cheese = 19,
  Meat = 20,
  Berries = 21,
  Fish = 22,
  Wool = 23,
  Firewood = 24,
  Charcoal = 25,
  Planks = 26,
  Cloth = 27,
  Linen = 28,
  Clothes = 29,
  Shoes = 30,
  Hides = 31,
  Leather = 32,
  Malt = 33,
  Ale = 34,
  Honey = 35,
  IronBars = 36,
  Bow = 37,
  Crossbow = 38,
  Spear = 39,
  Pike = 40,
  Sword = 41,
  Mace = 42,
  MetalArmour = 43,
  LeatherArmour = 44,
  Horse = 45,
  OilPot = 46,
}

export interface GoodDef {
  name: string;
  /** Colour used for carried-goods markers and stock icons. */
  colour: number;
  /** Edible goods live in granaries and feed the population. */
  isFood: boolean;
}

export const GOODS: Record<Good, GoodDef> = {
  [Good.Timber]: { name: 'Timber', colour: 0x9a6b3f, isFood: false },
  [Good.Stone]: { name: 'Stone', colour: 0xb9b9bf, isFood: false },
  [Good.IronOre]: { name: 'Iron ore', colour: 0x9c5f43, isFood: false },
  [Good.Gold]: { name: 'Gold', colour: 0xd8b13c, isFood: false },
  [Good.Pitch]: { name: 'Pitch', colour: 0x2f2b28, isFood: false },
  [Good.WheatSheaves]: { name: 'Wheat sheaves', colour: 0xd8c06a, isFood: false },
  [Good.RyeSheaves]: { name: 'Rye sheaves', colour: 0xb8a45e, isFood: false },
  [Good.BarleySheaves]: { name: 'Barley sheaves', colour: 0xc9b872, isFood: false },
  [Good.WheatGrain]: { name: 'Wheat', colour: 0xe0c878, isFood: false },
  [Good.RyeGrain]: { name: 'Rye', colour: 0xa89058, isFood: false },
  [Good.BarleyGrain]: { name: 'Barley', colour: 0xd0bc80, isFood: false },
  [Good.FlaxBundles]: { name: 'Flax', colour: 0x9ab0c4, isFood: false },
  [Good.Vegetables]: { name: 'Vegetables', colour: 0x6fae4f, isFood: true },
  [Good.Flour]: { name: 'Flour', colour: 0xf0e8d8, isFood: false },
  [Good.DarkFlour]: { name: 'Dark flour', colour: 0xc0a888, isFood: false },
  [Good.Bread]: { name: 'Bread', colour: 0xc89858, isFood: true },
  [Good.DarkBread]: { name: 'Dark bread', colour: 0x9a7648, isFood: true },
  [Good.Apples]: { name: 'Apples', colour: 0xc84848, isFood: true },
  [Good.Eggs]: { name: 'Eggs', colour: 0xf0e0c0, isFood: true },
  [Good.Cheese]: { name: 'Cheese', colour: 0xe8d070, isFood: true },
  [Good.Meat]: { name: 'Meat', colour: 0xa84838, isFood: true },
  [Good.Berries]: { name: 'Berries', colour: 0xa04a70, isFood: true },
  [Good.Fish]: { name: 'Fish', colour: 0x7898b0, isFood: true },
  [Good.Wool]: { name: 'Wool', colour: 0xe8e0d0, isFood: false },
  [Good.Firewood]: { name: 'Firewood', colour: 0x8a6a45, isFood: false },
  [Good.Charcoal]: { name: 'Charcoal', colour: 0x3a3632, isFood: false },
  [Good.Planks]: { name: 'Planks', colour: 0xc0985f, isFood: false },
  [Good.Cloth]: { name: 'Cloth', colour: 0xb05548, isFood: false },
  [Good.Linen]: { name: 'Linen', colour: 0xd8d0b8, isFood: false },
  [Good.Clothes]: { name: 'Clothes', colour: 0x7a5898, isFood: false },
  [Good.Shoes]: { name: 'Shoes', colour: 0x6a4a35, isFood: false },
  [Good.Hides]: { name: 'Hides', colour: 0xa88a68, isFood: false },
  [Good.Leather]: { name: 'Leather', colour: 0x8a5f3a, isFood: false },
  [Good.Malt]: { name: 'Malt', colour: 0xc8a860, isFood: false },
  [Good.Ale]: { name: 'Ale', colour: 0xb87828, isFood: false },
  [Good.Honey]: { name: 'Honey', colour: 0xe8b838, isFood: true },
  [Good.IronBars]: { name: 'Iron bars', colour: 0x8a8a94, isFood: false },
  [Good.Bow]: { name: 'Bows', colour: 0xa88848, isFood: false },
  [Good.Crossbow]: { name: 'Crossbows', colour: 0x8a7038, isFood: false },
  [Good.Spear]: { name: 'Spears', colour: 0xb09868, isFood: false },
  [Good.Pike]: { name: 'Pikes', colour: 0x98805a, isFood: false },
  [Good.Sword]: { name: 'Swords', colour: 0xc0c0cc, isFood: false },
  [Good.Mace]: { name: 'Maces', colour: 0x9a9aa4, isFood: false },
  [Good.MetalArmour]: { name: 'Metal armour', colour: 0xb0b0bc, isFood: false },
  [Good.LeatherArmour]: { name: 'Leather armour', colour: 0x8a5f3a, isFood: false },
  [Good.Horse]: { name: 'Horses', colour: 0x8a6a48, isFood: false },
  [Good.OilPot]: { name: 'Oil pots', colour: 0x3a3028, isFood: false },
};

/** Arms and armour, stored in the armoury and drawn on recruitment. */
export const ARMS_GOODS: Good[] = [
  Good.Bow,
  Good.Crossbow,
  Good.Spear,
  Good.Pike,
  Good.Sword,
  Good.Mace,
  Good.MetalArmour,
  Good.LeatherArmour,
  Good.Horse,
  Good.OilPot,
];

/** Goods households burn for warmth; charcoal burns hotter and lasts longer. */
export const FUEL_GOODS: Good[] = [Good.Firewood, Good.Charcoal];

export const GOOD_LIST: Good[] = Object.keys(GOODS).map((k) => Number(k) as Good);

export const FOOD_GOODS: Good[] = GOOD_LIST.filter((g) => GOODS[g].isFood);

export type StockTable = Partial<Record<Good, number>>;
