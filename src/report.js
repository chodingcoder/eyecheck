// @ts-check
import { decodeUrlText, formatBytes, formatMs } from './util.js';

/** @typedef {Awaited<ReturnType<typeof import('./run.js').run>>} Report */

/**
 * @param {boolean} enabled
 */
function palette(enabled) {
  /** @param {string} code */
  const wrap = (code) => (/** @type {string} */ s) => (enabled ? `\u001b[${code}m${s}\u001b[0m` : s);
  return { red: wrap('31'), yellow: wrap('33'), green: wrap('32'), dim: wrap('2'), bold: wrap('1'), cyan: wrap('36') };
}

/**
 * Plain-text report. Short on purpose: every line costs an AI agent context.
 * @param {Report} report
 * @param {{ color?: boolean, verbose?: boolean, maxFindings?: number }} [opts]
 */
export function formatText(report, { color = false, verbose = false, maxFindings = 15 } = {}) {
  const c = palette(color);
  const lines = [];
  const vpNames = report.pages[0]?.viewports.map((v) => `${v.name} ${v.width}x${v.height}`).join(', ') || '';
  lines.push(c.dim(`eyecheck ${report.version} · ${report.pages.length} page${report.pages.length === 1 ? '' : 's'} · ${vpNames} · ${formatMs(report.durationMs)}`));
  lines.push('');

  const { errors, warnings, notes } = report.summary;
  const counts = `${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`;
  lines.push(errors ? `${c.bold(c.red('FAIL'))}  ${counts}` : `${c.bold(c.green('PASS'))}  ${counts}`);

  let hiddenNotes = 0;
  for (const page of report.pages) {
    lines.push('');
    lines.push(c.bold(decodeUrlText(page.url)));
    const allVps = page.viewports.length;
    const shown = page.findings.filter((f) => verbose || f.severity !== 'note');
    hiddenNotes += page.findings.length - shown.length;
    const limited = verbose ? shown : shown.slice(0, maxFindings);
    for (const f of limited) {
      const label = f.severity === 'error' ? c.red('ERROR  ') : f.severity === 'warning' ? c.yellow('WARN   ') : c.dim('note   ');
      const where = f.viewports.length && f.viewports.length < allVps ? c.cyan(`[${f.viewports.join(', ')}] `) : '';
      const times = f.count > 1 ? c.dim(` ×${f.count}`) : '';
      lines.push(`  ${label}${`${f.id} `.padEnd(17)}${where}${f.message}${times}`);
      if (f.detail) lines.push(`${' '.repeat(26)}${c.dim(f.detail)}`);
    }
    if (shown.length > limited.length) lines.push(c.dim(`  … ${shown.length - limited.length} more in ${report.outDir}/report.json`));
    if (!shown.length) lines.push(c.green('  no problems found'));

    // Visual diff / baseline
    const diffs = page.viewports.filter((v) => /** @type {any} */ (v).diff);
    if (diffs.length) {
      lines.push(`  ${c.bold('visual diff vs baseline:')}`);
      for (const v of diffs) {
        const d = /** @type {any} */ (v).diff;
        if (!d.changedPixels) {
          lines.push(`    ${v.name}: no visual change`);
          continue;
        }
        const box = d.box ? ` around x=${d.box.x} y=${d.box.y} (${d.box.width}x${d.box.height})` : '';
        const size = d.sizeChanged ? ` · size changed from ${d.baselineSize.width}x${d.baselineSize.height}` : '';
        lines.push(`    ${v.name}: ${c.yellow(`${d.percent}% changed`)}${box}${size} → ${d.image}`);
      }
    }
    const saved = page.viewports.filter((v) => /** @type {any} */ (v).baselineSaved);
    if (saved.length) lines.push(`  ${c.green('baseline saved')} for ${saved.map((v) => v.name).join(', ')} → ${report.outDir}/baseline/ (next runs will show what changed)`);

    const adv = page.viewports.find((v) => /** @type {any} */ (v).advanced);
    if (adv) {
      const a = /** @type {any} */ (adv).advanced;
      lines.push(c.dim(`  fast-forwarded ${formatMs(a.fakeMs)} of page time in ${formatMs(a.realMs)}`));
    }

    const m = /** @type {any} */ (page.viewports[0])?.metrics;
    if (m) {
      const bits = [];
      if (/** @type {any} */ (page.viewports[0]).title) bits.push(`"${/** @type {any} */ (page.viewports[0]).title}"`);
      if (m.loadMs) bits.push(`load ${formatMs(m.loadMs)}`);
      bits.push(`${m.requests} request${m.requests === 1 ? '' : 's'}`);
      if (m.transferBytes) bits.push(formatBytes(m.transferBytes));
      if (m.lcpMs) bits.push(`LCP ${formatMs(m.lcpMs)}`);
      bits.push(`CLS ${m.cls}`);
      lines.push(c.dim(`  ${bits.join(' · ')}`));
    }
    const shots = page.viewports.flatMap((v) => [v.screenshot, .../** @type {any} */ (v).extraScreenshots || []]).filter(Boolean);
    if (shots.length) lines.push(`  screenshots: ${shots.join('  ')}`);
  }

  lines.push('');
  const tail = [];
  if (hiddenNotes) tail.push(`${hiddenNotes} note${hiddenNotes === 1 ? '' : 's'} hidden (--verbose)`);
  tail.push(`full report: ${report.outDir}/report.json`);
  lines.push(c.dim(tail.join(' · ')));
  return lines.join('\n');
}

/**
 * Markdown summary for GitHub Actions ($GITHUB_STEP_SUMMARY).
 * @param {Report} report
 */
export function formatMarkdown(report) {
  const { errors, warnings } = report.summary;
  const out = [`### ${errors ? '❌' : '✅'} eyecheck — ${errors} error(s), ${warnings} warning(s)`, ''];
  for (const page of report.pages) {
    out.push(`**${decodeUrlText(page.url)}**`, '');
    const rows = page.findings.filter((f) => f.severity !== 'note');
    if (!rows.length) {
      out.push('No problems found.', '');
      continue;
    }
    out.push('| | Check | Problem | Viewports |', '|---|---|---|---|');
    for (const f of rows) {
      const icon = f.severity === 'error' ? '🔴' : '🟡';
      const msg = `${f.message}${f.count > 1 ? ` ×${f.count}` : ''}${f.detail ? `<br><sub>${f.detail}</sub>` : ''}`.replace(/\|/g, '\\|');
      out.push(`| ${icon} | \`${f.id}\` | ${msg} | ${f.viewports.join(', ')} |`);
    }
    out.push('');
  }
  return out.join('\n');
}

/**
 * GitHub Actions annotations (shown on the run page and PR checks).
 * @param {Report} report
 */
export function formatAnnotations(report) {
  /** @param {string} s */
  const esc = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  return report.pages
    .flatMap((p) =>
      p.findings
        .filter((f) => f.severity !== 'note')
        .map((f) => `::${f.severity === 'error' ? 'error' : 'warning'} title=eyecheck ${f.id}::${esc(`${p.url} — ${f.message}${f.detail ? ` (${f.detail})` : ''}`)}`),
    )
    .join('\n');
}
