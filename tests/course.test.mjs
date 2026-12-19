import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHole, ellipseQ, ellipseIn, terrainVisualHeights, bunkerPatches, greenCell, burnCell, bunkerStep, GREEN_LIFT, BUNKER_LIFT } from '../js/hole.js';
import { COURSES } from '../js/data.js';
import { S } from '../js/physics.js';
import { cpuHoleScore, makeField, leaderboard, placeOf } from '../js/cpu.js';
import { mulberry32 } from '../js/util.js';

test('every hole generates with the tee on the tee box and the pin on the green', () => {
  for (const course of COURSES) {
    course.holes.forEach((spec, i) => {
      const h = buildHole(course, i, 'TEST');
      assert.equal(h.surface(0, 0), S.TEE, `${course.id} #${i + 1} tee`);
      assert.equal(h.surface(h.pin.x, h.pin.z), S.GREEN, `${course.id} #${i + 1} pin`);
      assert.ok(Math.abs(h.length - spec.len) < 25, `${course.id} #${i + 1} length ${h.length}`);
      assert.ok(Number.isFinite(h.height(h.pin.x, h.pin.z)));
    });
  }
});

test('the same round code gives identical pins and wind (fair head-to-head on two phones)', () => {
  const c = COURSES[0];
  const a = buildHole(c, 3, '0101'), b = buildHole(c, 3, '0101'), d = buildHole(c, 3, '0102');
  assert.deepEqual(a.pin, b.pin);
  assert.deepEqual(a.wind, b.wind);
  assert.notDeepEqual(a.pin, d.pin);
});

test('CPU skill tiers are ordered: elite beats pro beats amateur on average', () => {
  const avg = (skill) => {
    const r = mulberry32(42);
    let t = 0;
    for (let i = 0; i < 4000; i++) t += cpuHoleScore(r, skill, 4) - 4;
    return t / 4000;
  };
  assert.ok(avg('elite') < avg('pro'));
  assert.ok(avg('pro') < avg('amateur'));
  assert.ok(avg('amateur') < avg('rookie'));
});

test('leaderboard sorts by score to par and handles ties', () => {
  const pars = [4, 3, 5];
  const board = leaderboard([
    { name: 'A', scores: [4, 3, 5] }, { name: 'B', scores: [3, 3, 5] }, { name: 'C', scores: [4, 3, 5] },
  ], pars);
  assert.equal(board[0].name, 'B');
  assert.equal(placeOf(board, 'A'), 2);
  assert.equal(placeOf(board, 'C'), 2);
  assert.equal(makeField('x', 'pro', 7, '1').length, 7);
});

const allHoles = (code) => COURSES.flatMap((course) => course.holes.map((_, i) => ({ id: `${course.id} #${i + 1}`, h: buildHole(course, i, code) })));
const slopeAt = (h, x, z) => { const g = h.grad(x, z); return Math.hypot(g.x, g.z); };

