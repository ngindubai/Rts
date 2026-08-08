/** Isometric 2:1 projection helpers. */

export const TILE_W = 64;
export const TILE_H = 32;
export const HALF_W = TILE_W / 2;
export const HALF_H = TILE_H / 2;

/** Tile coordinates to screen-space centre of the tile diamond. */
export function tileToScreen(tx: number, ty: number): { x: number; y: number } {
  return { x: (tx - ty) * HALF_W, y: (tx + ty) * HALF_H };
}

/** Screen-space point to (fractional) tile coordinates. */
export function screenToTile(sx: number, sy: number): { x: number; y: number } {
  return { x: sy / TILE_H + sx / TILE_W, y: sy / TILE_H - sx / TILE_W };
}
