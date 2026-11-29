import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir, homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'validation');
const errors = [], runtimeErrors = [], expectedNetworkErrors = [], expectedRuntimeErrors = [], pending = new Map();
const screenshotManifest = new Map();
let server, browser, socket, profile, send, browserError;
let exited = false, closingBrowser = false, stderr = '', sequence = 0;
const startedAt = new Date().toISOString();
let report = { schemaVersion: 2, gameplay: 'five-round-survival', mode: 'development-cdp', startedAt, suites: [], checks: [], expectedRuntimeErrors };
const fail = error => { errors.push(error?.stack || String(error)); process.exitCode = 1; };
const isExpectedNetworkFailure = url => typeof url === 'string' && /\/__survival_fixture__\/(?:unavailable\.png|slow-map)(?:\?|$)/.test(url);
const isExpectedLoaderError = entry => entry?.type === 'console.error' && /Failed to process file:.*"image".*"map-(?:forest|volcano|polar)"/.test(entry.message ?? '');

async function waitFor(probe, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await probe();
    if (result) return result;
    await delay(Math.min(50, Math.max(0, deadline - Date.now())));
  }
  throw new Error(`Timed out waiting for ${label}`);
}
async function findBrowser() {
  const windows = ['C:/Program Files (x86)', process.env.PROGRAMFILES, process.env.LOCALAPPDATA]
    .filter(Boolean).flatMap(base => [join(base, 'Microsoft/Edge/Application/msedge.exe'), join(base, 'Google/Chrome/Application/chrome.exe')]);
  const mac = ['/Applications', join(homedir(), 'Applications')].flatMap(base => [
    join(base, 'Google Chrome.app/Contents/MacOS/Google Chrome'), join(base, 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge')
  ]);
  const names = process.platform === 'win32' ? ['msedge.exe', 'chrome.exe'] : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable'];
  const candidates = process.env.BROWSER_PATH ? [process.env.BROWSER_PATH] : [
    ...(process.platform === 'win32' ? windows : process.platform === 'darwin' ? mac : ['/opt/google/chrome/chrome', '/snap/bin/chromium']),
    ...(process.env.PATH || '').split(delimiter).filter(Boolean).flatMap(base => names.map(name => join(base, name)))
  ];
  for (const path of candidates) {
    try { await access(path); return path; }
    catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
  }
  throw new Error('Chrome/Edge not found; set BROWSER_PATH to its executable.');
}
function assertBrowser() {
  if (browserError || exited) throw browserError || new Error(`Browser exited unexpectedly: ${stderr}`);
}
function rejectPending(error) {
  for (const request of pending.values()) { clearTimeout(request.timer); request.reject(error); }
  pending.clear();
}
async function connect(url) {
  socket = new WebSocket(url);
  let socketError;
  socket.addEventListener('error', () => {
    socketError = new Error('CDP WebSocket error'); rejectPending(socketError);
    if (!closingBrowser) fail(socketError);
  });
  socket.addEventListener('close', () => {
    const error = new Error('CDP WebSocket closed');
    // Browser.close may close the transport before acknowledging. Only that request is expected.
    for (const [id, request] of pending) {
      if (closingBrowser && request.method === 'Browser.close') {
        clearTimeout(request.timer); request.resolve({ transportClosed: true }); pending.delete(id);
      }
    }
    rejectPending(error);
    if (!closingBrowser) fail(error);
  });
  socket.addEventListener('message', event => {
    try {
      const message = JSON.parse(event.data);
      if (message.id) {
        const request = pending.get(message.id);
        if (!request) return;
        clearTimeout(request.timer); pending.delete(message.id);
        if (message.error) request.reject(new Error(JSON.stringify(message.error)));
        else request.resolve(message.result);
      } else if (message.method === 'Runtime.exceptionThrown') {
        runtimeErrors.push({ type: 'uncaught', details: message.params.exceptionDetails });
      } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        // No blanket console.error filtering, even during intentional loader failures.
        const entry = { type: 'console.error', message: message.params.args.map(arg => arg.description ?? JSON.stringify(arg.value) ?? arg.type).join(' ') };
        (isExpectedLoaderError(entry) ? expectedRuntimeErrors : runtimeErrors).push(entry);
      } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
        const entry = message.params.entry;
        if (entry.source === 'network' && isExpectedNetworkFailure(entry.url)) expectedNetworkErrors.push(entry);
        else runtimeErrors.push({ type: 'browser-log', ...entry });
      }
    } catch (error) { fail(error); rejectPending(error); }
  });
  await waitFor(() => {
    assertBrowser();
    if (socketError || socket.readyState > WebSocket.OPEN) throw socketError || new Error('CDP connection closed');
    return socket.readyState === WebSocket.OPEN;
  }, 'CDP connection', 10000);
  return (method, params = {}, timeout = 20000) => new Promise((resolve, reject) => {
    if (socket.readyState !== WebSocket.OPEN) return reject(new Error('CDP is not connected'));
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, timeout);
    pending.set(id, { method, resolve, reject, timer });
    try { socket.send(JSON.stringify({ id, method, params })); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
}
async function evaluate(expression, timeout = 20000) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeout);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  if (!result.result || !('value' in result.result)) throw new Error('CDP evaluation returned no serializable value');
  return result.result.value;
}
// Windows can briefly deny a write (indexer/AV handle) with an unclassified UNKNOWN error.
async function writeArtifact(file, data) {
  for (let attempt = 1; ; attempt++) {
    try { await writeFile(file, data); return; }
    catch (error) {
      if (!['UNKNOWN', 'EBUSY', 'EPERM', 'EACCES'].includes(error.code) || attempt >= 6) throw error;
      await delay(250 * attempt);
    }
  }
}
async function saveScreenshots(screenshots = {}, suite = 'partial') {
  for (const [name, image] of Object.entries(screenshots)) {
    if (!/^[a-z0-9][a-z0-9-]{0,119}$/.test(name) || typeof image !== 'string' || !image.startsWith('data:image/png;base64,')) {
      throw new Error(`Invalid screenshot name/data: ${name}`);
    }
    const data = Buffer.from(image.slice('data:image/png;base64,'.length), 'base64');
    if (data.length < 24 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error(`Invalid PNG: ${name}`);
    const sha256 = createHash('sha256').update(data).digest('hex');
    const previous = screenshotManifest.get(name);
    if (previous) {
      if (previous.sha256 !== sha256) throw new Error(`Conflicting screenshot name: ${name}`);
      continue;
    }
    const file = join(output, `${name}.png`);
    await writeArtifact(file, data);
    screenshotManifest.set(name, { name, suite, file, width: data.readUInt32BE(16), height: data.readUInt32BE(20), bytes: data.length, sha256 });
  }
}
async function runSuite(module, entry, timeout) {
  const start = Date.now();
  const result = await evaluate(`import(${JSON.stringify(`/scripts/${module}`)}).then(module => module[${JSON.stringify(entry)}]())`, timeout);
  if (!result || !Array.isArray(result.checks) || !result.checks.length || !result.screenshots || !Object.keys(result.screenshots).length) {
    throw new Error(`${entry} returned an empty/invalid report`);
  }
  const { screenshots, checks, ...data } = result;
  await saveScreenshots(screenshots, result.suite);
  report.suites.push({ ...data, checkCount: checks.length, wallTimeMs: Date.now() - start, screenshotNames: Object.keys(screenshots) });
  report.checks.push(...checks);
  if (checks.some(check => check.pass !== true)) throw new Error(`${entry} returned failing checks`);
  if (runtimeErrors.length) throw new Error(`${entry}: unexpected browser errors (${runtimeErrors.length})`);
}

try {
  await access(root); await mkdir(output, { recursive: true });
  const executable = await findBrowser();
  report.browser = executable;
  profile = await mkdtemp(join(tmpdir(), 'survival-cdp-'));
  server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: true, open: false, hmr: false } });
  server.middlewares.use((request, response, next) => {
    const url = new URL(request.url, 'http://127.0.0.1');
    if (url.pathname === '/__survival_fixture__/unavailable.png') {
      response.writeHead(503, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      response.end('Intentional survival loader test failure'); return;
    }
    if (url.pathname !== '/__survival_fixture__/slow-map') { next(); return; }
    const file = url.searchParams.get('file');
    if (!/^maps\/(forest|volcano|polar)-v1\.png$/.test(file ?? '')) {
      response.writeHead(400); response.end('Invalid test map'); return;
    }
    void (async () => {
      await delay(200);
      if (response.destroyed) return;
      const bytes = await readFile(join(root, 'public/assets/images', file));
      if (response.destroyed) return;
      response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }); response.end(bytes);
    })().catch(error => { fail(error); if (!response.destroyed) { response.writeHead(500); response.end('Fixture failed'); } });
  });
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  browser = spawn(executable, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profile}`, '--window-size=1280,800', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  browser.once('error', error => { browserError = error; exited = true; });
  browser.once('exit', () => { exited = true; });
  browser.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8000); });
  const port = await waitFor(async () => {
    assertBrowser();
    let text;
    try { text = await readFile(join(profile, 'DevToolsActivePort'), 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
    return Number(text.split(/\r?\n/)[0]) || false;
  }, 'DevToolsActivePort');
  const page = await waitFor(async () => {
    assertBrowser();
    let response;
    try { response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) }); }
    catch (error) { if (error instanceof TypeError || error.name === 'TimeoutError') return false; throw error; }
    if (!response.ok) throw new Error(`CDP discovery HTTP ${response.status}`);
    return (await response.json()).find(target => target.type === 'page' && target.webSocketDebuggerUrl);
  }, 'browser page');
  send = await connect(page.webSocketDebuggerUrl);
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const navigation = await send('Page.navigate', { url });
  if (navigation.errorText) throw new Error(navigation.errorText);
  await waitFor(() => evaluate('Boolean(window.game?.scene?.isActive("MainMenu"))'), 'Phaser MainMenu', 60000);
  // Optional argv selects suites (combat/visual/viewport) so a single failing area can be re-run without the full soak.
  const selected = new Set(process.argv.slice(2).filter(arg => ['combat', 'visual', 'viewport'].includes(arg)));
  if (selected.size === 0 || selected.has('combat')) await runSuite('combat-browser.mjs', 'runCombatChecks', 600000);
  if (selected.size === 0 || selected.has('visual')) await runSuite('visual-browser.mjs', 'runVisualChecks', 180000);
  if (selected.size === 0 || selected.has('viewport')) {
    await send('Emulation.setDeviceMetricsOverride', { width: 960, height: 540, deviceScaleFactor: 1, mobile: false });
    await runSuite('visual-browser.mjs', 'runViewportChecks', 60000);
  }
  report.completed = true;
} catch (error) {
  fail(error);
  if (send && socket?.readyState === WebSocket.OPEN) {
    try {
      const partial = await evaluate('({ checks: [...(window.__combatChecks || []), ...(window.__visualChecks || []), ...(window.__viewportChecks || [])], screenshots: { ...(window.__combatScreenshots || {}), ...(window.__visualScreenshots || {}), ...(window.__viewportScreenshots || {}) } })');
      report.checks = partial.checks;
      await saveScreenshots(partial.screenshots);
    } catch (recoveryError) { fail(recoveryError); }
  }
} finally {
  if (send && socket?.readyState === WebSocket.OPEN) {
    try {
      const screenshot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      await saveScreenshots({ 'combat-final-viewport': `data:image/png;base64,${screenshot.data}` }, 'diagnostic');
    } catch (error) { fail(error); }
    closingBrowser = true;
    try { await send('Browser.close', {}, 3000); } catch (error) { fail(error); }
  }
  if (browser && !exited) {
    try { await waitFor(() => exited, 'browser shutdown', 3000); }
    catch (error) {
      fail(error); browser.kill('SIGKILL');
      try { await waitFor(() => exited, 'browser termination', 5000); } catch (terminationError) { fail(terminationError); }
    }
  }
  closingBrowser = true; socket?.close(); rejectPending(new Error('Survival runner closed'));
  if (server) { try { await server.close(); } catch (error) { fail(error); } }
  if (profile) { try { await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); } catch (error) { fail(error); } }
  report = { ...report, completed: report.completed === true, finishedAt: new Date().toISOString(),
    pass: report.completed === true && report.checks.length > 0 && report.checks.every(check => check.pass === true) && errors.length === 0 && runtimeErrors.length === 0,
    screenshots: [...screenshotManifest.values()], errors, runtimeErrors, expectedNetworkErrors };
  if (!report.pass) process.exitCode = 1;
  try { await writeArtifact(join(output, 'combat-checks.json'), `${JSON.stringify(report, null, 2)}\n`); }
  catch (error) { fail(error); report.pass = false; }
  console.log(JSON.stringify(report, null, 2));
}
