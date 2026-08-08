import { Simulation } from '../sim/simulation';
import { InputController } from './inputController';
import { BARRACKS_UNITS, MERCENARY_UNITS, RETINUE_MAX, UNITS, UnitType } from '../data/unitData';
import { GOODS } from '../data/goodsData';
import { canRecruit, armouryStock } from '../sim/systems/recruitment';
import { ENGINES, ENGINE_LIST, EngineType } from '../data/siegeData';
import { canBuildEngine, engineCost } from '../sim/systems/siege';

/** Recruitment and levy panel, opened from the top bar. */
export class ArmyPanel {
  private root = document.getElementById('army-panel')!;
  open = false;
  private lastHtml = '';

  constructor(
    private readonly sim: Simulation,
    private readonly input: InputController,
  ) {
    this.root.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const recruit = target.dataset.recruit;
      if (recruit !== undefined) {
        this.sim.issue({ type: 'recruit', unit: Number(recruit) as UnitType });
        return;
      }
      const engine = target.dataset.engine;
      if (engine !== undefined) {
        this.sim.issue({ type: 'buildEngine', engine: Number(engine) as EngineType });
        return;
      }
      if (target.dataset.action === 'braziers') {
        this.sim.issue({ type: 'lightBraziers' });
        return;
      }
      if (target.dataset.action === 'ladder') {
        this.sim.issue({ type: 'placeLadder', unitIds: [...this.input.selectedUnits] });
        return;
      }
      if (target.dataset.action === 'muster') {
        this.sim.issue({ type: 'musterMilitia', count: Number(target.dataset.count ?? 5) });
      } else if (target.dataset.action === 'disband') {
        this.sim.issue({ type: 'disbandMilitia' });
      }
    });
  }

  toggle(): void {
    this.open = !this.open;
  }

  update(): void {
    this.root.style.display = this.open ? 'block' : 'none';
    if (!this.open) return;
    let html = `<h3>The host</h3>`;

    let regulars = 0;
    let militia = 0;
    let mercenaries = 0;
    let wages = 0;
    for (const unit of this.sim.units.values()) {
      if (unit.faction !== 0) continue;
      const def = UNITS[unit.type];
      if (unit.militia) militia++;
      else if (def.wagePerMinute > 0) mercenaries++;
      else regulars++;
      wages += def.wagePerMinute;
    }
    html += `<p>${regulars} regulars, ${militia} militia, ${mercenaries} sellswords${
      wages > 0 ? ` (${wages.toFixed(1)} gold per minute in wages)` : ''
    }. Retinue ${this.sim.retinueCount()}/${RETINUE_MAX}.</p>`;
    if (this.sim.recruitQueue.length > 0) html += `<p>${this.sim.recruitQueue.length} in training</p>`;

    html += `<h4>The levy</h4><p class="hint">Every villager mustered is a villager not working, and their deaths grieve the whole settlement.</p>`;
    html += `<button data-action="muster" data-count="5">Muster five</button>`;
    html += `<button data-action="muster" data-count="20">Call the whole levy</button>`;
    html += `<button data-action="disband">Send them home</button>`;

    html += `<h4>Barracks</h4>`;
    html += this.recruitList(BARRACKS_UNITS);
    html += `<h4>Mercenary post</h4>`;
    html += this.recruitList(MERCENARY_UNITS);
    html += `<h4>Retinue</h4>`;
    html += this.recruitList([UnitType.RetinueGuard]);

    html += `<h4>Siege works</h4>`;
    html += this.recruitList([UnitType.Engineer, UnitType.Ladderman, UnitType.Tunneller]);
    html += `<div class="recruit-row">`;
    for (const type of ENGINE_LIST) {
      const def = ENGINES[type];
      const cost = engineCost(this.sim, type);
      const check = canBuildEngine(this.sim, type);
      const title = `${def.description} ${cost.gold} gold and ${cost.planks} planks, ${def.crew} engineers.${
        check.ok ? '' : ` (${check.reason})`
      }`;
      html += `<button data-engine="${type}" title="${title}" ${check.ok ? '' : 'disabled'}>${def.name} ${cost.gold}g</button>`;
    }
    html += `</div>`;
    if (this.sim.siegeEngines.size > 0) {
      const counts = new Map<EngineType, number>();
      for (const e of this.sim.siegeEngines.values()) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);
      html += `<p>In the field: ${[...counts.entries()].map(([t, n]) => `${n} ${ENGINES[t].name.toLowerCase()}`).join(', ')}</p>`;
    }
    if (this.sim.engineQueue.length > 0) html += `<p>${this.sim.engineQueue.length} engine(s) under construction</p>`;
    html += `<button data-action="braziers">Light the braziers</button>`;
    html += `<button data-action="ladder">Set ladders (selected)</button>`;

    if (html !== this.lastHtml) {
      this.lastHtml = html;
      this.root.innerHTML = html;
    }
  }

  private recruitList(types: UnitType[]): string {
    let html = '<div class="recruit-row">';
    for (const type of types) {
      const def = UNITS[type];
      const check = canRecruit(this.sim, type);
      const kit =
        def.equipment.length > 0
          ? ` Needs ${def.equipment.map((g) => `${GOODS[g].name.toLowerCase()} (${armouryStock(this.sim, g)} in store)`).join(', ')}.`
          : '';
      const wage = def.wagePerMinute > 0 ? ` Wage ${def.wagePerMinute}/min.` : '';
      const title = `${def.hp} hit points, ${def.damage} ${def.damageType}${
        def.range > 0 ? ` at range ${def.range}` : ''
      }, ${def.armour} armour.${kit}${wage}${check.ok ? '' : ` (${check.reason})`}`;
      html += `<button data-recruit="${type}" title="${title}" ${check.ok ? '' : 'disabled'}>${def.name} ${def.cost}g</button>`;
    }
    return html + '</div>';
  }

  /** Selected-army summary for the selection panel. */
  selectionSummary(): string {
    if (this.input.selectedUnits.size === 0) return '';
    const counts = new Map<UnitType, number>();
    let stance = '';
    for (const id of this.input.selectedUnits) {
      const unit = this.sim.units.get(id);
      if (!unit) continue;
      counts.set(unit.type, (counts.get(unit.type) ?? 0) + 1);
      stance = unit.stance;
    }
    if (counts.size === 0) return '';
    const parts = [...counts.entries()].map(([type, n]) => `${n} ${UNITS[type].name.toLowerCase()}${n > 1 ? 's' : ''}`);
    const stanceLabel = stance === 'aggressive' ? 'Aggressive' : stance === 'defensive' ? 'Defensive' : 'Standing ground';
    return `<h3>Selected</h3><p>${parts.join(', ')}</p><p class="hint">${stanceLabel}. Right click to order, A then right click to attack-move, P to patrol, S to halt, Z to change stance, ctrl+digit to set a group, alt+digit to recall it.</p>`;
  }
}
