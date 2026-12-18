// Golf ball physics. Pure functions with no Three.js dependency, so they can be
// unit-tested in Node. World units are yards, time is seconds.
// Axes: +y is up, a hole runs roughly along +z from the tee.

export const G = 10.73;            // gravity, yd/s^2
export const MPH = 0.48889;        // yd/s per mph
export const DEG = Math.PI / 180;
export const CUP_R = 0.075;        // a little more generous than a real cup (0.059)
const KD = 0.0042;                 // quadratic drag coefficient (per yard)
const ROLL_K = 5 / 7;              // rolling sphere: share of gravity that accelerates it

export const S = {
  TEE: 0, FAIRWAY: 1, ROUGH: 2, DEEP: 3, SAND: 4,
  GREEN: 5, FRINGE: 6, WATER: 7, WASTE: 8, OB: 9,
};

// roll: rolling deceleration (yd/s^2). bounce: normal restitution.
// keep: share of tangential speed kept on a bounce.
// dist / err: multipliers applied to a shot played FROM this lie.
export const SURFACES = {
  [S.TEE]:     { name: 'Tee',          roll: 3.6, bounce: 0.30, keep: 0.56, dist: 1.00, err: 1.0 },
  [S.FAIRWAY]: { name: 'Fairway',      roll: 3.6, bounce: 0.30, keep: 0.56, dist: 1.00, err: 1.0 },
  [S.ROUGH]:   { name: 'Rough',        roll: 8.0, bounce: 0.18, keep: 0.40, dist: 0.87, err: 1.35 },
  [S.DEEP]:    { name: 'Deep Rough',   roll: 13,  bounce: 0.12, keep: 0.30, dist: 0.74, err: 1.8 },
  [S.SAND]:    { name: 'Bunker',       roll: 18,  bounce: 0.05, keep: 0.12, dist: 0.72, err: 1.5 },
  [S.GREEN]:   { name: 'Green',        roll: 0.62, bounce: 0.31, keep: 0.42, dist: 1.00, err: 1.0 },
  [S.FRINGE]:  { name: 'Fringe',       roll: 1.4, bounce: 0.29, keep: 0.45, dist: 0.97, err: 1.0 },
  [S.WATER]:   { name: 'Water',        roll: 99,  bounce: 0,    keep: 0,    dist: 1.00, err: 1.0 },
  [S.WASTE]:   { name: 'Waste Area',   roll: 9.0, bounce: 0.16, keep: 0.38, dist: 0.85, err: 1.3 },
  [S.OB]:      { name: 'Out of Bounds',roll: 99,  bounce: 0,    keep: 0,    dist: 1.00, err: 1.0 },
};

export function newBall(x, y, z) {
  return {
    p: { x, y, z }, v: { x: 0, y: 0, z: 0 },
    mode: 'rest', lift: 0, side: 0, check: 1, bounces: 0, t: 0, still: 0,
  };
}

/** Put the ball into flight. yaw: 0 = +z, positive turns toward +x. */
export function launch(b, { yaw, launchDeg, speed, lift, side = 0, check = 1 }) {
  const la = launchDeg * DEG;
  const h = Math.cos(la) * speed;
  b.v.x = Math.sin(yaw) * h;
  b.v.z = Math.cos(yaw) * h;
  b.v.y = Math.sin(la) * speed;
  Object.assign(b, { mode: 'air', lift, side, check, bounces: 0, t: 0, still: 0, skid: 0 });
}

/** Start a putt (or chip that only rolls) along yaw with a given speed. */
export function roll(b, yaw, speed) {
  b.v.x = Math.sin(yaw) * speed;
  b.v.z = Math.cos(yaw) * speed;
  b.v.y = 0;
  Object.assign(b, { mode: 'roll', lift: 0, side: 0, check: 1, bounces: 9, t: 0, still: 0, skid: 0 });
}

/** Initial speed a putt needs to roll `dist` yards on a flat green. */
export function puttSpeed(dist, decel = SURFACES[S.GREEN].roll) {
  return Math.sqrt(2 * decel * Math.max(0, dist));
}

function airAccel(b, env, out) {
  const rx = b.v.x - env.wind.x, ry = b.v.y, rz = b.v.z - env.wind.z;
  const s = Math.hypot(rx, ry, rz) || 1e-6;
  let ax = -KD * s * rx, ay = -G - KD * s * ry, az = -KD * s * rz;
  const decay = Math.exp(-b.t / 7);
  // Lift: perpendicular to the relative velocity, in the vertical plane.
  const k = ry / s;
  let ux = -k * rx / s, uy = 1 - k * k, uz = -k * rz / s;
  const ul = Math.hypot(ux, uy, uz) || 1e-6;
  const L = b.lift * s * s * decay;
  ax += L * ux / ul; ay += L * uy / ul; az += L * uz / ul;
  // Side spin: toward the right of travel (right of +z is -x).
  const hl = Math.hypot(rx, rz) || 1e-6;
  const Sd = b.side * s * s * decay;
  ax += Sd * (-rz / hl); az += Sd * (rx / hl);
  out.x = ax; out.y = ay; out.z = az;
}

