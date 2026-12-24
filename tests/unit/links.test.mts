// Every link inside the project leads to a page that exists.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const files = (dir: string) => readdirSync(new URL(`../../${dir}`, import.meta.url), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`);
const app = files('src/app').filter((f) => /\/(page\.tsx|route\.ts)$/.test(f)).map((f) => f.replace(/^.*\/src\/app/, '').replace(/\/\([^/]+\)/g, '').replace(/\/(page\.tsx|route\.ts)$/, '') || '/');
/** "x" stands for whatever is filled in: an id fits a [name], but not a word that is written out. */
const fits = (page: string, path: string) => {
  const [a, b] = [page.split('/'), path.split('/')];
  return a.every((part, i) => (part.startsWith('[...') || part.startsWith('[[...') ? true : part.startsWith('[') ? Boolean(b[i]) : part === b[i] || b[i] === 'x')) && (a.length === b.length || a.some((part) => part.includes('[...')));
};

test('links lead somewhere', () => {
  const dead: string[] = [];
  let seen = 0;
  for (const file of files('src').filter((f) => /\.tsx?$/.test(f))) {
    for (const [, quoted] of readFileSync(file, 'utf8').matchAll(/(?:href(?:=|: )\{?|router\.push\(|router\.replace\(|redirect\()(["'`]\/[^"'`]*["'`])/g)) {
      const path = quoted.slice(1, -1).replace(/\$\{[^}]*\}/g, 'x').replace(/[?#].*$/, '').replace(/(.)\/$/, '$1');
      seen += 1;
      if (!app.some((page) => fits(page, path))) dead.push(`${file.replace(/^.*\/src\//, '')}: ${quoted}`);
    }
  }
  assert.ok(seen > 100, `only ${seen} links found`);
  assert.deepEqual(dead, []);
});
