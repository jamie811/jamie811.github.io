import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.ts';

const app = createApp({ revision: 'abc' });

test('상태 확인은 버전만 알려준다', async () => {
  const response = await app.request('/healthz');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', revision: 'abc' });
});

test('모든 응답에 보안 헤더가 있고 저장되지 않는다', async () => {
  for (const path of ['/healthz', '/none']) {
    const { headers } = await app.request(path);
    assert.equal(headers.get('cache-control'), 'no-store');
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.match(headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
  }
});

test('없는 주소와 다른 방식의 요청은 404다', async () => {
  assert.equal((await app.request('/api/content/posts')).status, 404);
  assert.equal((await app.request('/healthz', { method: 'POST' })).status, 404);
});
