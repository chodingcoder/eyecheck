<h1 align="center">👁 eyecheck</h1>

<p align="center">
  <b>Give your AI coding agent eyes.</b><br>
  One command opens your page in a real browser and tells you, in a few lines, what is broken.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/eyecheck"><img src="https://img.shields.io/npm/v/eyecheck?color=7c3aed" alt="npm"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A522-339933" alt="node >= 22">
  <img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT">
  <img src="https://img.shields.io/badge/setup-zero-success" alt="zero setup">
</p>

<p align="center"><a href="README.ko.md">한국어</a></p>

![eyecheck finds a failed API call, the JS error it causes, a missing image and a banner that overflows on phones](docs/demo.png)

```bash
npx eyecheck localhost:5173
```

> Not on npm yet: `npx github:chodingcoder/eyecheck localhost:5173` runs the same command straight from this repository.

## Why

AI coding agents (Claude Code, Codex, Cursor, Copilot, Aider…) edit front-end code **blind**. They change a component, the build passes, and they say *"Done!"* — while the page throws an error, an image 404s, and the layout spills off the side of every phone.

Checking properly means: start the dev server, open a browser, read the console, watch the network tab, take a screenshot, resize to mobile, take another one. That is 5–10 tool calls and thousands of tokens, every single time — so agents usually skip it.

**eyecheck does all of it in one command** and prints a report short enough to fit in an agent's context (or a human's attention span).

