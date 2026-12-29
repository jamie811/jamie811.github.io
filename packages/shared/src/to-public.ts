import {
  publicSchemas,
  type PublicPage,
  type PublicPost,
  type PublicProject,
  type SourcePage,
  type SourcePost,
  type SourceProject,
} from './schemas/content.ts';

const withoutSourceFields = <T extends { status: unknown; notes?: unknown }>(source: T) => {
  const copy: Partial<T> = { ...source };
  delete copy.status;
  delete copy.notes;
  return copy;
};

/** 공개되지 않은 관련 글의 ID를 지워 초안의 존재가 드러나지 않게 한다. */
const onlyPublic = (ids: string[], publicPostIds: ReadonlySet<string>) =>
  ids.filter((id) => publicPostIds.has(id));

export const toPublicPost = (source: SourcePost, publicPostIds: ReadonlySet<string>): PublicPost =>
  publicSchemas.post.parse({
    ...withoutSourceFields(source),
    relatedPosts: onlyPublic(source.relatedPosts, publicPostIds),
  });

export const toPublicProject = (
  source: SourceProject,
  publicPostIds: ReadonlySet<string>,
): PublicProject =>
  publicSchemas.project.parse({
    ...withoutSourceFields(source),
    relatedPosts: onlyPublic(source.relatedPosts, publicPostIds),
  });

export const toPublicPage = (source: SourcePage): PublicPage =>
  publicSchemas.page.parse(withoutSourceFields(source));
