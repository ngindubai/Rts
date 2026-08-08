/** Terrain type ids stored per tile in a Uint8Array. */
export enum Terrain {
  Grass = 0,
  Meadow = 1,
  DryEarth = 2,
  Forest = 3,
  Rock = 4,
  Water = 5,
  Ford = 6,
  Marsh = 7,
  BerryThicket = 8,
  HuntingGround = 9,
}

export const TERRAIN_COUNT = 10;

/** Mineral deposit ids stored per tile in a second Uint8Array layer. */
export enum Deposit {
  None = 0,
  Stone = 1,
  Iron = 2,
  Gold = 3,
}
