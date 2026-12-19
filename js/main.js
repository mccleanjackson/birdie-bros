// Entry point: renderer, menu scene, app state, rewards and the main loop.
import * as THREE from 'three';
import { THEMES, TOURS, COURSES } from './data.js';
import { createRenderer, createSky, addLights, aimShadows } from './world.js';
import { createGolfer } from './golfer.js';
import { Round } from './game.js';
import { createUI } from './ui.js';
import { loadSave, writeSave, resetSave } from './save.js';
import { unlockAudio, setSoundEnabled, sfx } from './audio.js';
import { makeField, leaderboard, placeOf } from './cpu.js';
import { mulberry32, hashSeed, todayCode, smoothstep } from './util.js';

const canvas = document.getElementById('gl');
const renderer = createRenderer(canvas);
const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 6000);

// ---------------------------------------------------------------- scenes
const gameScene = new THREE.Scene();
let sky = createSky(THEMES.parkland);
gameScene.add(sky);
addLights(gameScene);
gameScene.fog = new THREE.Fog(THEMES.parkland.fog, 350, 1700);

function setTheme(t) {
  gameScene.remove(sky);
  sky.geometry.dispose(); sky.material.dispose();
  sky = createSky(t);
  gameScene.add(sky);
  gameScene.fog.color.setHex(t.fog);
}

// Menu scene: the golfer on a little floating green.
const menuScene = new THREE.Scene();
menuScene.add(createSky(THEMES.parkland));
addLights(menuScene);
menuScene.fog = new THREE.Fog(0xcfe8f7, 60, 400);
const island = new THREE.Group();
{
  const grass = new THREE.Mesh(new THREE.CylinderGeometry(7, 6.2, 1.2, 40), new THREE.MeshLambertMaterial({ color: 0x7cc657 }));
  grass.position.y = -0.6;
  const dirt = new THREE.Mesh(new THREE.ConeGeometry(6.2, 6, 40), new THREE.MeshLambertMaterial({ color: 0x9a6b44, flatShading: true }));
  dirt.position.y = -4.2; dirt.rotation.x = Math.PI;
  const green = new THREE.Mesh(new THREE.CircleGeometry(3.2, 32), new THREE.MeshLambertMaterial({ color: 0x9be070 }));
  green.rotation.x = -Math.PI / 2; green.position.set(2.5, 0.01, -2);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 6), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  pole.position.set(3, 1.3, -2.4);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.65), new THREE.MeshLambertMaterial({ color: 0xff3b3b, side: THREE.DoubleSide }));
  flag.position.set(3.5, 2.25, -2.4);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), new THREE.MeshLambertMaterial({ color: 0xffffff }));
  ball.position.set(0, 0.09, 0);
  pole.name = 'menuPole'; flag.name = 'menuFlag';
  island.add(grass, dirt, green, pole, flag, ball);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const cloud = new THREE.Mesh(new THREE.IcosahedronGeometry(6 + (i % 3) * 3, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x9aa6b0, flatShading: true }));
    cloud.position.set(Math.cos(a) * (90 + (i % 4) * 25), -30 + (i % 5) * 7, Math.sin(a) * (90 + (i % 4) * 25));
    cloud.scale.y = 0.5;
    island.add(cloud);
  }
}
menuScene.add(island);
const menuGolfer = createGolfer();
menuGolfer.setClub('DR');
menuGolfer.placeAt({ x: 0, z: 0 }, Math.PI / 2, () => 0);
menuScene.add(menuGolfer.root);
island.traverse((o) => { if (o.isMesh) o.receiveShadow = true; });
aimShadows(menuScene, new THREE.Vector3(0, 0, 0));
let menuView = 'menu';
let menuT = 0;

