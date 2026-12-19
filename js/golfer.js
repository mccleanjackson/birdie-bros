// The golfer: a friendly, cleanly stylised sports character built the way a game character
// is built: ONE continuous skinned body (a subdivision-surface mesh on a 22-bone skeleton)
// with a rigid head, hands and shoes riding on their bones.
//
// Body frame (meters, before scaling to yards): the golfer faces +z toward the ball,
// the target is +x (their left: a right-handed golfer), feet stand on y = 0.
//
// How it fits together:
//  * Body mesh: a low-poly "cage" of rings round the torso, arms and legs, joined with real
//    shoulder and crotch topology, smoothed twice with Catmull-Clark subdivision. Skin
//    weights are authored on the cage and subdivided with it, so every joint (waist,
//    shoulders, hips, elbows, knees, wrists, ankles, neck) blends smoothly. There are no
//    separate parts that can open up, crease or float.
//  * Clothing: material zones of that one mesh (hips, belt, shirt, collar, neck, sleeve,
//    arm, thigh, shin, sock) plus two blend shapes (long trousers, long sleeves).
//  * Swing: the club hangs on a swing rig (pivot at the shoulder centre, oriented to the
//    swing plane). Rotating the pivot moves the clubhead on a circle through the address
//    spot, so at impact the face sits just behind the ball, never inside it. Both hands
//    are locked to the grip in a proper overlapping grip and the arms reach them with
//    two-bone IK; forearm roll is spread over a twist bone. The body pose (hips, spine,
//    knees, feet) follows from the swing angle and phase; spine twist is spread over the
//    pelvis, two spine bones and the chest so the torso stays on the hips all the way.
//
// Costume hooks (see applyCostume and the `rig` object returned by createGolfer):
//    rig.setZones(material | { zone: material })   dress body zones (ZONES below)
//    rig.setMorph('trousers' | 'sleeves', 0..1)     long legs / long sleeves
//    rig.slots.hat / face / back / tail / leadHand / trailHand / head  (Object3D slots)
//    rig.mats.head.map                              mask texture over the head (face.js layout)
//                                                   (face.js maskTexture paints one: base colour, web lines, lens eyes)
//    rig.WP / rig.recompute()                       lab tuning only (elbow pole weights, posture)
//    rig.setHands(material | null)                  gloves over both hands (null = normal)
//    uv1 (texture.channel = 1) is a whole-body atlas: torso x 0-0.5 / y 0.4-1 (u round the
//    body from the chest, v up), lead arm x 0.5-0.75 / y 0.5-1, trail arm x 0.75-1 /
//    y 0.5-1 (shoulder at top), lead leg x 0.5-0.75 / y 0-0.5, trail leg x 0.75-1 / y 0-0.5
//    (hip at top). uv (channel 0) is per region, scaled for tiling fabric patterns.
import * as THREE from 'three';
import { SHIRTS, PANTS, HATS, HAT_COLORS, SKINS, SHOES, GLASSES, HAIR_COLORS, COSTUMES } from './data.js';
import { patternTexture, shirtTexture } from './patterns.js';
import { faceTexture, shapeHead, headPoint, facePoint, pushOffHead, noseGeometry, hatLat, FACE, maskTexture, grumpFaceTexture } from './face.js';
import { ART, suitAtlas, tileTexture, capeTexture } from './costumes.js';
import { clamp, lerp, smoothstep } from './util.js';

const M2Y = 1.0936;                 // model is authored in meters, world is yards
export const BALL_R = 0.03 / M2Y;   // radius the ball is drawn at near the golfer (model units)
const HEAD_SCALE = 1.15;            // cartoon clubheads are a bit oversized, like the ball

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const Q = () => new THREE.Quaternion();

// ------------------------------------------------------------------ club specs
// len: hosel to butt (m), lie (deg), loft (deg). Lengths suit the golfer's height.
const CLUB_SPECS = {
  DR: { kind: 'driver', len: 0.86, lie: 52, loft: 10.5 },
  '3W': { kind: 'wood', len: 0.83, lie: 53.5, loft: 15, size: 1 },
  '5W': { kind: 'wood', len: 0.81, lie: 54.5, loft: 18, size: 0.93 },
  '4H': { kind: 'hybrid', len: 0.785, lie: 56, loft: 22 },
  '5I': { kind: 'iron', len: 0.765, lie: 57.5, loft: 26 },
  '6I': { kind: 'iron', len: 0.755, lie: 58.5, loft: 30 },
  '7I': { kind: 'iron', len: 0.745, lie: 59.5, loft: 34 },
  '8I': { kind: 'iron', len: 0.735, lie: 60.5, loft: 38 },
  '9I': { kind: 'iron', len: 0.725, lie: 61, loft: 42 },
  PW: { kind: 'wedge', len: 0.72, lie: 61.5, loft: 46 },
  GW: { kind: 'wedge', len: 0.715, lie: 61.5, loft: 50 },
  SW: { kind: 'wedge', len: 0.71, lie: 61.5, loft: 56 },
  LW: { kind: 'wedge', len: 0.71, lie: 61.5, loft: 60 },
  PT: { kind: 'putter', len: 0.72, lie: 70, loft: 3 },
};
const GRIP_LEN = 0.26, GRIP_R = 0.0126;

// ------------------------------------------------------------------ materials
function cloth(color) { return new THREE.MeshStandardMaterial({ color, roughness: 0.82, metalness: 0 }); }
function skinMat(color) { return new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0 }); }
function metal(color, shininess = 90) { return new THREE.MeshPhongMaterial({ color, shininess, specular: 0xffffff }); }
function plastic(color, shininess = 40) { return new THREE.MeshPhongMaterial({ color, shininess, specular: 0x555555 }); }

const _dir = V(), _p = V();
/** Two-bone IK: middle joint E for a chain S -> W, bending toward `pole`. Returns stretch. */
function solveIK(S, W, l1, l2, pole, E) {
  _dir.subVectors(W, S);
  let dist = _dir.length();
  _dir.multiplyScalar(1 / (dist || 1));
  // Soft IK: as the target nears full reach the solved distance eases toward the limb
  // length instead of snapping straight, and the bones stretch a touch to make up the rest.
  // No elbow/knee "lock" pop, no visible stretch.
  const D = l1 + l2, soft = 0.05 * D, ds = D - soft;
  const solved = dist > ds ? ds + soft * (1 - Math.exp(-(dist - ds) / soft)) : dist;
  const s = dist > ds ? dist / solved : 1;
  const L1 = l1 * s, L2 = l2 * s;
  dist = Math.max(dist, Math.abs(L1 - L2) + 1e-4);
  const a = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _p.copy(pole).addScaledVector(_dir, -pole.dot(_dir));
  if (_p.lengthSq() < 1e-8) _p.set(0, -1, 0);
  _p.normalize();
  E.copy(S).addScaledVector(_dir, a).addScaledVector(_p, h);
  return s;
}

const _bm = new THREE.Matrix4();
/** Quaternion for a limb frame: Y along `dir`, X the hinge axis (dir x pole), Z = X x Y. */
function limbQuat(dir, pole, out, X = V()) {
  const p = _p.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (p.lengthSq() < 1e-8) p.set(0, 0, 1).addScaledVector(dir, -dir.z);
  p.normalize();
  X.crossVectors(dir, p).normalize();
  const Z = V().crossVectors(X, dir);
  return out.setFromRotationMatrix(_bm.makeBasis(X, dir, Z));
}
/** Quaternion from a Y axis and a hinge X (X re-orthogonalised against Y). */
function quatYX(Y, X, out) {
  const x = V().copy(X).addScaledVector(Y, -X.dot(Y)).normalize();
  const z = V().crossVectors(x, Y);
  return out.setFromRotationMatrix(_bm.makeBasis(x, Y, z));
}

// ------------------------------------------------------------------ clubs
/**
 * Build a club in head frame: origin on the ground at the leading edge under the sweet
 * spot, +x is the face normal (toward the target), +z points to the toe, +y is up.
 * Returns the group plus the points the rig needs (grip points, ball contact offset).
 */
function buildClub(id) {
  const spec = CLUB_SPECS[id] || CLUB_SPECS['7I'];
  const kind = spec.kind;
  const S = HEAD_SCALE;
  const group = new THREE.Group();
  const head = new THREE.Group();
  head.scale.setScalar(S);
  group.add(head);

  const chrome = metal(0xd5dbe2, 110);
  const satin = metal(0xaab2bc, 50);
  const black = plastic(0x1d2026, 60);
  const dark = plastic(0x30343c, 30);
  const accent = plastic(kind === 'driver' ? 0xe53935 : kind === 'putter' ? 0x1e88e5 : 0xffb300, 60);
  const loft = spec.loft * Math.PI / 180;
  let hosel;  // top of the hosel in head-frame units (before HEAD_SCALE)

  if (kind === 'driver' || kind === 'wood' || kind === 'hybrid') {
    // Rounded "pear" head: an ellipsoid with a flattened face and sole.
    const dims = kind === 'driver' ? { d: 0.105, l: 0.118, h: 0.058 }
      : kind === 'wood' ? { d: 0.078 * spec.size, l: 0.1 * spec.size, h: 0.04 * spec.size }
        : { d: 0.058, l: 0.092, h: 0.038 };
    const geo = new THREE.SphereGeometry(1, 36, 22);
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const crown = new THREE.Color(kind === 'driver' ? 0x23262d : kind === 'wood' ? 0x1f3a5c : 0x2d3138);
    const sole = new THREE.Color(0xb9c1ca), face = new THREE.Color(0x3a3f47), edge = new THREE.Color(0xe9edf1);
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      // Pear shape: wider toward the toe and the back, narrow at the heel.
      const toeBias = 1 + 0.12 * z;
      let X = -(x * 0.5 + 0.5) * dims.d * (0.9 + 0.1 * toeBias);      // face at x = 0, body behind
      let Y = (y * 0.5 + 0.5) * dims.h;
      let Z = z * dims.l * 0.5 * (x > 0 ? 1 : 0.92 + 0.08 * (1 - x * x));
      let c = crown;
      if (x > 0.72) { X = 0; c = face; }                               // flat face
      else if (x > 0.6) c = edge;                                       // polished face edge
      if (y < -0.62) { Y = 0.19 * dims.h; c = sole; }                   // flat sole
      else if (y < -0.1) c = sole;
      pos.setXYZ(i, X, Y, Z);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    // Lift the flattened sole so it sits on the ground.
    geo.translate(0, -0.19 * dims.h, 0);
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const body = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: 0x666666 }));
    head.add(body);
    // Face grooves (score lines) and an alignment mark on the crown.
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Mesh(new THREE.BoxGeometry(0.0012, 0.0012, dims.l * 0.45), black);
      g.position.set(0.0006, dims.h * (0.32 + i * 0.13), 0);
      head.add(g);
    }
    const mark = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.0016, 0.0035), metal(0xffffff, 30));
    mark.position.set(-0.012, dims.h * 0.99, 0);
    head.add(mark);
    if (kind === 'driver') {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.002, 0.004), accent);
      stripe.position.set(-dims.d * 0.75, dims.h * 0.86, 0);
      head.add(stripe);
    }
    hosel = V(-0.012, dims.h * 0.82, -dims.l * 0.5 + 0.004);
    const hos = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.009, dims.h * 0.6, 14), black);
    hos.position.set(hosel.x, hosel.y - dims.h * 0.3, hosel.z);
    head.add(hos);
  } else if (kind === 'iron' || kind === 'wedge') {
    // Blade outline in the face plane (z: heel -> toe, y: up), extruded backwards.
    const wedge = kind === 'wedge';
    const L = wedge ? 0.08 : 0.077, H = wedge ? 0.05 : 0.046, toeH = wedge ? 0.056 : 0.05;
    const sh = new THREE.Shape();
    sh.moveTo(-0.004, 0.002);
    sh.lineTo(L - 0.012, 0);
    sh.quadraticCurveTo(L + 0.004, 0.004, L + 0.003, toeH * 0.5);
    sh.quadraticCurveTo(L + 0.001, toeH, L - 0.016, toeH * 0.98);
    sh.lineTo(0.008, H * 0.62);
    sh.quadraticCurveTo(-0.004, H * 0.55, -0.006, H * 0.35);
    sh.lineTo(-0.004, 0.002);
    const depth = wedge ? 0.018 : 0.02;
    const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0018, bevelSegments: 2, curveSegments: 10 });
    // Shape is in (x=z_heel_toe, y). Map: shape x -> head z, extrude z -> head -x.
    geo.rotateY(-Math.PI / 2);
    geo.translate(0, 0, -L * 0.42);
    const blade = new THREE.Mesh(geo, chrome);
    head.add(blade);
    // Cavity back badge and sole.
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.003, H * 0.36, L * 0.48), wedge ? satin : dark);
    badge.position.set(-depth - 0.0025, H * 0.42, L * 0.08);
    head.add(badge);
    const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.0035, 14), accent);
    dot.rotation.z = Math.PI / 2;
    dot.position.set(-depth - 0.004, H * 0.42, L * 0.08);
    head.add(dot);
    const soleG = new THREE.Mesh(new THREE.BoxGeometry(depth + 0.008, 0.006, L * 0.86), satin);
    soleG.position.set(-(depth + 0.008) / 2 + 0.002, 0.003, L * 0.02);
    head.add(soleG);
    // Face grooves.
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Mesh(new THREE.BoxGeometry(0.0012, 0.0011, L * 0.62), dark);
      g.position.set(0.0012, 0.008 + i * 0.0048, L * 0.06);
      head.add(g);
    }
    hosel = V(-0.008, 0.07, -L * 0.42 - 0.006);
    const hos = new THREE.Mesh(new THREE.CylinderGeometry(0.0068, 0.0085, 0.07, 14), chrome);
    hos.position.set(hosel.x, 0.035, hosel.z);
    head.add(hos);
  } else {
    // Mallet putter: rounded back, sight line, plumber's-neck hosel.
    const sh = new THREE.Shape();
    const W = 0.1, D = 0.07;
    sh.moveTo(-W / 2, 0);
    sh.lineTo(W / 2, 0);
    sh.quadraticCurveTo(W / 2 + 0.004, -D * 0.7, W * 0.2, -D);
    sh.lineTo(-W * 0.2, -D);
    sh.quadraticCurveTo(-W / 2 - 0.004, -D * 0.7, -W / 2, 0);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 3, curveSegments: 14 });
    // Shape x -> head z (toe), shape y -> head x (the rounded back, y < 0, ends up behind the
    // face at x < 0, away from the ball), extrude -> up. Two plain rotations: no mirroring,
    // so the faces keep their outward winding.
    geo.rotateX(-Math.PI / 2);   // shape y -> -z, extrude z -> +y
    geo.rotateY(-Math.PI / 2);   // -z -> -x: the back sits behind the face
    const body = new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ color: 0x2a2e36, shininess: 70, specular: 0x888888 }));
    body.position.y = 0.003;
    head.add(body);
    const faceInsert = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.018, W * 0.8), satin);
    faceInsert.position.set(0.0015, 0.014, 0);
    head.add(faceInsert);
    const line = new THREE.Mesh(new THREE.BoxGeometry(D * 0.85, 0.0015, 0.004), metal(0xffffff, 20));
    line.position.set(-D * 0.45, 0.0285, 0);
    head.add(line);
    for (const z of [-0.022, 0.022]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.0016, 0.004), accent);
      wing.position.set(-D * 0.85, 0.0285, z);
      head.add(wing);
    }
    // Plumber's neck: up, then across to the shaft.
    const n1 = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.03, 10), chrome);
    n1.position.set(-0.008, 0.04, -0.018);
    const n2 = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.02, 10), chrome);
    n2.rotation.x = Math.PI / 2;
    n2.position.set(-0.008, 0.055, -0.026);
    head.add(n1, n2);
    hosel = V(-0.008, 0.058, -0.036);
  }

  // Loft: tip the head back about its leading edge (heel-toe axis).
  head.rotation.z = kind === 'putter' ? 0 : loft * 0.6;
  head.updateMatrix();
  const hoselTop = hosel.clone().applyMatrix4(head.matrix);

  // Shaft rises from the hosel toward the golfer (-z) at the lie angle, leaning slightly forward.
  const lie = spec.lie * Math.PI / 180;
  const lean = kind === 'driver' ? -0.02 : kind === 'putter' ? 0.06 : 0.1;
  const u = V(lean, Math.sin(lie), -Math.cos(lie)).normalize();
  const gripEnd = hoselTop.clone().addScaledVector(u, spec.len);

  const graphite = kind === 'driver' || kind === 'wood' || kind === 'hybrid';
  const shaftMat = graphite ? plastic(kind === 'driver' ? 0x262a31 : 0x34495e, 70) : metal(0xc9d0d8, 120);
  const shaftLen = spec.len - GRIP_LEN;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0042, shaftLen, 12), shaftMat);
  shaft.position.copy(hoselTop).addScaledVector(u, shaftLen / 2);
  shaft.quaternion.setFromUnitVectors(UP, u);
  group.add(shaft);
  if (graphite) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0059, 0.0055, 0.05, 12), accent);
    band.position.copy(hoselTop).addScaledVector(u, shaftLen * 0.62);
    band.quaternion.copy(shaft.quaternion);
    group.add(band);
  }
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0078, 0.024, 12), black);
  ferrule.position.copy(hoselTop).addScaledVector(u, 0.012);
  ferrule.quaternion.copy(shaft.quaternion);
  group.add(ferrule);
  const gripMat = plastic(kind === 'putter' ? 0x1565c0 : 0x202227, 10);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(GRIP_R + 0.0004, GRIP_R - 0.0016, GRIP_LEN, 16), gripMat);
  grip.position.copy(gripEnd).addScaledVector(u, -GRIP_LEN / 2);
  grip.quaternion.copy(shaft.quaternion);
  group.add(grip);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(GRIP_R + 0.0004, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), gripMat);
  cap.position.copy(gripEnd);
  cap.quaternion.copy(shaft.quaternion);
  group.add(cap);

  // Where the ball centre sits at address (head frame): just touching the lofted face.
  const effLoft = kind === 'putter' ? 0.05 : Math.min(loft * 0.6, 0.6);
  const ballX = BALL_R * (1 - Math.sin(effLoft)) / Math.cos(effLoft) + 0.004;
  const ball = V(ballX, BALL_R, 0);

  return {
    group, kind, u, gripEnd,
    leadGrip: gripEnd.clone().addScaledVector(u, -LEAD_GRIP),
    trailGrip: gripEnd.clone().addScaledVector(u, -TRAIL_GRIP),
    ball,
    face: V(0, BALL_R, 0),
  };
}

// ------------------------------------------------------------------ body proportions
// An adult golfer about 1.66 m tall (about 5.5 heads: a touch of cartoon in the head and
// hands, everything else in believable proportion). Rest-pose landmarks are written in
// meters for a 1.73 m figure and scaled by BS; the head keeps its own size.
const BS = 0.96;
const p3 = (x, y, z) => V(x * BS, y * BS, z * BS);
const HR = 0.15;                     // head radius
const HEAD_OFF = V(0, 0.118, 0.026); // head centre from the head bone (top of the neck)
const HS = 1.06;                     // hand size
const LEAD_GRIP = 0.056, TRAIL_GRIP = 0.138;   // hand centres down the grip from the butt (m)
/** 0..1 -> 0..1, leaving fast and settling gently (pow 1 = smoothstep-like ease in-out). */
const easeOut = (t, p) => (p === 1 ? t * t * (3 - 2 * t) : 1 - (1 - t) ** p);
// The full-swing shape (radians / meters). See createGolfer's backPose / followPose / bodyAt.
const SW = {
  topAt: 2.6,   // club angle of a full backswing
  top: { turn: -1.66, hip: -0.74, tilt: 0.02, side: 0.05, shift: -0.02, dy: -0.004, knee: 0.55, roll: -0.03 },
  imp: { turn: 0.25, hip: 0.68, tilt: 0, side: 0.1, shift: 0.055, dy: 0.004, knee: -0.05, roll: 0.06, heel: 0.12 },
  fin: { turn: 1.75, hip: 1.5, tilt: 0.1, side: 0.02, shift: 0.1, dy: 0.014, knee: -0.25, roll: 0.02, upFrom: 0.9, upTo: 2.3, turnTo: 2.4, hipTo: 2.0, turnPow: 2.5 },
  hipLead: 0.72, shLag: 1.6, squat: 0.022, extW: 1, extR: [1.04, 1.03], extEnd: [1.2, 2.0],
  // Clavicles [lead, trail]: the lead shoulder sits back and up, the trail one comes down and
  // forward, so the lead arm hangs nearly straight at address and through impact and the
  // trail arm softly bent (it was the other way round: a bent lead elbow, a stretched trail arm).
  clav: [-0.25, 0.5], clavPutt: [-0.3, 0.4],   // putting [lead, trail]: both elbows bent alike (~35-40 deg)
  // Hands ahead at impact: the swing centre moves this far toward the target at impact and
  // the arms / wrists are solved so the clubface still meets the ball (shaft leaning forward).
  press: { driver: 0.03, wood: 0.04, hybrid: 0.05, iron: 0.065, wedge: 0.07, putter: 0 },
  lag: { driver: -0.04, wood: -0.06, hybrid: -0.08, iron: -0.12, wedge: -0.13, putter: 0 },
  pelOrder: 'ZXY', puttRock: 1.0,
  yawTop: -0.22, yawFin: 1.0, yawFinOn: [0.3, 2.4], watch: [0.9, 2.1], tiltTop: 0.3, tiltFin: 0, hinge: 2.05, hingeOn: [0.55, 2.35], armK: 0.02, rehinge: 1.8,
};

