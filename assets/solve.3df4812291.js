/*
 * Octordle Solver logic: no DOM, so it runs in the browser and in Node tests.
 *
 * A word is still possible on a board only if it would have produced exactly the
 * colors the board showed for every guess. That one rule handles repeated letters
 * correctly: a guess of SPEED with one yellow E and one gray E keeps words with
 * exactly one E, and drops words with zero or two.
 */
import { scoreGuess } from './engine.40f79f7fcf.js';

const CODE = { hit: 'g', near: 'y', miss: 'b' };

/** Colors as a 5-char string: g = green, y = yellow, b = gray. */
export function pattern(guess, answer) {
  return scoreGuess(guess, answer).map((m) => CODE[m]).join('');
}

/** Words from `pool` that fit every [guess, pattern] pair. */
export function candidates(pool, rows) {
  if (rows.length === 0) return pool.slice();
  return pool.filter((word) => rows.every(([guess, pat]) => pattern(guess, word) === pat));
}

/**
 * Rank guesses for the boards still open.
 * Score = sum over open boards of the expected number of candidates left after the guess
 * (sum of squared partition sizes / board size). Lower is better. A guess that could be the
 * answer on some board gets a small bonus, because it might solve that board outright.
 */
export function rankGuesses(guessPool, boards, limit = 10) {
  const open = boards.filter((c) => c.length > 1);
  if (open.length === 0) return [];
  const answerSet = new Set(open.flat());
  const scored = [];
  for (const guess of guessPool) {
    let total = 0;
    for (const cands of open) {
      const buckets = new Map();
      for (const word of cands) {
        const p = pattern(guess, word);
        buckets.set(p, (buckets.get(p) || 0) + 1);
      }
      let sq = 0;
      for (const n of buckets.values()) sq += n * n;
      total += sq / cands.length;
    }
    if (answerSet.has(guess)) total -= 1 / open.length;
    scored.push({ word: guess, score: total });
  }
  scored.sort((a, b) => a.score - b.score || (a.word < b.word ? -1 : 1));
  return scored.slice(0, limit);
}
