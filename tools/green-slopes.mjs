// Dev tool: prints, for each green, its steepest slope, the slope over the 3 yards round the
// pin, how much the contours rise and fall without the overall tilt (relief) and the whole
// surface's height range (range), to keep greens puttable but visibly shaped.
// Usage: node tools/green-slopes.mjs [code] [courseId]
import { buildHole } from '../js/hole.js';
import { COURSES } from '../js/data.js';
import { S } from '../js/physics.js';

const code = process.argv[2] || '1217';
const only = process.argv[3];
const all = { max: [], pin: [], relief: [], range: [] };
for (const course of COURSES) {
  if (only && course.id !== only) continue;
  course.holes.forEach((_, i) => {
    const h = buildHole(course, i, code);
    let max = 0, near = 0, lo = Infinity, hi = -Infinity, rlo = Infinity, rhi = -Infinity, sum = 0, n = 0;
    const g = h.green;
    for (let x = g.x - 30; x <= g.x + 30; x += 0.5) for (let z = g.z - 30; z <= g.z + 30; z += 0.5) {
      if (h.surface(x, z) !== S.GREEN) continue;
      const d = h.grad(x, z), sl = Math.hypot(d.x, d.z);
      max = Math.max(max, sl); sum += sl; n++;
      const y0 = h.height(x, z);
      rlo = Math.min(rlo, y0); rhi = Math.max(rhi, y0);
      // Relief without the overall tilt: how much the contours themselves rise and fall.
      const y = y0 - (g.tilt.x * (x - g.x) + g.tilt.z * (z - g.z));
      lo = Math.min(lo, y); hi = Math.max(hi, y);
      if (Math.hypot(x - h.pin.x, z - h.pin.z) <= 3) near = Math.max(near, sl);
    }
    const tiers = g.features.filter((f) => f.type !== 'bump').length, bumps = g.features.length - tiers;
    all.max.push(max); all.pin.push(near); all.relief.push(hi - lo); all.range.push(rhi - rlo);
    console.log(`${course.id.padEnd(8)} ${String(i + 1).padStart(2)}  ${(2 * g.a).toFixed(0)}x${(2 * g.b).toFixed(0)}  max ${(max * 100).toFixed(1).padStart(4)}%  mean ${(sum / n * 100).toFixed(1).padStart(4)}%  pin(3yd) ${(near * 100).toFixed(1).padStart(4)}%  relief ${(hi - lo).toFixed(2)}yd  range ${(rhi - rlo).toFixed(2)}yd  bumps ${bumps} ridges ${tiers}${g.pinFix ? ' pinfix' : ''}`);
  });
}
const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
console.log(`\nworst max ${(Math.max(...all.max) * 100).toFixed(1)}%  worst pin ${(Math.max(...all.pin) * 100).toFixed(1)}%  mean relief ${avg(all.relief).toFixed(2)}yd  mean range ${avg(all.range).toFixed(2)}yd  min range ${Math.min(...all.range).toFixed(2)}yd`);
