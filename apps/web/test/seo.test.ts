import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeProfile } from '../src/lib/profiles.ts';
import { articleJsonLd, escapeXml, modifiedAt, robotsTxt, serializeJsonLd } from '../src/lib/seo.ts';

const site = new URL('https://example.com/');

test('학습용 크롤러만 막고 검색과 사용자 요청은 허용한다', () => {
  const [training = '', everyone = ''] = robotsTxt(site, false).split('\n\n');
  for (const name of ['__usage_ai-training', 'GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot']) {
    assert.ok(training.includes(`User-agent: ${name}\n`), name);
  }
  assert.ok(training.endsWith('Disallow: /'));
  assert.equal(everyone, 'User-agent: *\nAllow: /');
  for (const name of ['Googlebot', 'Bingbot', 'Yeti', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'ChatGPT-User']) {
    assert.ok(!training.includes(name), name);
  }
});

test('sitemap 주소는 정식 공개 때만 알린다', () => {
  assert.ok(robotsTxt(site, false).includes('Sitemap: https://example.com/sitemap.xml'));
  assert.ok(!robotsTxt(site, true).includes('Sitemap:'));
});

test('수정일은 발행일보다 빠르지 않다', () => {
  assert.equal(modifiedAt('2027-01-02T00:00:00Z', '2027-01-01T00:00:00Z'), '2027-01-02T00:00:00Z');
  assert.equal(modifiedAt('2027-01-02T00:00:00Z', '2027-01-03T00:00:00Z'), '2027-01-03T00:00:00Z');
  assert.equal(modifiedAt('2027-01-02T00:00:00Z'), '2027-01-02T00:00:00Z');
});

test('값이 없는 항목은 JSON-LD에 넣지 않고 script 태그를 끊지 않는다', () => {
  const data = articleJsonLd(
    { title: '</script>', description: '소개', path: '/blog/a/', publishedAt: 'p', modifiedAt: 'm', tags: [] },
    { name: 'Tawan', page: '/about/', profiles: [] },
    site,
  );
  assert.ok(!('image' in data) && !('keywords' in data) && !JSON.stringify(data).includes('sameAs'));
  assert.ok(!serializeJsonLd(data).includes('</script>'));
  assert.deepEqual(JSON.parse(serializeJsonLd(data)), data);
});

test('XML 특수문자를 바꾼다', () => {
  assert.equal(escapeXml(`<a & "b" 'c'>`), '&lt;a &amp; &quot;b&quot; &apos;c&apos;&gt;');
});

test('계정 주소로 이름을 정하고 비슷한 주소를 구분한다', () => {
  assert.equal(describeProfile('https://github.com/jamie811').name, 'GitHub');
  assert.equal(describeProfile('https://www.linkedin.com/in/example/').name, 'LinkedIn');
  assert.equal(describeProfile('https://notgithub.com/a').icon, undefined);
  assert.equal(describeProfile('https://www.example.com/a').name, 'example.com');
});
