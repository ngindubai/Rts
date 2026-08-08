import { Good, StockTable } from './goodsData';


/** Movement (tiles per second at normal speed; provisional). */
export const WALK_SPEED = 2.0;
/** Speed multipliers on road tiles. */
export const ROAD_SPEED = { dirt: 1.15, cobbled: 1.3 } as const;

/** Stone cost per cobbled road tile. */
export const COBBLE_STONE_COST = 1;
/** Foot crossings that wear a dirt path into bare ground. */
export const TRAFFIC_ROAD_THRESHOLD = 60;

/** Production buildings hold this many finished goods awaiting haulage. */
export const OUTPUT_BUFFER_CAP = 5;
/** Trees removed per felled stand chop; stands start at 60 to 100. */
export const CHOP_YIELD = 25;
export const CHOP_SECONDS = 6;
/** How far a woodcutter searches for trees around the camp. */
export const WOODCUTTER_RANGE = 14;

/** Units of ore or stone in each deposit tile. */
export const DEPOSIT_TILE_AMOUNT = 200;

/** Burgage plots. The house cost itself lives in buildingData. */
export const PLOT_MIN_W = 2;
export const PLOT_MIN_H = 3;
export const PLOT_MAX_AREA = 36;

/** Provisional immigration pacing until approval arrives in M3. */
export const IMMIGRATION_INTERVAL_SECONDS = 45;
export const HOUSEHOLD_MIN_SIZE = 2;
export const HOUSEHOLD_MAX_SIZE = 5;

/** Starting conditions. */
export const START_HOUSEHOLDS = 5;
export const START_GOODS: StockTable = { [Good.Timber]: 20, [Good.Stone]: 10 };

/** How often the labour system scans for new jobs, in ticks. */
export const JOB_SCAN_INTERVAL = 10;
/** Idle wander pause range, in seconds. */
export const WANDER_MIN_SECONDS = 3;
export const WANDER_MAX_SECONDS = 9;

/** Food eaten per person per calendar day (provisional; day is 20s). */
export const FOOD_PER_PERSON_PER_DAY = 0.1;

/** Processing buildings keep this many cycles of inputs on hand. */
export const PROCESSOR_INPUT_CYCLES = 3;

/** Backyard extensions: cost and trickle output period (seconds). */
export const BACKYARD_DATA = {
  garden: { name: 'Vegetable garden', costTimber: 1, periodSeconds: 40, qty: 1 },
  coop: { name: 'Chicken coop', costTimber: 2, periodSeconds: 45, qty: 1 },
  goatShed: { name: 'Goat shed', costTimber: 3, periodSeconds: 55, qty: 1 },
  orchard: { name: 'Apple orchard', costTimber: 2, periodSeconds: 30, qty: 2 },
} as const;

export type BackyardExtension = keyof typeof BACKYARD_DATA;
