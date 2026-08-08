/**
 * Approval modifiers (section 6 of the design bible). All provisional
 * until the balance harness (M6+) says otherwise. Approval is 0 to 100,
 * base 50, per household; the settlement score is the mean.
 */

export const APPROVAL_BASE = 50;

/** Distinct food types a household wants, by plot level. */
export const FOOD_VARIETY_WANTED = [2, 2, 3, 4]; // index by level (0 unused)

export const APPROVAL = {
  varietyMet: 6,
  varietyOneShort: 0,
  varietyTwoShort: -8,
  starving: -16,
  /** Rations slider: none, half, normal, double. */
  rations: [-8, -3, 0, 8],
  fuelOk: 2,
  cold: -10,
  waterOk: 2,
  noWater: -4,
  marketOk: 3,
  noMarket: -2,
  clothesOk: 3,
  noClothes: -4,
  shoesOk: 2,
  noShoes: -2,
  ale: 4,
  chapel: 2,
  church: 3,
  homeless: -10,
  /** Grief per recent death; decays over roughly a season. */
  griefPerDeath: 5,
} as const;

/** Rations multipliers on food consumed, matching the slider. */
export const RATION_MULTS = [0, 0.5, 1, 2] as const;

/** Fuel: units burned per household per day (tripled in winter). */
export const FUEL_PER_HOUSEHOLD_PER_DAY = 0.05;
export const WINTER_FUEL_MULT = 3;
/** Charcoal burns hotter: one unit counts as this many firewood. */
export const CHARCOAL_FUEL_VALUE = 2;
/** Households keep a small fuel store at home. */
export const HOUSEHOLD_FUEL_CAP = 4;

/** Cold this many consecutive days starts killing family members. */
export const COLD_DEATH_DAYS = 10;
/** One member dies per this many further cold days. */
export const COLD_DEATH_INTERVAL_DAYS = 4;

/** Clothes wear out: one set per person per year. */
export const CLOTHES_PER_PERSON_PER_YEAR = 1;

/** Ale drunk per covered household per day when the tavern pours. */
export const ALE_PER_HOUSEHOLD_PER_DAY = 0.04;

/** Approval sampling cadence, in ticks. */
export const APPROVAL_SAMPLE_INTERVAL = 100;

/** Growth: arrivals above this approval, emigration below. */
export const GROWTH_THRESHOLD = 50;
/** Arrival interval scales from slow at 51 approval to this fast at 100. */
export const ARRIVAL_SECONDS_SLOW = 90;
export const ARRIVAL_SECONDS_FAST = 25;
export const EMIGRATION_SECONDS = 60;
/** No family leaves during the first season while the camp is raised. */
export const EMIGRATION_GRACE_TICKS = 9600;
/** The settlement never empties below this many families. */
export const EMIGRATION_MIN_HOUSEHOLDS = 3;