const REST = {
  pelvis: p3(0, 0.905, -0.01), spine1: p3(0, 0.99, -0.02), spine2: p3(0, 1.075, -0.026),
  chest: p3(0, 1.165, -0.03), neck: p3(0, 1.36, -0.026), head: p3(0, 1.44, -0.014),
  clav: p3(0.026, 1.318, 0.0), shoulder: p3(0.172, 1.284, -0.028),
  hip: p3(0.087, 0.81, 0.0), knee: p3(0.093, 0.44, 0.014), ankle: p3(0.095, 0.075, 0.0),
};
const ARM_DIR = V(0.707, -0.707, 0).normalize();   // lead (left) arm in the rest A-pose
const UPPER_ARM = 0.285 * BS, FOREARM = 0.25 * BS;
const THIGH = REST.hip.distanceTo(REST.knee), SHIN = REST.knee.distanceTo(REST.ankle);
const SHOE_ANKLE = p3(0, 0.078, -0.19);             // ankle joint relative to the toe
const mx = (v) => V(-v.x, v.y, v.z);                // mirror to the trail (right) side

// Skeleton. L = lead (left, +x), R = trail (right, -x).
const BN = ['pelvis', 'spine1', 'spine2', 'chest', 'neck', 'head',
  'clavL', 'uarmL', 'farmL', 'twistL', 'handL', 'clavR', 'uarmR', 'farmR', 'twistR', 'handR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const BI = Object.fromEntries(BN.map((n, i) => [n, i]));
const NB = BN.length;

/** Rest pose: body-space position and orientation of every bone. */
const REST_BONES = (() => {
  const out = {};
  const id = Q();
  for (const n of ['pelvis', 'spine1', 'spine2', 'chest', 'neck', 'head']) out[n] = { p: REST[n].clone(), q: id.clone() };
  for (const S of ['L', 'R']) {
    const m = S === 'L' ? (v) => v.clone() : mx;
    const d = m(ARM_DIR), sh = m(REST.shoulder);
    out['clav' + S] = { p: m(REST.clav), q: id.clone() };
    const X = V();
    const qa = limbQuat(d, V(0, 0, -1), Q(), X);
    out['uarm' + S] = { p: sh, q: qa };
    out['farm' + S] = { p: sh.clone().addScaledVector(d, UPPER_ARM), q: qa.clone() };
    out['twist' + S] = { p: out['farm' + S].p.clone(), q: qa.clone() };
    // Hand: continues the forearm, palm facing the thigh (back of the hand outward).
    const Y = d.clone(), Zl = S === 'L' ? X.clone() : X.clone().negate();
    const qh = Q().setFromRotationMatrix(_bm.makeBasis(V().crossVectors(Y, Zl), Y, Zl));
    out['hand' + S] = { p: sh.clone().addScaledVector(d, UPPER_ARM + FOREARM), q: qh };
    const hip = m(REST.hip), knee = m(REST.knee), ank = m(REST.ankle);
    const qt = limbQuat(knee.clone().sub(hip).normalize(), V(0, 0, 1), Q());
    out['thigh' + S] = { p: hip, q: qt };
    out['shin' + S] = { p: knee, q: limbQuat(ank.clone().sub(knee).normalize(), V(0, 0, 1), Q()) };
    out['foot' + S] = { p: ank, q: id.clone() };
  }
  return BN.map((n) => out[n]);
})();
// Hand orientation relative to its forearm at rest (for spreading forearm roll).
const REL0 = ['L', 'R'].map((S) => REST_BONES[BI['farm' + S]].q.clone().invert().multiply(REST_BONES[BI['hand' + S]].q));
const REL0_INV = REL0.map((q) => q.clone().invert());

// ------------------------------------------------------------------ subdivision
const ekey = (a, b) => (a < b ? a * 1048576 + b : b * 1048576 + a);
/** One Catmull-Clark step over all per-vertex channels (positions, weights, params). */
function subdivide({ nV, D, data, faces, fdata }) {
  const nF = faces.length;
  const fp = new Float64Array(nF * D);
  for (let f = 0; f < nF; f++) {
    const fv = faces[f], k = fv.length, o = f * D;
    for (const v of fv) for (let d = 0; d < D; d++) fp[o + d] += data[v * D + d] / k;
  }
  const emap = new Map(), E = [];
  const fedges = faces.map((fv, f) => fv.map((a, i) => {
    const b = fv[(i + 1) % fv.length], k = ekey(a, b);
    let e = emap.get(k);
    if (e === undefined) { e = E.length; emap.set(k, e); E.push({ a, b, f: [] }); }
    E[e].f.push(f);
    return e;
  }));
  const nE = E.length, ep = new Float64Array(nE * D);
  for (let e = 0; e < nE; e++) {
    const { a, b, f } = E[e], o = e * D;
    if (f.length === 2) for (let d = 0; d < D; d++) ep[o + d] = (data[a * D + d] + data[b * D + d] + fp[f[0] * D + d] + fp[f[1] * D + d]) / 4;
    else for (let d = 0; d < D; d++) ep[o + d] = (data[a * D + d] + data[b * D + d]) / 2;
  }
  const vF = Array.from({ length: nV }, () => []), vE = Array.from({ length: nV }, () => []);
  faces.forEach((fv, f) => fv.forEach((v) => vF[v].push(f)));
  E.forEach((e, i) => { vE[e.a].push(i); vE[e.b].push(i); });
  const vp = new Float64Array(nV * D);
  for (let v = 0; v < nV; v++) {
    const o = v * D;
    const bnd = vE[v].filter((e) => E[e].f.length < 2);
    if (bnd.length >= 2) {
      const n1 = E[bnd[0]].a === v ? E[bnd[0]].b : E[bnd[0]].a, n2 = E[bnd[1]].a === v ? E[bnd[1]].b : E[bnd[1]].a;
      for (let d = 0; d < D; d++) vp[o + d] = 0.75 * data[o + d] + 0.125 * (data[n1 * D + d] + data[n2 * D + d]);
    } else if (!vF[v].length) {
      for (let d = 0; d < D; d++) vp[o + d] = data[o + d];
    } else {
      const n = vF[v].length, ne = vE[v].length;
      for (let d = 0; d < D; d++) {
        let q = 0, r = 0;
        for (const f of vF[v]) q += fp[f * D + d];
        for (const e of vE[v]) r += (data[E[e].a * D + d] + data[E[e].b * D + d]) / 2;
        vp[o + d] = (q / n + 2 * (r / ne) + (n - 3) * data[o + d]) / n;
      }
    }
  }
  const out = new Float64Array((nV + nE + nF) * D);
  out.set(vp, 0); out.set(ep, nV * D); out.set(fp, (nV + nE) * D);
  const nf = [], nfd = [];
  faces.forEach((fv, f) => {
    const k = fv.length;
    for (let i = 0; i < k; i++) {
      nf.push([fv[i], nV + fedges[f][i], nV + nE + f, nV + fedges[f][(i + k - 1) % k]]);
      nfd.push(fdata[f]);
    }
  });
  return { nV: nV + nE + nF, D, data: out, faces: nf, fdata: nfd };
}

/** Make every face wind the same way as its neighbours, then outward. */
function orientFaces(m) {
  const { faces, data, D } = m;
  const ef = new Map();
  faces.forEach((fv, f) => fv.forEach((a, i) => {
    const k = ekey(a, fv[(i + 1) % fv.length]);
    if (!ef.has(k)) ef.set(k, []);
    ef.get(k).push(f);
  }));
  const done = new Uint8Array(faces.length);
  for (let s = 0; s < faces.length; s++) {
    if (done[s]) continue;
    done[s] = 1;
    const stack = [s];
    while (stack.length) {
      const f = stack.pop(), fv = faces[f];
      fv.forEach((a, i) => {
        const b = fv[(i + 1) % fv.length];
        for (const g of ef.get(ekey(a, b))) {
          if (done[g]) continue;
          const gv = faces[g], k = gv.length;
          for (let j = 0; j < k; j++) if (gv[j] === a && gv[(j + 1) % k] === b) { gv.reverse(); break; }
          done[g] = 1;
          stack.push(g);
        }
      });
    }
  }
  let vol = 0;
  const P = (i) => [data[i * D], data[i * D + 1] - 1, data[i * D + 2]];
  for (const fv of faces) {
    const a = P(fv[0]);
    for (let i = 1; i + 1 < fv.length; i++) {
      const b = P(fv[i]), c = P(fv[i + 1]);
      vol += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
  }
  if (vol < 0) faces.forEach((fv) => fv.reverse());
}

// ------------------------------------------------------------------ body cage
// Vertex channels: rest position, trousers position, long-sleeve position, bone weights,
// torso ring index, limb ring index.
const C_TR = 3, C_SL = 6, C_W = 9, C_RT = 9 + NB, C_RL = 10 + NB, CD = 11 + NB;
// Regions: 0 torso, 1 lead arm, 2 trail arm, 3 lead leg, 4 trail leg.
export const ZONES = ['hips', 'belt', 'shirt', 'collar', 'neck', 'sleeve', 'arm', 'thigh', 'shin', 'sock'];
const Z = Object.fromEntries(ZONES.map((n, i) => [n, i]));

// Torso rings (12 round, i = 0 chest centre, 3 lead side, 6 back, 9 trail side):
// y, centre z, half width, front depth, back depth, squareness.
const TORSO = [
  [0.80, -0.005, 0.150, 0.088, 0.100, 2.2],   // 0 crotch (legs split here)
  [0.885, -0.012, 0.166, 0.096, 0.116, 2.5],  // 1 hips / seat
  [0.953, -0.01, 0.157, 0.098, 0.100, 2.5],   // 2 belt bottom
  [0.99, -0.01, 0.152, 0.098, 0.094, 2.5],    // 3 belt top
  [1.065, -0.012, 0.147, 0.100, 0.088, 2.4],  // 4 waist
  [1.15, -0.016, 0.160, 0.098, 0.095, 2.25],   // 5 armpits
  [1.23, -0.02, 0.170, 0.102, 0.098, 2.4],    // 6 chest (side vertex replaced by the arm)
  [1.30, -0.024, 0.160, 0.082, 0.090, 2.6],   // 7 shoulder tops
  [1.352, -0.022, 0.071, 0.066, 0.068, 2.0],  // 8 collar base
  [1.384, -0.02, 0.067, 0.063, 0.066, 2.0],   // 9 collar top
  [1.381, -0.02, 0.054, 0.051, 0.055, 2.0],   // 10 neck (inside the collar)
  [1.45, -0.01, 0.05, 0.049, 0.051, 2.0],     // 11 top of the neck
  [1.52, -0.002, 0.044, 0.044, 0.044, 2.0],   // 12 inside the head
];
// Arm rings along the arm from the shoulder joint: distance, radius (up / forward),
// long-sleeve radius, bone weights. Shaped like a real arm (a fuller upper arm, a narrower
// elbow, the forearm muscle just below it tapering to a slim wrist), and each joint bends in a
// short span: the rings either side of the elbow and wrist follow one bone only, so the arm
// folds at the joint instead of curving along its whole length like a hose.
const ARM = [
  [0.03, 0.056, 0.054, 0, 0, { uarm: 0.65, clav: 0.2, chest: 0.15 }],
  [0.13, 0.050, 0.050, 0.047, 0.047, { uarm: 1 }],       // sleeve hem
  [0.137, 0.044, 0.046, 0.046, 0.046, { uarm: 1 }],      // hem turns in to the arm
  [0.195, 0.044, 0.047, 0.045, 0.047, { uarm: 1 }],      // biceps
  [0.255, 0.038, 0.040, 0.041, 0.043, { uarm: 1 }],      // above the elbow
  [0.285, 0.036, 0.038, 0.040, 0.041, { uarm: 0.5, farm: 0.5 }],   // elbow
  [0.312, 0.040, 0.042, 0.042, 0.044, { farm: 1 }],      // forearm muscle
  [0.37, 0.038, 0.039, 0.040, 0.041, { farm: 0.85, twist: 0.15 }],
  [0.45, 0.030, 0.033, 0.034, 0.036, { farm: 0.3, twist: 0.7 }],
  [0.508, 0.023, 0.029, 0.026, 0.032, { twist: 1 }],     // above the wrist
  [0.533, 0.021, 0.027, 0.024, 0.030, { twist: 0.5, hand: 0.5 }],   // wrist
  [0.56, 0.015, 0.022, 0.015, 0.023, { hand: 1 }],                  // inside the hand
];
// Leg rings: y, centre x, centre z, radius (out / forward), trousers radius (+ y), weights.
const LEG = [
  [0.72, 0.092, 0.008, 0.083, 0.086, 0, 0, 0, { thigh: 0.8, pelvis: 0.2 }],
  [0.62, 0.094, 0.012, 0.074, 0.078, 0, 0, 0, { thigh: 1 }],
  [0.535, 0.095, 0.014, 0.071, 0.074, 0.072, 0.075, 0, { thigh: 1 }],   // shorts hem
  [0.528, 0.095, 0.014, 0.056, 0.058, 0.070, 0.073, 0, { thigh: 1 }],   // hem turns in
  [0.44, 0.095, 0.016, 0.050, 0.052, 0.066, 0.068, 0, { thigh: 0.5, shin: 0.5 }],   // knee
  [0.33, 0.095, -0.006, 0.050, 0.057, 0.064, 0.066, 0, { shin: 0.9, thigh: 0.1 }],  // calf
  [0.22, 0.095, 0.0, 0.041, 0.044, 0.061, 0.063, 0, { shin: 1 }],
  [0.165, 0.095, 0.002, 0.038, 0.041, 0.059, 0.062, 0, { shin: 1 }],   // sock top
  [0.095, 0.095, 0.004, 0.033, 0.036, 0.057, 0.06, 0.108, { shin: 0.45, foot: 0.55 }],   // ankle
  [0.05, 0.095, 0.012, 0.034, 0.045, 0.05, 0.056, 0.085, { foot: 1 }],  // inside the shoe
];

function torsoWeights(k, i) {
  const s = Math.sin((i * Math.PI) / 6);
  const S = s > 0.3 ? 'L' : s < -0.3 ? 'R' : null;
  const side = i === 2 || i === 3 || i === 4 ? 'L' : i === 8 || i === 9 || i === 10 ? 'R' : null;
  // The ring of torso vertices round each arm socket moves partly with the arm.
  if (side && k >= 5 && k <= 7) {
    const mid = i === 3 || i === 9;
    if (k === 5) return mid ? { chest: 0.55, spine2: 0.2, ['clav' + side]: 0.12, ['uarm' + side]: 0.13 } : { spine2: 0.35, chest: 0.57, ['uarm' + side]: 0.08 };
    if (k === 6) return { chest: 0.55, ['clav' + side]: 0.27, ['uarm' + side]: 0.18 };
    return mid ? { ['clav' + side]: 0.45, ['uarm' + side]: 0.4, chest: 0.15 } : { chest: 0.3, ['clav' + side]: 0.4, ['uarm' + side]: 0.3 };
  }
  switch (k) {
    case 0: return S ? { pelvis: 0.72, ['thigh' + S]: 0.28 } : { pelvis: 0.7, thighL: 0.15, thighR: 0.15 };
    case 1: return S ? { pelvis: 0.9, ['thigh' + S]: 0.1 } : { pelvis: 1 };
    case 2: return { pelvis: 0.85, spine1: 0.15 };
    case 3: return { pelvis: 0.6, spine1: 0.4 };
    case 4: return { pelvis: 0.1, spine1: 0.6, spine2: 0.3 };
    case 5: return { spine1: 0.1, spine2: 0.6, chest: 0.3 };
    case 6: return { spine2: 0.2, chest: 0.8 };
    case 7: return S ? { chest: 0.75, ['clav' + S]: 0.25 } : { chest: 1 };
    case 8: return { chest: 0.7, neck: 0.3 };
    case 9: case 10: return { chest: 0.4, neck: 0.6 };
    case 11: return { neck: 0.7, head: 0.3 };
    default: return { head: 0.85, neck: 0.15 };
  }
}

function buildCage() {
  const rows = [];
  const addV = (p, pTr, pSl, w, rt, rl) => {
    const r = new Float64Array(CD);
    r.set([p.x, p.y, p.z, pTr.x, pTr.y, pTr.z, pSl.x, pSl.y, pSl.z]);
    let sum = 0;
    for (const k in w) sum += w[k];
    for (const k in w) r[C_W + BI[k]] += w[k] / sum;
    r[C_RT] = rt; r[C_RL] = rl;
    rows.push(r);
    return rows.length - 1;
  };
  const faces = [], fdata = [];
  const quad = (a, b, c, d, region) => { faces.push([a, b, c, d]); fdata.push(region); };
  const bridge = (A, B, region) => { for (let j = 0; j < A.length; j++) { const j1 = (j + 1) % A.length; quad(A[j], A[j1], B[j1], B[j], region); } };

  const se = (t, n) => Math.sign(t) * Math.abs(t) ** (2 / n);
  const T = TORSO.map(([y, cz, w, f, b, n], k) => {
    const ring = [];
    for (let i = 0; i < 12; i++) {
      if (k === 6 && (i === 3 || i === 9)) { ring.push(null); continue; }
      const th = (i * Math.PI) / 6, s = Math.sin(th), c = Math.cos(th);
      let yy = y;
      if (k === 0 && i === 0) yy -= 0.016;
      if (k === 0 && i === 6) yy -= 0.012;
      const p = p3(w * se(s, n), yy, cz + (c >= 0 ? f : b) * se(c, n));
      ring.push(addV(p, p, p, torsoWeights(k, i), k, 0));
    }
    return ring;
  });
  for (let k = 0; k + 1 < T.length; k++) {
    for (let i = 0; i < 12; i++) {
      const i1 = (i + 1) % 12, v = [T[k][i], T[k][i1], T[k + 1][i1], T[k + 1][i]];
      if (v.every((x) => x !== null)) quad(...v, 0);
    }
  }
  const crotch = p3(0, 0.755, -0.008);
  const C = addV(crotch, crotch, crotch, { pelvis: 0.7, thighL: 0.15, thighR: 0.15 }, 0, 0);

  for (const S of ['L', 'R']) {
    const sx = S === 'L' ? 1 : -1;
    // Legs hang from the two halves of the crotch ring.
    let loop = S === 'L' ? [0, 1, 2, 3, 4, 5, 6].map((i) => T[0][i]) : [0, 11, 10, 9, 8, 7, 6].map((i) => T[0][i]);
    loop.push(C);
    LEG.forEach(([y, cx, cz, rx, rz, tx, tz, ty, w], j) => {
      const ring = [];
      const wk = {};
      for (const k in w) wk[k === 'pelvis' ? k : k + S] = w[k];
      for (let n = 0; n < 8; n++) {
        const ph = -Math.PI / 4 + (n * Math.PI) / 4, sn = Math.sin(ph), cs = Math.cos(ph);
        const p = p3(sx * (cx + rx * sn), y, cz + rz * cs);
        const pt = tx ? p3(sx * (cx + tx * sn), ty || y, cz + tz * cs) : p;
        ring.push(addV(p, pt, p, wk, 0, j + 1));
      }
      bridge(loop, ring, S === 'L' ? 3 : 4);
      loop = ring;
    });
    // Arms grow out of the 8-vertex socket on each side of the chest.
    const iF = S === 'L' ? 2 : 10, iM = S === 'L' ? 3 : 9, iB = S === 'L' ? 4 : 8;
    loop = [T[7][iM], T[7][iF], T[6][iF], T[5][iF], T[5][iM], T[5][iB], T[6][iB], T[7][iB]];
    const B = REST_BONES[BI['uarm' + S]];
    const d = V(0, 1, 0).applyQuaternion(B.q);
    const up = V(sx * 0.707, 0.707, 0).normalize(), fwd = V(0, 0, 1);
    ARM.forEach(([s, ru, rf, su, sf, w], j) => {
      const ring = [];
      const wk = {};
      for (const k in w) wk[k === 'chest' ? k : k + S] = w[k];
      const c = B.p.clone().addScaledVector(d, s * BS);
      for (let n = 0; n < 8; n++) {
        const ps = (n * Math.PI) / 4, cu = Math.cos(ps), sf2 = Math.sin(ps);
        const p = c.clone().addScaledVector(up, ru * cu * BS).addScaledVector(fwd, rf * sf2 * BS);
        const pl = su ? c.clone().addScaledVector(up, su * cu * BS).addScaledVector(fwd, sf * sf2 * BS) : p;
        // The underarm stays partly with the ribcage, so raising or crossing the arm folds
        // the armpit instead of swinging a lump of sleeve out in front of the chest.
        const under = j < 3 && cu < 0 ? -cu * [0.4, 0.28, 0.2][j] : 0;
        let wv = wk;
        if (under) {
          wv = {};
          for (const b in wk) wv[b] = wk[b] * (1 - under);
          wv.chest = (wv.chest || 0) + under * 0.75;
          wv['clav' + S] = (wv['clav' + S] || 0) + under * 0.25;
        }
        ring.push(addV(p, p, pl, wv, 0, j + 1));
      }
      bridge(loop, ring, S === 'L' ? 1 : 2);
      loop = ring;
    });
  }
  const data = new Float64Array(rows.length * CD);
  rows.forEach((r, i) => data.set(r, i * CD));
  return { nV: rows.length, D: CD, data, faces, fdata };
}

function zoneOf(region, rt, rl) {
  if (region === 0) return rt < 2 ? Z.hips : rt < 3 ? Z.belt : rt < 8 ? Z.shirt : rt < 10 ? Z.collar : Z.neck;
  if (region <= 2) return rl < 3 ? Z.sleeve : Z.arm;
  return rl < 4 ? Z.thigh : rl < 8 ? Z.shin : Z.sock;
}

const TORSO_V0 = 0.75 * BS, TORSO_V1 = 1.52 * BS;
/** Shirt texture layout on the torso (v of the belt top and the collar base). */
export const SHIRT_LAYOUT = { hemV: (0.99 * BS - TORSO_V0) / (TORSO_V1 - TORSO_V0), neckV: (1.352 * BS - TORSO_V0) / (TORSO_V1 - TORSO_V0) };

let BODY_GEO = null;
/** The body mesh, built once and shared by every golfer (skinning happens on the GPU). */
function bodyGeometry() {
  if (BODY_GEO) return BODY_GEO;
  let m = buildCage();
  orientFaces(m);
  m = subdivide(subdivide(m));
  const { nV, data, faces, fdata } = m;
  const D = CD;
  // Smooth normals on the welded mesh (so UV seams never show in the shading).
  const nrm = new Float32Array(nV * 3);
  const pa = V(), pb = V(), pc = V(), e1 = V(), e2 = V(), fn = V();
  const P = (i, v) => v.set(data[i * D], data[i * D + 1], data[i * D + 2]);
  for (const fv of faces) {
    for (const [a, b, c] of [[fv[0], fv[1], fv[2]], [fv[0], fv[2], fv[3]]]) {
      P(a, pa); P(b, pb); P(c, pc);
      fn.crossVectors(e1.subVectors(pb, pa), e2.subVectors(pc, pa));
      for (const v of [a, b, c]) { nrm[v * 3] += fn.x; nrm[v * 3 + 1] += fn.y; nrm[v * 3 + 2] += fn.z; }
    }
  }
  // Region frames for UVs.
  const frames = ['L', 'R'].map((S) => {
    const B = REST_BONES[BI['uarm' + S]], sx = S === 'L' ? 1 : -1;
    return { S: B.p, d: V(0, 1, 0).applyQuaternion(B.q), up: V(sx * 0.707, 0.707, 0).normalize(), hip: REST_BONES[BI['thigh' + S]].p, sx };
  });
  const armLen = (UPPER_ARM + FOREARM) * 1.04, legLen = REST.hip.y;
  const rel = V();
  /** [u fraction round the region, distance along it] */
  function uvRaw(i, region) {
    P(i, pa);
    if (region === 0) return [((Math.atan2(pa.x, pa.z) / (Math.PI * 2)) + 1) % 1, (pa.y - TORSO_V0) / (TORSO_V1 - TORSO_V0)];
    if (region <= 2) {
      const F = frames[region - 1];
      rel.subVectors(pa, F.S);
      const t = rel.dot(F.d);
      return [((Math.atan2(rel.z, rel.dot(F.up)) / (Math.PI * 2)) + 1) % 1, t];
    }
    const F = frames[region - 3];
    rel.subVectors(pa, F.hip);
    return [((Math.atan2(rel.z, rel.x * F.sx) / (Math.PI * 2)) + 1) % 1, -rel.y];
  }
  function uvFinal(u, t, region) {
    const uc = Math.min(u, 1);
    if (region === 0) return [u, t, 0.5 * uc, 0.4 + 0.6 * clamp(t, 0, 1)];
    if (region <= 2) return [u * 0.25, t / 0.74, (region === 1 ? 0.5 : 0.75) + 0.25 * uc, 1 - 0.5 * clamp(t / armLen, 0, 1)];
    return [u * 0.5, t / 0.74, (region === 3 ? 0.5 : 0.75) + 0.25 * uc, 0.5 - 0.5 * clamp(t / legLen, 0, 1)];
  }
  // Faces in zone order, split into vertices per (vertex, region, seam side).
  const order = faces.map((fv, f) => {
    let rt = 0, rl = 0;
    for (const v of fv) { rt += data[v * D + C_RT] / 4; rl += data[v * D + C_RL] / 4; }
    return { f, zone: zoneOf(fdata[f], rt, rl) };
  }).sort((a, b) => a.zone - b.zone || a.f - b.f);
  const vmap = new Map();
  const pos = [], nor = [], uv = [], uv1 = [], skI = [], skW = [], dTr = [], dSl = [], idx = [];
  const vertex = (v, region, u, t) => {
    const wrap = u >= 1 ? 1 : 0;
    const key = v * 16 + region * 2 + wrap;
    let n = vmap.get(key);
    if (n !== undefined) return n;
    n = pos.length / 3;
    vmap.set(key, n);
    const o = v * D;
    pos.push(data[o], data[o + 1], data[o + 2]);
    const nl = Math.hypot(nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]) || 1;
    nor.push(nrm[v * 3] / nl, nrm[v * 3 + 1] / nl, nrm[v * 3 + 2] / nl);
    const [a, b, c, d] = uvFinal(u, t, region);
    uv.push(a, b); uv1.push(c, d);
    const ws = [];
    for (let k = 0; k < NB; k++) if (data[o + C_W + k] > 1e-4) ws.push([k, data[o + C_W + k]]);
    ws.sort((x, y) => y[1] - x[1]);
    const top = ws.slice(0, 4);
    const sum = top.reduce((s, x) => s + x[1], 0) || 1;
    for (let k = 0; k < 4; k++) { skI.push(top[k] ? top[k][0] : 0); skW.push(top[k] ? top[k][1] / sum : 0); }
    dTr.push(data[o + C_TR] - data[o], data[o + C_TR + 1] - data[o + 1], data[o + C_TR + 2] - data[o + 2]);
    dSl.push(data[o + C_SL] - data[o], data[o + C_SL + 1] - data[o + 1], data[o + C_SL + 2] - data[o + 2]);
    return n;
  };
  const geo = new THREE.BufferGeometry();
  let gStart = 0, gZone = order.length ? order[0].zone : 0;
  for (const { f, zone } of order) {
    if (zone !== gZone) { geo.addGroup(gStart, idx.length - gStart, gZone); gStart = idx.length; gZone = zone; }
    const fv = faces[f], region = fdata[f];
    const raw = fv.map((v) => uvRaw(v, region));
    const us = raw.map((r) => r[0]);
    if (Math.max(...us) - Math.min(...us) > 0.5) raw.forEach((r) => { if (r[0] < 0.5) r[0] += 1; });
    const n = fv.map((v, i) => vertex(v, region, raw[i][0], raw[i][1]));
    idx.push(n[0], n[1], n[2], n[0], n[2], n[3]);
  }
  geo.addGroup(gStart, idx.length - gStart, gZone);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skW, 4));
  geo.morphAttributes.position = [new THREE.Float32BufferAttribute(dTr, 3), new THREE.Float32BufferAttribute(dSl, 3)];
  geo.morphTargetsRelative = true;
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  // Anchor for the belt buckle: the front-centre belt vertex.
  let best = -1, bz = -1;
  const yb = (0.953 + 0.99) / 2 * BS;
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (Math.abs(x) < 0.01 && Math.abs(y - yb) < 0.012 && z > bz) { bz = z; best = i; }
  }
  geo.userData.buckle = best >= 0 ? V(0, yb, bz) : V(0, yb, 0.09);
  BODY_GEO = geo;
  return geo;
}

