/*
 * Daily Hints: spoiler-controlled clues for today's eight words.
 * It uses the same word list and the same pickAnswers call as the game,
 * so board 1 here is board 1 in the daily puzzle.
 */
import { pickAnswers, utcDateKey, puzzleNumber } from './engine.fa03799c75.js';
import { hintSteps } from './solver.cb8aa53e21.js';

const root = document.getElementById('hints');
if (root) start(root);

function card(index, word) {
  const steps = hintSteps(word);
  let shown = 0;

  const article = document.createElement('article');
  article.className = 'hint-card';
  const title = document.createElement('h3');
  title.textContent = `Board ${index + 1}`;
  const list = document.createElement('ol');
  list.className = 'hint-list';
  list.setAttribute('aria-live', 'polite');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn alt';

  function label() {
    button.textContent = shown === steps.length - 1 ? 'Reveal the word' : `Show hint ${shown + 1}`;
  }

  button.addEventListener('click', () => {
    const li = document.createElement('li');
    if (shown === steps.length - 1) {
      li.className = 'answer';
      const strong = document.createElement('strong');
      strong.textContent = steps[shown];
      li.append('The word is ', strong, '.');
      button.hidden = true;
    } else {
      li.textContent = steps[shown];
    }
    list.append(li);
    shown++;
    if (shown < steps.length) label();
  });

  label();
  article.append(title, list, button);
  return article;
}

async function start(root) {
  const status = document.getElementById('hints-status');
  const grid = document.getElementById('hints-grid');
  let data;
  try {
    const res = await fetch(root.dataset.words);
    if (!res.ok) throw new Error(String(res.status));
    data = await res.json();
  } catch {
    status.textContent = 'The word list did not load. Reload the page to try again.';
    return;
  }
  const dateKey = utcDateKey();
  const words = pickAnswers(data.a, dateKey);
  const dateLabel = new Date(`${dateKey}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric',
  });
  status.textContent = `Puzzle #${puzzleNumber(dateKey, root.dataset.epoch)}, ${dateLabel} (UTC). Every board starts hidden.`;
  words.forEach((word, i) => grid.append(card(i, word)));
}
