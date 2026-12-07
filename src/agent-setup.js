// @ts-check
import { existsSync } from 'node:fs';
import { appendFile, copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const START = '<!-- eyecheck:start -->';
const END = '<!-- eyecheck:end -->';

export const AGENT_SNIPPET = `${START}
## Verify UI changes with eyecheck

After any change that affects what the browser shows, run \`npx eyecheck <url | file.html>\` (or \`npx eyecheck --serve "npm run dev"\` when no server is running) and fix every ERROR before reporting the task as done. Before a visual change, run it once with \`--baseline\`; afterwards it reports what moved. Open the screenshots it lists when layout matters. \`npx eyecheck --help\` lists actions (\`--do "click #start"\`) and fast-forwarding for games (\`--advance 30s\`).
${END}
`;

/**
 * Teach the AI agents of a project to use eyecheck:
 *  - append a short section to CLAUDE.md / AGENTS.md (whichever exist; AGENTS.md is created if neither does)
 *  - install the Claude Code skill to .claude/skills/eyecheck/SKILL.md
 * Safe to run twice: files that already mention eyecheck are left alone.
 * @param {string} cwd
 * @returns {Promise<string[]>} what was done, one line per file
 */
export async function setupAgents(cwd) {
  const done = [];
  const candidates = ['CLAUDE.md', 'AGENTS.md', '.github/copilot-instructions.md'].filter((f) => existsSync(path.join(cwd, f)));
  const targets = candidates.length ? candidates : ['AGENTS.md'];
  for (const rel of targets) {
    const file = path.join(cwd, rel);
    const existing = existsSync(file) ? await readFile(file, 'utf8') : null;
    if (existing?.includes(START)) {
      done.push(`${rel}: already set up`);
      continue;
    }
    if (existing === null) {
      await writeFile(file, `# Notes for AI coding agents\n\n${AGENT_SNIPPET}`);
      done.push(`${rel}: created with eyecheck instructions`);
    } else {
      await appendFile(file, `${existing.endsWith('\n') ? '' : '\n'}\n${AGENT_SNIPPET}`);
      done.push(`${rel}: added eyecheck instructions`);
    }
  }

  const skillSource = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'eyecheck', 'SKILL.md');
  const skillTarget = path.join(cwd, '.claude', 'skills', 'eyecheck', 'SKILL.md');
  if (existsSync(skillTarget)) {
    done.push('.claude/skills/eyecheck/SKILL.md: already there');
  } else {
    await mkdir(path.dirname(skillTarget), { recursive: true });
    await copyFile(skillSource, skillTarget);
    done.push('.claude/skills/eyecheck/SKILL.md: installed (Claude Code skill)');
  }
  return done;
}
