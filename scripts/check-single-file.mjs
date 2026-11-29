import { readFile, writeFile, mkdir, rm, mkdtemp } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir, homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createFrameProbe, createSetupProbe } from './single-file-probe.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = join(root, process.argv[2] ?? 'Qoder_Game_single_file.html');
const output = join(root, 'validation');
const report = { schemaVersion: 1, suite: 'single-file', startedAt: new Date().toISOString(), checks: [], screenshots: [], frames: [], requests: [], errors: [], pass: false };
let browser, profile, socket, send, browserError, exited = false, closing = false, stderr = '';
const pending = new Map();
let sequence = 0;

const fail = error => { report.errors.push(error?.stack || String(error)); process.exitCode = 1; };
const wait = async (probe, label, timeout = 60000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await probe();
    if (result) return result;
    await delay(Math.min(80, Math.max(0, deadline - Date.now())));
  }
  throw new Error(`Timed out waiting for ${label}`);
};
async function findBrowser() {
  const windows = ['C:/Program Files (x86)', process.env.PROGRAMFILES, process.env.LOCALAPPDATA]
    .filter(Boolean).flatMap(base => [join(base, 'Microsoft/Edge/Application/msedge.exe'), join(base, 'Google/Chrome/Application/chrome.exe')]);
  const mac = ['/Applications', join(homedir(), 'Applications')].flatMap(base => [
    join(base, 'Google Chrome.app/Contents/MacOS/Google Chrome'), join(base, 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge')
  ]);
  const names = process.platform === 'win32' ? ['msedge.exe', 'chrome.exe']
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable'];
  const exists = async path => !!path && !(await readFile(path).then(() => false, () => true));
  for (const path of [
    ...(process.env.BROWSER_PATH ? [process.env.BROWSER_PATH] : []),
    ...(process.platform === 'win32' ? windows : process.platform === 'darwin' ? mac : ['/opt/google/chrome/chrome', '/snap/bin/chromium']),
    ...(process.env.PATH || '').split(delimiter).filter(Boolean).flatMap(base => names.map(name => join(base, name)))
  ]) if (await exists(path)) return path;
  throw new Error('Chrome/Edge not found; set BROWSER_PATH to its executable.');
}
const assertBrowser = () => {
  if (browserError || exited) throw browserError ?? new Error(`Browser exited unexpectedly: ${stderr}`);
};
async function connect(url) {
  socket = new WebSocket(url);
  let socketError;
  socket.addEventListener('error', () => { socketError = new Error('CDP WebSocket error'); if (!closing) fail(socketError); });
  socket.addEventListener('close', () => { if (!closing) fail(new Error('CDP WebSocket closed')); });
  socket.addEventListener('message', event => {
    try {
      const message = JSON.parse(event.data);
      if (message.id) {
        const request = pending.get(message.id);
        if (!request) return;
        clearTimeout(request.timer); pending.delete(message.id);
        if (message.error) request.reject(new Error(JSON.stringify(message.error))); else request.resolve(message.result);
      } else if (message.method === 'Runtime.exceptionThrown') {
        fail(new Error(`page exception: ${message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text}`));
      } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        fail(new Error(`console.error: ${message.params.args.map(arg => arg.description ?? JSON.stringify(arg.value) ?? arg.type).join(' ')}`));
      } else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') {
        fail(new Error(`browser log: ${message.params.entry.text}`));
      } else if (message.method === 'Network.requestWillBeSent') {
        report.requests.push({ url: message.params.request.url, type: message.params.type });
      } else if (message.method === 'Network.loadingFailed') {
        fail(new Error(`request failed: ${message.params.errorText}`));
      }
    } catch (error) { fail(error); }
  });
  await wait(() => {
    assertBrowser();
    if (socketError || socket.readyState > WebSocket.OPEN) throw socketError ?? new Error('CDP connection closed');
    return socket.readyState === WebSocket.OPEN;
  }, 'CDP connection', 15000);
  return (method, params = {}, timeout = 30000) => new Promise((resolve, reject) => {
    if (socket.readyState !== WebSocket.OPEN) return reject(new Error('CDP is not connected'));
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, timeout);
    pending.set(id, { resolve, reject, timer });
    try { socket.send(JSON.stringify({ id, method, params })); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
}
const evaluate = async (expression, timeout = 30000) => {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeout);
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  return result.result?.value;
};
const check = (name, pass, evidence) => {
  report.checks.push({ name, pass: pass === true, ...(evidence === undefined ? {} : { evidence }) });
  if (pass !== true) throw new Error(`Check failed: ${name}${evidence ? ` ${JSON.stringify(evidence)}` : ''}`);
};
const save = async (name, base64) => {
  const data = Buffer.from(base64, 'base64');
  if (data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error(`Invalid PNG: ${name}`);
  const file = join(output, `${name}.png`);
  await writeFile(file, data);
  report.screenshots.push({ name, file: file.replace(/\\/g, '/'), bytes: data.length });
};

try {
  await mkdir(output, { recursive: true });
  const html = await readFile(target, 'utf8');
  report.bytes = Buffer.byteLength(html, 'utf8');
  report.mebibytes = Number((report.bytes / 1048576).toFixed(2));
  check('artifact: the single file carries its own full payload', report.bytes > 1_000_000, { bytes: report.bytes });
  check('artifact: no external script or stylesheet references', !/<(?:script|link)\b[^>]*\b(?:src|href)="(?!data:)[^"]+"/i.test(html));
  const executable = await findBrowser();
  report.browser = executable;
  profile = await mkdtemp(join(tmpdir(), 'single-file-check-'));
  browser = spawn(executable, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    `--user-data-dir=${profile}`, '--window-size=1280,800', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  browser.once('error', error => { browserError = error; exited = true; });
  browser.once('exit', () => { exited = true; });
  browser.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  const port = await wait(async () => {
    assertBrowser();
    const text = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    return text ? Number(text.split(/\r?\n/)[0]) || false : false;
  }, 'DevToolsActivePort');
  const page = await wait(async () => {
    assertBrowser();
    const list = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) }).then(response => response.json()).catch(() => []);
    return list.find(target2 => target2.type === 'page' && target2.webSocketDebuggerUrl) ?? false;
  }, 'browser page');
  send = await connect(page.webSocketDebuggerUrl);
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  const navigation = await send('Page.navigate', { url: pathToFileURL(target).href });
  if (navigation.errorText) throw new Error(navigation.errorText);
  await wait(() => evaluate('Boolean(document.querySelector("canvas"))'), 'single-file Phaser canvas');
  // Chromium reports data: URI decodes as network requests, so only real fetches count as external.
  const documentBase = pathToFileURL(target).href;
  const documentRequests = report.requests.filter(request => !request.url.startsWith(documentBase) && !/^(data|blob|about):/.test(request.url));
  check('network: the document loads every asset from inline data', documentRequests.length === 0, { requests: documentRequests.slice(0, 8) });
  check('runtime: asset redirect map is installed', (await evaluate('Object.keys(window.__singleFileAssets || {}).length')) >= 60);

  const setup = await evaluate(createSetupProbe(), 180000);
  report.setup = { ...setup, brokenImages: setup.brokenImages.slice(0, 4) };
  check('images: every inlined delivered image decodes', setup.brokenImages.length === 0 && setup.deliveredImages >= 40,
    { deliveredImages: setup.deliveredImages, brokenImages: setup.brokenImages.slice(0, 4), sampleSizes: setup.sampleSizes });
  check('runtime: canvas mounts at the designed resolution', setup.canvas?.width === 960 && setup.title.includes('林地守卫战'),
    { canvas: setup.canvas, title: setup.title });

  const frame = async (label, slot, against) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    const stats = await evaluate(createFrameProbe(data, slot, against), 30000);
    report.frames.push({ label, ...stats });
    await save(label, data);
    return stats;
  };
  const title = await frame('single-file-title', 'title', null);
  check('render: the title screen paints delivered artwork', title.colors >= 300 && title.averageLuminance > 25 && title.averageLuminance < 235, title);
  // Phaser reads native key codes, so the entry is driven with real CDP key events rather than synthetic KeyboardEvents.
  const press = async (key, code, keyCode) => {
    for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode });
  };
  await press('Enter', 'Enter', 13);
  await delay(1500);
  await press('2', 'Digit2', 50);
  await delay(600);
  await press('Enter', 'Enter', 13);
  await delay(5000);
  const entered = await frame('single-file-battle-entry', 'entry', 'title');
  check('flow: keyboard-only entry leaves the title screen', entered.changedRatio >= 0.15, entered);
  await delay(6000);
  const first = await frame('single-file-battle-first', 'first', 'entry');
  await delay(3200);
  const second = await frame('single-file-battle-second', 'second', 'first');
  check('battle: the round keeps animating and the HUD clock ticks', first.changed >= 3 && second.changed >= 3 && first.colors >= 300, { first, second });
  report.pass = true;
} catch (error) {
  fail(error);
} finally {
  if (send && socket?.readyState === WebSocket.OPEN) {
    try { await save('single-file-final', (await send('Page.captureScreenshot', { format: 'png', fromSurface: true })).data); } catch (error) { fail(error); }
    closing = true;
    try { await send('Browser.close', {}, 3000); } catch { /* expected transport close */ }
  }
  if (browser && !exited) {
    try { await wait(() => exited, 'browser shutdown', 5000); } catch (error) { fail(error); browser.kill('SIGKILL'); }
  }
  closing = true; socket?.close();
  for (const request of pending.values()) clearTimeout(request.timer);
  pending.clear();
  if (profile) await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(error => fail(error));
  report.finishedAt = new Date().toISOString();
  report.pass &&= report.errors.length === 0 && report.checks.length > 0 && report.checks.every(entry => entry.pass);
  if (!report.pass) process.exitCode = 1;
  await writeFile(join(output, 'single-file.json'), `${JSON.stringify(report, null, 2)}\n`).catch(error => fail(error));
  console.log(JSON.stringify({ pass: report.pass, checks: report.checks.length, screenshots: report.screenshots.length,
    mebibytes: report.mebibytes, frames: report.frames, errors: report.errors }, null, 2));
}
