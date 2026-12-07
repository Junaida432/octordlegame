/*
 * Octordle engine: pure game rules, no DOM.
 * Everything here is deterministic and unit tested (test/engine.test.mjs).
 * The UI in app.js only reads and renders what this file returns.
 */

export const WORD_LENGTH = 5;
export const BOARD_COUNT = 8;
export const MAX_GUESSES = 13;

/**
 * Ways to play. All of them share the same scoring and the same eight-board state.
 *   classic  : 13 guesses, every board visible.
 *   easy     : practice only, 16 guesses.
 *   sequence : 15 guesses, one board visible at a time, next board opens when the current one is solved.
 *   rescue   : four starter words are played for you, then you have 9 guesses (13 rows in total).
 *   chill    : the classic game with 20 guesses, for a relaxed round.
 *   extreme  : the classic game with only 11 guesses.
 *   six      : the classic game with six-letter words (its own word list).
 *   four     : the classic game with four-letter words (its own word list).
 *   blitz    : the classic game against a 5-minute clock that starts with the first guess.
 *   marathon : three classic puzzles in a row; lose any stage and the marathon ends.
 *   duel     : a classic puzzle shared by link, so two players race on the same eight words.
 *   theme    : the daily classic game with all eight answers taken from one theme (Animals, Food...).
 *   hard     : the daily classic game where every guess must follow the clues of at least one board (see hardModeOk).
 *   seqhard  : Sequence with the hard rule on the board on screen, 15 guesses.
 */
export const VARIANTS = {
  classic: { maxGuesses: 13, sequence: false, starters: 0 },
  easy: { maxGuesses: 16, sequence: false, starters: 0 },
  sequence: { maxGuesses: 15, sequence: true, starters: 0 },
  rescue: { maxGuesses: 13, sequence: false, starters: 4 },
  chill: { maxGuesses: 20, sequence: false, starters: 0 },
  extreme: { maxGuesses: 11, sequence: false, starters: 0 },
  six: { maxGuesses: 13, sequence: false, starters: 0 },
  four: { maxGuesses: 13, sequence: false, starters: 0 },
  blitz: { maxGuesses: 13, sequence: false, starters: 0, timeLimit: 300 },
  marathon: { maxGuesses: 13, sequence: false, starters: 0, stages: 3 },
  duel: { maxGuesses: 13, sequence: false, starters: 0 },
  theme: { maxGuesses: 13, sequence: false, starters: 0 },
  hard: { maxGuesses: 13, sequence: false, starters: 0, hard: true },
  seqhard: { maxGuesses: 15, sequence: true, starters: 0, hard: true },
};
export const variantOf = (game) => VARIANTS[game.variant] || VARIANTS.classic;
export const guessLimit = (game) => variantOf(game).maxGuesses;
/** Guesses the player typed themselves (starter words in Rescue do not count). */
export const playerGuessCount = (game) => game.guesses.length - variantOf(game).starters;

/* ---------- scoring ---------- */

/**
 * Score one guess against one answer.
 * Two passes so repeated letters behave like Wordle: exact hits claim their
 * letter first, then leftover letters can be marked "near" only while the
 * answer still has an unclaimed copy.
 */
