import { Terrain } from '../sim/terrain';

export interface TerrainDef {
  name: string;
  /** Units may path across this tile. */
  walkable: boolean;
  /** Buildings and plots may be placed here. */
  buildable: boolean;
  /** Movement speed multiplier for units crossing the tile. */
  moveMult: number;
  /** Fields may be drawn here (fertility still decides how well). */
  farmable: boolean;
}

export const TERRAIN_DATA: Record<Terrain, TerrainDef> = {
  [Terrain.Grass]: { name: 'Grass', walkable: true, buildable: true, moveMult: 1.0, farmable: true },
  [Terrain.Meadow]: { name: 'Meadow', walkable: true, buildable: true, moveMult: 1.0, farmable: true },
  [Terrain.DryEarth]: { name: 'Dry earth', walkable: true, buildable: true, moveMult: 1.0, farmable: true },
  [Terrain.Forest]: { name: 'Forest', walkable: true, buildable: false, moveMult: 0.8, farmable: false },
  [Terrain.Rock]: { name: 'Rock', walkable: false, buildable: false, moveMult: 0, farmable: false },
  [Terrain.Water]: { name: 'Water', walkable: false, buildable: false, moveMult: 0, farmable: false },
  [Terrain.Ford]: { name: 'Ford', walkable: true, buildable: false, moveMult: 0.7, farmable: false },
  [Terrain.Marsh]: { name: 'Marsh', walkable: true, buildable: false, moveMult: 0.6, farmable: false },
  [Terrain.BerryThicket]: { name: 'Berry thicket', walkable: true, buildable: false, moveMult: 0.9, farmable: false },
  [Terrain.HuntingGround]: { name: 'Hunting ground', walkable: true, buildable: false, moveMult: 0.9, farmable: false },
};
