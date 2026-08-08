import { Simulation } from '../sim/simulation';
import { TICKS_PER_SECOND } from '../data/config';

/** How long a lord's line stays on screen. */
const TAUNT_TICKS = 14 * TICKS_PER_SECOND;

/** Shows what the rival lords have to say, briefly. */
export class TauntBar {
  private root = document.getElementById('taunts')!;
  private lastHtml = '';

  constructor(private readonly sim: Simulation) {}

  update(): void {
    const shown = this.sim.taunts.filter((t) => this.sim.tick - t.tick < TAUNT_TICKS).slice(-3);
    const html = shown.map((t) => `<div class="taunt"><b>${t.who}</b>${t.line}</div>`).join('');
    if (html !== this.lastHtml) {
      this.lastHtml = html;
      this.root.innerHTML = html;
    }
  }
}
