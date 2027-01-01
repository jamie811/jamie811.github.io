import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CONTENT_ROOT, stageBundle } from '../src/bundle.ts';
import { confirmPublication } from '../src/confirm.ts';
import { preparePublication } from '../src/prepare.ts';
import { isAllowedPath, parseTargets, PublishError, type Target } from '../src/targets.ts';
import { validateContent } from '../src/validate.ts';

const sample = fileURLToPath(new URL('../../../apps/web/test/fixtures/content', import.meta.url));
const webp = await readFile(join(sample, 'posts/sample-full/cover.webp'));
const MARKER = 'UNPUBLISHED_MARKER_DO_NOT_LEAK';

const run = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
const init = (cwd: string) => {
  run(cwd, 'init', '--quiet', '--initial-branch=main');
  run(cwd, 'config', 'user.name', 'test');
  run(cwd, 'config', 'user.email', 'test@example.invalid');
};
const commit = (cwd: string, message = '변경') => {
  run(cwd, 'add', '--all');
  run(cwd, 'commit', '--quiet', '--allow-empty', '-m', message);
  return run(cwd, 'rev-parse', 'HEAD');
};

const post = (id: string, { status = 'published', body = '본문입니다.', extra = '' } = {}) => `---
id: ${id}
slug: ${id}
status: ${status}
title: "[가짜] ${id}"
description: 시험용 가짜 글입니다.
summary: 시험용 요약입니다.
categoryId: development
createdAt: 2027-01-05T03:00:00Z
${extra}---

${body}
`;

