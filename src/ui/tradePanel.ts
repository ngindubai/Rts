import { Simulation } from '../sim/simulation';
import { GOODS } from '../data/goodsData';
import { ROUTE_COST, TRADABLE_GOODS } from '../data/tradeData';
import { exportPrice, importPrice } from '../sim/systems/trade';
import { BuildingType } from '../data/buildingData';

/** Trade route manager, opened from the top bar. */
export class TradePanel {
  private root = document.getElementById('trade-panel')!;
  open = false;
  private lastHtml = '';

  constructor(private readonly sim: Simulation) {
    this.root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const establish = target.dataset.establish;
      if (establish !== undefined) {
        this.sim.issue({ type: 'establishRoute', good: Number(establish) });
      }
    });
    this.root.addEventListener('change', (e) => {
      const target = e.target as HTMLElement;
      const goodAttr = target.dataset.good;
      if (goodAttr === undefined) return;
      const good = Number(goodAttr);
      const row = this.root.querySelector(`tr[data-row="${good}"]`);
      if (!row) return;
      const mode = (row.querySelector('select') as HTMLSelectElement).value as 'off' | 'import' | 'export';
      const min = Number((row.querySelector('input[data-field="min"]') as HTMLInputElement).value) || 0;
      const max = Number((row.querySelector('input[data-field="max"]') as HTMLInputElement).value) || 0;
      this.sim.issue({ type: 'setTradeRule', good, mode, min, max });
    });
  }

  toggle(): void {
    this.open = !this.open;
  }

  update(): void {
    this.root.style.display = this.open ? 'block' : 'none';
    if (!this.open) return;
    const hasPost = [...this.sim.buildings.values()].some((b) => b.built && b.type === BuildingType.TradingPost);
    let html = `<h3>Trade routes</h3>`;
    if (!hasPost) {
      html += `<p class="hint">Build a trading post first; caravans set out from it.</p>`;
    } else {
      html += `<p class="hint">Opening a route costs ${ROUTE_COST} treasury coin. Prices drift mildly with volume.</p>`;
      html += `<div class="trade-scroll"><table><tr><th>Good</th><th>Sell / Buy</th><th>Rule</th><th>Keep at least</th><th>Sell above</th></tr>`;
      for (const good of TRADABLE_GOODS) {
        const rule = this.sim.tradeRules[good];
        const name = GOODS[good].name;
        const sell = exportPrice(this.sim, good).toFixed(1);
        const buy = importPrice(this.sim, good).toFixed(1);
        html += `<tr data-row="${good}"><td>${name}</td><td>${sell} / ${buy}</td>`;
        if (!rule?.established) {
          html += `<td colspan="3"><button data-establish="${good}" ${this.sim.treasury < ROUTE_COST ? 'disabled' : ''}>Open route (${ROUTE_COST})</button></td>`;
        } else {
          html += `<td><select data-good="${good}">
              <option value="off" ${rule.mode === 'off' ? 'selected' : ''}>Off</option>
              <option value="import" ${rule.mode === 'import' ? 'selected' : ''}>Import</option>
              <option value="export" ${rule.mode === 'export' ? 'selected' : ''}>Export</option>
            </select></td>
            <td><input data-good="${good}" data-field="min" type="number" min="0" value="${rule.min}" /></td>
            <td><input data-good="${good}" data-field="max" type="number" min="0" value="${rule.max}" /></td>`;
        }
        html += `</tr>`;
      }
      html += `</table></div>`;
    }
    if (html !== this.lastHtml) {
      this.lastHtml = html;
      this.root.innerHTML = html;
    }
  }
}