- 🧠 **Made for agents** — about 15 lines of output, stable check ids, exit codes, `--json`.
- ⚡ **Zero setup** — uses the Chrome or Edge you already have. No 150 MB browser download, no config, no test files to write.
- 📱 **Desktop and mobile in parallel**, every time.
- 🖼 **Visual diff** — save a baseline, make a change, see exactly what moved (including what you didn't mean to move).
- 🎮 **Fast-forward time** — play 30 seconds of a game or animation in a fraction of a second and catch the crash at second 25.
- 🔌 **Starts your dev server for you** (`--serve "npm run dev"`) and stops it afterwards.
- 🔒 **Local** — nothing leaves your machine. No account, no telemetry.

> eyecheck was designed by asking an AI coding agent one question: *"What tool do you wish you had?"*

## Install

**Requirements:** Node.js 22+ and any Chromium-based browser (Chrome, Edge, Brave or Chromium). No browser? `npx playwright install chromium`.

For a global install, use the [npm package](https://www.npmjs.com/package/eyecheck):

```bash
npm install -g eyecheck
```

## Quick start

```bash
npx eyecheck http://localhost:5173      # a running dev server (":5173" works too)
npx eyecheck index.html                 # a local file — served over http, so ES modules work
npx eyecheck --serve "npm run dev"      # start the server, wait for its URL, check, stop it
npx eyecheck :3000 /about /pricing      # several pages of one site
```

Then teach your agents to use it — one command adds instructions to `CLAUDE.md` / `AGENTS.md` and installs a Claude Code skill:

```bash
npx eyecheck init
```

## What the output looks like

```text
$ npx eyecheck localhost:5173
eyecheck 0.1.0 · 1 page · desktop 1280x800, mobile 390x844 · 2.3s

FAIL  3 errors, 1 warning

http://localhost:5173
  ERROR  http-error       GET /api/reviews → 404 (fetch)
  ERROR  js-error         Cannot read properties of null (reading 'reviews')
                          at /(index):44:53
  ERROR  broken-image     Image did not load: /img/snake-plant.jpg (404)
                          element: main#products > article.card > img
  WARN   overflow         [mobile] Page is 720px wide on a 390px screen (sideways scrolling)
                          caused by: div.promo (720px wide, ends at 720px)
  "Tiny Plant Shop" · load 37ms · 5 requests · 5 KB · LCP 504ms · CLS 0
  screenshots: .eyecheck/index-desktop.png  .eyecheck/index-mobile.png

full report: .eyecheck/report.json
```

Every problem names **where** it comes from: the source line, the element, or the request. Agents that can read images can open the screenshots. In a clone of this repo, try it on the page that is broken on purpose: `npx eyecheck examples/broken-shop`.

## What it checks

| Check id | Level | What it means |
|---|---|---|
| `js-error` | error | Uncaught exception or unhandled promise rejection, with the source location |
| `console-error` / `console-warning` | error / warning | `console.error` / `console.warn` calls |
| `http-error` | error ¹ | A request came back 4xx/5xx |
| `request-failed` | error ¹ | A request never got an answer (connection refused, DNS, CORS, blocked) |
| `broken-image` | error | An `<img>` failed to load — names the element |
| `blank-page` | error | Nothing visible: no text, images, canvas or styled boxes |
| `solid-screen` | warning | The screenshot is one solid color — e.g. a WebGL canvas that renders nothing |
| `overflow` | warning | The page is wider than the screen; names the element that sticks out |
| `load-failed` / `slow-load` / `crash` | error / warning / error | The page could not open, never finished loading, or crashed |
| `action-failed` | error | A `--do` step failed, and why (missing, hidden, disabled, covered) |
| `server-log` | warning | Your `--serve` dev server printed an error (e.g. a compile error) |
| `visual-diff` | error | More of the screen changed than `--diff-fail` allows |
| `no-viewport-meta` | warning | No `<meta name="viewport">` (mobile only) |
| `no-title` | warning | The page has no `<title>` |
| `img-alt` / `control-name` / `input-label` | warning | Accessibility basics: images without alt, nameless buttons/links, unlabeled fields |
| `no-lang` / `missing-favicon` / `dialog` | note | Shown with `-v` |

¹ Requests to other sites (analytics, CDNs) are warnings, not errors.

Skip checks by id or group: `--skip a11y`, `--skip console-warning,overflow`. Groups: `a11y`, `console`, `network`, `meta`.

## Visual diff: see what actually moved

```bash
npx eyecheck :5173 --baseline     # 1. before editing: remember how it looks
# ... edit ...
npx eyecheck :5173                # 2. after: what changed, where, and a diff image
```

```text
  visual diff vs baseline:
    desktop: 6.6% changed around x=45 y=94 (955x363) → .eyecheck/diff/index-desktop.png
    mobile: no visual change
```

![Baseline, the page after an edit, and the diff: the buttons changed color as intended, but the banner margin also changed and pushed every card down](docs/diff.png)

The agent only meant to recolor the buttons. The diff shows a margin change also pushed every card down. Add `--diff-fail 1` to make changes above 1% an error, which is useful in CI.

## Games and animations: fast-forward time

Bugs that appear after 30 seconds of play never show up in a quick check. `--advance` replaces the page's clock (`setTimeout`, `setInterval`, `requestAnimationFrame`, `Date`, `performance.now`) and runs it forward:

```bash
npx eyecheck game.html --do "click #start" --advance 10s
```

```text
  ERROR  js-error         enemy spawn crashed at 5s (while fast-forwarding time)
                          at frame (/game.html:4:62)
  fast-forwarded 10s of page time in 87ms
```

## Click through a flow

`--do` runs steps before the page is inspected. Repeat the flag, or separate steps with `;`.

```bash
npx eyecheck :3000/login \
  --do 'type #email ada@example.com' --do 'type #password hunter2' \
  --do 'click text=Sign in' --do 'wait 1s' --do 'screenshot signed-in'
```

| Action | Example |
|---|---|
| `click` / `dblclick` / `hover` | `click #start`, `click text=Buy`, `click 120,340` |
| `type <selector> <text>` | `type "#search input" running shoes` |
| `press <key>` | `press Enter`, `press Control+A` |
| `hold <key> <time>` | `hold ArrowRight 2s` |
| `wait <time>` / `advance <time>` | `wait 500ms` (real time), `advance 30s` (fake time) |
| `scroll top\|bottom\|<px>` | `scroll bottom` |
| `goto <path>` | `goto /cart` |
| `screenshot <name>` | `screenshot after-login` |

## Use it with your AI agent

`npx eyecheck init` sets everything up. To do it by hand, paste this into `CLAUDE.md`, `AGENTS.md`, `.cursor/rules` or your agent's instructions:

```markdown
## Verify UI changes with eyecheck
After any change that affects what the browser shows, run `npx eyecheck <url | file.html>`
(or `npx eyecheck --serve "npm run dev"` when no server is running) and fix every ERROR before
reporting the task as done. Before a visual change, run it once with `--baseline`; afterwards it
reports what moved. Open the screenshots it lists when layout matters.
```

The Claude Code skill lives in [`skills/eyecheck/SKILL.md`](skills/eyecheck/SKILL.md). Copy it to `.claude/skills/eyecheck/` in your project or home folder.

## CI (GitHub Actions)

GitHub's runners already have Chrome, so there is nothing to install:

```yaml
- run: npm ci && npm run build
- run: npx eyecheck --serve "npx vite preview --port 4173" / /about --fail-on warning
```

On GitHub Actions, eyecheck also posts annotations and writes a summary table to the job page.

## Options

```text
  -s, --serve <cmd>       start a dev server, wait for its URL, check it, stop it
      --port <n>          port of the --serve server (if it does not print a URL)
  -p, --path <path>       another path on the same site (repeatable)
      --viewport <list>   desktop,mobile (default) | desktop | mobile | tablet | laptop | 1440x900
      --do <action>       run an action before inspecting (repeatable)
      --advance <time>    fast-forward timers and animations by fake time
      --wait <time>       extra wait after load (default 500ms)
      --baseline          save screenshots as the baseline for later visual diffs
      --no-compare        don't compare with the saved baseline
      --diff-fail <pct>   fail when more than <pct>% of the screen changed
      --full              full-page screenshots instead of the first screen
      --out <dir>         output folder (default .eyecheck)
      --fail-on <level>   error (default) | warning | never
      --ignore <regex>    ignore problems whose text matches (repeatable)
      --skip <ids>        skip checks or groups, comma separated
      --browser <name>    chrome | msedge | chromium | /path/to/browser
      --timeout <time>    page load timeout (default 30s)
      --json              print the JSON report instead of text
  -v, --verbose           also show notes and every finding
      --headed            show the browser window
  -h, --help              show this help
      --version           show the version
```

Exit codes: `0` passed · `1` problems found · `2` could not run. Output goes to `.eyecheck/`, which ignores itself in git.

### From code

```js
import { eyecheck } from 'eyecheck';

const report = await eyecheck({ targets: ['http://localhost:3000'], viewports: 'mobile' });
console.log(report.summary); // { errors: 0, warnings: 1, notes: 0 }
```

## How it compares

- **Playwright / Cypress tests** check what you wrote assertions for. eyecheck needs no test code and catches what nobody thought to test. Use both.
- **Lighthouse** audits performance and SEO in depth, takes longer, and returns a very large report. eyecheck is a quick "is it broken?" check after every edit.
- **Browser MCP servers** let an agent drive a browser step by step: many tool calls, many tokens. eyecheck is one call that returns a summary.

## FAQ

**Does it download a browser?** No. It drives your installed Chrome, Edge, Brave or Chromium through [playwright-core](https://www.npmjs.com/package/playwright-core). Set `EYECHECK_BROWSER` or `--browser` to pick one.

**Why are my HTML files served over http instead of `file://`?** ES modules, `fetch()` and workers do not work from `file://`. eyecheck serves the folder on `127.0.0.1` with a random port so the page behaves like it will in production.

**Firefox or Safari?** Not yet. Chromium only for now.

**It flagged something that is fine.** Use `--ignore "<regex>"` or `--skip <check-id>`, and please open an issue with the page — false alarms are bugs.

## Roadmap

- [ ] MCP server mode (`eyecheck mcp`)
- [ ] `--watch`: re-check on every file save
- [ ] `--crawl`: follow internal links
- [ ] Firefox and WebKit
- [ ] Config file for per-project defaults

Ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Clone this repository, then install dependencies and run the tests:

```bash
npm install
npm test
```

## License

[MIT](LICENSE)
