/*
 * Octordle browser code: preferences on every page, the game UI on game pages.
 * All rules live in engine.js. This file only draws state and handles input.
 */
import {
  WORD_LENGTH, BOARD_COUNT, MAX_GUESSES,
  createGame, applyGuess, getStatus, boardRows, keyPips, solvedCount,
  pickAnswers, utcDateKey, puzzleNumber, emptyStats, recordResult, shareText,
} from './engine.fa03799c75.js';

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
const KEYS = {
  prefs: 'octordle:v1:prefs',
  stats: 'octordle:v1:stats',
  daily: 'octordle:v1:daily',
  unlimited: 'octordle:v1:unlimited',
};

/* ---------- preferences: runs on every page ---------- */
const prefs = { theme: 'auto', cb: false, ...store.get(KEYS.prefs, {}) };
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

async function startGame(root) {
  const mode = root.dataset.mode;
  const epoch = root.dataset.epoch;
  const dateKey = utcDateKey();
  const isDaily = mode === 'daily';

  // Hide controls that belong to the other mode.
  root.querySelectorAll('[data-only]').forEach((el) => { el.hidden = el.dataset.only !== mode; });

  /* ----- build the empty boards first so the layout never jumps ----- */
  const boardsEl = $('#boards', root);
  const tiles = []; // tiles[board][row][col]
  const rowEls = [];
  const boardEls = [];
  const answerEls = [];

  for (let b = 0; b < BOARD_COUNT; b++) {
    const board = make('div', 'board');
    board.setAttribute('role', 'group');
    board.setAttribute('aria-label', `Board ${b + 1} of ${BOARD_COUNT}`);
    tiles.push([]);
    rowEls.push([]);
    for (let r = 0; r < MAX_GUESSES; r++) {
      const row = make('div', 'row');
      tiles[b].push([]);
      for (let c = 0; c < WORD_LENGTH; c++) {
        const tile = make('div', 'tile');
        tile.style.setProperty('--i', c);
        tile.addEventListener('animationend', () => tile.removeAttribute('data-flip'));
        row.append(tile);
        tiles[b][r].push(tile);
      }
      rowEls[b].push(row);
      board.append(row);
    }
    const answer = make('div', 'answer');
    answer.hidden = true;
    board.append(answer);
    answerEls.push(answer);
    boardEls.push(board);
    boardsEl.append(board);
  }

  /* ----- keyboard ----- */
  const keyboardEl = $('#keyboard', root);
  const keyEls = {};
  const layout = ['qwertyuiop', 'asdfghjkl', ['enter', ...'zxcvbnm', 'back']];
  for (const keys of layout) {
    const row = make('div', 'kb-row');
    for (const k of keys) {
      const btn = make('button', k.length > 1 ? 'key wide' : 'key');
      btn.type = 'button';
      btn.dataset.key = k;
      if (k === 'enter') { btn.textContent = 'Enter'; btn.setAttribute('aria-label', 'Enter'); }
      else if (k === 'back') { btn.textContent = 'Delete'; btn.setAttribute('aria-label', 'Delete'); }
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
    valid = new Set([...data.a, ...data.e]);
  } catch {
    toast('The word list did not load. Reload the page to try again.', 6000);
    return;
  }

  /* ----- game state ----- */
  let game;
  let typed = '';
  let busy = false;
  let dailyCounted = false;

  function newUnlimitedGame() {
    const seed = crypto.getRandomValues(new Uint32Array(2)).join('-');
    game = createGame(pickAnswers(answers, seed));
    typed = '';
    persist();
  }

  function restore() {
    if (isDaily) {
      game = createGame(pickAnswers(answers, dateKey));
      const saved = store.get(KEYS.daily, null);
      if (saved && saved.date === dateKey) {
        for (const guess of saved.guesses) game = applyGuess(game, guess);
        dailyCounted = Boolean(saved.counted);
      }
    } else {
      const saved = store.get(KEYS.unlimited, null);
      const usable = saved && Array.isArray(saved.answers) && saved.answers.length === BOARD_COUNT;
      if (usable) {
        game = createGame(saved.answers);
        for (const guess of saved.guesses || []) game = applyGuess(game, guess);
      } else {
        newUnlimitedGame();
      }
    }
  }

  function persist() {
    if (isDaily) store.set(KEYS.daily, { date: dateKey, guesses: game.guesses, counted: dailyCounted });
    else store.set(KEYS.unlimited, { answers: game.answers, guesses: game.guesses });
  }

  /* ----- drawing ----- */
  const progressCells = document.querySelectorAll('[data-progress] i');

  function paint(flipRow = -1) {
    const playing = getStatus(game) === 'playing';
    for (let b = 0; b < BOARD_COUNT; b++) {
      const rows = boardRows(game, b);
      const solved = game.solvedAt[b] !== -1;
      boardEls[b].classList.toggle('solved', solved);
      for (let r = 0; r < MAX_GUESSES; r++) {
        const data = rows[r];
        const typing = !data && !solved && playing && r === rows.length;
        rowEls[b][r].classList.toggle('blank', !data && !typing);
        for (let c = 0; c < WORD_LENGTH; c++) {
          const tile = tiles[b][r][c];
          const letter = data ? data.word[c] : typing ? typed[c] || '' : '';
          const state = data ? data.marks[c] : '';
          tile.textContent = letter;
          if (state) tile.dataset.state = state; else delete tile.dataset.state;
          if (data) tile.setAttribute('aria-label', `${letter}, ${state === 'hit' ? 'correct' : state === 'near' ? 'wrong spot' : 'not in word'}`);
          else tile.removeAttribute('aria-label');
          if (data && r === flipRow && !reducedMotion) tile.dataset.flip = '';
        }
      }
      if (progressCells[b]) progressCells[b].classList.toggle('on', solved);
    }
    for (const [letter, el] of Object.entries(keyEls)) {
      const pips = keyPips(game, letter);
      el.querySelectorAll('.pips i').forEach((pip, i) => { pip.dataset.s = pips[i]; });
      const live = pips.filter((p) => p !== 'done');
      if (live.length && live.every((p) => p === 'miss')) el.dataset.dead = ''; else delete el.dataset.dead;
    }
  }

  function setLabel() {
    const label = $('#puzzle-label', root);
    if (isDaily) label.textContent = `Puzzle #${puzzleNumber(dateKey, epoch)}. 8 boards, 13 guesses.`;
  }

  /* ----- feedback ----- */
  let toastTimer;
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
    const index = boardRows(game, 0).length; // active row index is the same on every open board
    boardEls.forEach((_, b) => {
      if (game.solvedAt[b] !== -1) return;
      const row = rowEls[b][boardRows(game, b).length];
      if (!row) return;
      row.dataset.shake = '';
      setTimeout(() => row.removeAttribute('data-shake'), 320);
    });
    void index;
  }

  /* ----- input ----- */
  function press(key) {
    if (busy || getStatus(game) !== 'playing') return;
    if (key === 'enter') return submit();
    if (key === 'back') { typed = typed.slice(0, -1); return paint(); }
    if (/^[a-z]$/.test(key) && typed.length < WORD_LENGTH) { typed += key; paint(); }
  }

  function submit() {
    if (typed.length < WORD_LENGTH) return shake('Not enough letters');
    if (!valid.has(typed)) return shake('Not in the word list');
    const word = typed;
    typed = '';
    game = applyGuess(game, word);
    persist();
    busy = true;
    paint(game.guesses.length - 1);
    const status = getStatus(game);
    announce(`Guess ${game.guesses.length} of ${MAX_GUESSES}. ${solvedCount(game)} of ${BOARD_COUNT} boards solved.`);
    setTimeout(() => {
      busy = false;
      if (status !== 'playing') finish(status);
    }, reducedMotion ? 0 : 5 * 70 + 450);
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
    else if (!/^[a-z]$/.test(key)) return;
    e.preventDefault();
    press(key);
  });

  /* ----- dialogs ----- */
  root.querySelectorAll('[data-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.open === 'stats') openStats();
      else $('#dlg-settings', root).showModal();
    });
  });
  root.querySelectorAll('dialog').forEach((dlg) => {
    dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); }); // click on the backdrop
  });

  function openStats() {
    const stats = store.get(KEYS.stats, emptyStats());
    const pct = stats.played ? Math.round((stats.won / stats.played) * 100) : 0;
    const row = $('#stat-row', root);
    row.replaceChildren(...[
      [stats.played, 'Played'], [`${pct}%`, 'Won'], [stats.streak, 'Streak'], [stats.best, 'Best streak'],
    ].map(([value, label]) => {
      const cell = make('div');
      const b = make('b'); b.textContent = value;
      const s = make('span'); s.textContent = label;
      cell.append(b, s);
      return cell;
    }));
    const dist = $('#stat-dist', root);
    const counts = [];
    for (let g = BOARD_COUNT; g <= MAX_GUESSES; g++) counts.push([g, stats.dist[g] || 0]);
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
    $('#dlg-stats', root).showModal();
  }

  // Settings
  const settings = $('#dlg-settings', root);
  settings.querySelectorAll('input[name="theme"]').forEach((input) => {
    input.checked = input.value === prefs.theme;
    input.addEventListener('change', () => { prefs.theme = input.value; store.set(KEYS.prefs, prefs); applyPrefs(); });
  });
  const cb = $('#opt-cb', root);
  cb.checked = prefs.cb;
  cb.addEventListener('change', () => { prefs.cb = cb.checked; store.set(KEYS.prefs, prefs); applyPrefs(); });

  /* ----- end of game ----- */
  let countdownTimer;
  function finish(status, { restored = false } = {}) {
    const won = status === 'won';
    if (isDaily && !dailyCounted) {
      dailyCounted = true;
      store.set(KEYS.stats, recordResult(store.get(KEYS.stats, emptyStats()), { won, guessCount: game.guesses.length, dateKey }));
      persist();
    }
    if (!won) {
      game.solvedAt.forEach((at, b) => {
        if (at !== -1) return;
        answerEls[b].textContent = game.answers[b];
        answerEls[b].hidden = false;
      });
    }
    const title = isDaily ? `Octordle #${puzzleNumber(dateKey, epoch)}` : 'Octordle unlimited';
    const text = shareText(game, { title, url: `${location.origin}${location.pathname}` });
    $('#result-title', root).textContent = won ? 'You solved all 8 boards' : 'Out of guesses';
    $('#result-text', root).textContent = won
      ? `You needed ${game.guesses.length} of ${MAX_GUESSES} guesses.`
      : `You solved ${solvedCount(game)} of ${BOARD_COUNT} boards. The missing words now show under their boards.`;
    $('#share-preview', root).textContent = text;
    if (isDaily) {
      const next = $('#next-puzzle', root);
      const tick = () => {
        const ms = Date.parse(`${dateKey}T00:00:00Z`) + 86400000 - Date.now();
        const h = Math.max(0, Math.floor(ms / 3600000));
        const m = Math.max(0, Math.floor((ms % 3600000) / 60000));
        next.textContent = `Next daily puzzle in ${h}h ${m}m.`;
      };
      tick();
      clearInterval(countdownTimer);
      countdownTimer = setInterval(tick, 30000);
    }
    if (!restored || !$('#dlg-result', root).open) $('#dlg-result', root).showModal();
  }

  $('#btn-share', root).addEventListener('click', async () => {
    const text = $('#share-preview', root).textContent;
    if (navigator.share) {
      try { await navigator.share({ text }); return; }
      catch (err) { if (err.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(text); toast('Result copied'); }
    catch { toast('Copy failed. Select the text above and copy it by hand.', 3500); }
  });

  // Unlimited: start over. A first click on an unfinished game asks for a second click.
  const newBtn = $('[data-new-game]', root);
  let confirmTimer;
  function startOver() {
    newUnlimitedGame();
    root.querySelectorAll('.answer').forEach((el) => { el.hidden = true; });
    $('#dlg-result', root).close();
    paint();
    announce('New game started.');
  }
  newBtn.addEventListener('click', () => {
    const inProgress = game.guesses.length > 0 && getStatus(game) === 'playing';
    if (inProgress && !newBtn.dataset.confirm) {
      newBtn.dataset.confirm = '1';
      newBtn.textContent = 'Sure? Tap again';
      confirmTimer = setTimeout(() => { delete newBtn.dataset.confirm; newBtn.textContent = 'New game'; }, 3000);
      return;
    }
    clearTimeout(confirmTimer);
    delete newBtn.dataset.confirm;
    newBtn.textContent = 'New game';
    startOver();
  });
  $('#btn-again', root).addEventListener('click', startOver);

  // If the tab sat open past midnight UTC, load the new daily puzzle.
  document.addEventListener('visibilitychange', () => {
    if (isDaily && document.visibilityState === 'visible' && utcDateKey() !== dateKey) location.reload();
  });

  /* ----- go ----- */
  restore();
  setLabel();
  paint();
  const status = getStatus(game);
  if (status !== 'playing') finish(status, { restored: true });
}

/* ---------- start ---------- */
// Kept at the bottom on purpose: startGame uses the helpers declared above it.
const gameRoot = document.querySelector('[data-game]');
if (gameRoot) startGame(gameRoot);
