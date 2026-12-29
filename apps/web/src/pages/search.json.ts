import type { APIRoute } from 'astro';
import { getPosts } from '../lib/content';
import { koreanDate } from '../lib/dates';
import { htmlToText, type SearchItem } from '../lib/search';

/** Search 화면이 내려받는 검색 자료. 공개된 글만 담는다. */
export const GET: APIRoute = async () => {
  const items = (await getPosts()).map(({ entry, url, publishedAt, category, tags }): SearchItem => {
    const { title, description, summary, technologyVersions } = entry.data;
    if (!entry.rendered) throw new Error(`본문을 읽을 수 없습니다: ${entry.id}`);
    return {
      url,
      title: title.normalize('NFC'),
      description: description.normalize('NFC'),
      labels: [category.name, ...tags.map(({ name }) => name)],
      date: koreanDate(publishedAt),
      body: [
        summary?.normalize('NFC'),
        htmlToText(entry.rendered.html),
        ...technologyVersions.map(({ name, version }) => `${name} ${version}`),
      ]
        .filter(Boolean)
        .join(' '),
    };
  });
  return Response.json(items);
};
