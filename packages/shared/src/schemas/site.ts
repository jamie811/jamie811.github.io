import { z } from 'zod';
import {
  contentIdSchema,
  descriptionSchema,
  httpsUrlSchema,
  linkSchema,
  nameSchema,
  slugSchema,
  titleSchema,
  utcDateTimeSchema,
} from './common.ts';

const uniqueIds = <T extends { id: string }>(items: T[]) =>
  new Set(items.map((item) => item.id)).size === items.length;

/** ID는 공개 주소의 필터 값으로도 쓰이므로 바꾸지 않는다. 화면 이름은 `name`으로 바꾼다. */
const taxonomyItemSchema = z.strictObject({
  id: contentIdSchema,
  name: nameSchema,
  description: descriptionSchema.optional(),
});

export const categoriesSchema = z.strictObject({
  categories: z.array(taxonomyItemSchema).min(1).refine(uniqueIds, '중복된 id가 있습니다'),
});

export const tagsSchema = z.strictObject({
  tags: z.array(taxonomyItemSchema).refine(uniqueIds, '중복된 id가 있습니다'),
});

export const siteSettingsSchema = z.strictObject({
  name: nameSchema,
  description: descriptionSchema,
  timezone: z.literal('Asia/Seoul'),
  author: z.strictObject({
    name: nameSchema,
    /** 사이트 안의 소개 페이지 경로 */
    page: z.string().regex(/^\/[a-z0-9/-]*$/, '/로 시작하는 사이트 안 경로여야 합니다'),
    profiles: z.array(httpsUrlSchema).default([]),
  }),
  links: z.array(linkSchema).default([]),
  defaultSeo: z
    .strictObject({ title: titleSchema.optional(), description: descriptionSchema.optional() })
    .optional(),
});

export const contentTypeSchema = z.enum(['post', 'project', 'page', 'taxonomy', 'settings']);

const commitShaSchema = z.string().regex(/^[0-9a-f]{40}$/, '40자리 commit SHA여야 합니다');

const manifestBase = {
  type: contentTypeSchema,
  id: contentIdSchema,
  sourceRevision: commitShaSchema,
  firstPublishedAt: utcDateTimeSchema,
};

const manifestItemSchema = z.discriminatedUnion('state', [
  z.strictObject({
    ...manifestBase,
    state: z.literal('live'),
    slug: slugSchema.optional(),
    contentHash: z.string().regex(/^[0-9a-f]{64}$/, 'SHA-256 값이어야 합니다'),
    lastPublishedAt: utcDateTimeSchema,
  }),
  z.strictObject({ ...manifestBase, state: z.literal('withdrawn') }),
]);

export const manifestSchema = z
  .strictObject({ schemaVersion: z.literal(1), items: z.array(manifestItemSchema) })
  .check((ctx) => {
    const seen = new Set<string>();
    ctx.value.items.forEach((item, index) => {
      const add = (message: string) =>
        ctx.issues.push({ code: 'custom', path: ['items', index], message, input: item });
      const key = `${item.type}/${item.id}`;
      if (seen.has(key)) add(`중복된 항목입니다: ${key}`);
      seen.add(key);
      if (item.state !== 'live') return;
      const needsSlug = item.type === 'post' || item.type === 'project';
      if (needsSlug !== (item.slug !== undefined)) {
        add(needsSlug ? 'slug가 필요합니다' : 'slug를 쓸 수 없는 유형입니다');
      }
      if (Date.parse(item.lastPublishedAt) < Date.parse(item.firstPublishedAt)) {
        add('마지막 발행일이 최초 발행일보다 빠릅니다');
      }
    });
  });

export type ContentType = z.infer<typeof contentTypeSchema>;
export type Manifest = z.infer<typeof manifestSchema>;
export type SiteSettings = z.infer<typeof siteSettingsSchema>;
