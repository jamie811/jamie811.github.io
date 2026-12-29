import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const dist = new URL('../apps/web/dist/', import.meta.url);
const html = readFileSync(new URL('index.html', dist), 'utf8');

test('static Korean home page and non-indexing test environment', () => {
  assert.match(html, /<html lang="ko"/);
  assert.match(html, /무언가를 알아버렸다/);
  assert.match(html, /name="robots" content="noindex, nofollow"/);
});

test('React island was rendered with a hydration entry point', () => {
  assert.match(html, /<astro-island\b/);
  assert.match(html, /React 동작 확인/);
  assert.match(html, /클릭 횟수:/);
});

test('Tailwind generated CSS contains the test utility', () => {
  const files = readdirSync(new URL('_astro/', dist)).filter((name) => name.endsWith('.css'));
  const css = files.map((name) => readFileSync(new URL('_astro/' + name, dist), 'utf8')).join('\n');
  assert.match(css, /\.max-w-3xl\s*\{/);
});

test('release marker matches source commit and does not reveal private data', () => {
  const data = JSON.parse(readFileSync(new URL('release.json', dist), 'utf8'));
  assert.deepEqual(data, {
    schemaVersion: 1,
    commit: process.env.BUILD_COMMIT ?? process.env.GITHUB_SHA ?? 'local',
  });
});

test('logo and icons are published', () => {
  assert.match(html, /<h1[^>]*><img [^>]*alt="무언가를 알아버렸다"/);
  assert.match(html, /rel="icon" href="\/favicon\.svg"/);
  for (const name of ['favicon.svg', 'apple-touch-icon.png']) assert.ok(readFileSync(new URL(name, dist)).length > 0);
});
