// @ts-check
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { EyecheckError } from './util.js';

/** Well-known install locations, tried after Playwright's own channel lookup. */
function systemBrowserPaths() {
  if (process.platform === 'win32') {
    const roots = [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env['LOCALAPPDATA']].filter(Boolean);
    const rel = [
      'Google/Chrome/Application/chrome.exe',
      'Microsoft/Edge/Application/msedge.exe',
      'BraveSoftware/Brave-Browser/Application/brave.exe',
      'Chromium/Application/chrome.exe',
    ];
    return roots.flatMap((root) => rel.map((r) => path.join(/** @type {string} */ (root), r)));
  }
  if (process.platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
  }
  return [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/microsoft-edge',
    '/usr/bin/brave-browser',
  ];
}

/**
 * Launch a Chromium-based browser that is already on this machine.
 * Order: explicit choice -> $EYECHECK_BROWSER -> Chrome -> Edge -> common paths -> Playwright's Chromium.
 * @param {{ browser?: string, headed?: boolean }} opts
 */
export async function launchBrowser({ browser, headed } = {}) {
  /** @type {Array<{ label: string, options: import('playwright-core').LaunchOptions }>} */
  const attempts = [];
  const choice = browser || process.env['EYECHECK_BROWSER'];
  if (choice) {
    if (/^(chrome|msedge)(-beta|-dev|-canary)?$/.test(choice)) attempts.push({ label: choice, options: { channel: choice } });
    else if (choice === 'chromium') attempts.push({ label: 'chromium', options: {} });
    else attempts.push({ label: choice, options: { executablePath: choice } });
  } else {
    attempts.push({ label: 'chrome', options: { channel: 'chrome' } });
    attempts.push({ label: 'msedge', options: { channel: 'msedge' } });
    for (const p of systemBrowserPaths()) if (existsSync(p)) attempts.push({ label: p, options: { executablePath: p } });
    attempts.push({ label: 'playwright chromium', options: {} });
  }

  const failures = [];
  for (const { label, options } of attempts) {
    try {
      const instance = await chromium.launch({
        ...options,
        headless: !headed,
        args: ['--mute-audio', '--hide-scrollbars', '--disable-features=Translate'],
      });
      return { browser: instance, label };
    } catch (err) {
      failures.push(`${label}: ${String(/** @type {Error} */ (err).message).split('\n')[0]}`);
    }
  }
  throw new EyecheckError(
    [
      'Could not start a Chromium-based browser (Chrome, Edge, Brave or Chromium).',
      'Install Google Chrome, or run:  npx playwright install chromium',
      'Or point to one:  eyecheck --browser /path/to/chrome',
      '',
      ...failures.map((f) => `  - ${f}`),
    ].join('\n'),
  );
}
