import { Deposit, Terrain } from './terrain';
import { TERRAIN_DATA } from '../data/terrainData';
import { StateHasher } from './hash';

export enum RoadKind {
  None = 0,
  Dirt = 1,
  Cobbled = 2,
}

/**
 * The whole tile-level world state. All layers are flat typed arrays
 * indexed by y * width + x, kept renderer-agnostic.
 */
export class World {
  readonly width: number;
  readonly height: number;

  terrain: Uint8Array;
  deposit: Uint8Array;
  /** Remaining units of stone or ore in a deposit tile. */
  depositAmount: Uint16Array;
  /** Remaining trees on forest tiles (0 to 100). */
  trees: Uint8Array;
  /** Per-crop soil fertility, 0 to 1. */
  fertilityGrain: Float32Array;
  fertilityVegetable: Float32Array;
  fertilityFlax: Float32Array;
  /** Road layer, RoadKind per tile. */
  roads: Uint8Array;
  /** Foot-traffic counter; heavy use wears a dirt path. */
  traffic: Uint16Array;
  /** Building id + 1 occupying each tile, 0 when free. */
  occupancy: Uint32Array;
  /** Plot id + 1 reserving each tile (house and yard), 0 when free. */
  plotReserved: Uint32Array;
  /** Field id + 1 covering each tile, 0 when free. Fields stay walkable. */
  fieldReserved: Uint32Array;

  /**
   * Tiles whose appearance changed this frame, for the renderer to
   * drain. Plain indices, never read by the sim, excluded from hashes.
   */
  changedTiles: number[] = [];

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    const n = width * height;
    this.terrain = new Uint8Array(n);
    this.deposit = new Uint8Array(n);
    this.depositAmount = new Uint16Array(n);
    this.trees = new Uint8Array(n);
    this.fertilityGrain = new Float32Array(n);
    this.fertilityVegetable = new Float32Array(n);
    this.fertilityFlax = new Float32Array(n);
    this.roads = new Uint8Array(n);
    this.traffic = new Uint16Array(n);
    this.occupancy = new Uint32Array(n);
    this.plotReserved = new Uint32Array(n);
    this.fieldReserved = new Uint32Array(n);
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
    return TERRAIN_DATA[this.terrainAt(x, y)].walkable && this.occupancy[this.idx(x, y)] === 0;
  }

  isBuildable(x: number, y: number): boolean {
    return (
      TERRAIN_DATA[this.terrainAt(x, y)].buildable &&
      this.depositAt(x, y) === Deposit.None &&
      this.occupancy[this.idx(x, y)] === 0 &&
      this.plotReserved[this.idx(x, y)] === 0 &&
      this.fieldReserved[this.idx(x, y)] === 0 &&
      this.roads[this.idx(x, y)] === RoadKind.None
    );
  }

  roadAt(x: number, y: number): RoadKind {
    return this.roads[this.idx(x, y)] as RoadKind;
  }

  markChanged(idx: number): void {
    this.changedTiles.push(idx);
  }

  hashInto(h: StateHasher): void {
    h.u32(this.width).u32(this.height);
    h.bytes(this.terrain);
    h.bytes(this.deposit);
    h.u16Array(this.depositAmount);
    h.bytes(this.trees);
    h.f32Array(this.fertilityGrain);
    h.f32Array(this.fertilityVegetable);
    h.f32Array(this.fertilityFlax);
    h.bytes(this.roads);
    h.u16Array(this.traffic);
  }
}