// ---------------------------------------------------------------- app state
const app = {
  save: loadSave(),
  round: null,
  paused: false,
  lastConfig: null,
  persist() {
    writeSave(this.save);
    const c = document.getElementById('coinCount');
    if (c) c.textContent = this.save.coins.toLocaleString();
  },
  setMenuView(v) { menuView = v; },
  refreshOutfit() { menuGolfer.setOutfit(this.save.eq); },
  /** Try an outfit on the locker golfer without saving it. */
  previewOutfit(eq) { menuGolfer.setOutfit(eq); },
  lockerYaw: 0,
  setPaused(v) { this.paused = v; },
  toggleSound() {
    this.save.settings.sound = !this.save.settings.sound;
    setSoundEnabled(this.save.settings.sound);
    this.persist();
  },
  reset() { this.save = resetSave(); this.refreshOutfit(); },

  startRound(config) {
    this.lastConfig = config;
    ui.clear();
    if (this.round) this.round.dispose();
    document.getElementById('hud').classList.remove('hidden');
    this.round = new Round({ scene: gameScene, camera, renderer, save: this.save, setTheme, events }, config);
  },
  startTournament(tour, ev) {
    const code = `${todayCode()}${Math.floor(Math.random() * 1000)}`;
    this.startRound({
      mode: 'tour', courseId: ev.course, code, tour, event: ev,
      players: [{ name: this.save.name }],
      field: makeField(ev.id, tour.field, 7, code),
    });
  },
  startMatch(rival) {
    const code = `${todayCode()}${Math.floor(Math.random() * 1000)}`;
    this.startRound({
      mode: 'match', courseId: rival.course, code, rivalDef: rival,
      players: [{ name: this.save.name }],
      rival: { name: rival.name, skill: rival.skill, form: 0, status: 0, scores: [], rand: mulberry32(hashSeed('rival', rival.id, code)) },
    });
  },
  replay() {
    const c = this.lastConfig;
    if (c.mode === 'tour') return this.startTournament(c.tour, c.event);
    if (c.mode === 'match') return this.startMatch(c.rivalDef);
    this.startRound(c);
  },
  quitRound() {
    clearResume();
    if (this.round) { this.round.dispose(); this.round = null; }
    document.getElementById('hud').classList.add('hidden');
    ui.showMenu();
  },
};

// Round events -> overlays and rewards.
const events = {
  holeComplete(d) { saveResume(d); ui.showHoleComplete(d); },
  roundComplete(d) { clearResume(); ui.showRoundComplete(d, grantRewards(d)); },
  openBag(d) { ui.showBag(d); },
};

// ---------------------------------------------------------------- resume
// iOS can close the app in the background (a phone call, switching apps). Quick rounds and
// pass-and-play rounds are saved after every hole so they pick up at the next tee.
function saveResume(d) {
  const r = d.round;
  if (r.cfg.mode !== 'quick' || d.last) { clearResume(); return; }
  app.save.resume = {
    cfg: JSON.parse(JSON.stringify(r.cfg)),
    next: d.holeIdx + 1,
    scores: r.players.map((p) => p.scores.slice()),
    at: Date.now(),
  };
  app.persist();
}
function clearResume() {
  if (!app.save.resume) return;
  app.save.resume = null;
  app.persist();
}
async function offerResume() {
  const rs = app.save.resume;
  if (!rs) return;
  const course = COURSES.find((c) => c.id === rs.cfg?.courseId);
  const stale = Date.now() - (rs.at || 0) > 1000 * 60 * 60 * 24 * 21;
  if (!course || stale || !(rs.next < course.holes.length)) { clearResume(); return; }
  const who = rs.cfg.players.length > 1 ? `${rs.cfg.players.length} players · ` : '';
  const go = await ui.ask(`Pick up your round?<br><small>${course.name} · ${who}Hole ${rs.next + 1}</small>`, 'Continue', 'New game');
  if (!go) { clearResume(); return; }
  app.startRound(rs.cfg);
  const r = app.round;
  r.players.forEach((p, i) => { p.scores = (rs.scores[i] || []).slice(); });
  r.loadHole(rs.next);
}

