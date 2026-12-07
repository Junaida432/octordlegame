/*
 * Builds the HTML for today's hints, answers and date label.
 * Used twice so the two can never disagree:
 *   - scripts/daily.mjs writes it into the static pages every day (what Google reads);
 *   - hints-today.js redraws it in the browser if the static copy is from an earlier day.
 */
import { pickAnswers, puzzleNumber, dayDiff } from './engine.f060f8d270.js';
import { hintSteps } from './solver.2358c80726.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function longDate(key) {
  return new Date(`${key}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });
}
export function shortDate(key) {
  return new Date(`${key}T00:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric',
  });
}
export function shiftDate(key, days) {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

/** Everything that changes daily, for one UTC date. */
export function dailyInfo(pool, dateKey, epoch) {
  return {
    dateKey,
    n: puzzleNumber(dateKey, epoch),
    first: dayDiff(epoch, dateKey) >= 0,
    long: longDate(dateKey),
    short: shortDate(dateKey),
    classic: pickAnswers(pool, dateKey),
    sequence: pickAnswers(pool, `${dateKey}:sequence`),
    rescue: pickAnswers(pool, `${dateKey}:rescue`),
    chill: pickAnswers(pool, `${dateKey}:chill`),
    extreme: pickAnswers(pool, `${dateKey}:extreme`),
  };
}

const LABELS = ['Vowels and repeats', 'First letter', 'Last letter', 'Middle letter'];

function meaning(word, defs) {
  const entry = defs && defs[word];
  return entry && entry.d ? ` It means: ${esc(entry.d)}.` : '';
}

function card(word, i, defs) {
  const steps = hintSteps(word);
  const hints = steps.slice(0, -1).map((text, k) =>
    `<details><summary>Hint ${k + 1}: ${LABELS[k]}</summary><p>${esc(text)}</p></details>`).join('');
  return `<article class="hint-card"><h3>Board ${i + 1}</h3>${hints}`
    + `<details class="reveal"><summary>Reveal board ${i + 1} answer</summary><p>The word is <strong class="answer-word">${esc(word.toUpperCase())}</strong>.${meaning(word, defs)}</p></details></article>`;
}

function answerList(words) {
  return `<ol class="answer-list">${words.map((w) => `<li><strong class="answer-word">${esc(w.toUpperCase())}</strong></li>`).join('')}</ol>`;
}

/** The block inside <div id="hints-today">: today's eight cards, all answers, Sequence and Rescue. */
export function hintsHTML(info, defs) {
  return `<p id="hints-status" class="today-line"><strong>Octordle #${info.n}</strong> · ${esc(info.long)} (UTC). Every board starts hidden. Open one hint at a time.</p>`
    + `<div class="hint-grid" id="hints-grid">${info.classic.map((w, i) => card(w, i, defs)).join('')}</div>`
    + `<details class="reveal-all"><summary>Show all 8 Octordle answers for today (#${info.n})</summary>${answerList(info.classic)}</details>`
    + `<h2>Octordle Sequence hints today</h2>`
    + `<p>Today's <a href="/sequence/">Octordle Sequence</a> #${info.n} uses a different set of eight words, solved one board at a time. First letters, in order: <strong>${info.sequence.map((w) => esc(w[0].toUpperCase())).join(' · ')}</strong>.</p>`
    + `<details class="reveal-all"><summary>Show all 8 Sequence answers for today</summary>${answerList(info.sequence)}</details>`
    + `<h2>Octordle Rescue hints today</h2>`
    + `<p>Today's <a href="/rescue/">Octordle Rescue</a> #${info.n} starts with four words already played. Last letters of its eight answers, in order: <strong>${info.rescue.map((w) => esc(w[4].toUpperCase())).join(' · ')}</strong>.</p>`
    + `<details class="reveal-all"><summary>Show all 8 Rescue answers for today</summary>${answerList(info.rescue)}</details>`
    + `<h2>Octordle Chill and Extreme hints today</h2>`
    + `<p><a href="/chill/">Octordle Chill</a> #${info.n} (20 guesses) starts its words with: <strong>${info.chill.map((w) => esc(w[0].toUpperCase())).join(' · ')}</strong>. <a href="/extreme/">Octordle Extreme</a> #${info.n} (11 guesses) starts its words with: <strong>${info.extreme.map((w) => esc(w[0].toUpperCase())).join(' · ')}</strong>.</p>`
    + `<details class="reveal-all"><summary>Show all 8 Chill answers for today</summary>${answerList(info.chill)}</details>`
    + `<details class="reveal-all"><summary>Show all 8 Extreme answers for today</summary>${answerList(info.extreme)}</details>`;
}

/** Yesterday's words, for players who want to check a finished game. */
export function yesterdayHTML(info) {
  if (!info.first) return '<p>Yesterday\'s answers appear here from tomorrow.</p>';
  return `<p>Octordle #${info.n} was the puzzle for ${esc(info.long)}. Missed it? Replay it in the <a href="/archive/">Octordle archive</a>.</p>`
    + `<details class="reveal-all"><summary>Show yesterday's 8 Octordle answers (#${info.n})</summary>${answerList(info.classic)}</details>`;
}
