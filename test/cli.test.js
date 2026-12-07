import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = path.join(root, 'bin', 'eyecheck.js');
const fixtures = path.join(root, 'test', 'fixtures');
const tmp = await mkdtemp(path.join(os.tmpdir(), 'eyecheck-cli-'));

/** @param {string[]} args @returns {Promise<{ code: number | null, stdout: string, stderr: string }>} */
function cli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [bin, ...args], { cwd: root, env: { ...process.env, NO_COLOR: '1', GITHUB_ACTIONS: '' } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}

/** @param {number} port */
function portIsFree(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', () => resolve(true));
  });
}

describe('command line', { concurrency: 1 }, () => {
  test('--help and --version', async () => {
    const help = await cli(['--help']);
    assert.equal(help.code, 0);
    assert.match(help.stdout, /Usage/);
    assert.match(help.stdout, /--serve/);
    const version = await cli(['--version']);
    assert.match(version.stdout.trim(), /^\d+\.\d+\.\d+$/);
  });

  test('exit code 0 for a clean page, 1 for problems, 2 for bad input', async () => {
    const clean = await cli([path.join(fixtures, 'clean.html'), '--viewport', 'desktop', '--out', path.join(tmp, 'a')]);
    assert.equal(clean.code, 0, clean.stdout + clean.stderr);
    assert.match(clean.stdout, /PASS {2}0 errors, 0 warnings/);

    const broken = await cli([path.join(fixtures, 'js-error.html'), '--viewport', 'desktop', '--out', path.join(tmp, 'b')]);
    assert.equal(broken.code, 1);
    assert.match(broken.stdout, /ERROR {2}js-error/);

    const bad = await cli(['does-not-exist.html']);
    assert.equal(bad.code, 2);
    assert.match(bad.stderr, /Can't find "does-not-exist\.html"/);

    const badFlag = await cli(['--nope']);
    assert.equal(badFlag.code, 2);
  });

  test('--fail-on warning and never', async () => {
    const overflow = path.join(fixtures, 'overflow.html');
    assert.equal((await cli([overflow, '--out', path.join(tmp, 'c')])).code, 0);
    assert.equal((await cli([overflow, '--fail-on', 'warning', '--out', path.join(tmp, 'd')])).code, 1);
    assert.equal((await cli([path.join(fixtures, 'js-error.html'), '--fail-on', 'never', '--out', path.join(tmp, 'e')])).code, 0);
  });

  test('--json prints a machine-readable report', async () => {
    const res = await cli([path.join(fixtures, 'console.html'), '--viewport', 'desktop', '--json', '--out', path.join(tmp, 'f')]);
    const report = JSON.parse(res.stdout);
    assert.equal(report.tool, 'eyecheck');
    assert.equal(report.summary.errors, 1);
    assert.equal(report.pages[0].findings[0].id, 'console-error');
  });

  test('--serve starts a dev server, checks paths on it, and stops it', async () => {
    const res = await cli(['--serve', 'node test/fixtures/dev-server.js', '/', '/broken-build.html', '--viewport', 'desktop', '--out', path.join(tmp, 'g')]);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    const url = /http:\/\/localhost:(\d+)\//.exec(res.stdout);
    assert.ok(url, res.stdout);
    assert.match(res.stdout, /server-log\s+\[vite\] Internal server error: Failed to resolve import/);
    assert.equal(await portIsFree(Number(url[1])), true, 'dev server should be stopped');
  });

  test('init teaches agents once and is safe to repeat', async () => {
    const project = await mkdtemp(path.join(tmp, 'proj-'));
    await writeFile(path.join(project, 'CLAUDE.md'), '# My project\n');
    const run = () =>
      new Promise((resolve) => {
        const child = spawn(process.execPath, [bin, 'init'], { cwd: project });
        let out = '';
        child.stdout.on('data', (d) => (out += d));
        child.on('close', (code) => resolve({ code, out }));
      });
    const first = /** @type {any} */ (await run());
    assert.equal(first.code, 0);
    assert.match(first.out, /CLAUDE\.md: added eyecheck instructions/);
    const second = /** @type {any} */ (await run());
    assert.match(second.out, /CLAUDE\.md: already set up/);
    const claude = await readFile(path.join(project, 'CLAUDE.md'), 'utf8');
    assert.equal(claude.split('eyecheck:start').length, 2, 'snippet added exactly once');
    assert.match(await readFile(path.join(project, '.claude', 'skills', 'eyecheck', 'SKILL.md'), 'utf8'), /^---\nname: eyecheck/);
  });

  test('a URL with nothing behind it explains what to do', async () => {
    const port = await new Promise((resolve) => {
      const server = net.createServer().listen(0, '127.0.0.1', () => {
        const p = /** @type {net.AddressInfo} */ (server.address()).port;
        server.close(() => resolve(p));
      });
    });
    const res = await cli([`:${port}`, '--viewport', 'desktop', '--out', path.join(tmp, 'h')]);
    assert.equal(res.code, 1, res.stdout + res.stderr);
    assert.match(res.stdout, new RegExp(`Nothing is answering at http://localhost:${port}`));
    assert.match(res.stdout, /--serve "npm run dev"/);
  });
});
