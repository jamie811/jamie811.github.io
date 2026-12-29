import { z } from 'zod';
import {
  contentIdSchema,
  descriptionSchema,
  httpsUrlSchema,
  imageFileSchema,
  linkSchema,
  nameSchema,
  slugSchema,
  summarySchema,
  titleSchema,
  uniqueArray,
  utcDateTimeSchema,
} from './common.ts';

export const statusSchema = z.enum(['draft', 'published', 'archived']);

export const referenceSchema = z.strictObject({
  title: titleSchema,
  url: httpsUrlSchema,
  publisher: nameSchema.optional(),
  accessedAt: z.preprocess(
    (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : value),
    z.iso.date('날짜여야 합니다. 예: 2027-01-05'),
  ).optional(),
});

export const technologyVersionSchema = z.strictObject({
  name: nameSchema,
  version: z.string({ error: '따옴표로 감싼 문자열이어야 합니다. 예: "7.10"' }).trim().min(1).max(40),
});

/**
 * 이미지 필드의 schema를 바꿔 끼울 수 있다.
 * 검증기는 파일 이름을 그대로 두고, Astro는 `image()`를 넘겨 최적화 대상으로 바꾼다.
 */
const seoShape = <Image extends z.ZodType>(image: Image) =>
  z.strictObject({
    title: titleSchema.optional(),
    description: descriptionSchema.optional(),
    ogImage: image.optional(),
    canonical: httpsUrlSchema.optional(),
  });

const coverShape = <Image extends z.ZodType>(image: Image) =>
  z.strictObject({
    src: image,
    alt: z.string().trim().min(1, '대체 텍스트가 필요합니다').max(200),
  });

const pageFields = <Image extends z.ZodType>(image: Image) => ({
  id: contentIdSchema,
  title: titleSchema,
  description: descriptionSchema,
  summary: summarySchema.optional(),
  createdAt: utcDateTimeSchema,
  updatedAt: utcDateTimeSchema.optional(),
  seo: seoShape(image).optional(),
});

const entryFields = <Image extends z.ZodType>(image: Image) => ({
  ...pageFields(image),
  slug: slugSchema,
  previousSlugs: uniqueArray(slugSchema, 20).default([]),
  tagIds: uniqueArray(contentIdSchema, 10).default([]),
  references: z.array(referenceSchema).max(50).default([]),
  technologyVersions: z.array(technologyVersionSchema).max(30).default([]),
  relatedPosts: uniqueArray(contentIdSchema, 3).default([]),
  cover: coverShape(image).optional(),
  featured: z.boolean().default(false),
});

const postFields = <Image extends z.ZodType>(image: Image) => ({
  ...entryFields(image),
  categoryId: contentIdSchema,
});

const yearMonthSchema = z
  .string({ error: '따옴표로 감싼 연-월이어야 합니다. 예: "2027-01"' })
  .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/, '연-월 형식이어야 합니다. 예: "2027-01"');

const projectFields = <Image extends z.ZodType>(image: Image) => ({
  ...entryFields(image),
  periodStart: yearMonthSchema.optional(),
  periodEnd: yearMonthSchema.optional(),
  role: nameSchema,
  stack: uniqueArray(nameSchema, 30).default([]),
  links: z.array(linkSchema).max(10).default([]),
  demoUrl: httpsUrlSchema.optional(),
});

/** 비공개 원본에만 있는 필드. 공개본에는 남기지 않는다. */
const sourceOnlyFields = {
  status: statusSchema,
  notes: z.string().max(2000).optional(),
};

interface EntryRules {
  id: string;
  createdAt: string;
  updatedAt?: string | undefined;
  slug?: string;
  previousSlugs?: string[];
  relatedPosts?: string[];
  periodStart?: string | undefined;
  periodEnd?: string | undefined;
}

const checkEntry = (ctx: z.core.ParsePayload<EntryRules>) => {
  const value = ctx.value;
  const add = (path: string, message: string) =>
    ctx.issues.push({ code: 'custom', path: [path], message, input: value });

  if (value.updatedAt && Date.parse(value.updatedAt) < Date.parse(value.createdAt)) {
    add('updatedAt', '작성일보다 빠를 수 없습니다');
  }
  if (value.slug && value.previousSlugs?.includes(value.slug)) {
    add('previousSlugs', '현재 slug와 같은 값이 있습니다');
  }
  if (value.relatedPosts?.includes(value.id)) {
    add('relatedPosts', '자기 자신을 연결할 수 없습니다');
  }
  if (value.periodStart && value.periodEnd && value.periodEnd < value.periodStart) {
    add('periodEnd', '시작보다 빠를 수 없습니다');
  }
};

export const createPublicSchemas = <Image extends z.ZodType>(image: Image) => ({
  post: z.strictObject(postFields(image)).check(checkEntry),
  project: z.strictObject(projectFields(image)).check(checkEntry),
  page: z.strictObject(pageFields(image)).check(checkEntry),
});

export const publicSchemas = createPublicSchemas(imageFileSchema);

export const sourceSchemas = {
  post: z.strictObject({ ...postFields(imageFileSchema), ...sourceOnlyFields }).check(checkEntry),
  project: z
    .strictObject({ ...projectFields(imageFileSchema), ...sourceOnlyFields })
    .check(checkEntry),
  page: z.strictObject({ ...pageFields(imageFileSchema), ...sourceOnlyFields }).check(checkEntry),
};

export type SourcePost = z.infer<typeof sourceSchemas.post>;
export type SourceProject = z.infer<typeof sourceSchemas.project>;
export type SourcePage = z.infer<typeof sourceSchemas.page>;
export type PublicPost = z.infer<typeof publicSchemas.post>;
export type PublicProject = z.infer<typeof publicSchemas.project>;
export type PublicPage = z.infer<typeof publicSchemas.page>;