test('greens have contours you can see but stay fair: max slope <= 8%, a real break round the pin', () => {
  for (const code of ['TEST', '1217', '0909']) {
    const ranges = {};
    for (const { id, h } of allHoles(code)) {
      const gr = h.green;
      let max = 0, sum = 0, n = 0, lo = Infinity, hi = -Infinity;
      for (let x = gr.x - gr.a - gr.b; x <= gr.x + gr.a + gr.b; x += 0.6) for (let z = gr.z - gr.a - gr.b; z <= gr.z + gr.a + gr.b; z += 0.6) {
        if (ellipseQ(gr, x, z) > 0.97) continue;
        const s = slopeAt(h, x, z); max = Math.max(max, s); sum += s; n++;
        const y = h.height(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
      assert.ok(max <= 0.08, `${id} (${code}) max green slope ${(max * 100).toFixed(1)}%`);
      assert.ok(sum / n >= 0.02, `${id} (${code}) green is too flat (${(sum / n * 100).toFixed(1)}% mean)`);
      // Visible relief: the surface rises and falls the best part of a yard or more.
      assert.ok(hi - lo >= 0.7, `${id} (${code}) green only rises ${(hi - lo).toFixed(2)} yd`);
      const course = id.split(' ')[0];
      (ranges[course] ||= []).push(hi - lo);
      // The cup is cut on a fair but real slope: nothing within 3 yards of it steeper than ~4%,
      // and enough lean right round it (over ~1.2%) that putts break.
      let pin = 0, near = 0;
      for (const r of [0, 1, 2, 3]) for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const s = slopeAt(h, h.pin.x + Math.cos(a) * r, h.pin.z + Math.sin(a) * r);
        pin = Math.max(pin, s);
        if (r === 1) near += s / 16;
      }
      assert.ok(pin <= 0.042, `${id} (${code}) slope round the cup ${(pin * 100).toFixed(1)}%`);
      assert.ok(near >= 0.012, `${id} (${code}) the cup sits on a flat spot (${(near * 100).toFixed(1)}%)`);
      assert.ok(ellipseIn(gr, h.pin.x, h.pin.z) >= 3, `${id} (${code}) pin too near the edge`);
    }
    for (const [course, r] of Object.entries(ranges)) {
      const avg = r.reduce((a, b) => a + b, 0) / r.length;
      assert.ok(avg >= 1.1, `${course} (${code}) greens average only ${avg.toFixed(2)} yd of rise and fall`);
    }
  }
});

test('the coarse terrain never shows through the green or bunker meshes laid over it', () => {
  const tri = (arr, ox, oz, st, n, x, z) => {
    const fx = (x - ox) / st, fz = (z - oz) / st, i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, k = j * n + i;
    return tx + tz <= 1 ? arr[k] + (arr[k + 1] - arr[k]) * tx + (arr[k + n] - arr[k]) * tz
      : arr[k + n + 1] + (arr[k + n] - arr[k + n + 1]) * (1 - tx) + (arr[k + 1] - arr[k + n + 1]) * (1 - tz);
  };
  const lattice = (h, x0, z0, st, n, off) => {
    const a = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) a[j * n + i] = h.height(x0 + i * st, z0 + j * st) + off;
    return a;
  };
  for (const { id, h } of allHoles('TEST')) {
    // Same layout as world.js buildHoleScene / buildBunker.
    const patches = bunkerPatches(h), visH = terrainVisualHeights(h, patches);
    const b = h.bounds, { nx, step } = h.grid, ap = h.apron;
    const ext = Math.max(ap.a, ap.b) * 1.1 + 4, gs = step / 4;
    const ox = b.minX + Math.floor((ap.x - ext - b.minX) / step) * step, oz = b.minZ + Math.floor((ap.z - ext - b.minZ) / step) * step;
    const gn = Math.ceil(Math.max(ap.x + ext - ox, ap.z + ext - oz) / step) * 4 + 1;
    const ov = lattice(h, ox, oz, gs, gn, GREEN_LIFT);
    const bk = patches.map((pt) => { const st = bunkerStep(pt.bk), n = Math.ceil((pt.x1 - pt.x0) / st) + 1; return { pt, n, st, a: lattice(h, pt.x0, pt.z0, st, n, BUNKER_LIFT) }; });
    let worst = Infinity;
    for (let x = ap.x - ext; x < ap.x + ext; x += 0.31) for (let z = ap.z - ext; z < ap.z + ext; z += 0.31) {
      if (!greenCell(h, Math.floor((x - b.minX) / step), Math.floor((z - b.minZ) / step))) continue;
      let top = tri(ov, ox, oz, gs, gn, x, z);
      if (ellipseQ(h.fringe, x, z) > 0.985) for (const B of bk) {
        const r = B.pt;
        if (x > r.x0 + 0.4 && x < r.x1 - 0.4 && z > r.z0 + 0.4 && z < r.z1 - 0.4) { top = tri(B.a, r.x0, r.z0, B.st, B.n, x, z); break; }
      }
      worst = Math.min(worst, top - tri(visH, b.minX, b.minZ, step, nx, x, z));
    }
    assert.ok(worst > 0, `${id}: terrain pokes ${(-worst * 100).toFixed(1)} cm through`);

    // Out on the course: every bunker's own patch (pot bunkers are deep) and the burn's channel.
    let w2 = Infinity;
    for (const B of bk) {
      const r = B.pt;
      for (let x = r.x0 + 0.4; x < r.x1 - 0.4; x += 0.29) for (let z = r.z0 + 0.4; z < r.z1 - 0.4; z += 0.29) {
        if (ellipseQ(h.apron, x, z) < 1.3) continue;
        w2 = Math.min(w2, tri(B.a, r.x0, r.z0, B.st, B.n, x, z) - tri(visH, b.minX, b.minZ, step, nx, x, z));
      }
    }
    assert.ok(w2 > 0, `${id}: terrain pokes ${(-w2 * 100).toFixed(1)} cm through a bunker`);
    if (h.burn) {
      let w3 = Infinity, cells = 0;
      const fs = step / 4;
      for (let j = 0; j < h.grid.nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        if (!burnCell(h, i, j)) continue;
        cells++;
        const x0 = b.minX + i * step, z0 = b.minZ + j * step;
        const fine = lattice(h, x0, z0, fs, 5, 0.005);
        for (let u = 0.05; u < 0.99; u += 0.15) for (let v = 0.05; v < 0.99; v += 0.15) {
          const x = x0 + u * step, z = z0 + v * step;
          w3 = Math.min(w3, tri(fine, x0, z0, fs, 5, x, z) - tri(visH, b.minX, b.minZ, step, nx, x, z));
        }
      }
      assert.ok(cells > 20 && w3 > 0, `${id}: terrain pokes ${(-w3 * 100).toFixed(1)} cm through the burn`);
    }
  }
});

