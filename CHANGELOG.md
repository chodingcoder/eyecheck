# Changelog

## 0.1.0 — first release

- One-command page check in a real browser, desktop and mobile in parallel.
- Checks: JS errors and unhandled rejections (with source location), console errors and warnings, failed and 4xx/5xx requests, broken images, blank pages, solid-color screens (dead canvases), horizontal overflow with the element that causes it, missing viewport meta and title, accessibility basics.
- Short text report for AI agents, `--json`, exit codes, GitHub Actions annotations and job summary.
- Visual diff against a saved baseline (`--baseline`, `--diff-fail`), with a highlighted diff image. No image libraries: the browser does the pixel work.
- `--serve "<cmd>"` starts a dev server, detects its URL, reports compile errors it prints, and stops it.
- `--do` actions (click, type, press, hold, wait, scroll, hover, goto, screenshot) and `--advance` to fast-forward timers and animations.
- Uses the installed Chrome, Edge, Brave or Chromium — no browser download.
- `eyecheck init` adds instructions to CLAUDE.md / AGENTS.md and installs a Claude Code skill.
