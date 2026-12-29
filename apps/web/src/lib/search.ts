/** 한국어 검색. 기준은 docs/REQUIREMENTS.md 3.1, 방식을 고른 이유는 docs/STAGE_1_5_REPORT.md에 있다. */
export interface SearchItem {
  url: string;
  title: string;
  description: string;
  /** 카테고리와 태그 이름 */
  labels: string[];
  /** YYYY-MM-DD */
  date: string;
  body: string;
}

export interface Piece {
  text: string;
  hit: boolean;
}

export interface SearchResult {
  item: SearchItem;
  title: Piece[];
  excerpt: Piece[];
}

type Range = [start: number, end: number];
interface Pattern {
  regex: RegExp;
  weight: number;
}

const ENDINGS = [
  // 조사
  '에서는|에서도|에서의|으로는|으로도|으로서|으로써|에게서|이라는|이라고|까지|부터|에서|에게|으로|이나|이란|라는|라고|처럼|보다|마다',
  '은|는|이|가|을|를|의|에|로|와|과|도|만|나|란',
  // '하다', '되다'가 붙은 말
  '했습니다|하였습니다|합니다|했는데|하는데|하도록|하려고|하려면|했다가|했지만|하지만|했다|했던|했고|했을|하였다|한다|하다|하는|하기|하고|하며|하면|하여|하지|해서|해야|하자|한|할|함|해',
  '되었습니다|됐습니다|됩니다|되었다|됐다|됐던|된다|되다|되는|되기|되고|되며|되면|되어|되지|돼서|된|될|됨|돼',
].join('|');
const STEM = new RegExp(`^(.{2,}?|.*[a-z0-9])(?:${ENDINGS})$`);
/** 줄기 뒤에 올 수 있는 것. '재시도'의 줄기 '재시'가 '재시작'을 찾지 않게 한다. */
const AFTER_STEM = `(?=$|[^가-힣]|(?:${ENDINGS}|하|했|합|되|됐|됩))`;
const HANGUL_TAIL = /[가-힣]$/;

/** 글자 수가 바뀌지 않는 변환만 한다. 찾은 위치를 원문에 그대로 쓰기 때문이다. */
const lower = (text: string) => text.replace(/[A-Z]+/g, (part) => part.toLowerCase());

const escape = (char: string) => char.replace(/[\\^$.*+?()[\]{}|/-]/, '\\$&');

const toPattern = (term: string, weight: number, stem = false): Pattern => {
  const chars = [...term];
  const latin = /^[a-z0-9]+$/.test(term);
  // 띄어쓰기가 다른 합성어('문제해결'과 '문제 해결')도 찾는다.
  const core = chars.map(escape).join(chars.length >= 4 && /^[가-힣]+$/.test(term) ? '\\s?' : '');
  // 너무 짧은 말은 다른 단어의 일부('ai'와 'email')를 찾지 않도록 단어 단위로 본다.
  const whole = latin ? chars.length <= 2 : chars.length === 1;
  const before = whole ? '(?<![가-힣a-z0-9])' : '';
  const after = latin ? (whole || stem ? '(?![a-z0-9])' : '') : whole || stem ? AFTER_STEM : '';
  return { regex: new RegExp(before + core + after, 'g'), weight };
};

const stemsOf = (term: string): string[] => {
  if (!HANGUL_TAIL.test(term)) return [];
  const first = STEM.exec(term)?.[1];
  const second = first && HANGUL_TAIL.test(first) ? STEM.exec(first)?.[1] : undefined;
  return [first, second].filter((stem) => stem !== undefined);
};

