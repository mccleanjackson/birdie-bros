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

// Hole specs. Geometry and details are generated from these with a seeded RNG.
// shape: straight | left | right | s.  water: none | front | left | right | cross | island.
// ocean: which side the sea is on (seaside courses).
// Links extras: water 'burn' (a creek across the hole) at burn (fraction of the length) or
// burnGap (yards short of the green's front edge); wall: 'left' | 'right' (a dry-stone wall
// on the out-of-bounds line); wind: 'into' | 'help' (the wind blows down the hole's line).
// weatherOdds: chances of calm / breezy / windy / stormy when the weather is Random.
export const COURSES = [
  {
    id: 'maple', name: 'Maple Hills', theme: 'parkland', seed: 1101, level: 1,
    blurb: 'Rolling parkland, tall trees and friendly fairways.',
    holes: [
      { par: 4, len: 372, shape: 'right', water: 'none', bunkers: 3 },
      { par: 3, len: 158, shape: 'straight', water: 'front', bunkers: 2 },
      { par: 5, len: 515, shape: 'left', water: 'none', bunkers: 4 },
      { par: 4, len: 405, shape: 'straight', water: 'none', bunkers: 4 },
      { par: 3, len: 184, shape: 'straight', water: 'none', bunkers: 3 },
      { par: 4, len: 352, shape: 'right', water: 'left', bunkers: 2 },
      { par: 5, len: 538, shape: 's', water: 'cross', bunkers: 3 },
      { par: 4, len: 425, shape: 'left', water: 'none', bunkers: 3 },
      { par: 4, len: 390, shape: 'straight', water: 'front', bunkers: 2 },
    ],
  },
  {
    id: 'mesa', name: 'Mesa Canyon', theme: 'desert', seed: 2207, level: 2,
    blurb: 'Desert target golf. Hit the grass or play from the sand.',
    holes: [
      { par: 4, len: 380, shape: 'left', water: 'none', bunkers: 2 },
      { par: 5, len: 530, shape: 'right', water: 'none', bunkers: 3 },
      { par: 3, len: 172, shape: 'straight', water: 'none', bunkers: 3 },
      { par: 4, len: 418, shape: 'straight', water: 'right', bunkers: 2 },
      { par: 4, len: 340, shape: 'right', water: 'none', bunkers: 3 },
      { par: 3, len: 205, shape: 'straight', water: 'front', bunkers: 1 },
      { par: 5, len: 555, shape: 's', water: 'none', bunkers: 4 },
      { par: 4, len: 395, shape: 'left', water: 'left', bunkers: 2 },
      { par: 4, len: 432, shape: 'straight', water: 'none', bunkers: 3 },
    ],
  },
  {
    id: 'coral', name: 'Coral Cove', theme: 'seaside', seed: 3313, level: 3,
    blurb: 'Ocean views, sea breezes and an island green.',
    holes: [
      { par: 4, len: 365, shape: 'left', water: 'none', bunkers: 3, ocean: 'right' },
      { par: 3, len: 145, shape: 'straight', water: 'island', bunkers: 1 },
      { par: 5, len: 505, shape: 'right', water: 'none', bunkers: 3, ocean: 'left' },
      { par: 4, len: 398, shape: 'straight', water: 'left', bunkers: 3 },
      { par: 4, len: 335, shape: 'right', water: 'front', bunkers: 2, ocean: 'left' },
      { par: 3, len: 192, shape: 'straight', water: 'none', bunkers: 4, ocean: 'right' },
      { par: 5, len: 548, shape: 's', water: 'cross', bunkers: 3 },
      { par: 4, len: 410, shape: 'left', water: 'none', bunkers: 3, ocean: 'right' },
      { par: 4, len: 420, shape: 'straight', water: 'front', bunkers: 2, ocean: 'left' },
    ],
  },
  {
    id: 'highland', name: 'Highland Links', theme: 'links', seed: 4421, level: 2,
    weatherOdds: [0.05, 0.4, 0.4, 0.15],
    blurb: 'Windswept links: firm rolling fairways, pot bunkers, burns and gorse.',
    holes: [
      { par: 4, len: 384, shape: 'right', water: 'none', bunkers: 4, wall: 'left' },
      { par: 5, len: 522, shape: 's', water: 'burn', burn: 0.56, bunkers: 5, wind: 'help' },
      { par: 3, len: 162, shape: 'straight', water: 'none', bunkers: 4, ocean: 'left' },
      { par: 4, len: 446, shape: 'straight', water: 'none', bunkers: 3, wind: 'into', wall: 'right' },
      { par: 4, len: 318, shape: 'left', water: 'none', bunkers: 5, ocean: 'right' },
      { par: 4, len: 405, shape: 'right', water: 'burn', burn: 0.6, bunkers: 3 },
      { par: 3, len: 198, shape: 'straight', water: 'burn', burn: 0.6, bunkers: 3 },
      { par: 5, len: 548, shape: 'left', water: 'none', bunkers: 6, ocean: 'right' },
      { par: 4, len: 428, shape: 's', water: 'burn', burnGap: 27, bunkers: 4, wall: 'right' },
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
