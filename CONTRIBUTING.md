# Contributing to eyecheck

Thanks for helping! eyecheck has one job: tell you, in a few lines, what is broken on a web page. Changes that keep the output short and every finding actionable are the most welcome.

## Setup

```bash
git clone <your fork>
cd eyecheck
npm install
npm run check      # type-check + all tests (needs Chrome, Edge or Chromium installed)
```

Try your change on the example: `node bin/eyecheck.js examples/broken-shop`.

## Project layout

| Path | What it does |
|---|---|
| `src/cli.js` | Argument parsing, exit codes, output selection |
| `src/run.js` | Resolves targets, opens each viewport, collects findings, writes the report |
| `src/inpage.js` | Code that runs **inside the page**: layout/overflow/a11y inspection and screenshot pixel analysis |
| `src/actions.js` | `--do` actions and fake-time fast-forwarding |
| `src/report.js` | Text, Markdown and GitHub annotation output |
| `src/dev-server.js` / `src/static-server.js` | `--serve` process handling and the built-in static file server |
| `test/fixtures/` | Small pages that are broken on purpose, one per check |

## Adding a check

1. Add a fixture page in `test/fixtures/` that shows the problem, and a test in `test/checks.test.js`.
2. Detect it in `src/inpage.js` (for things you can see in the DOM) or with a page event in `src/run.js`.
3. Give it a short, stable kebab-case id, and a message that says **what** is wrong and **where**.
4. Pick the level carefully: `error` only when the page is clearly broken. False alarms train people (and agents) to ignore the tool.
5. Add it to the table in `README.md` and to `CHANGELOG.md`.

## Pull requests

- Keep them focused. Fix one thing per PR.
- `npm run check` must pass.
- When you change the output format, show before/after in the PR description.
