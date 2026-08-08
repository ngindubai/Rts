import { Good } from './goodsData';
import { StockTable } from './goodsData';

/** Settlement levels, gated by counts of upgraded plots. */
export interface SettlementLevelDef {
  name: string;
  level2Plots: number;
  level3Plots: number;
  /** Development points granted on reaching this level. */
  points: number;
}

export const SETTLEMENT_LEVELS: SettlementLevelDef[] = [
  { name: 'Hamlet', level2Plots: 0, level3Plots: 0, points: 0 },
  { name: 'Village', level2Plots: 3, level3Plots: 0, points: 2 },
  { name: 'Large Village', level2Plots: 6, level3Plots: 0, points: 2 },
  { name: 'Town', level2Plots: 10, level3Plots: 3, points: 2 },
  { name: 'Fortified Town', level2Plots: 14, level3Plots: 6, points: 2 },
];

export type DevBranch = 'farming' | 'industry' | 'trade' | 'warcraft';

export interface DevNodeDef {
  id: string;
  branch: DevBranch;
  name: string;
  description: string;
  cost: number;
}

export const DEV_NODES: DevNodeDef[] = [
  { id: 'heavyPlough', branch: 'farming', name: 'Heavy plough', description: 'Oxen plough half again as fast.', cost: 1 },
  { id: 'orchardry', branch: 'farming', name: 'Orchardry', description: 'Backyard orchards crop half again as heavily.', cost: 1 },
  { id: 'beeKeeping', branch: 'farming', name: 'Bee keeping', description: 'Vegetable gardens also yield honey, a new food.', cost: 1 },
  { id: 'fieldDrainage', branch: 'farming', name: 'Field drainage', description: 'Fields may be laid on drained marsh.', cost: 1 },
  { id: 'deepMining', branch: 'industry', name: 'Deep mining', description: 'Stone, iron and gold deposits last twice as long.', cost: 1 },
  { id: 'efficientKilns', branch: 'industry', name: 'Efficient kilns', description: 'Charcoal kilns yield an extra sack per burn.', cost: 1 },
  { id: 'sawmilling', branch: 'industry', name: 'Sawmilling', description: 'Sawpits cut two planks from each timber.', cost: 1 },
  { id: 'masterTanners', branch: 'industry', name: 'Master tanners', description: 'Tanneries cure two leather from each hide.', cost: 1 },
  { id: 'betterPrices', branch: 'trade', name: 'Better prices', description: 'Traders strike keener bargains. (Takes effect with trade routes.)', cost: 1 },
  { id: 'extraRoutes', branch: 'trade', name: 'Extra routes', description: 'One more trade route may be established. (Takes effect with trade routes.)', cost: 1 },
  { id: 'heavyCaravans', branch: 'trade', name: 'Heavier caravans', description: 'Caravans carry half again as much. (Takes effect with trade routes.)', cost: 1 },
  { id: 'marketPorters', branch: 'trade', name: 'Market porters', description: 'Stall restocking trips carry two goods at once.', cost: 1 },
  { id: 'drillYards', branch: 'warcraft', name: 'Drill yards', description: 'Recruitment is faster. (Takes effect with the barracks.)', cost: 1 },
  { id: 'siegeEngineering', branch: 'warcraft', name: 'Siege engineering', description: 'Siege engines cost less. (Takes effect with the siege works.)', cost: 1 },
  { id: 'fletchingMastery', branch: 'warcraft', name: 'Fletching mastery', description: 'Fletchers work faster. (Takes effect with the fletcher.)', cost: 1 },
  { id: 'castleMasons', branch: 'warcraft', name: 'Castle masons', description: 'Stone walls cost less. (Takes effect with castle building.)', cost: 1 },
];

/** Plot upgrade requirements and material costs. */
export interface PlotUpgradeDef {
  cost: StockTable;
  upgradeSeconds: number;
  /** Food variety the household must currently enjoy. */
  varietyNeeded: number;
  needsMarket: boolean;
  needsFuel: boolean;
  needsClothes: boolean;
  needsAle: boolean;
  needsFaith: boolean;
  needsCobbledRoad: boolean;
  /** Maximum family size at this level. */
  familyCap: number;
}

export const PLOT_UPGRADES: Record<number, PlotUpgradeDef> = {
  2: {
    cost: { [Good.Timber]: 2, [Good.Planks]: 2 },
    upgradeSeconds: 30,
    varietyNeeded: 2,
    needsMarket: true,
    needsFuel: true,
    needsClothes: false,
    needsAle: false,
    needsFaith: false,
    needsCobbledRoad: false,
    familyCap: 5,
  },
  3: {
    cost: { [Good.Planks]: 4, [Good.Stone]: 4 },
    upgradeSeconds: 45,
    varietyNeeded: 3,
    needsMarket: true,
    needsFuel: true,
    needsClothes: true,
    needsAle: true,
    needsFaith: true,
    needsCobbledRoad: true,
    familyCap: 6,
  },
};
