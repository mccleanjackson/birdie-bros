// The game has to work at sea with no network: every file it loads must be in the
// service worker's precache list, and nothing may come from another host.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

function precacheList() {
  const sw = read('sw.js');
  const body = sw.match(/const FILES = \[([\s\S]*?)\];/)[1];
  return new Set([...body.matchAll(/'([^']+)'/g)].map((m) => m[1]));
}

/** Every module reachable from js/main.js through static and dynamic imports. */
function moduleGraph() {
  const seen = new Set();
  const visit = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    const src = read(rel);
    const specs = [...src.matchAll(/(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1] || m[2]);
    for (const s of specs) {
      if (s === 'three') { visit('lib/three.module.min.js'); continue; }
      if (!s.startsWith('.')) continue;
      visit(normalize(join(dirname(rel), s)).split('\\').join('/'));
    }
  };
  visit('js/main.js');
  return seen;
}

test('every module the game imports is precached for offline play', () => {
  const files = precacheList();
  for (const mod of moduleGraph()) {
    if (mod.startsWith('lib/three.module.min.js') && files.has('lib/three.module.min.js')) continue;
    assert.ok(files.has(mod), `${mod} is imported but missing from sw.js FILES`);
  }
});

test('every precached file exists', () => {
  for (const f of precacheList()) {
    if (f === './') continue;
    assert.ok(existsSync(join(root, f)), `sw.js precaches ${f}, which does not exist`);
  }
});

test('page, styles and manifest only reference precached local files', () => {
  const files = precacheList();
  const html = read('index.html');
  for (const m of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const u = m[1];
    if (u.startsWith('#') || u.startsWith('data:')) continue;
    assert.ok(!/^https?:/.test(u), `index.html loads ${u} from the network`);
    assert.ok(files.has(u.replace(/^\.\//, '')), `index.html references ${u}, not precached`);
  }
  const manifest = JSON.parse(read('manifest.webmanifest'));
  for (const icon of manifest.icons) assert.ok(files.has(icon.src), `manifest icon ${icon.src} not precached`);
  const css = read('css/style.css');
  assert.ok(!/url\(\s*['"]?https?:/.test(css), 'style.css loads something from the network');
  assert.ok(!/@import/.test(css), 'style.css imports another stylesheet');
});

test('no code fetches from another host', () => {
  for (const mod of moduleGraph()) {
    if (mod.startsWith('lib/')) continue;
    const src = read(mod);
    assert.ok(!/fetch\(\s*['"`]https?:/.test(src), `${mod} fetches from the network`);
    assert.ok(!/import\(\s*['"`]https?:/.test(src), `${mod} imports from the network`);
  }
});
