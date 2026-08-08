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
}

/** What a production building must stand on or beside. */
export type SiteRequirement = 'none' | 'trees' | 'stone' | 'iron' | 'gold' | 'marsh';

export interface BuildingDef {
  name: string;
  description: string;
  w: number;
  h: number;
  cost: StockTable;
  buildSeconds: number;
  kind: 'storage' | 'production' | 'house';
  /** Good produced each cycle, for production buildings. */
  produces?: Good;
  cycleSeconds?: number;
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
    description: 'Open storage for raw goods: timber, stone, ore, gold and pitch.',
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
    description: 'Dry storage for food. Stands ready for the first harvest.',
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
};

export const PLACEABLE_BUILDINGS: BuildingType[] = (Object.keys(BUILDING_DATA) as unknown as BuildingType[])
  .map((k) => Number(k) as BuildingType)
  .filter((t) => BUILDING_DATA[t].placeable);
