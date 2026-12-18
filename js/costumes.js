// Costume art: painted textures for the full-body costumes (Locker -> Costumes).
//
// Every costume body is ONE texture on the golfer's whole-body uv1 atlas (texture.channel = 1),
// painted on a 1024 x 1024 canvas (see the golfer.js header):
//   torso      x 0-512,    y 0-614  (u round the body from the chest: 0 front, .25 lead side,
//                                     .5 back, .75 trail side; t up the body: 0 crotch, 1 inside the head)
//   lead arm   x 512-768,  y 0-512  (u 0 top of the arm, .25 front, .5 underside, .75 back;
//   trail arm  x 768-1024, y 0-512   f down the arm: 0 shoulder, ~0.94 wrist)
//   lead leg   x 512-768,  y 512-1024 (u 0 outside, .25 front, .5 inside, .75 back;
//   trail leg  x 768-1024, y 512-1024  f down the leg: 0 hip, ~0.88 ankle)
// Repeating details (fur, scales, webbing) are drawn in meters so they keep one size on every
// part of the body. Textures are built on first use and cached (one canvas per costume).
import * as THREE from 'three';

const N = 1024;
// Body landmarks as region fractions (torso t, arm f, leg f).
export const L = {
  crotch: 0.065, hips: 0.175, beltBot: 0.262, beltTop: 0.322, waist: 0.41, armpit: 0.52,
  chest: 0.62, shoulder: 0.714, collar: 0.782, neckTop: 0.91,
  sleeveHem: 0.24, elbow: 0.51, wrist: 0.94,
  thighHem: 0.34, knee: 0.457, calf: 0.59, sockTop: 0.8, ankle: 0.88,
};
// Regions: canvas rect, plus circumference and length in meters (pixels per meter = w / circ, h / len).
const TORSO = { x: 0, y: 0, w: 512, h: 614.4, circ: 0.95, len: 0.74, torso: true };
const ARMS = [0, 1].map((s) => ({ x: 512 + 256 * s, y: 0, w: 256, h: 512, circ: 0.3, len: 0.534, side: s }));
const LEGS = [0, 1].map((s) => ({ x: 512 + 256 * s, y: 512, w: 256, h: 512, circ: 0.45, len: 0.778, side: s }));
const ALL = [TORSO, ...ARMS, ...LEGS];

const css = (c) => '#' + (c >>> 0).toString(16).padStart(6, '0').slice(-6);
const mixC = (a, b, t) => {
  const A = new THREE.Color(a), B = new THREE.Color(b);
  return A.lerp(B, t).getHex();
};
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Canvas point in a region for (u around 0..1, f along 0..1; torso uses t, 0 at the crotch). */
function pt(r, u, f) {
  return r.torso ? [r.x + u * r.w, r.y + (1 - f) * r.h] : [r.x + u * r.w, r.y + f * r.h];
}
/** Run fn with the context clipped to a region. */
function inRegion(g, r, fn) {
  g.save();
  g.beginPath();
  g.rect(r.x, r.y, r.w, r.h);
  g.clip();
  fn();
  g.restore();
}
/** Fill a polygon given in (u, f) region coordinates; drawn again one wrap left and right. */
function polyUF(g, r, pts, fill, stroke, lw) {
  inRegion(g, r, () => {
    for (const off of [-1, 0, 1]) {
      g.beginPath();
      pts.forEach(([u, f], i) => { const [x, y] = pt(r, u + off, f); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.closePath();
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); }
    }
  });
}
/** Sample a curve u -> f as a polyline (for band edges). */
function edge(r, fOfU, u0 = 0, u1 = 1, n = 48) {
  const out = [];
  for (let i = 0; i <= n; i++) { const u = u0 + ((u1 - u0) * i) / n; out.push([u, fOfU(u)]); }
  return out;
}
/** Band between two f levels all the way round a region. */
function band(g, r, f0, f1, color) {
  const [x0, y0] = pt(r, 0, f0), [, y1] = pt(r, 0, f1);
  g.fillStyle = css(color);
  g.fillRect(x0, Math.min(y0, y1), r.w, Math.abs(y1 - y0));
}

