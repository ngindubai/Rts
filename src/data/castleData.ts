import { Good } from './goodsData';

/** Per-tile wall pieces painted by drag. */
export enum WallKind {
  None = 0,
  Palisade = 1,
  Stone = 2,
  HighStone = 3,
  Stairs = 4,
  WoodenGate = 5,
}

export interface WallDef {
  name: string;
  cost: { good: Good; qty: number };
  hp: number;
  /** Palisades burn; stone does not. */
  flammable: boolean;
  /** Height in screen pixels for the placeholder renderer. */
  height: number;
  /** True when units can stand on top (M6 garrisons). */
  hasTop: boolean;
}

export const WALL_DATA: Record<WallKind, WallDef | null> = {
  [WallKind.None]: null,
  [WallKind.Palisade]: {
    name: 'Palisade',
    cost: { good: Good.Timber, qty: 1 },
    hp: 300,
    flammable: true,
    height: 18,
    hasTop: true,
  },
  [WallKind.Stone]: {
    name: 'Stone wall',
    cost: { good: Good.Stone, qty: 1 },
    hp: 900,
    flammable: false,
    height: 24,
    hasTop: true,
  },
  [WallKind.HighStone]: {
    name: 'High stone wall',
    cost: { good: Good.Stone, qty: 2 },
    hp: 1400,
    flammable: false,
    height: 34,
    hasTop: true,
  },
  [WallKind.Stairs]: {
    name: 'Stairs',
    cost: { good: Good.Stone, qty: 1 },
    hp: 500,
    flammable: false,
    height: 12,
    hasTop: true,
  },
  [WallKind.WoodenGate]: {
    name: 'Wooden gate',
    cost: { good: Good.Timber, qty: 5 },
    hp: 400,
    flammable: true,
    height: 20,
    hasTop: false,
  },
};

/** Crenellation upgrade: extra stone per tile, halves incoming ranged damage (M6). */
export const CRENELLATION_COST = 1;

/** Ranged bonuses for units on walls (M6). */
export const WALL_RANGE_BONUS = 0.2;
export const WALL_DAMAGE_BONUS = 0.15;

/** Moat digging effort, in worker-seconds per tile. */
export const MOAT_DIG_SECONDS = 10;

/** Traps. */
export const PIT_COST_TIMBER = 2;
export const PITCH_DITCH_COST_PITCH = 1;

export enum TrapKind {
  None = 0,
  KillingPit = 1,
  PitchDitch = 2,
}

export enum MoatState {
  None = 0,
  Designated = 1,
  Dug = 2,
  /** Claimed by a digger on the way. */
  BeingDug = 3,
}

/** Gate passage per tile: derived layer kept in sync with gate state. */
export enum GateState {
  NotGate = 0,
  Open = 1,
  Locked = 2,
}
