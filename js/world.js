// Builds the Three.js scene for a hole: sky, terrain, green, water, props, flag.
import * as THREE from 'three';
import { S, CUP_R } from './physics.js';
import { mulberry32, hashSeed, smoothstep } from './util.js';
import { ellipseQ, terrainVisualHeights, bunkerPatches, greenCell, burnCell, bunkerStep, GREEN_LIFT, BUNKER_LIFT } from './hole.js';

const TEX_MAX = 2048;

// ---------- Renderer & shared scene ----------
export function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return renderer;
}

export function createSky(theme) {
  const geo = new THREE.SphereGeometry(4000, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(theme.sky[0]) }, bottom: { value: new THREE.Color(theme.sky[1]) } },
    vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 top; uniform vec3 bottom; varying vec3 vP;
      void main(){ float h = clamp(vP.y * 2.2 + 0.05, 0.0, 1.0); gl_FragColor = vec4(mix(bottom, top, pow(h, 0.7)), 1.0); }`,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -10;
  return sky;
}

export function addLights(scene) {
  const hemi = new THREE.HemisphereLight(0xeaf6ff, 0x6a8f4a, 1.0);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff3dc, 2.7);
  sun.position.set(-70, 95, -45);
  // Real-time shadows in a box that follows the action (see aimShadows).
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -SHADOW_BOX; sc.right = SHADOW_BOX; sc.top = SHADOW_BOX; sc.bottom = -SHADOW_BOX;
  sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  scene.userData.sun = sun;
  return { hemi, sun };
}

const SHADOW_BOX = 40;           // half-size of the shadow area, yards
const SUN_OFFSET = new THREE.Vector3(-70, 95, -45).normalize().multiplyScalar(160);
/** Centre the sun's shadow box on `focus` (snapped to texels so shadows don't shimmer). */
export function aimShadows(scene, focus) {
  const sun = scene.userData.sun;
  if (!sun) return;
  const texel = (SHADOW_BOX * 2) / sun.shadow.mapSize.x;
  const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
  sun.target.position.set(fx, focus.y, fz);
  sun.position.set(fx + SUN_OFFSET.x, focus.y + SUN_OFFSET.y, fz + SUN_OFFSET.z);
  sun.target.updateMatrixWorld();
}

/**
 * Fine grass/dirt grain tiled in world space and multiplied over a material's map, so the
 * ground stays crisp up close even though the hole texture itself covers hundreds of yards.
 */
let detailTex = null;
function getDetailTexture() {
  if (detailTex) return detailTex;
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d');
  g.fillStyle = 'rgb(128,128,128)';
  g.fillRect(0, 0, N, N);
  const rand = mulberry32(77);
  // Soft mottling.
  for (let i = 0; i < 260; i++) {
    const x = rand() * N, y = rand() * N, r = 6 + rand() * 18, v = 128 + (rand() - 0.5) * 26;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(${v},${v},${v},0.5)`);
    grd.addColorStop(1, `rgba(${v},${v},${v},0)`);
    for (const [ox, oy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]]) { g.fillStyle = grd; g.save(); g.translate(ox, oy); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore(); }
  }
  // Grass blades: short light and dark strokes.
  for (let i = 0; i < 5200; i++) {
    const x = rand() * N, y = rand() * N, len = 1.5 + rand() * 3.5, a = -Math.PI / 2 + (rand() - 0.5) * 0.9;
    const v = rand() < 0.5 ? 90 + rand() * 25 : 150 + rand() * 40;
    g.strokeStyle = `rgba(${v},${v},${v},0.55)`;
    g.lineWidth = 0.6 + rand() * 0.6;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
  }
  detailTex = new THREE.CanvasTexture(cv);
  detailTex.wrapS = detailTex.wrapT = THREE.RepeatWrapping;
  detailTex.anisotropy = 8;
  return detailTex;
}

/**
 * Add the world-space detail grain to a Lambert material (scale = repeats per yard).
 * clip: optionally cut the surface along an ellipse, exactly and per pixel (no texture-alpha
 * fringes): { e: ellipse, keep: 'inside' | 'outside', q: edge (1 = the ellipse itself) }.
 */
function addDetail(mat, scale = 0.45, strength = 0.55, clip = null) {
  const tex = getDetailTexture();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.detailMap = { value: tex };
    let clipCode = '';
    if (clip) {
      const { e } = clip;
      sh.uniforms.clipE = { value: new THREE.Vector4(e.x, e.z, 1 / e.a, 1 / e.b) };
      sh.uniforms.clipR = { value: new THREE.Vector2(Math.cos(e.rot), Math.sin(e.rot)) };
      clipCode = `{
        vec2 cd = vDetailPos.xz - clipE.xy;
        vec2 cl = vec2(cd.x * clipR.x - cd.y * clipR.y, cd.x * clipR.y + cd.y * clipR.x) * clipE.zw;
        if (length(cl) ${clip.keep === 'inside' ? '>' : '<'} ${(clip.q ?? 1).toFixed(4)}) discard;
      }`;
    }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDetailPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D detailMap;\nvarying vec3 vDetailPos;${clip ? '\nuniform vec4 clipE;\nuniform vec2 clipR;' : ''}`)
      .replace('#include <map_fragment>', `${clipCode}
        #include <map_fragment>
        vec3 d1 = texture2D(detailMap, vDetailPos.xz * ${scale.toFixed(3)}).rgb;
        vec3 d2 = texture2D(detailMap, vDetailPos.xz * ${(scale * 0.137).toFixed(4)} + 0.37).rgb;
        float dist = length(vDetailPos - cameraPosition);
        float fade = 1.0 - smoothstep(25.0, 140.0, dist);
        vec3 det = mix(vec3(1.0), d1 * 2.0, ${strength.toFixed(2)} * fade) * mix(vec3(1.0), d2 * 2.0, 0.35);
        diffuseColor.rgb *= det;`);
  };
  mat.customProgramCacheKey = () => `detail${scale}${strength}${clip ? clip.keep + (clip.q ?? 1) : ''}`;
  return mat;
}
// Direction shadows are baked toward (matches the sun above).
const SHADOW_DIR = { x: 0.45, z: 0.3 };

// ---------- Hole texture ----------
function hex(c) { return typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : c; }

function drawHoleTexture(hole) {
  const t = hole.theme;
  const b = hole.bounds;
  const W = b.maxX - b.minX, H = b.maxZ - b.minZ;
  const sc = Math.min(TEX_MAX / W, TEX_MAX / H, 4);
  const cw = Math.round(W * sc), ch = Math.round(H * sc);
  const cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  const g = cv.getContext('2d');
  const X = (x) => (x - b.minX) * sc;
  const Z = (z) => (z - b.minZ) * sc;
  const rand = mulberry32(hashSeed('tex', hole.course.id, hole.index));
  const desert = hole.course.theme === 'desert';
  const links = hole.course.theme === 'links';

  const ellipse = (ctx, e, grow, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(X(e.x), Z(e.z), (e.a + grow) * sc, (e.b + grow) * sc, -e.rot, 0, Math.PI * 2);
    ctx.fill();
  };
  const stripes = (ctx, color, band) => {
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = color;
    for (let z = b.minZ; z < b.maxZ; z += band * 2) ctx.fillRect(0, Z(z), cw, band * sc);
    ctx.restore();
  };
  const layer = () => {
    const c = document.createElement('canvas');
    c.width = cw; c.height = ch;
    return c;
  };

  // Base ground with speckles.
  g.fillStyle = desert ? t.waste : t.ground;
  g.fillRect(0, 0, cw, ch);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)';
    const r = (0.6 + rand() * 2.2) * sc;
    g.beginPath(); g.arc(rand() * cw, rand() * ch, r, 0, 6.283); g.fill();
  }
  if (links) {
    // Fescue: broad drifts of greener and paler grass, then windblown wisps, all leaning one way.
    for (let i = 0; i < 260; i++) {
      const x = rand() * cw, y = rand() * ch, r = (8 + rand() * 22) * sc;
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      const c = rand() < 0.5 ? '120,140,62' : '226,205,140';
      grd.addColorStop(0, `rgba(${c},0.22)`); grd.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = grd; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const lean = rand() * Math.PI;
    g.lineCap = 'round';
    for (let i = 0; i < 16000; i++) {
      const x = rand() * cw, y = rand() * ch, len = (0.8 + rand() * 2.2) * sc, a = lean + (rand() - 0.5) * 0.7;
      g.strokeStyle = rand() < 0.55 ? 'rgba(250,236,180,0.16)' : 'rgba(84,78,30,0.12)';
      g.lineWidth = (0.18 + rand() * 0.25) * sc;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    }
  }

  // Ocean beach and sea: the bands surface() uses (a lateral distance from the hole's line on
  // the ocean side), drawn as exact offset curves so the shore is smooth, not stair-stepped.
  if (hole.ocean) {
    const P = hole.path, side = hole.ocean.side, n = P.length;
    const dir = (a, b) => { const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1; return { x: dx / l, z: dz / l }; };
    const t0 = dir(P[0], P[1]), t1 = dir(P[n - 2], P[n - 1]);
    const pts = [{ x: P[0].x - t0.x * 900, z: P[0].z - t0.z * 900 }, ...P, { x: P[n - 1].x + t1.x * 900, z: P[n - 1].z + t1.z * 900 }];
    const band = (latOff, color) => {
      const od = hole.ocean.at, lat = od(0) + latOff, latEnd = od(hole.length) + latOff;
      const c = layer(), cx = c.getContext('2d');
      // The ocean's side of the line...
      cx.beginPath();
      pts.forEach((p, i) => (i ? cx.lineTo(X(p.x), Z(p.z)) : cx.moveTo(X(p.x), Z(p.z))));
      for (let i = pts.length - 1; i >= 0; i--) {
        const d = dir(pts[Math.min(i, pts.length - 2)], pts[Math.min(i, pts.length - 2) + 1]);
        // left of travel is (dz, -dx): positive lat (see pathInfo)
        cx.lineTo(X(pts[i].x + d.z * side * 4000), Z(pts[i].z - d.x * side * 4000));
      }
      cx.closePath(); cx.fillStyle = color; cx.fill();
      // ...minus everything within `lat` of it (the shore's distance can change along the
      // hole: round discs along the line; off the ends the line runs straight on, see pathInfo).
      cx.globalCompositeOperation = 'destination-out';
      cx.lineJoin = 'round'; cx.lineCap = 'butt';
      for (const [a, b, w] of [[pts[0], P[0], lat], [P[n - 1], pts[pts.length - 1], latEnd]]) {
        cx.lineWidth = 2 * w * sc;
        cx.beginPath(); cx.moveTo(X(a.x), Z(a.z)); cx.lineTo(X(b.x), Z(b.z)); cx.stroke();
      }
      cx.fillStyle = '#000';
      for (const p of P) { cx.beginPath(); cx.arc(X(p.x), Z(p.z), (od(p.s) + latOff) * sc, 0, 6.283); cx.fill(); }
      g.drawImage(c, 0, 0);
    };
    band(-9, t.waste);
    band(2, hex(t.water));
  }

  // Rough corridor (on links its edge feathers out into the fescue).
  {
    const rl = links ? layer() : null, rg = links ? rl.getContext('2d') : g;
    rg.fillStyle = t.rough;
    for (const p of hole.path) {
      rg.beginPath(); rg.arc(X(p.x), Z(p.z), (hole.halfFw(p.s) + hole.roughW) * sc, 0, 6.283); rg.fill();
    }
    // Target golf: waste ground between the fairway runs.
    if (hole.gapWaste) {
      rg.fillStyle = t.waste;
      for (const p of hole.path) {
        if (p.s <= 10 || p.s >= hole.fwEnd || hole.onFw(p.s)) continue;
        rg.beginPath(); rg.arc(X(p.x), Z(p.z), (hole.halfFw(p.s) + hole.roughW) * sc, 0, 6.283); rg.fill();
      }
      rg.fillStyle = t.rough;
    }
    for (const pd of hole.pads) ellipse(rg, pd, hole.roughW, t.rough);
    ellipse(rg, hole.green, 11, t.rough);
    if (links) { g.save(); g.filter = `blur(${(1.2 * sc).toFixed(1)}px)`; g.drawImage(rl, 0, 0); g.restore(); }
  }


  // Fairway with mowing stripes.
  const fl = layer(); const fg = fl.getContext('2d');
  fg.fillStyle = t.fairway;
  for (const p of hole.path) {
    if (!hole.onFw(p.s)) continue;
    fg.beginPath(); fg.arc(X(p.x), Z(p.z), hole.halfFw(p.s) * sc, 0, 6.283); fg.fill();
  }
  for (const pd of hole.pads) ellipse(fg, pd, 0, t.fairway);
  stripes(fg, t.fairway2, 9);
  g.drawImage(fl, 0, 0);

  // Waste ground: washes, canyons and sandy scrub, with a soft edge, pebbles and darker streaks
  // where the dry bed runs down its middle.
  if (hole.wastes.length) {
    const wl = layer(); const wg = wl.getContext('2d');
    wg.filter = `blur(${(0.5 * sc).toFixed(1)}px)`;
    for (const w of hole.wastes) {
      ellipse(wg, w, 0.6, 'rgba(120,96,52,0.25)');
      ellipse(wg, w, 0, t.waste);
      // A deep canyon's walls show bare red rock; a wash has a darker, stony bed.
      if (w.depth > 4) ellipse(wg, { ...w, a: w.a * 0.97, b: w.b * 0.97 }, 0, 'rgba(178,104,62,0.55)');
      if (w.depth) ellipse(wg, { ...w, a: w.a * 0.5, b: w.b * 0.5 }, 0, w.depth > 4 ? 'rgba(214,170,110,0.75)' : 'rgba(150,110,60,0.22)');
    }
    wg.filter = 'none';
    wg.globalCompositeOperation = 'source-atop';
    for (let i = 0; i < 5000; i++) {
      const w = hole.wastes[i % hole.wastes.length];
      const r = Math.sqrt(rand()), a = rand() * 6.283, c = Math.cos(w.rot), s = Math.sin(w.rot);
      const lx = Math.cos(a) * r * w.a, lz = Math.sin(a) * r * w.b;
      wg.fillStyle = rand() < 0.5 ? 'rgba(90,70,40,0.22)' : 'rgba(255,250,230,0.25)';
      wg.beginPath(); wg.arc(X(w.x + lx * c + lz * s), Z(w.z - lx * s + lz * c), (0.15 + rand() * 0.35) * sc, 0, 6.283); wg.fill();
    }
    g.drawImage(wl, 0, 0);
  }

  // Tee box.
  const tl = layer(); const tg = tl.getContext('2d');
  tg.fillStyle = t.tee; tg.fillRect(X(-5), Z(-6), 10 * sc, 12 * sc);
  stripes(tg, t.fairway2, 2);
  g.drawImage(tl, 0, 0);

  // Water (under the water planes) with a darker bank: after the fairway, which must not show
  // through the water as a lighter patch.
  // (all the banks first, so where ponds run into one another no bank shows across the water)
  // An inlet of the sea gets a sandy beach at the foot of its cliffs, like the open shore.
  for (const w of hole.waters) ellipse(g, w, w.sea ? 2.6 : 1.2, w.sea ? t.waste : 'rgba(40,70,30,0.55)');
  for (const w of hole.waters) ellipse(g, w, 0, t.water);
  if (hole.burn) {
    // The burn: a darker, damp bank, then the water (its own mesh lies on top).
    for (const [grow, col] of [[1.6, 'rgba(70,82,38,0.45)'], [0.15, t.water]]) {
      g.fillStyle = col;
      for (const q of hole.burn.pts) { g.beginPath(); g.arc(X(q.x), Z(q.z), Math.max(0.01, q.w + grow) * sc, 0, 6.283); g.fill(); }
    }
  }
  for (const w of hole.walls || []) {
    // The wall's soft shadow on the grass.
    g.strokeStyle = 'rgba(30,36,14,0.22)'; g.lineWidth = 1.3 * sc; g.lineJoin = 'round';
    g.beginPath();
    w.forEach((q, i) => (i ? g.lineTo : g.moveTo).call(g, X(q.x + SHADOW_DIR.x * 0.7), Z(q.z + SHADOW_DIR.z * 0.7)));
    g.stroke();
  }

  if (hole.island) {
    g.fillStyle = t.water;
    g.beginPath(); g.arc(X(hole.island.x), Z(hole.island.z), hole.island.r * sc, 0, 6.283); g.fill();
    ellipse(g, hole.green, 5.5, t.sand);
    ellipse(g, hole.green, 4.2, t.rough);
  }

  // Fringe and green (the green also gets a hi-res overlay mesh).
  ellipse(g, hole.fringe, 0, t.fringe);
  ellipse(g, hole.green, 0, t.green);

  // Bunkers.
  for (const bk of hole.bunkers) {
    ellipse(g, bk, 0.6, 'rgba(90,110,50,0.6)');
    ellipse(g, bk, 0, t.sand);
    ellipse(g, { ...bk, a: bk.a * 0.7, b: bk.b * 0.7 }, 0, 'rgba(255,255,255,0.25)');
  }

  // Baked soft tree shadows.
  for (const tr of hole.trees) {
    if (tr.hidden) continue;
    g.fillStyle = 'rgba(10,40,10,0.12)'; // soft ambient darkening; the sun shadow is real-time
    const r = tr.r * (tr.kind === 'cactus' ? 0.9 : 1.05);
    g.beginPath();
    g.ellipse(X(tr.x + SHADOW_DIR.x * tr.top * 0.5), Z(tr.z + SHADOW_DIR.z * tr.top * 0.5), r * sc, r * 0.8 * sc, 0.6, 0, 6.283);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Material for the green's fine mesh: fine grass grain on the putting surface and fringe, the
 * terrain's own coarser grain on the apron round it; cut exactly (per pixel)
 * outside the fringe where a bunker's own mesh takes over (with a sliver of overlap).
 */
const GREEN_ALBEDO = 0.62;
function greenMaterial(tex, hole, patches) {
  const mat = new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const detail = getDetailTexture();
  const ell = (e) => [new THREE.Vector4(e.x, e.z, 1 / e.a, 1 / e.b), new THREE.Vector2(Math.cos(e.rot), Math.sin(e.rot))];
  const [frE, frR] = ell(hole.fringe);
  const MAXR = 8;
  const rects = Array.from({ length: MAXR }, (_, i) => {
    const pt = patches[i];
    return pt ? new THREE.Vector4(pt.x0 + 0.4, pt.z0 + 0.4, pt.x1 - 0.4, pt.z1 - 0.4) : new THREE.Vector4(1e9, 1e9, -1e9, -1e9);
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      detailMap: { value: detail }, frE: { value: frE }, frR: { value: frR }, bRect: { value: rects },
    });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDetailPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D detailMap; varying vec3 vDetailPos;
        uniform vec4 frE; uniform vec2 frR; uniform vec4 bRect[${MAXR}];
        float ellQ(vec4 e, vec2 r, vec2 p) {
          vec2 d = p - e.xy;
          return length(vec2(d.x * r.x - d.y * r.y, d.x * r.y + d.y * r.x) * e.zw);
        }`)
      .replace('#include <map_fragment>', `
        float qf = ellQ(frE, frR, vDetailPos.xz);
        if (qf > 0.985) {
          for (int i = 0; i < ${MAXR}; i++) {
            vec4 r = bRect[i];
            if (vDetailPos.x > r.x && vDetailPos.x < r.z && vDetailPos.z > r.y && vDetailPos.z < r.w) discard;
          }
        }
        #include <map_fragment>
        float dist = length(vDetailPos - cameraPosition);
        float fade = 1.0 - smoothstep(25.0, 140.0, dist);
        float onGreen = 1.0 - smoothstep(0.99, 1.01, qf);
        vec3 fine = texture2D(detailMap, vDetailPos.xz * 1.1).rgb;
        vec3 coarse = texture2D(detailMap, vDetailPos.xz * 0.45).rgb;
        vec3 d2 = texture2D(detailMap, vDetailPos.xz * 0.0617 + 0.37).rgb;
        vec3 det = mix(mix(vec3(1.0), coarse * 2.0, 0.6 * fade), mix(vec3(1.0), fine * 2.0, 0.28 * fade), onGreen)
          * mix(vec3(1.0), d2 * 2.0, 0.35);
        // The sun is bright enough to blow a light green out to flat yellow-green; keep the
        // putting surface in range so its stripes and the light and shade on its slopes show.
        diffuseColor.rgb *= det * mix(1.0, ${GREEN_ALBEDO.toFixed(2)}, onGreen);`);
  };
  mat.customProgramCacheKey = () => 'green-apron';
  return mat;
}

