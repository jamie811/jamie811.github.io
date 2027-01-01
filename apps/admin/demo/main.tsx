import { StrictMode, useEffect, useReducer, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { canPublish, categories, initialState, reduce, same, stages, tags, valid } from './model';
import type { Content, Entry, Status } from './model';
import './style.css';

const labels: Record<Status, string> = { draft: '초안', published: '공개', archived: '보관' };

// Only render text and known element types. User-entered Markdown never generates a request.
function Markdown({ text }: { text: string }) {
  return <div className="demo-prose">{text.split(/\n\n+/).filter(Boolean).map((block, i) => {
    if (block.startsWith('```') && block.endsWith('```')) return <pre key={i}><code>{block.split('\n').slice(1, -1).join('\n')}</code></pre>;
    if (/^#{1,6} /.test(block)) return <h3 key={i}>{block.replace(/^#{1,6} /, '')}</h3>;
    if (block.split('\n').every(row => /^[-*] /.test(row))) return <ul key={i}>{block.split('\n').map((row, n) => <li key={n}>{row.slice(2)}</li>)}</ul>;
    if (block.startsWith('> ')) return <blockquote key={i}>{block.replace(/^> /gm, '')}</blockquote>;
    return <p key={i}>{block}</p>;
  })}</div>;
}

function Preview({ content, narrow }: { content: Content; narrow: boolean }) {
  return <article className={'preview-article' + (narrow ? ' narrow' : '')}>
    <p className="sub">{content.category}</p>
    <h2>{content.title || '제목 없음'}</h2>
    <p className="lead">{content.description}</p>
    <p className="sub">DEMO · {content.tags.join(' · ')}</p>
    <Markdown text={content.body} />
  </article>;
}

function App() {
  const [state, dispatch] = useReducer(reduce, undefined, initialState);
  const [screen, setScreen] = useState<'dashboard' | 'list' | 'editor'>('dashboard');
  const [id, setId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [preview, setPreview] = useState<'working' | 'live' | null>(null);
  const [narrow, setNarrow] = useState(false);
  const entry = state.entries.find(e => e.id === id);
  const locking = !!entry && state.job?.entryId === entry.id;
  useEffect(() => {
    if (!entry || locking || same(entry.draft, entry.working)) return;
    const timer = setTimeout(() => dispatch({ type: 'draft', id: entry.id }), 2000);
    return () => clearTimeout(timer);
  }, [entry, locking]);
  useEffect(() => {
    if (!state.job) return;
    const timer = setTimeout(() => dispatch({ type: 'tick' }), 850);
    return () => clearTimeout(timer);
  }, [state.job]);
  const open = (e: Entry) => { setId(e.id); setScreen('editor'); setPreview(null); };
  const create = () => { setId('demo-' + state.nextId); dispatch({ type: 'create' }); setScreen('editor'); setPreview(null); };
  const reset = () => {
    if (!window.confirm('체험 중 작성한 내용을 모두 초기화할까요?')) return;
    dispatch({ type: 'reset' }); setId(null); setScreen('dashboard'); setQuery(''); setFilter('all'); setPreview(null);
  };
  const edit = (patch: Partial<Content>) => { if (entry) dispatch({ type: 'edit', id: entry.id, patch }); };
  const action = (type: 'draft' | 'git' | 'discard' | 'publish' | 'unpublish') => {
    if (!entry) return;
    dispatch({ type, id: entry.id });
    if (type === 'discard') { setScreen('list'); setId(null); }
  };
  const visible = state.entries.filter(e => (filter === 'all' || e.status === filter) && e.working.title.toLowerCase().includes(query.trim().toLowerCase()));
  const headings = { dashboard: '대시보드', list: '콘텐츠', editor: '글 편집' };
  return <main className="shell">
    <header className="header">
      <div><p className="sub">해 뜰 때까지 / 관리자 체험</p><h1>{headings[screen]}</h1></div>
      <div className="actions"><a href="/" className="text-link">블로그로 돌아가기</a><button type="button" onClick={reset}>초기화</button></div>
    </header>
    <aside className="demo-notice"><strong>DEMO</strong><span>가상 데이터만 사용합니다. 실제 Git 저장·발행은 발생하지 않으며 새로고침하면 초기화됩니다.</span></aside>
    <nav className="nav" aria-label="데모 메뉴">
      <button type="button" aria-current={screen === 'dashboard' ? 'page' : undefined} onClick={() => setScreen('dashboard')}>대시보드</button>
      <button type="button" aria-current={screen === 'list' || screen === 'editor' ? 'page' : undefined} onClick={() => setScreen('list')}>콘텐츠</button>
      <button type="button" className="primary" onClick={create}>새 글</button>
    </nav>
    <p className="feedback" role="status">{state.message || '\u00a0'}</p>
    {state.job && <section className="job" aria-label="모의 발행 진행"><h2>{state.job.action === 'publish' ? '발행' : '비공개 전환'} 진행 중 · revision {state.job.revision}</h2>
      <ol>{stages.map((stage, i) => <li key={stage} aria-current={state.job?.phase === i ? 'step' : undefined}><span>{i < (state.job?.phase ?? 0) ? '완료' : i === state.job?.phase ? '진행 중' : '대기'}</span>{stage}</li>)}</ol>
    </section>}
    {screen === 'dashboard' && <>
      <dl className="stats">{[
        ['초안', state.entries.filter(e => e.status === 'draft').length],
        ['현재 공개 (모의)', state.entries.filter(e => e.live).length],
        ['보관', state.entries.filter(e => e.status === 'archived').length],
        ['Git 미저장', state.entries.filter(e => !same(e.git, e.working)).length],
      ].map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
      <section className="section"><div className="section-head"><h2>최근 콘텐츠</h2><button onClick={() => setScreen('list')}>전체 보기</button></div>
        <ul className="rows">{state.entries.slice(0, 4).map(e => <li key={e.id}><div><strong>{e.working.title || '제목 없음'}</strong><p className="sub">{labels[e.status]} · {e.git ? 'revision ' + e.revision : 'Git 미저장'}</p></div><button onClick={() => open(e)}>편집</button></li>)}</ul>
      </section>
      <section className="section"><h2>최근 모의 발행</h2>{state.history.length === 0 ? <p className="sub">아직 발행한 작업이 없습니다.</p> : <ul className="rows">{state.history.map(j => <li key={j.id}><div><strong>{j.snapshot.title}</strong><p className="sub">{j.action === 'publish' ? '발행' : '비공개 전환'} 완료 · revision {j.revision}</p></div></li>)}</ul>}</section>
    </>}
    {screen === 'list' && <section>
      <div className="filters"><label>제목 검색<input value={query} onChange={e => setQuery(e.target.value)} placeholder="제목" /></label><label>상태<select value={filter} onChange={e => setFilter(e.target.value as Status | 'all')}><option value="all">전체</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
      <ul className="rows">{visible.map(e => <li key={e.id}><div><strong>{e.working.title || '제목 없음'}</strong><p className="sub">{labels[e.status]} · {e.working.category} · {same(e.git, e.working) ? 'Git 저장됨' : 'Git 미저장'}</p></div><button onClick={() => open(e)}>편집</button></li>)}</ul>{visible.length === 0 && <p className="sub">검색 결과가 없습니다.</p>}
    </section>}
    {screen === 'editor' && entry && <>
      <div className="savebar"><p><strong>{same(entry.draft, entry.working) ? '임시저장됨' : '임시저장 대기'}</strong> · {same(entry.git, entry.working) ? 'Git 저장됨' : 'Git 미저장'} · {labels[entry.status]}</p><div className="actions">
        <button disabled={locking} onClick={() => action('draft')}>임시저장</button><button className="primary" disabled={locking || !valid(entry.working) || same(entry.git, entry.working)} onClick={() => action('git')}>Git에 저장</button>
      </div></div>
      <div className="editor-grid">
        <section><label>제목<input className="title-input" value={entry.working.title} maxLength={100} disabled={locking} onChange={e => edit({ title: e.target.value })} /></label>
          <label>설명 {entry.working.description.length}/200<textarea rows={2} value={entry.working.description} maxLength={200} disabled={locking} onChange={e => edit({ description: e.target.value })} /></label>
          <label>Markdown 본문<textarea className="markdown" value={entry.working.body} maxLength={12000} disabled={locking} onChange={e => edit({ body: e.target.value })} /></label>
          <div className="actions"><button onClick={() => setPreview(preview === 'working' ? null : 'working')} aria-pressed={preview === 'working'}>미리보기</button>{entry.live && <button onClick={() => setPreview(preview === 'live' ? null : 'live')} aria-pressed={preview === 'live'}>현재 공개본 보기</button>}</div>
        </section>
        <aside className="editor-side"><h2>콘텐츠 정보</h2><label>카테고리<select disabled={locking} value={entry.working.category} onChange={e => edit({ category: e.target.value })}>{categories.map(c => <option key={c}>{c}</option>)}</select></label>
          <fieldset><legend>태그</legend>{tags.map(t => <label className="check" key={t}><input type="checkbox" checked={entry.working.tags.includes(t)} disabled={locking} onChange={e => edit({ tags: e.target.checked ? [...entry.working.tags, t] : entry.working.tags.filter(x => x !== t) })} />{t}</label>)}</fieldset>
          <section className="section"><h2>발행</h2><p className="sub">{entry.live ? '현재 공개 · 모의' : '현재 비공개'}</p><p className="sub">Git 저장한 버전만 발행할 수 있습니다.</p>
            <div className="stack"><button className="primary" disabled={!!state.job || !canPublish(entry)} onClick={() => { if (window.confirm('저장한 버전을 모의 발행할까요?')) action('publish'); }}>발행 요청</button><button disabled={!!state.job || !entry.live || !same(entry.git, entry.working)} onClick={() => { if (window.confirm('모의 공개본을 비공개로 전환할까요?')) action('unpublish'); }}>비공개 전환·보관</button>{!entry.git && <button disabled={locking} onClick={() => { if (window.confirm('미저장 초안을 삭제할까요?')) action('discard'); }}>초안 삭제</button>}</div>
          </section>
        </aside>
      </div>
      {preview && (preview === 'working' || entry.live) && <section className="section"><div className="section-head"><h2>{preview === 'working' ? '미리보기' : '현재 공개본 · 모의'}</h2><div className="actions"><button aria-pressed={!narrow} onClick={() => setNarrow(false)}>PC</button><button aria-pressed={narrow} onClick={() => setNarrow(true)}>모바일</button><button onClick={() => setPreview(null)}>닫기</button></div></div><Preview content={preview === 'working' ? entry.working : entry.live!} narrow={narrow} /></section>}
    </>}
  </main>;
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing demo root');
createRoot(root).render(<StrictMode><App /></StrictMode>);
