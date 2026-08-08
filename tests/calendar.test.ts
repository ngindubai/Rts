import { describe, expect, it } from 'vitest';
import { calendarAt, Season } from '../src/sim/calendar';
import { DAYS_PER_SEASON, TICKS_PER_SEASON } from '../src/data/config';

describe('calendar', () => {
  it('starts in spring, year 1, day 1', () => {
    const c = calendarAt(0);
    expect(c.season).toBe(Season.Spring);
    expect(c.year).toBe(1);
    expect(c.day).toBe(1);
  });

  it('advances through the seasons in order', () => {
    expect(calendarAt(TICKS_PER_SEASON).season).toBe(Season.Summer);
    expect(calendarAt(TICKS_PER_SEASON * 2).season).toBe(Season.Autumn);
    expect(calendarAt(TICKS_PER_SEASON * 3).season).toBe(Season.Winter);
  });

  it('rolls into year 2 after winter', () => {
    const c = calendarAt(TICKS_PER_SEASON * 4);
    expect(c.season).toBe(Season.Spring);
    expect(c.year).toBe(2);
  });

  it('honours a non-spring start season', () => {
    expect(calendarAt(0, Season.Autumn).season).toBe(Season.Autumn);
    const c = calendarAt(TICKS_PER_SEASON * 2, Season.Autumn);
    expect(c.season).toBe(Season.Spring);
    expect(c.year).toBe(2);
  });

  it('day count stays within the season', () => {
    const lastTick = TICKS_PER_SEASON - 1;
    expect(calendarAt(lastTick).day).toBe(DAYS_PER_SEASON);
    expect(calendarAt(lastTick).season).toBe(Season.Spring);
  });

  it('season progress runs 0 to 1', () => {
    expect(calendarAt(0).seasonProgress).toBe(0);
    expect(calendarAt(TICKS_PER_SEASON / 2).seasonProgress).toBeCloseTo(0.5);
  });
});