/**
 * The green and fringe, painted at ~5 cm a pixel over the square [x0, x0+span] x [z0, z0+span]:
 * two-tone mowing stripes, a clean-up ring cut round the edge, and baked hill shading (light on
 * faces turned to the sun, shade on the far side, darker hollows) exaggerated just enough that
 * the contours you putt over are plain to see, matching the slope read exactly.
 * Transparent outside the fringe, where the terrain shows.
 */
function drawGreenTexture(hole, x0, z0, span, holeCv) {
  const t = hole.theme;
  const N = 1024;
  // The apron starts as the hole's own ground texture, so it meets the terrain seamlessly.
  const cv = cropHoleCanvas(hole, holeCv, x0, z0, span, span, N);
  const g = cv.getContext('2d');
  const sc = N / span;
  const gr = hole.green, fr = hole.fringe;
  const X = (x) => (x - x0) * sc;
  const Z = (z) => (z - z0) * sc;
  const path = (e, grow = 0) => { g.beginPath(); g.ellipse(X(e.x), Z(e.z), (e.a + grow) * sc, (e.b + grow) * sc, -e.rot, 0, Math.PI * 2); };
  // A touch more saturated than the theme's swatches: a vivid, toy-like putting surface.
  const vivid = (c, ds = 0.18) => "#" + new THREE.Color(c).offsetHSL(0, ds, -0.05).getHexString();
  const C = { fringe: vivid(t.fringe, 0.1), green: vivid(t.green), green2: vivid(t.green2) };
  // Fringe: a slightly longer cut, striped across the line of play.
  path(fr); g.fillStyle = C.fringe; g.fill();
  g.save(); path(fr); g.clip();
  g.translate(X(gr.x), Z(gr.z)); g.rotate(-gr.rot + Math.PI / 2);
  g.fillStyle = 'rgba(0,0,0,0.05)';
  for (let i = -N; i < N; i += 1.4 * sc * 2) g.fillRect(-N, i, N * 2, 1.4 * sc);
  g.restore();
  // Putting surface with soft-edged two-tone stripes.
  path(gr); g.fillStyle = C.green; g.fill();
  g.save(); path(gr); g.clip();
  g.translate(X(gr.x), Z(gr.z)); g.rotate(-gr.rot);
  g.fillStyle = C.green2;
  g.filter = `blur(${Math.max(1, sc * 0.12).toFixed(1)}px)`;
  const band = 2.2 * sc;
  for (let i = -N; i < N; i += band * 2) g.fillRect(-N, i, N * 2, band);
  g.filter = 'none';
  g.restore();
  // Clean-up cut: the mower's lap round the edge of the green leaves a lighter ring.
  g.save(); path(gr); g.clip();
  g.lineWidth = 0.9 * sc; g.strokeStyle = 'rgba(255,255,235,0.10)';
  path(gr, -0.5); g.stroke();
  g.restore();
  // A crisp, slightly darker line where the green meets the fringe.
  g.lineWidth = Math.max(1.5, 0.12 * sc); g.strokeStyle = 'rgba(20,60,20,0.25)';
  path(gr); g.stroke();

  // Hill shading from the real surface, a quarter-yard grid smoothed up to the texture.
  const M = 256, cs = span / M;
  const sh = document.createElement('canvas');
  sh.width = sh.height = M;
  const sg = sh.getContext('2d');
  const img = sg.createImageData(M, M);
  const L = { x: -70, y: 95, z: -45 }; { const l = Math.hypot(L.x, L.y, L.z); L.x /= l; L.y /= l; L.z /= l; }
  const E = 9;            // slope exaggeration for the shading only
  const hs = new Float32Array((M + 2) * (M + 2));
  for (let j = -1; j <= M; j++) for (let i = -1; i <= M; i++) hs[(j + 1) * (M + 2) + i + 1] = hole.height(x0 + (i + 0.5) * cs, z0 + (j + 0.5) * cs);
  const H = (i, j) => hs[(j + 1) * (M + 2) + i + 1];
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const x = x0 + (i + 0.5) * cs, z = z0 + (j + 0.5) * cs;
    const o = (j * M + i) * 4;
    const qf = ellipseQ(fr, x, z);
    if (qf > 1.12) { img.data[o + 3] = 0; continue; }
    const gx = (H(i + 1, j) - H(i - 1, j)) / (2 * cs), gz = (H(i, j + 1) - H(i, j - 1)) / (2 * cs);
    let nx = -gx * E, ny = 1, nz = -gz * E;
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    let k = (nx * L.x + ny * L.y + nz * L.z) / L.y - 1;     // brightness change vs flat ground
    // Hollows a touch darker, crowns a touch lighter (curvature), so shapes read from any side.
    const lap = (H(i + 1, j) + H(i - 1, j) + H(i, j + 1) + H(i, j - 1) - 4 * H(i, j)) / (cs * cs);
    k -= lap * 2.2;
    // Full strength on the green and fringe, fading out just past it (the terrain has none).
    k = Math.max(-0.42, Math.min(0.3, k * 1.15)) * (1 - smoothstep(1.0, 1.1, qf));
    if (k >= 0) { img.data[o] = 228; img.data[o + 1] = 255; img.data[o + 2] = 170; img.data[o + 3] = k * 255; }
    else { img.data[o] = 12; img.data[o + 1] = 52; img.data[o + 2] = 30; img.data[o + 3] = -k * 255; }
  }
  sg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(sh, 0, 0, N, N);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------- Bunkers ----------
const SURF_COLOR = (t, sf) => sf === S.FAIRWAY || sf === S.TEE ? t.fairway : sf === S.GREEN ? t.green : sf === S.FRINGE ? t.fringe
  : sf === S.DEEP ? t.ground : sf === S.WASTE ? t.waste : sf === S.WATER ? t.water : t.rough;

/** One bunker: a fine mesh over its patch with a painted texture (sand, raked lines, lit faces). */
/** Copy the part [x0,x0+w] x [z0,z0+h] of the hole's ground texture into a new N x N canvas. */
function cropHoleCanvas(hole, holeCv, x0, z0, w, h, N) {
  const b = hole.bounds;
  const sx = holeCv.width / (b.maxX - b.minX), sz = holeCv.height / (b.maxZ - b.minZ);
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(holeCv, (x0 - b.minX) * sx, (z0 - b.minZ) * sz, w * sx, h * sz, 0, 0, N, N);
  return cv;
}

/**
 * Smooth lighting normals for the coarse terrain, from the real heights (not the visual ones,
 * where vertices under the green and bunker meshes are dropped away: their neighbours' normals
 * would tip towards the hole and draw a shaded ring round every patch). `at(x, z)` gives the
 * normal the GPU interpolates across the terrain triangle there, so the fine meshes laid into
 * the terrain can light their outer parts exactly as the terrain round them is lit.
 */
