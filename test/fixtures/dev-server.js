// A fake dev server for tests: prints its URL like Vite does, serves this folder,
// and logs a compile error when /broken-build.html is requested.
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));

const server = http.createServer(async (req, res) => {
  const name = (req.url || '/').split('?')[0];
  if (name === '/broken-build.html') {
    console.error('[vite] Internal server error: Failed to resolve import "./missing.js" from "src/main.js"');
    res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><html lang="en"><title>Broken build</title><h1>still renders</h1></html>');
    return;
  }
  try {
    const file = path.join(dir, name === '/' ? 'clean.html' : name);
    const body = await readFile(file);
    const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.png') ? 'image/png' : 'application/octet-stream';
    res.writeHead(200, { 'content-type': type }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});

setTimeout(() => {
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    console.log('');
    console.log('  \u001b[32mVITE\u001b[39m v9.0.0  ready in 123 ms');
    console.log('');
    console.log(`  ➜  Local:   \u001b[36mhttp://localhost:\u001b[1m${port}\u001b[22m/\u001b[39m`);
    console.log('  ➜  Network: use --host to expose');
  });
}, 300);
