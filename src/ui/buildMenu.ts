import { InputController } from './inputController';
import { BUILDING_DATA, PLACEABLE_BUILDINGS } from '../data/buildingData';
import { GOOD_LIST, GOODS } from '../data/goodsData';
import { stockGet } from '../sim/entities';
import { RoadKind } from '../sim/world';

/** Bottom-centre build menu with cost tooltips. */
export class BuildMenu {
  private root = document.getElementById('buildmenu')!;

  constructor(private readonly input: InputController) {
    this.render();
    input.onModeChange = () => this.highlight();
  }

  private render(): void {
    this.root.innerHTML = '';
    this.addButton('Road', 'Dirt road. Free; villagers also wear paths where they walk.', 'road-dirt', () =>
      this.input.setMode({ kind: 'road', road: RoadKind.Dirt }),
    );
    this.addButton('Cobbles', 'Cobbled road. 1 stone per tile; faster hauling.', 'road-cobbled', () =>
      this.input.setMode({ kind: 'road', road: RoadKind.Cobbled }),
    );
    this.addButton('Plot', 'Burgage plot. Drag a rectangle beside a road; a family will build a home (2 timber).', 'plot', () =>
      this.input.setMode({ kind: 'plot' }),
    );
    this.addButton('Field', 'Field. Drag a rectangle of open ground, then set its crop rotation.', 'field', () =>
      this.input.setMode({ kind: 'field' }),
    );
    for (const type of PLACEABLE_BUILDINGS) {
      const def = BUILDING_DATA[type];
      const costs = GOOD_LIST.filter((g) => stockGet(def.cost, g) > 0)
        .map((g) => `${stockGet(def.cost, g)} ${GOODS[g].name.toLowerCase()}`)
        .join(', ');
      this.addButton(def.name, `${def.description}${costs ? ` Costs ${costs}.` : ''}`, `b${type}`, () =>
        this.input.setMode({ kind: 'placeBuilding', building: type }),
      );
    }
  }

  private addButton(label: string, tooltip: string, id: string, onClick: () => void): void {
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.title = tooltip;
    btn.dataset.mode = id;
    btn.addEventListener('click', onClick);
    this.root.appendChild(btn);
  }

  private highlight(): void {
    const mode = this.input.mode;
    const active =
      mode.kind === 'road'
        ? mode.road === RoadKind.Dirt
          ? 'road-dirt'
          : 'road-cobbled'
        : mode.kind === 'plot'
          ? 'plot'
          : mode.kind === 'field'
            ? 'field'
            : mode.kind === 'placeBuilding'
              ? `b${mode.building}`
              : '';
    for (const btn of this.root.querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.mode === active);
    }
  }
}
