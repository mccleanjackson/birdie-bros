// A round of golf: hole loading, turns, the swing meter, shot simulation,
// ball playback, camera work and scoring.
import * as THREE from 'three';
import { CLUBS, BALLS, TRAILS, COURSES, SHOT_SHAPES, CLUB_BRANDS, pickWeather } from './data.js';
import { S, SURFACES, CUP_R, MPH, DEG, newBall, launch, roll, stepBall, speedForCarry, puttSpeed, simulateFlat } from './physics.js';
import { buildHole } from './hole.js';
import { buildHoleScene, buildChip, buildBall, buildTrail, buildTargetRing, buildTargetMarker, buildAimDots, buildAimArrow, buildGreenGrid, aimShadows } from './world.js';
import { createGolfer } from './golfer.js';
import { cpuHoleScore } from './cpu.js';
import { createFx } from './fx.js';
import { sfx } from './audio.js';
import { writeSave } from './save.js';
import { clamp, lerp, smoothstep, ft, scoreName, toPar } from './util.js';

const SIM_HZ = 120;
const METER_MIN = -0.15, METER_MAX = 1.1;
const WIND_GAIN = 1.7;          // a touch stronger than real, so the wind is always worth playing
const PLAYER_BALL_COLORS = [null, 0xffe14d, 0xff7fc4, 0x7fd4ff];
const MAP_HINT = 'Drag to look around · pinch to zoom · tap to measure';
const PT = CLUBS.findIndex((c) => c.id === 'PT');
const DR = 0;

const $ = (id) => document.getElementById(id);

/** Ball state at a recorded frame of a pre-simulated shot. */
function frameAt(sim, idx) {
  const i = Math.min(Math.max(0, idx), sim.n - 1) * 4, f = sim.frames;
  return { x: f[i], y: f[i + 1], z: f[i + 2], air: f[i + 3] === 1 };
}
const smooth = (k, dt) => 1 - Math.exp(-k * dt);
// Follow-camera framing limits: how far it may look up at the ball, and down on it.
const CAM_MAX_UP = 20 * Math.PI / 180, CAM_MAX_DOWN = 58 * Math.PI / 180;

// Little trajectory icons for the shot-shape picker (top view for curves, side view for height).
const ICON = (d, cx, cy, ground = false) => `${ground ? '<path d="M2 21h20" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>' : ''}<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="2.4" fill="currentColor"/>`;
const SHAPE_ICONS = {
  normal: ICON('M12 21V6', 12, 4),
  draw: ICON('M12 21C17 14 16 8 9 5', 8, 4.6),
  fade: ICON('M12 21C7 14 8 8 15 5', 16, 4.6),
  stinger: ICON('M3 19C9 15 15 14.5 19 15', 20.5, 15, true),
  high: ICON('M3 20C6 3 14 2 18 17', 18.6, 19, true),
};

