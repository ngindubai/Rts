import { Simulation } from '../sim/simulation';
import { APPROVAL } from '../data/approvalData';
import { DEV_NODES, DevBranch, SETTLEMENT_LEVELS } from '../data/developmentData';
import { TAX_APPROVAL, TITHE_APPROVAL } from '../data/tradeData';

/** Approval breakdown and development tree overlay panels. */
export class Panels {
  private approvalEl = document.getElementById('approval-panel')!;
  private devEl = document.getElementById('dev-panel')!;
  approvalOpen = false;
  devOpen = false;

  constructor(private readonly sim: Simulation) {
    this.devEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const nodeId = target.dataset.node;
      if (nodeId) this.sim.issue({ type: 'unlockDev', nodeId });
    });
    this.approvalEl.addEventListener('change', (e) => {
      const target = e.target as HTMLSelectElement;
      if (target.dataset.slider === 'tax') this.sim.issue({ type: 'setTaxLevel', level: Number(target.value) });
      else if (target.dataset.slider === 'tithe') this.sim.issue({ type: 'setTitheLevel', level: Number(target.value) });
    });
  }

  toggleApproval(): void {
    this.approvalOpen = !this.approvalOpen;
    if (this.approvalOpen) this.devOpen = false;
  }

  toggleDev(): void {
    this.devOpen = !this.devOpen;
    if (this.devOpen) this.approvalOpen = false;
  }

  update(): void {
    this.approvalEl.style.display = this.approvalOpen ? 'block' : 'none';
    this.devEl.style.display = this.devOpen ? 'block' : 'none';
    if (this.approvalOpen) this.renderApproval();
    if (this.devOpen) this.renderDev();
  }

  private renderApproval(): void {
    const sim = this.sim;
    const total = sim.households.size;
    let homeless = 0;
    let varietySum = 0;
    let fuelOk = 0;
    let water = 0;
    let market = 0;
    let clothes = 0;
    let ale = 0;
    let faith = 0;
    for (const h of sim.households.values()) {
      if (h.plotId === null) homeless++;
      varietySum += h.variety;
      if (h.fuel > 0) fuelOk++;
      if (h.hasWater) water++;
      if (h.hasMarket) market++;
      if (h.hasClothes) clothes++;
      if (h.hasAle) ale++;
      if (h.faithLevel > 0) faith++;
    }
    const pct = (n: number) => (total > 0 ? `${n}/${total}` : '0/0');
    const html = `
      <h3>Approval: ${sim.settlementApproval.toFixed(0)}</h3>
      <table>
        <tr><td>Food variety (average)</td><td>${total > 0 ? (varietySum / total).toFixed(1) : '0'} types</td></tr>
        <tr><td>Rations</td><td>${['None', 'Half', 'Normal', 'Double'][sim.rations]} (${APPROVAL.rations[sim.rations] >= 0 ? '+' : ''}${APPROVAL.rations[sim.rations]})</td></tr>
        <tr><td>Fuel at home</td><td>${pct(fuelOk)}</td></tr>
        <tr><td>Well water</td><td>${pct(water)}</td></tr>
        <tr><td>Market access</td><td>${pct(market)}</td></tr>
        <tr><td>Clothing</td><td>${pct(clothes)}</td></tr>
        <tr><td>Ale</td><td>${pct(ale)}</td></tr>
        <tr><td>Faith</td><td>${pct(faith)}</td></tr>
        <tr><td>Homeless families</td><td>${homeless}</td></tr>
        <tr><td>Grief</td><td>-${Math.min(20, sim.grief).toFixed(1)}</td></tr>
        <tr><td>Fear of raids</td><td>-${Math.min(20, sim.fear).toFixed(1)}</td></tr>
        <tr><td>Plot tax (${TAX_APPROVAL[sim.taxLevel]})</td><td>
          <select data-slider="tax">
            <option value="0" ${sim.taxLevel === 0 ? 'selected' : ''}>None</option>
            <option value="1" ${sim.taxLevel === 1 ? 'selected' : ''}>Light</option>
            <option value="2" ${sim.taxLevel === 2 ? 'selected' : ''}>Heavy</option>
            <option value="3" ${sim.taxLevel === 3 ? 'selected' : ''}>Crushing</option>
          </select></td></tr>
        <tr><td>Tithe (${TITHE_APPROVAL[sim.titheLevel]})</td><td>
          <select data-slider="tithe">
            <option value="0" ${sim.titheLevel === 0 ? 'selected' : ''}>None</option>
            <option value="1" ${sim.titheLevel === 1 ? 'selected' : ''}>Light</option>
            <option value="2" ${sim.titheLevel === 2 ? 'selected' : ''}>Heavy</option>
            <option value="3" ${sim.titheLevel === 3 ? 'selected' : ''}>Crushing</option>
          </select></td></tr>
      </table>
      <p class="hint">Families above 50 approval attract newcomers; below 50 they pack their carts. Taxes fill the town treasury from level 2+ homes; the tithe fills the lord's purse from every family.</p>`;
    if (this.approvalEl.innerHTML !== html) this.approvalEl.innerHTML = html;
  }

  private renderDev(): void {
    const sim = this.sim;
    const level = SETTLEMENT_LEVELS[sim.settlementLevelIdx];
    const branches: DevBranch[] = ['farming', 'industry', 'trade', 'warcraft'];
    let html = `<h3>Development</h3><p>${level.name}, ${sim.devPoints} point${sim.devPoints === 1 ? '' : 's'} to spend</p><div class="dev-columns">`;
    for (const branch of branches) {
      html += `<div class="dev-branch"><h4>${branch[0].toUpperCase()}${branch.slice(1)}</h4>`;
      for (const node of DEV_NODES.filter((n) => n.branch === branch)) {
        const unlocked = sim.hasDev(node.id);
        const affordable = sim.devPoints >= node.cost;
        html += `<button data-node="${node.id}" class="${unlocked ? 'unlocked' : ''}" ${
          unlocked || !affordable ? 'disabled' : ''
        } title="${node.description}">${node.name}</button>`;
      }
      html += `</div>`;
    }
    html += `</div><p class="hint">Grow the settlement (level 2 and 3 homes) to earn more points.</p>`;
    if (this.devEl.innerHTML !== html) this.devEl.innerHTML = html;
  }
}
