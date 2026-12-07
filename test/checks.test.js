// End-to-end checks against small pages that are broken on purpose.
// Needs a Chromium-based browser (Chrome, Edge, Chromium) on the machine.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseAction } from '../src/actions.js';
import { run } from '../src/run.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'eyecheck-test-'));
let n = 0;

/** @param {string} file @param {import('../src/run.js').RunOptions} [opts] */
async function check(file, opts = {}) {
  return run({ targets: [path.join(fixtures, file)], outDir: path.join(tmpRoot, `out-${n++}`), waitMs: 300, ...opts });
}
/** @param {Awaited<ReturnType<typeof run>>} report */
const ids = (report) => report.pages.flatMap((p) => p.findings.map((f) => f.id));
/** @param {Awaited<ReturnType<typeof run>>} report @param {string} id */
const find = (report, id) => report.pages.flatMap((p) => p.findings).find((f) => f.id === id);

after(async () => {
  // keep tmp output for debugging failed runs; the OS cleans tmp
});

describe('eyecheck catches broken pages', { concurrency: 1 }, () => {
  test('a clean page passes with no warnings', async () => {
    const report = await check('clean.html');
    assert.equal(report.ok, true);
    assert.deepEqual(ids(report), []);
    assert.equal(report.pages[0].viewports.length, 2);
    for (const vp of report.pages[0].viewports) assert.ok(vp.screenshot && existsSync(path.resolve(vp.screenshot)), `screenshot for ${vp.name}`);
  });

  test('uncaught exceptions with the line they came from', async () => {
    const report = await check('js-error.html');
    const f = find(report, 'js-error');
    assert.ok(f);
    assert.match(f.message, /reading 'map'/);
    assert.match(f.detail || '', /js-error\.html:\d+:\d+/);
    assert.deepEqual(f.viewports, ['desktop', 'mobile']);
    assert.equal(report.ok, false);
  });

  test('console errors and warnings', async () => {
    const report = await check('console.html', { viewports: 'desktop' });
    assert.equal(find(report, 'console-error')?.message, 'Something bad happened');
    assert.equal(find(report, 'console-warning')?.message, 'Deprecated thing used');
    assert.equal(find(report, 'console-error')?.severity, 'error');
  });

  test('404s for scripts and fetch calls', async () => {
    const report = await check('missing.html', { viewports: 'desktop' });
    const messages = report.pages[0].findings.filter((f) => f.id === 'http-error').map((f) => f.message);
    assert.ok(messages.some((m) => m.includes('/does-not-exist.js → 404 (script)')), messages.join('\n'));
    assert.ok(messages.some((m) => m.includes('/api/missing → 404 (fetch)')), messages.join('\n'));
  });

  test('a broken image is reported once, with its element', async () => {
    const report = await check('broken-img.html', { viewports: 'desktop' });
    const f = find(report, 'broken-image');
    assert.ok(f);
    assert.match(f.message, /ghost\.png \(404\)/);
    assert.equal(find(report, 'http-error'), undefined, 'the matching 404 line should be folded into broken-image');
  });

  test('mobile overflow names the element that sticks out', async () => {
    const report = await check('overflow.html');
    const f = find(report, 'overflow');
    assert.ok(f);
    assert.deepEqual(f.viewports, ['mobile']);
    assert.match(f.detail || '', /div\.hero/);
    assert.doesNotMatch(f.detail || '', /2000px/, 'content inside a scroll container is not a culprit');
  });

  test('a blank page is an error', async () => {
    const report = await check('blank.html', { viewports: 'desktop' });
    assert.ok(find(report, 'blank-page'));
  });

  test('a canvas that draws only one color is flagged', async () => {
    const report = await check('black-canvas.html', { viewports: 'desktop' });
    const f = find(report, 'solid-screen');
    assert.ok(f);
    assert.match(f.message, /#000000/);
  });

  test('basic accessibility problems', async () => {
    const report = await check('a11y.html', { viewports: 'desktop' });
    assert.ok(find(report, 'img-alt'));
    assert.ok(find(report, 'control-name'));
    const input = find(report, 'input-label');
    assert.ok(input);
    assert.match(input.message, /^1 form field/, 'an input with a placeholder counts as labeled');
  });

  test('errors thrown after load and unhandled promise rejections', async () => {
    const report = await check('delayed.html', { viewports: 'desktop' });
    const messages = report.pages[0].findings.filter((f) => f.id === 'js-error').map((f) => f.message);
    assert.ok(messages.includes('late failure'), messages.join('\n'));
    assert.ok(messages.includes('nobody caught me'), messages.join('\n'));
  });

  test('ES modules work because files are served over http', async () => {
    const report = await check('module.html', { viewports: 'desktop' });
    assert.deepEqual(ids(report), []);
  });

  test('alert() does not hang the check', async () => {
    const report = await check('alert.html', { viewports: 'desktop' });
    assert.match(find(report, 'dialog')?.message || '', /Hello from alert/);
    assert.equal(report.ok, true);
  });

  test('missing viewport meta is only a mobile problem', async () => {
    const report = await check('no-meta.html');
    assert.deepEqual(find(report, 'no-viewport-meta')?.viewports, ['mobile']);
  });

  test('a query string after a file name is passed to the page', async () => {
    const report = await run({ targets: [`${path.join(fixtures, 'clean.html')}?autostart&mute`], viewports: 'desktop', outDir: path.join(tmpRoot, `out-${n++}`), waitMs: 100 });
    assert.match(report.pages[0].url, /\/clean\.html\?autostart&mute$/);
    assert.deepEqual(ids(report), []);
  });

  test('--skip and --ignore remove findings', async () => {
    const skipped = await check('a11y.html', { viewports: 'desktop', skip: ['a11y'] });
    assert.deepEqual(ids(skipped), []);
    const ignored = await check('console.html', { viewports: 'desktop', ignore: [/deprecated/i] });
    assert.deepEqual(ids(ignored), ['console-error']);
  });
});

describe('actions and fake time', { concurrency: 1 }, () => {
  test('a crash 5 seconds into the game is found by fast-forwarding', async () => {
    const quick = await check('game.html', { viewports: 'desktop', actions: [parseAction('click #start')] });
    assert.equal(find(quick, 'js-error'), undefined, 'not visible without fast-forward');

    const report = await check('game.html', { viewports: 'desktop', actions: [parseAction('click #start')], advanceMs: 10_000 });
    const f = find(report, 'js-error');
    assert.ok(f);
    assert.match(f.message, /enemy spawn crashed at 5s \(while fast-forwarding time\)/);
    assert.equal(report.pages[0].viewports[0].advanced.fakeMs, 10_000);
  });

  test('a failing action says which selector was missing', async () => {
    const report = await check('clean.html', { viewports: 'desktop', actions: [parseAction('click #nope')] });
    assert.match(find(report, 'action-failed')?.message || '', /no element matches "#nope"/);
  });

  test('type, press and screenshot actions', async () => {
    const report = await check('clean.html', {
      viewports: 'desktop',
      actions: ['type input Ada', 'press Tab', 'screenshot typed'].map(parseAction),
    });
    assert.deepEqual(ids(report), []);
    const extra = report.pages[0].viewports[0].extraScreenshots;
    assert.equal(extra.length, 1);
    assert.ok(existsSync(path.resolve(extra[0])));
  });
});

describe('visual diff', { concurrency: 1 }, () => {
  test('baseline, then a precise diff after a change', async () => {
    const site = await mkdtemp(path.join(tmpRoot, 'site-'));
    const outDir = path.join(site, '.eyecheck');
    const page = (color) =>
      `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><title>Shop</title><style>body{margin:40px;font-family:sans-serif}.buy{background:${color};color:#fff;border:0;padding:12px 24px}</style></head><body><h1>Product</h1><button class="buy">Buy</button></body></html>`;
    await writeFile(path.join(site, 'index.html'), page('#2563eb'));

    const first = await run({ targets: [site], outDir, baseline: true, waitMs: 100 });
    assert.equal(first.pages[0].viewports[0].baselineSaved?.endsWith('baseline/index-desktop.png'), true);

    const same = await run({ targets: [site], outDir, waitMs: 100 });
    assert.equal(same.pages[0].viewports[0].diff.changedPixels, 0);

    await writeFile(path.join(site, 'index.html'), page('#dc2626'));
    const changed = await run({ targets: [site], outDir, waitMs: 100, diffFail: 0.1 });
    const diff = changed.pages[0].viewports[0].diff;
    assert.ok(diff.percent > 0.1 && diff.percent < 5, `percent ${diff.percent}`);
    assert.ok(diff.box.x >= 30 && diff.box.x <= 50, `box ${JSON.stringify(diff.box)}`);
    assert.ok(existsSync(path.resolve(diff.image)));
    assert.ok(changed.pages[0].findings.some((f) => f.id === 'visual-diff'));
    assert.equal(await readFile(path.join(outDir, '.gitignore'), 'utf8').then((t) => t.includes('*')), true);
  });
});