/** 비공개 원본과 공개 저장소를 임시로 만든다. */
const setup = async (t: TestContext) => {
  const root = await mkdtemp(join(tmpdir(), 'publish-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'source');
  const repository = join(root, 'public');
  await mkdir(source);
  await mkdir(join(repository, dirname(CONTENT_ROOT)), { recursive: true });
  await cp(sample, join(repository, CONTENT_ROOT), { recursive: true });
  init(source);
  init(repository);
  commit(repository);

  const write = async (files: Record<string, string | Uint8Array | null>) => {
    for (const [path, data] of Object.entries(files)) {
      const file = join(source, path);
      if (data === null) await rm(file, { recursive: true });
      else {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, data);
      }
    }
    return commit(source);
  };
  for (const folder of ['taxonomy', 'settings']) await cp(join(sample, folder), join(source, folder), { recursive: true });

  let count = 0;
  const prepare = async (targets: string | Target[], revision: string, now = '2027-02-01T00:00:00Z', action = 'publish') => {
    const output = join(root, `bundle-${++count}`);
    await mkdir(output);
    const requested = typeof targets === 'string' ? parseTargets(targets, action) : targets;
    const prepared = await preparePublication({ source, repository, output, requested, revision, now: new Date(now) });
    return { ...prepared, request: { bundle: output, repository, requested, revision } };
  };
  const publish = async (...args: Parameters<typeof prepare>) => {
    const prepared = await prepare(...args);
    const result = stageBundle(prepared.request);
    if (result === 'staged') commit(repository);
    return { ...prepared, staged: result };
  };
  const read = (path: string) => readFile(join(repository, CONTENT_ROOT, path), 'utf8');
  const item = async (id: string) =>
    (JSON.parse(await read('manifest.json')) as { items: Record<string, string>[] }).items.find((entry) => entry.id === id);
  return { root, source, repository, write, prepare, publish, read, item };
};

const refuses = (pattern: RegExp) => (error: unknown) => {
  assert.ok(error instanceof PublishError, String(error));
  assert.match(error.message, pattern);
  return true;
};

test('발행 대상을 두 형식으로 받고 잘못된 값은 거부한다', () => {
  assert.deepEqual(parseTargets('post/a, taxonomy/tags\nproject/b', 'publish').map(({ type }) => type), ['post', 'taxonomy', 'project']);
  assert.deepEqual(parseTargets('[{"type":"post","id":"a","action":"unpublish"}]', 'publish'), [{ type: 'post', id: 'a', action: 'unpublish' }]);
  for (const [input, action] of [
    ['', 'publish'],
    ['post', 'publish'],
    ['post/../x', 'publish'],
    ['post/A', 'publish'],
    ['post/$(id)', 'publish'],
    ['post/a post/a', 'publish'],
    ['post/a', 'delete'],
    ['page/other', 'publish'],
    ['page/about', 'unpublish'],
    ['settings/site', 'unpublish'],
    ['[{"type":"post","id":"a","action":"publish","path":"x"}]', 'publish'],
    ['[1', 'publish'],
  ] as const) {
    assert.throws(() => parseTargets(input, action), PublishError, input);
  }
});

test('허용한 경로만 쓸 수 있다', () => {
  const targets = parseTargets('post/a, taxonomy/tags', 'publish');
  for (const path of ['manifest.json', 'posts/a/index.md', 'posts/a/cover.webp', 'taxonomy/tags.yml']) assert.ok(isAllowedPath(path, targets), path);
  for (const path of ['posts/b/index.md', 'posts/a/run.sh', 'posts/a/../b/index.md', 'posts/a/x/a.webp', 'taxonomy/categories.yml', '../ci.yml', 'posts/ab/index.md']) {
    assert.ok(!isAllowedPath(path, targets), path);
  }
});

test('글을 발행하면 공개할 내용만 올라간다', async (t) => {
  const { write, publish, read, item, repository } = await setup(t);
  const revision = await write({
    'posts/first/index.md': post('first', {
      extra: `notes: ${MARKER} 메모\nrelatedPosts: [hidden]\n`,
      body: `앞<!-- ${MARKER} -->뒤\n\n<!-- ${MARKER} -->\n\n![그림](./used.webp)\n\n\`\`\`html\n<!-- 예시 -->\n\`\`\``,
    }),
    'posts/first/used.webp': webp,
    'posts/first/unused.webp': webp,
    'posts/hidden/index.md': post('hidden', { status: 'draft', body: MARKER }),
  });
  const { staged, pages } = await publish('post/first', revision);
  assert.equal(staged, 'staged');
  assert.deepEqual(pages, [{ path: '/blog/first/', live: true }]);

  const text = await read('posts/first/index.md');
  assert.ok(text.includes('앞뒤') && text.includes('<!-- 예시 -->') && !/status:|notes:|hidden/.test(text));
  assert.deepEqual(run(repository, 'show', '--name-only', '--format=').split('\n').sort(), [
    `${CONTENT_ROOT}/manifest.json`,
    `${CONTENT_ROOT}/posts/first/index.md`,
    `${CONTENT_ROOT}/posts/first/used.webp`,
  ]);
  assert.equal(run(repository, 'show', '--numstat', '--format=', '--', `${CONTENT_ROOT}/manifest.json`).split('\t')[1], '0');
  // git grep은 찾지 못하면 1로 끝난다.
  assert.throws(() => run(repository, 'grep', '--fixed-strings', MARKER), { status: 1 });
  assert.deepEqual(await item('first'), {
    ...(await item('first')),
    state: 'live',
    slug: 'first',
    sourceRevision: revision,
    firstPublishedAt: '2027-02-01T00:00:00Z',
  });
  assert.deepEqual((await validateContent(join(repository, CONTENT_ROOT), 'public')).errors, []);
});

test('같은 내용을 다시 발행하면 바뀌지 않는다', async (t) => {
  const { write, publish, prepare, repository } = await setup(t);
  const revision = await write({ 'posts/first/index.md': post('first') });
  await publish('post/first', revision);
  const before = run(repository, 'rev-parse', 'HEAD');
  const again = await prepare('post/first', revision, '2027-03-01T00:00:00Z');
  assert.equal(again.result, 'unchanged');
  assert.equal(stageBundle(again.request), 'unchanged');
  assert.equal(run(repository, 'rev-parse', 'HEAD'), before);
});

test('수정, 비공개 전환, 재발행을 거쳐도 최초 발행일을 지킨다', async (t) => {
  const { write, publish, item, repository } = await setup(t);
  await publish('post/first', await write({ 'posts/first/index.md': post('first') }), '2027-02-01T00:00:00Z');
  await publish('post/first', await write({ 'posts/first/index.md': post('first', { body: '고친 본문' }) }), '2027-02-02T00:00:00Z');
  assert.equal((await item('first'))?.lastPublishedAt, '2027-02-02T00:00:00Z');

  const archived = await write({ 'posts/first/index.md': post('first', { status: 'archived' }) });
  const { pages } = await publish('post/first', archived, '2027-02-03T00:00:00Z', 'unpublish');
  assert.deepEqual(pages, [{ path: '/blog/first/', live: false }]);
  assert.ok(!existsSync(join(repository, CONTENT_ROOT, 'posts/first')));
  assert.deepEqual(await item('first'), { type: 'post', id: 'first', state: 'withdrawn', sourceRevision: archived, firstPublishedAt: '2027-02-01T00:00:00Z' });

  await publish('post/first', await write({ 'posts/first/index.md': post('first', { body: '다시' }) }), '2027-02-04T00:00:00Z');
  assert.equal((await item('first'))?.firstPublishedAt, '2027-02-01T00:00:00Z');
});

test('옛 버전과, 비공개로 바꾼 글의 옛 작업 재시도를 거부한다', async (t) => {
  const { write, publish, prepare, source } = await setup(t);
  const old = await write({ 'posts/first/index.md': post('first') });
  await publish('post/first', await write({ 'posts/first/index.md': post('first', { body: '새 본문' }) }));
  await assert.rejects(prepare('post/first', old), refuses(/오래된 버전/));

  const archived = await write({ 'posts/first/index.md': post('first', { status: 'archived' }) });
  await assert.rejects(prepare('post/first', old), refuses(/최신 원본의 status가 archived/));
  await publish('post/first', archived, undefined, 'unpublish');
  await assert.rejects(prepare('post/first', old), refuses(/오래된 버전.*[\s\S]*archived/));

  run(source, 'checkout', '--quiet', '-b', 'other');
  const outside = await write({ 'posts/first/index.md': post('first', { body: '다른 가지' }) });
  run(source, 'checkout', '--quiet', 'main');
  await assert.rejects(prepare('post/first', outside), refuses(/main에 없습니다/));
  await assert.rejects(prepare('post/first', 'a'.repeat(40)), refuses(/main에 없습니다/));
});

test('상태가 요청과 다르면 거부한다', async (t) => {
  const { write, prepare } = await setup(t);
  const revision = await write({
    'posts/draft/index.md': post('draft', { status: 'draft' }),
    'posts/ready/index.md': post('ready'),
  });
  await assert.rejects(prepare('post/draft', revision), refuses(/status가 draft/));
  await assert.rejects(prepare('post/none', revision), refuses(/파일이 없거나/));
  await assert.rejects(prepare('post/ready', revision, undefined, 'unpublish'), refuses(/공개한 적이 없습니다/));
  // 하나라도 맞지 않으면 전체를 반영하지 않는다.
  await assert.rejects(prepare('post/ready, post/draft', revision), refuses(/^post\/draft/));
});

test('잘못된 글은 거부하고 관계없는 초안의 오류는 막지 않는다', async (t) => {
  const { write, prepare } = await setup(t);
  const revision = await write({
    'posts/good/index.md': post('good'),
    'posts/bad/index.md': post('bad', { body: '![설명](./none.webp)' }),
    'posts/broken/index.md': '깨진 초안',
  });
  await assert.rejects(prepare('post/bad', revision), refuses(/이미지 파일이 없습니다/));
  assert.equal((await prepare('post/good', revision)).result, 'ready');
});

test('다른 글에 섞인 비공개 메모를 찾는다', async (t) => {
  const { write, prepare } = await setup(t);
  const revision = await write({
    'posts/first/index.md': post('first', { body: `실수로 붙여 넣음: ${MARKER}` }),
    'posts/hidden/index.md': post('hidden', { status: 'draft', extra: `notes: ${MARKER}\n` }),
  });
  await assert.rejects(prepare('post/first', revision), refuses(/posts\/hidden: 비공개 메모/));
});

test('글이 쓰는 새 분류를 함께 발행한다', async (t) => {
  const { write, publish, read, source } = await setup(t);
  const tags = await readFile(join(source, 'taxonomy/tags.yml'), 'utf8');
  const revision = await write({
    'taxonomy/tags.yml': `${tags}  - id: new-tag\n    name: New\n`,
    'posts/first/index.md': post('first', { extra: 'tagIds: [new-tag]\n' }),
  });
  const { targets } = await publish('post/first', revision);
  assert.deepEqual(targets.map(({ type, id }) => `${type}/${id}`), ['post/first', 'taxonomy/tags']);
  assert.match(await read('taxonomy/tags.yml'), /new-tag/);
});

test('공개한 글의 주소를 바꾸려면 이전 주소를 남겨야 한다', async (t) => {
  const { write, publish, prepare } = await setup(t);
  await publish('post/first', await write({ 'posts/first/index.md': post('first') }));
  const renamed = post('first').replace('slug: first', 'slug: renamed');
  await assert.rejects(prepare('post/first', await write({ 'posts/first/index.md': renamed })), refuses(/previousSlugs/));
  const revision = await write({ 'posts/first/index.md': renamed.replace('status:', 'previousSlugs: [first]\nstatus:') });
  assert.deepEqual((await publish('post/first', revision)).pages, [{ path: '/blog/renamed/', live: true }]);
});

test('공개 저장소가 바뀌면 덮어쓰지 않고 다시 검사하게 한다', async (t) => {
  const { write, prepare, repository } = await setup(t);
  const { request } = await prepare('post/first', await write({ 'posts/first/index.md': post('first') }));
  await writeFile(join(repository, 'other.txt'), '다른 변경');
  const head = commit(repository);
  assert.equal(stageBundle(request), 'stale');
  assert.equal(run(repository, 'rev-parse', 'HEAD'), head);
  assert.equal(run(repository, 'status', '--porcelain'), '');
});

test('조작된 묶음을 거부한다', async (t) => {
  const { write, prepare, repository, root } = await setup(t);
  const revision = await write({ 'posts/first/index.md': post('first') });
  const attempt = async (change: (bundle: string) => Promise<void>, pattern: RegExp) => {
    const { request } = await prepare('post/first', revision);
    await change(request.bundle);
    assert.throws(() => stageBundle(request), refuses(pattern));
    assert.equal(run(repository, 'status', '--porcelain'), '');
  };
  const edit = (path: string, from: string | RegExp, to: string) => async (bundle: string) => {
    const file = join(bundle, path);
    const text = await readFile(file, 'utf8');
    assert.notEqual(text.replace(from, to), text);
    await writeFile(file, text.replace(from, to));
  };
  await attempt(edit('content/posts/first/index.md', '본문입니다', '바꾼 본문'), /해시가 다릅니다/);
  await attempt((bundle) => writeFile(join(bundle, 'content/run.sh'), 'x'), /파일 목록이 다릅니다/);
  await attempt((bundle) => symlink('/etc/passwd', join(bundle, 'content/link')), /일반 파일이 아닙니다/);
  await attempt(edit('metadata.json', '"path": "posts/first/index.md"', '"path": "../../../../.github/workflows/ci.yml"'), /파일 목록|경로/);
  await attempt(edit('metadata.json', '"id": "first"', '"id": "sample-full"'), /요청한 대상이 없습니다/);
  await attempt(edit('metadata.json', revision, 'b'.repeat(40)), /요청한 버전이 아닙니다/);

  const { createHash } = await import('node:crypto');
  const forgeManifest = (from: RegExp, to: string) => async (bundle: string) => {
    await edit('content/manifest.json', from, to)(bundle);
    const hash = createHash('sha256').update(await readFile(join(bundle, 'content/manifest.json'))).digest('hex');
    await edit('metadata.json', /("path": "manifest\.json",\s+"sha256": ")[0-9a-f]+/, `$1${hash}`)(bundle);
  };
  await attempt(forgeManifest(/"slug": "sample-full"/, '"slug": "changed"'), /대상이 아닌 기록/);
  await attempt(forgeManifest(/("id": "first",\s+"state": "live",\s+"slug": "first",\s+"sourceRevision": ")[0-9a-f]+/, `$1${'c'.repeat(40)}`), /원본 버전/);

  // 요청하지 않은 글을 끼워 넣은 경우
  const both = await write({ 'posts/other/index.md': post('other') });
  const prepared = await prepare('post/first, post/other', both);
  assert.throws(() => stageBundle({ ...prepared.request, requested: parseTargets('post/first', 'publish') }), refuses(/요청하지 않은 대상/));

  // 공개 저장소의 폴더가 밖을 가리키는 경우
  const { request } = await prepare('post/first', revision);
  await rm(join(repository, CONTENT_ROOT, 'posts'), { recursive: true });
  await symlink(root, join(repository, CONTENT_ROOT, 'posts'));
  const base = commit(repository);
  await edit('metadata.json', /"base": "[0-9a-f]+"/, `"base": "${base}"`)(request.bundle);
  assert.throws(() => stageBundle(request), refuses(/심볼릭 링크/));
});

test('원본의 심볼릭 링크로 다른 파일을 읽지 않는다', async (t) => {
  const { source, prepare, write } = await setup(t);
  await write({ 'posts/first/index.md': post('first', { body: '![그림](./secret.webp)' }) });
  await symlink('/etc/hostname', join(source, 'posts/first/secret.webp'));
  await assert.rejects(prepare('post/first', commit(source)), refuses(/실제 이미지 형식이 다릅니다/));
});

/** IFD0에 태그 하나만 있는 EXIF */
const exif = (tag: number) => {
  const data = Buffer.from('4949' + '2a00' + '08000000' + '0100' + '0000' + '0400' + '01000000' + '1a000000' + '00000000', 'hex');
  data.writeUInt16LE(tag, 10);
  return data;
};
const chunk = (type: string, data: Buffer) => {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, data, Buffer.alloc(4)]);
};
const png = (...chunks: Buffer[]) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...chunks]);
const jpg = (data: Buffer) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 0]), Buffer.from('Exif\0\0', 'latin1'), data]);
const webpWith = (type: string, data: Buffer) => {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return Buffer.concat([webp, head, data]);
};

