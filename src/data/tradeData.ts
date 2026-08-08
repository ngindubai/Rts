import { Good } from './goodsData';

/**
 * Trade and ledger tunables (provisional). Prices are in treasury
 * coin per unit; the same table serves imports and exports before
 * drift is applied.
 */

export const START_TREASURY = 50;
export const START_PURSE = 20;

/** One-off treasury cost to open a route for one good. */
export const ROUTE_COST = 25;
export const CARAVAN_CAPACITY = 10;
/** Extra capacity multiplier with the heavier caravans development. */
export const HEAVY_CARAVAN_MULT = 1.5;
/** Concurrent caravans allowed (extra routes development adds one). */
export const MAX_CARAVANS = 2;
/** Seconds a caravan spends off-map at the fair. */
export const CARAVAN_AWAY_SECONDS = 25;
/** How often the trade rules are evaluated, in ticks. */
export const TRADE_SCAN_INTERVAL = 50;

/** Mild price drift on volume: each unit traded shifts price by this
 * fraction, recovering over time, capped at +-30%. */
export const PRICE_DRIFT_PER_UNIT = 0.004;
export const PRICE_DRIFT_CAP = 0.3;
/** Volume memory decays by this fraction each scan. */
export const PRICE_DRIFT_DECAY = 0.995;
/** Better prices development improves both directions by this factor. */
export const BETTER_PRICES_BONUS = 0.1;

export const BASE_PRICES: Partial<Record<Good, number>> = {
  [Good.Timber]: 3,
  [Good.Stone]: 4,
  [Good.IronOre]: 5,
  [Good.Pitch]: 5,
  [Good.Planks]: 6,
  [Good.Firewood]: 2,
  [Good.Charcoal]: 4,
  [Good.WheatGrain]: 4,
  [Good.RyeGrain]: 3,
  [Good.BarleyGrain]: 3,
  [Good.FlaxBundles]: 4,
  [Good.Vegetables]: 2,
  [Good.Flour]: 5,
  [Good.Bread]: 4,
  [Good.DarkBread]: 3,
  [Good.Apples]: 3,
  [Good.Eggs]: 3,
  [Good.Cheese]: 5,
  [Good.Meat]: 6,
  [Good.Berries]: 2,
  [Good.Fish]: 4,
  [Good.Honey]: 6,
  [Good.Wool]: 4,
  [Good.Cloth]: 8,
  [Good.Linen]: 7,
  [Good.Clothes]: 12,
  [Good.Shoes]: 10,
  [Good.Hides]: 4,
  [Good.Leather]: 7,
  [Good.Malt]: 4,
  [Good.Ale]: 6,
};

export const TRADABLE_GOODS: Good[] = Object.keys(BASE_PRICES).map((k) => Number(k) as Good);

/** Taxes: approval penalty and coin per plot level per day, by slider. */
export const TAX_APPROVAL = [0, -2, -5, -9] as const;
/** Treasury coin per day from a level 2 plot at slider 1; level 3 pays double. */
export const TAX_INCOME_PER_DAY = [0, 0.5, 1.0, 1.6] as const;

/** Tithe: approval penalty and purse coin per household per day. */
export const TITHE_APPROVAL = [0, -2, -5, -9] as const;
export const TITHE_INCOME_PER_DAY = [0, 0.2, 0.45, 0.75] as const;

/** Fear from raids, decaying like grief. */
export const FEAR_PER_RAID = 6;
export const FEAR_CAP = 20;
