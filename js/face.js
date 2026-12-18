// Painted faces. The golfer's head is one smooth sphere and the face (eyes, brows, smile,
// hairline, facial hair) is painted onto a canvas texture, the way stylised animated
// characters are textured, instead of being built from little 3D blobs.
//
// Texture layout: three.js SphereGeometry UVs are equirectangular. The face centre (+z)
// sits at u = 0.25 and the equator at v = 0.5. On a 1024 x 512 canvas one radian of arc
// is W / 2π ≈ 163 px horizontally (at the equator) and H / π ≈ 163 px vertically.
import * as THREE from 'three';

const W = 1024, H = 512;
const PX = W / (Math.PI * 2);        // pixels per radian
const CX = W * 0.25, CY = H * 0.5;   // face centre

/** Facial landmarks as [longitude, latitude] in radians (shared with the 3D glasses). */
export const FACE = {
  eye: { lon: 0.34, lat: -0.02 },
  brow: { lon: 0.36, lat: 0.2 },
  nose: { lat: -0.2 },
  mouth: { lat: -0.44, depth: 0.2, half: 0.26 },
  ear: { lat: -0.06 },
};

const css = (c) => `#${(c >>> 0).toString(16).padStart(6, '0').slice(-6)}`;
function shade(c, k) {
  const r = Math.min(255, ((c >> 16) & 255) * k), g = Math.min(255, ((c >> 8) & 255) * k), b = Math.min(255, (c & 255) * k);
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
function mix(a, b, t) {
  const ch = (s) => [(s >> 16) & 255, (s >> 8) & 255, s & 255];
  const A = ch(a), B = ch(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
}

/** Canvas point for a longitude/latitude (radians from the face centre). */
const P = (lon, lat) => [CX + (lon / Math.cos(lat)) * PX, CY - lat * PX];

/** Draw in "face space" at (lon, lat): 1 unit = 1 radian of arc, y up. */
function at(ctx, lon, lat, fn) {
  const [x, y] = P(lon, lat);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(PX / Math.cos(lat), -PX);
  fn();
  ctx.restore();
}

// The face centre sits at u = 0.25, so longitudes behind the left ear (lon < -π/2) land at
// x < 0. They belong at the right-hand end of the texture (the sphere's UVs wrap there), so
// anything that can reach them is drawn a second time shifted by one texture width.
/** Fill everything above a latitude curve lat(lon) (or below it, when `below`). */
function fillBand(ctx, latAt, below, lonMin = -Math.PI, lonMax = Math.PI) {
  for (const off of [0, W]) {
    if (off && P(lonMin, 0)[0] >= 0) break;
    ctx.save();
    ctx.translate(off, 0);
    fillBandOnce(ctx, latAt, below, lonMin, lonMax);
    ctx.restore();
  }
}
// Bands use P's face-space stretch on the front of the head, easing to the plain wrapped
// mapping toward the back, so lon = -π and lon = +π meet at the same texel (no step at the nape).
const PB = (lon, lat) => {
  const k = Math.max(0, Math.min(1, (2.6 - Math.abs(lon)) / 1.0));
  return [CX + (lon / Math.cos(lat) ** k) * PX, CY - lat * PX];
};
function fillBandOnce(ctx, latAt, below, lonMin, lonMax) {
  ctx.beginPath();
  const steps = 240;
  for (let i = 0; i <= steps; i++) {
    const lon = lonMin + (i / steps) * (lonMax - lonMin);
    const [x, y] = PB(lon, latAt(lon));
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  const edge = below ? H : 0;
  ctx.lineTo(P(lonMax, 0)[0], edge);
  ctx.lineTo(P(lonMin, 0)[0], edge);
  ctx.closePath();
  ctx.fill();
}

/** Piecewise-linear curve through [x, y] points, mirrored for negative x. */
const curve = (pts) => (lon) => {
  const a = Math.min(Math.abs(lon), pts[pts.length - 1][0]);
  for (let i = 1; i < pts.length; i++) {
    if (a <= pts[i][0]) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      return y0 + ((a - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return pts[pts.length - 1][1];
};

// Hairline: high on the forehead, down into sideburns, above the ears, low at the nape.
const hairline = curve([[0, 0.5], [0.85, 0.46], [1.12, 0.3], [1.22, -0.08], [1.36, -0.1], [1.43, 0.14], [1.76, 0.14], [2.05, -0.42], [Math.PI, -0.5]]);
// Top edge of a full beard: under the nose, up the cheeks into the sideburns.
const beardTop = curve([[0, -0.31], [0.22, -0.33], [0.5, -0.2], [0.95, -0.08], [1.25, -0.04], [1.36, -0.1]]);

/** Short strokes so hair reads as hair, not paint. */
function furStrokes(ctx, color, latTop, latBottom, lonMax, n, seed, alpha = 0.5) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    const lon = (rnd() * 2 - 1) * lonMax;
    const top = latTop(lon), bot = latBottom(lon);
    if (top <= bot) continue;
    const lat = bot + rnd() * (top - bot);
    const [x, y] = P(lon, lat);
    const len = 5 + rnd() * 7;
    const ang = Math.PI / 2 + (rnd() - 0.5) * 0.6 + lon * 0.25;
    ctx.lineWidth = 1.4 + rnd() * 1.2;
    for (const off of x < 24 ? [0, W] : [0]) {
      ctx.beginPath();
      ctx.moveTo(x + off, y);
      ctx.lineTo(x + off + Math.cos(ang) * len * 0.4, y + Math.sin(ang) * len);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

const cache = new Map();
/**
 * Texture for a head. opts: { skin, hair, beard: 'none'|'stubble'|'mustache'|'goatee'|'beard'|'wizard', eyes,
 * mask (optional colour: a hero's domino mask across the eyes), rosy (Santa's red nose and cheeks) }.
 */
export function faceTexture({ skin, hair, beard = 'none', eyes = 0x5a3a22, mask = null, rosy = false }) {
  const key = `${skin}:${hair}:${beard}:${eyes}:${mask}:${rosy}`;
  if (cache.has(key)) return cache.get(key);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');

  // Skin with a soft warm shadow under the jaw.
  ctx.fillStyle = css(skin);
  ctx.fillRect(0, 0, W, H);
  const jaw = ctx.createLinearGradient(0, CY + 0.7 * PX, 0, H);
  jaw.addColorStop(0, 'rgba(120,60,40,0)');
  jaw.addColorStop(1, 'rgba(120,60,40,0.22)');
  ctx.fillStyle = jaw;
  ctx.fillRect(0, CY + 0.7 * PX, W, H);

  // Cheek blush.
  for (const sx of [-1, 1]) {
    const [x, y] = P(sx * 0.52, -0.26);
    const g = ctx.createRadialGradient(x, y, 0, x, y, 0.17 * PX);
    g.addColorStop(0, rosy ? 'rgba(235,80,80,0.6)' : 'rgba(240,110,100,0.32)');
    g.addColorStop(1, 'rgba(240,110,100,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 0.2 * PX, y - 0.2 * PX, 0.4 * PX, 0.4 * PX);
  }

  // Hair (the cap hides most of it; sides and back show under hats).
  ctx.fillStyle = css(hair);
  fillBand(ctx, hairline, false);
  furStrokes(ctx, shade(hair, 0.78), () => 1.2, hairline, Math.PI, 700, 7, 0.35);
  furStrokes(ctx, shade(hair, 1.25), () => 1.2, hairline, Math.PI, 400, 3, 0.35);

  // Ears, painted at the sides: a soft darker shape with an inner curl.
  for (const [sx, off] of [[-1, 0], [-1, W], [1, 0]]) {
    ctx.save();
    ctx.translate(off, 0);
    at(ctx, sx * Math.PI / 2, FACE.ear.lat, () => {
      ctx.fillStyle = shade(skin, 0.9);
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.12, 0.19, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 0.022;
      ctx.strokeStyle = shade(skin, 0.72);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(sx * 0.015, 0.0, 0.085, sx > 0 ? -Math.PI * 0.6 : Math.PI * 0.4, sx > 0 ? Math.PI * 0.6 : Math.PI * 1.6);
      ctx.lineWidth = 0.02;
      ctx.stroke();
    });
    ctx.restore();
  }

  // Facial hair.
  const fullBeard = beard === 'beard' || beard === 'wizard';
  if (fullBeard) {
    ctx.fillStyle = css(hair);
    fillBand(ctx, beardTop, true, -1.36, 1.36);
    furStrokes(ctx, shade(hair, 0.86), beardTop, () => -1.4, 1.34, 420, 11, 0.4);
    furStrokes(ctx, shade(hair, 1.2), beardTop, () => -1.4, 1.34, 260, 13, 0.5);
  } else if (beard === 'stubble') {
    ctx.fillStyle = mix(skin, hair, 0.35);
    ctx.globalAlpha = 0.55;
    fillBand(ctx, beardTop, true, -1.36, 1.36);
    ctx.globalAlpha = 1;
    furStrokes(ctx, mix(skin, hair, 0.6), beardTop, () => -1.3, 1.3, 500, 5, 0.6);
  }
  if (beard === 'mustache' || beard === 'goatee' || fullBeard) {
    ctx.fillStyle = fullBeard ? shade(hair, 0.92) : css(hair);
    at(ctx, 0, -0.33, () => {
      ctx.beginPath();
      ctx.moveTo(0, 0.03);
      ctx.bezierCurveTo(0.12, 0.06, 0.22, 0.02, 0.27, -0.07);
      ctx.bezierCurveTo(0.18, -0.06, 0.1, -0.05, 0, -0.03);
      ctx.bezierCurveTo(-0.1, -0.05, -0.18, -0.06, -0.27, -0.07);
      ctx.bezierCurveTo(-0.22, 0.02, -0.12, 0.06, 0, 0.03);
      ctx.fill();
    });
  }
  if (beard === 'goatee') {
    ctx.fillStyle = css(hair);
    at(ctx, 0, -0.78, () => {
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.15, 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Nose: painted with light and shadow so it reads as rounded without sticking out.
  at(ctx, 0, FACE.nose.lat, () => {
    const gr = ctx.createRadialGradient(0.02, 0.03, 0.01, 0, 0, 0.11);
    gr.addColorStop(0, mix(skin, 0xffffff, 0.22));
    gr.addColorStop(0.55, mix(skin, 0xe27a6a, rosy ? 0.6 : 0.18));
    gr.addColorStop(1, mix(skin, 0xe27a6a, 0.0));
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.11, 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-0.07, -0.045);
    ctx.quadraticCurveTo(0, -0.095, 0.07, -0.045);
    ctx.lineWidth = 0.02;
    ctx.lineCap = 'round';
    ctx.strokeStyle = shade(skin, 0.7);
    ctx.stroke();
  });

  // Mouth: a wide open smile with teeth along the top and a tongue.
  at(ctx, 0, FACE.mouth.lat, () => {
    const hw = FACE.mouth.half, d = FACE.mouth.depth;
    const smile = () => {
      ctx.beginPath();
      ctx.moveTo(-hw, 0.02);
      ctx.quadraticCurveTo(0, -0.03, hw, 0.02);
      ctx.bezierCurveTo(hw * 0.85, -d * 0.9, -hw * 0.85, -d * 0.9, -hw, 0.02);
      ctx.closePath();
    };
    smile();
    ctx.fillStyle = '#5b1a1f';
    ctx.fill();
    ctx.save();
    smile();
    ctx.clip();
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(-hw, -0.045, hw * 2, 0.08);
    ctx.fillStyle = '#e56a76';
    ctx.beginPath();
    ctx.ellipse(0, -d * 0.82, hw * 0.5, d * 0.32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    smile();
    ctx.lineWidth = 0.018;
    ctx.strokeStyle = shade(skin, 0.6);
    ctx.stroke();
    // Smile creases.
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sx * hw * 1.02, 0.06);
      ctx.quadraticCurveTo(sx * hw * 1.14, 0.0, sx * hw * 1.04, -0.05);
      ctx.lineWidth = 0.014;
      ctx.strokeStyle = shade(skin, 0.75);
      ctx.stroke();
    }
  });

  // Domino mask: a band across the eyes with swept-up outer corners (the eyes show through).
  if (mask != null) {
    at(ctx, 0, FACE.eye.lat, () => {
      ctx.beginPath();
      ctx.moveTo(0, 0.07);
      ctx.bezierCurveTo(0.18, 0.2, 0.42, 0.2, 0.62, 0.24);
      ctx.bezierCurveTo(0.6, 0.05, 0.55, -0.12, 0.4, -0.16);
      ctx.bezierCurveTo(0.24, -0.19, 0.1, -0.12, 0, -0.07);
      ctx.bezierCurveTo(-0.1, -0.12, -0.24, -0.19, -0.4, -0.16);
      ctx.bezierCurveTo(-0.55, -0.12, -0.6, 0.05, -0.62, 0.24);
      ctx.bezierCurveTo(-0.42, 0.2, -0.18, 0.2, 0, 0.07);
      ctx.closePath();
      ctx.fillStyle = css(mask);
      ctx.fill();
      ctx.lineWidth = 0.014;
      ctx.strokeStyle = shade(mask, 0.6);
      ctx.stroke();
      // A soft sheen on top.
      ctx.beginPath();
      ctx.moveTo(-0.5, 0.15); ctx.bezierCurveTo(-0.3, 0.15, -0.15, 0.12, -0.05, 0.06);
      ctx.moveTo(0.05, 0.06); ctx.bezierCurveTo(0.15, 0.12, 0.3, 0.15, 0.5, 0.15);
      ctx.lineWidth = 0.02; ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.stroke();
    });
  }

  // Eyes: white, iris, pupil, catch-light and a lash line.
  for (const sx of [-1, 1]) {
    at(ctx, sx * FACE.eye.lon, FACE.eye.lat, () => {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.092, 0.122, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 0.012;
      ctx.strokeStyle = 'rgba(60,40,30,0.45)';
      ctx.stroke();
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.092, 0.122, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = css(eyes);
      ctx.beginPath();
      ctx.arc(-sx * 0.012, -0.012, 0.07, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#16100c';
      ctx.beginPath();
      ctx.arc(-sx * 0.012, -0.012, 0.036, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(-sx * 0.012 + 0.025, 0.018, 0.018, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Upper lash line.
      ctx.beginPath();
      ctx.ellipse(0, 0, 0.096, 0.126, 0, Math.PI * 0.12, Math.PI * 0.88);
      ctx.lineWidth = 0.026;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#2a1a12';
      ctx.stroke();
    });
    // Brows.
    at(ctx, sx * FACE.brow.lon, FACE.brow.lat, () => {
      ctx.beginPath();
      ctx.moveTo(-0.11, -0.012 * sx);
      ctx.quadraticCurveTo(0, 0.04, 0.11, 0.012 * sx);
      ctx.lineWidth = 0.05;
      ctx.lineCap = 'round';
      ctx.strokeStyle = hair > 0xdddddd ? shade(hair, 0.8) : shade(hair, 0.9);
      ctx.stroke();
    });
  }

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  cache.set(key, t);
  return t;
}

/**
 * The head shape: a sphere with a gently narrowing jaw and slightly flatter back.
 * Everything that sits on the head (hats, glasses, beards, hoods) is placed with the same
 * analytic functions below (headPoint, facePoint, headInside), so it always fits the skull.
 */
const jawK = (ny) => (ny < 0 ? 1 - 0.17 * ny * ny : 1 - 0.03 * ny * ny);
export function shapeHead(geo, R) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = jawK(y / R);
    p.setXYZ(i, x * k, y, (z < 0 ? z * 0.93 : z) * k);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Point on the (shaped) head surface at a longitude/latitude, pushed out by `out`. */
export function headPoint(R, lon, lat, out = 0, v = new THREE.Vector3()) {
  const y = Math.sin(lat) * R;
  const k = jawK(y / R);
  const r = Math.cos(lat) * R;
  let z = Math.cos(lon) * r;
  if (z < 0) z *= 0.93;
  v.set(Math.sin(lon) * r * k, y, z * k);
  const n = v.clone().normalize();
  return v.addScaledVector(n, out);
}

/**
 * How far a point is inside the bare skull (< 0 inside, > 0 outside), in model units,
 * roughly: the inverse of headPoint's shaping. Used to keep hat shells clear of the head.
 */
export function headInside(R, p) {
  const k = jawK(Math.max(-1, Math.min(1, p.y / R)));
  const x = p.x / k, z = (p.z < 0 ? p.z / 0.93 : p.z) / k;
  return Math.hypot(x, p.y, z) - R;
}

/** Push a point that is closer to the head than `margin` out along the ray from the centre. */
export function pushOffHead(R, v, margin) {
  if (headInside(R, v) >= margin) return v;
  const len = v.length();
  if (len < 1e-9) return v.set(0, R + margin, 0);
  const d = v.clone().divideScalar(len);
  let lo = len, hi = R * 1.6 + margin;
  for (let k = 0; k < 24; k++) {
    const m = (lo + hi) / 2;
    if (headInside(R, v.copy(d).multiplyScalar(m)) < margin) lo = m; else hi = m;
  }
  return v.copy(d).multiplyScalar(hi);
}

// The nose: a small rounded bump (narrow bridge between the eyes, a round ball at the tip)
// built as its own little mesh that reads the head texture, so it is always skin (or mask,
// or fur) coloured. Radians across the face and model units out of the skin.
export const NOSE = { top: 0.07, tip: -0.19, base: -0.29, wBridge: 0.05, wTip: 0.105, h: 0.021 };
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Nose height above the skin at a longitude/latitude (0 off the nose). Scales with R / 0.15. */
export function noseHeight(R, lon, lat) {
  if (lat > NOSE.top || lat < NOSE.base) return 0;
  const up = sstep(NOSE.top, NOSE.tip, lat), down = sstep(NOSE.base, NOSE.tip + 0.04, lat);
  const w = NOSE.wBridge + (NOSE.wTip - NOSE.wBridge) * up;
  const x = lon / w;
  if (Math.abs(x) >= 1) return 0;
  const across = (1 - x * x) ** 2;
  return (R / 0.15) * NOSE.h * up ** 1.4 * down * across;
}
/** Point on the face including the nose (glasses rest on it). */
export function facePoint(R, lon, lat, out = 0, v = new THREE.Vector3()) {
  return headPoint(R, lon, lat, out + noseHeight(R, lon, lat), v);
}
/** The nose mesh, UV-mapped into the same equirectangular head texture. */
export function noseGeometry(R) {
  const NU = 14, NV = 18, lon0 = -NOSE.wTip, lon1 = NOSE.wTip, lat0 = NOSE.base, lat1 = NOSE.top;
  const pos = [], uv = [], idx = [], v = new THREE.Vector3();
  for (let j = 0; j <= NV; j++) {
    for (let i = 0; i <= NU; i++) {
      const lon = lon0 + (lon1 - lon0) * (i / NU), lat = lat0 + (lat1 - lat0) * (j / NV);
      // Sunk a hair below the skin at its edge, so the seam hides inside the head.
      headPoint(R, lon, lat, noseHeight(R, lon, lat) - 0.0015 * (R / 0.15), v);
      pos.push(v.x, v.y, v.z);
      uv.push(0.25 + lon / (Math.PI * 2), 0.5 + lat / Math.PI);
    }
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
    const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Where hats sit: a band that is high on the forehead, above the ears at the sides and low
 * at the back of the head (latitude in radians at each longitude). Every hat is built from it.
 */
export const HAT_LINE = { front: 0.4, back: 0.03 };
export function hatLat(lon, front = HAT_LINE.front, back = HAT_LINE.back) {
  const c = Math.cos(lon);
  return (front + back) / 2 + ((front - back) / 2) * c;
}

const maskCache = new Map();
/**
 * Full-head mask (no face showing), painted in the same equirectangular layout as
 * faceTexture: base colour, optional web lines radiating from between the eyes, and big
 * white lens eyes with thick dark rims. opts: { base, web, lens: bool, eyeColor }.
 */
export function maskTexture({ base, web = null, lens = true, rim = 0x111111, eyeColor = 0xffffff }) {
  const key = `${base}:${web}:${lens}:${rim}:${eyeColor}`;
  if (maskCache.has(key)) return maskCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = css(base);
  ctx.fillRect(0, 0, W, H);
  // Soft shading under the jaw so the mask still reads as a head.
  const jaw = ctx.createLinearGradient(0, CY + 0.6 * PX, 0, H);
  jaw.addColorStop(0, 'rgba(0,0,0,0)');
  jaw.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = jaw;
  ctx.fillRect(0, CY + 0.6 * PX, W, H);

  if (web !== null) {
    const c0 = { lon: 0, lat: -0.04 };
    const pt = (r, th) => {
      const lat = Math.max(-1.45, Math.min(1.45, c0.lat + r * Math.sin(th)));
      return P(c0.lon + r * Math.cos(th), lat);
    };
    const poly = (pts) => {
      for (const off of [-W, 0, W]) {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + off, y) : ctx.moveTo(x + off, y)));
        ctx.stroke();
      }
    };
    ctx.strokeStyle = css(web);
    ctx.lineWidth = 2.8;
    ctx.lineJoin = 'round';
    const N = 16;
    for (let k = 0; k < N; k++) {
      const th = (k / N) * Math.PI * 2, pts = [];
      for (let r = 0; r <= 3.3; r += 0.05) pts.push(pt(r, th));
      poly(pts);
    }
    for (let j = 1; j <= 16; j++) {
      const r = j * 0.2, pts = [];
      for (let k = 0; k <= N; k++) {
        const th0 = (k / N) * Math.PI * 2, th1 = ((k + 1) / N) * Math.PI * 2;
        for (let s = 0; s < 8; s++) {
          const u = s / 8, th = th0 + (th1 - th0) * u;
          pts.push(pt(r * (1 - 0.09 * Math.sin(u * Math.PI)), th));   // strands sag toward the centre
        }
      }
      poly(pts);
    }
  }
  if (lens) {
    // Big almond lenses: pointed toward the nose, rounded and lifted at the outer corner,
    // with a thick dark rim and a soft sheen.
    const lensPath = (k) => {
      ctx.beginPath();
      ctx.moveTo(-0.17 * k, -0.07 * k);
      ctx.bezierCurveTo(-0.1 * k, 0.1 * k, 0.1 * k, 0.2 * k, 0.21 * k, 0.15 * k);
      ctx.bezierCurveTo(0.29 * k, 0.11 * k, 0.27 * k, -0.06 * k, 0.17 * k, -0.11 * k);
      ctx.bezierCurveTo(0.06 * k, -0.15 * k, -0.08 * k, -0.12 * k, -0.17 * k, -0.07 * k);
      ctx.closePath();
    };
    for (const sx of [-1, 1]) {
      at(ctx, sx * 0.34, FACE.eye.lat + 0.05, () => {
        ctx.scale(sx, 1);
        ctx.rotate(0.14);
        lensPath(1.5);
        ctx.fillStyle = css(rim);
        ctx.fill();
        lensPath(1.16);
        ctx.fillStyle = css(eyeColor);
        ctx.fill();
        ctx.save();
        lensPath(1.16);
        ctx.clip();
        const gr = ctx.createLinearGradient(0, 0.15, 0, -0.12);
        gr.addColorStop(0, 'rgba(255,255,255,0)');
        gr.addColorStop(1, 'rgba(150,170,200,0.35)');
        ctx.fillStyle = gr;
        ctx.fillRect(-0.3, -0.2, 0.6, 0.4);
        ctx.restore();
      });
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  maskCache.set(key, t);
  return t;
}

const grumpCache = new Map();
/**
 * The green grump's face: shaggy fur all over, heavy scowling brows, yellow eyes with red
 * irises under sly half-closed lids, a dark little nose and an enormous sneaky grin.
 * opts: { fur, eye, iris }.
 */
export function grumpFaceTexture({ fur, eye = 0xf2e14c, iris = 0xd3202a }) {
  const key = `${fur}:${eye}:${iris}`;
  if (grumpCache.has(key)) return grumpCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  const dark = shade(fur, 0.55), deep = shade(fur, 0.4);
  ctx.fillStyle = css(fur);
  ctx.fillRect(0, 0, W, H);
  // Lighter muzzle round the mouth, darker round the eyes.
  at(ctx, 0, -0.42, () => {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.6);
    g.addColorStop(0, mix(fur, 0xffffaa, 0.22)); g.addColorStop(1, mix(fur, 0xffffaa, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 0.75, 0.45, 0, 0, Math.PI * 2); ctx.fill();
  });
  for (const sx of [-1, 1]) {
    at(ctx, sx * 0.31, 0.02, () => {
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.22);
      g.addColorStop(0, 'rgba(30,50,0,0.35)'); g.addColorStop(1, 'rgba(30,50,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 0.24, 0.2, 0, 0, Math.PI * 2); ctx.fill();
    });
  }
  // Shaggy fur everywhere (two shades), denser on the cheeks.
  const all = () => 1.6, none = () => -1.6;
  furStrokes(ctx, shade(fur, 0.72), all, none, Math.PI, 2600, 17, 0.45);
  furStrokes(ctx, mix(fur, 0xffffcc, 0.3), all, none, Math.PI, 1400, 19, 0.4);
  for (const sx of [-1, 1]) {
    // Cheek tufts flicking outward.
    at(ctx, sx * 0.85, -0.38, () => {
      ctx.fillStyle = shade(fur, 0.85);
      ctx.beginPath();
      ctx.moveTo(-sx * 0.1, 0.12);
      for (let i = 0; i < 4; i++) ctx.lineTo(sx * (0.1 + i * 0.03), 0.08 - i * 0.07), ctx.lineTo(-sx * 0.02, 0.04 - i * 0.07);
      ctx.closePath(); ctx.fill();
    });
  }

  // The grin: very wide, corners curled up into the cheeks, one side higher (a smirk).
  at(ctx, 0, -0.4, () => {
    const grin = () => {
      ctx.beginPath();
      ctx.moveTo(-0.6, 0.15);
      ctx.bezierCurveTo(-0.35, -0.02, 0.3, -0.04, 0.64, 0.24);
      ctx.bezierCurveTo(0.42, -0.14, 0.2, -0.2, 0, -0.2);
      ctx.bezierCurveTo(-0.25, -0.2, -0.42, -0.1, -0.6, 0.15);
      ctx.closePath();
    };
    grin();
    ctx.fillStyle = '#2b1c10';
    ctx.fill();
    ctx.save();
    grin(); ctx.clip();
    ctx.fillStyle = '#f1ecb4';
    ctx.beginPath();
    ctx.moveTo(-0.6, 0.15); ctx.bezierCurveTo(-0.35, -0.02, 0.3, -0.04, 0.64, 0.24);
    ctx.lineTo(0.64, 0.12); ctx.bezierCurveTo(0.3, -0.12, -0.35, -0.1, -0.6, 0.06); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(80,70,20,0.6)'; ctx.lineWidth = 0.012;
    for (let x = -0.45; x < 0.6; x += 0.1) { ctx.beginPath(); ctx.moveTo(x, 0.2); ctx.lineTo(x + 0.01, -0.09); ctx.stroke(); }
    ctx.restore();
    grin();
    ctx.lineWidth = 0.028; ctx.lineJoin = 'round'; ctx.strokeStyle = deep; ctx.stroke();
    // Curled corners and smile creases.
    ctx.lineCap = 'round'; ctx.lineWidth = 0.026;
    ctx.beginPath(); ctx.moveTo(0.64, 0.24); ctx.quadraticCurveTo(0.74, 0.32, 0.7, 0.42); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.6, 0.15); ctx.quadraticCurveTo(-0.7, 0.22, -0.67, 0.32); ctx.stroke();
    ctx.lineWidth = 0.016; ctx.strokeStyle = dark;
    ctx.beginPath(); ctx.moveTo(0.5, 0.42); ctx.quadraticCurveTo(0.62, 0.3, 0.78, 0.3); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-0.46, 0.36); ctx.quadraticCurveTo(-0.58, 0.26, -0.72, 0.25); ctx.stroke();
  });

  // Nose: a small dark button with a shine.
  at(ctx, 0, -0.16, () => {
    ctx.fillStyle = deep;
    ctx.beginPath(); ctx.ellipse(0, 0, 0.09, 0.065, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.ellipse(-0.025, 0.025, 0.03, 0.018, 0, 0, Math.PI * 2); ctx.fill();
  });

  // Eyes: yellow, red irises glancing sideways, heavy lids slanting down to the nose.
  for (const sx of [-1, 1]) {
    at(ctx, sx * 0.31, 0.0, () => {
      const ex = 0.12, ey = 0.1;
      ctx.fillStyle = css(eye);
      ctx.beginPath(); ctx.ellipse(0, 0, ex, ey, 0, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.beginPath(); ctx.ellipse(0, 0, ex, ey, 0, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = css(iris);
      ctx.beginPath(); ctx.arc(0.045, -0.015, 0.058, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#140a06';
      ctx.beginPath(); ctx.arc(0.05, -0.015, 0.026, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(0.065, 0.005, 0.012, 0, Math.PI * 2); ctx.fill();
      // Lid: covers the top, lower toward the nose (inner side is -sx).
      ctx.fillStyle = shade(fur, 0.8);
      ctx.beginPath();
      ctx.moveTo(-ex * 1.2, -0.005 * 0 + (sx > 0 ? -0.01 : 0.045));
      ctx.lineTo(ex * 1.2, sx > 0 ? 0.045 : -0.01);
      ctx.lineTo(ex * 1.2, 0.2); ctx.lineTo(-ex * 1.2, 0.2); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.lineWidth = 0.022; ctx.strokeStyle = deep;
      ctx.beginPath(); ctx.moveTo(-ex * 1.05, sx > 0 ? -0.01 : 0.045); ctx.lineTo(ex * 1.05, sx > 0 ? 0.045 : -0.01); ctx.stroke();
      ctx.lineWidth = 0.012;
      ctx.beginPath(); ctx.ellipse(0, 0, ex, ey, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    });
    // Heavy brows: thick, shaggy, slanting down to the nose.
    at(ctx, sx * 0.3, 0.19, () => {
      ctx.fillStyle = deep;
      ctx.beginPath();
      ctx.moveTo(-sx * 0.2, -0.04);
      ctx.quadraticCurveTo(0, 0.02, sx * 0.2, 0.1);
      for (let i = 0; i < 6; i++) {
        const x = sx * (0.2 - i * 0.08);
        ctx.lineTo(x - sx * 0.02, 0.15 - i * 0.025 + 0.03);
        ctx.lineTo(x - sx * 0.06, 0.11 - i * 0.025);
      }
      ctx.lineTo(-sx * 0.24, 0.0);
      ctx.closePath();
      ctx.fill();
    });
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  grumpCache.set(key, t);
  return t;
}
