import { Container, Graphics } from 'pixi.js';
import { Simulation } from '../sim/simulation';
import { Building, Field } from '../sim/entities';
import { BUILDING_DATA, BuildingType } from '../data/buildingData';
import { GOOD_LIST, GOODS } from '../data/goodsData';
import { stockGet } from '../sim/entities';
import { scaleColour } from '../data/palettes';
import { PERSONALITIES } from '../data/aiData';
import { HALF_H, HALF_W, tileToScreen } from './iso';
import { materialsComplete } from '../sim/systems/jobs';
import { CROPS, Crop } from '../data/cropsData';
import { ploughTicksNeeded } from '../sim/systems/farming';
import { tileHash } from '../sim/rng';

/** Castle structures stand well above the roofline of a house. */
const TOWER_HEIGHTS: Partial<Record<BuildingType, number>> = {
  [BuildingType.LookoutTower]: 46,
  [BuildingType.DefenceTurret]: 40,
  [BuildingType.SquareTower]: 58,
  [BuildingType.RoundTower]: 64,
  [BuildingType.SmallGatehouse]: 34,
  [BuildingType.LargeGatehouse]: 42,
  [BuildingType.Brazier]: 10,
};

/**
 * Placeholder-quality building and villager rendering: layered iso
 * shapes with baked shading, replaced by the sprite pipeline in the art
 * pass. Buildings redraw only when their state changes; people redraw
 * every frame with interpolation.
 */
export class EntityRenderer {
  readonly container = new Container();

  private fieldLayer = new Container();
  private plotLayer = new Graphics();
  private buildingLayer = new Container();
  private peopleLayer = new Graphics();
  private buildingSprites = new Map<number, { g: Graphics; stateKey: string }>();
  private fieldSprites = new Map<number, { g: Graphics; stateKey: string }>();

  constructor(private readonly sim: Simulation) {
    this.buildingLayer.sortableChildren = true;
    this.container.addChild(this.fieldLayer);
    this.container.addChild(this.plotLayer);
    this.container.addChild(this.buildingLayer);
    this.container.addChild(this.peopleLayer);
  }

  /** alpha: interpolation between the previous and current sim tick. */
  update(alpha: number): void {
    this.syncFields();
    this.drawPlots();
    this.syncBuildings();
    this.drawPeople(alpha);
  }

  private syncFields(): void {
    for (const [id, sprite] of this.fieldSprites) {
      if (!this.sim.fields.has(id)) {
        sprite.g.destroy();
        this.fieldLayer.removeChild(sprite.g);
        this.fieldSprites.delete(id);
      }
    }
    for (const f of this.sim.fields.values()) {
      const progressBand = f.phase === 'ploughing' ? Math.floor((f.workDone / ploughTicksNeeded(f)) * 8) : 0;
      const stateKey = `${f.phase}:${f.rotation[f.slotIndex]}:${progressBand}:${this.sim.calendar.season}`;
      let sprite = this.fieldSprites.get(f.id);
      if (!sprite) {
        sprite = { g: new Graphics(), stateKey: '' };
        this.fieldSprites.set(f.id, sprite);
        this.fieldLayer.addChild(sprite.g);
      }
      if (sprite.stateKey !== stateKey) {
        sprite.stateKey = stateKey;
        this.drawField(sprite.g, f);
      }
    }
  }

