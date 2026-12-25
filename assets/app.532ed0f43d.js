/*
 * Octordle browser code: preferences on every page, the game UI on game pages.
 * All rules live in engine.js. This file only draws state and handles input.
 * One page = one way to play (classic, sequence or rescue) in one mode (daily, unlimited or archive).
 */
import {
  WORD_LENGTH, BOARD_COUNT, VARIANTS,
  createGame, applyGuess, getStatus, boardRows, keyPips, solvedCount, variantOf, guessLimit, playerGuessCount,
  activeBoard, gameScore, pickAnswers, pickStarters, pickTheme, duelToken, compareDuel, hardModeOk, utcDateKey, puzzleNumber, emptyStats, shareText, makeFolder, dayDiff,
} from './engine.ca60b7d351.js';

/* ---------- storage (every call is guarded: private mode can throw) ---------- */
const store = {
  get(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  },
};
const PREFS_KEY = 'octordle:v1:prefs';

/* ---------- preferences: runs on every page ---------- */
const prefs = { theme: 'auto', cb: false, easy: false, ...store.get(PREFS_KEY, {}) };
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyPrefs() {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  if (prefs.cb) document.documentElement.dataset.cb = 'on';
  else delete document.documentElement.dataset.cb;
}
darkQuery.addEventListener('change', applyPrefs);
applyPrefs();

