import type { Simulation } from '../simulation';
import { Building, Caravan, stockAdd, stockGet } from '../entities';
import { BuildingType } from '../../data/buildingData';
import { Good } from '../../data/goodsData';
import {
  BASE_PRICES,
  BETTER_PRICES_BONUS,
  CARAVAN_AWAY_SECONDS,
  CARAVAN_CAPACITY,
  HEAVY_CARAVAN_MULT,
  MAX_CARAVANS,
  PRICE_DRIFT_CAP,
  PRICE_DRIFT_DECAY,
  PRICE_DRIFT_PER_UNIT,
  TAX_INCOME_PER_DAY,
  TITHE_INCOME_PER_DAY,
  TRADE_SCAN_INTERVAL,
} from '../../data/tradeData';
import { TICKS_PER_DAY, TICKS_PER_SECOND } from '../../data/config';
import { findPath } from '../path';

/** Effective sale price after drift and developments. */
export function exportPrice(sim: Simulation, good: Good): number {
  const base = BASE_PRICES[good] ?? 1;
  const drift = Math.min(PRICE_DRIFT_CAP, (sim.tradeVolume[good] ?? 0) * PRICE_DRIFT_PER_UNIT);
  const bonus = sim.hasDev('betterPrices') ? 1 + BETTER_PRICES_BONUS : 1;
  return base * (1 - drift) * bonus;
}

/** Effective purchase price after drift and developments. */
export function importPrice(sim: Simulation, good: Good): number {
  const base = BASE_PRICES[good] ?? 1;
  const drift = Math.min(PRICE_DRIFT_CAP, (sim.tradeVolume[good] ?? 0) * PRICE_DRIFT_PER_UNIT);
  const bonus = sim.hasDev('betterPrices') ? 1 - BETTER_PRICES_BONUS : 1;
  return base * (1 + drift) * bonus;
}

export function caravanCapacity(sim: Simulation): number {
  return Math.round(CARAVAN_CAPACITY * (sim.hasDev('heavyCaravans') ? HEAVY_CARAVAN_MULT : 1));
}

export function maxCaravans(sim: Simulation): number {
  return MAX_CARAVANS + (sim.hasDev('extraRoutes') ? 1 : 0);
}

/**
 * Ledger income (taxes and tithe) plus caravan dispatch and movement.
 * Caravans physically travel to the map edge, spend time at the fair,
 * and can be robbed on the road.
 */
export function updateTrade(sim: Simulation): void {
  collectLedgers(sim);
  if (sim.tick % TRADE_SCAN_INTERVAL === 0) {
    for (const good in sim.tradeVolume) {
      sim.tradeVolume[good as unknown as Good]! *= PRICE_DRIFT_DECAY;
    }
    dispatchCaravans(sim);
  }
  moveCaravans(sim);
}

function collectLedgers(sim: Simulation): void {
  // Plot taxes into the town treasury.
  let taxPerDay = 0;
  for (const plot of sim.plots.values()) {
    if (plot.householdId === null) continue;
    if (plot.level === 2) taxPerDay += TAX_INCOME_PER_DAY[sim.taxLevel];
    else if (plot.level >= 3) taxPerDay += TAX_INCOME_PER_DAY[sim.taxLevel] * 2;
  }
  sim.treasuryDebt += taxPerDay / TICKS_PER_DAY;
  if (sim.treasuryDebt >= 1) {
    const coins = Math.floor(sim.treasuryDebt);
    sim.treasuryDebt -= coins;
    sim.treasury += coins;
  }
  // Tithe into the lord's purse.
  sim.purseDebt += (sim.households.size * TITHE_INCOME_PER_DAY[sim.titheLevel]) / TICKS_PER_DAY;
  if (sim.purseDebt >= 1) {
    const coins = Math.floor(sim.purseDebt);
    sim.purseDebt -= coins;
    sim.purse += coins;
  }
}

function tradingPost(sim: Simulation): Building | null {
  for (const b of sim.buildings.values()) {
    if (b.built && b.type === BuildingType.TradingPost) return b;
  }
  return null;
}

function dispatchCaravans(sim: Simulation): void {
  const post = tradingPost(sim);
  if (!post) return;
  if (sim.caravans.size >= maxCaravans(sim)) return;
  const capacity = caravanCapacity(sim);

  for (const good of Object.keys(sim.tradeRules).map((k) => Number(k) as Good)) {
    if (sim.caravans.size >= maxCaravans(sim)) break;
    const rule = sim.tradeRules[good];
    if (!rule || !rule.established || rule.mode === 'off') continue;
    // One caravan per good at a time keeps the roads readable.
    let busy = false;
    for (const c of sim.caravans.values()) {
      if (c.good === good) {
        busy = true;
        break;
      }
    }
    if (busy) continue;

    if (rule.mode === 'export') {
      let available = 0;
      for (const b of sim.storagesAccepting(good)) {
        available += stockGet(b.stock, good) - stockGet(b.reservedStock, good);
      }
      const surplus = available - rule.max;
      if (surplus < 1) continue;
      const qty = Math.min(capacity, surplus);
      if (!sim.takeFromStorage(good, qty)) continue;
      spawnCaravan(sim, post, 'export', good, qty, exportPrice(sim, good) * qty);
    } else {
      let stock = 0;
      for (const b of sim.storagesAccepting(good)) stock += stockGet(b.stock, good);
      const wanted = rule.min - stock;
      if (wanted < 1) continue;
      const qty = Math.min(capacity, wanted);
      const cost = Math.ceil(importPrice(sim, good) * qty);
      if (sim.treasury < cost) continue;
      sim.treasury -= cost;
      spawnCaravan(sim, post, 'import', good, qty, cost);
    }
  }
}

