import { fight, unitCost } from './arena';
import { UNITS, UnitType } from '../../src/data/unitData';

/**
 * Fast feedback on just the counter-web claims while tuning.
 * Usage: npx vite-node tools/balance/claims.ts [runs]
 */
const CLAIMS: Array<[UnitType, UnitType, string]> = [
  [UnitType.Archer, UnitType.Swordsman, 'ranged > slow melee'],
  [UnitType.Knight, UnitType.Archer, 'cavalry > ranged'],
  [UnitType.Spearman, UnitType.Knight, 'spears > cavalry'],
  [UnitType.Pikeman, UnitType.Knight, 'pikes > cavalry'],
  [UnitType.Maceman, UnitType.Archer, 'shock > ranged'],
  [UnitType.Swordsman, UnitType.Spearman, 'heavy > light melee'],
  [UnitType.Crossbowman, UnitType.Swordsman, 'crossbows > armour'],
];

const runs = Number(process.argv[2] ?? 15);
for (const [a, b, note] of CLAIMS) {
  let wins = 0;
  let decided = 0;
  for (let s = 0; s < runs; s++) {
    const r = fight(`bal-${a}-${b}-${s}`, a, b);
    if (r.winner === 'draw') continue;
    decided++;
    if (r.winner === 'a') wins++;
  }
  const rate = decided === 0 ? 0.5 : wins / decided;
  const nA = Math.max(1, Math.round(600 / unitCost(a)));
  const nB = Math.max(1, Math.round(600 / unitCost(b)));
  const verdict = rate >= 0.65 && rate <= 0.8 ? 'PASS' : rate > 0.8 ? 'too strong' : 'too weak';
  console.log(
    `${note.padEnd(22)} ${UNITS[a].name} (${nA}) vs ${UNITS[b].name} (${nB}): ${Math.round(rate * 100)}% ${verdict}`,
  );
}
