import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  categoriesSchema,
  manifestSchema,
  publicSchemas,
  siteSettingsSchema,
  sourceSchemas,
  tagsSchema,
  type ContentType,
  type Manifest,
} from '@blog/shared';
import { parse } from 'yaml';
import { z } from 'zod';
import { contentHash } from './content-hash.ts';
import { hasLocation } from './image-metadata.ts';
import { inspectBody, splitFrontmatter } from './markdown.ts';
import { findSecretKinds } from './secrets.ts';

export interface Problem {
  file: string;
  message: string;
}

export interface ValidationResult {
  errors: Problem[];
  warnings: Problem[];
  counts: { posts: number; projects: number; pages: number };
}

/** source: 비공개 원본, public: 공개 저장소의 apps/web/src/content */
export type ContentMode = 'source' | 'public';

type LiveItem = Extract<Manifest['items'][number], { state: 'live' }>;
type EntryType = 'post' | 'project' | 'page';

interface Entry {
  type: EntryType;
  id: string;
  file: string;
  data: Record<string, unknown> & {
    slug?: string;
    previousSlugs?: string[];
    categoryId?: string;
    tagIds?: string[];
    relatedPosts?: string[];
    status?: string;
    summary?: string;
    description: string;
    cover?: { src: string };
    seo?: { ogImage?: string };
  };
}

z.config(z.locales.ko());

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_NAME = /^[a-z0-9][a-z0-9_-]*\.(webp|png|jpe?g)$/;
const FOLDERS: Record<EntryType, string> = { post: 'posts', project: 'projects', page: 'pages' };
const PAGE_IDS = new Set(['about']);

