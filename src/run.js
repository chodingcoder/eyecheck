// @ts-check
import { existsSync, statSync } from 'node:fs';
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { advanceClock, runAction } from './actions.js';
import { launchBrowser } from './browser.js';
import { startDevServer } from './dev-server.js';
import { analyzeImages, inspectPage, metricsInitScript } from './inpage.js';
import { startStaticServer } from './static-server.js';
import { EyecheckError, displayPath, slugForUrl, stripOrigin, truncate } from './util.js';

export const VERSION = /** @type {{ version: string }} */ (createRequire(import.meta.url)('../package.json')).version;

/**
 * @typedef {'error' | 'warning' | 'note'} Severity
 * @typedef {{ id: string, severity: Severity, message: string, detail?: string, viewports: string[], count: number }} Finding
 * @typedef {{ name: string, width: number, height: number, mobile: boolean }} Viewport
 * @typedef {{
 *   targets?: string[],
 *   serve?: string,
 *   port?: number,
 *   paths?: string[],
 *   viewports?: string | string[],
 *   actions?: import('./actions.js').Action[],
 *   advanceMs?: number,
 *   waitMs?: number,
 *   baseline?: boolean,
 *   compare?: boolean,
 *   diffFail?: number,
 *   diffThreshold?: number,
 *   full?: boolean,
 *   outDir?: string,
 *   ignore?: RegExp[],
 *   skip?: string[],
 *   browser?: string,
 *   headed?: boolean,
 *   timeoutMs?: number,
 *   serveTimeoutMs?: number,
 *   cwd?: string,
 * }} RunOptions
 */

const PRESETS = {
  desktop: { name: 'desktop', width: 1280, height: 800, mobile: false },
  laptop: { name: 'laptop', width: 1440, height: 900, mobile: false },
  tablet: { name: 'tablet', width: 820, height: 1180, mobile: true },
  mobile: { name: 'mobile', width: 390, height: 844, mobile: true },
};

/** Check ids that a --skip group name expands to. */
const SKIP_GROUPS = {
  a11y: ['img-alt', 'control-name', 'input-label', 'no-lang'],
  console: ['console-error', 'console-warning'],
  network: ['http-error', 'request-failed', 'missing-favicon'],
  meta: ['no-title', 'no-lang', 'no-viewport-meta'],
};

/**
 * @param {string | string[] | undefined} input
 * @returns {Viewport[]}
 */
export function parseViewports(input) {
  const list = (Array.isArray(input) ? input.join(',') : input || 'desktop,mobile')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.map((item) => {
    if (item in PRESETS) return { ...PRESETS[/** @type {keyof typeof PRESETS} */ (item)] };
    const m = /^(\d{2,5})x(\d{2,5})$/.exec(item);
    if (m) {
      const width = Number(m[1]);
      return { name: item, width, height: Number(m[2]), mobile: width <= 600 };
    }
    throw new EyecheckError(`Unknown viewport "${item}". Use desktop, laptop, tablet, mobile or WIDTHxHEIGHT (e.g. 1440x900).`);
  });
}

/**
 * Turn what the user typed into a URL. Returns null for things that are not URLs.
 * @param {string} target
 */
export function targetToUrl(target) {
  if (/^https?:\/\//i.test(target)) return target;
  if (/^:\d{1,5}(\/.*)?$/.test(target)) return `http://localhost${target}`;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|[\w.-]+\.(localhost|test|local))(:\d{1,5})?(\/.*)?$/i.test(target)) return `http://${target.replace(/^0\.0\.0\.0/, '127.0.0.1')}`;
  if (/^[\w.-]+:\d{1,5}(\/.*)?$/.test(target) && !existsSync(target)) return `http://${target}`;
  return null;
}

/**
 * Check one or more pages and return a report. Never throws for page problems — those become findings.
 * Throws EyecheckError for setup problems (no browser, bad arguments, dev server failed).
 * @param {RunOptions} opts
 */
