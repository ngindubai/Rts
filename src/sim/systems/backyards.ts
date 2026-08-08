import type { Simulation } from '../simulation';
import { stockAdd } from '../entities';
import { Good } from '../../data/goodsData';
import { BACKYARD_DATA, BackyardExtension } from '../../data/economyData';
import { TICKS_PER_SECOND } from '../../data/config';
import { Season } from '../calendar';
import { BuildingType } from '../../data/buildingData';

const EXTENSION_GOOD: Record<BackyardExtension, Good> = {
  garden: Good.Vegetables,
  coop: Good.Eggs,
  goatShed: Good.Cheese,
  orchard: Good.Apples,
};

/**
 * Backyard extensions quietly feed the family: their trickle goes
 * straight into a granary. The physical trip is abstracted until
 * market stalls arrive in M3.
 */
export function updateBackyards(sim: Simulation): void {
  const season = sim.calendar.season;
  for (const plot of sim.plots.values()) {
    if (plot.extension === null || plot.householdId === null) continue;
    const house = sim.buildings.get(plot.houseId);
    if (!house || !house.built) continue;
    // Seasonal windows: gardens rest in winter, orchards crop in autumn.
    if (plot.extension === 'garden' && season === Season.Winter) continue;
    if (plot.extension === 'orchard' && season !== Season.Autumn) continue;
    plot.extensionTicks--;
    if (plot.extensionTicks > 0) continue;
    const data = BACKYARD_DATA[plot.extension];
    plot.extensionTicks = data.periodSeconds * TICKS_PER_SECOND;
    const good = EXTENSION_GOOD[plot.extension];
    let qty: number = data.qty;
    if (plot.extension === 'orchard' && sim.hasDev('orchardry')) qty = Math.ceil(qty * 1.5);
    for (const b of sim.buildings.values()) {
      if (b.built && b.type === BuildingType.Granary) {
        stockAdd(b.stock, good, qty);
        sim.recordProduction(good, qty);
        if (plot.extension === 'garden' && sim.hasDev('beeKeeping')) {
          stockAdd(b.stock, Good.Honey, 1);
          sim.recordProduction(Good.Honey, 1);
        }
        break;
      }
    }
  }
}
