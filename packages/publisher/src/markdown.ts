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
    if (node.type === 'html' && !/^<!--[\s\S]*-->$/.test(node.value.trim())) findings.hasHtml = true;
  });
  return findings;
};
