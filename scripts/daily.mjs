#!/usr/bin/env node
/*
 * Daily static update. Run once a day just after midnight UTC (see .github/workflows/daily.yml).
 * Writes today's date, puzzle number, hints and answers into the static HTML, so search engines
 * and players without JavaScript see the current puzzle. Safe to run more than once a day.
 *
 *   node scripts/daily.mjs              # today (UTC)
 *   node scripts/daily.mjs 2026-12-08   # a given date, for testing
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const write = (p, s) => writeFileSync(join(ROOT, p), s);

// The renderer has a hashed name: follow the hints page script to find it.
const hintsScript = read('daily-hints/index.html').match(/\/assets\/(hints-today\.[0-9a-f]+\.js)/)[1];
const renderer = read(`assets/${hintsScript}`).match(/\.\/(daily-render\.[0-9a-f]+\.js)/)[1];
const { dailyInfo, hintsHTML, yesterdayHTML, shiftDate } = await import(join(ROOT, 'assets', renderer));
const themePage = read('theme-of-the-day/index.html');
const themes = JSON.parse(read(themePage.match(/data-themes="\/([^"]+)"/)[1]));

const hintsPage = read('daily-hints/index.html');
const attr = (name) => hintsPage.match(new RegExp(`${name}="([^"]+)"`))[1];
const epoch = attr('data-epoch');
const words = JSON.parse(read(attr('data-words')));
const defs = JSON.parse(read(attr('data-definitions')));

const dateKey = process.argv[2] || new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) throw new Error(`Bad date ${dateKey}`);
const today = dailyInfo(words.a, dateKey, epoch);
const yesterday = dailyInfo(words.a, shiftDate(dateKey, -1), epoch);
// Same rule as pickTheme in the engine: the themes take turns by puzzle number.
const theme = themes[(((today.n - 1) % themes.length) + themes.length) % themes.length];

/** Replace what sits between <!--daily:NAME--> and <!--/daily:NAME-->. */
function fill(html, name, value) {
  const re = new RegExp(`(<!--daily:${name}-->)[\\s\\S]*?(<!--/daily:${name}-->)`);
  if (!re.test(html)) throw new Error(`Marker daily:${name} not found`);
  return html.replace(re, (_, a, b) => a + value + b);
}
function setAttr(html, selectorRe, value) {
  if (!selectorRe.test(html)) throw new Error(`Pattern not found: ${selectorRe}`);
  return html.replace(selectorRe, (_, a, b) => a + value + b);
}

