import { readFile, writeFile, readdir, rm, mkdtemp } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir, homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const argv = process.argv.slice(2);
const option = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] ? argv[index + 1] : fallback;
};
const output = join(root, option('--out', 'Qoder_Game_single_file.html'));
const raw = argv.includes('--raw');
const quality = Math.min(1, Math.max(0.1, Number(option('--quality', '0.9')) || 0.9));
const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.xml': 'application/xml', '.json': 'application/json', '.txt': 'text/plain',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.ttf': 'font/ttf', '.woff2': 'font/woff2'
};
const log = (...lines) => console.error(lines.join('\n'));
const extension = file => file.slice(file.lastIndexOf('.')).toLowerCase();
const mimeOf = file => MIME[extension(file)] ?? 'application/octet-stream';
// The HTML parser ends a script/style element on these sequences, so they must never reach the payload.
function assertInlinable(label, text) {
  for (const hazard of ['</script', '</style', '<!--']) {
    if (text.includes(hazard)) throw new Error(`${label} contains "${hazard}" and cannot be inlined safely.`);
  }
}

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async entry => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : (entry.name === '.gitkeep' ? [] : [full]);
  }));
  return nested.flat();
}
const resolveDist = ref => join(dist, decodeURIComponent(ref.split(/[?#]/)[0]).replace(/^\.\//, '').replace(/^\/+/, ''));
async function readDistText(ref, label) {
  const path = resolveDist(ref);
  const text = await readFile(path, 'utf8').catch(error => {
    throw new Error(`${label} "${ref}" is unreadable in dist (${error.code ?? error.message}).`);
  });
  assertInlinable(`${label} ${ref}`, text);
  return text;
}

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
  return null;
}

const encodeExpression = key => `(async () => {
  const response = await fetch(${JSON.stringify(`/${key}`)});
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const blob = await response.blob();
  const image = new Image();
  image.src = URL.createObjectURL(blob);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext('2d').drawImage(image, 0, 0);
  URL.revokeObjectURL(image.src);
  return canvas.toDataURL('image/webp', ${quality});
})()`;

// Headless Chromium re-encodes the delivered PNGs so the single file stays shareable
// without adding a native image library to the project.
async function reencodeImages(entries) {
  const executable = await findBrowser();
  if (!executable) return { browser: null, optimized: [], skipped: [] };
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname).replace(/^\/+/, '');
    void (async () => {
      if (path === '') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        response.end('<!doctype html><meta charset="utf-8"><title>single-file encoder</title>');
        return;
      }
      const bytes = await readFile(join(dist, path)).catch(() => null);
      if (!bytes) {
        response.writeHead(404, { 'Content-Type': 'text/plain' });
        response.end('Missing asset');
        return;
      }
      response.writeHead(200, { 'Content-Type': mimeOf(path), 'Cache-Control': 'no-store' });
      response.end(bytes);
    })();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const profile = await mkdtemp(join(tmpdir(), 'single-file-'));
  const child = spawn(executable, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  const optimized = [], skipped = [];
  const pending = new Map();
  let socket, sequence = 0, stderr = '';
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  const send = (method, params = {}, timeout = 60000) => new Promise((resolve, reject) => {
    if (!socket || socket.readyState !== WebSocket.OPEN) return reject(new Error('CDP is not connected'));
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, timeout);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  try {
    const deadline = Date.now() + 30000;
    let debugPort = 0;
    while (Date.now() < deadline && !debugPort) {
      const text = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => null);
      if (text) debugPort = Number(text.split(/\r?\n/)[0]) || 0;
      else await delay(100);
    }
    if (!debugPort) throw new Error(`Browser exposed no debug port: ${stderr}`);
    let target;
    for (let attempt = 0; attempt < 60 && !target; attempt++) {
      const list = await fetch(`http://127.0.0.1:${debugPort}/json/list`, { signal: AbortSignal.timeout(1500) })
        .then(response => (response.ok ? response.json() : [])).catch(() => []);
      target = list.find(entry => entry.type === 'page' && entry.webSocketDebuggerUrl);
      if (!target) await delay(150);
    }
    if (!target) throw new Error('No CDP page target');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error('CDP socket error')), { once: true });
    });
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      if (!message.id) return;
      const request = pending.get(message.id);
      if (!request) return;
      clearTimeout(request.timer); pending.delete(message.id);
      if (message.error) request.reject(new Error(JSON.stringify(message.error))); else request.resolve(message.result);
    });
    await send('Runtime.enable'); await send('Page.enable');
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
    await evaluate('document.readyState !== "loading"');
    for (const entry of entries.filter(item => extension(item.file) === '.png')) {
      let webp;
      try {
        webp = await evaluate(encodeExpression(entry.key));
      } catch (error) {
        skipped.push({ key: entry.key, before: entry.bytes, reason: `encode failed: ${error.message}` });
        continue;
      }
      const bytes = Buffer.byteLength(webp, 'utf8');
      // Lossy re-encoding only earns its risk when it removes a quarter of the payload.
      if (typeof webp === 'string' && webp.startsWith('data:image/webp;base64,') && bytes <= entry.bytes * 0.75) {
        optimized.push({ key: entry.key, before: entry.bytes, after: bytes });
        entry.data = webp;
      } else skipped.push({ key: entry.key, before: entry.bytes, after: bytes, reason: 'webp not small enough' });
    }
  } finally {
    try { await send('Browser.close', {}, 3000); } catch { /* the transport usually drops first */ }
    socket?.close();
    for (const request of pending.values()) clearTimeout(request.timer);
    pending.clear();
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await new Promise(resolve => server.close(resolve));
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {});
  }
  return { browser: executable, optimized, skipped };
}

