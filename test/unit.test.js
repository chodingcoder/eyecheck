import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAction, splitActions } from '../src/actions.js';
import { findServerUrl } from '../src/dev-server.js';
import { formatText } from '../src/report.js';
import { mergeFindings, parseViewports, targetToUrl } from '../src/run.js';
import { parseDuration, slugForUrl, stripAnsi, truncate } from '../src/util.js';

test('parseDuration understands ms, s, m and bare numbers', () => {
  assert.equal(parseDuration('500'), 500);
  assert.equal(parseDuration('500ms'), 500);
  assert.equal(parseDuration('2s'), 2000);
  assert.equal(parseDuration('1.5s'), 1500);
  assert.equal(parseDuration('1m'), 60_000);
  assert.equal(parseDuration(42), 42);
  assert.throws(() => parseDuration('soon'), /Not a duration/);
});

test('slugForUrl makes short file-safe names', () => {
  assert.equal(slugForUrl('http://localhost:3000/'), 'index');
  assert.equal(slugForUrl('http://localhost:3000/about/team?x=1'), 'about-team');
  assert.equal(slugForUrl('http://127.0.0.1:5000/game.html'), 'game');
  assert.equal(slugForUrl('http://localhost:5173/#/settings'), 'settings');
  assert.equal(slugForUrl('http://127.0.0.1:5000/%EA%B1%B0%EB%AF%B8%EC%A4%84%20%EB%B0%A9%EA%B3%BC%ED%9B%84.html'), '거미줄-방과후');
  assert.equal(slugForUrl('http://127.0.0.1:5000/%D0%B8%D0%B3%D1%80%D0%B0.html'), 'игра');
});

test('targetToUrl accepts the shortcuts people actually type', () => {
  assert.equal(targetToUrl('http://example.com'), 'http://example.com');
  assert.equal(targetToUrl(':3000'), 'http://localhost:3000');
  assert.equal(targetToUrl(':3000/about'), 'http://localhost:3000/about');
  assert.equal(targetToUrl('localhost:5173'), 'http://localhost:5173');
  assert.equal(targetToUrl('127.0.0.1:8080/x'), 'http://127.0.0.1:8080/x');
  assert.equal(targetToUrl('0.0.0.0:4000'), 'http://127.0.0.1:4000');
  assert.equal(targetToUrl('myapp.localhost:3000'), 'http://myapp.localhost:3000');
  assert.equal(targetToUrl('index.html'), null);
  assert.equal(targetToUrl('./dist'), null);
});

test('parseViewports knows presets and custom sizes', () => {
  assert.deepEqual(
    parseViewports(undefined).map((v) => v.name),
    ['desktop', 'mobile'],
  );
  const [custom] = parseViewports('1440x900');
  assert.deepEqual(custom, { name: '1440x900', width: 1440, height: 900, mobile: false });
  assert.equal(parseViewports('375x667')[0].mobile, true);
  assert.throws(() => parseViewports('huge'), /Unknown viewport/);
});

test('actions parse into structured steps', () => {
  assert.deepEqual(parseAction('click #start'), { type: 'click', selector: '#start', raw: 'click #start' });
  assert.deepEqual(parseAction('click 120,340'), { type: 'click', x: 120, y: 340, raw: 'click 120,340' });
  assert.deepEqual(parseAction('type "#name input" Ada Lovelace'), {
    type: 'type',
    selector: '#name input',
    text: 'Ada Lovelace',
    raw: 'type "#name input" Ada Lovelace',
  });
  assert.deepEqual(parseAction('hold ArrowRight 2s'), { type: 'hold', key: 'ArrowRight', ms: 2000, raw: 'hold ArrowRight 2s' });
  assert.deepEqual(parseAction('advance 30s'), { type: 'advance', ms: 30_000, raw: 'advance 30s' });
  assert.deepEqual(parseAction('scroll bottom'), { type: 'scroll', to: 'bottom', raw: 'scroll bottom' });
  assert.throws(() => parseAction('dance'), /Unknown action/);
  assert.throws(() => parseAction('click'), /needs/);
});