// ------------------------------------------------------------------ tubes (fingers, thumbs)
/** A rounded tube along `pts` with radius rad(t), t 0..1, capped at both ends. */
function sweep(pts, rad, seg = 10) {
  const n = pts.length;
  const T = pts.map((p, i) => V().subVectors(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize());
  let N = Math.abs(T[0].y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0);
  N.addScaledVector(T[0], -N.dot(T[0])).normalize();
  const rings = [];
  for (let i = 0; i < n; i++) {
    N = N.clone().addScaledVector(T[i], -N.dot(T[i])).normalize();
    rings.push({ c: pts[i], N, B: V().crossVectors(T[i], N), r: rad(i / (n - 1)) });
  }
  const cap = (end) => {
    const R = rings[end ? n - 1 : 0], t = end ? T[n - 1] : T[0].clone().negate();
    const out = [];
    for (let k = 1; k <= 3; k++) {
      const ph = (k / 4) * (Math.PI / 2);
      out.push({ c: R.c.clone().addScaledVector(t, R.r * Math.sin(ph)), N: R.N, B: R.B, r: R.r * Math.cos(ph) });
    }
    return { rings: out, tip: R.c.clone().addScaledVector(t, R.r) };
  };
  const c0 = cap(false), c1 = cap(true);
  const all = [...c0.rings.reverse(), ...rings, ...c1.rings];
  const pos = [], idx = [];
  pos.push(c0.tip.x, c0.tip.y, c0.tip.z);
  for (const R of all) {
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      pos.push(R.c.x + (R.N.x * ca + R.B.x * sa) * R.r, R.c.y + (R.N.y * ca + R.B.y * sa) * R.r, R.c.z + (R.N.z * ca + R.B.z * sa) * R.r);
    }
  }
  pos.push(c1.tip.x, c1.tip.y, c1.tip.z);
  const ring0 = 1, last = pos.length / 3 - 1;
  for (let j = 0; j < seg; j++) idx.push(0, ring0 + ((j + 1) % seg), ring0 + j);
  for (let r = 0; r + 1 < all.length; r++) {
    const a = ring0 + r * seg, b = a + seg;
    for (let j = 0; j < seg; j++) {
      const j1 = (j + 1) % seg;
      idx.push(a + j, a + j1, b + j1, a + j, b + j1, b + j);
    }
  }
  const lr = ring0 + (all.length - 1) * seg;
  for (let j = 0; j < seg; j++) idx.push(last, lr + j, lr + ((j + 1) % seg));
  return { pos, idx };
}

/** A squarish blob (palm, thenar pad) as a deformed sphere. */
function blob(c, ax, ay, az, sq = 0.8, taper = 0, ws = 20, hs = 14) {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const p = g.attributes.position;
  const sp = (v) => Math.sign(v) * Math.abs(v) ** sq;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 - taper * Math.max(0, -y);
    p.setXYZ(i, c.x + sp(x) * ax * k, c.y + y * ay, c.z + sp(z) * az * k);
  }
  return { pos: Array.from(p.array), idx: Array.from(g.index.array) };
}

function mergeParts(parts, mirror = false) {
  const pos = [], idx = [];
  for (const pt of parts) {
    const o = pos.length / 3;
    for (let i = 0; i < pt.pos.length; i += 3) pos.push(mirror ? -pt.pos[i] : pt.pos[i], pt.pos[i + 1], pt.pos[i + 2]);
    for (let i = 0; i < pt.idx.length; i += 3) {
      if (mirror) idx.push(pt.idx[i] + o, pt.idx[i + 2] + o, pt.idx[i + 1] + o);
      else idx.push(pt.idx[i] + o, pt.idx[i + 1] + o, pt.idx[i + 2] + o);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ hands
// Hand frame (lead / left hand): origin at the wrist joint, +y toward the knuckles, +z out
// of the back of the hand, +x toward the thumb. The trail hand is the mirror image.
// Holding a club, the grip runs diagonally across the base of the fingers: through ROD_P
// along ROD_DIR, which points down the shaft toward the clubhead (out between the thumb
// and the index finger).
const GRIP_ANGLE = 0.95;
const ROD_DIR = V(Math.cos(GRIP_ANGLE), Math.sin(GRIP_ANGLE), 0);
const ROD_P = V(0.0, 0.074, -0.032).multiplyScalar(HS);
const FINGERS = [   // knuckle (MCP) position, length, radius
  { m: V(0.026, 0.088, -0.004), len: 0.082, r: 0.0099 },
  { m: V(0.0075, 0.092, -0.004), len: 0.09, r: 0.0103 },
  { m: V(-0.0115, 0.089, -0.004), len: 0.084, r: 0.0097 },
  { m: V(-0.029, 0.081, -0.004), len: 0.068, r: 0.0087 },
];
const HAND_GEO = {};
function handGeometry(kind, mirror) {
  const key = kind + (mirror ? 'R' : 'L');
  if (HAND_GEO[key]) return HAND_GEO[key];
  const h = (x, y, z) => V(x * HS, y * HS, z * HS);
  const parts = [
    blob(h(0, 0.047, -0.002), 0.042 * HS, 0.05 * HS, 0.0165 * HS, 0.72, 0.16),   // palm & back of the hand
    blob(h(0.025, 0.03, -0.011), 0.017 * HS, 0.026 * HS, 0.013 * HS, 0.9),         // thumb pad
  ];
  const bump = (t) => 1 + 0.06 * Math.exp(-(((t - 0.36) / 0.07) ** 2)) + 0.05 * Math.exp(-(((t - 0.66) / 0.07) ** 2));
  if (kind === 'grip') {
    const rodR = GRIP_R;
    for (const F of FINGERS) {
      const m = F.m.clone().multiplyScalar(HS), r = F.r * HS, len = F.len * HS;
      const c = ROD_P.clone().addScaledVector(ROD_DIR, m.clone().sub(ROD_P).dot(ROD_DIR));
      const e0 = m.clone().sub(c), r0 = e0.length();
      e0.normalize();
      const b = V().crossVectors(ROD_DIR, e0);
      if (b.y < 0) b.negate();
      const rw = rodR + r * 0.92;
      const th = len / ((r0 + rw) / 2);
      const pts = [m.clone().add(h(0, -0.016, 0.003))];
      for (let k = 0; k <= 16; k++) {
        const a = (th * k) / 16, rr = lerp(r0, rw, smoothstep(0, 1.1, a));
        pts.push(c.clone().addScaledVector(e0, Math.cos(a) * rr).addScaledVector(b, Math.sin(a) * rr));
      }
      parts.push(sweep(pts, (t) => r * (1.04 - 0.16 * t) * bump(t), 10));
    }
    // Thumb: from the pad, laid along the top of the grip pointing down the shaft.
    const et = V(0, -1, 0.3).addScaledVector(ROD_DIR, -V(0, -1, 0.3).dot(ROD_DIR)).normalize();
    const b0 = h(0.024, 0.022, -0.009), b1 = h(0.04, 0.046, -0.024);
    const s1 = b1.clone().sub(ROD_P).dot(ROD_DIR);
    const on = (s) => ROD_P.clone().addScaledVector(ROD_DIR, s).addScaledVector(et, rodR + 0.0105 * HS);
    parts.push(sweep([b0, b1, on(s1 + 0.016 * HS), on(s1 + 0.034 * HS), on(s1 + 0.05 * HS)], (t) => HS * lerp(0.0135, 0.0098, t) * (1 + 0.05 * Math.exp(-(((t - 0.55) / 0.1) ** 2))), 10));
  } else {
    // Relaxed: fingers gently curled, thumb alongside.
    for (const F of FINGERS) {
      const m = F.m.clone().multiplyScalar(HS), r = F.r * HS, len = F.len * HS;
      const th = 1.35, rc = len / th;
      const pts = [m.clone().add(h(0, -0.016, 0.003))];
      for (let k = 0; k <= 12; k++) {
        const a = (th * k) / 12;
        pts.push(m.clone().add(V(F.m.x * 0.12 * (a / th), Math.sin(a) * rc, -(1 - Math.cos(a)) * rc)));
      }
      parts.push(sweep(pts, (t) => r * (1.04 - 0.16 * t) * bump(t), 10));
    }
    parts.push(sweep([h(0.024, 0.022, -0.009), h(0.045, 0.045, -0.02), h(0.055, 0.068, -0.028), h(0.058, 0.086, -0.03)], (t) => HS * lerp(0.0135, 0.0098, t), 10));
  }
  return (HAND_GEO[key] = mergeParts(parts, mirror));
}

// ------------------------------------------------------------------ shoes
/** A rounded golf shoe, toe at the origin, heel toward -z. Colours are vertex colours. */
const SHOE_L = 0.262 * BS;
function shoeGeometry() {
  const NS = 30, NA = 28;
  const pw = [[0, 0.04], [0.2, 0.049], [0.45, 0.046], [0.7, 0.041], [1, 0.039]];
  const ph = [[0, 0.034], [0.15, 0.042], [0.35, 0.056], [0.55, 0.075], [0.68, 0.09], [0.8, 0.093], [0.92, 0.087], [1, 0.07]];
  const at = (tab, s) => {
    for (let i = 1; i < tab.length; i++) if (s <= tab[i][0]) { const [a, va] = tab[i - 1], [b, vb] = tab[i]; return lerp(va, vb, smoothstep(0, 1, (s - a) / (b - a))); }
    return tab[tab.length - 1][1];
  };
  const sp = (v, e) => Math.sign(v) * Math.abs(v) ** e;
  const pos = [], idx = [], par = [];
  pos.push(0, at(ph, 0) * BS * 0.42, 0.0); par.push(0, 0, 0);
  for (let i = 1; i < NS; i++) {
    const s = 0.5 - 0.5 * Math.cos((Math.PI * i) / NS);
    const er = Math.sqrt(1 - (1 - Math.min(1, s / 0.11)) ** 2) * Math.sqrt(1 - (Math.max(0, s - 0.9) / 0.1) ** 2);
    const w = at(pw, s) * BS, hh = at(ph, s) * BS;
    const yc = hh * (0.5 - 0.08 * (1 - er));
    for (let j = 0; j < NA; j++) {
      const a = (j / NA) * Math.PI * 2;
      const x = w * sp(Math.cos(a), 0.55) * er;
      const yr = sp(Math.sin(a), 0.5);
      const y = yr < 0 ? yc + yr * yc * (0.35 + 0.65 * er) : yc + yr * (hh - yc) * Math.sqrt(er);
      pos.push(x, Math.max(0, y), -s * SHOE_L);
      par.push(s, y / (hh || 1), x / (w || 1));
    }
  }
  pos.push(0, at(ph, 1) * BS * 0.45, -SHOE_L); par.push(1, 0, 0);
  const last = pos.length / 3 - 1;
  for (let j = 0; j < NA; j++) idx.push(0, 1 + j, 1 + ((j + 1) % NA));
  for (let i = 0; i < NS - 2; i++) {
    const a = 1 + i * NA, b = a + NA;
    for (let j = 0; j < NA; j++) { const j1 = (j + 1) % NA; idx.push(a + j, b + j, a + j1, a + j1, b + j, b + j1); }
  }
  const lr = 1 + (NS - 2) * NA;
  for (let j = 0; j < NA; j++) idx.push(last, lr + ((j + 1) % NA), lr + j);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(1), 3));
  g.userData.par = par;
  return g;
}
let SHOE_BASE = null;
let NOSE_GEO = null;

/** Colour a shoe: sole, heel counter, a lace panel, upper. */
function paintShoe(geo, main, accent, soleC) {
  const p = geo.attributes.position, c = geo.attributes.color, par = geo.userData.par;
  const A = new THREE.Color(main), B = new THREE.Color(accent), So = new THREE.Color(soleC), t = new THREE.Color();
  const lace = new THREE.Color(main).lerp(new THREE.Color(main === accent ? 0xffffff : accent), 0.55);
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), s = par[i * 3], yr = par[i * 3 + 1], xr = par[i * 3 + 2];
    if (y < 0.013) t.copy(So);
    else if (s > 0.8 && y > 0.022) t.copy(B);
    else if (s > 0.36 && s < 0.66 && yr > 0.88 && Math.abs(xr) < 0.42) t.copy(lace);
    else t.copy(A);
    c.setXYZ(i, t.r, t.g, t.b);
  }
  c.needsUpdate = true;
}

const mixHex = (a, b, t) => new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();

// ------------------------------------------------------------------ costume pieces
// Costume-only helpers. Pieces that sit on the body are skinned to the golfer's own skeleton
// (weights copied from the nearest body vertices), so they bend and twist with the body
// through the whole swing; pieces on the head, hands, feet or tail ride one bone.

/** The costume body surface: rest positions with long sleeves and trousers on, plus region info. */
let SURF = null;
function costumeSurface() {
  if (SURF) return SURF;
  const g = bodyGeometry();
  const p = g.attributes.position.array, m0 = g.morphAttributes.position[0].array, m1 = g.morphAttributes.position[1].array;
  const uv = g.attributes.uv.array, uv1 = g.attributes.uv1.array;
  const n = p.length / 3;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) pos[i] = p[i] + m0[i] + m1[i];
  // region: 0 torso, 1 lead arm, 2 trail arm, 3 lead leg, 4 trail leg; u round it, f along it.
  const reg = new Uint8Array(n), u = new Float32Array(n), f = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = uv1[i * 2], y = uv1[i * 2 + 1], ux = uv[i * 2];
    if (x < 0.5 - 1e-6 || (Math.abs(x - 0.5) < 1e-6 && ux > 0.5)) { reg[i] = 0; u[i] = x / 0.5; f[i] = (y - 0.4) / 0.6; continue; }
    const arm = y > 0.5 + 1e-6 || (Math.abs(y - 0.5) < 1e-6 && Math.abs(pos[i * 3]) > 0.3);
    const trail = x > 0.75 + 1e-6 || (Math.abs(x - 0.75) < 1e-6 && ux < (arm ? 0.125 : 0.25));
    reg[i] = (arm ? 1 : 3) + (trail ? 1 : 0);
    u[i] = (x - (trail ? 0.75 : 0.5)) / 0.25;
    f[i] = arm ? (1 - y) / 0.5 : (0.5 - y) / 0.5;
  }
  SURF = { n, pos, nrm: g.attributes.normal.array, si: g.attributes.skinIndex.array, sw: g.attributes.skinWeight.array, reg, u, f };
  return SURF;
}

