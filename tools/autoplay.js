// Dev tool: plays rounds through the real swipe pad so whole courses can be play-tested.
// In the browser console (with the game open):
//   const ap = await import('/tools/autoplay.js'); ap.start('maple');   // ap.log for results
// It aims at the pin, picks a pull length from the distance, and swipes the pad with a
// slightly unsteady "thumb", exactly as a player would. Not part of the shipped game.

import { CLUBS } from '../js/data.js';

const PT = CLUBS.findIndex((c) => c.id === 'PT');
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
const app = () => window.__birdie.app;

export const log = { errors: [], holes: [], shots: [], stuck: [], rounds: [] };
let timer = null, busy = false, lastPhase = null, phaseT = 0;

addEventListener('error', (e) => log.errors.push(`${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
addEventListener('unhandledrejection', (e) => log.errors.push(`rejection ${e.reason}`));

/** Pull the pad back by `v` (0..1 of a full swing) and swipe up, drifting `drift` px sideways. */
export async function swipe(v, drift = (Math.random() - 0.5) * 14) {
  const pad = document.getElementById('swingPad');
  const rc = pad.getBoundingClientRect();
  const cx = rc.left + rc.width / 2, y0 = rc.top + rc.height * 0.12;
  const range = Math.max(70, Math.min(320, rc.bottom - 4 - y0));
  const yb = y0 + v * range;
  const ev = (t, x, y) => (t === 'pointerdown' ? pad : window).dispatchEvent(new PointerEvent(t, {
    clientX: x, clientY: y, pointerId: 7, bubbles: true, pointerType: 'touch', isPrimary: true,
  }));
  ev('pointerdown', cx, y0);
  for (let i = 1; i <= 10; i++) { ev('pointermove', cx + (Math.random() - 0.5) * 2, y0 + ((yb - y0) * i) / 10); await sleep(20); }
  await sleep(80);
  for (let i = 1; i <= 8; i++) { ev('pointermove', cx + (drift * i) / 8, yb - ((yb - y0 + 16) * i) / 8); await sleep(14); }
  ev('pointerup', cx + drift, y0 - 16);
}

/** One shot at the pin, sized to the distance. */
export async function shoot(r) {
  const pos = r.cur.pos, pin = r.hole.pin;
  const d = Math.hypot(pin.x - pos.x, pin.z - pos.z);
  r.aimYaw = Math.atan2(pin.x - pos.x, pin.z - pos.z) + (Math.random() - 0.5) * 0.03;
  r.refreshAim();
  let v;
  if (r.clubIdx === PT) v = Math.min(1, Math.max(0.04, (d * 1.12 + 0.4) / r.puttMax()));
  else v = Math.min(1, Math.max(0.12, (d * (r.clubIdx < 3 ? 0.86 : 0.95)) / r.maxCarry(r.clubIdx)));
  const before = { hole: r.holeIdx + 1, club: r.clubIdx, lie: r.lie, d: +d.toFixed(1), v: +v.toFixed(2) };
  await swipe(v);
  log.shots.push(before);
}

async function tick() {
  if (busy) return;
  const a = app(), r = a.round;
  const next = document.querySelector('[data-next]');
  if (next) {
    const p = r.players[0];
    log.holes.push({ course: r.course.id, hole: r.holeIdx + 1, par: r.pars?.[r.holeIdx], strokes: p.scores?.[r.holeIdx] });
    next.click();
    return;
  }
  if (document.querySelector('[data-again]')) {
    log.rounds.push({ course: r?.course?.id, scores: r?.players?.[0]?.scores?.slice() });
    stop();
    return;
  }
  if (!r) return;
  if (r.phase !== lastPhase) { lastPhase = r.phase; phaseT = performance.now(); }
  else if (performance.now() - phaseT > 20000 && !['holeEnd', 'done'].includes(r.phase)) {
    log.stuck.push({ phase: r.phase, hole: r.holeIdx + 1 });
    phaseT = performance.now();
  }
  if (r.phase === 'flyover') r.skipFlyover();
  else if (r.phase === 'aim') {
    busy = true;
    try { await shoot(r); } catch (e) { log.errors.push(`driver ${e.message}`); }
    busy = false;
  }
}

/** opts: { weather: 'random' | 'calm' | 'breezy' | 'windy' | 'storm', players: 1..4, code } */
export function start(courseId = 'maple', speed = 4, opts = {}) {
  stop();
  app().timeScale = speed;
  const players = Array.from({ length: opts.players || 1 }, (_, i) => ({ name: `Tester ${i + 1}` }));
  app().startRound({ mode: 'quick', courseId, code: opts.code || '1217', weather: opts.weather || 'random', players });
  timer = setInterval(tick, 150);
}

export function stop() { clearInterval(timer); timer = null; }
export const running = () => !!timer;
