/*
 * Octordle engine: pure game rules, no DOM.
 * Everything here is deterministic and unit tested (test/engine.test.mjs).
 * The UI in app.js only reads and renders what this file returns.
 */

export const WORD_LENGTH = 5;
export const BOARD_COUNT = 8;
export const MAX_GUESSES = 13;

/* ---------- scoring ---------- */

/**
 * Score one guess against one answer.
 * Two passes so repeated letters behave like Wordle: exact hits claim their
 * letter first, then leftover letters can be marked "near" only while the
 * answer still has an unclaimed copy.
 */
export function scoreGuess(guess, answer) {
  const marks = Array(WORD_LENGTH).fill('miss');
  const unclaimed = {};

  for (let i = 0; i < WORD_LENGTH; i++) {
    if (guess[i] === answer[i]) marks[i] = 'hit';
    else unclaimed[answer[i]] = (unclaimed[answer[i]] || 0) + 1;
  }
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (marks[i] === 'hit') continue;
    const letter = guess[i];
    if (unclaimed[letter] > 0) {
      marks[i] = 'near';
      unclaimed[letter]--;
    }
  }
  return marks;
}

/* ---------- game state ---------- */

export function createGame(answers) {
  return { answers: [...answers], guesses: [], solvedAt: Array(BOARD_COUNT).fill(-1) };
}

/** Returns a new game with the guess applied. Never mutates the old one. */
export function applyGuess(game, guess) {
  if (getStatus(game) !== 'playing') throw new Error('The game is already over');
  const guesses = [...game.guesses, guess];
  const solvedAt = game.solvedAt.map((at, board) =>
    at === -1 && game.answers[board] === guess ? guesses.length - 1 : at
  );
  return { answers: game.answers, guesses, solvedAt };
}

export function getStatus(game) {
  if (game.solvedAt.every((at) => at !== -1)) return 'won';
  if (game.guesses.length >= MAX_GUESSES) return 'lost';
  return 'playing';
}

export function solvedCount(game) {
  return game.solvedAt.filter((at) => at !== -1).length;
}

/** Rows a board shows: every guess up to and including the one that solved it. */
export function boardRows(game, board) {
  const solvedAt = game.solvedAt[board];
  const end = solvedAt === -1 ? game.guesses.length : solvedAt + 1;
  return game.guesses.slice(0, end).map((word) => ({
    word,
    marks: scoreGuess(word, game.answers[board]),
  }));
}

/**
 * Eight markers for one keyboard letter, one per board.
 * 'done' = board solved, 'none' = letter not tried there yet,
 * otherwise the best mark the letter has earned on that board.
 */
export function keyPips(game, letter) {
  return game.answers.map((_, board) => {
    if (game.solvedAt[board] !== -1) return 'done';
    let best = 'none';
    for (const row of boardRows(game, board)) {
      for (let i = 0; i < WORD_LENGTH; i++) {
        if (row.word[i] !== letter) continue;
        const mark = row.marks[i];
        if (mark === 'hit') best = 'hit';
        else if (mark === 'near' && best !== 'hit') best = 'near';
        else if (mark === 'miss' && best === 'none') best = 'miss';
      }
    }
    return best;
  });
}

/* ---------- picking the eight answers ---------- */

// Small string hash (xmur3) so a seed string turns into a stable number.
function hashString(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

/**
 * Pick `count` distinct answers for a seed.
 * Each word is ranked by hash(seed + word) and the lowest ranks win. Ranking by
 * word (not by list position) keeps past puzzles mostly stable when the answer
 * pool grows later.
 */
export function pickAnswers(pool, seed, count = BOARD_COUNT) {
  return pool
    .map((word) => ({ word, rank: hashString(`${seed}:${word}`) }))
    .sort((a, b) => a.rank - b.rank || (a.word < b.word ? -1 : 1))
    .slice(0, count)
    .map((entry) => entry.word);
}

/* ---------- dates (all UTC so everyone shares one daily puzzle) ---------- */

export function utcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function dayDiff(fromKey, toKey) {
  return Math.round((Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / 86400000);
}

export function puzzleNumber(dateKey, epochKey) {
  return dayDiff(epochKey, dateKey) + 1;
}

/* ---------- stats ---------- */

export function emptyStats() {
  return { played: 0, won: 0, streak: 0, best: 0, lastWonOn: null, dist: {} };
}

export function recordResult(stats, { won, guessCount, dateKey }) {
  const next = { ...stats, dist: { ...stats.dist } };
  next.played += 1;
  if (won) {
    next.won += 1;
    next.streak = stats.lastWonOn && dayDiff(stats.lastWonOn, dateKey) === 1 ? stats.streak + 1 : 1;
    next.best = Math.max(next.best, next.streak);
    next.lastWonOn = dateKey;
    next.dist[guessCount] = (next.dist[guessCount] || 0) + 1;
  } else {
    next.streak = 0;
  }
  return next;
}

/* ---------- sharing ---------- */

/** Spoiler free: shows how many guesses each board needed, never the letters. */
export function shareText(game, { title, url }) {
  const status = getStatus(game);
  const score = status === 'won'
    ? `${game.guesses.length}/${MAX_GUESSES}`
    : `X/${MAX_GUESSES} (${solvedCount(game)} of ${BOARD_COUNT} solved)`;
  const cells = game.solvedAt.map((at) => (at === -1 ? '🟥' : `🟩${at + 1}`));
  return [`${title} ${score}`, cells.slice(0, 4).join(' '), cells.slice(4).join(' '), url].join('\n');
}
