import { CalendarState, Season, SEASON_NAMES } from '../sim/calendar';
import { OverlayMode } from '../render/terrainRenderer';
import { Simulation } from '../sim/simulation';
import { Good, GOODS } from '../data/goodsData';
import { SETTLEMENT_LEVELS } from '../data/developmentData';
import { PERSONALITIES } from '../data/aiData';

const SHOWN_GOODS: Good[] = [Good.Timber, Good.Stone, Good.IronOre, Good.Gold, Good.Pitch];

/** Thin DOM wrapper for the top bar readouts. */
export class TopBar {
  private calendarEl = document.getElementById('tb-calendar')!;
  private speedEl = document.getElementById('tb-speed')!;
  private overlayEl = document.getElementById('tb-overlay')!;
  private goodsEl = document.getElementById('tb-goods')!;
  private familiesEl = document.getElementById('tb-families')!;
  private foodEl = document.getElementById('tb-food')!;
  private crunchBtn = document.getElementById('tb-crunch') as HTMLButtonElement;
  private approvalEl = document.getElementById('tb-approval')!;
  private settlementEl = document.getElementById('tb-settlement')!;
  private ledgersEl = document.getElementById('tb-ledgers')!;
  private rationsEl = document.getElementById('tb-rations') as HTMLSelectElement;
  private lastGoodsText = '';
  private approvalTrendSample = 50;

  private armyEl = document.getElementById('tb-army')!;
  private warEl = document.getElementById('tb-war')!;

  constructor(
    sim: Simulation,
    onApprovalClick?: () => void,
    onSettlementClick?: () => void,
    onLedgersClick?: () => void,
    onArmyClick?: () => void,
  ) {
    this.ledgersEl.addEventListener('click', () => onLedgersClick?.());
    this.armyEl.addEventListener('click', () => onArmyClick?.());
    this.crunchBtn.addEventListener('click', () => {
      sim.issue({ type: 'setHarvestCrunch', on: !sim.harvestCrunch });
    });
    this.approvalEl.addEventListener('click', () => onApprovalClick?.());
    this.settlementEl.addEventListener('click', () => onSettlementClick?.());
    this.rationsEl.addEventListener('change', () => {
      sim.issue({ type: 'setRations', level: Number(this.rationsEl.value) });
    });
    window.setInterval(() => {
      this.approvalTrendSample = sim.settlementApproval;
    }, 20000);
  }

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

    const stats = sim.granaryStats();
    const days = Number.isFinite(stats.daysRemaining) ? `${stats.daysRemaining.toFixed(0)}d` : '-';
    this.foodEl.textContent = `Food ${stats.totalFood} (${days})`;
    this.foodEl.classList.toggle('low', Number.isFinite(stats.daysRemaining) && stats.daysRemaining < 24);

    const autumn = calendar.season === Season.Autumn;
    this.crunchBtn.style.display = autumn || sim.harvestCrunch ? 'inline-block' : 'none';
    this.crunchBtn.classList.toggle('active', sim.harvestCrunch);
    this.crunchBtn.textContent = sim.harvestCrunch ? 'Harvest crunch: on' : 'All hands to the harvest';

    const approval = sim.settlementApproval;
    const trend = approval > this.approvalTrendSample + 0.5 ? ' ^' : approval < this.approvalTrendSample - 0.5 ? ' v' : '';
    this.approvalEl.textContent = `Approval ${approval.toFixed(0)}${trend}`;
    this.approvalEl.classList.toggle('low', approval < 50);

    const level = SETTLEMENT_LEVELS[sim.settlementLevelIdx];
    this.settlementEl.textContent = `${level.name}${sim.devPoints > 0 ? ` (${sim.devPoints} pts)` : ''}`;

    if (Number(this.rationsEl.value) !== sim.rations) this.rationsEl.value = String(sim.rations);

    this.ledgersEl.textContent = `Treasury ${sim.treasury}  Purse ${sim.purse}`;

    let soldiers = 0;
    let militia = 0;
    for (const unit of sim.units.values()) {
      if (unit.faction !== 0) continue;
      soldiers++;
      if (unit.militia) militia++;
    }
    this.armyEl.textContent = `Host ${soldiers}${militia > 0 ? ` (${militia} levy)` : ''}`;

    if (sim.lords.size > 0) {
      const alive = [...sim.lords.values()].filter((l) => l.alive);
      this.warEl.textContent =
        sim.winner !== null
          ? sim.winner === 0
            ? 'Victory: the region is yours'
            : `Defeat: ${PERSONALITIES[sim.lords.get(sim.winner)!.personalityId].name} holds the region`
          : `Rivals: ${alive.map((l) => PERSONALITIES[l.personalityId].name.replace('The ', '')).join(', ')}`;
    } else {
      this.warEl.textContent = '';
    }
  }
}
