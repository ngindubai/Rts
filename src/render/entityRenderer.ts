import { Container, Graphics } from 'pixi.js';
import { Simulation } from '../sim/simulation';
import { Building } from '../sim/entities';
import { BUILDING_DATA, BuildingType } from '../data/buildingData';
import { GOOD_LIST, GOODS } from '../data/goodsData';
import { stockGet } from '../sim/entities';
import { scaleColour } from '../data/palettes';
import { HALF_H, tileToScreen } from './iso';
import { materialsComplete } from '../sim/systems/jobs';

/**
 * Placeholder-quality building and villager rendering: layered iso
 * shapes with baked shading, replaced by the sprite pipeline in the art
 * pass. Buildings redraw only when their state changes; people redraw
 * every frame with interpolation.
 */
export class EntityRenderer {
  readonly container = new Container();

  private plotLayer = new Graphics();
  private buildingLayer = new Container();
  private peopleLayer = new Graphics();
  private buildingSprites = new Map<number, { g: Graphics; stateKey: string }>();

  constructor(private readonly sim: Simulation) {
    this.container.addChild(this.plotLayer);
    this.container.addChild(this.buildingLayer);
    this.container.addChild(this.peopleLayer);
  }

  /** alpha: interpolation between the previous and current sim tick. */
  update(alpha: number): void {
    this.drawPlots();
    this.syncBuildings();
    this.drawPeople(alpha);
  }

  private drawPlots(): void {
    const g = this.plotLayer;
    g.clear();
    for (const plot of this.sim.plots.values()) {
      const corners = [
        tileToScreen(plot.x - 0.5, plot.y - 0.5),
        tileToScreen(plot.x + plot.w - 0.5, plot.y - 0.5),
        tileToScreen(plot.x + plot.w - 0.5, plot.y + plot.h - 0.5),
        tileToScreen(plot.x - 0.5, plot.y + plot.h - 0.5),
      ];
      g.moveTo(corners[0].x, corners[0].y)
        .lineTo(corners[1].x, corners[1].y)
        .lineTo(corners[2].x, corners[2].y)
        .lineTo(corners[3].x, corners[3].y)
        .closePath()
        .fill({ color: 0xd8c07a, alpha: 0.14 })
        .stroke({ color: 0x8a744a, width: 2, alpha: 0.6 });
    }
  }

  private syncBuildings(): void {
    // Remove sprites for demolished buildings.
    for (const [id, sprite] of this.buildingSprites) {
      if (!this.sim.buildings.has(id)) {
        sprite.g.destroy();
        this.buildingLayer.removeChild(sprite.g);
        this.buildingSprites.delete(id);
      }
    }
    for (const b of this.sim.buildings.values()) {
      const def = BUILDING_DATA[b.type];
      const progress = b.built ? 1 : 1 - b.buildTicksLeft / (def.buildSeconds * 20);
      const stateKey = `${b.built ? 'b' : materialsComplete(b) ? 'c' : 'w'}:${progress.toFixed(2)}:${JSON.stringify(b.stock)}`;
      let sprite = this.buildingSprites.get(b.id);
      if (!sprite) {
        sprite = { g: new Graphics(), stateKey: '' };
        this.buildingSprites.set(b.id, sprite);
        this.buildingLayer.addChild(sprite.g);
      }
      if (sprite.stateKey !== stateKey) {
        sprite.stateKey = stateKey;
        this.drawBuilding(sprite.g, b);
      }
    }
  }

