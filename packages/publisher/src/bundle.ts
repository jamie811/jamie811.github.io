/** 검증 작업이 만든 묶음을 다시 검사하고 공개 저장소에 올린다. 외부 패키지를 쓰지 않는다. */
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { contentHash } from './content-hash.ts';
import { git, headOf } from './git.ts';
import { isAllowedPath, PublishError, targetKey, targetPath, type Target } from './targets.ts';

export const CONTENT_ROOT = 'apps/web/src/content';
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export interface Metadata {
  schemaVersion: 1;
  /** 검증한 공개 저장소 commit */
  base: string;
  /** 비공개 저장소 commit */
  revision: string;
  targets: Target[];
  /** 콘텐츠 폴더 기준 경로와 SHA-256 */
  files: { path: string; sha256: string }[];
}

type ManifestItem = Record<string, unknown> & { type: Target['type']; id: string; state: string };

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const reject = (reason: string): never => {
  throw new PublishError(`발행 묶음을 거부했습니다: ${reason}`);
};

const readManifest = (text: string): Map<string, ManifestItem> => {
  const items = (JSON.parse(text) as { items: ManifestItem[] }).items;
  const map = new Map(items.map((item) => [targetKey(item), item]));
  if (map.size !== items.length) reject('manifest에 중복된 항목이 있습니다');
  return map;
};

const listFiles = (root: string, folder = ''): string[] =>
  readdirSync(join(root, folder)).flatMap((name) => {
    const path = folder ? `${folder}/${name}` : name;
    const stat = lstatSync(join(root, path));
    if (stat.isDirectory()) return listFiles(root, path);
    if (!stat.isFile()) return reject(`일반 파일이 아닙니다: ${path}`);
    if (stat.size > MAX_FILE_BYTES) return reject(`파일이 너무 큽니다: ${path}`);
    return [path];
  });

export interface BundleRequest {
  bundle: string;
  /** 깨끗한 공개 저장소 clone */
  repository: string;
  requested: Target[];
  revision: string;
}

/** 요청에 없던 대상은 글이 쓰는 분류만 허용한다. */
const checkTargets = (targets: Target[], requested: Target[]) => {
  const byKey = new Map(targets.map((target) => [targetKey(target), target]));
  if (byKey.size !== targets.length) reject('대상이 중복됐습니다');
  for (const target of requested) {
    if (byKey.get(targetKey(target))?.action !== target.action) reject(`요청한 대상이 없습니다: ${targetKey(target)}`);
  }
  const keys = new Set(requested.map(targetKey));
  for (const target of targets) {
    const isTaxonomy = target.type === 'taxonomy' && target.action === 'publish';
    if (!keys.has(targetKey(target)) && !isTaxonomy) reject(`요청하지 않은 대상입니다: ${targetKey(target)}`);
  }
};

const checkManifest = (before: Map<string, ManifestItem>, after: Map<string, ManifestItem>, metadata: Metadata, files: Map<string, Buffer>) => {
  const targets = new Map(metadata.targets.map((target) => [targetKey(target), target]));
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    if (!targets.has(key) && !same(before.get(key), after.get(key))) reject(`대상이 아닌 기록이 바뀌었습니다: ${key}`);
  }
  for (const [key, target] of targets) {
    const old = before.get(key);
    const item = after.get(key);
    if (!item || item.state !== (target.action === 'publish' ? 'live' : 'withdrawn')) return reject(`공개 상태가 요청과 다릅니다: ${key}`);
    if (old && item.firstPublishedAt !== old.firstPublishedAt) reject(`최초 발행일이 바뀌었습니다: ${key}`);
    if (!same(old, item) && item.sourceRevision !== metadata.revision) reject(`원본 버전이 요청과 다릅니다: ${key}`);
    const base = targetPath(target);
    const own = new Map([...files].filter(([path]) => path === base || path.startsWith(`${base}/`)).map(([path, data]) => [basename(path), data]));
    if (target.action === 'unpublish' ? own.size > 0 : own.size === 0 || contentHash(own) !== item.contentHash) {
      reject(`파일이 기록과 다릅니다: ${key}`);
    }
  }
};

