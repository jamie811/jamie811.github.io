import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { siteConfig } from '../apps/web/site.config.mjs';

/** 실제 글에 없는 경우(항목을 모두 채운 글, 필수 항목만 있는 글, 주소를 바꾼 글)를 가짜 콘텐츠로 확인한다. */
const web = fileURLToPath(new URL('../apps/web/', import.meta.url));
const dist = new URL('../apps/web/dist-fixture/', import.meta.url);
const read = (path) => readFileSync(new URL(path, dist), 'utf8');
const run = (args, cwd, env) => {
  // 시험 안에서 다시 시험을 실행하므로 실행기의 표식을 넘기지 않는다.
  const base = { ...process.env };
  delete base.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, args, { cwd, env: { ...base, ...env }, encoding: 'utf8' });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
};

before(() => {
  const astro = join(dirname(createRequire(join(web, 'package.json')).resolve('astro/package.json')), 'bin/astro.mjs');
  run([astro, 'build'], web, { CONTENT_DIR: join(web, 'test/fixtures/content').replaceAll('\\', '/') });
});

test('가짜 콘텐츠로 만든 사이트도 공통 검사를 통과한다', () => {
  run(['--test', fileURLToPath(new URL('smoke.test.mjs', import.meta.url))], web, { SMOKE_DIST: dist.href });
  read('projects/sample-project/index.html');
});

test('JavaScript 없이도 글 본문, 작성자, 날짜, 출처가 있다', () => {
  const html = read('blog/sample-full/index.html').replace(/<script[\s\S]*?<\/script>/g, '');
  for (const text of ['Tawan', '핵심 요약', '사용한 기술과 버전', '참고 자료', '한국어 본문의 줄 길이']) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, /<time datetime="\d{4}-\d{2}-\d{2}"/);
});

test('선택 항목이 없으면 빈 영역을 만들지 않는다', () => {
  const html = read('blog/sample-minimal/index.html');
  for (const text of ['핵심 요약', '사용한 기술과 버전', '참고 자료', '>목차<']) assert.ok(!html.includes(text), text);
});

test('이전 주소는 새 주소로 이동하고 대표 주소도 새 주소다', () => {
  const html = read('blog/sample-old/index.html');
  assert.ok(html.includes('content="0;url=/blog/sample-full/"'));
  assert.ok(html.includes(`<link rel="canonical" href="${new URL('/blog/sample-full/', siteConfig.url).href}">`));
});

test('sitemap의 수정일은 글의 수정일과 같다', () => {
  const modified = /property="article:modified_time" content="([^"]+)"/.exec(read('blog/sample-full/index.html'))?.[1];
  assert.ok(modified && read('sitemap.xml').includes(`/blog/sample-full/</loc><lastmod>${modified}</lastmod>`));
});
