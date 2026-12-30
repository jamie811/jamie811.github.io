import {
  categoriesSchema,
  createPublicSchemas,
  siteSettingsSchema,
  tagsSchema,
} from '@blog/shared';
import { defineCollection, type SchemaContext } from 'astro:content';
import { glob } from 'astro/loaders';

// 시험에서는 가짜 콘텐츠로 빌드한다(scripts/fixture.test.mjs).
const root = process.env.CONTENT_DIR ?? './src/content';

const entries = (folder: string) =>
  glob({
    base: `${root}/${folder}`,
    pattern: '*/index.md',
    // slug가 아니라 바뀌지 않는 폴더 이름(id)으로 찾는다.
    generateId: ({ entry }) => entry.split('/')[0] ?? entry,
  });

const single = (folder: string, name: string) =>
  glob({ base: `${root}/${folder}`, pattern: `${name}.yml` });

const schemas = ({ image }: SchemaContext) => createPublicSchemas(image());

export const collections = {
  posts: defineCollection({ loader: entries('posts'), schema: (context) => schemas(context).post }),
  projects: defineCollection({
    loader: entries('projects'),
    schema: (context) => schemas(context).project,
  }),
  pages: defineCollection({ loader: entries('pages'), schema: (context) => schemas(context).page }),
  categories: defineCollection({
    loader: single('taxonomy', 'categories'),
    schema: categoriesSchema,
  }),
  tags: defineCollection({ loader: single('taxonomy', 'tags'), schema: tagsSchema }),
  settings: defineCollection({ loader: single('settings', 'site'), schema: siteSettingsSchema }),
};