function grantRewards(d) {
  const s = app.save;
  const r = d.round;
  const me = d.players[0];
  const lines = [];
  let coins = 0;
  let birdies = 0, eagles = 0, aces = 0;
  me.scores.forEach((sc, i) => {
    const diff = sc - d.pars[i];
    if (sc === 1) aces++;
    else if (diff <= -2) eagles++;
    else if (diff === -1) birdies++;
  });
  const bonus = birdies * 12 + eagles * 40 + aces * 150;
  if (birdies) lines.push(`${birdies} birdie${birdies > 1 ? 's' : ''}`);
  if (eagles) lines.push(`${eagles} eagle${eagles > 1 ? 's' : ''}`);
  if (aces) lines.push(`${aces} hole${aces > 1 ? 's' : ''} in one!`);
  coins += bonus;
  s.stats.birdies += birdies; s.stats.eagles += eagles; s.stats.holesInOne += aces;
  s.stats.rounds++;

  const strokes = me.scores.reduce((a, b) => a + b, 0);
  const par = d.pars.slice(0, me.scores.length).reduce((a, b) => a + b, 0);
  const reward = { coins: 0, lines, newBest: false };
  const full = me.scores.length === r.course.holes.length;
  const courseName = r.course.name;
  let label = 'Quick round';

  if (r.cfg.mode === 'tour') {
    const tour = r.cfg.tour;
    const board = leaderboard([{ name: me.name, scores: me.scores }, ...d.field], d.pars);
    const place = placeOf(board, me.name);
    const prize = tour.prizes[place - 1] ?? 5;
    coins += prize;
    lines.unshift(`${prize} prize money`);
    reward.place = place;
    const prev = s.tourResults[r.cfg.event.id];
    if (!prev || place < prev) s.tourResults[r.cfg.event.id] = place;
    if (tour.id === 'am' && place <= 3 && !s.unlocks.am_top3) { s.unlocks.am_top3 = true; reward.unlock = 'Pro Tour unlocked!'; }
    if (tour.id === 'pro' && place === 1 && !s.unlocks.pro_win) { s.unlocks.pro_win = true; reward.unlock = 'Champions League unlocked!'; }
    label = `${r.cfg.event.name} · ${place}${['th', 'st', 'nd', 'rd'][place] || 'th'}`;
  } else if (r.cfg.mode === 'match') {
    const st = d.rival.status;
    const def = r.cfg.rivalDef;
    const rec = (s.rivals[def.id] ||= { w: 0, l: 0, h: 0 });
    const left = r.course.holes.length - me.scores.length;
    if (st > 0) {
      reward.matchResult = 'win';
      reward.matchText = left > 0 ? `Won ${st}&${left}` : `Won ${st} UP`;
      coins += def.prize; lines.unshift(`${def.prize} match prize`); rec.w++;
    } else if (st < 0) {
      reward.matchResult = 'loss';
      reward.matchText = left > 0 ? `Lost ${-st}&${left}` : `Lost ${-st} DOWN`;
      coins += 10; lines.unshift('10 for showing up'); rec.l++;
    } else {
      reward.matchResult = 'halved';
      reward.matchText = 'Match halved';
      const p = Math.round(def.prize / 3);
      coins += p; lines.unshift(`${p} for the half`); rec.h++;
    }
    label = `vs ${def.name}`;
  } else {
    coins += 25;
    lines.unshift('25 for finishing');
    if (d.players.length > 1) label = `${d.players.length} players`;
  }
  if (full) {
    const prev = s.records[r.course.id];
    if (!prev || strokes < prev) {
      reward.newBest = !!prev;
      s.records[r.course.id] = strokes;
    }
    s.history.unshift({ date: Date.now(), course: courseName, strokes, toPar: strokes - par, label });
    s.history = s.history.slice(0, 40);
  }
  reward.coins = coins;
  s.coins += coins;
  s.stats.coinsEarned = (s.stats.coinsEarned || 0) + coins;
  app.persist();
  return reward;
}

const ui = createUI(app);

// ---------------------------------------------------------------- input wiring
const $ = (id) => document.getElementById(id);
$('btnSwing').addEventListener('pointerdown', (e) => { e.preventDefault(); app.round?.onSwingPress(); });
$('clubPrev').addEventListener('click', () => app.round?.changeClub(-1));
$('clubNext').addEventListener('click', () => app.round?.changeClub(1));
$('btnView').addEventListener('click', () => app.round?.toggleView());
$('btnGreen').addEventListener('click', () => app.round?.toggleGreenView());
$('btnLow').addEventListener('click', () => app.round?.toggleLowView());
$('btnSlope').addEventListener('click', () => app.round?.toggleSlope());
$('btnShape').addEventListener('click', () => app.round?.toggleShapePicker());
$('btnBag').addEventListener('click', () => app.round?.openBag());
$('btnPause').addEventListener('click', () => { sfx.click(); if (app.round && app.round.phase !== 'holeEnd' && app.round.phase !== 'done') ui.showPause(); });
// iOS only allows audio to start inside a user gesture.
for (const ev of ['pointerdown', 'touchend', 'click']) window.addEventListener(ev, () => unlockAudio(), { capture: true });
// Block pinch-zoom and double-tap zoom gestures on iOS.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Portrait phones get a wider field of view so the hole fits.
  camera.fov = w < h ? 62 : 50;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  try {
    if (app.round) {
      if (!app.paused) for (let i = 0; i < (app.timeScale || 1); i++) app.round.update(dt);
      renderer.render(gameScene, camera);
    } else {
      renderMenu(dt);
    }
  } catch (e) {
    // Never let one bad frame freeze the game.
    console.error(e);
  }
  requestAnimationFrame(frame);
}