function terrainNormals(hole) {
  const b = hole.bounds;
  const { nx, nz, step, heights } = hole.grid;
  const N = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1);
    const j0 = Math.max(0, j - 1), j1 = Math.min(nz - 1, j + 1);
    const dx = (heights[j * nx + i1] - heights[j * nx + i0]) / ((i1 - i0) * step);
    const dz = (heights[j1 * nx + i] - heights[j0 * nx + i]) / ((j1 - j0) * step);
    const l = Math.hypot(dx, 1, dz), k = (j * nx + i) * 3;
    N[k] = -dx / l; N[k + 1] = 1 / l; N[k + 2] = -dz / l;
  }
  const out = new THREE.Vector3();
  const at = (x, z) => {
    let fi = (x - b.minX) / step, fj = (z - b.minZ) / step;
    const i = Math.max(0, Math.min(nx - 2, Math.floor(fi))), j = Math.max(0, Math.min(nz - 2, Math.floor(fj)));
    fi = Math.max(0, Math.min(1, fi - i)); fj = Math.max(0, Math.min(1, fj - j));
    const A = (j * nx + i) * 3, B = A + 3, C = A + nx * 3, D = C + 3;
    // Same split as the mesh: triangles (a, c, b) and (b, c, d).
    if (fi + fj <= 1) for (let c = 0; c < 3; c++) out.setComponent(c, N[A + c] + (N[B + c] - N[A + c]) * fi + (N[C + c] - N[A + c]) * fj);
    else for (let c = 0; c < 3; c++) out.setComponent(c, N[D + c] + (N[C + c] - N[D + c]) * (1 - fi) + (N[B + c] - N[D + c]) * (1 - fj));
    return out.normalize();
  };
  return { array: N, at };
}

/** Blend a fine mesh's own normals towards the terrain's where `w(x, z)` (0..1) says. */
function blendNormals(geo, tn, w) {
  const P = geo.attributes.position, Nn = geo.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < Nn.count; i++) {
    const k = w(P.getX(i), P.getZ(i));
    if (k <= 0) continue;
    v.set(Nn.getX(i), Nn.getY(i), Nn.getZ(i)).lerp(tn.at(P.getX(i), P.getZ(i)), k).normalize();
    Nn.setXYZ(i, v.x, v.y, v.z);
  }
}

function buildBunker(hole, pt, keep, holeCv, tn) {
  const t = hole.theme, bk = pt.bk;
  const W = pt.x1 - pt.x0, H = pt.z1 - pt.z0;
  const STEP = bunkerStep(bk);
  const nx = Math.ceil(W / STEP) + 1, nz = Math.ceil(H / STEP) + 1;
  // Lifted a touch: across a sharp crease in the coarse grid its finer facets cut the corner
  // by a centimetre or two, and must stay on top.
  const geo = keep(gridGeometry(pt.x0, pt.z0, nx, nz, STEP, (x, z) => hole.height(x, z) + BUNKER_LIFT,
    (x, z) => [(x - pt.x0) / W, 1 - (z - pt.z0) / H]));
  // Out past the lip the patch is lit like the terrain round it, so its square can't show.
  blendNormals(geo, tn, (x, z) => smoothstep(1.12, 1.45, ellipseQ(bk, x, z)));
  // Texture: one pixel ~ 6 cm.
  const N = 256;
  // Start from the hole's own ground texture, so the turf round the sand matches the terrain
  // the patch sits in and its square edge can't be seen.
  const cv = cropHoleCanvas(hole, holeCv, pt.x0, pt.z0, W, H, N);
  const g = cv.getContext('2d');
  const img = g.getImageData(0, 0, N, N);
  const rnd = mulberry32(hashSeed('bunker', bk.x | 0, bk.z | 0));
  const c = new THREE.Color(), sand = new THREE.Color(t.sand), sandDark = new THREE.Color(t.sand).multiplyScalar(0.78);
  const sun = { x: -0.55, z: -0.35 };
  const cs = Math.cos(bk.rot), sn = Math.sin(bk.rot);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = pt.x0 + ((i + 0.5) / N) * W, z = pt.z0 + ((j + 0.5) / N) * H;
    const q = ellipseQ(bk, x, z);
    const gd = hole.grad(x, z);
    const lit = Math.max(-0.45, Math.min(0.32, -(gd.x * sun.x + gd.z * sun.z) * (q < 1 ? 1.4 : 1.6)));
    const grain = (rnd() - 0.5) * 0.06;
    if (q < 1) {
      // Raked sand: soft lines along the bunker's long axis, darker damp sand down the faces.
      const lz = (x - bk.x) * sn + (z - bk.z) * cs;
      const rake = Math.sin(lz * 9) * 0.05 * (q < 0.6 ? 1 : 0.4);
      c.copy(sand).lerp(sandDark, Math.min(1, Math.max(0, (q - 0.6) / 0.4)) * 0.75);
      c.multiplyScalar(1 + lit + grain + rake);
      // Crisp turf edge, softened by one texel.
      const edge = Math.min(1, Math.max(0, (q - 0.985) / 0.015));
      if (edge > 0) c.lerp(new THREE.Color(SURF_COLOR(t, S.ROUGH)).multiplyScalar(0.8), edge);
    } else {
      // Turf: the ground texture, shaded where it rolls over the lip into the bunker (fading
      // out well before the patch's edge).
      const o = (j * N + i) * 4;
      const k = (lit * 0.8 - (q < 1.04 ? 0.12 : 0)) * (1 - smoothstep(1.1, 1.28, q));
      for (let ch = 0; ch < 3; ch++) img.data[o + ch] = Math.max(0, Math.min(255, img.data[o + ch] * (1 + k)));
      continue;
    }
    const o = (j * N + i) * 4;
    c.convertLinearToSRGB();   // THREE.Color works in linear; the canvas wants sRGB
    img.data[o] = Math.min(255, c.r * 255); img.data[o + 1] = Math.min(255, c.g * 255); img.data[o + 2] = Math.min(255, c.b * 255); img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const tex = keep(new THREE.CanvasTexture(cv));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // The green's own mesh covers the fringe (with a sliver of overlap, so no gap can open).
  const mat = keep(addDetail(new THREE.MeshLambertMaterial({ map: tex }), 0.45, 0.6, { e: hole.fringe, keep: 'outside', q: 0.97 }));
  if (bk.pot) revetted(geo, mat, hole, bk);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * A pot bunker's sheer face is revetted: built up from stacked layers of turf sods. Drawn in
 * the shader from the world height (crisp at any distance), wherever the face is steep.
 */
function revetted(geo, mat, hole, bk) {
  const P = geo.attributes.position, rv = new Float32Array(P.count);
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), z = P.getZ(i), g = hole.grad(x, z);
    rv[i] = smoothstep(0.75, 1.35, Math.hypot(g.x, g.z)) * (1 - smoothstep(1.0, 1.05, ellipseQ(bk, x, z)));
  }
  geo.setAttribute('revet', new THREE.BufferAttribute(rv, 1));
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh) => {
    base(sh);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float revet;\nvarying float vRevet;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRevet = revet;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRevet;')
      .replace('diffuseColor.rgb *= det;', `diffuseColor.rgb *= det;
        if (vRevet > 0.01) {
          float ly = vDetailPos.y / 0.085 + 0.25 * sin(vDetailPos.x * 2.7 + vDetailPos.z * 1.9);
          float sod = floor(ly), band = fract(ly);
          vec3 turf = mix(vec3(0.17, 0.25, 0.07), vec3(0.24, 0.31, 0.09), fract(sin(sod * 12.9898) * 43758.5));
          turf *= mix(0.45, 1.0, smoothstep(0.0, 0.2, band)) * mix(1.0, 0.8, smoothstep(0.75, 1.0, band));
          diffuseColor.rgb = mix(diffuseColor.rgb, turf * det, vRevet);
        }`);
  };
  mat.customProgramCacheKey = () => 'pot-bunker-revetted';
}

// ---------- Geometry helpers ----------
function gridGeometry(x0, z0, nx, nz, step, heightAt, uvAt, keepAt = null) {
  const pos = new Float32Array(nx * nz * 3);
  const uv = new Float32Array(nx * nz * 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    const x = x0 + i * step, z = z0 + j * step;
    pos[k * 3] = x; pos[k * 3 + 1] = heightAt(x, z, k); pos[k * 3 + 2] = z;
    const [u, v] = uvAt(x, z);
    uv[k * 2] = u; uv[k * 2 + 1] = v;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let p = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    if (keepAt && !keepAt(i, j)) continue;   // optionally only some cells
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx[p++] = a; idx[p++] = c; idx[p++] = b;
    idx[p++] = b; idx[p++] = c; idx[p++] = d;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(p < idx.length ? idx.slice(0, p) : idx, 1));
  geo.computeVertexNormals();
  return geo;
}

/** Merge simple geometries into one, painting each with a flat vertex color. */
function merge(parts) {
  const geos = parts.map(([geo, color]) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    const P = g.attributes.position;
    for (let i = 0; i < n; i++) {
      // color may be a function of the vertex position (for baked light/shade gradients)
      if (typeof color === 'function') color(P.getX(i), P.getY(i), P.getZ(i), c); else c.set(color);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  const count = geos.reduce((s, g) => s + g.attributes.position.count, 0);
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3);
  let o = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}
const at = (geo, x, y, z, rx = 0, ry = 0, rz = 0, s = null) => {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz));
  if (s) m.scale(new THREE.Vector3(...s));
  m.setPosition(x, y, z);
  geo.applyMatrix4(m);
  return geo;
};

