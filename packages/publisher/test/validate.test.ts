import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { contentHash, validateContent } from '../src/index.ts';

const publicContent = fileURLToPath(new URL('../../../apps/web/test/fixtures/content', import.meta.url));
const webp = await readFile(join(publicContent, 'posts/sample-full/cover.webp'));

const front = (id: string, extra = '', status = 'published') => `---
id: ${id}
slug: ${id}
status: ${status}
title: "[가짜] ${id}"
description: 시험용 가짜 글입니다.
summary: 시험용 요약입니다.
categoryId: development
createdAt: 2027-01-05T03:00:00Z
${extra}---
`;

const base: Record<string, string | Uint8Array> = {
  'taxonomy/categories.yml': 'categories:\n  - id: development\n    name: Development\n',
  'taxonomy/tags.yml': 'tags:\n  - id: tip\n    name: Tip\n',
  'settings/site.yml':
    'name: 시험\ndescription: 시험\ntimezone: Asia/Seoul\nauthor:\n  name: Jamie\n  page: /about/\n',
  'posts/first/index.md': `${front('first', 'tagIds: [tip]\ncover:\n  src: ./cover.webp\n  alt: 표지\n')}\n본문\n`,
  'posts/first/cover.webp': webp,
};

const temporary = async (t: TestContext) => {
  const root = await mkdtemp(join(tmpdir(), 'content-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
};

const check = async (t: TestContext, changes: Record<string, string | Uint8Array | null> = {}) => {
  const root = await temporary(t);
  for (const [path, data] of Object.entries({ ...base, ...changes })) {
    if (data === null) continue;
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), data);
  }
  return validateContent(root, 'source');
};

const only = (problems: { file: string; message: string }[], file: string, pattern: RegExp) => {
  assert.equal(problems.length, 1, JSON.stringify(problems));
  assert.equal(problems[0]?.file, file);
  assert.match(problems[0]?.message ?? '', pattern);
};

const second = 'posts/second/index.md';

test('정상 콘텐츠는 오류와 경고가 없다', async (t) => {
  assert.deepEqual(await check(t), { errors: [], warnings: [], counts: { posts: 1, projects: 0, pages: 0 } });
});

const failures: [name: string, content: string, pattern: RegExp][] = [
  ['필수 항목 누락', front('second').replace(/title:.*\n/, ''), /title: 필수 항목입니다/],
  ['발행일 직접 입력', front('second', 'publishedAt: 2027-01-05T03:00:00Z\n'), /publishedAt.*manifest/],
  ['중복 slug', front('second').replace('slug: second', 'slug: first'), /이미 쓰이는 slug/],
  ['이전 slug와 충돌', front('second', 'previousSlugs: [first]\n'), /이미 쓰이는 slug/],
  ['없는 카테고리', front('second').replace('categoryId: development', 'categoryId: none'), /없는 카테고리/],
  ['없는 태그', front('second', 'tagIds: [none]\n'), /없는 태그/],
  ['없는 관련 글', front('second', 'relatedPosts: [none]\n'), /없는 관련 글/],
  ['폴더와 다른 id', front('other').replace('slug: other', 'slug: second'), /폴더 이름과 다릅니다/],
  ['표지 파일 누락', front('second', 'cover:\n  src: ./none.webp\n  alt: 표지\n'), /이미지 파일이 없습니다/],
  ['표지 대체 텍스트 누락', front('second', 'cover:\n  src: ./none.webp\n'), /cover\.alt: 필수 항목입니다/],
  ['본문 이미지 누락', `${front('second')}![설명](./none.webp)`, /이미지 파일이 없습니다/],
  ['정의가 없는 참조 이미지', `${front('second')}![설명][none]\n\n[none]: ./none.webp`, /이미지 파일이 없습니다/],
  ['외부 이미지', `${front('second')}![설명](https://example.com/a.webp)`, /같은 폴더의 이미지만/],
  ['HTML 태그', `${front('second')}<script>alert(1)</script>`, /HTML 태그/],
  ['frontmatter 없음', '본문만 있음', /frontmatter/],
  ['잘못된 YAML', '---\nid: [\n---\n', /frontmatter를 읽을 수 없습니다/],
  ['비밀값', `${front('second')}gh${'p_'}${'a'.repeat(36)}`, /비밀값.*GitHub 토큰/],
];
for (const [name, content, pattern] of failures) {
  test(`오류를 찾는다: ${name}`, async (t) => {
    const { errors } = await check(t, { [second]: content });
    only(errors, second, pattern);
  });
}

