// Player profile persisted in localStorage (works offline, stays on the device).
const KEY = 'birdiebros.save.v1';

function defaults() {
  return {
    name: 'Player 1',
    coins: 250,
    upgrades: { driver: 0, woods: 0, irons: 0, wedges: 0, putter: 0 },
    owned: {
      balls: ['white'], trails: ['none'],
      shirts: ['sky', 'red', 'white', 'green'], pants: ['khaki', 'white', 'shorts'],
      hats: ['cap', 'none'], hatColors: ['white', 'navy', 'green'],
      shoes: ['white', 'loafer'], glasses: ['none', 'round'], beards: ['none', 'beard'],
      hairColors: ['brown', 'black', 'white'], costumes: [],
    },
    // The starter look: green polo, stone shorts, round specs and a big white beard.
    eq: {
      ball: 'white', trail: 'none', shirt: 'green', pants: 'shorts', hat: 'cap', hatColor: 'green', skin: 0,
      shoes: 'loafer', glasses: 'round', beard: 'beard', hairColor: 'white', costume: 'none',
    },
    records: {},          // courseId -> best strokes (9 holes)
    history: [],          // recent rounds
    unlocks: { am_top3: false, pro_win: false },
    tourResults: {},      // eventId -> best finish
    rivals: {},           // rivalId -> { w, l, h }
    stats: { rounds: 0, holesInOne: 0, eagles: 0, birdies: 0, coinsEarned: 0 },
    settings: { sound: true, tips: true },
  };
}

function mergeDeep(base, saved) {
  if (typeof base !== 'object' || base === null || Array.isArray(base)) return saved ?? base;
  const out = { ...base };
  for (const k of Object.keys(saved || {})) {
    out[k] = k in base ? mergeDeep(base[k], saved[k]) : saved[k];
  }
  return out;
}

export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return mergeDeep(defaults(), JSON.parse(raw));
  } catch (e) { console.warn('save load failed', e); }
  return defaults();
}

export function writeSave(save) {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { console.warn('save failed', e); }
}

export function resetSave() {
  localStorage.removeItem(KEY);
  return defaults();
}