// Prop geometries, built once and cached. Sizes are for scale 1 (yards).
// Foliage is built from lumpy, smooth-shaded blobs with a baked top-light gradient
// (bright crown, darker underside) so trees look soft and full rather than faceted.
const propCache = {};
function lumpy(radius, detail, seed, amt = 0.14) {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.attributes.position, v = new THREE.Vector3();
  const rnd = mulberry32(seed);
  const ph = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const n = Math.sin(v.x * 3.1 + ph[0]) * Math.sin(v.y * 2.7 + ph[1]) * Math.sin(v.z * 3.3 + ph[2])
      + 0.5 * Math.sin(v.x * 7.3 + ph[1]) * Math.sin(v.z * 6.1 + ph[2]);
    v.multiplyScalar(radius * (1 + amt * n));
    v.y *= 0.88;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
/** Leaf colour by height: shaded underneath, sunlit on top (multiplied by the instance tint). */
const shadeY = (lo, hi, dark = 0.58, light = 1.12) => (x, y, z, c) => {
  const t = Math.min(1, Math.max(0, (y - lo) / (hi - lo)));
  const k = dark + (light - dark) * t * t * (3 - 2 * t);
  c.setRGB(k, k, k * 0.96);
};
const barkShade = (x, y, z, c) => { const k = 0.8 + 0.2 * Math.min(1, y / 3); c.setRGB(0.48 * k, 0.32 * k, 0.2 * k); };

function propGeometry(kind) {
  if (propCache[kind]) return propCache[kind];
  let g;
  if (kind === 'oak') {
    const leaf = shadeY(2.2, 7.2);
    const branch = (x, z, rz, rx) => [at(new THREE.CylinderGeometry(0.09, 0.16, 1.9, 7), x, 3.2, z, rx, 0, rz), barkShade];
    g = merge([
      [at(new THREE.CylinderGeometry(0.26, 0.46, 3.4, 10), 0, 1.7, 0), barkShade],
      branch(0.55, 0.1, -0.7, 0.1), branch(-0.5, -0.2, 0.75, -0.2), branch(0.05, 0.55, 0.1, 0.7),
      [at(lumpy(2.6, 3, 11), 0, 5.0, 0), leaf],
      [at(lumpy(2.0, 3, 12), 1.7, 4.3, 0.7), leaf],
      [at(lumpy(1.9, 3, 13), -1.6, 4.5, -0.6), leaf],
      [at(lumpy(1.7, 3, 14), 0.3, 4.2, -1.6), leaf],
      [at(lumpy(1.6, 3, 15), -0.4, 6.4, 0.5), leaf],
    ]);
  } else if (kind === 'pine') {
    // Layered, slightly drooping tiers with soft shading.
    const parts = [[at(new THREE.CylinderGeometry(0.16, 0.3, 3.0, 8), 0, 1.5, 0), barkShade]];
    const tiers = 5;
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1);
      const r = 2.9 - t * 2.1, h = 2.6 - t * 0.9, y = 2.4 + i * 1.35;
      const cone = new THREE.ConeGeometry(r, h, 14, 2);
      const p = cone.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k), yy = p.getY(k), z = p.getZ(k);
        const rr = Math.hypot(x, z);
        p.setY(k, yy - (rr / r) * 0.35 * (1 + 0.25 * Math.sin(Math.atan2(z, x) * 7)));
      }
      cone.computeVertexNormals();
      parts.push([at(cone, 0, y, 0, 0, i * 0.7, 0), shadeY(y - h / 2, y + h / 2, 0.62, 1.08)]);
    }
    g = merge(parts);
  } else if (kind === 'cactus') {
    const sk = shadeY(0, 4.5, 0.78, 1.08);
    g = merge([
      [at(new THREE.CapsuleGeometry(0.45, 3.6, 6, 14), 0, 2.2, 0), sk],
      [at(new THREE.CapsuleGeometry(0.3, 1.2, 6, 12), 1.0, 2.6, 0), sk],
      [at(new THREE.CapsuleGeometry(0.3, 0.8, 6, 12), 0.6, 2.0, 0, 0, 0, Math.PI / 2), sk],
      [at(new THREE.CapsuleGeometry(0.28, 0.9, 6, 12), -0.9, 3.0, 0), sk],
      [at(new THREE.CapsuleGeometry(0.28, 0.6, 6, 12), -0.55, 2.55, 0, 0, 0, Math.PI / 2), sk],
    ]);
  } else if (kind === 'rock') {
    const rk = shadeY(0, 1.6, 0.7, 1.05);
    g = merge([
      [at(lumpy(1.5, 2, 21, 0.22), 0, 0.55, 0, 0.3, 0, 0.2, [1.4, 0.75, 1.1]), rk],
      [at(lumpy(0.85, 2, 22, 0.22), 1.5, 0.3, 0.6, 0.5, 0.2, 0, [1, 0.8, 1]), rk],
    ]);
  } else if (kind === 'palm') {
    const parts = [];
    let x = 0, y = 0;
    for (let i = 0; i < 6; i++) {
      const nx = x + 0.18 * i * 0.35;
      parts.push([at(new THREE.CylinderGeometry(0.22 - i * 0.015, 0.27 - i * 0.015, 1.35, 10), (x + nx) / 2, y + 0.65, 0, 0, 0, -0.06 * i), (px, py, pz, c) => c.setRGB(0.6, 0.46, 0.31)]);
      x = nx; y += 1.28;
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      // A fond: a flat, tapered, arching leaf.
      const leafGeo = new THREE.PlaneGeometry(3.8, 0.9, 10, 2);
      const lp = leafGeo.attributes.position;
      for (let k = 0; k < lp.count; k++) {
        const lx = lp.getX(k) + 1.9, ly = lp.getY(k);
        const taper = 1 - Math.pow(lx / 3.8, 1.6);
        lp.setXYZ(k, lx, -0.09 * lx * lx + 0.55 * lx * 0.4, ly * taper);
      }
      leafGeo.computeVertexNormals();
      leafGeo.rotateY(a);
      leafGeo.translate(x, y, 0);
      parts.push([leafGeo, shadeY(y - 1.6, y + 0.4, 0.7, 1.1)]);
    }
    parts.push([at(new THREE.SphereGeometry(0.3, 10, 8), x + 0.25, y - 0.3, 0.1), (px, py, pz, c) => c.setRGB(0.42, 0.29, 0.17)]);
    g = merge(parts);
  } else if (kind === 'gorse') {
    // Gorse: a low, dense, dark green mound covered in little yellow flowers. Its colours are
    // baked in (instances only vary the brightness a touch).
    const rnd = mulberry32(41);
    const leaf = (x, y, z, c) => { const k = 0.6 + 0.5 * Math.min(1, Math.max(0, y / 1.9)); c.setRGB(0.2 * k, 0.33 * k, 0.12 * k); };
    const blobs = [[0, 0.85, 0, 1.15], [0.95, 0.65, 0.35, 0.85], [-0.9, 0.6, -0.25, 0.85], [0.2, 0.6, -0.95, 0.75], [-0.25, 0.55, 0.95, 0.75]];
    const parts = blobs.map(([x, y, z, r], i) => [at(lumpy(r, 2, 51 + i, 0.2), x, y, z), leaf]);
    const fl = (x, y, z, c) => { const k = 0.85 + 0.15 * (y / 2); c.setRGB(1.0 * k, 0.8 * k, 0.12 * k); };
    for (let i = 0; i < 110; i++) {
      const [bx, by, bz, br] = blobs[Math.floor(rnd() * blobs.length)];
      // A point on the upper part of the blob's surface.
      const u = rnd() * Math.PI * 2, v = Math.acos(1 - rnd() * 1.2);
      const x = bx + Math.sin(v) * Math.cos(u) * br * 0.98, y = by + Math.cos(v) * br * 0.86, z = bz + Math.sin(v) * Math.sin(u) * br * 0.98;
      parts.push([at(new THREE.TetrahedronGeometry(0.075 + rnd() * 0.04), x, y, z, rnd() * 3, rnd() * 3, 0), fl]);
    }
    g = merge(parts);
  } else if (kind === 'windtree') {
    // A lone tree bent by years of sea wind: a leaning, crooked trunk and a crown swept to one side.
    const leaf = (x, y, z, c) => { const k = 0.55 + 0.55 * Math.min(1, Math.max(0, (y - 2.6) / 3.4)); c.setRGB(k * 0.92, k, k * 0.9); };
    g = merge([
      [at(new THREE.CylinderGeometry(0.22, 0.42, 2.6, 9), 0.3, 1.2, 0, 0, 0, -0.28), barkShade],
      [at(new THREE.CylinderGeometry(0.14, 0.24, 2.4, 8), 1.1, 3.1, 0.1, 0.1, 0, -0.75), barkShade],
      [at(new THREE.CylinderGeometry(0.08, 0.14, 1.8, 7), 0.4, 3.0, -0.3, -0.4, 0, 0.2), barkShade],
      [at(lumpy(2.0, 3, 61, 0.18), 2.1, 4.1, 0, 0, 0, 0, [1.5, 0.6, 1.05]), leaf],
      [at(lumpy(1.6, 3, 62, 0.18), 0.6, 4.3, 0.4, 0, 0, 0, [1.3, 0.55, 1]), leaf],
      [at(lumpy(1.3, 3, 63, 0.18), 3.4, 3.7, -0.3, 0, 0, 0, [1.4, 0.55, 1]), leaf],
      [at(lumpy(1.1, 3, 64, 0.18), 1.2, 4.8, -0.6, 0, 0, 0, [1.3, 0.5, 1]), leaf],
    ]);
    g.translate(-1.5, 0, 0);   // crown over the base, where it collides
  } else { // bush
    const leaf = shadeY(0, 2.2, 0.62, 1.1);
    g = merge([
      [at(lumpy(1.3, 3, 31), 0, 1.0, 0), leaf],
      [at(lumpy(1.0, 3, 32), 1.1, 0.8, 0.3), leaf],
      [at(lumpy(0.95, 3, 33), -1.0, 0.7, -0.2), leaf],
    ]);
  }
  propCache[kind] = g;
  return g;
}
const PROP_TINT = {
  oak: [0x4f9a3b, 0x5aa843, 0x3f8a35, 0x6db24a],
  pine: [0x2f7a45, 0x367f4a, 0x2a6e3f],
  cactus: [0x5d9a4a, 0x6aa553, 0x4f8c40],
  rock: [0xb8936a, 0xa8835c, 0xc9a37a],
  palm: [0x58a83c, 0x4d9a36, 0x63b445],
  bush: [0x4c9a3a, 0x5aa846],
  gorse: [0xffffff, 0xeef2e4, 0xf6f6ee],
  windtree: [0x5e8f3c, 0x6a9a42, 0x557f36],
};


// ---------- Links: burn, stone walls, fescue, sea and cliffs ----------
/**
 * The burn: a fine mesh over the coarse cells along it (their corners were dropped out of
 * sight, see terrainVisualHeights), on the exact carved channel, plus the water: a ribbon
 * along its line at the water's level, a little wider than the water so it tucks under the
 * banks, which rise above the level right at the water's edge.
 */
function buildBurn(hole, keep, terrainMat, tn) {
  const bn = hole.burn, b = hole.bounds, step = hole.grid.step;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const q of bn.pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
  const m = bn.W + 6;
  const ci0 = Math.max(0, Math.floor((x0 - m - b.minX) / step)), cj0 = Math.max(0, Math.floor((z0 - m - b.minZ) / step));
  const ci1 = Math.min(hole.grid.nx - 2, Math.ceil((x1 + m - b.minX) / step)), cj1 = Math.min(hole.grid.nz - 2, Math.ceil((z1 + m - b.minZ) / step));
  const cellKeep = new Uint8Array((ci1 - ci0 + 1) * (cj1 - cj0 + 1));
  const cw = ci1 - ci0 + 1;
  for (let j = cj0; j <= cj1; j++) for (let i = ci0; i <= ci1; i++) cellKeep[(j - cj0) * cw + (i - ci0)] = burnCell(hole, i, j) ? 1 : 0;
  const kept = (ci, cj) => ci >= 0 && cj >= 0 && ci < cw && cj <= cj1 - cj0 && cellKeep[cj * cw + ci] === 1;
  const fs = step / 4, gnx = (ci1 - ci0 + 1) * 4 + 1, gnz = (cj1 - cj0 + 1) * 4 + 1;
  const gx0 = b.minX + ci0 * step, gz0 = b.minZ + cj0 * step;
  const W = b.maxX - b.minX, H = b.maxZ - b.minZ;
  const geo = keep(gridGeometry(gx0, gz0, gnx, gnz, fs,
    // Only vertices of kept cells matter (those within ~10 yards of the burn; the rest are never drawn).
    (x, z) => (hole.burnNear(x, z, 13).d < 13 ? hole.height(x, z) + 0.005 : 0),
    (x, z) => [(x - b.minX) / W, 1 - (z - b.minZ) / H],
    (i, j) => kept(i >> 2, j >> 2)));
  // Away from the channel it is lit exactly like the terrain round it.
  blendNormals(geo, tn, (x, z) => { const bi = hole.burnNear(x, z, 8); return smoothstep(bi.w + 0.6, bi.w + 2.5, bi.d); });
  const bank = new THREE.Mesh(geo, terrainMat);
  bank.receiveShadow = true;
  bank.name = 'burn-banks';

  const pos = [], idx = [];
  const P = bn.pts, n = P.length;
  for (let i = 0; i < n; i++) {
    const a = P[Math.max(0, i - 1)], c = P[Math.min(n - 1, i + 1)];
    const dx = c.x - a.x, dz = c.z - a.z, l = Math.hypot(dx, dz) || 1;
    const half = P[i].w + 0.6;
    pos.push(P[i].x - dz / l * half, bn.level, P[i].z + dx / l * half, P[i].x + dz / l * half, bn.level, P[i].z - dx / l * half);
    if (i) idx.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
  }
  const wgeo = keep(new THREE.BufferGeometry());
  wgeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wgeo.setIndex(idx);
  wgeo.computeVertexNormals();
  const water = new THREE.Mesh(wgeo, keep(new THREE.MeshLambertMaterial({ color: hole.theme.water, transparent: true, opacity: 0.9, side: THREE.DoubleSide })));
  water.name = 'burn-water';
  return [bank, water];
}

/** Dry-stone texture: courses of irregular grey-brown stones with dark gaps (2 x 1 yards). */
let stoneTex = null;
function getStoneTexture() {
  if (stoneTex) return stoneTex;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#3d3a33'; g.fillRect(0, 0, 512, 256);
  const rnd = mulberry32(909);
  let y = 256;
  while (y > 0) {
    const hgt = 18 + rnd() * 16;
    let x = -rnd() * 40;
    while (x < 512) {
      const w = 26 + rnd() * 46, v = 0.82 + rnd() * 0.36;
      const base = [[150, 146, 134], [138, 130, 114], [160, 156, 146], [120, 116, 104]][Math.floor(rnd() * 4)];
      g.fillStyle = `rgb(${base.map((c) => Math.round(c * v)).join(',')})`;
      const r = 5 + rnd() * 6, yy = y - hgt + 2 + rnd() * 2, ww = w - 3, hh = hgt - 3;
      g.beginPath(); g.roundRect(x + 1.5, yy, ww, hh, r); g.fill();
      // Light on top, lichen spots.
      g.fillStyle = 'rgba(255,255,240,0.12)'; g.fillRect(x + 4, yy + 1, ww - 6, 3);
      if (rnd() < 0.3) { g.fillStyle = 'rgba(190,190,90,0.35)'; g.beginPath(); g.arc(x + rnd() * ww, yy + rnd() * hh, 2 + rnd() * 4, 0, 6.28); g.fill(); }
      x += w;
    }
    y -= hgt;
  }
  // Wrap the left and right edges together so it tiles along the wall.
  g.drawImage(cv, 0, 0, 24, 256, 512 - 24, 0, 24, 256);
  stoneTex = new THREE.CanvasTexture(cv);
  stoneTex.colorSpace = THREE.SRGBColorSpace;
  stoneTex.wrapS = THREE.RepeatWrapping;
  stoneTex.anisotropy = 4;
  return stoneTex;
}

/** Dry-stone walls along their polylines: battered sides, a rough top of upright copes. */
function buildWalls(hole, keep) {
  const pos = [], uv = [], idx = [];
  const rnd = mulberry32(hashSeed('wall', hole.course.id, hole.index));
  // Profile across the wall (lateral, height), and how far up the texture each point is.
  const prof = [[-0.36, -0.25], [-0.31, 0.05], [-0.24, 0.66], [-0.2, 0.84], [0.2, 0.84], [0.24, 0.66], [0.31, 0.05], [0.36, -0.25]];
  const V = [0, 0.3, 0.92, 1.1, 1.5, 1.68, 2.3, 2.6];
  for (const w of hole.walls) {
    const base0 = pos.length / 3, n = w.length;
    let sAcc = 0;
    for (let i = 0; i < n; i++) {
      const a = w[Math.max(0, i - 1)], c = w[Math.min(n - 1, i + 1)];
      const dx = c.x - a.x, dz = c.z - a.z, l = Math.hypot(dx, dz) || 1;
      const nx = -dz / l, nz = dx / l;
      if (i) sAcc += Math.hypot(w[i].x - w[i - 1].x, w[i].z - w[i - 1].z);
      // Seat it on the lower side, so on a slope neither side floats.
      const y0 = Math.min(hole.height(w[i].x + nx * 0.36, w[i].z + nz * 0.36), hole.height(w[i].x - nx * 0.36, w[i].z - nz * 0.36));
      const top = 0.05 + rnd() * 0.09;
      prof.forEach(([u, v], k) => {
        const vv = k >= 3 && k <= 4 ? v + top : v;
        pos.push(w[i].x + nx * u, y0 + vv, w[i].z + nz * u);
        uv.push(sAcc / 2, V[k] / 2.6);
      });
      if (i) {
        const o = base0 + (i - 1) * 8, o2 = o + 8;
        for (let k = 0; k < 7; k++) idx.push(o + k, o2 + k, o + k + 1, o + k + 1, o2 + k, o2 + k + 1);
      }
    }
    // End caps.
    for (const e of [0, n - 1]) {
      const o = base0 + e * 8;
      for (let k = 1; k < 7; k++) e ? idx.push(o, o + k, o + k + 1) : idx.push(o, o + k + 1, o + k);
    }
  }
  const geo = keep(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, keep(new THREE.MeshLambertMaterial({ map: getStoneTexture() })));
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.name = 'walls';
  return mesh;
}

