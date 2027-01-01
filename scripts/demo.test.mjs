import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { initialState, reduce, canPublish, same, stages } from '../apps/admin/demo/model.ts';

const content = { title: '체험', description: '설명', body: '본문', tags: [], category: 'Development' };
const create = () => {
  let s = reduce(initialState(), { type: 'create' });
  const id = s.entries[0].id;
  s = reduce(s, { type: 'edit', id, patch: content });
  return { s, id };
};
const finish = s => stages.reduce(current => reduce(current, { type: 'tick' }), s);
test('모의 초안, 임시저장과 Git 저장은 공개본을 바꾸지 않는다', () => {
  let { s, id } = create();
  assert.equal(canPublish(s.entries[0]), false);
  assert.equal(reduce(s, { type: 'publish', id }), s);
  s = reduce(s, { type: 'draft', id });
  assert.ok(same(s.entries[0].draft, content));
  assert.equal(s.entries[0].git, null);
  s = reduce(s, { type: 'git', id });
  assert.equal(s.entries[0].revision, 1);
  assert.equal(s.entries[0].live, null);
  assert.ok(canPublish(s.entries[0]));
  assert.equal(reduce(s, { type: 'git', id }).entries[0].revision, 1);
});

test('저장 버전 고정, 묶음 진행 중 중복/수정 차단, 확인 뒤 공개', () => {
  let { s, id } = create();
  s = reduce(s, { type: 'git', id });
  s = reduce(s, { type: 'publish', id });
  assert.equal(reduce(s, { type: 'publish', id }), s);
  assert.equal(reduce(s, { type: 'edit', id, patch: { title: '변경' } }), s);
  assert.equal(s.entries[0].live, null);
  s = finish(s);
  assert.equal(s.job, null);
  assert.equal(s.entries[0].status, 'published');
  assert.ok(same(s.entries[0].live, content));
  assert.equal(s.history[0].revision, 1);
});

test('수정과 Git 저장 후에도 기존 공개본 유지, 재발행 및 보관', () => {
  let { s, id } = create();
  s = finish(reduce(reduce(s, { type: 'git', id }), { type: 'publish', id }));
  s = reduce(s, { type: 'edit', id, patch: { title: '새 제목' } });
  assert.equal(canPublish(s.entries[0]), false);
  s = reduce(s, { type: 'git', id });
  assert.equal(s.entries[0].live.title, content.title);
  s = finish(reduce(s, { type: 'publish', id }));
  assert.equal(s.entries[0].live.title, '새 제목');
  s = finish(reduce(s, { type: 'unpublish', id }));
  assert.equal(s.entries[0].status, 'archived');
  assert.equal(s.entries[0].live, null);
  assert.equal(s.entries[0].git.title, '새 제목');
  assert.deepEqual(reduce(s, { type: 'reset' }), initialState());
});

test('불완전한 내용 저장 거부와 Git 미저장 초안 삭제', () => {
  let s = reduce(initialState(), { type: 'create' });
  const id = s.entries[0].id;
  s = reduce(s, { type: 'git', id });
  assert.equal(s.entries[0].git, null);
  s = reduce(s, { type: 'discard', id });
  assert.equal(s.entries.length, 2);
  assert.equal(reduce(s, { type: 'discard', id: 'demo-1' }), s);
});

const root = new URL('../apps/web/dist/', import.meta.url);
const demo = new URL('admin-demo/', root);
const read = (path, directory = demo) => readFileSync(new URL(path, directory), 'utf8');
test('데모 빌드는 독립 HTML, noindex, 강제 연결 차단 및 로컬 자산만 포함한다', () => {
  const html = read('index.html');
  assert.match(html, /name="robots" content="noindex, nofollow"/);
  assert.match(html, /connect-src 'none'/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /form-action 'none'/);
  assert.match(html, /DEMO/);
  assert.doesNotMatch(html, /<script(?![^>]+src=)[^>]*>/);
  for (const [, path] of html.matchAll(/<(?:script|link)\b[^>]+(?:src|href)="([^"]+)"/g)) {
    if (path === 'data:,') continue;
    assert.match(path, /^\/admin-demo\/assets\//);
    assert.ok(read(path.slice('/admin-demo/'.length)).length);
  }
  const files = readdirSync(demo, { recursive: true }).filter(path => /\.(?:html|js|css|map)$/.test(path));
  assert.equal(files.filter(path => path.endsWith('.js')).length, 1);
  assert.ok(!files.some(path => path.endsWith('.map')));
  for (const path of files) {
    const source = read(path);
    if (path.endsWith('.js')) assert.doesNotMatch(source, /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/, path);
    assert.doesNotMatch(source, /(?:bytawan\.com|github\.io|github\.com\/jamie811|tech-blog-content|\/api\/session|\/auth\/(?:login|logout)|cloudflareaccess\.com|BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|GITHUB_TOKEN|ADMIN_AUTH_CONFIG|ADMIN_CONTENT_DB)/i, path);
  }
});
test('데모가 검색·RSS·sitemap에 포함되지 않고 About에서 연결된다', () => {
  for (const file of ['search.json', 'rss.xml', 'sitemap.xml']) assert.doesNotMatch(read(file, root), /admin-demo\/|가상 게시글/);
  assert.match(read('about/index.html', root), /href="\/admin-demo\/"/);
});