/** Skin a costume piece (body rest space) with weights blended from the 4 nearest body vertices. */
function skinToBody(geo, regions = null) {
  const S = costumeSurface();
  const p = geo.attributes.position, n = p.count;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  const acc = new Float32Array(NB), bi = [0, 0, 0, 0], bd = [0, 0, 0, 0];
  for (let v = 0; v < n; v++) {
    const x = p.getX(v), y = p.getY(v), z = p.getZ(v);
    bd.fill(Infinity);
    for (let i = 0; i < S.n; i++) {
      if (regions && !regions.includes(S.reg[i])) continue;
      const dx = S.pos[i * 3] - x, dy = S.pos[i * 3 + 1] - y, dz = S.pos[i * 3 + 2] - z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d >= bd[3]) continue;
      let k = 3;
      while (k > 0 && bd[k - 1] > d) { bd[k] = bd[k - 1]; bi[k] = bi[k - 1]; k--; }
      bd[k] = d; bi[k] = i;
    }
    acc.fill(0);
    for (let k = 0; k < 4; k++) {
      const w = 1 / (Math.sqrt(bd[k]) + 0.004);
      for (let j = 0; j < 4; j++) acc[S.si[bi[k] * 4 + j]] += S.sw[bi[k] * 4 + j] * w;
    }
    const top = [...acc].map((w, b) => [b, w]).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, t) => s + t[1], 0) || 1;
    for (let k = 0; k < 4; k++) { si[v * 4 + k] = top[k][0]; sw[v * 4 + k] = top[k][1] / sum; }
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return geo;
}
/** Skin a piece rigidly to one bone (positions in body rest space). */
function skinToBone(geo, bone) {
  const n = geo.attributes.position.count;
  const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) { si[v * 4] = BI[bone]; sw[v * 4] = 1; }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  return geo;
}

/** A built-in geometry moved by a matrix, as a part for mergeParts. */
function gpart(geo, m) {
  if (m) geo.applyMatrix4(m);
  return { pos: Array.from(geo.attributes.position.array), idx: Array.from(geo.index.array) };
}
const _cm = new THREE.Matrix4(), _cq = new THREE.Quaternion(), _cs = new THREE.Vector3();
/** Matrix placing a +y-pointing primitive at `p`, pointing along `dir`, scaled. */
function aim(p, dir, sx = 1, sy = 1, sz = 1) {
  _cq.setFromUnitVectors(UP, dir.clone().normalize());
  return new THREE.Matrix4().compose(p, _cq, _cs.set(sx, sy, sz));
}
/** Remove triangles whose centre (as head longitude / latitude) is inside `cut`. */
function cutHoles(geo, cut) {
  const p = geo.attributes.position, idx = geo.index.array, keep = [];
  const c = V();
  for (let i = 0; i < idx.length; i += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.x += p.getX(idx[i + k]) / 3, c.y += p.getY(idx[i + k]) / 3, c.z += p.getZ(idx[i + k]) / 3;
    const lat = Math.asin(clamp(c.y / c.length(), -1, 1)), lon = Math.atan2(c.x, c.z);
    if (!cut(lon, lat)) keep.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  geo.setIndex(keep);
  return geo;
}
/** Lumpy displacement for fluffy things (fur trim, pompoms, beards). */
function fluff(geo, amp, freq = 9, seed = 0) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = amp * (Math.sin(x * freq * 7.1 + seed) * Math.sin(y * freq * 6.3 + seed * 2) * Math.sin(z * freq * 5.7 + 1) + 0.35 * Math.sin((x + y + z) * freq * 23));
    p.setXYZ(i, x + n.getX(i) * k, y + n.getY(i) * k, z + n.getZ(i) * k);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Points round the costume surface at fraction f of a region, pushed out along the normal. */
function surfaceRing(region, f, out, bins = 28) {
  const S = costumeSurface();
  const sum = Array.from({ length: bins }, () => [0, 0, 0, 0, 0, 0, 0]);
  const tol = region === 0 ? 0.012 : 0.02;
  for (let i = 0; i < S.n; i++) {
    if (S.reg[i] !== region || Math.abs(S.f[i] - f) > tol) continue;
    const b = Math.min(bins - 1, Math.floor((S.u[i] % 1) * bins));
    const s = sum[b];
    for (let k = 0; k < 3; k++) { s[k] += S.pos[i * 3 + k]; s[3 + k] += S.nrm[i * 3 + k]; }
    s[6]++;
  }
  const pts = [];
  for (const s of sum) {
    if (!s[6]) continue;
    const nn = V(s[3], s[4], s[5]).normalize();
    pts.push(V(s[0] / s[6], s[1] / s[6], s[2] / s[6]).addScaledVector(nn, out));
  }
  return pts;
}
/** A closed, fluffy tube round the body (fur trim), skinned to the body. */
function trimRing(region, f, r, regions) {
  const pts = surfaceRing(region, f, r * 0.55);
  const loop = [...pts, pts[0], pts[1]];
  const geo = mergeParts([sweep(loop, () => r, 12)]);
  fluff(geo, r * 0.22, 7, region + f);
  return skinToBody(geo, regions);
}

/** Hood shell (with an oval face opening and a hole for the neck) and its rolled rim. */
function hoodGeometry(R, open) {
  const shell = cutHoles(shapeHead(new THREE.SphereGeometry(R, 48, 32), R), (lon, lat) =>
    (lon / open.lon) ** 2 + ((lat - open.lat) / open.h) ** 2 < 1 || lat < -1.08);
  const pts = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    pts.push(headPoint(R, open.lon * Math.cos(a), open.lat + open.h * Math.sin(a), 0));
  }
  pts.push(pts[1]);
  const rim = mergeParts([sweep(pts, () => R * 0.07, 10)]);
  return { shell, rim };
}
const HOOD = { lon: 0.98, lat: -0.16, h: 0.71 };

/** A floppy Santa hat: a red cone curling back and to the side, a fur brim and a pompom. */
function santaHatGeometry(R) {
  const pts = [], n = 10;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(V(-Math.sin(t * 2.2) * R * 0.5 * t, R * (0.45 + 1.15 * Math.sin(t * 1.4)), -R * (0.15 + 1.1 * t * t)));
  }
  const cone = mergeParts([sweep(pts, (t) => R * (1.0 * (1 - t) ** 0.9 + 0.06), 24)]);
  const brim = fluff(new THREE.TorusGeometry(R * 0.98, R * 0.2, 14, 48), R * 0.05, 5);
  brim.rotateX(Math.PI / 2 - 0.32);
  brim.translate(0, R * 0.5, -R * 0.06);
  const pom = fluff(new THREE.SphereGeometry(R * 0.24, 20, 14), R * 0.05, 6);
  pom.translate(pts[n].x, pts[n].y - R * 0.05, pts[n].z - R * 0.05);
  return { cone, brim, pom };
}

/** Big fluffy white beard: a cloud of overlapping puffs round the jaw, plus a moustache. */
function beardGeometry(R) {
  const parts = [];
  const M = (p, s) => new THREE.Matrix4().compose(p, _cq.identity(), _cs.set(s.x, s.y, s.z));
  for (let i = 0; i <= 10; i++) {
    const lon = -1.3 + (i / 10) * 2.6, c = Math.cos(lon * 1.15);
    const lat = -0.42 - 0.5 * c;
    const r = R * (0.15 + 0.15 * c);
    parts.push(gpart(fluff(new THREE.SphereGeometry(1, 14, 10), 0.08, 3, i), M(headPoint(R, lon, lat, r * 0.35), V(r, r * 1.05, r * 0.85))));
  }
  for (const [x, y, z, s] of [[0, -1.12, 0.62, 0.3], [0.24, -1.0, 0.6, 0.24], [-0.24, -1.0, 0.6, 0.24], [0.12, -1.32, 0.52, 0.2], [-0.12, -1.32, 0.52, 0.2], [0, -1.48, 0.46, 0.15]]) {
    parts.push(gpart(fluff(new THREE.SphereGeometry(1, 14, 10), 0.08, 3, x + y), M(V(x * R, y * R, z * R), V(s * R, s * R * 1.1, s * R * 0.8))));
  }
  for (const sx of [-1, 1]) {
    const m = new THREE.Matrix4().compose(headPoint(R, sx * 0.2, -0.33, R * 0.06), _cq.setFromEuler(new THREE.Euler(0, sx * 0.2, sx * -0.35)), _cs.set(R * 0.22, R * 0.09, R * 0.11));
    parts.push(gpart(new THREE.SphereGeometry(1, 16, 10), m));
  }
  return fluff(mergeParts(parts), R * 0.01, 14);
}

/** Wizard beard: the full beard carried on into a long, fluffy point down over the chest. */
function wizardBeardGeometry(R) {
  const parts = [gpart(beardGeometry(R), new THREE.Matrix4())];
  const M = (p, s) => new THREE.Matrix4().compose(p, _cq.identity(), _cs.set(s.x, s.y, s.z));
  const N = 7;
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    const y = -1.45 - u * 1.25, z = 0.5 + u * 0.32 - u * u * 0.12;
    const r = (0.36 - u * 0.24) * R;
    parts.push(gpart(fluff(new THREE.SphereGeometry(1, 14, 10), 0.09, 3, 40 + i), M(V(Math.sin(u * 5) * 0.03 * R, y * R, z * R), V(r * 1.1, r * 1.25, r * 0.8))));
  }
  return fluff(mergeParts(parts), R * 0.012, 21);
}

/** Space helmet: hard shell with a face opening, clear bubble, raised gold visor, neck ring, lamps. */
function helmetGeometry(R) {
  const Rh = R * 1.48;
  const open = (lon, lat) => (lon / 1.05) ** 2 + ((lat + 0.02) / 0.62) ** 2 < 1;
  const shell = cutHoles(new THREE.SphereGeometry(Rh, 48, 32), (lon, lat) => open(lon, lat) || lat < -0.98);
  const rimPts = [];
  for (let i = 0; i <= 64; i++) {
    const a = (i / 64) * Math.PI * 2, lon = 1.05 * Math.cos(a), lat = -0.02 + 0.62 * Math.sin(a);
    rimPts.push(V(Math.sin(lon) * Math.cos(lat), Math.sin(lat), Math.cos(lon) * Math.cos(lat)).multiplyScalar(Rh));
  }
  rimPts.push(rimPts[1]);
  const rim = mergeParts([sweep(rimPts, () => R * 0.07, 10)]);
  const glass = new THREE.SphereGeometry(Rh * 0.985, 40, 24, Math.PI / 2 - 1.2, 2.4, Math.PI / 2 - 0.75, 1.5);
  const visor = new THREE.SphereGeometry(Rh * 1.025, 40, 12, Math.PI / 2 - 1.1, 2.2, Math.PI / 2 - 1.18, 0.6);
  const ring = new THREE.TorusGeometry(Rh * Math.cos(0.98) * 1.02, R * 0.11, 12, 40);
  ring.rotateX(Math.PI / 2); ring.translate(0, -Rh * Math.sin(0.98), 0);
  const lamps = mergeParts([-1, 1].map((sx) => gpart(new THREE.CylinderGeometry(R * 0.1, R * 0.1, R * 0.22, 16),
    aim(V(Math.sin(sx * 1.25) * Rh, Rh * 0.32, Math.cos(1.25) * Rh), V(Math.sin(sx * 1.25), 0, Math.cos(1.25))))));
  return { shell, rim, glass, visor, ring, lamps };
}

/** A box with rounded edges and corners. */
function roundedBox(w, h, d, r, seg = 4) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const p = g.attributes.position, c = V(), q = V();
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    q.set(p.getX(i), p.getY(i), p.getZ(i));
    c.set(clamp(q.x, -hx, hx), clamp(q.y, -hy, hy), clamp(q.z, -hz, hz));
    q.sub(c).normalize().multiplyScalar(r).add(c);
    p.setXYZ(i, q.x, q.y, q.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Spikes down the middle of the back (dino), skinned to the spine. */
function spineSpikes() {
  const S = costumeSurface();
  const parts = [];
  const ts = [0.8, 0.71, 0.62, 0.53, 0.44, 0.35, 0.26, 0.17];
  ts.forEach((t, k) => {
    let best = -1, bz = 0;
    for (let i = 0; i < S.n; i++) {
      if (S.reg[i] !== 0 || Math.abs(S.u[i] - 0.5) > 0.03 || Math.abs(S.f[i] - t) > 0.025) continue;
      if (best < 0 || S.pos[i * 3 + 2] < bz) { bz = S.pos[i * 3 + 2]; best = i; }
    }
    if (best < 0) return;
    const p = V(0, S.pos[best * 3 + 1], bz);
    const nn = V(0, S.nrm[best * 3 + 1], S.nrm[best * 3 + 2]).normalize().add(V(0, 0.45, 0)).normalize();
    const s = 0.6 + 0.4 * Math.sin((k / (ts.length - 1)) * Math.PI);
    const h = 0.075 * s;
    const cone = new THREE.ConeGeometry(0.034 * s, h, 4, 1);
    cone.scale(0.45, 1, 1);
    cone.translate(0, h / 2 - 0.008, 0);
    parts.push(gpart(cone, aim(p, nn)));
  });
  const g = mergeParts(parts);
  return skinToBody(g, [0]);
}

/** Dino tail in pelvis space: a tapering curve down to just off the ground, spikes on top. */
function dinoTailGeometry() {
  const pts = [V(0, 0.0, -0.06), V(0, -0.06, -0.15), V(0, -0.16, -0.27), V(0, -0.3, -0.39), V(0, -0.45, -0.5), V(0.03, -0.58, -0.6), V(0.08, -0.64, -0.68)];
  const curve = new THREE.CatmullRomCurve3(pts);
  const cp = curve.getPoints(24);
  const tail = mergeParts([sweep(cp, (t) => lerp(0.085, 0.014, t ** 0.85), 16)]);
  const spikes = [];
  for (let i = 1; i <= 6; i++) {
    const t = 0.12 + i * 0.12, p = curve.getPoint(t), tan = curve.getTangent(t);
    const up = V(0, 1, 0).addScaledVector(tan, -tan.y).normalize().add(V(0, 0, -0.3)).normalize();
    const r = lerp(0.085, 0.014, t ** 0.85);
    const h = 0.065 * (1 - t * 0.6);
    const cone = new THREE.ConeGeometry(0.028 * (1 - t * 0.5), h, 4, 1);
    cone.scale(0.45, 1, 1);
    cone.translate(0, h / 2 + r * 0.75, 0);
    spikes.push(gpart(cone, aim(p, up)));
  }
  return { tail, spikes: mergeParts(spikes) };
}

/** Paint a shoe as a costume boot or foot: one colour with a sole (and an optional toe cap). */
function paintBoot(geo, main, sole, toe = null) {
  const p = geo.attributes.position, c = geo.attributes.color, par = geo.userData.par;
  const A = new THREE.Color(main), So = new THREE.Color(sole), T = new THREE.Color(toe ?? main), t = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), s = par[i * 3];
    if (y < 0.012) t.copy(So);
    else if (toe != null && s < 0.22) t.copy(T);
    else t.copy(A).multiplyScalar(0.9 + 0.1 * Math.min(1, y / 0.06));
    c.setXYZ(i, t.r, t.g, t.b);
  }
  c.needsUpdate = true;
}

const COSTUME_GEO = new Map();
/** Build a costume geometry once and share it between golfers. */
function cgeo(key, make) {
  if (!COSTUME_GEO.has(key)) COSTUME_GEO.set(key, make());
  return COSTUME_GEO.get(key);
}

// ------------------------------------------------------------------ swing posture
// Posture per club family (meters, radians): spine tilt, side bend, lead-hand distance in
// front, stance half-width (ankles), weight shift, pelvis height and depth, toe line.
// ------------------------------------------------------------------ hats
// Every hat is built on the head's own surface (face.js headPoint / hatLat), in the head
// frame, so it sits exactly on the skull whatever the head is doing: nothing floats, sinks
// in or cuts through. Geometry is cached per hat type (head size is fixed).
/**
 * A surface over the head: rows from lat0(lon) (v = 0) to lat1(lon) (v = 1), pushed out by
 * out(lon, v), optionally reshaped by warp(p, lon, v), then kept `clear` off the skull.
 * Normals come from the surface's own derivatives, so closed shells have no seam.
 */
