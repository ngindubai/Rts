/**
 * Core simulation tunables. Everything time-related is expressed in
 * ticks; the sim runs at a fixed 20 ticks per second.
 * Values marked provisional in the design doc live here so balancing
 * never requires a code change.
 */

export const TICKS_PER_SECOND = 20;
export const TICK_MS = 1000 / TICKS_PER_SECOND;

/** Real minutes per season at normal speed (provisional). */
export const SEASON_MINUTES = 8;
export const TICKS_PER_SEASON = SEASON_MINUTES * 60 * TICKS_PER_SECOND;

/** Days shown on the calendar per season; purely presentational pacing. */
export const DAYS_PER_SEASON = 24;
export const TICKS_PER_DAY = TICKS_PER_SEASON / DAYS_PER_SEASON;

export const SUPPORTED_MAP_SIZES = [160, 200, 240] as const;
export const DEFAULT_MAP_SIZE = 200;

/** Game speed multipliers selectable at runtime. Index 0 is paused. */
export const GAME_SPEEDS = [0, 1, 2, 5] as const;

/** Outdoor movement penalty applied in winter (provisional). */
export const WINTER_MOVE_PENALTY = 0.1;

/** Map generation retries before forcing minimum resource placement. */
export const MAPGEN_MAX_ATTEMPTS = 8;
