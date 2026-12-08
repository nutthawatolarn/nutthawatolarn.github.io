// Render the five stills for a sample chart to SVG and PNG.
//
//   node scripts/render-stills.mjs [output-dir] [theme]
//
// PNG export needs Playwright with Chromium; without it only SVGs are written.

import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { computeChart, localTimeToUtc } from '../astro/birthchart.js';
import { renderStill, STILLS, WIDTH, HEIGHT } from '../astro/render.js';

const outDir = path.resolve(process.argv[2] || 'examples/stills');
const theme = process.argv[3] || 'midnight';

const chart = computeChart({
  date: localTimeToUtc({ year: 1990, month: 6, day: 15, hour: 14, minute: 30 }, 'Asia/Bangkok'),
  latitude: 13.7563,
  longitude: 100.5018,
});
const meta = { theme, name: 'Sample chart', date: '15 June 1990', time: '14:30', place: 'Bangkok, Thailand' };

await mkdir(outDir, { recursive: true });
const svgs = {};
for (const kind of STILLS) {
  svgs[kind] = renderStill(chart, kind, meta);
  await writeFile(path.join(outDir, `${kind}-${theme}.svg`), svgs[kind]);
}

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.log(`Wrote SVGs to ${outDir} (Playwright not found, skipping PNG export).`);
  process.exit(0);
}
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 2 });
for (const kind of STILLS) {
  await page.setContent(`<body style="margin:0">${svgs[kind]}</body>`);
  await page.screenshot({ path: path.join(outDir, `${kind}-${theme}.png`) });
}
await browser.close();
console.log(`Wrote ${STILLS.length} SVG and PNG stills to ${outDir}.`);
