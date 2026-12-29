import assert from 'node:assert/strict';
import { test } from 'node:test';
import { htmlToText, parseQuery, search, type SearchItem } from '../src/lib/search.ts';

const item = (body: string, rest: Partial<SearchItem> = {}): SearchItem => ({
  url: `/${body}/`,
  title: '제목',
  description: '소개',
  labels: [],
  date: '2026-01-01',
  body,
  ...rest,
});
const finds = (body: string, query: string) => search([item(body)], query).length === 1;

test('REQUIREMENTS 3.1의 한국어 검색 기준을 지킨다', () => {
  assert.ok(finds('배포를 자동화했다', '배포'));
  assert.ok(finds('배포', '배포를'));
  assert.ok(finds('자동배포', '배포'));
  assert.ok(finds('GitHub Actions', 'github actions'));
});

test('조사, 어미, 띄어쓰기가 달라도 찾는다', () => {
  for (const [body, query] of [
    ['문제를 해결했습니다', '해결했다'],
    ['서버에 배포한 뒤', '배포했다'],
    ['서버에서 확인', '서버에서는'],
    ['문제 해결 과정', '문제해결'],
    ['데이터베이스 이전', '데이터 베이스'],
    ['Astro로 만들었다', 'Astro를'],
    ['AI 도입', 'AI를'],
    ['Node.js 24', 'node.js'],
    ['C++와 C# 비교', 'c++'],
    ['설정은 .env 파일에', '.env'],
  ] as const) {
    assert.ok(finds(body, query), `${query} → ${body}`);
  }
});

test('관계없는 단어는 찾지 않는다', () => {
  for (const [body, query] of [
    ['서버를 재시작했다', '재시도'],
    ['email을 보냈다', 'ai'],
    ['프로그램을 만들었다', '램'],
    ['배송 상태', '배포'],
    ['배포만 했다', '배포 자동화'],
  ] as const) {
    assert.ok(!finds(body, query), `${query} → ${body}`);
  }
});

test('제목, 분류, 소개, 본문 순으로 보여주고 같으면 받은 순서를 지킨다', () => {
  const items = [
    item('배포', { url: 'body-1' }),
    item('배포', { url: 'body-2' }),
    item('', { url: 'description', description: '배포 기록' }),
    item('', { url: 'label', labels: ['배포'] }),
    item('', { url: 'title', title: '배포 자동화' }),
  ];
  assert.deepEqual(
    search(items, '배포').map((result) => result.item.url),
    ['title', 'label', 'description', 'body-1', 'body-2'],
  );
});

test('빈 검색어, 문장부호, 입력 중인 자모, 정규식 기호를 안전하게 다룬다', () => {
  for (const query of ['', '   ', '?!', 'ㅂ', '((']) assert.equal(search([item('배포 ((')], query).length, 0, query);
  assert.deepEqual(parseQuery('배포ㅎ "자동화", 배포'), ['배포', '자동화']);
  assert.ok(finds('a[0]*b', 'a[0]*b'));
});

test('찾은 말을 표시하고 원문 글자를 바꾸지 않는다', () => {
  const body = `${'앞부분입니다. '.repeat(30)}GitHub Actions로 배포했다. ${'뒷부분입니다. '.repeat(30)}`;
  const [result] = search([item(body)], 'github 배포');
  assert.deepEqual(result?.excerpt.filter(({ hit }) => hit).map(({ text }) => text), ['GitHub', '배포']);
  const text = result?.excerpt.map((piece) => piece.text).join('') ?? '';
  assert.ok(text.startsWith('… ') && text.endsWith(' …') && text.length < 160);
  assert.ok(body.includes(` ${text.slice(2, -2)} `));
});

test('본문 HTML에서 글자만 남긴다', () => {
  assert.equal(
    htmlToText('<h2 id="a">제목</h2><p title="1 > 0"><strong>배포</strong>를 &#x3C;b> &amp;lt;</p><!-- 숨김 --><pre><span>a</span>.<span>b</span></pre>'),
    '제목 배포를 <b> &lt; a.b',
  );
});
