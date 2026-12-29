import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import {
  categoriesSchema,
  manifestSchema,
  sourceSchemas,
  tagsSchema,
  toPublicPage,
  toPublicPost,
  toPublicProject,
  type Manifest,
} from '@blog/shared';
import { parse, stringify } from 'yaml';
import { CONTENT_ROOT, type Metadata } from './bundle.ts';
import { contentHash } from './content-hash.ts';
import { git, gitSucceeds, headOf, isAncestor } from './git.ts';
import { inspectBody, removeComments, splitFrontmatter } from './markdown.ts';
import { PublishError, targetKey, targetPath, type Target } from './targets.ts';
import { validateContent, type Problem } from './validate.ts';

type Item = Manifest['items'][number];
type Files = Map<string, Buffer>;

export interface PageCheck {
  path: string;
  /** true면 열려야 하고 false면 404여야 한다 */
  live: boolean;
}

export interface Prepared {
  result: 'ready' | 'unchanged';
  base: string;
  targets: Target[];
  pages: PageCheck[];
  warnings: Problem[];
}

export interface PrepareRequest {
  /** 최신 main을 전체 이력과 함께 받은 비공개 저장소 */
  source: string;
  /** 최신 main을 받은 공개 저장소 */
  repository: string;
  /** 묶음을 만들 빈 폴더 경로 */
  output: string;
  requested: Target[];
  revision: string;
  now: Date;
}

/** 1단계의 샘플처럼 비공개 원본 없이 만든 기록 */
const NO_SOURCE = '0'.repeat(40);
const isEntry = (target: Target) => target.type === 'post' || target.type === 'project' || target.type === 'page';
const sectionOf = { post: 'blog', project: 'projects' } as const;

const readStatus = (source: string, revision: string, target: Target): string | undefined => {
  const path = `${revision}:${targetPath(target)}/index.md`;
  if (!gitSucceeds(source, 'cat-file', '-e', path)) return undefined;
  try {
    return (splitFrontmatter(git(source, 'show', path)).data as { status?: string } | null)?.status;
  } catch {
    return undefined;
  }
};

/** 옛 버전 발행과, 비공개로 바꾼 글의 옛 작업 재시도를 거부한다. */
const checkRollback = (source: string, latest: string, revision: string, target: Target, item: Item | undefined): string[] => {
  const key = targetKey(target);
  const reasons: string[] = [];
  if (item && item.sourceRevision !== NO_SOURCE && !isAncestor(source, item.sourceRevision, revision)) {
    reasons.push(`${key}: 지금 공개된 버전보다 오래된 버전입니다. 예전 내용으로 되돌리려면 그 내용을 새로 커밋한 뒤 발행하세요`);
  }
  if (target.action === 'unpublish' && !item) reasons.push(`${key}: 공개한 적이 없습니다`);
  if (!isEntry(target)) return reasons;
  for (const [commit, label] of new Map([[latest, '최신 원본'], [revision, '요청한 버전']])) {
    const status = readStatus(source, commit, target);
    if (status === undefined) reasons.push(`${key}: ${label}에 파일이 없거나 status를 읽을 수 없습니다`);
    else if (target.action === 'publish' && status !== 'published') reasons.push(`${key}: ${label}의 status가 ${status}입니다. published여야 발행할 수 있습니다`);
    else if (target.action === 'unpublish' && status === 'published') reasons.push(`${key}: ${label}의 status가 published입니다. archived나 draft로 바꾼 뒤 비공개로 전환하세요`);
  }
  return reasons;
};