test('burns: water below the banks, a hazard all the way along, and nothing growing in them', () => {
  for (const { id, h } of allHoles('TEST')) {
    if (!h.burn) continue;
    const P = h.burn.pts;
    assert.ok(P.length > 40, `${id}: burn too short`);
    let crossed = false;
    for (let i = 1; i < P.length - 1; i++) {
      const p = P[i];
      if (p.w < 0.5) continue;
      const a = P[i - 1], c = P[i + 1], l = Math.hypot(c.x - a.x, c.z - a.z), nx = -(c.z - a.z) / l, nz = (c.x - a.x) / l;
      for (const sg of [-1, 1]) {
        // Inside the water: below its level. On the bank just outside: above it, and not water.
        const xi = p.x + nx * sg * p.w * 0.8, zi = p.z + nz * sg * p.w * 0.8;
        assert.equal(h.surface(xi, zi), S.WATER, `${id}: burn not water`);
        assert.ok(h.height(xi, zi) < h.burn.level - 0.05, `${id}: burn bed above the water`);
        const xo = p.x + nx * sg * (p.w + 0.5), zo = p.z + nz * sg * (p.w + 0.5);
        if (h.burnNear(xo, zo, 4).d > p.w + 0.3) {
          assert.ok(h.height(xo, zo) > h.burn.level, `${id}: bank below the water`);
        }
      }
      const pi = h.pathInfo(p.x, p.z);
      if (pi.d < h.halfFw(pi.s)) crossed = true;
    }
    assert.ok(crossed, `${id}: burn never crosses the fairway`);
    for (const t of h.trees) assert.ok(h.burnNear(t.x, t.z, 6).d > 3, `${id}: ${t.kind} in the burn`);
    for (const t of h.tufts) assert.notEqual(h.surface(t.x, t.z), S.WATER, `${id}: fescue in the burn`);
  }
});

test('links: walls, gorse and fescue keep off the playing areas; firm turf', () => {
  const links = COURSES.filter((c) => c.theme === 'links');
  assert.ok(links.length >= 1);
  for (const course of links) course.holes.forEach((spec, i) => {
    const h = buildHole(course, i, 'TEST'), id = `${course.id} #${i + 1}`;
    assert.ok(h.firm && h.firm[S.FAIRWAY].roll < 1 && !h.firm[S.GREEN], `${id}: firm fairways, true greens`);
    for (const w of h.walls) for (const q of w) {
      assert.ok(h.pathInfo(q.x, q.z).d > h.corridor - 1, `${id}: wall inside the course`);
      assert.ok(h.surface(q.x, q.z) !== S.WATER, `${id}: wall in water`);
    }
    if (spec.wall) assert.ok(h.walls.length > 0, `${id}: wall missing`);
    const bad = new Set([S.WATER, S.SAND, S.GREEN, S.FRINGE, S.TEE, S.FAIRWAY]);
    for (const t of h.tufts) assert.ok(!bad.has(h.surface(t.x, t.z)), `${id}: fescue on ${h.surface(t.x, t.z)}`);
    for (const t of h.trees.filter((t) => !t.hidden)) assert.ok(!bad.has(h.surface(t.x, t.z)), `${id}: ${t.model} on ${h.surface(t.x, t.z)}`);
    for (const bk of h.bunkers) assert.ok(bk.pot, `${id}: links bunkers are pots`);
  });
});

test('trees, cacti and rocks keep off water, sand and greens, and out of each other', () => {
  const small = new Set(['cactus', 'rock', 'bush']);
  for (const { id, h } of allHoles('TEST')) {
    for (const t of h.trees) {
      const sf = h.surface(t.x, t.z);
      assert.ok(sf !== S.WATER && sf !== S.SAND && sf !== S.GREEN && sf !== S.FRINGE, `${id}: ${t.kind} on surface ${sf}`);
      for (const w of h.waters) assert.ok(ellipseQ(w, t.x, t.z) > 1.05, `${id}: ${t.kind} at the water's edge`);
    }
    for (let i = 0; i < h.trees.length; i++) for (let j = i + 1; j < h.trees.length; j++) {
      const A = h.trees[i], B = h.trees[j];
      if (!small.has(A.kind) && !small.has(B.kind)) continue;
      assert.ok(Math.hypot(A.x - B.x, A.z - B.z) >= (A.r + B.r) * 0.6, `${id}: ${A.kind} and ${B.kind} overlap`);
    }
  }
});