function headShell(R, { lon0 = -Math.PI, lon1 = Math.PI, nu = 48, nv = 12, lat0, lat1 = () => Math.PI / 2, out, warp = null, clear = 0.003 }) {
  const F = (lon, v, o) => {
    const a = lat0(lon), b = lat1(lon);
    headPoint(R, lon, a + (b - a) * v, out(lon, v), o);
    if (warp) warp(o, lon, v);
    return pushOffHead(R, o, clear);
  };
  const pos = [], nor = [], idx = [];
  const p = V(), a = V(), b = V(), c = V(), d = V(), n = V(), e = 1e-3;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const lon = lon0 + ((lon1 - lon0) * i) / nu, v = j / nv;
      F(lon, v, p);
      F(lon + e, v, a); F(lon - e, v, b); F(lon, Math.min(1, v + e), c); F(lon, Math.max(0, v - e), d);
      n.crossVectors(a.sub(b), c.sub(d));
      if (n.lengthSq() < 1e-16) n.copy(p);
      n.normalize();
      if (n.dot(p) < 0) n.negate();
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const q = j * (nu + 1) + i;
      idx.push(q, q + 1, q + nu + 1, q + 1, q + nu + 2, q + nu + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.userData.F = F;
  return g;
}
/** A rounded rope along points (closed loops repeat their first points at the end). */
function rope(pts, r, closed = false, seg = 8) {
  const P = closed ? [...pts, pts[1], pts[2]] : pts;
  return mergeParts([sweep(P, typeof r === 'function' ? r : () => r, seg)]);
}
/** Points of a shell's row v (or column lon) for ropes along its edges. */
function shellRow(F, v, lon0 = -Math.PI, lon1 = Math.PI, n = 64, out = V()) {
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push(F(lon0 + ((lon1 - lon0) * i) / n, v, V()).add(out));
  return pts;
}
/**
 * A brim: a thin sheet from root points out to outer points (same count), drawn on both
 * sides, with a rounded rope along its outer edge so it has some thickness.
 */
function brimSheet(root, outer, edgeR, rows = 5, sag = 0, closed = false) {
  const n = root.length, pos = [], idx = [];
  for (let j = 0; j <= rows; j++) {
    const w = j / rows;
    for (let i = 0; i < n; i++) {
      const p = root[i].clone().lerp(outer[i], w);
      p.y -= sag * w * w;   // a soft curl down toward the edge
      pos.push(p.x, p.y, p.z);
    }
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i + 1 < n; i++) {
      const q = j * n + i;
      idx.push(q, q + n, q + 1, q + 1, q + n, q + n + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const edge = outer.map((p) => p.clone().setY(p.y - sag));
  return { sheet: g, edge: rope(edge, edgeR, closed) };
}
/** A cap-style front brim from the hat line: forward-facing D shape, pitched down. */
function frontBrim(R, F, { B = 1.2, L = 0.74, pitch = 0.14, curl = 0.3, sag = 0.006, n = 28, inset = 0.003 }) {
  const root = [], outer = [];
  for (let i = 0; i <= n; i++) {
    const lon = -B + (2 * B * i) / n;
    const r = F(lon, 0, V());
    r.addScaledVector(V(r.x, 0, r.z).normalize(), -inset);
    const h = V(r.x, 0, r.z).normalize();
    const dir = h.add(V(0, 0, 0.9)).normalize();
    const len = R * L * Math.cos((Math.PI / 2) * (lon / B)) ** 0.7;
    const o = r.clone().addScaledVector(dir, len);
    o.y -= len * Math.tan(pitch) + curl * len * Math.abs(dir.x);
    root.push(r); outer.push(o);
  }
  return brimSheet(root, outer, 0.0032, 5, sag);
}

const HAT_GEO = new Map();
function hatGeometry(type, R) {
  if (HAT_GEO.has(type)) return HAT_GEO.get(type);
  const T = 0.0035;   // rolled edge radius
  let out;
  if (type === 'cap') {
    // Six-panel ball cap: a soft crown that hugs the skull (a bit puffier on top, the front
    // panels standing up), a curved brim, seams and a button.
    const lat0 = (lon) => hatLat(lon);
    const crown = headShell(R, {
      lat0, nu: 56, nv: 14,
      out: (lon, v) => R * (0.045 + 0.045 * Math.sin((v * Math.PI) / 2) + 0.04 * Math.max(0, Math.cos(lon)) ** 2 * Math.sin(v * Math.PI)),
    });
    const F = crown.userData.F;
    const seams = [];
    for (let k = 0; k < 6; k++) {
      const lon = -Math.PI + (k / 6) * Math.PI * 2 + Math.PI / 6;
      const pts = [];
      for (let j = 0; j <= 16; j++) {
        const p = F(lon, 0.06 + (j / 16) * 0.93, V());
        pts.push(p.addScaledVector(p.clone().normalize(), 0.0009));
      }
      seams.push(sweep(pts, () => 0.0013, 5));
    }
    const top = F(0, 1, V());
    const button = new THREE.SphereGeometry(R * 0.075, 14, 8).scale(1, 0.55, 1).translate(top.x, top.y + 0.002, top.z);
    out = { crown, edge: rope(shellRow(F, 0), T, true), seams: mergeParts(seams), button, brim: frontBrim(R, F, {}) };
  } else if (type === 'visor') {
    // A head band with a big brim; the top of the head is open (hair shows).
    const band = headShell(R, {
      lat0: (lon) => hatLat(lon, 0.46) - 0.03, lat1: (lon) => hatLat(lon, 0.46) + 0.17, nv: 3, nu: 56,
      out: () => R * 0.045,
    });
    const F = band.userData.F;
    out = {
      crown: band,
      edge: mergeParts([rope(shellRow(F, 0), T, true), rope(shellRow(F, 1), T, true)].map(geoParts)),
      brim: frontBrim(R, F, { B: 1.3, L: 0.8, pitch: 0.14, curl: 0.25 }),
    };
  } else if (type === 'bucket') {
    // Soft round crown on a level rim, a band, and a brim sloping down all the way round.
    const rimLat = (lon) => hatLat(lon, 0.38, 0.1);
    const topY = R * 1.07, ring = R * 0.84;
    const rim = (lon, o) => headPoint(R, lon, rimLat(lon), R * 0.05, o);
    const crown = headShell(R, {
      lat0: rimLat, nu: 56, nv: 14, out: () => R * 0.05,
      warp: (p, lon, v) => {
        rim(lon, p);
        const edge = V(Math.sin(lon) * ring, topY, Math.cos(lon) * ring * 0.96 - R * 0.02);
        if (v <= 0.72) {
          const t = v / 0.72;
          p.lerp(edge, t);
          const bulge = R * 0.08 * Math.sin(Math.PI * t);
          p.x += Math.sin(lon) * bulge; p.z += Math.cos(lon) * bulge;
        } else {
          const t = (v - 0.72) / 0.28;
          p.copy(edge).lerp(V(0, topY + R * 0.03, -R * 0.02), t);
          p.y = topY + R * 0.03 * Math.sin((Math.PI / 2) * t);
        }
      },
      clear: 0.006,
    });
    const F = crown.userData.F;
    const band = headShell(R, {
      lat0: rimLat, nu: 56, nv: 2, out: () => R * 0.05,
      warp: (p, lon, v) => { F(lon, 0.03 + v * 0.14, p); p.addScaledVector(V(Math.sin(lon), 0, Math.cos(lon)), 0.0016); },
      clear: 0.006,
    });
    const root = [], outerPts = [];
    for (let i = 0; i <= 64; i++) {
      const lon = -Math.PI + (i / 64) * Math.PI * 2;
      const r = F(lon, 0, V());
      const h = V(r.x, 0, r.z).normalize();
      const w = R * (0.5 + 0.06 * Math.cos(lon));
      root.push(r.clone().addScaledVector(h, -0.002));
      outerPts.push(r.clone().addScaledVector(h, w).add(V(0, -w * Math.tan(0.34), 0)));
    }
    out = { crown, band, edge: rope(root, 0.003, true), brim: brimSheet(root, outerPts, 0.003, 4, 0.004, true) };
  } else if (type === 'flat') {
    // Flat (ivy) cap: a low crown that slopes forward over a short stiff brim.
    const lat0 = (lon) => hatLat(lon, 0.38, 0.06);
    const crown = headShell(R, {
      lat0, nu: 56, nv: 14,
      out: (lon, v) => R * (0.05 + 0.12 * v),
      warp: (p, lon, v) => {
        // The top runs forward over the brim and is pressed flat, sloping down to the front:
        // a wedge from the side.
        p.z += R * 0.32 * v ** 1.1;
        p.x *= 1 + 0.06 * v;
        const lid = R * 1.02 - 0.42 * p.z, w = R * 0.08, x = (p.y - lid) / w;
        p.y -= 0.88 * w * (x > 20 ? x : Math.log1p(Math.exp(x)));   // a soft (smooth) press
      },
      clear: 0.006,
    });
    const F = crown.userData.F;
    out = { crown, edge: rope(shellRow(F, 0), T, true), brim: frontBrim(R, F, { B: 0.9, L: 0.3, pitch: 0.55, curl: 0.15, sag: 0.002 }) };
  } else if (type === 'crown') {
    // A gold crown sitting on the top of the head, tipped back a touch.
    const lat0 = (lon) => hatLat(lon, 0.62, 0.46);
    const H = R * 0.34;
    const wall = headShell(R, {
      lat0, lat1: lat0, nu: 64, nv: 2, out: () => 0.003, clear: 0.002,
      warp: (p, lon, v) => { const h = V(p.x, 0, p.z).normalize(); p.y += H * v; p.addScaledVector(h, R * 0.1 * v); },
    });
    const F = wall.userData.F;
    const spikes = [], balls = [];
    for (let k = 0; k < 8; k++) {
      const lon = (k / 8) * Math.PI * 2;
      const p = F(lon, 1, V());
      const h = V(p.x, 0, p.z).normalize();
      const dir = V(0, 1, 0).addScaledVector(h, 0.25).normalize();
      const cone = new THREE.ConeGeometry(R * 0.11, R * 0.3, 4, 1).translate(0, R * 0.15, 0);
      const m = new THREE.Matrix4().compose(p, Q().setFromUnitVectors(UP, dir).multiply(Q().setFromAxisAngle(UP, -lon + Math.PI / 4)), V(1, 1, 0.35));
      spikes.push(cone.applyMatrix4(m));
      balls.push(new THREE.SphereGeometry(R * 0.05, 10, 8).translate(...p.clone().addScaledVector(dir, R * 0.31).toArray()));
    }
    const gemAt = F(0, 0.5, V());
    out = {
      crown: wall,
      edge: mergeParts([rope(shellRow(F, 0), 0.004, true), rope(shellRow(F, 1), 0.004, true)].map(geoParts)),
      spikes: mergeGeos(spikes), balls: mergeGeos(balls),
      gem: new THREE.OctahedronGeometry(R * 0.085).scale(1, 1.2, 0.5).translate(gemAt.x, gemAt.y, gemAt.z + 0.004),
    };
  }
  HAT_GEO.set(type, out);
  return out;
}
/** Back to raw arrays (to merge several rope geometries). */
function geoParts(g) {
  return { pos: Array.from(g.attributes.position.array), idx: Array.from(g.index.array) };
}
function mergeGeos(gs) {
  return mergeParts(gs.map((g) => (g.index ? geoParts(g) : geoParts(g.toNonIndexed().setIndex([...Array(g.attributes.position.count).keys()])))));
}

const POSTURE = {
  driver: { handX: 0.012, tilt: 0.56, side: 0.15, handZ: 0.33, stance: 0.215, shift: -0.06, hipY: 0.858, hipZ: -0.1, toeZ: 0.15 },
  wood: { handX: 0.012, tilt: 0.58, side: 0.12, handZ: 0.325, stance: 0.2, shift: -0.045, hipY: 0.857, hipZ: -0.1, toeZ: 0.15 },
  hybrid: { handX: 0.012, tilt: 0.6, side: 0.1, handZ: 0.32, stance: 0.19, shift: -0.03, hipY: 0.856, hipZ: -0.1, toeZ: 0.15 },
  iron: { handX: 0.012, tilt: 0.62, side: 0.08, handZ: 0.315, stance: 0.18, shift: -0.015, hipY: 0.855, hipZ: -0.1, toeZ: 0.15 },
  wedge: { handX: 0.012, tilt: 0.64, side: 0.06, handZ: 0.31, stance: 0.165, shift: 0.0, hipY: 0.855, hipZ: -0.1, toeZ: 0.15 },
  putter: { handX: 0.0, tilt: 0.7, side: 0.03, handZ: 0.3, stance: 0.155, shift: 0.0, hipY: 0.862, hipZ: -0.09, toeZ: 0.15 },
};

// ------------------------------------------------------------------ golfer
export function createGolfer() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(M2Y);
  root.add(body);

  const mats = {
    shirt: cloth(0xffffff), collar: cloth(0x4a9a4a), sleeve: cloth(0x5cb85c), pants: cloth(0xf2f0ea),
    skin: skinMat(0xf6d2b3), head: skinMat(0xffffff), sock: cloth(0xffffff),
    glove: new THREE.MeshStandardMaterial({ color: 0xfbfbf8, roughness: 0.62 }),
    belt: new THREE.MeshStandardMaterial({ color: 0x3e2a1c, roughness: 0.45 }),
    buckle: metal(0xd9dde2, 90),
    shoe: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, vertexColors: true }),
    hat: cloth(0x5cb85c), dark: plastic(0x1e1a18, 60),
    frame: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.1 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.85 }),
  };

  // ---- skeleton and the one-piece body
  const bones = BN.map((n) => {
    const b = new THREE.Bone();
    b.name = n;
    b.matrixAutoUpdate = false;
    body.add(b);
    return b;
  });
  const ONE = V(1, 1, 1);
  const skeleton = new THREE.Skeleton(bones, REST_BONES.map(({ p, q }) => new THREE.Matrix4().compose(p, q, ONE).invert()));
  const skin = new THREE.SkinnedMesh(bodyGeometry(), ZONES.map(() => mats.shirt));
  skin.name = 'golferBody';
  skin.frustumCulled = false;   // limbs swing well outside the rest-pose bounds
  body.add(skin);
  skin.bind(skeleton, new THREE.Matrix4());
  const MORPH = { trousers: 0, sleeves: 1 };
  const _sc = V();
  function setBone(i, p, q, sy = 1) {
    const b = bones[i];
    b.matrix.compose(p, q, _sc.set(1, sy, 1));
    b.matrixWorldNeedsUpdate = true;
  }
  REST_BONES.forEach(({ p, q }, i) => setBone(i, p, q));

  // ---- rigid parts riding on bones
  const headInner = new THREE.Group();
  headInner.position.copy(HEAD_OFF);
  bones[BI.head].add(headInner);
  const head = new THREE.Mesh(shapeHead(new THREE.SphereGeometry(HR, 56, 40), HR), mats.head);
  headInner.add(head);
  NOSE_GEO ||= noseGeometry(HR);
  const nose = new THREE.Mesh(NOSE_GEO, mats.head);   // reads the head texture (skin, mask or fur)
  headInner.add(nose);
  const faceSlot = new THREE.Group();   // glasses
  const hatSlot = new THREE.Group();    // hats, hoods, costume headwear
  headInner.add(faceSlot, hatSlot);
  const backSlot = new THREE.Group();   // capes, packs (rides on the chest bone)
  bones[BI.chest].add(backSlot);
  const tailSlot = new THREE.Group();   // tails (rides on the pelvis bone)
  bones[BI.pelvis].add(tailSlot);

  const leadGrip = new THREE.Mesh(handGeometry('grip', false), mats.glove);
  const leadRelax = new THREE.Mesh(handGeometry('relaxed', false), mats.glove);
  const trailGrip = new THREE.Mesh(handGeometry('grip', true), mats.skin);
  leadRelax.visible = false;
  bones[BI.handL].add(leadGrip, leadRelax);
  bones[BI.handR].add(trailGrip);
  const leadHandSlot = new THREE.Group(), trailHandSlot = new THREE.Group();   // costume gloves, claws
  bones[BI.handL].add(leadHandSlot);
  bones[BI.handR].add(trailHandSlot);

  if (!SHOE_BASE) SHOE_BASE = shoeGeometry();
  const shoes = ['L', 'R'].map((S) => {
    const geo = SHOE_BASE.clone();
    geo.userData.par = SHOE_BASE.userData.par;
    const m = new THREE.Mesh(geo, mats.shoe);
    m.position.copy(SHOE_ANKLE).negate();
    bones[BI['foot' + S]].add(m);
    return m;
  });

  const bk = bodyGeometry().userData.buckle.clone().sub(REST.pelvis);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.026, 0.006), mats.buckle);
  buckle.position.copy(bk).add(V(0, 0, 0.001));
  bones[BI.pelvis].add(buckle);

  // ---- swing rig
  const swingPivot = new THREE.Group();   // at the shoulder centre, oriented to the swing plane
  body.add(swingPivot);
  const swing = new THREE.Group();        // rotation.z = arm swing angle
  swingPivot.add(swing);
  const wrist = new THREE.Group();        // at the lead hand; rotation.z = wrist hinge
  swing.add(wrist);
  const clubHolder = new THREE.Group();   // club in head frame
  wrist.add(clubHolder);
  const handHolder = new THREE.Group();   // the hands' frame: the club at address, never twirled
  wrist.add(handHolder);
  const faceMark = new THREE.Object3D();
  clubHolder.add(faceMark);

  // ---- state
  const clubCache = new Map();
  let club = null, clubId = null, posture = POSTURE.iron;
  const addr = {
    ball: V(), P: V(), Q: Q(), clubQuat: Q(), pelvis: V(), feet: [V(), V()], footYaw: [0, 0], radius: 1, sh: [V(), V()], wrist: V(),
    imp: { d: V(), th: 0, h: 0 },
  };
  const handLocal = [new THREE.Matrix4(), new THREE.Matrix4()];   // hands on the grip (handHolder space)
  let angle = 0, twirl = 0, putter = false, idle = false, stretch = 1, _phase = 'back';
  const groundOff = [0, 0];

  function setClub(id) {
    if (id === clubId) return;
    clubId = id;
    if (club) clubHolder.remove(club.group);
    if (!clubCache.has(id)) clubCache.set(id, buildClub(id));
    club = clubCache.get(id);
    clubHolder.add(club.group);
    putter = club.kind === 'putter';
    posture = POSTURE[club.kind];
    computeAddress();
  }

  // ---------------------------------------------------------------- body solver
  const st = {
    pP: V(), qP: Q(), pS1: V(), qS1: Q(), pS2: V(), qS2: Q(), pC: V(), qC: Q(), pN: V(), qN: Q(), pH: V(), qH: Q(),
  };
  const OFF = {
    s1: REST.spine1.clone().sub(REST.pelvis), s2: REST.spine2.clone().sub(REST.spine1), c: REST.chest.clone().sub(REST.spine2),
    n: REST.neck.clone().sub(REST.chest), h: REST.head.clone().sub(REST.neck),
    hip: [REST.hip.clone().sub(REST.pelvis), mx(REST.hip).sub(REST.pelvis)],
    clav: [REST.clav.clone().sub(REST.chest), mx(REST.clav).sub(REST.chest)],
    sh: [REST.shoulder.clone().sub(REST.clav), mx(REST.shoulder).sub(mx(REST.clav))],
  };
  const _e = new THREE.Euler(), _v1 = V(), _v2 = V(), _v3 = V(), _q1 = Q(), _q2 = Q(), _q3 = Q(), IDQ = Q();

  // Modelled on the classic tour-pro move: a wide one-piece takeaway (shoulders, arms and
  // club moving away together); a big shoulder turn (~95 degrees) over a restricted hip turn
  // (~42) with the head steady; the downswing started by the lower body (hips unwind and
  // bump toward the target, a little knee-flex squat) while the arms and wrists hold their
  // angle; hips ~40 degrees open at impact with the hands ahead of the ball and the lead
  // leg posting up; both arms extended well past impact with the spine still bent over;
  // then a tall, balanced finish facing the target with the trail foot up on its toe.
  // All the numbers live in SW (module level) so the golfer lab can tune them live.
  let topA = 2.6;   // how far back the last backswing went (sets up the downswing)
  function backPose(b, ps) {
    const T = SW.top, k = smoothstep(0, 2.7, b);
    // One-piece takeaway: the shoulders turn from the very first move, easing into the top.
    const one = Math.sin((Math.PI / 2) * clamp(b / SW.topAt, 0, 1));
    return {
      turn: T.turn * one,
      hipTurn: T.hip * smoothstep(0.3, 2.6, b),          // hips resist early in the takeaway
      tilt: ps.tilt + T.tilt * k,
      side: ps.side + T.side * k,                        // a touch of tilt away from the target
      shiftX: T.shift * k, heel: 0, dy: T.dy * k, roll: T.roll * k,
      leadKnee: T.knee * smoothstep(0.6, 2.6, b),        // lead knee points in behind the ball
      trailKnee: 0,
    };
  }
  function followPose(f, ps) {
    const I = SW.imp, F = SW.fin;
    const up = smoothstep(F.upFrom, F.upTo, f);          // stays in posture through the release
    return {
      // The chest keeps turning hard through the ball (ease-out), so the arms stay extended in
      // front of it instead of folding.
      turn: lerp(I.turn, F.turn, easeOut(clamp(f / F.turnTo, 0, 1), F.turnPow)),
      hipTurn: lerp(I.hip, F.hip, easeOut(clamp(f / F.hipTo, 0, 1), F.turnPow)),
      tilt: lerp(ps.tilt + I.tilt, F.tilt, up),          // then stands up tall
      side: lerp(ps.side + I.side, F.side, smoothstep(0.4, 2.3, f)),
      shiftX: lerp(I.shift, F.shift, smoothstep(0, 1.4, f)),
      heel: lerp(I.heel, 1, smoothstep(0, 1.35, f)),    // trail heel already peeling up at impact
      dy: lerp(I.dy, F.dy, up),
      roll: lerp(I.roll, F.roll, smoothstep(0.3, 2, f)), // lead hip up: the lead leg posts
      leadKnee: lerp(I.knee, F.knee, smoothstep(0, 1, f)),   // lead leg posts up
      trailKnee: 0.35,                                   // trail knee kicks in toward the target
    };
  }
  function bodyAt(a, ph, ps) {
    const back = Math.max(0, -a), thru = Math.max(0, a);
    if (ph === 'down') {
      // d: 0 at the top -> 1 at impact. The club accelerates (angle ~ 1 - u^2), so u ~ time
      // through the downswing: hips and the bump lead, the shoulders and arms follow late.
      const T = backPose(topA, ps);
      const d = clamp(1 - back / topA, 0, 1), u = Math.sqrt(d);
      const hd = smoothstep(0, SW.hipLead, u), sd = d ** SW.shLag;
      const imp = followPose(0, ps);
      return {
        turn: lerp(T.turn, imp.turn, sd),
        hipTurn: lerp(T.hipTurn, imp.hipTurn, hd),
        tilt: lerp(T.tilt, imp.tilt, u),
        side: lerp(T.side, imp.side, smoothstep(0.1, 1, u)),
        shiftX: lerp(T.shiftX, imp.shiftX, smoothstep(0, 0.6, u)),
        heel: imp.heel * smoothstep(0.75, 1, u),
        roll: lerp(T.roll, imp.roll, smoothstep(0.35, 1, u)),
        // The squat: sit down into the ground early, then push up (post) through impact.
        dy: lerp(T.dy, imp.dy, smoothstep(0.7, 1, u)) - SW.squat * Math.sin(Math.PI * clamp(u / 0.98, 0, 1)) ** 1.2,
        leadKnee: lerp(T.leadKnee, imp.leadKnee, smoothstep(0, 0.6, u)),
        trailKnee: lerp(T.trailKnee, imp.trailKnee, smoothstep(0.2, 0.9, u)),
      };
    }
    if (a < 0) return backPose(back, ps);
    if (ph === 'follow') return followPose(thru, ps);
    // A static pose past address (previews, walking back to address): blend in from address.
    const A = backPose(0, ps), F = followPose(thru, ps), w = smoothstep(0, 0.35, thru);
    const out = {};
    for (const k in A) out[k] = lerp(A[k], F[k], w);
    return out;
  }
  function bodyParams(a, ph) {
    const ps = posture;
    if (idle) return { turn: 0.1, hipTurn: 0.06, tilt: 0.05, side: -0.03, shiftX: 0, heel: 0, dy: 0, roll: 0, leadKnee: 0, trailKnee: 0 };
    if (putter) {
      // Pendulum: the shoulders rock (lead shoulder down going back, up going through) about
      // the axis that points from the chest at the ball, so the arms and hands move as one
      // triangle; the hips and legs stay quiet. (Turning about the spine instead swung the
      // shoulders in and out and the arms crossed over.)
      return { turn: 0, rock: clamp(a * SW.puttRock, -0.6, 0.6), hipTurn: 0, tilt: ps.tilt, side: ps.side, shiftX: 0, heel: 0, dy: 0, roll: 0, leadKnee: 0, trailKnee: 0 };
    }
    if (ph === 'back' && a < 0) topA = Math.max(0.3, -a);
    return bodyAt(a, ph, posture);
  }

  const _qRock = new THREE.Quaternion(), _axRock = V();
  /** Pelvis, spine, chest, neck: an FK chain, the twist shared out along the spine. */
  function solveTorso(P) {
    const { pP, qP, pS1, qS1, pS2, qS2, pC, qC } = st;
    if (idle) pP.set(0, REST.pelvis.y - 0.008, -0.012);
    else pP.set(addr.pelvis.x + P.shiftX, addr.pelvis.y + P.dy - 0.012 * P.heel, addr.pelvis.z + 0.02 * P.heel);
    // The hips hinge forward (most of the spine angle), then turn about the vertical.
    qP.setFromEuler(_e.set(P.tilt * 0.8, P.hipTurn, P.side * 0.3 + P.roll, SW.pelOrder));
    // Shoulders turn about the tilted spine.
    qC.setFromEuler(_e.set(P.tilt, P.turn, P.side, 'ZXY'));
    qS1.slerpQuaternions(qP, qC, 0.32);
    qS2.slerpQuaternions(qP, qC, 0.66);
    pS1.copy(OFF.s1).applyQuaternion(qP).add(pP);
    pS2.copy(OFF.s2).applyQuaternion(qS1).add(pS1);
    pC.copy(OFF.c).applyQuaternion(qS2).add(pS2);
    if (P.rock) {
      // Putting stroke: the chest turns about the putter's own pivot and axis (the swing
      // plane's normal through the shoulder centre), so shoulders, arms, hands and putter
      // move as one piece and the arms keep their shape through the stroke.
      _qRock.setFromAxisAngle(_axRock.set(0, 0, 1).applyQuaternion(addr.Q), P.rock);
      qC.premultiply(_qRock);
      pC.sub(addr.P).applyQuaternion(_qRock).add(addr.P);
      qS2.slerpQuaternions(qS1, qC, 0.5);
    }
    st.pN.copy(OFF.n).applyQuaternion(qC).add(pC);
  }
  /** Shoulder joint before the clavicle reaches (for the swing pivot and IK start). */
  function shoulderBase(s, out) {
    out.copy(OFF.clav[s]).applyQuaternion(st.qC).add(st.pC);
    return out.add(_v3.copy(OFF.sh[s]).applyQuaternion(st.qC));
  }

  /** Lay out the address position for the current club. */
  function computeAddress() {
    const ps = posture;
    addr.pelvis.set(ps.shift * 0.5 * BS, ps.hipY * BS, ps.hipZ * BS);
    addr.feet[0].set((-ps.stance + ps.shift) * BS, 0, ps.toeZ * BS);   // trail toe
    addr.feet[1].set((ps.stance + ps.shift) * BS, 0, ps.toeZ * BS);    // lead toe
    addr.footYaw = [-0.12, 0.32];                                       // lead foot flared
    const wasIdle = idle;
    idle = false;
    solveTorso(bodyParams(0, 'back'));
    shoulderBase(0, addr.sh[0]); shoulderBase(1, addr.sh[1]);
    const sc = addr.sh[0].clone().add(addr.sh[1]).multiplyScalar(0.5);
    // Club placement: put the head frame so the lead grip lands at the hands (x, z) with the
    // sole on the ground; the hand height falls out of the club's length and lie.
    const leadHandPos = V((ps.handX + ps.shift * 0.3) * BS, 0, ps.handZ * BS);
    const g = club.leadGrip;
    const O = V(leadHandPos.x - g.x, 0, leadHandPos.z - g.z);
    addr.ball.copy(O).add(club.ball);
    const F = O.clone().add(club.face);
    // Swing pivot at the shoulder centre; plane contains the target line and the face.
    addr.P.copy(sc);
    const ey = sc.clone().sub(F).normalize();
    const ex = V(1, 0, 0).addScaledVector(ey, -ey.x).normalize();
    const ez = V().crossVectors(ex, ey);
    addr.Q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, ey, ez));
    addr.radius = sc.distanceTo(F);
    const inv = addr.Q.clone().invert();
    const wristLocal = O.clone().add(g).sub(addr.P).applyQuaternion(inv);
    wrist.position.copy(wristLocal);
    addr.wrist.copy(wristLocal);
    const clubLocal = O.clone().sub(addr.P).applyQuaternion(inv).sub(wristLocal);
    for (const h of [clubHolder, handHolder]) { h.position.copy(clubLocal); h.quaternion.copy(inv); }
    addr.clubQuat.copy(inv);
    faceMark.position.copy(club.face);
    // Impact with the hands ahead: the swing centre moves `press` toward the target (and a
    // little along the plane), the wrists keep `lag` of their angle, and the arm angle is
    // solved so the clubface still meets the ball exactly. Everything turns about the
    // plane's normal, so it is a flat problem in the plane's x / y.
    {
      const sP = putter ? 0 : SW.press[club.kind] * BS, h = putter ? 0 : SW.lag[club.kind];
      const W2 = wristLocal, F0 = O.clone().add(club.face).sub(addr.P).applyQuaternion(inv);
      const C2 = F0.clone().sub(W2);
      const xh = V(1, 0, 0).applyQuaternion(inv);                   // the target direction, in the plane
      const Rx = W2.x + C2.x * Math.cos(h) - C2.y * Math.sin(h), Ry = W2.y + C2.x * Math.sin(h) + C2.y * Math.cos(h);
      const rho = Math.hypot(Rx, Ry);
      const ax = F0.x - sP * xh.x, ay = F0.y - sP * xh.y;
      const disc = Math.max(0, rho * rho - ax * ax);
      const v1 = ay - Math.sqrt(disc), v2 = ay + Math.sqrt(disc);
      const v = Math.abs(v1) < Math.abs(v2) ? v1 : v2;               // pivot offset along the plane's y
      addr.imp.d.copy(xh).multiplyScalar(sP).add(V(0, v, 0)).applyQuaternion(addr.Q);
      addr.imp.h = h;
      addr.imp.th = Math.atan2(ay - v, ax) - Math.atan2(Ry, Rx);
    }
    // The grip (club head frame): lead hand with the back of the hand to the target, turned
    // a little "strong" so two knuckles show; trail hand its mirror image, palm to the
    // target, so both thumbs sit on top pointing down the shaft and the trail palm covers
    // the lead thumb.
    const gd = club.u.clone().normalize().negate();                         // down the shaft
    const n = V(1, 0, 0).addScaledVector(gd, -gd.x).normalize();             // toward the target
    const upP = V(0, 1, 0).addScaledVector(gd, -gd.y).addScaledVector(n, -n.y).normalize();
    const Zl = n.clone().addScaledVector(upP, putter ? 0.05 : 0.24).normalize();
    const h = V().crossVectors(Zl, gd);
    const c = Math.cos(GRIP_ANGLE), s = Math.sin(GRIP_ANGLE);
    const X = gd.clone().multiplyScalar(c).addScaledVector(h, -s), Y = gd.clone().multiplyScalar(s).addScaledVector(h, c);
    const at = (grip, x, y, z) => grip.clone().addScaledVector(x, -ROD_P.x).addScaledVector(y, -ROD_P.y).addScaledVector(z, -ROD_P.z);
    handLocal[0].makeBasis(X, Y, Zl).setPosition(at(club.leadGrip, X, Y, Zl));
    const M = (v) => v.clone().addScaledVector(n, -2 * v.dot(n));
    const mX = M(X), mY = M(Y), mZ = M(Zl);
    handLocal[1].makeBasis(mX.clone().negate(), mY, mZ).setPosition(at(club.trailGrip, mX, mY, mZ));
    idle = wasIdle;
    applySwing();
  }

  // ---------------------------------------------------------------- swing
  const _qa = Q(), _qb = Q(), _pv = V(), XAX = V(1, 0, 0);
  /** How far the swing plane is turned about the vertical (0 through impact). */
  function planeYaw(a) {
    if (putter) return 0;
    const top = SW.yawTop * smoothstep(1.4, 2.7, topA);
    if (a < 0) {
      if (_phase === 'down') return top * smoothstep(0.35, 1, -a / topA);
      return SW.yawTop * smoothstep(1.4, 2.7, -a);
    }
    return _phase === 'follow' || a > 0.4 ? SW.yawFin * smoothstep(SW.yawFinOn[0], SW.yawFinOn[1], a) : 0;
  }
  /** How far the swing plane is stood up about the target line (0 through impact). */
  function planeTilt(a) {
    if (putter) return 0;
    if (a < 0) {
      if (_phase === 'down') return SW.tiltTop * smoothstep(0.8, 2.6, topA) * smoothstep(0.35, 1, -a / topA);
      return SW.tiltTop * smoothstep(0.8, 2.6, -a);
    }
    return _phase === 'follow' || a > 0.4 ? SW.tiltFin * smoothstep(0.8, 2.5, a) : 0;
  }
  /** How much of the impact set-up (hands ahead, shaft lean) applies at this point. */
  function impactW(a) {
    if (putter || idle) return 0;
    if (_phase === 'down') return 1 - smoothstep(0, 1.5, -a);
    if (_phase === 'follow') return 1 - smoothstep(0, 1.1, a);
    return 0;
  }

  function handsFromRig() {
    for (const o of [swingPivot, swing, wrist, clubHolder, handHolder]) o.updateMatrix();
    rigM.copy(swingPivot.matrix).multiply(swing.matrix).multiply(wrist.matrix).multiply(handHolder.matrix);
    for (let s = 0; s < 2; s++) _hm.multiplyMatrices(rigM, handLocal[s]).decompose(handP[s], handQ[s], _sc);
  }
  function armAngle(a) {
    if (putter || a >= -0.8) return a;
    const b = -a, b0 = 0.8, w = 0.7, k = SW.armK;   // smooth (C1) ease from 1:1 to (1 - k):1
    return -(b < b0 + w ? b - (k * (b - b0) ** 2) / (2 * w) : b - k * (b - b0 - w / 2));
  }
  const rigM = new THREE.Matrix4(), _hm = new THREE.Matrix4();
  const handP = [V(), V()], handQ = [Q(), Q()];
  const footP = [V(), V()], footQ = [Q(), Q()], toeP = V();
  const E = V(), Sh = V(), clavP = V(), pole = V(), dir = V(), Xh = V(), Kn = V(), hipJ = V(), look = V();
  const qClav = Q(), qU = Q(), qF = Q(), qT = Q(), qD = Q();
  // bend: how hard the elbow is aimed so the forearm runs into the hand (no hooked wrist);
  // stronger at address, easing back to `bend` as a full swing gets going (more there flips
  // the elbow in the follow-through). Putting aims the elbows out and back toward the hips
  // (puttOut / puttBack) so the arms hang in a Y from the shoulders, not crossed in front.
  const WP = { def: 0.3, bend: 0.5, bendAddr: 0.8, bendPutt: 0.3, roll: 0.2, puttOut: 1.0, puttBack: 0.7 };
  const NEUTRAL = [V(0.25, -1, 0.3).normalize(), V(-0.25, -1, 0.3).normalize()];

  const _m = V(), _c0 = V(), _c1 = V(), _u = V(), _t = V();
  /** Move the swing pivot (by weight w) so both hands are at arm's length from their shoulders. */
  function armsReach(w) {
    _m.addVectors(handP[0], handP[1]).multiplyScalar(0.5);
    const L = UPPER_ARM + FOREARM, R0 = L * SW.extR[0], R1 = L * SW.extR[1];   // (the clavicles reach a little further)
    shoulderBase(0, _c0).sub(handP[0]).add(_m);   // where the midpoint must be R0 from
    shoulderBase(1, _c1).sub(handP[1]).add(_m);
    _u.subVectors(_c1, _c0);
    const d = _u.length();
    if (d < 1e-5) return false;
    _u.divideScalar(d);
    const x = (d * d + R0 * R0 - R1 * R1) / (2 * d), r2 = R0 * R0 - x * x;
    if (r2 <= 0) return false;
    _c0.addScaledVector(_u, x);                     // centre of the circle of solutions
    _t.subVectors(_m, _c0);
    _t.addScaledVector(_u, -_t.dot(_u));
    if (_t.lengthSq() < 1e-10) return false;
    _t.setLength(Math.sqrt(r2)).add(_c0).sub(_m);   // shift from the midpoint to the circle
    swingPivot.position.addScaledVector(_t, w);
    return true;
  }

  function applySwing() {
    if (!club) return;
    const a = idle ? 0 : angle;
    // The arms swing a bit less than the club high in the backswing (the wrists make up
    // the rest), so the lead arm stays across the chest instead of reaching for the sky.
    const iw = impactW(a);
    swing.rotation.z = armAngle(a) + addr.imp.th * iw;
    let hinge = 0;
    if (!putter && !idle) {
      // Wide takeaway: the wrists only set once the hands pass hip height; in the downswing
      // they hold the angle (lag) and release late, the shaft still leaning forward at impact.
      const set = (b) => SW.hinge * smoothstep(SW.hingeOn[0], SW.hingeOn[1], b);
      if (a < 0) hinge = _phase === 'down' ? -set(topA) * smoothstep(0.05, 0.75, (-a / topA) * 2.2) : -set(-a);
      else hinge = SW.rehinge * smoothstep(0.6, 2.4, a);
      hinge += addr.imp.h * iw;
    }
    wrist.rotation.z = hinge;
    wrist.position.copy(addr.wrist);
    // Club twirl: spin about the shaft through the lead hand.
    if (twirl) {
      _qa.setFromAxisAngle(club.u, twirl);
      clubHolder.quaternion.copy(addr.clubQuat).multiply(_qa);
      const g = club.leadGrip;
      const off = g.clone().sub(g.clone().applyQuaternion(_qa)).applyQuaternion(addr.clubQuat);
      clubHolder.position.copy(handHolder.position).add(off);
    } else {
      clubHolder.quaternion.copy(addr.clubQuat);
      clubHolder.position.copy(handHolder.position);
    }
    const P = bodyParams(a, _phase);
    solveTorso(P);
    if (idle) {
      // Leaning on the club: head on the ground by the trail foot, trail hand on the grip.
      const hand = V(-0.255, 0.735, 0.1).multiplyScalar(BS);
      const reach = club.trailGrip.length() - 0.03;
      const uy = clamp((hand.y - 0.01) / reach, 0.5, 0.995);
      const uT = V(0.3, uy * 2.2, -0.28).normalize();
      const q1 = Q().setFromUnitVectors(club.u.clone().normalize(), uT);
      const T = hand.clone().sub(club.trailGrip.clone().applyQuaternion(q1));
      const Qp = q1.clone().multiply(addr.Q);
      swingPivot.quaternion.copy(Qp);
      const local = wrist.position.clone().add(handHolder.position).applyQuaternion(Qp);
      swingPivot.position.copy(T).sub(local);
    } else {
      // The swing plane turns a little with the body away from impact, so the hands get
      // up behind the trail shoulder at the top and wrap round to a high finish.
      const yaw = planeYaw(a), pt = planeTilt(a);
      if (yaw || pt) {
        // Turn the plane about the vertical through the hips, and stand it up a little about
        // the target line through the shoulders (hands high at the top and at the finish).
        _qa.setFromAxisAngle(UP, yaw).multiply(_qb.setFromAxisAngle(XAX, pt));
        _pv.set(addr.pelvis.x, addr.P.y, addr.pelvis.z);
        swingPivot.position.copy(addr.P).sub(_pv).applyQuaternion(_qa.setFromAxisAngle(UP, yaw)).add(_pv);
        swingPivot.quaternion.setFromAxisAngle(UP, yaw).multiply(_qb).multiply(addr.Q);
      } else {
        swingPivot.position.copy(addr.P);
        swingPivot.quaternion.copy(addr.Q);
      }
      if (iw) swingPivot.position.addScaledVector(addr.imp.d, iw);
    }
    handsFromRig();
    if (!idle && !putter && Math.abs(a) > 0.05) {
      // Keep both hands within reach of their shoulders: away from impact the arms swing on
      // a body that is turning and shifting under them, so pull the hands in along the arc's
      // radius (the arms fold toward the chest) rather than stretching an arm. Exactly the
      // address radius near impact, so the clubface still meets the ball.
      _v1.copy(addr.wrist).applyQuaternion(swing.quaternion).applyQuaternion(swingPivot.quaternion);   // dP/dk
      let k = 1;
      for (let s = 0; s < 2; s++) {
        const A = shoulderBase(s, _v2).negate().add(handP[s]).sub(_v1);   // hand at k = 0, from the shoulder
        const R = (UPPER_ARM + FOREARM) * (s === 0 ? 0.985 : 0.97);
        const b = A.dot(_v1), dd = _v1.lengthSq(), c = A.lengthSq() - R * R;
        const disc = b * b - dd * c;
        if (disc > 0) k = Math.min(k, (-b + Math.sqrt(disc)) / dd);
      }
      k = Math.max(0.7, k);
      if (k !== 1) {
        wrist.position.copy(addr.wrist).multiplyScalar(lerp(1, k, smoothstep(0.05, 1.1, Math.abs(a))));
        handsFromRig();
      }
      // Through the release both arms are fully extended: slide the swing so the hands sit
      // at arm's length from BOTH shoulders (the nearest such spot), fading in after impact
      // and out as the arms fold into the finish.
      const xw = _phase === 'follow' ? SW.extW * smoothstep(0.05, 0.5, a) * (1 - smoothstep(SW.extEnd[0], SW.extEnd[1], a)) : 0;
      if (xw > 0 && armsReach(xw)) handsFromRig();
    }
    if (idle) {
      // Lead hand resting on the hip, fingers forward, elbow out.
      const Y = V(0.05, -0.5, 0.86).normalize(), Zd = V(1, 0.15, -0.1).addScaledVector(Y, -0.0).normalize();
      quatYX(Y, V().crossVectors(Y, Zd), handQ[0]);
      const palm = V(0.168, 0.06, 0.0).multiplyScalar(BS).applyQuaternion(st.qP).add(st.pP);
      handP[0].copy(palm).addScaledVector(Y, -0.048 * HS).addScaledVector(V(0, 0, 1).applyQuaternion(handQ[0]), 0.018);
    }
    leadGrip.visible = !idle;
    leadRelax.visible = idle;

    // ---- feet and legs
    for (let s = 0; s < 2; s++) {
      // s 0 = lead (left), s 1 = trail (right). addr.feet[0] is the trail toe.
      const lead = s === 0;
      const heel = lead ? 0 : P.heel;
      if (idle) {
        toeP.set((lead ? 0.125 : -0.125) * BS, groundOff[lead ? 1 : 0], 0.13 * BS);
        footQ[s].setFromEuler(_e.set(0, lead ? 0.22 : -0.22, 0, 'YXZ'));
      } else {
        const ft = addr.feet[lead ? 1 : 0];
        toeP.set(ft.x + 0.06 * heel, groundOff[lead ? 1 : 0], ft.z + 0.012 * heel);
        footQ[s].setFromEuler(_e.set(1.05 * heel, addr.footYaw[lead ? 1 : 0] + (lead ? 0.25 * P.heel : 0.55 * heel), 0, 'YXZ'));
      }
      footP[s].copy(SHOE_ANKLE).applyQuaternion(footQ[s]).add(toeP);
      hipJ.copy(OFF.hip[s]).applyQuaternion(st.qP).add(st.pP);
      const sx = lead ? 1 : -1;
      if (idle) pole.set(sx * 0.15, 0.1, 1);
      else {
        pole.set(sx * 0.25, 0.1, 1);
        if (lead) pole.x -= P.leadKnee; else pole.x += 1.6 * heel + P.trailKnee;
      }
      solveIK(hipJ, footP[s], THIGH, SHIN, pole, Kn);
      dir.subVectors(footP[s], hipJ).normalize();
      limbQuat(dir, pole, _q1, Xh);
      const S = lead ? 'L' : 'R';
      setBone(BI['thigh' + S], hipJ, quatYX(_v1.subVectors(Kn, hipJ).normalize(), Xh, _q1));
      setBone(BI['shin' + S], Kn, quatYX(_v1.subVectors(footP[s], Kn).normalize(), Xh, _q2));
      setBone(BI['foot' + S], footP[s], footQ[s]);
    }

    // ---- arms: clavicles reach a little toward the hands, then two-bone IK to the wrists
    stretch = 1;
    const qCinv = _q3.copy(st.qC).invert();
    for (let s = 0; s < 2; s++) {
      const S = s === 0 ? 'L' : 'R', sx = s === 0 ? 1 : -1;
      clavP.copy(OFF.clav[s]).applyQuaternion(st.qC).add(st.pC);
      shoulderBase(s, Sh);
      _v1.subVectors(handP[s], Sh).normalize().applyQuaternion(qCinv);
      qD.setFromUnitVectors(NEUTRAL[s], _v1);
      qClav.slerpQuaternions(IDQ, qD, idle ? 0.08 : putter ? SW.clavPutt[s] : SW.clav[s]).premultiply(st.qC);
      Sh.copy(OFF.sh[s]).applyQuaternion(qClav).add(clavP);
      // Elbow direction: mostly what the hand's roll asks for (so the forearm doesn't
      // corkscrew), blended with "elbows down toward the hips".
      dir.subVectors(handP[s], Sh).normalize();
      if (idle) pole.set(sx * 1, -0.25, s === 0 ? -0.6 : 0.1);
      else {
        pole.set(sx * (putter ? WP.puttOut : 0.15), -1, putter ? -WP.puttBack : -0.35);
        // Trail elbow tucks behind going back; lead elbow folds down into the finish.
        if (s === 1) pole.lerp(_v3.set(-0.3, -1, -0.6), smoothstep(0.7, 1.3, -a));
        else pole.lerp(_v3.set(0.3, -1, -0.5), smoothstep(0.7, 1.3, a));
      }
      pole.addScaledVector(dir, -pole.dot(dir)).normalize().multiplyScalar(WP.def);
      // Where the elbow would sit if the forearm ran straight into the hand.
      _v2.set(0, -FOREARM, 0).applyQuaternion(handQ[s]).add(handP[s]).sub(Sh);
      _v2.addScaledVector(dir, -_v2.dot(dir));
      pole.addScaledVector(_v2, (putter ? WP.bendPutt : lerp(WP.bendAddr, WP.bend, smoothstep(0.15, 0.9, Math.abs(a)))) / FOREARM);   // fades out (no flip) as the offset vanishes
      // The elbow plane the hand's roll asks for (so the forearm doesn't corkscrew).
      qF.copy(handQ[s]).multiply(REL0_INV[s]);
      _v2.set(1, 0, 0).applyQuaternion(qF).cross(dir);
      pole.addScaledVector(_v2, WP.roll);
      stretch = Math.max(stretch, solveIK(Sh, handP[s], UPPER_ARM, FOREARM, pole, E));
      limbQuat(dir, pole, _q1, Xh);
      quatYX(_v1.subVectors(E, Sh).normalize(), Xh, qU);
      quatYX(_v1.subVectors(handP[s], E).normalize(), Xh, qF);
      // Forearm roll: half in the twist bone, the rest at the wrist.
      _q1.copy(qF).invert().multiply(handQ[s]).multiply(REL0_INV[s]);
      let tw = 2 * Math.atan2(_q1.y, _q1.w);
      if (tw > Math.PI) tw -= Math.PI * 2; else if (tw < -Math.PI) tw += Math.PI * 2;
      qT.setFromAxisAngle(UP, tw * 0.5).premultiply(qF);
      const sy = E.distanceTo(Sh) / UPPER_ARM;
      setBone(BI['clav' + S], clavP, qClav);
      setBone(BI['uarm' + S], Sh, qU, sy);
      setBone(BI['farm' + S], E, qF, handP[s].distanceTo(E) / FOREARM);
      setBone(BI['twist' + S], E, qT, handP[s].distanceTo(E) / FOREARM);
      setBone(BI['hand' + S], handP[s], handQ[s]);
    }

    // ---- head: eyes on the ball until well after impact, then watch the shot
    if (idle) look.set(0.15, 1.15, 3);
    else {
      look.copy(addr.ball);
      const watch = putter ? smoothstep(0.45, 0.95, a) : smoothstep(SW.watch[0], SW.watch[1], a);
      if (watch > 0) look.lerp(_v1.set(addr.ball.x + 25, putter ? 0 : 8, addr.ball.z + 3), watch);
    }
    const hc = _v2.copy(HEAD_OFF).applyQuaternion(st.qC).add(st.pN).add(_v3.copy(OFF.h).applyQuaternion(st.qC));
    const fz = _v1.subVectors(look, hc).normalize();
    const upC = V(0, 1, 0).applyQuaternion(st.qC);
    const fx = V().crossVectors(upC, fz).normalize(), fy = V().crossVectors(fz, fx);
    _q1.setFromRotationMatrix(_bm.makeBasis(fx, fy, fz));
    if (!idle) _q1.multiply(_q2.setFromAxisAngle(V(1, 0, 0), -0.36 * (1 - 0.6 * smoothstep(SW.watch[0], SW.watch[1], a))));   // eyes do part of the looking down
    // Keep the head within what a neck can do relative to the chest.
    _q2.copy(st.qC).invert().multiply(_q1);
    const ang = 2 * Math.acos(clamp(Math.abs(_q2.w), 0, 1));
    if (ang > 1.4) _q2.slerp(IDQ, 1 - 1.4 / ang);
    st.qH.copy(st.qC).multiply(_q2);
    st.qN.slerpQuaternions(st.qC, st.qH, 0.45);
    st.pH.copy(OFF.h).applyQuaternion(st.qN).add(st.pN);

    setBone(BI.pelvis, st.pP, st.qP);
    setBone(BI.spine1, st.pS1, st.qS1);
    setBone(BI.spine2, st.pS2, st.qS2);
    setBone(BI.chest, st.pC, st.qC);
    setBone(BI.neck, st.pN, st.qN);
    setBone(BI.head, st.pH, st.qH);
  }

  /** a: arm swing angle (rad). Negative = backswing, positive = follow-through. */
  function setSwing(a, p = a < 0 ? 'back' : 'through') {
    angle = a;
    _phase = p;
    applySwing();
  }
  function setTwirl(t) { twirl = t; applySwing(); }
  /** Standing "showroom" pose for the Locker. */
  function setIdle(on) {
    if (idle === on) return;
    idle = on;
    applySwing();
  }
  /** World position of the clubface centre (for the ball-contact guard). */
  function faceWorld(out = V()) {
    root.updateMatrixWorld(true);
    return faceMark.getWorldPosition(out);
  }

  // ---------------------------------------------------------------- outfits
  function setZones(m) {
    if (m && m.isMaterial) { for (let i = 0; i < ZONES.length; i++) skin.material[i] = m; return; }
    for (const k in m) if (k in Z && m[k]) skin.material[Z[k]] = m[k];
  }
  function setMorph(name, v) { skin.morphTargetInfluences[MORPH[name]] = v; }
  function setHands(m) {
    leadGrip.material = leadRelax.material = m || mats.glove;
    trailGrip.material = m || mats.skin;
  }
  function applyFabric(mat, item) {
    const tex = patternTexture(item);
    mat.map = tex;
    mat.color.setHex(tex ? 0xffffff : item.color);
    mat.needsUpdate = true;
  }

  let hatType = 'cap';
  function setOutfit(eqIn) {
    const costume = COSTUMES.find((c) => c.id === eqIn.costume && c.id !== 'none') || null;
    // A costume overrides hair/beard where it needs to (Santa's white beard).
    const eq = costume ? { ...eqIn, beard: costume.beard || eqIn.beard, hairColor: costume.hairColor || eqIn.hairColor } : eqIn;
    const shirt = SHIRTS.find((s) => s.id === eq.shirt) || SHIRTS[0];
    const trim = new THREE.Color(shirt.pattern ? shirt.color2 ?? shirt.color : shirt.color).multiplyScalar(0.86).getHex();
    mats.shirt.map = shirtTexture(shirt, trim, SHIRT_LAYOUT);
    mats.shirt.color.setHex(0xffffff);
    mats.shirt.needsUpdate = true;
    mats.collar.map = null;
    mats.collar.color.setHex(trim);
    mats.collar.needsUpdate = true;
    applyFabric(mats.sleeve, shirt);
    const pants = PANTS.find((s) => s.id === eq.pants) || PANTS[0];
    applyFabric(mats.pants, pants);
    const skinC = SKINS[eq.skin ?? 0] ?? SKINS[0];
    mats.skin.color.setHex(skinC);
    const hairC = (HAIR_COLORS.find((h) => h.id === eq.hairColor) || HAIR_COLORS[0]).color;
    const beard = eq.beard || 'none';
    mats.head.map = faceTexture({ skin: skinC, hair: hairC, beard });
    mats.head.color.setHex(0xffffff);
    mats.head.needsUpdate = true;
    mats.belt.color.setHex(0x3e2a1c);
    // Shorts: bare knees and shins with a crew sock; long trousers cover the whole leg.
    const sh = !!pants.shorts;
    setZones({
      hips: mats.pants, belt: mats.belt, shirt: mats.shirt, collar: mats.collar, neck: mats.skin,
      sleeve: mats.sleeve, arm: mats.skin, thigh: mats.pants, shin: sh ? mats.skin : mats.pants, sock: sh ? mats.sock : mats.pants,
    });
    setMorph('trousers', sh ? 0 : 1);
    setMorph('sleeves', 0);
    setHands(null);
    const shoe = SHOES.find((x) => x.id === eq.shoes) || SHOES[0];
    for (const m of shoes) paintShoe(m.geometry, shoe.color, shoe.color2, shoe.id === 'white' ? 0xd9dde2 : 0xf4f1ea);
    mats.hat.color.setHex((HAT_COLORS.find((s) => s.id === eq.hatColor) || HAT_COLORS[0]).color);
    hatType = eq.hat;
    buildHat(eq.hat);
    buildFace(eq.glasses || 'none');
    buckle.visible = true;
    backSlot.clear(); tailSlot.clear(); leadHandSlot.clear(); trailHandSlot.clear();
    if (costume) applyCostume(costume, skinC, eq);
    else if (beard === 'wizard') {
      const m = cmat('wizardBeard', () => std(0xffffff, 1));
      m.color.setHex(hairC);
      part(cgeo('wizardBeard', () => wizardBeardGeometry(HR)), m, hatSlot);
    }
    root.traverse((o) => { if (o.isMesh && !o.userData.depthTwin) o.castShadow = true; });
    if (ghost < 0.999) setGhost(ghost, true);   // new outfit pieces fade too
    applySwing();
  }

  /**
   * Dress the golfer in a full-body costume. Built only from the hooks in `rig`: zone
   * materials (one painted uv1 atlas per costume, see costumes.js), the long-sleeve / trouser
   * blend shapes, gloves, the head texture, the shoes' paint and the hat / face / back / tail
   * slots. Pieces on the body are skinned to the golfer's skeleton and live in the tail slot,
   * so setOutfit clears every costume piece the next time anything is worn.
   */
  const costumeMats = new Map();
  /** Costume materials are per golfer (fading one golfer must not fade another). */
  function cmat(key, make) {
    if (!costumeMats.has(key)) costumeMats.set(key, make());
    return costumeMats.get(key);
  }
  const std = (color, roughness = 0.85, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
  const tiled = (key, kind, color, rep) => cmat(key, () => std(0xffffff, 0.92, { map: tileTexture(kind, color, rep) }));
  const IDENT = new THREE.Matrix4();
  /** Add a costume piece: skinned pieces bind to the body skeleton (their parent doesn't matter). */
  function part(geo, mat, parent = tailSlot, at = null) {
    const m = geo.attributes.skinIndex ? new THREE.SkinnedMesh(geo, mat) : new THREE.Mesh(geo, mat);
    if (m.isSkinnedMesh) { m.bind(skeleton, IDENT); m.frustumCulled = false; }
    if (at) m.position.copy(at);
    m.castShadow = true;
    m.receiveShadow = !mat.transparent;
    parent.add(m);
    return m;
  }
  /** A sphere-ish blob in a slot (ears, eyes, snouts, pompoms, tails). */
  function ball(mat, parent, p, sx, sy = sx, sz = sx, ws = 24, hs = 16) {
    const m = part(cgeo(`ball${ws}`, () => new THREE.SphereGeometry(1, ws, hs)), mat, parent, p);
    m.scale.set(sx, sy, sz);
    return m;
  }

  function applyCostume(c, skinC, eq) {
    const A = ART[c.id];
    if (!A) return;
    const R = HR, RH = HR * 1.1;
    const suit = cmat(c.id + ':suit', () => std(0xffffff, 0.82, { map: suitAtlas(c.id) }));
    setZones(suit);
    setMorph('trousers', 1);
    setMorph('sleeves', 1);
    buckle.visible = false;
    hatSlot.clear();
    const boots = (main, sole, toe) => { for (const s of shoes) paintBoot(s.geometry, main, sole, toe); };
    const hood = (shellMat, rimMat) => {
      const g = cgeo('hood', () => hoodGeometry(RH, HOOD));
      part(g.shell, shellMat, hatSlot);
      part(g.rim, rimMat, hatSlot);
    };
    const hairOf = (id) => (HAIR_COLORS.find((h) => h.id === id) || HAIR_COLORS[0]).color;
    const setHead = (map) => { mats.head.map = map; mats.head.color.setHex(0xffffff); mats.head.needsUpdate = true; };
    const beltBuckle = (outer, inner, w = 0.07, h = 0.05) => {
      const g = cgeo(`buckle${w}`, () => roundedBox(w, h, 0.012, 0.004, 2));
      const gi = cgeo(`buckleIn${w}`, () => roundedBox(w * 0.56, h * 0.5, 0.014, 0.003, 2));
      part(g, outer, tailSlot, V(bk.x, bk.y, bk.z + 0.006));
      part(gi, inner, tailSlot, V(bk.x, bk.y, bk.z + 0.007));
    };

    switch (c.id) {
      case 'bear': {
        const fur = tiled('bearFur', 'fur', A.fur, [7, 3]);
        const belly = cmat('bearBelly', () => std(A.belly, 0.95));
        const dark = cmat('bearDark', () => std(A.nose, 0.3));
        setHands(cmat('bearPaw', () => std(mixHex(A.fur, 0x000000, 0.08), 0.95)));
        boots(A.fur, A.pad, mixHex(A.fur, 0x000000, 0.15));
        hood(fur, belly);
        for (const sx of [-1, 1]) {
          const p = headPoint(RH, sx * 0.72, 0.92, R * 0.2);
          const ear = ball(fur, hatSlot, p, R * 0.36, R * 0.36, R * 0.18);
          ear.rotation.y = sx * 0.45;
          const inner = ball(belly, hatSlot, p.clone().add(V(sx * -0.012, -0.008, 0.03)), R * 0.23, R * 0.23, R * 0.08);
          inner.rotation.y = sx * 0.45;
          // Plush bear eyes on the hood above the face.
          ball(dark, hatSlot, headPoint(RH, sx * 0.3, 0.8, R * 0.01), R * 0.075, R * 0.085, R * 0.05);
        }
        ball(belly, hatSlot, headPoint(RH, 0, 0.66, R * 0.06), R * 0.2, R * 0.13, R * 0.13);
        ball(dark, hatSlot, headPoint(RH, 0, 0.72, R * 0.17), R * 0.075, R * 0.05, R * 0.05);
        part(cgeo('bearTail', () => fluff(new THREE.SphereGeometry(0.058, 20, 14), 0.008, 30)), fur, tailSlot, V(0, -0.03, -0.15));
        break;
      }
      case 'santa': {
        const red = cmat('santaRed', () => std(A.red, 0.9));
        const white = tiled('santaWhite', 'fur', A.white, [6, 2]);
        const whitePlain = cmat('santaWhitePlain', () => std(A.white, 1));
        setZones({ belt: cmat('santaBelt', () => std(A.black, 0.35)) });
        beltBuckle(cmat('gold', () => std(A.gold, 0.3, { emissive: 0x2a1c00 })), cmat('santaBelt', () => std(A.black, 0.35)));
        setHands(cmat('santaGlove', () => std(0x232323, 0.6)));
        boots(A.black, 0x0b0b0b);
        setHead(faceTexture({ skin: skinC, hair: hairOf('white'), beard: 'beard', rosy: true }));
        const hat = cgeo('santaHat', () => santaHatGeometry(R));
        part(hat.cone, red, hatSlot);
        part(hat.brim, white, hatSlot);
        part(hat.pom, white, hatSlot);
        part(cgeo('beard', () => beardGeometry(R)), whitePlain, hatSlot);
        part(cgeo('hemTrim', () => trimRing(0, 0.1, 0.024, [0, 3, 4])), whitePlain);
        for (const r of [1, 2]) part(cgeo('cuff' + r, () => trimRing(r, 0.86, 0.017, [r])), whitePlain);
        break;
      }
      case 'grump': {
        const red = cmat('grumpRed', () => std(A.red, 0.9));
        const white = tiled('santaWhite', 'fur', A.white, [6, 2]);
        const whitePlain = cmat('santaWhitePlain', () => std(A.white, 1));
        const fur = cmat('grumpFur', () => std(A.fur, 0.95));
        setHands(fur);
        boots(A.fur, mixHex(A.fur, 0x000000, 0.35));
        setHead(grumpFaceTexture({ fur: A.fur }));
        faceSlot.clear();
        const hat = cgeo('santaHat', () => santaHatGeometry(R));
        part(hat.cone, red, hatSlot);
        part(hat.brim, white, hatSlot);
        part(hat.pom, white, hatSlot);
        // Shaggy tufts sticking out at the cheeks.
        part(cgeo('grumpTufts', () => mergeParts([-1, 1].flatMap((sx) => [[1.25, -0.35, 1], [1.38, -0.12, 0.8], [1.1, -0.55, 0.75]].map(([lon, lat, s]) => {
          const p = headPoint(R, sx * lon, lat, -R * 0.05);
          const d = p.clone().normalize().add(V(0, -0.25, 0)).normalize();
          const cone = new THREE.ConeGeometry(R * 0.1 * s, R * 0.36 * s, 6);
          cone.translate(0, R * 0.16 * s, 0);
          return gpart(cone, aim(p, d));
        })))), fur, hatSlot);
        part(cgeo('hemTrim', () => trimRing(0, 0.1, 0.024, [0, 3, 4])), whitePlain);
        for (const r of [1, 2]) part(cgeo('cuff' + r, () => trimRing(r, 0.86, 0.017, [r])), whitePlain);
        break;
      }
      case 'banana': {
        const peel = tiled('bananaPeel', 'banana', A.yellow, [5, 3]);
        const ridge = cmat('bananaRidge', () => std(A.ridge, 0.8));
        const brown = cmat('bananaStem', () => std(A.stem, 0.9));
        boots(A.tip, mixHex(A.tip, 0x000000, 0.4));
        // The hood narrows upward into the fruit's tip.
        const bh = cgeo('bananaHood', () => {
          const h = hoodGeometry(RH, HOOD), p = h.shell.attributes.position;
          for (let i = 0; i < p.count; i++) {
            const y = p.getY(i), f = Math.max(0, y / RH - 0.45) / 0.55;
            const k = 1 - 0.32 * f * f;
            p.setXYZ(i, p.getX(i) * k, y + 0.2 * f * f * RH, p.getZ(i) * k - 0.1 * f * f * RH);
          }
          h.shell.computeVertexNormals();
          return h;
        });
        part(bh.shell, peel, hatSlot);
        part(bh.rim, ridge, hatSlot);
        const top = cgeo('bananaTop', () => {
          const pts = [];
          for (let i = 0; i <= 14; i++) {
            const t = i / 14;
            pts.push(V(0, RH * (0.45 + 1.85 * Math.sin(t * 1.25)), -RH * 1.5 * t * t));
          }
          const tip = mergeParts([sweep(pts, (t) => RH * (0.86 * (1 - t) ** 1.15 + 0.11 * t), 24)]);
          const end = pts[14], dir = end.clone().sub(pts[13]).normalize();
          const stem = mergeParts([gpart(new THREE.CylinderGeometry(R * 0.07, R * 0.1, R * 0.34, 8), aim(end.clone().addScaledVector(dir, R * 0.2), dir))]);
          return { tip, stem };
        });
        part(top.tip, cmat('bananaYellow', () => std(A.yellow, 0.7)), hatSlot);
        part(top.stem, brown, hatSlot);
        break;
      }
      case 'dino': {
        const skinS = tiled('dinoScales', 'scales', A.green, [8, 4]);
        const green = cmat('dinoGreen', () => std(A.green, 0.75));
        const spike = cmat('dinoSpike', () => std(A.spike, 0.6));
        const gum = cmat('dinoGum', () => std(A.gum, 0.6));
        const tooth = cmat('dinoTooth', () => std(A.teeth, 0.35));
        const black = cmat('dinoPupil', () => std(0x111111, 0.25));
        setHands(cmat('dinoHand', () => std(mixHex(A.green, 0x000000, 0.05), 0.75)));
        boots(A.green, A.dark);
        hood(skinS, gum);
        // Teeth all round the face opening, pointing in at the face (bigger at the top).
        part(cgeo('dinoTeeth', () => {
          const parts = [];
          const n = 18;
          for (let i = 0; i < n; i++) {
            const a = ((i + 0.5) / n) * Math.PI * 2;
            const lon = HOOD.lon * Math.cos(a), lat = HOOD.lat + HOOD.h * Math.sin(a);
            if (Math.abs(lon) > 0.9 && Math.abs(lat - HOOD.lat) < 0.35) continue;   // none at the cheeks
            const p = headPoint(RH, lon * 0.97, HOOD.lat + (lat - HOOD.lat) * 0.97, R * 0.02);
            const c0 = headPoint(RH, 0, HOOD.lat, 0);
            const d = c0.sub(p).normalize();
            const s = Math.sin(a) > 0 ? 1 : 0.8;
            const cone = new THREE.ConeGeometry(R * 0.06 * s, R * 0.17 * s, 6);
            cone.translate(0, R * 0.06, 0);
            parts.push(gpart(cone, aim(p, d)));
          }
          return mergeParts(parts);
        }), tooth, hatSlot);
        for (const sx of [-1, 1]) {
          const p = headPoint(RH, sx * 0.36, 0.78, R * 0.06);
          ball(cmat('dinoEye', () => std(A.eye, 0.3)), hatSlot, p, R * 0.17, R * 0.19, R * 0.15);
          ball(black, hatSlot, p.clone().add(V(sx * 0.004, -0.004, R * 0.13)), R * 0.08, R * 0.09, R * 0.05);
          ball(green, hatSlot, p.clone().add(V(0, R * 0.08, -0.004)), R * 0.19, R * 0.08, R * 0.16);   // heavy lid
        }
        // Spikes over the head from the brow to the nape, then down the spine and tail.
        part(cgeo('dinoHeadSpikes', () => mergeParts([0.1, 0.5, 0.9, 1.3, 1.7].map((a, i) => {
          const p = V(0, Math.cos(a) * RH, -Math.sin(a) * RH);
          const h = R * (0.42 - i * 0.04);
          const cone = new THREE.ConeGeometry(R * 0.2, h, 4, 1);
          cone.scale(0.45, 1, 1);
          cone.translate(0, h / 2 - R * 0.05, 0);
          return gpart(cone, aim(p, p.clone().normalize()));
        }))), spike, hatSlot);
        part(cgeo('dinoSpine', spineSpikes), spike);
        const tail = cgeo('dinoTail', dinoTailGeometry);
        part(tail.tail, green);
        part(tail.spikes, spike);
        // Claws on the toes.
        part(cgeo('dinoClaws', () => {
          const parts = [];
          for (const S of ['L', 'R']) {
            const toe = REST_BONES[BI['foot' + S]].p.clone().sub(SHOE_ANKLE);
            for (const dx of [-0.026, 0, 0.026]) {
              const cone = new THREE.ConeGeometry(0.011, 0.04, 8);
              cone.translate(0, 0.02, 0);
              parts.push(gpart(cone, aim(toe.clone().add(V(dx, 0.022, -0.008)), V(dx * 4, -0.25, 1))));
            }
          }
          const g = mergeParts(parts);
          // Each claw rides its own foot.
          const p = g.attributes.position, n = p.count;
          const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
          for (let v = 0; v < n; v++) { si[v * 4] = BI[p.getX(v) > 0 ? 'footL' : 'footR']; sw[v * 4] = 1; }
          g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
          g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
          return g;
        }), tooth);
        break;
      }
      case 'astro': {
        const white = cmat('astroWhite', () => std(A.white, 0.45));
        const grey = cmat('astroGrey', () => std(A.grey, 0.5));
        const dark = cmat('astroDark', () => std(A.dark, 0.5));
        setZones({ belt: grey });
        setHands(cmat('astroGlove', () => std(0xdfe3e8, 0.6)));
        boots(0xeef1f4, A.dark, A.grey);
        const h = cgeo('helmet', () => helmetGeometry(R));
        part(h.shell, white, hatSlot);
        part(h.rim, grey, hatSlot);
        part(h.ring, cmat('astroBlue', () => std(A.blue, 0.4)), hatSlot);
        part(h.lamps, dark, hatSlot);
        part(h.visor, cmat('astroVisor', () => new THREE.MeshPhongMaterial({ color: A.gold, specular: 0xffffff, shininess: 120, emissive: 0x3a2600 })), hatSlot);
        part(h.glass, cmat('astroGlass', () => new THREE.MeshPhongMaterial({
          color: 0xcfe8ff, specular: 0xffffff, shininess: 160, transparent: true, opacity: 0.2, depthWrite: false,
        })), hatSlot);
        // Life-support backpack (vent panel, two dials), skinned to the upper back so it stays
        // on the back however far the torso turns.
        const onBack = (key, make, x, y, z) => cgeo(key, () => skinToBody(make().translate(x, REST.chest.y + y, REST.chest.z + z), [0]));
        part(onBack('astroPack', () => roundedBox(0.25, 0.3, 0.11, 0.03), 0, 0.04, -0.158), white);
        part(onBack('astroVent', () => roundedBox(0.17, 0.07, 0.02, 0.008), 0, 0.12, -0.212), grey);
        for (const [x, col] of [[-0.06, A.red], [0.06, A.blue]]) {
          part(onBack('astroDial' + x, () => new THREE.CylinderGeometry(0.02, 0.02, 0.02, 16).rotateX(Math.PI / 2), x, -0.04, -0.214), cmat('astroDial' + col, () => std(col, 0.4)));
        }
        break;
      }
      case 'hero': {
        const gold = cmat('heroGold', () => std(A.gold, 0.35, { emissive: 0x2a1c00 }));
        setZones({ belt: gold });
        beltBuckle(gold, cmat('heroPurple', () => std(A.dark, 0.5)), 0.08, 0.055);
        setHands(gold);
        boots(A.gold, mixHex(A.gold, 0x000000, 0.45));
        setHead(faceTexture({ skin: skinC, hair: hairOf(eq.hairColor), beard: eq.beard || 'none', mask: A.dark }));
        faceSlot.clear();
        // Cowl with little golden wings at the temples.
        hood(cmat('heroCowl', () => std(A.purple, 0.6)), gold);
        const wing = cgeo('heroWing', () => {
          const sh = new THREE.Shape();
          sh.moveTo(0, 0);
          sh.quadraticCurveTo(0.25, 0.55, 1.0, 0.8);
          sh.lineTo(0.78, 0.55); sh.lineTo(1.02, 0.5); sh.lineTo(0.74, 0.3); sh.lineTo(0.92, 0.16); sh.lineTo(0.5, 0.06);
          sh.quadraticCurveTo(0.2, -0.04, 0, 0);
          const g = new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.03, bevelSegments: 2, curveSegments: 10 });
          g.scale(R * 0.78, R * 0.78, R * 0.78);
          return g;
        });
        const wingMat = cmat('heroWingMat', () => std(A.gold, 0.35, { emissive: 0x2a1c00, side: THREE.DoubleSide }));
        for (const sx of [-1, 1]) {
          const w = part(wing, wingMat, hatSlot, V(sx * RH * 0.96, RH * 0.18, RH * 0.05));
          w.rotation.set(0, Math.PI / 2, -0.15);
          if (sx < 0) w.scale.z = -1;
        }
        buildCape(cmat('heroCape', () => std(0xffffff, 0.8, { map: capeTexture(), side: THREE.DoubleSide })));
        break;
      }
      case 'webslinger': {
        setHead(maskTexture({ base: A.red, web: A.line, lens: true, rim: A.line }));
        faceSlot.clear();
        setHands(cmat('webGlove', () => std(A.red, 0.82)));
        boots(A.red, 0x6a0c12);
        break;
      }
      default: break;
    }
  }

  // ---- the hero's cape: hangs from the shoulders, swings with gravity and the body's motion.
  const CAPE_C = 9, CAPE_R = 14, CAPE_LEN = 0.72;
  const cape = { geo: null, h: V(0, -1, 0), hv: V(), p: V(), v: V(), t: -1 };
  const _kq = Q(), _kqi = Q(), _kp = V(), _ks = V(), _kv = V(), _ka = V(), _kt = V(), _kh = V(), _ke = V(), _kf = V(), _kn = V();
  const _km = new THREE.Matrix4(), _kA = V(), _kB = V(), _kAB = V(), _kc = V(), _kd = V();
  function buildCape(mat) {
    if (!cape.geo) {
      const n = CAPE_C * CAPE_R, g = new THREE.BufferGeometry();
      const uv = new Float32Array(n * 2), idx = [];
      for (let j = 0; j < CAPE_R; j++) {
        for (let i = 0; i < CAPE_C; i++) {
          uv[(j * CAPE_C + i) * 2] = i / (CAPE_C - 1);
          uv[(j * CAPE_C + i) * 2 + 1] = 1 - j / (CAPE_R - 1);
          if (i + 1 < CAPE_C && j + 1 < CAPE_R) {
            const a = j * CAPE_C + i, b = a + 1, c2 = a + CAPE_C, d = c2 + 1;
            idx.push(a, b, c2, b, d, c2);
          }
        }
      }
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
      cape.geo = g;
    }
    const m = part(cape.geo, mat, backSlot);
    m.frustumCulled = false;
    m.onBeforeRender = updateCape;
    cape.t = -1;
    updateCape();
  }
  function updateCape() {
    backSlot.updateMatrixWorld();
    backSlot.matrixWorld.decompose(_kp, _kq, _ks);
    const now = performance.now() / 1000;
    let dt = cape.t < 0 ? 1 : now - cape.t;
    if (dt > 0.25) {
      // First frame (or a long pause): settle straight away.
      cape.p.copy(_kp); cape.v.set(0, 0, 0); cape.h.set(0, -1, 0); cape.hv.set(0, 0, 0); cape.t = now;
    } else if (dt > 0.004) {
      cape.t = now;
      dt = Math.min(dt, 0.05);
      _kv.subVectors(_kp, cape.p).divideScalar(dt);
      _ka.subVectors(_kv, cape.v).divideScalar(dt);
      cape.v.copy(_kv); cape.p.copy(_kp);
      if (_ka.lengthSq() > 900) _ka.setLength(30);
      // Hang along the felt gravity (gravity minus the shoulders' acceleration), on a spring.
      _kt.set(0, -9.8, 0).addScaledVector(_ka, -0.7).normalize();
      _kh.subVectors(_kt, cape.h).multiplyScalar(90).addScaledVector(cape.hv, -9);
      cape.hv.addScaledVector(_kh, dt);
      cape.h.addScaledVector(cape.hv, dt).normalize();
    }
    // Hang direction in the chest's frame.
    _kqi.copy(_kq).invert();
    _kh.copy(cape.h).applyQuaternion(_kqi);
    const phi = clamp(Math.atan2(-_kh.z, -_kh.y), 0, 1.5);
    const psi = Math.asin(clamp(_kh.x, -0.75, 0.75));
    // The cape drapes over a tapered capsule from the seat (pelvis) up to the chest, so it
    // slides over the back and the seat however the torso bends and twists.
    _km.copy(backSlot.matrixWorld).invert();
    _kA.set(0, -0.03, -0.012).applyMatrix4(bones[BI.pelvis].matrixWorld).applyMatrix4(_km);
    _kB.set(0, 0.06, -0.012);
    _kAB.subVectors(_kB, _kA);
    const abL = _kAB.lengthSq() || 1;
    const pos = cape.geo.attributes.position.array, nor = cape.geo.attributes.normal.array;
    const seg = CAPE_LEN / (CAPE_R - 1);
    for (let i = 0; i < CAPE_C; i++) {
      const s = (i / (CAPE_C - 1)) * 2 - 1;
      _kc.set(s * 0.125, 0.13 - 0.02 * s * s, -0.093 + 0.045 * s * s);
      for (let j = 0; j < CAPE_R; j++) {
        const r = j / (CAPE_R - 1);
        if (j > 0) {
          const k = smoothstep(0.05, 0.6, r);
          const ph = lerp(0.06, phi, k), ps = psi * smoothstep(0, 0.7, r);
          _kc.x += Math.sin(ps) * seg + (s * 0.13) / (CAPE_R - 1);
          _kc.y += -Math.cos(ps) * Math.cos(ph) * seg;
          _kc.z += -Math.cos(ps) * Math.sin(ph) * seg;
          const t = clamp(_kd.subVectors(_kc, _kA).dot(_kAB) / abL, 0, 1);
          _kd.copy(_kA).addScaledVector(_kAB, t);
          _ke.subVectors(_kc, _kd);
          const rad = lerp(0.14, 0.108, t), d = _ke.length();
          if (d < rad && d > 1e-6) _kc.copy(_kd).addScaledVector(_ke, rad / d);
        }
        const o = (j * CAPE_C + i) * 3;
        pos[o] = _kc.x; pos[o + 1] = _kc.y; pos[o + 2] = _kc.z - 0.014 * r * Math.cos(s * Math.PI * 2);   // soft folds
      }
    }
    // Normals from the grid (row tangent x column tangent): the outside faces away from the back.
    for (let j = 0; j < CAPE_R; j++) {
      for (let i = 0; i < CAPE_C; i++) {
        const o = (j * CAPE_C + i) * 3;
        const i0 = Math.max(0, i - 1), i1 = Math.min(CAPE_C - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(CAPE_R - 1, j + 1);
        const a = (j * CAPE_C + i0) * 3, b = (j * CAPE_C + i1) * 3, c2 = (j0 * CAPE_C + i) * 3, d = (j1 * CAPE_C + i) * 3;
        _ke.set(pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]);
        _kf.set(pos[d] - pos[c2], pos[d + 1] - pos[c2 + 1], pos[d + 2] - pos[c2 + 2]);
        _kn.crossVectors(_ke, _kf).normalize();
        nor[o] = _kn.x; nor[o + 1] = _kn.y; nor[o + 2] = _kn.z;
      }
    }
    cape.geo.attributes.position.needsUpdate = true;
    cape.geo.attributes.normal.needsUpdate = true;
  }

  /**
   * Glasses: lenses centred on the painted eyes, the bridge resting on the nose, and arms that
   * follow the side of the head back to the ears. All placed with headPoint / facePoint, so
   * they sit on the head's real surface.
   */
  const GK = HR / 0.215;
  // Lens outlines in the lens plane (units of HR; x out from the nose, y up), per style.
  const LENS = {
    round: { tube: 0.0024, shape: (t) => [0.145 * Math.cos(t), 0.145 * Math.sin(t)] },
    specs: { tube: 0.0042, shape: (t) => superEllipse(t, 0.165, 0.13, 4) },
    shades: { tube: 0.0038, shape: (t) => { const [x, y] = superEllipse(t, 0.17, 0.135, 3.4); return [x * (1 + 0.1 * Math.sign(y) * (y / 0.135) ** 2), y]; } },
    aviator: { tube: 0.0018, shape: (t) => { const [x, y] = superEllipse(t, 0.155, 0.12, 2.4); return [x, y < 0 ? y * (1.35 + 0.25 * (x / 0.155)) : y]; } },
  };
  function superEllipse(t, a, b, n) {
    const c = Math.cos(t), s = Math.sin(t);
    return [a * Math.sign(c) * Math.abs(c) ** (2 / n), b * Math.sign(s) * Math.abs(s) ** (2 / n)];
  }
  // Temple arm: a curved tube that hugs the head from the frame back over the ear, then
  // hooks down behind it.
  function templeArm(sx, lon0, lat0, radius, out0 = 0.0115) {
    const pts = [];
    const lonEar = Math.PI / 2 + 0.22, latEar = FACE.ear.lat + 0.13;
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pts.push(headPoint(HR, sx * (lon0 + (lonEar - lon0) * t), lat0 + (latEar - lat0) * t * t, out0 + (0.004 - out0) * t));
    }
    pts.push(headPoint(HR, sx * (lonEar + 0.2), latEar - 0.12, 0.0035));
    pts.push(headPoint(HR, sx * (lonEar + 0.28), latEar - 0.27, 0.003));
    return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, radius, 6), mats.frame);
  }
  function buildFace(glassesId) {
    faceSlot.clear();
    const gl = GLASSES.find((g) => g.id === glassesId);
    if (!gl || gl.id === 'none') return;
    mats.frame.color.setHex(gl.color);
    if (gl.lens) mats.lens.color.setHex(gl.lens);
    mats.lens.opacity = 0.85;
    const { lon, lat } = FACE.eye;
    if (gl.id === 'sport') {
      // A wraparound shield shaped to the face (tinted, see-through) with a notch over the
      // nose, a thin frame along its top edge, and arms back to the ears.
      const W = 1.32, lat0 = lat - 0.1, lat1 = lat + 0.085, NU = 48, NV = 6;
      const pos = [], idx = [], q = V();
      for (let j = 0; j <= NV; j++) {
        for (let i = 0; i <= NU; i++) {
          const u = i / NU, v = j / NV;
          const lo = -W + 2 * W * u;
          // The lower edge lifts toward the sides and over the nose, like real sport glasses.
          const notch = Math.max(0, 1 - (lo / 0.2) ** 2) ** 2 * 0.1;
          const la = lat0 + notch + (lat1 - lat0 - notch) * v + (1 - v) * 0.06 * (lo / W) ** 2;
          facePoint(HR, lo, la, 0.014, q);
          pos.push(q.x, q.y, q.z);
        }
      }
      for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
        const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const visor = new THREE.Mesh(g, mats.lens.clone());
      visor.material.side = THREE.DoubleSide;
      visor.material.opacity = 0.55;
      const top = [];
      for (let i = 0; i <= 40; i++) top.push(facePoint(HR, -W + 2 * W * (i / 40), lat1, 0.0145));
      const band = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(top), 60, 0.0032, 6), mats.frame);
      faceSlot.add(visor, band);
      for (const sx of [-1, 1]) faceSlot.add(templeArm(sx, W - 0.02, lat1 - 0.01, 0.0035, 0.0145));
      return;
    }
    const L = LENS[gl.id] || LENS.round;
    const N = 40, inner = [];
    for (const sx of [-1, 1]) {
      // Lens frame: centred over the eye, turned out a little less than the head curves (a
      // frame wraps less than a skull), tipped with the face.
      const c = headPoint(HR, sx * lon, lat, 0.0115);
      const frame = new THREE.Object3D();
      frame.position.copy(c);
      frame.rotation.set(-lat * 0.6, sx * lon * 0.72, 0, 'YXZ');
      frame.updateMatrix();
      const pt = (x, y) => V(sx * x * HR, y * HR, 0).applyMatrix4(frame.matrix);
      const ring = [];
      const shape = new THREE.Shape();
      let halfW = 0;
      for (let i = 0; i <= N; i++) {
        const [x, y] = L.shape((i / N) * Math.PI * 2);
        ring.push(pt(x, y));
        halfW = Math.max(halfW, Math.abs(x));
        if (i === 0) shape.moveTo(sx * x * HR, y * HR); else shape.lineTo(sx * x * HR, y * HR);
      }
      faceSlot.add(new THREE.Mesh(rope(ring, L.tube, true, 6), mats.frame));
      if (gl.lens) {
        const lens = new THREE.Mesh(new THREE.ShapeGeometry(shape), mats.lens);
        lens.matrixAutoUpdate = false;
        lens.matrix.copy(frame.matrix);
        faceSlot.add(lens);
      }
      inner.push(pt(-halfW * 0.97, 0.03));
      // Arm from the outer edge of the rim, round the side of the head to the ear.
      faceSlot.add(templeArm(sx, lon + halfW * 1.08, lat + 0.03, L.tube * 0.8));
    }
    // Bridge over the nose: from one lens to the other, resting on the nose.
    const on = 0.001 + L.tube;   // the bridge's underside touches the skin / top of the nose
    const bridge = [inner[0], facePoint(HR, -0.1, lat + 0.055, on), facePoint(HR, 0, lat + 0.065, on), facePoint(HR, 0.1, lat + 0.055, on), inner[1]];
    faceSlot.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bridge), 16, L.tube * 0.8, 6), mats.frame));
    if (gl.id === 'aviator') {
      // The aviator's straight top bar.
      const a = inner[0].clone().add(V(0, 0.011, 0)), b = inner[1].clone().add(V(0, 0.011, 0));
      faceSlot.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 4, L.tube * 0.8, 6), mats.frame));
    }
  }

  /** Hats: built on the head surface (see hatGeometry), coloured with mats.hat. */
  const seamMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  let goldMat = null, gemMat = null;
  function buildHat(type) {
    hatSlot.clear();
    if (type === 'none') return;
    const id = HATS.find((h) => h.id === type) ? type : 'cap';
    const G = hatGeometry(id, HR);
    const m = mats.hat;
    m.side = THREE.DoubleSide;   // brims and the visor band are open sheets
    const add = (geo, mat) => { if (geo) hatSlot.add(new THREE.Mesh(geo, mat)); };
    if (id === 'crown') {
      goldMat ||= new THREE.MeshStandardMaterial({ color: 0xffc82e, roughness: 0.25, metalness: 0.8, emissive: 0x332200, side: THREE.DoubleSide });
      gemMat ||= new THREE.MeshStandardMaterial({ color: 0xe53935, roughness: 0.1, metalness: 0.2 });
      add(G.crown, goldMat); add(G.edge, goldMat); add(G.spikes, goldMat); add(G.balls, goldMat); add(G.gem, gemMat);
      return;
    }
    seamMat.color.copy(m.color).multiplyScalar(0.78);
    add(G.crown, m);
    add(G.edge, m);
    add(G.seams, seamMat);
    add(G.button, m);
    add(G.band, mats.dark);
    if (G.brim) { add(G.brim.sheet, m); add(G.brim.edge, m); }
  }

  // ---------------------------------------------------------------- placement
  /** Stand beside the ball, aiming along yaw. `ground(x, z)` gives terrain height. */
  function placeAt(ball, yaw, ground) {
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const th = Math.atan2(-dz, dx);
    root.rotation.y = th;
    const c = Math.cos(th), s = Math.sin(th);
    const B = addr.ball.clone().multiplyScalar(M2Y);
    const wx = B.x * c + B.z * s, wz = -B.x * s + B.z * c;
    const gy = ground ? ground(ball.x, ball.z) : (ball.y || 0);
    root.position.set(ball.x - wx, gy, ball.z - wz);
    for (let i = 0; i < 2; i++) {
      const f = addr.feet[i].clone().multiplyScalar(M2Y);
      const fx = root.position.x + f.x * c + f.z * s, fz = root.position.z - f.x * s + f.z * c;
      groundOff[i] = ground ? clamp((ground(fx, fz) - gy) / M2Y, -0.15, 0.15) : 0;
    }
    applySwing();
  }

  /** Back-compat: older callers set the address with a ball distance. */
  function setAddress(_dist, isPutter) { if (!clubId) setClub(isPutter ? 'PT' : '7I'); }

  // Every part casts and receives shadows.
  function enableShadows() {
    root.traverse((o) => { if (o.isMesh && !o.userData.depthTwin) { o.castShadow = true; o.receiveShadow = !(Array.isArray(o.material) ? o.material[0] : o.material).transparent; } });
  }

  /** Fade the golfer (1 = solid) so they never hide the line when lining up a putt. */
  let ghost = 1;
  // See-through golfer (putting): a depth-only twin of every mesh is drawn just before the
  // faded golfer, so only the nearest surface shows (no arms or hands seen through the body).
  const depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, depthWrite: true });
  function syncDepthTwins(on) {
    root.traverse((o) => {
      if (!o.isMesh || o.userData.depthTwin) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      const glassy = ms.some((m) => (m.userData.baseT ? m.userData.baseT.t : m.transparent));
      let tw = o.userData.twin;
      if (on && !tw && !glassy) {
        if (o.isSkinnedMesh) {
          tw = new THREE.SkinnedMesh(o.geometry, depthMat);
          tw.bind(o.skeleton, o.bindMatrix);
          tw.morphTargetInfluences = o.morphTargetInfluences;
        } else tw = new THREE.Mesh(o.geometry, depthMat);
        tw.userData.depthTwin = true;
        tw.frustumCulled = o.frustumCulled;
        tw.renderOrder = 9;
        o.add(tw);
        o.userData.twin = tw;
      }
      if (tw) tw.visible = on && !glassy;
      o.renderOrder = on ? 10 : 0;
    });
  }
  function setGhost(alpha, force = false) {
    if (!force && Math.abs(alpha - ghost) < 0.01) return;
    ghost = alpha;
    // The club itself stays solid: a see-through club head reads as a dark ring round the ball.
    const seen = new Set();
    clubHolder.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) seen.add(m); });
    root.traverse((o) => {
      if (!o.isMesh || o.userData.depthTwin) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) {
        if (seen.has(m)) continue;
        seen.add(m);
        if (m.userData.baseT === undefined) m.userData.baseT = { t: m.transparent, o: m.opacity, d: m.depthWrite };
        const b = m.userData.baseT;
        const t = alpha < 0.999 || b.t;
        if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; }
        m.opacity = b.o * alpha;
        m.depthWrite = b.d;
      }
    });
    syncDepthTwins(alpha < 0.999);
  }

  setClub('7I');
  setSwing(0);
  enableShadows();
  /** Hooks for costumes and tools (see the notes at the top of the file). */
  const rig = {
    mats, skin, skeleton, bones, BI, ZONES, HR, setZones, setMorph, setHands,
    slots: { hat: hatSlot, face: faceSlot, back: backSlot, tail: tailSlot, leadHand: leadHandSlot, trailHand: trailHandSlot, head: headInner },
    get stance() { return { addr, posture }; },
    recompute() { computeAddress(); },
    WP, SW,
  };
  return {
    root, setSwing, setOutfit, setAddress, setClub, placeAt, setTwirl, setIdle, faceWorld,
    get angle() { return angle; },
    get swingRadius() { return addr.radius * M2Y; },
    get clubKind() { return club.kind; },
    get stretch() { return stretch; },
    get hat() { return hatType; },
    enableShadows, setGhost, rig,
  };
}

export { CLUB_SPECS, buildClub };