test('사진의 위치정보를 찾고 다른 정보는 허용한다', async (t) => {
  const { source, write } = await setup(t);
  const GPS = 0x8825;
  const ORIENTATION = 0x0112;
  const xmp = Buffer.from('<x exif:GPSLatitude="37,30N"/>');
  const cases: [name: string, data: Buffer, blocked: boolean][] = [
    ['a.jpg', jpg(exif(GPS)), true],
    ['b.jpg', jpg(exif(ORIENTATION)), false],
    ['c.png', png(chunk('eXIf', exif(GPS))), true],
    ['d.png', png(chunk('eXIf', exif(ORIENTATION))), false],
    ['e.png', png(chunk('iTXt', Buffer.concat([Buffer.from('XML:com.adobe.xmp\0\0\0\0\0', 'latin1'), xmp]))), true],
    ['f.webp', webpWith('EXIF', exif(GPS)), true],
    ['g.webp', webpWith('XMP ', xmp), true],
    ['h.webp', webp, false],
  ];
  const images = Object.fromEntries(cases.map(([name, data]) => [`posts/first/${name}`, data]));
  await write({ ...images, 'posts/first/index.md': post('first', { body: cases.map(([name]) => `![그림](./${name})`).join('\n') }) });
  const { errors } = await validateContent(source, 'source');
  assert.deepEqual(errors.map(({ file }) => file), cases.filter(([, , blocked]) => blocked).map(([name]) => `posts/first/${name}`));
  for (const { message } of errors) assert.match(message, /위치정보/);
});

