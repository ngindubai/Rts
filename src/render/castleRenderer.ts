import { Container, Graphics } from 'pixi.js';
import { Simulation } from '../sim/simulation';
import { MoatState, TrapKind, WALL_DATA, WallKind } from '../data/castleData';
import { scaleColour } from '../data/palettes';
import { HALF_H, HALF_W, tileToScreen } from './iso';
import { tileHash } from '../sim/rng';

const CHUNK = 32;

/**
 * Walls, moats and traps drawn in y-sorted chunks so wall segments
 * overlap correctly. Chunks redraw only when their tiles change.
 */
export class CastleRenderer {
  readonly container = new Container();

  private chunks: Graphics[] = [];
  private chunksX: number;
  private chunksY: number;
  private dirty = new Set<number>();
  private drawnOnce = false;

  constructor(private readonly sim: Simulation) {
    const world = sim.world;
    this.chunksX = Math.ceil(world.width / CHUNK);
    this.chunksY = Math.ceil(world.height / CHUNK);
    for (let c = 0; c < this.chunksX * this.chunksY; c++) {
      const g = new Graphics();
      this.chunks.push(g);
      this.container.addChild(g);
    }
  }

  /** Call with the tile indices the sim changed this frame. */
  markTiles(indices: readonly number[]): void {
    for (const idx of indices) {
      const cx = ((idx % this.sim.world.width) / CHUNK) | 0;
      const cy = (idx / this.sim.world.width / CHUNK) | 0;
      this.dirty.add(cy * this.chunksX + cx);
    }
  }

  update(): void {
    if (!this.drawnOnce) {
      this.drawnOnce = true;
      for (let c = 0; c < this.chunks.length; c++) this.dirty.add(c);
    }
    if (this.dirty.size === 0) return;
    for (const c of this.dirty) this.drawChunk(c);
    this.dirty.clear();
  }

  private drawChunk(c: number): void {
    const g = this.chunks[c];
    g.clear();
    const world = this.sim.world;
    const x0 = (c % this.chunksX) * CHUNK;
    const y0 = ((c / this.chunksX) | 0) * CHUNK;
    const x1 = Math.min(world.width, x0 + CHUNK);
    const y1 = Math.min(world.height, y0 + CHUNK);
    // Painter's order: back rows first so walls overlap correctly.
    for (let ty = y0; ty < y1; ty++) {
      for (let tx = x0; tx < x1; tx++) {
        const i = world.idx(tx, ty);
        const moat = world.moat[i] as MoatState;
        if (moat !== MoatState.None) this.drawMoat(g, tx, ty, moat);
        const trap = world.traps[i] as TrapKind;
        if (trap !== TrapKind.None) this.drawTrap(g, tx, ty, trap);
        const wall = world.walls[i] as WallKind;
        if (wall !== WallKind.None) this.drawWall(g, tx, ty, wall, world.crenellated[i] === 1);
      }
    }
  }

  private drawMoat(g: Graphics, tx: number, ty: number, state: MoatState): void {
    const s = tileToScreen(tx, ty);
    if (state === MoatState.Dug) {
      // A sunken ditch: dark inner diamond with a lip.
      g.moveTo(s.x, s.y - HALF_H)
        .lineTo(s.x + HALF_W, s.y)
        .lineTo(s.x, s.y + HALF_H)
        .lineTo(s.x - HALF_W, s.y)
        .closePath()
        .fill(0x4a4238);
      g.moveTo(s.x, s.y - HALF_H * 0.5)
        .lineTo(s.x + HALF_W * 0.5, s.y + HALF_H * 0.2)
        .lineTo(s.x, s.y + HALF_H * 0.8)
        .lineTo(s.x - HALF_W * 0.5, s.y + HALF_H * 0.2)
        .closePath()
        .fill(0x2e2a24);
    } else {
      // Designated or being dug: hatched marker.
      g.moveTo(s.x, s.y - HALF_H)
        .lineTo(s.x + HALF_W, s.y)
        .lineTo(s.x, s.y + HALF_H)
        .lineTo(s.x - HALF_W, s.y)
        .closePath()
        .fill({ color: 0x6a5a44, alpha: state === MoatState.BeingDug ? 0.5 : 0.3 })
        .stroke({ color: 0x4a4238, width: 1.5, alpha: 0.7 });
    }
  }

