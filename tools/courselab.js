// Dev tool: put the real game camera anywhere on a course for visual checks. Not shipped.
// In the browser console (with the game open):
//   const { cl } = await import('/tools/courselab.js');
//   cl.go('highland', 3, 'tee');      // hole index 3 (#4) from the tee
//   cl.go('maple', 0, 'putt', 6);     // 6 yards from the pin, behind the ball (the putting camera)
//   cl.go('maple', 0, 'green');       // Green view;  'map' = the overhead aim view;  'mid' = fairway
//   cl.go('mesa', 4, 'top');          // straight down on the whole hole, tee at the bottom (a course map)
//   cl.go('coral', 1, 'fly', 0.5);    // flyover, halfway
//   cl.free(x, y, z, lx, ly, lz);     // any camera (pauses the game loop until the next go())
//   cl.info();                        // renderer.info triangles / draw calls for the current view
// Each call steps the game synchronously and renders one frame, so it works in a hidden pane.
const B = () => window.__birdie;
const DT = 1 / 60;

function settle(r, n = 120) {
  let g = 0;
  while (r.phase !== 'aim' && g++ < 3000) { if (r.phase === 'flyover') r.skipFlyover(); else r.update(DT); }
  for (let i = 0; i < n; i++) r.update(DT);
}

export const cl = window.__cl = {
  round(course, weather = 'calm', code = '1217', players = 1) {
    const { app } = B();
    // In a background tab the loading screen's timer may not have fired yet.
    const ld = document.getElementById('loading');
    if (ld) { ld.classList.add('done'); ld.style.display = 'none'; }
    document.querySelectorAll('.screen.dim').forEach((m) => m.remove());
    app.paused = false;
    if (!app.round || app.round.course.id !== course || app.round.cfg.code !== code || app.round.weather.id !== weather || app.round.players.length !== players) {
      app.startRound({ mode: 'quick', courseId: course, code, weather, players: Array.from({ length: players }, (_, i) => ({ name: `P${i + 1}` })) });
    }
    return app.round;
  },
  go(course, hole, kind = 'tee', arg = null, arg2 = null, weather = 'calm', code = '1217') {
    const { app, camera, renderer } = B();
    const r = this.round(course, weather, code);
    if (r.holeIdx !== hole || !r.hole || r.phase === 'holeEnd') r.loadHole(hole);
    const h = r.hole;
    if (kind === 'top') {
      settle(r, 1);
      r.holeScene.fadeTrees({ x: 1e4, y: 0, z: 1e4 }, { x: 1e4, y: 0, z: 1e4 });
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const p of h.path) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
      const cv = renderer.domElement, ext = Math.max((x1 - x0) * cv.height / cv.width, z1 - z0) + 90;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, H = ext / 2 / Math.tan(camera.fov * Math.PI / 360);
      app.paused = true;
      camera.up.set(0, 0, 1); camera.position.set(cx, H, cz); camera.lookAt(cx, 0, cz);
      renderer.render(r.ctx.scene, camera);
      camera.up.set(0, 1, 0);
      return this.info();
    }
    if (kind === 'fly') {
      r.startFlyover();
      const t = (arg ?? 0.5) * r.fly.dur;
      while (r.fly.t < t) r.update(DT);
    } else {
      settle(r, 1);
      r.greenView = false; r.aerial = false; r.lowView = false;
      if (kind === 'mid') {
        const p = h.at(arg ?? h.length * 0.55);
        r.cur.pos = { x: p.x, y: h.height(p.x, p.z), z: p.z };
      } else if (kind === 'putt' || kind === 'low') {
        // On the green, `arg` yards from the pin, coming from the fairway side (plus a seeded angle).
        const d = arg ?? 6, pin = h.pin;
        const back = h.green.rot + Math.PI + (arg2 ?? 0);
        let best = null;
        for (let k = 0; k < 24; k++) {
          const a = back + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.35);
          const x = pin.x + Math.sin(a) * d, z = pin.z + Math.cos(a) * d;
          if (h.surface(x, z) === 5) { best = { x, z }; break; }
        }
        best ||= { x: pin.x, z: pin.z - d };
        r.cur.pos = { x: best.x, y: h.height(best.x, best.z), z: best.z };
      } else if (kind === 'tee') {
        r.cur.pos = { x: 0, y: h.tee.y, z: 0 };
      }
      r.beginTurn(true);
      if (kind === 'low') r.toggleLowView();
      if (kind === 'green') r.toggleGreenView();
      if (kind === 'map') r.toggleView();
      settle(r, 150);
    }
    camera.position.copy(r.camPos); camera.lookAt(r.camLook);
    renderer.render(app.round.ctx.scene, camera);
    return this.info();
  },
  free(x, y, z, lx, ly, lz) {
    const { app, camera, renderer } = B();
    app.paused = true;
    camera.position.set(x, y, z); camera.lookAt(lx, ly, lz);
    renderer.render(app.round.ctx.scene, camera);
    return this.info();
  },
  info() {
    const { renderer } = B();
    const i = renderer.info.render;
    return { tris: i.triangles, calls: i.calls, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures };
  },
};
