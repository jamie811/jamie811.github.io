import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manifestSchema, publicSchemas, siteSettingsSchema, sourceSchemas, toPublicPost } from '../src/index.ts';

const post = {
  id: '20270105-example',
  slug: 'example',
  status: 'published',
  title: '예시',
  description: '가짜 글입니다.',
  categoryId: 'development',
  createdAt: '2027-01-05T03:00:00Z',
};
const accepts = (change: object) => sourceSchemas.post.safeParse({ ...post, ...change }).success;

test('필수 항목만 있어도 통과하고 선택 목록은 빈 값이 된다', () => {
  const data = sourceSchemas.post.parse(post);
  assert.deepEqual(data.references, []);
  assert.deepEqual(data.relatedPosts, []);
  assert.equal(data.featured, false);
  assert.equal(data.summary, undefined);
});

for (const key of Object.keys(post)) {
  test(`필수 항목 누락을 거부한다: ${key}`, () => {
    assert.equal(accepts({ [key]: undefined }), false);
  });
}

test('발행일처럼 정의되지 않은 항목을 거부한다', () => {
  assert.equal(accepts({ publishedAt: '2027-01-05T03:00:00Z' }), false);
  assert.equal(accepts({ author: 'Jamie' }), false);
});

test('시각은 UTC만 받고 Date와 문자열을 같은 값으로 읽는다', () => {
  assert.equal(accepts({ createdAt: '2027-01-05T12:00:00+09:00' }), false);
  assert.equal(accepts({ createdAt: '2027-01-05' }), false);
  const fromDate = sourceSchemas.post.parse({ ...post, createdAt: new Date(post.createdAt) });
  assert.equal(fromDate.createdAt, post.createdAt);
  assert.equal(accepts({ updatedAt: '2027-01-04T03:00:00Z' }), false);
});

test('slug, 이미지 경로, 주소 형식을 검사한다', () => {
  for (const slug of ['Upper', 'a b', '../x', 'a--b', '-a', '한글']) assert.equal(accepts({ slug }), false, slug);
  for (const src of ['../a.webp', '/a.webp', 'https://example.com/a.webp', 'a.svg']) {
    assert.equal(accepts({ cover: { src, alt: '설명' } }), false, src);
  }
  assert.equal(accepts({ cover: { src: './a.webp', alt: ' ' } }), false);
  for (const url of ['http://example.com', 'javascript:alert(1)', 'https://user:pw@example.com']) {
    assert.equal(accepts({ references: [{ title: '자료', url }] }), false, url);
  }
});

test('관련 글은 3개까지이며 중복과 자기 자신을 거부한다', () => {
  assert.equal(accepts({ relatedPosts: ['a', 'b', 'c'] }), true);
  assert.equal(accepts({ relatedPosts: ['a', 'b', 'c', 'd'] }), false);
  assert.equal(accepts({ relatedPosts: ['a', 'a'] }), false);
  assert.equal(accepts({ relatedPosts: [post.id] }), false);
});

test('기술 버전은 숫자로 쓰면 거부한다', () => {
  assert.equal(accepts({ technologyVersions: [{ name: 'A', version: 7.1 }] }), false);
  assert.equal(accepts({ technologyVersions: [{ name: 'A', version: '7.10' }] }), true);
});

test('프로젝트 기간의 순서를 검사한다', () => {
  const common = Object.fromEntries(Object.entries(post).filter(([key]) => key !== 'categoryId'));
  const project = { ...common, role: '개발', periodStart: '2027-02', periodEnd: '2027-01' };
  assert.equal(sourceSchemas.project.safeParse(project).success, false);
  assert.equal(sourceSchemas.project.safeParse({ ...project, periodEnd: '2027-03' }).success, true);
});

test('공개본에서 상태, 메모, 미발행 관련 글을 지운다', () => {
  const source = sourceSchemas.post.parse({ ...post, notes: '메모', relatedPosts: ['open', 'secret-draft'] });
  const result = toPublicPost(source, new Set(['open']));
  assert.deepEqual(result.relatedPosts, ['open']);
  assert.doesNotMatch(JSON.stringify(result), /status|notes|메모|secret-draft/);
  assert.equal(publicSchemas.post.safeParse(source).success, false);
});

test('manifest는 상태별 항목과 중복을 검사한다', () => {
  const live = {
    type: 'post', id: 'a', state: 'live', slug: 'a', sourceRevision: '0'.repeat(40), contentHash: '0'.repeat(64),
    firstPublishedAt: '2027-01-05T03:00:00Z', lastPublishedAt: '2027-01-05T03:00:00Z',
  };
  const withdrawn = {
    type: 'post', id: 'b', state: 'withdrawn', sourceRevision: '0'.repeat(40), firstPublishedAt: '2027-01-05T03:00:00Z',
  };
  const valid = (...items: object[]) => manifestSchema.safeParse({ schemaVersion: 1, items }).success;
  assert.equal(valid(live, withdrawn), true);
  assert.equal(valid(live, live), false);
  assert.equal(valid({ ...withdrawn, slug: 'b' }), false);
  assert.equal(valid({ ...live, slug: undefined }), false);
  assert.equal(valid({ ...live, type: 'page' }), false);
  assert.equal(valid({ ...live, lastPublishedAt: '2027-01-04T03:00:00Z' }), false);
});

test('사이트 설정의 작성자 정보를 검사한다', () => {
  const settings = { name: '블로그', description: '설명', timezone: 'Asia/Seoul', author: { name: 'Jamie', page: '/about/' } };
  assert.equal(siteSettingsSchema.safeParse(settings).success, true);
  assert.equal(siteSettingsSchema.safeParse({ ...settings, author: undefined }).success, false);
});
