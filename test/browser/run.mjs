// Run the browser scripts against a private dev server. They need the local bunny
// scans, BPA.js and a Playwright Chromium (npx playwright install chromium).
import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const scripts = ['pair', 'bunny', 'files', 'birds'].map((name) => `test/browser/${name}.mjs`);

const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
await server.listen();
const url = server.resolvedUrls.local[0];

function run(script) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--conditions=faceta-source', script], {
      env: { ...process.env, VIEWER_URL: url },
    });
    const output = [];
    child.stdout.on('data', (chunk) => output.push(chunk));
    child.stderr.on('data', (chunk) => output.push(chunk));
    child.on('close', (code) => resolve({ script, code, output: Buffer.concat(output) }));
  });
}

try {
  for (const { script, code, output } of await Promise.all(scripts.map(run))) {
    console.log(`\n${code === 0 ? 'PASS' : 'FAIL'} ${script}\n${output}`);
    if (code !== 0) process.exitCode = 1;
  }
} finally {
  await server.close();
}