  private drawBuilding(g: Graphics, b: Building): void {
    g.clear();
    const def = BUILDING_DATA[b.type];
    const base = [
      tileToScreen(b.x - 0.5, b.y - 0.5),
      tileToScreen(b.x + b.w - 0.5, b.y - 0.5),
      tileToScreen(b.x + b.w - 0.5, b.y + b.h - 0.5),
      tileToScreen(b.x - 0.5, b.y + b.h - 0.5),
    ];
    if (!b.built) {
      // Construction site: cleared ground, corner posts, progress bar.
      g.moveTo(base[0].x, base[0].y)
        .lineTo(base[1].x, base[1].y)
        .lineTo(base[2].x, base[2].y)
        .lineTo(base[3].x, base[3].y)
        .closePath()
        .fill(0x9a8a6a)
        .stroke({ color: 0x6e5a40, width: 2 });
      for (const c of base) {
        g.rect(c.x - 2, c.y - 10, 4, 10).fill(0x7a6248);
      }
      const progress = 1 - b.buildTicksLeft / (def.buildSeconds * 20);
      const mid = tileToScreen(b.x + b.w / 2 - 0.5, b.y + b.h / 2 - 0.5);
      const top = mid.y - HALF_H * (b.w + b.h) * 0.5 - 8;
      g.rect(mid.x - 20, top, 40, 5).fill(0x2a241d);
      const shown = materialsComplete(b) ? progress : 0;
      if (shown > 0) g.rect(mid.x - 19, top + 1, 38 * shown, 3).fill(0xd8b13c);
      else g.rect(mid.x - 19, top + 1, 38 * 0.15, 3).fill(0x9c5f43);
      return;
    }

    if (b.type === BuildingType.Stockpile) {
      this.drawStockpile(g, b, base);
      return;
    }

    // Built: extruded walls with a roof, north-west light.
    const height = 14 + Math.min(b.w, b.h) * 3;
    const wallL = scaleColour(def.colour, 0.82);
    const wallR = scaleColour(def.colour, 0.62);
    const roofT = def.roofColour;
    const lift = (p: { x: number; y: number }) => ({ x: p.x, y: p.y - height });
    const t0 = lift(base[0]);
    const t1 = lift(base[1]);
    const t2 = lift(base[2]);
    const t3 = lift(base[3]);
    // Ground shadow.
    g.moveTo(base[0].x, base[0].y + 3)
      .lineTo(base[1].x + 6, base[1].y + 3)
      .lineTo(base[2].x, base[2].y + 8)
      .lineTo(base[3].x - 6, base[3].y + 3)
      .closePath()
      .fill({ color: 0x000000, alpha: 0.18 });
    // South-east wall (right, darker).
    g.moveTo(t1.x, t1.y).lineTo(base[1].x, base[1].y).lineTo(base[2].x, base[2].y).lineTo(t2.x, t2.y).closePath().fill(wallR);
    // South-west wall (left, lighter).
    g.moveTo(t3.x, t3.y).lineTo(base[3].x, base[3].y).lineTo(base[2].x, base[2].y).lineTo(t2.x, t2.y).closePath().fill(wallL);
    // Roof.
    g.moveTo(t0.x, t0.y).lineTo(t1.x, t1.y).lineTo(t2.x, t2.y).lineTo(t3.x, t3.y).closePath().fill(roofT);
    g.moveTo(t0.x, t0.y)
      .lineTo(t1.x, t1.y)
      .lineTo(t2.x, t2.y)
      .lineTo(t3.x, t3.y)
      .closePath()
      .stroke({ color: scaleColour(roofT, 0.7), width: 1.5 });

    // Stored goods markers on storage and production buffers.
    let slot = 0;
    for (const good of GOOD_LIST) {
      if (stockGet(b.stock, good) <= 0) continue;
      const mid = tileToScreen(b.x + b.w / 2 - 0.5, b.y + b.h / 2 - 0.5);
      g.circle(mid.x - 12 + slot * 8, mid.y - height - 6, 3).fill(GOODS[good].colour);
      slot++;
    }
  }

  /** Open-air platform with visible stacks of stored goods. */
  private drawStockpile(g: Graphics, b: Building, base: Array<{ x: number; y: number }>): void {
    g.moveTo(base[0].x, base[0].y)
      .lineTo(base[1].x, base[1].y)
      .lineTo(base[2].x, base[2].y)
      .lineTo(base[3].x, base[3].y)
      .closePath()
      .fill(0xb09a74)
      .stroke({ color: 0x7a6a4e, width: 2 });
    // Corner posts.
    for (const c of base) g.rect(c.x - 1.5, c.y - 8, 3, 8).fill(0x6e5a40);
    // Goods stacks laid out on the platform, one row per good.
    let row = 0;
    for (const good of GOOD_LIST) {
      const qty = stockGet(b.stock, good);
      if (qty <= 0) continue;
      const stacks = Math.min(6, Math.ceil(qty / 5));
      for (let s = 0; s < stacks; s++) {
        const t = tileToScreen(b.x + 0.35 + s * 0.4 - 0.5, b.y + 0.5 + row * 0.8 - 0.5);
        g.ellipse(t.x, t.y + 1, 6, 3).fill({ color: 0x000000, alpha: 0.15 });
        g.rect(t.x - 5, t.y - 7, 10, 8).fill(GOODS[good].colour);
        g.rect(t.x - 5, t.y - 7, 10, 3).fill(scaleColour(GOODS[good].colour, 1.25));
      }
      row++;
    }
  }

  private drawPeople(alpha: number): void {
    const g = this.peopleLayer;
    g.clear();
    for (const p of this.sim.people.values()) {
      const ix = p.px + (p.x - p.px) * alpha;
      const iy = p.py + (p.y - p.py) * alpha;
      const s = tileToScreen(ix, iy);
      // Shadow, body, head.
      g.ellipse(s.x, s.y + 2, 5, 2.4).fill({ color: 0x000000, alpha: 0.25 });
      g.ellipse(s.x, s.y - 4, 3.4, 5).fill(0x6b4f3a);
      g.circle(s.x, s.y - 11, 2.6).fill(0xd8b08a);
      if (p.carrying !== null) {
        g.circle(s.x + 4, s.y - 8, 2.4).fill(GOODS[p.carrying].colour);
      }
    }
  }
}
