import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createApp } from '../src/app.ts';

test('health only reports the bootstrap service; responses are private and uncached', async () => {
  const app = createApp('/unused');
  const response = await app.request('/api/health');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {status:'ok',service:'blog-admin',stage:'2-1'});
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(response.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
});

test('unimplemented API routes and mutation requests are unavailable', async () => {
  const app = createApp('/unused');
  for (const path of ['/api/content/posts','/api/session','/auth/login','/api/publications']) {
    assert.equal((await app.request(path)).status, 404);
  }
  assert.equal((await app.request('/api/health', {method:'POST'})).status,404);
});

test('serves only the built HTML and JS/CSS assets; missing build is 503', async () => {
  const dir = await mkdtemp(join(tmpdir(),'admin-ui-'));
  try {
    const app = createApp(dir);
    assert.equal((await app.request('/')).status,503);
    await mkdir(join(dir,'assets'));
    await writeFile(join(dir,'index.html'),'<html lang="ko">test</html>');
    await writeFile(join(dir,'assets','main-123.js'),'console.log("ok")');
    await writeFile(join(dir,'assets','style-123.css'),'body{}');
    await writeFile(join(dir,'private.txt'),'not public');
    assert.match(await (await app.request('/')).text(),/lang="ko"/);
    assert.match((await app.request('/assets/main-123.js')).headers.get('content-type') ?? '',/javascript/);
    assert.match((await app.request('/assets/style-123.css')).headers.get('content-type') ?? '',/text\/css/);
    for (const path of ['/private.txt','/assets/not-found.js','/assets/..%2fprivate.txt','/assets/%2E%2E%2Findex.html','/assets/private.txt']) {
      assert.equal((await app.request(path)).status,404);
    }
  } finally { await rm(dir,{recursive:true,force:true}); }
});
