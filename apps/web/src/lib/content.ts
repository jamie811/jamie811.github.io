import { manifestSchema, type ContentType } from '@blog/shared';
import { getCollection, getEntry, type CollectionEntry } from 'astro:content';
import manifestData from '../content/manifest.json';

const manifest = manifestSchema.parse(manifestData);

const publishedAt = (type: ContentType, id: string): string => {
  const item = manifest.items.find((entry) => entry.type === type && entry.id === id);
  if (item?.state !== 'live') throw new Error(`manifest.json에 공개 기록이 없습니다: ${type}/${id}`);
  return item.firstPublishedAt;
};

const required = <T>(value: T | undefined, name: string): T => {
  if (value === undefined) throw new Error(`콘텐츠가 없습니다: ${name}`);
  return value;
};

export interface Post {
  entry: CollectionEntry<'posts'>;
  url: string;
  publishedAt: string;
  category: { id: string; name: string };
  tags: { id: string; name: string }[];
}

export interface Project {
  entry: CollectionEntry<'projects'>;
  url: string;
  publishedAt: string;
  tags: { id: string; name: string }[];
}

const newestFirst = (a: { publishedAt: string; url: string }, b: { publishedAt: string; url: string }) =>
  Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.url.localeCompare(b.url);

export const getSite = async () => required(await getEntry('settings', 'site'), 'settings/site').data;

export const getCategories = async () =>
  required(await getEntry('categories', 'categories'), 'taxonomy/categories').data.categories;

export const getTags = async () => required(await getEntry('tags', 'tags'), 'taxonomy/tags').data.tags;

const resolveTags = async (ids: string[]) => {
  const tags = await getTags();
  return ids.map((id) => required(tags.find((tag) => tag.id === id), `태그 ${id}`));
};

export const getPosts = async (): Promise<Post[]> => {
  const [entries, categories] = await Promise.all([getCollection('posts'), getCategories()]);
  const posts = await Promise.all(
    entries.map(async (entry) => ({
      entry,
      url: `/blog/${entry.data.slug}/`,
      publishedAt: publishedAt('post', entry.id),
      category: required(
        categories.find(({ id }) => id === entry.data.categoryId),
        `카테고리 ${entry.data.categoryId}`,
      ),
      tags: await resolveTags(entry.data.tagIds),
    })),
  );
  return posts.sort(newestFirst);
};

export const getProjects = async (): Promise<Project[]> => {
  const entries = await getCollection('projects');
  const projects = await Promise.all(
    entries.map(async (entry) => ({
      entry,
      url: `/projects/${entry.data.slug}/`,
      publishedAt: publishedAt('project', entry.id),
      tags: await resolveTags(entry.data.tagIds),
    })),
  );
  return projects.sort(newestFirst);
};

export const getAbout = async () => {
  const entry = required(await getEntry('pages', 'about'), 'pages/about');
  return { entry, publishedAt: publishedAt('page', entry.id) };
};

/** 대표로 지정한 항목을 앞에 두고 나머지를 최신순으로 채운다. */
export const featuredFirst = <T extends { entry: { data: { featured: boolean } } }>(items: T[]): T[] => [
  ...items.filter(({ entry }) => entry.data.featured),
  ...items.filter(({ entry }) => !entry.data.featured),
];
