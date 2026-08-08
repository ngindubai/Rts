import { CalendarState, SEASON_NAMES } from '../sim/calendar';
import { OverlayMode } from '../render/terrainRenderer';
import { Simulation } from '../sim/simulation';
import { Good, GOODS } from '../data/goodsData';

const SHOWN_GOODS: Good[] = [Good.Timber, Good.Stone, Good.IronOre, Good.Gold, Good.Pitch];

/** Thin DOM wrapper for the top bar readouts. */
export class TopBar {
  private calendarEl = document.getElementById('tb-calendar')!;
  private speedEl = document.getElementById('tb-speed')!;
  private overlayEl = document.getElementById('tb-overlay')!;
  private goodsEl = document.getElementById('tb-goods')!;
  private familiesEl = document.getElementById('tb-families')!;
  private lastGoodsText = '';

  update(sim: Simulation, calendar: CalendarState, speed: number, overlay: OverlayMode): void {
    this.calendarEl.textContent = `${SEASON_NAMES[calendar.season]}, day ${calendar.day}, year ${calendar.year}`;
    if (speed === 0) {
      this.speedEl.textContent = 'Paused';
      this.speedEl.classList.add('paused');
    } else {
      this.speedEl.textContent = `Speed ${speed}x`;
      this.speedEl.classList.remove('paused');
    }
    this.overlayEl.textContent =
      overlay === 'none'
        ? ''
        : `Overlay: ${overlay === 'grain' ? 'grain fertility' : overlay === 'vegetable' ? 'vegetable fertility' : 'flax fertility'}`;

    const goodsText = SHOWN_GOODS.map((g) => `${GOODS[g].name} ${sim.totalStock(g)}`).join('  ');
    if (goodsText !== this.lastGoodsText) {
      this.lastGoodsText = goodsText;
      this.goodsEl.textContent = goodsText;
    }

    let housed = 0;
    let assigned = 0;
    for (const h of sim.households.values()) {
      if (h.plotId !== null) housed++;
      if (h.workplaceId !== null) assigned++;
    }
    this.familiesEl.textContent = `Families ${housed}/${sim.households.size} housed, ${assigned} working, ${sim.people.size} folk`;
  }
}
