/*
 * Word Finder: type what one board shows, get the words that still fit.
 * The matching rules live in solver.js. This file only reads the form and draws the list.
 */
import { WORD_LENGTH } from './engine.01acaaf7a7.js';
import { cleanLetters, buildRules, hasRules, findWords } from './solver.a28819cfa3.js';

const MAX_SHOWN = 300;

const form = document.getElementById('finder');
if (form) start(form);

function chips(words) {
  const list = document.createElement('ul');
  list.className = 'chips';
  for (const word of words.slice(0, MAX_SHOWN)) {
    const li = document.createElement('li');
    li.textContent = word;
    list.append(li);
  }
  return list;
}

function group(title, words) {
  const section = document.createElement('section');
  const heading = document.createElement('h3');
  heading.textContent = `${title} (${words.length})`;
  section.append(heading);
  if (words.length === 0) {
    const none = document.createElement('p');
    none.className = 'muted';
    none.textContent = 'No matches in this group.';
    section.append(none);
  } else {
    section.append(chips(words));
    if (words.length > MAX_SHOWN) {
      const more = document.createElement('p');
      more.className = 'muted';
      more.textContent = `Showing the first ${MAX_SHOWN}. Add more letters to narrow the list.`;
      section.append(more);
    }
  }
  return section;
}

async function start(form) {
  const status = document.getElementById('finder-status');
  const out = document.getElementById('finder-results');
  const greens = [...form.querySelectorAll('[data-green]')];
  const yellows = [...form.querySelectorAll('[data-yellow]')];
  const gray = form.querySelector('#finder-gray');

  let data;
  try {
    const res = await fetch(form.dataset.words);
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
  } catch {
    status.textContent = 'The word list did not load. Reload the page to try again.';
    return;
  }
  const blocked = new Set(data.b || []);
  const likelyPool = data.a;
  const otherPool = data.e.filter((w) => !blocked.has(w));

  function update() {
    const rules = buildRules({
      greens: greens.map((el) => el.value),
      yellows: yellows.map((el) => el.value),
      grays: gray.value,
    });
    out.replaceChildren();
    if (!hasRules(rules)) {
      status.textContent = 'Type what your board shows and the matching words appear here.';
      return;
    }
    const likely = findWords(likelyPool, rules);
    const others = findWords(otherPool, rules);
    status.textContent = `${likely.length} likely answer${likely.length === 1 ? '' : 's'} and ${others.length} other valid word${others.length === 1 ? '' : 's'} match.`;
    out.append(group('Likely answers', likely), group('Other valid words', others));
  }

  greens.forEach((el, i) => {
    el.addEventListener('input', () => {
      el.value = cleanLetters(el.value).slice(-1);
      if (el.value && i < WORD_LENGTH - 1) greens[i + 1].focus();
      update();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !el.value && i > 0) greens[i - 1].focus();
    });
  });
  yellows.forEach((el) => el.addEventListener('input', () => { el.value = cleanLetters(el.value); update(); }));
  gray.addEventListener('input', () => { gray.value = cleanLetters(gray.value); update(); });

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('reset', () => setTimeout(update, 0));
  update();
}
