// Procedural hole generator. Turns a short spec from data.js into geometry:
// a centerline path, fairway, green, hazards, trees, a heightfield and a
// surface lookup. Pure math (no Three.js), so it can run under Node.

import { S } from './physics.js';
import { THEMES } from './data.js';
import { mulberry32, hashSeed, smoothstep, lerp, clamp, range, shuffle } from './util.js';

const GRID = 2.5;           // heightfield spacing, yards
// A burn's channel: its banks start this far outside the water's edge and drop this deep
// (so the ground crosses the water's level right at the edge; see burnCarve).
export const BURN_OUT = 0.45, BURN_D = 1.83;

export function ellipseQ(e, x, z) {
  const dx = x - e.x, dz = z - e.z;
  const c = Math.cos(e.rot), s = Math.sin(e.rot);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  return Math.hypot(lx / e.a, lz / e.b);
}
/** Approximate distance (yards) outside an ellipse; negative inside. */
const ellipseOut = (e, x, z) => (ellipseQ(e, x, z) - 1) * Math.min(e.a, e.b);
/** Distance (yards) inside an ellipse's edge, negative outside; first-order accurate near the edge. */
export function ellipseIn(e, x, z) {
  const dx = x - e.x, dz = z - e.z;
  const c = Math.cos(e.rot), s = Math.sin(e.rot);
  const lx = dx * c - dz * s, lz = dx * s + dz * c;
  const q = Math.hypot(lx / e.a, lz / e.b);
  if (q < 1e-6) return Math.min(e.a, e.b);
  const gq = Math.hypot(lx / (e.a * e.a), lz / (e.b * e.b)) / q;
  return (1 - q) / gq;
}

/** Smooth interpolation through [[x, y], ...] (sorted by x), held flat past either end. */
function interp(pts, x) {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], smoothstep(pts[i - 1][0], pts[i][0], x));
  }
  return pts[pts.length - 1][1];
}

function chaikin(pts, iters) {
  for (let k = 0; k < iters; k++) {
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      out.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 });
      out.push({ x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

function resample(pts, step) {
  const out = [{ ...pts[0], s: 0 }];
  let s = 0, carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const L = Math.hypot(b.x - a.x, b.z - a.z);
    let t = step - carry;
    while (t <= L) {
      const f = t / L;
      out.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, s: s + t });
      t += step;
    }
    carry = L - (t - step);
    s += L;
  }
  const last = pts[pts.length - 1];
  const prev = out[out.length - 1];
  if (Math.hypot(last.x - prev.x, last.z - prev.z) > 0.5) out.push({ ...last, s });
  return out;
}