/** 비공개 항목, 주석, 쓰지 않는 이미지를 뺀 공개본을 만든다. */
const toPublicFiles = (root: string, target: Target, publicPostIds: ReadonlySet<string>): Files => {
  const folder = join(root, targetPath(target));
  if (!isEntry(target)) return new Map([[basename(folder), readFileSync(folder)]]);
  const { data, body: sourceBody } = splitFrontmatter(readFileSync(join(folder, 'index.md'), 'utf8'));
  const entry: { cover?: { src: string } | undefined; seo?: { ogImage?: string | undefined } | undefined } =
    target.type === 'post'
      ? toPublicPost(sourceSchemas.post.parse(data), publicPostIds)
      : target.type === 'project'
        ? toPublicProject(sourceSchemas.project.parse(data), publicPostIds)
        : toPublicPage(sourceSchemas.page.parse(data));
  const body = removeComments(sourceBody);
  // 따옴표로 감싸 YAML 도구에 따라 숫자나 날짜로 바뀌지 않게 한다.
  const front = stringify(entry, { defaultStringType: 'QUOTE_DOUBLE', defaultKeyType: 'PLAIN', lineWidth: 0 });
  const files: Files = new Map([['index.md', Buffer.from(`---\n${front}---\n${body}`)]]);
  const images = [
    entry.cover?.src,
    entry.seo?.ogImage,
    ...inspectBody(body).images.map(({ url }) => url),
  ];
  for (const url of images) {
    if (!url) continue;
    const name = url.replace(/^\.\//, '');
    files.set(name, readFileSync(join(folder, name)));
  }
  return files;
};

/** 글이 쓰는 분류가 공개본에 없으면 분류도 함께 발행한다. */
const missingTaxonomies = (root: string, content: string, targets: Target[]): Target[] => {
  const read = (folder: string, id: string) => parse(readFileSync(join(folder, `taxonomy/${id}.yml`), 'utf8')) as unknown;
  const categories = new Set(categoriesSchema.parse(read(content, 'categories')).categories.map(({ id }) => id));
  const tags = new Set(tagsSchema.parse(read(content, 'tags')).tags.map(({ id }) => id));
  const needed = new Set<string>();
  for (const target of targets) {
    if (target.action !== 'publish' || target.type === 'page' || !isEntry(target)) continue;
    const { data } = splitFrontmatter(readFileSync(join(root, targetPath(target), 'index.md'), 'utf8'));
    const { categoryId, tagIds = [] } = data as { categoryId?: string; tagIds?: string[] };
    if (categoryId && !categories.has(categoryId)) needed.add('categories');
    if (tagIds.some((id) => !tags.has(id))) needed.add('tags');
  }
  return [...needed]
    .filter((id) => !targets.some((target) => targetKey(target) === `taxonomy/${id}`))
    .map((id) => ({ type: 'taxonomy', id, action: 'publish' }));
};

/** 작성자 메모가 다른 경로로 섞여 들어갔는지 마지막으로 확인한다. */
const findNotes = (root: string, files: Map<string, Buffer>): string[] => {
  const texts = [...files].filter(([path]) => /\.(?:md|yml|json)$/.test(path)).map(([, data]) => data.toString('utf8'));
  return ['posts', 'projects', 'pages'].flatMap((folder) =>
    (existsSync(join(root, folder)) ? readdirSync(join(root, folder)) : []).flatMap((id) => {
      const file = join(root, folder, id, 'index.md');
      if (!existsSync(file)) return [];
      let notes: unknown;
      try {
        notes = (splitFrontmatter(readFileSync(file, 'utf8')).data as { notes?: unknown } | null)?.notes;
      } catch {
        return []; // 다른 초안이 잘못돼 있어도 이번 발행은 막지 않는다.
      }
      const lines = typeof notes === 'string' ? notes.split('\n').map((line) => line.trim()).filter((line) => line.length >= 10) : [];
      return lines.some((line) => texts.some((text) => text.includes(line)))
        ? [`${folder}/${id}: 비공개 메모(notes)의 내용이 공개본에 있습니다`]
        : [];
    }),
  );
};

export const preparePublication = async (request: PrepareRequest): Promise<Prepared> => {
  const { source, repository, output, requested, revision, now } = request;
  const latest = headOf(source);
  const base = headOf(repository);
  if (!gitSucceeds(source, 'cat-file', '-e', `${revision}^{commit}`) || !isAncestor(source, revision, latest)) {
    throw new PublishError('요청한 버전이 비공개 저장소의 main에 없습니다');
  }
  const publicContent = join(repository, CONTENT_ROOT);
  // 검사만 하고 원래 값을 쓴다. schema가 돌려준 값은 항목 순서가 바뀌어 관계없는 줄까지 달라진다.
  const manifest = JSON.parse(readFileSync(join(publicContent, 'manifest.json'), 'utf8')) as Manifest;
  manifestSchema.parse(manifest);
  const records = new Map(manifest.items.map((item) => [targetKey(item), item]));

  const work = mkdtempSync(join(tmpdir(), 'publish-'));
  const root = join(work, 'source');
  try {
    // 심볼릭 링크를 만들지 않고 받아 저장소 밖의 파일을 읽지 않는다.
    git(source, '-c', 'core.symlinks=false', 'worktree', 'add', '--detach', '--quiet', root, revision);

    const requestedReasons = requested.flatMap((target) => checkRollback(source, latest, revision, target, records.get(targetKey(target))));
    if (requestedReasons.length > 0) throw new PublishError(requestedReasons);

    // 관계없는 초안의 오류는 발행을 막지 않는다.
    const checked = await validateContent(root, 'source');
    const isRelated = ({ file }: Problem) =>
      /^(?:taxonomy|settings)\//.test(file) ||
      requested.some((target) => target.action === 'publish' && (file === targetPath(target) || file.startsWith(`${targetPath(target)}/`)));
    const errors = checked.errors.filter(isRelated);
    if (errors.length > 0) throw new PublishError(errors.map(({ file, message }) => `${file}: ${message}`));

    const added = missingTaxonomies(root, publicContent, requested);
    const addedReasons = added.flatMap((target) => checkRollback(source, latest, revision, target, records.get(targetKey(target))));
    if (addedReasons.length > 0) throw new PublishError(addedReasons);
    const targets = [...requested, ...added];

    const publicPostIds = new Set(manifest.items.filter((item) => item.type === 'post' && item.state === 'live').map(({ id }) => id));
    for (const { type, id, action } of targets) {
      if (type !== 'post') continue;
      if (action === 'publish') publicPostIds.add(id);
      else publicPostIds.delete(id);
    }

    const staged = join(work, 'content');
    cpSync(publicContent, staged, { recursive: true });
    const bundled = new Map<string, Buffer>();
    const pages: PageCheck[] = [];
    const time = now.toISOString().replace(/\.\d{3}Z$/, 'Z');

    for (const target of targets) {
      const key = targetKey(target);
      const old = records.get(key);
      const path = targetPath(target);
      const section = target.type === 'post' || target.type === 'project' ? sectionOf[target.type] : undefined;
      rmSync(join(staged, path), { recursive: true, force: true });

      if (target.action === 'unpublish') {
        if (old?.state === 'live') {
          if (section && old.slug) pages.push({ path: `/${section}/${old.slug}/`, live: false });
          records.set(key, { type: target.type, id: target.id, state: 'withdrawn', sourceRevision: revision, firstPublishedAt: old.firstPublishedAt });
        }
        continue;
      }

      const files = toPublicFiles(root, target, publicPostIds);
      for (const [name, data] of files) {
        const file = isEntry(target) ? `${path}/${name}` : path;
        bundled.set(file, data);
        mkdirSync(dirname(join(staged, file)), { recursive: true });
        writeFileSync(join(staged, file), data);
      }
      const index = files.get('index.md');
      const slug = section && index ? (splitFrontmatter(index.toString('utf8')).data as { slug: string }).slug : undefined;
      pages.push({ path: section ? `/${section}/${slug}/` : target.type === 'page' ? `/${target.id}/` : '/', live: true });
      // 이미 공개한 글의 주소를 바꾸면 이전 주소에서 이동할 수 있어야 한다.
      if (old?.state === 'live' && slug && old.slug && old.slug !== slug) {
        const { previousSlugs = [] } = splitFrontmatter(index?.toString('utf8') ?? '').data as { previousSlugs?: string[] };
        if (!previousSlugs.includes(old.slug)) throw new PublishError(`${key}: 주소를 바꾸려면 이전 주소 ${old.slug}를 previousSlugs에 넣으세요`);
      }
      const hash = contentHash(files);
      if (old?.state === 'live' && old.contentHash === hash) continue;
      records.set(key, {
        type: target.type,
        id: target.id,
        state: 'live',
        ...(slug ? { slug } : {}),
        sourceRevision: revision,
        contentHash: hash,
        firstPublishedAt: old?.firstPublishedAt ?? time,
        lastPublishedAt: time,
      });
    }

    const nextManifest: Manifest = { schemaVersion: 1, items: [...records.values()] };
    manifestSchema.parse(nextManifest);
    const text = Buffer.from(`${JSON.stringify(nextManifest, null, 2)}\n`);
    bundled.set('manifest.json', text);
    writeFileSync(join(staged, 'manifest.json'), text);

    const result = await validateContent(staged, 'public');
    if (result.errors.length > 0) throw new PublishError(result.errors.map(({ file, message }) => `공개본 ${file}: ${message}`));
    const leaks = findNotes(root, bundled);
    if (leaks.length > 0) throw new PublishError(leaks);

    const metadata: Metadata = {
      schemaVersion: 1,
      base,
      revision,
      targets,
      files: [...bundled].map(([path, data]) => ({ path, sha256: createHash('sha256').update(data).digest('hex') })),
    };
    for (const [path, data] of bundled) {
      mkdirSync(dirname(join(output, 'content', path)), { recursive: true });
      writeFileSync(join(output, 'content', path), data);
    }
    writeFileSync(join(output, 'metadata.json'), `${JSON.stringify(metadata, null, 2)}\n`);

    const live = new Set(pages.filter((page) => page.live).map(({ path }) => path));
    const unchanged = JSON.stringify(manifest.items) === JSON.stringify(nextManifest.items);
    return {
      result: unchanged ? 'unchanged' : 'ready',
      base,
      targets,
      pages: pages.filter((page) => page.live || !live.has(page.path)),
      warnings: checked.warnings.filter(isRelated),
    };
  } finally {
    gitSucceeds(source, 'worktree', 'remove', '--force', root);
    rmSync(work, { recursive: true, force: true });
  }
};
