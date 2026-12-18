// Dev tool: follow-camera regression harness. Not part of the shipped game.
// Plays shots headlessly (stepping Round.update at 60 fps, no rendering) and measures the
// flight camera every frame: pitch (does it tip up to the sky?), frame-to-frame pitch/yaw
// jumps, camera step size, and whether the ball stays inside the frustum.
// In the browser console (with the game open):
//   const { lab } = await import('/tools/camlab.js');
//   const res = await lab.sweep({ courses: ['mesa'], weathers: ['storm'], holes: [1, 4], clubs: [0, 5, 9, 12],
//                                 powers: [1.05, 0.5], accs: [0.3, 0], shapes: ['normal', 'high'] });
//   lab.summary(res);            // worst pitch, out-of-frame shots, biggest jumps, offenders
//   lab.summary(await lab.play({ course: 'coral', weather: 'storm', holes: 9 }));   // a whole round
// It runs synchronously, so keep batches small (each shot takes ~0.1-0.5 s).
export const lab = window.__lab = {
  measure(r, st) {
    const B = window.__birdie, cam = B.camera, bm = r.ballMesh.position;
    cam.updateMatrixWorld();
    const fwd = cam.getWorldDirection(new cam.position.constructor());
    const pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y))) * 57.3;
    const v = bm.clone().project(cam);
    const inView = v.z < 1 && Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95;
    st.frames++;
    if (!inView && r.ballMesh.visible) { st.out++; if (!st.outAt) st.outAt = { t: +r.play.t.toFixed(2), vx: +v.x.toFixed(2), vy: +v.y.toFixed(2), pitch: +pitch.toFixed(1) }; }
    st.maxNdc = Math.max(st.maxNdc || 0, Math.abs(v.x), Math.abs(v.y));
    if (pitch > st.maxPitch) st.maxPitch = pitch;
    const ctx = () => ({ t: +r.play.t.toFixed(2), air: r.ballAt(Math.floor(r.play.t * 120)).air, ballY: +bm.y.toFixed(1), camY: +cam.position.y.toFixed(1), hd: +Math.hypot(bm.x - cam.position.x, bm.z - cam.position.z).toFixed(1), hero: !r.play.cam });
    if (pitch < st.minPitch) { st.minPitch = pitch; st.minAt = ctx(); }
    if (st.lpos && cam.position.distanceTo(st.lpos) > (st.maxStep || 0)) st.stepAt = ctx();
    if (st.lp != null) st.maxDP = Math.max(st.maxDP, Math.abs(pitch - st.lp));
    if (st.lyaw != null) { let dy = Math.abs(Math.atan2(fwd.x, fwd.z) - st.lyaw); if (dy > Math.PI) dy = 2*Math.PI - dy; st.maxDY = Math.max(st.maxDY, dy * 57.3); }
    if (st.lpos) st.maxStep = Math.max(st.maxStep || 0, cam.position.distanceTo(st.lpos));
    st.lpos = cam.position.clone();
    st.lp = pitch; st.lyaw = Math.atan2(fwd.x, fwd.z);
    if (!isFinite(cam.position.x) || !isFinite(pitch)) st.nan++;
  },
  runShot(r, st, dt) {
    const B = window.__birdie;
    let g2 = 0;
    while (r.phase !== 'flight' && g2++ < 600) r.update(dt);
    while (r.phase === 'flight' && g2++ < 6000) { r.update(dt); B.camera.position.copy(r.camPos); B.camera.lookAt(r.camLook); this.measure(r, st); }
    st.result = r.play?.sim?.result;
    // a few result frames too: make sure the hand-off holds steady
    for (let i = 0; i < 30 && r.phase === 'result'; i++) { r.update(dt); B.camera.position.copy(r.camPos); B.camera.lookAt(r.camLook); }
  },
  async sweep(opts) {
    const B = window.__birdie; const out = [];
    for (const course of opts.courses) for (const weather of opts.weathers) {
      B.app.startRound({ mode: 'quick', courseId: course, code: opts.code || '1217', weather, players: [{ name: 'Tester' }] });
      const r = B.app.round, dt = 1/60;
      for (const hole of opts.holes) {
        r.loadHole(hole);
        let g = 0; while (r.phase !== 'aim' && g++ < 2000) { if (r.phase === 'flyover') r.skipFlyover(); else r.update(dt); }
        const tee = { ...r.cur.pos };
        for (const c of opts.clubs) for (const power of opts.powers) for (const acc of opts.accs) for (const shape of opts.shapes) {
          r.cur.pos = { ...tee }; r.cur.strokes = 0; r.cur.holed = false;
          r.beginTurn(true);
          r.clubIdx = c; r.shape = r.shapeAllowed(c, shape) ? shape : 'normal'; r.refreshAim();
          for (let i = 0; i < 30; i++) r.update(dt);
          r.executeShot(power, acc);
          const st = { course, weather, hole, club: c, power, acc, shape: r.shape, frames: 0, out: 0, maxPitch: -99, minPitch: 99, maxDP: 0, maxDY: 0, nan: 0 };
          this.runShot(r, st, dt);
          out.push(st);
        }
      }
    }
    return out;
  },
  async play({ course = 'maple', weather = 'calm', holes = 9, code = '1217' } = {}) {
    const B = window.__birdie;
    B.app.startRound({ mode: 'quick', courseId: course, code, weather, players: [{ name: 'Tester' }] });
    const r = B.app.round, out = [], dt = 1 / 60;
    let guard = 0, shots = 0;
    while (guard++ < 100000 && shots < 150) {
      const next = document.querySelector('[data-next]');
      if (next) { if (r.holeIdx + 1 >= holes) break; next.click(); continue; }
      if (document.querySelector('[data-again]')) break;
      if (r.phase === 'flyover') r.skipFlyover();
      if (r.phase === 'aim') {
        shots++;
        const pos = r.cur.pos, pin = r.hole.pin;
        const d = Math.hypot(pin.x - pos.x, pin.z - pos.z);
        r.aimYaw = Math.atan2(pin.x - pos.x, pin.z - pos.z) + (Math.random() - 0.5) * 0.05;
        let power, acc = (Math.random() - 0.5) * 0.16;
        if (r.clubIdx === 13) { power = Math.min(1, (d * 1.1 + 0.4) / r.puttMax()); acc = (Math.random() - 0.5) * 0.1; }
        else power = Math.min(1.05, Math.max(0.12, d * (r.clubIdx < 3 ? 0.86 : 0.95) / r.maxCarry(r.clubIdx)));
        if (r.clubIdx !== 13 && Math.random() < 0.3) r.setShape(['draw','fade','high','stinger'][Math.floor(Math.random()*4)]);
        r.refreshAim();
        for (let i = 0; i < 90; i++) r.update(dt);   // let the address camera settle, as a player would
        r.executeShot(power, acc);
        const st = { course, weather, hole: r.holeIdx + 1, club: r.clubIdx, shape: r.shape, power: +power.toFixed(2), acc: +acc.toFixed(2), frames: 0, out: 0, maxPitch: -99, minPitch: 99, maxDP: 0, maxDY: 0, nan: 0 };
        this.runShot(r, st, dt);
        out.push(st);
        continue;
      }
      r.update(dt);
    }
    return out;
  },
  summary(res) {
    const bad = res.filter(s => s.maxPitch > 30 || s.out > 0 || s.nan || s.maxDY > 6 || s.maxDP > 4);
    return JSON.stringify({ n: res.length, maxPitch: Math.max(...res.map(s => s.maxPitch)).toFixed(1), minPitch: Math.min(...res.map(s => s.minPitch)).toFixed(1),
      outShots: res.filter(s => s.out).length, maxDY: Math.max(...res.map(s => s.maxDY)).toFixed(1), maxDP: Math.max(...res.map(s => s.maxDP)).toFixed(1), maxNdc: Math.max(...res.map(s => s.maxNdc || 0)).toFixed(2), maxStep: Math.max(...res.map(s => s.maxStep || 0)).toFixed(2),
      results: res.reduce((a, s) => (a[s.result] = (a[s.result] || 0) + 1, a), {}),
      bad: bad.slice(0, 12).map(s => [s.course, s.weather, s.hole, s.club, s.shape, s.power, s.acc, s.result, +s.maxPitch.toFixed(0), +s.minPitch.toFixed(0), s.out, +s.maxDY.toFixed(1), +s.maxDP.toFixed(1), JSON.stringify(s.outAt || '')].join(',')) });
  },
};

