import { Good } from './goodsData';

export enum Crop {
  Wheat = 0,
  Rye = 1,
  Barley = 2,
  Flax = 3,
  Vegetables = 4,
}

/** A rotation slot is a crop or fallow rest. */
export type RotationSlot = Crop | 'fallow';

export type FertilityLayerName = 'grain' | 'vegetable' | 'flax';

export interface CropDef {
  name: string;
  layer: FertilityLayerName;
  /** Good produced at harvest (sheaves for grains, needing threshing). */
  harvestGood: Good;
  /** Units per tile at fertility 1.0 (provisional). */
  baseYield: number;
  /**
   * Yield floor as a fraction of base, independent of fertility. Rye is
   * hardy: it pays even on poor soil.
   */
  yieldFloor: number;
  /** Fertility removed from the crop's layer at harvest. */
  drain: number;
  /** Sown and ripe tint colours for the field renderer. */
  sownColour: number;
  ripeColour: number;
}

export const CROPS: Record<Crop, CropDef> = {
  [Crop.Wheat]: {
    name: 'Wheat',
    layer: 'grain',
    harvestGood: Good.WheatSheaves,
    baseYield: 2.0,
    yieldFloor: 0.05,
    drain: 0.12,
    sownColour: 0x8cb85e,
    ripeColour: 0xd8b84a,
  },
  [Crop.Rye]: {
    name: 'Rye',
    layer: 'grain',
    harvestGood: Good.RyeSheaves,
    baseYield: 1.4,
    yieldFloor: 0.35,
    drain: 0.08,
    sownColour: 0x84a85a,
    ripeColour: 0xb89a50,
  },
  [Crop.Barley]: {
    name: 'Barley',
    layer: 'grain',
    harvestGood: Good.BarleySheaves,
    baseYield: 1.6,
    yieldFloor: 0.15,
    drain: 0.1,
    sownColour: 0x90b464,
    ripeColour: 0xc8ac58,
  },
  [Crop.Flax]: {
    name: 'Flax',
    layer: 'flax',
    harvestGood: Good.FlaxBundles,
    baseYield: 1.4,
    yieldFloor: 0.1,
    drain: 0.1,
    sownColour: 0x7ea87e,
    ripeColour: 0x9ab0c4,
  },
  [Crop.Vegetables]: {
    name: 'Vegetables',
    layer: 'vegetable',
    harvestGood: Good.Vegetables,
    baseYield: 2.4,
    yieldFloor: 0.1,
    drain: 0.06,
    sownColour: 0x74b054,
    ripeColour: 0x5da844,
  },
};

export const CROP_LIST: Crop[] = [Crop.Wheat, Crop.Rye, Crop.Barley, Crop.Flax, Crop.Vegetables];

/** Fertility restored per year to every layer while a slot lies fallow. */
export const FALLOW_RESTORE = 0.12;
/** Small annual restoration to the two layers a crop does not use. */
export const OFF_LAYER_RESTORE = 0.04;

/** Field work, in worker-ticks per tile (20 ticks equal one second). */
export const PLOUGH_TICKS_PER_TILE = 60;
export const SOW_TICKS_PER_TILE = 20;
export const HARVEST_TICKS_PER_TILE = 40;
/** Ploughing speed multiplier when an ox works the field. */
export const OX_PLOUGH_MULT = 3;

/** Threshing: sheaves become grain at the farmhouse over winter. */
export const THRESH_SECONDS_PER_SHEAF = 4;

export const FIELD_MIN_SIZE = 2;
export const FIELD_MAX_AREA = 100;
