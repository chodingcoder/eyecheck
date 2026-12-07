// @ts-check
import { existsSync } from 'node:fs';
import { appendFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { ACTION_HELP, parseAction, splitActions } from './actions.js';
import { setupAgents } from './agent-setup.js';
import { formatAnnotations, formatMarkdown, formatText } from './report.js';
import { VERSION, run } from './run.js';
import { EyecheckError, parseDuration } from './util.js';

const HELP = `eyecheck ${VERSION} — give your AI agent eyes.
Loads a page in a real browser and reports what is broken, in a few lines.

Usage
  eyecheck [url | file.html | folder ...] [options]
  eyecheck init           teach this project's AI agents to use eyecheck
                          (adds a section to CLAUDE.md / AGENTS.md, installs a Claude Code skill)

Examples
  eyecheck http://localhost:5173            check a running dev server
  eyecheck index.html                       check a local file (served over http)
  eyecheck --serve "npm run dev"            start the dev server, check, stop it
  eyecheck :3000 /about /pricing            check several pages of one site
  eyecheck :5173 --baseline                 remember how it looks now...
  eyecheck :5173                            ...then see what changed after edits
  eyecheck game.html --do "click #start" --advance 30s
                                            play 30s of game time in a moment

Options
  -s, --serve <cmd>       start a dev server, wait for its URL, check it, stop it
      --port <n>          port of the --serve server (if it does not print a URL)
  -p, --path <path>       another path on the same site (repeatable)
      --viewport <list>   desktop,mobile (default) | desktop | mobile | tablet | laptop | 1440x900
      --do <action>       run an action before inspecting (repeatable, see below)
      --advance <time>    fast-forward timers and animations by fake time (games!)
      --wait <time>       extra wait after load (default 500ms)
      --baseline          save screenshots as the baseline for later visual diffs
      --no-compare        don't compare with the saved baseline
      --diff-fail <pct>   fail when more than <pct>% of the screen changed
      --full              full-page screenshots instead of the first screen
      --out <dir>         output folder (default .eyecheck)
      --fail-on <level>   error (default) | warning | never
      --ignore <regex>    ignore problems whose text matches (repeatable)
      --skip <ids>        skip checks, comma separated: a11y, console, network, meta,
                          overflow, img-alt, console-warning, ... (any check id)
      --browser <name>    chrome | msedge | chromium | /path/to/browser
      --timeout <time>    page load timeout (default 30s)
      --json              print the JSON report instead of text
  -v, --verbose           also show notes and every finding
      --headed            show the browser window
  -h, --help              show this help
      --version           show the version

${ACTION_HELP}

Exit codes: 0 = passed, 1 = problems found, 2 = could not run.
Output files go to .eyecheck/ (git-ignored automatically).`;

/**
 * @param {string[]} argv
 * @returns {Promise<number>} exit code
 */
export async function main(argv) {
  let values;
  let positionals;
  try {
    ({ values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        serve: { type: 'string', short: 's' },
        port: { type: 'string' },
        path: { type: 'string', short: 'p', multiple: true },
        viewport: { type: 'string', multiple: true },
        do: { type: 'string', multiple: true },
        advance: { type: 'string' },
        wait: { type: 'string' },
        baseline: { type: 'boolean' },
        'no-compare': { type: 'boolean' },
        'diff-fail': { type: 'string' },
        full: { type: 'boolean' },
        out: { type: 'string' },
        'fail-on': { type: 'string' },
        ignore: { type: 'string', multiple: true },
        skip: { type: 'string', multiple: true },
        browser: { type: 'string' },
        timeout: { type: 'string' },
        json: { type: 'boolean' },
        verbose: { type: 'boolean', short: 'v' },
        headed: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean' },
      },
    }));
  } catch (err) {
    process.stderr.write(`eyecheck: ${/** @type {Error} */ (err).message}\nRun "eyecheck --help" for usage.\n`);
    return 2;
  }

  if (values.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  if (values.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (positionals[0] === 'init' && positionals.length === 1 && !existsSync('init')) {
    const lines = await setupAgents(process.cwd());
    process.stdout.write(`${lines.map((l) => `  ${l}`).join('\n')}\nYour AI agents will now check UI changes with eyecheck.\n`);
    return 0;
  }

  try {
    const failOn = values['fail-on'] || 'error';
    if (!['error', 'warning', 'never'].includes(failOn)) throw new EyecheckError('--fail-on must be error, warning or never');
    const diffFail = values['diff-fail'] !== undefined ? Number(String(values['diff-fail']).replace('%', '')) : undefined;
    if (diffFail !== undefined && !Number.isFinite(diffFail)) throw new EyecheckError('--diff-fail takes a percentage, e.g. --diff-fail 1');
    const port = values.port ? Number(values.port) : undefined;
    if (values.port && !Number.isInteger(port)) throw new EyecheckError('--port takes a number');

    const ignore = (values.ignore || []).map((pattern) => {
      try {
        return new RegExp(pattern, 'i');
      } catch {
        throw new EyecheckError(`--ignore "${pattern}" is not a valid regular expression`);
      }
    });

    const report = await run({
      targets: positionals,
      serve: values.serve,
      port,
      paths: values.path,
      viewports: values.viewport,
      actions: (values.do || []).flatMap(splitActions).map(parseAction),
      advanceMs: values.advance ? parseDuration(values.advance) : 0,
      waitMs: values.wait !== undefined ? parseDuration(values.wait) : undefined,
      baseline: values.baseline,
      compare: !values['no-compare'],
      diffFail,
      full: values.full,
      outDir: values.out,
      ignore,
      skip: (values.skip || []).flatMap((s) => s.split(',')).map((s) => s.trim()).filter(Boolean),
      browser: values.browser,
      headed: values.headed,
      timeoutMs: values.timeout ? parseDuration(values.timeout) : undefined,
    });

    if (values.json) {
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    } else {
      const color = !!process.stdout.isTTY && !process.env['NO_COLOR'];
      process.stdout.write(`${formatText(report, { color, verbose: values.verbose })}\n`);
    }

    if (process.env['GITHUB_ACTIONS'] === 'true') {
      const annotations = formatAnnotations(report);
      if (annotations) process.stdout.write(`${annotations}\n`);
      if (process.env['GITHUB_STEP_SUMMARY']) await appendFile(process.env['GITHUB_STEP_SUMMARY'], `${formatMarkdown(report)}\n`).catch(() => {});
    }

    if (failOn === 'never') return 0;
    if (report.summary.errors > 0) return 1;
    if (failOn === 'warning' && report.summary.warnings > 0) return 1;
    return 0;
  } catch (err) {
    if (err instanceof EyecheckError) {
      process.stderr.write(`eyecheck: ${err.message}\n`);
    } else {
      process.stderr.write(`eyecheck crashed — please report this at the project's issue tracker.\n${/** @type {Error} */ (err)?.stack || err}\n`);
    }
    return 2;
  }
}
