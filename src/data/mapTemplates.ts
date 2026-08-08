/**
 * Seeded map template definitions. Each template shapes the same
 * generator differently; all must pass the fair-start validation in
 * mapgen/generate.ts.
 */

export type WaterStyle = 'river' | 'stream' | 'pond' | 'edge';

export interface MapTemplateDef {
  id: string;
  name: string;
  description: string;
  water: WaterStyle;
  /** Tiles between ford crossings along a river or stream. */
  fordSpacing: number;
  /** Forest noise threshold; lower means more forest. */
  forestThreshold: number;
  /** Carve an open clearing of this radius (tiles) at the map centre. */
  clearingRadius: number;
  /** Elevation threshold above which land becomes rock; lower means rockier. */
  rockThreshold: number;
  /** Adds twin ridges with a pass between them. */
  ridges: boolean;
  /** Distance from water within which high-moisture land turns to marsh. */
  marshReach: number;
  /** Moisture threshold below which land is dry earth. */
  drynessThreshold: number;
  /** Global fertility adjustment, added before clamping. */
  fertilityBias: number;
  /** Deposit cluster counts at 200x200; scaled by map area. */
  stoneClusters: number;
  ironClusters: number;
  goldClusters: number;
}

export const MAP_TEMPLATES: Record<string, MapTemplateDef> = {
  riverValley: {
    id: 'riverValley',
    name: 'River Valley',
    description: 'A broad river winds through fertile lowland. Rich soil near the banks, fords contested in war.',
    water: 'river',
    fordSpacing: 36,
    forestThreshold: 0.62,
    clearingRadius: 0,
    rockThreshold: 0.82,
    ridges: false,
    marshReach: 3,
    drynessThreshold: 0.3,
    fertilityBias: 0.08,
    stoneClusters: 4,
    ironClusters: 3,
    goldClusters: 2,
  },
  forestClearing: {
    id: 'forestClearing',
    name: 'Forest Clearing',
    description: 'Deep woodland around a wide central clearing. Timber everywhere; open farmland is precious.',
    water: 'pond',
    fordSpacing: 0,
    forestThreshold: 0.48,
    clearingRadius: 34,
    rockThreshold: 0.84,
    ridges: false,
    marshReach: 2,
    drynessThreshold: 0.26,
    fertilityBias: 0.02,
    stoneClusters: 4,
    ironClusters: 3,
    goldClusters: 2,
  },
  highlandPass: {
    id: 'highlandPass',
    name: 'Highland Pass',
    description: 'Two rocky ridges pinch the land into a pass. Stone is plentiful, good soil is not.',
    water: 'stream',
    fordSpacing: 30,
    forestThreshold: 0.66,
    clearingRadius: 0,
    rockThreshold: 0.68,
    ridges: true,
    marshReach: 2,
    drynessThreshold: 0.38,
    fertilityBias: -0.08,
    stoneClusters: 6,
    ironClusters: 4,
    goldClusters: 2,
  },
  marshFringe: {
    id: 'marshFringe',
    name: 'Marshland Fringe',
    description: 'Open water and deep marsh along one flank. Pitch for the boiling pots, if you dare work it.',
    water: 'edge',
    fordSpacing: 0,
    forestThreshold: 0.6,
    clearingRadius: 0,
    rockThreshold: 0.83,
    ridges: false,
    marshReach: 8,
    drynessThreshold: 0.28,
    fertilityBias: 0.04,
    stoneClusters: 4,
    ironClusters: 3,
    goldClusters: 2,
  },
};

export const DEFAULT_TEMPLATE = 'riverValley';