const imageKind = (data: Buffer): 'webp' | 'png' | 'jpg' | undefined => {
  if (data.subarray(0, 4).toString('latin1') === 'RIFF' && data.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'jpg';
  return undefined;
};

const message = (error: unknown) =>
  error instanceof Error ? (error.message.split('\n')[0] ?? '') : '알 수 없는 오류';

export const validateContent = async (
  root: string,
  mode: ContentMode,
): Promise<ValidationResult> => {
  const errors: Problem[] = [];
  const warnings: Problem[] = [];
  const entries: Entry[] = [];
  const hashes = new Map<string, string>();
  const error = (file: string, text: string) => errors.push({ file, message: text });

  const list = async (path: string) => {
    try {
      const items = await readdir(join(root, path), { withFileTypes: true });
      return items.sort((a, b) => (a.name < b.name ? -1 : 1));
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw cause;
    }
  };

  const check = <T extends z.ZodType>(file: string, schema: T, data: unknown) => {
    const result = schema.safeParse(data, { reportInput: true });
    if (result.success) return result.data;
    for (const issue of result.error.issues) {
      const path = issue.path.join('.');
      if (issue.code === 'unrecognized_keys') {
        for (const key of issue.keys) {
          const hint = key === 'publishedAt' ? ' 발행일은 manifest.json에서 관리합니다' : '';
          error(file, `${[path, key].filter(Boolean).join('.')}: 정의되지 않은 항목입니다${hint}`);
        }
      } else {
        const missing = issue.code === 'invalid_type' && issue.input === undefined;
        error(file, `${path || '(전체)'}: ${missing ? '필수 항목입니다' : issue.message}`);
      }
    }
    return undefined;
  };

  const readText = (file: string, data: Buffer) => {
    const text = data.toString('utf8');
    for (const kind of findSecretKinds(text)) error(file, `비밀값으로 보이는 내용이 있습니다: ${kind}`);
    return text;
  };

  const checkImage = (file: string, data: Buffer) => {
    if (data.length > MAX_IMAGE_BYTES) error(file, '이미지는 10MB 이하여야 합니다');
    const extension = file.split('.').at(-1)?.replace('jpeg', 'jpg');
    const kind = imageKind(data);
    if (!kind || kind !== extension) error(file, '확장자와 실제 이미지 형식이 다릅니다');
    else if (hasLocation(data, kind)) error(file, '사진에 위치정보가 있습니다. 위치정보를 지우고 다시 저장하세요');
  };

  const readEntry = async (type: EntryType, id: string) => {
    const folder = `${FOLDERS[type]}/${id}`;
    const file = `${folder}/index.md`;
    const files = new Map<string, Buffer>();
    for (const item of (await list(folder)) ?? []) {
      const path = `${folder}/${item.name}`;
      if (!item.isFile() || (item.name !== 'index.md' && !IMAGE_NAME.test(item.name))) {
        error(path, 'index.md와 소문자 이름의 webp, png, jpg 파일만 둘 수 있습니다');
        continue;
      }
      const data = await readFile(join(root, path));
      files.set(item.name, data);
      if (item.name !== 'index.md') checkImage(path, data);
    }

    const source = files.get('index.md');
    if (!source) return error(file, '파일이 없습니다');
    if (mode === 'public') hashes.set(`${type}/${id}`, contentHash(files));

    let parsed;
    try {
      parsed = splitFrontmatter(readText(file, source));
    } catch (cause) {
      return error(file, `frontmatter를 읽을 수 없습니다: ${message(cause)}`);
    }
    const data = check(file, (mode === 'source' ? sourceSchemas : publicSchemas)[type], parsed.data);

    const used = new Set<string>();
    const requireImage = (url: string) => {
      const name = url.replace(/^\.\//, '');
      used.add(name);
      if (!files.has(name) || name === 'index.md') error(file, `이미지 파일이 없습니다: ${url || '(주소 없음)'}`);
    };
    const body = inspectBody(parsed.body);
    if (body.hasHtml) error(file, '본문에 HTML 태그를 쓸 수 없습니다. Markdown으로 바꾸거나 코드로 감싸세요');
    for (const { url, alt } of body.images) {
      if (alt.trim() === '') error(file, `이미지 대체 텍스트가 없습니다: ${url}`);
      if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(url)) error(file, `같은 폴더의 이미지만 쓸 수 있습니다: ${url}`);
      else requireImage(url);
    }
    if (!data) return;

    if (data.id !== id) error(file, `id가 폴더 이름과 다릅니다: ${data.id}`);
    const entry: Entry = { type, id, file, data };
    if (entry.data.cover) requireImage(entry.data.cover.src);
    if (entry.data.seo?.ogImage) requireImage(entry.data.seo.ogImage);
    for (const name of files.keys()) {
      if (name !== 'index.md' && !used.has(name)) warnings.push({ file: `${folder}/${name}`, message: '사용하지 않는 이미지입니다' });
    }
    entries.push(entry);
  };

  for (const type of ['post', 'project', 'page'] as const) {
    for (const item of (await list(FOLDERS[type])) ?? []) {
      const path = `${FOLDERS[type]}/${item.name}`;
      if (item.name === '.gitkeep' && item.isFile()) continue;
      if (!item.isDirectory()) error(path, '콘텐츠마다 폴더를 만들어야 합니다');
      else if (type === 'page' && !PAGE_IDS.has(item.name)) error(path, '정의되지 않은 페이지입니다');
      else await readEntry(type, item.name);
    }
  }

  const readYaml = async <T extends z.ZodType>(file: string, schema: T, key: string) => {
    let data: Buffer;
    try {
      data = await readFile(join(root, file));
    } catch {
      return void error(file, '파일이 없습니다');
    }
    if (mode === 'public') hashes.set(key, contentHash(new Map([[file.split('/').at(-1) ?? '', data]])));
    try {
      return check(file, schema, parse(readText(file, data)));
    } catch (cause) {
      return void error(file, `YAML을 읽을 수 없습니다: ${message(cause)}`);
    }
  };
  const categories = await readYaml('taxonomy/categories.yml', categoriesSchema, 'taxonomy/categories');
  const tags = await readYaml('taxonomy/tags.yml', tagsSchema, 'taxonomy/tags');
  await readYaml('settings/site.yml', siteSettingsSchema, 'settings/site');

  const categoryIds = new Set(categories?.categories.map(({ id }) => id));
  const tagIds = new Set(tags?.tags.map(({ id }) => id));
  const postIds = new Set(entries.filter(({ type }) => type === 'post').map(({ id }) => id));
  const slugOwners = new Map<string, string>();

  for (const { type, file, data } of entries) {
    for (const slug of [data.slug, ...(data.previousSlugs ?? [])]) {
      if (slug === undefined) continue;
      const owner = slugOwners.get(`${type}/${slug}`);
      if (owner) error(file, `이미 쓰이는 slug입니다: ${slug} (${owner})`);
      else slugOwners.set(`${type}/${slug}`, file);
    }
    if (categories && data.categoryId && !categoryIds.has(data.categoryId)) {
      error(file, `없는 카테고리입니다: ${data.categoryId}`);
    }
    for (const id of data.tagIds ?? []) if (tags && !tagIds.has(id)) error(file, `없는 태그입니다: ${id}`);
    // 공개본에서는 나중에 비공개로 바뀐 글일 수 있다. 화면에서 숨기므로 경고만 한다.
    for (const id of data.relatedPosts ?? []) {
      if (postIds.has(id)) continue;
      if (mode === 'source') error(file, `없는 관련 글입니다: ${id}`);
      else warnings.push({ file, message: `공개되지 않은 관련 글입니다: ${id}` });
    }
    if (type === 'page') continue;
    if (data.status !== 'draft' && data.status !== 'archived' && !data.summary) {
      warnings.push({ file, message: '핵심 요약(summary)이 없습니다' });
    }
    if (data.summary && data.summary === data.description) {
      warnings.push({ file, message: 'summary가 description과 같습니다' });
    }
  }

  if (mode === 'public') await checkManifest();

  async function checkManifest() {
    const file = 'manifest.json';
    let manifest: Manifest | undefined;
    try {
      manifest = check(file, manifestSchema, JSON.parse(await readFile(join(root, file), 'utf8')));
    } catch (cause) {
      return void error(file, `읽을 수 없습니다: ${message(cause)}`);
    }
    if (!manifest) return;
    const live = new Map<string, LiveItem>(
      manifest.items.flatMap((item) => (item.state === 'live' ? [[`${item.type}/${item.id}`, item] as [string, LiveItem]] : [])),
    );
    for (const [key, hash] of hashes) {
      const item = live.get(key);
      if (!item) error(file, `공개 파일의 기록이 없습니다: ${key}`);
      else if (item.contentHash !== hash) error(file, `공개 파일과 해시가 다릅니다: ${key}`);
    }
    for (const key of live.keys()) if (!hashes.has(key)) error(file, `기록된 공개 파일이 없습니다: ${key}`);
    for (const { type, id, data } of entries) {
      const item = live.get(`${type satisfies ContentType}/${id}`);
      if (item && item.slug !== data.slug) error(file, `slug가 콘텐츠와 다릅니다: ${type}/${id}`);
    }
  }

  const count = (type: EntryType) => entries.filter((entry) => entry.type === type).length;
  return { errors, warnings, counts: { posts: count('post'), projects: count('project'), pages: count('page') } };
};
