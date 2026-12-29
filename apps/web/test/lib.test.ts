import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyFilter, filterUrl, readFilter } from '../src/lib/blog-filter.ts';
import { formatPeriod, koreanDate, shortDate } from '../src/lib/dates.ts';
import { pickRelated } from '../src/lib/related.ts';
import { formatRemaining, nextSunrise, sunAltitude } from '../src/lib/sun.ts';

test('주소의 조건을 읽고 잘못된 페이지는 1로 본다', () => {
  assert.deepEqual(readFilter('?category=a&tag=b&page=2'), { category: 'a', tag: 'b', page: 2 });
  for (const page of ['0', '-1', '1.5', 'x', '1e99']) assert.equal(readFilter(`?page=${page}`).page, 1, page);
  assert.equal(readFilter('?category=').category, undefined);
});

test('빈 조건과 첫 페이지는 주소에 남기지 않는다', () => {
  assert.equal(filterUrl('/blog/', { page: 1 }), '/blog/');
  assert.equal(filterUrl('/blog/', { category: 'a', tag: 'b', page: 3 }), '/blog/?category=a&tag=b&page=3');
});

test('카테고리와 태그를 함께 적용하고 페이지를 나눈다', () => {
  const items = Array.from({ length: 25 }, (_, index) => ({
    category: index % 2 ? 'odd' : 'even',
    tags: index < 4 ? ['new'] : [],
  }));
  const all = { category: undefined, tag: undefined };
  assert.deepEqual(applyFilter(items, { ...all, page: 3 }).visible, [20, 21, 22, 23, 24]);
  assert.equal(applyFilter(items, { ...all, page: 99 }).page, 3);
  assert.deepEqual(applyFilter(items, { category: 'even', tag: 'new', page: 1 }).visible, [0, 2]);
  assert.deepEqual(applyFilter(items, { ...all, category: 'none', page: 1 }), { total: 0, page: 1, pageCount: 1, visible: [] });
});

test('날짜는 한국 시각으로 표시한다', () => {
  assert.equal(koreanDate('2026-12-31T15:00:00Z'), '2027-01-01');
  assert.equal(shortDate('2026-12-31T14:59:59Z'), '2026.12.31');
  assert.equal(formatPeriod('2026-01', '2026-03'), '2026.01 – 2026.03');
  assert.equal(formatPeriod('2026-01'), '2026.01 – 진행 중');
  assert.equal(formatPeriod(undefined, '2026-03'), undefined);
});

test('관련 글은 직접 고른 글을 우선하고 없으면 태그와 카테고리로 고른다', () => {
  const post = (id: string, categoryId: string, tagIds: string[] = [], relatedPosts: string[] = []) => ({
    id, categoryId, tagIds, relatedPosts,
  });
  const posts = [post('a', 'x', ['t']), post('b', 'x'), post('c', 'y', ['t']), post('d', 'y')];
  const ids = (current: (typeof posts)[number]) => pickRelated(current, posts).map(({ id }) => id);
  assert.deepEqual(ids(post('a', 'x', ['t'])), ['c', 'b']);
  assert.deepEqual(ids(post('a', 'x', ['t'], ['d', 'hidden'])), ['d']);
  assert.deepEqual(ids(post('a', 'z')), []);
});

test('서울의 해 뜨는 시각이 실제와 5분 이내로 맞는다', () => {
  const minutes = (value: number, expected: string) => Math.abs(value - Date.parse(expected)) / 60_000;
  assert.ok(minutes(nextSunrise(Date.parse('2026-12-28T20:00:00+09:00')), '2026-12-29T07:46:00+09:00') < 5);
  assert.ok(minutes(nextSunrise(Date.parse('2026-06-21T00:00:00+09:00')), '2026-06-21T05:11:00+09:00') < 5);
  assert.ok(minutes(nextSunrise(Date.parse('2026-12-29T12:00:00+09:00')), '2026-12-30T07:46:00+09:00') < 5);
  assert.ok(sunAltitude(Date.parse('2026-12-29T12:30:00+09:00')) > 25);
  assert.ok(sunAltitude(Date.parse('2026-12-29T00:30:00+09:00')) < -60);
});

test('남은 시간을 읽기 쉽게 쓴다', () => {
  assert.equal(formatRemaining(3_600_000 * 2), '2시간');
  assert.equal(formatRemaining(60_000 * 61), '1시간 1분');
  assert.equal(formatRemaining(10), '1분');
});
