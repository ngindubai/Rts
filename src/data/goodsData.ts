/** Goods that exist in the M1 economy. Later milestones extend this. */
export enum Good {
  Timber = 0,
  Stone = 1,
  IronOre = 2,
  Gold = 3,
  Pitch = 4,
}

export const GOOD_LIST: Good[] = [Good.Timber, Good.Stone, Good.IronOre, Good.Gold, Good.Pitch];

export interface GoodDef {
  name: string;
  /** Colour used for carried-goods markers and stock icons. */
  colour: number;
}

export const GOODS: Record<Good, GoodDef> = {
  [Good.Timber]: { name: 'Timber', colour: 0x9a6b3f },
  [Good.Stone]: { name: 'Stone', colour: 0xb9b9bf },
  [Good.IronOre]: { name: 'Iron ore', colour: 0x9c5f43 },
  [Good.Gold]: { name: 'Gold', colour: 0xd8b13c },
  [Good.Pitch]: { name: 'Pitch', colour: 0x2f2b28 },
};

export type StockTable = Partial<Record<Good, number>>;
