import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const listed = new Set([...read('sw.js').split('];')[0].matchAll(/"(\/[^"]*)"/g)].map(match => match[1]));

test('every page, script, style and referenced asset is available offline', () => {
  const pages = ['index.html', 'admin.html', 'household.html'];
  const sources = readdirSync(new URL('src', root)).map(name => 'src/' + name);
  const assets = [...pages, ...sources].flatMap(path => [...read(path).matchAll(/(?:\.\.)?(\/assets\/[\w.-]+\.\w+)/g)].map(match => match[1]));
  const needed = ['/', '/admin', '/household', ...pages.map(path => '/' + path), ...sources.map(path => '/' + path), ...assets];
  assert.deepEqual([...new Set(needed)].filter(path => !listed.has(path)), []);
});

test('the offline list names only files that exist, because one missing file cancels the install', () => {
  const routes = ['/', '/admin', '/household'];
  assert.deepEqual([...listed].filter(path => !routes.includes(path) && !existsSync(new URL('.' + path, root))), []);
});
