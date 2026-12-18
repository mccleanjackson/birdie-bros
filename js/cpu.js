// Computer opponents: hole-by-hole score simulation for tournaments and matches.
import { SKILL, CPU_NAMES } from './data.js';
import { mulberry32, hashSeed, shuffle } from './util.js';

/** Sample a CPU score for one hole. form shifts a player hot (<0) or cold (>0). */
export function cpuHoleScore(rand, skill, par, form = 0) {
  let p = SKILL[skill].slice();
  // Par 5s give up more birdies, par 3s fewer.
  if (par === 5) p = [p[0] * 3, p[1] * 1.5, p[2], p[3] * 0.8, p[4] * 0.7];
  if (par === 3) p = [p[0] * 0.2, p[1] * 0.85, p[2] * 1.1, p[3], p[4]];
  // Form: move weight between good and bad outcomes.
  const k = Math.exp(-form);
  p = [p[0] * k, p[1] * k, p[2], p[3] / k, p[4] / k];
  const sum = p.reduce((a, b) => a + b, 0);
  let r = rand() * sum;
  const deltas = [-2, -1, 0, 1, 2];
  for (let i = 0; i < 5; i++) {
    if ((r -= p[i]) <= 0) {
      if (deltas[i] === -2 && par === 3 && rand() < 0.5) return 1; // the rare ace
      return Math.max(1, par + deltas[i] + (deltas[i] === 2 && rand() < 0.2 ? 1 : 0));
    }
  }
  return par;
}

/** Build a field of CPU players for a tournament. */
export function makeField(eventId, skill, count, code) {
  const rand = mulberry32(hashSeed('field', eventId, code));
  const names = shuffle(rand, CPU_NAMES).slice(0, count);
  return names.map((name, i) => ({
    name, cpu: true, skill,
    form: (rand() - 0.5) * 0.9,
    rand: mulberry32(hashSeed('cpu', eventId, code, i)),
    scores: [],
  }));
}

/** Sort a leaderboard by score to par (lower is better), ties by name. */
export function leaderboard(entries, pars) {
  return entries
    .map((e) => {
      const played = e.scores.length;
      const strokes = e.scores.reduce((a, b) => a + b, 0);
      const par = pars.slice(0, played).reduce((a, b) => a + b, 0);
      return { ...e, played, strokes, toPar: strokes - par };
    })
    .sort((a, b) => a.toPar - b.toPar || a.name.localeCompare(b.name));
}

/** Finishing place with ties (e.g. two players tied for 2nd both get 2). */
export function placeOf(board, name) {
  const me = board.find((e) => e.name === name);
  return board.filter((e) => e.toPar < me.toPar).length + 1;
}
