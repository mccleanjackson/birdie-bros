// Static game data: clubs, courses, shop catalog, tournaments and rivals.

// carry: yards at full power before upgrades. launch: launch angle (deg).
// lift: lift coefficient (more spin = higher flight). check: how much the
// first bounce keeps (lower = more backspin). curve: how much a mishit curves.
export const CLUBS = [
  { id: 'DR', name: 'Driver',   group: 'driver', carry: 228, launch: 11.5, lift: 0.0021, check: 1.00, curve: 1.00, tempo: 1.25 },
  { id: '3W', name: '3 Wood',   group: 'woods',  carry: 208, launch: 12.5, lift: 0.0023, check: 0.95, curve: 0.90, tempo: 1.2 },
  { id: '5W', name: '5 Wood',   group: 'woods',  carry: 194, launch: 13.5, lift: 0.0025, check: 0.90, curve: 0.85, tempo: 1.15 },
  { id: '4H', name: '4 Hybrid', group: 'woods',  carry: 182, launch: 14.5, lift: 0.0026, check: 0.85, curve: 0.80, tempo: 1.1 },
  { id: '5I', name: '5 Iron',   group: 'irons',  carry: 170, launch: 15.5, lift: 0.0027, check: 0.80, curve: 0.78, tempo: 1.05 },
  { id: '6I', name: '6 Iron',   group: 'irons',  carry: 160, launch: 17,   lift: 0.0028, check: 0.75, curve: 0.74, tempo: 1.0 },
  { id: '7I', name: '7 Iron',   group: 'irons',  carry: 149, launch: 18.5, lift: 0.0029, check: 0.70, curve: 0.70, tempo: 1.0 },
  { id: '8I', name: '8 Iron',   group: 'irons',  carry: 138, launch: 20.5, lift: 0.0030, check: 0.64, curve: 0.66, tempo: 0.95 },
  { id: '9I', name: '9 Iron',   group: 'irons',  carry: 126, launch: 23,   lift: 0.0033, check: 0.58, curve: 0.62, tempo: 0.95 },
  { id: 'PW', name: 'Pitching Wedge', short: 'PW', group: 'wedges', carry: 114, launch: 27, lift: 0.0037, check: 0.50, curve: 0.55, tempo: 0.9 },
  { id: 'GW', name: 'Gap Wedge',      short: 'GW', group: 'wedges', carry: 100, launch: 31, lift: 0.0040, check: 0.45, curve: 0.50, tempo: 0.9 },
  { id: 'SW', name: 'Sand Wedge',     short: 'SW', group: 'wedges', carry: 84,  launch: 36, lift: 0.0044, check: 0.40, curve: 0.45, tempo: 0.85 },
  { id: 'LW', name: 'Lob Wedge',      short: 'LW', group: 'wedges', carry: 64,  launch: 43, lift: 0.0049, check: 0.35, curve: 0.40, tempo: 0.85 },
  { id: 'PT', name: 'Putter',   group: 'putter', carry: 0, launch: 0, lift: 0, check: 1, curve: 0, tempo: 0.8 },
];

export const CLUB_GROUPS = [
  { id: 'driver', name: 'Driver',  desc: 'More distance and a bigger sweet spot off the tee.' },
  { id: 'woods',  name: 'Woods & Hybrid', desc: 'Long approach shots fly farther and straighter.' },
  { id: 'irons',  name: 'Irons',   desc: '5 through 9 iron: distance and accuracy.' },
  { id: 'wedges', name: 'Wedges',  desc: 'PW to LW: distance, accuracy and extra bite on the green.' },
  { id: 'putter', name: 'Putter',  desc: 'Longer putt preview line and a smoother stroke.' },
];
export const UPGRADE_COSTS = [150, 300, 550, 900, 1400];
export const MAX_LEVEL = UPGRADE_COSTS.length;

// Course themes drive colors, props and terrain style.
export const THEMES = {
  parkland: {
    sky: [0x5fa8e8, 0xcfe8f7], fog: 0xcfe8f7, ground: '#3f7f31', rough: '#559a3e',
    fairway: '#79c453', fairway2: '#6db749', green: '#a8e47c', green2: '#9bd96f', fringe: '#8ccb60',
    sand: '#f1dfa4', water: '#3d8fd6', waste: '#c9b37a', tee: '#80c95c', far: 0x4a8a37,
    hills: 3.2, props: 'trees',
  },
  desert: {
    sky: [0x4f9be0, 0xf7e6c8], fog: 0xf3e2c4, ground: '#d8b27a', rough: '#9aa65a',
    fairway: '#7fc256', fairway2: '#73b54c', green: '#abe67f', green2: '#9edb72', fringe: '#8ecd62',
    sand: '#f4dfa6', water: '#3a9ad0', waste: '#dcb87e', tee: '#87c65c', far: 0xcfa572,
    hills: 4.5, props: 'cactus',
  },
  seaside: {
    sky: [0x3e9fe6, 0xd8f0fb], fog: 0xd8f0fb, ground: '#4f9640', rough: '#66a849',
    fairway: '#82ca5c', fairway2: '#76bf52', green: '#b0e882', green2: '#a2de75', fringe: '#93d166',
    sand: '#f5e6b4', water: '#2f9fd8', waste: '#ecdca6', tee: '#8ccf65', far: 0x2f9fd8,
    hills: 2.4, props: 'palms',
  },
  // Windswept seaside links: golden fescue (deep rough), olive rough, firm fairways, a grey sea.
  links: {
    sky: [0x5c9cd6, 0xe2ecef], fog: 0xdce7ea, ground: '#bba95e', rough: '#8fa24c',
    fairway: '#86bf58', fairway2: '#7bb350', green: '#a6e07a', green2: '#98d46d', fringe: '#8cc561',
    sand: '#e8d6a6', water: '#3a83b0', waste: '#dfcf9f', tee: '#84c35c', far: 0x9a9a5c,
    hills: 3.0, props: 'gorse',
  },
};