/** Fescue tufts: a few long, arching blades, olive at the base to pale gold at the tips. */
function buildTufts(hole, keep) {
  const parts = [];
  const rnd = mulberry32(77);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rnd() * 0.5, len = 0.8 + rnd() * 0.45, lean = 0.3 + rnd() * 0.35;
    const blade = new THREE.PlaneGeometry(0.13, len, 1, 3);
    const bp = blade.attributes.position;
    for (let k = 0; k < bp.count; k++) {
      const y = bp.getY(k) + len / 2, t = y / len;
      bp.setXYZ(k, bp.getX(k) * (1 - t * 0.85), y * (1 - 0.15 * t), lean * t * t * len);
    }
    blade.rotateY(a);
    blade.computeVertexNormals();
    parts.push([blade, (x, y, z, c) => { const t = Math.min(1, y / 1.05); c.setRGB(0.5 + 0.45 * t, 0.5 + 0.36 * t, 0.2 + 0.25 * t); }]);
  }
  const geo = keep(merge(parts));
  const list = hole.tufts;
  const inst = new THREE.InstancedMesh(geo, keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sv = new THREE.Vector3(), col = new THREE.Color();
  const tints = [0xffffff, 0xf3e7c4, 0xe1e8b8, 0xfff2cf];
  list.forEach((tf, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), tf.rot);
    v.set(tf.x, tf.y - 0.03, tf.z); sv.set(tf.s, tf.s * (0.85 + tf.c * 0.4), tf.s);
    m4.compose(v, q, sv);
    inst.setMatrixAt(i, m4);
    inst.setColorAt(i, col.setHex(tints[Math.floor(tf.c * tints.length) % tints.length]));
  });
  inst.instanceMatrix.needsUpdate = true;
  inst.receiveShadow = true;
  inst.name = 'fescue';
  keep({ dispose: () => inst.dispose() });
  return inst;
}

/**
 * Far scenery for the links: the land runs out to a line of sea cliffs on the sea side, a
 * lighthouse stands on a headland, and heathery hills roll away inland. On holes beside the
 * sea itself (where the far plane is all water), a cliff-bound headland lies across the bay.
 */
function buildLinksFar(hole, keep, group) {
  const t = hole.theme, b = hole.bounds;
  const rand = mulberry32(hashSeed('links-far', hole.course.id, hole.index));
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const el = Math.hypot(hole.green.x, hole.green.z) || 1;
  const fx = hole.green.x / el, fz = hole.green.z / el;             // tee to green
  const sx = fz * hole.seaSide, sz = -fx * hole.seaSide;             // toward the sea
  const ext = Math.abs((b.maxX - b.minX) / 2 * sx) + Math.abs((b.maxZ - b.minZ) / 2 * sz);
  const toW = (u, v) => ({ x: cx + sx * u + fx * v, z: cz + sz * u + fz * v });
  const gv = (hole.green.x - cx) * fx + (hole.green.z - cz) * fz;     // the green, along the hole
  const cliffMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const rockCol = (x, y, z, c, top, bot) => {
    const k = (y - bot) / (top - bot);
    if (k > 0.93) c.setRGB(0.42, 0.52, 0.25);                         // turf on the cliff top
    else {
      const strata = 0.85 + 0.15 * Math.sin(y * 1.7 + Math.sin(x * 0.05) * 2);
      c.setRGB(0.62 * strata, 0.58 * strata, 0.5 * strata).multiplyScalar(0.75 + 0.35 * k);
    }
  };
  /** A cliff face hung from a coastline (list of {x, z} along the top edge, sea to its right). */
  const cliff = (line, top, bot, out) => {
    const pos = [], idx = [], col = [], c = new THREE.Color();
    const rows = [[0, 0], [0.35, 0.3], [0.7, 0.62], [1, 1]];
    line.forEach((p, i) => {
      const a = line[Math.max(0, i - 1)], d = line[Math.min(line.length - 1, i + 1)];
      const dx = d.x - a.x, dz = d.z - a.z, l = Math.hypot(dx, dz) || 1;
      const ox = dz / l * out, oz = -dx / l * out;                   // out to sea
      rows.forEach(([o, h], r) => {
        const j = r && r < 3 ? (rand() - 0.5) * 5 : 0;
        const x = p.x + ox * o + j, z = p.z + oz * o + j * 0.5, y = top + (bot - top) * h + (r && r < 3 ? (rand() - 0.5) * 2 : 0);
        pos.push(x, y, z); rockCol(x, y, z, c, top, bot); col.push(c.r, c.g, c.b);
      });
      if (i) { const o = (i - 1) * 4, o2 = i * 4; for (let r = 0; r < 3; r++) idx.push(o + r, o + r + 1, o2 + r, o2 + r, o + r + 1, o2 + r + 1); }
    });
    const geo = keep(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, cliffMat);
    group.add(m);
  };
  const lighthouse = (x, z, y, scale = 1) => {
    // The tower: five stacked bands, white and red, tapering up.
    const tower = [];
    for (let k = 0; k < 5; k++) {
      const y0 = k * 3.8, r0 = 3.1 - (k / 5) * 1.0, r1 = 3.1 - ((k + 1) / 5) * 1.0;
      tower.push([at(new THREE.CylinderGeometry(r1, r0, 3.8, 18, 1, true), 0, y0 + 1.9, 0), k % 2 ? (x, y, z, c) => c.setRGB(0.8, 0.16, 0.13) : (x, y, z, c) => c.setRGB(0.96, 0.95, 0.92)]);
    }
    const g = merge([
      ...tower,
      [at(new THREE.CylinderGeometry(2.6, 2.6, 0.5, 18), 0, 19.2, 0), (x, y, z, c) => c.setRGB(0.15, 0.15, 0.17)],
      [at(new THREE.CylinderGeometry(1.6, 1.6, 2.4, 12), 0, 20.6, 0), (x, y, z, c) => c.setRGB(1.0, 0.95, 0.6)],
      [at(new THREE.ConeGeometry(2.0, 1.8, 12), 0, 22.7, 0), (x, y, z, c) => c.setRGB(0.75, 0.14, 0.12)],
      [at(new THREE.BoxGeometry(7, 3.6, 5), 5.5, 1.8, 0), (x, y, z, c) => c.setRGB(0.95, 0.94, 0.9)],
      [at(new THREE.ConeGeometry(4.6, 2.4, 4), 5.5, 4.8, 0, 0, Math.PI / 4, 0, [1.05, 1, 0.75]), (x, y, z, c) => c.setRGB(0.36, 0.38, 0.42)],
    ]);
    const m = new THREE.Mesh(keep(g), keep(new THREE.MeshLambertMaterial({ vertexColors: true })));
    m.position.set(x, y, z); m.scale.setScalar(scale);
    m.rotation.y = Math.atan2(sx, sz);
    group.add(m);
  };

  if (!hole.ocean) {
    // Land to a cliff-top coastline on the sea side; sea below and beyond.
    const sea = new THREE.Mesh(keep(new THREE.PlaneGeometry(9000, 9000)), keep(new THREE.MeshLambertMaterial({ color: t.water })));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(cx, hole.farH - 24, cz);
    group.add(sea);
    const Dc = ext + 210, ph = [rand() * 6.28, rand() * 6.28];
    const coastU = (v) => Dc + 55 * Math.sin(v / 170 + ph[0]) + 28 * Math.sin(v / 61 + ph[1]);
    const R = 4500, line = [];
    for (let v = -2600; v <= 2600; v += 26) line.push(toW(coastU(v), v));
    const shape = new THREE.Shape();
    const S2 = (p) => [p.x, -p.z];
    const far0 = toW(-R, -2600), far1 = toW(-R, 2600);
    shape.moveTo(...S2(far0));
    for (const p of line) shape.lineTo(...S2(p));
    shape.lineTo(...S2(far1));
    shape.closePath();
    const holePath = new THREE.Path();
    const i = 6;
    holePath.moveTo(b.minX + i, -(b.minZ + i)); holePath.lineTo(b.minX + i, -(b.maxZ - i));
    holePath.lineTo(b.maxX - i, -(b.maxZ - i)); holePath.lineTo(b.maxX - i, -(b.minZ + i));
    shape.holes.push(holePath);
    const landGeo = keep(new THREE.ShapeGeometry(shape));
    landGeo.rotateX(-Math.PI / 2);
    const land = new THREE.Mesh(landGeo, keep(new THREE.MeshLambertMaterial({ color: t.far })));
    land.position.y = hole.farH - 0.05;
    group.add(land);
    // The cliffs hang from the coastline (its sea side is to the right going along +v).
    cliff(hole.seaSide > 0 ? line : line.slice().reverse(), hole.farH - 0.05, hole.farH - 26, 16);
    // A lighthouse on the cliff top, out beyond the green.
    const lv = gv + 140 + rand() * 120;
    const lp = toW(coastU(lv) - 14, lv);
    lighthouse(lp.x, lp.z, hole.farH - 0.1);
    // Heathery hills inland.
    const hillMat = keep(new THREE.MeshLambertMaterial({ color: 0x86905a, flatShading: true }));
    const heather = keep(new THREE.MeshLambertMaterial({ color: 0x8d7d86, flatShading: true }));
    for (let k = 0; k < 12; k++) {
      const v = (rand() - 0.5) * 2400, u = -(ext + 260 + rand() * 600);
      const p = toW(u, v);
      const geo = keep(new THREE.SphereGeometry(90 + rand() * 120, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2));
      const m = new THREE.Mesh(geo, rand() < 0.4 ? heather : hillMat);
      m.position.set(p.x, hole.farH - 10, p.z);
      m.scale.y = 0.2 + rand() * 0.2;
      group.add(m);
    }
  } else {
    // Across the bay: a long, cliff-bound headland with a lighthouse on its point.
    const top = hole.seaLevel + 28;
    const u0 = ext + 230 + rand() * 80, half = 600 + rand() * 250;
    const ring = [];
    for (let k = 0; k <= 64; k++) {
      const a = (k / 64) * Math.PI * 2;
      const wob = 1 + 0.12 * Math.sin(a * 5 + rand()) + 0.06 * Math.sin(a * 11);
      ring.push(toW(u0 + 260 + Math.cos(a) * 260 * wob, gv + 200 + Math.sin(a) * half * wob));
    }
    // Counter-clockwise seen from above has the sea on the right of travel.
    const shape = new THREE.Shape();
    ring.forEach((p, k) => (k ? shape.lineTo(p.x, -p.z) : shape.moveTo(p.x, -p.z)));
    const landGeo = keep(new THREE.ShapeGeometry(shape));
    landGeo.rotateX(-Math.PI / 2);
    const land = new THREE.Mesh(landGeo, keep(new THREE.MeshLambertMaterial({ color: t.far })));
    land.position.y = top;
    group.add(land);
    // cliff() puts the sea on the left of travel: go round so that's outward.
    const mx = ring.reduce((a, p) => a + p.x, 0) / ring.length, mz = ring.reduce((a, p) => a + p.z, 0) / ring.length;
    const d0x = ring[1].x - ring[0].x, d0z = ring[1].z - ring[0].z;
    const outward = (d0z * (ring[0].x - mx) - d0x * (ring[0].z - mz)) > 0;
    cliff(outward ? ring : ring.slice().reverse(), top, hole.seaLevel - 3, 12);
    // The lighthouse on the point nearest the hole.
    let best = ring[0], bd = Infinity;
    for (const p of ring) { const d = Math.hypot(p.x - hole.green.x, p.z - hole.green.z); if (d < bd) { bd = d; best = p; } }
    const back = Math.hypot(best.x - cx, best.z - cz) || 1;
    lighthouse(best.x + (best.x - cx) / back * 22, best.z + (best.z - cz) / back * 22, top - 0.1);
  }
}

