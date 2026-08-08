import { describe, expect, it } from 'vitest';
import { generateMap, inspect } from '../src/sim/mapgen/generate';
import { MAP_TEMPLATES } from '../src/data/mapTemplates';
import { SUPPORTED_MAP_SIZES } from '../src/data/config';
import { Terrain } from '../src/sim/terrain';

const TEMPLATE_IDS = Object.keys(MAP_TEMPLATES);
const SEEDS = ['alpha', 'bravo', 'charlie'];

describe('map generation fair starts', () => {
  for (const templateId of TEMPLATE_IDS) {
    for (const seed of SEEDS) {
      it(`${templateId} with seed "${seed}" gives a fair start`, () => {
        const { world, startX, startY } = generateMap(seed, templateId, 200);
        const result = inspect(world, startX, startY);
        expect(result.buildableFraction, 'buildable land').toBeGreaterThanOrEqual(0.22);
        expect(result.reachStone, 'reachable stone').toBe(true);
        expect(result.reachIron, 'reachable iron').toBe(true);
        expect(result.reachGold, 'reachable gold').toBe(true);
        expect(result.reachWater, 'reachable water').toBe(true);
        expect(result.reachForest, 'reachable wood').toBe(true);
        expect(result.fertileZone, 'a decent fertility zone').toBe(true);
      });
    }
  }

  for (const size of SUPPORTED_MAP_SIZES) {
    it(`supports ${size}x${size} maps`, () => {
      const { world, startX, startY } = generateMap('size-check', 'riverValley', size);
      expect(world.width).toBe(size);
      expect(world.height).toBe(size);
      expect(inspect(world, startX, startY).ok).toBe(true);
    });
  }

  it('map border never contains water or rock', () => {
    const { world } = generateMap('border-check', 'marshFringe', 160);
    for (let x = 0; x < world.width; x++) {
      expect(world.terrainAt(x, 0)).not.toBe(Terrain.Water);
      expect(world.terrainAt(x, world.height - 1)).not.toBe(Terrain.Water);
      expect(world.terrainAt(x, 0)).not.toBe(Terrain.Rock);
    }
  });

  it('fertility is zero on water and rock, bounded elsewhere', () => {
    const { world } = generateMap('fert-check', 'riverValley', 160);
    for (let i = 0; i < world.width * world.height; i++) {
      const terr = world.terrain[i] as Terrain;
      for (const layer of [world.fertilityGrain, world.fertilityVegetable, world.fertilityFlax]) {
        expect(layer[i]).toBeGreaterThanOrEqual(0);
        expect(layer[i]).toBeLessThanOrEqual(1);
        if (terr === Terrain.Water || terr === Terrain.Rock) expect(layer[i]).toBe(0);
      }
    }
  });

  it('unknown template throws', () => {
    expect(() => generateMap('x', 'nonsense', 160)).toThrow();
  });
});
