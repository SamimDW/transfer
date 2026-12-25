// Run this file directly with --update when publishing changed static files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const dir = new URL('../web/', import.meta.url);
const path = new URL('offline.js', dir);
const worker = readFileSync(path, 'utf8');
const files = JSON.parse(
  worker
    .match(/const files = (\[[^;]+\]);/)[1]
    .replaceAll("'", '"')
    .replace(/,\s*\]/g, ']'),
);
const digest = createHash('sha256');
for (const file of files)
  digest.update(readFileSync(new URL(file === './' ? 'index.html' : file, dir)));
const revision = digest.digest('hex').slice(0, 16);
const updated = worker.replace(/prefix \+ '[a-f0-9]+';/, "prefix + '" + revision + "';");
if (process.argv.includes('--update')) writeFileSync(path, updated);
test('the offline release matches its static files and includes all client modules', () => {
  assert.equal(
    readFileSync(path, 'utf8'),
    updated,
    'Run this test file directly with --update to refresh the offline cache version.',
  );
  const required = readdirSync(dir).filter((f) => /\.(mjs|json|css|wasm|woff2|bin|png)$/.test(f));
  for (const file of ['./', 'mark.svg', 'icons.svg', ...required])
    assert.ok(files.includes(file), file);
  assert.ok(files.every((f) => !f.includes('..') && !f.includes(':') && !f.startsWith('/')));
});
