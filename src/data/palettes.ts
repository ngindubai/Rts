import { Terrain } from '../sim/terrain';
import { Season } from '../sim/calendar';

/**
 * Terrain colours per season, packed as 0xRRGGBB. The whole map
 * re-tints as seasons turn: fresh spring greens, saturated summer,
 * autumn golds, snow in winter.
 */
export const TERRAIN_COLOURS: Record<Terrain, [number, number, number, number]> = {
  //                     spring    summer    autumn    winter
  [Terrain.Grass]: [0x76ad52, 0x6fa84f, 0xa8a04f, 0xdde4ea],
  [Terrain.Meadow]: [0x94c465, 0x8ebc5e, 0xbcae58, 0xe6ebf0],
  [Terrain.DryEarth]: [0xb3a06e, 0xb09a68, 0xb2925c, 0xcfd3d8],
  [Terrain.Forest]: [0x4a7a42, 0x3f6d3a, 0x8a6b35, 0x5f6f68],
  [Terrain.Rock]: [0x8a8a92, 0x8d8d94, 0x86828a, 0x9aa1ad],
  [Terrain.Water]: [0x3e6f9e, 0x3a6d9d, 0x3c688f, 0x7b9cc0],
  [Terrain.Ford]: [0x5d84a6, 0x5a82a5, 0x5b7d99, 0x93aec7],
  [Terrain.Marsh]: [0x5f7d5a, 0x5a7a55, 0x716f4a, 0xaebfc0],
  [Terrain.BerryThicket]: [0x84b164, 0x7fae62, 0x9d8f52, 0xd3dade],
  [Terrain.HuntingGround]: [0x5c8850, 0x55804a, 0x87753e, 0xc6ceca],
};

export function terrainColour(terrain: Terrain, season: Season): number {
  return TERRAIN_COLOURS[terrain][season];
}

/** Deposit marker colours drawn on top of the ground tile. */
export const DEPOSIT_COLOURS = {
  stone: 0xb9b9bf,
  iron: 0x9c5f43,
  gold: 0xd8b13c,
} as const;

/** Fertility overlay gradient stops: poor, middling, rich. */
export const FERTILITY_GRADIENT = [0x8a4030, 0xe6cf4e, 0x2f9e44] as const;

export function fertilityColour(v: number): number {
  const [poor, mid, rich] = FERTILITY_GRADIENT;
  return v < 0.5 ? lerpColour(poor, mid, v * 2) : lerpColour(mid, rich, (v - 0.5) * 2);
}

export function lerpColour(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

/** Scales a colour's brightness by `f` (1 = unchanged). */
export function scaleColour(c: number, f: number): number {
  const r = Math.min(255, Math.round(((c >> 16) & 0xff) * f));
  const g = Math.min(255, Math.round(((c >> 8) & 0xff) * f));
  const b = Math.min(255, Math.round((c & 0xff) * f));
  return (r << 16) | (g << 8) | b;
}