test('실제 사이트에서 버전과 페이지를 확인한다', async (t) => {
  const { repository } = await setup(t);
  const old = run(repository, 'rev-parse', 'HEAD');
  const expected = commit(repository);
  const newer = commit(repository);
  let live = old;
  const open = new Set(['/blog/a/']);
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (pathname === '/release.json') return response.end(JSON.stringify({ schemaVersion: 1, commit: live }));
    response.statusCode = open.has(pathname) ? 200 : 404;
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const confirm = (pages: { path: string; live: boolean }[]) =>
    confirmPublication({ site: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, repository, commit: expected, pages, timeoutMs: 0, intervalMs: 1 });

  assert.match((await confirm([])) ?? '', /이전 버전/);
  for (live of [expected, newer]) assert.equal(await confirm([{ path: '/blog/a/', live: true }, { path: '/blog/b/', live: false }]), undefined);
  assert.match((await confirm([{ path: '/blog/b/', live: true }])) ?? '', /열리지 않습니다/);
  assert.match((await confirm([{ path: '/blog/a/', live: false }])) ?? '', /아직 열립니다/);
});

test('분류와 참조 글을 한 발행으로 병합하고 초안은 공개하지 않는다',async t=>{
  const {write,publish,prepare,read,repository}=await setup(t);
  const tags=await readFile(join(sample,'taxonomy/tags.yml'),'utf8');
  const first=await write({'taxonomy/tags.yml':tags+'  - id: merge-old\n    name: Old\n  - id: merge-new\n    name: New\n','posts/tax-test/index.md':post('tax-test',{extra:'tagIds: [merge-old]\n'}),'posts/private-draft/index.md':post('private-draft',{status:'draft',body:MARKER,extra:'tagIds: [merge-old]\n'})});
  await publish('taxonomy/tags, post/tax-test',first);
  const next=await write({'taxonomy/tags.yml':tags+'  - id: merge-new\n    name: New\n','posts/tax-test/index.md':post('tax-test',{extra:'tagIds: [merge-new]\n'}),'posts/private-draft/index.md':post('private-draft',{status:'draft',body:MARKER,extra:'tagIds: [merge-new]\n'})});
  await assert.rejects(prepare('taxonomy/tags',next));
  assert.match(await read('posts/tax-test/index.md'),/merge-old/);
  await publish('taxonomy/tags, post/tax-test',next);
  assert.match(await read('posts/tax-test/index.md'),/merge-new/);
  assert.doesNotMatch(await read('taxonomy/tags.yml'),/merge-old/);
  assert.equal(existsSync(join(repository,CONTENT_ROOT,'posts/private-draft/index.md')),false);
});