  private drawTrap(g: Graphics, tx: number, ty: number, trap: TrapKind): void {
    const s = tileToScreen(tx, ty);
    if (trap === TrapKind.KillingPit) {
      // Concealed: only a faint disturbance in the ground.
      g.ellipse(s.x, s.y, HALF_W * 0.4, HALF_H * 0.4).fill({ color: 0x5a4a38, alpha: 0.45 });
      g.moveTo(s.x - 6, s.y - 2).lineTo(s.x + 6, s.y + 2).stroke({ color: 0x6a5a44, width: 1, alpha: 0.6 });
    } else {
      g.moveTo(s.x, s.y - HALF_H * 0.7)
        .lineTo(s.x + HALF_W * 0.7, s.y)
        .lineTo(s.x, s.y + HALF_H * 0.7)
        .lineTo(s.x - HALF_W * 0.7, s.y)
        .closePath()
        .fill({ color: 0x2f2b28, alpha: 0.85 });
    }
  }

  private drawWall(g: Graphics, tx: number, ty: number, kind: WallKind, crenellated: boolean): void {
    const def = WALL_DATA[kind]!;
    const s = tileToScreen(tx, ty);
    const h = def.height;
    const isWood = kind === WallKind.Palisade || kind === WallKind.WoodenGate;
    const base = isWood ? 0x8a6a45 : 0xa8a8b0;
    const jitter = 0.95 + (tileHash(tx, ty, 33) % 100) / 1000;
    const top = scaleColour(base, 1.0 * jitter);
    const left = scaleColour(base, 0.8 * jitter);
    const right = scaleColour(base, 0.6 * jitter);

    if (kind === WallKind.Stairs) {
      // A flight of steps climbing to the wall top.
      for (let step = 0; step < 4; step++) {
        const y = s.y - step * 3;
        g.moveTo(s.x - HALF_W * 0.6, y)
          .lineTo(s.x, y - HALF_H * 0.6)
          .lineTo(s.x + HALF_W * 0.6, y)
          .lineTo(s.x, y + HALF_H * 0.6)
          .closePath()
          .fill(scaleColour(base, 0.7 + step * 0.06));
      }
      return;
    }

    // Ground shadow.
    g.moveTo(s.x, s.y - HALF_H + 3)
      .lineTo(s.x + HALF_W, s.y + 3)
      .lineTo(s.x, s.y + HALF_H + 4)
      .lineTo(s.x - HALF_W, s.y + 3)
      .closePath()
      .fill({ color: 0x000000, alpha: 0.2 });

    // Two visible faces plus the walk on top.
    g.moveTo(s.x - HALF_W, s.y)
      .lineTo(s.x, s.y + HALF_H)
      .lineTo(s.x, s.y + HALF_H - h)
      .lineTo(s.x - HALF_W, s.y - h)
      .closePath()
      .fill(left);
    g.moveTo(s.x + HALF_W, s.y)
      .lineTo(s.x, s.y + HALF_H)
      .lineTo(s.x, s.y + HALF_H - h)
      .lineTo(s.x + HALF_W, s.y - h)
      .closePath()
      .fill(right);
    g.moveTo(s.x, s.y - HALF_H - h)
      .lineTo(s.x + HALF_W, s.y - h)
      .lineTo(s.x, s.y + HALF_H - h)
      .lineTo(s.x - HALF_W, s.y - h)
      .closePath()
      .fill(top);

    if (kind === WallKind.WoodenGate) {
      // A dark opening with planked doors.
      g.rect(s.x - 8, s.y - h + 2, 16, h - 2).fill(0x4a3a28);
      g.moveTo(s.x, s.y - h + 2).lineTo(s.x, s.y).stroke({ color: 0x2e2419, width: 1.5 });
      return;
    }

    if (crenellated) {
      // Merlons along the two outward-facing top edges.
      for (let m = -1; m <= 1; m++) {
        const mx = s.x + m * HALF_W * 0.5;
        const my = s.y - h + m * HALF_H * 0.5;
        g.rect(mx - 4, my - HALF_H * 0.5 - 5, 8, 6).fill(scaleColour(base, 1.05));
      }
    }
    if (isWood) {
      // Palisade stakes read as vertical strokes.
      for (let p = -1; p <= 1; p++) {
        g.moveTo(s.x + p * 9, s.y + HALF_H * 0.4)
          .lineTo(s.x + p * 9, s.y - h + 2)
          .stroke({ color: scaleColour(base, 0.55), width: 1.5, alpha: 0.8 });
      }
    } else {
      // Stone courses.
      g.moveTo(s.x - HALF_W, s.y - h * 0.45)
        .lineTo(s.x, s.y + HALF_H - h * 0.45)
        .lineTo(s.x + HALF_W, s.y - h * 0.45)
        .stroke({ color: scaleColour(base, 0.72), width: 1, alpha: 0.8 });
    }
  }
}
