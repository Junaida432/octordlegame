/*
 * Daily Hints page. The server copy already holds today's hints (written by scripts/daily.mjs).
 * If that copy is from an earlier UTC day (the daily build has not run yet), redraw it here
 * with the same renderer, so the page always matches the game.
 */
import { utcDateKey } from './engine.f060f8d270.js';
import { dailyInfo, hintsHTML, yesterdayHTML, shiftDate } from './daily-render.337fc43420.js';

const root = document.getElementById('hints');
if (root) start(root);

async function start(root) {
  const today = utcDateKey();
  if (root.dataset.date === today) return;
  try {
    const [words, defs] = await Promise.all([
      fetch(root.dataset.words).then((r) => r.json()),
      fetch(root.dataset.definitions).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    ]);
    const epoch = root.dataset.epoch;
    document.getElementById('hints-today').innerHTML = hintsHTML(dailyInfo(words.a, today, epoch), defs);
    const y = document.getElementById('hints-yesterday');
    if (y) y.innerHTML = yesterdayHTML(dailyInfo(words.a, shiftDate(today, -1), epoch));
    root.dataset.date = today;
  } catch { /* keep the server copy */ }
}
