/*
 * Octordle Solver page: enter your guesses once, tap the tiles to copy each board's colors,
 * and see the words that still fit every board plus the best next guesses.
 * Rules live in solve.1d67bf542e.js; this file only reads the form and draws.
 */
import { candidates, rankGuesses } from './solve.144601134a.js';

const root = document.getElementById('solver');
if (root) start(root);

const BOARDS = 8;
const NEXT = { b: 'y', y: 'g', g: 'b' };
const NAME = { b: 'gray', y: 'yellow', g: 'green' };
const STATE = { b: 'miss', y: 'near', g: 'hit' };
const MAX_SHOWN = 200;

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

async function start(root) {
  const status = root.querySelector('#solver-status');
  const input = root.querySelector('#solver-input');
  const form = root.querySelector('#solver-form');
  const tabs = root.querySelector('#solver-tabs');
  const grid = root.querySelector('#solver-grid');
  const results = document.getElementById('solver-results');
  const suggest = document.getElementById('solver-suggest');
  const summary = document.getElementById('solver-summary');

  let data;
  try {
    const res = await fetch(root.dataset.words);
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
  } catch {
    status.textContent = 'The word list did not load. Reload the page to try again.';
    return;
  }
  const blocked = new Set(data.b || []);
  const answers = data.a;
  const others = data.e.filter((w) => !blocked.has(w));
  const valid = new Set([...answers, ...others]);

  const guesses = []; // words, in order
  const colors = Array.from({ length: BOARDS }, () => []); // colors[board][row] = 'bbbbb'
  let board = 0;
  let timer;

  // A board is solved at the first all-green row; rows after it no longer apply there.
  const solvedAt = (b) => colors[b].findIndex((p) => p === 'ggggg');
  const rowsFor = (b) => {
    const end = solvedAt(b);
    const rows = guesses.map((g, i) => [g, colors[b][i]]);
    return end === -1 ? rows : rows.slice(0, end + 1);
  };

  function boardCands() {
    return Array.from({ length: BOARDS }, (_, b) => {
      const end = solvedAt(b);
      if (end !== -1) return [guesses[end]];
      return candidates(answers, rowsFor(b));
    });
  }

  function drawTabs(cands) {
    tabs.replaceChildren(...cands.map((c, b) => {
      const btn = el('button', 'tab');
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(b === board));
      const solved = solvedAt(b) !== -1;
      btn.dataset.state = solved ? 'solved' : c.length === 1 ? 'one' : c.length === 0 ? 'none' : '';
      btn.append(el('span', 'tab-n', `Board ${b + 1}`), el('span', 'tab-c', solved ? 'Solved' : `${c.length} left`));
      btn.addEventListener('click', () => { board = b; render(); });
      return btn;
    }));
  }

  function drawGrid() {
    grid.replaceChildren();
    if (guesses.length === 0) {
      grid.append(el('p', 'muted', 'Your guesses appear here. Type one above and press Add guess.'));
      return;
    }
    const end = solvedAt(board);
    guesses.forEach((word, r) => {
      const row = el('div', 'row solver-row');
      if (end !== -1 && r > end) row.classList.add('after-solve');
      const pat = colors[board][r];
      [...word].forEach((letter, c) => {
        const tile = el('button', 'tile', letter);
        tile.type = 'button';
        tile.dataset.state = STATE[pat[c]];
        tile.setAttribute('aria-label', `Board ${board + 1}, guess ${r + 1}, letter ${letter.toUpperCase()}: ${NAME[pat[c]]}. Tap to change.`);
        tile.addEventListener('click', () => {
          const next = [...colors[board][r]];
          next[c] = NEXT[next[c]];
          colors[board][r] = next.join('');
          render(`#t-${r}-${c}`);
        });
        tile.id = `t-${r}-${c}`;
        row.append(tile);
      });
      const del = el('button', 'row-del', '×');
      del.type = 'button';
      del.setAttribute('aria-label', `Remove guess ${r + 1}, ${word.toUpperCase()}, from every board`);
      del.addEventListener('click', () => {
        guesses.splice(r, 1);
        colors.forEach((rows) => rows.splice(r, 1));
        render();
      });
      row.append(del);
      grid.append(row);
    });
    const actions = el('div', 'tool-actions');
    const allGreen = el('button', 'btn alt', 'Mark last guess as solved here');
    allGreen.type = 'button';
    allGreen.addEventListener('click', () => { colors[board][guesses.length - 1] = 'ggggg'; render(); });
    actions.append(allGreen);
    grid.append(actions);
  }

  function chips(words) {
    const list = el('ul', 'chips');
    words.slice(0, MAX_SHOWN).forEach((w) => list.append(el('li', null, w)));
    return list;
  }

  function drawResults(cands) {
    results.replaceChildren();
    const mine = cands[board];
    const head = el('h3', null, `Board ${board + 1}: ${mine.length} likely answer${mine.length === 1 ? '' : 's'}`);
    results.append(head);
    if (solvedAt(board) !== -1) {
      results.append(el('p', 'muted', `Solved with ${guesses[solvedAt(board)].toUpperCase()}.`));
      return;
    }
    if (mine.length === 0) {
      results.append(el('p', 'muted', 'No answer from this site\'s list fits these colors. Check the tiles on this board for a wrong color. If you are solving an Octordle from another site, its answer may not be in this list: see the other valid words below.'));
    } else {
      results.append(chips(mine));
      if (mine.length > MAX_SHOWN) results.append(el('p', 'muted', `Showing the first ${MAX_SHOWN}.`));
    }
    if (guesses.length > 0 && mine.length <= 30) {
      const extra = candidates(others, rowsFor(board));
      const det = el('details');
      det.append(el('summary', null, `Other valid words that fit (${extra.length})`), chips(extra));
      results.append(det);
    }
  }

  function drawSuggestions(cands) {
    clearTimeout(timer);
    suggest.replaceChildren();
    if (guesses.length === 0) {
      suggest.append(el('p', 'muted', 'Add your first guesses to get suggestions. No idea where to start? In our 10,000-game test, TRACE and CRANE were the best first words.'));
      return;
    }
    const ready = cands.map((c, b) => ({ c, b })).filter(({ c, b }) => c.length === 1 && solvedAt(b) === -1);
    if (ready.length) {
      const p = el('p');
      p.append('Ready to solve: ');
      ready.forEach(({ c, b }, i) => {
        if (i) p.append(', ');
        p.append(el('strong', null, c[0].toUpperCase()), ` (board ${b + 1})`);
      });
      p.append('.');
      suggest.append(p);
    }
    const open = cands.filter((c, b) => c.length > 1 && solvedAt(b) === -1);
    if (!open.length) return;
    suggest.append(el('p', 'muted', 'Working out the best next guess…'));
    timer = setTimeout(() => {
      const best = rankGuesses(answers, open, 6);
      suggest.lastChild.remove();
      const list = el('ol', 'suggest-list');
      best.forEach(({ word, score }) => {
        const li = el('li');
        li.append(el('strong', null, word.toUpperCase()), ` leaves about ${score.toFixed(1)} candidates across the ${open.length} open board${open.length === 1 ? '' : 's'}`);
        list.append(li);
      });
      suggest.append(el('p', null, 'Best next guesses (fewest words left on average):'), list);
    }, 250);
  }

  function render(focusSel) {
    const cands = boardCands();
    drawTabs(cands);
    drawGrid();
    drawResults(cands);
    drawSuggestions(cands);
    const left = cands.filter((c, b) => solvedAt(b) === -1).length;
    summary.textContent = guesses.length
      ? `${guesses.length} guess${guesses.length === 1 ? '' : 'es'} entered. ${BOARDS - left} of ${BOARDS} boards solved.`
      : '';
    if (focusSel) root.querySelector(focusSel)?.focus();
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const word = input.value.toLowerCase().replace(/[^a-z]/g, '');
    if (word.length !== 5) { status.textContent = 'Type a five-letter word.'; return; }
    if (!valid.has(word)) { status.textContent = `${word.toUpperCase()} is not in the word list.`; return; }
    if (guesses.length >= 16) { status.textContent = 'That is the most guesses a game allows.'; return; }
    guesses.push(word);
    colors.forEach((rows) => rows.push('bbbbb'));
    input.value = '';
    status.textContent = `Added ${word.toUpperCase()}. Now tap its tiles to match board ${board + 1}, then switch boards.`;
    render();
  });
  root.querySelector('#solver-reset').addEventListener('click', () => {
    guesses.length = 0;
    colors.forEach((rows) => { rows.length = 0; });
    board = 0;
    status.textContent = 'Cleared. Type your first guess.';
    render();
  });

  status.textContent = 'Type your first guess and press Add guess.';
  render();
}
