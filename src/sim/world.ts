import { Deposit, Terrain } from './terrain';
import { TERRAIN_DATA } from '../data/terrainData';
import { GateState, MoatState, WallKind } from '../data/castleData';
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
  /** Castle walls: WallKind per tile. */
  walls: Uint8Array;
  /** Crenellation flags per wall tile. */
  crenellated: Uint8Array;
  /** Moat: none, designated, dug. */
  moat: Uint8Array;
  /** Traps: none, killing pit, pitch ditch. */
  traps: Uint8Array;
  /** Gate passage: not a gate, open to friendlies, locked. */
  gateState: Uint8Array;
  /** Ladder or siege tower set here, joining ground to wall top. */
  wallAccess: Uint8Array;
  /**
   * Connected component of the raw terrain, ignoring anything built.
   * Two tiles in different components can never be walked between, so
   * a path search across them is doomed and can be refused instantly.
   * Buildings and walls only ever subdivide a component further, so a
   * shared component is a hint, not a promise.
   */
  terrainComponent: Int32Array;
  /** False until the labelling has been computed for this terrain. */
  private componentsValid = false;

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
    this.walls = new Uint8Array(n);
    this.crenellated = new Uint8Array(n);
    this.moat = new Uint8Array(n);
    this.traps = new Uint8Array(n);
    this.gateState = new Uint8Array(n);
    this.wallAccess = new Uint8Array(n);
    this.terrainComponent = new Int32Array(n).fill(-1);
  }

  /**
   * Labels each walkable region of terrain. Called once after map
   * generation; the labelling never needs updating because building on
   * a tile can only split a region, never join two.
   */
  computeTerrainComponents(): void {
    const n = this.width * this.height;
    this.componentsValid = true;
    this.terrainComponent.fill(-1);
    let next = 0;
    const queue: number[] = [];
    for (let start = 0; start < n; start++) {
      if (this.terrainComponent[start] !== -1) continue;
      if (!TERRAIN_DATA[this.terrain[start] as Terrain].walkable) continue;
      const id = next++;
      this.terrainComponent[start] = id;
      queue.length = 0;
      queue.push(start);
      let head = 0;
      while (head < queue.length) {
        const i = queue[head++];
        const x = i % this.width;
        const y = (i / this.width) | 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;
            const j = ny * this.width + nx;
            if (this.terrainComponent[j] !== -1) continue;
            if (!TERRAIN_DATA[this.terrain[j] as Terrain].walkable) continue;
            this.terrainComponent[j] = id;
            queue.push(j);
          }
        }
      }
    }
  }

  /**
   * True when a walk between these tiles is outright impossible. Only
   * ever used to skip a doomed search, so when the labelling has not
   * been computed it answers no and the search proceeds as before.
   */
  separated(ax: number, ay: number, bx: number, by: number): boolean {
    if (!this.componentsValid) return false;
    if (!this.inBounds(ax, ay) || !this.inBounds(bx, by)) return true;
    const a = this.terrainComponent[this.idx(ax, ay)];
    const b = this.terrainComponent[this.idx(bx, by)];
    return a === -1 || b === -1 || a !== b;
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

  /**
   * Ground walkability for friendly villagers and carts: gates pass
   * them while unlocked. Hostile agents use isWalkableHostile.
   */
  isWalkable(x: number, y: number): boolean {
    const i = this.idx(x, y);
    if (!TERRAIN_DATA[this.terrainAt(x, y)].walkable) return false;
    if (this.moat[i] === MoatState.Dug) return false;
    const wall = this.walls[i] as WallKind;
    if (wall !== WallKind.None && wall !== WallKind.WoodenGate) return false;
    if (this.occupancy[i] !== 0) return this.gateState[i] === GateState.Open;
    return true;
  }

  /**
   * A wall top a soldier may stand on. Gates have no walk; solid wall
   * pieces and stairs do.
   */
  isWallWalk(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return false;
    const wall = this.walls[this.idx(x, y)] as WallKind;
    return wall === WallKind.Palisade || wall === WallKind.Stone || wall === WallKind.HighStone || wall === WallKind.Stairs;
  }

  /**
   * A tile where ground and wall top meet: the defender's own stairs,
   * or an attacker's ladder or siege tower propped against the wall.
   */
  isWallAccess(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return false;
    const i = this.idx(x, y);
    return this.walls[i] === WallKind.Stairs || this.wallAccess[i] === 1;
  }

  /** Walkability for raiders: every gate and wall bars them. */
  isWalkableHostile(x: number, y: number): boolean {
    const i = this.idx(x, y);
    if (!TERRAIN_DATA[this.terrainAt(x, y)].walkable) return false;
    if (this.moat[i] === MoatState.Dug) return false;
    if (this.walls[i] !== WallKind.None) return false;
    return this.occupancy[i] === 0;
  }

  isBuildable(x: number, y: number): boolean {
    return (
      TERRAIN_DATA[this.terrainAt(x, y)].buildable &&
      this.depositAt(x, y) === Deposit.None &&
      this.occupancy[this.idx(x, y)] === 0 &&
      this.plotReserved[this.idx(x, y)] === 0 &&
      this.fieldReserved[this.idx(x, y)] === 0 &&
      this.walls[this.idx(x, y)] === 0 &&
      this.moat[this.idx(x, y)] === 0 &&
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
    h.bytes(this.walls);
    h.bytes(this.crenellated);
    h.bytes(this.moat);
    h.bytes(this.traps);
    h.bytes(this.gateState);
    h.bytes(this.wallAccess);
  }
}