// ------------------------------------------------------------------ surface details
/** Short fur strokes pointing down the body, sized in meters. */
function fur(g, r, { base, n = 1, len = 0.016, width = 0.0035, seed = 1, f0 = 0, f1 = 1, alpha = 0.55 }) {
  const rnd = rng(seed);
  const kx = r.w / r.circ, ky = r.h / r.len;
  const area = r.circ * r.len * Math.abs(f1 - f0);
  const count = Math.round(area * 9000 * n);
  const shades = [mixC(base, 0x000000, 0.28), mixC(base, 0xffffff, 0.22), mixC(base, 0x000000, 0.14), mixC(base, 0xffffff, 0.1)];
  g.lineCap = 'round';
  inRegion(g, r, () => {
    for (let i = 0; i < count; i++) {
      const u = rnd(), f = f0 + rnd() * (f1 - f0);
      const [x, y] = pt(r, u, f);
      const l = len * (0.6 + rnd() * 0.8) * ky, a = (rnd() - 0.5) * 0.7;
      g.strokeStyle = css(shades[i % 4]);
      g.globalAlpha = alpha * (0.6 + rnd() * 0.4);
      g.lineWidth = width * kx * (0.7 + rnd() * 0.6);
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.sin(a) * l * 0.3, y + l * 0.5, x + Math.sin(a) * l, y + l);
      g.stroke();
    }
  });
  g.globalAlpha = 1;
}
/** Round overlapping reptile scales (rows offset), drawn in meters. */
function scales(g, r, { base, size = 0.03, f0 = 0, f1 = 1, seed = 3 }) {
  const rnd = rng(seed);
  const kx = r.w / r.circ, ky = r.h / r.len;
  const cols = Math.max(4, Math.round(r.circ / size)), rows = Math.round((r.len * Math.abs(f1 - f0)) / (size * 0.62));
  const dark = css(mixC(base, 0x000000, 0.3)), light = css(mixC(base, 0xffffff, 0.16));
  inRegion(g, r, () => {
    for (let j = 0; j <= rows; j++) {
      const f = f0 + ((f1 - f0) * j) / rows;
      for (let i = 0; i <= cols; i++) {
        const u = (i + (j % 2) * 0.5) / cols;
        const [x, y] = pt(r, u, f);
        const rx = (size * 0.55) * kx, ry = (size * 0.5) * ky;
        g.fillStyle = light;
        g.globalAlpha = 0.35 + rnd() * 0.3;
        g.beginPath(); g.ellipse(x, y - ry * 0.15, rx * 0.8, ry * 0.65, 0, Math.PI, 0); g.fill();
        g.globalAlpha = 0.55;
        g.strokeStyle = dark; g.lineWidth = 0.0028 * kx;
        g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0.1, Math.PI - 0.1); g.stroke();
      }
    }
    g.globalAlpha = 1;
  });
}
/** Darker blotches (dino spots, banana freckles). */
function spots(g, r, { color, n = 20, size = 0.03, seed = 5, f0 = 0, f1 = 1, u0 = 0, u1 = 1, alpha = 0.5 }) {
  const rnd = rng(seed);
  const kx = r.w / r.circ, ky = r.h / r.len;
  g.fillStyle = css(color);
  inRegion(g, r, () => {
    for (let i = 0; i < n; i++) {
      const [x, y] = pt(r, u0 + rnd() * (u1 - u0), f0 + rnd() * (f1 - f0));
      const s = size * (0.4 + rnd() * 0.8);
      g.globalAlpha = alpha * (0.5 + rnd() * 0.5);
      g.beginPath(); g.ellipse(x, y, s * kx * 0.5, s * ky * 0.5, rnd() * 3, 0, Math.PI * 2); g.fill();
    }
  });
  g.globalAlpha = 1;
}
/** Web pattern radiating from (u, f) in a region: spokes plus sagging rings, in meters. */
function webRadial(g, r, u, f, { color = 0x111111, spokes = 16, step = 0.045, rmax = 0.7, lw = 0.0032 }) {
  const kx = r.w / r.circ, ky = r.h / r.len;
  const [cx, cy] = pt(r, u, f);
  g.strokeStyle = css(color); g.lineWidth = lw * kx; g.lineJoin = 'round'; g.lineCap = 'round';
  const P = (rad, th) => [cx + Math.cos(th) * rad * kx, cy - Math.sin(th) * rad * ky];
  inRegion(g, r, () => {
    for (const off of [-r.w, 0, r.w]) {
      g.save(); g.translate(off, 0);
      for (let k = 0; k < spokes; k++) {
        const th = (k / spokes) * Math.PI * 2 + 0.1;
        const [x, y] = P(rmax, th);
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(x, y); g.stroke();
      }
      for (let rad = step; rad < rmax; rad += step) {
        g.beginPath();
        for (let k = 0; k <= spokes; k++) {
          const th0 = (k / spokes) * Math.PI * 2 + 0.1, th1 = ((k + 1) / spokes) * Math.PI * 2 + 0.1;
          const [x0, y0] = P(rad, th0), [x1, y1] = P(rad, th1), [xm, ym] = P(rad * 0.86, (th0 + th1) / 2);
          if (k === 0) g.moveTo(x0, y0);
          if (k < spokes) g.quadraticCurveTo(xm, ym, x1, y1);
        }
        g.stroke();
      }
      g.restore();
    }
  });
}
/** Web running along a limb: lines down the limb and sagging cross strands. */
function webLimb(g, r, { color = 0x111111, lines = 8, step = 0.042, f0 = 0, f1 = 1, lw = 0.0032 }) {
  const kx = r.w / r.circ, ky = r.h / r.len;
  g.strokeStyle = css(color); g.lineWidth = lw * kx; g.lineCap = 'round';
  inRegion(g, r, () => {
    for (let i = 0; i <= lines; i++) {
      const [x, y0] = pt(r, i / lines, f0), [, y1] = pt(r, i / lines, f1);
      g.beginPath(); g.moveTo(x, y0); g.lineTo(x, y1); g.stroke();
    }
    const rows = Math.ceil((r.len * (f1 - f0)) / step);
    for (let j = 0; j <= rows; j++) {
      const f = f0 + (j * step) / r.len;
      g.beginPath();
      for (let i = 0; i < lines; i++) {
        const [x0, y] = pt(r, i / lines, f), [x1] = pt(r, (i + 1) / lines, f);
        if (i === 0) g.moveTo(x0, y);
        g.quadraticCurveTo((x0 + x1) / 2, y + step * 0.32 * ky, x1, y);
      }
      g.stroke();
    }
  });
}
/** Soft vertical shading: a touch darker toward the feet and in the crotch. */
function shadeBody(g) {
  for (const r of LEGS) {
    const gr = g.createLinearGradient(0, r.y, 0, r.y + r.h);
    gr.addColorStop(0, 'rgba(0,0,0,0.05)'); gr.addColorStop(0.5, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.1)');
    g.fillStyle = gr; g.fillRect(r.x, r.y, r.w, r.h);
  }
  const gr = g.createLinearGradient(0, 0, 0, TORSO.h);
  gr.addColorStop(0, 'rgba(0,0,0,0.04)'); gr.addColorStop(0.7, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(0,0,0,0.1)');
  g.fillStyle = gr; g.fillRect(0, 0, TORSO.w, TORSO.h);
}
/** Fluffy white trim (Santa fur): base fill plus soft stipple, between f0 and f1 of a region. */
function furTrim(g, r, f0, f1, color, seed = 9) {
  band(g, r, f0, f1, color);
  fur(g, r, { base: color, n: 1.4, len: 0.01, width: 0.004, f0, f1, seed, alpha: 0.6 });
  const [, ya] = pt(r, 0, f0), [, yb] = pt(r, 0, f1);
  g.strokeStyle = 'rgba(0,0,0,0.12)'; g.lineWidth = 2;
  for (const y of [ya, yb]) { g.beginPath(); g.moveTo(r.x, y); g.lineTo(r.x + r.w, y); g.stroke(); }
}

// ------------------------------------------------------------------ the costumes
export const ART = {
  bear: { fur: 0x8a5a33, belly: 0xe6c393, pad: 0x4a2e1a, nose: 0x2a1a12 },
  santa: { red: 0xd3232b, white: 0xfbf8f1, black: 0x1d1b1b, gold: 0xf4c430 },
  banana: { yellow: 0xf8d837, ridge: 0xdcae1e, freckle: 0x6b4a1d, tip: 0x5c3d1a, stem: 0x6b4a22, green: 0xb9c94a },
  dino: { green: 0x2f9e57, dark: 0x1e7a40, belly: 0xf3e08a, spike: 0xf5862a, teeth: 0xfffbef, gum: 0xd24b5a, eye: 0xfff6b0 },
  astro: { white: 0xf2f4f6, grey: 0xbcc4cc, dark: 0x5d6670, blue: 0x2f6fd6, red: 0xe03a3a, gold: 0xffbf2e },
  hero: { purple: 0x6a2fa0, dark: 0x4a1e74, gold: 0xf6c434, cape: 0xd8282f },
  webslinger: { red: 0xd01f2a, blue: 0x2148b8, line: 0x141414 },
  grump: { fur: 0x8cbc3a, red: 0xd3232b, white: 0xfbf8f1 },
};

const painters = {
  bear(g) {
    const A = ART.bear;
    g.fillStyle = css(A.fur); g.fillRect(0, 0, N, N);
    // Belly patch on the front (u = 0 is the seam at the chest centre: drawn on both edges).
    inRegion(g, TORSO, () => { for (const u0 of [0, 1]) {
      const [x, y] = pt(TORSO, u0, 0.36);
      g.fillStyle = css(A.belly);
      g.beginPath(); g.ellipse(x, y, 0.1 * TORSO.w, 0.25 * TORSO.h, 0, 0, Math.PI * 2); g.fill();
    } });
    for (const r of ALL) fur(g, r, { base: A.fur, seed: 11 + r.x });
    // Belly fur over the patch (lighter strokes only where the patch is).
    inRegion(g, TORSO, () => {
      g.save();
      g.beginPath();
      for (const u0 of [0, 1]) { const [x, y] = pt(TORSO, u0, 0.36); g.ellipse(x, y, 0.1 * TORSO.w, 0.25 * TORSO.h, 0, 0, Math.PI * 2); }
      g.clip();
      fur(g, TORSO, { base: A.belly, seed: 4, n: 1.2 });
      g.restore();
    });
    shadeBody(g);
  },

  santa(g) {
    const A = ART.santa;
    g.fillStyle = css(A.red); g.fillRect(0, 0, N, N);
    coat(g, A.red, A.white, { legs: A.red, boots: A.black });
  },

  grump(g) {
    const A = ART.grump;
    g.fillStyle = css(A.fur); g.fillRect(0, 0, N, N);
    for (const r of ALL) fur(g, r, { base: A.fur, seed: 21 + r.x, n: 1.6, len: 0.024, width: 0.004, alpha: 0.7 });
    coat(g, A.red, A.white, { legs: null, collarGreen: A.fur });
  },

  banana(g) {
    const A = ART.banana;
    g.fillStyle = css(A.yellow); g.fillRect(0, 0, N, N);
    // Ridges: the banana's long edges run down the body and the limbs.
    for (const r of ALL) {
      const n = r.torso ? 6 : 4;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const [x0, y0] = pt(r, u, 0), [, y1] = pt(r, u, 1);
        const gr = g.createLinearGradient(x0 - 9, 0, x0 + 9, 0);
        gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, css(A.ridge)); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x0 - 9, Math.min(y0, y1), 18, Math.abs(y1 - y0));
        g.strokeStyle = css(mixC(A.ridge, 0x8a6a10, 0.3)); g.globalAlpha = 0.5; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0, y1); g.stroke(); g.globalAlpha = 1;
      }
      spots(g, r, { color: A.freckle, n: r.torso ? 26 : 10, size: 0.014, seed: 7 + r.x, alpha: 0.55 });
    }
    // Green-ish towards the feet, like an end of the fruit.
    for (const r of LEGS) {
      const gr = g.createLinearGradient(0, r.y + r.h * 0.6, 0, r.y + r.h);
      gr.addColorStop(0, 'rgba(185,201,74,0)'); gr.addColorStop(1, 'rgba(150,170,50,0.55)');
      g.fillStyle = gr; g.fillRect(r.x, r.y + r.h * 0.6, r.w, r.h * 0.4);
    }
    shadeBody(g);
  },

  dino(g) {
    const A = ART.dino;
    g.fillStyle = css(A.green); g.fillRect(0, 0, N, N);
    for (const r of ALL) {
      spots(g, r, { color: A.dark, n: r.torso ? 18 : 8, size: 0.06, seed: 13 + r.x, alpha: 0.35 });
      scales(g, r, { base: A.green, size: r.torso ? 0.034 : 0.028, seed: 3 + r.x });
    }
    // Belly plates down the front from the collar to the crotch.
    for (const u0 of [0, 1]) {
      const pts = [];
      for (let i = 0; i <= 20; i++) { const f = 0.04 + (i / 20) * 0.76; pts.push([u0 + 0.095 * Math.sin(Math.PI * (0.15 + 0.85 * i / 20)) ** 0.6, f]); }
      for (let i = 20; i >= 0; i--) { const f = 0.04 + (i / 20) * 0.76; pts.push([u0 - 0.095 * Math.sin(Math.PI * (0.15 + 0.85 * i / 20)) ** 0.6, f]); }
      polyUF(g, TORSO, pts, css(A.belly), css(mixC(A.belly, 0x8a6a20, 0.45)), 2);
    }
    inRegion(g, TORSO, () => {
      g.strokeStyle = css(mixC(A.belly, 0x8a6a20, 0.4)); g.lineWidth = 2;
      for (let f = 0.08; f < 0.8; f += 0.06) {
        for (const u0 of [0, 1]) {
          const [x, y] = pt(TORSO, u0, f);
          g.beginPath(); g.moveTo(x - 0.09 * TORSO.w, y); g.quadraticCurveTo(x, y + 8, x + 0.09 * TORSO.w, y); g.stroke();
        }
      }
    });
    // Lighter undersides on the arms and inner legs.
    for (const r of ARMS) polyUF(g, r, [[0.38, 0], [0.62, 0], [0.6, 0.95], [0.4, 0.95]], 'rgba(243,224,138,0.55)');
    for (const r of LEGS) polyUF(g, r, [[0.4, 0.02], [0.6, 0.02], [0.58, 0.9], [0.42, 0.9]], 'rgba(243,224,138,0.45)');
    shadeBody(g);
  },

  astro(g) {
    const A = ART.astro;
    g.fillStyle = css(A.white); g.fillRect(0, 0, N, N);
    const seam = 'rgba(90,100,112,0.35)';
    // Panel seams: down both sides of the torso and round the waist.
    for (const u of [0.25, 0.75]) polyUF(g, TORSO, [[u - 0.003, 0], [u + 0.003, 0], [u + 0.003, 1], [u - 0.003, 1]], seam);
    band(g, TORSO, L.waist - 0.006, L.waist + 0.006, 0xc5ccd3);
    // Chest control box: grey panel with coloured buttons and a little display.
    inRegion(g, TORSO, () => { for (const u0 of [0, 1]) {
      const [x, y] = pt(TORSO, u0, 0.5);
      g.fillStyle = css(A.grey); g.beginPath(); g.roundRect(x - 62, y - 46, 124, 84, 12); g.fill();
      g.strokeStyle = css(A.dark); g.lineWidth = 3; g.stroke();
      ['#e03a3a', '#ffbf2e', '#2f6fd6', '#3bb273'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(x - 39 + i * 26, y - 20, 9, 0, Math.PI * 2); g.fill(); });
      g.fillStyle = '#26323e'; g.fillRect(x - 44, y + 2, 88, 24);
      g.fillStyle = '#7fe0a0'; g.fillRect(x - 38, y + 8, 30, 4); g.fillRect(x - 38, y + 16, 50, 4);
    } });
    // Shoulder stripes (red and blue) round the top of each arm, and a round mission patch.
    for (const r of ARMS) {
      band(g, r, 0.13, 0.155, A.blue);
      band(g, r, 0.165, 0.19, A.red);
      // Concertina elbows, a grey wrist ring where the glove locks on.
      for (let k = 0; k < 4; k++) band(g, r, L.elbow - 0.07 + k * 0.04, L.elbow - 0.055 + k * 0.04, 0xcfd5db);
      band(g, r, 0.86, 0.95, A.grey);
      band(g, r, 0.86, 0.875, A.dark);
    }
    {
      const [x, y] = pt(ARMS[0], 0.1, 0.075);
      g.fillStyle = css(A.blue); g.beginPath(); g.arc(x + 4, y + 4, 24, 0, Math.PI * 2); g.fill();
      g.strokeStyle = css(A.gold); g.lineWidth = 4; g.stroke();
      g.fillStyle = '#ffffff'; g.font = 'bold 20px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('BB', x + 4, y + 5);
    }
    // Knee pads and chunky boot tops.
    for (const r of LEGS) {
      for (let k = 0; k < 3; k++) band(g, r, L.knee - 0.05 + k * 0.035, L.knee - 0.035 + k * 0.035, 0xcfd5db);
      band(g, r, 0.74, 1, 0xe4e8ec);
      band(g, r, 0.74, 0.76, A.dark);
      band(g, r, 0.8, 0.815, A.blue);
    }
    shadeBody(g);
  },

  hero(g) {
    const A = ART.hero;
    g.fillStyle = css(A.purple); g.fillRect(0, 0, N, N);
    // Darker side panels with gold piping (torso sides and the outside of each leg).
    for (const u of [0.25, 0.75]) {
      polyUF(g, TORSO, [[u - 0.07, L.beltTop], [u + 0.07, L.beltTop], [u + 0.04, L.armpit], [u - 0.04, L.armpit]], css(A.dark));
      polyUF(g, TORSO, [[u - 0.07, L.beltTop], [u - 0.04, L.armpit]], null, css(A.gold), 3);
      polyUF(g, TORSO, [[u + 0.07, L.beltTop], [u + 0.04, L.armpit]], null, css(A.gold), 3);
    }
    for (const r of LEGS) {
      polyUF(g, r, [[-0.08, 0], [0.08, 0], [0.05, 0.6], [-0.05, 0.6]], css(A.dark));
      polyUF(g, r, [[-0.08, 0], [-0.05, 0.6]], null, css(A.gold), 3);
      polyUF(g, r, [[0.08, 0], [0.05, 0.6]], null, css(A.gold), 3);
      // Gold boots with a pointed top at the front.
      const top = (u) => 0.6 + 0.07 * (0.5 - 0.5 * Math.cos(2 * Math.PI * (u - 0.25)));
      polyUF(g, r, [...edge(r, top), [1, 1.05], [0, 1.05]], css(A.gold), css(mixC(A.gold, 0x6a4a00, 0.4)), 3);
    }
    // Gold gauntlet cuffs that flare at the top.
    for (const r of ARMS) {
      const top = (u) => 0.78 + 0.05 * (0.5 - 0.5 * Math.cos(2 * Math.PI * u));
      polyUF(g, r, [...edge(r, top), [1, 1.05], [0, 1.05]], css(A.gold), css(mixC(A.gold, 0x6a4a00, 0.4)), 3);
    }
    // Chest emblem: a gold disc with a winged B (on both edges of the front seam).
    inRegion(g, TORSO, () => { for (const u0 of [0, 1]) {
      const [x, y] = pt(TORSO, u0, 0.6);
      const sy = TORSO.h / TORSO.len / (TORSO.w / TORSO.circ);   // keep it round on the body
      g.save(); g.translate(x, y); g.scale(1, sy);
      for (const s of [-1, 1]) {
        g.fillStyle = css(A.gold);
        g.beginPath(); g.moveTo(s * 40, -8);
        g.quadraticCurveTo(s * 80, -34, s * 104, -30); g.quadraticCurveTo(s * 90, -14, s * 98, -8);
        g.quadraticCurveTo(s * 80, -4, s * 88, 6); g.quadraticCurveTo(s * 66, 8, s * 40, 16); g.closePath(); g.fill();
      }
      g.beginPath(); g.arc(0, 0, 50, 0, Math.PI * 2);
      g.fillStyle = css(A.gold); g.fill();
      g.lineWidth = 5; g.strokeStyle = css(A.dark); g.stroke();
      g.fillStyle = css(A.purple); g.font = 'bold 66px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('B', 0, 4);
      g.restore();
    } });
    shadeBody(g);
  },

  webslinger(g) {
    const A = ART.webslinger;
    const red = css(A.red), blue = css(A.blue), line = css(A.line);
    g.fillStyle = red; g.fillRect(0, 0, N, N);
    // Webbing over everything that stays red (the blue parts are painted on top).
    webRadial(g, TORSO, 0, L.chest - 0.02, {});
    webRadial(g, TORSO, 1, L.chest - 0.02, {});
    webRadial(g, TORSO, 0.5, L.chest, {});
    for (const r of ARMS) webLimb(g, r, { lines: 8, step: 0.045 });
    for (const r of LEGS) webLimb(g, r, { lines: 10, step: 0.045 });
    // Blue below the belt and on the legs above the boots.
    const bootTop = (u) => 0.62 + 0.05 * (0.5 - 0.5 * Math.cos(2 * Math.PI * (u - 0.25)));
    for (const r of LEGS) polyUF(g, r, [[0, -0.05], [1, -0.05], ...edge(r, bootTop, 1, 0)], blue, line, 3.5);
    polyUF(g, TORSO, [[0, -0.05], [1, -0.05], [1, L.beltBot], [0, L.beltBot]], blue, line, 3);
    // Blue side panels from the belt up to the armpits, pointed at the top.
    for (const u of [0.25, 0.75]) {
      polyUF(g, TORSO, [[u - 0.15, L.beltTop], [u + 0.15, L.beltTop], [u + 0.1, L.armpit - 0.03], [u, L.armpit + 0.07], [u - 0.1, L.armpit - 0.03]], blue, line, 3);
    }
    // Blue under the upper arm, tapering to the elbow.
    for (const r of ARMS) polyUF(g, r, [[0.35, -0.02], [0.65, -0.02], [0.53, L.elbow - 0.06], [0.5, L.elbow], [0.47, L.elbow - 0.06]], blue, line, 3.5);
    // Subtle depth on the blue (a soft vertical sheen).
    for (const r of LEGS) {
      const gr = g.createLinearGradient(r.x, 0, r.x + r.w, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0.0)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.06)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.05)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(r.x, r.y, r.w, r.h * 0.62);
    }
    shadeBody(g);
  },
};

