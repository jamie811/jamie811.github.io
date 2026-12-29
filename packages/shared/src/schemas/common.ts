import { z } from 'zod';

/** 소문자 영문, 숫자, 하이픈. 폴더 이름과 공개 주소에 함께 쓴다. */
export const slugSchema = z
  .string()
  .max(80, '80자 이하여야 합니다')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '소문자 영문, 숫자, 하이픈만 쓸 수 있습니다');

export const contentIdSchema = slugSchema;

const text = (max: number) =>
  z.string().trim().min(1, '비워 둘 수 없습니다').max(max, `${max}자 이하여야 합니다`);

export const titleSchema = text(120);
export const descriptionSchema = text(200);
export const summarySchema = text(400);
export const nameSchema = text(60);

/**
 * UTC 시각. YAML 도구에 따라 문자열이나 Date로 읽히므로 둘 다 받아 ISO 문자열로 통일한다.
 * 시간대가 없는 값은 해석이 달라질 수 있어 거부한다.
 */
export const utcDateTimeSchema = z.preprocess(
  (value) =>
    value instanceof Date && !Number.isNaN(value.getTime())
      ? value.toISOString().replace('.000Z', 'Z')
      : value,
  z.iso.datetime({ error: 'UTC 시각이어야 합니다. 예: 2027-01-05T03:00:00Z' }),
);

const isHttpsUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.username === '' && url.password === '';
  } catch {
    return false;
  }
};

export const httpsUrlSchema = z.string().refine(isHttpsUrl, 'https:// 주소여야 합니다');

/** 콘텐츠 폴더 안의 이미지 파일 이름. 하위 폴더와 상위 경로는 허용하지 않는다. */
export const imageFileSchema = z
  .string()
  .regex(
    /^(?:\.\/)?[a-z0-9][a-z0-9_-]*\.(?:webp|png|jpe?g)$/,
    '같은 폴더의 webp, png, jpg 파일이어야 합니다',
  );

export const uniqueArray = <T extends z.ZodType>(item: T, max: number) =>
  z
    .array(item)
    .max(max, `${max}개 이하여야 합니다`)
    .refine((values) => new Set(values).size === values.length, '중복된 값이 있습니다');

export const linkSchema = z.strictObject({ label: nameSchema, url: httpsUrlSchema });
