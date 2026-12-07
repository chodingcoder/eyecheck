// @ts-check
import { EyecheckError, parseDuration } from './util.js';

/**
 * @typedef {(
 *   | { type: 'click' | 'dblclick' | 'hover', selector?: string, x?: number, y?: number, raw: string }
 *   | { type: 'type', selector: string, text: string, raw: string }
 *   | { type: 'press', key: string, raw: string }
 *   | { type: 'hold', key: string, ms: number, raw: string }
 *   | { type: 'wait' | 'advance', ms: number, raw: string }
 *   | { type: 'scroll', to: 'top' | 'bottom' | number, raw: string }
 *   | { type: 'goto', path: string, raw: string }
 *   | { type: 'screenshot', name: string, raw: string }
 * )} Action
 */

export const ACTION_HELP = `Actions (--do, repeatable, or several in one string separated by ";"):
  click <selector | x,y>      click an element (CSS or text=...) or a point
  dblclick <selector | x,y>   double-click
  hover <selector>            move the mouse over an element
  type <selector> <text>      fill an input ("quote" selectors that contain spaces)
  press <key>                 press a key: Enter, Space, ArrowLeft, Control+A ...
  hold <key> <time>           hold a key down, e.g. hold ArrowRight 2s
  wait <time>                 wait in real time, e.g. wait 500ms
  advance <time>              fast-forward timers/animations in fake time, e.g. advance 30s
  scroll <top|bottom|px>      scroll the page
  goto <path>                 open another path on the same site
  screenshot <name>           save an extra screenshot at this point`;

/**
 * Split "click #a; wait 1s" into parts, ignoring ";" inside quotes.
 * @param {string} input
 */
