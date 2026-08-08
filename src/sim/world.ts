import { Deposit, Terrain } from './terrain';
import { TERRAIN_DATA } from '../data/terrainData';
import { StateHasher } from './hash';

/**
 * The whole tile-level world state. All layers are flat typed arrays
 * indexed by y * width + x, kept renderer-agnostic.
 */
export class World {
  readonly width: number;
  readonly height: number;

  terrain: Uint8Array;
  deposit: Uint8Array;
  /** Remaining trees on forest tiles (0 to 100). */
  trees: Uint8Array;
  /** Per-crop soil fertility, 0 to 1. */
  fertilityGrain: Float32Array;
  fertilityVegetable: Float32Array;
  fertilityFlax: Float32Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    const n = width * height;
    this.terrain = new Uint8Array(n);
    this.deposit = new Uint8Array(n);
    this.trees = new Uint8Array(n);
    this.fertilityGrain = new Float32Array(n);
    this.fertilityVegetable = new Float32Array(n);
    this.fertilityFlax = new Float32Array(n);
  }

  idx(x: number, y: number): number {
    return y * this.width + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  terrainAt(x: number, y: number): Terrain {
    return this.terrain[this.idx(x, y)] as Terrain;
  }

  depositAt(x: number, y: number): Deposit {
    return this.deposit[this.idx(x, y)] as Deposit;
  }

  isWalkable(x: number, y: number): boolean {
    return TERRAIN_DATA[this.terrainAt(x, y)].walkable;
  }

  isBuildable(x: number, y: number): boolean {
    return TERRAIN_DATA[this.terrainAt(x, y)].buildable && this.depositAt(x, y) === Deposit.None;
  }

  hashInto(h: StateHasher): void {
    h.u32(this.width).u32(this.height);
    h.bytes(this.terrain);
    h.bytes(this.deposit);
    h.bytes(this.trees);
    h.f32Array(this.fertilityGrain);
    h.f32Array(this.fertilityVegetable);
    h.f32Array(this.fertilityFlax);
  }
}
