import type { APIRoute } from 'astro';
import { siteConfig } from '../../site.config.mjs';
import { getAbout, getPosts, getProjects } from '../lib/content';
import { escapeXml, modifiedAt } from '../lib/seo';

/** 수정일은 빌드 시각이 아니라 콘텐츠의 발행·수정일이다. 검색 화면, 404, 이동 페이지, 비어 있는 프로젝트 목록은 넣지 않는다. */
export const GET: APIRoute = async () => {
  const [posts, projects, about] = await Promise.all([getPosts(), getProjects(), getAbout()]);
  const entries = (items: typeof posts | typeof projects) =>
    items.map(({ url, publishedAt, entry }) => ({ url, date: modifiedAt(publishedAt, entry.data.updatedAt) }));
  const latest = (items: { date: string }[]) =>
    items.reduce<string | undefined>((max, { date }) => (max && Date.parse(max) > Date.parse(date) ? max : date), undefined);
  const postPages = entries(posts);
  const projectPages = entries(projects);
  const pages = [
    { url: '/', date: latest(postPages) },
    { url: '/blog/', date: latest(postPages) },
    ...postPages,
    ...(projectPages.length > 0 ? [{ url: '/projects/', date: latest(projectPages) }] : []),
    ...projectPages,
    { url: '/about/', date: modifiedAt(about.publishedAt, about.entry.data.updatedAt) },
  ];
  const urls = pages.map(({ url, date }) => {
    const lastmod = date ? `<lastmod>${date}</lastmod>` : '';
    return `<url><loc>${escapeXml(new URL(url, siteConfig.url).href)}</loc>${lastmod}</url>`;
  });
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`,
  );
};
