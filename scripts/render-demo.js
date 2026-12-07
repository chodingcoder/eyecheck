// Renders docs/demo.png: real eyecheck output on examples/broken-shop, drawn as a terminal next to the phone screenshot.
// Dev-only (not published). Run: node scripts/render-demo.js
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../src/browser.js';
import { formatText } from '../src/report.js';
import { run } from '../src/run.js';
import { startStaticServer } from '../src/static-server.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 5173;

const server = await startStaticServer(path.join(root, 'examples', 'broken-shop'), PORT);
const work = await mkdtemp(path.join(os.tmpdir(), 'eyecheck-demo-'));
process.chdir(work);
let report;
try {
  report = await run({ targets: [`localhost:${PORT}`], outDir: '.eyecheck' });
} finally {
  await server.close();
}
const ansi = formatText(report, { color: true });
const mobileShot = await readFile(path.join(work, '.eyecheck', 'index-mobile.png'));

/** @param {string} text */
function ansiToHtml(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const classes = { 1: 'b', 2: 'dim', 31: 'red', 32: 'green', 33: 'yellow', 36: 'cyan' };
  let html = '';
  let open = 0;
  for (const part of text.split(/(\u001b\[\d+m)/)) {
    const m = /^\u001b\[(\d+)m$/.exec(part);
    if (!m) html += esc(part);
    else if (m[1] === '0') {
      html += '</span>'.repeat(open);
      open = 0;
    } else {
      html += `<span class="${classes[m[1]] || ''}">`;
      open++;
    }
  }
  return html + '</span>'.repeat(open);
}

const page = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; padding: 36px; background: linear-gradient(135deg, #e0e7ff, #f5f3ff 55%, #ecfeff); font-family: 'Cascadia Mono', Consolas, Menlo, monospace; }
  .row { display: flex; gap: 28px; align-items: center; }
  .term { width: 900px; background: #0d1117; border-radius: 12px; box-shadow: 0 18px 50px rgb(30 27 75 / .28); overflow: hidden; }
  .bar { height: 34px; background: #1f2530; display: flex; align-items: center; gap: 8px; padding: 0 14px; }
  .dot { width: 12px; height: 12px; border-radius: 50%; }
  .bar span.t { color: #8b949e; font-size: 13px; margin-left: 12px; }
  pre { margin: 0; padding: 18px 22px 22px; color: #e6edf3; font: 14.5px/1.55 inherit; font-family: inherit; white-space: pre; }
  .prompt { color: #7ee787; } .cmd { color: #e6edf3; }
  .b { font-weight: 700; } .dim { color: #8b949e; } .red { color: #ff7b72; } .green { color: #7ee787; } .yellow { color: #e3b341; } .cyan { color: #79c0ff; }
  .phone { width: 210px; padding: 10px 9px 16px; background: #111827; border-radius: 34px; box-shadow: 0 18px 50px rgb(30 27 75 / .28); }
  .phone img { width: 100%; border-radius: 22px; display: block; }
  .cap { font: 600 13px system-ui, sans-serif; color: #4338ca; text-align: center; margin-top: 12px; }
</style></head><body><div class="row" id="shot">
  <div class="term"><div class="bar"><div class="dot" style="background:#ff5f57"></div><div class="dot" style="background:#febc2e"></div><div class="dot" style="background:#28c840"></div><span class="t">your AI agent, after editing the shop page</span></div>
  <pre><span class="prompt">$</span> <span class="cmd">npx eyecheck localhost:${PORT}</span>\n${ansiToHtml(ansi)}</pre></div>
  <div><div class="phone"><img src="data:image/png;base64,${mobileShot.toString('base64')}"></div><div class="cap">.eyecheck/index-mobile.png</div></div>
</div></body></html>`;

const { browser } = await launchBrowser();
try {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.setContent(page);
  await p.locator('#shot').screenshot({ path: path.join(root, 'docs', 'demo.png') });
  await writeFile(path.join(root, 'docs', 'demo-output.txt'), `$ npx eyecheck localhost:${PORT}\n${formatText(report)}\n`);
} finally {
  await browser.close();
}
console.log('wrote docs/demo.png and docs/demo-output.txt');
