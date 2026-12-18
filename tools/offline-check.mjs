// Dev tool: proves the game runs with no network at all.
//   node tools/offline-check.mjs                 (serves this folder locally)
//   node tools/offline-check.mjs https://…/      (checks a deployed copy; the network is cut instead)
// It serves the folder on a temporary port, opens it in headless Chrome (throwaway profile),
// waits for the service worker to precache everything, STOPS the server, reloads, starts a
// round and plays a shot. Fails loudly if anything is missing from the offline cache.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8790 + Math.floor(Math.random() * 100);
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!existsSync(CHROME)) { console.error('Chrome not found; set CHROME=/path/to/chrome'); process.exit(2); }

const REMOTE = process.argv[2] || null;
const server = REMOTE ? { kill() {} } : spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'bb-offline-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run',
  '--no-default-browser-check', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=390,844', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

let wsUrl = await new Promise((res, rej) => {
  let buf = '';
  chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) res(m[1]); });
  setTimeout(() => rej(new Error('Chrome did not start')), 15000);
});
// Attach to the page target.
const targets = await (await fetch(wsUrl.replace('ws://', 'http://').replace(/\/devtools\/browser\/.*/, '/json'))).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''));
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval failed');
  return r.result.result.value;
};
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');

let ok = false;
try {
  const url = REMOTE || `http://127.0.0.1:${PORT}/?sw`;
  await sleep(500);
  await send('Page.navigate', { url });
  await sleep(2500);
  const cached = await evaluate(`(async () => {
    const reg = await navigator.serviceWorker.ready;
    for (let i = 0; i < 100 && !navigator.serviceWorker.controller; i++) await new Promise(r => setTimeout(r, 100));
    const keys = await caches.keys();
    const c = await caches.open(keys[0]);
    return { version: keys, files: (await c.keys()).length, active: reg.active?.state };
  })()`);
  console.log('installed:', JSON.stringify(cached));

  server.kill();                     // no more network from here on
  await send('Network.enable');
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await sleep(500);
  errors.length = 0;
  await send('Page.reload', { ignoreCache: true });
  await sleep(4000);
  const boot = await evaluate(`({ title: document.title, menu: !!document.querySelector('[data-quick], .menu, button'), gl: !!window.__birdie?.renderer, online: navigator.onLine })`);
  console.log('offline boot:', JSON.stringify(boot));
  const played = await evaluate(`(async () => {
    const app = __birdie.app;
    app.startRound({ mode: 'quick', courseId: 'coral', code: '0909', weather: 'storm', players: [{ name: 'Sea' }, { name: 'Sky' }] });
    app.timeScale = 4;
    const r = app.round; r.skipFlyover();
    await new Promise(res => setTimeout(res, 800));
    r.executeShot(0.85, 0);                       // a real tee shot through the game's own swing
    await new Promise(res => setTimeout(res, 6000));
    return { phase: r.phase, hole: r.holeIdx + 1, shots: r.players.map(p => p.strokes), weather: r.weather.id };
  })()`);
  console.log('offline play:', JSON.stringify(played));
  ok = boot.gl && played.hole === 1 && errors.length === 0;
  if (errors.length) console.log('errors while offline:\n  ' + errors.join('\n  '));
} catch (e) {
  console.error('offline check failed:', e.message);
} finally {
  ws.close(); chrome.kill(); server.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
console.log(ok ? 'OFFLINE CHECK PASSED' : 'OFFLINE CHECK FAILED');
process.exit(ok ? 0 : 1);
