import type { Simulation } from '../simulation';
import { Bandit, stockAdd, stockGet, stockTotal } from '../entities';
import { BUILDING_DATA } from '../../data/buildingData';
import { GOOD_LIST } from '../../data/goodsData';
import {
  BANDIT_SPEED,
  LOOT_PER_BANDIT,
  RAID_INTERVAL_SECONDS,
  RAID_PARTY_MIN,
  RAID_PARTY_MAX,
} from '../../data/banditData';
import { FEAR_PER_RAID, FEAR_CAP } from '../../data/tradeData';
import { TICKS_PER_SECOND, TICKS_PER_SEASON } from '../../data/config';
import { findPath, adjacentTiles } from '../path';
import { TrapKind } from '../../data/castleData';

/**
 * Bandit camps send small raiding parties at the village's stores and
 * caravans. Until soldiers exist (M6) the village cannot stop them;
 * wall and gate placement (M5) and militia (M6) are the answers.
 */
export function updateBandits(sim: Simulation): void {
  for (const camp of sim.banditCamps.values()) {
    if (!camp.alive) continue;
    camp.raidTicks--;
    if (camp.raidTicks <= 0) {
      camp.raidTicks = RAID_INTERVAL_SECONDS * TICKS_PER_SECOND;
      const party = sim.rng.range(RAID_PARTY_MIN, RAID_PARTY_MAX);
      for (let i = 0; i < party; i++) {
        const spot = sim.findWalkableNear(camp.x + sim.rng.range(-2, 2), camp.y + sim.rng.range(-2, 2));
        const bandit: Bandit = {
          id: sim.nextBanditIdValue(),
          campId: camp.id,
          x: spot.x,
          y: spot.y,
          px: spot.x,
          py: spot.y,
          path: null,
          pathIdx: 0,
          state: 'toTarget',
          targetBuildingId: null,
          targetCaravanId: null,
          carrying: 0,
          workTicks: 0,
        };
        sim.bandits.set(bandit.id, bandit);
      }
    }
  }

  for (const bandit of [...sim.bandits.values()]) {
    bandit.px = bandit.x;
    bandit.py = bandit.y;
    updateBandit(sim, bandit);
  }

  sim.fear = Math.max(0, sim.fear - (FEAR_PER_RAID * 1) / TICKS_PER_SEASON);
}

