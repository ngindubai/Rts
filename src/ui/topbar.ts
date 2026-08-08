import { CalendarState, SEASON_NAMES } from '../sim/calendar';
import { OverlayMode } from '../render/terrainRenderer';

/** Thin DOM wrapper for the top bar readouts. */
export class TopBar {
  private calendarEl = document.getElementById('tb-calendar')!;
  private speedEl = document.getElementById('tb-speed')!;
  private overlayEl = document.getElementById('tb-overlay')!;

  update(calendar: CalendarState, speed: number, overlay: OverlayMode): void {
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
  }
}