// ---------- Hole scene ----------
export function buildHoleScene(hole) {
  const group = new THREE.Group();
  const disposables = [];
  const keep = (o) => { disposables.push(o); return o; };
  const t = hole.theme;
  const b = hole.bounds;
  const W = b.maxX - b.minX, H = b.maxZ - b.minZ;

  // Terrain.
  const { nx, nz, step, heights } = hole.grid;
  // Under each bunker the coarse terrain is dropped out of sight; a fine bunker mesh is drawn
  // there instead (see buildBunker), so the dug-out shape and lip read properly.
  const patches = bunkerPatches(hole);
  const visH = terrainVisualHeights(hole, patches);
  const terrainGeo = keep(gridGeometry(b.minX, b.minZ, nx, nz, step, (x, z, k) => visH[k],
    (x, z) => [(x - b.minX) / W, 1 - (z - b.minZ) / H]));
  const terrainTex = keep(drawHoleTexture(hole));
  const terrainMat = keep(addDetail(new THREE.MeshLambertMaterial({ map: terrainTex }), 0.45, 0.6));
  const tn = terrainNormals(hole);
  terrainGeo.attributes.normal.array.set(tn.array);
  terrainGeo.attributes.normal.needsUpdate = true;
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  group.add(terrain);

  const ground = [terrain];
  for (const pt of patches) { const m = buildBunker(hole, pt, keep, terrainTex.image, tn); ground.push(m); group.add(m); }
  const links = hole.course.theme === 'links';
  if (hole.burn) {
    const [bank, water] = buildBurn(hole, keep, terrainMat, tn);
    group.add(bank, water); ground.push(bank);
  }
  if (hole.walls?.length) group.add(buildWalls(hole, keep));
  if (hole.tufts?.length) group.add(buildTufts(hole, keep));

  // The green and its surrounds (the apron, out to where the green has blended back into the
  // ground) get their own fine mesh on the exact surface. Its lattice lines up with the terrain
  // grid (2.5 / 4), splits cells along the same diagonal and covers whole terrain cells: those
  // whose coarse corners were dropped away under it (terrainVisualHeights). At its outer edge
  // height() is back on the plain grid, so mesh and terrain meet exactly, same texture too.
  const ap = hole.apron;
  const ext = Math.max(ap.a, ap.b) * 1.1 + 4;
  const gs = step / 4;
  const ci0 = Math.floor((ap.x - ext - b.minX) / step), cj0 = Math.floor((ap.z - ext - b.minZ) / step);
  const gx0 = b.minX + ci0 * step, gz0 = b.minZ + cj0 * step;
  const gn = Math.ceil((Math.max(ap.x + ext - gx0, ap.z + ext - gz0)) / step) * 4 + 1;
  const span = (gn - 1) * gs;
  const cellMemo = new Map();
  const greenGeo = keep(gridGeometry(gx0, gz0, gn, gn, gs,
    (x, z) => hole.height(x, z) + GREEN_LIFT,
    (x, z) => [(x - gx0) / span, 1 - (z - gz0) / span],
    (i, j) => {
      const key = ((i >> 2) << 12) | (j >> 2);
      if (!cellMemo.has(key)) cellMemo.set(key, greenCell(hole, ci0 + (i >> 2), cj0 + (j >> 2)));
      return cellMemo.get(key);
    }));
  // Lighting normals with the slopes exaggerated 5x on the putting surface: the sun picks out
  // its swells and hollows the way your eye expects a real green's contours to read.
  {
    const P = greenGeo.attributes.position, Nn = greenGeo.attributes.normal;
    for (let i = 0; i < Nn.count; i++) {
      const k = 1 + 4 * (1 - smoothstep(1.0, 1.25, ellipseQ(hole.fringe, P.getX(i), P.getZ(i))));
      const nx = Nn.getX(i) * k, ny = Nn.getY(i), nz = Nn.getZ(i) * k, l = Math.hypot(nx, ny, nz);
      Nn.setXYZ(i, nx / l, ny / l, nz / l);
    }
  }
  // Out towards its edge, where height() is back on the terrain's own surface, the apron is lit
  // with the terrain's normals so the two meet without a shading seam.
  blendNormals(greenGeo, tn, (x, z) => smoothstep(0.8, 0.97, ellipseQ(ap, x, z)));
  const greenTex = keep(drawGreenTexture(hole, gx0, gz0, span, terrainTex.image));
  const greenMat = keep(greenMaterial(greenTex, hole, patches));
  const greenMesh = new THREE.Mesh(greenGeo, greenMat);
  greenMesh.receiveShadow = true;
  greenMesh.name = 'green';
  group.add(greenMesh);
  ground.push(greenMesh);

  // Water.
  const waterMat = keep(new THREE.MeshLambertMaterial({ color: t.water, transparent: true, opacity: 0.88 }));
  for (const w of hole.waters) {
    if (w.sea) continue;     // an inlet of the sea: the sea's own plane shows through
    const geo = keep(new THREE.CircleGeometry(1, 40));
    // The plane is oversized so it always meets the banks, but it is cut exactly at the hazard's
    // edge: where the ground outside dips below the water level no stray water shows.
    // Ponds that run into one another (one lake drawn as a few ellipses) share a level: each
    // also skips the parts already covered by the ones before it, so no seams show where the
    // see-through planes overlap.
    const prior = hole.waters.slice(0, hole.waters.indexOf(w)).filter((v) => !v.sea && v.level === w.level).slice(-3);
    const pE = [0, 1, 2].map((i) => (prior[i] ? new THREE.Vector4(prior[i].x, prior[i].z, 1 / prior[i].a, 1 / prior[i].b) : new THREE.Vector4(1e6, 1e6, 1, 1)));
    const pR = [0, 1, 2].map((i) => (prior[i] ? new THREE.Vector2(Math.cos(prior[i].rot), Math.sin(prior[i].rot)) : new THREE.Vector2(1, 0)));
    const mat = keep(waterMat.clone());
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.wE = { value: new THREE.Vector4(w.x, w.z, 1 / w.a, 1 / w.b) };
      sh.uniforms.wR = { value: new THREE.Vector2(Math.cos(w.rot), Math.sin(w.rot)) };
      sh.uniforms.pE = { value: pE };
      sh.uniforms.pR = { value: pR };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWaterP;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWaterP = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWaterP; uniform vec4 wE; uniform vec2 wR; uniform vec4 pE[3]; uniform vec2 pR[3];')
        .replace('#include <map_fragment>', `{
          vec2 d = vWaterP - wE.xy;
          if (length(vec2(d.x * wR.x - d.y * wR.y, d.x * wR.y + d.y * wR.x) * wE.zw) > 1.01) discard;
          for (int i = 0; i < 3; i++) {
            vec2 e = vWaterP - pE[i].xy;
            if (length(vec2(e.x * pR[i].x - e.y * pR[i].y, e.x * pR[i].y + e.y * pR[i].x) * pE[i].zw) < 1.0) discard;
          }
        }
        #include <map_fragment>`);
    };
    mat.customProgramCacheKey = () => 'water-clip';
    const m = new THREE.Mesh(geo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = w.rot; // after rotating flat, z-rotation spins it about world y
    m.scale.set(w.a * 1.35, w.b * 1.35, 1);
    m.position.set(w.x, w.level, w.z);
    group.add(m);
  }
  if (hole.island) {
    const m = new THREE.Mesh(keep(new THREE.CircleGeometry(hole.island.r * 1.2, 48)), waterMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(hole.island.x, hole.island.level, hole.island.z);
    group.add(m);
  }

  // Far ground or ocean beyond the map.
  const farGeo = keep(new THREE.PlaneGeometry(9000, 9000));
  if (links) buildLinksFar(hole, keep, group);
  if (hole.ocean) {
    const sea = new THREE.Mesh(farGeo, keep(new THREE.MeshLambertMaterial({ color: t.water })));
    sea.rotation.x = -Math.PI / 2;
    sea.position.set((b.minX + b.maxX) / 2, hole.seaLevel, (b.minZ + b.maxZ) / 2);
    group.add(sea);
  } else if (!links) {
    // A huge ground plane with a hole cut out where the terrain mesh is,
    // so it never covers the course when the camera is up high.
    const shape = new THREE.Shape();
    const R = 4500, cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    shape.moveTo(cx - R, -(cz - R)); shape.lineTo(cx + R, -(cz - R)); shape.lineTo(cx + R, -(cz + R)); shape.lineTo(cx - R, -(cz + R));
    const holePath = new THREE.Path();
    const i = 6; // overlap with the flat edge band of the terrain
    holePath.moveTo(b.minX + i, -(b.minZ + i)); holePath.lineTo(b.minX + i, -(b.maxZ - i));
    holePath.lineTo(b.maxX - i, -(b.maxZ - i)); holePath.lineTo(b.maxX - i, -(b.minZ + i));
    shape.holes.push(holePath);
    const ringGeo = keep(new THREE.ShapeGeometry(shape));
    ringGeo.rotateX(-Math.PI / 2); // shape (x, y) -> world (x, 0, -y)
    const far = new THREE.Mesh(ringGeo, keep(new THREE.MeshLambertMaterial({ color: t.far })));
    far.position.y = hole.farH - 0.05;
    group.add(far);
  }

  // Distant scenery: low-poly hills / mesas / islands.
  if (!links) {
    const rand = mulberry32(hashSeed('far', hole.course.id, hole.index));
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const R = Math.max(W, H) * 0.5 + 250;
    const desert = hole.course.theme === 'desert';
    const farMat = keep(new THREE.MeshLambertMaterial({ color: desert ? 0xc98f5a : hole.ocean ? 0x6aa84f : 0x5b9a45, flatShading: true }));
    for (let i = 0; i < 16; i++) {
      const a = rand() * Math.PI * 2;
      const r = R + rand() * 500;
      const geo = desert
        ? keep(new THREE.CylinderGeometry(40 + rand() * 60, 70 + rand() * 80, 40 + rand() * 60, 7))
        : keep(new THREE.SphereGeometry(80 + rand() * 120, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2));
      const m = new THREE.Mesh(geo, farMat);
      m.position.set(cx + Math.cos(a) * r, (hole.ocean ? hole.seaLevel : hole.farH) + (desert ? 10 : -10), cz + Math.sin(a) * r);
      m.scale.y = desert ? 1 : 0.18 + rand() * 0.18;
      group.add(m);
    }
  }

  // Props (instanced per kind).
  const byKind = {};
  for (const tr of hole.trees) if (!tr.hidden) (byKind[tr.model || tr.kind] ||= []).push(tr);
  const propMat = keep(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sv = new THREE.Vector3();
  const col = new THREE.Color();
  const treeSlot = new Map();   // tree -> { inst, i, matrix, color }
  for (const [kind, list] of Object.entries(byKind)) {
    const inst = new THREE.InstancedMesh(propGeometry(kind), propMat, list.length);
    const tints = PROP_TINT[kind];
    list.forEach((tr, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), tr.rot);
      // Seat it at the lowest point under its base, so on a slope no edge floats.
      const br = kind === 'rock' || kind === 'bush' || kind === 'gorse' ? tr.r * 0.6 : 0.45 * tr.scale;
      let y = tr.y;
      for (let a = 0; a < 8; a++) y = Math.min(y, hole.height(tr.x + Math.cos(a * 0.785) * br, tr.z + Math.sin(a * 0.785) * br));
      v.set(tr.x, y - 0.15, tr.z);
      sv.setScalar(tr.scale);
      m4.compose(v, q, sv);
      inst.setMatrixAt(i, m4);
      inst.setColorAt(i, col.setHex(tints[i % tints.length]));
      treeSlot.set(tr, { inst, i, kind, matrix: m4.clone(), color: tints[i % tints.length] });
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = true;
    inst.receiveShadow = true;
    group.add(inst);
    disposables.push({ dispose: () => inst.dispose() });
  }

  // Trees between the camera and the ball fade to see-through ghosts, so a ball under or
  // behind a tree is never hidden by a wall of trunk and leaves.
  const ghosts = new Map();
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  function fadeTrees(cam, focus) {
    const want = new Set();
    const sx = focus.x - cam.x, sz = focus.z - cam.z, sl2 = sx * sx + sz * sz || 1;
    const near = new Set([...hole.treesNear(cam.x, cam.z), ...hole.treesNear((cam.x + focus.x) / 2, (cam.z + focus.z) / 2), ...hole.treesNear(focus.x, focus.z)]);
    for (const t of near) {
      const tt = Math.max(0, Math.min(1, ((t.x - cam.x) * sx + (t.z - cam.z) * sz) / sl2));
      const d = Math.hypot(cam.x + sx * tt - t.x, cam.z + sz * tt - t.z);
      const lineY = cam.y + (focus.y - cam.y) * tt;
      if (d < t.r + 0.8 && lineY < t.y + t.top + 1) want.add(t);
    }
    for (const [t, g] of ghosts) {
      if (want.has(t)) continue;
      const sl = treeSlot.get(t);
      sl.inst.setMatrixAt(sl.i, sl.matrix); sl.inst.instanceMatrix.needsUpdate = true;
      group.remove(g); g.material.dispose(); ghosts.delete(t);
    }
    for (const t of want) {
      if (ghosts.has(t)) continue;
      const sl = treeSlot.get(t);
      if (!sl) continue;
      const g = new THREE.Mesh(propGeometry(sl.kind), new THREE.MeshLambertMaterial({
        vertexColors: true, color: sl.color, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide,
      }));
      g.matrixAutoUpdate = false; g.matrix.copy(sl.matrix);
      g.renderOrder = 3;
      group.add(g); ghosts.set(t, g);
      sl.inst.setMatrixAt(sl.i, ZERO); sl.inst.instanceMatrix.needsUpdate = true;
    }
    // A ghost right beside the camera would fill the screen as a dark glassy column: hide it.
    for (const [t, g] of ghosts) g.visible = Math.hypot(cam.x - t.x, cam.z - t.z) > t.r + 5;
  }
  disposables.push({ dispose: () => { for (const g of ghosts.values()) g.material.dispose(); ghosts.clear(); } });

  // Tee markers.
  const teeMat = keep(new THREE.MeshLambertMaterial({ color: 0xffffff }));
  for (const sx of [-3.5, 3.5]) {
    const m = new THREE.Mesh(keep(new THREE.SphereGeometry(0.11, 16, 12)), teeMat);
    m.position.set(sx, hole.height(sx, 1.5) + 0.09, 1.5);
    m.castShadow = true;
    group.add(m);
  }

  // Cup and flag.
  const flag = buildFlag(hole, keep);
  group.add(flag.group);

  return {
    group, terrain, ground, flag, fadeTrees,
    dispose() { for (const d of disposables) d.dispose?.(); },
  };
}

function buildFlag(hole, keep) {
  const g = new THREE.Group();
  const { x, z } = hole.pin;
  const y = hole.height(x, z);
  g.position.set(x, y, z);
  // The cup is a real hole: a stencil mask at the green's surface lets its walls, floor and
  // a ball inside it show through the turf, so a holed putt visibly drops in.
  const n = hole.normal(x, z);
  const cupG = new THREE.Group();
  cupG.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(n.x, n.y, n.z));
  g.add(cupG);
  // Drawn ~25% larger than the physics cup (like arcade golf games) so it reads from the putting camera.
  const CR = CUP_R * 1.24, DEPTH = 0.12;
  const TOP = GREEN_LIFT + 0.002;              // just above the green mesh
  // Pulled toward the camera like the green mesh (more so), so the opening never sinks into it.
  const lifted = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 };
  // Worn, slightly darker collar of turf round the cup: helps you find the hole from afar.
  {
    const ring = keep(new THREE.RingGeometry(CR, CR + 0.16, 48, 3).rotateX(-Math.PI / 2));
    const rp = ring.attributes.position, rc = new Float32Array(rp.count * 4);
    for (let i = 0; i < rp.count; i++) {
      const r = Math.hypot(rp.getX(i), rp.getZ(i));
      const f = 1 - Math.min(1, (r - CR) / 0.16);
      rc.set([0.04, 0.17, 0.05, 0.4 * f * f], i * 4);
    }
    ring.setAttribute('color', new THREE.BufferAttribute(rc, 4));
    const collar = new THREE.Mesh(ring, keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, ...lifted })));
    collar.position.y = TOP - 0.001;
    collar.renderOrder = 1;
    cupG.add(collar);
  }
  const mask = new THREE.Mesh(keep(new THREE.CircleGeometry(CR, 48).rotateX(-Math.PI / 2)), keep(new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: false, transparent: true, ...lifted,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  })));
  mask.position.y = TOP;
  mask.renderOrder = 5;
  cupG.add(mask);
  const inCup = (extra = {}) => new THREE.MeshBasicMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.KeepStencilOp, ...extra,
  });
  // Wall: a thin dark edge of soil, the crisp white liner, then plastic falling into shadow.
  // Walls turned toward the sun are a little brighter, which gives the hole its depth.
  const wallGeo = keep(new THREE.CylinderGeometry(CR, CR, DEPTH, 48, 24, true));
  wallGeo.translate(0, TOP - DEPTH / 2, 0);
  const wc = [], wp = wallGeo.attributes.position, tc = new THREE.Color();
  const sunH = new THREE.Vector2(-0.84, -0.54);   // horizontal direction toward the sun
  for (let i = 0; i < wp.count; i++) {
    const dep = TOP - wp.getY(i);
    const px = wp.getX(i), pz = wp.getZ(i), pl = Math.hypot(px, pz) || 1;
    // The inside of the wall faces the centre; it catches sun when that faces the sun.
    const lit = 0.82 + 0.18 * Math.max(0, (-px * sunH.x - pz * sunH.y) / pl);
    if (dep < 0.003) tc.setRGB(0.16, 0.12, 0.07);
    else if (dep < 0.012) tc.setRGB(0.97, 0.97, 0.95);
    else tc.setRGB(0.3, 0.31, 0.3).lerp(new THREE.Color(0.02, 0.025, 0.02), Math.min(1, (dep - 0.012) / 0.05));
    tc.multiplyScalar(lit);
    wc.push(tc.r, tc.g, tc.b);
  }
  wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wc, 3));
  const floor = new THREE.Mesh(keep(new THREE.CircleGeometry(CR, 48).rotateX(-Math.PI / 2)), keep(inCup({ color: 0x050605 })));
  floor.position.y = TOP - DEPTH;
  floor.renderOrder = 5.2;
  const wall = new THREE.Mesh(wallGeo, keep(inCup({ vertexColors: true, side: THREE.BackSide })));
  wall.renderOrder = 5.3;
  cupG.add(floor, wall);

  // Flagstick: pole and flag on a 'stick' group that a caddie can lift out of the hole.
  const stick = new THREE.Group();
  g.add(stick);
  const POLE = 2.6, PR = 0.024;
  const poleGeo = keep(new THREE.CylinderGeometry(PR, PR, POLE, 12));
  poleGeo.translate(0, POLE / 2 - DEPTH + 0.01, 0);   // its foot stands on the floor of the cup
  const pole = new THREE.Mesh(poleGeo, keep(new THREE.MeshLambertMaterial({ color: 0xfafafa })));
  pole.castShadow = true;
  stick.add(pole);
  // The part of the pole down in the cup, seen through the opening (like the cup's walls).
  const poleIn = new THREE.Mesh(poleGeo, keep(inCup({ color: 0xd8d8d8 })));
  poleIn.renderOrder = 5.4;
  stick.add(poleIn);
  const cloth = new THREE.Group();
  cloth.position.y = POLE - DEPTH - 0.36;
  const flagGeo = keep(new THREE.PlaneGeometry(1.1, 0.7, 10, 3));
  flagGeo.translate(0.55 + PR, 0, 0);
  // Red flag with the hole number, readable from both sides.
  const fc = document.createElement('canvas'); fc.width = 128; fc.height = 82;
  const fg = fc.getContext('2d');
  fg.fillStyle = '#ff3b3b'; fg.fillRect(0, 0, 128, 82);
  fg.fillStyle = 'rgba(0,0,0,0.12)'; fg.fillRect(0, 74, 128, 8);
  fg.fillStyle = '#fff'; fg.font = 'bold 54px system-ui, -apple-system, sans-serif'; fg.textAlign = 'center'; fg.textBaseline = 'middle';
  fg.fillText(String(hole.number), 66, 43);
  const ft = keep(new THREE.CanvasTexture(fc)); ft.colorSpace = THREE.SRGBColorSpace; ft.anisotropy = 4;
  const fb = keep(ft.clone()); fb.wrapS = THREE.RepeatWrapping; fb.repeat.x = -1; fb.offset.x = 1; fb.needsUpdate = true;
  const front = new THREE.Mesh(flagGeo, keep(new THREE.MeshLambertMaterial({ map: ft, side: THREE.FrontSide })));
  const back = new THREE.Mesh(flagGeo, keep(new THREE.MeshLambertMaterial({ map: fb, side: THREE.BackSide })));
  front.castShadow = back.castShadow = true;
  cloth.add(front, back);
  stick.add(cloth);
  // Flag points downwind.
  const wd = hole.wind.dir;
  cloth.rotation.y = wd - Math.PI / 2; // local +x -> (sin wd, cos wd)
  const base = flagGeo.attributes.position.array.slice();

  // Lift: 0 = in the hole, 1 = held up and aside (eased in animate()).
  let lift = 0, liftTo = 0, lastT = null;
  const side = new THREE.Vector3(1, 0, 0), lean = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion();
  function pose() {
    const e = lift * lift * (3 - 2 * lift);
    stick.position.set(side.x * 0.42 * e, 1.15 * e, side.z * 0.42 * e);
    q.setFromAxisAngle(lean, -0.2 * e);
    stick.quaternion.copy(q);
    poleIn.visible = e < 0.25;
  }
  return {
    group: g, pole,
    animate(time, windMph) {
      const p = flagGeo.attributes.position.array;
      const amp = 0.04 + windMph * 0.008;
      for (let i = 0; i < p.length; i += 3) {
        const u = (base[i] - PR) / 1.1;
        p[i + 2] = base[i + 2] + Math.sin(time * 6 + u * 5) * amp * u;
        p[i + 1] = base[i + 1] - u * u * 0.05 * Math.max(0, 1 - windMph / 12);   // droops in still air
      }
      flagGeo.attributes.position.needsUpdate = true;
      const dt = lastT == null ? 0 : Math.min(0.1, Math.max(0, time - lastT));
      lastT = time;
      if (lift !== liftTo) {
        // Out briskly (the ball is coming), back in more gently.
        const rate = liftTo > lift ? 2.6 : 0.9;
        lift = liftTo > lift ? Math.min(liftTo, lift + rate * dt) : Math.max(liftTo, lift - rate * dt);
        pose();
      }
    },
    /** Lift the flagstick out (1) or put it back (0). dir: the putt's direction {x, z}. */
    setLift(t, dir = null, instant = false) {
      liftTo = Math.max(0, Math.min(1, t));
      if (dir && lift === 0) {
        // Held out to the side of the line, leaning away from it.
        const l = Math.hypot(dir.x, dir.z) || 1;
        side.set(dir.z / l, 0, -dir.x / l);
        lean.set(dir.x / l, 0, dir.z / l);
      }
      if (instant) { lift = liftTo; pose(); }
    },
    get lift() { return lift; },
    setVisible(v) { stick.visible = v; },
  };
}