export function scoreGuess(guess, answer) {
  const len = guess.length; // 5 for most modes, 6 for 6-letter Octordle
  const marks = Array(len).fill('miss');
  const unclaimed = {};

  for (let i = 0; i < len; i++) {
    if (guess[i] === answer[i]) marks[i] = 'hit';
    else unclaimed[answer[i]] = (unclaimed[answer[i]] || 0) + 1;
  }
  for (let i = 0; i < len; i++) {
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

export function createGame(answers, { variant = 'classic', starters = [] } = {}) {
  if (!VARIANTS[variant]) throw new Error(`Unknown variant ${variant}`);
  let game = { answers: [...answers], guesses: [], solvedAt: Array(BOARD_COUNT).fill(-1), variant };
  for (const word of starters) game = applyGuess(game, word);
  return game;
}

/** Returns a new game with the guess applied. Never mutates the old one. */
export function applyGuess(game, guess) {
  if (getStatus(game) !== 'playing') throw new Error('The game is already over');
  const guesses = [...game.guesses, guess];
  const solvedAt = game.solvedAt.map((at, board) =>
    at === -1 && game.answers[board] === guess ? guesses.length - 1 : at
  );
  return { answers: game.answers, guesses, solvedAt, variant: game.variant };
}

export function getStatus(game) {
  if (game.solvedAt.every((at) => at !== -1)) return 'won';
  if (game.guesses.length >= guessLimit(game)) return 'lost';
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
      for (let i = 0; i < row.word.length; i++) {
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

/**
 * Hard mode check. Wordle's hard mode rule (greens stay in place, yellows must be used) cannot hold on all
 * eight boards at once, so a guess only has to follow every clue of at least one unsolved board.
 * Boards with no green or yellow yet carry no clue and are skipped; with no clues anywhere, any word goes.
 * Sequence Hard passes `only`, the board on screen: then that board's clues are the rule.
 * Returns true when the guess is allowed.
 */
export function hardModeOk(game, guess, only = -1) {
  let anyClue = false;
  for (let board = 0; board < game.answers.length; board++) {
    if (game.solvedAt[board] !== -1 || (only !== -1 && board !== only)) continue;
    const rows = boardRows(game, board);
    if (!rows.some((row) => row.marks.some((m) => m !== 'miss'))) continue;
    anyClue = true;
    if (rows.every((row) => fitsRow(row, guess))) return true;
  }
  return !anyClue;
}

/** One row's clues: each green letter in its spot, and at least as many copies of each green or yellow letter. */
function fitsRow(row, guess) {
  const need = {};
  for (let i = 0; i < row.word.length; i++) {
    if (row.marks[i] === 'hit' && guess[i] !== row.word[i]) return false;
    if (row.marks[i] !== 'miss') need[row.word[i]] = (need[row.word[i]] || 0) + 1;
  }
  for (const [letter, count] of Object.entries(need)) {
    if (Array.from(guess).filter((ch) => ch === letter).length < count) return false;
  }
  return true;
}

/** The board the player is working on in Sequence mode: the first one still unsolved (-1 when finished). */
export function activeBoard(game) {
  return game.solvedAt.findIndex((at) => at === -1);
}

/**
 * Points for a finished or running game.
 *   classic, easy, sequence: every board scores the guess that solved it, unsolved boards cost limit + 1. Lower is better.
 *   rescue: one point per solved board, plus one for a win with a spare guess. Higher is better.
 */
export function gameScore(game) {
  const limit = guessLimit(game);
  if (game.variant === 'rescue') {
    const bonus = getStatus(game) === 'won' && game.guesses.length < limit ? 1 : 0;
    return { points: solvedCount(game) + bonus, better: 'higher' };
  }
  const points = game.solvedAt.reduce((sum, at) => sum + (at === -1 ? limit + 1 : at + 1), 0);
  return { points, better: 'lower' };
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

/** Rescue mode: four starter words for a seed, never equal to any of the eight answers. */
export function pickStarters(pool, answers, seed, count = VARIANTS.rescue.starters) {
  const taken = new Set(answers);
  return pool
    .filter((word) => !taken.has(word))
    .map((word) => ({ word, rank: hashString(`${seed}:starter:${word}`) }))
    .sort((a, b) => a.rank - b.rank || (a.word < b.word ? -1 : 1))
    .slice(0, count)
    .map((entry) => entry.word);
}

/** Theme of the Day: the themes take turns, one per puzzle number, so everyone gets the same theme. */
export function pickTheme(themes, dateKey, epochKey) {
  const n = puzzleNumber(dateKey, epochKey);
  return themes[(((n - 1) % themes.length) + themes.length) % themes.length];
}

/* ---------- duels ---------- */

/**
 * A duel result as a short token for the link: the guess count for a win ("11"), or "x" and the
 * number of boards solved for a loss ("x6").
 */
export function duelToken(game) {
  return getStatus(game) === 'won' ? String(playerGuessCount(game)) : `x${solvedCount(game)}`;
}

/** Compare two duel tokens. 1 when `mine` is better, -1 when worse, 0 for a tie, null when `theirs` is not a valid token. */
export function compareDuel(mine, theirs) {
  const parse = (tok) => {
    const m = /^(x?)(\d{1,2})$/.exec(String(tok || ''));
    if (!m) return null;
    const n = Number(m[2]);
    return m[1] ? (n <= BOARD_COUNT ? { won: false, n } : null) : (n >= BOARD_COUNT && n <= 20 ? { won: true, n } : null);
  };
  const a = parse(mine);
  const b = parse(theirs);
  if (!a || !b) return null;
  if (a.won !== b.won) return a.won ? 1 : -1;
  if (a.won) return Math.sign(b.n - a.n); // fewer guesses wins
  return Math.sign(a.n - b.n); // more boards solved wins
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

const NUMBER_EMOJI = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
// No emoji exist for 11 and up, so the clock faces stand in: 11 o'clock for 11 guesses, 12 for 12, 1 o'clock for 13 and so on.
const CLOCK_EMOJI = { 11: '🕚', 12: '🕛', 13: '🕐', 14: '🕑', 15: '🕒', 16: '🕓', 17: '🕔', 18: '🕕', 19: '🕖', 20: '🕗' };

function boardEmoji(count) {
  if (count === null) return '🟥';
  return count <= 10 ? NUMBER_EMOJI[count - 1] : CLOCK_EMOJI[count];
}

const EN_SCORE = {
  lower: (points) => `Score ${points} (lower is better)`,
  higher: (points) => `Score ${points} of ${BOARD_COUNT + 1} (higher is better)`,
  unsolved: (solved) => `${solved} of ${BOARD_COUNT} solved`,
};

/** Spoiler free: shows how many guesses each board needed, never the letters. `labels` lets other languages word the score lines. */
export function shareText(game, { title, url, labels = EN_SCORE }) {
  const rules = variantOf(game);
  const status = getStatus(game);
  const played = playerGuessCount(game);
  const allowed = rules.maxGuesses - rules.starters;
  const headline = status === 'won' ? `${played}/${allowed}` : `X/${allowed} (${labels.unsolved(solvedCount(game))})`;
  const { points, better } = gameScore(game);
  const scoreLine = better === 'lower' ? labels.lower(points) : labels.higher(points);
  const cells = game.solvedAt.map((at) => boardEmoji(at === -1 ? null : at + 1 - rules.starters));
  return [`${title} ${headline}`, scoreLine, cells.slice(0, 4).join(' '), cells.slice(4).join(' '), url].join('\n');
}

/* ---------- other languages: folding accents so players can type without them ---------- */

const MARKS = /\p{M}/gu;
// Letters that do not split into a base letter plus an accent, but that everyone types as the plain letter.
const TABLES = {
  none: {},
  latin: { đ: 'd', ł: 'l', ø: 'o', ð: 'd', ħ: 'h', ŧ: 't', ß: 's' },
  greek: { ς: 'σ' },
  hebrew: { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' },
  arabic: { ى: 'ي', ی: 'ي', ک: 'ك' },
  persian: { ي: 'ی', ك: 'ک', ى: 'ی', ة: 'ه' },
};
const STRIPS = new Set(['latin', 'greek', 'hebrew', 'arabic', 'persian']);

/**
 * Returns a function that folds lowercase text: accents are removed, look-alike letters are merged.
 * `mode` picks the alphabet family, `pairs` adds language specific merges such as "ё:е".
 * The build and the browser both call this one function, so a typed key and a stored word always agree.
 */
export function makeFolder(mode = 'none', pairs = '') {
  if (!(mode in TABLES)) throw new Error(`Unknown fold mode ${mode}`);
  const table = { ...TABLES[mode] };
  for (const pair of String(pairs).split(',').filter(Boolean)) {
    const [from, to] = pair.split(':');
    table[from] = to;
  }
  const strip = STRIPS.has(mode);
  return (text) => {
    let out = strip ? text.normalize('NFD').replace(MARKS, '') : text;
    if (Object.keys(table).length) out = Array.from(out, (ch) => table[ch] ?? ch).join('');
    return out.normalize('NFC');
  };
}