/* ---------- small DOM helpers ---------- */
const $ = (sel, scope = document) => scope.querySelector(sel);
const make = (tag, className) => { const el = document.createElement(tag); if (className) el.className = className; return el; };
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/* ---------- stats backup code: move streak/stats between devices, no account ---------- */
// Format: OCT1.<base64url JSON of every octordle:v1:* value>.<fnv1a checksum>
const BACKUP_PREFIX = 'OCT1.';
function backupChecksum(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}
function encodeBackup(data) {
  const payload = JSON.stringify({ v: 1, created: new Date().toISOString(), data });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  const b64 = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${BACKUP_PREFIX}${b64}.${backupChecksum(payload)}`;
}
function decodeBackup(code) {
  const clean = String(code || '').trim().replace(/\s+/g, '');
  if (!clean.startsWith(BACKUP_PREFIX)) throw new Error('That code does not start with OCT1. — paste the whole backup code.');
  const rest = clean.slice(BACKUP_PREFIX.length);
  const dot = rest.lastIndexOf('.');
  if (dot < 1) throw new Error('That backup code looks incomplete.');
  const b64 = rest.slice(0, dot).replace(/-/g, '+').replace(/_/g, '/');
  const checksum = rest.slice(dot + 1).toLowerCase();
  let payload;
  try {
    const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    payload = new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
  } catch { throw new Error('That backup code could not be read. Check you copied all of it.'); }
  if (backupChecksum(payload) !== checksum) throw new Error('That backup code is damaged (checksum mismatch). Nothing was changed.');
  let parsed;
  try { parsed = JSON.parse(payload); } catch { throw new Error('That backup code is damaged. Nothing was changed.'); }
  if (!parsed || parsed.v !== 1 || !parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    throw new Error('That is not a valid Octordle backup code. Nothing was changed.');
  }
  const entries = Object.entries(parsed.data);
  if (!entries.length) throw new Error('That backup code is empty. Nothing was changed.');
  for (const [key, value] of entries) {
    if (!key.startsWith('octordle:v1:') || typeof value !== 'string') throw new Error('That backup code contains unexpected data. Nothing was changed.');
    try { JSON.parse(value); } catch { throw new Error('That backup code is damaged. Nothing was changed.'); }
  }
  return entries;
}


async function startGame(root) {
  // Every visible string, the alphabet and the keyboard come from one JSON block that build.mjs writes into the page.
  const cfg = JSON.parse(document.getElementById('i18n').textContent);
  const S = { ...cfg.strings, ...(cfg.englishOnly || {}) };
  const t = (key, vars = {}) => {
    if (typeof S[key] !== 'string') throw new Error(`Missing string "${key}"`);
    return S[key].replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? `{${name}}`));
  };
  const fold = makeFolder(cfg.fold, cfg.foldMap);
  const alphabet = new Set(cfg.alphabet);
  const VARIANT_NAMES = { classic: 'Octordle', sequence: S.nameSequence, rescue: S.nameRescue, chill: S.nameChill || 'Octordle Chill', extreme: S.nameExtreme || 'Octordle Extreme', six: S.nameSix || '6-Letter Octordle', four: S.nameFour || '4-Letter Octordle', blitz: S.nameBlitz || 'Octordle Blitz', marathon: S.nameMarathon || 'Octordle Marathon', duel: S.nameDuel || 'Octordle Duel', theme: S.nameTheme || 'Octordle Theme', hard: S.nameHard || 'Octordle Hard', seqhard: S.nameSeqHard || 'Octordle Sequence Hard' };
  const LEN = Number(root.dataset.length) || WORD_LENGTH; // letters per word on this page
  // Language pages are one URL: the daily puzzle by default, practice mode with ?unlimited.
  const switchable = root.dataset.switch === '1';
  const mode = switchable && new URLSearchParams(location.search).has('unlimited') ? 'unlimited' : root.dataset.mode; // daily | unlimited | archive
  const PAGE_VARIANT = VARIANTS[root.dataset.variant] ? root.dataset.variant : 'classic';
  const epoch = root.dataset.epoch;
  const today = utcDateKey();
  const isDaily = mode === 'daily';
  const isArchive = mode === 'archive';
  const isUnlimited = mode === 'unlimited';
  const SEQ = VARIANTS[PAGE_VARIANT].sequence;
  const BLITZ_MS = (VARIANTS[PAGE_VARIANT].timeLimit || 0) * 1000; // Blitz: one clock for the whole game
  const STAGES = VARIANTS[PAGE_VARIANT].stages || 1; // Marathon: puzzles played in a row
  let stage = 0; // Marathon: the puzzle being played, from 0
  let stageResults = []; // Marathon: guesses used on each cleared stage
  const DUEL = PAGE_VARIANT === 'duel'; // Duel: the puzzle comes from the link, #seed or #seed-score
  const THEME = PAGE_VARIANT === 'theme'; // Theme of the Day: answers come from one theme
  let duelSeed = null;
  let challenge = null; // Duel: the friend's result from the link, such as "11" or "x6"
  let theme = null;
  let startedAt = null; // when the first guess went in (0 = game restored from before timers existed)
  let endedAt = null; // when the game ended
  let gaveUp = false;
  let timedOut = false;
  let clockTimer;
  let dateKey = isDaily ? today : null;
  let toastTimer; // declared before the word list loads, because toast() reports a failed load

  const suffix = (PAGE_VARIANT === 'classic' ? '' : `:${PAGE_VARIANT}`) + (cfg.lang === 'en' ? '' : `:${cfg.lang}`);
  const KEYS = {
    stats: `octordle:v1:stats${suffix}`,
    daily: `octordle:v1:daily${suffix}`,
    unlimited: `octordle:v1:unlimited${suffix}`,
    archive: (d) => `octordle:v1:archive${suffix}:${d}`,
    history: `octordle:v1:history${suffix}`,
  };
  const COMPLETIONS_KEY = 'octordle:v1:completions'; // English daily modes finished per date, for "Today's 3"
  // Analytics: gtag is loaded in the page head; events are no-ops if it is blocked or absent.
  const track = (name, params = {}) => {
    try { if (typeof window.gtag === 'function') window.gtag('event', name, { variant: PAGE_VARIANT, mode, ...params }); } catch { /* never break the game for analytics */ }
  };
  const datePlus = (key, days) => new Date(Date.parse(`${key}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  const seedFor = (d) => (PAGE_VARIANT === 'classic' ? d : `${d}:${PAGE_VARIANT}`) + (STAGES > 1 ? `:${stage}` : '');
  const show = (word) => display[word] || word; // the accented spelling of a folded word, for the reveal and the meanings

  /* ----- daily history, streak freezes (kept beside stats; stats shape is unchanged) ----- */
  function loadHistory() {
    const raw = store.get(KEYS.history, null);
    const history = raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object'
      ? { days: raw.days, freezes: Math.min(2, Math.max(0, Number(raw.freezes) || 0)), freezeAwardedFor: raw.freezeAwardedFor || null }
      : { days: {}, freezes: 0, freezeAwardedFor: null };
    if (!raw) { // migrate: seed the calendar from the last win the old stats remember
      const stats = store.get(KEYS.stats, null);
      if (stats && stats.lastWonOn) history.days[stats.lastWonOn] = { won: true, migrated: true };
    }
    return history;
  }
  const saveHistory = (history) => store.set(KEYS.history, history);
  // Exactly one missed day (yesterday) with a freeze in hand: spend it so the streak survives.
  function applyFreezeIfNeeded() {
    if (!isDaily) return false;
    const stats = store.get(KEYS.stats, emptyStats());
    const history = loadHistory();
    const yesterday = datePlus(today, -1);
    if (stats.streak > 0 && stats.lastWonOn === datePlus(today, -2) && !history.days[yesterday] && history.freezes > 0) {
      history.freezes -= 1;
      history.days[yesterday] = { freeze: true };
      saveHistory(history);
      return true;
    }
    return false;
  }
  let freezeAppliedToday = false;
  // Like engine recordResult, plus history entries and a freeze every 7-day streak milestone (max 2 stored).
  function recordDailyResult({ won, guessCount, score, timeSec }) {
    const stats = { ...emptyStats(), ...store.get(KEYS.stats, emptyStats()) };
    const history = loadHistory();
    const yesterday = datePlus(dateKey, -1);
    stats.played += 1;
    if (won) {
      stats.won += 1;
      const bridged = stats.lastWonOn && dayDiff(stats.lastWonOn, dateKey) === 2 && history.days[yesterday] && history.days[yesterday].freeze;
      stats.streak = stats.lastWonOn && (dayDiff(stats.lastWonOn, dateKey) === 1 || bridged) ? stats.streak + 1 : 1;
      stats.best = Math.max(stats.best, stats.streak);
      stats.lastWonOn = dateKey;
      stats.dist = { ...stats.dist, [guessCount]: (stats.dist[guessCount] || 0) + 1 };
      if (stats.streak % 7 === 0 && history.freezeAwardedFor !== `${dateKey}:${stats.streak}`) {
        history.freezes = Math.min(2, history.freezes + 1);
        history.freezeAwardedFor = `${dateKey}:${stats.streak}`;
      }
    } else {
      stats.streak = 0;
    }
    history.days[dateKey] = { won, guesses: guessCount, score, timeSec: timeSec || null, gaveUp };
    store.set(KEYS.stats, stats);
    saveHistory(history);
    return stats;
  }
  function markCompletion() {
    if (!isDaily || cfg.lang !== 'en' || !['classic', 'sequence', 'theme'].includes(PAGE_VARIANT)) return;
    const all = store.get(COMPLETIONS_KEY, {});
    all[dateKey] = { ...(all[dateKey] || {}), [PAGE_VARIANT]: true };
    // keep only the last 60 days so storage never grows without bound
    for (const key of Object.keys(all)) if (dayDiff(key, today) > 60) delete all[key];
    store.set(COMPLETIONS_KEY, all);
  }
  let display = {};

  if (switchable) {
    const link = $('#mode-switch', root);
    link.hidden = false;
    link.textContent = t(mode === 'unlimited' ? 'navDaily' : 'navUnlimited');
    link.href = mode === 'unlimited' ? location.pathname : '?unlimited';
    if (mode === 'unlimited') $('#puzzle-label', root).textContent = t('unlimitedSub');
  }

  // Hide controls that belong to another mode or another way to play.
  root.querySelectorAll('[data-only]').forEach((el) => {
    const modes = el.dataset.only.split(' ');
    const variants = (el.dataset.variants || '').split(' ').filter(Boolean);
    el.hidden = !modes.includes(mode) || (variants.length > 0 && !variants.includes(PAGE_VARIANT));
  });

  /* ----- build the empty boards first so the layout never jumps ----- */
  const boardsEl = $('#boards', root);
  boardsEl.replaceChildren(); // drop the static placeholder boards from the HTML
  boardsEl.removeAttribute('aria-hidden');
  if (SEQ) boardsEl.dataset.seq = '';
  boardsEl.dataset.len = String(LEN);
  const tiles = []; // tiles[board][row][col]
  const rowEls = [];
  const boardEls = [];
  const answerEls = [];

  for (let b = 0; b < BOARD_COUNT; b++) {
    const board = make('div', 'board');
    board.setAttribute('role', 'group');
    board.setAttribute('aria-label', t('boardLabel', { n: b + 1, total: BOARD_COUNT }));
    tiles.push([]);
    rowEls.push([]);
    const answer = make('div', 'answer');
    answer.hidden = true;
    board.append(answer);
    answerEls.push(answer);
    boardEls.push(board);
    boardsEl.append(board);
  }

  // Rows are added on demand, so Easy mode (16 guesses) and Sequence (15) fit without a rebuild.
  function ensureRows(count) {
    for (let b = 0; b < BOARD_COUNT; b++) {
      while (rowEls[b].length < count) {
        const r = rowEls[b].length;
        const row = make('div', 'row');
        tiles[b].push([]);
        for (let c = 0; c < LEN; c++) {
          const tile = make('div', 'tile');
          tile.style.setProperty('--i', c);
          tile.addEventListener('animationend', () => tile.removeAttribute('data-flip'));
          row.append(tile);
          tiles[b][r].push(tile);
        }
        rowEls[b].push(row);
        boardEls[b].insertBefore(row, answerEls[b]);
      }
    }
  }
  ensureRows(VARIANTS[PAGE_VARIANT].maxGuesses);

  /* ----- keyboard ----- */
  const keyboardEl = $('#keyboard', root);
  const keyEls = {};
  const layout = cfg.keyboard.map((keys, i) => (i === cfg.keyboard.length - 1 ? ['enter', ...keys, 'back'] : keys));
  for (const keys of layout) {
    const row = make('div', 'kb-row');
    for (const k of keys) {
      const btn = make('button', k.length > 1 ? 'key wide' : 'key');
      btn.type = 'button';
      btn.dataset.key = k;
      if (k === 'enter') { btn.textContent = t('enter'); btn.setAttribute('aria-label', t('enter')); }
      else if (k === 'back') { btn.textContent = t('delete'); btn.setAttribute('aria-label', t('delete')); }
      else {
        btn.append(document.createTextNode(k));
        const pips = make('span', 'pips');
        pips.setAttribute('aria-hidden', 'true');
        for (let i = 0; i < BOARD_COUNT; i++) pips.append(document.createElement('i'));
        btn.append(pips);
        keyEls[k] = btn;
      }
      row.append(btn);
    }
    keyboardEl.append(row);
  }
  // Stop keys from keeping focus, otherwise a later Enter would "click" the last key again.
  keyboardEl.addEventListener('pointerdown', (e) => e.preventDefault());
  keyboardEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-key]');
    if (btn) press(btn.dataset.key);
  });

  /* ----- word list ----- */
  let answers = [];
  let valid = new Set();
  try {
    const res = await fetch(root.dataset.words);
    if (!res.ok) throw new Error(String(res.status));
    const data = await res.json();
    answers = data.a;
    display = data.d || {};
    valid = new Set([...data.a, ...data.e]);
    if (THEME) {
      const res2 = await fetch(root.dataset.themes);
      if (!res2.ok) throw new Error(String(res2.status));
      theme = pickTheme(await res2.json(), today, epoch);
      theme.words.forEach((word) => valid.add(word));
    }
  } catch {
    toast(t('wordListFailed'), 6000);
    return;
  }

  /* ----- game state ----- */
  let game;
  let typed = '';
  let busy = false;
  let dailyCounted = false;
  let seqShow = 0; // Sequence: the board on screen

  function buildGame(seed, variant = PAGE_VARIANT) {
    const picked = pickAnswers(THEME ? theme.words : answers, seed);
    const starters = variant === 'rescue' ? pickStarters(answers, picked, seed) : [];
    return createGame(picked, { variant, starters });
  }
  const starterCount = () => variantOf(game).starters;
  // Blitz can end a game on time, which the engine does not know about.
  const statusOf = () => ((timedOut || gaveUp) && getStatus(game) === 'playing' ? 'lost' : getStatus(game));
  const fmtClock = (ms) => { const sec = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  const fmtElapsed = (ms) => {
    const sec = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = String(sec % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  };
  const elapsedMs = () => (startedAt > 0 && endedAt ? Math.max(0, endedAt - startedAt) : null);
  const clockLeft = () => (startedAt ? BLITZ_MS - (Date.now() - startedAt) : BLITZ_MS);
  const playerGuesses = () => game.guesses.slice(starterCount());

  function replay(base, guesses) {
    let next = base;
    for (const guess of guesses || []) {
      if (getStatus(next) !== 'playing' || !valid.has(guess)) break;
      next = applyGuess(next, guess);
    }
    return next;
  }

  const readHash = () => {
    const m = /^#([a-z0-9]{6,16})(?:-(x?\d{1,2}))?$/.exec(location.hash);
    return m ? { seed: m[1], token: m[2] || null } : null;
  };
  const duelLink = (token) => `${location.origin}${location.pathname}#${duelSeed}${token ? `-${token}` : ''}`;
  const tokenText = (tok) => (tok[0] === 'x' ? `${tok.slice(1)} of ${BOARD_COUNT} boards` : `${tok} guesses`);

  function newUnlimitedGame() {
    startedAt = null;
    endedAt = null;
    gaveUp = false;
    timedOut = false;
    if (DUEL) {
      duelSeed = Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => (n % 36).toString(36)).join('');
      challenge = null;
      history.replaceState(null, '', `#${duelSeed}`);
      game = buildGame(duelSeed);
      typed = '';
      persist();
      return;
    }
    const seed = crypto.getRandomValues(new Uint32Array(2)).join('-');
    game = buildGame(seed, PAGE_VARIANT === 'classic' && prefs.easy ? 'easy' : PAGE_VARIANT);
    typed = '';
    persist();
  }

  const stateKey = () => (isDaily ? KEYS.daily : KEYS.archive(dateKey));

  function restore() {
    typed = '';
    if (DUEL) {
      const saved = store.get(KEYS.unlimited, null);
      const link = readHash();
      const seed = link ? link.seed : saved && saved.seed;
      if (!seed) { newUnlimitedGame(); }
      else {
        duelSeed = seed;
        game = buildGame(seed);
        const same = saved && saved.seed === seed;
        startedAt = same ? saved.startedAt ?? (saved.guesses && saved.guesses.length ? 0 : null) : null;
        endedAt = same ? saved.endedAt || null : null;
        gaveUp = Boolean(same && saved.gaveUp);
        if (same) game = replay(game, saved.guesses);
        // Opening your own finished duel again keeps the result you were challenged with, not your own score.
        challenge = same && (getStatus(game) !== 'playing' || !link) ? saved.challenge || null : link && link.token;
        if (!link) history.replaceState(null, '', `#${seed}${challenge ? `-${challenge}` : ''}`);
        persist();
      }
    } else if (isUnlimited) {
      const saved = store.get(KEYS.unlimited, null);
      const family = PAGE_VARIANT === 'classic' ? ['classic', 'easy'] : [PAGE_VARIANT];
      const usable = saved && Array.isArray(saved.answers) && saved.answers.length === BOARD_COUNT;
      if (usable) {
        const variant = family.includes(saved.variant) ? saved.variant : PAGE_VARIANT;
        startedAt = saved.startedAt ?? (saved.guesses && saved.guesses.length ? 0 : null);
        endedAt = saved.endedAt || null;
        gaveUp = Boolean(saved.gaveUp);
        game = replay(createGame(saved.answers, { variant, starters: saved.starters || [] }), saved.guesses);
      } else {
        newUnlimitedGame();
      }
    } else {
      const saved = store.get(stateKey(), null);
      const mine = saved && saved.date === dateKey;
      dailyCounted = false;
      stage = mine && STAGES > 1 ? Math.min(Number(saved.stage) || 0, STAGES - 1) : 0;
      stageResults = mine && STAGES > 1 && Array.isArray(saved.results) ? saved.results.slice(0, stage) : [];
      startedAt = mine ? saved.startedAt ?? (saved.guesses && saved.guesses.length ? 0 : null) : null;
      endedAt = mine ? saved.endedAt || null : null;
      gaveUp = Boolean(mine && saved.gaveUp);
      game = buildGame(seedFor(dateKey));
      if (mine) {
        game = replay(game, saved.guesses);
        dailyCounted = Boolean(saved.counted);
      }
      timedOut = Boolean(BLITZ_MS && startedAt && getStatus(game) === 'playing' && Date.now() - startedAt >= BLITZ_MS);
    }
    ensureRows(guessLimit(game));
    syncSequence();
  }

  function persist() {
    if (DUEL) {
      store.set(KEYS.unlimited, { seed: duelSeed, challenge, guesses: playerGuesses(), startedAt, endedAt, gaveUp });
    } else if (isUnlimited) {
      store.set(KEYS.unlimited, { variant: game.variant, answers: game.answers, starters: game.guesses.slice(0, starterCount()), guesses: playerGuesses(), startedAt, endedAt, gaveUp });
    } else {
      store.set(stateKey(), { date: dateKey, guesses: playerGuesses(), counted: dailyCounted, stage, results: stageResults, startedAt, endedAt, gaveUp });
    }
  }

  function syncSequence() {
    if (!SEQ) return;
    const active = activeBoard(game);
    seqShow = active === -1 ? BOARD_COUNT - 1 : active;
  }

  /* ----- drawing ----- */
  const progressCells = document.querySelectorAll('[data-progress] i');

  function paint(flipRow = -1) {
    const playing = statusOf() === 'playing';
    const limit = guessLimit(game);
    const starters = starterCount();
    for (let b = 0; b < BOARD_COUNT; b++) {
      boardEls[b].hidden = SEQ && b !== seqShow;
      const rows = boardRows(game, b);
      const solved = game.solvedAt[b] !== -1;
      boardEls[b].classList.toggle('solved', solved);
      for (let r = 0; r < rowEls[b].length; r++) {
        rowEls[b][r].hidden = r >= limit;
        rowEls[b][r].classList.toggle('starter', r < starters);
        const data = rows[r];
        const typing = !data && !solved && playing && r === rows.length;
        rowEls[b][r].classList.toggle('blank', !data && !typing);
        for (let c = 0; c < LEN; c++) {
          const tile = tiles[b][r][c];
          const letter = data ? data.word[c] : typing ? typed[c] || '' : '';
          const state = data ? data.marks[c] : '';
          tile.textContent = letter;
          if (state) tile.dataset.state = state; else delete tile.dataset.state;
          if (data) tile.setAttribute('aria-label', t(state === 'hit' ? 'tileHit' : state === 'near' ? 'tileNear' : 'tileMiss', { letter }));
          else tile.removeAttribute('aria-label');
          if (data && r === flipRow && !reducedMotion) tile.dataset.flip = '';
        }
      }
      if (progressCells[b]) progressCells[b].classList.toggle('on', solved);
    }
    for (const [letter, el] of Object.entries(keyEls)) {
      let pips = keyPips(game, letter);
      if (SEQ) pips = pips.map(() => pips[seqShow]); // one board on screen, so one colour per key
      el.querySelectorAll('.pips i').forEach((pip, i) => { pip.dataset.s = pips[i]; });
      const live = pips.filter((p) => p !== 'done');
      if (live.length && live.every((p) => p === 'miss')) el.dataset.dead = ''; else delete el.dataset.dead;
    }
    drawStatus();
    updateGiveUp();
  }

  function drawStatus() {
    const left = guessLimit(game) - game.guesses.length;
    const parts = [];
    if (SEQ) parts.push(t('wordOf', { n: seqShow + 1, total: BOARD_COUNT }));
    if (PAGE_VARIANT === 'rescue') parts.push(t('rescueStarters'));
    if (STAGES > 1) parts.push(`Stage ${stage + 1} of ${STAGES}.`);
    if (BLITZ_MS) {
      if (timedOut) parts.push("Time's up.");
      else if (!startedAt) parts.push(`${fmtClock(BLITZ_MS)} on the clock. It starts with your first guess.`);
      else if (statusOf() === 'playing') parts.push(`${fmtClock(clockLeft())} left.`);
    }
    if (!timedOut) parts.push(t(left === 1 ? 'guessesLeftOne' : 'guessesLeftMany', { n: left }));
    $('#guess-status', root).textContent = parts.join(' ');
  }

  function setLabel() {
    const label = $('#puzzle-label', root);
    const allowed = VARIANTS[PAGE_VARIANT].maxGuesses - VARIANTS[PAGE_VARIANT].starters;
    if (DUEL) label.textContent = challenge
      ? `Duel challenge: your friend finished with ${tokenText(challenge)}. Same 8 words, can you beat it?`
      : 'Duel: solve these 8 words, then send the link to a friend to play the same puzzle.';
    else if (isDaily) label.textContent = t('puzzleLabel', { n: puzzleNumber(dateKey, epoch), total: BOARD_COUNT, guesses: allowed })
      + (THEME ? ` Today's theme: ${theme.name}.` : '')
      + (STAGES > 1 ? ` Stage ${stage + 1} of ${STAGES}.` : '') + (BLITZ_MS ? ` ${fmtClock(BLITZ_MS)} on the clock.` : '');
    else if (isArchive) label.textContent = t('puzzleLabelArchive', { n: puzzleNumber(dateKey, epoch), date: niceDate(dateKey) });
  }
  const niceDate = (key) => new Date(`${key}T00:00:00Z`).toLocaleDateString(cfg.lang === 'en' ? 'en-US' : cfg.lang, { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' });

  /* ----- feedback ----- */
  function toast(message, ms = 1800) {
    const el = $('#toast', root);
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }
  function announce(message) { $('#sr-status', root).textContent = message; }

  function shake(message) {
    toast(message);
    announce(message);
    if (reducedMotion) return;
    boardEls.forEach((_, b) => {
      if (game.solvedAt[b] !== -1 || (SEQ && b !== seqShow)) return;
      const row = rowEls[b][boardRows(game, b).length];
      if (!row) return;
      row.dataset.shake = '';
      setTimeout(() => row.removeAttribute('data-shake'), 320);
    });
  }

  /* ----- input ----- */
  function press(key) {
    if (busy || statusOf() !== 'playing') return;
    if (key === 'enter') return submit();
    if (key === 'back') { typed = typed.slice(0, -1); return paint(); }
    if (alphabet.has(key) && typed.length < LEN) { typed += key; paint(); }
  }

  function submit() {
    if (typed.length < LEN) return shake(t('notEnough'));
    if (!valid.has(typed)) return shake(t('notInList'));
    if (VARIANTS[PAGE_VARIANT].hard && !hardModeOk(game, typed, SEQ ? seqShow : -1)) {
      return shake(SEQ ? 'Hard mode: use every green and yellow clue on this board' : 'Hard mode: use every green and yellow clue of at least one board');
    }
    const before = solvedCount(game);
    const word = typed;
    typed = '';
    if (startedAt === null) { // first guess starts the timer in every mode (Blitz clock included)
      startedAt = Date.now();
      track('game_start');
      if (BLITZ_MS) startClock();
    }
    game = applyGuess(game, word);
    persist();
    busy = true;
    paint(game.guesses.length - 1);
    const gained = solvedCount(game) - before;
    announce(t('announceGuess', { n: game.guesses.length, limit: guessLimit(game), solved: solvedCount(game), total: BOARD_COUNT }));
    if (SEQ && gained > 0 && game.solvedAt[seqShow] === -1) toast(gained === 1 ? t('seqAlso') : t('seqAlsoMany', { n: gained }), 2400);
    setTimeout(() => {
      busy = false;
      if (SEQ) { syncSequence(); paint(); }
      const status = statusOf();
      if (status === 'won' && STAGES > 1 && stage < STAGES - 1) return nextStage();
      if (status !== 'playing') finish(status);
    }, reducedMotion ? 0 : LEN * 70 + 450);
  }

  // Marathon: a cleared stage deals the next puzzle on the same boards.
  function nextStage() {
    stageResults.push(playerGuessCount(game));
    stage += 1;
    game = buildGame(seedFor(dateKey));
    persist();
    setLabel();
    paint();
    const msg = `Stage ${stage} cleared in ${stageResults[stage - 1]} guesses. Stage ${stage + 1} of ${STAGES} starts now.`;
    toast(msg, 3200);
    announce(msg);
  }

  // Blitz: the clock ticks only while a started game is still open.
  function startClock() {
    clearInterval(clockTimer);
    clockTimer = setInterval(() => {
      if (getStatus(game) !== 'playing') { clearInterval(clockTimer); return; }
      if (clockLeft() <= 0) {
        clearInterval(clockTimer);
        timedOut = true;
        typed = '';
        paint();
        if (!busy) finish('lost');
        return;
      }
      drawStatus();
    }, 250);
  }

  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (document.querySelector('dialog[open]')) return;
    const inKeyboard = e.target.closest && e.target.closest('.kb');
    const onControl = e.target.closest && e.target.closest('button, a, input, select, textarea, summary');
    if (onControl && !inKeyboard) return;
    let key = e.key.toLowerCase();
    if (key === 'enter') key = 'enter';
    else if (key === 'backspace') key = 'back';
    else {
      // Accented and look-alike letters are folded first, so "é" on a physical keyboard types "e".
      key = e.key.length === 1 ? fold(e.key.toLocaleLowerCase(cfg.lang)) : '';
      if (!alphabet.has(key)) return;
    }
    e.preventDefault();
    press(key);
  });


  /* ----- retention UI injected from JS (no need to edit every generated page) ----- */
  const isHome = ['/', '/index.html'].includes(location.pathname);
  // Give-up: daily + unlimited (incl. Duel), after the first guess, with a confirm step.
  const giveUpWrap = make('div', 'give-up-wrap wrap');
  const giveUpBtn = make('button', 'btn alt give-up');
  giveUpBtn.type = 'button';
  giveUpBtn.textContent = 'Give up';
  giveUpBtn.hidden = true;
  giveUpWrap.append(giveUpBtn);
  $('.kb-wrap', root).before(giveUpWrap);
  let giveUpTimer;
  function updateGiveUp() {
    const showIt = !isArchive && statusOf() === 'playing' && playerGuessCount(game) > 0;
    giveUpBtn.hidden = !showIt;
    if (!showIt) { delete giveUpBtn.dataset.confirm; giveUpBtn.textContent = 'Give up'; }
  }
  giveUpBtn.addEventListener('click', () => {
    if (statusOf() !== 'playing') return;
    if (!giveUpBtn.dataset.confirm) {
      giveUpBtn.dataset.confirm = '1';
      giveUpBtn.textContent = isDaily ? 'Give up? This counts as a loss and resets your streak — tap again' : 'Give up and reveal the answers? Tap again';
      clearTimeout(giveUpTimer);
      giveUpTimer = setTimeout(() => { delete giveUpBtn.dataset.confirm; giveUpBtn.textContent = 'Give up'; }, 4000);
      return;
    }
    clearTimeout(giveUpTimer);
    delete giveUpBtn.dataset.confirm;
    gaveUp = true;
    typed = '';
    track('give_up', { guesses: playerGuessCount(game) });
    paint();
    finish('lost');
  });

  // "Today's 3" checklist + missed-yesterday banner: English classic daily homepage only.
  let today3El = null;
  function renderToday3() {
    if (!today3El) return;
    const done = store.get(COMPLETIONS_KEY, {})[today] || {};
    const items = [['classic', 'Daily', '/'], ['sequence', 'Sequence', '/sequence/'], ['theme', 'Theme', '/theme-of-the-day/']];
    today3El.replaceChildren();
    const label = make('span', 'today3-label');
    label.textContent = "Today's 3:";
    today3El.append(label, ...items.map(([key, name, href]) => {
      const a = make('a', done[key] ? 'today3-item done' : 'today3-item');
      a.href = href;
      a.textContent = `${done[key] ? '☑' : '☐'} ${name}`;
      if (done[key]) a.setAttribute('aria-label', `${name} done today`);
      return a;
    }));
  }
  if (isHome && isDaily && PAGE_VARIANT === 'classic' && cfg.lang === 'en') {
    today3El = make('nav', 'today3 wrap');
    today3El.setAttribute('aria-label', "Today's three daily games");
    $('.game-bar', root).after(today3El);
    renderToday3();
    // Missed-yesterday banner: only for returning players whose last daily was 2+ days ago.
    const history = loadHistory();
    const stats = store.get(KEYS.stats, emptyStats());
    const doneDates = Object.keys(history.days).filter((d) => !history.days[d].freeze).sort();
    const lastDone = [doneDates[doneDates.length - 1], stats.lastWonOn].filter(Boolean).sort().pop();
    const doneToday = Boolean(history.days[today]);
    if (lastDone && !doneToday && dayDiff(lastDone, today) >= 2) {
      const banner = make('p', 'missed-banner wrap');
      banner.append("You missed yesterday's puzzle — ");
      const a = make('a');
      a.href = '/archive/';
      a.textContent = "play it in the archive";
      banner.append(a, '.');
      today3El.after(banner);
    }
  }

  // Result dialog extras: big streak line, WhatsApp/X/Copy, Duel, next mode, reminder.
  const resultDlg = $('#dlg-result', root);
  const streakEl = make('p', 'big-streak');
  streakEl.hidden = true;
  $('#result-text', root).after(streakEl);
  const shareRow = make('div', 'dialog-actions share-row');
  const mkShareBtn = (label, channel, open) => {
    const btn = make('button', 'btn alt');
    btn.type = 'button';
    btn.textContent = label;
    btn.addEventListener('click', async () => {
      track('share_click', { channel });
      const text = $('#share-preview', root).textContent;
      if (channel === 'copy') {
        try { await navigator.clipboard.writeText(text); toast(t('copied')); }
        catch { toast(t('copyFailed'), 3500); }
      } else {
        window.open(open(text), '_blank', 'noopener');
      }
    });
    return btn;
  };
  shareRow.append(
    mkShareBtn('WhatsApp', 'whatsapp', (text) => `https://wa.me/?text=${encodeURIComponent(text)}`),
    mkShareBtn('X', 'x', (text) => `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`),
    mkShareBtn('Copy', 'copy'),
  );
  $('.dialog-actions', resultDlg).after(shareRow);
  const retentionRow = make('div', 'dialog-actions retention-row');
  const duelBtn = make('button', 'btn alt');
  duelBtn.type = 'button';
  duelBtn.textContent = DUEL ? 'Copy duel link' : 'Challenge a friend (Duel)';
  duelBtn.hidden = cfg.lang !== 'en' && !DUEL; // Duel words are English; do not send other languages there
  duelBtn.addEventListener('click', async () => {
    track('duel_link_created');
    if (DUEL) {
      try { await navigator.clipboard.writeText(duelLink(duelToken(game))); toast(t('copied')); }
      catch { toast(t('copyFailed'), 3500); }
    } else {
      location.href = '/duel/';
    }
  });
  const NEXT_MODES = {
    classic: ['/sequence/', 'Next: Sequence'],
    sequence: ['/theme-of-the-day/', 'Next: Theme of the Day'],
    theme: ['/', 'Next: Classic Daily'],
  };
  const nextModeLink = make('a', 'btn alt');
  const [nextHref, nextLabel] = NEXT_MODES[PAGE_VARIANT] || ['/', 'Next: Classic Daily'];
  nextModeLink.href = nextHref;
  nextModeLink.textContent = nextLabel;
  nextModeLink.hidden = cfg.lang !== 'en' || nextHref === location.pathname;
  nextModeLink.addEventListener('click', () => track('next_mode_click', { destination: nextHref }));
  const reminderBtn = make('button', 'btn alt');
  reminderBtn.type = 'button';
  reminderBtn.textContent = '🔔 Daily reminder';
  reminderBtn.hidden = !isDaily;
  reminderBtn.addEventListener('click', () => {
    track('reminder_opt_in');
    // A recurring calendar file: no backend, no fake push notifications.
    const start = new Date();
    start.setDate(start.getDate() + 1);
    start.setHours(9, 0, 0, 0);
    const stamp = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}00`;
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OctordleGame.org//Daily reminder//EN',
      'BEGIN:VEVENT', `UID:octordle-daily-${Date.now()}@octordlegame.org`, `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(start)}`, 'RRULE:FREQ=DAILY', 'SUMMARY:Play today\'s Octordle',
      `DESCRIPTION:Today's daily Octordle is ready: ${location.origin}/`,
      'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Play today\'s Octordle', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    const a = make('a');
    a.href = url;
    a.download = 'octordle-reminder.ics';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Reminder file downloaded — add it to your calendar', 3500);
  });
  retentionRow.append(duelBtn, nextModeLink, reminderBtn);
  shareRow.after(retentionRow);

  /* ----- dialogs ----- */
  root.querySelectorAll('[data-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.open === 'stats') openStats();
      else $('#dlg-settings', root).showModal();
    });
  });
  root.querySelectorAll('dialog').forEach((dlg) => {
    dlg.addEventListener('close', () => clearInterval(countdownTimer));
    dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // click on the backdrop
  });

  function openStats() {
    const stats = store.get(KEYS.stats, emptyStats());
    const pct = stats.played ? Math.round((stats.won / stats.played) * 100) : 0;
    const row = $('#stat-row', root);
    row.replaceChildren(...[
      [stats.played, t('statPlayed')], [`${pct}%`, t('statWon')], [stats.streak, t('statStreak')], [stats.best, t('statBest')],
    ].map(([value, label]) => {
      const cell = make('div');
      const b = make('b'); b.textContent = value;
      const s = make('span'); s.textContent = label;
      cell.append(b, s);
      return cell;
    }));
    const rules = VARIANTS[PAGE_VARIANT];
    const dist = $('#stat-dist', root);
    const counts = [];
    for (let g = BOARD_COUNT * STAGES; g <= (rules.maxGuesses - rules.starters) * STAGES; g++) counts.push([g, stats.dist[g] || 0]);
    const max = Math.max(1, ...counts.map(([, n]) => n));
    dist.replaceChildren(...counts.map(([g, n]) => {
      const li = make('li');
      const num = make('span'); num.textContent = g;
      const bar = make('span', n ? 'bar' : 'bar zero');
      bar.style.width = `${Math.max(8, (n / max) * 100)}%`;
      bar.textContent = n;
      li.append(num, bar);
      return li;
    }));
    // Last 28 days calendar + streak freezes, from the history kept beside stats.
    let calWrap = $('#stat-calendar', root);
    if (!calWrap) {
      calWrap = make('div');
      calWrap.id = 'stat-calendar';
      dist.after(calWrap);
    }
    const history = loadHistory();
    const calTitle = make('h3', 'cal-title');
    calTitle.textContent = 'Last 28 days';
    const grid = make('div', 'calendar');
    for (let back = 27; back >= 0; back--) {
      const key = datePlus(today, -back);
      const entry = history.days[key];
      const cell = make('span', 'cal-day');
      const dayNum = Number(key.slice(8, 10));
      if (entry && entry.freeze) { cell.classList.add('freeze'); cell.textContent = '❄️'; cell.title = `${key}: streak freeze used`; }
      else if (entry && entry.won) { cell.classList.add('won'); cell.textContent = '✓'; cell.title = `${key}: won`; }
      else if (entry) { cell.classList.add('lost'); cell.textContent = '✗'; cell.title = `${key}: played, not won`; }
      else { cell.classList.add('missed'); cell.textContent = String(dayNum); cell.title = `${key}: not played`; }
      if (key === today) cell.classList.add('today');
      grid.append(cell);
    }
    const freezeLine = make('p', 'muted');
    freezeLine.textContent = `❄️ Streak freezes: ${history.freezes} of 2. Earn one at every 7-day streak; a freeze covers one missed day.`;
    calWrap.replaceChildren(calTitle, grid, freezeLine);
    // Backup / restore: one code carries stats, streak, history and prefs to another device.
    let backupWrap = $('#stat-backup', root);
    if (!backupWrap) {
      backupWrap = make('div', 'backup');
      backupWrap.id = 'stat-backup';
      const title = make('h3', 'cal-title');
      title.textContent = 'Backup / restore stats';
      const intro = make('p', 'muted');
      intro.textContent = 'Your streak lives in this browser. Make a backup code and keep it somewhere safe; paste it on a new phone or browser to bring your stats back. No account needed.';
      const codeBox = make('textarea', 'backup-code');
      codeBox.readOnly = true;
      codeBox.rows = 3;
      codeBox.placeholder = 'Your backup code will appear here';
      codeBox.setAttribute('aria-label', 'Your backup code');
      const row1 = make('div', 'backup-row');
      const makeBtn = make('button', 'btn alt');
      makeBtn.type = 'button';
      makeBtn.textContent = 'Create backup code';
      const copyBtn = make('button', 'btn alt');
      copyBtn.type = 'button';
      copyBtn.textContent = 'Copy code';
      copyBtn.disabled = true;
      makeBtn.addEventListener('click', () => {
        const data = {};
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith('octordle:v1:')) data[key] = localStorage.getItem(key);
          }
        } catch { /* storage blocked */ }
        codeBox.value = encodeBackup(data);
        copyBtn.disabled = false;
        codeBox.select();
        track('stats_backup_created', { keys: Object.keys(data).length });
      });
      copyBtn.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(codeBox.value); toast('Backup code copied'); }
        catch { codeBox.select(); toast('Select the code and copy it manually', 3500); }
      });
      row1.append(makeBtn, copyBtn);
      const restoreBox = make('textarea', 'backup-code');
      restoreBox.rows = 3;
      restoreBox.placeholder = 'Paste a backup code here to restore';
      restoreBox.setAttribute('aria-label', 'Paste a backup code to restore');
      const error = make('p', 'backup-error');
      error.setAttribute('role', 'alert');
      error.hidden = true;
      const restoreBtn = make('button', 'btn alt');
      restoreBtn.type = 'button';
      restoreBtn.textContent = 'Restore from code';
      let restoreArmed = false;
      restoreBox.addEventListener('input', () => { restoreArmed = false; restoreBtn.textContent = 'Restore from code'; error.hidden = true; });
      restoreBtn.addEventListener('click', () => {
        let entries;
        try { entries = decodeBackup(restoreBox.value); }
        catch (err) { error.textContent = err.message; error.hidden = false; restoreArmed = false; restoreBtn.textContent = 'Restore from code'; return; }
        if (!restoreArmed) {
          restoreArmed = true;
          error.hidden = false;
          error.textContent = 'This will replace the stats, streak and settings on this device with the ones in the code. Tap "Yes, restore" to continue.';
          restoreBtn.textContent = 'Yes, restore';
          return;
        }
        try {
          const oldKeys = [];
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith('octordle:v1:')) oldKeys.push(key);
          }
          oldKeys.forEach((key) => localStorage.removeItem(key));
          entries.forEach(([key, value]) => localStorage.setItem(key, value));
        } catch {
          error.textContent = 'This browser blocked saving. Nothing was restored.';
          error.hidden = false;
          return;
        }
        track('stats_restored', { keys: entries.length });
        location.reload();
      });
      backupWrap.append(title, intro, codeBox, row1, restoreBox, error, restoreBtn);
      calWrap.after(backupWrap);
    }
    $('#dlg-stats', root).showModal();
  }

  // Settings
  const settings = $('#dlg-settings', root);
  settings.querySelectorAll('input[name="theme"]').forEach((input) => {
    input.checked = input.value === prefs.theme;
    input.addEventListener('change', () => { prefs.theme = input.value; store.set(PREFS_KEY, prefs); applyPrefs(); });
  });
  const cb = $('#opt-cb', root);
  cb.checked = prefs.cb;
  cb.addEventListener('change', () => { prefs.cb = cb.checked; store.set(PREFS_KEY, prefs); applyPrefs(); });
  const easy = $('#opt-easy', root); // only on classic pages: the other modes have no easy practice
  if (easy) {
    easy.checked = prefs.easy;
    easy.addEventListener('change', () => { prefs.easy = easy.checked; store.set(PREFS_KEY, prefs); });
  }

  /* ----- end of game ----- */
  let countdownTimer;
  function finish(status, { restored = false } = {}) {
    const won = status === 'won';
    clearInterval(clockTimer);
    if (startedAt > 0 && !endedAt) endedAt = BLITZ_MS ? Math.min(Date.now(), startedAt + BLITZ_MS) : Date.now();
    const totalGuesses = stageResults.reduce((sum, n) => sum + n, 0) + playerGuessCount(game);
    const elapsed = elapsedMs();
    const timeSec = elapsed === null ? null : Math.floor(elapsed / 1000);
    const { points } = gameScore(game);
    let dailyStats = null;
    if (isDaily && !dailyCounted) {
      dailyCounted = true;
      dailyStats = recordDailyResult({ won, guessCount: totalGuesses, score: points, timeSec });
    } else if (isDaily) {
      dailyStats = { ...emptyStats(), ...store.get(KEYS.stats, emptyStats()) };
    }
    persist();
    markCompletion();
    renderToday3();
    if (!restored) track('game_complete', { guesses: totalGuesses, score: points, time_sec: timeSec, won: won ? 1 : 0, gave_up: gaveUp ? 1 : 0 });
    const missing = [];
    game.solvedAt.forEach((at, b) => {
      if (at !== -1) return;
      missing.push(show(game.answers[b]));
      if (!won) { answerEls[b].textContent = show(game.answers[b]); answerEls[b].hidden = false; }
    });
    const name = VARIANT_NAMES[PAGE_VARIANT];
    const title = DUEL ? `${name}: can you beat me?`
      : isDaily ? `${name} #${puzzleNumber(dateKey, epoch)}${THEME ? ` (${theme.name})` : ''}`
      : isArchive ? t('shareArchive', { name, n: puzzleNumber(dateKey, epoch) })
      : t(game.variant === 'easy' ? 'shareUnlimitedEasy' : 'shareUnlimited', { name });
    const labels = {
      lower: (points) => t('scoreLower', { points }),
      higher: (points) => t('scoreHigher', { points, max: BOARD_COUNT + 1 }),
      unsolved: (solved) => t('unsolved', { solved, total: BOARD_COUNT }),
    };
    const timeText = elapsed === null ? '' : fmtElapsed(elapsed);
    let text = shareText(game, { title: timeText ? `${title} ⏱ ${timeText}` : title, url: DUEL ? duelLink(duelToken(game)) : `${location.origin}${location.pathname}`, labels });
    if (isDaily && dailyStats && dailyStats.streak > 0) {
      const lines = text.split('\n');
      lines.splice(lines.length - 1, 0, `🔥 ${dailyStats.streak} day streak`);
      text = lines.join('\n');
    }
    if (STAGES > 1) {
      const lines = text.split('\n');
      const done = stageResults.map((n) => String(n)).concat(won ? [String(playerGuessCount(game))] : ['✗']);
      lines.splice(1, 0, `Stages: ${done.join(' · ')}`);
      text = lines.join('\n');
    }
    const rules = variantOf(game);
    const allowed = rules.maxGuesses - rules.starters;
    const { better } = gameScore(game);
    const betterText = t(better === 'lower' ? 'betterLower' : 'betterHigher');
    $('#result-title', root).textContent = won ? (PAGE_VARIANT === 'rescue' ? t('resultWonRescue') : STAGES > 1 ? `Marathon complete: all ${STAGES} stages cleared` : t('resultWon'))
      : gaveUp ? 'You gave up' : timedOut ? "Time's up" : STAGES > 1 ? `Out of guesses on stage ${stage + 1} of ${STAGES}` : t('resultLost');
    $('#result-text', root).textContent = won
      ? t('resultWonText', { n: playerGuessCount(game), max: allowed, points, better: betterText })
      : `${t('resultLostText', { solved: solvedCount(game), total: BOARD_COUNT, points, better: betterText })} ${SEQ ? t('missingList', { words: missing.join(', ') }) : t('missingUnder')}`;
    if (STAGES > 1 && won) $('#result-text', root).textContent = `You cleared all ${STAGES} stages in ${totalGuesses} guesses (${stageResults.concat([playerGuessCount(game)]).join(' · ')}).`;
    if (timeText) $('#result-text', root).textContent += ` Time: ${timeText}.`;
    if (gaveUp && isDaily) $('#result-text', root).textContent += ' Giving up counts as a loss and resets your streak.';
    // Big streak line (daily only), graceful for 0 and 1.
    if (isDaily && dailyStats) {
      streakEl.hidden = false;
      streakEl.textContent = dailyStats.streak > 0
        ? `🔥 ${dailyStats.streak} day streak — come back tomorrow for ${dailyStats.streak + 1}`
        : 'Streak reset — tomorrow is a fresh start.';
      if (freezeAppliedToday) streakEl.textContent += ' ❄️ A streak freeze covered yesterday.';
    } else {
      streakEl.hidden = true;
    }
    if (DUEL) {
      const mine = duelToken(game);
      const verdict = challenge ? compareDuel(mine, challenge) : null;
      if (verdict !== null) {
        $('#result-title', root).textContent = verdict > 0 ? 'You win the duel!' : verdict < 0 ? 'Your friend wins this duel' : 'The duel is a tie';
        $('#result-text', root).textContent += ` Your friend: ${tokenText(challenge)}. You: ${tokenText(mine)}.`;
      }
      $('#result-text', root).textContent += ' Share your result: the link takes your friend to these same 8 words.';
    }
    $('#share-preview', root).textContent = text;
    if (isDaily) {
      const next = $('#next-puzzle', root);
      const tick = () => {
        const ms = Math.max(0, Date.parse(`${dateKey}T00:00:00Z`) + 86400000 - Date.now());
        const h = String(Math.floor(ms / 3600000)).padStart(2, '0');
        const m = String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0');
        const sec = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
        next.textContent = `Next puzzle in ${h}:${m}:${sec}`;
      };
      tick();
      clearInterval(countdownTimer);
      countdownTimer = setInterval(tick, 1000);
    }
    if (!restored || !$('#dlg-result', root).open) $('#dlg-result', root).showModal();
    showMeanings();
  }

  // Definitions load only now, so they never slow down the game itself.
  let definitions = null;
  async function showMeanings() {
    const box = $('#meanings', root);
    if (root.dataset.wiktionary) {
      // No definitions are shipped for this language, so each word links to its Wiktionary entry.
      $('#word-meanings', root).replaceChildren(...game.answers.map((word) => {
        const li = make('li');
        const a = make('a');
        a.href = `https://${root.dataset.wiktionary}.wiktionary.org/wiki/${encodeURIComponent(show(word))}`;
        a.rel = 'noopener';
        a.target = '_blank';
        a.textContent = show(word);
        li.append(a);
        return li;
      }));
      box.hidden = false;
      return;
    }
    try {
      if (!definitions) {
        const res = await fetch(root.dataset.definitions);
        if (!res.ok) throw new Error(String(res.status));
        definitions = await res.json();
      }
    } catch { box.hidden = true; return; }
    const list = $('#word-meanings', root);
    list.replaceChildren(...game.answers.map((word) => {
      const li = make('li');
      const entry = definitions[word] || {};
      if (entry.e) {
        const pic = make('span', 'pic');
        pic.setAttribute('aria-hidden', 'true'); // decorative: the word and its meaning carry the information
        pic.textContent = entry.e;
        li.append(pic);
      }
      const strong = make('strong');
      strong.textContent = word;
      li.append(strong, ` ${entry.d || ''}`);
      return li;
    }));
    box.hidden = false;
  }

  $('#btn-share', root).addEventListener('click', async () => {
    track('share_click', { channel: navigator.share ? 'native' : 'copy' });
    const text = $('#share-preview', root).textContent;
    if (navigator.share) {
      try { await navigator.share({ text }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast(t('copied')); }
    catch { toast(t('copyFailed'), 3500); }
  });

  // Unlimited: start over. A first click on an unfinished game asks for a second click.
  const newBtn = $('[data-new-game]', root);
  let confirmTimer;
  function startOver() {
    newUnlimitedGame();
    setLabel();
    ensureRows(guessLimit(game));
    syncSequence();
    root.querySelectorAll('.answer').forEach((el) => { el.hidden = true; });
    $('#meanings', root).hidden = true;
    $('#dlg-result', root).close();
    paint();
    announce(t('newGameStarted'));
  }
  newBtn.addEventListener('click', () => {
    const inProgress = game.guesses.length > starterCount() && getStatus(game) === 'playing';
    if (inProgress && !newBtn.dataset.confirm) {
      newBtn.dataset.confirm = '1';
      newBtn.textContent = t('sure');
      confirmTimer = setTimeout(() => { delete newBtn.dataset.confirm; newBtn.textContent = t('newGame'); }, 3000);
      return;
    }
    clearTimeout(confirmTimer);
    delete newBtn.dataset.confirm;
    newBtn.textContent = t('newGame');
    startOver();
  });
  $('#btn-again', root).addEventListener('click', startOver);

  // If the tab sat open past midnight UTC, load the new daily puzzle.
  document.addEventListener('visibilitychange', () => {
    if (isDaily && document.visibilityState === 'visible' && utcDateKey() !== dateKey) location.reload();
  });

  // Duel: a new challenge link pasted into an open tab loads that puzzle.
  if (DUEL) {
    window.addEventListener('hashchange', () => {
      const link = readHash();
      if (!link || (link.seed === duelSeed && (link.token || null) === challenge)) return;
      root.querySelectorAll('.answer').forEach((el) => { el.hidden = true; });
      $('#meanings', root).hidden = true;
      $('#dlg-result', root).close();
      restore();
      setLabel();
      paint();
      const status = statusOf();
      if (status !== 'playing') finish(status, { restored: true });
    });
  }

  /* ----- archive: pick any earlier daily puzzle ----- */
  function setupArchive() {
    const pick = $('#archive-pick', root);
    const firstNumber = 1;
    const lastNumber = puzzleNumber(today, epoch) - 1; // yesterday is the newest puzzle you can replay
    if (lastNumber < firstNumber) {
      pick.disabled = true;
      pick.append(new Option(t('noPast'), ''));
      $('#guess-status', root).textContent = t('noPastStatus');
      boardsEl.hidden = true;
      $('.kb-wrap', root).hidden = true;
      return false;
    }
    const dateOf = (n) => new Date(Date.parse(`${epoch}T00:00:00Z`) + (n - 1) * 86400000).toISOString().slice(0, 10);
    for (let n = lastNumber; n >= firstNumber; n--) pick.append(new Option(`#${n}, ${niceDate(dateOf(n))}`, String(n)));
    const fromHash = Number((location.hash.match(/^#(\d+)$/) || [])[1]);
    const start = fromHash >= firstNumber && fromHash <= lastNumber ? fromHash : lastNumber;
    pick.value = String(start);
    const load = () => {
      dateKey = dateOf(Number(pick.value));
      history.replaceState(null, '', `#${pick.value}`);
      root.querySelectorAll('.answer').forEach((el) => { el.hidden = true; });
      $('#meanings', root).hidden = true;
      $('#dlg-result', root).close();
      restore();
      setLabel();
      paint();
      const status = getStatus(game);
      if (status !== 'playing') finish(status, { restored: true });
    };
    pick.addEventListener('change', () => { pick.blur(); load(); });
    dateKey = dateOf(start);
    return true;
  }

  /* ----- go ----- */
  if (isArchive && !setupArchive()) return;
  freezeAppliedToday = applyFreezeIfNeeded();
  restore();
  setLabel();
  paint();
  if (freezeAppliedToday && statusOf() === 'playing') toast('❄️ Streak freeze used — yesterday is covered, your streak is safe', 4000);
  if (BLITZ_MS && startedAt > 0 && statusOf() === 'playing') startClock();
  const status = statusOf();
  if (status === 'won' && STAGES > 1 && stage < STAGES - 1) nextStage(); // closed right after clearing a stage
  else if (status !== 'playing') finish(status, { restored: true });
}

/* ---------- start ---------- */
// Kept at the bottom on purpose: startGame uses the helpers declared above it.
const gameRoot = document.querySelector('[data-game]');
if (gameRoot) startGame(gameRoot);
