import { shortDate } from '../lib/dates';
import { parseQuery, search, type Piece, type SearchItem } from '../lib/search';

const root = document.querySelector<HTMLElement>('[data-search]');
const get = <T extends HTMLElement>(selector: string): T => {
  const element = root?.querySelector<T>(selector);
  if (!element) throw new Error(`검색 화면에 ${selector}가 없습니다`);
  return element;
};
const form = get<HTMLFormElement>('form');
const input = get<HTMLInputElement>('input');
const status = get('[data-status]');
const retry = get<HTMLButtonElement>('[data-retry]');
const results = get('[data-results]');
const row = get<HTMLTemplateElement>('[data-row]');
const categories = get('[data-categories]');

let loading: Promise<SearchItem[]> | undefined;
/** 검색할 때 한 번만 내려받는다. 실패하면 다음 시도에서 다시 받는다. */
const load = () =>
  (loading ??= fetch('/search.json')
    .then((response) => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json() as Promise<SearchItem[]>;
    })
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    }));

const fill = (element: Element | null, pieces: Piece[]) =>
  element?.replaceChildren(
    ...pieces.map(({ text, hit }) => {
      if (!hit) return text;
      const mark = document.createElement('mark');
      mark.textContent = text;
      return mark;
    }),
  );

const show = (message: string, rows: Node[] = [], failed = false) => {
  status.textContent = message;
  results.replaceChildren(...rows);
  results.hidden = rows.length === 0;
  categories.hidden = rows.length > 0;
  retry.hidden = !failed;
};

const render = async () => {
  const query = input.value.trim();
  if (parseQuery(query).length === 0) return show('');
  try {
    if (!loading) status.textContent = '검색 자료를 불러오는 중입니다.';
    const items = await load();
    // 받는 동안 검색어가 바뀌었으면 나중 요청이 그린다.
    if (query !== input.value.trim()) return;
    const found = search(items, query);
    show(
      found.length > 0
        ? `‘${query}’ 검색 결과 ${found.length}개`
        : `‘${query}’에 맞는 글이 없습니다. 단어를 줄이거나 다른 말로 찾아보세요.`,
      found.map(({ item, title, excerpt }) => {
        const node = row.content.cloneNode(true) as DocumentFragment;
        const link = node.querySelector<HTMLAnchorElement>('[data-title]');
        const date = node.querySelector<HTMLTimeElement>('[data-date]');
        const labels = node.querySelector('[data-labels]');
        if (link) link.href = item.url;
        if (date) {
          date.dateTime = item.date;
          date.textContent = shortDate(item.date);
        }
        if (labels) labels.textContent = item.labels.join(' · ');
        fill(link, title);
        fill(node.querySelector('[data-excerpt]'), excerpt);
        return node;
      }),
    );
  } catch {
    show('검색 자료를 불러오지 못했습니다. 연결을 확인해 주세요.', [], true);
  }
};

const update = () => {
  // 글자마다 방문 기록을 쌓지 않으면서, 글을 보고 돌아왔을 때 결과를 되살린다.
  const query = input.value.trim();
  history.replaceState(null, '', query ? `?${new URLSearchParams({ q: query })}` : location.pathname);
  void render();
};

let timer: number | undefined;
input.addEventListener('focus', () => void load().catch(() => undefined), { once: true });
input.addEventListener('input', () => {
  clearTimeout(timer);
  timer = window.setTimeout(update, 150);
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(timer);
  update();
  // 휴대폰에서는 자판을 내려 결과를 보여준다.
  if (matchMedia('(pointer: coarse)').matches) input.blur();
});
retry.addEventListener('click', () => {
  input.focus();
  void render();
});

const restore = () => {
  input.value = new URLSearchParams(location.search).get('q')?.slice(0, 100) ?? '';
  void render();
};
addEventListener('popstate', restore);
restore();