/* ----- daily-hints ----- */
{
  const title = `Octordle Hints Today #${today.n} (${today.short}): Clues &amp; Answers`;
  const desc = `Octordle hints #${today.n} (${today.short}): spoiler-free clues for all 8 boards, plus Sequence, Rescue, Chill and Extreme hints and yesterday's answers.`;
  let s = hintsPage;
  s = setAttr(s, /(<title>)[^<]*(<\/title>)/, title);
  s = setAttr(s, /(<meta name="description" content=")[^"]*(")/, desc);
  s = setAttr(s, /(<meta property="og:title" content=")[^"]*(")/, title);
  s = setAttr(s, /(<meta property="og:description" content=")[^"]*(")/, desc);
  s = setAttr(s, /(<meta name="twitter:title" content=")[^"]*(")/, title);
  s = setAttr(s, /(<meta name="twitter:description" content=")[^"]*(")/, desc);
  s = setAttr(s, /("dateModified":")[^"]*(")/, dateKey);
  s = setAttr(s, /(<section id="hints"[^>]*data-date=")[^"]*(")/, dateKey);
  s = fill(s, 'lede', `Get today's hints and answers for the independent daily puzzle on OctordleGame.org: Octordle #${today.n}, ${today.long}.`);
  s = fill(s, 'hints', hintsHTML(today, defs));
  s = fill(s, 'yesterday', yesterdayHTML(yesterday));
  write('daily-hints/index.html', s);
}

/* ----- homepage: today's puzzle in the meta description, modified date ----- */
/* Only this daily puzzle page's dateModified rolls over (approved exception).
   No publish date exists or changes, and no other page's dates are touched. */
{
  const desc = `Play Octordle #${today.n} free online (${today.short}): solve 8 hidden five-letter words at once in 13 guesses. New daily puzzle, plus Unlimited and hints. No login.`;
  let s = read('index.html');
  s = setAttr(s, /(<meta name="description" content=")[^"]*(")/, desc);
  s = setAttr(s, /(<meta property="og:description" content=")[^"]*(")/, desc);
  s = setAttr(s, /(<meta name="twitter:description" content=")[^"]*(")/, desc);
  s = setAttr(s, /("dateModified":")[^"]*(")/, dateKey);
  write('index.html', s);
}

/* ----- game pages: the date and number in the static label ----- */
const games = [
  ['index.html', `Octordle #${today.n} · ${today.long} · 8 boards, 13 guesses`],
  ['sequence/index.html', `Sequence #${today.n} · ${today.long} · one board at a time, 15 guesses`],
  ['rescue/index.html', `Rescue #${today.n} · ${today.long} · 4 starter words, 9 guesses`],
  ['chill/index.html', `Chill #${today.n} · ${today.long} · 8 boards, 20 guesses`],
  ['extreme/index.html', `Extreme #${today.n} · ${today.long} · 8 boards, only 11 guesses`],
  ['6-letter-octordle/index.html', `6 Letter Octordle #${today.n} · ${today.long} · 8 six-letter words, 13 guesses`],
  ['4-letter-octordle/index.html', `4 Letter Octordle #${today.n} · ${today.long} · 8 four-letter words, 13 guesses`],
  ['blitz/index.html', `Blitz #${today.n} · ${today.long} · 8 boards, 13 guesses, 5 minutes`],
  ['marathon/index.html', `Marathon #${today.n} · ${today.long} · 3 stages of 8 boards`],
  ['sequence-hard/index.html', `Sequence Hard #${today.n} · ${today.long} · one board at a time, 15 guesses, clues must be used`],
  ['hard/index.html', `Hard #${today.n} · ${today.long} · 8 boards, 13 guesses, clues must be used`],
  ['theme-of-the-day/index.html', `Theme #${today.n} · ${today.long} · Today's theme: ${theme.name}`],
];
for (const [file, label] of games) {
  let s = read(file);
  s = setAttr(s, /(<p class="sub" id="puzzle-label">)[^<]*(<\/p>)/, label);
  if (s.includes('<!--daily:today-->')) {
    s = fill(s, 'today', `Today's puzzle is <strong>#${today.n}</strong> for ${today.long}. It resets at midnight UTC.`);
  }
  if (s.includes('<!--daily:theme-->')) {
    s = fill(s, 'theme', `Today's theme is <strong>${theme.name}</strong>: ${theme.about.toLowerCase()}.`);
  }
  write(file, s);
}

/* ----- language pages: today's number and date in the page's own language ----- */
// Each page carries its own "puzzleLabel" string in its i18n block, so no translations live here.
const langDirs = readdirSync(ROOT).filter((d) => /^[a-z]{2}$/.test(d) && existsSync(join(ROOT, d, 'index.html')));
for (const dir of langDirs) {
  const file = `${dir}/index.html`;
  let s = read(file);
  const cfg = JSON.parse(s.match(/<script type="application\/json" id="i18n">([\s\S]*?)<\/script>/)[1]);
  const lang = (s.match(/<html lang="([^"]+)"/) || [])[1] || cfg.lang;
  let date;
  try { date = new Date(`${dateKey}T00:00:00Z`).toLocaleDateString(lang, { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' }); }
  catch { date = dateKey; }
  const label = cfg.strings.puzzleLabel.replace('{n}', today.n).replace('{total}', 8).replace('{guesses}', 13);
  s = setAttr(s, /(<p class="sub" id="puzzle-label">)[^<]*(<\/p>)/, `${label} ${date}`);
  write(file, s);
}

/* ----- sitemap: pages that change every day ----- */
{
  let s = read('sitemap.xml');
  for (const path of ['', 'daily-hints/', 'sequence/', 'rescue/', 'chill/', 'extreme/', '6-letter-octordle/', '4-letter-octordle/', 'blitz/', 'marathon/', 'theme-of-the-day/', 'hard/', 'sequence-hard/', 'archive/', ...langDirs.map((d) => `${d}/`)]) {
    const loc = `<loc>https://octordlegame.org/${path}</loc><lastmod>`;
    s = s.replace(new RegExp(`(${loc.replace(/[.?/]/g, '\\$&')})\\d{4}-\\d{2}-\\d{2}`), `$1${dateKey}`);
  }
  write('sitemap.xml', s);
}

console.log(`Updated static pages for Octordle #${today.n} (${dateKey}).`);
