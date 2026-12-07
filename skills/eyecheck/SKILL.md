---
name: eyecheck
description: Check a web page in a real browser after changing front-end code (HTML, CSS, JS, React, Vue, Svelte, a browser game). Finds JS errors, failed requests, broken images, mobile overflow, blank screens and visual changes vs a baseline. Use it before telling the user a UI change works.
---

# eyecheck

Run it after every change that affects what a browser shows. Fix every ERROR before you say the work is done.

## Commands

- Dev server already running: `npx eyecheck http://localhost:5173` (`:5173` works too)
- No server running: `npx eyecheck --serve "npm run dev"` — starts it, waits for the URL, checks, stops it
- Static file or folder: `npx eyecheck index.html` or `npx eyecheck dist`
- Several pages: `npx eyecheck :3000 /about /pricing`

## Visual changes

1. Before editing: `npx eyecheck <target> --baseline`
2. After editing: `npx eyecheck <target>` — the "visual diff vs baseline" lines say how much of the screen changed and where, and name a diff PNG. Open it.

If more changed than you meant to change (for example the whole page shifted), fix that too.

## Interactions and games

- `--do "click #start" --do "press Space"` runs steps before the check. Also: `type <selector> <text>`, `hold <key> <time>`, `wait <time>`, `scroll bottom`, `hover <selector>`, `screenshot <name>`.
- `--advance 30s` fast-forwards timers and animations, so bugs that only appear after a while show up now.

## Reading the result

- Exit code 0 = no errors, 1 = problems found, 2 = eyecheck could not run (read stderr).
- Each problem line: severity, check id, message. The indented line under it gives the source location, the element, or the cause.
- Look at the screenshots it lists when layout or visuals matter.
- Full details are in `.eyecheck/report.json`. Notes are hidden unless you pass `-v`.
- Silence known noise with `--ignore "<regex>"` or `--skip <check-id>`. Do not use them to hide real errors.
