import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';

// 가짜 docker로 배포 순서와 되돌리기만 시험한다. 실제 이미지는 admin-image workflow가 시험한다.
const digest = (letter) => `sha256:${letter.repeat(64)}`;
const image = (letter) => `API_IMAGE=ghcr.io/jamie811/blog-admin@${digest(letter)}`;
let directory;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'deploy-'));
  cpSync('deploy', directory, { recursive: true });
  mkdirSync(join(directory, 'bin'));
  writeFileSync(
    join(directory, 'bin/docker'),
    `#!/usr/bin/env bash
echo "$*" >> "$LOG"
case "$*" in
  pull*) [[ "$*" != *"\${PULL_FAILS:-없음}"* ]] ;;
  *" up "*) for bad in \${BAD:-}; do if grep -q "$bad" releases/current.env; then exit 1; fi; done ;;
esac
`,
  );
  chmodSync(join(directory, 'bin/docker'), 0o755);
});
afterEach(() => rmSync(directory, { recursive: true, force: true }));

const run = (argument, env = {}) =>
  spawnSync('bash', [join(directory, 'deploy.sh'), argument], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${directory}/bin:${process.env.PATH}`, LOG: join(directory, 'log'), ...env },
  });
const read = (name) => (existsSync(join(directory, name)) ? readFileSync(join(directory, name), 'utf8').trim() : null);

test('배포하고 직전 버전으로 되돌린다', () => {
  assert.equal(run(digest('a')).status, 0);
  assert.equal(run(digest('b')).status, 0);
  assert.equal(read('releases/current.env'), image('b'));
  assert.equal(read('releases/previous.env'), image('a'));
  assert.equal(run('rollback').status, 0);
  assert.equal(read('releases/current.env'), image('a'));
});

test('새 버전이 시작하지 않으면 직전 버전으로 돌아간다', () => {
  run(digest('a'));
  const result = run(digest('b'), { BAD: 'bbbb' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /직전 버전으로 되돌렸습니다/);
  assert.equal(read('releases/current.env'), image('a'));
  assert.equal(read('releases/previous.env'), null);
});

test('직전 버전도 시작하지 않으면 분명히 알린다', () => {
  run(digest('a'));
  const result = run(digest('b'), { BAD: 'aaaa bbbb' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /직접 확인하세요/);
});

test('첫 배포가 실패하면 남기지 않는다', () => {
  assert.equal(run(digest('a'), { BAD: 'aaaa' }).status, 1);
  assert.equal(read('releases/current.env'), null);
});

test('이미지를 받지 못하면 아무것도 바꾸지 않는다', () => {
  run(digest('a'));
  const before = read('log').split('\n').filter((line) => line.includes(' up ')).length;
  assert.equal(run(digest('b'), { PULL_FAILS: 'bbbb' }).status, 1);
  assert.equal(read('releases/current.env'), image('a'));
  assert.equal(read('log').split('\n').filter((line) => line.includes(' up ')).length, before);
});

test('digest가 아닌 값은 받지 않는다', () => {
  for (const value of ['latest', 'sha256:abc', `${digest('a')};id`, '']) assert.equal(run(value).status, 1, value);
  assert.equal(read('log'), null);
});

test('데이터가 있으면 백업에 성공해야만 바꾼다', () => {
  run(digest('a'));
  mkdirSync(join(directory, 'data'), { recursive: true });
  writeFileSync(join(directory, 'data/admin.sqlite'), '');
  assert.match(run(digest('b')).stderr, /backup\.sh가 없습니다/);
  writeFileSync(join(directory, 'backup.sh'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.match(run(digest('b')).stderr, /백업에 실패/);
  assert.equal(read('releases/current.env'), image('a'));
  writeFileSync(join(directory, 'backup.sh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  assert.equal(run(digest('b')).status, 0);
});

test('compose는 서버 안쪽에만 열고 권한을 줄인다', () => {
  const compose = readFileSync('deploy/compose.yml', 'utf8');
  assert.match(compose, /ports: \["127\.0\.0\.1:/);
  for (const line of ['read_only: true', 'cap_drop: [ALL]', 'no-new-privileges:true']) assert.ok(compose.includes(line), line);
  assert.doesNotMatch(compose, /docker\.sock|privileged: true|network_mode/);
});

test('스크립트 문법이 맞다', () => {
  for (const name of ['deploy.sh', 'server-check.sh']) execFileSync('bash', ['-n', `deploy/${name}`]);
});