// Hole specs: each of the 36 holes is designed. Geometry is generated from these by
// buildHole() (js/hole.js) with a seeded RNG for the small details.
//   par, len (yards); name: the hole's name.
//   turn: [[s, deg, r], ...] the line turns by deg (+ = left) at s yards, bending over r yards.
//   fw: fairway width (yards) or [[s, width], ...]; runs: [[s0, s1], ...] fairway runs
//   (s1 null = to the green); gap: 'waste' | 'rough' between runs; rough: rough width;
//   trees: how thickly trees crowd in (0.5 open .. 1.5 a chute).
//   green: { w, d (yards), ang (deg off the line), raise (plateau), bowl (punchbowl),
//   style: 'tier' | 'spine' | 'plain', front: false front }.
//   gb: greenside bunkers by angle round the green (0 = behind, 180 = short, + = left),
//   each deg or [deg, length, depth]; fb: random fairway bunkers.
//   elev: [[f, h], ...] lie of the land (f = fraction of the hole, h = yards); teeUp: raised tee.
//   haz: designed features [{ k: 'pond' | 'sea' | 'bunker' | 'waste' | 'pad' | 'tree', s | e, o, a, b, r, ... }]
//   (s = yards from the tee, e = yards from the green's centre, o = yards left (+) of the line;
//   a = half-width across, b = half-length along, r = turn (deg); waste: depth, rocks; tree: kind, sc).
//   water: 'island' | 'burn' (a creek across, at burn = fraction of the length or burnGap
//   yards short of the green); ocean: 'left' | 'right' with sea (shore distance, or [[f, d], ...])
//   and cliff (0.25 a beach .. 1.2 cliffs); wall: 'left' | 'right' (links stone wall on the
//   out-of-bounds line); wind: 'into' | 'help' (the wind blows down the hole's line).
// weatherOdds: chances of calm / breezy / windy / stormy when the weather is Random.
export const COURSES = [
  {
    id: 'maple', name: 'Maple Hills', theme: 'parkland', seed: 1101, level: 1,
    blurb: 'Rolling parkland: tree-lined doglegs, ponds, a creek and big oaks in the way.',
    holes: [
      { name: 'Welcome', par: 4, len: 365, turn: [[225, 24, 70]], fw: 46, rough: 16, trees: 0.8,
        elev: [[0, 2], [1, 0]], green: { w: 36, d: 40 }, gb: [150, -150],
        haz: [{ k: 'bunker', s: 235, o: -24, a: 7, b: 16 }] },
      { name: 'The Chute', par: 4, len: 400, turn: [], fw: [[0, 32], [190, 24], [270, 22], [320, 32]], rough: 6, trees: 1.5,
        teeUp: 2.5, elev: [[0, 3], [0.5, 0], [1, 1]], green: { w: 24, d: 46, ang: 20, style: 'spine' }, gb: [[-100, 1.3], 50],
        haz: [{ k: 'tree', s: 305, o: -15, kind: 'oak', sc: 1.4 }] },
      { name: 'Lily Pond', par: 3, len: 160, turn: [], runs: [[140, null]], trees: 1.1,
        green: { w: 44, d: 24, ang: -8 }, gb: [[25, 1.3], [-30, 1.1]],
        haz: [{ k: 'pond', s: 82, o: -4, a: 34, b: 44 }, { k: 'pond', s: 108, o: 18, a: 24, b: 26, r: 30 }] },
      { name: 'Creek Bend', par: 5, len: 535, turn: [[215, -28, 60], [400, 32, 60]], water: 'burn', burn: 0.58,
        fw: [[0, 38], [270, 30], [330, 30], [400, 36]], green: { w: 30, d: 36, raise: 1.6 }, gb: [[150, 1.3], -60],
        haz: [{ k: 'bunker', s: 240, o: -21, a: 6, b: 14 }] },
      { name: 'Cape Pond', par: 4, len: 345, turn: [[215, 55, 35]], fw: 34, trees: 1.2,
        green: { w: 26, d: 28 }, gb: [[-140, 1.1], 40],
        haz: [{ k: 'pond', s: 180, o: 44, a: 26, b: 42, r: 30 }] },
      { name: 'The Bowl', par: 3, len: 195, turn: [], elev: [[0, 0], [1, 5]], trees: 1.2,
        green: { w: 38, d: 34, bowl: 1.8, style: 'tier' }, gb: [160, -160, [95, 0.8], [-95, 0.8], [0, 1.2]] },
      { name: 'Twin Oaks', par: 4, len: 420, turn: [[300, -15, 80]], fw: 46, rough: 14,
        elev: [[0, 0], [0.55, 2], [1, -2]], green: { w: 34, d: 40, ang: -30 }, gb: [[-150, 1.4], [40, 0.8]],
        haz: [{ k: 'tree', s: 262, o: 7, kind: 'oak', sc: 1.35 }, { k: 'tree', s: 284, o: -8, kind: 'oak', sc: 1.25 }] },
      { name: 'Lakeside', par: 5, len: 550, turn: [[290, 22, 90]], fw: 36,
        green: { w: 30, d: 44, ang: 15 }, gb: [[-80, 1.3], -150],
        haz: [{ k: 'pond', s: 350, o: 46, a: 22, b: 60, r: 8 }, { k: 'pond', s: 445, o: 44, a: 22, b: 45 },
          { k: 'pond', e: -5, o: 50, a: 22, b: 30 }, { k: 'bunker', s: 430, o: -6, a: 15, b: 4, r: 25 }] },
      { name: 'Clubhouse', par: 4, len: 410, turn: [], teeUp: 5, elev: [[0, 4], [0.45, 0], [1, 2.5]],
        fw: [[0, 40], [215, 30], [275, 30], [300, 40]], green: { w: 42, d: 36, style: 'tier' }, gb: [-120, [30, 0.9]],
        haz: [{ k: 'bunker', s: 240, o: 19, a: 5, b: 13 }, { k: 'bunker', s: 258, o: -19, a: 5, b: 13 },
          { k: 'pond', e: -40, o: 16, a: 20, b: 13, r: -20 }] },
    ],
  },
  {
    id: 'mesa', name: 'Mesa Canyon', theme: 'desert', seed: 2207, level: 2,
    blurb: 'Desert target golf over canyons and washes. Hit the grass or play from the sand.',
    holes: [
      { name: 'Arroyo', par: 5, len: 525, turn: [[330, -20, 80]], runs: [[120, 285], [345, null]], teeUp: 2, elev: [[0, 2], [1, -1]],
        green: { w: 34, d: 36, bowl: 1.5 }, gb: [140, -30],
        haz: [{ k: 'waste', s: 315, o: 0, a: 70, b: 14, r: 25, depth: 3.5, rocks: 8 }] },
      { name: 'Mesa Top', par: 4, len: 390, turn: [[240, 30, 50]], runs: [[165, 290], [318, null]], fw: 30, teeUp: 2,
        elev: [[0, 9], [0.4, 1], [1, 0]], green: { w: 30, d: 30, raise: 2 }, gb: [[180, 1.2]] },
      { name: 'The Canyon', par: 3, len: 175, turn: [], runs: [[130, null]], teeUp: 1.5,
        green: { w: 40, d: 28, ang: 12 }, gb: [[150, 1.1], -20],
        haz: [{ k: 'waste', s: 82, o: 0, a: 85, b: 30, depth: 8, rocks: 10 }] },
      { name: 'Split Decision', par: 4, len: 425, turn: [[280, 18, 70]], runs: [[120, null]], fw: 30,
        green: { w: 24, d: 46, ang: 25 }, gb: [[-110, 1.3]],
        haz: [{ k: 'pad', s: 240, o: 48, a: 15, b: 50 }, { k: 'waste', s: 235, o: 25, a: 8, b: 55, rocks: 7 }] },
      { name: 'Driveable', par: 4, len: 320, turn: [[180, -50, 30]], runs: [[110, null]],
        green: { w: 42, d: 24, ang: -10 }, gb: [[180, 1.4]],
        haz: [{ k: 'waste', s: 200, o: -45, a: 32, b: 42, depth: 1.5, rocks: 10 }] },
      { name: 'Oasis', par: 5, len: 560, turn: [[200, 20, 60], [380, -25, 60]], runs: [[115, 300], [330, 455]],
        elev: [[0, 0], [1, -2]], green: { w: 34, d: 30, ang: -20 }, gb: [40],
        haz: [{ k: 'pond', e: -45, o: -8, a: 28, b: 18 }, { k: 'pond', e: 5, o: -44, a: 18, b: 32 },
          { k: 'tree', e: -72, o: -32, kind: 'palm', sc: 1.1 }, { k: 'tree', e: 25, o: -66, kind: 'palm', sc: 1.2 }] },
      { name: 'Long Drop', par: 3, len: 215, turn: [], runs: [[165, null]], teeUp: 2, elev: [[0, 12], [0.5, 4], [1, 0]],
        green: { w: 44, d: 32 }, gb: [0, 60, -60],
        haz: [{ k: 'waste', s: 100, o: 10, a: 40, b: 50, rocks: 8 }] },
      { name: 'The Wash', par: 4, len: 405, turn: [[245, 32, 55]], runs: [[110, null]],
        green: { w: 30, d: 40 }, gb: [-150, 120],
        haz: [{ k: 'waste', s: 190, o: 10, a: 95, b: 13, r: -55, depth: 3, rocks: 9 }] },
      { name: 'Canyon Rim', par: 5, len: 545, turn: [[280, -25, 70]], runs: [[115, 300], [330, null]], fw: 30,
        elev: [[0, 0], [1, 5]], green: { w: 32, d: 42, ang: 20, raise: 1.2 }, gb: [[130, 1.2], -60],
        haz: [{ k: 'waste', s: 240, o: -50, a: 26, b: 140, depth: 7, rocks: 12 }] },
    ],
  },
  {
    id: 'coral', name: 'Coral Cove', theme: 'seaside', seed: 3313, level: 3,
    blurb: 'Clifftop golf: carries over the sea, lagoons, beach bunkers and an island green.',
    holes: [
      { name: 'Shoreline', par: 4, len: 375, turn: [[230, -22, 70]], ocean: 'right', sea: [[0, 54], [0.6, 48], [1, 40]], cliff: 0.8,
        elev: [[0, 4], [1, 4]], fw: 38, green: { w: 34, d: 36 }, gb: [[110, 1.2], 160],
        haz: [{ k: 'waste', s: 250, o: -30, a: 14, b: 42 }] },
      { name: 'Island', par: 3, len: 150, turn: [], water: 'island', teeUp: 2, green: { w: 30, d: 30 }, gb: [] },
      { name: 'Cove Carry', par: 4, len: 395, turn: [[260, 12, 80]], ocean: 'left', sea: 44, cliff: 1.0, runs: [[165, null]],
        elev: [[0, 5], [1, 4]], green: { w: 36, d: 34 }, gb: [150, -150, [0, 1.2]],
        haz: [{ k: 'sea', s: 95, o: 18, a: 55, b: 36, r: -15 }] },
      { name: 'Palm Alley', par: 4, len: 430, turn: [[250, -20, 70]], fw: 30, rough: 8, trees: 1.4,
        green: { w: 28, d: 44, ang: -30 }, gb: [[150, 1.2]],
        haz: [{ k: 'pad', s: 250, o: -46, a: 14, b: 50 }, { k: 'pond', s: 245, o: -23, a: 7, b: 48 }] },
      { name: 'Cliffhanger', par: 3, len: 200, turn: [], ocean: 'right', sea: 48, cliff: 1.2, runs: [[150, null]], teeUp: 1,
        elev: [[0, 6], [1, 5]], green: { w: 40, d: 32 }, gb: [[100, 1.3], 150],
        haz: [{ k: 'sea', s: 95, o: -30, a: 58, b: 40, r: 10 }, { k: 'pad', s: 120, o: 48, a: 16, b: 22 }] },
      { name: 'Lagoon', par: 4, len: 335, turn: [[200, 40, 45]], fw: 34, trees: 1.2,
        green: { w: 30, d: 28 }, gb: [[-100, 1.2]],
        haz: [{ k: 'pond', e: -36, o: 12, a: 24, b: 12, r: 20 }, { k: 'pond', e: 0, o: 38, a: 14, b: 30 }, { k: 'pond', e: 34, o: 8, a: 26, b: 12 }] },
      { name: 'Headland', par: 4, len: 430, turn: [[230, 48, 40]], ocean: 'left', sea: 46, cliff: 1.0,
        elev: [[0, 5], [1, 5]], green: { w: 32, d: 38, ang: -15 }, gb: [-120, 150],
        haz: [{ k: 'sea', s: 205, o: 55, a: 40, b: 60, r: 30 }] },
      { name: 'Beach Road', par: 5, len: 515, turn: [[300, -14, 90]], ocean: 'left', sea: 40, runs: [[32, 290], [330, null]], trees: 0.8,
        green: { w: 30, d: 40, raise: 1.5 }, gb: [-140, -40, 150],
        haz: [{ k: 'waste', s: 310, o: 20, a: 60, b: 18 }] },
      { name: 'Lighthouse', par: 4, len: 425, turn: [[250, -18, 80]], ocean: 'right', sea: [[0, 48], [0.6, 44], [0.85, 34], [1, 30]], cliff: 1.2,
        teeUp: 2, elev: [[0, 6], [1, 5]], green: { w: 30, d: 34 }, gb: [120, 60],
        haz: [{ k: 'sea', e: 44, o: -6, a: 40, b: 14 }, { k: 'sea', e: -42, o: -40, a: 14, b: 18 }] },
    ],
  },
  {
    id: 'highland', name: 'Highland Links', theme: 'links', seed: 4421, level: 2,
    weatherOdds: [0.05, 0.4, 0.4, 0.15],
    blurb: 'Windswept links: firm rolling fairways, pot bunkers, burns and gorse.',
    holes: [
      { name: 'Burnside', par: 4, len: 390, turn: [[250, 16, 90]], fw: 50, water: 'burn', burnGap: 30, wall: 'right',
        green: { w: 40, d: 36 }, gb: [150, -150], fb: 2 },
      { name: 'The Dunes', par: 4, len: 410, turn: [[235, 32, 50]], teeUp: 4.5, elev: [[0, 5], [0.35, 0], [1, 0.5]],
        green: { w: 36, d: 40, bowl: 2 }, gb: [-130],
        haz: [{ k: 'bunker', s: 250, o: 2, a: 3.6 }, { k: 'bunker', s: 262, o: -7, a: 3.3 }, { k: 'bunker', s: 272, o: 8, a: 3.2 }] },
      { name: 'Long Burn', par: 5, len: 545, turn: [[210, -20, 70], [390, 24, 70]], water: 'burn', burn: 0.56, wall: 'left', wind: 'help',
        fw: [[0, 40], [280, 30], [330, 30], [360, 42]], green: { w: 26, d: 50, ang: -10 }, gb: [160, -40],
        haz: [{ k: 'bunker', e: -75, o: 0, a: 4 }, { k: 'bunker', e: -80, o: 10, a: 3.6 }, { k: 'bunker', e: -72, o: -10, a: 3.6 }] },
      { name: 'Postage Stamp', par: 3, len: 165, turn: [], ocean: 'left', sea: 55, wind: 'into',
        green: { w: 24, d: 24, raise: 1.6 }, gb: [180, 130, -130, 70, -70] },
      { name: 'Sea Hole', par: 4, len: 330, turn: [[180, -28, 50]], ocean: 'right', sea: [[0, 52], [1, 38]], cliff: 0.35,
        green: { w: 34, d: 30 }, gb: [110, 160],
        haz: [{ k: 'bunker', s: 215, o: 10, a: 3.5 }, { k: 'bunker', e: -35, o: 14, a: 3.4 }] },
      { name: 'Road Hole', par: 4, len: 455, turn: [[240, -38, 45]], wall: 'right', wind: 'into', fb: 2,
        green: { w: 22, d: 46, ang: 40 }, gb: [[170, 1.1], -40] },
      { name: 'Burn Carry', par: 3, len: 205, turn: [], water: 'burn', burn: 0.5, wall: 'left',
        green: { w: 42, d: 40, style: 'tier' }, gb: [30, -30, -100] },
      { name: 'Double Dogleg', par: 5, len: 525, turn: [[200, 25, 60], [370, -32, 60]], ocean: 'right', sea: 58, wind: 'help', fb: 3,
        elev: [[0, 0], [0.5, -1.5], [1, 1]], green: { w: 34, d: 44 }, gb: [150, -150, 0] },
      { name: 'Home', par: 4, len: 430, turn: [], fw: 60, water: 'burn', burn: 0.28, wall: 'left', fb: 1,
        elev: [[0, 0], [1, 2.5]], green: { w: 40, d: 38, raise: 1.3, front: true }, gb: [] },
    ],
  },
];

