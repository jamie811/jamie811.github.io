export type Status = 'draft' | 'published' | 'archived';
export type Content = { title: string; description: string; body: string; category: string; tags: string[] };
export type Entry = { id: string; working: Content; draft: Content; git: Content | null; live: Content | null; revision: number; status: Status };
export const stages = ['원본 검사', '사이트 빌드', '공개 저장소 반영', '공개 확인'] as const;
export const categories = ['Development', 'Infra & DevOps', 'Project Log'] as const;
export const tags = ['Troubleshooting', 'Tech Review'] as const;
type Job = { id: number; entryId: string; revision: number; action: 'publish' | 'unpublish'; phase: number; snapshot: Content };
export type DemoState = { entries: Entry[]; job: Job | null; history: Job[]; nextId: number; message: string };
type Action =
  | { type: 'create' | 'reset' | 'tick' }
  | { type: 'edit'; id: string; patch: Partial<Content> }
  | { type: 'draft' | 'git' | 'discard' | 'publish' | 'unpublish'; id: string };

const blank = (): Content => ({ title: '', description: '', body: '', category: categories[0], tags: [] });
export const same = (a: Content | null, b: Content) => !!a && a.title === b.title && a.description === b.description && a.body === b.body && a.category === b.category && JSON.stringify([...a.tags].sort()) === JSON.stringify([...b.tags].sort());
export const valid = (c: Content) => !!c.title.trim() && c.title.length <= 100 && !!c.description.trim() && c.description.length <= 200 && !!c.body.trim() && c.body.length <= 12000 && categories.some(x => x === c.category) && new Set(c.tags).size === c.tags.length && c.tags.every(t => tags.some(x => x === t));
export const canPublish = (e: Entry) => same(e.git, e.working) && valid(e.working) && !same(e.live, e.working);
const seed = (id: string, title: string, description: string, body: string, published: boolean): Entry => {
  const content = { ...blank(), title, description, body, tags: [tags[0]] };
  return { id, working: content, draft: content, git: content, live: published ? content : null, revision: 1, status: published ? 'published' : 'draft' };
};
export const initialState = (): DemoState => ({
  entries: [
    seed('demo-1', '정적 사이트의 배포 과정', '빌드와 공개 반영을 분리하는 작은 실습 기록', '## 빌드에서 공개까지\n\n콘텐츠를 저장한 뒤 검증과 빌드를 거쳐 공개합니다.\n\n- 원본 검사\n- 정적 파일 생성\n- 공개 버전 확인\n\n이 글은 데모용 가상 게시글입니다.', true),
    seed('demo-2', '작업 이력을 남기는 이유', '자동저장과 확정 저장을 분리해 보기', '## 자동저장과 Git 저장\n\n작성 중인 내용은 임시저장하고, 검토가 끝난 버전만 Git에 저장합니다.\n\n```text\n초안 → Git 저장 → 발행 검증\n```', false),
  ],
  job: null, history: [], nextId: 3, message: '',
});
const replace = (s: DemoState, e: Entry, message = ''): DemoState => ({ ...s, entries: s.entries.map(x => x.id === e.id ? e : x), message });
export function reduce(s: DemoState, a: Action): DemoState {
  if (a.type === 'reset') return initialState();
  if (a.type === 'tick') {
    if (!s.job) return s;
    const job = { ...s.job, phase: s.job.phase + 1 };
    if (job.phase < stages.length) return { ...s, job };
    const e = s.entries.find(x => x.id === job.entryId);
    if (!e) return { ...s, job: null, message: '작업 대상을 찾을 수 없습니다.' };
    return { ...replace(s, { ...e, live: job.action === 'publish' ? job.snapshot : null, status: job.action === 'publish' ? 'published' : 'archived' }, job.action === 'publish' ? '모의 발행 완료 · 실제 사이트에는 반영되지 않았습니다.' : '모의 비공개 전환 완료'), job: null, history: [job, ...s.history].slice(0, 12) };
  }
  if (a.type === 'create') {
    const content = blank();
    return { ...s, nextId: s.nextId + 1, entries: [{ id: 'demo-' + s.nextId, working: content, draft: content, git: null, live: null, revision: 0, status: 'draft' }, ...s.entries], message: '새 초안을 만들었습니다.' };
  }
  if (!('id' in a)) return s;
  const e = s.entries.find(x => x.id === a.id);
  if (!e || s.job?.entryId === e.id) return s;
  switch (a.type) {
    case 'edit': return replace(s, { ...e, working: { ...e.working, ...a.patch } });
    case 'draft': return replace(s, { ...e, draft: e.working }, '임시저장 완료 · 브라우저 메모리');
    case 'git':
      if (!valid(e.working)) return { ...s, message: '제목, 설명, 본문을 입력하고 길이 제한을 확인하세요.' };
      if (same(e.git, e.working)) return { ...s, message: '이미 같은 버전이 저장되어 있습니다.' };
      return replace(s, { ...e, draft: e.working, git: e.working, revision: e.revision + 1 }, '모의 Git 저장 완료 · 아직 공개되지 않았습니다.');
    case 'discard':
      if (e.git || e.live) return s;
      return { ...s, entries: s.entries.filter(x => x.id !== e.id), message: 'Git 미저장 초안을 삭제했습니다.' };
    case 'publish':
    case 'unpublish': {
      if (s.job || (a.type === 'publish' ? !canPublish(e) : !e.live || !same(e.git, e.working)) || !e.git) return s;
      return { ...s, job: { id: s.nextId, entryId: e.id, revision: e.revision, action: a.type, phase: 0, snapshot: e.git }, nextId: s.nextId + 1, message: '모의 발행 작업을 시작했습니다.' };
    }
  }
  return s;
}