test('splitActions splits on ; but not inside quotes', () => {
  assert.deepEqual(splitActions('click #a; wait 1s ;press Enter'), ['click #a', 'wait 1s', 'press Enter']);
  assert.deepEqual(splitActions('type "#x" "a;b"; press Enter'), ['type "#x" "a;b"', 'press Enter']);
});

test('findServerUrl reads dev server banners', () => {
  assert.equal(findServerUrl('  \u001b[32m➜\u001b[39m  Local:   \u001b[36mhttp://localhost:\u001b[1m5173\u001b[22m/\u001b[39m'), 'http://localhost:5173/');
  assert.equal(findServerUrl('- Local:        http://localhost:3000'), 'http://localhost:3000');
  assert.equal(findServerUrl('Server running at http://0.0.0.0:8080.'), 'http://127.0.0.1:8080');
  assert.equal(findServerUrl('compiled successfully'), null);
});

test('mergeFindings joins viewports and counts repeats', () => {
  const merged = mergeFindings([
    { id: 'js-error', severity: 'error', message: 'boom', viewport: 'desktop' },
    { id: 'js-error', severity: 'error', message: 'boom', viewport: 'desktop' },
    { id: 'js-error', severity: 'error', message: 'boom', viewport: 'mobile' },
    { id: 'no-lang', severity: 'note', message: 'no lang', viewport: 'mobile' },
    { id: 'overflow', severity: 'warning', message: 'wide', viewport: 'mobile' },
  ]);
  assert.equal(merged.length, 3);
  assert.deepEqual(merged[0], { id: 'js-error', severity: 'error', message: 'boom', viewports: ['desktop', 'mobile'], count: 2 });
  assert.deepEqual(
    merged.map((f) => f.severity),
    ['error', 'warning', 'note'],
  );
});

test('text helpers', () => {
  assert.equal(stripAnsi('\u001b[31mred\u001b[0m'), 'red');
  assert.equal(truncate('a   b\n c', 10), 'a b c');
  assert.equal(truncate('abcdefghijkl', 5), 'abcd…');
});

test('formatText is short and names every problem', () => {
  const report = {
    tool: 'eyecheck',
    version: '0.0.0',
    ok: false,
    summary: { errors: 1, warnings: 1, notes: 1 },
    durationMs: 1234,
    browser: 'chrome 1',
    baselineSaved: false,
    server: null,
    outDir: '.eyecheck',
    pages: [
      {
        url: 'http://localhost:3000/',
        slug: 'index',
        viewports: [
          { name: 'desktop', width: 1280, height: 800, mobile: false, screenshot: '.eyecheck/index-desktop.png', metrics: { requests: 3, transferBytes: 2048, cls: 0, loadMs: 100, lcpMs: null } },
          { name: 'mobile', width: 390, height: 844, mobile: true, screenshot: '.eyecheck/index-mobile.png' },
        ],
        findings: [
          { id: 'js-error', severity: 'error', message: 'x is not defined', detail: 'at /app.js:3:1', viewports: ['desktop', 'mobile'], count: 2 },
          { id: 'overflow', severity: 'warning', message: 'Page is 500px wide', viewports: ['mobile'], count: 1 },
          { id: 'no-lang', severity: 'note', message: 'no lang', viewports: ['desktop', 'mobile'], count: 1 },
        ],
      },
    ],
  };
  const text = formatText(/** @type {any} */ (report));
  assert.match(text, /^eyecheck 0\.0\.0 · 1 page · desktop 1280x800, mobile 390x844 · 1\.2s/);
  assert.match(text, /FAIL {2}1 error, 1 warning/);
  assert.match(text, /ERROR {2}js-error {9}x is not defined ×2/);
  assert.match(text, /at \/app\.js:3:1/);
  assert.match(text, /WARN {3}overflow {9}\[mobile\] Page is 500px wide/);
  assert.doesNotMatch(text, /no lang/);
  assert.match(text, /1 note hidden \(--verbose\)/);
  assert.ok(text.split('\n').length < 20, 'report should stay short');
  assert.match(formatText(/** @type {any} */ (report), { verbose: true }), /note {3}no-lang/);
});
