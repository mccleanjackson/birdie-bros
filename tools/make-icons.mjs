// Generates the PNG app icons procedurally (no image editor needed).
// Usage: node tools/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Scene in unit coordinates (0..1), returns [r,g,b].
function shade(x, y) {
  let c = mix([84, 178, 240], [190, 232, 252], y);                    // sky
  const hill = 0.70 + 0.06 * Math.sin(x * 5.2 + 0.6);
  if (y > hill) c = mix([110, 200, 80], [70, 150, 55], (y - hill) / (1 - hill)); // hill
  // stripes on the hill
  if (y > hill && Math.floor((x * 7 + y * 2) % 2) === 0) c = c.map((v) => v * 0.94);
  // flag pole and flag
  if (Math.abs(x - 0.70) < 0.012 && y > 0.22 && y < 0.72) c = [250, 250, 250];
  const fx = (x - 0.712) / 0.2, fy = (y - 0.22) / 0.14;
  if (fx > 0 && fx < 1 && fy > 0 && fy < 1 - fx * 0.0 && fy < 1 && Math.abs(fy - 0.5) < 0.5 * (1 - fx)) c = [255, 70, 70];
  // golf ball with dimples and soft shading
  const bx = 0.38, by = 0.6, br = 0.2;
  const dx = x - bx, dy = y - by, d = Math.hypot(dx, dy);
  // shadow
  if (Math.hypot((x - bx - 0.03) / 1.2, (y - by - 0.19) / 0.3) < br * 0.9) c = c.map((v) => v * 0.75);
  if (d < br) {
    const nz = Math.sqrt(Math.max(0, 1 - (d / br) ** 2));
    const light = 0.75 + 0.25 * (nz * 0.7 + (-dx - dy) / br * 0.3);
    c = [255 * light, 255 * light, 252 * light];
    const gx = dx / br * 6, gy = dy / br * 6;
    const ddx = gx - Math.round(gx), ddy = gy - Math.round(gy);
    if (Math.hypot(ddx, ddy) < 0.22 && d < br * 0.92) c = c.map((v) => v * 0.88);
  }
  return c;
}

function render(size) {
  const ss = 3, buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let acc = [0, 0, 0];
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const c = shade((x + (sx + 0.5) / ss) / size, (y + (sy + 0.5) / ss) / size);
      acc = acc.map((v, i) => v + c[i]);
    }
    const k = (y * size + x) * 4;
    buf[k] = acc[0] / (ss * ss); buf[k + 1] = acc[1] / (ss * ss); buf[k + 2] = acc[2] / (ss * ss); buf[k + 3] = 255;
  }
  return png(size, size, buf);
}
const out = new URL('../icons/', import.meta.url);
writeFileSync(new URL('icon-512.png', out), render(512));
writeFileSync(new URL('icon-192.png', out), render(192));
writeFileSync(new URL('apple-touch-icon.png', out), render(180));
console.log('icons written');
