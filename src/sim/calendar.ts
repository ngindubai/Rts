import { DAYS_PER_SEASON, TICKS_PER_DAY, TICKS_PER_SEASON } from '../data/config';

export enum Season {
  Spring = 0,
  Summer = 1,
  Autumn = 2,
  Winter = 3,
}

export const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;

export interface CalendarState {
  season: Season;
  /** 1-based year counter. */
  year: number;
  /** 1-based day within the season. */
  day: number;
  /** Progress through the current season, 0 to 1. */
  seasonProgress: number;
}

/**
 * Derives calendar state from the absolute tick count. The calendar is
 * pure arithmetic on the tick counter, so it never needs saving and can
 * never drift from the sim.
 */
export function calendarAt(tick: number, startSeason: Season = Season.Spring): CalendarState {
  const absoluteSeason = Math.floor(tick / TICKS_PER_SEASON) + startSeason;
  const season = (absoluteSeason % 4) as Season;
  const year = Math.floor(absoluteSeason / 4) + 1;
  const tickInSeason = tick % TICKS_PER_SEASON;
  const day = Math.min(DAYS_PER_SEASON, Math.floor(tickInSeason / TICKS_PER_DAY) + 1);
  return { season, year, day, seasonProgress: tickInSeason / TICKS_PER_SEASON };
}