test('본문 이미지의 대체 텍스트 누락을 찾는다', async (t) => {
  const { errors } = await check(t, { [second]: `${front('second')}![](./a.webp)`, 'posts/second/a.webp': webp });
  only(errors, second, /대체 텍스트가 없습니다/);
});

test('비밀값 자체는 결과에 남기지 않는다', async (t) => {
  const secret = `gh${'p_'}${'b'.repeat(36)}`;
  assert.doesNotMatch(JSON.stringify(await check(t, { [second]: `${front('second')}${secret}` })), new RegExp(secret));
});

test('코드 블록 안의 HTML과 이미지는 검사하지 않는다', async (t) => {
  const body = '```html\n<script></script>\n![](https://example.com/a.png)\n```\n\n`<div>`\n';
  assert.deepEqual((await check(t, { [second]: front('second') + body })).errors, []);
});

test('확장자를 속인 이미지와 허용하지 않은 파일을 거부한다', async (t) => {
  only((await check(t, { 'posts/first/cover.webp': '이미지 아님' })).errors, 'posts/first/cover.webp', /실제 이미지 형식/);
  only((await check(t, { 'posts/first/run.sh': 'echo' })).errors, 'posts/first/run.sh', /파일만 둘 수 있습니다/);
  only((await check(t, { 'posts/loose.md': 'x' })).errors, 'posts/loose.md', /폴더를 만들어야/);
  only((await check(t, { 'pages/other/index.md': 'x' })).errors, 'pages/other', /정의되지 않은 페이지/);
});

test('심볼릭 링크를 거부한다', async (t) => {
  const root = await temporary(t);
  for (const [path, data] of Object.entries(base)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), data);
  }
  await symlink('/etc/hostname', join(root, 'posts/first/link.webp'));
  only((await validateContent(root, 'source')).errors, 'posts/first/link.webp', /파일만 둘 수 있습니다/);
});

test('분류와 설정 파일이 없으면 오류로 알린다', async (t) => {
  only((await check(t, { 'taxonomy/tags.yml': null })).errors, 'taxonomy/tags.yml', /파일이 없습니다/);
});

test('요약이 없는 발행 글은 경고하고 초안은 경고하지 않는다', async (t) => {
  const withoutSummary = (status: string) => front('second', '', status).replace(/summary:.*\n/, '');
  const published = await check(t, { [second]: withoutSummary('published') });
  assert.deepEqual(published.errors, []);
  only(published.warnings, second, /핵심 요약/);
  assert.deepEqual((await check(t, { [second]: withoutSummary('draft') })).warnings, []);
});

test('초안을 관련 글로 연결해도 원본에서는 정상이다', async (t) => {
  const { errors } = await check(t, {
    [second]: front('second', 'relatedPosts: [third]\n'),
    'posts/third/index.md': front('third', '', 'draft'),
  });
  assert.deepEqual(errors, []);
});

test('공개 콘텐츠가 manifest와 다르면 거부한다', async (t) => {
  const root = await temporary(t);
  await cp(publicContent, root, { recursive: true });
  assert.deepEqual((await validateContent(root, 'public')).errors, []);

  await writeFile(join(root, 'settings/site.yml'), `${await readFile(join(root, 'settings/site.yml'), 'utf8')}# 변경\n`);
  only((await validateContent(root, 'public')).errors, 'manifest.json', /해시가 다릅니다: settings\/site/);

  await cp(publicContent, root, { recursive: true });
  await rm(join(root, 'projects/sample-project'), { recursive: true });
  only((await validateContent(root, 'public')).errors, 'manifest.json', /공개 파일이 없습니다: project/);
});

test('공개 콘텐츠에 원본 전용 항목이 있으면 거부한다', async (t) => {
  const root = await temporary(t);
  await cp(publicContent, root, { recursive: true });
  const file = join(root, 'posts/sample-minimal/index.md');
  await writeFile(file, (await readFile(file, 'utf8')).replace('---\n', '---\nstatus: draft\n'));
  const { errors } = await validateContent(root, 'public');
  assert.ok(errors.some(({ message }) => /status: 정의되지 않은 항목/.test(message)), JSON.stringify(errors));
});

test('해시는 파일 순서와 관계없고 이름과 내용에 따라 달라진다', () => {
  const [a, b] = [Buffer.from('a'), Buffer.from('b')];
  assert.equal(contentHash(new Map([['1', a], ['2', b]])), contentHash(new Map([['2', b], ['1', a]])));
  assert.notEqual(contentHash(new Map([['1', a], ['2', b]])), contentHash(new Map([['1', b], ['2', a]])));
});