export async function run(opts = {}) {
  const started = Date.now();
  const cwd = opts.cwd || process.cwd();
  const outDir = path.resolve(cwd, opts.outDir || '.eyecheck');
  const viewports = parseViewports(opts.viewports);
  const actions = opts.actions || [];
  const waitMs = opts.waitMs ?? 500;
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const diffThreshold = opts.diffThreshold ?? 24;
  const skip = new Set((opts.skip || []).flatMap((s) => SKIP_GROUPS[/** @type {keyof typeof SKIP_GROUPS} */ (s)] || [s]));
  const ignore = opts.ignore || [];
  const useClock = !!opts.advanceMs || actions.some((a) => a.type === 'advance');

  /** @type {Array<() => Promise<void>>} */
  const cleanups = [];
  /** @type {Awaited<ReturnType<typeof startDevServer>> | null} */
  let devServer = null;

  try {
    // ---- 1. Work out which URLs to open
    if (opts.serve) {
      devServer = await startDevServer(opts.serve, { cwd, port: opts.port, timeoutMs: opts.serveTimeoutMs ?? 60_000 });
      cleanups.push(() => /** @type {any} */ (devServer).stop());
    }
    /** @type {Map<string, string>} folder -> origin */
    const servedRoots = new Map();
    /** @param {string} root */
    const serveFolder = async (root) => {
      const existing = servedRoots.get(root);
      if (existing) return existing;
      const server = await startStaticServer(root);
      cleanups.push(server.close);
      servedRoots.set(root, server.origin);
      return server.origin;
    };

    /** @type {string[]} */
    const urls = [];
    const targets = [...(opts.targets || [])];
    if (!targets.length) {
      if (devServer) targets.push(devServer.url);
      else if (existsSync(path.join(cwd, 'index.html'))) targets.push('.');
      else throw new EyecheckError('Nothing to check. Give a URL, an HTML file or a folder, e.g.\n  eyecheck http://localhost:3000\n  eyecheck index.html\n  eyecheck --serve "npm run dev"');
    }
    for (const target of targets) {
      // "/about" means a path on the site we already have (dev server or earlier URL), never the disk root.
      const base = urls[0] || devServer?.url;
      // "/tmp/page.html?x" is a file on disk with a query string, not a path on the site.
      const queryAt = target.search(/[?#]/);
      const onDisk = queryAt > 0 ? target.slice(0, queryAt) : target;
      if (target.startsWith('/') && (base || !existsSync(onDisk))) {
        if (!base) throw new EyecheckError(`"${target}" is a path, but there is no site to put it on. Give a URL first.`);
        urls.push(new URL(target, base).href);
        continue;
      }
      const asUrl = targetToUrl(target);
      if (asUrl) {
        urls.push(asUrl);
        continue;
      }
      // "game.html?autostart&mute" -> serve game.html and open it with that query
      let abs = path.resolve(cwd, target);
      let suffix = '';
      const cut = target.search(/[?#]/);
      if (!existsSync(abs) && cut > 0 && existsSync(path.resolve(cwd, target.slice(0, cut)))) {
        abs = path.resolve(cwd, target.slice(0, cut));
        suffix = target.slice(cut);
      }
      if (!existsSync(abs)) throw new EyecheckError(`Can't find "${target}" (not a URL, file or folder).`);
      if (statSync(abs).isDirectory()) {
        if (!existsSync(path.join(abs, 'index.html'))) {
          const htmlFiles = (await readdir(abs)).filter((f) => /\.html?$/i.test(f)).slice(0, 8);
          throw new EyecheckError(
            htmlFiles.length
              ? `"${target}" has no index.html. Pick a page: ${htmlFiles.map((f) => path.join(target, f)).join(', ')}`
              : `"${target}" has no index.html and no .html files. If it is a project, try: eyecheck --serve "npm run dev"`,
          );
        }
        urls.push(`${await serveFolder(abs)}/${suffix}`);
      } else {
        const origin = await serveFolder(path.dirname(abs));
        urls.push(`${origin}/${encodeURIComponent(path.basename(abs))}${suffix}`);
      }
    }
    for (const p of opts.paths || []) urls.push(new URL(p, urls[0]).href);

    // ---- 2. Prepare output folder
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, '.gitignore'), '# eyecheck output (screenshots, diffs, report). Delete this file to commit baselines.\n*\n');
    await clearOldOutput(outDir);

    // ---- 3. Browser
    const { browser, label: browserLabel } = await launchBrowser({ browser: opts.browser, headed: opts.headed });
    cleanups.push(() => browser.close());
    const chromeVersion = browser.version();
    const analysisPage = await (await browser.newContext()).newPage();
    await analysisPage.setContent('<!doctype html><title>eyecheck</title>');

    // ---- 4. Check each page
    const usedSlugs = new Set();
    const pages = [];
    for (const url of urls) {
      let slug = slugForUrl(url);
      for (let i = 2; usedSlugs.has(slug); i++) slug = `${slugForUrl(url)}-${i}`;
      usedSlugs.add(slug);

      devServer?.markRead();
      const results = await Promise.all(
        viewports.map((vp) =>
          checkViewport(browser, url, vp, {
            slug,
            outDir,
            actions,
            waitMs,
            timeoutMs,
            advanceMs: opts.advanceMs || 0,
            useClock,
            full: !!opts.full,
            chromeVersion,
          }),
        ),
      );

      // Screenshot analysis: solid color + visual diff against baseline
      for (const r of results) {
        if (!r.screenshot) continue;
        const baselineFile = path.join(outDir, 'baseline', path.basename(r.screenshot));
        const compare = !opts.baseline && opts.compare !== false && existsSync(baselineFile);
        try {
          const current = `data:image/png;base64,${(await readFile(r.screenshot)).toString('base64')}`;
          const baseline = compare ? `data:image/png;base64,${(await readFile(baselineFile)).toString('base64')}` : null;
          const analysis = await analysisPage.evaluate(analyzeImages, { current, baseline, threshold: diffThreshold });
          applySolidCheck(r, analysis.solid);
          if (analysis.diff) {
            const { image, ...diff } = analysis.diff;
            /** @type {any} */ (r.viewport).diff = { ...diff, percent: Math.round(diff.percent * 100) / 100 };
            if (image) {
              const diffFile = path.join(outDir, 'diff', path.basename(r.screenshot));
              await mkdir(path.dirname(diffFile), { recursive: true });
              await writeFile(diffFile, Buffer.from(image.split(',')[1], 'base64'));
              /** @type {any} */ (r.viewport).diff.image = displayPath(diffFile);
            }
            const shownPercent = Math.round(diff.percent * 100) / 100; // compare what we display
            if (opts.diffFail !== undefined && shownPercent > opts.diffFail) {
              r.findings.push({
                id: 'visual-diff',
                severity: 'error',
                message: `${shownPercent}% of the screen changed vs the baseline (limit ${opts.diffFail}%)`,
                viewport: r.viewport.name,
              });
            }
          }
        } catch (err) {
          r.findings.push({ id: 'analysis-failed', severity: 'note', message: `Could not analyze screenshot: ${truncate(String(err), 120)}`, viewport: r.viewport.name });
        }
        if (opts.baseline) {
          await mkdir(path.dirname(baselineFile), { recursive: true });
          await copyFile(r.screenshot, baselineFile);
          /** @type {any} */ (r.viewport).baselineSaved = displayPath(baselineFile);
        }
      }

      /** @type {Array<RawFinding>} */
      const raw = results.flatMap((r) => r.findings);
      if (devServer) {
        for (const line of devServer.newErrorLines().slice(0, 8)) {
          raw.push({ id: 'server-log', severity: 'warning', message: truncate(line, 200), viewport: '' });
        }
      }
      const findings = mergeFindings(raw.filter((f) => !skip.has(f.id) && !ignore.some((re) => re.test(`${f.message} ${f.detail || ''}`))));
      pages.push({
        url,
        slug,
        viewports: results.map((r) => {
          const { inspect, ...shown } = r.viewport;
          return { ...shown, screenshot: r.screenshot ? displayPath(r.screenshot) : null };
        }),
        findings,
      });
    }

    const all = pages.flatMap((p) => p.findings);
    const summary = {
      errors: all.filter((f) => f.severity === 'error').length,
      warnings: all.filter((f) => f.severity === 'warning').length,
      notes: all.filter((f) => f.severity === 'note').length,
    };
    const report = {
      tool: 'eyecheck',
      version: VERSION,
      ok: summary.errors === 0,
      summary,
      durationMs: Date.now() - started,
      browser: `${browserLabel} ${chromeVersion}`,
      baselineSaved: !!opts.baseline,
      server: devServer ? { command: opts.serve, url: devServer.url } : null,
      outDir: displayPath(outDir),
      pages,
    };
    await writeFile(path.join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
    return report;
  } finally {
    for (const fn of cleanups.reverse()) {
      try {
        await fn();
      } catch {
        /* best effort */
      }
    }
  }
}

/** @typedef {{ id: string, severity: Severity, message: string, detail?: string, viewport: string }} RawFinding */

/**
 * Merge identical findings from several viewports into one line with a count.
 * @param {RawFinding[]} raw
 * @returns {Finding[]}
 */
export function mergeFindings(raw) {
  /** @type {Map<string, Finding>} */
  const merged = new Map();
  /** @type {Map<string, number>} occurrences per finding per viewport */
  const perViewport = new Map();
  for (const f of raw) {
    const key = `${f.id}\u0000${f.message}\u0000${f.detail || ''}`;
    const vpKey = `${key}\u0000${f.viewport}`;
    const seen = (perViewport.get(vpKey) || 0) + 1;
    perViewport.set(vpKey, seen);
    const existing = merged.get(key);
    if (existing) {
      if (f.viewport && !existing.viewports.includes(f.viewport)) existing.viewports.push(f.viewport);
      existing.count = Math.max(existing.count, seen);
    } else {
      merged.set(key, { id: f.id, severity: f.severity, message: f.message, ...(f.detail ? { detail: f.detail } : {}), viewports: f.viewport ? [f.viewport] : [], count: 1 });
    }
  }
  const order = { error: 0, warning: 1, note: 2 };
  return [...merged.values()].sort((a, b) => order[a.severity] - order[b.severity]);
}

/** Remove screenshots and diffs from the previous run (baselines are kept). @param {string} outDir */
async function clearOldOutput(outDir) {
  for (const dir of [outDir, path.join(outDir, 'diff')]) {
    const entries = await readdir(dir).catch(() => []);
    await Promise.all(entries.filter((f) => f.endsWith('.png')).map((f) => rm(path.join(dir, f), { force: true })));
  }
}

/**
 * @param {{ findings: RawFinding[], viewport: Viewport & Record<string, any> }} r
 * @param {{ ratio: number, color: string }} solid
 */
function applySolidCheck(r, solid) {
  const info = r.viewport.inspect;
  if (!info || r.findings.some((f) => f.id === 'blank-page')) return;
  const canvasCovers = info.canvasCoverage >= 0.5;
  if ((canvasCovers && solid.ratio >= 0.995) || (info.textLength === 0 && solid.ratio >= 0.9995)) {
    r.findings.push({
      id: 'solid-screen',
      severity: 'warning',
      message: canvasCovers
        ? `The <canvas> fills the screen but the screenshot is one solid color (${solid.color}) — rendering may have failed`
        : `The screen is one solid color (${solid.color}) — content may be hidden, off-screen or not rendered`,
      viewport: r.viewport.name,
    });
  }
}

/**
 * Open one URL at one viewport size and collect everything that went wrong.
 * @param {import('playwright-core').Browser} browser
 * @param {string} url
 * @param {Viewport} vp
 * @param {{ slug: string, outDir: string, actions: import('./actions.js').Action[], waitMs: number, timeoutMs: number, advanceMs: number, useClock: boolean, full: boolean, chromeVersion: string }} o
 */
async function checkViewport(browser, url, vp, o) {
  const origin = new URL(url).origin;
  /** @type {RawFinding[]} */
  const findings = [];
  /** @param {Omit<RawFinding, 'viewport'>} f */
  const add = (f) => findings.push({ ...f, viewport: vp.name });
  /** @param {string} u */
  const shortUrl = (u) => truncate(u.startsWith('data:') ? `${u.slice(0, 40)}…` : stripOrigin(u, origin) || '/', 120);
  /** @param {string} u */
  const isSameOrigin = (u) => {
    try {
      return new URL(u).origin === origin;
    } catch {
      return false;
    }
  };

  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: 1,
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
    ignoreHTTPSErrors: true,
    serviceWorkers: 'block',
    ...(vp.mobile
      ? { userAgent: `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${o.chromeVersion} Mobile Safari/537.36` }
      : {}),
  });
  /** @type {Viewport & Record<string, any>} */
  const viewport = { ...vp };
  let screenshot = /** @type {string | null} */ (null);
  /** @type {Map<string, string>} url -> status or network error, for linking broken images to their request */
  const failedUrls = new Map();

  try {
    await context.addInitScript(metricsInitScript);
    const page = await context.newPage();
    page.setDefaultTimeout(o.timeoutMs);

    page.on('console', (msg) => {
      const type = msg.type();
      if (type !== 'error' && type !== 'warning') return;
      const text = msg.text();
      if (type === 'error' && /^Failed to load resource:/.test(text)) return; // reported by the network checks
      const loc = msg.location();
      const where = loc?.url ? `at ${stripOrigin(loc.url, origin)}${loc.lineNumber >= 0 ? `:${loc.lineNumber + 1}` : ''}` : undefined;
      add({ id: type === 'error' ? 'console-error' : 'console-warning', severity: type === 'error' ? 'error' : 'warning', message: truncate(text, 220), detail: where });
    });
    page.on('pageerror', (err) => add(jsErrorFinding(err, origin)));
    page.on('crash', () => add({ id: 'crash', severity: 'error', message: 'The page crashed (renderer died — often out of memory or an infinite loop)' }));
    page.on('dialog', (dialog) => {
      add({ id: 'dialog', severity: 'note', message: `${dialog.type()}("${truncate(dialog.message(), 80)}") appeared and was dismissed` });
      dialog.dismiss().catch(() => {});
    });
    page.on('response', (res) => {
      const status = res.status();
      if (status < 400) return;
      const u = res.url();
      if (/\/favicon\.ico(\?|$)/.test(u)) {
        add({ id: 'missing-favicon', severity: 'note', message: `No favicon (${shortUrl(u)} → ${status})` });
        return;
      }
      failedUrls.set(u, String(status));
      const isPage = res.request().isNavigationRequest() && res.frame() === page.mainFrame();
      add({
        id: 'http-error',
        severity: isSameOrigin(u) || isPage ? 'error' : 'warning',
        message: `${res.request().method()} ${shortUrl(u)} → ${status} (${isPage ? 'the page itself' : res.request().resourceType()})`,
      });
    });
    page.on('requestfailed', (req) => {
      const reason = req.failure()?.errorText || 'failed';
      if (/ERR_ABORTED/.test(reason)) return; // cancelled requests (navigation, media seeking) are normal
      const u = req.url();
      if (/\/favicon\.ico(\?|$)/.test(u)) return;
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) return; // reported as load-failed
      failedUrls.set(u, reason);
      add({ id: 'request-failed', severity: isSameOrigin(u) ? 'error' : 'warning', message: `${req.method()} ${shortUrl(u)} → ${reason} (${req.resourceType()})` });
    });

    /** @param {unknown} err */
    const onClockError = (err) => add(jsErrorFinding(/** @type {Error} */ (err), origin, true));
    if (o.useClock) await page.clock.install();

    // ---- load
    const t0 = Date.now();
    let pageStatus = 0;
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: o.timeoutMs });
      pageStatus = response?.status() ?? 0;
    } catch (err) {
      const msg = String(/** @type {Error} */ (err).message).split('\n')[0];
      const refused = /ERR_CONNECTION_REFUSED|ECONNREFUSED/.test(msg);
      add({
        id: 'load-failed',
        severity: 'error',
        message: refused ? `Nothing is answering at ${url}` : `Could not open ${url}: ${truncate(msg.replace(/^page\.goto:\s*/, ''), 160)}`,
        detail: refused ? 'Start the dev server first, or let eyecheck do it: eyecheck --serve "npm run dev"' : undefined,
      });
      return { viewport, findings, screenshot };
    }
    const remaining = Math.max(1000, o.timeoutMs - (Date.now() - t0));
    await page.waitForLoadState('load', { timeout: remaining }).catch(() => {
      add({ id: 'slow-load', severity: 'warning', message: `The load event did not fire within ${Math.round(o.timeoutMs / 1000)}s (a request may be hanging)` });
    });
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    if (o.waitMs > 0) await page.waitForTimeout(o.waitMs);

    // ---- actions
    /** @param {string} name */
    const onScreenshot = async (name) => {
      const file = path.join(o.outDir, `${o.slug}-${vp.name}-${name}.png`);
      await page.screenshot({ path: file, fullPage: o.full, animations: 'disabled', caret: 'hide' });
      (viewport.extraScreenshots ||= []).push(displayPath(file));
    };
    for (const action of o.actions) {
      try {
        await runAction(page, action, { baseUrl: url, clockInstalled: o.useClock, onScreenshot, onClockError });
      } catch (err) {
        add({ id: 'action-failed', severity: 'error', message: `"${action.raw}" failed: ${truncate(String(/** @type {Error} */ (err).message).split('\n')[0], 160)}` });
        break;
      }
    }
    if (o.advanceMs > 0) {
      const a0 = Date.now();
      await advanceClock(page, o.advanceMs, onClockError);
      viewport.advanced = { fakeMs: o.advanceMs, realMs: Date.now() - a0 };
    }
    if (o.actions.length || o.advanceMs) await page.waitForTimeout(100);

    // ---- inspect the rendered result
    const info = await page.evaluate(inspectPage).catch((err) => {
      add({ id: 'inspect-failed', severity: 'note', message: `Could not inspect the page: ${truncate(String(err.message), 120)}` });
      return null;
    });
    if (info) {
      viewport.metrics = info.metrics;
      viewport.title = info.title;
      viewport.inspect = { textLength: info.textLength, canvasCoverage: await canvasCoverage(page, vp) };
      // A broken <img> is one problem, not two: drop the matching network line and keep the one that names the element.
      for (const img of info.brokenImages) {
        const reason = failedUrls.get(img.src);
        if (!reason) continue;
        /** @type {any} */ (img).reason = reason;
        const short = shortUrl(img.src);
        for (let i = findings.length - 1; i >= 0; i--) {
          const f = findings[i];
          if ((f.id === 'http-error' || f.id === 'request-failed') && f.message.includes(` ${short} → `)) findings.splice(i, 1);
        }
      }
      // An error page (404/500) only needs the status line, not title/a11y nitpicks about the error page.
      if (pageStatus < 400) addPageFindings(info, vp, add, shortUrl);
    }

    // ---- screenshot
    screenshot = path.join(o.outDir, `${o.slug}-${vp.name}.png`);
    try {
      await page.screenshot({ path: screenshot, fullPage: o.full, animations: 'disabled', caret: 'hide', timeout: 15_000 });
    } catch (err) {
      add({ id: 'screenshot-failed', severity: 'note', message: `Screenshot failed: ${truncate(String(/** @type {Error} */ (err).message).split('\n')[0], 120)}` });
      screenshot = null;
    }
  } finally {
    await context.close().catch(() => {});
  }
  return { viewport, findings, screenshot };
}

