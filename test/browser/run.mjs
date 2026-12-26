// Runs the browser tests on a private server. They need `npx playwright install chromium`.
import { chromium } from 'playwright';
import { createServer } from 'vite';

const NAMES =
  process.argv.length > 2
    ? process.argv.slice(2)
    : [
        'birds',
        'users-guide',
        'tutorial',
        'existing-app',
        'app',
        'editor',
        'groups',
        'shapes',
        'shapes-example',
        'modules-page',
        'maps',
        'start',
        'tables-file',
        'javascript',
      ];
const TIMEOUT_MS = 10_000;
/** Pictures for the documentation are sharper. */
const deviceScaleFactor = process.env.PICTURES ? 2 : 1;

const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
await server.listen();
const [address] = server.resolvedUrls.local;
// Without a graphics card, SwiftShader draws WebGPU.
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader'] });

async function runTest(name) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, deviceScaleFactor });
  page.setDefaultTimeout(TIMEOUT_MS);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  try {
    const { path, run } = await import(`./${name}.mjs`);
    await page.goto(address + path);
    await run(page);
    if (errors.length) throw Error(`The page reported errors:\n${errors.join('\n')}`);
    console.log(`✔ ${name}`);
  } catch (error) {
    console.log(`✖ ${name}\n${error.stack}\n${errors.join('\n')}`);
    process.exitCode = 1;
  }
}

await Promise.all(NAMES.map(runTest));
await browser.close();
await server.close();
