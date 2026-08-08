import { Graphics } from 'pixi.js';
import { Simulation } from '../sim/simulation';
import { BUILDING_DATA, BuildingType } from '../data/buildingData';
import { tileToScreen, HALF_W, HALF_H } from './iso';

export type CoverageMode = 'none' | 'market' | 'well' | 'faith' | 'tavern';
export const COVERAGE_MODES: CoverageMode[] = ['none', 'market', 'well', 'faith', 'tavern'];

const MODE_TYPES: Record<Exclude<CoverageMode, 'none'>, BuildingType[]> = {
  market: [BuildingType.MarketSquare],
  well: [BuildingType.Well],
  faith: [BuildingType.Chapel, BuildingType.Church],
  tavern: [BuildingType.Tavern],
};

const MODE_COLOURS: Record<Exclude<CoverageMode, 'none'>, number> = {
  market: 0xd8b13c,
  well: 0x5a9ac8,
  faith: 0xc8c0a8,
  tavern: 0xb87828,
};

/** Translucent iso-projected coverage discs for service buildings. */
export class CoverageRenderer {
  readonly graphics = new Graphics();
  mode: CoverageMode = 'none';
  private drawnKey = '';

  constructor(private readonly sim: Simulation) {}

  update(): void {
    const key = this.mode === 'none' ? 'none' : `${this.mode}:${this.sim.buildings.size}`;
    if (key === this.drawnKey) return;
    this.drawnKey = key;
    const g = this.graphics;
    g.clear();
    if (this.mode === 'none') return;
    const colour = MODE_COLOURS[this.mode];
    for (const b of this.sim.buildings.values()) {
      if (!MODE_TYPES[this.mode].includes(b.type)) continue;
      const def = BUILDING_DATA[b.type];
      const radius = def.radius ?? 0;
      const c = tileToScreen(b.x + b.w / 2 - 0.5, b.y + b.h / 2 - 0.5);
      // A tile-space circle of radius r projects to a screen ellipse
      // with semi-axes r*sqrt(2) in each half-tile unit.
      g.ellipse(c.x, c.y, radius * HALF_W * Math.SQRT2, radius * HALF_H * Math.SQRT2)
        .fill({ color: colour, alpha: b.built ? 0.14 : 0.07 })
        .stroke({ color: colour, width: 2, alpha: b.built ? 0.6 : 0.3 });
    }
  }
}
