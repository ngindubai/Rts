import { InputController } from './inputController';
import { Simulation } from '../sim/simulation';
import { BUILDING_DATA, BuildingType } from '../data/buildingData';
import { GOOD_LIST, GOODS } from '../data/goodsData';
import { stockGet } from '../sim/entities';
import { materialsComplete } from '../sim/systems/jobs';
import { CROP_LIST, CROPS, Crop, RotationSlot } from '../data/cropsData';
import { BACKYARD_DATA, BackyardExtension } from '../data/economyData';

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
      if (!action) return;
      const b = this.input.selectedBuilding();
      if (b) {
        if (action === 'assign') this.sim.issue({ type: 'assignWorker', buildingId: b.id });
        else if (action === 'unassign') this.sim.issue({ type: 'unassignWorker', buildingId: b.id });
        else if (action === 'demolish') {
          this.sim.issue({ type: 'demolish', buildingId: b.id });
          this.input.setSelection(null);
        } else if (action === 'gate') this.sim.issue({ type: 'toggleGateLock', buildingId: b.id });
        return;
      }
      const f = this.input.selectedField();
      if (f && action === 'removeField') {
        this.sim.issue({ type: 'removeField', fieldId: f.id });
        this.input.setSelection(null);
        return;
      }
      const p = this.input.selectedPlot();
      if (p && action.startsWith('ext:')) {
        this.sim.issue({ type: 'setPlotExtension', plotId: p.id, extension: action.slice(4) as BackyardExtension });
      } else if (p && action === 'upgrade') {
        this.sim.issue({ type: 'upgradePlot', plotId: p.id });
      }
    });
    this.root.addEventListener('change', (e) => {
      const target = e.target as HTMLSelectElement;
      const slot = target.dataset.slot;
      const f = this.input.selectedField();
      if (!f || slot === undefined) return;
      const rotation = [...f.rotation] as [RotationSlot, RotationSlot, RotationSlot];
      rotation[Number(slot)] = target.value === 'fallow' ? 'fallow' : (Number(target.value) as Crop);
      this.sim.issue({ type: 'setFieldRotation', fieldId: f.id, rotation });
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

  /** Set by main so the panel can render the selected-army summary. */
  armySummary: (() => string) | null = null;

  private buildHtml(): string {
    if (this.input.selection?.kind === 'units') return this.armySummary?.() ?? '';
    const b = this.input.selectedBuilding();
    if (b) return this.buildingHtml(b);
    const f = this.input.selectedField();
    if (f) return this.fieldHtml(f);
    const p = this.input.selectedPlot();
    if (p) return this.plotHtml(p);
    const person = this.input.selectedPerson();
    if (person) return this.personHtml(person);
    return '';
  }

  private buildingHtml(b: NonNullable<ReturnType<InputController['selectedBuilding']>>): string {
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
      if (b.type === BuildingType.Granary) {
        const stats = this.sim.granaryStats();
        const days = Number.isFinite(stats.daysRemaining) ? stats.daysRemaining.toFixed(1) : 'plenty of';
        html += `<p>Village food: ${stats.totalFood} units, ${days} days</p>`;
      }
      const inputs = GOOD_LIST.filter((g) => stockGet(b.inputStock, g) > 0).map(
        (g) => `${stockGet(b.inputStock, g)} ${GOODS[g].name.toLowerCase()}`,
      );
      if (inputs.length > 0) html += `<p>Awaiting use: ${inputs.join(', ')}</p>`;
      if (def.hp !== undefined) html += `<p>Structure: ${def.hp} hit points</p>`;
      if (def.isGate) {
        html += `<p>${b.locked ? 'Barred against all' : 'Open to your folk'}</p>`;
        html += `<button data-action="gate">${b.locked ? 'Unbar the gate' : 'Bar the gate'}</button>`;
      }
      const staffable = def.kind === 'production' || def.kind === 'processing' || def.kind === 'farm';
      if (staffable) {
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

  private fieldHtml(f: NonNullable<ReturnType<InputController['selectedField']>>): string {
    const phaseLabel: Record<string, string> = {
      fallow: 'Lying fallow',
      ploughing: 'Being ploughed',
      sowing: 'Being sown',
      growing: 'Growing',
      ripe: 'Ripe for harvest',
      stubble: 'Stubble',
    };
    let html = `<h3>Field (${f.w}x${f.h})</h3><p>${phaseLabel[f.phase]}${f.oxId !== null ? ', ox at work' : ''}</p>`;
    html += `<p class="hint">Rotation, one slot per year:</p>`;
    for (let s = 0; s < 3; s++) {
      const current = f.rotation[s];
      html += `<select data-slot="${s}" ${s === f.slotIndex ? 'class="current"' : ''}>`;
      for (const crop of CROP_LIST) {
        const sel = current === crop ? 'selected' : '';
        html += `<option value="${crop}" ${sel}>${CROPS[crop].name}</option>`;
      }
      html += `<option value="fallow" ${current === 'fallow' ? 'selected' : ''}>Fallow</option></select>`;
    }
    const stocks = GOOD_LIST.filter((g) => stockGet(f.stock, g) > 0).map(
      (g) => `${stockGet(f.stock, g)} ${GOODS[g].name.toLowerCase()}`,
    );
    if (stocks.length > 0) html += `<p>Awaiting cartage: ${stocks.join(', ')}</p>`;
    html += `<button data-action="removeField" class="danger">Remove field</button>`;
    return html;
  }

  private plotHtml(p: NonNullable<ReturnType<InputController['selectedPlot']>>): string {
    const house = this.sim.buildings.get(p.houseId);
    const levelNames = ['', 'Timber shack', 'Framed house', 'Fine townhouse'];
    let html = `<h3>Burgage plot</h3>`;
    html += `<p>${house?.built ? `${levelNames[p.level]} (level ${p.level})` : 'Home under construction'}${
      p.householdId !== null ? `, family ${p.householdId}` : ', unclaimed'
    }</p>`;
    if (p.upgradeTicksLeft > 0) html += `<p>Upgrading...</p>`;
    const household = p.householdId !== null ? this.sim.households.get(p.householdId) : null;
    if (household && household.plotId === p.id) {
      html += `<p class="hint">Approval ${household.approval.toFixed(0)}. Eats ${household.variety} food type${
        household.variety === 1 ? '' : 's'
      }; fuel ${household.fuel > 0 ? 'laid in' : 'none'}${household.coldDays > 1 ? ', COLD' : ''}.</p>`;
    }
    if (house?.built && p.level < 3 && p.upgradeTicksLeft === 0) {
      const check = this.sim.canUpgradePlot(p.id);
      if (check.ok) {
        html += `<button data-action="upgrade">Upgrade to level ${p.level + 1}</button>`;
      } else {
        html += `<p class="hint">To upgrade: ${check.reasons.join('; ')}</p>`;
      }
    }
    if (p.extension === null) {
      if (house?.built) {
        html += `<p class="hint">Backyard:</p>`;
        for (const key of Object.keys(BACKYARD_DATA) as BackyardExtension[]) {
          const data = BACKYARD_DATA[key];
          html += `<button data-action="ext:${key}" title="Costs ${data.costTimber} timber">${data.name}</button>`;
        }
      }
    } else {
      html += `<p>Backyard: ${BACKYARD_DATA[p.extension].name}</p>`;
    }
    return html;
  }

  private personHtml(p: NonNullable<ReturnType<InputController['selectedPerson']>>): string {
    const household = this.sim.households.get(p.householdId);
    const taskLabel: Record<string, string> = {
      idle: 'Idling',
      wander: 'Strolling',
      haul: 'Hauling goods',
      build: 'Building',
      lumber: 'Felling trees',
      extract: 'Working',
      gather: 'Foraging',
      process: 'Working the trade',
      farm: 'Working the fields',
    };
    let html = `<h3>Villager</h3><p>${taskLabel[p.task.kind] ?? p.task.kind}</p>`;
    if (household) {
      html += `<p>Family ${household.id}, ${household.memberIds.length} members, ${
        household.plotId !== null ? 'housed' : 'homeless'
      }</p>`;
    }
    return html;
  }
}
