import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';
import { parse } from 'yaml';

export const splitFrontmatter = (source: string): { data: unknown; body: string } => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source.replace(/^\uFEFF/, ''));
  if (!match) throw new Error('맨 앞에 --- 로 감싼 frontmatter가 필요합니다');
  return { data: parse(match[1] ?? ''), body: source.replace(/^\uFEFF/, '').slice(match[0].length) };
};

export interface BodyFindings {
  images: { url: string; alt: string }[];
  hasHtml: boolean;
}

const COMMENT = /<!--[\s\S]*?-->/g;

/** 코드 블록 안의 예시는 Markdown 구문이 아니므로 결과에 포함되지 않는다. */
export const inspectBody = (body: string): BodyFindings => {
  const tree = fromMarkdown(body);
  const definitions = new Map<string, string>();
  visit(tree, 'definition', (node) => {
    if (!definitions.has(node.identifier)) definitions.set(node.identifier, node.url);
  });
  const findings: BodyFindings = { images: [], hasHtml: false };
  visit(tree, (node) => {
    if (node.type === 'image') findings.images.push({ url: node.url, alt: node.alt ?? '' });
    if (node.type === 'imageReference') {
      findings.images.push({ url: definitions.get(node.identifier) ?? '', alt: node.alt ?? '' });
    }
    if (node.type === 'html' && node.value.replace(COMMENT, '').trim() !== '') findings.hasHtml = true;
  });
  return findings;
};

/** 공개본에서 HTML 주석을 지운다. 초안에 남긴 메모가 공개 저장소에 올라가지 않게 한다. 코드 안의 예시는 그대로 둔다. */
export const removeComments = (body: string): string => {
  const ranges: [number, number][] = [];
  visit(fromMarkdown(body), 'html', ({ position }) => {
    if (position?.start.offset !== undefined && position.end.offset !== undefined) {
      ranges.push([position.start.offset, position.end.offset]);
    }
  });
  return ranges
    .reverse()
    .reduce((text, [start, end]) => text.slice(0, start) + text.slice(start, end).replace(COMMENT, '') + text.slice(end), body);
};
