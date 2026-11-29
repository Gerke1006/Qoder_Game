import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer, preview } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const mode = process.argv[2] ?? 'forest';
// The difficulty argument only applies to the three map runs; acceptance stays on easy.
const difficulty = process.argv[3] ?? 'easy';
const production = mode === 'production';
if (!['forest', 'volcano', 'polar', 'production'].includes(mode)) throw new Error('Expected forest, volcano, polar or production');
if (!['easy', 'normal', 'hard'].includes(difficulty)) throw new Error('Expected easy, normal or hard difficulty');
const name = production ? 'production-survival' : `realtime-${mode}${difficulty === 'easy' ? '' : `-${difficulty}`}`;
const report = { mode, difficulty: production ? null : difficulty, startedAt: new Date().toISOString(), pass: false, errors: [], resources: [], screenshots: [] };
let server, child, profile, socket, send, closing = false, exited = false;
const pending = new Map();
let sequence = 0;
const wait = async (probe, label, timeout = 30000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { const result = await probe(); if (result) return result; await delay(50); }
  throw new Error(`Timed out: ${label}`);
};
const evaluate = async (expression, timeout = 20000) => {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeout);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result.value;
};
const saveImage = async (label, image) => {
  if (!/^[a-z0-9-]+$/.test(label)) throw new Error('Invalid screenshot label');
  const data = Buffer.from(image.replace(/^data:image\/png;base64,/, ''), 'base64');
  if (data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Invalid screenshot PNG');
  await writeFile(join(root, 'validation', `${label}.png`), data); report.screenshots.push(`${label}.png`);
};
try {
  await access(join(root, 'validation'));
  const candidates = [process.env.BROWSER_PATH, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].filter(Boolean);
  let executable;
  for (const candidate of candidates) { try { await access(candidate); executable = candidate; break; } catch {} }
  if (!executable) throw new Error('Set BROWSER_PATH to a Chrome/Edge executable');
  profile = await mkdtemp(join(tmpdir(), 'survival-play-'));
  server = production ? await preview({ root, logLevel: 'error', preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false } })
    : await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false } });
  if (!production) await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  child = spawn(executable, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    `--user-data-dir=${profile}`, '--window-size=1280,800', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  child.once('exit', () => { exited = true; });
  child.once('error', error => { report.errors.push(error.message); exited = true; });
  const port = await wait(async () => {
    if (exited) throw new Error('Browser exited during startup');
    try { return Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/)[0]); }
    catch (error) { if (error.code !== 'ENOENT') throw error; return null; }
  }, 'browser port');
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(p => p.type === 'page');
  socket = new WebSocket(page.webSocketDebuggerUrl);
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const request = pending.get(message.id); if (!request) return;
      pending.delete(message.id); clearTimeout(request.timer);
      if (message.error) request.reject(new Error(JSON.stringify(message.error))); else request.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') report.errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') report.errors.push(message.params.args.map(a => a.description ?? a.value).join(' '));
    else if (message.method === 'Network.responseReceived') {
      const response = message.params.response;
      report.resources.push({ url: response.url, status: response.status, mimeType: response.mimeType });
      if (response.status >= 400) report.errors.push(`HTTP ${response.status}: ${response.url}`);
    }
  });
  socket.addEventListener('close', () => {
    for (const request of pending.values()) { clearTimeout(request.timer); if (closing && request.method === 'Browser.close') request.resolve({}); else request.reject(new Error('CDP closed')); }
    pending.clear();
  });
  socket.addEventListener('error', () => { if (!closing) report.errors.push('CDP transport error'); });
  await wait(() => socket.readyState === WebSocket.OPEN, 'CDP connection');
  send = (method, params = {}, timeout = 20000) => new Promise((resolve, reject) => {
    const id = ++sequence, timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, timeout);
    pending.set(id, { resolve, reject, timer, method }); socket.send(JSON.stringify({ id, method, params }));
  });
  for (const method of ['Runtime.enable', 'Page.enable', 'Network.enable']) await send(method);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url });
  if (production) {
    await wait(() => evaluate('Boolean(document.querySelector("canvas"))'), 'production canvas');
    await wait(() => report.resources.some(r => r.url.endsWith('/titles/start-v1.png')), 'production title assets');
    await delay(2000);
    report.dom = await evaluate('({ title:document.title, exposedGame:!!window.game, size:[document.querySelector("canvas").width,document.querySelector("canvas").height] })');
    await saveImage(`${name}-menu`, (await send('Page.captureScreenshot', { format: 'png' })).data);
    const press = async key => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 27 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 27 }); };
    await press('Enter'); await delay(400);
    await saveImage(`${name}-difficulty`, (await send('Page.captureScreenshot', { format: 'png' })).data);
    await press('Enter');
    await wait(() => report.resources.some(r => /\/maps\/(forest|volcano|polar)-v1\.png$/.test(r.url)), 'production selected map request');
    await delay(3500);
    await saveImage(`${name}-battle`, (await send('Page.captureScreenshot', { format: 'png' })).data);
    await press('Escape'); await delay(250);
    await saveImage(`${name}-pause`, (await send('Page.captureScreenshot', { format: 'png' })).data);
    report.pass = !report.dom.exposedGame && report.dom.title.includes('林地守卫战') && report.dom.size[0] === 960 && report.errors.length === 0;
  } else {
    await wait(() => evaluate('Boolean(window.game?.scene.isActive("MainMenu"))'), 'development menu', 60000);
    const play = await evaluate(`import('/scripts/play-browser.mjs').then(m => m.runRealtimePlay(${JSON.stringify(mode)}, ${JSON.stringify(difficulty)}))`, 480000);
    const { screenshots, ...summary } = play; report.play = summary;
    for (const [label, image] of Object.entries(screenshots)) await saveImage(label, image);
    report.pass = play.result?.win === true && play.result.difficulty === difficulty && play.result.wave === 4 && play.result.elapsedMs >= 270000 && play.wallMs >= play.result.elapsedMs - 2000 && report.errors.length === 0;
  }
} catch (error) {
  report.errors.push(error.stack || String(error));
  if (!production && send && socket.readyState === WebSocket.OPEN) {
    try { const partial = await evaluate('window.__realtimePlay || null'); if (partial) { const { screenshots, ...summary } = partial; report.play = summary; for (const [label, image] of Object.entries(screenshots)) await saveImage(label, image); } }
    catch (recovery) { report.errors.push(recovery.message); }
  }
} finally {
  closing = true;
  if (send && socket.readyState === WebSocket.OPEN) { try { await send('Browser.close', {}, 3000); } catch (error) { report.errors.push(error.message); } }
  socket?.close();
  if (child && !exited) { try { await wait(() => exited, 'browser shutdown', 3000); } catch { child.kill(); } }
  if (server) { if (production) await new Promise(resolve => server.httpServer.close(resolve)); else await server.close(); }
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  report.finishedAt = new Date().toISOString(); report.pass &&= report.errors.length === 0;
  await writeFile(join(root, 'validation', `${name}.json`), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ mode, pass: report.pass, wallMs: report.play?.wallMs, result: report.play?.result, screenshots: report.screenshots.length, errors: report.errors }, null, 2));
  if (!report.pass) process.exitCode = 1;
}