/**
 * What fraction of the viewport is covered by the biggest visible canvas?
 * @param {import('playwright-core').Page} page
 * @param {Viewport} vp
 */
async function canvasCoverage(page, vp) {
  return page
    .evaluate(
      ({ w, h }) => {
        let best = 0;
        for (const c of Array.from(document.querySelectorAll('canvas'))) {
          const r = c.getBoundingClientRect();
          const visW = Math.max(0, Math.min(r.right, w) - Math.max(r.left, 0));
          const visH = Math.max(0, Math.min(r.bottom, h) - Math.max(r.top, 0));
          best = Math.max(best, (visW * visH) / (w * h));
        }
        return best;
      },
      { w: vp.width, h: vp.height },
    )
    .catch(() => 0);
}

/**
 * @param {Error} err
 * @param {string} origin
 * @param {boolean} [duringAdvance]
 * @returns {Omit<RawFinding, 'viewport'>}
 */
function jsErrorFinding(err, origin, duringAdvance = false) {
  let message = String(err?.message || err)
    .replace(/^clock\.runFor:\s*/, '')
    .split('\n')[0];
  if (duringAdvance) message = message.replace(/^Error:\s*/, '');
  const frames = String(err?.stack || '')
    .split('\n')
    .filter((l) => /^\s+at /.test(l))
    .map((l) => stripOrigin(l.trim(), origin));
  const own = frames.find((f) => !/node_modules|\.vite\/deps|chunk-[A-Z0-9]{6,}|<anonymous>|eyecheck|playwright/i.test(f)) || frames[0];
  return {
    id: 'js-error',
    severity: 'error',
    message: truncate(message, 220) + (duringAdvance ? ' (while fast-forwarding time)' : ''),
    detail: own ? truncate(own, 160) : undefined,
  };
}