// ---------- Shop catalog ----------
// Balls may carry a small perk. dist: distance multiplier, acc: sweet spot multiplier, bite: extra check.
export const BALLS = [
  { id: 'white',  name: 'Classic White', color: 0xffffff, price: 0 },
  { id: 'yellow', name: 'Sunburst',      color: 0xffe14d, price: 100 },
  { id: 'pink',   name: 'Bubblegum',     color: 0xff7fc4, price: 150 },
  { id: 'orange', name: 'Orange Crush',  color: 0xff8a2b, price: 150 },
  { id: 'lime',   name: 'Electric Lime', color: 0xb6ff3b, price: 150 },
  { id: 'tourd',  name: 'Tour Distance', color: 0xeaf4ff, price: 700, perk: { dist: 1.03 }, perkText: '+3% distance' },
  { id: 'tours',  name: 'Tour Spin',     color: 0xfff6e8, price: 700, perk: { bite: 0.85 }, perkText: 'Stops faster on greens' },
  { id: 'gold',   name: '24K Gold',      color: 0xffc82e, price: 1500, perk: { dist: 1.02, acc: 1.1 }, perkText: '+2% distance, bigger sweet spot', metal: true },
];

export const TRAILS = [
  { id: 'none',    name: 'No Trail',      price: 0 },
  { id: 'white',   name: 'Contrail',      price: 120, colors: [0xffffff] },
  { id: 'fire',    name: 'Fireball',      price: 400, colors: [0xffe14d, 0xff7a1a, 0xe8301c] },
  { id: 'ice',     name: 'Ice Comet',     price: 400, colors: [0xffffff, 0x8fe3ff, 0x3a9cff] },
  { id: 'rainbow', name: 'Rainbow',       price: 750, colors: [0xff4d4d, 0xffa24d, 0xffe14d, 0x5fe05f, 0x4dc3ff, 0x9b6bff] },
];

