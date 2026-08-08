import { Graphics } from 'pixi.js';
import { Simulation } from '../sim/simulation';
import { UNITS, UnitType } from '../data/unitData';
import { tileToScreen } from './iso';
import { scaleColour } from '../data/palettes';
import { ENGINES, EngineType } from '../data/siegeData';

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

    // Siege engines, their frames drawn from the side.
    for (const engine of this.sim.siegeEngines.values()) {
      const ix = engine.px + (engine.x - engine.px) * alpha;
      const iy = engine.py + (engine.y - engine.py) * alpha;
      const s = tileToScreen(ix, iy);
      const def = ENGINES[engine.type];
      g.ellipse(s.x, s.y + 2, 14, 6).fill({ color: 0x000000, alpha: 0.25 });
      switch (engine.type) {
        case EngineType.BatteringRam:
          g.rect(s.x - 14, s.y - 14, 28, 8).fill(def.colour);
          g.moveTo(s.x - 12, s.y - 4).lineTo(s.x + 12, s.y - 4).stroke({ color: 0x4a3a28, width: 4 });
          break;
        case EngineType.SiegeTower:
          g.rect(s.x - 11, s.y - 40, 22, 40).fill(def.colour);
          g.rect(s.x - 11, s.y - 44, 22, 5).fill(scaleColour(def.colour, 1.2));
          break;
        case EngineType.Mantlet:
          g.rect(s.x - 12, s.y - 16, 24, 16).fill(def.colour);
          break;
        default: {
          // Catapult and trebuchet: a frame with a throwing arm.
          g.rect(s.x - 12, s.y - 8, 24, 7).fill(def.colour);
          const armLift = engine.cooldown > 0 ? 22 : 8;
          g.moveTo(s.x - 6, s.y - 6).lineTo(s.x + 6, s.y - armLift).stroke({ color: 0x5a4630, width: 3 });
          if (engine.carcassLoaded) g.circle(s.x + 6, s.y - armLift - 3, 3).fill(0x7a6a5a);
          break;
        }
      }
      const frac = Math.max(0, engine.hp / def.hp);
      if (frac < 1) {
        g.rect(s.x - 10, s.y - 52, 20, 3).fill(0x2a241d);
        g.rect(s.x - 9.5, s.y - 51.6, 19 * frac, 2.2).fill(frac > 0.4 ? 0x6cc06c : 0xc85050);
      }
      if (engine.crewIds.length < def.crew) {
        // An engine without its crew is dead weight; say so.
        g.circle(s.x, s.y - 56, 3).fill(0xe0a050);
      }
    }

    // Ladders propped against walls.
    for (const ladder of this.sim.ladders.values()) {
      const fx = ladder.footIdx % this.sim.world.width;
      const fy = (ladder.footIdx / this.sim.world.width) | 0;
      const s = tileToScreen(fx, fy);
      g.moveTo(s.x - 4, s.y).lineTo(s.x - 1, s.y - 26).stroke({ color: 0x8a6a45, width: 2 });
      g.moveTo(s.x + 4, s.y).lineTo(s.x + 7, s.y - 26).stroke({ color: 0x8a6a45, width: 2 });
      for (let r = 0; r < 5; r++) {
        const t = r / 5;
        g.moveTo(s.x - 4 + t * 3, s.y - t * 26)
          .lineTo(s.x + 4 + t * 3, s.y - t * 26)
          .stroke({ color: 0x6a4f34, width: 1.5 });
      }
    }

    // Burning pitch on the ground.
    for (const fire of this.sim.pitchFires.values()) {
      const fx = fire.tileIdx % this.sim.world.width;
      const fy = (fire.tileIdx / this.sim.world.width) | 0;
      const s = tileToScreen(fx, fy);
      const flicker = 1 + ((fire.ticksLeft % 7) - 3) * 0.06;
      g.ellipse(s.x, s.y, 20 * flicker, 10 * flicker).fill({ color: 0xd06828, alpha: 0.75 });
      g.ellipse(s.x, s.y - 3, 11 * flicker, 6 * flicker).fill({ color: 0xf0b040, alpha: 0.9 });
    }

    // Buildings alight, with smoke.
    for (const fire of this.sim.fires.values()) {
      const building = this.sim.buildings.get(fire.buildingId);
      if (!building) continue;
      const s = tileToScreen(building.x + building.w / 2 - 0.5, building.y + building.h / 2 - 0.5);
      const flicker = 1 + ((fire.ticksLeft % 9) - 4) * 0.05;
      g.ellipse(s.x, s.y - 16, 14 * flicker, 18 * flicker).fill({ color: 0xd06828, alpha: 0.8 });
      g.ellipse(s.x, s.y - 26, 8 * flicker, 11 * flicker).fill({ color: 0xf0c050, alpha: 0.9 });
      g.circle(s.x + 3, s.y - 44, 9).fill({ color: 0x3a3632, alpha: 0.35 });
      g.circle(s.x - 4, s.y - 56, 12).fill({ color: 0x3a3632, alpha: 0.22 });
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
