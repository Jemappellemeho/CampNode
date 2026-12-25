const path = require('node:path');
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../../..');
const clientRequire = createRequire(path.join(root, 'client/package.json'));
const measureRequire = createRequire(path.join(root, 'scripts/measure/package.json'));

async function startBrowser(t) {
  const { chromium } = measureRequire('playwright');
  const { createServer } = await import(pathToFileURL(clientRequire.resolve('vite')).href);
  const vite = await createServer({
    root: path.join(root, 'client'), logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  t.after(() => vite.close());
  await vite.listen();
  const uiOrigin = 'http://127.0.0.1:' + vite.httpServer.address().port;
  const browser = await chromium.launch({ channel: process.env.WFP2_BROWSER_CHANNEL || undefined });
  t.after(() => browser.close());
  return { browser, uiOrigin };
}

async function isolatedContext(t, { browser, uiOrigin }, apiOrigin, token) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  t.after(() => context.close());
  // The client has a fixed localhost:3000 API. Forward only to this run's test server.
  // Authentication bootstrap is a synthetic session. All grading, result and progress requests are real.
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === uiOrigin) return route.continue();
    if (url.origin !== 'http://localhost:3000' || !url.pathname.startsWith('/api/')) return route.abort();
    const headers = { 'access-control-allow-origin': uiOrigin, 'access-control-allow-credentials': 'true' };
    if (url.pathname === '/api/auth/refresh') return route.fulfill({ json: { token }, headers });
    const response = await route.fetch({ url: apiOrigin + url.pathname + url.search, maxRedirects: 0 });
    return route.fulfill({ response, headers: { ...response.headers(), ...headers } });
  });
  return context;
}

module.exports = { startBrowser, isolatedContext };
