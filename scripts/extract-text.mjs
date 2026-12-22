// Gathers every t('…') text in the web app into one file for translators.
import { globSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../apps/web/src/', import.meta.url).pathname;
const found = new Set();
for (const file of globSync('**/*.{ts,tsx}', { cwd: root })) {
  const source = readFileSync(root + file, 'utf8');
  for (const match of source.matchAll(/\bt\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)) {
    found.add((match[1] ?? match[2]).replace(/\\(.)/g, '$1'));
  }
}
const sorted = [...found].sort((a, b) => a.localeCompare(b));
writeFileSync(`${root}locales/en.json`, `${JSON.stringify(Object.fromEntries(sorted.map((s) => [s, s])), null, 2)}\n`);
console.log(`${sorted.length} texts written to apps/web/src/locales/en.json`);
