import { World, RoadKind } from './world';
import { TERRAIN_DATA } from '../data/terrainData';
import { Terrain } from './terrain';
import { ROAD_SPEED } from '../data/economyData';
import { PathNode } from './entities';

/**
 * Grid A* with octile movement. Costs reflect movement speed so paths
 * prefer roads and avoid marsh. Diagonal steps require both adjacent
 * orthogonal tiles to be walkable, so paths never clip corners.
 * Hierarchical clustering can be added later if profiles demand it.
 */

const STRAIGHT = 10;
const DIAGONAL = 14;
/** Abort threshold so a fully blocked search cannot hang the sim. */
const MAX_EXPANSIONS = 20000;

/** Cost multiplier for entering a tile; lower is faster. */
function tileCostMult(world: World, idx: number): number {
  const terr = world.terrain[idx] as Terrain;
  const move = TERRAIN_DATA[terr].moveMult;
  if (move <= 0) return Infinity;
  let mult = 1 / move;
  const road = world.roads[idx] as RoadKind;
  if (road === RoadKind.Dirt) mult /= ROAD_SPEED.dirt;
  else if (road === RoadKind.Cobbled) mult /= ROAD_SPEED.cobbled;
  return mult;
}

export interface PathOptions {
  /** Hostile agents cannot pass gates and are barred by all walls. */
  hostile?: boolean;
  /**
   * Garrison movement: soldiers may also walk the wall tops, but may
   * only step between the ground and the wall at a stairs tile, or
   * where a ladder or siege tower has been set against the wall.
   */
  garrison?: boolean;
}

function walkable(world: World, x: number, y: number, opts: NormalisedOptions): boolean {
  if (!world.inBounds(x, y)) return false;
  if (opts.garrison && world.isWallWalk(x, y)) return true;
  return opts.hostile ? world.isWalkableHostile(x, y) : world.isWalkable(x, y);
}

interface NormalisedOptions {
  hostile: boolean;
  garrison: boolean;
}

/**
 * Ground and wall top are separate surfaces. A garrison may only cross
 * between them where the wall itself provides a way up (stairs, a
 * gatehouse) or where the attacker has set one (a ladder or tower).
 */
function transitionAllowed(world: World, fromX: number, fromY: number, toX: number, toY: number, opts: NormalisedOptions): boolean {
  if (!opts.garrison) return true;
  const fromWall = world.isWallWalk(fromX, fromY);
  const toWall = world.isWallWalk(toX, toY);
  if (fromWall === toWall) return true;
  return world.isWallAccess(fromX, fromY) || world.isWallAccess(toX, toY);
}

class MinHeap {
  private keys: number[] = [];
  private costs: number[] = [];

  get size(): number {
    return this.keys.length;
  }

  push(key: number, cost: number): void {
    this.keys.push(key);
    this.costs.push(cost);
    let i = this.keys.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.costs[parent] <= this.costs[i]) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.keys[0];
    const lastKey = this.keys.pop()!;
    const lastCost = this.costs.pop()!;
    if (this.keys.length > 0) {
      this.keys[0] = lastKey;
      this.costs[0] = lastCost;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < this.costs.length && this.costs[l] < this.costs[smallest]) smallest = l;
        if (r < this.costs.length && this.costs[r] < this.costs[smallest]) smallest = r;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }

  private swap(a: number, b: number): void {
    [this.keys[a], this.keys[b]] = [this.keys[b], this.keys[a]];
    [this.costs[a], this.costs[b]] = [this.costs[b], this.costs[a]];
  }
}

function octile(dx: number, dy: number): number {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  return STRAIGHT * Math.max(ax, ay) + (DIAGONAL - STRAIGHT) * Math.min(ax, ay);
}

/**
 * Finds a path between tile centres, or null when unreachable. The
 * result excludes the start tile and includes the target.
 */
export function findPath(world: World, sx: number, sy: number, tx: number, ty: number, opts?: PathOptions): PathNode[] | null {
  const o: NormalisedOptions = { hostile: opts?.hostile ?? false, garrison: opts?.garrison ?? false };
  if (!walkable(world, tx, ty, o)) return null;
  if (sx === tx && sy === ty) return [];
  // Refuse a search across a mountain or a river outright rather than
  // spending the whole expansion budget proving it cannot be done.
  if (world.separated(sx, sy, tx, ty)) return null;
  const w = world.width;
  const startIdx = sy * w + sx;
  const targetIdx = ty * w + tx;

  const gScore = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const open = new MinHeap();
  gScore.set(startIdx, 0);
  open.push(startIdx, octile(tx - sx, ty - sy));

  let expansions = 0;
  while (open.size > 0) {
    const current = open.pop();
    if (current === targetIdx) {
      const path: PathNode[] = [];
      let node = targetIdx;
      while (node !== startIdx) {
        path.push({ x: node % w, y: (node / w) | 0 });
        node = cameFrom.get(node)!;
      }
      path.reverse();
      return path;
    }
    if (++expansions > MAX_EXPANSIONS) return null;

    const cx = current % w;
    const cy = (current / w) | 0;
    const g = gScore.get(current)!;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (!walkable(world, nx, ny, o)) continue;
        if (dx !== 0 && dy !== 0 && (!walkable(world, cx + dx, cy, o) || !walkable(world, cx, cy + dy, o))) continue;
        if (!transitionAllowed(world, cx, cy, nx, ny, o)) continue;
        const nIdx = ny * w + nx;
        const stepBase = dx !== 0 && dy !== 0 ? DIAGONAL : STRAIGHT;
        const tentative = g + stepBase * tileCostMult(world, nIdx);
        const known = gScore.get(nIdx);
        if (known === undefined || tentative < known) {
          gScore.set(nIdx, tentative);
          cameFrom.set(nIdx, current);
          open.push(nIdx, tentative + octile(tx - nx, ty - ny));
        }
      }
    }
  }
  return null;
}

/**
 * Walkable tiles ringing a building footprint, nearest to (fromX,
 * fromY) first. Used to path "to" a building.
 */
export function adjacentTiles(
  world: World,
  x: number,
  y: number,
  w: number,
  h: number,
  fromX: number,
  fromY: number,
  opts?: PathOptions,
): PathNode[] {
  const o: NormalisedOptions = { hostile: opts?.hostile ?? false, garrison: opts?.garrison ?? false };
  const result: PathNode[] = [];
  for (let ty = y - 1; ty <= y + h; ty++) {
    for (let tx = x - 1; tx <= x + w; tx++) {
      const onEdge = tx === x - 1 || tx === x + w || ty === y - 1 || ty === y + h;
      if (!onEdge) continue;
      if (walkable(world, tx, ty, o)) result.push({ x: tx, y: ty });
    }
  }
  result.sort((a, b) => {
    const da = Math.abs(a.x - fromX) + Math.abs(a.y - fromY);
    const db = Math.abs(b.x - fromX) + Math.abs(b.y - fromY);
    return da - db || a.y - b.y || a.x - b.x;
  });
  return result;
}

/** True when a tile touches the rectangle (including diagonals). */
export function isAdjacentTo(px: number, py: number, x: number, y: number, w: number, h: number): boolean {
  return px >= x - 1 && px <= x + w && py >= y - 1 && py <= y + h && !(px >= x && px < x + w && py >= y && py < y + h);
}
