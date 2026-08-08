import { Container, Graphics } from 'pixi.js';
import { RoadKind, World } from '../sim/world';
import { Deposit, Terrain } from '../sim/terrain';
import { Season } from '../sim/calendar';
import { DEPOSIT_COLOURS, fertilityColour, scaleColour, terrainColour } from '../data/palettes';
import { tileHash } from '../sim/rng';
import { HALF_H, HALF_W, tileToScreen } from './iso';

export type OverlayMode = 'none' | 'grain' | 'vegetable' | 'flax';
export const OVERLAY_MODES: OverlayMode[] = ['none', 'grain', 'vegetable', 'flax'];

const CHUNK = 32;

/**
 * Draws the tile map as chunked Graphics, redrawn only when the season
 * or overlay changes. Chunks outside the view are culled each frame.
 */
export class TerrainRenderer {
  readonly container = new Container();

  private chunks: Graphics[] = [];
  private chunksX: number;
  private chunksY: number;
  private drawnSeason: Season | null = null;
  private drawnOverlay: OverlayMode = 'none';

  overlay: OverlayMode = 'none';

  constructor(private readonly world: World) {
    this.chunksX = Math.ceil(world.width / CHUNK);
    this.chunksY = Math.ceil(world.height / CHUNK);
    for (let cy = 0; cy < this.chunksY; cy++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        const g = new Graphics();
        this.chunks.push(g);
        this.container.addChild(g);
      }
    }
  }

  /**
   * Redraws chunks if the season, overlay or any tile changed, then
   * culls. `changed` is the sim's dirty-tile list for this frame.
   */
  update(
    season: Season,
    changed: readonly number[],
    viewLeft: number,
    viewTop: number,
    viewRight: number,
    viewBottom: number,
  ): void {
    if (season !== this.drawnSeason || this.overlay !== this.drawnOverlay) {
      this.drawnSeason = season;
      this.drawnOverlay = this.overlay;
      for (let cy = 0; cy < this.chunksY; cy++) {
        for (let cx = 0; cx < this.chunksX; cx++) {
          this.drawChunk(this.chunks[cy * this.chunksX + cx], cx, cy, season);
        }
      }
    } else if (changed.length > 0) {
      const dirty = new Set<number>();
      for (const idx of changed) {
        const cx = ((idx % this.world.width) / CHUNK) | 0;
        const cy = (idx / this.world.width / CHUNK) | 0;
        dirty.add(cy * this.chunksX + cx);
      }
      for (const c of dirty) {
        this.drawChunk(this.chunks[c], c % this.chunksX, (c / this.chunksX) | 0, season);
      }
    }
    this.cull(viewLeft, viewTop, viewRight, viewBottom);
  }

  /** Forces a redraw next update, e.g. after debug terrain painting. */
  invalidate(): void {
    this.drawnSeason = null;
  }

  private cull(left: number, top: number, right: number, bottom: number): void {
    for (let cy = 0; cy < this.chunksY; cy++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        const chunk = this.chunks[cy * this.chunksX + cx];
        // Conservative bounds of the chunk's diamond footprint.
        const x0 = cx * CHUNK;
        const y0 = cy * CHUNK;
        const x1 = Math.min(this.world.width, x0 + CHUNK) - 1;
        const y1 = Math.min(this.world.height, y0 + CHUNK) - 1;
        const minX = tileToScreen(x0, y1).x - HALF_W;
        const maxX = tileToScreen(x1, y0).x + HALF_W;
        const minY = tileToScreen(x0, y0).y - HALF_H;
        const maxY = tileToScreen(x1, y1).y + HALF_H;
        chunk.visible = maxX >= left && minX <= right && maxY >= top && minY <= bottom;
      }
    }
  }

  private drawChunk(g: Graphics, cx: number, cy: number, season: Season): void {
    g.clear();
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    const x1 = Math.min(this.world.width, x0 + CHUNK);
    const y1 = Math.min(this.world.height, y0 + CHUNK);
    for (let ty = y0; ty < y1; ty++) {
      for (let tx = x0; tx < x1; tx++) {
        const i = this.world.idx(tx, ty);
        const terr = this.world.terrain[i] as Terrain;
        let colour = terrainColour(terr, season);
        // Subtle deterministic per-tile brightness variation so large
        // fields of one terrain do not read as flat plastic.
        const jitter = 0.96 + (tileHash(tx, ty, 5) % 100) / 1250;
        colour = scaleColour(colour, jitter);

        if (this.overlay !== 'none' && terr !== Terrain.Water && terr !== Terrain.Rock && terr !== Terrain.Ford) {
          const layer =
            this.overlay === 'grain'
              ? this.world.fertilityGrain
              : this.overlay === 'vegetable'
                ? this.world.fertilityVegetable
                : this.world.fertilityFlax;
          const fert = fertilityColour(layer[i]);
          colour = blend(colour, fert, 0.55);
        }

        const { x: sx, y: sy } = tileToScreen(tx, ty);
        g.moveTo(sx, sy - HALF_H)
          .lineTo(sx + HALF_W, sy)
          .lineTo(sx, sy + HALF_H)
          .lineTo(sx - HALF_W, sy)
          .closePath()
          .fill(colour);

        const road = this.world.roads[i] as RoadKind;
        if (road !== RoadKind.None) {
          // Full-tile fill so streets read as continuous, with a hint
          // of the ground colour kept at the tile rim.
          const roadColour = road === RoadKind.Dirt ? 0xa58a5f : 0x9aa0a8;
          g.moveTo(sx, sy - HALF_H)
            .lineTo(sx + HALF_W, sy)
            .lineTo(sx, sy + HALF_H)
            .lineTo(sx - HALF_W, sy)
            .closePath()
            .fill(scaleColour(roadColour, jitter));
          if (road === RoadKind.Cobbled) {
            g.circle(sx - 8, sy - 2, 1.5).fill(0x81868e);
            g.circle(sx + 6, sy + 3, 1.5).fill(0x81868e);
            g.circle(sx + 2, sy - 5, 1.5).fill(0x81868e);
          }
        }

        const dep = this.world.deposit[i] as Deposit;
        if (dep !== Deposit.None) {
          const depColour =
            dep === Deposit.Stone ? DEPOSIT_COLOURS.stone : dep === Deposit.Iron ? DEPOSIT_COLOURS.iron : DEPOSIT_COLOURS.gold;
          g.moveTo(sx, sy - HALF_H * 0.45)
            .lineTo(sx + HALF_W * 0.45, sy)
            .lineTo(sx, sy + HALF_H * 0.45)
            .lineTo(sx - HALF_W * 0.45, sy)
            .closePath()
            .fill(depColour);
        } else if (terr === Terrain.Forest && this.world.trees[i] > 0) {
          // Simple tree marker until the sprite pipeline lands.
          const shade = scaleColour(terrainColour(Terrain.Forest, season), 0.72);
          g.circle(sx, sy - 4, 5 + (tileHash(tx, ty, 9) % 3)).fill(shade);
        } else if (terr === Terrain.BerryThicket) {
          g.circle(sx - 6, sy, 2).fill(0xa04a70);
          g.circle(sx + 5, sy - 3, 2).fill(0xa04a70);
        }
      }
    }
  }
}

function blend(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  return (
    (Math.round(ar + (br - ar) * t) << 16) |
    (Math.round(ag + (bg - ag) * t) << 8) |
    Math.round(ab + (bb - ab) * t)
  );
}
