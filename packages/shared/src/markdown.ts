import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';

export const parseMarkdown = fromMarkdown;
// Astro uses these features for its Satteri rendering pipeline; preview reuses them.
export const markdownFeatures = {gfm:true,smartypants:true} as const;

export interface BodyFindings {
  images: { url: string; alt: string }[];
  hasHtml: boolean;
}

const COMMENT = /<!--[\s\S]*?-->/g;

/** 코드 블록 안의 예시는 Markdown 구문이 아니므로 결과에 포함되지 않는다. */
export const inspectBody = (body: string): BodyFindings => {
  const tree = parseMarkdown(body);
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