// Apparel. Brands are all made up. pattern: solid | stripes | pinstripe | band | dots | plaid |
// argyle | camo | floral | checker | ombre | stars | jungle.  color2 is the pattern colour.
export const APPAREL_BRANDS = ['Back Nine Co.', 'Loft Life', 'Dogleg', 'Mulligan Supply', 'Tee Time Threads', 'Divot Club', 'Sunday Bloom'];
export const SHIRTS = [
  { id: 'sky',    name: 'Sky Polo',        brand: 'Back Nine Co.', color: 0x4ea5ff, price: 0 },
  { id: 'red',    name: 'Sunday Red',      brand: 'Back Nine Co.', color: 0xe53935, price: 0 },
  { id: 'white',  name: 'Clubhouse White', brand: 'Back Nine Co.', color: 0xf5f5f5, price: 0 },
  { id: 'green',  name: 'Fairway Green',   brand: 'Back Nine Co.', color: 0x5cb85c, price: 40 },
  { id: 'navy',   name: 'Navy',            brand: 'Loft Life', color: 0x22346b, price: 60 },
  { id: 'mint',   name: 'Mint',            brand: 'Loft Life', color: 0x7be0b8, price: 60 },
  { id: 'pink',   name: 'Flamingo',        brand: 'Loft Life', color: 0xff8fb8, price: 80 },
  { id: 'purple', name: 'Royal Purple',    brand: 'Loft Life', color: 0x7b4bd6, price: 80 },
  { id: 'orange', name: 'Tangerine',       brand: 'Loft Life', color: 0xff9534, price: 80 },
  { id: 'black',  name: 'Midnight',        brand: 'Dogleg', color: 0x24242a, price: 120 },
  { id: 'breton', name: 'Breton Stripe',   brand: 'Dogleg', pattern: 'stripes', color: 0xf7f7f2, color2: 0x22346b, price: 120 },
  { id: 'mintstripe', name: 'Mint Stripe', brand: 'Dogleg', pattern: 'stripes', color: 0xffffff, color2: 0x6fd6ae, price: 120 },
  { id: 'pin',    name: 'Pinstripe',       brand: 'Tee Time Threads', pattern: 'pinstripe', color: 0x2b3a67, color2: 0xe8ecf5, price: 140 },
  { id: 'bandred', name: 'Chest Band Red', brand: 'Tee Time Threads', pattern: 'band', color: 0xffffff, color2: 0xd32f2f, price: 150 },
  { id: 'bandgreen', name: 'Clubhouse Band', brand: 'Tee Time Threads', pattern: 'band', color: 0xf3f3ee, color2: 0x1b7a43, price: 150 },
  { id: 'dots',   name: 'Polka Party',     brand: 'Mulligan Supply', pattern: 'dots', color: 0xff8fb8, color2: 0xffffff, price: 160 },
  { id: 'navydots', name: 'Navy Dots',     brand: 'Mulligan Supply', pattern: 'dots', color: 0x22346b, color2: 0xffffff, price: 160 },
  { id: 'tartan', name: 'Highland Tartan', brand: 'Mulligan Supply', pattern: 'plaid', color: 0xb71c1c, color2: 0x1a237e, price: 200 },
  { id: 'argyle', name: 'Argyle Classic',  brand: 'Tee Time Threads', pattern: 'argyle', color: 0x22346b, color2: 0x4ea5ff, price: 220 },
  { id: 'camo',   name: 'Bunker Camo',     brand: 'Divot Club', pattern: 'camo', color: 0xa89f6a, color2: 0x5b6b3a, price: 220 },
  { id: 'check',  name: 'Checkerboard',    brand: 'Divot Club', pattern: 'checker', color: 0x1f1f24, color2: 0xf2f2f2, price: 200 },
  { id: 'aloha',  name: 'Aloha Fairway',   brand: 'Sunday Bloom', pattern: 'floral', color: 0x14a3a3, color2: 0xff6f91, price: 260 },
  { id: 'sunset', name: 'Sunset Fade',     brand: 'Sunday Bloom', pattern: 'ombre', color: 0xff9534, color2: 0x7b4bd6, price: 240 },
  { id: 'stars',  name: 'Stars & Pars',    brand: 'Sunday Bloom', pattern: 'stars', color: 0x1a2a5a, color2: 0xffffff, price: 260 },
  { id: 'jungle', name: 'Jungle Stripe',   brand: 'Divot Club', pattern: 'jungle', color: 0xff9800, color2: 0x1f1f1f, price: 320 },
  { id: 'gold',   name: 'Champion Gold',   brand: 'Royal Eagle', color: 0xf2c230, price: 300 },
];
// shorts: true makes them shorts (bare shins, taller socks).
export const PANTS = [
  { id: 'khaki', name: 'Khaki',         brand: 'Back Nine Co.', color: 0xa8976e, price: 0 },
  { id: 'white', name: 'White',         brand: 'Back Nine Co.', color: 0xf0f0f0, price: 0 },
  { id: 'shorts', name: 'Stone Shorts', brand: 'Back Nine Co.', color: 0xe8e2d2, shorts: true, price: 0 },
  { id: 'navy',  name: 'Navy',          brand: 'Loft Life', color: 0x26355f, price: 50 },
  { id: 'gray',  name: 'Slate',         brand: 'Loft Life', color: 0x6b7280, price: 50 },
  { id: 'black', name: 'Black',         brand: 'Dogleg', color: 0x222226, price: 80 },
  { id: 'navyshorts', name: 'Navy Shorts', brand: 'Loft Life', color: 0x26355f, shorts: true, price: 60 },
  { id: 'khakishorts', name: 'Khaki Shorts', brand: 'Back Nine Co.', color: 0xa8976e, shorts: true, price: 60 },
  { id: 'pinpants', name: 'Pinstripe Slacks', brand: 'Tee Time Threads', pattern: 'pinstripe', color: 0x4a4f5a, color2: 0xd9dde5, price: 150 },
  { id: 'plaid', name: 'Loud Plaid',    brand: 'Mulligan Supply', pattern: 'plaid', color: 0xc62828, color2: 0xffd54f, price: 150 },
  { id: 'tartanshorts', name: 'Tartan Shorts', brand: 'Mulligan Supply', pattern: 'plaid', color: 0x1b5e20, color2: 0x0d47a1, shorts: true, price: 180 },
  { id: 'checkpants', name: 'Checker Pants', brand: 'Divot Club', pattern: 'checker', color: 0x1f1f24, color2: 0xf2f2f2, price: 180 },
  { id: 'argylepants', name: 'Argyle Slacks', brand: 'Tee Time Threads', pattern: 'argyle', color: 0x7b4bd6, color2: 0xffc82e, price: 220 },
  { id: 'camoshorts', name: 'Camo Shorts', brand: 'Divot Club', pattern: 'camo', color: 0xa89f6a, color2: 0x5b6b3a, shorts: true, price: 160 },
  { id: 'alohashorts', name: 'Aloha Shorts', brand: 'Sunday Bloom', pattern: 'floral', color: 0x1565c0, color2: 0xffeb3b, shorts: true, price: 200 },
];
export const SHOES = [
  { id: 'white',  name: 'Tour White',     color: 0xfafafa, color2: 0xd9dde2, price: 0 },
  { id: 'loafer', name: 'Brown Spikes',   color: 0x5d3a22, color2: 0x3b2414, price: 0 },
  { id: 'black',  name: 'Black Leather',  color: 0x23232a, color2: 0x111111, price: 60 },
  { id: 'saddle', name: 'Saddle Shoes',   color: 0xfafafa, color2: 0x6b4226, price: 120 },
  { id: 'neon',   name: 'Neon Runners',   color: 0x7dff6b, color2: 0x1f1f1f, price: 160 },
  { id: 'gold',   name: 'Gold Spikes',    color: 0xf2c230, color2: 0xffffff, price: 400 },
];
export const GLASSES = [
  { id: 'none',   name: 'None',          price: 0 },
  { id: 'round',  name: 'Round Specs',   color: 0xffffff, price: 60 },
  { id: 'specs',  name: 'Bold Frames',   color: 0x1f1f1f, price: 60 },
  { id: 'shades', name: 'Shades',        color: 0x1f1f1f, lens: 0x20262e, price: 120 },
  { id: 'sport',  name: 'Sport Wraps',   color: 0xff5a5a, lens: 0x3a6fd8, price: 180 },
  { id: 'aviator', name: 'Gold Aviators', color: 0xf2c230, lens: 0x4a3a2a, price: 300 },
];
export const FACIAL_HAIR = [
  { id: 'none',     name: 'Clean Shave', price: 0 },
  { id: 'stubble',  name: 'Stubble',     price: 40 },
  { id: 'mustache', name: 'Mustache',    price: 80 },
  { id: 'goatee',   name: 'Goatee',      price: 100 },
  { id: 'beard',    name: 'Full Beard',  price: 150 },
  { id: 'wizard',   name: 'Wizard Beard', price: 400 },
];
export const HAIR_COLORS = [
  { id: 'brown',  name: 'Brown',  color: 0x4a3426, price: 0 },
  { id: 'black',  name: 'Black',  color: 0x1e1a18, price: 0 },
  { id: 'blonde', name: 'Blonde', color: 0xd9b35a, price: 40 },
  { id: 'red',    name: 'Ginger', color: 0xb5512b, price: 40 },
  { id: 'gray',   name: 'Silver', color: 0x9a9a9a, price: 60 },
  { id: 'white',  name: 'Snow',   color: 0xf2f2ee, price: 60 },
  { id: 'blue',   name: 'Electric Blue', color: 0x2f6bff, price: 150 },
];
export const HATS = [
  { id: 'cap',    name: 'Ball Cap',    price: 0 },
  { id: 'none',   name: 'No Hat',      price: 0 },
  { id: 'visor',  name: 'Visor',       price: 80 },
  { id: 'bucket', name: 'Bucket Hat',  price: 150 },
  { id: 'flat',   name: 'Flat Cap',    price: 200 },
  { id: 'crown',  name: 'Champion Crown', price: 2500 },
];
// Full-body novelty costumes (original designs). They cover the shirt, pants and hat.
// Full-body costumes. Each costume's look (colours, painted suit, 3D pieces) is in
// js/costumes.js (ART + painters) and golfer.js applyCostume. beard / hairColor override the
// golfer's own under the costume.
export const COSTUMES = [
  { id: 'none', name: 'No Costume', price: 0 },
  { id: 'bear', name: 'Bear Suit', price: 2000 },
  { id: 'santa', name: 'Santa Suit', price: 2200, beard: 'beard', hairColor: 'white' },
  { id: 'banana', name: 'Banana Suit', price: 1800 },
  { id: 'dino', name: 'Dino Suit', price: 2400 },
  { id: 'astro', name: 'Astronaut', price: 2500 },
  { id: 'hero', name: 'Captain Birdie', price: 2300 },
  { id: 'webslinger', name: 'Web Slinger', price: 2600 },
  { id: 'grump', name: 'Grumpy Green', price: 2500 },
];
export const HAT_COLORS = [
  { id: 'white', color: 0xffffff, price: 0 },
  { id: 'navy',  color: 0x22346b, price: 0 },
  { id: 'red',   color: 0xe53935, price: 40 },
  { id: 'green', color: 0x2e7d32, price: 40 },
  { id: 'black', color: 0x222226, price: 40 },
  { id: 'pink',  color: 0xff8fb8, price: 60 },
  { id: 'gold',  color: 0xf2c230, price: 120 },
];
export const SKINS = [0xf6d2b3, 0xe7b48f, 0xc98e66, 0x9a6544, 0x6b4430];

