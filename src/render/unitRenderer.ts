import { Graphics } from 'pixi.js';
import { Simulation } from '../sim/simulation';
import { UNITS, UnitType } from '../data/unitData';
import { tileToScreen } from './iso';
import { scaleColour } from '../data/palettes';

const FACTION_COLOURS = [0x3a6ea5, 0xa53a3a, 0x3aa55a, 0xa5983a, 0x8a3aa5, 0x3aa5a0, 0xa5653a, 0x707070];

/**
 * Soldiers, projectiles and selection rings. Redrawn every frame with
 * interpolation; unit counts stay well inside the frame budget.
 */
export class UnitRenderer {
  readonly graphics = new Graphics();

  constructor(private readonly sim: Simulation) {}

  update(alpha: number, selected: ReadonlySet<number>): void {
    const g = this.graphics;
    g.clear();

    for (const unit of this.sim.units.values()) {
      const ix = unit.px + (unit.x - unit.px) * alpha;
      const iy = unit.py + (unit.y - unit.py) * alpha;
      const s = tileToScreen(ix, iy);
      const def = UNITS[unit.type];
      const factionColour = FACTION_COLOURS[unit.faction % FACTION_COLOURS.length];

      if (selected.has(unit.id)) {
        g.ellipse(s.x, s.y + 1, 9, 4.5).stroke({ color: 0x7ce87c, width: 2 });
      }
      g.ellipse(s.x, s.y + 2, 5.5, 2.6).fill({ color: 0x000000, alpha: 0.28 });

      // Mounted troops sit above a horse.
      let bodyY = s.y - 5;
      if (def.mounted) {
        g.ellipse(s.x, s.y - 5, 8, 4.5).fill(0x6e4f38);
        g.ellipse(s.x + 7, s.y - 8, 3, 2.6).fill(0x5d4230);
        bodyY = s.y - 13;
      }
      // Body in the unit's own colour, shoulders in the faction's.
      g.ellipse(s.x, bodyY, 3.6, 5.2).fill(def.colour);
      g.rect(s.x - 4, bodyY - 3, 8, 2.6).fill(factionColour);
      g.circle(s.x, bodyY - 7, 2.7).fill(0xd8b08a);

      // A weapon silhouette so classes read apart at a glance.
      if (def.range > 0) {
        g.moveTo(s.x + 5, bodyY - 8).lineTo(s.x + 5, bodyY + 3).stroke({ color: 0x6a4a28, width: 1.6 });
      } else if (unit.type !== UnitType.Engineer && unit.type !== UnitType.Ladderman) {
        g.moveTo(s.x + 5, bodyY - 10).lineTo(s.x + 5, bodyY + 1).stroke({ color: 0xc0c0cc, width: 1.6 });
      }

      // Health and morale pips above the head.
      const hpFrac = Math.max(0, unit.hp / def.hp);
      if (hpFrac < 1) {
        g.rect(s.x - 7, bodyY - 15, 14, 2.5).fill(0x2a241d);
        g.rect(s.x - 6.5, bodyY - 14.6, 13 * hpFrac, 1.8).fill(hpFrac > 0.5 ? 0x6cc06c : hpFrac > 0.25 ? 0xd8b13c : 0xc85050);
      }
      if (unit.order.kind === 'rout') {
        // A broken unit shows a pale flag of flight.
        g.moveTo(s.x - 6, bodyY - 12).lineTo(s.x - 1, bodyY - 15).lineTo(s.x - 6, bodyY - 17).closePath().fill(0xe8e8e8);
      }
      if (unit.militia) {
        g.circle(s.x - 6, bodyY - 6, 1.8).fill(0xd8c07a);
      }
    }

    // Arrows and bolts, arcing over the ground.
    for (const p of this.sim.projectiles.values()) {
      const ix = p.px + (p.x - p.px) * alpha;
      const iy = p.py + (p.y - p.py) * alpha;
      const s = tileToScreen(ix, iy);
      // A simple parabola: highest at the middle of the flight.
      const arc = Math.sin(Math.PI * Math.min(1, p.t)) * 14;
      g.ellipse(s.x, s.y + 1, 2, 1).fill({ color: 0x000000, alpha: 0.2 });
      g.circle(s.x, s.y - arc - 3, 1.8).fill(scaleColour(0xd8c8a0, 1));
    }
  }
}