/** Santa-style coat: red top and sleeves, white trim down the front, round the hem, collar and cuffs. */
function coat(g, red, white, { legs, boots, collarGreen }) {
  // Coat over the torso (down to the hips) and the arms.
  polyUF(g, TORSO, [[0, 0.04], [1, 0.04], [1, L.collar], [0, L.collar]], css(red));
  for (const r of ARMS) polyUF(g, r, [[0, 0], [1, 0], [1, 0.9], [0, 0.9]], css(red));
  // A little fabric shading: folds at the elbows and under the arms.
  for (const r of ARMS) {
    const gr = g.createLinearGradient(0, r.y + r.h * 0.42, 0, r.y + r.h * 0.6);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(r.x, r.y + r.h * 0.42, r.w, r.h * 0.18);
  }
  if (legs) for (const r of LEGS) polyUF(g, r, [[0, -0.05], [1, -0.05], [1, 1.05], [0, 1.05]], css(legs));
  // White front placket, hem, collar, cuffs.
  for (const u0 of [0, 1]) polyUF(g, TORSO, [[u0 - 0.035, 0.04], [u0 + 0.035, 0.04], [u0 + 0.035, L.collar], [u0 - 0.035, L.collar]], css(white));
  inRegion(g, TORSO, () => { for (const x of [0, TORSO.w]) fur(g, { ...TORSO, x: x - 0.035 * TORSO.w, w: 0.07 * TORSO.w, circ: 0.07 * TORSO.circ }, { base: white, n: 1.2, len: 0.01, width: 0.004, seed: 31, alpha: 0.6 }); });
  furTrim(g, TORSO, 0.04, 0.15, white, 33);
  furTrim(g, TORSO, L.collar - 0.06, L.collar + 0.02, white, 35);
  if (collarGreen != null) band(g, TORSO, L.collar + 0.02, 1, collarGreen), fur(g, TORSO, { base: collarGreen, f0: L.collar + 0.02, f1: 1, seed: 37, n: 1.6, len: 0.02, alpha: 0.7 });
  else band(g, TORSO, L.collar + 0.02, 1, red);
  for (const r of ARMS) furTrim(g, r, 0.8, 0.95, white, 39 + r.x);
  if (boots != null) {
    for (const r of LEGS) {
      polyUF(g, r, [[0, 0.66], [1, 0.66], [1, 1.05], [0, 1.05]], css(boots));
      const gr = g.createLinearGradient(r.x, 0, r.x + r.w, 0);
      gr.addColorStop(0.15, 'rgba(255,255,255,0)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.18)'); gr.addColorStop(0.35, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(r.x, r.y + r.h * 0.66, r.w, r.h * 0.34);
      furTrim(g, r, 0.6, 0.67, white, 41 + r.x);
    }
  }
  shadeBody(g);
}

const atlasCache = new Map();
/** The body texture (uv1 atlas) for a costume id. */
export function suitAtlas(id) {
  if (atlasCache.has(id)) return atlasCache.get(id);
  const cv = document.createElement('canvas');
  cv.width = N; cv.height = N;
  const g = cv.getContext('2d');
  painters[id](g);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.channel = 1;
  t.anisotropy = 4;
  atlasCache.set(id, t);
  return t;
}

const tileCache = new Map();
/**
 * A small repeating texture for hoods, hats, tails and paws (normal uv channel):
 * kind 'fur' | 'scales' | 'banana' | 'plush' (smooth plush with a soft weave).
 */
export function tileTexture(kind, base, repeat = [4, 2]) {
  const key = `${kind}:${base}:${repeat}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = css(base); g.fillRect(0, 0, S, S);
  const r = { x: 0, y: 0, w: S, h: S, circ: 0.18, len: 0.18 };
  if (kind === 'fur') {
    // Strokes drawn three times across the edges so the tile repeats seamlessly.
    for (const [dx, dy] of [[0, 0], [-S, 0], [S, 0], [0, -S], [0, S]]) {
      g.save(); g.translate(dx, dy);
      fur(g, { ...r, x: 0, y: 0 }, { base, seed: 77, n: 1.3, len: 0.018, width: 0.004, alpha: 0.6 });
      g.restore();
    }
  } else if (kind === 'scales') {
    scales(g, r, { base, size: 0.03 });
  } else if (kind === 'banana') {
    spots(g, r, { color: ART.banana.freckle, n: 6, size: 0.012, alpha: 0.5 });
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  tileCache.set(key, t);
  return t;
}

let capeTex = null;
/** Hero cape: red with a gold border down the sides and along the hem. */
export function capeTexture() {
  if (capeTex) return capeTex;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 512;
  const g = cv.getContext('2d');
  const A = ART.hero;
  g.fillStyle = css(A.cape); g.fillRect(0, 0, 256, 512);
  const gr = g.createLinearGradient(0, 0, 256, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0.12)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.06)'); gr.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 512);
  g.fillStyle = css(A.gold);
  g.fillRect(0, 0, 14, 512); g.fillRect(242, 0, 14, 512); g.fillRect(0, 486, 256, 26);
  g.fillStyle = css(A.dark);
  g.fillRect(14, 0, 4, 486); g.fillRect(238, 0, 4, 486); g.fillRect(14, 482, 228, 4);
  capeTex = new THREE.CanvasTexture(cv);
  capeTex.colorSpace = THREE.SRGBColorSpace;
  capeTex.anisotropy = 4;
  return capeTex;
}