function updateBandit(sim: Simulation, bandit: Bandit): void {
  switch (bandit.state) {
    case 'toTarget': {
      if (bandit.targetBuildingId === null && bandit.targetCaravanId === null) {
        // Caravans on the road are the juiciest prize.
        let bestCaravan = null;
        let bestDist = Infinity;
        for (const c of sim.caravans.values()) {
          if (c.state !== 'outbound' && c.state !== 'returning') continue;
          if (c.robbed || (c.mode === 'export' && c.qty === 0)) continue;
          const d = Math.abs(c.x - bandit.x) + Math.abs(c.y - bandit.y);
          if (d < bestDist) {
            bestDist = d;
            bestCaravan = c;
          }
        }
        if (bestCaravan && bestDist < 60) {
          bandit.targetCaravanId = bestCaravan.id;
        } else {
          // Otherwise the nearest stocked storage building.
          let bestBuilding = null;
          let bestBDist = Infinity;
          for (const b of sim.buildings.values()) {
            if (!b.built || BUILDING_DATA[b.type].kind !== 'storage' || stockTotal(b.stock) === 0) continue;
            const d = Math.abs(b.x - bandit.x) + Math.abs(b.y - bandit.y);
            if (d < bestBDist) {
              bestBDist = d;
              bestBuilding = b;
            }
          }
          if (bestBuilding) bandit.targetBuildingId = bestBuilding.id;
          else {
            flee(sim, bandit);
            return;
          }
        }
      }

      if (bandit.targetCaravanId !== null) {
        const caravan = sim.caravans.get(bandit.targetCaravanId);
        if (!caravan || caravan.robbed) {
          bandit.targetCaravanId = null;
          return;
        }
        // Chase: re-path towards the caravan's current tile.
        if (!bandit.path || bandit.pathIdx >= bandit.path.length || sim.tick % 40 === 0) {
          const path = findPath(sim.world, Math.round(bandit.x), Math.round(bandit.y), Math.round(caravan.x), Math.round(caravan.y), { hostile: true });
          if (!path) {
            bandit.targetCaravanId = null;
            return;
          }
          bandit.path = path;
          bandit.pathIdx = 0;
        }
        moveBandit(sim, bandit);
        if (Math.hypot(caravan.x - bandit.x, caravan.y - bandit.y) < 1.2) {
          // Robbery: the whole cargo is lost.
          caravan.robbed = true;
          caravan.qty = 0;
          bandit.carrying = LOOT_PER_BANDIT;
          sim.fear = Math.min(FEAR_CAP, sim.fear + FEAR_PER_RAID);
          flee(sim, bandit);
        }
        return;
      }

      const building = bandit.targetBuildingId !== null ? sim.buildings.get(bandit.targetBuildingId) : null;
      if (!building || stockTotal(building.stock) === 0) {
        bandit.targetBuildingId = null;
        return;
      }
      if (!bandit.path || bandit.pathIdx >= bandit.path.length) {
        if (isAdjacent(bandit, building.x, building.y, building.w, building.h)) {
          bandit.state = 'stealing';
          bandit.workTicks = 3 * TICKS_PER_SECOND;
          return;
        }
        const candidates = adjacentTiles(sim.world, building.x, building.y, building.w, building.h, Math.round(bandit.x), Math.round(bandit.y), { hostile: true });
        let found = false;
        for (let i = 0; i < Math.min(4, candidates.length); i++) {
          const path = findPath(sim.world, Math.round(bandit.x), Math.round(bandit.y), candidates[i].x, candidates[i].y, { hostile: true });
          if (path) {
            bandit.path = path;
            bandit.pathIdx = 0;
            found = true;
            break;
          }
        }
        if (!found) {
          flee(sim, bandit);
          return;
        }
      }
      moveBandit(sim, bandit);
      if (bandit.pathIdx >= (bandit.path?.length ?? 0) && isAdjacent(bandit, building.x, building.y, building.w, building.h)) {
        bandit.state = 'stealing';
        bandit.workTicks = 3 * TICKS_PER_SECOND;
      }
      return;
    }
    case 'stealing': {
      const building = bandit.targetBuildingId !== null ? sim.buildings.get(bandit.targetBuildingId) : null;
      if (!building) {
        flee(sim, bandit);
        return;
      }
      bandit.workTicks--;
      if (bandit.workTicks > 0) return;
      let stolen = 0;
      for (const good of GOOD_LIST) {
        while (stolen < LOOT_PER_BANDIT && stockGet(building.stock, good) > 0) {
          stockAdd(building.stock, good, -1);
          stolen++;
        }
        if (stolen >= LOOT_PER_BANDIT) break;
      }
      bandit.carrying = stolen;
      if (stolen > 0) sim.fear = Math.min(FEAR_CAP, sim.fear + FEAR_PER_RAID);
      flee(sim, bandit);
      return;
    }
    case 'fleeing': {
      if (moveBandit(sim, bandit)) {
        sim.bandits.delete(bandit.id);
      }
      return;
    }
    case 'roaming': {
      if (moveBandit(sim, bandit)) sim.bandits.delete(bandit.id);
      return;
    }
  }
}

function flee(sim: Simulation, bandit: Bandit): void {
  const camp = sim.banditCamps.get(bandit.campId);
  const home = camp ? { x: camp.x, y: camp.y } : { x: 1, y: 1 };
  const spot = sim.findWalkableNear(home.x, home.y);
  const path = findPath(sim.world, Math.round(bandit.x), Math.round(bandit.y), spot.x, spot.y, { hostile: true });
  if (!path) {
    sim.bandits.delete(bandit.id);
    return;
  }
  bandit.state = 'fleeing';
  bandit.path = path;
  bandit.pathIdx = 0;
}

function isAdjacent(bandit: Bandit, x: number, y: number, w: number, h: number): boolean {
  const px = Math.round(bandit.x);
  const py = Math.round(bandit.y);
  return px >= x - 1 && px <= x + w && py >= y - 1 && py <= y + h;
}

function moveBandit(sim: Simulation, bandit: Bandit): boolean {
  if (!bandit.path || bandit.pathIdx >= bandit.path.length) return true;
  let budget = BANDIT_SPEED / TICKS_PER_SECOND;
  while (budget > 0 && bandit.pathIdx < bandit.path.length) {
    const node = bandit.path[bandit.pathIdx];
    const dx = node.x - bandit.x;
    const dy = node.y - bandit.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= budget) {
      bandit.x = node.x;
      bandit.y = node.y;
      budget -= dist;
      bandit.pathIdx++;
      // Hidden killing pits claim unwary raiders.
      const idx = sim.world.idx(node.x, node.y);
      if (sim.world.traps[idx] === TrapKind.KillingPit) {
        sim.world.traps[idx] = TrapKind.None;
        sim.world.markChanged(idx);
        sim.bandits.delete(bandit.id);
        return false;
      }
    } else {
      bandit.x += (dx / dist) * budget;
      bandit.y += (dy / dist) * budget;
      budget = 0;
    }
  }
  return bandit.pathIdx >= bandit.path.length;
}