export function buildHole(course, index, pinCode = '', weather = null) {
  const spec = course.holes[index];
  const theme = THEMES[course.theme];
  const rand = mulberry32(hashSeed(course.seed, index));
  const pinRand = mulberry32(hashSeed(course.seed, index, 'pin', pinCode));
  const { par, len } = spec;
  const desert = course.theme === 'desert';
  const seaside = course.theme === 'seaside';
  const links = course.theme === 'links';

  // ---- Centerline ----
  const ang = range(rand, 0.42, 0.56);
  let ctrl;
  if (spec.turn) {
    // A designed routing: the line runs straight from the tee and turns by `deg` (+ = left) at
    // `s` yards, bending over `r` yards either side of the corner (small r = a sharp dogleg).
    // The smoothed line cuts its corners, so the segments are scaled until it measures `len`.
    const build = (k) => {
      const pts = [{ x: 0, z: 0 }];
      let x = 0, z = 0, hd = 0, s = 0;
      const go = (d) => { x += Math.sin(hd) * d; z += Math.cos(hd) * d; pts.push({ x, z }); };
      spec.turn.forEach(([ts, deg, r = 55], i) => {
        const next = spec.turn[i + 1]?.[0] ?? len;
        const rr = Math.min(r, (ts - s) * 0.9, (next - ts) * 0.45);
        go((ts - s - rr) * k);   // straight on to where the bend starts
        go(rr * k);              // the corner
        hd += deg * Math.PI / 180;
        go(rr * k);              // out of the bend on the new line
        s = ts + rr;
      });
      go(Math.max(10, (len - s) * k));
      return pts;
    };
    let k = 1;
    for (let it = 0; it < 4; it++) {
      ctrl = build(k);
      const Lt = resample(chaikin(ctrl, 4), 3);
      k *= len / Lt[Lt.length - 1].s;
    }
    ctrl = build(k);
  } else if (spec.shape === 'left' || spec.shape === 'right') {
    const dir = spec.shape === 'left' ? 1 : -1; // +x is the golfer's left
    const s1 = par === 5 ? len * 0.55 : Math.min(245, len * 0.62);
    const a = dir * ang;
    ctrl = [{ x: 0, z: 0 }, { x: 0, z: s1 }, { x: Math.sin(a) * (len - s1), z: s1 + Math.cos(a) * (len - s1) }];
  } else if (spec.shape === 's') {
    const d = rand() < 0.5 ? 1 : -1;
    const s1 = len * 0.4, s2 = len * 0.36;
    const a = d * ang * 0.85;
    const p1 = { x: 0, z: s1 };
    const p2 = { x: p1.x + Math.sin(a) * s2, z: p1.z + Math.cos(a) * s2 };
    const r = len - s1 - s2;
    ctrl = [{ x: 0, z: 0 }, p1, p2, { x: p2.x, z: p2.z + r }];
  } else {
    const a = range(rand, -0.08, 0.08);
    const w = range(rand, -8, 8);
    ctrl = [{ x: 0, z: 0 }, { x: w, z: len * 0.5 }, { x: Math.sin(a) * len, z: Math.cos(a) * len }];
  }
  const path = resample(chaikin(ctrl, 4), 3);
  const L = path[path.length - 1].s;
  const end = path[path.length - 1];
  const pre = path[Math.max(0, path.length - 6)];
  const endRot = Math.atan2(end.x - pre.x, end.z - pre.z); // heading at the green

  // ---- Widths ----
  // spec.fw: the fairway's full width, or a profile [[s, width], ...] (yards) so a fairway can
  // pinch at the landing zone or open out short of the green.
  const fwBase = par === 3 ? 26 : desert ? range(rand, 28, 34) : links ? range(rand, 34, 41) : range(rand, 32, 40);
  const fwPhase = rand() * 6.28;
  const fwProf = Array.isArray(spec.fw) ? spec.fw : null;
  const fwW = (s) => {
    if (!fwProf) return spec.fw ?? fwBase;
    if (s <= fwProf[0][0]) return fwProf[0][1];
    for (let i = 1; i < fwProf.length; i++) {
      const [s1, w1] = fwProf[i];
      if (s <= s1) { const [s0, w0] = fwProf[i - 1]; return lerp(w0, w1, smoothstep(s0, s1, s)); }
    }
    return fwProf[fwProf.length - 1][1];
  };
  const wob = spec.fw != null ? 0.08 : 0.14;
  const halfFw = (s) => (fwW(s) / 2) * (1 + wob * Math.sin(s / 45 + fwPhase));
  // Links: a short strip of rough, then wispy fescue out to the dunes.
  const roughW = spec.rough ?? (desert ? 7 : seaside ? 12 : links ? 8 : 15);
  const corridor = spec.cor ?? (desert ? 82 : links ? 80 : 74);

  // ---- Green ----
  // spec.green: { w: width across, d: depth along the line (yards), ang: turned this many
  // degrees off the line of play, raise: set up on a plateau, bowl: sunk in a ring of mounds,
  // style: 'tier' | 'spine' | 'plain', front: a false front (true / false) }.
  const gs = spec.green || {};
  const gScale = (par === 3 ? 0.85 : 1) * (links ? 1.12 : 1);
  const green = {
    x: end.x, z: end.z, rot: endRot + (gs.ang || 0) * Math.PI / 180,
    a: range(rand, 15, 19.5) * gScale, b: range(rand, 17.5, 23.5) * gScale,
  };
  if (gs.w) green.a = gs.w / 2;
  if (gs.d) green.b = gs.d / 2;
  // Greens tilt back-to-front (the high side away from the fairway), like real ones: on its
  // own the tilt lifts the back of a big green well over half a yard above its front.
  const tiltU = rand();
  // (small greens a little less, or the cup could find nowhere gentle to sit)
  const tiltMag = range(rand, 0.024, 0.03) * clamp(Math.min(green.a, green.b) / 17, 0.78, 1);
  const tiltDir = endRot + (tiltU - 0.5) * 1.5;
  green.tilt = { x: Math.sin(tiltDir) * tiltMag, z: Math.cos(tiltDir) * tiltMag };
  green.wob = rand() * 6.28;
  // Contours: every green gets big landforms you can see from the putting camera: broad swells
  // and hollows, often a tier or a spine, sometimes a false front. The whole shape (tilt
  // included) then rises and falls 1-2 yards on a big green, and is scaled so its steepest spot
  // lands at 6.3-7% (a ball still comes to rest up to ~7.4%). Pins go on gentle spots (below).
  // A separate RNG keeps the rest of the hole layout unchanged.
  const cRand = mulberry32(hashSeed(course.seed, index, 'contour', 2));
  green.features = [];
  // Green-local (across, along the line of play) to world offsets from the green's centre.
  const ca = Math.cos(green.rot), sa = Math.sin(green.rot);
  const toW = (across, along) => ({ x: across * ca + along * sa, z: -across * sa + along * ca });
  const nSwell = 2 + (cRand() < 0.6 ? 1 : 0);
  for (let i = 0; i < nSwell; i++) {
    const p = toW((cRand() * 2 - 1) * 0.6 * green.a, (cRand() * 2 - 1) * 0.6 * green.b);
    const sig = range(cRand, 7.5, 10.5) * (links ? 1.12 : 1);
    green.features.push({
      type: 'bump', x: p.x, z: p.z,
      amp: (i === 0 || cRand() < 0.55 ? 1 : -1) * range(cRand, 0.6, 0.9),
      sx: sig, sz: sig * range(cRand, 0.75, 1.3), rot: cRand() * Math.PI,
    });
  }
  // Smaller rolls on top: the humps and dips a few yards across that you see the grid lines
  // bend over from the putting camera.
  for (let i = 0; i < 3; i++) {
    const p = toW((cRand() * 2 - 1) * 0.7 * green.a, (cRand() * 2 - 1) * 0.7 * green.b);
    const sig = range(cRand, 3.8, 5);
    green.features.push({
      type: 'bump', x: p.x, z: p.z, amp: (cRand() < 0.5 ? 1 : -1) * range(cRand, 0.18, 0.3),
      sx: sig, sz: sig * range(cRand, 0.8, 1.25), rot: cRand() * Math.PI,
    });
  }
  // A ridge direction within ~35 degrees of the line of play, pointing to the back of the green.
  const backDir = (spread) => { const a = endRot + (cRand() - 0.5) * spread; return { dx: Math.sin(a), dz: Math.cos(a) }; };
  let style = cRand();
  if (gs.style) style = { tier: 0.2, spine: 0.5, plain: 0.9 }[gs.style] ?? style;
  if (style < 0.42) {
    // A tier: a curving step up to a back (or side) level.
    const d = cRand() < 0.75 ? backDir(1.2) : (() => { const a = endRot + (cRand() < 0.5 ? 1 : -1) * Math.PI / 2; return { dx: Math.sin(a), dz: Math.cos(a) }; })();
    green.features.push({ type: 'tier', ...d, off: range(cRand, -0.25, 0.3) * green.b, h: range(cRand, 0.5, 0.7), w: range(cRand, 5.5, 7.5), bend: range(cRand, -0.02, 0.02) });
  } else if (style < 0.66) {
    // A spine: a long, low ridge running through the green that kicks putts either way.
    const a = endRot + (cRand() - 0.5) * 2.2;
    green.features.push({ type: 'spine', dx: Math.cos(a), dz: -Math.sin(a), off: range(cRand, -3, 3), h: range(cRand, 0.4, 0.55), w: range(cRand, 4.5, 6) });
  }
  const ffRoll = cRand();
  if (gs.front ?? ffRoll < 0.35) {
    // A false front: the first few yards fall away toward the fairway; come up short and it rolls back off.
    const d = backDir(0.4);
    green.features.push({ type: 'tier', ...d, off: -green.b + range(cRand, 5, 6.5), h: range(cRand, 0.3, 0.4), w: range(cRand, 3.2, 4), bend: 0 });
  }
  green.scale = 1;
  green.pinFix = null;
  const fringe = { ...green, a: green.a + 2.5, b: green.b + 2.5 };

  /** The putting surface's own shape (green-local offsets lx, lz from its centre), without the base height. */
  function greenRelief(lx, lz) {
    let gh = green.tilt.x * lx + green.tilt.z * lz;
    let f = 0.07 * Math.sin(lx / 5.5 + green.wob) * Math.cos(lz / 6.5 - green.wob);
    for (const ft of green.features) {
      if (ft.type === 'bump') {
        const dx = lx - ft.x, dz = lz - ft.z;
        const c = Math.cos(ft.rot), s = Math.sin(ft.rot);
        const u = (dx * c - dz * s) / ft.sx, v = (dx * s + dz * c) / ft.sz;
        const e = u * u + v * v;
        if (e < 18) f += ft.amp * Math.exp(-0.5 * e);
      } else {
        const along = lx * ft.dz - lz * ft.dx;
        const u = lx * ft.dx + lz * ft.dz - ft.off + (ft.bend || 0) * along * along;
        if (ft.type === 'tier') f += ft.h * smoothstep(-ft.w, ft.w, u);
        else f += ft.h * Math.exp(-0.5 * (u / ft.w) ** 2);
      }
    }
    gh += f * green.scale;
    // The cup is cut on a gentle spot: round the pin the local lean is eased out (a compact
    // blend over 7 yards, so the green's shape is untouched elsewhere).
    const pf = green.pinFix;
    if (pf) {
      const dx = lx - pf.x, dz = lz - pf.z, r2 = (dx * dx + dz * dz) / (pf.R * pf.R);
      if (r2 < 1) gh -= (1 - r2) * (1 - r2) * (pf.gx * dx + pf.gz * dz + pf.hxx * dx * dx + pf.hxz * dx * dz + pf.hzz * dz * dz);
    }
    return gh;
  }
  const reliefGrad = (lx, lz, e = 0.25) => [
    (greenRelief(lx + e, lz) - greenRelief(lx - e, lz)) / (2 * e),
    (greenRelief(lx, lz + e) - greenRelief(lx, lz - e)) / (2 * e),
  ];
  // Scale the contours so the steepest spot on the putting surface hits the target slope.
  {
    const target = range(cRand, 0.07, 0.075);
    const c = Math.cos(green.rot), s = Math.sin(green.rot);
    const pts = [];
    for (let u = -1; u <= 1.001; u += 0.04) for (let v = -1; v <= 1.001; v += 0.04) {
      if (u * u + v * v > 1) continue;
      // Ellipse-local (u*a, v*b) back to world offsets (inverse of ellipseQ's rotation).
      const ex = u * green.a, ez = v * green.b;
      pts.push([ex * c + ez * s, -ex * s + ez * c]);
    }
    const maxSlope = () => {
      let m = 0;
      for (const [x, z] of pts) { const [gx, gz] = reliefGrad(x, z); m = Math.max(m, Math.hypot(gx, gz)); }
      return m;
    };
    // The tilt alone may be a good part of the slope; bisect the contour scale. On a small or
    // shallow green that can leave the surface too flat to read (under ~0.9 yards of rise and
    // fall): then tip it a little more and scale again.
    const rise = () => {
      let a = Infinity, b = -Infinity;
      for (const [x, z] of pts) { const y = greenRelief(x, z); a = Math.min(a, y); b = Math.max(b, y); }
      return b - a;
    };
    for (let pass = 0; pass < 5; pass++) {
      let lo = 0.2, hi = 3;
      for (let k = 0; k < 18; k++) {
        green.scale = (lo + hi) / 2;
        if (maxSlope() > target) hi = green.scale; else lo = green.scale;
      }
      green.scale = lo;
      if (rise() >= 0.9) break;
      green.tilt.x *= 1.22; green.tilt.z *= 1.22;
    }
  }

  // Fairway runs: spec.runs [[s0, s1], ...] in yards from the tee (s1 null = up to the green),
  // so a fairway can start beyond a carry, or stop at a hazard and pick up again past it.
  // Between runs is rough, or waste (spec.gap 'waste', the desert's default).
  const gFront = L - green.b + 2;
  const runs = spec.runs
    ? spec.runs.map(([a, b]) => [a, b == null ? gFront : Math.min(b, gFront)])
    : [[par === 3 ? L - green.b - 32 : desert ? 115 : 32, gFront]];
  const fwStart = runs[0][0];
  const fwEnd = runs[runs.length - 1][1];
  const onFw = (s) => { for (const r of runs) if (s >= r[0] && s <= r[1]) return true; return false; };
  const gapWaste = (spec.gap ?? (desert ? 'waste' : 'rough')) === 'waste';

  // ---- Pin ----
  // Candidates come in random order (from the round code). Round each one the local lean is
  // set to a real, readable break (pinFix: the mean slope over the 3 yards round the cup is
  // brought to `lean`, 1.6-2.8% like a tour pin, blended back to the green's own shape over
  // 8.5 yards); the first that then sits on an even spot (3 yards round the cup no steeper than
  // lean + 1.2%) without steepening the green round it past 7.4% wins, else the best of the rest.
  // (The cup used to sit on a dead-flat spot, so putts inside ~25 ft hardly broke at all.)
  const lean = range(pinRand, 0.016, 0.028);
  const pin = { x: green.x, z: green.z };
  {
    const gc = Math.cos(-green.rot), gs = Math.sin(-green.rot);
    const slopeAt = (x, z) => { const [gx, gz] = reliefGrad(x, z); return Math.hypot(gx, gz); };
    const fixFor = (lx, lz) => {
      green.pinFix = null;
      let gx = 0, gz = 0;
      for (let k = 0; k < 17; k++) {
        const r = k === 0 ? 0 : k <= 8 ? 1.5 : 3, an = (k / 8) * Math.PI * 2 + (k > 8 ? 0.39 : 0);
        const g = reliefGrad(lx + Math.cos(an) * r, lz + Math.sin(an) * r);
        gx += g[0] / 17; gz += g[1] / 17;
      }
      // Keep `lean` of it, downhill the way the ground already falls there (or the green's
      // tilt, if the spot is flat).
      let m = Math.hypot(gx, gz), ux = gx / (m || 1), uz = gz / (m || 1);
      if (m < 0.004) { const tm = Math.hypot(green.tilt.x, green.tilt.z) || 1; ux = green.tilt.x / tm; uz = green.tilt.z / tm; }
      gx -= ux * lean; gz -= uz * lean;
      // ...and the way it curves there (half the second derivatives), eased out with it.
      const e = 1.5, gxp = reliefGrad(lx + e, lz), gxm = reliefGrad(lx - e, lz), gzp = reliefGrad(lx, lz + e), gzm = reliefGrad(lx, lz - e);
      const hxx = (gxp[0] - gxm[0]) / (2 * e), hzz = (gzp[1] - gzm[1]) / (2 * e);
      const hxz = ((gxp[1] - gxm[1]) / (2 * e) + (gzp[0] - gzm[0]) / (2 * e)) / 2;
      return { x: lx, z: lz, R: 8.5, gx, gz, hxx: hxx * 0.3, hxz: hxz * 0.6, hzz: hzz * 0.3 };
    };
    const judge = (lx, lz) => {
      let cup = 0, zone = 0;
      cup = slopeAt(lx, lz);
      for (const r of [1, 2, 3]) for (let k = 0; k < 14; k++) {
        const an = (k / 14) * Math.PI * 2 + r;
        cup = Math.max(cup, slopeAt(lx + Math.cos(an) * r, lz + Math.sin(an) * r));
      }
      for (let r = 2.5; r < 9; r += 0.5) for (let k = 0; k < 20; k++) {
        const an = (k / 20) * Math.PI * 2 + r, x = lx + Math.cos(an) * r, z = lz + Math.sin(an) * r;
        if (ellipseQ(green, green.x + x, green.z + z) < 0.97) zone = Math.max(zone, slopeAt(x, z));
      }
      return { cup, zone };
    };
    let best = null, bestS = Infinity;
    for (let i = 0; i < 48; i++) {
      const pr = Math.sqrt(pinRand()) * 0.66, pa = pinRand() * Math.PI * 2;
      const plx = Math.cos(pa) * pr * green.a, plz = Math.sin(pa) * pr * green.b;
      const c = { x: green.x + plx * gc - plz * gs, z: green.z + plx * gs + plz * gc };
      if (ellipseIn(green, c.x, c.z) < 3.5) continue;
      const lx = c.x - green.x, lz = c.z - green.z;
      const fix = fixFor(lx, lz);
      green.pinFix = fix;
      const { cup, zone } = judge(lx, lz);
      const score = Math.max(0, cup - lean - 0.012) * 3 + Math.max(0, zone - 0.073) * 3;
      if (score < bestS) { bestS = score; best = { c, fix, zone }; }
      if (score === 0) break;
    }
    pin.x = best.c.x; pin.z = best.c.z;
    green.pinFix = best.fix;
    // On a small, steep green the easing could steepen the ground round the cup too much:
    // then ease out only part of the lean (the cup sits on a slightly steeper spot instead).
    if (best.fix && best.zone > 0.074) {
      const full = { ...best.fix };
      let lo = 0, hi = 1;
      for (let k = 0; k < 10; k++) {
        const f = (lo + hi) / 2;
        green.pinFix = { ...full, gx: full.gx * f, gz: full.gz * f, hxx: full.hxx * f, hxz: full.hxz * f, hzz: full.hzz * f };
        if (judge(full.x, full.z).zone > 0.074) hi = f; else lo = f;
      }
      green.pinFix = { ...full, gx: full.gx * lo, gz: full.gz * lo, hxx: full.hxx * lo, hxz: full.hxz * lo, hzz: full.hzz * lo };
    }
  }

  // Point along the path at arc length s, with heading.
  function at(s) {
    s = clamp(s, 0, L);
    let i = Math.min(path.length - 2, Math.floor(s / 3));
    while (i > 0 && path[i].s > s) i--;
    while (i < path.length - 2 && path[i + 1].s < s) i++;
    const a = path[i], b = path[i + 1];
    const f = clamp((s - a.s) / Math.max(1e-6, b.s - a.s), 0, 1);
    const hx = b.x - a.x, hz = b.z - a.z, hl = Math.hypot(hx, hz) || 1;
    return { x: a.x + hx * f, z: a.z + hz * f, dx: hx / hl, dz: hz / hl };
  }
  // Left of heading (dx,dz). The golfer's right of +z is -x, so left of (0,1) is (+1,0).
  const leftOf = (p) => ({ x: p.dz, z: -p.dx });

  // ---- Path query ----
  const segs = path.length - 1;
  const res = { d: 0, s: 0, lat: 0 };
  function pathInfo(x, z) {
    let best = Infinity, bs = 0, blat = 0, perp = -1;
    for (let i = 0; i < segs; i++) {
      const a = path[i], b = path[i + 1];
      const ex = b.x - a.x, ez = b.z - a.z;
      const l2 = ex * ex + ez * ez;
      let t = ((x - a.x) * ex + (z - a.z) * ez) / l2;
      // Off either end of the hole the lateral offset is taken from the line carried straight
      // on, so the coast runs on past the green (and behind the tee) instead of curling round
      // and cutting a straight cliff across the ground behind it.
      const off = (i === 0 && t < 0) || (i === segs - 1 && t > 1);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = a.x + ex * t, pz = a.z + ez * t;
      const d2 = (x - px) ** 2 + (z - pz) ** 2;
      if (d2 < best) {
        best = d2; bs = a.s + (b.s - a.s) * t;
        const cr = ex * (z - a.z) - ez * (x - a.x);
        // left is positive
        blat = cr < 0 ? 1 : -1;
        perp = off ? Math.abs(cr) / Math.sqrt(l2) : -1;
      }
    }
    res.d = Math.sqrt(best); res.s = bs; res.lat = blat * (perp >= 0 ? perp : res.d);
    return res;
  }

  // ---- Hazards ----
  const bunkers = [];
  const waters = [];
  let island = null;

  // Designed features (spec.haz). Each sits on the hole's line: `s` yards from the tee or `e`
  // yards from the green's centre (negative = short of it, positive = past it), `o` yards to
  // the left (+) or right (-) of the line; `a` is its half-width across the line, `b` its
  // half-length along it, `r` turns it (degrees). Kinds:
  //   pond   water;  sea  an inlet of the ocean (open to the sea, cliffs round it)
  //   bunker sand (a pot bunker on links);  waste  sandy waste ground, `depth` sinks it into a
  //   wash or canyon, `rocks` scatters that many rocks and cacti in it
  //   pad    an extra patch of fairway (a second, riskier fairway; a desert landing area)
  //   tree   a lone specimen tree (`kind`, `sc` scale) standing in the line of play
  const DEG = Math.PI / 180;
  function atX(s) {
    if (s >= 0 && s <= L) return at(s);
    const p = at(s < 0 ? 0 : L), d = s < 0 ? s : s - L;
    return { x: p.x + p.dx * d, z: p.z + p.dz * d, dx: p.dx, dz: p.dz };
  }
  function place(f) {
    const p = atX(f.e != null ? L + f.e : f.s), l = leftOf(p), o = f.o || 0;
    return { x: p.x + l.x * o, z: p.z + l.z * o, rot: Math.atan2(p.dx, p.dz) + (f.r || 0) * DEG };
  }
  const pads = [], wastes = [], specimens = [], hazBunkers = [];
  for (const f of spec.haz || []) {
    const q = place(f);
    const e = { x: q.x, z: q.z, rot: q.rot, a: f.a ?? 10, b: f.b ?? 10 };
    if (f.k === 'pond' || f.k === 'sea') waters.push({ ...e, sea: f.k === 'sea' && !!spec.ocean, bank: f.k === 'sea' ? 1.3 : 0.55 });
    else if (f.k === 'pad') pads.push(e);
    else if (f.k === 'waste') wastes.push({ ...e, depth: f.depth || 0, rocks: f.rocks || 0 });
    else if (f.k === 'bunker') hazBunkers.push(e);
    else if (f.k === 'tree') specimens.push({ x: q.x, z: q.z, kind: f.kind, sc: f.sc || 1.2 });
  }
  /** pathInfo plus `e`: the distance from the line counting extra fairway pads as part of it. */
  function lat(x, z) {
    const pi = pathInfo(x, z);
    let e = pi.d;
    if (pads.length) {
      const hw = halfFw(pi.s);
      for (const p of pads) { const o = hw + ellipseOut(p, x, z); if (o < e) e = o; }
    }
    pi.e = e;
    return pi;
  }
  const inPad = (x, z) => { for (const p of pads) if (ellipseQ(p, x, z) < 1) return true; return false; };
  const wasteQ = (x, z) => { let q = Infinity; for (const w of wastes) q = Math.min(q, ellipseQ(w, x, z)); return q; };

  // A burn (links): a narrow, meandering creek right across the hole, out into the dunes on
  // either side. A polyline with a width at each point (tapering to nothing at its ends); the
  // channel is carved analytically (burnCarve) and drawn by its own fine mesh.
  let burn = null;
  if (spec.water === 'burn') {
    const s0 = spec.burnGap != null ? L - green.b - spec.burnGap : L * spec.burn;
    const p0 = at(s0), l0 = leftOf(p0);
    const near = spec.burnGap != null;
    const A1 = near ? range(rand, 2.5, 3.5) : range(rand, 4.5, 7), lam = range(rand, 11, 15), ph = rand() * 6.28;
    const A2 = A1 * 0.35, lam2 = lam * 0.43, ph2 = rand() * 6.28;
    const W = range(rand, 2.1, 2.5);
    const m0 = A1 * Math.sin(ph) + A2 * Math.sin(ph2);
    const pt = (t) => {
      const m = A1 * Math.sin(t / lam + ph) + A2 * Math.sin(t / lam2 + ph2) - m0;
      return { x: p0.x + l0.x * t + p0.dx * m, z: p0.z + l0.z * t + p0.dz * m };
    };
    // Run out each way until well into the dunes, stopping short of the green, the tee or
    // another part of the hole.
    const ok = (q) => {
      const pi = pathInfo(q.x, q.z);
      if (pi.d > corridor + 26) return false;
      if (pi.d < halfFw(pi.s) + roughW + 12 && Math.abs(pi.s - s0) > 30) return false;
      for (const w of waters) if (ellipseQ(w, q.x, q.z) < 1.5) return false;
      return ellipseOut(green, q.x, q.z) > 24 && Math.hypot(q.x, q.z) > 30;
    };
    const reach = [];
    for (const sg of [1, -1]) { let t = 0; while (t < 300 && ok(pt(sg * (t + 2)))) t += 2; reach.push(t); }
    const tA = -reach[1], tB = reach[0];
    const pts = [];
    for (let t = tA; t <= tB + 1e-6; t += 1.25) {
      const q = pt(t);
      q.w = W * smoothstep(0, 16, Math.min(t - tA, tB - t)) * (0.92 + 0.08 * Math.sin(t / 6.5 + ph2));
      pts.push(q);
    }
    burn = { pts, W, s: s0, level: null };
    // Segments bucketed on an 8-yard grid for quick distance queries.
    const C = 8, cells = new Map();
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const key = `${Math.floor((a.x + b.x) / 2 / C)},${Math.floor((a.z + b.z) / 2 / C)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(i);
    }
    burn.cells = cells; burn.C = C;
  }
  const _bi = { d: Infinity, w: 0, t: 0 };
  /** Distance to the burn's line within `r` yards (else Infinity), and its width there. */
  function burnNear(x, z, r) {
    _bi.d = Infinity; _bi.w = 0;
    if (!burn) return _bi;
    const { pts, cells, C } = burn;
    const n = Math.ceil((r + 1) / C);
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    let best = r * r;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const l = cells.get(`${cx + i},${cz + j}`);
      if (!l) continue;
      for (const k of l) {
        const a = pts[k], b = pts[k + 1];
        const ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
        const t = clamp(((x - a.x) * ex + (z - a.z) * ez) / l2, 0, 1);
        const d2 = (x - a.x - ex * t) ** 2 + (z - a.z - ez * t) ** 2;
        if (d2 < best) { best = d2; _bi.d = Math.sqrt(d2); _bi.w = a.w + (b.w - a.w) * t; }
      }
    }
    return _bi;
  }
  // Pot bunkers (links) must keep clear of each other's fine meshes, the burn and the green.
  const potOk = (bk) => {
    const R = patchR(bk);
    for (const o of bunkers) {
      const Ro = patchR(o);
      if (Math.abs(o.x - bk.x) < R + Ro + 0.5 && Math.abs(o.z - bk.z) < R + Ro + 0.5) return false;
    }
    if (burn && burnNear(bk.x, bk.z, R * 1.5 + 8).d < R * 1.5 + 7) return false;
    return Math.hypot(bk.x, bk.z) > 40;
  };

  // Greenside bunkers: spec.gb lists them by where they sit round the green, in degrees
  // (0 = behind it, 180 = short of it, + = left), each a number or [deg, length, depth]
  // scales; without it, a random few. A bunker's near edge sits just off the fringe.
  const gbList = spec.gb ? spec.gb.map((g) => (Array.isArray(g) ? g : [g])) : null;
  const gAngles = shuffle(rand, [2.4, -2.4, 1.6, -1.6, 0.4, -0.5, 3.14]);
  const nGreenside = gbList ? gbList.length : Math.min(spec.bunkers || 0, par === 3 ? (links ? 4 : 3) : links ? 3 : 2);
  const clearOfFringe = (bk, m) => {
    for (let k = 0; k < 24; k++) {
      const t = (k / 24) * Math.PI * 2, c = Math.cos(bk.rot), sn = Math.sin(bk.rot);
      const lx = Math.cos(t) * bk.a * 1.12, lz = Math.sin(t) * bk.b * 1.12;
      if (ellipseOut(fringe, bk.x + lx * c + lz * sn, bk.z - lx * sn + lz * c) < m) return false;
    }
    return true;
  };
  for (let i = 0; i < nGreenside; i++) {
    const [gd, gl = 1, gdp = 1] = gbList ? gbList[i] : [gAngles[i] * 180 / Math.PI];
    const a = gd * DEG + endRot; // angle from green center, 0 = beyond the green
    const ux = Math.sin(a), uz = Math.cos(a);
    // Radius of the green ellipse in this direction (approximate).
    const la = a - green.rot;
    const rad = 1 / Math.hypot(Math.sin(la) / green.a, Math.cos(la) / green.b);
    let bk;
    if (links) {
      // A deep, round pot bunker with its steep, stacked-turf face toward the green.
      const gap = rand(), r = range(rand, 2.9, 3.9) * gl, rb = r * range(rand, 0.85, 1);
      const off = rad + 2.5 + 1.6 + r + gap * 2;
      bk = { x: green.x + ux * off, z: green.z + uz * off, a: r, b: rb, rot: a, pot: true, fx: -ux, fz: -uz };
    } else {
      const gap = rand(), ba = range(rand, 6, 9) * gl, bb = range(rand, 3.5, 5) * gdp;
      const off = rad + 2.5 + 1.8 + bb + gap * 1.5;
      bk = { x: green.x + ux * off, z: green.z + uz * off, a: ba, b: bb, rot: a };
    }
    // On a long or angled green the radius is only approximate: push it out until clear.
    for (let k = 0; k < 30 && !clearOfFringe(bk, links ? 1.4 : 1.6); k++) { bk.x += ux * 0.5; bk.z += uz * 0.5; }
    if (!links || potOk(bk)) bunkers.push(bk);
  }
  // Designed bunkers (spec.haz): cross bunkers, centreline bunkers, pots in the line.
  for (const e of hazBunkers) {
    if (links) {
      // (nudged a little along the line if it would crowd another pot's mesh or the burn)
      const r = Math.min(e.a, e.b, 4.2), fx = Math.sin(e.rot), fz = Math.cos(e.rot);
      for (const n of [0, 2.5, -2.5, 5, -5, 7.5]) {
        const bk = { x: e.x + fx * n, z: e.z + fz * n, a: r, b: r * 0.92, rot: e.rot, pot: true, fx, fz };
        if (potOk(bk)) { bunkers.push(bk); break; }
      }
    } else bunkers.push({ x: e.x, z: e.z, a: e.a, b: e.b, rot: e.rot });
  }
  // Fairway bunkers (spec.fb of them, placed at random in the driving zone).
  const nFw = spec.fb ?? (gbList ? 0 : Math.max(0, (spec.bunkers || 0) - nGreenside));
  if (links && par !== 3) {
    // Pot bunkers out in the driving zone and short of the green, some right in the fairway.
    for (let i = 0, k = 0; i < nFw && k < 40; k++) {
      const s = clamp(range(rand, 175, 255) + i * 42 + range(rand, -12, 12), 110, L - 55);
      const p = at(s), l = leftOf(p);
      const off = (rand() < 0.5 ? 1 : -1) * halfFw(s) * range(rand, -0.3, 1.05);
      const r = range(rand, 2.9, 3.8);
      const bk = { x: p.x + l.x * off, z: p.z + l.z * off, a: r, b: r * range(rand, 0.85, 1), rot: Math.atan2(p.dx, p.dz), pot: true, fx: p.dx, fz: p.dz };
      if (ellipseOut(green, bk.x, bk.z) < 16 || !potOk(bk)) continue;
      bunkers.push(bk); i++;
    }
  }
  for (let i = 0; i < nFw && !links && par !== 3; i++) {
    const s = clamp(range(rand, 205, 265) + i * 45, 120, L - 70);
    const p = at(s), l = leftOf(p);
    const side = rand() < 0.5 ? 1 : -1;
    const off = side * (halfFw(s) + range(rand, -1, 4));
    bunkers.push({ x: p.x + l.x * off, z: p.z + l.z * off, a: range(rand, 4.5, 6.5), b: range(rand, 10, 15), rot: Math.atan2(p.dx, p.dz) });
  }
  // Nearest the green first: the green's mesh is cut round the first few bunker patches.
  bunkers.sort((p, q) => ellipseOut(green, p.x, p.z) - ellipseOut(green, q.x, q.z));

  if (spec.water === 'front') {
    const s = L - green.b - range(rand, 13, 17);
    const p = at(s);
    waters.push({ x: p.x, z: p.z, a: range(rand, 26, 34), b: range(rand, 7, 9), rot: Math.atan2(p.dx, p.dz), bank: 0.55 });
  } else if (spec.water === 'left' || spec.water === 'right') {
    const s = L * range(rand, 0.5, 0.62);
    const p = at(s), l = leftOf(p);
    const side = spec.water === 'left' ? 1 : -1;
    const off = side * (halfFw(s) + 18);
    waters.push({ x: p.x + l.x * off, z: p.z + l.z * off, a: 13, b: L * 0.2, rot: Math.atan2(p.dx, p.dz), bank: 0.55 });
  } else if (spec.water === 'cross') {
    const s = L * range(rand, 0.48, 0.56);
    const p = at(s);
    waters.push({ x: p.x, z: p.z, a: 55, b: 11, rot: Math.atan2(p.dx, p.dz), bank: 0.55 });
  } else if (spec.water === 'island') {
    island = { x: green.x, z: green.z, r: Math.max(green.a, green.b) + 26 };
  }

  // spec.sea: how far the shore lies from the line (yards): a number, or [[f, d], ...] along
  // the hole (f = fraction of its length) so the coast can swing in round a cliff-top green.
  // spec.cliff: how steeply the land drops to the sea (0.25 a sloping beach, ~1 sheer cliffs).
  const seaProf = Array.isArray(spec.sea) ? spec.sea : null;
  const ocean = spec.ocean ? {
    side: spec.ocean === 'left' ? 1 : -1,
    dist: seaProf ? Math.min(...seaProf.map((q) => q[1])) : (spec.sea ?? 46),
    cliff: spec.cliff ?? 0.25,
    at: (s) => (seaProf ? interp(seaProf, s / L) : spec.sea ?? 46),
  } : null;

  // ---- Bounds ----
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of path) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
  }
  const M = corridor + 55;
  const bounds = { minX: minX - M, maxX: maxX + M, minZ: minZ - 70, maxZ: maxZ + M };

  // ---- Height field ----
  const A = theme.hills;
  const f = Array.from({ length: 8 }, () => rand());
  function base(x, z) {
    return A * (0.55 * Math.sin(x / (38 + f[0] * 30) + f[1] * 6) * Math.sin(z / (45 + f[2] * 35) + f[3] * 6)
      + 0.3 * Math.sin((x * (0.6 + f[4]) + z) / (70 + f[5] * 40) + f[6] * 6)
      + 0.15 * Math.sin(z / 23 + f[7] * 6) * Math.cos(x / 31));
  }
  const seaLevel = -3.2;
  // spec.elev: the lie of the land along the hole, [[f, h], ...] (f = fraction of its length,
  // h = yards up or down): uphill and downhill holes, a valley or a ridge in between.
  // spec.teeUp: the tee box built up on a platform; green.raise / green.bowl: see preGreen.
  const prof = (s) => (spec.elev ? interp(spec.elev, s / L) : 0);
  let profMean = 0;
  for (let k = 0; k <= 10; k++) profMean += prof((L * k) / 10) / 11;
  const teeUp = spec.teeUp || 0, gRaise = gs.raise || 0, gBowl = gs.bowl || 0;
  const farH = ocean ? seaLevel - 2.5 : (desert ? 9 : 6.5) + profMean;
  const greenH = base(green.x, green.z) * 0.35 + 0.7 + prof(L) + gRaise;
  const teeH = base(0, 0) * 0.35 + 0.5 + prof(0) + teeUp;
  if (burn) {
    // The burn's water sits a little below the lowest ground along its line (see preGreen).
    let lo = Infinity;
    for (const q of burn.pts) lo = Math.min(lo, preGreen(q.x, q.z));
    burn.level = lo - 0.3;
  }
  if (island) island.level = greenH - 2.2;

  const greenBlend = (x, z) => 1 - smoothstep(0, 10, ellipseOut(green, x, z));
  const greenAt = (x, z) => greenH + greenRelief(x - green.x, z - green.z);
  // The green's surroundings, out to where it has blended back into the ground (10 yards
  // past its edge): the fine green mesh covers all of this.
  const gm = 1 + 10 / Math.min(green.a, green.b);
  const apron = { x: green.x, z: green.z, rot: green.rot, a: green.a * gm, b: green.b * gm };
  // Each pond sits a little below the lowest ground round its edge; ponds that touch share one
  // level. An inlet of the sea is at sea level.
  for (const w of waters) {
    if (w.sea) { w.level = seaLevel; continue; }
    let lo = Infinity;
    for (let k = 0; k < 32; k++) {
      const t = (k / 32) * Math.PI * 2, c = Math.cos(w.rot), sn = Math.sin(w.rot);
      const lx = Math.cos(t) * w.a * 1.06, lz = Math.sin(t) * w.b * 1.06;
      const x = w.x + lx * c + lz * sn, z = w.z - lx * sn + lz * c;
      const pre = preGreen(x, z), gw = greenBlend(x, z);
      lo = Math.min(lo, gw > 0 ? lerp(pre, greenAt(x, z), gw) : pre);
    }
    w.level = lo - 0.45;
  }
  for (let it = 0; it < 3; it++) for (const w of waters) for (const v of waters) {
    if (w === v || w.sea || v.sea) continue;
    if (Math.hypot(w.x - v.x, w.z - v.z) < Math.max(w.a, w.b) + Math.max(v.a, v.b)) w.level = v.level = Math.min(w.level, v.level);
  }

  /** Ground height before the green is blended in. */
  function preGreen(x, z) {
    const pi = lat(x, z);
    const hw = halfFw(pi.s), d = pi.e;
    let h = base(x, z) * lerp(0.35, 1, smoothstep(hw, hw + 35, d));
    // Framing mounds along the corridor edges.
    h += (desert ? 7 : 4.5) * smoothstep(corridor - 30, corridor + 15, d);
    if (links) {
      // Links ground: humps and hollows everywhere (gentler on the fairway), wild dunes behind.
      const du = 0.62 * Math.sin(x / 15.5 + f[1] * 9) * Math.sin(z / 19 + f[3] * 9)
        + 0.38 * Math.sin((x * 0.8 - z * 0.6) / 11 + f[5] * 9) * Math.cos((x * 0.5 + z) / 23 + f[6] * 9);
      h += du * lerp(1.1, 2.6, smoothstep(hw - 2, hw + 26, d));
      h += 2.4 * smoothstep(corridor - 40, corridor + 10, d) * (0.6 + 0.4 * Math.sin(x / 9 + z / 13 + f[2] * 6));
    }
    h += prof(pi.s);
    // Washes and canyons: the waste ground sinks into a dry bed with sloping sides.
    for (const w of wastes) {
      if (!w.depth) continue;
      const q = ellipseQ(w, x, z);
      if (q < 1.25) h -= w.depth * (1 - smoothstep(0.45, 1.2, q));
    }
    if (gRaise || gBowl) {
      // A plateau green stands up on its own pad; a punchbowl sits in a ring of mounds.
      const o = ellipseOut(green, x, z);
      if (gRaise) h += gRaise * (1 - smoothstep(1, 6 + 2.5 * gRaise, o));
      if (gBowl) h += gBowl * smoothstep(3, 9, o) * (1 - smoothstep(14, 28, o));
    }
    if (ocean && pi.lat * ocean.side > 0) {
      const lat = pi.lat * ocean.side, od = ocean.at(pi.s);
      h = lerp(h, seaLevel - 2.2, smoothstep(od - 10, od + 8, lat));
      // The beach (or cliff) always runs down to the sea right where the water hazard starts:
      // no dry land standing in the sea, no water-coloured bank above it.
      h = Math.min(h, Math.max(seaLevel - 2.4, seaLevel + (od + 2 - lat) * ocean.cliff));
    }
    if (burn && burn.level != null) {
      // The burn runs along the floor of a shallow valley, flat for a yard or so either side.
      const bi = burnNear(x, z, 26);
      if (bi.d < 26) h = lerp(burn.level + 0.3, h, smoothstep(bi.w + 1.5, bi.w + 24, bi.d));
    }
    // Tee box.
    const tw = 1 - smoothstep(0, 6 + teeUp * 2.5, Math.max(Math.abs(x) - 5, Math.abs(z) - 6, 0));
    return lerp(h, teeH, tw);
  }
  /** Water beds, the island's moat and the map's edge, applied after the green. */
  function postGreen(x, z, h) {
    for (const w of waters) {
      // The shore meets the water's level right at the hazard's edge (no painted water up on
      // dry land), the bed shelves down inside it and the bank climbs away outside: gently
      // round a pond, as a cliff round an inlet of the sea.
      const R = Math.max(w.a, w.b) + 30;
      if (Math.abs(x - w.x) > R || Math.abs(z - w.z) > R) continue;
      const q = ellipseQ(w, x, z);
      // (A sea inlet's cliffs stand back behind a narrow shelf, and its bed drops away at once,
      // so the coarse ground mesh can't lift its edge above the sea.)
      if (q < 1) h = Math.min(h, w.level - 0.12 - (w.sea ? Math.min(1.6, 0.4 + ellipseIn(w, x, z) * 1.5) : Math.min(1.3, ellipseIn(w, x, z) * 0.45)));
      else if (w.sea) h = Math.min(h, w.level + 0.06 + Math.max(0, Math.hypot(x - w.x, z - w.z) * (1 - 1 / q) - 2.2) * w.bank);
      else h = Math.min(h, w.level - 0.12 + Math.hypot(x - w.x, z - w.z) * (1 - 1 / q) * w.bank);
    }
    if (island) {
      const qd = Math.hypot(x - island.x, z - island.z) / island.r;
      const outG = ellipseOut(green, x, z);
      const w = (1 - smoothstep(0.85, 1.08, qd)) * smoothstep(3, 6, outG);
      if (w > 0) h = lerp(h, island.level - 1.4, w);
    }
    // Blend to a constant height at the map edges so the far plane meets it.
    const de = Math.min(x - bounds.minX, bounds.maxX - x, z - bounds.minZ, bounds.maxZ - z);
    return lerp(h, farH, 1 - smoothstep(0, 30, de));
  }
  function rawHeight(x, z) {
    const gw = greenBlend(x, z);
    return postGreen(x, z, gw > 0 ? lerp(preGreen(x, z), greenAt(x, z), gw) : preGreen(x, z));
  }

  const nx = Math.ceil((bounds.maxX - bounds.minX) / GRID) + 1;
  const nz = Math.ceil((bounds.maxZ - bounds.minZ) / GRID) + 1;
  const heights = new Float32Array(nx * nz);
  // Around the green, also keep the ground as it was before the green went in, so the green
  // can be blended into it exactly (see height()).
  const aBox = Math.max(apron.a, apron.b) + 1;
  const plain = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    const z = bounds.minZ + j * GRID;
    for (let i = 0; i < nx; i++) {
      const x = bounds.minX + i * GRID, k = j * nx + i;
      if (Math.abs(x - green.x) < aBox + GRID * 2 && Math.abs(z - green.z) < aBox + GRID * 2) {
        plain[k] = preGreen(x, z);
        const gw = greenBlend(x, z);
        heights[k] = postGreen(x, z, gw > 0 ? lerp(plain[k], greenAt(x, z), gw) : plain[k]);
      } else heights[k] = rawHeight(x, z);
    }
  }

  // Bunkers are carved analytically on top of the heightfield (the grid is too coarse to show
  // them): a sand floor, steep faces and a little raised lip, drawn by their own fine meshes.
  const BUNKER_D = 0.55, POT_D = 0.95;
  function bunkerCarve(x, z) {
    let c = 0;
    for (const bk of bunkers) {
      const R = Math.max(bk.a, bk.b) * 1.3 + 1;
      if (Math.abs(x - bk.x) > R || Math.abs(z - bk.z) > R) continue;
      const q = ellipseQ(bk, x, z);
      if (q > 1.3) continue;
      let bowl, lip;
      if (bk.pot) {
        // Pot bunker: a deep, flat floor; a sheer revetted face on the side toward the target
        // and a gentler slope in on the other side.
        const dx = x - bk.x, dz = z - bk.z, dl = Math.hypot(dx, dz) || 1;
        const tf = (dx * bk.fx + dz * bk.fz) / dl;
        const q0 = lerp(0.45, 0.82, smoothstep(-0.3, 0.55, tf));
        bowl = -POT_D * (1 - smoothstep(q0, 1.0, q)) - 0.08 * Math.max(0, 1 - q * q);
        lip = 0.08 * Math.exp(-(((q - 1.05) / 0.06) ** 2)) * smoothstep(-0.3, 0.5, tf);
      } else {
        bowl = -BUNKER_D * (1 - smoothstep(0.6, 1.0, q)) - 0.12 * Math.max(0, 1 - q * q);
        lip = 0.13 * Math.exp(-(((q - 1.07) / 0.075) ** 2));
      }
      // Never cut into the putting surface.
      c += (bowl + lip) * smoothstep(0.3, 3.5, ellipseOut(green, x, z));
    }
    return c;
  }
  // The burn's channel: steep banks from the valley floor down to a bed well below the water,
  // crossing the water's level exactly at its edge (d = w, where surface() says WATER).
  function burnCarve(x, z) {
    if (!burn) return 0;
    const bi = burnNear(x, z, 3.5);
    if (bi.d >= bi.w + BURN_OUT) return 0;
    return -BURN_D * (1 - smoothstep(bi.w - 1.3, bi.w + BURN_OUT, bi.d));
  }

  // Height on the same triangles the terrain mesh draws (split along the i+1,j / i,j+1
  // diagonal), so the ball always sits exactly on the visible ground, never under it.
  // On and around the green the 2.5-yard grid is too coarse for putting contours (slopes would
  // come out as flat facets), so there the exact surface replaces the grid's straight-line
  // version of it: smooth slopes for the physics, the green's own fine mesh and the read.
  function triAt(a, x, z) {
    let fx = (x - bounds.minX) / GRID, fz = (z - bounds.minZ) / GRID;
    fx = clamp(fx, 0, nx - 1.001); fz = clamp(fz, 0, nz - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz);
    const tx = fx - i, tz = fz - j;
    const k = j * nx + i;
    return tx + tz <= 1 ? a[k] + (a[k + 1] - a[k]) * tx + (a[k + nx] - a[k]) * tz
      : a[k + nx + 1] + (a[k + nx] - a[k + nx + 1]) * (1 - tx) + (a[k + 1] - a[k + nx + 1]) * (1 - tz);
  }
  function height(x, z) {
    let h = triAt(heights, x, z);
    const lx = x - green.x, lz = z - green.z;
    if (lx * lx + lz * lz < aBox * aBox) {
      // The exact green, blended into the ground around it, faded back to the plain grid
      // before the edge of the green's fine mesh.
      const w = 1 - smoothstep(0.78, 0.92, ellipseQ(apron, x, z));
      if (w > 0) {
        const gw = greenBlend(x, z);
        const pre = triAt(plain, x, z);
        const exact = postGreen(x, z, gw > 0 ? lerp(pre, greenAt(x, z), gw) : pre);
        h += w * (exact - h);
      }
    }
    return h + bunkerCarve(x, z) + burnCarve(x, z);
  }
  const _g = { x: 0, z: 0 };
  function grad(x, z) {
    const e = 0.4;
    _g.x = (height(x + e, z) - height(x - e, z)) / (2 * e);
    _g.z = (height(x, z + e) - height(x, z - e)) / (2 * e);
    return _g;
  }
  const _n = { x: 0, y: 1, z: 0 };
  function normal(x, z) {
    const g = grad(x, z);
    const l = Math.hypot(g.x, 1, g.z);
    _n.x = -g.x / l; _n.y = 1 / l; _n.z = -g.z / l;
    return _n;
  }

  // ---- Surface lookup ----
  function surface(x, z) {
    if (x < bounds.minX + 20 || x > bounds.maxX - 20 || z < bounds.minZ + 20 || z > bounds.maxZ - 20) return S.OB;
    for (const w of waters) if (ellipseQ(w, x, z) < 1) return S.WATER;
    if (burn) { const bi = burnNear(x, z, 3.5); if (bi.d < bi.w) return S.WATER; }
    const gq = ellipseQ(green, x, z);
    if (gq < 1) return S.GREEN;
    if (ellipseQ(fringe, x, z) < 1) return S.FRINGE;
    if (island) {
      const qd = Math.hypot(x - island.x, z - island.z) / island.r;
      if (qd < 1 && ellipseOut(green, x, z) > 4.2) return S.WATER;
    }
    for (const bk of bunkers) if (ellipseQ(bk, x, z) < 1) return S.SAND;
    if (Math.abs(x) < 5 && z > -6 && z < 6) return S.TEE;
    if (wastes.length && wasteQ(x, z) < 1) return S.WASTE;
    // The little beach at the foot of a sea inlet's cliffs.
    for (const w of waters) {
      if (!w.sea) continue;
      const q = ellipseQ(w, x, z);
      if (q < 1.5 && Math.hypot(x - w.x, z - w.z) * (1 - 1 / q) < 2.6) return S.WASTE;
    }
    const pi = lat(x, z);
    if (ocean && pi.lat * ocean.side > 0) {
      const lat = pi.lat * ocean.side, od = ocean.at(pi.s);
      if (lat > od + 2) return S.WATER;
      if (lat > od - 9) return S.WASTE;
    }
    const hw = halfFw(pi.s);
    if (pi.d < hw && onFw(pi.s)) return S.FAIRWAY;
    if (pads.length && inPad(x, z)) return S.FAIRWAY;
    const nearG = ellipseOut(green, x, z) < 11;
    // Between fairway runs (and from the tee out to the first) on a target-golf hole: waste.
    if (gapWaste && !nearG && pi.d < hw + roughW && pi.e >= pi.d && pi.s > 10 && pi.s < fwEnd && !onFw(pi.s)) return S.WASTE;
    if (pi.e < hw + roughW || nearG) return S.ROUGH;
    if (pi.e > corridor) return S.OB;
    return desert ? S.WASTE : S.DEEP;
  }

  // ---- Trees / props ----
  const trees = [];
  const walls = [];      // dry-stone walls (links): polylines of {x, z}
  const tufts = [];      // fescue tufts (links): {x, y, z, s, rot, c}
  if (links) linksProps();
  const DIMS = {
    // trunk = height where the foliage starts; r = foliage radius; top = height (scale 1).
    oak: { trunk: 2.7, r: 3.6, top: 7.8 }, pine: { trunk: 1.0, r: 2.9, top: 8.7 },
    cactus: { trunk: 4.5, r: 1.3, top: 4.6 }, rock: { trunk: 0, r: 2.2, top: 1.4 },
    palm: { trunk: 6.1, r: 3.6, top: 8.3 }, bush: { trunk: 0, r: 2.1, top: 2.3 },
  };
  const propKind = () => (theme.props === 'trees' ? (rand() < 0.35 ? 'pine' : 'oak') : theme.props === 'cactus' ? (rand() < 0.3 ? 'rock' : 'cactus') : (rand() < 0.2 ? 'bush' : 'palm'));
  const propOk = (x, z, kind, r, foot) => {
    for (let a = 0; a < 9; a++) {
      const fx = x + Math.cos(a * Math.PI / 4) * (a < 8 ? foot : 0), fz = z + Math.sin(a * Math.PI / 4) * (a < 8 ? foot : 0);
      const fs = surface(fx, fz);
      if (fs === S.WATER || fs === S.SAND || fs === S.GREEN || fs === S.FRINGE || fs === S.TEE) return false;
      for (const w of waters) if (ellipseQ(w, fx, fz) < 1.12) return false;
    }
    const small = kind === 'cactus' || kind === 'rock' || kind === 'bush';
    for (const o of trees) {
      const k = small || o.kind === 'cactus' || o.kind === 'rock' || o.kind === 'bush' ? 0.62 : 0.3;
      if (Math.abs(o.x - x) < 30 && Math.abs(o.z - z) < 30 && Math.hypot(o.x - x, o.z - z) < (o.r + r) * k) return false;
    }
    return true;
  };
  // Specimen trees standing in the line of play (spec.haz 'tree').
  for (const t of specimens) {
    const kind = t.kind || (theme.props === 'trees' ? 'oak' : theme.props === 'cactus' ? 'cactus' : 'palm');
    const dims = DIMS[kind], scale = 1.75 * t.sc;
    trees.push({ x: t.x, z: t.z, y: height(t.x, t.z), kind, scale, rot: rand() * Math.PI * 2, r: dims.r * scale, trunk: dims.trunk * scale, top: dims.top * scale });
  }
  // Rocks and cacti strewn through the waste washes and canyons.
  for (const w of wastes) {
    for (let k = 0, n = 0; k < w.rocks * 12 && n < w.rocks; k++) {
      const t = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * 0.85, c = Math.cos(w.rot), sn = Math.sin(w.rot);
      const lx = Math.cos(t) * rr * w.a, lz = Math.sin(t) * rr * w.b;
      const x = w.x + lx * c + lz * sn, z = w.z - lx * sn + lz * c;
      const kind = theme.props === 'cactus' ? (rand() < 0.55 ? 'rock' : 'cactus') : rand() < 0.6 ? 'rock' : 'bush';
      const dims = DIMS[kind], scale = range(rand, 0.8, 1.3) * (kind === 'rock' || kind === 'bush' ? 1.3 : 1.75);
      if (Math.hypot(x, z) < 18 || ellipseOut(green, x, z) < 10) continue;
      if (!propOk(x, z, kind, dims.r * scale, kind === 'rock' || kind === 'bush' ? dims.r * scale * 0.85 + 1 : 1.6)) continue;
      trees.push({ x, z, y: height(x, z), kind, scale, rot: rand() * Math.PI * 2, r: dims.r * scale, trunk: dims.trunk * scale, top: dims.top * scale });
      n++;
    }
  }
  // spec.trees: how thickly the trees crowd in (0.5 open, 1 usual, 1.5 a tree-lined chute).
  const dens = spec.trees ?? 1;
  const nTry = (desert ? 900 : links ? 0 : 1500) * dens;
  const nMax = trees.length + Math.round((desert ? 170 : 240) * Math.min(1.1, dens));
  for (let k = 0; k < nTry && trees.length < nMax; k++) {
    const x = range(rand, bounds.minX + 10, bounds.maxX - 10);
    const z = range(rand, bounds.minZ + 30, bounds.maxZ - 10);
    const pi = lat(x, z);
    const hw = halfFw(pi.s);
    const lone = pi.e > hw + 5 && pi.e < hw + roughW && rand() < 0.04;
    if (!lone && (pi.e < hw + roughW + 5 || pi.e > corridor + 42)) continue;
    if (Math.hypot(x, z) < 18) continue;
    if (ellipseOut(green, x, z) < 14) continue;
    const sf = surface(x, z);
    if (sf === S.WATER || sf === S.SAND || sf === S.GREEN || sf === S.FRINGE) continue;
    if (ocean && pi.lat * ocean.side > ocean.at(pi.s) - 12) continue;
    if (island && Math.hypot(x - island.x, z - island.z) < island.r + 4) continue;
    if (wastes.length && wasteQ(x, z) < 1.1) continue;
    // Real trees tower over a golfer: most stand 11-20 yards tall.
    const baseScale = range(rand, 0.8, 1.35);
    const kind = propKind();
    const scale = baseScale * (kind === 'bush' || kind === 'rock' ? 1.3 : 1.75);
    const dims = DIMS[kind];
    const rot = rand() * Math.PI * 2;
    // Keep the whole footprint (a rock's or bush's body, a trunk's spread of roots) off the
    // water, sand and green: a prop must never stand half in a lake or poke out of a bunker.
    const foot = kind === 'rock' || kind === 'bush' ? dims.r * scale * 0.85 + 1 : 1.6;
    let clear = true;
    for (let a = 0; a < 8 && clear; a++) {
      const fx = x + Math.cos(a * Math.PI / 4) * foot, fz = z + Math.sin(a * Math.PI / 4) * foot;
      const fs = surface(fx, fz);
      if (fs === S.WATER || fs === S.SAND || fs === S.GREEN || fs === S.FRINGE) clear = false;
      for (const w of waters) if (ellipseQ(w, fx, fz) < 1.12) clear = false;
    }
    // Nor stand inside another prop: canopies may overlap, trunks, cacti and rocks may not.
    const small = kind === 'cactus' || kind === 'rock' || kind === 'bush';
    const rr = dims.r * scale;
    for (const o of trees) {
      const k = small || o.kind === 'cactus' || o.kind === 'rock' || o.kind === 'bush' ? 0.62 : 0.3;
      if (Math.abs(o.x - x) < 30 && Math.abs(o.z - z) < 30 && Math.hypot(o.x - x, o.z - z) < (o.r + rr) * k) { clear = false; break; }
    }
    if (!clear) continue;
    trees.push({
      x, z, y: height(x, z), kind, scale, rot,
      r: dims.r * scale, trunk: dims.trunk * scale, top: dims.top * scale,
    });
  }
  /**
   * Links scenery: a dry-stone wall along the out-of-bounds line on some holes, clumps of
   * gorse in the fescue, the odd lone wind-bent tree and wispy tufts of fescue grass. The wall
   * is solid (a row of hidden colliders); gorse is a solid bush; the trees are trees.
   */
  function linksProps() {
    const bad = (sf) => sf === S.WATER || sf === S.SAND || sf === S.GREEN || sf === S.FRINGE || sf === S.TEE;
    const seaSide = (x, z, m) => { if (!ocean) return false; const pi = pathInfo(x, z); return pi.lat * ocean.side > ocean.at(pi.s) - m; };
    const clearAt = (x, z, foot) => {
      for (let a = 0; a < 8; a++) {
        const fx = x + Math.cos(a * Math.PI / 4) * foot, fz = z + Math.sin(a * Math.PI / 4) * foot;
        if (bad(surface(fx, fz))) return false;
      }
      if (bad(surface(x, z))) return false;
      if (burn && burnNear(x, z, foot + 4).d < foot + 3.5) return false;
      for (const bk of bunkers) if (ellipseQ(bk, x, z) < 1 + (foot + 3) / Math.min(bk.a, bk.b)) return false;
      return !seaSide(x, z, 14) && Math.hypot(x, z) > 16 && ellipseOut(green, x, z) > 12;
    };
    const free = (x, z, r, k) => {
      for (const o of trees) {
        if (Math.abs(o.x - x) < 30 && Math.abs(o.z - z) < 30 && Math.hypot(o.x - x, o.z - z) < (o.r + r) * k) return false;
      }
      return true;
    };

    // Wall: just outside the corridor (out of bounds beyond it), with gaps at the burn.
    if (spec.wall && !(ocean && (spec.wall === 'left' ? 1 : -1) === ocean.side)) {
      const side = spec.wall === 'left' ? 1 : -1, off = corridor + 0.6;
      let run = [];
      const flush = () => { if (run.length > 15) walls.push(run); run = []; };
      for (let s = 12; s <= L; s += 1) {
        const p = at(s), l = leftOf(p);
        const q = { x: p.x + l.x * off * side, z: p.z + l.z * off * side };
        const pi = pathInfo(q.x, q.z);
        const good = Math.abs(pi.d - off) < 1 && ellipseOut(green, q.x, q.z) > 24
          && (!burn || burnNear(q.x, q.z, 9).d > 8) && q.x > bounds.minX + 25 && q.x < bounds.maxX - 25;
        if (!good) { flush(); continue; }
        // On the inside of a bend the offset line folds back on itself: only ever go forward.
        const last = run[run.length - 1];
        if (!last) { run.push(q); continue; }
        const fwd = (q.x - last.x) * p.dx + (q.z - last.z) * p.dz;
        if (fwd > 0.3 && Math.hypot(q.x - last.x, q.z - last.z) > 0.6) run.push(q);
      }
      flush();
      for (const w of walls) {
        // Colliders every 0.8 yards along it.
        let next = 0, run = 0;
        for (let i = 1; i < w.length; i++) {
          const a = w[i - 1], b = w[i], seg = Math.hypot(b.x - a.x, b.z - a.z);
          while (next <= run + seg) {
            const t = (next - run) / seg, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
            // (where two stretches of wall meet at a bend, don't stack colliders on each other)
            if (!trees.some((o) => o.hidden && Math.abs(o.x - x) < 0.6 && Math.abs(o.z - z) < 0.6 && Math.hypot(o.x - x, o.z - z) < 0.56)) trees.push({ x, z, y: height(x, z), kind: 'rock', hidden: true, scale: 1, rot: 0, r: 0.45, trunk: 0, top: 0.95 });
            next += 0.8;
          }
          run += seg;
        }
      }
    }

    // A lone wind-bent tree or two, out in the fescue.
    const nTrees = Math.floor(range(rand, 0, 2.6));
    for (let k = 0, n = 0; k < 200 && n < nTrees; k++) {
      const x = range(rand, bounds.minX + 30, bounds.maxX - 30), z = range(rand, bounds.minZ + 60, bounds.maxZ - 30);
      const pi = pathInfo(x, z), hw = halfFw(pi.s);
      if (pi.d < hw + roughW + 14 || pi.d > corridor - 4) continue;
      const scale = range(rand, 1.25, 1.6);
      if (!clearAt(x, z, 2) || !free(x, z, 3 * scale, 0.62)) continue;
      // Collides like a broad, low crown (its canopy is swept downwind).
      trees.push({ x, z, y: height(x, z), kind: 'oak', model: 'windtree', scale, rot: rand() * 0.6 - 0.3, r: 3.1 * scale, trunk: 2.2 * scale, top: 5.8 * scale });
      n++;
    }

    // Gorse: clumps of low, solid bushes dotted with yellow flowers.
    for (let c = 0, made = 0; c < 400 && made < 34; c++) {
      const cx = range(rand, bounds.minX + 25, bounds.maxX - 25), cz = range(rand, bounds.minZ + 40, bounds.maxZ - 25);
      const pi = pathInfo(cx, cz), hw = halfFw(pi.s);
      if (pi.d < hw + roughW + 5 || pi.d > corridor + 28) continue;
      made++;
      const n = 2 + Math.floor(rand() * 5);
      for (let i = 0; i < n; i++) {
        const a = rand() * Math.PI * 2, rr = i ? range(rand, 2, 6.5) : 0;
        const x = cx + Math.cos(a) * rr, z = cz + Math.sin(a) * rr;
        const scale = range(rand, 0.62, 1.05);
        const r = 2.1 * scale;
        const pj = pathInfo(x, z);
        if (pj.d < halfFw(pj.s) + roughW + 3) continue;
        if (!clearAt(x, z, r * 0.85 + 1) || !free(x, z, r, 0.62)) continue;
        trees.push({ x, z, y: height(x, z), kind: 'bush', model: 'gorse', scale, rot: rand() * Math.PI * 2, r, trunk: 0, top: 2.1 * scale });
      }
    }

    // Fescue tufts: wispy clumps of long golden grass, thickest out in the deep stuff.
    const tf = [rand() * 6.28, rand() * 6.28];
    for (let k = 0; k < 12000 && tufts.length < 1800; k++) {
      const x = range(rand, bounds.minX + 22, bounds.maxX - 22), z = range(rand, bounds.minZ + 25, bounds.maxZ - 22);
      const pi = pathInfo(x, z), hw = halfFw(pi.s);
      if (pi.d < hw + roughW - 1.5 || pi.d > corridor + 34) continue;
      const patch = 0.5 + 0.5 * Math.sin(x / 7.3 + tf[0]) * Math.sin(z / 9.1 + tf[1]);
      if (rand() > 0.25 + 0.75 * patch) continue;
      const sf = surface(x, z);
      if (sf !== S.DEEP && sf !== S.ROUGH) continue;
      if (burn && burnNear(x, z, 4).d < burnNear(x, z, 4).w + 1.2) continue;
      if (Math.hypot(x, z) < 9 || ellipseOut(green, x, z) < 9 || seaSide(x, z, 12)) continue;
      let near = false;
      for (const bk of bunkers) if (ellipseQ(bk, x, z) < 1.5) { near = true; break; }
      if (near) continue;
      let y = height(x, z);
      for (let a = 0; a < 4; a++) y = Math.min(y, height(x + Math.cos(a * 1.57) * 0.35, z + Math.sin(a * 1.57) * 0.35));
      tufts.push({ x, y, z, s: range(rand, 0.7, 1.25) * (sf === S.DEEP ? 1 : 0.75), rot: rand() * 6.28, c: rand() });
    }
  }

  // Spatial grid for quick collision checks.
  const CELL = 12;
  const tgrid = new Map();
  trees.forEach((t, i) => {
    const key = `${Math.floor(t.x / CELL)},${Math.floor(t.z / CELL)}`;
    if (!tgrid.has(key)) tgrid.set(key, []);
    tgrid.get(key).push(i);
  });
  function treesNear(x, z) {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    const out = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = tgrid.get(`${cx + i},${cz + j}`);
      if (l) for (const k of l) out.push(trees[k]);
    }
    return out;
  }

  // Wind for this hole, from the shared round code.
  const wr = mulberry32(hashSeed(course.seed, index, 'wind', pinCode));
  // Wind comes from the round's conditions; without any, a breezy day.
  const [wLo, wHi] = weather?.wind || [3, 10];
  const windMph = Math.round(wLo + wr() * (wHi - wLo));
  let windDir = wr() * Math.PI * 2;
  // Some holes are designed to play into (or with) the prevailing wind: it blows within
  // ~30 degrees of straight down the hole's line from the tee to the green.
  if (spec.wind === 'into' || spec.wind === 'help') {
    const heading = Math.atan2(end.x, end.z);
    windDir = heading + (spec.wind === 'into' ? Math.PI : 0) + (windDir / Math.PI - 1) * 0.5;
  }

  return {
    course, index, number: index + 1, par, spec, theme,
    path, length: L, at, leftOf, halfFw, fwStart, fwEnd, runs, onFw, gapWaste, roughW, corridor,
    pads, wastes, lat,
    green, fringe, pin, bunkers, waters, island, ocean, seaLevel, farH,
    tee: { x: 0, z: 0, y: teeH },
    bounds, grid: { nx, nz, step: GRID, heights },
    height, grad, normal, surface, pathInfo, trees, treesNear, greenAt, apron,
    wind: { mph: windMph, dir: windDir },
    // Links extras: the burn (with burnNear for queries), stone walls, fescue tufts, which side
    // the sea lies on (for the far scenery) and firm, fast turf: the physics multiplies the
    // roll-out deceleration (roll) and the speed kept on landing (keep) per surface.
    burn, burnNear, walls, tufts,
    seaSide: ocean ? ocean.side : (hashSeed(course.seed, index, 'sea') & 1 ? 1 : -1),
    firm: links ? {
      [S.TEE]: { roll: 0.75, keep: 1.1 }, [S.FAIRWAY]: { roll: 0.72, keep: 1.12 }, [S.ROUGH]: { roll: 0.9, keep: 1.05 },
    } : null,
  };
}

// ---------- Shared with the renderer (pure, so tests can check them) ----------
/** How far the fine green mesh sits above the ground the ball rolls on (yards). */
export const GREEN_LIFT = 0.008;
/** Half-size of a bunker's fine-mesh patch: deep pot bunkers need more room to drop the grid away. */
const patchR = (bk) => Math.max(bk.a, bk.b) + (bk.pot ? 4.5 : 3);
/** The square patch of fine mesh drawn over each bunker (the coarse terrain drops away under it). */
export function bunkerPatches(hole) {
  return hole.bunkers.map((bk) => {
    const R = patchR(bk);
    return { bk, x0: bk.x - R, x1: bk.x + R, z0: bk.z - R, z1: bk.z + R };
  });
}

/** Coarse-grid vertices inside this much of the apron are dropped under the green's fine mesh. */
export const APRON_DROP_Q = 0.97;
/**
 * Heights for the coarse terrain mesh. Under each bunker patch and around the green the coarse
 * grid is dropped out of sight, since fine meshes are drawn there instead. The green's fine mesh
 * covers exactly the grid cells that have a dropped corner (see greenCell), and height() has
 * blended back to the plain grid before the cells' outer edges, so the two meet without a step.
 */
export function terrainVisualHeights(hole, patches) {
  const b = hole.bounds;
  const { nx, nz, step, heights } = hole.grid;
  const visH = Float32Array.from(heights);
  const ap = hole.apron;
  const R = Math.max(ap.a, ap.b) + step * 2;
  for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i;
    const x = b.minX + i * step, z = b.minZ + j * step;
    let drop = Math.abs(x - ap.x) < R && Math.abs(z - ap.z) < R && ellipseQ(ap, x, z) < APRON_DROP_Q ? 1.5 : 0;
    if (!drop) for (const pt of patches) {
      if (x > pt.x0 + step && x < pt.x1 - step && z > pt.z0 + step && z < pt.z1 - step) { drop = pt.bk.pot ? 2.4 : 1.5; break; }
    }
    if (drop) visH[k] -= drop;
    else if (burnDrop(hole, x, z)) visH[k] -= 2.6;
  }
  return visH;
}

/**
 * Coarse-grid vertices this close to a burn are dropped under the burn's own fine mesh: far
 * enough that every grid cell its channel cuts into has all four corners dropped.
 */
export const burnDrop = (hole, x, z) => {
  if (!hole.burn) return false;
  const bi = hole.burnNear(x, z, 8);
  return bi.d < bi.w + BURN_OUT + hole.grid.step * 1.42 + 0.1;
};
/** True if the coarse grid cell (i, j) is drawn by the burn's fine mesh (it has a dropped corner). */
export function burnCell(hole, i, j) {
  const b = hole.bounds, st = hole.grid.step;
  for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    if (burnDrop(hole, b.minX + (i + di) * st, b.minZ + (j + dj) * st)) return true;
  }
  return false;
}
/** Fine-mesh spacing for a bunker's patch: pot bunkers' sheer faces need a finer one. */
export const bunkerStep = (bk) => (bk.pot ? 0.22 : 0.35);
/** How far a bunker's fine patch sits above the ground (see world.js buildBunker). */
export const BUNKER_LIFT = 0.03;

/** True if the coarse grid cell (i, j) (its corner at minX + i*step, minZ + j*step) is drawn by the green's mesh. */
export function greenCell(hole, i, j) {
  const b = hole.bounds, st = hole.grid.step, ap = hole.apron;
  for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    if (ellipseQ(ap, b.minX + (i + di) * st, b.minZ + (j + dj) * st) < APRON_DROP_Q) return true;
  }
  return false;
}
