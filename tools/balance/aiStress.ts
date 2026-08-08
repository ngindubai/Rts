import { Simulation } from '../../src/sim/simulation';
import { Season } from '../../src/sim/calendar';
import { AiSetup } from '../../src/ai/lord';
import { Behaviour, Difficulty, PERSONALITY_LIST } from '../../src/data/aiData';
import { TICKS_PER_SECOND } from '../../src/data/config';

/**
 * The AI stress test from the design bible: eight lords, no player, and
 * a decisive winner inside ninety simulated minutes on every map
 * template. Also used to catch armies that deadlock doing nothing.
 */

export interface StressResult {
  template: string;
  winner: number | null;
  /** Sim minutes taken; null means it never resolved. */
  minutes: number | null;
  lordsAlive: number;
  /** Peak total host size across the run, to catch a war that never started. */
  peakHost: number;
  /** Total soldiers killed, to catch lords that never engage. */
  deaths: number;
  /** Ticks in which no lord was fighting anything. */
  idleTicks: number;
}

export const STRESS_MINUTES = 90;

/** Eight lords: every personality, plus two repeats, across the settings. */
export function eightLordSetups(): AiSetup[] {
  const difficulties: Difficulty[] = ['normal', 'hard', 'normal', 'veryHard', 'normal', 'hard', 'easy', 'normal'];
  const behaviours: Behaviour[] = [
    'aggressive',
    'defensive',
    'balanced',
    'balanced',
    'aggressive',
    'balanced',
    'defensive',
    'aggressive',
  ];
  const setups: AiSetup[] = [];
  for (let i = 0; i < 8; i++) {
    setups.push({
      personalityId: PERSONALITY_LIST[i % PERSONALITY_LIST.length],
      difficulty: difficulties[i],
      behaviour: behaviours[i],
    });
  }
  return setups;
}

export function runStress(template: string, seed: string, minutes = STRESS_MINUTES, setups?: AiSetup[]): StressResult {
  const sim = new Simulation({ seed, templateId: template, mapSize: 200, startSeason: Season.Spring });
  // No player in the stress test: the lords fight each other.
  sim.playerAlive = false;
  sim.setupLords(setups ?? eightLordSetups());

  const maxTicks = minutes * 60 * TICKS_PER_SECOND;
  let peakHost = 0;
  let idleTicks = 0;

  for (let t = 0; t < maxTicks; t++) {
    sim.step();
    if (t % 20 === 0) {
      let host = 0;
      let engaged = 0;
      for (const unit of sim.units.values()) {
        host++;
        if (unit.order.kind === 'attack' || unit.order.kind === 'attackBuilding' || unit.order.kind === 'attackEngine') {
          engaged++;
        }
      }
      peakHost = Math.max(peakHost, host);
      // A war where nobody is ever fighting is a deadlock, not a siege.
      let anyAttacking = engaged > 0;
      if (!anyAttacking) {
        for (const lord of sim.lords.values()) {
          if (lord.alive && lord.attacking) anyAttacking = true;
        }
      }
      if (!anyAttacking) idleTicks += 20;
    }
    if (sim.winner !== null) {
      let alive = 0;
      for (const lord of sim.lords.values()) {
        if (lord.alive) alive++;
      }
      return {
        template,
        winner: sim.winner,
        minutes: t / (60 * TICKS_PER_SECOND),
        lordsAlive: alive,
        peakHost,
        deaths: sim.totalUnitDeaths,
        idleTicks,
      };
    }
  }

  let alive = 0;
  for (const lord of sim.lords.values()) {
    if (lord.alive) alive++;
  }
  return { template, winner: null, minutes: null, lordsAlive: alive, peakHost, deaths: sim.totalUnitDeaths, idleTicks };
}
