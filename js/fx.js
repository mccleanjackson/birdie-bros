// Impact effects: grass clippings and dirt that spray off the clubface, sand blasts from
// bunkers, a "beaver tail" divot on pure iron strikes, and divot marks left in the turf.
import * as THREE from 'three';
import { S } from './physics.js';

const MAX = 220;
const GRAV = 10.7;

const PALETTES = {
  grass: [0x5fae3e, 0x79c453, 0x4c9a35, 0x8fd067, 0x3f8a2c],
  dirt: [0x6b4a2b, 0x7d5934, 0x5a3c22, 0x8a6a42],
  sand: [0xf0dca2, 0xe6cf8e, 0xf7e7b8, 0xd9c07c],
  desert: [0xd9a56a, 0xc98e55, 0xe8bf87],
};

export function createFx(parent, hole) {
  const group = new THREE.Group();
  parent.add(group);

  // Particles: one instanced mesh of little chunky flakes, coloured per instance.
  const geo = new THREE.BoxGeometry(1, 0.35, 1);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const inst = new THREE.InstancedMesh(geo, mat, MAX);
  inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  inst.frustumCulled = false;
  inst.count = 0;
  group.add(inst);
  const parts = [];
  const col = new THREE.Color();
  for (let i = 0; i < MAX; i++) inst.setColorAt(i, col.setHex(0xffffff));

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();

  function spawn(o) {
    if (parts.length >= MAX) parts.shift();
    parts.push(o);
  }

  /**
   * Spray from an impact at `pos` toward `dir` (unit {x,z}).
   * surface: lie surface; power 0..1.1; perfect: pure strike.
   */
  function impact(pos, dir, surface, power, opts = {}) {
    const { putt = false, driver = false, desert = false } = opts;
    if (putt || surface === S.GREEN) return;
    const sand = surface === S.SAND || surface === S.WASTE;
    const deep = surface === S.DEEP || surface === S.ROUGH;
    const tee = surface === S.TEE;
    const pal = sand ? (desert && surface === S.WASTE ? PALETTES.desert : PALETTES.sand) : null;
    const nGrass = sand ? 0 : Math.round((tee ? (driver ? 10 : 18) : deep ? 46 : 30) * (0.5 + power * 0.6));
    const nDirt = sand ? 0 : tee && driver ? 0 : Math.round((deep ? 10 : 16) * (0.4 + power * 0.6));
    const nSand = sand ? Math.round(110 * (0.6 + power * 0.5)) : 0;
    const side = { x: dir.z, z: -dir.x };
    const emit = (n, palette, speed, up, size, spread, life) => {
      for (let i = 0; i < n; i++) {
        const fwd = speed * (0.4 + Math.random() * 0.8);
        const lat = (Math.random() - 0.5) * spread;
        spawn({
          x: pos.x - dir.x * 0.04, y: pos.y + 0.02, z: pos.z - dir.z * 0.04,
          vx: dir.x * fwd + side.x * lat, vy: up * (0.5 + Math.random() * 0.9), vz: dir.z * fwd + side.z * lat,
          rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6,
          wx: (Math.random() - 0.5) * 22, wy: (Math.random() - 0.5) * 22, wz: (Math.random() - 0.5) * 22,
          s: size * (0.6 + Math.random() * 0.8), life: life * (0.7 + Math.random() * 0.6), age: 0,
          color: palette[(Math.random() * palette.length) | 0], drag: 1.6, rest: false,
        });
      }
    };
    emit(nGrass, PALETTES.grass, 4 + power * 5, 2.5 + power * 2.5, 0.035, 3.2, 1.6);
    emit(nDirt, PALETTES.dirt, 3 + power * 4, 2 + power * 2, 0.045, 2.2, 1.6);
    if (nSand) emit(nSand, pal, 3.5 + power * 3, 3.5 + power * 2.5, 0.03, 4.5, 1.3);
  }

  // ---- divot marks (scars in the turf)
  const scarMat = new THREE.MeshLambertMaterial({ color: 0x5a3e24, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const scarGeo = new THREE.CircleGeometry(1, 18);
  const scars = [];
  function divotMark(pos, dir, size = 1) {
    const m = new THREE.Mesh(scarGeo, scarMat);
    m.rotation.order = 'YXZ';
    m.rotation.set(-Math.PI / 2, Math.atan2(dir.x, dir.z), 0);
    m.scale.set(0.06 * size, 0.16 * size, 1);
    m.position.set(pos.x + dir.x * 0.1, pos.y + 0.02, pos.z + dir.z * 0.1);
    m.renderOrder = 2;
    group.add(m);
    scars.push(m);
    if (scars.length > 12) group.remove(scars.shift());
  }

  // ---- beaver tail: a flat slab of turf that flips out ahead of the ball
  const tails = [];
  const tailShape = new THREE.Shape();
  tailShape.moveTo(-0.05, 0);
  tailShape.quadraticCurveTo(-0.075, 0.16, -0.045, 0.3);
  tailShape.quadraticCurveTo(0, 0.36, 0.045, 0.3);
  tailShape.quadraticCurveTo(0.075, 0.16, 0.05, 0);
  tailShape.lineTo(-0.05, 0);
  const tailTop = new THREE.ExtrudeGeometry(tailShape, { depth: 0.012, bevelEnabled: false, curveSegments: 8 });
  const tailDirt = new THREE.ExtrudeGeometry(tailShape, { depth: 0.022, bevelEnabled: false, curveSegments: 8 });
  tailTop.rotateX(-Math.PI / 2); tailTop.translate(0, 0.022, 0);
  tailDirt.rotateX(-Math.PI / 2);
  const grassMat = new THREE.MeshLambertMaterial({ color: 0x6cbf47 });
  const dirtMat = new THREE.MeshLambertMaterial({ color: 0x6b4a2b });
  function beaverTail(pos, dir, power) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(tailDirt, dirtMat), new THREE.Mesh(tailTop, grassMat));
    g.scale.setScalar(1.25);
    g.position.set(pos.x + dir.x * 0.08, pos.y + 0.02, pos.z + dir.z * 0.08);
    g.rotation.y = Math.atan2(-dir.x, -dir.z);
    group.add(g);
    const sp = 5 + power * 3.5;
    // A few clippings follow it.
    tails.push({
      g, vx: dir.x * sp + (Math.random() - 0.5) * 0.6, vy: 3.6 + power * 1.4, vz: dir.z * sp + (Math.random() - 0.5) * 0.6,
      spin: 9 + Math.random() * 5, roll: (Math.random() - 0.5) * 4, age: 0, landed: false, axis: new THREE.Vector3(dir.z, 0, -dir.x).normalize(),
    });
    if (tails.length > 3) { group.remove(tails[0].g); tails.shift(); }
  }

  const _ax = new THREE.Vector3(), _q = new THREE.Quaternion();
  function update(dt) {
    // Particles.
    let n = 0;
    for (let i = parts.length - 1; i >= 0; i--) {
      const o = parts[i];
      o.age += dt;
      if (o.age > o.life + 0.8) { parts.splice(i, 1); continue; }
      if (!o.rest) {
        const k = Math.exp(-o.drag * dt);
        o.vx *= k; o.vz *= k; o.vy = o.vy * k - GRAV * dt;
        o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt;
        o.rx += o.wx * dt; o.ry += o.wy * dt; o.rz += o.wz * dt;
        const gy = hole.height(o.x, o.z) + 0.01;
        if (o.y < gy) { o.y = gy; o.rest = true; }
      }
    }
    for (const o of parts) {
      const fade = o.age > o.life ? Math.max(0, 1 - (o.age - o.life) / 0.8) : 1;
      p.set(o.x, o.y, o.z);
      q.setFromEuler(e.set(o.rx, o.ry, o.rz));
      sc.setScalar(o.s * fade);
      m4.compose(p, q, sc);
      inst.setMatrixAt(n, m4);
      inst.setColorAt(n, col.setHex(o.color));
      n++;
    }
    inst.count = n;
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

    // Beaver tails: tumble through the air end over end, then settle.
    for (const t of tails) {
      t.age += dt;
      if (t.landed) continue;
      t.vy -= GRAV * dt;
      t.g.position.x += t.vx * dt; t.g.position.y += t.vy * dt; t.g.position.z += t.vz * dt;
      _q.setFromAxisAngle(t.axis, t.spin * dt);
      t.g.quaternion.premultiply(_q);
      _q.setFromAxisAngle(_ax.set(0, 1, 0), t.roll * dt);
      t.g.quaternion.premultiply(_q);
      const gy = hole.height(t.g.position.x, t.g.position.z);
      if (t.g.position.y < gy + 0.02 && t.vy < 0) {
        if (Math.abs(t.vy) > 2 && t.age < 2) {
          t.vy = -t.vy * 0.25; t.vx *= 0.4; t.vz *= 0.4; t.spin *= 0.3;
        } else {
          t.landed = true;
          t.g.position.y = gy + 0.02;
          // Land grass side up most of the time, like a real divot flipping over.
          const yaw = Math.atan2(t.vx, t.vz);
          t.g.quaternion.setFromEuler(new THREE.Euler(0, yaw + (Math.random() - 0.5) * 0.8, 0));
        }
      }
    }
  }

  function clear() {
    parts.length = 0;
    for (const t of tails) group.remove(t.g);
    tails.length = 0;
    for (const s of scars) group.remove(s);
    scars.length = 0;
    inst.count = 0;
  }

  function dispose() {
    clear();
    parent.remove(group);
    geo.dispose(); mat.dispose(); scarGeo.dispose(); scarMat.dispose();
    tailTop.dispose(); tailDirt.dispose(); grassMat.dispose(); dirtMat.dispose();
  }

  return { impact, beaverTail, divotMark, update, clear, dispose, setHole(h) { hole = h; clear(); } };
}