const _a = { x: 0, y: 0, z: 0 };

/**
 * Advance the ball by dt. env supplies:
 *   height(x,z), normal(x,z) -> {x,y,z}, grad(x,z) -> {x,z}, surface(x,z),
 *   wind {x,z}, and optionally obstacle(b) -> true if it deflected the ball,
 *   rollMul (wet ground) and firm { [surface]: { roll, keep } } (firm links turf).
 * Returns an event string or null:
 *   'land' (first ground contact), 'bounce', 'water', 'ob', 'rest', 'tree'.
 */
export function stepBall(b, dt, env) {
  if (b.mode === 'air') {
    airAccel(b, env, _a);
    b.v.x += _a.x * dt; b.v.y += _a.y * dt; b.v.z += _a.z * dt;
    b.p.x += b.v.x * dt; b.p.y += b.v.y * dt; b.p.z += b.v.z * dt;
    b.t += dt;
    let ev = null;
    if (env.obstacle && env.obstacle(b)) ev = 'tree';
    const h = env.height(b.p.x, b.p.z);
    if (b.p.y > h) return ev;

    const surf = env.surface(b.p.x, b.p.z);
    if (surf === S.WATER) return 'water';
    if (surf === S.OB) return 'ob';
    const info = SURFACES[surf];
    const n = env.normal(b.p.x, b.p.z);
    const vn = b.v.x * n.x + b.v.y * n.y + b.v.z * n.z;
    b.p.y = h;
    const first = b.bounces === 0;
    if (vn < 0) {
      // env.firm (links): firm, fast turf keeps more of the ball's speed when it lands.
      let keep = info.keep * (env.firm?.[surf]?.keep ?? 1);
      if (first) keep *= b.check;            // backspin bites on the first landing
      const tx = b.v.x - vn * n.x, ty = b.v.y - vn * n.y, tz = b.v.z - vn * n.z;
      const out = -vn * info.bounce;
      b.v.x = tx * keep + out * n.x;
      b.v.y = ty * keep + out * n.y;
      b.v.z = tz * keep + out * n.z;
      b.bounces++;
      b.lift *= 0.3; b.side *= 0.2;
      if (out < 0.75 || b.bounces > 6) {
        b.mode = 'roll';
        b.v.y = 0;
        b.skid = 0.7; // spin grabs the turf briefly after landing
      }
    }
    return first ? 'land' : 'bounce';
  }

  if (b.mode === 'roll') {
    const surf = env.surface(b.p.x, b.p.z);
    if (surf === S.WATER) return 'water';
    if (surf === S.OB) return 'ob';
    let decel = SURFACES[surf].roll * (env.rollMul || 1) * (env.firm?.[surf]?.roll ?? 1);
    if (b.skid > 0) { decel += 2.2 * (b.skid / 0.7); b.skid -= dt; }
    const g = env.grad(b.p.x, b.p.z);
    const sx = -G * ROLL_K * g.x, sz = -G * ROLL_K * g.z;
    b.v.x += sx * dt; b.v.z += sz * dt;
    let sp = Math.hypot(b.v.x, b.v.z);
    const drop = decel * dt;
    if (sp <= drop) {
      b.v.x = 0; b.v.z = 0; sp = 0;
    } else {
      const f = (sp - drop) / sp;
      b.v.x *= f; b.v.z *= f; sp -= drop;
    }
    b.p.x += b.v.x * dt; b.p.z += b.v.z * dt;
    b.p.y = env.height(b.p.x, b.p.z);
    b.t += dt;
    const slopeA = Math.hypot(sx, sz);
    if (sp < 0.04 && slopeA < decel * 0.92) b.still += dt; else b.still = 0;
    if (b.still > 0.12 || b.t > 40) {
      b.mode = 'rest'; b.v.x = b.v.y = b.v.z = 0;
      return 'rest';
    }
  }
  return null;
}

const FLAT = {
  height: () => 0, normal: () => ({ x: 0, y: 1, z: 0 }), grad: () => ({ x: 0, z: 0 }),
  surface: () => S.FAIRWAY, wind: { x: 0, z: 0 },
};

/** Simulate a shot on flat fairway. Returns { carry, total, apex, side }. */
export function simulateFlat(shot, env = FLAT, dt = 1 / 120) {
  const b = newBall(0, 0, 0);
  launch(b, shot);
  let carry = null, apex = 0, landX = 0;
  for (let i = 0; i < 6000; i++) {
    const ev = stepBall(b, dt, env);
    apex = Math.max(apex, b.p.y);
    if (ev === 'land' && carry === null) { carry = Math.hypot(b.p.x, b.p.z); landX = b.p.x; }
    if (ev === 'rest' || b.mode === 'rest') break;
  }
  return { carry: carry ?? 0, total: Math.hypot(b.p.x, b.p.z), apex, side: b.p.x, landSide: landX };
}

/** Find the launch speed that carries `carry` yards with this club. */
export function speedForCarry(club, carry) {
  let lo = 5, hi = 140;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    const r = simulateFlat({ yaw: 0, launchDeg: club.launch, speed: mid, lift: club.lift, check: club.check });
    if (r.carry < carry) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