// Delivered art is addressed by URLs built at runtime, so the single file redirects them into the map.
const PRELUDE = `(function () {
  var A = %MAP%;
  function normalize(value) {
    if (typeof value !== 'string' || !value || value.slice(0, 5) === 'data:') return '';
    var text = value.split('#')[0];
    var scheme = text.indexOf('://');
    if (scheme > 0 && /^[A-Za-z][A-Za-z0-9+.-]*$/.test(text.slice(0, scheme))) {
      text = text.slice(scheme + 3);
      var host = text.indexOf('/');
      text = host < 0 ? '' : text.slice(host + 1);
    }
    text = text.split('?')[0];
    var parts = [];
    text.split('/').forEach(function (segment) {
      if (!segment || segment === '.') return;
      if (segment === '..') parts.pop(); else parts.push(segment);
    });
    return parts.join('/');
  }
  function lookup(value) {
    var key = normalize(value);
    return key && Object.prototype.hasOwnProperty.call(A, key) ? A[key] : null;
  }
  function redirect(prototype, property) {
    var descriptor = Object.getOwnPropertyDescriptor(prototype, property);
    if (!descriptor || !descriptor.set) return;
    Object.defineProperty(prototype, property, {
      configurable: true, enumerable: descriptor.enumerable, get: descriptor.get,
      set: function (value) { descriptor.set.call(this, lookup(String(value)) || value); }
    });
  }
  redirect(HTMLImageElement.prototype, 'src');
  redirect(HTMLScriptElement.prototype, 'src');
  redirect(HTMLLinkElement.prototype, 'href');
  if (window.fetch) {
    var original = window.fetch;
    window.fetch = function (input, init) {
      var hit = typeof input === 'string' ? lookup(input) : null;
      return hit ? original.call(this, hit, init) : original.call(this, input, init);
    };
  }
  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    return open.apply(this, [method, lookup(url) || url].concat(Array.prototype.slice.call(arguments, 2)));
  };
  window.__singleFileAssets = A;
})();`;

async function main() {
  const indexFile = join(dist, 'index.html');
  let html = await readFile(indexFile, 'utf8').catch(() => {
    throw new Error(`${indexFile} is missing; run "npm run build" before "npm run build:single".`);
  });
  const entries = await Promise.all((await walk(join(dist, 'assets'))).map(async file => {
    const buffer = await readFile(file);
    return { file, key: `assets/${file.slice(join(dist, 'assets').length + 1).split(/[\\/]+/).join('/')}`, bytes: buffer.length, buffer, data: null };
  }));
  const reencode = raw ? { browser: null, optimized: [], skipped: [] } : await reencodeImages(entries);
  const map = {};
  for (const entry of entries) {
    map[entry.key] = entry.data ?? `data:${mimeOf(entry.file)};base64,${entry.buffer.toString('base64')}`;
  }
  const prelude = PRELUDE.replace('%MAP%', JSON.stringify(map).replace(/<\//g, '<\\/'));
  assertInlinable('inlined prelude', prelude);
  // 内联脚本是一个整体，前导代码里的语法错误会让整份产物静默失效，所以在 Node 侧先编译一次。
  new vm.Script(prelude, { filename: 'single-file-prelude.js' });

  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>\s*<\/script>/gi)].map(match => match[1]);
  const styles = [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/gi)].map(match => /href="([^"]+)"/.exec(match[0])?.[1]).filter(Boolean);
  if (scripts.length !== 1 || styles.length !== 1) {
    throw new Error(`Expected exactly one module script and one stylesheet in dist/index.html, found ${scripts.length}/${styles.length}.`);
  }
  const bundle = await readDistText(scripts[0], 'bundle');
  const stylesheet = await readDistText(styles[0], 'stylesheet');
  html = html.replace(/<script\b[^>]*\bsrc="[^"]+"[^>]*>\s*<\/script>/i, `<script type="module">\n${prelude}\n${bundle}\n</script>`);
  html = html.replace(/<link\b[^>]*\brel="stylesheet"[^>]*>/i, `<style>\n${stylesheet}\n</style>`);
  for (const ref of [...html.matchAll(/<link\b[^>]*\bhref="([^"]+)"[^>]*>/gi)].map(match => match[1])) {
    const buffer = await readFile(resolveDist(ref));
    html = html.replace(`href="${ref}"`, `href="data:${mimeOf(resolveDist(ref))};base64,${buffer.toString('base64')}"`);
  }
  await writeFile(output, html);

  const bytes = Buffer.byteLength(html, 'utf8');
  const external = [...html.matchAll(/(?:src|href)="(?!data:)([^"]*)"/gi)].map(match => match[1]);
  log(JSON.stringify({
    output, bytes, mebibytes: Number((bytes / 1048576).toFixed(2)), raw, quality: raw ? null : quality,
    browser: reencode.browser, assets: entries.length,
    reencoded: reencode.optimized.length, keptOriginal: entries.length - reencode.optimized.length,
    savedMebibytes: Number((reencode.optimized.reduce((sum, item) => sum + item.before - item.after, 0) / 1048576).toFixed(2)),
    skipped: reencode.skipped, external
  }, null, 2));
  if (external.length) throw new Error(`Single file still references external resources: ${external.join(', ')}`);
}

main().catch(error => {
  log(`single-file build failed: ${error?.stack || error}`);
  process.exitCode = 1;
});
