import type { SiteSettings } from '@blog/shared';

type Author = SiteSettings['author'];
type JsonLd = Record<string, unknown>;

const absolute = (path: string, site: URL) => new URL(path, site).href;

/** 화면에 적힌 이름, 소개 주소, 계정만 담는다. */
const person = (author: Author, site: URL): JsonLd => ({
  '@type': 'Person',
  name: author.name,
  url: absolute(author.page, site),
  ...(author.profiles.length > 0 ? { sameAs: author.profiles } : {}),
});

export const websiteJsonLd = (settings: SiteSettings, site: URL): JsonLd => ({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: settings.name,
  url: site.href,
  inLanguage: 'ko',
  author: person(settings.author, site),
});

export const profileJsonLd = (author: Author, site: URL): JsonLd => ({
  '@context': 'https://schema.org',
  '@type': 'ProfilePage',
  mainEntity: person(author, site),
});

/** 상단 메뉴와 같은 이름으로 경로를 나타낸다. */
export const breadcrumbJsonLd = (steps: { name: string; path: string }[], site: URL): JsonLd => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: steps.map(({ name, path }, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name,
    item: absolute(path, site),
  })),
});

interface Article {
  title: string;
  description: string;
  path: string;
  publishedAt: string;
  modifiedAt: string;
  tags: string[];
  image?: string | undefined;
}

export const articleJsonLd = (article: Article, author: Author, site: URL): JsonLd => ({
  '@context': 'https://schema.org',
  '@type': 'BlogPosting',
  headline: article.title,
  description: article.description,
  mainEntityOfPage: absolute(article.path, site),
  inLanguage: 'ko',
  datePublished: article.publishedAt,
  dateModified: article.modifiedAt,
  author: person(author, site),
  ...(article.tags.length > 0 ? { keywords: article.tags } : {}),
  ...(article.image ? { image: article.image } : {}),
});

/** `</script>`로 끊기지 않게 한다. */
export const serializeJsonLd = (data: JsonLd) => JSON.stringify(data).replaceAll('<', '\\u003c');

/** 수정일이 발행일보다 이르면(발행 전에 고친 글) 발행일을 쓴다. */
export const modifiedAt = (publishedAt: string, updatedAt?: string): string =>
  updatedAt && Date.parse(updatedAt) > Date.parse(publishedAt) ? updatedAt : publishedAt;

const XML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
export const escapeXml = (text: string) => text.replace(/[&<>"']/g, (char) => XML[char] ?? char);

/**
 * AI 학습에 쓰지 말라고 요청할 대상. 검색(OAI-SearchBot, Claude-SearchBot, PerplexityBot)과
 * 사용자 요청(ChatGPT-User, Claude-User)은 막지 않는다. 근거는 docs/STAGE_1_6_REPORT.md에 있다.
 */
export const TRAINING_CRAWLERS = [
  // 여러 회사가 함께 읽기로 한 신호. 아직 IETF 초안이라 아래 이름을 함께 적는다.
  '__usage_ai-training',
  'GPTBot',
  'ClaudeBot',
  'Google-Extended',
  'Applebot-Extended',
  'meta-externalagent',
  'Amazonbot',
  'CCBot',
  'Bytespider',
  'cohere-training-data-crawler',
];

/** 정식 공개 전에도 전체를 막지 않는다. 검색엔진이 페이지의 noindex를 읽어야 하기 때문이다. */
export const robotsTxt = (site: URL, noindex: boolean) =>
  [
    '# AI 학습용 수집은 허용하지 않습니다. 검색과 출처 표시는 환영합니다.',
    ...TRAINING_CRAWLERS.map((name) => `User-agent: ${name}`),
    'Disallow: /',
    '',
    'User-agent: *',
    'Allow: /',
    ...(noindex ? [] : ['', `Sitemap: ${absolute('/sitemap.xml', site)}`]),
    '',
  ].join('\n');
