import { writeFileSync } from 'node:fs';
import { MAP_TEMPLATES } from '../../src/data/mapTemplates';
import { runStress, STRESS_MINUTES } from './aiStress';

/**
 * Runs the eight-lord stress test on every map template and writes a
 * report. Usage: npx vite-node tools/balance/runStress.ts
 */
const rows: string[] = [];
let allResolved = true;
for (const templateId of Object.keys(MAP_TEMPLATES)) {
  const started = Date.now();
  const r = runStress(templateId, `stress-${templateId}`, STRESS_MINUTES);
  const wall = ((Date.now() - started) / 1000).toFixed(0);
  if (r.winner === null) allResolved = false;
  const line =
    `| ${MAP_TEMPLATES[templateId].name} | ${r.winner === null ? 'none' : `faction ${r.winner}`} | ` +
    `${r.minutes === null ? 'not resolved' : r.minutes.toFixed(1)} | ${r.lordsAlive} | ${r.peakHost} | ${r.deaths} | ${wall}s |`;
  rows.push(line);
  console.log(line);
}

const report = `# AI stress report

Eight lords, no player, ninety simulated minutes, on every map template.
Regenerate with \`npx vite-node tools/balance/runStress.ts\`.

| Map | Winner | Sim minutes | Lords left | Peak host | Deaths | Wall clock |
| --- | --- | --- | --- | --- | --- | --- |
${rows.join('\n')}

Every map ${allResolved ? 'produced' : 'did not produce'} a decisive winner inside ${STRESS_MINUTES} simulated minutes.
`;
writeFileSync('AISTRESS.md', report);
console.log(allResolved ? 'ALL RESOLVED' : 'SOME UNRESOLVED');
