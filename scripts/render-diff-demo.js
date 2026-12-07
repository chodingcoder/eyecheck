// Renders docs/diff.png: baseline -> after an edit -> the diff eyecheck reports.
// Dev-only (not published). Run: node scripts/render-diff-demo.js
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../src/browser.js';
import { run } from '../src/run.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const work = await mkdtemp(path.join(os.tmpdir(), 'eyecheck-diff-demo-'));
const site = path.join(work, 'site');
await cp(path.join(root, 'examples', 'broken-shop'), site, { recursive: true });
const outDir = path.join(work, '.eyecheck');

await run({ targets: [site], outDir, viewports: 'desktop', baseline: true });
const html = path.join(site, 'index.html');
// The "agent's edit": restyle the add-to-cart buttons. It also nudges the promo banner by accident.
let source = await readFile(html, 'utf8');
source = source.replace('background: #16a34a; color: #fff;', 'background: #7c3aed; color: #fff;').replace('margin: 24px auto;', 'margin: 30px auto;');
await writeFile(html, source);
const report = await run({ targets: [site], outDir, viewports: 'desktop' });
const d = report.pages[0].viewports[0].diff;

const img = async (p) => `data:image/png;base64,${(await readFile(p)).toString('base64')}`;
const panels = [
  ['baseline', await img(path.join(outDir, 'baseline', 'index-desktop.png'))],
  ['after the edit', await img(path.join(outDir, 'index-desktop.png'))],
  [`eyecheck: ${d.percent}% changed`, await img(path.join(outDir, 'diff', 'index-desktop.png'))],
];

const page = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; padding: 28px; background: #f8fafc; font-family: system-ui, sans-serif; }
  .row { display: flex; gap: 18px; } figure { margin: 0; width: 420px; }
  img { width: 100%; border-radius: 10px; box-shadow: 0 6px 20px rgb(15 23 42 / .15); display: block; }
  figcaption { font-weight: 650; color: #334155; margin: 0 0 10px; font-size: 16px; }
  figure:last-child figcaption { color: #be123c; }
</style></head><body><div class="row" id="shot">${panels.map(([cap, src]) => `<figure><figcaption>${cap}</figcaption><img src="${src}"></figure>`).join('')}</div></body></html>`;

const { browser } = await launchBrowser();
try {
  const p = await (await browser.newContext({ viewport: { width: 1400, height: 500 }, deviceScaleFactor: 2 })).newPage();
  await p.setContent(page);
  await p.locator('#shot').screenshot({ path: path.join(root, 'docs', 'diff.png') });
} finally {
  await browser.close();
}
console.log(`wrote docs/diff.png (${d.percent}% changed, box ${JSON.stringify(d.box)})`);