  private drawField(g: Graphics, f: Field): void {
    g.clear();
    const slot = f.rotation[f.slotIndex];
    const crop = slot === 'fallow' ? null : CROPS[slot as Crop];
    const ploughedFraction = f.phase === 'ploughing' ? f.workDone / ploughTicksNeeded(f) : 0;
    const totalTiles = f.w * f.h;
    let tileNo = 0;
    for (let ty = f.y; ty < f.y + f.h; ty++) {
      for (let tx = f.x; tx < f.x + f.w; tx++) {
        const s = tileToScreen(tx, ty);
        let colour = 0x9a8a62; // bare earth
        switch (f.phase) {
          case 'fallow':
            colour = 0x8fa065;
            break;
          case 'ploughing':
            colour = tileNo / totalTiles < ploughedFraction ? 0x7a6244 : 0x8fa065;
            break;
          case 'sowing':
            colour = 0x7a6244;
            break;
          case 'growing':
            colour = crop ? crop.sownColour : 0x8fa065;
            break;
          case 'ripe':
            colour = crop ? crop.ripeColour : 0x8fa065;
            break;
          case 'stubble':
            colour = 0xb0a070;
            break;
        }
        const jitter = 0.95 + (tileHash(tx, ty, 21) % 100) / 1000;
        g.moveTo(s.x, s.y - HALF_H)
          .lineTo(s.x + HALF_W, s.y)
          .lineTo(s.x, s.y + HALF_H)
          .lineTo(s.x - HALF_W, s.y)
          .closePath()
          .fill(scaleColour(colour, jitter));
        // Furrow lines on worked ground.
        if (f.phase === 'sowing' || (f.phase === 'ploughing' && tileNo / totalTiles < ploughedFraction)) {
          g.moveTo(s.x - HALF_W * 0.5, s.y - HALF_H * 0.25)
            .lineTo(s.x + HALF_W * 0.25, s.y + HALF_H * 0.4)
            .stroke({ color: 0x5d4a35, width: 1.5, alpha: 0.5 });
        }
        tileNo++;
      }
    }
    const corners = [
      tileToScreen(f.x - 0.5, f.y - 0.5),
      tileToScreen(f.x + f.w - 0.5, f.y - 0.5),
      tileToScreen(f.x + f.w - 0.5, f.y + f.h - 0.5),
      tileToScreen(f.x - 0.5, f.y + f.h - 0.5),
    ];
    g.moveTo(corners[0].x, corners[0].y)
      .lineTo(corners[1].x, corners[1].y)
      .lineTo(corners[2].x, corners[2].y)
      .lineTo(corners[3].x, corners[3].y)
      .closePath()
      .stroke({ color: 0x6e5a40, width: 1.5, alpha: 0.8 });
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
      if (plot.extension !== null) this.drawExtension(g, plot.x, plot.y, plot.w, plot.h, plot.extension);
    }
  }

  /** Backyard extension markers in the far corner of the yard. */
  private drawExtension(g: Graphics, x: number, y: number, w: number, h: number, ext: string): void {
    const c = tileToScreen(x + w - 1, y + h - 1);
    switch (ext) {
      case 'garden':
        for (let r = 0; r < 3; r++) {
          g.moveTo(c.x - 14 + r * 4, c.y - 4).lineTo(c.x - 2 + r * 4, c.y + 4).stroke({ color: 0x4a7a3a, width: 2 });
        }
        break;
      case 'coop':
        g.rect(c.x - 8, c.y - 8, 10, 7).fill(0xb09a68);
        g.circle(c.x + 5, c.y, 2).fill(0xf0e0c0);
        break;
      case 'goatShed':
        g.rect(c.x - 9, c.y - 7, 11, 7).fill(0x8a7a62);
        g.circle(c.x + 5, c.y - 1, 2.5).fill(0xd8d0c0);
        break;
      case 'orchard':
        g.circle(c.x - 7, c.y - 4, 4).fill(0x4a7a3a);
        g.circle(c.x + 3, c.y - 1, 4).fill(0x558549);
        g.circle(c.x - 6, c.y - 5, 1.2).fill(0xc84848);
        break;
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
      const level = b.plotId !== null ? (this.sim.plots.get(b.plotId)?.level ?? 1) : 0;
      const stateKey = `${b.built ? 'b' : materialsComplete(b) ? 'c' : 'w'}:${progress.toFixed(2)}:${level}:${b.faction}:${JSON.stringify(b.stock)}`;
      let sprite = this.buildingSprites.get(b.id);
      if (!sprite) {
        sprite = { g: new Graphics(), stateKey: '' };
        // Depth sort by the footprint's far corner so tall towers
        // occlude what stands behind them, not in front.
        sprite.g.zIndex = b.x + b.w + (b.y + b.h);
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

    // Built: extruded walls with a roof, north-west light. Houses grow
    // taller and finer with their plot level.
    const level = b.plotId !== null ? (this.sim.plots.get(b.plotId)?.level ?? 1) : 0;
    let height = 14 + Math.min(b.w, b.h) * 3;
    let bodyColour = def.colour;
    let roofColour = def.roofColour;
    if (def.kind === 'castle') {
      height = TOWER_HEIGHTS[b.type] ?? height;
    }
    if (b.type === BuildingType.House) {
      if (level >= 2) {
        height += 6;
        bodyColour = 0xb59a6e; // timber framing over daub
        roofColour = 0x9a5f38;
      }
      if (level >= 3) {
        height += 6;
        bodyColour = 0xc0b090; // dressed stone
        roofColour = 0x707a86; // slate
      }
    }
    // A rival lord's works wear his colours on the roof, so the map
    // reads at a glance whose town you are looking at.
    if (b.faction !== 0) {
      const lord = this.sim.lords.get(b.faction);
      if (lord) roofColour = blendColour(roofColour, PERSONALITIES[lord.personalityId].colour, 0.55);
    }
    const wallL = scaleColour(bodyColour, 0.82);
    const wallR = scaleColour(bodyColour, 0.62);
    const roofT = roofColour;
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

    if (def.kind === 'castle' && b.type !== BuildingType.Brazier) {
      // Battlements around the tower or gatehouse top.
      const merlons: Array<{ x: number; y: number }> = [];
      const steps = Math.max(2, b.w);
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        merlons.push({ x: t1.x + (t2.x - t1.x) * t, y: t1.y + (t2.y - t1.y) * t });
        merlons.push({ x: t3.x + (t2.x - t3.x) * t, y: t3.y + (t2.y - t3.y) * t });
      }
      for (const m of merlons) g.rect(m.x - 3, m.y - 7, 6, 7).fill(scaleColour(roofT, 1.15));
      // Arrow slits down the visible faces.
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const lx = t3.x + (t2.x - t3.x) * t;
        const ly = t3.y + (t2.y - t3.y) * t;
        g.rect(lx - 1.5, ly + height * 0.35, 3, 8).fill(0x2e2a24);
      }
    }
    if (b.type === BuildingType.Brazier) {
      g.circle(t0.x + HALF_W * 0.5, t0.y + HALF_H * 0.5 - 3, 5).fill(0xd06828);
      g.circle(t0.x + HALF_W * 0.5, t0.y + HALF_H * 0.5 - 6, 3).fill(0xf0b040);
    }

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
    // Bandit camps: rough tents and a fire ring.
    for (const camp of this.sim.banditCamps.values()) {
      if (!camp.alive) continue;
      const s = tileToScreen(camp.x, camp.y);
      g.moveTo(s.x - 14, s.y + 4).lineTo(s.x - 6, s.y - 10).lineTo(s.x + 2, s.y + 4).closePath().fill(0x5a4a3a);
      g.moveTo(s.x + 2, s.y + 6).lineTo(s.x + 9, s.y - 6).lineTo(s.x + 16, s.y + 6).closePath().fill(0x4a3e30);
      g.circle(s.x - 2, s.y + 9, 3).fill(0xd06828);
    }
    // Caravans: covered carts.
    for (const c of this.sim.caravans.values()) {
      if (c.state === 'away') continue;
      const ix = c.px + (c.x - c.px) * alpha;
      const iy = c.py + (c.y - c.py) * alpha;
      const s = tileToScreen(ix, iy);
      g.ellipse(s.x, s.y + 2, 10, 4).fill({ color: 0x000000, alpha: 0.25 });
      g.rect(s.x - 9, s.y - 10, 18, 9).fill(0x8a6a45);
      g.ellipse(s.x, s.y - 12, 9, 5).fill(0xd8d0b8);
      g.circle(s.x - 6, s.y + 1, 3).fill(0x3a3632);
      g.circle(s.x + 6, s.y + 1, 3).fill(0x3a3632);
    }
    // Bandits: dark figures.
    for (const b of this.sim.bandits.values()) {
      const ix = b.px + (b.x - b.px) * alpha;
      const iy = b.py + (b.y - b.py) * alpha;
      const s = tileToScreen(ix, iy);
      g.ellipse(s.x, s.y + 2, 5, 2.4).fill({ color: 0x000000, alpha: 0.25 });
      g.ellipse(s.x, s.y - 4, 3.4, 5).fill(0x3a3230);
      g.circle(s.x, s.y - 11, 2.6).fill(0x8a7462);
      if (b.carrying > 0) g.circle(s.x + 4, s.y - 8, 2.4).fill(0xd8b13c);
    }
    for (const ox of this.sim.oxen.values()) {
      const ix = ox.px + (ox.x - ox.px) * alpha;
      const iy = ox.py + (ox.y - ox.py) * alpha;
      const s = tileToScreen(ix, iy);
      g.ellipse(s.x, s.y + 2, 9, 4).fill({ color: 0x000000, alpha: 0.25 });
      g.ellipse(s.x, s.y - 5, 8, 6).fill(0x6e4f38);
      g.ellipse(s.x + 7, s.y - 8, 3.5, 3).fill(0x5d4230);
      g.moveTo(s.x + 8, s.y - 11).lineTo(s.x + 11, s.y - 13).stroke({ color: 0xd8d0c0, width: 1.5 });
    }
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

/** Mixes two packed colours, t from 0 (a) to 1 (b). */
function blendColour(a: number, b: number, t: number): number {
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