function renderMenu(dt) {
  menuT += dt;
  // Idle practice swings.
  const cyc = menuT % 6;
  const TOP = -2.6, FIN = 2.4;
  let a = 0, ph = 'back';
  // Tour tempo, about 3:1: a smooth 0.85 s backswing, a 0.28 s downswing, and a
  // follow-through that leaves impact at the downswing's speed.
  if (cyc < 0.85) a = TOP * Math.sin((cyc / 0.85) * Math.PI / 2);                 // smooth takeaway
  else if (cyc < 0.9) a = TOP;                                                       // set at the top
  else if (cyc < 1.18) { a = TOP * (1 - ((cyc - 0.9) / 0.28) ** 2); ph = 'down'; }  // accelerate down
  else if (cyc < 3.4) { a = FIN * (1 - Math.exp(-(cyc - 1.18) * ((-2 * TOP) / 0.28 / FIN))); ph = 'follow'; } // through to a held finish
  else if (cyc < 4.4) { a = FIN * (1 - smoothstep(3.4, 4.4, cyc)); ph = 'through'; }  // walk it back to address
  const locker = menuView === 'locker';
  menuGolfer.setIdle(locker);
  for (const n of ['menuPole', 'menuFlag']) menuScene.getObjectByName(n).visible = !locker; // keep the orbit view clear
  if (!locker) menuGolfer.setSwing(a, ph);
  // Locker: the golfer stands still; you turn them by dragging (app.lockerYaw).
  const ang = locker ? menuGolfer.root.rotation.y + 0.35 + app.lockerYaw : menuT * 0.12;
  // Locker framing per tab: the whole golfer, or close on the head (hats, glasses, hair,
  // beards, skin) or the feet (shoes), always in the top third above the wardrobe card.
  const F = LOCKER_FRAMES[locker ? app.lockerFocus || 'body' : 'menu'];
  const c = locker ? menuGolfer.root.position : { x: 0, z: 0 };
  menuCamGoal.set(c.x + Math.sin(ang) * F.r, F.y, c.z + Math.cos(ang) * F.r);
  menuLookGoal.set(c.x, F.look, c.z);
  const k = locker ? 0.2 : 0.08;
  camera.position.lerp(menuCamGoal, k);
  menuLook.lerp(menuLookGoal, k);
  camera.lookAt(menuLook);
  renderer.render(menuScene, camera);
}
const menuCamGoal = new THREE.Vector3(), menuLookGoal = new THREE.Vector3(), menuLook = new THREE.Vector3(0, -2.6, 0);
const LOCKER_FRAMES = {
  menu: { r: 19, y: 5.5, look: -2.6 },   // orbit: look below the island so it sits upper-middle
  body: { r: 5.8, y: 1.0, look: -0.75 },
  head: { r: 1.75, y: 1.8, look: 1.12 },
  feet: { r: 2.4, y: 0.55, look: -0.55 },
};

// ---------------------------------------------------------------- boot
setSoundEnabled(app.save.settings.sound);
app.refreshOutfit();
camera.position.set(0, 5, 11);
ui.showMenu();
requestAnimationFrame(frame);
setTimeout(() => { $('loading').classList.add('done'); offerResume(); }, 300);

// If iOS throws away the 3D context while the app sits in the background, reload when it
// comes back (an unfinished quick round is offered again from its last completed hole).
canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
canvas.addEventListener('webglcontextrestored', () => location.reload());

// Skip the service worker during local development (add ?sw to test offline locally).
const isDev = ['localhost', '127.0.0.1'].includes(location.hostname) && !location.search.includes('sw');
if ('serviceWorker' in navigator && location.protocol !== 'file:' && !isDev) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW registration failed', e));
  // Tell the player when the phone has really stored everything for offline play.
  const check = () => caches.keys().then((keys) => {
    const ready = !!navigator.serviceWorker.controller && keys.some((k) => k.startsWith('birdie-bros'));
    app.offline = ready ? 'ready' : 'saving';
    const el = document.getElementById('offlineState');
    if (el) el.textContent = ready ? 'Ready to play offline ✓' : 'Saving for offline play…';
  }).catch(() => {});
  navigator.serviceWorker.ready.then(check);
  navigator.serviceWorker.addEventListener('controllerchange', check);
  check();
}
// Debug handle for the console (and automated play-testing): __birdie.app.timeScale = 4 speeds things up.
window.__birdie = { app, COURSES, menuGolfer, menuScene, camera, renderer };