export function splitActions(input) {
  const parts = [];
  let current = '';
  let quote = '';
  for (const ch of input) {
    if (quote) {
      if (ch === quote) quote = '';
      current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ';') {
      if (current.trim()) parts.push(current.trim());
      current = '';
    } else current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Take the first argument (quoted or a single token) off a string.
 * @param {string} rest
 * @returns {[string, string]}
 */
function takeArg(rest) {
  const s = rest.trim();
  if (s.startsWith('"') || s.startsWith("'")) {
    const end = s.indexOf(s[0], 1);
    if (end > 0) return [s.slice(1, end), s.slice(end + 1).trim()];
  }
  const m = /^(\S+)\s*(.*)$/s.exec(s);
  return m ? [m[1], m[2]] : ['', ''];
}

/** @param {string} s */
const unquote = (s) => (/^(["']).*\1$/s.test(s) ? s.slice(1, -1) : s);

/**
 * @param {string} raw
 * @returns {Action}
 */
export function parseAction(raw) {
  const m = /^(\w+)\s*(.*)$/s.exec(raw.trim());
  if (!m) throw new EyecheckError(`Empty action. ${ACTION_HELP}`);
  const verb = m[1].toLowerCase();
  const rest = m[2].trim();
  const need = (/** @type {string} */ what) => {
    if (!rest) throw new EyecheckError(`Action "${raw}" needs ${what}.\n${ACTION_HELP}`);
  };
  switch (verb) {
    case 'click':
    case 'dblclick':
    case 'hover': {
      need('a selector or x,y');
      const point = /^(\d+)\s*,\s*(\d+)$/.exec(rest);
      if (point) return { type: verb, x: Number(point[1]), y: Number(point[2]), raw };
      return { type: verb, selector: unquote(rest), raw };
    }
    case 'type':
    case 'fill': {
      need('a selector and text');
      const [selector, text] = takeArg(rest);
      return { type: 'type', selector, text: unquote(text), raw };
    }
    case 'press':
      need('a key');
      return { type: 'press', key: rest, raw };
    case 'hold': {
      need('a key and a time');
      const [key, time] = takeArg(rest);
      return { type: 'hold', key, ms: parseDuration(time || '500ms'), raw };
    }
    case 'wait':
    case 'sleep':
      need('a time');
      return { type: 'wait', ms: parseDuration(rest), raw };
    case 'advance':
    case 'tick':
      need('a time');
      return { type: 'advance', ms: parseDuration(rest), raw };
    case 'scroll': {
      need('top, bottom or a pixel amount');
      if (rest === 'top' || rest === 'bottom') return { type: 'scroll', to: rest, raw };
      const px = Number(rest.replace(/px$/, ''));
      if (!Number.isFinite(px)) throw new EyecheckError(`Action "${raw}": scroll takes top, bottom or a number of pixels`);
      return { type: 'scroll', to: px, raw };
    }
    case 'goto':
      need('a path');
      return { type: 'goto', path: rest, raw };
    case 'screenshot':
    case 'shot':
      return { type: 'screenshot', name: (rest || 'step').replace(/[^a-zA-Z0-9-_]+/g, '-'), raw };
    default:
      throw new EyecheckError(`Unknown action "${verb}" in "${raw}".\n${ACTION_HELP}`);
  }
}

/**
 * Run one action on a page.
 * @param {import('playwright-core').Page} page
 * @param {Action} action
 * @param {{ baseUrl: string, clockInstalled: boolean, onScreenshot: (name: string) => Promise<void>, onClockError: (err: unknown) => void }} ctx
 */
export async function runAction(page, action, ctx) {
  try {
    await runActionInner(page, action, ctx);
  } catch (err) {
    // Playwright says "Timeout 5000ms exceeded"; say WHY instead.
    const selector = 'selector' in action ? action.selector : undefined;
    if (selector && /Timeout \d+ms exceeded/.test(String(/** @type {Error} */ (err).message))) {
      const loc = page.locator(selector);
      const count = await loc.count().catch(() => -1);
      if (count === 0) throw new Error(`no element matches "${selector}" (waited 5s)`);
      if (count > 0 && !(await loc.first().isVisible().catch(() => false))) throw new Error(`"${selector}" exists but is not visible`);
      if (count > 0 && !(await loc.first().isEnabled().catch(() => true))) throw new Error(`"${selector}" is disabled`);
      throw new Error(`"${selector}" could not be used — it may be covered by another element or still moving`);
    }
    throw err;
  }
}

/**
 * @param {import('playwright-core').Page} page
 * @param {Action} action
 * @param {Parameters<typeof runAction>[2]} ctx
 */
async function runActionInner(page, action, ctx) {
  const timeout = 5000;
  switch (action.type) {
    case 'click':
    case 'dblclick':
    case 'hover': {
      if (action.selector === undefined) {
        const x = /** @type {number} */ (action.x);
        const y = /** @type {number} */ (action.y);
        if (action.type === 'hover') await page.mouse.move(x, y);
        else await page.mouse.click(x, y, { clickCount: action.type === 'dblclick' ? 2 : 1 });
      } else {
        const target = page.locator(action.selector).first();
        if (action.type === 'click') await target.click({ timeout });
        else if (action.type === 'dblclick') await target.dblclick({ timeout });
        else await target.hover({ timeout });
      }
      break;
    }
    case 'type': {
      const target = page.locator(action.selector).first();
      try {
        await target.fill(action.text, { timeout });
      } catch {
        await target.click({ timeout });
        await page.keyboard.type(action.text);
      }
      break;
    }
    case 'press':
      await page.keyboard.press(action.key);
      break;
    case 'hold':
      await page.keyboard.down(action.key);
      if (ctx.clockInstalled) await advanceClock(page, action.ms, ctx.onClockError);
      else await page.waitForTimeout(action.ms);
      await page.keyboard.up(action.key);
      break;
    case 'wait':
      await page.waitForTimeout(action.ms);
      break;
    case 'advance':
      await advanceClock(page, action.ms, ctx.onClockError);
      break;
    case 'scroll':
      await page.evaluate((to) => {
        const y = to === 'top' ? 0 : to === 'bottom' ? document.documentElement.scrollHeight : window.scrollY + Number(to);
        window.scrollTo(0, y);
      }, action.to);
      break;
    case 'goto':
      await page.goto(new URL(action.path, ctx.baseUrl).href, { waitUntil: 'load' });
      break;
    case 'screenshot':
      await ctx.onScreenshot(action.name);
      break;
  }
}

/**
 * Fast-forward the page's fake clock. Errors thrown by timers during the jump are reported, not fatal.
 * @param {import('playwright-core').Page} page
 * @param {number} ms
 * @param {(err: unknown) => void} onError
 */
export async function advanceClock(page, ms, onError) {
  // Run in 1-second slices so one error does not hide the rest of the timeline.
  let left = ms;
  while (left > 0) {
    const step = Math.min(1000, left);
    try {
      await page.clock.runFor(step);
    } catch (err) {
      onError(err);
    }
    left -= step;
  }
}