/** 검색어를 단어로 나눈다. 입력 중인 자모(ㅂ, ㅏ)와 문장부호는 뺀다. */
export const parseQuery = (query: string): string[] => [
  ...new Set(
    lower(query.normalize('NFC'))
      .slice(0, 100)
      .split(/\s+/)
      .map((term) => term.replace(/^["'“”‘’,!?()[\]]+|["'“”‘’,.!?()[\]ㄱ-ㅎㅏ-ㅣ]+$/g, ''))
      .filter((term) => /[\p{L}\p{N}]/u.test(term) && !/^[ㄱ-ㅎㅏ-ㅣ]+$/.test(term)),
  ),
];

const findAll = (text: string, { regex }: Pattern): Range[] =>
  [...text.matchAll(regex)].map(({ index, 0: match }) => [index, index + match.length]);

const highlight = (text: string, patterns: Pattern[], [from, to]: Range = [0, text.length]): Piece[] => {
  const ranges = patterns
    .flatMap((pattern) => findAll(lower(text), pattern))
    .filter(([start, end]) => start >= from && end <= to)
    .sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const pieces: Piece[] = [];
  let position = from;
  for (const [start, end] of ranges) {
    if (end <= position) continue;
    const begin = Math.max(start, position);
    if (begin > position) pieces.push({ text: text.slice(position, begin), hit: false });
    pieces.push({ text: text.slice(begin, end), hit: true });
    position = end;
  }
  if (position < to) pieces.push({ text: text.slice(position, to), hit: false });
  return pieces;
};

const EXCERPT = 140;
const excerptAround = (text: string, at: number, patterns: Pattern[]): Piece[] => {
  const near = Math.max(0, at - 40);
  const from = near === 0 ? 0 : Math.min(at, text.indexOf(' ', near) + 1 || at);
  const limit = Math.min(text.length, from + EXCERPT);
  // 단어 중간에서 끊지 않는다. 아주 긴 단어는 그대로 자른다.
  const space = limit < text.length ? text.lastIndexOf(' ', limit) : -1;
  const to = space > at ? space : limit;
  return [
    ...(from > 0 ? [{ text: '… ', hit: false }] : []),
    ...highlight(text, patterns, [from, to]),
    ...(to < text.length ? [{ text: ' …', hit: false }] : []),
  ];
};

/** 모든 단어가 있는 글을 제목, 분류, 소개, 본문 순으로 비중을 두어 정렬한다. 점수가 같으면 받은 순서를 지킨다. */
export const search = (items: SearchItem[], query: string): SearchResult[] => {
  const terms = parseQuery(query).map((term) => [
    toPattern(term, 1),
    ...stemsOf(term).map((stem) => toPattern(stem, 0.6, true)),
  ]);
  if (terms.length === 0) return [];
  const patterns = terms.flat();

  return items
    .flatMap((item) => {
      const fields: [text: string, weight: number][] = [
        [lower(item.title), 10],
        [lower(item.labels.join('\n')), 6],
        [lower(item.description), 4],
        [lower(item.body), 1],
      ];
      let score = 0;
      for (const term of terms) {
        let best = 0;
        for (const pattern of term) {
          const sum = fields.reduce((total, [text, weight]) => {
            const count = findAll(text, pattern).length;
            return count === 0 ? total : total + weight * (1 + Math.min(count, 10) / 20);
          }, 0);
          best = Math.max(best, sum * pattern.weight);
        }
        if (best === 0) return [];
        score += best;
      }
      return [{ item, score }];
    })
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => {
      const description = highlight(item.description, patterns);
      const body = lower(item.body);
      const first = Math.min(...patterns.flatMap((pattern) => findAll(body, pattern)[0]?.[0] ?? Infinity));
      return {
        item,
        title: highlight(item.title, patterns),
        excerpt:
          description.some(({ hit }) => hit) || first === Infinity
            ? description
            : excerptAround(item.body, first, patterns),
      };
    });
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** 빌드한 본문 HTML에서 글자만 남긴다. 이 사이트가 만든 HTML에만 쓴다. */
export const htmlToText = (html: string): string =>
  html
    .replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    // 글자 모양만 바꾸는 태그는 단어를 나누지 않는다.
    .replace(/<\/?(?:a|b|code|del|em|i|s|span|strong|sub|sup)(?:\s(?:"[^"]*"|'[^']*'|[^'">])*)?>/gi, '')
    .replace(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g, ' ')
    .replace(/&(?:#x([\da-f]+)|#(\d+)|([a-z]+));/gi, (all, hex, decimal, name) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? all;
      return String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal));
    })
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFC');
