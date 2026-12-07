#!/usr/bin/env node
/*
 * The opening-word test behind /best-starting-words/ and opening-test-results.csv.
 * Plays N random daily-style puzzles (8 different answers from the site's 894-word answer list)
 * with the same seeded random numbers for every opener, so all openers face the same puzzles.
 * After the opening words, a simple solver plays on: it finishes any board with one candidate
 * left, otherwise it picks, from the candidates of the two boards closest to solved, the guess that
 * leaves the fewest expected candidates across all open boards. A game is won when all eight
 * boards are solved within 13 guesses.
 *
 *   node best-starting-words/opening-test.mjs 10000 trace crane grind+place+shout
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const engineFile = readdirSync(join(ROOT, 'assets')).find((f) => /^engine\.[0-9a-f]{10}\.js$/.test(f));
const { scoreGuess } = await import(join(ROOT, 'assets', engineFile));
const data = JSON.parse(readFileSync(join(ROOT, 'assets', 'words.cab0b546b9.json'), 'utf8'));
const A = data.a, valid = new Set([...data.a, ...data.e]);
const C = { hit:'g', near:'y', miss:'b' };
const memo = new Map();
const pat = (g,w) => { const k=g+w; let p=memo.get(k); if(p===undefined){p=scoreGuess(g,w).map(m=>C[m]).join('');memo.set(k,p);} return p; };
// seeded rng
let seed = 12345; const rnd = () => (seed = (seed*1103515245+12345) & 0x7fffffff) / 0x7fffffff;
const N = +process.argv[2] || 10000;
const games = Array.from({length:N}, () => { const s=new Set(); while(s.size<8) s.add(A[Math.floor(rnd()*A.length)]); return [...s]; });
function expScore(g, boards){ let t=0; for(const c of boards){ const m=new Map(); for(const w of c){const p=pat(g,w); m.set(p,(m.get(p)||0)+1);} let q=0; for(const n of m.values()) q+=n*n; t+=q/c.length;} return t; }
function play(answers, opener){
  let cands = answers.map(()=>A.slice()); const solved = answers.map(()=>false); let n=0;
  const apply = g => { n++; answers.forEach((a,b)=>{ if(solved[b]) return; if(g===a){solved[b]=true; return;} const p=pat(g,a); cands[b]=cands[b].filter(w=>pat(g,w)===p); }); };
  for(const g of opener){ if(solved.every(x=>x)) break; apply(g); }
  while(!solved.every(x=>x) && n<13){
    const open = cands.map((c,b)=>({c,b})).filter(x=>!solved[x.b]);
    const one = open.find(x=>x.c.length===1);
    if(one){ apply(one.c[0]); continue; }
    open.sort((x,y)=>x.c.length-y.c.length);
    const pool = [...new Set([...open[0].c, ...(open[1]?open[1].c:[])])].slice(0,60);
    const bs = open.map(x=>x.c);
    let best=pool[0], bv=Infinity; for(const g of pool){ const v=expScore(g,bs)-(1); if(v<bv){bv=v;best=g;} }
    apply(best);
  }
  return { won: solved.every(x=>x), guesses: n, solved: solved.filter(x=>x).length };
}
const sets = process.argv.slice(3).map(s=>s.split('+'));
for(const set of sets){
  for(const w of set) if(!valid.has(w)) { console.log('INVALID', w); }
  let won=0,g=0,sv=0;
  for(const ans of games){ const r=play(ans,set); if(r.won){won++; g+=r.guesses;} sv+=r.solved; }
  console.log(JSON.stringify({set:set.join(' '), winRate:(won/N*100).toFixed(1), avgGuessesWhenWon:(g/won).toFixed(2), avgBoardsSolved:(sv/N).toFixed(2)}));
}
