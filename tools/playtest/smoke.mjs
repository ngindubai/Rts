/**
 * Headless browser smoke playtest. Loads each map template in the
 * built game, exercises the overlay and speed keys, watches for
 * console errors, and saves screenshots for visual review.
 *
 * Usage: node tools/playtest/smoke.mjs <baseUrl> <outDir>
 */
import { chromium } from 'playwright-core';

const baseUrl = process.argv[2] ?? 'http://localhost:4173';
const outDir = process.argv[3] ?? 'playtest-shots';
const templates = ['riverValley', 'forestClearing', 'highlandPass', 'marshFringe'];

const browser = await chromium.launch({
  executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(String(err)));

for (const template of templates) {
  await page.goto(`${baseUrl}/?seed=smoke&template=${template}`, { waitUntil: 'networkidle' });
  // Wait for the first rendered frame (the top bar fills in at boot).
  await page.waitForFunction(() => (document.getElementById('tb-calendar')?.textContent ?? '') !== '', undefined, {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${outDir}/${template}.png` });
  const calendar = await page.textContent('#tb-calendar');
  console.log(`${template}: calendar="${calendar}"`);
}

// Demo scenario: roads, plots, camp and quarry via scripted commands.
await page.goto(`${baseUrl}/?seed=smoke&template=riverValley&demo=1`, { waitUntil: 'networkidle' });
await page.waitForFunction(() => (document.getElementById('tb-calendar')?.textContent ?? '') !== '', undefined, {
  timeout: 30000,
});
await page.keyboard.press('3');
await page.waitForTimeout(1000);
await page.screenshot({ path: `${outDir}/demo-early.png` });
await page.waitForTimeout(45000); // ~225 sim seconds at 5x, long enough for troops
await page.keyboard.press('1');
await page.screenshot({ path: `${outDir}/demo-late.png` });
console.log('demo goods:', await page.textContent('#tb-goods'));
console.log('demo families:', await page.textContent('#tb-families'));

// A skirmish against three rival lords: the AI must build and march.
await page.goto(`${baseUrl}/?seed=war&template=riverValley&lords=jackal:hard:aggressive,marshal,hermit:normal:defensive`, {
  waitUntil: 'networkidle',
});
await page.waitForFunction(() => (document.getElementById('tb-calendar')?.textContent ?? '') !== '', undefined, {
  timeout: 30000,
});
await page.keyboard.press('3');
await page.waitForTimeout(25000);
await page.keyboard.press('1');
await page.screenshot({ path: `${outDir}/war.png` });
console.log('war rivals:', await page.textContent('#tb-war'));
console.log('war taunts:', (await page.textContent('#taunts')) || '(none yet)');

// Overlay cycle and speed keys on the last loaded template.
await page.keyboard.press('o');
await page.waitForTimeout(400);
await page.screenshot({ path: `${outDir}/overlay-grain.png` });
console.log('overlay:', await page.textContent('#tb-overlay'));
await page.keyboard.press('o');
await page.keyboard.press('o');
await page.keyboard.press('o');

await page.keyboard.press('3');
await page.waitForTimeout(3000);
const fastCalendar = await page.textContent('#tb-calendar');
console.log('after 3s at 5x:', fastCalendar);

await page.keyboard.press(' ');
await page.waitForTimeout(600);
console.log('paused label:', await page.textContent('#tb-speed'));

// Rough frame-rate sample at speed 1x.
await page.keyboard.press(' ');
await page.keyboard.press('1');
const fps = await page.evaluate(
  () =>
    new Promise((resolve) => {
      let frames = 0;
      const start = performance.now();
      function loop() {
        frames++;
        if (performance.now() - start < 2000) requestAnimationFrame(loop);
        else resolve(Math.round((frames * 1000) / (performance.now() - start)));
      }
      requestAnimationFrame(loop);
    }),
);
console.log('fps sample:', fps);

if (errors.length > 0) {
  console.log('CONSOLE ERRORS:');
  for (const e of errors) console.log(' -', e);
  process.exitCode = 1;
} else {
  console.log('no console errors');
}

await browser.close();