function spawnCaravan(sim: Simulation, post: Building, mode: 'import' | 'export', good: Good, qty: number, value: number): void {
  const start = sim.findWalkableNear(post.x + 1, post.y + post.h);
  const caravan: Caravan = {
    id: sim.nextCaravanIdValue(),
    x: start.x,
    y: start.y,
    px: start.x,
    py: start.y,
    path: null,
    pathIdx: 0,
    state: 'loading',
    mode,
    good,
    qty: mode === 'export' ? qty : 0,
    value,
    awayTicks: 0,
    postId: post.id,
    robbed: false,
  };
  // Imports remember what they went to fetch.
  if (mode === 'import') caravan.qty = qty;
  sim.caravans.set(caravan.id, caravan);
}

/** Nearest walkable border tile, the caravan's exit. */
function edgeTarget(sim: Simulation, x: number, y: number): { x: number; y: number } {
  const w = sim.world.width;
  const h = sim.world.height;
  const candidates = [
    { x: 1, y: Math.round(y) },
    { x: w - 2, y: Math.round(y) },
    { x: Math.round(x), y: 1 },
    { x: Math.round(x), y: h - 2 },
  ];
  candidates.sort((a, b) => Math.abs(a.x - x) + Math.abs(a.y - y) - (Math.abs(b.x - x) + Math.abs(b.y - y)));
  for (const c of candidates) {
    const spot = sim.findWalkableNear(c.x, c.y);
    return spot;
  }
  return { x: 1, y: 1 };
}

const CARAVAN_SPEED = 1.6;

function moveCaravans(sim: Simulation): void {
  for (const caravan of [...sim.caravans.values()]) {
    caravan.px = caravan.x;
    caravan.py = caravan.y;
    switch (caravan.state) {
      case 'loading': {
        const target = edgeTarget(sim, caravan.x, caravan.y);
        const path = findPath(sim.world, Math.round(caravan.x), Math.round(caravan.y), target.x, target.y);
        if (!path) {
          // Trapped: refund and disband.
          refundCaravan(sim, caravan);
          sim.caravans.delete(caravan.id);
          break;
        }
        caravan.path = path;
        caravan.pathIdx = 0;
        caravan.state = 'outbound';
        break;
      }
      case 'outbound': {
        if (moveCaravan(caravan)) {
          caravan.state = 'away';
          caravan.awayTicks = CARAVAN_AWAY_SECONDS * TICKS_PER_SECOND;
        }
        break;
      }
      case 'away': {
        caravan.awayTicks--;
        if (caravan.awayTicks <= 0) {
          const post = sim.buildings.get(caravan.postId);
          if (!post) {
            sim.caravans.delete(caravan.id);
            break;
          }
          const home = sim.findWalkableNear(post.x + 1, post.y + post.h);
          const path = findPath(sim.world, Math.round(caravan.x), Math.round(caravan.y), home.x, home.y);
          if (!path) {
            sim.caravans.delete(caravan.id);
            break;
          }
          caravan.path = path;
          caravan.pathIdx = 0;
          caravan.state = 'returning';
        }
        break;
      }
      case 'returning': {
        if (moveCaravan(caravan)) {
          settleCaravan(sim, caravan);
          sim.caravans.delete(caravan.id);
        }
        break;
      }
      case 'unloading':
        break;
    }
  }
}

function settleCaravan(sim: Simulation, caravan: Caravan): void {
  if (caravan.robbed) return; // the road took everything
  if (caravan.mode === 'export') {
    sim.treasury += Math.round(caravan.value);
    sim.tradeVolume[caravan.good] = (sim.tradeVolume[caravan.good] ?? 0) + caravan.qty;
  } else {
    // Imported goods land in storage directly.
    const storages = sim.storagesAccepting(caravan.good);
    if (storages.length > 0) stockAdd(storages[0].stock, caravan.good, caravan.qty);
    sim.tradeVolume[caravan.good] = (sim.tradeVolume[caravan.good] ?? 0) + caravan.qty;
  }
}

function refundCaravan(sim: Simulation, caravan: Caravan): void {
  if (caravan.mode === 'export' && !caravan.robbed) {
    const storages = sim.storagesAccepting(caravan.good);
    if (storages.length > 0) stockAdd(storages[0].stock, caravan.good, caravan.qty);
  } else if (caravan.mode === 'import') {
    sim.treasury += Math.round(caravan.value);
  }
}

function moveCaravan(caravan: Caravan): boolean {
  if (!caravan.path || caravan.pathIdx >= caravan.path.length) return true;
  let budget = CARAVAN_SPEED / TICKS_PER_SECOND;
  while (budget > 0 && caravan.pathIdx < caravan.path.length) {
    const node = caravan.path[caravan.pathIdx];
    const dx = node.x - caravan.x;
    const dy = node.y - caravan.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= budget) {
      caravan.x = node.x;
      caravan.y = node.y;
      budget -= dist;
      caravan.pathIdx++;
    } else {
      caravan.x += (dx / dist) * budget;
      caravan.y += (dy / dist) * budget;
      budget = 0;
    }
  }
  return caravan.pathIdx >= caravan.path.length;
}
