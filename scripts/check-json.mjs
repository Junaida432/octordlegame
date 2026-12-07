// Checks that every JSON block in the site's HTML parses: the JSON-LD that
// search engines read and the i18n strings the game reads. One stray quote
// makes a whole block unreadable, and nothing in the browser shows it.
// Usage: node scripts/check-json.mjs   (exits 1 if any block fails)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['.git', 'node_modules', '.github']);

function* htmlFiles(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* htmlFiles(p);
    else if (name.endsWith('.html')) yield p;
  }
}

const BLOCK = /<script type="application\/(?:ld\+)?json"[^>]*>([\s\S]*?)<\/script>/g;
let files = 0, blocks = 0, bad = 0;
for (const file of htmlFiles(ROOT)) {
  files++;
  for (const [, body] of readFileSync(file, 'utf8').matchAll(BLOCK)) {
    blocks++;
    try { JSON.parse(body); }
    catch (e) { bad++; console.error(`${relative(ROOT, file)}: ${e.message}`); }
  }
}
console.log(`${blocks} JSON blocks in ${files} HTML files, ${bad} broken.`);
process.exit(bad ? 1 : 0);
