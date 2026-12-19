// How much do putts break? For every hole, putts from 2/4/6/9 yards in 12 directions, aimed
// straight at the cup with the speed to roll ~1.5 ft past on flat ground. Reports how far
// sideways each one misses (where it passes the cup), in inches.
import { buildHole } from '../js/hole.js';
import { COURSES } from '../js/data.js';
import { S, SURFACES, newBall, roll, stepBall, puttSpeed } from '../js/physics.js';
const code = process.argv[2] || 'TEST';
const res = { 2: [], 4: [], 6: [], 9: [] };
const slopes = [];
for (const course of COURSES) course.holes.forEach((_, i) => {
  const h = buildHole(course, i, code);
  const env = { height: h.height, normal: h.normal, grad: h.grad, surface: h.surface, wind: { x: 0, z: 0 }, rollMul: 1, firm: h.firm };
  const P = h.pin;
  // slope at 1.5 yd round the cup
  let sm = 0; for (let k = 0; k < 12; k++) { const a = k / 12 * 6.283; const g = h.grad(P.x + Math.cos(a) * 1.5, P.z + Math.sin(a) * 1.5); sm += Math.hypot(g.x, g.z) / 12; }
  slopes.push(sm);
  for (const d of [2, 4, 6, 9]) for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2;
    const x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
    if (h.surface(x, z) !== S.GREEN) continue;
    const b = newBall(x, h.height(x, z), z);
    const yaw = Math.atan2(P.x - x, P.z - z);
    roll(b, yaw, puttSpeed(d + 0.5, SURFACES[S.GREEN].roll));
    const ux = Math.sin(yaw), uz = Math.cos(yaw);
    let lat = null;
    for (let t = 0; t < 4000; t++) {
      const px = b.p.x, pz = b.p.z;
      const ev = stepBall(b, 1 / 120, env);
      const s0 = (px - x) * ux + (pz - z) * uz, s1 = (b.p.x - x) * ux + (b.p.z - z) * uz;
      if (s0 < d && s1 >= d) { lat = (b.p.x - P.x) * uz - (b.p.z - P.z) * ux; break; }
      if (ev) break;
    }
    if (lat == null) lat = (b.p.x - P.x) * uz - (b.p.z - P.z) * ux; // came up short
    res[d].push(Math.abs(lat) * 36);
  }
});
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))]; };
for (const d of [2, 4, 6, 9]) console.log(`${d * 3} ft putts: break median ${q(res[d], 0.5).toFixed(1)}", 75% ${q(res[d], 0.75).toFixed(1)}", max ${q(res[d], 1).toFixed(1)}"  (n=${res[d].length})`);
console.log(`slope 1.5 yd round cup: median ${(q(slopes, 0.5) * 100).toFixed(1)}%, max ${(q(slopes, 1) * 100).toFixed(1)}%`);
