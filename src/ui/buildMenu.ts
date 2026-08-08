import { InputController } from './inputController';
import { BUILDING_DATA, BuildingType } from '../data/buildingData';
import { GOOD_LIST, GOODS } from '../data/goodsData';
import { stockGet } from '../sim/entities';
import { RoadKind } from '../sim/world';
import { CRENELLATION_COST, PITCH_DITCH_COST_PITCH, PIT_COST_TIMBER, TrapKind, WALL_DATA, WallKind } from '../data/castleData';

interface Entry {
  label: string;
  tooltip: string;
  id: string;
  activate: () => void;
}

const CATEGORIES = ['Ground', 'Food', 'Industry', 'Town', 'Castle'] as const;
type Category = (typeof CATEGORIES)[number];

const BUILDING_CATEGORY: Partial<Record<BuildingType, Category>> = {
  [BuildingType.Stockpile]: 'Ground',
  [BuildingType.Granary]: 'Ground',
  [BuildingType.WoodcutterCamp]: 'Industry',
  [BuildingType.Quarry]: 'Industry',
  [BuildingType.IronMine]: 'Industry',
  [BuildingType.GoldMine]: 'Industry',
  [BuildingType.PitchRig]: 'Industry',
  [BuildingType.Farmhouse]: 'Food',
  [BuildingType.Mill]: 'Food',
  [BuildingType.Bakery]: 'Food',
  [BuildingType.ForagerHut]: 'Food',
  [BuildingType.FishingHut]: 'Food',
  [BuildingType.HuntersPost]: 'Food',
  [BuildingType.Pigsty]: 'Food',
  [BuildingType.GoatDairy]: 'Food',
  [BuildingType.SheepPasture]: 'Food',
  [BuildingType.HitchingPost]: 'Food',
  [BuildingType.Sawpit]: 'Industry',
  [BuildingType.SplittingBlock]: 'Industry',
  [BuildingType.CharcoalKiln]: 'Industry',
  [BuildingType.Tannery]: 'Industry',
  [BuildingType.Weaver]: 'Industry',
  [BuildingType.Tailor]: 'Industry',
  [BuildingType.Cobbler]: 'Industry',
  [BuildingType.Malthouse]: 'Industry',
  [BuildingType.Brewery]: 'Industry',
  [BuildingType.Tavern]: 'Town',
  [BuildingType.Well]: 'Town',
  [BuildingType.Chapel]: 'Town',
  [BuildingType.Church]: 'Town',
  [BuildingType.MarketSquare]: 'Town',
  [BuildingType.TradingPost]: 'Town',
  [BuildingType.LookoutTower]: 'Castle',
  [BuildingType.DefenceTurret]: 'Castle',
  [BuildingType.SquareTower]: 'Castle',
  [BuildingType.RoundTower]: 'Castle',
  [BuildingType.SmallGatehouse]: 'Castle',
  [BuildingType.LargeGatehouse]: 'Castle',
  [BuildingType.Brazier]: 'Castle',
};

/** Bottom-centre build menu: category tabs with cost tooltips. */
export class BuildMenu {
  private root = document.getElementById('buildmenu')!;
  private tabsEl = document.createElement('div');
  private itemsEl = document.createElement('div');
  private costEl = document.getElementById('paint-cost')!;
  private category: Category = 'Ground';

  constructor(private readonly input: InputController) {
    this.tabsEl.className = 'bm-tabs';
    this.itemsEl.className = 'bm-items';
    this.root.appendChild(this.tabsEl);
    this.root.appendChild(this.itemsEl);
    this.renderTabs();
    this.renderItems();
    input.onModeChange = () => this.highlight();

    window.addEventListener('keydown', (e) => {
      // Tab keys 1..5 would clash with speed; use Q W E R T.
      const idx = ['q', 'w', 'e', 'r', 't'].indexOf(e.key.toLowerCase());
      if (idx >= 0) {
        this.category = CATEGORIES[idx];
        this.renderTabs();
        this.renderItems();
      }
    });
  }

  /** Called each frame to show the live paint cost readout. */
  update(): void {
    const cost = this.input.paintCost();
    if (!cost) {
      this.costEl.style.display = 'none';
      return;
    }
    this.costEl.style.display = 'block';
    this.costEl.textContent = cost.label === 'free' ? 'Free' : `${cost.qty} ${cost.label}`;
  }