// ---------- Poker-chip ball markers ----------
const chipTex = new Map();
/** A casino-style chip in a player's colour, used to mark a ball on the green. */
export function buildChip(color) {
  const hex = '#' + new THREE.Color(color).getHexString();
  if (!chipTex.has(hex)) {
    const top = document.createElement('canvas'); top.width = top.height = 128;
    const g = top.getContext('2d');
    g.fillStyle = hex; g.beginPath(); g.arc(64, 64, 64, 0, Math.PI * 2); g.fill();
    // White edge spots, an inner ring and a centre inlay.
    g.fillStyle = '#fff';
    for (let i = 0; i < 8; i++) {
      g.save(); g.translate(64, 64); g.rotate((i / 8) * Math.PI * 2);
      g.fillRect(-9, -63, 18, 16); g.restore();
    }
    g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 3; g.setLineDash([6, 5]);
    g.beginPath(); g.arc(64, 64, 40, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(255,255,255,.92)'; g.beginPath(); g.arc(64, 64, 30, 0, Math.PI * 2); g.fill();
    g.fillStyle = hex; g.font = 'bold 26px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('BB', 64, 66);
    const side = document.createElement('canvas'); side.width = 128; side.height = 8;
    const sg = side.getContext('2d');
    sg.fillStyle = hex; sg.fillRect(0, 0, 128, 8);
    sg.fillStyle = '#fff'; for (let i = 0; i < 8; i++) sg.fillRect(i * 16 + 4, 0, 8, 8);
    const t1 = new THREE.CanvasTexture(top), t2 = new THREE.CanvasTexture(side);
    t1.colorSpace = t2.colorSpace = THREE.SRGBColorSpace;
    chipTex.set(hex, [t1, t2]);
  }
  const [t1, t2] = chipTex.get(hex);
  // Unit chip (radius 1, thickness 0.16); scaled at use. Cylinder groups: side, top, bottom.
  const geo = new THREE.CylinderGeometry(1, 1, 0.16, 40);
  const mats = [new THREE.MeshLambertMaterial({ map: t2 }), new THREE.MeshLambertMaterial({ map: t1 }), new THREE.MeshLambertMaterial({ map: t1 })];
  const chip = new THREE.Mesh(geo, mats);
  chip.castShadow = true;
  return chip;
}

// ---------- Ball, trail and markers ----------
/** Equirectangular bump map of golf-ball dimples (rows of dimples, fewer near the poles). */
let dimpleTex = null;
function getDimpleTexture() {
  if (dimpleTex) return dimpleTex;
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, W, H);
  const rows = 20;
  const r = (H / rows) * 0.42;
  for (let i = 0; i <= rows; i++) {
    const lat = -90 + (i / rows) * 180;
    const cl = Math.cos(lat * Math.PI / 180);
    const n = Math.max(1, Math.round(rows * 2 * cl));
    const y = (1 - (lat + 90) / 180) * H;
    for (let j = 0; j < n; j++) {
      const x = ((j + (i % 2) * 0.5) / n) * W;
      const rx = Math.min(W / 2, r / Math.max(cl, 0.08));
      for (const ox of [x, x - W, x + W]) {
        const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, '#6d6d6d');
        g.addColorStop(0.7, '#a9a9a9');
        g.addColorStop(1, '#ffffff');
        c.save();
        c.translate(ox, y);
        c.scale(rx, r);
        c.fillStyle = g;
        c.beginPath(); c.arc(0, 0, 1, 0, Math.PI * 2); c.fill();
        c.restore();
      }
    }
  }
  dimpleTex = new THREE.CanvasTexture(cv);
  dimpleTex.anisotropy = 4;
  return dimpleTex;
}

export function buildBall() {
  const mat = new THREE.MeshPhongMaterial({
    color: 0xffffff, emissive: 0x1a1a1a, shininess: 60, specular: 0x666666,
    bumpMap: getDimpleTexture(), bumpScale: 1.6,
  });
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), mat);
  // A soft round contact shadow (fades out to the edge, no hard rim), pulled toward the camera in
  // depth so it can sit right on the ground without flickering, instead of floating as a ring.
  const sc = document.createElement('canvas'); sc.width = sc.height = 64;
  const sg = sc.getContext('2d'), grad = sg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(0.45, 'rgba(0,0,0,0.75)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  sg.fillStyle = grad; sg.fillRect(0, 0, 64, 64);
  const stex = new THREE.CanvasTexture(sc); stex.colorSpace = THREE.SRGBColorSpace;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({
    color: 0x000000, alphaMap: stex, transparent: true, opacity: 0.35, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
  }));
  shadow.renderOrder = 3;
  shadow.rotation.x = -Math.PI / 2;
  return { ball, shadow, mat };
}

export function buildTrail() {
  const N = 90;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 2 * 3), 3));
  const idx = [];
  for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  const pts = [];
  let colors = [0xffffff];
  const c = new THREE.Color();
  return {
    mesh,
    setColors(cs) { colors = cs; mesh.visible = !!cs; },
    reset() { pts.length = 0; geo.setDrawRange(0, 0); },
    push(p, camPos) {
      if (!colors) return;
      pts.unshift({ x: p.x, y: p.y, z: p.z });
      if (pts.length > N) pts.pop();
      const pos = geo.attributes.position.array, col = geo.attributes.color.array;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], bpt = pts[Math.min(i + 1, pts.length - 1)];
        const prev = pts[Math.max(i - 1, 0)];
        // Ribbon facing the camera: offset perpendicular to travel and view.
        const dx = prev.x - bpt.x, dy = prev.y - bpt.y, dz = prev.z - bpt.z;
        const vx = camPos.x - a.x, vy = camPos.y - a.y, vz = camPos.z - a.z;
        let ox = dy * vz - dz * vy, oy = dz * vx - dx * vz, oz = dx * vy - dy * vx;
        const ol = Math.hypot(ox, oy, oz) || 1;
        const camDist = Math.hypot(vx, vy, vz);
        const w = (0.04 + camDist * 0.0035) * (1 - i / N);
        ox = ox / ol * w; oy = oy / ol * w; oz = oz / ol * w;
        pos.set([a.x + ox, a.y + oy, a.z + oz, a.x - ox, a.y - oy, a.z - oz], i * 6);
        c.setHex(colors[Math.floor((i / 4) % colors.length)]);
        const fade = 1 - i / N;
        col.set([c.r * fade + (1 - fade), c.g * fade + (1 - fade), c.b * fade + (1 - fade)], i * 6);
        col.set([c.r * fade + (1 - fade), c.g * fade + (1 - fade), c.b * fade + (1 - fade)], i * 6 + 3);
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      geo.setDrawRange(0, Math.max(0, (pts.length - 1) * 6));
    },
  };
}

