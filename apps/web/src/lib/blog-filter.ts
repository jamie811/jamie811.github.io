export interface FilterState {
  category: string | undefined;
  tag: string | undefined;
  page: number;
}

export interface FilterItem {
  category: string;
  tags: string[];
}

export const PAGE_SIZE = 10;

export const readFilter = (search: string): FilterState => {
  const params = new URLSearchParams(search);
  const page = Number(params.get('page'));
  return {
    category: params.get('category') || undefined,
    tag: params.get('tag') || undefined,
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
};

/** 첫 페이지와 빈 조건은 주소에서 뺀다. */
export const filterUrl = (path: string, { category, tag, page }: Partial<FilterState>): string => {
  const params = new URLSearchParams();
  if (category) params.set('category', category);
  if (tag) params.set('tag', tag);
  if (page && page > 1) params.set('page', String(page));
  const query = params.toString();
  return query ? `${path}?${query}` : path;
};

export const applyFilter = (items: FilterItem[], state: FilterState, pageSize = PAGE_SIZE) => {
  const matched = items.flatMap((item, index) =>
    (!state.category || item.category === state.category) && (!state.tag || item.tags.includes(state.tag))
      ? [index]
      : [],
  );
  const pageCount = Math.max(1, Math.ceil(matched.length / pageSize));
  const page = Math.min(state.page, pageCount);
  return {
    total: matched.length,
    page,
    pageCount,
    visible: matched.slice((page - 1) * pageSize, page * pageSize),
  };
};