// ---------- Course difficulty and weather ----------
export const LEVELS = { 1: 'Beginner', 2: 'Intermediate', 3: 'Expert' };

// Conditions for a round. Each hole's wind is drawn from the range (same code = same wind).
// Rain softens the ground (less roll, slower greens) and knocks a little off every carry.
export const WEATHER = [
  { id: 'calm', name: 'Calm', icon: '☀️', wind: [0, 5] },
  { id: 'breezy', name: 'Breezy', icon: '🌤️', wind: [3, 10] },
  { id: 'windy', name: 'Windy', icon: '💨', wind: [8, 16] },
  { id: 'storm', name: 'Stormy', icon: '🌧️', wind: [11, 20], rain: true },
];
// Odds of each condition when "Random" is picked: tougher courses and tours get rougher days.
const WEATHER_ODDS = {
  1: [0.45, 0.45, 0.1, 0],
  2: [0.15, 0.45, 0.3, 0.1],
  3: [0, 0.3, 0.45, 0.25],
};
/** Resolve the round's conditions from a choice ('random' or an id), the course and the round code. */
export function pickWeather(choice, course, code, tourShift = 0) {
  const fixed = WEATHER.find((w) => w.id === choice);
  if (fixed) return fixed;
  let h = 2166136261;
  for (const ch of `wx:${course.id}:${code}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const r = ((h >>> 0) % 10000) / 10000;
  const odds = course.weatherOdds || WEATHER_ODDS[course.level || 1];
  let i = 0, acc = odds[0];
  while (r > acc && i < odds.length - 1) acc += odds[++i];
  return WEATHER[Math.min(WEATHER.length - 1, i + tourShift)];
}

// ---------- Tournaments ----------
// field: CPU skill tier. prizes: coins by finishing place (1st..). unlock: requirement key.
export const TOURS = [
  {
    id: 'am', name: 'Amateur Series', field: 'amateur', unlock: null,
    events: [
      { id: 'am1', name: 'Maple Hills Invitational', course: 'maple' },
      { id: 'am2', name: 'Mesa Canyon Open', course: 'mesa' },
      { id: 'am3', name: 'Coral Cove Classic', course: 'coral' },
      { id: 'am4', name: 'Highland Links Trophy', course: 'highland' },
    ],
    prizes: [300, 180, 120, 70, 50, 30, 20, 10],
  },
  {
    id: 'pro', name: 'Pro Tour', field: 'pro', unlock: 'am_top3', weatherShift: 0,
    unlockText: 'Finish top 3 in any Amateur event',
    events: [
      { id: 'pro1', name: 'The Maple Masters', course: 'maple' },
      { id: 'pro2', name: 'Desert Shootout', course: 'mesa' },
      { id: 'pro3', name: 'Cove Championship', course: 'coral' },
      { id: 'pro4', name: 'The Highland Open', course: 'highland' },
    ],
    prizes: [700, 420, 280, 160, 110, 70, 45, 25],
  },
  {
    id: 'elite', name: 'Champions League', field: 'elite', unlock: 'pro_win', weatherShift: 1,
    unlockText: 'Win any Pro Tour event',
    events: [
      { id: 'el1', name: 'Grand Slam: Maple', course: 'maple' },
      { id: 'el2', name: 'Grand Slam: Mesa', course: 'mesa' },
      { id: 'el3', name: 'Grand Slam: Coral', course: 'coral' },
      { id: 'el4', name: 'Grand Slam: Highland', course: 'highland' },
    ],
    prizes: [1500, 900, 600, 350, 240, 150, 100, 60],
  },
];

// Probability of [eagle, birdie, par, bogey, double] for each CPU tier.
export const SKILL = {
  rookie:  [0.002, 0.06, 0.40, 0.36, 0.178],
  amateur: [0.004, 0.08, 0.43, 0.35, 0.136],
  pro:     [0.015, 0.21, 0.56, 0.19, 0.025],
  elite:   [0.03,  0.27, 0.56, 0.13, 0.01],
};

export const CPU_NAMES = [
  'Dusty Divot', 'Sandy Banks', 'Chip McGee', 'Birdie Rae', 'Grip Stevens', 'Ace Holloway',
  'Bogey Barnes', 'Lefty Lopez', 'Woody Pines', 'Fairway Frank', 'Penny Putts', 'Duke Dogleg',
  'Max Loft', 'Tee Jay Brooks', 'Hank Hazard', 'Rory Ridge', 'Gus Greenside', 'Mia Mulligan',
  'Skip Wedgewood', 'Holly Inone', 'Cash Carter', 'Vic Vardon', 'Lulu Links', 'Ollie Overlap',
];

export const RIVALS = [
  { id: 'r1', name: 'Bogey Barnes', skill: 'rookie',  course: 'maple', prize: 80,  blurb: 'Weekend hacker. Loves a mulligan.' },
  { id: 'r2', name: 'Sandy Banks',  skill: 'amateur', course: 'mesa',  prize: 150, blurb: 'Lives in the bunkers, somehow escapes.' },
  { id: 'r3', name: 'Chip McGee',   skill: 'amateur', course: 'coral', prize: 200, blurb: 'Deadly from 50 yards in.' },
  { id: 'r7', name: 'Lulu Links',   skill: 'amateur', course: 'highland', prize: 220, blurb: 'Bumps and runs everything along the ground.' },
  { id: 'r4', name: 'Birdie Rae',   skill: 'pro',     course: 'maple', prize: 350, blurb: 'Club champion three years running.' },
  { id: 'r5', name: 'Duke Dogleg',  skill: 'pro',     course: 'mesa',  prize: 450, blurb: 'Cuts every corner. Every one.' },
  { id: 'r8', name: 'Rory Ridge',   skill: 'pro',     course: 'highland', prize: 500, blurb: 'Grew up in the wind. Keeps it low and never minds the rain.' },
  { id: 'r6', name: 'Holly Inone',  skill: 'elite',   course: 'coral', prize: 900, blurb: 'The best player on the island. Beat her.' },
];

// ---------- Shot shapes ----------
// side: side spin (+ curves right); launch: degrees added; launchMul: scales launch;
// lift: lift multiplier; check: roll-out multiplier (lower stops faster); wind: wind effect.
export const SHOT_SHAPES = [
  { id: 'normal', name: 'Normal', hint: 'Straight' },
  { id: 'draw', name: 'Draw', hint: 'Right to left, runs out', side: -0.00052, launch: -1, lift: 0.97, check: 1.18 },
  { id: 'fade', name: 'Fade', hint: 'Left to right, lands soft', side: 0.00052, launch: 1, lift: 1.03, check: 0.84 },
  { id: 'stinger', name: 'Stinger', hint: 'Low, under the wind', launchMul: 0.5, lift: 0.55, check: 1.5, wind: 0.4, maxClub: 8 },
  { id: 'high', name: 'High', flop: 'Flop', hint: 'Sky high, stops fast', launch: 7, lift: 1.22, check: 0.68, wind: 1.3 },
];

// ---------- Club makers (one per upgrade level; all made up) ----------
export const CLUB_BRANDS = ['Marketplace', 'Sandtrap & Co.', 'Fairview Forge', 'Kingfisher Tour', 'Royal Eagle', 'Legend Series'];
