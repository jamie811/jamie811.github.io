import type { APIRoute } from 'astro';
import { siteConfig } from '../../site.config.mjs';
import { getPosts, getSite } from '../lib/content';
import { escapeXml } from '../lib/seo';

/** 최신 글 20개의 제목과 소개만 담는다. */
export const GET: APIRoute = async () => {
  const [site, posts] = await Promise.all([getSite(), getPosts()]);
  const url = (path: string) => escapeXml(new URL(path, siteConfig.url).href);
  const items = posts.slice(0, 20).map(({ entry, url: path, publishedAt, category, tags }) =>
    [
      '<item>',
      `<title>${escapeXml(entry.data.title)}</title>`,
      `<link>${url(path)}</link>`,
      `<guid isPermaLink="true">${url(path)}</guid>`,
      `<pubDate>${new Date(publishedAt).toUTCString()}</pubDate>`,
      `<description>${escapeXml(entry.data.description)}</description>`,
      ...[category, ...tags].map(({ name }) => `<category>${escapeXml(name)}</category>`),
      '</item>',
    ].join(''),
  );
  return new Response(
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>',
      `<title>${escapeXml(site.name)}</title>`,
      `<link>${url('/')}</link>`,
      `<description>${escapeXml(site.description)}</description>`,
      '<language>ko</language>',
      `<atom:link href="${url('/rss.xml')}" rel="self" type="application/rss+xml"/>`,
      ...items,
      '</channel></rss>',
      '',
    ].join('\n'),
  );
};