/**
 * @param {ReturnType<typeof inspectPage>} info
 * @param {Viewport} vp
 * @param {(f: Omit<RawFinding, 'viewport'>) => void} add
 * @param {(u: string) => string} shortUrl
 */
function addPageFindings(info, vp, add, shortUrl) {
  if (info.overflow) {
    const { pageWidth, viewportWidth, culprits } = info.overflow;
    add({
      id: 'overflow',
      severity: 'warning',
      message: `Page is ${pageWidth}px wide on a ${viewportWidth}px screen (sideways scrolling)`,
      detail: culprits.length ? `caused by: ${culprits.map((c) => `${c.selector} (${c.width}px wide, ends at ${c.right}px)`).join('; ')}` : undefined,
    });
  }
  for (const img of info.brokenImages) {
    const reason = /** @type {any} */ (img).reason;
    add({ id: 'broken-image', severity: 'error', message: `Image did not load: ${shortUrl(img.src)}${reason ? ` (${reason})` : ''}`, detail: `element: ${img.selector}` });
  }
  if (info.textLength === 0 && info.mediaCount === 0 && info.styledBoxes === 0) {
    add({ id: 'blank-page', severity: 'error', message: 'Nothing is visible on the page (no text, images, canvas or styled boxes)' });
  }
  if (vp.mobile && !info.hasViewportMeta) {
    add({ id: 'no-viewport-meta', severity: 'warning', message: 'No <meta name="viewport"> — phones will show a tiny zoomed-out desktop layout' });
  }
  if (!info.title) add({ id: 'no-title', severity: 'warning', message: 'The page has no <title>' });
  if (!info.lang) add({ id: 'no-lang', severity: 'note', message: '<html> has no lang attribute (screen readers guess the language)' });
  const { imgNoAlt, namelessControls, unlabeledInputs } = info.a11y;
  if (imgNoAlt.count) add({ id: 'img-alt', severity: 'warning', message: `${imgNoAlt.count} image(s) without alt text`, detail: imgNoAlt.examples.join(', ') });
  if (namelessControls.count)
    add({ id: 'control-name', severity: 'warning', message: `${namelessControls.count} button(s)/link(s) with no readable name`, detail: namelessControls.examples.join(', ') });
  if (unlabeledInputs.count)
    add({ id: 'input-label', severity: 'warning', message: `${unlabeledInputs.count} form field(s) without a label`, detail: unlabeledInputs.examples.join(', ') });
}