test('water hazards sit below the ground round them: no water on dry land, no land in the water', () => {
  for (const { id, h } of allHoles('TEST')) {
    for (const w of h.waters) {
      for (let k = 0; k < 48; k++) {
        const a = (k / 48) * Math.PI * 2, c = Math.cos(w.rot), s = Math.sin(w.rot);
        // A point just inside the hazard's edge, in world space (inverse of ellipseQ's rotation).
        const lx = Math.cos(a) * w.a * 0.95, lz = Math.sin(a) * w.b * 0.95;
        const x = w.x + lx * c + lz * s, z = w.z - lx * s + lz * c;
        assert.ok(h.height(x, z) <= w.level + 0.02, `${id}: water's edge above its level`);
      }
    }
    if (h.ocean) {
      for (let s = 0; s <= h.length; s += 4) {
        const p = h.at(s);
        for (const lat of [h.ocean.dist + 3, h.ocean.dist + 10]) {
          // Off to the ocean side; check whatever is water there is below sea level.
          for (const sx of [-1, 1]) {
            const x = p.x + sx * lat, z = p.z;
            if (h.surface(x, z) === S.WATER) assert.ok(h.height(x, z) < h.seaLevel + 0.05, `${id}: sea above sea level at ${x.toFixed(0)},${z.toFixed(0)}`);
          }
        }
      }
    }
  }
});

test('every hole is designed, and no two holes are alike', () => {
  const seen = new Map();
  for (const course of COURSES) {
    const names = new Set();
    course.holes.forEach((spec, i) => {
      const id = `${course.id} #${i + 1}`;
      assert.ok(spec.name && !names.has(spec.name), `${id}: needs its own name`);
      names.add(spec.name);
      assert.ok(Array.isArray(spec.turn), `${id}: needs a designed routing (turn)`);
      // A fingerprint of the layout: par, length, routing, hazards and green.
      const key = JSON.stringify([spec.par, Math.round(spec.len / 15), spec.turn.map(([s, d]) => [Math.round(s / 40), Math.round(d / 10)]),
        (spec.haz || []).map((f) => f.k).sort(), spec.water || '', spec.ocean || '', spec.green?.w, spec.green?.d]);
      assert.ok(!seen.has(key), `${id} looks just like ${seen.get(key)}`);
      seen.set(key, id);
    });
  }
});

test('every hole is playable: hazards clear of greens and tees, carries within reach, greens reachable in regulation', () => {
  const dry = new Set([S.TEE, S.FAIRWAY, S.ROUGH, S.DEEP, S.GREEN, S.FRINGE, S.WASTE]);
  for (const { id, h } of allHoles('TEST')) {
    const edge = (e, k) => { const c = Math.cos(e.rot), s = Math.sin(e.rot), lx = Math.cos(k) * e.a, lz = Math.sin(k) * e.b; return [e.x + lx * c + lz * s, e.z - lx * s + lz * c]; };
    const fr = h.fringe, out = (x, z) => (ellipseQ(fr, x, z) - 1) * Math.min(fr.a, fr.b);
    for (const w of h.waters) for (let k = 0; k < 48; k++) {
      const [x, z] = edge(w, (k / 48) * Math.PI * 2);
      assert.ok(out(x, z) > 2, `${id}: water within 2 yards of the green`);
      assert.ok(Math.hypot(x, z) > 25, `${id}: water by the tee`);
    }
    for (const bk of h.bunkers) for (let k = 0; k < 32; k++) {
      const [x, z] = edge(bk, (k / 32) * Math.PI * 2);
      assert.ok(out(x, z) > 0.8, `${id}: bunker cuts into the fringe`);
    }
    // Hop down the line: the tee shot can land up to 240 yards out, later shots 215, always on
    // dry ground. The green must come within reach in par - 2 shots (1 on a par 3).
    const gs = h.length - h.green.b;
    let s = 0, shots = 0;
    while (s < gs && shots < 6) {
      const reach = shots ? 215 : h.par === 3 ? 235 : 240;
      let best = -1;
      for (let t = Math.min(h.length, s + reach); t > s + 20; t -= 2) {
        const p = h.at(t);
        if (dry.has(h.surface(p.x, p.z))) { best = t; break; }
      }
      assert.ok(best > 0, `${id}: no dry landing within reach of ${Math.round(s)} yards`);
      s = best; shots++;
    }
    assert.ok(shots <= Math.max(1, h.par - 2), `${id}: green takes ${shots} shots to reach`);
  }
});
