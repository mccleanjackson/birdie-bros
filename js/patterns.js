// Fabric patterns drawn on a canvas: used as clothing textures on the golfer and as
// swatches in the Locker. Everything is generated in code, so there are no image files.
import * as THREE from 'three';
import { mulberry32 } from './util.js';

const css = (c) => `#${c.toString(16).padStart(6, '0')}`;
const mix = (a, b, t) => {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
};

/** Draw a pattern into a 2D context of size n. */
function draw(c, n, pattern, c1, c2) {
  c.fillStyle = css(c1);
  c.fillRect(0, 0, n, n);
  const k = n / 256;
  const rnd = mulberry32(7);
  switch (pattern) {
    case 'stripes': {
      c.fillStyle = css(c2);
      for (let y = 0; y < n; y += 64 * k) c.fillRect(0, y, n, 26 * k);
      break;
    }
    case 'pinstripe': {
      c.fillStyle = css(c2);
      for (let x = 0; x < n; x += 32 * k) c.fillRect(x, 0, 3 * k, n);
      break;
    }
    case 'band': {
      // One wide band across the chest (texture isn't repeated vertically for this one).
      c.fillStyle = css(c2);
      c.fillRect(0, n * 0.22, n, n * 0.16);
      c.fillStyle = css(mix(c2, 0xffffff, 0.6));
      c.fillRect(0, n * 0.4, n, n * 0.03);
      break;
    }
    case 'dots': {
      c.fillStyle = css(c2);
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        c.beginPath();
        c.arc((x + (y % 2) * 0.5 + 0.25) * 64 * k, (y + 0.5) * 64 * k, 11 * k, 0, Math.PI * 2);
        c.fill();
      }
      break;
    }
    case 'plaid': {
      c.globalAlpha = 0.55;
      c.fillStyle = css(c2);
      for (let i = 0; i < n; i += 128 * k) { c.fillRect(i + 20 * k, 0, 52 * k, n); c.fillRect(0, i + 20 * k, n, 52 * k); }
      c.globalAlpha = 0.8;
      c.fillStyle = css(mix(c1, 0x000000, 0.45));
      for (let i = 0; i < n; i += 128 * k) { c.fillRect(i + 92 * k, 0, 8 * k, n); c.fillRect(0, i + 92 * k, n, 8 * k); }
      c.fillStyle = '#ffffff';
      c.globalAlpha = 0.6;
      for (let i = 0; i < n; i += 128 * k) { c.fillRect(i + 44 * k, 0, 3 * k, n); c.fillRect(0, i + 44 * k, n, 3 * k); }
      c.globalAlpha = 1;
      break;
    }
    case 'argyle': {
      c.fillStyle = css(c2);
      const s = 128 * k;
      for (let y = -1; y < 3; y++) for (let x = -1; x < 3; x++) {
        if ((x + y) % 2) continue;
        c.beginPath();
        c.moveTo(x * s + s / 2, y * s); c.lineTo(x * s + s, y * s + s / 2);
        c.lineTo(x * s + s / 2, y * s + s); c.lineTo(x * s, y * s + s / 2);
        c.fill();
      }
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2.5 * k;
      c.setLineDash([8 * k, 6 * k]);
      for (let i = -2; i < 4; i++) {
        c.beginPath(); c.moveTo(i * s, 0); c.lineTo(i * s + n, n); c.stroke();
        c.beginPath(); c.moveTo(i * s + n, 0); c.lineTo(i * s, n); c.stroke();
      }
      c.setLineDash([]);
      break;
    }
    case 'camo': {
      const cols = [c2, mix(c1, c2, 0.5), mix(c2, 0x000000, 0.35)];
      for (let i = 0; i < 40; i++) {
        c.fillStyle = css(cols[i % 3]);
        const x = rnd() * n, y = rnd() * n, r = (18 + rnd() * 26) * k;
        c.beginPath();
        for (let a = 0; a < Math.PI * 2; a += 0.6) {
          const rr = r * (0.6 + rnd() * 0.6);
          const px = x + Math.cos(a) * rr * 1.4, py = y + Math.sin(a) * rr;
          if (a === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.fill();
      }
      break;
    }
    case 'floral': {
      // Hawaiian: big flowers and leaves.
      for (let i = 0; i < 9; i++) {
        const x = rnd() * n, y = rnd() * n;
        c.fillStyle = css(mix(c1, 0x0a5a2a, 0.55));
        c.beginPath(); c.ellipse(x + 18 * k, y + 14 * k, 26 * k, 9 * k, rnd() * 3, 0, Math.PI * 2); c.fill();
        c.fillStyle = css(i % 3 === 0 ? 0xffffff : c2);
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2;
          c.beginPath(); c.ellipse(x + Math.cos(a) * 11 * k, y + Math.sin(a) * 11 * k, 10 * k, 6 * k, a, 0, Math.PI * 2); c.fill();
        }
        c.fillStyle = '#ffd34d';
        c.beginPath(); c.arc(x, y, 5 * k, 0, Math.PI * 2); c.fill();
      }
      break;
    }
    case 'checker': {
      c.fillStyle = css(c2);
      const s = 32 * k;
      for (let y = 0; y < n / s; y++) for (let x = 0; x < n / s; x++) if ((x + y) % 2) c.fillRect(x * s, y * s, s, s);
      break;
    }
    case 'ombre': {
      const g = c.createLinearGradient(0, 0, 0, n);
      g.addColorStop(0, css(c2)); g.addColorStop(1, css(c1));
      c.fillStyle = g; c.fillRect(0, 0, n, n);
      break;
    }
    case 'stars': {
      c.fillStyle = css(c2);
      for (let i = 0; i < 10; i++) {
        const x = ((i % 4) + (Math.floor(i / 4) % 2) * 0.5 + 0.25) * 64 * k, y = (Math.floor(i / 4) * 0.33 + 0.18) * n;
        const r = 12 * k;
        c.beginPath();
        for (let p = 0; p < 10; p++) {
          const a = -Math.PI / 2 + (p / 10) * Math.PI * 2, rr = p % 2 ? r * 0.45 : r;
          c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        }
        c.fill();
      }
      break;
    }
    case 'jungle': {
      c.fillStyle = css(c2);
      for (let i = 0; i < 9; i++) {
        const y = (i / 9) * n + rnd() * 10 * k;
        c.beginPath();
        c.moveTo(0, y);
        for (let x = 0; x <= n; x += 32 * k) c.lineTo(x, y + Math.sin(x * 0.05 + i) * 8 * k + (rnd() - 0.5) * 6 * k);
        c.lineTo(n, y + 10 * k);
        for (let x = n; x >= 0; x -= 32 * k) c.lineTo(x, y + 10 * k + Math.sin(x * 0.05 + i) * 6 * k);
        c.fill();
      }
      break;
    }
    default: break;
  }
}

