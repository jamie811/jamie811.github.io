import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';
import { parse } from 'yaml';

export const splitFrontmatter = (source: string): { data: unknown; body: string } => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source.replace(/^\uFEFF/, ''));
  if (!match) throw new Error('맨 앞에 --- 로 감싼 frontmatter가 필요합니다');
  return { data: parse(match[1] ?? ''), body: source.replace(/^\uFEFF/, '').slice(match[0].length) };
};

export { inspectBody, type BodyFindings } from '@blog/shared';
const COMMENT = /<!--[\s\S]*?-->/g;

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