export class Round {
  /**
   * ctx: { scene, camera, renderer, save, events: { holeComplete(data), roundComplete(data), quit() } }
   * config: { mode: 'quick'|'tour'|'match', courseId, players: [{ name }], code, field?, rival?, event? }
   */
  constructor(ctx, config) {
    this.ctx = ctx;
    this.cfg = config;
    this.course = COURSES.find((c) => c.id === config.courseId);
    this.weather = pickWeather(config.weather || 'random', this.course, config.code, config.tour?.weatherShift || 0);
    // Wet ground: less roll everywhere, slower greens.
    this.rollMul = this.weather.rain ? 1.35 : 1;
    this.pars = this.course.holes.map((h) => h.par);
    // Multiplayer on one phone: each player may bring their own look (outfit, ball, trail).
    this.players = config.players.map((p, i) => {
      const ballId = p.look?.ball || (i === 0 ? ctx.save.eq.ball : null);
      const ball = BALLS.find((b) => b.id === ballId);
      return {
        name: p.name, idx: i, scores: [], strokes: 0, holed: false, pos: null, prev: null,
        look: p.look || null, ball: ball?.id || null,
        trail: p.look ? p.look.trail : i === 0 ? ctx.save.eq.trail : 'none',
        color: ball ? ball.color : PLAYER_BALL_COLORS[i] || 0xffffff,
      };
    });
    this.field = config.field || null;   // tournament CPU players
    this.rival = config.rival || null;   // match play CPU
    this.holeIdx = 0;
    this.root = new THREE.Group();
    ctx.scene.add(this.root);

    this.golfer = createGolfer();
    this.golfer.setOutfit(this.players[0].look || ctx.save.eq);
    this._outfitOf = this.players[0];
    this.root.add(this.golfer.root);

    const b = buildBall();
    this.ballMesh = b.ball; this.ballShadow = b.shadow;
    this.ballMesh.material.color.setHex(this.players[0].color);
    this.root.add(this.ballMesh, this.ballShadow);
    // A copy of the ball drawn only inside the cup opening (stencil), so the part of the ball
    // below the green's surface shows as it drops into the hole.
    const cm = this.ballMesh.material.clone();
    Object.assign(cm, { transparent: true, depthTest: false, depthWrite: false, stencilWrite: true, stencilRef: 1,
      stencilFunc: THREE.EqualStencilFunc, stencilZPass: THREE.KeepStencilOp });
    this.cupBall = new THREE.Mesh(this.ballMesh.geometry, cm);
    this.cupBall.renderOrder = 7;
    this.cupBall.visible = false;
    this.root.add(this.cupBall);
    this.applyBallLook(this.players[0]);
    this.otherBalls = this.players.map((p) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), new THREE.MeshLambertMaterial({ color: p.color, emissive: 0x222222 }));
      m.visible = false;
      this.root.add(m);
      return m;
    });
    // Poker-chip markers for balls waiting on the green.
    const CHIP_COLORS = [0xd62828, 0x1d4ed8, 0x1b1b1b, 0x16a34a];
    this.chips = this.players.map((p, i) => {
      const c = buildChip(CHIP_COLORS[i % 4]);
      c.visible = false;
      this.root.add(c);
      return c;
    });

    this.trail = buildTrail();
    this.trail.setColors(TRAILS.find((t) => t.id === this.players[0].trail)?.colors || null);
    this.root.add(this.trail.mesh);

    this.ring = buildTargetRing();
    this.root.add(this.ring);
    this.marker = buildTargetMarker();
    this.root.add(this.marker);
    this.dots = buildAimDots(60);
    this.root.add(this.dots);
    // A short chevron arrow at the ball shows the direction only; where the shot lands is
    // up to the player's read of distance, wind and slope.
    this.aimArrow = buildAimArrow();
    this.root.add(this.aimArrow);
    this.gvPan = new THREE.Vector2();
    // Map view: where the map is centred (yards from its home spot), how far out, and which way is up.
    this.mapPan = new THREE.Vector2();
    this.mapZoom = 1;
    this.mapYaw = 0;
    this._shadowFocus = new THREE.Vector3();

    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.camGoalPos = new THREE.Vector3();
    this.camGoalLook = new THREE.Vector3();
    this.time = 0;
    this.speedCache = new Map();
    this.raycaster = new THREE.Raycaster();
    this.shape = 'normal';
    this.greenView = false;
    this.aerial = false;
    this.shapeCache = new Map();
    this.swingMode = ctx.save.settings.swingMode || 'pull';
    // The slope read on the green (colours, grid, downhill streaks): on unless switched off.
    this.slopeOn = ctx.save.settings.slopeMap !== false;
    document.body.classList.toggle('tap-mode', this.swingMode === 'tap');
    this._axis = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._fv = new THREE.Vector3();
    this.bindInput();
    this.loadHole(0);
  }

  // ---------------------------------------------------------------- holes
  loadHole(i) {
    this.holeIdx = i;
    if (this.holeScene) { this.root.remove(this.holeScene.group); this.holeScene.dispose(); }
    if (this.slope) { this.root.remove(this.slope.mesh); this.slope.dispose(); }
    const hole = buildHole(this.course, i, this.cfg.code, this.weather);
    this.hole = hole;
    this.holeScene = buildHoleScene(hole);
    this.root.add(this.holeScene.group);
    this.slope = buildGreenGrid(hole);
    if (this.fx) this.fx.setHole(hole); else this.fx = createFx(this.root, hole);
    this.slope.mesh.visible = false;
    this.root.add(this.slope.mesh);

    const t = this.weather.rain ? { ...hole.theme, sky: [0x7d8a96, 0xb9c2c9], fog: 0xaeb7bf } : hole.theme;
    this.ctx.setTheme(t);
    this.setStormLight(!!this.weather.rain);
    const w = hole.wind;
    this.wind = { x: Math.sin(w.dir) * w.mph * MPH * WIND_GAIN, z: Math.cos(w.dir) * w.mph * MPH * WIND_GAIN };
    this.env = {
      height: hole.height, normal: hole.normal, grad: hole.grad, surface: hole.surface,
      wind: this.wind, obstacle: (b) => this.treeHit(b), rollMul: this.rollMul, firm: hole.firm,
    };
    this.calmEnv = { ...this.env, wind: { x: 0, z: 0 }, obstacle: null };
    for (const p of this.players) {
      p.strokes = 0; p.holed = false; p.pickedUp = false;
      p.pos = { x: 0, y: hole.tee.y, z: 0 };
      p.prev = { ...p.pos };
    }
    this.otherBalls.forEach((m) => (m.visible = false));
    this.chips.forEach((c) => (c.visible = false));
    this.cur = null;
    $('hHole').textContent = `Hole ${hole.number}`;
    $('hPar').textContent = `Par ${hole.par} · ${Math.round(hole.length)}y`;
    $('windText').textContent = `${this.weather.rain ? '🌧 ' : ''}${w.mph} mph`;
    this.cur = this.players[0];
    this.updateHud();
    this.startFlyover();
  }

  startFlyover() {
    this.phase = 'flyover';
    this.fly = { t: 0, dur: 4.2 };
    this.showSwingUI(false);
    const h = this.hole;
    this.banner(`Hole ${h.number}${h.spec?.name ? ` · ${h.spec.name}` : ''}`, `Par ${h.par} · ${Math.round(h.length)} yards${h.wind.mph ? ` · Wind ${h.wind.mph} mph` : ''}`, 3.6);
    this.golfer.root.visible = false;
    this.ballMesh.visible = false;
    this.ballShadow.visible = false;
    this.ring.visible = this.marker.visible = this.dots.visible = this.aimArrow.visible = false;
  }

  skipFlyover() {
    if (this.phase !== 'flyover') return;
    this.hideBanner();
    this.beginTurn(true);
  }

  // ---------------------------------------------------------------- turns
  activePlayers() { return this.players.filter((p) => !p.holed); }

  distToPin(p) { return Math.hypot(p.x - this.hole.pin.x, p.z - this.hole.pin.z); }

  beginTurn(snapCamera = false) {
    const left = this.activePlayers();
    if (!left.length) return this.endHole();
    // Golf etiquette: whoever is farthest from the hole plays next.
    let next = left[0];
    for (const p of left) if (this.distToPin(p.pos) > this.distToPin(next.pos) + 0.01) next = p;
    const changed = this.cur !== next;
    this.cur = next;
    const p = next;
    const h = this.hole;
    this.lie = h.surface(p.pos.x, p.pos.z);
    p.pos.y = h.height(p.pos.x, p.pos.z);
    this.applyBallLook(p);
    // Pass-and-play looks: dress the golfer and set the trail for whoever is up.
    if (p.look && this._outfitOf !== p) {
      this._outfitOf = p;
      this.golfer.setOutfit(p.look);
      this.trail.setColors(TRAILS.find((t) => t.id === p.trail)?.colors || null);
    }
    this.ballMesh.visible = true; this.ballShadow.visible = true;
    this.cupBall.visible = false;
    // The flagstick stays in (it marks the hole); a caddie lifts it out as a putt drops.
    this.holeScene.flag.setVisible(true);
    this.holeScene.flag.setLift(0, null, true);
    this.players.forEach((q, i) => {
      const m = this.otherBalls[i], chip = this.chips[i];
      const waiting = q !== p && !q.holed && this.players.length > 1;
      // On the green a waiting ball is lifted and marked with a chip, as in real golf.
      const onGreen = waiting && h.surface(q.pos.x, q.pos.z) === S.GREEN;
      chip.visible = onGreen && Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) > 0.12;
      if (chip.visible) {
        const n = h.normal(q.pos.x, q.pos.z);
        chip.position.set(q.pos.x, q.pos.y + 0.03, q.pos.z);
        chip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(n.x, n.y, n.z));
      }
      const overlap = Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) < 1.5;
      m.visible = waiting && !onGreen && !overlap;
      if (m.visible) { m.position.set(q.pos.x, q.pos.y + 0.09, q.pos.z); m.scale.setScalar(0.09); }
    });
    this.shape = 'normal';
    this.greenView = false;
    this.lowView = false;
    this.clearMeasure();
    this.clubIdx = this.pickClub();
    this.aimYaw = this.defaultYaw();
    this.aerial = false;
    this.pull = null;
    this._lastB = null;
    this.ballMesh.quaternion.identity();
    this.updateViewButtons();
    this.updateShapeButton();
    this.closeShapePicker();
    this.setPadPath(true);
    $('aimHint').textContent = 'Drag to aim';
    this.phase = 'aim';
    this.meter = { phase: 'idle', v: 0 };
    this.updateMeterUI();
    this.golfer.root.visible = true;
    this.trail.reset();
    this.refreshAim();
    this.updateHud();
    this.showSwingUI(true);
    if (this.players.length > 1 && changed) this.toast(`${p.name}'s turn`, 1.4);
    if (!snapCamera && Math.hypot(this.camPos.x - p.pos.x, this.camPos.z - p.pos.z) > 60) snapCamera = true;
    if (snapCamera) {
      this.addressCamera();
      this.camPos.copy(this.camGoalPos); this.camLook.copy(this.camGoalLook);
    }
  }

  pickClub() {
    const lie = this.lie;
    const d = this.distToPin(this.cur.pos);
    if (lie === S.GREEN) return PT;
    if ((lie === S.FRINGE || lie === S.FAIRWAY) && d < 9) return PT;
    const isTee = this.cur.strokes === 0;
    for (let i = PT - 1; i >= 0; i--) {
      if (i === DR && !isTee) continue;
      const carry = this.maxCarry(i);
      const rollAllow = i < 4 ? 14 : i < 9 ? 6 : 2;
      if (carry + rollAllow >= d) return i;
    }
    return isTee ? DR : 1;
  }

  defaultYaw() {
    const p = this.cur.pos, h = this.hole;
    const toPin = Math.atan2(h.pin.x - p.x, h.pin.z - p.z);
    if (this.clubIdx === PT) return toPin;
    const reach = this.maxCarry(this.clubIdx) + (this.clubIdx < 4 ? 18 : 6);
    const d = this.distToPin(p);
    if (h.par === 3 || d <= reach * 1.05) return toPin;
    const pi = h.pathInfo(p.x, p.z);
    const s = pi.s;
    // Aim at the centerline at our reach, but never past the point where the green comes in range.
    const tgt = h.at(Math.min(s + reach * 0.95, h.length));
    return Math.atan2(tgt.x - p.x, tgt.z - p.z);
  }

  // ---------------------------------------------------------------- clubs & shots
  clubLevel(i) { return this.ctx.save.upgrades[CLUBS[i].group] || 0; }
  ballPerk() { return BALLS.find((b) => b.id === this.cur?.ball)?.perk || {}; }
  /** Ball colour (and the gold ball's glow) for a player. */
  applyBallLook(p) {
    this.ballMesh.material.color.setHex(p.color);
    this.ballMesh.material.emissive.setHex(BALLS.find((b) => b.id === p.ball)?.metal ? 0x664400 : 0x1a1a1a);
    this.cupBall.material.color.setHex(p.color);
  }
  isMain() { return this.cur?.idx === 0; }

  /** Effective max carry for a club from the current lie (yards). */
  maxCarry(i, base = false) {
    const c = CLUBS[i];
    if (c.id === 'PT') return 0;
    const main = this.isMain();
    let m = 1 + (main ? this.clubLevel(i) * 0.025 : 0);
    m *= this.ballPerk().dist || 1;
    let lieMul = SURFACES[this.lie]?.dist ?? 1;
    if (this.lie === S.SAND && c.group === 'wedges') lieMul = c.id === 'SW' || c.id === 'LW' ? 0.95 : 0.88;
    if (c.id === 'DR' && this.lie !== S.TEE) lieMul *= 0.9;
    if (this.weather?.rain) lieMul *= 0.96;   // heavy, wet air and a damp ball
    const shapeMul = base || this.shape === 'normal' ? 1 : this.shapeInfo(i).ratio;
    return c.carry * m * lieMul * shapeMul;
  }

  // ---------------------------------------------------------------- shot shapes
  shapeAllowed(i, id) {
    const sh = SHOT_SHAPES.find((x) => x.id === id);
    if (!sh || i === PT) return id === 'normal';
    return sh.maxClub == null || i <= sh.maxClub;
  }

  /** Launch parameters for club i hit with a shape. */
  shapeParams(i, id = this.shape) {
    const c = CLUBS[i];
    const sh = SHOT_SHAPES.find((x) => x.id === id) || SHOT_SHAPES[0];
    let launchDeg = c.launch * (sh.launchMul || 1) + (sh.launch || 0);
    if (sh.id === 'high' && c.group === 'wedges') launchDeg += 4;
    return {
      launchDeg, lift: c.lift * (sh.lift || 1), check: c.check * (sh.check || 1),
      side: (sh.side || 0) * Math.max(0.55, c.curve), wind: sh.wind ?? 1, shape: sh,
    };
  }

  /** How a shape changes carry, and how far left/right to start it so it finishes on the aim line. */
  shapeInfo(i, id = this.shape) {
    const key = `${i}:${id}`;
    let v = this.shapeCache.get(key);
    if (v) return v;
    const c = CLUBS[i];
    const speed = this.speedFor(c, c.carry);
    const sp = this.shapeParams(i, id);
    const base = simulateFlat({ yaw: 0, launchDeg: c.launch, speed, lift: c.lift, check: c.check });
    const r = simulateFlat({ yaw: 0, launchDeg: sp.launchDeg, speed, lift: sp.lift, side: sp.side, check: sp.check });
    v = { ratio: r.carry / base.carry, yawOff: r.carry > 0 ? -r.landSide / r.carry : 0, roll: r.total - r.carry };
    this.shapeCache.set(key, v);
    return v;
  }

  setShape(id) {
    if (this.phase !== 'aim' || !this.shapeAllowed(this.clubIdx, id)) return;
    this.shape = id;
    sfx.click();
    this.updateShapeButton();
    this.refreshAim();
  }

  updateShapeButton() {
    const sh = SHOT_SHAPES.find((x) => x.id === this.shape) || SHOT_SHAPES[0];
    const wedge = CLUBS[this.clubIdx]?.group === 'wedges';
    $('shapeIcon').innerHTML = SHAPE_ICONS[sh.id];
    $('shapeName').textContent = sh.id === 'high' && wedge ? sh.flop : sh.name;
    $('btnShape').classList.toggle('shaped', sh.id !== 'normal');
    $('btnShape').style.visibility = this.clubIdx === PT ? 'hidden' : '';
  }

  toggleShapePicker() {
    if (this.phase !== 'aim') return;
    const el = $('shapePicker');
    if (!el.classList.contains('hidden')) return this.closeShapePicker();
    if (this.clubIdx === PT) return;
    sfx.click();
    const wedge = CLUBS[this.clubIdx].group === 'wedges';
    el.innerHTML = SHOT_SHAPES.map((sh) => {
      const ok = this.shapeAllowed(this.clubIdx, sh.id);
      const carry = Math.round(this.maxCarry(this.clubIdx, true) * (sh.id === 'normal' ? 1 : this.shapeInfo(this.clubIdx, sh.id).ratio));
      return `<button class="shape-opt ${sh.id === this.shape ? 'on' : ''}" data-shape="${sh.id}" ${ok ? '' : 'disabled'}>
        <svg viewBox="0 0 24 24">${SHAPE_ICONS[sh.id]}</svg><b>${sh.id === 'high' && wedge ? sh.flop : sh.name}</b><small>${ok ? `${carry}y` : 'Woods/irons'}</small></button>`;
    }).join('');
    el.classList.remove('hidden');
    el.querySelectorAll('[data-shape]').forEach((b) => b.addEventListener('click', () => {
      this.setShape(b.dataset.shape);
      this.closeShapePicker();
      const sh = SHOT_SHAPES.find((x) => x.id === b.dataset.shape);
      if (sh.id !== 'normal') this.toast(sh.id === 'high' && wedge ? sh.flop : sh.name, 1.1, sh.hint);
    }));
  }

  closeShapePicker() { $('shapePicker')?.classList.add('hidden'); }

  // ---------------------------------------------------------------- bag
  /** Carry and typical total for every club, for the bag screen. */
  bagRows() {
    return CLUBS.map((c, i) => {
      const lvl = this.isMain() ? this.clubLevel(i) : 0;
      if (i === PT) return { idx: i, id: c.id, name: c.name, brand: CLUB_BRANDS[lvl], level: lvl, carry: 0, total: 0, putt: true, selected: i === this.clubIdx };
      const carry = this.maxCarry(i, true);
      const key = `roll:${i}`;
      let roll = this.shapeCache.get(key);
      if (roll == null) {
        const r = simulateFlat({ yaw: 0, launchDeg: c.launch, speed: this.speedFor(c, c.carry), lift: c.lift, check: c.check });
        roll = r.total - r.carry;
        this.shapeCache.set(key, roll);
      }
      return { idx: i, id: c.id, name: c.name, brand: CLUB_BRANDS[lvl], level: lvl, carry, total: carry + roll * (carry / c.carry), selected: i === this.clubIdx };
    });
  }

  openBag() {
    if (this.phase !== 'aim') return;
    this.closeShapePicker();
    sfx.click();
    const lieMul = SURFACES[this.lie]?.dist ?? 1;
    this.ctx.events.openBag?.({
      rows: this.bagRows(), lie: SURFACES[this.lie]?.name || '', lieMul,
      toPin: Math.round(this.distToPin(this.cur.pos)), puttMax: Math.round(this.puttMax() * 3),
      toPinLabel: this.lie === S.GREEN || this.distToPin(this.cur.pos) < 20 ? ft(this.distToPin(this.cur.pos)) : null,
      rec: this.pickClub(),   // the club the caddie would hand you for this distance and lie
      pick: (i) => { this.clubIdx = i; if (!this.shapeAllowed(i, this.shape)) this.shape = 'normal'; this.updateShapeButton(); this.refreshAim(); },
    });
  }

  speedFor(club, carry) {
    const key = `${club.id}:${Math.round(carry * 4)}`;
    let v = this.speedCache.get(key);
    if (v === undefined) { v = speedForCarry(club, carry); this.speedCache.set(key, v); }
    return v;
  }

  puttMax() {
    const d = this.distToPin(this.cur.pos);
    return d < 3 ? 5 : d < 7 ? 10 : d < 13 ? 18 : d < 22 ? 30 : 45;
  }

  sweetSpot() {
    const lvl = this.isMain() ? this.clubLevel(this.clubIdx) : 0;
    const acc = this.ballPerk().acc || 1;
    return 0.05 * (1 + lvl * 0.12) * acc / Math.sqrt(SURFACES[this.lie]?.err || 1);
  }

  /** Simulate a shot ahead of time and record every frame for playback. */
  simulate(start, setup, windMul = 1, envOverride = null) {
    const env = envOverride || (windMul === 1 ? this.env : { ...this.env, wind: { x: this.wind.x * windMul, z: this.wind.z * windMul } });
    const b = newBall(start.x, start.y, start.z);
    setup(b);
    const frames = [];
    const events = [];
    const dt = 1 / SIM_HZ;
    const pin = this.hole.pin;
    let result = 'rest', landIdx = -1, lipped = false, cupPass = false, apexIdx = 0, apexY = -Infinity, pinHit = false;
    const PIN_HIT_R = 0.042, PIN_H = 2.45;   // flagstick + ball radius; stick height above the green
    let px = b.p.x, py = b.p.y, pz = b.p.z;
    b.lastTree = null;
    for (let i = 0; i < SIM_HZ * 45; i++) {
      const ev = stepBall(b, dt, env);
      frames.push(b.p.x, b.p.y, b.p.z, b.mode === 'air' ? 1 : 0);
      if (b.p.y > apexY && b.mode === 'air') { apexY = b.p.y; apexIdx = i; }
      if (ev) {
        if (ev === 'land' || ev === 'bounce' || ev === 'tree') {
          events.push({ i, type: ev, surf: this.hole.surface(b.p.x, b.p.z) });
          if (ev === 'land' && landIdx < 0) landIdx = i;
        }
        if (ev === 'water' || ev === 'ob') { result = ev; events.push({ i, type: ev }); if (landIdx < 0) landIdx = i; break; }
        if (ev === 'rest') { result = 'rest'; break; }
      }
      // A ball in the air can clip the flagstick: test the whole step, since it moves far per frame.
      if (!pinHit && b.mode === 'air') {
        const sx = b.p.x - px, sz = b.p.z - pz, L2 = sx * sx + sz * sz;
        const t = L2 > 0 ? Math.max(0, Math.min(1, ((pin.x - px) * sx + (pin.z - pz) * sz) / L2)) : 0;
        const cx = px + sx * t, cz = pz + sz * t, cy = py + (b.p.y - py) * t;
        const g0 = this.hole.height(pin.x, pin.z);
        if (Math.hypot(cx - pin.x, cz - pin.z) < PIN_HIT_R && cy > g0 - 0.02 && cy < g0 + PIN_H) {
          pinHit = true;
          b.p.x = cx; b.p.y = cy; b.p.z = cz;
          this.pinBounce(b, pin, 0.25);
          b.v.y = Math.min(b.v.y, 0) * 0.5;
          events.push({ i, type: 'pin', hard: Math.min(1, Math.hypot(sx, sz) * SIM_HZ / 25) });
        }
      }
      px = b.p.x; py = b.p.y; pz = b.p.z;
      const dPin = Math.hypot(b.p.x - pin.x, b.p.z - pin.z);
      if (dPin > CUP_R + 0.03) cupPass = false;
      else if (!cupPass && b.mode !== 'air' || ev === 'land' && dPin < CUP_R) {
        cupPass = true;
        // How far the ball's line passes from the centre of the cup decides how fast it can be
        // going and still drop: dead centre takes a firm putt, the edge only a dying one.
        const sp = Math.hypot(b.v.x, b.v.z);
        const ux = b.v.x / (sp || 1), uz = b.v.z / (sp || 1);
        const off = Math.abs((pin.x - b.p.x) * uz - (pin.z - b.p.z) * ux) / CUP_R;   // 0 centre .. 1 edge
        const vmax = 0.3 + 1.35 * Math.sqrt(Math.max(0, 1 - off * off));
        if (ev === 'land' && dPin < CUP_R * 0.9 && b.v.y > -9) {
          result = 'holed'; this.dropInCup(frames, events, i, b, pin, true); break;
        }
        if (b.mode === 'roll' && sp < vmax) {
          result = 'holed'; this.dropInCup(frames, events, i, b, pin, false); break;
        }
        if (b.mode === 'roll' && !pinHit && off < PIN_HIT_R / CUP_R + 0.05) {
          // Too firm but right at the middle: it smacks the flagstick. Most of those die and drop;
          // a real rocket bounces back off it.
          pinHit = true;
          events.push({ i, type: 'pin', hard: Math.min(1, sp / 5) });
          if (sp < vmax * 2.8) { result = 'holed'; this.dropInCup(frames, events, i, b, pin, false); break; }
          this.pinBounce(b, pin, 0.22);
          continue;
        }
        if (b.mode === 'roll' && off > 0.35 && sp < vmax * 2.1 && !lipped) {
          // Catches the edge and spins round the rim: a lip-out.
          lipped = true;
          const side = Math.sign((pin.x - b.p.x) * uz - (pin.z - b.p.z) * ux) || 1;
          const a = -side * (0.6 + (1 - off) * 1.6) * (0.8 + Math.random() * 0.4);
          const c = Math.cos(a), sn = Math.sin(a);
          const vx = b.v.x * c - b.v.z * sn, vz = b.v.x * sn + b.v.z * c;
          b.v.x = vx * 0.6; b.v.z = vz * 0.6;
          events.push({ i, type: 'lip' });
        } else if (b.mode === 'roll') {
          // Too firm: it hops the hole and loses a little pace.
          b.v.x *= 0.82; b.v.z *= 0.82;
          events.push({ i, type: 'lip', hop: true });
        }
      }
    }
    const n = frames.length / 4;
    return { pinHit, frames, events, result, landIdx, apexIdx, end: { x: frames[(n - 1) * 4], y: frames[(n - 1) * 4 + 1], z: frames[(n - 1) * 4 + 2] }, n };
  }

  /** Bounce the ball off the flagstick: reverse the part of its pace aimed at the stick. */
  pinBounce(b, pin, e) {
    let nx = b.p.x - pin.x, nz = b.p.z - pin.z, d = Math.hypot(nx, nz);
    const sp = Math.hypot(b.v.x, b.v.z) || 1;
    if (d < 1e-4) { nx = -b.v.x / sp; nz = -b.v.z / sp; } else { nx /= d; nz /= d; }
    const vn = b.v.x * nx + b.v.z * nz;
    if (vn < 0) {
      b.v.x -= (1 + e) * vn * nx; b.v.z -= (1 + e) * vn * nz;
      b.v.x *= 0.75; b.v.z *= 0.75;
    }
  }

  /** Frames for the ball falling into the cup: it slides to the side wall, drops and settles. */
  dropInCup(frames, events, i, b, pin, direct) {
    events.push({ i, type: 'cup' });
    const g = this.hole.height(pin.x, pin.z);
    const sx = b.p.x, sz = b.p.z, sy = b.p.y;
    const vx = b.v.x, vz = b.v.z, sp = Math.hypot(vx, vz) || 1;
    // Rest against the far wall of the cup, in the direction it was travelling.
    const wall = CUP_R * 0.55;
    const ex = pin.x + (vx / sp) * wall, ez = pin.z + (vz / sp) * wall;
    const depth = 0.105, dt = 1 / SIM_HZ;
    let y = sy, vy = direct ? b.v.y : 0, t = 0, bounced = false;
    for (let k = 1; k <= SIM_HZ * 0.9; k++) {
      t = k * dt;
      vy -= 10.73 * dt; y += vy * dt;
      if (y < g - depth) {
        y = g - depth;
        if (!bounced && vy < -0.6) { vy = -vy * 0.25; bounced = true; events.push({ i: i + k, type: 'drop' }); }
        else vy = 0;
      }
      const f = Math.min(1, t / 0.16);
      const e = f * (2 - f);
      frames.push(sx + (ex - sx) * e, y, sz + (ez - sz) * e, 0);
    }
    if (!bounced) events.push({ i: i + 20, type: 'drop' });
  }

  treeHit(b) {
    for (const t of this.hole.treesNear(b.p.x, b.p.z)) {
      if (b.lastTree === t) continue;
      const dx = b.p.x - t.x, dz = b.p.z - t.z;
      const hd = Math.hypot(dx, dz);
      const y = b.p.y - t.y;
      const solid = t.kind === 'cactus' || t.kind === 'rock' || t.kind === 'bush';
      if (solid) {
        if (hd < t.r && y < t.top) {
          b.lastTree = t;
          const nx = dx / (hd || 1), nz = dz / (hd || 1);
          const vn = b.v.x * nx + b.v.z * nz;
          if (vn < 0) { b.v.x -= 1.6 * vn * nx; b.v.z -= 1.6 * vn * nz; }
          b.v.x *= 0.45; b.v.z *= 0.45; b.v.y *= 0.5;
          b.p.x = t.x + nx * (t.r + 0.02); b.p.z = t.z + nz * (t.r + 0.02);
          return true;
        }
        continue;
      }
      // Foliage shape: pines are cones, palms a flat crown, oaks a round crown.
      const span = t.top - t.trunk;
      const k = (y - t.trunk) / span;
      let rr = 0;
      if (k > 0 && k < 1) {
        rr = t.kind === 'pine' ? t.r * (1 - k) + 0.3
          : t.r * Math.sqrt(Math.max(0, 1 - (2 * k - 1) ** 2)) * (t.kind === 'palm' ? 1 : 1.05);
      }
      if (hd < rr) {
        b.lastTree = t;
        if (Math.random() < 0.3) {
          // Clipped the leaves: keeps going, a little slower and knocked off line.
          const kick = (Math.random() - 0.5) * 0.5, c = Math.cos(kick), sn = Math.sin(kick);
          const vx = b.v.x, vz = b.v.z;
          b.v.x = (vx * c - vz * sn) * 0.7; b.v.z = (vx * sn + vz * c) * 0.7; b.v.y *= 0.7;
        } else {
          // Into the branches: drops out of the tree, scattered a little.
          b.v.x = b.v.x * 0.18 + (Math.random() - 0.5) * 2; b.v.z = b.v.z * 0.18 + (Math.random() - 0.5) * 2;
          b.v.y = Math.min(b.v.y, 0) * 0.3;
        }
        b.lift = 0; b.side = 0;
        return true;
      }
      // Trunk: a solid post below the foliage; the ball bounces off it.
      const trunkR = (t.kind === 'palm' ? 0.28 : t.kind === 'pine' ? 0.3 : 0.45) * t.scale + 0.05;
      if (hd < trunkR && y < Math.max(t.trunk, 1.5 * t.scale)) {
        b.lastTree = t;
        const nx = dx / (hd || 1), nz = dz / (hd || 1);
        const vn = b.v.x * nx + b.v.z * nz;
        if (vn < 0) { b.v.x -= 1.5 * vn * nx; b.v.z -= 1.5 * vn * nz; }
        b.v.x *= 0.5; b.v.z *= 0.5;
        // Never leave the ball inside the trunk.
        b.p.x = t.x + nx * (trunkR + 0.02); b.p.z = t.z + nz * (trunkR + 0.02);
        return true;
      }
    }
    return false;
  }

  // ---------------------------------------------------------------- swing meter
  onSwingPress() {
    if (this.phase !== 'aim' && this.phase !== 'swing') return;
    if (this.lowView) return;
    const m = this.meter;
    const putt = this.clubIdx === PT;
    if (m.phase === 'idle') {
      this.phase = 'swing';
      this.aerial = false;
      m.phase = 'up'; m.v = 0; m.putt = putt;
      m.speed = (putt ? 0.75 : 0.95) * CLUBS[this.clubIdx].tempo;
      $('swingHint').textContent = putt ? 'Tap to set power' : 'Tap to set power';
      sfx.tick();
    } else if (m.phase === 'up') {
      m.power = Math.max(0.02, m.v);
      sfx.tick();
      if (putt) return this.executeShot(m.power, 0);
      m.phase = 'down';
      $('swingHint').textContent = 'Tap on the line!';
    } else if (m.phase === 'down') {
      m.acc = m.v;
      this.executeShot(m.power, m.acc);
    }
    this.updateMeterUI();
  }

  updateMeter(dt) {
    const m = this.meter;
    if (m.phase === 'up') {
      m.v += dt * m.speed;
      const max = m.putt ? 1 : METER_MAX;
      if (m.v >= max) {
        m.v = max; m.power = max;
        if (m.putt) return this.executeShot(max, 0);
        m.phase = 'down';
        $('swingHint').textContent = 'Tap on the line!';
      }
      this.golfer.setSwing(-(m.putt ? 0.55 : 2.6) * Math.min(m.v, 1.05));
    } else if (m.phase === 'down') {
      m.v -= dt * m.speed * 1.35;
      if (m.v <= METER_MIN) { m.v = METER_MIN; m.acc = METER_MIN; this.executeShot(m.power, m.acc); }
    }
    this.updateMeterUI();
  }

  updateMeterUI() {
    const m = this.meter || { phase: 'idle', v: 0 };
    const toPct = (v) => ((v - METER_MIN) / (METER_MAX - METER_MIN)) * 100;
    const putt = this.clubIdx === PT;
    $('meterCursor').style.left = `${toPct(m.phase === 'idle' ? 0 : m.v)}%`;
    const pw = m.phase === 'down' || m.phase === 'done' ? m.power : m.phase === 'up' ? m.v : 0;
    $('meterFill').style.left = `${toPct(0)}%`;
    $('meterFill').style.width = `${toPct(pw) - toPct(0)}%`;
    $('meterPower').style.display = m.phase === 'down' || m.phase === 'done' ? 'block' : 'none';
    $('meterPower').style.left = `${toPct(m.power || 0)}%`;
    const w = putt ? 0 : this.sweetSpot();
    $('meterSweet').style.left = `${toPct(-w)}%`;
    $('meterSweet').style.width = `${toPct(w) - toPct(-w)}%`;
    $('meterSweet').style.display = putt ? 'none' : 'block';
    $('meterOver').style.display = putt ? 'none' : 'block';
    $('meterOver').style.left = `${toPct(1)}%`;
    $('meterOver').style.width = `${toPct(METER_MAX) - toPct(1)}%`;
    // Target marker: where the pin is in power terms.
    const d = this.cur ? this.distToPin(this.cur.pos) : 0;
    const full = putt ? this.puttMax() : this.maxCarry(this.clubIdx);
    const cal = m.phase === 'idle' ? this.calibratedPower() : this._calPower;
    const frac = cal ?? (full > 0 ? d / full : 2);
    const tgt = $('meterTarget');
    tgt.style.display = frac <= 1 ? 'block' : 'none';
    tgt.style.left = `${toPct(frac)}%`;
    if (m.phase === 'idle') $('swingHint').textContent = putt ? 'Tap to putt' : 'Tap to swing';
  }

  executeShot(power, acc) {
    const m = this.meter;
    m.phase = 'done';
    this.updateMeterUI();
    this.phase = 'swinging';
    const club = CLUBS[this.clubIdx];
    const p = this.cur;
    const start = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
    p.prev = { ...start };
    let sim;
    if (club.id === 'PT') {
      const D = power * this.puttMax();
      const yaw = this.aimYaw - clamp(acc, -0.4, 0.4) * 2.4 * DEG;
      sim = this.simulate(start, (b) => roll(b, yaw, puttSpeed(D, SURFACES[S.GREEN].roll * this.rollMul)));
      this.lastShot = { putt: true, power, speed: puttSpeed(D, SURFACES[S.GREEN].roll * this.rollMul), perfect: Math.abs(acc) <= this.sweetSpot() };
    } else {
      const lieErr = SURFACES[this.lie]?.err || 1;
      const w = this.sweetSpot();
      const a = acc;
      let e;
      if (Math.abs(a) <= w) e = (a / w) * 0.05;
      else e = Math.sign(a) * Math.min(1.2, 0.05 + ((Math.abs(a) - w) / 0.14) * 0.95);
      e *= lieErr;
      if (power > 1) e *= 1 + (power - 1) * 6;
      e += (Math.random() - 0.5) * 0.06 * (lieErr - 1);
      const over = power > 1 ? 1 + (power - 1) * 0.6 : power;
      const carry = this.maxCarry(this.clubIdx, true) * Math.max(0.05, over);
      const speed = this.speedFor(club, carry);
      const sp = this.shapeParams(this.clubIdx);
      const info = this.shape === 'normal' ? { yawOff: 0 } : this.shapeInfo(this.clubIdx);
      const yaw = this.aimYaw + info.yawOff - e * 2.5 * DEG; // e > 0 pushes right
      let check = sp.check;
      if (this.isMain() && club.group === 'wedges') check *= 1 - this.clubLevel(this.clubIdx) * 0.04;
      if (this.ballPerk().bite) check *= this.ballPerk().bite;
      if (this.lie === S.ROUGH || this.lie === S.DEEP) check = Math.min(1, check * 1.6); // flyers from the rough
      sim = this.simulate(start, (b) => launch(b, {
        yaw, launchDeg: sp.launchDeg, speed, lift: sp.lift, side: sp.side + e * 0.0011 * club.curve, check,
      }), sp.wind);
      this.lastShot = { putt: false, power, e, speed, shape: this.shape, perfect: Math.abs(acc) <= w, near: Math.abs(acc) <= w * 1.8 };
    }
    this.pending = sim;
    this.showStrike(club, acc, power);
    // Swing timing: the clubhead arrives a bit slower than the ball leaves (smash factor),
    // so the follow-through never catches the ball.
    const putt = club.id === 'PT';
    const from = this.golfer.angle;
    const R = this.golfer.swingRadius;
    const omega = Math.max(0.3, this.lastShot.speed / (putt ? 1.25 : 1.3) / R);
    // Full swings keep a tour tempo: the downswing takes about a third of a smooth backswing
    // (~0.28 s for a full one), never quicker than the ball speed allows; the follow-through
    // leaves impact at the same speed the downswing arrived with.
    const tempo = putt ? 0 : lerp(0.16, 0.28, clamp(Math.abs(from) / 2.6, 0, 1));
    const down = clamp(Math.max((2 * Math.abs(from)) / omega, tempo), putt ? 0.16 : 0.12, putt ? 0.7 : 0.42);
    const fin = putt ? Math.max(0.06, Math.abs(from) * 1.05) : this.shape === 'stinger' ? 1.45 : lerp(1.25, 2.75, clamp(power, 0, 1));
    const twirl = !putt && this.lastShot.near && power > 0.45 ? { start: 0.65, dur: 0.95 } : null;
    const k = putt ? omega / fin : Math.max(0.3, (2 * Math.abs(from)) / down) / fin;
    this.swingAnim = { t: 0, from, down, fin, k, putt, launched: false, prevA: from, twirl };
    sfx.swing(club.id === 'PT' ? 0.3 : power);
    this.showSwingUI(false, true);
  }

  updateSwingAnim(dt) {
    const s = this.swingAnim;
    if (!s) return;
    s.t += dt;
    let a;
    const ph = s.t < s.down ? 'down' : 'follow';
    if (s.t < s.down) a = s.from * (1 - (s.t / s.down) ** 2);
    else a = s.fin * (1 - Math.exp(-(s.t - s.down) * s.k));
    // Club twirl after a pure strike: hold the full finish (like the menu's practice swing)
    // and spin the club twice in the hands.
    if (s.twirl && s.t > s.down + s.twirl.start) {
      const u = clamp((s.t - s.down - s.twirl.start) / s.twirl.dur, 0, 1);
      const ease = u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2;
      this.golfer.setTwirl(ease * Math.PI * 4);
    }
    // Contact guard: after impact the clubface may never pass through the ball.
    if (s.launched && this.faceInBall(a, ph)) {
      let lo = s.prevA, hi = a;
      for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; if (this.faceInBall(mid, ph)) hi = mid; else lo = mid; }
      a = lo;
    }
    this.golfer.setSwing(a, ph);
    s.prevA = a;
    if (!s.launched && s.t >= s.down) {
      s.launched = true;
      const club = CLUBS[this.clubIdx];
      if (club.id === 'PT') sfx.putt(); else sfx.hit(Math.min(1, this.lastShot.power), club.id === 'DR');
      // A truly awful full swing (a big shank or snap hook) gets a raspberry and a puff.
      if (club.id !== 'PT' && Math.abs(this.lastShot.e || 0) >= 0.85 && this.lastShot.power > 0.3) {
        this.lastShot.farted = true;
        setTimeout(() => sfx.fart(), 180);
        this.toast('💨', 1.2, 'Yikes…');
      }
      if (club.id !== 'PT' && this.lastShot.perfect) this.toast('Perfect!', 0.9);
      else if (club.id !== 'PT' && this.lastShot.near) this.toast('Great strike!', 0.9);
      this.impactFx(club);
      this.cur.strokes++;
      this.updateHud();
      this.startPlayback(this.pending);
    }
  }

  /** Would the clubface overlap the ball at swing angle a? */
  faceInBall(a, ph) {
    this.golfer.setSwing(a, ph);
    const f = this.golfer.faceWorld(this._fv);
    const bp = this.ballMesh.position, r = this.ballMesh.scale.x;
    const d = this.play?.dir || { x: Math.sin(this.aimYaw), z: Math.cos(this.aimYaw) };
    const rx = f.x - bp.x, ry = f.y - bp.y, rz = f.z - bp.z;
    const along = rx * d.x + rz * d.z;
    const lat = Math.hypot(rx - along * d.x, rz - along * d.z);
    return along > -(r + 0.012) && along < r + 0.35 && lat < r + 0.07 && Math.abs(ry) < r + 0.06;
  }

  /** Turf, sand and divots at impact; a beaver tail on pure iron strikes. */
  impactFx(club) {
    if (club.id === 'PT' || !this.fx) return;
    const p = this.cur.prev || this.cur.pos;
    const pos = { x: p.x, y: this.hole.height(p.x, p.z), z: p.z };
    const dir = { x: Math.sin(this.aimYaw), z: Math.cos(this.aimYaw) };
    const lie = this.lie;
    const power = this.lastShot.power;
    const teed = lie === S.TEE && (club.group === 'driver' || club.group === 'woods');
    this.fx.impact(pos, dir, lie, power, { driver: teed, desert: this.hole.course?.theme === 'desert' });
    const turf = lie === S.FAIRWAY || lie === S.ROUGH || lie === S.TEE || lie === S.FRINGE;
    const ironish = club.group === 'irons' || club.group === 'wedges' || club.id === '4H';
    if (turf && ironish && power > 0.3) {
      this.fx.divotMark(pos, dir, 0.6 + power * 0.5);
      if (this.lastShot.near) this.fx.beaverTail(pos, dir, power);
    }
  }

  // ---------------------------------------------------------------- playback
  startPlayback(sim) {
    this.phase = 'flight';
    this.play = { sim, t: 0, ev: 0, cam: null, hero: !this.lastShot.putt && this.lastShot.near && this.lastShot.power > 0.45 ? 1.5 : 0 };
    this.ring.visible = false;
    this.marker.visible = false;
    this.aimArrow.visible = false;
    this.dots.visible = false;
    this.slope.mesh.visible = false;
    this.trail.reset();
    const aim = this.aimYaw;
    this.play.dir = { x: Math.sin(aim), z: Math.cos(aim) };
    // (The follow camera is a chase rig built on the first flight frame: see flightCamera.)
  }

  ballAt(idx) { return frameAt(this.play.sim, idx); }

  updatePlayback(dt) {
    const pl = this.play;
    const sim = pl.sim;
    // Real time throughout, sampled smoothly between simulation steps, so the ball's speed
    // only ever changes the way the physics says (no fast-forward jumps).
    pl.t += dt;
    const fi = Math.min(sim.n - 1, pl.t * SIM_HZ);
    const idx = Math.floor(fi);
    while (pl.ev < sim.events.length && sim.events[pl.ev].i <= idx) this.onPlaybackEvent(sim.events[pl.ev++]);
    const b = this.ballAt(idx);
    if (idx < sim.n - 1) {
      const n2 = this.ballAt(idx + 1), f = fi - idx;
      b.x += (n2.x - b.x) * f; b.y += (n2.y - b.y) * f; b.z += (n2.z - b.z) * f;
    }
    this.setBallVisual(b);
    if (b.air) this.trail.push(b, this.ctx.camera.position);
    // Flagstick out just before a holed ball gets there (the playback knows), back in after.
    if (sim.result === 'holed' && !sim.pinHit) {
      sim.cupI ??= sim.events.find((e) => e.type === 'cup')?.i ?? sim.n;
      const eta = (sim.cupI - fi) / SIM_HZ;
      this.holeScene.flag.setLift(eta < 0.9 && eta > -0.6 ? 1 : 0, pl.dir);
    }

    this.flightCamera(b, idx, dt);
    if (idx >= sim.n - 1) this.finishShot(sim);
  }

  onPlaybackEvent(ev) {
    if (ev.type === 'land') {
      if (ev.surf === S.SAND) {
        sfx.sand();
        // A puff of sand where it plugs in.
        const f = this.ballAt(ev.i);
        this.fx?.impact({ x: f.x, y: f.y, z: f.z }, this.play.dir, S.SAND, 0.25);
      } else sfx.land(ev.surf === S.GREEN);
    } else if (ev.type === 'bounce') {
      if (Math.random() < 0.5) sfx.land(true);
    } else if (ev.type === 'tree') sfx.tree();
    else if (ev.type === 'water') sfx.splash();
    else if (ev.type === 'drop') sfx.cup();
    else if (ev.type === 'pin') { sfx.pin(ev.hard); this.toast('Off the pin!', 1); }
    else if (ev.type === 'lip') { sfx.lip(); if (!ev.hop) this.toast('Lip out!', 1); }
  }

  setBallVisual(b) {
    const cam = this.ctx.camera.position;
    const dist = Math.hypot(cam.x - b.x, cam.y - b.y, cam.z - b.z);
    // True size up close; further away it keeps a steady ~4-5 px on screen so you can always
    // follow it rolling out, without ever looking giant next to the scenery.
    const r = clamp(Math.max(0.03, dist * 0.0026), 0.03, 0.45);
    this.ballMesh.scale.setScalar(r);
    this.ballMesh.position.set(b.x, b.y + r, b.z);
    const pin = this.hole.pin;
    const nearCup = Math.hypot(b.x - pin.x, b.z - pin.z) < CUP_R + r && b.y < this.hole.height(pin.x, pin.z) + 2 * r;
    this.cupBall.visible = nearCup && this.ballMesh.visible;
    const inHole = nearCup && b.y < this.hole.height(pin.x, pin.z) - 0.01;
    if (nearCup) { this.cupBall.position.copy(this.ballMesh.position); this.cupBall.scale.copy(this.ballMesh.scale); this.cupBall.quaternion.copy(this.ballMesh.quaternion); }
    // Roll on the ground (dimples visibly turning); backspin in the air.
    const L = this._lastB;
    if (L) {
      const dx = b.x - L.x, dz = b.z - L.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1e-5 && dist < 5) {
        this._axis.set(dz, 0, -dx).normalize();
        const ang = b.air ? -Math.min(0.45, dist / r * 0.08) : dist / r;
        this._q.setFromAxisAngle(this._axis, ang);
        this.ballMesh.quaternion.premultiply(this._q);
      }
    }
    this._lastB = { x: b.x, y: b.y, z: b.z };
    const g = this.hole.height(b.x, b.z);
    // Just above the ground and always below the ball's lowest point, so it never rings the ball.
    this.ballShadow.position.set(b.x, g + Math.min(0.012, r * 0.25), b.z);
    const hgt = b.y - g;
    this.ballShadow.scale.setScalar(r * (1.25 + hgt * 0.02));
    this.ballShadow.material.opacity = clamp(0.4 - hgt * 0.006, 0.12, 0.4);
    this.ballShadow.visible = !inHole && this.ballMesh.visible;
  }

  finishShot(sim) {
    this.phase = 'result';
    const p = this.cur;
    const h = this.hole;
    let msg = '', sub = '', wait = 1.7;
    const shotLen = Math.hypot(sim.end.x - p.prev.x, sim.end.z - p.prev.z);
    if (sim.result === 'holed') {
      p.holed = true;
      p.pos = { x: h.pin.x, y: h.height(h.pin.x, h.pin.z), z: h.pin.z };
      const name = scoreName(p.strokes, h.par);
      msg = name;
      const diff = p.strokes - h.par;
      if (p.strokes === 1 || diff <= -2) sfx.cheer(true); else if (diff <= 0) sfx.cheer(false);
      wait = 2.3;
      this.ballShadow.visible = false;   // the ball stays visible, sitting in the bottom of the cup
    } else if (sim.result === 'water') {
      p.strokes++;
      p.pos = this.dropFrom(sim.end, p.prev);
      msg = 'Splash!'; sub = 'In the water · 1 stroke penalty';
      if (this.lastShot.farted) sfx.groan(); else sfx.fart();
    } else if (sim.result === 'ob') {
      p.strokes++;
      p.pos = { ...p.prev };
      msg = 'Out of bounds'; sub = 'Stroke and distance · replay';
      if (this.lastShot.farted) sfx.groan(); else sfx.fart();
    } else {
      p.pos = { ...sim.end };
      const lie = h.surface(p.pos.x, p.pos.z);
      const dPin = this.distToPin(p.pos);
      if (this.lastShot.putt) {
        msg = dPin < 1 ? `${ft(dPin)} left` : `${ft(dPin)} to go`;
      } else {
        msg = `${Math.round(shotLen)} yards`;
        sub = `${SURFACES[lie].name} · ${lie === S.GREEN || dPin < 30 ? ft(dPin) : Math.round(dPin) + 'y'} to pin`;
      }
      wait = this.lastShot.putt ? 1.1 : 1.7;
      // Tap-in: anything inside 7 inches is holed automatically for one stroke.
      if (dPin < 0.2 && p.strokes < h.par + 5) {
        p.strokes++;
        p.holed = true;
        p.pos = { x: h.pin.x, y: h.height(h.pin.x, h.pin.z), z: h.pin.z };
        msg = scoreName(p.strokes, h.par); sub = 'Tap-in';
        this.ballMesh.visible = false; this.ballShadow.visible = false;
        sfx.cup();
        wait = 1.8;
      }
    }
    // Pick up after par + 5 to keep the game moving.
    if (!p.holed && p.strokes >= h.par + 5) {
      p.holed = true; p.pickedUp = true; p.strokes = h.par + 5;
      msg = 'Picked up'; sub = `Max score for this hole: ${p.strokes}`;
    }
    this.toast(msg, wait, sub);
    this.updateHud();
    this.resultTimer = wait;
  }

  /** Lateral-style drop: back along the line of flight to dry land. */
  dropFrom(end, prev) {
    const h = this.hole;
    let x = end.x, z = end.z;
    const dx = prev.x - end.x, dz = prev.z - end.z;
    const L = Math.hypot(dx, dz) || 1;
    for (let s = 0; s <= L; s += 1) {
      const px = end.x + dx / L * s, pz = end.z + dz / L * s;
      const sf = h.surface(px, pz);
      if (sf !== S.WATER && sf !== S.OB) { x = end.x + dx / L * Math.min(L, s + 2); z = end.z + dz / L * Math.min(L, s + 2); break; }
    }
    return { x, y: h.height(x, z), z };
  }

  // ---------------------------------------------------------------- hole end
  endHole() {
    this.phase = 'holeEnd';
    this.showSwingUI(false);
    const i = this.holeIdx;
    const par = this.hole.par;
    for (const p of this.players) p.scores[i] = p.strokes;
    if (this.field) for (const c of this.field) c.scores[i] = cpuHoleScore(c.rand, c.skill, par, c.form);
    let matchHole = null;
    if (this.rival) {
      const r = this.rival;
      const rs = cpuHoleScore(r.rand, r.skill, par, r.form || 0);
      r.scores[i] = rs;
      const me = this.players[0].strokes;
      matchHole = me < rs ? 1 : me > rs ? -1 : 0;
      r.status = (r.status || 0) + matchHole;
    }
    this.ctx.events.holeComplete({
      round: this, holeIdx: i, par, players: this.players, field: this.field, rival: this.rival, matchHole,
      last: i === this.course.holes.length - 1 || this.matchDecided(),
    });
  }

  matchDecided() {
    if (!this.rival) return false;
    const remaining = this.course.holes.length - 1 - this.holeIdx;
    return Math.abs(this.rival.status) > remaining;
  }

  nextHole() {
    if (this.holeIdx + 1 >= this.course.holes.length || this.matchDecided()) return this.endRound();
    this.loadHole(this.holeIdx + 1);
  }

  endRound() {
    this.phase = 'done';
    this.ctx.events.roundComplete({ round: this, players: this.players, field: this.field, rival: this.rival, pars: this.pars });
  }

  // ---------------------------------------------------------------- aiming
  refreshAim() {
    this.updateViewButtons();
    const p = this.cur;
    if (!p) return;
    const putt = this.clubIdx === PT;
    const h = this.hole;
    this.golfer.setClub(CLUBS[this.clubIdx].id);
    this.golfer.setTwirl(0);
    this.golfer.setSwing(0);
    this.golfer.placeAt(p.pos, this.aimYaw, h.height);
    this.setBallVisual({ ...p.pos });
    const dir = { x: Math.sin(this.aimYaw), z: Math.cos(this.aimYaw) };
    if (putt) {
      this.slope.mesh.visible = this.slopeOn && (h.surface(p.pos.x, p.pos.z) === S.GREEN || this.distToPin(p.pos) < 25 || this.greenView);
      this.updatePuttPreview(dir);
    } else {
      this.slope.mesh.visible = this.slopeOn && this.greenView;
      this.dots.visible = false;
      this.ring.visible = false;
      this.marker.visible = false;
    }
    // Direction arrow just in front of the ball (shown for every stroke).
    this.aimArrow.visible = true;
    this.aimArrow.scale.setScalar(putt ? 0.45 : 1);
    this.aimArrow.position.set(p.pos.x, h.height(p.pos.x, p.pos.z) + 0.04, p.pos.z);
    this.aimArrow.rotation.y = this.aimYaw;
    this.aimArrow.userData.place?.(h);
    const c = CLUBS[this.clubIdx];
    $('clubName').textContent = c.name;
    $('clubDist').textContent = putt ? `max ${Math.round(this.puttMax() * 3)} ft` : `${Math.round(this.maxCarry(this.clubIdx))}y`;
    this.updateShapeButton();
    this.updateMeterUI();
    if (!this.pull) this.updateGauge();
    if (this.phase === 'aim') this.addressCamera();
  }

  /** Putt preview: simulate the putt that would reach the hole on flat ground and show part of it. */
  updatePuttPreview(dir) {
    const p = this.cur;
    const lvl = this.isMain() ? this.clubLevel(PT) : 0;
    const share = 0.3 + lvl * 0.12;
    const D = Math.min(this.distToPin(p.pos), this.puttMax());
    const sim = this.simulate({ ...p.pos }, (b) => roll(b, this.aimYaw, puttSpeed(D, SURFACES[S.GREEN].roll * this.rollMul)));
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const one = new THREE.Vector3(1, 1, 1);
    let count = 0, acc = 0;
    let last = frameAt(sim, 0);
    const n = Math.floor(sim.n * share);
    for (let i = 1; i < n && count < this.dots.count; i++) {
      const b = frameAt(sim, i);
      acc += Math.hypot(b.x - last.x, b.z - last.z);
      last = b;
      if (acc >= 0.3) {
        acc = 0;
        m4.compose(new THREE.Vector3(b.x, b.y + 0.04, b.z), q, one);
        this.dots.setMatrixAt(count++, m4);
      }
    }
    this.dots.count = count;
    this.dots.instanceMatrix.needsUpdate = true;
    this.dots.visible = count > 0;
  }

  /** Dotted ground track of a shaped shot (calm air, full power) so you can see the curve. */
  updateShapePreview() {
    const p = this.cur.pos, i = this.clubIdx;
    const c = CLUBS[i];
    const sp = this.shapeParams(i), info = this.shapeInfo(i);
    const speed = this.speedFor(c, this.maxCarry(i, true));
    const sim = this.simulate({ ...p }, (b) => launch(b, { yaw: this.aimYaw + info.yawOff, launchDeg: sp.launchDeg, speed, lift: sp.lift, side: sp.side, check: sp.check }), 0);
    const end = sim.landIdx > 0 ? sim.landIdx : sim.n - 1;
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const sc = new THREE.Vector3();
    let count = 0, acc = 0, last = frameAt(sim, 0);
    for (let k = 1; k <= end && count < this.dots.count; k++) {
      const b = frameAt(sim, k);
      acc += Math.hypot(b.x - last.x, b.z - last.z);
      last = b;
      if (acc >= 7) {
        acc = 0;
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        sc.setScalar(clamp(d / 9, 1, 16));
        m4.compose(new THREE.Vector3(b.x, this.hole.height(b.x, b.z) + 0.06, b.z), q, sc);
        this.dots.setMatrixAt(count++, m4);
      }
    }
    this.dots.count = count;
    this.dots.instanceMatrix.needsUpdate = true;
    this.dots.visible = count > 0;
  }

  /** Putting only: crouch down behind the ball to read the line. You can aim, not putt, here. */
  toggleLowView() {
    if (this.phase !== 'aim' || this.clubIdx !== PT) return;
    this.lowView = !this.lowView;
    this.greenView = false; this.aerial = false;
    sfx.click();
    this.golfer.root.visible = !this.lowView;
    this.updateViewButtons();
    this.refreshAim();
    $('aimHint').textContent = this.lowView ? 'Drag to aim · tap Look to putt' : 'Drag to aim';
  }

  /** Slope button: show or hide the read on the green (remembered on this phone). */
  toggleSlope() {
    if (this.phase !== 'aim') return;
    this.slopeOn = !this.slopeOn;
    this.ctx.save.settings.slopeMap = this.slopeOn;
    writeSave(this.ctx.save);
    sfx.click();
    this.refreshAim();
    this.toast?.(this.slopeOn ? 'Slope on' : 'Slope off');
  }

  toggleGreenView() {
    if (this.phase !== 'aim') return;
    this.greenView = !this.greenView;
    this.lowView = false;
    this.aerial = false;
    this.gvPan.set(0, 0);
    sfx.click();
    this.closeShapePicker();
    this.updateViewButtons();
    this.refreshAim();
    $('aimHint').textContent = this.greenView ? 'Drag to look around the green' : 'Drag to aim';
  }

  updateViewButtons() {
    $('btnGreen')?.classList.toggle('on', !!this.greenView);
    $('btnView')?.classList.toggle('on', !!this.aerial);
    this.updateMapButton();
    const putt = this.clubIdx === PT;
    if (!putt) this.lowView = false;
    $('btnLow').style.display = putt ? '' : 'none';
    $('btnLow').classList.toggle('on', !!this.lowView);
    $('btnSlope').style.display = putt || this.greenView ? '' : 'none';
    $('btnSlope').classList.toggle('on', !!this.slopeOn);
    // Wind never touches a rolling putt, so the wind card fades out while putting.
    document.querySelector('.wind-card')?.classList.toggle('muted', putt);
    // No putting from the crouched view: the pad hides until you stand back up.
    $('swingPad').classList.toggle('hidden', !!this.lowView || this.phase !== 'aim' && this.phase !== 'swing');
  }

  changeClub(delta) {
    if (this.phase !== 'aim') return;
    this.clubIdx = (this.clubIdx + delta + CLUBS.length) % CLUBS.length;
    if (!this.shapeAllowed(this.clubIdx, this.shape)) this.shape = 'normal';
    sfx.click();
    this.refreshAim();
  }

  toggleView() {
    if (this.phase !== 'aim') return;
    this.aerial = !this.aerial;
    this.greenView = false;
    this.lowView = false;
    if (!this.aerial) this.clearMeasure();
    else this.resetMap();
    sfx.click();
    this.closeShapePicker();
    this.updateViewButtons();
    this.refreshAim();
    this.addressCamera();
    $('aimHint').textContent = this.aerial ? MAP_HINT : 'Drag to aim';
  }

  /** Map view starts over the shot you're lining up, with the aim line pointing up the screen. */
  resetMap() {
    this.mapPan.set(0, 0);
    this.mapZoom = 1;
    this.mapYaw = this.aimYaw;
    this.updateMapButton();
  }

  /** Back-to-ball button: only shows once the map has been dragged or zoomed. */
  updateMapButton() {
    const moved = this.aerial && (this.mapPan.length() > 3 || Math.abs(this.mapZoom - 1) > 0.08);
    $('btnCentre')?.classList.toggle('hidden', !moved);
  }

  /** Map view: centre and height of the overhead camera. */
  mapFrame() {
    const p = this.cur.pos, h = this.hole;
    const d = { x: Math.sin(this.mapYaw), z: Math.cos(this.mapYaw) };
    const reach = this.clubIdx === PT ? this.distToPin(p) + 4 : Math.min(this.maxCarry(this.clubIdx), this.distToPin(p) + 10);
    const mx = p.x + d.x * reach * 0.45 + this.mapPan.x, mz = p.z + d.z * reach * 0.45 + this.mapPan.y;
    const H = Math.max(12, Math.max(30, reach * 1.1) * this.mapZoom);
    const back = H * 0.32;
    const gy = h.height(mx, mz);
    return { d, mx, mz, gy, H, back };
  }

  /** Map view: the ground point under a screen position, seen from where the map camera is headed. */
  mapGround(x, y, cam, gy) {
    const el = this.ctx.renderer.domElement, r = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, cam);
    const o = this.raycaster.ray.origin, v = this.raycaster.ray.direction;
    if (v.y > -0.02) return null;
    const t = (gy - o.y) / v.y;
    return { x: o.x + v.x * t, z: o.z + v.z * t };
  }

  /** A copy of the map camera at its resting spot, so drags track the ground exactly. */
  mapCamera() {
    const f = this.mapFrame();
    const c = this.ctx.camera.clone();
    c.position.set(f.mx - f.d.x * f.back, f.gy + f.H, f.mz - f.d.z * f.back);
    c.lookAt(f.mx, f.gy, f.mz);
    c.updateMatrixWorld();
    return { cam: c, gy: f.gy };
  }

  /** Keep the map over the course: no further than a long way past the pin. */
  clampMap() {
    const p = this.cur.pos, f = this.mapFrame();
    const lim = this.distToPin(p) + 140;
    const cx = f.mx - p.x, cz = f.mz - p.z, L = Math.hypot(cx, cz);
    if (L > lim) { this.mapPan.x -= cx * (1 - lim / L); this.mapPan.y -= cz * (1 - lim / L); }
    this.mapZoom = clamp(this.mapZoom, 0.3, 1.9);
  }

  /** Map view: aim the shot at the spot you measured. */
  aimAtMeasure() {
    const m = this.measure?.pt, p = this.cur?.pos;
    if (!m || !p || this.phase !== 'aim') return;
    this.aimYaw = Math.atan2(m.x - p.x, m.z - p.z);
    sfx.click();
    this.refreshAim();
    $('aimHint').textContent = 'Aimed · pull back to swing';
  }

  bindInput() {
    const el = this.ctx.renderer.domElement;
    let down = null;
    const touches = new Map();          // pointerId -> {x, y} for every finger on the screen
    let pinch = null;
    const startPan = (e) => {
      const mc = this.aerial ? this.mapCamera() : null;
      return { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: this.aimYaw, moved: false, px: this.gvPan.x, py: this.gvPan.y,
        map: mc, w0: mc && this.mapGround(e.clientX, e.clientY, mc.cam, mc.gy), mpx: this.mapPan.x, mpy: this.mapPan.y };
    };
    this._onDown = (e) => {
      if (this.phase === 'flyover') { this.skipFlyover(); return; }
      if (this.phase === 'swing') { if (this.swingMode === 'tap') this.onSwingPress(); return; }
      this.closeShapePicker();
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2 && this.aerial && this.phase === 'aim') {
        // Two fingers on the map: pinch to zoom in and out.
        const [a, b] = [...touches.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: this.mapZoom };
        down = null;
        return;
      }
      if (touches.size > 1) return;
      down = startPan(e);
    };
    this._onMove = (e) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && touches.size >= 2) {
        if (!this.aerial || this.phase !== 'aim') { pinch = null; return; }
        const [a, b] = [...touches.values()];
        this.mapZoom = pinch.zoom * pinch.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y));
        this.clampMap();
        this._mapDrag = true;
        this.addressCamera();
        this.updateMapButton();
        return;
      }
      if (!down || e.pointerId !== down.id || this.phase !== 'aim') return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) down.moved = true;
      if (!down.moved) return;
      if (this.aerial) {
        // Drag the map: the ground under your finger stays under your finger.
        if (!down.w0) return;
        const w = this.mapGround(e.clientX, e.clientY, down.map.cam, down.map.gy);
        if (!w) return;
        this.mapPan.set(down.mpx - (w.x - down.w0.x), down.mpy - (w.z - down.w0.z));
        this.clampMap();
        this._mapDrag = true;
        this.addressCamera();
        this.updateMapButton();
        return;
      }
      if (this.greenView) {
        // Pan the green view: drag the ground under your finger.
        const g = this.hole.green, size = Math.max(g.a, g.b);
        const k = (size * 2.4 + 20) / el.clientHeight;
        this.gvPan.set(clamp(down.px - dx * k, -70, 70), clamp(down.py + dy * k, -70, 70));
        this.addressCamera();
        return;
      }
      const sens = this.clubIdx === PT ? 0.0016 : 0.0035;
      this.aimYaw = down.yaw - dx * sens;
      this.refreshAim();
    };
    this._onUp = (e) => {
      touches.delete(e.pointerId);
      if (pinch) {
        if (touches.size < 2) pinch = null;
        // One finger left after a pinch: carry on dragging with it.
        if (touches.size === 1 && this.aerial) {
          const [id, t] = [...touches.entries()][0];
          down = startPan({ pointerId: id, clientX: t.x, clientY: t.y });
          down.moved = true;
        }
        this._mapDrag = false;
        return;
      }
      if (!down || e.pointerId !== down.id) return;
      // On the map, a tap (not a drag) measures the distance to that spot.
      if (!down.moved && this.aerial && this.phase === 'aim' && e.type === 'pointerup') this.measureAt(e.clientX, e.clientY);
      down = null;
      this._mapDrag = false;
    };
    this._onWheel = (e) => {
      if (!this.aerial || this.phase !== 'aim') return;
      e.preventDefault();
      this.mapZoom *= Math.exp(e.deltaY * 0.0015);
      this.clampMap();
      this.addressCamera();
      this.updateMapButton();
    };
    el.addEventListener('wheel', this._onWheel, { passive: false });
    window.addEventListener('pointercancel', this._onUp);
    $('measureTag').onclick = (e) => { if (e.target.closest('.aim-here')) this.aimAtMeasure(); };
    const ctr = $('btnCentre');
    if (ctr) ctr.onclick = () => { if (!this.aerial) return; sfx.click(); this.mapPan.set(0, 0); this.mapZoom = 1; this.mapYaw = this.aimYaw; this.updateMapButton(); this.addressCamera(); };
    el.addEventListener('pointerdown', this._onDown);
    window.addEventListener('pointermove', this._onMove);
    window.addEventListener('pointerup', this._onUp);
    // Swing pad (pull back, swipe up).
    const pad = $('swingPad');
    this._padDown = (e) => { e.preventDefault(); this.padDown(e); };
    this._padMove = (e) => this.padMove(e);
    this._padUp = (e) => this.padUp(e);
    pad.addEventListener('pointerdown', this._padDown);
    window.addEventListener('pointermove', this._padMove);
    window.addEventListener('pointerup', this._padUp);
    window.addEventListener('pointercancel', this._padUp);
  }

  // ---------------------------------------------------------------- pull-back swing
  padDown(e) {
    if (this.phase === 'flyover') return this.skipFlyover();
    if (this.swingMode === 'tap') return this.onSwingPress();
    if (this.phase !== 'aim' || this.pull || this.lowView) return;
    this.closeShapePicker();
    if (this.greenView || this.aerial) { this.greenView = false; this.aerial = false; this.updateViewButtons(); this.refreshAim(); }
    const putt = this.clubIdx === PT;
    // 100% power = pulling to the bottom of the swing pad, wherever you started; pulling past
    // the pad (up to 112%) over-swings.
    const pad = $('swingPad').getBoundingClientRect();
    const range = clamp(pad.bottom - 4 - e.clientY, 70, 320);
    this.pull = { id: e.pointerId, x0: e.clientX, y0: e.clientY, xb: e.clientX, yb: e.clientY, v: 0, max: 0, stage: 'pull', putt, range, pts: [[e.clientX, e.clientY]], tick: 0 };
    this.phase = 'swing';
    this.meter = { phase: 'pull', v: 0 };
    $('swingPad').classList.add('active');
    $('padPath').setAttribute('class', 'pad-path');
    $('aimHint').textContent = 'Pull back…';
    sfx.tick();
    this.setPadPath();
    this.updateGauge();
  }

  padMove(e) {
    const P = this.pull;
    if (!P || e.pointerId !== P.id) return;
    P.pts.push([e.clientX, e.clientY]);
    if (P.pts.length > 300) P.pts.splice(1, 1);
    if (P.stage === 'pull') {
      if (e.clientY > P.yb) { P.yb = e.clientY; P.xb = e.clientX; }
      P.v = clamp((P.yb - P.y0) / P.range, 0, P.putt ? 1 : 1.12);
      P.max = P.v;
      const tick = Math.floor(P.v * 10);
      if (tick > P.tick) { P.tick = tick; sfx.tick(); }
      P.goal = -(P.putt ? 0.55 : 2.6) * Math.min(P.v, 1.06);   // the golfer eases toward it in update()
      // Only a deliberate move back up starts the swing, so a thumb wobble at the bottom
      // of a long pull doesn't lock in less power than you pulled.
      if (P.yb - e.clientY > Math.max(26, P.range * 0.14) && P.max > 0.03) { P.stage = 'swing'; P.tUp = performance.now(); $('aimHint').textContent = 'Swing!'; }
    }
    if (P.stage === 'swing' && e.clientY <= Math.max(P.y0 - 6, P.yb - P.range * 0.85)) return this.releasePull(e);
    this.setPadPath();
    this.updateGauge();
  }

  padUp(e) {
    const P = this.pull;
    if (!P || e.pointerId !== P.id) return;
    if (P.stage === 'swing') return this.releasePull(e);
    // Let go without swinging: step off and re-address.
    this.pull = null;
    this.phase = 'aim';
    $('swingPad').classList.remove('active');
    this.golfer.setSwing(0);
    this.setPadPath(true);
    this.updateGauge();
    $('aimHint').textContent = 'Pull back, then swipe up';
  }

  releasePull(e) {
    const P = this.pull;
    this.pull = null;
    $('swingPad').classList.remove('active');
    P.pts.push([e.clientX, e.clientY]);
    this.setPadPath(false, P);
    const up = Math.max(24, P.yb - e.clientY);
    const dev = (e.clientX - P.xb) / up;          // + = the finger drifted right
    const w = this.sweetSpot();
    const tol = w * 2.2;                           // about 6 degrees of drift still counts as pure
    const ad = Math.abs(dev);
    const acc = Math.sign(dev) * (ad <= tol ? (ad / tol) * w : w + (ad - tol) * 0.42);
    let power = P.max;
    // A lazy, slow swing loses a little distance.
    const secs = (performance.now() - (P.tUp || performance.now())) / 1000;
    if (!P.putt && secs > 0.45) power *= clamp(1 - (secs - 0.45) * 0.25, 0.85, 1);
    $('padPath').setAttribute('class', `pad-path ${ad <= tol ? 'good' : 'bad'}`);
    this.updateGauge(power);
    this.executeShot(power, acc);
  }

  setPadPath(clear = false, P = this.pull) {
    const el = $('padPath');
    if (clear) { el.setAttribute('points', ''); return; }
    if (!P) return;
    const r = $('swingPad').getBoundingClientRect();
    el.setAttribute('points', P.pts.map(([x, y]) => `${(x - r.left).toFixed(1)},${(y - r.top).toFixed(1)}`).join(' '));
  }

  /** Power gauge: fill, target line for the pin, and the locked power after the swing. */
  /**
   * Power that leaves the ball at the hole's distance with a pure strike and no wind: the same
   * physics as a real shot, run on this hole's actual ground (slopes, firmness, roll-out) along
   * the current aim line. Wind and strike quality are left to the player.
   */
  calibratedPower() {
    if (!this.cur) return null;
    const club = CLUBS[this.clubIdx];
    const p = this.cur.pos, pin = this.hole.pin;
    const key = `${this.clubIdx}:${this.shape}:${this.lie}:${p.x.toFixed(2)}:${p.z.toFixed(2)}:${this.aimYaw.toFixed(3)}`;
    if (this._cal?.key === key) return this._cal.power;
    const ux = Math.sin(this.aimYaw), uz = Math.cos(this.aimYaw);
    const want = (pin.x - p.x) * ux + (pin.z - p.z) * uz;   // distance to the hole along the aim line
    const env = { ...this.env, wind: { x: 0, z: 0 }, obstacle: null };
    const start = { x: p.x, y: p.y, z: p.z };
    const reach = (power) => {
      let setup;
      if (club.id === 'PT') setup = (b) => roll(b, this.aimYaw, puttSpeed(power * this.puttMax(), SURFACES[S.GREEN].roll * this.rollMul));
      else {
        const carry = this.maxCarry(this.clubIdx, true) * Math.max(0.05, power);
        const sp = this.shapeParams(this.clubIdx);
        const info = this.shape === 'normal' ? { yawOff: 0 } : this.shapeInfo(this.clubIdx);
        setup = (b) => launch(b, { yaw: this.aimYaw + info.yawOff, launchDeg: sp.launchDeg, speed: this.speedFor(club, carry), lift: sp.lift, side: sp.side, check: sp.check });
      }
      const sim = this.simulate(start, setup, 1, env);
      if (sim.result === 'holed') return want;
      if (sim.result === 'water' || sim.result === 'ob') return NaN;
      return (sim.end.x - p.x) * ux + (sim.end.z - p.z) * uz;
    };
    // Distance grows with power, so bisect (a few NaN results from hazards are stepped over).
    let lo = 0.02, hi = 1, power = null;
    const top = reach(1);
    if (!(top >= want)) power = Number.isNaN(top) ? null : (top < want ? 1.01 : null);
    else {
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2;
        let r = reach(mid);
        if (Number.isNaN(r)) r = (want + 0.001) * (mid > 0.5 ? 1 : 0); // hazard in the way: treat as about there
        if (r < want) lo = mid; else hi = mid;
      }
      power = (lo + hi) / 2;
    }
    this._cal = { key, power };
    return power;
  }

  updateGauge(locked = null) {
    const P = this.pull;
    const v = P ? P.v : locked ?? 0;
    const top = (x) => `${(1 - Math.min(x, 1.12) / 1.12) * 100}%`;
    $('gaugeFill').style.height = `${(Math.min(v, 1.12) / 1.12) * 100}%`;
    $('gaugePct').textContent = `${Math.round(v * 100)}%`;
    const putt = this.clubIdx === PT;
    const d = this.cur ? this.distToPin(this.cur.pos) : 0;
    const full = putt ? this.puttMax() : this.maxCarry(this.clubIdx);
    // Calibrate only while the player is lining up (not every frame of a pull).
    if (!P) this._calPower = this.phase === 'aim' || this.phase === 'swing' ? this.calibratedPower() : this._calPower;
    const frac = this._calPower ?? (full > 0 ? d / full : 2);
    const t = $('gaugeTarget');
    t.style.display = frac <= 1.0 ? 'block' : 'none';
    t.style.top = top(frac);
    const lock = $('gaugeLock');
    lock.style.display = locked != null ? 'block' : 'none';
    if (locked != null) lock.style.top = top(locked);
    $('gaugeCap').textContent = putt ? `${Math.round(full * 3)} ft` : `${Math.round(full)} y`;
  }

  aimAtScreen(x, y) {
    const el = this.ctx.renderer.domElement;
    const r = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.ctx.camera);
    const hit = this.raycaster.intersectObject(this.holeScene.terrain)[0];
    if (!hit) return;
    const p = this.cur.pos;
    this.aimYaw = Math.atan2(hit.point.x - p.x, hit.point.z - p.z);
    sfx.click();
    this.refreshAim();
  }

  // ---------------------------------------------------------------- camera
  addressCamera() {
    const p = this.cur.pos, h = this.hole;
    const d = { x: Math.sin(this.aimYaw), z: Math.cos(this.aimYaw) };
    if (this.greenView) {
      // Look down on the green from behind it along the line of play, so slopes read clearly.
      const g = h.green, gy = h.height(g.x, g.z);
      const dx = g.x - p.x, dz = g.z - p.z, L = Math.hypot(dx, dz) || 1;
      const ux = dx / L, uz = dz / L;
      const size = Math.max(g.a, g.b);
      const back = size * 1.1 + 7, up = size * 1.5 + 10;
      // gvPan: x = right of the line of play, y = along it (yards).
      const ox = -uz * this.gvPan.x + ux * this.gvPan.y, oz = ux * this.gvPan.x + uz * this.gvPan.y;
      const ly = h.height(g.x + ox, g.z + oz);
      this.camGoalPos.set(g.x + ox - ux * back, Math.max(gy, ly) + up, g.z + oz - uz * back);
      this.camGoalLook.set(g.x + ox + ux * 1.5, ly, g.z + oz + uz * 1.5);
      return;
    }
    if (this.aerial) {
      // Overhead map; drag to move it around the course, pinch to zoom.
      const f = this.mapFrame();
      this.camGoalPos.set(f.mx - f.d.x * f.back, f.gy + f.H, f.mz - f.d.z * f.back);
      this.camGoalLook.set(f.mx, f.gy, f.mz);
      return;
    }
    const putt = this.clubIdx === PT;
    if (putt && this.lowView) {
      // Crouched behind the ball, eyes just above the grass, looking down the line.
      const cx = p.x - d.x * 1.3, cz = p.z - d.z * 1.3;
      this.camGoalPos.set(cx, Math.max(p.y, h.height(cx, cz)) + 0.17, cz);
      const reach = Math.max(3, this.distToPin(p));
      const lx = p.x + d.x * reach, lz = p.z + d.z * reach;
      this.camGoalLook.set(lx, h.height(lx, lz) + 0.05, lz);
      return;
    }
    // Putting: directly behind the ball on the line, so what you see is the putt you hit;
    // the golfer stands off to the side of the frame.
    const back = putt ? 3.2 : 7.2, up = putt ? 2.15 : 3.1, side = putt ? 0 : 0.1;
    // Slightly to the side of the line away from the golfer so they don't block the view.
    const cx = p.x - d.x * back - d.z * side, cz = p.z - d.z * back + d.x * side;
    const cy = Math.max(p.y + up, h.height(cx, cz) + 1.2);
    this.camGoalPos.set(cx, cy, cz);
    const ahead = putt ? Math.min(this.distToPin(p), 6.5) + 0.2 : 45;
    const lx = p.x + d.x * ahead, lz = p.z + d.z * ahead;
    this.camGoalLook.set(lx, (putt ? h.height(lx, lz) : Math.max(h.height(lx, lz), p.y)) + (putt ? 0 : 0.6), lz);
  }

  /**
   * Follow camera while a shot plays back: a chase rig behind the ball.
   *  - Its heading turns gently with the ball's line (draws, fades, wind, kicks), never flipping.
   *  - Its distance and height are smoothed, so the ball pulls away off the face and the
   *    camera catches up as it slows; on the way down it rises a little to show the landing.
   *  - Hard framing limits, applied every frame: never right over or under the ball (a
   *    minimum distance across the ground), never so far below it that it has to look up
   *    more than CAM_MAX_UP, and the look point always sits on the ball (plus a small lead
   *    bounded by distance), so the ball can't leave the frame and the view can't tip to the sky.
   * (It replaced a fixed landing camera that sat under the descent of high shots and
   * looked straight up at the ball.)
   */
  flightCamera(b, idx, dt) {
    const pl = this.play;
    if (!Number.isFinite(b.x + b.y + b.z)) return;
    dt = Math.min(dt, 0.05);
    const putt = this.lastShot.putt;
    // Pure strike: hold on the golfer for the twirl while the ball climbs away, as long as
    // the ball stays comfortably in the picture.
    if (pl.hero > 0 && !pl.cam) {
      pl.hero -= dt;
      const p0 = this.cur.prev || this.cur.pos;
      this.camGoalLook.set(lerp(p0.x, b.x, 0.25), lerp(p0.y + 1.2, b.y, 0.25), lerp(p0.z, b.z, 0.25));
      this.lerpCam(dt, 1, 3);
      if (!this.ballFramed(b, 0.6)) pl.hero = 0;
      return;
    }
    const c = pl.cam || (pl.cam = this.newChaseRig(b, putt));
    const h = this.hole, sim = pl.sim;
    // Ball velocity from the recorded frames.
    const f0 = frameAt(sim, idx - 3), f1 = frameAt(sim, idx + 3);
    const span = (Math.min(sim.n - 1, idx + 3) - Math.max(0, idx - 3)) / SIM_HZ || 1;
    const vx = (f1.x - f0.x) / span, vy = (f1.y - f0.y) / span, vz = (f1.z - f0.z) / span;
    const hs = Math.hypot(vx, vz);
    // Heading: ease toward the ball's line. A ball coming back at the camera (a tree kick,
    // a lip-out, a putt running back down a slope) doesn't spin the rig round: the camera
    // just backs off (see the distance limit below).
    if (hs > (putt ? 0.25 : 3)) {
      const tx = vx / hs, tz = vz / hs;
      const dot = tx * c.hx + tz * c.hz;
      if (dot > -0.1) {
        const k = smooth(putt ? 2.2 : b.air ? 1.1 : 1.6, dt) * clamp((dot + 0.1) / 0.6, 0, 1);
        c.hx += (tx - c.hx) * k; c.hz += (tz - c.hz) * k;
        const n = Math.hypot(c.hx, c.hz) || 1;
        c.hx /= n; c.hz /= n;
      }
    }
    const desc = b.air && vy < 0;
    const rising = b.air && vy >= 0;
    // Where the rig wants to be relative to the ball.
    let back, up, kPos;
    if (putt) { back = 3.3; up = 2.0; kPos = 3; }
    else if (b.air) { back = 11; up = desc ? 4.8 : 2.6; kPos = 3.2; }
    else { back = 9.5; up = 3.6; kPos = 2.6; }
    // Coming off a hero hold the camera is far back: ease into the chase instead of lunging.
    c.ramp = Math.min(1, c.ramp + dt / 0.9);
    kPos *= 0.12 + 0.88 * c.ramp * c.ramp * (3 - 2 * c.ramp);
    c.back += (back - c.back) * smooth(1.5, dt);
    c.up += (up - c.up) * smooth(b.air ? 1.1 : 1.8, dt);
    c.pos.x += (b.x - c.hx * c.back - c.pos.x) * smooth(kPos, dt);
    c.pos.z += (b.z - c.hz * c.back - c.pos.z) * smooth(kPos, dt);
    c.pos.y += (b.y + c.up - c.pos.y) * smooth(kPos * (desc ? 1.8 : 1.2), dt);
    // Distance across the ground: not on top of the ball, not so far it's lost.
    let dx = c.pos.x - b.x, dz = c.pos.z - b.z, hd = Math.hypot(dx, dz);
    if (hd < 1e-4) { dx = -c.hx; dz = -c.hz; hd = 1e-4; const n = Math.hypot(dx, dz); dx /= n; dz /= n; dx *= hd; dz *= hd; }
    const minHd = putt ? 2.4 : b.air ? 6.5 : 5.5;
    const maxHd = putt ? 9 : b.air ? 46 : 34;
    if (hd < minHd) { c.pos.x = b.x + (dx / hd) * minHd; c.pos.z = b.z + (dz / hd) * minHd; hd = minHd; }
    else if (hd > maxHd) {
      const t = hd + (maxHd - hd) * smooth(kPos * 1.2, dt);   // eased, so a long hero hold doesn't snap
      c.pos.x = b.x + (dx / hd) * t; c.pos.z = b.z + (dz / hd) * t; hd = t;
    }
    // Height: never far enough below the ball to look up steeply; never straight down on it.
    const lo = b.y - Math.tan(CAM_MAX_UP) * hd, hi = b.y + Math.tan(CAM_MAX_DOWN) * hd;
    if (c.pos.y < lo) c.pos.y = lo;
    else if (c.pos.y > hi) c.pos.y += (hi - c.pos.y) * smooth(3, dt);
    const g = h.height(c.pos.x, c.pos.z) + (putt ? 0.45 : 1.2);
    if (c.pos.y < g) c.pos.y = g;
    // Look: at the ball, led a little along its line; on the way down a little under it so
    // the landing area is in view. The lead is bounded by the distance, so the ball always
    // stays near the middle of the frame.
    const dist = Math.hypot(hd, c.pos.y - b.y);
    let lx, ly, lz;
    if (putt) { lx = c.hx * 1.2; ly = 0; lz = c.hz * 1.2; }
    else if (rising) { lx = c.hx * 4; ly = 0; lz = c.hz * 4; }
    else if (desc) { lx = c.hx * 5; ly = -2.5; lz = c.hz * 5; }
    else { lx = c.hx * 3; ly = 0; lz = c.hz * 3; }
    const lm = Math.hypot(lx, ly, lz), cap = dist * 0.17;
    if (lm > cap) { lx *= cap / lm; ly *= cap / lm; lz *= cap / lm; }
    const kl = smooth(2.5, dt);
    c.lead.x += (lx - c.lead.x) * kl; c.lead.y += (ly - c.lead.y) * kl; c.lead.z += (lz - c.lead.z) * kl;
    const framed = c.blend >= 1 || this.ballFramed(b, 0.75);   // judged on last frame's view
    const look = this.camLook.set(b.x + c.lead.x, b.y + c.lead.y, b.z + c.lead.z);
    // Coming out of the hero hold (or the address view) the aim swings onto the ball
    // smoothly rather than cutting.
    if (c.blend < 1) {
      // (Quicker if the ball is already near the edge, e.g. kicked sideways off a tree.)
      c.blend = Math.min(1, c.blend + dt / (framed ? 0.45 : 0.15));
      const e = c.blend * c.blend * (3 - 2 * c.blend);
      look.lerpVectors(c.look0, look, e);
    }
    this.camPos.copy(c.pos);
    // Hold this framing through the result pause.
    this.camGoalPos.copy(this.camPos);
    this.camGoalLook.copy(this.camLook);
  }

  /** A chase rig that starts exactly where the camera is now, so there's no cut. */
  newChaseRig(b, putt) {
    const d = this.play.dir;
    let hx = d.x, hz = d.z;
    // Start heading: from the camera toward the ball if that's sensible (after a hero hold).
    const cx = b.x - this.camPos.x, cz = b.z - this.camPos.z, cl = Math.hypot(cx, cz);
    if (cl > 1 && (cx * d.x + cz * d.z) / cl > 0.5) { hx = cx / cl; hz = cz / cl; }
    const hd = Math.max(1, cl);
    return {
      hx, hz, pos: this.camPos.clone(), lead: new THREE.Vector3(), back: hd, up: this.camPos.y - b.y,
      look0: this.camLook.clone(), blend: putt ? 1 : 0, ramp: cl > 15 ? 0 : 1,
    };
  }

  /** Is the ball inside the middle `frac` of the current view (a quick test from the goals)? */
  ballFramed(b, frac) {
    const cam = this.ctx.camera, p = this.camPos, l = this.camLook;
    const fx = l.x - p.x, fy = l.y - p.y, fz = l.z - p.z;
    const bx = b.x - p.x, by = b.y - p.y, bz = b.z - p.z;
    const yaw = (x, z) => Math.atan2(x, z);
    const pitch = (x, y, z) => Math.atan2(y, Math.hypot(x, z));
    let dyaw = Math.abs(yaw(bx, bz) - yaw(fx, fz));
    if (dyaw > Math.PI) dyaw = 2 * Math.PI - dyaw;
    const dpitch = Math.abs(pitch(bx, by, bz) - pitch(fx, fy, fz));
    const vh = (cam.fov * DEG) / 2;
    const hh = Math.atan(Math.tan(vh) * cam.aspect);
    return dyaw < hh * frac && dpitch < vh * frac && pitch(bx, by, bz) < CAM_MAX_UP;
  }

  lerpCam(dt, kPos, kLook) {
    this.camPos.lerp(this.camGoalPos, smooth(kPos, dt));
    this.camLook.lerp(this.camGoalLook, smooth(kLook, dt));
    // Never dip below the ground.
    const g = this.hole.height(this.camPos.x, this.camPos.z) + (this.lowView ? 0.1 : 0.8);
    if (this.camPos.y < g) this.camPos.y = g;
  }

  flyoverCamera(dt) {
    const f = this.fly;
    f.t += dt;
    const h = this.hole;
    const u = clamp(f.t / f.dur, 0, 1);
    const e = u * u * (3 - 2 * u);
    const s = lerp(-30, h.length - 50, e);
    const p = h.at(s);
    const look = h.at(Math.min(h.length, s + 90));
    const gy = Math.max(h.height(p.x, p.z), h.height(look.x, look.z));
    this.camGoalPos.set(p.x - p.dx * 10, gy + 34 - e * 12, p.z - p.dz * 10);
    this.camGoalLook.set(look.x, h.height(look.x, look.z), look.z);
    if (f.t < 0.05) { this.camPos.copy(this.camGoalPos); this.camLook.copy(this.camGoalLook); }
    this.lerpCam(dt, 6, 6);
    if (f.t > f.dur + 0.5) this.skipFlyover();
  }

  // ---------------------------------------------------------------- HUD
  updateHud() {
    const p = this.cur;
    if (!p) return;
    const h = this.hole;
    const lie = h.surface(p.pos.x, p.pos.z);
    const d = this.distToPin(p.pos);
    $('hStroke').textContent = `Shot ${p.strokes + 1}`;
    $('hLie').textContent = SURFACES[lie].name;
    $('hDist').textContent = lie === S.GREEN || d < 20 ? ft(d) : `${Math.round(d)}y to pin`;
    let total = 0, par = 0;
    p.scores.forEach((sc, i) => { if (sc != null) { total += sc; par += this.pars[i]; } });
    $('hPlayer').textContent = this.players.length > 1 ? p.name : (this.cfg.mode === 'tour' ? this.cfg.event.name : this.rival ? `vs ${this.rival.name}` : this.course.name);
    let status = `Total ${toPar(total - par)}`;
    if (this.rival) {
      const st = this.rival.status || 0;
      status = st === 0 ? 'All square' : st > 0 ? `${st} UP` : `${-st} DOWN`;
    }
    $('hScore').textContent = status;
  }

  updateWindArrow() {
    const camYaw = Math.atan2(this.camLook.x - this.camPos.x, this.camLook.z - this.camPos.z);
    const rel = this.hole.wind.dir - camYaw;
    $('windArrow').style.transform = `rotate(${-rel}rad)`;
  }

  /** Map view: drop a marker where you tap, with yards from the ball and on to the pin. */
  measureAt(x, y) {
    const el = this.ctx.renderer.domElement, r = el.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.ctx.camera);
    const hit = this.raycaster.intersectObjects(this.holeScene.ground, false)[0];
    if (!hit) return;
    const h = this.hole, p = this.cur.pos, pin = h.pin;
    const m = { x: hit.point.x, z: hit.point.z, y: h.height(hit.point.x, hit.point.z) };
    if (!this.measure) {
      const mat = new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 2.2, gapSize: 1.4, depthTest: false, transparent: true, opacity: 0.95 });
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]), mat);
      line.renderOrder = 20; line.frustumCulled = false;
      const dot = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.5, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd21f, depthTest: false, transparent: true }));
      dot.renderOrder = 21;
      this.measure = { line, dot };
      this.root.add(line, dot);
    }
    this.measure.pt = m;
    const pts = [new THREE.Vector3(p.x, p.y + 0.3, p.z), new THREE.Vector3(m.x, m.y + 0.3, m.z), new THREE.Vector3(pin.x, h.height(pin.x, pin.z) + 0.3, pin.z)];
    this.measure.line.geometry.setFromPoints(pts);
    this.measure.line.computeLineDistances();
    this.measure.dot.position.set(m.x, m.y + 0.15, m.z);
    this.measure.line.visible = this.measure.dot.visible = true;
    const from = Math.hypot(m.x - p.x, m.z - p.z), to = Math.hypot(pin.x - m.x, pin.z - m.z);
    const dh = m.y - p.y;
    const up = Math.abs(dh) >= 2 ? ` <small>${dh > 0 ? '▲' : '▼'}${Math.round(Math.abs(dh))}</small>` : '';
    const f = this.measureFeature(p, m, from);
    $('measureTag').innerHTML = f
      ? `<b>${f.name}</b>${up}<br>${f.lines.join('<br>')}<br><small>${Math.round(to)}y to pin</small>`
      : `<b>${Math.round(from)}y</b>${up}<br><small>${Math.round(to)}y to pin</small>`;
    if (from > 1) $('measureTag').innerHTML += '<button class="aim-here">Aim here</button>';
    sfx.click();
  }

  /** What's under a map tap: a hazard or green gives the yards to reach it and to carry it
   *  along the line from the ball; a tree gives the yards to it. Null for plain grass. */
  measureFeature(p, m, from) {
    const h = this.hole;
    const tree = h.treesNear(m.x, m.z).find((t) => Math.hypot(m.x - t.x, m.z - t.z) < (t.r || 3) + 0.5);
    const surf = h.surface(m.x, m.z);
    const kinds = { [S.SAND]: 'Bunker', [S.WATER]: 'Water', [S.WASTE]: 'Waste area', [S.GREEN]: 'Green', [S.FRINGE]: 'Green', [S.OB]: 'Out of bounds' };
    if (!kinds[surf] || from < 1) {
      if (!tree) return null;
      const d = Math.hypot(tree.x - p.x, tree.z - p.z);
      const kind = tree.hidden ? 'Stone wall' : tree.kind === 'cactus' ? 'Cactus' : tree.kind === 'rock' ? 'Rock' : tree.kind === 'bush' ? 'Bush' : 'Tree';
      return { name: kind, lines: [`<b>${Math.round(d)}y</b> <small>away</small>`] };
    }
    const ux = (m.x - p.x) / from, uz = (m.z - p.z) / from;
    const same = (d) => {
      const s2 = h.surface(p.x + ux * d, p.z + uz * d);
      return surf === S.GREEN || surf === S.FRINGE ? s2 === S.GREEN || s2 === S.FRINGE : s2 === surf;
    };
    let a = from, b = from;
    while (a > 0.5 && same(a - 0.5)) a -= 0.5;
    while (b < from + 120 && same(b + 0.5)) b += 0.5;
    const name = kinds[surf] === 'Water' && h.burn && h.burnNear?.(m.x, m.z, 8).d < 6 ? 'Creek' : kinds[surf];
    if (name === 'Green') return { name, lines: [`<small>front</small> <b>${Math.round(a)}y</b> · <small>back</small> <b>${Math.round(b)}y</b>`] };
    if (name === 'Out of bounds') return { name, lines: [`<small>starts at</small> <b>${Math.round(a)}y</b>`] };
    return { name, lines: [`<small>reach</small> <b>${Math.round(a)}y</b> · <small>carry</small> <b>${Math.round(b + 1)}y</b>`] };
  }

  clearMeasure() {
    if (!this.measure) return;
    this.measure.pt = null;
    this.measure.line.visible = this.measure.dot.visible = false;
    $('measureTag').style.display = 'none';
  }

  updateMeasureTag() {
    const tag = $('measureTag');
    const m = this.measure?.pt;
    if (!m || !this.aerial || this.phase !== 'aim') { tag.style.display = 'none'; if (this.measure) this.measure.line.visible = this.measure.dot.visible = !!m && this.aerial; return; }
    const v = new THREE.Vector3(m.x, m.y + 1, m.z).project(this.ctx.camera);
    const r = this.ctx.renderer.domElement.getBoundingClientRect();
    // Dragged off the map (or under the top bar): hide the tag; the yellow ring stays.
    const sy = (-v.y * 0.5 + 0.5) * r.height;
    if (v.z > 1 || Math.abs(v.x) > 0.95 || sy < 150 || sy > r.height - 90) { tag.style.display = 'none'; return; }
    tag.style.display = 'block';
    tag.style.left = `${(v.x * 0.5 + 0.5) * r.width}px`;
    tag.style.top = `${(-v.y * 0.5 + 0.5) * r.height - 8}px`;
  }

  updatePinTag() {
    const tag = $('pinTag');
    const h = this.hole;
    if (!this.cur || this.phase === 'flyover' || this.phase === 'holeEnd') { tag.style.display = 'none'; return; }
    const v = new THREE.Vector3(h.pin.x, h.height(h.pin.x, h.pin.z) + 2.8, h.pin.z);
    v.project(this.ctx.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) { tag.style.display = 'none'; return; }
    const r = this.ctx.renderer.domElement.getBoundingClientRect();
    tag.style.display = 'block';
    tag.style.left = `${(v.x * 0.5 + 0.5) * r.width}px`;
    tag.style.top = `${(-v.y * 0.5 + 0.5) * r.height}px`;
    const d = this.distToPin(this.cur.pos);
    tag.textContent = d < 20 ? ft(d) : `${Math.round(d)}y`;
  }

  showSwingUI(show, keepMeter = false) {
    $('controls').classList.toggle('hidden', !show);
    $('swingPad').classList.toggle('hidden', !show);
    $('sideBtns').classList.toggle('hidden', !show);
    $('gauge').classList.toggle('hidden', !show && !keepMeter);
    if (!show) this.closeShapePicker();
    $('meter').classList.toggle('hidden', !show && !keepMeter);
    $('aimHint').classList.toggle('hidden', !show);
  }

  /** A little picture of the clubface with where the ball was struck, shown after each shot. */
  showStrike(club, acc, power) {
    const w = club.id === 'PT' ? 0.05 : this.sweetSpot();
    // Sideways: a crooked swipe strikes toward the toe or heel; up/down: over-swings catch it thin.
    const sx = clamp(acc / (w * 5), -1, 1);
    const sy = clamp(power > 1 ? (power - 1) * 7 : 0, 0, 1) + (Math.random() - 0.5) * 0.12;
    const pure = Math.abs(acc) <= w;
    const label = pure ? 'Pure' : Math.abs(sx) < 0.35 && sy > 0.45 ? 'Thin' : sx > 0 ? 'Toe' : 'Heel';
    const kind = club.id === 'PT' ? 'putter' : club.id === 'DR' || club.group === 'woods' ? 'wood' : 'iron';
    const face = {
      wood: '<path d="M8 34 C6 18 18 8 46 8 C70 8 84 14 84 26 C84 40 70 46 46 46 C22 46 9 44 8 34Z" class="sf-face"/><path d="M20 22 H72 M18 30 H74 M20 38 H70" class="sf-line"/>',
      iron: '<path d="M10 40 L18 10 Q20 6 26 6 L78 12 Q86 14 84 22 L80 42 Q79 46 72 46 L14 46 Q9 46 10 40Z" class="sf-face"/><path d="M20 18 H78 M18 24 H78 M17 30 H77 M16 36 H76" class="sf-line"/>',
      putter: '<rect x="6" y="18" width="82" height="22" rx="6" class="sf-face"/><path d="M47 18 V40" class="sf-line"/>',
    }[kind];
    const cx = 47 + sx * 30, cy = (kind === 'putter' ? 29 : 27) + sy * 13;
    const el = $('strike');
    el.innerHTML = `<svg viewBox="0 0 94 52">${face}<circle cx="47" cy="${kind === 'putter' ? 29 : 27}" r="7" class="sf-sweet"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5" class="sf-ball ${pure ? 'pure' : ''}"/></svg><div class="sf-label ${pure ? 'pure' : ''}">${label}</div>`;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    clearTimeout(this._strikeT);
    this._strikeT = setTimeout(() => el.classList.remove('show'), 3200);
  }

  toast(text, secs = 1.5, sub = '') {
    const t = $('toast');
    t.innerHTML = `<div class="t-main">${text}</div>${sub ? `<div class="t-sub">${sub}</div>` : ''}`;
    t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => t.classList.remove('show'), secs * 1000);
  }

  banner(title, sub, secs) {
    const b = $('banner');
    b.innerHTML = `<div class="b-title">${title}</div><div class="b-sub">${sub}</div><div class="b-skip">Tap to skip</div>`;
    b.classList.add('show');
    clearTimeout(this._bannerT);
    this._bannerT = setTimeout(() => b.classList.remove('show'), secs * 1000);
  }
  hideBanner() { $('banner').classList.remove('show'); }

  // ---------------------------------------------------------------- loop
  update(dt) {
    this.time += dt;
    const h = this.hole;
    // Backswing follows the finger with a short ease, so a quick or shaky pull still turns
    // into a smooth, continuous takeaway (the same motion as the menu's practice swing).
    const P = this.pull;
    if (P && P.goal != null) {
      P.shown ??= 0;
      P.shown += (P.goal - P.shown) * Math.min(1, dt * 14);
      this.golfer.setSwing(P.shown, 'back');
    }
    // Keep the real-time shadow box around the action: the golfer and the shot ahead
    // while addressing, then the ball in flight.
    if (this.cur) {
      const addressing = this.phase === 'aim' || this.phase === 'swing' || this.phase === 'swinging';
      const p = addressing ? this.cur.pos : this.ballMesh.position;
      const ahead = addressing ? (this.clubIdx === PT ? 4 : 22) : 0;
      this._shadowFocus.set(p.x + Math.sin(this.aimYaw) * ahead, h.height(p.x, p.z), p.z + Math.cos(this.aimYaw) * ahead);
      aimShadows(this.ctx.scene, this._shadowFocus);
      // Lining up a putt from behind the ball: the golfer fades so the whole line shows.
      const g = this.phase === 'aim' && this.clubIdx === PT && !this.greenView && !this.aerial ? 0.3 : 1;
      this._ghost = (this._ghost ?? 1) + (g - (this._ghost ?? 1)) * Math.min(1, dt * 8);
      this.golfer.setGhost(Math.abs(this._ghost - g) < 0.02 ? g : this._ghost);
      // See-through trees between the camera and the ball (or golfer).
      this._fadeT = (this._fadeT || 0) - dt;
      if (this._fadeT <= 0) {
        this._fadeT = 0.1;
        const f = addressing ? this.cur.pos : this.ballMesh.position;
        this._fadeFocus = this._fadeFocus || new THREE.Vector3();
        this._fadeFocus.set(f.x, f.y + (addressing ? 1 : 0.2), f.z);
        if (this.phase !== 'holeEnd' && this.phase !== 'done') this.holeScene.fadeTrees(this.ctx.camera.position, this._fadeFocus);
      }
    }
    this.holeScene.flag.animate(this.time, h.wind.mph);
    this.updateRain(dt);
    this.fx?.update(dt);
    if (this.phase === 'flyover') this.flyoverCamera(dt);
    else if (this.phase === 'aim' || this.phase === 'swing') {
      if (this.phase === 'swing') this.updateMeter(dt);
      this.lerpCam(dt, this.aerial ? (this._mapDrag ? 22 : 5) : 5, this.aerial ? (this._mapDrag ? 22 : 5) : 7);
      if (this.slope.mesh.visible) this.slope.update(this.time);
      this.aimArrow.userData.tick?.(this.time);
    } else if (this.phase === 'swinging') {
      this.updateSwingAnim(dt);
      this.lerpCam(dt, 5, 7);
    } else if (this.phase === 'flight') {
      this.updateSwingAnim(dt);
      this.updatePlayback(dt);
    } else if (this.phase === 'result') {
      this.lerpCam(dt, 2, 4);
      this.resultTimer -= dt;
      if (this.resultTimer <= 0) {
        this.swingAnim = null;
        this.beginTurn();
      }
    } else if (this.phase === 'holeEnd' || this.phase === 'done') {
      // Slow orbit around the green.
      const a = this.time * 0.15;
      const gx = h.pin.x, gz = h.pin.z, gy = h.height(gx, gz);
      this.camGoalPos.set(gx + Math.sin(a) * 22, gy + 9, gz + Math.cos(a) * 22);
      this.camGoalLook.set(gx, gy, gz);
      this.lerpCam(dt, 1.5, 3);
    }
    this.ctx.camera.position.copy(this.camPos);
    this.ctx.camera.lookAt(this.camLook);
    // Keep the resting ball sized for the camera distance.
    if (this.phase === 'aim' || this.phase === 'swing') this.setBallVisual(this.cur.pos);
    this.updateWindArrow();
    this.updatePinTag();
    this.updateMeasureTag();
    // Chips keep a readable size on screen, like the ball.
    for (const c of this.chips) if (c.visible) c.scale.setScalar(clamp(this.ctx.camera.position.distanceTo(c.position) * 0.0075, 0.055, 0.6));
  }

  /** Overcast light for rainy rounds (restored when the round ends). */
  setStormLight(on) {
    const sc = this.ctx.scene;
    const sun = sc.userData.sun;
    const hemi = sc.children.find((o) => o.isHemisphereLight);
    if (!sun || !hemi) return;
    sc.userData.baseLight ||= { sun: sun.intensity, hemi: hemi.intensity };
    const b = sc.userData.baseLight;
    sun.intensity = on ? b.sun * 0.45 : b.sun;
    hemi.intensity = on ? b.hemi * 0.85 : b.hemi;
    if (on && !this.rain) {
      // Rain: streaks in a box that travels with the camera.
      const N = 1400, pos = new Float32Array(N * 6);
      this.rainDrops = Array.from({ length: N }, () => [Math.random() * 40 - 20, Math.random() * 24, Math.random() * 40 - 20]);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.rain = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xdfe8f0, transparent: true, opacity: 0.45, fog: false }));
      this.rain.frustumCulled = false;
      sc.add(this.rain);
    }
  }

  updateRain(dt) {
    if (!this.rain) return;
    const c = this.ctx.camera.position, p = this.rain.geometry.attributes.position.array;
    const wx = this.wind.x * 0.08, wz = this.wind.z * 0.08;
    this.rainDrops.forEach((d, i) => {
      d[1] -= dt * 26;
      if (d[1] < -6) { d[1] += 30; d[0] = Math.random() * 40 - 20; d[2] = Math.random() * 40 - 20; }
      const x = c.x + d[0], y = c.y + d[1], z = c.z + d[2];
      p.set([x, y, z, x - wx * 0.6, y + 0.6, z - wz * 0.6], i * 6);
    });
    this.rain.geometry.attributes.position.needsUpdate = true;
  }

  dispose() {
    this.setStormLight(false);
    if (this.rain) { this.ctx.scene.remove(this.rain); this.rain.geometry.dispose(); this.rain.material.dispose(); this.rain = null; }
    const el = this.ctx.renderer.domElement;
    el.removeEventListener('pointerdown', this._onDown);
    window.removeEventListener('pointermove', this._onMove);
    window.removeEventListener('pointerup', this._onUp);
    $('swingPad').removeEventListener('pointerdown', this._padDown);
    window.removeEventListener('pointermove', this._padMove);
    window.removeEventListener('pointerup', this._padUp);
    window.removeEventListener('pointercancel', this._padUp);
    window.removeEventListener('pointercancel', this._onUp);
    el.removeEventListener('wheel', this._onWheel);
    $('measureTag').onclick = null;
    $('btnCentre')?.classList.add('hidden');
    this.fx?.dispose();
    this.slope?.dispose();
    if (this.holeScene) this.holeScene.dispose();
    this.ctx.scene.remove(this.root);
    this.root.traverse((o) => { o.geometry?.dispose?.(); });
    $('pinTag').style.display = 'none';
    $('measureTag').style.display = 'none';
    $('strike').classList.remove('show');
    clearTimeout(this._toastT); clearTimeout(this._bannerT);
    $('toast').classList.remove('show');
    this.hideBanner();
  }
}