  private entriesFor(category: Category): Entry[] {
    const entries: Entry[] = [];
    if (category === 'Ground') {
      entries.push({
        label: 'Road',
        tooltip: 'Dirt road. Free; villagers also wear paths where they walk.',
        id: 'road-dirt',
        activate: () => this.input.setMode({ kind: 'road', road: RoadKind.Dirt }),
      });
      entries.push({
        label: 'Cobbles',
        tooltip: 'Cobbled road. 1 stone per tile; faster hauling, and fine townhouses demand it.',
        id: 'road-cobbled',
        activate: () => this.input.setMode({ kind: 'road', road: RoadKind.Cobbled }),
      });
      entries.push({
        label: 'Plot',
        tooltip: 'Burgage plot. Drag a rectangle beside a road; a family will build a home (2 timber).',
        id: 'plot',
        activate: () => this.input.setMode({ kind: 'plot' }),
      });
      entries.push({
        label: 'Field',
        tooltip: 'Field. Drag a rectangle of open ground, then set its crop rotation.',
        id: 'field',
        activate: () => this.input.setMode({ kind: 'field' }),
      });
    }
    if (category === 'Castle') {
      for (const kind of [WallKind.Palisade, WallKind.Stone, WallKind.HighStone, WallKind.Stairs, WallKind.WoodenGate]) {
        const def = WALL_DATA[kind]!;
        entries.push({
          label: def.name,
          tooltip: `${def.cost.qty} ${GOODS[def.cost.good].name.toLowerCase()} per tile. ${
            def.flammable ? 'Burns.' : 'Stands against fire.'
          }`,
          id: `wall-${kind}`,
          activate: () => this.input.setMode({ kind: 'wall', wall: kind }),
        });
      }
      entries.push({
        label: 'Crenellate',
        tooltip: `Add battlements to stone walls: ${CRENELLATION_COST} stone per tile. Halves incoming arrow fire.`,
        id: 'crenellate',
        activate: () => this.input.setMode({ kind: 'crenellate' }),
      });
      entries.push({
        label: 'Moat',
        tooltip: 'Designate a ditch. Labourers dig it; nothing crosses until it is filled in.',
        id: 'moat',
        activate: () => this.input.setMode({ kind: 'moat' }),
      });
      entries.push({
        label: 'Killing pit',
        tooltip: `Hidden pit, ${PIT_COST_TIMBER} timber. Claims the first enemy to blunder in.`,
        id: 'trap-pit',
        activate: () => this.input.setMode({ kind: 'trap', trap: TrapKind.KillingPit }),
      });
      entries.push({
        label: 'Pitch ditch',
        tooltip: `Pitch-soaked ground, ${PITCH_DITCH_COST_PITCH} pitch per tile. Waits for a brazier's flame.`,
        id: 'trap-pitch',
        activate: () => this.input.setMode({ kind: 'trap', trap: TrapKind.PitchDitch }),
      });
      entries.push({
        label: 'Raze wall',
        tooltip: 'Tear down your own wall pieces. No refund.',
        id: 'demolish-wall',
        activate: () => this.input.setMode({ kind: 'demolishWall' }),
      });
    }
    for (const type of Object.keys(BUILDING_CATEGORY).map((k) => Number(k) as BuildingType)) {
      if (BUILDING_CATEGORY[type] !== category) continue;
      const def = BUILDING_DATA[type];
      const costs = GOOD_LIST.filter((g) => stockGet(def.cost, g) > 0)
        .map((g) => `${stockGet(def.cost, g)} ${GOODS[g].name.toLowerCase()}`)
        .join(', ');
      const purse = def.purseCost ? `${costs ? ', ' : ''}${def.purseCost} purse gold` : '';
      entries.push({
        label: def.name,
        tooltip: `${def.description}${costs || purse ? ` Costs ${costs}${purse}.` : ''}`,
        id: `b${type}`,
        activate: () => this.input.setMode({ kind: 'placeBuilding', building: type }),
      });
    }
    return entries;
  }

  private renderTabs(): void {
    this.tabsEl.innerHTML = '';
    CATEGORIES.forEach((cat, i) => {
      const btn = document.createElement('button');
      btn.textContent = `${cat} (${['Q', 'W', 'E', 'R', 'T'][i]})`;
      btn.className = cat === this.category ? 'tab active' : 'tab';
      btn.addEventListener('click', () => {
        this.category = cat;
        this.renderTabs();
        this.renderItems();
      });
      this.tabsEl.appendChild(btn);
    });
  }

  private renderItems(): void {
    this.itemsEl.innerHTML = '';
    for (const entry of this.entriesFor(this.category)) {
      const btn = document.createElement('button');
      btn.textContent = entry.label;
      btn.title = entry.tooltip;
      btn.dataset.mode = entry.id;
      btn.addEventListener('click', entry.activate);
      this.itemsEl.appendChild(btn);
    }
    this.highlight();
  }

  private highlight(): void {
    const mode = this.input.mode;
    let active = '';
    switch (mode.kind) {
      case 'road':
        active = mode.road === RoadKind.Dirt ? 'road-dirt' : 'road-cobbled';
        break;
      case 'plot':
        active = 'plot';
        break;
      case 'field':
        active = 'field';
        break;
      case 'wall':
        active = `wall-${mode.wall}`;
        break;
      case 'crenellate':
        active = 'crenellate';
        break;
      case 'moat':
        active = 'moat';
        break;
      case 'demolishWall':
        active = 'demolish-wall';
        break;
      case 'trap':
        active = mode.trap === TrapKind.KillingPit ? 'trap-pit' : 'trap-pitch';
        break;
      case 'placeBuilding':
        active = `b${mode.building}`;
        break;
    }
    for (const btn of this.itemsEl.querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.mode === active);
    }
  }
}