/** Ring that shows where a full-power shot will land. */
export function buildTargetRing() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false });
  const outer = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.2, 40), mat);
  const inner = new THREE.Mesh(new THREE.RingGeometry(0.6, 1.0, 24), mat);
  outer.rotation.x = inner.rotation.x = -Math.PI / 2;
  g.add(outer, inner);
  g.renderOrder = 5;
  return g;
}

/** Floating crosshair that marks the full-power landing spot (always faces the camera). */
export function buildTargetMarker() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.lineWidth = 10; g.strokeStyle = 'rgba(0,0,0,0.25)';
  g.beginPath(); g.arc(64, 64, 44, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 7; g.strokeStyle = '#fff';
  g.beginPath(); g.arc(64, 64, 44, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#ffe14d';
  g.beginPath(); g.arc(64, 64, 13, 0, Math.PI * 2); g.fill();
  g.lineWidth = 4; g.strokeStyle = '#fff';
  for (const [x0, y0, x1, y1] of [[64, 6, 64, 30], [64, 98, 64, 122], [6, 64, 30, 64], [98, 64, 122, 64]]) {
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  sprite.scale.set(0.075, 0.075, 1);
  sprite.renderOrder = 7;
  return sprite;
}

/** Dotted aim line used while putting. */
export function buildAimDots(count = 40) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false });
  const inst = new THREE.InstancedMesh(new THREE.CircleGeometry(0.07, 10), mat, count);
  inst.renderOrder = 6;
  inst.frustumCulled = false;
  return inst;
}

/**
 * Direction-only aim arrow: a few chevrons on the ground just ahead of the ball that
 * ripple outward. It shows which way you're aiming, never where the ball will land.
 */
export function buildAimArrow() {
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-0.55, 0); shape.lineTo(0, 0.5); shape.lineTo(0.55, 0);
  shape.lineTo(0.55, -0.22); shape.lineTo(0, 0.26); shape.lineTo(-0.55, -0.22);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(Math.PI / 2);    // lie flat; the tip (+y in the shape) now points to local +z
  const chevrons = [];
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    m.position.z = 1.6 + i * 1.25;
    m.renderOrder = 5;
    g.add(m);
    chevrons.push(m);
  }
  // Drape each chevron on the terrain (positions are relative to the group at the ball).
  const _w = new THREE.Vector3();
  g.userData.place = (hole) => {
    g.updateMatrixWorld(true);
    for (const m of chevrons) {
      m.position.y = 0;
      m.getWorldPosition(_w);
      m.position.y = (hole.height(_w.x, _w.z) + 0.05 - g.position.y) / (g.scale.y || 1);
    }
  };
  g.userData.tick = (t) => {
    chevrons.forEach((m, i) => { m.material.opacity = 0.25 + 0.6 * Math.max(0, Math.sin(t * 3 - i * 0.9)); });
  };
  return g;
}

/** Slope arrows drawn on the green while putting. */
export function buildSlopeArrows(hole) {
  const pts = [];
  const gr = hole.green;
  for (let x = gr.x - gr.a; x <= gr.x + gr.a; x += 2.2) {
    for (let z = gr.z - gr.b; z <= gr.z + gr.b; z += 2.2) {
      if (hole.surface(x, z) === S.GREEN) pts.push({ x, z });
    }
  }
  const shape = new THREE.Shape();
  // A chevron pointing +y (downhill once placed).
  shape.moveTo(-0.2, 0); shape.lineTo(0, 0.16); shape.lineTo(0.2, 0); shape.lineTo(0.2, 0.09); shape.lineTo(0, 0.25); shape.lineTo(-0.2, 0.09); shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  geo.rotateX(-Math.PI / 2); // arrow points toward -z in xz-plane... flip so tip is +z
  geo.rotateY(Math.PI);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false });
  const inst = new THREE.InstancedMesh(geo, mat, Math.max(1, pts.length));
  inst.count = pts.length;
  inst.renderOrder = 4;
  const info = pts.map((p) => {
    const g = hole.grad(p.x, p.z);
    const mag = Math.hypot(g.x, g.z);
    return { ...p, dx: -g.x / (mag || 1), dz: -g.z / (mag || 1), mag };
  });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3();
  const col = new THREE.Color();
  return {
    mesh: inst,
    update(time) {
      info.forEach((p, i) => {
        const phase = (time * 0.6 + (p.x + p.z) * 0.05) % 1;
        const off = (phase - 0.5) * 0.9;
        const x = p.x + p.dx * off, z = p.z + p.dz * off;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(p.dx, p.dz));
        v.set(x, hole.height(x, z) + 0.05, z);
        const sc = 0.6 + Math.min(1, p.mag / 0.03) * 0.8;
        s.set(sc, 1, sc);
        m4.compose(v, q, s);
        inst.setMatrixAt(i, m4);
        const strength = Math.min(1, p.mag / 0.035);
        inst.setColorAt(i, col.setRGB(1, 1 - strength * 0.55, 1 - strength * 0.85));
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    },
  };
}

/**
 * Putting read, like the classic console golf games: a grid of thin light lines draped over the
 * green (their bends are what make its hills and hollows read in 3D), a soft heat map under it
 * (blue flat -> red steep) and little dots that drift downhill, faster where it's steeper.
 */
const UP = new THREE.Vector3(0, 1, 0);
export function buildGreenGrid(hole) {
  const gr = hole.green;
  const R = Math.max(gr.a, gr.b) + 2.5;
  const onGreen = (x, z) => { const s = hole.surface(x, z); return s === S.GREEN || s === S.FRINGE; };
  // Colour scale: 0 flat, 1 at 5.5% and steeper (a 2-3% pin area reads green-yellow).
  const steep = (x, z) => { const g = hole.grad(x, z); return Math.min(1, Math.hypot(g.x, g.z) / 0.055); };
  const c = new THREE.Color();

  // Grid lines: ribbons ~2 cm wide laid on the surface (sampled every 1/3 yard, finer than the
  // green's own mesh, so they hug it), squared to the line of play, a yard apart. They fade out
  // across the fringe. Pale warm tint where it's steep.
  const pos = [], col = [], idx = [];
  const ca = Math.cos(gr.rot), sa = Math.sin(gr.rot);
  const LW = 0.0075, SEG = 1 / 3, SP = 1;
  const white = new THREE.Color(0xffffff), warm = new THREE.Color(0xffd27a);
  const lineAlpha = (x, z) => 1 - smoothstep(0.985, 1.12, ellipseQ(hole.fringe, x, z));
  for (const dir of [0, 1]) {
    for (let o = -R; o <= R + 1e-6; o += SP) {
      let prev = -1;
      for (let t = -R; t <= R + 1e-6; t += SEG) {
        // Green-local (across, along) -> world, as in hole.js.
        const across = dir ? o : t, along = dir ? t : o;
        const x = gr.x + across * ca + along * sa, z = gr.z - across * sa + along * ca;
        const al = lineAlpha(x, z);
        if (al <= 0) { prev = -1; continue; }
        // Offset sideways (horizontal, perpendicular to the line) for the ribbon's two edges.
        const px = dir ? sa : ca, pz = dir ? ca : -sa;   // unit vector along the line
        const nx = -pz * LW, nz = px * LW;
        const k = steep(x, z);
        c.copy(white).lerp(warm, smoothstep(0.45, 1, k));
        const a = al * (0.55 + 0.15 * k);
        const base = pos.length / 3;
        for (const sg of [1, -1]) {
          const vx = x + nx * sg, vz = z + nz * sg;
          pos.push(vx, hole.height(vx, vz) + GREEN_LIFT + 0.004, vz);
          col.push(c.r, c.g, c.b, a);
        }
        if (prev >= 0) idx.push(prev, prev + 1, base, prev + 1, base + 1, base);
        prev = base;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const lineMat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -9,
  });
  // Right under the camera the lines would read as thick bars: thin them out up close.
  lineMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vLineFade;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vLineFade = smoothstep(0.8, 3.2, distance((modelMatrix * vec4(transformed, 1.0)).xyz, cameraPosition));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLineFade;')
      .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= mix(0.35, 1.0, vLineFade);');
  };
  lineMat.customProgramCacheKey = () => 'green-grid-lines';
  const lines = new THREE.Mesh(geo, lineMat);
  lines.renderOrder = 3;

  // Flow streaks: short dashes that slide downhill, pointing the way the ball will fall.
  const N = 260;
  const dotGeo = new THREE.CircleGeometry(0.065, 10);
  dotGeo.rotateX(-Math.PI / 2);
  dotGeo.scale(0.8, 1, 3.2);
  const dotMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -10 });
  // Dots right under the camera would read as big white blobs: fade them out up close.
  dotMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vDotFade;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 dw = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          dw = instanceMatrix * dw;
        #endif
        vDotFade = smoothstep(1.4, 3.6, distance((modelMatrix * dw).xyz, cameraPosition));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDotFade;')
      .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vDotFade;');
  };
  dotMat.customProgramCacheKey = () => 'slope-dots';
  const dots = new THREE.InstancedMesh(dotGeo, dotMat, N);
  dots.renderOrder = 4;
  dots.frustumCulled = false;
  const ds = [];
  const respawn = (d, initial) => {
    for (let k = 0; k < 20; k++) {
      const x = gr.x + (Math.random() * 2 - 1) * R, z = gr.z + (Math.random() * 2 - 1) * R;
      if (hole.surface(x, z) === S.GREEN) { d.x = x; d.z = z; break; }
    }
    d.life = 1.6 + Math.random() * 1.4;
    d.age = initial ? Math.random() * d.life : 0;
  };
  for (let i = 0; i < N; i++) { const d = {}; respawn(d, true); ds.push(d); }

  // Heat map: the green tinted by steepness, blue (flat) -> cyan -> yellow -> red (steep). No
  // green in the scale: it vanished against the grass right where most pins sit.
  const HEAT = [[0, 0x2f6fed], [0.25, 0x22c8e8], [0.45, 0xfff04a], [0.65, 0xffb21f], [0.82, 0xff6a1f], [1, 0xe8322b]].map(([t, h]) => [t, new THREE.Color(h)]);
  const heat = (k, out) => {
    for (let i = 1; i < HEAT.length; i++) {
      if (k <= HEAT[i][0]) return out.copy(HEAT[i - 1][1]).lerp(HEAT[i][1], (k - HEAT[i - 1][0]) / (HEAT[i][0] - HEAT[i - 1][0]));
    }
    return out.copy(HEAT[HEAT.length - 1][1]);
  };
  const hs = 0.5, n = Math.ceil((2 * R) / hs);
  const heatGeo = new THREE.PlaneGeometry(2 * R, 2 * R, n, n);
  heatGeo.rotateX(-Math.PI / 2);
  const hp = heatGeo.attributes.position;
  const hcol = new Float32Array(hp.count * 4);
  for (let i = 0; i < hp.count; i++) {
    const x = gr.x + hp.getX(i), z = gr.z + hp.getZ(i);
    hp.setXYZ(i, x, hole.height(x, z) + GREEN_LIFT + 0.003, z);
    heat(steep(x, z), c);
    const sf = hole.surface(x, z);
    hcol.set([c.r, c.g, c.b, sf === S.GREEN ? 0.34 : sf === S.FRINGE ? 0.08 : 0], i * 4);
  }
  heatGeo.setAttribute('color', new THREE.BufferAttribute(hcol, 4));
  heatGeo.computeBoundingSphere();
  const heatMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  const heatMesh = new THREE.Mesh(heatGeo, heatMat);
  heatMesh.renderOrder = 2;

  const mesh = new THREE.Group();
  mesh.add(heatMesh, lines, dots);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  let last = null;
  return {
    mesh,
    update(time) {
      const dt = last == null ? 0 : Math.min(0.05, time - last);
      last = time;
      for (let i = 0; i < N; i++) {
        const d = ds[i];
        d.age += dt;
        if (d.age > d.life || !onGreen(d.x, d.z)) respawn(d, false);
        const g = hole.grad(d.x, d.z);
        const mag = Math.hypot(g.x, g.z);
        const sp = 0.15 + mag * 32;   // yards per second
        if (mag > 1e-5) { d.x -= (g.x / mag) * sp * dt; d.z -= (g.z / mag) * sp * dt; }
        const f = Math.sin(Math.PI * Math.min(1, d.age / d.life));
        v.set(d.x, hole.height(d.x, d.z) + GREEN_LIFT + 0.007, d.z);
        // Streak along the fall line; longer where it's steeper.
        if (mag > 1e-5) q.setFromAxisAngle(UP, Math.atan2(-g.x, -g.z));
        const st = Math.min(1, mag / 0.04);
        sc.set(0.5 + f * 0.6, 1, (0.4 + f * 0.6) * (0.6 + st * 0.9));
        m4.compose(v, q, sc);
        dots.setMatrixAt(i, m4);
      }
      dots.instanceMatrix.needsUpdate = true;
    },
    dispose() { geo.dispose(); lineMat.dispose(); dotGeo.dispose(); dotMat.dispose(); heatGeo.dispose(); heatMat.dispose(); },
  };
}
