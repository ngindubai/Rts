import { describe, expect, it } from 'vitest';
import { MAP_TEMPLATES } from '../src/data/mapTemplates';
import { runStress, STRESS_MINUTES } from '../tools/balance/aiStress';

/**
 * The stress test the design bible calls for: eight lords, no player,
 * and a decisive winner inside ninety simulated minutes on every map
 * template. It runs for minutes of wall clock, so it lives outside the
 * default suite; run it with `npm run test:stress`.
 */
describe('AI stress: eight lords, no player', () => {
  for (const templateId of Object.keys(MAP_TEMPLATES)) {
    it(`${MAP_TEMPLATES[templateId].name} produces a decisive winner within ${STRESS_MINUTES} minutes`, () => {
      const result = runStress(templateId, `stress-${templateId}`, STRESS_MINUTES);
      expect(result.winner, `${templateId} should resolve`).not.toBeNull();
      expect(result.lordsAlive, 'exactly one lord left standing').toBeLessThanOrEqual(1);
      expect(result.minutes!).toBeLessThanOrEqual(STRESS_MINUTES);
      // A war, not a stalemate: the lords must actually have fought.
      expect(result.peakHost, 'armies were raised').toBeGreaterThan(40);
      expect(result.deaths, 'battles were fought').toBeGreaterThan(80);
      // And they must not have spent the war standing about.
      const totalTicks = result.minutes! * 60 * 20;
      expect(result.idleTicks / Math.max(1, totalTicks), 'time spent with nobody fighting').toBeLessThan(0.6);
    });
  }
});