/**
 * 묶음을 공개 저장소의 작업 폴더에 올린다(git add까지).
 * 기준 commit이 달라졌으면 아무것도 바꾸지 않고 `stale`을 돌려준다.
 */
export const stageBundle = ({ bundle, repository, requested, revision }: BundleRequest): 'staged' | 'unchanged' | 'stale' => {
  const paths = listFiles(bundle);
  const metadata = JSON.parse(readFileSync(join(bundle, 'metadata.json'), 'utf8')) as Metadata;
  if (metadata.schemaVersion !== 1 || metadata.revision !== revision) reject('요청한 버전이 아닙니다');
  checkTargets(metadata.targets, requested);

  const expected = new Set(['metadata.json', ...metadata.files.map(({ path }) => `content/${path}`)]);
  if (expected.size !== paths.length || paths.some((path) => !expected.has(path))) reject('파일 목록이 다릅니다');
  const files = new Map<string, Buffer>();
  for (const { path, sha256: hash } of metadata.files) {
    if (!isAllowedPath(path, metadata.targets)) reject(`허용하지 않은 경로입니다: ${path}`);
    const data = readFileSync(join(bundle, 'content', path));
    if (sha256(data) !== hash) reject(`해시가 다릅니다: ${path}`);
    files.set(path, data);
  }
  const manifest = files.get('manifest.json') ?? reject('manifest.json이 없습니다');

  if (git(repository, 'status', '--porcelain', '--untracked-files=all') !== '') reject('공개 저장소에 다른 변경이 있습니다');
  if (headOf(repository) !== metadata.base) return 'stale';

  const content = join(repository, CONTENT_ROOT);
  checkManifest(readManifest(readFileSync(join(content, 'manifest.json'), 'utf8')), readManifest(manifest.toString('utf8')), metadata, files);

  // 경로 중간의 심볼릭 링크를 따라 저장소 밖에 쓰지 않는다.
  const assertReal = (path: string) => {
    const parts = path.split('/');
    parts.forEach((_, index) => {
      const part = join(repository, ...parts.slice(0, index + 1));
      if (existsSync(part) && lstatSync(part).isSymbolicLink()) reject(`심볼릭 링크가 있습니다: ${path}`);
    });
  };
  for (const target of metadata.targets) {
    const path = `${CONTENT_ROOT}/${targetPath(target)}`;
    assertReal(path);
    rmSync(join(repository, path), { recursive: true, force: true });
  }
  for (const [path, data] of files) {
    assertReal(`${CONTENT_ROOT}/${path}`);
    mkdirSync(dirname(join(content, path)), { recursive: true });
    writeFileSync(join(content, path), data, { mode: 0o644 });
  }

  git(repository, 'add', '--all', '--', CONTENT_ROOT);
  const entries = git(repository, 'diff', '--cached', '--raw', '--no-renames', '-z').split('\0').filter(Boolean);
  for (let index = 0; index < entries.length; index += 2) {
    const mode = entries[index]?.split(' ')[1];
    const path = entries[index + 1] ?? '';
    const inside = path.startsWith(`${CONTENT_ROOT}/`) && isAllowedPath(path.slice(CONTENT_ROOT.length + 1), metadata.targets);
    if (!inside || (mode !== '100644' && mode !== '000000')) reject(`예상하지 못한 변경입니다: ${path}`);
  }
  if (git(repository, 'diff', '--name-only') !== '' || git(repository, 'ls-files', '--others', '--exclude-standard') !== '') {
    reject('올리지 않은 변경이 남았습니다');
  }
  return entries.length > 0 ? 'staged' : 'unchanged';
};

export const commitMessage = (targets: Target[]) => {
  const names = (action: Target['action']) => targets.filter((target) => target.action === action).map(targetKey);
  const parts = [
    ['발행', names('publish')],
    ['비공개 전환', names('unpublish')],
  ].flatMap(([label, keys]) => (keys?.length ? [`${label as string} ${(keys as string[]).join(', ')}`] : []));
  return `content: ${parts.join(' / ')}`;
};