const texCache = new Map();
/** A repeating texture for an item with { pattern, color, color2 }, or null for solid colours. */
export function patternTexture(item) {
  if (!item?.pattern || item.pattern === 'solid') return null;
  const key = `${item.pattern}:${item.color}:${item.color2}`;
  if (texCache.has(key)) return texCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  draw(cv.getContext('2d'), 256, item.pattern, item.color, item.color2 ?? 0xffffff);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const single = item.pattern === 'band' || item.pattern === 'ombre';
  t.repeat.set(single ? 1 : 4, single ? 1 : 2);
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

const swatchCache = new Map();
/** CSS background for a Locker swatch. */
export function patternSwatch(item) {
  if (!item?.pattern || item.pattern === 'solid') return css(item.color);
  const key = `${item.pattern}:${item.color}:${item.color2}`;
  if (!swatchCache.has(key)) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 96;
    draw(cv.getContext('2d'), 96, item.pattern, item.color, item.color2 ?? 0xffffff);
    swatchCache.set(key, `url(${cv.toDataURL()}) center/cover`);
  }
  return swatchCache.get(key);
}

const shirtCache = new Map();
/**
 * Torso texture for a polo: the fabric (pattern tiled, or solid) with the placket, buttons
 * and the points of the collar painted on (the collar band itself is part of the body
 * mesh). Torso UVs: u round the body (0 / 1 = chest centre, 0.25 = lead side, 0.5 = back),
 * v up the body (0 = crotch, 1 = top of the neck). layout.hemV / layout.neckV give the
 * belt line and the collar base in v.
 */
export function shirtTexture(item, trim, layout = { hemV: 0.33, neckV: 0.83 }) {
  const key = `${item.id}:${trim}:${layout.hemV.toFixed(3)}:${layout.neckV.toFixed(3)}`;
  if (shirtCache.has(key)) return shirtCache.get(key);
  const W = 1024, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const pat = patternTexture(item);
  if (pat) {
    const single = item.pattern === 'band' || item.pattern === 'ombre';
    if (single) {
      // One band across the chest: stretch the swatch over the shirt only.
      const top = H * (1 - layout.neckV), bot = H * (1 - layout.hemV);
      g.fillStyle = css(item.color);
      g.fillRect(0, 0, W, H);
      g.drawImage(pat.image, 0, top, W, bot - top);
    } else {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) g.drawImage(pat.image, (i * W) / 4, (j * H) / 2, W / 4, H / 2);
    }
  } else {
    g.fillStyle = css(item.color);
    g.fillRect(0, 0, W, H);
  }
  const y = (v) => H * (1 - v);
  const span = layout.neckV - layout.hemV;
  // Soft fold shading toward the waist.
  const sh = g.createLinearGradient(0, y(layout.neckV), 0, y(layout.hemV));
  sh.addColorStop(0, 'rgba(0,0,0,0)');
  sh.addColorStop(0.6, 'rgba(0,0,0,0.04)');
  sh.addColorStop(1, 'rgba(0,0,0,0.1)');
  g.fillStyle = sh;
  g.fillRect(0, 0, W, H);
  const tc = css(trim);
  for (const x0 of [0, W]) {
    // Placket and buttons down the chest.
    g.fillStyle = tc;
    g.fillRect(x0 - W * 0.011, y(layout.neckV), W * 0.022, span * 0.3 * H);
    g.fillStyle = 'rgba(0,0,0,0.16)';
    g.fillRect(x0 - W * 0.011, y(layout.neckV) + span * 0.3 * H - 2, W * 0.022, 3);
    g.fillStyle = '#ffffff';
    for (const k of [0.1, 0.21]) { g.beginPath(); g.arc(x0, y(layout.neckV - span * k), 5, 0, Math.PI * 2); g.fill(); }
    // Collar points lying on the chest either side of the placket.
    for (const sx of [-1, 1]) {
      g.beginPath();
      g.moveTo(x0 + sx * W * 0.004, y(layout.neckV) - 2);
      g.lineTo(x0 + sx * W * 0.062, y(layout.neckV) - 2);
      g.lineTo(x0 + sx * W * 0.026, y(layout.neckV - span * 0.17));
      g.closePath();
      g.fillStyle = tc;
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.22)';
      g.lineWidth = 2.5;
      g.stroke();
    }
  }
  // A thin shadow line under the collar band all the way round.
  g.fillStyle = 'rgba(0,0,0,0.14)';
  g.fillRect(0, y(layout.neckV) - 1, W, 4);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 4;
  shirtCache.set(key, t);
  return t;
}
