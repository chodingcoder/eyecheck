// @ts-check
import path from 'node:path';

/** Error that should be shown to the user without a stack trace (exit code 2). */
export class EyecheckError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'EyecheckError';
  }
}

/**
 * Parse a human duration: "500", "500ms", "2s", "1.5s", "1m".
 * A bare number is milliseconds.
 * @param {string | number} value
 * @returns {number} milliseconds
 */
export function parseDuration(value) {
  if (typeof value === 'number') return value;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(ms|s|m)?\s*$/i.exec(String(value));
  if (!m) throw new EyecheckError(`Not a duration: "${value}" (try 500ms, 2s or 1m)`);
  const n = Number(m[1]);
  const unit = (m[2] || 'ms').toLowerCase();
  return Math.round(unit === 'm' ? n * 60_000 : unit === 's' ? n * 1000 : n);
}

/** @param {number} ms */
export function formatMs(ms) {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

/** @param {number} bytes */
export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Turn a URL path into a short file-name-safe slug.
 * "/" -> "index", "/about/team?x=1" -> "about-team"
 * @param {string} urlString
 */
export function slugForUrl(urlString) {
  let pathname = '/';
  try {
    const u = new URL(urlString);
    pathname = decodeUrlText(u.pathname + (u.hash.length > 2 ? `-${u.hash.slice(1)}` : ''));
  } catch {
    pathname = urlString;
  }
  const slug = pathname
    .replace(/\.(html?|php|aspx?)$/i, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-') // keep letters of every language: "/게임.html" -> "게임"
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60)
    .replace(/-+$/, '');
  return slug || 'index';
}

/**
 * Percent-decode a URL (or text containing URLs) for display; leaves it alone if it is not valid.
 * @param {string} text
 */
export function decodeUrlText(text) {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}

/**
 * Path for display: relative to cwd, forward slashes.
 * @param {string} p
 */
export function displayPath(p) {
  const rel = path.relative(process.cwd(), p);
  const shown = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : p;
  return shown.split(path.sep).join('/');
}

/**
 * Shorten a long string for one-line display.
 * @param {string} text
 * @param {number} max
 */
export function truncate(text, max) {
  const oneLine = String(text).replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

/**
 * Remove the origin from URLs inside a string so messages stay short.
 * @param {string} text
 * @param {string} origin e.g. "http://localhost:5173"
 */
export function stripOrigin(text, origin) {
  if (!origin || origin === 'null') return decodeUrlText(text);
  // "/:44:53" (inline script of a page served at "/") reads like a typo; DevTools calls it "(index)".
  return decodeUrlText(text.split(origin).join('').replace(/\/:(\d+)/g, '/(index):$1'));
}

/** Strip ANSI escape codes. @param {string} text */
export function stripAnsi(text) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '');
}

/** @param {number} ms */
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
