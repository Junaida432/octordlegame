/*
 * Helpers for the Word Finder and the Daily Hints page. No DOM in this file,
 * so every rule here is covered by test/solver.test.mjs.
 */
import { WORD_LENGTH } from './engine.ca60b7d351.js';

const VOWELS = 'aeiou';

/** Keep only a-z, lowercase, no repeats, in the order typed. */
export function cleanLetters(text) {
  const seen = new Set();
  for (const ch of String(text).toLowerCase()) if (ch >= 'a' && ch <= 'z') seen.add(ch);
  return [...seen].join('');
}

/**
 * Turn what the player typed into rules a word must satisfy.
 *   greens[i]  : letter that must sit at position i (or '')
 *   yellows[i] : letters the word contains, but not at position i
 *   grays      : letters the board has ruled out
 * A gray letter that is also green or yellow is ignored. That happens when a guess
 * repeats a letter the word only has once, and it must not rule the letter out.
 */
export function buildRules({ greens = [], yellows = [], grays = '' }) {
  const green = Array.from({ length: WORD_LENGTH }, (_, i) => cleanLetters(greens[i] || '').slice(0, 1));
  const yellow = Array.from({ length: WORD_LENGTH }, (_, i) => cleanLetters(yellows[i] || ''));
  const known = new Set([...green.join(''), ...yellow.join('')]);
  const excluded = [...cleanLetters(grays)].filter((ch) => !known.has(ch));
  return { green, yellow, mustHave: [...known], excluded };
}

export function hasRules(rules) {
  return rules.mustHave.length > 0 || rules.excluded.length > 0;
}

export function matches(word, rules) {
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (rules.green[i] && word[i] !== rules.green[i]) return false;
    for (const ch of rules.yellow[i]) if (word[i] === ch) return false;
  }
  for (const ch of rules.mustHave) if (!word.includes(ch)) return false;
  for (const ch of rules.excluded) if (word.includes(ch)) return false;
  return true;
}

export function findWords(words, rules) {
  return words.filter((w) => matches(w, rules));
}

/** Spoiler-controlled clues for one answer, mildest first. The last step is the word itself. */
export function hintSteps(word) {
  const vowels = [...word].filter((ch) => VOWELS.includes(ch)).length;
  const repeats = new Set(word).size < WORD_LENGTH;
  const up = (ch) => ch.toUpperCase();
  return [
    `It has ${vowels} vowel${vowels === 1 ? '' : 's'} (A, E, I, O, U). ${repeats ? 'At least one letter appears twice.' : 'All five letters are different.'}`,
    `It starts with ${up(word[0])}.`,
    `It ends with ${up(word[WORD_LENGTH - 1])}.`,
    `The middle letter is ${up(word[2])}.`,
    word.toUpperCase(),
  ];
}
