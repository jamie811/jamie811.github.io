import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { siteConfig } from '../apps/web/site.config.mjs';

const dist = new URL('../apps/web/dist/', import.meta.url);
const read = (path) => readFileSync(new URL(path, dist), 'utf8');
const allFiles = new Set(readdirSync(dist, { recursive: true }).map((path) => `/${path.replaceAll('\\', '/')}`));
const isMoved = (html) => html.includes('http-equiv="refresh"');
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
    assert.equal(/name="robots" content="noindex, nofollow"/.test(html), siteConfig.noindex || path === '404.html', path);
  }
});

test('제목 단계가 건너뛰지 않는다', () => {
  for (const [path, html] of pages) {
    const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map(([, level]) => Number(level));
    levels.forEach((level, index) => assert.ok(index === 0 || level <= levels[index - 1] + 1, `${path}: ${levels}`));
  }
});

test('사이트 안의 링크가 모두 실제 페이지로 이어진다', () => {
  const files = allFiles;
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
  const posts = pages.filter(([, html]) => !isMoved(html)).map(([path]) => path).filter((path) => /^blog\/[^/]+\/index\.html$/.test(path));
  assert.deepEqual(items.map(({ url }) => `${url.slice(1)}index.html`).sort(), posts.sort());
  for (const item of items) {
    assert.deepEqual(Object.keys(item).sort(), ['body', 'date', 'description', 'labels', 'title', 'url']);
    assert.ok(item.body.length > 0 && !/<\/?(?:p|h\d|span|pre|code|table)\b/.test(item.body), item.url);
  }
});

test('이미지, 스타일, 아이콘 파일과 페이지 안 이동 위치가 모두 있다', () => {
  for (const [path, html] of pages) {
    const srcset = [...html.matchAll(/\ssrcset="([^"]+)"/g)].flatMap(([, value]) => value.split(',').map((part) => part.trim().split(' ')[0]));
    const linked = [...html.matchAll(/<(?:img|script|link)\s[^>]*?(?:src|href)="(\/[^"]*)"/g)].map(([, value]) => value);
    for (const file of [...srcset, ...linked]) assert.ok(allFiles.has(file), `${path} → ${file}`);
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) {
      assert.ok(html.includes(`id="${decodeURIComponent(id)}"`), `${path} → #${id}`);
    }
  }
});

test('페이지마다 다른 제목, 대표 주소, 공유 정보가 있다', () => {
  const normal = pages.filter(([path, html]) => path !== '404.html' && !isMoved(html));
  const titles = normal.map(([, html]) => /<title>([^<]*)</.exec(html)?.[1]);
  assert.equal(new Set(titles).size, titles.length);
  for (const [path, html] of normal) {
    const url = new URL(path.replace(/index\.html$/, ''), siteConfig.url).href;
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), path);
    const image = /property="og:image" content="([^"]+)"/.exec(html)?.[1] ?? '';
    assert.ok(image.startsWith(siteConfig.url) && allFiles.has(new URL(image).pathname), path);
    for (const name of ['type', 'title', 'description', 'url', 'image:alt']) assert.ok(html.includes(`property="og:${name}" content="`), `${path} ${name}`);
  }
});

test('JSON-LD가 올바르고 화면 내용과 같다', () => {
  const data = (path) => [...read(path).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(([, json]) => JSON.parse(json));
  const types = (path) => data(path).map((item) => item['@type']);
  assert.deepEqual(types('index.html'), ['WebSite']);
  assert.deepEqual(types('about/index.html'), ['ProfilePage']);
  assert.deepEqual(types('projects/sample-project/index.html'), ['BreadcrumbList']);
  const [post, path] = data('blog/sample-full/index.html');
  assert.deepEqual([post['@type'], path['@type']], ['BlogPosting', 'BreadcrumbList']);
  const html = read('blog/sample-full/index.html').split('<body')[1];
  for (const text of [post.headline, post.description, post.author.name, ...post.keywords]) assert.ok(html.includes(text), text);
  const about = read('about/index.html');
  for (const url of post.author.sameAs) assert.ok(about.includes(`href="${url}"`), url);
  for (const { item } of path.itemListElement) assert.ok(item.startsWith(siteConfig.url), item);
});

test('sitemap과 RSS에는 공개 페이지만 있고 날짜는 콘텐츠를 따른다', () => {
  const sitemap = read('sitemap.xml');
  const urls = [...sitemap.matchAll(/<loc>([^<]+)</g)].map(([, url]) => url);
  const expected = pages
    .filter(([path, html]) => !['404.html', 'search/index.html'].includes(path) && !isMoved(html))
    .map(([path]) => new URL(path.replace(/index\.html$/, ''), siteConfig.url).href);
  assert.deepEqual(urls.sort(), expected.sort());
  const modified = /property="article:modified_time" content="([^"]+)"/.exec(read('blog/sample-full/index.html'))?.[1];
  assert.ok(sitemap.includes(`/blog/sample-full/</loc><lastmod>${modified}</lastmod>`));
  const feed = [...read('rss.xml').matchAll(/<guid[^>]*>([^<]+)</g)].map(([, url]) => url);
  assert.deepEqual(feed.sort(), urls.filter((url) => /\/blog\/[^/]+\/$/.test(url)));
});

test('이전 주소는 새 주소로 이동하고 대표 주소도 새 주소다', () => {
  const html = read('blog/sample-old/index.html');
  assert.ok(html.includes('content="0;url=/blog/sample-full/"'));
  assert.ok(html.includes(`<link rel="canonical" href="${new URL('/blog/sample-full/', siteConfig.url).href}">`));
});
