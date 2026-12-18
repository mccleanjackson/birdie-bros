// Run with: npm test   (or: node --test tests/)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulateFlat, speedForCarry, puttSpeed, newBall, roll, stepBall, S } from '../js/physics.js';
import { CLUBS } from '../js/data.js';

const flat = (surf = S.FAIRWAY) => ({
  height: () => 0, normal: () => ({ x: 0, y: 1, z: 0 }), grad: () => ({ x: 0, z: 0 }),
  surface: () => surf, wind: { x: 0, z: 0 },
});

test('every club carries its rated distance after calibration', () => {
  for (const c of CLUBS.filter((c) => c.id !== 'PT')) {
    const speed = speedForCarry(c, c.carry);
    const r = simulateFlat({ yaw: 0, launchDeg: c.launch, speed, lift: c.lift, check: c.check });
    assert.ok(Math.abs(r.carry - c.carry) < 1, `${c.id}: carried ${r.carry.toFixed(1)} vs ${c.carry}`);
  }
});

test('longer clubs roll out more than wedges', () => {
  const rollOf = (id) => {
    const c = CLUBS.find((x) => x.id === id);
    const r = simulateFlat({ yaw: 0, launchDeg: c.launch, speed: speedForCarry(c, c.carry), lift: c.lift, check: c.check });
    return r.total - r.carry;
  };
  assert.ok(rollOf('DR') > rollOf('7I'));
  assert.ok(rollOf('7I') > rollOf('LW'));
  assert.ok(rollOf('DR') > 12 && rollOf('DR') < 35);
});

test('a headwind shortens a shot and a slice curves right (-x)', () => {
  const c = CLUBS[0];
  const shot = { yaw: 0, launchDeg: c.launch, speed: speedForCarry(c, c.carry), lift: c.lift, check: c.check };
  const calm = simulateFlat(shot);
  const into = simulateFlat(shot, { ...flat(), wind: { x: 0, z: -6 } });
  assert.ok(into.carry < calm.carry - 5);
  const slice = simulateFlat({ ...shot, side: 0.001 });
  assert.ok(slice.side < -10, `slice ended at x=${slice.side.toFixed(1)}`);
});

test('a putt with puttSpeed(d) rolls about d yards on a flat green', () => {
  for (const d of [1, 5, 12]) {
    const b = newBall(0, 0, 0);
    roll(b, 0, puttSpeed(d));
    for (let i = 0; i < 120 * 30 && b.mode !== 'rest'; i++) stepBall(b, 1 / 120, flat(S.GREEN));
    assert.ok(Math.abs(b.p.z - d) < 0.1, `putt of ${d} went ${b.p.z.toFixed(2)}`);
  }
});

test('landing in water is reported', () => {
  const c = CLUBS.find((x) => x.id === '9I');
  const b = newBall(0, 0, 0);
  const env = { ...flat(), surface: (x, z) => (z > 100 ? S.WATER : S.FAIRWAY) };
  let ev = null;
  b.mode = 'air'; b.v = { x: 0, y: 20, z: 40 }; b.lift = c.lift; b.side = 0; b.check = 1; b.bounces = 0; b.t = 0;
  for (let i = 0; i < 2000 && !ev; i++) { const e = stepBall(b, 1 / 120, env); if (e === 'water') ev = e; }
  assert.equal(ev, 'water');
});
