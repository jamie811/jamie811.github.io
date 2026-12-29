import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { siteConfig } from '../apps/web/site.config.mjs';

const dist = new URL('../apps/web/dist/', import.meta.url);
const read = (path) => readFileSync(new URL(path, dist), 'utf8');
const pages = readdirSync(dist, { recursive: true })
  .map((path) => path.replaceAll('\\', '/'))
  .filter((path) => path.endsWith('.html'))
  .map((path) => [path, read(path)]);

test('다섯 메뉴와 상세 페이지가 모두 만들어진다', () => {
  const paths = pages.map(([path]) => path);
  for (const path of ['index.html', 'blog/index.html', 'projects/index.html', 'about/index.html', 'search/index.html']) {
    assert.ok(paths.includes(path), path);
  }
  assert.ok(paths.some((path) => /^blog\/[^/]+\/index\.html$/.test(path)));
  assert.ok(paths.some((path) => /^projects\/[^/]+\/index\.html$/.test(path)));
});

test('모든 페이지에 언어, 제목, 설명, h1 하나, 검색 설정이 있다', () => {
  for (const [path, html] of pages) {
    assert.match(html, /<html lang="ko"/, path);
    assert.match(html, /<title>[^<]*해 뜰 때까지<\/title>/, path);
    assert.match(html, /<meta name="description" content="[^"]+"/, path);
    assert.equal(html.match(/<h1[\s>]/g)?.length, 1, path);
    assert.equal(/name="robots" content="noindex, nofollow"/.test(html), siteConfig.noindex, path);
  }
});

test('제목 단계가 건너뛰지 않는다', () => {
  for (const [path, html] of pages) {
    const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map(([, level]) => Number(level));
    levels.forEach((level, index) => assert.ok(index === 0 || level <= levels[index - 1] + 1, `${path}: ${levels}`));
  }
});

test('사이트 안의 링크가 모두 실제 페이지로 이어진다', () => {
  const files = new Set(readdirSync(dist, { recursive: true }).map((path) => `/${path.replaceAll('\\', '/')}`));
  for (const [path, html] of pages) {
    for (const [, href] of html.matchAll(/<a\s[^>]*href="(\/[^"]*)"/g)) {
      const target = href.split(/[?#]/)[0];
      assert.ok(files.has(target.endsWith('/') ? `${target}index.html` : target), `${path} → ${href}`);
    }
  }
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

test('로고 아이콘이 배포된다', () => {
  for (const name of ['favicon.svg', 'apple-touch-icon.png']) assert.ok(readFileSync(new URL(name, dist)).length > 0);
});

test('배포 표식은 commit만 담는다', () => {
  assert.deepEqual(JSON.parse(read('release.json')), {
    schemaVersion: 1,
    commit: process.env.BUILD_COMMIT ?? process.env.GITHUB_SHA ?? 'local',
  });
});

test('검색 자료에는 공개된 글만 글자로 담긴다', () => {
  const items = JSON.parse(read('search.json'));
  const posts = pages.map(([path]) => path).filter((path) => /^blog\/[^/]+\/index\.html$/.test(path));
  assert.deepEqual(items.map(({ url }) => `${url.slice(1)}index.html`).sort(), posts.sort());
  for (const item of items) {
    assert.deepEqual(Object.keys(item).sort(), ['body', 'date', 'description', 'labels', 'title', 'url']);
    assert.ok(item.body.length > 0 && !/<\/?(?:p|h\d|span|pre|code|table)\b/.test(item.body), item.url);
  }
});
