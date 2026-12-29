export interface RelatedCandidate {
  id: string;
  categoryId: string;
  tagIds: string[];
  relatedPosts: string[];
}

/**
 * 직접 고른 글이 있으면 그 순서대로, 없으면 같은 태그와 카테고리가 많은 글을 고른다.
 * `candidates`는 최신순이어야 하며, 비공개로 바뀐 글은 목록에 없으므로 저절로 빠진다.
 */
export const pickRelated = <T extends RelatedCandidate>(current: T, candidates: T[], limit = 3): T[] => {
  const others = candidates.filter(({ id }) => id !== current.id);
  const chosen = current.relatedPosts.flatMap((id) => others.find((post) => post.id === id) ?? []);
  if (chosen.length > 0) return chosen.slice(0, limit);

  const score = (post: T) =>
    post.tagIds.filter((id) => current.tagIds.includes(id)).length * 2 +
    (post.categoryId === current.categoryId ? 1 : 0);
  return others
    .map((post) => ({ post, score: score(post) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ post }) => post);
};
