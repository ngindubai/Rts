import { InputController } from './inputController';
import { Simulation } from '../sim/simulation';
import { BUILDING_DATA } from '../data/buildingData';
import { GOOD_LIST, GOODS } from '../data/goodsData';
import { stockGet } from '../sim/entities';
import { materialsComplete } from '../sim/systems/jobs';

/** Bottom-right selection info panel. */
export class SelectionPanel {
  private root = document.getElementById('selection')!;
  private lastHtml = '';

  constructor(
    private readonly sim: Simulation,
    private readonly input: InputController,
  ) {
    this.root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const action = target.dataset.action;
      const b = this.input.selectedBuilding();
      if (!action || !b) return;
      if (action === 'assign') this.sim.issue({ type: 'assignWorker', buildingId: b.id });
      else if (action === 'unassign') this.sim.issue({ type: 'unassignWorker', buildingId: b.id });
      else if (action === 'demolish') {
        this.sim.issue({ type: 'demolish', buildingId: b.id });
        this.input.setSelection(null);
      }
    });
  }

  update(): void {
    const html = this.buildHtml();
    if (html !== this.lastHtml) {
      this.lastHtml = html;
      this.root.innerHTML = html;
      this.root.style.display = html ? 'block' : 'none';
    }
  }

  private buildHtml(): string {
    const b = this.input.selectedBuilding();
    if (b) {
      const def = BUILDING_DATA[b.type];
      let html = `<h3>${def.name}</h3>`;
      if (!b.built) {
        const parts = GOOD_LIST.filter((g) => stockGet(def.cost, g) > 0).map(
          (g) => `${stockGet(b.delivered, g)}/${stockGet(def.cost, g)} ${GOODS[g].name.toLowerCase()}`,
        );
        html += `<p>Under construction${parts.length ? `: ${parts.join(', ')}` : ''}</p>`;
        if (materialsComplete(b)) {
          const progress = Math.round((1 - b.buildTicksLeft / (def.buildSeconds * 20)) * 100);
          html += `<p>Building: ${progress}%</p>`;
        }
      } else {
        const stocks = GOOD_LIST.filter((g) => stockGet(b.stock, g) > 0).map(
          (g) => `${stockGet(b.stock, g)} ${GOODS[g].name.toLowerCase()}`,
        );
        if (stocks.length > 0) html += `<p>Stores: ${stocks.join(', ')}</p>`;
        if (def.kind === 'production') {
          if (b.workerHouseholdId !== null) {
            html += `<p>Worked by family ${b.workerHouseholdId}</p><button data-action="unassign">Remove family</button>`;
          } else {
            html += `<p>No family assigned</p><button data-action="assign">Assign family</button>`;
          }
        }
      }
      html += `<button data-action="demolish" class="danger">Demolish</button>`;
      return html;
    }
    const p = this.input.selectedPerson();
    if (p) {
      const household = this.sim.households.get(p.householdId);
      const taskLabel: Record<string, string> = {
        idle: 'Idling',
        wander: 'Strolling',
        haul: 'Hauling goods',
        build: 'Building',
        lumber: 'Felling trees',
        extract: 'Working',
      };
      let html = `<h3>Villager</h3><p>${taskLabel[p.task.kind] ?? p.task.kind}</p>`;
      if (household) {
        html += `<p>Family ${household.id}, ${household.memberIds.length} members, ${
          household.plotId !== null ? 'housed' : 'homeless'
        }</p>`;
      }
      return html;
    }
    return '';
  }
}
